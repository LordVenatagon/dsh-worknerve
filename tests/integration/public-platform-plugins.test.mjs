import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import {
  ADAPTER_SDK_VERSION
} from '../../packages/contracts/src/adapter-sdk.ts';
import { createAdapterFoundation } from '../../packages/worknerve/src/composition/adapter-foundation.ts';
import { createScopedHttpTransport } from '../../packages/worknerve/src/composition/http-transport.ts';
import {
  createGitHubPlugin,
  createGitLabPlugin,
  createICalendarPlugin,
  createJenkinsPlugin
} from '../../packages/worknerve/src/domains/adapter/plugins/index.ts';
import { computeManifestDigest } from '../../packages/worknerve/src/domains/integration/asset-registry.ts';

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

test('real loopback HTTP: GitLab v15.11 + dual-version Jenkins (2.387 & 2.440) + iCalendar (public/enterprise/malformed) + multi-hop stitching', async t => {
  let forbidGitLabVersion = false;
  let rateLimitNext = false;

  // 1) Loopback GitLab v15.11 server with pagination and PRIVATE-TOKEN auth.
  const gitlabServer = createServer((req, res) => {
    if (req.headers['private-token'] !== 'glpat-local-secret') {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ message: '401 Unauthorized' }));
      return;
    }
    if (rateLimitNext) {
      rateLimitNext = false;
      res.writeHead(429, { 'retry-after': '5' });
      res.end();
      return;
    }
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/api/v4/version') {
      if (forbidGitLabVersion) {
        res.writeHead(403, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ message: 'Forbidden' }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ version: '15.11.4-ee' }));
      return;
    }
    if (url.pathname === '/api/v4/projects/pay/repository/branches') {
      const page = url.searchParams.get('page') ?? '1';
      res.writeHead(200, {
        'content-type': 'application/json',
        ...(page === '1' ? { 'x-next-page': '2' } : {})
      });
      const items = page === '1'
        ? [{ name: 'feat/REQ-301-ledger', commit: { id: 'sha-br-301' } }]
        : [{ name: 'main', commit: { id: 'sha-main-1' } }];
      res.end(JSON.stringify(items));
      return;
    }
    if (url.pathname === '/api/v4/projects/pay/merge_requests') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify([{
        iid: 88,
        title: 'feat(TODO-301): 账务对账修复',
        source_branch: 'feat/REQ-301-ledger',
        target_branch: 'main',
        merge_commit_sha: 'sha-prod-merge-88',
        merged_at: '2026-12-24T09:00:00Z',
        author: { username: 'zhou' }
      }]));
      return;
    }
    if (url.pathname === '/api/v4/projects/pay/repository/commits') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify([{
        id: 'sha-commit-301',
        message: 'fix(TODO-301): 修复精度',
        author_email: 'zhou@acme.example'
      }]));
      return;
    }
    res.writeHead(404).end();
  });

  // 2) Loopback Jenkins-SIT (legacy 2.387: lacks Git BuildData SHA, degrades to branch param & strips secret param!)
  const jenkinsSitServer = createServer((req, res) => {
    const expectedAuth = 'Basic ' + Buffer.from('zhou:sit-token').toString('base64');
    if (req.headers.authorization !== expectedAuth) {
      res.writeHead(401).end();
      return;
    }
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/api/json') {
      res.writeHead(200, { 'content-type': 'application/json', 'x-jenkins': '2.387.3' });
      res.end(JSON.stringify({ mode: 'NORMAL', jobs: [{ name: 'pay-sit' }] }));
      return;
    }
    if (url.pathname === '/job/pay-sit/api/json') {
      res.writeHead(200, { 'content-type': 'application/json', 'x-jenkins': '2.387.3' });
      res.end(JSON.stringify({
        name: 'pay-sit',
        builds: [{
          number: 42,
          building: false,
          result: 'FAILURE',
          timestamp: Date.parse('2026-12-24T09:10:00Z'),
          actions: [{
            _class: 'hudson.model.ParametersAction',
            parameters: [
              { name: 'GIT_BRANCH', value: 'origin/feat/REQ-301-ledger' },
              { name: 'DB_PASSWORD', value: 'super-secret-must-be-stripped' },
              { name: 'ENV_TAG', value: 'sit-blue' }
            ]
          }]
        }]
      }));
      return;
    }
    res.writeHead(404).end();
  });

  // 3) Loopback Jenkins-PROD (newer 2.440: full Git BuildData SHA1 + branch, SAME build number #42!)
  const jenkinsProdServer = createServer((req, res) => {
    const expectedAuth = 'Basic ' + Buffer.from('zhou:prod-token').toString('base64');
    if (req.headers.authorization !== expectedAuth) {
      res.writeHead(401).end();
      return;
    }
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/api/json') {
      res.writeHead(200, { 'content-type': 'application/json', 'x-jenkins': '2.440.1' });
      res.end(JSON.stringify({ mode: 'NORMAL', jobs: [{ name: 'pay-prod' }] }));
      return;
    }
    if (url.pathname === '/job/pay-prod/api/json') {
      res.writeHead(200, { 'content-type': 'application/json', 'x-jenkins': '2.440.1' });
      res.end(JSON.stringify({
        name: 'pay-prod',
        builds: [{
          number: 42,
          building: false,
          result: 'SUCCESS',
          timestamp: Date.parse('2026-12-24T09:30:00Z'),
          actions: [{
            _class: 'hudson.plugins.git.util.BuildData',
            lastBuiltRevision: {
              SHA1: 'sha-prod-merge-88',
              branch: [{ name: 'refs/remotes/origin/feat/REQ-301-ledger' }]
            }
          }]
        }]
      }));
      return;
    }
    res.writeHead(404).end();
  });

  // 4) Loopback iCalendar server (public holidays, enterprise freeze, truncated feed, redirect trap)
  let serveTruncatedIcs = false;
  const icalServer = createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/redirect-trap.ics') {
      res.writeHead(302, { location: 'http://evil.example/steal.ics' });
      res.end();
      return;
    }
    if (url.pathname === '/public-cn.ics') {
      if (serveTruncatedIcs) {
        res.writeHead(200, { 'content-type': 'text/calendar' });
        res.end('BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20270101\r\nSUMMARY:元旦\r\n');
        return;
      }
      res.writeHead(200, { 'content-type': 'text/calendar' });
      res.end([
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'BEGIN:VEVENT',
        'DTSTART;VALUE=DATE:20270101',
        'SUMMARY:元旦休假',
        'CATEGORIES:HOLIDAY',
        'END:VEVENT',
        'END:VCALENDAR'
      ].join('\r\n'));
      return;
    }
    if (url.pathname === '/corp-freeze.ics') {
      if (req.headers.authorization !== 'Bearer corp-cal-token') {
        res.writeHead(401).end();
        return;
      }
      res.writeHead(200, { 'content-type': 'text/calendar' });
      res.end([
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'BEGIN:VEVENT',
        'DTSTART;VALUE=DATE:20261231',
        'SUMMARY:年底封网禁发期',
        'CATEGORIES:FREEZE',
        'END:VEVENT',
        'BEGIN:VEVENT',
        'DTSTART;VALUE=DATE:20270104',
        'SUMMARY:元旦调休上班',
        'CATEGORIES:WORKDAY',
        'END:VEVENT',
        'END:VCALENDAR'
      ].join('\r\n'));
      return;
    }
    res.writeHead(404).end();
  });

  const gl = await listen(gitlabServer);
  const jSit = await listen(jenkinsSitServer);
  const jProd = await listen(jenkinsProdServer);
  const cal = await listen(icalServer);
  t.after(async () => {
    await Promise.all([
      closeServer(gitlabServer),
      closeServer(jenkinsSitServer),
      closeServer(jenkinsProdServer),
      closeServer(icalServer)
    ]);
  });

  const transport = createScopedHttpTransport({
    endpoints: {
      'acme-gitlab::gitlab.version.read': {
        method: 'GET', baseUrl: gl.baseUrl, tokenHeader: 'private-token',
        buildRequest: () => ({ path: '/api/v4/version' })
      },
      'acme-gitlab::gitlab.branches.list': {
        method: 'GET', baseUrl: gl.baseUrl, tokenHeader: 'private-token',
        buildRequest: p => ({ path: `/api/v4/projects/${encodeURIComponent(String(p.project))}/repository/branches?page=${encodeURIComponent(String(p.page ?? '1'))}` })
      },
      'acme-gitlab::gitlab.merge_requests.list': {
        method: 'GET', baseUrl: gl.baseUrl, tokenHeader: 'private-token',
        buildRequest: p => ({ path: `/api/v4/projects/${encodeURIComponent(String(p.project))}/merge_requests` })
      },
      'acme-gitlab::gitlab.commits.list': {
        method: 'GET', baseUrl: gl.baseUrl, tokenHeader: 'private-token',
        buildRequest: p => ({ path: `/api/v4/projects/${encodeURIComponent(String(p.project))}/repository/commits` })
      },
      'acme-jenkins-sit::jenkins.info.read': {
        method: 'GET', baseUrl: jSit.baseUrl, tokenHeader: 'basic',
        buildRequest: () => ({ path: '/api/json?tree=mode,jobs[name]' })
      },
      'acme-jenkins-sit::jenkins.job.builds.list': {
        method: 'GET', baseUrl: jSit.baseUrl, tokenHeader: 'basic',
        buildRequest: p => ({ path: `/job/${encodeURIComponent(String(p.job))}/api/json?tree=name,builds[number,result,building,timestamp,actions[_class,lastBuiltRevision[SHA1,branch[name]],parameters[name,value]]]` })
      },
      'acme-jenkins-prod::jenkins.info.read': {
        method: 'GET', baseUrl: jProd.baseUrl, tokenHeader: 'basic',
        buildRequest: () => ({ path: '/api/json?tree=mode,jobs[name]' })
      },
      'acme-jenkins-prod::jenkins.job.builds.list': {
        method: 'GET', baseUrl: jProd.baseUrl, tokenHeader: 'basic',
        buildRequest: p => ({ path: `/job/${encodeURIComponent(String(p.job))}/api/json?tree=name,builds[number,result,building,timestamp,actions[_class,lastBuiltRevision[SHA1,branch[name]],parameters[name,value]]]` })
      },
      'acme-cal-cn::calendar.feed.read': {
        method: 'GET', baseUrl: cal.baseUrl, responseKind: 'text',
        buildRequest: () => ({ path: '/public-cn.ics' })
      },
      'acme-cal-freeze::calendar.feed.read': {
        method: 'GET', baseUrl: cal.baseUrl, tokenHeader: 'bearer', responseKind: 'text',
        buildRequest: () => ({ path: '/corp-freeze.ics' })
      },
      'acme-cal-redirect::calendar.feed.read': {
        method: 'GET', baseUrl: cal.baseUrl, responseKind: 'text',
        buildRequest: () => ({ path: '/redirect-trap.ics' })
      }
    }
  });

  const foundation = createAdapterFoundation({
    plugins: [createGitLabPlugin(), createJenkinsPlugin(), createICalendarPlugin(), createGitHubPlugin()],
    transport
  });

  // Enterprise manifest prepared with declared target intranet versions!
  const manifest = {
    formatVersion: '1',
    packageId: 'enterprise.acme.intranet',
    packageVersion: '1.0.0',
    scope: 'enterprise',
    protocolVersion: '1.0.0-rc.2',
    sdkVersion: ADAPTER_SDK_VERSION,
    plugins: [
      { pluginId: 'public.gitlab', pluginVersion: '1.0.0' },
      { pluginId: 'public.jenkins', pluginVersion: '1.0.0' },
      { pluginId: 'public.ical', pluginVersion: '1.0.0' }
    ],
    topology: [
      {
        instanceId: 'inst-gl',
        sourceInstanceId: 'acme-gitlab',
        pluginId: 'public.gitlab',
        pluginVersion: '1.0.0',
        label: 'Intranet GitLab',
        targetPlatformVersion: 'gitlab-15.11',
        authMode: 'token',
        allowedHosts: [gl.host],
        allowedOperations: ['gitlab.version.read', 'gitlab.branches.list', 'gitlab.merge_requests.list', 'gitlab.commits.list'],
        scopeConfig: { project: 'pay' }
      },
      {
        instanceId: 'inst-jk-sit',
        sourceInstanceId: 'acme-jenkins-sit',
        pluginId: 'public.jenkins',
        pluginVersion: '1.0.0',
        label: 'Jenkins SIT',
        environment: 'sit',
        targetPlatformVersion: 'jenkins-2.387',
        authMode: 'token',
        allowedHosts: [jSit.host],
        allowedOperations: ['jenkins.info.read', 'jenkins.job.builds.list'],
        scopeConfig: { job: 'pay-sit' }
      },
      {
        instanceId: 'inst-jk-prod',
        sourceInstanceId: 'acme-jenkins-prod',
        pluginId: 'public.jenkins',
        pluginVersion: '1.0.0',
        label: 'Jenkins PROD',
        environment: 'prod',
        targetPlatformVersion: 'jenkins-2.440',
        authMode: 'token',
        allowedHosts: [jProd.host],
        allowedOperations: ['jenkins.info.read', 'jenkins.job.builds.list'],
        scopeConfig: { job: 'pay-prod' }
      },
      {
        instanceId: 'inst-cal-cn',
        sourceInstanceId: 'acme-cal-cn',
        pluginId: 'public.ical',
        pluginVersion: '1.0.0',
        label: '法定节假日',
        authMode: 'public',
        allowedHosts: [cal.host],
        allowedOperations: ['calendar.feed.read'],
        scopeConfig: {}
      },
      {
        instanceId: 'inst-cal-freeze',
        sourceInstanceId: 'acme-cal-freeze',
        pluginId: 'public.ical',
        pluginVersion: '1.0.0',
        label: '企业封网调休',
        authMode: 'token',
        allowedHosts: [cal.host],
        allowedOperations: ['calendar.feed.read'],
        scopeConfig: {}
      }
    ],
    semantics: [],
    correlationRules: [
      {
        ruleId: 'gl.branch.req', version: '1', description: 'branch -> req',
        fromKinds: ['code.branch'], targetKind: 'work.requirement', relationType: 'implements',
        matchMode: 'exact-display-id', sourceField: 'branch', pattern: '(REQ-\\d+)',
        groupKey: 'corr-gl', evidenceRefs: ['ws-1']
      },
      {
        ruleId: 'jk.branch.gl', version: '1', description: 'jenkins branch -> gitlab branch',
        fromKinds: ['delivery.build'], targetKind: 'code.branch', relationType: 'produces',
        matchMode: 'branch-name', sourceField: 'branch',
        groupKey: 'corr-jk', evidenceRefs: ['ws-2']
      },
      {
        ruleId: 'jk.sha.mr', version: '1', description: 'jenkins sha -> gitlab mr',
        fromKinds: ['delivery.build'], targetKind: 'code.merge-request', relationType: 'produces',
        matchMode: 'commit-sha', sourceField: 'commitSha',
        groupKey: 'corr-jk', evidenceRefs: ['ws-3']
      }
    ],
    identityRules: [],
    standards: [],
    authorities: [],
    consumptionHints: [],
    fixtures: [],
    evidenceRefs: ['ws-init']
  };

  const inst = await foundation.installAssetPackage(manifest, {
    approvedDigest: await computeManifestDigest(manifest),
    approvedBy: 'maintainer',
    approvedAt: '2026-12-24T11:00:00Z'
  });
  assert.equal(inst.ok, true);

  const byId = new Map(manifest.topology.map(x => [x.sourceInstanceId, x]));
  const bGl = foundation.bindTopologyInstance(byId.get('acme-gitlab'), 'code.read').value;
  const bSit = foundation.bindTopologyInstance(byId.get('acme-jenkins-sit'), 'deployments.read').value;
  const bProd = foundation.bindTopologyInstance(byId.get('acme-jenkins-prod'), 'deployments.read').value;
  const bCalCn = foundation.bindTopologyInstance(byId.get('acme-cal-cn'), 'calendar.read').value;
  const bCalFreeze = foundation.bindTopologyInstance(byId.get('acme-cal-freeze'), 'calendar.read').value;

  const grant = foundation.broker.grant('zhou');
  foundation.broker.setCredential('zhou', 'acme-gitlab', { mode: 'token', secret: 'glpat-local-secret' });
  foundation.broker.setCredential('zhou', 'acme-jenkins-sit', { mode: 'token', secret: 'zhou:sit-token' });
  foundation.broker.setCredential('zhou', 'acme-jenkins-prod', { mode: 'token', secret: 'zhou:prod-token' });
  foundation.broker.setCredential('zhou', 'acme-cal-freeze', { mode: 'token', secret: 'corp-cal-token' });

  const ac = new AbortController();

  // Check real version probing across GitLab 15.11, Jenkins 2.387, Jenkins 2.440!
  const chkGl = await foundation.checkInstanceConnection({ subject: 'zhou', ...grant, binding: bGl, runId: 'c1', scopeKey: 'gl', signal: ac.signal });
  assert.equal(chkGl.ok, true);
  assert.equal(chkGl.value.serverVersion, '15.11.4-ee');
  assert.equal(chkGl.value.versionDrift, false);

  // Restricted GitLab token (403 on /version) degrades cleanly instead of failing!
  forbidGitLabVersion = true;
  const chkGlDegraded = await foundation.checkInstanceConnection({ subject: 'zhou', ...grant, binding: bGl, runId: 'c1b', scopeKey: 'gl', signal: ac.signal });
  assert.equal(chkGlDegraded.ok, true);
  assert.equal(chkGlDegraded.value.status, 'degraded');
  assert.ok(chkGlDegraded.value.limitations.includes('gitlab-version-endpoint-forbidden'));
  forbidGitLabVersion = false;

  const chkSit = await foundation.checkInstanceConnection({ subject: 'zhou', ...grant, binding: bSit, runId: 'c2', scopeKey: 'sit', signal: ac.signal });
  const chkProd = await foundation.checkInstanceConnection({ subject: 'zhou', ...grant, binding: bProd, runId: 'c3', scopeKey: 'prod', signal: ac.signal });
  assert.equal(chkSit.value.serverVersion, '2.387.3');
  assert.equal(chkProd.value.serverVersion, '2.440.1');
  assert.equal(chkSit.value.versionDrift, false);
  assert.equal(chkProd.value.versionDrift, false);

  // Rate-limit (429 Retry-After) surfaces structured retryAfterMs.
  rateLimitNext = true;
  const limited = await foundation.syncInstancePage({
    subject: 'zhou', ...grant, binding: bGl,
    request: { capabilityKey: 'code.read', mode: 'baseline', query: { resource: 'branches', project: 'pay' } },
    runId: 'rl', scopeKey: 'gl', signal: ac.signal
  });
  assert.equal(limited.ok, false);
  assert.equal(limited.error.code, 'rate-limited');
  assert.equal(limited.error.retryAfterMs, 5000);

  // Sync GitLab (branches + MRs + commits) + BOTH Jenkins instances (both build #42, zero ID collision!).
  const glSync = await foundation.syncInstancePage({
    subject: 'zhou', ...grant, binding: bGl,
    request: { capabilityKey: 'code.read', mode: 'baseline', query: { resource: 'all', project: 'pay' } },
    runId: 's-gl', scopeKey: 'gl', signal: ac.signal
  });
  assert.equal(glSync.ok, true);
  assert.equal(glSync.value.mapped.codeActivities.length, 3);

  const sitSync = await foundation.syncInstancePage({
    subject: 'zhou', ...grant, binding: bSit,
    request: { capabilityKey: 'deployments.read', mode: 'baseline', query: { job: 'pay-sit', environment: 'sit' } },
    runId: 's-sit', scopeKey: 'sit', signal: ac.signal
  });
  assert.equal(sitSync.ok, true);
  const sitBuild = sitSync.value.mapped.deliveryRecords[0];
  assert.equal(sitBuild.id, 'acme-jenkins-sit:pay-sit#42');
  assert.equal(sitBuild.status, 'failed');
  assert.equal(sitBuild.branch, 'feat/REQ-301-ledger'); // degraded gracefully from GIT_BRANCH param!
  assert.equal(sitBuild.commitSha, undefined);
  assert.equal(sitBuild.buildParams.ENV_TAG, 'sit-blue');
  assert.equal(sitBuild.buildParams.DB_PASSWORD, undefined); // secret parameter stripped!
  assert.ok(sitSync.value.mapped.diagnostics.some(d => d.code === 'jenkins-commit-sha-missing-degraded-to-branch'));

  const prodSync = await foundation.syncInstancePage({
    subject: 'zhou', ...grant, binding: bProd,
    request: { capabilityKey: 'deployments.read', mode: 'baseline', query: { job: 'pay-prod', environment: 'prod' } },
    runId: 's-prod', scopeKey: 'prod', signal: ac.signal
  });
  assert.equal(prodSync.ok, true);
  const prodBuild = prodSync.value.mapped.deliveryRecords[0];
  assert.equal(prodBuild.id, 'acme-jenkins-prod:pay-prod#42');
  assert.equal(prodBuild.status, 'succeeded');
  assert.equal(prodBuild.commitSha, 'sha-prod-merge-88');

  // Verify both Jenkins instances stitched cleanly into the correlation graph!
  const graph = foundation.querySubjectGraph('zhou', grant.accessEpoch, grant.generation).value;
  assert.ok(graph.relations.some(r => r.fromId === 'acme-jenkins-sit:pay-sit#42' && r.toId === 'acme-gitlab:branch:pay:feat/REQ-301-ledger'));
  assert.ok(graph.relations.some(r => r.fromId === 'acme-jenkins-prod:pay-prod#42' && r.toId === 'acme-gitlab:mr:pay:88'));

  // Sync public statutory iCalendar (Auth-C) & enterprise freeze/workday iCalendar (Auth-A).
  const calCnRes = await foundation.syncInstancePage({
    subject: 'zhou', ...grant, binding: bCalCn,
    request: { capabilityKey: 'calendar.read', mode: 'replace-window', query: { from: '2026-12-01', through: '2027-01-31', calendarRole: 'public-statutory' } },
    runId: 's-cal-cn', scopeKey: 'cal-cn', signal: ac.signal
  });
  assert.equal(calCnRes.ok, true);
  assert.deepEqual(calCnRes.value.mapped.calendars[0].days, [{ date: '2027-01-01', kind: 'holiday', label: '元旦休假' }]);

  const calFreezeRes = await foundation.syncInstancePage({
    subject: 'zhou', ...grant, binding: bCalFreeze,
    request: { capabilityKey: 'calendar.read', mode: 'replace-window', query: { from: '2026-12-01', through: '2027-01-31', calendarRole: 'enterprise-freeze' } },
    runId: 's-cal-freeze', scopeKey: 'cal-freeze', signal: ac.signal
  });
  assert.equal(calFreezeRes.ok, true);
  assert.deepEqual(calFreezeRes.value.mapped.calendars[0].days, [
    { date: '2026-12-31', kind: 'freeze', label: '年底封网禁发期' },
    { date: '2027-01-04', kind: 'workday', label: '元旦调休上班' }
  ]);

  // Truncated iCalendar feed fails closed (never erases holidays!).
  serveTruncatedIcs = true;
  const badIcs = await foundation.syncInstancePage({
    subject: 'zhou', ...grant, binding: bCalCn,
    request: { capabilityKey: 'calendar.read', mode: 'replace-window', query: { from: '2026-12-01', through: '2027-01-31', calendarRole: 'public-statutory' } },
    runId: 's-cal-bad', scopeKey: 'cal-cn', signal: ac.signal
  });
  assert.equal(badIcs.ok, false);
  assert.equal(badIcs.error.code, 'inconsistent-page');
  serveTruncatedIcs = false;

  // Redirect trap is rejected fail-closed (no cross-host SSRF!).
  const bRedirect = foundation.bindTopologyInstance({
    instanceId: 'inst-cal-redir',
    sourceInstanceId: 'acme-cal-redirect',
    pluginId: 'public.ical',
    pluginVersion: '1.0.0',
    label: 'Redirect Trap',
    authMode: 'public',
    allowedHosts: [cal.host],
    allowedOperations: ['calendar.feed.read'],
    scopeConfig: {}
  }, 'calendar.read').value;
  const redirRes = await foundation.syncInstancePage({
    subject: 'zhou', ...grant, binding: bRedirect,
    request: { capabilityKey: 'calendar.read', mode: 'replace-window', query: { from: '2026-12-01', through: '2027-01-31' } },
    runId: 's-redir', scopeKey: 'cal-redir', signal: ac.signal
  });
  assert.equal(redirRes.ok, false);
  assert.equal(redirRes.error.code, 'transient');

  // Disallowed host rejected fail-closed before fetch!
  const bWrongHost = foundation.bindTopologyInstance({
    instanceId: 'inst-wrong-host',
    sourceInstanceId: 'acme-cal-cn',
    pluginId: 'public.ical',
    pluginVersion: '1.0.0',
    label: 'Wrong Host',
    authMode: 'public',
    allowedHosts: ['other.internal.example'],
    allowedOperations: ['calendar.feed.read'],
    scopeConfig: {}
  }, 'calendar.read').value;
  const wrongHostRes = await foundation.syncInstancePage({
    subject: 'zhou', ...grant, binding: bWrongHost,
    request: { capabilityKey: 'calendar.read', mode: 'replace-window', query: { from: '2026-12-01', through: '2027-01-31' } },
    runId: 's-wrong-host', scopeKey: 'cal-wrong', signal: ac.signal
  });
  assert.equal(wrongHostRes.ok, false);
  assert.equal(wrongHostRes.error.code, 'forbidden');
});

test('GitHub plugin aligns local gh CLI read-only channel to open Adapter SDK', async () => {
  const foundation = createAdapterFoundation({
    plugins: [createGitHubPlugin()],
    transport: async req => {
      if (req.operationKey === 'github.cli.check') {
        return { ok: true, value: { login: 'LordVenatagon', cliVersion: 'gh-2.65.0' } };
      }
      if (req.operationKey === 'github.repository.read') {
        return {
          ok: true,
          value: {
            repo: 'LordVenatagon/dsh-worknerve',
            issues: [{ number: 2, title: '交付可在 DSH 中试用的需求工作台', state: 'OPEN', plannedDate: '2026-12-30' }],
            pulls: [{ number: 186, title: 'NextGen 工作台重构', branch: 'codex/workbench-v2-core', targetBranch: 'main', headSha: '1b61a60', mergeCommitSha: '3db75a3', mergedAt: '2026-12-24T00:41:24Z' }]
          }
        };
      }
      return { ok: false, error: { code: 'unsupported' } };
    }
  });

  const binding = foundation.bindTopologyInstance({
    instanceId: 'inst-gh',
    sourceInstanceId: 'github-worknerve',
    pluginId: 'public.github',
    pluginVersion: '1.0.0',
    label: 'GitHub WorkNerve',
    authMode: 'token',
    allowedHosts: ['api.github.com'],
    allowedOperations: ['github.cli.check', 'github.repository.read'],
    scopeConfig: { repo: 'LordVenatagon/dsh-worknerve' }
  }, 'requirements.read').value;

  const grant = foundation.broker.grant('zhou');
  foundation.broker.setCredential('zhou', 'github-worknerve', { mode: 'token', secret: 'gh-cli-session-handle' });
  const ac = new AbortController();

  const chk = await foundation.checkInstanceConnection({ subject: 'zhou', ...grant, binding, runId: 'gh-c', scopeKey: 'gh', signal: ac.signal });
  assert.equal(chk.ok, true);
  assert.equal(chk.value.accountRef, 'LordVenatagon');
  assert.equal(chk.value.serverVersion, 'gh-2.65.0');

  const sync = await foundation.syncInstancePage({
    subject: 'zhou', ...grant, binding,
    request: { capabilityKey: 'requirements.read', mode: 'baseline', query: {} },
    runId: 'gh-s', scopeKey: 'gh', signal: ac.signal
  });
  assert.equal(sync.ok, true);
  assert.equal(sync.value.mapped.requirements[0].displayId, '#2');
  assert.equal(sync.value.mapped.codeActivities[0].mergedCommitShas.includes('3db75a3'), true);
});
