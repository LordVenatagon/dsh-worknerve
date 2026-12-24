import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createScopedHttpTransport } from '../../packages/worknerve/src/composition/http-transport.ts';
import { createCorrelationEngine } from '../../packages/worknerve/src/domains/adapter/correlation-engine.ts';
import { createGitLabPlugin } from '../../packages/worknerve/src/domains/adapter/plugins/gitlab.ts';
import { captureAuthBCookiesLocally } from '../../scripts/workshop-browser-probe.mjs';

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ host: `127.0.0.1:${addr.port}`, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function closeServer(server) {
  return new Promise(resolve => server.close(() => resolve()));
}

// ============================================================================
// P0-2: HTTP Transport Hardening
// ============================================================================

test('P0-2: streaming oversized chunked response is cancelled incrementally before buffering full stream', async t => {
  let chunksWritten = 0;
  let serverAbortedEarly = false;

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname === '/stream-big') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      const chunk = 'A'.repeat(1024);
      let count = 0;
      const timer = setInterval(() => {
        if (res.destroyed || req.destroyed) {
          serverAbortedEarly = true;
          clearInterval(timer);
          return;
        }
        count += 1;
        chunksWritten = count;
        res.write(chunk);
        if (count >= 256) {
          clearInterval(timer);
          res.end();
        }
      }, 2);
      res.on('close', () => {
        if (count < 256) serverAbortedEarly = true;
        clearInterval(timer);
      });
      return;
    }
    if (url.pathname === '/content-length-big') {
      res.writeHead(200, {
        'content-type': 'application/json',
        'content-length': String(10 * 1024 * 1024)
      });
      // Do not even finish sending the body; transport must pre-reject on Content-Length.
      res.flushHeaders();
      return;
    }
    res.writeHead(404).end();
  });

  const srv = await listen(server);
  t.after(() => closeServer(server));

  const transport = createScopedHttpTransport({
    maxBytes: 4096,
    timeoutMs: 5000,
    endpoints: {
      's1::stream.read': {
        method: 'GET',
        baseUrl: srv.baseUrl,
        responseKind: 'text',
        buildRequest: () => ({ path: '/stream-big' })
      },
      's1::cl.read': {
        method: 'GET',
        baseUrl: srv.baseUrl,
        buildRequest: () => ({ path: '/content-length-big' })
      }
    }
  });

  const ac = new AbortController();

  // 1) Chunked stream exceeding maxBytes cancels early before full stream completes
  const streamRes = await transport({
    sourceInstanceId: 's1',
    operationKey: 'stream.read',
    params: {},
    allowedHosts: [srv.host],
    credential: { mode: 'public' },
    signal: ac.signal
  });
  assert.equal(streamRes.ok, false);
  assert.equal(streamRes.error.code, 'invalid-data');
  assert.match(streamRes.error.message ?? '', /bounded size limit/i);
  assert.ok(chunksWritten < 64, `expected early stream cancellation, but server wrote ${chunksWritten} chunks`);
  // Give the TCP close event a tick to propagate
  await new Promise(r => setTimeout(r, 20));
  assert.equal(serverAbortedEarly, true);

  // 2) Declared Content-Length exceeding maxBytes rejects immediately without reading body
  const clRes = await transport({
    sourceInstanceId: 's1',
    operationKey: 'cl.read',
    params: {},
    allowedHosts: [srv.host],
    credential: { mode: 'public' },
    signal: ac.signal
  });
  assert.equal(clRes.ok, false);
  assert.equal(clRes.error.code, 'invalid-data');
  assert.match(clRes.error.message ?? '', /Content-Length/i);
});

test('P0-2: rejects //evil, .., backslash, and whitespace/control chars in path before fetch', async () => {
  let fetchCalled = 0;
  const transport = createScopedHttpTransport({
    fetchImpl: async () => {
      fetchCalled += 1;
      return new Response('{}', { status: 200 });
    },
    endpoints: {
      's1::op': {
        method: 'GET',
        baseUrl: 'https://git.internal.example',
        buildRequest: p => ({ path: String(p.path) })
      }
    }
  });

  const badPaths = [
    '//evil.example/steal',
    '/api/../admin',
    '/api/v4\\projects',
    '/api/v4/projects with space',
    '/api/v4/projects\r\nInjected: 1',
    'relative/path'
  ];

  const ac = new AbortController();
  for (const path of badPaths) {
    const res = await transport({
      sourceInstanceId: 's1',
      operationKey: 'op',
      params: { path },
      allowedHosts: ['git.internal.example'],
      credential: { mode: 'public' },
      signal: ac.signal
    });
    assert.equal(res.ok, false, `expected path ${JSON.stringify(path)} to be rejected`);
    assert.equal(res.error.code, 'forbidden', `expected forbidden for path ${JSON.stringify(path)}`);
  }
  assert.equal(fetchCalled, 0, 'fetch must never be invoked for invalid paths');
});

test('P0-2: case-insensitive allowedHosts check allows mixed-case host and rejects mismatched host', async () => {
  let seenUrl = '';
  const transport = createScopedHttpTransport({
    fetchImpl: async url => {
      seenUrl = String(url);
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      });
    },
    endpoints: {
      's1::op': {
        method: 'GET',
        baseUrl: 'https://Git.Internal.Example:8443',
        buildRequest: () => ({ path: '/api/v4/version' })
      }
    }
  });

  const ac = new AbortController();
  const okRes = await transport({
    sourceInstanceId: 's1',
    operationKey: 'op',
    params: {},
    allowedHosts: ['GIT.INTERNAL.EXAMPLE:8443'],
    credential: { mode: 'public' },
    signal: ac.signal
  });
  assert.equal(okRes.ok, true);
  assert.equal(seenUrl, 'https://git.internal.example:8443/api/v4/version');

  const blockedRes = await transport({
    sourceInstanceId: 's1',
    operationKey: 'op',
    params: {},
    allowedHosts: ['other.internal.example:8443'],
    credential: { mode: 'public' },
    signal: ac.signal
  });
  assert.equal(blockedRes.ok, false);
  assert.equal(blockedRes.error.code, 'forbidden');
});

test('P0-2: redirect manual handling returns unauthenticated on Auth-B 302 and fails closed without following', async t => {
  let ssoTargetHits = 0;
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname === '/api/req/query') {
      res.writeHead(302, { location: '/sso/login?next=/api/req/query' });
      res.end();
      return;
    }
    if (url.pathname === '/api/temp-redir') {
      res.writeHead(307, { location: 'http://evil.example/leak' });
      res.end();
      return;
    }
    if (url.pathname === '/sso/login') {
      ssoTargetHits += 1;
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<html>SSO Login</html>');
      return;
    }
    res.writeHead(404).end();
  });

  const srv = await listen(server);
  t.after(() => closeServer(server));

  const transport = createScopedHttpTransport({
    endpoints: {
      'portal::req.query': {
        method: 'POST',
        baseUrl: srv.baseUrl,
        buildRequest: () => ({ path: '/api/req/query', body: '{}', contentType: 'application/json' })
      },
      'portal::temp.read': {
        method: 'GET',
        baseUrl: srv.baseUrl,
        buildRequest: () => ({ path: '/api/temp-redir' })
      }
    }
  });

  const ac = new AbortController();

  // Auth-B browser-session 302 -> unauthenticated (SSO re-auth required)
  const ssoRes = await transport(
    {
      sourceInstanceId: 'portal',
      operationKey: 'req.query',
      params: {},
      allowedHosts: [srv.host],
      credential: { mode: 'browser-session', handleId: 'h1', expiresAt: '2099-01-01T00:00:00Z' },
      signal: ac.signal
    },
    { mode: 'browser-session', cookieHeader: 'SID=expired-on-server', expiresAt: '2099-01-01T00:00:00Z' }
  );
  assert.equal(ssoRes.ok, false);
  assert.equal(ssoRes.error.code, 'unauthenticated');
  assert.match(ssoRes.error.message ?? '', /re-authentication required/i);
  assert.equal(ssoTargetHits, 0, 'redirect target must never be followed');

  // Auth-B 307 also maps to unauthenticated
  const sso307 = await transport(
    {
      sourceInstanceId: 'portal',
      operationKey: 'temp.read',
      params: {},
      allowedHosts: [srv.host],
      credential: { mode: 'browser-session', handleId: 'h2', expiresAt: '2099-01-01T00:00:00Z' },
      signal: ac.signal
    },
    { mode: 'browser-session', cookieHeader: 'SID=expired-on-server', expiresAt: '2099-01-01T00:00:00Z' }
  );
  assert.equal(sso307.ok, false);
  assert.equal(sso307.error.code, 'unauthenticated');

  // Non-browser-session redirect fails closed cleanly without following
  const publicRedir = await transport({
    sourceInstanceId: 'portal',
    operationKey: 'temp.read',
    params: {},
    allowedHosts: [srv.host],
    credential: { mode: 'public' },
    signal: ac.signal
  });
  assert.equal(publicRedir.ok, false);
  assert.equal(publicRedir.error.code, 'transient');
  assert.equal(ssoTargetHits, 0);
});

test('P0-2: AbortSignal.any distinguishes parent cancellation from transport timeout', async t => {
  const server = createServer((_req, res) => {
    const timer = setTimeout(() => {
      if (!res.destroyed) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end('{}');
      }
    }, 5000);
    res.on('close', () => clearTimeout(timer));
  });
  const srv = await listen(server);
  t.after(() => closeServer(server));

  const transport = createScopedHttpTransport({
    timeoutMs: 60,
    endpoints: {
      's1::slow': {
        method: 'GET',
        baseUrl: srv.baseUrl,
        buildRequest: () => ({ path: '/slow' })
      }
    }
  });

  // 1) Timeout triggers transient without cancelling parent signal
  const ac1 = new AbortController();
  const timeoutRes = await transport({
    sourceInstanceId: 's1',
    operationKey: 'slow',
    params: {},
    allowedHosts: [srv.host],
    credential: { mode: 'public' },
    signal: ac1.signal
  });
  assert.equal(timeoutRes.ok, false);
  assert.equal(timeoutRes.error.code, 'transient');
  assert.equal(ac1.signal.aborted, false);

  // 2) Parent abort triggers cancelled immediately
  const ac2 = new AbortController();
  ac2.abort();
  const cancelledRes = await transport({
    sourceInstanceId: 's1',
    operationKey: 'slow',
    params: {},
    allowedHosts: [srv.host],
    credential: { mode: 'public' },
    signal: ac2.signal
  });
  assert.equal(cancelledRes.ok, false);
  assert.equal(cancelledRes.error.code, 'cancelled');
});

// ============================================================================
// P0-3: CorrelationEngine Hardening
// ============================================================================

test('P0-3: precompiles rules, rejects >256-char or invalid regex, and slices field values to <=4096 chars', () => {
  assert.throws(
    () => createCorrelationEngine({
      rules: [{
        ruleId: 'bad.too-long',
        version: '1',
        description: 'overlong regex',
        fromKinds: ['code.commit'],
        targetKind: 'work.requirement',
        relationType: 'related_to',
        matchMode: 'exact-display-id',
        sourceField: 'message',
        pattern: 'A'.repeat(257),
        groupKey: 'g',
        evidenceRefs: []
      }]
    }),
    /maximum length of 256/i
  );

  assert.throws(
    () => createCorrelationEngine({
      rules: [{
        ruleId: 'bad.syntax',
        version: '1',
        description: 'invalid regex',
        fromKinds: ['code.commit'],
        targetKind: 'work.requirement',
        relationType: 'related_to',
        matchMode: 'exact-display-id',
        sourceField: 'message',
        pattern: '(REQ-[0-9]+',
        groupKey: 'g',
        evidenceRefs: []
      }]
    }),
    /invalid regex/i
  );

  const engine = createCorrelationEngine({
    rules: [{
      ruleId: 'commit.req',
      version: '1',
      description: 'extract REQ id',
      fromKinds: ['code.commit'],
      targetKind: 'work.requirement',
      relationType: 'related_to',
      matchMode: 'exact-display-id',
      sourceField: 'message',
      pattern: '(REQ-\\d+)',
      groupKey: 'g',
      evidenceRefs: []
    }]
  });

  engine.ingest({
    requirements: [
      {
        kind: 'work.requirement',
        id: 'r-1',
        displayId: 'REQ-100',
        title: 'Within Slice',
        state: { completion: 'not-complete' },
        source: { sourceInstanceId: 'req', resourceType: 'req', externalId: 'r-1' },
        evidenceRefs: [],
        groupKey: 'req'
      },
      {
        kind: 'work.requirement',
        id: 'r-2',
        displayId: 'REQ-999',
        title: 'Beyond 4096 Slice',
        state: { completion: 'not-complete' },
        source: { sourceInstanceId: 'req', resourceType: 'req', externalId: 'r-2' },
        evidenceRefs: [],
        groupKey: 'req'
      }
    ],
    codeActivities: [{
      kind: 'code.commit',
      id: 'c-1',
      repository: 'acme/pay',
      commitSha: 'sha-1',
      message: `fix REQ-100 ${'x'.repeat(4200)} REQ-999`,
      source: { sourceInstanceId: 'gl', resourceType: 'commit', externalId: 'c-1' },
      evidenceRefs: ['ev-c1'],
      groupKey: 'gl'
    }]
  });

  const snap = engine.recompute();
  assert.equal(snap.truncated, false);
  assert.equal(snap.relations.length, 1);
  assert.equal(snap.relations[0].toId, 'r-1');
  assert.equal(snap.relations.some(r => r.toId === 'r-2'), false);
});

test('P0-3: dense graph hits maxChains, maxSteps, and maxOutDegree governors cleanly with truncated: true', () => {
  // Build a dense 4-layer DAG: 8 builds -> 8 MRs -> 8 tasks -> 8 reqs = 8^4 = 4096 chains!
  const buildIds = Array.from({ length: 8 }, (_, i) => `b-${i}`);
  const mrIds = Array.from({ length: 8 }, (_, i) => `mr-${i}`);
  const taskIds = Array.from({ length: 8 }, (_, i) => `t-${i}`);
  const reqIds = Array.from({ length: 8 }, (_, i) => `r-${i}`);

  const linkHints = [];
  let seq = 0;
  for (const b of buildIds) {
    for (const mr of mrIds) {
      linkHints.push({
        hintId: `h-${++seq}`,
        fromKind: 'delivery.build',
        fromId: b,
        sourceInstanceId: 'jk',
        relationType: 'produces',
        targetKind: 'code.merge-request',
        matchMode: 'exact-id',
        rawValue: mr,
        ruleId: 'dense-1'
      });
    }
  }
  for (const mr of mrIds) {
    for (const t of taskIds) {
      linkHints.push({
        hintId: `h-${++seq}`,
        fromKind: 'code.merge-request',
        fromId: mr,
        sourceInstanceId: 'gl',
        relationType: 'implements',
        targetKind: 'work.task',
        matchMode: 'exact-id',
        rawValue: t,
        ruleId: 'dense-2'
      });
    }
  }
  for (const t of taskIds) {
    for (const r of reqIds) {
      linkHints.push({
        hintId: `h-${++seq}`,
        fromKind: 'work.task',
        fromId: t,
        sourceInstanceId: 'todo',
        relationType: 'belongs_to',
        targetKind: 'work.requirement',
        matchMode: 'exact-id',
        rawValue: r,
        ruleId: 'dense-3'
      });
    }
  }

  const baseData = {
    deliveryRecords: buildIds.map(id => ({
      kind: 'delivery.build',
      id,
      jobName: 'job',
      status: 'succeeded',
      observedAt: '2026-12-24T00:00:00Z',
      source: { sourceInstanceId: 'jk', resourceType: 'build', externalId: id },
      evidenceRefs: [],
      groupKey: 'jk'
    })),
    codeActivities: mrIds.map(id => ({
      kind: 'code.merge-request',
      id,
      repository: 'acme/pay',
      source: { sourceInstanceId: 'gl', resourceType: 'mr', externalId: id },
      evidenceRefs: [],
      groupKey: 'gl'
    })),
    tasks: taskIds.map(id => ({
      kind: 'work.task',
      id,
      title: `Task ${id}`,
      state: { completion: 'not-complete' },
      source: { sourceInstanceId: 'todo', resourceType: 'task', externalId: id },
      evidenceRefs: [],
      groupKey: 'todo'
    })),
    requirements: reqIds.map(id => ({
      kind: 'work.requirement',
      id,
      title: `Req ${id}`,
      state: { completion: 'not-complete' },
      source: { sourceInstanceId: 'req', resourceType: 'req', externalId: id },
      evidenceRefs: [],
      groupKey: 'req'
    })),
    linkHints
  };

  // 1) maxChains governor
  const chainCapped = createCorrelationEngine({ maxChains: 25, maxSteps: 50_000, maxOutDegree: 64 });
  chainCapped.ingest(baseData);
  const snapChains = chainCapped.recompute();
  assert.equal(snapChains.truncated, true);
  assert.equal(snapChains.chains.length, 25);

  // 2) maxSteps governor
  const stepCapped = createCorrelationEngine({ maxChains: 10_000, maxSteps: 20, maxOutDegree: 64 });
  stepCapped.ingest(baseData);
  const snapSteps = stepCapped.recompute();
  assert.equal(snapSteps.truncated, true);
  assert.ok(snapSteps.chains.length < 25);

  // 3) maxOutDegree governor
  const degreeCapped = createCorrelationEngine({ maxChains: 10_000, maxSteps: 50_000, maxOutDegree: 2 });
  degreeCapped.ingest(baseData);
  const snapDegree = degreeCapped.recompute();
  assert.equal(snapDegree.truncated, true);
  assert.ok(snapDegree.chains.length > 0 && snapDegree.chains.length < 200);
});

test('P0-3: snapshot cache returns identical reference when unchanged and stale lower source.revision is ignored', () => {
  const engine = createCorrelationEngine();

  engine.ingest({
    requirements: [{
      kind: 'work.requirement',
      id: 'R-1',
      displayId: 'REQ-1',
      title: 'Revision 10 Title',
      state: { completion: 'not-complete', sourceState: '30' },
      source: { sourceInstanceId: 'req', resourceType: 'req', externalId: 'R-1', revision: '10' },
      evidenceRefs: ['ev-10'],
      groupKey: 'req'
    }],
    tasks: [{
      kind: 'work.task',
      id: 'T-1',
      displayId: 'TODO-1',
      title: 'Task Rev 5',
      state: { completion: 'not-complete' },
      source: { sourceInstanceId: 'todo', resourceType: 'task', externalId: 'T-1', revision: '5' },
      evidenceRefs: [],
      groupKey: 'todo'
    }],
    linkHints: [{
      hintId: 'explicit-1',
      fromKind: 'work.task',
      fromId: 'T-1',
      sourceInstanceId: 'todo',
      relationType: 'belongs_to',
      targetKind: 'work.requirement',
      matchMode: 'exact-id',
      rawValue: 'R-1',
      ruleId: 'manual'
    }]
  });

  const snap1 = engine.recompute();
  const snap2 = engine.recompute();
  assert.equal(snap1, snap2, 'repeat recompute() without mutation must return cached identical snapshot reference');
  assert.equal(snap1.truncated, false);
  assert.equal(engine.exportExplicitHints().length, 1);

  // Attempt stale overwrite with lower numeric integer source.revision (9 < 10 and 4 < 5)
  engine.ingest({
    requirements: [{
      kind: 'work.requirement',
      id: 'R-1',
      displayId: 'REQ-1',
      title: 'Stale Revision 9 Title',
      state: { completion: 'complete', sourceState: '10' },
      source: { sourceInstanceId: 'req', resourceType: 'req', externalId: 'R-1', revision: '9' },
      evidenceRefs: ['ev-9'],
      groupKey: 'req'
    }],
    tasks: [{
      kind: 'work.task',
      id: 'T-1',
      displayId: 'TODO-1',
      title: 'Stale Task Rev 4',
      state: { completion: 'complete' },
      source: { sourceInstanceId: 'todo', resourceType: 'task', externalId: 'T-1', revision: '4' },
      evidenceRefs: [],
      groupKey: 'todo'
    }]
  });

  const snapAfterStale = engine.recompute();
  assert.equal(snapAfterStale, snap1, 'skipped stale overwrites should not invalidate cached snapshot');
  assert.equal(snapAfterStale.requirements[0].title, 'Revision 10 Title');
  assert.equal(snapAfterStale.tasks[0].title, 'Task Rev 5');

  // Higher numeric integer revision (11 > 10) overwrites and invalidates snapshot cache
  engine.ingest({
    requirements: [{
      kind: 'work.requirement',
      id: 'R-1',
      displayId: 'REQ-1',
      title: 'Fresh Revision 11 Title',
      state: { completion: 'complete', sourceState: '50' },
      source: { sourceInstanceId: 'req', resourceType: 'req', externalId: 'R-1', revision: '11' },
      evidenceRefs: ['ev-11'],
      groupKey: 'req'
    }]
  });

  const snapFresh = engine.recompute();
  assert.notEqual(snapFresh, snap1);
  assert.equal(snapFresh.requirements[0].title, 'Fresh Revision 11 Title');
  assert.equal(snapFresh.requirements[0].state.completion, 'complete');

  // Clear invalidates snapshot cache
  engine.clear();
  const snapCleared = engine.recompute();
  assert.notEqual(snapCleared, snapFresh);
  assert.equal(snapCleared.requirements.length, 0);
  assert.equal(engine.exportExplicitHints().length, 0);
});

test('P0-3: inverted indexes enforce kind isolation and scale cleanly across 500 entities', () => {
  const engine = createCorrelationEngine({
    rules: [
      {
        ruleId: 'task.to.req',
        version: '1',
        description: 'task -> req',
        fromKinds: ['work.task'],
        targetKind: 'work.requirement',
        relationType: 'belongs_to',
        matchMode: 'exact-display-id',
        sourceField: 'requirementRef',
        groupKey: 'g',
        evidenceRefs: []
      },
      {
        ruleId: 'commit.to.defect',
        version: '1',
        description: 'commit -> defect only (must not match work.task with same displayId)',
        fromKinds: ['code.commit'],
        targetKind: 'work.defect',
        relationType: 'implements',
        matchMode: 'exact-display-id',
        sourceField: 'message',
        pattern: '(ITEM-\\d+)',
        groupKey: 'g',
        evidenceRefs: []
      }
    ]
  });

  const requirements = [];
  const tasks = [];
  for (let i = 0; i < 250; i += 1) {
    requirements.push({
      kind: 'work.requirement',
      id: `R-${i}`,
      displayId: `REQ-${i}`,
      title: `Req ${i}`,
      state: { completion: 'not-complete' },
      source: { sourceInstanceId: 'req', resourceType: 'req', externalId: `R-${i}` },
      evidenceRefs: [],
      groupKey: 'req'
    });
    tasks.push({
      kind: 'work.task',
      id: `T-${i}`,
      displayId: `ITEM-${i}`,
      title: `Task ${i}`,
      state: { completion: 'not-complete' },
      requirementRef: `REQ-${i}`,
      source: { sourceInstanceId: 'todo', resourceType: 'task', externalId: `T-${i}` },
      evidenceRefs: [],
      groupKey: 'todo'
    });
  }
  // Add a work.defect sharing displayId ITEM-0 with work.task T-0
  tasks.push({
    kind: 'work.defect',
    id: 'D-0',
    displayId: 'ITEM-0',
    title: 'Defect 0',
    state: { completion: 'not-complete' },
    source: { sourceInstanceId: 'todo', resourceType: 'defect', externalId: 'D-0' },
    evidenceRefs: [],
    groupKey: 'todo'
  });

  engine.ingest({
    requirements,
    tasks,
    codeActivities: [{
      kind: 'code.commit',
      id: 'C-0',
      repository: 'acme/pay',
      commitSha: 'sha-0',
      message: 'fix ITEM-0',
      source: { sourceInstanceId: 'gl', resourceType: 'commit', externalId: 'C-0' },
      evidenceRefs: [],
      groupKey: 'gl'
    }]
  });

  const snap = engine.recompute();
  assert.equal(snap.truncated, false);
  // 250 task->req + 1 commit->defect (NOT ambiguous with T-0 because kind is scoped!)
  assert.equal(snap.relations.length, 251);
  const defectRel = snap.relations.find(r => r.fromId === 'C-0');
  assert.ok(defectRel);
  assert.equal(defectRel.status, 'confirmed');
  assert.equal(defectRel.toKind, 'work.defect');
  assert.equal(defectRel.toId, 'D-0');
});

// ============================================================================
// P0-5: GitLab resource='all' Pagination Coverage Fix
// ============================================================================

test('P0-5: GitLab resource=all reports coverage=partial with composite nextPageToken when any sub-resource has x-next-page', async t => {
  const seenCalls = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const page = url.searchParams.get('page') ?? '1';
    seenCalls.push(`${url.pathname}?page=${page}`);

    if (url.pathname === '/api/v4/projects/pay/repository/branches') {
      res.writeHead(200, {
        'content-type': 'application/json',
        ...(page === '1' ? { 'x-next-page': '2' } : {})
      });
      res.end(JSON.stringify(
        page === '1'
          ? [{ name: 'feat/REQ-1', commit: { id: 'sha-1' } }]
          : [{ name: 'main', commit: { id: 'sha-2' } }]
      ));
      return;
    }
    if (url.pathname === '/api/v4/projects/pay/merge_requests') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify([{ iid: 10, title: 'MR 10', source_branch: 'feat/REQ-1', target_branch: 'main' }]));
      return;
    }
    if (url.pathname === '/api/v4/projects/pay/repository/commits') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify([{ id: 'sha-1', message: 'commit 1' }]));
      return;
    }
    res.writeHead(404).end();
  });

  const srv = await listen(server);
  t.after(() => closeServer(server));

  const transport = createScopedHttpTransport({
    endpoints: {
      'acme-gl::gitlab.branches.list': {
        method: 'GET',
        baseUrl: srv.baseUrl,
        tokenHeader: 'private-token',
        buildRequest: p => ({ path: `/api/v4/projects/${encodeURIComponent(String(p.project))}/repository/branches?page=${encodeURIComponent(String(p.page ?? '1'))}` })
      },
      'acme-gl::gitlab.merge_requests.list': {
        method: 'GET',
        baseUrl: srv.baseUrl,
        tokenHeader: 'private-token',
        buildRequest: p => ({ path: `/api/v4/projects/${encodeURIComponent(String(p.project))}/merge_requests?page=${encodeURIComponent(String(p.page ?? '1'))}` })
      },
      'acme-gl::gitlab.commits.list': {
        method: 'GET',
        baseUrl: srv.baseUrl,
        tokenHeader: 'private-token',
        buildRequest: p => ({ path: `/api/v4/projects/${encodeURIComponent(String(p.project))}/repository/commits?page=${encodeURIComponent(String(p.page ?? '1'))}` })
      }
    }
  });

  const plugin = createGitLabPlugin();
  const ac = new AbortController();
  const ctx = {
    runId: 'run-1',
    instanceId: 'inst-gl',
    sourceInstanceId: 'acme-gl',
    authorizationPartition: 'zhou:acme-gl',
    accessEpoch: 'epoch-1',
    generation: 'gen-1',
    scopeKey: 'gl-pay',
    observedAt: '2026-12-24T10:00:00Z',
    signal: ac.signal
  };
  const port = {
    read: (operationKey, params, signal) => transport(
      {
        sourceInstanceId: 'acme-gl',
        operationKey,
        params,
        allowedHosts: [srv.host],
        credential: { mode: 'token', handleId: 'tok-1' },
        signal
      },
      { mode: 'token', secret: 'glpat-test' }
    )
  };

  // Page 1: branches has x-next-page=2 -> coverage MUST be 'partial', candidateCheckpoint omitted!
  const page1 = await plugin.connector.readPage(ctx, {
    capabilityKey: 'code.read',
    mode: 'baseline',
    query: { resource: 'all', project: 'pay' }
  }, port);
  assert.equal(page1.ok, true);
  assert.equal(page1.value.coverage, 'partial');
  assert.equal(page1.value.candidateCheckpoint, undefined);
  assert.ok(page1.value.nextPageToken);
  assert.deepEqual(JSON.parse(page1.value.nextPageToken), { branches: '2' });
  assert.equal(page1.value.observations.length, 3);

  // Page 2: passing composite nextPageToken fetches ONLY pending sub-resource (branches page 2)
  seenCalls.length = 0;
  const page2 = await plugin.connector.readPage(ctx, {
    capabilityKey: 'code.read',
    mode: 'baseline',
    query: { resource: 'all', project: 'pay' },
    pageToken: page1.value.nextPageToken
  }, port);
  assert.equal(page2.ok, true);
  assert.deepEqual(seenCalls, ['/api/v4/projects/pay/repository/branches?page=2']);
  assert.equal(page2.value.coverage, 'complete');
  assert.equal(page2.value.nextPageToken, undefined);
  assert.equal(page2.value.candidateCheckpoint, 'gl:pay:2026-12-24T10:00:00Z');
  assert.equal(page2.value.observations.length, 1);

  // Malformed composite pageToken fails closed with cursor-invalid
  const badCursor = await plugin.connector.readPage(ctx, {
    capabilityKey: 'code.read',
    mode: 'baseline',
    query: { resource: 'all', project: 'pay' },
    pageToken: '{broken-json'
  }, port);
  assert.equal(badCursor.ok, false);
  assert.equal(badCursor.error.code, 'cursor-invalid');
});

// ============================================================================
// Cookie Min-Expiry Fix
// ============================================================================

test('captureAuthBCookiesLocally uses MINIMUM valid positive cookie expiry across allowedHosts', async () => {
  const baseSec = Math.floor(Date.parse('2026-12-24T12:00:00Z') / 1000);
  const shortSsoExpires = baseSec + 900; // 15 min
  const longPrefsExpires = baseSec + 365 * 86400; // 1 year
  const unrelatedHostExpires = baseSec + 60; // 1 min on another host (must be ignored)

  const fakeContext = {
    async cookies() {
      return [
        { name: 'PREFS', value: 'dark', domain: '.portal.internal.example', expires: longPrefsExpires },
        { name: 'SSO_SID', value: 'sso-secret-val', domain: 'portal.internal.example', expires: shortSsoExpires },
        { name: 'SESSION_ONLY', value: 'ephemeral', domain: 'portal.internal.example', expires: -1 },
        { name: 'OTHER', value: 'ignored', domain: 'other.example', expires: unrelatedHostExpires }
      ];
    }
  };

  let delivered = null;
  const meta = await captureAuthBCookiesLocally(
    fakeContext,
    ['portal.internal.example:8443'],
    session => {
      delivered = session;
    }
  );

  assert.equal(meta.captured, true);
  assert.equal(meta.cookieCount, 3);
  assert.equal(meta.deliveredToLocalCallback, true);
  assert.ok(delivered);
  assert.equal(
    delivered.expiresAt,
    new Date(shortSsoExpires * 1000).toISOString(),
    'expiresAt must equal the minimum positive expiry, never masked by long-lived cookies'
  );

  // When all matching cookies are session cookies (expires <= 0), falls back to ~8 hours ahead
  const sessionOnlyContext = {
    async cookies() {
      return [{ name: 'SID', value: 'sess', domain: 'portal.internal.example', expires: -1 }];
    }
  };
  let deliveredSessionOnly = null;
  const before = Date.now();
  await captureAuthBCookiesLocally(
    sessionOnlyContext,
    ['portal.internal.example'],
    session => {
      deliveredSessionOnly = session;
    }
  );
  const after = Date.now();
  const parsedMs = Date.parse(deliveredSessionOnly.expiresAt);
  assert.ok(parsedMs >= before + 7.9 * 3600 * 1000 && parsedMs <= after + 8.1 * 3600 * 1000);
});
