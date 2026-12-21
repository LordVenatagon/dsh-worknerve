import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { expect } from '@playwright/test';

// Keep a phone on the date summary while another DSH tab receives a
// subscription notice. Both must use the same granted calendar and business cut.
export async function calendarJourney({ page, app, attr, button, read, assertRestored, key, snap, recording }) {
  const show = async name => { await snap('calendar-' + name); if (recording) await delay(650); };
  const first = await read(), digest = await app().getAttribute('data-digest');
  const day = date => attr('day-summary', '2026-12-' + date);
  const list = app().locator('.wn-signal-list');
  await expect(day('19')).toHaveAttribute('data-calendar-kind', 'workday');
  await day('17').tap();
  await expect(list).toContainText('计划交付 · 2');
  await expect(list).toContainText('订阅日程 · 1');
  await expect(list).toContainText('10:00');
  await expect(list).toContainText('交付协调会');
  await expect(list).not.toContainText('项目调休');
  await show('meeting');
  const peer = await page.context().browser().newPage({ locale: 'zh-CN', storageState: await page.context().storageState(),
    viewport: { width: 1440, height: 900 } });
  try {
    await peer.goto(new URL('/', page.url()).href, { waitUntil: 'domcontentloaded' });
    const click = name => peer.getByRole('button', { name, exact: true }).click({ timeout: 10000 });
    await peer.getByRole('button', { name: '继续', exact: true }).or(
      peer.getByRole('button', { name: '需求动态', exact: true })).first().waitFor({ timeout: 10000 });
    if (await peer.getByRole('button', { name: '继续', exact: true }).isVisible()) await click('继续');
    await click('需求动态');
    await click('合成数据与连接');
    await click('模拟调休通知');
    await expect(peer.locator('[data-calendar-impact="2026-12-17"]')).toContainText('2 项交付、1 个节点');
    await expect(list).toContainText('休 · 项目调休');
    await expect(list).toContainText('R-104 · 客户数据迁移演练');
    await expect(list).toContainText('R-114 · 跨团队依赖清理');
    await expect(list).toContainText('发布决策 · 明天到期');
    await expect(list).toContainText('当日动态 · 0');
    await expect(list).toContainText('订阅日程 · 1');
    await expect(app()).toHaveAttribute('data-version', '1');
    await expect(app()).toHaveAttribute('data-digest', digest);
    await show('holiday');
    await key('Escape');
    await expect(day('17')).toHaveAttribute('data-calendar-kind', 'holiday');
    await expect(day('19')).toHaveAttribute('data-calendar-kind', 'weekend');
    await expect(app().locator('[data-arrival=true]')).toHaveCount(0);
    await assertRestored(first, 'calendar alone');
    await show('ruler');
    await button('合成数据与连接').tap();
    await expect(app().locator('.wn-calendar-source')).toContainText('12/20 项目调休补班');
    await show('subscription');
    await attr('calendar-impact', '2026-12-17').tap();
    await expect(list).toContainText('休息日仍有计划');
    await key('Escape');
    await button('合成数据与连接').tap();
    await button('模拟来源更新').tap();
    await expect(app()).toHaveAttribute('data-version', '2');
    await expect(day('17')).toHaveAttribute('data-calendar-kind', 'holiday');
    await expect(peer.locator('[data-mp-app]')).toHaveAttribute('data-version', '2');
    return { initial: first, moves: ['12/17 holiday', '12/19 weekend', '12/20 workday'], due: 2, meetings: 1 };
  } finally {
    await peer.close();
  }
}
