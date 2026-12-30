/** Own one bootstrap resource and interrupt tasks before disposing it (zero external deps, Node 24+). */
export function createFoundationScope<Resource>(
  acquire: () => Resource,
  release: (resource: Resource) => void | Promise<void>
) {
  const shutdown = new AbortController();
  let acquired = false;
  let closed = false;
  let resourceValue: Resource | undefined;
  let releasePromise: Promise<void> | undefined;

  const ensureResource = (): Resource => {
    if (closed || shutdown.signal.aborted) {
      throw new Error('Foundation resource unavailable');
    }
    if (!acquired) {
      try {
        resourceValue = acquire();
        acquired = true;
      } catch {
        throw new Error('Foundation resource unavailable');
      }
    }
    return resourceValue as Resource;
  };

  return {
    async ready(): Promise<Resource> {
      return ensureResource();
    },
    async run<T>(task: (resource: Resource, signal: AbortSignal) => Promise<T>, signal?: AbortSignal): Promise<T> {
      const resource = ensureResource();
      const lifetime = signal ? AbortSignal.any([signal, shutdown.signal]) : shutdown.signal;
      if (lifetime.aborted) {
        throw new Error('Foundation operation unavailable');
      }
      try {
        return await task(resource, lifetime);
      } catch {
        throw new Error('Foundation operation unavailable');
      }
    },
    async close(): Promise<void> {
      if (releasePromise) return releasePromise;
      closed = true;
      shutdown.abort();
      releasePromise = (async () => {
        if (acquired) {
          acquired = false;
          const r = resourceValue as Resource;
          resourceValue = undefined;
          await release(r);
        }
      })();
      await releasePromise;
    }
  };
}
