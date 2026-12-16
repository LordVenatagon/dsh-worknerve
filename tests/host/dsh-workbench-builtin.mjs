import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { access, mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';

// Real DSH Web verification of the default built-in manual synthetic provider.
// Drives the actual user-facing trial launcher (scripts/trial-dsh-workbench.mjs)
// rather than a test-only profile harness, and never sets an external source URL.

const root = fileURLToPath(new URL('../../', import.meta.url));
const desktopRoot = process.env.WORKNERVE_DSH_DESKTOP_ROOT;
if (!desktopRoot || process.platform !== 'win32') throw Error('Set WORKNERVE_DSH_DESKTOP_ROOT to an approved Windows DSH installation');
const desktop = await realpath(desktopRoot);
await access(join(desktop, 'DeepSeek Harness.exe'));
const scratch = join(root, '.nx');
await mkdir(scratch, { recursive: true });
const scratchRoot = await mkdtemp(join(await realpath(scratch), 'dsh-trial-builtin-'));
const explicitState = join(scratchRoot, 'trial-state');
const trialScript = join(root, 'scripts/trial-dsh-workbench.mjs');

let browser;
const trials = new Set();

function startTrial(args) {
  const env = { ...process.env, WORKNERVE_DSH_DESKTOP_ROOT: desktop, WORKNERVE_DSH_WORKBENCH_TRACE: '1' };
  delete env.WORKNERVE_DSH_SYNTHETIC_SOURCE_URL;
  delete env.WORKNERVE_DSH_SYNTHETIC_SOURCE_POLL_MS;
  delete env.WORKNERVE_DSH_WORKBENCH_DB;
  const child = spawn(process.execPath, [trialScript, ...args], {
    cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env
  });
  const handle = { child, output: '', stderr: '', url: undefined, reportedState: undefined };
  trials.add(handle);
  handle.exited = new Promise(resolvePromise => child.once('close', (code, signal) => resolvePromise({ code, signal })));
  let resolveReady;
  let rejectReady;
  const ready = new Promise((resolvePromise, rejectPromise) => { resolveReady = resolvePromise; rejectReady = rejectPromise; });
  child.stdout.setEncoding('utf8').on('data', chunk => {
    handle.output += chunk;
    const urlMatch = handle.output.match(/^WorkNerve 试用 URL:\s*(http:\/\/127\.0\.0\.1:\d+\S*)/m);
    const stateMatch = handle.output.match(/^试用状态目录:\s*(.+)$/m);
    if (!handle.url && urlMatch && stateMatch) {
      handle.url = urlMatch[1];
      handle.reportedState = stateMatch[1].trim();
      resolveReady(handle);
    }
  });
  child.stderr.setEncoding('utf8').on('data', chunk => { handle.stderr += chunk; });
  child.once('error', error => rejectReady(error));
  child.once('exit', (code, signal) => {
    if (!handle.url) rejectReady(Error('trial launcher exited before readiness: code=' + code + ' signal=' + signal + ' stderr=' + handle.stderr.slice(-400)));
  });
  handle.ready = ready;
  return handle;
}

async function stopTrial(handle, expectCode = 0) {
  if (!handle) return;
  if (handle.child.exitCode === null && handle.child.signalCode === null) handle.child.stdin.write('q\n');
  const result = await Promise.race([handle.exited, delay(12000, null, { ref: false })]);
  if (result === null) {
    handle.child.kill();
    throw Error('trial launcher did not exit after q');
  }
  trials.delete(handle);
  if (expectCode !== null) {
    assert.equal(result.code, expectCode, 'trial launcher exit code; stderr=' + handle.stderr.slice(-500));
    assert.match(handle.output, /已停止本脚本启动的 DSH Host。/);
  }
  return result;
}

async function dismissPreview(page) {
  await page.waitForTimeout(1200);
  const preview = page.getByRole('button', { name: '继续' });
  if (await preview.isVisible().catch(() => false)) {
    await preview.click();
    await expect(preview).toHaveCount(0, { timeout: 10000 });
  }
}

async function openWorkbench(page, url) {
  const boot = await page.goto(url, { timeout: 20000 }).catch(() => undefined);
  assert.ok(boot?.ok(), 'trial DSH Web URL did not load/authenticate');
  await dismissPreview(page);
  const launcher = page.getByRole('button', { name: 'WorkNerve 需求工作台' });
  await expect(launcher).toBeVisible({ timeout: 20000 });
  await launcher.click();
  const panel = page.locator('[data-worknerve-panel]');
  await expect(panel).toBeVisible();
  await expect(panel.locator('[data-worknerve-mode]')).toContainText('DSH Web · 真实受管 R-101');
  return { launcher, panel };
}

function inspectDb(stateDir) {
  const database = new DatabaseSync(join(stateDir, 'worknerve-trial-r101.sqlite'));
  try {
    return {
      fact: database.prepare('SELECT id, current FROM fact').all().map(row => [row.id, row.current]),
      events: database.prepare('SELECT COUNT(*) AS n FROM event').get().n,
      watermark: database.prepare('SELECT requirement_id, revision, seq FROM source_watermark').all().map(row => [row.requirement_id, row.revision, row.seq]),
      basis: database.prepare('SELECT id FROM reschedule_basis ORDER BY seq').all().map(row => row.id)
    };
  } finally { database.close(); }
}

async function hostStopped(url) {
  for (let attempt = 0; attempt < 25; attempt += 1) {
    try {
      await fetch(new URL('/', url).origin, { signal: AbortSignal.timeout(500) });
      await delay(100);
    } catch {
      return true;
    }
  }
  return false;
}

const expectTrace = async (handle, marker) => {
  await expect.poll(() => handle.output.includes(marker), { timeout: 10000 }).toBe(true);
};

try {
  // Part 1: explicit --state trial, complete built-in manual journey + restart.
  const first = startTrial(['--state', explicitState]);
  await first.ready;
  assert.equal(resolve(first.reportedState), resolve(explicitState));
  await expect.poll(() => first.output.includes('来源模式: 默认内建手动合成来源（未连接外部来源，不自动轮询）。')).toBe(true);
  assert.ok(first.output.includes('WorkNerve 试用 URL: http://127.0.0.1:'));
  console.log('Trial launcher started real installed DSH Web (explicit state, built-in manual provider).');

  browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const opened = await openWorkbench(page, first.url);
  const panel = opened.panel;
  await expect(panel.locator('[data-worknerve-calendar]')).toContainText('共享日历');
  await expect(panel.locator('[data-worknerve-day="2026-12-18"]')).toContainText('R-101 原计划');
  await expect(panel.locator('[data-worknerve-day="2026-12-20"]')).toContainText('下一节点 Verification');
  await panel.locator('[data-worknerve-requirement="R-101"]').click();
  const detail = panel.locator('[data-worknerve-detail="R-101"]');
  await expect(detail.locator('[data-worknerve-original]')).toContainText('2026-12-18');
  await expect(detail.locator('[data-worknerve-current]')).toContainText('2026-12-18');
  await expect(detail.locator('[data-worknerve-detail-next-node]')).toContainText('Verification');
  await expect(detail.locator('[data-worknerve-detail-next-node]')).toContainText('2026-12-20');
  await expect(detail.locator('[data-worknerve-evidence="R-101-V1"]')).toContainText('Implementation checkpoint accepted');
  await expect(detail.locator('[data-worknerve-evidence="R-101-V2"]')).toContainText('Verification readiness evidence');
  await expectTrace(first, 'WORKNERVE_DSH_SOURCE_POLL_CONFIG mode=builtin-manual pollMs=0');
  assert.equal(first.output.includes('WORKNERVE_DSH_SOURCE_READUNIT'), false);

  // Wait longer than the external-source default poll interval (1500ms): the
  // built-in manual demo provider must never auto-poll or mutate state.
  await delay(2200);
  await expect(detail.locator('[data-worknerve-current]')).toContainText('2026-12-18');
  await expect(detail.locator('[data-worknerve-original]')).toContainText('2026-12-18');
  assert.equal(first.output.includes('WORKNERVE_DSH_SOURCE_READUNIT'), false, 'built-in provider must not auto-sync');
  const initialDb = inspectDb(explicitState);
  assert.deepEqual(initialDb.fact, [['R-101', '2026-12-18']]);
  assert.equal(initialDb.events, 0);
  assert.deepEqual(initialDb.watermark, []);
  console.log('Built-in provider did not auto-advance after 2.2s (>1500ms default poll interval); current stayed 12-18, events=0, no SOURCE_READUNIT trace.');

  // Built-in synthetic update #1: 12-20, source revision 7, basis version 7.
  await panel.getByRole('button', { name: '模拟来源改期到 2026-12-20' }).click();
  await expect(detail.locator('[data-worknerve-current]')).toContainText('2026-12-20', { timeout: 10000 });
  await expect(detail.locator('[data-worknerve-original]')).toContainText('2026-12-18');
  await expect(detail).toContainText('改期历史（1 次）');
  await expect(panel.locator('[data-worknerve-day="2026-12-20"]')).toContainText('R-101 当前计划');
  await expectTrace(first, 'WORKNERVE_DSH_SOURCE_READUNIT builtin-synthetic-requirements 2026-12-20 2026-12-15T02:30:00Z SYN-R101-2026-12-20 ok');
  await detail.locator('[data-worknerve-basis-toggle="1"]').click();
  const basis1 = detail.locator('[data-worknerve-basis-panel="1"]');
  await expect(basis1).toContainText('发生时间（业务时区 Asia/Singapore）');
  await expect(basis1).toContainText('2026-12-15 10:30:00');
  await expect(basis1).toContainText('2026-12-18 09:00:00');
  await expect(basis1).toContainText('2026-12-18 09:05:00');
  const source1 = basis1.locator('[data-worknerve-source-basis="SYN-R101-2026-12-20"]');
  await expect(source1).toContainText('合成需求源改期到 2026-12-20');
  await expect(source1).toContainText('worknerve-synthetic-requirements');
  await expect(source1).toContainText('版本 7');
  await expect(source1).toContainText('2026-12-15 10:30:05');

  // Built-in synthetic update #2: 12-22, source revision 8, basis version 8.
  await panel.getByRole('button', { name: '模拟来源改期到 2026-12-22' }).click();
  await expect(detail.locator('[data-worknerve-current]')).toContainText('2026-12-22', { timeout: 10000 });
  await expect(detail.locator('[data-worknerve-original]')).toContainText('2026-12-18');
  await expect(detail).toContainText('改期历史（2 次）');
  await expect(panel.locator('[data-worknerve-day="2026-12-22"]')).toContainText('R-101 当前计划');
  await expectTrace(first, 'WORKNERVE_DSH_SOURCE_READUNIT builtin-synthetic-requirements 2026-12-22 2026-12-15T06:45:00Z SYN-R101-2026-12-22 ok');
  await detail.locator('[data-worknerve-basis-toggle="2"]').click();
  const basis2 = detail.locator('[data-worknerve-basis-panel="2"]');
  await expect(basis2).toContainText('2026-12-15 14:45:00');
  await expect(basis2).toContainText('2026-12-18 09:00:00');
  await expect(basis1).toBeVisible();
  const source2 = basis2.locator('[data-worknerve-source-basis="SYN-R101-2026-12-22"]');
  await expect(source2).toContainText('合成需求源改期到 2026-12-22');
  await expect(source2).toContainText('worknerve-synthetic-requirements');
  await expect(source2).toContainText('版本 8');
  await expect(source2).toContainText('2026-12-15 14:45:05');
  const dbAfterTwo = inspectDb(explicitState);
  assert.deepEqual(dbAfterTwo.fact, [['R-101', '2026-12-22']]);
  assert.equal(dbAfterTwo.events, 2);
  assert.deepEqual(dbAfterTwo.watermark, [['R-101', 8, 2]]);
  assert.deepEqual(dbAfterTwo.basis, ['SYN-R101-2026-12-20', 'SYN-R101-2026-12-22']);

  // Close/reopen panel reads persisted state without reloading the Host.
  await panel.getByRole('button', { name: '关闭 WorkNerve 工作台' }).click();
  await expect(panel).toHaveCount(0);
  await expect(opened.launcher).toBeVisible();
  await opened.launcher.click();
  await expect(panel.locator('[data-worknerve-day="2026-12-22"]')).toContainText('R-101 当前计划', { timeout: 10000 });
  await panel.locator('[data-worknerve-requirement="R-101"]').click();
  await expect(panel.locator('[data-worknerve-detail="R-101"] [data-worknerve-current]')).toContainText('2026-12-22');
  await expect(panel.locator('[data-worknerve-detail="R-101"]')).toContainText('改期历史（2 次）');

  // Quit launcher with q: explicit state is retained and its Host stops.
  await stopTrial(first, 0);
  assert.ok(existsSync(explicitState), 'explicit --state trial directory must be retained');
  assert.ok(first.output.includes('已保留--state 试用目录'));
  assert.equal(await hostStopped(first.url), true, 'trial Host should stop after q');
  console.log('Trial launcher q exit stopped its DSH Host and retained explicit --state directory for restart.');

  // Restart trial with the same --state directory: persisted R-101 continues
  // with built-in updates 12-24 (rev9) and 12-26 (rev10).
  const second = startTrial(['--state', explicitState]);
  await second.ready;
  assert.equal(resolve(second.reportedState), resolve(explicitState));
  const page2 = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const opened2 = await openWorkbench(page2, second.url);
  const panel2 = opened2.panel;
  await expect(panel2.locator('[data-worknerve-day="2026-12-22"]')).toContainText('R-101 当前计划', { timeout: 10000 });
  await panel2.locator('[data-worknerve-requirement="R-101"]').click();
  const detail2 = panel2.locator('[data-worknerve-detail="R-101"]');
  await expect(detail2.locator('[data-worknerve-original]')).toContainText('2026-12-18');
  await expect(detail2.locator('[data-worknerve-current]')).toContainText('2026-12-22');
  await expect(detail2).toContainText('改期历史（2 次）');

  await panel2.getByRole('button', { name: '模拟来源改期到 2026-12-24' }).click();
  await expect(detail2.locator('[data-worknerve-current]')).toContainText('2026-12-24', { timeout: 10000 });
  await expect(detail2).toContainText('改期历史（3 次）');
  await expectTrace(second, 'WORKNERVE_DSH_SOURCE_READUNIT builtin-synthetic-requirements 2026-12-24 2026-12-16T02:30:00Z SYN-R101-2026-12-24 ok');
  await detail2.locator('[data-worknerve-basis-toggle="3"]').click();
  const basis3 = detail2.locator('[data-worknerve-basis-panel="3"]');
  await expect(basis3).toContainText('2026-12-16 10:30:00');
  const source3 = basis3.locator('[data-worknerve-source-basis="SYN-R101-2026-12-24"]');
  await expect(source3).toContainText('版本 9');
  await expect(source3).toContainText('2026-12-16 10:30:05');

  await panel2.getByRole('button', { name: '模拟来源改期到 2026-12-26' }).click();
  await expect(detail2.locator('[data-worknerve-current]')).toContainText('2026-12-26', { timeout: 10000 });
  await expect(detail2.locator('[data-worknerve-original]')).toContainText('2026-12-18');
  await expect(detail2).toContainText('改期历史（4 次）');
  await expect(panel2.locator('[data-worknerve-day="2026-12-26"]')).toContainText('R-101 当前计划');
  await expectTrace(second, 'WORKNERVE_DSH_SOURCE_READUNIT builtin-synthetic-requirements 2026-12-26 2026-12-16T06:45:00Z SYN-R101-2026-12-26 ok');
  await detail2.locator('[data-worknerve-basis-toggle="4"]').click();
  const basis4 = detail2.locator('[data-worknerve-basis-panel="4"]');
  await expect(basis4).toContainText('2026-12-16 14:45:00');
  await expect(basis4).toContainText('2026-12-18 09:00:00');
  const source4 = basis4.locator('[data-worknerve-source-basis="SYN-R101-2026-12-26"]');
  await expect(source4).toContainText('版本 10');
  await expect(source4).toContainText('2026-12-16 14:45:05');
  await expect(detail2.locator('[data-worknerve-change]')).toHaveCount(4);
  const dbAfterFour = inspectDb(explicitState);
  assert.deepEqual(dbAfterFour.fact, [['R-101', '2026-12-26']]);
  assert.equal(dbAfterFour.events, 4);
  assert.deepEqual(dbAfterFour.watermark, [['R-101', 10, 4]]);
  assert.deepEqual(dbAfterFour.basis, ['SYN-R101-2026-12-20', 'SYN-R101-2026-12-22', 'SYN-R101-2026-12-24', 'SYN-R101-2026-12-26']);

  // Close/reopen after all four updates still shows 12-26 / 4 changes.
  await panel2.getByRole('button', { name: '关闭 WorkNerve 工作台' }).click();
  await expect(panel2).toHaveCount(0);
  await expect(opened2.launcher).toBeVisible();
  await opened2.launcher.click();
  await expect(panel2.locator('[data-worknerve-day="2026-12-26"]')).toContainText('R-101 当前计划', { timeout: 10000 });
  await panel2.locator('[data-worknerve-requirement="R-101"]').click();
  await expect(panel2.locator('[data-worknerve-detail="R-101"] [data-worknerve-current]')).toContainText('2026-12-26');
  await expect(panel2.locator('[data-worknerve-detail="R-101"]')).toContainText('改期历史（4 次）');
  await stopTrial(second, 0);
  assert.equal(await hostStopped(second.url), true);
  console.log('Trial restart on same --state continued built-in manual updates 12-24 -> 12-26; current/history/basis/revision 9/10 persisted.');

  // Part 2: default auto-temp trial run (no --state) loads real DSH Web and
  // cleans only its own temp directory on q exit.
  const ephemeral = startTrial([]);
  await ephemeral.ready;
  const ephemeralState = ephemeral.reportedState;
  assert.ok(existsSync(ephemeralState), 'auto temp trial state directory should exist while running');
  assert.notEqual(resolve(ephemeralState), resolve(explicitState));
  const page3 = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const opened3 = await openWorkbench(page3, ephemeral.url);
  await expect(opened3.panel.locator('[data-worknerve-day="2026-12-18"]')).toContainText('R-101 原计划');
  await delay(200);
  await stopTrial(ephemeral, 0);
  assert.ok(ephemeral.output.includes('已清理自动创建的临时状态目录'));
  assert.equal(existsSync(ephemeralState), false, 'auto temp trial state directory must be cleaned on q exit');
  assert.equal(await hostStopped(ephemeral.url), true);
  console.log('Default auto-temp trial launcher loaded DSH Web, printed URL/state, stopped its Host and removed its own temp state on q exit.');

  // Aggregate trace evidence for the built-in provider journey.
  const allOutput = [first.output, second.output].join('\n');
  for (const marker of [
    'WORKNERVE_DSH_SOURCE_POLL_CONFIG mode=builtin-manual pollMs=0',
    'WORKNERVE_DSH_SOURCE_READUNIT builtin-synthetic-requirements 2026-12-20 2026-12-15T02:30:00Z SYN-R101-2026-12-20 ok',
    'WORKNERVE_DSH_SOURCE_READUNIT builtin-synthetic-requirements 2026-12-22 2026-12-15T06:45:00Z SYN-R101-2026-12-22 ok',
    'WORKNERVE_DSH_SOURCE_READUNIT builtin-synthetic-requirements 2026-12-24 2026-12-16T02:30:00Z SYN-R101-2026-12-24 ok',
    'WORKNERVE_DSH_SOURCE_READUNIT builtin-synthetic-requirements 2026-12-26 2026-12-16T06:45:00Z SYN-R101-2026-12-26 ok'
  ]) assert.ok(allOutput.includes(marker), 'trial trace missing ' + marker);
  assert.equal(allOutput.includes('WORKNERVE_DSH_SOURCE_POLL retry'), false, 'built-in manual provider must have no polling retries');
  assert.equal(allOutput.includes('WORKNERVE_DSH_SOURCE_POLL ok'), false);
  console.log('DSH Web built-in manual provider journey passed via trial launcher: 12-18 -> 12-20 -> 12-22 -> restart -> 12-24 -> 12-26, rev7..10, no auto-poll.');
} catch (error) {
  for (const handle of trials) {
    if (handle.stderr.trim()) console.error('trial stderr tail:', handle.stderr.trim().split(/\r?\n/).slice(-6).join('\n').replace(/https?:\/\/\S+/g, '[url omitted]'));
  }
  throw error;
} finally {
  try { await browser?.close(); } catch { /* cleanup */ }
  for (const handle of [...trials]) {
    try { await stopTrial(handle, null); } catch { try { handle.child.kill(); } catch { /* own child */ } }
  }
  await rm(scratchRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});
}
