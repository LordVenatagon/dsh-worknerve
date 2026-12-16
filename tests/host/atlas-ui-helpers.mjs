import { expect } from '@playwright/test';

// Shared Playwright interaction helpers for the real DSH Web Atlas workbench
// host E2E scripts. These drive the native sidebar '需求动态' global panel entry
// and the real DOM of the product client; they never mock the Host or views.

export function atlasNav(page) {
  return page.locator('nav[aria-label="全局面板"]');
}

export async function dismissDshPreview(page) {
  await page.waitForTimeout(1200);
  const preview = page.getByRole('button', { name: '继续' });
  if (await preview.isVisible().catch(() => false)) {
    await preview.click();
    await expect(preview).toHaveCount(0, { timeout: 10000 });
  }
}

export async function openAtlas(page, url, { goto = true } = {}) {
  if (goto) {
    const boot = await page.goto(url, { timeout: 20000 }).catch(() => undefined);
    assertOk(boot?.ok(), 'DSH Web URL did not load/authenticate for Atlas workbench');
    await dismissDshPreview(page);
  }
  const nav = atlasNav(page);
  const entry = nav.getByRole('button', { name: '需求动态', exact: true });
  await expect(entry).toBeVisible({ timeout: 20000 });
  await entry.click();
  const app = page.locator('[data-atlas-app]');
  await expect(app).toBeVisible({ timeout: 15000 });
  await expect(entry).toHaveAttribute('aria-current', 'page');
  // The obsolete overlay pill / drawer must not exist in the product UI.
  await expect(page.locator('[data-worknerve-launcher]')).toHaveCount(0);
  await expect(page.locator('[data-worknerve-panel]')).toHaveCount(0);
  return { app, nav, entry };
}

export async function leaveAtlas(page, target = '自动化任务') {
  const nav = atlasNav(page);
  await nav.getByRole('button', { name: target, exact: true }).click();
  await expect(page.locator('[data-atlas-app]')).toHaveCount(0, { timeout: 10000 });
}

export async function reopenAtlas(page, url) {
  return openAtlas(page, url, { goto: false });
}

export async function openRequirementInspector(app) {
  if (await app.locator('[data-atlas-inspector="requirement"]').count() === 0) {
    await app.locator('[data-atlas-requirement="R-101"]').click();
  }
  const inspector = app.locator('[data-atlas-inspector="requirement"]');
  await expect(inspector).toBeVisible();
  return inspector;
}

export async function openDemo(app) {
  const trigger = app.locator('[data-atlas-demo-trigger]');
  if (await app.locator('[data-atlas-demo-popover]').count() === 0) await trigger.click();
  const popover = app.locator('[data-atlas-demo-popover]');
  await expect(popover).toBeVisible();
  return popover;
}

export async function closeDemo(app, page) {
  const popover = app.locator('[data-atlas-demo-popover]');
  if (await popover.count() > 0) {
    await page.keyboard.press('Escape');
    await expect(popover).toHaveCount(0);
  }
}

export async function rescheduleViaUi(app, page, date) {
  const popover = await openDemo(app);
  await popover.locator('[data-atlas-synthetic-reschedule="' + date + '"]').click();
  return popover;
}

export async function selectChange(app, index) {
  if (await app.locator('[data-atlas-inspector="change"]').count() === 0) {
    const inspector = app.locator('[data-atlas-inspector="requirement"]');
    if (await inspector.count() === 0) await openRequirementInspector(app);
    await app.locator('[data-atlas-inspector-change="' + String(index) + '"]').click();
  }
  const changeInspector = app.locator('[data-atlas-inspector="change"]');
  await expect(changeInspector).toBeVisible();
  return changeInspector;
}

export async function selectEvidence(app, id) {
  const inspector = await openRequirementInspector(app);
  await inspector.locator('[data-atlas-evidence="' + id + '"]').click();
  const evidenceInspector = app.locator('[data-atlas-inspector="evidence"]');
  await expect(evidenceInspector).toBeVisible();
  return evidenceInspector;
}

function assertOk(value, message) {
  if (!value) throw Error(message);
}
