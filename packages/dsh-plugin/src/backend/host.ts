import { createManagedWorkNerveRuntime } from '@worknerve/core/structure';
import type { NextGenCalendarSubscription } from '@worknerve/contracts/nextgen';
import type { ViewSnapshotHandle } from '@worknerve/contracts/view';
import {
  createBuiltinSyntheticRequirementsSource,
  createHttpSyntheticRequirementsSource,
  readRequirementReadUnit,
  sourceCommandIdentity
} from './synthetic-source.ts';
import type { EnterpriseWorkbenchBridge } from './enterprise-workshop-host.ts';
import type { NativeTrial } from './native-agent.ts';
import { registerNextGenRoutes } from './nextgen-host.ts';

// Formal DSH Host entry for the WorkNerve synthetic requirements workbench.
// The installed DSH Web Host loads this module through the Loader; every HTTP
// route is admitted by Connection (authenticated Web peer) and reads the real
// managed R-101 runtime with a persistent synthetic SQLite/WAL database.
// No client-asserted subject, fixture port or unauthenticated local route exists.

export const name = 'worknerve-workbench';
// DSH 0.3.0-rc.2 (Cordis 4.2.0) resolves connection.admit through the
// authentication service, so it must be injected explicitly.
export const inject = ['connection', 'connection.authentication', 'loader', 'webServer'];

type JsonObject = Record<string, unknown>;
type ManagedRuntime = ReturnType<typeof createManagedWorkNerveRuntime>;
type View = ReturnType<ManagedRuntime['openView']>;

const capability = 'workbench.timeline.read';
const basePath = '/__worknerve_workbench';

function databasePath(): string {
  const configured = process.env.WORKNERVE_DSH_WORKBENCH_DB;
  if (typeof configured === 'string' && configured.length > 0) return configured;
  // DSH_HOME always exists for an installed Host; the R-101 owner creates the
  // SQLite file itself. This is synthetic local data, never an enterprise DB.
  const home = process.env.DSH_HOME || process.env.TEMP || process.cwd();
  return home.replace(/[\\/]+$/, '') + '/worknerve-workbench-r101.sqlite';
}

async function readJson(request: any): Promise<JsonObject> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as JsonObject : {};
  } catch {
    return {};
  }
}

// Only trusted code can supply a reader. DSH configuration and request
// parameters are never treated as adapter instances.
export { subscribeICalendar } from './icalendar.ts';
export function withCalendarSubscription(calendar: NextGenCalendarSubscription) {
  if (calendar?.subject !== 'A' || typeof calendar.read !== 'function' || typeof calendar.watch !== 'function')
    throw new TypeError('Expected a subscription for the synthetic workspace');
  return { name, inject: [...inject], apply: (ctx: any) => install(ctx, calendar) };
}

// Only the isolated trial launcher supplies this in-process controlled sink.
export function withNativeSessions(native: NativeTrial) {
  if (!native?.namespace || !native.available()) throw new TypeError('Missing native trial identity');
  return {
    name, inject: [...inject, 'agentLoop', 'agents', 'sessions', 'tools', 'sessionPersistence', 'workspaceRegistry', 'llm'],
    apply: (ctx: any) => install(ctx, undefined, native)
  };
}

export function apply(ctx: any) {
  return install(ctx);
}

export async function installWorkbenchWithEnterprise(
  ctx: any,
  enterprise: EnterpriseWorkbenchBridge,
  options?: Readonly<{ databasePath?: string }>
) {
  const trace = process.env.WORKNERVE_DSH_WORKBENCH_TRACE === '1';
  await registerNextGenRoutes(ctx, { trace, enterprise, ...(options?.databasePath ? { databasePath: options.databasePath } : {}) });
  console.log('WORKNERVE_DSH_WORKBENCH_READY');
}

async function install(ctx: any, calendar?: NextGenCalendarSubscription, native?: NativeTrial) {
  const trace = process.env.WORKNERVE_DSH_WORKBENCH_TRACE === '1';
  if (native?.cedar || native?.handoff || native?.github) {
    // This profile has one authenticated, managed reader. Do not install the
    // unrelated, auto-granted legacy demonstration or its control routes.
    await registerNextGenRoutes(ctx, { trace, native });
    console.log('WORKNERVE_DSH_WORKBENCH_READY');
    return;
  }
  const syntheticSourceUrl = process.env.WORKNERVE_DSH_SYNTHETIC_SOURCE_URL;
  const externalSourceConfigured = typeof syntheticSourceUrl === 'string' && syntheticSourceUrl.length > 0;
  const syntheticPollMs = (() => {
    // Background polling applies ONLY to an independent external synthetic
    // source. Without an external URL the built-in provider stays manual-demo
    // only and is never polled. 0 explicitly keeps external sources manual too.
    if (!externalSourceConfigured) return 0;
    const raw = process.env.WORKNERVE_DSH_SYNTHETIC_SOURCE_POLL_MS;
    if (raw === undefined || raw.trim() === '') return 1500;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0) return 1500;
    return Math.floor(parsed);
  })();
  if (process.env.WORKNERVE_DSH_WORKBENCH_MODE === 'nextgen' &&
      (process.env.WORKNERVE_DSH_NEXTGEN_R101_URL !== undefined ||
       process.env.WORKNERVE_DSH_NEXTGEN_R101_AUDIT !== undefined) && externalSourceConfigured)
    throw new Error('Choose one synthetic schedule reader');
  const dbPath = databasePath();
  let runtime: ManagedRuntime | undefined;
  let views = new Map<string, View>();
  let sourceSyncInFlight: Promise<SourceSyncOutcome> | undefined;
  let pollTimer: ReturnType<typeof setTimeout> | undefined;
  let pollStopping = false;
  let pollFailures = 0;
  const sourceStatus = {
    mode: externalSourceConfigured ? (syntheticPollMs > 0 ? 'external-poll' : 'external-manual') : 'builtin-manual',
    pollMs: syntheticPollMs,
    lastTrigger: 'none',
    lastStatus: 'idle',
    consecutiveFailures: 0
  };

  type SourceSyncOutcome =
    | Readonly<{ ok: true; result: any; source: Readonly<{ name: string; pages: number }> }>
    | Readonly<{ ok: false; result: any; source?: Readonly<{ name: string; pages?: number }> }>;

  async function runSourceSync(trigger: 'manual' | 'poll'): Promise<SourceSyncOutcome> {
    const active = currentRuntime();
    if (!active) return { ok: false, result: { status: 'unavailable' } };
    const store = active.r101();
    if (!store) return { ok: false, result: { status: 'unavailable' } };
    let reader;
    if (trigger === 'poll' || externalSourceConfigured) {
      if (!externalSourceConfigured) return { ok: false, result: { status: 'unavailable' } };
      reader = createHttpSyntheticRequirementsSource(syntheticSourceUrl as string);
    } else {
      // Built-in synthetic provider: manual demo only. The Host alone chooses
      // the next observation from the current committed schedule; the browser
      // supplies no date, read-unit, SQL or command material.
      const current = store.read({ subject: 'A', requirementId: 'R-101' });
      if ('status' in current) return { ok: false, result: { status: 'unavailable' } };
      const next = current.current === '2026-12-18'
        ? { date: '2026-12-20', occurredAt: '2026-12-15T02:30:00Z', revision: 7 }
        : current.current === '2026-12-20'
          ? { date: '2026-12-22', occurredAt: '2026-12-15T06:45:00Z', revision: 8 }
          : current.current === '2026-12-22'
            ? { date: '2026-12-24', occurredAt: '2026-12-16T02:30:00Z', revision: 9 }
            : current.current === '2026-12-24'
              ? { date: '2026-12-26', occurredAt: '2026-12-16T06:45:00Z', revision: 10 }
              : undefined;
      if (!next) return { ok: false, result: { status: 'invalid' } };
      reader = createBuiltinSyntheticRequirementsSource(next);
    }
    const mapped = await readRequirementReadUnit(reader);
    if (mapped.status !== 'ok') {
      if (trace) console.log('WORKNERVE_DSH_SOURCE_READUNIT ' + reader.name + ' ' + mapped.status);
      return { ok: false, result: { status: mapped.status }, source: { name: reader.name } };
    }
    const firstPage = mapped.pages[0] as Record<string, any>;
    const occurrence = firstPage?.occurrence ?? {};
    // Content-addressed trusted identity over canonical read-unit pages:
    // survives restarts and makes retries/reordered resends exact replays.
    const { command, digest } = await sourceCommandIdentity(mapped.pages);
    const result = store.applyReadUnit({
      command, digest, expectedEpoch: 1, subject: 'A', requirementId: 'R-101',
      readUnit: mapped as any
    });
    if (trace) {
      console.log([
        'WORKNERVE_DSH_SOURCE_READUNIT', reader.name,
        String(firstPage?.plannedDate ?? 'unknown'),
        String(occurrence.occurredAt ?? 'unknown'),
        String(occurrence.basis?.id ?? 'none'),
        result.status
      ].join(' '));
    }
    return {
      ok: result.status === 'ok', result,
      source: { name: reader.name, pages: mapped.pages.length }
    };
  }

  // Single-flight shared by background polling and manual control: concurrent
  // triggers await the same one source read/commit instead of overlapping.
  function requestSourceSync(trigger: 'manual' | 'poll'): Promise<SourceSyncOutcome> {
    if (sourceSyncInFlight) return sourceSyncInFlight;
    const inFlight = runSourceSync(trigger)
      .catch((): SourceSyncOutcome => ({ ok: false, result: { status: 'unavailable' } }))
      .finally(() => {
        if (sourceSyncInFlight === inFlight) sourceSyncInFlight = undefined;
      });
    sourceSyncInFlight = inFlight;
    sourceStatus.lastTrigger = trigger;
    return inFlight;
  }

  async function schedulePollCycle(): Promise<void> {
    if (pollStopping || syntheticPollMs <= 0 || !externalSourceConfigured) return;
    const outcome = await requestSourceSync('poll');
    if (pollStopping) return;
    sourceStatus.lastStatus = outcome.result?.status ?? (outcome.ok ? 'ok' : 'unavailable');
    pollFailures = outcome.ok ? 0 : Math.min(pollFailures + 1, 8);
    sourceStatus.consecutiveFailures = pollFailures;
    const maxDelay = Math.max(syntheticPollMs * 8, 1000);
    const delay = outcome.ok
      ? syntheticPollMs
      : Math.min(syntheticPollMs * Math.pow(2, pollFailures), maxDelay);
    if (trace) {
      console.log('WORKNERVE_DSH_SOURCE_POLL ' + (outcome.ok ? 'ok' : 'retry') +
        ' status=' + String(sourceStatus.lastStatus) + ' failures=' + pollFailures + ' delayMs=' + delay);
    }
    pollTimer = setTimeout(() => {
      pollTimer = undefined;
      if (!pollStopping) void schedulePollCycle();
    }, delay);
  }

  function currentRuntime(): ManagedRuntime | undefined {
    return runtime;
  }

  function getView(subject: string): View | undefined {
    const existing = views.get(subject);
    if (existing) return existing;
    const active = currentRuntime();
    if (!active) return undefined;
    const created = active.openView(subject);
    if (created) views.set(subject, created);
    return created;
  }

  function retireViews() {
    views = new Map();
  }

  const streams = new Set<() => void>();

  async function openRuntime(): Promise<ManagedRuntime> {
    const next = createManagedWorkNerveRuntime({ r101DatabasePath: dbPath });
    const started = await next.start();
    if (started !== 'started') {
      try { await next.close(); } catch { /* preserve startup failure */ }
      throw new Error('WorkNerve managed R-101 runtime did not start');
    }
    return next;
  }

  runtime = await openRuntime();

  ctx.effect(() => async () => {
    pollStopping = true;
    if (pollTimer !== undefined) {
      clearTimeout(pollTimer);
      pollTimer = undefined;
    }
    // Wait for a bounded in-flight source read/commit (HTTP reader has a 5s
    // timeout) before closing runtime, so no timer/fetch outlives the plugin.
    if (sourceSyncInFlight) {
      try { await sourceSyncInFlight; } catch { /* in-flight already bounded */ }
    }
    for (const close of [...streams]) {
      try { close(); } catch { /* release observers */ }
    }
    streams.clear();
    retireViews();
    const active = runtime;
    runtime = undefined;
    if (active) {
      try { await active.close(); } catch { /* best-effort synthetic cleanup */ }
    }
    console.log('WORKNERVE_DSH_WORKBENCH_RELEASED');
  });

  const register = (path: string, handler: (request: any, response: any) => Promise<void> | void) => {
    ctx.effect(() => ctx.webServer.register({
      kind: 'exact',
      path,
      handler: async (request: any, response: any) => {
        try { await handler(request, response); } catch {
          if (!response.destroyed) response.writeHead(503).end();
        }
      }
    }));
  };

  function admit(request: any): Readonly<{ ok: true }> | Readonly<{ ok: false; status: number }> {
    try {
      const admission = ctx.connection.admit(request);
      if ('rejection' in admission || !admission.peer) {
        return { ok: false, status: typeof admission.rejection === 'number' ? admission.rejection : 403 };
      }
      // Authenticated DSH Web owner is the only synthetic WorkNerve subject.
      // Any other/unknown principal is not mapped to a readable requirement.
      const principal = admission.peer.principal;
      if (!principal || principal.kind !== 'owner') return { ok: false, status: 403 };
      return { ok: true };
    } catch {
      return { ok: false, status: 401 };
    }
  }

  function sameOrigin(request: any): boolean {
    const originHeader = request.headers?.origin;
    if (typeof originHeader !== 'string' || originHeader.length === 0) return false;
    const host = request.headers?.host;
    return originHeader === 'http://' + host || originHeader === 'https://' + host;
  }

  function send(response: any, data: object, status = 200) {
    if (response.destroyed) return;
    response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify(data));
  }

  const unavailable = Object.freeze({ status: 'unavailable' as const });

  register(basePath + '/timeline', async (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, unavailable, allowed.status);
    if (request.method !== 'GET') return send(response, unavailable, 405);
    const active = currentRuntime();
    if (!active) return send(response, unavailable, 503);
    const view = getView('A');
    if (!view) return send(response, unavailable);
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const requirementId = url.searchParams.get('id') || undefined;
    const continuation = url.searchParams.get('continuation') || undefined;
    const scope = url.searchParams.get('scope') === 'completed' ? 'completed' : 'active';
    const controller = new AbortController();
    response.once('close', () => controller.abort());
    const queryRequest = requirementId !== undefined
      ? { capability, requirementId }
      : {
          capability,
          ...(scope === 'completed' ? { lifecycle: 'completed' as const } : {}),
          pageSize: 50,
          maxItems: 500,
          ...(continuation === undefined ? {} : { continuation })
        };
    const result = await view.query(queryRequest as Parameters<typeof view.query>[0], controller.signal);
    return send(response, result as object);
  });

  register(basePath + '/events', async (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, unavailable, allowed.status);
    if (request.method !== 'GET') return send(response, unavailable, 405);
    const active = currentRuntime();
    const view = getView('A');
    if (!active || !view) return send(response, unavailable, 503);
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const scope = url.searchParams.get('scope') === 'completed' ? 'completed' : 'active';
    response.writeHead(200, {
      'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive'
    });
    response.write(': connected\n\n');
    let ended = false;
    let handle: ViewSnapshotHandle | undefined;
    const end = (event: string, data: object) => {
      if (ended || response.destroyed) return;
      ended = true;
      response.end('event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n');
    };
    const close = () => {
      ended = true;
      try { handle?.cancel(); } catch { /* already closed */ }
      if (!response.destroyed) response.end();
    };
    streams.add(close);
    try {
      if (typeof view.observe !== 'function') {
        end('closed', { type: 'closed', incarnation: 0, reason: 'unsupported' });
        return;
      }
      handle = view.observe({
        capability,
        ...(scope === 'completed' ? { lifecycle: 'completed' as const } : {})
      }, {
        onEvent(event) {
          if (ended || response.destroyed) return;
          if (event.type === 'snapshot') {
            if (trace) console.log('WORKNERVE_DSH_SNAPSHOT ' + event.snapshot.basis.version);
            response.write('event: snapshot\ndata: ' + JSON.stringify(event) + '\n\n');
          } else if (event.type === 'invalidate') {
            if (trace) console.log('WORKNERVE_DSH_INVALIDATE ' + event.reason);
            response.write('event: invalidate\ndata: ' + JSON.stringify(event) + '\n\n');
          }
        },
        onClosed(closed) {
          if (trace) console.log('WORKNERVE_DSH_OBSERVER_CLOSED ' + closed.reason);
          end('closed', closed);
        }
      });
    } catch {
      end('closed', { type: 'closed', incarnation: 0, reason: 'error' });
    }
    response.once('close', () => {
      ended = true;
      streams.delete(close);
      try { handle?.cancel(); } catch { /* already closed */ }
    });
  });

  register(basePath + '/control', async (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, unavailable, allowed.status);
    if (request.method !== 'POST' || !sameOrigin(request)) return send(response, unavailable, 403);
    const active = currentRuntime();
    if (!active) return send(response, unavailable, 503);
    const store = active.r101();
    if (!store) return send(response, unavailable, 503);
    const body = await readJson(request);
    const action = String(body.action ?? '');
    const payload = (body.payload && typeof body.payload === 'object' ? body.payload : {}) as JsonObject;
    try {
      if (action === 'reschedule') {
        // Shared single-flight with background polling: a manual trigger while
        // a poll is in flight joins that one source read/commit instead of
        // reading or committing twice. The Host alone chooses the source.
        const outcome = await requestSourceSync('manual');
        return send(response, outcome);
      }
      if (action === 'revoke') {
        const result = store.revoke('A');
        if (trace) console.log('WORKNERVE_DSH_SYNTHETIC_REVOKE ' + result.status);
        retireViews();
        return send(response, { ok: result.status === 'ok', result });
      }
      if (action === 'grant') {
        const result = store.grant('A');
        if (trace) console.log('WORKNERVE_DSH_SYNTHETIC_GRANT ' + result.status);
        retireViews();
        return send(response, { ok: result.status === 'ok', result });
      }
      return send(response, { ok: false, result: { status: 'invalid' } });
    } catch {
      return send(response, unavailable, 500);
    }
  });

  console.log('WORKNERVE_DSH_WORKBENCH_READY');
  // Additive NextGen Workspace Host API; registered only in nextgen mode so the
  // default R-101 workbench routes/state/DB remain byte-for-byte untouched.
  await registerNextGenRoutes(ctx, { trace, calendar, native });
  if (trace) {
    console.log('WORKNERVE_DSH_SOURCE_POLL_CONFIG mode=' + sourceStatus.mode + ' pollMs=' + syntheticPollMs);
  }
  if (externalSourceConfigured && syntheticPollMs > 0 && !pollStopping) {
    pollTimer = setTimeout(() => {
      pollTimer = undefined;
      if (!pollStopping) void schedulePollCycle();
    }, syntheticPollMs);
  }
}
