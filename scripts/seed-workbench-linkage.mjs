#!/usr/bin/env node
// Reusable Workbench Linkage Data Seeder & Sandbox Launcher (ADR-0005).
//
// Populates rich, realistic enterprise linkage data (6 requirements, 6 linked &
// standalone todos, multi-hop GitLab/Jenkins/Mattermost/Confluence links,
// freeze-window conflicts, overdue risks, duplicate-title ambiguity, and
// restricted REQ-999 privacy boundary) for end-to-end Workbench + DSH testing.
//
// Modes:
//   --mode seed-docker   Seed real local Docker GitLab (:8929) + Mattermost (:8065)
//                        + Jenkins (:18080, auto-started if --start-jenkins) and
//                        emit zero-secret manifest/endpoints + local-only credentials
//                        into --out (default: %LOCALAPPDATA%/worknerve-linkage-sandbox)
//   --mode prepare-state Pre-hydrate a ready-to-launch DSH --state directory
//                        (SQLite/WAL) synced from the rich linkage dataset so the
//                        frontend Workbench & DSH can open and test immediately.

import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ADAPTER_SDK_VERSION,
  validateAssetPackageManifest
} from '@worknerve/contracts/adapter-sdk';
import { computeManifestDigest } from '../packages/worknerve/src/domains/integration/asset-registry.ts';
import { createWorkbenchLinkageDataset } from '../tests/fixtures/workbench-linkage-dataset.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cliScript = join(root, 'scripts', 'worknerve-enterprise.mjs');

function takeArg(argv, flag, fallback) {
  const idx = argv.indexOf(flag);
  if (idx === -1) return fallback;
  const val = argv[idx + 1];
  if (!val || val.startsWith('--')) throw new Error(`${flag} requires a value`);
  return val;
}

function hasFlag(argv, flag) {
  return argv.includes(flag);
}

function defaultOutDir() {
  const base = process.env.LOCALAPPDATA || homedir();
  return join(base, 'worknerve-linkage-sandbox');
}

function listen(server, port = 0) {
  return new Promise((resolvePromise, rejectPromise) => {
    server.once('error', rejectPromise);
    server.listen(port, '127.0.0.1', () => {
      const addr = server.address();
      resolvePromise({ host: `127.0.0.1:${addr.port}`, baseUrl: `http://127.0.0.1:${addr.port}`, port: addr.port });
    });
  });
}

function closeServer(server) {
  return new Promise(resolvePromise => server.close(() => resolvePromise()));
}

async function seedDockerGitLab(gitlabUrl, containerName, dataset) {
  const ping = await fetch(`${gitlabUrl}/users/sign_in`, { signal: AbortSignal.timeout(8000) });
  if (ping.status !== 200) throw new Error(`GitLab not ready at ${gitlabUrl} (status=${ping.status})`);

  const ruby = `
    u = User.find_by_username('root')
    t = u.personal_access_tokens.create!(scopes: [:api, :read_api, :read_repository], name: 'wn-linkage-' + Time.now.to_i.to_s, expires_at: 30.days.from_now)
    puts 'WN_PAT=' + t.token
  `.trim();
  const r = spawnSync('docker', ['exec', containerName, 'gitlab-rails', 'runner', ruby], {
    encoding: 'utf8', windowsHide: true, timeout: 90_000
  });
  if (r.status !== 0) throw new Error(`gitlab-rails runner failed: ${r.stderr || r.stdout}`);
  const match = /WN_PAT=(\S+)/.exec(r.stdout);
  if (!match) throw new Error(`Failed to parse GitLab PAT from runner output`);
  const pat = match[1];
  const headers = { 'content-type': 'application/json', 'private-token': pat };

  const plan = dataset.gitlabSeedPlan;
  const projRes = await fetch(`${gitlabUrl}/api/v4/projects`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      name: plan.projectName,
      path: plan.projectName,
      initialize_with_readme: true,
      visibility: 'private'
    })
  });
  let proj = await projRes.json();
  if (projRes.status !== 201) {
    const existing = await fetch(
      `${gitlabUrl}/api/v4/projects/${encodeURIComponent(`root/${plan.projectName}`)}`,
      { headers }
    );
    proj = await existing.json();
  }
  if (!proj?.id) throw new Error(`Unable to create/locate GitLab project ${plan.projectName}`);

  const seededBranches = [];
  for (const br of plan.branches) {
    await fetch(
      `${gitlabUrl}/api/v4/projects/${proj.id}/repository/branches?branch=${encodeURIComponent(br.name)}&ref=${encodeURIComponent(proj.default_branch || 'main')}`,
      { method: 'POST', headers }
    );

    const existingFile = await fetch(
      `${gitlabUrl}/api/v4/projects/${proj.id}/repository/files/${encodeURIComponent(br.filePath)}?ref=${encodeURIComponent(br.name)}`,
      { headers }
    );
    const action = existingFile.status === 200 ? 'update' : 'create';
    const commitRes = await fetch(`${gitlabUrl}/api/v4/projects/${proj.id}/repository/commits`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        branch: br.name,
        commit_message: br.commitMessage,
        actions: [{ action, file_path: br.filePath, content: br.fileContent }]
      })
    });
    const commit = await commitRes.json();
    const sha = commit?.id;

    await fetch(`${gitlabUrl}/api/v4/projects/${proj.id}/merge_requests`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        source_branch: br.name,
        target_branch: proj.default_branch || 'main',
        title: br.mrTitle
      })
    });

    seededBranches.push({ name: br.name, commitSha: sha, mrTitle: br.mrTitle });
  }

  return {
    pat,
    projectPath: proj.path_with_namespace,
    branches: seededBranches
  };
}

async function seedDockerMattermost(mmUrl, dataset, options = {}) {
  const ping = await fetch(`${mmUrl}/api/v4/system/ping`, { signal: AbortSignal.timeout(8000) });
  if (ping.status !== 200) throw new Error(`Mattermost not ready at ${mmUrl} (status=${ping.status})`);

  const username = options.username || 'zhou';
  const password = options.password || 'WnLinkageMm2026!';
  let loginRes = await fetch(`${mmUrl}/api/v4/users/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ login_id: username, password })
  });
  if (loginRes.status !== 200) {
    const createRes = await fetch(`${mmUrl}/api/v4/users`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: `${username}@acme.local`, username, password })
    });
    if (createRes.status === 201) {
      loginRes = await fetch(`${mmUrl}/api/v4/users/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ login_id: username, password })
      });
    } else {
      return {
        seeded: false,
        reason: `Mattermost at ${mmUrl} already initialized with an existing account (HTTP ${createRes.status}); skipped non-destructively.`
      };
    }
  }
  if (loginRes.status !== 200) {
    return { seeded: false, reason: `Mattermost login returned HTTP ${loginRes.status}` };
  }

  const sessionToken = loginRes.headers.get('token');
  const user = await loginRes.json();

  let pat = sessionToken;
  const patRes = await fetch(`${mmUrl}/api/v4/users/${user.id}/tokens`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${sessionToken}` },
    body: JSON.stringify({ description: 'wn-linkage-' + Date.now() })
  });
  if (patRes.status === 200) {
    const patObj = await patRes.json();
    if (patObj?.token) pat = patObj.token;
  }

  const teamRes = await fetch(`${mmUrl}/api/v4/teams`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${pat}` },
    body: JSON.stringify({ name: 'worknerve-linkage', display_name: 'WorkNerve Linkage', type: 'O' })
  });
  let team = await teamRes.json();
  if (teamRes.status !== 201) {
    const ex = await fetch(`${mmUrl}/api/v4/teams/name/worknerve-linkage`, { headers: { authorization: `Bearer ${pat}` } });
    team = await ex.json();
  }

  const chRes = await fetch(`${mmUrl}/api/v4/channels`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${pat}` },
    body: JSON.stringify({ team_id: team.id, name: 'pay-delivery', display_name: 'Pay Delivery', type: 'O' })
  });
  let ch = await chRes.json();
  if (chRes.status !== 201) {
    const ex = await fetch(`${mmUrl}/api/v4/teams/${team.id}/channels/name/pay-delivery`, { headers: { authorization: `Bearer ${pat}` } });
    ch = await ex.json();
  }

  const existingPostsRes = await fetch(`${mmUrl}/api/v4/channels/${ch.id}/posts`, {
    headers: { authorization: `Bearer ${pat}` }
  });
  const existingPosts = await existingPostsRes.json();
  const existingMsgs = new Set(
    Object.values(existingPosts?.posts ?? {}).map(p => String(p?.message ?? ''))
  );
  let createdPosts = 0;
  for (const message of dataset.mattermostPosts) {
    if (existingMsgs.has(message)) continue;
    const pRes = await fetch(`${mmUrl}/api/v4/posts`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${pat}` },
      body: JSON.stringify({ channel_id: ch.id, message })
    });
    if (pRes.status === 201) createdPosts += 1;
  }

  return {
    seeded: true,
    pat,
    sessionCookie: `MMAUTHTOKEN=${sessionToken}`,
    teamName: team.name,
    channelId: ch.id,
    channelName: ch.name,
    createdPosts,
    totalPosts: existingMsgs.size + createdPosts
  };
}

async function seedDockerJenkins(jenkinsUrl, gitlabSeed) {
  const ping = await fetch(`${jenkinsUrl}/api/json`, { signal: AbortSignal.timeout(8000) });
  if (ping.status !== 200) throw new Error(`Jenkins not ready at ${jenkinsUrl} (status=${ping.status})`);

  const crumbRes = await fetch(`${jenkinsUrl}/crumbIssuer/api/json`);
  const setCookie = crumbRes.headers.get('set-cookie')?.split(';')[0] ?? '';
  const crumbData = crumbRes.status === 200 ? await crumbRes.json() : null;
  const csrfHeaders = {
    ...(setCookie ? { cookie: setCookie } : {}),
    ...(crumbData ? { [crumbData.crumbRequestField]: crumbData.crumb } : {})
  };

  const makeJobXml = (desc, shellCmd) => `<?xml version='1.1' encoding='UTF-8'?>
<project>
  <description>${desc}</description>
  <properties>
    <hudson.model.ParametersDefinitionProperty>
      <parameterDefinitions>
        <hudson.model.StringParameterDefinition><name>GIT_BRANCH</name><defaultValue>main</defaultValue></hudson.model.StringParameterDefinition>
        <hudson.model.StringParameterDefinition><name>GIT_COMMIT</name><defaultValue>0000000</defaultValue></hudson.model.StringParameterDefinition>
        <hudson.model.StringParameterDefinition><name>FORCE_FAIL</name><defaultValue>false</defaultValue></hudson.model.StringParameterDefinition>
        <hudson.model.StringParameterDefinition><name>DEPLOY_SECRET_TOKEN</name><defaultValue>redacted</defaultValue></hudson.model.StringParameterDefinition>
      </parameterDefinitions>
    </hudson.model.ParametersDefinitionProperty>
  </properties>
  <builders>
    <hudson.tasks.Shell><command>${shellCmd}</command></hudson.tasks.Shell>
  </builders>
</project>`;

  const shellScript = 'echo "Building $GIT_BRANCH @ $GIT_COMMIT"; if [ "$FORCE_FAIL" = "true" ]; then echo "Simulated SIT QA test failure"; exit 1; fi';

  for (const jobName of ['pay-sit', 'pay-prod']) {
    await fetch(`${jenkinsUrl}/createItem?name=${jobName}`, {
      method: 'POST',
      headers: { 'content-type': 'application/xml', ...csrfHeaders },
      body: makeJobXml(`WorkNerve Linkage ${jobName}`, shellScript)
    });
  }

  const req501 = gitlabSeed.branches.find(b => b.name === 'feat/REQ-501-reconcile');
  const req502 = gitlabSeed.branches.find(b => b.name === 'feat/REQ-502-risk-engine');
  const req505 = gitlabSeed.branches.find(b => b.name === 'feat/REQ-505-async-export');

  async function triggerAndWait(jobName, branch, commitSha, forceFail) {
    const beforeRes = await fetch(`${jenkinsUrl}/job/${jobName}/api/json?tree=builds[number]`);
    const beforeData = beforeRes.status === 200 ? await beforeRes.json() : { builds: [] };
    const prevMax = Math.max(0, ...(beforeData.builds ?? []).map(b => Number(b.number) || 0));

    const url = `${jenkinsUrl}/job/${jobName}/buildWithParameters?GIT_BRANCH=${encodeURIComponent(branch)}&GIT_COMMIT=${encodeURIComponent(commitSha)}&FORCE_FAIL=${forceFail ? 'true' : 'false'}&DEPLOY_SECRET_TOKEN=demo-secret-redacted`;
    const trig = await fetch(url, { method: 'POST', headers: csrfHeaders });
    if (trig.status < 200 || trig.status >= 400) throw new Error(`Jenkins trigger ${jobName} failed (${trig.status})`);

    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline) {
      const r = await fetch(`${jenkinsUrl}/job/${jobName}/api/json?tree=builds[number,building,result]`);
      if (r.status === 200) {
        const j = await r.json();
        const done = (j.builds ?? []).find(b => Number(b.number) > prevMax && b.building === false);
        if (done) return { jobName, buildNumber: done.number, result: done.result, branch, commitSha };
      }
      await new Promise(res => setTimeout(res, 1200));
    }
    throw new Error(`Timed out waiting for Jenkins build ${jobName}`);
  }

  const builds = [];
  if (req501?.commitSha) {
    builds.push(await triggerAndWait('pay-sit', req501.name, req501.commitSha, false));
    builds.push(await triggerAndWait('pay-prod', req501.name, req501.commitSha, false));
  }
  if (req502?.commitSha) {
    builds.push(await triggerAndWait('pay-sit', req502.name, req502.commitSha, true)); // Failing SIT build!
  }
  if (req505?.commitSha) {
    builds.push(await triggerAndWait('pay-prod', req505.name, req505.commitSha, false));
  }

  return { jobs: ['pay-sit', 'pay-prod'], builds };
}

function startLinkagePortalAndAuxiliaryServers(dataset) {
  const portalCookie = 'SID=linkage-portal-session-2026';
  const calToken = 'linkage-corp-cal-token-2026';

  const portalServer = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (req.method === 'POST' && url.pathname === '/api/req/query') {
      if (!String(req.headers.cookie ?? '').includes(portalCookie)) {
        res.writeHead(401).end(JSON.stringify({ code: 401 }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        code: 0,
        items: dataset.requirements,
        hasMore: false,
        total: dataset.requirements.length
      }));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/todo/list') {
      if (!String(req.headers.cookie ?? '').includes(portalCookie)) {
        res.writeHead(401).end(JSON.stringify({ code: 401 }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        code: 0,
        items: dataset.todos,
        hasMore: false,
        total: dataset.todos.length
      }));
      return;
    }
    res.writeHead(404).end();
  });

  const confluenceServer = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname === '/rest/api/space') {
      res.writeHead(200, { 'content-type': 'application/json', 'x-confluence-version': '8.5.4' });
      res.end(JSON.stringify({ results: [{ key: 'PAY', name: 'Payment' }, { key: 'ARCH', name: 'Architecture' }] }));
      return;
    }
    if (url.pathname === '/rest/api/content') {
      res.writeHead(200, { 'content-type': 'application/json', 'x-confluence-version': '8.5.4' });
      res.end(JSON.stringify({
        results: dataset.confluencePages.map(p => ({
          id: p.id,
          type: 'page',
          status: p.status,
          title: p.title,
          space: { key: p.spaceKey, name: p.spaceKey },
          version: { number: p.version, when: p.when, by: { username: p.author } },
          _links: { webui: `/display/${p.spaceKey}/${p.id}` }
        })),
        _links: {}
      }));
      return;
    }
    res.writeHead(404).end();
  });

  const calendarServer = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname === '/public-holidays.ics') {
      res.writeHead(200, { 'content-type': 'text/calendar; charset=utf-8' });
      res.end(dataset.publicCalendarIcs);
      return;
    }
    if (url.pathname === '/enterprise-freeze.ics') {
      if (req.headers.authorization !== `Bearer ${calToken}`) {
        res.writeHead(401).end();
        return;
      }
      res.writeHead(200, { 'content-type': 'text/calendar; charset=utf-8' });
      res.end(dataset.enterpriseCalendarIcs);
      return;
    }
    res.writeHead(404).end();
  });

  return { portalServer, confluenceServer, calendarServer, portalCookie, calToken };
}

async function hydrateDshState({ stateDir, endpointsPath, manifestPath, digest, credentials }) {
  const launcher = spawn(process.execPath, [
    cliScript, 'start-dsh', '--state', stateDir, '--endpoints', endpointsPath, '--subject', 'zhou', '--machine-json'
  ], { cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: process.env });

  const exited = new Promise(r => launcher.once('close', code => r(code)));
  let stderr = '';
  launcher.stderr.setEncoding('utf8').on('data', d => { stderr += d; });
  const listeners = new Set();
  let buf = '';
  await new Promise((resolvePromise, rejectPromise) => {
    const timer = setTimeout(() => rejectPromise(new Error(`DSH boot timeout: ${stderr}`)), 45_000);
    launcher.stdout.setEncoding('utf8').on('data', chunk => {
      buf += chunk;
      let idx;
      while ((idx = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, idx).replace(/\r$/, '');
        buf = buf.slice(idx + 1);
        if (/^WorkNerve 企业工作坊 URL:/.test(line)) { clearTimeout(timer); resolvePromise(); }
        for (const fn of [...listeners]) fn(line);
      }
    });
    launcher.once('close', code => { clearTimeout(timer); rejectPromise(new Error(`DSH exited early (${code}): ${stderr}`)); });
  });

  const sendOp = cmd => new Promise((resolvePromise, rejectPromise) => {
    const timer = setTimeout(() => { listeners.delete(onLine); rejectPromise(new Error(`Timeout: ${cmd}`)); }, 45_000);
    function onLine(line) {
      const m = line.match(/^Enterprise (\{.+\})$/);
      if (!m) return;
      clearTimeout(timer);
      listeners.delete(onLine);
      resolvePromise(JSON.parse(m[1]));
    }
    listeners.add(onLine);
    launcher.stdin.write(cmd + '\n');
  });

  try {
    const inst = await sendOp(`install "${manifestPath}" ${digest} maintainer-zhou`);
    if (!inst.ok) throw new Error(`install failed: ${JSON.stringify(inst)}`);
    await sendOp('grant zhou');
    for (const [sourceId, cred] of Object.entries(credentials)) {
      if (cred.mode === 'token') {
        await sendOp(`set-token zhou ${sourceId} ${cred.secret}`);
      } else if (cred.mode === 'browser-session') {
        await sendOp(`set-cookie zhou ${sourceId} "${cred.cookieHeader}" 2099-01-01T00:00:00Z`);
      }
    }
    const chk = await sendOp('check zhou');
    const sync = await sendOp('sync zhou');
    const graph = await sendOp('graph zhou');
    const layers = await sendOp('layers zhou');
    return { chk, sync, graph, layers };
  } finally {
    if (launcher.exitCode === null) launcher.stdin.end('q\n');
    await exited;
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const mode = takeArg(argv, '--mode', 'seed-docker');
  const outDir = resolve(takeArg(argv, '--out', defaultOutDir()));
  const stateDir = resolve(takeArg(argv, '--state', join(outDir, 'dsh-state')));
  const gitlabUrl = takeArg(argv, '--gitlab-url', 'http://127.0.0.1:8929');
  const gitlabContainer = takeArg(argv, '--gitlab-container', 'mattermost-local-test-gitlab-1');
  const mmUrl = takeArg(argv, '--mm-url', 'http://127.0.0.1:8065');
  const jenkinsUrl = takeArg(argv, '--jenkins-url', 'http://127.0.0.1:18080');
  const hydrateState = hasFlag(argv, '--hydrate-dsh');

  const dataset = createWorkbenchLinkageDataset();
  await mkdir(outDir, { recursive: true });

  if (mode !== 'seed-docker') {
    throw new Error(`Unsupported --mode "${mode}". Use --mode seed-docker`);
  }

  const gitlabSeed = await seedDockerGitLab(gitlabUrl, gitlabContainer, dataset);
  const mmSeed = await seedDockerMattermost(mmUrl, dataset);
  let jenkinsSeed = null;
  try {
    const jkPing = await fetch(`${jenkinsUrl}/api/json`, { signal: AbortSignal.timeout(4000) });
    if (jkPing.status === 200) {
      jenkinsSeed = await seedDockerJenkins(jenkinsUrl, gitlabSeed);
    }
  } catch {
    jenkinsSeed = null;
  }

  // Start ephemeral auxiliary servers (Self-built Portal, Confluence, iCalendar) if hydrating SQLite/WAL state now!
  const aux = startLinkagePortalAndAuxiliaryServers(dataset);
  const [pPortal, pConf, pCal] = await Promise.all([
    listen(aux.portalServer),
    listen(aux.confluenceServer),
    listen(aux.calendarServer)
  ]);

  try {
    const plugins = [
      { pluginId: 'enterprise.linkage.portal', pluginVersion: '1.0.0' },
      { pluginId: 'public.gitlab', pluginVersion: '1.0.0' },
      { pluginId: 'public.confluence', pluginVersion: '1.0.0' },
      { pluginId: 'public.ical', pluginVersion: '1.0.0' },
      ...(jenkinsSeed ? [{ pluginId: 'public.jenkins', pluginVersion: '1.0.0' }] : []),
      ...(mmSeed.seeded ? [{ pluginId: 'public.mattermost', pluginVersion: '1.0.0' }] : [])
    ];

    const topology = [
      {
        instanceId: 'inst-linkage-portal',
        sourceInstanceId: 'linkage-portal',
        pluginId: 'enterprise.linkage.portal',
        pluginVersion: '1.0.0',
        label: '模拟自研需求与独立待办平台（6 需求 / 6 待办）',
        targetPlatformVersion: 'portal-1.0',
        authMode: 'browser-session',
        allowedHosts: [pPortal.host],
        allowedOperations: ['portal.req.query', 'portal.todo.list'],
        scopeConfig: {}
      },
      {
        instanceId: 'inst-linkage-gitlab',
        sourceInstanceId: 'linkage-gitlab',
        pluginId: 'public.gitlab',
        pluginVersion: '1.0.0',
        label: '本机 Docker GitLab CE (pay-workbench-demo)',
        targetPlatformVersion: 'gitlab-19.6',
        authMode: 'token',
        allowedHosts: [new URL(gitlabUrl).host],
        allowedOperations: ['gitlab.version.read', 'gitlab.branches.list', 'gitlab.merge_requests.list', 'gitlab.commits.list'],
        scopeConfig: { project: gitlabSeed.projectPath }
      },
      ...(jenkinsSeed ? [
        {
          instanceId: 'inst-linkage-jk-sit',
          sourceInstanceId: 'linkage-jenkins-sit',
          pluginId: 'public.jenkins',
          pluginVersion: '1.0.0',
          label: '本机 Docker Jenkins SIT (pay-sit)',
          environment: 'sit',
          targetPlatformVersion: 'jenkins-2.580',
          authMode: 'public',
          allowedHosts: [new URL(jenkinsUrl).host],
          allowedOperations: ['jenkins.info.read', 'jenkins.job.builds.list'],
          scopeConfig: { job: 'pay-sit' }
        },
        {
          instanceId: 'inst-linkage-jk-prod',
          sourceInstanceId: 'linkage-jenkins-prod',
          pluginId: 'public.jenkins',
          pluginVersion: '1.0.0',
          label: '本机 Docker Jenkins PROD (pay-prod)',
          environment: 'prod',
          targetPlatformVersion: 'jenkins-2.580',
          authMode: 'public',
          allowedHosts: [new URL(jenkinsUrl).host],
          allowedOperations: ['jenkins.info.read', 'jenkins.job.builds.list'],
          scopeConfig: { job: 'pay-prod' }
        }
      ] : []),
      ...(mmSeed.seeded ? [
        {
          instanceId: 'inst-linkage-mm',
          sourceInstanceId: 'linkage-mattermost',
          pluginId: 'public.mattermost',
          pluginVersion: '1.0.0',
          label: '本机 Docker Mattermost (pay-delivery)',
          targetPlatformVersion: 'mattermost-9.5',
          authMode: 'token',
          allowedHosts: [new URL(mmUrl).host],
          allowedOperations: ['mattermost.system.ping', 'mattermost.user.me', 'mattermost.channel.posts.list'],
          scopeConfig: { channelId: mmSeed.channelId, perPage: 20 }
        }
      ] : []),
      {
        instanceId: 'inst-linkage-confluence',
        sourceInstanceId: 'linkage-confluence',
        pluginId: 'public.confluence',
        pluginVersion: '1.0.0',
        label: '模拟 Confluence 架构与需求文档',
        targetPlatformVersion: 'confluence-8.5',
        authMode: 'public',
        allowedHosts: [pConf.host],
        allowedOperations: ['confluence.spaces.list', 'confluence.content.list'],
        scopeConfig: { limit: 10 }
      },
      {
        instanceId: 'inst-linkage-cal-pub',
        sourceInstanceId: 'linkage-cal-public',
        pluginId: 'public.ical',
        pluginVersion: '1.0.0',
        label: '国家法定节假日',
        authMode: 'public',
        allowedHosts: [pCal.host],
        allowedOperations: ['calendar.feed.read'],
        scopeConfig: { calendarRole: 'public-statutory', from: '2026-12-01', through: '2027-01-31', businessTimeZone: 'Asia/Shanghai' }
      },
      {
        instanceId: 'inst-linkage-cal-corp',
        sourceInstanceId: 'linkage-cal-enterprise',
        pluginId: 'public.ical',
        pluginVersion: '1.0.0',
        label: '企业年末封网日历 (12-29~12-31)',
        authMode: 'token',
        allowedHosts: [pCal.host],
        allowedOperations: ['calendar.feed.read'],
        scopeConfig: { calendarRole: 'enterprise-freeze', from: '2026-12-01', through: '2027-01-31', businessTimeZone: 'Asia/Shanghai' }
      }
    ];

    const manifest = {
      formatVersion: '1',
      packageId: 'enterprise.worknerve.linkage',
      packageVersion: '1.0.0',
      scope: 'enterprise',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      plugins,
      topology,
      semantics: dataset.standardRulesAndSemantics.semantics,
      correlationRules: dataset.standardRulesAndSemantics.correlationRules,
      identityRules: [],
      standards: dataset.standardRulesAndSemantics.standards,
      calendarPolicy: dataset.standardRulesAndSemantics.calendarPolicy,
      authorities: dataset.standardRulesAndSemantics.authorities,
      consumptionHints: [],
      layers: dataset.standardRulesAndSemantics.layers,
      fixtures: [],
      evidenceRefs: ['workbench-linkage-seed']
    };

    const valid = validateAssetPackageManifest(manifest);
    if (!valid.ok) throw new Error(`Invalid linkage manifest: ${valid.reason} ${valid.path ?? ''}`);
    const digest = await computeManifestDigest(manifest);

    const manifestPath = join(outDir, 'manifest.json');
    const digestPath = join(outDir, 'digest.sha256');
    const endpointsPath = join(outDir, 'endpoints.json');
    const summaryPath = join(outDir, 'linkage-summary.json');

    await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
    await writeFile(digestPath, digest + '\n', 'utf8');
    await writeFile(endpointsPath, JSON.stringify({
      instances: {
        'linkage-portal': { baseUrl: pPortal.baseUrl, pluginId: 'enterprise.linkage.portal' },
        'linkage-gitlab': { baseUrl: gitlabUrl, pluginId: 'public.gitlab', tokenHeader: 'private-token' },
        ...(jenkinsSeed ? {
          'linkage-jenkins-sit': { baseUrl: jenkinsUrl, pluginId: 'public.jenkins' },
          'linkage-jenkins-prod': { baseUrl: jenkinsUrl, pluginId: 'public.jenkins' }
        } : {}),
        ...(mmSeed.seeded ? {
          'linkage-mattermost': { baseUrl: mmUrl, pluginId: 'public.mattermost', tokenHeader: 'bearer' }
        } : {}),
        'linkage-confluence': { baseUrl: pConf.baseUrl, pluginId: 'public.confluence' },
        'linkage-cal-public': { baseUrl: pCal.baseUrl, pluginId: 'public.ical', path: '/public-holidays.ics' },
        'linkage-cal-enterprise': { baseUrl: pCal.baseUrl, pluginId: 'public.ical', path: '/enterprise-freeze.ics', tokenHeader: 'bearer' }
      }
    }, null, 2) + '\n', 'utf8');

    let hydration = null;
    if (hydrateState) {
      const creds = {
        'linkage-portal': { mode: 'browser-session', cookieHeader: aux.portalCookie },
        'linkage-gitlab': { mode: 'token', secret: gitlabSeed.pat },
        'linkage-cal-enterprise': { mode: 'token', secret: aux.calToken },
        ...(mmSeed.seeded ? { 'linkage-mattermost': { mode: 'token', secret: mmSeed.pat } } : {})
      };
      const res = await hydrateDshState({
        stateDir,
        endpointsPath,
        manifestPath,
        digest,
        credentials: creds
      });
      const g = res.graph.data?.graph;
      const projectedLayers = res.layers?.data?.layers ?? [];
      hydration = {
        stateDir,
        checkAllOk: res.chk.data?.allOk === true,
        syncAllOk: res.sync.data?.allOk === true,
        counts: g ? {
          requirements: g.requirements.length,
          tasks: g.tasks.length,
          standaloneTasks: g.standaloneTasks.length,
          linkedTasks: g.linkedTasks.length,
          codeActivities: g.codeActivities.length,
          deliveryRecords: g.deliveryRecords.length,
          relations: g.relations.length,
          multiHopChains: g.multiHopChains.length,
          candidateAmbiguities: g.candidateAmbiguities.length,
          projectedLayers: projectedLayers.map(l => ({ layerId: l.layerId, title: l.title, scope: l.scope, itemCount: l.itemCount }))
        } : null
      };
    }

    const summary = {
      ok: true,
      outDir,
      manifestPath,
      digestPath,
      digest,
      endpointsPath,
      gitlab: {
        url: gitlabUrl,
        projectPath: gitlabSeed.projectPath,
        branches: gitlabSeed.branches.map(b => ({ name: b.name, sha: b.commitSha?.slice(0, 8), mrTitle: b.mrTitle }))
      },
      jenkins: jenkinsSeed ? {
        url: jenkinsUrl,
        jobs: jenkinsSeed.jobs,
        builds: jenkinsSeed.builds.map(b => ({ job: b.jobName, number: b.buildNumber, result: b.result, branch: b.branch }))
      } : { seeded: false, reason: `Jenkins not running at ${jenkinsUrl}` },
      mattermost: mmSeed.seeded ? {
        url: mmUrl,
        teamName: mmSeed.teamName,
        channelName: mmSeed.channelName,
        channelId: mmSeed.channelId,
        totalPosts: mmSeed.totalPosts
      } : mmSeed,
      hydration
    };
    await writeFile(summaryPath, JSON.stringify(summary, null, 2) + '\n', 'utf8');
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await Promise.all([
      closeServer(aux.portalServer),
      closeServer(aux.confluenceServer),
      closeServer(aux.calendarServer)
    ]);
  }
}

await main();
