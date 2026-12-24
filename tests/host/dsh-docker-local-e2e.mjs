// Real Local Docker 3-Platform Authenticated E2E inside REAL installed DSH (`D:\tools\dsh`) + SQLite/WAL!
// Connects to REAL local official Docker containers (strictly isolated `wn-test-*` names & ports):
//   1. Real Local GitLab CE 19.6.2     (http://127.0.0.1:18929 — Auth-A PRIVATE-TOKEN, real project/branch/commit/MR, versionDrift)
//   2. Real Local Jenkins LTS          (http://127.0.0.1:18080 — real X-Jenkins, real executed build #1, secret param redaction, versionDrift)
//   3. Real Local Mattermost 9.5.2     (http://127.0.0.1:18065 — BOTH Auth-A Bearer PAT & Auth-B MMAUTHTOKEN cookie, real channel posts)
//
// Proves:
//   - Unauthenticated fail-closed before credential binding
//   - Live authenticated check() + real versionDrift across GitLab 19.6.2, Jenkins LTS, Mattermost 9.5.2
//   - Live read-only sync() persisting real branches/MRs/commits, real Jenkins build #1 (with secret param redacted),
//     and real Mattermost posts into SQLite/WAL
//   - Cross-platform correlation stitching REAL Jenkins build #1 -> REAL GitLab branch/commit <- REAL Mattermost post
//   - Real DSH cold restart persistence & immediate fail-closed revocation!

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ADAPTER_SDK_VERSION } from '../../packages/contracts/src/adapter-sdk.ts';

if (process.platform !== 'win32' || !process.env.WORKNERVE_DSH_DESKTOP_ROOT) {
  throw new Error('Set WORKNERVE_DSH_DESKTOP_ROOT (e.g. $env:WORKNERVE_DSH_DESKTOP_ROOT = "D:\\tools\\dsh")');
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const cliScript = join(root, 'scripts', 'worknerve-enterprise.mjs');
const scratchBase = await realpath(tmpdir());
const workDir = await mkdtemp(join(scratchBase, 'worknerve-docker-local-e2e-'));
const stateDir = join(workDir, 'dsh-state');
const t0 = Date.now();
const elapsed = () => `${Date.now() - t0}ms`;

const GITLAB_URL = process.env.WN_TEST_GITLAB_URL || 'http://127.0.0.1:18929';
const JENKINS_URL = process.env.WN_TEST_JENKINS_URL || 'http://127.0.0.1:18080';
const MM_URL = process.env.WN_TEST_MM_URL || 'http://127.0.0.1:18065';
const GITLAB_CONTAINER = process.env.WN_TEST_GITLAB_CONTAINER || 'wn-test-gitlab';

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
      const timer = setTimeout(() => { listeners.delete(onLine); rejectPromise(new Error(`Timeout on cmd: ${cmdLine}`)); }, 45_000);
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
    assert.equal(code, 0, `Expected clean DSH exit 0, got ${code}; stderr=${stderr}`);
  }

  return { url, sendOp, stop };
}

async function waitHttp(label, url, checkFn, timeoutMs = 300_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (await checkFn(res)) return;
    } catch { /* retry */ }
    await new Promise(r => setTimeout(r, 2500));
  }
  throw new Error(`Timed out waiting for ${label} at ${url}`);
}

async function seedMattermost() {
  await waitHttp('Mattermost', `${MM_URL}/api/v4/system/ping`, async r => r.status === 200);
  // Try login first (idempotent across re-runs); create first system_admin user if not yet created.
  let loginRes = await fetch(`${MM_URL}/api/v4/users/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ login_id: 'zhou', password: 'WnTestMmPassword2026!' })
  });
  if (loginRes.status !== 200) {
    const createUserRes = await fetch(`${MM_URL}/api/v4/users`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'zhou@acme.local',
        username: 'zhou',
        password: 'WnTestMmPassword2026!'
      })
    });
    assert.equal(createUserRes.status, 201, `MM user create status=${createUserRes.status}`);
    loginRes = await fetch(`${MM_URL}/api/v4/users/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ login_id: 'zhou', password: 'WnTestMmPassword2026!' })
    });
  }
  assert.equal(loginRes.status, 200, 'Mattermost login must succeed');
  const sessionToken = loginRes.headers.get('token');
  assert.ok(sessionToken, 'Mattermost login must return session token');
  const user = await loginRes.json();

  // Create Auth-A Personal Access Token
  const patRes = await fetch(`${MM_URL}/api/v4/users/${user.id}/tokens`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${sessionToken}` },
    body: JSON.stringify({ description: 'worknerve-docker-e2e-' + Date.now() })
  });
  assert.equal(patRes.status, 200, `MM PAT create failed: ${await patRes.clone().text()}`);
  const patObj = await patRes.json();
  const pat = patObj.token;
  assert.ok(pat, 'Mattermost PAT token must be non-empty');

  // Create team & channel & real posts referencing GitLab branch (idempotent)!
  const teamRes = await fetch(`${MM_URL}/api/v4/teams`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${pat}` },
    body: JSON.stringify({ name: 'acme-pay', display_name: 'Acme Pay', type: 'O' })
  });
  let team = await teamRes.json();
  if (teamRes.status !== 201) {
    const existing = await fetch(`${MM_URL}/api/v4/teams/name/acme-pay`, { headers: { authorization: `Bearer ${pat}` } });
    team = await existing.json();
  }

  const chRes = await fetch(`${MM_URL}/api/v4/channels`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${pat}` },
    body: JSON.stringify({ team_id: team.id, name: 'pay-delivery', display_name: 'Pay Delivery', type: 'O' })
  });
  let ch = await chRes.json();
  if (chRes.status !== 201) {
    const existing = await fetch(`${MM_URL}/api/v4/teams/${team.id}/channels/name/pay-delivery`, { headers: { authorization: `Bearer ${pat}` } });
    ch = await existing.json();
  }

  const existingPostsRes = await fetch(`${MM_URL}/api/v4/channels/${ch.id}/posts`, {
    headers: { authorization: `Bearer ${pat}` }
  });
  const existingPosts = await existingPostsRes.json();
  const existingCount = Array.isArray(existingPosts?.order) ? existingPosts.order.length : 0;
  if (existingCount < 2) {
    for (const message of [
      '跟进 REQ-501 支付对账改造，分支 feat/REQ-501-reconcile 已提交 MR 并触发 Jenkins 构建',
      '独立值班待办：核对今晚 Docker 本地发布窗口'
    ]) {
      const pRes = await fetch(`${MM_URL}/api/v4/posts`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${pat}` },
        body: JSON.stringify({ channel_id: ch.id, message })
      });
      assert.equal(pRes.status, 201, `MM post create failed: ${pRes.status}`);
    }
  }

  return { pat, sessionCookie: `MMAUTHTOKEN=${sessionToken}`, channelId: ch.id };
}

async function seedGitLab() {
  await waitHttp('GitLab', `${GITLAB_URL}/users/sign_in`, async r => r.status === 200, 300_000);
  // Create a scoped PAT via gitlab-rails runner inside our isolated wn-test-gitlab container
  const ruby = `
    u = User.find_by_username('root')
    t = u.personal_access_tokens.create!(scopes: [:api, :read_api, :read_repository], name: 'wn-e2e-' + Time.now.to_i.to_s, expires_at: 2.days.from_now)
    puts 'WN_PAT=' + t.token
  `.trim();
  const r = spawnSync('docker', ['exec', GITLAB_CONTAINER, 'gitlab-rails', 'runner', ruby], {
    encoding: 'utf8', windowsHide: true, timeout: 90_000
  });
  assert.equal(r.status, 0, `gitlab-rails runner failed: ${r.stderr || r.stdout}`);
  const m = /WN_PAT=(\S+)/.exec(r.stdout);
  assert.ok(m, `Could not parse PAT from gitlab-rails stdout: ${r.stdout}`);
  const pat = m[1];

  const headers = { 'content-type': 'application/json', 'private-token': pat };
  const projRes = await fetch(`${GITLAB_URL}/api/v4/projects`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ name: 'pay-service', path: 'pay-service', initialize_with_readme: true, visibility: 'private' })
  });
  let proj = await projRes.json();
  if (projRes.status !== 201) {
    const ex = await fetch(`${GITLAB_URL}/api/v4/projects/${encodeURIComponent('root/pay-service')}`, { headers });
    proj = await ex.json();
  }
  assert.ok(proj.id, `GitLab project creation failed: ${JSON.stringify(proj)}`);

  const branchName = 'feat/REQ-501-reconcile';
  await fetch(`${GITLAB_URL}/api/v4/projects/${proj.id}/repository/branches?branch=${encodeURIComponent(branchName)}&ref=${encodeURIComponent(proj.default_branch || 'main')}`, {
    method: 'POST', headers
  });

  const commitRes = await fetch(`${GITLAB_URL}/api/v4/projects/${proj.id}/repository/commits`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      branch: branchName,
      commit_message: 'fix(TODO-801): reconcile REQ-501 ledger locking',
      actions: [{ action: 'create', file_path: `reconcile-${Date.now()}.txt`, content: 'reconcile v1\n' }]
    })
  });
  assert.equal(commitRes.status, 201, `GitLab commit failed: ${await commitRes.clone().text()}`);
  const commit = await commitRes.json();

  const mrRes = await fetch(`${GITLAB_URL}/api/v4/projects/${proj.id}/merge_requests`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      source_branch: branchName,
      target_branch: proj.default_branch || 'main',
      title: 'feat(TODO-801): REQ-501 支付对账核心改造'
    })
  });
  assert.ok(mrRes.status === 201 || mrRes.status === 409, `GitLab MR failed: ${mrRes.status}`);

  return { pat, projectPath: proj.path_with_namespace, branchName, commitSha: commit.id };
}

async function seedJenkins(branchName, commitSha) {
  await waitHttp('Jenkins', `${JENKINS_URL}/api/json`, async r => r.status === 200, 120_000);
  const jobXml = `<?xml version='1.1' encoding='UTF-8'?>
<project>
  <description>WorkNerve Docker E2E Build Job</description>
  <properties>
    <hudson.model.ParametersDefinitionProperty>
      <parameterDefinitions>
        <hudson.model.StringParameterDefinition>
          <name>GIT_BRANCH</name><defaultValue>main</defaultValue>
        </hudson.model.StringParameterDefinition>
        <hudson.model.StringParameterDefinition>
          <name>GIT_COMMIT</name><defaultValue>0000000</defaultValue>
        </hudson.model.StringParameterDefinition>
        <hudson.model.StringParameterDefinition>
          <name>DEPLOY_SECRET_TOKEN</name><defaultValue>redacted</defaultValue>
        </hudson.model.StringParameterDefinition>
      </parameterDefinitions>
    </hudson.model.ParametersDefinitionProperty>
  </properties>
  <builders>
    <hudson.tasks.Shell>
      <command>echo "Building $GIT_BRANCH at $GIT_COMMIT"</command>
    </hudson.tasks.Shell>
  </builders>
</project>`;

  // Fetch real Jenkins CSRF crumb + session cookie for POST requests
  const crumbRes = await fetch(`${JENKINS_URL}/crumbIssuer/api/json`);
  const setCookie = crumbRes.headers.get('set-cookie')?.split(';')[0] ?? '';
  const crumbData = crumbRes.status === 200 ? await crumbRes.json() : null;
  const csrfHeaders = {
    ...(setCookie ? { cookie: setCookie } : {}),
    ...(crumbData ? { [crumbData.crumbRequestField]: crumbData.crumb } : {})
  };

  const createRes = await fetch(`${JENKINS_URL}/createItem?name=pay-prod`, {
    method: 'POST',
    headers: { 'content-type': 'application/xml', ...csrfHeaders },
    body: jobXml
  });
  assert.ok(createRes.status === 200 || createRes.status === 400, `Jenkins createItem status=${createRes.status}`);

  const beforeRes = await fetch(`${JENKINS_URL}/job/pay-prod/api/json?tree=builds[number]`);
  const beforeData = beforeRes.status === 200 ? await beforeRes.json() : { builds: [] };
  const prevMaxBuild = Math.max(0, ...(beforeData.builds ?? []).map(b => Number(b.number) || 0));

  const buildUrl = `${JENKINS_URL}/job/pay-prod/buildWithParameters?GIT_BRANCH=${encodeURIComponent(branchName)}&GIT_COMMIT=${encodeURIComponent(commitSha)}&DEPLOY_SECRET_TOKEN=super-secret-must-redact`;
  const trigRes = await fetch(buildUrl, { method: 'POST', headers: csrfHeaders });
  assert.ok(trigRes.status >= 200 && trigRes.status < 400, `Jenkins trigger failed: ${trigRes.status}`);

  // Wait for the newly triggered build (> prevMaxBuild) to finish SUCCESS!
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const r = await fetch(`${JENKINS_URL}/job/pay-prod/api/json?tree=builds[number,building,result]`);
    if (r.status === 200) {
      const j = await r.json();
      const done = (j.builds ?? []).find(b => Number(b.number) > prevMaxBuild && b.building === false && b.result === 'SUCCESS');
      if (done) return { jobName: 'pay-prod', buildNumber: done.number };
    }
    await new Promise(r => setTimeout(r, 1500));
  }
  throw new Error('Timed out waiting for real Jenkins build to finish SUCCESS');
}

try {
  console.log(`[Seed Start ${elapsed()}] Waiting for real Docker Mattermost, Jenkins, and GitLab containers...`);
  const [mmSeed, glSeed] = await Promise.all([seedMattermost(), seedGitLab()]);
  console.log(`[Seed Mid ${elapsed()}] Seeded Mattermost (channel=${mmSeed.channelId}) & GitLab (${glSeed.projectPath} @ ${glSeed.commitSha.slice(0, 8)})`);
  const jkSeed = await seedJenkins(glSeed.branchName, glSeed.commitSha);
  console.log(`[Seed Done ${elapsed()}] Seeded real Jenkins build pay-prod#${jkSeed.buildNumber} referencing real GitLab SHA ${glSeed.commitSha.slice(0, 8)}`);

  const glHost = new URL(GITLAB_URL).host;
  const jkHost = new URL(JENKINS_URL).host;
  const mmHost = new URL(MM_URL).host;

  const manifest = {
    formatVersion: '1',
    packageId: 'enterprise.docker.local',
    packageVersion: '1.0.0',
    scope: 'enterprise',
    protocolVersion: '1.0.0-rc.2',
    sdkVersion: ADAPTER_SDK_VERSION,
    plugins: [
      { pluginId: 'public.gitlab', pluginVersion: '1.0.0' },
      { pluginId: 'public.jenkins', pluginVersion: '1.0.0' },
      { pluginId: 'public.mattermost', pluginVersion: '1.0.0' }
    ],
    topology: [
      {
        instanceId: 'inst-docker-gitlab',
        sourceInstanceId: 'docker-gitlab',
        pluginId: 'public.gitlab',
        pluginVersion: '1.0.0',
        label: 'Real Docker GitLab CE 19.6.2',
        targetPlatformVersion: 'gitlab-15.11',
        authMode: 'token',
        allowedHosts: [glHost],
        allowedOperations: ['gitlab.version.read', 'gitlab.branches.list', 'gitlab.merge_requests.list', 'gitlab.commits.list'],
        scopeConfig: { project: glSeed.projectPath }
      },
      {
        instanceId: 'inst-docker-jenkins',
        sourceInstanceId: 'docker-jenkins',
        pluginId: 'public.jenkins',
        pluginVersion: '1.0.0',
        label: 'Real Docker Jenkins LTS',
        environment: 'prod',
        targetPlatformVersion: 'jenkins-2.387',
        authMode: 'public',
        allowedHosts: [jkHost],
        allowedOperations: ['jenkins.info.read', 'jenkins.job.builds.list'],
        scopeConfig: { job: jkSeed.jobName }
      },
      {
        instanceId: 'inst-docker-mm-pat',
        sourceInstanceId: 'docker-mattermost-pat',
        pluginId: 'public.mattermost',
        pluginVersion: '1.0.0',
        label: 'Real Docker Mattermost 9.5.2 (Auth-A Bearer PAT)',
        targetPlatformVersion: 'mattermost-9.5',
        authMode: 'token',
        allowedHosts: [mmHost],
        allowedOperations: ['mattermost.system.ping', 'mattermost.user.me', 'mattermost.channel.posts.list'],
        scopeConfig: { channelId: mmSeed.channelId, perPage: 20 }
      },
      {
        instanceId: 'inst-docker-mm-cookie',
        sourceInstanceId: 'docker-mattermost-cookie',
        pluginId: 'public.mattermost',
        pluginVersion: '1.0.0',
        label: 'Real Docker Mattermost 9.5.2 (Auth-B MMAUTHTOKEN Cookie)',
        targetPlatformVersion: 'mattermost-9.5',
        authMode: 'browser-session',
        allowedHosts: [mmHost],
        allowedOperations: ['mattermost.system.ping', 'mattermost.user.me', 'mattermost.channel.posts.list'],
        scopeConfig: { channelId: mmSeed.channelId, perPage: 20 }
      }
    ],
    semantics: [
      {
        formatVersion: '0.1',
        semanticId: 'docker.mm.discussed',
        version: '1',
        kind: 'state-term',
        applicability: { sourceInstanceId: 'docker-mattermost-pat' },
        definition: 'Mattermost 讨论不代表任务或需求已完成',
        canonicalTarget: 'work.task.state',
        groupKey: 'mattermost-posts',
        evidenceRefs: ['docker-local']
      }
    ],
    correlationRules: [
      {
        ruleId: 'jk-sha-to-gl-commit',
        version: '1',
        description: 'Real Jenkins build commitSha links to real GitLab branch/commit',
        fromKinds: ['delivery.build'],
        targetKind: 'code.branch',
        relationType: 'produces',
        matchMode: 'commit-sha',
        sourceField: 'commitSha',
        groupKey: 'corr',
        evidenceRefs: ['docker-e2e']
      },
      {
        ruleId: 'jk-branch-to-gl-branch',
        version: '1',
        description: 'Real Jenkins build branch links to real GitLab branch',
        fromKinds: ['delivery.build'],
        targetKind: 'code.branch',
        relationType: 'produces',
        matchMode: 'branch-name',
        sourceField: 'branch',
        groupKey: 'corr',
        evidenceRefs: ['docker-e2e']
      },
      {
        ruleId: 'mm-post-to-gl-branch',
        version: '1',
        description: 'Real Mattermost post mentioning feat/REQ-501-reconcile links to real GitLab branch',
        fromKinds: ['work.task'],
        targetKind: 'code.branch',
        relationType: 'related_to',
        matchMode: 'branch-name',
        sourceField: 'title',
        pattern: '(feat/[A-Za-z0-9._-]+)',
        groupKey: 'corr',
        evidenceRefs: ['docker-e2e']
      }
    ],
    identityRules: [],
    standards: [
      {
        standardId: 'docker.git.branch',
        version: '1.0.0',
        category: 'branch-naming',
        title: 'Docker 联调分支命名规范',
        summary: '功能分支需采用 feat/REQ-<id>-<slug>',
        rules: ['feat/REQ-<id>-<slug>']
      }
    ],
    authorities: [],
    consumptionHints: [],
    fixtures: [],
    evidenceRefs: ['docker-local-e2e']
  };

  const rawManifestPath = join(workDir, 'docker-manifest.json');
  await writeFile(rawManifestPath, JSON.stringify(manifest, null, 2));
  const packed = await runCliJson(['pack-substrate', '--manifest', rawManifestPath, '--out', join(workDir, 'pkg-docker')]);
  const manifestPath = join(workDir, 'pkg-docker', 'manifest.json');
  const digest = packed.digest;

  const endpointsPath = join(workDir, 'endpoints.json');
  await writeFile(endpointsPath, JSON.stringify({
    instances: {
      'docker-gitlab': { baseUrl: GITLAB_URL, pluginId: 'public.gitlab', tokenHeader: 'private-token' },
      'docker-jenkins': { baseUrl: JENKINS_URL, pluginId: 'public.jenkins' },
      'docker-mattermost-pat': { baseUrl: MM_URL, pluginId: 'public.mattermost', tokenHeader: 'bearer' },
      'docker-mattermost-cookie': { baseUrl: MM_URL, pluginId: 'public.mattermost' }
    }
  }, null, 2));

  // === DSH LAUNCH #1: Unauth fail-closed -> Auth-A & Auth-B binding -> Live Check -> Live Sync ===
  const dsh1 = await startInstalledDsh(endpointsPath);
  try {
    assert.equal((await dsh1.sendOp(`install "${manifestPath}" ${digest} maintainer-zhou`)).ok, true);
    assert.equal((await dsh1.sendOp('grant zhou')).ok, true);

    // 1) Before binding credentials, authenticated sources MUST fail closed as unauthenticated!
    const unauthChk = await dsh1.sendOp('check zhou');
    assert.equal(unauthChk.ok, true);
    const unauthMap = new Map(unauthChk.data.results.map(r => [r.sourceInstanceId, r]));
    assert.equal(unauthMap.get('docker-gitlab').ok, false);
    assert.equal(unauthMap.get('docker-gitlab').error.code, 'unauthenticated');
    assert.equal(unauthMap.get('docker-mattermost-pat').ok, false);
    assert.equal(unauthMap.get('docker-mattermost-pat').error.code, 'unauthenticated');
    assert.equal(unauthMap.get('docker-mattermost-cookie').ok, false);
    assert.equal(unauthMap.get('docker-mattermost-cookie').error.code, 'unauthenticated');

    // 2) Bind Auth-A tokens (GitLab PRIVATE-TOKEN + Mattermost Bearer PAT) & Auth-B cookie (Mattermost MMAUTHTOKEN)!
    assert.equal((await dsh1.sendOp(`set-token zhou docker-gitlab ${glSeed.pat}`)).ok, true);
    assert.equal((await dsh1.sendOp(`set-token zhou docker-mattermost-pat ${mmSeed.pat}`)).ok, true);
    assert.equal((await dsh1.sendOp(`set-cookie zhou docker-mattermost-cookie "${mmSeed.sessionCookie}" 2099-01-01T00:00:00Z`)).ok, true);

    const chk = await dsh1.sendOp('check zhou');
    assert.equal(chk.ok, true);
    assert.equal(chk.data.allOk, true, `Expected all 4 Docker instances ok: ${JSON.stringify(chk.data.results)}`);
    const chkMap = new Map(chk.data.results.map(r => [r.sourceInstanceId, r]));

    assert.ok(chkMap.get('docker-gitlab').serverVersion?.startsWith('19.6'), `Expected GitLab 19.6.x, got ${chkMap.get('docker-gitlab').serverVersion}`);
    assert.equal(chkMap.get('docker-gitlab').versionDrift, true, 'Must detect GitLab 19.6.x drifted from declared gitlab-15.11');
    assert.ok(chkMap.get('docker-jenkins').serverVersion?.startsWith('2.'), `Expected Jenkins 2.x, got ${chkMap.get('docker-jenkins').serverVersion}`);
    assert.equal(chkMap.get('docker-jenkins').versionDrift, true, 'Must detect Jenkins 2.5xx drifted from declared jenkins-2.387');
    assert.equal(chkMap.get('docker-mattermost-pat').serverVersion, '9.5.2');
    assert.equal(chkMap.get('docker-mattermost-pat').versionDrift, false);
    assert.equal(chkMap.get('docker-mattermost-cookie').serverVersion, '9.5.2');

    console.log(`[CHECK PASS ${elapsed()}] Real Docker services authenticated & version-checked from DSH:`);
    console.log(`  1. Docker GitLab CE:          serverVersion=${chkMap.get('docker-gitlab').serverVersion}, versionDrift=true (vs gitlab-15.11)`);
    console.log(`  2. Docker Jenkins LTS:        serverVersion=${chkMap.get('docker-jenkins').serverVersion}, versionDrift=true (vs jenkins-2.387)`);
    console.log(`  3. Docker Mattermost (PAT):   serverVersion=${chkMap.get('docker-mattermost-pat').serverVersion}, versionDrift=false`);
    console.log(`  4. Docker Mattermost (Cookie):serverVersion=${chkMap.get('docker-mattermost-cookie').serverVersion}, versionDrift=false`);

    // 3) Live read-only sync across ALL real Docker services into SQLite/WAL!
    const sync = await dsh1.sendOp('sync zhou');
    assert.equal(sync.ok, true);
    assert.equal(sync.data.allOk, true, `Expected all Docker syncs ok: ${JSON.stringify(sync.data.results)}`);

    const graphRes = await dsh1.sendOp('graph zhou');
    assert.equal(graphRes.ok, true);
    const g = graphRes.data.graph;

    const glBranches = g.codeActivities.filter(c => c.kind === 'code.branch' && c.source.sourceInstanceId === 'docker-gitlab');
    const glMrs = g.codeActivities.filter(c => c.kind === 'code.merge-request' && c.source.sourceInstanceId === 'docker-gitlab');
    const glCommits = g.codeActivities.filter(c => c.kind === 'code.commit' && c.source.sourceInstanceId === 'docker-gitlab');
    const jkBuilds = g.deliveryRecords.filter(d => d.source.sourceInstanceId === 'docker-jenkins');
    const mmPatPosts = g.tasks.filter(t => t.source.sourceInstanceId === 'docker-mattermost-pat');
    const mmCookiePosts = g.tasks.filter(t => t.source.sourceInstanceId === 'docker-mattermost-cookie');

    assert.ok(glBranches.some(b => b.branch === glSeed.branchName), 'Must sync real GitLab branch feat/REQ-501-reconcile');
    assert.ok(glMrs.some(mr => mr.title?.includes('REQ-501')), 'Must sync real GitLab MR');
    assert.ok(glCommits.some(c => c.commitSha === glSeed.commitSha), 'Must sync real GitLab commit SHA');
    assert.ok(jkBuilds.length >= 1, 'Must sync real Jenkins build');
    const realBuild = jkBuilds.find(b => b.commitSha === glSeed.commitSha);
    assert.ok(realBuild, `Real Jenkins build must carry real GitLab commit SHA ${glSeed.commitSha}`);
    assert.equal(realBuild.status, 'succeeded');
    assert.equal(realBuild.branch, glSeed.branchName, 'Real Jenkins build must carry real GitLab branch');
    assert.equal(realBuild.buildParams?.DEPLOY_SECRET_TOKEN, undefined, 'Secret Jenkins build parameter MUST be redacted!');
    assert.equal(mmPatPosts.length, 2, 'Must sync 2 real Mattermost posts via Auth-A Bearer PAT');
    assert.equal(mmCookiePosts.length, 2, 'Must sync 2 real Mattermost posts via Auth-B MMAUTHTOKEN cookie');

    // Verify REAL cross-platform correlation across Docker Jenkins <-> Docker GitLab <-> Docker Mattermost!
    const jkToGl = g.relations.filter(r => r.ruleId === 'jk-sha-to-gl-commit' || r.ruleId === 'jk-branch-to-gl-branch');
    const mmToGl = g.relations.filter(r => r.ruleId === 'mm-post-to-gl-branch');
    assert.ok(jkToGl.length >= 1, `Expected real Jenkins -> GitLab relation, got ${JSON.stringify(g.relations)}`);
    assert.ok(mmToGl.length >= 1, `Expected real Mattermost -> GitLab relation, got ${JSON.stringify(g.relations)}`);

    console.log(`[SYNC & CORRELATION PASS ${elapsed()}] Real Docker data synced & stitched inside DSH SQLite/WAL:`);
    console.log(`  GitLab:     branches=${glBranches.length}, MRs=${glMrs.length}, commits=${glCommits.length}`);
    console.log(`  Jenkins:    builds=${jkBuilds.length} (#${jkSeed.buildNumber} succeeded, sha=${realBuild.commitSha.slice(0, 8)}, secretParamRedacted=true)`);
    console.log(`  Mattermost: PAT_posts=${mmPatPosts.length}, Cookie_posts=${mmCookiePosts.length}`);
    console.log(`  Relations:  Jenkins->GitLab=${jkToGl.length}, Mattermost->GitLab=${mmToGl.length}`);
  } finally {
    await dsh1.stop();
  }

  // === DSH LAUNCH #2: Cold Restart SQLite/WAL Persistence + Revocation ===
  const dsh2 = await startInstalledDsh(endpointsPath);
  try {
    const g2 = await dsh2.sendOp('graph zhou');
    assert.equal(g2.ok, true);
    assert.ok(g2.data.graph.deliveryRecords.length >= 1, 'Real Jenkins build must survive DSH cold restart');
    assert.ok(g2.data.graph.codeActivities.length >= 3, 'Real GitLab data must survive DSH cold restart');
    assert.ok(g2.data.graph.tasks.length >= 4, 'Real Mattermost posts must survive DSH cold restart');
    assert.equal((await dsh2.sendOp('revoke zhou')).ok, true);
    const afterRevoke = await dsh2.sendOp('graph zhou');
    assert.equal(afterRevoke.ok, false);
    assert.equal(afterRevoke.error.code, 'revoked');
    console.log(`[RESTART & REVOKE PASS ${elapsed()}] SQLite/WAL survived cold restart & immediate revocation verified!`);
    console.log(`ALL REAL LOCAL DOCKER SERVICES VERIFIED INSIDE INSTALLED DSH (${elapsed()})`);
  } finally {
    await dsh2.stop();
  }
} finally {
  await rm(workDir, { recursive: true, force: true });
}
