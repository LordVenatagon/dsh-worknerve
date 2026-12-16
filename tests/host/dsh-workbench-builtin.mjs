import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { access, mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';
import {
  leaveAtlas, openAtlas, openDemo, openRequirementInspector, reopenAtlas, rescheduleViaUi,
  selectChange, selectEvidence
} from './atlas-ui-helpers.mjs';

// Real DSH Web verification of the formal Atlas main-panel workbench and the
// default built-in manual synthetic provider through the actual trial launcher.

const root = fileURLToPath(new URL('../../', import.meta.url));
const desktopRoot = process.env.WORKNERVE_DSH_DESKTOP_ROOT;
if (!desktopRoot || process.platform !== 'win32') throw Error('Set WORKNERVE_DSH_DESKTOP_ROOT to an approved Windows DSH installation');
const desktop = await realpath(desktopRoot);
await access(join(desktop, 'DeepSeek Harness.exe'));
const scratch = join(root, '.nx');
await mkdir(scratch, { recursive: true });
const scratchRoot = await realpath(scratch);
const runRoot = await mkdtemp(join(scratchRoot, 'dsh-trial-builtin-'));
const explicitState = join(runRoot, 'trial-state');
const trialScript = join(root, 'scripts/trial-dsh-workbench.mjs');
const shots = join(scratchRoot, 'atlas');
await mkdir(shots, { recursive: true });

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
  if (result === null) { handle.child.kill(); throw Error('trial launcher did not exit after q'); }
  trials.delete(handle);
  if (expectCode !== null) {
    assert.equal(result.code, expectCode, 'trial launcher exit code; stderr=' + handle.stderr.slice(-500));
    assert.match(handle.output, /已停止本脚本启动的 DSH Host。/);
  }
  return result;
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
    } catch { return true; }
  }
  return false;
}

const expectTrace = async (handle, marker) => {
  await expect.poll(() => handle.output.includes(marker), { timeout: 10000 }).toBe(true);
};

async function box(locator) {
  const value = await locator.boundingBox();
  assert.ok(value, 'expected layout box for ' + locator);
  return value;
}

async function assertAtlasGeometry(app, label) {
  const issues = await app.evaluate(el => {
    const axis = el.querySelector('[data-atlas-axis]');
    const canvas = el.querySelector('[data-atlas-canvas]');
    if (!axis || !canvas) return ['missing axis/canvas'];
    const axisR = axis.getBoundingClientRect();
    const canvasR = canvas.getBoundingClientRect();
    const problems = [];
    const visible = e => {
      const r = e.getBoundingClientRect();
      const s = getComputedStyle(e);
      return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden' && parseFloat(s.opacity) > .01;
    };
    const check = (selector, bounds, kind) => {
      for (const e of el.querySelectorAll(selector)) {
        if (!visible(e)) continue;
        const r = e.getBoundingClientRect();
        if (r.left < bounds.left - 1 || r.right > bounds.right + 1 || r.top < bounds.top - 2 || r.bottom > bounds.bottom + 2) {
          problems.push(kind + ' clipped: "' + (e.textContent || '').trim().slice(0, 32) + '" leftDelta=' +
            Math.round(r.left - bounds.left) + ' rightDelta=' + Math.round(r.right - bounds.right));
        }
      }
    };
    check('[data-atlas-tick],[data-atlas-today-marker],[data-atlas-month]', axisR, 'axis');
    check('[data-atlas-plan-flag],.atlas-node-label,[data-atlas-change-event],[data-atlas-change-cluster]', canvasR, 'canvas');
    const overlaps = (selector, kind) => {
      const elements = [...el.querySelectorAll(selector)].filter(visible);
      for (let i = 0; i < elements.length; i += 1) {
        for (let j = i + 1; j < elements.length; j += 1) {
          const a = elements[i].getBoundingClientRect();
          const b = elements[j].getBoundingClientRect();
          if (a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1) {
            problems.push(kind + ' overlap: "' + (elements[i].textContent || '').trim().slice(0, 24) + '" / "' +
              (elements[j].textContent || '').trim().slice(0, 24) + '"');
          }
        }
      }
    };
    overlaps('[data-atlas-plan-flag]', 'flag');
    overlaps('.atlas-node-label', 'node');
    overlaps('[data-atlas-change-event],[data-atlas-change-cluster]', 'event');
    overlaps('[data-atlas-axis-tick]', 'tick');
    if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) problems.push('atlas app overflow');
    return problems;
  });
  assert.deepEqual(issues, [], label + ': Atlas plot clipping/overlap guard');
}

async function assertKnownBoundariesVisible(app, label) {
  const canvas = await box(app.locator('[data-atlas-canvas]'));
  const left = canvas.x - 1.5;
  const right = canvas.x + canvas.width + 1.5;
  const assertInside = async (locator, name) => {
    await expect(locator).toBeVisible();
    const rect = await box(locator);
    assert.ok(rect.x >= left && rect.x + rect.width <= right,
      label + ': ' + name + ' should be fully inside the real plot [' + Math.round(rect.x - canvas.x) + ', ' +
      Math.round(rect.x + rect.width - canvas.x) + '] vs width ' + Math.round(canvas.width));
  };
  // Every real lifecycle node (including earliest Design 12-10 and later Release decision 12-22)
  // must be present in the viewport, even when extreme overview density labels only the current phase.
  for (const id of ['R-101-P1', 'R-101-P2', 'R-101-P3', 'R-101-P4']) {
    await assertInside(app.locator('[data-atlas-node="' + id + '"]'), 'real node ' + id);
  }
  // Original and latest real current plan boundaries must both be visible, including 12-26 after four changes.
  const original = app.locator('[data-atlas-plan-flag="original"]');
  await expect(original).toContainText('原计划 12-18');
  await assertInside(original, 'original plan flag 12-18');
  const current = app.locator('[data-atlas-plan-flag="current"]');
  await expect(current).toContainText('当前计划 12-26');
  await assertInside(current, 'current plan flag 12-26');
  // Both real occurredAt clusters remain readable.
  const clusters = app.locator('[data-atlas-change-cluster]');
  await expect(clusters).toHaveCount(2);
  await expect(clusters.nth(0)).toContainText('改期 ×2 · 12-15');
  await expect(clusters.nth(1)).toContainText('改期 ×2 · 12-16');
  await assertInside(clusters.nth(0), 'change cluster 12-15');
  await assertInside(clusters.nth(1), 'change cluster 12-16');
  // The axis explicitly carries the real latest boundary 12-26 as a full tick.
  const latestTick = app.locator('[data-atlas-tick="2026-12-26"]');
  await assertInside(latestTick, 'axis tick 12-26');
}

try {
  // Part 1: explicit --state trial, native main-panel UI and built-in journey.
  const first = startTrial(['--state', explicitState]);
  await first.ready;
  assert.equal(resolve(first.reportedState), resolve(explicitState));
  await expect.poll(() => first.output.includes('来源模式: 默认内建手动合成来源（未连接外部来源，不自动轮询）。')).toBe(true);
  assert.ok(first.output.includes('WorkNerve 试用 URL: http://127.0.0.1:'));
  console.log('Trial launcher started real installed DSH Web (explicit state, built-in manual provider).');

  browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const firstOpened = await openAtlas(page, first.url);
  const app = firstOpened.app;
  const nav = firstOpened.nav;
  assert.equal(await page.getByRole('button', { name: '需求动态', exact: true }).getAttribute('aria-current'), 'page');
  assert.ok(await page.getByRole('button', { name: '新建会话' }).first().isVisible(), 'DSH native shell/sidebar should remain visible');
  const appBox = await box(app);
  assert.ok(appBox.width >= 1000 && appBox.height >= 700, 'Atlas should occupy the full DSH main region');
  assert.equal(Math.round((await box(app.locator('[data-atlas-topbar]'))).height), 48);
  assert.equal(Math.round((await box(app.locator('[data-atlas-heading]'))).height), 76);
  assert.equal(Math.round((await box(app.locator('[data-atlas-toolbar]'))).height), 43);
  assert.equal(Math.round((await box(app.locator('[data-atlas-axis]'))).height), 58);
  assert.equal(Math.round((await box(app.locator('[data-atlas-footer]'))).height), 33);
  assert.equal(Math.round((await box(app.locator('[data-atlas-index-pane]'))).width), 316);
  assert.equal(Math.round((await box(app.locator('[data-atlas-row="R-101"]'))).height), 120);
  assert.equal(Math.round((await box(app.locator('[data-atlas-index-row="R-101"]'))).height), 120);
  await expect(app.locator('[data-atlas-inspector]')).toHaveCount(0);

  // Initial real data first glance.
  const entry = app.locator('[data-atlas-index-row="R-101"]');
  await expect(entry.locator('.atlas-index-title')).toHaveText('Release preparation');
  await expect(entry.locator('[data-atlas-requirement-id]')).toHaveText('R-101');
  await expect(entry.locator('.atlas-index-phase')).toContainText('Implementation');
  await expect(entry.locator('[data-atlas-next-label]')).toHaveText('Verification');
  await expect(entry.locator('[data-atlas-next-count]')).toContainText(/剩 \d+ 天|今天|逾期/);
  await expect(entry).toContainText('尚无改期');
  const summary = app.locator('[data-atlas-summary]');
  await expect(summary).toContainText('1 项未归档');
  await expect(summary).toContainText('1 个下一节点');
  await expect(summary).toContainText('2 项获准证据');
  await expect(summary).toContainText('覆盖未知');
  const nodes = app.locator('[data-atlas-node]');
  await expect(nodes).toHaveCount(4);
  await expect(app.locator('[data-atlas-node="R-101-P1"]')).toHaveAttribute('data-atlas-node-state', 'done');
  await expect(app.locator('[data-atlas-node="R-101-P1"]')).toContainText('Design 12-10');
  await expect(app.locator('[data-atlas-node="R-101-P2"]')).toHaveAttribute('data-atlas-node-state', 'current');
  await expect(app.locator('[data-atlas-node="R-101-P2"]')).toContainText('Implementation 12-18');
  await expect(app.locator('[data-atlas-node="R-101-P3"]')).toHaveAttribute('data-atlas-node-state', 'next');
  await expect(app.locator('[data-atlas-node="R-101-P3"]')).toContainText('Verification 12-20');
  await expect(app.locator('[data-atlas-node="R-101-P4"]')).toHaveAttribute('data-atlas-node-state', 'later');
  await expect(app.locator('[data-atlas-node="R-101-P4"]')).toContainText('Release decision 12-22');
  await expect(app.locator('[data-atlas-track="actual"]')).toHaveCount(1);
  await expect(app.locator('[data-atlas-track="plan"]')).toHaveCount(1);
  await expect(app.locator('[data-atlas-plan-flag="planned-only"]')).toContainText('原计划 / 当前 12-18');
  await expect(app.locator('[data-atlas-change-event]')).toHaveCount(0);
  await expect(app.locator('[data-atlas-today-line]')).toHaveCount(1);
  await assertAtlasGeometry(app, 'initial closed 1440');
  await page.screenshot({ path: join(shots, 'atlas-initial-1440.png') });

  // Inspector: default closed, opens from row, real original/current/next/evidence, Escape restores focus & camera.
  const zoomBefore = await app.locator('[data-atlas-zoom-readout]').innerText();
  const rangeBefore = await app.locator('[data-atlas-range-label]').innerText();
  const inspector = await openRequirementInspector(app);
  await expect(app.locator('[data-atlas-close-inspector]')).toBeFocused();
  await expect(inspector.locator('[data-atlas-original]')).toContainText('2026-12-18');
  await expect(inspector.locator('[data-atlas-current]')).toContainText('2026-12-18');
  await expect(inspector.locator('[data-atlas-inspector-next]')).toContainText(/剩 \d+ 天/);
  await expect(inspector).toContainText('计划日期（date-only）2026-12-20');
  await expect(inspector.locator('[data-atlas-evidence="R-101-V1"]')).toContainText('Implementation checkpoint accepted');
  await expect(inspector.locator('[data-atlas-evidence="R-101-V2"]')).toContainText('Verification readiness evidence');
  await expect(inspector.locator('[data-atlas-inspector-change]')).toHaveCount(0);
  await expect(inspector).toContainText('尚无改期记录');
  await page.keyboard.press('Escape');
  await expect(app.locator('[data-atlas-inspector]')).toHaveCount(0);
  await expect(app.locator('[data-atlas-requirement="R-101"]')).toBeFocused();
  await expect(app.locator('[data-atlas-zoom-readout]')).toHaveText(zoomBefore);
  await expect(app.locator('[data-atlas-range-label]')).toHaveText(rangeBefore);

  // Adaptive Inspector for a lifecycle node, with honest actual-time unknown semantics.
  await app.locator('[data-atlas-node="R-101-P3"]').click();
  const nodeInspector = app.locator('[data-atlas-inspector="node"]');
  await expect(nodeInspector).toBeVisible();
  await expect(nodeInspector.locator('[data-atlas-inspector-title]')).toHaveText('Verification');
  await expect(nodeInspector).toContainText('下一节点');
  await expect(nodeInspector).toContainText('计划日期');
  await expect(nodeInspector).toContainText('2026-12-20');
  await expect(nodeInspector).toContainText('实际发生时间');
  await expect(nodeInspector).toContainText('未知');
  await nodeInspector.locator('[data-atlas-close-inspector]').click();
  await expect(app.locator('[data-atlas-inspector]')).toHaveCount(0);
  await expect(app.locator('[data-atlas-node="R-101-P3"]')).toBeFocused();

  // Search palette Ctrl+K filters real authorized items and Enter opens the object.
  await page.keyboard.press('Control+k');
  const command = app.locator('[data-atlas-command]');
  await expect(command).toBeVisible();
  await expect(app.locator('[data-atlas-search-input]')).toBeFocused();
  await app.locator('[data-atlas-search-input]').fill('R-101');
  await expect(app.locator('[data-atlas-search-result="R-101"]')).toHaveCount(1);
  await page.screenshot({ path: join(shots, 'atlas-search-1440.png') });
  await app.locator('[data-atlas-search-input]').press('Enter');
  await expect(command).toHaveCount(0);
  await expect(app.locator('[data-atlas-inspector="requirement"]')).toBeVisible();
  await app.locator('[data-atlas-close-inspector]').click();

  // Real toolbar controls: zoom/today/fit, density, lifecycle history, theme.
  const readout = app.locator('[data-atlas-zoom-readout]');
  const initialPx = parseFloat(zoomBefore);
  await app.locator('[data-atlas-zoom-in]').click();
  await expect.poll(async () => parseFloat(await readout.innerText())).toBeGreaterThan(initialPx);
  await app.locator('[data-atlas-zoom-out]').click();
  await expect.poll(async () => Math.round(parseFloat(await readout.innerText()))).toBe(Math.round(initialPx));
  await app.locator('[data-atlas-fit]').click();
  await expect.poll(async () => parseFloat(await readout.innerText())).toBeLessThanOrEqual(initialPx);
  await app.locator('[data-atlas-today]').click();
  await app.locator('[data-atlas-density="compact"]').click();
  await expect(app).toHaveAttribute('data-density', 'compact');
  assert.equal(Math.round((await box(app.locator('[data-atlas-row="R-101"]'))).height), 96);
  assert.equal(Math.round((await box(app.locator('[data-atlas-index-row="R-101"]'))).height), 96);
  await app.locator('[data-atlas-density="comfortable"]').click();
  assert.equal(Math.round((await box(app.locator('[data-atlas-row="R-101"]'))).height), 120);
  await app.locator('[data-atlas-theme-toggle]').click();
  await expect(app).toHaveAttribute('data-atlas-theme', 'dark');
  await page.screenshot({ path: join(shots, 'atlas-dark-1440.png') });
  await app.locator('[data-atlas-theme-toggle]').click();
  await expect(app).toHaveAttribute('data-atlas-theme', 'light');
  const scopeSelect = app.locator('[data-atlas-scope-select]');
  await scopeSelect.selectOption('completed');
  await expect(app.locator('[data-atlas-loading]')).toHaveCount(0, { timeout: 10000 });
  await expect(app.locator('.atlas-empty-canvas')).toContainText('没有可见的已完成需求');
  await expect(app.locator('[data-atlas-index-row]')).toHaveCount(0);
  await scopeSelect.selectOption('active');
  await expect(app.locator('[data-atlas-index-row="R-101"]')).toBeVisible({ timeout: 10000 });
  await expect(app.locator('[data-atlas-heading]')).toContainText('需求动态');

  // Re-enter the native panel through the real DSH sidebar to reset camera cleanly; the main panel unmounts/remounts.
  await leaveAtlas(page, '自动化任务');
  await reopenAtlas(page, first.url);
  await expect(app.locator('[data-atlas-inspector]')).toHaveCount(0);
  await expect(app.locator('[data-atlas-zoom-readout]')).toHaveText('60 px/日');

  // Built-in manual provider: initial state persists for > default poll interval and never auto-polls.
  await expectTrace(first, 'WORKNERVE_DSH_SOURCE_POLL_CONFIG mode=builtin-manual pollMs=0');
  assert.equal(first.output.includes('WORKNERVE_DSH_SOURCE_READUNIT'), false);
  await delay(2200);
  await expect(app.locator('[data-atlas-plan-flag="planned-only"]')).toContainText('12-18');
  await expect(app.locator('[data-atlas-change-event]')).toHaveCount(0);
  assert.equal(first.output.includes('WORKNERVE_DSH_SOURCE_READUNIT'), false, 'built-in provider must not auto-sync');
  const initialDb = inspectDb(explicitState);
  assert.deepEqual(initialDb.fact, [['R-101', '2026-12-18']]);
  assert.equal(initialDb.events, 0);
  assert.deepEqual(initialDb.watermark, []);
  console.log('Built-in provider did not auto-advance after 2.2s (>1500ms default poll interval); current stayed 12-18, events=0, no SOURCE_READUNIT trace.');

  // Built-in manual update #1: 12-20 via the restrained top-bar demo popover.
  const detail = await openRequirementInspector(app);
  await rescheduleViaUi(app, page, '2026-12-20');
  await expect(detail.locator('[data-atlas-current]')).toContainText('2026-12-20', { timeout: 10000 });
  await expect(detail.locator('[data-atlas-original]')).toContainText('2026-12-18');
  await expect(detail.locator('[data-atlas-inspector-change]')).toHaveCount(1);
  await expect(detail.locator('[data-atlas-inspector-focus]')).toContainText('发生时间（Asia/Singapore）2026-12-15 10:30:00');
  await expect(detail.locator('[data-atlas-inspector-focus]')).toContainText('2026-12-18 → 2026-12-20');
  await expect(detail.locator('[data-atlas-focus-basis][data-atlas-source-basis="SYN-R101-2026-12-20"]')).toContainText('合成需求源改期到 2026-12-20');
  const source1 = detail.locator('[data-atlas-focus-basis][data-atlas-source-basis="SYN-R101-2026-12-20"]');
  await expect(source1).toContainText('worknerve-synthetic-requirements');
  await expect(source1).toContainText('版本 7');
  await expect(source1).toContainText('2026-12-15 10:30:05');
  await expect(app.locator('[data-atlas-index-change="R-101"]')).toContainText('1 次计划变更');
  await expectTrace(first, 'WORKNERVE_DSH_SOURCE_READUNIT builtin-synthetic-requirements 2026-12-20 2026-12-15T02:30:00Z SYN-R101-2026-12-20 ok');

  // Built-in manual update #2: 12-22, source revision/basis version 8.
  const popover = await openDemo(app);
  await popover.locator('[data-atlas-synthetic-reschedule="2026-12-22"]').click();
  await expect(detail.locator('[data-atlas-current]')).toContainText('2026-12-22', { timeout: 10000 });
  await expect(detail.locator('[data-atlas-original]')).toContainText('2026-12-18');
  await expect(detail.locator('[data-atlas-inspector-change]')).toHaveCount(2);
  await expect(detail.locator('[data-atlas-inspector-focus]')).toContainText('发生时间（Asia/Singapore）2026-12-15 14:45:00');
  await expect(detail.locator('[data-atlas-inspector-focus]')).toContainText('2026-12-20 → 2026-12-22');
  await expect(detail.locator('[data-atlas-inspector-focus]')).toContainText('+2 天');
  const source2 = detail.locator('[data-atlas-focus-basis][data-atlas-source-basis="SYN-R101-2026-12-22"]');
  await expect(source2).toContainText('合成需求源改期到 2026-12-22');
  await expect(source2).toContainText('worknerve-synthetic-requirements');
  await expect(source2).toContainText('版本 8');
  await expect(source2).toContainText('2026-12-15 14:45:05');
  await expect(app.locator('[data-atlas-index-change="R-101"]')).toContainText('2 次计划变更');
  await expect(app.locator('[data-atlas-summary]')).toContainText('1 项已改期');
  await expect(app.locator('[data-atlas-summary]')).toContainText('2 次计划变更');
  await expectTrace(first, 'WORKNERVE_DSH_SOURCE_READUNIT builtin-synthetic-requirements 2026-12-22 2026-12-15T06:45:00Z SYN-R101-2026-12-22 ok');
  // Close the demo popover with a pointer click so the captured UI has no keyboard focus ring on the trigger.
  await app.locator('[data-atlas-demo-trigger]').click();
  await expect(app.locator('[data-atlas-demo-popover]')).toHaveCount(0);
  await assertAtlasGeometry(app, 'Inspector open rescheduled 1440');
  await page.screenshot({ path: join(shots, 'atlas-inspector-rescheduled-1440.png') });

  // Inspector open overview keeps the full real timeline visible (compact semantic labels).
  await expect(app).toHaveAttribute('data-atlas-zoom', 'overview');
  await expect(app.locator('[data-atlas-plan-flag="original"]')).toBeVisible();
  await expect(app.locator('[data-atlas-plan-flag="original"]')).toContainText('原计划 12-18');
  await expect(app.locator('[data-atlas-plan-flag="current"]')).toBeVisible();
  await expect(app.locator('[data-atlas-plan-flag="current"]')).toContainText('当前计划 12-22');
  await expect(app.locator('[data-atlas-change-event]')).toHaveCount(2);
  await expect(app.locator('[data-atlas-change-event="1"]')).toContainText('改期 1 12-18→12-20');
  await expect(app.locator('[data-atlas-change-event="2"]')).toContainText('改期 2 12-20→12-22');

  // Click secondary change event -> change Inspector with focus, basis, history, evidence drill-down.
  await app.locator('[data-atlas-change-event="2"]').click();
  const changeInspector = await selectChange(app, 2);
  await expect(changeInspector.locator('[data-atlas-inspector-title]')).toContainText('计划改期 2');
  await expect(changeInspector).toContainText('+2 天');
  await expect(changeInspector).toContainText('2026-12-15 14:45:00');
  const changeBasis = changeInspector.locator('[data-atlas-change-basis][data-atlas-source-basis="SYN-R101-2026-12-22"]');
  await expect(changeBasis).toContainText('合成需求源改期到 2026-12-22');
  await expect(changeBasis).toContainText('版本 8');
  await expect(changeBasis).toContainText('2026-12-15 14:45:05');
  await expect(changeInspector.locator('[data-atlas-inspector-change]')).toHaveCount(2);
  await page.screenshot({ path: join(shots, 'atlas-change-inspector-1440.png') });
  await changeInspector.locator('[data-atlas-evidence="R-101-V1"]').click();
  const evidenceInspector = await selectEvidence(app, 'R-101-V1');
  await expect(evidenceInspector.locator('[data-atlas-inspector-title]')).toHaveText('Implementation checkpoint accepted');
  await expect(evidenceInspector).toContainText('2026-12-18 09:00:00');
  await expect(evidenceInspector).toContainText('R-101-V1');
  await expect(evidenceInspector).toContainText('synthetic-ci');
  await evidenceInspector.locator('[data-atlas-inspector-parent]').click();
  await expect(app.locator('[data-atlas-inspector="requirement"]')).toBeVisible();
  await expect(detail.locator('[data-atlas-current]')).toContainText('2026-12-22');

  // Close Inspector: camera restores to user's 60 px/day detail and focus returns to the original row trigger.
  await app.locator('[data-atlas-close-inspector]').click();
  await expect(app.locator('[data-atlas-inspector]')).toHaveCount(0);
  await expect(app.locator('[data-atlas-requirement="R-101"]')).toBeFocused();
  await expect(app.locator('[data-atlas-zoom-readout]')).toHaveText('60 px/日');
  await expect(app).toHaveAttribute('data-atlas-zoom', 'detail');
  await expect(app.locator('[data-atlas-plan-flag="original"]')).toContainText('原计划 12-18');
  await expect(app.locator('[data-atlas-plan-flag="intermediate"]')).toContainText('中间计划 12-20');
  await expect(app.locator('[data-atlas-plan-flag="current"]')).toContainText('当前计划 12-22');
  await expect(app.locator('[data-atlas-change-event]')).toHaveCount(2);
  await delay(300);
  await assertAtlasGeometry(app, 'closed rescheduled 1440');
  await page.screenshot({ path: join(shots, 'atlas-rescheduled-closed-1440.png') });

  // Native navigation: switch away to another DSH global panel and back; persisted R-101 is read again.
  await leaveAtlas(page, '自动化任务');
  await reopenAtlas(page, first.url);
  await expect(app.locator('[data-atlas-inspector]')).toHaveCount(0);
  await expect(app.locator('[data-atlas-index-change="R-101"]')).toContainText('2 次计划变更');
  await openRequirementInspector(app);
  await expect(app.locator('[data-atlas-current]')).toContainText('2026-12-22');
  await expect(app.locator('[data-atlas-original]')).toContainText('2026-12-18');
  await expect(app.locator('[data-atlas-inspector-change]')).toHaveCount(2);
  const dbAfterTwo = inspectDb(explicitState);
  assert.deepEqual(dbAfterTwo.fact, [['R-101', '2026-12-22']]);
  assert.equal(dbAfterTwo.events, 2);
  assert.deepEqual(dbAfterTwo.watermark, [['R-101', 8, 2]]);
  assert.deepEqual(dbAfterTwo.basis, ['SYN-R101-2026-12-20', 'SYN-R101-2026-12-22']);

  // Quit launcher with q: explicit state is retained and its Host stops.
  await stopTrial(first, 0);
  assert.ok(existsSync(explicitState), 'explicit --state trial directory must be retained');
  assert.ok(first.output.includes('已保留--state 试用目录'));
  assert.equal(await hostStopped(first.url), true, 'trial Host should stop after q');
  console.log('Atlas native main panel + Inspector (requirement/node/change/evidence), search, zoom, density, theme, lifecycle and built-in 12-20 -> 12-22 passed.');

  // Part 2: restart trial with same --state; continue built-in updates 12-24 / 12-26.
  const second = startTrial(['--state', explicitState]);
  await second.ready;
  const page2 = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const secondOpened = await openAtlas(page2, second.url);
  const app2 = secondOpened.app;
  await expect(app2.locator('[data-atlas-inspector]')).toHaveCount(0);
  await expect(app2.locator('[data-atlas-index-change="R-101"]')).toContainText('2 次计划变更');
  await openRequirementInspector(app2);
  await expect(app2.locator('[data-atlas-original]')).toContainText('2026-12-18');
  await expect(app2.locator('[data-atlas-current]')).toContainText('2026-12-22');
  await expect(app2.locator('[data-atlas-inspector-change]')).toHaveCount(2);

  await rescheduleViaUi(app2, page2, '2026-12-24');
  await expect(app2.locator('[data-atlas-current]')).toContainText('2026-12-24', { timeout: 10000 });
  await expect(app2.locator('[data-atlas-inspector-change]')).toHaveCount(3);
  await expect(app2.locator('[data-atlas-inspector-focus]')).toContainText('发生时间（Asia/Singapore）2026-12-16 10:30:00');
  const source3 = app2.locator('[data-atlas-focus-basis][data-atlas-source-basis="SYN-R101-2026-12-24"]');
  await expect(source3).toContainText('版本 9');
  await expect(source3).toContainText('2026-12-16 10:30:05');
  await expectTrace(second, 'WORKNERVE_DSH_SOURCE_READUNIT builtin-synthetic-requirements 2026-12-24 2026-12-16T02:30:00Z SYN-R101-2026-12-24 ok');

  const popover2 = await openDemo(app2);
  await popover2.locator('[data-atlas-synthetic-reschedule="2026-12-26"]').click();
  await expect(app2.locator('[data-atlas-current]')).toContainText('2026-12-26', { timeout: 10000 });
  await expect(app2.locator('[data-atlas-original]')).toContainText('2026-12-18');
  await expect(app2.locator('[data-atlas-inspector-change]')).toHaveCount(4);
  await expect(app2.locator('[data-atlas-inspector-focus]')).toContainText('发生时间（Asia/Singapore）2026-12-16 14:45:00');
  const source4 = app2.locator('[data-atlas-focus-basis][data-atlas-source-basis="SYN-R101-2026-12-26"]');
  await expect(source4).toContainText('版本 10');
  await expect(source4).toContainText('2026-12-16 14:45:05');
  await expect(app2.locator('[data-atlas-summary]')).toContainText('1 项已改期');
  await expect(app2.locator('[data-atlas-summary]')).toContainText('4 次计划变更');
  await expectTrace(second, 'WORKNERVE_DSH_SOURCE_READUNIT builtin-synthetic-requirements 2026-12-26 2026-12-16T06:45:00Z SYN-R101-2026-12-26 ok');
  await app2.locator('[data-atlas-demo-trigger]').click();
  await expect(app2.locator('[data-atlas-demo-popover]')).toHaveCount(0);
  await assertKnownBoundariesVisible(app2, 'Inspector overview four changes 1440');
  await assertAtlasGeometry(app2, 'Inspector open four changes 1440');
  await page2.screenshot({ path: join(shots, 'atlas-inspector-4-changes-1440.png') });
  // Same four-update Inspector overview at 1920x1080 must also keep every real boundary in view.
  await page2.setViewportSize({ width: 1920, height: 1080 });
  await delay(360);
  await assertKnownBoundariesVisible(app2, 'Inspector overview four changes 1920');
  await assertAtlasGeometry(app2, 'Inspector overview four changes 1920');
  await page2.screenshot({ path: join(shots, 'atlas-inspector-4-changes-1920.png') });
  await page2.setViewportSize({ width: 1440, height: 900 });
  await delay(360);
  const dbAfterFour = inspectDb(explicitState);
  assert.deepEqual(dbAfterFour.fact, [['R-101', '2026-12-26']]);
  assert.equal(dbAfterFour.events, 4);
  assert.deepEqual(dbAfterFour.watermark, [['R-101', 10, 4]]);
  assert.deepEqual(dbAfterFour.basis, [
    'SYN-R101-2026-12-20', 'SYN-R101-2026-12-22', 'SYN-R101-2026-12-24', 'SYN-R101-2026-12-26'
  ]);
  await app2.locator('[data-atlas-close-inspector]').click();
  await expect(app2.locator('[data-atlas-inspector]')).toHaveCount(0);
  // Closing Inspector after the domain grew (12-24 -> 12-28 padding) adapts the default camera to the
  // all-real-boundaries fit; the initial four-update view must show 12-26 and every real node/event.
  await expect(app2).toHaveAttribute('data-atlas-zoom', 'overview');
  await assertKnownBoundariesVisible(app2, 'initial closed four changes 1440');
  await assertAtlasGeometry(app2, 'closed four changes initial 1440');
  await page2.screenshot({ path: join(shots, 'atlas-rescheduled-4-changes-closed-1440.png') });
  // Explicit fit must also cover all real boundaries end-to-end without cut labels.
  await app2.locator('[data-atlas-fit]').click();
  await expect(app2).toHaveAttribute('data-atlas-zoom', 'overview');
  await assertKnownBoundariesVisible(app2, 'fit four changes 1440');
  await expect(app2.locator('[data-atlas-plan-flag="original"]')).toContainText('原计划 12-18');
  await expect(app2.locator('[data-atlas-plan-flag="current"]')).toContainText('当前计划 12-26');
  await expect(app2.locator('[data-atlas-change-cluster]')).toHaveCount(2);
  await expect(app2.locator('[data-atlas-change-cluster]').nth(0)).toContainText('改期 ×2 · 12-15');
  await expect(app2.locator('[data-atlas-change-cluster]').nth(1)).toContainText('改期 ×2 · 12-16');
  await assertAtlasGeometry(app2, 'closed four changes 1440');
  // Re-enter once more to verify persisted 12-26 / 4 changes remains readable after restart and reopen.
  await leaveAtlas(page2, '自动化任务');
  await reopenAtlas(page2, second.url);
  await expect(app2.locator('[data-atlas-index-change="R-101"]')).toContainText('4 次计划变更');
  await openRequirementInspector(app2);
  await expect(app2.locator('[data-atlas-original]')).toContainText('2026-12-18');
  await expect(app2.locator('[data-atlas-current]')).toContainText('2026-12-26');
  await expect(app2.locator('[data-atlas-inspector-change]')).toHaveCount(4);
  await delay(360);
  await assertKnownBoundariesVisible(app2, 'Inspector overview four changes after restart 1440');
  await assertAtlasGeometry(app2, 'Inspector overview four changes after restart 1440');
  await page2.screenshot({ path: join(shots, 'atlas-after-restart-1440.png') });
  await stopTrial(second, 0);
  assert.equal(await hostStopped(second.url), true);
  console.log('Trial restart on same --state continued built-in manual updates 12-24 -> 12-26; current/history/basis/revision 9/10 persisted.');

  // Part 3: default auto-temp trial run loads real DSH Web Atlas and cleans its own temp state on q exit.
  const ephemeral = startTrial([]);
  await ephemeral.ready;
  const ephemeralState = ephemeral.reportedState;
  assert.ok(existsSync(ephemeralState));
  const page3 = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const thirdOpened = await openAtlas(page3, ephemeral.url);
  await expect(thirdOpened.app.locator('[data-atlas-plan-flag="planned-only"]')).toContainText('12-18');
  await delay(200);

  // 1920x1080 initial + Inspector: all real ticks/nodes/flags complete, no clipping/overlap.
  const page1920 = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  const opened1920 = await openAtlas(page1920, ephemeral.url);
  await assertAtlasGeometry(opened1920.app, '1920 initial closed');
  await page1920.screenshot({ path: join(shots, 'atlas-initial-1920.png') });
  await openRequirementInspector(opened1920.app);
  await delay(320);
  await assertAtlasGeometry(opened1920.app, '1920 Inspector open');
  await page1920.screenshot({ path: join(shots, 'atlas-inspector-1920.png') });
  await page1920.close();

  // Narrow 1100x800: Inspector overlays from the right instead of squeezing the timeline.
  const pageNarrow = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  const narrowUi = await openAtlas(pageNarrow, ephemeral.url);
  await assertAtlasGeometry(narrowUi.app, 'narrow closed 1100');
  const narrowCanvasBefore = await box(narrowUi.app.locator('[data-atlas-canvas]'));
  const narrowInspector = await openRequirementInspector(narrowUi.app);
  await delay(320);
  assert.equal(await narrowInspector.evaluate(el => getComputedStyle(el).position), 'absolute',
    'narrow-container Inspector should overlay instead of squeezing the timeline');
  const narrowCanvasAfter = await box(narrowUi.app.locator('[data-atlas-canvas]'));
  assert.ok(Math.abs(narrowCanvasAfter.width - narrowCanvasBefore.width) < 1,
    'overlay Inspector must not change timeline width');
  const narrowAppBox = await box(narrowUi.app);
  const narrowInspectorBox = await box(narrowInspector);
  assert.ok(narrowInspectorBox.x >= narrowAppBox.x - 1 &&
    narrowInspectorBox.x + narrowInspectorBox.width <= narrowAppBox.x + narrowAppBox.width + 1,
    'overlay Inspector must stay inside the Atlas app bounds');
  await pageNarrow.screenshot({ path: join(shots, 'atlas-narrow-inspector-1100.png') });
  await pageNarrow.close();

  // Reduced-motion media query suppresses the current-phase halo animation while keeping static semantics.
  await page3.emulateMedia({ reducedMotion: 'reduce' });
  const reducedDuration = await page3.locator('[data-atlas-node="R-101-P2"] .atlas-node-glyph')
    .evaluate(el => getComputedStyle(el, '::after').animationDuration);
  assert.ok(['0.001ms', '1e-06s', '0.000001s'].includes(reducedDuration),
    'reduced motion should suppress current halo animation, got ' + reducedDuration);
  await page3.emulateMedia({ reducedMotion: 'no-preference' });

  await stopTrial(ephemeral, 0);
  assert.ok(ephemeral.output.includes('已清理自动创建的临时状态目录'));
  assert.equal(existsSync(ephemeralState), false, 'auto temp trial state directory must be cleaned on q exit');
  assert.equal(await hostStopped(ephemeral.url), true);
  console.log('Default auto-temp trial launcher loaded the native Atlas main panel and removed its own temp state on q exit.');

  // Trace evidence: default built-in manual provider, no auto-poll retries.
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
  console.log('DSH Web Atlas native main-panel journey passed via trial launcher: built-in manual provider 12-18 -> 12-20 -> 12-22 -> restart -> 12-24 -> 12-26, rev7..10, no auto-poll.');
  console.log('Screenshots: ' + shots);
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
  await rm(runRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});
}
