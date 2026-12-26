// Full End-to-End Unified Workbench + Enterprise Workshop verification inside
// REAL installed DSH (`D:\tools\dsh`) via headless Playwright:
//   1. Installs ONLY the unified `dist/dsh` plugin (`--with-workbench`)
//   2. Approves & hot-installs a multi-platform Enterprise Adapter via Owner Console
//      (Self-built Portal + GitLab + Jenkins + Confluence + Mattermost + iCalendar + Custom Layers)
//   3. Opens the real merged NextGen Business Map (`需求动态` sidebar panel) in DSH
//   4. Verifies real enterprise requirements, standalone todos, viewer binding,
//      and dynamic `adapter/*` custom layers in the Unified Lens (`图层`) popover
//   5. Live-adds a new personal custom layer via Workshop IPC and verifies real-time SSE
//      updates the Lens popover without page reload
//   6. Searches via Ctrl+K, opens Inspector details, verifies Connection menu Owner Console link
//   7. Revokes access from the Workbench UI and verifies BOTH the NextGen map wipes cleanly
//      AND Enterprise Workshop endpoints fail closed (403), then re-grants and restores!

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';
import { dismissDshPreview } from './atlas-ui-helpers.mjs';
import { ADAPTER_SDK_VERSION } from '../../packages/contracts/src/adapter-sdk.ts';
import { computeManifestDigest } from '../../packages/worknerve/src/domains/integration/asset-registry.ts';

if (process.platform !== 'win32' || !process.env.WORKNERVE_DSH_DESKTOP_ROOT) {
  throw new Error('Set WORKNERVE_DSH_DESKTOP_ROOT (e.g. $env:WORKNERVE_DSH_DESKTOP_ROOT = "D:\\tools\\dsh")');
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const cliScript = join(root, 'scripts', 'worknerve-enterprise.mjs');
const scratchBase = await realpath(tmpdir());
const workDir = await mkdtemp(join(scratchBase, 'worknerve-unified-e2e-'));
const stateDir = join(workDir, 'dsh-state');
const t0 = Date.now();
const elapsed = () => `${Date.now() - t0}ms`;

function listen(server) {
  return new Promise((res, rej) => {
    server.once('error', rej);
    server.listen(0, '127.0.0.1', () => {
      const a = server.address();
      res({ host: `127.0.0.1:${a.port}`, baseUrl: `http://127.0.0.1:${a.port}` });
    });
  });
}

function closeServer(server) {
  return new Promise(res => server.close(() => res()));
}

// 1) Self-built corporate portal (requirements + tasks + standalone todo)
const pmsServer = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  if (!String(req.headers.cookie ?? '').includes('PMS_SID=valid-session')) {
    res.writeHead(401).end();
    return;
  }
  if (req.method === 'POST' && url.pathname === '/pms/v2/story/search') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      ok: true,
      data: {
        hasMore: false,
        records: [
          {
            storyId: 'pay-01',
            storyCode: 'PAY-2026-01',
            storyName: '支付渠道自动切流与对账闭环',
            stateId: 'IN_QA',
            releaseDay: '2026-12-28',
            ownerName: 'zhou'
          },
          {
            storyId: 'pay-02',
            storyCode: 'PAY-2026-02',
            storyName: '清算对账异常告警治理',
            stateId: 'IN_DEV',
            releaseDay: '2026-12-30',
            ownerName: 'chen'
          }
        ]
      }
    }));
    return;
  }
  if (req.method === 'GET' && url.pathname === '/pms/v2/my-todos') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      ok: true,
      data: {
        list: [
          {
            tid: 'tk-101',
            taskCode: 'TASK-101',
            summary: 'SIT 幂等切流验证',
            category: 'QA',
            stateId: 'IN_QA',
            dueDay: '2026-12-26',
            worker: 'zhou',
            storyRef: 'PAY-2026-01'
          },
          {
            tid: 'tk-801',
            taskCode: 'TODO-801',
            summary: '年底证书巡检独立待办',
            category: 'OPS',
            stateId: 'OPEN',
            dueDay: '2026-12-29',
            worker: 'zhou'
          }
        ]
      }
    }));
    return;
  }
  res.writeHead(404).end();
});

// 2) GitLab mock
const gitlabServer = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  if (req.headers['private-token'] !== 'glpat-unified-123') {
    res.writeHead(401).end();
    return;
  }
  if (url.pathname === '/api/v4/version') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ version: '17.6.2-ee' }));
    return;
  }
  if (url.pathname.includes('/repository/branches')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify([{ name: 'feat/PAY-2026-01', commit: { id: 'sha1111aaaa' } }]));
    return;
  }
  if (url.pathname.includes('/repository/commits')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify([
      {
        id: 'sha1111aaaa',
        title: 'feat(PAY-2026-01): idempotent failover router',
        author_name: 'zhou',
        committed_date: '2026-12-23T06:00:00Z'
      }
    ]));
    return;
  }
  if (url.pathname.includes('/merge_requests')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify([
      {
        iid: 19,
        title: 'MR PAY-2026-01 支付切流核心逻辑',
        source_branch: 'feat/PAY-2026-01',
        target_branch: 'main',
        state: 'merged',
        merged_at: '2026-12-23T08:30:00Z',
        author: { username: 'zhou' }
      }
    ]));
    return;
  }
  res.writeHead(404).end();
});

// 3) Jenkins mock
const jenkinsServer = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  if (!String(req.headers.authorization ?? '').startsWith('Basic ')) {
    res.writeHead(401).end();
    return;
  }
  if (url.pathname === '/api/json') {
    res.writeHead(200, { 'content-type': 'application/json', 'x-jenkins': '2.479.2' });
    res.end(JSON.stringify({ mode: 'NORMAL', jobs: [{ name: 'pay-sit' }] }));
    return;
  }
  if (url.pathname === '/job/pay-sit/api/json') {
    res.writeHead(200, { 'content-type': 'application/json', 'x-jenkins': '2.479.2' });
    res.end(JSON.stringify({
      name: 'pay-sit',
      builds: [
        {
          number: 42,
          result: 'FAILURE',
          timestamp: Date.parse('2026-12-24T04:00:00Z'),
          url: `http://127.0.0.1/job/pay-sit/42/`,
          actions: [
            { parameters: [{ name: 'BRANCH', value: 'feat/PAY-2026-01' }, { name: 'ENV', value: 'SIT' }] },
            { lastBuiltRevision: { SHA1: 'sha1111aaaa', branch: [{ name: 'origin/feat/PAY-2026-01' }] } }
          ]
        }
      ]
    }));
    return;
  }
  res.writeHead(404).end();
});

// 4) Confluence + Mattermost + iCalendar mock
const collabServer = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  if (url.pathname === '/rest/api/space') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ results: [{ key: 'PAY', name: 'Payments' }] }));
    return;
  }
  if (url.pathname === '/rest/api/content') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      results: [
        {
          id: 'doc-9981',
          type: 'page',
          title: 'PAY-2026-01 渠道切流容灾设计文档',
          version: { number: 3, when: '2026-12-22T05:00:00Z', by: { displayName: 'zhou' } },
          space: { key: 'PAY' }
        }
      ]
    }));
    return;
  }
  if (url.pathname === '/api/v4/system/ping') {
    res.writeHead(200, { 'content-type': 'application/json', 'x-version-id': '9.5.2' });
    res.end(JSON.stringify({ status: 'OK' }));
    return;
  }
  if (url.pathname === '/api/v4/channels/ch-pay/posts') {
    res.writeHead(200, { 'content-type': 'application/json', 'x-version-id': '9.5.2' });
    res.end(JSON.stringify({
      order: ['post-1'],
      posts: {
        'post-1': {
          id: 'post-1',
          channel_id: 'ch-pay',
          message: 'PAY-2026-01 SIT 构建 #42 失败原因是上游超时配置未同步',
          create_at: Date.parse('2026-12-24T04:15:00Z'),
          type: ''
        }
      }
    }));
    return;
  }
  if (url.pathname === '/holidays.ics') {
    res.writeHead(200, { 'content-type': 'text/calendar; charset=utf-8' });
    res.end([
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//WorkNerve//CN//EN',
      'BEGIN:VEVENT',
      'UID:ny-2027',
      'DTSTART;VALUE=DATE:20270101',
      'DTEND;VALUE=DATE:20270102',
      'SUMMARY:元旦放假',
      'END:VEVENT',
      'END:VCALENDAR'
    ].join('\r\n'));
    return;
  }
  res.writeHead(404).end();
});

const pmsEp = await listen(pmsServer);
const gitlabEp = await listen(gitlabServer);
const jenkinsEp = await listen(jenkinsServer);
const collabEp = await listen(collabServer);

const manifest = {
  formatVersion: '1',
  packageId: 'corp.unified.workbench.substrate',
  packageVersion: '1.0.0',
  scope: 'enterprise',
  sdkVersion: ADAPTER_SDK_VERSION,
  protocolVersion: '1.0.0-rc.2',
  plugins: [
    { pluginId: 'enterprise.pms', pluginVersion: '1.0.0' },
    { pluginId: 'public.gitlab', pluginVersion: '1.0.0' },
    { pluginId: 'public.jenkins', pluginVersion: '1.0.0' },
    { pluginId: 'public.confluence', pluginVersion: '1.0.0' },
    { pluginId: 'public.mattermost', pluginVersion: '1.0.0' },
    { pluginId: 'public.ical', pluginVersion: '1.0.0' }
  ],
  topology: [
    {
      instanceId: 'inst-pms',
      sourceInstanceId: 'pms-corp',
      pluginId: 'enterprise.pms',
      pluginVersion: '1.0.0',
      label: '自研需求与待办平台',
      targetPlatformVersion: 'pms-v2',
      authMode: 'browser-session',
      allowedHosts: [pmsEp.host],
      allowedOperations: ['portal.req.query', 'portal.todo.list'],
      scopeConfig: {
        baseUrl: pmsEp.baseUrl,
        reqEndpoint: {
          method: 'POST',
          path: '/pms/v2/story/search',
          itemsPath: 'data.records',
          hasMorePath: 'data.hasMore',
          fieldMap: { id: 'storyId', displayId: 'storyCode', title: 'storyName', status: 'stateId', plannedDate: 'releaseDay', owner: 'ownerName' },
          statusMap: { IN_QA: { phase: 'verification', completion: 'not-complete' }, IN_DEV: { phase: 'implementation', completion: 'not-complete' } }
        },
        todoEndpoint: {
          method: 'GET',
          path: '/pms/v2/my-todos',
          itemsPath: 'data.list',
          fieldMap: { id: 'tid', displayId: 'taskCode', title: 'summary', taskType: 'category', status: 'stateId', plannedDate: 'dueDay', assignee: 'worker', requirementRef: 'storyRef' },
          statusMap: { IN_QA: { phase: 'verification', completion: 'not-complete' }, OPEN: { phase: 'operations', completion: 'not-complete' } }
        }
      }
    },
    {
      instanceId: 'inst-gl',
      sourceInstanceId: 'gitlab-corp',
      pluginId: 'public.gitlab',
      pluginVersion: '1.0.0',
      label: 'GitLab 核心支付仓库',
      targetPlatformVersion: '17.6.2-ee',
      authMode: 'token',
      allowedHosts: [gitlabEp.host],
      allowedOperations: ['gitlab.version.read', 'gitlab.branches.list', 'gitlab.merge_requests.list', 'gitlab.commits.list'],
      scopeConfig: { baseUrl: gitlabEp.baseUrl, project: 'pay-core' }
    },
    {
      instanceId: 'inst-jk',
      sourceInstanceId: 'jenkins-corp',
      pluginId: 'public.jenkins',
      pluginVersion: '1.0.0',
      label: 'Jenkins SIT 流水线',
      targetPlatformVersion: '2.479.2',
      authMode: 'token',
      allowedHosts: [jenkinsEp.host],
      allowedOperations: ['jenkins.info.read', 'jenkins.job.builds.list'],
      scopeConfig: { baseUrl: jenkinsEp.baseUrl, job: 'pay-sit', environment: 'SIT' }
    },
    {
      instanceId: 'inst-conf',
      sourceInstanceId: 'confluence-corp',
      pluginId: 'public.confluence',
      pluginVersion: '1.0.0',
      label: 'Confluence 架构知识库',
      targetPlatformVersion: '8.5',
      authMode: 'public',
      allowedHosts: [collabEp.host],
      allowedOperations: ['confluence.spaces.list', 'confluence.content.list'],
      scopeConfig: { baseUrl: collabEp.baseUrl, spaceKey: 'PAY' }
    },
    {
      instanceId: 'inst-mm',
      sourceInstanceId: 'mattermost-corp',
      pluginId: 'public.mattermost',
      pluginVersion: '1.0.0',
      label: 'Mattermost 交付频道',
      targetPlatformVersion: '9.5.2',
      authMode: 'public',
      allowedHosts: [collabEp.host],
      allowedOperations: ['mattermost.system.ping', 'mattermost.user.me', 'mattermost.channel.posts.list'],
      scopeConfig: { baseUrl: collabEp.baseUrl, channelId: 'ch-pay' }
    },
    {
      instanceId: 'inst-cal',
      sourceInstanceId: 'cal-corp',
      pluginId: 'public.ical',
      pluginVersion: '1.0.0',
      label: '企业法定节假日日历',
      targetPlatformVersion: 'rfc5545',
      authMode: 'public',
      allowedHosts: [collabEp.host],
      allowedOperations: ['calendar.feed.read'],
      scopeConfig: { baseUrl: collabEp.baseUrl, path: '/holidays.ics', calendarRole: 'public-statutory', timeZone: 'Asia/Singapore' }
    }
  ],
  semantics: [],
  correlationRules: [
    {
      ruleId: 'branch-to-req',
      version: '1',
      description: 'Code title/branch PAY-xxxx-xx links to Requirement',
      fromKinds: ['code.branch', 'code.commit', 'code.merge-request'],
      targetKind: 'work.requirement',
      relationType: 'implements',
      sourceField: 'title',
      pattern: '(PAY-\\d{4}-\\d{2})',
      matchMode: 'exact-display-id',
      groupKey: 'corr',
      evidenceRefs: ['unified-e2e']
    },
    {
      ruleId: 'jenkins-branch-to-req',
      version: '1',
      description: 'Jenkins branch PAY-xxxx-xx verifies Requirement',
      fromKinds: ['delivery.build', 'delivery.deployment'],
      targetKind: 'work.requirement',
      relationType: 'verifies',
      sourceField: 'branch',
      pattern: '(PAY-\\d{4}-\\d{2})',
      matchMode: 'exact-display-id',
      groupKey: 'corr',
      evidenceRefs: ['unified-e2e']
    }
  ],
  identityRules: [],
  standards: [],
  authorities: [],
  consumptionHints: [],
  layers: [
    {
      layerId: 'sit-failed-alerts',
      version: '1',
      title: 'SIT 失败构建告警',
      description: '高亮 SIT 流水线失败记录',
      presentation: 'badge-alert',
      defaultVisible: true,
      order: 10,
      groupKey: 'ci',
      filter: { entityKinds: ['delivery.build'], deliveryStatuses: ['failed'] }
    },
    {
      layerId: 'standalone-ops-layer',
      version: '1',
      title: '独立运维待办',
      description: '展示未关联主需求的独立待办',
      presentation: 'timeline-track',
      defaultVisible: true,
      order: 20,
      groupKey: 'ops',
      filter: { standaloneOnly: true }
    }
  ],
  fixtures: [],
  evidenceRefs: ['unified-e2e']
};

const manifestPath = join(workDir, 'unified-substrate.json');
await writeFile(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
const expectedDigest = await computeManifestDigest(manifest);

let dshProc;
let browser;

try {
  dshProc = spawn(
    process.execPath,
    [cliScript, 'start-dsh', '--with-workbench', '--state', stateDir, '--subject', 'zhou', '--machine-json'],
    { cwd: root, env: { ...process.env }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }
  );

  let launchUrl = '';
  let stderrTail = '';
  const pendingJsonLines = [];
  const lineWaiters = [];

  dshProc.stderr.on('data', chunk => { stderrTail += chunk.toString('utf8'); });
  await new Promise((resolveReady, rejectReady) => {
    const timer = setTimeout(() => rejectReady(new Error(`Unified DSH timeout. stderr=${stderrTail}`)), 45_000);
    let buf = '';
    dshProc.stdout.on('data', chunk => {
      buf += chunk.toString('utf8');
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        const m = /WorkNerve 企业工作坊 URL:\s*(http:\/\/127\.0\.0\.1:\d+\S*)/.exec(line);
        if (m && !launchUrl) {
          launchUrl = m[1];
          clearTimeout(timer);
          resolveReady();
        }
        if (line.startsWith('Enterprise {')) {
          const parsed = JSON.parse(line.slice('Enterprise '.length));
          const waiter = lineWaiters.shift();
          if (waiter) waiter(parsed);
          else pendingJsonLines.push(parsed);
        }
      }
    });
    dshProc.once('exit', code => {
      if (!launchUrl) {
        clearTimeout(timer);
        rejectReady(new Error(`Unified DSH exited early code=${code} stderr=${stderrTail}`));
      }
    });
  });

  async function sendOp(cmdLine) {
    dshProc.stdin.write(cmdLine + '\n');
    if (pendingJsonLines.length > 0) return pendingJsonLines.shift();
    return new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error(`IPC timeout for: ${cmdLine}`)), 15_000);
      lineWaiters.push(val => { clearTimeout(t); res(val); });
    });
  }

  console.log(`[1/7] Unified DSH booted with --with-workbench (${elapsed()})`);

  try {
    browser = await chromium.launch({ headless: true, channel: 'chrome' });
  } catch {
    browser = await chromium.launch({ headless: true, channel: 'msedge' });
  }
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  page.on('pageerror', err => pageErrors.push(String(err)));
  page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });

  // Open DSH web shell (sets owner auth cookie) and dismiss DSH preview dialog
  await page.goto(launchUrl, { waitUntil: 'domcontentloaded' });
  await dismissDshPreview(page);
  const origin = new URL(launchUrl).origin;

  // Step 2: Open Owner Console, approve & hot-install substrate, grant subject, bind credentials, sync!
  const consolePage = await context.newPage();
  await consolePage.goto(`${origin}/__worknerve_enterprise/console`, { waitUntil: 'domcontentloaded' });
  await expect(consolePage.locator('h1')).toContainText('WorkNerve');

  const ownerPost = async (path, body) => consolePage.evaluate(async ({ p, b }) => {
    const r = await fetch(p, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Owner-Action': '1' },
      body: JSON.stringify(b)
    });
    return { status: r.status, body: await r.json() };
  }, { p: `/__worknerve_enterprise${path}`, b: body });

  const installRes = await ownerPost('/owner/approve-install', {
    manifestPath,
    approvedDigest: expectedDigest,
    approvedBy: 'maintainer-unified-e2e'
  });
  assert.equal(installRes.status, 200, JSON.stringify(installRes));
  assert.equal(installRes.body.data.boundInstanceCount, 6);

  const grantRes = await ownerPost('/owner/grant', { subject: 'zhou' });
  assert.equal(grantRes.status, 200);

  assert.equal((await ownerPost('/owner/credential', { sourceInstanceId: 'pms-corp', mode: 'browser-session', cookieHeader: 'PMS_SID=valid-session' })).status, 200);
  assert.equal((await ownerPost('/owner/credential', { sourceInstanceId: 'gitlab-corp', mode: 'token', secret: 'glpat-unified-123' })).status, 200);
  assert.equal((await ownerPost('/owner/credential', { sourceInstanceId: 'jenkins-corp', mode: 'token', secret: 'admin:jenkins-tok' })).status, 200);

  const syncRes = await ownerPost('/owner/sync', {});
  assert.equal(syncRes.status, 200, JSON.stringify(syncRes));
  assert.equal(syncRes.body.data.allOk, true, JSON.stringify(syncRes.body.data.results));
  await consolePage.close();
  console.log(`[2/7] Approved, hot-installed 6 sources, synced via Owner Console (${elapsed()})`);

  // Verify backend NextGen routes directly
  const layersApi = await page.evaluate(async () => {
    const r = await fetch('/__worknerve_next/adapter-layers', { credentials: 'same-origin' });
    return { status: r.status, body: await r.json() };
  });
  assert.equal(layersApi.status, 200, JSON.stringify(layersApi));
  assert.equal(layersApi.body.enterpriseMode, true);
  assert.equal(layersApi.body.consoleUrl, '/__worknerve_enterprise/console');
  assert.equal(layersApi.body.layers.length, 2, JSON.stringify(layersApi.body.layers));

  // Step 3: Click DSH native sidebar `需求动态` to open the REAL merged NextGen Business Map!
  const navBtn = page.getByRole('button', { name: /需求动态|WorkNerve/i }).first();
  await expect(navBtn).toBeVisible({ timeout: 15_000 });
  await navBtn.click();

  const mapApp = page.locator('[data-mp-app]');
  await expect(mapApp).toBeVisible({ timeout: 15_000 });
  await expect(mapApp).toHaveAttribute('data-viewer-binding', 'enterprise-subject');

  // Verify real enterprise requirements & first-class standalone todos (ZERO fake STANDALONE-TODO requirement shell)!
  await expect(mapApp).toContainText('PAY-2026-01');
  await expect(mapApp).toContainText('支付渠道自动切流与对账闭环');
  await expect(mapApp).toContainText('PAY-2026-02');
  await expect(mapApp).toContainText('独立待办');
  await expect(mapApp).not.toContainText('独立待办与跨系统事项');
  console.log(`[3/7] Real Enterprise data rendered on merged NextGen Business Map (${elapsed()})`);

  // Step 4: Open Unified Lens (`图层`) popover and verify dynamic enterprise `adapter/*` layers appear & toggle!
  const layersTrigger = mapApp.getByRole('button', { name: /图层|Layers/i }).first();
  await layersTrigger.click();
  const layersDialog = page.locator('[data-pane].pop-overlays');
  await expect(layersDialog).toBeVisible({ timeout: 5_000 });
  await expect(layersDialog).toContainText('外部适配图层');
  await expect(layersDialog).toContainText('SIT 失败构建告警');
  assert.ok(layersApi.body.layers.some(l => l.label === '独立运维待办'), 'Standalone ops layer must be preserved in /adapter-layers');

  // Toggle SIT 失败构建告警 ON
  const sitLayerBtn = layersDialog.getByRole('button', { name: /SIT 失败构建告警/ }).first();
  await sitLayerBtn.click();
  await expect(sitLayerBtn).toHaveAttribute('aria-pressed', 'true');
  console.log(`[4/7] Enterprise custom layers visible & interactive in Unified Lens (${elapsed()})`);

  // Step 5: Dynamically add a NEW personal custom layer via Workshop IPC while map is open -> live SSE push!
  const newLayerJson = JSON.stringify({
    layerId: 'my-qa-focus',
    version: '1',
    title: '我的验证关注图层',
    presentation: 'badge-alert',
    defaultVisible: true,
    order: 5,
    groupKey: 'personal',
    filter: { ownerRefs: ['zhou'] }
  });
  const setLayerRes = await sendOp(`set-layer zhou '${newLayerJson}'`);
  assert.equal(setLayerRes.ok, true, JSON.stringify(setLayerRes));
  await expect(layersDialog).toContainText('我的验证关注图层', { timeout: 10_000 });
  await page.keyboard.press('Escape');
  await expect(layersDialog).toBeHidden();
  console.log(`[5/7] Dynamic personal layer propagated live via SSE without reload (${elapsed()})`);

  // Step 6: Search via Ctrl+K for Confluence design doc & open Connection popover to verify Owner Console link
  await page.keyboard.press('Control+k');
  const finderInput = page.locator('.wn-finder input[role="combobox"]');
  await expect(finderInput).toBeVisible({ timeout: 5_000 });
  await finderInput.fill('容灾设计文档');
  await expect(page.locator('#wn-results')).toContainText('PAY-2026-01 渠道切流容灾设计文档');
  await page.keyboard.press('Enter');
  // Inspector drawer opens for the Confluence document
  await expect(page.locator('[data-mp-app]')).toContainText('PAY-2026-01 渠道切流容灾设计文档');
  await page.keyboard.press('Escape');

  // Unified single Connection entry (duplicate 企业数据 dropdown removed!)
  const connBtn = mapApp.locator('button[data-open-workshop]');
  await expect(connBtn).toContainText('连接');
  await connBtn.click();
  const adapterPop = page.locator('[data-workshop-studio]');
  await expect(adapterPop).toBeVisible({ timeout: 5_000 });
  await expect(adapterPop).toContainText('自研需求与待办平台');
  await adapterPop.locator('[data-open-space-drawer]').click();
  const spaceDrawer = page.locator('[data-space-drawer]');
  await expect(spaceDrawer).toBeVisible({ timeout: 5_000 });
  await spaceDrawer.locator('details.wn-sd-tech summary').click();
  await expect(spaceDrawer).toContainText('corp.unified.workbench.substrate');
  console.log(`[6/7] Ctrl+K search + Inspector + Layer 1 Connection popover & Layer 2 Space drawer verified (${elapsed()})`);

  // Step 7: Trigger LeaveSpace/Revoke from Layer 2 Space drawer -> fail-closed across BOTH NextGen & Enterprise Workshop, then re-grant!
  await spaceDrawer.locator('[data-leave-space]').click();
  await spaceDrawer.locator('[data-confirm-leave-space]').click();
  const revokedPanel = page.locator('[data-mp-state="revoked"]');
  await expect(revokedPanel).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('body')).not.toContainText('支付渠道自动切流与对账闭环');

  const [gRes, lRes] = await Promise.all([
    context.request.get(`${origin}/__worknerve_enterprise/graph`),
    context.request.get(`${origin}/__worknerve_next/adapter-layers`)
  ]);
  assert.equal(gRes.status(), 403, 'Enterprise graph must fail closed on revoke');
  assert.equal(lRes.status(), 403, 'Adapter layers must fail closed on revoke');

  // Re-grant -> auto-reconnect (or manual reconnect fallback) -> public sources auto-sync in background while authenticated sources stay fail-closed!
  await revokedPanel.locator('[data-mp-grant]').click();
  const reconnectBtn = page.locator('[data-mp-state="granted"] [data-mp-reconnect]');
  await Promise.race([
    mapApp.waitFor({ state: 'visible', timeout: 10_000 }),
    reconnectBtn.waitFor({ state: 'visible', timeout: 10_000 })
  ]).catch(() => {});
  if (!(await mapApp.isVisible().catch(() => false)) && await reconnectBtn.isVisible().catch(() => false)) {
    await reconnectBtn.click({ timeout: 2_000 }).catch(() => {});
  }
  await expect(mapApp).toBeVisible({ timeout: 10_000 });
  await expect(mapApp.locator('button[data-open-workshop]')).toContainText('连接');
  // Confluence maps to first-class work.document (never fake work.requirement), so verify
  // public-source auto-sync via live NextGen workspace documents & Ctrl+K Finder while
  // authenticated PMS requirements remain fail-closed!
  await expect.poll(async () => {
    const r = await context.request.get(`${origin}/__worknerve_next/workspace`);
    if (r.status() !== 200) return false;
    const body = await r.json();
    return (body.snapshot?.documents ?? []).some(d => String(d.title ?? '').includes('PAY-2026-01 渠道切流容灾设计文档'));
  }, { timeout: 10_000 }).toBe(true);
  if (await page.locator('[data-workshop-studio]').isVisible().catch(() => false)) {
    await page.keyboard.press('Escape');
  }
  await page.keyboard.press('Control+k');
  await expect(finderInput).toBeVisible({ timeout: 5_000 });
  await finderInput.fill('容灾设计文档');
  await expect(page.locator('#wn-results')).toContainText('PAY-2026-01 渠道切流容灾设计文档', { timeout: 5_000 });
  await page.keyboard.press('Escape');
  await expect(mapApp).not.toContainText('支付渠道自动切流与对账闭环');

  // Re-bind personal credentials via API -> automatic background sync recovers authenticated requirements with ZERO manual sync click!
  const rebindRes = await page.evaluate(async () => {
    const r = await fetch('/__worknerve_enterprise/owner/credential', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Owner-Action': '1' },
      body: JSON.stringify({ sourceInstanceId: 'pms-corp', mode: 'browser-session', cookieHeader: 'PMS_SID=valid-session' })
    });
    return r.status;
  });
  assert.equal(rebindRes, 200);
  // Stage B No-Rug-Pull multi-source lock keeps Stage B open while 2 sources remain pending login,
  // exposing `[data-stageb-enter-map]` once background sync lands synced items.
  const enterMapBtn = mapApp.locator('[data-stageb-enter-map]');
  await Promise.race([
    enterMapBtn.waitFor({ state: 'visible', timeout: 15_000 }),
    mapApp.getByText('支付渠道自动切流与对账闭环').first().waitFor({ state: 'visible', timeout: 15_000 })
  ]).catch(() => {});
  if (await enterMapBtn.isVisible().catch(() => false)) {
    await enterMapBtn.click();
  }
  await expect(mapApp).toContainText('支付渠道自动切流与对账闭环', { timeout: 15_000 });
  console.log(`[7/7] Atomic fail-closed revocation, credential wipe, re-grant & automatic background re-sync verified (${elapsed()})`);

  assert.equal(pageErrors.length, 0, `Unexpected page errors: ${pageErrors.join(' | ')}`);
  assert.equal(consoleErrors.length, 0, `Unexpected console errors: ${consoleErrors.join(' | ')}`);

  console.log(`ALL 7 UNIFIED WORKBENCH + ENTERPRISE WORKSHOP E2E CHECKS PASSED IN REAL DSH (${elapsed()})`);
} finally {
  if (browser) await browser.close().catch(() => {});
  if (dshProc && dshProc.exitCode === null) {
    try { dshProc.stdin.write('q\n'); } catch { /* ignore */ }
    await new Promise(res => {
      const t = setTimeout(() => { try { dshProc.kill(); } catch {} res(); }, 4000);
      dshProc.once('exit', () => { clearTimeout(t); res(); });
    });
  }
  await Promise.all([
    closeServer(pmsServer),
    closeServer(gitlabServer),
    closeServer(jenkinsServer),
    closeServer(collabServer)
  ]);
  await rm(workDir, { recursive: true, force: true }).catch(() => {});
}
