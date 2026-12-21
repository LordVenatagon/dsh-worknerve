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

// The expected visible date ranges below are the Dec 16 scenario in the
// business timezone. Fix Date only, leaving real animation frames and SSE live.
async function legacyPage(options) {
  const page = await browser.newPage({ locale: 'zh-CN', ...options });
  await page.clock.setFixedTime(new Date('2026-12-16T07:00:00Z'));
  return page;
}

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

async function assertFont(locator, expectedPx, label) {
  const size = await locator.evaluate(el => getComputedStyle(el).fontSize);
  assert.equal(size, expectedPx + 'px', label + ': expected ' + expectedPx + 'px, got ' + size);
}
async function inside(locator, container, name, tolerance = 1.5) {
  await expect(locator).toBeVisible();
  const r = await box(locator);
  assert.ok(r.x >= container.x - tolerance && r.x + r.width <= container.x + container.width + tolerance,
    name + ' outside bounds: [' + Math.round(r.x - container.x) + ',' + Math.round(r.x + r.width - container.x) + '] vs ' + Math.round(container.width));
}
async function assertClosedOverview(app, label, { changes = 0 } = {}) {
  const canvas = await box(app.locator('[data-atlas-canvas]'));
  const labels = app.locator('.atlas-node-label');
  await expect(labels).toHaveCount(4);
  for (const id of ['R-101-P1', 'R-101-P2', 'R-101-P3', 'R-101-P4']) {
    await inside(app.locator('[data-atlas-node="' + id + '"]'), canvas, label + ' node ' + id);
    const fs = parseFloat(await app.locator('[data-atlas-node="' + id + '"] .atlas-node-label').evaluate(el => getComputedStyle(el).fontSize));
    assert.ok(fs >= 11 && fs <= 13, label + ': readable stage label size expected 11..13, got ' + fs);
  }
  const original = app.locator('[data-atlas-plan-flag="original"], [data-atlas-plan-flag="planned-only"]').first();
  await expect(original).toContainText(/原(计划)?( \/ 当前)? 12-18/);
  await inside(original, canvas, label + ' original flag');
  if (changes > 0) {
    const flags = app.locator('[data-atlas-plan-flag]');
    await expect(flags).toHaveCount(changes + 1);
    for (const flag of await flags.all()) {
      await inside(flag, canvas, label + ' flag');
      assert.equal(await flag.evaluate(el => getComputedStyle(el).fontSize), '11px', label + ': flag font');
      assert.notEqual(await flag.evaluate(el => getComputedStyle(el).display), 'none', label + ': no plan flag may be hidden');
    }
    const current = app.locator('[data-atlas-plan-flag="current"]');
    await expect(current).toContainText(/当前(计划)? 12-(20|22|26)/);
    if (changes > 2) {
      const clusters = app.locator('[data-atlas-change-cluster]');
      await expect(clusters).toHaveCount(2);
      await expect(clusters.nth(0)).toContainText('改期 ×2 · 12-15');
      await expect(clusters.nth(1)).toContainText('改期 ×2 · 12-16');
      for (const c of await clusters.all()) { await inside(c, canvas, label + ' cluster'); assert.equal(await c.evaluate(el => getComputedStyle(el).fontSize), '11.5px', label + ': cluster font'); }
      const tick = app.locator('[data-atlas-tick="2026-12-26"]');
      await inside(tick, canvas, label + ' tick 12-26');
    } else if (changes === 2) {
      await expect(app.locator('[data-atlas-change-event]')).toHaveCount(2);
    }
  } else await expect(app.locator('[data-atlas-plan-flag="planned-only"]')).toHaveCount(1);
  await assertFont(app.locator('.atlas-tool-btn').first(), 12, label + ' toolbar');
  await assertFont(app.locator('[data-atlas-density="comfortable"]'), 12, label + ' density');
  await assertFont(app.locator('[data-atlas-scope-select]'), 12, label + ' select');
  await expect(app.locator('[data-atlas-track="actual"]')).toHaveCount(0);
  await expect(app.locator('[data-atlas-track="plan"]')).toHaveCount(1);
  await assertAtlasGeometry(app, label);
}
async function assertOverlayWindow(app, label, { flags, minNodes }) {
  await delay(340);
  await expect(app).toHaveAttribute('data-atlas-inspector-mode', 'overlay');
  await expect(app.locator('[data-atlas-inspector]')).toHaveCSS('position', 'absolute');
  const canvas = await box(app.locator('[data-atlas-canvas]'));
  const bed = { x: canvas.x, width: canvas.width - 410 };
  const labels = app.locator('.atlas-node-label');
  const count = await labels.count();
  assert.ok(count >= minNodes, label + ': only ' + count + ' stage labels in visible bed; expected ≥ ' + minNodes);
  for (const labelEl of await labels.all()) {
    await inside(labelEl, bed, label + ' stage label');
    assert.equal(await labelEl.evaluate(el => getComputedStyle(el).fontSize), '13px', label + ': visible stage label must be 13px');
  }
  const flagLoc = app.locator('[data-atlas-plan-flag]');
  await expect(flagLoc).toHaveCount(flags);
  for (const flag of await flagLoc.all()) {
    await inside(flag, bed, label + ' plan flag');
    assert.equal(await flag.evaluate(el => getComputedStyle(el).fontSize), '11px', label + ': flag font');
  }
  if (flags > 1) await expect(app.locator('[data-atlas-plan-flag="current"]')).toContainText(/当前(计划)? 12-(20|22|26)/);
  await expect(app.locator('.atlas-canvas-hint')).toContainText('Esc 关闭查看完整轨迹与改期历史');
  await expect(app.locator('[data-atlas-inspector-node]')).toHaveCount(4);
  await assertAtlasGeometry(app, label);
}
function lum(css) {
  const m = String(css).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  return m ? .2126 * Number(m[1]) + .7152 * Number(m[2]) + .0722 * Number(m[3]) : NaN;
}

try {
  // Part 1: explicit --state trial, native main panel, accessibility, honest planned semantics, built-in updates.
  const first = startTrial(['--r101', '--state', explicitState]);
  await first.ready;
  assert.equal(resolve(first.reportedState), resolve(explicitState));
  await expect.poll(() => first.output.includes('来源模式: 默认内建手动合成来源（未连接外部来源，不自动轮询）。')).toBe(true);
  browser = await chromium.launch({ channel: 'chrome' });
  const page = await legacyPage({ viewport: { width: 1440, height: 900 } });
  const pageErrors = [];
  page.on('pageerror', e => pageErrors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') pageErrors.push(m.text()); });
  const opened = await openAtlas(page, first.url);
  const app = opened.app;
  await expect(page.getByRole('button', { name: '需求动态', exact: true })).toHaveAttribute('aria-current', 'page');
  assert.ok(await page.getByRole('button', { name: '新建会话' }).first().isVisible());
  assert.ok((await box(app)).width >= 1000);
  for (const [sel, h] of [['[data-atlas-topbar]', 48], ['[data-atlas-heading]', 76], ['[data-atlas-toolbar]', 43], ['[data-atlas-axis]', 58], ['[data-atlas-footer]', 33], ['[data-atlas-row="R-101"]', 120], ['[data-atlas-index-row="R-101"]', 120]]) {
    assert.equal(Math.round((await box(app.locator(sel))).height), h, sel + ' height');
  }
  assert.equal(Math.round((await box(app.locator('[data-atlas-index-pane]'))).width), 316);
  assert.equal(Math.round((await box(app.locator('[data-atlas-canvas]'))).width), 844);
  await expect(app.locator('[data-atlas-inspector]')).toHaveCount(0);
  await expect(app).toHaveAttribute('data-atlas-inspector-mode', 'closed');
  await expect(app.locator('[data-atlas-zoom-readout]')).toHaveText('60 px/日');
  await expect(app.locator('[data-atlas-range-label]')).toHaveText('12月9日 – 12月23日');
  const initialRange = await app.locator('[data-atlas-range-label]').innerText();
  const entry = app.locator('[data-atlas-index-row="R-101"]');
  await expect(entry.locator('.atlas-index-title')).toHaveText('Release preparation');
  await expect(entry.locator('[data-atlas-requirement-id]')).toHaveText('R-101');
  await expect(entry.locator('[data-atlas-next-label]')).toHaveText('Verification');
  await expect(entry.locator('[data-atlas-next-count]')).toContainText(/剩 \d+ 天|今天|逾期/);
  await expect(app.locator('[data-atlas-summary]')).toContainText('1 项未归档');
  await expect(app.locator('[data-atlas-summary]')).toContainText('1 个下一节点');
  await expect(app.locator('[data-atlas-summary]')).toContainText('2 项获准证据');
  for (const [id, state, text] of [['R-101-P1', 'done', 'Design 12-10'], ['R-101-P2', 'current', 'Implementation 12-18'], ['R-101-P3', 'next', 'Verification 12-20'], ['R-101-P4', 'later', 'Release decision 12-22']]) {
    const node = app.locator('[data-atlas-node="' + id + '"]');
    await expect(node).toHaveAttribute('data-atlas-node-state', state);
    await expect(node).toHaveAttribute('data-actual-known', 'false');
    await expect(node.locator('.atlas-node-label')).toHaveText(text);
    await assertFont(node.locator('.atlas-node-label'), 13, 'initial node ' + id);
    const style = await node.locator('.atlas-node-glyph').evaluate(el => ({ bg: getComputedStyle(el).backgroundColor, border: getComputedStyle(el).borderTopColor }));
    assert.equal(style.bg, 'rgb(255, 255, 255)', 'planned nodes stay hollow/not filled actual: ' + JSON.stringify(style));
  }
  await expect(app.locator('.atlas-node-label')).toHaveCount(4);
  await expect(app.locator('[data-atlas-track="actual"]')).toHaveCount(0);
  await expect(app.locator('[data-atlas-track="plan"]')).toHaveCount(1);
  assert.ok((await app.locator('[data-atlas-track="plan"]').evaluate(el => getComputedStyle(el).strokeDasharray)) !== 'none');
  await expect(app.locator('.atlas-legend')).toContainText('计划轨迹（虚线）');
  await expect(app.locator('[data-atlas-actual-legend]')).toContainText('实际发生时间未知');
  await assertFont(app.locator('[data-atlas-plan-flag]').first(), 11, 'flag');
  await assertFont(app.locator('.atlas-tool-btn').first(), 12, 'toolbar');
  await assertFont(app.locator('[data-atlas-density="comfortable"]'), 12, 'density');
  await assertFont(app.locator('[data-atlas-scope-select]'), 12, 'select');
  await page.screenshot({ path: join(shots, 'atlas-initial-1440.png') });

  // F-06 host theme service switches DSH shell/sidebar + Atlas together.
  await app.locator('[data-atlas-theme-toggle]').click();
  await expect(app).toHaveAttribute('data-atlas-theme', 'dark');
  await expect.poll(() => page.evaluate(() => ({ scheme: getComputedStyle(document.documentElement).colorScheme, body: getComputedStyle(document.body).backgroundColor })))
    .toEqual({ scheme: 'dark', body: 'rgb(21, 21, 23)' });
  const darkHost = await page.evaluate(() => {
    let n = document.querySelector('nav[aria-label="全局面板"]'); let side = '';
    while (n) { const c = getComputedStyle(n).backgroundColor; if (c && c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent') { side = c; break; } n = n.parentElement; }
    return { side, atlas: getComputedStyle(document.querySelector('[data-atlas-app]')).backgroundColor, topbar: getComputedStyle(document.querySelector('[data-atlas-topbar]')).backgroundColor };
  });
  assert.ok(lum(darkHost.side) < 80 && lum(darkHost.atlas) < 80 && lum(darkHost.topbar) < 90, 'dark host + dark Atlas surfaces: ' + JSON.stringify(darkHost));
  await page.screenshot({ path: join(shots, 'atlas-dark-1440.png') });
  await app.locator('[data-atlas-theme-toggle]').click();
  await expect(app).toHaveAttribute('data-atlas-theme', 'light');
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe('light');
  assert.ok(lum(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)) > 220);

  // F-01 initial Inspector preserves px/index/canvas; F-07 object switch focus; Esc restores row & scroll.
  const detail = await openRequirementInspector(app);
  await expect(app.locator('[data-atlas-close-inspector]')).toBeFocused();
  assert.equal(Math.round((await box(app.locator('[data-atlas-index-pane]'))).width), 316);
  assert.equal(Math.round((await box(app.locator('[data-atlas-canvas]'))).width), 844);
  await expect(app.locator('[data-atlas-zoom-readout]')).toHaveText('60 px/日');
  await expect(detail.locator('[data-atlas-original]')).toContainText('2026-12-18');
  await expect(detail.locator('[data-atlas-current]')).toContainText('2026-12-18');
  await expect(detail.locator('[data-atlas-inspector-next]')).toContainText(/剩 \d+ 天/);
  await expect(detail).toContainText('计划日期（date-only）2026-12-20');
  await expect(detail.locator('[data-atlas-evidence="R-101-V1"]')).toContainText('Implementation checkpoint accepted');
  await expect(detail.locator('[data-atlas-evidence="R-101-V2"]')).toContainText('Verification readiness evidence');
  await assertOverlayWindow(app, 'initial Inspector overlay 1440', { flags: 1, minNodes: 3 });
  await detail.locator('[data-atlas-evidence="R-101-V1"]').click();
  await expect(app.locator('[data-atlas-inspector="evidence"]')).toBeVisible();
  await expect(app.locator('[data-atlas-inspector="evidence"] [data-atlas-inspector-title]')).toBeFocused();
  await app.locator('[data-atlas-inspector="evidence"] [data-atlas-inspector-parent]').click();
  await expect(app.locator('[data-atlas-inspector="requirement"] [data-atlas-inspector-title]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(app.locator('[data-atlas-inspector]')).toHaveCount(0);
  await expect(app.locator('[data-atlas-requirement="R-101"]')).toBeFocused();
  await expect(app.locator('[data-atlas-zoom-readout]')).toHaveText('60 px/日');
  await expect(app.locator('[data-atlas-range-label]')).toHaveText(initialRange);
  assert.equal(Math.round((await box(app.locator('[data-atlas-canvas]'))).width), 844);

  // F-08 node evidence association honesty.
  await app.locator('[data-atlas-node="R-101-P1"]').click();
  const p1 = app.locator('[data-atlas-inspector="node"]');
  await expect(p1.locator('[data-atlas-inspector-title]')).toHaveText('Design');
  await expect(p1).toContainText('0 项');
  await expect(p1.locator('[data-atlas-no-related-evidence]')).toBeVisible();
  await expect(p1.locator('[data-atlas-evidence]')).toHaveCount(0);
  await expect(p1).not.toContainText('Implementation checkpoint accepted');
  await p1.locator('[data-atlas-close-inspector]').click();
  await page.locator('[data-atlas-node="R-101-P2"]').click();
  const p2 = app.locator('[data-atlas-inspector="node"]');
  await expect(p2.locator('[data-atlas-inspector-title]')).toHaveText('Implementation');
  await expect(p2).toContainText('1 项');
  await expect(p2.locator('[data-atlas-evidence]')).toHaveCount(1);
  await expect(p2.locator('[data-atlas-evidence="R-101-V1"]')).toBeVisible();
  await expect(p2.locator('[data-atlas-evidence="R-101-V2"]')).toHaveCount(0);
  await expect(p2).toContainText('实际发生时间');
  await expect(p2).toContainText('未知');
  await expect(p2).not.toContainText('主轨迹实线表示已确认进度');
  await page.keyboard.press('Escape');
  await expect(app.locator('[data-atlas-node="R-101-P2"]')).toBeFocused();

  // F-07 search modal focus trap + Esc returns to trigger + Enter opens object.
  await page.keyboard.press('Control+k');
  const command = app.locator('[data-atlas-command]');
  const input = app.locator('[data-atlas-search-input]');
  await expect(input).toBeFocused();
  await expect(command).toHaveAttribute('aria-modal', 'true');
  await input.fill('R-101');
  await expect(app.locator('[data-atlas-search-result="R-101"]')).toHaveCount(1);
  const insideCommand = () => page.evaluate(() => !!document.activeElement?.closest?.('[data-atlas-command]'));
  for (let i = 0; i < 5; i += 1) { await page.keyboard.press('Tab'); assert.equal(await insideCommand(), true, 'Tab leaked outside search dialog at step ' + i); }
  for (let i = 0; i < 4; i += 1) { await page.keyboard.press('Shift+Tab'); assert.equal(await insideCommand(), true, 'Shift+Tab leaked outside search dialog at step ' + i); }
  await input.focus();
  await page.keyboard.press('Escape');
  await expect(command).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('data-atlas-search-trigger') !== null)).toBe(true);
  await page.screenshot({ path: join(shots, 'atlas-search-1440.png') });
  await page.keyboard.press('Control+k'); await input.fill('R-101'); await input.press('Enter');
  await expect(command).toHaveCount(0);
  await expect(app.locator('[data-atlas-close-inspector]')).toBeFocused();
  await app.locator('[data-atlas-close-inspector]').click();
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('data-atlas-search-trigger') !== null)).toBe(true);

  // F-07 axis slider + resizer separator keyboard/ARIA; F-01 dragged index width persists through Inspector.
  const axis = app.locator('[data-atlas-axis]');
  await expect(axis).toHaveAttribute('role', 'slider');
  await expect(axis).toHaveAttribute('tabindex', '0');
  const axisMin = Number(await axis.getAttribute('aria-valuemin'));
  const axisMax = Number(await axis.getAttribute('aria-valuemax'));
  const axisNow = Number(await axis.getAttribute('aria-valuenow'));
  assert.ok(axisMax >= axisMin && axisNow >= axisMin && axisNow <= axisMax);
  await axis.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => Number(await axis.getAttribute('aria-valuenow'))).toBeGreaterThan(axisNow);
  await page.keyboard.press('ArrowLeft');
  await expect(axis).toHaveAttribute('aria-valuenow', String(axisNow));
  await page.keyboard.press('End'); await expect(axis).toHaveAttribute('aria-valuenow', String(axisMax));
  await page.keyboard.press('Home'); await expect(axis).toHaveAttribute('aria-valuenow', String(axisMin));
  await expect(axis).toHaveAttribute('aria-valuetext', /像素每天/);
  await leaveAtlas(page, '自动化任务');
  await reopenAtlas(page, first.url);
  const resizer = app.locator('[data-atlas-index-resizer]');
  await expect(resizer).toHaveAttribute('role', 'separator');
  await expect(resizer).toHaveAttribute('tabindex', '0');
  await expect(resizer).toHaveAttribute('aria-valuenow', '316');
  await resizer.focus();
  await page.keyboard.press('Home'); await expect(resizer).toHaveAttribute('aria-valuenow', '240');
  await page.keyboard.press('ArrowRight'); await expect(resizer).toHaveAttribute('aria-valuenow', '248');
  await page.keyboard.press('Shift+ArrowRight'); await expect(resizer).toHaveAttribute('aria-valuenow', '280');
  await page.keyboard.press('End'); await expect(resizer).toHaveAttribute('aria-valuenow', '420');
  await page.keyboard.press('ArrowLeft'); await expect(resizer).toHaveAttribute('aria-valuenow', '412');
  const rbox = await box(resizer);
  await page.mouse.move(rbox.x + rbox.width / 2, rbox.y + 80); await page.mouse.down();
  await page.mouse.move(rbox.x + rbox.width / 2 - 16, rbox.y + 80, { steps: 4 }); await page.mouse.up();
  await expect(resizer).toHaveAttribute('aria-valuenow', '396');
  assert.equal(Math.round((await box(app.locator('[data-atlas-index-pane]'))).width), 396);
  assert.equal(Math.round((await box(app.locator('[data-atlas-canvas]'))).width), 764);
  await app.locator('[data-atlas-requirement="R-101"]').click();
  await expect(app).toHaveAttribute('data-atlas-inspector-mode', 'overlay');
  assert.equal(Math.round((await box(app.locator('[data-atlas-index-pane]'))).width), 396, 'dragged index width preserved');
  assert.equal(Math.round((await box(app.locator('[data-atlas-canvas]'))).width), 764, 'canvas width unchanged by overlay');
  await expect(app.locator('[data-atlas-zoom-readout]')).toHaveText('60 px/日');
  await page.keyboard.press('Escape');
  await expect(app.locator('[data-atlas-inspector]')).toHaveCount(0);
  assert.equal(Math.round((await box(app.locator('[data-atlas-index-pane]'))).width), 396);
  await expect(app.locator('[data-atlas-zoom-readout]')).toHaveText('60 px/日');

  // F-11 recovered-grant state + F-09 completed-history scope semantics.
  await leaveAtlas(page, '自动化任务');
  await reopenAtlas(page, first.url);
  assert.equal(Math.round((await box(app.locator('[data-atlas-index-pane]'))).width), 316);
  const pop = await openDemo(app);
  await pop.locator('[data-atlas-synthetic-revoke]').click();
  await expect(app.locator('[data-atlas-revoked]')).toBeVisible({ timeout: 10000 });
  await expect(app).not.toContainText('Release preparation');
  await expect(app).not.toContainText('Verification readiness evidence');
  await expect(pop.locator('[data-atlas-synthetic-grant]')).toBeVisible();
  await pop.locator('[data-atlas-synthetic-grant]').click();
  await expect(pop.locator('[data-atlas-demo-notice]')).toContainText('已恢复授权');
  const granted = app.locator('[data-atlas-granted]');
  await expect(granted).toBeVisible();
  await expect(granted.locator('h2')).toHaveText('已恢复授权，等待重新读取');
  await expect(app.locator('[data-atlas-summary-empty]')).toContainText('已恢复授权，等待重新读取');
  await expect(app.locator('[data-atlas-live-state]')).toContainText('已恢复 · 待重读');
  await expect(app.locator('[data-atlas-unavailable]')).toHaveCount(0);
  await expect(app).not.toContainText('暂不可用或无法确认当前授权');
  await expect(granted.locator('[data-atlas-state-retry]')).toBeVisible();
  await expect(granted.locator('[data-atlas-state-retry]')).toHaveAttribute('data-variant', 'primary');
  await page.screenshot({ path: join(shots, 'atlas-granted-awaiting-reconnect-1440.png') });
  await granted.locator('[data-atlas-state-retry]').click();
  await expect(app.locator('[data-atlas-index-row="R-101"]')).toBeVisible({ timeout: 10000 });
  if (await app.locator('[data-atlas-demo-popover]').count() > 0) await app.locator('[data-atlas-demo-trigger]').click();
  await expect(app.locator('[data-atlas-demo-popover]')).toHaveCount(0);
  await app.locator('[data-atlas-scope-select]').selectOption('completed');
  await expect(app.locator('.atlas-empty-canvas')).toContainText('没有可见的已完成需求', { timeout: 10000 });
  await expect(app.locator('[data-atlas-index-row]')).toHaveCount(0);
  await expect(app.locator('[data-atlas-summary]')).toContainText('0 项已完成（历史）');
  await expect(app.locator('[data-atlas-summary]')).not.toContainText('项未归档');
  await expect(app.locator('[data-atlas-summary]')).toHaveAttribute('aria-label', '已完成历史范围摘要');
  await expect(app.locator('[data-atlas-index-list]')).toHaveAttribute('aria-label', '已完成需求（历史）');
  await app.locator('[data-atlas-scope-select]').selectOption('active');
  await expect(app.locator('[data-atlas-index-row="R-101"]')).toBeVisible({ timeout: 10000 });

  // Built-in provider manual-only: no auto poll; update #1 12-20, #2 12-22.
  await expectTrace(first, 'WORKNERVE_DSH_SOURCE_POLL_CONFIG mode=builtin-manual pollMs=0');
  assert.equal(first.output.includes('WORKNERVE_DSH_SOURCE_READUNIT'), false);
  await delay(2200);
  await expect(app.locator('[data-atlas-plan-flag="planned-only"]')).toContainText('12-18');
  assert.equal(first.output.includes('WORKNERVE_DSH_SOURCE_READUNIT'), false, 'built-in provider must not auto-sync');
  const initialDb = inspectDb(explicitState);
  assert.deepEqual(initialDb.fact, [['R-101', '2026-12-18']]);
  assert.equal(initialDb.events, 0);
  assert.deepEqual(initialDb.watermark, []);
  console.log('Built-in provider manual-only, initial planned-only/hollow semantics, focus trap/restore, ARIA sliders, recovered-grant and scope-aware history passed.');

  const detail1 = await openRequirementInspector(app);
  await rescheduleViaUi(app, page, '2026-12-20');
  await expect(detail1.locator('[data-atlas-current]')).toContainText('2026-12-20', { timeout: 10000 });
  await expect(detail1.locator('[data-atlas-original]')).toContainText('2026-12-18');
  await expect(detail1.locator('[data-atlas-inspector-change]')).toHaveCount(1);
  await expect(detail1.locator('[data-atlas-inspector-focus]')).toContainText('发生时间（Asia/Singapore）2026-12-15 10:30:00');
  await expect(detail1.locator('[data-atlas-inspector-focus]')).toContainText('2026-12-18 → 2026-12-20');
  const source1 = detail1.locator('[data-atlas-focus-basis][data-atlas-source-basis="SYN-R101-2026-12-20"]');
  await expect(source1).toContainText('合成需求源改期到 2026-12-20');
  await expect(source1).toContainText('版本 7');
  await expect(source1).toContainText('2026-12-15 10:30:05');
  await expect(app.locator('[data-atlas-index-change="R-101"]')).toContainText('1 次计划变更');
  await expect(app.locator('[data-atlas-zoom-readout]')).toHaveText('60 px/日');
  assert.equal(Math.round((await box(app.locator('[data-atlas-index-pane]'))).width), 316);
  await app.locator('[data-atlas-demo-trigger]').click();
  await expect(app.locator('[data-atlas-demo-popover]')).toHaveCount(0);
  await delay(380);
  await expect(app.locator('[data-atlas-plan-flag="original"]')).toContainText('原计划 12-18');
  await expect(app.locator('[data-atlas-plan-flag="current"]')).toContainText('当前计划 12-20');
  await assertOverlayWindow(app, '1 change Inspector overlay 1440', { flags: 2, minNodes: 3 });
  await page.screenshot({ path: join(shots, 'atlas-inspector-1-change-1440.png') });
  await expectTrace(first, 'WORKNERVE_DSH_SOURCE_READUNIT builtin-synthetic-requirements 2026-12-20 2026-12-15T02:30:00Z SYN-R101-2026-12-20 ok');

  const pop2 = await openDemo(app);
  await pop2.locator('[data-atlas-synthetic-reschedule="2026-12-22"]').click();
  await expect(detail1.locator('[data-atlas-current]')).toContainText('2026-12-22', { timeout: 10000 });
  await expect(detail1.locator('[data-atlas-inspector-change]')).toHaveCount(2);
  await expect(detail1.locator('[data-atlas-inspector-focus]')).toContainText('发生时间（Asia/Singapore）2026-12-15 14:45:00');
  await expect(detail1.locator('[data-atlas-inspector-focus]')).toContainText('2026-12-20 → 2026-12-22');
  const source2 = detail1.locator('[data-atlas-focus-basis][data-atlas-source-basis="SYN-R101-2026-12-22"]');
  await expect(source2).toContainText('版本 8');
  await expect(source2).toContainText('2026-12-15 14:45:05');
  await expect(app.locator('[data-atlas-zoom-readout]')).toHaveText('60 px/日');
  await app.locator('[data-atlas-demo-trigger]').click();
  await expect(app.locator('[data-atlas-demo-popover]')).toHaveCount(0);
  await delay(380);
  await expect(app.locator('[data-atlas-plan-flag="intermediate"]')).toContainText('中间计划 12-20');
  await expect(app.locator('[data-atlas-plan-flag="current"]')).toContainText('当前计划 12-22');
  await assertOverlayWindow(app, '2 changes Inspector overlay 1440', { flags: 3, minNodes: 3 });
  await page.screenshot({ path: join(shots, 'atlas-inspector-rescheduled-1440.png') });
  await expectTrace(first, 'WORKNERVE_DSH_SOURCE_READUNIT builtin-synthetic-requirements 2026-12-22 2026-12-15T06:45:00Z SYN-R101-2026-12-22 ok');

  await app.locator('[data-atlas-close-inspector]').click();
  await expect(app.locator('[data-atlas-inspector]')).toHaveCount(0);
  await expect(app.locator('[data-atlas-requirement="R-101"]')).toBeFocused();
  await expect(app.locator('[data-atlas-zoom-readout]')).toHaveText('60 px/日');
  await delay(320);
  await assertClosedOverview(app, 'closed 2 changes 1440', { changes: 2 });
  await page.screenshot({ path: join(shots, 'atlas-rescheduled-closed-1440.png') });
  await app.locator('[data-atlas-change-event="2"]').click();
  const changeInspector = await selectChange(app, 2);
  await expect(changeInspector.locator('[data-atlas-inspector-title]')).toContainText('计划改期 2');
  await expect(changeInspector).toContainText('+2 天');
  await expect(changeInspector).toContainText('2026-12-15 14:45:00');
  const changeBasis = changeInspector.locator('[data-atlas-change-basis][data-atlas-source-basis="SYN-R101-2026-12-22"]');
  await expect(changeBasis).toContainText('版本 8');
  await expect(changeBasis).toContainText('2026-12-15 14:45:05');
  await page.screenshot({ path: join(shots, 'atlas-change-inspector-1440.png') });
  await changeInspector.locator('[data-atlas-evidence="R-101-V1"]').click();
  const evidenceInspector = await selectEvidence(app, 'R-101-V1');
  await expect(evidenceInspector.locator('[data-atlas-inspector-title]')).toHaveText('Implementation checkpoint accepted');
  await expect(evidenceInspector.locator('[data-atlas-inspector-title]')).toBeFocused();
  await expect(evidenceInspector).toContainText('2026-12-18 09:00:00');
  await evidenceInspector.locator('[data-atlas-inspector-parent]').click();
  await expect(app.locator('[data-atlas-inspector="requirement"]')).toBeVisible();
  await expect(app.locator('[data-atlas-inspector="requirement"] [data-atlas-inspector-title]')).toBeFocused();
  await app.locator('[data-atlas-close-inspector]').click();
  await expect(app.locator('[data-atlas-inspector]')).toHaveCount(0);
  await leaveAtlas(page, '自动化任务');
  await reopenAtlas(page, first.url);
  await openRequirementInspector(app);
  await expect(app.locator('[data-atlas-current]')).toContainText('2026-12-22');
  await expect(app.locator('[data-atlas-original]')).toContainText('2026-12-18');
  await expect(app.locator('[data-atlas-inspector-change]')).toHaveCount(2);
  const dbAfterTwo = inspectDb(explicitState);
  assert.deepEqual(dbAfterTwo.fact, [['R-101', '2026-12-22']]);
  assert.equal(dbAfterTwo.events, 2);
  assert.deepEqual(dbAfterTwo.watermark, [['R-101', 8, 2]]);
  assert.deepEqual(dbAfterTwo.basis, ['SYN-R101-2026-12-20', 'SYN-R101-2026-12-22']);
  assert.deepEqual(pageErrors, [], 'no console/page errors during the live first-trial session');
  await stopTrial(first, 0);
  assert.ok(existsSync(explicitState));
  assert.equal(await hostStopped(first.url), true);
  console.log('Atlas F-01 camera/index, F-03 one-change flag fit, F-04 planned/hollow, F-06 host theme, F-07 focus/ARIA, F-08/09/11 + built-in 12-20 -> 12-22 passed.');

  // Part 2: restart same --state, updates 12-24/12-26, four-change responsive/overlay/flag/typography checks.
  const second = startTrial(['--r101', '--state', explicitState]);
  await second.ready;
  const page2 = await legacyPage({ viewport: { width: 1440, height: 900 } });
  const secondOpened = await openAtlas(page2, second.url);
  const app2 = secondOpened.app;
  await expect(app2.locator('[data-atlas-zoom-readout]')).toHaveText('60 px/日');
  const saved2 = await openRequirementInspector(app2);
  await expect(app2.locator('[data-atlas-original]')).toContainText('2026-12-18');
  await expect(app2.locator('[data-atlas-current]')).toContainText('2026-12-22');
  await expect(app2.locator('[data-atlas-inspector-change]')).toHaveCount(2);
  await rescheduleViaUi(app2, page2, '2026-12-24');
  await expect(app2.locator('[data-atlas-current]')).toContainText('2026-12-24', { timeout: 10000 });
  await expect(app2.locator('[data-atlas-inspector-focus]')).toContainText('发生时间（Asia/Singapore）2026-12-16 10:30:00');
  await expect(app2.locator('[data-atlas-focus-basis][data-atlas-source-basis="SYN-R101-2026-12-24"]')).toContainText('版本 9');
  await expectTrace(second, 'WORKNERVE_DSH_SOURCE_READUNIT builtin-synthetic-requirements 2026-12-24 2026-12-16T02:30:00Z SYN-R101-2026-12-24 ok');
  const pop3 = await openDemo(app2);
  await pop3.locator('[data-atlas-synthetic-reschedule="2026-12-26"]').click();
  await expect(app2.locator('[data-atlas-current]')).toContainText('2026-12-26', { timeout: 10000 });
  await expect(app2.locator('[data-atlas-inspector-change]')).toHaveCount(4);
  await expect(app2.locator('[data-atlas-inspector-focus]')).toContainText('发生时间（Asia/Singapore）2026-12-16 14:45:00');
  await expect(app2.locator('[data-atlas-focus-basis][data-atlas-source-basis="SYN-R101-2026-12-26"]')).toContainText('版本 10');
  await expectTrace(second, 'WORKNERVE_DSH_SOURCE_READUNIT builtin-synthetic-requirements 2026-12-26 2026-12-16T06:45:00Z SYN-R101-2026-12-26 ok');
  await app2.locator('[data-atlas-demo-trigger]').click();
  await expect(app2.locator('[data-atlas-demo-popover]')).toHaveCount(0);
  await delay(420);
  const flagsNow = await app2.locator('[data-atlas-plan-flag]').count();
  assert.equal(flagsNow, 5, 'all original/intermediate/current plan flags must be rendered in four-change overview');
  await assertOverlayWindow(app2, 'four changes Inspector overlay after live updates 1440', { flags: 5, minNodes: 3 });
  await page2.screenshot({ path: join(shots, 'atlas-inspector-4-changes-1440.png') });
  const dbAfterFour = inspectDb(explicitState);
  assert.deepEqual(dbAfterFour.fact, [['R-101', '2026-12-26']]);
  assert.equal(dbAfterFour.events, 4);
  assert.deepEqual(dbAfterFour.watermark, [['R-101', 10, 4]]);
  assert.deepEqual(dbAfterFour.basis, ['SYN-R101-2026-12-20', 'SYN-R101-2026-12-22', 'SYN-R101-2026-12-24', 'SYN-R101-2026-12-26']);
  await app2.locator('[data-atlas-close-inspector]').click();
  await expect(app2.locator('[data-atlas-inspector]')).toHaveCount(0);
  await delay(380);
  await assertClosedOverview(app2, 'closed four changes after live close 1440', { changes: 4 });
  await page2.screenshot({ path: join(shots, 'atlas-rescheduled-4-changes-closed-1440.png') });
  await page2.close();

  // Fresh four-change pages by viewport: default 1440 closed/fit, Inspector open must preserve 40px/index316/canvas844,
  // then shrink to 1100x800 + Esc (F-01 regression) must show all boundaries at readable fit.
  const page3 = await legacyPage({ viewport: { width: 1440, height: 900 } });
  const opened3 = await openAtlas(page3, second.url);
  const app3 = opened3.app;
  await expect(app3.locator('[data-atlas-zoom-readout]')).toHaveText('40 px/日');
  await assertClosedOverview(app3, 'fresh closed four changes 1440 fit', { changes: 4 });
  await app3.locator('[data-atlas-fit]').click();
  await delay(250);
  await assertClosedOverview(app3, 'explicit fit four changes 1440', { changes: 4 });
  await openRequirementInspector(app3);
  await delay(420);
  await expect(app3.locator('[data-atlas-zoom-readout]')).toHaveText('40 px/日');
  assert.equal(Math.round((await box(app3.locator('[data-atlas-index-pane]'))).width), 316);
  assert.equal(Math.round((await box(app3.locator('[data-atlas-canvas]'))).width), 844);
  await assertOverlayWindow(app3, 'fresh four changes Inspector overlay 1440', { flags: 5, minNodes: 3 });
  await page3.screenshot({ path: join(shots, 'atlas-inspector-4-changes-1440.png') });
  await page3.setViewportSize({ width: 1100, height: 800 });
  await delay(650);
  await expect(app3.locator('[data-atlas-inspector]')).toBeVisible();
  await page3.keyboard.press('Escape');
  await expect(app3.locator('[data-atlas-inspector]')).toHaveCount(0);
  await delay(450);
  assert.equal(await app3.getAttribute('data-atlas-inspector-mode'), 'closed');
  const shrinkZoom = parseFloat(await app3.locator('[data-atlas-zoom-readout]').innerText());
  assert.ok(shrinkZoom >= 24 && shrinkZoom <= 27, 'after shrink Esc camera must be revalidated to an all-boundary fit at current plot width, got ' + shrinkZoom);
  await expect(app3.locator('[data-atlas-range-label]')).toContainText('12月8日');
  await expect(app3.locator('[data-atlas-range-label]')).toContainText('12月28日');
  assert.equal(Math.round((await box(app3)).width), 820);
  assert.equal(Math.round((await box(app3.locator('[data-atlas-canvas]'))).width), 560);
  assert.equal(Math.round((await box(app3.locator('[data-atlas-index-pane]'))).width), 260);
  await assertClosedOverview(app3, 'after F-01 wide->narrow Esc 1100 four changes', { changes: 4 });
  const shrinkLabels = await app3.locator('.atlas-node-label').evaluateAll(els => els.map(el => ({ text: el.innerText, font: parseFloat(getComputedStyle(el).fontSize), display: getComputedStyle(el).display })));
  assert.equal(shrinkLabels.length, 4, 'after shrink all four labels rendered: ' + JSON.stringify(shrinkLabels));
  assert.ok(shrinkLabels.every(item => item.font >= 11 && item.display !== 'none'), 'after shrink labels stay readable >=11px, never 10px/hidden: ' + JSON.stringify(shrinkLabels));
  await page3.screenshot({ path: join(shots, 'atlas-1100-four-changes-after-shrink.png') });
  await page3.close();

  // Fresh 1920 / 1366 / 1280 / 1100 pages on persisted four-change state.
  const page1920 = await legacyPage({ viewport: { width: 1920, height: 1080 } });
  const ui1920 = await openAtlas(page1920, second.url);
  await expect(ui1920.app.locator('[data-atlas-zoom-readout]')).toHaveText('63 px/日');
  await assertClosedOverview(ui1920.app, 'fresh closed four changes 1920', { changes: 4 });
  for (const label of await ui1920.app.locator('.atlas-node-label').all()) { await assertFont(label, 13, '1920 node'); await expect(label).toContainText(/12-\d\d/); }
  await page1920.screenshot({ path: join(shots, 'atlas-4changes-closed-1920.png') });
  await openRequirementInspector(ui1920.app);
  await delay(420);
  assert.equal(Math.round((await box(ui1920.app.locator('[data-atlas-canvas]'))).width), 1324);
  assert.equal(Math.round((await box(ui1920.app.locator('[data-atlas-index-pane]'))).width), 316);
  await expect(ui1920.app.locator('[data-atlas-zoom-readout]')).toHaveText('63 px/日');
  await assertOverlayWindow(ui1920.app, 'fresh four changes Inspector overlay 1920', { flags: 5, minNodes: 3 });
  await page1920.screenshot({ path: join(shots, 'atlas-inspector-4-changes-1920.png') });
  // Inline path only when remaining canvas+current precision can cover all real boundaries: zoom out twice at 1920 then open.
  await ui1920.app.locator('[data-atlas-close-inspector]').click();
  await delay(250);
  await ui1920.app.locator('[data-atlas-zoom-out]').click();
  await ui1920.app.locator('[data-atlas-zoom-out]').click();
  await delay(350);
  const inlineZoom = await ui1920.app.locator('[data-atlas-zoom-readout]').innerText();
  const inlinePx = parseFloat(inlineZoom);
  assert.ok(inlinePx <= 55, 'expected zoomed-out 1920 overview before inline probe, got ' + inlineZoom);
  await openRequirementInspector(ui1920.app);
  await delay(420);
  await expect(ui1920.app).toHaveAttribute('data-atlas-inspector-mode', 'inline');
  await expect(ui1920.app.locator('[data-atlas-zoom-readout]')).toHaveText(inlineZoom);
  assert.equal(Math.round((await box(ui1920.app.locator('[data-atlas-index-pane]'))).width), 316);
  assert.equal(Math.round((await box(ui1920.app.locator('[data-atlas-canvas]'))).width), 914);
  await assertAtlasGeometry(ui1920.app, 'inline Inspector probe 1920');
  await page1920.close();

  const page1366 = await legacyPage({ viewport: { width: 1366, height: 768 } });
  const ui1366 = await openAtlas(page1366, second.url);
  const zoom1366 = parseFloat(await ui1366.app.locator('[data-atlas-zoom-readout]').innerText());
  assert.ok(zoom1366 >= 36 && zoom1366 <= 45, '1366 zoom should fit measured plot, got ' + zoom1366);
  await assertClosedOverview(ui1366.app, 'fresh closed four changes 1366', { changes: 4 });
  await page1366.screenshot({ path: join(shots, 'atlas-4changes-closed-1366.png') });
  await openRequirementInspector(ui1366.app);
  await delay(420);
  assert.equal(Math.round((await box(ui1366.app.locator('[data-atlas-canvas]'))).width), 770);
  assert.equal(Math.round((await box(ui1366.app.locator('[data-atlas-index-pane]'))).width), 316);
  assert.equal(parseFloat(await ui1366.app.locator('[data-atlas-zoom-readout]').innerText()), zoom1366);
  await assertOverlayWindow(ui1366.app, 'fresh four changes Inspector overlay 1366', { flags: 5, minNodes: 3 });
  await page1366.screenshot({ path: join(shots, 'atlas-1366-inspector-4changes.png') });
  await page1366.close();

  const page1280 = await legacyPage({ viewport: { width: 1280, height: 800 } });
  const ui1280 = await openAtlas(page1280, second.url);
  const zoom1280 = parseFloat(await ui1280.app.locator('[data-atlas-zoom-readout]').innerText());
  assert.ok(zoom1280 >= 24 && zoom1280 <= 40, '1280 zoom should fit measured plot, got ' + zoom1280);
  await assertClosedOverview(ui1280.app, 'fresh closed four changes 1280', { changes: 4 });
  await page1280.screenshot({ path: join(shots, 'atlas-4changes-closed-1280.png') });
  await openRequirementInspector(ui1280.app);
  await delay(420);
  assert.equal(Math.round((await box(ui1280.app.locator('[data-atlas-canvas]'))).width), 684);
  assert.equal(Math.round((await box(ui1280.app.locator('[data-atlas-index-pane]'))).width), 316);
  assert.equal(parseFloat(await ui1280.app.locator('[data-atlas-zoom-readout]').innerText()), zoom1280);
  await assertOverlayWindow(ui1280.app, 'fresh four changes Inspector overlay 1280', { flags: 5, minNodes: 2 });
  await page1280.screenshot({ path: join(shots, 'atlas-1280-inspector-4changes.png') });
  await page1280.close();

  const page1100 = await legacyPage({ viewport: { width: 1100, height: 800 } });
  const ui1100 = await openAtlas(page1100, second.url);
  const zoom1100 = parseFloat(await ui1100.app.locator('[data-atlas-zoom-readout]').innerText());
  assert.ok(zoom1100 >= 24 && zoom1100 <= 30, '1100 zoom should fit measured 560px plot, got ' + zoom1100);
  assert.equal(Math.round((await box(ui1100.app.locator('[data-atlas-canvas]'))).width), 560);
  assert.equal(Math.round((await box(ui1100.app.locator('[data-atlas-index-pane]'))).width), 260);
  await assertClosedOverview(ui1100.app, 'fresh closed four changes 1100', { changes: 4 });
  const labels1100 = await ui1100.app.locator('.atlas-node-label').evaluateAll(els => els.map(el => ({ text: el.innerText, font: getComputedStyle(el).fontSize, display: getComputedStyle(el).display })));
  assert.equal(labels1100.length, 4, '1100 all four labels rendered: ' + JSON.stringify(labels1100));
  assert.ok(labels1100.every(item => parseFloat(item.font) >= 13 && item.display !== 'none'), '1100 labels readable 13px: ' + JSON.stringify(labels1100));
  await page1100.screenshot({ path: join(shots, 'atlas-4changes-closed-1100.png') });
  await openRequirementInspector(ui1100.app);
  await delay(420);
  await expect(ui1100.app).toHaveAttribute('data-atlas-inspector-mode', 'overlay');
  assert.equal(Math.round((await box(ui1100.app.locator('[data-atlas-canvas]'))).width), 560);
  assert.equal(Math.round((await box(ui1100.app.locator('[data-atlas-index-pane]'))).width), 260);
  assert.equal(parseFloat(await ui1100.app.locator('[data-atlas-zoom-readout]').innerText()), zoom1100);
  await assertAtlasGeometry(ui1100.app, 'narrow overlay Inspector 1100');
  await expect(ui1100.app.locator('[data-atlas-inspector-node]')).toHaveCount(4);
  await expect(ui1100.app.locator('.atlas-node-label')).toHaveCount(4);
  await page1100.screenshot({ path: join(shots, 'atlas-narrow-inspector-1100.png') });
  await page1100.close();

  // F-03 / F-10: flags at 40 / 49 / 60 px/day, including the 12-24 intermediate vs current 12-26 pair.
  const zoomPage = await legacyPage({ viewport: { width: 1440, height: 900 } });
  const zoomUi = await openAtlas(zoomPage, second.url);
  const zoomApp = zoomUi.app;
  await expect(zoomApp.locator('[data-atlas-zoom-readout]')).toHaveText('40 px/日');
  await assertAtlasGeometry(zoomApp, 'flags four changes 40px');
  await zoomApp.locator('[data-atlas-zoom-in]').click();
  await expect(zoomApp.locator('[data-atlas-zoom-readout]')).toHaveText('49 px/日');
  await delay(300);
  await assertAtlasGeometry(zoomApp, 'flags four changes 49px');
  const pair49 = await zoomApp.evaluate(el => {
    const canvas = el.querySelector('[data-atlas-canvas]').getBoundingClientRect();
    return [...el.querySelectorAll('[data-atlas-plan-flag]')].map(node => { const r = node.getBoundingClientRect(); return { date: node.getAttribute('data-atlas-plan-date'), left: r.left - canvas.left, right: r.right - canvas.left, text: node.innerText }; });
  });
  const flag24 = pair49.find(item => item.date === '2026-12-24');
  const flag26 = pair49.find(item => item.date === '2026-12-26');
  assert.ok(flag24 && flag26, '49px/day must render both 12-24 and current 12-26 flags: ' + JSON.stringify(pair49));
  assert.ok(flag24.right <= flag26.left + .01, '12-24 and current 12-26 flags overlap at 49px/day: ' + JSON.stringify(pair49));
  await zoomPage.screenshot({ path: join(shots, 'atlas-flags-4changes-49px-1440.png') });
  await zoomApp.locator('[data-atlas-zoom-in]').click();
  await expect(zoomApp.locator('[data-atlas-zoom-readout]')).toHaveText('60 px/日');
  await delay(300);
  await assertAtlasGeometry(zoomApp, 'flags four changes 60px');
  await zoomPage.close();
  await stopTrial(second, 0);
  assert.equal(await hostStopped(second.url), true);
  console.log('Atlas four-change F-01 wide->narrow Esc, F-02 1366/1280/1100 overlay with measured widths, inline only when enough canvas, F-03 40/49/60 flag packing, F-05/F-10 readable labels/fonts passed.');

  // Part 3: default auto-temp trial, initial 1920 screenshot, static/reduced emphasis, cleanup.
  const ephemeral = startTrial(['--r101']);
  await ephemeral.ready;
  const ephemeralState = ephemeral.reportedState;
  assert.ok(existsSync(ephemeralState));
  const page4 = await legacyPage({ viewport: { width: 1920, height: 1080 } });
  const ui4 = await openAtlas(page4, ephemeral.url);
  const app4 = ui4.app;
  await expect(app4.locator('[data-atlas-zoom-readout]')).toHaveText('78 px/日');
  await assertClosedOverview(app4, 'ephemeral initial 1920', { changes: 0 });
  await page4.screenshot({ path: join(shots, 'atlas-initial-1920.png') });
  const currentGlyph = app4.locator('[data-atlas-node="R-101-P2"] .atlas-node-glyph');
  const staticLook = await currentGlyph.evaluate(el => ({ animation: getComputedStyle(el, '::after').animationName, bg: getComputedStyle(el).backgroundColor }));
  assert.equal(staticLook.animation, 'none', 'current phase emphasis is static, not infinite breathing: ' + JSON.stringify(staticLook));
  assert.equal(staticLook.bg, 'rgb(255, 255, 255)', 'current phase remains hollow (planned only), not filled actual');
  await page4.emulateMedia({ reducedMotion: 'reduce' });
  assert.equal(await currentGlyph.evaluate(el => getComputedStyle(el, '::after').animationName), 'none');
  await delay(180);
  await page4.close();
  await stopTrial(ephemeral, 0);
  assert.ok(ephemeral.output.includes('已清理自动创建的临时状态目录'));
  assert.equal(existsSync(ephemeralState), false);
  assert.equal(await hostStopped(ephemeral.url), true);
  console.log('Default auto-temp trial loaded native Atlas at 1920, static emphasis/reduced motion parity passed and own temp state cleaned.');

  const allOutput = [first.output, second.output].join('\n');
  for (const marker of [
    'WORKNERVE_DSH_SOURCE_POLL_CONFIG mode=builtin-manual pollMs=0',
    'WORKNERVE_DSH_SOURCE_READUNIT builtin-synthetic-requirements 2026-12-20 2026-12-15T02:30:00Z SYN-R101-2026-12-20 ok',
    'WORKNERVE_DSH_SOURCE_READUNIT builtin-synthetic-requirements 2026-12-22 2026-12-15T06:45:00Z SYN-R101-2026-12-22 ok',
    'WORKNERVE_DSH_SOURCE_READUNIT builtin-synthetic-requirements 2026-12-24 2026-12-16T02:30:00Z SYN-R101-2026-12-24 ok',
    'WORKNERVE_DSH_SOURCE_READUNIT builtin-synthetic-requirements 2026-12-26 2026-12-16T06:45:00Z SYN-R101-2026-12-26 ok'
  ]) assert.ok(allOutput.includes(marker), 'trial trace missing ' + marker);
  assert.equal(allOutput.includes('WORKNERVE_DSH_SOURCE_POLL retry'), false);
  assert.equal(allOutput.includes('WORKNERVE_DSH_SOURCE_POLL ok'), false);
  console.log('DSH Web Atlas remediation journey passed via trial launcher: built-in manual 12-18 -> 12-20 -> 12-22 -> restart -> 12-24 -> 12-26, rev7..10, no auto-poll.');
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
