import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { expect } from '@playwright/test';

// Start from the installed host's phone navigation. Drive the same mounted
// calendar through touch, source updates and resize without injecting state.
export async function readingJourney({ page, app, attr, button, read, assertRestored, point, key, snap, recording }) {
  const show = async name => { await snap('reading-' + name); if (recording) await delay(620); };
  const rotate = async (width, height) => { await page.setViewportSize({ width, height }); await delay(455); };
  const pane = app().locator('#mp-inspector');
  const lane = id => attr('inline', id);
  const finger = await page.context().newCDPSession(page);
  const back = async (origin, why) => {
    await button('返回上个位置').tap();
    await delay(520);
    await assertRestored(origin, why);
  };
  const reachable = async controls => {
    const missed = await controls.evaluateAll(els => els.flatMap(el => {
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return r.left >= -.5 && r.right <= innerWidth + .5 && el.contains(hit) ? [] : [el.ariaLabel || el.textContent];
    }));
    assert.deepEqual(missed, [], 'every visible control can receive the initial touch');
  };
  // Touch starts on a button. Its implicit capture is transferred to the
  // map when crossing the drag threshold. Losing that first capture must
  // not end the drag. Hold before release to remove kinetic travel.
  const drag = async (x, y, distance) => {
    const origin = await read();
    const send = (type, i) => finger.send('Input.dispatchTouchEvent', { type,
      touchPoints: i === null ? [] : [{ x, y: y - i * distance / 10, id: 1 }] });
    await send('touchStart', 0);
    for (let i = 1; i <= 10; i++) { await send('touchMove', i); await delay(19); }
    await delay(110);
    const moved = Math.round(((await read()).y - origin.y) * origin.z);
    await send('touchEnd', null);
    await delay(365);
    assert.ok(Math.abs(moved - distance) <= 2, 'touch travel ' + moved + ' expected ' + distance);
    await expect(pane).toHaveCount(0);
    return moved;
  };
  const swipe = async (from, distance) => {
    const [x, y] = await point(from), origin = await read();
    const moved = await drag(x, y, distance);
    await expect(app()).toHaveAttribute('data-target', '');
    await key('Home');
    await assertRestored(origin, 'recenter after a drag without history');
    return moved;
  };
  const pinch = async (x, y, start, end, vertical = false) => {
    const send = (type, d) => finger.send('Input.dispatchTouchEvent', { type,
      touchPoints: d ? [-1, 1].map((k, i) =>
        ({ x: vertical ? x : x + k * d, y: vertical ? y + k * d : y, id: i + 1 })) : [] });
    await send('touchStart', start);
    for (let i = 1; i <= 8; i++) { await send('touchMove', start + i * (end - start) / 8); await delay(18); }
    await send('touchEnd', 0);
    await delay(535);
  };
  const pinchLabel = async (label, target, atTop = false) => {
    const rect = await label.boundingBox(), origin = await read();
    const x = Math.round(rect.x + rect.width / 2), y = Math.round(rect.y + (atTop ? 3 : rect.height / 2));
    const spread = Math.min(27, Math.floor(rect.width / 3));
    const hits = await page.evaluate(([x, y, d]) => [x - d, x, x + d].map(at =>
      document.elementFromPoint(at, y)?.closest('[data-place]')?.dataset.place), [x, y, spread]);
    assert.deepEqual(hits, [target, target, target], 'the initial contacts and midpoint belong to the same label');
    await pinch(x, y, spread, spread + 40);
    const after = await read();
    assert.equal(after.target, origin.target, 'zoom over a label does not enter it');
    assert.ok(after.z * after.time > origin.z * origin.time);
    await show('pinch-' + target);
    await key('Home');
    await assertRestored(origin, 'recenter from ' + target);
    await label.tap();
    await expect(app()).toHaveAttribute('data-target', target);
    await delay(460);
    await back(origin, 'explicit selection of ' + target);
  };
  const phoneHome = async count => {
    const days = app().locator('.wn-calendar-day');
    await expect(days).toHaveCount(7);
    await reachable(days);
    await reachable(app().locator('.wn-phone-head button, .wn-compact-summary button'));
    const plane = await app().locator('.wn-plane').boundingBox();
    assert.ok(plane.height > .70 * page.viewportSize().height, 'keep the calendar in the foreground');
    for (const id of ['R-104', 'R-113', 'R-101'].slice(0, count)) {
      const req = lane(id);
      await expect(req.locator('.wn-inline-title')).toBeInViewport({ ratio: 1 });
      await expect(req.locator('.wn-inline-phase.next')).toBeInViewport({ ratio: .95 });
      const header = await req.locator('.wn-inline-head').boundingBox();
      const doc = await req.locator('.wn-inline-doc').count() ? await req.locator('.wn-inline-doc').boundingBox() : null;
      if (doc) assert.ok(header.y + header.height < doc.y, id + ' title or note obscured by material');
    }
    return plane.height;
  };
  const home = await read();
  const height = await phoneHome(3);
  await show('01-week');
  await pinchLabel(lane('R-113').locator('.wn-inline-title'), 'R-113', true);
  await pinchLabel(lane('R-104').locator('.wn-inline-phase.next'), 'PH-104-5');
  // The same pinch must remain on the active layer on a narrow display.
  await drag(213, 817, 621);
  const moved = await read();
  await lane('R-106').locator('.wn-inline-phase').first().tap();
  await delay(460);
  await expect(app()).toHaveAttribute('data-target', 'PH-106-1');
  const phase = await read();
  for (const id of ['T-106-1-3', 'T-106-1-2']) {
    const [x, y] = await point(attr('map-task', id));
    await attr('map-task', id).tap();
    await delay(460);
    await expect(app()).toHaveAttribute('data-task', id);
    assert.ok(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('.wn-journal'), [x, y]));
    if (id === 'T-106-1-3') {
      const entry = attr('object', 'DOC-106-1');
      await expect(entry).toHaveAttribute('data-spot', 'DOC-106-1');
      await expect(attr('spot', 'DOC-106-1')).toHaveCount(1);
      await expect(app().locator('.wn-undated')).toHaveText('尚未排期');
      await entry.tap();
      await expect(pane).toHaveAttribute('data-mp-inspector', 'document');
      await pinch(x, y, 82, 26);
      await expect(pane).toBeVisible();
      await button('关闭详情').tap();
      await expect(app()).toHaveAttribute('data-task', id);
    }
    await show('reverse-' + id);
    await pinch(x, y, 82, 26, id.endsWith('-2'));
    await expect(app()).toHaveAttribute('data-task', id);
    await key('Escape');
    await assertRestored(phase, 'return after a pinch at the task position');
    await expect(pane).toHaveCount(0);
  }
  await key('Escape');
  await assertRestored(moved, 'back from the phase without a stray journal bookmark');
  await key('Home');
  await assertRestored(home, 'recenter after the original drag');
  const docDrag = await swipe(lane('R-101').locator('.wn-inline-doc'), 170);
  await lane('R-113').locator('[data-outside]').tap();
  await delay(455);
  assert.equal((await read()).y, home.y);
  await expect(lane('R-113').locator('[data-outside]')).toHaveCount(0);
  await expect(lane('R-113').locator('[data-pin]')).toHaveCount(2);
  await show('02-locate');
  await back(home, 'off-screen milestone');
  await rotate(320, 568);
  const small = await phoneHome(2);
  await show('03-small');
  const stageDrag = await swipe(lane('R-113').locator('.wn-inline-phase.next'), 145);
  await finger.detach();
  await button('地图工具').tap();
  const tools = app().locator('.wn-tool-row button');
  await expect(tools).toHaveCount(4);
  await reachable(tools);
  const languages = app().locator('[data-language-option]');
  await expect(languages).toHaveCount(3);
  await reachable(languages);
  await show('04-tools');
  await button('关闭').tap();
  await lane('R-104').locator('.wn-inline-doc').tap();
  await expect(pane).toHaveClass(/wn-picker/);
  await expect(pane).toHaveAttribute('aria-modal', 'true');
  await show('05-versions');
  const pick = id => pane.locator('[data-target="' + id + '"]');
  await pick('DOC-104-2').tap();
  await expect(pane.locator('.wn-doc')).toHaveAttribute('data-body', 'false');
  await button('返回上个对象').tap();
  await pick('DOC-104-RELEASE').tap();
  await expect(pane.locator('.wn-doc')).toContainText('发布决策');
  await show('06-checklist');
  await button('关闭详情').tap();
  await rotate(390, 844);
  await assertRestored(home, 'after picker and rotating back');

  await attr('spot', 'DOC-101-DESIGN').tap();
  const position = () => pane.locator('.wn-doc').evaluate(n => ({
    top: n.closest('.wn-reading').scrollTop, firstLine: n.getBoundingClientRect().top,
  }));
  await expect(pane).toHaveClass(/wn-reader/);
  await expect(pane.locator('.wn-version')).toContainText('v1.2');
  await expect(pane.locator('.wn-doc')).toBeInViewport();
  await show('07-design');
  const dismiss = button('关闭详情');
  await dismiss.focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown');
  await delay(100);
  const before = await position();
  assert.ok(before.top > 180);
  const update = async version => {
    assert.ok(await page.evaluate(() => fetch('/__worknerve_next/control', { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'next' }) }).then(r => r.ok)));
    await expect(app()).toHaveAttribute('data-version', String(version), { timeout: 12000 });
  };
  await update(2);
  const edition = attr('edition', 'DOC-101-DESIGN-R3');
  await expect(edition).toContainText('新版本 v1.3');
  await expect(dismiss).toBeFocused();
  await show('08-arrival');
  assert.deepEqual(await position(), before, 'new revision must not move the old body');
  await edition.tap();
  await expect(pane.locator('.wn-doc')).toContainText('回退演练');
  assert.equal((await position()).top, 0);
  await show('09-revised');
  await button('返回上个对象').tap();
  await expect(pane.locator('.wn-version')).toContainText('v1.2');
  assert.deepEqual(await position(), before, 'back restores the same paragraph');
  await show('10-resume');
  await dismiss.tap();
  await assertRestored(home, 'SSE and reading');
  // A search hit and the reader's subsequent manual scroll are independent.
  await rotate(320, 568);
  await page.keyboard.press('Control+k');
  await app().locator('.pop-search input').fill('发布检查清单设计文档 检查');
  await page.keyboard.press('Enter');
  const match = pane.locator('.wn-doc-nav b');
  await expect(match).toHaveText('1 / 4');
  for (let i = 0; i < 3; i++) await button('下一处命中').tap();
  await expect(match).toHaveText('4 / 4');
  const lastHit = await position();
  assert.ok(lastHit.top > 0);
  await edition.tap();
  await button('返回上个对象').tap();
  await expect(match).toHaveText('4 / 4');
  assert.deepEqual(await position(), lastHit, 'resume the same search match');
  await key('End');
  const end = await position();
  assert.ok(end.top > lastHit.top);
  await pick('T-101-1-1').tap();
  await expect(pane).toHaveAttribute('data-mp-inspector', 'task');
  await key('Escape');
  await expect(match).toHaveText('4 / 4');
  assert.deepEqual(await position(), end, 'manual scroll takes priority over re-centering the match');
  await show('10b-match');
  await dismiss.tap();
  await update(3);
  await update(4);
  await phoneHome(2);
  await expect(lane('R-104').locator('[data-row-news]')).toHaveAccessibleName(/11 条新变化/);
  await show('11-live');
  await app().locator('.wn-open-summary').tap();
  const summary = app().locator('.pop-digest');
  await expect(summary.locator('.wn-recent')).toContainText('复测通过');
  assert.ok((await summary.locator('.wn-recent').boundingBox()).width > 240);
  await show('12-summary');
  await button('关闭').tap();
  await rotate(1366, 768);
  await key('Home');
  await reachable(app().locator('.wn-head button:visible'));
  const entries = app().locator('.wn-aligned .wn-progress-entry');
  await expect(entries.first()).toBeAttached();
  assert.deepEqual(await entries.evaluateAll(es => es.flatMap(el => {
    const main = el.querySelector('.wn-entry-main');
    return main.offsetHeight > el.clientHeight || main.scrollWidth > main.clientWidth + 1
      ? [el.querySelector('[data-requirement]').dataset.requirement] : [];
  })), [], 'desktop alerts and actions must fit within their lanes');
  await expect(attr('row-news', 'R-104')).toContainText('11 条新变化');
  await show('13-index');
  await rotate(1440, 900);
  await key('Home');
  await app().locator('[data-record-layer]').click();
  const desktop = await read();
  const design = attr('material', 'DOC-101-DESIGN');
  await design.click();
  const paper = await pane.locator('.wn-paper').boundingBox();
  assert.ok(paper.width >= 600 && Math.abs(paper.x + paper.width / 2 - 720) < 3);
  assert.ok((await position()).firstLine < 340);
  await show('14-reader');
  await key('PageDown');
  assert.ok((await position()).top > 0);
  await key('Home');
  assert.equal((await position()).top, 0);
  await key('Escape');
  await expect(design).toBeFocused();
  await assertRestored(desktop, 'reader keyboard return');
  return { height, small, stageDrag, docDrag, versionOffset: before.top, searchOffset: lastHit.top,
    taskReturn: end.top, paperWidth: paper.width };
}
