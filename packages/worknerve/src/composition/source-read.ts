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
