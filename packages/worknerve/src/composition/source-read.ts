// One deadline covers the whole read, including all continuations. A reader
// that ignores cancellation cannot hold up a newer authorized observation.
export async function boundedSourceRead<T>(lifetime: AbortSignal, read: (signal: AbortSignal) => Promise<T>) {
  if (lifetime.aborted) return;
  const signal = AbortSignal.any([lifetime, AbortSignal.timeout(5000)]);
  let cancel: () => void;
  const cancelled = new Promise<undefined>(resolve => {
    cancel = () => resolve(undefined);
    signal.addEventListener('abort', cancel, { once: true });
  });
  try {
    const result = await Promise.race([read(signal), cancelled]);
    return signal.aborted ? undefined : result;
  } finally {
    signal.removeEventListener('abort', cancel!);
  }
}

/** One pinned unit owns the transport. A caller can abandon its own ticket
 * without aborting other callers or retaining its listener until timeout. */
export function sharedSourceRead<T>(read: (lifetime: AbortSignal) => Promise<T>, unavailable: T) {
  type Flight = { controller: AbortController; tickets: Set<(value: T) => void> };
  let active: Flight | undefined;

  async function run(flight: Flight) {
    const result = await read(flight.controller.signal).catch(() => unavailable);
    if (active === flight) active = undefined;
    for (const finish of flight.tickets) finish(result);
  }

  function request(signal?: AbortSignal) {
    if (signal?.aborted) return Promise.resolve(unavailable);
    const current = active && !active.controller.signal.aborted ? active : undefined;
    const flight: Flight = current ?? { controller: new AbortController(), tickets: new Set() };
    const ticket = new Promise<T>(resolve => {
      function finish(value: T) {
        signal?.removeEventListener('abort', leave);
        flight.tickets.delete(finish);
        resolve(value);
      }
      function leave() {
        finish(unavailable);
        if (!flight.tickets.size) flight.controller.abort();
      }
      flight.tickets.add(finish);
      signal?.addEventListener('abort', leave, { once: true });
    });
    if (!current) {
      active = flight;
      void run(flight);
    }
    return ticket;
  }
  return { request, abort: () => active?.controller.abort() };
}
