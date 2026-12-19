import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { expect } from '@playwright/test';

async function workspace(page, version) {
  const url = new URL('/__worknerve_next/workspace', page.url());
  if (version !== undefined) url.searchParams.set('version', String(version));
  const result = await page.request.get(url.href);
  assert.equal(result.status(), 200);
  return (await result.json()).snapshot;
}

export async function scheduleJourney({ page, app, attr, button, read, assertRestored, key, snap }) {
  const initial = await workspace(page);
  assert.equal(initial.version, 1);
  assert.equal(initial.requirements.length, 22);
  const row = initial.requirements.find(r => r.id === 'R-101');
  assert.equal(row.currentPlan, '2026-12-18');
  assert.deepEqual(row.changes, []);
  await expect(button('播放演示变化')).toHaveCount(0);
  await button('合成数据与连接').click();
  await expect(app()).toContainText('独立合成来源自动送达');
  await expect(button('模拟来源更新')).toHaveCount(0);
  await key('Escape');
  await attr('label', 'R-101').click();
  await delay(600);
  const camera = await read();
  await snap('source-18');

  // No control, reload, UI source step or injected frame. Open the first
  // record before the publisher releases its second independent read unit.
  await expect(app()).toHaveAttribute('data-version', '2', { timeout: 21000 });
  await assertRestored(camera, 'first publication');
  const at20 = await workspace(page);
  assert.equal(at20.requirements[0].currentPlan, '2026-12-20');
  assert.equal(at20.unread.length, 1);
  await attr('day-summary', '2026-12-15').click();
  await attr('reading', 'R-101/change/0').click();
  const panel = app().locator('#mp-inspector');
  const chosen = panel.locator('.wn-record[data-chosen=true]');
  const proof = chosen.locator('summary');
  await proof.click();
  await expect(proof).toBeFocused();
  await expect(chosen).toContainText('TRIAL-101-7');
  await expect(chosen).toContainText('联调窗口后移');
  await expect(panel.locator('[data-next-timing]')).toContainText('与当前交付同日');
  await delay(460);
  const reading = await read();
  await snap('source-20');

  await expect(app()).toHaveAttribute('data-version', '3', { timeout: 23000 });
  await expect(proof).toBeFocused();
  await expect(chosen.locator('details')).toHaveAttribute('open', '');
  await expect(chosen).toContainText('2026-12-18 → 2026-12-20');
  await expect(chosen).toContainText('当前交付计划 2026-12-22');
  await expect(panel.locator('[data-next-timing]')).toContainText('比当前交付早 2 天');
  await assertRestored(reading, 'second publication with proof open');
  const at22 = await workspace(page);
  assert.equal(at22.requirements[0].currentPlan, '2026-12-22');
  assert.deepEqual(at22.requirements[0].nextNode, row.nextNode);
  assert.deepEqual(at22.requirements.slice(1), initial.requirements.slice(1));
  assert.deepEqual(at22.requirements[0].changes.map(c => c.basis.id), ['TRIAL-101-7', 'TRIAL-101-8']);
  await snap('source-22');
  await chosen.getByRole('button', { name: '定位新计划' }).click();
  const located = attr('located', 'R-101/change/0');
  await expect(located).toContainText('当时计划 12/20');
  await snap('source-plan');
  await key('Escape');
  await expect(button('定位新计划')).toBeFocused();
  await assertRestored(reading, 'return to first proof');
  await panel.locator('[data-target="R-101/change/1"]').click();
  await expect(chosen).toContainText('增加回退演练');
  await chosen.getByRole('button', { name: '定位发生时间' }).click();
  await expect(attr('located', 'R-101/change/1')).toContainText('14:45');
  await snap('source-occurrence');
  return { camera, reading, commitments: [18, 20, 22], node: row.nextNode.plannedDate };
}

export async function afterRestart({ page, app, attr, button, snap }) {
  await expect(app()).toHaveAttribute('data-version', '3');
  const prior = await workspace(page, 2);
  const now = await workspace(page);
  assert.equal(prior.requirements[0].currentPlan, '2026-12-20');
  assert.equal(now.requirements[0].currentPlan, '2026-12-22');
  assert.ok(Date.parse(now.workCalendar.observedAt) <= Date.parse(now.observedAt));
  assert.equal(now.requirements[0].nextNode.plannedDate, '2026-12-20');
  assert.equal(now.requirements[0].changes.length, 2);
  await attr('day-summary', '2026-12-15').tap();
  await attr('reading', 'R-101/change/1').tap();
  const selected = app().locator('#mp-inspector .wn-record[data-chosen=true]');
  await selected.locator('summary').tap();
  await expect(selected.getByText('TRIAL-101-8', { exact: true })).toBeVisible();
  await expect(app().locator('[data-next-timing]')).toContainText('比当前交付早 2 天');
  const scope = await page.request.get(new URL('/__worknerve_next/workspace?requirementId=R-101', page.url()).href);
  const context = await scope.json();
  assert.equal(context.version, now.version);
  assert.equal(context.sourceRevision, now.sourceRevision);
  assert.deepEqual(context.outlook.deadlines, now.outlook.deadlines.filter(d => d.requirementId === 'R-101'));
  assert.equal(context.outlook.deadlines.find(d => d.kind === 'delivery').daysAfterNextNode, 2);
  await snap('source-restart');
  await button('关闭详情').tap();
  await expect(app().locator('#mp-inspector')).toHaveCount(0);
  await button('合成数据与连接').tap();
  await button('撤销合成授权').tap();
  await expect(app()).toHaveCount(0);
  await expect(button('恢复合成授权')).toBeVisible();
  const restricted = await page.request.get(new URL('/__worknerve_next/workspace?version=2', page.url()).href);
  assert.equal(restricted.status(), 403);
  const denied = await page.request.get(new URL('/__worknerve_next/workspace?requirementId=R-101', page.url()).href);
  assert.equal(denied.status(), 403);
  await snap('source-revoked');
}
