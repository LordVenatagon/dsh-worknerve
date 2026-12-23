import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { expect } from '@playwright/test';

const px = lens => lens.z * lens.time * 48;
const near = (a, b, tolerance = .001) => assert.ok(Math.abs(a - b) < tolerance, a + ' versus ' + b);
export async function viewportJourney({ page, app, attr, read, point, assertRestored, key, snap }) {
  const root = app(), plane = root.locator('[data-plane]');
  const originalSurface = await root.elementHandle();
  const calendar = await plane.boundingBox();
  const initial = await read();
  const device = await page.evaluate(() => {
    const d = new Date();
    const two = n => ('0' + n).slice(-2);
    return [d.getFullYear(), two(d.getMonth() + 1), two(d.getDate())].join('-');
  });
  await expect(root).toHaveAttribute('data-today', device);
  near(initial.x / 48, Date.parse(device) / 86400000 + .5);
  const observation = await root.getAttribute('data-evaluation-day');
  const digest = await root.getAttribute('data-digest');
  async function clock(day, hour, minute) {
    const epoch = await page.evaluate(([d, h, m]) => +new Date(2026, 11, d, h, m), [day, hour, minute]);
    await page.clock.setFixedTime(new Date(epoch));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(root).toHaveAttribute('data-local-time', [hour, minute].map(n => String(n).padStart(2,'0')).join(':'));
  }
  await clock(15, 23, 59);
  await root.locator('[data-now]').first().click();
  await delay(490);
  const atMidnight = await read();
  const timestamp = root.locator('.wn-now');
  await expect(timestamp).toHaveText('23:59');
  const nowX = () => timestamp.evaluate(el => parseFloat(el.style.left));
  const left = await nowX();
  await clock(16, 0, 0);
  await expect(root).toHaveAttribute('data-today', '2026-12-16');
  await expect(timestamp).toHaveText('00:00');
  near((await nowX()) - left, px(atMidnight) / 1440, .1);
  await assertRestored(atMidnight, 'clock tick keeps the reading position');
  await expect(root).toHaveAttribute('data-evaluation-day', observation);
  await expect(root).toHaveAttribute('data-digest', digest);
  await snap('viewport-midnight');
  await key('Home');
  const home = await read();
  near(home.x / 48, Date.parse('2026-12-16') / 86400000 + .5);
  const location = attr('pin', 'PH-104-4');
  const anchor = await point(location);
  const wheel = async (xy, delta, modifier) => {
    await page.mouse.move(...xy);
    if (modifier) await page.keyboard.down(modifier);
    await page.mouse.wheel(0, delta);
    if (modifier) await page.keyboard.up(modifier);
    await delay(245);
  };
  const burst = async (delta, count, target = anchor) => {
    await page.mouse.move(...target);
    await page.keyboard.down('Control');
    for (let i = 0; i < count; i++) { await page.mouse.wheel(0, delta); await delay(33); }
    await page.keyboard.up('Control');
    await delay(460);
  };
  await burst(-120, 4);
  assert.ok(px(await read()) > px(home) * 6, 'wheel events during motion accumulate');
  await burst(120, 4);
  await assertRestored(home, 'reverse across the row density limit');
  await burst(240, 7);
  const fit = await read();
  await burst(240, 2);
  await assertRestored(fit, 'extra detents do not shrink the fitted overview');
  await burst(-240, 7);
  await assertRestored(home, 'reverse at the overview limit without overshooting');
  await wheel(anchor, -103);
  const scrolled = await read();
  assert.equal(scrolled.target, '');
  assert.equal(px(scrolled), px(home));
  assert.notEqual(scrolled.y, home.y);
  await key('Home');
  await wheel(anchor, -120, 'Alt');
  const dense = await read();
  near(px(dense), px(home));
  assert.ok(dense.z > home.z);
  near((await point(location))[1], anchor[1], 1.5);
  await key('Home');
  const ruler = await point(attr('date', '2026-12-17'));
  await wheel(ruler, -145);
  const wide = await read();
  assert.ok(px(wide) > px(home));
  assert.equal(wide.z, home.z);
  near((await point(attr('date', '2026-12-17')))[0], ruler[0], 1.5);
  await key('0');
  const all = await read();
  const xy = await point(attr('pin', 'PH-104-3'));
  // Install the recorder before sending the first wheel event.
  const measure = await root.evaluateHandle(el => ({ done: new Promise(resolve => {
    const frames = [], inputs = [];
    const at = performance.now();
    const listen = () => inputs.push(performance.now() - at);
    el.addEventListener('wheel', listen, true);
    function sample(t) {
      const mark = el.querySelector('[data-pin="PH-104-3"]')?.getBoundingClientRect();
      const { depth, timeScale, target } = el.dataset;
      frames.push({ t: t - at, z: +depth, time: +timeScale, target,
        x: mark && mark.x + mark.width / 2, y: mark && mark.y + mark.height / 2 });
      if (t - at < 920) requestAnimationFrame(sample);
      else { el.removeEventListener('wheel', listen, true); resolve({ frames, inputs }); }
    }
    requestAnimationFrame(sample);
  }) }));
  await page.mouse.move(...xy);
  await page.keyboard.down('Control');
  for (let i = 0; i < 5; i++) { await page.mouse.wheel(0, -48); await delay(58); }
  await page.keyboard.up('Control');
  const { frames, inputs } = await measure.evaluate(handle => handle.done);
  await measure.dispose();
  assert.equal(inputs.length, 5);
  const changing = frames.filter(f => f.z > all.z + .001);
  assert.ok(new Set(changing.map(f => f.z)).size > 5);
  const drift = Math.max(...changing.map(f => Math.hypot(f.x - xy[0], f.y - xy[1])));
  assert.ok(drift < 2, 'anchor drift was ' + drift);
  assert.ok(frames.every(f => !f.target), 'zoom alone never lands on a phase');
  const settled = await read();
  await snap('viewport-zoom');
  const band = attr('stage-span', 'PH-104-4');
  await band.press('Enter');
  await delay(490);
  await expect(root).toHaveAttribute('data-target', 'PH-104-4');
  await key('Escape');
  await assertRestored(settled, 'time band returns to the intermediate scale');
  await expect(band).toBeFocused();
  const req = attr('label', 'R-104');
  await req.click();
  await delay(450);
  const requirement = await read();
  const entry = attr('life-stage','PH-104-4').locator('[data-label="PH-104-4"]');
  await expect(entry).toContainText('迁移测试');
  await entry.click();
  await delay(450);
  const opening = await read();
  assert.equal(opening.target, 'PH-104-4');
  const position = attr('stage-list', 'R-104');
  await expect(position).toContainText('4/6');
  await position.click();
  await expect(attr('phase-choice', 'PH-104-4')).toHaveAttribute('aria-current','step');
  await attr('phase-choice','PH-104-5').press('Enter');
  await delay(450);
  await expect(root).toHaveAttribute('data-target', 'PH-104-5');
  await key('Escape');
  await assertRestored(opening, 'return from the named stage list');
  await expect(position).toBeFocused();
  const stagePoint = await point(attr('task-line', 'T-104-4-1'));
  const edge = [calendar.x + 12, stagePoint[1]];
  await burst(-120, 4, edge);
  const interval = await attr('duration', 'T-104-4-1').boundingBox();
  assert.ok(interval.x < calendar.x + calendar.width && interval.x + interval.width > calendar.x,
    'linked zoom at the left margin keeps work visible');
  assert.ok(px(await read()) > px(opening) * 2);
  await burst(8, 1, edge);
  await assertRestored(requirement, 'a fine wheel delta restores the parent even after zooming in');
  await expect(entry).toBeFocused();
  await root.locator('.wn-breadcrumb').click();
  await delay(450);
  await assertRestored(settled, 'explicit overview keeps the original scale');
  await req.click();
  await delay(450);
  await entry.click();
  await delay(450);
  await burst(-120, 2, stagePoint);
  assert.ok(px(await read()) > px(opening) * 2);
  await burst(120, 6, stagePoint);
  await assertRestored(requirement, 'inertia cannot skip the parent');
  await burst(8, 1, stagePoint);
  await assertRestored(settled, 'a second gesture restores the original scale');
  await expect(req).toBeFocused();
  await snap('viewport-wheel-return');
  await key('Home');
  const group = attr('stage-group', 'R-104');
  await group.press('Enter');
  await attr('phase-choice', 'PH-104-6').press('Enter');
  await delay(490);
  await expect(root).toHaveAttribute('data-target', 'PH-104-6');
  await key('Escape');
  await assertRestored(home, 'same-day detail');
  await expect(group).toBeFocused();
  const axis = root.getByLabel('缩放方式');
  await axis.press('ArrowDown');
  await expect(axis).toHaveValue('time');
  await axis.press('ArrowDown');
  await expect(axis).toHaveValue('density');
  await assertRestored(home, 'arrow keys edit the selector without moving the map');
  await attr('current', 'R-104').click();
  await delay(450);
  const stage = await read();
  const language = root.locator('[data-language]');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await language.click();
  await expect(root.locator('[data-language-option="auto"]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(language).toBeFocused();
  await assertRestored(stage, 'dismissing language options does not go back');
  await language.press('ArrowDown');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await expect(language).toBeFocused();
  await expect(root).toHaveAttribute('lang', 'en');
  await expect(root).toContainText('迁移测试');
  await expect(root).toContainText('Failed run');
  await expect(root).toHaveAttribute('data-digest', digest);
  await assertRestored(stage, 'language and system theme keep the open stage');
  await snap('viewport-english-dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(root).toHaveAttribute('data-theme', 'light');
  await language.click();
  await root.locator('[data-language-option="auto"]').click();
  await expect(root).toHaveAttribute('lang', 'zh-CN');
  await expect(root).toContainText('未通过记录');
  await assertRestored(stage, 'return to device language in place');
  const taskBand = attr('duration', 'T-104-4-1');
  await taskBand.press('Enter');
  await expect(root).toHaveAttribute('data-target', 'T-104-4-1');
  await key('Escape');
  await assertRestored(stage, 'restore the specific task interval');
  await expect(taskBand).toBeFocused();
  await key('=');
  const magnified = await read();
  assert.ok(px(magnified) > px(stage));
  assert.equal(magnified.target, stage.target);
  await key('-');
  await assertRestored(stage, 'a hidden density selector cannot disable the local time controls');
  const [x, y] = await point(attr('task-line', 'T-104-4-1'));
  async function pull(distance) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - distance, y, { steps: 10 });
  }
  await pull(55);
  await expect(attr('preview-stage', 'PH-104-5')).toContainText('继续滑动');
  await page.mouse.up();
  await delay(280);
  await assertRestored(stage, 'short pull recoils');
  await pull(244);
  await expect(attr('preview-stage', 'PH-104-5')).toContainText('松开切换');
  await page.mouse.move(x - 186, y);
  await page.mouse.up();
  await delay(350);
  await assertRestored(stage, 'reversal does not visit');
  await pull(320);
  await expect(attr('preview-stage', 'PH-104-5')).toContainText('松开切换');
  await snap('viewport-pull');
  await page.mouse.up();
  await delay(460);
  assert.equal((await read()).target, 'PH-104-5');
  await key('Escape');
  await assertRestored(stage, 'one swipe, one visit');
  await key('Escape');
  await assertRestored(home, 'exit without a phantom bookmark');
  // Two-finger input on a phase should only adjust the view.
  const touch = await page.context().newCDPSession(page);
  const send = (type, d) => touch.send('Input.dispatchTouchEvent', {
    type, touchPoints: d ? [1, -1].map((sign, i) => ({ x: anchor[0] + d * sign, y: anchor[1], id: i + 1 })) : []
  });
  await send('touchStart', 32);
  for (const d of [39, 49, 55, 63, 73]) { await send('touchMove', d); await delay(40); }
  await send('touchEnd', 0);
  await touch.detach();
  await delay(340);
  const pinched = await read();
  assert.equal(pinched.target, '');
  assert.ok(px(pinched) > px(home) * 1.9);
  await key('Home');
  await assertRestored(home, 'reset pinch');
  assert.ok(await originalSurface.evaluate(el => el.isConnected), 'the live workspace stayed mounted through the clock change');
  await originalSurface.dispose();

  await page.setViewportSize({ width: 390, height: 844 });
  await delay(300);
  await key('Home');
  const pinch = await page.context().newCDPSession(page);
  async function reversePinch(x, y, spans, outward) {
    const initial = await read();
    const move = async (type, radius) => {
      const touchPoints = radius ? [-1, 1].map((sign,i) => ({ x: x + radius * sign, y, id: i + 1 })) : [];
      await pinch.send('Input.dispatchTouchEvent', { type, touchPoints });
      await delay(55);
    };
    for (const [index, path] of [spans, [...spans].reverse()].entries()) {
      await move('touchStart', path[0]);
      for (const radius of path.slice(1)) await move('touchMove', radius);
      await move('touchEnd');
      if (index === 0) {
        const ratio = px(await read()) / px(initial);
        assert.ok(outward ? ratio < .2 : ratio > 1.1, 'the forward pinch actually zoomed');
      }
    }
    await assertRestored(initial, 'reverse the complete pinch including opposite finger updates');
  }
  const [cx, cy] = await point(plane);
  await reversePinch(cx, cy + 90, [120,110,100,80,60,40,25,10], true);
  await reversePinch(cx - 16, cy - 90, [166,148,120,98,75,60,45,30,15], true);
  await band.press('Enter');
  await delay(500);
  const [tx, ty] = await point(attr('task-line', 'T-104-4-1'));
  await reversePinch(tx, ty, [90,95,98,102,110,124], false);
  await reversePinch(tx, ty, [80,84,87,90], false);
  await pinch.detach();
  await key('Escape');

  // A caption click can pass even while a neighbouring hit box covers
  // the visible event. Check the glyph centres, then use real mouse/touch.
  const markerHits = [];
  const failed = 'CHECK-T-104-4-4-failed';
  for (const width of [1440, 780, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await delay(250);
    await key('Home');
    await band.press('Enter');
    await delay(510);
    const glyph = attr('tick', failed).locator('i');
    await glyph.scrollIntoViewIfNeeded();
    const positions = await root.locator('button.wn-occurrence').evaluateAll(buttons => buttons.map(b => {
      const box = (b.querySelector('i') ?? b).getBoundingClientRect();
      const x = box.left + box.width / 2, y = box.top + box.height / 2;
      const hit = document.elementFromPoint(x, y)?.closest('button');
      return { id: b.dataset.marker ?? b.dataset.recordGroup, x, y, correct: hit === b };
    }));
    assert.ok(positions.length >= 9, 'expected visible records at ' + width);
    assert.deepEqual(positions.filter(item => !item.correct), [], 'every visible marker is directly clickable at ' + width);
    const pin = positions.find(item => item.id === failed);
    assert.ok(pin);
    if (width === 390) await page.touchscreen.tap(pin.x, pin.y);
    else await page.mouse.click(pin.x, pin.y);
    await expect(root).toHaveAttribute('data-event', failed);
    await expect(attr('record', failed)).toBeVisible();
    await key('Escape');
    await expect(root).toHaveAttribute('data-target', 'PH-104-4');
    markerHits.push({ width, positions });
    if (width === 390) {
      const cluster = attr('task-line', 'T-104-4-3').locator('[data-record-group]');
      await cluster.press('Enter');
      await expect(root).toHaveAttribute('data-event', '');
      const choice = 'CHECK-T-104-4-3-failed';
      await attr('record-choice', choice).press('Enter');
      await expect(root).toHaveAttribute('data-event', choice);
      await key('Escape');
      await expect(cluster).toBeFocused();
    }
    await key('Escape');

    // A precise start can collide with a day-level deadline even at the
    // default phone scale. A tap on the bracket must read the start log.
    await key('Home');
    const review = attr('stage-span', 'PH-108-1').first();
    // Personal ordering can put this requirement above the first screen.
    // Scroll the calendar to its heading, including on the taller phone rows.
    const [cx, cy] = await point(plane);
    const [, heading] = await point(attr('label', 'R-108'));
    await page.mouse.move(cx, cy);
    await page.mouse.wheel(0, Math.round(heading - cy));
    await expect(review).toBeInViewport({ ratio: 1 });
    await review.press('Enter');
    await expect(root).toHaveAttribute('data-target', 'PH-108-1');
    // The destination id is set on the first flight frame. Measure the
    // actual hit coordinates only once the stage has settled.
    await expect(attr('work-scroll', 'PH-108-1')).toHaveCSS('opacity', '1');
    if (width !== 390) for (let i = 0; i < 4; i++) {
      await page.keyboard.press('[');
      await delay(170);
    }
    const id = 'LOG-task-started-T-108-1-2';
    const bracket = attr('marker', id);
    await bracket.scrollIntoViewIfNeeded();
    const [bx, by] = await point(bracket);
    const deadline = attr('deadline', 'T-108-1-2');
    const [dx, dy] = await point(deadline);
    assert.ok(Math.abs(dx - bx) < 22 && Math.abs(dy - by) >= 24, 'separate the close start and deadline at ' + width);
    if (width === 390) await page.touchscreen.tap(bx - 2.5, by);
    else await page.mouse.click(bx - 2.5, by);
    await expect(root).toHaveAttribute('data-event', id);
    await key('Escape');
    await expect(bracket).toBeFocused();
    await deadline.click();
    await expect(root).toHaveAttribute('data-target', 'T-108-1-2');
    await expect(root).toHaveAttribute('data-event', '');
    await key('Escape');
    await key('Escape');
  }
  const delays = frames.slice(1).map((f, i) => f.t - frames[i].t).sort((a,b) => a - b);
  return { device, calendar, markerHits, drift, firstResponse: changing[0].t - inputs[0],
    p95: delays[Math.floor(delays.length * .95)], frames, home, settled, pinched };
}
