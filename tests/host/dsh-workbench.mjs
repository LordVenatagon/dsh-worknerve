import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { access, cp, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';
import { closeDemo, leaveAtlas, openAtlas, openDemo, openRequirementInspector, reopenAtlas, rescheduleViaUi, selectChange } from './atlas-ui-helpers.mjs';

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

  // Real authenticated peer routes reject anonymous access.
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
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.clock.setFixedTime(new Date('2026-12-16T07:00:00Z'));
  const opened = await openAtlas(page, launch.href);
  const app = opened.app;
  const initialDetail = await openRequirementInspector(app);
  await expect(initialDetail.locator('[data-atlas-original]')).toContainText('2026-12-18');
  await expect(initialDetail.locator('[data-atlas-current]')).toContainText('2026-12-18');
  await expect(initialDetail.locator('[data-atlas-inspector-next]')).toContainText('剩 4 天');
  // The next milestone uses the business day in Asia/Singapore, independent
  // of the wall clock on the machine running the external-source exercise.
  for (const [now, label] of [
    ['2026-12-19T15:59:59Z', '剩 1 天'],
    ['2026-12-19T16:00:00Z', '今天'],
    ['2026-12-20T16:00:00Z', '逾期 1 天']
  ]) {
    await initialDetail.locator('[data-atlas-close-inspector]').click();
    await page.clock.setFixedTime(new Date(now));
    const reopened = await openRequirementInspector(app);
    await expect(reopened.locator('[data-atlas-inspector-next]')).toContainText(label);
  }
  await expect(initialDetail).toContainText('2026-12-20');
  await expect(initialDetail.locator('[data-atlas-evidence="R-101-V1"]')).toContainText('Implementation checkpoint accepted');
  await expect(initialDetail.locator('[data-atlas-evidence="R-101-V1"]')).toContainText('2026-12-18 09:00:00');
  await expect(initialDetail.locator('[data-atlas-evidence="R-101-V2"]')).toContainText('Verification readiness evidence');
  await expect(initialDetail.locator('[data-atlas-evidence="R-101-V2"]')).toContainText('2026-12-18 09:05:00');
  console.log('Real DSH Web native main panel opened via sidebar entry; Inspector shows initial R-101 facts/evidence.');

  // Synthetic external loopback source update #1: 12-20, revision 7.
  const detail = initialDetail;
  const popover1 = await openDemo(app);
  await popover1.locator('[data-atlas-synthetic-reschedule="2026-12-20"]').click();
  await expect(detail.locator('[data-atlas-current]')).toContainText('2026-12-20', { timeout: 10000 });
  expect(sourceRequests).toBe(2);
  await expect(detail.locator('[data-atlas-original]')).toContainText('2026-12-18');
  await expect(detail.locator('[data-atlas-inspector-change]')).toHaveCount(1);
  await expect(detail.locator('[data-atlas-inspector-focus]')).toContainText('发生时间（Asia/Singapore）2026-12-15 10:30:00');
  await expect(detail.locator('[data-atlas-inspector-focus]')).toContainText('2026-12-18 → 2026-12-20');
  const basis1 = detail.locator('[data-atlas-focus-basis][data-atlas-source-basis="SYN-REQ-101-01"]');
  await expect(basis1).toContainText('Synthetic loopback requirements source reschedule 1');
  await expect(basis1).toContainText('synthetic-loopback-requirements');
  await expect(basis1).toContainText('2026-12-15 10:30:05');
  await expect(detail.locator('[data-atlas-evidence="R-101-V1"]')).toContainText('Implementation checkpoint accepted');
  await expect(detail.locator('[data-atlas-evidence="R-101-V2"]')).toContainText('Verification readiness evidence');

  // Update #2: 12-22, revision 8, in-place observe refresh keeps Inspector focus on latest change.
  const popover2 = await openDemo(app);
  await popover2.locator('[data-atlas-synthetic-reschedule="2026-12-22"]').click();
  await expect(detail.locator('[data-atlas-current]')).toContainText('2026-12-22', { timeout: 10000 });
  expect(sourceRequests).toBe(4);
  await expect(detail.locator('[data-atlas-original]')).toContainText('2026-12-18');
  await expect(detail.locator('[data-atlas-inspector-change]')).toHaveCount(2);
  await expect(detail.locator('[data-atlas-inspector-focus]')).toContainText('发生时间（Asia/Singapore）2026-12-15 14:45:00');
  await expect(detail.locator('[data-atlas-inspector-focus]')).toContainText('2026-12-20 → 2026-12-22');
  const basis2 = detail.locator('[data-atlas-focus-basis][data-atlas-source-basis="SYN-REQ-101-02"]');
  await expect(basis2).toContainText('Synthetic loopback requirements source reschedule 2');
  await expect(basis2).toContainText('2026-12-15 14:45:05');
  await closeDemo(app, page);

  // Close Inspector and switch to another native DSH panel and back; persisted state is read again.
  await app.locator('[data-atlas-close-inspector]').click();
  await expect(app.locator('[data-atlas-inspector]')).toHaveCount(0);
  await leaveAtlas(page, '自动化任务');
  await reopenAtlas(page, launch.href);
  await expect(app.locator('[data-atlas-change-event]')).toHaveCount(2);
  await expect(app.locator('[data-atlas-change-event="1"]')).toContainText('改期 1 12-18→12-20');
  await expect(app.locator('[data-atlas-change-event="2"]')).toContainText('改期 2 12-20→12-22');
  await openRequirementInspector(app);
  await expect(detail.locator('[data-atlas-original]')).toContainText('2026-12-18');
  await expect(detail.locator('[data-atlas-current]')).toContainText('2026-12-22');
  await expect(detail.locator('[data-atlas-inspector-change]')).toHaveCount(2);
  await app.locator('[data-atlas-close-inspector]').click();

  // Revoke the real store grant while an old authorized timeline response is delayed in flight.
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
    await leaveAtlas(page, '自动化任务');
    await opened.entry.click();
    await expect(app).toBeVisible({ timeout: 15000 });
    await oldReached;
    const revokeResponse = await page.request.post(origin + '/__worknerve_workbench/control', {
      headers: { Origin: origin, 'Content-Type': 'application/json' }, data: { action: 'revoke' }
    });
    expect(revokeResponse.ok()).toBeTruthy();
    await expect(app.locator('[data-atlas-revoked]')).toBeVisible({ timeout: 10000 });
    await expect(app).not.toContainText('Release preparation');
    await expect(app).not.toContainText('Verification readiness evidence');
    await expect(app.locator('[data-atlas-inspector]')).toHaveCount(0);
    await expect(app.locator('[data-atlas-row]')).toHaveCount(0);
    releaseOld();
    await page.waitForTimeout(300);
    await expect(app.locator('[data-atlas-revoked]')).toBeVisible();
    await expect(app).not.toContainText('Release preparation');
    await expect(app).not.toContainText('Verification readiness evidence');
    await expect(app.locator('[data-atlas-inspector]')).toHaveCount(0);
  } finally {
    releaseOld();
    await page.unrouteAll({ behavior: 'wait' }).catch(() => {});
  }
  await waitFor(() => hostOutput.includes('WORKNERVE_DSH_OBSERVER_CLOSED revoked'));
  const revokedPopover = await openDemo(app);
  await expect(revokedPopover.locator('[data-atlas-synthetic-grant]')).toBeVisible();
  console.log('Real store revoke closed the observe Snapshot as revoked; native Atlas panel cleared restricted content and late old response was discarded.');

  // Re-grant + reconnect obtains a fresh authorized baseline.
  await revokedPopover.locator('[data-atlas-synthetic-grant]').click();
  await expect(revokedPopover.locator('[data-atlas-demo-notice]')).toContainText('已恢复授权');
  await revokedPopover.locator('[data-atlas-retry]').click();
  await expect(app.locator('[data-atlas-index-row="R-101"]')).toBeVisible({ timeout: 10000 });
  await expect(app.locator('.atlas-empty-canvas')).toHaveCount(0);
  const afterGrant = await openRequirementInspector(app);
  await expect(afterGrant.locator('[data-atlas-current]')).toContainText('2026-12-22');
  await expect(afterGrant.locator('[data-atlas-inspector-change]')).toHaveCount(2);
  await closeDemo(app, page);
  await app.locator('[data-atlas-close-inspector]').click();

  // Real Host process restart on the same DSH_HOME / synthetic SQLite database.
  await stopHost();
  const relaunched = new URL(await startHost());
  const reopened = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const reopenedUi = await openAtlas(reopened, relaunched.href);
  const app2 = reopenedUi.app;
  const redetail = await openRequirementInspector(app2);
  await expect(redetail.locator('[data-atlas-original]')).toContainText('2026-12-18');
  await expect(redetail.locator('[data-atlas-current]')).toContainText('2026-12-22');
  await expect(redetail.locator('[data-atlas-inspector-change]')).toHaveCount(2);
  await expect(redetail.locator('[data-atlas-focus-basis][data-atlas-source-basis="SYN-REQ-101-02"]')).toContainText('Synthetic loopback requirements source reschedule 2');

  // F-109-01: after real Host restart with same SQLite receipts, 12-24 and 12-26 commit first-try in order.
  await rescheduleViaUi(app2, reopened, '2026-12-24');
  await expect(redetail.locator('[data-atlas-current]')).toContainText('2026-12-24', { timeout: 10000 });
  expect(sourceRequests).toBe(6);
  await expect(redetail.locator('[data-atlas-original]')).toContainText('2026-12-18');
  await expect(redetail.locator('[data-atlas-inspector-change]')).toHaveCount(3);
  await expect(redetail.locator('[data-atlas-inspector-focus]')).toContainText('发生时间（Asia/Singapore）2026-12-16 10:30:00');
  const basis3 = redetail.locator('[data-atlas-focus-basis][data-atlas-source-basis="SYN-REQ-101-03"]');
  await expect(basis3).toContainText('Synthetic loopback requirements source reschedule 3');
  await expect(basis3).toContainText('2026-12-16 10:30:05');

  const popover3 = await openDemo(app2);
  await popover3.locator('[data-atlas-synthetic-reschedule="2026-12-26"]').click();
  await expect(redetail.locator('[data-atlas-current]')).toContainText('2026-12-26', { timeout: 10000 });
  expect(sourceRequests).toBe(8);
  await expect(redetail.locator('[data-atlas-original]')).toContainText('2026-12-18');
  await expect(redetail.locator('[data-atlas-inspector-change]')).toHaveCount(4);
  await expect(redetail.locator('[data-atlas-inspector-focus]')).toContainText('发生时间（Asia/Singapore）2026-12-16 14:45:00');
  const basis4 = redetail.locator('[data-atlas-focus-basis][data-atlas-source-basis="SYN-REQ-101-04"]');
  await expect(basis4).toContainText('Synthetic loopback requirements source reschedule 4');
  await expect(basis4).toContainText('2026-12-16 14:45:05');
  await closeDemo(app2, reopened);

  // Reopen page: all four ordered updates persist in the same SQLite.
  await reopened.reload({ timeout: 20000 });
  const reloadedUi = await openAtlas(reopened, relaunched.href);
  const redetailAfter = await openRequirementInspector(reloadedUi.app);
  await expect(redetailAfter.locator('[data-atlas-original]')).toContainText('2026-12-18');
  await expect(redetailAfter.locator('[data-atlas-current]')).toContainText('2026-12-26');
  await expect(redetailAfter.locator('[data-atlas-inspector-change]')).toHaveCount(4);
  await expect(redetailAfter.locator('[data-atlas-inspector-change="4"]')).toContainText('2026-12-16 14:45:00');
  await expect(redetailAfter.locator('[data-atlas-inspector-change="4"]')).toContainText('Synthetic loopback requirements source reschedule 4');

  // F-109-02: after four newer commits, resend old 12-20 observation with reversed JSON key order/whitespace.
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
    headers: { Origin: relaunched.origin, 'Content-Type': 'application/json' }, data: { action: 'reschedule' }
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
  await expect(redetailAfter.locator('[data-atlas-current]')).toContainText('2026-12-26');
  await expect(redetailAfter.locator('[data-atlas-original]')).toContainText('2026-12-18');
  await expect(redetailAfter.locator('[data-atlas-inspector-change]')).toHaveCount(4);
  // Inspector remains open and unchanged; old key-order resend did not revert current plan or add history.
  await expect(reloadedUi.app.locator('[data-atlas-inspector="requirement"]')).toBeVisible();
  await redetailAfter.locator('[data-atlas-close-inspector]').click();
  await expect(reloadedUi.app.locator('[data-atlas-change-cluster]')).toHaveCount(2);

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
  console.log('DSH Web Atlas native main-panel manual external-source journey passed (reschedule x2, basis, Inspector, native switch, revoke late response, regrant, Host restart, 12-24/26, key-order replay).');
  console.log('DSH Host trace markers: ' + evidenceMarkers.join(' | '));
} catch (error) {
  const safe = hostErrors.trim().split(/\r?\n/).slice(-8).join('\n').replace(/https?:\/\/\S+/g, '[url omitted]');
  if (safe) console.error(safe);
  throw error;
} finally {
  try { await browser?.close(); } catch { /* cleanup */ }
  try { await stopHost(); } catch { /* preserve cleanup */ }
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
  throw Error('DSH Web did not reach the expected WorkNerve state');
}
