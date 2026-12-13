import type { ViewClient } from '@worknerve/contracts/view';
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
const denied: ViewClient = { query: async () => requestUnavailable(), onClose: () => () => {} };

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
      onClose: view.onClose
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
      return {
        query: bounded(view, current, controller.signal).query,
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
