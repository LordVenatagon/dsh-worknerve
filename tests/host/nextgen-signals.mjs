import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { expect } from '@playwright/test';

// Independent synthetic database, actual installed DSH and the authenticated
// HTTP/SSE path. No injected snapshots or component state.
export async function signalJourney({ page, app, attr, button, read, assertRestored, key, point, snap, recording }) {
  const show = async name => { await snap('signals-' + name); if (recording) await delay(650); };
  const list = app().locator('.wn-signal-list');
  const panel = app().locator('#mp-inspector');
  const unread = app().locator('.wn-updated');
  const recent = app().locator('.wn-recent');
  const play = app().locator('.wn-head .wn-play');
  const version = v => expect(app()).toHaveAttribute('data-version', String(v), { timeout: 12000 });
  const pending = n => expect(unread).toHaveAccessibleName(new RegExp(' · ' + n + ' 条未查看$'));
  const origin = await read();
  await expect(attr('summary-kind', 'overdue').locator('b')).toHaveText('3');
  await expect(attr('summary-kind', 'near').locator('b')).toHaveText('2');
  await app().locator('[data-summary-digest]').click();
  const digest = app().locator('.pop-digest');
  const counts = { overdue: 3, near: 2, nodes: 8, shift: 7, assets: 25 };
  for (const [kind, count] of Object.entries(counts)) {
    await expect(digest.locator('[data-summary-kind="' + kind + '"] b')).toHaveText(String(count));
  }
  await key('Escape');
  await expect(unread).toHaveAccessibleName('业务动态');
  await expect(app().locator('[data-arrival=true]')).toHaveCount(0);
  const day = d => attr('day-summary', '2026-12-' + d);
  await expect(day(19)).toHaveText('班');
  await expect(day(25)).toHaveText('休');
  const colors = await app().locator('.wn-day-shade').evaluateAll(els =>
    Object.fromEntries(els.map(el => [el.dataset.calendarKind, getComputedStyle(el).backgroundColor])));
  assert.equal(new Set([colors.holiday, colors.workday, colors.weekend].filter(Boolean)).size, 3);
  const fonts = await app().evaluate(root => ['[data-requirement=R-104] strong', '[data-due=R-104]', '.wn-day-value']
    .map(s => getComputedStyle(root.querySelector(s)).fontSize).map(parseFloat));
  assert.ok(fonts[0] > fonts[2] && fonts[1] >= 13 && fonts[2] >= 12);
  const reminders = () => app().evaluate(root => {
    const active = root.getAnimations({ subtree: true }).filter(a => a.animationName === 'wn-attention');
    return { eligible: root.querySelectorAll('[data-attention]').length,
      visible: root.querySelectorAll('[data-attention-visible]').length, animated: active.length,
      allScoped: active.every(a => a.effect.target.matches('[data-attention-visible]') &&
        a.effect.getTiming().duration === 3600 && !a.effect.target.closest('.wn-material,.wn-totals em')),
    };
  });
  await expect.poll(async () => (await reminders()).animated).toBeGreaterThan(0);
  const initialMotion = await reminders();
  assert.ok(initialMotion.eligible > initialMotion.visible && initialMotion.allScoped);
  assert.equal(initialMotion.animated, initialMotion.visible);
  await show('01-calendar');
  await app().locator('.wn-sync').click();
  await button('关闭动态提醒动效').click();
  await expect.poll(async () => (await reminders()).animated).toBe(0);
  await expect(attr('due', 'R-104')).toContainText('明天交付');
  await button('开启动态提醒动效').click();
  await key('Escape');
  await key('0');
  await attr('period-summary', '2026-12-14').click();
  await expect(list).toContainText('计划交付 5 项');
  await expect(attr('period-date', '2026-12-19')).toContainText('补班');
  await show('01-week');
  await attr('period-date', '2026-12-17').click();
  await expect(list).toContainText('计划交付 · 2');
  await button('返回周汇总').click();
  await key('Escape');
  for (let i = 0; i < 5; i++) await page.keyboard.press('[');
  await delay(480);
  await expect(attr('period-summary', '2026-12-01')).toContainText('交付 10');
  await attr('period-summary', '2026-12-01').click();
  await expect(list).toContainText('2026-12-01 至 2026-12-31');
  await expect(attr('period-date', '2026-12-25')).toContainText('年末假期');
  await show('01-month');
  await key('Escape');
  await key('Home');
  await assertRestored(origin, 'coarse scale review');
  await day(17).click();
  await expect(list).toContainText('计划交付 · 2');
  await expect(attr('signal', 'R-114')).toContainText('明天交付');
  await expect(attr('signal', 'R-114')).toContainText('超期 3 天');
  await show('02-day');
  await button('后一天').click();
  await expect(list).toContainText('下一节点 · 1');
  await expect(attr('signal', 'PH-107-3')).toContainText('后天到期');
  await key('Escape');
  await assertRestored(origin, 'calendar browsing');
  const history = async (mode, direct = false) => {
    const anchor = await read();
    await day(15).click();
    const id = 'R-101/change/0';
    if (direct) await attr('locate-reading', id).click();
    else {
      await attr('reading', id).click();
      const first = panel.locator('.wn-record').first();
      await expect(first).toHaveAttribute('data-chosen', 'true');
      await expect(first).toContainText('2026-12-18 → 2026-12-20');
      await expect(first.locator('b').first()).toBeInViewport();
      await first.getByRole('button', { name: '定位发生时间' }).click();
    }
    await delay(500);
    const label = attr('located', id);
    await expect(label).toBeInViewport();
    await expect(label).toContainText('10:30');
    await expect(label).toContainText('12/18 → 12/20');
    await show('history-' + mode);
    await key('Escape');
    await assertRestored(anchor, mode + ' historical change');

    // The first new plan coincides with a milestone. A generic change
    // aggregate here used to reopen the fourth decision instead of the first.
    await day(15).click();
    await attr('reading', id).click();
    const chosen = panel.locator('.wn-record[data-chosen=true]');
    await expect(chosen.locator('.wn-commitment')).toContainText('当前交付计划 2026-12-26');
    await expect(chosen.locator('.wn-commitment')).toBeInViewport();
    await chosen.getByRole('button', { name: '定位新计划' }).click();
    await delay(520);
    await expect(label).toHaveAttribute('data-plan-date', '2026-12-20');
    await expect(label).toContainText('当时计划 12/20');
    await expect(label).not.toContainText('12:00');
    await show('plan-' + mode);
    await label.click();
    await expect(chosen).toContainText('2026-12-18 → 2026-12-20');
    await chosen.locator('summary').click();
    await expect(chosen.getByText('SYN-R101-2026-12-20', { exact: true })).toBeVisible();
    await key('Escape');
    await key('Escape');
    await assertRestored(anchor, mode + ' chosen plan');
  };
  await history('desktop');
  await unread.click();
  const filter = list.getByRole('searchbox', { name: '筛选本清单' });
  await expect(list.locator('.wn-signal-row')).toHaveCount(32);
  await button('最后一组').click();
  await expect(list.getByRole('status')).toContainText('193–193 / 193');
  await filter.fill('R-101 设计文档 v1.2');
  await expect(list.locator('h3')).toHaveText('来源记录 · 1 条匹配');
  await expect(list.locator('.wn-signal-row')).toHaveCount(1);
  await attr('locate-reading', 'DOC-101-DESIGN').click();
  await delay(520);
  await expect(attr('located', 'DOC-101-DESIGN')).toContainText('15:40');
  await key('Escape');
  await assertRestored(origin, 'filtered version location');
  await expect(filter).toHaveValue('R-101 设计文档 v1.2');
  await expect(attr('locate-reading', 'DOC-101-DESIGN')).toBeFocused();
  await key('Escape');
  await attr('label', 'R-104').click();
  await delay(480);
  const life = attr('lifecycle', 'R-104');
  await expect(life.locator('[data-life-time]')).toHaveCount(4);
  await expect(attr('life-material', 'DOC-104-DESIGN')).toContainText('v1.3');
  const timed = await life.evaluate(el => {
    const design = el.querySelector('[data-life-time="DOC-104-DESIGN"] circle').getBoundingClientRect();
    const plan = el.querySelector('.wn-life-finish').getBoundingClientRect();
    const materials = [...el.querySelectorAll('[data-life-material]')].map(e => e.getBoundingClientRect());
    return { design: design.x + design.width / 2, plan: plan.x + plan.width / 2,
      overlap: materials.some((a,i) => [plan, ...materials.slice(i + 1)].some(b => a.left < b.right && b.left < a.right)) };
  });
  assert.ok(!timed.overlap && timed.design < timed.plan);
  await show('02-lifecycle');
  await attr('life-material', 'DOC-104-DESIGN').click();
  await expect(panel.locator('.wn-doc')).toContainText('支付流水号');
  await key('Escape');
  await key('Escape');
  await assertRestored(origin, 'lifecycle documents');
  await app().locator('[data-record-layer]').click();
  await attr('material', 'DOC-101-DESIGN').click();
  await expect(panel.locator('.wn-version')).toContainText('v1.2');
  const original = await panel.locator('.wn-doc').innerText();
  await show('03-reading');
  const dismiss = panel.getByRole('button', { name: '关闭详情' });
  await dismiss.focus();
  // A second client advances the simulated source while the reader stays on v1.2.
  assert.ok(await page.evaluate(() => fetch('/__worknerve_next/control', { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'next' }) }).then(r => r.ok)));
  await version(2);
  await expect(unread).toHaveAccessibleName('业务动态 · 2 条需求 · 5 条未查看');
  await expect(recent).toContainText('交付推迟 16 天');
  await expect(attr('edition', 'DOC-101-DESIGN-R3')).toContainText('新版本 v1.3');
  assert.equal(await panel.locator('.wn-doc').innerText(), original);
  await assertRestored(origin, 'SSE while reading');
  await expect(dismiss).toBeFocused();
  await show('04-arrival');
  await delay(3800);
  await expect(dismiss).toBeFocused();
  await attr('edition', 'DOC-101-DESIGN-R3').click();
  await expect(panel.locator('.wn-doc')).toContainText('回退演练');
  await pending(4);
  await show('05-revision');
  await key('Escape');
  assert.equal(await panel.locator('.wn-doc').innerText(), original);
  await key('Escape');
  const away = app().locator('.wn-away');
  await expect(away).toContainText('下方 1 条');
  await away.click();
  await attr('locate-reading', 'R-103/change/0').click();
  await delay(500);
  await expect(attr('change', 'R-103')).toBeInViewport();
  await expect(away).toContainText('上方 3 条');
  await pending(4);
  await show('05-away');
  await key('Escape');
  await assertRestored(origin, 'positioning preserves unread');
  await recent.click();
  await pending(3);
  await expect(panel).toContainText('超期 10 天');
  await expect(panel).toContainText('2026-12-16 16:15:00');
  await show('06-reschedule');
  const centerAt = (date, fraction) => (Date.parse(date + 'T00:00:00Z') / 86400000 + fraction) * 48;
  const locate = async (name, x) => {
    await button(name).click();
    await delay(490);
    assert.ok(Math.abs((await read()).x - x) < .001, name);
    await expect(attr('requirement', 'R-103')).toBeInViewport();
  };
  await locate('定位发生时间', centerAt('2026-12-16', 16.25 / 24));
  await show('07-occurred');
  await key('Escape');
  await assertRestored(origin, 'occurrence');
  await app().locator('[data-summary-digest]').click();
  await app().locator('.pop-digest [data-summary-kind="shift"]').click();
  await attr('signal', 'R-103/change/0').click();
  await locate('定位新计划', centerAt('2026-12-30', .5));
  await expect(attr('located', 'R-103/change/0')).toContainText('当前计划 12/30');
  await show('08-due');
  await key('Escape');
  await assertRestored(origin, 'revised commitment');
  const rescheduled = app().locator('.wn-entry:has([data-current="R-103"])');
  const y = await rescheduled.evaluate(el => el.getBoundingClientRect().y);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await delay(1100);
  if (!(await app().count())) await button('需求动态').click();
  await version(2);
  await pending(3);
  await expect(app().locator('[data-arrival=true]')).toHaveCount(0);
  await assertRestored(origin, 'read state on reopen');
  assert.equal(await rescheduled.evaluate(el => el.getBoundingClientRect().y), y, 'same requirement on the same row');
  await expect(app().locator('[data-attention=complete]').first()).toBeInViewport();
  await unread.click();
  await attr('reading', 'EVT-REV2-R101-1').click();
  await pending(2);
  await key('Escape');
  await expect(attr('reading', 'EVT-REV2-R101-1')).toBeFocused();
  await key('Escape');
  await expect(list).toHaveCount(0);
  await expect(app().locator('[data-attention=complete]')).toHaveCount(0);
  await expect(attr('due', 'R-104')).toHaveAttribute('data-attention-visible', '');
  await play.click();
  await version(3);
  await pending(10);
  await expect(recent).toContainText('回执映射修复记录');
  await expect(attr('row-news', 'R-104')).toContainText('8 条新变化');
  await show('09-repaired');
  await version(4);
  await pending(13);
  await expect(recent).toContainText('复测通过');
  await expect(play).toHaveCount(0);
  await show('10-retest');
  await app().locator('[data-record-layer]').click();
  await attr('material', 'DOC-104-RETEST').click();
  await pending(13);
  await expect(panel).toContainText('交付物版本');
  await panel.locator('[data-target=DOC-104-RETEST]').click();
  await expect(panel.locator('.wn-doc')).toContainText('M-17');
  await pending(12);
  await show('11-result');
  await key('Escape');
  await key('Escape');
  await button('深色模式').click();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await show('12-dark');
  const running = await app().evaluate(el => el.getAnimations({ subtree: true })
    .filter(a => a.playState === 'running' && a.animationName?.startsWith('wn-')).map(a => a.animationName));
  assert.deepEqual(running, []);
  await button('浅色模式').click();
  await page.setViewportSize({ width: 390, height: 844 });
  await delay(450);
  const mobile = attr('inline', 'R-104');
  await expect(mobile).toContainText('明天交付');
  await expect(mobile).toContainText('1 受阻');
  await expect(mobile.locator('[data-material]')).toContainText('复测报告');
  await show('13-mobile');
  await history('mobile', true);
  await mobile.locator('[data-row-news]').click();
  await expect(list).toContainText('未读 10 条');
  await key('Escape');
  await page.setViewportSize({ width: 320, height: 740 });
  await delay(450);
  await expect(day(17)).toBeInViewport();
  await expect(attr('summary-kind', 'assets')).toBeInViewport({ ratio: .99 });
  await expect(attr('inline', 'R-104').locator('[data-material]')).toBeInViewport();
  await show('14-narrow');
  await unread.click();
  const groups = list.getByRole('group', { name: '记录类型' });
  await groups.getByRole('button', { name: /未读/ }).click();
  await expect(list.locator('[data-unread=true]')).toHaveCount(12);
  await expect(list.locator('[data-unread=false]')).toHaveCount(0);
  await filter.fill('R-104 复测报告');
  await expect(list.getByRole('status')).toHaveText('没有匹配记录');
  await expect(list.locator('.wn-signal-row')).toHaveCount(0);
  await filter.fill('R-104 回执映射修复记录');
  await expect(list.locator('h3')).toHaveText('未读 · 1 条匹配');
  await expect(list.locator('.wn-signal-row')).toHaveCount(1);
  assert.ok(await list.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await key('Escape');
  await pending(12);
  await page.setViewportSize({ width: 1440, height: 900 });
  await delay(450);
  await key('Home');
  await page.mouse.move(...await point(app().locator('.wn-aligned .wn-index-list')));
  const hasRow = () => app().evaluate(root => {
    const box = root.querySelector('.wn-index-list').getBoundingClientRect();
    return [...root.querySelectorAll('[data-requirement]')].some(el => {
      const r = el.getBoundingClientRect();
      return r.top >= box.top && r.bottom <= box.bottom;
    });
  });
  for (const scale of ['Home', '0']) {
    await key(scale);
    for (const amount of [3400, -6200]) {
      await page.mouse.wheel(0, amount);
      await delay(380);
      assert.ok(await hasRow(), 'a fully readable row at the scroll limit on ' + scale);
    }
  }
  return { counts, fonts, colors, initialMotion, unchangedWhileReading: true, restoredUnread: 3,
    playback: [3, 4], mobileWidths: [390, 320], readableScrollLimits: true };
}
