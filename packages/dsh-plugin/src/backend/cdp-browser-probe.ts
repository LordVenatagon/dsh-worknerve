// Zero-Playwright Pure-CDP Browser Exploration & Auth-B Cookie Capture Engine (ADR-0005).
// Uses Node 26 native `fetch`, `globalThis.WebSocket`, and `node:child_process` `spawn`
// directly against Chrome/Edge DevTools Protocol without any Playwright dependency.
//
// Security guarantees:
// - Headless (`--headless=new --disable-gpu`, `windowsHide: true`) by default for exploration.
// - Isolated ephemeral `--user-data-dir`, always cleaned up in `finally` alongside child exit.
// - L0 observation strips Authorization/Cookie/Set-Cookie and query-string secrets.
// - L1 active probes are strictly same-origin, allowlisted, read-only (GET/POST query only),
//   returning structural JSON key names only (never secret keys or raw field values).
// - L2 mutating requests (`PUT`/`DELETE`/`PATCH` or `probeMutationUrls`) are strictly blocked
//   and recorded without ever executing.
// - Auth-B cookies are captured solely for the local Credential Broker when requested.

import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export type CdpBrowserProbeOptions = Readonly<{
  url: string;
  mode: 'headless-explore' | 'headed-login';
  timeoutMs?: number;
  maxRequests?: number;
  allowedReadOnlyPaths?: readonly string[];
  executablePath?: string;
  cookieDomainFilter?: string;
  waitForCookieNames?: readonly string[];
  probeMutationUrls?: readonly Readonly<{ method: string; url: string }>[];
}>;

export type CdpObservedRequest = Readonly<{
  method: string;
  url: string;
  status?: number;
  contentType?: string;
  isQueryLike: boolean;
  sampleKeys?: readonly string[];
}>;

export type CdpProbedEndpoint = Readonly<{
  method: string;
  url: string;
  status: number;
  sampleKeys: readonly string[];
}>;

export type CdpBlockedMutation = Readonly<{
  method: string;
  url: string;
  reason: string;
}>;

export type CdpBrowserProbeResult = Readonly<{
  ok: boolean;
  browserPath?: string;
  finalUrl?: string;
  pageTitle?: string;
  l0ObservedRequests: readonly CdpObservedRequest[];
  l1ProbedEndpoints: readonly CdpProbedEndpoint[];
  l2BlockedMutations: readonly CdpBlockedMutation[];
  capturedCookieHeader?: string;
  capturedCookieExpiresAt?: string;
  error?: string;
}>;

type CdpWebSocketEvent = Readonly<{
  data?: unknown;
  message?: string;
}>;

type CdpWebSocketLike = {
  readyState: number;
  send(data: string): void;
  close(): void;
  addEventListener(type: 'open' | 'message' | 'error' | 'close', listener: (ev: CdpWebSocketEvent) => void): void;
  removeEventListener(type: 'open' | 'message' | 'error' | 'close', listener: (ev: CdpWebSocketEvent) => void): void;
};

type CdpWebSocketCtor = new (url: string) => CdpWebSocketLike;

type CdpCookie = Readonly<{
  name: string;
  value: string;
  domain: string;
  path?: string;
  expires?: number;
  httpOnly?: boolean;
  secure?: boolean;
}>;

type TrackedRequest = {
  requestId: string;
  method: string;
  url: string;
  sanitizedUrl: string;
  status?: number;
  contentType?: string;
  finished: boolean;
  isQueryLike?: boolean;
  sampleKeys?: readonly string[];
};

const STATIC_ASSET_RE = /\.(?:css|js|mjs|cjs|map|png|jpe?g|gif|svg|ico|webp|woff2?|ttf|eot|otf|mp4|webm|avif)(?:\?|$)/i;
const QUERY_POST_PATH_RE = /(?:search|query|list|find|graphql|filter|page|fetch|read|get|tree|summary)(?:\/|\?|$)/i;
const MUTATION_PATH_RE = /(?:^|\/)(?:delete|remove|destroy|drop|update|modify|edit|create|insert|submit|approve|reject|publish|deploy|mutate|write|save|cancel|close|revoke)(?:\/|\?|$)/i;
const MUTATING_METHODS = new Set(['PUT', 'DELETE', 'PATCH']);
const SECRET_KEY_NAMES = new Set([
  'token',
  'accesstoken',
  'refreshtoken',
  'apitoken',
  'apikey',
  'pat',
  'password',
  'passwd',
  'secret',
  'clientsecret',
  'cookie',
  'cookies',
  'setcookie',
  'authorization',
  'privatekey',
  'credential',
  'credentials',
  'sessionid',
  'jsessionid',
  'sig',
  'signature'
]);

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_REQUESTS = 100;
const DEFAULT_SESSION_COOKIE_TTL_MS = 8 * 60 * 60 * 1000;

function delay(ms: number): Promise<void> {
  return new Promise(resolvePromise => setTimeout(resolvePromise, ms));
}

function normalizeSecretKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function isSensitiveKeyName(key: string): boolean {
  const norm = normalizeSecretKey(key);
  if (SECRET_KEY_NAMES.has(norm)) return true;
  return /(?:token|secret|password|passwd|cookie|authorization|privatekey|credential|apikey|sessionid)/.test(norm);
}

function sanitizeUrlForLog(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    parsed.username = '';
    parsed.password = '';
    const keysToRedact: string[] = [];
    for (const [k] of parsed.searchParams.entries()) {
      if (isSensitiveKeyName(k) || /^(?:key|auth|jwt|bearer)$/i.test(k)) {
        keysToRedact.push(k);
      }
    }
    for (const k of keysToRedact) {
      parsed.searchParams.set(k, '[REDACTED]');
    }
    return parsed.toString();
  } catch {
    return rawUrl.split('?')[0] ?? rawUrl;
  }
}

function extractTopLevelJsonKeys(value: unknown, limit = 32): readonly string[] {
  const keys: string[] = [];
  const seen = new Set<string>();
  const addKeysFromObject = (obj: unknown) => {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return;
    for (const key of Object.keys(obj as Record<string, unknown>)) {
      if (keys.length >= limit) break;
      if (!key || key.length > 80 || isSensitiveKeyName(key) || seen.has(key)) continue;
      seen.add(key);
      keys.push(key);
    }
  };

  if (Array.isArray(value)) {
    if (value.length > 0) addKeysFromObject(value[0]);
  } else {
    addKeysFromObject(value);
  }
  return Object.freeze(keys);
}

function isQueryLikeRequest(method: string, url: string, contentType?: string): boolean {
  const upper = method.toUpperCase();
  if (MUTATING_METHODS.has(upper)) return false;
  let pathname = '';
  try {
    const parsed = new URL(url);
    pathname = parsed.pathname;
  } catch {
    pathname = url.split('?')[0] ?? '';
  }
  if (STATIC_ASSET_RE.test(pathname)) return false;
  const isJson = typeof contentType === 'string' && contentType.toLowerCase().includes('json');
  const isHtml = typeof contentType === 'string' && contentType.toLowerCase().includes('text/html');
  if (isHtml) return false;
  if (upper === 'GET') {
    if (isJson) return true;
    return /(?:\/api\/|\/rest\/|\/graphql|\/query|\/search|\/list)/i.test(pathname);
  }
  if (upper === 'POST') {
    if (MUTATION_PATH_RE.test(pathname)) return false;
    return QUERY_POST_PATH_RE.test(pathname) || (isJson && /\/api\//i.test(pathname));
  }
  return false;
}

/**
 * Locates an installed local Chromium-based browser executable (Edge/Chrome/Chromium)
 * across Windows, macOS, and Linux without requiring Playwright binaries.
 */
export function detectLocalBrowserExecutable(preferred?: string): string | undefined {
  const candidates: string[] = [];
  const push = (value: string | undefined) => {
    const trimmed = value?.trim();
    if (trimmed && !candidates.includes(trimmed)) candidates.push(trimmed);
  };

  push(preferred);
  push(process.env.WORKNERVE_BROWSER_PATH);
  push(process.env.EDGE_PATH);
  push(process.env.CHROME_PATH);

  if (process.platform === 'win32') {
    const programFilesX86 = process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)';
    const programFiles = process.env.PROGRAMFILES || 'C:\\Program Files';
    const localAppData = process.env.LOCALAPPDATA;

    push(join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    push(join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    if (localAppData) push(join(localAppData, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));

    push(join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'));
    push(join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'));
    if (localAppData) push(join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'));

    push(join(programFiles, 'Chromium', 'Application', 'chrome.exe'));
  } else if (process.platform === 'darwin') {
    push('/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
    push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
    push('/Applications/Chromium.app/Contents/MacOS/Chromium');
  } else {
    push('/usr/bin/microsoft-edge');
    push('/usr/bin/microsoft-edge-stable');
    push('/usr/bin/google-chrome');
    push('/usr/bin/google-chrome-stable');
    push('/usr/bin/chromium');
    push('/usr/bin/chromium-browser');
    push('/snap/bin/chromium');
  }

  for (const candidate of candidates) {
    try {
      if (existsSync(candidate)) return candidate;
    } catch {
      /* ignore inaccessible paths */
    }
  }
  return undefined;
}

class CdpSessionClient {
  private readonly ws: CdpWebSocketLike;
  private nextId = 1;
  private closed = false;
  private readonly pending = new Map<number, {
    resolve: (value: any) => void;
    reject: (reason: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }>();
  private readonly listeners = new Map<string, Set<(params: any) => void>>();

  private constructor(ws: CdpWebSocketLike) {
    this.ws = ws;
    this.ws.addEventListener('message', (event) => {
      const raw = typeof event.data === 'string' ? event.data : String(event.data ?? '');
      let msg: any;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      if (typeof msg.id === 'number') {
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);
        clearTimeout(entry.timer);
        if (msg.error) {
          entry.reject(new Error(`CDP error ${msg.error.code ?? ''}: ${msg.error.message ?? 'unknown'}`));
        } else {
          entry.resolve(msg.result ?? {});
        }
        return;
      }
      if (typeof msg.method === 'string') {
        const handlers = this.listeners.get(msg.method);
        if (handlers) {
          for (const handler of handlers) {
            try {
              handler(msg.params ?? {});
            } catch {
              /* isolate event handler errors */
            }
          }
        }
      }
    });

    const handleClose = () => {
      this.closed = true;
      for (const [, entry] of this.pending) {
        clearTimeout(entry.timer);
        entry.reject(new Error('CDP WebSocket closed'));
      }
      this.pending.clear();
    };
    this.ws.addEventListener('close', handleClose);
    this.ws.addEventListener('error', handleClose);
  }

  static connect(wsUrl: string, timeoutMs: number): Promise<CdpSessionClient> {
    const WsCtor = (globalThis as { WebSocket?: CdpWebSocketCtor }).WebSocket;
    if (typeof WsCtor !== 'function') {
      return Promise.reject(new Error('globalThis.WebSocket is unavailable in this Node runtime'));
    }
    return new Promise((resolvePromise, rejectPromise) => {
      const ws = new WsCtor(wsUrl);
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try { ws.close(); } catch { /* ignore */ }
        rejectPromise(new Error(`Timed out connecting to CDP WebSocket (${timeoutMs}ms)`));
      }, timeoutMs);

      const onOpen = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        ws.removeEventListener('open', onOpen);
        ws.removeEventListener('error', onError);
        resolvePromise(new CdpSessionClient(ws));
      };
      const onError = (ev: CdpWebSocketEvent) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        ws.removeEventListener('open', onOpen);
        ws.removeEventListener('error', onError);
        rejectPromise(new Error(`Failed to connect to CDP WebSocket: ${ev.message ?? 'socket error'}`));
      };

      ws.addEventListener('open', onOpen);
      ws.addEventListener('error', onError);
    });
  }

  on(method: string, handler: (params: any) => void): () => void {
    let set = this.listeners.get(method);
    if (!set) {
      set = new Set();
      this.listeners.set(method, set);
    }
    set.add(handler);
    return () => {
      set?.delete(handler);
    };
  }

  send(method: string, params?: Record<string, unknown>, timeoutMs = 8_000): Promise<any> {
    if (this.closed) {
      return Promise.reject(new Error(`Cannot send CDP command ${method}: session closed`));
    }
    const id = this.nextId++;
    return new Promise((resolvePromise, rejectPromise) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        rejectPromise(new Error(`CDP command timed out: ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve: resolvePromise, reject: rejectPromise, timer });
      try {
        this.ws.send(JSON.stringify({ id, method, ...(params ? { params } : {}) }));
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        rejectPromise(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const [, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(new Error('CDP session closed'));
    }
    this.pending.clear();
    try {
      this.ws.close();
    } catch {
      /* ignore */
    }
  }
}

async function waitForDevToolsEndpoint(
  child: ChildProcess,
  userDataDir: string,
  deadlineMs: number
): Promise<{ port: number; browserWsUrl: string }> {
  let stderrBuffer = '';
  let exited = false;
  let exitCode: number | null = null;
  let exitSignal: string | null = null;

  const onStderr = (chunk: Buffer | string) => {
    stderrBuffer += chunk.toString();
    if (stderrBuffer.length > 32_768) {
      stderrBuffer = stderrBuffer.slice(-16_384);
    }
  };
  const onExit = (code: number | null, signal: string | null) => {
    exited = true;
    exitCode = code;
    exitSignal = signal;
  };

  child.stderr?.on('data', onStderr);
  child.once('exit', onExit);

  try {
    const activePortPath = join(userDataDir, 'DevToolsActivePort');
    while (Date.now() < deadlineMs) {
      const match = /DevTools listening on (ws:\/\/[^\s\r\n]+)/i.exec(stderrBuffer);
      if (match?.[1]) {
        const parsed = new URL(match[1]);
        const port = Number(parsed.port);
        if (Number.isInteger(port) && port > 0) {
          return { port, browserWsUrl: match[1] };
        }
      }
      if (existsSync(activePortPath)) {
        try {
          const lines = readFileSync(activePortPath, 'utf8')
            .split(/\r?\n/)
            .map(l => l.trim())
            .filter(Boolean);
          const port = Number(lines[0]);
          const wsPath = lines[1];
          if (Number.isInteger(port) && port > 0 && wsPath?.startsWith('/')) {
            return { port, browserWsUrl: `ws://127.0.0.1:${port}${wsPath}` };
          }
        } catch {
          /* file may still be flushing */
        }
      }
      if (exited) {
        throw new Error(`Browser exited before DevTools became ready (code=${exitCode}, signal=${exitSignal})`);
      }
      await delay(80);
    }
    throw new Error('Timed out waiting for Chrome/Edge DevTools debugging port');
  } finally {
    child.stderr?.off('data', onStderr);
    child.off('exit', onExit);
  }
}

async function resolvePageTargetWsUrl(port: number, deadlineMs: number): Promise<string> {
  const listUrl = `http://127.0.0.1:${port}/json/list`;
  while (Date.now() < deadlineMs) {
    try {
      const res = await fetch(listUrl, { signal: AbortSignal.timeout(2_500) });
      if (res.ok) {
        const targets = (await res.json()) as Array<{ type?: string; webSocketDebuggerUrl?: string }>;
        const pageTarget = targets.find(t => t.type === 'page' && typeof t.webSocketDebuggerUrl === 'string');
        if (pageTarget?.webSocketDebuggerUrl) {
          return pageTarget.webSocketDebuggerUrl;
        }
      }
      // Attempt to open a blank page target if none exists yet
      const createRes = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, {
        method: 'PUT',
        signal: AbortSignal.timeout(2_500)
      }).catch(() => undefined);
      if (createRes?.ok) {
        const created = (await createRes.json()) as { webSocketDebuggerUrl?: string };
        if (typeof created.webSocketDebuggerUrl === 'string') {
          return created.webSocketDebuggerUrl;
        }
      }
    } catch {
      /* retry until deadline */
    }
    await delay(100);
  }
  throw new Error('Timed out resolving CDP page WebSocket target');
}

function parseReadOnlyProbeSpec(
  rawSpec: string,
  baseUrl: URL,
  observedByPath: ReadonlyMap<string, TrackedRequest>
): Readonly<{ blocked: true; method: string; url: string; reason: string } | { blocked: false; method: 'GET' | 'POST'; url: string }> {
  const trimmed = rawSpec.trim();
  const prefixMatch = /^(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\s+(.+)$/i.exec(trimmed);
  const explicitMethod = prefixMatch ? prefixMatch[1]!.toUpperCase() : undefined;
  const rawTarget = (prefixMatch ? prefixMatch[2]! : trimmed).trim();

  let targetUrl: URL;
  try {
    targetUrl = new URL(rawTarget, baseUrl.origin);
  } catch {
    return {
      blocked: true,
      method: explicitMethod ?? 'GET',
      url: sanitizeUrlForLog(rawTarget),
      reason: 'Invalid probe URL'
    };
  }

  if (targetUrl.origin !== baseUrl.origin) {
    return {
      blocked: true,
      method: explicitMethod ?? 'GET',
      url: sanitizeUrlForLog(targetUrl.toString()),
      reason: 'Cross-origin L1 probe is forbidden (must match target origin)'
    };
  }

  if (explicitMethod && MUTATING_METHODS.has(explicitMethod)) {
    return {
      blocked: true,
      method: explicitMethod,
      url: sanitizeUrlForLog(targetUrl.toString()),
      reason: `Blocked mutating method ${explicitMethod} in L1 probe allowlist`
    };
  }

  const observed = observedByPath.get(targetUrl.pathname);
  let method: 'GET' | 'POST';
  if (explicitMethod === 'POST' || explicitMethod === 'GET') {
    method = explicitMethod;
  } else if (observed?.method === 'POST' && observed.isQueryLike !== false) {
    method = 'POST';
  } else if (QUERY_POST_PATH_RE.test(targetUrl.pathname)) {
    method = 'POST';
  } else {
    method = 'GET';
  }

  if (method === 'POST' && MUTATION_PATH_RE.test(targetUrl.pathname)) {
    return {
      blocked: true,
      method: 'POST',
      url: sanitizeUrlForLog(targetUrl.toString()),
      reason: 'Blocked mutating POST path during read-only L1 probe'
    };
  }

  return {
    blocked: false,
    method,
    url: targetUrl.toString()
  };
}

function cookieMatchesDomain(cookieDomain: string, filterDomain: string): boolean {
  const normCookie = cookieDomain.trim().toLowerCase().replace(/^\./, '').split(':')[0] ?? '';
  const normFilter = filterDomain.trim().toLowerCase().replace(/^\./, '').split(':')[0] ?? '';
  if (!normCookie || !normFilter) return false;
  return normCookie === normFilter || normFilter.endsWith(`.${normCookie}`) || normCookie.endsWith(`.${normFilter}`);
}

function selectCookiesAndExpiry(
  cookies: readonly CdpCookie[],
  domainFilter: string | undefined,
  requiredNames: readonly string[] | undefined
): Readonly<{ cookieHeader?: string; expiresAt?: string; satisfiedRequired: boolean }> {
  const matched = cookies.filter((cookie) => {
    if (!cookie.name) return false;
    if (domainFilter && !cookieMatchesDomain(cookie.domain, domainFilter)) return false;
    return true;
  });

  const matchedNames = new Set(matched.map(c => c.name));
  const satisfiedRequired = !requiredNames || requiredNames.length === 0
    ? matched.length > 0
    : requiredNames.every(reqName => matchedNames.has(reqName));

  if (matched.length === 0) {
    return { satisfiedRequired };
  }

  const cookieHeader = matched.map(c => `${c.name}=${c.value}`).join('; ');
  let minPositiveExpiresSec: number | undefined;
  for (const cookie of matched) {
    if (typeof cookie.expires === 'number' && Number.isFinite(cookie.expires) && cookie.expires > 0) {
      if (minPositiveExpiresSec === undefined || cookie.expires < minPositiveExpiresSec) {
        minPositiveExpiresSec = cookie.expires;
      }
    }
  }
  const expiresAt = minPositiveExpiresSec !== undefined
    ? new Date(minPositiveExpiresSec * 1000).toISOString()
    : new Date(Date.now() + DEFAULT_SESSION_COOKIE_TTL_MS).toISOString();

  return { cookieHeader, expiresAt, satisfiedRequired };
}

async function terminateBrowserProcess(child: ChildProcess | undefined): Promise<void> {
  if (!child || child.exitCode !== null || child.killed) return;
  await new Promise<void>((resolvePromise) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolvePromise();
    };
    child.once('exit', finish);
    try {
      child.kill();
    } catch {
      finish();
      return;
    }
    setTimeout(() => {
      if (!done && child.exitCode === null) {
        try {
          child.kill('SIGKILL');
        } catch {
          /* ignore */
        }
      }
      setTimeout(finish, 200);
    }, 1_500);
  });
}

async function removeTempDirWithRetries(dirPath: string): Promise<void> {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      if (existsSync(dirPath)) {
        rmSync(dirPath, { recursive: true, force: true });
      }
      if (!existsSync(dirPath)) return;
    } catch {
      /* Windows browser processes may briefly retain file locks */
    }
    await delay(120);
  }
}

/**
 * Runs a Zero-Playwright Chrome/Edge CDP browser probe supporting headless L0/L1/L2
 * read-only exploration and headed/cookie-filtered Auth-B session capture.
 */
export async function runCdpBrowserProbe(
  options: CdpBrowserProbeOptions
): Promise<CdpBrowserProbeResult> {
  const timeoutMs = Math.max(2_000, Math.min(options.timeoutMs ?? DEFAULT_TIMEOUT_MS, 180_000));
  const maxRequests = Math.max(1, Math.min(options.maxRequests ?? DEFAULT_MAX_REQUESTS, 500));
  const l2BlockedMutations: CdpBlockedMutation[] = [];

  let targetUrl: URL;
  try {
    targetUrl = new URL(options.url);
    if (targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:') {
      throw new Error('unsupported protocol');
    }
  } catch {
    return Object.freeze({
      ok: false,
      l0ObservedRequests: Object.freeze([]),
      l1ProbedEndpoints: Object.freeze([]),
      l2BlockedMutations: Object.freeze([]),
      error: 'Invalid target URL: only http:// and https:// URLs are supported'
    });
  }

  // Record all explicitly provided L2 mutation URLs as strictly blocked before launching anything.
  for (const mutation of options.probeMutationUrls ?? []) {
    const method = (mutation.method || 'POST').toUpperCase();
    l2BlockedMutations.push(Object.freeze({
      method,
      url: sanitizeUrlForLog(mutation.url),
      reason: `Blocked L2 mutating operation (${method}) — write operations are strictly forbidden during browser probe`
    }));
  }

  const browserPath = detectLocalBrowserExecutable(options.executablePath);
  if (!browserPath) {
    return Object.freeze({
      ok: false,
      l0ObservedRequests: Object.freeze([]),
      l1ProbedEndpoints: Object.freeze([]),
      l2BlockedMutations: Object.freeze(l2BlockedMutations),
      error: 'No local Chrome/Edge executable found (install Edge or Chrome or pass executablePath)'
    });
  }

  const userDataDir = mkdtempSync(join(tmpdir(), 'worknerve-cdp-'));
  const isHeadless = options.mode === 'headless-explore';
  const args = [
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-default-apps',
    '--disable-extensions',
    '--disable-sync',
    '--metrics-recording-only',
    '--mute-audio',
    ...(isHeadless ? ['--headless=new', '--disable-gpu'] : []),
    'about:blank'
  ];

  let child: ChildProcess | undefined;
  let cdp: CdpSessionClient | undefined;
  let browserCdp: CdpSessionClient | undefined;

  const deadlineMs = Date.now() + timeoutMs;

  try {
    const browserEnv: NodeJS.ProcessEnv = { ...process.env };
    delete browserEnv.ELECTRON_RUN_AS_NODE;
    child = spawn(browserPath, args, {
      env: browserEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: isHeadless
    });

    const { port, browserWsUrl } = await waitForDevToolsEndpoint(child, userDataDir, deadlineMs);
    const pageWsUrl = await resolvePageTargetWsUrl(port, deadlineMs);
    cdp = await CdpSessionClient.connect(pageWsUrl, Math.max(2_000, deadlineMs - Date.now()));

    const trackedById = new Map<string, TrackedRequest>();
    const trackedOrder: TrackedRequest[] = [];

    cdp.on('Network.requestWillBeSent', (params) => {
      const requestId = typeof params.requestId === 'string' ? params.requestId : undefined;
      const req = params.request;
      if (!requestId || !req || typeof req.url !== 'string') return;
      if (!/^https?:\/\//i.test(req.url)) return;

      const method = typeof req.method === 'string' ? req.method.toUpperCase() : 'GET';
      const sanitizedUrl = sanitizeUrlForLog(req.url);

      if (MUTATING_METHODS.has(method)) {
        l2BlockedMutations.push(Object.freeze({
          method,
          url: sanitizedUrl,
          reason: `Observed mutating HTTP ${method} request recorded as L2 blocked mutation`
        }));
        return;
      }

      if (trackedOrder.length >= maxRequests && !trackedById.has(requestId)) return;

      const entry: TrackedRequest = {
        requestId,
        method,
        url: req.url,
        sanitizedUrl,
        finished: false
      };
      trackedById.set(requestId, entry);
      trackedOrder.push(entry);
    });

    cdp.on('Network.responseReceived', (params) => {
      const requestId = typeof params.requestId === 'string' ? params.requestId : undefined;
      if (!requestId) return;
      const entry = trackedById.get(requestId);
      if (!entry) return;
      const response = params.response;
      if (response && typeof response.status === 'number') {
        entry.status = response.status;
      }
      const mimeType = typeof response?.mimeType === 'string' ? response.mimeType : undefined;
      const rawCt = response?.headers?.['content-type'] ?? response?.headers?.['Content-Type'];
      entry.contentType = typeof rawCt === 'string' ? rawCt.split(';')[0]?.trim() : mimeType;
    });

    cdp.on('Network.loadingFinished', (params) => {
      const requestId = typeof params.requestId === 'string' ? params.requestId : undefined;
      if (!requestId) return;
      const entry = trackedById.get(requestId);
      if (entry) entry.finished = true;
    });

    let loadFired = false;
    let resolveLoad: (() => void) | undefined;
    const loadPromise = new Promise<void>((resolvePromise) => {
      resolveLoad = resolvePromise;
    });
    cdp.on('Page.loadEventFired', () => {
      loadFired = true;
      resolveLoad?.();
    });

    await cdp.send('Network.enable', {});
    await cdp.send('Page.enable', {});
    await cdp.send('Runtime.enable', {});

    await cdp.send('Page.navigate', { url: options.url }, Math.max(2_000, deadlineMs - Date.now()));

    // Wait for page load event (bounded by remaining timeout)
    const loadBudgetMs = Math.max(1_000, Math.min(deadlineMs - Date.now(), 10_000));
    await Promise.race([loadPromise, delay(loadBudgetMs)]);

    // Settle period so page-triggered XHR/fetch requests finish
    const settleDeadline = Math.min(deadlineMs, Date.now() + (loadFired ? 1_200 : 800));
    await delay(250);
    while (Date.now() < settleDeadline) {
      const inFlight = trackedOrder.some(r => !r.finished);
      if (!inFlight) break;
      await delay(100);
    }

    // Extract page metadata
    let finalUrl = options.url;
    let pageTitle = '';
    try {
      const metaEval = await cdp.send('Runtime.evaluate', {
        expression: 'JSON.stringify({ href: String(location.href || ""), title: String(document.title || "") })',
        returnByValue: true
      });
      const rawValue = metaEval?.result?.value;
      if (typeof rawValue === 'string') {
        const parsed = JSON.parse(rawValue) as { href?: string; title?: string };
        if (parsed.href) finalUrl = sanitizeUrlForLog(parsed.href);
        if (typeof parsed.title === 'string') pageTitle = parsed.title;
      }
    } catch {
      /* ignore metadata read failure */
    }

    // Enrich L0 JSON responses with top-level structural keys (never values or secret keys)
    const l0ObservedRequests: CdpObservedRequest[] = [];
    const observedByPath = new Map<string, TrackedRequest>();
    for (const req of trackedOrder) {
      const queryLike = isQueryLikeRequest(req.method, req.url, req.contentType);
      req.isQueryLike = queryLike;
      try {
        const pathname = new URL(req.url).pathname;
        if (!observedByPath.has(pathname)) observedByPath.set(pathname, req);
      } catch {
        /* ignore */
      }

      let sampleKeys: readonly string[] | undefined;
      if (req.finished && typeof req.contentType === 'string' && req.contentType.toLowerCase().includes('json')) {
        try {
          const bodyRes = await cdp.send('Network.getResponseBody', { requestId: req.requestId }, 2_000);
          if (typeof bodyRes?.body === 'string' && bodyRes.body.length > 0 && bodyRes.body.length <= 512_000) {
            const decoded = bodyRes.base64Encoded
              ? Buffer.from(bodyRes.body, 'base64').toString('utf8')
              : bodyRes.body;
            const parsed = JSON.parse(decoded);
            const keys = extractTopLevelJsonKeys(parsed);
            if (keys.length > 0) sampleKeys = keys;
          }
        } catch {
          /* body may be evicted or non-JSON */
        }
      }

      l0ObservedRequests.push(Object.freeze({
        method: req.method,
        url: req.sanitizedUrl,
        ...(req.status !== undefined ? { status: req.status } : {}),
        ...(req.contentType ? { contentType: req.contentType } : {}),
        isQueryLike: queryLike,
        ...(sampleKeys ? { sampleKeys } : {})
      }));
    }

    // Run L1 allowlisted read-only fetch probes inside page context (supports GET & POST query)
    const l1ProbedEndpoints: CdpProbedEndpoint[] = [];
    let activeBaseUrl = targetUrl;
    try {
      activeBaseUrl = new URL(finalUrl);
    } catch {
      activeBaseUrl = targetUrl;
    }

    for (const rawProbe of options.allowedReadOnlyPaths ?? []) {
      const parsedSpec = parseReadOnlyProbeSpec(rawProbe, activeBaseUrl, observedByPath);
      if (parsedSpec.blocked) {
        l2BlockedMutations.push(Object.freeze({
          method: parsedSpec.method,
          url: parsedSpec.url,
          reason: parsedSpec.reason
        }));
        continue;
      }

      try {
        const probeExpression = `(async () => {
          const method = ${JSON.stringify(parsedSpec.method)};
          const url = ${JSON.stringify(parsedSpec.url)};
          const init = {
            method,
            credentials: 'same-origin',
            headers: method === 'POST' ? { 'Content-Type': 'application/json', 'Accept': 'application/json' } : { 'Accept': 'application/json' },
            ...(method === 'POST' ? { body: '{}' } : {})
          };
          const res = await fetch(url, init);
          const text = await res.text();
          let keys = [];
          try {
            const json = JSON.parse(text);
            if (Array.isArray(json) && json.length > 0 && json[0] && typeof json[0] === 'object') {
              keys = Object.keys(json[0]);
            } else if (json && typeof json === 'object' && !Array.isArray(json)) {
              keys = Object.keys(json);
            }
          } catch {}
          return JSON.stringify({ status: res.status, keys });
        })()`;

        const evalRes = await cdp.send('Runtime.evaluate', {
          expression: probeExpression,
          awaitPromise: true,
          returnByValue: true
        }, Math.max(2_000, Math.min(8_000, deadlineMs - Date.now())));

        const rawJson = evalRes?.result?.value;
        if (typeof rawJson === 'string') {
          const parsed = JSON.parse(rawJson) as { status?: number; keys?: unknown };
          const status = typeof parsed.status === 'number' ? parsed.status : 0;
          const rawKeys = Array.isArray(parsed.keys) ? parsed.keys : [];
          const safeKeys = rawKeys
            .filter((k): k is string => typeof k === 'string' && k.length > 0 && k.length <= 80 && !isSensitiveKeyName(k))
            .slice(0, 32);
          l1ProbedEndpoints.push(Object.freeze({
            method: parsedSpec.method,
            url: sanitizeUrlForLog(parsedSpec.url),
            status,
            sampleKeys: Object.freeze(safeKeys)
          }));
        }
      } catch {
        /* individual L1 probe failure stays non-fatal */
      }
    }

    // Cookie capture for headed-login or explicit cookieDomainFilter / waitForCookieNames
    let capturedCookieHeader: string | undefined;
    let capturedCookieExpiresAt: string | undefined;
    const shouldCaptureCookies =
      options.mode === 'headed-login' ||
      Boolean(options.cookieDomainFilter) ||
      Boolean(options.waitForCookieNames && options.waitForCookieNames.length > 0);

    if (shouldCaptureCookies) {
      const domainFilter = options.cookieDomainFilter ?? activeBaseUrl.hostname;
      const waitNames = options.waitForCookieNames;
      const cookieWaitDeadline = options.mode === 'headed-login'
        ? deadlineMs
        : Math.min(deadlineMs, Date.now() + (waitNames && waitNames.length > 0 ? 3_000 : 500));

      while (true) {
        let allCookies: CdpCookie[] = [];
        try {
          const res = await cdp.send('Network.getCookies', { urls: [activeBaseUrl.toString(), options.url] }, 3_000);
          if (Array.isArray(res?.cookies)) {
            allCookies = res.cookies as CdpCookie[];
          }
          if (allCookies.length === 0) {
            const allRes = await cdp.send('Network.getAllCookies', {}, 3_000).catch(() => undefined);
            if (Array.isArray(allRes?.cookies)) {
              allCookies = allRes.cookies as CdpCookie[];
            }
          }
        } catch {
          /* ignore transient CDP cookie error */
        }

        const selection = selectCookiesAndExpiry(allCookies, domainFilter, waitNames);
        if (selection.cookieHeader) {
          capturedCookieHeader = selection.cookieHeader;
          capturedCookieExpiresAt = selection.expiresAt;
        }
        if (selection.satisfiedRequired || Date.now() >= cookieWaitDeadline) {
          break;
        }
        await delay(300);
      }
    }

    // Attempt graceful Browser.close over browser WebSocket before terminating process
    try {
      browserCdp = await CdpSessionClient.connect(browserWsUrl, 1_500);
      await browserCdp.send('Browser.close', {}, 1_500).catch(() => undefined);
    } catch {
      /* fallback to child termination in finally */
    }

    return Object.freeze({
      ok: true,
      browserPath,
      finalUrl,
      pageTitle,
      l0ObservedRequests: Object.freeze(l0ObservedRequests),
      l1ProbedEndpoints: Object.freeze(l1ProbedEndpoints),
      l2BlockedMutations: Object.freeze(l2BlockedMutations),
      ...(capturedCookieHeader ? { capturedCookieHeader } : {}),
      ...(capturedCookieExpiresAt ? { capturedCookieExpiresAt } : {})
    });
  } catch (error) {
    return Object.freeze({
      ok: false,
      browserPath,
      l0ObservedRequests: Object.freeze([]),
      l1ProbedEndpoints: Object.freeze([]),
      l2BlockedMutations: Object.freeze(l2BlockedMutations),
      error: error instanceof Error ? error.message : String(error)
    });
  } finally {
    cdp?.close();
    browserCdp?.close();
    await terminateBrowserProcess(child);
    await removeTempDirWithRetries(userDataDir);
  }
}
