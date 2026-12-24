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

/**
 * Zero-dependency, offline/intranet-ready trusted HTTP read transport using
 * Node 26 native fetch (ADR-0005 Step 2).
 *
 * Security invariants enforced on every call:
 * - Plugins never choose raw URLs; routes come exclusively from trusted instance config.
 * - Target URL host must strictly match `req.allowedHosts`.
 * - Redirects are rejected (`redirect: 'error'`) to prevent cross-host SSRF / credential leak.
 * - Personal credentials (Auth-A token / Auth-B local browser cookie) are attached only here
 *   and never echoed in errors or returned payloads.
 */
export function createScopedHttpTransport(options: ScopedHttpTransportOptions) {
  const maxBytes = options.maxBytes ?? 4 * 1024 * 1024;
  const timeoutMs = options.timeoutMs ?? 15_000;
  const doFetch = options.fetchImpl ?? globalThis.fetch;

  return async function transport(
    req: ScopedTransportRequest,
    credentialMaterial?: StoredPersonalCredential
  ): Promise<AdapterResult<unknown>> {
    const endpoint = options.endpoints[`${req.sourceInstanceId}::${req.operationKey}`];
    if (!endpoint) {
      return { ok: false, error: { code: 'unsupported', message: `No trusted endpoint for ${req.sourceInstanceId}::${req.operationKey}` } };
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

    if (!built.path.startsWith('/')) {
      return { ok: false, error: { code: 'forbidden', message: 'Endpoint path must be origin-relative' } };
    }

    let targetUrl: URL;
    try {
      targetUrl = new URL(built.path, endpoint.baseUrl);
    } catch {
      return { ok: false, error: { code: 'invalid-data', message: 'Malformed endpoint URL' } };
    }

    if (!req.allowedHosts.includes(targetUrl.host)) {
      return {
        ok: false,
        error: { code: 'forbidden', message: `Host ${targetUrl.host} is not in allowedHosts` }
      };
    }

    const headers: Record<string, string> = {
      Accept: endpoint.responseKind === 'text' ? 'text/calendar, text/plain' : 'application/json'
    };
    if (built.contentType) headers['Content-Type'] = built.contentType;

    if (req.credential.mode === 'token') {
      if (!credentialMaterial || credentialMaterial.mode !== 'token') {
        return { ok: false, error: { code: 'unauthenticated', message: 'Missing token credential material' } };
      }
      if (endpoint.tokenHeader === 'private-token') {
        headers['PRIVATE-TOKEN'] = credentialMaterial.secret;
      } else if (endpoint.tokenHeader === 'basic') {
        headers.Authorization = `Basic ${toBase64(credentialMaterial.secret)}`;
      } else {
        headers.Authorization = `Bearer ${credentialMaterial.secret}`;
      }
    } else if (req.credential.mode === 'browser-session') {
      if (!credentialMaterial || credentialMaterial.mode !== 'browser-session') {
        return { ok: false, error: { code: 'unauthenticated', message: 'Missing local browser session cookie' } };
      }
      headers.Cookie = credentialMaterial.cookieHeader;
    }

    const timeoutController = new AbortController();
    const timer = setTimeout(() => timeoutController.abort(), timeoutMs);
    const onParentAbort = () => timeoutController.abort();
    req.signal.addEventListener('abort', onParentAbort, { once: true });

    try {
      const response = await doFetch(targetUrl.toString(), {
        method: endpoint.method,
        headers,
        ...(endpoint.method === 'POST' && built.body !== undefined ? { body: built.body } : {}),
        redirect: 'error',
        signal: timeoutController.signal
      });

      if (response.status === 401) {
        return { ok: false, error: { code: 'unauthenticated', message: 'Upstream returned 401' } };
      }
      if (response.status === 403) {
        return { ok: false, error: { code: 'forbidden', message: 'Upstream returned 403' } };
      }
      if (response.status === 429) {
        const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'));
        return {
          ok: false,
          error: {
            code: 'rate-limited',
            message: 'Upstream returned 429',
            ...(retryAfterMs !== undefined ? { retryAfterMs } : {})
          }
        };
      }
      if (!response.ok) {
        return {
          ok: false,
          error: {
            code: response.status >= 500 ? 'transient' : 'invalid-data',
            message: `Upstream HTTP ${response.status}`
          }
        };
      }

      const rawText = await response.text();
      if (new TextEncoder().encode(rawText).byteLength > maxBytes) {
        return { ok: false, error: { code: 'invalid-data', message: 'Response exceeds bounded size limit' } };
      }

      const safeHeaders: Record<string, string> = {};
      const xJenkins = response.headers.get('x-jenkins');
      if (xJenkins) safeHeaders['x-jenkins'] = xJenkins;
      const xNextPage = response.headers.get('x-next-page');
      if (xNextPage) safeHeaders['x-next-page'] = xNextPage;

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
    } finally {
      clearTimeout(timer);
      req.signal.removeEventListener('abort', onParentAbort);
    }
  };
}
