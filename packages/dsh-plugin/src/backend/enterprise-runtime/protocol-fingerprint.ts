// Lean HTTP Protocol Fingerprinting, Subpath-Safe Origin Keys & Enterprise Network Diagnostics
// (R2-13, T1-02, T1-03). Pure runtime helper — zero Workshop or Node builtin imports!

export type DetectedHttpPlatform =
  | 'jenkins' | 'gitlab' | 'github' | 'jira' | 'confluence' | 'mattermost' | 'ical' | 'custom-portal';
export type FingerprintAuthScheme =
  | 'basic' | 'bearer' | 'private-token' | 'browser-session' | 'custom-header' | 'none';
export type HttpFingerprintInput = Readonly<{
  url: string;
  status?: number;
  headers?: Readonly<Record<string, string | readonly string[] | undefined>> | Headers;
  bodySnippet?: string;
}>;
export type HttpPlatformFingerprint = Readonly<{
  platform: DetectedHttpPlatform;
  knownOss: boolean;
  skipStageACredential: boolean;
  confidence: 'high' | 'medium' | 'low';
  authScheme: FingerprintAuthScheme;
  version?: string;
  evidence: readonly string[];
  loginFormDetected?: boolean;
  loginFormHints?: readonly string[];
  originKey?: string;
}>;
export type NetworkDiagnosticCategory =
  | 'self-signed-ca' | 'corporate-proxy' | 'dns' | 'timeout' | 'connection-refused' | 'unknown';
export type NetworkDiagnosticsResult = Readonly<{
  kind: NetworkDiagnosticCategory;
  code?: string;
  url?: string;
  host?: string;
  summary: string;
  guidance: string;
  retryable: boolean;
}>;

const SELF_SIGNED_CA_CODES = new Set([
  'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'DEPTH_ZERO_SELF_SIGNED_CERT',
  'UNABLE_TO_GET_ISSUER_CERT', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'ERR_TLS_CERT_ALTNAME_INVALID', 'ERR_TLS_CERT_SIGNATURE_ALGORITHM_UNSUPPORTED'
]);
const PROXY_CODES = new Set(['EPROXY', 'ERR_PROXY_CONNECTION_FAILED', 'ECONNRESET_PROXY']);
const DNS_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN', 'EAI_FAIL', 'ENODATA', 'ESERVFAIL']);
const TIMEOUT_CODES = new Set(['ETIMEDOUT', 'ESOCKETTIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT']);
const REFUSED_CODES = new Set(['ECONNREFUSED', 'EHOSTUNREACH', 'ENETUNREACH', 'ECONNRESET', 'ECONNABORTED', 'EPIPE', 'UND_ERR_SOCKET']);

function normalizeHeaderMap(raw: HttpFingerprintInput['headers']): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  if (!raw) return Object.freeze(out);
  if (typeof Headers !== 'undefined' && raw instanceof Headers) {
    raw.forEach((v, k) => { const kl = k.trim().toLowerCase(); if (kl && v) out[kl] = v.trim(); });
    return Object.freeze(out);
  }
  for (const [k, v] of Object.entries(raw)) {
    const kl = k.trim().toLowerCase();
    if (!kl || v === undefined) continue;
    const joined = Array.isArray(v) ? v.map(x => String(x).trim()).filter(Boolean).join(', ') : (typeof v === 'string' ? v.trim() : '');
    if (joined) out[kl] = joined;
  }
  return Object.freeze(out);
}

/**
 * Normalizes a source URL or host+subpath into a canonical origin key while PRESERVING
 * subpaths (`https://rd.corp/gitlab` -> `https://rd.corp/gitlab`, NOT `https://rd.corp`)
 * so services under different paths on the same reverse-proxy host never collide (T1-02).
 */
export function normalizeSourceOriginKey(rawUrl: string | undefined): string | undefined {
  if (typeof rawUrl !== 'string') return undefined;
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\s\x00-\x1f\x7f]/.test(trimmed)) return undefined;
  const hasHttpScheme = /^https?:\/\//i.test(trimmed);
  if (!hasHttpScheme && /^[a-z][a-z0-9+.-]*:/i.test(trimmed) && !/^[A-Za-z0-9.-]+:\d{1,5}(?:\/|$)/.test(trimmed)) {
    return undefined;
  }
  try {
    const parsed = hasHttpScheme ? new URL(trimmed) : new URL(`https://${trimmed}`);
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.username || parsed.password) return undefined;
    if (!hasHttpScheme && (parsed.search || parsed.hash)) return undefined;
    const cleanPath = parsed.pathname.replace(/\/{2,}/g, '/').replace(/\/+$/, '');
    if (hasHttpScheme) return cleanPath.length > 0 ? `${parsed.origin}${cleanPath}` : parsed.origin;
    const hostLower = parsed.host.toLowerCase();
    return cleanPath.length > 0 ? `${hostLower}${cleanPath}` : hostLower;
  } catch {
    return undefined;
  }
}

function detectLoginFormHints(body: string, headers: Readonly<Record<string, string>>): readonly string[] {
  const hints: string[] = [];
  if (/<form\b/i.test(body)) hints.push('html-form');
  if (/<input\b[^>]*type\s*=\s*["']?password["']?/i.test(body)) hints.push('password-input');
  if (/\b(?:username|user[_-]?name|account|employee[_-]?id|work[_-]?no|login[_-]?id)\b/i.test(body)) hints.push('username-field');
  if (/\b(?:csrf[_-]?token|authenticity_token|_csrf|xsrf)\b/i.test(body) || headers['x-csrf-token']) hints.push('csrf-token');
  if (/\b(?:oauth2?|saml|cas\/login|sso|oidc|openid)\b/i.test(body) || /(?:sso|oauth|saml|cas|login)/i.test(headers.location ?? '')) {
    hints.push('sso-redirect');
  }
  return Object.freeze(hints);
}

/**
 * Inspects real HTTP response headers & body FIRST to fingerprint known OSS platforms vs custom
 * web portals (R2-13). NEVER guesses GitLab on a bare 401 response!
 */
export function fingerprintHttpPlatform(input: HttpFingerprintInput): HttpPlatformFingerprint {
  const headers = normalizeHeaderMap(input.headers);
  const body = typeof input.bodySnippet === 'string' ? input.bodySnippet.slice(0, 65_536) : '';
  const bodyLower = body.toLowerCase();
  const originKey = normalizeSourceOriginKey(input.url);
  let parsedUrl: URL | undefined;
  try { parsedUrl = new URL(/^https?:\/\//i.test(input.url) ? input.url : `https://${input.url}`); } catch { parsedUrl = undefined; }
  const urlPathLower = (parsedUrl?.pathname ?? '').toLowerCase();
  const urlHostLower = (parsedUrl?.hostname ?? '').toLowerCase();
  const wwwAuth = headers['www-authenticate'] ?? '';
  const hasBasicAuth = /\bbasic\b/i.test(wwwAuth);
  const headerKeys = Object.keys(headers);

  // 1) Jenkins (headers FIRST, or WWW-Authenticate: Basic + Jenkins hints)
  const jenkinsEvidence: string[] = [];
  if (headers['x-jenkins']) jenkinsEvidence.push(`header:x-jenkins=${headers['x-jenkins']}`);
  if (headers['x-hudson']) jenkinsEvidence.push(`header:x-hudson=${headers['x-hudson']}`);
  if (headers['x-jenkins-session']) jenkinsEvidence.push('header:x-jenkins-session');
  if (headers['x-jenkins-cli-port'] || headers['x-hudson-cli-port'] || headers['x-jenkins-cli2-port']) {
    jenkinsEvidence.push('header:jenkins-cli-port');
  }
  const hasJenkinsHint = jenkinsEvidence.length > 0 ||
    /\b(?:jenkins|hudson)\b/i.test(wwwAuth) ||
    /\b(?:jenkins|hudson\.model\.hudson|crumbissuer|j_acegi_security_check|j_spring_security_check)\b/i.test(bodyLower) ||
    /(?:^|\/)jenkins(?:\/|$)/i.test(urlPathLower);
  if (jenkinsEvidence.length > 0 || (hasBasicAuth && hasJenkinsHint)) {
    if (hasBasicAuth) jenkinsEvidence.push('header:www-authenticate=Basic');
    if (jenkinsEvidence.length === 1 && hasBasicAuth) jenkinsEvidence.push('hint:jenkins');
    const ver = headers['x-jenkins'] ?? headers['x-hudson'];
    return Object.freeze({
      platform: 'jenkins', knownOss: true, skipStageACredential: true,
      confidence: ver ? 'high' : 'medium', authScheme: 'basic',
      ...(ver ? { version: ver } : {}),
      evidence: Object.freeze(jenkinsEvidence), ...(originKey ? { originKey } : {})
    });
  }

  // 2) GitLab (real GitLab headers / session / API v4 signature — NEVER bare 401!)
  const gitlabEvidence: string[] = [];
  for (const k of headerKeys) {
    if (k.startsWith('x-gitlab-') || k === 'gitlab-lb' || k === 'gitlab-sv') gitlabEvidence.push(`header:${k}`);
  }
  if ((headers['set-cookie'] ?? '').toLowerCase().includes('_gitlab_session')) gitlabEvidence.push('cookie:_gitlab_session');
  if (wwwAuth.toLowerCase().includes('gitlab')) gitlabEvidence.push('header:www-authenticate=gitlab');
  if (/\bgon\.gitlab_url\b|content\s*=\s*["']gitlab["']|gitlab-ui/i.test(body)) gitlabEvidence.push('body:gitlab-marker');
  if (/(?:^|\/)api\/v4(?:\/|$)/i.test(urlPathLower)) gitlabEvidence.push('url:/api/v4');
  if (gitlabEvidence.length > 0) {
    return Object.freeze({
      platform: 'gitlab', knownOss: true, skipStageACredential: true,
      confidence: gitlabEvidence.some(e => e.startsWith('header:') || e.startsWith('cookie:')) ? 'high' : 'medium',
      authScheme: 'private-token', evidence: Object.freeze(gitlabEvidence), ...(originKey ? { originKey } : {})
    });
  }

  // 3) GitHub / GitHub Enterprise Server
  const githubEvidence: string[] = [];
  if (headers['x-github-request-id']) githubEvidence.push('header:x-github-request-id');
  if (headers['x-github-media-type']) githubEvidence.push('header:x-github-media-type');
  if (headers['x-github-enterprise-version']) githubEvidence.push(`header:x-github-enterprise-version=${headers['x-github-enterprise-version']}`);
  if ((headers.server ?? '').toLowerCase().includes('github.com')) githubEvidence.push('header:server=github.com');
  if (urlHostLower === 'github.com' || urlHostLower === 'api.github.com' || urlHostLower.endsWith('.github.com')) {
    githubEvidence.push(`host:${urlHostLower}`);
  }
  if (githubEvidence.length > 0) {
    return Object.freeze({
      platform: 'github', knownOss: true, skipStageACredential: true,
      confidence: headers['x-github-request-id'] || headers['x-github-enterprise-version'] ? 'high' : 'medium',
      authScheme: 'bearer', ...(headers['x-github-enterprise-version'] ? { version: headers['x-github-enterprise-version'] } : {}),
      evidence: Object.freeze(githubEvidence), ...(originKey ? { originKey } : {})
    });
  }

  // 4) Atlassian Jira / Confluence
  const atlassianEvidence: string[] = [];
  for (const h of ['x-confluence-request-time', 'x-confluence-cluster-node', 'x-atlassian-token', 'x-seraph-loginreason', 'x-ausername', 'x-arequestid']) {
    if (headers[h]) atlassianEvidence.push(`header:${h}`);
  }
  if (atlassianEvidence.length > 0) {
    const isConfluence = Boolean(headers['x-confluence-request-time'] || headers['x-confluence-cluster-node']) ||
      /\bconfluence\b|com\.atlassian\.confluence/i.test(bodyLower) ||
      /(?:^|\/)(?:confluence|wiki)(?:\/|$)/i.test(urlPathLower);
    return Object.freeze({
      platform: isConfluence ? 'confluence' : 'jira', knownOss: true, skipStageACredential: true,
      confidence: 'high', authScheme: hasBasicAuth ? 'basic' : 'bearer',
      evidence: Object.freeze(atlassianEvidence), ...(originKey ? { originKey } : {})
    });
  }

  // 5) iCalendar (RFC 5545)
  const icalEvidence: string[] = [];
  if ((headers['content-type'] ?? '').toLowerCase().includes('text/calendar')) icalEvidence.push('header:content-type=text/calendar');
  if (body.includes('BEGIN:VCALENDAR')) icalEvidence.push('body:BEGIN:VCALENDAR');
  if (icalEvidence.length > 0) {
    return Object.freeze({
      platform: 'ical', knownOss: true, skipStageACredential: true, confidence: 'high',
      authScheme: input.status === 401 ? (hasBasicAuth ? 'basic' : 'bearer') : 'none',
      evidence: Object.freeze(icalEvidence), ...(originKey ? { originKey } : {})
    });
  }

  // 6) Mattermost
  if (headers['x-version-id'] && (/\bmattermost\b/i.test(bodyLower) || /\bmattermost\b/i.test(urlPathLower) || headers['x-cluster-id'])) {
    return Object.freeze({
      platform: 'mattermost', knownOss: true, skipStageACredential: true, confidence: 'high',
      authScheme: 'bearer', version: headers['x-version-id'],
      evidence: Object.freeze(['header:x-version-id', 'hint:mattermost']), ...(originKey ? { originKey } : {})
    });
  }

  // 7) Fallback: unknown custom web portal (NEVER guesses GitLab!)
  const loginHints = detectLoginFormHints(body, headers);
  const loginFormDetected = loginHints.length > 0;
  const authScheme: FingerprintAuthScheme = hasBasicAuth ? 'basic'
    : /\bbearer\b/i.test(wwwAuth) ? 'bearer'
    : loginFormDetected ? 'browser-session'
    : input.status === 401 || input.status === 403 ? 'custom-header' : 'none';
  const evidence: string[] = [];
  if (typeof input.status === 'number') evidence.push(`status:${input.status}`);
  if (wwwAuth) evidence.push(`www-authenticate:${wwwAuth.split(/\s+/)[0]}`);
  if (loginFormDetected) evidence.push(...loginHints.map(h => `login:${h}`));
  return Object.freeze({
    platform: 'custom-portal', knownOss: false, skipStageACredential: false,
    confidence: loginFormDetected ? 'medium' : 'low', authScheme,
    evidence: Object.freeze(evidence), loginFormDetected,
    ...(loginFormDetected ? { loginFormHints: loginHints } : {}), ...(originKey ? { originKey } : {})
  });
}

function collectErrorSignals(err: unknown) {
  const codes: string[] = [], names: string[] = [], texts: string[] = [];
  const visited = new Set<unknown>();
  const walk = (node: unknown, depth: number): void => {
    if (node === null || node === undefined || depth > 5 || visited.has(node)) return;
    if (typeof node === 'string') { if (node.trim()) texts.push(node.trim()); return; }
    if (typeof node !== 'object') { texts.push(String(node)); return; }
    visited.add(node);
    const rec = node as Record<string, unknown>;
    if (typeof rec.code === 'string' && rec.code.trim()) { const c = rec.code.trim().toUpperCase(); if (!codes.includes(c)) codes.push(c); texts.push(c); }
    if (typeof rec.name === 'string' && rec.name.trim()) { const n = rec.name.trim(); if (!names.includes(n)) names.push(n); texts.push(n); }
    if (typeof rec.message === 'string' && rec.message.trim()) texts.push(rec.message.trim());
    if ('cause' in rec && rec.cause !== undefined) walk(rec.cause, depth + 1);
    if (Array.isArray(rec.errors)) for (const child of rec.errors) walk(child, depth + 1);
  };
  walk(err, 0);
  return Object.freeze({ codes: Object.freeze(codes), names: Object.freeze(names), combinedText: texts.join(' ') });
}

/** Classifies enterprise network errors with actionable Chinese user guidance (T1-03). */
export function classifyNetworkDiagnostics(err: unknown, rawUrl?: string): NetworkDiagnosticsResult {
  const { codes, names, combinedText } = collectErrorSignals(err);
  const cleanUrl = normalizeSourceOriginKey(rawUrl);
  let host: string | undefined;
  if (rawUrl) {
    try { host = new URL(/^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`).host.toLowerCase(); } catch { host = undefined; }
  }
  const targetLabel = host ?? cleanUrl ?? '目标服务';
  const base = { ...(cleanUrl ? { url: cleanUrl } : {}), ...(host ? { host } : {}) };

  const caCode = codes.find(c => SELF_SIGNED_CA_CODES.has(c) || c.startsWith('CERT_'));
  if (caCode || /\b(?:SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_VERIFY_LEAF_SIGNATURE|DEPTH_ZERO_SELF_SIGNED_CERT|CERT_[A-Z0-9_]+|UNABLE_TO_GET_ISSUER_CERT(?:_LOCALLY)?|ERR_TLS_CERT_ALTNAME_INVALID)\b|self[-_ ]signed(?:\s+cert(?:ificate)?)?|unable to verify(?: the first| leaf)?(?: cert(?:ificate)?| signature)?|certificate has expired|cert(?:ificate)?\s+verify\s+failed/i.test(combinedText)) {
    return Object.freeze({
      kind: 'self-signed-ca', ...(caCode ? { code: caCode } : {}), ...base, retryable: false,
      summary: `企业 HTTPS 自签证书校验失败（${targetLabel}）`,
      guidance: '请将企业根证书（CA .pem/.crt）配置到环境变量 NODE_EXTRA_CA_CERTS，或导入本机系统受信任根证书存储后重试（切勿全局关闭 TLS 校验）。'
    });
  }
  const proxyCode = codes.find(c => PROXY_CODES.has(c));
  if (proxyCode || /\b(?:407|proxy authentication required|tunneling socket could not be established|proxy connect|err_proxy|eproxy)\b/i.test(combinedText)) {
    return Object.freeze({
      kind: 'corporate-proxy', ...(proxyCode ? { code: proxyCode } : {}), ...base, retryable: true,
      summary: `企业代理拦截或认证失败（${targetLabel}）`,
      guidance: '请检查本机企业代理配置（HTTP_PROXY / HTTPS_PROXY），如访问内网域名请将其加入 NO_PROXY 白名单后重试。'
    });
  }
  const dnsCode = codes.find(c => DNS_CODES.has(c));
  if (dnsCode || /\b(?:ENOTFOUND|EAI_AGAIN|EAI_FAIL|getaddrinfo)\b/i.test(combinedText)) {
    return Object.freeze({
      kind: 'dns', ...(dnsCode ? { code: dnsCode } : {}), ...base, retryable: true,
      summary: `域名解析失败（${targetLabel}）`,
      guidance: '请确认已连接公司内网或 VPN，并检查内网 DNS 解析及平台域名拼写是否正确。'
    });
  }
  const timeoutCode = codes.find(c => TIMEOUT_CODES.has(c));
  if (timeoutCode || names.includes('TimeoutError') || names.includes('AbortError') ||
      /\b(?:ETIMEDOUT|ESOCKETTIMEDOUT|UND_ERR_CONNECT_TIMEOUT|TimeoutError|AbortError)\b|timed?\s*out/i.test(combinedText)) {
    return Object.freeze({
      kind: 'timeout', ...(timeoutCode ? { code: timeoutCode } : {}), ...base, retryable: true,
      summary: `连接超时（${targetLabel}）`,
      guidance: '请检查企业 VPN、内网防火墙策略或代理设置，确认服务响应正常后重试。'
    });
  }
  const refusedCode = codes.find(c => REFUSED_CODES.has(c));
  if (refusedCode || /\b(?:ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ECONNRESET)\b/i.test(combinedText)) {
    return Object.freeze({
      kind: 'connection-refused', ...(refusedCode ? { code: refusedCode } : {}), ...base, retryable: true,
      summary: `服务拒绝连接或网络不可达（${targetLabel}）`,
      guidance: '请确认目标平台地址与端口已启动、本机处于对应内网/VPN 环境且未被防火墙拦截。'
    });
  }
  return Object.freeze({
    kind: 'unknown', ...(codes[0] ? { code: codes[0] } : {}), ...base, retryable: true,
    summary: `网络请求失败（${targetLabel}）`,
    guidance: '请检查平台地址、网络连接与本机代理配置后重试。'
  });
}
