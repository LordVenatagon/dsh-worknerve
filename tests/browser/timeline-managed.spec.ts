import { expect, test, type Page } from '@playwright/test';

const baseOrigin = 'http://127.0.0.1:4177';

async function control(page: Page, action: string, payload: Record<string, unknown> = {}) {
  const response = await page.request.post('/fixture/managed/timeline/control', {
    headers: { Origin: baseOrigin },
    data: { action, payload }
  });
  expect(response.ok()).toBe(true);
  return await response.json() as { ok: boolean; result?: Record<string, unknown> };
}

async function openManaged(page: Page) {
  const reset = await control(page, 'reset');
  expect(reset.ok).toBe(true);
  await page.goto('/?mode=managed');
  await expect(page.locator('[data-mode="managed"]').first()).toContainText('真实受管 R-101');
}

async function read(page: Page) {
  await page.getByRole('button', { name: '读取需求' }).click();
  await expect(page.getByRole('status')).toHaveText('读取完成');
}

test.beforeEach(async ({ page }) => {
  const reset = await control(page, 'reset');
  expect(reset.ok).toBe(true);
});

test('real managed R-101 timeline: default active, live observe reschedule refresh twice without reload, evidence/occurrence, revoke late response, regrant and restart', async ({ page }) => {
  await openManaged(page);
  const list = page.getByRole('list', { name: '获准需求' });
  await read(page);
  const card = page.locator('[data-requirement="R-101"]');
  await expect(list).toContainText('Release preparation');
  const plan = card.locator('[data-original-plan="R-101"]');
  await expect(plan).toContainText('原计划');
  await expect(plan).toContainText('2026-12-18');
  await expect(plan).toContainText('当前计划');
  await expect(plan).toContainText('2026-12-18');
  await expect(card.locator('[data-next-node="R-101-P3"]')).toContainText('Verification');
  await expect(card.locator('[data-next-node="R-101-P3"]')).toContainText('2026-12-20');
  // Mark the window so we can prove the real observe updates happen without a full page reload.
  await page.evaluate(() => { Reflect.set(window, '__managedMarker', 'kept'); });

  // Real reschedule #1 through the managed runtime's r101().applyReschedule.
  const first = await control(page, 'reschedule', {
    command: 'managed-ui-1', digest: 'managed-ui-d1', date: '2026-12-20', occurredAt: '2026-12-15T02:30:00Z'
  });
  expect(first).toMatchObject({ ok: true, result: { status: 'ok' } });
  // Real Snapshot invalidate + fresh snapshot updates the visible current plan in place.
  await expect(plan).toContainText('当前计划');
  await expect(plan).toContainText('2026-12-20');
  await expect(plan).toContainText('原计划');
  await expect(plan).toContainText('2026-12-18');
  await expect(plan).toContainText('已改期 1 次（原计划保留）');
  await expect(card.locator('[data-change="1"]')).toContainText('2026-12-18');
  await expect(card.locator('[data-change="1"]')).toContainText('2026-12-20');
  expect(await page.evaluate(() => Reflect.get(window, '__managedMarker'))).toBe('kept');

  const toggle1 = card.locator('[data-basis-toggle="1"]');
  await toggle1.focus();
  await page.keyboard.press('Enter');
  const panel1 = card.locator('[data-basis-panel="1"]');
  await expect(panel1).toBeVisible();
  await expect(toggle1).toBeFocused();
  await expect(panel1).toContainText('发生时间（业务时区 Asia/Singapore）');
  await expect(panel1).toContainText('2026-12-15 10:30:00');
  await expect(panel1).toContainText('改期后的计划日期（date-only，不做时区换算）');
  await expect(panel1).toContainText('2026-12-20');
  await expect(panel1.getByText('Implementation checkpoint accepted')).toBeVisible();
  await expect(panel1.getByText('Verification readiness evidence')).toBeVisible();
  await expect(panel1).toContainText('2026-12-18 09:00:00');
  await expect(panel1).toContainText('2026-12-18 09:05:00');

  // Real reschedule #2 while the basis panel is expanded/focused. The observe
  // snapshot replaces the authorized projection in place; no reload, no focus loss.
  const second = await control(page, 'reschedule', {
    command: 'managed-ui-2', digest: 'managed-ui-d2', date: '2026-12-22', occurredAt: '2026-12-15T06:45:00Z'
  });
  expect(second).toMatchObject({ ok: true, result: { status: 'ok' } });
  await expect(plan).toContainText('2026-12-22');
  await expect(plan).toContainText('2026-12-18');
  await expect(plan).toContainText('已改期 2 次（原计划保留）');
  await expect(card.locator('[data-change="2"]')).toContainText('2026-12-20');
  await expect(card.locator('[data-change="2"]')).toContainText('2026-12-22');
  await expect(panel1).toBeVisible();
  await expect(toggle1).toBeFocused();
  expect(await page.evaluate(() => Reflect.get(window, '__managedMarker'))).toBe('kept');
  const toggle2 = card.locator('[data-basis-toggle="2"]');
  await toggle2.focus();
  await page.keyboard.press('Enter');
  const panel2 = card.locator('[data-basis-panel="2"]');
  await expect(panel2).toContainText('发生时间（业务时区 Asia/Singapore）');
  await expect(panel2).toContainText('2026-12-15 14:45:00');
  await expect(panel2).toContainText('2026-12-22');
  await expect(panel2.getByText('Verification readiness evidence')).toBeVisible();
  // Committed Context phase facts stay as recorded (reschedule does not rewrite phase dates).
  await expect(card.locator('[data-next-node="R-101-P3"]')).toContainText('2026-12-20');

  // Revoke while a delayed old authorized query response is in flight; the real
  // Snapshot hub closes revoked immediately and the late response cannot redisplay.
  let release!: () => void;
  let fetched!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const oldFetched = new Promise<void>(resolve => { fetched = resolve; });
  await page.route('**/fixture/managed/timeline/query?subject=A*', async route => {
    const response = await route.fetch();
    fetched();
    await gate;
    await route.fulfill({ response }).catch(() => {});
  });
  try {
    await page.getByRole('button', { name: '读取需求' }).click();
    await oldFetched;
    const revoked = await control(page, 'revoke', { subject: 'A' });
    expect(revoked.ok).toBe(true);
    await expect(page.getByRole('status')).toHaveText('需求不可用');
    await expect(page.getByRole('alert')).toContainText('访问已撤销，已立即清除受限内容');
    await expect(list).toHaveCount(0);
    await expect(page.getByText('Verification readiness evidence')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '读取需求' })).toBeDisabled();
    release();
    await page.waitForTimeout(300);
    await expect(list).toHaveCount(0);
    await expect(page.getByRole('status')).toHaveText('需求不可用');
  } finally {
    release();
    await page.unrouteAll({ behavior: 'wait' }).catch(() => {});
  }

  // Re-grant a fresh authorization generation; a fresh browser session/handle
  // reads the new authorized baseline with both persisted reschedules.
  const granted = await control(page, 'grant', { subject: 'A' });
  expect(granted.ok).toBe(true);
  await page.goto('/?mode=managed');
  await read(page);
  const freshCard = page.locator('[data-requirement="R-101"]');
  const freshPlan = freshCard.locator('[data-original-plan="R-101"]');
  await expect(freshPlan).toContainText('2026-12-18');
  await expect(freshPlan).toContainText('2026-12-22');
  await expect(freshPlan).toContainText('已改期 2 次（原计划保留）');
  await expect(freshCard.locator('[data-change="2"]')).toContainText('2026-12-22');
  await freshCard.locator('[data-basis-toggle="2"]').click();
  await expect(freshCard.locator('[data-basis-panel="2"]')).toContainText('2026-12-15 14:45:00');
  await expect(freshCard.locator('[data-basis-panel="2"]').getByText('Verification readiness evidence')).toBeVisible();

  // Real runtime restart on the same synthetic SQLite/WAL database: the old
  // observe connection closes; a reopened browser session reads persisted baseline.
  const restarted = await control(page, 'restart');
  expect(restarted.ok).toBe(true);
  await page.goto('/?mode=managed');
  await read(page);
  const restartedCard = page.locator('[data-requirement="R-101"]');
  await expect(restartedCard.locator('[data-original-plan="R-101"]')).toContainText('2026-12-18');
  await expect(restartedCard.locator('[data-original-plan="R-101"]')).toContainText('2026-12-22');
  await expect(restartedCard.locator('[data-original-plan="R-101"]')).toContainText('已改期 2 次（原计划保留）');
  await expect(restartedCard.locator('[data-basis-toggle="1"]')).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('读取完成');
});
