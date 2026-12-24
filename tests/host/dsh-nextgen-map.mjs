// A real installed DSH Web instance, isolated trial profile and SQLite.
// Observe rendered output, pointer positions and the admitted API only.
// Run after pnpm build. Set WORKNERVE_MAP_RECORD=1 to keep a WebM as well.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';
import { migrationJourney } from './nextgen-journey.mjs';

const selected = process.argv.slice(2).filter(flag => flag !== '--');
for (const flag of selected) assert.ok(['--regression', '--viewport', '--journey', '--signals', '--reading', '--shared', '--history', '--personal', '--activity', '--calendar', '--subscription', '--source', '--audit', '--recovery', '--rollover'].includes(flag),
  'Unknown map exercise ' + flag + '. Choose --regression, --viewport, --journey, --signals, --reading, --shared, --history, --personal, --activity, --calendar, --subscription, --source, --audit, --recovery or --rollover.');
const root = fileURLToPath(new URL('../../', import.meta.url));
const desktop = process.env.WORKNERVE_DSH_DESKTOP_ROOT;
assert.ok(process.platform === 'win32' && desktop && existsSync(join(desktop, 'DeepSeek Harness.exe')),
  'Set WORKNERVE_DSH_DESKTOP_ROOT to an approved Windows DSH installation');
const dir = join(root, '.nx', 'map');
await mkdir(dir, { recursive: true });
const scratch = await mkdtemp(join(root, '.nx', 'map-run-'));
let state = join(scratch, 'state');
let db = join(state, 'map.sqlite');
const record = process.env.WORKNERVE_MAP_RECORD === '1';
const evidence = { started: new Date().toISOString(), screenshots: [], positions: [], events: [], errors: [] };
let child, exited, browser, page;
function start(live = false, rollover = false, launcher = 'scripts/trial-dsh-workbench.mjs', audit = false) {
  const env = { ...process.env, WORKNERVE_DSH_NEXTGEN_DB: db, WORKNERVE_DSH_WORKBENCH_TRACE: '1' };
  delete env.WORKNERVE_DSH_WORKBENCH_MODE;
  delete env.WORKNERVE_DSH_WORKBENCH_DB;
  child = spawn(process.execPath, [launcher, '--state', state, ...(live ? ['--live-r101'] : []),
    ...(rollover ? ['--rollover'] : []), ...(audit ? ['--audit', 'cedar'] : [])],
    { env, cwd: root, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  exited = new Promise(resolve => child.once('close', resolve));
  child.stderr.resume();
  return new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(Error('DSH trial startup timed out')), 45_000);
    child.stdout.setEncoding('utf8').on('data', data => {
      output += data;
      const url = output.match(/^WorkNerve 试用 URL:\s*(http:\/\/127\.0\.0\.1:\d+\S*)/m)?.[1];
      if (url) { clearTimeout(timer); resolve(url); }
    });
    child.once('exit', code => { clearTimeout(timer); reject(Error('DSH trial ended ' + code)); });
  });
}
async function stop() {
  if (!child) return;
  if (child.exitCode === null && !child.signalCode) child.stdin.write('q\n');
  const code = await Promise.race([exited, delay(15_000, 'timeout', { ref: false })]);
  if (code === 'timeout') child.kill();
  child = undefined;
  assert.equal(code, 0, 'trial shutdown');
}
const app = () => page.locator('[data-mp-app]');
const button = name => page.getByRole('button', { name, exact: true });
const attr = (name, key) => app().locator('[data-' + name + '="' + key + '"]');
const point = async el => {
  const box = await el.boundingBox();
  assert.ok(box, 'missing hit target ' + el);
  return [Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2)];
};
const read = () => app().evaluate(el => {
  const { depth, center, scroll, timeScale, target, focus, task } = el.dataset;
  return { z: +depth, x: +center, y: +scroll, time: +timeScale, target, focus, task };
});
const assertRestored = async (before, label) => {
  const after = await read();
  for (const key of ['x', 'y', 'z', 'time']) {
    assert.ok(Math.abs(before[key] - after[key]) < .00001, label + ' ' + key + ' ' + JSON.stringify({ before, after }));
  }
  for (const key of ['target', 'focus', 'task']) assert.equal(after[key], before[key], label + ' ' + key);
};
async function snap(name) {
  await delay(160);
  await page.screenshot({ path: join(dir, name + '.png') });
  evidence.screenshots.push(name);
}
async function enter(url, size, options = {}) {
  const { exerciseDay = true, ...context } = options;
  page = await browser.newPage({ locale: 'zh-CN', viewport: size, ...context });
  // Reproducible 12/16 synthetic case. The viewport and rollover exercises
  // separately cover the device clock and the source business-day clock.
  // Install before navigation even for the live-start clock. Swapping timer
  // APIs after the SSE watch starts strands its native liveness timeout.
  if (exerciseDay) await page.clock.setFixedTime(new Date('2026-12-16T07:00:00Z'));
  else await page.clock.install();
  page.setDefaultTimeout(6500);
  const error = msg => evidence.errors.push(String(msg).replaceAll(/https?:\/\/\S+/gu, '[address]').slice(0, 200));
  page.on('pageerror', error);
  page.on('console', msg => {
    if (['error', 'warning'].includes(msg.type()) && !/Failed to load resource:.*403/.test(msg.text())) error(msg.text());
  });
  // On a fresh trial profile the host can show its preview notice after
  // the plugin opens. Let Playwright catch that specific interruption.
  await page.addLocatorHandler(page.getByText('预览版说明', { exact: true }), async () => {
    await page.getByRole('button', { name: '继续', exact: true }).click();
  }, { times: 1 });
  await page.goto(url, { timeout: 25000, waitUntil: 'domcontentloaded' });
  if (size.width <= 600) {
    const sidebar = button('打开侧边栏'), entry = button('需求动态');
    await entry.or(sidebar).first().waitFor();
    if (!await entry.isVisible()) await sidebar.tap();
    await entry.tap();
  } else await button('需求动态').click();
  await app().waitFor({ timeout: 18000 });
  await page.mouse.move(5, 7);
  await delay(300);
}
async function go(id, type = 'label') {
  await attr(type, id).click();
  await delay(465);
  assert.equal((await read()).target, id, 'go ' + id);
}
const key = async name => { await page.keyboard.press(name); await delay(440); };
const close = async () => { await page.keyboard.press('Escape'); await delay(120); };
const wheel = async ([x, y], delta, count = 1, modifier) => {
  await page.mouse.move(x, y);
  if (modifier) await page.keyboard.down(modifier);
  for (let i = 0; i < count; i++) { await page.mouse.wheel(0, delta); await delay(74); }
  if (modifier) await page.keyboard.up(modifier);
  await delay(265);
};
// The unscheduled work in R-106 follows the nearer assignments. Reach it
// with a real camera scroll, independent of the current height and density.
async function reveal106() {
  const center = await point(app().locator('[data-plane]'));
  const travel = (await point(attr('label', 'R-106')))[1] - center[1];
  await wheel(center, travel);
  await expect(attr('current', 'R-106')).toBeInViewport({ ratio: .99 });
  await expect(attr('pin', 'PH-106-1')).toBeInViewport({ ratio: .95 });
  const row = app().locator('.wn-entry').filter({ has: page.locator('[data-current="R-106"]') });
  assert.ok(Math.abs((await point(row))[1] - (await point(attr('pin', 'PH-106-1')))[1]) <= 2);
  return () => wheel(center, -travel);
}

async function checkIndex(count) {
  const index = app().locator('.wn-index-list');
  await expect(index.locator('[data-current]')).toHaveCount(count);
  await expect(attr('mine-task','T-104-4-1')).toBeInViewport({ ratio: .99 });
  await expect(attr('mine-task','T-101-2-1')).toBeInViewport({ ratio: .99 });
  for (const [id, phase] of [['R-101','PH-101-2'], ['R-104','PH-104-4']]) {
    const title = attr('current', id);
    const row = app().locator('.wn-entry').filter({ has: page.locator('[data-current="' + id + '"]') });
    await expect(title).toBeInViewport({ ratio: .99 });
    assert.ok(Math.abs((await point(row))[1] - (await point(attr('pin', phase)))[1]) <= 2);
  }
  const home = await read();
  const restore = await reveal106();
  await restore();
  await assertRestored(home, 'index scroll round trip');
  await app().locator('.wn-all').click();
  const all = page.getByRole('dialog', { name: '需求索引' });
  await expect(all.locator('[data-current]')).toHaveCount(count);
  await expect(all.locator('[data-current="R-116"]')).toBeVisible();
  await close();
  await expect(attr('spot', 'DOC-101-DESIGN')).toBeVisible();
  const board = await app().locator('[data-plane]').boundingBox();
  const [x] = await point(attr('date', '2026-12-16'));
  assert.ok(Math.abs((x - board.x) / board.width - .5) < .01);
  assert.ok(+((await read()).z) > .6);
}
async function readDesign(type) {
  const before = await read();
  await attr(type, 'DOC-101-DESIGN').click();
  const doc = app().locator('[data-mp-inspector=document]');
  await expect(doc).toContainText('发布检查清单设计文档');
  await expect(doc).toContainText('回退演练分组');
  await expect(doc).toContainText('前置任务');
  await expect(doc).toContainText('规划观测 Agent');
  await expect(doc).toContainText('v1.2');
  await assertRestored(before, 'read in place');
  if (type === 'spot') await snap('02-design');
  await close();
  await assertRestored(before, 'close');
}
async function measureZoom() {
  const before = await read(), pin = attr('pin', 'PH-106-1');
  const original = await point(pin);
  const samples = page.evaluate(() => new Promise(resolve => {
    const values = [], inputs = [], long = [];
    const observer = new PerformanceObserver(list => long.push(...list.getEntries().map(e => e.duration)));
    observer.observe({ type: 'longtask' });
    const el = document.querySelector('[data-mp-app]');
    const start = performance.now();
    const wheel = () => inputs.push(performance.now());
    el.addEventListener('wheel', wheel, true);
    const sample = () => {
      const pin = el.querySelector('[data-pin="PH-106-1"]')?.getBoundingClientRect();
      const now = performance.now();
      values.push({ now, z: +el.dataset.depth, focus: el.dataset.focus,
        x: pin && pin.x + pin.width / 2, y: pin && pin.y + pin.height / 2 });
      if (now - start < 1300) requestAnimationFrame(sample);
      else { observer.disconnect(); el.removeEventListener('wheel', wheel, true); resolve({ values, inputs, long }); }
    };
    sample();
  }));
  await delay(78);
  await wheel(original, -35, 3, 'Control');
  const { values, inputs, long } = await samples;
  const frames = values.slice(1).map((f, i) => f.now - values[i].now).sort((a, b) => a - b);
  const changing = values.filter(o => o.z > before.z + .001);
  const drift = Math.max(...changing.map(o => Math.hypot(o.x - original[0], o.y - original[1])));
  assert.ok(changing.length > 5 && new Set(changing.map(f => f.z)).size > 5);
  assert.ok(changing.every(o => !o.focus), JSON.stringify({ before, original, first: changing[0],
    wrong: changing.find(o => o.focus), after: await read() }));
  const settled = changing.at(-1);
  assert.ok(Number.isFinite(drift) && changing.slice(-5).every(o =>
    o.z === settled.z && Math.hypot(o.x - settled.x, o.y - settled.y) < 1.5), 'stage did not settle');
  assert.equal((await read()).target, before.target);
  assert.ok(drift < 2, 'zoom stays on the indicated milestone');
  evidence.motion = { frames: frames.length, unique: new Set(changing.map(f => f.z)).size, drift,
    firstResponseMs: changing[0].now - inputs[0], medianMs: frames[Math.floor(.5 * frames.length)],
    p95Ms: frames[Math.floor(.95 * frames.length)], long, values };
  await snap('05-zoom');
  await wheel(original, 35, 3, 'Control');
  await assertRestored(before, 'reverse wheel');
}

async function touch() {
  const before = await read();
  const [x, y] = await point(attr('pin', 'PH-101-2'));
  const client = await page.context().newCDPSession(page);
  const send = (type, distance) => client.send('Input.dispatchTouchEvent', {
    type, touchPoints: distance ? [{ x: x - distance, y, id: 1 }, { x: x + distance, y, id: 2 }] : []
  });
  await send('touchStart', 27);
  for (const size of [32, 40, 52, 65, 79]) { await send('touchMove', size); await delay(32); }
  await send('touchEnd', 0);
  await delay(350);
  const after = await read();
  assert.equal(after.target, before.target);
  assert.ok(after.z * after.time > before.z * before.time * 2);
  await snap('16-pinch');
  await key('Home');
  await assertRestored(before, 'after pinch');
  await client.detach();
}

async function regression() {
  const url = await start();
  const origin = new URL(url).origin;
  const size = { width: 1440, height: 900 };
  await enter(url, size, record ? { recordVideo: { dir, size } } : {});
  const snapshot = async () => (await (await page.request.get(origin + '/__worknerve_next/workspace')).json()).snapshot;
  const v1 = await snapshot(), n = v1.stats;
  assert.equal(v1.version, 1);
  await expect(app()).toHaveAttribute('data-digest', v1.digest);
  for (const k of ['requirements', 'documents', 'people', 'systems', 'events', 'edges', 'agentActivities', 'evidence']) {
    assert.equal(n[k], v1[k].length);
  }
  assert.equal(n.phases, v1.requirements.flatMap(r => r.phases).length);
  assert.equal(n.tasks, v1.requirements.flatMap(r => r.phases).flatMap(p => p.tasks).length);
  evidence.v1 = n;
  const home = await read();
  await checkIndex(n.activeRequirements);
  await snap('01-now');
  await readDesign('spot');
  await readDesign('shortcut');
  await key('0');
  assert.ok((await read()).z < home.z * .6);
  await expect(app().locator('[data-map-req]')).toHaveCount(n.activeRequirements);
  await snap('03-whole');
  const overviewTitle = attr('map-req','R-101');
  const beforeHover = await point(overviewTitle);
  await overviewTitle.hover();
  await expect(attr('shortcut','DOC-101-DESIGN')).toHaveCSS('opacity', '1');
  assert.deepEqual(await point(overviewTitle), beforeHover, 'shortcut does not move its requirement');
  await readDesign('shortcut');
  await attr('spot', 'DOC-101-DESIGN').click();
  await button('保留在地图').click();
  await close();
  await key('Escape');
  await assertRestored(home, 'global');
  await attr('spot', 'DOC-101-DESIGN').click();
  await button('恢复自动').click();
  await expect(app().locator('.wn-spot-reason')).toContainText('前置任务');
  await close();

  // Calendar resolution and spatial depth have different anchors.
  const date = await point(attr('date', '2026-12-18'));
  await wheel(date, -180, 2);
  const timed = await read();
  assert.ok(timed.time > home.time);
  assert.equal(timed.z, home.z);
  assert.equal(timed.target, home.target);
  assert.ok(Math.abs((await point(attr('date', '2026-12-18')))[0] - date[0]) <= 1);
  await wheel(date, 180, 2);
  await assertRestored(home, 'reverse ruler');
  const restoreIndex = await reveal106();
  const scrolled = await read();
  const label = await point(attr('label', 'R-106'));
  await wheel(label, -65, 2, 'Alt');
  const dense = await read();
  assert.ok(dense.z > home.z);
  assert.ok(Math.abs(dense.time * dense.z - home.time * home.z) < .0001);
  assert.equal(dense.target, home.target);
  await wheel(label, 65, 2, 'Alt');
  await assertRestored(scrolled, 'reverse density');
  await go('R-106');
  await expect(attr('lifecycle','R-106')).toBeVisible();
  await expect(attr('life-task','T-106-1-3')).toContainText('尚未排期');
  await expect(attr('pin', 'PH-106-1')).toBeInViewport();
  await snap('04-neighborhood');
  await key('Escape');
  await assertRestored(scrolled, 'reverse title');
  await attr('current', 'R-106').click();
  await expect(app()).toHaveAttribute('data-target', 'PH-106-1');
  await key('Escape');
  await assertRestored(scrolled, 'reverse current stage');
  await measureZoom();
  await restoreIndex();
  await assertRestored(home, 'scroll back after zoom');

  // Drag with momentum, interrupt by touching the map rather than waiting
  // for the old destination, then go back one gesture.
  const [x, y] = await point(app().locator('[data-plane]'));
  await page.mouse.move(x, y); await page.mouse.down();
  await page.mouse.move(x - 140, y - 92, { steps: 8 });
  await page.mouse.up();
  const released = await read();
  await delay(90);
  await page.mouse.down();
  const stopped = await read();
  assert.ok(stopped.x > released.x);
  await delay(320);
  await assertRestored(stopped, 'inertia interrupted');
  await page.mouse.move(x - 146, y - 92); await page.mouse.up();
  await key('Home');

  await app().locator('.wn-all').click();
  await page.getByRole('dialog', { name: '需求索引' }).locator('[data-current="R-116"]').click(); await delay(470);
  assert.equal((await read()).target, 'PH-116-1');
  await key('Escape'); await assertRestored(home, 'out of frame route');
  await expect(app().locator('.wn-all')).toBeFocused();
  await page.keyboard.press('Enter');
  const offscreenName = page.getByRole('dialog', { name: '需求索引' }).locator('[data-requirement="R-116"]');
  await offscreenName.press('Enter'); await delay(470);
  await expect(attr('lifecycle','R-116')).toBeVisible();
  await key('Escape'); await assertRestored(home, 'offscreen requirement via keyboard');
  await expect(app().locator('.wn-all')).toBeFocused();
  await attr('change', 'R-101').click();
  await expect(app().locator('.wn-record')).toHaveCount(4);
  await expect(app().locator('#mp-inspector')).toContainText('2026-12-16 14:45:00');
  await expect(app().locator('#mp-inspector')).toContainText('SYN-R101-2026-12-26');
  await close();
  await attr('label','R-101').click(); await delay(465);
  assert.equal((await read()).target, 'R-101');
  await expect(attr('lifecycle','R-101')).toBeVisible();
  await expect(attr('life-stage','PH-101-2')).toContainText('实现发布检查清单');
  await attr('label','PH-101-2').click(); await delay(465);
  assert.equal((await read()).target,'PH-101-2');
  await expect(app().locator('.wn-explore')).toHaveCount(1);
  await expect(app().locator('.wn-parent-name')).toContainText('Implementation');
  await expect(app().locator('.wn-parent-name')).toContainText('1 / 4 项完成');
  await expect(app().locator('[data-work-row]')).toHaveCount(4);
  await expect(app().locator('.wn-adjacent.prior')).toHaveAttribute('data-go', 'PH-101-1');
  await expect(app().locator('.wn-adjacent.after')).toHaveAttribute('data-go', 'PH-101-3');
  await snap('07-progress');
  // Shift-wheel previews and commits one adjacent stage; a small preview alone
  // does not switch. Shift+ArrowLeft returns to the exact prior phase camera.
  const progressView = await read();
  const workTrack = await app().locator('[data-work-row="T-101-2-1"] .wn-track').boundingBox();
  assert.ok(workTrack);
  await page.mouse.move(Math.round(workTrack.x + workTrack.width * .55), Math.round(workTrack.y + workTrack.height / 2));
  await page.keyboard.down('Shift');
  await page.mouse.wheel(0, 140);
  await delay(60);
  await expect(app().locator('.wn-adjacent.after')).toHaveAttribute('style', /--fill: (?!0%)/);
  await expect(attr('preview-stage', 'PH-101-3')).toContainText('Verification');
  await page.mouse.wheel(0, 100); await delay(60);
  await page.mouse.wheel(0, 100); await delay(620);
  await page.keyboard.up('Shift');
  await delay(480);
  assert.equal((await read()).target, 'PH-101-3');
  await expect(app().locator('.wn-parent-name')).toContainText('Verification');
  await page.keyboard.press('Shift+ArrowLeft');
  await delay(650);
  assert.equal((await read()).target, 'PH-101-2');
  await assertRestored(progressView, 'adjacent phase gesture');
  await go('T-101-2-1');
  await expect(app().locator('.wn-explore')).toHaveClass(/reading/);
  await expect(app().locator('.wn-journal')).toHaveAttribute('aria-label', /任务活动/);
  await expect(app().locator('[data-parent-line]')).toHaveCount(0);
  await expect(app().locator('[data-task-line]')).toHaveCount(1);
  await expect(app().locator('.wn-work-link[data-go="T-101-1-1"]')).toContainText('依赖 · Design');
  await snap('08-work');
  const selected = await read();
  for (const object of ['ACT-101-1', 'P-ZHOU', 'DOC-101-1']) {
    await attr('object', object).click();
    await expect(app().locator('#mp-inspector')).toContainText(object);
    await close();
  }
  await button('关联需求').click();
  const neighbor = attr('mp-neighbor', 'R-103');
  await expect(neighbor).toContainText('共同参与');
  await neighbor.click(); await delay(510);
  assert.equal((await read()).focus, 'R-103');
  await key('Backspace');
  await assertRestored(selected, 'return from neighbor');
  // The open Inspector follows the camera along a real dependency and returns
  // to the original task with it; it never keeps another task on screen.
  await button('查看当前对象详情').click();
  await delay(240);
  await expect(app().locator('[data-mp-inspector=task]')).toContainText('实现发布检查清单');
  await attr('go', 'T-101-1-1').click();
  await delay(560);
  assert.equal((await read()).task, 'T-101-1-1');
  await expect(app().locator('[data-mp-inspector=task]')).toContainText('设计发布检查清单');
  await button('返回上个位置').click();
  await delay(560);
  await assertRestored(selected, 'dependency inspector return');
  await expect(app().locator('[data-mp-inspector=task]')).toContainText('实现发布检查清单');
  await close();
  await go('T-101-1-1', 'go');
  await snap('09-design-source');
  await expect(attr('object', 'DOC-101-DESIGN')).toBeVisible();
  await attr('object', 'EVD-101-1').click();
  await expect(app().locator('#mp-inspector')).toContainText('未知');
  await close();
  for (const id of ['T-101-3-1', 'T-101-4-1', 'T-101-2-1', 'T-101-3-1', 'T-101-2-1']) await go(id, 'go');
  await assertRestored(selected, 'five directed dependencies');
  await key('Control+k');
  await page.getByRole('combobox', { name: '搜索业务对象' }).fill('DOC-101-DESIGN');
  await key('Enter');
  await expect(app().locator('.wn-doc')).toContainText('切换候选版本');
  await close();
  await button('深色模式').click();
  await expect(app()).toHaveAttribute('data-theme', 'dark');
  await snap('10-dark');
  await button('浅色模式').click();
  await button('追踪关系').click();
  await attr('person', 'P-ZHOU').click(); await delay(470);
  await expect(attr('shortcut', 'DOC-101-DESIGN')).toBeVisible();
  await expect(attr('current', 'R-101')).toContainText('当前负责');
  await expect(attr('label', 'PH-101-2')).toBeVisible();
  await snap('11-trace');
  await key('Escape');
  await assertRestored(selected, 'trace');
  await button('追踪关系').click();
  await attr('person', 'P-CHEN').click(); await delay(470);
  await expect(attr('shortcut', 'DOC-101-DESIGN')).toHaveCount(0);
  await attr('spot', 'T-101-2-2').click();
  await expect(app().locator('[data-mp-inspector=task]')).toContainText('联调回退演练');
  await expect(app().locator('.wn-spot-reason')).toContainText('陈拓');
  await close();
  await key('Escape');
  await assertRestored(selected, 'return from another person');
  evidence.positions.push(home, timed, selected, released, stopped);
  evidence.events.push('day, material, calendar, pointer, reverse, inertia, task, dependencies, trace');

  // Update through the built-in source → adapter → SQLite → admitted SSE.
  const position = await point(attr('object', 'P-ZHOU'));
  await button('合成数据与连接').click();
  const then = performance.now();
  await page.locator('#mp-next-btn').click();
  await expect(app()).toHaveAttribute('data-version', '2');
  evidence.updateClickToObservationMs = performance.now() - then;
  const v2 = await snapshot();
  evidence.v2 = v2.stats;
  assert.equal(v2.requirements.find(r => r.id === 'R-103').currentPlan, '2026-12-30');
  await expect(app()).toHaveAttribute('data-digest', v2.digest);
  // The viewer binding survives live updates; a task completed in revision 2
  // leaves 周岚's open work while remaining assigned as a completed task.
  await expect(app()).toHaveAttribute('data-viewer', 'P-ZHOU');
  await expect(app().locator('[data-mine-toggle]')).toContainText('6');
  await expect(app().locator('[data-mine-toggle]')).not.toContainText('7');
  await assertRestored(selected, 'SSE');
  assert.deepEqual(await point(attr('object', 'P-ZHOU')), position);
  await expect(attr('label', 'T-101-2-1')).toContainText('已完成');
  await expect(attr('spot', 'DOC-101-DESIGN')).toHaveCount(0);
  await expect(attr('spot', 'EVD-REV2-R101-1')).toBeVisible();
  // The badge counts records, not affected requirements. Both scopes
  // are explicit: R-103 rescheduling and four records from R-101.
  await expect(app().locator('.wn-updated')).toHaveAttribute('aria-label', '业务动态 · 2 条需求 · 5 条未查看');
  await expect(app().locator('.wn-updated b')).toContainText('5 条未读');
  await snap('12-live');
  await attr('spot', 'EVD-REV2-R101-1').click();
  await expect(app().locator('#mp-inspector')).toContainText('校验通过');
  await expect(app().locator('#mp-inspector')).toContainText('worknerve-nextgen-synthetic');
  await close();
  await button('合成数据与连接').click();
  await page.locator('#mp-revoke-btn').click();
  await page.locator('[data-mp-state-panel="revoked"]').waitFor();
  await expect(app()).toHaveCount(0);
  await expect(page.locator('.wn-index,.wn-spot,.wn-doc,.wn canvas,[data-mine-toggle],[data-mine-list]')).toHaveCount(0);
  assert.equal((await page.request.get(origin + '/__worknerve_next/workspace')).status(), 403);
  await snap('13-revoked');
  await page.locator('[data-mp-grant]').click();
  await page.locator('[data-mp-state-panel="granted"]').waitFor();
  await expect(app()).toHaveCount(0);
  await page.locator('[data-mp-reconnect]').click();
  await expect(app()).toHaveAttribute('data-version', '2');
  await expect(app()).toHaveAttribute('data-viewer', 'P-ZHOU');
  await expect(app().locator('[data-mine-toggle]')).toContainText('6');
  await expect(attr('shortcut', 'EVD-REV2-R101-1')).toBeVisible();
  const video = page.video();
  await page.close();
  if (video) { await video.saveAs(join(dir, 'interaction.webm')); await video.delete(); }
  await stop();
  assert.ok(existsSync(db));
  const resumed = await start();
  await enter(resumed, size);
  await expect(app()).toHaveAttribute('data-digest', v2.digest);
  await snap('14-reopened');
  await page.reload();
  await delay(1150);
  if (!await app().isVisible()) await button('需求动态').click();
  await expect(app()).toHaveAttribute('data-version', '2');
  await page.close();
  await stop();
  evidence.events.push('SSE update, revoke, reconnect, restart, refresh');

  // A second empty profile for independent opening-size and input checks.
  state = join(scratch, 'fresh');
  db = join(state, 'map.sqlite');
  await enter(await start(), { width: 1280, height: 720 }, { hasTouch: true, deviceScaleFactor: 2 });
  await checkIndex(n.activeRequirements);
  await snap('15-desktop-small');
  await touch();
  await page.setViewportSize({ width: 390, height: 844 });
  await key('Home');
  await expect(attr('spot', 'DOC-101-DESIGN')).toBeVisible();
  await snap('17-narrow');
  await button('展开需求索引').click();
  await expect(page.getByRole('dialog', { name: '需求索引' }).locator('[data-current]')).toHaveCount(16);
  await page.getByRole('dialog', { name: '需求索引' }).locator('[data-current="R-106"]').tap();
  await delay(465);
  assert.equal((await read()).target, 'PH-106-1');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await key('Home');
  await checkIndex(n.activeRequirements);
  await snap('18-wide');
  await reveal106();
  await attr('current', 'R-106').click();
  await expect(app()).toHaveAttribute('data-target', 'PH-106-1');
  await snap('19-reduced');
  evidence.events.push('DPR2, pinch, narrow, desktop, reduced motion');

  // Cross-level observation: pin a design document, a failed test item, a
  // development task, a reschedule and an undated document. The bar uses the
  // shared calendar coordinate, keeps each origin, never moves the camera and
  // can be cleared without touching business relations.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await key('Home');
  const pathHome = await read();

  await expect(app()).toHaveAttribute('data-timeline', 'stages');
  await expect(app().locator('[data-mine-req][data-mine-task]')).toHaveCount(9);
  const assigned = app().locator('[data-mine-list="R-104"]');
  await expect(assigned).toContainText('全量回归');
  await assigned.click({ trial: true });
  await app().getByRole('button', { name: '任务与资料', exact: true }).click();
  await expect(app()).toHaveAttribute('data-timeline', 'records');
  // The task layer uses the same authenticated host and synthetic demo
  // viewer to 周岚. Her dated work uses the shared calendar at the
  // aligned scale. Unscheduled and offscreen work stays discoverable by name.
  // zooming out collapses details to counts while all requirements remain.
  const mineHome = await read();
  await expect(app()).toHaveAttribute('data-viewer', 'P-ZHOU');
  await expect(app()).toHaveAttribute('data-viewer-binding', 'synthetic-demo');
  await expect(app().locator('[data-mine-toggle]')).toBeVisible();
  await expect(app().locator('[data-mine-toggle]')).toContainText('7');
  await expect(app().locator('[data-mine-req][data-mine-task]')).toHaveCount(9);
  await expect(app().locator('[data-mine-req="R-101"][data-mine-task="T-101-2-1"]')).toBeVisible();
  await expect(app().locator('[data-mine-req="R-104"][data-mine-task="T-104-4-1"]')).toBeVisible();
  await expect(app().locator('[data-mine-req="R-108"][data-mine-task="T-108-3-1"]')).toBeVisible();
  await expect(app().locator('[data-mine-list="R-106"] [data-mine-task="T-106-1-3"]')).toContainText('日期未知');
  await expect(app().locator('[data-mine-req="R-101"][data-mine-task="T-101-2-1"]')).toContainText('进行中 · 计划 12/18');
  const [due] = await point(attr('mine-anchor', 'T-104-4-1'));
  const [phaseDate] = await point(attr('pin', 'PH-104-4'));
  assert.ok(Math.abs(due - phaseDate) <= 1, 'my task is aligned to its due date on the same ruler');
  await expect(attr('mine-anchor', 'T-106-1-3')).toHaveCount(0);
  await expect(app().locator('[data-mine-tone="overdue"]')).toHaveCount(1);
  await expect(app().locator('[data-mine-tone="planned"]')).toHaveCount(2);
  await expect(app().locator('[data-mine-task="T-104-4-2"]')).toHaveCount(0);
  await app().locator('[data-mine-toggle]').click();
  await delay(260);
  const minePane = app().locator('[data-mine-pane]');
  await expect(minePane).toContainText('周岚');
  await expect(minePane).toContainText('合成演示身份');
  await expect(minePane).toContainText('现在 7 项');
  await expect(minePane).toContainText('接下来 2 项');
  await expect(minePane).toContainText('共 9 项');
  await expect(minePane).toContainText('待确认建议 1');
  await expect(minePane.locator('[data-mine-task="T-101-2-1"] [data-mine-agent-badge="1"]')).toContainText('Agent 待确认 1');
  await expect(minePane.locator('[data-mine-task]')).toHaveCount(9);
  await expect(minePane.locator('[data-mine-task]').first()).toHaveAttribute('data-mine-task', 'T-113-3-1');
  await expect(minePane.locator('[data-mine-task]').first()).toHaveAttribute('data-mine-tone', 'overdue');
  await snap('mine-popover');
  await minePane.locator('[data-mine-task="T-113-3-1"]').click();
  await delay(620);
  assert.equal((await read()).task, 'T-113-3-1');
  await expect(app().locator('[data-mine-pane]')).toHaveCount(0);
  await expect(app()).toHaveAttribute('data-viewer', 'P-ZHOU');
  await button('返回上个位置').click();
  await delay(560);
  await assertRestored(mineHome, 'my task returns to personal home');
  await expect(minePane.locator('[data-mine-task="T-113-3-1"]')).toBeFocused();
  await key('Escape');
  await expect(minePane).toHaveCount(0);
  await app().locator('[data-mine-req="R-101"][data-mine-task="T-101-2-1"]').click();
  await delay(620);
  assert.equal((await read()).task, 'T-101-2-1');
  await snap('mine-task');
  await app().locator('[data-mine-toggle]').click();
  await delay(240);
  await app().locator('[data-mine-return]').click();
  await delay(520);
  await assertRestored(mineHome, 'return to my work');
  await expect(app().locator('[data-mine-pane]')).toHaveCount(0);
  await key('0');
  await expect(app().locator('[data-mine-list]')).toHaveCount(0);
  await expect(app().locator('[data-mine-anchor]')).toHaveCount(0);
  await expect(app().locator('.wn-seek').filter({ hasText: '我的 1 项' })).toHaveCount(9);
  await snap('mine-collapsed');
  await key('Home');
  await assertRestored(mineHome, 'personal home after overview');
  evidence.personal = { viewer: 'P-ZHOU', binding: 'synthetic-demo', current: 7, later: 2 };
  await app().getByRole('button', { name: '阶段时间线', exact: true }).click();
  await expect(app()).toHaveAttribute('data-timeline', 'stages');
  await assertRestored(pathHome, 'switch layers without losing the observed day');
  evidence.events.push('personal task layer, explicit ownership, locate any task, return to my work, collapse on zoom out');

  // Representative verification path inside one complex requirement:
  // failed test round → real dependency to the development task → readable
  // design basis → back to that same failed round → overview in original place.
  await attr('current', 'R-104').click();
  await delay(540);
  assert.equal((await read()).target, 'PH-104-4');
  const coverage = app().locator('[data-coverage="PH-104-4"]');
  await expect(coverage).toContainText('1 / 4 项通过');
  await expect(coverage).toHaveAttribute('title', /已形成结论 2 \/ 4 项 · 1 通过 · 1 未通过 · 1 受阻 · 1 进行中/);
  for (const [i, state] of ['进行中', '受阻', '通过', '未通过'].entries()) {
    await expect(attr('work-row', 'T-104-4-' + (i + 1))).toHaveAttribute('data-state', state);
  }
  await expect(attr('work-row', 'T-104-4-2')).toContainText('回退环境缺少全量快照');
  await expect(attr('next-task', 'T-104-5-3')).toContainText('确认回滚与值班安排');
  await expect(attr('caption', 'CHECK-T-104-4-4-failed')).toContainText('3 条回执缺失');
  await app().locator('[data-map-task="T-104-4-4"]').click();
  await delay(560);
  assert.equal((await read()).task, 'T-104-4-4');
  await expect(app().locator('.wn-explore')).toHaveClass(/reading/);
  await expect(app().locator('.wn-journal')).toHaveAttribute('aria-label', /测试经过/);
  await expect(app().locator('.wn-execution')).toContainText('3 轮');
  await expect(app().locator('[data-record]')).toHaveCount(6);
  await expect(app().locator('.wn-journal')).toContainText('首轮核对，128 条回执缺失');
  await expect(app().locator('.wn-journal')).toContainText('批次复测，12 条回执缺失');
  await expect(app().locator('.wn-journal')).toContainText('staging · migration-2026.12.14');
  await expect(app().locator('.wn-journal')).toContainText('staging · migration-2026.12.16');
  await expect(app().locator('.wn-journal')).toContainText('证据校验 Agent');
  await expect(attr('object', 'ACT-104-2')).toHaveAttribute('title', /待确认 · analyze-failures · 2026-12-16 12:10:00/);
  await expect(attr('moment', 'ACT-104-2').locator('time')).toContainText('12:10');
  const agentHint = app().locator('[data-agent-hint="ACT-104-2"]');
  await expect(agentHint).toBeVisible();
  await expect(agentHint).toContainText('待确认 · 仅供参考');
  await agentHint.click(); await delay(260);
  await expect(app().locator('[data-mp-inspector="activity"]')).toContainText('待验证的根因假设');
  await expect(app().locator('[data-mp-inspector="activity"]')).toContainText('需人工确认');
  await expect(app().locator('[data-mp-inspector="activity"]')).toContainText('待确认');
  await expect(app().locator('[data-mp-inspector="activity"] [data-ack-closed]')).toHaveCount(0);
  await page.keyboard.press('Escape'); await delay(240);
  assert.equal((await read()).task, 'T-104-4-4');
  await expect(app().locator('.wn-date-knot')).toHaveCount(3);
  await expect(app().locator('.wn-date-knot').last()).toContainText('staging · migration-2026.12.16');
  await expect(attr('moment', 'CHECK-T-104-4-4-failed')).toContainText('第 3 轮 · 未通过');
  await expect(app().locator('.wn-work-link[data-go="T-104-3-3"]')).toContainText('依赖 · 迁移开发');
  await button('查看当前对象详情').click();
  await delay(240);
  let inspector = app().locator('#mp-inspector');
  await expect(inspector).toContainText('测试结论');
  await expect(inspector).toContainText('未通过');
  await expect(inspector).toContainText('执行状态');
  await expect(inspector).toContainText('已完成');
  await expect(inspector).toContainText('测试记录 · 共 3 轮');
  await expect(inspector).toContainText('第 3 轮 · 2026-12-16 11:20:00 · synthetic-ci');
  await expect(inspector).toContainText('staging · migration-2026.12.16');
  await snap('20-failed-test');
  await inspector.locator('[data-target="CHECK-T-104-4-4-failed"]').click();
  await delay(260);
  inspector = app().locator('#mp-inspector');
  await expect(app().locator('[data-mp-inspector=event]')).toContainText('数据一致性检查未通过，3 条回执缺失');
  await expect(inspector).toContainText('synthetic-ci');
  await expect(inspector).toContainText('2026-12-16 11:20:00');
  await expect(inspector).toContainText('环境');
  await expect(inspector).toContainText('staging');
  await expect(inspector).toContainText('版本');
  await expect(inspector).toContainText('migration-2026.12.16');
  const failedRound = await read();
  await attr('go', 'T-104-3-3').click();
  await delay(560);
  assert.equal((await read()).task, 'T-104-3-3');
  await expect(app().locator('.wn-journal')).toContainText('完成联合业务键去重规则评审');
  await expect(app().locator('.wn-asset[data-object="DOC-104-DESIGN"]')).toContainText('回执映射与一致性检查设计文档');
  inspector = app().locator('#mp-inspector');
  await expect(app().locator('[data-mp-inspector=task]')).toContainText('数据 · 回执映射');
  await expect(inspector).toContainText('交付物');
  await expect(inspector).toContainText('回执映射与一致性检查设计文档');
  await snap('21-dev-task-synced-inspector');
  await inspector.locator('[data-target="DOC-104-DESIGN"]').click();
  await delay(260);
  inspector = app().locator('#mp-inspector');
  await expect(app().locator('[data-mp-inspector=document]')).toContainText('支付流水号 + 回执编号');
  await expect(inspector).toContainText('复测');
  await expect(inspector).toContainText('v1.3');
  await expect(inspector).toContainText('数据 · 回执映射');
  await snap('22-design-basis');
  // The document is modal. Return to its task before navigating the map.
  await expect(inspector).toHaveAttribute('aria-modal', 'true');
  await expect(app().locator('.wn-content')).toHaveJSProperty('inert', true);
  await button('返回上个对象').click();
  await expect(app().locator('[data-mp-inspector=task]')).toContainText('数据 · 回执映射');
  await expect(app()).toHaveAttribute('data-task', 'T-104-3-3');
  await button('返回上个位置').click();
  await delay(560);
  await assertRestored(failedRound, 'back to failed test round');
  await expect(app().locator('[data-mp-inspector=event]')).toContainText('数据一致性检查未通过，3 条回执缺失');
  const zoomBox = await app().locator('.wn-zoom').boundingBox();
  const inspectorBox = await app().locator('#mp-inspector').boundingBox();
  assert.ok(zoomBox && inspectorBox && zoomBox.x + zoomBox.width <= inspectorBox.x,
    'map zoom controls stay clear of the Inspector');
  await button('回到今天').click();
  await delay(480);
  await assertRestored(pathHome, 'map control returns to overview while Inspector open');
  await expect(app().locator('#mp-inspector')).toHaveCount(0);
  await attr('spot', 'DOC-101-DESIGN').click();
  await delay(240);
  await expect(app().locator('#mp-inspector')).toBeVisible();
  const reader = app().locator('#mp-inspector .wn-reading');
  await key('PageDown');
  assert.ok(await reader.evaluate(el => el.scrollTop > 0));
  await key('Home');
  assert.equal(await reader.evaluate(el => el.scrollTop), 0);
  await assertRestored(pathHome, 'Home in a document only moves the reader');
  await close();
  await attr('change', 'R-101').click();
  await expect(app().locator('[data-mp-inspector=change]')).toBeVisible();
  await key('Home');
  await assertRestored(pathHome, 'Home closes Inspector and returns to overview');
  await expect(app().locator('#mp-inspector')).toHaveCount(0);
  evidence.path = { failed: failedRound, events: 'R-104 failed round → T-104-3-3 → DOC-104-DESIGN → back → overview' };
  evidence.events.push('R-104 failed test round, design basis, synced inspector, reversible return');

  const compareHome = await read();
  await attr('spot', 'DOC-101-DESIGN').click();
  await app().locator('[data-mp-inspector=document]').waitFor();
  await attr('compare-toggle', 'document/DOC-101-DESIGN').click();
  await expect(app().locator('[data-compare-bar]')).toBeVisible();
  await close();
  await assertRestored(compareHome, 'compare document add');
  const searchVisit = async (query, id, type, toggle) => {
    await key('Control+k');
    await page.getByRole('combobox', { name: '搜索业务对象' }).fill(query);
    await delay(170);
    await key('Enter');
    await expect(app()).toHaveAttribute('data-target', id);
    if (type) {
      if (type === 'task') { await button('查看当前对象详情').click(); await delay(240); }
      await expect(app().locator('[data-mp-inspector=' + type + ']')).toBeVisible();
      await attr('compare-toggle', toggle).click();
      await delay(140);
      await close();
    }
  };
  await searchVisit('T-104-4-4', 'T-104-4-4', 'task', 'task/T-104-4-4');
  await searchVisit('T-101-2-1', 'T-101-2-1', 'task', 'task/T-101-2-1');
  await searchVisit('R-101/change/0', 'T-101-2-1', 'change', 'change/R-101/change/0');
  await searchVisit('DOC-116-1', 'T-101-2-1', 'document', 'document/DOC-116-1');
  await key('Home');
  await assertRestored(compareHome, 'compare state follows camera return');
  const compareRows = await app().locator('[data-compare]').evaluateAll(els => els.map(el => {
    const dot = el.querySelector('.wn-compare-dot').getBoundingClientRect();
    return { key: el.dataset.compare, req: el.dataset.compareReq, origin: el.dataset.compareOrigin,
      off: el.dataset.compareOff, at: +el.dataset.compareAt, dotX: dot.x + dot.width / 2, text: el.textContent };
  }));
  assert.deepEqual(compareRows.map(r => r.key), ['document/DOC-101-DESIGN', 'task/T-104-4-4', 'task/T-101-2-1',
    'change/R-101/change/0', 'document/DOC-116-1']);
  const byCompare = Object.fromEntries(compareRows.map(r => [r.key, r]));
  assert.match(byCompare['document/DOC-101-DESIGN'].origin, /^R-101 · 交付物/);
  assert.match(byCompare['task/T-104-4-4'].origin, /^R-104 · 迁移测试/);
  assert.match(byCompare['task/T-104-4-4'].text, /未通过 · 实际 12\/16/);
  assert.match(byCompare['task/T-101-2-1'].origin, /^R-101 · Implementation/);
  assert.match(byCompare['task/T-101-2-1'].text, /进行中 · 计划 12\/18/);
  assert.match(byCompare['change/R-101/change/0'].origin, /^R-101 · 改期/);
  assert.match(byCompare['change/R-101/change/0'].text, /12\/18 → 12\/20.*12-15 10:30/);
  assert.equal(byCompare['document/DOC-116-1'].off, 'unknown');
  assert.match(byCompare['document/DOC-116-1'].text, /更新时间未知/);
  const timedRows = compareRows.filter(r => r.off === '').sort((a, b) => a.at - b.at);
  assert.equal(timedRows.length, 4, 'all dated comparison objects are inside the opening time range');
  assert.deepEqual(timedRows.map(r => r.key), ['document/DOC-101-DESIGN', 'change/R-101/change/0', 'task/T-104-4-4', 'task/T-101-2-1']);
  const compareCamera = await read(), pxPerDay = 48 * compareCamera.z * compareCamera.time;
  for (let i = 1; i < timedRows.length; i++) {
    const expected = (timedRows[i].at - timedRows[0].at) * pxPerDay;
    const actual = timedRows[i].dotX - timedRows[0].dotX;
    assert.ok(Math.abs(actual - expected) < 2, 'shared time coordinate ' + timedRows[i].key + ' expected ' + expected + ' got ' + actual);
  }
  await snap('23-compare');
  const compareBeforeOpen = await read();
  await attr('compare-open', 'task/T-104-4-4').click();
  await expect(app().locator('[data-mp-inspector=task]')).toContainText('数据一致性检查');
  await expect(attr('compare-toggle', 'task/T-104-4-4')).toHaveAttribute('aria-pressed', 'true');
  await assertRestored(compareBeforeOpen, 'compare chip opens original inspector');
  await snap('24-compare-inspector');
  await close();
  await attr('compare-remove', 'document/DOC-116-1').click();
  await expect(app().locator('[data-compare]')).toHaveCount(4);
  await app().locator('.wn-compare-clear').click();
  await expect(app().locator('[data-compare-bar]')).toHaveCount(0);

  // Leaving and returning to the tab restores the observation, not only the
  // data: filter, camera, selected task, Inspector stack, comparison and back
  // history. Stored state carries no business text; revocation clears it.
  await app().locator('.wn-head .wn-mode').first().click();
  await delay(160);
  await app().locator('[data-filter="all"]').click();
  await delay(560);
  await expect(app()).toHaveAttribute('data-filter', 'all');
  await key('Control+k');
  await page.getByRole('combobox', { name: '搜索业务对象' }).fill('T-104-4-4');
  await delay(180);
  await key('Enter');
  await delay(620);
  await button('查看当前对象详情').click();
  await delay(240);
  await attr('compare-toggle', 'task/T-104-4-4').click();
  await delay(320);
  const savedScene = await read();
  assert.equal(savedScene.task, 'T-104-4-4');
  await expect(app().locator('[data-compare]')).toHaveCount(1);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await delay(1350);
  if (!await app().isVisible()) await button('需求动态').click();
  await app().waitFor({ timeout: 18000 });
  await delay(720);
  await assertRestored(savedScene, 'scene restored after reload');
  await expect(app()).toHaveAttribute('data-filter', 'all');
  await expect(app()).toHaveAttribute('data-viewer', 'P-ZHOU');
  await expect(app().locator('[data-mp-inspector=task]')).toContainText('数据一致性检查');
  await expect(app().locator('[data-compare]')).toHaveCount(1);
  await expect(attr('compare-open', 'task/T-104-4-4')).toBeVisible();
  await expect(button('返回上个位置')).toBeVisible();
  const stored = await page.evaluate(() => Object.keys(sessionStorage)
    .filter(k => k.startsWith('worknerve.nextgen.scene.')).map(k => sessionStorage.getItem(k) ?? '').join(''));
  assert.ok(stored.length > 0 && !stored.includes('数据一致性检查未通过') && !stored.includes('客户数据迁移演练'),
    'observation memory stores coordinates, ids and choices rather than business text');
  await snap('scene-restored');
  await button('返回上个位置').click();
  await delay(560);
  await expect(app()).toHaveAttribute('data-filter', 'all');
  await expect(app()).toHaveAttribute('data-target', '');
  await expect(app().locator('#mp-inspector')).toHaveCount(0);
  await app().locator('.wn-sync').click();
  await delay(160);
  await page.locator('#mp-revoke-btn').click();
  await page.locator('[data-mp-state-panel="revoked"]').waitFor();
  assert.deepEqual(await page.evaluate(() => Object.keys(sessionStorage).filter(k => k.startsWith('worknerve.nextgen.scene.'))), []);
  evidence.scene = { restored: savedScene, memoryClearedOnRevoke: true };
  evidence.events.push('observation memory restore after reload, back history, no business text stored, cleared on revoke');
  evidence.compare = { rows: compareRows.map(({ dotX, ...r }) => r), pxPerDay };
  evidence.events.push('cross-level observation, shared time, origins, unknown date, reversible inspector, clear');
  await page.close();
  await stop();
}

try {
  browser = await chromium.launch({ channel: 'chrome' });
  evidence.chrome = browser.version();
  const run = flag => !selected.length || selected.includes(flag);
  async function exercise(name, journey, size = { width: 1440, height: 900 }, options = {}, launcher) {
    state = join(scratch, name);
    db = join(state, 'map.sqlite');
    if (name === 'history') {
      db = join(scratch, 'history.sqlite');
      const { seedHistory } = await import('./nextgen-history.mjs');
      await seedHistory(db);
    }
    if (name === 'shared') {
      db = join(scratch, 'shared.sqlite');
      const { seedShared } = await import('./nextgen-shared.mjs');
      await seedShared(db);
    }
    const audit = name === 'audit' || name === 'recovery';
    await enter(await start(audit || name === 'source' || name === 'rollover', name === 'rollover', launcher, audit),
      size, record ? { ...options, recordVideo: { dir, size } } : options);
    evidence[name] = await journey({ page, app, attr, button, read, assertRestored, key, point, snap, recording: record });
    const video = page.video();
    await page.close();
    if (video) { await video.saveAs(join(dir, name + '.webm')); await video.delete(); }
    await stop();
  }
  if (run('--regression')) await regression();
  if (run('--viewport')) {
    const { viewportJourney } = await import('./nextgen-viewport.mjs');
    await exercise('viewport', viewportJourney, { width: 1440, height: 900 }, { exerciseDay: false, hasTouch: true });
    evidence.events.push('local minute, independent axes, precise return, interval selection and one phase per long swipe');
  }
  if (run('--journey')) {
    await exercise('migration', migrationJourney);
    evidence.events.push('personal calendar, complete lifecycle, phase lens, handoff, scoped retest, review evidence and release blockers');
  }
  if (run('--shared')) {
    const { sharedJourney } = await import('./nextgen-shared.mjs');
    await exercise('shared', sharedJourney);
    evidence.events.push('shared deliverable, exact task return, timeline origin and fresh grant');
  }
  if (run('--signals')) {
    const { signalJourney } = await import('./nextgen-signals.mjs');
    await exercise('signals', signalJourney);
    evidence.events.push('deadline conflicts, exception dates, document history, off-screen rescheduling, unread persistence and live playback');
  }
  if (run('--rollover')) {
    const { deadlineJourney, afterRollover } = await import('./nextgen-deadline-clock.mjs');
    await exercise('rollover', deadlineJourney);
    await enter(await start(true, true), { width: 390, height: 844 }, { hasTouch: true });
    await afterRollover({ page, app, attr, button, snap });
    await page.close();
    await stop();
    evidence.events.push('same source basis across two business midnights, overdue node, delivery, historical read and mobile restart');
  }
  if (run('--source')) {
    const { scheduleJourney, afterRestart } = await import('./nextgen-schedule-source.mjs');
    await exercise('source', scheduleJourney);
    await enter(await start(true), { width: 390, height: 844 }, { hasTouch: true });
    await afterRestart({ page, app, attr, button, snap });
    await page.close();
    await stop();
    evidence.events.push('two source reschedules, document revision, completion proof, exact timeline return, mobile restart and revoke');
  }
  if (run('--audit')) {
    const { scheduleJourney, auditRestart } = await import('./nextgen-schedule-source.mjs');
    await exercise('audit', input => scheduleJourney({ ...input, audit: true }));
    await enter(await start(true, false, undefined, true), { width: 390, height: 844 }, { hasTouch: true });
    await auditRestart({ page, app, attr, button, snap });
    await page.close();
    await stop();
    evidence.events.push('change desk native audit, Cedar shipOn evidence, calendar, mobile restart and revoke');
  }
  if (run('--calendar')) {
    const { calendarJourney } = await import('./nextgen-calendar.mjs');
    await exercise('calendar', calendarJourney, { width: 390, height: 844 }, { hasTouch: true });
    evidence.events.push('subscribed meeting, live day exceptions across two tabs and unchanged delivery commitments');
  }
  if (run('--subscription')) {
    const { subscriptionTrial } = await import('./nextgen-subscription.mjs');
    const { launcher, journey } = await subscriptionTrial(root, scratch);
    await exercise('subscription', journey, { width: 390, height: 844 }, { hasTouch: true }, launcher);
    evidence.events.push('trusted host calendar subscription, independent refresh without demo control, loss and recovery');
  }
  if (run('--recovery')) {
    const { subscriptionTrial } = await import('./nextgen-subscription.mjs');
    const { scheduleJourney } = await import('./nextgen-schedule-source.mjs');
    const { launcher, recover } = await subscriptionTrial(root, scratch, 'recovery');
    await exercise('recovery', input => scheduleJourney({ ...input, audit: true, recover }), undefined, {}, launcher);
    evidence.events.push('calendar watch and silent read recovery between two Cedar changes without a page reload');
  }
  if (run('--activity')) {
    const { activityJourney } = await import('./nextgen-activity.mjs');
    await exercise('activity', activityJourney, { width: 390, height: 844 }, { hasTouch: true });
    evidence.events.push('agent citations, subsequent repair and retest, exact return and authorization loss');
  }
  if (run('--personal')) {
    const { personalJourney } = await import('./nextgen-personal.mjs');
    await exercise('personal', personalJourney, { width: 1440, height: 900 }, { hasTouch: true });
    evidence.events.push('assigned work and shared changes, scoped document return, filtered unread, paging and revocation');
  }
  if (run('--history')) {
    const { historyJourney } = await import('./nextgen-history.mjs');
    await exercise('history', historyJourney, { width: 390, height: 844 }, { hasTouch: true });
    evidence.events.push('reschedule proof reading, retained focus and same occurrence across live reorder and return');
  }
  if (run('--reading')) {
    const { readingJourney } = await import('./nextgen-reading.mjs');
    await exercise('reading', readingJourney, { width: 390, height: 844 }, { hasTouch: true });
    evidence.events.push('portrait touch tracking, off-screen dates, grouped documents, stable edition reading and aligned index');
  }
  assert.deepEqual(evidence.errors, []);
  evidence.finished = new Date().toISOString();
  await writeFile(join(dir, 'evidence.json'), JSON.stringify(evidence, null, 2));
  const { values, ...motion } = evidence.motion ?? {};
  console.log('WORKNERVE MAP PASS', JSON.stringify({ screens: evidence.screenshots.length, motion,
    updateClickToObservationMs: evidence.updateClickToObservationMs, events: evidence.events }));
} catch (error) {
  if (page && !page.isClosed()) await page.screenshot({ path: join(dir, 'failure.png') }).catch(() => {});
  console.error('Last screenshot:', evidence.screenshots.at(-1), 'console', evidence.errors);
  throw new Error(String(error?.stack ?? error).replaceAll(/https?:\/\/\S+/gu, '[address]'));
} finally {
  await browser?.close();
  await stop();
  await rm(scratch, { recursive: true, force: true, maxRetries: 3 });
}
