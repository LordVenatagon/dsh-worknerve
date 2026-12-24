// Harsh real-world enterprise simulation against REAL installed DSH (`D:\tools\dsh`).
// Run with:
//   $env:WORKNERVE_DSH_DESKTOP_ROOT = 'D:\tools\dsh'
//   node tests/host/dsh-enterprise-simulation.mjs
//
// Proves all production-grade scenarios end-to-end inside installed DSH Web + SQLite/WAL:
//   Scene 1: Headless browser L0/L1/L2 exploration -> external pack -> intranet rebind
//   Scene 2: Real DSH Launch #1 -> versionDrift detection (jenkins-2.440 vs live 2.452.0)
//            + multi-day DTEND enterprise freeze calendar via audited ical.js + native chat
//   Scene 3: Live fault injection -> Auth-B SSO 302 redirect (unauthenticated) + Jenkins SIT 500 outage
//            -> partial-failure isolation (other sources still succeed) -> credential refresh & recovery
//   Scene 4: All 4 evolution updates (standard-refresh, 3rd Jenkins topology add, mapping-correction,
//            mark-known-bad + safe rollback blocking known-bad digest & allowing clean prior digest)
//   Scene 5: Two-member isolation (zhou vs lin), revoke zhou without affecting lin,
//            REAL DSH cold restart verifying SQLite/WAL persistence of lin's state, known-bad list,
//            and zero resurrection of revoked zhou data!

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';
import { ADAPTER_SDK_VERSION } from '../../packages/contracts/src/adapter-sdk.ts';
import { startSimulatedIntranet } from '../fixtures/simulated-intranet.mjs';

if (process.platform !== 'win32' || !process.env.WORKNERVE_DSH_DESKTOP_ROOT) {
  throw new Error('Set WORKNERVE_DSH_DESKTOP_ROOT (e.g. $env:WORKNERVE_DSH_DESKTOP_ROOT = "D:\\tools\\dsh")');
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const cliScript = join(root, 'scripts', 'worknerve-enterprise.mjs');
const scratchBase = await realpath(tmpdir());
const workDir = await mkdtemp(join(scratchBase, 'worknerve-enterprise-sim-'));
const stateDir = join(workDir, 'dsh-state');
const t0 = Date.now();
const elapsed = () => `${Date.now() - t0}ms`;

function listen(server) {
  return new Promise((resolvePromise, rejectPromise) => {
    server.once('error', rejectPromise);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolvePromise({ host: `127.0.0.1:${addr.port}`, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function closeServer(server) {
  return new Promise(resolvePromise => server.close(() => resolvePromise()));
}

function runCliJson(args) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(process.execPath, [cliScript, ...args], {
      cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: process.env
    });
    let out = '', err = '';
    child.stdout.setEncoding('utf8').on('data', d => { out += d; });
    child.stderr.setEncoding('utf8').on('data', d => { err += d; });
    child.once('error', rejectPromise);
    child.once('close', code => {
      if (code !== 0) return rejectPromise(new Error(`CLI ${args[0]} exited ${code}: ${err || out}`));
      resolvePromise(JSON.parse(out));
    });
  });
}

async function startInstalledDsh(endpointsPath) {
  const launcher = spawn(process.execPath, [
    cliScript, 'start-dsh', '--state', stateDir, '--endpoints', endpointsPath, '--subject', 'zhou', '--machine-json'
  ], { cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: process.env });

  const exited = new Promise(resolvePromise => launcher.once('close', code => resolvePromise(code)));
  let stderr = '';
  launcher.stderr.setEncoding('utf8').on('data', d => { stderr += d; });
  const listeners = new Set();
  let buf = '';
  const url = await new Promise((resolvePromise, rejectPromise) => {
    const timer = setTimeout(() => rejectPromise(new Error(`DSH start timeout. stderr: ${stderr}`)), 45_000);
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
      const timer = setTimeout(() => { listeners.delete(onLine); rejectPromise(new Error(`Timeout on cmd: ${cmdLine}`)); }, 20_000);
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
    assert.equal(code, 0, `Expected clean DSH exit 0, got ${code}`);
  }

  return { url, origin: new URL(url).origin, sendOp, stop };
}

async function openHeadlessDshPage(url, origin) {
  const args = ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--no-proxy-server', '--disable-gpu'];
  let browser;
  let lastErr;
  for (const opts of [{ channel: 'chrome', headless: true, args }, { headless: true, args }, { channel: 'msedge', headless: true, args }]) {
    try {
      browser = await chromium.launch(opts);
      break;
    } catch (e) {
      lastErr = e;
    }
  }
  if (!browser) throw lastErr ?? new Error('Unable to launch headless Chromium');
  const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 1280, height: 860 }, serviceWorkers: 'block' });
  await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: '继续', exact: true }).click();
  const sendChat = async text => {
    const editor = page.locator('[contenteditable=true]').first();
    await editor.waitFor({ state: 'visible' });
    await editor.click();
    await page.keyboard.insertText(text);
    await page.keyboard.press('Enter');
  };
  return { browser, page, sendChat };
}

const intranet = await startSimulatedIntranet();

// Fault-injectable proxies & multi-day DTEND calendar server for harsh simulation!
let portalForce302 = false;
let jenkinsSitForce500 = false;
let jenkinsProdLiveVersion = '2.452.0'; // Intentionally drifted from declared jenkins-2.440!

const proxyPortal = createServer(async (req, res) => {
  if (portalForce302 && req.url?.startsWith('/api/')) {
    res.writeHead(302, { location: 'https://sso.corp.internal/login?next=/portal' });
    res.end();
    return;
  }
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks);
  const upstream = await fetch(intranet.portal.baseUrl + req.url, {
    method: req.method,
    redirect: 'manual',
    headers: {
      ...(req.headers['content-type'] ? { 'content-type': String(req.headers['content-type']) } : {}),
      ...(req.headers.cookie ? { cookie: String(req.headers.cookie) } : {})
    },
    ...(req.method === 'POST' ? { body } : {})
  });
  const text = await upstream.text();
  const headers = { 'content-type': upstream.headers.get('content-type') ?? 'application/json' };
  const setCookie = upstream.headers.get('set-cookie');
  if (setCookie) headers['set-cookie'] = setCookie;
  const location = upstream.headers.get('location');
  if (location) headers['location'] = location;
  res.writeHead(upstream.status, headers);
  res.end(text);
});

const proxyJenkinsSit = createServer(async (req, res) => {
  if (jenkinsSitForce500) {
    res.writeHead(500, { 'content-type': 'text/plain' });
    res.end('Internal Jenkins Outage');
    return;
  }
  const upstream = await fetch(intranet.jenkinsSit.baseUrl + req.url, {
    headers: req.headers.authorization ? { authorization: String(req.headers.authorization) } : {}
  });
  res.writeHead(upstream.status, {
    'content-type': upstream.headers.get('content-type') ?? 'application/json',
    ...(upstream.headers.get('x-jenkins') ? { 'x-jenkins': upstream.headers.get('x-jenkins') } : {})
  });
  res.end(await upstream.text());
});

const proxyJenkinsProd = createServer(async (req, res) => {
  const upstream = await fetch(intranet.jenkinsProd.baseUrl + req.url, {
    headers: req.headers.authorization ? { authorization: String(req.headers.authorization) } : {}
  });
  res.writeHead(upstream.status, {
    'content-type': upstream.headers.get('content-type') ?? 'application/json',
    'x-jenkins': jenkinsProdLiveVersion
  });
  res.end(await upstream.text());
});

// Multi-day DTEND + STATUS:CANCELLED + CLASS:PRIVATE enterprise calendar to exercise real ical.js!
const multiDayCalServer = createServer((req, res) => {
  if (req.url === '/corp-freeze.ics') {
    if (req.headers.authorization !== `Bearer ${intranet.credentials.enterpriseCalToken}`) {
      res.writeHead(401).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'text/calendar; charset=utf-8' });
    res.end([
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Acme Corp//Freeze Calendar//CN',
      'BEGIN:VEVENT',
      'DTSTART;VALUE=DATE:20261229',
      'DTEND;VALUE=DATE:20270101',
      'SUMMARY:年末三天封网禁发',
      'CATEGORIES:FREEZE',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'DTSTART;VALUE=DATE:20261228',
      'SUMMARY:已取消封网演练',
      'STATUS:CANCELLED',
      'CATEGORIES:FREEZE',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'DTSTART;VALUE=DATE:20261227',
      'SUMMARY:高管私密日程不应进入共享日历',
      'CLASS:PRIVATE',
      'CATEGORIES:HOLIDAY',
      'END:VEVENT',
      'END:VCALENDAR'
    ].join('\r\n'));
    return;
  }
  res.writeHead(404).end();
});

const pPortal = await listen(proxyPortal);
const pSit = await listen(proxyJenkinsSit);
const pProd = await listen(proxyJenkinsProd);
const pCal = await listen(multiDayCalServer);

try {
  // === SCENE 1: Headless browser probe + dual-network pack & intranet rebind ===
  const bundlePath = join(workDir, 'portal-bundle.json');
  const cookiePath = join(workDir, 'local-cookie.json');
  const probeRes = await runCliJson([
    'probe-browser',
    '--url', `${pPortal.baseUrl}/portal`,
    '--login-url', `${pPortal.baseUrl}/login`,
    '--read-probe', 'POST:/api/req/query',
    '--read-probe', 'POST:/api/req/approve',
    '--out', bundlePath,
    '--cookie-out', cookiePath
  ]);
  assert.equal(probeRes.ok, true);
  assert.equal(probeRes.verifiedZeroSecrets, true);
  assert.equal(probeRes.cookieCaptured, true);
  assert.ok(probeRes.l2Blocked >= 1, 'L2 write guard must block /api/req/approve');
  assert.equal(intranet.stats.approveCalls.length, 0);
  const localCookie = JSON.parse(await readFile(cookiePath, 'utf8'));
  console.log(`[Scene 1 PASS ${elapsed()}] Headless probe: L0=${probeRes.l0Exchanges}, L1=${probeRes.l1Probes}, L2Blocked=${probeRes.l2Blocked}, approveCalls=0, cookieIsolated=true`);

  const draftManifestPath = join(workDir, 'draft-manifest.json');
  const draftManifest = {
    formatVersion: '1',
    packageId: 'enterprise.acme.sim',
    packageVersion: '1.0.0',
    scope: 'enterprise',
    protocolVersion: '1.0.0-rc.2',
    sdkVersion: ADAPTER_SDK_VERSION,
    plugins: [
      { pluginId: 'enterprise.acme.portal', pluginVersion: '1.0.0' },
      { pluginId: 'public.gitlab', pluginVersion: '1.0.0' },
      { pluginId: 'public.jenkins', pluginVersion: '1.0.0' },
      { pluginId: 'public.ical', pluginVersion: '1.0.0' }
    ],
    topology: [
      {
        instanceId: 'inst-portal', sourceInstanceId: 'acme-portal',
        pluginId: 'enterprise.acme.portal', pluginVersion: '1.0.0',
        label: '自研需求与待办平台', targetPlatformVersion: 'portal-1.0',
        authMode: 'browser-session', allowedHosts: ['portal.placeholder.invalid'],
        allowedOperations: ['portal.req.query', 'portal.todo.list'], scopeConfig: {}
      },
      {
        instanceId: 'inst-gitlab', sourceInstanceId: 'acme-gitlab',
        pluginId: 'public.gitlab', pluginVersion: '1.0.0',
        label: '内网 GitLab', targetPlatformVersion: 'gitlab-15.11',
        authMode: 'token', allowedHosts: ['gitlab.placeholder.invalid'],
        allowedOperations: ['gitlab.version.read', 'gitlab.branches.list', 'gitlab.merge_requests.list', 'gitlab.commits.list'],
        scopeConfig: { project: 'pay' }
      },
      {
        instanceId: 'inst-jk-sit', sourceInstanceId: 'acme-jenkins-sit',
        pluginId: 'public.jenkins', pluginVersion: '1.0.0',
        label: 'Jenkins SIT', environment: 'sit', targetPlatformVersion: 'jenkins-2.387',
        authMode: 'token', allowedHosts: ['jk-sit.placeholder.invalid'],
        allowedOperations: ['jenkins.info.read', 'jenkins.job.builds.list'], scopeConfig: { job: 'pay-sit' }
      },
      {
        instanceId: 'inst-jk-prod', sourceInstanceId: 'acme-jenkins-prod',
        pluginId: 'public.jenkins', pluginVersion: '1.0.0',
        label: 'Jenkins PROD', environment: 'prod', targetPlatformVersion: 'jenkins-2.440',
        authMode: 'token', allowedHosts: ['jk-prod.placeholder.invalid'],
        allowedOperations: ['jenkins.info.read', 'jenkins.job.builds.list'], scopeConfig: { job: 'pay-prod' }
      },
      {
        instanceId: 'inst-cal-pub', sourceInstanceId: 'acme-cal-public',
        pluginId: 'public.ical', pluginVersion: '1.0.0',
        label: '国家法定节假日', authMode: 'public', allowedHosts: ['cal.placeholder.invalid'],
        allowedOperations: ['calendar.feed.read'],
        scopeConfig: { calendarRole: 'public-statutory', from: '2026-12-01', through: '2027-01-31', businessTimeZone: 'Asia/Shanghai' }
      },
      {
        instanceId: 'inst-cal-corp', sourceInstanceId: 'acme-cal-enterprise',
        pluginId: 'public.ical', pluginVersion: '1.0.0',
        label: '企业封网日历', authMode: 'token', allowedHosts: ['cal.placeholder.invalid'],
        allowedOperations: ['calendar.feed.read'],
        scopeConfig: { calendarRole: 'enterprise-freeze', from: '2026-12-01', through: '2027-01-31', businessTimeZone: 'Asia/Shanghai' }
      }
    ],
    semantics: [{
      formatVersion: '0.1', semanticId: 'acme.req.status-30', version: '1', kind: 'state-term',
      applicability: { sourceInstanceId: 'acme-portal' }, definition: '待代码审核，未完成',
      canonicalTarget: 'work.requirement.state', groupKey: 'req-status', evidenceRefs: ['probe-1']
    }],
    correlationRules: [
      { ruleId: 'todo-req', version: '1', description: 'todo->req', fromKinds: ['work.task'], targetKind: 'work.requirement', relationType: 'belongs_to', matchMode: 'exact-display-id', sourceField: 'requirementRef', groupKey: 'corr', evidenceRefs: ['w1'] },
      { ruleId: 'br-req', version: '1', description: 'branch->req', fromKinds: ['code.branch'], targetKind: 'work.requirement', relationType: 'implements', matchMode: 'exact-display-id', sourceField: 'branch', pattern: '(REQ-\\d+)', groupKey: 'corr', evidenceRefs: ['w2'] },
      { ruleId: 'mr-todo', version: '1', description: 'mr->todo', fromKinds: ['code.merge-request'], targetKind: 'work.task', relationType: 'implements', matchMode: 'exact-display-id', sourceField: 'title', pattern: '(TODO-\\d+)', groupKey: 'corr', evidenceRefs: ['w3'] },
      { ruleId: 'cm-title', version: '1', description: 'commit->req title', fromKinds: ['code.commit'], targetKind: 'work.requirement', relationType: 'related_to', matchMode: 'title-match', sourceField: 'message', pattern: '\\[TITLE:([^\\]]+)\\]', groupKey: 'corr', evidenceRefs: ['w4'] },
      { ruleId: 'jk-sha', version: '1', description: 'jk->mr', fromKinds: ['delivery.build'], targetKind: 'code.merge-request', relationType: 'produces', matchMode: 'commit-sha', sourceField: 'commitSha', groupKey: 'corr', evidenceRefs: ['w5'] },
      { ruleId: 'jk-br', version: '1', description: 'jk->br', fromKinds: ['delivery.build'], targetKind: 'code.branch', relationType: 'produces', matchMode: 'branch-name', sourceField: 'branch', groupKey: 'corr', evidenceRefs: ['w6'] }
    ],
    identityRules: [],
    standards: [{
      standardId: 'acme.git.commit', version: '1.0.0', category: 'git-commit',
      title: 'Acme Git 提交规范', summary: '提交信息需带 TODO 编号',
      rules: ['format: <type>(TODO-<id>): <desc>']
    }],
    calendarPolicy: {
      policyId: 'acme.cal', version: '1', businessTimeZone: 'Asia/Shanghai',
      precedence: ['enterprise-freeze', 'enterprise-workday', 'public-statutory', 'weekend'],
      freezeBlocksRelease: true
    },
    authorities: [{ declarationId: 'auth-req', sourceInstanceId: 'acme-portal', entityKind: 'work.requirement', authoritativeFields: ['state.completion'], groupKey: 'req-status' }],
    consumptionHints: [],
    fixtures: [],
    evidenceRefs: ['sim-1']
  };
  await writeFile(draftManifestPath, JSON.stringify(draftManifest, null, 2));
  const packed = await runCliJson(['pack-substrate', '--manifest', draftManifestPath, '--out', join(workDir, 'offline-draft')]);

  const overridesPath = join(workDir, 'overrides.json');
  await writeFile(overridesPath, JSON.stringify({
    instances: {
      'acme-portal': { allowedHosts: [pPortal.host] },
      'acme-gitlab': { allowedHosts: [intranet.gitlab.host] },
      'acme-jenkins-sit': { allowedHosts: [pSit.host] },
      'acme-jenkins-prod': { allowedHosts: [pProd.host] },
      'acme-cal-public': { allowedHosts: [intranet.ical.host] },
      'acme-cal-enterprise': { allowedHosts: [pCal.host] }
    }
  }));
  const rebound = await runCliJson(['rebind-intranet', '--draft', join(workDir, 'offline-draft'), '--overrides', overridesPath, '--out', join(workDir, 'intranet-v1')]);
  assert.notEqual(rebound.digest, packed.digest);
  const v1ManifestPath = join(workDir, 'intranet-v1', 'manifest.json');
  const v1Digest = rebound.digest;

  const endpointsPath = join(workDir, 'endpoints.json');
  await writeFile(endpointsPath, JSON.stringify({
    instances: {
      'acme-portal': { baseUrl: pPortal.baseUrl, pluginId: 'enterprise.acme.portal' },
      'acme-gitlab': { baseUrl: intranet.gitlab.baseUrl, pluginId: 'public.gitlab', tokenHeader: 'private-token' },
      'acme-jenkins-sit': { baseUrl: pSit.baseUrl, pluginId: 'public.jenkins', tokenHeader: 'basic' },
      'acme-jenkins-prod': { baseUrl: pProd.baseUrl, pluginId: 'public.jenkins', tokenHeader: 'basic' },
      'acme-jenkins-uat': { baseUrl: intranet.jenkinsUat.baseUrl, pluginId: 'public.jenkins', tokenHeader: 'basic' },
      'acme-cal-public': { baseUrl: intranet.ical.baseUrl, pluginId: 'public.ical', path: '/public-holidays.ics' },
      'acme-cal-enterprise': { baseUrl: pCal.baseUrl, pluginId: 'public.ical', path: '/corp-freeze.ics', tokenHeader: 'bearer' }
    }
  }));

  // === SCENE 2: Real DSH Launch #1 -> versionDrift + audited ical.js DTEND + native chat ===
  const dsh1 = await startInstalledDsh(endpointsPath);
  let browser1;
  try {
    assert.equal((await dsh1.sendOp(`install "${v1ManifestPath}" ${v1Digest} maintainer-zhou`)).ok, true);
    assert.equal((await dsh1.sendOp('grant zhou')).ok, true);
    assert.equal((await dsh1.sendOp(`set-cookie zhou acme-portal "${localCookie.cookieHeader}" 2099-01-01T00:00:00Z`)).ok, true);
    assert.equal((await dsh1.sendOp(`set-token zhou acme-gitlab ${intranet.credentials.gitlabToken}`)).ok, true);
    assert.equal((await dsh1.sendOp(`set-token zhou acme-jenkins-sit ${intranet.credentials.jenkinsSitSecret}`)).ok, true);
    assert.equal((await dsh1.sendOp(`set-token zhou acme-jenkins-prod ${intranet.credentials.jenkinsProdSecret}`)).ok, true);
    assert.equal((await dsh1.sendOp(`set-token zhou acme-cal-enterprise ${intranet.credentials.enterpriseCalToken}`)).ok, true);

    const chk = await dsh1.sendOp('check zhou');
    assert.equal(chk.ok, true);
    const prodProbe = chk.data.results.find(r => r.sourceInstanceId === 'acme-jenkins-prod');
    assert.equal(prodProbe.serverVersion, '2.452.0');
    assert.equal(prodProbe.versionDrift, true, 'Must detect live Jenkins 2.452.0 drifted from declared jenkins-2.440');
    const glProbe = chk.data.results.find(r => r.sourceInstanceId === 'acme-gitlab');
    assert.equal(glProbe.versionDrift, false);

    const sync1 = await dsh1.sendOp('sync zhou');
    assert.equal(sync1.ok, true);
    const calEntRes = sync1.data.results.find(r => r.sourceInstanceId === 'acme-cal-enterprise');
    assert.equal(calEntRes?.ok, true, 'Enterprise multi-day freeze calendar must be synced');
    assert.equal(calEntRes.counts.calendars, 1);

    // Verify persisted audited ical.js output directly from SQLite/WAL:
    // DTSTART 12-29 .. DTEND 01-01 must expand into 3 freeze days (29, 30, 31)
    // and strictly filter out STATUS:CANCELLED (28) & CLASS:PRIVATE (27)!
    const dbInspect = new DatabaseSync(join(stateDir, 'enterprise-adapter.sqlite'), { readOnly: true });
    try {
      const calRow = dbInspect.prepare(
        `SELECT payload_json FROM synced_entities WHERE subject = ? AND source_instance_id = ? AND entity_kind = 'calendar.window'`
      ).get('zhou', 'acme-cal-enterprise');
      assert.ok(calRow, 'Persisted enterprise calendar row must exist in SQLite');
      const calPayload = JSON.parse(calRow.payload_json);
      assert.deepEqual(calPayload.days.map(d => d.date), ['2026-12-29', '2026-12-30', '2026-12-31']);
      assert.equal(calPayload.days.every(d => d.kind === 'freeze'), true);
    } finally {
      dbInspect.close();
    }

    const ui1 = await openHeadlessDshPage(dsh1.url, dsh1.origin);
    browser1 = ui1.browser;
    await ui1.sendChat('待办');
    await expect(ui1.page.getByText('TODO-802').first()).toBeVisible();
    await expect(ui1.page.getByText('acme-jenkins-prod:pay-prod#42').first()).toBeVisible();
    console.log(`[Scene 2 PASS ${elapsed()}] Real DSH Launch #1: versionDrift detected (2.440->2.452.0), ical.js DTEND expanded 3 freeze days & filtered CANCELLED/PRIVATE, native chat verified`);

    // === SCENE 3: Live Fault Injection (Auth-B 302 redirect + Jenkins SIT 500 outage) & Recovery ===
    portalForce302 = true;
    jenkinsSitForce500 = true;
    const faultSync = await dsh1.sendOp('sync zhou');
    assert.equal(faultSync.ok, true);
    const portalErr = faultSync.data.results.find(r => r.sourceInstanceId === 'acme-portal');
    const sitErr = faultSync.data.results.find(r => r.sourceInstanceId === 'acme-jenkins-sit');
    const prodOk = faultSync.data.results.find(r => r.sourceInstanceId === 'acme-jenkins-prod');
    const glOk = faultSync.data.results.find(r => r.sourceInstanceId === 'acme-gitlab');
    assert.equal(portalErr.ok, false);
    assert.equal(portalErr.error.code, 'unauthenticated', 'Auth-B SSO 302 redirect must classify as unauthenticated');
    assert.equal(sitErr.ok, false);
    assert.equal(sitErr.error.code, 'transient', 'Jenkins SIT 500 must classify as transient');
    assert.equal(prodOk.ok, true, 'Jenkins PROD must keep succeeding during SIT outage');
    assert.equal(glOk.ok, true, 'GitLab must keep succeeding during portal SSO expiry & SIT outage');

    // Recover both faults and re-sync!
    portalForce302 = false;
    jenkinsSitForce500 = false;
    const recSync = await dsh1.sendOp('sync zhou');
    assert.equal(recSync.data.results.every(r => r.ok), true, 'All sources must recover cleanly');
    console.log(`[Scene 3 PASS ${elapsed()}] Fault isolation & recovery: portal 302->unauthenticated, SIT 500->transient, PROD & GitLab unaffected, full recovery verified`);

    // === SCENE 4: All 4 Evolution Updates + Known-Bad Safe Rollback ===
    const v1Base = JSON.parse(await readFile(v1ManifestPath, 'utf8'));

    // 4a) standard-refresh (update Git commit standard -> requiresKnowledgeGuard: false)
    const v11 = {
      ...v1Base,
      packageVersion: '1.1.0',
      standards: [{ ...v1Base.standards[0], version: '1.1.0', rules: [...v1Base.standards[0].rules, 'hotfix must include ticket ID'] }]
    };
    const v11Path = join(workDir, 'v11.json');
    await writeFile(v11Path, JSON.stringify(v11, null, 2));
    const planStd = await dsh1.sendOp(`plan-update "${v11Path}"`);
    assert.equal(planStd.ok, true);
    assert.equal(planStd.data.updateType, 'standard-refresh');
    assert.equal(planStd.data.requiresKnowledgeGuard, false);
    const p11 = await runCliJson(['pack-substrate', '--manifest', v11Path, '--out', join(workDir, 'pkg-v11')]);
    assert.equal((await dsh1.sendOp(`install "${join(workDir, 'pkg-v11', 'manifest.json')}" ${p11.digest} maintainer-zhou`)).ok, true);

    // 4b) topology-change (add 3rd Jenkins UAT preserving existing checkpoints!)
    const v12 = {
      ...v11,
      packageVersion: '1.2.0',
      topology: [
        ...v11.topology,
        {
          instanceId: 'inst-jk-uat', sourceInstanceId: 'acme-jenkins-uat',
          pluginId: 'public.jenkins', pluginVersion: '1.0.0',
          label: 'Jenkins UAT', environment: 'uat', targetPlatformVersion: 'jenkins-2.426',
          authMode: 'token', allowedHosts: [intranet.jenkinsUat.host],
          allowedOperations: ['jenkins.info.read', 'jenkins.job.builds.list'], scopeConfig: { job: 'pay-uat' }
        }
      ]
    };
    const v12Path = join(workDir, 'v12.json');
    await writeFile(v12Path, JSON.stringify(v12, null, 2));
    const planTopo = await dsh1.sendOp(`plan-update "${v12Path}"`);
    assert.equal(planTopo.data.updateType, 'topology-change');
    assert.equal(planTopo.data.preserveExistingCursorsAndCredentials, true);
    const p12 = await runCliJson(['pack-substrate', '--manifest', v12Path, '--out', join(workDir, 'pkg-v12')]);
    assert.equal((await dsh1.sendOp(`install "${join(workDir, 'pkg-v12', 'manifest.json')}" ${p12.digest} maintainer-zhou`)).ok, true);
    assert.equal((await dsh1.sendOp(`set-token zhou acme-jenkins-uat ${intranet.credentials.jenkinsUatSecret}`)).ok, true);
    const uatSync = await dsh1.sendOp('sync zhou');
    assert.equal(uatSync.data.results.some(r => r.sourceInstanceId === 'acme-jenkins-uat' && r.ok), true);

    // 4c) mapping-correction -> requiresKnowledgeGuard: true; then mark known-bad & verify rollback guard!
    const v13Bad = {
      ...v12,
      packageVersion: '1.3.0',
      semantics: [{ ...v12.semantics[0], version: '2', definition: '疑似错误映射版本' }]
    };
    const v13Path = join(workDir, 'v13-bad.json');
    await writeFile(v13Path, JSON.stringify(v13Bad, null, 2));
    const planMap = await dsh1.sendOp(`plan-update "${v13Path}"`);
    assert.equal(planMap.data.updateType, 'mapping-correction');
    assert.equal(planMap.data.requiresKnowledgeGuard, true);
    const p13 = await runCliJson(['pack-substrate', '--manifest', v13Path, '--out', join(workDir, 'pkg-v13')]);
    assert.equal((await dsh1.sendOp(`install "${join(workDir, 'pkg-v13', 'manifest.json')}" ${p13.digest} maintainer-zhou`)).ok, true);
    assert.equal((await dsh1.sendOp(`mark-known-bad ${p13.digest} regression-in-status-30`)).ok, true);

    const rbBad = await dsh1.sendOp(`validate-rollback ${p13.digest}`);
    assert.equal(rbBad.data.allowed, false);
    assert.equal(rbBad.data.reason, 'known-bad-digest');
    const rbGood = await dsh1.sendOp(`validate-rollback ${p12.digest}`);
    assert.equal(rbGood.data.allowed, true);
    console.log(`[Scene 4 PASS ${elapsed()}] 4-type evolution & rollback: standard-refresh -> 3rd Jenkins UAT -> mapping-correction -> known-bad rollback blocked, clean v1.2.0 rollback allowed`);

    // === SCENE 5: Two-Member Isolation (zhou vs lin) + Revoke zhou + Real DSH Cold Restart ===
    assert.equal((await dsh1.sendOp('grant lin')).ok, true);
    assert.equal((await dsh1.sendOp(`set-token lin acme-gitlab ${intranet.credentials.gitlabToken}`)).ok, true);
    const linSync = await dsh1.sendOp('sync lin');
    assert.equal(linSync.ok, true);
    assert.equal(linSync.data.results.find(r => r.sourceInstanceId === 'acme-gitlab').ok, true);

    // Revoke zhou — lin must stay completely unaffected!
    assert.equal((await dsh1.sendOp('revoke zhou')).ok, true);
    const zhouAfterRevoke = await dsh1.sendOp('graph zhou');
    assert.equal(zhouAfterRevoke.ok, false);
    assert.equal(zhouAfterRevoke.error.code, 'revoked');
    const linAfterZhouRevoke = await dsh1.sendOp('graph lin');
    assert.equal(linAfterZhouRevoke.ok, true);
    assert.ok(linAfterZhouRevoke.data.graph.codeActivities.length > 0);
  } finally {
    await browser1?.close();
    await dsh1.stop();
  }

  // Real Cold Restart (Launch #2) on identical SQLite/WAL state!
  const dsh2 = await startInstalledDsh(endpointsPath);
  try {
    // 1) Revoked zhou stays revoked and never resurrects old data even if re-granted!
    const zhouCold = await dsh2.sendOp('graph zhou');
    assert.equal(zhouCold.ok, false);
    assert.equal(zhouCold.error.code, 'revoked');
    assert.equal((await dsh2.sendOp('grant zhou')).ok, true);
    const zhouRegranted = await dsh2.sendOp('graph zhou');
    assert.equal(zhouRegranted.ok, true);
    assert.equal(zhouRegranted.data.graph.requirements.length, 0, 'Revoked zhou data must NEVER resurrect after restart + re-grant');
    assert.equal(zhouRegranted.data.graph.tasks.length, 0);

    // 2) Lin's persisted GitLab data & checkpoints survived cold restart intact!
    const linCold = await dsh2.sendOp('graph lin');
    assert.equal(linCold.ok, true);
    assert.ok(linCold.data.graph.codeActivities.length > 0, 'Lin persisted data must survive cold restart');

    // 3) Known-bad blacklist persisted across restart!
    const v13Digest = (await readFile(join(workDir, 'pkg-v13', 'digest.sha256'), 'utf8')).trim();
    const rbBadAfterRestart = await dsh2.sendOp(`validate-rollback ${v13Digest}`);
    assert.equal(rbBadAfterRestart.data.allowed, false);
    assert.equal(rbBadAfterRestart.data.reason, 'known-bad-digest');
    console.log(`[Scene 5 PASS ${elapsed()}] Two-member isolation + DSH cold restart: zhou revoked & zero resurrection on re-grant, lin data intact, known-bad blacklist survived SQLite/WAL restart`);
  } finally {
    await dsh2.stop();
  }

  console.log(`ALL 5 HARSH ENTERPRISE SIMULATION SCENES PASSED (${elapsed()})`);
} finally {
  await Promise.all([
    closeServer(proxyPortal),
    closeServer(proxyJenkinsSit),
    closeServer(proxyJenkinsProd),
    closeServer(multiDayCalServer),
    intranet.close()
  ]);
  await rm(workDir, { recursive: true, force: true });
}
