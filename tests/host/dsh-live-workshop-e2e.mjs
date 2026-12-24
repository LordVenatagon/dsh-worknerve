// Real Live-LLM Workshop-in-DSH -> Enterprise Adapter Production -> External Approval
// -> Real Installation into DSH -> Real Business Information Consumption Verification.
//
// Run with:
//   $env:WORKNERVE_DSH_DESKTOP_ROOT = 'D:\tools\dsh'
//   node tests/host/dsh-live-workshop-e2e.mjs
//
// Uses the user's locally configured DSH LLM model in an ISOLATED temp DSH_HOME
// (never mutates %USERPROFILE%\.dsh, shreds temporary credential copy on exit,
// disables unrelated tools/MCPs to minimize token usage, and prints exact token
// & tool-call telemetry).

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';
import {
  findForbiddenSecretPath,
  validateAssetPackageManifest
} from '../../packages/contracts/src/adapter-sdk.ts';
import { startSimulatedIntranet } from '../fixtures/simulated-intranet.mjs';

if (process.platform !== 'win32' || !process.env.WORKNERVE_DSH_DESKTOP_ROOT) {
  throw new Error('Set WORKNERVE_DSH_DESKTOP_ROOT (e.g. $env:WORKNERVE_DSH_DESKTOP_ROOT = "D:\\tools\\dsh")');
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const cliScript = join(root, 'scripts', 'worknerve-enterprise.mjs');
const scratchBase = await realpath(tmpdir());
const workDir = await mkdtemp(join(scratchBase, 'worknerve-live-workshop-e2e-'));
const stateDir = join(workDir, 'dsh-state');
const t0 = Date.now();
const elapsed = () => `${Date.now() - t0}ms`;

async function startLiveWorkshopDsh(endpointsPath) {
  const args = [
    cliScript, 'start-dsh',
    '--state', stateDir,
    '--endpoints', endpointsPath,
    '--subject', 'zhou',
    '--live-llm',
    '--use-host-dsh-llm',
    '--machine-json'
  ];
  if (process.env.WORKNERVE_LIVE_PROVIDER) args.push('--provider', process.env.WORKNERVE_LIVE_PROVIDER);
  if (process.env.WORKNERVE_LIVE_MODEL) args.push('--model', process.env.WORKNERVE_LIVE_MODEL);

  const launcher = spawn(process.execPath, args, {
    cwd: root,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: process.env
  });

  const exited = new Promise(resolvePromise => launcher.once('close', code => resolvePromise(code)));
  let stderr = '';
  launcher.stderr.setEncoding('utf8').on('data', d => { stderr += d; });
  const listeners = new Set();
  let buf = '';
  const url = await new Promise((resolvePromise, rejectPromise) => {
    const timer = setTimeout(() => rejectPromise(new Error(`Live DSH start timeout. stderr: ${stderr}`)), 45_000);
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
    launcher.once('close', code => {
      clearTimeout(timer);
      rejectPromise(new Error(`Live DSH exited early (${code}): ${stderr}`));
    });
  });

  function sendOp(cmdLine) {
    return new Promise((resolvePromise, rejectPromise) => {
      const timer = setTimeout(() => {
        listeners.delete(onLine);
        rejectPromise(new Error(`Timeout on cmd: ${cmdLine}`));
      }, 30_000);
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
    assert.equal(code, 0, `Expected clean live DSH exit 0, got ${code}; stderr=${stderr}`);
  }

  return { url, origin: new URL(url).origin, sendOp, stop };
}

async function openHeadlessDshChat(url, origin) {
  const args = [
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
    '--no-proxy-server',
    '--disable-gpu'
  ];
  let browser;
  let lastErr;
  for (const opts of [
    { channel: 'chrome', headless: true, args },
    { headless: true, args },
    { channel: 'msedge', headless: true, args }
  ]) {
    try {
      browser = await chromium.launch(opts);
      break;
    } catch (err) {
      lastErr = err;
    }
  }
  if (!browser) throw lastErr ?? new Error('Unable to launch headless Chromium');
  const context = await browser.newContext({
    locale: 'zh-CN',
    viewport: { width: 1280, height: 860 },
    serviceWorkers: 'block'
  });
  await context.route('**/*', route => (
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort()
  ));
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  const continueBtn = page.getByRole('button', { name: '继续', exact: true });
  try {
    await continueBtn.waitFor({ state: 'visible', timeout: 10_000 });
    await continueBtn.click();
  } catch {
    // No welcome gate shown
  }
  const sendChat = async text => {
    const editor = page.locator('[contenteditable=true]').first();
    await editor.waitFor({ state: 'visible', timeout: 15_000 });
    await editor.click();
    await page.keyboard.insertText(text);
    await page.keyboard.press('Enter');
  };
  return { browser, page, sendChat };
}

async function waitForMetricsCondition(dsh, predicate, { timeoutMs = 120_000, failFast } = {}) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    const res = await dsh.sendOp('metrics');
    assert.equal(res.ok, true);
    last = res.data;
    if (predicate(last)) return last;
    if (failFast && failFast(last)) {
      throw new Error(`Live LLM turn ended without meeting condition. Metrics: ${JSON.stringify(last)}`);
    }
    await new Promise(r => setTimeout(r, 1200));
  }
  throw new Error(`Timed out waiting for live LLM Workshop completion. Last metrics: ${JSON.stringify(last)}`);
}

const intranet = await startSimulatedIntranet();
const endpointsPath = join(workDir, 'endpoints.json');
await writeFile(endpointsPath, JSON.stringify({
  instances: {
    'acme-portal': { baseUrl: intranet.portal.baseUrl, pluginId: 'enterprise.acme.portal' },
    'acme-gitlab': { baseUrl: intranet.gitlab.baseUrl, pluginId: 'public.gitlab', tokenHeader: 'private-token' },
    'acme-jenkins-sit': { baseUrl: intranet.jenkinsSit.baseUrl, pluginId: 'public.jenkins', tokenHeader: 'basic' },
    'acme-jenkins-prod': { baseUrl: intranet.jenkinsProd.baseUrl, pluginId: 'public.jenkins', tokenHeader: 'basic' },
    'acme-cal-public': { baseUrl: intranet.ical.baseUrl, pluginId: 'public.ical', path: '/public-holidays.ics' },
    'acme-cal-enterprise': { baseUrl: intranet.ical.baseUrl, pluginId: 'public.ical', path: '/enterprise-freeze.ics', tokenHeader: 'bearer' }
  }
}, null, 2));

const dsh = await startLiveWorkshopDsh(endpointsPath);
let browser;
try {
  // Confirm NO enterprise adapter is installed before the Workshop runs.
  const preStatus = await dsh.sendOp('status');
  assert.equal(preStatus.ok, true);
  assert.equal(preStatus.data.enterprisePackage, null, 'Must start with zero installed enterprise adapters');
  assert.equal(preStatus.data.skills.verified, true);
  assert.equal(preStatus.data.skills.count, 3);
  console.log(`[Phase 1 Ready ${elapsed()}] Installed DSH booted with live LLM + 3 bundled skills + 0 pre-installed adapters`);

  // === PHASE 2: Real LLM inside Installed DSH runs Workshop tools & SDK to PRODUCE an Enterprise Adapter ===
  const chat = await openHeadlessDshChat(dsh.url, dsh.origin);
  browser = chat.browser;

  const workshopPrompt = [
    '请作为 WorkNerve 企业工作坊，严格只依次调用以下 3 个工具并产出一个零秘密、待外部审批的企业级 Adapter 候选包（无需调用 worknerve_enterprise_workshop，也不要重复调用）：',
    '1) 先调用 worknerve_workshop_discover 获取 SDK 插件、allowedOperations 和必填字段模板。',
    `2) 调用 worknerve_workshop_probe_portal 探索自研需求与待办平台：url="${intranet.portal.baseUrl}/portal"，loginUrl="${intranet.portal.baseUrl}/login"，readProbes=["POST:/api/req/query","POST:/api/req/approve"]，label="Acme自研平台"，version="acme-portal-1.0"。`,
    '3) 调用 worknerve_workshop_assemble_adapter 组装 packageId="enterprise.acme.live"、packageVersion="1.0.0" 的 6 层企业级 Adapter 候选包，必须包含以下全部 6 个实例：',
    `   - inst-portal / sourceInstanceId="acme-portal" / pluginId="enterprise.acme.portal" / authMode="browser-session" / allowedHosts=["${intranet.portal.host}"] / allowedOperations=["portal.req.query","portal.todo.list"] / targetPlatformVersion="acme-portal-1.0"`,
    `   - inst-gitlab / sourceInstanceId="acme-gitlab" / pluginId="public.gitlab" / authMode="token" / allowedHosts=["${intranet.gitlab.host}"] / allowedOperations=["gitlab.version.read","gitlab.branches.list","gitlab.merge_requests.list","gitlab.commits.list"] / scopeConfig={"project":"pay"} / targetPlatformVersion="gitlab-15.11"`,
    `   - inst-jk-sit / sourceInstanceId="acme-jenkins-sit" / pluginId="public.jenkins" / environment="sit" / authMode="token" / allowedHosts=["${intranet.jenkinsSit.host}"] / allowedOperations=["jenkins.info.read","jenkins.job.builds.list"] / scopeConfig={"job":"pay-sit"} / targetPlatformVersion="jenkins-2.387"`,
    `   - inst-jk-prod / sourceInstanceId="acme-jenkins-prod" / pluginId="public.jenkins" / environment="prod" / authMode="token" / allowedHosts=["${intranet.jenkinsProd.host}"] / allowedOperations=["jenkins.info.read","jenkins.job.builds.list"] / scopeConfig={"job":"pay-prod"} / targetPlatformVersion="jenkins-2.440"`,
    `   - inst-cal-pub / sourceInstanceId="acme-cal-public" / pluginId="public.ical" / authMode="public" / allowedHosts=["${intranet.ical.host}"] / allowedOperations=["calendar.feed.read"] / scopeConfig={"calendarRole":"public-statutory","from":"2026-12-01","through":"2027-01-31","businessTimeZone":"Asia/Shanghai"}`,
    `   - inst-cal-corp / sourceInstanceId="acme-cal-enterprise" / pluginId="public.ical" / authMode="token" / allowedHosts=["${intranet.ical.host}"] / allowedOperations=["calendar.feed.read"] / scopeConfig={"calendarRole":"enterprise-freeze","from":"2026-12-01","through":"2027-01-31","businessTimeZone":"Asia/Shanghai"}`,
    '   并包含：semantics（记录 acme-portal 状态码 30=测试中未完成）、correlationRules（todo requirementRef->work.requirement[exact-display-id], code.branch branch (REQ-\\d+)->work.requirement[exact-display-id], code.merge-request title (TODO-\\d+)->work.task[exact-display-id], delivery.build commitSha->code.merge-request[commit-sha], delivery.build branch->code.branch[branch-name]）、standards（Git提交规范需含TODO编号）、calendarPolicy（Asia/Shanghai, freezeBlocksRelease=true）和 authorities（acme-portal 对 work.requirement 的 state.completion 具权威性）。',
    '完成后请简洁汇报 manifestPath 和 digest。'
  ].join('\n');

  await chat.sendChat(workshopPrompt);

  // Wait until the real LLM completes its turn after producing the candidate adapter artifact!
  const buildMetrics = await waitForMetricsCondition(
    dsh,
    m => m.producedArtifacts.length >= 1 && m.turnsCompleted >= 1,
    { timeoutMs: 120_000, failFast: m => m.turnsCompleted >= 1 && m.producedArtifacts.length === 0 }
  );

  // Verify the LLM actually called discover, probe_portal, and assemble_adapter!
  const calledTools = buildMetrics.toolCalls.map(t => t.tool);
  assert.ok(calledTools.includes('worknerve_workshop_discover'), `Expected discover tool call, got: ${calledTools.join(', ')}`);
  assert.ok(calledTools.includes('worknerve_workshop_probe_portal'), `Expected probe_portal tool call, got: ${calledTools.join(', ')}`);
  assert.ok(calledTools.includes('worknerve_workshop_assemble_adapter'), `Expected assemble_adapter tool call, got: ${calledTools.join(', ')}`);
  assert.equal(intranet.stats.approveCalls.length, 0, 'L2 write guard must block /api/req/approve during live LLM exploration');

  // Verify hard governance: LLM NEVER self-approved or self-installed!
  const midStatus = await dsh.sendOp('status');
  assert.equal(midStatus.data.enterprisePackage, null, 'LLM must NEVER self-approve or auto-install the produced adapter');

  const artifact = buildMetrics.producedArtifacts[buildMetrics.producedArtifacts.length - 1];
  const producedManifest = JSON.parse(await readFile(artifact.manifestPath, 'utf8'));
  assert.equal(findForbiddenSecretPath(producedManifest), undefined, 'LLM-produced manifest must contain ZERO secrets');
  const schemaCheck = validateAssetPackageManifest(producedManifest);
  assert.equal(schemaCheck.ok, true, `LLM-produced manifest failed schema check: ${JSON.stringify(schemaCheck)}`);

  const localCookiePath = buildMetrics.capturedCookiePaths[intranet.portal.host];
  assert.ok(localCookiePath, 'Auth-B cookie must have been captured locally during LLM browser probe');
  const localCookie = JSON.parse(await readFile(localCookiePath, 'utf8'));
  assert.ok(localCookie.cookieHeader && localCookie.cookieHeader.includes('SID='));

  console.log(`[Phase 2 PASS ${elapsed()}] Live LLM Workshop produced candidate Enterprise Adapter!`);
  console.log(`  Package: ${artifact.packageId}@${artifact.packageVersion}`);
  console.log(`  Digest:  ${artifact.digest}`);
  console.log(`  Path:    ${artifact.manifestPath}`);
  console.log(`  Topology instances: ${producedManifest.topology.length}, Rules: ${producedManifest.correlationRules.length}, Standards: ${producedManifest.standards.length}`);
  console.log(`  Build LLM usage: turns=${buildMetrics.turnsCompleted}, steps=${buildMetrics.llmSteps}, inputTokens=${buildMetrics.inputTokens}, cachedInput=${buildMetrics.cachedInputTokens}, outputTokens=${buildMetrics.outputTokens}, reasoning=${buildMetrics.reasoningTokens}, totalTokens=${buildMetrics.totalTokens}`);
  console.log(`  Tool calls (${buildMetrics.toolCalls.length}): ${buildMetrics.toolCalls.map(t => `${t.tool}(${t.ok ? 'ok' : 'err'},${t.durationMs}ms)`).join(' -> ')}`);

  // === PHASE 3: External Human Approval + Real Installation of LLM-Produced Adapter into DSH ===
  const instRes = await dsh.sendOp(`install "${artifact.manifestPath}" ${artifact.digest} maintainer-zhou`);
  assert.equal(instRes.ok, true, `Failed to install LLM-produced adapter: ${JSON.stringify(instRes)}`);
  assert.equal((await dsh.sendOp('grant zhou')).ok, true);
  assert.equal((await dsh.sendOp(`set-cookie zhou acme-portal "${localCookie.cookieHeader}" 2099-01-01T00:00:00Z`)).ok, true);
  assert.equal((await dsh.sendOp(`set-token zhou acme-gitlab ${intranet.credentials.gitlabToken}`)).ok, true);
  assert.equal((await dsh.sendOp(`set-token zhou acme-jenkins-sit ${intranet.credentials.jenkinsSitSecret}`)).ok, true);
  assert.equal((await dsh.sendOp(`set-token zhou acme-jenkins-prod ${intranet.credentials.jenkinsProdSecret}`)).ok, true);
  assert.equal((await dsh.sendOp(`set-token zhou acme-cal-enterprise ${intranet.credentials.enterpriseCalToken}`)).ok, true);

  // Verify live connection checks & read-only sync using the LLM-produced Enterprise Adapter!
  const chkRes = await dsh.sendOp('check zhou');
  assert.equal(chkRes.ok, true, `check failed: ${JSON.stringify(chkRes)}`);
  assert.equal(chkRes.data.allOk, true, `Expected all 6 sources healthy: ${JSON.stringify(chkRes.data.results)}`);

  const syncRes = await dsh.sendOp('sync zhou');
  assert.equal(syncRes.ok, true, `sync failed: ${JSON.stringify(syncRes)}`);
  assert.equal(syncRes.data.allOk, true, `Expected all synced capabilities ok: ${JSON.stringify(syncRes.data.results)}`);

  const graphRes = await dsh.sendOp('graph zhou');
  assert.equal(graphRes.ok, true);
  const g = graphRes.data.graph;
  assert.ok(g.requirements.some(r => r.displayId === 'REQ-501' && r.state.completion === 'not-complete'), 'Must retrieve REQ-501 as not-complete');
  assert.ok(g.standaloneTasks.some(t => t.displayId === 'TODO-802' && !t.requirementRef), 'Must retrieve standalone todo TODO-802');
  assert.ok(g.linkedTasks.some(t => t.displayId === 'TODO-801' && t.requirementRef === 'REQ-501'), 'Must retrieve linked task TODO-801');
  assert.ok(g.codeActivities.length > 0, 'Must retrieve GitLab code activities');
  assert.ok(g.deliveryRecords.length >= 2, 'Must retrieve multi-Jenkins SIT & PROD builds');
  assert.ok(
    g.multiHopChains.length >= 1,
    `Must stitch multi-hop Jenkins -> GitLab -> Todo/Requirement chain using LLM-authored rules; rules=${JSON.stringify(producedManifest.correlationRules)} relations=${JSON.stringify(g.relations)}`
  );

  const stdRes = await dsh.sendOp('standards zhou');
  assert.equal(stdRes.ok, true);
  assert.ok(stdRes.data.assets.standards.length >= 1, 'Must project LLM-authored enterprise standards');
  assert.equal(stdRes.data.assets.calendarPolicy?.freezeBlocksRelease, true, 'Must project enterprise freeze calendarPolicy');

  console.log(`[Phase 3 PASS ${elapsed()}] LLM-produced Adapter installed into real DSH & verified live data retrieval!`);
  console.log(`  Retrieved: reqs=${g.requirements.length}, standaloneTodos=${g.standaloneTasks.length}, linkedTasks=${g.linkedTasks.length}, code=${g.codeActivities.length}, builds=${g.deliveryRecords.length}, multiHopChains=${g.multiHopChains.length}`);

  // === PHASE 4: Real Live-LLM User Query inside DSH Web consuming the Installed Adapter ===
  const prevTurns = buildMetrics.turnsCompleted;
  await chat.sendChat('企业级 Adapter 已经审批安装并同步完成。请调用 worknerve_enterprise_workshop(command="todo") 查询我当前的独立待办和需求多跳交付链，简洁列出结果。');

  const finalMetrics = await waitForMetricsCondition(
    dsh,
    m => m.turnsCompleted >= prevTurns + 1 && m.toolCalls.some(t => t.tool === 'worknerve_enterprise_workshop' && t.ok),
    { timeoutMs: 90_000, failFast: m => m.turnsCompleted >= prevTurns + 1 && !m.toolCalls.some(t => t.tool === 'worknerve_enterprise_workshop' && t.ok) }
  );

  // Wait for React to paint the final visible assistant message (avoid matching collapsed reasoning spans)!
  await expect(chat.page.locator('strong, code, li, p', { hasText: 'TODO-802' }).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });
  await expect(chat.page.locator('strong, code, li, p', { hasText: 'REQ-501' }).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });

  console.log(`[Phase 4 PASS ${elapsed()}] Live DSH Web chat consumed the LLM-produced Adapter and answered user query!`);
  console.log(`  TOTAL E2E LLM usage: turns=${finalMetrics.turnsCompleted}, steps=${finalMetrics.llmSteps}, inputTokens=${finalMetrics.inputTokens}, cachedInput=${finalMetrics.cachedInputTokens}, outputTokens=${finalMetrics.outputTokens}, reasoning=${finalMetrics.reasoningTokens}, totalTokens=${finalMetrics.totalTokens}`);
  console.log(`  All tool calls (${finalMetrics.toolCalls.length}): ${finalMetrics.toolCalls.map(t => `${t.tool}(${t.ok ? 'ok' : 'err'},${t.durationMs}ms)`).join(' -> ')}`);
  console.log(`ALL 4 LIVE-LLM WORKSHOP-TO-DSH E2E PHASES PASSED (${elapsed()})`);
} finally {
  await browser?.close();
  await dsh.stop();
  await intranet.close();
  await rm(workDir, { recursive: true, force: true });
}
