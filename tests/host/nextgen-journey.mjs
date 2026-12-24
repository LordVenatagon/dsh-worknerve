// Exercise the real Web host in a new isolated trial. In particular, leave
// an older failure selected while the source delivers the repair and retest.
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { expect } from '@playwright/test';

export async function migrationJourney({ page, app, attr, button, read, assertRestored, key, point, snap, recording }) {
  const failed = 'CHECK-T-104-4-4-failed', passed = 'CHECK-T-104-4-4-passed';
  const repair = 'REPAIR-T-104-4-4-2026-12-16', delivery = 'DELIVERY-T-104-3-3-2026-12-16';
  const first = 'TEST-FAILED-T-104-4-4-2026-12-14';
  const second = 'TEST-FAILED-T-104-4-4-2026-12-15';
  const click = async (el, ms = 480) => {
    await el.click();
    await delay(ms);
  };
  const sameX = async (a, b, name) => {
    const [x] = await point(a), [y] = await point(b);
    assert.ok(Math.abs(x - y) <= 1, name + ': ' + x + ' ' + y);
  };
  const observe = async (version) => {
    const before = performance.now();
    await button('合成数据与连接').click();
    await page.locator('#mp-next-btn').click();
    await expect(app()).toHaveAttribute('data-version', String(version));
    const ms = performance.now() - before;
    await delay(recording ? 850 : 260);
    return ms;
  };
  const select = async (id) => {
    await expect(app()).toHaveAttribute('data-event', id);
    await expect(attr('record', id)).toHaveAttribute('aria-current', 'step');
  };
  const revisit = async name => {
    const entry = attr('visit-event', passed);
    await expect(entry).toContainText('第 4 轮 · 通过');
    await expect(entry).toContainText('staging · migration-2026.12.16');
    await expect(entry).toContainText('另有 2 个版本未通过');
    await expect(entry).toContainText('17:12:00');
    const area = app().locator('#mp-inspector .wn-reading');
    await entry.focus();
    const before = await area.evaluate(el => el.scrollTop);
    await snap(name);
    await key('Enter');
    await select(passed);
    await expect(app().locator('#mp-inspector')).toHaveCount(0);
    await expect(attr('work-row', 'T-104-4-4')).toHaveAttribute('data-state', '结果不一致');
    await key('Escape');
    await expect(entry).toBeFocused();
    assert.equal(await area.evaluate(el => el.scrollTop), before, 'return to the reading offset and the exact source');
  };
  const compareBuilds = async (name, run) => {
    const phase = await read();
    const focus = attr('spot', 'T-104-4-4');
    await expect(focus).toContainText('结果不一致');
    await focus.click();
    const panel = app().locator('#mp-inspector'), results = panel.locator('[data-results]');
    await expect(results).toContainText('负责人 许澄');
    await expect(results.locator('[data-visit-event]')).toHaveCount(3);
    for (const [id, version, round, state] of [[passed, '16', '4', '通过'], [second, '15', '2', '未通过'], [first, '14', '1', '未通过']]) {
      const row = results.locator('[data-visit-event="' + id + '"]');
      await expect(row).toContainText('migration-2026.12.' + version);
      await expect(row).toContainText('第 ' + round + ' 轮');
      await expect(row.locator('b')).toHaveText(state);
    }
    await expect(panel).toContainText('测试记录 · 共 4 轮');
    await expect(panel.locator('[data-target="' + failed + '"]')).toContainText('3 条回执缺失');
    const decision = panel.locator('[data-target="T-104-5-1"]');
    await expect(decision).toBeInViewport({ ratio: .95 });
    assert.ok(await panel.locator('.wn-reading').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await snap(name);
    const entry = results.locator('[data-visit-event="' + run + '"]');
    await click(entry);
    await select(run);
    await key('Escape');
    await expect(entry).toBeFocused();
    await decision.click();
    await expect(panel).toContainText('何川');
    await expect(panel.locator('[data-target="T-104-4-2"]')).toContainText('受阻');
    await key('Escape');
    await expect(decision).toBeFocused();
    await key('Escape');
    await assertRestored(phase, 'builds, execution and release return to the same verification phase');
  };
  const checkVisible = async el => {
    await expect(el).toBeInViewport({ ratio: .95 });
    assert.ok(await el.evaluate(n => {
      const box = n.getBoundingClientRect();
      return n.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
    }), 'click target is covered: ' + el);
  };
  const checkDate = async (id, date) => {
    const pin = attr('pin', id);
    await expect(pin).toBeInViewport({ ratio: .95 });
    const [x, y] = await point(pin);
    const board = await app().locator('[data-plane]').boundingBox();
    const lens = await read();
    const expected = board.x + board.width / 2 + ((Date.parse(date) / 86400000 + .5) * 48 - lens.x) * lens.z * lens.time;
    assert.ok(Math.abs(x - expected) <= 1, id + ' still uses the calendar date');
    // A one-day interval owns its interior date. Both a standalone date
    // and the exact point within a band must hit the intended stage.
    assert.ok(await pin.evaluate((n, { x, y, id }) => {
      const owner = n.closest('button');
      return owner?.dataset.place === id && owner === document.elementFromPoint(x, y)?.closest('button');
    }, { x, y, id }), 'date is covered or points to a different stage ' + id);
  };
  const checkDay = async () => {
    const before = await read();
    const shared = attr('stage-group', 'R-104'), later = attr('label','PH-104-6');
    await checkVisible(shared);
    await expect(shared).toHaveAccessibleName(/发布决策.*运行与复盘/);
    const phone = page.viewportSize().width <= 600;
    if (!phone) {
      await expect(later).toContainText('同日');
      await checkVisible(later);
    }
    await page.mouse.move(...await point(shared));
    await page.mouse.wheel(0, -110);
    await delay(280);
    await expect(app()).toHaveAttribute('data-target','');
    await page.mouse.wheel(0, 110);
    await delay(280);
    await assertRestored(before, 'scroll past a shared date without entering');
    await click(shared, 160);
    await checkVisible(attr('phase-choice','PH-104-6'));
    await click(attr('phase-choice','PH-104-5'));
    await expect(app()).toHaveAttribute('data-target','PH-104-5');
    await checkDate('PH-104-5', '2026-12-17');
    await key('Escape');
    await assertRestored(before, 'choose a phase and return to the same calendar');
    // Phone lanes keep the current and next stop. The full lifecycle
    // exposes the peer with its own name and the same planned date.
    if (phone) {
      await click(attr('map-req', 'R-104'));
      await expect(attr('label', 'PH-104-5')).toContainText('12/17');
      await expect(later).toContainText('运行与复盘');
      await expect(later).toContainText('12/17');
      await later.scrollIntoViewIfNeeded();
      await checkVisible(later);
    }
    await click(later);
    await expect(app()).toHaveAttribute('data-target','PH-104-6');
    await expect(attr('pin','PH-104-5')).toHaveCount(0);
    await checkDate('PH-104-6', '2026-12-17');
    await key('Escape');
    if (phone) await key('Escape');
    await assertRestored(before, 'the other same-day phase also returns');
  };
  const home = await read();
  await snap('journey-01-work');
  const current = attr('current', 'R-104');
  const risk = app().locator('.wn-entry-stage:has([data-current="R-104"]) .wn-stage-risk');
  await expect(current).toHaveAccessibleName(/迁移测试.*1 未通过.*1 受阻/);
  await expect(risk).toHaveText('1 未通过 · 1 受阻');
  await checkVisible(risk);
  await checkDay();
  await click(attr('requirement', 'R-104'));
  await expect(attr('life-stage', 'PH-104-4')).toContainText('数据一致性检查');
  await sameX(attr('life-pin', 'T-104-3-1'), attr('pin', 'PH-104-3'), 'development actual date');
  await sameX(attr('life-pin', 'T-104-4-1'), attr('pin', 'PH-104-4'), 'regression plan');
  await expect(attr('life-stage','PH-104-1').locator('.wn-life-duration')).toHaveCount(0);
  await snap('journey-02-delivery');
  const lifecycle = await read();
  const peer = attr('phase', 'PH-104-6');
  await checkVisible(peer);
  await click(peer);
  await expect(app()).toHaveAttribute('data-target', 'PH-104-6');
  await key('Escape');
  await assertRestored(lifecycle, 'same-date lifecycle text keeps its own identity');
  await key(']');
  await sameX(attr('life-pin', 'T-104-3-1'), attr('pin', 'PH-104-3'), 'after changing calendar scale');
  await key('Home');
  await assertRestored(home, 'home after lifecycle');
  await key('0');
  const all = await read();
  const row = app().locator('.wn-entry').filter({ has: page.locator('[data-current="R-104"]') });
  const box = await row.boundingBox();
  const plane = await app().locator('[data-plane]').boundingBox();
  await page.mouse.move(plane.x + plane.width * .4, box.y + box.height / 2);
  const labels = attr('overview-row','R-104').locator('[data-overview-stage]');
  await expect(labels).toHaveCount(6);
  for (const label of await labels.all()) {
    const b = await label.boundingBox();
    assert.ok(b.y >= box.y - 1 && b.y + b.height <= box.y + box.height + 1, 'stage choices stay in the pointed row');
  }
  const bounds = await attr('summary', 'R-104').boundingBox();
  for (const name of await labels.all()) {
    const b = await name.boundingBox();
    assert.ok(b.x + b.width <= bounds.x || bounds.x + bounds.width <= b.x, 'phase names do not overlap the delivery');
  }
  await snap('journey-03-overview');
  const development = attr('overview-stage', 'PH-104-3');
  await checkVisible(development);
  await page.mouse.move(...await point(development), { steps: 5 });
  await click(development);
  await expect(app()).toHaveAttribute('data-target','PH-104-3');
  await expect(app().locator('[data-work-row]')).toHaveCount(4);
  await expect(attr('next-task', 'T-104-4-4')).toContainText('未通过');
  await expect(attr('next-task', 'T-104-4-2')).toContainText('受阻');
  await sameX(attr('deadline','T-104-3-1'), attr('pin','PH-104-3'), 'docked calendar');
  await expect(attr('marker','DOC-104-1')).toHaveCount(0);
  await checkVisible(attr('caption','DOC-104-DESIGN'));
  await snap('journey-04-development');
  const dev = await read();
  await click(attr('map-task','T-104-3-3'));
  await expect(app().locator('[data-task-line]')).toHaveCount(1);
  await expect(app().locator('[data-parent-line]')).toHaveCount(0);
  await click(attr('object','DOC-104-DESIGN'), 250);
  await expect(app().locator('#mp-inspector')).toContainText('支付流水号 + 回执编号');
  await expect(app().locator('#mp-inspector')).toContainText('v1.3');
  await snap('journey-05-basis');
  await key('Escape'); await key('Escape');
  await assertRestored(dev, 'return to development');
  const track = attr('task-line', 'T-104-3-3');
  await page.mouse.move(...await point(track));
  await page.keyboard.down('Shift');
  await page.mouse.wheel(0, 104);
  await expect(attr('preview-stage','PH-104-4')).toContainText('数据一致性检查');
  const filling = app().locator('.wn-adjacent[data-filling]');
  await expect(filling).toHaveAttribute('data-go', 'PH-104-4');
  const fraction = await filling.evaluate(el => parseFloat(getComputedStyle(el, '::before').width) / el.offsetWidth);
  assert.ok(fraction > 0 && fraction < 1, 'only the approached stage shows partial progress');
  await delay(610);
  await expect(app().locator('[data-preview-stage]')).toHaveCount(0);
  await expect(filling).toHaveCount(0);
  await assertRestored(dev, 'recoil without committing the phase');
  for (const d of [95, 95, 95, 85, 62, 40, 28, 16, 8]) { await page.mouse.wheel(0, d); await delay(26); }
  await page.keyboard.up('Shift');
  await delay(620);
  await expect(app()).toHaveAttribute('data-target', 'PH-104-4');
  await expect(attr('work-row', 'T-104-4-2')).toContainText('缺少全量快照');
  await checkVisible(attr('caption', failed));
  await snap('journey-06-testing');
  const test = await read();
  await click(attr('caption', failed));
  await select(failed);
  await expect(app().locator('[data-task-line]')).toHaveCount(1);
  await expect(attr('moment', first)).toContainText('128 条回执缺失');
  await expect(attr('moment', second)).toContainText('12 条回执缺失');
  await expect(attr('moment', failed)).toContainText('3 条回执缺失');
  await expect(attr('moment', failed).locator('time')).toHaveAttribute('datetime', /T03:20:00/);
  await checkVisible(attr('record', failed));
  const selected = await read();
  const anchor = await point(attr('record', failed));
  const clock = await point(attr('marker', failed));
  const positions = [], observations = [];
  await snap('journey-07-failure');
  for (const version of [2, 3, 4]) {
    observations.push(await observe(version));
    await select(failed);
    await assertRestored(selected, 'reading during revision ' + version);
    const position = await point(attr('record', failed));
    positions.push(position);
    assert.deepEqual(position, anchor, 'reading position on update');
    assert.deepEqual(await point(attr('marker', failed)), clock, 'source instant on update');
    if (version === 3) {
      await expect(attr('moment', repair)).toContainText('等待一致性复测');
      await expect(attr('moment', passed)).toHaveCount(0);
      await expect(attr('work-row','T-104-4-4')).toHaveAttribute('data-state', '未通过');
      await snap('journey-08-handoff');
    }
  }
  await expect(attr('work-row','T-104-4-4')).toHaveAttribute('data-state', '结果不一致');
  await expect(attr('moment', passed)).toContainText('均为 0 条');
  await expect(attr('moment', passed).locator('[data-object="DOC-104-RETEST"]')).toBeVisible();
  await expect(attr('moment', passed).locator('[data-object="EVD-104-RETEST"]')).toBeVisible();
  await expect(attr('test-scope','staging|migration-2026.12.16')).toContainText('通过');
  await expect(attr('test-scope','staging|migration-2026.12.15')).toContainText('未通过');
  await expect(attr('test-scope','staging|migration-2026.12.14')).toContainText('未通过');
  await snap('journey-09-retest');
  await click(attr('same-version', passed));
  await select(passed);
  await click(attr('object', 'DOC-104-RETEST'));
  await expect(app().locator('#mp-inspector')).toContainText('migration-2026.12.16');
  await revisit('journey-report-to-selected-run');
  await key('Escape'); await key('Escape'); await select(failed);
  await click(attr('record', repair));
  await click(attr('related', delivery));
  await select(delivery);
  await expect(app()).toHaveAttribute('data-task', 'T-104-3-3');
  await expect(attr('record','SELF-CHECK-T-104-3-3-2026-12-16')).toContainText('6 条样本');
  await snap('journey-10-mapping');
  await click(attr('object','DOC-104-MAPPING-CHANGE'));
  await expect(app().locator('#mp-inspector')).toContainText('第三轮');
  await expect(app().locator('#mp-inspector')).toContainText('缺失原因仍待核实');
  await key('Escape');
  await click(attr('object','EVD-104-REPAIR'));
  await expect(app().locator('#mp-inspector')).toContainText('3 条回执');
  await key('Escape'); await key('Escape'); await select(repair);
  await key('Escape'); await select(failed);
  await assertRestored(selected, 'back through exact repair to exact run');
  assert.deepEqual(await point(attr('record', failed)), anchor);
  await click(attr('add-event', failed), 160);
  await key('Control+k');
  const boxInput = page.getByRole('combobox', { name: '搜索业务对象' });
  await boxInput.fill('DOC-104-DESIGN');
  await expect(attr('search-compare','document/DOC-104-DESIGN')).toBeVisible();
  await boxInput.press('Control+Enter');
  await expect(attr('search-compare','document/DOC-104-DESIGN')).toHaveAttribute('aria-pressed','true');
  await key('Escape');
  await expect(attr('compare','document/DOC-104-DESIGN')).toBeVisible();
  await expect(attr('compare','event/' + failed)).toBeVisible();
  await select(failed);
  await snap('journey-11-compare');
  await click(button('清空共同观察'), 240);
  // Widen only the timeline without leaving this task. Linked zoom-out
  // at the fitted scale now deliberately restores the saved overview.
  await key('[');
  await expect(app()).toHaveAttribute('data-task', 'T-104-4-4');
  await click(attr('label', 'PH-104-4').first());
  await assertRestored(test, 'return to the test workspace explicitly');
  await compareBuilds('journey-builds', second);
  await key('Shift+ArrowRight');
  const readiness = attr('readiness','PH-104-4');
  await expect(readiness).toContainText('1 / 4 项通过');
  await expect(readiness).toHaveAttribute('data-check-coverage', 'complete');
  await expect(readiness.locator('[data-ready-go]')).toHaveCount(3);
  await expect(attr('check-phase','PH-104-4')).toContainText('仍需发布决策');
  await expect(attr('ready-go','T-104-4-4')).toContainText('结果不一致');
  await expect(app().locator('[data-shared="DOC-104-RELEASE"]')).toHaveCount(1);
  await expect(app().locator('[data-marker="DOC-104-RELEASE"]')).toHaveCount(0);
  await snap('journey-12-release');
  await click(attr('ready-go','T-104-4-2'));
  await expect(app()).toHaveAttribute('data-task','T-104-4-2');
  await expect(attr('go','T-104-5-3')).toContainText('受阻');
  await key('Escape'); await key('Escape');
  await assertRestored(test, 'Esc retraces the actual visit to release');
  await key('Escape');
  await assertRestored(dev, 'return to the visited development stage');
  await key('Escape');
  await assertRestored(all, 'return to the original overview');
  await key('Home');
  await expect(app().locator('[data-mine-toggle]')).toContainText('6');
  await click(attr('current', 'R-104'));
  const phone = { width: 390, height: 844 };
  await page.setViewportSize(phone);
  await delay(380);
  await click(attr('map-task', 'T-104-4-4'));
  const work = app().locator('[data-work-scroll]');
  const run = attr('record', failed);
  for (const id of [failed, passed]) await checkVisible(attr('caption', id));
  for (const id of [first, second]) await expect(attr('tick', id)).toHaveCount(1);
  await click(attr('caption', failed));
  await select(failed);
  await checkVisible(run);
  const widths = [320, 375, 390, 768, 780, 820, 900, 959, 960, 1024, 1181, 1280, 390];
  for (const width of widths) {
    await page.setViewportSize({ width, height: width === 780 || width === 900 ? 740 : phone.height });
    await delay(170);
    const layout = await app().evaluate(el => ({
      left: el.scrollLeft, width: el.clientWidth, content: el.scrollWidth,
      header: el.querySelector('.wn-head').scrollWidth, legend: el.querySelector('.wn-legend')?.scrollWidth,
    }));
    if (width <= 600) await checkVisible(button('地图工具'));
    else assert.ok(layout.legend, 'wide layouts keep the legend and controls');
    assert.ok(!layout.left && Math.max(layout.header, layout.legend ?? 0, layout.content) <= layout.width,
      'no spill or horizontal jump after updates at ' + width + ': ' + JSON.stringify(layout));
    await select(failed);
    if (width >= 768 && width < 960) {
      await work.evaluate(el => { el.scrollTop = el.scrollHeight; });
      await delay(180);
      const content = await work.boundingBox(), tools = await app().locator('.wn-zoom').boundingBox();
      assert.ok(content.y + content.height <= tools.y + 1, 'bottom controls leave the last line readable');
      const add = attr('add-event', failed);
      await checkVisible(add);
      if (width === 780) {
        await click(add, 230);
        await expect(attr('compare', 'event/' + failed)).toBeVisible();
        await click(button('清空共同观察'), 230);
      }
    }
  }
  await work.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await delay(260);
  const content = await work.boundingBox();
  assert.ok(content.y + content.height <= phone.height + 1, 'the last line stays in the viewport');
  await checkVisible(button('地图工具'));
  await button('地图工具').click();
  for (const name of ['拉近', '返回总览', '查看全部范围', '全景导航']) await checkVisible(button(name));
  await key('Escape');
  await select(failed);
  await checkVisible(attr('map-task', 'T-104-4-4'));
  await checkVisible(attr('object', 'DOC-104-RETEST'));
  await snap('journey-13-mobile');
  await click(attr('object', 'DOC-104-RETEST'));
  await expect(app().locator('#mp-inspector')).toContainText('migration-2026.12.16');
  await revisit('journey-report-to-other-run');
  await key('Escape');
  await select(failed);
  await key('Home');
  await checkVisible(attr('map-req', 'R-113'));
  await expect(attr('inline', 'R-113').locator('[data-plan]')).toHaveText('交付超期 6 天');
  await expect(attr('inline', 'R-104')).toContainText('结果不一致');
  await checkVisible(attr('spot', 'DOC-101-DESIGN').or(attr('spot', 'EVD-REV2-R101-1')));
  await snap('journey-14-phone-home');
  // A notification can be the first entry. Return via the proof to
  // the same filtered list, even when the pass is in another branch.
  const overview = await read();
  await click(attr('inline', 'R-104').locator('.wn-inline-note'));
  await compareBuilds('journey-phone-builds', passed);
  await key('Escape');
  await assertRestored(overview, 'return from the overview alert');
  await app().locator('.wn-updated').click();
  const query = app().locator('.pop-updates').getByRole('searchbox', { name: '筛选本清单' });
  await query.fill('EVD-104-RETEST');
  const proof = attr('reading', 'EVD-104-RETEST');
  await proof.click();
  await expect(app().locator('#mp-inspector')).toContainText('17:12:05');
  await revisit('journey-proof-to-run');
  await key('Escape');
  await expect(query).toHaveValue('EVD-104-RETEST');
  await expect(proof).toBeFocused();
  await key('Escape');
  await assertRestored(overview, 'proof through program history');
  await checkDay();
  await click(attr('map-req', 'R-104'));
  await page.mouse.move(...await point(work));
  await page.mouse.wheel(0, 237);
  await delay(360);
  const lifecycleScroll = await work.evaluate(el => el.scrollTop);
  assert.ok(lifecycleScroll > 0);
  const testing = attr('life-stage', 'PH-104-4').locator('[data-label="PH-104-4"]');
  await checkVisible(testing);
  const nameAt = await point(testing);
  await click(testing);
  await expect(app()).toHaveAttribute('data-target', 'PH-104-4');
  await key('Escape');
  await expect(attr('work-scroll', 'R-104')).toBeVisible();
  assert.equal(await work.evaluate(el => el.scrollTop), lifecycleScroll, 'restore only on the mounted lifecycle');
  assert.deepEqual(await point(testing), nameAt, 'the selected row returns to the original pixel');
  await key('Home');
  await page.setViewportSize({ width: 780, height: 740 });
  await key('Home');
  await checkDay();
  // No other interaction should be necessary to remember a reading offset.
  await page.setViewportSize({ width: 1060, height: 505 });
  await key('Home');
  await click(attr('current', 'R-104'));
  await page.mouse.move(...await point(work));
  await page.mouse.wheel(0, 170);
  await delay(560);
  const scrollBefore = await work.evaluate(el => el.scrollTop);
  assert.ok(scrollBefore > 0);
  const atRest = await page.evaluate(() => Object.keys(sessionStorage)
    .filter(k => k.startsWith('worknerve.nextgen.scene.')).map(k => JSON.parse(sessionStorage.getItem(k)).camera));
  assert.ok(atRest.some(c => c.key === 'PH-104-4' && c.scroll === scrollBefore));
  const refreshStage = async () => {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await delay(1350);
    if (!await app().isVisible()) await button('需求动态').click();
    await expect(attr('work-scroll', 'PH-104-4')).toBeVisible({ timeout: 18000 });
    await delay(420);
    return work.evaluate(el => el.scrollTop);
  };
  assert.equal(await refreshStage(), scrollBefore, 'a scroll-only bookmark survives reload');
  await key('Shift+ArrowRight');
  await expect(attr('work-scroll', 'PH-104-5')).toBeVisible();
  assert.equal(await work.evaluate(el => el.scrollTop), 0, 'another phase starts at its own top');
  await key('Escape');
  assert.equal(await work.evaluate(el => el.scrollTop), scrollBefore, 'restore the same row after visiting release');
  await page.mouse.move(...await point(work));
  await page.mouse.wheel(0, -65);
  await page.waitForFunction(top => document.querySelector('[data-work-scroll]')?.scrollTop < top, scrollBefore);
  const lastScroll = await work.evaluate(el => el.scrollTop);
  assert.ok(lastScroll > 0 && lastScroll < scrollBefore);
  assert.equal(await refreshStage(), lastScroll, 'capture the final scroll even on an immediate reload');
  await page.setViewportSize({ width: 1440, height: 900 });
  await key('Home');
  await key('Control+k');
  const phrase = '异常回滚步骤';
  await page.getByRole('combobox', { name: '搜索业务对象' }).fill(phrase);
  await click(app().locator('.wn-result-snippet').first());
  await expect(app().locator('#mp-inspector')).toContainText(phrase);
  const memory = () => page.evaluate(() => Object.keys(sessionStorage)
    .filter(k => k.startsWith('worknerve.nextgen.scene.')).map(k => sessionStorage.getItem(k) ?? '').join(''));
  const encoded = await memory();
  assert.ok(encoded.includes('DOC-104-RELEASE') && !encoded.includes(phrase) && !encoded.includes('"match"'));
  await page.evaluate(() => { location.hash = 'wnw-r101'; });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await delay(1350);
  const atlas = page.locator('[data-atlas-app]');
  if (!await atlas.isVisible()) await button('需求动态').click();
  await expect(atlas).toBeVisible({ timeout: 18000 });
  assert.equal(await memory(), '', 'explicit fallback discards all map observation keys');
  return { anchor, positions, clock, observations, widths, scrollBefore, lastScroll, lifecycleScroll, legacyCleared: true };
}
