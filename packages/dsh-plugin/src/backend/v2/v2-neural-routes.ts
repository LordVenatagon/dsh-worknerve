import type {
  CivilDate, DeterministicContextFrameV2, PainReflexInjectionV2, SessionBindingV2, ViewSpecV2
} from '@worknerve/contracts/kernel';
import type { WorkNerveKernelV2 } from '@worknerve/core/structure';
import {
  extractSessionBinding, type ProprioceptionPort, type ViewSpecUndoMeta, type WorkNerveV2Toolbox
} from './v2-agent-tools.ts';
import { WORKNERVE_V2_BASE_PATH, type V2RouterAdmission } from './v2-http-router.ts';

/**
 * Layer 3 Track B: Neural HTTP + SSE Routes (`/__worknerve/v2/*`, ADR-0008 v2).
 * Handles ViewSpecV2 + Undo, session latch/bind/promote/branch-check (Decision A5),
 * deterministic context-frame reads, atomic tool invocation, and live `neural-stream` SSE.
 */

export type { ProprioceptionPort };

export type PainReflexPort = Readonly<{
  clearSessionCooldown?: (sessionId: string) => void;
  getRecentInjections?: (sessionId?: string) => readonly PainReflexInjectionV2[];
}>;

export type V2NeuralRoutesDeps = Readonly<{
  kernel: WorkNerveKernelV2;
  toolbox: WorkNerveV2Toolbox;
  admit: (request: any) => V2RouterAdmission;
  proprioception?: ProprioceptionPort;
  painReflex?: PainReflexPort;
  renderContextMarkdown?: (frame: DeterministicContextFrameV2) => string;
  basePath?: string;
  nowMs?: () => number;
  heartbeatMs?: number;
}>;

const MAX_BODY_BYTES = 1_048_576;
const CIVIL_DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const HANDLED_ROUTES = new Set([
  'GET /view-spec', 'POST /view-spec', 'POST /view-spec/undo',
  'GET /sessions', 'POST /sessions/latch', 'POST /sessions/bind',
  'POST /sessions/promote', 'POST /sessions/branch-check',
  'GET /context-frame', 'POST /tools/invoke', 'GET /neural-stream'
]);

function sendJson(res: any, payload: unknown, status = 200): void {
  if (res.writableEnded || res.destroyed) return;
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req: any): Promise<Record<string, unknown>> {
  return new Promise((resolveBody, rejectBody) => {
    const chunks: Buffer[] = [];
    let bytes = 0;
    req.on('data', (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > MAX_BODY_BYTES) { rejectBody(new Error('Request body exceeds 1MB limit')); return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim();
        const parsed = text ? JSON.parse(text) : {};
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) { rejectBody(new Error('JSON body must be an object')); return; }
        resolveBody(parsed as Record<string, unknown>);
      } catch (err) { rejectBody(err instanceof Error ? err : new Error('Invalid JSON body')); }
    });
    req.on('error', rejectBody);
  });
}

function trimStr(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

function parseBoolParam(raw: string | null): boolean {
  if (!raw) return false;
  const n = raw.trim().toLowerCase();
  return n === '1' || n === 'true' || n === 'yes';
}

function renderFallbackContextMarkdown(frame: DeterministicContextFrameV2): string {
  const e = frame.entity;
  const lines = [
    `## WorkNerve Context (${e.id})`,
    `- Title: ${e.title}`,
    `- Mode: ${e.workMode} | Space: ${e.spaceId} | Epistemic: ${e.epistemicState}`,
    `- Status: ${e.displayStatus} (portal: ${e.portalStatus})`,
    ...(e.advancedByCodeOrCi ? [`- Progress Note: 由代码/构建事实推进 · 门户尚未更新${e.portalNotYetUpdatedNote ? ` (${e.portalNotYetUpdatedNote})` : ''}`] : []),
    `- Schedule: ${e.scheduleState}${e.currentPlanDate ? ` (plan: ${e.currentPlanDate})` : ''}`,
    ...(e.linkedIds.length > 0 ? [`- Linked: ${e.linkedIds.join(', ')}`] : []),
    ...(frame.branchDriftWarning ? [`- Branch Drift: ${frame.branchDriftWarning}`] : []),
    ...(frame.activePains.length > 0 ? ['- Active Pains:', ...frame.activePains.map(p => `  - [${p.severity}] ${p.kind}: ${p.summary}`)] : []),
    ...(frame.upcomingFreezeDates.length > 0
      ? [`- Upcoming Freeze Dates: ${frame.upcomingFreezeDates.map(d => (d.label ? `${d.civilDate} (${d.label})` : d.civilDate)).join(', ')}`]
      : [])
  ];
  return lines.join('\n');
}

export function createWorkNerveV2NeuralHandler(deps: V2NeuralRoutesDeps) {
  const basePath = (deps.basePath ?? WORKNERVE_V2_BASE_PATH).replace(/\/+$/, '');
  const nowMs = deps.nowMs ?? (() => Date.now());
  const heartbeatMs = deps.heartbeatMs ?? 25_000;
  const localBindingListeners = new Set<(payload: unknown) => void>();

  const emitLocalBindingIfNeeded = (action: string, binding: SessionBindingV2 | null, extra?: Record<string, unknown>) => {
    if (deps.proprioception?.subscribe || localBindingListeners.size === 0) return;
    const payload = { action, binding, ...(extra ?? {}) };
    for (const listener of [...localBindingListeners]) {
      try { listener(payload); } catch { /* isolate SSE listener */ }
    }
  };

  return async function handleV2NeuralRequest(req: any, res: any): Promise<boolean> {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (!url.pathname.startsWith(basePath + '/')) return false;

    const routeKey = `${String(req.method ?? 'GET').toUpperCase()} ${url.pathname.slice(basePath.length)}`;
    if (!HANDLED_ROUTES.has(routeKey)) return false;

    const admitted = deps.admit(req);
    if (!admitted.ok) {
      sendJson(res, { ok: false, code: 'unauthorized' }, admitted.status);
      return true;
    }

    try {
      if (routeKey === 'GET /view-spec') {
        const undoDepth = deps.toolbox.getUndoDepth();
        sendJson(res, { ok: true, viewSpec: deps.toolbox.getViewSpec(), canUndo: undoDepth > 0, undoDepth }, 200);
        return true;
      }

      if (routeKey === 'POST /view-spec') {
        const body = await readJsonBody(req);
        const patch = body.viewSpec && typeof body.viewSpec === 'object' && !Array.isArray(body.viewSpec)
          ? (body.viewSpec as Record<string, unknown>) : body;
        const result = deps.toolbox.applyViewSpec(patch);
        sendJson(res, result, result.ok ? 200 : 400);
        return true;
      }

      if (routeKey === 'POST /view-spec/undo') {
        const result = deps.toolbox.undoViewSpec();
        sendJson(res, result, result.ok ? 200 : 400);
        return true;
      }

      if (routeKey === 'POST /tools/invoke') {
        const body = await readJsonBody(req);
        const toolName = trimStr(body.toolName) || trimStr(body.name);
        if (!toolName) {
          sendJson(res, { ok: false, code: 'invalid-data', error: 'toolName is required' }, 400);
          return true;
        }
        const sid = trimStr(body.sessionId) || undefined;
        const result = await deps.toolbox.invoke(toolName, body.args ?? {}, sid ? { sessionId: sid } : undefined);
        sendJson(res, result, result.ok ? 200 : result.code === 'unknown-tool' ? 404 : 400);
        return true;
      }

      if (routeKey === 'GET /neural-stream') {
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache, no-transform',
          connection: 'keep-alive'
        });
        const writeEvent = (event: string, data: unknown) => {
          if (!res.writableEnded && !res.destroyed) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        };
        const undoDepth = deps.toolbox.getUndoDepth();
        writeEvent('ready', { viewSpec: deps.toolbox.getViewSpec(), canUndo: undoDepth > 0, undoDepth });

        const unsubView = deps.toolbox.subscribeViewSpec((viewSpec: ViewSpecV2, meta: ViewSpecUndoMeta) => {
          writeEvent('view-spec', { viewSpec, canUndo: meta.canUndo, undoDepth: meta.undoDepth, action: meta.action });
        });
        const onBinding = (payload: unknown) => writeEvent('session-binding', payload);
        const unsubBinding = deps.proprioception?.subscribe
          ? deps.proprioception.subscribe(onBinding)
          : (() => { localBindingListeners.add(onBinding); return () => { localBindingListeners.delete(onBinding); }; })();

        const heartbeat = setInterval(() => {
          if (!res.writableEnded && !res.destroyed) res.write(': ping\n\n');
        }, heartbeatMs);
        heartbeat.unref?.();

        let cleaned = false;
        const cleanup = () => {
          if (cleaned) return;
          cleaned = true;
          clearInterval(heartbeat);
          unsubView();
          unsubBinding();
        };
        req.on('close', cleanup);
        res.on('close', cleanup);
        return true;
      }

      if (!deps.proprioception) {
        sendJson(res, { ok: false, code: 'not-configured', error: 'Session proprioception manager not configured' }, 501);
        return true;
      }

      if (routeKey === 'GET /sessions') {
        const includeEphemeral = parseBoolParam(url.searchParams.get('includeEphemeral'));
        const raw = deps.proprioception.listBindings({ includeEphemeral });
        const sessions = includeEphemeral ? raw : raw.filter(b => !b.ephemeralCapsule || b.promotedToSidebar);
        sendJson(res, { ok: true, sessions, includeEphemeral }, 200);
        return true;
      }

      if (routeKey === 'POST /sessions/latch') {
        const body = await readJsonBody(req);
        const sessionId = trimStr(body.sessionId);
        if (!sessionId) { sendJson(res, { ok: false, code: 'invalid-data', error: 'sessionId is required' }, 400); return true; }
        const branch = trimStr(body.branch);
        const repo = trimStr(body.repo);
        const explicitEntityId = trimStr(body.explicitEntityId);
        const binding = extractSessionBinding(deps.proprioception.latchSessionOnStart({
          sessionId,
          ...(branch ? { branch } : {}),
          ...(repo ? { repo } : {}),
          ...(explicitEntityId ? { explicitEntityId } : {}),
          ...(typeof body.ephemeralCapsule === 'boolean' ? { ephemeralCapsule: body.ephemeralCapsule } : {}),
          nowMs: typeof body.nowMs === 'number' ? body.nowMs : nowMs()
        }));
        if (binding) emitLocalBindingIfNeeded('latch', binding);
        sendJson(res, { ok: true, matched: binding !== null, binding }, 200);
        return true;
      }

      if (routeKey === 'POST /sessions/bind') {
        const body = await readJsonBody(req);
        const sessionId = trimStr(body.sessionId);
        const entityId = trimStr(body.entityId);
        if (!sessionId || !entityId) { sendJson(res, { ok: false, code: 'invalid-data', error: 'sessionId and entityId are required' }, 400); return true; }
        if (!deps.kernel.getSnapshot().entities.some(e => e.id === entityId)) {
          sendJson(res, { ok: false, code: 'not-found', error: `Entity not found in snapshot: ${entityId}` }, 404);
          return true;
        }
        const branch = trimStr(body.branch) || undefined;
        const repo = trimStr(body.repo) || undefined;
        const binding = extractSessionBinding(deps.proprioception.manualBindSession({
          sessionId, entityId,
          ...(branch ? { branch } : {}),
          ...(repo ? { repo } : {}),
          ...(typeof body.ephemeralCapsule === 'boolean' ? { ephemeralCapsule: body.ephemeralCapsule } : {}),
          nowMs: typeof body.nowMs === 'number' ? body.nowMs : nowMs()
        }));
        if (!binding) { sendJson(res, { ok: false, code: 'bind-failed', error: `Failed to bind session ${sessionId}` }, 400); return true; }
        deps.painReflex?.clearSessionCooldown?.(sessionId);
        emitLocalBindingIfNeeded('bind', binding);
        sendJson(res, { ok: true, binding }, 200);
        return true;
      }

      if (routeKey === 'POST /sessions/promote') {
        const body = await readJsonBody(req);
        const sessionId = trimStr(body.sessionId);
        if (!sessionId) { sendJson(res, { ok: false, code: 'invalid-data', error: 'sessionId is required' }, 400); return true; }
        const ts = typeof body.nowMs === 'number' ? body.nowMs : nowMs();
        let binding = extractSessionBinding(deps.proprioception.promoteCapsuleSession(sessionId, ts));
        if (!binding) {
          const fallbackEntityId = trimStr(body.entityId);
          if (fallbackEntityId && deps.kernel.getSnapshot().entities.some(e => e.id === fallbackEntityId)) {
            deps.proprioception.manualBindSession({ sessionId, entityId: fallbackEntityId, ephemeralCapsule: true, nowMs: ts });
            binding = extractSessionBinding(deps.proprioception.promoteCapsuleSession(sessionId, ts));
          }
        }
        if (binding) {
          emitLocalBindingIfNeeded('promote', binding);
        }
        sendJson(res, { ok: true, promoted: true, sessionId, binding }, 200);
        return true;
      }

      if (routeKey === 'POST /sessions/branch-check') {
        const body = await readJsonBody(req);
        const sessionId = trimStr(body.sessionId);
        const branch = trimStr(body.branch) || trimStr(body.newBranch);
        if (!sessionId || !branch) { sendJson(res, { ok: false, code: 'invalid-data', error: 'sessionId and branch are required' }, 400); return true; }
        const result = deps.proprioception.observeBranchChange(sessionId, branch);
        if (result.drifted && result.binding) emitLocalBindingIfNeeded('branch-drift', result.binding, { observedBranch: branch });
        sendJson(res, { ok: true, ...result }, 200);
        return true;
      }

      if (routeKey === 'GET /context-frame') {
        const sessionId = trimStr(url.searchParams.get('sessionId'));
        if (!sessionId) { sendJson(res, { ok: false, code: 'invalid-data', error: 'sessionId query parameter is required' }, 400); return true; }
        const rawRefDate = trimStr(url.searchParams.get('referenceDate'));
        if (rawRefDate && !CIVIL_DATE_RE.test(rawRefDate)) {
          sendJson(res, { ok: false, code: 'invalid-data', error: 'referenceDate must be YYYY-MM-DD' }, 400);
          return true;
        }
        const frame = deps.proprioception.buildDeterministicContextFrame(
          sessionId, deps.kernel.getSnapshot(), rawRefDate ? { referenceDate: rawRefDate as CivilDate } : undefined
        );
        if (!frame) { sendJson(res, { ok: false, code: 'not-found', error: `No deterministic context frame for session: ${sessionId}` }, 404); return true; }
        const markdown = deps.renderContextMarkdown ? deps.renderContextMarkdown(frame) : renderFallbackContextMarkdown(frame);
        const recentPainReflexes = deps.painReflex?.getRecentInjections?.(sessionId);
        sendJson(res, { ok: true, frame, markdown, ...(recentPainReflexes ? { recentPainReflexes } : {}) }, 200);
        return true;
      }

      return false;
    } catch (err) {
      sendJson(res, { ok: false, code: 'bad-request', error: err instanceof Error ? err.message : String(err) }, 400);
      return true;
    }
  };
}
