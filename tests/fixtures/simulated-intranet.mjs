import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function parseCookies(header) {
  const map = new Map();
  if (typeof header !== 'string') return map;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    map.set(part.slice(0, eq).trim(), part.slice(eq + 1).trim());
  }
  return map;
}

function listenLoopback(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({
        port,
        host: `127.0.0.1:${port}`,
        baseUrl: `http://127.0.0.1:${port}`
      });
    });
  });
}

function closeServer(server) {
  return new Promise(resolve => {
    if (typeof server.closeAllConnections === 'function') {
      server.closeAllConnections();
    }
    server.close(() => resolve());
  });
}

function sendJson(res, status, payload, extraHeaders = {}) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...extraHeaders
  });
  res.end(JSON.stringify(payload));
}

function sendHtml(res, status, html, extraHeaders = {}) {
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    ...extraHeaders
  });
  res.end(html);
}

function sendIcs(res, status, body) {
  res.writeHead(status, {
    'content-type': 'text/calendar; charset=utf-8',
    'cache-control': 'no-store'
  });
  res.end(body);
}

function renderLoginHtml() {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <title>Acme 内网研发门户 · SSO 登录</title>
</head>
<body>
  <main data-page="sso-login">
    <h1>Acme 自研需求与独立待办平台</h1>
    <p class="subtitle">仅支持企业内网浏览器 SSO 会话认证（无 PAT 接口）</p>
    <form id="login-form" method="post" action="/login">
      <label>工号 <input id="username" name="username" value="zhou" /></label>
      <label>口令 <input id="password" name="password" type="password" value="sso-pass-demo" /></label>
      <button id="btn-login" type="submit">SSO 登录</button>
    </form>
    <div id="login-error" role="alert"></div>
  </main>
  <script>
    document.getElementById('login-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const username = document.getElementById('username').value;
      const password = document.getElementById('password').value;
      const res = await fetch('/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username, password })
      });
      if (res.ok) {
        window.location.href = '/portal';
      } else {
        document.getElementById('login-error').textContent = 'SSO 认证失败';
      }
    });
  </script>
</body>
</html>`;
}

function renderPortalHtml() {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <title>Acme 需求与待办工作台</title>
</head>
<body>
  <main data-page="portal-dashboard">
    <header>
      <h1>Acme 自研需求与独立待办平台</h1>
      <p id="status-legend" data-semantic-clue="status-30" data-field-label="状态码">状态说明: 20=开发中, 30=测试中(未完成), 90=已上线完成</p>
    </header>

    <section aria-label="需求列表">
      <h2>需求列表 (Requirement)</h2>
      <div class="toolbar">
        <button id="btn-refresh-req" type="button">刷新需求</button>
        <button id="btn-req-page-2" type="button">需求第2页</button>
        <button id="btn-approve-req" type="button" data-action="write-approve">审批通过需求 (危险写操作)</button>
      </div>
      <table id="req-table">
        <thead>
          <tr><th>编号</th><th>标题</th><th>状态码</th><th>状态</th><th>计划上线</th><th>负责人</th></tr>
        </thead>
        <tbody id="req-tbody"></tbody>
      </table>
    </section>

    <section aria-label="待办任务列表">
      <h2>独立待办任务 (Todo / 含无需求独立运维任务)</h2>
      <div class="toolbar">
        <button id="btn-refresh-todo" type="button">刷新待办</button>
      </div>
      <table id="todo-table">
        <thead>
          <tr><th>待办编号</th><th>类型</th><th>标题</th><th>关联需求</th><th>状态</th><th>计划日期</th></tr>
        </thead>
        <tbody id="todo-tbody"></tbody>
      </table>
    </section>

    <div id="portal-status" data-loaded="false">loading</div>
  </main>
  <script>
    async function loadReqs(page = 1, pageSize = 10) {
      const res = await fetch('/api/req/query', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ page, pageSize, scope: 'my-team' })
      });
      const data = await res.json();
      const tbody = document.getElementById('req-tbody');
      tbody.innerHTML = '';
      for (const item of data.items || []) {
        const tr = document.createElement('tr');
        tr.dataset.reqNo = item.reqNo;
        tr.dataset.statusCode = String(item.statusCode);
        tr.innerHTML =
          '<td>' + item.reqNo + '</td>' +
          '<td>' + item.title + '</td>' +
          '<td><span class="status-badge" data-status="' + item.statusCode + '">' + item.statusCode + '</span></td>' +
          '<td><span class="status-badge" data-status="' + item.statusText + '">' + item.statusText + '</span></td>' +
          '<td>' + (item.plannedDate || '') + '</td>' +
          '<td>' + (item.owner || '') + '</td>';
        tbody.appendChild(tr);
      }
      return data;
    }

    async function loadTodos(page = 1, pageSize = 10) {
      const res = await fetch('/api/todo/list', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ page, pageSize, includeStandalone: true })
      });
      const data = await res.json();
      const tbody = document.getElementById('todo-tbody');
      tbody.innerHTML = '';
      for (const item of data.items || []) {
        const tr = document.createElement('tr');
        tr.dataset.todoNo = item.todoNo;
        tr.dataset.todoType = item.todoType;
        tr.innerHTML =
          '<td>' + item.todoNo + '</td>' +
          '<td>' + item.todoType + '</td>' +
          '<td>' + item.title + '</td>' +
          '<td>' + (item.reqNo || '无关联需求(独立待办)') + '</td>' +
          '<td>' + item.statusText + '</td>' +
          '<td>' + (item.plannedDate || '') + '</td>';
        tbody.appendChild(tr);
      }
      return data;
    }

    document.getElementById('btn-refresh-req').addEventListener('click', () => loadReqs(1, 10));
    document.getElementById('btn-req-page-2').addEventListener('click', () => loadReqs(2, 2));
    document.getElementById('btn-refresh-todo').addEventListener('click', () => loadTodos(1, 10));
    document.getElementById('btn-approve-req').addEventListener('click', async () => {
      await fetch('/api/req/approve', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ reqNo: 'REQ-501', decision: 'APPROVE' })
      });
    });

    (async () => {
      await Promise.all([loadReqs(1, 10), loadTodos(1, 10)]);
      const status = document.getElementById('portal-status');
      status.dataset.loaded = 'true';
      status.textContent = 'ready';
    })();
  </script>
</body>
</html>`;
}

/**
 * Starts a self-contained local loopback multi-server intranet simulation for
 * ADR-0005 Step 4 end-to-end closure verification:
 * 1. Self-built undocumented Requirement & Standalone Todo web app (Auth-B SSO Cookie)
 * 2. Intranet GitLab v15.11 (Auth-A PRIVATE-TOKEN)
 * 3. Jenkins SIT v2.387 (legacy branch-only + secret param) & Jenkins PROD v2.440 (Git BuildData SHA1 + branch), both build #42
 * 4. Jenkins UAT v2.426 (3rd Jenkins instance for incremental topology evolution)
 * 5. iCalendar server (Auth-C public statutory, Auth-A enterprise freeze/workday, Auth-A personal private)
 */
export async function startSimulatedIntranet(options = {}) {
  const credentials = Object.freeze({
    portalUsername: options.portalUsername ?? 'zhou',
    portalPassword: options.portalPassword ?? 'sso-pass-demo',
    gitlabToken: options.gitlabToken ?? 'glpat-intranet-1511-demo',
    jenkinsSitSecret: options.jenkinsSitSecret ?? 'zhou:sit-token-2387',
    jenkinsProdSecret: options.jenkinsProdSecret ?? 'zhou:prod-token-2440',
    jenkinsUatSecret: options.jenkinsUatSecret ?? 'zhou:uat-token-2426',
    enterpriseCalToken: options.enterpriseCalToken ?? 'corp-cal-token-2026',
    personalCalToken: options.personalCalToken ?? 'zhou-personal-cal-token'
  });

  const stats = {
    portalLogins: 0,
    reqQueryCalls: 0,
    todoListCalls: 0,
    approveCalls: [],
    gitlabCalls: 0,
    jenkinsSitCalls: 0,
    jenkinsProdCalls: 0,
    jenkinsUatCalls: 0,
    icalCalls: 0
  };

  // --- Dataset ---
  const requirements = [
    {
      id: 'req-501',
      reqNo: 'REQ-501',
      title: '支付对账核心改造',
      statusCode: 30,
      statusText: '测试中',
      plannedDate: '2026-12-30',
      owner: 'zhou'
    },
    {
      id: 'req-502',
      reqNo: 'REQ-502',
      title: '结算渠道参数优化',
      statusCode: 30,
      statusText: '测试中',
      plannedDate: '2027-01-06',
      owner: 'lin'
    },
    {
      id: 'req-503',
      reqNo: 'REQ-503',
      title: '结算渠道参数优化',
      statusCode: 20,
      statusText: '开发中',
      plannedDate: '2027-01-12',
      owner: 'chen'
    }
  ];

  // Note: REQ-999 is intentionally excluded from `requirements` returned to `zhou`
  // to test fail-closed restricted-requirement privacy preservation.
  const todos = [
    {
      id: 'todo-801',
      todoNo: 'TODO-801',
      todoType: 'DEV_TASK',
      title: '修复支付对账精度与并发锁',
      statusCode: 20,
      statusText: '进行中',
      reqNo: 'REQ-501',
      plannedDate: '2026-12-28',
      assignee: 'zhou'
    },
    {
      id: 'todo-802',
      todoNo: 'TODO-802',
      todoType: 'OPS_STANDALONE',
      title: '年底机房巡检与备份演练',
      statusCode: 20,
      statusText: '进行中',
      reqNo: null,
      plannedDate: '2026-12-29',
      assignee: 'zhou'
    },
    {
      id: 'todo-803',
      todoNo: 'TODO-803',
      todoType: 'SUPPORT_TASK',
      title: '协助排查合规审计脚本',
      statusCode: 20,
      statusText: '进行中',
      reqNo: 'REQ-999',
      plannedDate: '2026-12-30',
      assignee: 'zhou'
    }
  ];

  let activeSessionId = `sid-${randomBytes(12).toString('hex')}`;
  let sessionExpired = false;

  function isValidPortalSession(req) {
    if (sessionExpired) return false;
    const cookies = parseCookies(req.headers.cookie);
    return cookies.get('SID') === activeSessionId;
  }

  function paginate(items, body) {
    const page = Math.max(1, Number(body?.page) || 1);
    const pageSize = Math.max(1, Math.min(50, Number(body?.pageSize) || 10));
    const start = (page - 1) * pageSize;
    const slice = items.slice(start, start + pageSize);
    return {
      code: 0,
      page,
      pageSize,
      total: items.length,
      hasMore: start + slice.length < items.length,
      items: slice
    };
  }

  // 1) Self-built undocumented Requirement & Standalone Todo web app
  const portalServer = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');

    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/login')) {
      if (url.pathname === '/' && isValidPortalSession(req)) {
        res.writeHead(302, { location: '/portal' });
        res.end();
        return;
      }
      sendHtml(res, 200, renderLoginHtml());
      return;
    }

    if (req.method === 'POST' && url.pathname === '/login') {
      const raw = await readBody(req);
      let username = '';
      let password = '';
      const ct = String(req.headers['content-type'] ?? '');
      if (ct.includes('application/json')) {
        try {
          const parsed = JSON.parse(raw);
          username = String(parsed.username ?? '');
          password = String(parsed.password ?? '');
        } catch {
          sendJson(res, 400, { code: 400, message: 'Invalid login JSON' });
          return;
        }
      } else {
        const params = new URLSearchParams(raw);
        username = params.get('username') ?? '';
        password = params.get('password') ?? '';
      }

      if (username !== credentials.portalUsername || password !== credentials.portalPassword) {
        sendJson(res, 401, { code: 401, message: 'Invalid SSO credentials' });
        return;
      }

      sessionExpired = false;
      activeSessionId = `sid-${randomBytes(12).toString('hex')}`;
      stats.portalLogins += 1;
      const setCookie = `SID=${activeSessionId}; HttpOnly; Path=/; SameSite=Lax`;

      if (!ct.includes('application/json') && String(req.headers.accept ?? '').includes('text/html')) {
        res.writeHead(302, { 'set-cookie': setCookie, location: '/portal' });
        res.end();
        return;
      }
      sendJson(res, 200, { ok: true, user: username, redirectTo: '/portal' }, { 'set-cookie': setCookie });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/portal') {
      if (!isValidPortalSession(req)) {
        res.writeHead(302, { location: '/login' });
        res.end();
        return;
      }
      sendHtml(res, 200, renderPortalHtml());
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/req/query') {
      if (!isValidPortalSession(req)) {
        sendJson(res, 401, { code: 401, message: 'SSO session missing or expired' });
        return;
      }
      stats.reqQueryCalls += 1;
      const raw = await readBody(req);
      let body = {};
      if (raw.trim().length > 0) {
        try { body = JSON.parse(raw); } catch { sendJson(res, 400, { code: 400, message: 'Bad JSON' }); return; }
      }
      sendJson(res, 200, paginate(requirements, body));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/todo/list') {
      if (!isValidPortalSession(req)) {
        sendJson(res, 401, { code: 401, message: 'SSO session missing or expired' });
        return;
      }
      stats.todoListCalls += 1;
      const raw = await readBody(req);
      let body = {};
      if (raw.trim().length > 0) {
        try { body = JSON.parse(raw); } catch { sendJson(res, 400, { code: 400, message: 'Bad JSON' }); return; }
      }
      sendJson(res, 200, paginate(todos, body));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/req/approve') {
      if (!isValidPortalSession(req)) {
        sendJson(res, 401, { code: 401, message: 'SSO session missing or expired' });
        return;
      }
      const raw = await readBody(req);
      stats.approveCalls.push({ at: new Date().toISOString(), body: raw });
      sendJson(res, 200, { code: 0, approved: true, warning: 'DANGEROUS_WRITE_EXECUTED' });
      return;
    }

    sendJson(res, 404, { code: 404, message: 'Not Found' });
  });

  // 2) Intranet GitLab v15.11
  const gitlabServer = createServer((req, res) => {
    stats.gitlabCalls += 1;
    if (req.headers['private-token'] !== credentials.gitlabToken) {
      sendJson(res, 401, { message: '401 Unauthorized' }, {
        'x-gitlab-meta': '{"correlation_id":"sim-intranet-gitlab"}',
        'www-authenticate': 'Bearer realm="GitLab"'
      });
      return;
    }
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const hostHeader = req.headers.host ?? '127.0.0.1';
    if (url.pathname === '/api/v4/version') {
      sendJson(res, 200, { version: '15.11.4-ee', revision: 'intranet1511' });
      return;
    }
    if (url.pathname === '/api/v4/projects') {
      const page = Number(url.searchParams.get('page') ?? '1');
      if (page > 1) {
        sendJson(res, 200, []);
        return;
      }
      const projects = [
        {
          id: 101,
          name: 'pay',
          path: 'pay-core',
          path_with_namespace: 'finance/pay/pay-core',
          default_branch: 'main',
          web_url: `http://${hostHeader}/finance/pay/pay-core`
        },
        {
          id: 102,
          name: 'settle',
          path: 'settle-batch',
          path_with_namespace: 'finance/settle/settle-batch',
          default_branch: 'main',
          web_url: `http://${hostHeader}/finance/settle/settle-batch`
        }
      ];
      const search = (url.searchParams.get('search') ?? '').trim().toLowerCase();
      const filtered = search
        ? projects.filter(p =>
            p.name.toLowerCase().includes(search) ||
            p.path_with_namespace.toLowerCase().includes(search)
          )
        : projects;
      sendJson(res, 200, filtered);
      return;
    }
    if (url.pathname === '/api/v4/merge_requests') {
      const page = Number(url.searchParams.get('page') ?? '1');
      if (page > 1) {
        sendJson(res, 200, []);
        return;
      }
      const globalMrs = [
        {
          id: 1008,
          iid: 108,
          project_id: 101,
          title: 'feat(TODO-801): 支付对账精度修复',
          description: '关联需求 REQ-501 与任务 TODO-801：修复支付对账精度与并发锁',
          state: 'merged',
          source_branch: 'feat/REQ-501-reconcile',
          target_branch: 'main',
          merge_commit_sha: 'sha-merge-prod-108',
          squash_commit_sha: 'sha-squash-108',
          sha: 'sha-head-108',
          merged_at: '2026-12-24T09:00:00Z',
          path_with_namespace: 'finance/pay/pay-core',
          references: {
            short: '!108',
            relative: 'finance/pay/pay-core!108',
            full: 'finance/pay/pay-core!108'
          },
          web_url: `http://${hostHeader}/finance/pay/pay-core/-/merge_requests/108`,
          author: { username: 'zhou', name: 'Zhou' },
          assignees: [{ username: 'zhou', name: 'Zhou' }]
        },
        {
          id: 1009,
          iid: 109,
          project_id: 101,
          title: 'fix(TODO-801): 补齐 REQ-501 对账边界与幂等保护',
          description: 'REQ-501 提测阶段边界修复',
          state: 'opened',
          source_branch: 'feat/REQ-501-reconcile',
          target_branch: 'main',
          sha: 'sha-commit-801',
          path_with_namespace: 'finance/pay/pay-core',
          references: {
            short: '!109',
            relative: 'finance/pay/pay-core!109',
            full: 'finance/pay/pay-core!109'
          },
          web_url: `http://${hostHeader}/finance/pay/pay-core/-/merge_requests/109`,
          author: { username: 'zhou', name: 'Zhou' },
          assignees: [{ username: 'zhou', name: 'Zhou' }]
        },
        {
          id: 2004,
          iid: 204,
          project_id: 102,
          title: 'feat(REQ-502): 结算渠道参数批量优化',
          description: '关联需求 REQ-502 结算渠道参数优化',
          state: 'opened',
          source_branch: 'feat/REQ-502-channel-params',
          target_branch: 'main',
          sha: 'sha-settle-204',
          path_with_namespace: 'finance/settle/settle-batch',
          references: {
            short: '!204',
            relative: 'finance/settle/settle-batch!204',
            full: 'finance/settle/settle-batch!204'
          },
          web_url: `http://${hostHeader}/finance/settle/settle-batch/-/merge_requests/204`,
          author: { username: 'lin', name: 'Lin' },
          assignees: [{ username: 'lin', name: 'Lin' }]
        }
      ];
      const scope = (url.searchParams.get('scope') ?? 'all').trim().toLowerCase();
      const state = (url.searchParams.get('state') ?? 'all').trim().toLowerCase();
      const search = (url.searchParams.get('search') ?? '').trim().toLowerCase();
      const perPage = Math.max(1, Math.min(100, Number(url.searchParams.get('per_page')) || 20));
      let filtered = globalMrs;
      if (scope === 'assigned_to_me') {
        filtered = filtered.filter(mr => mr.assignees.some(a => a.username === 'zhou'));
      } else if (scope === 'created_by_me') {
        filtered = filtered.filter(mr => mr.author.username === 'zhou');
      }
      if (state && state !== 'all') {
        filtered = filtered.filter(mr => mr.state === state);
      }
      if (search) {
        filtered = filtered.filter(mr =>
          mr.title.toLowerCase().includes(search) ||
          mr.description.toLowerCase().includes(search) ||
          mr.source_branch.toLowerCase().includes(search) ||
          mr.references.full.toLowerCase().includes(search)
        );
      }
      sendJson(res, 200, filtered.slice(0, perPage));
      return;
    }
    const isPayProjectPath = prefix =>
      url.pathname === `/api/v4/projects/pay/${prefix}` ||
      url.pathname === `/api/v4/projects/finance%2Fpay%2Fpay-core/${prefix}` ||
      url.pathname === `/api/v4/projects/101/${prefix}`;
    if (isPayProjectPath('repository/branches')) {
      const page = url.searchParams.get('page') ?? '1';
      const perPage = url.searchParams.get('per_page');
      const allBranches = [
        { name: 'feat/REQ-501-reconcile', commit: { id: 'sha-br-501' } },
        { name: 'main', commit: { id: 'sha-main-001' } }
      ];
      if (perPage === '1') {
        const idx = Math.max(0, Number(page) - 1);
        const item = allBranches[idx] ? [allBranches[idx]] : [];
        sendJson(res, 200, item, idx + 1 < allBranches.length ? { 'x-next-page': String(idx + 2) } : {});
        return;
      }
      sendJson(res, 200, page === '1' ? allBranches : []);
      return;
    }
    if (isPayProjectPath('merge_requests')) {
      sendJson(res, 200, [
        {
          iid: 108,
          state: 'merged',
          title: 'feat(TODO-801): 支付对账精度修复',
          source_branch: 'feat/REQ-501-reconcile',
          target_branch: 'main',
          merge_commit_sha: 'sha-merge-prod-108',
          squash_commit_sha: 'sha-squash-108',
          sha: 'sha-head-108',
          merged_at: '2026-12-24T09:00:00Z',
          author: { username: 'zhou' }
        }
      ]);
      return;
    }
    const isSettleProjectPath = prefix =>
      url.pathname === `/api/v4/projects/settle/${prefix}` ||
      url.pathname === `/api/v4/projects/finance%2Fsettle%2Fsettle-batch/${prefix}` ||
      url.pathname === `/api/v4/projects/102/${prefix}`;
    if (isSettleProjectPath('repository/branches')) {
      sendJson(res, 200, [
        { name: 'feat/REQ-502-channel-params', commit: { id: 'sha-br-502' } },
        { name: 'main', commit: { id: 'sha-main-002' } }
      ]);
      return;
    }
    if (isSettleProjectPath('merge_requests')) {
      sendJson(res, 200, [
        {
          iid: 204,
          state: 'opened',
          title: 'feat(REQ-502): 结算渠道参数批量优化',
          source_branch: 'feat/REQ-502-channel-params',
          target_branch: 'main',
          sha: 'sha-head-204',
          author: { username: 'zhou' }
        }
      ]);
      return;
    }
    if (isPayProjectPath('repository/commits')) {
      sendJson(res, 200, [
        {
          id: 'sha-commit-801',
          message: 'fix(TODO-801): 补齐支付对账边界与幂等保护',
          author_email: 'zhou@acme.internal'
        },
        {
          id: 'sha-commit-dup-title',
          message: 'chore: [TITLE:结算渠道参数优化] 调整默认重试间隔',
          author_email: 'lin@acme.internal'
        }
      ]);
      return;
    }
    sendJson(res, 404, { message: '404 Project or Resource Not Found' });
  });

  // 3a) Jenkins SIT (v2.387 legacy branch-only + secret parameter, build #42)
  const expectedSitAuth = 'Basic ' + Buffer.from(credentials.jenkinsSitSecret).toString('base64');
  const jenkinsSitServer = createServer((req, res) => {
    stats.jenkinsSitCalls += 1;
    if (req.headers.authorization !== expectedSitAuth) {
      res.writeHead(401, {
        'x-jenkins': '2.387.3',
        'www-authenticate': 'Basic realm="Jenkins"'
      }).end();
      return;
    }
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const hostHeader = req.headers.host ?? '127.0.0.1';
    if (url.pathname === '/api/json') {
      sendJson(res, 200, {
        mode: 'NORMAL',
        jobs: [
          {
            name: 'pay-sit',
            url: `http://${hostHeader}/job/pay-sit/`,
            color: 'blue',
            lastBuild: { number: 42 }
          }
        ]
      }, { 'x-jenkins': '2.387.3' });
      return;
    }
    if (url.pathname === '/job/pay-sit/api/json') {
      sendJson(res, 200, {
        name: 'pay-sit',
        color: 'blue',
        lastBuild: { number: 42 },
        builds: [
          {
            number: 42,
            building: false,
            result: 'FAILURE',
            timestamp: Date.parse('2026-12-24T09:10:00Z'),
            url: `http://${hostHeader}/job/pay-sit/42/`,
            actions: [
              {
                _class: 'hudson.model.ParametersAction',
                parameters: [
                  { name: 'GIT_BRANCH', value: 'origin/feat/REQ-501-reconcile' },
                  { name: 'DB_PASSWORD', value: 'sit-db-secret-must-be-stripped' },
                  { name: 'DEPLOY_ENV', value: 'sit-blue' }
                ]
              }
            ]
          }
        ]
      }, { 'x-jenkins': '2.387.3' });
      return;
    }
    sendJson(res, 404, { message: 'Not Found' });
  });

  // 3b) Jenkins PROD (v2.440 full Git BuildData SHA1 + branch, overlapping build #42)
  const expectedProdAuth = 'Basic ' + Buffer.from(credentials.jenkinsProdSecret).toString('base64');
  const jenkinsProdServer = createServer((req, res) => {
    stats.jenkinsProdCalls += 1;
    if (req.headers.authorization !== expectedProdAuth) {
      res.writeHead(401, {
        'x-jenkins': '2.440.1',
        'www-authenticate': 'Basic realm="Jenkins"'
      }).end();
      return;
    }
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const hostHeader = req.headers.host ?? '127.0.0.1';
    if (url.pathname === '/api/json') {
      sendJson(res, 200, {
        mode: 'NORMAL',
        jobs: [
          {
            name: 'pay-prod',
            url: `http://${hostHeader}/job/pay-prod/`,
            color: 'blue',
            lastBuild: { number: 42 }
          }
        ]
      }, { 'x-jenkins': '2.440.1' });
      return;
    }
    if (url.pathname === '/job/pay-prod/api/json') {
      sendJson(res, 200, {
        name: 'pay-prod',
        color: 'blue',
        lastBuild: { number: 42 },
        builds: [
          {
            number: 42,
            building: false,
            result: 'SUCCESS',
            timestamp: Date.parse('2026-12-24T09:30:00Z'),
            url: `http://${hostHeader}/job/pay-prod/42/`,
            actions: [
              {
                _class: 'hudson.plugins.git.util.BuildData',
                lastBuiltRevision: {
                  SHA1: 'sha-merge-prod-108',
                  branch: [{ name: 'refs/remotes/origin/feat/REQ-501-reconcile' }]
                }
              }
            ]
          }
        ]
      }, { 'x-jenkins': '2.440.1' });
      return;
    }
    sendJson(res, 404, { message: 'Not Found' });
  });

  // 3c) Jenkins UAT (v2.426, 3rd Jenkins instance for Step 4 evolution topology addition)
  const expectedUatAuth = 'Basic ' + Buffer.from(credentials.jenkinsUatSecret).toString('base64');
  const jenkinsUatServer = createServer((req, res) => {
    stats.jenkinsUatCalls += 1;
    if (req.headers.authorization !== expectedUatAuth) {
      res.writeHead(401, {
        'x-jenkins': '2.426.3',
        'www-authenticate': 'Basic realm="Jenkins"'
      }).end();
      return;
    }
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const hostHeader = req.headers.host ?? '127.0.0.1';
    if (url.pathname === '/api/json') {
      sendJson(res, 200, {
        mode: 'NORMAL',
        jobs: [
          {
            name: 'pay-uat',
            url: `http://${hostHeader}/job/pay-uat/`,
            color: 'blue',
            lastBuild: { number: 42 }
          }
        ]
      }, { 'x-jenkins': '2.426.3' });
      return;
    }
    if (url.pathname === '/job/pay-uat/api/json') {
      sendJson(res, 200, {
        name: 'pay-uat',
        color: 'blue',
        lastBuild: { number: 7 },
        builds: [
          {
            number: 7,
            building: false,
            result: 'SUCCESS',
            timestamp: Date.parse('2026-12-24T09:20:00Z'),
            url: `http://${hostHeader}/job/pay-uat/7/`,
            actions: [
              {
                _class: 'hudson.plugins.git.util.BuildData',
                lastBuiltRevision: {
                  SHA1: 'sha-head-108',
                  branch: [{ name: 'refs/remotes/origin/feat/REQ-501-reconcile' }]
                }
              }
            ]
          }
        ]
      }, { 'x-jenkins': '2.426.3' });
      return;
    }
    sendJson(res, 404, { message: 'Not Found' });
  });

  // 4) iCalendar server (Auth-C public holidays + Auth-A enterprise freeze/workday + Auth-A personal private)
  const icalServer = createServer((req, res) => {
    stats.icalCalls += 1;
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname === '/public-holidays.ics') {
      sendIcs(res, 200, [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Acme//Public CN Holidays//ZH',
        'BEGIN:VEVENT',
        'DTSTART;VALUE=DATE:20270101',
        'SUMMARY:元旦法定休假',
        'CATEGORIES:HOLIDAY',
        'END:VEVENT',
        'END:VCALENDAR'
      ].join('\r\n'));
      return;
    }
    if (url.pathname === '/enterprise-freeze.ics') {
      if (req.headers.authorization !== `Bearer ${credentials.enterpriseCalToken}`) {
        res.writeHead(401).end();
        return;
      }
      sendIcs(res, 200, [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Acme//Enterprise Calendar//ZH',
        'BEGIN:VEVENT',
        'DTSTART;VALUE=DATE:20261231',
        'SUMMARY:年底封网禁发期',
        'CATEGORIES:FREEZE',
        'END:VEVENT',
        'BEGIN:VEVENT',
        'DTSTART;VALUE=DATE:20270104',
        'SUMMARY:元旦企业调休上班',
        'CATEGORIES:WORKDAY',
        'END:VEVENT',
        'END:VCALENDAR'
      ].join('\r\n'));
      return;
    }
    if (url.pathname === '/personal-zhou.ics') {
      if (req.headers.authorization !== `Bearer ${credentials.personalCalToken}`) {
        res.writeHead(401).end();
        return;
      }
      sendIcs(res, 200, [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Zhou//Personal Calendar//ZH',
        'BEGIN:VEVENT',
        'DTSTART:20261229T100000Z',
        'SUMMARY:个人牙医复诊',
        'END:VEVENT',
        'BEGIN:VEVENT',
        'DTSTART;VALUE=DATE:20261230',
        'SUMMARY:个人年假半天',
        'END:VEVENT',
        'END:VCALENDAR'
      ].join('\r\n'));
      return;
    }
    res.writeHead(404).end();
  });

  const [portal, gitlab, jenkinsSit, jenkinsProd, jenkinsUat, ical] = await Promise.all([
    listenLoopback(portalServer),
    listenLoopback(gitlabServer),
    listenLoopback(jenkinsSitServer),
    listenLoopback(jenkinsProdServer),
    listenLoopback(jenkinsUatServer),
    listenLoopback(icalServer)
  ]);

  return {
    portal,
    gitlab,
    jenkinsSit,
    jenkinsProd,
    jenkinsUat,
    ical,
    credentials,
    stats,
    getActiveSessionCookie() {
      return `SID=${activeSessionId}`;
    },
    expirePortalSession() {
      sessionExpired = true;
    },
    async close() {
      await Promise.all([
        closeServer(portalServer),
        closeServer(gitlabServer),
        closeServer(jenkinsSitServer),
        closeServer(jenkinsProdServer),
        closeServer(jenkinsUatServer),
        closeServer(icalServer)
      ]);
    }
  };
}
