import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildBuiltinNextGenRevision } from '@worknerve/dsh-plugin/backend';
import { project } from '../../packages/dsh-plugin/src/client/workspace/domain/data.ts';
import { personalChanges, taskSubject } from '../../packages/dsh-plugin/src/client/workspace/domain/personalChanges.ts';
import { collectReadings } from '../../packages/dsh-plugin/src/client/workspace/domain/signals.ts';
import { hasWorkScope, mapItem, personalWork, selectWork, workReason, workScopeLabel, workScopes } from '../../packages/dsh-plugin/src/client/workspace/domain/personal.ts';
import { compactAssignment, mapAssignment } from '../../packages/dsh-plugin/src/client/workspace/map/personalPanel.ts';
import { composeLayers, indexLayers, mapAssignments } from '../../packages/dsh-plugin/src/client/workspace/layers/layerModel.ts';
import { CameraDriver } from '../../packages/dsh-plugin/src/client/workspace/camera/camera.ts';

const viewer = { personId: 'P-ZHOU', binding: 'synthetic-demo', label: '合成演示身份' };
const make = (raw = structuredClone(buildBuiltinNextGenRevision(1)), bound = viewer) => project({
  ...raw, schema: 'worknerve.nextgen.workspace.v1', version: raw.sourceRevision, digest: 'personal-test'
}, bound);

test('without an authenticated viewer binding the same authorized portfolio has no personal view', () => {
  const plain = make(undefined, null);
  assert.equal(plain.viewer, undefined);
  assert.equal(personalWork(plain), undefined);
  assert.equal(plain.rows.length, 22, 'all authorized requirements remain visible');
  const unknown = make(undefined, { personId: 'P-NOT-IN-PEOPLE', binding: 'synthetic-demo' });
  assert.equal(unknown.viewer, undefined, 'a binding to an unknown person is not trusted');
  assert.equal(personalWork(unknown), undefined);
});

test('personal work follows explicit ownership, not attention, blocked work of others or completed tasks', () => {
  const v = make();
  const mine = personalWork(v);
  assert.ok(mine);
  assert.equal(mine.personId, 'P-ZHOU');
  assert.equal(mine.name, '周岚');
  assert.equal(mine.binding, 'synthetic-demo');
  assert.equal(mine.label, '合成演示身份');
  assert.deepEqual(mine.current.map(i => i.id), ['T-113-3-1', 'T-104-4-1', 'T-101-2-1', 'T-108-3-1', 'T-110-1-1', 'T-109-2-1', 'T-106-1-3']);
  assert.deepEqual(mine.later.map(i => i.id), ['T-115-4-1', 'T-107-4-1']);
  assert.equal(mine.all.length, 9);
  assert.ok(mine.all.every(i => i.task.ownerIds.includes('P-ZHOU')));
  assert.deepEqual([...mine.requirementIds].sort(), ['R-101', 'R-104', 'R-106', 'R-108', 'R-109', 'R-110', 'R-113']);
  const undated = mine.currentByReq.get('R-106')[0];
  assert.equal(undated.id, 'T-106-1-3');
  assert.equal(undated.group, 'current', 'undated open work remains actionable now, not silently dropped or pushed to later');
  assert.equal(undated.when, '日期未知');
  assert.equal(undated.at, null);
  assert.equal(undated.plannedDate, undefined);
  assert.equal(undated.tone, 'ready');
  assert.equal(undated.task.plannedDate, undefined);
  assert.equal(undated.task.actualDate, undefined);
  // A pending-confirmation Agent suggestion belongs to the owned task as
  // advice only: it is counted separately, never as a task or formal change.
  assert.equal(mine.pendingAgents.length, 1);
  assert.equal(mine.pendingAgents[0].item.id, 'T-101-2-1');
  assert.equal(mine.pendingAgents[0].activity.id, 'ACT-101-2');
  assert.equal(mine.pendingAgents[0].activity.status, 'pending-confirmation');
  assert.equal(mine.pendingAgents[0].activity.agentName, '规划观测 Agent');
  assert.match(mine.pendingAgents[0].activity.summary, /供周岚确认/);
  assert.equal(mine.all.length, 9, 'Agent advice does not increase the task count');
  assert.equal(mine.current.length, 7);
  assert.equal(mine.currentByReq.get('R-101')[0].pendingAgents.length, 1);
  const muted = personalWork(v, new Set(['ACT-101-2']));
  assert.equal(muted.pendingAgents.length, 0, 'a locally muted advice leaves personal reminders');
  assert.equal(muted.currentByReq.get('R-101')[0].pendingAgents.length, 0);
  assert.equal(muted.all.length, 9, 'muting advice never changes tasks or responsibility');
  assert.deepEqual(mine.currentByReq.get('R-104').map(i => i.id), ['T-104-4-1']);
  // R-104's blocked integration exercise belongs to 陈拓; the failed test item
  // belongs to 许澄. Neither becomes 周岚's responsibility by being nearby.
  assert.ok(!mine.all.some(i => ['T-104-4-2', 'T-104-4-4', 'T-101-2-2'].includes(i.id)));
  assert.ok(!mine.all.some(i => i.id === 'T-101-2-3'), 'completed ownership is not an open personal task');
  const overdue = mine.currentByReq.get('R-113')[0];
  assert.equal(overdue.tone, 'overdue');
  assert.equal(overdue.when, '已超期 6 天');
  assert.equal(overdue.outcome, '待开始');
  const today = mine.currentByReq.get('R-104')[0];
  assert.equal(today.tone, 'active');
  assert.equal(today.when, '今天');
  assert.equal(today.title, '迁移测试 · 全量回归');
  const later = mine.byReq.get('R-107')[0];
  assert.equal(later.group, 'later');
  assert.equal(later.tone, 'planned');
  assert.equal(later.when, '计划 12/22');
  const world = new CameraDriver(v, () => {}).world;
  const centers = world.today.centers.map(e => e.row.r.id);
  assert.deepEqual(centers.slice(0, 7), ['R-104', 'R-113', 'R-101', 'R-110', 'R-109', 'R-108', 'R-106']);
  assert.deepEqual(centers.slice(0, 7).map(id => world.byId.get(id).lane), [0, -1, 1, -2, 2, -3, 3]);
  assert.equal(centers.length, 22, 'no requirement is removed from the portfolio');
});

test('blocked responsibility is prioritised, unknown dates stay unknown and undated work remains reachable', () => {
  const v = make(structuredClone(buildBuiltinNextGenRevision(1)), { personId: 'P-CHEN', binding: 'synthetic-demo', label: '合成演示身份' });
  const chen = personalWork(v);
  assert.ok(chen);
  assert.equal(chen.current[0].tone, 'blocked');
  assert.ok(chen.current[0].id === 'T-101-2-2' || chen.current[0].id === 'T-104-4-2' || chen.current[0].tone === 'blocked');

  const raw = structuredClone(buildBuiltinNextGenRevision(1));
  const r101 = raw.requirements[0];
  r101.phases[1].tasks.push({ id: 'T-101-2-9', phaseId: 'PH-101-2', requirementId: 'R-101', title: 'Implementation · 未排期复核',
    state: 'ready', ownerIds: ['P-ZHOU'], dependsOn: [], relatedDocumentIds: [], evidenceIds: [], agentActivityIds: [] });
  r101.phases[3].tasks[0].ownerIds = [...new Set([...r101.phases[3].tasks[0].ownerIds, 'P-ZHOU'])];
  r101.phases[3].tasks[0].plannedDate = '2026-12-20';
  r101.phases[3].tasks[0].state = 'ready';
  const mine = personalWork(make(raw));
  const undated = mine.all.find(i => i.id === 'T-101-2-9');
  assert.ok(undated);
  assert.equal(undated.plannedDate, undefined);
  assert.equal(undated.when, '日期未知');
  assert.equal(undated.at, null);
  assert.equal(undated.group, 'current');
  assert.ok(mine.currentByReq.get('R-101').some(i => i.id === 'T-101-2-9'));
});

test('the same owned task determines the map position and the direct action, even with overdue later plans', () => {
  const raw = structuredClone(buildBuiltinNextGenRevision(1));
  const r101 = raw.requirements[0];
  const later = r101.phases[3].tasks[0];
  later.ownerIds = ['P-ZHOU'];
  later.state = 'planned';
  later.plannedDate = '2026-12-14';
  const v = make(raw);
  const mine = personalWork(v);
  const tasks = mine.byReq.get('R-101');
  assert.equal(tasks.length, 2);
  assert.equal(tasks[1].overdueDays, 2);
  assert.equal(mapItem(tasks, v.today).id, 'T-101-2-1');
  assert.equal(mapItem([tasks[1]], v.today).id, later.id);
  const nav = new CameraDriver(v, () => {});
  assert.equal(nav.world.today.centers[2].row.r.id, 'R-101');
  const h = (tag, props, ...children) => ({ tag, props, children });
  const ui = { h, nav, v, mine, layers: { includes: () => true } };
  assert.equal(mapAssignment(ui, 'R-101').children[0].props['data-mine-task'], 'T-101-2-1');
  assert.equal(compactAssignment(ui, 'R-101').button.props['data-mine-task'], 'T-101-2-1');
});

test('manual layers retain the matching personal actions, including a subset of one requirement', () => {
  const source = structuredClone(buildBuiltinNextGenRevision(1));
  const phase = source.requirements.find(r => r.id === 'R-104').phases.find(p => p.id === 'PH-104-4');
  const second = phase.tasks[1];
  second.ownerIds.push(viewer.personId);
  const third = phase.tasks[2];
  third.ownerIds = [viewer.personId];
  third.state = 'ready';
  const v = make(source), mine = personalWork(v);
  const index = indexLayers(v, collectReadings(v).byReq, [{
    id: 'selected', label: '已选任务', targets: [phase.tasks[0], third].map(t =>
      ({ requirementId: 'R-104', kind: 'task', id: t.id }))
  }]);
  const onMap = enabled => mapAssignments(mine, composeLayers(index, new Set(['R-104']), enabled), 'R-104');
  for (const enabled of [null, ['tasks'], ['tasks', 'documents'], ['adapter/selected', 'tasks']]) {
    const items = onMap(enabled);
    assert.equal(items.length, 3);
    assert.equal(mapItem(items, v.today).id, second.id);
  }
  const subset = onMap(['adapter/selected', 'documents']);
  assert.deepEqual(subset.map(t => t.id).sort(), [phase.tasks[0].id, third.id].sort());
  assert.equal(mapItem(subset, v.today).id, phase.tasks[0].id);
  for (const enabled of [[], ['documents'], ['activity']]) assert.deepEqual(onMap(enabled), []);
  assert.equal(mine.byReq.get('R-104').length, 3, 'the global personal queue remains available');
});

test('opening camera centres on a requirement where the viewer has current work', () => {
  const raw = structuredClone(buildBuiltinNextGenRevision(1));
  raw.people.push({ id: 'P-ONLY110', name: '仅负责移动端', role: 'engineering', title: '工程师' });
  const target = raw.requirements[9];
  assert.equal(target.id, 'R-110');
  target.phases[0].tasks[0].ownerIds = ['P-ONLY110'];
  target.phases[0].tasks[0].state = 'active';
  const v = project({ ...raw, schema: 'worknerve.nextgen.workspace.v1', version: 1, digest: 'personal-start' },
    { personId: 'P-ONLY110', binding: 'synthetic-demo', label: '合成演示身份' });
  const mine = personalWork(v);
  assert.deepEqual([...new Set(mine.current.map(i => i.reqId))], ['R-110']);
  const driver = new CameraDriver(v, () => {});
  const route = driver.world.byId.get('R-110');
  assert.ok(route);
  assert.equal(driver.zero.y, route.center.y - 4, 'zero view starts around the viewer current requirement');
  assert.equal(driver.c.y, driver.zero.y);
});

test('personal history explains completed work without claiming a teammate’s blockage or a different reschedule', () => {
  const snapshot = structuredClone(buildBuiltinNextGenRevision(2)), v = make(snapshot);
  const readings = collectReadings(v), changes = personalChanges(v, readings);
  const at = id => readings.all.find(r => r.target.id === id);
  const find = id => changes.get(at(id).key);
  assert.ok(!personalWork(v).all.some(item => item.id === 'T-101-2-1'));
  assert.match(find('EVT-REV2-R101-1').reason, /我负责 · 实现发布检查清单/);
  assert.ok(find('EVD-REV2-R101-1').owned);
  assert.ok(find('ACT-REV2-R101-1').owned);
  assert.match(find('DOC-101-DESIGN-R3').reason, /「实现发布检查清单」的前置交付物/);
  assert.equal(find('R-103/change/0'), undefined);
  const blocked = 'BLOCKED-T-104-5-3-2026-12-16';
  assert.equal(find(blocked), undefined);
  assert.match(taskSubject(v, at(blocked)), /陈拓 · 确认回滚与值班安排/);
  for (const actor of [null, { ...viewer, personId: 'unknown' }]) {
    const without = make(snapshot, actor);
    assert.equal(personalChanges(without, collectReadings(without)).size, 0);
  }
});

test('shared documents prefer an owned task over an indirect reference and keep one reading key', () => {
  const raw = structuredClone(buildBuiltinNextGenRevision(2));
  const doc = raw.documents.find(d => d.id === 'DOC-101-DESIGN-R3');
  doc.links.push('T-104-4-1');
  const v = make(raw), readings = collectReadings(v);
  const records = [...personalChanges(v, readings).values()].filter(e => e.reading.target.id === doc.id);
  assert.equal(records.length, 1);
  assert.equal(records[0].reading.req, 'R-104');
  assert.equal(records[0].reading.target.req, 'R-104');
  assert.equal(records[0].reading.key, readings.byKey.get(records[0].reading.key).key);
  assert.match(records[0].reason, /我负责 · 全量回归/);
});

test('a requirement reschedule concerns my open work without moving my task deadline', () => {
  const v = make(), readings = collectReadings(v), related = personalChanges(v, readings);
  const change = readings.byReq.get('R-101').find(r => r.target.kind === 'change');
  assert.match(related.get(change.key).reason, /涉及我负责的「实现发布检查清单」/);
  assert.equal(v.tasks.get('T-101-2-1').plannedDate, '2026-12-18');
  const next = make(buildBuiltinNextGenRevision(2));
  assert.ok(!personalChanges(next, collectReadings(next)).has(change.key));
});

test('task nodes bind personal evidence for current and finished work, never for an entire phase', () => {
  const raw = structuredClone(buildBuiltinNextGenRevision(2));
  const done = raw.evidence.find(e => e.id === 'EVD-REV2-R101-1');
  delete done.taskId;
  const active = { ...done, id: 'EV-LOCAL-OWNED', requirementId: 'R-104', nodeId: 'T-104-4-1' };
  const phase = { ...active, id: 'EV-LOCAL-PHASE', nodeId: 'PH-104-4' };
  const peer = { ...active, id: 'EV-LOCAL-PEER', nodeId: 'T-104-5-3' };
  raw.evidence.push(active, phase, peer);
  const v = make(raw), readings = collectReadings(v), mine = personalChanges(v, readings);
  const record = e => readings.all.find(r => r.target.id === e.id);
  assert.match(mine.get(record(done).key)?.reason ?? '', /实现发布检查清单/);
  assert.match(taskSubject(v, record(active)), /周岚 · 全量回归/);
  assert.ok(mine.has(record(active).key));
  assert.ok(v.phases.has(phase.nodeId));
  assert.equal(taskSubject(v, record(phase)), undefined);
  assert.match(taskSubject(v, record(peer)), /陈拓/);
  for (const e of [phase, peer]) assert.equal(mine.has(record(e).key), false);
  assert.ok(v.search(active.nodeId).some(p => p.id === active.id));
});

test('role work scopes derive coOwners, waitingFor and followedBy strictly from authorized facts', () => {
  assert.deepEqual([...workScopes], ['mine', 'shared', 'waiting', 'downstream']);
  for (const scope of workScopes) assert.ok(workScopeLabel[scope]);

  const v = make();
  const mine = personalWork(v);
  assert.ok(mine);

  // Explicit co-ownership, open upstream prerequisites, and open downstream dependents for P-ZHOU
  const shared = selectWork(mine, 'shared');
  assert.deepEqual(shared.all.map(i => i.id), ['T-113-3-1', 'T-104-4-1', 'T-101-2-1', 'T-110-1-1', 'T-107-4-1']);
  assert.deepEqual([...shared.byReq.keys()], ['R-113', 'R-104', 'R-101', 'R-110', 'R-107']);
  assert.equal(shared.pendingAgents.length, 1);
  assert.equal(shared.all.length, 5, 'pending agent advice stays separate from task counts in scoped lists');

  const waiting = selectWork(mine, 'waiting');
  assert.deepEqual(waiting.all.map(i => i.id), ['T-113-3-1', 'T-108-3-1', 'T-115-4-1', 'T-107-4-1']);
  assert.deepEqual(waiting.current.map(i => i.id), ['T-113-3-1', 'T-108-3-1']);
  assert.deepEqual(waiting.later.map(i => i.id), ['T-115-4-1', 'T-107-4-1']);
  assert.deepEqual([...waiting.requirementIds], ['R-113', 'R-108']);

  const downstream = selectWork(mine, 'downstream');
  assert.deepEqual(downstream.all.map(i => i.id), ['T-104-4-1', 'T-101-2-1', 'T-108-3-1', 'T-110-1-1', 'T-109-2-1', 'T-115-4-1', 'T-107-4-1']);

  assert.equal(selectWork(mine, 'mine'), mine);
  assert.equal(selectWork(mine), mine);

  // Spot-check exact relations and reasons
  const r113 = mine.all.find(i => i.id === 'T-113-3-1');
  assert.deepEqual(r113.coOwners, ['P-XU']);
  assert.deepEqual(r113.waitingFor.map(x => x.task.id), ['T-113-2-1']);
  assert.deepEqual(r113.followedBy, []);
  assert.equal(hasWorkScope(r113, 'shared'), true);
  assert.equal(hasWorkScope(r113, 'waiting'), true);
  assert.equal(hasWorkScope(r113, 'downstream'), false);
  assert.match(workReason(v, r113, 'shared'), /共同负责 · 许澄/);
  assert.match(workReason(v, r113, 'waiting'), /前置未齐 · .*孙禾、林晓 · 进行中/);
  assert.equal(workReason(v, r113, 'downstream'), undefined);

  const r104 = mine.all.find(i => i.id === 'T-104-4-1');
  assert.deepEqual(r104.coOwners, ['P-XU']);
  assert.deepEqual(r104.waitingFor, []);
  assert.deepEqual(r104.followedBy.map(t => t.id), ['T-104-5-1']);
  assert.match(workReason(v, r104, 'downstream'), /后续依赖我 · .*何川、陈拓/);
  assert.equal(workReason(v, r104, 'waiting'), undefined);

  const solo = mine.all.find(i => i.id === 'T-106-1-3');
  assert.equal(hasWorkScope(solo, 'mine'), true);
  assert.equal(hasWorkScope(solo, 'shared'), false);
  assert.equal(hasWorkScope(solo, 'waiting'), false);
  assert.equal(hasWorkScope(solo, 'downstream'), false);

  // Completed upstream/downstream, finished gate inputs, self-deps and unknown owners are excluded;
  // unresolved gate inputs stay in waitingFor with unresolved=true.
  const raw = structuredClone(buildBuiltinNextGenRevision(1));
  const r113Raw = raw.requirements.find(r => r.id === 'R-113');
  r113Raw.phases[1].tasks[0].state = 'done';
  r113Raw.phases[2].tasks[0].ownerIds.push('P-UNKNOWN-GHOST', 'P-ZHOU');
  r113Raw.phases[2].tasks[0].dependsOn.push('T-113-3-1');
  const r104Raw = raw.requirements.find(r => r.id === 'R-104');
  r104Raw.phases[4].tasks[0].state = 'done';
  raw.verification = {
    checks: [],
    releases: [],
    prerequisites: [{ taskId: 'T-108-3-1', targetId: 'T-108-2-1', status: 'unresolved' }]
  };
  const modified = make(raw);
  const nextMine = personalWork(modified);
  const next113 = nextMine.all.find(i => i.id === 'T-113-3-1');
  assert.deepEqual(next113.coOwners, ['P-XU'], 'unknown person ids and self id are never treated as co-owners');
  assert.deepEqual(next113.waitingFor, [], 'completed upstream task and self-dependency are excluded');
  const next104 = nextMine.all.find(i => i.id === 'T-104-4-1');
  assert.deepEqual(next104.followedBy, [], 'completed downstream task is excluded');
  const next108 = nextMine.all.find(i => i.id === 'T-108-3-1');
  assert.equal(next108.waitingFor.length, 1);
  assert.equal(next108.waitingFor[0].task.id, 'T-108-2-1');
  assert.equal(next108.waitingFor[0].unresolved, true);
  assert.match(workReason(modified, next108, 'waiting'), /待核/);

  // Anonymous viewer still produces no personal work
  assert.equal(personalWork(make(undefined, null)), undefined);
});
