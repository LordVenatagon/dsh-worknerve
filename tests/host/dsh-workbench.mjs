import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { access, cp, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';

const root = fileURLToPath(new URL('../../', import.meta.url));
const location = process.env.WORKNERVE_DSH_DESKTOP_ROOT;
if (!location || process.platform !== 'win32') throw Error('Set WORKNERVE_DSH_DESKTOP_ROOT to an approved Windows DSH installation');
const desktop = await realpath(location);
await access(join(desktop, 'DeepSeek Harness.exe'));
const packageName = '@worknerve/dsh-plugin';
const profileName = 'worknerve-workbench';
const scratch = join(root, '.nx');
await mkdir(scratch, { recursive: true });
const scratchRoot = await realpath(scratch);
const home = await mkdtemp(join(scratchRoot, 'dsh-workbench-'));
assert.equal(dirname(await realpath(home)), scratchRoot);
const profile = join(home, 'profiles', profileName);
const plugin = join(profile, 'node_modules', '@worknerve', 'dsh-plugin');
const temp = join(home, 'temp');
const dbPath = join(home, 'worknerve-workbench-r101.sqlite');
const executable = join(desktop, 'DeepSeek Harness.exe');
const cli = join(desktop, 'resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js');
const tracePath = join(home, 'host-trace.log');

let host;
let hostOutput = '';
let allHostOutput = '';
let hostErrors = '';
let exited;

// External synthetic requirements provider: a real loopback HTTP source. Each
// synthetic reschedule update is two page reads; the Host's product adapter
// maps these pages into a read-unit which the real R-101 owner validates/commits.
const sourceUpdates = [
  {
    plannedDate: '2026-12-20', revision: 7,
    occurrence: {
      occurredAt: '2026-12-15T02:30:00Z',
      basis: {
        id: 'SYN-REQ-101-01', label: 'Synthetic loopback requirements source reschedule 1',
        observedAt: '2026-12-15T02:30:05Z', source: 'synthetic-loopback-requirements', version: 1
      }
    }
  },
  {
    plannedDate: '2026-12-22', revision: 8,
    occurrence: {
      occurredAt: '2026-12-15T06:45:00Z',
      basis: {
        id: 'SYN-REQ-101-02', label: 'Synthetic loopback requirements source reschedule 2',
        observedAt: '2026-12-15T06:45:05Z', source: 'synthetic-loopback-requirements', version: 2
      }
    }
  },
  {
    plannedDate: '2026-12-24', revision: 9,
    occurrence: {
      occurredAt: '2026-12-16T02:30:00Z',
      basis: {
        id: 'SYN-REQ-101-03', label: 'Synthetic loopback requirements source reschedule 3',
        observedAt: '2026-12-16T02:30:05Z', source: 'synthetic-loopback-requirements', version: 3
      }
    }
  },
  {
    plannedDate: '2026-12-26', revision: 10,
    occurrence: {
      occurredAt: '2026-12-16T06:45:00Z',
      basis: {
        id: 'SYN-REQ-101-04', label: 'Synthetic loopback requirements source reschedule 4',
        observedAt: '2026-12-16T06:45:05Z', source: 'synthetic-loopback-requirements', version: 4
      }
    }
  }
];
let sourceRequests = 0;
let sourceUpdateIndex = 0;
let activeUpdate = sourceUpdates[0];
let forcedPages = null;
let source;
let sourceUrl;

function reorderedOldUpdate(update, page) {
  // Same semantic observation as update 1, but JSON object keys are reversed
  // throughout occurrence/basis and emitted with pretty-print whitespace.
  return {
    occurrence: {
      basis: {
        version: update.occurrence.basis.version,
        source: update.occurrence.basis.source,
        observedAt: update.occurrence.basis.observedAt,
        label: update.occurrence.basis.label,
        id: update.occurrence.basis.id
      },
      occurredAt: update.occurrence.occurredAt
    },
    items: [{ plannedDate: update.plannedDate, requirementId: 'R-101' }],
    complete: true,
    coverage: 'complete',
    revision: update.revision,
    plannedDate: update.plannedDate,
    requirementId: 'R-101',
    totalPages: 2,
    page
  };
}

async function startSource() {
  source = createServer((incoming, response) => {
    const url = new URL(incoming.url ?? '/', 'http://127.0.0.1');
    if (url.pathname !== '/requirements') {
      response.writeHead(404);
      response.end();
      return;
    }
    sourceRequests += 1;
    const page = Number(url.searchParams.get('page'));
    if (forcedPages) {
      const forced = forcedPages[page - 1];
      response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify(forced, null, 2));
      if (page === 2) forcedPages = null;
      return;
    }
    if (page === 1) activeUpdate = sourceUpdates[Math.min(sourceUpdateIndex, sourceUpdates.length - 1)];
    response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify({
      page, totalPages: 2, requirementId: 'R-101', plannedDate: activeUpdate.plannedDate,
      coverage: 'complete', revision: activeUpdate.revision, complete: true,
      items: [{ requirementId: 'R-101', plannedDate: activeUpdate.plannedDate }],
      occurrence: activeUpdate.occurrence
    }));
    if (page === 2) sourceUpdateIndex += 1;
  });
  await new Promise((resolve, reject) => {
    source.once('error', reject);
    source.listen(0, '127.0.0.1', resolve);
  });
  const address = source.address();
  assert.ok(address && typeof address === 'object');
  sourceUrl = 'http://127.0.0.1:' + address.port + '/requirements';
}

async function prepare() {
  await mkdir(plugin, { recursive: true });
  await mkdir(temp);
  // Load the formal built product package, not a tests/host/fixtures probe.
  await cp(join(root, 'packages/dsh-plugin/dist/dsh'), plugin, { recursive: true });
  const disabled = [
    'session-log-deepseek', 'session-telemetry-otel', 'otel', 'llm-deepseek',
    'llm-deepseek-account', 'llm-pi-ai', 'web-search-deepseek'
  ];
  await writeFile(join(profile, 'package.json'), JSON.stringify({
    name: 'worknerve-workbench-profile', private: true,
    dependencies: { [packageName]: '0.0.0' },
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'] } }
  }));
  await writeFile(join(profile, 'cordis.patch.yml'), [
    ...disabled.map(id => '- id: ' + id + '\n  disabled: true'),
    '- insert:\n    - id: worknerve-workbench\n      name: ' + JSON.stringify(packageName)
  ].join('\n') + '\n');
}

async function startHost() {
  allHostOutput += hostOutput;
  hostOutput = '';
  hostErrors = '';
  host = spawn(executable, [
    '--expose-internals', cli, '--profile', profileName, '--host', '127.0.0.1', '--port', '0', '--no-open'
  ], {
    cwd: home, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      SystemRoot: process.env.SystemRoot, PATH: process.env.PATH, TEMP: temp, TMP: temp,
      DSH_HOME: home, ELECTRON_RUN_AS_NODE: '1',
      WORKNERVE_DSH_WORKBENCH_DB: dbPath,
      WORKNERVE_DSH_WORKBENCH_TRACE: '1',
      WORKNERVE_DSH_SYNTHETIC_SOURCE_URL: sourceUrl,
      // Existing deterministic manual journey keeps polling explicitly off.
      WORKNERVE_DSH_SYNTHETIC_SOURCE_POLL_MS: '0'
    }
  });
  let failure;
  host.once('error', error => { failure = error; });
  exited = new Promise(resolve => host.once('close', resolve));
  host.stdout.setEncoding('utf8').on('data', chunk => { hostOutput += chunk; });
  host.stderr.setEncoding('utf8').on('data', chunk => { hostErrors += chunk; });
  return await waitFor(() => {
    const url = hostOutput.match(/^dsh web:\s+(http:\/\/127\.0\.0\.1:\d+\S*)/m)?.[1];
    return hostOutput.includes('WORKNERVE_DSH_WORKBENCH_READY') && url;
  }, () => failure);
}

async function stopHost() {
  if (!host) return;
  const active = host;
  if (active.exitCode === null && active.signalCode === null) active.kill();
  const stopped = await Promise.race([exited.then(() => true), delay(5000, false, { ref: false })]);
  assert.ok(stopped, 'DSH WorkNerve test Host did not exit');
  host = undefined;
}

let browser;
try {
  await prepare();
  await startSource();
  const launch = new URL(await startHost());
  assert.equal(launch.hostname, '127.0.0.1');
  const origin = launch.origin;

  // Real authenticated peer routes: anonymous requests are rejected and
  // cannot mutate the synthetic source.
  for (const [path, init] of [
    ['/__worknerve_workbench/timeline', undefined],
    ['/__worknerve_workbench/events', undefined],
    ['/__worknerve_workbench/control', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"action":"revoke"}' }]
  ]) {
    const response = await fetch(origin + path, init);
    assert.ok([401, 403].includes(response.status), path + ' must reject anonymous access, got ' + response.status);
  }
  console.log('DSH WorkNerve Host routes reject anonymous timeline/events/control requests.');

  browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const boot = await page.goto(launch.href, { timeout: 20000 }).catch(() => undefined);
  assert.ok(boot?.ok(), 'DSH Web launcher did not authenticate the WorkNerve browser');
  // First launch of this temporary DSH Web profile shows the standard preview
  // notice; dismiss it as a user would before opening the workbench entry.
  await page.waitForTimeout(1200);
  const previewContinue = page.getByRole('button', { name: '继续' });
  if (await previewContinue.isVisible().catch(() => false)) {
    await previewContinue.click();
    await expect(previewContinue).toHaveCount(0, { timeout: 10000 });
  }
  const launcher = page.getByRole('button', { name: 'WorkNerve 需求工作台' });
  await expect(launcher).toBeVisible({ timeout: 20000 });
  console.log('Real DSH Web booted and shows the WorkNerve workbench entry via the shell.overlay slot.');
  await launcher.click();
  const panel = page.locator('[data-worknerve-panel]');
  await expect(panel).toBeVisible();
  await expect(panel.locator('[data-worknerve-mode]')).toContainText('DSH Web · 真实受管 R-101');
  await expect(panel.getByRole('button', { name: '关闭 WorkNerve 工作台' })).toBeFocused();
  await expect(panel.locator('[data-worknerve-calendar]')).toContainText('共享日历');
  await expect(panel.locator('[data-worknerve-day="2026-12-18"]')).toContainText('R-101 原计划');
  await expect(panel.locator('[data-worknerve-requirement="R-101"]')).toContainText('Release preparation');
  const nextNode = panel.locator('[data-worknerve-requirement-row="R-101"] [data-worknerve-next-node]');
  await expect(nextNode).toContainText('Verification');
  await expect(nextNode).toContainText('2026-12-20');
  await expect(panel.locator('[data-worknerve-day="2026-12-20"]')).toContainText('下一节点 Verification');

  // Locate R-101 on the shared calendar and open its detail in place.
  await panel.locator('[data-worknerve-day="2026-12-18"]').click();
  const detail = panel.locator('[data-worknerve-detail="R-101"]');
  await expect(detail).toBeVisible();
  await expect(detail.locator('[data-worknerve-original]')).toContainText('2026-12-18');
  await expect(detail.locator('[data-worknerve-current]')).toContainText('2026-12-18');
  await expect(detail.locator('[data-worknerve-evidence="R-101-V1"]')).toContainText('Implementation checkpoint accepted');
  await expect(detail.locator('[data-worknerve-evidence="R-101-V2"]')).toContainText('Verification readiness evidence');
  // Return to calendar keeps the original requirement focus/position.
  await detail.getByRole('button', { name: '返回日历' }).click();
  await expect(detail).toHaveCount(0);
  await expect(panel.locator('[data-worknerve-requirement="R-101"]')).toBeFocused();
  await panel.locator('[data-worknerve-day="2026-12-18"]').click();
  await expect(detail).toBeVisible();

  // Synthetic source update #1: real store applyReschedule -> real observe invalidation.
  await panel.getByRole('button', { name: '模拟来源改期到 2026-12-20' }).click();
  await expect(detail.locator('[data-worknerve-current]')).toContainText('2026-12-20', { timeout: 10000 });
  expect(sourceRequests).toBe(2);
  await expect(detail.locator('[data-worknerve-original]')).toContainText('2026-12-18');
  await expect(detail).toContainText('改期历史（1 次）');
  await expect(panel.locator('[data-worknerve-day="2026-12-20"]')).toContainText('R-101 改期 1 后计划');
  await expect(panel.locator('[data-worknerve-day="2026-12-22"]')).not.toContainText('R-101 当前计划');
  await detail.locator('[data-worknerve-basis-toggle="1"]').click();
  const basis1 = detail.locator('[data-worknerve-basis-panel="1"]');
  await expect(basis1).toContainText('发生时间（业务时区 Asia/Singapore）');
  await expect(basis1).toContainText('2026-12-15 10:30:00');
  await expect(basis1.getByText('Implementation checkpoint accepted')).toBeVisible();
  await expect(basis1.getByText('Verification readiness evidence')).toBeVisible();
  await expect(basis1).toContainText('2026-12-18 09:00:00');
  await expect(basis1).toContainText('2026-12-18 09:05:00');
  const basis1Source = basis1.locator('[data-worknerve-source-basis="SYN-REQ-101-01"]');
  await expect(basis1Source).toContainText('来源依据（经正式来源读单元提交）');
  await expect(basis1Source).toContainText('Synthetic loopback requirements source reschedule 1');
  await expect(basis1Source).toContainText('synthetic-loopback-requirements');
  await expect(basis1Source).toContainText('2026-12-15 10:30:05');

  // Synthetic source update #2: in-place observe update keeps original plan and open basis.
  await panel.getByRole('button', { name: '模拟来源改期到 2026-12-22' }).click();
  await expect(detail.locator('[data-worknerve-current]')).toContainText('2026-12-22', { timeout: 10000 });
  expect(sourceRequests).toBe(4);
  await expect(detail.locator('[data-worknerve-original]')).toContainText('2026-12-18');
  await expect(detail).toContainText('改期历史（2 次）');
  await expect(panel.locator('[data-worknerve-day="2026-12-22"]')).toContainText('R-101 当前计划');
  await expect(basis1).toBeVisible();
  await expect(basis1).toContainText('2026-12-15 10:30:00');
  await detail.locator('[data-worknerve-basis-toggle="2"]').click();
  const basis2 = detail.locator('[data-worknerve-basis-panel="2"]');
  await expect(basis2).toContainText('2026-12-15 14:45:00');
  await expect(basis2).toContainText('2026-12-22');
  await expect(basis2.getByText('Verification readiness evidence')).toBeVisible();
  await expect(basis2).toContainText('2026-12-18 09:05:00');
  const basis2Source = basis2.locator('[data-worknerve-source-basis="SYN-REQ-101-02"]');
  await expect(basis2Source).toContainText('Synthetic loopback requirements source reschedule 2');
  await expect(basis2Source).toContainText('2026-12-15 14:45:05');
  await page.screenshot({ path: join(scratchRoot, 'worknerve-dsh-workbench.png') }).catch(() => {});

  // Close and reopen: the entry remains discoverable and reads the current persisted baseline.
  await panel.getByRole('button', { name: '关闭 WorkNerve 工作台' }).click();
  await expect(panel).toHaveCount(0);
  await expect(launcher).toBeVisible();
  await expect(launcher).toBeFocused();
  await launcher.click();
  await expect(panel).toBeVisible();
  await expect(panel.locator('[data-worknerve-day="2026-12-22"]')).toContainText('R-101 当前计划', { timeout: 10000 });
  await panel.locator('[data-worknerve-requirement="R-101"]').click();
  const reopenedDetail = panel.locator('[data-worknerve-detail="R-101"]');
  await expect(reopenedDetail.locator('[data-worknerve-original]')).toContainText('2026-12-18');
  await expect(reopenedDetail.locator('[data-worknerve-current]')).toContainText('2026-12-22');
  await expect(reopenedDetail).toContainText('改期历史（2 次）');

  // Revoke the real store grant while an old authorized timeline response is
  // delayed in flight: observe closes revoked immediately, and the late old
  // response must not resurrect restricted content in DSH Web.
  let releaseOld;
  let oldFetched;
  const oldGate = new Promise(resolve => { releaseOld = resolve; });
  const oldReached = new Promise(resolve => { oldFetched = resolve; });
  await page.route('**/__worknerve_workbench/timeline?scope=active', async route => {
    const response = await route.fetch();
    oldFetched();
    await oldGate;
    await route.fulfill({ response }).catch(() => {});
  });
  try {
    await panel.getByRole('button', { name: '关闭 WorkNerve 工作台' }).click();
    await expect(panel).toHaveCount(0);
    await launcher.click();
    await expect(panel).toBeVisible();
    await oldReached;
    // Authenticated peer route (same browser cookies + Origin) triggers the
    // real store revoke while the old query response is still held.
    const revokeResponse = await page.request.post(origin + '/__worknerve_workbench/control', {
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      data: { action: 'revoke' }
    });
    expect(revokeResponse.ok()).toBeTruthy();
    await expect(panel.locator('[data-worknerve-revoked]')).toBeVisible({ timeout: 10000 });
    await expect(panel).not.toContainText('Release preparation');
    await expect(panel.locator('[data-worknerve-detail]')).toHaveCount(0);
    releaseOld();
    await page.waitForTimeout(300);
    await expect(panel.locator('[data-worknerve-revoked]')).toBeVisible();
    await expect(panel).not.toContainText('Release preparation');
    await expect(panel).not.toContainText('Verification readiness evidence');
    await expect(panel.locator('[data-worknerve-detail]')).toHaveCount(0);
  } finally {
    releaseOld();
    await page.unrouteAll({ behavior: 'wait' }).catch(() => {});
  }
  await expect(panel.getByRole('button', { name: '模拟恢复授权' })).toBeVisible();
  await waitFor(() => hostOutput.includes('WORKNERVE_DSH_OBSERVER_CLOSED revoked'));
  console.log('Real store revoke closed the real observe Snapshot as revoked and cleared the DSH UI.');

  // Re-grant + reconnect: a fresh authorized handle receives the new baseline.
  await panel.getByRole('button', { name: '模拟恢复授权' }).click();
  await expect(panel.locator('[data-worknerve-notice]')).toContainText('已恢复授权');
  await panel.getByRole('button', { name: '重新连接并读取' }).click();
  await expect(panel.locator('[data-worknerve-status]')).toContainText('读取完成', { timeout: 10000 });
  await expect(panel.locator('[data-worknerve-day="2026-12-22"]')).toContainText('R-101 当前计划');
  await expect(panel).toContainText('Release preparation');

  // Real Host process restart on the same DSH_HOME / synthetic SQLite database.
  await stopHost();
  const relaunched = new URL(await startHost());
  const reopened = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const reboot = await reopened.goto(relaunched.href, { timeout: 20000 }).catch(() => undefined);
  assert.ok(reboot?.ok(), 'DSH Web relaunch did not authenticate after Host restart');
  await reopened.waitForTimeout(1200);
  const previewAgain = reopened.getByRole('button', { name: '继续' });
  if (await previewAgain.isVisible().catch(() => false)) {
    await previewAgain.click();
    await expect(previewAgain).toHaveCount(0, { timeout: 10000 });
  }
  const relauncher = reopened.getByRole('button', { name: 'WorkNerve 需求工作台' });
  await expect(relauncher).toBeVisible({ timeout: 20000 });
  await relauncher.click();
  const repanel = reopened.locator('[data-worknerve-panel]');
  await expect(repanel.locator('[data-worknerve-day="2026-12-22"]')).toContainText('R-101 当前计划', { timeout: 10000 });
  await repanel.locator('[data-worknerve-requirement="R-101"]').click();
  const redetail = repanel.locator('[data-worknerve-detail="R-101"]');
  await expect(redetail.locator('[data-worknerve-original]')).toContainText('2026-12-18');
  await expect(redetail.locator('[data-worknerve-current]')).toContainText('2026-12-22');
  await expect(redetail).toContainText('改期历史（2 次）');
  await redetail.locator('[data-worknerve-basis-toggle="2"]').click();
  await expect(redetail.locator('[data-worknerve-basis-panel="2"]')).toContainText('2026-12-15 14:45:00');
  await expect(redetail.locator('[data-worknerve-basis-panel="2"]').getByText('Verification readiness evidence')).toBeVisible();
  await expect(redetail.locator('[data-worknerve-basis-panel="2"] [data-worknerve-source-basis="SYN-REQ-101-02"]'))
    .toContainText('Synthetic loopback requirements source reschedule 2');

  // F-109-01: after a real Host process restart with the same SQLite receipts,
  // the next two source observations (12-24, 12-26) must commit on their first
  // request without command conflict and without skipping an intermediate update.
  await repanel.getByRole('button', { name: '模拟来源改期到 2026-12-24' }).click();
  await expect(redetail.locator('[data-worknerve-current]')).toContainText('2026-12-24', { timeout: 10000 });
  expect(sourceRequests).toBe(6);
  await expect(redetail.locator('[data-worknerve-original]')).toContainText('2026-12-18');
  await expect(redetail).toContainText('改期历史（3 次）');
  await expect(repanel.locator('[data-worknerve-day="2026-12-24"]')).toContainText('R-101 当前计划');
  await redetail.locator('[data-worknerve-basis-toggle="3"]').click();
  const basis3 = redetail.locator('[data-worknerve-basis-panel="3"]');
  await expect(basis3).toContainText('2026-12-16 10:30:00');
  await expect(basis3.locator('[data-worknerve-source-basis="SYN-REQ-101-03"]'))
    .toContainText('Synthetic loopback requirements source reschedule 3');
  await expect(basis3.locator('[data-worknerve-source-basis="SYN-REQ-101-03"]')).toContainText('2026-12-16 10:30:05');

  await repanel.getByRole('button', { name: '模拟来源改期到 2026-12-26' }).click();
  await expect(redetail.locator('[data-worknerve-current]')).toContainText('2026-12-26', { timeout: 10000 });
  expect(sourceRequests).toBe(8);
  await expect(redetail.locator('[data-worknerve-original]')).toContainText('2026-12-18');
  await expect(redetail).toContainText('改期历史（4 次）');
  await expect(repanel.locator('[data-worknerve-day="2026-12-26"]')).toContainText('R-101 当前计划');
  await expect(basis3).toBeVisible();
  await redetail.locator('[data-worknerve-basis-toggle="4"]').click();
  const basis4 = redetail.locator('[data-worknerve-basis-panel="4"]');
  await expect(basis4).toContainText('2026-12-16 14:45:00');
  await expect(basis4.locator('[data-worknerve-source-basis="SYN-REQ-101-04"]'))
    .toContainText('Synthetic loopback requirements source reschedule 4');
  await expect(basis4.locator('[data-worknerve-source-basis="SYN-REQ-101-04"]')).toContainText('2026-12-16 14:45:05');
  // Reopen page to confirm all four ordered updates persist in the same SQLite.
  await reopened.reload({ timeout: 20000 });
  await reopened.waitForTimeout(1200);
  const previewAfter = reopened.getByRole('button', { name: '继续' });
  if (await previewAfter.isVisible().catch(() => false)) await previewAfter.click();
  const launcherAfter = reopened.getByRole('button', { name: 'WorkNerve 需求工作台' });
  await expect(launcherAfter).toBeVisible({ timeout: 20000 });
  await launcherAfter.click();
  const panelAfter = reopened.locator('[data-worknerve-panel]');
  await expect(panelAfter.locator('[data-worknerve-day="2026-12-26"]')).toContainText('R-101 当前计划', { timeout: 10000 });
  await panelAfter.locator('[data-worknerve-requirement="R-101"]').click();
  const detailAfter = panelAfter.locator('[data-worknerve-detail="R-101"]');
  await expect(detailAfter.locator('[data-worknerve-original]')).toContainText('2026-12-18');
  await expect(detailAfter.locator('[data-worknerve-current]')).toContainText('2026-12-26');
  await expect(detailAfter).toContainText('改期历史（4 次）');
  await detailAfter.locator('[data-worknerve-basis-toggle="4"]').click();
  await expect(detailAfter.locator('[data-worknerve-basis-panel="4"] [data-worknerve-source-basis="SYN-REQ-101-04"]'))
    .toContainText('Synthetic loopback requirements source reschedule 4');

  // F-109-02: after 4 newer commits, resend the old 12-20 observation with only
  // JSON key order reversed (and pretty-print whitespace). Identity is canonical:
  // exact receipt replay, no new command/event, no reverted current plan, no observe churn.
  const traceBeforeReplay = allHostOutput + hostOutput;
  const snapshotCount = text => (text.match(/WORKNERVE_DSH_SNAPSHOT /g) ?? []).length;
  const invalidateCount = text => (text.match(/WORKNERVE_DSH_INVALIDATE /g) ?? []).length;
  const snapshotsBefore = snapshotCount(traceBeforeReplay);
  const invalidatesBefore = invalidateCount(traceBeforeReplay);
  forcedPages = [
    reorderedOldUpdate(sourceUpdates[0], 1),
    reorderedOldUpdate(sourceUpdates[0], 2)
  ];
  const replayResponse = await reopened.request.post(relaunched.origin + '/__worknerve_workbench/control', {
    headers: { Origin: relaunched.origin, 'Content-Type': 'application/json' },
    data: { action: 'reschedule' }
  });
  expect(replayResponse.ok()).toBeTruthy();
  const replayBody = await replayResponse.json();
  assert.equal(replayBody.ok, true);
  assert.equal(replayBody.result.status, 'ok');
  assert.equal(replayBody.result.replayed, true);
  expect(sourceRequests).toBe(10);
  await reopened.waitForTimeout(300);
  const traceAfterReplay = allHostOutput + hostOutput;
  assert.equal(snapshotCount(traceAfterReplay), snapshotsBefore, 'reordered old observation replay must not emit a snapshot');
  assert.equal(invalidateCount(traceAfterReplay), invalidatesBefore, 'reordered old observation replay must not invalidate observe');
  assert.equal(traceAfterReplay.includes('conflict'), false);
  await expect(detailAfter.locator('[data-worknerve-current]')).toContainText('2026-12-26');
  await expect(detailAfter.locator('[data-worknerve-original]')).toContainText('2026-12-18');
  await expect(detailAfter).toContainText('改期历史（4 次）');
  await expect(detailAfter.locator('[data-worknerve-change]')).toHaveCount(4);

  const completeTrace = allHostOutput + hostOutput;
  await writeFile(tracePath, completeTrace).catch(() => {});
  const evidenceMarkers = [
    'WORKNERVE_DSH_WORKBENCH_READY',
    'WORKNERVE_DSH_SNAPSHOT',
    'WORKNERVE_DSH_INVALIDATE',
    'WORKNERVE_DSH_SOURCE_READUNIT loopback-http-synthetic-requirements 2026-12-20 2026-12-15T02:30:00Z SYN-REQ-101-01 ok',
    'WORKNERVE_DSH_SOURCE_READUNIT loopback-http-synthetic-requirements 2026-12-22 2026-12-15T06:45:00Z SYN-REQ-101-02 ok',
    'WORKNERVE_DSH_SOURCE_READUNIT loopback-http-synthetic-requirements 2026-12-24 2026-12-16T02:30:00Z SYN-REQ-101-03 ok',
    'WORKNERVE_DSH_SOURCE_READUNIT loopback-http-synthetic-requirements 2026-12-26 2026-12-16T06:45:00Z SYN-REQ-101-04 ok',
    'WORKNERVE_DSH_OBSERVER_CLOSED revoked',
    'WORKNERVE_DSH_SYNTHETIC_GRANT ok'
  ];
  for (const marker of evidenceMarkers) assert.ok(completeTrace.includes(marker), 'host trace missing ' + marker);
  assert.equal(completeTrace.includes('conflict'), false, 'post-restart source updates must not hit command conflict');
  console.log('DSH Web + WorkNerve real managed R-101 journey passed (reschedule x2, basis, close/reopen, revoke, regrant, Host restart).');
  console.log('DSH Host trace markers: ' + evidenceMarkers.join(' | '));
} catch (error) {
  const safe = hostErrors.trim().split(/\r?\n/).slice(-8).join('\n').replace(/https?:\/\/\S+/g, '[url omitted]');
  if (safe) console.error(safe);
  throw error;
} finally {
  try {
    await browser?.close();
  } finally {
    try { await stopHost(); } catch { /* preserve cleanup failure below */ }
    if (source) await new Promise(resolve => source.close(() => resolve()));
    assert.equal(dirname(await realpath(home)), scratchRoot);
    await rm(home, { recursive: true, force: true });
  }
}

async function waitFor(observe, failure) {
  for (let elapsed = 0; elapsed < 20000; elapsed += 100) {
    const result = observe();
    if (result) return result;
    if (failure?.()) throw failure();
    if (host?.exitCode !== null && host?.signalCode !== null) break;
    await delay(100);
  }
  throw Error('DSH Web did not reach the expected WorkNerve state');
}
