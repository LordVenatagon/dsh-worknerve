import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { expect } from '@playwright/test';

async function readWorkspace(page, query = '') {
  const result = await page.request.get(new URL('/__worknerve_next/workspace' + query, page.url()).href);
  assert.equal(result.status(), 200);
  return (await result.json()).snapshot;
}

export async function deadlineJourney({ page, app, attr, button, read, assertRestored, snap }) {
  const summary = app().locator('.wn-summary-strip').first();
  await attr('label', 'R-101').click();
  await expect(app()).toHaveAttribute('data-version', '3', { timeout: 38000 });
  await expect(app()).toHaveAttribute('data-evaluation-day', '2026-12-19');
  await expect(app()).toHaveAttribute('data-today', '2026-12-16');
  await expect(summary).toContainText('12/20 到期');
  await expect(summary).not.toContainText('明天');
  await expect(summary.locator('[data-attention=soon]')).toContainText('Verification');
  const baseline = await readWorkspace(page);
  const before = await read();
  const anchor = summary.getByRole('button').filter({ hasText: 'Verification' });
  await anchor.focus();
  await expect(anchor).toBeFocused();
  await snap('clock-19');
  await expect(app()).toHaveAttribute('data-evaluation-day', '2026-12-20', { timeout: 30000 });
  await expect(anchor).toHaveAttribute('data-attention', 'today');
  await expect(summary).toContainText('12/20 到期');
  await expect(summary).toContainText('12/22 交付');
  await expect(anchor).toBeFocused();
  await assertRestored(before, 'midnight with focused next node');
  await snap('clock-20');
  await expect(app()).toHaveAttribute('data-evaluation-day', '2026-12-21', { timeout: 24000 });
  await expect(summary).toContainText('超期 1 天');
  await expect(summary).toContainText('12/22 交付');
  await expect(app()).toHaveAttribute('data-today', '2026-12-16');
  await expect(anchor).toBeFocused();
  await assertRestored(before, 'overdue next node remains in place');
  await expect(app()).toHaveAttribute('data-version', '3');
  const after = await readWorkspace(page);
  assert.deepEqual({ ...baseline, outlook: after.outlook }, after);
  assert.equal(after.unread.length, 2);
  assert.equal(after.outlook.date, '2026-12-21');
  const frozen = await readWorkspace(page, '?version=3');
  assert.equal(frozen.outlook.date, '2026-12-15');
  assert.equal(frozen.outlook.clock, undefined);
  await snap('clock-21');
  await button('合成数据与连接').click();
  await expect(app()).toContainText('模拟评估日 2026-12-21');
  await expect(app()).toContainText('来源观察于 2026-12-15');
  await snap('clock-basis');
  return { before, version: after.version, date: after.outlook.date, observedAt: after.observedAt };
}

export async function afterRollover({ page, app, attr, button, snap }) {
  await expect(app()).toHaveAttribute('data-version', '3');
  await expect(app()).toHaveAttribute('data-evaluation-day', '2026-12-21');
  await attr('label', 'R-101').tap();
  await delay(600);
  const summary = app().locator('.wn-summary-strip').first();
  await expect(summary).toContainText('超期 1 天');
  await expect(summary).toContainText('12/22 交付');
  await expect(app()).toHaveAttribute('data-today', '2026-12-16');
  await snap('clock-mobile');
  await button('合成数据与连接').tap();
  await button('撤销合成授权').tap();
  await expect(app()).toHaveCount(0);
  await expect(button('恢复合成授权')).toBeVisible();
}
