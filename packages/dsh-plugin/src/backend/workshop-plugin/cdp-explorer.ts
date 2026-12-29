// Workshop-Only Pure-CDP Browser Exploration Engine (ADR-0005 L0/L1/L2).
// Physically isolated inside `@worknerve/dsh-workshop-plugin` (`workshop-plugin/`)
// so everyday `@worknerve/dsh-plugin` workbench installs carry zero L0/L1/L2
// network body inspection or probe machinery.

import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildWorkNerveAgentBannerScript,
  detectLocalBrowserExecutable,
  type WorkNerveAgentBannerOptions
} from '../enterprise-runtime/auth-b-login.ts';

export { buildWorkNerveAgentBannerScript, type WorkNerveAgentBannerOptions };

export type CdpInjectCookie = Readonly<{
  name: string;
  value: string;
  domain: string;
  path?: string;
  secure?: boolean;
  httpOnly?: boolean;
  expires?: number;
}>;

export type LoginFormKind =
  | 'none'
  | 'password-form'
  | 'form-with-otp'
  | 'otp'
  | 'qr'
  | 'captcha'
  | 'webauthn'
  | 'sso-redirect';

export type LoginFormRecommendedChannel =
  | 'none'
  | 'dock-form'
  | 'dock-otp'
  | 'dock-qr'
  | 'visible-browser';

export type LoginFormInspectionDomInput = Readonly<{
  html?: string;
  url?: string;
  hasPasswordInput?: boolean;
  hasUsernameInput?: boolean;
  hasOtpInput?: boolean;
  hasQrElement?: boolean;
  hasCaptcha?: boolean;
  hasWebAuthn?: boolean;
  hasSsoRedirect?: boolean;
  csrfFieldNames?: readonly string[];
}>;

export type LoginFormInspectionResult = Readonly<{
  kind: LoginFormKind;
  recommendedChannel: LoginFormRecommendedChannel;
  requiresVisibleBrowser: boolean;
  hasUsernameField: boolean;
  hasPasswordField: boolean;
  hasOtpField: boolean;
  hasQrLogin: boolean;
  hasCaptcha: boolean;
  hasWebAuthn: boolean;
  hasSsoRedirect: boolean;
  csrfFieldNames: readonly string[];
  suggestedFields: readonly Readonly<{
    key: string;
    label: string;
    kind: 'text' | 'secret';
    required: boolean;
  }>[];
  reason: string;
}>;

export type CdpBrowserProbeOptions = Readonly<{
  url: string;
  mode: 'headless-explore' | 'headed-login';
  label?: string;
  postLoginUrl?: string;
  timeoutMs?: number;
  maxRequests?: number;
  allowedReadOnlyPaths?: readonly string[];
  executablePath?: string;
  cookieDomainFilter?: string;
  waitForCookieNames?: readonly string[];
  cookies?: readonly CdpInjectCookie[];
  probeMutationUrls?: readonly Readonly<{ method: string; url: string }>[];
  persistentProfileDir?: string;
  additionalUrls?: readonly string[];
}>;

export type CdpCapturedHostCookies = Readonly<{
  cookieHeader: string;
  expiresAt: string;
}>;

export type CdpObservedRequest = Readonly<{
  method: string;
  url: string;
  status?: number;
  contentType?: string;
  isQueryLike: boolean;
  sampleKeys?: readonly string[];
  itemFieldSchema?: Readonly<Record<string, string>>;
}>;

export type CdpProbedEndpoint = Readonly<{
  method: string;
  url: string;
  status: number;
  sampleKeys: readonly string[];
  itemFieldSchema?: Readonly<Record<string, string>>;
}>;

export type CdpBlockedMutation = Readonly<{
  method: string;
  url: string;
  reason: string;
}>;

export type CdpBrowserProbeResult = Readonly<{
  ok: boolean;
  timedOut?: boolean;
  browserClosed?: boolean;
  detectedLoginForm?: boolean;
  loginRequired?: boolean;
  loginFormInspection?: LoginFormInspectionResult;
  injectedCookiesCount?: number;
  httpStatus?: number;
  redirectLocation?: string;
  browserPath?: string;
  finalUrl?: string;
  pageTitle?: string;
  l0ObservedRequests: readonly CdpObservedRequest[];
  l1ProbedEndpoints: readonly CdpProbedEndpoint[];
  l2BlockedMutations: readonly CdpBlockedMutation[];
  capturedCookieHeader?: string;
  capturedCookieExpiresAt?: string;
  capturedCookiesByHost?: Readonly<Record<string, CdpCapturedHostCookies>>;
  error?: string;
}>;

export type WorkshopPortalProbeInput = Readonly<{
  url: string;
  loginUrl?: string;
  readProbes?: readonly string[];
  label?: string;
  version?: string;
  headed?: boolean;
  timeoutMs?: number;
  cookies?: readonly CdpInjectCookie[];
  persistentProfileDir?: string;
  additionalUrls?: readonly string[];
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
  resourceType?: string;
  status?: number;
  contentType?: string;
  startedAt: number;
  finishedAt?: number;
  finished: boolean;
  isQueryLike?: boolean;
  sampleKeys?: readonly string[];
  itemFieldSchema?: Readonly<Record<string, string>>;
};

const STATIC_ASSET_RE = /\.(?:css|js|mjs|cjs|map|png|jpe?g|gif|svg|ico|webp|woff2?|ttf|eot|otf|mp4|webm|avif)(?:\?|$)/i;
const QUERY_POST_VERBS = new Set([
  'search', 'query', 'list', 'find', 'graphql', 'filter', 'page', 'paginate',
  'fetch', 'read', 'get', 'detail', 'details', 'info', 'view', 'tree',
  'summary', 'count', 'stat', 'stats', 'check', 'describe', 'lookup', 'index'
]);
const MUTATION_PATH_VERBS = new Set([
  'delete', 'remove', 'destroy', 'drop', 'update', 'modify', 'edit',
  'create', 'add', 'insert', 'new', 'submit', 'approve', 'reject',
  'publish', 'deploy', 'mutate', 'write', 'save', 'cancel', 'close',
  'reopen', 'revoke', 'grant', 'assign', 'transfer', 'transition',
  'complete', 'finish', 'merge', 'commit', 'push', 'patch', 'archive',
  'unarchive', 'lock', 'unlock', 'reset', 'trigger', 'execute', 'exec'
]);
const AUTH_LOGIN_VERBS = new Set(['login', 'signin', 'sso', 'oauth', 'oauth2', 'authenticate']);
const MUTATING_METHODS = new Set(['PUT', 'DELETE', 'PATCH']);

function splitRpcPathTokens(rawPathOrUrl: string): readonly string[] {
  let pathname = rawPathOrUrl;
  try {
    pathname = rawPathOrUrl.startsWith('/')
      ? (rawPathOrUrl.split('?')[0] ?? '/')
      : new URL(rawPathOrUrl, 'http://127.0.0.1').pathname;
  } catch {
    pathname = rawPathOrUrl.split('?')[0] ?? '';
  }
  return pathname
    .toLowerCase()
    .split('/')
    .map(seg => seg.trim())
    .filter(seg => seg.length > 0)
    .flatMap(seg => seg.split(/[-_.:]/).filter(Boolean));
}

function hasMutationPathVerb(rawPathOrUrl: string): boolean {
  return splitRpcPathTokens(rawPathOrUrl).some(tok => MUTATION_PATH_VERBS.has(tok));
}

function hasQueryPostVerb(rawPathOrUrl: string): boolean {
  return splitRpcPathTokens(rawPathOrUrl).some(tok => QUERY_POST_VERBS.has(tok));
}

function isAuthLoginPath(rawPathOrUrl: string): boolean {
  return splitRpcPathTokens(rawPathOrUrl).some(tok => AUTH_LOGIN_VERBS.has(tok));
}

function isGraphQlMutationBody(postData: string | undefined): boolean {
  if (!postData || !postData.trim()) return false;
  try {
    const parsed = JSON.parse(postData) as { query?: unknown };
    return typeof parsed?.query === 'string' && /^\s*mutation\b/i.test(parsed.query);
  } catch {
    return false;
  }
}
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
const POST_LOGIN_CAPTURE_DWELL_MS = 10_000;
const POST_LOGIN_NETWORK_IDLE_MS = 2_000;
const LOGIN_PAGE_URL_RE = /(?:login|signin|sign-in|sso|(?:^|[/?#&._-])o?auth2?(?:$|[/?#&._-])|authenticate)/i;

const HEADLESS_LOGIN_DETECTED_HINT =
  '检测到登录页或未认证状态（SSO/表单登录）；请先在对话中向用户说明将弹出带 [WorkNerve Agent] 标识条的只读浏览器窗口供其手动完成登录，待用户确认后再开启有头登录（headed=true / mode="headed-login"）。严禁自动填密或点击登录，严禁调用 pwsh、chrome-devtools 或 cua 访问目标系统。';

const HEADED_LOGIN_TIMEOUT_HINT =
  '有头登录窗口已超时关闭且未捕获登录态；请先向用户说明并询问是否重新打开，严禁静默重试或调用 cua/chrome-devtools/pwsh。';

const HEADED_LOGIN_CLOSED_HINT =
  '有头登录窗口已关闭且未捕获登录态；请先向用户说明并询问是否重新打开，严禁静默重试或调用 cua/chrome-devtools/pwsh。';

const CAPTCHA_HTML_RE =
  /g-recaptcha|recaptcha|h-captcha|hcaptcha|cf-turnstile|turnstile|geetest|nc-container|slide[-_]?verify|slider[-_]?captcha|captcha[-_]?img|img[-_]?captcha|图形验证码|滑块验证|人机验证|拼图验证/i;
const WEBAUTHN_HTML_RE = /navigator\.credentials|webauthn|passkey|fido2|u2f|security[-_]?key/i;
const PASSWORD_INPUT_RE = /<input\b[^>]*\btype\s*=\s*["']?password["']?[^>]*>/i;
const USERNAME_INPUT_RE =
  /<input\b[^>]*\b(?:name|id|autocomplete|placeholder)\s*=\s*["'][^"']*(?:username|user|login|account|email|phone|mobile|emp|staff|账号|用户名|邮箱|手机|工号)[^"']*["'][^>]*>/i;
const OTP_INPUT_RE =
  /autocomplete\s*=\s*["']?one-time-code["']?|<input\b[^>]*\b(?:name|id|placeholder|aria-label)\s*=\s*["'][^"']*(?:otp|totp|2fa|mfa|sms[-_]?code|verify[-_]?code|passcode|dynamic[-_]?code|动态码|短信验证码|手机验证码)[^"']*["'][^>]*>/i;
const QR_LOGIN_RE =
  /(?:qr[-_]?code|scan[-_]?login|wechat[-_]?qr|dingtalk[-_]?qr|feishu[-_]?qr|data-qr|id\s*=\s*["'][^"']*qr[^"']*["']|class\s*=\s*["'][^"']*qr[-_]?code[^"']*["']|扫码登录|二维码登录)/i;
const SSO_REDIRECT_RE =
  /(?:saml|oidc|oauth2?\/authorize|cas\/login|sso[-_]?login|单点登录|企业微信登录|钉钉登录|飞书登录)/i;
const HIDDEN_INPUT_TAG_RE = /<input\b[^>]*\btype\s*=\s*["']?hidden["']?[^>]*>/gi;
const INPUT_NAME_ATTR_RE = /\b(?:name|id)\s*=\s*["']([^"']{1,64})["']/i;
const CSRF_FIELD_NAME_RE = /csrf|xsrf|_token|authenticity_token|__requestverificationtoken|nonce|state/i;

/**
 * Formats injected cookies cleanly for CDP `Network.setCookies` before
 * headless navigation so post-SSO verification stays authenticated (`T1-01`).
 */
export function formatCdpSetCookiesParams(
  cookies: readonly CdpInjectCookie[],
  fallbackUrl?: string | URL
): Readonly<{
  cookies: readonly Readonly<{
    name: string;
    value: string;
    domain: string;
    path: string;
    secure: boolean;
    httpOnly: boolean;
    expires?: number;
  }>[];
}> {
  let parsedFallback: URL | undefined;
  if (fallbackUrl) {
    try {
      parsedFallback = fallbackUrl instanceof URL ? fallbackUrl : new URL(fallbackUrl);
    } catch {
      parsedFallback = undefined;
    }
  }

  const out: Array<Readonly<{
    name: string;
    value: string;
    domain: string;
    path: string;
    secure: boolean;
    httpOnly: boolean;
    expires?: number;
  }>> = [];
  const seen = new Set<string>();

  for (const raw of cookies) {
    const name = typeof raw?.name === 'string' ? raw.name.trim() : '';
    const value = typeof raw?.value === 'string' ? raw.value : '';
    if (!name || /[\r\n;=]/.test(name) || /[\r\n]/.test(value)) continue;
    const rawDomain = typeof raw?.domain === 'string' ? raw.domain.trim() : (parsedFallback?.hostname ?? '');
    const domain = rawDomain.replace(/:\d+$/, '').toLowerCase();
    if (!domain || /[\s/\\]/.test(domain)) continue;
    const path = typeof raw?.path === 'string' && raw.path.startsWith('/') ? raw.path : '/';
    const secure = typeof raw?.secure === 'boolean'
      ? raw.secure
      : (parsedFallback ? parsedFallback.protocol === 'https:' : false);
    const httpOnly = typeof raw?.httpOnly === 'boolean' ? raw.httpOnly : false;
    const key = `${domain}|${path}|${name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(Object.freeze({
      name,
      value,
      domain,
      path,
      secure,
      httpOnly,
      ...(typeof raw?.expires === 'number' && Number.isFinite(raw.expires) && raw.expires > 0
        ? { expires: raw.expires }
        : {})
    }));
  }

  return Object.freeze({ cookies: Object.freeze(out) });
}

/**
 * Converts a stored local `Cookie` header string (`k1=v1; k2=v2`) into
 * `CdpInjectCookie[]` scoped strictly to the target URL host.
 */
export function parseCookieHeaderToCdpCookies(
  cookieHeader: string,
  targetUrl: string | URL
): readonly CdpInjectCookie[] {
  if (!cookieHeader || !cookieHeader.trim()) return Object.freeze([]);
  let parsed: URL;
  try {
    parsed = targetUrl instanceof URL ? targetUrl : new URL(targetUrl);
  } catch {
    return Object.freeze([]);
  }
  const domain = parsed.hostname.toLowerCase();
  const secure = parsed.protocol === 'https:';
  const out: CdpInjectCookie[] = [];
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = part.slice(0, eqIdx).trim();
    const value = part.slice(eqIdx + 1).trim();
    if (!name || !value) continue;
    out.push(Object.freeze({ name, value, domain, path: '/', secure, httpOnly: false }));
  }
  return Object.freeze(out);
}

/**
 * Inspects sanitized login page HTML or DOM metadata (`R2-12`) to classify
 * plain username+password forms (with hidden CSRF fields), OTP/2FA fields,
 * QR login containers, vs CAPTCHA / WebAuthn / anti-bot gates.
 * NEVER bypasses CAPTCHA or WebAuthn — always marks `requiresVisibleBrowser: true`.
 */
export function inspectLoginFormStructure(
  htmlOrDom: string | LoginFormInspectionDomInput
): LoginFormInspectionResult {
  const domInput: LoginFormInspectionDomInput =
    typeof htmlOrDom === 'string' ? { html: htmlOrDom } : (htmlOrDom ?? {});
  const html = typeof domInput.html === 'string' ? domInput.html : '';

  const csrfSet = new Set<string>();
  for (const explicitName of domInput.csrfFieldNames ?? []) {
    if (typeof explicitName === 'string' && explicitName.trim()) {
      csrfSet.add(explicitName.trim().slice(0, 64));
    }
  }
  if (html) {
    HIDDEN_INPUT_TAG_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = HIDDEN_INPUT_TAG_RE.exec(html)) !== null) {
      const nameMatch = INPUT_NAME_ATTR_RE.exec(m[0] ?? '');
      const fieldName = nameMatch?.[1]?.trim();
      if (fieldName && CSRF_FIELD_NAME_RE.test(fieldName)) {
        csrfSet.add(fieldName);
      }
    }
  }

  const hasCaptcha = domInput.hasCaptcha === true || CAPTCHA_HTML_RE.test(html);
  const hasWebAuthn = domInput.hasWebAuthn === true || WEBAUTHN_HTML_RE.test(html);
  const hasPasswordField = domInput.hasPasswordInput === true || PASSWORD_INPUT_RE.test(html);
  const hasUsernameField =
    domInput.hasUsernameInput === true ||
    USERNAME_INPUT_RE.test(html) ||
    (hasPasswordField && /<input\b[^>]*\btype\s*=\s*["']?(?:text|email|tel)["']?[^>]*>/i.test(html));
  const hasOtpField = domInput.hasOtpInput === true || OTP_INPUT_RE.test(html);
  const hasQrLogin = domInput.hasQrElement === true || QR_LOGIN_RE.test(html);
  const hasSsoRedirect =
    domInput.hasSsoRedirect === true ||
    SSO_REDIRECT_RE.test(html) ||
    (typeof domInput.url === 'string' && /(?:sso|saml|oidc|oauth2?\/authorize|cas\/login)/i.test(domInput.url));

  const csrfFieldNames = Object.freeze([...csrfSet]);

  if (hasWebAuthn) {
    return Object.freeze({
      kind: 'webauthn',
      recommendedChannel: 'visible-browser',
      requiresVisibleBrowser: true,
      hasUsernameField,
      hasPasswordField,
      hasOtpField,
      hasQrLogin,
      hasCaptcha,
      hasWebAuthn: true,
      hasSsoRedirect,
      csrfFieldNames,
      suggestedFields: Object.freeze([]),
      reason: '检测到硬件密钥 / Passkey / WebAuthn 认证，需在受控可见浏览器窗口由本人完成验证。'
    });
  }

  if (hasCaptcha) {
    return Object.freeze({
      kind: 'captcha',
      recommendedChannel: 'visible-browser',
      requiresVisibleBrowser: true,
      hasUsernameField,
      hasPasswordField,
      hasOtpField,
      hasQrLogin,
      hasCaptcha: true,
      hasWebAuthn: false,
      hasSsoRedirect,
      csrfFieldNames,
      suggestedFields: Object.freeze([]),
      reason: '检测到图形验证码 / 滑块 / 人机验证，WorkNerve 严禁绕过验证，请使用 [WorkNerve Agent] 可见浏览器窗口手动完成登录。'
    });
  }

  if (hasQrLogin && !hasPasswordField) {
    return Object.freeze({
      kind: 'qr',
      recommendedChannel: 'dock-qr',
      requiresVisibleBrowser: false,
      hasUsernameField,
      hasPasswordField: false,
      hasOtpField,
      hasQrLogin: true,
      hasCaptcha: false,
      hasWebAuthn: false,
      hasSsoRedirect,
      csrfFieldNames,
      suggestedFields: Object.freeze([]),
      reason: '检测到扫码登录容器，可直接在工作台原位扫码卡片完成登录（或随时改用受控浏览器）。'
    });
  }

  if (hasOtpField && !hasPasswordField) {
    return Object.freeze({
      kind: 'otp',
      recommendedChannel: 'dock-otp',
      requiresVisibleBrowser: false,
      hasUsernameField,
      hasPasswordField: false,
      hasOtpField: true,
      hasQrLogin,
      hasCaptcha: false,
      hasWebAuthn: false,
      hasSsoRedirect,
      csrfFieldNames,
      suggestedFields: Object.freeze([
        Object.freeze({ key: 'otpCode', label: '一次性验证码', kind: 'secret' as const, required: true })
      ]),
      reason: '检测到短信 / 动态口令（OTP/2FA）验证，可直接在工作台原位零回显卡片输入验证码。'
    });
  }

  if (hasPasswordField) {
    const suggested: Array<Readonly<{ key: string; label: string; kind: 'text' | 'secret'; required: boolean }>> = [
      Object.freeze({ key: 'username', label: '账号', kind: 'text', required: true }),
      Object.freeze({ key: 'password', label: '密码', kind: 'secret', required: true })
    ];
    if (hasOtpField) {
      suggested.push(Object.freeze({ key: 'otpCode', label: '验证码', kind: 'secret', required: true }));
    }
    return Object.freeze({
      kind: hasOtpField ? 'form-with-otp' : 'password-form',
      recommendedChannel: 'dock-form',
      requiresVisibleBrowser: false,
      hasUsernameField,
      hasPasswordField: true,
      hasOtpField,
      hasQrLogin,
      hasCaptcha: false,
      hasWebAuthn: false,
      hasSsoRedirect,
      csrfFieldNames,
      suggestedFields: Object.freeze(suggested),
      reason: csrfFieldNames.length > 0
        ? `检测到标准账号密码表单（含隐藏 CSRF 字段 ${csrfFieldNames.join(', ')}），推荐在工作台原位零回显凭据卡完成登录。`
        : '检测到标准账号密码表单，推荐在工作台原位零回显凭据卡完成登录。'
    });
  }

  if (hasSsoRedirect) {
    return Object.freeze({
      kind: 'sso-redirect',
      recommendedChannel: 'visible-browser',
      requiresVisibleBrowser: true,
      hasUsernameField: false,
      hasPasswordField: false,
      hasOtpField: false,
      hasQrLogin: false,
      hasCaptcha: false,
      hasWebAuthn: false,
      hasSsoRedirect: true,
      csrfFieldNames,
      suggestedFields: Object.freeze([]),
      reason: '检测到企业统一单点登录（SSO/OAuth/SAML）跳转，请确认后在 [WorkNerve Agent] 可见浏览器完成登录。'
    });
  }

  return Object.freeze({
    kind: 'none',
    recommendedChannel: 'none',
    requiresVisibleBrowser: false,
    hasUsernameField: false,
    hasPasswordField: false,
    hasOtpField: false,
    hasQrLogin: false,
    hasCaptcha: false,
    hasWebAuthn: false,
    hasSsoRedirect: false,
    csrfFieldNames,
    suggestedFields: Object.freeze([]),
    reason: '未检测到登录表单或反爬挑战。'
  });
}

function stripWorkNerveTitlePrefix(rawTitle: string): string {
  return String(rawTitle || '').replace(/^\[WorkNerve Agent\]\s*/i, '');
}

function isLoginPageUrl(rawUrl: string | undefined): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    return LOGIN_PAGE_URL_RE.test(`${parsed.pathname}${parsed.search}${parsed.hash}`);
  } catch {
    return LOGIN_PAGE_URL_RE.test(rawUrl);
  }
}

function derivePortalOperationKeyFromPath(rawPath: string, fallbackIndex: number): string {
  const tokens = splitRpcPathTokens(rawPath);
  if (tokens.some(t => t === 'req' || t === 'reqs' || t === 'requirement' || t === 'requirements' || t === 'story' || t === 'stories' || t === 'demand' || t === 'demands')) {
    return 'portal.req.query';
  }
  if (tokens.some(t => t === 'todo' || t === 'todos' || t === 'task' || t === 'tasks')) {
    return 'portal.todo.list';
  }
  const meaningful = tokens
    .filter(t => !['api', 'rest', 'rpc', 'v1', 'v2', 'v3', 'v4', 'portal', 'pms'].includes(t))
    .map(t => t.replace(/[^a-z0-9]/g, ''))
    .filter(Boolean);
  if (meaningful.length >= 2) {
    return `portal.${meaningful.slice(0, 2).join('.')}`;
  }
  if (meaningful.length === 1) {
    return `portal.${meaningful[0]}.query`;
  }
  return `portal.query.${fallbackIndex}`;
}

function derivePortalPluginSlug(label: string | undefined, hostname: string): string {
  const fromLabel = typeof label === 'string'
    ? label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    : '';
  if (fromLabel.length >= 2 && !['portal', 'http', 'https', 'localhost'].includes(fromLabel)) {
    return fromLabel.slice(0, 24);
  }
  const lowerHost = hostname.trim().toLowerCase();
  if (lowerHost && lowerHost !== '127.0.0.1' && lowerHost !== 'localhost' && !/^\d+\.\d+\.\d+\.\d+$/.test(lowerHost)) {
    const hostSeg = (lowerHost.split('.')[0] ?? '').replace(/[^a-z0-9-]+/g, '').replace(/^-+|-+$/g, '');
    if (hostSeg.length >= 2 && hostSeg !== 'portal' && hostSeg !== 'www') {
      return hostSeg.slice(0, 24);
    }
  }
  return 'custom';
}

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

const ARRAY_CONTAINER_KEYS = [
  'items',
  'data',
  'records',
  'list',
  'rows',
  'results',
  'entries',
  'nodes',
  'content',
  'values'
] as const;

const SAFE_ENUM_HINT_KEY_RE =
  /(?:status|state|code|type|kind|level|priority|stage|phase|category|flag)/i;
const SAFE_ASCII_ENUM_CODE_RE = /^[A-Z][A-Z0-9_-]{1,31}$/;

function isPlainRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function findPrimaryObjectArray(value: unknown): readonly Readonly<Record<string, unknown>>[] | undefined {
  const extractObjectItems = (arr: unknown): readonly Readonly<Record<string, unknown>>[] | undefined => {
    if (!Array.isArray(arr) || arr.length === 0) return undefined;
    const objects = arr.filter(isPlainRecord);
    return objects.length > 0 ? objects : undefined;
  };

  if (Array.isArray(value)) {
    return extractObjectItems(value);
  }
  if (!isPlainRecord(value)) return undefined;

  // 1) Check well-known top-level array container keys first
  for (const key of ARRAY_CONTAINER_KEYS) {
    const direct = extractObjectItems(value[key]);
    if (direct) return direct;
  }
  // 2) Check 1-level nested wrapper containers (e.g. data.items / result.records)
  for (const wrapperKey of ['data', 'result', 'payload', 'body'] as const) {
    const nested = value[wrapperKey];
    if (!isPlainRecord(nested)) continue;
    for (const key of ARRAY_CONTAINER_KEYS) {
      const hit = extractObjectItems(nested[key]);
      if (hit) return hit;
    }
  }
  // 3) Fallback to first non-sensitive top-level array of plain objects
  for (const [key, val] of Object.entries(value)) {
    if (isSensitiveKeyName(key)) continue;
    const hit = extractObjectItems(val);
    if (hit) return hit;
  }
  return undefined;
}

function jsValueTypeTag(val: unknown): string {
  if (val === null) return 'null';
  if (Array.isArray(val)) return 'array';
  return typeof val;
}

/**
 * Extracts sanitized top-level JSON keys plus nested `itemFieldSchema` for array
 * responses (field name -> JS type + safe small numeric/enum status hints only;
 * NEVER raw user text, PII, or secrets).
 */
export function summarizeJsonStructure(
  value: unknown,
  limit = 32
): Readonly<{
  sampleKeys: readonly string[];
  itemFieldSchema?: Readonly<Record<string, string>>;
}> {
  const sampleKeys = extractTopLevelJsonKeys(value, limit);
  const items = findPrimaryObjectArray(value);
  if (!items || items.length === 0) {
    return Object.freeze({ sampleKeys });
  }

  const fieldOrder: string[] = [];
  const fieldTypes = new Map<string, Set<string>>();
  const numericSamples = new Map<string, Set<number>>();
  const enumSamples = new Map<string, Set<string>>();

  for (const item of items.slice(0, 20)) {
    for (const [key, rawVal] of Object.entries(item)) {
      if (!key || key.length > 80 || isSensitiveKeyName(key)) continue;
      if (!fieldTypes.has(key)) {
        if (fieldOrder.length >= limit) continue;
        fieldOrder.push(key);
        fieldTypes.set(key, new Set<string>());
      }
      const typeTag = jsValueTypeTag(rawVal);
      fieldTypes.get(key)!.add(typeTag);

      if (SAFE_ENUM_HINT_KEY_RE.test(key)) {
        if (
          typeof rawVal === 'number' &&
          Number.isFinite(rawVal) &&
          Number.isInteger(rawVal) &&
          rawVal >= -9_999 &&
          rawVal <= 99_999
        ) {
          let nums = numericSamples.get(key);
          if (!nums) {
            nums = new Set<number>();
            numericSamples.set(key, nums);
          }
          if (nums.size < 6) nums.add(rawVal);
        } else if (typeof rawVal === 'string' && SAFE_ASCII_ENUM_CODE_RE.test(rawVal)) {
          let enums = enumSamples.get(key);
          if (!enums) {
            enums = new Set<string>();
            enumSamples.set(key, enums);
          }
          if (enums.size < 6) enums.add(rawVal);
        }
      }
    }
  }

  if (fieldOrder.length === 0) {
    return Object.freeze({ sampleKeys });
  }

  const schema: Record<string, string> = {};
  for (const key of fieldOrder) {
    const types = [...(fieldTypes.get(key) ?? [])];
    const nonNull = types.filter(t => t !== 'null');
    const orderedTypes = types.includes('null') ? [...nonNull, 'null'] : nonNull;
    const baseType = orderedTypes.join(' | ') || 'unknown';
    const nums = numericSamples.get(key);
    const enums = enumSamples.get(key);
    if (nums && nums.size > 0) {
      const sortedNums = [...nums].sort((a, b) => a - b);
      schema[key] = `${baseType} (samples: ${sortedNums.join(', ')})`;
    } else if (enums && enums.size > 0) {
      schema[key] = `${baseType} (samples: ${[...enums].join(', ')})`;
    } else {
      schema[key] = baseType;
    }
  }

  return Object.freeze({
    sampleKeys,
    itemFieldSchema: Object.freeze(schema)
  });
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
  if (isAuthLoginPath(pathname) || hasMutationPathVerb(pathname)) return false;
  const isJson = typeof contentType === 'string' && contentType.toLowerCase().includes('json');
  const isHtml = typeof contentType === 'string' && contentType.toLowerCase().includes('text/html');
  if (isHtml) return false;
  if (upper === 'GET') {
    if (isJson) return true;
    return /(?:\/api\/|\/rest\/|\/rpc\/|\/graphql)/i.test(pathname) || hasQueryPostVerb(pathname);
  }
  if (upper === 'POST') {
    return hasQueryPostVerb(pathname) || (isJson && /(?:\/api\/|\/rpc\/)/i.test(pathname));
  }
  return false;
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

function isInternalBrowserTargetUrl(rawUrl: string | undefined): boolean {
  if (typeof rawUrl !== 'string') return false;
  const lower = rawUrl.trim().toLowerCase();
  return (
    lower.startsWith('edge://') ||
    lower.startsWith('chrome://') ||
    lower.startsWith('devtools://') ||
    lower.startsWith('chrome-extension://') ||
    lower.startsWith('extension://')
  );
}

async function resolvePageTargetWsUrl(port: number, deadlineMs: number): Promise<string> {
  const listUrl = `http://127.0.0.1:${port}/json/list`;
  while (Date.now() < deadlineMs) {
    try {
      const res = await fetch(listUrl, { signal: AbortSignal.timeout(2_500) });
      if (res.ok) {
        const targets = (await res.json()) as Array<{ type?: string; url?: string; webSocketDebuggerUrl?: string }>;
        const pageTarget = targets.find(
          t =>
            t.type === 'page' &&
            typeof t.webSocketDebuggerUrl === 'string' &&
            !isInternalBrowserTargetUrl(t.url)
        );
        if (pageTarget?.webSocketDebuggerUrl) {
          return pageTarget.webSocketDebuggerUrl;
        }
      }
      let createRes = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, {
        method: 'PUT',
        signal: AbortSignal.timeout(2_500)
      }).catch(() => undefined);
      if (createRes?.status === 405) {
        createRes = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, {
          method: 'GET',
          signal: AbortSignal.timeout(2_500)
        }).catch(() => undefined);
      }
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
  } else if (hasQueryPostVerb(targetUrl.pathname)) {
    method = 'POST';
  } else {
    method = 'GET';
  }

  if (hasMutationPathVerb(targetUrl.pathname) || (method === 'POST' && !hasQueryPostVerb(targetUrl.pathname))) {
    return {
      blocked: true,
      method,
      url: sanitizeUrlForLog(targetUrl.toString()),
      reason: 'Blocked mutating or non-query path during read-only L1 probe'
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
 * Workshop-only Chrome/Edge CDP browser exploration engine supporting headless
 * L0 network observation, L1 read-only structural endpoint probing, L2 write
 * blocking, and optional local Auth-B cookie capture during exploration.
 */
export async function exploreTargetWithCdp(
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

  const rawPersistentDir = typeof options.persistentProfileDir === 'string'
    ? options.persistentProfileDir.trim()
    : '';
  const usePersistentProfile = rawPersistentDir.length > 0;
  const userDataDir = usePersistentProfile
    ? rawPersistentDir
    : mkdtempSync(join(tmpdir(), 'worknerve-cdp-'));
  if (usePersistentProfile) {
    mkdirSync(userDataDir, { recursive: true });
    try {
      const stalePortFile = join(userDataDir, 'DevToolsActivePort');
      if (existsSync(stalePortFile)) {
        rmSync(stalePortFile, { force: true });
      }
    } catch {
      /* ignore stale port file removal errors */
    }
  }

  const validAdditionalUrls: URL[] = [];
  for (const rawExtra of options.additionalUrls ?? []) {
    if (typeof rawExtra !== 'string' || !rawExtra.trim()) continue;
    try {
      const parsedExtra = new URL(rawExtra.trim());
      if (parsedExtra.protocol === 'http:' || parsedExtra.protocol === 'https:') {
        validAdditionalUrls.push(parsedExtra);
      }
    } catch {
      /* skip invalid additional URL */
    }
  }

  const isHeadless = options.mode === 'headless-explore';
  const launchHeadlessWindow = isHeadless || process.env.WORKNERVE_CDP_FORCE_HEADLESS === '1';
  const args = [
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--disable-fre',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-default-apps',
    '--disable-extensions',
    '--disable-sync',
    '--metrics-recording-only',
    '--mute-audio',
    ...(launchHeadlessWindow ? ['--headless=new', '--disable-gpu'] : []),
    'about:blank'
  ];

  let child: ChildProcess | undefined;
  let cdp: CdpSessionClient | undefined;
  let browserCdp: CdpSessionClient | undefined;
  const deadlineMs = Date.now() + timeoutMs;

  try {
    const browserEnv: NodeJS.ProcessEnv = { ...process.env };
    delete browserEnv.ELECTRON_RUN_AS_NODE;
    if (browserEnv.WORKNERVE_PROBE_USERPROFILE) {
      browserEnv.USERPROFILE = browserEnv.WORKNERVE_PROBE_USERPROFILE;
      browserEnv.HOME = browserEnv.WORKNERVE_PROBE_USERPROFILE;
    }
    if (browserEnv.WORKNERVE_PROBE_LOCALAPPDATA) {
      browserEnv.LOCALAPPDATA = browserEnv.WORKNERVE_PROBE_LOCALAPPDATA;
    }
    if (browserEnv.WORKNERVE_PROBE_APPDATA) {
      browserEnv.APPDATA = browserEnv.WORKNERVE_PROBE_APPDATA;
    }

    child = spawn(browserPath, args, {
      env: browserEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: launchHeadlessWindow
    });

    const { port, browserWsUrl } = await waitForDevToolsEndpoint(child, userDataDir, deadlineMs);
    const pageWsUrl = await resolvePageTargetWsUrl(port, deadlineMs);
    cdp = await CdpSessionClient.connect(pageWsUrl, Math.max(2_000, deadlineMs - Date.now()));

    const trackedById = new Map<string, TrackedRequest>();
    const trackedOrder: TrackedRequest[] = [];
    const interceptedNetworkReqIds = new Set<string>();
    let lastNetworkActivityAt = Date.now();
    let mainDocumentHttpStatus: number | undefined;
    let firstDocumentRedirectStatus: number | undefined;
    let firstDocumentRedirectLocation: string | undefined;

    if (isHeadless) {
      cdp.on('Fetch.requestPaused', (params) => {
        const pausedId = typeof params.requestId === 'string' ? params.requestId : undefined;
        if (!pausedId) return;
        const req = params.request;
        const rawReqUrl = typeof req?.url === 'string' ? req.url : '';
        const method = typeof req?.method === 'string' ? req.method.toUpperCase() : 'GET';

        if (!/^https?:\/\//i.test(rawReqUrl) || method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
          void cdp?.send('Fetch.continueRequest', { requestId: pausedId }, 2_000).catch(() => undefined);
          return;
        }

        let pathname = '/';
        let sameOrigin = true;
        try {
          const parsedReq = new URL(rawReqUrl);
          pathname = parsedReq.pathname || '/';
          sameOrigin =
            parsedReq.origin === targetUrl.origin ||
            validAdditionalUrls.some(extra => extra.origin === parsedReq.origin);
        } catch {
          sameOrigin = false;
        }

        const postData = typeof req?.postData === 'string' ? req.postData : undefined;
        const isLoginPost =
          method === 'POST' &&
          sameOrigin &&
          isAuthLoginPath(pathname) &&
          !hasMutationPathVerb(pathname);
        const isAllowedReadPost =
          method === 'POST' &&
          sameOrigin &&
          !hasMutationPathVerb(pathname) &&
          !isGraphQlMutationBody(postData) &&
          hasQueryPostVerb(pathname);

        if (isLoginPost || isAllowedReadPost) {
          void cdp?.send('Fetch.continueRequest', { requestId: pausedId }, 2_000).catch(() => undefined);
          return;
        }

        if (typeof params.networkId === 'string') {
          interceptedNetworkReqIds.add(params.networkId);
        }
        l2BlockedMutations.push(Object.freeze({
          method,
          url: sanitizeUrlForLog(rawReqUrl),
          reason: `Aborted in-flight L2 mutating HTTP ${method} request via CDP Fetch guard`
        }));
        void cdp?.send('Fetch.failRequest', { requestId: pausedId, errorReason: 'BlockedByClient' }, 2_000).catch(() => undefined);
      });
    }

    cdp.on('Network.requestWillBeSent', (params) => {
      const requestId = typeof params.requestId === 'string' ? params.requestId : undefined;
      const req = params.request;
      if (!requestId || !req || typeof req.url !== 'string') return;
      if (!/^https?:\/\//i.test(req.url)) return;
      if (interceptedNetworkReqIds.has(requestId)) return;

      lastNetworkActivityAt = Date.now();
      const resourceType = typeof params.type === 'string' ? params.type : undefined;

      const redirectRes = params.redirectResponse;
      if (redirectRes && (resourceType === 'Document' || firstDocumentRedirectLocation === undefined)) {
        if (typeof redirectRes.status === 'number' && firstDocumentRedirectStatus === undefined) {
          firstDocumentRedirectStatus = redirectRes.status;
        }
        const rawLoc = redirectRes.headers?.location ?? redirectRes.headers?.Location;
        if (typeof rawLoc === 'string' && rawLoc.trim() && firstDocumentRedirectLocation === undefined) {
          try {
            const resolvedLoc = new URL(rawLoc.trim(), typeof redirectRes.url === 'string' ? redirectRes.url : req.url);
            firstDocumentRedirectLocation = sanitizeUrlForLog(resolvedLoc.toString());
          } catch {
            firstDocumentRedirectLocation = sanitizeUrlForLog(rawLoc.trim());
          }
        }
      }

      const method = typeof req.method === 'string' ? req.method.toUpperCase() : 'GET';
      const sanitizedUrl = sanitizeUrlForLog(req.url);

      if (MUTATING_METHODS.has(method) || (method === 'POST' && hasMutationPathVerb(req.url))) {
        l2BlockedMutations.push(Object.freeze({
          method,
          url: sanitizedUrl,
          reason: `Observed mutating HTTP ${method} request recorded as L2 blocked mutation`
        }));
        return;
      }

      const existing = trackedById.get(requestId);
      if (existing) {
        // Redirected request reuses requestId; update URL to final target
        existing.method = method;
        existing.url = req.url;
        existing.sanitizedUrl = sanitizedUrl;
        if (resourceType) existing.resourceType = resourceType;
        return;
      }

      if (trackedOrder.length >= maxRequests) return;

      const entry: TrackedRequest = {
        requestId,
        method,
        url: req.url,
        sanitizedUrl,
        ...(resourceType ? { resourceType } : {}),
        startedAt: Date.now(),
        finished: false
      };
      trackedById.set(requestId, entry);
      trackedOrder.push(entry);
    });

    cdp.on('Network.responseReceived', (params) => {
      const requestId = typeof params.requestId === 'string' ? params.requestId : undefined;
      if (!requestId) return;
      lastNetworkActivityAt = Date.now();
      const response = params.response;
      const resourceType = typeof params.type === 'string' ? params.type : undefined;
      if (resourceType === 'Document' && response && typeof response.status === 'number') {
        mainDocumentHttpStatus = response.status;
      }
      const entry = trackedById.get(requestId);
      if (!entry) return;
      if (resourceType && !entry.resourceType) entry.resourceType = resourceType;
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
      lastNetworkActivityAt = Date.now();
      const entry = trackedById.get(requestId);
      if (entry) {
        entry.finished = true;
        entry.finishedAt = Date.now();
      }
    });

    cdp.on('Network.loadingFailed', (params) => {
      const requestId = typeof params.requestId === 'string' ? params.requestId : undefined;
      if (!requestId) return;
      lastNetworkActivityAt = Date.now();
      const entry = trackedById.get(requestId);
      if (entry) {
        entry.finished = true;
        entry.finishedAt = Date.now();
      }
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
    let injectedCookiesCount = 0;
    if (options.cookies && options.cookies.length > 0) {
      const formatted = formatCdpSetCookiesParams(options.cookies, targetUrl);
      if (formatted.cookies.length > 0) {
        await cdp.send('Network.setCookies', { cookies: [...formatted.cookies] }, 3_000).catch(() => undefined);
        injectedCookiesCount = formatted.cookies.length;
      }
    }
    if (isHeadless) {
      await cdp.send('Fetch.enable', {
        patterns: [{ urlPattern: '*', requestStage: 'Request' }]
      }).catch(() => undefined);
    }
    await cdp.send('Page.enable', {});
    await cdp.send('Runtime.enable', {});

    let bannerScriptId: string | undefined;
    let bannerLoggedInActive = false;
    const syncHeadedAgentBanner = async (loggedIn: boolean): Promise<void> => {
      if (isHeadless || !cdp) return;
      const script = buildWorkNerveAgentBannerScript({
        mode: 'workshop-explore',
        ...(options.label ? { label: options.label } : {}),
        loggedIn
      });
      if (bannerLoggedInActive !== loggedIn || !bannerScriptId) {
        if (bannerScriptId) {
          await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: bannerScriptId }).catch(() => undefined);
          bannerScriptId = undefined;
        }
        const added = await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: script }).catch(() => undefined);
        if (typeof added?.identifier === 'string') {
          bannerScriptId = added.identifier;
        }
        bannerLoggedInActive = loggedIn;
      }
      await cdp.send('Runtime.evaluate', { expression: script }).catch(() => undefined);
    };

    if (!isHeadless) {
      await syncHeadedAgentBanner(false);
    }

    await cdp.send('Page.navigate', { url: options.url }, Math.max(2_000, deadlineMs - Date.now()));

    const loadBudgetMs = Math.max(1_000, Math.min(deadlineMs - Date.now(), 10_000));
    await Promise.race([loadPromise, delay(loadBudgetMs)]);

    if (!isHeadless) {
      await syncHeadedAgentBanner(false);
    }

    const settleDeadline = Math.min(deadlineMs, Date.now() + (loadFired ? 1_200 : 800));
    await delay(250);
    while (Date.now() < settleDeadline) {
      const inFlight = trackedOrder.some(r => !r.finished);
      if (!inFlight) break;
      await delay(100);
    }

    const inspectPageDomState = async (): Promise<{
      href: string;
      title: string;
      hasPasswordInput: boolean;
      hasForm: boolean;
      captureDone: boolean;
    }> => {
      try {
        const metaEval = await cdp!.send('Runtime.evaluate', {
          expression: `(() => {
            const pw = Array.from(document.querySelectorAll('input[type="password"]')).some((el) => {
              try {
                const s = window.getComputedStyle(el);
                return s.display !== 'none' && s.visibility !== 'hidden';
              } catch {
                return true;
              }
            });
            return JSON.stringify({
              href: String(location.href || ''),
              title: String(document.title || ''),
              hasPasswordInput: pw,
              hasForm: Boolean(document.querySelector('form')),
              captureDone: Boolean(window.__worknerveCaptureDone)
            });
          })()`,
          returnByValue: true
        }, 2_500);
        const rawValue = metaEval?.result?.value;
        if (typeof rawValue === 'string') {
          const parsed = JSON.parse(rawValue) as {
            href?: string;
            title?: string;
            hasPasswordInput?: boolean;
            hasForm?: boolean;
            captureDone?: boolean;
          };
          return {
            href: parsed.href ? sanitizeUrlForLog(parsed.href) : options.url,
            title: typeof parsed.title === 'string' ? stripWorkNerveTitlePrefix(parsed.title) : '',
            hasPasswordInput: parsed.hasPasswordInput === true,
            hasForm: parsed.hasForm === true,
            captureDone: parsed.captureDone === true
          };
        }
      } catch {
        /* ignore metadata read failure */
      }
      return {
        href: options.url,
        title: '',
        hasPasswordInput: false,
        hasForm: false,
        captureDone: false
      };
    };

    const initialDom = await inspectPageDomState();
    let finalUrl = initialDom.href;
    let pageTitle = initialDom.title;
    let detectedLoginForm = initialDom.hasPasswordInput;
    let activeBaseUrl = targetUrl;
    try {
      activeBaseUrl = new URL(finalUrl);
    } catch {
      activeBaseUrl = targetUrl;
    }

    let capturedCookieHeader: string | undefined;
    let capturedCookieExpiresAt: string | undefined;
    let capturedCookiesByHost: Readonly<Record<string, CdpCapturedHostCookies>> | undefined;
    let headedTimedOut = false;
    let headedLoginCompleted = false;

    const shouldCaptureCookies =
      options.mode === 'headed-login' ||
      usePersistentProfile ||
      validAdditionalUrls.length > 0 ||
      Boolean(options.cookieDomainFilter) ||
      Boolean(options.waitForCookieNames && options.waitForCookieNames.length > 0);

    const readCurrentCookies = async (): Promise<CdpCookie[]> => {
      const urlsToQuery = [activeBaseUrl.toString(), options.url];
      if (options.postLoginUrl && !urlsToQuery.includes(options.postLoginUrl)) {
        urlsToQuery.push(options.postLoginUrl);
      }
      try {
        const res = await cdp!.send('Network.getCookies', { urls: urlsToQuery }, 3_000);
        if (Array.isArray(res?.cookies) && res.cookies.length > 0) {
          return res.cookies as CdpCookie[];
        }
        const allRes = await cdp!.send('Network.getAllCookies', {}, 3_000).catch(() => undefined);
        if (Array.isArray(allRes?.cookies)) {
          return allRes.cookies as CdpCookie[];
        }
      } catch {
        /* ignore transient CDP cookie error */
      }
      return [];
    };

    if (!isHeadless) {
      // Headed manual SSO login + post-login business XHR capture dwell!
      const waitNames = options.waitForCookieNames;
      const startedOnLoginPage =
        initialDom.hasPasswordInput || isLoginPageUrl(initialDom.href) || isLoginPageUrl(options.url);
      let initialPreLoginCookieSig: string | undefined;

      while (true) {
        const domState = await inspectPageDomState();
        if (domState.href) {
          finalUrl = domState.href;
          try {
            activeBaseUrl = new URL(finalUrl);
          } catch {
            /* keep previous activeBaseUrl */
          }
        }
        if (domState.title) pageTitle = domState.title;
        detectedLoginForm = domState.hasPasswordInput;

        const allCookies = await readCurrentCookies();
        const domainFilter = options.cookieDomainFilter ?? activeBaseUrl.hostname;
        const selection = selectCookiesAndExpiry(allCookies, domainFilter, waitNames);
        if (startedOnLoginPage && initialPreLoginCookieSig === undefined) {
          initialPreLoginCookieSig = selection.cookieHeader ?? '';
        }

        const explicitWaitSatisfied =
          Boolean(waitNames && waitNames.length > 0) && selection.satisfiedRequired;
        const stillOnUnauthenticatedLoginUi =
          domState.hasPasswordInput ||
          (startedOnLoginPage &&
            isLoginPageUrl(domState.href) &&
            domState.hasForm &&
            (selection.cookieHeader ?? '') === (initialPreLoginCookieSig ?? ''));
        const navigatedAwayFromLogin =
          startedOnLoginPage &&
          !isLoginPageUrl(domState.href) &&
          !domState.hasPasswordInput &&
          /^https?:\/\//i.test(domState.href);

        if (
          (selection.satisfiedRequired && (explicitWaitSatisfied || !stillOnUnauthenticatedLoginUi)) ||
          navigatedAwayFromLogin
        ) {
          if (selection.cookieHeader) {
            capturedCookieHeader = selection.cookieHeader;
            capturedCookieExpiresAt = selection.expiresAt;
          }
          headedLoginCompleted = true;
          break;
        }

        if (Date.now() >= deadlineMs) {
          headedTimedOut = true;
          break;
        }
        await delay(300);
      }

      if (headedLoginCompleted) {
        await syncHeadedAgentBanner(true);
        const offPostLoginLoad = cdp.on('Page.loadEventFired', () => {
          void syncHeadedAgentBanner(true);
        });
        try {
          // If caller passed a separate postLoginUrl (e.g. loginUrl=/login, url=/portal)
          // and the login page did not redirect to postLoginUrl on its own after a brief settle,
          // navigate to postLoginUrl so its business XHRs can be recorded.
          if (options.postLoginUrl && options.postLoginUrl !== options.url && Date.now() < deadlineMs - 1_500) {
            await delay(500);
            const postLoginCheck = await inspectPageDomState();
            let alreadyOnTarget = false;
            try {
              const curParsed = new URL(postLoginCheck.href);
              const wantParsed = new URL(options.postLoginUrl);
              alreadyOnTarget =
                curParsed.origin === wantParsed.origin &&
                curParsed.pathname.replace(/\/+$/, '') === wantParsed.pathname.replace(/\/+$/, '');
            } catch {
              /* ignore */
            }
            const hasInFlight = trackedOrder.some(r => !r.finished);
            if (!alreadyOnTarget && !hasInFlight && isLoginPageUrl(postLoginCheck.href)) {
              await cdp.send(
                'Page.navigate',
                { url: options.postLoginUrl },
                Math.max(1_500, Math.min(8_000, deadlineMs - Date.now()))
              ).catch(() => undefined);
            }
          }

          const dwellStartedAt = Date.now();
          const dwellDeadline = Math.min(deadlineMs, dwellStartedAt + POST_LOGIN_CAPTURE_DWELL_MS);

          while (Date.now() < dwellDeadline) {
            const domState = await inspectPageDomState();
            if (domState.href) {
              finalUrl = domState.href;
              try {
                activeBaseUrl = new URL(finalUrl);
              } catch {
                /* ignore */
              }
            }
            if (domState.title) pageTitle = domState.title;
            detectedLoginForm = domState.hasPasswordInput;

            const allCookies = await readCurrentCookies();
            const domainFilter = options.cookieDomainFilter ?? activeBaseUrl.hostname;
            const selection = selectCookiesAndExpiry(allCookies, domainFilter, options.waitForCookieNames);
            if (selection.cookieHeader) {
              capturedCookieHeader = selection.cookieHeader;
              capturedCookieExpiresAt = selection.expiresAt;
            }

            if (domState.captureDone) {
              break;
            }

            const hasCompletedBusinessXhr = trackedOrder.some(
              r =>
                r.finished &&
                !isAuthLoginPath(r.url) &&
                r.status !== 401 &&
                r.status !== 403 &&
                (r.resourceType === 'XHR' ||
                  r.resourceType === 'Fetch' ||
                  isQueryLikeRequest(r.method, r.url, r.contentType))
            );
            const anyInFlight = trackedOrder.some(r => !r.finished);
            const idleDurationMs = Date.now() - Math.max(dwellStartedAt, lastNetworkActivityAt);
            if (hasCompletedBusinessXhr && !anyInFlight && idleDurationMs >= POST_LOGIN_NETWORK_IDLE_MS) {
              break;
            }

            await delay(250);
          }
        } finally {
          offPostLoginLoad();
        }
      }
    } else if (shouldCaptureCookies) {
      const domainFilter = options.cookieDomainFilter ?? activeBaseUrl.hostname;
      const waitNames = options.waitForCookieNames;
      const cookieWaitDeadline = Math.min(
        deadlineMs,
        Date.now() + (waitNames && waitNames.length > 0 ? 3_000 : 500)
      );

      while (true) {
        const allCookies = await readCurrentCookies();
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

    // Refresh final DOM metadata before extracting L0 bodies & running L1 probes
    const settledDom = await inspectPageDomState();
    if (settledDom.href) {
      finalUrl = settledDom.href;
      try {
        activeBaseUrl = new URL(finalUrl);
      } catch {
        activeBaseUrl = targetUrl;
      }
    }
    if (settledDom.title) pageTitle = settledDom.title;
    detectedLoginForm = settledDom.hasPasswordInput;

    const l0ObservedRequests: CdpObservedRequest[] = [];
    const observedByPath = new Map<string, TrackedRequest>();
    for (const req of trackedOrder) {
      const queryLike = isQueryLikeRequest(req.method, req.url, req.contentType);
      req.isQueryLike = queryLike;
      try {
        const pathname = new URL(req.url).pathname;
        if (!observedByPath.has(pathname) || (req.status && req.status < 400)) {
          observedByPath.set(pathname, req);
        }
      } catch {
        /* ignore */
      }

      let sampleKeys: readonly string[] | undefined;
      let itemFieldSchema: Readonly<Record<string, string>> | undefined;
      if (req.finished && typeof req.contentType === 'string' && req.contentType.toLowerCase().includes('json')) {
        try {
          const bodyRes = await cdp.send('Network.getResponseBody', { requestId: req.requestId }, 2_000);
          if (typeof bodyRes?.body === 'string' && bodyRes.body.length > 0 && bodyRes.body.length <= 512_000) {
            const decoded = bodyRes.base64Encoded
              ? Buffer.from(bodyRes.body, 'base64').toString('utf8')
              : bodyRes.body;
            const parsed = JSON.parse(decoded);
            const struct = summarizeJsonStructure(parsed);
            if (struct.sampleKeys.length > 0) sampleKeys = struct.sampleKeys;
            if (struct.itemFieldSchema) itemFieldSchema = struct.itemFieldSchema;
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
        ...(sampleKeys ? { sampleKeys } : {}),
        ...(itemFieldSchema ? { itemFieldSchema } : {})
      }));
    }

    const l1ProbedEndpoints: CdpProbedEndpoint[] = [];
    if (isHeadless || headedLoginCompleted) {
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
            const boundedText = text.length <= 262144 ? text : '';
            return JSON.stringify({ status: res.status, text: boundedText });
          })()`;

          const evalRes = await cdp.send('Runtime.evaluate', {
            expression: probeExpression,
            awaitPromise: true,
            returnByValue: true
          }, Math.max(2_000, Math.min(8_000, deadlineMs - Date.now())));

          const rawJson = evalRes?.result?.value;
          if (typeof rawJson === 'string') {
            const parsed = JSON.parse(rawJson) as { status?: number; text?: string };
            const status = typeof parsed.status === 'number' ? parsed.status : 0;
            let safeKeys: readonly string[] = Object.freeze([]);
            let itemFieldSchema: Readonly<Record<string, string>> | undefined;
            if (typeof parsed.text === 'string' && parsed.text.length > 0) {
              try {
                const bodyJson = JSON.parse(parsed.text);
                const struct = summarizeJsonStructure(bodyJson);
                safeKeys = struct.sampleKeys;
                itemFieldSchema = struct.itemFieldSchema;
              } catch {
                /* non-JSON L1 body */
              }
            }
            l1ProbedEndpoints.push(Object.freeze({
              method: parsedSpec.method,
              url: sanitizeUrlForLog(parsedSpec.url),
              status,
              sampleKeys: safeKeys,
              ...(itemFieldSchema ? { itemFieldSchema } : {})
            }));
          }
        } catch {
          /* individual L1 probe failure stays non-fatal */
        }
      }
    }

    const visitedTargets: Array<{ requested: URL; finalHref?: string }> = [
      { requested: targetUrl, finalHref: activeBaseUrl.toString() }
    ];
    if (options.postLoginUrl) {
      try {
        const postParsed = new URL(options.postLoginUrl);
        if (!visitedTargets.some(v => v.requested.host.toLowerCase() === postParsed.host.toLowerCase())) {
          visitedTargets.push({ requested: postParsed, finalHref: activeBaseUrl.toString() });
        }
      } catch {
        /* ignore */
      }
    }

    if (isHeadless || headedLoginCompleted) {
      for (const extraUrl of validAdditionalUrls) {
        if (Date.now() >= deadlineMs - 400) break;
        let extraLoadFired = false;
        let resolveExtraLoad: (() => void) | undefined;
        const extraLoadPromise = new Promise<void>((resolvePromise) => {
          resolveExtraLoad = resolvePromise;
        });
        const offExtraLoad = cdp.on('Page.loadEventFired', () => {
          extraLoadFired = true;
          resolveExtraLoad?.();
        });
        try {
          await cdp.send(
            'Page.navigate',
            { url: extraUrl.toString() },
            Math.max(1_500, Math.min(10_000, deadlineMs - Date.now()))
          );
          const extraLoadBudgetMs = Math.max(500, Math.min(deadlineMs - Date.now(), 6_000));
          await Promise.race([extraLoadPromise, delay(extraLoadBudgetMs)]);
        } catch {
          /* non-fatal navigation failure on chained URL */
        } finally {
          offExtraLoad();
        }

        const extraSettleDeadline = Math.min(deadlineMs, Date.now() + (extraLoadFired ? 900 : 500));
        await delay(200);
        while (Date.now() < extraSettleDeadline) {
          const inFlight = trackedOrder.some(r => !r.finished);
          if (!inFlight) break;
          await delay(80);
        }

        let extraFinalHref: string | undefined;
        try {
          const hrefEval = await cdp.send('Runtime.evaluate', {
            expression: 'String(location.href || "")',
            returnByValue: true
          }, 2_000);
          if (typeof hrefEval?.result?.value === 'string' && hrefEval.result.value) {
            extraFinalHref = sanitizeUrlForLog(hrefEval.result.value);
          }
        } catch {
          /* ignore */
        }
        visitedTargets.push({ requested: extraUrl, finalHref: extraFinalHref });
      }
    }

    if (shouldCaptureCookies && (isHeadless || headedLoginCompleted)) {
      const byHost: Record<string, CdpCapturedHostCookies> = {};
      for (const visited of visitedTargets) {
        const queryUrls = [visited.requested.origin + '/', visited.requested.toString()];
        let finalParsed: URL | undefined;
        if (visited.finalHref) {
          try {
            const fp = new URL(visited.finalHref);
            if (fp.protocol === 'http:' || fp.protocol === 'https:') {
              finalParsed = fp;
              if (!queryUrls.includes(fp.toString())) queryUrls.push(fp.toString());
            }
          } catch {
            /* ignore */
          }
        }

        let urlCookies: CdpCookie[] = [];
        try {
          const res = await cdp.send('Network.getCookies', { urls: queryUrls }, 3_000);
          if (Array.isArray(res?.cookies)) {
            urlCookies = res.cookies as CdpCookie[];
          }
          if (urlCookies.length === 0) {
            const allRes = await cdp.send('Network.getAllCookies', {}, 3_000).catch(() => undefined);
            if (Array.isArray(allRes?.cookies)) {
              urlCookies = allRes.cookies as CdpCookie[];
            }
          }
        } catch {
          /* ignore */
        }

        const hostFilter = finalParsed?.hostname ?? visited.requested.hostname;
        const sel = selectCookiesAndExpiry(urlCookies, hostFilter, undefined);
        if (sel.cookieHeader && sel.expiresAt) {
          const entry: CdpCapturedHostCookies = Object.freeze({
            cookieHeader: sel.cookieHeader,
            expiresAt: sel.expiresAt
          });
          byHost[visited.requested.host.toLowerCase()] = entry;
          if (finalParsed) {
            byHost[finalParsed.host.toLowerCase()] = entry;
          }
        }
      }

      if (Object.keys(byHost).length > 0) {
        capturedCookiesByHost = Object.freeze(byHost);
        if (!capturedCookieHeader) {
          const primaryEntry = byHost[targetUrl.host.toLowerCase()] ?? byHost[activeBaseUrl.host.toLowerCase()];
          if (primaryEntry) {
            capturedCookieHeader = primaryEntry.cookieHeader;
            capturedCookieExpiresAt = primaryEntry.expiresAt;
          }
        }
      }
    }

    try {
      browserCdp = await CdpSessionClient.connect(browserWsUrl, 1_500);
      const exitWait = child && child.exitCode === null
        ? new Promise<void>((resolveExit) => {
            const timer = setTimeout(resolveExit, 2_500);
            child!.once('exit', () => {
              clearTimeout(timer);
              resolveExit();
            });
          })
        : Promise.resolve();
      await browserCdp.send('Browser.close', {}, 1_500).catch(() => undefined);
      cdp.close();
      browserCdp.close();
      await exitWait;
    } catch {
      /* fallback to child termination in finally */
    }

    const effectiveHttpStatus = mainDocumentHttpStatus ?? firstDocumentRedirectStatus;
    const redirectedToLogin = Boolean(
      firstDocumentRedirectLocation && isLoginPageUrl(firstDocumentRedirectLocation)
    );
    const redirectedFromNonLoginToLogin = !isLoginPageUrl(options.url) && isLoginPageUrl(finalUrl);
    const hasCookieNow = Boolean(capturedCookieHeader && capturedCookieHeader.trim().length > 0);
    const allQueriesUnauthorized =
      !hasCookieNow &&
      l0ObservedRequests.some(r => r.isQueryLike && (r.status === 401 || r.status === 403)) &&
      !l0ObservedRequests.some(r => r.isQueryLike && typeof r.status === 'number' && r.status >= 200 && r.status < 400);

    const loginRequired = !isHeadless
      ? !headedLoginCompleted || (!hasCookieNow && (detectedLoginForm || isLoginPageUrl(finalUrl)))
      : Boolean(
          detectedLoginForm ||
          effectiveHttpStatus === 401 ||
          effectiveHttpStatus === 403 ||
          redirectedToLogin ||
          redirectedFromNonLoginToLogin ||
          (isLoginPageUrl(finalUrl) && !hasCookieNow) ||
          allQueriesUnauthorized
        );

    let loginFormInspection: LoginFormInspectionResult | undefined;
    if (isHeadless && (detectedLoginForm || loginRequired)) {
      try {
        const htmlEval = await cdp.send('Runtime.evaluate', {
          expression: `(() => {
            const clone = document.documentElement ? document.documentElement.cloneNode(true) : null;
            if (!clone) return '';
            for (const inp of clone.querySelectorAll('input')) {
              if (inp.getAttribute('type') !== 'submit' && inp.getAttribute('type') !== 'button') {
                inp.removeAttribute('value');
              }
            }
            return String(clone.outerHTML || '').slice(0, 65536);
          })()`,
          returnByValue: true
        }, 2_000);
        const sanitizedHtml = typeof htmlEval?.result?.value === 'string' ? htmlEval.result.value : '';
        loginFormInspection = inspectLoginFormStructure({
          html: sanitizedHtml,
          url: finalUrl,
          hasPasswordInput: detectedLoginForm
        });
      } catch {
        loginFormInspection = inspectLoginFormStructure({
          url: finalUrl,
          hasPasswordInput: detectedLoginForm
        });
      }
    }

    if (!isHeadless && headedTimedOut && !hasCookieNow) {
      return Object.freeze({
        ok: false,
        timedOut: true,
        browserClosed: true,
        detectedLoginForm,
        loginRequired: true,
        ...(effectiveHttpStatus !== undefined ? { httpStatus: effectiveHttpStatus } : {}),
        ...(firstDocumentRedirectLocation ? { redirectLocation: firstDocumentRedirectLocation } : {}),
        browserPath,
        finalUrl,
        pageTitle,
        l0ObservedRequests: Object.freeze(l0ObservedRequests),
        l1ProbedEndpoints: Object.freeze(l1ProbedEndpoints),
        l2BlockedMutations: Object.freeze(l2BlockedMutations),
        error: HEADED_LOGIN_TIMEOUT_HINT
      });
    }

    return Object.freeze({
      ok: true,
      ...(headedTimedOut ? { timedOut: true } : {}),
      browserClosed: true,
      detectedLoginForm,
      loginRequired,
      ...(loginFormInspection ? { loginFormInspection } : {}),
      ...(injectedCookiesCount > 0 ? { injectedCookiesCount } : {}),
      ...(effectiveHttpStatus !== undefined ? { httpStatus: effectiveHttpStatus } : {}),
      ...(firstDocumentRedirectLocation ? { redirectLocation: firstDocumentRedirectLocation } : {}),
      browserPath,
      finalUrl,
      pageTitle,
      l0ObservedRequests: Object.freeze(l0ObservedRequests),
      l1ProbedEndpoints: Object.freeze(l1ProbedEndpoints),
      l2BlockedMutations: Object.freeze(l2BlockedMutations),
      ...(capturedCookieHeader ? { capturedCookieHeader } : {}),
      ...(capturedCookieExpiresAt ? { capturedCookieExpiresAt } : {}),
      ...(capturedCookiesByHost ? { capturedCookiesByHost } : {})
    });
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    const isWindowClosed = !isHeadless && /WebSocket closed|session closed|Browser exited/i.test(errMsg);
    return Object.freeze({
      ok: false,
      ...(Date.now() >= deadlineMs - 250 && !isHeadless ? { timedOut: true } : {}),
      browserClosed: true,
      ...(!isHeadless && isWindowClosed ? { loginRequired: true } : {}),
      browserPath,
      l0ObservedRequests: Object.freeze([]),
      l1ProbedEndpoints: Object.freeze([]),
      l2BlockedMutations: Object.freeze(l2BlockedMutations),
      error: errMsg
    });
  } finally {
    cdp?.close();
    browserCdp?.close();
    await terminateBrowserProcess(child);
    if (!usePersistentProfile) {
      await removeTempDirWithRetries(userDataDir);
    }
  }
}

/**
 * High-level Workshop portal probe wrapper executing L0/L1/L2 CDP exploration,
 * storing any captured Auth-B session cookies strictly through an injected local
 * callback (never returning cookies to the LLM), and returning a compact
 * zero-secret structural summary.
 */
export async function summarizeWorkshopPortalProbe(
  input: WorkshopPortalProbeInput,
  hooks?: Readonly<{
    onLocalCookieCaptured?: (host: string, cookie: CdpCapturedHostCookies) => void;
    hasLocalCookieForHost?: (host: string) => boolean;
    getLocalCookieForHost?: (host: string) => CdpCapturedHostCookies | undefined;
  }>
): Promise<Readonly<Record<string, unknown>>> {
  const parsed = new URL(input.url);
  const allowedReadOnlyPaths: string[] = [];
  const probeMutationUrls: Array<{ method: string; url: string }> = [];

  for (const spec of input.readProbes ?? []) {
    if (typeof spec !== 'string' || !spec.trim()) continue;
    const m = /^(GET|POST|PUT|DELETE|PATCH)\s*:\s*(.+)$/i.exec(spec.trim());
    if (m) {
      const method = m[1]!.toUpperCase();
      const rawPath = m[2]!.trim();
      const absUrl = /^https?:\/\//i.test(rawPath) ? rawPath : new URL(rawPath, parsed.origin).toString();
      if (
        method === 'PUT' ||
        method === 'DELETE' ||
        method === 'PATCH' ||
        hasMutationPathVerb(rawPath) ||
        (method === 'POST' && !hasQueryPostVerb(rawPath))
      ) {
        probeMutationUrls.push({ method, url: absUrl });
      } else {
        allowedReadOnlyPaths.push(rawPath);
      }
    } else {
      allowedReadOnlyPaths.push(spec.trim());
    }
  }

  const browserPath = detectLocalBrowserExecutable();
  const entryUrl = input.loginUrl ?? input.url;
  const entryParsed = new URL(entryUrl);

  const isHeaded = input.headed === true;
  let cookiesToInject: readonly CdpInjectCookie[] | undefined =
    input.cookies && input.cookies.length > 0 ? input.cookies : undefined;
  if (!isHeaded && !cookiesToInject && hooks?.getLocalCookieForHost) {
    const cached =
      hooks.getLocalCookieForHost(parsed.host) ??
      hooks.getLocalCookieForHost(entryParsed.host);
    if (cached?.cookieHeader?.trim()) {
      const parsedCookies = parseCookieHeaderToCdpCookies(cached.cookieHeader, entryUrl);
      if (parsedCookies.length > 0) cookiesToInject = parsedCookies;
    }
  }
  const cdpRes = await exploreTargetWithCdp({
    url: entryUrl,
    mode: isHeaded ? 'headed-login' : 'headless-explore',
    ...(input.label ? { label: input.label } : {}),
    ...(input.loginUrl && input.loginUrl !== input.url ? { postLoginUrl: input.url } : {}),
    timeoutMs: input.timeoutMs ?? (isHeaded ? 180_000 : 12_000),
    maxRequests: 60,
    ...(browserPath ? { executablePath: browserPath } : {}),
    ...(allowedReadOnlyPaths.length > 0 ? { allowedReadOnlyPaths } : {}),
    ...(probeMutationUrls.length > 0 ? { probeMutationUrls } : {}),
    ...(cookiesToInject && cookiesToInject.length > 0 ? { cookies: cookiesToInject } : {}),
    ...(input.persistentProfileDir ? { persistentProfileDir: input.persistentProfileDir } : {}),
    ...(input.additionalUrls && input.additionalUrls.length > 0 ? { additionalUrls: input.additionalUrls } : {}),
    cookieDomainFilter: entryParsed.hostname
  });

  if (!cdpRes.ok && !(isHeaded && (cdpRes.timedOut === true || cdpRes.loginRequired === true))) {
    throw new Error(cdpRes.error || 'Pure-CDP browser probe failed');
  }

  let cookieCaptured = Boolean(cdpRes.capturedCookieHeader && cdpRes.capturedCookieHeader.trim().length > 0);
  if (cookieCaptured && cdpRes.capturedCookieHeader) {
    const expiresAt = cdpRes.capturedCookieExpiresAt ?? new Date(Date.now() + DEFAULT_SESSION_COOKIE_TTL_MS).toISOString();
    const stored = Object.freeze({ cookieHeader: cdpRes.capturedCookieHeader, expiresAt });
    hooks?.onLocalCookieCaptured?.(parsed.host, stored);
    hooks?.onLocalCookieCaptured?.(entryParsed.host, stored);
  }
  if (cdpRes.capturedCookiesByHost) {
    for (const [hostKey, hostCookies] of Object.entries(cdpRes.capturedCookiesByHost)) {
      if (hostCookies?.cookieHeader?.trim()) {
        hooks?.onLocalCookieCaptured?.(hostKey, Object.freeze({
          cookieHeader: hostCookies.cookieHeader,
          expiresAt: hostCookies.expiresAt ?? new Date(Date.now() + DEFAULT_SESSION_COOKIE_TTL_MS).toISOString()
        }));
      }
    }
    if (!cookieCaptured && hooks?.hasLocalCookieForHost?.(parsed.host)) {
      cookieCaptured = true;
    }
  }

  const detectedLoginForm = cdpRes.detectedLoginForm === true;

  // Headless same-origin HTML form SSO fallback (only for mock zero-password button forms when loginUrl is explicitly provided)
  if (!cookieCaptured && !detectedLoginForm && input.loginUrl && !isHeaded && entryParsed.host === parsed.host) {
    try {
      const extractSetCookies = (res: Response): string[] => {
        const hdrs = res.headers as unknown as { getSetCookie?: () => string[]; get(n: string): string | null };
        if (typeof hdrs.getSetCookie === 'function') return hdrs.getSetCookie();
        const single = hdrs.get('set-cookie');
        return single ? [single] : [];
      };
      const toCookieHeader = (rawList: readonly string[]): string =>
        rawList
          .map(line => line.split(';')[0]?.trim() ?? '')
          .filter(pair => pair.includes('='))
          .join('; ');

      const getRes = await fetch(entryUrl, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(5_000) });
      let rawCookies = extractSetCookies(getRes);
      if (rawCookies.length === 0) {
        const html = await getRes.text();
        const hasPwField = /<input\b[^>]*type\s*=\s*["']?password["']?/i.test(html);
        const formMatch = !hasPwField ? /<form\b([^>]*)>/i.exec(html) : null;
        if (formMatch && /method\s*=\s*["']?post["']?/i.test(formMatch[1] ?? '')) {
          const actionMatch = /action\s*=\s*["']([^"']+)["']/i.exec(formMatch[1] ?? '');
          const actionUrl = new URL(actionMatch?.[1] ?? entryParsed.pathname, entryParsed.origin);
          if (actionUrl.host === parsed.host) {
            const postRes = await fetch(actionUrl.toString(), {
              method: 'POST',
              redirect: 'manual',
              signal: AbortSignal.timeout(5_000)
            });
            if (postRes.status < 400) {
              rawCookies = extractSetCookies(postRes);
            }
          }
        }
      }
      const cookieHeader = toCookieHeader(rawCookies);
      if (cookieHeader) {
        const expiresAt = new Date(Date.now() + DEFAULT_SESSION_COOKIE_TTL_MS).toISOString();
        const stored = Object.freeze({ cookieHeader, expiresAt });
        hooks?.onLocalCookieCaptured?.(parsed.host, stored);
        hooks?.onLocalCookieCaptured?.(entryParsed.host, stored);
        cookieCaptured = true;
      }
    } catch {
      /* non-fatal fallback */
    }
  }

  const usedOpKeys = new Set<string>();
  const allocateUniqueOpKey = (pathname: string, fallbackIndex: number): string => {
    const base = derivePortalOperationKeyFromPath(pathname, fallbackIndex);
    if (!usedOpKeys.has(base)) {
      usedOpKeys.add(base);
      return base;
    }
    const lastToken = (splitRpcPathTokens(pathname).at(-1) ?? '').replace(/[^a-z0-9]/g, '');
    if (lastToken) {
      const prefix = base.split('.').slice(0, 2).join('.');
      const candidate = `${prefix}.${lastToken}`;
      if (!usedOpKeys.has(candidate)) {
        usedOpKeys.add(candidate);
        return candidate;
      }
    }
    let seq = 2;
    while (usedOpKeys.has(`${base}.${seq}`)) seq += 1;
    const numbered = `${base}.${seq}`;
    usedOpKeys.add(numbered);
    return numbered;
  };

  const candidateByMethodPath = new Map<string, {
    key: string;
    method: string;
    path: string;
    status?: number;
    readOnly: true;
    responseFieldKeys: string[];
    itemFieldSchema?: Record<string, string>;
  }>();

  const registerCandidate = (
    method: string,
    rawUrl: string,
    status: number | undefined,
    sampleKeys: readonly string[] | undefined,
    itemFieldSchema?: Readonly<Record<string, string>>
  ) => {
    if (status !== undefined && (status < 200 || status >= 400)) return;
    let pathname = rawUrl;
    try {
      pathname = new URL(rawUrl).pathname;
    } catch {
      pathname = rawUrl.split('?')[0] ?? rawUrl;
    }
    if (!pathname || isAuthLoginPath(pathname) || hasMutationPathVerb(pathname)) return;
    const upperMethod = method.toUpperCase();
    if (MUTATING_METHODS.has(upperMethod)) return;

    const dedupeKey = `${upperMethod} ${pathname}`;
    const existing = candidateByMethodPath.get(dedupeKey);
    const incomingKeys = sampleKeys ? [...sampleKeys].slice(0, 16) : [];
    if (existing) {
      for (const k of incomingKeys) {
        if (existing.responseFieldKeys.length >= 16) break;
        if (!existing.responseFieldKeys.includes(k)) existing.responseFieldKeys.push(k);
      }
      if (itemFieldSchema) {
        existing.itemFieldSchema = { ...(existing.itemFieldSchema ?? {}), ...itemFieldSchema };
      }
      if (existing.status === undefined && status !== undefined) {
        existing.status = status;
      }
      return;
    }
    candidateByMethodPath.set(dedupeKey, {
      key: allocateUniqueOpKey(pathname, candidateByMethodPath.size + 1),
      method: upperMethod,
      path: pathname,
      ...(status !== undefined ? { status } : {}),
      readOnly: true,
      responseFieldKeys: incomingKeys.slice(0, 12),
      ...(itemFieldSchema ? { itemFieldSchema: { ...itemFieldSchema } } : {})
    });
  };

  for (const req of cdpRes.l0ObservedRequests) {
    if (!req.isQueryLike) continue;
    registerCandidate(req.method, req.url, req.status, req.sampleKeys, req.itemFieldSchema);
  }
  for (const ep of cdpRes.l1ProbedEndpoints) {
    registerCandidate(ep.method, ep.url, ep.status, ep.sampleKeys, ep.itemFieldSchema);
  }

  const candidateOps = [...candidateByMethodPath.values()].map(op =>
    Object.freeze({
      ...op,
      responseFieldKeys: Object.freeze([...op.responseFieldKeys]),
      ...(op.itemFieldSchema ? { itemFieldSchema: Object.freeze({ ...op.itemFieldSchema }) } : {})
    })
  );

  const blocked = cdpRes.l2BlockedMutations.map(
    b => `${b.method} ${b.url} (${b.reason})`
  );

  const resolvedFinalUrl = cdpRes.finalUrl ?? input.url;
  const httpStatus = cdpRes.httpStatus;
  const redirectLocation = cdpRes.redirectLocation;
  const redirectedToLogin = Boolean(redirectLocation && isLoginPageUrl(redirectLocation));
  const redirectedFromPortalToLogin = !isLoginPageUrl(input.url) && isLoginPageUrl(resolvedFinalUrl);
  const hasAuthenticatedCookie =
    cookieCaptured ||
    Boolean((cdpRes.injectedCookiesCount ?? 0) > 0 && hooks?.hasLocalCookieForHost?.(parsed.host));

  const recommendedPortalPlugin =
    candidateOps.length > 0
      ? Object.freeze({
          pluginId: `enterprise.${derivePortalPluginSlug(input.label, parsed.hostname)}.portal`,
          pluginVersion: '1.0.0',
          authMode: hasAuthenticatedCookie ? 'browser-session' : 'public',
          allowedOperations: Object.freeze([...new Set(candidateOps.map(op => op.key))]),
          observedEndpoints: Object.freeze(
            candidateOps.map(op =>
              Object.freeze({
                operation: op.key,
                method: op.method,
                path: op.path,
                responseFieldKeys: op.responseFieldKeys,
                ...(op.itemFieldSchema ? { itemFieldSchema: op.itemFieldSchema } : {})
              })
            )
          )
        })
      : null;

  if (isHeaded && !cookieCaptured && (cdpRes.timedOut === true || cdpRes.ok === false || cdpRes.loginRequired === true || detectedLoginForm)) {
    const timedOut = cdpRes.timedOut === true;
    return Object.freeze({
      ok: false,
      timedOut,
      browserClosed: true,
      engine: 'pure-cdp',
      mode: 'headed-manual-sso',
      targetOriginHost: parsed.host,
      finalUrl: resolvedFinalUrl,
      ...(cdpRes.pageTitle ? { pageTitle: cdpRes.pageTitle } : {}),
      ...(httpStatus !== undefined ? { httpStatus } : {}),
      ...(redirectLocation ? { redirectLocation } : {}),
      detectedLoginForm,
      loginRequired: true,
      authMode: 'browser-session',
      cookieCapturedLocally: false,
      verifiedZeroSecrets: true,
      nextActionHint: timedOut ? HEADED_LOGIN_TIMEOUT_HINT : HEADED_LOGIN_CLOSED_HINT,
      l0Exchanges: cdpRes.l0ObservedRequests.length,
      l1Probes: cdpRes.l1ProbedEndpoints.length,
      l2Blocked: cdpRes.l2BlockedMutations.length,
      l0ObservedRequests: cdpRes.l0ObservedRequests,
      l1ProbedEndpoints: cdpRes.l1ProbedEndpoints,
      l2BlockedMutations: cdpRes.l2BlockedMutations,
      blockedWriteEndpoints: blocked,
      candidateOperations: candidateOps,
      recommendedPortalPlugin
    });
  }

  const loginRequired = isHeaded
    ? Boolean(!cookieCaptured && (cdpRes.loginRequired === true || detectedLoginForm || isLoginPageUrl(resolvedFinalUrl)))
    : Boolean(
        detectedLoginForm ||
        httpStatus === 401 ||
        httpStatus === 403 ||
        ((redirectedToLogin || redirectedFromPortalToLogin || isLoginPageUrl(resolvedFinalUrl)) && !cookieCaptured) ||
        (!cookieCaptured && cdpRes.loginRequired === true)
      );

  const loginFormInspection = cdpRes.loginFormInspection;
  const nextActionHint = !isHeaded && loginRequired
    ? (loginFormInspection && !loginFormInspection.requiresVisibleBrowser && loginFormInspection.recommendedChannel !== 'none'
        ? `${loginFormInspection.reason} 可优先调用 worknerve_workshop_request_probe_credential 在工作台原位完成零回显登录，或按需改用带 [WorkNerve Agent] 标识条的受控浏览器。`
        : HEADLESS_LOGIN_DETECTED_HINT)
    : undefined;

  return Object.freeze({
    ok: true,
    ...(cdpRes.timedOut === true ? { timedOut: true } : {}),
    browserClosed: cdpRes.browserClosed !== false,
    engine: 'pure-cdp',
    mode: isHeaded ? 'headed-manual-sso' : 'headless',
    targetOriginHost: parsed.host,
    finalUrl: resolvedFinalUrl,
    ...(cdpRes.pageTitle ? { pageTitle: cdpRes.pageTitle } : {}),
    ...(httpStatus !== undefined ? { httpStatus } : {}),
    ...(redirectLocation ? { redirectLocation } : {}),
    detectedLoginForm,
    loginRequired,
    ...(loginFormInspection ? { loginFormInspection } : {}),
    ...(cdpRes.injectedCookiesCount ? { injectedCookiesCount: cdpRes.injectedCookiesCount } : {}),
    ...(nextActionHint ? { nextActionHint } : {}),
    authMode: 'browser-session',
    cookieCapturedLocally: cookieCaptured,
    verifiedZeroSecrets: true,
    l0Exchanges: cdpRes.l0ObservedRequests.length,
    l1Probes: cdpRes.l1ProbedEndpoints.length,
    l2Blocked: cdpRes.l2BlockedMutations.length,
    l0ObservedRequests: cdpRes.l0ObservedRequests,
    l1ProbedEndpoints: cdpRes.l1ProbedEndpoints,
    l2BlockedMutations: cdpRes.l2BlockedMutations,
    blockedWriteEndpoints: blocked,
    candidateOperations: candidateOps,
    recommendedPortalPlugin
  });
}

export type HeadlessFormLoginInput = Readonly<{
  url: string;
  fields?: Readonly<Record<string, string>>;
  otpCode?: string;
  existingCookies?: readonly CdpInjectCookie[];
  timeoutMs?: number;
  executablePath?: string;
}>;

export type HeadlessFormLoginResult = Readonly<
  | {
      ok: true;
      cookieHeader: string;
      expiresAt: string;
      finalUrl: string;
      cookiesByHost?: Readonly<Record<string, CdpCapturedHostCookies>>;
    }
  | {
      ok: false;
      requiresVisibleBrowser: boolean;
      reason: string;
      loginFormInspection?: LoginFormInspectionResult;
      finalUrl?: string;
    }
>;

export type LiveQrSessionAuthenticatedPayload = Readonly<{
  cookieHeader: string;
  expiresAt: string;
  finalUrl: string;
  cookiesByHost?: Readonly<Record<string, CdpCapturedHostCookies>>;
}>;

export type CaptureLoginQrInput = Readonly<{
  url: string;
  existingCookies?: readonly CdpInjectCookie[];
  timeoutMs?: number;
  executablePath?: string;
  sessionKey?: string;
  ttlMs?: number;
  pollIntervalMs?: number;
  onAuthenticated?: (payload: LiveQrSessionAuthenticatedPayload) => Promise<void> | void;
  onExpired?: (reason: string) => void;
}>;

export type CaptureLoginQrResult = Readonly<
  | {
      ok: true;
      qrDataUrl: string;
      expiresAt: string;
      refreshToken: string;
      finalUrl?: string;
      liveSessionKey?: string;
    }
  | {
      ok: false;
      requiresVisibleBrowser: boolean;
      reason: string;
      message?: string;
    }
>;

export type LiveQrPageHandle = Readonly<{
  targetUrl: URL;
  readDom: () => Promise<Readonly<{ html: string; url: string }>>;
  locateQr: () => Promise<Readonly<{ found: boolean; dataUrl?: string; clip?: Readonly<{ x: number; y: number; width: number; height: number }> }>>;
  captureClipPng: (clip: Readonly<{ x: number; y: number; width: number; height: number }>) => Promise<string | undefined>;
  getAllCookies: () => Promise<readonly CdpCookie[]>;
  dispose: () => Promise<void>;
}>;

export type LiveQrSessionManager = Readonly<{
  startOrRefresh: (input: CaptureLoginQrInput) => Promise<CaptureLoginQrResult>;
  cancelSession: (sessionKey: string, reason?: string) => Promise<boolean>;
  cancelBySubject: (subject: string, reason?: string) => Promise<number>;
  cancelAll: (reason?: string) => Promise<number>;
  getActiveCount: () => number;
}>;

const SAFE_CUSTOM_FIELD_KEY_RE = /^[A-Za-z0-9_.-]{1,64}$/;
const LIVE_QR_MAX_TTL_MS = 120_000;
const LIVE_QR_DEFAULT_POLL_MS = 1_500;

function validateHeadlessLoginUrl(rawUrl: string): Readonly<{ ok: true; url: URL } | { ok: false; reason: string }> {
  let targetUrl: URL;
  try {
    targetUrl = new URL(rawUrl);
    if (targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:') {
      return Object.freeze({ ok: false as const, reason: 'Invalid login URL: only http:// and https:// URLs are supported' });
    }
  } catch {
    return Object.freeze({ ok: false as const, reason: 'Invalid login URL: only http:// and https:// URLs are supported' });
  }
  if (targetUrl.username || targetUrl.password) {
    return Object.freeze({ ok: false as const, reason: 'Embedded credentials in login URL are forbidden' });
  }
  return Object.freeze({ ok: true as const, url: targetUrl });
}

async function openHeadlessCdpPageHandle(
  options: Readonly<{ url: string; existingCookies?: readonly CdpInjectCookie[]; timeoutMs?: number; executablePath?: string }>
): Promise<Readonly<
  | { ok: true; cdp: CdpSessionClient; targetUrl: URL; deadlineMs: number; dispose: () => Promise<void> }
  | { ok: false; requiresVisibleBrowser: true; reason: string }
>> {
  const checkedUrl = validateHeadlessLoginUrl(options.url);
  if (!checkedUrl.ok) {
    return Object.freeze({ ok: false as const, requiresVisibleBrowser: true as const, reason: checkedUrl.reason });
  }
  const targetUrl = checkedUrl.url;

  const browserPath = detectLocalBrowserExecutable(options.executablePath);
  if (!browserPath) {
    return Object.freeze({
      ok: false as const,
      requiresVisibleBrowser: true as const,
      reason: 'No local Chrome/Edge executable found; please use a visible browser window'
    });
  }

  const timeoutMs = Math.max(3_000, Math.min(options.timeoutMs ?? DEFAULT_TIMEOUT_MS, 60_000));
  const deadlineMs = Date.now() + timeoutMs;
  const userDataDir = mkdtempSync(join(tmpdir(), 'worknerve-cdp-auth-'));
  let child: ChildProcess | undefined;
  let cdp: CdpSessionClient | undefined;
  let disposed = false;

  const dispose = async () => {
    if (disposed) return;
    disposed = true;
    try { cdp?.close(); } catch { /* ignore */ }
    await terminateBrowserProcess(child);
    await removeTempDirWithRetries(userDataDir);
  };

  try {
    const browserEnv: NodeJS.ProcessEnv = { ...process.env };
    delete browserEnv.ELECTRON_RUN_AS_NODE;
    child = spawn(
      browserPath,
      [
        '--remote-debugging-port=0',
        `--user-data-dir=${userDataDir}`,
        '--no-first-run',
        '--disable-fre',
        '--no-default-browser-check',
        '--disable-background-networking',
        '--disable-default-apps',
        '--disable-extensions',
        '--disable-sync',
        '--metrics-recording-only',
        '--mute-audio',
        '--headless=new',
        '--disable-gpu',
        'about:blank'
      ],
      { env: browserEnv, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }
    );

    const { port } = await waitForDevToolsEndpoint(child, userDataDir, deadlineMs);
    const pageWsUrl = await resolvePageTargetWsUrl(port, deadlineMs);
    cdp = await CdpSessionClient.connect(pageWsUrl, Math.max(2_000, deadlineMs - Date.now()));
    await cdp.send('Network.enable', {}, 4_000);
    await cdp.send('Page.enable', {}, 4_000);
    await cdp.send('Runtime.enable', {}, 4_000);

    if (options.existingCookies && options.existingCookies.length > 0) {
      const setParams = formatCdpSetCookiesParams(options.existingCookies, targetUrl);
      if (setParams.cookies.length > 0) {
        await cdp.send('Network.setCookies', setParams as unknown as Record<string, unknown>, 4_000);
      }
    }

    await cdp.send('Page.navigate', { url: targetUrl.toString() }, Math.max(3_000, Math.min(10_000, deadlineMs - Date.now())));
    const loadUntil = Math.min(deadlineMs, Date.now() + 5_000);
    while (Date.now() < loadUntil) {
      const readyRes = await cdp
        .send('Runtime.evaluate', { expression: 'document.readyState', returnByValue: true }, 1_500)
        .catch(() => undefined);
      if (readyRes?.result?.value === 'complete') break;
      await delay(120);
    }
    await delay(250);

    return Object.freeze({ ok: true as const, cdp, targetUrl, deadlineMs, dispose });
  } catch (err) {
    await dispose();
    return Object.freeze({
      ok: false as const,
      requiresVisibleBrowser: true as const,
      reason: err instanceof Error ? err.message : String(err)
    });
  }
}

async function withHeadlessCdpPage<T>(
  options: Readonly<{ url: string; existingCookies?: readonly CdpInjectCookie[]; timeoutMs?: number; executablePath?: string }>,
  runner: (ctx: Readonly<{ cdp: CdpSessionClient; targetUrl: URL; deadlineMs: number }>) => Promise<T>
): Promise<Readonly<{ ok: true; value: T } | { ok: false; requiresVisibleBrowser: true; reason: string }>> {
  const opened = await openHeadlessCdpPageHandle(options);
  if (!opened.ok) return opened;
  try {
    const value = await runner({ cdp: opened.cdp, targetUrl: opened.targetUrl, deadlineMs: opened.deadlineMs });
    return Object.freeze({ ok: true as const, value });
  } catch (err) {
    return Object.freeze({
      ok: false as const,
      requiresVisibleBrowser: true as const,
      reason: err instanceof Error ? err.message : String(err)
    });
  } finally {
    await opened.dispose();
  }
}

async function readPageDomSnapshot(cdp: CdpSessionClient): Promise<Readonly<{ html: string; url: string }>> {
  const res = await cdp
    .send(
      'Runtime.evaluate',
      {
        expression: '({ html: (document.documentElement && document.documentElement.outerHTML ? document.documentElement.outerHTML.slice(0, 131072) : ""), url: String(location.href || "") })',
        returnByValue: true
      },
      3_000
    )
    .catch(() => undefined);
  const val = res?.result?.value as { html?: unknown; url?: unknown } | undefined;
  return Object.freeze({
    html: typeof val?.html === 'string' ? val.html : '',
    url: typeof val?.url === 'string' ? val.url : ''
  });
}

function groupCdpCookiesByHost(cookies: readonly CdpCookie[]): Readonly<Record<string, CdpCapturedHostCookies>> {
  const byHost = new Map<string, CdpCookie[]>();
  for (const c of cookies) {
    const dom = c.domain.trim().toLowerCase().replace(/^\./, '');
    if (!dom || !c.name) continue;
    const list = byHost.get(dom) ?? [];
    list.push(c);
    byHost.set(dom, list);
  }
  const out: Record<string, CdpCapturedHostCookies> = {};
  for (const [host, list] of byHost.entries()) {
    const sel = selectCookiesAndExpiry(list, host, undefined);
    if (sel.cookieHeader && sel.expiresAt) {
      out[host] = Object.freeze({ cookieHeader: sel.cookieHeader, expiresAt: sel.expiresAt });
    }
  }
  return Object.freeze(out);
}

/**
 * Executes a Zero-Echo headless form / OTP login over pure CDP (`R2-12`):
 * - Inspects the login page via `inspectLoginFormStructure` first.
 * - Immediately fails closed with `{ ok: false, requiresVisibleBrowser: true }`
 *   whenever CAPTCHA, WebAuthn/Passkey, or external SSO redirect is detected
 *   (NEVER bypasses CAPTCHA or anti-bot challenges).
 * - Otherwise fills username/password/OTP fields, submits, and extracts cookies
 *   via `Network.getAllCookies`.
 */
export async function executeHeadlessFormLogin(
  input: HeadlessFormLoginInput
): Promise<HeadlessFormLoginResult> {
  const session = await withHeadlessCdpPage(
    {
      url: input.url,
      ...(input.existingCookies ? { existingCookies: input.existingCookies } : {}),
      ...(input.timeoutMs !== undefined ? { timeoutMs: input.timeoutMs } : {}),
      ...(input.executablePath ? { executablePath: input.executablePath } : {})
    },
    async ({ cdp, targetUrl, deadlineMs }): Promise<HeadlessFormLoginResult> => {
      const before = await readPageDomSnapshot(cdp);
      const inspection = inspectLoginFormStructure({ html: before.html, url: before.url || targetUrl.toString() });
      if (inspection.hasCaptcha || inspection.hasWebAuthn || inspection.requiresVisibleBrowser) {
        return Object.freeze({
          ok: false as const,
          requiresVisibleBrowser: true,
          reason: inspection.reason,
          loginFormInspection: inspection,
          finalUrl: sanitizeUrlForLog(before.url || targetUrl.toString())
        });
      }

      const fieldsPayload: Record<string, string> = {};
      for (const [k, v] of Object.entries(input.fields ?? {})) {
        if (typeof v === 'string' && v.length > 0 && SAFE_CUSTOM_FIELD_KEY_RE.test(k)) {
          fieldsPayload[k] = v;
        }
      }
      if (typeof input.otpCode === 'string' && input.otpCode.trim().length > 0 && !fieldsPayload.otpCode) {
        fieldsPayload.otpCode = input.otpCode.trim();
      }

      const fillExpr = `(() => {
        const data = ${JSON.stringify(fieldsPayload)};
        const setVal = (el, val) => {
          if (!el || typeof val !== 'string') return false;
          const proto = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
          if (proto && typeof proto.set === 'function') proto.set.call(el, val);
          else el.value = val;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
          return true;
        };
        const isVisible = (el) => {
          if (!el || el.disabled || el.type === 'hidden') return false;
          const st = window.getComputedStyle(el);
          return st.display !== 'none' && st.visibility !== 'hidden';
        };
        let filled = 0;
        let activeForm = null;
        const usernameVal = data.username || data.user || data.email || data.account || '';
        const passwordVal = data.password || data.pass || data.passwd || '';
        const otpVal = data.otpCode || data.otp || data.code || '';

        if (usernameVal) {
          const userEl =
            document.querySelector('input[autocomplete="username"], input[name*="user" i], input[name*="login" i], input[name*="account" i], input[name*="email" i], input[id*="user" i]') ||
            Array.from(document.querySelectorAll('input[type="text"], input[type="email"], input[type="tel"], input:not([type])')).find(isVisible);
          if (setVal(userEl, usernameVal)) {
            filled += 1;
            activeForm = activeForm || userEl.form;
          }
        }
        if (passwordVal) {
          const passEl = document.querySelector('input[type="password"]');
          if (setVal(passEl, passwordVal)) {
            filled += 1;
            activeForm = activeForm || passEl.form;
          }
        }
        if (otpVal) {
          const otpEl =
            document.querySelector('input[autocomplete="one-time-code"], input[name*="otp" i], input[name*="totp" i], input[name*="sms" i], input[name*="code" i], input[id*="otp" i], input[id*="code" i]') ||
            (!usernameVal && !passwordVal
              ? Array.from(document.querySelectorAll('input[type="text"], input[type="tel"], input[type="number"], input:not([type])')).find(isVisible)
              : null);
          if (setVal(otpEl, otpVal)) {
            filled += 1;
            activeForm = activeForm || otpEl.form;
          }
        }
        for (const [k, v] of Object.entries(data)) {
          if (['username', 'user', 'email', 'account', 'password', 'pass', 'passwd', 'otpCode', 'otp', 'code'].includes(k)) continue;
          if (!/^[A-Za-z0-9_.-]{1,64}$/.test(k)) continue;
          const el = document.querySelector('input[name="' + k + '"], input[id="' + k + '"]');
          if (setVal(el, v)) {
            filled += 1;
            activeForm = activeForm || el.form;
          }
        }
        if (filled === 0) return { submitted: false, filled: 0 };
        const submitBtn =
          (activeForm && activeForm.querySelector('button[type="submit"], input[type="submit"], button:not([type="button"])')) ||
          document.querySelector('button[type="submit"], input[type="submit"]');
        if (activeForm && typeof activeForm.requestSubmit === 'function') {
          activeForm.requestSubmit(submitBtn instanceof HTMLElement ? submitBtn : undefined);
          return { submitted: true, filled };
        }
        if (submitBtn instanceof HTMLElement) {
          submitBtn.click();
          return { submitted: true, filled };
        }
        if (activeForm && typeof activeForm.submit === 'function') {
          activeForm.submit();
          return { submitted: true, filled };
        }
        return { submitted: false, filled };
      })()`;

      const fillRes = await cdp.send('Runtime.evaluate', { expression: fillExpr, returnByValue: true }, 4_000);
      const fillVal = fillRes?.result?.value as { submitted?: boolean; filled?: number } | undefined;
      if (!fillVal?.submitted) {
        return Object.freeze({
          ok: false as const,
          requiresVisibleBrowser: true,
          reason: 'Could not locate submittable form/OTP inputs on login page; please use [WorkNerve Agent] visible browser.',
          loginFormInspection: inspection,
          finalUrl: sanitizeUrlForLog(before.url || targetUrl.toString())
        });
      }

      const initialUrl = before.url || targetUrl.toString();
      const waitUntil = Math.min(deadlineMs, Date.now() + 5_000);
      await delay(350);
      let finalUrl = initialUrl;
      let latestCookies: readonly CdpCookie[] = [];
      while (Date.now() < waitUntil) {
        const snap = await readPageDomSnapshot(cdp);
        finalUrl = snap.url || finalUrl;
        const cookieRes = await cdp.send('Network.getAllCookies', {}, 2_500).catch(() => ({ cookies: [] }));
        latestCookies = Array.isArray(cookieRes?.cookies) ? (cookieRes.cookies as CdpCookie[]) : [];
        const sel = selectCookiesAndExpiry(latestCookies, targetUrl.hostname, undefined);
        const navigatedAway = finalUrl !== initialUrl && !isLoginPageUrl(finalUrl);
        if (navigatedAway && sel.cookieHeader) break;
        if (sel.cookieHeader && !isLoginPageUrl(finalUrl)) break;
        await delay(200);
      }

      const after = await readPageDomSnapshot(cdp);
      const postInspection = inspectLoginFormStructure({ html: after.html, url: after.url || finalUrl });
      if (postInspection.hasCaptcha || postInspection.hasWebAuthn) {
        return Object.freeze({
          ok: false as const,
          requiresVisibleBrowser: true,
          reason: postInspection.reason,
          loginFormInspection: postInspection,
          finalUrl: sanitizeUrlForLog(after.url || finalUrl)
        });
      }

      const finalCookieRes = await cdp.send('Network.getAllCookies', {}, 2_500).catch(() => ({ cookies: latestCookies }));
      const allCookies = Array.isArray(finalCookieRes?.cookies) ? (finalCookieRes.cookies as CdpCookie[]) : latestCookies;
      const selected = selectCookiesAndExpiry(allCookies, targetUrl.hostname, undefined);
      if (!selected.cookieHeader || !selected.expiresAt) {
        return Object.freeze({
          ok: false as const,
          requiresVisibleBrowser: true,
          reason: 'Headless login completed without yielding authenticated session cookies; please complete login in [WorkNerve Agent] visible browser.',
          loginFormInspection: postInspection,
          finalUrl: sanitizeUrlForLog(after.url || finalUrl)
        });
      }

      return Object.freeze({
        ok: true as const,
        cookieHeader: selected.cookieHeader,
        expiresAt: selected.expiresAt,
        finalUrl: sanitizeUrlForLog(after.url || finalUrl),
        cookiesByHost: groupCdpCookiesByHost(allCookies)
      });
    }
  );

  if (!session.ok) {
    return Object.freeze({
      ok: false as const,
      requiresVisibleBrowser: true,
      reason: session.reason
    });
  }
  return session.value;
}

async function launchRealLiveQrPage(
  input: CaptureLoginQrInput
): Promise<Readonly<{ ok: true; handle: LiveQrPageHandle } | { ok: false; requiresVisibleBrowser: true; reason: string }>> {
  const opened = await openHeadlessCdpPageHandle({
    url: input.url,
    ...(input.existingCookies ? { existingCookies: input.existingCookies } : {}),
    ...(input.timeoutMs !== undefined ? { timeoutMs: input.timeoutMs } : {}),
    ...(input.executablePath ? { executablePath: input.executablePath } : {})
  });
  if (!opened.ok) return opened;
  const { cdp, targetUrl, dispose } = opened;
  const handle: LiveQrPageHandle = Object.freeze({
    targetUrl,
    readDom: () => readPageDomSnapshot(cdp),
    locateQr: async () => {
      const locateRes = await cdp.send(
        'Runtime.evaluate',
        {
          expression: `(() => {
            const selectors = [
              '[data-qr] canvas',
              '[class*="qr" i] canvas',
              '[id*="qr" i] canvas',
              'canvas[class*="qr" i]',
              'canvas[id*="qr" i]',
              '[data-qr] img',
              '[class*="qr" i] img',
              '[id*="qr" i] img',
              'img[class*="qr" i]',
              'img[id*="qr" i]',
              'img[alt*="qr" i]',
              'img[alt*="二维" i]',
              '[data-qr]',
              '[class*="qr-code" i]',
              '[id*="qrcode" i]',
              'canvas'
            ];
            for (const sel of selectors) {
              const el = document.querySelector(sel);
              if (!el) continue;
              const rect = el.getBoundingClientRect();
              if (!rect || rect.width < 48 || rect.height < 48) continue;
              if (el.tagName === 'CANVAS') {
                try {
                  const dataUrl = el.toDataURL('image/png');
                  if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/png;base64,')) {
                    return { found: true, dataUrl, clip: { x: rect.x, y: rect.y, width: rect.width, height: rect.height } };
                  }
                } catch {}
              }
              return { found: true, clip: { x: Math.max(0, rect.x), y: Math.max(0, rect.y), width: rect.width, height: rect.height } };
            }
            return { found: false };
          })()`,
          returnByValue: true
        },
        3_000
      );
      const val = locateRes?.result?.value as
        | { found?: boolean; dataUrl?: string; clip?: { x: number; y: number; width: number; height: number } }
        | undefined;
      return Object.freeze({
        found: Boolean(val?.found),
        ...(typeof val?.dataUrl === 'string' ? { dataUrl: val.dataUrl } : {}),
        ...(val?.clip ? { clip: Object.freeze({ ...val.clip }) } : {})
      });
    },
    captureClipPng: async (clip) => {
      const shot = await cdp.send(
        'Page.captureScreenshot',
        {
          format: 'png',
          clip: {
            x: clip.x,
            y: clip.y,
            width: Math.min(800, clip.width),
            height: Math.min(800, clip.height),
            scale: 1
          }
        },
        4_000
      );
      return typeof shot?.data === 'string' && shot.data.length > 0
        ? `data:image/png;base64,${shot.data}`
        : undefined;
    },
    getAllCookies: async () => {
      const res = await cdp.send('Network.getAllCookies', {}, 2_500).catch(() => ({ cookies: [] }));
      return Array.isArray(res?.cookies) ? (res.cookies as CdpCookie[]) : [];
    },
    dispose
  });
  return Object.freeze({ ok: true as const, handle });
}

/**
 * Bounded-TTL live headless QR session manager (`R2-12`):
 * - Enforces max 1 live session per `sessionKey` (e.g. `subject:sourceId`).
 * - Captures raster PNG QR and keeps the headless page alive up to `ttlMs` (<= 120s).
 * - Polls cookies + URL transition every ~1.5s; invokes `onAuthenticated` on scan completion.
 * - Guarantees zero zombie Chrome processes on completion, expiry, refresh replacement,
 *   subject revocation, or host shutdown.
 */
export function createLiveHeadlessQrSessionManager(
  deps?: Readonly<{
    launchPage?: (input: CaptureLoginQrInput) => Promise<Readonly<{ ok: true; handle: LiveQrPageHandle } | { ok: false; requiresVisibleBrowser: true; reason: string }>>;
  }>
): LiveQrSessionManager {
  const launchPage = deps?.launchPage ?? launchRealLiveQrPage;
  const sessions = new Map<string, {
    sessionKey: string;
    refreshToken: string;
    close: (reason: string, notifyExpired: boolean) => Promise<void>;
  }>();

  async function cancelSession(sessionKey: string, reason = 'cancelled'): Promise<boolean> {
    const existing = sessions.get(sessionKey);
    if (!existing) return false;
    await existing.close(reason, true);
    return true;
  }

  async function cancelBySubject(subject: string, reason = 'revoked'): Promise<number> {
    const prefix = `${subject}:`;
    let count = 0;
    for (const [key, rec] of [...sessions.entries()]) {
      if (key === subject || key.startsWith(prefix)) {
        await rec.close(reason, true);
        count += 1;
      }
    }
    return count;
  }

  async function cancelAll(reason = 'host-closed'): Promise<number> {
    let count = 0;
    for (const rec of [...sessions.values()]) {
      await rec.close(reason, true);
      count += 1;
    }
    return count;
  }

  async function startOrRefresh(input: CaptureLoginQrInput): Promise<CaptureLoginQrResult> {
    const checkedUrl = validateHeadlessLoginUrl(input.url);
    if (!checkedUrl.ok) {
      return Object.freeze({
        ok: false as const,
        requiresVisibleBrowser: true,
        reason: checkedUrl.reason,
        message: '登录地址无效或包含禁止的嵌入式凭据，请改用受控浏览器登录。'
      });
    }

    const sessionKey = (input.sessionKey?.trim() || `anon:${checkedUrl.url.host}`).slice(0, 160);
    // Max 1 live QR session per sessionKey: cleanly tear down any prior session before spawning replacement.
    await cancelSession(sessionKey, 'replaced');

    const launched = await launchPage(input);
    if (!launched.ok) {
      return Object.freeze({
        ok: false as const,
        requiresVisibleBrowser: true,
        reason: launched.reason,
        message: '二维码捕获不可用，请改用受控浏览器登录。'
      });
    }

    const handle = launched.handle;
    try {
      const snap = await handle.readDom();
      const inspection = inspectLoginFormStructure({ html: snap.html, url: snap.url || handle.targetUrl.toString() });
      if (inspection.hasCaptcha || inspection.hasWebAuthn) {
        await handle.dispose();
        return Object.freeze({
          ok: false as const,
          requiresVisibleBrowser: true,
          reason: inspection.reason,
          message: inspection.reason
        });
      }

      const located = await handle.locateQr();
      if (!located.found) {
        await handle.dispose();
        return Object.freeze({
          ok: false as const,
          requiresVisibleBrowser: true,
          reason: 'No scannable QR code container found on login page',
          message: '未在登录页检测到可扫描二维码，请改用受控浏览器登录。'
        });
      }

      let qrDataUrl =
        typeof located.dataUrl === 'string' && located.dataUrl.startsWith('data:image/png;base64,')
          ? located.dataUrl
          : '';
      if (!qrDataUrl && located.clip) {
        qrDataUrl = (await handle.captureClipPng(located.clip)) ?? '';
      }
      if (!qrDataUrl.startsWith('data:image/png;base64,')) {
        await handle.dispose();
        return Object.freeze({
          ok: false as const,
          requiresVisibleBrowser: true,
          reason: 'Unable to capture raster PNG QR image',
          message: '二维码截图捕获失败，请改用受控浏览器登录。'
        });
      }

      const ttlMs = Math.max(500, Math.min(input.ttlMs ?? LIVE_QR_MAX_TTL_MS, LIVE_QR_MAX_TTL_MS));
      const pollMs = Math.max(50, Math.min(input.pollIntervalMs ?? LIVE_QR_DEFAULT_POLL_MS, 5_000));
      const refreshToken = `qr-${randomUUID()}`;
      const expiresAt = new Date(Date.now() + ttlMs).toISOString();
      const initialUrl = snap.url || handle.targetUrl.toString();
      const baselineCookies = await handle.getAllCookies().catch(() => [] as readonly CdpCookie[]);
      const baselineHeader = selectCookiesAndExpiry(baselineCookies, handle.targetUrl.hostname, undefined).cookieHeader ?? '';

      let closed = false;
      let polling = false;
      let pollTimer: ReturnType<typeof setInterval> | undefined;
      let ttlTimer: ReturnType<typeof setTimeout> | undefined;

      const close = async (reason: string, notifyExpired: boolean): Promise<void> => {
        if (closed) return;
        closed = true;
        if (pollTimer) clearInterval(pollTimer);
        if (ttlTimer) clearTimeout(ttlTimer);
        if (sessions.get(sessionKey)?.refreshToken === refreshToken) {
          sessions.delete(sessionKey);
        }
        await handle.dispose();
        if (notifyExpired) {
          try { input.onExpired?.(reason); } catch { /* isolate callback */ }
        }
      };

      ttlTimer = setTimeout(() => {
        void close('expired', true);
      }, ttlMs);
      if (typeof ttlTimer.unref === 'function') ttlTimer.unref();

      pollTimer = setInterval(() => {
        if (closed || polling) return;
        polling = true;
        void (async () => {
          try {
            const curDom = await handle.readDom();
            const curUrl = curDom.url || initialUrl;
            const cookies = await handle.getAllCookies();
            const sel = selectCookiesAndExpiry(cookies, handle.targetUrl.hostname, undefined);
            const navigatedAway = curUrl !== initialUrl && !isLoginPageUrl(curUrl);
            const cookiesChanged = Boolean(sel.cookieHeader && sel.cookieHeader !== baselineHeader);
            if (sel.cookieHeader && sel.expiresAt && (navigatedAway || cookiesChanged)) {
              const payload: LiveQrSessionAuthenticatedPayload = Object.freeze({
                cookieHeader: sel.cookieHeader,
                expiresAt: sel.expiresAt,
                finalUrl: sanitizeUrlForLog(curUrl),
                cookiesByHost: groupCdpCookiesByHost(cookies)
              });
              await close('authenticated', false);
              try {
                await input.onAuthenticated?.(payload);
              } catch {
                /* isolate caller callback error after browser teardown */
              }
            }
          } catch {
            /* ignore transient poll error until next tick or TTL */
          } finally {
            polling = false;
          }
        })();
      }, pollMs);
      if (typeof pollTimer.unref === 'function') pollTimer.unref();

      sessions.set(sessionKey, { sessionKey, refreshToken, close });
      return Object.freeze({
        ok: true as const,
        qrDataUrl,
        expiresAt,
        refreshToken,
        finalUrl: sanitizeUrlForLog(initialUrl),
        liveSessionKey: sessionKey
      });
    } catch (err) {
      await handle.dispose();
      return Object.freeze({
        ok: false as const,
        requiresVisibleBrowser: true,
        reason: err instanceof Error ? err.message : String(err),
        message: '二维码捕获异常，请改用受控浏览器登录。'
      });
    }
  }

  return Object.freeze({
    startOrRefresh,
    cancelSession,
    cancelBySubject,
    cancelAll,
    getActiveCount: () => sessions.size
  });
}

const defaultLiveQrManager = createLiveHeadlessQrSessionManager();

/**
 * Starts or refreshes a bounded-TTL (<=120s) live headless QR login session (`R2-12`).
 * Captures a raster PNG QR code (`data:image/png;base64,...`) and keeps the page alive
 * polling for scan completion until authenticated, expired, replaced, revoked, or shut down.
 */
export async function captureLoginQrCode(
  input: CaptureLoginQrInput
): Promise<CaptureLoginQrResult> {
  return defaultLiveQrManager.startOrRefresh(input);
}

export function cancelLiveQrSession(sessionKey: string, reason?: string): Promise<boolean> {
  return defaultLiveQrManager.cancelSession(sessionKey, reason);
}

export function cancelLiveQrSessionsForSubject(subject: string, reason?: string): Promise<number> {
  return defaultLiveQrManager.cancelBySubject(subject, reason);
}

export function cancelAllLiveQrSessions(reason?: string): Promise<number> {
  return defaultLiveQrManager.cancelAll(reason);
}
