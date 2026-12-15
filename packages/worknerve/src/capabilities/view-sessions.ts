import type {
  ViewClient,
  ViewDeltaHandle,
  ViewDeltaObserver,
  ViewSnapshotCloseReason,
  ViewSnapshotObserver
} from '@worknerve/contracts/view';
import { rejectViewDelta } from '../domains/context/delta-view.ts';
import { rejectViewSnapshot } from '../domains/context/snapshot.ts';
import type { ReadContext } from '../kernels/authorization/index.ts';
import { requestUnavailable } from './index.ts';

// Resolved only by the trusted host port, never from fields on ViewRequest.
type Binding = Readonly<{ channel: string; subject: string; scope: string; destination: string }>;
export interface ViewAdmission {
  readonly maxPending?: number;
  readonly authorizePeer?: (peer: object) => Binding | undefined;
}

type ConnectedView = ViewClient & { disconnect(): void };
type ActiveView = ViewClient & { active: () => boolean };
const denied: ViewClient = {
  query: async () => requestUnavailable(),
  onClose: () => () => {},
  observe(_request, observer) {
    return rejectViewSnapshot(observer, 'unavailable');
  },
  observeDelta(_request, observer) {
    return rejectViewDelta(observer, 'unavailable');
  }
};

export function createViewSessions(
  admission: ViewAdmission | undefined,
  open: (subject: string, current: () => boolean, context?: ReadContext) => ActiveView | undefined
) {
  const limit = admission?.maxPending ?? 64;
  // Once a peer resolver is configured, losing it must never enable direct access.
  const peerOnly = admission !== undefined && 'authorizePeer' in admission;
  if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError('Invalid view admission limit');
  const channels = new Map<string, () => void>();
  let pending = 0;

  function bounded(view: ActiveView, current: () => boolean, stop?: AbortSignal): ViewClient {
    type TrackedObserver = {
      original: ViewSnapshotObserver;
      active: boolean;
      incarnation: number;
      handle?: ReturnType<NonNullable<ViewClient['observe']>>;
    };
    const observed = new Set<TrackedObserver>();
    type TrackedDeltaObserver = {
      original: ViewDeltaObserver;
      active: boolean;
      incarnation: number;
      handle?: ViewDeltaHandle;
    };
    const observedDelta = new Set<TrackedDeltaObserver>();
    let stopAttached = false;
    function finalize(entry: TrackedObserver, reason: ViewSnapshotCloseReason) {
      if (!entry.active) return;
      entry.active = false;
      observed.delete(entry);
      const underlying = entry.handle;
      entry.handle = undefined;
      if (underlying) {
        try { underlying.cancel(); } catch { /* Continue releasing the wrapper. */ }
      }
      try {
        entry.original.onClosed?.(Object.freeze({
          type: 'closed' as const,
          incarnation: entry.incarnation,
          reason
        }));
      } catch { /* A close listener cannot block other releases. */ }
    }
    function finalizeAll(reason: ViewSnapshotCloseReason) {
      for (const entry of [...observed]) finalize(entry, reason);
      for (const entry of [...observedDelta]) finalizeDelta(entry, reason);
    }
    function finalizeDelta(entry: TrackedDeltaObserver, reason: ViewSnapshotCloseReason) {
      if (!entry.active) return;
      entry.active = false;
      observedDelta.delete(entry);
      const underlying = entry.handle;
      entry.handle = undefined;
      if (underlying) {
        try { underlying.cancel(); } catch { /* Continue releasing the wrapper. */ }
      }
      try {
        entry.original.onClosed?.(Object.freeze({
          type: 'closed' as const,
          incarnation: entry.incarnation,
          reason
        }));
      } catch { /* A close listener cannot block other releases. */ }
    }
    function ensureStopListener() {
      if (stopAttached || !stop) return;
      stopAttached = true;
      if (stop.aborted) {
        finalizeAll('disconnected');
        return;
      }
      stop.addEventListener('abort', () => finalizeAll('disconnected'), { once: true });
    }
    return {
      async query(request, signal) {
        if (!view.active() || !current()) return requestUnavailable();
        if (signal?.aborted) return { status: 'cancelled' };
        if (pending >= limit) return requestUnavailable();
        ++pending;
        let held = true;
        const release = () => {
          if (held) --pending;
          held = false;
        };
        // A synchronous restart may run before this promise's finally block.
        const unsubscribe = view.onClose(release);
        let cancelled: AbortSignal | undefined;
        try {
          cancelled = stop && signal ? AbortSignal.any([stop, signal]) : stop ?? signal;
          cancelled?.addEventListener('abort', release, { once: true });
          const result = await view.query(request, cancelled);
          if (!view.active() || !current()) return requestUnavailable();
          return signal?.aborted ? { status: 'cancelled' } : result;
        } catch {
          return requestUnavailable();
        } finally {
          unsubscribe();
          cancelled?.removeEventListener('abort', release);
          release();
        }
      },
      onClose: view.onClose,
      observe(request, observer) {
        if (!observer || typeof observer !== 'object' || typeof observer.onEvent !== 'function') {
          throw new TypeError('View snapshot observer requires onEvent');
        }
        if (!view.active() || !current()) {
          return rejectViewSnapshot(observer, stop?.aborted ? 'disconnected' : 'unavailable');
        }
        ensureStopListener();
        if (stop?.aborted) return rejectViewSnapshot(observer, 'disconnected');
        if (typeof view.observe !== 'function') return rejectViewSnapshot(observer, 'unsupported');
        const entry: TrackedObserver = {
          original: observer,
          active: true,
          incarnation: 0
        };
        const proxy: ViewSnapshotObserver = {
          onEvent(event) {
            if (!entry.active || stop?.aborted || !view.active() || !current()) return;
            if (entry.incarnation !== 0 && event.incarnation !== entry.incarnation) return;
            observer.onEvent(event);
          },
          onClosed(closed) {
            if (!entry.active) return;
            entry.active = false;
            observed.delete(entry);
            entry.handle = undefined;
            const reason: ViewSnapshotCloseReason = stop?.aborted ? 'disconnected' : closed.reason;
            try {
              entry.original.onClosed?.(Object.freeze({
                type: 'closed' as const,
                incarnation: closed.incarnation,
                reason
              }));
            } catch { /* A close listener cannot block cleanup. */ }
          }
        };
        let underlying;
        try {
          underlying = view.observe(request, proxy);
        } catch (error) {
          entry.active = false;
          observed.delete(entry);
          throw error;
        }
        entry.incarnation = underlying.incarnation;
        if (!entry.active || !underlying.active()) {
          try { underlying.cancel(); } catch { /* Already released. */ }
          if (!entry.active) return underlying;
        }
        if (stop?.aborted) {
          try { underlying.cancel(); } catch { /* Continue finalizing. */ }
          finalize(entry, 'disconnected');
          return underlying;
        }
        entry.handle = underlying;
        observed.add(entry);
        return {
          incarnation: underlying.incarnation,
          refresh() {
            if (!entry.active) return;
            if (stop?.aborted || !view.active() || !current()) {
              finalize(entry, stop?.aborted ? 'disconnected' : 'unavailable');
              return;
            }
            underlying.refresh();
          },
          cancel() {
            if (!entry.active) return;
            entry.active = false;
            observed.delete(entry);
            const handle = entry.handle;
            entry.handle = undefined;
            if (handle) {
              try { handle.cancel(); } catch { /* Already released. */ }
            }
          },
          active: () => entry.active && underlying.active()
        };
      },
      observeDelta(request, observer) {
        if (!observer || typeof observer !== 'object' || typeof observer.onEvent !== 'function') {
          throw new TypeError('View delta observer requires onEvent');
        }
        if (!view.active() || !current()) {
          return rejectViewDelta(observer, stop?.aborted ? 'disconnected' : 'unavailable');
        }
        ensureStopListener();
        if (stop?.aborted) return rejectViewDelta(observer, 'disconnected');
        if (typeof view.observeDelta !== 'function') return rejectViewDelta(observer, 'unsupported');
        const entry: TrackedDeltaObserver = {
          original: observer,
          active: true,
          incarnation: 0
        };
        const proxy: ViewDeltaObserver = {
          onEvent(event) {
            if (!entry.active || stop?.aborted || !view.active() || !current()) return;
            if (entry.incarnation !== 0 && event.incarnation !== entry.incarnation) return;
            observer.onEvent(event);
          },
          onClosed(closed) {
            if (!entry.active) return;
            entry.active = false;
            observedDelta.delete(entry);
            entry.handle = undefined;
            const reason: ViewSnapshotCloseReason = stop?.aborted ? 'disconnected' : closed.reason;
            try {
              entry.original.onClosed?.(Object.freeze({
                type: 'closed' as const,
                incarnation: closed.incarnation,
                reason
              }));
            } catch { /* A close listener cannot block cleanup. */ }
          }
        };
        let underlying: ViewDeltaHandle;
        try {
          underlying = view.observeDelta(request, proxy);
        } catch (error) {
          entry.active = false;
          observedDelta.delete(entry);
          throw error;
        }
        entry.incarnation = underlying.incarnation;
        if (!entry.active || !underlying.active()) {
          try { underlying.cancel(); } catch { /* Already released. */ }
          if (!entry.active) return underlying;
        }
        if (stop?.aborted) {
          try { underlying.cancel(); } catch { /* Continue finalizing. */ }
          finalizeDelta(entry, 'disconnected');
          return underlying;
        }
        entry.handle = underlying;
        observedDelta.add(entry);
        return {
          incarnation: underlying.incarnation,
          refresh() {
            if (!entry.active) return;
            if (stop?.aborted || !view.active() || !current()) {
              finalizeDelta(entry, stop?.aborted ? 'disconnected' : 'unavailable');
              return;
            }
            underlying.refresh();
          },
          cancel() {
            if (!entry.active) return;
            entry.active = false;
            observedDelta.delete(entry);
            const handle = entry.handle;
            entry.handle = undefined;
            if (handle) {
              try { handle.cancel(); } catch { /* Already released. */ }
            }
          },
          active: () => entry.active && underlying.active()
        };
      }
    };
  }

  function authorize(peer: object) {
    try {
      const bound = admission?.authorizePeer?.(peer);
      if (!bound) return;
      const { channel, subject, scope, destination } = bound;
      if ([channel, subject, scope, destination].every(value => typeof value === 'string' && value.length > 0)) {
        return { channel, subject, scope, destination };
      }
    } catch { /* Unknown identity or destination denies access. */ }
  }

  return {
    openView(subject: string): ViewClient {
      // The original trusted direct port cannot bypass a configured peer policy.
      if (peerOnly || admission?.authorizePeer) return denied;
      const view = open(subject, () => true);
      return view ? bounded(view, () => true) : denied;
    },
    connectView(peer: object): ConnectedView | undefined {
      const binding = authorize(peer);
      if (!binding) return;
      const { channel, subject, scope, destination } = binding;
      const previous = channels.get(channel);
      if (!previous && channels.size >= limit) return;
      const controller = new AbortController();
      const listeners = new Set<() => void>();
      let unsubscribe: () => void;
      function disconnect() {
        if (controller.signal.aborted) return;
        if (channels.get(channel) === disconnect) channels.delete(channel);
        unsubscribe();
        controller.abort();
        for (const listener of listeners) {
          try { listener(); } catch { /* Close remaining subscriptions. */ }
        }
        listeners.clear();
      }
      const current = () => {
        if (controller.signal.aborted) return false;
        const verified = authorize(peer);
        const valid = channels.get(channel) === disconnect && verified?.channel === channel &&
          verified.subject === subject && verified.scope === scope && verified.destination === destination;
        if (!valid) disconnect();
        return valid;
      };
      const view = open(subject, current, Object.freeze({ scope, destination }));
      if (!view) return;
      unsubscribe = view.onClose(disconnect);
      channels.set(channel, disconnect);
      previous?.();
      const boundedView = bounded(view, current, controller.signal);
      return {
        query: boundedView.query,
        observe: boundedView.observe,
        observeDelta: boundedView.observeDelta,
        disconnect,
        onClose(listener) {
          const subscription = () => listener();
          if (!controller.signal.aborted) listeners.add(subscription);
          return () => { listeners.delete(subscription); };
        }
      };
    }
  };
}
