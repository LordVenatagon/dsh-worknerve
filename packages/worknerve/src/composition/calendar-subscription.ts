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
    let recovery: 'automatic' | 'trailing' | 'paused' = 'automatic';
    let scheduled: { waiting: Promise<void>; hint(): void; flush(): void; cancel(): void } | undefined;

    function stop() {
      lifetime.abort();
      scheduled?.cancel();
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

    // One slot for the whole subscription. Even fast, sequential hints from
    // different event-loop turns share a read. Only a burst after retry
    // exhaustion must go quiet before it can start another recovery cycle.
    function defer(kind: 'retry' | 'batch' | 'quiet', delay: number) {
      let finish!: (value?: Promise<void>) => void;
      const waiting = new Promise<void>(resolve => { finish = resolve; });
      let busy = false;
      function dispatch(manual = false) {
        scheduled = undefined;
        recovery = kind === 'quiet' && !manual ? 'trailing' : 'automatic';
        if (kind !== 'retry' && recovery === 'automatic') retries = 0;
        finish(connect());
      }
      function wake() {
        if (!busy) return dispatch();
        busy = false;
        timer = setTimeout(wake, delay);
      }
      let timer = setTimeout(wake, delay);
      if (kind === 'retry') timer.unref();
      scheduled = {
        waiting,
        hint() { if (kind === 'quiet') busy = true; },
        flush() { if (kind !== 'retry') { clearTimeout(timer); dispatch(true); } },
        cancel() { clearTimeout(timer); scheduled = undefined; finish(); }
      };
      return waiting;
    }

    function recover() {
      unavailable();
      if (!live() || scheduled) return;
      if (retries < 3) defer('retry', 1500 * 2 ** retries++ + Math.floor(Math.random() * 500));
      // A publication may have arrived *during* the last failed attempt.
      // Give it the same quiet read as a later hint, without letting a
      // transport that echoes a notification on every failure re-arm itself.
      else if (recovery === 'trailing') recovery = 'paused';
      else if (dirty) defer('quiet', 1500);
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

    function changed(manual: boolean) {
      if (!live() || !unwatch) return Promise.resolve();
      if (scheduled) {
        const { waiting, flush, hint } = scheduled;
        if (manual) flush();
        else hint();
        return waiting;
      }
      if (!pending && !manual) {
        // Transport echoes can arrive even after the failing read settles.
        // A failed trailing read needs an explicit refresh or new session.
        if (recovery === 'paused') return Promise.resolve();
        return retries >= 3 ? defer('quiet', 1500) : defer('batch', 250);
      }
      if (!pending) { retries = 0; recovery = 'automatic'; }
      return request();
    }

    function connect(): Promise<void> {
      if (!live()) return Promise.resolve();
      if (!unwatch) {
        // Ignore callbacks retained by a failed registration. A withdrawal
        // inside watch() must still release its eventual handle exactly once.
        let valid = true;
        try {
          unwatch = source.watch(() => valid ? changed(false) : Promise.resolve(),
            () => { if (valid) withdraw(); }, () => valid ? changed(true) : Promise.resolve());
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
