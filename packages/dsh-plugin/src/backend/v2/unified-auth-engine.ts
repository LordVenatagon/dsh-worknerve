import {
  classifyProbeAuthChannel,
  isProbeAuthMode,
  type AuthModeChannel,
  type DiagnosticEvent,
  type ProbeAuthMode
} from '@worknerve/contracts/kernel';

/**
 * Unified Auth Engine shared by Stage A & Stage B (ADR-0008 v2 · Layer 2 Track A).
 *
 * - Single source of truth for `ProbeAuthMode` via `@worknerve/contracts/kernel`.
 * - Zero local auth-mode whitelists and zero silent `username-password -> basic` rewrites.
 * - Strictly fail-closed HTTP `422` when interactive portal login fails or captures no cookie.
 * - Normalized multi-host cookie storage with zero-secret sanitized diagnostics.
 */

export type StoredStaticCredentialRecord = Readonly<{
  originHost: string;
  authMode: ProbeAuthMode;
  platformHint?: string;
  secretValue?: string;
  fields?: Readonly<Record<string, string>>;
  storedAtMs: number;
}>;

export type StoredCookieRecord = Readonly<{
  host: string;
  cookieHeader: string;
  expiresAt?: string;
  portalUrl?: string;
  authMode: ProbeAuthMode;
  storedAtMs: number;
}>;

export type HeadlessLoginRequest = Readonly<{
  originHost: string;
  portalUrl: string;
  platformHint?: string;
  authMode: ProbeAuthMode;
  fields?: Readonly<Record<string, string>>;
  secretValue?: string;
  otpCode?: string;
}>;

export type HeadlessLoginResult = Readonly<{
  ok: boolean;
  cookieHeader?: string;
  cookiesByHost?: Readonly<Record<string, string>>;
  expiresAt?: string;
  finalUrl?: string;
  requiresVisibleBrowser?: boolean;
  reason?: string;
}>;

export type AuthDiagnosticInput = Omit<DiagnosticEvent, 'seq' | 'atMs'> & Readonly<{ atMs?: number }>;

export type UnifiedAuthEngineDeps = Readonly<{
  storeCredential: (record: StoredStaticCredentialRecord) => void | Promise<void>;
  storeCookie: (record: StoredCookieRecord) => void | Promise<void>;
  getCookie: (
    host: string
  ) => StoredCookieRecord | string | null | undefined | Promise<StoredCookieRecord | string | null | undefined>;
  executeHeadlessLogin?: (request: HeadlessLoginRequest) => Promise<HeadlessLoginResult>;
  recordDiagnostic?: (event: AuthDiagnosticInput) => void | Promise<void>;
  nowMs?: () => number;
}>;

export type SubmitLoginInput = Readonly<{
  originHost: string;
  portalUrl?: string;
  platformHint?: string;
  authMode: string;
  fields?: Readonly<Record<string, string>>;
  secretValue?: string;
  otpCode?: string;
}>;

export type SubmitLoginResponse =
  | Readonly<{
      ok: true;
      status: 200;
      channel: 'static-api';
      stored: true;
      originHost: string;
      authMode: ProbeAuthMode;
    }>
  | Readonly<{
      ok: true;
      status: 200;
      channel: 'portal-interactive';
      cookieCaptured: true;
      expiresAt?: string;
      finalUrl: string;
      storedHosts: readonly string[];
    }>
  | Readonly<{ ok: false; status: 400; reason: string }>
  | Readonly<{
      ok: false;
      status: 422;
      channel: 'portal-interactive';
      requiresVisibleBrowser: boolean;
      portalUrl: string;
      reason: string;
    }>;

export type UnifiedAuthEngine = Readonly<{
  submitLogin: (input: SubmitLoginInput) => Promise<SubmitLoginResponse>;
  hasValidCookie: (hostOrUrl: string) => Promise<boolean>;
}>;

const SECRET_KEY_PATTERN = /(cookie|token|secret|password|passwd|pwd|otp|code|auth|credential|key)/i;

export function normalizeHostKey(raw: string | undefined): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  try {
    return (trimmed.includes('://') ? new URL(trimmed) : new URL(`https://${trimmed}`)).host.toLowerCase();
  } catch {
    return trimmed.replace(/^https?:\/\//i, '').split('/')[0].trim().toLowerCase();
  }
}

function extractHostFromUrl(rawUrl: string | undefined): string {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) return '';
  try {
    return new URL(trimmed).host.toLowerCase();
  } catch {
    return normalizeHostKey(trimmed);
  }
}

function resolveStaticBaseUrl(portalUrl: string | undefined, rawOriginHost: string | undefined): string | undefined {
  for (const candidate of [portalUrl, rawOriginHost]) {
    const trimmed = typeof candidate === 'string' ? candidate.trim() : '';
    if (!trimmed || !/^https?:\/\//i.test(trimmed)) continue;
    try {
      const parsed = new URL(trimmed);
      const cleanPath = parsed.pathname.replace(/\/+$/, '');
      return `${parsed.origin}${cleanPath}${parsed.search || ''}`;
    } catch {
      // try next candidate
    }
  }
  return undefined;
}

function sanitizeFields(fields: Readonly<Record<string, string>> | undefined): Readonly<Record<string, string>> | undefined {
  if (!fields || typeof fields !== 'object') return undefined;
  const cleaned: Record<string, string> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (typeof v === 'string' && v.trim().length > 0) cleaned[k] = v;
  }
  return Object.keys(cleaned).length > 0 ? Object.freeze(cleaned) : undefined;
}

function isUsableCookieHeader(raw: string | undefined): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || !trimmed.includes('=')) return false;
  return trimmed.split(';').some((pair) => {
    const eq = pair.indexOf('=');
    return eq > 0 && pair.slice(0, eq).trim().length > 0 && pair.slice(eq + 1).trim().length > 0;
  });
}

function sanitizeText(raw: string): string {
  return raw.replace(/(cookie|authorization|password|token|secret)\s*[:=]\s*[^\s;,"']+/gi, '$1=[REDACTED]').slice(0, 300);
}

export function sanitizeAuthDiagnosticDetail(
  detail: Readonly<Record<string, string | number | boolean | null | undefined>>
): Readonly<Record<string, string | number | boolean | null>> {
  const safe: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(detail)) {
    if (value === undefined) continue;
    safe[key] = SECRET_KEY_PATTERN.test(key)
      ? '[REDACTED]'
      : typeof value === 'string'
        ? sanitizeText(value)
        : value;
  }
  return Object.freeze(safe);
}

function collectNormalizedHostCookies(
  primaryHost: string,
  portalUrl: string,
  finalUrl: string,
  primaryCookie: string,
  cookiesByHost?: Readonly<Record<string, string>>
): ReadonlyMap<string, string> {
  const hostMap = new Map<string, string>();
  if (cookiesByHost) {
    for (const [rawHost, rawCookie] of Object.entries(cookiesByHost)) {
      const hostKey = normalizeHostKey(rawHost);
      if (hostKey && isUsableCookieHeader(rawCookie)) hostMap.set(hostKey, rawCookie.trim());
    }
  }
  for (const host of [primaryHost, extractHostFromUrl(portalUrl), extractHostFromUrl(finalUrl)]) {
    if (host && !hostMap.has(host)) hostMap.set(host, primaryCookie.trim());
  }
  return hostMap;
}

export function createUnifiedAuthEngine(deps: UnifiedAuthEngineDeps): UnifiedAuthEngine {
  const clock = deps.nowMs ?? (() => Date.now());

  async function emitDiagnostic(
    level: 'info' | 'warn' | 'error',
    summary: string,
    detail: Readonly<Record<string, string | number | boolean | null | undefined>>
  ): Promise<void> {
    if (!deps.recordDiagnostic) return;
    await deps.recordDiagnostic({
      atMs: clock(),
      category: 'auth',
      level,
      summary: sanitizeText(summary),
      detail: sanitizeAuthDiagnosticDetail(detail)
    });
  }

  async function persistHostCookies(
    hostCookies: ReadonlyMap<string, string>,
    authMode: ProbeAuthMode,
    portalUrl: string,
    expiresAt?: string
  ): Promise<readonly string[]> {
    const now = clock();
    const storedHosts: string[] = [];
    for (const [host, cookieHeader] of hostCookies) {
      await deps.storeCookie(Object.freeze({
        host,
        cookieHeader,
        ...(expiresAt ? { expiresAt } : {}),
        portalUrl,
        authMode,
        storedAtMs: now
      }));
      storedHosts.push(host);
    }
    return Object.freeze(storedHosts);
  }

  function failClosed422(portalUrl: string, reason: string, requiresVisibleBrowser = true): SubmitLoginResponse {
    return Object.freeze({
      ok: false,
      status: 422,
      channel: 'portal-interactive',
      requiresVisibleBrowser,
      portalUrl,
      reason: sanitizeText(reason)
    });
  }

  async function submitLogin(input: SubmitLoginInput): Promise<SubmitLoginResponse> {
    if (!isProbeAuthMode(input.authMode)) {
      return Object.freeze({ ok: false, status: 400, reason: `Unsupported authMode: ${String(input.authMode)}` });
    }
    const authMode: ProbeAuthMode = input.authMode;
    const originHost = normalizeHostKey(input.originHost) || extractHostFromUrl(input.portalUrl);
    if (!originHost) {
      return Object.freeze({ ok: false, status: 400, reason: 'A valid originHost or portalUrl is required' });
    }

    const channel: AuthModeChannel = classifyProbeAuthChannel(authMode, input.platformHint);
    const cleanedFields = sanitizeFields(input.fields);
    const trimmedSecret = typeof input.secretValue === 'string' ? input.secretValue.trim() : '';
    const trimmedOtp = typeof input.otpCode === 'string' ? input.otpCode.trim() : '';
    const normalizedHint = (input.platformHint ?? '').trim().toLowerCase();
    const isIcalPlatform = normalizedHint === 'ical' || normalizedHint === 'calendar';
    const resolvedBaseUrl = resolveStaticBaseUrl(input.portalUrl, input.originHost);
    const mergedFields: Readonly<Record<string, string>> | undefined = (() => {
      if (!cleanedFields && !resolvedBaseUrl) return undefined;
      const next: Record<string, string> = { ...(cleanedFields ?? {}) };
      if (resolvedBaseUrl && !next.baseUrl) next.baseUrl = resolvedBaseUrl;
      return Object.keys(next).length > 0 ? Object.freeze(next) : undefined;
    })();

    if (channel === 'static-api') {
      if (!trimmedSecret && !cleanedFields && !isIcalPlatform) {
        return Object.freeze({
          ok: false,
          status: 400,
          reason: `Static API authMode "${authMode}" requires secretValue or non-empty fields`
        });
      }
      if (isIcalPlatform && !trimmedSecret && !mergedFields?.baseUrl) {
        return Object.freeze({
          ok: false,
          status: 400,
          reason: 'iCal subscription requires a valid http(s) URL'
        });
      }
      await deps.storeCredential(Object.freeze({
        originHost,
        authMode,
        ...(input.platformHint ? { platformHint: input.platformHint } : {}),
        ...(trimmedSecret ? { secretValue: trimmedSecret } : {}),
        ...(mergedFields ? { fields: mergedFields } : {}),
        storedAtMs: clock()
      }));
      await emitDiagnostic('info', 'Stored static API credential', { host: originHost, authMode, channel });
      return Object.freeze({ ok: true, status: 200, channel: 'static-api', stored: true, originHost, authMode });
    }

    const rawOriginInput = typeof input.originHost === 'string' ? input.originHost.trim() : '';
    const schemeFallbackUrl = /^https?:\/\//i.test(rawOriginInput)
      ? (() => { try { return new URL(rawOriginInput).origin; } catch { return `https://${originHost}`; } })()
      : `https://${originHost}`;
    const resolvedPortalUrl = (input.portalUrl ?? '').trim() || schemeFallbackUrl;

    if (authMode === 'browser-session' && !cleanedFields && !trimmedOtp && trimmedSecret.includes('=')) {
      if (!isUsableCookieHeader(trimmedSecret)) {
        return failClosed422(resolvedPortalUrl, 'Pasted cookie string does not contain a valid key=value pair', true);
      }
      const hostCookies = collectNormalizedHostCookies(originHost, resolvedPortalUrl, resolvedPortalUrl, trimmedSecret);
      const storedHosts = await persistHostCookies(hostCookies, authMode, resolvedPortalUrl);
      await emitDiagnostic('info', 'Captured direct browser-session cookie', {
        host: originHost,
        authMode,
        channel,
        storedHostCount: storedHosts.length
      });
      return Object.freeze({
        ok: true,
        status: 200,
        channel: 'portal-interactive',
        cookieCaptured: true,
        finalUrl: resolvedPortalUrl,
        storedHosts
      });
    }

    if (!deps.executeHeadlessLogin) {
      const reason = 'Headless portal login executor is unavailable; complete login in a visible browser.';
      await emitDiagnostic('warn', reason, { host: originHost, authMode, channel, requiresVisibleBrowser: true });
      return failClosed422(resolvedPortalUrl, reason, true);
    }

    let loginRes: HeadlessLoginResult;
    try {
      loginRes = await deps.executeHeadlessLogin(Object.freeze({
        originHost,
        portalUrl: resolvedPortalUrl,
        ...(input.platformHint ? { platformHint: input.platformHint } : {}),
        authMode,
        ...(cleanedFields ? { fields: cleanedFields } : {}),
        ...(trimmedSecret ? { secretValue: trimmedSecret } : {}),
        ...(trimmedOtp ? { otpCode: trimmedOtp } : {})
      }));
    } catch (err) {
      const reason = sanitizeText(err instanceof Error ? err.message : String(err)) || 'Portal login failed unexpectedly';
      await emitDiagnostic('error', 'Portal login execution threw an error', { host: originHost, authMode, channel, reason });
      return failClosed422(resolvedPortalUrl, reason, true);
    }

    const finalUrl = (loginRes.finalUrl ?? '').trim() || resolvedPortalUrl;
    if (!loginRes.ok || !isUsableCookieHeader(loginRes.cookieHeader)) {
      const requiresVisibleBrowser = loginRes.requiresVisibleBrowser ?? true;
      const reason = loginRes.reason?.trim() || 'Portal login failed or returned an empty session cookie';
      await emitDiagnostic('warn', 'Portal login failed closed (HTTP 422)', {
        host: originHost,
        authMode,
        channel,
        requiresVisibleBrowser,
        reason
      });
      return failClosed422(finalUrl, reason, requiresVisibleBrowser);
    }

    const hostCookies = collectNormalizedHostCookies(
      originHost,
      resolvedPortalUrl,
      finalUrl,
      loginRes.cookieHeader,
      loginRes.cookiesByHost
    );
    const storedHosts = await persistHostCookies(hostCookies, authMode, finalUrl, loginRes.expiresAt);
    await emitDiagnostic('info', 'Portal interactive login captured session cookie', {
      host: originHost,
      finalHost: extractHostFromUrl(finalUrl),
      authMode,
      channel,
      storedHostCount: storedHosts.length,
      hasExpiry: Boolean(loginRes.expiresAt)
    });

    return Object.freeze({
      ok: true,
      status: 200,
      channel: 'portal-interactive',
      cookieCaptured: true,
      ...(loginRes.expiresAt ? { expiresAt: loginRes.expiresAt } : {}),
      finalUrl,
      storedHosts
    });
  }

  async function hasValidCookie(hostOrUrl: string): Promise<boolean> {
    const hostKey = normalizeHostKey(hostOrUrl);
    if (!hostKey) return false;
    const stored = await deps.getCookie(hostKey);
    if (!stored) return false;
    if (typeof stored === 'string') return isUsableCookieHeader(stored);
    if (!isUsableCookieHeader(stored.cookieHeader)) return false;
    if (stored.expiresAt) {
      const expiresMs = Date.parse(stored.expiresAt);
      if (Number.isFinite(expiresMs) && expiresMs <= clock()) return false;
    }
    return true;
  }

  return Object.freeze({ submitLogin, hasValidCookie });
}
