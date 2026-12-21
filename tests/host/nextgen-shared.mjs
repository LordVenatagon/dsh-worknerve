import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { buildBuiltinNextGenRevision, createNextGenWorkspaceRuntime } from '@worknerve/dsh-plugin/backend';

const id = 'DOC-SHARED-REVIEW';
const task = 'T-104-4-4';

// Seed through the same validated source API before the installed host opens
// the isolated file. No HTTP interception or test-only route in the plugin.
export async function seedShared(databasePath) {
  const raw = structuredClone(buildBuiltinNextGenRevision(1));
  // The next built-in revision corrects a label in place, without
  // changing the evidence ID, source timestamp or version.
  raw.evidence.find(e => e.id === 'EVD-101-1').label = '设计校核 · 首次记录';
  const links = ['T-101-2-1', task];
  raw.documents.push({ id, title: '发布与迁移联审记录', kind: 'review', version: 'v1',
    text: '核对发布与迁移的回滚顺序。', updatedAt: '2026-12-16T04:35:00Z', links });
  for (const r of raw.requirements) for (const p of r.phases) for (const t of p.tasks) {
    if (links.includes(t.id)) t.relatedDocumentIds.push(id);
  }
  const runtime = createNextGenWorkspaceRuntime({ databasePath });
  try {
    assert.equal((await runtime.ingest(raw, { expectedEpoch: 1 })).status, 'ok');
  } finally { runtime.close(); }
}

export async function sharedJourney({ page, app, attr, button, read, assertRestored, key, snap }) {
  await key('Control+k');
  await page.getByRole('combobox', { name: '搜索业务对象' }).fill(task);
  await key('Enter');
  await expect(app()).toHaveAttribute('data-target', task);
  await button('查看当前对象详情').click();
  const pane = app().locator('#mp-inspector');
  const entry = pane.locator('[data-target="' + id + '"]');
  const origin = pane.locator('.wn-doc-origin');
  await expect(entry).toBeVisible();
  const before = await read();
  await entry.click();
  await expect(origin).toHaveAttribute('data-target', 'R-104');
  await expect(pane.locator('.wn-doc')).toContainText('回滚顺序');
  await snap('shared-entry');
  await button('返回上个对象').click();
  await expect(entry).toBeVisible();
  await assertRestored(before, 'resume original task');
  await entry.click();
  await button('定位更新时间').click();
  const marker = attr('located', id);
  await expect(marker).toBeInViewport();
  await expect(marker).toContainText('12:35');
  await snap('shared-marker');
  await marker.click();
  await expect(origin).toHaveAttribute('data-target', 'R-104');
  await button('关闭详情').click();
  await key('Escape');
  await expect(app()).toHaveAttribute('data-target', task);
  await assertRestored(before, 'return from document time');
  await button('合成数据与连接').click();
  await page.locator('#mp-revoke-btn').click();
  await page.locator('[data-mp-state-panel="revoked"]').waitFor();
  await expect(app()).toHaveCount(0);
  assert.deepEqual(await page.evaluate(() => Object.keys(sessionStorage).filter(k => k.startsWith('worknerve.nextgen.scene.'))), []);
  await page.locator('[data-mp-grant]').click();
  await page.locator('[data-mp-state-panel="granted"]').waitFor();
  await expect(app()).toHaveCount(0);
  await page.locator('[data-mp-reconnect]').click();
  await expect(app()).toHaveAttribute('data-version', '1');
  await expect(app()).toHaveAttribute('data-viewer', 'P-ZHOU');
  await expect(pane).toHaveCount(0);
  await key('Control+k');
  await page.getByRole('combobox', { name: '搜索业务对象' }).fill('EVD-101-1');
  await key('Enter');
  await expect(pane).toContainText('设计校核 · 首次记录');
  assert.ok(await page.evaluate(() => fetch('/__worknerve_next/control', { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'next' }) }).then(r => r.ok)));
  await expect(app()).toHaveAttribute('data-version', '2');
  await expect(pane).toContainText('来源已更正这条证据');
  await expect(pane).not.toContainText('合成证据 1');
  await expect(pane.locator('[data-visit-event]')).toHaveCount(0);
  await snap('shared-corrected-proof');
  await button('打开当前证据').click();
  await expect(pane).toContainText('合成证据 1');
  return { task, origin: 'R-104', before, reconnected: true };
}
