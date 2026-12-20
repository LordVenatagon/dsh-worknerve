import type { createNextGenWorkspaceRuntime } from '@worknerve/core/structure';
import { createHttpSyntheticRequirementsSource, readRequirementReadUnit } from './synthetic-source.ts';

type Runtime = ReturnType<typeof createNextGenWorkspaceRuntime>;
type Source = NonNullable<Parameters<typeof createNextGenWorkspaceRuntime>[0]['r101Source']>;
type Health = 'connecting' | 'current' | 'gap' | 'unavailable' | 'invalid';

// An explicit isolated synthetic provider only. The stable ID in the path
// survives ephemeral ports. No hostnames, redirects, credentials or query.
export function scheduleFeed(source: string | Readonly<{ audit: Source }>, trace: boolean) {
  const url = typeof source === 'string' ? source : undefined;
  const match = url && /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})\/requirements\/([a-zA-Z0-9_-]{1,64})$/.exec(url);
  if (url !== undefined && (!match || Number(match[1]) > 65535 || new URL(url).href !== url))
    throw new Error('Invalid local schedule provider');
  let state: Health = 'connecting';
  const listeners = new Set<(status: Health) => void>();
  let lifetime: AbortController | undefined;
  let generation: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function publish(status: Health) {
    if (state === status) return;
    state = status;
    for (const listener of [...listeners]) {
      try { listener(status); } catch { /* isolate disconnected streams */ }
    }
  }
  function stop() {
    clearTimeout(timer);
    lifetime?.abort();
    lifetime = undefined;
    generation = undefined;
    state = 'connecting';
  }
  function start(runtime: Runtime) {
    const view = runtime.openView(runtime.subject);
    if (!view || generation === view.generation) return;
    if (lifetime) stop();
    generation = view.generation;
    lifetime = new AbortController();
    const { signal } = lifetime;
    const pending = () => view.hasR101Gap();
    if (pending()) publish('gap');
    let failures = 0;
    async function poll() {
      if (signal.aborted) return;
      const outcome = await (url === undefined ? runtime.pollR101(signal) : runtime.receiveR101(after =>
        readRequirementReadUnit(createHttpSyntheticRequirementsSource(url, { after, signal }), { acceptDelivery: true })))
        .catch(() => 'unavailable' as const);
      if (signal.aborted) return;
      if (outcome === 'revoked') return stop();
      const ok = outcome === 'ok' || outcome === 'replayed';
      // "No change" and a successful intermediate commit both leave a
      // previously observed gap open. Keep polling from the durable cursor.
      publish(outcome === 'gap' || (ok && pending()) ? 'gap'
        : ok ? 'current' : outcome === 'unavailable' || outcome === 'rate-limited' ? 'unavailable' : 'invalid');
      failures = ok ? 0 : Math.min(failures + 1, 3);
      if (trace && outcome !== 'replayed') console.log('WORKNERVE_NEXTGEN_R101 ' + outcome);
      if (signal.aborted) return;
      const jitter = outcome === 'rate-limited' ? Math.floor(Math.random() * 500) : 0;
      timer = setTimeout(poll, 1500 * 2 ** failures + jitter);
      timer.unref();
    }
    void poll();
  }

  return {
    binding: typeof source === 'string' ? { r101Stream: match![2] } : { r101Source: source.audit },
    start, stop,
    subscribe(listener: (status: Health) => void) {
      listener(state);
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
}
