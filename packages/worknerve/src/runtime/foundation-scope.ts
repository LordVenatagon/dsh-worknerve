import { Context, Effect, Layer, ManagedRuntime } from 'effect';

/** Own one bootstrap resource and interrupt tasks before disposing its layer. */
export function createFoundationScope<Resource>(acquire: () => Resource, release: (resource: Resource) => void | Promise<void>) {
  const service = Context.Service<Resource>('WorkNerve/FoundationResource');
  const layer = Layer.effect(service, Effect.acquireRelease(
    Effect.try({ try: acquire, catch: () => new Error('Foundation resource unavailable') }),
    resource => Effect.promise(async () => { await release(resource); })
  ));
  const runtime = ManagedRuntime.make(layer);
  const shutdown = new AbortController();

  return {
    ready: () => runtime.runPromise(service),
    run<T>(task: (resource: Resource, signal: AbortSignal) => Promise<T>, signal?: AbortSignal) {
      const lifetime = signal ? AbortSignal.any([signal, shutdown.signal]) : shutdown.signal;
      return runtime.runPromise(Effect.flatMap(service, resource => Effect.tryPromise({
        try: task.bind(undefined, resource),
        catch: () => new Error('Foundation operation unavailable')
      })), { signal: lifetime });
    },
    async close() {
      shutdown.abort();
      await runtime.dispose();
    }
  };
}
