import type { DeterministicContextFrameV2, ViewSpecV2 } from '@worknerve/contracts/kernel';
import type { WorkNerveKernelV2 } from '@worknerve/core/structure';
import {
  createWorkNerveV2Toolbox,
  registerWorkNerveV2Tools,
  type ProprioceptionPort,
  type SyncCoordinatorPort,
  type WorkNerveV2Toolbox
} from './v2-agent-tools.ts';
import {
  createWorkNerveV2RequestHandler,
  WORKNERVE_V2_BASE_PATH,
  type V2RouterAdmission
} from './v2-http-router.ts';
import {
  createWorkNerveV2Layer2Handler,
  type V2Layer2RoutesDeps
} from './v2-layer2-routes.ts';
import {
  createWorkNerveV2NeuralHandler,
  type PainReflexPort
} from './v2-neural-routes.ts';

/**
 * Layer 3 Track B: Unified WorkNerve v2 HTTP Router & Host Bootstrap (ADR-0008 v2).
 *
 * Chains Layer 1 (`v2-http-router.ts`), Layer 2 (`v2-layer2-routes.ts`), and
 * Layer 3 (`v2-neural-routes.ts`) behind a single shared admission check and
 * exposes `GET /__worknerve/v2/health`.
 */

export type V2Layer2SubDeps = Omit<V2Layer2RoutesDeps, 'admit' | 'basePath'>;

export type V2UnifiedRouterDeps = Readonly<{
  kernel: WorkNerveKernelV2;
  admit: (request: any) => V2RouterAdmission;
  basePath?: string;
  resolveAuthor?: (request: any) => string;
  layer2?: V2Layer2SubDeps;
  toolbox?: WorkNerveV2Toolbox;
  proprioception?: ProprioceptionPort;
  painReflex?: PainReflexPort;
  renderContextMarkdown?: (frame: DeterministicContextFrameV2) => string;
  syncSource?: (sourceId: string) => Promise<unknown> | unknown;
  manageSource?: (args: Record<string, unknown>) => Promise<Readonly<Record<string, unknown>>> | Readonly<Record<string, unknown>>;
  syncCoordinator?: SyncCoordinatorPort;
  initialViewSpec?: Partial<Omit<ViewSpecV2, 'version'>>;
  nowMs?: () => number;
  heartbeatMs?: number;
}>;

export type V2UnifiedRequestHandler = (req: any, res: any) => Promise<boolean>;

export type V2HostRuntime = Readonly<{
  basePath: string;
  toolbox: WorkNerveV2Toolbox;
  handleRequest: V2UnifiedRequestHandler;
  registerTools: (ctx: any) => ReturnType<typeof registerWorkNerveV2Tools>;
}>;

const PASS_THROUGH_ADMIT = (): V2RouterAdmission => ({ ok: true });

function sendJson(res: any, payload: unknown, status = 200): void {
  if (res.writableEnded || res.destroyed) return;
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store'
  });
  res.end(JSON.stringify(payload));
}

function buildUnifiedStack(deps: V2UnifiedRouterDeps): {
  basePath: string;
  toolbox: WorkNerveV2Toolbox;
  handleRequest: V2UnifiedRequestHandler;
} {
  const basePath = (deps.basePath ?? WORKNERVE_V2_BASE_PATH).replace(/\/+$/, '');
  const nowMs = deps.nowMs ?? (() => Date.now());

  const toolbox = deps.toolbox ?? createWorkNerveV2Toolbox({
    kernel: deps.kernel,
    ...(deps.proprioception ? { proprioception: deps.proprioception } : {}),
    ...(deps.syncSource ? { syncSource: deps.syncSource } : {}),
    ...(deps.manageSource ? { manageSource: deps.manageSource } : {}),
    ...(deps.syncCoordinator ? { syncCoordinator: deps.syncCoordinator } : {}),
    ...(deps.initialViewSpec ? { initialViewSpec: deps.initialViewSpec } : {}),
    nowMs
  });

  // Sub-routers receive PASS_THROUGH_ADMIT because admission runs once at the unified boundary.
  const handleLayer3 = createWorkNerveV2NeuralHandler({
    kernel: deps.kernel,
    toolbox,
    admit: PASS_THROUGH_ADMIT,
    ...(deps.proprioception ? { proprioception: deps.proprioception } : {}),
    ...(deps.painReflex ? { painReflex: deps.painReflex } : {}),
    ...(deps.renderContextMarkdown ? { renderContextMarkdown: deps.renderContextMarkdown } : {}),
    basePath,
    nowMs,
    ...(deps.heartbeatMs !== undefined ? { heartbeatMs: deps.heartbeatMs } : {})
  });

  const handleLayer2 = createWorkNerveV2Layer2Handler({
    ...(deps.layer2 ?? {}),
    admit: PASS_THROUGH_ADMIT,
    basePath
  });

  const handleLayer1 = createWorkNerveV2RequestHandler({
    kernel: deps.kernel,
    admit: PASS_THROUGH_ADMIT,
    ...(deps.resolveAuthor ? { resolveAuthor: deps.resolveAuthor } : {}),
    basePath
  });

  const handleRequest: V2UnifiedRequestHandler = async function handleV2UnifiedRequest(req: any, res: any): Promise<boolean> {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (!url.pathname.startsWith(basePath + '/')) return false;

    const admitted = deps.admit(req);
    if (!admitted.ok) {
      sendJson(res, { ok: false, code: 'unauthorized' }, admitted.status);
      return true;
    }

    const subPath = url.pathname.slice(basePath.length);
    const method = String(req.method ?? 'GET').toUpperCase();

    if (method === 'GET' && subPath === '/health') {
      const viewSpec = toolbox.getViewSpec();
      sendJson(res, {
        ok: true,
        schemaVersion: 'worknerve.v2.health',
        basePath,
        headCommitSeq: deps.kernel.getHeadCommitSeq(),
        layers: {
          layer1Kernel: true,
          layer2Ingest: true,
          layer3Neural: true
        },
        capabilities: {
          toolbox: true,
          proprioception: Boolean(deps.proprioception),
          painReflex: Boolean(deps.painReflex),
          gitops: Boolean(deps.layer2?.gitops),
          syncCoordinator: Boolean(deps.syncCoordinator)
        },
        viewSpec: {
          groupBy: viewSpec.groupBy,
          activeLayerCount: viewSpec.activeLayers.length,
          undoDepth: toolbox.getUndoDepth()
        },
        timestampMs: nowMs()
      }, 200);
      return true;
    }

    // Dispatch order: Layer 3 (exact-matched) -> Layer 2 (exact-matched) -> Layer 1 (catch-all 404).
    if (await handleLayer3(req, res)) return true;
    if (await handleLayer2(req, res)) return true;
    return handleLayer1(req, res);
  };

  return { basePath, toolbox, handleRequest };
}

export function createWorkNerveV2UnifiedRouter(deps: V2UnifiedRouterDeps): V2UnifiedRequestHandler {
  return buildUnifiedStack(deps).handleRequest;
}

export function createWorkNerveV2HostRuntime(deps: V2UnifiedRouterDeps): V2HostRuntime {
  const stack = buildUnifiedStack(deps);
  return Object.freeze({
    basePath: stack.basePath,
    toolbox: stack.toolbox,
    handleRequest: stack.handleRequest,
    registerTools: (ctx: any) => registerWorkNerveV2Tools(ctx, stack.toolbox)
  });
}
