import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { access, cp, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';
import {
  createBuiltinSyntheticRequirementsSource,
  createManagedBackendRuntime,
  readRequirementReadUnit,
  sourceCommandIdentity
} from '../../packages/dsh-plugin/dist/backend.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const location = process.env.WORKNERVE_DSH_DESKTOP_ROOT;
if (!location || process.platform !== 'win32') throw Error('Set WORKNERVE_DSH_DESKTOP_ROOT to an approved Windows DSH installation');
const desktop = await realpath(location);
await access(join(desktop, 'DeepSeek Harness.exe'));
const packageName = '@worknerve/dsh-plugin';
const profileName = 'worknerve-source-sync';
const scratch = join(root, '.nx');
await mkdir(scratch, { recursive: true });
const scratchRoot = await realpath(scratch);
const home = await mkdtemp(join(scratchRoot, 'dsh-source-sync-'));
assert.equal(dirname(await realpath(home)), scratchRoot);
const profile = join(home, 'profiles', profileName);
const plugin = join(profile, 'node_modules', '@worknerve', 'dsh-plugin');
const temp = join(home, 'temp');
const dbPath = join(home, 'worknerve-source-sync-r101.sqlite');
const executable = join(desktop, 'DeepSeek Harness.exe');
const cli = join(desktop, 'resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js');

// Independent external synthetic requirements source. It serves the currently
// published observation on every poll; the poller (not a user click) drives
// commits. Revision increases 7..11; an old-revision different observation and
// an HTTP outage are injected to verify stale/failure fencing and recovery.
const updates = [
  ['2026-12-20', 7, '2026-12-15T02:30:00Z', 'AUTO-1', 1],
  ['2026-12-22', 8, '2026-12-15T06:45:00Z', 'AUTO-2', 2],
  ['2026-12-24', 9, '2026-12-16T02:30:00Z', 'AUTO-3', 3],
  ['2026-12-26', 10, '2026-12-16T06:45:00Z', 'AUTO-4', 4],
  ['2026-12-28', 11, '2026-12-17T02:30:00Z', 'AUTO-5', 5],
  ['2026-12-30', 12, '2026-12-17T06:45:00Z', 'AUTO-6', 6]
].map(([plannedDate, revision, occurredAt, id, version]) => {
  const observedAt = new Date(Date.parse(occurredAt) + 5000).toISOString().replace('.000Z', 'Z');
  return {
    plannedDate, revision,
    occurrence: {
      occurredAt,
      basis: {
        id, label: 'Auto loopback source update ' + id, observedAt,
        source: 'synthetic-auto-requirements', version
      }
    }
  };
});
const staleOldRevision = {
  plannedDate: '2026-12-31', revision: 7,
  occurrence: {
    occurredAt: '2026-12-15T02:30:00Z',
    basis: {
      id: 'AUTO-OLD-7', label: 'Stale old-revision source observation', observedAt: '2026-12-15T02:30:05Z',
      source: 'synthetic-auto-requirements', version: 1
    }
  }
};
let published = updates[0];
let sourceFail = false;
let sourceRequests = 0;
let holdNextPage2 = false;
let page2EnteredResolve;
let releaseHeldPage2;
let page2Entered;
let source;
let sourceUrl;
let host;
let hostOutput = '';
let allHostOutput = '';
let hostErrors = '';
let exited;

async function startSource() {
  source = createServer(async (incoming, response) => {
    const url = new URL(incoming.url ?? '/', 'http://127.0.0.1');
    if (url.pathname !== '/requirements') {
      response.writeHead(404).end();
      return;
    }
    sourceRequests += 1;
    if (sourceFail) {
      response.writeHead(503, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }).end('temporarily unavailable');
      return;
    }
    const page = Number(url.searchParams.get('page'));
    if (page === 2 && holdNextPage2) {
      holdNextPage2 = false;
      const gate = new Promise(resolve => { releaseHeldPage2 = resolve; });
      page2EnteredResolve?.();
      await gate;
    }
    response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify({
      page, totalPages: 2, requirementId: 'R-101', plannedDate: published.plannedDate,
      coverage: 'complete', revision: published.revision, complete: true,
      items: [{ requirementId: 'R-101', plannedDate: published.plannedDate }],
      occurrence: published.occurrence
    }));
  });
  await new Promise((resolve, reject) => { source.once('error', reject); source.listen(0, '127.0.0.1', resolve); });
  const address = source.address();
  assert.ok(address && typeof address === 'object');
  sourceUrl = 'http://127.0.0.1:' + address.port + '/requirements';
}

async function prepare() {
  await mkdir(plugin, { recursive: true });
  await mkdir(temp);
  await cp(join(root, 'packages/dsh-plugin/dist/dsh'), plugin, { recursive: true });
  const disabled = [
    'session-log-deepseek', 'session-telemetry-otel', 'otel', 'llm-deepseek',
    'llm-deepseek-account', 'llm-pi-ai', 'web-search-deepseek'
  ];
  await writeFile(join(profile, 'package.json'), JSON.stringify({
    name: 'worknerve-source-sync-profile', private: true,
    dependencies: { [packageName]: '0.0.0' },
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'] } }
  }));
  await writeFile(join(profile, 'cordis.patch.yml'), [
    ...disabled.map(id => '- id: ' + id + '\n  disabled: true'),
    '- insert:\n    - id: worknerve-source-sync\n      name: ' + JSON.stringify(packageName)
  ].join('\n') + '\n');
}

async function startHost(pollMode = '120', targetDb = dbPath) {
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
      WORKNERVE_DSH_WORKBENCH_DB: targetDb,
      WORKNERVE_DSH_WORKBENCH_TRACE: '1',
      WORKNERVE_DSH_SYNTHETIC_SOURCE_URL: sourceUrl,
      WORKNERVE_DSH_SYNTHETIC_SOURCE_POLL_MS: pollMode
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
  assert.ok(stopped, 'DSH source-sync Host did not exit');
  host = undefined;
}

const counts = text => ({
  snapshots: (text.match(/WORKNERVE_DSH_SNAPSHOT /g) ?? []).length,
  invalidates: (text.match(/WORKNERVE_DSH_INVALIDATE /g) ?? []).length
});
const traceNow = () => allHostOutput + hostOutput;

// F-110-01 Host upgrade scenario fixture: a current schema database with
// sourced history, downgraded to base #109 schema by removing only the new
// watermark/baseline/schema-meta tables (fact/event/receipt/basis/time kept).
async function seedLegacyHistoryDatabase(path) {
  const runtime = createManagedBackendRuntime({ r101DatabasePath: path });
  assert.equal(await runtime.start(), 'started');
  try {
    const store = runtime.r101();
    for (const [date, occurredAt, id, revision] of [
      ['2026-12-20', '2026-12-15T02:30:00Z', 'OLD-1', 7],
      ['2026-12-22', '2026-12-15T06:45:00Z', 'OLD-2', 8],
      ['2026-12-26', '2026-12-16T06:45:00Z', 'OLD-4', 10]
    ]) {
      const mapped = await readRequirementReadUnit(createBuiltinSyntheticRequirementsSource({
        date, occurredAt, revision,
        basis: { id, label: 'Legacy seeded source ' + id, observedAt: occurredAt, source: 'synthetic-legacy-upgrade', version: revision }
      }));
      assert.equal(mapped.status, 'ok');
      const identity = await sourceCommandIdentity(mapped.pages);
      assert.equal(store.applyReadUnit({
        command: identity.command, digest: identity.digest, expectedEpoch: 1,
        subject: 'A', requirementId: 'R-101', readUnit: mapped
      }).status, 'ok');
    }
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
  const database = new DatabaseSync(path);
  try {
    database.exec('DROP TABLE source_watermark; DROP TABLE source_baseline_required; DROP TABLE source_schema_meta;');
  } finally {
    database.close();
  }
}

async function dismissPreview(page) {
  await page.waitForTimeout(1200);
  const preview = page.getByRole('button', { name: '继续' });
  if (await preview.isVisible().catch(() => false)) {
    await preview.click();
    await expect(preview).toHaveCount(0, { timeout: 10000 });
  }
}

let browser;
try {
  await startSource();
  await prepare();
  const launch = new URL(await startHost());
  assert.equal(launch.hostname, '127.0.0.1');
  const origin = launch.origin;
  for (const [path, init] of [
    ['/__worknerve_workbench/timeline', undefined],
    ['/__worknerve_workbench/events', undefined],
    ['/__worknerve_workbench/control', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"action":"reschedule"}' }]
  ]) {
    const response = await fetch(origin + path, init);
    assert.ok([401, 403].includes(response.status), path + ' must reject anonymous access');
  }

  browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const boot = await page.goto(launch.href, { timeout: 20000 }).catch(() => undefined);
  assert.ok(boot?.ok(), 'DSH Web launcher did not authenticate the source-sync browser');
  await dismissPreview(page);
  const launcher = page.getByRole('button', { name: 'WorkNerve 需求工作台' });
  await expect(launcher).toBeVisible({ timeout: 20000 });
  await launcher.click();
  const panel = page.locator('[data-worknerve-panel]');
  await expect(panel).toBeVisible();
  await expect(panel.locator('[data-worknerve-mode]')).toContainText('DSH Web · 真实受管 R-101');
  await expect(panel.locator('[data-worknerve-calendar]')).toContainText('共享日历');

  // First observation already arrived via background poll without any button
  // click. Open R-101 detail in place and watch subsequent updates arrive live.
  await expect(panel.locator('[data-worknerve-day="2026-12-20"]')).toContainText('R-101 当前计划', { timeout: 15000 });
  await panel.locator('[data-worknerve-requirement="R-101"]').click();
  const detail = panel.locator('[data-worknerve-detail="R-101"]');
  await expect(detail.locator('[data-worknerve-original]')).toContainText('2026-12-18');
  await expect(detail.locator('[data-worknerve-current]')).toContainText('2026-12-20');
  await expect(detail).toContainText('改期历史（1 次）');
  assert.ok(sourceRequests >= 2, 'poller must have read both source pages');

  // Publish revision 8: the visible UI must update by real observe without a click.
  published = updates[1];
  await expect(detail.locator('[data-worknerve-current]')).toContainText('2026-12-22', { timeout: 15000 });
  await expect(panel.locator('[data-worknerve-day="2026-12-22"]')).toContainText('R-101 当前计划');
  await expect(detail).toContainText('改期历史（2 次）');
  await detail.locator('[data-worknerve-basis-toggle="2"]').click();
  const basis2 = detail.locator('[data-worknerve-basis-panel="2"]');
  await expect(basis2).toContainText('2026-12-15 14:45:00');
  await expect(basis2).toContainText('2026-12-18 09:00:00');
  await expect(basis2.locator('[data-worknerve-source-basis="AUTO-2"]')).toContainText('2026-12-15 14:45:05');
  console.log('DSH Web auto-synced 12-20 -> 12-22 via background poll + real observe without any source button click.');

  // Repeated polls of the same published revision are exact replays (no extra events).
  const idleCounts = counts(traceNow());
  await delay(450);
  assert.deepEqual(counts(traceNow()), idleCounts, 'replayed polls must not emit snapshot/invalidate events');
  await expect(detail.locator('[data-worknerve-current]')).toContainText('2026-12-22');

  // Regression source: different older-revision observation must be stale with zero UI/fact mutation.
  published = staleOldRevision;
  await waitFor(() => traceNow().includes('AUTO-OLD-7 stale'));
  await delay(280);
  await expect(detail.locator('[data-worknerve-current]')).toContainText('2026-12-22');
  await expect(detail).toContainText('改期历史（2 次）');
  await expect(detail).not.toContainText('AUTO-OLD-7');
  await expect(panel).not.toContainText('2026-12-31');
  assert.deepEqual(counts(traceNow()), idleCounts, 'stale old revision must not notify or emit snapshots');

  // Higher revision recovers after bounded backoff, still without user clicks.
  published = updates[2];
  await expect(detail.locator('[data-worknerve-current]')).toContainText('2026-12-24', { timeout: 15000 });
  await expect(detail).toContainText('改期历史（3 次）');
  await detail.locator('[data-worknerve-basis-toggle="3"]').click();
  const basis3 = detail.locator('[data-worknerve-basis-panel="3"]');
  await expect(basis3).toContainText('2026-12-16 10:30:00');
  await expect(basis3.locator('[data-worknerve-source-basis="AUTO-3"]')).toContainText('2026-12-16 10:30:05');

  // HTTP outage: no commit/no UI change, bounded retry; recovery with rev10 commits.
  sourceFail = true;
  await waitFor(() => traceNow().includes('loopback-http-synthetic-requirements unavailable'));
  await delay(260);
  await expect(detail.locator('[data-worknerve-current]')).toContainText('2026-12-24');
  await expect(detail).not.toContainText('2026-12-26');
  sourceFail = false;
  published = updates[3];
  await expect(detail.locator('[data-worknerve-current]')).toContainText('2026-12-26', { timeout: 15000 });
  await expect(detail.locator('[data-worknerve-original]')).toContainText('2026-12-18');
  await expect(detail).toContainText('改期历史（4 次）');
  await expect(panel.locator('[data-worknerve-day="2026-12-26"]')).toContainText('R-101 当前计划');
  await detail.locator('[data-worknerve-basis-toggle="4"]').click();
  const basis4 = detail.locator('[data-worknerve-basis-panel="4"]');
  await expect(basis4).toContainText('2026-12-16 14:45:00');
  await expect(basis4.locator('[data-worknerve-source-basis="AUTO-4"]')).toContainText('2026-12-16 14:45:05');
  await expect(detail.locator('[data-worknerve-change]')).toHaveCount(4);
  await expect(detail.locator('[data-worknerve-change="1"]')).toContainText('2026-12-18');
  await expect(detail.locator('[data-worknerve-change="4"]')).toContainText('2026-12-26');
  await page.screenshot({ path: join(scratchRoot, 'worknerve-dsh-source-sync.png') }).catch(() => {});

  // Stop Host: no further source requests from the dead timers/in-flight work.
  await stopHost();
  const afterStopRequests = sourceRequests;
  await delay(500);
  assert.equal(sourceRequests, afterStopRequests, 'stopped Host must leave no polling timers behind');

  // Restart on the same SQLite: watermark/receipts persist; same latest rev10 is
  // exact replay, then newly published rev11 (12-28) arrives automatically.
  const relaunch = new URL(await startHost());
  const reopened = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const reboot = await reopened.goto(relaunch.href, { timeout: 20000 }).catch(() => undefined);
  assert.ok(reboot?.ok(), 'DSH Web relaunch did not authenticate after Host restart');
  await dismissPreview(reopened);
  const relauncher = reopened.getByRole('button', { name: 'WorkNerve 需求工作台' });
  await expect(relauncher).toBeVisible({ timeout: 20000 });
  await relauncher.click();
  const repanel = reopened.locator('[data-worknerve-panel]');
  await expect(repanel.locator('[data-worknerve-day="2026-12-26"]')).toContainText('R-101 当前计划', { timeout: 15000 });
  await delay(350);
  published = updates[4];
  await expect(repanel.locator('[data-worknerve-day="2026-12-28"]')).toContainText('R-101 当前计划', { timeout: 15000 });
  await repanel.locator('[data-worknerve-requirement="R-101"]').click();
  const redetail = repanel.locator('[data-worknerve-detail="R-101"]');
  await expect(redetail.locator('[data-worknerve-original]')).toContainText('2026-12-18');
  await expect(redetail.locator('[data-worknerve-current]')).toContainText('2026-12-28');
  await expect(redetail).toContainText('改期历史（5 次）');
  await redetail.locator('[data-worknerve-basis-toggle="5"]').click();
  const basis5 = redetail.locator('[data-worknerve-basis-panel="5"]');
  await expect(basis5).toContainText('2026-12-17 10:30:00');
  await expect(basis5.locator('[data-worknerve-source-basis="AUTO-5"]')).toContainText('2026-12-17 10:30:05');
  await expect(redetail.locator('[data-worknerve-change]')).toHaveCount(5);
  console.log('DSH Web continued automatic source sync after real Host restart (12-26 persisted -> 12-28 auto).');
  await stopHost();

  // Concurrent triggers (single-flight) on a manual-mode Host (POLL_MS=0) so
  // no timer can race the gate: two admitted reschedule calls arrive while the
  // source's second page is held. Both join one in-flight two-page read/commit:
  // only two HTTP page requests, one token/result, one new event/history entry.
  const concurrentLaunch = new URL(await startHost('0'));
  const concurrentPage = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const concurrentBoot = await concurrentPage.goto(concurrentLaunch.href, { timeout: 20000 }).catch(() => undefined);
  assert.ok(concurrentBoot?.ok(), 'DSH Web launcher did not authenticate the concurrency page');
  await dismissPreview(concurrentPage);
  const concurrentLauncher = concurrentPage.getByRole('button', { name: 'WorkNerve 需求工作台' });
  await expect(concurrentLauncher).toBeVisible({ timeout: 20000 });
  await concurrentLauncher.click();
  const concurrentPanel = concurrentPage.locator('[data-worknerve-panel]');
  await expect(concurrentPanel.locator('[data-worknerve-day="2026-12-28"]')).toContainText('R-101 当前计划', { timeout: 15000 });
  await concurrentPanel.locator('[data-worknerve-requirement="R-101"]').click();
  const concurrentDetail = concurrentPanel.locator('[data-worknerve-detail="R-101"]');
  await expect(concurrentDetail.locator('[data-worknerve-current]')).toContainText('2026-12-28');
  page2Entered = new Promise(resolve => { page2EnteredResolve = resolve; });
  holdNextPage2 = true;
  const requestsBeforeConcurrent = sourceRequests;
  published = updates[5];
  const firstConcurrent = concurrentPage.request.post(concurrentLaunch.origin + '/__worknerve_workbench/control', {
    headers: { Origin: concurrentLaunch.origin, 'Content-Type': 'application/json' }, data: { action: 'reschedule' }
  });
  await page2Entered;
  const secondConcurrent = concurrentPage.request.post(concurrentLaunch.origin + '/__worknerve_workbench/control', {
    headers: { Origin: concurrentLaunch.origin, 'Content-Type': 'application/json' }, data: { action: 'reschedule' }
  });
  await delay(140);
  releaseHeldPage2?.();
  releaseHeldPage2 = undefined;
  const concurrentResponses = await Promise.all([firstConcurrent, secondConcurrent]);
  assert.ok(concurrentResponses.every(response => response.ok()));
  const concurrentBodies = await Promise.all(concurrentResponses.map(response => response.json()));
  assert.equal(concurrentBodies[0].ok, true);
  assert.equal(concurrentBodies[1].ok, true);
  assert.equal(concurrentBodies[0].result.status, 'ok');
  assert.equal(concurrentBodies[1].result.status, 'ok');
  assert.equal(concurrentBodies[0].result.replayed, false);
  assert.equal(concurrentBodies[1].result.replayed, false);
  assert.equal(concurrentBodies[0].result.token, concurrentBodies[1].result.token);
  assert.equal(sourceRequests - requestsBeforeConcurrent, 2,
    'concurrent triggers must share one two-page source read');
  await expect(concurrentDetail.locator('[data-worknerve-current]')).toContainText('2026-12-30', { timeout: 15000 });
  await expect(concurrentDetail.locator('[data-worknerve-original]')).toContainText('2026-12-18');
  await expect(concurrentDetail).toContainText('改期历史（6 次）');
  await expect(concurrentDetail.locator('[data-worknerve-change]')).toHaveCount(6);
  await concurrentDetail.locator('[data-worknerve-basis-toggle="6"]').click();
  const basis6 = concurrentDetail.locator('[data-worknerve-basis-panel="6"]');
  await expect(basis6).toContainText('2026-12-17 14:45:00');
  await expect(basis6.locator('[data-worknerve-source-basis="AUTO-6"]')).toContainText('2026-12-17 14:45:05');
  console.log('Concurrent admitted triggers shared one two-page source read/commit: one token, no duplicate event.');

  await stopHost();

  // F-110-01 Host upgrade scenario: an upgraded pre-watermark database with
  // sourced history must persist baseline-required. The real background poller
  // and an admitted manual trigger both receive baseline-required, with no
  // commit, no watermark fabrication, no UI rollback and no observe churn.
  const oldDbPath = join(home, 'legacy-upgraded-r101.sqlite');
  await seedLegacyHistoryDatabase(oldDbPath);
  published = {
    plannedDate: '2026-12-31', revision: 13,
    occurrence: {
      occurredAt: '2026-12-17T06:45:00Z',
      basis: {
        id: 'UPGRADE-HIGHER-13', label: 'Higher source observation on legacy database',
        observedAt: '2026-12-17T06:45:05Z', source: 'synthetic-legacy-upgrade', version: 13
      }
    }
  };
  const upgradeLaunch = new URL(await startHost('120', oldDbPath));
  const upgradePage = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const upgradeBoot = await upgradePage.goto(upgradeLaunch.href, { timeout: 20000 }).catch(() => undefined);
  assert.ok(upgradeBoot?.ok(), 'DSH Web launcher did not authenticate the legacy-upgrade page');
  await dismissPreview(upgradePage);
  const upgradeLauncher = upgradePage.getByRole('button', { name: 'WorkNerve 需求工作台' });
  await expect(upgradeLauncher).toBeVisible({ timeout: 20000 });
  await upgradeLauncher.click();
  const upgradePanel = upgradePage.locator('[data-worknerve-panel]');
  await expect(upgradePanel.locator('[data-worknerve-day="2026-12-26"]')).toContainText('R-101 当前计划', { timeout: 15000 });
  await upgradePanel.locator('[data-worknerve-requirement="R-101"]').click();
  const upgradeDetail = upgradePanel.locator('[data-worknerve-detail="R-101"]');
  await expect(upgradeDetail.locator('[data-worknerve-original]')).toContainText('2026-12-18');
  await expect(upgradeDetail.locator('[data-worknerve-current]')).toContainText('2026-12-26');
  await expect(upgradeDetail).toContainText('改期历史（3 次）');
  await waitFor(() => traceNow().includes('UPGRADE-HIGHER-13 baseline-required'));
  const upgradeCounts = counts(traceNow());
  await delay(350);
  assert.deepEqual(counts(traceNow()), upgradeCounts, 'baseline-required poll must not emit snapshot/invalidate');
  await expect(upgradeDetail.locator('[data-worknerve-current]')).toContainText('2026-12-26');
  await expect(upgradeDetail).toContainText('改期历史（3 次）');
  await expect(upgradeDetail.locator('[data-worknerve-change]')).toHaveCount(3);
  await expect(upgradePanel).not.toContainText('UPGRADE-HIGHER-13');
  await expect(upgradePanel).not.toContainText('2026-12-31');
  const upgradeManual = await upgradePage.request.post(upgradeLaunch.origin + '/__worknerve_workbench/control', {
    headers: { Origin: upgradeLaunch.origin, 'Content-Type': 'application/json' }, data: { action: 'reschedule' }
  });
  assert.equal(upgradeManual.ok(), true);
  const upgradeManualBody = await upgradeManual.json();
  assert.equal(upgradeManualBody.ok, false);
  assert.equal(upgradeManualBody.result.status, 'baseline-required');
  await delay(180);
  assert.deepEqual(counts(traceNow()), upgradeCounts, 'manual baseline-required must not emit snapshot/invalidate');
  await expect(upgradeDetail.locator('[data-worknerve-current]')).toContainText('2026-12-26');
  {
    const database = new DatabaseSync(oldDbPath);
    try {
      assert.deepEqual(database.prepare('SELECT id, original, current FROM fact').all().map(row => [row.id, row.original, row.current]),
        [['R-101', '2026-12-18', '2026-12-26']]);
      assert.equal(database.prepare('SELECT COUNT(*) AS n FROM event').get().n, 3);
      assert.equal(database.prepare('SELECT COUNT(*) AS n FROM receipt').get().n, 3);
      assert.equal(database.prepare('SELECT COUNT(*) AS n FROM reschedule_basis').get().n, 3);
      assert.equal(database.prepare('SELECT COUNT(*) AS n FROM reschedule_time').get().n, 3);
      assert.deepEqual(database.prepare('SELECT requirement_id, revision, seq FROM source_watermark').all(), []);
      assert.deepEqual(database.prepare('SELECT requirement_id, reason FROM source_baseline_required').all().map(row => [row.requirement_id, row.reason]),
        [['R-101', 'legacy-reschedule-history-without-source-watermark']]);
    } finally {
      database.close();
    }
  }
  await stopHost();
  console.log('Host on upgraded pre-watermark SQLite with reschedule history persisted baseline-required: auto poll + manual trigger rejected with zero writes/events; legacy UI unchanged.');

  const completeTrace = allHostOutput + hostOutput;
  for (const marker of [
    'WORKNERVE_DSH_SOURCE_POLL_CONFIG mode=external-poll pollMs=120',
    'WORKNERVE_DSH_SOURCE_READUNIT loopback-http-synthetic-requirements 2026-12-20 2026-12-15T02:30:00Z AUTO-1 ok',
    'WORKNERVE_DSH_SOURCE_READUNIT loopback-http-synthetic-requirements 2026-12-22 2026-12-15T06:45:00Z AUTO-2 ok',
    'WORKNERVE_DSH_SOURCE_READUNIT loopback-http-synthetic-requirements 2026-12-24 2026-12-16T02:30:00Z AUTO-3 ok',
    'WORKNERVE_DSH_SOURCE_READUNIT loopback-http-synthetic-requirements 2026-12-26 2026-12-16T06:45:00Z AUTO-4 ok',
    'WORKNERVE_DSH_SOURCE_READUNIT loopback-http-synthetic-requirements 2026-12-28 2026-12-17T02:30:00Z AUTO-5 ok',
    'WORKNERVE_DSH_SOURCE_READUNIT loopback-http-synthetic-requirements 2026-12-30 2026-12-17T06:45:00Z AUTO-6 ok',
    'WORKNERVE_DSH_SOURCE_READUNIT loopback-http-synthetic-requirements 2026-12-31 2026-12-15T02:30:00Z AUTO-OLD-7 stale',
    'WORKNERVE_DSH_SOURCE_READUNIT loopback-http-synthetic-requirements unavailable',
    'WORKNERVE_DSH_SOURCE_POLL retry status=stale',
    'WORKNERVE_DSH_SOURCE_POLL retry status=unavailable',
    'WORKNERVE_DSH_SOURCE_READUNIT loopback-http-synthetic-requirements 2026-12-31 2026-12-17T06:45:00Z UPGRADE-HIGHER-13 baseline-required',
    'WORKNERVE_DSH_SOURCE_POLL retry status=baseline-required'
  ]) assert.ok(completeTrace.includes(marker), 'host trace missing ' + marker);
  assert.equal(completeTrace.includes('conflict'), false);
  console.log('DSH Web background source poll, stale/outage fencing, recovery and restart persistence passed without clicking source controls.');
  console.log('Source HTTP page requests: ' + sourceRequests + '; source poll trace mode external-poll; no user reschedule click in this scenario.');
} catch (error) {
  const safe = hostErrors.trim().split(/\r?\n/).slice(-8).join('\n').replace(/https?:\/\/\S+/g, '[url omitted]');
  if (safe) console.error(safe);
  throw error;
} finally {
  try { await browser?.close(); } catch { /* cleanup */ }
  try { await stopHost(); } catch { /* cleanup */ }
  if (source) await new Promise(resolve => source.close(() => resolve()));
  assert.equal(dirname(await realpath(home)), scratchRoot);
  await rm(home, { recursive: true, force: true });
}

async function waitFor(observe, failure) {
  for (let elapsed = 0; elapsed < 20000; elapsed += 100) {
    const result = observe();
    if (result) return result;
    if (failure?.()) throw failure();
    if (host?.exitCode !== null && host?.signalCode !== null) break;
    await delay(100);
  }
  throw Error('DSH Web did not reach the expected source-sync state');
}
