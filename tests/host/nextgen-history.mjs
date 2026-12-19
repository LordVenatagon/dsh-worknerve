import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { expect } from '@playwright/test';
import { buildBuiltinNextGenRevision, createNextGenWorkspaceRuntime } from '@worknerve/dsh-plugin/backend';

// The next built-in observation no longer includes this earlier entry.
// The occurrence the reader is inspecting moves from position 1 to 0.
export async function seedHistory(databasePath) {
  const raw = structuredClone(buildBuiltinNextGenRevision(1));
  const row = raw.requirements.find(r => r.id === 'R-101');
  row.scheduleCoverage = 'partial';
  row.changes.unshift({ prior: '2026-12-17', next: '2026-12-18', occurredAt: '2026-12-14T01:00:00Z' });
  const runtime = createNextGenWorkspaceRuntime({ databasePath });
  try {
    assert.equal((await runtime.ingest(raw, { expectedEpoch: 1 })).status, 'ok');
  } finally { runtime.close(); }
}

export async function historyJourney({ page, app, attr, button, snap }) {
  const panel = app().locator('#mp-inspector');
  const source = panel.locator('.wn-record[data-chosen=true] summary');
  const area = panel.locator('.wn-reading');
  const readState = () => area.evaluate(el => ({
    expanded: el.querySelector('details')?.open, top: el.scrollTop,
    sourceFocused: document.activeElement === el.querySelector('summary')
  }));
  await attr('day-summary', '2026-12-15').click();
  await attr('reading', 'R-101/change/1').click();
  await expect(panel).toContainText('所选改期 · 已知 5 条');
  await source.click();
  await expect(source).toBeFocused();
  await area.evaluate(el => { el.scrollTop = 54; });
  await delay(150);
  const before = await readState();
  assert.deepEqual(before, { expanded: true, top: 54, sourceFocused: true });
  await snap('schedule-partial');
  const started = performance.now();
  assert.ok(await page.evaluate(() => fetch('/__worknerve_next/control', { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'next' }) }).then(r => r.ok)));
  await expect(app()).toHaveAttribute('data-version', '2', { timeout: 12000 });
  const elapsedMs = performance.now() - started;
  await expect(panel).toContainText('所选改期 · 第 1 次，共 4 次');
  await expect(panel.getByText('SYN-R101-2026-12-20', { exact: true })).toBeVisible();
  assert.deepEqual(await readState(), before);
  await snap('schedule-updated');
  const plan = button('定位新计划');
  await plan.focus();
  const fromPlan = await readState();
  await plan.press('Enter');
  const pin = attr('located', 'R-101/change/0');
  await expect(pin).toBeFocused();
  await expect(pin).toContainText('当时计划');
  await pin.press('Escape');
  await expect(plan).toBeFocused();
  assert.deepEqual(await readState(), fromPlan);
  await snap('schedule-return-to-proof');
  const fourth = panel.locator('[data-target="R-101/change/3"]');
  await fourth.focus();
  await delay(160);
  const returnTo = await readState();
  await fourth.press('Enter');
  await expect(panel).toContainText('所选改期 · 第 4 次，共 4 次');
  await button('返回上个对象').click();
  await expect(fourth).toBeFocused();
  assert.deepEqual(await readState(), returnTo);
  await snap('schedule-restored');
  return { before, returnTo, elapsedMs, index: [1, 0] };
}
