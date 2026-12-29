import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import {
  createEnterpriseRuntimeHost
} from '../../packages/dsh-plugin/src/backend/enterprise-runtime/runtime-host.ts';
import { installWorkbenchWithEnterprise } from '../../packages/dsh-plugin/src/backend/host.ts';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..');

function makeTempDir(prefix) {
  return mkdtempSync(join(tmpdir(), prefix));
}

async function startMockDeliveryServer(stateRef) {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname === '/bundle') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(stateRef.current));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ requirements: [], codeActivities: [], deliveryRecords: [] }));
  });
  await new Promise(resolveListen => server.listen(0, '127.0.0.1', resolveListen));
  const addr = server.address();
  return {
    server,
    host: `127.0.0.1:${addr.port}`,
    close: () => new Promise(resolveClose => { server.closeAllConnections?.(); server.close(() => resolveClose()); })
  };
}

function createMockDeliveryPlugin() {
  return {
    manifest: {
      pluginId: 'mock-delivery-portal',
      pluginVersion: '1.0.0',
      protocolVersion: '0.2.0-rc.2',
      sdkVersion: '1.0.0-draft',
      readOnly: true,
      supportedAuthModes: ['token'],
      operations: [{ key: 'portal.bundle.read', method: 'GET', readOnly: true }],
      capabilities: [{
        key: 'requirements.read',
        streamKey: 'requirements',
        dependsOn: [],
        modes: ['baseline', 'incremental'],
        cursorContractVersion: '1',
        operationKeys: ['portal.bundle.read']
      }],
      mapperVersion: '1'
    },
    connector: {
      async check() { return { ok: true, value: { status: 'ok', serverVersion: '1.0' } }; },
      async readPage(ctx, _req, port) {
        const res = await port.read('portal.bundle.read', {}, ctx.signal);
        if (!res.ok) return res;
        const payload = res.value?.data ?? res.value ?? {};
        return {
          ok: true,
          value: {
            observations: [{
              source: {
                sourceInstanceId: ctx.sourceInstanceId,
                resourceType: 'bundle',
                externalId: 'bundle-1',
                revision: String(payload.revision ?? '1')
              },
              record: payload,
              observedAt: ctx.observedAt
            }],
            coverage: 'complete'
          }
        };
      }
    },
    mapper: {
      map(input) {
        const requirements = [];
        const codeActivities = [];
        const deliveryRecords = [];
        const linkHints = [];
        for (const obs of input.observations) {
          const rec = obs.record ?? {};
          for (const r of (rec.requirements ?? [])) {
            requirements.push({
              kind: 'work.requirement',
              id: r.id,
              displayId: r.id,
              title: r.title,
              state: { phase: 'in-progress', completion: 'not-complete', sourceState: 'open' },
              plannedDate: r.plannedDate ?? '2026-12-30',
              ownerRef: r.ownerRef ?? 'owner-1',
              source: { ...obs.source, resourceType: 'requirement', externalId: r.id },
              evidenceRefs: ['ev-portal'],
              groupKey: r.groupKey ?? 'core'
            });
          }
          for (const c of (rec.codeActivities ?? [])) {
            codeActivities.push({
              kind: 'code.merge-request',
              id: c.id,
              repository: c.repository ?? 'pay-core',
              title: c.title,
              branch: c.branch,
              authorRef: 'owner-1',
              mergedAt: c.mergedAt ?? '2026-12-29T09:30:00Z',
              source: { ...obs.source, resourceType: 'gitlab.mr', externalId: c.externalId ?? c.id },
              evidenceRefs: ['ev-mr'],
              groupKey: c.groupKey ?? 'core'
            });
            if (c.requirementId) {
              linkHints.push({
                hintId: `hint-${c.id}-${c.requirementId}`,
                fromKind: 'code.merge-request',
                fromId: c.id,
                sourceInstanceId: obs.source.sourceInstanceId,
                relationType: 'implements',
                targetKind: 'work.requirement',
                matchMode: 'exact-id',
                rawValue: c.requirementId,
                ruleId: 'explicit-mr-ref',
                evidenceRef: 'ev-mr'
              });
            }
          }
          for (const d of (rec.deliveryRecords ?? [])) {
            deliveryRecords.push({
              kind: 'delivery.build',
              id: d.id,
              jobName: d.jobName,
              environment: d.environment,
              status: d.status,
              observedAt: d.observedAt ?? '2026-12-29T10:15:00Z',
              source: { ...obs.source, resourceType: 'jenkins.build', externalId: d.externalId ?? d.id },
              evidenceRefs: ['ev-build'],
              groupKey: d.groupKey ?? 'core'
            });
            if (d.requirementId) {
              linkHints.push({
                hintId: `hint-${d.id}-${d.requirementId}`,
                fromKind: 'delivery.build',
                fromId: d.id,
                sourceInstanceId: obs.source.sourceInstanceId,
                relationType: 'verifies',
                targetKind: 'work.requirement',
                matchMode: 'exact-id',
                rawValue: d.requirementId,
                ruleId: 'explicit-build-ref',
                evidenceRef: 'ev-build'
              });
            }
          }
        }
        return {
          requirements,
          tasks: [],
          codeActivities,
          deliveryRecords,
          calendars: [],
          linkHints,
          diagnostics: []
        };
      }
    }
  };
}

function makeManifest(host) {
  return {
    formatVersion: '1',
    packageId: 'enterprise.wave4.test',
    packageVersion: '1.0.0',
    scope: 'enterprise',
    protocolVersion: '0.2.0-rc.2',
    sdkVersion: '1.0.0-draft',
    plugins: [{ pluginId: 'mock-delivery-portal', pluginVersion: '1.0.0' }],
    topology: [{
      instanceId: 'portal-main',
      sourceInstanceId: 'portal-main',
      pluginId: 'mock-delivery-portal',
      pluginVersion: '1.0.0',
      label: 'Portal Main',
      authMode: 'token',
      allowedHosts: [host],
      allowedOperations: ['portal.bundle.read'],
      scopeConfig: { baseUrl: `http://${host}`, project: 'pay-core' }
    }],
    semantics: [],
    correlationRules: [],
    identityRules: [],
    standards: [],
    authorities: [],
    consumptionHints: [],
    fixtures: [],
    evidenceRefs: ['ev-wave4']
  };
}

function createFakeDshContext({ workspaces = [], sessions = new Map() } = {}) {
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

function openSseRoute(ctx, urlPath) {
  const pathOnly = urlPath.split('?')[0];
  const handler = ctx._routes.get(pathOnly);
  assert.ok(handler, `Missing SSE route handler for ${pathOnly}`);
  const closeListeners = new Set();
  const chunks = [];
  const response = {
    destroyed: false,
    writableEnded: false,
    writableNeedDrain: false,
    writeHead() { return this; },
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
  const request = { method: 'GET', url: urlPath, headers: { host: '127.0.0.1:4100' } };
  void Promise.resolve(handler(request, response));
  return {
    response,
    parseEvents() {
      const blocks = chunks.join('').split('\n\n').filter(b => b.trim().length > 0 && !b.trim().startsWith(':'));
      return blocks.map(block => {
        let event = 'message';
        let dataStr = '';
        for (const line of block.split('\n')) {
          if (line.startsWith('event: ')) event = line.slice(7).trim();
          else if (line.startsWith('data: ')) dataStr += line.slice(6);
        }
        let data = dataStr;
        try { data = JSON.parse(dataStr); } catch { /* raw */ }
        return { event, data };
      });
    }
  };
}

async function setupWave4Harness(t, { bundleData, gitRepoDir } = {}) {
  const root = makeTempDir('wn-wave4-');
  const dataDir = join(root, 'data');
  const pkgDir = join(root, 'pkg');
  const wsDir = gitRepoDir ?? join(root, 'workspace-neutral');
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(pkgDir, { recursive: true });
  mkdirSync(wsDir, { recursive: true });

  const stateRef = {
    current: bundleData ?? {
      revision: 1,
      requirements: [
        { id: 'REQ-501', title: 'Settlement Reconciliation Pipeline', plannedDate: '2026-12-30', groupKey: 'settlement-core' },
        { id: 'REQ-502', title: 'Checkout Latency Optimization', plannedDate: '2027-01-05', groupKey: 'checkout-core' }
      ],
      codeActivities: [
        {
          id: 'mr-108',
          externalId: '!108',
          title: 'MR !108 Settlement idempotency guard (merged)',
          branch: 'feat/REQ-501-settlement',
          requirementId: 'REQ-501',
          mergedAt: '2026-12-29T09:30:00Z',
          groupKey: 'settlement-core'
        }
      ],
      deliveryRecords: [
        {
          id: 'build-42',
          externalId: '42',
          jobName: 'pay-core-sit',
          environment: 'SIT',
          status: 'failed',
          requirementId: 'REQ-501',
          observedAt: '2026-12-29T10:15:00Z',
          groupKey: 'settlement-core'
        }
      ]
    }
  };

  const srv = await startMockDeliveryServer(stateRef);
  const manifest = makeManifest(srv.host);
  const sessions = new Map();
  const workspaces = [
    {
      id: 'ws-main',
      title: 'general-workspace',
      cwd: wsDir,
      sessionIds: ['sess-1', 'sess-2', 'sess-3']
    }
  ];
  sessions.set('sess-1', { id: 'sess-1', header: { id: 'sess-1', title: 'General chat 1', createdAt: 1000, origin: 'user' }, snapshotEvents: () => [] });
  sessions.set('sess-2', { id: 'sess-2', header: { id: 'sess-2', title: 'General chat 2', createdAt: 2000, origin: 'user' }, snapshotEvents: () => [] });
  sessions.set('sess-3', { id: 'sess-3', header: { id: 'sess-3', title: 'General chat 3', createdAt: 3000, origin: 'user' }, snapshotEvents: () => [] });

  const ctx = createFakeDshContext({ workspaces, sessions });
  t.after(async () => {
    await ctx._disposeAll();
    await srv.close();
    rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  });

  const host = createEnterpriseRuntimeHost({
    businessDbPath: join(dataDir, 'enterprise-adapter.sqlite'),
    credentialDbPath: join(dataDir, 'personal-credentials.sqlite'),
    defaultSubject: 'wave4-user',
    role: 'workbench',
    endpointsConfig: {
      'portal-main::portal.bundle.read': { method: 'GET', baseUrl: `http://${srv.host}`, path: '/bundle' }
    },
    plugins: [createMockDeliveryPlugin()]
  });
  const { bridge } = await host.applyWithService(ctx, { suppressReadyLog: true });
  await installWorkbenchWithEnterprise(ctx, bridge);

  writeFileSync(join(pkgDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  const staged = await callJsonRoute(ctx, '/__worknerve_enterprise/install-from-source', 'POST', {
    source: pkgDir, kind: 'local-dir'
  }, { ownerHeader: true });
  assert.equal(staged.status, 200);
  const approved = await callJsonRoute(ctx, '/__worknerve_enterprise/install-from-source', 'POST', {
    source: pkgDir, kind: 'local-dir', approve: true, expectedDigest: staged.body.digest, approvedBy: 'owner-wave4'
  }, { ownerHeader: true });
  assert.equal(approved.status, 200);
  await callJsonRoute(ctx, '/__worknerve_enterprise/connect-source', 'POST', {
    sourceInstanceId: 'portal-main', method: 'token', secret: 'tok-wave4-secret', autoSync: false
  });
  await bridge.triggerSync('wave4-user', { force: true });

  return { root, ctx, bridge, sessions, workspaces, stateRef };
}

test('(1) Live user/message mentioning REQ-501 and session/rename immediately update getSessionBrief recognition and emit SSE changed', async t => {
  const { ctx } = await setupWave4Harness(t);

  // Initially unbound sess-1 has 0 suggestions
  const initialBrief = await callJsonRoute(ctx, '/__worknerve_next/session-brief?sessionId=sess-1', 'GET');
  assert.equal(initialBrief.status, 200);
  assert.equal(initialBrief.body.brief.bound, false);
  assert.equal(initialBrief.body.brief.suggestions.length, 0);

  const sse = openSseRoute(ctx, '/__worknerve_next/events?bindings=1');
  const beforeChangedCount = sse.parseEvents().filter(e => e.event === 'changed').length;

  // User mentions REQ-501 in live chat -> MUST immediately re-score and emit SSE changed!
  ctx.emit(
    'session/event',
    { id: 'sess-1' },
    {
      type: 'user/message',
      seq: 1,
      data: {
        source: { kind: 'user' },
        content: [{ type: 'text', text: 'Can we check why REQ-501 failed in SIT?' }]
      }
    }
  );

  const afterChangedCount = sse.parseEvents().filter(e => e.event === 'changed').length;
  assert.ok(afterChangedCount > beforeChangedCount, 'Live user/message mentioning REQ-501 MUST emit SSE changed');

  const updatedBrief = await callJsonRoute(ctx, '/__worknerve_next/session-brief?sessionId=sess-1', 'GET');
  assert.equal(updatedBrief.status, 200);
  assert.equal(updatedBrief.body.brief.bound, false);
  assert.ok(updatedBrief.body.brief.suggestions.length >= 1, 'Expected live suggestion for REQ-501');
  assert.equal(updatedBrief.body.brief.suggestions[0].id, 'REQ-501');
  assert.equal(updatedBrief.body.brief.suggestions[0].confidence, 'high');
  assert.ok(
    updatedBrief.body.brief.suggestions[0].reasons.some(r => r.includes('REQ-501')),
    `Expected reason referencing REQ-501, got: ${JSON.stringify(updatedBrief.body.brief.suggestions[0].reasons)}`
  );

  // Session rename mentioning REQ-502 on sess-2 ALSO triggers live recognition + SSE changed!
  const beforeRenameChanged = sse.parseEvents().filter(e => e.event === 'changed').length;
  ctx.emit('session/event', { id: 'sess-2' }, { type: 'session/rename', seq: 1, data: { title: 'Investigate REQ-502 latency' } });
  const afterRenameChanged = sse.parseEvents().filter(e => e.event === 'changed').length;
  assert.ok(afterRenameChanged > beforeRenameChanged, 'session/rename mentioning REQ-502 MUST emit SSE changed');

  const sess2Brief = await callJsonRoute(ctx, '/__worknerve_next/session-brief?sessionId=sess-2', 'GET');
  assert.equal(sess2Brief.body.brief.suggestions[0]?.id, 'REQ-502');

  sse.response.simulateClientDisconnect();
});

test('(2) GET /__worknerve_next/target-sessions returns linked, suggested (recognized unbound), and activeSession states + fails closed on revoke', async t => {
  const gitDir = makeTempDir('wn-wave4-git-');
  t.after(() => rmSync(gitDir, { recursive: true, force: true, maxRetries: 5 }));
  execFileSync('git', ['init', '-b', 'main'], { cwd: gitDir, stdio: 'ignore', windowsHide: true });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: gitDir, stdio: 'ignore', windowsHide: true });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: gitDir, stdio: 'ignore', windowsHide: true });
  writeFileSync(join(gitDir, 'README.md'), 'init\n', 'utf8');
  execFileSync('git', ['add', '.'], { cwd: gitDir, stdio: 'ignore', windowsHide: true });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: gitDir, stdio: 'ignore', windowsHide: true });

  const { ctx, bridge } = await setupWave4Harness(t, { gitRepoDir: gitDir });

  // Bind sess-1 to REQ-501
  const bindRes = await callJsonRoute(ctx, '/__worknerve_next/quick-bind', 'POST', {
    workspaceId: 'ws-main',
    sessionId: 'sess-1',
    target: { kind: 'requirement', id: 'REQ-501', requirementId: 'REQ-501' }
  });
  assert.equal(bindRes.status, 200);

  // Leave sess-2 unbound, but mention REQ-501 so it is recognized as suggested!
  ctx.emit('session/event', { id: 'sess-2' }, {
    type: 'user/message',
    seq: 1,
    data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'Working on REQ-501 settlement reconciliation' }] }
  });

  // Query target-sessions for REQ-501 with sess-3 as active unbound session
  const panoRes = await callJsonRoute(
    ctx,
    '/__worknerve_next/target-sessions?targetKind=requirement&targetId=REQ-501&requirementId=REQ-501&activeSessionId=sess-3',
    'GET'
  );
  assert.equal(panoRes.status, 200);
  assert.equal(panoRes.body.status, 'ok');
  assert.equal(panoRes.body.linked.length, 1);
  assert.equal(panoRes.body.linked[0].sessionId, 'sess-1');
  assert.equal(panoRes.body.linked[0].workspaceId, 'ws-main');
  assert.equal(panoRes.body.linked[0].gitBranch, 'main');
  assert.equal(panoRes.body.linked[0].completedTurns, 0);

  assert.equal(panoRes.body.suggested.length, 1);
  assert.equal(panoRes.body.suggested[0].sessionId, 'sess-2');
  assert.equal(panoRes.body.suggested[0].confidence, 'high');
  assert.ok(panoRes.body.suggested[0].reasons.length >= 1);
  assert.equal(panoRes.body.suggested[0].sessionTitle, 'General chat 2');

  assert.ok(panoRes.body.activeSession);
  assert.equal(panoRes.body.activeSession.sessionId, 'sess-3');
  assert.equal(panoRes.body.activeSession.status, 'unbound');
  assert.equal(panoRes.body.activeSession.antiRebindLocked, false);

  // Bind sess-3 to REQ-502 and complete 1 turn -> activeSession on REQ-501 MUST report locked-other!
  await callJsonRoute(ctx, '/__worknerve_next/quick-bind', 'POST', {
    workspaceId: 'ws-main',
    sessionId: 'sess-3',
    target: { kind: 'requirement', id: 'REQ-502', requirementId: 'REQ-502' }
  });
  ctx.emit('session/event', { id: 'sess-3' }, { type: 'turn/start', seq: 1, data: { turn: 1 } });
  ctx.emit('session/event', { id: 'sess-3' }, { type: 'turn/end', seq: 2, data: { reason: { kind: 'completed' } } });

  const lockedPano = await callJsonRoute(
    ctx,
    '/__worknerve_next/target-sessions?targetKind=requirement&targetId=REQ-501&requirementId=REQ-501&activeSessionId=sess-3',
    'GET'
  );
  assert.equal(lockedPano.status, 200);
  assert.equal(lockedPano.body.activeSession.status, 'locked-other');
  assert.equal(lockedPano.body.activeSession.antiRebindLocked, true);
  assert.equal(lockedPano.body.activeSession.boundTarget?.id, 'REQ-502');

  // Revoked subject MUST fail closed with 403
  bridge.revokeSubject();
  const revokedPano = await callJsonRoute(
    ctx,
    '/__worknerve_next/target-sessions?targetKind=requirement&targetId=REQ-501&requirementId=REQ-501',
    'GET'
  );
  assert.equal(revokedPano.status, 403);
  assert.equal(revokedPano.body.reason, 'grant-required');
});

test('(3) Bound getSessionBrief returns epistemicState, deliverySignals (failed Jenkins build + merged MR), and painAlerts (build-failure, reschedule, quarantine)', async t => {
  const { ctx, bridge, stateRef } = await setupWave4Harness(t);

  // Bind sess-1 to REQ-501
  const bindRes = await callJsonRoute(ctx, '/__worknerve_next/quick-bind', 'POST', {
    workspaceId: 'ws-main',
    sessionId: 'sess-1',
    target: { kind: 'requirement', id: 'REQ-501', requirementId: 'REQ-501' }
  });
  assert.equal(bindRes.status, 200);

  const briefRes = await callJsonRoute(ctx, '/__worknerve_next/session-brief?sessionId=sess-1', 'GET');
  assert.equal(briefRes.status, 200);
  const brief = briefRes.body.brief;
  assert.equal(brief.bound, true);
  assert.equal(brief.epistemicState, 'clean');

  // deliverySignals (max 3) include failed Jenkins build + merged GitLab MR
  assert.ok(Array.isArray(brief.deliverySignals));
  assert.ok(brief.deliverySignals.length >= 2 && brief.deliverySignals.length <= 3);
  const failBuild = brief.deliverySignals.find(s => s.kind === 'build' && s.tone === 'fail');
  assert.ok(failBuild, `Expected failed build signal, got: ${JSON.stringify(brief.deliverySignals)}`);
  assert.match(failBuild.label, /SIT.*42.*fail/i);
  const mergedMr = brief.deliverySignals.find(s => s.kind === 'mr' && s.tone === 'ok');
  assert.ok(mergedMr, `Expected merged MR signal, got: ${JSON.stringify(brief.deliverySignals)}`);

  // painAlerts include build-failure reflex warning
  assert.ok(Array.isArray(brief.painAlerts));
  assert.ok(
    brief.painAlerts.some(a => a.kind === 'build-failure' && a.severity === 'error'),
    `Expected build-failure painAlert, got: ${JSON.stringify(brief.painAlerts)}`
  );

  // Simulate requirement reschedule on next sync -> painAlerts also surfaces reschedule reflex!
  stateRef.current = {
    ...stateRef.current,
    revision: 2,
    requirements: stateRef.current.requirements.map(r =>
      r.id === 'REQ-501' ? { ...r, plannedDate: '2027-01-04' } : r
    )
  };
  await bridge.triggerSync('wave4-user', { force: true });

  const rescheduledBrief = (await callJsonRoute(ctx, '/__worknerve_next/session-brief?sessionId=sess-1', 'GET')).body.brief;
  assert.ok(
    rescheduledBrief.painAlerts.some(a => a.kind === 'reschedule' && a.severity === 'warn'),
    `Expected reschedule painAlert, got: ${JSON.stringify(rescheduledBrief.painAlerts)}`
  );

  // Human quarantines a rule group via enterprise-semantic-error feedback -> epistemicState becomes 'drifted' + source-quarantined painAlert!
  const fbRes = await callJsonRoute(ctx, '/__worknerve_enterprise/feedback', 'POST', {
    summary: 'Checkout mapping drifted from enterprise status',
    category: 'enterprise-semantic-error',
    groupKey: 'checkout-core'
  }, { ownerHeader: true });
  assert.equal(fbRes.status, 200);

  const driftedBrief = (await callJsonRoute(ctx, '/__worknerve_next/session-brief?sessionId=sess-1', 'GET')).body.brief;
  assert.equal(driftedBrief.epistemicState, 'drifted');
  assert.ok(
    driftedBrief.painAlerts.some(a => a.kind === 'source-quarantined' && a.severity === 'error'),
    `Expected source-quarantined painAlert, got: ${JSON.stringify(driftedBrief.painAlerts)}`
  );
});

test('(4) Constitutional UI hygiene: 0 raw <select> in session/native.ts, 0 React.useCallback/useMemo, RM-07 probe-credential hook, and ADR-0007 sidebar reflex markers', () => {
  const nativeSrc = readFileSync(
    join(REPO_ROOT, 'packages', 'dsh-plugin', 'src', 'client', 'workspace', 'session', 'native.ts'),
    'utf8'
  );
  const sidebarSrc = readFileSync(
    join(REPO_ROOT, 'packages', 'dsh-plugin', 'src', 'client', 'workspace', 'shell', 'native', 'SessionBriefSidebar.ts'),
    'utf8'
  );

  // ZERO raw <select> anywhere in session/native.ts
  assert.equal(/\bh\s*\(\s*['"]select['"]/i.test(nativeSrc), false, 'session/native.ts MUST contain 0 raw h("select") elements');
  assert.equal(/<select\b/i.test(nativeSrc), false, 'session/native.ts MUST contain 0 raw <select> tags');

  // ZERO React.useCallback / React.useMemo in touched workspace UI files
  assert.equal(/React\.useCallback|React\.useMemo/.test(nativeSrc), false, 'session/native.ts MUST NOT use React.useCallback/useMemo');
  assert.equal(/React\.useCallback|React\.useMemo/.test(sidebarSrc), false, 'SessionBriefSidebar.ts MUST NOT use React.useCallback/useMemo');

  // Architecture boundary: session/native.ts MUST NOT import shell/, map/, or styles/
  assert.equal(/from\s+['"][^'"]*\/(?:shell|map|styles)\//.test(nativeSrc), false, 'session/native.ts MUST NOT import shell/, map/, or styles/');

  // Unified Inspector session UI + category chips + RM-07 candidate probe portalUrl & requiresVisibleBrowser hook
  assert.match(nativeSrc, /data-target-sessions-card/);
  assert.match(nativeSrc, /data-workspace-picker/);
  assert.match(nativeSrc, /data-anomaly-category-chip/);
  assert.match(nativeSrc, /portalUrl:\s*probePortalUrl/);
  const probeIdx = nativeSrc.indexOf('if (active.isCandidateProbe === true)');
  assert.ok(probeIdx >= 0, 'Expected isCandidateProbe branch in session/native.ts');
  const probeSnippet = nativeSrc.slice(probeIdx, probeIdx + 4500);
  assert.match(probeSnippet, /portalUrl:\s*probePortalUrl/);
  assert.match(probeSnippet, /requiresVisibleBrowser/);
  assert.match(probeSnippet, /\[WorkNerve Agent\]/);

  // SessionBriefSidebar ADR-0007 Proprioception & Reflex markers
  assert.match(sidebarSrc, /const reflexSidebarStyles\s*=/);
  assert.match(sidebarSrc, /data-brief-epistemic/);
  assert.match(sidebarSrc, /data-delivery-signals/);
  assert.match(sidebarSrc, /data-pain-reflex-strip/);
  assert.match(sidebarSrc, /一键挂载/);
});
