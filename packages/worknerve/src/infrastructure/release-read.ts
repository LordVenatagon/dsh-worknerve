import { parseStrictJson } from '@worknerve/contracts/delta';

// One compiled GET operation on one synthetic loopback service. The next
// token is data, never a URL. A single decoded-byte budget and abort signal
// cover the whole attempt, including compressed/chunked continuation pages.
export function releaseReadPort(binding: Readonly<{
  port: number; tenant: 'orchid' | 'cedar'; after: number; signal: AbortSignal; authorized(): boolean;
}>) {
  const { tenant, port, after, signal } = binding;
  const path = 'http://127.0.0.1:' + port + '/change-desk/' + tenant + '/R-101/audit?since=' + after;
  let remaining = 64 * 1024;
  return async (cursor: string | null) => {
    const unavailable = { status: 'unavailable' } as const;
    const invalid = { status: 'invalid' } as const;
    if (signal.aborted || !binding.authorized()) return unavailable;
    if ((tenant !== 'cedar' && tenant !== 'orchid') || !Number.isSafeInteger(port) || port < 1 || port > 65535 ||
      !Number.isSafeInteger(after) || after < 0 || (cursor !== null && !/^[A-Za-z0-9._-]{1,80}$/.test(cursor))) return invalid;
    try {
      const response = await fetch(path + (cursor === null ? '' : '&cursor=' + encodeURIComponent(cursor)), {
        method: 'GET', redirect: 'error', credentials: 'omit', headers: { accept: 'application/json' }, signal
      });
      if (response.status !== 200) {
        await response.body?.cancel();
        return response.status === 204 ? { status: 'unchanged' } as const : unavailable;
      }
      if (!response.body || response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
        await response.body?.cancel();
        return invalid;
      }
      const reader = response.body.getReader();
      const bytes = new Uint8Array(remaining);
      let size = 0;
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        remaining -= chunk.value.length;
        if (remaining < 0) { await reader.cancel(); return invalid; }
        bytes.set(chunk.value, size);
        size += chunk.value.length;
      }
      if (signal.aborted || !binding.authorized()) return unavailable;
      try {
        const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, size));
        const parsed = parseStrictJson(text);
        return parsed.ok ? { status: 'ok', body: parsed.value } as const : invalid;
      } catch { return invalid; }
    } catch { return unavailable; }
  };
}
