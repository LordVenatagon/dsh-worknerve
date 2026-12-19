import type { NextGenCalendarSubscription, NextGenWorkCalendar } from '@worknerve/contracts/nextgen';
import { mapCalendar, pinCalendar } from '../domains/adapter/calendar.ts';
import type { openNextGenStore } from '../infrastructure/sqlite-foundation.ts';

type CalendarStore = Pick<ReturnType<typeof openNextGenStore>,
  'getGrant' | 'subscribe' | 'calendarCheckpoint' | 'commitCalendar' | 'forgetCalendar'>;

/** One owner per configured source, not one upstream reader per open tab.
 * Sequence orders projections on this live stream. Only the provider's
 * checkpoint is durable. Every new grant must re-read its own baseline. */
export function subscribeCalendar(store: CalendarStore, source: NextGenCalendarSubscription) {
  const owner = source.subject;
  const target = pinCalendar(source);
  const listeners = new Set<() => void>();
  let current: NextGenWorkCalendar = { state: 'unavailable', sequence: 0 };
  let closeReader: (() => void) | undefined;
  let ready = Promise.resolve();
  let stopped = false;

  function publish(calendar: NextGenWorkCalendar) {
    current = Object.freeze(calendar);
    for (const notify of [...listeners]) {
      try { notify(); } catch { /* one disconnected tab must not block another */ }
    }
  }
  function unavailable() {
    if (current.state === 'current') publish({ state: 'unavailable', sequence: current.sequence + 1 });
  }

  function start() {
    if (stopped || !target || closeReader) return;
    const { subject, key, label } = target;
    const grant = store.getGrant(subject);
    if (!grant?.active) return;
    const scope = { subject, generation: grant.generation, key };
    const lifetime = new AbortController();
    const live = () => !lifetime.signal.aborted && store.getGrant(subject)?.generation === scope.generation;
    let unwatch: (() => void) | undefined;
    let pending: Promise<void> | undefined;
    let dirty = false;

    function stop() {
      lifetime.abort();
      const release = unwatch;
      unwatch = undefined;
      try { release?.(); } catch { /* the lifetime already fences queued hints */ }
    }

    function withdraw() {
      if (!live()) return;
      stop();
      unavailable();
      store.forgetCalendar(scope);
    }

    async function drain() {
      try {
        while (dirty && live()) {
          dirty = false;
          const signal = AbortSignal.any([lifetime.signal, AbortSignal.timeout(5000)]);
          let cancel: (() => void) | undefined;
          try {
            const deadline = new Promise<undefined>(resolve => {
              cancel = () => resolve(undefined);
              signal.addEventListener('abort', cancel, { once: true });
            });
            const previous = store.calendarCheckpoint(scope);
            const checkpoint = previous?.revision ?? 0;
            const raw = await Promise.race([source.read({ signal, checkpoint }), deadline]);
            if (!live() || dirty) continue;
            let reading = !signal.aborted && target && mapCalendar(target, raw);
            if (!reading) { unavailable(); continue; }
            // An ICS file has no monotonic whole-feed revision. A refresh
            // with identical normalized content reuses the original basis.
            if (previous && (target?.contentVersion || reading.revision === previous.revision) &&
              JSON.stringify([previous.days, previous.entries]) === JSON.stringify([reading.days, reading.entries])) {
              reading = { ...reading, revision: previous.revision, observedAt: previous.observedAt };
            }
            const result = store.commitCalendar(scope, reading);
            if (result === 'replayed' && current.state === 'current') continue;
            if (result !== 'ok' && result !== 'replayed') { unavailable(); continue; }
            publish({ ...reading, label, state: 'current', sequence: current.sequence + 1 });
          } catch {
            if (live() && !dirty) unavailable();
          } finally {
            if (cancel) signal.removeEventListener('abort', cancel);
          }
        }
      } finally { pending = undefined; }
    }

    function changed() {
      if (!live()) return Promise.resolve();
      dirty = true;
      // Multiple notifications in one turn and hints during a read coalesce.
      pending ??= Promise.resolve().then(drain);
      return pending;
    }

    closeReader = stop;
    try {
      // Subscribe first, then read. A synchronous revocation inside watch()
      // must also release the handle returned after that notification.
      unwatch = source.watch(changed, withdraw);
      if (!live()) stop();
      else ready = changed();
    } catch { stop(); unavailable(); }
  }

  const off = store.subscribe(event => {
    if ((event.type !== 'revoke' && event.type !== 'grant') || event.subject !== target?.subject) return;
    if (event.type === 'revoke') {
      closeReader?.();
      closeReader = undefined;
      unavailable();
    } else start();
  });
  start();

  return {
    ready: () => ready,
    projection(subject: string, businessTimeZone: string): NextGenWorkCalendar | undefined {
      if (subject !== owner) return undefined;
      if (current.state === 'current' && current.businessTimeZone !== businessTimeZone)
        return { state: 'unavailable', sequence: current.sequence };
      return current;
    },
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    close() {
      stopped = true;
      off();
      listeners.clear();
      closeReader?.();
    }
  };
}
