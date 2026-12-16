import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { createManagedBackendRuntime } from '@worknerve/dsh-plugin/backend';
import type { MarkSeenCommand } from '@worknerve/contracts/view';
import { timelineFixture } from '../../fixtures/timeline.mjs';
import {
  E2, OBSERVATIONS_CAPABILITY, REQUIREMENT, RISK_CAPABILITY, RISK_REQUIREMENT, TIMELINE_CAPABILITY,
  applyReschedule, seedSeenSlice
} from '../../fixtures/seen-surfaces.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const unavailable = { status: 'unavailable' } as const;
const origin = 'http://127.0.0.1:4177';

async function readBody(request: any): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function fixtureBridge(): Plugin {
  let closeFixture: (() => Promise<'closed' | 'unavailable'>) | undefined;
  return {
    name: 'worknerve-public-fixture',
    apply: 'serve',
    async configureServer(server) {
      const fixture = timelineFixture();
      let runtime = createManagedBackendRuntime({ ports: fixture.ports, businessTimeZone: 'Asia/Singapore' });
      if (await runtime.start() !== 'started') throw new Error('Could not start the public browser fixture');
      let available = true;
      // A browser session keeps one authorized ViewClient handle per subject
      // so timeline continuation tokens live in that handle's bounded pager.
      // Reset/world/revoke/grant/close retire the old handles (a real consumer
      // needs a fresh handle after revocation or re-grant).
      let views = new Map<string, ReturnType<typeof runtime.openView>>();
      const getView = (subject: string) => {
        const existing = views.get(subject);
        if (existing) return existing;
        const created = runtime.openView(subject);
        if (created) views.set(subject, created);
        return created;
      };
      const retireViews = () => { views = new Map(); };
      closeFixture = () => runtime.close();

      server.middlewares.use((request, response, next) => {
        const url = new URL(request.url ?? '/', 'http://127.0.0.1');
        if (!url.pathname.startsWith('/fixture/')) return next();
        response.setHeader('Cache-Control', 'no-store');
        const send = (data: object, status = 200) => {
          if (response.destroyed) return;
          response.writeHead(status, { 'Content-Type': 'application/json' });
          response.end(JSON.stringify(data));
        };
        const sameOrigin = request.headers.origin === origin || request.headers.origin === 'http://' + request.headers.host;

        if (url.pathname === '/fixture/control') {
          if (request.method !== 'POST' || !sameOrigin) return send(unavailable, 403);
          void readBody(request).then(async body => {
            const action = String(body.action ?? '');
            if (action === 'reset' && !available) {
              // A previous test may have explicitly closed the synthetic data
              // source. Reset starts a fresh authorized runtime on the same
              // public fixture snapshot so tests remain isolated.
              runtime = createManagedBackendRuntime({ ports: fixture.ports, businessTimeZone: 'Asia/Singapore' });
              if (await runtime.start() !== 'started') return send(unavailable, 503);
              available = true;
            }
            if (action === 'reset' || action === 'world' || action === 'revoke' || action === 'grant') {
              retireViews();
            }
            const result = fixture.control(action, body.payload ?? {});
            send(result);
          }, () => send(unavailable, 400));
          return;
        }

        if (url.pathname === '/fixture/close') {
          if (request.method !== 'POST' || !sameOrigin) {
            return send(unavailable, 403);
          }
          available = false;
          retireViews();
          void runtime.close().then(() => send(unavailable));
          return;
        }

        const subject = url.searchParams.get('subject');
        if (request.method !== 'GET' || (subject !== 'A' && subject !== 'B')) {
          return send(unavailable, 400);
        }
        const view = getView(subject);
        if (!view) return send(unavailable);

        if (url.pathname === '/fixture/events') {
          response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
          if (!available) return response.end('event: closed\ndata: {}\n\n');
          response.write(': connected\n\n');
          let closed = false;
          const end = (event: string) => {
            if (closed) return;
            closed = true;
            if (!response.destroyed) response.end('event: ' + event + '\ndata: {}\n\n');
          };
          const unsubscribe = fixture.subscribe((message: any) => {
            if (closed || response.destroyed) return;
            if (message?.subject !== undefined && message.subject !== subject) return;
            if (message.type === 'revoked' || message.type === 'changed') {
              response.write('event: ' + message.type + '\ndata: {}\n\n');
            }
          });
          const unsubscribeClose = view.onClose(() => end('closed'));
          response.once('close', () => {
            closed = true;
            unsubscribe();
            unsubscribeClose();
          });
          return;
        }

        if (url.pathname !== '/fixture/query') return send(unavailable, 404);
        const controller = new AbortController();
        response.once('close', () => controller.abort());
        const requirementId = url.searchParams.get('id') || undefined;
        const capability = url.searchParams.get('capability');
        let query;
        if (capability === 'requirements.read') {
          query = view.query({ capability: 'requirements.read', requirementId }, controller.signal);
        } else if (requirementId !== undefined) {
          // Single-requirement timeline detail stays unpaged.
          query = view.query({
            capability: 'workbench.timeline.read', requirementId
          } as Parameters<typeof view.query>[0], controller.signal);
        } else if (request.headers['x-worknerve-timeline-unpaged'] === '1') {
          // Background authorized-baseline probe: legacy unpaged read so it
          // never mints/evicts a continuation token in the session pager.
          query = view.query({
            capability: 'workbench.timeline.read',
            ...(url.searchParams.get('scope') === 'completed' ? { lifecycle: 'completed' as const } : {})
          } as Parameters<typeof view.query>[0], controller.signal);
        } else {
          // Browser timeline list always uses the bounded continuation
          // contract. Defaults mirror the UI/harness page size and total budget;
          // continuation is the opaque token previously returned by the server.
          const rawPageSize = Number(url.searchParams.get('pageSize'));
          const rawMaxItems = Number(url.searchParams.get('maxItems'));
          const pageSize = Number.isSafeInteger(rawPageSize) && rawPageSize >= 1 ? rawPageSize : 50;
          const maxItems = Number.isSafeInteger(rawMaxItems) && rawMaxItems >= 1 ? rawMaxItems : 500;
          const continuation = url.searchParams.get('continuation') || undefined;
          query = view.query({
            capability: 'workbench.timeline.read',
            ...(url.searchParams.get('scope') === 'completed' ? { lifecycle: 'completed' as const } : {}),
            pageSize,
            maxItems,
            ...(continuation === undefined ? {} : { continuation })
          } as Parameters<typeof view.query>[0], controller.signal);
        }
        void query.then(send, () => send(unavailable));
      });
    },
    async closeBundle() {
      if (await closeFixture?.() === 'unavailable') throw new Error('Could not close the public browser fixture');
    }
  };
}

// #70 synthetic bridge for the personal seen slice. Unlike the timeline
// harness above (fixture ports), this one runs the real managed runtime with
// the real #49 R-101 SQLite owner and #66/#67 REQ-050 SQLite owner on temporary
// synthetic databases. It never touches real enterprise data or credentials.
function personalBridge(): Plugin {
  let runtime: ReturnType<typeof createManagedBackendRuntime> | undefined;
  let tempRoot: string | undefined;
  let paths: { r101: string; req050: string } | undefined;
  let secondEventPublished = false;
  const listeners = new Set<(message: { type: 'changed' | 'revoked'; subject?: 'A' | 'B' }) => void>();

  function emit(message: { type: 'changed' | 'revoked'; subject?: 'A' | 'B' }) {
    for (const listener of [...listeners]) {
      try { listener(message); } catch { /* One fixture listener cannot block others. */ }
    }
  }
  async function openRuntime(target: { r101: string; req050: string }) {
    const next = createManagedBackendRuntime({
      r101DatabasePath: target.r101,
      req050DatabasePath: target.req050
    });
    if (await next.start() !== 'started') throw new Error('Could not start the personal seen fixture runtime');
    return next;
  }
  async function reset() {
    if (runtime) {
      try { await runtime.close(); } catch { /* Recreate the synthetic fixture regardless. */ }
      runtime = undefined;
    }
    if (tempRoot) {
      try { rmSync(tempRoot, { recursive: true, force: true, maxRetries: 3 }); } catch { /* Windows handle release */ }
    }
    tempRoot = mkdtempSync(join(tmpdir(), 'worknerve-browser-seen-'));
    paths = { r101: join(tempRoot, 'r101.sqlite'), req050: join(tempRoot, 'req050.sqlite') };
    runtime = await openRuntime(paths);
    seedSeenSlice(runtime);
    secondEventPublished = false;
  }
  async function shutdown() {
    if (runtime) {
      try { await runtime.close(); } catch { /* Best-effort synthetic fixture cleanup. */ }
      runtime = undefined;
    }
    if (tempRoot) {
      try { rmSync(tempRoot, { recursive: true, force: true, maxRetries: 3 }); } catch { /* Windows handle release */ }
      tempRoot = undefined;
    }
  }
  return {
    name: 'worknerve-personal-seen-fixture',
    apply: 'serve',
    async configureServer(server) {
      await reset();
      server.httpServer?.once('close', () => { void shutdown(); });
      server.middlewares.use((request, response, next) => {
        const url = new URL(request.url ?? '/', 'http://127.0.0.1');
        if (!url.pathname.startsWith('/fixture/personal/')) return next();
        response.setHeader('Cache-Control', 'no-store');
        const send = (data: object, status = 200) => {
          if (response.destroyed) return;
          response.writeHead(status, { 'Content-Type': 'application/json' });
          response.end(JSON.stringify(data));
        };
        const sameOrigin = request.headers.origin === origin || request.headers.origin === 'http://' + request.headers.host;
        const subjectOf = () => {
          const subject = url.searchParams.get('subject');
          return subject === 'A' || subject === 'B' ? subject : undefined;
        };

        if (url.pathname === '/fixture/personal/control') {
          if (request.method !== 'POST' || !sameOrigin) return send(unavailable, 403);
          void readBody(request).then(async body => {
            const action = String(body.action ?? '');
            const payload = (body.payload && typeof body.payload === 'object' ? body.payload : {}) as Record<string, unknown>;
            try {
              if (action === 'reset') {
                await reset();
                emit({ type: 'changed', subject: 'A' });
                emit({ type: 'changed', subject: 'B' });
                return send({ ok: true });
              }
              if (!runtime) return send(unavailable, 503);
              if (action === 'publish-e2') {
                if (!secondEventPublished) {
                  const result = applyReschedule(runtime, E2);
                  if (result.status !== 'ok') return send(unavailable, 500);
                  secondEventPublished = true;
                }
                emit({ type: 'changed', subject: 'A' });
                emit({ type: 'changed', subject: 'B' });
                return send({ ok: true });
              }
              if (action === 'frame') {
                // Synthetic invalidation/refresh frame with no new event, risk or
                // confirmation. Receiving it must not mark anything seen.
                emit({ type: 'changed', subject: payload.subject === 'B' ? 'B' : 'A' });
                return send({ ok: true });
              }
              if (action === 'revoke' || action === 'grant') {
                const subject = payload.subject === 'B' ? 'B' : 'A';
                const result = action === 'revoke'
                  ? runtime.r101().revoke(subject)
                  : runtime.r101().grant(subject);
                if (action === 'revoke') emit({ type: 'revoked', subject });
                else emit({ type: 'changed', subject });
                return send({ ok: true, result });
              }
              if (action === 'restart') {
                if (!paths) return send(unavailable, 503);
                await runtime.close();
                runtime = await openRuntime(paths);
                emit({ type: 'changed', subject: 'A' });
                emit({ type: 'changed', subject: 'B' });
                return send({ ok: true });
              }
              return send({ ok: false });
            } catch {
              return send(unavailable, 500);
            }
          }, () => send(unavailable, 400));
          return;
        }

        if (url.pathname === '/fixture/personal/events') {
          const subject = subjectOf();
          if (request.method !== 'GET' || !subject) return send(unavailable, 400);
          response.writeHead(200, {
            'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive'
          });
          response.write(': connected\n\n');
          const listener = (message: { type: 'changed' | 'revoked'; subject?: 'A' | 'B' }) => {
            if (response.destroyed) return;
            if (message.subject !== undefined && message.subject !== subject) return;
            response.write('event: ' + message.type + '\ndata: {}\n\n');
          };
          listeners.add(listener);
          request.on('close', () => { listeners.delete(listener); });
          return;
        }

        if (url.pathname === '/fixture/personal/query') {
          const subject = subjectOf();
          const kind = url.searchParams.get('kind');
          if (request.method !== 'GET' || !subject || !runtime) return send(unavailable, 400);
          const view = runtime.openView(subject);
          if (!view) return send(unavailable);
          let queryRequest: Parameters<typeof view.query>[0];
          if (kind === 'timeline-active') {
            queryRequest = { capability: TIMELINE_CAPABILITY, lifecycle: 'active' };
          } else if (kind === 'timeline-detail') {
            queryRequest = { capability: TIMELINE_CAPABILITY, requirementId: REQUIREMENT };
          } else if (kind === 'observations') {
            queryRequest = { capability: OBSERVATIONS_CAPABILITY, requirementId: REQUIREMENT };
          } else if (kind === 'risk') {
            queryRequest = { capability: RISK_CAPABILITY, requirementId: RISK_REQUIREMENT };
          } else {
            return send(unavailable, 404);
          }
          const controller = new AbortController();
          response.once('close', () => controller.abort());
          void view.query(queryRequest, controller.signal).then(send, () => send(unavailable));
          return;
        }

        if (url.pathname === '/fixture/personal/seen') {
          if (request.method !== 'POST' || !sameOrigin || !runtime) return send(unavailable, 403);
          void readBody(request).then(body => {
            try {
              // The trusted bridge binds the caller to the synthetic UI session;
              // the store still validates current grant, handle/generation,
              // event identity, evidence version and receipt idempotency.
              const command = {
                subject: body.subject,
                command: body.command,
                digest: body.digest,
                handle: body.handle,
                requirementId: body.requirementId,
                observationId: body.observationId,
                evidenceVersion: body.evidenceVersion,
                at: body.at
              };
              return send(runtime?.r101().markSeen(command as unknown as MarkSeenCommand) ?? unavailable);
            } catch {
              return send(unavailable, 500);
            }
          }, () => send(unavailable, 400));
          return;
        }

        if (url.pathname === '/fixture/personal/receipt') {
          const subject = subjectOf();
          const command = url.searchParams.get('command');
          if (request.method !== 'GET' || !subject || !command || !runtime) return send(unavailable, 400);
          try {
            return send(runtime.r101().seenReceipt({ subject, command }));
          } catch {
            return send(unavailable, 500);
          }
        }
        return send(unavailable, 404);
      });
    }
  };
}

// Real managed R-101 timeline browser entry (#68c/#68a). Unlike fixtureBridge
// (injected ports), this bridge starts the real managed runtime with a real
// temporary synthetic SQLite/WAL R-101 store and exposes its real query/pager
// plus real ViewClient.observe() Snapshot lifecycle (invalidations carry no
// fixture data). All data and timestamps are synthetic.
function timelineManagedBridge(): Plugin {
  type ManagedRuntime = ReturnType<typeof createManagedBackendRuntime>;
  let runtime: ManagedRuntime | undefined;
  let tempRoot: string | undefined;
  let dbPath: string | undefined;
  let views = new Map<string, ReturnType<ManagedRuntime['openView']>>();

  async function closeRuntime() {
    views = new Map();
    if (runtime) {
      try { await runtime.close(); } catch { /* best-effort synthetic cleanup */ }
      runtime = undefined;
    }
  }
  async function reset() {
    await closeRuntime();
    if (tempRoot) {
      try { rmSync(tempRoot, { recursive: true, force: true, maxRetries: 3 }); } catch { /* Windows handle release */ }
    }
    tempRoot = mkdtempSync(join(tmpdir(), 'worknerve-browser-timeline-managed-'));
    dbPath = join(tempRoot, 'r101.sqlite');
    runtime = createManagedBackendRuntime({ r101DatabasePath: dbPath });
    if (await runtime.start() !== 'started') throw new Error('Could not start managed R-101 timeline fixture');
  }
  async function shutdown() {
    await closeRuntime();
    if (tempRoot) {
      try { rmSync(tempRoot, { recursive: true, force: true, maxRetries: 3 }); } catch { /* Windows handle release */ }
      tempRoot = undefined;
    }
  }
  function getView(subject: string) {
    const existing = views.get(subject);
    if (existing) return existing;
    if (!runtime) return undefined;
    const created = runtime.openView(subject);
    if (created) views.set(subject, created);
    return created;
  }

  return {
    name: 'worknerve-managed-timeline-r101',
    apply: 'serve',
    async configureServer(server) {
      await reset();
      server.httpServer?.once('close', () => { void shutdown(); });
      server.middlewares.use((request, response, next) => {
        const url = new URL(request.url ?? '/', 'http://127.0.0.1');
        if (!url.pathname.startsWith('/fixture/managed/timeline/')) return next();
        response.setHeader('Cache-Control', 'no-store');
        const send = (data: object, status = 200) => {
          if (response.destroyed) return;
          response.writeHead(status, { 'Content-Type': 'application/json' });
          response.end(JSON.stringify(data));
        };
        const sameOrigin = request.headers.origin === origin || request.headers.origin === 'http://' + request.headers.host;

        if (url.pathname === '/fixture/managed/timeline/control') {
          if (request.method !== 'POST' || !sameOrigin) return send(unavailable, 403);
          void readBody(request).then(async body => {
            const action = String(body.action ?? '');
            const payload = (body.payload && typeof body.payload === 'object' ? body.payload : {}) as Record<string, unknown>;
            try {
              if (action === 'reset') {
                await reset();
                return send({ ok: true });
              }
              if (!runtime) return send(unavailable, 503);
              if (action === 'reschedule') {
                const result = runtime.r101().applyReschedule({
                  command: String(payload.command ?? 'managed-cmd-1'),
                  digest: String(payload.digest ?? 'managed-digest-1'),
                  expectedEpoch: 1,
                  subject: 'A',
                  requirementId: 'R-101',
                  date: String(payload.date ?? ''),
                  ...(typeof payload.occurredAt === 'string' ? { occurredAt: payload.occurredAt } : {})
                });
                return send({ ok: result.status === 'ok', result });
              }
              if (action === 'revoke' || action === 'grant') {
                const subject = payload.subject === 'B' ? 'B' : 'A';
                const result = action === 'revoke' ? runtime.r101().revoke(subject) : runtime.r101().grant(subject);
                // The real store bumps authorization generation/revision and
                // notifies the real Snapshot hub; the old view stays fenced.
                views = new Map();
                return send({ ok: result.status === 'ok', result });
              }
              if (action === 'restart') {
                if (!dbPath) return send(unavailable, 503);
                await closeRuntime();
                runtime = createManagedBackendRuntime({ r101DatabasePath: dbPath });
                if (await runtime.start() !== 'started') return send(unavailable, 503);
                return send({ ok: true });
              }
              return send({ ok: false });
            } catch {
              return send(unavailable, 500);
            }
          }, () => send(unavailable, 400));
          return;
        }

        const subject = url.searchParams.get('subject');
        if (request.method !== 'GET' || (subject !== 'A' && subject !== 'B')) return send(unavailable, 400);
        const scope = url.searchParams.get('scope') === 'completed' ? 'completed' : 'active';
        if (url.pathname === '/fixture/managed/timeline/events') {
          if (!runtime) return send(unavailable, 400);
          const view = getView(subject);
          if (!view) return send(unavailable);
          response.writeHead(200, {
            'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive'
          });
          response.write(': connected\n\n');
          let ended = false;
          const end = (event: string, data: object) => {
            if (ended || response.destroyed) return;
            ended = true;
            response.end('event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n');
          };
          let handle: ReturnType<typeof view.observe> | undefined;
          try {
            handle = view.observe({
              capability: 'workbench.timeline.read',
              ...(scope === 'completed' ? { lifecycle: 'completed' as const } : {})
            }, {
              onEvent(event) {
                if (ended || response.destroyed) return;
                if (event.type === 'snapshot') {
                  response.write('event: snapshot\ndata: ' + JSON.stringify(event) + '\n\n');
                } else if (event.type === 'invalidate') {
                  response.write('event: invalidate\ndata: ' + JSON.stringify(event) + '\n\n');
                }
              },
              onClosed(closed) {
                end('closed', closed);
              }
            });
          } catch {
            end('closed', { type: 'closed', incarnation: 0, reason: 'error' });
          }
          response.once('close', () => {
            ended = true;
            try { handle?.cancel(); } catch { /* already closed */ }
          });
          return;
        }

        if (url.pathname === '/fixture/managed/timeline/query') {
          if (!runtime) return send(unavailable);
          const view = getView(subject);
          if (!view) return send(unavailable);
          const controller = new AbortController();
          response.once('close', () => controller.abort());
          const requirementId = url.searchParams.get('id') || undefined;
          const continuation = url.searchParams.get('continuation') || undefined;
          const queryRequest = requirementId !== undefined
            ? { capability: 'workbench.timeline.read', requirementId }
            : {
                capability: 'workbench.timeline.read',
                ...(scope === 'completed' ? { lifecycle: 'completed' as const } : {}),
                pageSize: 50,
                maxItems: 500,
                ...(continuation === undefined ? {} : { continuation })
              };
          void view.query(queryRequest as Parameters<typeof view.query>[0], controller.signal)
            .then(send, () => send(unavailable));
          return;
        }

        return send(unavailable, 404);
      });
    }
  };
}

export default defineConfig({
  root,
  plugins: [timelineManagedBridge(), personalBridge(), fixtureBridge()],
  resolve: { dedupe: ['react', 'react-dom'] },
  server: {
    host: '127.0.0.1',
    port: 4177,
    strictPort: true,
    cors: false,
    fs: {
      strict: true,
      allow: [
        root,
        resolve(root, '../../../node_modules'),
        resolve(root, '../../../packages/dsh-plugin'),
        resolve(root, '../../../packages/presentation')
      ]
    }
  }
});
