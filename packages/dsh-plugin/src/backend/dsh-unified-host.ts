import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import type { KernelFactInput, PersonIdentityBinding, SessionBindingV2 } from '@worknerve/contracts/kernel';
import { openWorkNerveKernelV2 } from '@worknerve/core/structure';
import { createDefaultAdapterRegistry, probeInstalledDevClis } from './v2/adapter-registry.ts';
import { createAntiHerdSyncCoordinator } from './v2/anti-herd-sync.ts';
import {
  createEnterpriseGitOpsManager,
  ENTERPRISE_CONFIG_CANDIDATE_FILENAMES,
  sanitizeRemoteUrl,
  type PersonalProfileV2
} from './v2/enterprise-config-gitops.ts';
import { createPersonalSourceStore } from './v2/personal-source-store.ts';
import { dryRunPortalMapping, type DeclarativePortalConfig } from './v2/portal-collector.ts';
import { checkOssReachability, probeLocalCliTools, type ScannedLocalRepoSummary } from './v2/tier-collectors.ts';
import {
  createUnifiedAuthEngine, normalizeHostKey, type HeadlessLoginRequest, type HeadlessLoginResult,
  type StoredCookieRecord, type StoredStaticCredentialRecord
} from './v2/unified-auth-engine.ts';
import { sanitizeDiagnosticText } from './v2/v2-agent-tools.ts';
import { createWorkNerveV2HostRuntime } from './v2/v2-host-bootstrap.ts';
import type {
  ColdStartDiscoveredTool, ColdStartDiscoveryReport, ConnectedSourceInventoryItem
} from './v2/v2-layer2-routes.ts';
import {
  collectSyncTargets, getSafeNextAuthorSeq, runEnterpriseSourceSync, runL0SyncSafe, runLocalIcsSyncSafe, scheduleActiveGitOpsSources
} from './v2/v2-host-sync-runner.ts';
import { attachPainReflexHooks, createPainReflexController } from './v2/v2-pain-reflex.ts';
import {
  attachDeterministicSystemPromptContext, createSessionProprioceptionManager, renderContextSectionMarkdown
} from './v2/v2-session-proprioception.ts';

// Lean Everyday WorkNerve v2 DSH Host Entry for `dist/dsh/host.js` (ADR-0008 v2 Atomic Cutover).
// Zero legacy R-101 runtime, zero `ask-map-analyzer`, zero `copilot-session-bridge`,
// zero `effect`, and zero Workshop authoring bloat.

export const name = 'worknerve-workbench';
export const inject = ['connection', 'connection.authentication', 'webServer'];

export type UnifiedWorkbenchConfig = Readonly<{
  mode?: 'standard' | 'enterprise-nextgen' | 'v2'; role?: 'workbench' | 'unified';
  llmMode?: 'live' | 'offline'; subject?: string; businessDbPath?: string;
  dataDir?: string; repoPaths?: readonly string[]; trace?: boolean;
}>;

type PersistedAuthState = {
  version: 1;
  staticCreds?: Record<string, StoredStaticCredentialRecord>;
  hostCookies?: Record<string, StoredCookieRecord>;
};

const REJECTED_LOGIN_REDIRECT_RE = /login|signin|error|auth|fail/i;

function safeGetService(ctx: any, serviceName: string): any {
  if (!ctx) return undefined;
  if (typeof ctx.get === 'function') { try { return ctx.get(serviceName); } catch { return undefined; } }
  try { return ctx[serviceName]; } catch { return undefined; }
}

function resolveWorkNerveDataDir(ctx: any, config?: UnifiedWorkbenchConfig): string {
  const configured = config?.dataDir || process.env.WORKNERVE_DATA_DIR;
  if (typeof configured === 'string' && configured.trim().length > 0) return resolve(configured.trim());
  const dshHomeFromCtx = safeGetService(ctx, 'dshHomePath');
  if (typeof dshHomeFromCtx === 'string' && dshHomeFromCtx.trim().length > 0) {
    return join(resolve(dshHomeFromCtx.trim()), 'worknerve-v2');
  }
  const dshHome = process.env.DSH_HOME?.trim() || join(homedir(), '.dsh');
  return join(resolve(dshHome), 'worknerve-v2');
}

function createFailClosedAdmitter(ctx: any) {
  return (req: any): { ok: true } | { ok: false; status: number } => {
    try {
      const conn = safeGetService(ctx, 'connection');
      if (conn && typeof conn.admit === 'function') {
        const decision = conn.admit(req);
        if (decision && typeof decision === 'object') {
          if ('peer' in decision && decision.peer && !decision.peer.signal?.aborted && decision.peer.principal?.kind === 'owner') return { ok: true };
          if ('ok' in decision && decision.ok === true) return { ok: true };
        }
        return { ok: false, status: typeof decision?.rejection === 'number' ? decision.rejection : 403 };
      }
    } catch { return { ok: false, status: 401 }; }
    const remote = String(req?.socket?.remoteAddress ?? '');
    if (remote !== '127.0.0.1' && remote !== '::1' && remote !== '::ffff:127.0.0.1') return { ok: false, status: 403 };
    const origin = String(req?.headers?.origin ?? '');
    if (origin && !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(origin)) return { ok: false, status: 403 };
    return { ok: true };
  };
}

function collectInitialWorkspaceRepos(ctx: any, config?: UnifiedWorkbenchConfig): string[] {
  const dirs = new Set<string>();
  const addDir = (candidate: unknown) => {
    if (typeof candidate === 'string' && candidate.trim() && existsSync(candidate.trim())) dirs.add(resolve(candidate.trim()));
  };
  for (const p of config?.repoPaths ?? []) addDir(p);
  try {
    const registry = safeGetService(ctx, 'workspaceRegistry');
    const list = typeof registry?.list === 'function' ? registry.list() : [];
    if (Array.isArray(list)) {
      for (const item of list) {
        if (item && typeof item === 'object' && typeof item.defaultEnvironmentId === 'string') {
          try { addDir(registry?.environments?.mainDirectory?.(item.defaultEnvironmentId)); } catch { /* ignore */ }
        }
        addDir(typeof item === 'string' ? item : item?.path ?? item?.cwd ?? item?.rootPath);
      }
    }
  } catch { /* optional */ }
  return [...dirs];
}

function loadPersistedAuthState(authPath: string, staticCreds: Map<string, StoredStaticCredentialRecord>, hostCookies: Map<string, StoredCookieRecord>): void {
  if (!existsSync(authPath)) return;
  try {
    const parsed = JSON.parse(readFileSync(authPath, 'utf8')) as PersistedAuthState;
    for (const [k, v] of Object.entries(parsed?.staticCreds ?? {})) if (k && v && typeof v.originHost === 'string') staticCreds.set(k, v);
    for (const [k, v] of Object.entries(parsed?.hostCookies ?? {})) if (k && v && typeof v.cookieHeader === 'string') hostCookies.set(k, v);
  } catch { /* ignore corrupted auth-state file */ }
}

function savePersistedAuthState(authPath: string, staticCreds: Map<string, StoredStaticCredentialRecord>, hostCookies: Map<string, StoredCookieRecord>): void {
  try {
    const payload: PersistedAuthState = { version: 1, staticCreds: Object.fromEntries(staticCreds), hostCookies: Object.fromEntries(hostCookies) };
    writeFileSync(authPath, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
    try { chmodSync(authPath, 0o600); } catch { /* best-effort on Windows */ }
  } catch { /* non-fatal */ }
}

function loadSessionBindings(filePath: string): SessionBindingV2[] {
  if (!existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as any;
    const list = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.bindings) ? parsed.bindings : []);
    return list.filter((b: any): b is SessionBindingV2 =>
      Boolean(b && typeof b === 'object' && typeof b.sessionId === 'string' && typeof b.entityId === 'string' && typeof b.spaceId === 'string')
    );
  } catch { return []; }
}

function saveSessionBindings(filePath: string, bindings: readonly SessionBindingV2[]): void {
  try { writeFileSync(filePath, JSON.stringify({ version: 1, bindings }, null, 2), 'utf8'); } catch { /* non-fatal */ }
}

function extractCookieHeaderFromResponse(res: Response): { cookieHeader: string; expiresAt?: string } {
  const rawList: string[] = typeof (res.headers as any).getSetCookie === 'function'
    ? (res.headers as any).getSetCookie()
    : (res.headers.get('set-cookie') ? [res.headers.get('set-cookie')!] : []);
  const pairs = new Map<string, string>(), now = Date.now();
  let expiresAt: string | undefined;
  for (const raw of rawList) {
    if (typeof raw !== 'string') continue;
    const segments = raw.split(';').map((s) => s.trim()).filter(Boolean);
    const eq = segments[0]?.indexOf('=') ?? -1;
    if (eq <= 0) continue;
    const cookieName = segments[0].slice(0, eq).trim(), val = segments[0].slice(eq + 1).trim();
    if (!cookieName || !val || val === '""' || val.toLowerCase() === 'deleted') continue;
    let expired = false, parsedExpiryIso: string | undefined;
    for (const attr of segments.slice(1)) {
      if (/^expires=/i.test(attr)) {
        const parsedMs = Date.parse(attr.slice(8).trim());
        if (Number.isFinite(parsedMs)) { if (parsedMs <= now) expired = true; else parsedExpiryIso = new Date(parsedMs).toISOString(); }
      } else if (/^max-age=/i.test(attr)) {
        const maxAgeSec = Number(attr.slice(8).trim());
        if (Number.isFinite(maxAgeSec) && maxAgeSec <= 0) expired = true;
      }
    }
    if (expired) continue;
    pairs.set(cookieName, val);
    if (!expiresAt && parsedExpiryIso) expiresAt = parsedExpiryIso;
  }
  return { cookieHeader: [...pairs.entries()].map(([k, v]) => `${k}=${v}`).join('; '), ...(expiresAt ? { expiresAt } : {}) };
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
    return { ok: false, requiresVisibleBrowser: true, finalUrl: targetUrl.toString(), reason: `Auth mode "${request.authMode}" requires interactive browser login` };
  }
  const attempts = [
    { contentType: 'application/json', body: JSON.stringify(payload) },
    { contentType: 'application/x-www-form-urlencoded', body: new URLSearchParams(payload).toString() }
  ];
  let lastStatus = 0, lastFinalUrl = targetUrl.toString(), lastReason: string | undefined;
  for (const attempt of attempts) {
    try {
      const res = await fetch(targetUrl.toString(), {
        method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10_000),
        headers: { 'content-type': attempt.contentType, accept: 'application/json, text/html, */*' }, body: attempt.body
      });
      lastStatus = res.status;
      const loc = res.headers.get('location');
      lastFinalUrl = loc ? (() => { try { return new URL(loc, targetUrl).toString(); } catch { return targetUrl.toString(); } })() : targetUrl.toString();
      if (res.status >= 300 && res.status < 400 && loc && REJECTED_LOGIN_REDIRECT_RE.test(loc)) {
        lastReason = `Portal login redirected to auth/error location (${loc}); complete login in a visible browser.`;
        continue;
      }
      const { cookieHeader, expiresAt } = extractCookieHeaderFromResponse(res);
      if (res.status >= 200 && res.status < 400 && cookieHeader) {
        return Object.freeze({ ok: true, cookieHeader, finalUrl: lastFinalUrl, ...(expiresAt ? { expiresAt } : {}) });
      }
      if (res.status === 401 || res.status === 403) break;
    } catch (err) {
      return Object.freeze({ ok: false, requiresVisibleBrowser: true, finalUrl: lastFinalUrl, reason: `Portal HTTP login request failed: ${err instanceof Error ? err.message : String(err)}` });
    }
  }
  return Object.freeze({
    ok: false, requiresVisibleBrowser: true, finalUrl: lastFinalUrl,
    reason: lastReason ?? `Portal login returned HTTP ${lastStatus || 'error'} without a usable session cookie; complete login in a visible browser.`
  });
}

function attachSessionAutoLatchHook(
  ctx: any,
  proprioception: ReturnType<typeof createSessionProprioceptionManager>
): () => void {
  if (!ctx || typeof ctx.on !== 'function') return () => {};
  const tryLatch = (payload: any): void => {
    const rec = payload && typeof payload === 'object' ? payload : undefined;
    const sessionId = rec?.sessionId ?? rec?.session?.id ?? rec?.agent?.id ?? rec?.agent?.session?.id;
    if (typeof sessionId !== 'string' || !sessionId.trim()) return;
    const branch = typeof rec?.branch === 'string' ? rec.branch.trim() : '';
    if (!branch) return;
    const existing = proprioception.getBinding(sessionId);
    if (existing) {
      proprioception.observeBranchChange(sessionId, branch);
      return;
    }
    proprioception.latchSessionOnStart({
      sessionId,
      branch,
      repo: typeof rec?.repo === 'string' ? rec.repo : undefined
    });
  };
  try {
    const off = ctx.on('agent/pre-step', (...args: unknown[]) => {
      const lastArg = args.length >= 2 ? args[args.length - 1] : undefined;
      if (typeof lastArg === 'function') {
        return (async () => { try { tryLatch(args[0]); } catch { /* non-blocking */ } return await (lastArg as () => unknown)(); })();
      }
      try { tryLatch(args[0]); } catch { /* non-blocking */ }
    });
    if (typeof off === 'function') return off;
    if (off && typeof off.dispose === 'function') return () => off.dispose();
  } catch { /* optional */ }
  return () => {};
}

function toDisposer(handle: any): (() => void) | undefined {
  if (typeof handle === 'function') return handle;
  if (handle && typeof handle.dispose === 'function') return () => handle.dispose();
  return undefined;
}

const ROOT_TEAM_CONFIG_NAMES = new Set<string>(
  ENTERPRISE_CONFIG_CANDIDATE_FILENAMES.filter((f) => !f.includes('/'))
);

function extractRemoteHost(remoteUrl: string): string | undefined {
  const raw = remoteUrl.trim();
  if (!raw) return undefined;
  try { return new URL(raw).host || undefined; } catch { return /^[^@\s]+@([^:/\s]+):/.exec(raw)?.[1] || undefined; }
}

function scanWorkspaceShallowFiles(workspaceDirs: readonly string[]) {
  const configFiles = new Set<string>(), icsFiles = new Set<string>();
  const configFilePathMap = new Map<string, string>();
  const scanDir = (dirPath: string, prefix: string, wsName: string) => {
    try {
      for (const e of readdirSync(dirPath, { withFileTypes: true })) {
        if (!e.isFile()) continue;
        const rel = prefix ? `${prefix}/${e.name}` : e.name;
        const absPath = join(dirPath, e.name);
        if ((prefix === '' && ROOT_TEAM_CONFIG_NAMES.has(e.name)) || (prefix === '.worknerve' && e.name === 'config.json')) {
          const displayKey = configFiles.has(rel) ? `${wsName}/${rel}` : rel;
          if (!configFiles.has(displayKey)) {
            const idx = String(configFiles.size);
            configFiles.add(displayKey);
            configFilePathMap.set(displayKey, absPath);
            if (!configFilePathMap.has(rel)) configFilePathMap.set(rel, absPath);
            configFilePathMap.set(idx, absPath);
          }
        } else if (e.name.toLowerCase().endsWith('.ics') && icsFiles.size < 5) {
          icsFiles.add(rel);
        }
      }
    } catch { /* non-fatal read-only scan */ }
  };
  for (const dir of workspaceDirs) {
    const wsName = basename(dir.replace(/[\\/]+$/, '')) || 'workspace';
    scanDir(dir, '', wsName);
    const d = join(dir, '.worknerve');
    if (existsSync(d)) scanDir(d, '.worknerve', wsName);
  }
  return {
    discoveredConfigFiles: Object.freeze([...configFiles]),
    discoveredIcsFiles: Object.freeze([...icsFiles]),
    configFilePathMap
  };
}

async function extractMountedMcpServerNames(ctx: any): Promise<readonly string[]> {
  const names = new Set<string>();
  const addName = (raw: unknown) => {
    if (typeof raw === 'string') {
      const clean = raw.trim();
      if (clean && clean.length <= 120) names.add(clean);
      return;
    }
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const rec = raw as Record<string, unknown>;
      for (const k of ['name', 'id', 'serverName', 'serverId']) {
        if (typeof rec[k] === 'string' && (rec[k] as string).trim()) {
          names.add((rec[k] as string).trim().slice(0, 120));
          return;
        }
      }
    }
  };
  const inspectContainer = (container: unknown) => {
    if (!container) return;
    if (Array.isArray(container)) { for (const item of container) addName(item); return; }
    if (container instanceof Map) { for (const k of container.keys()) addName(k); return; }
    if (typeof container === 'object') {
      const rec = container as Record<string, unknown>;
      if (Array.isArray(rec.servers)) { for (const item of rec.servers) addName(item); return; }
      if (Array.isArray(rec.items)) { for (const item of rec.items) addName(item); return; }
      for (const k of Object.keys(rec)) addName(k);
    }
  };
  for (const svcName of ['mcpManager', 'mcp', 'mcpHub']) {
    const svc = safeGetService(ctx, svcName);
    if (!svc) continue;
    for (const method of ['listServers', 'getServers', 'list']) {
      if (typeof svc[method] === 'function') {
        try {
          const rawRes = svc[method]();
          const resolved = rawRes && typeof (rawRes as Promise<unknown>).then === 'function'
            ? await Promise.race([
                (rawRes as Promise<unknown>).catch(() => null),
                new Promise<null>((r) => { const t = setTimeout(() => r(null), 500); t.unref?.(); })
              ])
            : rawRes;
          inspectContainer(resolved);
        } catch { /* non-fatal */ }
      }
    }
    for (const prop of ['servers', 'clients', 'mountedServers']) {
      try { inspectContainer(svc[prop]); } catch { /* non-fatal */ }
    }
  }
  return Object.freeze([...names].sort().slice(0, 50));
}

function mapDiscoveredCliTools(probe: Awaited<ReturnType<typeof probeLocalCliTools>> | null): readonly ColdStartDiscoveredTool[] {
  if (!probe) return Object.freeze([]);
  return Object.freeze([
    Object.freeze({ tool: 'gh' as const, available: probe.gh.available, authenticated: probe.gh.authenticated, label: 'GitHub CLI' }),
    Object.freeze({ tool: 'glab' as const, available: probe.glab.available, authenticated: probe.glab.authenticated, label: 'GitLab CLI' }),
    Object.freeze({ tool: 'git' as const, available: probe.git.available, authenticated: probe.git.authenticated, label: '本地 Git' })
  ]);
}

export async function createWorkNerveV2PluginRuntime(ctx: any, config?: UnifiedWorkbenchConfig) {
  const dataDir = resolveWorkNerveDataDir(ctx, config);
  mkdirSync(dataDir, { recursive: true });
  const dbPath = config?.businessDbPath || process.env.WORKNERVE_V2_DB || join(dataDir, 'kernel-v2.sqlite');
  const kernel = openWorkNerveKernelV2({ dbPath });
  const authStatePath = join(dataDir, 'auth-state.json');
  const sessionBindingsPath = join(dataDir, 'session-bindings.json');
  const adapterRegistry = createDefaultAdapterRegistry();
  const personalStore = createPersonalSourceStore(join(dataDir, 'personal-sources.json'));
  const staticCreds = new Map<string, StoredStaticCredentialRecord>();
  const hostCookies = new Map<string, StoredCookieRecord>();
  loadPersistedAuthState(authStatePath, staticCreds, hostCookies);

  let lastL0Repos: readonly ScannedLocalRepoSummary[] = [];
  let discoveredConfigFilePaths = new Map<string, string>();
  let disposeGitOpsSchedules: (() => void) | undefined;
  let disposed = false, discoveryStatus: 'scanning' | 'ready' = 'scanning', discoveryGen = 0, activeDiscoveryScans = 0;
  let lastDiscoveryReport: ColdStartDiscoveryReport = Object.freeze({
    ok: true, status: 'scanning', scannedAtMs: Date.now(), calendarReady: false, calendarDayCount: 0,
    workspaceDirs: Object.freeze([]), discoveredRepos: Object.freeze([]), discoveredConfigFiles: Object.freeze([]),
    discoveredIcsFiles: Object.freeze([]), signedInTools: Object.freeze([]),
    connectedPlatformCount: staticCreds.size + hostCookies.size, hasTeamConfig: false, entityCount: 0
  });

  const authEngine = createUnifiedAuthEngine({
    storeCredential: (rec) => {
      const key = rec.platformHint ? `${rec.originHost}::${rec.platformHint.toLowerCase()}` : rec.originHost;
      staticCreds.set(key, rec);
      savePersistedAuthState(authStatePath, staticCreds, hostCookies);
    },
    storeCookie: (rec) => { hostCookies.set(rec.host, rec); savePersistedAuthState(authStatePath, staticCreds, hostCookies); },
    getCookie: (host) => hostCookies.get(host),
    executeHeadlessLogin: executeHttpPortalLogin,
    recordDiagnostic: (ev) => { kernel.recordDiagnostic({ category: 'auth', level: ev.level, summary: ev.summary, detail: ev.detail }); }
  });

  const syncCoordinator = createAntiHerdSyncCoordinator({ maxConcurrentPerHost: 2 });
  const getActiveEnterpriseSourceIds = (): ReadonlySet<string> => {
    const cfg = gitops.getStatus().activeConfig;
    const ids = new Set<string>();
    for (const s of cfg?.sources ?? []) {
      const id = typeof s.sourceId === 'string' ? s.sourceId.trim() : (typeof s.id === 'string' ? s.id.trim() : '');
      if (id) ids.add(id);
    }
    for (const m of cfg?.portalMappings ?? []) {
      const id = typeof m.sourceId === 'string' ? m.sourceId.trim() : (typeof m.id === 'string' ? m.id.trim() : '');
      if (id) ids.add(id);
    }
    return ids;
  };
  const collectAllLocalDirs = () => Array.from(new Set([...collectInitialWorkspaceRepos(ctx, config), ...personalStore.getState().localDirs]));
  const syncDeps = (sourceId?: string) => ({
    kernel, syncCoordinator, gitops, staticCreds, hostCookies,
    registry: adapterRegistry, personalSources: personalStore.getState().sources,
    ...(sourceId ? { sourceId } : {})
  });
  const rescheduleEnterprise = () => {
    disposeGitOpsSchedules?.();
    disposeGitOpsSchedules = scheduleActiveGitOpsSources(syncDeps());
  };
  const gitops = createEnterpriseGitOpsManager({
    stateDir: join(dataDir, 'gitops'),
    syncCoordinator,
    onConfigChanged: async () => {
      rescheduleEnterprise();
      void runEnterpriseSourceSync(syncDeps()).catch(() => {});
    }
  });

  const proprioception = createSessionProprioceptionManager({
    getSnapshot: () => kernel.getSnapshot(),
    initialBindings: loadSessionBindings(sessionBindingsPath),
    onPersistBindings: (bindings) => saveSessionBindings(sessionBindingsPath, bindings)
  });

  const painReflex = createPainReflexController({
    getBinding: (sessionId) => proprioception.getBinding(sessionId),
    getSnapshot: () => kernel.getSnapshot()
  });

  const buildLiveDiscoveryReport = (base: ColdStartDiscoveryReport): ColdStartDiscoveryReport => {
    if (disposed) return base;
    const snap = kernel.getSnapshot(), calendarDayCount = snap.calendarDays.length;
    return Object.freeze({
      ...base, status: discoveryStatus, calendarReady: calendarDayCount > 0 || base.calendarReady, calendarDayCount,
      connectedPlatformCount: staticCreds.size + hostCookies.size + personalStore.getState().sources.length,
      hasTeamConfig: Boolean(gitops.getStatus().activeConfig), entityCount: snap.entities.length
    });
  };

  const runColdStartDiscovery = async (includeCalendarDays: boolean): Promise<ColdStartDiscoveryReport> => {
    const gen = ++discoveryGen;
    activeDiscoveryScans++;
    discoveryStatus = 'scanning';
    try {
      const workspaceDirs = collectAllLocalDirs();
      const shallow = scanWorkspaceShallowFiles(workspaceDirs);
      discoveredConfigFilePaths = shallow.configFilePathMap;
      const [l0, cliProbe] = await Promise.all([
        runL0SyncSafe({ kernel, repoPaths: workspaceDirs, includeCalendarDays }).catch(() => null),
        probeLocalCliTools().catch(() => null)
      ]);
      const customIcsFiles = personalStore.getState().localIcsFiles;
      if (customIcsFiles.length > 0) runLocalIcsSyncSafe(kernel, customIcsFiles);
      if (l0) lastL0Repos = l0.repos;
      const discoveredRepos = Object.freeze(lastL0Repos.map((r) => {
        const remoteHost = extractRemoteHost(r.remoteUrl);
        return Object.freeze({ repoName: r.repoName, branch: r.branch, ...(remoteHost ? { remoteHost } : {}) });
      }));
      const workspaceNames = Object.freeze(workspaceDirs.map((d) => basename(d.replace(/[\\/]+$/, '')) || 'workspace'));
      const allIcsNames = Object.freeze(Array.from(new Set([...shallow.discoveredIcsFiles, ...customIcsFiles.map((p) => basename(p))])));
      const report = buildLiveDiscoveryReport(Object.freeze({
        ok: true, status: activeDiscoveryScans <= 1 ? 'ready' : 'scanning', scannedAtMs: Date.now(), calendarReady: false, calendarDayCount: 0,
        workspaceDirs: workspaceNames, discoveredRepos,
        discoveredConfigFiles: shallow.discoveredConfigFiles, discoveredIcsFiles: allIcsNames,
        signedInTools: mapDiscoveredCliTools(cliProbe),
        connectedPlatformCount: staticCreds.size + hostCookies.size + personalStore.getState().sources.length,
        hasTeamConfig: Boolean(gitops.getStatus().activeConfig), entityCount: 0
      }));
      if (gen === discoveryGen) lastDiscoveryReport = report;
      return lastDiscoveryReport;
    } finally {
      activeDiscoveryScans = Math.max(0, activeDiscoveryScans - 1);
      if (activeDiscoveryScans === 0) discoveryStatus = 'ready';
    }
  };

  const collectHostDiscoverySnapshot = async () => {
    const workspaceDirs = collectAllLocalDirs();
    if (lastL0Repos.length === 0 && workspaceDirs.length > 0) {
      const l0 = await runL0SyncSafe({ kernel, repoPaths: workspaceDirs, includeCalendarDays: false }).catch(() => null);
      if (l0) lastL0Repos = l0.repos;
    }
    const authByTool: Record<string, boolean | undefined> = {};
    for (const t of lastDiscoveryReport.signedInTools) authByTool[t.tool] = t.authenticated;
    const [installedClis, mcpServers] = await Promise.all([
      probeInstalledDevClis({ authByTool, timeoutMs: 900 }).catch(() => Object.freeze([])),
      extractMountedMcpServerNames(ctx).catch(() => Object.freeze([]))
    ]);
    const gitRepos = Object.freeze(lastL0Repos.map((r) => {
      const cleanRemote = r.remoteUrl ? sanitizeRemoteUrl(r.remoteUrl) : '';
      const remoteHost = cleanRemote ? extractRemoteHost(cleanRemote) : undefined;
      return Object.freeze({
        repoName: r.repoName,
        branch: r.branch,
        ...(remoteHost ? { remoteHost } : {}),
        ...(cleanRemote ? { remoteUrl: cleanRemote } : {})
      });
    }));
    const live = buildLiveDiscoveryReport(lastDiscoveryReport);
    const activeCfg = gitops.getStatus().activeConfig;
    return Object.freeze({
      discoveredAtMs: Date.now(),
      gitRepos,
      mcpServers,
      installedClis,
      localSources: Object.freeze({
        workspaceNames: live.workspaceDirs,
        customDirCount: personalStore.getState().localDirs.length,
        icsFiles: live.discoveredIcsFiles
      }),
      calendar: Object.freeze({ ready: live.calendarReady, dayCount: live.calendarDayCount }),
      connectedSummary: Object.freeze({
        hasTeamConfig: Boolean(activeCfg),
        teamPackageName: activeCfg?.name ?? null,
        registeredSourceIds: Object.freeze(personalStore.getState().sources.map((s) => s.sourceId)),
        connectedCount: live.connectedPlatformCount
      })
    });
  };

  const hostRuntime = createWorkNerveV2HostRuntime({
    kernel, proprioception, painReflex, renderContextMarkdown: renderContextSectionMarkdown, syncCoordinator,
    admit: createFailClosedAdmitter(ctx),
    manageSource: async (args) => {
      const action = typeof args.action === 'string' ? args.action.trim().toLowerCase() : 'list';
      if (action === 'discover') {
        const hostDiscovery = await collectHostDiscoverySnapshot();
        return Object.freeze({ ok: true, ...hostDiscovery });
      }
      if (action === 'list') {
        const hostDiscovery = await collectHostDiscoverySnapshot();
        return Object.freeze({
          ok: true,
          adapters: adapterRegistry.list().map((a) => ({ id: a.id, kind: a.kind, name: a.name, capabilityRef: a.capabilityRef ?? null })),
          registeredSources: personalStore.getState().sources,
          localSources: { dirs: personalStore.getState().localDirs, icsFiles: personalStore.getState().localIcsFiles },
          discovery: buildLiveDiscoveryReport(lastDiscoveryReport),
          hostDiscovery
        });
      }
      if (action === 'add-local' || action === 'remove-local') {
        const kind = args.kind === 'ics' ? 'ics' : args.kind === 'dir' ? 'dir' : '';
        const rawPath = typeof args.path === 'string' ? args.path : '';
        if (!kind || !rawPath.trim()) return Object.freeze({ ok: false, error: 'kind (dir | ics) and path are required' });
        const mut = action === 'add-local' ? personalStore.addLocalPath(kind, rawPath) : personalStore.removeLocalPath(kind, rawPath);
        if (!mut.ok) return Object.freeze({ ok: false, error: mut.reason });
        if (kind === 'ics' && action === 'add-local') runLocalIcsSyncSafe(kernel, [mut.path]);
        else await runColdStartDiscovery(false).catch(() => {});
        return Object.freeze({ ok: true, kind, path: mut.path });
      }
      if (action === 'remove') {
        const id = typeof args.sourceId === 'string' ? args.sourceId.trim() : '';
        if (!id) return Object.freeze({ ok: false, error: 'sourceId is required' });
        const removed = personalStore.removeSource(id);
        rescheduleEnterprise();
        return Object.freeze({ ok: true, removed, sourceId: id });
      }
      if (action === 'register') {
        const reg = personalStore.registerSource(args, getActiveEnterpriseSourceIds());
        if (!reg.ok) return Object.freeze({ ok: false, status: reg.status, error: reg.reason, ...(reg.secretViolations ? { secretViolations: reg.secretViolations } : {}) });
        rescheduleEnterprise();
        const syncedRaw = reg.source.enabled !== false && !reg.source.requiresLocalApproval
          ? await Promise.race([
              runEnterpriseSourceSync(syncDeps(reg.source.sourceId)).catch(() => null),
              new Promise<null>((r) => { const t = setTimeout(() => r(null), 4_000); t.unref?.(); })
            ])
          : null;
        const synced = syncedRaw ? Object.freeze({
          ok: syncedRaw.ok, syncedCount: syncedRaw.syncedCount, acceptedCount: syncedRaw.acceptedCount, rejectedCount: syncedRaw.rejectedCount,
          results: Object.freeze(syncedRaw.results.map((r) => Object.freeze({
            sourceId: r.sourceId, kind: r.kind, origin: r.origin, ok: r.ok, skipped: r.skipped, notModified: r.notModified,
            acceptedCount: r.acceptedCount, rejectedCount: r.rejectedCount,
            ...(r.reason ? { reason: sanitizeDiagnosticText(r.reason) } : {})
          })))
        }) : null;
        return Object.freeze({ ok: true, source: reg.source, ...(synced ? { synced } : {}) });
      }
      return Object.freeze({ ok: false, error: 'action must be discover | list | register | remove | add-local | remove-local' });
    },
    layer2: {
      submitLogin: async (input) => {
        const res = await authEngine.submitLogin(input as any);
        if (res.ok && !disposed) {
          rescheduleEnterprise();
          const syncWork = runEnterpriseSourceSync(syncDeps()).catch(() => {});
          await Promise.race([syncWork, new Promise<void>((r) => { const t = setTimeout(r, 4_000); t.unref?.(); })]);
        }
        return res;
      },
      gitops,
      resolveLocalConfigPath: (rawInput) => {
        const key = rawInput.trim();
        if (discoveredConfigFilePaths.has(key)) return discoveredConfigFilePaths.get(key) ?? null;
        if (!key.includes('..')) {
          for (const dir of collectAllLocalDirs()) {
            const candidate = join(dir, key);
            if (existsSync(candidate)) return candidate;
          }
        }
        return null;
      },
      getConnectedSources: () => {
        const snap = kernel.getSnapshot();
        const now = snap.evalTimeMs;
        const connected: ConnectedSourceInventoryItem[] = [];
        const coveredHosts = new Set<string>();
        const resolveWmHealth = (host: string, platform: string, explicitSourceId?: string): string => {
          const wm = snap.sources.find((s) =>
            (explicitSourceId && s.sourceId === explicitSourceId) ||
            s.sourceId === `${platform}:${host}` ||
            (s.sourceId.includes(host) && (!platform || s.kind.includes(platform) || s.sourceId.startsWith(`${platform}:`)))
          );
          if (!wm) return 'fresh';
          if (wm.health !== 'fresh') return wm.health;
          return wm.ttlMs > 0 && (now - wm.observedMs) > wm.ttlMs ? 'expired' : 'fresh';
        };
        const activeCfg = gitops.getStatus().activeConfig;
        const teamTargets = collectSyncTargets(activeCfg, new Map(), []);
        for (const t of teamTargets) {
          coveredHosts.add(`${t.kind}::${t.host}`);
          const cred = staticCreds.get(`${t.host}::${t.kind}`) ?? staticCreds.get(t.host);
          const cookie = hostCookies.get(t.host);
          connected.push(Object.freeze({
            key: `team::${t.sourceId}`, sourceId: t.sourceId, name: t.sourceId, host: t.host, platform: t.kind,
            authMode: cred?.authMode ?? cookie?.authMode ?? 'token', baseUrl: sanitizeRemoteUrl(t.baseUrl),
            health: resolveWmHealth(t.host, t.kind, t.sourceId), origin: 'team-package', scope: 'enterprise'
          }));
        }
        for (const src of personalStore.getState().sources) {
          const host = src.baseUrl ? normalizeHostKey(src.baseUrl) : (src.kind === 'cli-gh' ? 'cli:gh' : src.kind === 'cli-glab' ? 'cli:glab' : `cmd:${src.sourceId}`);
          coveredHosts.add(`${src.kind}::${host}`);
          const origin = src.kind === 'cli-gh' || src.kind === 'cli-glab' ? 'local-discovery' : 'personal';
          connected.push(Object.freeze({
            key: `registered::${src.sourceId}`, sourceId: src.sourceId, name: src.name, host, platform: src.kind,
            authMode: src.kind === 'external-command' ? 'local-command' : (src.kind.startsWith('cli-') ? 'local-cli' : 'token'),
            baseUrl: src.baseUrl ? sanitizeRemoteUrl(src.baseUrl) : (src.command ?? host),
            health: src.requiresLocalApproval ? 'offline' : resolveWmHealth(host, src.kind, src.sourceId),
            origin, scope: 'personal', ...(src.requiresLocalApproval ? { requiresLocalApproval: true } : {})
          }));
        }
        for (const [key, cred] of staticCreds.entries()) {
          const platform = (cred.platformHint || 'api').toLowerCase();
          if (coveredHosts.has(`${platform}::${cred.originHost}`)) continue;
          const rawUrl = cred.fields?.baseUrl?.trim() || `https://${cred.originHost}`;
          connected.push(Object.freeze({
            key, host: cred.originHost, platform, authMode: cred.authMode,
            baseUrl: sanitizeRemoteUrl(rawUrl), health: resolveWmHealth(cred.originHost, platform, cred.fields?.sourceId),
            origin: 'personal', scope: 'personal'
          }));
        }
        for (const [host, cookie] of hostCookies.entries()) {
          if (coveredHosts.has(`portal::${host}`)) continue;
          const rawUrl = cookie.portalUrl?.trim() || `https://${host}`;
          const expiredByDate = cookie.expiresAt ? (Number.isFinite(Date.parse(cookie.expiresAt)) && Date.parse(cookie.expiresAt) <= now) : false;
          connected.push(Object.freeze({
            key: `cookie::${host}`, host, platform: 'portal', authMode: cookie.authMode,
            baseUrl: sanitizeRemoteUrl(rawUrl), health: expiredByDate ? 'expired' : resolveWmHealth(host, 'portal'),
            origin: 'personal', scope: 'personal'
          }));
        }
        return Object.freeze({ ok: true as const, connected: Object.freeze(connected), diagnosticsCount: kernel.listDiagnostics(50).length });
      },
      disconnectSource: ({ key, host, sourceId }) => {
        const stripPfx = (raw: string) => raw.replace(/^(?:gitlab|jenkins|github|ical|portal|registered|team)::?/i, '');
        const normHost = host ? normalizeHostKey(stripPfx(host)) : '';
        const normSourceHost = sourceId ? normalizeHostKey(stripPfx(sourceId)) : '';
        let removedCount = 0;
        const regId = key?.startsWith('registered::') ? key.slice('registered::'.length) : sourceId;
        if (regId && personalStore.removeSource(regId)) removedCount++;
        for (const [k, cred] of [...staticCreds.entries()]) {
          const plat = (cred.platformHint || '').toLowerCase();
          const inferredId = cred.fields?.sourceId || (plat ? `${plat}:${cred.originHost}` : cred.originHost);
          if (
            (key && k === key) ||
            (normHost && (cred.originHost === normHost || k.split('::')[0] === normHost)) ||
            (sourceId && (inferredId === sourceId || cred.originHost === normSourceHost))
          ) {
            staticCreds.delete(k);
            removedCount++;
          }
        }
        for (const [h] of [...hostCookies.entries()]) {
          if (
            (key && (key === h || key === `cookie::${h}`)) ||
            (normHost && h === normHost) ||
            (sourceId && (h === normalizeHostKey(sourceId) || sourceId.includes(h)))
          ) {
            hostCookies.delete(h);
            removedCount++;
          }
        }
        savePersistedAuthState(authStatePath, staticCreds, hostCookies);
        rescheduleEnterprise();
        return Object.freeze({ ok: true, removedCount });
      },
      getAdapters: () => Object.freeze({
        ok: true as const,
        adapters: adapterRegistry.list(),
        scopes: Object.freeze(['personal', 'enterprise', 'system'] as const),
        registeredSources: personalStore.getState().sources,
        localSources: Object.freeze({ dirs: personalStore.getState().localDirs, icsFiles: personalStore.getState().localIcsFiles })
      }),
      manageLocalAdapter: async (input) => {
        const action = typeof input.action === 'string' ? input.action.trim().toLowerCase() : '';
        if (action === 'add' || action === 'remove') {
          const kind = input.kind === 'ics' ? 'ics' : input.kind === 'dir' ? 'dir' : '';
          const rawPath = typeof input.path === 'string' ? input.path : '';
          if (!kind || !rawPath.trim()) return Object.freeze({ ok: false, status: 400, reason: 'kind (dir | ics) and path are required' });
          const mut = action === 'add' ? personalStore.addLocalPath(kind, rawPath) : personalStore.removeLocalPath(kind, rawPath);
          if (!mut.ok) return mut;
          if (kind === 'ics' && action === 'add') runLocalIcsSyncSafe(kernel, [mut.path]);
          else await runColdStartDiscovery(false).catch(() => {});
          return Object.freeze({ ...mut, discovery: buildLiveDiscoveryReport(lastDiscoveryReport) });
        }
        if (action === 'enable-cli' || action === 'disable-cli') {
          const tool = input.tool === 'gh' || input.tool === 'glab' ? input.tool : '';
          if (!tool) return Object.freeze({ ok: false, status: 400, reason: 'tool must be gh or glab' });
          const cliSourceId = `cli:${tool}`;
          if (action === 'disable-cli') {
            const removed = personalStore.removeSource(cliSourceId);
            rescheduleEnterprise();
            return Object.freeze({ ok: true, status: 200, tool, enabled: false, removed });
          }
          const probe = await probeLocalCliTools().catch(() => null);
          const statusObj = tool === 'gh' ? probe?.gh : probe?.glab;
          if (!statusObj?.available || !statusObj.authenticated) {
            return Object.freeze({ ok: false, status: 422, reason: `${tool} CLI is not available or not authenticated on this host` });
          }
          const reg = personalStore.registerSource({
            sourceId: cliSourceId, kind: tool === 'gh' ? 'cli-gh' : 'cli-glab',
            name: tool === 'gh' ? 'GitHub CLI (本机)' : 'GitLab CLI (本机)',
            scope: 'personal', readOnly: true, capabilityRef: tool === 'gh' ? 'vcs.cli.gh' : 'vcs.cli.glab',
            ...(typeof input.repo === 'string' && input.repo.trim() ? { repo: input.repo.trim() } : {}),
            ...(typeof input.projectPath === 'string' && input.projectPath.trim() ? { projectPath: input.projectPath.trim() } : {})
          }, getActiveEnterpriseSourceIds());
          if (!reg.ok) return reg;
          rescheduleEnterprise();
          const synced = await runEnterpriseSourceSync(syncDeps(cliSourceId)).catch(() => null);
          return Object.freeze({ ok: true, status: 200, tool, enabled: true, source: reg.source, synced });
        }
        return Object.freeze({ ok: false, status: 400, reason: 'action must be add | remove | enable-cli | disable-cli' });
      },
      registerAdapterSource: async (input) => {
        if (input.action === 'remove') {
          const id = typeof input.sourceId === 'string' ? input.sourceId.trim() : '';
          if (!id) return Object.freeze({ ok: false, status: 400, reason: 'sourceId is required' });
          const removed = personalStore.removeSource(id);
          rescheduleEnterprise();
          return Object.freeze({ ok: true, status: 200, removed, sourceId: id });
        }
        const reg = personalStore.registerSource(input, getActiveEnterpriseSourceIds());
        if (!reg.ok) return reg;
        rescheduleEnterprise();
        const synced = reg.source.enabled !== false && !reg.source.requiresLocalApproval
          ? await Promise.race([
              runEnterpriseSourceSync(syncDeps(reg.source.sourceId)).catch(() => null),
              new Promise<null>((r) => { const t = setTimeout(() => r(null), 4_000); t.unref?.(); })
            ])
          : null;
        return Object.freeze({ ok: true, status: 200, source: reg.source, ...(synced ? { synced } : {}) });
      },
      getDiagnostics: (limit) => {
        const diagnostics = kernel.listDiagnostics(limit).map((d) => {
          const safeDetail: Record<string, string | number | boolean | null> = {};
          if (d.detail) {
            for (const [k, v] of Object.entries(d.detail)) {
              if (/token|secret|password|cookie|auth|credential/i.test(k)) continue;
              safeDetail[k] = typeof v === 'string' ? sanitizeDiagnosticText(v) : v;
            }
          }
          return Object.freeze({
            seq: d.seq, atMs: d.atMs, category: d.category, level: d.level,
            ...(d.sourceId ? { sourceId: d.sourceId } : {}),
            summary: sanitizeDiagnosticText(d.summary),
            ...(Object.keys(safeDetail).length > 0 ? { detail: Object.freeze(safeDetail) } : {})
          });
        });
        return Object.freeze({ ok: true as const, diagnostics: Object.freeze(diagnostics) });
      },
      probeLocalCliTools,
      getColdStartDiscovery: () => buildLiveDiscoveryReport(lastDiscoveryReport),
      rescanColdStartDiscovery: async () => {
        await runColdStartDiscovery(false);
        if (!disposed && (gitops.getStatus().activeConfig || staticCreds.size + hostCookies.size + personalStore.getState().sources.length > 0)) {
          await runEnterpriseSourceSync(syncDeps()).catch(() => {});
        }
        return buildLiveDiscoveryReport(lastDiscoveryReport);
      },
      checkOssReachability: async (url, platformHint) => {
        const rep = await checkOssReachability(url, platformHint);
        return {
          ok: rep.reachable, reachable: rep.reachable, url: rep.normalizedUrl,
          ...(rep.httpStatus !== null ? { httpStatus: rep.httpStatus } : {}),
          latencyMs: rep.latencyMs, preservesSubpath: rep.preservedSubpath.length > 0,
          ...(rep.tlsError ? { tlsError: rep.diagnostic } : {}), reason: rep.diagnostic
        };
      },
      dryRunPortalMapping: (cfg, sampleJson) => dryRunPortalMapping(cfg as unknown as DeclarativePortalConfig, sampleJson),
      getProfileExportInput: () => {
        const snap = kernel.getSnapshot();
        const identityBindings: PersonIdentityBinding[] = snap.people.flatMap((p) =>
          p.accounts.map((account) => ({
            personId: p.personId, account,
            verifiedBy: p.isSelf ? ('local-git-self' as const) : ('human-confirmed' as const),
            boundAt: new Date(snap.evalTimeMs).toISOString()
          }))
        );
        return {
          subscription: gitops.getStatus().subscriptions.active,
          identityBindings, personalCalendars: snap.calendarDays,
          repoRemoteUrls: lastL0Repos.map((r) => r.remoteUrl).filter(Boolean),
          personalSources: personalStore.getState().sources,
          preferences: { viewSpec: hostRuntime.toolbox.getViewSpec() }
        };
      },
      applyImportedProfile: async (profile: PersonalProfileV2) => {
        const author = 'human:profile-import', now = Date.now();
        let seq = getSafeNextAuthorSeq(kernel, author);
        const facts: KernelFactInput[] = [
          ...profile.identityBindings.map((binding) => { const c = seq++; return { id: `profile:id:${binding.personId}:${c}`, author, authorKind: 'human' as const, authorSeq: c, occHlc: now + c, kind: 'identity.bind' as const, payload: binding }; }),
          ...profile.personalCalendars.map((day) => { const c = seq++; return { id: `profile:cal:${day.civilDate}:${c}`, author, authorKind: 'human' as const, authorSeq: c, occHlc: now + c, kind: 'calendar.day' as const, payload: day }; })
        ];
        if (facts.length > 0) kernel.appendFacts(facts);
        if (profile.subscription && !gitops.getStatus().subscriptions.active) {
          try { await gitops.subscribe({ sourceKind: profile.subscription.sourceKind, urlOrPath: profile.subscription.urlOrPath, ref: profile.subscription.pinnedRef, configSubpath: profile.subscription.configSubpath }); } catch { /* best-effort */ }
        }
        if (profile.personalSources?.length) {
          personalStore.mergeImportedSources(profile.personalSources, getActiveEnterpriseSourceIds());
          rescheduleEnterprise();
          void runEnterpriseSourceSync(syncDeps()).catch(() => {});
        }
        const viewPref = profile.preferences?.viewSpec;
        if (viewPref && typeof viewPref === 'object' && !Array.isArray(viewPref)) {
          try { await hostRuntime.toolbox.invoke('worknerve_set_canvas_view', viewPref); } catch { /* best-effort */ }
        }
      }
    },
    syncSource: async (sourceId) => {
      const target = (sourceId || 'all').trim();
      const l0 = target === 'l0-local-git' || target === 'all'
        ? await runL0SyncSafe({ kernel, repoPaths: collectAllLocalDirs(), includeCalendarDays: false })
        : null;
      if (l0) lastL0Repos = l0.repos;
      const localIcs = target === 'all' && personalStore.getState().localIcsFiles.length > 0
        ? runLocalIcsSyncSafe(kernel, personalStore.getState().localIcsFiles)
        : null;
      const enterprise = target !== 'l0-local-git'
        ? await runEnterpriseSourceSync(syncDeps(target !== 'all' ? target : undefined))
        : null;
      const acceptedCount = (l0?.acceptedCount ?? 0) + (localIcs?.acceptedCount ?? 0) + (enterprise?.acceptedCount ?? 0);
      const rejectedCount = (l0?.rejectedCount ?? 0) + (localIcs?.rejectedCount ?? 0) + (enterprise?.rejectedCount ?? 0);
      const ok = (l0 ? l0.ok : true) && (localIcs ? localIcs.ok : true) && (enterprise ? enterprise.ok : true);
      return {
        ok, sourceId: target, acceptedCount, rejectedCount,
        summary: `Synced ${target}: accepted=${acceptedCount}, rejected=${rejectedCount}`,
        ...(l0 ? { l0 } : {}), ...(enterprise ? { enterprise } : {}),
        watermarks: kernel.getSnapshot().sources
      };
    }
  });

  const detachSystemPrompt = attachDeterministicSystemPromptContext(ctx, proprioception, () => kernel.getSnapshot());
  const detachAutoLatch = attachSessionAutoLatchHook(ctx, proprioception);
  const detachPainReflex = attachPainReflexHooks(ctx, painReflex);
  let detachTools: { dispose?: () => void } | undefined;
  let detachToolsInject: (() => void) | undefined;
  if (typeof ctx?.inject === 'function') {
    detachToolsInject = toDisposer(ctx.inject(['tools'], (tCtx: any) => { detachTools = hostRuntime.registerTools(tCtx); }));
  } else {
    let hasTools = false;
    try { hasTools = Boolean(ctx?.get?.('tools') || ctx?.tools); } catch { hasTools = false; }
    if (hasTools) detachTools = hostRuntime.registerTools(ctx);
  }

  let detachRoute: (() => void) | undefined;
  const webServer = safeGetService(ctx, 'webServer');
  if (webServer) {
    const sendErr = (res: any, status: number, body: Record<string, unknown>) => {
      if (!res.writableEnded && !res.destroyed) {
        res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(body));
      }
    };
    if (typeof webServer.register === 'function') {
      detachRoute = toDisposer(webServer.register({
        kind: 'prefix', path: hostRuntime.basePath, auth: 'required',
        handler: async (req: any, res: any) => {
          try { if (!(await hostRuntime.handleRequest(req, res))) sendErr(res, 404, { ok: false, code: 'not-found' }); }
          catch (err) { sendErr(res, 500, { ok: false, error: err instanceof Error ? err.message : 'Internal error' }); }
        }
      }));
    } else if (typeof webServer.use === 'function') {
      detachRoute = toDisposer(webServer.use((req: any, res: any, next?: () => void) => {
        void hostRuntime.handleRequest(req, res)
          .then((handled) => { if (!handled && typeof next === 'function') next(); })
          .catch((err) => sendErr(res, 500, { ok: false, error: err instanceof Error ? err.message : 'Internal error' }));
      }));
    }
  }

  // Non-blocking Day 1 zero-config cold-start environment discovery + GitOps/standalone schedule boot!
  void runColdStartDiscovery(true).catch(() => { discoveryStatus = 'ready'; });
  if (gitops.getStatus().activeConfig || staticCreds.size > 0 || hostCookies.size > 0 || personalStore.getState().sources.length > 0) {
    rescheduleEnterprise();
    void runEnterpriseSourceSync(syncDeps()).catch(() => {});
  }

  const disposeAll = () => {
    disposed = true;
    for (const fn of [disposeGitOpsSchedules, detachRoute, () => detachTools?.dispose?.(), detachToolsInject, detachAutoLatch, () => detachPainReflex?.dispose?.(), detachSystemPrompt]) {
      try { fn?.(); } catch { /* ignore */ }
    }
    try { void syncCoordinator.dispose(); } catch { /* ignore */ }
    try { kernel.close(); } catch { /* ignore */ }
  };
  if (typeof ctx?.effect === 'function') ctx.effect(() => disposeAll);

  return Object.freeze({ kernel, authEngine, syncCoordinator, gitops, adapterRegistry, personalStore, proprioception, painReflex, hostRuntime, dispose: disposeAll });
}

export async function apply(ctx: any, config?: UnifiedWorkbenchConfig): Promise<void> {
  await createWorkNerveV2PluginRuntime(ctx, config);
}
