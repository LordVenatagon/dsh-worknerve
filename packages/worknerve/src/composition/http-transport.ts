import type { AdapterResult } from '@worknerve/contracts/adapter-sdk';
import type { ScopedTransportRequest } from '../domains/adapter/plugin-registry.ts';
import type { StoredPersonalCredential } from './adapter-foundation.ts';

export type HttpOperationEndpoint = Readonly<{
  method: 'GET' | 'POST';
  /** Base origin (e.g. 'http://127.0.0.1:41234' or 'https://git.internal.example'). */
  baseUrl: string;
  /** Pure path/query/body builder from validated operation params. Never accepts raw URLs from callers. */
  buildRequest: (params: Readonly<Record<string, unknown>>) => Readonly<{
    path: string;
    body?: string;
    contentType?: string;
  }>;
  /** How to inject Auth-A token credentials for this platform. */
  tokenHeader?: 'private-token' | 'bearer' | 'basic';
  responseKind?: 'json' | 'text';
}>;

export type ScopedHttpTransportOptions = Readonly<{
  /** Route table keyed by `${sourceInstanceId}::${operationKey}`. */
  endpoints: Readonly<Record<string, HttpOperationEndpoint>>;
  maxBytes?: number;
  timeoutMs?: number;
  maxRedirects?: number;
  max429RetryDelayMs?: number;
  fetchImpl?: typeof globalThis.fetch;
}>;

function parseRetryAfterMs(header: string | null): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header.trim());
  if (Number.isFinite(seconds) && seconds >= 0) return Math.round(seconds * 1000);
  const dateMs = Date.parse(header);
  if (Number.isFinite(dateMs)) return Math.max(0, dateMs - Date.now());
  return undefined;
}

function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return globalThis.btoa(binary);
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const UNSAFE_PATH_CHARS_RE = /[\s\u0000-\u001f\u007f]/;
const DEFAULT_MAX_REDIRECT_HOPS = 3;
const DEFAULT_MAX_429_RETRY_MS = 2500;

function validateOriginRelativePath(path: string): string | undefined {
  if (!path.startsWith('/')) return 'Endpoint path must be origin-relative';
  if (path.includes('//')) return 'Endpoint path must not contain "//"';
  if (path.includes('..')) return 'Endpoint path must not contain ".."';
  if (path.includes('\\')) return 'Endpoint path must not contain "\\"';
  if (UNSAFE_PATH_CHARS_RE.test(path)) return 'Endpoint path must not contain whitespace or control characters';
  return undefined;
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0 || signal.aborted) return Promise.resolve();
  return new Promise(resolve => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function readBoundedResponseText(
  response: Response,
  maxBytes: number
): Promise<AdapterResult<string>> {
  const contentLengthHeader = response.headers.get('content-length');
  if (contentLengthHeader !== null) {
    const declaredBytes = Number(contentLengthHeader.trim());
    if (Number.isFinite(declaredBytes) && declaredBytes > maxBytes) {
      await response.body?.cancel().catch(() => undefined);
      return {
        ok: false,
        error: { code: 'invalid-data', message: 'Response Content-Length exceeds bounded size limit' }
      };
    }
  }

  const body = response.body;
  if (body && typeof body.getReader === 'function') {
    const reader = body.getReader();
    const decoder = new TextDecoder('utf-8');
    const parts: string[] = [];
    let totalBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => undefined);
          return {
            ok: false,
            error: { code: 'invalid-data', message: 'Response exceeds bounded size limit' }
          };
        }
        parts.push(decoder.decode(value, { stream: true }));
      }
      parts.push(decoder.decode());
      return { ok: true, value: parts.join('') };
    } finally {
      reader.releaseLock();
    }
  }

  if (body === null) {
    return { ok: true, value: '' };
  }

  // Fallback only for synthetic mock Response objects lacking a ReadableStream body.
  const rawText = await response.text();
  if (new TextEncoder().encode(rawText).byteLength > maxBytes) {
    return { ok: false, error: { code: 'invalid-data', message: 'Response exceeds bounded size limit' } };
  }
  return { ok: true, value: rawText };
}

/**
 * Zero-dependency, offline/intranet-ready trusted HTTP read transport using
 * Node 26 native fetch (ADR-0005 Step 2).
 *
 * Security invariants enforced on every call:
 * - Plugins never choose raw URLs; routes come exclusively from trusted instance config.
 * - Origin-relative paths are strictly validated before URL resolution.
 * - Target URL host must match `req.allowedHosts` (case-insensitive) on initial request
 *   AND on every redirect hop (up to 3 hops; cross-host redirects fail closed without following).
 * - Auth-B `browser-session` redirects fail closed immediately as `unauthenticated` (SSO re-auth).
 * - HTTP 404 maps distinctly to `'not-found'`, and HTTP 429 performs a bounded single retry
 *   when `Retry-After <= 2500ms`.
 * - Response bodies are streamed incrementally with a hard byte limit (`maxBytes`).
 * - Personal credentials (Auth-A token / Auth-B local browser cookie) are attached only here
 *   and never echoed in errors or returned payloads.
 */
export function createScopedHttpTransport(options: ScopedHttpTransportOptions) {
  const maxBytes = options.maxBytes ?? 4 * 1024 * 1024;
  const timeoutMs = options.timeoutMs ?? 15_000;
  const maxRedirects = Math.max(0, Math.min(options.maxRedirects ?? DEFAULT_MAX_REDIRECT_HOPS, 5));
  const max429RetryDelayMs = Math.max(0, Math.min(options.max429RetryDelayMs ?? DEFAULT_MAX_429_RETRY_MS, 2500));
  const doFetch = options.fetchImpl ?? globalThis.fetch;

  return async function transport(
    req: ScopedTransportRequest,
    credentialMaterial?: StoredPersonalCredential
  ): Promise<AdapterResult<unknown>> {
    const endpoint = options.endpoints[`${req.sourceInstanceId}::${req.operationKey}`];
    if (!endpoint) {
      return {
        ok: false,
        error: { code: 'unsupported', message: `No trusted endpoint for ${req.sourceInstanceId}::${req.operationKey}` }
      };
    }

    let built: Readonly<{ path: string; body?: string; contentType?: string }>;
    try {
      built = endpoint.buildRequest(req.params);
    } catch (error) {
      return {
        ok: false,
        error: { code: 'invalid-data', message: error instanceof Error ? error.message : 'Invalid request params' }
      };
    }

    const pathError = validateOriginRelativePath(built.path);
    if (pathError) {
      return { ok: false, error: { code: 'forbidden', message: pathError } };
    }

    let baseUrl: URL;
    let initialUrl: URL;
    try {
      baseUrl = new URL(endpoint.baseUrl);
      initialUrl = new URL(built.path, baseUrl);
    } catch {
      return { ok: false, error: { code: 'invalid-data', message: 'Malformed endpoint URL' } };
    }

    if (initialUrl.origin !== baseUrl.origin) {
      return { ok: false, error: { code: 'forbidden', message: 'Endpoint path escaped configured base origin' } };
    }

    const allowedHostSet = new Set(req.allowedHosts.map(h => h.toLowerCase()));
    if (!allowedHostSet.has(initialUrl.host.toLowerCase())) {
      return {
        ok: false,
        error: { code: 'forbidden', message: `Host ${initialUrl.host} is not in allowedHosts` }
      };
    }

    const baseHeaders: Record<string, string> = {
      Accept: endpoint.responseKind === 'text' ? 'text/calendar, text/plain' : 'application/json'
    };
    if (built.contentType) baseHeaders['Content-Type'] = built.contentType;

    if (req.credential.mode === 'token') {
      if (!credentialMaterial || credentialMaterial.mode !== 'token') {
        return { ok: false, error: { code: 'unauthenticated', message: 'Missing token credential material' } };
      }
      if (endpoint.tokenHeader === 'private-token') {
        baseHeaders['PRIVATE-TOKEN'] = credentialMaterial.secret;
      } else if (endpoint.tokenHeader === 'basic') {
        baseHeaders.Authorization = `Basic ${toBase64(credentialMaterial.secret)}`;
      } else {
        baseHeaders.Authorization = `Bearer ${credentialMaterial.secret}`;
      }
    } else if (req.credential.mode === 'browser-session') {
      if (!credentialMaterial || credentialMaterial.mode !== 'browser-session') {
        return { ok: false, error: { code: 'unauthenticated', message: 'Missing local browser session cookie' } };
      }
      baseHeaders.Cookie = credentialMaterial.cookieHeader;
    }

    const combinedSignal = AbortSignal.any([req.signal, AbortSignal.timeout(timeoutMs)]);

    try {
      let currentUrl = initialUrl;
      let currentMethod: 'GET' | 'POST' = endpoint.method;
      let currentBody = endpoint.method === 'POST' ? built.body : undefined;
      let currentHeaders = { ...baseHeaders };
      let redirectHops = 0;
      let retried429 = false;
      let response: Response;

      while (true) {
        response = await doFetch(currentUrl.toString(), {
          method: currentMethod,
          headers: currentHeaders,
          ...(currentMethod === 'POST' && currentBody !== undefined ? { body: currentBody } : {}),
          redirect: 'manual',
          signal: combinedSignal
        });

        if (REDIRECT_STATUSES.has(response.status)) {
          const locationHeader = response.headers.get('location');
          await response.body?.cancel().catch(() => undefined);

          if (req.credential.mode === 'browser-session') {
            return {
              ok: false,
              error: {
                code: 'unauthenticated',
                message: 'Browser SSO session redirected; re-authentication required'
              }
            };
          }

          if (!locationHeader || !locationHeader.trim() || redirectHops >= maxRedirects) {
            return {
              ok: false,
              error: {
                code: 'transient',
                message: `Upstream redirect (${response.status}) rejected`
              }
            };
          }

          let nextUrl: URL;
          try {
            nextUrl = new URL(locationHeader.trim(), currentUrl);
          } catch {
            return {
              ok: false,
              error: {
                code: 'transient',
                message: `Upstream redirect (${response.status}) Location malformed`
              }
            };
          }

          if (
            (nextUrl.protocol !== 'http:' && nextUrl.protocol !== 'https:') ||
            (currentUrl.protocol === 'https:' && nextUrl.protocol !== 'https:') ||
            !allowedHostSet.has(nextUrl.host.toLowerCase()) ||
            nextUrl.pathname.includes('..') ||
            nextUrl.pathname.includes('\\') ||
            UNSAFE_PATH_CHARS_RE.test(nextUrl.pathname)
          ) {
            return {
              ok: false,
              error: {
                code: 'transient',
                message: `Upstream redirect (${response.status}) rejected by allowedHosts policy`
              }
            };
          }

          redirectHops += 1;
          currentUrl = nextUrl;
          if ((response.status === 301 || response.status === 302 || response.status === 303) && currentMethod === 'POST') {
            currentMethod = 'GET';
            currentBody = undefined;
            const { ['Content-Type']: _omitContentType, ...restHeaders } = currentHeaders;
            currentHeaders = restHeaders;
          }
          continue;
        }

        if (response.status === 429) {
          const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'));
          await response.body?.cancel().catch(() => undefined);
          const delayMs = retryAfterMs ?? 250;
          if (!retried429 && delayMs <= max429RetryDelayMs && !combinedSignal.aborted) {
            retried429 = true;
            await sleepAbortable(delayMs, combinedSignal);
            if (req.signal.aborted) {
              return { ok: false, error: { code: 'cancelled', message: 'HTTP read aborted' } };
            }
            if (!combinedSignal.aborted) {
              continue;
            }
          }
          return {
            ok: false,
            error: {
              code: 'rate-limited',
              message: 'Upstream returned 429',
              ...(retryAfterMs !== undefined ? { retryAfterMs } : {})
            }
          };
        }

        break;
      }

      if (response.status === 401) {
        await response.body?.cancel().catch(() => undefined);
        return { ok: false, error: { code: 'unauthenticated', message: 'Upstream returned 401' } };
      }
      if (response.status === 403) {
        await response.body?.cancel().catch(() => undefined);
        return { ok: false, error: { code: 'forbidden', message: 'Upstream returned 403' } };
      }
      if (response.status === 404) {
        await response.body?.cancel().catch(() => undefined);
        return { ok: false, error: { code: 'not-found', message: 'Upstream returned 404' } };
      }
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        return {
          ok: false,
          error: {
            code: response.status >= 500 ? 'transient' : 'invalid-data',
            message: `Upstream HTTP ${response.status}`
          }
        };
      }

      const bodyResult = await readBoundedResponseText(response, maxBytes);
      if (!bodyResult.ok) return bodyResult;
      const rawText = bodyResult.value;

      const safeHeaders: Record<string, string> = {};
      const xJenkins = response.headers.get('x-jenkins');
      if (xJenkins) safeHeaders['x-jenkins'] = xJenkins;
      const xNextPage = response.headers.get('x-next-page');
      if (xNextPage) safeHeaders['x-next-page'] = xNextPage;
      const xVersionId = response.headers.get('x-version-id');
      if (xVersionId) safeHeaders['x-version-id'] = xVersionId;
      const xConfluenceVersion = response.headers.get('x-confluence-version');
      if (xConfluenceVersion) safeHeaders['x-confluence-version'] = xConfluenceVersion;

      if (endpoint.responseKind === 'text') {
        return {
          ok: true,
          value: Object.freeze({ text: rawText, headers: Object.freeze(safeHeaders) })
        };
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        return { ok: false, error: { code: 'invalid-data', message: 'Invalid JSON response body' } };
      }
      return {
        ok: true,
        value: Object.freeze({
          data: parsed,
          ...(xNextPage ? { nextPage: xNextPage } : {}),
          headers: Object.freeze(safeHeaders)
        })
      };
    } catch (error) {
      if (req.signal.aborted) {
        return { ok: false, error: { code: 'cancelled', message: 'HTTP read aborted' } };
      }
      return {
        ok: false,
        error: { code: 'transient', message: error instanceof Error ? error.message : 'HTTP transport failed' }
      };
    }
  };
}
