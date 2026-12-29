import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  createEnterpriseRuntimeHost
} from '../../packages/dsh-plugin/src/backend/enterprise-runtime/runtime-host.ts';
import { installWorkbenchWithEnterprise } from '../../packages/dsh-plugin/src/backend/host.ts';
import { registerNextGenRoutes } from '../../packages/dsh-plugin/src/backend/nextgen-host.ts';

function makeTempDir(prefix) {
  return mkdtempSync(join(tmpdir(), prefix));
}

async function startMockPortalServer(requirements) {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname === '/reqs') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(requirements));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify([]));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  return {
    server,
    host: `127.0.0.1:${addr.port}`,
    close: () => new Promise(resolve => { server.closeAllConnections?.(); server.close(() => resolve()); })
  };
}

function createMockPortalPlugin() {
  return {
    manifest: {
      pluginId: 'mock-portal',
      pluginVersion: '1.0.0',
      protocolVersion: '0.2.0-rc.2',
      sdkVersion: '1.0.0-draft',
      readOnly: true,
      supportedAuthModes: ['token'],
      operations: [{ key: 'portal.req.list', method: 'GET', readOnly: true }],
      capabilities: [{
        key: 'requirements.read',
        streamKey: 'requirements',
        dependsOn: [],
        modes: ['baseline', 'incremental'],
        cursorContractVersion: '1',
        operationKeys: ['portal.req.list']
      }],
      mapperVersion: '1'
    },
    connector: {
      async check() { return { ok: true, value: { status: 'ok', serverVersion: '1.0' } }; },
      async readPage(ctx, _req, port) {
        const res = await port.read('portal.req.list', {}, ctx.signal);
        if (!res.ok) return res;
        const payload = res.value?.data ?? res.value;
        const rows = Array.isArray(payload) ? payload : [];
        return {
          ok: true,
          value: {
            observations: rows.map(r => ({
              source: { sourceInstanceId: ctx.sourceInstanceId, resourceType: 'requirement', externalId: r.id, revision: '1' },
              record: r,
              observedAt: ctx.observedAt
            })),
            coverage: 'complete'
          }
        };
      }
    },
    mapper: {
      map(input) {
        const requirements = [];
        for (const obs of input.observations) {
          const r = obs.record;
          requirements.push({
            kind: 'work.requirement',
            id: r.id,
            displayId: r.id,
            title: r.title,
            state: { phase: 'in-progress', completion: 'not-complete', sourceState: 'open' },
            plannedDate: r.plannedDate ?? '2026-12-30',
            ownerRef: r.ownerRef ?? 'owner-1',
            source: obs.source,
            evidenceRefs: ['ev-portal'],
            groupKey: 'core'
          });
        }
        return { requirements, tasks: [], codeActivities: [], deliveryRecords: [], calendars: [], linkHints: [], diagnostics: [] };
      }
    }
  };
}

function makePortalManifest(host) {
  return {
    formatVersion: '1',
    packageId: 'enterprise.wave1.test',
    packageVersion: '1.0.0',
    scope: 'enterprise',
    protocolVersion: '0.2.0-rc.2',
    sdkVersion: '1.0.0-draft',
    plugins: [{ pluginId: 'mock-portal', pluginVersion: '1.0.0' }],
    topology: [{
      instanceId: 'portal-main',
      sourceInstanceId: 'portal-main',
      pluginId: 'mock-portal',
      pluginVersion: '1.0.0',
      label: 'Portal Main',
      authMode: 'token',
      allowedHosts: [host],
      allowedOperations: ['portal.req.list'],
      scopeConfig: { baseUrl: `http://${host}`, project: 'pay-core' }
    }],
    semantics: [],
    correlationRules: [],
    identityRules: [],
    standards: [],
    authorities: [],
    consumptionHints: [],
    fixtures: [],
    evidenceRefs: ['ev-wave1']
  };
}

function createFakeDshContext({ workspaces = [], sessions = new Map(), llm } = {}) {
  const routes = new Map();
  const tools = new Map();
  const disposers = [];
  const eventListeners = new Map();
  let admittedOwner = true;

  const ctx = {
    effect(fn) {
      const d = fn();
      if (typeof d === 'function') disposers.push(d);
    },
    on(event, fn) {
      if (!eventListeners.has(event)) eventListeners.set(event, new Set());
      eventListeners.get(event).add(fn);
      return () => eventListeners.get(event)?.delete(fn);
    },
    emit(event, ...args) {
      for (const fn of [...(eventListeners.get(event) ?? [])]) fn(...args);
    },
    webServer: {
      register({ path, handler }) {
        routes.set(path, handler);
        return () => routes.delete(path);
      }
    },
    connection: {
      admit(req) {
        if (!admittedOwner || req?.denyOwner) return { rejection: 403 };
        return { peer: { principal: { kind: 'owner', id: 'owner-local' } } };
      }
    },
    tools: {
      register(def) {
        tools.set(def.name, def);
        return () => tools.delete(def.name);
      }
    },
    workspaceRegistry: {
      list: () => workspaces,
      get: id => workspaces.find(w => w.id === id),
      archivedSessionIds: []
    },
    sessions: {
      get: id => sessions.get(id)
    },
    agents: {
      get: id => {
        const s = sessions.get(id);
        return s ? { id, session: s } : undefined;
      }
    },
    ...(llm ? { llm } : {}),
    _routes: routes,
    _tools: tools,
    _setAdmittedOwner(val) { admittedOwner = val; },
    async _disposeAll() {
      while (disposers.length) {
        const d = disposers.pop();
        try { await d(); } catch { /* ignore */ }
      }
    }
  };
  return ctx;
}

async function callJsonRoute(ctx, urlPath, method = 'GET', body, opts = {}) {
  const pathOnly = urlPath.split('?')[0];
  const handler = ctx._routes.get(pathOnly);
  assert.ok(handler, `Missing route handler for ${pathOnly}`);
  const wire = body !== undefined ? Buffer.from(JSON.stringify(body), 'utf8') : Buffer.alloc(0);
  const headers = {
    host: '127.0.0.1:4100',
    ...(method !== 'GET' && !opts.skipOrigin ? { origin: 'http://127.0.0.1:4100' } : {}),
    ...(method !== 'GET' && !opts.skipCsrf
      ? { 'x-worknerve-control': '1', ...(opts.ownerHeader ? { 'x-worknerve-owner-action': '1' } : {}) }
      : {}),
    ...(opts.headers ?? {})
  };
  const request = {
    method,
    url: urlPath,
    headers,
    ...(opts.denyOwner ? { denyOwner: true } : {}),
    async *[Symbol.asyncIterator]() {
      if (wire.byteLength > 0) yield wire;
    }
  };
  let status = 200;
  let responseHeaders = {};
  let raw = '';
  const response = {
    destroyed: false,
    writableEnded: false,
    writeHead(code, hdrs = {}) { status = code; responseHeaders = hdrs; return this; },
    write(chunk) { raw += String(chunk); return true; },
    end(chunk) {
      if (chunk) raw += String(chunk);
      this.writableEnded = true;
    },
    once() {}
  };
  await handler(request, response);
  let parsed;
  try { parsed = raw ? JSON.parse(raw) : undefined; } catch { parsed = raw; }
  return { status, headers: responseHeaders, body: parsed, raw };
}

function openSseRoute(ctx, urlPath, opts = {}) {
  const pathOnly = urlPath.split('?')[0];
  const handler = ctx._routes.get(pathOnly);
  assert.ok(handler, `Missing SSE route handler for ${pathOnly}`);
  const closeListeners = new Set();
  const chunks = [];
  let status = 0;
  let responseHeaders = {};
  const response = {
    destroyed: false,
    writableEnded: false,
    writableNeedDrain: false,
    writeHead(code, hdrs = {}) { status = code; responseHeaders = hdrs; return this; },
    write(chunk) { chunks.push(String(chunk)); return true; },
    end(chunk) {
      if (chunk) chunks.push(String(chunk));
      this.writableEnded = true;
      for (const fn of [...closeListeners]) fn();
    },
    once(ev, fn) { if (ev === 'close') closeListeners.add(fn); },
    simulateClientDisconnect() {
      this.destroyed = true;
      for (const fn of [...closeListeners]) fn();
    }
  };
  const request = {
    method: 'GET',
    url: urlPath,
    headers: { host: '127.0.0.1:4100', ...(opts.headers ?? {}) },
    ...(opts.denyOwner ? { denyOwner: true } : {})
  };
  const donePromise = Promise.resolve(handler(request, response));
  return {
    donePromise,
    response,
    getStatus: () => status,
    getHeaders: () => responseHeaders,
    getText: () => chunks.join(''),
    parseEvents() {
      const blocks = chunks.join('').split('\n\n').filter(b => b.trim().length > 0 && !b.trim().startsWith(':'));
      return blocks.map(block => {
        let id;
        let event = 'message';
        let dataStr = '';
        for (const line of block.split('\n')) {
          if (line.startsWith('id: ')) id = line.slice(4).trim();
          else if (line.startsWith('event: ')) event = line.slice(7).trim();
          else if (line.startsWith('data: ')) dataStr += line.slice(6);
        }
        let data = dataStr;
        try { data = JSON.parse(dataStr); } catch { /* raw */ }
        return { id, event, data };
      });
    }
  };
}

function parseSseText(text) {
  const blocks = text.split('\n\n').filter(b => b.trim().length > 0 && !b.trim().startsWith(':'));
  return blocks.map(block => {
    let id;
    let event = 'message';
    let dataStr = '';
    for (const line of block.split('\n')) {
      if (line.startsWith('id: ')) id = line.slice(4).trim();
      else if (line.startsWith('event: ')) event = line.slice(7).trim();
      else if (line.startsWith('data: ')) dataStr += line.slice(6);
    }
    let data = dataStr;
    try { data = JSON.parse(dataStr); } catch { /* raw */ }
    return { id, event, data };
  });
}

async function setupEnterpriseHarness(t, { reqCount = 4, llm, gitRepoDir } = {}) {
  const root = makeTempDir('wn-wave1-');
  const dataDir = join(root, 'data');
  const pkgDir = join(root, 'pkg');
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(pkgDir, { recursive: true });
  const requirements = Array.from({ length: reqCount }, (_, i) => ({
    id: `REQ-${String(i + 1).padStart(2, '0')}`,
    title: i === 0 ? 'Payment Settlement Revamp' : i === 1 ? 'Checkout Latency Fix' : `Feature Item ${i + 1}`,
    plannedDate: '2026-12-30'
  }));
  const srv = await startMockPortalServer(requirements);
  const manifest = makePortalManifest(srv.host);
  const sessions = new Map();
  const workspaces = [
    {
      id: 'ws-main',
      title: 'pay-core',
      cwd: gitRepoDir ?? root,
      sessionIds: ['sess-1', 'sess-2']
    }
  ];
  sessions.set('sess-1', { id: 'sess-1', header: { id: 'sess-1', title: 'Payment session', createdAt: 1000, origin: 'user' }, snapshotEvents: () => [] });
  sessions.set('sess-2', { id: 'sess-2', header: { id: 'sess-2', title: 'Second session', createdAt: 2000, origin: 'user' }, snapshotEvents: () => [] });

  const ctx = createFakeDshContext({ workspaces, sessions, llm });
  t.after(async () => {
    await ctx._disposeAll();
    await srv.close();
    rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  });

  const host = createEnterpriseRuntimeHost({
    businessDbPath: join(dataDir, 'enterprise-adapter.sqlite'),
    credentialDbPath: join(dataDir, 'personal-credentials.sqlite'),
    defaultSubject: 'wave1-user',
    // Omit llmMode intentionally to verify default is 'live'!
    role: 'workbench',
    endpointsConfig: {
      'portal-main::portal.req.list': { method: 'GET', baseUrl: `http://${srv.host}`, path: '/reqs' }
    },
    plugins: [createMockPortalPlugin()]
  });
  const { bridge } = await host.applyWithService(ctx, { suppressReadyLog: true });
  await installWorkbenchWithEnterprise(ctx, bridge);

  // Install manifest via local-dir + connect token + sync
  writeFileSync(join(pkgDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  const staged = await callJsonRoute(ctx, '/__worknerve_enterprise/install-from-source', 'POST', {
    source: pkgDir, kind: 'local-dir'
  }, { ownerHeader: true });
  assert.equal(staged.status, 200);
  const approved = await callJsonRoute(ctx, '/__worknerve_enterprise/install-from-source', 'POST', {
    source: pkgDir, kind: 'local-dir', approve: true, expectedDigest: staged.body.digest, approvedBy: 'owner-wave1'
  }, { ownerHeader: true });
  assert.equal(approved.status, 200);
  await callJsonRoute(ctx, '/__worknerve_enterprise/connect-source', 'POST', {
    sourceInstanceId: 'portal-main', method: 'token', secret: 'tok-wave1-secret', autoSync: false
  });
  await bridge.triggerSync('wave1-user', { force: true });

  return { root, ctx, bridge, sessions, workspaces };
}

test('(a) Unified SSE middleware pins generation, emits monotonic id:<gen>:<seq>, and closes+ends across revocation & generation bump on all 3 endpoints', async t => {
  const { ctx, bridge } = await setupEnterpriseHarness(t);

  // 1. Open both `/__worknerve_next/events` (workspace + ?bindings=1) AND `/__worknerve_enterprise/events`
  const wsStream = openSseRoute(ctx, '/__worknerve_next/events');
  const bindStream = openSseRoute(ctx, '/__worknerve_next/events?bindings=1');
  const entStream = openSseRoute(ctx, '/__worknerve_enterprise/events');

  const initialWsEvents = wsStream.parseEvents();
  assert.ok(initialWsEvents.some(e => e.event === 'snapshot'), 'workspace SSE should push initial snapshot');
  assert.match(initialWsEvents[0].id ?? '', /^\d+:\d+$/, 'SSE id must match <gen>:<seq>');

  const initialGen = bridge.getAuthGeneration();
  assert.ok(initialGen >= 1);

  // Trigger revocation: ALL 3 SSE streams MUST emit `event: closed` { type:'closed', reason:'revoked' } AND call response.end()!
  bridge.revokeSubject();
  assert.equal(wsStream.response.writableEnded, true, 'workspace SSE must end on revocation');
  assert.equal(bindStream.response.writableEnded, true, 'bindings SSE must end on revocation');
  assert.equal(entStream.response.writableEnded, true, 'enterprise SSE must end on revocation');

  for (const [label, s] of [['workspace', wsStream], ['bindings', bindStream], ['enterprise', entStream]]) {
    const evs = s.parseEvents();
    const closed = evs.find(e => e.event === 'closed');
    assert.ok(closed, `${label} SSE must emit event: closed on revocation`);
    assert.equal(closed.data.type, 'closed');
    assert.equal(closed.data.reason, 'revoked');
    // Verify monotonic sequence numbers within pinned generation
    let prevSeq = 0;
    for (const ev of evs) {
      assert.ok(ev.id, `${label} event ${ev.event} missing id`);
      const [g, seqStr] = ev.id.split(':');
      assert.equal(Number(g), initialGen, `${label} pinned generation mismatch`);
      const seq = Number(seqStr);
      assert.ok(seq > prevSeq, `${label} seq must be strictly monotonic`);
      prevSeq = seq;
    }
  }

  // Re-grant bumps generation (initialGen -> nextGen); verify revoked `/__worknerve_enterprise/events` fails closed on connect (403, never 0===0!)
  const revokedEntConnect = openSseRoute(ctx, '/__worknerve_enterprise/events');
  await revokedEntConnect.donePromise;
  assert.equal(revokedEntConnect.getStatus(), 403, 'revoked subject MUST be rejected on /__worknerve_enterprise/events connect');
  assert.equal(revokedEntConnect.response.writableEnded, true);

  bridge.grantSubject();
  const gen2 = bridge.getAuthGeneration();
  assert.ok(gen2 > initialGen, 're-grant must bump authGeneration');

  // 2. Verify nextgen-host.ts `/__worknerve_next/events` also emits id:<gen>:<seq> and ends on revocation
  const ngFolder = makeTempDir('wn-ng-sse-');
  const ngCtx = createFakeDshContext();
  t.after(async () => {
    await ngCtx._disposeAll();
    rmSync(ngFolder, { recursive: true, force: true, maxRetries: 5 });
  });
  const prevMode = process.env.WORKNERVE_DSH_WORKBENCH_MODE;
  const prevDb = process.env.WORKNERVE_DSH_NEXTGEN_DB;
  process.env.WORKNERVE_DSH_WORKBENCH_MODE = 'nextgen';
  process.env.WORKNERVE_DSH_NEXTGEN_DB = join(ngFolder, 'ng.sqlite');
  try {
    await registerNextGenRoutes(ngCtx, { trace: false });
  } finally {
    if (prevMode === undefined) delete process.env.WORKNERVE_DSH_WORKBENCH_MODE; else process.env.WORKNERVE_DSH_WORKBENCH_MODE = prevMode;
    if (prevDb === undefined) delete process.env.WORKNERVE_DSH_NEXTGEN_DB; else process.env.WORKNERVE_DSH_NEXTGEN_DB = prevDb;
  }
  const ngSse = openSseRoute(ngCtx, '/__worknerve_next/events');
  await ngSse.donePromise;
  assert.ok(ngSse.parseEvents().some(e => e.event === 'snapshot' && /^\d+:\d+$/.test(e.id ?? '')));
  await callJsonRoute(ngCtx, '/__worknerve_next/control', 'POST', { action: 'revoke' }, { skipCsrf: true });
  assert.equal(ngSse.response.writableEnded, true, 'nextgen-host SSE must end on revoke');
  assert.ok(ngSse.parseEvents().some(e => e.event === 'closed'));
});

test('(b) Agent worknerve_current_business feedback creates ephemeral ProposalEnvelope with 0 DB writes until human POST /proposals/confirm (and dismiss works cleanly)', async t => {
  const { ctx } = await setupEnterpriseHarness(t);
  const sse = openSseRoute(ctx, '/__worknerve_next/events?bindings=1');

  const tool = ctx._tools.get('worknerve_current_business');
  assert.ok(tool, 'worknerve_current_business tool must be registered');

  // 1. Agent calls action="feedback" with a label-alias rule
  const rawResult = await tool.execute(
    {
      action: 'feedback',
      feedbackSummary: 'Alias REQ-01 to Settlement Priority',
      feedbackCategory: 'personal-preference',
      targetId: 'REQ-01',
      perceptionRule: { kind: 'label-alias', target: 'REQ-01', value: '【Agent提案】Settlement Priority' }
    },
    { sessionId: 'sess-1' }
  );
  const parsed = JSON.parse(rawResult);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.pendingHumanConfirmation, true);
  assert.ok(parsed.proposalId);
  assert.equal(parsed.proposal.kind, 'feedback-proposal');
  assert.match(parsed.proposal.payloadHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(parsed.proposal.sessionId, 'sess-1');

  // Verify SSE emitted `proposal-created`
  const sseEvents = sse.parseEvents();
  assert.ok(sseEvents.some(e => e.event === 'proposal-created' && e.data.proposalId === parsed.proposalId));

  // Verify ZERO DB writes occurred before human confirmation!
  const capsBefore = await callJsonRoute(ctx, '/__worknerve_enterprise/capabilities', 'GET');
  assert.equal(capsBefore.body.openFeedbackCount, 0);
  assert.equal(capsBefore.body.personalPerceptionRulesCount, 0);
  const wsBefore = await callJsonRoute(ctx, '/__worknerve_next/workspace', 'GET');
  assert.equal(wsBefore.body.snapshot.requirements.find(r => r.id === 'REQ-01')?.title, 'Payment Settlement Revamp');

  // Confirm WITHOUT X-WorkNerve-Control header MUST fail closed with 403!
  const noCsrf = await callJsonRoute(ctx, '/__worknerve_next/proposals/confirm', 'POST', { proposalId: parsed.proposalId }, { skipCsrf: true });
  assert.equal(noCsrf.status, 403);

  // Human confirms via POST /__worknerve_next/proposals/confirm
  const confirmed = await callJsonRoute(ctx, '/__worknerve_next/proposals/confirm', 'POST', { proposalId: parsed.proposalId });
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));
  assert.equal(confirmed.body.ok, true);
  assert.equal(confirmed.body.resolution, 'confirmed');

  // Now DB write HAS taken effect!
  const wsAfter = await callJsonRoute(ctx, '/__worknerve_next/workspace', 'GET');
  assert.equal(wsAfter.body.snapshot.requirements.find(r => r.id === 'REQ-01')?.title, '【Agent提案】Settlement Priority');

  // Replay of same proposalId MUST fail (404)
  const replay = await callJsonRoute(ctx, '/__worknerve_next/proposals/confirm', 'POST', { proposalId: parsed.proposalId });
  assert.equal(replay.status, 404);

  // 2. Test propose_feedback + human dismiss (0 DB writes)
  const rawProp2 = await tool.execute(
    { action: 'propose_feedback', feedbackSummary: 'Dismissable feedback note', targetId: 'REQ-02' },
    { sessionId: 'sess-1' }
  );
  const p2 = JSON.parse(rawProp2);
  assert.equal(p2.pendingHumanConfirmation, true);
  const dismissed = await callJsonRoute(ctx, '/__worknerve_next/proposals/dismiss', 'POST', { proposalId: p2.proposalId });
  assert.equal(dismissed.status, 200);
  assert.equal(dismissed.body.resolution, 'dismissed');
  const capsAfterDismiss = await callJsonRoute(ctx, '/__worknerve_enterprise/capabilities', 'GET');
  assert.equal(capsAfterDismiss.body.openFeedbackCount, 0);

  sse.response.simulateClientDisconnect();
});

test('(c) Anti-rebind fence blocks rebinding after 1 completed turn, DELETE /session-binding succeeds even at 16 links with anti-rebind exemption, and branch-switch drift is detected', async t => {
  // Create a real temporary git repo so inspectWorkspaceGit reads real branches!
  const gitDir = makeTempDir('wn-wave1-git-');
  t.after(() => rmSync(gitDir, { recursive: true, force: true, maxRetries: 5 }));
  execFileSync('git', ['init', '-b', 'feat/REQ-01-settlement'], { cwd: gitDir, stdio: 'ignore', windowsHide: true });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: gitDir, stdio: 'ignore', windowsHide: true });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: gitDir, stdio: 'ignore', windowsHide: true });
  writeFileSync(join(gitDir, 'README.md'), 'init\n', 'utf8');
  execFileSync('git', ['add', '.'], { cwd: gitDir, stdio: 'ignore', windowsHide: true });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: gitDir, stdio: 'ignore', windowsHide: true });

  const { ctx, bridge } = await setupEnterpriseHarness(t, { reqCount: 18, gitRepoDir: gitDir });

  // 1. Fill sess-1 to MAX_LINKS_PER_SESSION = 16 links
  const bind1 = await callJsonRoute(ctx, '/__worknerve_next/session-binding', 'POST', {
    workspaceId: 'ws-main',
    sessionId: 'sess-1',
    target: { kind: 'requirement', id: 'REQ-01', requirementId: 'REQ-01' }
  });
  assert.equal(bind1.status, 200);

  for (let i = 2; i <= 16; i += 1) {
    const reqId = `REQ-${String(i).padStart(2, '0')}`;
    const listRes = await callJsonRoute(ctx, '/__worknerve_next/control', 'POST', {
      action: 'bindings', mode: 'list', workspaceId: 'ws-main', sessionId: 'sess-1'
    });
    const page = listRes.body.page;
    const prep = await callJsonRoute(ctx, '/__worknerve_next/control', 'POST', {
      action: 'bindings', mode: 'prepare', workspaceId: 'ws-main', sessionId: 'sess-1',
      operation: 'attach', revision: page.revision, version: page.version, generation: page.generation,
      target: { kind: 'requirement', id: reqId, requirementId: reqId }
    });
    assert.equal(prep.status, 200, `prepare attach #${i} should succeed`);
    const conf = await callJsonRoute(ctx, '/__worknerve_next/control', 'POST', {
      action: 'bindings', mode: 'confirm', workspaceId: 'ws-main', sessionId: 'sess-1', ticket: prep.body.ticket
    });
    assert.equal(conf.status, 200);
  }

  // Verify sess-1 is at 16 links (additionLimit === 'full')
  const fullPageRes = await callJsonRoute(ctx, '/__worknerve_next/control', 'POST', {
    action: 'bindings', mode: 'list', workspaceId: 'ws-main', sessionId: 'sess-1'
  });
  assert.equal(fullPageRes.body.page.links.length, 16);
  assert.equal(fullPageRes.body.page.additionLimit, 'full');

  // Verify `prepare` for `detach` succeeds even at 16 links!
  const prepDetachAt16 = await callJsonRoute(ctx, '/__worknerve_next/control', 'POST', {
    action: 'bindings', mode: 'prepare', workspaceId: 'ws-main', sessionId: 'sess-1',
    operation: 'detach', revision: fullPageRes.body.page.revision,
    version: fullPageRes.body.page.version, generation: fullPageRes.body.page.generation,
    target: { kind: 'requirement', id: 'REQ-16', requirementId: 'REQ-16' }
  });
  assert.equal(prepDetachAt16.status, 200, 'detach prepare MUST succeed even at MAX_LINKS_PER_SESSION = 16');

  // Unconditional DELETE /__worknerve_next/session-binding succeeds at 16 links & persists anti-rebind tombstone!
  const delRes = await callJsonRoute(ctx, '/__worknerve_next/session-binding', 'DELETE', {
    workspaceId: 'ws-main', sessionId: 'sess-1'
  });
  assert.equal(delRes.status, 200);
  assert.equal(delRes.body.ok, true);
  assert.equal(delRes.body.detached, true);
  assert.ok(delRes.body.detachedAt);
  assert.ok(typeof delRes.body.antiRebindUntilEpoch === 'number' && delRes.body.antiRebindUntilEpoch > Date.now());

  // Verify SQLite persisted detachedAt + antiRebindUntilEpoch (columns and/or payloadJson)
  const persisted = bridge.listSessionBindings().find(r => r.sessionId === 'sess-1');
  assert.ok(persisted);
  assert.equal(persisted.status, 'detached');
  const persistedPayload = JSON.parse(persisted.payloadJson);
  const persistedDetachedAt = persisted.detachedAt ?? persistedPayload.detachedAt;
  const persistedUntil = persisted.antiRebindUntilEpoch ?? persistedPayload.antiRebindUntilEpoch;
  assert.ok(persistedDetachedAt, 'detachedAt must be persisted');
  assert.ok(typeof persistedUntil === 'number' && persistedUntil > Date.now(), 'antiRebindUntilEpoch must be persisted');

  // Register pending auto-bind for REQ-01 on ws-main; claim/auto-bind MUST NOT bounce sess-1 back!
  await callJsonRoute(ctx, '/__worknerve_next/pending-bind', 'POST', {
    workspaceId: 'ws-main',
    target: { kind: 'requirement', id: 'REQ-01', requirementId: 'REQ-01' }
  });
  const bounceClaim = await callJsonRoute(ctx, '/__worknerve_next/claim-pending-bind', 'POST', {
    workspaceId: 'ws-main', sessionId: 'sess-1'
  });
  assert.equal(bounceClaim.body.bound, false, 'detached session must NEVER bounce back onto same target');

  // 2. Bind sess-2 to REQ-01, complete 1 turn, then verify Anti-Rebind Fence (409) & Branch-Switch Drift!
  const bind2 = await callJsonRoute(ctx, '/__worknerve_next/session-binding', 'POST', {
    workspaceId: 'ws-main', sessionId: 'sess-2',
    target: { kind: 'requirement', id: 'REQ-01', requirementId: 'REQ-01' }
  });
  assert.equal(bind2.status, 200);

  // Complete 1 turn on sess-2 via session/event
  ctx.emit('session/event', { id: 'sess-2' }, { type: 'turn/start', seq: 1, data: { turn: 1 } });
  ctx.emit('session/event', { id: 'sess-2' }, { type: 'turn/end', seq: 2, data: { reason: { kind: 'completed' } } });

  // Attempting to rebind/focus DIFFERENT target REQ-02 MUST fail closed with 409 anti-rebind-locked!
  const rebindPost = await callJsonRoute(ctx, '/__worknerve_next/session-binding', 'POST', {
    workspaceId: 'ws-main', sessionId: 'sess-2',
    target: { kind: 'requirement', id: 'REQ-02', requirementId: 'REQ-02' }
  });
  assert.equal(rebindPost.status, 409);
  assert.deepEqual(rebindPost.body, { ok: false, reason: 'anti-rebind-locked' });

  const rebindQuick = await callJsonRoute(ctx, '/__worknerve_next/quick-bind', 'POST', {
    workspaceId: 'ws-main', sessionId: 'sess-2',
    target: { kind: 'requirement', id: 'REQ-02', requirementId: 'REQ-02' }
  });
  assert.equal(rebindQuick.status, 409);
  assert.deepEqual(rebindQuick.body, { ok: false, reason: 'anti-rebind-locked' });

  // Attempting to attach a DIFFERENT target REQ-02 on a 1-turn session MUST ALSO be blocked by anti-rebind fence!
  const list2 = await callJsonRoute(ctx, '/__worknerve_next/control', 'POST', {
    action: 'bindings', mode: 'list', workspaceId: 'ws-main', sessionId: 'sess-2'
  });
  const attachBlocked = await callJsonRoute(ctx, '/__worknerve_next/control', 'POST', {
    action: 'bindings', mode: 'prepare', workspaceId: 'ws-main', sessionId: 'sess-2',
    operation: 'attach', revision: list2.body.page.revision,
    version: list2.body.page.version, generation: list2.body.page.generation,
    target: { kind: 'requirement', id: 'REQ-02', requirementId: 'REQ-02' }
  });
  assert.equal(attachBlocked.status, 403, 'operation: attach of different target MUST be blocked after 1 completed turn');

  // Switch real git branch to feat/REQ-02-checkout and check GET /__worknerve_next/session-binding for branchDrift!
  execFileSync('git', ['checkout', '-b', 'feat/REQ-02-checkout'], { cwd: gitDir, stdio: 'ignore', windowsHide: true });
  const driftRes = await callJsonRoute(ctx, '/__worknerve_next/session-binding?sessionId=sess-2&workspaceId=ws-main', 'GET');
  assert.equal(driftRes.status, 200);
  assert.ok(driftRes.body.branchDrift, 'Expected branchDrift after switching git branch');
  assert.equal(driftRes.body.branchDrift.boundBranch, 'feat/REQ-01-settlement');
  assert.equal(driftRes.body.branchDrift.currentBranch, 'feat/REQ-02-checkout');
  assert.equal(driftRes.body.branchDrift.completedTurns, 1);
  assert.equal(driftRes.body.branchDrift.matchedTarget?.id, 'REQ-02');

  // Detach ALWAYS remains allowed on a 1-turn locked session (via query params)!
  const detachLocked = await callJsonRoute(ctx, '/__worknerve_next/session-binding?workspaceId=ws-main&sessionId=sess-2', 'DELETE');
  assert.equal(detachLocked.status, 200);
  assert.equal(detachLocked.body.detached, true);

  // Even AFTER detaching a 1-turn session, `operation: attach` MUST STILL fail closed!
  const list2AfterDetach = await callJsonRoute(ctx, '/__worknerve_next/control', 'POST', {
    action: 'bindings', mode: 'list', workspaceId: 'ws-main', sessionId: 'sess-2'
  });
  const attachAfterDetach = await callJsonRoute(ctx, '/__worknerve_next/control', 'POST', {
    action: 'bindings', mode: 'prepare', workspaceId: 'ws-main', sessionId: 'sess-2',
    operation: 'attach', revision: list2AfterDetach.body.page.revision,
    version: list2AfterDetach.body.page.version, generation: list2AfterDetach.body.page.generation,
    target: { kind: 'requirement', id: 'REQ-02', requirementId: 'REQ-02' }
  });
  assert.equal(attachAfterDetach.status, 403, 'operation: attach MUST stay blocked after detaching a 1-turn session');
});

test('(d) POST /__worknerve_next/copilot/stream defaults to live llmMode, skips tape/offline providers, passes maxTokens=2048, and streams real SSE chunks', async t => {
  let capturedRequest;
  const mockLlm = {
    async getDefaultModel() {
      // Simulate tape provider being accidentally listed as default; bridge MUST skip it!
      return { provider: 'worknerve-enterprise-tape', model: 'fixed-responses' };
    },
    listProviders() {
      return [
        { id: 'worknerve-enterprise-tape', enabled: true },
        { id: 'disabled-provider', enabled: false },
        { id: 'anthropic-live', enabled: true, configured: true, isDefault: true }
      ];
    },
    async listModels(providerId) {
      if (providerId === 'anthropic-live') return [{ id: 'claude-sonnet-4', isDefault: true }];
      return [];
    },
    async prepareCall(providerId, modelId) {
      assert.equal(providerId, 'anthropic-live');
      assert.equal(modelId, 'claude-sonnet-4');
      return {
        async *stream(req) {
          capturedRequest = req;
          yield { type: 'text-delta', delta: 'REQ-01 ' };
          yield { type: 'text-delta', delta: 'is currently ' };
          yield { type: 'text-delta', delta: 'in progress.' };
        }
      };
    }
  };

  const { ctx, bridge } = await setupEnterpriseHarness(t, { llm: mockLlm });
  assert.equal(bridge.getLlmMode(), 'live', 'default llmMode MUST be live when unset');

  // Reject missing X-WorkNerve-Control: 1
  const forbidden = await callJsonRoute(ctx, '/__worknerve_next/copilot/stream', 'POST', { prompt: 'Status of REQ-01?' }, { skipCsrf: true });
  assert.equal(forbidden.status, 403);

  // Stream real response
  const res = await callJsonRoute(ctx, '/__worknerve_next/copilot/stream', 'POST', {
    prompt: 'Summarize REQ-01 risks',
    history: [{ role: 'user', text: 'Hi' }, { role: 'assistant', text: 'Ready' }],
    focusedReq: 'REQ-01',
    sessionId: 'sess-1',
    workspaceId: 'ws-main'
  });
  assert.equal(res.status, 200);
  assert.match(String(res.headers['Content-Type'] ?? ''), /text\/event-stream/i);
  assert.equal(capturedRequest.maxTokens, 2048);
  assert.equal(capturedRequest.messages.length, 3); // 2 history turns + 1 current user turn

  const events = parseSseText(res.raw);
  const metaEv = events.find(e => e.event === 'meta');
  assert.ok(metaEv, 'Expected event: meta');
  assert.equal(metaEv.data.model, 'anthropic-live/claude-sonnet-4');
  assert.ok(Array.isArray(metaEv.data.liveSessions) && metaEv.data.liveSessions.length >= 2);

  const deltas = events.filter(e => e.event === 'delta').map(e => e.data.text);
  assert.deepEqual(deltas, ['REQ-01 ', 'is currently ', 'in progress.']);

  const doneEv = events.find(e => e.event === 'done');
  assert.ok(doneEv, 'Expected event: done');
  assert.equal(doneEv.data.answerSource, 'llm');
  assert.equal(doneEv.data.answer, 'REQ-01 is currently in progress.');
  assert.equal(doneEv.data.model, 'anthropic-live/claude-sonnet-4');

  // Backward compatibility: POST /__worknerve_next/ask-map also succeeds via improved provider resolution!
  const askRes = await callJsonRoute(ctx, '/__worknerve_next/ask-map', 'POST', {
    prompt: 'Analyze REQ-01 progress and risks',
    focusedReqId: 'REQ-01',
    locale: 'en'
  });
  assert.equal(askRes.status, 200);
  assert.equal(askRes.body.ok, true);
  assert.equal(askRes.body.answerSource, 'llm');
  assert.equal(askRes.body.answer, 'REQ-01 is currently in progress.');
});

test('(e) /copilot/stream scrubs secrets from prompt/delta/done/error AND immediately aborts in-flight LLM on mid-stream revocation', async t => {
  let providerStarted;
  const startedPromise = new Promise(resolve => { providerStarted = resolve; });
  let abortedByRevoke = false;
  let mode = 'scrub';
  let receivedUserText = '';

  const mockLlm = {
    listProviders() {
      return [{ id: 'anthropic-live', enabled: true, configured: true, isDefault: true, defaultModel: 'claude-sonnet-4' }];
    },
    async prepareCall() {
      return {
        async *stream(req) {
          receivedUserText = req.messages.at(-1)?.content?.[0]?.text ?? '';
          if (mode === 'scrub') {
            yield { type: 'text-delta', delta: 'Token Bearer super-secret-jwt-99999 and glpat-leaktoken123456' };
            return;
          }
          if (mode === 'error') {
            throw new Error('Upstream failed with Bearer leak-err-jwt-88888');
          }
          providerStarted();
          await new Promise((resolve) => {
            if (req.signal?.aborted) { abortedByRevoke = true; resolve(); return; }
            req.signal?.addEventListener('abort', () => { abortedByRevoke = true; resolve(); }, { once: true });
          });
        }
      };
    }
  };

  const { ctx, bridge } = await setupEnterpriseHarness(t, { llm: mockLlm });

  // 1. Secret scrubbing on userPrompt, delta, and done
  const scrubRes = await callJsonRoute(ctx, '/__worknerve_next/copilot/stream', 'POST', {
    prompt: 'Check REQ-01 with Bearer client-secret-12345678'
  });
  assert.equal(scrubRes.status, 200);
  assert.equal(receivedUserText.includes('client-secret-12345678'), false, 'userPrompt sent to LLM must scrub secrets');
  assert.equal(scrubRes.raw.includes('super-secret-jwt-99999'), false, 'delta/done must scrub Bearer tokens');
  assert.equal(scrubRes.raw.includes('glpat-leaktoken123456'), false, 'delta/done must scrub glpat tokens');
  assert.match(scrubRes.raw, /\[REDACTED\]/);

  // 2. Secret scrubbing on error event
  mode = 'error';
  const errRes = await callJsonRoute(ctx, '/__worknerve_next/copilot/stream', 'POST', { prompt: 'Trigger provider error' });
  assert.equal(errRes.status, 200);
  assert.equal(errRes.raw.includes('leak-err-jwt-88888'), false, 'error event must scrub secrets');
  assert.ok(parseSseText(errRes.raw).some(e => e.event === 'error' && String(e.data.message).includes('[REDACTED]')));

  // 3. Mid-flight revocation aborts provider AbortSignal immediately and emits event: closed + response.end()
  mode = 'hang';
  const inFlight = callJsonRoute(ctx, '/__worknerve_next/copilot/stream', 'POST', { prompt: 'Wait while revoked' });
  await startedPromise;
  bridge.revokeSubject();
  const revokedRes = await inFlight;
  assert.equal(abortedByRevoke, true, 'mid-flight revocation MUST immediately abort in-flight LLM AbortSignal');
  assert.ok(parseSseText(revokedRes.raw).some(e => e.event === 'closed' && e.data.reason === 'revoked'));
});

test('(f) GET /copilot/transcript returns scrubbed real DSH snapshotEvents() turns, emits session-transcript SSE, and /copilot/stream supports both dsh-native dispatch and map-llm-bridge transcript context', async t => {
  let capturedLlmRequest;
  const mockLlm = {
    listProviders() {
      return [{ id: 'anthropic-live', enabled: true, configured: true, isDefault: true, defaultModel: 'claude-sonnet-4' }];
    },
    async prepareCall() {
      return {
        async *stream(req) {
          capturedLlmRequest = req;
          yield { type: 'text-delta', delta: 'Bridge reply using DSH history.' };
        }
      };
    }
  };

  const { ctx, sessions } = await setupEnterpriseHarness(t, { llm: mockLlm });

  // Populate sess-1 with real chronological DSH events including tool call/result & secrets to scrub
  const sess1Events = [
    { seq: 1, type: 'session/title', data: { title: 'Payment Investigation' } },
    {
      seq: 2,
      type: 'user/message',
      timestamp: '2026-12-29T10:00:00Z',
      data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'Check REQ-01 with Bearer dsh-user-secret-token-77777' }] }
    },
    {
      seq: 3,
      type: 'tool/call',
      timestamp: '2026-12-29T10:00:02Z',
      data: { name: 'worknerve_current_business', arguments: { action: 'summary', token: 'glpat-secret-tool-arg-123456' } }
    },
    {
      seq: 4,
      type: 'tool/result',
      timestamp: '2026-12-29T10:00:03Z',
      data: { name: 'worknerve_current_business', output: 'REQ-01 is in-progress (Bearer leak-tool-out-99999)' }
    },
    {
      seq: 5,
      type: 'assistant/message',
      timestamp: '2026-12-29T10:00:05Z',
      data: { content: [{ type: 'text', text: 'REQ-01 settlement review is in progress.' }] }
    }
  ];
  sessions.set('sess-1', {
    id: 'sess-1',
    header: { id: 'sess-1', title: 'Payment session', createdAt: 1000, origin: 'user' },
    snapshotEvents: () => sess1Events
  });

  // 1. GET /__worknerve_next/copilot/transcript returns scrubbed chronological turns
  const trRes = await callJsonRoute(ctx, '/__worknerve_next/copilot/transcript?sessionId=sess-1', 'GET');
  assert.equal(trRes.status, 200);
  assert.equal(trRes.body.ok, true);
  assert.equal(trRes.body.sessionId, 'sess-1');
  assert.equal(trRes.body.title, 'Payment Investigation');
  assert.equal(trRes.body.workspaceId, 'ws-main');
  assert.equal(trRes.body.mode, 'map-llm-bridge');
  assert.ok(trRes.body.turns.length >= 2);
  assert.equal(trRes.body.turns[0].role, 'user');
  assert.equal(trRes.body.turns[0].fromDsh, true);
  assert.equal(trRes.body.turns[0].text.includes('dsh-user-secret-token-77777'), false, 'user turn must scrub Bearer token');
  assert.match(trRes.body.turns[0].text, /\[REDACTED\]/);
  const fullTranscriptJson = JSON.stringify(trRes.body.turns);
  assert.equal(fullTranscriptJson.includes('glpat-secret-tool-arg-123456'), false, 'tool/call must scrub glpat secret');
  assert.equal(fullTranscriptJson.includes('leak-tool-out-99999'), false, 'tool/result must scrub Bearer secret');
  assert.ok(fullTranscriptJson.includes('worknerve_current_business'), 'tool call/result summary must be present');

  // 2. Graceful fallback to sessionPersistence.read() when session is not live in ctx.sessions
  const persistenceReadCalls = [];
  ctx.sessionPersistence = {
    async read(sid) {
      persistenceReadCalls.push(sid);
      if (sid !== 'sess-archived-persisted') return undefined;
      return {
        header: { id: sid, title: 'Persisted History', workspaceId: 'ws-main' },
        events: [
          { seq: 1, type: 'user/message', data: { content: [{ type: 'text', text: 'Persisted user turn' }] } },
          { seq: 2, type: 'assistant/message', data: { content: [{ type: 'text', text: 'Persisted assistant turn' }] } }
        ]
      };
    }
  };
  const persistedRes = await callJsonRoute(ctx, '/__worknerve_next/copilot/transcript?sessionId=sess-archived-persisted', 'GET');
  assert.equal(persistedRes.status, 200);
  assert.equal(persistedRes.body.title, 'Persisted History');
  assert.equal(persistedRes.body.turns.length, 2);
  assert.equal(persistedRes.body.turns[1].text, 'Persisted assistant turn');

  // 2b. Invalid / path-traversal sessionId MUST fail closed with 400 and NEVER invoke sessionPersistence.read
  const readCountBeforeInvalid = persistenceReadCalls.length;
  for (const badId of ['../etc/passwd', '..', '.', 'sess/bad']) {
    const badRes = await callJsonRoute(
      ctx,
      `/__worknerve_next/copilot/transcript?sessionId=${encodeURIComponent(badId)}`,
      'GET'
    );
    assert.equal(badRes.status, 400, `Expected 400 for invalid sessionId ${badId}`);
    assert.equal(badRes.body.reason, 'invalid-session-id');
  }
  assert.equal(persistenceReadCalls.length, readCountBeforeInvalid, 'sessionPersistence.read MUST NOT be called for invalid sessionId');

  // 3. map-llm-bridge stream injects real DSH transcript turns into LLM history + returns carryOverTurns
  const bridgeStream = await callJsonRoute(ctx, '/__worknerve_next/copilot/stream', 'POST', {
    prompt: 'What is the next step?',
    sessionId: 'sess-1',
    workspaceId: 'ws-main'
  });
  assert.equal(bridgeStream.status, 200);
  const bridgeEvs = parseSseText(bridgeStream.raw);
  const bridgeMeta = bridgeEvs.find(e => e.event === 'meta');
  assert.equal(bridgeMeta?.data.mode, 'map-llm-bridge');
  assert.ok(capturedLlmRequest.messages.length >= 3, 'LLM request must include authoritative DSH transcript history');
  assert.ok(
    capturedLlmRequest.messages.some(m => m.content?.[0]?.text?.includes('REQ-01 settlement review is in progress.')),
    'DSH transcript assistant turn must be supplied as authoritative history'
  );
  const bridgeDone = bridgeEvs.find(e => e.event === 'done');
  assert.equal(bridgeDone?.data.mode, 'map-llm-bridge');
  assert.ok(Array.isArray(bridgeDone?.data.carryOverTurns) && bridgeDone.data.carryOverTurns.length === 2);

  // 4. session/event emits lightweight session-transcript notification over ?bindings=1 SSE
  const sse = openSseRoute(ctx, '/__worknerve_next/events?bindings=1');
  ctx.emit('session/event', { id: 'sess-1' }, { type: 'assistant/message', seq: 6, data: { content: [{ type: 'text', text: 'Live update' }] } });
  const trNotify = sse.parseEvents().find(e => e.event === 'session-transcript' && e.data.sessionId === 'sess-1');
  assert.ok(trNotify, 'Expected session-transcript SSE notification on assistant/message');
  assert.equal(trNotify.data.eventType, 'assistant/message');
  sse.response.simulateClientDisconnect();

  // 5. Real native DSH dispatch (agent.send) switches mode to 'dsh-native' and streams live session/event deltas
  const dispatchedPrompts = [];
  const origGetAgent = ctx.agents.get;
  ctx.agents.get = id => {
    if (id === 'sess-2') {
      return {
        id: 'sess-2',
        session: sessions.get('sess-2'),
        async send(text) {
          dispatchedPrompts.push(text);
          queueMicrotask(() => {
            ctx.emit('session/event', { id: 'sess-2' }, { type: 'assistant/delta', data: { delta: 'Native DSH ' } });
            ctx.emit('session/event', { id: 'sess-2' }, { type: 'assistant/delta', data: { delta: 'response!' } });
            ctx.emit('session/event', { id: 'sess-2' }, { type: 'turn/end', data: { reason: { kind: 'completed' } } });
          });
        }
      };
    }
    return origGetAgent(id);
  };

  const nativeTr = await callJsonRoute(ctx, '/__worknerve_next/copilot/transcript?sessionId=sess-2', 'GET');
  assert.equal(nativeTr.body.mode, 'dsh-native');

  const nativeStream = await callJsonRoute(ctx, '/__worknerve_next/copilot/stream', 'POST', {
    prompt: 'Run native check on REQ-01',
    sessionId: 'sess-2',
    workspaceId: 'ws-main'
  });
  assert.equal(nativeStream.status, 200);
  assert.deepEqual(dispatchedPrompts, ['Run native check on REQ-01']);
  const nativeEvs = parseSseText(nativeStream.raw);
  assert.equal(nativeEvs.find(e => e.event === 'meta')?.data.mode, 'dsh-native');
  assert.deepEqual(nativeEvs.filter(e => e.event === 'delta').map(e => e.data.text), ['Native DSH ', 'response!']);
  const nativeDone = nativeEvs.find(e => e.event === 'done');
  assert.equal(nativeDone?.data.mode, 'dsh-native');
  assert.equal(nativeDone?.data.answerSource, 'dsh-native');
  assert.equal(nativeDone?.data.answer, 'Native DSH response!');
});

test('(g) worknerve_current_business propose_unbind & propose_rebind create ProposalEnvelope with 0 mutation until human POST /proposals/confirm (honoring anti-rebind fence)', async t => {
  const { ctx, bridge } = await setupEnterpriseHarness(t);
  const tool = ctx._tools.get('worknerve_current_business');
  assert.ok(tool);

  // Bind sess-1 to REQ-01 (0 completed turns)
  const bind1 = await callJsonRoute(ctx, '/__worknerve_next/session-binding', 'POST', {
    workspaceId: 'ws-main',
    sessionId: 'sess-1',
    target: { kind: 'requirement', id: 'REQ-01', requirementId: 'REQ-01' }
  });
  assert.equal(bind1.status, 200);

  // 1. Agent proposes rebind to REQ-02 -> 0 mutation before human confirmation!
  const rebindPropRaw = await tool.execute(
    { action: 'propose_rebind', targetId: 'REQ-02', reason: 'Conversation shifted to Checkout Latency Fix' },
    { sessionId: 'sess-1' }
  );
  const rebindProp = JSON.parse(rebindPropRaw);
  assert.equal(rebindProp.ok, true);
  assert.equal(rebindProp.pendingHumanConfirmation, true);
  assert.equal(rebindProp.action, 'propose_rebind');
  assert.ok(rebindProp.proposalId);

  // Still bound to REQ-01 before human confirms!
  const beforeConfirmRebind = bridge.listSessionBindings().find(r => r.sessionId === 'sess-1');
  assert.equal(beforeConfirmRebind?.targetId, 'REQ-01');

  // Human confirms rebind (0 completed turns -> succeeds!)
  const rebindConfirm = await callJsonRoute(ctx, '/__worknerve_next/proposals/confirm', 'POST', {
    proposalId: rebindProp.proposalId
  });
  assert.equal(rebindConfirm.status, 200, JSON.stringify(rebindConfirm.body));
  assert.equal(rebindConfirm.body.action, 'propose_rebind');
  assert.equal(bridge.listSessionBindings().find(r => r.sessionId === 'sess-1')?.targetId, 'REQ-02');

  // 2. Complete 1 turn on sess-1 -> propose_rebind to REQ-03 MUST hit 409 anti-rebind-locked on confirm!
  ctx.emit('session/event', { id: 'sess-1' }, { type: 'turn/start', seq: 1, data: { turn: 1 } });
  ctx.emit('session/event', { id: 'sess-1' }, { type: 'turn/end', seq: 2, data: { reason: { kind: 'completed' } } });

  const lockedProp = JSON.parse(await tool.execute(
    { action: 'propose_rebind', targetId: 'REQ-03', reason: 'Try rebind after 1 turn' },
    { sessionId: 'sess-1' }
  ));
  assert.equal(lockedProp.pendingHumanConfirmation, true);
  const lockedConfirm = await callJsonRoute(ctx, '/__worknerve_next/proposals/confirm', 'POST', {
    proposalId: lockedProp.proposalId
  });
  assert.equal(lockedConfirm.status, 409);
  assert.deepEqual(lockedConfirm.body, { ok: false, reason: 'anti-rebind-locked' });
  assert.equal(bridge.listSessionBindings().find(r => r.sessionId === 'sess-1')?.targetId, 'REQ-02');

  // 3. Agent proposes unbind on sess-1 -> 0 mutation until human confirms, then detaches with anti-rebind exemption!
  const unbindProp = JSON.parse(await tool.execute(
    { action: 'propose_unbind', reason: 'User wants general chat without binding' },
    { sessionId: 'sess-1' }
  ));
  assert.equal(unbindProp.ok, true);
  assert.equal(unbindProp.pendingHumanConfirmation, true);
  assert.equal(unbindProp.action, 'propose_unbind');
  assert.equal(bridge.listSessionBindings().find(r => r.sessionId === 'sess-1')?.status, 'bound', '0 mutation before confirm');

  const unbindConfirm = await callJsonRoute(ctx, '/__worknerve_next/proposals/confirm', 'POST', {
    proposalId: unbindProp.proposalId
  });
  assert.equal(unbindConfirm.status, 200, JSON.stringify(unbindConfirm.body));
  assert.equal(unbindConfirm.body.action, 'propose_unbind');
  assert.equal(unbindConfirm.body.detached, true);
  assert.ok(typeof unbindConfirm.body.antiRebindUntilEpoch === 'number' && unbindConfirm.body.antiRebindUntilEpoch > Date.now());
  const detachedRow = bridge.listSessionBindings().find(r => r.sessionId === 'sess-1');
  assert.equal(detachedRow?.status, 'detached');
});

test('(h) publish-gate, publish-gate-request, and publish-gate-resolved bridge events forward over /__worknerve_next/events?bindings=1 only when authorized', async t => {
  const { ctx, bridge } = await setupEnterpriseHarness(t);

  // Intercept bridge.subscribe to capture host.ts's listener via a wrapped bridge on a fresh route test
  const listeners = new Set();
  const origSubscribe = bridge.subscribe.bind(bridge);
  const wrappedBridge = Object.create(bridge, {
    subscribe: {
      value(fn) {
        listeners.add(fn);
        const off = origSubscribe(fn);
        return () => { listeners.delete(fn); off(); };
      }
    }
  });
  const ctx2 = createFakeDshContext({ workspaces: [], sessions: new Map() });
  t.after(async () => { await ctx2._disposeAll(); });
  await installWorkbenchWithEnterprise(ctx2, wrappedBridge);

  const bindingsSse = openSseRoute(ctx2, '/__worknerve_next/events?bindings=1');
  const workspaceSse = openSseRoute(ctx2, '/__worknerve_next/events');

  const sampleProposal = {
    proposalId: 'pub-prop-1',
    kind: 'publish-gate',
    subject: bridge.getSubject(),
    spaceId: 's_root',
    authGeneration: bridge.getAuthGeneration(),
    expiresAt: new Date(Date.now() + 300_000).toISOString(),
    summary: 'Publish enterprise adapter to GitLab',
    payloadHash: 'sha256:abc',
    payload: { mode: 'branch-and-mr' }
  };

  for (const fn of listeners) {
    fn({ kind: 'publish-gate', subject: bridge.getSubject(), proposal: sampleProposal });
    fn({ kind: 'publish-gate-request', subject: bridge.getSubject(), proposal: { ...sampleProposal, proposalId: 'pub-prop-2' } });
    fn({ kind: 'publish-gate-resolved', subject: bridge.getSubject(), proposalId: 'pub-prop-1', approved: true, cancelled: false });
  }

  const bindEvs = bindingsSse.parseEvents();
  const pg1 = bindEvs.find(e => e.event === 'publish-gate' && e.data.proposalId === 'pub-prop-1');
  const pg2 = bindEvs.find(e => e.event === 'publish-gate-request' && e.data.proposalId === 'pub-prop-2');
  const pgRes = bindEvs.find(e => e.event === 'publish-gate-resolved' && e.data.proposalId === 'pub-prop-1');
  assert.ok(pg1, 'Expected publish-gate SSE event on ?bindings=1');
  assert.equal(pg1.data.kind, 'publish-gate');
  assert.ok(pg2, 'Expected publish-gate-request SSE event on ?bindings=1');
  assert.ok(pgRes, 'Expected publish-gate-resolved SSE event on ?bindings=1');
  assert.equal(pgRes.data.approved, true);

  // Non-bindings workspace SSE must NOT receive publish-gate events
  const wsEvs = workspaceSse.parseEvents();
  assert.equal(wsEvs.some(e => e.event === 'publish-gate' || e.event === 'publish-gate-resolved'), false);

  bindingsSse.response.simulateClientDisconnect();
  workspaceSse.response.simulateClientDisconnect();
  void ctx;
});
