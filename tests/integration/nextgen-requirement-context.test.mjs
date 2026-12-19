import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { project } from '../../packages/dsh-plugin/src/client/workspace/data.ts';
import { personalWork, prerequisiteHint } from '../../packages/dsh-plugin/src/client/workspace/personal.ts';
import { releaseReadiness } from '../../packages/dsh-plugin/src/client/workspace/progress.ts';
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
  const phases = new Set(ctx.requirement.phases.map(p => p.id));
  const tasks = new Set(ctx.requirement.phases.flatMap(p => p.tasks.map(t => t.id)));
  assert.deepEqual(ctx.verification, {
    prerequisites: full.verification.prerequisites.filter(c => tasks.has(c.taskId)),
    checks: full.verification.checks.filter(c => tasks.has(c.taskId)),
    releases: full.verification.releases.filter(c => phases.has(c.phaseId))
  });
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

const decision = 'PH-104-5', checkId = 'T-104-4-4';
const release = snapshot => releaseReadiness(project(snapshot), 'R-104', decision);
function scenario() {
  const data = structuredClone(buildBuiltinNextGenRevision(4));
  const row = data.requirements.find(r => r.id === 'R-104');
  const tests = row.phases.find(p => p.kind === 'verification');
  const ship = row.phases.find(p => p.id === decision);
  const step = ship.tasks[0];
  const extra = {
    ...tests, id: 'PH-104-4b', title: '并行审查', tasks: [{
      ...tests.tasks[0], id: 'T-104-4b', phaseId: 'PH-104-4b', title: '并行复核',
      state: 'blocked', dependsOn: [], relatedDocumentIds: [], evidenceIds: [], agentActivityIds: []
    }]
  };
  row.phases.push(extra);
  const depend = (from, to) => data.edges.push({ id: 'P-' + data.edges.length, from, to, kind: 'dependsOn' });
  return { data, row, tests, extra, step, ship, depend };
}

test('release checks use explicit direct prerequisites across parallel phases, not the closest test lane', async t => {
  const { data, tests, step, extra, ship, depend } = scenario();
  depend(extra.tasks[0].id, step.id); // A consumer of the decision, not a prerequisite.
  const env = await setup(t, data);
  const first = verify(env, 'R-104');
  assert.equal(first.requirement.phases.findIndex(p => p.id === decision),
    first.requirement.phases.findIndex(p => p.id === extra.id) + 1);
  const before = release(env.all());
  assert.deepEqual([before.phaseId, before.passed, before.total], [tests.id, 1, 4]);
  assert.equal(before.mixed, 1);
  assert.equal(before.blocked, 1);

  // Declare one prerequisite by task, one by edge, a whole phase by edge
  // and another task from outside the current requirement. Do not expand it.
  const releaseIds = ship.tasks.map(t => t.id);
  for (const item of ship.tasks) item.dependsOn = [];
  data.edges = data.edges.filter(e => !(releaseIds.includes(e.from) && e.kind === 'dependsOn'));
  const external = data.requirements[0].phases[0].tasks[0].id;
  step.dependsOn.push(tests.tasks[2].id, external);
  depend(step.id, checkId);
  depend(ship.id, extra.id);
  depend(step.id, extra.tasks[0].id);
  const development = data.requirements.find(r => r.id === 'R-104').phases[2].tasks[0];
  development.state = 'active';
  depend(step.id, development.id);
  data.sourceRevision++;
  data.edges.reverse();
  assert.equal((await env.rt.ingest(data)).status, 'ok');
  const current = verify(env, 'R-104');
  const inputs = current.verification.prerequisites.filter(c => c.taskId === step.id);
  assert.deepEqual(Object.fromEntries(inputs.map(c => [c.targetId, c.status])), {
    [tests.tasks[2].id]: 'finished', [checkId]: 'unresolved', [external]: 'unresolved',
    [extra.tasks[0].id]: 'blocked', [development.id]: 'open'
  });
  assert.equal(inputs.length, 5);
  const gate = current.verification.releases[0];
  assert.deepEqual(gate.testIds, [tests.tasks[2].id, checkId, extra.tasks[0].id]);
  assert.deepEqual(gate.unresolvedIds, [external]);
  assert.deepEqual(gate.otherTaskIds, [development.id]);
  assert.deepEqual([gate.coverage, gate.passed], ['partial', 1]);
  const view = release(env.all());
  assert.deepEqual(view.groups.map(g => [g.phase.id, g.tasks.length]), [[tests.id, 2], [extra.id, 1]]);
  assert.deepEqual(view.other.map(b => b.task.id), [development.id]);
  assert.deepEqual(view.blockers.map(b => b.task.id), [checkId, extra.tasks[0].id]);
  assert.equal(view.total, 3);
  env.restart();
  assert.deepEqual(verify(env, 'R-104').verification, current.verification);
  const historical = env.rt.query('A', { kind: 'workspace', version: first.version }).snapshot;
  assert.deepEqual(historical.verification.releases.find(c => c.phaseId === decision), first.verification.releases[0]);
});

test('a pending input changes the personal explanation, never the declared state, date or unread count', async t => {
  const data = structuredClone(buildBuiltinNextGenRevision(1));
  const r = data.requirements.find(r => r.id === 'R-113');
  const design = r.phases[1].tasks[0], implementation = r.phases[2].tasks[0];
  const env = await setup(t, data);
  const explain = snapshot => {
    const v = project(snapshot, { personId: 'P-ZHOU', binding: 'synthetic-demo' });
    const mine = personalWork(v);
    const own = mine.current.find(item => item.id === implementation.id);
    assert.equal(mine.current.length, 7);
    assert.equal(own.outcome, '待开始');
    assert.equal(own.when, '已超期 6 天');
    assert.equal(snapshot.unread.length, 0);
    return prerequisiteHint(v, own);
  };
  const first = env.all();
  assert.equal(explain(first), '前置 · 方案设计进行中 · 孙禾、林晓');
  assert.equal(explain({ ...first, verification: undefined }), undefined);
  const status = (view, taskId, target) => view.verification.prerequisites
    .filter(input => input.taskId === taskId && input.targetId === target).map(input => input.status);
  assert.deepEqual(status(first, 'T-104-5-1', checkId), ['failed']);
  for (const [state, result] of [['blocked', '受阻'], ['unknown', '待核'], ['cancelled', '待核'], ['done', '']]) {
    design.state = state;
    data.sourceRevision++;
    assert.equal((await env.rt.ingest(data)).status, 'ok');
    assert.equal(explain(env.all()), result ? '前置 · 方案设计' + result + ' · 孙禾、林晓' : undefined);
  }
  assert.deepEqual(status(verify(env, r.id), implementation.id, design.id), ['finished']);
  assert.deepEqual(status(first, implementation.id, design.id), ['open']);
});

test('no declared verification or missing coverage cannot yield an all-clear from a nearby pass', async t => {
  const { data, row, tests, ship, step } = scenario();
  const ids = new Set(ship.tasks.map(t => t.id));
  for (const t of ship.tasks) t.dependsOn = [];
  data.edges = data.edges.filter(e => !(ids.has(e.from) && e.kind === 'dependsOn'));
  const env = await setup(t, data);
  const empty = release(env.all());
  assert.deepEqual([empty.coverage, empty.total, empty.passed], ['unknown', 0, 0]);
  step.dependsOn.push(tests.tasks[2].id);
  row.coverage = 'partial';
  row.limitations = ['仅有冒烟测试可见'];
  data.sourceRevision++;
  assert.equal((await env.rt.ingest(data)).status, 'ok');
  const partial = release(env.all());
  assert.deepEqual([partial.coverage, partial.total, partial.passed], ['partial', 1, 1]);
  const legacy = { ...env.all() };
  delete legacy.verification;
  const v = project(legacy), smoke = v.tasks.get(tests.tasks[2].id);
  assert.equal(v.result(smoke), '结果待核');
  assert.equal(v.testRuns.get(smoke.id).length, 2);
  assert.equal(release(legacy), undefined);
});

test('the source cannot supply its own verdict and a projected pass never closes an open execution', async t => {
  const { data, tests } = scenario();
  data.verification = { prerequisites: [{ taskId: 'T-104-5-1', targetId: 'T-104-4-3', status: 'finished' }],
    checks: [], releases: [{ phaseId: decision, coverage: 'complete', passed: 500 }] };
  const smoke = tests.tasks[2];
  smoke.state = 'blocked';
  const passed = data.events.find(e => e.objectId === smoke.id && e.type === 'test-passed');
  data.events.push({ ...passed, type: 'test-failed', id: 'FOREIGN-RUN', requirementId: 'R-101' },
    { ...passed, type: 'test-failed', id: 'FUTURE-RUN', at: '2026-12-17T04:00:00Z' },
    { ...passed, type: 'test-failed', id: 'NO-SOURCE', source: undefined });
  const env = await setup(t, data, { evaluationClock: { kind: 'trial', now: () => Date.parse('2026-12-20T00:00:00Z') } });
  const current = verify(env, 'R-104').verification;
  const observed = current.checks.find(c => c.taskId === smoke.id);
  assert.deepEqual([observed.observed, observed.result, observed.scopes[0].runIds.length], ['passed', 'blocked', 2]);
  assert.equal(current.prerequisites.find(c => c.taskId === 'T-104-5-1' && c.targetId === smoke.id).status, 'blocked');
  assert.equal(current.releases[0].passed, 0);
  assert.equal(release(env.all()).blocked, 2);
});
