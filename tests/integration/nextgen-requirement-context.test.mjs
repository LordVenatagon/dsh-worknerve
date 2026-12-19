import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildBuiltinNextGenRevision, buildR101SourceBaseline, createNextGenWorkspaceRuntime,
  createBuiltinSyntheticRequirementsSource, readRequirementReadUnit } from '@worknerve/dsh-plugin/backend';

async function setup(t, data, extras = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'worknerve-context-'));
  const options = { databasePath: join(dir, 'context.sqlite'), ...extras };
  let runtime = createNextGenWorkspaceRuntime(options);
  t.after(() => { runtime.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 4 }); });
  assert.equal((await runtime.ingest(data)).status, 'ok');
  return {
    get rt() { return runtime; },
    restart() { runtime.close(); runtime = createNextGenWorkspaceRuntime(options); },
    branch(requirementId) { return runtime.query('A', { kind: 'requirement', requirementId }); },
    all() { return runtime.query('A', { kind: 'workspace' }).snapshot; }
  };
}
function verify(env, id) {
  const ctx = env.branch(id), full = env.all();
  assert.equal(ctx.status, 'ok');
  for (const key of ['version', 'digest', 'sourceRevision', 'observedAt', 'businessTimeZone'])
    assert.equal(ctx[key], full[key], key);
  assert.deepEqual(ctx.requirement, full.requirements.find(r => r.id === id));
  assert.deepEqual(ctx.outlook, { ...full.outlook, deadlines: full.outlook.deadlines.filter(d => d.requirementId === id) });
  assert.deepEqual(ctx.related.edges, ctx.edges);
  assert.equal(new Set(ctx.edges.map(e => e.id)).size, ctx.edges.length);
  assert.equal('unread' in ctx || 'workCalendar' in ctx, false);
  return ctx;
}

test('the requirement read preserves direct dependencies and internal material paths without expanding through a shared person', async t => {
  const data = buildR101SourceBaseline();
  const row = data.requirements[0], target = row.phases[1].tasks[0];
  const other = data.requirements[1].phases[0].tasks[0];
  const sharedOwner = target.ownerIds[0];
  assert.ok(data.edges.some(e => e.from === sharedOwner && e.to === other.id));
  const first = await setup(t, data);
  const original = verify(first, 'R-101');
  const ids = new Set([row.id, ...row.phases.flatMap(p => [p.id, ...p.tasks.map(t => t.id)]),
    ...Object.values(original.related).flat().map(o => o.id)]);
  assert.ok(original.edges.every(e => ids.has(e.from) && ids.has(e.to)));
  assert.ok(original.edges.some(e => e.from === 'ACT-101-1' && e.to === 'DOC-101-DESIGN'));
  assert.ok(!JSON.stringify(original).includes(other.id));
  assert.deepEqual(original.related.systems.map(s => s.id), ['SYS-ATLAS']);
  const updated = structuredClone(data);
  updated.sourceRevision++;
  const add = (from, to, kind) => updated.edges.push({ id: 'ADDED-' + updated.edges.length, from, to, kind });
  add(target.id, other.id, 'dependsOn');
  add(sharedOwner, 'DOC-102-1', 'about');
  updated.documents.push({ id: 'SHARED', title: '联审', kind: 'review', links: [target.id, other.id], version: 'v1' });
  updated.events.push({ id: 'OWN', type: 'review', label: '项目记录', objectId: row.id },
    { id: 'FOREIGN', type: 'review', label: '另一需求的记录', requirementId: 'R-102', objectId: target.id });
  updated.agentActivities.push({ id: 'PHASE-ONLY', agentId: 'OBSERVER', agentName: '进度助手', activity: 'observe',
    status: 'completed', objectId: row.phases[0].id, summary: '核实阶段' });
  updated.events.push({ id: 'EDGE-EVENT', type: 'review', label: '联审结论' },
    { id: 'OTHER-OBJECT', type: 'review', label: '其他任务记录', objectId: other.id });
  const activity = { agentId: 'OBSERVER', agentName: '进度助手', activity: 'observe', status: 'completed', summary: '联审' };
  updated.agentActivities.push({ ...activity, id: 'EDGE-ACTIVITY' },
    { ...activity, id: 'OTHER-ACTIVITY', requirementId: 'R-102' });
  add('EDGE-EVENT', target.id, 'about');
  add(target.id, 'EDGE-ACTIVITY', 'about');
  add('SHARED', 'EDGE-EVENT', 'evidence');
  for (const id of ['FOREIGN', 'OTHER-OBJECT', 'OTHER-ACTIVITY']) add(id, target.id, 'about');
  assert.equal((await first.rt.ingest(updated)).status, 'ok');
  const scoped = verify(first, 'R-101');
  assert.ok(scoped.edges.some(e => e.from === target.id && e.to === other.id));
  assert.ok(!scoped.edges.some(e => e.from === sharedOwner && e.to === other.id));
  assert.ok(scoped.related.events.some(e => e.id === 'OWN'));
  assert.ok(scoped.related.agentActivities.some(a => a.id === 'PHASE-ONLY'));
  assert.ok(scoped.related.events.some(e => e.id === 'EDGE-EVENT'));
  assert.ok(scoped.related.agentActivities.some(a => a.id === 'EDGE-ACTIVITY'));
  assert.ok(scoped.edges.some(e => e.from === 'SHARED' && e.to === 'EDGE-EVENT'));
  assert.ok(!scoped.related.events.some(e => e.id === 'FOREIGN' || e.id === 'OTHER-OBJECT'));
  assert.ok(!scoped.related.agentActivities.some(a => a.id === 'OTHER-ACTIVITY'));
  assert.ok(!scoped.related.documents.some(d => d.id === 'DOC-102-1'));
  assert.ok(scoped.related.documents.some(d => d.id === 'SHARED'));
  assert.ok(first.branch('R-102').related.documents.some(d => d.id === 'SHARED'));
  first.restart();
  assert.deepEqual(first.branch('R-101'), scoped);
});

test('all 22 branches match their authorized portfolio basis without copying peer deadlines or breaking report-to-run evidence', async t => {
  const env = await setup(t, buildBuiltinNextGenRevision(4));
  for (const row of env.all().requirements) verify(env, row.id);
  const result = env.branch('R-104');
  for (const from of ['DOC-104-RETEST', 'EVD-104-RETEST'])
    assert.ok(result.edges.some(e => e.from === from && e.to === 'CHECK-T-104-4-4-passed'));
  const view = env.rt.openView('A');
  const target = { kind: 'requirement', requirementId: 'R-104' };
  for (const extra of [{ version: 1 }, { objectId: 'R-101' }, { depth: 2 }])
    assert.equal(view.query({ ...target, ...extra }).reason, 'invalid-query');
  for (const bad of [
    { ...target, kind: 'workspace' }, { ...target, kind: 'workspace', version: 1 },
    { ...target, kind: 'neighborhood', objectId: 'R-102' }, { kind: 'workspace', objectId: 'R-101' },
    { kind: 'neighborhood', objectId: 'R-101', version: 1 }, { kind: 'workspace', depth: 2 },
    { kind: 'workspace', requirementID: 'R-101' }, null
  ]) {
    assert.deepEqual(view.query(bad), { status: 'unavailable', reason: 'invalid-query' });
    const frames = [];
    view.observe(bad, { onEvent: e => frames.push(e) }).cancel();
    assert.deepEqual(frames, [{ type: 'closed', reason: 'cancelled' }]);
  }
  assert.equal(view.query({ ...target, requirementId: 'R-404' }).reason, 'not-found');
  assert.equal(env.rt.query('B', target).reason, 'grant-required');
  env.rt.revoke('A');
  assert.equal(env.branch('R-104').reason, 'revoked');
  env.rt.grant('A');
  assert.equal(view.query(target).reason, 'grant-required');
  assert.deepEqual(env.branch('R-104'), result);
});

test('reschedules change the distance to the same next milestone, without changing its deadline', async t => {
  let instant = Date.parse('2026-12-19T15:59:59Z');
  const env = await setup(t, buildR101SourceBaseline(), {
    r101Stream: 'context', evaluationClock: { kind: 'trial', now: () => instant }
  });
  const distance = () => {
    const ctx = verify(env, 'R-101');
    const deadlines = ctx.outlook.deadlines;
    return [deadlines.find(d => d.kind === 'delivery').daysAfterNextNode,
      deadlines.find(d => d.kind === 'node').days];
  };
  assert.deepEqual(distance(), [-2, 1]);
  for (const [revision, date, occurredAt, days] of [
    [7, '2026-12-20', '2026-12-15T02:30:00Z', 0], [8, '2026-12-22', '2026-12-15T06:45:00Z', 2]
  ]) {
    const source = createBuiltinSyntheticRequirementsSource({ revision, date, occurredAt });
    assert.equal(await env.rt.receiveR101(() => readRequirementReadUnit(source)), 'ok');
    assert.deepEqual(distance(), [days, 1]);
  }
  instant = Date.parse('2026-12-20T16:00:00Z');
  assert.deepEqual(distance(), [2, -1]);
  assert.equal(env.branch('R-101').version, 3);
});

test('unverified gaps, absent milestone, already finished stage or ambiguous attribution cannot promise time for verification', async t => {
  const env = await setup(t, buildR101SourceBaseline());
  let revision = 1;
  for (const mutate of [
    r => { r.scheduleCoverage = 'partial'; },
    r => { r.coverage = 'partial'; r.limitations = ['团队覆盖缺失']; },
    r => { r.nextNode = null; },
    r => { r.phases[2].actualDate = '2026-12-14'; },
    r => { r.lifecycle = 'completed'; }
  ]) {
    const input = buildR101SourceBaseline();
    input.sourceRevision = ++revision;
    mutate(input.requirements[0]);
    assert.equal((await env.rt.ingest(input)).status, 'ok');
    assert.ok(verify(env, 'R-101').outlook.deadlines.every(d => !('daysAfterNextNode' in d)));
  }
});
