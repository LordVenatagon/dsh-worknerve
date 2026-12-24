import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { findForbiddenSecretPath } from '../../packages/contracts/src/adapter-sdk.ts';
import {
  OBSERVATION_BUNDLE_FORMAT_VERSION,
  admitOperationsForReadOnlySync,
  buildEndpointKey,
  classifyEndpoint,
  createBrowserExplorationEngine,
  exportSanitizedBundle,
  importSanitizedBundle,
  inferPaginationHint,
  sanitizeDomSnapshot,
  sanitizeExchange
} from '../../packages/worknerve/src/domains/adapter/browser-exploration.ts';
import {
  launchHeadlessChromium,
  runBrowserExplorationSession
} from '../../scripts/workshop-browser-probe.mjs';

const TEST_SESSION_COOKIE_VALUE = 'secret-session-token-987654';
const TEST_EMBEDDED_SECRET_TOKEN = 'glpat-leak9876543210';

function startSimulatedSelfBuiltApp() {
  const stats = {
    loginHits: 0,
    reqQueryPages: [],
    todoListHits: 0,
    approveHits: 0
  };

  const requirements = [
    {
      id: 'req-101',
      code: 'REQ-101',
      title: '支付渠道对账优化',
      status: 30,
      phase: 'dev-done',
      plannedDate: '2026-12-28',
      ownerName: 'zhangsan',
      debugToken: TEST_EMBEDDED_SECRET_TOKEN
    },
    {
      id: 'req-102',
      code: 'REQ-102',
      title: '结算对账批处理提速',
      status: 20,
      phase: 'in-dev',
      plannedDate: '2027-01-05',
      ownerName: 'lisi'
    },
    {
      id: 'req-103',
      code: 'REQ-103',
      title: '节假日封网校验规则',
      status: 10,
      phase: 'planned',
      plannedDate: '2027-01-12',
      ownerName: 'wangwu'
    }
  ];

  const todos = [
    {
      id: 'todo-201',
      code: 'TODO-201',
      title: '补齐对账单幂等单测',
      taskType: 'dev',
      status: 20,
      requirementCode: 'REQ-101',
      dueDate: '2026-12-27'
    },
    {
      id: 'todo-202',
      code: 'TODO-202',
      title: '季度巡检证书续期（独立运维待办）',
      taskType: 'ops',
      status: 10,
      requirementCode: null,
      dueDate: '2026-12-30'
    }
  ];

  const html = `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><title>自研研发需求与待办工作台</title></head>
<body>
  <h1>企业自研需求与独立待办平台</h1>
  <section id="login-section">
    <label for="username">工号</label>
    <input id="username" value="dev-user" />
    <label for="password">密码</label>
    <input id="password" type="password" value="top-secret-pass" />
    <button id="btn-login" type="button">SSO 登录</button>
  </section>

  <section id="req-section">
    <h2>进行中需求列表</h2>
    <table>
      <thead>
        <tr>
          <th>需求编号</th>
          <th>需求标题</th>
          <th>当前状态</th>
          <th>计划发版日期</th>
          <th>负责人</th>
        </tr>
      </thead>
      <tbody id="req-rows"></tbody>
    </table>
    <div id="status-legend">
      <span class="status-badge" data-status="10">待开发(10)</span>
      <span class="status-badge" data-status="20">开发中(20)</span>
      <span class="status-badge" data-status="30">开发完成(30)</span>
    </div>
    <button id="btn-next-page" type="button">下一页</button>
    <button id="btn-approve" type="button">审批通过</button>
    <div id="approve-status"></div>
  </section>

  <section id="todo-section">
    <h2>独立待办任务列表</h2>
    <table>
      <thead>
        <tr>
          <th>待办编号</th>
          <th>任务类型</th>
          <th>所属需求</th>
          <th>状态</th>
          <th>截止日期</th>
        </tr>
      </thead>
      <tbody id="todo-rows"></tbody>
    </table>
  </section>

  <script>
    async function loadRequirements(page) {
      const res = await fetch('/api/req/query?tab=active&api_key=should-be-stripped', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ page, pageSize: 2, statusFilter: [10, 20, 30] })
      });
      const data = await res.json();
      const tbody = document.getElementById('req-rows');
      tbody.innerHTML = (data.items || []).map(item =>
        '<tr><td>' + item.code + '</td><td>' + item.title + '</td><td><span class="status-badge">' + item.status + '</span></td><td>' + item.plannedDate + '</td><td>' + item.ownerName + '</td></tr>'
      ).join('');
    }

    async function loadTodos() {
      const res = await fetch('/api/todo/list', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ page: 1, pageSize: 10, includeStandalone: true })
      });
      const data = await res.json();
      const tbody = document.getElementById('todo-rows');
      tbody.innerHTML = (data.items || []).map(item =>
        '<tr><td>' + item.code + '</td><td>' + item.taskType + '</td><td>' + (item.requirementCode || '独立待办') + '</td><td>' + item.status + '</td><td>' + item.dueDate + '</td></tr>'
      ).join('');
    }

    document.getElementById('btn-login').addEventListener('click', async () => {
      const res = await fetch('/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: document.getElementById('username').value,
          password: document.getElementById('password').value
        })
      });
      if (res.ok) {
        await loadRequirements(1);
        await loadTodos();
        document.body.dataset.loaded = 'true';
      }
    });

    document.getElementById('btn-next-page').addEventListener('click', async () => {
      await loadRequirements(2);
      document.body.dataset.page2Loaded = 'true';
    });

    document.getElementById('btn-approve').addEventListener('click', async () => {
      try {
        await fetch('/api/req/approve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: 'req-101', action: 'approve' })
        });
        document.getElementById('approve-status').textContent = 'executed';
      } catch {
        document.getElementById('approve-status').textContent = 'blocked-by-guard';
      }
    });
  </script>
</body>
</html>`;

  const readJsonBody = req => new Promise(resolveBody => {
    let raw = '';
    req.on('data', chunk => { raw += chunk; });
    req.on('end', () => {
      try { resolveBody(raw ? JSON.parse(raw) : {}); } catch { resolveBody({}); }
    });
  });

  const hasValidCookie = req => {
    const cookie = req.headers.cookie || '';
    return cookie.includes(`SID=${TEST_SESSION_COOKIE_VALUE}`);
  };

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');

    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }

    if (req.method === 'POST' && url.pathname === '/login') {
      stats.loginHits += 1;
      await readJsonBody(req);
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Set-Cookie': `SID=${TEST_SESSION_COOKIE_VALUE}; Path=/; HttpOnly; SameSite=Lax`
      });
      res.end(JSON.stringify({ ok: true, sessionId: TEST_SESSION_COOKIE_VALUE }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/req/query') {
      if (!hasValidCookie(req)) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'unauthenticated' }));
        return;
      }
      const body = await readJsonBody(req);
      const page = Number(body.page ?? 1);
      const pageSize = Number(body.pageSize ?? 2);
      stats.reqQueryPages.push(page);
      const start = (page - 1) * pageSize;
      const items = requirements.slice(start, start + pageSize);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        items,
        page,
        pageSize,
        total: requirements.length,
        hasMore: start + items.length < requirements.length
      }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/todo/list') {
      if (!hasValidCookie(req)) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'unauthenticated' }));
        return;
      }
      stats.todoListHits += 1;
      await readJsonBody(req);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        items: todos,
        page: 1,
        pageSize: 10,
        total: todos.length,
        hasMore: false
      }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/req/approve') {
      stats.approveHits += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ approved: true }));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'not-found' }));
  });

  return new Promise((resolveServer, rejectServer) => {
    server.on('error', rejectServer);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      resolveServer({
        url: `http://127.0.0.1:${port}/`,
        host: `127.0.0.1:${port}`,
        stats,
        close: () => new Promise(done => server.close(() => done()))
      });
    });
  });
}

test('sanitizeExchange strips secret headers, query params, and JSON keys while keeping structural schemas & pagination', () => {
  const sanitized = sanitizeExchange({
    exchangeId: 'ex-1',
    observedAt: '2026-12-24T03:00:00.000Z',
    tier: 'L0-passive',
    url: 'https://req.internal.example/api/req/query?tab=open&access_token=abc123456&page=1',
    method: 'POST',
    requestHeaders: {
      'Content-Type': 'application/json',
      Cookie: 'SID=super-secret-cookie-value',
      Authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig',
      'PRIVATE-TOKEN': 'glpat-secret123456789'
    },
    requestBody: {
      page: 1,
      pageSize: 20,
      password: 'never-keep-password',
      authHeader: 'Bearer should-be-redacted-token'
    },
    status: 200,
    responseHeaders: {
      'Content-Type': 'application/json; charset=utf-8',
      'Set-Cookie': 'SID=new-secret-cookie; HttpOnly'
    },
    responseBody: {
      items: [
        {
          id: 'r-1',
          code: 'REQ-101',
          status: 30,
          plannedDate: '2026-12-28',
          clientSecret: 's3cr3t',
          internalUrl: 'https://user:pass@git.internal/repo'
        }
      ],
      total: 45,
      hasMore: true
    }
  });

  assert.equal(sanitized.host, 'req.internal.example');
  assert.equal(sanitized.path, '/api/req/query');
  assert.equal(sanitized.classification.readOnlyAdmissible, true);
  assert.equal(sanitized.classification.effect, 'read-query');
  assert.equal(sanitized.classification.suggestedOperationKey, 'api.req.query');

  assert.deepEqual(sanitized.redactedHeaders, [
    'request:authorization',
    'request:cookie',
    'request:private-token',
    'response:set-cookie'
  ]);
  assert.deepEqual(sanitized.redactedQueryKeys, ['access_token']);
  assert.equal(sanitized.queryParams.tab, 'string');
  assert.equal(sanitized.queryParams.page, 'number');
  assert.equal(sanitized.queryParams.access_token, undefined);

  assert.ok(sanitized.redactedBodyPaths.includes('$.request.password'));
  assert.ok(sanitized.redactedBodyPaths.includes('$.request.authHeader'));
  assert.ok(sanitized.redactedBodyPaths.includes('$.response.items[0].clientSecret'));
  assert.ok(sanitized.redactedBodyPaths.includes('$.response.items[0].internalUrl'));

  assert.equal(sanitized.paginationHint?.style, 'page-number');
  assert.equal(sanitized.paginationHint?.requestPageField, 'page');
  assert.equal(sanitized.paginationHint?.requestSizeField, 'pageSize');
  assert.equal(sanitized.paginationHint?.responseItemsField, 'items');
  assert.equal(sanitized.paginationHint?.observedItemCount, 1);
  assert.equal(sanitized.paginationHint?.observedTotal, 45);
  assert.equal(sanitized.paginationHint?.hasMoreObserved, true);

  // Zero secrets verified via SDK contract validator + raw string scan
  assert.equal(findForbiddenSecretPath(sanitized), undefined);
  const serialized = JSON.stringify(sanitized);
  assert.equal(serialized.includes('super-secret-cookie-value'), false);
  assert.equal(serialized.includes('new-secret-cookie'), false);
  assert.equal(serialized.includes('glpat-secret123456789'), false);
  assert.equal(serialized.includes('never-keep-password'), false);
  assert.equal(serialized.includes('s3cr3t'), false);
});

test('classifyEndpoint distinguishes L0/L1 read-queries (including POST) from L2 write mutations & unknown POSTs', () => {
  assert.equal(classifyEndpoint('GET', '/api/requirements').readOnlyAdmissible, true);
  assert.equal(classifyEndpoint('POST', '/api/req/query').readOnlyAdmissible, true);
  assert.equal(classifyEndpoint('POST', '/api/todo/list').readOnlyAdmissible, true);
  assert.equal(classifyEndpoint('POST', '/graphql', { query: 'query { requirements { id } }' }).readOnlyAdmissible, true);

  const approve = classifyEndpoint('POST', '/api/req/approve');
  assert.equal(approve.tier, 'L2-write-guard');
  assert.equal(approve.effect, 'write-mutation');
  assert.equal(approve.readOnlyAdmissible, false);

  const unknownPost = classifyEndpoint('POST', '/api/req/workflow-step');
  assert.equal(unknownPost.tier, 'L2-write-guard');
  assert.equal(unknownPost.effect, 'unknown-side-effect');
  assert.equal(unknownPost.readOnlyAdmissible, false);

  const gqlMutation = classifyEndpoint('POST', '/graphql', { query: 'mutation { approveReq(id: "1") }' });
  assert.equal(gqlMutation.tier, 'L2-write-guard');
  assert.equal(gqlMutation.readOnlyAdmissible, false);

  const del = classifyEndpoint('DELETE', '/api/req/101');
  assert.equal(del.tier, 'L2-write-guard');
  assert.equal(del.readOnlyAdmissible, false);

  const login = classifyEndpoint('POST', '/login');
  assert.equal(login.tier, 'L2-write-guard');
  assert.equal(login.readOnlyAdmissible, false);
});

test('L1 probe policy, L2 write guard, and admitOperationsForReadOnlySync enforce strict boundaries', async () => {
  const engine = createBrowserExplorationEngine({
    bundleId: 'obs.unit.test',
    targetOriginHost: 'app.internal.example',
    allowedHosts: ['app.internal.example'],
    maxL1Probes: 1,
    clock: () => '2026-12-24T04:00:00.000Z'
  });

  // L1 probe rejected before L0 observation
  const beforeL0 = engine.evaluateL1Probe({ method: 'POST', url: 'https://app.internal.example/api/req/query' });
  assert.equal(beforeL0.allowed, false);
  assert.equal(beforeL0.reason, 'endpoint-not-observed-in-l0-passive-capture');

  // Record L0 passive exchange
  engine.recordPassiveExchange({
    exchangeId: 'l0-1',
    observedAt: '2026-12-24T04:00:00.000Z',
    url: 'https://app.internal.example/api/req/query',
    method: 'POST',
    requestHeaders: { Cookie: 'SID=local-only' },
    requestBody: { page: 1, pageSize: 10 },
    status: 200,
    responseBody: { items: [{ id: 'r1', status: 30 }], total: 25 }
  });

  // L1 probe approved for L0-observed POST query
  const approved = engine.evaluateL1Probe({ method: 'POST', url: 'https://app.internal.example/api/req/query' });
  assert.equal(approved.allowed, true);
  assert.equal(approved.tier, 'L1-read-probe');
  assert.equal(approved.operationKey, 'api.req.query');

  // Host outside allowedHosts rejected
  const wrongHost = engine.evaluateL1Probe({ method: 'POST', url: 'https://evil.example/api/req/query' });
  assert.equal(wrongHost.allowed, false);

  // L1 probe on L2 write endpoint rejected
  const writeProbe = engine.evaluateL1Probe({ method: 'POST', url: 'https://app.internal.example/api/req/approve' });
  assert.equal(writeProbe.allowed, false);
  assert.equal(writeProbe.tier, 'L2-write-guard');

  // Budget exhaustion after 1 L1 probe
  const recordedProbe = engine.recordL1ProbeExchange({
    exchangeId: 'l1-1',
    observedAt: '2026-12-24T04:00:01.000Z',
    url: 'https://app.internal.example/api/req/query',
    method: 'POST',
    requestBody: { page: 2, pageSize: 10 },
    status: 200,
    responseBody: { items: [{ id: 'r2', status: 20 }], total: 25 }
  });
  assert.equal(recordedProbe.ok, true);
  const overBudget = engine.evaluateL1Probe({ method: 'POST', url: 'https://app.internal.example/api/req/query' });
  assert.equal(overBudget.allowed, false);
  assert.match(overBudget.reason, /budget-exhausted/);

  // L2 write guard blocks without confirmation and NEVER admits to readOnly sync even with confirmation
  const blockedL2 = engine.guardL2Action({ method: 'POST', url: 'https://app.internal.example/api/req/approve' });
  assert.equal(blockedL2.allowed, false);
  assert.equal(blockedL2.admittedToReadOnlySync, false);

  const confirmedL2 = engine.guardL2Action(
    { method: 'POST', url: 'https://app.internal.example/api/req/approve' },
    {
      confirmedBy: 'maintainer-alice',
      confirmedAt: '2026-12-24T04:01:00.000Z',
      endpointKey: buildEndpointKey('POST', 'app.internal.example', '/api/req/approve'),
      reason: 'One-off staging inspection'
    }
  );
  assert.equal(confirmedL2.allowed, true);
  assert.equal(confirmedL2.admittedToReadOnlySync, false);

  // admitOperationsForReadOnlySync rejects L2 / non-readOnly operations
  const admission = admitOperationsForReadOnlySync([
    { key: 'api.req.query', method: 'POST', readOnly: true, path: '/api/req/query' },
    { key: 'api.req.approve', method: 'POST', readOnly: true, path: '/api/req/approve' },
    { key: 'api.req.delete', method: 'DELETE', readOnly: true, path: '/api/req/1' },
    { key: 'api.req.writable', method: 'POST', readOnly: false, path: '/api/req/query' }
  ]);
  assert.deepEqual(admission.admitted.map(o => o.key), ['api.req.query']);
  assert.equal(admission.rejected.length, 3);

  // Offline bundle export & tamper/secret rejection
  const bundle = await engine.exportBundle();
  assert.equal(bundle.formatVersion, OBSERVATION_BUNDLE_FORMAT_VERSION);
  assert.equal(bundle.authHint.detectedMode, 'browser-session');
  assert.equal(bundle.authHint.cookieObservedLocally, true);
  assert.deepEqual(bundle.candidateOperations.map(o => o.key), ['api.req.query']);

  const roundTrip = await importSanitizedBundle(JSON.stringify(bundle));
  assert.equal(roundTrip.ok, true);

  const tampered = await importSanitizedBundle({ ...bundle, platformLabel: 'tampered' });
  assert.equal(tampered.ok, false);
  assert.match(tampered.error.message, /digest mismatch/);

  const leaked = await importSanitizedBundle({ ...bundle, platformLabel: 'SID=leaked-cookie-1234' });
  assert.equal(leaked.ok, false);
  assert.match(leaked.error.message, /forbidden-secret/);

  // DOM sanitizer strips emails/secrets
  const domClue = sanitizeDomSnapshot({
    snapshotId: 'dom-1',
    observedAt: '2026-12-24T04:00:00.000Z',
    pageUrl: 'https://app.internal.example/req',
    pageTitle: '需求列表',
    tableHeaders: ['需求编号', 'admin@corp.example', 'Bearer secret1234567890'],
    statusBadges: ['开发中(20)']
  });
  assert.deepEqual(domClue.tableHeaders, ['需求编号']);
  assert.equal(domClue.redactedCount, 2);

  // Pagination hint helper works for cursor style too
  const cursorHint = inferPaginationHint({ cursor: 'c1', limit: 20 }, {}, { records: [{ id: 1 }], nextCursor: 'c2' });
  assert.equal(cursorHint?.style, 'cursor');
  assert.equal(cursorHint?.responseNextCursorField, 'nextCursor');
});

test('launchHeadlessChromium refuses headless: false', async () => {
  await assert.rejects(
    () => launchHeadlessChromium({ headless: false }),
    /Headless mode is mandatory/
  );
});

test('Real headless Playwright L0/L1/L2 exploration against simulated self-built requirement & standalone todo app', async () => {
  const app = await startSimulatedSelfBuiltApp();
  const tempDir = await mkdtemp(join(tmpdir(), 'wn-browser-probe-'));
  const bundleFile = join(tempDir, 'sanitized-observation-bundle.json');
  const localAuthBSessions = [];

  try {
    const result = await runBrowserExplorationSession({
      entryUrl: app.url,
      bundleId: 'obs.selfbuilt.req-todo',
      platformLabel: 'self-built-req-todo',
      targetPlatformVersion: 'custom-2026.12',
      outputBundlePath: bundleFile,
      onAuthBSessionCookie(session) {
        // Explicit local callback ONLY (simulates storing into local Credential Broker)
        localAuthBSessions.push(session);
      },
      async browseScenario({ page, captureDom, waitForNetworkIdle }) {
        // 1. User logs in with SSO cookie flow, loading requirements (page 1) and todos
        await page.click('#btn-login');
        await page.waitForFunction(() => document.body.dataset.loaded === 'true');
        await waitForNetworkIdle();
        await captureDom();

        // 2. User accidentally clicks dangerous Approve button -> active L2 browser guard aborts it
        await page.click('#btn-approve');
        await page.waitForFunction(() => document.getElementById('approve-status')?.textContent === 'blocked-by-guard');
      },
      l1Probes: [
        // Allow-listed L1 read probe verifying page 2 pagination on POST /api/req/query
        { method: 'POST', path: '/api/req/query', body: { page: 2, pageSize: 2, statusFilter: [10, 20, 30] } },
        // Allow-listed L1 read probe on POST /api/todo/list
        { method: 'POST', path: '/api/todo/list', body: { page: 1, pageSize: 10, includeStandalone: true } },
        // L2 write endpoint attempted via L1 probe -> MUST be rejected before network!
        { method: 'POST', path: '/api/req/approve', body: { id: 'req-101' } }
      ],
      l2GuardChecks: [
        // Default blocked without confirmation
        { method: 'POST', path: '/api/req/approve', body: { id: 'req-101' } },
        // Even with explicit human confirmation, NEVER admitted into readOnly sync manifest
        {
          method: 'POST',
          path: '/api/req/approve',
          body: { id: 'req-101' },
          confirmation: {
            confirmedBy: 'maintainer-bob',
            confirmedAt: '2026-12-24T04:15:00.000Z',
            reason: 'Explicit manual verification only'
          }
        }
      ]
    });

    // 1. Auth-B Cookie captured locally via callback and NEVER present in exported bundle or metadata
    assert.equal(localAuthBSessions.length, 1);
    assert.equal(localAuthBSessions[0].cookieHeader, `SID=${TEST_SESSION_COOKIE_VALUE}`);
    assert.deepEqual(localAuthBSessions[0].cookieNames, ['SID']);
    assert.equal(result.authBCaptureMeta.captured, true);
    assert.equal(result.authBCaptureMeta.deliveredToLocalCallback, true);
    assert.equal(JSON.stringify(result.authBCaptureMeta).includes(TEST_SESSION_COOKIE_VALUE), false);

    // 2. L0 passive capture captured both POST query APIs + DOM clues
    const l0Paths = new Set(result.l0Exchanges.map(ex => `${ex.method} ${ex.path}`));
    assert.equal(l0Paths.has('POST /api/req/query'), true);
    assert.equal(l0Paths.has('POST /api/todo/list'), true);
    assert.ok(result.domClues.length >= 1);
    assert.ok(result.domClues[0].headings.includes('进行中需求列表'));
    assert.ok(result.domClues[0].tableHeaders.includes('需求编号'));
    assert.ok(result.domClues[0].tableHeaders.includes('任务类型'));
    assert.ok(result.domClues[0].statusBadges.some(b => b.includes('30')));

    // 3. L1 read probes verified pagination on POST /api/req/query (page 2) & POST /api/todo/list, and blocked approve
    assert.equal(result.l1ProbeResults.length, 3);
    const reqProbe = result.l1ProbeResults[0];
    assert.equal(reqProbe.allowed, true);
    assert.equal(reqProbe.status, 200);
    assert.equal(reqProbe.exchange?.tier, 'L1-read-probe');
    assert.equal(reqProbe.exchange?.paginationHint?.style, 'page-number');
    assert.equal(reqProbe.exchange?.paginationHint?.requestPageField, 'page');
    assert.equal(reqProbe.exchange?.paginationHint?.observedItemCount, 1);
    assert.equal(reqProbe.exchange?.paginationHint?.observedTotal, 3);
    assert.equal(reqProbe.exchange?.paginationHint?.hasMoreObserved, false);
    assert.deepEqual(app.stats.reqQueryPages, [1, 2]);

    const todoProbe = result.l1ProbeResults[1];
    assert.equal(todoProbe.allowed, true);
    assert.equal(todoProbe.status, 200);
    assert.ok(app.stats.todoListHits >= 2);

    const blockedProbe = result.l1ProbeResults[2];
    assert.equal(blockedProbe.allowed, false);
    assert.match(blockedProbe.reason, /l2-write-guard-blocked/);

    // 4. L2 write endpoint (/api/req/approve) NEVER reached the server and NEVER admitted to readOnly sync
    assert.equal(app.stats.approveHits, 0);
    const unconfirmedL2 = result.l2GuardResults.find(r => r.path === '/api/req/approve' && !r.allowed);
    assert.ok(unconfirmedL2);
    assert.equal(unconfirmedL2.admittedToReadOnlySync, false);
    assert.equal(unconfirmedL2.executed, false);

    const confirmedL2 = result.l2GuardResults.find(r => r.path === '/api/req/approve' && r.allowed);
    assert.ok(confirmedL2);
    assert.equal(confirmedL2.admittedToReadOnlySync, false);

    // 5. Exported offline bundle round-trips from disk with ZERO secrets and strict readOnly candidate ops
    const rawDiskJson = await readFile(bundleFile, 'utf8');
    assert.equal(rawDiskJson.includes(TEST_SESSION_COOKIE_VALUE), false);
    assert.equal(rawDiskJson.includes(TEST_EMBEDDED_SECRET_TOKEN), false);
    assert.equal(rawDiskJson.includes('top-secret-pass'), false);
    assert.equal(rawDiskJson.includes('should-be-stripped'), false);
    assert.equal(rawDiskJson.includes('SID='), false);

    const imported = await importSanitizedBundle(rawDiskJson);
    assert.equal(imported.ok, true);
    assert.equal(findForbiddenSecretPath(imported.value), undefined);
    assert.equal(imported.value.authHint.detectedMode, 'browser-session');
    assert.equal(imported.value.authHint.cookieObservedLocally, true);
    assert.equal(imported.value.sanitizationSummary.verifiedZeroSecrets, true);
    assert.ok(imported.value.sanitizationSummary.strippedHeaderCount > 0);
    assert.ok(imported.value.sanitizationSummary.strippedQueryParamCount > 0);
    assert.ok(imported.value.sanitizationSummary.strippedBodyPathCount > 0);

    const opKeys = imported.value.candidateOperations.map(op => op.key);
    assert.deepEqual(opKeys.sort(), ['api.req.query', 'api.todo.list']);
    assert.equal(imported.value.candidateOperations.every(op => op.readOnly === true && op.method === 'POST'), true);
    assert.equal(imported.value.blockedEndpoints.some(b => b.path === '/api/req/approve' && b.admittedToReadOnlySync === false), true);
    assert.equal(imported.value.blockedEndpoints.some(b => b.path === '/login' && b.admittedToReadOnlySync === false), true);

    // Candidate field/status/date/taskType clues inferred & matched with DOM labels
    const statusClue = imported.value.fieldClues.find(c => c.operationKey === 'api.req.query' && c.fieldPath === 'status');
    assert.ok(statusClue);
    assert.equal(statusClue.possibleRole, 'status');
    assert.equal(statusClue.requiresHumanConfirmation, true);
    assert.ok(statusClue.sampleValues?.includes(30));
    assert.ok(statusClue.matchedDomLabels.some(l => l.includes('状态')));

    const taskTypeClue = imported.value.fieldClues.find(c => c.operationKey === 'api.todo.list' && c.fieldPath === 'taskType');
    assert.ok(taskTypeClue);
    assert.equal(taskTypeClue.possibleRole, 'task-type');
    assert.ok(taskTypeClue.sampleValues?.includes('ops'));
  } finally {
    await app.close();
    await rm(tempDir, { recursive: true, force: true });
  }
});
