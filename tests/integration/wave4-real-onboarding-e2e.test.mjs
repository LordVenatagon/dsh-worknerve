import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {
  createGitLabPlugin,
  createJenkinsPlugin
} from '../../packages/worknerve/src/index.ts';
import { createWorkshopExtension } from '../../packages/dsh-plugin/src/backend/dsh-workshop-plugin.ts';
import { createEnterpriseRuntimeHost } from '../../packages/dsh-plugin/src/backend/enterprise-runtime/runtime-host.ts';
import { detectLocalBrowserExecutable } from '../../packages/dsh-plugin/src/backend/enterprise-runtime/auth-b-login.ts';
import { summarizeJsonStructure } from '../../packages/dsh-plugin/src/backend/workshop-plugin/cdp-explorer.ts';
import {
  DEFAULT_WORKSHOP_WORKSPACE_TITLE,
  ensureDefaultWorkshopWorkspaceDir
} from '../../packages/dsh-plugin/src/backend/workshop-plugin/workshop-workspace-scope.ts';
import { startSimulatedIntranet } from '../fixtures/simulated-intranet.mjs';

function listenLoopback(server) {
  return new Promise((resolvePromise, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolvePromise({ port, host: `127.0.0.1:${port}`, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

function closeServer(server) {
  return new Promise(resolvePromise => {
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    server.close(() => resolvePromise());
  });
}

function createMockCordisCtx(initialWorkspaces = []) {
  const globalTools = new Map();
  const routes = new Map();
  const listeners = new Map();
  const agents = new Map();
  const workspaces = [...initialWorkspaces];
  const disposers = [];
  const provided = new Map();
  let wsSeq = 1;

  const ctx = {
    tools: {
      register: def => {
        globalTools.set(def.name, def);
        return () => globalTools.delete(def.name);
      }
    },
    webServer: {
      register: route => {
        routes.set(route.path, route);
        return () => routes.delete(route.path);
      }
    },
    workspaceRegistry: {
      list: () => [...workspaces],
      get: id => workspaces.find(w => w.id === id),
      create: async (cwd, title) => {
        const ws = { id: `ws-${wsSeq++}`, cwd, title, sessionIds: [] };
        workspaces.push(ws);
        return ws;
      }
    },
    agents: {
      get: id => agents.get(id),
      values: () => agents.values()
    },
    sessions: {
      get: () => undefined
    },
    systemPrompt: {
      context: () => () => {}
    },
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(fn);
      return () => listeners.get(event)?.delete(fn);
    },
    effect(fn) {
      const d = fn();
      if (typeof d === 'function') disposers.push(d);
    },
    provide(key, val) {
      provided.set(key, val);
    },
    get(key) {
      if (key === 'systemPrompt') return ctx.systemPrompt;
      return provided.get(key);
    },
    connection: {
      admit: () => ({ peer: { principal: { kind: 'owner' } } }),
      authentication: { verify: () => true }
    },
    _routes: routes,
    _agents: agents,
    _emit(event, ...args) {
      for (const fn of listeners.get(event) ?? []) fn(...args);
    },
    _disposeAll() {
      for (const d of disposers.splice(0)) {
        try { d(); } catch { /* ignore */ }
      }
    }
  };
  return ctx;
}

function createMockAgent(sessionId, opts = {}) {
  const agentTools = new Map();
  return {
    ...(opts.cwd !== undefined ? { cwd: opts.cwd } : {}),
    ...(opts.workspaceId !== undefined ? { workspaceId: opts.workspaceId } : {}),
    session: {
      id: sessionId,
      header: {
        ...(opts.cwd !== undefined ? { cwd: opts.cwd } : {}),
        ...(opts.workspaceId !== undefined ? { workspaceId: opts.workspaceId } : {})
      }
    },
    ctx: {
      tools: {
        register: def => {
          agentTools.set(def.name, def);
          return () => agentTools.delete(def.name);
        }
      },
      skills: {
        register: () => () => {}
      },
      effect: () => {}
    },
    _tools: agentTools
  };
}

async function invokeMockRoute(route, method, body) {
  const req = {
    method,
    url: route.path,
    headers: {
      host: '127.0.0.1:8787',
      origin: 'http://127.0.0.1:8787',
      'x-worknerve-owner-action': '1',
      'x-worknerve-control': '1',
      'content-type': 'application/json'
    },
    socket: { remoteAddress: '127.0.0.1' },
    async *[Symbol.asyncIterator]() {
      if (body !== undefined) {
        yield Buffer.from(JSON.stringify(body), 'utf8');
      }
    }
  };
  let statusCode = 200;
  let raw = '';
  const res = {
    destroyed: false,
    writeHead(status) {
      statusCode = status;
    },
    end(chunk = '') {
      raw += String(chunk);
    }
  };
  await route.handler(req, res);
  return {
    status: statusCode,
    raw,
    body: raw ? JSON.parse(raw) : undefined
  };
}

test('Wave 4 E2E (a)-(c): RM-06 platform confirmation gate, Jenkins 401 auto-detect, REAL headless CDP form login + cookie continuity + itemFieldSchema', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'wn-wave4-e2e-'));
  const dataDir = join(root, 'worknerve');
  mkdirSync(dataDir, { recursive: true });
  const defaultWorkshopDir = ensureDefaultWorkshopWorkspaceDir(dataDir);

  const intranet = await startSimulatedIntranet();
  const bare401Server = createServer((_req, res) => {
    res.writeHead(401, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Unauthorized');
  });
  const bare404Server = createServer((_req, res) => {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  });
  const [bare401, bare404] = await Promise.all([
    listenLoopback(bare401Server),
    listenLoopback(bare404Server)
  ]);

  const ctx = createMockCordisCtx([
    { id: 'ws-workshop', title: DEFAULT_WORKSHOP_WORKSPACE_TITLE, cwd: defaultWorkshopDir, sessionIds: ['sess-w4'] }
  ]);

  try {
    const runtimeHost = createEnterpriseRuntimeHost({
      businessDbPath: join(dataDir, 'enterprise-adapter.sqlite'),
      credentialDbPath: join(dataDir, 'personal-credentials.sqlite'),
      llmMode: 'live',
      role: 'workbench',
      defaultSubject: 'wave4-tester',
      plugins: [createGitLabPlugin(), createJenkinsPlugin()]
    });

    const { bridge, runtimeService } = await runtimeHost.applyWithService(ctx, { suppressReadyLog: true });
    bridge.grantSubject('wave4-tester');

    // REAL createWorkshopExtension — ZERO mocks on cdpExplorer or headlessAuthBridge!
    const workshopExt = createWorkshopExtension(resolve(import.meta.dirname, '../../packages/dsh-plugin'));
    await runtimeService.activateWorkshop(ctx, workshopExt);

    const workshopAgent = createMockAgent('sess-w4', { cwd: defaultWorkshopDir, workspaceId: 'ws-workshop' });
    ctx._agents.set('sess-w4', workshopAgent);
    ctx._emit('agent/created', { agent: workshopAgent });

    const probeSourceTool = workshopAgent._tools.get('worknerve_workshop_probe_source');
    const probePortalTool = workshopAgent._tools.get('worknerve_workshop_probe_portal');
    const probeCredRoute = ctx._routes.get('/__worknerve_enterprise/workshop/probe-credential');
    assert.ok(probeSourceTool, 'worknerve_workshop_probe_source must be registered');
    assert.ok(probePortalTool, 'worknerve_workshop_probe_portal must be registered');
    assert.ok(probeCredRoute, 'POST /__worknerve_enterprise/workshop/probe-credential must be registered');

    // (a) Bare 401 & Bare 404 -> RM-06 returns detectedPlatform: 'unknown' + needsPlatformConfirmation: true (NEVER custom-portal!)
    const bare401Out = JSON.parse(
      await probeSourceTool.execute({ url: bare401.baseUrl, platformHint: 'auto' }, { agent: workshopAgent })
    );
    assert.equal(bare401Out.ok, false);
    assert.equal(bare401Out.detectedPlatform, 'unknown');
    assert.notEqual(bare401Out.detectedPlatform, 'custom-portal');
    assert.notEqual(bare401Out.detectedPlatform, 'gitlab');
    assert.equal(bare401Out.needsPlatformConfirmation, true);
    assert.equal(bare401Out.authRequired, true);
    assert.equal(bare401Out.httpStatus, 401);
    assert.deepEqual(
      bare401Out.suggestedPlatformChoices,
      ['gitlab', 'jenkins', 'portal', 'ical', 'jira', 'confluence', 'github', 'mattermost']
    );

    const bare404Out = JSON.parse(
      await probeSourceTool.execute({ url: bare404.baseUrl, platformHint: 'auto' }, { agent: workshopAgent })
    );
    assert.equal(bare404Out.ok, false);
    assert.equal(bare404Out.detectedPlatform, 'unknown');
    assert.notEqual(bare404Out.detectedPlatform, 'custom-portal');
    assert.equal(bare404Out.needsPlatformConfirmation, true);
    assert.equal(bare404Out.authRequired, false);
    assert.equal(bare404Out.httpStatus, 404);

    // (b) Simulated Jenkins 401 -> auto-detects 'jenkins' (knownOss: true, skipStageACredential: true)
    const jenkinsSitOut = JSON.parse(
      await probeSourceTool.execute({ url: intranet.jenkinsSit.baseUrl, platformHint: 'auto' }, { agent: workshopAgent })
    );
    assert.equal(jenkinsSitOut.ok, true);
    assert.equal(jenkinsSitOut.detectedPlatform, 'jenkins');
    assert.equal(jenkinsSitOut.knownOss, true);
    assert.equal(jenkinsSitOut.skipStageACredential, true);
    assert.equal(jenkinsSitOut.serverVersion, '2.387.3');

    const jenkinsProdOut = JSON.parse(
      await probeSourceTool.execute({ url: intranet.jenkinsProd.baseUrl, platformHint: 'auto' }, { agent: workshopAgent })
    );
    assert.equal(jenkinsProdOut.ok, true);
    assert.equal(jenkinsProdOut.detectedPlatform, 'jenkins');
    assert.equal(jenkinsProdOut.knownOss, true);
    assert.equal(jenkinsProdOut.skipStageACredential, true);
    assert.equal(jenkinsProdOut.serverVersion, '2.440.1');

    // (c) REAL Headless CDP Form Login + Cookie Continuity + itemFieldSchema
    const browserPath = detectLocalBrowserExecutable();
    if (!browserPath) {
      t.skip('No local Chrome/Edge executable available for real CDP headless login E2E');
      return;
    }

    // (c1) Negative check: wrong password MUST return HTTP 422 headless-login-failed (NEVER falsely return ok: true!)
    const badLoginRes = await invokeMockRoute(probeCredRoute, 'POST', {
      originHost: intranet.portal.host,
      portalUrl: `${intranet.portal.baseUrl}/login`,
      authMode: 'form',
      platformHint: 'portal',
      fields: {
        username: intranet.credentials.portalUsername,
        password: 'wrong-password-must-fail'
      }
    });
    assert.equal(badLoginRes.status, 422);
    assert.equal(badLoginRes.body.ok, false);
    assert.equal(badLoginRes.body.requiresVisibleBrowser, true);
    assert.equal(badLoginRes.body.error.code, 'headless-login-failed');

    // (c2) Real headless CDP login with Acme portal zhou / sso-pass-demo -> captures real SID cookie
    const goodLoginRes = await invokeMockRoute(probeCredRoute, 'POST', {
      originHost: intranet.portal.host,
      portalUrl: `${intranet.portal.baseUrl}/login`,
      authMode: 'form',
      platformHint: 'portal',
      fields: {
        username: intranet.credentials.portalUsername,
        password: intranet.credentials.portalPassword
      }
    });
    assert.equal(goodLoginRes.status, 200, `Expected 200 from headless form login, got ${goodLoginRes.status}: ${goodLoginRes.raw}`);
    assert.equal(goodLoginRes.body.ok, true);
    assert.equal(goodLoginRes.body.authChannel, 'headless-form');
    assert.equal(goodLoginRes.body.cookieCaptured, true);
    assert.equal(goodLoginRes.body.authMode, 'browser-session');
    assert.equal(goodLoginRes.body.configured, true);
    assert.equal(goodLoginRes.raw.includes(intranet.credentials.portalPassword), false, 'Zero-Echo: password must never appear in HTTP response');
    assert.equal(goodLoginRes.raw.includes('SID='), false, 'Zero-Echo: captured SID cookie must never appear in HTTP response');
    assert.ok(intranet.stats.portalLogins >= 1, 'Expected real POST /login hit on simulated Acme portal');

    // (c3) Subsequent headless probe_portal(headed: false) succeeds on FIRST try without redirecting to /login
    //      AND returns deep-sampled itemFieldSchema containing reqNo, statusCode, plannedDate, owner!
    const portalProbeOut = JSON.parse(
      await probePortalTool.execute(
        {
          url: `${intranet.portal.baseUrl}/portal`,
          headed: false,
          label: 'Acme 门户'
        },
        { agent: workshopAgent }
      )
    );
    assert.equal(portalProbeOut.ok, true);
    assert.equal(portalProbeOut.loginRequired, false, `Expected authenticated first-try probe without /login redirect, got: ${JSON.stringify(portalProbeOut)}`);
    assert.equal(portalProbeOut.detectedLoginForm, false);
    assert.match(String(portalProbeOut.finalUrl || ''), /\/portal(?:\?|$)/);
    assert.ok((portalProbeOut.injectedCookiesCount ?? 0) >= 1, 'Expected locally captured SID cookie to be injected into headless CDP');

    const reqOp = (portalProbeOut.candidateOperations ?? []).find(op => op.path === '/api/req/query');
    assert.ok(reqOp, `Expected /api/req/query in candidateOperations: ${JSON.stringify(portalProbeOut.candidateOperations)}`);
    assert.ok(reqOp.itemFieldSchema, 'Expected itemFieldSchema on /api/req/query');
    assert.equal(reqOp.itemFieldSchema.reqNo, 'string');
    assert.equal(reqOp.itemFieldSchema.title, 'string');
    assert.match(reqOp.itemFieldSchema.statusCode, /^number \(samples: 20, 30\)$/);
    assert.equal(reqOp.itemFieldSchema.plannedDate, 'string');
    assert.equal(reqOp.itemFieldSchema.owner, 'string');

    const todoOp = (portalProbeOut.candidateOperations ?? []).find(op => op.path === '/api/todo/list');
    assert.ok(todoOp, `Expected /api/todo/list in candidateOperations: ${JSON.stringify(portalProbeOut.candidateOperations)}`);
    assert.ok(todoOp.itemFieldSchema, 'Expected itemFieldSchema on /api/todo/list');
    assert.equal(todoOp.itemFieldSchema.todoNo, 'string');
    assert.match(todoOp.itemFieldSchema.todoType, /DEV_TASK/);
    assert.equal(todoOp.itemFieldSchema.reqNo, 'string | null');

    // Zero-PII / Zero-Secret verification on deep-sampled probe_portal output
    const serializedProbe = JSON.stringify(portalProbeOut);
    assert.equal(serializedProbe.includes('支付对账核心改造'), false, 'itemFieldSchema must NEVER leak raw user titles');
    assert.equal(serializedProbe.includes('sso-pass-demo'), false, 'probe output must NEVER leak portal password');
    assert.equal(serializedProbe.includes('SID='), false, 'probe output must NEVER leak SID cookie');
    assert.equal(serializedProbe.includes('REQ-501'), false, 'itemFieldSchema must NEVER leak raw item IDs');
  } finally {
    ctx._disposeAll();
    await Promise.all([
      intranet.close(),
      closeServer(bare401Server),
      closeServer(bare404Server)
    ]);
    try { rmSync(root, { recursive: true, force: true }); } catch { /* ignore */ }
  }
});

test('Wave 4 Unit Checks: summarizeJsonStructure deep sampling & RM-05 UI maintenance loop (zero native <select>)', () => {
  const summary = summarizeJsonStructure({
    code: 0,
    items: [
      {
        reqNo: 'REQ-501',
        title: '机密业务标题不能泄漏',
        statusCode: 30,
        plannedDate: '2026-12-30',
        owner: 'zhou',
        apiToken: 'must-strip-secret-key'
      },
      {
        reqNo: 'REQ-502',
        title: '另一条标题',
        statusCode: 20,
        plannedDate: null,
        owner: 'lin'
      }
    ]
  });
  assert.deepEqual(summary.sampleKeys, ['code', 'items']);
  assert.equal(summary.itemFieldSchema?.reqNo, 'string');
  assert.equal(summary.itemFieldSchema?.title, 'string');
  assert.equal(summary.itemFieldSchema?.statusCode, 'number (samples: 20, 30)');
  assert.equal(summary.itemFieldSchema?.plannedDate, 'string | null');
  assert.equal(summary.itemFieldSchema?.owner, 'string');
  assert.equal('apiToken' in (summary.itemFieldSchema ?? {}), false);
  assert.equal(JSON.stringify(summary).includes('机密业务标题不能泄漏'), false);

  const popoverSrc = readFileSync(
    resolve(import.meta.dirname, '../../packages/dsh-plugin/src/client/workspace/shell/ConnectionPopover.ts'),
    'utf8'
  );
  const drawerSrc = readFileSync(
    resolve(import.meta.dirname, '../../packages/dsh-plugin/src/client/workspace/shell/SpaceGovernanceDrawer.ts'),
    'utf8'
  );

  for (const [label, src] of [['ConnectionPopover.ts', popoverSrc], ['SpaceGovernanceDrawer.ts', drawerSrc]]) {
    assert.ok(src.includes('维护当前 Adapter'), `${label} must render 「维护当前 Adapter」`);
    assert.ok(src.includes('新增 / 调整数据源'), `${label} must include 新增 / 调整数据源`);
    assert.ok(src.includes('修正字段与状态口径'), `${label} must include 修正字段与状态口径`);
    assert.ok(src.includes('发布更新到团队仓库'), `${label} must include 发布更新到团队仓库`);
    assert.ok(src.includes('版本与回滚'), `${label} must include 版本与回滚`);
    assert.equal(src.includes('React.useCallback'), false, `${label} must not use React.useCallback`);
    assert.equal(src.includes('React.useMemo'), false, `${label} must not use React.useMemo`);
  }

  assert.equal(/h\(\s*['"]select['"]/.test(drawerSrc), false, 'SpaceGovernanceDrawer.ts must have ZERO native <select> elements');
  assert.equal(/<select\b/i.test(drawerSrc), false, 'SpaceGovernanceDrawer.ts must have ZERO raw <select> tags');
  assert.ok(existsSync(resolve(import.meta.dirname, '../../packages/dsh-plugin/skills/worknerve-adapter-init/SKILL.md')));
});
