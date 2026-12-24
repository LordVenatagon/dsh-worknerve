// End-to-End verification inside REAL installed DSH (`D:\tools\dsh`) proving all 7
// real-user experience improvements (ADR-0005):
//   1. Declarative arbitrary self-built portal (POST /pms/v2/story/search + GET /pms/v2/my-todos,
//      nested data.records / data.list, custom storyCode/storyName/stateId fieldMap & statusMap)
//   2. Hot-derived endpoints directly from approved manifest (ZERO --endpoints file, ZERO restart!)
//   3. Candidate dry-run preview BEFORE approval (returns real mapped STORY-901/TK-701 samples without installing)
//   4. Trusted Owner Console UI (/__worknerve_enterprise/console) + CSRF-protected Owner POST APIs
//      (approve-install, credential, sync, check, schedule — zero terminal commands needed!)
//   5. Single-instance multi-repo GitLab (`projects: ['pay-core', 'pay-gateway']`) &
//      multi-job Jenkins (`jobs: ['pay-sit', 'pay-prod']`) sharing 1 credential with isolated checkpoints
//   6. Auth-B Cookie expiry detection (`expiredAuthSources`) + one-click renewal (`/owner/renew-cookie`)
//   7. Non-reentrant background incremental sync scheduler (`/owner/schedule`)

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';
import { ADAPTER_SDK_VERSION } from '../../packages/contracts/src/adapter-sdk.ts';
import { computeManifestDigest } from '../../packages/worknerve/src/domains/integration/asset-registry.ts';

if (process.platform !== 'win32' || !process.env.WORKNERVE_DSH_DESKTOP_ROOT) {
  throw new Error('Set WORKNERVE_DSH_DESKTOP_ROOT (e.g. $env:WORKNERVE_DSH_DESKTOP_ROOT = "D:\\tools\\dsh")');
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const cliScript = join(root, 'scripts', 'worknerve-enterprise.mjs');
const scratchBase = await realpath(tmpdir());
const workDir = await mkdtemp(join(scratchBase, 'worknerve-p0-ux-e2e-'));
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

// 1) Completely non-standard self-built corporate portal (custom paths, nested JSON, custom field names, SSO cookie)
let currentSid = 'PMS_SID=session-v1';
const pmsServer = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  if (req.method === 'GET' && url.pathname === '/sso') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html><body>
      <form action="/sso" method="post"><button id="btn-login" type="submit">SSO登录</button></form>
    </body></html>`);
    return;
  }
  if (req.method === 'POST' && url.pathname === '/sso') {
    currentSid = `PMS_SID=session-renewed-${Date.now()}`;
    res.writeHead(302, { 'set-cookie': `${currentSid}; Path=/; HttpOnly`, location: '/home' });
    res.end();
    return;
  }
  if (req.method === 'GET' && url.pathname === '/home') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html><body><div data-loaded="true">Contoso PMS Home</div></body></html>');
    return;
  }
  const hasCookie = String(req.headers.cookie ?? '').includes(currentSid);
  if (!hasCookie) {
    res.writeHead(302, { location: '/sso' });
    res.end();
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
            storyId: 's-901',
            storyCode: 'STORY-901',
            storyName: '异构自研平台声明式字段映射验证',
            stateId: 'IN_QA',
            releaseDay: '2026-12-28',
            ownerName: 'zhou'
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
            tid: 't-701',
            taskCode: 'TK-701',
            summary: '独立非需求巡检待办',
            category: 'OPS_CHECK',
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

// 2) Multi-repo GitLab server (pay-core + pay-gateway sharing ONE PAT)
const glToken = 'glpat-multi-repo-demo-2026';
const gitlabServer = createServer((req, res) => {
  if (req.headers['private-token'] !== glToken) {
    res.writeHead(401).end();
    return;
  }
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  if (url.pathname === '/api/v4/version') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ version: '16.11.2-ee' }));
    return;
  }
  const m = /^\/api\/v4\/projects\/([^/]+)\/(repository\/branches|merge_requests|repository\/commits)$/.exec(url.pathname);
  if (m) {
    const project = decodeURIComponent(m[1]);
    const kind = m[2];
    res.writeHead(200, { 'content-type': 'application/json' });
    if (kind === 'repository/branches') {
      res.end(JSON.stringify([{ name: `feat/${project}-STORY-901`, commit: { id: `sha-${project}-1` } }]));
    } else if (kind === 'merge_requests') {
      res.end(JSON.stringify([]));
    } else {
      res.end(JSON.stringify([]));
    }
    return;
  }
  res.writeHead(404).end();
});

// 3) Multi-job Jenkins server (pay-sit + pay-prod sharing ONE credential)
const jkSecret = 'zhou:jk-multi-job-2026';
const jkAuth = 'Basic ' + Buffer.from(jkSecret).toString('base64');
const jenkinsServer = createServer((req, res) => {
  if (req.headers.authorization !== jkAuth) {
    res.writeHead(401).end();
    return;
  }
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  if (url.pathname === '/api/json') {
    res.writeHead(200, { 'content-type': 'application/json', 'x-jenkins': '2.440.1' });
    res.end(JSON.stringify({ mode: 'NORMAL', jobs: [{ name: 'pay-sit' }, { name: 'pay-prod' }] }));
    return;
  }
  const m = /^\/job\/([^/]+)\/api\/json$/.exec(url.pathname);
  if (m) {
    const job = decodeURIComponent(m[1]);
    res.writeHead(200, { 'content-type': 'application/json', 'x-jenkins': '2.440.1' });
    res.end(JSON.stringify({
      name: job,
      builds: [{
        number: job === 'pay-sit' ? 11 : 22,
        building: false,
        result: 'SUCCESS',
        timestamp: Date.parse('2026-12-24T08:00:00Z'),
        actions: [{
          lastBuiltRevision: { SHA1: `sha-${job}-99`, branch: [{ name: `origin/feat/${job}-STORY-901` }] }
        }]
      }]
    }));
    return;
  }
  res.writeHead(404).end();
});

const [pms, gl, jk] = await Promise.all([listen(pmsServer), listen(gitlabServer), listen(jenkinsServer)]);

// Notice: NO --endpoints flag passed to start-dsh! All endpoints hot-derived from manifest!
async function startDshWithoutEndpoints() {
  const launcher = spawn(process.execPath, [
    cliScript, 'start-dsh', '--state', stateDir, '--subject', 'zhou', '--machine-json'
  ], { cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: process.env });
  const exited = new Promise(r => launcher.once('close', code => r(code)));
  let stderr = '';
  launcher.stderr.setEncoding('utf8').on('data', d => { stderr += d; });
  const listeners = new Set();
  let buf = '';
  const url = await new Promise((resolvePromise, rejectPromise) => {
    const timer = setTimeout(() => rejectPromise(new Error(`DSH start timeout: ${stderr}`)), 45_000);
    launcher.stdout.setEncoding('utf8').on('data', chunk => {
      buf += chunk;
      let idx;
      while ((idx = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, idx).replace(/\r$/, '');
        buf = buf.slice(idx + 1);
        const m = line.match(/^WorkNerve 企业工作坊 URL:\s*(http:\/\/127\.0\.0\.1:\d+\S*)$/);
        if (m) { clearTimeout(timer); resolvePromise(m[1]); }
        for (const fn of [...listeners]) fn(line);
      }
    });
    launcher.once('close', code => { clearTimeout(timer); rejectPromise(new Error(`DSH exited early (${code}): ${stderr}`)); });
  });
  function sendOp(cmdLine) {
    return new Promise((resolvePromise, rejectPromise) => {
      const timer = setTimeout(() => { listeners.delete(onLine); rejectPromise(new Error(`Timeout: ${cmdLine}`)); }, 45_000);
      function onLine(line) {
        const m = line.match(/^Enterprise (\{.+\})$/);
        if (!m) return;
        clearTimeout(timer);
        listeners.delete(onLine);
        resolvePromise(JSON.parse(m[1]));
      }
      listeners.add(onLine);
      launcher.stdin.write(cmdLine + '\n');
    });
  }
  async function stop() {
    if (launcher.exitCode === null) launcher.stdin.end('q\n');
    const code = await exited;
    assert.equal(code, 0, `Expected clean exit 0, got ${code}; stderr=${stderr}`);
  }
  return { url, origin: new URL(url).origin, sendOp, stop };
}

async function openOwnerBrowser(url, origin) {
  const args = ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--no-proxy-server', '--disable-gpu'];
  let browser;
  for (const opts of [{ channel: 'chrome', headless: true, args }, { headless: true, args }, { channel: 'msedge', headless: true, args }]) {
    try { browser = await chromium.launch(opts); break; } catch { /* next */ }
  }
  const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 1280, height: 860 }, serviceWorkers: 'block' });
  await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const page = await context.newPage();
  // Visit tokenized DSH URL once to establish authenticated owner session cookie!
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  return { browser, page };
}

try {
  const manifest = {
    formatVersion: '1',
    packageId: 'enterprise.contoso.zeroendpoints',
    packageVersion: '1.0.0',
    scope: 'enterprise',
    protocolVersion: '1.0.0-rc.2',
    sdkVersion: ADAPTER_SDK_VERSION,
    plugins: [
      { pluginId: 'enterprise.contoso.pms', pluginVersion: '1.0.0' },
      { pluginId: 'public.gitlab', pluginVersion: '1.0.0' },
      { pluginId: 'public.jenkins', pluginVersion: '1.0.0' }
    ],
    topology: [
      {
        instanceId: 'inst-pms',
        sourceInstanceId: 'contoso-pms',
        pluginId: 'enterprise.contoso.pms',
        pluginVersion: '1.0.0',
        label: 'Contoso 异构自研需求平台',
        targetPlatformVersion: 'pms-2.0',
        authMode: 'browser-session',
        allowedHosts: [pms.host],
        allowedOperations: ['portal.req.query', 'portal.todo.list'],
        scopeConfig: {
          baseUrl: pms.baseUrl,
          reqEndpoint: {
            method: 'POST',
            path: '/pms/v2/story/search',
            itemsPath: 'data.records',
            hasMorePath: 'data.hasMore',
            fieldMap: {
              id: 'storyId',
              displayId: 'storyCode',
              title: 'storyName',
              status: 'stateId',
              plannedDate: 'releaseDay',
              owner: 'ownerName'
            },
            statusMap: {
              IN_QA: { phase: 'qa', completion: 'not-complete' },
              DONE: { phase: 'released', completion: 'complete' }
            }
          },
          todoEndpoint: {
            method: 'GET',
            path: '/pms/v2/my-todos',
            itemsPath: 'data.list',
            fieldMap: {
              id: 'tid',
              displayId: 'taskCode',
              title: 'summary',
              taskType: 'category',
              status: 'stateId',
              plannedDate: 'dueDay',
              assignee: 'worker'
            },
            statusMap: {
              OPEN: { phase: 'open', completion: 'not-complete' }
            }
          }
        }
      },
      {
        instanceId: 'inst-gl-multi',
        sourceInstanceId: 'contoso-gitlab',
        pluginId: 'public.gitlab',
        pluginVersion: '1.0.0',
        label: 'Multi-Repo GitLab',
        targetPlatformVersion: 'gitlab-16.11',
        authMode: 'token',
        allowedHosts: [gl.host],
        allowedOperations: ['gitlab.version.read', 'gitlab.branches.list', 'gitlab.merge_requests.list', 'gitlab.commits.list'],
        scopeConfig: {
          baseUrl: gl.baseUrl,
          projects: ['pay-core', 'pay-gateway']
        }
      },
      {
        instanceId: 'inst-jk-multi',
        sourceInstanceId: 'contoso-jenkins',
        pluginId: 'public.jenkins',
        pluginVersion: '1.0.0',
        label: 'Multi-Job Jenkins',
        environment: 'multi',
        targetPlatformVersion: 'jenkins-2.440',
        authMode: 'token',
        allowedHosts: [jk.host],
        allowedOperations: ['jenkins.info.read', 'jenkins.job.builds.list'],
        scopeConfig: {
          baseUrl: jk.baseUrl,
          jobs: ['pay-sit', 'pay-prod']
        }
      }
    ],
    semantics: [],
    correlationRules: [
      {
        ruleId: 'br-story',
        version: '1',
        description: 'Branch STORY-xxx links to Requirement',
        fromKinds: ['code.branch'],
        targetKind: 'work.requirement',
        relationType: 'implements',
        matchMode: 'exact-display-id',
        sourceField: 'branch',
        pattern: '(STORY-\\d+)',
        groupKey: 'corr',
        evidenceRefs: ['p0-ux']
      }
    ],
    identityRules: [],
    standards: [],
    authorities: [],
    consumptionHints: [],
    layers: [
      {
        layerId: 'layer.stories',
        version: '1',
        title: '异构平台需求层',
        presentation: 'timeline-track',
        defaultVisible: true,
        order: 10,
        groupKey: 'custom-layers',
        filter: { entityKinds: ['work.requirement'] }
      }
    ],
    fixtures: [],
    evidenceRefs: ['p0-ux-e2e']
  };

  const manifestPath = join(workDir, 'candidate-manifest.json');
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
  const digest = await computeManifestDigest(manifest);

  const dsh = await startDshWithoutEndpoints();
  let browser;
  try {
    const ui = await openOwnerBrowser(dsh.url, dsh.origin);
    browser = ui.browser;
    const ownerPost = async (path, body, withHeader = true) => {
      const res = await ui.page.request.post(new URL(`/__worknerve_enterprise/owner${path}`, dsh.origin).href, {
        headers: {
          'content-type': 'application/json',
          ...(withHeader ? { 'x-worknerve-owner-action': '1' } : {})
        },
        data: body
      });
      return { status: res.status(), json: await res.json() };
    };

    // 1) Render Trusted Owner Console UI in headless browser!
    await ui.page.goto(new URL('/__worknerve_enterprise/console', dsh.origin).href, { waitUntil: 'domcontentloaded' });
    await expect(ui.page.getByText('WorkNerve 企业工作坊 · 可信本地审批与凭据台')).toBeVisible();

    // 2) Verify CSRF protection on Owner POST APIs (missing X-WorkNerve-Owner-Action header -> 403!)
    const csrfBlocked = await ownerPost('/grant', { subject: 'zhou' }, false);
    assert.equal(csrfBlocked.status, 403, 'Owner POST without CSRF header must return 403');

    // 3) Grant + bind credentials via Owner Console POST API (zero terminal commands!)
    assert.equal((await ownerPost('/grant', { subject: 'zhou' })).json.ok, true);
    assert.equal((await ownerPost('/credential', { sourceInstanceId: 'contoso-pms', mode: 'browser-session', cookieHeader: currentSid })).json.ok, true);
    assert.equal((await ownerPost('/credential', { sourceInstanceId: 'contoso-gitlab', mode: 'token', secret: glToken })).json.ok, true);
    assert.equal((await ownerPost('/credential', { sourceInstanceId: 'contoso-jenkins', mode: 'token', secret: jkSecret })).json.ok, true);

    // 4) Candidate dry-run preview BEFORE approval/installation!
    const prev = await ownerPost('/preview-candidate', { manifestPath });
    assert.equal(prev.status, 200, `preview-candidate failed: ${JSON.stringify(prev.json)}`);
    assert.equal(prev.json.ok, true);
    assert.equal(prev.json.data.status, 'candidate-unapproved');
    assert.equal(prev.json.data.installed, false);
    const pmsPrev = prev.json.data.sources.find(s => s.sourceInstanceId === 'contoso-pms');
    assert.equal(pmsPrev.checkOk, true);
    assert.equal(pmsPrev.samples.requirements[0].displayId, 'STORY-901');
    assert.equal(pmsPrev.samples.requirements[0].state.phase, 'qa');
    assert.equal(pmsPrev.samples.tasks[0].displayId, 'TK-701');
    console.log(`[Step 1-3 PASS ${elapsed()}] Owner Console + CSRF + Pre-Approval Dry-Run Preview mapped custom STORY-901 & TK-701 without installing!`);

    // 5) Approve & HOT-INSTALL via Owner Console (ZERO --endpoints, ZERO DSH restart!)
    // Agent self-approval MUST still be rejected!
    const selfApp = await ownerPost('/approve-install', { manifestPath, approvedDigest: digest, approvedBy: 'agent-llm' });
    assert.equal(selfApp.json.ok, false);
    const appRes = await ownerPost('/approve-install', { manifestPath, approvedDigest: digest, approvedBy: 'maintainer-zhou' });
    assert.equal(appRes.json.ok, true, `Hot approve-install failed: ${JSON.stringify(appRes)}`);

    // 6) Sync via Owner Console -> verifies declarative custom portal + multi-repo GitLab + multi-job Jenkins!
    const syncRes = await ownerPost('/sync', {});
    assert.equal(syncRes.json.ok, true);
    assert.equal(syncRes.json.data.allOk, true, `Sync failed: ${JSON.stringify(syncRes.json.data.results)}`);
    const glSyncs = syncRes.json.data.results.filter(r => r.sourceInstanceId === 'contoso-gitlab');
    const jkSyncs = syncRes.json.data.results.filter(r => r.sourceInstanceId === 'contoso-jenkins');
    assert.equal(glSyncs.length, 2, 'Single GitLab instance must sync BOTH pay-core & pay-gateway');
    assert.equal(jkSyncs.length, 2, 'Single Jenkins instance must sync BOTH pay-sit & pay-prod');

    const graphRes = await dsh.sendOp('graph zhou');
    assert.equal(graphRes.data.graph.requirements[0].displayId, 'STORY-901');
    assert.equal(graphRes.data.graph.standaloneTasks[0].displayId, 'TK-701');
    assert.equal(graphRes.data.graph.codeActivities.length, 2);
    assert.equal(graphRes.data.graph.deliveryRecords.length, 2);
    assert.equal(graphRes.data.graph.relations.length, 2, 'Both pay-core & pay-gateway branches must link to STORY-901');
    console.log(`[Step 4-5 PASS ${elapsed()}] Hot-install (ZERO endpoints.json/restart) + Multi-Repo GitLab (2) + Multi-Job Jenkins (2) + Custom PMS synced!`);

    // 7) Expire PMS cookie -> detect expiredAuthSources -> One-Click Renewal via /owner/renew-cookie -> Recover!
    currentSid = 'PMS_SID=rotated-on-server';
    const expSync = await ownerPost('/sync', {});
    assert.equal(expSync.json.data.allOk, false);
    const stRes = await (await ui.page.request.get(new URL('/__worknerve_enterprise/status', dsh.origin).href)).json();
    assert.deepEqual(stRes.syncSchedule.expiredAuthSources, ['contoso-pms'], 'Must surface expired Auth-B source in status');

    const renew = await ownerPost('/renew-cookie', {
      sourceInstanceId: 'contoso-pms',
      url: `${pms.baseUrl}/home`,
      loginUrl: `${pms.baseUrl}/sso`,
      headed: false
    });
    assert.equal(renew.json.ok, true, `One-click cookie renewal failed: ${JSON.stringify(renew)}`);
    const recSync = await ownerPost('/sync', {});
    assert.equal(recSync.json.data.allOk, true, 'Sync must recover 100% after one-click cookie renewal');
    console.log(`[Step 6 PASS ${elapsed()}] Auth-B expiry detected & one-click cookie renewal recovered sync!`);

    // 8) Controlled Background Incremental Sync Scheduler!
    const beforeRuns = (await (await ui.page.request.get(new URL('/__worknerve_enterprise/status', dsh.origin).href)).json()).syncSchedule.runCount;
    const schedOn = await ownerPost('/schedule', { intervalSec: 1 });
    assert.equal(schedOn.json.schedule.enabled, true);
    await new Promise(r => setTimeout(r, 2300));
    const afterSt = await (await ui.page.request.get(new URL('/__worknerve_enterprise/status', dsh.origin).href)).json();
    assert.ok(afterSt.syncSchedule.runCount > beforeRuns, `Expected background sync runs > ${beforeRuns}, got ${afterSt.syncSchedule.runCount}`);
    await ownerPost('/schedule', { intervalSec: 0 });
    console.log(`[Step 7 PASS ${elapsed()}] Background incremental sync scheduler ran automatically (${beforeRuns} -> ${afterSt.syncSchedule.runCount}) & stopped cleanly!`);
    console.log(`ALL 7 REAL-USER EXPERIENCE CAPABILITIES PASSED IN INSTALLED DSH (${elapsed()})`);
  } finally {
    await browser?.close();
    await dsh.stop();
  }
} finally {
  await Promise.all([closeServer(pmsServer), closeServer(gitlabServer), closeServer(jenkinsServer)]);
  await rm(workDir, { recursive: true, force: true });
}
