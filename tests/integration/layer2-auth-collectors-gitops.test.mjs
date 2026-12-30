import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { openWorkNerveKernelV2 } from '../../packages/worknerve/src/index.ts';
import { createUnifiedAuthEngine } from '../../packages/dsh-plugin/src/backend/v2/unified-auth-engine.ts';
import {
  checkOssReachability,
  collectL0LocalFacts,
  probeLocalCliTools,
  syncThinGitLab,
  syncThinJenkins
} from '../../packages/dsh-plugin/src/backend/v2/tier-collectors.ts';
import {
  collectPortalFacts,
  dryRunPortalMapping
} from '../../packages/dsh-plugin/src/backend/v2/portal-collector.ts';
import {
  computeJitteredIntervalMs,
  createAntiHerdSyncCoordinator
} from '../../packages/dsh-plugin/src/backend/v2/anti-herd-sync.ts';
import {
  createEnterpriseGitOpsManager,
  ENTERPRISE_CONFIG_SCHEMA_VERSION,
  exportPersonalProfile,
  importPersonalProfile,
  validateEnterpriseConfig
} from '../../packages/dsh-plugin/src/backend/v2/enterprise-config-gitops.ts';
import { createWorkNerveV2RequestHandler } from '../../packages/dsh-plugin/src/backend/v2/v2-http-router.ts';
import { createWorkNerveV2Layer2Handler } from '../../packages/dsh-plugin/src/backend/v2/v2-layer2-routes.ts';
import { startSimulatedIntranet } from '../fixtures/simulated-intranet.mjs';

function makeTempDir(prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

test('Layer 2 Unified Auth Engine: 1-try portal login for username-password & form, strict 422 fail-closed, zero secret diagnostics', async (t) => {
  const intranet = await startSimulatedIntranet();
  t.after(() => intranet.close());

  const creds = new Map();
  const cookies = new Map();
  const diags = [];

  const authEngine = createUnifiedAuthEngine({
    storeCredential: (rec) => { creds.set(rec.originHost, rec); },
    storeCookie: (rec) => { cookies.set(rec.host, rec); },
    getCookie: (hostKey) => cookies.get(hostKey),
    recordDiagnostic: (ev) => { diags.push(ev); },
    // Real HTTP form login against Acme simulated portal /login (no mock!)
    executeHeadlessLogin: async (req) => {
      const loginUrl = req.portalUrl.endsWith('/login') ? req.portalUrl : `${req.portalUrl.replace(/\/+$/, '')}/login`;
      const res = await fetch(loginUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          username: req.fields?.username ?? '',
          password: req.fields?.password ?? ''
        })
      });
      if (!res.ok) {
        return { ok: false, requiresVisibleBrowser: true, reason: `HTTP ${res.status} login rejected`, finalUrl: loginUrl };
      }
      const setCookie = res.headers.get('set-cookie') ?? '';
      const pair = setCookie.split(';')[0]?.trim() ?? '';
      if (!pair.includes('=')) {
        return { ok: false, requiresVisibleBrowser: true, reason: 'No session cookie returned', finalUrl: loginUrl };
      }
      return {
        ok: true,
        cookieHeader: pair,
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        finalUrl: `${intranet.portal.baseUrl}/portal`
      };
    }
  });

  // 1) Wrong password -> STRICT fail-closed HTTP 422 (NEVER fake 200 ok!)
  const badRes = await authEngine.submitLogin({
    originHost: intranet.portal.baseUrl,
    platformHint: 'portal',
    authMode: 'username-password',
    fields: { username: 'zhou', password: 'wrong-password' }
  });
  assert.equal(badRes.ok, false);
  assert.equal(badRes.status, 422);
  assert.equal(badRes.requiresVisibleBrowser, true);
  assert.equal(cookies.size, 0);

  // 2) `username-password` + `platformHint: 'portal'` (NO browserLoginUrl!) -> 1-try portal login succeeds!
  const ok1 = await authEngine.submitLogin({
    originHost: intranet.portal.baseUrl,
    platformHint: 'portal',
    authMode: 'username-password',
    fields: { username: 'zhou', password: intranet.credentials.portalPassword }
  });
  assert.equal(ok1.ok, true);
  assert.equal(ok1.status, 200);
  assert.equal(ok1.channel, 'portal-interactive');
  assert.equal(ok1.storedHosts.length > 0, true);
  const portalHost = new URL(intranet.portal.baseUrl).host;
  assert.equal(await authEngine.hasValidCookie(portalHost), true);

  // 3) `form` + `platformHint: 'portal'` -> ALSO succeeds on try #1 (never downgraded to token!)
  cookies.clear();
  const ok2 = await authEngine.submitLogin({
    originHost: intranet.portal.baseUrl,
    portalUrl: `${intranet.portal.baseUrl}/login`,
    platformHint: 'portal',
    authMode: 'form',
    fields: { username: 'zhou', password: intranet.credentials.portalPassword }
  });
  assert.equal(ok2.ok, true);
  assert.equal(ok2.channel, 'portal-interactive');
  assert.equal(await authEngine.hasValidCookie(portalHost), true);

  // 4) Zero secrets leaked into diagnostic events
  const diagDump = JSON.stringify(diags);
  assert.equal(diagDump.includes(intranet.credentials.portalPassword), false);
  assert.equal(diagDump.includes('wrong-password'), false);
});

test('Layer 2 L0 zero-config local Git + T1 CLI probe + T2 OSS zero-field reachability & sync + T3 Day-90 Schema-Drift breaker', async (t) => {
  const intranet = await startSimulatedIntranet();
  const tmp = makeTempDir('worknerve-l2-');
  const kernel = openWorkNerveKernelV2({ dbPath: join(tmp.dir, 'kernel.sqlite') });
  t.after(async () => {
    kernel.close();
    await intranet.close();
    tmp.cleanup();
  });

  // Create a real local Git repo for L0 zero-config cold start
  const repoDir = join(tmp.dir, 'pay-core');
  mkdirSync(repoDir, { recursive: true });
  const git = (args) => execFileSync('git', args, { cwd: repoDir, encoding: 'utf8', windowsHide: true });
  git(['init', '-b', 'feat/REQ-501-reconcile']);
  git(['config', 'user.name', 'Zhou Ming']);
  git(['config', 'user.email', 'zhou.ming@acme.corp']);
  git(['remote', 'add', 'origin', 'https://git.acme.internal/finance/pay/pay-core.git']);
  writeFileSync(join(repoDir, 'README.md'), '# pay-core\n');
  git(['add', 'README.md']);
  git(['commit', '-m', 'feat(REQ-501): initial reconcile logic']);

  // L0 zero-config scan ingests directly into Kernel V2 with ZERO enterprise config!
  const l0 = await collectL0LocalFacts({ repoPaths: [repoDir] });
  assert.equal(l0.repos.length, 1);
  assert.equal(l0.repos[0].branch, 'feat/REQ-501-reconcile');
  assert.ok(l0.facts.length > 0);
  const l0Append = kernel.appendFacts(l0.facts);
  assert.equal(l0Append.rejected.length, 0);
  const l0Snap = kernel.getSnapshot();
  assert.ok(l0Snap.entities.length >= 1);
  assert.ok(l0Snap.calendarDays.length > 0);
  assert.ok(l0Snap.entities.every(e => e.originalPlanDate === null), 'L0 local items must not fabricate planned dates');

  // T1 non-interactive CLI probe detects git cleanly with zero prompts
  const cliReport = await probeLocalCliTools();
  assert.equal(cliReport.git.available, true);

  // T2 OSS 1-second zero-credential reachability (ZERO field dicts!)
  const glReach = await checkOssReachability(intranet.gitlab.baseUrl, 'gitlab');
  assert.equal(glReach.reachable, true);
  assert.equal(glReach.httpStatus, 401);
  assert.equal(glReach.authRequired, true);
  assert.equal(glReach.platformHint, 'gitlab');

  const jkReach = await checkOssReachability(intranet.jenkinsSit.baseUrl, 'jenkins');
  assert.equal(jkReach.reachable, true);
  assert.equal(jkReach.httpStatus, 401);
  assert.equal(jkReach.authRequired, true);
  assert.equal(jkReach.platformHint, 'jenkins');

  // T2 thin sync into Kernel V2
  const glSync = await syncThinGitLab({
    sourceId: 'src-gitlab',
    spaceId: 'space-root',
    baseUrl: intranet.gitlab.baseUrl,
    projectPath: 'finance/pay/pay-core',
    token: intranet.credentials.gitlabToken
  });
  assert.equal(glSync.ok, true);
  assert.ok(glSync.facts.length > 0);

  const jkSync = await syncThinJenkins({
    sourceId: 'src-jenkins-sit',
    spaceId: 'space-root',
    baseUrl: intranet.jenkinsSit.baseUrl,
    jobPath: 'pay-sit',
    deployFacet: 'ci.deploy.sit',
    authHeader: 'Basic ' + Buffer.from(intranet.credentials.jenkinsSitSecret).toString('base64')
  });
  assert.equal(jkSync.ok, true);
  assert.ok(jkSync.facts.length > 0);

  // T3 Portal Collector + Day-90 Schema-Drift Circuit Breaker
  const portalCfg = {
    sourceId: 'src-acme-portal',
    baseUrl: intranet.portal.baseUrl,
    spaceId: 'space-root',
    endpoint: { method: 'POST', path: '/api/req/query', body: { page: 1, pageSize: 20 } },
    itemsPath: 'items',
    successCodeField: 'code',
    successCodeValue: 0,
    fieldMap: { id: 'reqNo', title: 'title', status: 'statusCode', plannedDate: 'plannedDate', owner: 'owner' },
    statusMap: { '20': 'developing', '30': 'testing', '90': 'released' }
  };

  // Dry-run detects unmapped status code `45` (NEVER silently maps to developing!)
  const dry = dryRunPortalMapping(portalCfg, {
    code: 0,
    items: [
      { reqNo: 'REQ-501', title: '正常需求', statusCode: 20, plannedDate: '2026-12-30', owner: 'zhou' },
      { reqNo: 'REQ-599', title: '新状态需求', statusCode: 45, plannedDate: null, owner: 'lin' }
    ]
  });
  assert.equal(dry.ok, false);
  assert.equal(dry.driftKind, 'unmapped-status');
  assert.deepEqual(dry.unmappedStatuses, ['45']);
  assert.equal(dry.sampleEntities[1].mappedStatus, 'unmapped:45');

  // Day-90 simulated portal gateway returns HTTP 200 `{ code: 404, message: 'moved to v2' }`
  const driftRes = await collectPortalFacts(portalCfg, {
    priorBaselineCount: 6,
    fetchImpl: async () => new Response(JSON.stringify({ code: 404, message: 'endpoint moved' }), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    })
  });
  assert.equal(driftRes.ok, false);
  assert.equal(driftRes.preservePriorCache, true);
  assert.equal(driftRes.watermark.health, 'schema-drift');
  assert.ok(driftRes.driftReport && driftRes.driftReport.includes('schema-drift'));

  // Cardinality drop (>50%: baseline 10 -> 2) ALSO trips breaker & preserves prior cache!
  const dropRes = await collectPortalFacts(portalCfg, {
    priorBaselineCount: 10,
    fetchImpl: async () => new Response(JSON.stringify({
      code: 0,
      items: [
        { reqNo: 'REQ-1', title: 'A', statusCode: 20 },
        { reqNo: 'REQ-2', title: 'B', statusCode: 30 }
      ]
    }), { status: 200, headers: { 'content-type': 'application/json' } })
  });
  assert.equal(dropRes.ok, false);
  assert.equal(dropRes.preservePriorCache, true);
  assert.equal(dropRes.watermark.health, 'schema-drift');
});

test('Layer 2 Anti-Herd Sync, Single-Slot GitOps (Decision A3) & Live /__worknerve/v2/* Routes', async (t) => {
  const tmp = makeTempDir('worknerve-l2-gitops-');
  const kernel = openWorkNerveKernelV2({ dbPath: join(tmp.dir, 'kernel.sqlite') });

  // Anti-herd jitter bounds (±25%) & per-host cap + quiesce
  for (const r of [0, 0.5, 1]) {
    const ms = computeJitteredIntervalMs(120_000, { randomFn: () => r });
    assert.ok(ms >= 90_000 && ms <= 150_000);
  }
  const syncCoord = createAntiHerdSyncCoordinator({ maxConcurrentPerHost: 2 });

  // Secret rejection in enterprise config validation
  const badCfg = validateEnterpriseConfig({
    schemaVersion: ENTERPRISE_CONFIG_SCHEMA_VERSION,
    packageId: 'enterprise.acme',
    version: '1.0.0',
    name: 'Acme',
    sources: [{ id: 's1', kind: 'gitlab', baseUrl: 'http://git.acme.local', token: 'glpat-leak-secret' }]
  });
  assert.equal(badCfg.ok, false);

  // Local enterprise config file v1 -> subscribe -> update to v2 -> rollback to v1
  const cfgPath = join(tmp.dir, 'worknerve.enterprise.json');
  const cfgV1 = {
    schemaVersion: ENTERPRISE_CONFIG_SCHEMA_VERSION,
    packageId: 'enterprise.acme',
    version: '1.0.0',
    name: 'Acme Config v1',
    sources: [{ id: 'gitlab-main', kind: 'gitlab', baseUrl: 'http://127.0.0.1:62455' }],
    correlationRules: [],
    portalMappings: [],
    calendars: []
  };
  writeFileSync(cfgPath, JSON.stringify(cfgV1, null, 2));

  const changes = [];
  const gitops = createEnterpriseGitOpsManager({
    stateDir: join(tmp.dir, 'state'),
    syncCoordinator: syncCoord,
    onConfigChanged: (ev) => { changes.push(ev); }
  });

  // Wire combined Layer 1 + Layer 2 routes on one HTTP server
  const l1Handler = createWorkNerveV2RequestHandler({ kernel, admit: () => ({ ok: true }) });
  const l2Handler = createWorkNerveV2Layer2Handler({
    admit: () => ({ ok: true }),
    submitLogin: async (input) => ({ ok: true, status: 200, channel: 'static-api', stored: true, originHost: input.originHost }),
    checkOssReachability,
    probeLocalCliTools,
    dryRunPortalMapping,
    gitops,
    getProfileExportInput: () => ({
      identityBindings: [],
      personalCalendars: [],
      repoRemoteUrls: ['https://git.acme.local/finance/pay-core.git'],
      preferences: { theme: 'dark' }
    })
  });

  const server = createServer((req, res) => {
    void (async () => {
      if (await l2Handler(req, res)) return;
      if (await l1Handler(req, res)) return;
      res.writeHead(404);
      res.end();
    })();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => {
    server.closeAllConnections?.();
    server.close();
    kernel.close();
    tmp.cleanup();
  });

  const base = `http://127.0.0.1:${server.address().port}/__worknerve/v2`;

  // Subscribe v1 via HTTP route
  const subRes = await fetch(`${base}/gitops/subscribe`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sourceKind: 'local-file', urlOrPath: cfgPath })
  });
  assert.equal(subRes.status, 200);
  const subJson = await subRes.json();
  assert.equal(subJson.ok, true);
  assert.equal(subJson.subscription.installedVersion, '1.0.0');

  // Update file to v2 -> check-update -> apply update -> rollback to v1
  writeFileSync(cfgPath, JSON.stringify({ ...cfgV1, version: '1.1.0', name: 'Acme Config v2' }, null, 2));
  const checkRes = await fetch(`${base}/gitops/check-update`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  const checkJson = await checkRes.json();
  assert.equal(checkJson.hasUpdate, true);

  const updRes = await fetch(`${base}/gitops/update`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  const updJson = await updRes.json();
  assert.equal(updJson.ok, true);
  assert.equal(updJson.subscription.installedVersion, '1.1.0');

  const rbRes = await fetch(`${base}/gitops/rollback`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  const rbJson = await rbRes.json();
  assert.equal(rbJson.ok, true);
  assert.equal(rbJson.subscription.installedVersion, '1.0.0');
  assert.ok(changes.length >= 3);

  // Non-secret personal profile export & import keyed by remote URL
  const expRes = await fetch(`${base}/profile/export`);
  const expJson = await expRes.json();
  assert.equal(expJson.ok, true);
  assert.deepEqual(expJson.profile.repoRemoteUrls, ['https://git.acme.local/finance/pay-core.git']);

  const impRes = await fetch(`${base}/profile/import`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ profile: expJson.profile })
  });
  const impJson = await impRes.json();
  assert.equal(impJson.ok, true);
});
