// Real installed DSH end-to-end verification for Enterprise Adapter & Workshop (ADR-0005).
// Run after `pnpm.cmd build` with `$env:WORKNERVE_DSH_DESKTOP_ROOT = 'D:\tools\dsh'`.
// Proves:
//   Step A: CLI headless browser L0/L1/L2 exploration + zero-secret bundle + dual-network pack & intranet rebind
//   Step B: Real installed DSH Launch #1 + unauthenticated fail-closed + authenticated routes + 3 bundled skills
//           + operator terminal install/grant/onboarding/Auth-A/Auth-B/check + real DSH native chat session
//           (技能 / 规范 / 同步 / 待办) + persisted multi-hop graph & authority boundary
//   Step C: Clean restart (Launch #2 on identical --state SQLite/WAL) preserving substrate, standards, tasks,
//           multi-hop chains & checkpoints without re-install/re-sync + immediate fail-closed revocation.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';
import { startSimulatedIntranet } from '../fixtures/simulated-intranet.mjs';

if (process.platform !== 'win32' || !process.env.WORKNERVE_DSH_DESKTOP_ROOT) {
  throw new Error('Set WORKNERVE_DSH_DESKTOP_ROOT (e.g. $env:WORKNERVE_DSH_DESKTOP_ROOT = "D:\\tools\\dsh")');
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const cliScript = join(root, 'scripts', 'worknerve-enterprise.mjs');
const scratchBase = await realpath(tmpdir());
const workDir = await mkdtemp(join(scratchBase, 'worknerve-enterprise-host-test-'));
const stateDir = join(workDir, 'dsh-state');
const t0 = Date.now();

function elapsedMs() {
  return Date.now() - t0;
}

async function launchHeadlessBrowser(origin) {
  const args = [
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-sync',
    '--no-proxy-server',
    '--disable-default-apps',
    '--no-first-run',
    '--disable-gpu'
  ];
  const preferred = process.env.WORKNERVE_BROWSER_CHANNEL;
  const attempts = preferred
    ? [{ channel: preferred, headless: true, args }, { headless: true, args }]
    : [{ channel: 'chrome', headless: true, args }, { headless: true, args }, { channel: 'msedge', headless: true, args }];

  let lastError;
  for (const launchOpts of attempts) {
    try {
      const browser = await chromium.launch(launchOpts);
      const context = await browser.newContext({
        locale: 'zh-CN',
        viewport: { width: 1280, height: 860 },
        serviceWorkers: 'block'
      });
      const errors = [];
      await context.route('**/*', route => {
        if (new URL(route.request().url()).origin === origin) return route.continue();
        errors.push(`nonlocal request: ${route.request().url()}`);
        return route.abort();
      });
      await context.routeWebSocket('**/*', ws => {
        if (new URL(ws.url()).origin === origin.replace('http:', 'ws:')) {
          ws.connectToServer();
        } else {
          errors.push(`nonlocal websocket: ${ws.url()}`);
          ws.close();
        }
      });
      return { browser, context, errors };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError ?? new Error('Unable to launch headless Chromium browser');
}

function runCliJson(args, timeoutMs = 45_000) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(process.execPath, [cliScript, ...args], {
      cwd: root,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: process.env
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* ignore */ }
      rejectPromise(new Error(`CLI timed out (${args[0]}): stderr=${stderr.slice(-600)}`));
    }, timeoutMs);
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
    child.once('error', err => {
      clearTimeout(timer);
      rejectPromise(err);
    });
    child.once('close', code => {
      clearTimeout(timer);
      if (code !== 0) {
        return rejectPromise(new Error(`CLI ${args[0]} exited ${String(code)}\nstdout=${stdout.slice(-800)}\nstderr=${stderr.slice(-800)}`));
      }
      try {
        resolvePromise({ stdout, stderr, json: JSON.parse(stdout) });
      } catch (error) {
        rejectPromise(new Error(`CLI ${args[0]} produced non-JSON stdout: ${stdout.slice(-600)} (${error.message})`));
      }
    });
  });
}

function buildExternalPrepDraftManifest(bundleDigest) {
  return {
    formatVersion: '1',
    packageId: 'enterprise.acme.workshop',
    packageVersion: '1.0.0-draft',
    scope: 'enterprise',
    protocolVersion: '1.0.0-rc.2',
    sdkVersion: '1.0.0-draft',
    plugins: [
      { pluginId: 'enterprise.acme.portal', pluginVersion: '1.0.0' },
      { pluginId: 'public.gitlab', pluginVersion: '1.0.0' },
      { pluginId: 'public.jenkins', pluginVersion: '1.0.0' },
      { pluginId: 'public.ical', pluginVersion: '1.0.0' }
    ],
    topology: [
      {
        instanceId: 'inst-portal',
        sourceInstanceId: 'acme-portal',
        pluginId: 'enterprise.acme.portal',
        pluginVersion: '1.0.0',
        label: 'Acme 自研需求与独立待办平台',
        targetPlatformVersion: 'acme-portal-1.0',
        authMode: 'browser-session',
        allowedHosts: ['portal.external-prep.invalid'],
        allowedOperations: ['portal.req.query', 'portal.todo.list'],
        scopeConfig: { pageSize: 20 }
      },
      {
        instanceId: 'inst-gitlab',
        sourceInstanceId: 'acme-gitlab',
        pluginId: 'public.gitlab',
        pluginVersion: '1.0.0',
        label: '内网 GitLab 15.11',
        targetPlatformVersion: 'gitlab-15.11',
        authMode: 'token',
        allowedHosts: ['gitlab.external-prep.invalid'],
        allowedOperations: ['gitlab.version.read', 'gitlab.branches.list', 'gitlab.merge_requests.list', 'gitlab.commits.list'],
        scopeConfig: { project: 'pay' }
      },
      {
        instanceId: 'inst-jenkins-sit',
        sourceInstanceId: 'acme-jenkins-sit',
        pluginId: 'public.jenkins',
        pluginVersion: '1.0.0',
        label: 'Jenkins SIT 2.387',
        environment: 'sit',
        targetPlatformVersion: 'jenkins-2.387',
        authMode: 'token',
        allowedHosts: ['jenkins-sit.external-prep.invalid'],
        allowedOperations: ['jenkins.info.read', 'jenkins.job.builds.list'],
        scopeConfig: { job: 'pay-sit' }
      },
      {
        instanceId: 'inst-jenkins-prod',
        sourceInstanceId: 'acme-jenkins-prod',
        pluginId: 'public.jenkins',
        pluginVersion: '1.0.0',
        label: 'Jenkins PROD 2.440',
        environment: 'prod',
        targetPlatformVersion: 'jenkins-2.440',
        authMode: 'token',
        allowedHosts: ['jenkins-prod.external-prep.invalid'],
        allowedOperations: ['jenkins.info.read', 'jenkins.job.builds.list'],
        scopeConfig: { job: 'pay-prod' }
      },
      {
        instanceId: 'inst-cal-public',
        sourceInstanceId: 'acme-cal-public',
        pluginId: 'public.ical',
        pluginVersion: '1.0.0',
        label: '法定节假日日历',
        authMode: 'public',
        allowedHosts: ['cal.external-prep.invalid'],
        allowedOperations: ['calendar.feed.read'],
        scopeConfig: { calendarRole: 'public-statutory', from: '2026-12-01', through: '2027-01-31' }
      },
      {
        instanceId: 'inst-cal-enterprise',
        sourceInstanceId: 'acme-cal-enterprise',
        pluginId: 'public.ical',
        pluginVersion: '1.0.0',
        label: '企业封网与调休日历',
        authMode: 'token',
        allowedHosts: ['cal.external-prep.invalid'],
        allowedOperations: ['calendar.feed.read'],
        scopeConfig: { calendarRole: 'enterprise-freeze', from: '2026-12-01', through: '2027-01-31' }
      }
    ],
    semantics: [
      {
        formatVersion: '0.1',
        semanticId: 'acme.req.status.30',
        version: '1.0.0',
        kind: 'state-term',
        applicability: { source: 'acme-portal', entity: 'work.requirement' },
        definition: '状态码 30 表示测试中，尚未正式上线完成 (not-complete)',
        canonicalTarget: 'state.testing.not-complete',
        groupKey: 'req-status',
        evidenceRefs: ['dom:status-legend', `bundle:${bundleDigest}`]
      },
      {
        formatVersion: '0.1',
        semanticId: 'acme.todo.type.ops_standalone',
        version: '1.0.0',
        kind: 'task-type-term',
        applicability: { source: 'acme-portal', entity: 'work.task' },
        definition: 'OPS_STANDALONE 为不绑定需求的独立运维待办，核心必须保留且不得伪造父需求',
        canonicalTarget: 'work.task.standalone',
        groupKey: 'todo-items',
        evidenceRefs: ['dom:todo-table', `bundle:${bundleDigest}`]
      }
    ],
    correlationRules: [
      {
        ruleId: 'portal.todo.to.req',
        version: '1.0.0',
        description: 'Todo requirementRef -> Requirement displayId',
        fromKinds: ['work.task'],
        targetKind: 'work.requirement',
        relationType: 'belongs_to',
        matchMode: 'exact-display-id',
        sourceField: 'requirementRef',
        groupKey: 'corr-portal',
        evidenceRefs: ['ws-acme-host-v1']
      },
      {
        ruleId: 'gl.mr.title.to.todo',
        version: '1.0.0',
        description: 'GitLab MR title (TODO-xxx) -> Task displayId',
        fromKinds: ['code.merge-request'],
        targetKind: 'work.task',
        relationType: 'implements',
        matchMode: 'exact-display-id',
        sourceField: 'title',
        pattern: '(TODO-\\d+)',
        groupKey: 'corr-gitlab',
        evidenceRefs: ['ws-acme-host-v1']
      },
      {
        ruleId: 'gl.commit.msg.to.todo',
        version: '1.0.0',
        description: 'GitLab commit message (TODO-xxx) -> Task displayId',
        fromKinds: ['code.commit'],
        targetKind: 'work.task',
        relationType: 'implements',
        matchMode: 'exact-display-id',
        sourceField: 'message',
        pattern: '(TODO-\\d+)',
        groupKey: 'corr-gitlab',
        evidenceRefs: ['ws-acme-host-v1']
      },
      {
        ruleId: 'gl.commit.title.to.req',
        version: '1.0.0',
        description: 'GitLab commit [TITLE:...] -> Requirement title-match (duplicate degrades to candidate)',
        fromKinds: ['code.commit'],
        targetKind: 'work.requirement',
        relationType: 'related_to',
        matchMode: 'title-match',
        sourceField: 'message',
        pattern: '\\[TITLE:([^\\]]+)\\]',
        groupKey: 'corr-gitlab',
        evidenceRefs: ['ws-acme-host-v1']
      },
      {
        ruleId: 'gl.branch.to.req',
        version: '1.0.0',
        description: 'GitLab branch feat/REQ-xxx -> Requirement displayId',
        fromKinds: ['code.branch'],
        targetKind: 'work.requirement',
        relationType: 'implements',
        matchMode: 'exact-display-id',
        sourceField: 'branch',
        pattern: '(REQ-\\d+)',
        groupKey: 'corr-gitlab',
        evidenceRefs: ['ws-acme-host-v1']
      },
      {
        ruleId: 'jk.sha.to.mr',
        version: '1.0.0',
        description: 'Jenkins commitSha -> GitLab MR mergedCommitShas',
        fromKinds: ['delivery.build'],
        targetKind: 'code.merge-request',
        relationType: 'produces',
        matchMode: 'commit-sha',
        sourceField: 'commitSha',
        groupKey: 'corr-jenkins',
        evidenceRefs: ['ws-acme-host-v1']
      },
      {
        ruleId: 'jk.branch.to.gl-branch',
        version: '1.0.0',
        description: 'Jenkins branch -> GitLab branch',
        fromKinds: ['delivery.build'],
        targetKind: 'code.branch',
        relationType: 'produces',
        matchMode: 'branch-name',
        sourceField: 'branch',
        groupKey: 'corr-jenkins',
        evidenceRefs: ['ws-acme-host-v1']
      }
    ],
    identityRules: [
      {
        ruleId: 'id-gitlab-author',
        sourceInstanceId: 'acme-gitlab',
        fieldPath: 'authorRef',
        identityDomain: 'corp-sso',
        role: 'author'
      }
    ],
    standards: [
      {
        standardId: 'std-git-commit',
        version: '1.0.0',
        category: 'git-commit',
        title: 'Acme Git 提交规范',
        summary: 'Commit message 必须包含 TODO-xxx 任务编号',
        rules: ['format: <type>(TODO-<id>): <subject>']
      },
      {
        standardId: 'std-branch-naming',
        version: '1.0.0',
        category: 'branch-naming',
        title: 'Acme 分支命名规范',
        summary: '开发分支包含 REQ-xxx 需求编号',
        rules: ['pattern: feat/REQ-<id>-<slug>']
      }
    ],
    calendarPolicy: {
      policyId: 'acme-cal-policy',
      version: '1.0.0',
      businessTimeZone: 'Asia/Shanghai',
      precedence: ['enterprise-freeze', 'enterprise-workday', 'public-statutory', 'weekend'],
      freezeBlocksRelease: true
    },
    authorities: [
      {
        declarationId: 'auth-portal-req',
        sourceInstanceId: 'acme-portal',
        entityKind: 'work.requirement',
        authoritativeFields: ['state', 'plannedDate', 'title'],
        groupKey: 'req-status'
      },
      {
        declarationId: 'auth-jenkins-non-completion',
        sourceInstanceId: 'acme-jenkins-prod',
        entityKind: 'delivery.build',
        authoritativeFields: ['status', 'observedAt'],
        nonAuthoritativeClaims: ['work.requirement.completion', 'work.task.completion'],
        groupKey: 'jenkins-delivery'
      }
    ],
    consumptionHints: [
      {
        hintId: 'hint-status-30',
        targetSemanticId: 'acme.req.status.30',
        surface: 'both',
        label: '测试中(30)',
        explanation: '仅表示提测中，即便 Jenkins PROD 构建成功也不能视为需求正式完成'
      }
    ],
    fixtures: [
      { fixtureId: 'fx-multihop-pos', description: 'Jenkins -> MR -> Todo -> Req multi-hop', kind: 'positive', groupKey: 'corr-jenkins' },
      { fixtureId: 'fx-dup-title-counter', description: 'Duplicate req title degrades to candidate', kind: 'counterexample', groupKey: 'corr-gitlab' }
    ],
    evidenceRefs: ['review:external-prep', `bundle:${bundleDigest}`]
  };
}

async function runDshSession(endpointsPath, exercise) {
  const launcher = spawn(process.execPath, [
    cliScript,
    'start-dsh',
    '--state', stateDir,
    '--endpoints', endpointsPath,
    '--subject', 'zhou',
    '--machine-json'
  ], {
    cwd: root,
    windowsHide: true,
    stdio: 'pipe',
    env: process.env
  });

  const exited = new Promise(resolveExit => launcher.once('close', resolveExit));
  let stderrBuf = '';
  launcher.stderr.setEncoding('utf8').on('data', chunk => {
    stderrBuf = (stderrBuf + chunk).slice(-4000);
  });

  let browser;
  let startupTimer;
  try {
    const url = await new Promise((resolveUrl, rejectUrl) => {
      let stdoutBuf = '';
      startupTimer = setTimeout(
        () => rejectUrl(new Error(`Timed out starting installed DSH; stderr=${stderrBuf}`)),
        36_000
      );
      const onData = chunk => {
        stdoutBuf += chunk;
        const match = stdoutBuf.match(/^WorkNerve 企业工作坊 URL:\s*(http:\/\/127\.0\.0\.1:\d+\S*)\r?\n/m);
        if (match) {
          launcher.stdout.off('data', onData);
          resolveUrl(match[1]);
        }
      };
      launcher.stdout.setEncoding('utf8').on('data', onData);
      launcher.once('error', rejectUrl);
      launcher.once('exit', code => rejectUrl(new Error(`Installed DSH exited early (code=${String(code)}); stderr=${stderrBuf}`)));
    });
    clearTimeout(startupTimer);

    const origin = new URL(url).origin;
    const launched = await launchHeadlessBrowser(origin);
    browser = launched.browser;
    const { context, errors } = launched;
    const page = await context.newPage();
    page.setDefaultTimeout(12_000);
    page.on('pageerror', err => errors.push(`pageerror: ${String(err?.message ?? err)}`));

    const terminal = (command, timeoutMs = 15_000) => new Promise((resolveCmd, rejectCmd) => {
      let buffer = '';
      const timer = setTimeout(() => {
        launcher.stdout.off('data', onData);
        rejectCmd(new Error(`No machine-json reply to operator command (${command.split(' ')[0]}); buf=${buffer.slice(-400)}`));
      }, timeoutMs);
      const onData = chunk => {
        buffer += chunk;
        const match = buffer.match(/^Enterprise (\{.+\})\r?\n/m);
        if (!match) return;
        clearTimeout(timer);
        launcher.stdout.off('data', onData);
        try {
          resolveCmd({ raw: match[1], parsed: JSON.parse(match[1]) });
        } catch (error) {
          rejectCmd(new Error(`Invalid machine-json line: ${match[1]} (${error.message})`));
        }
      };
      launcher.stdout.on('data', onData);
      launcher.stdin.write(command + '\n');
    });

    const openAuthenticatedWeb = async () => {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 18_000 });
      await page.getByRole('button', { name: '继续', exact: true }).click();
      await page.locator('[contenteditable=true]').first().waitFor({ timeout: 12_000 });
    };

    const sendChat = async text => {
      const box = page.locator('[contenteditable=true]').first();
      await box.click();
      await page.keyboard.insertText(text);
      await page.keyboard.press('Enter');
    };

    const getAuthJson = async (path, expectedStatus = 200) => {
      const res = await page.request.get(new URL(path, origin).href);
      assert.equal(res.status(), expectedStatus, `GET ${path} expected ${expectedStatus}, got ${res.status()}`);
      return res.json();
    };

    await exercise({ url, origin, page, terminal, openAuthenticatedWeb, sendChat, getAuthJson });
    assert.deepEqual(errors, [], `Unexpected browser/network errors: ${errors.join('; ')}`);
  } finally {
    clearTimeout(startupTimer);
    await browser?.close();
    if (launcher.exitCode === null) {
      launcher.stdin.end('q\n');
    }
    const exitCode = await exited;
    assert.equal(exitCode, 0, `Expected clean DSH exit code 0, got ${String(exitCode)}; stderr=${stderrBuf}`);
  }
}

const intranet = await startSimulatedIntranet();
try {
  // =========================================================================
  // STEP A: CLI Browser Probe + Dual-Network Pack & Rebind
  // =========================================================================
  const stepAStart = Date.now();
  const bundlePath = join(workDir, 'acme-portal-bundle.json');
  const cookieOutPath = join(workDir, 'local-auth-b-cookie.json');

  const probe = await runCliJson([
    'probe-browser',
    '--url', `${intranet.portal.baseUrl}/portal`,
    '--login-url', `${intranet.portal.baseUrl}/login`,
    '--out', bundlePath,
    '--cookie-out', cookieOutPath,
    '--read-probe', 'POST:/api/req/query',
    '--read-probe', 'POST:/api/todo/list',
    '--read-probe', 'POST:/api/req/approve',
    '--label', 'Acme Self-Built Requirement & Todo Portal',
    '--version', 'acme-portal-1.0'
  ]);

  assert.equal(probe.json.ok, true);
  assert.equal(probe.json.mode, 'headless');
  assert.equal(probe.json.cookieCaptured, true);
  assert.equal(probe.json.verifiedZeroSecrets, true);
  assert.ok(probe.json.l0Exchanges >= 2, 'Expected L0 passive capture of both POST query APIs');
  assert.ok(probe.json.l2Blocked >= 1, 'Expected L2 write guard to block /api/req/approve');
  assert.equal(intranet.stats.approveCalls.length, 0, 'Dangerous /api/req/approve MUST NEVER be called');

  const capturedCookieFile = JSON.parse(await readFile(cookieOutPath, 'utf8'));
  assert.equal(capturedCookieFile.cookieHeader, intranet.getActiveSessionCookie());
  assert.ok(capturedCookieFile.cookieNames.includes('SID'));

  const rawSidValue = intranet.getActiveSessionCookie().split('=')[1];
  const bundleRawText = await readFile(bundlePath, 'utf8');
  const bundleData = JSON.parse(bundleRawText);
  assert.equal(bundleRawText.includes(rawSidValue), false, 'Auth-B SID cookie MUST NOT leak into bundle');
  assert.equal(bundleRawText.includes(intranet.credentials.portalPassword), false, 'SSO password MUST NOT leak into bundle');
  assert.equal(probe.stdout.includes(rawSidValue), false, 'Auth-B SID cookie MUST NOT leak into CLI stdout');
  assert.equal(bundleData.sanitizationSummary.verifiedZeroSecrets, true);
  assert.ok(bundleData.candidateOperations.every(op => op.readOnly === true));
  assert.equal(bundleData.candidateOperations.some(op => op.key.includes('approve')), false);

  // External-prep draft -> pack-substrate -> rebind-intranet
  const draftManifestPath = join(workDir, 'draft-manifest.json');
  const draftOutDir = join(workDir, 'packed-draft');
  const overridesPath = join(workDir, 'rebind-overrides.json');
  const reboundOutDir = join(workDir, 'rebound-intranet');

  await writeFile(draftManifestPath, JSON.stringify(buildExternalPrepDraftManifest(bundleData.digest), null, 2) + '\n', 'utf8');
  const packed = await runCliJson(['pack-substrate', '--manifest', draftManifestPath, '--out', draftOutDir]);
  assert.equal(packed.json.ok, true);
  assert.equal(packed.json.verifiedZeroSecrets, true);
  const externalDraftDigest = packed.json.digest;
  assert.equal((await readFile(join(draftOutDir, 'digest.sha256'), 'utf8')).trim(), externalDraftDigest);

  await writeFile(overridesPath, JSON.stringify({
    packageVersion: '1.0.0',
    instances: {
      'inst-portal': { allowedHosts: [intranet.portal.host] },
      'inst-gitlab': { allowedHosts: [intranet.gitlab.host] },
      'inst-jenkins-sit': { allowedHosts: [intranet.jenkinsSit.host] },
      'inst-jenkins-prod': { allowedHosts: [intranet.jenkinsProd.host] },
      'inst-cal-public': { allowedHosts: [intranet.ical.host] },
      'inst-cal-enterprise': { allowedHosts: [intranet.ical.host] }
    },
    evidenceRefs: ['intranet-rebind:host-e2e']
  }, null, 2) + '\n', 'utf8');

  const rebound = await runCliJson([
    'rebind-intranet',
    '--draft', join(draftOutDir, 'manifest.json'),
    '--overrides', overridesPath,
    '--out', reboundOutDir
  ]);
  assert.equal(rebound.json.ok, true);
  assert.equal(rebound.json.digestChanged, true);
  assert.equal(rebound.json.verifiedZeroSecrets, true);
  const reboundDigest = rebound.json.digest;
  assert.notEqual(reboundDigest, externalDraftDigest, 'Intranet rebind MUST produce a fresh SHA-256 digest');
  assert.equal((await readFile(join(reboundOutDir, 'digest.sha256'), 'utf8')).trim(), reboundDigest);
  const reboundManifestPath = join(reboundOutDir, 'manifest.json');

  // Declarative zero-secret endpoints config for installed DSH Host
  const endpointsPath = join(workDir, 'endpoints.json');
  await writeFile(endpointsPath, JSON.stringify({
    instances: {
      'acme-portal': {
        baseUrl: intranet.portal.baseUrl,
        pluginId: 'enterprise.acme.portal',
        serverVersion: '1.0.0'
      },
      'acme-gitlab': {
        baseUrl: intranet.gitlab.baseUrl,
        pluginId: 'public.gitlab',
        tokenHeader: 'private-token'
      },
      'acme-jenkins-sit': {
        baseUrl: intranet.jenkinsSit.baseUrl,
        pluginId: 'public.jenkins',
        tokenHeader: 'basic'
      },
      'acme-jenkins-prod': {
        baseUrl: intranet.jenkinsProd.baseUrl,
        pluginId: 'public.jenkins',
        tokenHeader: 'basic'
      },
      'acme-cal-public': {
        baseUrl: intranet.ical.baseUrl,
        pluginId: 'public.ical',
        path: '/public-holidays.ics'
      },
      'acme-cal-enterprise': {
        baseUrl: intranet.ical.baseUrl,
        pluginId: 'public.ical',
        tokenHeader: 'bearer',
        path: '/enterprise-freeze.ics'
      }
    }
  }, null, 2) + '\n', 'utf8');

  console.log(`PASS Step A (${Date.now() - stepAStart}ms): headless probe-browser (Auth-B cookie local only, 0 secrets, approveCalls=0) + pack-substrate + rebind-intranet (new digest)`);

  // =========================================================================
  // STEP B: REAL Installed DSH Launch #1 + Native Session + Authenticated Routes
  // =========================================================================
  const stepBStart = Date.now();
  await mkdir(stateDir, { recursive: true });
  const cookieExpiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();

  await runDshSession(endpointsPath, async ({ origin, page, terminal, openAuthenticatedWeb, sendChat, getAuthJson }) => {
    // 1) Unauthenticated HTTP routes MUST fail closed (401/403)!
    for (const routePath of [
      '/__worknerve_enterprise/status',
      '/__worknerve_enterprise/skills',
      '/__worknerve_enterprise/assets',
      '/__worknerve_enterprise/graph'
    ]) {
      const anonRes = await fetch(origin + routePath);
      assert.ok(
        anonRes.status === 401 || anonRes.status === 403,
        `Unauthenticated GET ${routePath} must fail closed (401/403), got ${anonRes.status}`
      );
    }

    // 2) Open authenticated DSH Web in headless Chrome & verify 6 bundled skills
    await openAuthenticatedWeb();
    const skillsRes = await getAuthJson('/__worknerve_enterprise/skills', 200);
    assert.equal(skillsRes.ok, true);
    assert.equal(skillsRes.verified, true);
    const skillNames = skillsRes.skills.map(s => s.name).sort();
    assert.deepEqual(skillNames, [
      'worknerve-adapter-builder',
      'worknerve-adapter-evolution',
      'worknerve-adapter-init',
      'worknerve-member-onboarding',
      'worknerve-platform-inspector',
      'worknerve-standards-curator'
    ]);

    // 3) Operator terminal: install rebound substrate -> grant zhou -> onboarding -> credentials -> check zhou
    const installManifestArg = reboundManifestPath.replace(/\\/g, '/');
    const installRes = await terminal(`install "${installManifestArg}" ${reboundDigest} maint-lin`);
    assert.equal(installRes.parsed.ok, true, `install failed: ${installRes.raw}`);
    assert.equal(installRes.parsed.data.digest, reboundDigest);
    assert.equal(installRes.parsed.data.boundInstanceCount, 6);

    const grantRes = await terminal('grant zhou');
    assert.equal(grantRes.parsed.ok, true);
    assert.equal(grantRes.parsed.data.active, true);

    const onboardBefore = await terminal('onboarding zhou');
    assert.equal(onboardBefore.parsed.ok, true);
    assert.equal(onboardBefore.parsed.data.checklist.totalDeclaredSources, 6);
    assert.equal(onboardBefore.parsed.data.checklist.readyCount, 1);
    assert.equal(onboardBefore.parsed.data.checklist.pendingCount, 5);
    assert.equal(onboardBefore.parsed.data.checklist.allReady, false);

    // Bind Auth-A tokens + Auth-B local SSO cookie (verify secrets are NEVER echoed)
    const tokenCommands = [
      ['acme-gitlab', intranet.credentials.gitlabToken],
      ['acme-jenkins-sit', intranet.credentials.jenkinsSitSecret],
      ['acme-jenkins-prod', intranet.credentials.jenkinsProdSecret],
      ['acme-cal-enterprise', intranet.credentials.enterpriseCalToken]
    ];
    for (const [sourceId, secret] of tokenCommands) {
      const res = await terminal(`set-token zhou ${sourceId} "${secret}"`);
      assert.equal(res.parsed.ok, true, `set-token ${sourceId} failed: ${res.raw}`);
      assert.equal(res.raw.includes(secret), false, `set-token MUST NOT echo secret for ${sourceId}`);
    }

    const cookieRes = await terminal(`set-cookie zhou acme-portal "${capturedCookieFile.cookieHeader}" ${cookieExpiresAt}`);
    assert.equal(cookieRes.parsed.ok, true, `set-cookie failed: ${cookieRes.raw}`);
    assert.equal(cookieRes.raw.includes(rawSidValue), false, 'set-cookie MUST NOT echo raw cookie');

    const onboardAfter = await terminal('onboarding zhou');
    assert.equal(onboardAfter.parsed.ok, true);
    assert.equal(onboardAfter.parsed.data.checklist.allReady, true);
    assert.equal(onboardAfter.parsed.data.checklist.pendingCount, 0);

    // Real HTTP version probing across GitLab 15.11, Jenkins SIT 2.387, Jenkins PROD 2.440, Portal, iCal
    const checkRes = await terminal('check zhou');
    assert.equal(checkRes.parsed.ok, true, `check failed: ${checkRes.raw}`);
    assert.equal(checkRes.parsed.data.allOk, true, `check allOk=false: ${checkRes.raw}`);
    const bySource = new Map(checkRes.parsed.data.results.map(r => [r.sourceInstanceId, r]));
    assert.equal(bySource.get('acme-gitlab')?.serverVersion, '15.11.4-ee');
    assert.equal(bySource.get('acme-gitlab')?.versionDrift, false);
    assert.equal(bySource.get('acme-jenkins-sit')?.serverVersion, '2.387.3');
    assert.equal(bySource.get('acme-jenkins-sit')?.versionDrift, false);
    assert.equal(bySource.get('acme-jenkins-prod')?.serverVersion, '2.440.1');
    assert.equal(bySource.get('acme-jenkins-prod')?.versionDrift, false);
    assert.equal(bySource.get('acme-portal')?.serverVersion, '1.0.0');
    assert.equal(bySource.get('acme-portal')?.versionDrift, false);
    assert.equal(bySource.get('acme-cal-public')?.ok, true);
    assert.equal(bySource.get('acme-cal-enterprise')?.ok, true);

    // 4) Real DSH Web native chat session: 技能 -> 规范 -> 同步 -> 待办
    await sendChat('技能');
    const skillsReply = page.getByText(/预装 WorkNerve 产品技能/);
    await expect(skillsReply).toHaveCount(1, { timeout: 15_000 });
    await expect(skillsReply.last()).toContainText('worknerve-platform-inspector');
    await expect(skillsReply.last()).toContainText('worknerve-adapter-builder');
    await expect(skillsReply.last()).toContainText('worknerve-adapter-evolution');
    await expect(skillsReply.last()).toContainText('worknerve-standards-curator');

    await sendChat('规范');
    const standardsReply = page.getByText(/企业规范与策略/);
    await expect(standardsReply).toHaveCount(1, { timeout: 15_000 });
    await expect(standardsReply.last()).toContainText('Acme Git 提交规范');
    await expect(standardsReply.last()).toContainText('TODO-<id>');
    await expect(standardsReply.last()).toContainText('封网禁发=true');
    await expect(standardsReply.last()).toContainText('enterprise-freeze');

    await sendChat('同步');
    const syncReply = page.getByText(/只读同步完成并已持久化到 SQLite\/WAL/);
    await expect(syncReply).toHaveCount(1, { timeout: 20_000 });
    await expect(syncReply.last()).toContainText('成功 9/9，检查点 9 条');
    await expect(syncReply.last()).toContainText('需求 3');
    await expect(syncReply.last()).toContainText('构建记录 2');
    await expect(syncReply.last()).toContainText('多跳链');

    await sendChat('待办');
    const todoReply = page.getByText(/待办与多跳交付视图/);
    await expect(todoReply).toHaveCount(1, { timeout: 15_000 });
    await expect(todoReply.last()).toContainText('独立待办 TODO-802');
    await expect(todoReply.last()).toContainText('关联任务 TODO-801 -> REQ-501');
    await expect(todoReply.last()).toContainText('acme-jenkins-prod:pay-prod#42');
    await expect(todoReply.last()).toContainText('acme-jenkins-sit:pay-sit#42');
    await expect(todoReply.last()).toContainText('REQ-501');
    await expect(todoReply.last()).toContainText('候选歧义告警（candidate');
    await expect(todoReply.last()).toContainText('req-502');
    await expect(todoReply.last()).toContainText('req-503');

    // 5) Authenticated /__worknerve_enterprise/graph matches persisted state & authority boundary!
    const graphRes = await getAuthJson('/__worknerve_enterprise/graph', 200);
    assert.equal(graphRes.ok, true);
    const graph = graphRes.graph;
    const req501 = graph.requirements.find(r => r.displayId === 'REQ-501');
    assert.ok(req501, 'REQ-501 must exist in persisted graph');
    assert.equal(req501.state.sourceState, '30');
    assert.equal(req501.state.completion, 'not-complete', 'REQ-501 MUST stay not-complete despite Jenkins PROD succeeded');

    const prodBuild = graph.deliveryRecords.find(d => d.id === 'acme-jenkins-prod:pay-prod#42');
    assert.equal(prodBuild?.status, 'succeeded');
    assert.ok(graph.standaloneTasks.some(t => t.displayId === 'TODO-802'));
    assert.ok(graph.linkedTasks.some(t => t.displayId === 'TODO-801' && t.requirementRef === 'REQ-501'));
    assert.ok(graph.multiHopChains.some(c => c.fromId === 'acme-jenkins-prod:pay-prod#42' && c.toId === 'req-501' && c.hopCount === 3));
    assert.ok(graph.multiHopChains.some(c => c.fromId === 'acme-jenkins-sit:pay-sit#42' && c.toId === 'req-501' && c.hopCount === 2));
    assert.ok(graph.candidateAmbiguities.some(c => c.status === 'candidate' && c.candidateTargetIds?.includes('req-502') && c.candidateTargetIds?.includes('req-503')));
    assert.equal(intranet.stats.approveCalls.length, 0);

    const assetsRes = await getAuthJson('/__worknerve_enterprise/assets', 200);
    assert.equal(assetsRes.ok, true);
    assert.equal(assetsRes.assets.calendarPolicy.freezeBlocksRelease, true);
  });

  // Verify SQLite/WAL files exist on disk after clean shutdown of Launch #1
  assert.equal(existsSync(join(stateDir, 'enterprise-adapter.sqlite')), true, 'enterprise-adapter.sqlite must exist');
  assert.equal(existsSync(join(stateDir, 'personal-credentials.sqlite')), true, 'personal-credentials.sqlite must exist');
  console.log(`PASS Step B (${Date.now() - stepBStart}ms): Installed DSH Launch #1 (unauth fail-closed, 3 skills, check 15.11.4-ee/2.387.3/2.440.1, native chat 技能/规范/同步/待办, graph & REQ-501 not-complete)`);

  // =========================================================================
  // STEP C: REAL Installed DSH Launch #2 Restart Persistence & Revocation Proof!
  // =========================================================================
  const stepCStart = Date.now();
  await runDshSession(endpointsPath, async ({ page, terminal, openAuthenticatedWeb, sendChat, getAuthJson }) => {
    await openAuthenticatedWeb();

    // 1) WITHOUT re-installing or re-syncing, verify SQLite/WAL state survived restart!
    const statusAfterRestart = await getAuthJson('/__worknerve_enterprise/status', 200);
    assert.equal(statusAfterRestart.ok, true);
    assert.equal(statusAfterRestart.enterprisePackage?.digest, reboundDigest, 'Installed substrate must survive restart');
    assert.equal(statusAfterRestart.grant.active, true, 'Subject grant must survive restart');
    assert.ok(statusAfterRestart.checkpoints.length >= 6, `Persisted checkpoints must survive restart (got ${statusAfterRestart.checkpoints.length})`);

    const graphAfterRestart = await getAuthJson('/__worknerve_enterprise/graph', 200);
    assert.equal(graphAfterRestart.ok, true);
    const req501 = graphAfterRestart.graph.requirements.find(r => r.displayId === 'REQ-501');
    assert.equal(req501?.state.completion, 'not-complete');
    assert.ok(graphAfterRestart.graph.standaloneTasks.some(t => t.displayId === 'TODO-802'));
    assert.ok(graphAfterRestart.graph.multiHopChains.some(c => c.fromId === 'acme-jenkins-prod:pay-prod#42' && c.toId === 'req-501' && c.hopCount === 3));
    assert.ok(graphAfterRestart.graph.candidateAmbiguities.some(c => c.status === 'candidate'));

    // 2) Verify native chat replies immediately reflect persisted standards & todos without re-sync
    await sendChat('规范');
    const persistedStandards = page.getByText(/企业规范与策略/);
    await expect(persistedStandards).toHaveCount(1, { timeout: 15_000 });
    await expect(persistedStandards.last()).toContainText('Acme Git 提交规范');
    await expect(persistedStandards.last()).toContainText('封网禁发=true');

    await sendChat('待办');
    const persistedTodos = page.getByText(/待办与多跳交付视图/);
    await expect(persistedTodos).toHaveCount(1, { timeout: 15_000 });
    await expect(persistedTodos.last()).toContainText('独立待办 TODO-802');
    await expect(persistedTodos.last()).toContainText('关联任务 TODO-801 -> REQ-501');
    await expect(persistedTodos.last()).toContainText('acme-jenkins-prod:pay-prod#42');
    await expect(persistedTodos.last()).toContainText('候选歧义告警（candidate');

    // 3) Revoke zhou via operator terminal -> immediate fail closed on HTTP routes & native chat!
    const revokeRes = await terminal('revoke zhou');
    assert.equal(revokeRes.parsed.ok, true);
    assert.equal(revokeRes.parsed.data.revoked, true);

    const revokedGraph = await getAuthJson('/__worknerve_enterprise/graph', 403);
    assert.equal(revokedGraph.ok, false);
    assert.equal(revokedGraph.code, 'revoked');

    const revokedAssets = await getAuthJson('/__worknerve_enterprise/assets', 403);
    assert.equal(revokedAssets.ok, false);
    assert.equal(revokedAssets.code, 'revoked');

    await sendChat('待办');
    const deniedTodo = page.getByText(/已拒绝读取待办与交付图（revoked）/);
    await expect(deniedTodo).toHaveCount(1, { timeout: 15_000 });

    await sendChat('规范');
    const deniedStandards = page.getByText(/已拒绝读取企业规范（revoked）/);
    await expect(deniedStandards).toHaveCount(1, { timeout: 15_000 });
  });

  console.log(`PASS Step C (${Date.now() - stepCStart}ms): Installed DSH Launch #2 restart persistence (SQLite/WAL substrate, standards, todos, multi-hop chains, checkpoints) + immediate fail-closed revocation`);
  console.log(`ALL PASS dsh-enterprise-workshop (${elapsedMs()}ms total)`);
} finally {
  await intranet.close();
  if (dirname(await realpath(workDir)) === scratchBase && basename(workDir).startsWith('worknerve-enterprise-host-test-')) {
    await rm(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 });
  }
}
