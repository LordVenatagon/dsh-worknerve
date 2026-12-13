type Release = () => void | Promise<void>;
export type AcquireResource = () => Release;

export interface RuntimeGeneration {
  active(): boolean;
  onClose(listener: () => void): () => void;
}

// Preserve the synchronous entry point for synchronous owners. Once a finalizer
// suspends, dependent resources must stay alive until that finalizer settles.
function releaseAll(releases: Release[]): boolean | Promise<boolean> {
  let complete = true;
  function next(): boolean | Promise<boolean> {
    while (releases.length) {
      const release = releases.pop()!;
      try {
        const result = release();
        if (result && typeof result.then === 'function') {
          return Promise.resolve(result).then(next, () => { complete = false; return next(); });
        }
      } catch {
        complete = false;
      }
    }
    return complete;
  }
  return next();
}

export function createRuntime(resources: readonly AcquireResource[]) {
  let state: 'stopped' | 'starting' | 'started' | 'closing' | 'failed' = 'stopped';
  let cleanup: Release[] = [];
  let draining: Promise<boolean> | undefined;
  let generation: RuntimeGeneration | undefined;
  let listeners = new Set<() => void>();

  function shutdown(): 'closed' | 'unavailable' {
    state = 'closing';
    generation = undefined;
    const closed = listeners;
    listeners = new Set();
    function finish(released: boolean) {
      for (const listener of closed) {
        closed.delete(listener);
        try { listener(); } catch { /* A notification cannot prevent cleanup. */ }
      }
      state = released ? 'stopped' : 'failed';
      draining = undefined;
      return released;
    }
    const released = releaseAll(cleanup);
    if (typeof released === 'boolean') return finish(released) ? 'closed' : 'unavailable';
    draining = released.then(finish);
    return 'unavailable';
  }

  return {
    start(): 'started' | 'unavailable' {
      if (state === 'started') return 'started';
      if (state !== 'stopped') return 'unavailable';
      state = 'starting';
      try {
        for (const acquire of resources) {
          if (state !== 'starting') break;
          cleanup.push(acquire());
        }
      } catch {
        shutdown();
        return 'unavailable';
      }
      if (state !== 'starting') {
        shutdown();
        return 'unavailable';
      }
      const currentListeners = listeners;
      const current: RuntimeGeneration = {
        active: () => generation === current,
        onClose(listener) {
          if (!current.active()) return () => {};
          const subscription = () => listener();
          currentListeners.add(subscription);
          return () => { currentListeners.delete(subscription); };
        }
      };
      generation = current;
      state = 'started';
      return 'started';
    },

    close(): 'closed' | 'unavailable' {
      if (state === 'stopped') return 'closed';
      if (state === 'failed' || state === 'closing') return 'unavailable';
      if (state === 'starting') {
        state = 'closing';
        return 'unavailable';
      }
      return shutdown();
    },

    released: () => draining ?? Promise.resolve(state === 'stopped'),
    generation: () => generation
  };
}
