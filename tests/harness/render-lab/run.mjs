// WN-M3-H5-RENDER — Render Lab runner.
// Builds the isolated lab with the already-installed Vite, serves the static
// build from Node on loopback, drives it with real Chrome via already-installed
// Playwright (@playwright/test) and writes raw JSON evidence.
//
// Run: node tests/harness/render-lab/run.mjs
// No new dependencies, no root config/lock/CI changes, no GitHub/network I/O.

import { chromium } from '@playwright/test';
import { build } from 'vite';
import http from 'node:http';
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import {
  LAB, RESCHEDULE_COMMANDS, applyRescheduleCommand, createFixture
} from './fixture.mjs';
import {
  DEFAULT_TRANSFORM, anchorDateX, compareGeometry, compareTicks, expectedGeometry, expectedPan,
  expectedTicks, expectedZoom, maxScrollX
} from './oracle.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../..');
const args = process.argv.slice(2);
function argValue(flag, fallback) {
  const index = args.indexOf(flag);
  return index >= 0 && index + 1 < args.length ? args[index + 1] : fallback;
}
const outPath = path.resolve(repoRoot, argValue('--out', 'docs/reports/evidence/WN-M3-H5-RENDER/raw-measurements.json'));
const distDir = path.resolve(repoRoot, argValue('--dist', '.nx/render-lab-dist'));
const COLD_RUNS = Number(argValue('--cold', '3'));
const WARM_RUNS = Number(argValue('--warm', '3'));
const MOUNT_CYCLES = Number(argValue('--cycles', '20'));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const round = (value, digits = 4) => (Number.isFinite(value) ? Number(value.toFixed(digits)) : value);
const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const closeTo = (a, b, eps = 1e-3) => Math.abs(a - b) <= eps;

const report = {
  task: 'WN-M3-H5-RENDER / issue #69 bounded Render Lab evidence slice',
  declaration: 'Bounded synthetic DOM/SVG-text windowed baseline evidence. Not full #69 acceptance, not a renderer selection, not P2/FR13 sign-off.',
  baseSha: 'd3ab861d2b43930716c8cd4a98cd38f1312d0d30',
  startedAt: new Date().toISOString(),
  environment: { node: process.version, platform: os.platform(), release: os.release(), arch: os.arch(), cpus: os.cpus().length, hostname: os.hostname() },
  fixture: {
    version: LAB.fixtureVersion,
    seed: LAB.seed,
    rows500: { rows: 500, events: 4000, sha256: sha256(JSON.stringify(createFixture(500))) },
    rows498: { rows: 498, events: 3984, sha256: sha256(JSON.stringify(createFixture(498))) },
    rescheduleCommands: Object.fromEntries(Object.entries(RESCHEDULE_COMMANDS).map(([id, command]) => [id, command.label]))
  },
  checks: [],
  failures: [],
  scenarios: {}
};

function check(name, condition, detail) {
  const entry = { name, pass: !!condition, detail: detail === undefined ? null : detail };
  report.checks.push(entry);
  if (!condition) {
    report.failures.push({ name, detail: detail === undefined ? null : detail });
    throw new Error('CHECK FAILED: ' + name + (detail === undefined ? '' : ' :: ' + JSON.stringify(detail)));
  }
}
function expect(condition, message, detail) {
  if (!condition) throw new Error(message + (detail === undefined ? '' : ' :: ' + JSON.stringify(detail)));
}

// ---- build + static loopback server ----------------------------------------
console.log('[render-lab] building isolated lab with Vite...');
await rm(distDir, { recursive: true, force: true });
await build({
  root: here,
  configFile: false,
  logLevel: 'error',
  build: { outDir: distDir, emptyOutDir: true, minify: false, target: 'chrome120', sourcemap: false }
});
const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.map': 'application/json'
};
const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    let pathname = decodeURIComponent(url.pathname);
    if (pathname === '/') pathname = '/index.html';
    const file = path.resolve(distDir, '.' + pathname);
    if (!file.startsWith(distDir + path.sep)) throw new Error('outside dist');
    const body = await readFile(file);
    response.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    response.end(body);
  } catch {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('not found');
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const baseUrl = 'http://127.0.0.1:' + port + '/';
const browser = await chromium.launch({
  channel: process.env.WORKNERVE_BROWSER_CHANNEL || 'chrome',
  headless: !process.env.RENDER_LAB_HEADED,
  args: ['--enable-precise-memory-info']
});
report.environment.browserVersion = browser.version();
report.environment.browserChannel = process.env.WORKNERVE_BROWSER_CHANNEL || 'chrome';
report.environment.headless = !process.env.RENDER_LAB_HEADED;
report.environment.viewport = { width: 1280, height: 900 };
report.environment.probe = 'tests/harness/render-lab/probe.js (addInitScript before app code)';
console.log('[render-lab] Chrome', browser.version(), 'static server', baseUrl);

async function openLab(query = '', options = {}) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: 1,
    locale: 'zh-CN',
    reducedMotion: options.reducedMotion || 'no-preference'
  });
  await context.addInitScript({ path: path.join(here, 'probe.js') });
  const page = await context.newPage();
  const logs = [];
  page.on('console', (message) => { if (message.type() === 'error' || message.type() === 'warning') logs.push({ type: message.type(), text: message.text() }); });
  page.on('pageerror', (error) => logs.push({ type: 'pageerror', text: String(error) }));
  await page.goto(baseUrl + (query ? '?' + query : ''), { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__renderLab && !!window.__labProbe);
  return { context, page, logs, cdp: await context.newCDPSession(page) };
}
function errorsOf(entry) {
  return entry.logs.filter((log) => log.type === 'pageerror' || log.type === 'error');
}

// ---- in-page observation ---------------------------------------------------
const snapshot = (page) => page.evaluate(() => window.__renderLab.getSnapshot());
const probeSnapshot = (page) => page.evaluate(() => window.__labProbe.snapshot());
const readDom = (page) => page.evaluate(() => {
  const plot = document.querySelector('[data-testid="plot"]');
  if (!plot) {
    const text = document.body.innerText;
    const firstEventAbsent = document.querySelector('[data-event-key]');
    return {
      plot: null, events: [], rows: [], railRows: [], ticks: [],
      status: document.querySelector('[data-testid="status"]')?.textContent ?? '',
      bodyText: text,
      rowIdLikeTextCount: (text.match(/R-\d{3}/g) || []).length,
      eventRowTextCount: (text.match(/(长期运行窗口|阶段计划|子阶段|深层活动|深层任务|评审门|实际执行|交付物更新)/g) || []).length,
      layerCount: document.querySelectorAll('[data-layer]').length,
      canvasCount: document.querySelectorAll('canvas').length,
      svgCount: document.querySelectorAll('svg').length,
      totalElements: document.querySelectorAll('*').length,
      activeElement: document.activeElement?.tagName || null,
      firstEventComputed: null, motionAttr: null
    };
  }
  const pr = plot.getBoundingClientRect();
  const events = [...document.querySelectorAll('[data-event-key]')].map((element) => {
    const rect = element.getBoundingClientRect();
    return {
      key: element.dataset.eventKey, rowId: element.dataset.rowId, slug: element.dataset.slug,
      kind: element.dataset.kind, track: Number(element.dataset.track), depth: Number(element.dataset.depth),
      startDay: Number(element.dataset.startDay), endDay: element.dataset.endDay === '' ? null : Number(element.dataset.endDay),
      x: rect.left - pr.left, y: rect.top - pr.top, width: rect.width, height: rect.height,
      focused: document.activeElement === element
    };
  });
  const rows = [...document.querySelectorAll('[data-render-row]')].map((element) => {
    const rect = element.getBoundingClientRect();
    return { rowId: element.dataset.renderRow, index: Number(element.dataset.rowIndex), y: rect.top - pr.top, height: rect.height };
  });
  const railRows = [...document.querySelectorAll('[data-rail-row]')].map((element) => {
    const rect = element.getBoundingClientRect();
    return { rowId: element.dataset.railRow, y: rect.top - pr.top };
  });
  const ticks = [...document.querySelectorAll('[data-tick-day]')].map((element) => {
    const rect = element.getBoundingClientRect();
    return { day: Number(element.dataset.tickDay), x: rect.left - pr.left };
  });
  const firstEvent = document.querySelector('[data-event-key]');
  return {
    plot: { left: pr.left, top: pr.top, width: pr.width, height: pr.height },
    events, rows, railRows, ticks,
    status: document.querySelector('[data-testid="status"]')?.textContent ?? '',
    bodyText: document.body.innerText,
    rowIdLikeTextCount: (document.body.innerText.match(/R-\d{3}/g) || []).length,
    eventRowTextCount: (document.body.innerText.match(/(长期运行窗口|阶段计划|子阶段|深层活动|深层任务|评审门|实际执行|交付物更新)/g) || []).length,
    layerCount: document.querySelectorAll('[data-layer]').length,
    canvasCount: document.querySelectorAll('canvas').length,
    svgCount: document.querySelectorAll('svg').length,
    totalElements: document.querySelectorAll('*').length,
    activeElement: document.activeElement?.getAttribute?.('data-event-key') || document.activeElement?.tagName || null,
    firstEventComputed: firstEvent ? {
      animationName: getComputedStyle(firstEvent).animationName,
      transitionDuration: getComputedStyle(firstEvent).transitionDuration
    } : null,
    motionAttr: document.querySelector('.lab-frame')?.getAttribute('data-motion') ?? null
  };
});

async function plotBox(page) {
  return page.locator('[data-testid="plot"]').boundingBox();
}

async function wheelAt(cdp, x, y, options = {}) {
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseWheel', x: Math.round(x), y: Math.round(y),
    deltaX: options.deltaX || 0, deltaY: options.deltaY || 0,
    modifiers: options.modifiers || 0, pointerType: 'mouse'
  });
}

async function mountFresh(page, { cycles = false } = {}) {
  await page.locator('[data-testid="mount-toggle"]').click();
  await page.waitForFunction(() => {
    const snap = window.__renderLab.getSnapshot();
    return snap.mounted && snap.authorized && snap.plotWidth > 0 && snap.bodyHeight > 0
      && snap.rowsCount > 0 && document.querySelectorAll('[data-event-key]').length > 0;
  }, null, { timeout: 8000 });
  await page.waitForTimeout(30);
}

async function waitApplied(page, before, minimum = 1, extraMs = 30) {
  await page.waitForFunction(({ before: b, minimum: m }) => window.__renderLab.getSnapshot().appliedLayouts >= b + m, { before, minimum }, { timeout: 5000 });
  if (extraMs > 0) await page.waitForTimeout(extraMs);
}

function transformClose(a, b, eps = 1e-3) {
  return closeTo(a.originDay, b.originDay, 1e-9) && closeTo(a.pxPerDay, b.pxPerDay, eps) && closeTo(a.scrollX, b.scrollX, eps) && closeTo(a.scrollY, b.scrollY, eps);
}

async function geometryCheck(page, expectedRows, label, options = {}) {
  const snap = await snapshot(page);
  const expectedTransform = options.expectedTransform || snap.transform;
  const view = { transform: expectedTransform, plotWidth: snap.plotWidth, bodyHeight: snap.bodyHeight };
  const dom = await readDom(page);
  expect(Math.abs(dom.plot.width - view.plotWidth) < 0.05 && Math.abs(dom.plot.height - view.bodyHeight) < 0.05,
    'plot rect differs from measured viewport', { dom: dom.plot, view });
  const expected = expectedGeometry(expectedRows, view);
  const cmp = compareGeometry(expected, dom.events, { tolerancePx: options.tolerancePx ?? 0.05 });
  const tickCmp = compareTicks(expectedTicks(view), dom.ticks);
  const rowIndexes = new Set(dom.rows.map((row) => row.index));
  const requiredRowsMounted = expected.requiredRowIndexes.every((index) => rowIndexes.has(index));
  // Rail rows must cover the same window as plot rows.
  const railMatchesRows = dom.railRows.length === dom.rows.length && dom.rows.every((row) => dom.railRows.some((rail) => rail.rowId === row.rowId && Math.abs(rail.y - row.y) < 0.05));
  const pass = cmp.pass && tickCmp.pass && requiredRowsMounted && railMatchesRows;
  const record = {
    label, pass,
    expectedStats: expected.stats,
    mountedRows: dom.rows.length,
    mountedRowIds: dom.rows.map((row) => row.rowId),
    mountedEvents: dom.events.length,
    domTicks: dom.ticks.length,
    missingRequiredCount: cmp.missingRequired.length, missingRequired: cmp.missingRequired.slice(0, 20),
    missingLong: cmp.missingLong.slice(0, 20),
    mismatchCount: cmp.mismatches.length, mismatches: cmp.mismatches.slice(0, 10),
    unexpectedCount: cmp.unexpected.length, unexpected: cmp.unexpected.slice(0, 10),
    tickCheck: tickCmp, requiredRowsMounted, railMatchesRows,
    coverage: round(cmp.coverage, 6), tolerancePx: cmp.tolerancePx,
    transform: snap.transform, expectedTransform, transformMatchesCommittedFrame: transformClose(snap.transform, expectedTransform, 1e-6),
    rowsRevision: snap.rowsRevision,
    appliedLayouts: snap.appliedLayouts, droppedStaleLayouts: snap.droppedStaleLayouts
  };
  if (options.expectPass !== false && !pass) {
    throw new Error('geometry check failed: ' + label + ' :: ' + JSON.stringify({
      missingRequired: record.missingRequired.slice(0, 6), missingLong: record.missingLong.slice(0, 4),
      mismatches: record.mismatches.slice(0, 3), tickCheck: { missing: tickCmp.missing?.slice(0, 5), mismatches: tickCmp.mismatches?.slice(0, 3) },
      requiredRowsMounted, railMatchesRows
    }));
  }
  if (options.bounded) {
    check(label + ' bounded mounted rows', record.mountedRows < expectedRows.length && record.mountedRows <= (options.maxMountedRows ?? 24), { mountedRows: record.mountedRows, totalRows: expectedRows.length });
    check(label + ' bounded mounted events', record.mountedEvents < record.expectedStats.totalEvents, { mountedEvents: record.mountedEvents, totalEvents: record.expectedStats.totalEvents });
  }
  return { record, dom, snap, expected, cmp };
}

async function findEmptyPlotPoint(page) {
  return page.evaluate(() => {
    const plot = document.querySelector('[data-testid="plot"]');
    const rect = plot.getBoundingClientRect();
    for (let y = rect.bottom - 60; y >= rect.top + 220; y -= 6) {
      for (let x = rect.left + 460; x <= rect.right - 160; x += 10) {
        if (document.elementFromPoint(x, y) === plot) return { x: Math.round(x), y: Math.round(y) };
      }
    }
    return null;
  });
}

function visibleGate(dom, plotWidth, bodyHeight) {
  return dom.events.find((event) => event.slug === 'gate' && event.x >= 0 && event.x + event.width <= plotWidth && event.y >= 0 && event.y + event.height <= bodyHeight) || null;
}

// ---- scenarios --------------------------------------------------------------

async function scenarioGeometryAndInputs() {
  const entry = await openLab('');
  const { page, cdp } = entry;
  try {
    let rows = createFixture(500);
    await mountFresh(page);
    const checks = [];
    let result = await geometryCheck(page, rows, 'initial 500-row cold mount', { bounded: true, maxMountedRows: 24 });
    checks.push(result.record);
    const initialStats = result.record.expectedStats;
    check('initial view has required events', initialStats.requiredEvents > 0, initialStats);
    check('initial DOM is windowed (not all rows)', result.record.mountedRows < 500, { mountedRows: result.record.mountedRows });
    const box = await plotBox(page);
    const cx = box.x + box.width * 0.6;
    const cy = box.y + box.height * 0.6;

    // 1) Trackpad-like pixel wheel sequence (CDP mouseWheel), vertical scroll.
    let before = await snapshot(page);
    const verticalDeltas = [240, 180, 320, 260, 400];
    const verticalTransform = [];
    for (const deltaY of verticalDeltas) {
      const beforeApplied = (await snapshot(page)).appliedLayouts;
      await wheelAt(cdp, cx, cy, { deltaY });
      await waitApplied(page, beforeApplied);
      const after = await snapshot(page);
      const expected = expectedPan(before.transform, 0, deltaY, before.plotWidth, rows, before.bodyHeight);
      check('vertical wheel pan deltaY=' + deltaY + ' updates scrollY per independent expectation',
        closeTo(after.transform.scrollX, expected.scrollX) && closeTo(after.transform.scrollY, expected.scrollY, 1e-2),
        { expected, observed: after.transform });
      before = after;
      verticalTransform.push({ deltaY, scrollY: after.transform.scrollY });
    }
    result = await geometryCheck(page, rows, 'after trackpad-like vertical wheel sequence (' + verticalDeltas.join('+') + 'px)', { bounded: true });
    checks.push(result.record);

    // 2) Horizontal pan exposes long intervals that started left of viewport.
    before = await snapshot(page);
    let beforeApplied = before.appliedLayouts;
    await wheelAt(cdp, cx, cy, { deltaX: 1300 });
    await waitApplied(page, beforeApplied);
    let after = await snapshot(page);
    let expected = expectedPan(before.transform, 1300, 0, before.plotWidth, rows, before.bodyHeight);
    check('horizontal pixel wheel updates scrollX per independent expectation', closeTo(after.transform.scrollX, expected.scrollX, 1e-2) && closeTo(after.transform.scrollY, expected.scrollY, 1e-2), { expected, observed: after.transform });
    result = await geometryCheck(page, rows, 'after horizontal pan +1300px (long intervals crossing viewport left)', { bounded: true });
    checks.push(result.record);
    check('long intervals crossing into viewport from left are required', result.record.expectedStats.requiredLongCrossingLeft > 0 || result.record.expectedStats.requiredLongCrossing > 0, result.record.expectedStats);
    check('no required event missing after horizontal pan', result.record.missingRequiredCount === 0, result.record.missingRequired.slice(0, 8));

    // 3) DOM-dispatched line-mode wheel (deltaMode=1 => 16px per line). This is
    // a synthetic DOM event for normalization coverage, not hardware input.
    before = await snapshot(page);
    beforeApplied = before.appliedLayouts;
    const syntheticLine = await page.evaluate(() => {
      const plot = document.querySelector('[data-testid="plot"]');
      const rect = plot.getBoundingClientRect();
      plot.dispatchEvent(new WheelEvent('wheel', { deltaY: 3, deltaX: 0, deltaMode: 1, bubbles: true, cancelable: true, clientX: rect.left + rect.width * 0.6, clientY: rect.top + rect.height * 0.6 }));
      return { deltaMode: 1, deltaY: 3, linesToPx: 48 };
    });
    await waitApplied(page, beforeApplied);
    after = await snapshot(page);
    expected = expectedPan(before.transform, 0, 48, before.plotWidth, rows, before.bodyHeight);
    check('DOM WheelEvent deltaMode=1 normalizes 3 lines to 48px', closeTo(after.transform.scrollY, expected.scrollY, 1e-2), { syntheticLine, expected, observed: after.transform });
    result = await geometryCheck(page, rows, 'after synthetic DOM WheelEvent line-mode (deltaMode=1)', { bounded: true });
    checks.push(result.record);

    // 4) Real mouse drag on empty plot background pans in both axes.
    const point = await findEmptyPlotPoint(page);
    check('found empty plot point for real mouse drag', !!point, point);
    before = await snapshot(page);
    beforeApplied = before.appliedLayouts;
    const dx = -140, dy = -190;
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await page.mouse.move(point.x + dx, point.y + dy, { steps: 8 });
    await page.mouse.up();
    await page.waitForFunction((b) => window.__renderLab.getSnapshot().appliedLayouts > b, beforeApplied, { timeout: 5000 });
    await page.waitForTimeout(30);
    after = await snapshot(page);
    expected = expectedPan(before.transform, -dx, -dy, before.plotWidth, rows, before.bodyHeight);
    check('real mouse drag pans by inverse pointer delta', closeTo(after.transform.scrollX, expected.scrollX, 1e-2) && closeTo(after.transform.scrollY, expected.scrollY, 1e-2), { point, dx, dy, expected, observed: after.transform });
    result = await geometryCheck(page, rows, 'after real mouse drag pan', { bounded: true });
    checks.push(result.record);

    report.scenarios.geometry500 = {
      pass: true, checks,
      verticalWheelDeltas: verticalDeltas, verticalTransform,
      syntheticLineWheel: syntheticLine,
      mouseDrag: { point, dx, dy, before: before.transform, after: after.transform },
      finalStats: result.record.expectedStats,
      domCounts: { mountedRows: result.record.mountedRows, mountedEvents: result.record.mountedEvents, totalRows: rows.length, totalEvents: result.record.expectedStats.totalEvents }
    };
    check('no page errors in geometry500', errorsOf(entry).length === 0, errorsOf(entry));
  } catch (error) {
    report.scenarios.geometry500 = { pass: false, error: String(error), stack: error?.stack ?? null, logs: entry.logs };
    throw error;
  } finally { await entry.context.close(); }
}

async function scenarioVariant498() {
  const entry = await openLab('rows=498');
  const { page, cdp } = entry;
  try {
    const rows = createFixture(498);
    await mountFresh(page);
    check('498 variant mounts 498 rows', (await snapshot(page)).totalRowCountSetting === 498 && (await snapshot(page)).rowsCount === 498);
    const initial = await geometryCheck(page, rows, '498 variant initial mount', { bounded: true });
    const before = await snapshot(page);
    await wheelAt(cdp, await plotBox(page).then((b) => b.x + b.width * 0.5), await plotBox(page).then((b) => b.y + b.height * 0.5), { deltaX: 1200 });
    await waitApplied(page, before.appliedLayouts);
    const shifted = await geometryCheck(page, rows, '498 variant after horizontal pan +1200px', { bounded: true });
    report.scenarios.variant498 = { pass: true, digest: sha256(JSON.stringify(rows)), initial: initial.record, shifted: shifted.record };
    check('no page errors in variant498', errorsOf(entry).length === 0, errorsOf(entry));
  } catch (error) {
    report.scenarios.variant498 = { pass: false, error: String(error), logs: entry.logs };
    throw error;
  } finally { await entry.context.close(); }
}

async function scenarioZoomAnchorMouse() {
  const entry = await openLab('');
  const { page, cdp } = entry;
  try {
    const rows = createFixture(500);
    await mountFresh(page);
    const box = await plotBox(page);
    // Move to a mid-domain viewport first so long/phase events surround the pointer.
    let snap = await snapshot(page);
    await wheelAt(cdp, box.x + box.width * 0.5, box.y + box.height * 0.5, { deltaX: 1300 });
    await waitApplied(page, snap.appliedLayouts);
    snap = await snapshot(page);
    // Use the exact integer client coordinate delivered by CDP; the app's
    // anchor is clientX - plotRect.left, so derive the oracle anchor the same way.
    const clientX = Math.round(box.x + box.width * 0.45);
    const clientY = Math.round(box.y + box.height * 0.5);
    const pointerX = clientX - box.x;
    const pointerY = clientY - box.y;
    const anchorU = snap.transform.originDay + (snap.transform.scrollX + pointerX) / snap.transform.pxPerDay;
    const anchorDay = Math.floor(anchorU);
    const domBefore = await readDom(page);
    const tickBefore = domBefore.ticks.find((tick) => tick.day === anchorDay);
    check('anchor date tick is rendered before zoom', !!tickBefore, { anchorDay });
    const steps = [];

    let transform = snap.transform;
    for (const step of [{ deltaY: -100, label: 'mouse ctrl+wheel zoom in (deltaY=-100)' }, { deltaY: 70, label: 'mouse ctrl+wheel zoom out (deltaY=+70)' }, { deltaY: -35, label: 'mouse ctrl+wheel zoom in (deltaY=-35)' }]) {
      const before = await snapshot(page);
      const factor = Math.exp(-step.deltaY * 0.01);
      const expected = expectedZoom(before.transform, factor, pointerX, before.plotWidth);
      await wheelAt(cdp, clientX, clientY, { deltaY: step.deltaY, modifiers: 2 });
      await waitApplied(page, before.appliedLayouts);
      const after = await snapshot(page);
      check(step.label + ' transform equals independent zoom expectation', transformClose(after.transform, expected), { expected, observed: after.transform });
      const dom = await readDom(page);
      const tickAfter = dom.ticks.find((tick) => tick.day === anchorDay);
      check(step.label + ' anchor date tick stays rendered', !!tickAfter, { anchorDay });
      const unclamped = expected.rawScrollX >= 0 && expected.rawScrollX <= maxScrollX(expected.pxPerDay, expected.plotWidth) + 1e-9;
      const anchorDelta = tickAfter.x - tickBefore.x;
      if (unclamped) check(step.label + ' date anchor preserved at pointer', Math.abs(anchorDelta) <= 0.75, { tickBefore: tickBefore.x, tickAfter: tickAfter.x, anchorDelta, pointerX });
      const geometry = await geometryCheck(page, rows, step.label + ' geometry vs oracle');
      steps.push({
        label: step.label, deltaY: step.deltaY, factor: round(factor, 6), pointerX,
        scaleBefore: before.transform.pxPerDay, scaleAfter: after.transform.pxPerDay,
        expectedScrollX: expected.scrollX, observedScrollX: after.transform.scrollX,
        unclamped, tickBeforeX: tickBefore.x, tickAfterX: tickAfter.x, anchorDeltaPx: anchorDelta,
        geometryPass: geometry.record.pass, expectedStats: geometry.record.expectedStats,
        mountedRows: geometry.record.mountedRows, mountedEvents: geometry.record.mountedEvents
      });
      transform = after.transform;
    }
    report.scenarios.zoomAnchorMouse = {
      pass: true, pointer: { plotX: pointerX, plotY: pointerY, anchorU, anchorDay },
      anchorDayTickBefore: tickBefore.x, initialTransform: snap.transform, steps,
      note: 'ctrl+wheel is a simulated pinch candidate via real CDP mouseWheel with ctrl modifier; physical touchpad not tested.'
    };
    check('no page errors in zoomAnchorMouse', errorsOf(entry).length === 0, errorsOf(entry));
  } catch (error) {
    report.scenarios.zoomAnchorMouse = { pass: false, error: String(error), logs: entry.logs };
    throw error;
  } finally { await entry.context.close(); }
}

async function scenarioRescheduleDuringZoom() {
  const entry = await openLab('lag=300');
  const { page, cdp } = entry;
  try {
    const initialRows = createFixture(500);
    await mountFresh(page);
    const box = await plotBox(page);
    let snap = await snapshot(page);
    await wheelAt(cdp, box.x + box.width * 0.5, box.y + box.height * 0.6, { deltaX: 1300 });
    await waitApplied(page, snap.appliedLayouts);
    snap = await snapshot(page);
    const domBefore = await readDom(page);
    const gate = visibleGate(domBefore, snap.plotWidth, snap.bodyHeight);
    check('a visible gate milestone exists for keyboard focus', !!gate, { mounted: domBefore.events.map((e) => e.key) });
    await page.locator('[data-event-key="' + gate.key + '"]').focus();
    await page.waitForFunction((key) => document.activeElement?.getAttribute('data-event-key') === key, gate.key);
    const focusedSnap = await snapshot(page);
    check('real keyboard focus lands on gate event', focusedSnap.focusedKey === gate.key, { expected: gate.key, observed: focusedSnap.focusedKey });
    const anchorDay = gate.startDay;
    const tickBefore = domBefore.ticks.find((tick) => tick.day === anchorDay);
    check('gate anchor date tick rendered', !!tickBefore, { anchorDay });
    const anchorX = tickBefore.x; // gate center = left + width/2 = start date anchor pixel
    const transformBefore = focusedSnap.transform;
    const beforeApplied = focusedSnap.appliedLayouts;
    const beforeDropped = focusedSnap.droppedStaleLayouts;

    // Real keyboard zoom-in request, then publish the synthetic reschedule
    // revision while the delayed layout is still pending.
    await page.keyboard.press('+');
    const mid = await snapshot(page);
    const publishResult = await page.evaluate(() => window.__renderLab.publishReschedule('move-anchor-wave'));
    check('publishReschedule accepted', publishResult.ok === true, publishResult);
    const pendingAtPublish = mid.appliedLayouts === beforeApplied && mid.requestedTransform.pxPerDay !== mid.transform.pxPerDay && mid.rowsRevision === 0;
    check('reschedule was published while zoom layout was pending', pendingAtPublish, { beforeApplied, mid });
    const expectedRows = applyRescheduleCommand(initialRows, 'move-anchor-wave');
    const factor = Math.exp(0.35);
    const expected = expectedZoom(transformBefore, factor, anchorX, focusedSnap.plotWidth);
    await page.waitForFunction(({ before }) => {
      const s = window.__renderLab.getSnapshot();
      return s.rowsRevision === 1 && s.appliedLayouts >= before + 1;
    }, { before: beforeApplied }, { timeout: 5000 });
    await page.waitForTimeout(380); // let every stale lag timer fire and be rejected
    const after = await snapshot(page);
    check('reschedule-during-zoom commits expected transform', transformClose(after.transform, expected), { expected, observed: after.transform });
    check('stale zoom layout token was rejected (droppedStaleLayouts grew)', after.droppedStaleLayouts >= beforeDropped + 1, { beforeDropped, afterDropped: after.droppedStaleLayouts });
    check('stable final state after lag elapsed', after.rowsRevision === 1 && after.authorized === true, { after });
    const domAfter = await readDom(page);
    const tickAfter = domAfter.ticks.find((tick) => tick.day === anchorDay);
    check('date anchor tick still rendered after zoom+reschedule', !!tickAfter, { anchorDay, ticks: domAfter.ticks.length });
    const anchorDelta = tickAfter.x - anchorX;
    check('date anchor preserved while rescheduled layout committed', Math.abs(anchorDelta) <= 0.75, { anchorX, tickAfter: tickAfter.x, anchorDelta });
    const movedGate = domAfter.events.find((event) => event.key === gate.key);
    check('rescheduled gate event present', !!movedGate, { gate: gate.key });
    const observedShift = (movedGate.x + movedGate.width / 2) - (gate.x + gate.width / 2);
    const expectedShift = 5 * expected.pxPerDay;
    check('rescheduled gate rendered at new business date (not frozen at old position)', closeTo(observedShift, expectedShift, 0.1), { observedShift, expectedShift, oldCenter: gate.x + gate.width / 2, newCenter: movedGate.x + movedGate.width / 2 });
    const geometry = await geometryCheck(page, expectedRows, 'zoom+reschedule wave B (move-anchor-wave) geometry vs independent oracle');
    // Wait again to prove no late layout overwrote the committed one.
    await page.waitForTimeout(320);
    const stable = await snapshot(page);
    check('no late layout overwrite after additional lag window', transformClose(stable.transform, after.transform, 1e-9) && stable.appliedLayouts === after.appliedLayouts, { after: after.transform, stable: stable.transform, appliedAfter: after.appliedLayouts, appliedStable: stable.appliedLayouts });
    report.scenarios.rescheduleDuringZoom = {
      pass: true, lagMs: 300, gateKey: gate.key, anchorDay, anchorX, tickBeforeX: tickBefore.x, tickAfterX: tickAfter.x, anchorDeltaPx: anchorDelta,
      keyboardZoomFactor: round(factor, 6), transformBefore, expectedTransform: expected, observedTransform: after.transform,
      appliedBefore: beforeApplied, appliedAfter: after.appliedLayouts, droppedStaleBefore: beforeDropped, droppedStaleAfter: after.droppedStaleLayouts,
      publishResult, pendingAtPublish, expectedGateShiftPx: round(expectedShift, 4), observedGateShiftPx: round(observedShift, 4),
      geometry: geometry.record, expectedRowsDigest: sha256(JSON.stringify(expectedRows)),
      note: 'keyboard "+" requests zoom anchored at focused gate start-date pixel; synthetic authorized view revision B arrives while delayed layout pending; token fence must drop older layout and commit latest rows+transform atomically.'
    };
    check('no page errors in rescheduleDuringZoom', errorsOf(entry).length === 0, errorsOf(entry));
  } catch (error) {
    report.scenarios.rescheduleDuringZoom = { pass: false, error: String(error), logs: entry.logs };
    throw error;
  } finally { await entry.context.close(); }
}

async function scenarioRapidReverseZoomFault(fault) {
  const entry = await openLab('lag=220' + (fault ? '&fault=' + fault : ''));
  const { page, cdp } = entry;
  try {
    const rows = createFixture(500);
    await mountFresh(page);
    const box = await plotBox(page);
    let snap = await snapshot(page);
    await wheelAt(cdp, box.x + box.width * 0.5, box.y + box.height * 0.65, { deltaX: 1300 });
    await waitApplied(page, snap.appliedLayouts);
    snap = await snapshot(page);
    const clientX = Math.round(box.x + box.width * 0.58);
    const clientY = Math.round(box.y + box.height * 0.5);
    const pointerX = clientX - box.x;
    const initial = snap.transform;
    const beforeApplied = snap.appliedLayouts;
    const beforeDropped = snap.droppedStaleLayouts;
    const deltas = [-120, -100, 150, 80]; // zoom in, in (clamp), reverse out, reverse out
    const expectedTargets = [];
    let expectedFinal = initial;
    for (const deltaY of deltas) {
      expectedFinal = expectedZoom(expectedFinal, Math.exp(-deltaY * 0.01), pointerX, snap.plotWidth);
      expectedTargets.push({ ...expectedFinal });
      await wheelAt(cdp, clientX, clientY, { deltaY, modifiers: 2 });
    }
    // Normal mode commits only the final token (+1). The stale-layout mutation
    // deliberately commits every request (+4); wait for all of them so the last
    // (out-of-order) completion is observable.
    const expectedCommits = fault === 'stale-layout' ? 4 : 1;
    await page.waitForFunction(({ before, commits }) => window.__renderLab.getSnapshot().appliedLayouts >= before + commits, { before: beforeApplied, commits: expectedCommits }, { timeout: 6000 });
    await page.waitForTimeout(480); // all lag timers have fired
    const after = await snapshot(page);
    const domAfter = await readDom(page);
    const finalViewTransform = { originDay: expectedFinal.originDay, pxPerDay: expectedFinal.pxPerDay, scrollX: expectedFinal.scrollX, scrollY: expectedFinal.scrollY };
    const geometry = await geometryCheck(page, rows, (fault ? 'MUTATION ' + fault + ': ' : '') + 'rapid reverse zoom DOM vs oracle at expected final layout', { expectPass: !fault, bounded: !fault, expectedTransform: finalViewTransform });
    // Wait extra lag window and compare committed geometry again.
    await page.waitForTimeout(300);
    const stable = await snapshot(page);
    const domStable = await readDom(page);
    const stableSame = domStable.events.length === domAfter.events.length && domStable.events.every((event, index) => {
      const other = domAfter.events[index];
      return other && event.key === other.key && closeTo(event.x, other.x, 1e-6) && closeTo(event.width, other.width, 1e-6);
    });
    if (!fault) {
      check('rapid reverse zoom final transform matches independent expectation', transformClose(after.transform, expectedFinal), { expectedFinal, observed: after.transform, expectedTargets });
      check('stale old layout tokens rejected', after.droppedStaleLayouts >= beforeDropped + 1, { beforeDropped, afterDropped: after.droppedStaleLayouts });
      check('only the final layout committed', after.appliedLayouts === beforeApplied + 1, { beforeApplied, afterApplied: after.appliedLayouts });
      check('DOM stable after all stale timers elapsed', stableSame && stable.appliedLayouts === after.appliedLayouts && transformClose(stable.transform, after.transform, 1e-9), { appliedAfter: after.appliedLayouts, appliedStable: stable.appliedLayouts });
      const result = {
        pass: true, lagMs: 220, layoutDelayModel: 'lagMs + min(1400, |ln(targetScale/baseScale)|*900) ms; older heavier layouts may finish later',
        pointerX, deltas, initialTransform: initial, expectedTargets, expectedFinal,
        observedTransform: after.transform, appliedBefore: beforeApplied, appliedAfter: after.appliedLayouts,
        droppedStaleBefore: beforeDropped, droppedStaleAfter: after.droppedStaleLayouts, stableAfterExtraWindow: stableSame,
        layoutRequests: after.layoutRequests, geometry: geometry.record
      };
      report.scenarios.rapidReverseZoom = result;
    } else {
      report.scenarios[ 'mutation-' + fault ] = {
        expectedToFail: true,
        detected: geometry.record.pass === false || !transformClose(after.transform, expectedFinal),
        finalTransformMatchesExpected: transformClose(after.transform, expectedFinal),
        mutation: fault === 'stale-layout'
          ? 'fault=stale-layout disables token check: every late layout timer commits, so old zoom overwrites the latest reverse-zoom transform.'
          : fault === 'start-clip'
            ? 'fault=start-clip filters events by start-point only: long intervals that began left of the viewport disappear.'
            : 'unknown fault',
        observedTransform: after.transform, expectedFinal, appliedBefore: beforeApplied, appliedAfter: after.appliedLayouts,
        droppedStaleAfter: after.droppedStaleLayouts, geometryPass: geometry.record.pass,
        layoutRequests: after.layoutRequests,
        missingRequiredCount: geometry.record.missingRequiredCount, missingLong: geometry.record.missingLong,
        mismatchCount: geometry.record.mismatchCount, mismatches: geometry.record.mismatches.slice(0, 4),
        firstMismatch: geometry.record.mismatches[0] || null
      };
      check('mutation ' + fault + ' is detected by oracle comparison at the expected final layout', report.scenarios['mutation-' + fault].detected === true, report.scenarios['mutation-' + fault]);
    }
    check('no page errors in rapid reverse zoom (' + (fault || 'normal') + ')', errorsOf(entry).length === 0, errorsOf(entry));
  } catch (error) {
    const key = fault ? 'mutation-' + fault : 'rapidReverseZoom';
    report.scenarios[key] = { ...(report.scenarios[key] || {}), pass: false, error: String(error), logs: entry.logs };
    throw error;
  } finally { await entry.context.close(); }
}

async function scenarioRevocation() {
  const entry = await openLab('lag=220');
  const { page, cdp } = entry;
  try {
    let rows = createFixture(500);
    await mountFresh(page);
    await geometryCheck(page, rows, 'revocation scenario initial');
    // Publish a reschedule first so stale old facts exist that must not survive.
    const box = await plotBox(page);
    let beforeApplied = (await snapshot(page)).appliedLayouts;
    await page.locator('[data-testid="reschedule-wave-defer"]').click();
    await page.waitForFunction(() => window.__renderLab.getSnapshot().rowsRevision === 1 && window.__renderLab.getSnapshot().appliedLayouts >= 1, null, { timeout: 5000 });
    await page.waitForTimeout(350);
    rows = applyRescheduleCommand(rows, 'wave-defer');
    const rescheduled = await geometryCheck(page, rows, 'revocation scenario after mouse-click reschedule A');
    // Start a delayed zoom, then revoke while its layout is pending.
    const beforeZoom = await snapshot(page);
    await wheelAt(cdp, box.x + box.width * 0.5, box.y + box.height * 0.5, { deltaY: -90, modifiers: 2 });
    const mid = await snapshot(page);
    const pendingBeforeRevoke = mid.appliedLayouts === beforeZoom.appliedLayouts;
    const revokeResult = await page.evaluate(() => window.__renderLab.revoke());
    await page.waitForFunction(() => window.__renderLab.getSnapshot().authorized === false, null, { timeout: 3000 });
    await page.waitForTimeout(40);
    const revokedSnap = await snapshot(page);
    const revokedDom = await readDom(page);
    const appliedAtRevoke = revokedSnap.appliedLayouts;
    check('revocation accepted', revokeResult.ok === true, revokeResult);
    check('revoked snapshot has no committed rows', revokedSnap.authorized === false && revokedSnap.rowsCount === 0, revokedSnap);
    check('revoked DOM has zero events/rows/rail rows/ticks', revokedDom.events.length === 0 && revokedDom.rows.length === 0 && revokedDom.railRows.length === 0 && revokedDom.ticks.length === 0, { events: revokedDom.events.length, rows: revokedDom.rows.length, rail: revokedDom.railRows.length, ticks: revokedDom.ticks.length });
    check('revoked DOM has zero old layers/canvas/svg', revokedDom.layerCount === 0 && revokedDom.canvasCount === 0 && revokedDom.svgCount === 0, { layer: revokedDom.layerCount, canvas: revokedDom.canvasCount, svg: revokedDom.svgCount });
    check('revoked body text contains no row ids or event labels', revokedDom.rowIdLikeTextCount === 0 && revokedDom.eventRowTextCount === 0, { rowIdLikeTextCount: revokedDom.rowIdLikeTextCount, eventRowTextCount: revokedDom.eventRowTextCount });
    check('revoked status announces clear', /撤权|清除/.test(revokedDom.status), revokedDom.status);
    // Wait past the pending lag: no delayed layout may resurrect old content.
    await page.waitForTimeout(360);
    const afterLagSnap = await snapshot(page);
    const afterLagDom = await readDom(page);
    check('pending zoom layout did not resurrect after revocation', afterLagSnap.authorized === false && afterLagSnap.appliedLayouts === appliedAtRevoke && afterLagSnap.rowsCount === 0 && afterLagDom.events.length === 0 && afterLagDom.rows.length === 0, { appliedAtRevoke, appliedAfterLag: afterLagSnap.appliedLayouts, authorized: afterLagSnap.authorized });
    // Inputs while revoked must not render anything.
    await wheelAt(cdp, box.x + box.width * 0.5, box.y + box.height * 0.5, { deltaY: -80, modifiers: 2 });
    await wheelAt(cdp, box.x + box.width * 0.5, box.y + box.height * 0.5, { deltaY: 200 });
    await page.keyboard.press('+');
    await page.waitForTimeout(120);
    const inputWhileRevoked = await readDom(page);
    const inputSnap = await snapshot(page);
    check('wheel/keyboard while revoked render nothing', inputWhileRevoked.events.length === 0 && inputWhileRevoked.rows.length === 0 && inputSnap.appliedLayouts === appliedAtRevoke && inputSnap.authorized === false, { events: inputWhileRevoked.events.length, appliedAtRevoke, appliedNow: inputSnap.appliedLayouts });
    // Real mouse click to restore grant: fresh baseline, new generation.
    await page.locator('[data-testid="grant"]').click();
    await page.waitForFunction(() => {
      const s = window.__renderLab.getSnapshot();
      return s.authorized === true && s.rowsCount === 500 && document.querySelectorAll('[data-event-key]').length > 0;
    }, null, { timeout: 5000 });
    await page.waitForTimeout(350);
    const grantedSnap = await snapshot(page);
    const freshRows = createFixture(500);
    check('restore grant creates new authorization generation', grantedSnap.authGeneration > revokedSnap.authGeneration, { before: revokedSnap.authGeneration, after: grantedSnap.authGeneration });
    check('restored view is fresh baseline revision (old synthetic revision not replayed)', grantedSnap.rowsRevision === 0 && grantedSnap.transform.scrollX === 0 && grantedSnap.transform.scrollY === 0 && grantedSnap.transform.pxPerDay === DEFAULT_TRANSFORM.pxPerDay, grantedSnap.transform);
    const restored = await geometryCheck(page, freshRows, 'after real mouse click 恢复授权: fresh baseline geometry');
    report.scenarios.revocation = {
      pass: true, pendingBeforeRevoke, revokeResult, appliedAtRevoke, revoked: {
        snapshot: { authorized: revokedSnap.authorized, rowsCount: revokedSnap.rowsCount, rowsRevision: revokedSnap.rowsRevision, appliedLayouts: revokedSnap.appliedLayouts },
        dom: { events: revokedDom.events.length, rows: revokedDom.rows.length, railRows: revokedDom.railRows.length, ticks: revokedDom.ticks.length, layers: revokedDom.layerCount, canvas: revokedDom.canvasCount, svg: revokedDom.svgCount, rowIdLikeTextCount: revokedDom.rowIdLikeTextCount, eventRowTextCount: revokedDom.eventRowTextCount, status: revokedDom.status }
      },
      afterLag: { authorized: afterLagSnap.authorized, appliedLayouts: afterLagSnap.appliedLayouts, events: afterLagDom.events.length, rows: afterLagDom.rows.length },
      inputWhileRevoked: { appliedLayouts: inputSnap.appliedLayouts, events: inputWhileRevoked.events.length, rows: inputWhileRevoked.rows.length },
      restored: { authGeneration: grantedSnap.authGeneration, rowsRevision: grantedSnap.rowsRevision, transform: grantedSnap.transform, geometry: restored.record, previousSyntheticRevision: rows.length, status: restored.dom.status },
      note: 'Regrant in this lab re-baselines the fresh synthetic authorized fixture (no replay of earlier synthetic revision); old revoked DOM/content never reappears.'
    };
    check('no page errors in revocation', errorsOf(entry).length === 0, errorsOf(entry));
  } catch (error) {
    report.scenarios.revocation = { pass: false, error: String(error), logs: entry.logs };
    throw error;
  } finally { await entry.context.close(); }
}

async function scenarioResources() {
  const entry = await openLab('lag=180');
  const { page, cdp } = entry;
  try {
    await sleep(180);
    const baselineProbe = await probeSnapshot(page);
    const baselineDom = await readDom(page);
    const records = [];
    const box = await plotBox(page).catch(() => null);
    for (let cycle = 1; cycle <= MOUNT_CYCLES; cycle += 1) {
      await mountFresh(page);
      const mountedDom = await readDom(page);
      expect(mountedDom.events.length > 0 && mountedDom.rows.length > 0, 'mounted DOM has no events in resource cycle ' + cycle, { events: mountedDom.events.length });
      const plotBoxNow = await plotBox(page);
      // Trigger a pending delayed zoom layout, then unmount promptly so cleanup
      // must cancel both rAF/timer handles and the wheel listener.
      const beforeMount = await snapshot(page);
      await wheelAt(cdp, plotBoxNow.x + plotBoxNow.width * 0.5, plotBoxNow.y + plotBoxNow.height * 0.5, { deltaY: -60, modifiers: 2 });
      await page.waitForTimeout(8);
      await page.locator('[data-testid="mount-toggle"]').click();
      await page.waitForFunction(() => window.__renderLab.getSnapshot().mounted === false, null, { timeout: 3000 });
      await sleep(90);
      const probe = await probeSnapshot(page);
      const dom = await readDom(page);
      records.push({
        cycle,
        pendingZoomRequested: true,
        probe,
        domAfterUnmount: {
          events: dom.events.length, rows: dom.rows.length, railRows: dom.railRows.length, ticks: dom.ticks.length,
          canvas: dom.canvasCount, svg: dom.svgCount, layers: dom.layerCount, totalElements: dom.totalElements,
          rowIdLikeTextCount: dom.rowIdLikeTextCount, eventRowTextCount: dom.eventRowTextCount
        }
      });
      check('cycle ' + cycle + ' unmount leaves no event/row/rail/ticks DOM', dom.events.length === 0 && dom.rows.length === 0 && dom.railRows.length === 0 && dom.ticks.length === 0, records[records.length - 1].domAfterUnmount);
      check('cycle ' + cycle + ' unmount leaves no old event text', dom.rowIdLikeTextCount === 0 && dom.eventRowTextCount === 0, records[records.length - 1].domAfterUnmount);
    }
    await sleep(160);
    const finalProbe = await probeSnapshot(page);
    const finalDom = await readDom(page);
    const listenerDelta = {
      window: finalProbe.listeners.window - baselineProbe.listeners.window,
      document: finalProbe.listeners.document - baselineProbe.listeners.document,
      other: finalProbe.listeners.other - baselineProbe.listeners.other,
      total: finalProbe.listeners.activeTotal - baselineProbe.listeners.activeTotal
    };
    check('window/document/other listeners return to baseline after cycles', listenerDelta.window === 0 && listenerDelta.document === 0 && listenerDelta.other === 0, { baseline: baselineProbe.listeners, final: finalProbe.listeners, listenerDelta });
    check('no pending rAF after cycles', finalProbe.raf.pending === baselineProbe.raf.pending && finalProbe.raf.pending === 0, { baseline: baselineProbe.raf, final: finalProbe.raf });
    check('no pending timeout/interval after cycles', finalProbe.timers.timeoutsPending === 0 && finalProbe.timers.intervalsActive === baselineProbe.timers.intervalsActive, { baseline: baselineProbe.timers, final: finalProbe.timers });
    check('ResizeObserver disconnected and no active observers', finalProbe.observers.resize.active === 0 && finalProbe.observers.resize.constructed === MOUNT_CYCLES && finalProbe.observers.resize.disconnectCalls === MOUNT_CYCLES, { baseline: baselineProbe.observers.resize, final: finalProbe.observers.resize });
    check('no growth in non-app observer counts; ResizeObserver inactive after unmount', finalProbe.observers.intersection.active === baselineProbe.observers.intersection.active && finalProbe.observers.mutation.active === baselineProbe.observers.mutation.active && finalProbe.observers.performance.active === baselineProbe.observers.performance.active && finalProbe.observers.resize.active === 0, { baseline: baselineProbe.observers, final: finalProbe.observers });
    check('DOM element count returns to baseline after cycles', finalDom.totalElements === baselineDom.totalElements && finalDom.events.length === 0 && finalDom.rows.length === 0, { baselineElements: baselineDom.totalElements, finalElements: finalDom.totalElements });
    check('timers/rAF were actually exercised by pending zoom during cycles', finalProbe.timers.timeoutsScheduled >= MOUNT_CYCLES && finalProbe.raf.requested >= MOUNT_CYCLES, { timeoutsScheduled: finalProbe.timers.timeoutsScheduled, rafRequested: finalProbe.raf.requested });
    const growth = records.map((record) => ({
      cycle: record.cycle, listeners: record.probe.listeners.activeTotal,
      windowListeners: record.probe.listeners.window, otherListeners: record.probe.listeners.other,
      rafPending: record.probe.raf.pending, timeoutsPending: record.probe.timers.timeoutsPending,
      intervalsActive: record.probe.timers.intervalsActive, resizeActive: record.probe.observers.resize.active,
      totalElements: record.domAfterUnmount.totalElements, events: record.domAfterUnmount.events
    }));
    report.scenarios.resourcesMountUnmount = {
      pass: true, cycles: MOUNT_CYCLES, protocol: 'each cycle: real mouse click mount -> one pending delayed ctrl+wheel zoom -> real mouse click unmount -> wait 90ms -> probe snapshot',
      baseline: { probe: baselineProbe, domElements: baselineDom.totalElements, placeholder: baselineDom.bodyText.slice(0, 80) },
      final: { probe: finalProbe, domElements: finalDom.totalElements },
      listenerDelta, perCycle: records, growth
    };
    check('no page errors in resources', errorsOf(entry).length === 0, errorsOf(entry));
  } catch (error) {
    report.scenarios.resourcesMountUnmount = { pass: false, error: String(error), logs: entry.logs };
    throw error;
  } finally { await entry.context.close(); }
}

async function scenarioReducedMotionAndKeyboard() {
  const entry = await openLab('', { reducedMotion: 'reduce' });
  const { page, cdp } = entry;
  try {
    let rows = createFixture(500);
    await mountFresh(page);
    await page.waitForFunction(() => window.__renderLab.getSnapshot().motionMode === 'reduced', null, { timeout: 3000 });
    let snap = await snapshot(page);
    check('reduced-motion preference is observed', snap.motionMode === 'reduced' && snap.reducedMotion === true, { motionMode: snap.motionMode });
    const box = await plotBox(page);
    await wheelAt(cdp, box.x + box.width * 0.5, box.y + box.height * 0.6, { deltaX: 1300 });
    await waitApplied(page, snap.appliedLayouts);
    snap = await snapshot(page);
    let dom = await readDom(page);
    check('reduced-motion DOM exposes reduced attribute', dom.motionAttr === 'reduced', dom.motionAttr);
    check('reduced-motion CSS disables animation/transition', dom.firstEventComputed?.animationName === 'none' && dom.firstEventComputed?.transitionDuration === '0s', dom.firstEventComputed);
    const initialGeometry = await geometryCheck(page, rows, 'reduced-motion keyboard scenario initial view');
    // Keyboard row navigation: real focus + ArrowDown.
    const gate = visibleGate(dom, snap.plotWidth, snap.bodyHeight);
    check('visible gate for keyboard navigation', !!gate, { events: dom.events.map((e) => e.key) });
    await page.locator('[data-event-key="' + gate.key + '"]').focus();
    const tickDay = gate.startDay;
    const tickBefore = dom.ticks.find((tick) => tick.day === tickDay);
    const beforePlus = snap.appliedLayouts;
    await page.keyboard.press('+');
    await waitApplied(page, beforePlus, 1, 70);
    let afterZoom = await snapshot(page);
    // Reliable wait: appliedLayouts before keypress was captured from snap.
    const factorIn = Math.exp(0.35);
    const expectedIn = expectedZoom(snap.transform, factorIn, tickBefore.x, snap.plotWidth);
    check('keyboard "+" zoom updates transform per independent expectation', transformClose(afterZoom.transform, expectedIn), { expected: expectedIn, observed: afterZoom.transform });
    dom = await readDom(page);
    const tickAfterIn = dom.ticks.find((tick) => tick.day === tickDay);
    check('keyboard "+" keeps date anchor at focused start date', !!tickAfterIn && Math.abs(tickAfterIn.x - tickBefore.x) <= 0.75, { before: tickBefore.x, after: tickAfterIn?.x, day: tickDay });
    const geometryAfterZoom = await geometryCheck(page, rows, 'reduced-motion keyboard "+" zoom geometry vs oracle');
    // Keyboard zoom out "-".
    const beforeMinus = afterZoom.appliedLayouts;
    await page.keyboard.press('-');
    await waitApplied(page, beforeMinus);
    await page.waitForTimeout(60);
    const afterMinus = await snapshot(page);
    const expectedOut = expectedZoom(expectedIn, Math.exp(-0.35), tickBefore.x, snap.plotWidth);
    check('keyboard "-" zoom updates transform per independent expectation', transformClose(afterMinus.transform, expectedOut), { expected: expectedOut, observed: afterMinus.transform });
    const geometryAfterMinus = await geometryCheck(page, rows, 'reduced-motion keyboard "-" geometry vs oracle');
    // ArrowDown moves focus to the next row and keeps it mounted/focusable.
    const focusedRowBefore = gate.rowId;
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(100);
    const afterArrow = await snapshot(page);
    const arrowDom = await readDom(page);
    const arrowFocused = arrowDom.events.find((event) => event.focused);
    check('ArrowDown moves real DOM focus to next row event', !!arrowFocused && arrowFocused.rowId !== focusedRowBefore && afterArrow.focusedKey === arrowFocused.key, { before: focusedRowBefore, after: arrowFocused, snapshotKey: afterArrow.focusedKey });
    check('ArrowDown keeps focused element mounted in window', arrowDom.rows.some((row) => row.rowId === arrowFocused.rowId), { row: arrowFocused.rowId });
    const geometryAfterArrow = await geometryCheck(page, rows, 'reduced-motion after keyboard ArrowDown geometry vs oracle');
    const beforePage = afterArrow.appliedLayouts;
    await page.keyboard.press('PageDown');
    await waitApplied(page, beforePage, 1, 60);
    const geometryAfterPage = await geometryCheck(page, rows, 'reduced-motion after keyboard PageDown geometry vs oracle');
    // Real mouse click on reschedule button: reduced-motion arrival stays static.
    const beforeReschedule = await snapshot(page);
    await page.locator('[data-testid="reschedule-wave-defer"]').click();
    await page.waitForFunction((b) => {
      const s = window.__renderLab.getSnapshot();
      return s.rowsRevision === 1 && s.appliedLayouts > b;
    }, beforeReschedule.appliedLayouts, { timeout: 5000 });
    await page.waitForTimeout(45);
    rows = applyRescheduleCommand(rows, 'wave-defer');
    const reducedArrival = await page.evaluate(() => {
      const arrived = document.querySelector('.event-arrival');
      return arrived ? { key: arrived.getAttribute('data-event-key'), animationName: getComputedStyle(arrived).animationName, transitionDuration: getComputedStyle(arrived).transitionDuration, runningAnimations: document.getAnimations().length, motionAttr: document.querySelector('.lab-frame')?.getAttribute('data-motion') } : null;
    });
    check('reduced-motion arrival class exists but animation is suppressed', !!reducedArrival && reducedArrival.animationName === 'none' && reducedArrival.runningAnimations === 0, reducedArrival);
    const geometryReducedReschedule = await geometryCheck(page, rows, 'reduced-motion mouse-click reschedule A geometry vs oracle');
    const reducedStatus = (await readDom(page)).status;
    check('reduced-motion reschedule announced', /合成改期/.test(reducedStatus), reducedStatus);

    // Full-motion control page: same reschedule gets the arrival animation.
    const full = await openLab('');
    try {
      await mountFresh(full.page);
      const fullBox = await plotBox(full.page);
      const fullBeforePan = await snapshot(full.page);
      await wheelAt(full.cdp, fullBox.x + fullBox.width * 0.5, fullBox.y + fullBox.height * 0.6, { deltaX: 1300 });
      await waitApplied(full.page, fullBeforePan.appliedLayouts, 1, 50);
      await full.page.waitForTimeout(40);
      const fullBefore = await snapshot(full.page);
      await full.page.locator('[data-testid="reschedule-wave-defer"]').click();
      await full.page.waitForFunction((b) => {
        const s = window.__renderLab.getSnapshot();
        return s.rowsRevision === 1 && s.appliedLayouts > b;
      }, fullBefore.appliedLayouts, { timeout: 5000 });
      await full.page.waitForTimeout(40);
      const fullArrival = await full.page.evaluate(() => {
        const arrived = document.querySelector('.event-arrival');
        return arrived ? { key: arrived.getAttribute('data-event-key'), animationName: getComputedStyle(arrived).animationName, runningAnimations: document.getAnimations().length, motionAttr: document.querySelector('.lab-frame')?.getAttribute('data-motion') } : null;
      });
      check('full-motion control gets arrival animation', !!fullArrival && fullArrival.animationName === 'lab-arrival' && fullArrival.motionAttr === 'full', fullArrival);
      const fullGeometry = await geometryCheck(full.page, applyRescheduleCommand(createFixture(500), 'wave-defer'), 'full-motion control reschedule geometry vs oracle');
      report.scenarios.motionComparison = {
        pass: true, reduced: { motionMode: snap.motionMode, firstEventComputed: dom.firstEventComputed, arrival: reducedArrival },
        full: { motionMode: 'full', arrival: fullArrival, geometryPass: fullGeometry.record.pass },
        note: 'Only the lab arrival highlight animation is compared; full Atlas attention/3.6s animation acceptance (A01-A06) is not implemented by this slice.'
      };
      check('no page errors in full-motion control', errorsOf(full).length === 0, errorsOf(full));
    } finally { await full.context.close(); }

    report.scenarios.reducedMotionKeyboard = {
      pass: true,
      initial: { geometryPass: initialGeometry.record.pass, motionMode: snap.motionMode, firstEventComputed: dom.firstEventComputed },
      keyboardZoom: {
        gateKey: gate.key, anchorDay: tickDay, tickBeforeX: tickBefore.x, tickAfterInX: tickAfterIn.x,
        expectedIn: { pxPerDay: expectedIn.pxPerDay, scrollX: expectedIn.scrollX }, observedIn: afterZoom.transform,
        expectedOut: { pxPerDay: expectedOut.pxPerDay, scrollX: expectedOut.scrollX }, observedOut: afterMinus.transform,
        geometryInPass: geometryAfterZoom.record.pass, geometryOutPass: geometryAfterMinus.record.pass
      },
      arrowDown: { beforeRow: focusedRowBefore, focused: arrowFocused, geometryPass: geometryAfterArrow.record.pass },
      pageDown: { geometryPass: geometryAfterPage.record.pass },
      reducedReschedule: { arrival: reducedArrival, geometryPass: geometryReducedReschedule.record.pass, status: reducedStatus },
      geometryCounts: {
        initialMountedRows: initialGeometry.record.mountedRows, initialMountedEvents: initialGeometry.record.mountedEvents,
        afterArrowMountedRows: geometryAfterArrow.record.mountedRows, afterPageMountedRows: geometryAfterPage.record.mountedRows
      }
    };
    check('no page errors in reducedMotionKeyboard', errorsOf(entry).length === 0, errorsOf(entry));
  } catch (error) {
    report.scenarios.reducedMotionKeyboard = { ...(report.scenarios.reducedMotionKeyboard || {}), pass: false, error: String(error), logs: entry.logs };
    throw error;
  } finally { await entry.context.close(); }
}

async function readCdpMetrics(cdp) {
  const { metrics } = await cdp.send('Performance.getMetrics');
  const result = {};
  for (const metric of metrics) result[metric.name] = metric.value;
  const counters = await cdp.send('Memory.getDOMCounters');
  return { performance: result, domCounters: counters };
}
function diffMetrics(before, after) {
  const delta = {};
  for (const key of Object.keys(after.performance)) {
    if (typeof after.performance[key] === 'number' && typeof before.performance[key] === 'number') {
      delta[key] = after.performance[key] - before.performance[key];
    }
  }
  return delta;
}

async function measureInteraction(page, cdp, kind, runIndex) {
  const cdpPerf = await page.context().newCDPSession(page);
  await cdpPerf.send('Performance.enable');
  await page.evaluate(() => window.__labProbe.resetMeasurement());
  const before = await readCdpMetrics(cdpPerf);
  await page.evaluate(() => window.__labProbe.startFrames());
  const box = await plotBox(page);
  const cx = box.x + box.width * 0.55;
  const cy = box.y + box.height * 0.55;
  const steps = [];
  const deltas = [90, 140, 180, 120, 220, 160];
  for (let i = 0; i < 36; i += 1) {
    const deltaY = deltas[i % deltas.length];
    await wheelAt(cdp, cx, cy, { deltaY });
    steps.push({ type: 'wheel', deltaY });
    await sleep(12);
    if (i % 6 === 2) {
      const zoomDelta = i % 12 === 2 ? -70 : 55;
      await wheelAt(cdp, cx, cy, { deltaY: zoomDelta, modifiers: 2 });
      steps.push({ type: 'ctrl-wheel', deltaY: zoomDelta });
      await sleep(22);
    }
  }
  await sleep(90);
  const frames = await page.evaluate(() => window.__labProbe.stopFrames());
  const longTasks = await page.evaluate(() => window.__labProbe.getLongTasks());
  const after = await readCdpMetrics(cdpPerf);
  const snap = await snapshot(page);
  const geometry = await geometryCheck(page, createFixture(500), kind + ' run ' + runIndex + ' final geometry vs oracle');
  const probe = await probeSnapshot(page);
  const intervals = frames.intervals.slice();
  const sorted = intervals.slice().sort((a, b) => a - b);
  const stats = {
    intervalCount: intervals.length,
    minMs: round(sorted[0], 4), maxMs: round(sorted[sorted.length - 1], 4),
    meanMs: round(intervals.reduce((sum, value) => sum + value, 0) / Math.max(1, intervals.length), 4),
    p50Ms: round(sorted[Math.floor((sorted.length - 1) * 0.5)] ?? 0, 4),
    p95Ms: round(sorted[Math.floor((sorted.length - 1) * 0.95)] ?? 0, 4),
    over50msCount: intervals.filter((value) => value > 50).length,
    over100msCount: intervals.filter((value) => value > 100).length
  };
  const relevantDelta = {};
  for (const key of ['TaskDuration', 'ScriptDuration', 'LayoutDuration', 'RecalcStyleDuration', 'LayoutCount', 'RecalcStyleCount', 'JSHeapUsedSize', 'Nodes', 'Documents', 'Frames']) {
    if (key in before.performance || key in after.performance) relevantDelta[key] = round((after.performance[key] ?? 0) - (before.performance[key] ?? 0), 4);
  }
  await cdpPerf.detach();
  return {
    kind, runIndex,
    frames: {
      count: frames.count, durationMs: round(frames.durationMs, 3),
      intervalsRawMs: intervals, timestampsRawMs: frames.timestamps,
      stats,
      note: 'rAF timestamps recorded during this scripted interaction window only; raw intervals are descriptive, not a product SLA or renderer ranking.'
    },
    longTasks: { supported: probe.longTaskSupported, entries: longTasks.map((entry) => ({ name: entry.name, startTime: round(entry.startTime, 3), duration: round(entry.duration, 3) })) },
    cdpMetrics: { before, after, relevantDelta, allDeltas: diffMetrics(before, after) },
    finalSnapshot: { transform: snap.transform, appliedLayouts: snap.appliedLayouts, rowsRevision: snap.rowsRevision, rowsCount: snap.rowsCount },
    finalGeometry: geometry.record,
    probe: { raf: probe.raf, timers: probe.timers, observers: probe.observers, listeners: probe.listeners },
    scriptSteps: steps.length,
    gpu: 'NOT MEASURED (headless Chrome; no GPU trace recorded)',
    cpuPercent: 'NOT MEASURED (CDP renderer TaskDuration/ScriptDuration deltas recorded; no OS CPU% sampling)',
    osRss: 'NOT MEASURED (CDP JSHeapUsedSize recorded; no OS RSS sampling)'
  };
}

async function scenarioMeasurements() {
  const runs = [];
  let logsAll = [];
  for (let i = 1; i <= COLD_RUNS; i += 1) {
    const entry = await openLab('');
    try {
      await mountFresh(entry.page);
      await sleep(70);
      const result = await measureInteraction(entry.page, entry.cdp, 'cold', i);
      runs.push(result);
      logsAll = logsAll.concat(errorsOf(entry));
    } finally { await entry.context.close(); }
  }
  const warmEntry = await openLab('');
  try {
    for (let i = 1; i <= WARM_RUNS; i += 1) {
      await mountFresh(warmEntry.page);
      await sleep(70);
      const result = await measureInteraction(warmEntry.page, warmEntry.cdp, 'warm', i);
      runs.push(result);
      await warmEntry.page.locator('[data-testid="mount-toggle"]').click();
      await warmEntry.page.waitForFunction(() => window.__renderLab.getSnapshot().mounted === false, null, { timeout: 3000 });
      await sleep(90);
      logsAll = logsAll.concat(errorsOf(warmEntry));
    }
  } finally { await warmEntry.context.close(); }
  check('no page errors during raw measurement runs', logsAll.length === 0, logsAll);
  report.scenarios.rawMeasurements = {
    pass: runs.every((run) => run.finalGeometry.pass),
    protocol: {
      cold: 'fresh browser context + fresh page + first mount; ' + COLD_RUNS + ' runs',
      warm: 'same page after unmount/remount cycle; ' + WARM_RUNS + ' runs',
      script: 'real CDP mouseWheel over plot: 36 vertical pixel wheel steps (deltas 90/140/180/120/220/160px, 12ms spacing) + 6 ctrl+wheel zoom candidate steps (-70/+55 alternating at i%6==2, 22ms spacing); rAF probe spans the scripted loop + 90ms tail',
      thresholds: 'None. No SLA, FPS target, budget P2 threshold, or renderer winner is asserted.',
      caveats: ['Headless Chrome rAF cadence and machine scheduling affect raw intervals.', 'longtask entries only appear for >50ms main-thread tasks when supported by the browser.', 'CDP Performance metrics are renderer main-thread counters/heap gauges, not OS CPU% or RSS.', 'GPU/VRAM/layout invalidation scope not measured.']
    },
    runs
  };
}

// ---- execute ---------------------------------------------------------------
const scenarioList = [
  ['geometry500', scenarioGeometryAndInputs],
  ['variant498', scenarioVariant498],
  ['zoomAnchorMouse', scenarioZoomAnchorMouse],
  ['rescheduleDuringZoom', scenarioRescheduleDuringZoom],
  ['rapidReverseZoom', () => scenarioRapidReverseZoomFault('')],
  ['mutationStartClip', async () => {
    // Fault start-clip is detected directly on geometry (no reverse zoom needed).
    const entry = await openLab('fault=start-clip');
    const { page, cdp } = entry;
    try {
      const rows = createFixture(500);
      await mountFresh(page);
      const box = await plotBox(page);
      const before = await snapshot(page);
      await wheelAt(cdp, box.x + box.width * 0.5, box.y + box.height * 0.65, { deltaX: 1300 });
      await waitApplied(page, before.appliedLayouts);
      const geometry = await geometryCheck(page, rows, 'MUTATION fault=start-clip after horizontal pan', { expectPass: false });
      const record = {
        expectedToFail: true,
        detected: geometry.record.pass === false,
        mutation: 'fault=start-clip: window filter checks only event start-point x in [0,plotWidth); intervals that began left of the viewport are omitted.',
        geometryPass: geometry.record.pass,
        expectedStats: geometry.record.expectedStats,
        mountedRows: geometry.record.mountedRows, mountedEvents: geometry.record.mountedEvents,
        missingRequiredCount: geometry.record.missingRequiredCount,
        missingLong: geometry.record.missingLong,
        mismatchCount: geometry.record.mismatchCount,
        firstMissing: geometry.record.missingRequired.slice(0, 12),
        comparison: 'normal implementation at the same transform retains all required long intervals (see geometry500 after horizontal pan / zoomAnchorMouse steps).'
      };
      report.scenarios['mutation-start-clip'] = record;
      check('mutation start-clip is detected: long intervals missing', record.detected && record.missingLong.length > 0, { missingLongCount: record.missingLong.length, missingRequiredCount: record.missingRequiredCount });
      check('no page errors in mutation start-clip', errorsOf(entry).length === 0, errorsOf(entry));
    } catch (error) {
      report.scenarios['mutation-start-clip'] = { ...(report.scenarios['mutation-start-clip'] || {}), pass: false, error: String(error), logs: entry.logs };
      throw error;
    } finally { await entry.context.close(); }
  }],
  ['mutationStaleLayout', () => scenarioRapidReverseZoomFault('stale-layout')],
  ['revocation', scenarioRevocation],
  ['resourcesMountUnmount', scenarioResources],
  ['reducedMotionKeyboard', scenarioReducedMotionAndKeyboard],
  ['rawMeasurements', scenarioMeasurements]
];

const only = argValue('--only', '');
for (const [name, run] of scenarioList) {
  if (only && !only.split(',').includes(name)) continue;
  const started = Date.now();
  try {
    await run();
    if (report.scenarios[name] && report.scenarios[name].pass === undefined && !name.startsWith('mutation')) report.scenarios[name].pass = true;
    console.log('[render-lab] PASS', name, (Date.now() - started) + 'ms');
  } catch (error) {
    console.error('[render-lab] FAIL', name, String(error), '\n' + (error?.stack || ''));
    report.scenarios[name] = { ...(report.scenarios[name] || {}), pass: false, error: String(error), stack: error?.stack ?? null };
  }
}

report.finishedAt = new Date().toISOString();
report.summary = {
  scenarioCount: Object.keys(report.scenarios).length,
  scenarioPass: Object.entries(report.scenarios).filter(([, value]) => value && value.pass === true).map(([key]) => key),
  scenarioFail: Object.entries(report.scenarios).filter(([, value]) => value && value.pass === false).map(([key]) => key),
  checkCount: report.checks.length,
  checkFailed: report.checks.filter((item) => !item.pass).map((item) => item.name),
  failures: report.failures
};
report.ok = report.failures.length === 0 && Object.values(report.scenarios).every((scenario) => scenario && (scenario.pass !== false) && (scenario.pass === true || scenario.expectedToFail === true));

await mkdir(path.dirname(outPath), { recursive: true });
await writeFile(outPath, JSON.stringify(report, null, 2), 'utf8');
console.log('[render-lab] wrote', outPath, '(' + (JSON.stringify(report).length) + ' bytes serialized)');
console.log('[render-lab] ok=' + report.ok, 'checks=' + report.checks.length, 'failures=' + report.failures.length, 'scenarioPass=' + report.summary.scenarioPass.join(','));
await browser.close();
await new Promise((resolve) => server.close(resolve));
if (!report.ok) process.exitCode = 1;
