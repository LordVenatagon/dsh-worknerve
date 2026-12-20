import type { NextGenCalendarSubscription, NextGenWorkCalendar } from '@worknerve/contracts/nextgen';
import { mapCalendar, pinCalendar } from '../domains/adapter/calendar.ts';
import type { openNextGenStore } from '../infrastructure/sqlite-foundation.ts';
import { boundedSourceRead } from './source-read.ts';

type CalendarStore = Pick<ReturnType<typeof openNextGenStore>,
  'getGrant' | 'subscribe' | 'calendarCheckpoint' | 'commitCalendar' | 'forgetCalendar'> &
  { calendarAllowed?: () => boolean };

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
    if (stopped || !target || closeReader || store.calendarAllowed?.() === false) return;
    const { subject, key, label } = target;
    const grant = store.getGrant(subject);
    if (!grant?.active) return;
    const scope = { subject, generation: grant.generation, key };
    const lifetime = new AbortController();
    const live = () => {
      if (lifetime.signal.aborted) return false;
      const current = store.getGrant(subject);
      return current?.active && current.generation === scope.generation && store.calendarAllowed?.() !== false;
    };
    let unwatch: (() => void) | undefined;
    let pending: Promise<void> | undefined;
    let dirty = false;
    let retries = 0;
    let recovery: { waiting: Promise<void>; cancel(): void } | undefined;

    function stop() {
      lifetime.abort();
      recovery?.cancel();
      recovery = undefined;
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

    // The watch and the initial read share a small recovery budget. Waiting
    // holds no read slot. A long suspension fires one timer, never a backlog.
    function recover() {
      unavailable();
      if (!live() || recovery || retries >= 3) return;
      const delay = 1500 * 2 ** retries++ + Math.floor(Math.random() * 500);
      let finish!: (value?: Promise<void>) => void;
      const waiting = new Promise<void>(resolve => { finish = resolve; });
      const timer = setTimeout(() => {
        recovery = undefined;
        finish(connect());
      }, delay);
      timer.unref();
      recovery = { waiting, cancel() { clearTimeout(timer); finish(); } };
    }

    async function drain() {
      try {
        // A hint supersedes an in-flight observation. Permit one immediate
        // follow-up, then yield to the source's backoff even under a storm.
        for (let pass = 0; pass < 2 && dirty && live(); pass++) {
          dirty = false;
          try {
            const previous = store.calendarCheckpoint(scope);
            const checkpoint = previous?.revision ?? 0;
            const raw = await boundedSourceRead(lifetime.signal, signal => source.read({ signal, checkpoint }));
            if (!live()) return;
            if (raw === undefined) return recover();
            if (dirty) continue;
            let reading = target && mapCalendar(target, raw);
            if (!reading) { unavailable(); continue; }
            // An ICS file has no monotonic whole-feed revision. A refresh
            // with identical normalized content reuses the original basis.
            if (previous && (target?.contentVersion || reading.revision === previous.revision) &&
              JSON.stringify([previous.days, previous.entries]) === JSON.stringify([reading.days, reading.entries])) {
              reading = { ...reading, revision: previous.revision, observedAt: previous.observedAt };
            }
            const result = store.commitCalendar(scope, reading);
            if (result === 'ok' || result === 'replayed') retries = 0;
            if (result === 'replayed' && current.state === 'current') continue;
            if (result !== 'ok' && result !== 'replayed') { unavailable(); continue; }
            publish({ ...reading, label, state: 'current', sequence: current.sequence + 1 });
          } catch (error) {
            if (!live()) return;
            if (!(error instanceof SyntaxError)) return recover();
            unavailable();
          }
        }
        if (dirty && live()) recover();
      } finally { pending = undefined; }
    }

    function request() {
      dirty = true;
      pending ??= Promise.resolve().then(drain);
      return pending;
    }

    function changed() {
      if (!live() || !unwatch) return Promise.resolve();
      if (recovery) return recovery.waiting;
      if (!pending) retries = 0;
      return request();
    }

    function connect(): Promise<void> {
      if (!live()) return Promise.resolve();
      if (!unwatch) {
        // Ignore callbacks retained by a failed registration. A withdrawal
        // inside watch() must still release its eventual handle exactly once.
        let valid = true;
        try {
          unwatch = source.watch(() => valid ? changed() : Promise.resolve(), () => { if (valid) withdraw(); });
        } catch {
          valid = false;
          if (live()) recover();
          return Promise.resolve();
        }
        if (!live()) { stop(); return Promise.resolve(); }
      }
      return request();
    }

    closeReader = stop;
    ready = connect();
  }

  const off = store.subscribe(event => {
    if ((event.type !== 'revoke' && event.type !== 'grant' && event.type !== 'calendar-access') ||
      event.subject !== target?.subject) return;
    if (event.type === 'revoke' || store.calendarAllowed?.() === false) {
      closeReader?.();
      closeReader = undefined;
      unavailable();
    } else start();
  });
  start();

  return {
    start,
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
