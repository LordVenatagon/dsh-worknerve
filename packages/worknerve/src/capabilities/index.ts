import type {
  ViewClient,
  ViewDeltaHandle,
  ViewDeltaObserver,
  ViewQueryResult,
  ViewRequest,
  ViewSnapshotObserver
} from '@worknerve/contracts/view';
import type { RequirementContextReader } from '../domains/context/graph.ts';
import { readRequirements, type RequirementSource } from '../domains/context/index.ts';
import {
  createRequirementPager, hasForbiddenRequirementSelector, isPaginatedRequirementRequest, type RequirementPager
} from '../domains/context/continuation.ts';
import {
  createViewSnapshotHub, rejectViewSnapshot,
  type ViewSnapshotConfig, type ViewSnapshotHub, type ViewSnapshotResolved
} from '../domains/context/snapshot.ts';
import {
  createViewDeltaHub, rejectViewDelta,
  type ViewDeltaConfig,
  type ViewDeltaHub,
  type ViewDeltaResolved
} from '../domains/context/delta-view.ts';
import type { ReadContext } from '../kernels/authorization/index.ts';
import type { RuntimeGeneration } from '../runtime/index.ts';

export function requestUnavailable(): Readonly<{ status: 'unavailable' }> {
  return { status: 'unavailable' };
}

export interface ViewClientOptions {
  readonly subject?: string;
  readonly readContext?: ReadContext;
  // Trusted authorization fence for bounded requirements.read continuations.
  // Legacy unpaginated reads keep their previous behavior when it is absent.
  readonly revision?: () => string | number | undefined;
  // Trusted clock used for continuation expiry; defaults to Date.now().
  readonly now?: () => number;
  // Trusted additive snapshot lifecycle. Legacy callers and query behavior are
  // unchanged when this is absent (observe then closes unsupported).
  readonly snapshot?: Readonly<{
    resolve: (request: ViewRequest) => ViewSnapshotResolved;
    config?: ViewSnapshotConfig;
  }>;
  // Additive opt-in authorized Delta lifecycle (#65). Legacy query/observe
  // behavior is unchanged when absent; observeDelta then falls back to the
  // real snapshot/invalidation path when one is configured.
  readonly delta?: Readonly<{
    resolve: (request: ViewRequest) => ViewDeltaResolved;
    config?: ViewDeltaConfig;
  }>;
  // Trusted current authorization guard for the whole client handle. It lets
  // the managed Delta assembly deny legacy query/observe/Snapshot fallback
  // once the subject's Delta grant is inactive/revoked, before any lazy hub
  // can be created or read.
  readonly authorize?: () => 'ok' | 'revoked' | 'unavailable';
  // Trusted wake for permanent subject authorization invalidation (revoke or
  // grant generation replacement), independent of whether a Delta hub exists.
  readonly watchAuthorization?: (listener: () => void) => (() => void) | undefined;
}

export function createViewClient(
  generation: RuntimeGeneration | undefined,
  source: RequirementSource | undefined,
  mayRead: (id: string) => boolean,
  current: () => boolean = () => true,
  context?: RequirementContextReader,
  options?: ViewClientOptions
): ViewClient {
  let pager: RequirementPager | undefined;
  let snapshots: ViewSnapshotHub | undefined;
  let deltaViews: ViewDeltaHub | undefined;
  // Client-level permanent fence: once any hub observes a terminal fence,
  // every API on this ViewClient is denied forever. A sibling hub that was
  // never created must not be able to resurrect the old handle later.
  let fenceReason: 'revoked' | 'generation-closed' | 'disconnected' | undefined;
  let authUnsubscribe: (() => void) | undefined;
  function applyFence(
    reason: 'revoked' | 'generation-closed' | 'disconnected',
    origin: 'snapshot' | 'delta' | 'generation' | 'guard'
  ) {
    if (!fenceReason) fenceReason = reason;
    const unsubscribe = authUnsubscribe;
    authUnsubscribe = undefined;
    if (unsubscribe) {
      try { unsubscribe(); } catch { /* Continue fencing/releasing hubs. */ }
    }
    pager?.close();
    if (origin !== 'snapshot') snapshots?.closeAll(reason);
    if (origin !== 'delta') deltaViews?.closeAll(reason);
  }
  function guardStatus(): 'ok' | 'revoked' | 'unavailable' {
    if (typeof options?.authorize !== 'function') return 'ok';
    try {
      const status = options.authorize();
      return status === 'revoked' ? 'revoked' : status === 'unavailable' ? 'unavailable' : 'ok';
    } catch {
      return 'unavailable';
    }
  }
  function snapshotHub(): ViewSnapshotHub {
    if (!snapshots) {
      const binding = options?.snapshot;
      snapshots = createViewSnapshotHub({
        resolve: binding?.resolve ?? (() => ({ status: 'rejected', reason: 'unsupported' })),
        config: binding?.config,
        now: options?.now ?? (() => Date.now()),
        onFence: reason => applyFence(reason, 'snapshot')
      });
      generation?.onClose(() => {
        applyFence('generation-closed', 'generation');
      });
    }
    return snapshots;
  }
  function ensureAuthWatch() {
    if (authUnsubscribe || typeof options?.watchAuthorization !== 'function') return;
    try {
      const unsubscribe = options.watchAuthorization(() => applyFence('revoked', 'guard'));
      if (typeof unsubscribe === 'function') authUnsubscribe = unsubscribe;
    } catch { /* Authorization reads still recheck on every API/frame. */ }
  }
  function deltaHub(): ViewDeltaHub {
    if (!deltaViews) {
      const binding = options?.delta;
      deltaViews = createViewDeltaHub({
        resolve: binding?.resolve ?? (() => ({ status: 'rejected' as const, reason: 'unsupported' as const })),
        config: binding?.config,
        now: options?.now ?? (() => Date.now()),
        onFence: reason => applyFence(reason, 'delta')
      });
      generation?.onClose(() => {
        applyFence('generation-closed', 'generation');
      });
    }
    return deltaViews;
  }
  function observeSnapshotFallback(request: ViewRequest, observer: ViewDeltaObserver): ViewDeltaHandle {
    if (fenceReason) return rejectViewDelta(observer, fenceReason);
    ensureAuthWatch();
    const adapted: ViewSnapshotObserver = {
      onEvent(event) {
        if (event.type === 'snapshot') {
          observer.onEvent(Object.freeze({
            type: 'snapshot' as const,
            sequence: event.sequence,
            incarnation: event.incarnation,
            reason: 'fallback' as const,
            snapshot: event.snapshot
          }));
        } else {
          observer.onEvent(Object.freeze({
            type: 'invalidate' as const,
            sequence: event.sequence,
            incarnation: event.incarnation,
            reason: 'changed' as const,
            previous: event.previous
          }));
        }
      },
      onClosed(closed) {
        observer.onClosed?.(closed);
      }
    };
    return snapshotHub().observe(request, adapted);
  }
  function requirementPager(): RequirementPager | undefined {
    if (!source) return undefined;
    if (!pager) {
      const subject = options?.subject;
      if (typeof subject !== 'string' || subject.length === 0) return undefined;
      pager = createRequirementPager(
        source,
        {
          mayRead: id => mayRead(id),
          revision: () => options?.revision?.()
        },
        {
          subject,
          scope: options?.readContext?.scope ?? null,
          destination: options?.readContext?.destination ?? null,
          purpose: 'requirements.read'
        },
        options?.now === undefined ? {} : { now: options.now }
      );
      generation?.onClose(() => pager?.close());
    }
    return pager;
  }

  return {
    async query(request, signal): Promise<ViewQueryResult> {
      const { capability, requirementId } = request;
      await Promise.resolve();
      if (fenceReason) {
        pager?.close();
        return requestUnavailable();
      }
      if (!generation?.active() || !current()) {
        pager?.close();
        return requestUnavailable();
      }
      const guard = guardStatus();
      if (guard === 'revoked') {
        applyFence('revoked', 'guard');
        return requestUnavailable();
      }
      if (guard !== 'ok') return requestUnavailable();
      if (signal?.aborted) return { status: 'cancelled' };
      if (capability !== 'requirements.read' && capability !== 'requirements.context.read') {
        return { status: 'unsupported' };
      }
      if (capability === 'requirements.context.read') {
        // Paged selectors and continuations belong only to requirements.read;
        // a token from another purpose is never interpreted by Context.
        if (isPaginatedRequirementRequest(request) || hasForbiddenRequirementSelector(request)) {
          return { status: 'invalid-request' };
        }
        if (!context || !requirementId) return requestUnavailable();
        try {
          const result = context.query(requirementId);
          if (!generation.active()) return requestUnavailable();
          return signal?.aborted ? { status: 'cancelled' } : result;
        } catch {
          return requestUnavailable();
        }
      }
      if (!source) return requestUnavailable();

      if (isPaginatedRequirementRequest(request)) {
        const activePager = requirementPager();
        if (!activePager) return requestUnavailable();
        try {
          const result = activePager.query(request, {
            live: () => guardStatus() === 'ok' && generation.active() && current(),
            cancelled: () => signal?.aborted === true
          });
          if (!generation.active() || !current()) return requestUnavailable();
          return signal?.aborted ? { status: 'cancelled' } : result;
        } catch {
          return requestUnavailable();
        }
      }
      if (hasForbiddenRequirementSelector(request)) return { status: 'invalid-request' };

      try {
        const result = readRequirements(source, mayRead, requirementId);
        if (!generation.active()) return requestUnavailable();
        return signal?.aborted ? { status: 'cancelled' } : result;
      } catch {
        return requestUnavailable();
      }
    },
    onClose(listener) {
      return generation?.onClose(listener) ?? (() => {});
    },
    observe(request, observer) {
      if (fenceReason) {
        if (!observer || typeof observer !== 'object' || typeof observer.onEvent !== 'function') {
          throw new TypeError('View snapshot observer requires onEvent');
        }
        return rejectViewSnapshot(observer, fenceReason);
      }
      ensureAuthWatch();
      return snapshotHub().observe(request, observer);
    },
    observeDelta(request, observer) {
      if (!observer || typeof observer !== 'object' || typeof observer.onEvent !== 'function') {
        throw new TypeError('View delta observer requires onEvent');
      }
      if (fenceReason) return rejectViewDelta(observer, fenceReason);
      ensureAuthWatch();
      const binding = options?.delta;
      if (!binding) return observeSnapshotFallback(request, observer);
      let accepted = false;
      let fallbackReason: 'unsupported' | 'unavailable' | 'error' | undefined;
      const proxy: ViewDeltaObserver = {
        onEvent(event) {
          accepted = true;
          observer.onEvent(event);
        },
        onClosed(closed) {
          if (!accepted && options?.snapshot &&
              (closed.reason === 'unsupported' || closed.reason === 'unavailable' || closed.reason === 'error')) {
            fallbackReason = closed.reason;
            return;
          }
          observer.onClosed?.(closed);
        }
      };
      const handle = deltaHub().observe(request, proxy);
      if (!accepted && fallbackReason && options?.snapshot) {
        // A permanent fence observed during the failed initial Delta attempt
        // must also block the lazy Snapshot fallback hub.
        if (fenceReason) return rejectViewDelta(observer, fenceReason);
        try { handle.cancel(); } catch { /* The failed delta attempt is already inactive. */ }
        return observeSnapshotFallback(request, observer);
      }
      return handle;
    }
  };
}
