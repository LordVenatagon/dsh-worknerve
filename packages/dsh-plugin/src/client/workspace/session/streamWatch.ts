// One deadline bounds the bootstrap or a missing business version. The
// independent keepalive only checks transport liveness. A healthy socket
// cannot postpone a missing snapshot, even during a burst of receipts.
export const responseTimeout = 8000;
export function watchStream(signal: AbortSignal, stalled: () => void, quiet: (waiting: boolean) => void) {
  let expected: ReturnType<typeof setTimeout> | undefined;
  let warning: ReturnType<typeof setTimeout> | undefined;
  let delayed = false;
  let idle: ReturnType<typeof setTimeout> | undefined;
  const received = () => {
    clearTimeout(expected);
    expected = undefined;
  };
  signal.addEventListener('abort', () => {
    received();
    clearTimeout(warning);
    clearTimeout(idle);
  }, { once: true });
  return {
    expectSnapshot() {
      expected ??= setTimeout(stalled, responseTimeout);
    },
    received,
    pulse() {
      // Enabled by the host's initial keepalive, also on a quiet workspace.
      // Allow three missed four-second intervals plus delivery jitter.
      clearTimeout(warning);
      clearTimeout(idle);
      warning = setTimeout(() => { delayed = true; quiet(true); }, 8500);
      idle = setTimeout(stalled, 14000);
      if (delayed) { delayed = false; quiet(false); }
    }
  };
}
