import { expect, test, type Page } from '@playwright/test';

const baseOrigin = 'http://127.0.0.1:4177';

async function control(page: Page, action: string, payload: Record<string, unknown> = {}) {
  const response = await page.request.post('/fixture/control', {
    headers: { Origin: baseOrigin },
    data: { action, payload }
  });
  expect(response.ok()).toBe(true);
  expect(await response.json()).toMatchObject({ ok: true });
}

async function open(page: Page, subject: 'A' | 'B' = 'A') {
  await control(page, 'reset');
  await page.goto('/');
  if (subject !== 'A') await page.getByLabel('合成身份').selectOption(subject);
}

async function read(page: Page) {
  await page.getByRole('button', { name: '读取需求' }).click();
  await expect(page.getByRole('status')).toHaveText('读取完成');
}

test.beforeEach(async ({ page }) => {
  await control(page, 'reset');
});

test('default active timeline, R-101 two reschedules with expandable occurrence/evidence, keyboard focus return and explicit completed query', async ({ page }) => {
  await open(page);
  const list = page.getByRole('list', { name: '获准需求' });
  const status = page.getByRole('status');
  await expect(list).toHaveCount(0);
  await expect(page.getByRole('radio', { name: /进行中/ })).toBeChecked();
  await read(page);

  // Default scope is active: completed R-105 is not shown.
  await expect(list).toContainText('R-101');
  await expect(list).toContainText('R-103');
  await expect(list).toContainText('R-104');
  await expect(list).not.toContainText('R-105');
  await expect(list).not.toContainText('R-102');
  await expect(list).not.toContainText('R-106');

  const card = page.locator('[data-requirement="R-101"]');
  const plan = card.locator('[data-original-plan="R-101"]');
  await expect(plan).toContainText('原计划');
  await expect(plan).toContainText('2026-12-18');
  await expect(plan).toContainText('当前计划');
  await expect(plan).toContainText('2026-12-22');
  await expect(plan).toContainText('已改期 2 次（原计划保留）');
  await expect(card.locator('[data-change="1"]')).toContainText('2026-12-18');
  await expect(card.locator('[data-change="1"]')).toContainText('2026-12-20');
  await expect(card.locator('[data-change="2"]')).toContainText('2026-12-20');
  await expect(card.locator('[data-change="2"]')).toContainText('2026-12-22');
  await expect(card.locator('[data-next-node="R-101-P3"]')).toContainText('Verification');
  await expect(card.locator('[data-next-node="R-101-P3"]')).toContainText('2026-12-22');
  // P4 has no committed date: unknown, never guessed from the requirement date.
  await expect(card.locator('[data-node="R-101-P4"]')).toContainText('Release decision');
  await expect(card.locator('[data-node="R-101-P4"]')).toContainText('计划日期未知（来源未提供）');
  await expect(card.locator('[data-node="R-101-P4"] time')).toHaveCount(0);

  // Evidence is not in the DOM until the basis is expanded in place.
  await expect(card.getByText('Verification readiness evidence')).toHaveCount(0);
  const toggle1 = card.locator('[data-basis-toggle="1"]');
  await toggle1.focus();
  await page.keyboard.press('Enter');
  const panel1 = card.getByRole('region', { name: '变更 1 改期依据' });
  await expect(panel1).toBeVisible();
  await expect(toggle1).toHaveAttribute('aria-expanded', 'true');
  await expect(toggle1).toBeFocused();
  // 02:30Z renders as 10:30 in the confirmed Asia/Singapore business zone;
  // the date-only planned date 2026-12-20 is not timezone shifted.
  await expect(panel1).toContainText('发生时间（业务时区 Asia/Singapore）');
  await expect(panel1).toContainText('2026-12-15 10:30:00');
  await expect(panel1).toContainText('改期后的计划日期（date-only，不做时区换算）');
  await expect(panel1).toContainText('2026-12-20');
  await expect(panel1).toContainText('改期前的计划日期（date-only，原计划保留）');
  await expect(panel1).toContainText('2026-12-18');
  await expect(panel1.getByText('Implementation checkpoint accepted')).toBeVisible();
  await expect(panel1.getByText('Verification readiness evidence')).toBeVisible();
  await expect(panel1).toContainText('2026-12-15 10:25:00');
  await expect(panel1).toContainText('2026-12-15 14:40:00');
  await expect(panel1.locator('[data-evidence]')).toHaveCount(2);
  await expect(panel1).toContainText('synthetic-ci');
  await expect(panel1).toContainText('synthetic-review');
  // The original plan remains visible above the expanded panel in place.
  await expect(plan).toBeVisible();
  await expect(plan).toContainText('2026-12-18');

  // Keyboard Escape collapses the in-place panel and returns focus to its trigger.
  await toggle1.press('Escape');
  await expect(card.getByRole('region', { name: '变更 1 改期依据' })).toHaveCount(0);
  await expect(toggle1).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle1).toBeFocused();
  await expect(card.getByText('Implementation checkpoint accepted')).toHaveCount(0);

  // Second change uses its own occurrence instant and evidence; return action
  // moves focus back to the original plan inside the same requirement.
  const toggle2 = card.locator('[data-basis-toggle="2"]');
  await toggle2.focus();
  await page.keyboard.press('Enter');
  const panel2 = card.getByRole('region', { name: '变更 2 改期依据' });
  await expect(panel2).toContainText('2026-12-15 14:45:00');
  await expect(panel2).toContainText('2026-12-22');
  await panel2.getByRole('button', { name: '回到原日期与需求' }).click();
  await expect(plan).toBeFocused();
  await expect(plan).toContainText('已回到 R-101 的原日期与需求');
  await expect(plan).toContainText('2026-12-18');
  await expect(card).toBeVisible();
  await expect(panel2).toBeVisible();

  // Actively query completed requirements: only completed items are shown.
  await page.getByRole('radio', { name: /已完成/ }).check();
  await page.getByRole('button', { name: '读取需求' }).click();
  await expect(status).toHaveText('读取完成');
  await expect(list).toContainText('R-105');
  await expect(list).not.toContainText('R-101');
  await expect(list).not.toContainText('R-103');
  const done = page.locator('[data-requirement="R-105"]');
  await expect(done).toContainText('已完成');
  await expect(done.locator('[data-original-plan="R-105"]')).toContainText('2026-12-05');
  await expect(done.locator('[data-original-plan="R-105"]')).toContainText('2026-12-12');
  await expect(done.locator('[data-change="1"]')).toContainText('2026-12-05');
  await expect(done.locator('[data-change="1"]')).toContainText('2026-12-12');
});

test('unknown next nodes/dates and partial coverage are shown as unknown or partial, never guessed or as no items', async ({ page }) => {
  await open(page);
  await read(page);
  const list = page.getByRole('list', { name: '获准需求' });
  // Next node with no committed date: label comes from explicit state, date stays unknown.
  const r104 = page.locator('[data-requirement="R-104"]');
  await expect(r104.locator('.next-node')).toContainText('Pilot readiness');
  await expect(r104.locator('.next-node')).toContainText('计划日期未知（来源未提供，不推断）');
  await expect(r104.locator('.next-node time')).toHaveCount(0);
  // No explicit next state: null, not the earliest-dated node or the requirement date.
  const r107 = page.locator('[data-requirement="R-107"]');
  await expect(r107.locator('.next-node')).toContainText('来源未明确下一节点（不按日期猜测）');
  await expect(r107.locator('[data-next-node]')).toHaveCount(0);
  await expect(r107.locator('[data-node="R-107-P2"]')).toContainText('Approval board');
  await expect(r107.locator('[data-node="R-107-P2"]')).toContainText('计划日期未知（来源未提供）');
  // Partial requirement with no visible nodes stays visible and explicitly partial.
  const r103 = page.locator('[data-requirement="R-103"]');
  await expect(r103).toBeVisible();
  await expect(r103).toContainText('部分覆盖');
  await expect(r103).toContainText('没有可见节点不代表没有阶段、里程碑或下一节点');
  await expect(r103).toContainText('不代表其余节点或排期不存在');
  await expect(page.locator('body')).not.toContainText('无事项');

  // Partial coverage + empty completed scope is NOT a complete empty result.
  await control(page, 'coverage', { value: 'partial' });
  await page.getByRole('radio', { name: /已完成/ }).check();
  await page.getByRole('button', { name: '读取需求' }).click();
  await expect(page.getByRole('status')).toHaveText('读取完成');
  await expect(list).toHaveCount(0);
  await expect(page.locator('.coverage-banner')).toContainText('不代表其余事项不存在');
  await expect(page.locator('.empty')).toContainText('无法断定没有已完成需求');
  await expect(page.locator('body')).not.toContainText('没有可见的已完成需求');
  await expect(page.locator('body')).not.toContainText('无事项');

  await control(page, 'coverage', { value: 'unknown' });
  await page.getByRole('button', { name: '读取需求' }).click();
  await expect(page.getByRole('status')).toHaveText('读取完成');
  await expect(page.locator('.coverage-banner')).toContainText('覆盖未知');
  await expect(page.locator('.empty')).toContainText('无法断定没有已完成需求');
});

test('authorization before/after: B cannot see A, and revoking A while expanded immediately clears restricted content including late responses', async ({ page }) => {
  await open(page, 'B');
  await read(page);
  const list = page.getByRole('list', { name: '获准需求' });
  await expect(list).toContainText('R-102');
  await expect(list).not.toContainText('R-101');
  await expect(list).not.toContainText('Verification readiness evidence');
  await expect(page.locator('body')).not.toContainText('R-101-V1');
  await page.getByLabel('合成身份').selectOption('A');
  await read(page);
  const card = page.locator('[data-requirement="R-101"]');
  await card.locator('[data-basis-toggle="1"]').click();
  const panel = card.getByRole('region', { name: '变更 1 改期依据' });
  await expect(panel.getByText('Verification readiness evidence')).toBeVisible();
  await expect(panel).toContainText('2026-12-15 10:30:00');

  // Hold a background refresh while the panel is expanded, then revoke.
  let release!: () => void;
  let seen!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const reached = new Promise<void>(resolve => { seen = resolve; });
  await page.route('**/fixture/query?subject=A', async route => {
    seen();
    await gate;
    await route.continue().catch(() => {});
  });
  try {
    await control(page, 'update', { id: 'R-108', title: 'Warehouse cutover pending refresh' });
    await reached;
    await control(page, 'revoke', { subject: 'A' });
    await expect(page.getByRole('status')).toHaveText('需求不可用');
    await expect(page.getByRole('alert')).toContainText('访问已撤销，已立即清除受限内容');
    await expect(list).toHaveCount(0);
    await expect(page.getByText('Verification readiness evidence')).toHaveCount(0);
    await expect(page.getByText('Implementation checkpoint accepted')).toHaveCount(0);
    await expect(page.getByText('2026-12-15 10:30:00')).toHaveCount(0);
    await expect(page.getByText('R-101-V1')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '读取需求' })).toBeDisabled();
    await expect(page.getByRole('radio', { name: /进行中/ })).toBeDisabled();
    // Release the late authorized-era refresh: it must not resurrect restricted content.
    release();
    await page.waitForTimeout(250);
    await expect(list).toHaveCount(0);
    await expect(page.getByText('Verification readiness evidence')).toHaveCount(0);
  } finally {
    release();
    await page.unrouteAll({ behavior: 'wait' }).catch(() => {});
  }
});

test('switching filters clears the previous scope and a late old request cannot mix results back in', async ({ page }) => {
  await open(page);
  const list = page.getByRole('list', { name: '获准需求' });
  const status = page.getByRole('status');
  await page.getByRole('radio', { name: /已完成/ }).check();
  await read(page);
  await expect(list).toContainText('R-105');
  await expect(list).not.toContainText('R-101');

  // Delay the new active query: the previous completed rows must already be gone.
  let releaseActive!: () => void;
  let activeSeen!: () => void;
  const activeGate = new Promise<void>(resolve => { releaseActive = resolve; });
  const activeReached = new Promise<void>(resolve => { activeSeen = resolve; });
  await page.route('**/fixture/query?subject=A', async route => {
    activeSeen();
    await activeGate;
    await route.continue().catch(() => {});
  });
  await page.getByRole('radio', { name: /进行中/ }).check();
  await page.getByRole('button', { name: '读取需求' }).click();
  await activeReached;
  await expect(status).toHaveText('正在读取需求');
  await expect(list).toHaveCount(0);
  releaseActive();
  await expect(status).toHaveText('读取完成');
  await expect(list).toContainText('R-101');
  await expect(list).not.toContainText('R-105');
  await page.unrouteAll({ behavior: 'wait' });

  // Start a completed query, never let it finish before switching to active,
  // then deliver its stale response late. The active result must stay intact.
  let releaseOld!: () => void;
  let oldSeen!: () => void;
  const oldGate = new Promise<void>(resolve => { releaseOld = resolve; });
  const oldReached = new Promise<void>(resolve => { oldSeen = resolve; });
  const staleCompleted = {
    status: 'ok', scope: 'completed', businessTimeZone: 'Asia/Singapore', coverage: 'complete', limitations: [],
    version: 'tl1:stale0000000000',
    items: [{
      id: 'R-105', title: 'Legacy release retired', lifecycle: 'completed',
      schedule: { original: '2026-12-05', current: '2026-12-12', rescheduled: true, coverage: 'complete', changes: [] },
      nodes: [], nextNode: null, evidence: [], quality: { coverage: 'complete', limitations: [] }
    }]
  };
  await page.route('**/fixture/query?subject=A&scope=completed', async route => {
    oldSeen();
    await oldGate;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(staleCompleted) }).catch(() => {});
  });
  try {
    await page.getByRole('radio', { name: /已完成/ }).check();
    await page.getByRole('button', { name: '读取需求' }).click();
    await oldReached;
    await page.getByRole('radio', { name: /进行中/ }).check();
    await page.getByRole('button', { name: '读取需求' }).click();
    await expect(status).toHaveText('读取完成');
    await expect(list).toContainText('R-101');
    await expect(list).not.toContainText('R-105');
    releaseOld();
    await page.waitForTimeout(300);
    await expect(list).toContainText('R-101');
    await expect(list).not.toContainText('R-105');
    await expect(list).not.toContainText('Legacy release retired');
    await expect(status).toHaveText('读取完成');
  } finally {
    releaseOld();
    await page.unrouteAll({ behavior: 'wait' }).catch(() => {});
  }
});

test('background authorized update keeps viewport position, focus and expanded basis in place', async ({ page }) => {
  await open(page);
  await read(page);
  const list = page.getByRole('list', { name: '获准需求' });
  const card = page.locator('[data-requirement="R-101"]');
  const toggle = card.locator('[data-basis-toggle="1"]');
  await toggle.focus();
  await page.keyboard.press('Enter');
  const panel = card.getByRole('region', { name: '变更 1 改期依据' });
  await expect(panel.getByText('Verification readiness evidence')).toBeVisible();
  await expect(toggle).toBeFocused();

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(100);
  const beforeScroll = await page.evaluate(() => window.scrollY);
  expect(beforeScroll).toBeGreaterThan(200);

  await control(page, 'update', { id: 'R-108', title: 'Warehouse cutover (background refreshed)' });
  await expect(list).toContainText('Warehouse cutover (background refreshed)');
  await page.waitForTimeout(150);
  const afterScroll = await page.evaluate(() => window.scrollY);
  expect(afterScroll).toBe(beforeScroll);
  // Focus and the expanded in-place panel survive the background view update.
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(panel).toBeVisible();
  await expect(panel.getByText('Verification readiness evidence')).toBeVisible();
  // Original plan and two reschedules remain intact after the update.
  await expect(card.locator('[data-original-plan="R-101"]')).toContainText('2026-12-18');
  await expect(card.locator('[data-original-plan="R-101"]')).toContainText('已改期 2 次');
  await expect(list).not.toContainText('R-105');
  // Page must not overflow horizontally in the 360px mobile viewport.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
