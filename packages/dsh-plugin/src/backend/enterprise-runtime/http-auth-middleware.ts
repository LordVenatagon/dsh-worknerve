// Unified HTTP/SSE Owner Admission, CSRF/Origin Guard, Bounded JSON Reader,
// and Generation-Pinned Revocable SSE Stream Middleware (ADR-0005 / Wave 1).
// Zero `node:*` imports so it bundles cleanly into both `dist/dsh/host.js`
// and `@worknerve/dsh-plugin/backend`.

export type OwnerAdmissionResult = Readonly<{ ok: true }> | Readonly<{ ok: false; status: number }>;
export type OriginCheckOptions = Readonly<{ requireOwnerHeader?: boolean; requireCsrfHeader?: boolean }>;
export type OriginCheckResult = Readonly<{ ok: true }> | Readonly<{ ok: false; error: string }>;

export type AuthorizedSseStreamOptions = Readonly<{
  request: any;
  response: any;
  admit: () => boolean;
  currentGeneration: () => number | string | undefined;
  pinnedGeneration?: number | string;
  isAuthorized?: () => boolean;
  heartbeatMs?: number;
  onHeartbeat?: () => void;
  onClose?: () => void;
  registry?: Set<() => void>;
}>;

export type AuthorizedSseStreamHandle = Readonly<{
  readonly pinnedGeneration: number | string;
  isClosed: () => boolean;
  isStillAuthorized: () => boolean;
  write: (event: string, data: object) => boolean;
  closeWithRevoked: (reason?: string) => void;
  close: () => void;
}>;

const isLoopbackHost = (host: string): boolean => {
  const n = host.trim().toLowerCase();
  return n === '127.0.0.1' || n === 'localhost' || n === '[::1]' || n === '::1';
};

export function isLoopbackEquivalentOriginAndHost(originHeader: string, hostHeader: string): boolean {
  try {
    const o = new URL(originHeader);
    if ((o.protocol !== 'http:' && o.protocol !== 'https:') || o.username || o.password) return false;
    const h = new URL(`${o.protocol}//${hostHeader.trim()}`);
    if (h.username || h.password || h.pathname !== '/' || h.search || h.hash) return false;
    if (!isLoopbackHost(o.hostname) || !isLoopbackHost(h.hostname)) return false;
    const def = o.protocol === 'https:' ? '443' : '80';
    return (o.port || def) === (h.port || def);
  } catch {
    return false;
  }
}

export function admitOwner(
  ctx: any,
  request: any,
  onError?: (context: string, err: unknown) => void
): OwnerAdmissionResult {
  try {
    const admission = ctx?.connection?.admit?.(request);
    if (!admission || 'rejection' in admission || !admission.peer) {
      return { ok: false, status: typeof admission?.rejection === 'number' ? admission.rejection : 403 };
    }
    return admission.peer.principal?.kind === 'owner' ? { ok: true } : { ok: false, status: 403 };
  } catch (err) {
    onError?.('connection.admit', err);
    return { ok: false, status: 401 };
  }
}

export function verifyOriginAndCsrf(request: any, options: OriginCheckOptions = {}): OriginCheckResult {
  const requireOwner = options.requireOwnerHeader === true;
  const requireCsrf = options.requireCsrfHeader !== false;
  const hasOwner = request?.headers?.['x-worknerve-owner-action'] === '1';
  const hasControl = request?.headers?.['x-worknerve-control'] === '1';
  if (requireOwner ? !hasOwner : (requireCsrf && !hasOwner && !hasControl)) {
    return {
      ok: false,
      error: requireOwner ? 'Missing X-WorkNerve-Owner-Action header' : 'Missing X-WorkNerve-Owner-Action or X-WorkNerve-Control header'
    };
  }
  const crossErr = requireOwner ? 'Cross-origin owner action rejected' : 'Cross-origin action rejected';
  const secFetch = request?.headers?.['sec-fetch-site'];
  const origin = request?.headers?.origin;
  const host = request?.headers?.host;

  if (typeof origin === 'string' && origin.length > 0) {
    if (typeof host === 'string' && host.length > 0 && (origin === 'http://' + host || origin === 'https://' + host)) {
      if (typeof secFetch === 'string' && secFetch !== 'same-origin' && secFetch !== 'none') {
        return { ok: false, error: crossErr };
      }
      return { ok: true };
    }
    if (typeof host === 'string' && host.length > 0 && isLoopbackEquivalentOriginAndHost(origin, host)) {
      return { ok: true };
    }
    if (secFetch === 'cross-site') return { ok: false, error: crossErr };
    if (origin === 'null' || /^(?:app|dsh|electron|file):\/\//i.test(origin)) return { ok: true };
    return { ok: false, error: 'Origin mismatch rejected' };
  }

  if (typeof secFetch === 'string' && secFetch !== 'same-origin' && secFetch !== 'none') {
    const referer = request?.headers?.referer;
    if (typeof referer === 'string' && typeof host === 'string' && host.length > 0) {
      try {
        if (isLoopbackEquivalentOriginAndHost(new URL(referer).origin, host)) return { ok: true };
      } catch { /* ignore malformed referer */ }
    }
    return { ok: false, error: crossErr };
  }
  return { ok: true };
}

export function sameOriginOrLocalOwner(request: any, options?: OriginCheckOptions): boolean {
  return verifyOriginAndCsrf(request, options).ok;
}

export async function readJsonBounded(
  request: any,
  maxBytes = 256 * 1024
): Promise<Readonly<Record<string, unknown>>> {
  const chunks: Buffer[] = [];
  let total = 0;
  const input = request?.iterator?.({ destroyOnReturn: false }) ?? request;
  for await (const chunk of input) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.byteLength;
    if (total > maxBytes) throw new Error('Request body too large');
    chunks.push(buf);
  }
  if (total === 0) return {};
  const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    ? (parsed as Readonly<Record<string, unknown>>)
    : {};
}

export async function readJsonBoundedSafe(
  request: any,
  maxBytes = 64 * 1024
): Promise<Record<string, unknown> | undefined> {
  try {
    return { ...(await readJsonBounded(request, maxBytes)) };
  } catch {
    return undefined;
  }
}

export async function sha256Digest(text: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  return `sha256:${hex}`;
}

export function attachAuthorizedSseStream(options: AuthorizedSseStreamOptions): AuthorizedSseStreamHandle {
  const { response, admit, currentGeneration, isAuthorized, onHeartbeat, onClose, registry } = options;
  const pinnedGeneration: number | string = options.pinnedGeneration ?? currentGeneration() ?? 0;
  const heartbeatMs = Math.max(250, options.heartbeatMs ?? 4_000);

  response.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-store',
    Connection: 'keep-alive'
  });
  response.write(': connected\n\n');

  let seq = 0;
  let ended = false;
  let heartbeat: ReturnType<typeof setInterval> | undefined;

  const isOpen = (): boolean => !ended && !response.destroyed && !response.writableEnded;
  const isStillAuthorized = (): boolean =>
    isOpen() && admit() && currentGeneration() === pinnedGeneration && (!isAuthorized || isAuthorized());

  const emitRaw = (event: string, data: object): void => {
    if (response.destroyed || response.writableEnded) return;
    seq += 1;
    try {
      response.write(`id: ${String(pinnedGeneration)}:${seq}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    } catch {
      close();
    }
  };

  const close = (): void => {
    if (ended) return;
    ended = true;
    if (heartbeat !== undefined) { clearInterval(heartbeat); heartbeat = undefined; }
    registry?.delete(close);
    try { onClose?.(); } catch { /* isolate teardown */ }
    if (!response.destroyed && !response.writableEnded) response.end();
  };

  const closeWithRevoked = (reason = 'revoked'): void => {
    if (ended) return;
    emitRaw('closed', { type: 'closed', reason });
    close();
  };

  const write = (event: string, data: object): boolean => {
    if (!isOpen()) { close(); return false; }
    if (event === 'closed') { emitRaw('closed', data); close(); return false; }
    if (!isStillAuthorized()) { closeWithRevoked('revoked'); return false; }
    emitRaw(event, data);
    return true;
  };

  registry?.add(close);
  response.once?.('close', close);
  heartbeat = setInterval(() => {
    if (!isOpen()) { close(); return; }
    if (!isStillAuthorized()) { closeWithRevoked('revoked'); return; }
    if (!response.writableNeedDrain) {
      try { onHeartbeat?.(); } catch { /* isolate heartbeat */ }
      if (!ended) write('keepalive', {});
    }
  }, heartbeatMs);
  if (typeof heartbeat.unref === 'function') heartbeat.unref();

  return Object.freeze({ pinnedGeneration, isClosed: () => ended, isStillAuthorized, write, closeWithRevoked, close });
}
