import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { access, cp, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { dismissDshPreview } from './atlas-ui-helpers.mjs';
import { startSimulatedIntranet } from '../fixtures/simulated-intranet.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const desktopLocation = process.env.WORKNERVE_DSH_DESKTOP_ROOT || 'D:\\tools\\dsh';
const desktop = await realpath(desktopLocation);
await access(join(desktop, 'DeepSeek Harness.exe'));

const profileName = 'worknerve-v2-real-test';
const scratch = join(root, '.nx');
await mkdir(scratch, { recursive: true });
const scratchRoot = await realpath(scratch);
const home = await mkdtemp(join(scratchRoot, 'dsh-v2-real-'));
assert.equal(dirname(await realpath(home)), scratchRoot);

const profile = join(home, 'profiles', profileName);
const pluginDir = join(profile, 'node_modules', '@worknerve', 'dsh-plugin');
const workshopDir = join(profile, 'node_modules', '@worknerve', 'dsh-workshop-plugin');
const tempDir = join(home, 'temp');
const executable = join(desktop, 'DeepSeek Harness.exe');
const cli = join(desktop, 'resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js');
const screenshotPath = process.env.WORKNERVE_REAL_SCREENSHOT_PATH || '';
const modalScreenshotDir = process.env.WORKNERVE_MODAL_SCREENSHOT_DIR || '';

let host;
let hostOutput = '';
let hostErrors = '';
let exited;
let browser;
let intranet;

async function waitFor(predicate, getError, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const err = getError?.();
    if (err) throw err;
    const val = predicate();
    if (val) return val;
    await delay(150);
  }
  throw new Error(`Timed out waiting for DSH host.\nSTDOUT:\n${hostOutput.slice(-2000)}\nSTDERR:\n${hostErrors.slice(-2000)}`);
}

async function launchHeadlessChromium() {
  for (const opts of [
    { headless: true },
    { headless: true, channel: 'msedge' },
    { headless: true, channel: 'chrome' }
  ]) {
    try { return await chromium.launch(opts); } catch { /* try next */ }
  }
  throw new Error('No headless Chromium/Edge/Chrome executable available');
}

async function prepareProfile() {
  await mkdir(pluginDir, { recursive: true });
  await mkdir(workshopDir, { recursive: true });
  await mkdir(tempDir, { recursive: true });

  await cp(join(root, 'packages/dsh-plugin/dist/dsh'), pluginDir, { recursive: true });
  await cp(join(root, 'packages/dsh-plugin/dist/dsh-workshop'), workshopDir, { recursive: true });

  const disabled = [
    'session-log-deepseek', 'session-telemetry-otel', 'otel', 'llm-deepseek',
    'llm-deepseek-account', 'llm-pi-ai', 'web-search-deepseek'
  ];

  await writeFile(join(profile, 'package.json'), JSON.stringify({
    name: 'worknerve-v2-real-profile',
    private: true,
    dependencies: {
      '@worknerve/dsh-plugin': '0.0.0',
      '@worknerve/dsh-workshop-plugin': '0.0.0'
    },
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'] } }
  }, null, 2));

  await writeFile(join(profile, 'cordis.patch.yml'), [
    ...disabled.map(id => `- id: ${id}\n  disabled: true`),
    '- insert:',
    '    - id: worknerve-workbench',
    '      name: "@worknerve/dsh-plugin"',
    '    - id: worknerve-workshop-plugin',
    '      name: "@worknerve/dsh-workshop-plugin"'
  ].join('\n') + '\n');
}

async function startRealDshHost() {
  host = spawn(executable, [
    '--expose-internals', cli, '--profile', profileName, '--host', '127.0.0.1', '--port', '0', '--no-open'
  ], {
    cwd: home,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      SystemRoot: process.env.SystemRoot,
      PATH: process.env.PATH,
      TEMP: tempDir,
      TMP: tempDir,
      DSH_HOME: home,
      ELECTRON_RUN_AS_NODE: '1'
    }
  });
  let failure;
  host.once('error', err => { failure = err; });
  exited = new Promise(resolve => host.once('close', resolve));
  host.stdout.setEncoding('utf8').on('data', chunk => { hostOutput += chunk; });
  host.stderr.setEncoding('utf8').on('data', chunk => { hostErrors += chunk; });

  return await waitFor(
    () => hostOutput.match(/^dsh web:\s+(http:\/\/127\.0\.0\.1:\d+\S*)/m)?.[1],
    () => failure
  );
}

async function stopHost() {
  if (!host) return;
  const active = host;
  if (active.exitCode === null && active.signalCode === null) active.kill();
  await Promise.race([exited.then(() => true), delay(5000, false, { ref: false })]);
  host = undefined;
}

try {
  intranet = await startSimulatedIntranet();
  await prepareProfile();
  const launchUrl = await startRealDshHost();
  const launch = new URL(launchUrl);
  assert.equal(launch.hostname, '127.0.0.1');
  console.log('1) Real DSH Web Host booted in isolated profile:', launch.origin);

  // 1) Anonymous requests MUST fail closed (401/403)!
  for (const path of ['/__worknerve/v2/health', '/__worknerve/v2/snapshot', '/__worknerve/v2/view-spec']) {
    const res = await fetch(launch.origin + path);
    if (![401, 403].includes(res.status)) {
      console.error('HOST STDOUT:\n' + hostOutput);
      console.error('HOST STDERR:\n' + hostErrors);
    }
    assert.ok([401, 403].includes(res.status), `Anonymous ${path} must fail closed, got ${res.status}`);
  }
  console.log('2) Anonymous /__worknerve/v2/* fail-closed verified (401/403).');

  // 2) Open REAL DSH Web Shell in Headless Chromium @ 1440x900 1.25x DPR
  browser = await launchHeadlessChromium();
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1.25
  });
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
  page.on('pageerror', err => pageErrors.push(err.message));

  await page.goto(launch.href, { waitUntil: 'networkidle' });
  await dismissDshPreview(page);

  // Click real DSH native sidebar entry "需求动态"
  const sidebarEntry = page.getByText('需求动态', { exact: true }).first();
  await sidebarEntry.waitFor({ state: 'visible', timeout: 20_000 });
  await sidebarEntry.click();
  await page.waitForSelector('[data-testid="wn-v2-app"]', { timeout: 15_000 });
  console.log('3) Real DSH native sidebar opened WorkNerve v2 main panel cleanly.');

  // Verify authenticated health + 0 raw <select> + real DSH ThemeSnapshot mode
  const initialState = await page.evaluate(async () => {
    const health = await (await fetch('/__worknerve/v2/health')).json();
    const rawSelects = document.querySelectorAll('select').length;
    const rootEl = document.querySelector('[data-testid="wn-v2-app"]');
    return {
      health,
      rawSelects,
      themeAttr: rootEl?.getAttribute('data-wn-theme')
    };
  });
  assert.equal(initialState.health.ok, true);
  assert.equal(initialState.health.layers.layer3Neural, true);
  assert.equal(initialState.rawSelects, 0);
  assert.ok(['dark', 'light'].includes(initialState.themeAttr));
  console.log('4) Authenticated /__worknerve/v2/health OK, theme:', initialState.themeAttr, 'raw <select>:', initialState.rawSelects);

  // Write a real zero-secret enterprise-config.json file for local-file GitOps subscription
  const enterpriseConfigPath = join(tempDir, 'acme-enterprise-config.json');
  await writeFile(enterpriseConfigPath, JSON.stringify({
    schemaVersion: 'worknerve.enterprise-config/v2',
    packageId: 'acme-real-dsh',
    name: 'Acme 实机验证企业配置',
    version: '1.0.0',
    sources: [
      { sourceId: 'src-gitlab', kind: 'gitlab', baseUrl: intranet.gitlab.baseUrl, spaceId: 'sp-pay', projectPath: 'finance/pay/pay-core' },
      { sourceId: 'src-jenkins-sit', kind: 'jenkins', baseUrl: intranet.jenkinsSit.baseUrl, spaceId: 'sp-pay', jobPath: 'pay-sit', deployFacet: 'ci.deploy.sit', anchorNodeId: 'REQ-501' }
    ],
    portalMappings: [
      {
        sourceId: 'src-acme-portal',
        baseUrl: intranet.portal.baseUrl,
        spaceId: 'sp-pay',
        endpoint: { method: 'POST', path: '/api/req/query', body: { page: 1, pageSize: 20 } },
        itemsPath: 'items',
        successCodeField: 'code',
        successCodeValue: 0,
        fieldMap: { id: 'reqNo', title: 'title', status: 'statusCode', plannedDate: 'plannedDate', owner: 'owner' },
        statusMap: { '20': 'developing', '30': 'testing', '90': 'released' }
      }
    ],
    correlationRules: [],
    calendars: []
  }, null, 2));

  // 3) Real end-to-end Portal Login + GitLab PAT + Jenkins Basic + GitOps Enterprise Subscribe + Live Sync!
  const syncOutcome = await page.evaluate(async (env) => {
    const post = async (url, body) => {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      });
      return { status: r.status, body: await r.json() };
    };

    // Wrong password -> strict 422 fail-closed
    const badLogin = await post('/__worknerve/v2/auth/login', {
      originHost: env.portalUrl,
      portalUrl: `${env.portalUrl}/login`,
      platformHint: 'portal',
      authMode: 'username-password',
      fields: { username: 'zhou', password: 'wrong-password' }
    });

    // Real Portal Login -> 200 cookie captured
    const portalLogin = await post('/__worknerve/v2/auth/login', {
      originHost: env.portalUrl,
      portalUrl: `${env.portalUrl}/login`,
      platformHint: 'portal',
      authMode: 'username-password',
      fields: { username: 'zhou', password: env.portalPassword }
    });

    // Real GitLab 1s reachability probe + PAT login
    const glProbe = await post('/__worknerve/v2/sources/probe-oss', {
      url: env.gitlabUrl,
      platformHint: 'gitlab'
    });
    const glLogin = await post('/__worknerve/v2/auth/login', {
      originHost: env.gitlabUrl,
      platformHint: 'gitlab',
      authMode: 'token',
      secretValue: env.gitlabToken
    });

    // Real Jenkins Basic login
    const jkLogin = await post('/__worknerve/v2/auth/login', {
      originHost: env.jenkinsSitUrl,
      platformHint: 'jenkins',
      authMode: 'basic',
      secretValue: env.jenkinsSitSecret
    });

    // Subscribe single-enterprise GitOps config pointing at Portal + GitLab + Jenkins SIT
    const sub = await post('/__worknerve/v2/gitops/subscribe', {
      sourceKind: 'local-file',
      urlOrPath: env.enterpriseConfigPath
    });

    // Trigger sync across all configured enterprise sources
    const syncAll = await post('/__worknerve/v2/tools/invoke', {
      toolName: 'worknerve_sync_source',
      args: { sourceId: 'all' }
    });
    const snap = await (await fetch('/__worknerve/v2/snapshot')).json();
    return { badLogin, portalLogin, glProbe, glLogin, jkLogin, sub, syncAll, snap };
  }, {
    portalUrl: intranet.portal.baseUrl,
    portalPassword: intranet.credentials.portalPassword,
    gitlabUrl: intranet.gitlab.baseUrl,
    gitlabToken: intranet.credentials.gitlabToken,
    jenkinsSitUrl: intranet.jenkinsSit.baseUrl,
    jenkinsSitSecret: intranet.credentials.jenkinsSitSecret,
    enterpriseConfigPath
  });

  assert.equal(syncOutcome.badLogin.status, 422, 'Wrong password must fail closed 422');
  assert.equal(syncOutcome.portalLogin.status, 200, 'Portal login must succeed on try #1');
  assert.equal(syncOutcome.glProbe.body.reachable, true, 'GitLab 1s probe must report reachable');
  assert.equal(syncOutcome.glLogin.status, 200);
  assert.equal(syncOutcome.jkLogin.status, 200);
  assert.equal(syncOutcome.sub.status, 200, `GitOps subscribe failed: ${JSON.stringify(syncOutcome.sub)}`);
  assert.equal(syncOutcome.syncAll.status, 200, `Sync all failed: ${JSON.stringify(syncOutcome.syncAll)}`);

  const snapshot = syncOutcome.snap.snapshot ?? syncOutcome.snap;
  const req501 = snapshot.entities.find(e => e.id === 'REQ-501');
  assert.ok(req501, `REQ-501 must be ingested from real portal! Got: ${JSON.stringify(snapshot.entities.map(e => e.id))}`);
  assert.equal(req501.title, '支付对账核心改造', 'Portal title must NOT be overwritten by GitLab MR/Jenkins!');
  assert.equal(req501.currentPlanDate, '2026-12-30', 'Portal plannedDate must NOT be wiped by GitLab/Jenkins!');
  assert.ok(req501.painIds.length > 0, `REQ-501 must surface Jenkins SIT failure pain! Got: ${JSON.stringify(req501)}`);
  console.log('5) Real Portal + GitLab + Jenkins SIT synced LIVE through real DSH host:', {
    entityCount: snapshot.entities.length,
    ids: snapshot.entities.map(e => e.id),
    req501: { title: req501.title, portalStatus: req501.portalStatus, displayStatus: req501.displayStatus, advancedByCodeOrCi: req501.advancedByCodeOrCi, planDate: req501.currentPlanDate, pains: req501.painIds }
  });

  // Reload/wait for SSE live update in the REAL DSH UI + verify full-width Zen layout
  await page.waitForSelector('[role="treegrid"] :text("REQ-501")', { timeout: 10_000 });
  await page.waitForTimeout(250);
  const layoutCheck = await page.evaluate(() => {
    const app = document.querySelector('[data-testid="wn-v2-app"]');
    const canvas = document.querySelector('canvas');
    const appRect = app ? app.getBoundingClientRect() : null;
    const canvasRect = canvas ? canvas.getBoundingClientRect() : null;
    return {
      hasLegacySplitPane: Boolean(document.querySelector('.wn-tree-pane')),
      canvasWidth: canvasRect ? canvasRect.width : 0,
      appWidth: appRect ? appRect.width : 0
    };
  });
  assert.equal(layoutCheck.hasLegacySplitPane, false, 'Real DSH must not render legacy 316px split .wn-tree-pane');
  assert.ok(layoutCheck.canvasWidth >= layoutCheck.appWidth - 40, `Canvas must span full panel width (${layoutCheck.canvasWidth} vs ${layoutCheck.appWidth})`);
  if (screenshotPath) {
    await page.screenshot({ path: screenshotPath });
    console.log('   Saved real DSH Light-Rest screenshot to:', screenshotPath);
  }

  // 4) Interactive UI check inside real DSH: Ctrl+F focuses bottom Spotlight capsule, NL -> Light-Expanded & Dark screenshots!
  const capInput = page.locator('[data-testid="wn-bottom-capsule"] input');
  await page.locator('[data-testid="wn-v2-app"]').focus();
  await page.keyboard.press('Control+f');
  assert.equal(
    await page.evaluate(() => document.activeElement === document.querySelector('[data-testid="wn-bottom-capsule"] input')),
    true,
    'Ctrl+F must focus the single bottom Spotlight capsule input'
  );
  await capInput.fill('REQ-501');
  await page.waitForTimeout(150);
  assert.ok((await page.locator('[data-testid="wn-row-title"]').count()) >= 1, 'Live Spotlight search must match REQ-501');
  const clearBtn = page.locator('[data-testid="wn-capsule-clear"]');
  if (await clearBtn.isVisible()) await clearBtn.click();

  await capInput.focus();
  await page.waitForTimeout(220);
  await capInput.fill('按负责人分组');
  await capInput.press('Enter');
  await page.waitForSelector('[data-testid="wn-capsule-takeaway"]', { timeout: 5_000 });
  await capInput.focus();
  await page.waitForTimeout(220);
  if (screenshotPath) {
    const focusShot = screenshotPath.replace(/\.png$/i, '-focus.png');
    await page.screenshot({ path: focusShot });
    console.log('   Saved real DSH Light-Expanded screenshot to:', focusShot);
  }

  // Also capture Dark theme real DSH screenshot (§2.4 Light/Dark dual-theme gate)
  if (screenshotPath) {
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      const rootEl = document.querySelector('.wn-v2-root');
      if (rootEl) rootEl.setAttribute('data-wn-theme', 'dark');
    });
    await page.locator('[data-testid="wn-v2-app"]').click({ position: { x: 520, y: 72 } });
    await page.waitForTimeout(250);
    const darkShot = screenshotPath.replace(/\.png$/i, '-dark.png');
    await page.screenshot({ path: darkShot });
    console.log('   Saved real DSH Dark screenshot to:', darkShot);
    await page.evaluate(() => {
      const rootEl = document.querySelector('.wn-v2-root');
      if (rootEl) rootEl.setAttribute('data-wn-theme', 'light');
    });
  }

  await page.locator('[data-testid="wn-row-title"]').first().click();
  await page.waitForSelector('[data-testid="wn-vertical-back"]', { timeout: 5_000 });
  await page.locator('[data-testid="wn-vertical-back"]').click();
  await page.waitForSelector('[role="treegrid"]', { timeout: 5_000 });

  // Open 3-Tab Unified Data Source Modal via [data-testid="wn-open-login-modal"] ("连接"), verify 0 raw <select> across all 3 tabs
  await page.locator('[data-testid="wn-open-login-modal"]').click();
  await page.waitForSelector('[role="dialog"]', { timeout: 5_000 });
  assert.equal(await page.evaluate(() => document.querySelectorAll('select').length), 0);
  const modalTab1 = page.locator('[data-testid="wn-login-tab-connected"]');
  await modalTab1.waitFor({ state: 'visible', timeout: 5_000 });
  assert.equal(await modalTab1.getAttribute('aria-selected'), 'true', 'Tab 1 (已接入与本机) must be active by default');
  await page.locator('[data-testid="wn-local-discovery-section"]').waitFor({ state: 'visible', timeout: 5_000 });
  await page.locator('[data-testid="wn-btn-add-source"]').waitFor({ state: 'visible', timeout: 5_000 });
  if (modalScreenshotDir) {
    await mkdir(modalScreenshotDir, { recursive: true });
    await page.waitForTimeout(180);
    await page.screenshot({ path: join(modalScreenshotDir, 'modal-tab1-light.png') });
  }

  // Verify clicking 续登 on a connected team source in Tab 1 opens focused single-source re-auth (NO preset dropdown)
  const reauthBtn = page.locator('[data-testid="wn-connected-sources-strip"]').getByRole('button', { name: '续登' }).first();
  await reauthBtn.waitFor({ state: 'visible', timeout: 5_000 });
  await reauthBtn.click();
  await page.locator('[data-testid="wn-login-authmode"]').waitFor({ state: 'visible', timeout: 5_000 });
  await page.locator('[data-testid="wn-login-submit"]').waitFor({ state: 'visible', timeout: 5_000 });
  assert.equal(await page.locator('[data-testid="wn-login-platform"]').count(), 0, 'Focused re-auth must NOT render hardcoded platform preset dropdown');
  assert.equal(await page.evaluate(() => document.querySelectorAll('select').length), 0);

  // Return to Tab 2 normal AI-first mode (manual JSON import & external command collapsed by default)
  await page.getByRole('button', { name: /返回通用接入/ }).click();
  await page.locator('[data-testid="wn-ai-scan-connect-btn"]').waitFor({ state: 'visible', timeout: 5_000 });
  assert.equal(await page.locator('[data-testid="wn-import-custom-adapter-btn"]').count(), 0, 'Manual JSON import must be collapsed by default in Tab 2');
  assert.equal(await page.locator('[data-testid="wn-external-cmd-form"]').count(), 0, 'Manual external command form must be collapsed by default in Tab 2');
  if (modalScreenshotDir) {
    await page.waitForTimeout(180);
    await page.screenshot({ path: join(modalScreenshotDir, 'modal-tab2-light.png') });
  }
  await page.locator('[data-testid="wn-advanced-manual-toggle"]').click();
  await page.locator('[data-testid="wn-import-custom-adapter-btn"]').waitFor({ state: 'visible', timeout: 5_000 });
  await page.locator('[data-testid="wn-external-cmd-form"]').waitFor({ state: 'visible', timeout: 5_000 });
  await page.locator('[data-testid="wn-advanced-manual-toggle"]').click();
  assert.equal(await page.locator('[data-testid="wn-login-platform"]').count(), 0, 'Tab 2 must NOT render hardcoded platform preset dropdown');
  assert.equal(await page.evaluate(() => document.querySelectorAll('select').length), 0);

  await page.getByRole('tab', { name: /团队配置/ }).click();
  await page.locator('[data-testid="wn-personal-migration-card"]').waitFor({ state: 'visible', timeout: 5_000 });
  assert.equal(await page.evaluate(() => document.querySelectorAll('select').length), 0);
  if (modalScreenshotDir) {
    await page.waitForTimeout(180);
    await page.screenshot({ path: join(modalScreenshotDir, 'modal-tab3-light.png') });

    await page.evaluate(() => {
      const rootEl = document.querySelector('.wn-v2-root');
      if (rootEl) rootEl.setAttribute('data-wn-theme', 'dark');
    });
    await page.locator('[data-testid="wn-login-tab-connected"]').click();
    await page.waitForTimeout(200);
    await page.screenshot({ path: join(modalScreenshotDir, 'modal-tab1-dark.png') });

    await page.locator('[data-testid="wn-login-tab-add"]').click();
    await page.waitForTimeout(200);
    await page.screenshot({ path: join(modalScreenshotDir, 'modal-tab2-dark.png') });

    await page.locator('[data-testid="wn-login-tab-team"]').click();
    await page.waitForTimeout(200);
    await page.screenshot({ path: join(modalScreenshotDir, 'modal-tab3-dark.png') });

    await page.evaluate(() => {
      const rootEl = document.querySelector('.wn-v2-root');
      if (rootEl) rootEl.setAttribute('data-wn-theme', 'light');
    });
    console.log('   Saved 6 real DSH modal screenshots (3 tabs x light/dark) to:', modalScreenshotDir);
  }
  await page.keyboard.press('Escape');

  // Filter out the single intentional HTTP 422 wrong-password test logged by Chromium DevTools
  const unexpectedConsoleErrors = consoleErrors.filter(msg => !msg.includes('status of 422'));
  assert.deepEqual(pageErrors, [], `Real DSH pageErrors: ${pageErrors.join('; ')}`);
  assert.deepEqual(unexpectedConsoleErrors, [], `Real DSH consoleErrors: ${unexpectedConsoleErrors.join('; ')}`);
  console.log('6) REAL INSTALLED DESKTOP DSH ISOLATED-PROFILE E2E: 100% PASS (0 console/page errors)!');

  await context.close();
} finally {
  try { if (browser) await browser.close(); } catch { /* ignore */ }
  await stopHost();
  try { if (intranet) await intranet.close(); } catch { /* ignore */ }
  await rm(home, { recursive: true, force: true }).catch(() => {});
}
