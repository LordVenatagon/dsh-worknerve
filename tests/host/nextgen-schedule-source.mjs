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

export async function scheduleJourney({ page, app, attr, button, read, assertRestored, key, snap, audit = false, recover }) {
  const prefix = audit ? 'CEDAR-' : 'TRIAL-101-';
  const capture = name => snap(audit ? name.replace('source-', 'audit-') : name);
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
  await capture('source-18');

  // No control, reload, UI source step or injected frame. Open the first
  // record before the publisher releases its second independent read unit.
  await expect(app()).toHaveAttribute('data-version', '2', { timeout: 21000 });
  await assertRestored(camera, 'first publication');
  const at20 = await workspace(page);
  assert.equal(at20.requirements[0].currentPlan, '2026-12-20');
  assert.equal(at20.unread.length, 1);
  if (recover) {
    assert.equal(at20.workCalendar.label, '研发值班日历');
    assert.equal(at20.workCalendar.revision, 1);
    await recover({ app, attr, key, snap });
    const restored = await workspace(page);
    assert.equal(restored.digest, at20.digest);
    assert.deepEqual(restored.unread, at20.unread);
    assert.equal(restored.workCalendar.revision, 2);
    await assertRestored(camera, 'calendar recovered between Cedar publications');
  }
  await attr('day-summary', '2026-12-15').click();
  await attr('reading', 'R-101/change/0').click();
  const panel = app().locator('#mp-inspector');
  const chosen = panel.locator('.wn-record[data-chosen=true]');
  const proof = chosen.locator('summary');
  await proof.click();
  await expect(proof).toBeFocused();
  await expect(chosen).toContainText(prefix + '7');
  if (audit) await expect(chosen).toContainText('change-desk/cedar/gated/R-101/shipOn');
  await expect(chosen).toContainText('联调窗口后移');
  await expect(panel.locator('[data-next-timing]')).toContainText('与当前交付同日');
  await delay(460);
  const reading = await read();
  await capture('source-20');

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
  assert.deepEqual(at22.requirements[0].changes.map(c => c.basis.id), [prefix + '7', prefix + '8']);
  await capture('source-22');
  await chosen.getByRole('button', { name: '定位新计划' }).click();
  const located = attr('located', 'R-101/change/0');
  await expect(located).toContainText('当时计划 12/20');
  await capture('source-plan');
  await key('Escape');
  await expect(button('定位新计划')).toBeFocused();
  await assertRestored(reading, 'return to first proof');
  await panel.locator('[data-target="R-101/change/1"]').click();
  await expect(chosen).toContainText('增加回退演练');
  await chosen.getByRole('button', { name: '定位发生时间' }).click();
  await expect(attr('located', 'R-101/change/1')).toContainText('14:45');
  await capture('source-occurrence');
  if (audit) {
    assert.equal(at22.workCalendar.state, 'current');
    assert.ok(at22.workCalendar.entries.some(e => e.label === '交付协调会'));
    return { camera, reading, commitments: [18, 20, 22], node: row.nextNode.plannedDate };
  }

  // Stay on the original edition through an independent revision. Then
  // leave that edition open when the implementation submits its evidence.
  await key('Escape');
  await button('关闭详情').click();
  await key('Control+k');
  await page.getByRole('combobox', { name: '搜索业务对象' }).fill('DOC-101-DESIGN');
  await key('Enter');
  const body = panel.locator('.wn-doc');
  await expect(body).toContainText('切换候选版本');
  const original = await body.innerText();
  const close = button('关闭详情');
  await close.focus();
  const originalView = await read();
  await snap('source-reading');
  await expect(app()).toHaveAttribute('data-version', '4', { timeout: 23000 });
  const edition = attr('edition', 'DOC-101-DESIGN-R3');
  await expect(edition).toContainText('新版本 v1.3');
  assert.equal(await body.innerText(), original);
  await expect(close).toBeFocused();
  await assertRestored(originalView, 'a real revision preserves the prior edition');
  const implementation = view => view.verification.prerequisites.find(input =>
    input.taskId === 'T-101-3-1' && input.targetId === 'T-101-2-1');
  const revised = await workspace(page);
  assert.equal(implementation(revised).status, 'open');
  assert.equal(revised.requirements[0].phases[1].tasks[0].state, 'active');
  assert.ok(revised.unread.some(n => n.id === 'DOC-101-DESIGN-R3'));
  await snap('source-revision');
  await edition.click();
  await expect(body).toContainText('最近一次快照编号');
  const revision = attr('visit-event', 'REVISION-101-9');
  await expect(revision).toContainText('15:20:00');
  await revision.focus();
  const top = () => body.evaluate(element => element.getBoundingClientRect().top);
  const beforeCompletion = await top();
  const revisionTop = await revision.evaluate(el => el.getBoundingClientRect().top);
  await snap('source-v13');
  await expect(app()).toHaveAttribute('data-version', '5', { timeout: 24000 });
  const implemented = attr('visit-event', 'IMPLEMENTED-101-10');
  await expect(implemented).toContainText('15:45:00');
  await expect(revision).toBeFocused();
  assert.ok(Math.abs(await top() - beforeCompletion) < 2, 'new proof does not move the body');
  assert.ok(Math.abs(await revision.evaluate(el => el.getBoundingClientRect().top) - revisionTop) < 2,
    'implementation record leaves the focused revision in place');
  await snap('source-completed');
  await implemented.click();
  await expect(app()).toHaveAttribute('data-event', 'IMPLEMENTED-101-10');
  await expect(attr('record', 'IMPLEMENTED-101-10')).toHaveAttribute('aria-current', 'step');
  await expect(attr('work-row', 'T-101-2-1')).toHaveAttribute('data-state', '已完成');
  await snap('source-implementation');
  const receipt = attr('moment', 'IMPLEMENTED-101-10').locator('[data-object="TRIAL-101-10"]');
  await receipt.click();
  await expect(panel).toContainText('缺少快照编号时保持待核实');
  await expect(panel).toContainText('15:45:05');
  await expect(panel).toContainText('synthetic-release-desk');
  await snap('source-completion-proof');
  await key('Escape');
  await expect(app()).toHaveAttribute('data-event', 'IMPLEMENTED-101-10');
  await key('Escape');
  await expect(implemented).toBeFocused();
  await key('Escape');
  await expect(edition).toBeFocused();
  assert.equal(await body.innerText(), original);
  const final = await workspace(page);
  assert.equal(implementation(final).status, 'finished');
  assert.deepEqual(final.requirements[0].changes, at22.requirements[0].changes);
  assert.deepEqual(final.requirements.slice(1), at22.requirements.slice(1));
  assert.deepEqual(final.requirements[0].nextNode, row.nextNode);
  assert.equal(final.requirements[0].phases[1].tasks[1].state, 'blocked');
  assert.ok(!final.unread.some(n => n.id === 'DOC-101-DESIGN-R3'));
  await snap('source-return');
  return { camera, reading, commitments: [18, 20, 22], node: row.nextNode.plannedDate };
}

export async function auditRestart({ page, app, attr, button, snap }) {
  await expect(app()).toHaveAttribute('data-version', '3');
  const prior = await workspace(page, 2), current = await workspace(page);
  assert.equal(prior.requirements[0].currentPlan, '2026-12-20');
  assert.equal(current.requirements[0].currentPlan, '2026-12-22');
  assert.deepEqual(current.requirements[0].changes.map(c => c.basis.id), ['CEDAR-7', 'CEDAR-8']);
  await attr('day-summary', '2026-12-15').tap();
  await attr('reading', 'R-101/change/1').tap();
  const selected = app().locator('#mp-inspector .wn-record[data-chosen=true]');
  await selected.locator('summary').tap();
  await expect(selected).toContainText('CEDAR-8');
  await expect(selected).toContainText('change-desk/cedar/gated/R-101/shipOn');
  await snap('audit-mobile');
  await button('关闭详情').tap();
  await button('合成数据与连接').tap();
  await button('撤销合成授权').tap();
  await expect(app()).toHaveCount(0);
  const denied = await page.request.get(new URL('/__worknerve_next/workspace?requirementId=R-101', page.url()).href);
  assert.equal(denied.status(), 403);
}

export async function afterRestart({ page, app, attr, button, snap }) {
  await expect(app()).toHaveAttribute('data-version', '5');
  const prior = await workspace(page, 2);
  const now = await workspace(page);
  assert.equal(prior.requirements[0].currentPlan, '2026-12-20');
  assert.equal(now.requirements[0].currentPlan, '2026-12-22');
  assert.ok(Date.parse(now.workCalendar.observedAt) <= Date.parse(now.observedAt));
  assert.equal(now.requirements[0].nextNode.plannedDate, '2026-12-20');
  assert.equal(now.requirements[0].changes.length, 2);
  assert.ok(!prior.documents.some(d => d.id === 'DOC-101-DESIGN-R3'));
  assert.ok(!now.unread.some(n => n.id === 'DOC-101-DESIGN-R3'));
  await attr('day-summary', '2026-12-15').tap();
  await attr('reading', 'DOC-101-DESIGN-R3').tap();
  await expect(app().locator('#mp-inspector .wn-doc')).toContainText('快照编号');
  await expect(attr('visit-event', 'IMPLEMENTED-101-10')).toContainText('15:45:00');
  await attr('edition', 'DOC-101-DESIGN').tap();
  await expect(app().locator('#mp-inspector .wn-doc')).not.toContainText('快照编号');
  await snap('source-old-mobile');
  await button('关闭详情').tap();
  await attr('day-summary', '2026-12-15').tap();
  await attr('reading', 'R-101/change/1').tap();
  const selected = app().locator('#mp-inspector .wn-record[data-chosen=true]');
  await selected.locator('summary').tap();
  await expect(selected.getByText('TRIAL-101-8', { exact: true })).toBeVisible();
  await expect(app().locator('[data-next-timing]')).toContainText('比当前交付早 2 天');
  const scope = await page.request.get(new URL('/__worknerve_next/workspace?requirementId=R-101', page.url()).href);
  const context = await scope.json();
  assert.equal(context.version, now.version);
  const inputs = snapshot => snapshot.verification.prerequisites.filter(c => c.taskId === 'T-101-3-1');
  assert.deepEqual(inputs(context), inputs(now));
  assert.deepEqual(inputs(context).map(c => c.status), ['finished', 'finished']);
  assert.deepEqual(inputs(prior).map(c => c.status), ['finished', 'open']);
  assert.ok(context.related.evidence.some(e => e.id === 'TRIAL-101-10' && e.taskId === 'T-101-2-1'));
  assert.ok(context.edges.some(e => e.from === 'DOC-101-DESIGN-R3' && e.to === 'IMPLEMENTED-101-10'));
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
