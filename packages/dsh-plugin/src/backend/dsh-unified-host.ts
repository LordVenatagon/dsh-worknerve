import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { openWorkNerveKernelV2 } from '@worknerve/core/structure';
import { createAntiHerdSyncCoordinator } from './v2/anti-herd-sync.ts';
import { createEnterpriseGitOpsManager } from './v2/enterprise-config-gitops.ts';
import { dryRunPortalMapping, type DeclarativePortalConfig } from './v2/portal-collector.ts';
import { checkOssReachability, collectL0LocalFacts, probeLocalCliTools } from './v2/tier-collectors.ts';
import {
  createUnifiedAuthEngine,
  type HeadlessLoginRequest,
  type HeadlessLoginResult,
  type StoredCookieRecord,
  type StoredStaticCredentialRecord
} from './v2/unified-auth-engine.ts';
import { createWorkNerveV2HostRuntime } from './v2/v2-host-bootstrap.ts';
import { attachPainReflexHooks, createPainReflexController } from './v2/v2-pain-reflex.ts';
import {
  attachDeterministicSystemPromptContext,
  createSessionProprioceptionManager,
  renderContextSectionMarkdown
} from './v2/v2-session-proprioception.ts';

// Lean Everyday WorkNerve v2 DSH Host Entry for `dist/dsh/host.js` (ADR-0008 v2 Atomic Cutover).
// Zero legacy R-101 runtime, zero `ask-map-analyzer`, zero `copilot-session-bridge`,
// zero `effect`, and zero Workshop authoring bloat.

export const name = 'worknerve-workbench';
export const inject = ['connection', 'connection.authentication', 'webServer'];

export type UnifiedWorkbenchConfig = Readonly<{
  mode?: 'standard' | 'enterprise-nextgen' | 'v2';
  role?: 'workbench' | 'unified';
  llmMode?: 'live' | 'offline';
  subject?: string;
  businessDbPath?: string;
  dataDir?: string;
  repoPaths?: readonly string[];
  trace?: boolean;
}>;

function resolveWorkNerveDataDir(config?: UnifiedWorkbenchConfig): string {
  const configured = config?.dataDir || process.env.WORKNERVE_DATA_DIR;
  if (typeof configured === 'string' && configured.trim().length > 0) {
    return resolve(configured.trim());
  }
  const home = process.env.DSH_HOME || process.env.USERPROFILE || process.env.TEMP || process.cwd();
  return join(home.replace(/[\\/]+$/, ''), 'worknerve-v2');
}

function safeGetService(ctx: any, serviceName: string): any {
  if (!ctx) return undefined;
  if (typeof ctx.get === 'function') {
    try { return ctx.get(serviceName); } catch { return undefined; }
  }
  try { return ctx[serviceName]; } catch { return undefined; }
}

function createFailClosedAdmitter(ctx: any) {
  return (req: any): { ok: true } | { ok: false; status: number } => {
    try {
      const conn = safeGetService(ctx, 'connection');
      if (conn && typeof conn.admit === 'function') {
        const decision = conn.admit(req);
        if (decision && typeof decision === 'object') {
          if (
            'peer' in decision &&
            decision.peer &&
            !decision.peer.signal?.aborted &&
            decision.peer.principal?.kind === 'owner'
          ) {
            return { ok: true };
          }
          if ('ok' in decision && decision.ok === true) {
            return { ok: true };
          }
        }
        return { ok: false, status: typeof decision?.rejection === 'number' ? decision.rejection : 403 };
      }
    } catch {
      return { ok: false, status: 401 };
    }
    const remote = String(req?.socket?.remoteAddress ?? '');
    const isLoopback = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
    if (!isLoopback) return { ok: false, status: 403 };
    const origin = String(req?.headers?.origin ?? '');
    if (origin && !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(origin)) {
      return { ok: false, status: 403 };
    }
    return { ok: true };
  };
}

function collectInitialWorkspaceRepos(ctx: any, config?: UnifiedWorkbenchConfig): string[] {
  const dirs = new Set<string>();
  for (const p of config?.repoPaths ?? []) {
    if (typeof p === 'string' && p.trim() && existsSync(p.trim())) dirs.add(resolve(p.trim()));
  }
  try {
    const registry = typeof ctx?.get === 'function' ? ctx.get('workspaceRegistry') : undefined;
    const list = typeof registry?.list === 'function' ? registry.list() : [];
    if (Array.isArray(list)) {
      for (const item of list) {
        const candidate = typeof item === 'string' ? item : item?.path ?? item?.cwd ?? item?.rootPath;
        if (typeof candidate === 'string' && candidate.trim() && existsSync(candidate.trim())) {
          dirs.add(resolve(candidate.trim()));
        }
      }
    }
  } catch { /* optional */ }
  return [...dirs];
}

type PersistedAuthState = {
  version: 1;
  staticCreds?: Record<string, StoredStaticCredentialRecord>;
  hostCookies?: Record<string, StoredCookieRecord>;
};

function loadPersistedAuthState(
  authStatePath: string,
  staticCreds: Map<string, StoredStaticCredentialRecord>,
  hostCookies: Map<string, StoredCookieRecord>
): void {
  if (!existsSync(authStatePath)) return;
  try {
    const parsed = JSON.parse(readFileSync(authStatePath, 'utf8')) as PersistedAuthState;
    if (parsed?.staticCreds && typeof parsed.staticCreds === 'object') {
      for (const [k, v] of Object.entries(parsed.staticCreds)) {
        if (k && v && typeof v === 'object' && typeof v.originHost === 'string') staticCreds.set(k, v);
      }
    }
    if (parsed?.hostCookies && typeof parsed.hostCookies === 'object') {
      for (const [k, v] of Object.entries(parsed.hostCookies)) {
        if (k && v && typeof v === 'object' && typeof v.cookieHeader === 'string') hostCookies.set(k, v);
      }
    }
  } catch { /* ignore corrupted auth-state file; start clean */ }
}

function savePersistedAuthState(
  authStatePath: string,
  staticCreds: Map<string, StoredStaticCredentialRecord>,
  hostCookies: Map<string, StoredCookieRecord>
): void {
  try {
    const payload: PersistedAuthState = {
      version: 1,
      staticCreds: Object.fromEntries(staticCreds.entries()),
      hostCookies: Object.fromEntries(hostCookies.entries())
    };
    writeFileSync(authStatePath, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
    try { chmodSync(authStatePath, 0o600); } catch { /* best-effort on Windows */ }
  } catch { /* non-fatal if filesystem is read-only */ }
}

function extractCookieHeaderFromResponse(res: Response): { cookieHeader: string; expiresAt?: string } {
  const rawList: string[] = typeof (res.headers as any).getSetCookie === 'function'
    ? (res.headers as any).getSetCookie()
    : (res.headers.get('set-cookie') ? [res.headers.get('set-cookie')!] : []);
  const pairs = new Map<string, string>();
  let expiresAt: string | undefined;
  for (const raw of rawList) {
    if (typeof raw !== 'string') continue;
    const segments = raw.split(';').map((s) => s.trim()).filter(Boolean);
    if (segments.length === 0) continue;
    const eq = segments[0].indexOf('=');
    if (eq > 0) {
      const name = segments[0].slice(0, eq).trim();
      const val = segments[0].slice(eq + 1).trim();
      if (name && val) pairs.set(name, val);
    }
    if (!expiresAt) {
      for (const attr of segments.slice(1)) {
        if (/^expires=/i.test(attr)) {
          const parsedMs = Date.parse(attr.slice('expires='.length).trim());
          if (Number.isFinite(parsedMs)) expiresAt = new Date(parsedMs).toISOString();
        }
      }
    }
  }
  return {
    cookieHeader: [...pairs.entries()].map(([k, v]) => `${k}=${v}`).join('; '),
    ...(expiresAt ? { expiresAt } : {})
  };
}

async function executeHttpPortalLogin(request: HeadlessLoginRequest): Promise<HeadlessLoginResult> {
  let targetUrl: URL;
  try {
    targetUrl = new URL(request.portalUrl);
    if (targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:') {
      return { ok: false, requiresVisibleBrowser: true, finalUrl: request.portalUrl, reason: 'Unsupported portal URL protocol' };
    }
  } catch {
    return { ok: false, requiresVisibleBrowser: true, finalUrl: request.portalUrl, reason: 'Invalid portal login URL' };
  }

  const payload: Record<string, string> = { ...(request.fields ?? {}) };
  if (request.secretValue && !payload.password) payload.password = request.secretValue;
  if (request.otpCode && !payload.otp && !payload.otpCode) payload.otpCode = request.otpCode;
  if (Object.keys(payload).length === 0) {
    return {
      ok: false,
      requiresVisibleBrowser: true,
      finalUrl: targetUrl.toString(),
      reason: `Auth mode "${request.authMode}" requires interactive browser login`
    };
  }

  const attempts: ReadonlyArray<{ contentType: string; body: string }> = [
    { contentType: 'application/json', body: JSON.stringify(payload) },
    { contentType: 'application/x-www-form-urlencoded', body: new URLSearchParams(payload).toString() }
  ];

  let lastStatus = 0;
  let lastFinalUrl = targetUrl.toString();
  for (const attempt of attempts) {
    try {
      const res = await fetch(targetUrl.toString(), {
        method: 'POST',
        headers: {
          'content-type': attempt.contentType,
          accept: 'application/json, text/html, */*'
        },
        body: attempt.body,
        redirect: 'manual',
        signal: AbortSignal.timeout(10_000)
      });
      lastStatus = res.status;
      const loc = res.headers.get('location');
      lastFinalUrl = loc ? (() => { try { return new URL(loc, targetUrl).toString(); } catch { return targetUrl.toString(); } })() : targetUrl.toString();
      const { cookieHeader, expiresAt } = extractCookieHeaderFromResponse(res);
      if (res.status >= 200 && res.status < 400 && cookieHeader) {
        return Object.freeze({
          ok: true,
          cookieHeader,
          finalUrl: lastFinalUrl,
          ...(expiresAt ? { expiresAt } : {})
        });
      }
      if (res.status === 401 || res.status === 403) break;
    } catch (err) {
      return Object.freeze({
        ok: false,
        requiresVisibleBrowser: true,
        finalUrl: lastFinalUrl,
        reason: `Portal HTTP login request failed: ${err instanceof Error ? err.message : String(err)}`
      });
    }
  }

  return Object.freeze({
    ok: false,
    requiresVisibleBrowser: true,
    finalUrl: lastFinalUrl,
    reason: `Portal login returned HTTP ${lastStatus || 'error'} without a usable session cookie; complete login in a visible browser.`
  });
}

export async function apply(ctx: any, config?: UnifiedWorkbenchConfig) {
  const dataDir = resolveWorkNerveDataDir(config);
  mkdirSync(dataDir, { recursive: true });
  const dbPath = config?.businessDbPath || process.env.WORKNERVE_V2_DB || join(dataDir, 'kernel-v2.sqlite');

  const kernel = openWorkNerveKernelV2({ dbPath });
  const authStatePath = join(dataDir, 'auth-state.json');
  const staticCreds = new Map<string, StoredStaticCredentialRecord>();
  const hostCookies = new Map<string, StoredCookieRecord>();
  loadPersistedAuthState(authStatePath, staticCreds, hostCookies);

  const authEngine = createUnifiedAuthEngine({
    storeCredential: (rec) => {
      staticCreds.set(rec.originHost, rec);
      savePersistedAuthState(authStatePath, staticCreds, hostCookies);
    },
    storeCookie: (rec) => {
      hostCookies.set(rec.host, rec);
      savePersistedAuthState(authStatePath, staticCreds, hostCookies);
    },
    getCookie: (host) => hostCookies.get(host),
    executeHeadlessLogin: executeHttpPortalLogin,
    recordDiagnostic: (ev) => {
      kernel.recordDiagnostic({
        category: 'auth',
        level: ev.level,
        summary: ev.summary,
        detail: ev.detail
      });
    }
  });

  const syncCoordinator = createAntiHerdSyncCoordinator({ maxConcurrentPerHost: 2 });
  const gitops = createEnterpriseGitOpsManager({
    stateDir: join(dataDir, 'gitops'),
    syncCoordinator
  });

  const proprioception = createSessionProprioceptionManager({
    getSnapshot: () => kernel.getSnapshot()
  });

  const painReflex = createPainReflexController({
    getBinding: (sessionId) => proprioception.getBinding(sessionId),
    getSnapshot: () => kernel.getSnapshot()
  });

  const hostRuntime = createWorkNerveV2HostRuntime({
    kernel,
    proprioception,
    painReflex,
    renderContextMarkdown: renderContextSectionMarkdown,
    syncCoordinator,
    admit: createFailClosedAdmitter(ctx),
    layer2: {
      submitLogin: (input) => authEngine.submitLogin(input as any),
      gitops,
      probeLocalCliTools,
      checkOssReachability: async (url, platformHint) => {
        const rep = await checkOssReachability(url, platformHint);
        return {
          ok: rep.reachable,
          reachable: rep.reachable,
          url: rep.normalizedUrl,
          ...(rep.httpStatus !== null ? { httpStatus: rep.httpStatus } : {}),
          latencyMs: rep.latencyMs,
          preservesSubpath: rep.preservedSubpath.length > 0,
          ...(rep.tlsError ? { tlsError: rep.diagnostic } : {}),
          reason: rep.diagnostic
        };
      },
      dryRunPortalMapping: (cfg, sampleJson) =>
        dryRunPortalMapping(cfg as unknown as DeclarativePortalConfig, sampleJson)
    },
    syncSource: async (sourceId) => {
      const repos = collectInitialWorkspaceRepos(ctx, config);
      if (sourceId === 'l0-local-git' || repos.length > 0) {
        const l0 = await collectL0LocalFacts({ repoPaths: repos });
        if (l0.facts.length > 0) kernel.appendFacts(l0.facts);
        const cli = await probeLocalCliTools();
        return { ok: true, sourceId, ingestedFacts: l0.facts.length, repoCount: l0.repos.length, cli };
      }
      return { ok: true, sourceId, watermarks: kernel.getSnapshot().sources };
    }
  });

  const detachSystemPrompt = attachDeterministicSystemPromptContext(
    ctx,
    proprioception,
    () => kernel.getSnapshot()
  );
  const detachPainReflex = attachPainReflexHooks(ctx, painReflex);
  let detachTools: { dispose?: () => void } | undefined;
  let detachToolsInject: (() => void) | undefined;
  if (typeof ctx?.inject === 'function') {
    const scope = ctx.inject(['tools'], (tCtx: any) => {
      detachTools = hostRuntime.registerTools(tCtx);
    });
    if (typeof scope === 'function') detachToolsInject = scope;
    else if (scope && typeof scope.dispose === 'function') detachToolsInject = () => scope.dispose();
  } else {
    let hasTools = false;
    try {
      hasTools = Boolean(ctx?.get?.('tools') || ctx?.tools);
    } catch {
      hasTools = false;
    }
    if (hasTools) {
      detachTools = hostRuntime.registerTools(ctx);
    }
  }

  let detachRoute: (() => void) | undefined;
  const webServer = safeGetService(ctx, 'webServer');
  if (webServer) {
    if (typeof webServer.register === 'function') {
      const handle = webServer.register({
        kind: 'prefix',
        path: hostRuntime.basePath,
        auth: 'required',
        handler: async (req: any, res: any) => {
          try {
            const handled = await hostRuntime.handleRequest(req, res);
            if (!handled && !res.writableEnded && !res.destroyed) {
              res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
              res.end(JSON.stringify({ ok: false, code: 'not-found' }));
            }
          } catch (err) {
            if (!res.writableEnded && !res.destroyed) {
              res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
              res.end(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Internal error' }));
            }
          }
        }
      });
      if (typeof handle === 'function') detachRoute = handle;
      else if (handle && typeof handle.dispose === 'function') detachRoute = () => handle.dispose();
    } else if (typeof webServer.use === 'function') {
      const middleware = (req: any, res: any, next?: () => void) => {
        void hostRuntime.handleRequest(req, res).then((handled) => {
          if (!handled && typeof next === 'function') next();
        }).catch((err) => {
          if (!res.writableEnded && !res.destroyed) {
            res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Internal error' }));
          }
        });
      };
      const handle = webServer.use(middleware);
      if (typeof handle === 'function') detachRoute = handle;
      else if (handle && typeof handle.dispose === 'function') detachRoute = () => handle.dispose();
    }
  }

  // Non-blocking Day 1 zero-config L0 local Git + CN statutory calendar cold-start!
  const initialRepos = collectInitialWorkspaceRepos(ctx, config);
  void collectL0LocalFacts({ repoPaths: initialRepos, includeCalendarDays: true })
    .then((l0) => {
      if (l0.facts.length > 0) kernel.appendFacts(l0.facts);
    })
    .catch(() => { /* best-effort cold start */ });

  const disposeAll = () => {
    try { detachRoute?.(); } catch { /* ignore */ }
    try { detachTools?.dispose?.(); } catch { /* ignore */ }
    try { detachToolsInject?.(); } catch { /* ignore */ }
    try { detachPainReflex?.dispose?.(); } catch { /* ignore */ }
    try { detachSystemPrompt?.(); } catch { /* ignore */ }
    try { void syncCoordinator.dispose(); } catch { /* ignore */ }
    try { kernel.close(); } catch { /* ignore */ }
  };

  if (typeof ctx?.effect === 'function') {
    ctx.effect(() => disposeAll);
  }

  return Object.freeze({
    kernel,
    authEngine,
    syncCoordinator,
    gitops,
    proprioception,
    painReflex,
    hostRuntime,
    dispose: disposeAll
  });
}
