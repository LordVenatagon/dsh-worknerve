import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { openWorkNerveKernelV2 } from '@worknerve/core/structure';
import { createAntiHerdSyncCoordinator } from './v2/anti-herd-sync.ts';
import { createEnterpriseGitOpsManager } from './v2/enterprise-config-gitops.ts';
import { dryRunPortalMapping } from './v2/portal-collector.ts';
import { checkOssReachability, collectL0LocalFacts, probeLocalCliTools } from './v2/tier-collectors.ts';
import {
  createUnifiedAuthEngine,
  type StoredCookieRecord,
  type StoredStaticCredentialRecord
} from './v2/unified-auth-engine.ts';
import type { DeclarativePortalConfig } from './v2/portal-collector.ts';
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

function createFailClosedAdmitter(ctx: any) {
  return (req: any): { ok: true } | { ok: false; status: number } => {
    try {
      const auth = ctx?.connection?.authentication ?? ctx?.get?.('connection.authentication');
      const conn = ctx?.connection ?? ctx?.get?.('connection');
      if (conn && typeof conn.admit === 'function') {
        const decision = conn.admit(req, 'workbench.timeline.read');
        if (decision === true || decision?.ok === true || decision?.admitted === true) {
          return { ok: true };
        }
        if (decision === false || decision?.ok === false) {
          return { ok: false, status: Number(decision?.status) || 401 };
        }
      }
      if (auth && typeof auth.verifyRequest === 'function') {
        const verified = auth.verifyRequest(req);
        if (verified) return { ok: true };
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
    const registry = ctx?.workspaceRegistry ?? ctx?.get?.('workspaceRegistry');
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

export async function apply(ctx: any, config?: UnifiedWorkbenchConfig) {
  const dataDir = resolveWorkNerveDataDir(config);
  mkdirSync(dataDir, { recursive: true });
  const dbPath = config?.businessDbPath || process.env.WORKNERVE_V2_DB || join(dataDir, 'kernel-v2.sqlite');

  const kernel = openWorkNerveKernelV2({ dbPath });
  const staticCreds = new Map<string, StoredStaticCredentialRecord>();
  const hostCookies = new Map<string, StoredCookieRecord>();

  const authEngine = createUnifiedAuthEngine({
    storeCredential: (rec) => { staticCreds.set(rec.originHost, rec); },
    storeCookie: (rec) => { hostCookies.set(rec.host, rec); },
    getCookie: (host) => hostCookies.get(host),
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
  const detachTools = hostRuntime.registerTools(ctx);

  let detachRoute: (() => void) | undefined;
  const webServer = ctx?.webServer ?? ctx?.get?.('webServer');
  if (webServer) {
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
    if (typeof webServer.use === 'function') {
      const handle = webServer.use(middleware);
      if (typeof handle === 'function') detachRoute = handle;
      else if (handle && typeof handle.dispose === 'function') detachRoute = () => handle.dispose();
    } else if (typeof webServer.registerMiddleware === 'function') {
      const handle = webServer.registerMiddleware(middleware);
      if (typeof handle === 'function') detachRoute = handle;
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
