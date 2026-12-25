import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  computeManifestDigest,
  createConfluencePlugin,
  createGitLabPlugin,
  createJenkinsPlugin
} from '../../packages/worknerve/src/index.ts';
import { runCdpBrowserProbe } from '../../packages/dsh-plugin/src/backend/cdp-browser-probe.ts';
import {
  createEnterpriseWorkshopHost,
  enterpriseBasePath
} from '../../packages/dsh-plugin/src/backend/enterprise-workshop-host.ts';

function listenLocal(handler) {
  const server = createServer(handler);
  return new Promise((resolvePromise, rejectPromise) => {
    server.once('error', rejectPromise);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      assert.ok(addr && typeof addr === 'object');
      resolvePromise({
        server,
        port: addr.port,
        close: () => new Promise(r => server.close(() => r()))
      });
    });
  });
}

async function getClosedPort() {
  const srv = await listenLocal((_req, res) => res.end());
  const { port } = srv;
  await srv.close();
  return port;
}

function createMockHostHarness(tempRoot, options = {}) {
  const dataDir = join(tempRoot, 'state');
  const skillsDir = join(tempRoot, 'skills');
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(skillsDir, { recursive: true });

  const routes = new Map();
  const disposers = [];
  const logs = [];
  const ipcListeners = new Set();

  const ipc = {
    connected: () => true,
    onMessage: fn => ipcListeners.add(fn),
    offMessage: fn => ipcListeners.delete(fn),
    send: () => {}
  };

  const ctx = {
    effect(fn) {
      const cleanup = fn();
      if (typeof cleanup === 'function') disposers.push(cleanup);
    },
    provide() {},
    inject() {},
    connection: {
      admit() {
        return { peer: { principal: { kind: 'owner', id: 'owner-test' } } };
      }
    },
    webServer: {
      register(spec) {
        routes.set(spec.path, spec.handler);
        return () => routes.delete(spec.path);
      }
    },
    tools: { register() {} },
    llm: { listProviders: () => [], registerAdapter() {} }
  };

  const host = createEnterpriseWorkshopHost({
    businessDbPath: join(dataDir, 'enterprise-adapter.sqlite'),
    credentialDbPath: join(dataDir, 'personal-credentials.sqlite'),
    skillsDir,
    defaultSubject: options.defaultSubject ?? 'alice',
    llmMode: 'live',
    syncIntervalSec: 0,
    plugins: [
      createGitLabPlugin(),
      createJenkinsPlugin(),
      createConfluencePlugin()
    ],
    ipc,
    log: line => logs.push(String(line))
  });

  async function requestJson(method, pathWithQuery, body, extraHeaders = {}) {
    const parsed = new URL(pathWithQuery, 'http://127.0.0.1:43110');
    const handler = routes.get(parsed.pathname);
    assert.ok(handler, `Expected registered route for ${parsed.pathname}`);

    const payloadBuf = body !== undefined ? Buffer.from(JSON.stringify(body), 'utf8') : undefined;
    const req = {
      method,
      url: `${parsed.pathname}${parsed.search}`,
      headers: {
        host: '127.0.0.1:43110',
        origin: 'http://127.0.0.1:43110',
        'sec-fetch-site': 'same-origin',
        ...(method === 'POST' || method === 'DELETE' ? { 'x-worknerve-owner-action': '1' } : {}),
        ...(payloadBuf ? { 'content-type': 'application/json' } : {}),
        ...extraHeaders
      },
      async *[Symbol.asyncIterator]() {
        if (payloadBuf) yield payloadBuf;
      }
    };

    let statusCode = 200;
    let rawBody = '';
    const res = {
      destroyed: false,
      writableEnded: false,
      writeHead(code) {
        statusCode = code;
      },
      write(chunk) {
        rawBody += String(chunk);
      },
      end(chunk) {
        if (chunk !== undefined) rawBody += String(chunk);
        this.writableEnded = true;
      },
      once() {}
    };

    await handler(req, res);
    return {
      status: statusCode,
      rawText: rawBody,
      json: rawBody ? JSON.parse(rawBody) : null
    };
  }

  return {
    dataDir,
    logs,
    async start() {
      const bridge = await host.apply(ctx, { suppressReadyLog: true });
      return {
        bridge,
        requestJson,
        async dispose() {
          for (const dispose of disposers.splice(0).reverse()) {
            try { dispose(); } catch { /* ignore */ }
          }
        }
      };
    }
  };
}

function buildTestManifest(topology) {
  const pluginMap = new Map();
  for (const inst of topology) {
    pluginMap.set(`${inst.pluginId}@${inst.pluginVersion}`, {
      pluginId: inst.pluginId,
      pluginVersion: inst.pluginVersion
    });
  }
  return {
    formatVersion: '1',
    packageId: 'enterprise.acme.low-friction-test',
    packageVersion: '1.0.0',
    scope: 'enterprise',
    protocolVersion: '1.0.0-rc.2',
    sdkVersion: '1.0.0-draft',
    plugins: [...pluginMap.values()],
    topology,
    semantics: [],
    correlationRules: [],
    identityRules: [],
    standards: [],
    authorities: [],
    consumptionHints: [],
    fixtures: [],
    evidenceRefs: ['low-friction-unit-test']
  };
}

test('Fast Reachability Pre-Check marks HTTP 401 service reachable, marks closed port unreachable, and caches with ?fresh=1 bypass', async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'wn-reachability-test-'));
  const authProtectedServer = await listenLocal((_req, res) => {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'authentication required' }));
  });
  const closedPort = await getClosedPort();

  const harness = createMockHostHarness(tempRoot);
  const { bridge, requestJson, dispose } = await harness.start();

  try {
    const manifest = buildTestManifest([
      {
        instanceId: 'gitlab-up-401',
        sourceInstanceId: 'gitlab-up-401',
        pluginId: 'public.gitlab',
        pluginVersion: '1.0.0',
        label: '内网 GitLab (401 在线)',
        authMode: 'token',
        allowedHosts: [`127.0.0.1:${authProtectedServer.port}`],
        allowedOperations: ['gitlab.version.read'],
        scopeConfig: { baseUrl: `http://127.0.0.1:${authProtectedServer.port}` }
      },
      {
        instanceId: 'portal-down',
        sourceInstanceId: 'portal-down',
        pluginId: 'enterprise.acme.portal',
        pluginVersion: '1.0.0',
        label: '离线内网门户',
        authMode: 'browser-session',
        allowedHosts: [`127.0.0.1:${closedPort}`],
        allowedOperations: ['portal.req.query'],
        scopeConfig: { baseUrl: `http://127.0.0.1:${closedPort}` }
      }
    ]);
    const digest = await computeManifestDigest(manifest);
    const manifestPath = join(tempRoot, 'candidate-manifest.json');
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

    bridge.grantSubject('alice');
    const approveRes = await requestJson('POST', `${enterpriseBasePath}/approve-package`, {
      manifestPath,
      approvedDigest: digest,
      approvedBy: 'owner:alice',
      packageAsPlugin: false,
      registerInProfile: false
    });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.json.ok, true);

    // 1. Direct GET /reachability
    const reachRes = await requestJson('GET', `${enterpriseBasePath}/reachability`);
    assert.equal(reachRes.status, 200);
    assert.equal(reachRes.json.ok, true);

    const upEntry = reachRes.json.reachability['gitlab-up-401'];
    const downEntry = reachRes.json.reachability['portal-down'];
    assert.ok(upEntry, 'Expected reachability entry for gitlab-up-401');
    assert.equal(upEntry.reachable, true, 'HTTP 401 proves the service IS running and reachable');
    assert.equal(upEntry.statusCode, 401);
    assert.equal(upEntry.endpoint, `http://127.0.0.1:${authProtectedServer.port}`);

    assert.ok(downEntry, 'Expected reachability entry for portal-down');
    assert.equal(downEntry.reachable, false);
    assert.ok(
      downEntry.reason?.includes('服务未启动或不可达') && downEntry.reason?.includes(`127.0.0.1:${closedPort}`),
      `Expected Chinese unreachable reason with host, got: ${downEntry.reason}`
    );

    // 2. Included directly in GET /capabilities alongside canRollback
    const capRes = await requestJson('GET', `${enterpriseBasePath}/capabilities`);
    assert.equal(capRes.status, 200);
    assert.equal(capRes.json.ok, true);
    assert.equal(capRes.json.canRollback, false);
    assert.equal(capRes.json.reachability['gitlab-up-401'].reachable, true);
    assert.equal(capRes.json.reachability['portal-down'].reachable, false);

    // 3. Stop the 401 server: cached GET /reachability returns cached true within 15s TTL, while ?fresh=1 forces re-probe
    await authProtectedServer.close();
    const cachedRes = await requestJson('GET', `${enterpriseBasePath}/reachability`);
    assert.equal(cachedRes.json.reachability['gitlab-up-401'].reachable, true, 'Expected 15s TTL cached reachability');

    const freshRes = await requestJson('GET', `${enterpriseBasePath}/reachability?fresh=1`);
    assert.equal(freshRes.json.reachability['gitlab-up-401'].reachable, false, 'Expected ?fresh=1 to bypass cache');
    assert.ok(freshRes.json.reachability['gitlab-up-401'].reason?.includes('服务未启动或不可达'));
  } finally {
    await authProtectedServer.close().catch(() => {});
    await dispose();
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('Persistent per-subject browser profile reuses SSO cookies across two runCdpBrowserProbe calls and atomically deletes on leaveSpace/revokeSubject', async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'wn-persistent-profile-'));
  let loginPageHits = 0;
  let silentRefreshHits = 0;

  const ssoServer = await listenLocal((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const cookieHdr = req.headers.cookie || '';

    if (reqUrl.pathname === '/sso-login') {
      loginPageHits += 1;
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Set-Cookie': 'ACME_IDP_PERSIST=idp-ticket-persisted-9001; Path=/; Max-Age=3600; HttpOnly'
      });
      res.end('<!doctype html><html><head><title>SSO Logged In</title></head><body>OK</body></html>');
      return;
    }

    if (reqUrl.pathname === '/app-silent-refresh') {
      if (cookieHdr.includes('ACME_IDP_PERSIST=idp-ticket-persisted-9001')) {
        silentRefreshHits += 1;
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Set-Cookie': 'ACME_APP_SID=silently-minted-session-9002; Path=/; Max-Age=3600; HttpOnly'
        });
        res.end('<!doctype html><html><head><title>Silent Refresh Success</title></head><body>Refreshed</body></html>');
        return;
      }
      res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><html><head><title>Unauthorized</title></head><body>Login Required</body></html>');
      return;
    }

    res.writeHead(404).end();
  });

  const harness = createMockHostHarness(tempRoot, { defaultSubject: 'alice' });
  const { bridge, requestJson, dispose } = await harness.start();
  const aliceProfileDir = join(harness.dataDir, 'browser-profiles', 'alice');
  const bobProfileDir = join(harness.dataDir, 'browser-profiles', 'bob');

  try {
    // 1st CDP call: logs in on /sso-login and persists cookie in aliceProfileDir
    const firstProbe = await runCdpBrowserProbe({
      url: `http://127.0.0.1:${ssoServer.port}/sso-login`,
      mode: 'headless-explore',
      timeoutMs: 25_000,
      persistentProfileDir: aliceProfileDir
    });
    assert.equal(firstProbe.ok, true, `1st probe failed: ${firstProbe.error}`);
    assert.equal(loginPageHits, 1);
    assert.ok(firstProbe.capturedCookieHeader?.includes('ACME_IDP_PERSIST=idp-ticket-persisted-9001'));
    assert.equal(existsSync(aliceProfileDir), true, 'Persistent profile dir must NOT be deleted after 1st probe');

    // 2nd CDP call (headless silent refresh): visits /app-silent-refresh WITHOUT hitting /sso-login!
    const secondProbe = await runCdpBrowserProbe({
      url: `http://127.0.0.1:${ssoServer.port}/app-silent-refresh`,
      mode: 'headless-explore',
      timeoutMs: 25_000,
      persistentProfileDir: aliceProfileDir
    });
    assert.equal(secondProbe.ok, true, `2nd probe failed: ${secondProbe.error}`);
    assert.equal(loginPageHits, 1, '2nd probe must reuse persistent SSO cookie without re-logging');
    assert.equal(silentRefreshHits, 1, 'Server must receive persisted IdP cookie on 2nd launch');
    assert.ok(secondProbe.capturedCookieHeader?.includes('ACME_IDP_PERSIST=idp-ticket-persisted-9001'));
    assert.ok(secondProbe.capturedCookieHeader?.includes('ACME_APP_SID=silently-minted-session-9002'));

    // 3rd check: Host-level Silent Headless Refresh via /owner/renew-cookie (even when headed: true!)
    const ssoManifest = buildTestManifest([
      {
        instanceId: 'sso-portal',
        sourceInstanceId: 'sso-portal',
        pluginId: 'enterprise.acme.sso-portal',
        pluginVersion: '1.0.0',
        label: 'ACME SSO Portal',
        authMode: 'browser-session',
        allowedHosts: [`127.0.0.1:${ssoServer.port}`],
        allowedOperations: ['portal.req.query'],
        scopeConfig: { baseUrl: `http://127.0.0.1:${ssoServer.port}` }
      }
    ]);
    const ssoDigest = await computeManifestDigest(ssoManifest);
    const ssoManifestPath = join(tempRoot, 'sso-manifest.json');
    writeFileSync(ssoManifestPath, JSON.stringify(ssoManifest, null, 2), 'utf8');
    bridge.grantSubject('alice');
    await requestJson('POST', `${enterpriseBasePath}/approve-package`, {
      manifestPath: ssoManifestPath,
      approvedDigest: ssoDigest,
      approvedBy: 'owner:alice',
      packageAsPlugin: false,
      registerInProfile: false
    });

    const silentRenewRes = await requestJson(
      'POST',
      `${enterpriseBasePath}/owner/renew-cookie`,
      {
        sourceInstanceId: 'sso-portal',
        url: `http://127.0.0.1:${ssoServer.port}/app-silent-refresh`,
        headed: true
      },
      { 'x-worknerve-owner-action': '1' }
    );
    assert.equal(silentRenewRes.status, 200);
    assert.equal(silentRenewRes.json.ok, true);
    assert.equal(silentRenewRes.json.data.mode, 'silent-headless-refresh', 'Existing profile must renew silently in headless mode without popping up headed window');
    assert.equal(silentRenewRes.json.data.silentRefresh, true);
    assert.equal(loginPageHits, 1, 'Silent headless refresh must not re-hit login page');
    assert.equal(silentRefreshHits, 2);

    // Verify atomic profile deletion on leaveSpace('alice') and revokeSubject('bob')
    mkdirSync(bobProfileDir, { recursive: true });
    writeFileSync(join(bobProfileDir, 'Preferences'), '{}', 'utf8');
    assert.equal(existsSync(bobProfileDir), true);

    const leaveRes = await requestJson('POST', `${enterpriseBasePath}/leave-space`, { subject: 'alice' });
    assert.equal(leaveRes.status, 200);
    assert.equal(existsSync(aliceProfileDir), false, 'alice persistent browser profile must be atomically deleted on leaveSpace');

    bridge.grantSubject('bob');
    bridge.revokeSubject('bob');
    assert.equal(existsSync(bobProfileDir), false, 'bob persistent browser profile must be atomically deleted on revokeSubject');
  } finally {
    await ssoServer.close();
    await dispose();
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('Multi-host SSO chaining (additionalUrls) captures isolated cookies for 2 portals in ONE browser launch', async () => {
  let portalAHits = 0;
  let portalBHits = 0;

  const portalA = await listenLocal((_req, res) => {
    portalAHits += 1;
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Set-Cookie': 'PORTAL_A_SESSION=alpha-sso-cookie-111; Path=/; Max-Age=3600; HttpOnly'
    });
    res.end('<!doctype html><html><head><title>Portal A</title></head><body>Portal A</body></html>');
  });

  const portalB = await listenLocal((_req, res) => {
    portalBHits += 1;
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Set-Cookie': 'PORTAL_B_SESSION=beta-sso-cookie-222; Path=/; Max-Age=3600; HttpOnly'
    });
    res.end('<!doctype html><html><head><title>Portal B</title></head><body>Portal B</body></html>');
  });

  try {
    // Use localhost:<portA> and 127.0.0.1:<portB> as two distinct hosts visited in ONE CDP session
    const hostA = `localhost:${portalA.port}`;
    const hostB = `127.0.0.1:${portalB.port}`;

    const chained = await runCdpBrowserProbe({
      url: `http://${hostA}/`,
      additionalUrls: [`http://${hostB}/`],
      mode: 'headless-explore',
      timeoutMs: 25_000
    });

    assert.equal(chained.ok, true, `Chained CDP probe failed: ${chained.error}`);
    assert.ok(portalAHits >= 1, 'Expected primary portal A to be visited');
    assert.ok(portalBHits >= 1, 'Expected chained additional portal B to be visited in the same session');
    assert.ok(chained.capturedCookiesByHost, 'Expected capturedCookiesByHost map');

    const cookiesA = chained.capturedCookiesByHost[hostA];
    const cookiesB = chained.capturedCookiesByHost[hostB];
    assert.ok(cookiesA, `Expected captured cookies for ${hostA}`);
    assert.ok(cookiesB, `Expected captured cookies for ${hostB}`);
    assert.ok(cookiesA.cookieHeader.includes('PORTAL_A_SESSION=alpha-sso-cookie-111'));
    assert.ok(!cookiesA.cookieHeader.includes('PORTAL_B_SESSION'), 'Host A cookies must remain cleanly scoped to host A');
    assert.ok(cookiesB.cookieHeader.includes('PORTAL_B_SESSION=beta-sso-cookie-222'));
    assert.ok(!cookiesB.cookieHeader.includes('PORTAL_A_SESSION'), 'Host B cookies must remain cleanly scoped to host B');
  } finally {
    await portalA.close();
    await portalB.close();
  }
});

test('Scoped local env credential auto-detection and one-click connect-batch store credentials with ZERO secret echo', async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'wn-local-auth-batch-'));
  const canaryGitLabSecret = 'glpat-canary-zero-echo-secret-847291';
  const canaryJenkinsSecret = 'jk-canary-token-zero-echo-592014';
  const canaryPortalACookie = 'SSO_PORTAL_A_SECRET_991122';
  const canaryPortalBCookie = 'SSO_PORTAL_B_SECRET_334455';

  let gitlabAuthedCheckSeen = false;
  const mockGitLab = await listenLocal((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    if (reqUrl.pathname === '/api/v4/version') {
      if (req.headers['private-token'] === canaryGitLabSecret) {
        gitlabAuthedCheckSeen = true;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ version: '17.4.0-ee', revision: 'abc1234' }));
        return;
      }
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: '401 Unauthorized' }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('[]');
  });

  let jenkinsAuthedCheckSeen = false;
  const mockJenkins = await listenLocal((req, res) => {
    const expectedBasic = `Basic ${Buffer.from(`ci-bot:${canaryJenkinsSecret}`, 'utf8').toString('base64')}`;
    if (req.headers.authorization === expectedBasic) {
      jenkinsAuthedCheckSeen = true;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ mode: 'NORMAL', jobs: [] }));
      return;
    }
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Unauthorized' }));
  });

  const mockConfluenceNeedsToken = await listenLocal((_req, res) => {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'Token required' }));
  });

  const mockPortalA = await listenLocal((_req, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Set-Cookie': `PA_SID=${canaryPortalACookie}; Path=/; Max-Age=3600; HttpOnly`
    });
    res.end('<!doctype html><html><head><title>Portal A SSO</title></head><body>OK</body></html>');
  });

  const mockPortalB = await listenLocal((_req, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Set-Cookie': `PB_SID=${canaryPortalBCookie}; Path=/; Max-Age=3600; HttpOnly`
    });
    res.end('<!doctype html><html><head><title>Portal B SSO</title></head><body>OK</body></html>');
  });

  const closedPort = await getClosedPort();

  const savedEnv = {
    GITLAB_TOKEN: process.env.GITLAB_TOKEN,
    GITLAB_HOST: process.env.GITLAB_HOST,
    GL_TOKEN: process.env.GL_TOKEN,
    WORKNERVE_TOKEN_JENKINS_MAIN: process.env.WORKNERVE_TOKEN_JENKINS_MAIN,
    CONFLUENCE_TOKEN: process.env.CONFLUENCE_TOKEN,
    WORKNERVE_TOKEN_WIKI_MAIN: process.env.WORKNERVE_TOKEN_WIKI_MAIN
  };

  process.env.GITLAB_TOKEN = canaryGitLabSecret;
  process.env.GITLAB_HOST = `127.0.0.1:${mockGitLab.port}`;
  delete process.env.GL_TOKEN;
  process.env.WORKNERVE_TOKEN_JENKINS_MAIN = `ci-bot:${canaryJenkinsSecret}`;
  delete process.env.CONFLUENCE_TOKEN;
  delete process.env.WORKNERVE_TOKEN_WIKI_MAIN;

  const harness = createMockHostHarness(tempRoot, { defaultSubject: 'alice' });
  const { bridge, requestJson, dispose } = await harness.start();

  try {
    const manifest = buildTestManifest([
      {
        instanceId: 'gitlab-main',
        sourceInstanceId: 'gitlab-main',
        pluginId: 'public.gitlab',
        pluginVersion: '1.0.0',
        label: 'GitLab 代码平台',
        authMode: 'token',
        allowedHosts: [`127.0.0.1:${mockGitLab.port}`],
        allowedOperations: ['gitlab.version.read'],
        scopeConfig: { baseUrl: `http://127.0.0.1:${mockGitLab.port}` }
      },
      {
        instanceId: 'jenkins-main',
        sourceInstanceId: 'jenkins-main',
        pluginId: 'public.jenkins',
        pluginVersion: '1.0.0',
        label: 'Jenkins 构建服务',
        authMode: 'token',
        allowedHosts: [`127.0.0.1:${mockJenkins.port}`],
        allowedOperations: ['jenkins.info.read'],
        scopeConfig: { baseUrl: `http://127.0.0.1:${mockJenkins.port}` }
      },
      {
        instanceId: 'wiki-main',
        sourceInstanceId: 'wiki-main',
        pluginId: 'public.confluence',
        pluginVersion: '1.0.0',
        label: 'Confluence 知识库',
        authMode: 'token',
        allowedHosts: [`127.0.0.1:${mockConfluenceNeedsToken.port}`],
        allowedOperations: ['confluence.spaces.list'],
        scopeConfig: { baseUrl: `http://127.0.0.1:${mockConfluenceNeedsToken.port}` }
      },
      {
        instanceId: 'portal-alpha',
        sourceInstanceId: 'portal-alpha',
        pluginId: 'enterprise.acme.portal-a',
        pluginVersion: '1.0.0',
        label: '需求门户 A',
        authMode: 'browser-session',
        allowedHosts: [`localhost:${mockPortalA.port}`],
        allowedOperations: ['portal.req.query'],
        scopeConfig: { baseUrl: `http://localhost:${mockPortalA.port}` }
      },
      {
        instanceId: 'portal-beta',
        sourceInstanceId: 'portal-beta',
        pluginId: 'enterprise.acme.portal-b',
        pluginVersion: '1.0.0',
        label: '工单门户 B',
        authMode: 'browser-session',
        allowedHosts: [`127.0.0.1:${mockPortalB.port}`],
        allowedOperations: ['portal.todo.list'],
        scopeConfig: { baseUrl: `http://127.0.0.1:${mockPortalB.port}` }
      },
      {
        instanceId: 'portal-offline',
        sourceInstanceId: 'portal-offline',
        pluginId: 'enterprise.acme.portal-down',
        pluginVersion: '1.0.0',
        label: '未启动归档服务',
        authMode: 'browser-session',
        allowedHosts: [`127.0.0.1:${closedPort}`],
        allowedOperations: ['portal.req.query'],
        scopeConfig: { baseUrl: `http://127.0.0.1:${closedPort}` }
      }
    ]);

    const digest = await computeManifestDigest(manifest);
    const manifestPath = join(tempRoot, 'batch-manifest.json');
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

    bridge.grantSubject('alice');
    const approveRes = await requestJson('POST', `${enterpriseBasePath}/approve-package`, {
      manifestPath,
      approvedDigest: digest,
      approvedBy: 'owner:alice',
      packageAsPlugin: false,
      registerInProfile: false
    });
    assert.equal(approveRes.status, 200);

    // 1. Test POST /detect-local-auth scoped strictly to gitlab-main & jenkins-main & wiki-main
    const detectRes = await requestJson('POST', `${enterpriseBasePath}/detect-local-auth`, {
      apply: true,
      sourceInstanceIds: ['gitlab-main', 'wiki-main']
    });
    assert.equal(detectRes.status, 200);
    assert.equal(detectRes.json.ok, true);
    assert.equal(detectRes.json.matchedCount, 1);

    const glItem = detectRes.json.results.find(r => r.sourceInstanceId === 'gitlab-main');
    const wikiItem = detectRes.json.results.find(r => r.sourceInstanceId === 'wiki-main');
    assert.equal(glItem?.matched, true);
    assert.equal(glItem?.channel, 'env:GITLAB_TOKEN');
    assert.equal(wikiItem?.matched, false);

    assert.ok(!detectRes.rawText.includes(canaryGitLabSecret), 'detect-local-auth response MUST NEVER echo raw token');

    // 2. Test POST /connect-batch across the remaining topology:
    //    - gitlab-main is already connected -> already-connected
    //    - jenkins-main -> connected via WORKNERVE_TOKEN_JENKINS_MAIN
    //    - wiki-main -> needs-token
    //    - portal-alpha & portal-beta -> connected in ONE chained CDP browser session!
    //    - portal-offline -> unreachable (skipped before probing!)
    const batchRes = await requestJson('POST', `${enterpriseBasePath}/connect-batch`, {
      headed: false,
      allowHeadlessProbe: true
    });
    assert.equal(batchRes.status, 200);
    assert.equal(batchRes.json.ok, true);
    assert.equal(batchRes.json.connectedCount, 3, `Expected jenkins + 2 portals = 3 connected, got: ${batchRes.rawText}`);
    assert.equal(batchRes.json.unreachableCount, 1);
    assert.equal(batchRes.json.pendingTokenCount, 1);

    const byId = Object.fromEntries(batchRes.json.results.map(r => [r.sourceInstanceId, r]));
    assert.equal(byId['gitlab-main'].status, 'already-connected');
    assert.equal(byId['jenkins-main'].status, 'connected');
    assert.equal(byId['jenkins-main'].channel, 'env:WORKNERVE_TOKEN_JENKINS_MAIN');
    assert.equal(byId['wiki-main'].status, 'needs-token');
    assert.equal(byId['portal-alpha'].status, 'connected');
    assert.equal(byId['portal-beta'].status, 'connected');
    assert.equal(byId['portal-offline'].status, 'unreachable');

    // Strict zero-secret leak assertions across HTTP responses and host logs
    const combinedAuditText = [detectRes.rawText, batchRes.rawText, ...harness.logs].join('\n');
    for (const secret of [canaryGitLabSecret, canaryJenkinsSecret, canaryPortalACookie, canaryPortalBCookie]) {
      assert.ok(!combinedAuditText.includes(secret), `Secret leaked into response or logs: ${secret.slice(0, 8)}...`);
    }

    // Prove Credential Broker actually persisted valid credentials for GitLab, Jenkins, Portal A & Portal B!
    const checkRes = await requestJson(
      'POST',
      `${enterpriseBasePath}/owner/check`,
      {},
      { 'x-worknerve-owner-action': '1' }
    );
    assert.equal(checkRes.status, 200);
    assert.equal(gitlabAuthedCheckSeen, true, 'GitLab connector check must authenticate using stored GITLAB_TOKEN');
    assert.equal(jenkinsAuthedCheckSeen, true, 'Jenkins connector check must authenticate using stored WORKNERVE_TOKEN_JENKINS_MAIN');

    const capsAfter = await requestJson('GET', `${enterpriseBasePath}/capabilities`);
    const authById = Object.fromEntries(capsAfter.json.personalAuth.map(a => [a.sourceInstanceId, a]));
    assert.equal(authById['gitlab-main'].status, 'ready');
    assert.equal(authById['jenkins-main'].status, 'ready');
    assert.equal(authById['portal-alpha'].status, 'ready');
    assert.equal(authById['portal-beta'].status, 'ready');
    assert.equal(authById['wiki-main'].status, 'action-required');
  } finally {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await Promise.all([
      mockGitLab.close(),
      mockJenkins.close(),
      mockConfluenceNeedsToken.close(),
      mockPortalA.close(),
      mockPortalB.close()
    ]);
    await dispose();
    rmSync(tempRoot, { recursive: true, force: true });
  }
});
