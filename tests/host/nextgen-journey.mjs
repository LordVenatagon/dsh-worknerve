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
  const checkVisible = async el => {
    await expect(el).toBeInViewport({ ratio: .95 });
    assert.ok(await el.evaluate(n => {
      const box = n.getBoundingClientRect();
      return n.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
    }), 'click target is covered: ' + el);
  };
  const home = await read();
  await snap('journey-01-work');
  await click(attr('requirement', 'R-104'));
  await expect(attr('life-stage', 'PH-104-4')).toContainText('数据一致性检查');
  await sameX(attr('life-pin', 'T-104-3-1'), attr('pin', 'PH-104-3'), 'development actual date');
  await sameX(attr('life-pin', 'T-104-4-1'), attr('pin', 'PH-104-4'), 'regression plan');
  await expect(attr('life-stage','PH-104-1').locator('.wn-life-duration')).toHaveCount(0);
  await snap('journey-02-delivery');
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
  await snap('journey-03-overview');
  const development = attr('overview-stage', 'PH-104-3');
  await checkVisible(development);
  await page.mouse.move(...await point(development), { steps: 5 });
  await page.mouse.wheel(0, -160);
  await delay(510);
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
  await delay(610);
  await expect(app().locator('[data-preview-stage]')).toHaveCount(0);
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
  const boxInput = page.getByRole('combobox');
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
  await key('-');
  await assertRestored(test, 'zoom out to test workspace');
  await key('Shift+ArrowRight');
  await expect(attr('readiness','PH-104-4')).toContainText('1 / 4 项通过');
  await expect(attr('ready-go','T-104-4-4')).toContainText('结果不一致');
  await expect(app().locator('[data-shared="DOC-104-RELEASE"]')).toHaveCount(1);
  await expect(app().locator('[data-marker="DOC-104-RELEASE"]')).toHaveCount(0);
  await snap('journey-12-release');
  await click(attr('ready-go','T-104-4-2'));
  await expect(app()).toHaveAttribute('data-task','T-104-4-2');
  await expect(attr('go','T-104-5-3')).toContainText('受阻');
  await key('Escape'); await key('Escape');
  await assertRestored(test, 'Esc retraces the actual visit to release');
  await key('-');
  await assertRestored(all, 'zooming out skips siblings and restores the original overview');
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
  const widths = [320, 375, 390, 768, 1024, 1181, 1280, 390];
  for (const width of widths) {
    await page.setViewportSize({ width, height: phone.height });
    await delay(170);
    const layout = await app().evaluate(el => ({
      left: el.scrollLeft, width: el.clientWidth, content: el.scrollWidth,
      header: el.querySelector('.wn-head').scrollWidth, legend: el.querySelector('.wn-legend').scrollWidth,
    }));
    assert.ok(!layout.left && Math.max(layout.header, layout.legend, layout.content) <= layout.width,
      'no spill or horizontal jump after updates at ' + width + ': ' + JSON.stringify(layout));
    await select(failed);
  }
  await work.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await delay(260);
  const content = await work.boundingBox(), tools = await app().locator('.wn-zoom').boundingBox();
  assert.ok(content.y + content.height <= tools.y + 1, 'bottom controls leave the last line readable');
  await checkVisible(attr('map-task', 'T-104-4-4'));
  await checkVisible(attr('object', 'DOC-104-RETEST'));
  await snap('journey-13-mobile');
  await click(attr('object', 'DOC-104-RETEST'));
  await expect(app().locator('#mp-inspector')).toContainText('migration-2026.12.16');
  await key('Escape');
  await select(failed);
  return { anchor, positions, clock, observations, widths };
}
