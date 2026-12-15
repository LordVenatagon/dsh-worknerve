import type {
  ViewClient,
  ViewDeltaFrame,
  ViewDeltaHandle,
  ViewDeltaObserver,
  ViewDeltaSnapshot,
  ViewRequest,
  ViewSnapshot,
  ViewSnapshotBasis,
  ViewSnapshotData,
  ViewSnapshotQuality
} from '@worknerve/contracts/view';
import type { StructureReport } from '@worknerve/contracts/structure';

// Formats an authoritative zoned instant in the confirmed business time zone.
// Planned dates (date-only) must NOT pass through this helper: they have no
// instant and are displayed verbatim without host/browser time-zone shifting.
export function formatBusinessZonedTime(instant: string, timeZone: string): string {
  if (typeof instant !== 'string' || typeof timeZone !== 'string') return '';
  if (!/(?:Z|[+-]\d{2}:\d{2})$/.test(instant) || !instant.includes('T')) return '';
  const parsed = Date.parse(instant);
  if (!Number.isFinite(parsed)) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
    }).formatToParts(new Date(parsed));
    const pick = (type: string) => parts.find(part => part.type === type)?.value ?? '';
    const year = pick('year');
    const month = pick('month');
    const day = pick('day');
    const hour = pick('hour');
    const minute = pick('minute');
    const second = pick('second');
    if (![year, month, day, hour, minute, second].every(Boolean)) return '';
    return `${year}-${month}-${day} ${hour}:${minute}:${second}`;
  } catch {
    return '';
  }
}

// Developer diagnostic projection only; not Atlas UI or an authorized business view.
export function structureLabel(report: StructureReport): string {
  return `Structure: ${report.lifecycle}; business: ${report.availability}`;
}

export async function renderRequirementView(view: ViewClient): Promise<string> {
  const result = await view.query({ capability: 'requirements.read' });
  if (result.status !== 'ok') return result.status;
  if (!('requirements' in result)) return 'unsupported';

  const rows = result.requirements.map(({ id, title, plannedDate }) => id + ' ' + title + ' · ' + plannedDate);
  if (result.coverage === 'unknown') rows.push('Coverage unknown');
  return rows.length ? rows.join('\n') : 'No visible requirements';
}

function renderSnapshotData(result: ViewSnapshotData): string {
  if (!('requirements' in result)) return 'unsupported';
  const rows = result.requirements.map(({ id, title, plannedDate }) => id + ' ' + title + ' · ' + plannedDate);
  if (result.coverage === 'unknown') rows.push('Coverage unknown');
  return rows.length ? rows.join('\n') : 'No visible requirements';
}

// Pure client-side view store state (DD09 §2). All validation/application is
// done by the actual ViewClient; this store only atomically swaps the complete
// published visible state and clears controlled data on revocation/close.
export type ViewDeltaClientState =
  | Readonly<{ kind: 'loading' }>
  | Readonly<{
      kind: 'ready';
      view: ViewSnapshotData;
      basis: ViewSnapshotBasis;
      quality: ViewSnapshotQuality;
      mode: 'delta' | 'invalidation' | 'polling';
      source: 'delta' | 'fallback';
      revision?: number;
    }>
  | Readonly<{
      kind: 'stale';
      view: ViewSnapshotData;
      basis: ViewSnapshotBasis;
      quality: ViewSnapshotQuality;
      mode: 'delta' | 'invalidation' | 'polling';
      source: 'delta' | 'fallback';
      revision?: number;
      reason: string;
    }>
  | Readonly<{ kind: 'unavailable'; reason: string }>;

export interface ViewDeltaClientStore {
  getSnapshot(): ViewDeltaClientState;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

function stateFromDeltaSnapshot(
  snapshot: ViewDeltaSnapshot | ViewSnapshot,
  source: 'delta' | 'fallback'
): ViewDeltaClientState {
  if (snapshot.mode === 'delta') {
    return Object.freeze({
      kind: 'ready' as const,
      view: snapshot.result,
      basis: snapshot.basis,
      quality: snapshot.quality,
      mode: 'delta' as const,
      source: 'delta' as const,
      revision: (snapshot as ViewDeltaSnapshot).revision
    });
  }
  return Object.freeze({
    kind: 'ready' as const,
    view: snapshot.result,
    basis: snapshot.basis,
    quality: snapshot.quality,
    mode: snapshot.mode,
    source: 'fallback' as const
  });
}

function stateFromFrame(frame: ViewDeltaFrame): ViewDeltaClientState {
  return Object.freeze({
    kind: 'ready' as const,
    view: frame.result,
    basis: frame.basis,
    quality: frame.quality,
    mode: 'delta' as const,
    source: 'delta' as const,
    revision: frame.revision
  });
}

// Creates a useSyncExternalStore-compatible view store bound to the real
// ViewClient opt-in Delta lifecycle. It never receives partial collection
// state: each update replaces the complete visible result atomically. An
// invalidate event marks the previous complete view stale while the authorized
// refetch is in flight; any terminal close clears the view entirely so a
// revoked/old handle cannot keep displaying or resurrect old controlled data.
export function createViewDeltaStore(view: ViewClient, request: ViewRequest): ViewDeltaClientStore {
  let state: ViewDeltaClientState = Object.freeze({ kind: 'loading' as const });
  let disposed = false;
  let closed = false;
  let expectedIncarnation: number | undefined;
  let lastEventIncarnation: number | undefined;
  let lastSequence = 0;
  let handle: ViewDeltaHandle | undefined;
  let unsubscribeLegacy: (() => void) | undefined;
  const listeners = new Set<() => void>();

  function publish(next: ViewDeltaClientState) {
    if (disposed) return;
    state = next;
    for (const listener of [...listeners]) {
      try { listener(); } catch { /* One render listener cannot block others. */ }
    }
  }

  function onClosed(closedEvent: { reason: string }) {
    if (disposed || closed) return;
    closed = true;
    publish(Object.freeze({ kind: 'unavailable' as const, reason: closedEvent.reason }));
  }

  function acceptEvent(event: { incarnation: number; sequence: number }) {
    if (disposed || closed) return false;
    if (!Number.isSafeInteger(event.sequence) || event.sequence <= lastSequence) return false;
    if (expectedIncarnation !== undefined && event.incarnation !== expectedIncarnation) return false;
    if (lastEventIncarnation !== undefined && event.incarnation !== lastEventIncarnation) return false;
    lastEventIncarnation = event.incarnation;
    lastSequence = event.sequence;
    return true;
  }

  if (typeof view.observeDelta === 'function') {
    const observer: ViewDeltaObserver = {
      onEvent(event) {
        if (!acceptEvent(event)) return;
        if (event.type === 'snapshot') {
          publish(stateFromDeltaSnapshot(event.snapshot, event.reason === 'fallback' ? 'fallback' : 'delta'));
        } else if (event.type === 'delta') {
          publish(stateFromFrame(event.frame));
        } else if (state.kind === 'ready' || state.kind === 'stale') {
          publish(Object.freeze({
            kind: 'stale' as const,
            view: state.view,
            basis: state.basis,
            quality: state.quality,
            mode: state.mode,
            source: state.source,
            ...(state.revision === undefined ? {} : { revision: state.revision }),
            reason: event.reason
          }));
        }
      },
      onClosed(closed) {
        onClosed(closed);
      }
    };
    handle = view.observeDelta(request, observer);
    if (disposed || closed) {
      try { handle.cancel(); } catch { /* Already closed. */ }
    } else if (lastEventIncarnation !== undefined && lastEventIncarnation !== handle.incarnation) {
      closed = true;
      try { handle.cancel(); } catch { /* Already closed. */ }
      publish(Object.freeze({ kind: 'unavailable' as const, reason: 'error' }));
    } else {
      expectedIncarnation = handle.incarnation;
    }
  } else if (typeof view.observe === 'function') {
    // Legacy fake clients without the additive method still work through the
    // existing Snapshot lifecycle (no codec or Node runtime in the browser).
    const stop = view.observe(request, {
      onEvent(event) {
        if (!acceptEvent(event)) return;
        if (event.type === 'snapshot') {
          publish(stateFromDeltaSnapshot(event.snapshot, 'fallback'));
        } else if (state.kind === 'ready' || state.kind === 'stale') {
          publish(Object.freeze({
            kind: 'stale' as const,
            view: state.view,
            basis: state.basis,
            quality: state.quality,
            mode: state.mode,
            source: state.source,
            ...(state.revision === undefined ? {} : { revision: state.revision }),
            reason: event.reason
          }));
        }
      },
      onClosed(closed) {
        onClosed(closed);
      }
    });
    unsubscribeLegacy = () => stop.cancel();
    if (disposed || closed) {
      try { stop.cancel(); } catch { /* Already closed. */ }
    } else if (lastEventIncarnation !== undefined && lastEventIncarnation !== stop.incarnation) {
      closed = true;
      try { stop.cancel(); } catch { /* Already closed. */ }
      publish(Object.freeze({ kind: 'unavailable' as const, reason: 'error' }));
    } else {
      expectedIncarnation = stop.incarnation;
    }
  } else {
    state = Object.freeze({ kind: 'unavailable' as const, reason: 'unsupported' });
  }

  return {
    getSnapshot: () => state,
    subscribe(listener) {
      if (disposed || typeof listener !== 'function') return () => {};
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      try { handle?.cancel(); } catch { /* Release the listener. */ }
      try { unsubscribeLegacy?.(); } catch { /* Release the listener. */ }
      handle = undefined;
      unsubscribeLegacy = undefined;
      listeners.clear();
    }
  };
}

export function renderViewDeltaState(state: ViewDeltaClientState): string {
  if (state.kind === 'loading') return 'loading';
  if (state.kind === 'unavailable') return state.reason;
  const rendered = renderSnapshotData(state.view);
  return state.kind === 'stale' ? 'stale\n' + rendered : rendered;
}
