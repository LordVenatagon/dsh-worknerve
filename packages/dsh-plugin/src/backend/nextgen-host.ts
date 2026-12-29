// Additive NextGen Host API, enabled only with WORKNERVE_DSH_WORKBENCH_MODE=nextgen.
// The legacy R-101 workbench routes/mode stay untouched; authentication uses the
// same Connection.admit owner->synthetic subject A mapping and same-origin control.
import { createNextGenWorkspaceRuntime } from '@worknerve/core/structure';
import { parseStrictJson } from '@worknerve/contracts/delta';
import type { NextGenCalendarSubscription, NextGenViewer, NextGenViewerResult } from '@worknerve/contracts/nextgen';
import {
  admitOwner,
  attachAuthorizedSseStream,
  readJsonBoundedSafe
} from './enterprise-runtime/http-auth-middleware.ts';
import { createBuiltinCalendarSource } from './nextgen-calendar.ts';
import type { NativeTrial } from './native-agent.ts';
import { createNativeBindings } from './native-bindings.ts';
import { scheduleFeed } from './nextgen-schedule.ts';
import { buildR101SourceBaseline, buildBuiltinNextGenRevision, builtinNextGenRevisions, personalBaseline } from './nextgen-synthetic.ts';
import { verificationTrial } from './verification-trial.ts';
import { createTaskTrial } from './task-trial.ts';

type JsonObject = Record<string, unknown>;
const base = '/__worknerve_next';

// One small control envelope. Decode once, including across split UTF-8
// sequences, and reject duplicates before a command can be selected.
async function readControl(request: any, native: boolean): Promise<JsonObject | undefined> {
  const bytes = Buffer.alloc(1024);
  let size = 0;
  try {
    const input = request.iterator?.({ destroyOnReturn: false }) ?? request;
    for await (const chunk of input) {
      if (Buffer.byteLength(chunk) > bytes.length - size) {
        request.resume?.();
        return;
      }
      const value = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += value.copy(bytes, size);
    }
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, size));
    const parsed = parseStrictJson(text);
    if (!parsed.ok || !parsed.value || typeof parsed.value !== 'object' || Array.isArray(parsed.value)) return;
    const body = parsed.value as JsonObject;
    if (typeof body.action !== 'string' || !Object.hasOwn(body, 'action')) return;
    if (native && body.action === 'bindings') return body;
    if (body.action === 'report-schedule' && Object.keys(body).length === 4 && typeof body.receipt === 'string' &&
        Number.isSafeInteger(body.version) && typeof body.digest === 'string') return body;
    const seen = body.action === 'seen';
    if (seen && (!Object.hasOwn(body, 'receipt') || typeof body.receipt !== 'string')) return;
    if (Object.keys(body).length === (seen ? 2 : 1)) return body;
  } catch { /* unreadable or interrupted */ }
}

// Ordinary replays stay pinned. Trusted hosts may opt into system time.
// The short, deterministic rollover exercise uses the same authorized path.
function deadlineClock(mode?: string) {
  if (!mode) return;
  if (mode === 'system') return { kind: 'system' as const, now: Date.now };
  const start = Number(mode);
  if (!Number.isSafeInteger(start) || start <= 0) throw new Error('Invalid deadline exercise start');
  const firstMidnight = Date.parse('2026-12-19T16:00:00Z'); // 12/20 in Asia/Singapore
  return {
    kind: 'trial' as const,
    now() {
      const elapsed = Date.now() - start;
      if (elapsed < 45000) return firstMidnight - 1;
      return elapsed < 60000 ? firstMidnight : Date.parse('2026-12-20T16:00:00Z');
    }
  };
}

export async function registerNextGenRoutes(ctx: any, options: { trace: boolean; calendar?: NextGenCalendarSubscription; native?: NativeTrial; databasePath?: string }) {
  const mode = process.env.WORKNERVE_DSH_WORKBENCH_MODE === 'nextgen';
  if (!mode) return;
  const trace = options.trace;
  const url = process.env.WORKNERVE_DSH_NEXTGEN_R101_URL;
  const audit = process.env.WORKNERVE_DSH_NEXTGEN_R101_AUDIT;
  if (url !== undefined && audit !== undefined) throw new Error('Choose one synthetic schedule operation');
  const source = audit !== undefined ? scheduleFeed({ audit: JSON.parse(audit) }, trace)
    : url === undefined ? undefined : scheduleFeed(url, trace);
  const evaluationClock = source && deadlineClock(process.env.WORKNERVE_DSH_NEXTGEN_CLOCK);
  const databasePath = options.databasePath && options.databasePath.length > 0
    ? options.databasePath
    : process.env.WORKNERVE_DSH_NEXTGEN_DB && process.env.WORKNERVE_DSH_NEXTGEN_DB.length > 0
      ? process.env.WORKNERVE_DSH_NEXTGEN_DB
      : (process.env.DSH_HOME || process.env.TEMP || process.cwd()).replace(/[\\/]+$/, '') + (source ? '/worknerve-nextgen-source.sqlite' : '/worknerve-nextgen-workspace.sqlite');
  const cedar = options.native?.cedar;
  const handoff = options.native?.handoff;
  const personal = handoff ?? cedar;
  const github = options.native?.github;
  if (options.native?.verificationTrial && (github || personal || source || options.calendar))
    throw Error('Verification trial requires its own synthetic workspace');
  if (options.native?.taskTrial && (github || personal || source || options.native.verificationTrial || options.calendar))
    throw Error('Task trial requires its own synthetic workspace');
  const tasks = options.native?.taskTrial ? createTaskTrial() : undefined;
  const portfolio = options.native?.verificationTrial ? verificationTrial : buildBuiltinNextGenRevision;
  if (github && (personal || options.calendar || source || github.namespace !== options.native?.namespace ||
      !process.send || !process.connected || process.env.WORKNERVE_DSH_TRIAL_IPC !== '1' ||
      !process.env.WORKNERVE_DSH_NEXTGEN_DB)) throw Error('Isolated GitHub session required');
  if (personal && (!audit || options.calendar || (cedar && handoff) || personal.namespace !== options.native?.namespace ||
      !process.send || process.env.WORKNERVE_DSH_TRIAL_IPC !== '1')) throw new Error('Isolated trial required');
  const demoCalendar = github || handoff || options.calendar || cedar?.member === 'lin' ? undefined :
    createBuiltinCalendarSource(source ? 'schedule' : 'demo', cedar?.namespace);
  let runtime: ReturnType<typeof createNextGenWorkspaceRuntime> | undefined;
  let opening: Promise<ReturnType<typeof createNextGenWorkspaceRuntime>> | undefined;
  const streams = new Set<() => void>();
  let stopping = false;

  async function bootstrap(active: ReturnType<typeof createNextGenWorkspaceRuntime>, stillCurrent?: () => boolean) {
    if (github || !active.openView(active.subject)) return;
    const options = { expectedEpoch: active.meta().epoch, stillCurrent };
    if (active.meta().version === 0) {
      const initial = await active.ingest(active.adapter ? personalBaseline(active.adapter.design) :
        source ? buildR101SourceBaseline() : portfolio(1), options);
      if (initial.status !== 'ok') throw new Error('NextGen initial observation failed: ' + initial.status);
    } else if (tasks) {
      // A revoked profile cannot be opened on startup. Its local publishers
      // must resume from the authorized view on a later grant as well.
      const saved = active.query(active.subject, { kind: 'workspace' });
      if (saved.status !== 'ok' || !('snapshot' in saved)) throw Error('Task view unavailable');
      if (saved.snapshot.taskSources) tasks.restore(saved.snapshot.taskSources);
      else {
        const upgraded = await active.refreshTasks(undefined, options);
        if (upgraded.status !== 'ok') throw Error('Unverified task checkpoint');
        tasks.restore(upgraded.taskSources);
      }
    }
  }

  async function ensureRuntime() {
    if (stopping) throw new Error('NextGen stopped');
    if (runtime) return runtime;
    if (!opening) {
      opening = (async () => {
        const created = createNextGenWorkspaceRuntime({
          taskReaders: tasks?.readers,
          databasePath, github, calendar: options.calendar ?? (await demoCalendar)?.subscription,
          cedarTrial: cedar, handoffTrial: handoff, ...(evaluationClock ? { evaluationClock } : {}),
          ...source?.binding
        });
        try { await created.adapter?.resume(); await bootstrap(created); } catch (error) { created.close(); throw error; }
        if (stopping) { created.close(); throw new Error('NextGen stopped'); }
        runtime = created;
        source?.start(created);
        if (trace) console.log('WORKNERVE_NEXTGEN_READY version=' + String(created.meta().version) + ' sourceRevision=' + String(created.meta().sourceRevision));
        return created;
      })().finally(() => { opening = undefined; });
    }
    return opening;
  }

  async function dispose() {
    stopping = true;
    source?.stop();
    for (const close of [...streams]) { try { close(); } catch { /* release observers */ } }
    streams.clear();
    if (opening) { try { await opening; } catch { /* startup failure already reported */ } }
    const active = runtime; runtime = undefined;
    if (active) { try { active.close(); } catch { /* best-effort close */ } }
    if (trace) console.log('WORKNERVE_NEXTGEN_RELEASED');
  }
  ctx.effect(() => {
    // Windows child.kill bypasses normal effect disposal. Only the isolated
    // trial launcher supplies this parent channel. It can stop, never grant.
    const onMessage = (message: unknown) => {
      if (message !== 'WORKNERVE_TRIAL_CLOSE') return;
      void dispose().then(() => {
        if (process.connected) process.send?.('WORKNERVE_TRIAL_CLOSED', () => {});
      });
    };
    if (process.env.WORKNERVE_DSH_TRIAL_IPC === '1' && process.send) process.on('message', onMessage);
    return async () => {
      process.off('message', onMessage);
      await dispose();
    };
  });

  const notifications = new Set<() => void>();
  const notifyBindings = () => { for (const notify of notifications) notify(); };
  const native = options.native
    ? createNativeBindings(ctx, await ensureRuntime(), options.native, notifyBindings)
    : undefined;

  if (github) ctx.effect(() => {
    const listen = async (message: any) => {
      if (!message || message.type !== 'github-control' || !runtime?.github || stopping ||
          !['authorize','refresh','status','revoke'].includes(message.action) ||
          typeof message.id !== 'string' || !/^[a-f0-9-]{36}$/.test(message.id)) return;
      const before = runtime.openView(runtime.subject)?.generation;
      const result = await runtime.github.run(message.action).catch(() => 'unavailable');
      if (!runtime || stopping || !process.connected) return;
      if (before !== runtime.openView(runtime.subject)?.generation) native?.reset();
      process.send?.({ type:'github-status', id:message.id, result }, () => {});
    };
    const lost = () => { if (runtime?.github) runtime.github.revoke(); native?.reset(); };
    process.on('message', listen);
    process.once('disconnect', lost);
    return () => { process.off('message', listen); process.off('disconnect', lost); };
  });

  // Only the isolated launcher's inherited pipe can request lifecycle
  // operations. No Web route accepts a member, package, location or grant.
  let terminalEpoch = 0;
  if (personal) ctx.effect(() => {
    let tail = Promise.resolve();
    async function control(line: string) {
      const active = runtime;
      if (stopping || !active?.adapter || !personal?.available()) return { status: 'unavailable' };
      const before = active.openView(active.subject)?.generation;
      const result = await active.adapter.run(line);
      if (stopping || runtime !== active) return { status: 'unavailable' };
      const after = active.openView(active.subject)?.generation;
      if (before !== after) {
        native?.reset();
        source?.stop();
        if (after !== undefined) {
          // The schedule belongs to this execution generation. Calendar
          // consent has its own lifetime and must not cancel its baseline.
          const current = () => !stopping && runtime === active &&
            active.openView(active.subject)?.generation === after;
          try {
            await bootstrap(active, current);
            if (!current()) return { status: 'stale' };
            source?.start(active);
          } catch {
            if (current()) await active.adapter.run('disable');
            return { status: 'unavailable' };
          }
          if (result.status === 'ok') return active.adapter.run('status');
        }
      }
      return result;
    }
    const listen = (message: unknown) => {
      if (typeof message !== 'string' || !message.startsWith('adapter:')) return;
      const line = message.slice(8);
      // Keep pasted lines ordered through bootstrap, not just the SQLite
      // pointer change. A stop supersedes queued input immediately.
      const interrupt = line === 'disable' || line === 'revoke';
      const epoch = interrupt ? ++terminalEpoch : terminalEpoch;
      const respond = async () => {
        const result = epoch === terminalEpoch
          ? await control(line).catch(() => ({ status: 'unavailable' })) : { status: 'stale' };
        if (process.connected) process.send?.({ adapter: epoch === terminalEpoch ? result : { status: 'stale' } }, () => {});
      };
      if (interrupt) void respond();
      else tail = tail.then(respond);
    };
    process.on('message', listen);
    return () => { process.off('message', listen); };
  });

  const register = (path: string, handler: (request: any, response: any) => Promise<void> | void) => {
    ctx.effect(() => ctx.webServer.register({
      kind: 'exact', path,
      handler: async (request: any, response: any) => {
        try { await handler(request, response); } catch {
          if (!response.destroyed) response.writeHead(503).end();
        }
      }
    }));
  };
  const admit = (request: any) => admitOwner(ctx, request);
  function sameOrigin(request: any): boolean {
    const originHeader = request.headers?.origin;
    const host = request.headers?.host;
    if (typeof originHeader === 'string' && originHeader.length > 0) {
      return originHeader === 'http://' + host || originHeader === 'https://' + host;
    }
    return false;
  }
  function send(response: any, data: object, status = 200) {
    if (response.destroyed) return;
    response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store',
      ...(personal || github ? { 'X-WorkNerve-Control': 'terminal' } : {}) });
    response.end(JSON.stringify(data));
  }
  function selectorFromUrl(url: URL): any {
    const params = url.searchParams;
    const taskId = params.get('taskId');
    if (taskId !== null) {
      if (params.size === 1) return { kind: 'task', taskId };
      if (params.size === 3 && params.has('documentId') && params.has('digest'))
        return { kind: 'task-document', taskId, documentId: params.get('documentId'), digest: params.get('digest') };
      return { kind: 'invalid' };
    }
    const requirementId = url.searchParams.get('requirementId');
    if (requirementId !== null) {
      if (url.searchParams.size !== 1) return { kind: 'invalid' };
      return { kind: 'requirement', requirementId };
    }
    const objectId = url.searchParams.get('objectId');
    if (objectId !== null) {
      const rawDepth = url.searchParams.get('depth');
      if (url.searchParams.size !== (rawDepth === null ? 1 : 2)) return { kind: 'invalid' };
      return { kind: 'neighborhood', objectId, depth: rawDepth === null ? 1 : Number(rawDepth) };
    }
    const version = url.searchParams.get('version');
    if (version !== null && url.searchParams.size === 1) return { kind: 'workspace', version: Number(version) };
    return url.searchParams.size === 0 ? { kind: 'workspace' } : { kind: 'invalid' };
  }
  const statusFor = (reason: string) => reason === 'not-found' ? 404 : reason === 'invalid-query' ? 400
    : reason === 'basis-changed' || reason === 'schedule-quarantined' ? 409 : reason === 'budget-exceeded' ? 413 : 403;

  register(base + '/workspace', async (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { status: 'unavailable', reason: 'unauthorized' }, allowed.status);
    if (request.method !== 'GET') return send(response, { status: 'unavailable', reason: 'method-not-allowed' }, 405);
    const active = await ensureRuntime();
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    if (github && !admit(request).ok) return send(response,{ status:'unavailable' },403);
    const result = active.query(active.subject, selectorFromUrl(url));
    if (result.status === 'unavailable') return send(response, result, statusFor(result.reason));
    return send(response, result);
  });

  // Authenticated demo viewer binding for the personal default view. This is a
  // read-only presentation binding, not a business fact: it never enters the
  // source observation or workspace snapshot, and it is resolved only from the
  // same authorized snapshot read that the workspace route exposes. If that
  // read is unavailable (no grant, revoked, ...) the route answers with the
  // same status/reason and never reveals an identity on its own.
  const demoViewer: NextGenViewer = {
    personId: runtime?.adapter?.personId ?? 'P-ZHOU', binding: 'synthetic-demo', label: '合成演示身份',
    ...(demoCalendar && !personal ? { calendarSimulation: true } : {}),
    ...(native ? { nativeSession: true } : {})
  };
  register(base + '/viewer', async (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { status: 'unavailable', reason: 'unauthorized' } satisfies NextGenViewerResult, allowed.status);
    if (request.method !== 'GET') return send(response, { status: 'unavailable', reason: 'method-not-allowed' } satisfies NextGenViewerResult, 405);
    const active = await ensureRuntime();
    const result = active.query(active.subject, { kind: 'workspace' });
    if (result.status === 'unavailable') return send(response, result, statusFor(result.reason));
    if (github) {
      if (!admit(request).ok) return send(response,{ status:'unavailable' },403);
      return send(response,{ status:'ok', viewer:{ nativeSession:true } });
    }
    // Only assert the demo identity when the authorized snapshot really holds
    // that person; never return a personId that is absent from the snapshot.
    if (!('snapshot' in result)) return send(response, { status: 'unavailable' }, 503);
    const present = result.snapshot.people.some(person => person.id === demoViewer.personId);
    const viewer: NextGenViewer = active.adapter && result.snapshot.workCalendar
      ? { ...demoViewer, calendarSimulation: true } : demoViewer;
    return send(response, { status: 'ok', viewer: present ? viewer : null } satisfies NextGenViewerResult);
  });

  register(base + '/adapter-layers', async (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { status: 'unavailable', reason: 'unauthorized' }, allowed.status);
    if (request.method !== 'GET') return send(response, { status: 'unavailable', reason: 'method-not-allowed' }, 405);
    return send(response, { status: 'ok', enterpriseMode: false, layers: [] });
  });

  // Minimal authenticated mode discovery (contains zero business facts).
  register(base + '/mode', async (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { status: 'unavailable', reason: 'unauthorized' }, allowed.status);
    if (request.method !== 'GET') return send(response, { status: 'unavailable', reason: 'method-not-allowed' }, 405);
    const active = await ensureRuntime();
    return send(response, {
      status: 'ok',
      enterpriseMode: false,
      authorized: Boolean(active.openView(active.subject))
    });
  });

  // Authorized searchable business target list for DSH conversation `业务关联` dialog.
  register(base + '/bindable-targets', async (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { status: 'unavailable', reason: 'unauthorized' }, allowed.status);
    if (request.method !== 'GET') return send(response, { status: 'unavailable', reason: 'method-not-allowed' }, 405);
    const active = await ensureRuntime();
    if (!active.openView(active.subject)) {
      return send(response, { status: 'unavailable', reason: 'grant-required' }, 403);
    }
    if (native && 'listBindableTargets' in native && typeof (native as any).listBindableTargets === 'function') {
      const targets = (native as any).listBindableTargets();
      if (!targets) return send(response, { status: 'unavailable', reason: 'grant-required' }, 403);
      return send(response, { status: 'ok', targets });
    }
    const ws = active.query(active.subject, { kind: 'workspace' });
    if (ws.status !== 'ok' || !('snapshot' in ws)) {
      return send(response, { status: 'unavailable', reason: 'grant-required' }, 403);
    }
    const targets: Array<{ kind: 'requirement' | 'task'; id: string; requirementId: string; title: string; state: string; subtitle: string }> = [];
    for (const req of ws.snapshot.requirements) {
      targets.push({ kind: 'requirement', id: req.id, requirementId: req.id, title: req.title, state: req.lifecycle, subtitle: `计划 ${req.currentPlan}` });
      for (const phase of req.phases) {
        for (const task of phase.tasks) {
          targets.push({ kind: 'task', id: task.id, requirementId: req.id, title: task.title, state: task.state, subtitle: `${req.id} · ${phase.title}` });
        }
      }
    }
    return send(response, { status: 'ok', targets });
  });

  const readJsonBody = (request: any, maxBytes = 64 * 1024) => readJsonBoundedSafe(request, maxBytes);

  // Transparent preview of the exact `<worknerve-business-context>` automatically
  // injected into a bound DSH conversation on its next turn.
  register(base + '/context-preview', async (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { status: 'unavailable', reason: 'unauthorized' }, allowed.status);
    if (request.method !== 'GET') return send(response, { status: 'unavailable', reason: 'method-not-allowed' }, 405);
    const active = await ensureRuntime();
    if (!active.openView(active.subject)) {
      return send(response, { status: 'unavailable', reason: 'grant-required' }, 403);
    }
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const sessionId = url.searchParams.get('sessionId') ?? '';
    if (!sessionId || !native || !('previewContextForSession' in native)) {
      return send(response, { status: 'ok', bound: false, text: '' });
    }
    const built = (native as any).previewContextForSession(sessionId);
    return send(response, { status: 'ok', bound: Boolean(built), text: built?.text ?? '' });
  });

  // Native DSH right-sidebar `需求简要` structured data (bound brief OR explainable recognition suggestions).
  register(base + '/session-brief', async (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { status: 'unavailable', reason: 'unauthorized' }, allowed.status);
    if (request.method !== 'GET') return send(response, { status: 'unavailable', reason: 'method-not-allowed' }, 405);
    const active = await ensureRuntime();
    if (!active.openView(active.subject)) {
      return send(response, { status: 'unavailable', reason: 'grant-required' }, 403);
    }
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const sessionId = url.searchParams.get('sessionId') ?? '';
    if (!sessionId || !native || !('getSessionBrief' in native)) {
      return send(response, { status: 'ok', brief: null });
    }
    const brief = (native as any).getSessionBrief(sessionId) ?? null;
    return send(response, { status: 'ok', brief });
  });

  // Smart DSH workspace folder recognition when starting a conversation from the Workbench.
  register(base + '/suggest-workspace', async (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { status: 'unavailable', reason: 'unauthorized' }, allowed.status);
    if (request.method !== 'POST' || !sameOrigin(request)) return send(response, { status: 'unavailable', reason: 'forbidden' }, 403);
    const active = await ensureRuntime();
    if (!active.openView(active.subject)) {
      return send(response, { status: 'unavailable', reason: 'grant-required' }, 403);
    }
    const body = await readJsonBody(request);
    if (!body || !native || !('suggestWorkspace' in native)) {
      return send(response, { status: 'ok', matchedWorkspaceId: null, candidates: [] });
    }
    const workspaces = Array.isArray(body.workspaces)
      ? body.workspaces
          .filter((w: any) => w && typeof w.workspaceId === 'string')
          .map((w: any) => ({ workspaceId: w.workspaceId, title: String(w.title ?? w.workspaceId), ...(typeof w.cwd === 'string' ? { cwd: w.cwd } : {}) }))
      : [];
    const suggestion = (native as any).suggestWorkspace({
      ...(typeof body.requirementId === 'string' ? { requirementId: body.requirementId } : {}),
      ...(typeof body.taskId === 'string' ? { taskId: body.taskId } : {}),
      ...(typeof body.text === 'string' ? { text: body.text } : {}),
      workspaces
    });
    return send(response, { status: 'ok', ...suggestion });
  });

  // Register a short-lived pending auto-bind right before calling `ctx.uiWorkspace.startSession(workspaceId, ...)`.
  register(base + '/pending-bind', async (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { status: 'unavailable', reason: 'unauthorized' }, allowed.status);
    if (request.method !== 'POST' || !sameOrigin(request)) return send(response, { status: 'unavailable', reason: 'forbidden' }, 403);
    const active = await ensureRuntime();
    if (!active.openView(active.subject)) {
      return send(response, { status: 'unavailable', reason: 'grant-required' }, 403);
    }
    const body = await readJsonBody(request);
    if (!body || typeof body.workspaceId !== 'string' || !body.target || !native || !('registerPendingBind' in native)) {
      return send(response, { ok: false }, 400);
    }
    const ok = (native as any).registerPendingBind(body.workspaceId, body.target);
    return send(response, { ok }, ok ? 200 : 400);
  });

  // Claim a pending auto-bind as soon as the newly created DSH session mounts.
  register(base + '/claim-pending-bind', async (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { status: 'unavailable', reason: 'unauthorized' }, allowed.status);
    if (request.method !== 'POST' || !sameOrigin(request)) return send(response, { status: 'unavailable', reason: 'forbidden' }, 403);
    const active = await ensureRuntime();
    if (!active.openView(active.subject)) {
      return send(response, { status: 'unavailable', reason: 'grant-required' }, 403);
    }
    const body = await readJsonBody(request);
    if (!body || typeof body.workspaceId !== 'string' || typeof body.sessionId !== 'string' || !native || !('claimPendingBind' in native)) {
      return send(response, { ok: false }, 400);
    }
    const bound = await (native as any).claimPendingBind(body.workspaceId, body.sessionId);
    return send(response, { ok: true, bound });
  });

  // 1-click confirmed focus bind from right-sidebar recognition suggestion.
  register(base + '/quick-bind', async (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { status: 'unavailable', reason: 'unauthorized' }, allowed.status);
    if (request.method !== 'POST' || !sameOrigin(request)) return send(response, { status: 'unavailable', reason: 'forbidden' }, 403);
    const active = await ensureRuntime();
    if (!active.openView(active.subject)) {
      return send(response, { status: 'unavailable', reason: 'grant-required' }, 403);
    }
    const body = await readJsonBody(request);
    if (!body || typeof body.workspaceId !== 'string' || typeof body.sessionId !== 'string' || !body.target || !native || !('directQuickBind' in native)) {
      return send(response, { ok: false }, 400);
    }
    const ok = await (native as any).directQuickBind(body.workspaceId, body.sessionId, body.target);
    return send(response, { ok }, ok ? 200 : 400);
  });

  register(base + '/events', async (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { status: 'unavailable', reason: 'unauthorized' }, allowed.status);
    if (request.method !== 'GET') return send(response, { status: 'unavailable', reason: 'method-not-allowed' }, 405);
    const active = await ensureRuntime();
    const view = active.openView(active.subject);
    if (!view) return send(response, { status: 'unavailable', reason: 'grant-required' }, 403);
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const bindingsOnly = native && url.searchParams.size === 1 && url.searchParams.get('bindings') === '1';
    const selector = bindingsOnly ? { kind: 'workspace' } : selectorFromUrl(url);
    if (selector.kind !== 'workspace' || selector.version !== undefined)
      return send(response, { status: 'unavailable', reason: 'invalid-query' }, 400);

    let leaveSource: (() => unknown) | undefined;
    let handle: { cancel(): void; reassess(): void } | undefined;
    const notify = () => { stream.write('changed', {}); };
    const stream = attachAuthorizedSseStream({
      request,
      response,
      admit: () => admit(request).ok,
      currentGeneration: () => active.openView(active.subject)?.generation,
      pinnedGeneration: view.generation,
      isAuthorized: () => Boolean(active.openView(active.subject)),
      heartbeatMs: 4_000,
      onHeartbeat: () => { handle?.reassess(); },
      onClose: () => {
        notifications.delete(notify);
        leaveSource?.();
        try { handle?.cancel(); } catch { /* already closed */ }
      },
      registry: streams
    });
    if (bindingsOnly) notifications.add(notify);
    if (!stream.write('keepalive', {})) return;
    try {
      // Status is transport context only. Send it before the first snapshot
      // so no manual demo control can flash on a live source connection.
      if (!bindingsOnly) leaveSource = source?.subscribe(status => { stream.write('schedule', { status }); });
      handle = view.observe(selector, {
        onEvent(event: any) {
          if (stream.isClosed()) return;
          if (bindingsOnly && event.type !== 'closed') {
            if (event.type === 'snapshot' || event.type === 'invalidate') notify();
            return;
          }
          if (event.type === 'snapshot') {
            if (trace) console.log('WORKNERVE_NEXTGEN_SNAPSHOT version=' + String(event.snapshot.version));
            stream.write('snapshot', event as object);
          } else if (event.type === 'seen' || event.type === 'calendar' || event.type === 'outlook') {
            stream.write(event.type, event as object);
          } else if (event.type === 'invalidate') {
            if (trace) console.log('WORKNERVE_NEXTGEN_INVALIDATE version=' + String(event.version));
            stream.write('invalidate', event as object);
          } else if (event.type === 'closed') {
            if (trace) console.log('WORKNERVE_NEXTGEN_OBSERVER_CLOSED reason=' + event.reason);
            stream.write('closed', event as object);
          }
        }
      });
    } catch {
      stream.close();
    }
  });

  register(base + '/control', async (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { status: 'unavailable', reason: 'unauthorized' }, allowed.status);
    if (request.method !== 'POST' || !sameOrigin(request)) return send(response, { ok: false, result: { status: 'forbidden' } }, 403);
    const active = runtime ?? await ensureRuntime();
    const command = active.beginControl();
    const denied = () => { if (!response.writableEnded) send(response, { ok: false }, 403); };
    const current = (guard = command) => !stopping && active === runtime && guard.current()
      && !request.aborted && !request.signal?.aborted && request.complete !== false
      && (!request.destroyed || request.complete === true)
      && !request.socket?.destroyed && !response.destroyed && !response.writableEnded
      && sameOrigin(request) && admit(request).ok;
    const body = await readControl(request, !!native);
    if (!current()) return denied();
    if (!body) return send(response, { ok: false, result: { status: 'invalid' } }, 400);
    const { action } = body;
    const { view } = command;
    try {
      if (action === 'bindings' && native) {
        if (!view) return denied();
        const result = await native.handle(body, current);
        if (!current() || !result) return denied();
        return send(response, { ok: true, ...result });
      }
      if (github && action !== 'revoke') return denied();
      if (cedar?.scheduleReview && action !== 'revoke' && action !== 'seen' && action !== 'report-schedule' &&
          action !== 'calendar-next') return denied();
      if (action === 'report-schedule') {
        if (!view || !cedar?.scheduleReview) return denied();
        const ok = typeof body.version === 'number' && typeof body.digest === 'string' &&
          typeof body.receipt === 'string' && view.reportSchedule(body.version, body.digest, body.receipt);
        return send(response, { ok }, ok ? 200 : 409);
      }
      if (action === 'seen') {
        if (!view) return denied();
        if (typeof body.receipt !== 'string' || !view.markSeen(body.receipt)) return send(response, { ok: false }, 400);
        return send(response, { ok: true });
      }
      if (action === 'calendar-next') {
        if (!view) return denied();
        if (active.adapter && !active.adapter.calendarEnabled()) return denied();
        if (!demoCalendar) return send(response, { ok: false, result: { status: 'independent-source' } }, 409);
        const demo = await demoCalendar;
        if (!current()) return denied();
        await demo.notify();
        if (!current()) return denied();
        const result = view.query({ kind: 'workspace' });
        if (result.status !== 'ok' || !('snapshot' in result)) return send(response, { ok: false }, 403);
        const calendar = result.snapshot.workCalendar;
        return send(response, { ok: calendar?.state === 'current', sequence: calendar?.sequence });
      }
      if (tasks && typeof action === 'string' && (action === 'next' || action.startsWith('task-'))) {
        if (!view) return denied();
        let unit;
        try { unit = tasks.publish(action); }
        catch { return send(response, { ok: false, result: { status: 'invalid' } }, 400); }
        const result = await active.refreshTasks(unit, { expectedEpoch: active.meta().epoch, stillCurrent: current,
          signal: request.signal });
        if (!current()) return denied();
        return send(response, { ok: result.status === 'ok', result });
      }
      if (action === 'next') {
        if (!view) return denied();
        if (source) return send(response, { ok: false, result: { status: 'independent-source' } }, 409);
        const prior = active.meta().sourceRevision;
        const target = builtinNextGenRevisions.find(revision => revision > prior);
        if (target === undefined) return send(response, { ok: false, result: { status: 'up-to-date', version: active.meta().version } });
        const result = await active.ingest(portfolio(target),
          { expectedEpoch: active.meta().epoch, stillCurrent: current });
        if (!current()) return denied();
        if (trace) console.log('WORKNERVE_NEXTGEN_SOURCE_APPLY revision=' + String(target) + ' status=' + result.status);
        return send(response, { ok: result.status === 'ok', result });
      }
      if (action === 'revoke') {
        terminalEpoch++;
        const result = active.revoke(active.subject);
        native?.reset();
        source?.stop();
        if (trace) console.log('WORKNERVE_NEXTGEN_REVOKE ' + result.status);
        return send(response, { ok: result.status === 'ok', result });
      }
      if (action === 'grant') {
        if (personal) return denied();
        const result = active.grant('A');
        if (result.status === 'ok') {
          const granted = active.beginControl();
          if (granted.view?.generation !== result.authGeneration || !current(granted)) return denied();
          await bootstrap(active, () => current(granted));
          if (!current(granted)) return denied();
          source?.start(active);
        }
        if (trace) console.log('WORKNERVE_NEXTGEN_GRANT ' + result.status);
        return send(response, { ok: result.status === 'ok', result });
      }
      return send(response, { ok: false, result: { status: 'invalid' } });
    } catch { return send(response, { ok: false, result: { status: 'unavailable' } }, 500); }
  });

  console.log('WORKNERVE_NEXTGEN_HOST_MODE nextgen');
}
