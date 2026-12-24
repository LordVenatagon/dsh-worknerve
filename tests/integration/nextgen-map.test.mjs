import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { buildBuiltinNextGenRevision, createNextGenWorkspaceRuntime } from '@worknerve/dsh-plugin/backend';
import { project, day } from '../../packages/dsh-plugin/src/client/workspace/domain/data.ts';
import { bindReading } from '../../packages/dsh-plugin/src/client/workspace/session/scene.ts';
import { projectSource } from './nextgen-project-source.mjs';
import { attention, choiceFor } from '../../packages/dsh-plugin/src/client/workspace/domain/attention.ts';
import { ZoomPath } from '../../packages/dsh-plugin/src/client/workspace/camera/zoomPath.ts';
import { buildWorld, projection, unit } from '../../packages/dsh-plugin/src/client/workspace/domain/geometry.ts';
import { CameraDriver } from '../../packages/dsh-plugin/src/client/workspace/camera/camera.ts';

const raw = (n = 1) => structuredClone(buildBuiltinNextGenRevision(n));
const plan = data => attention(projectSource(data));
const mark = data => plan(data).marks.get('R-101');
const spec = data => data.documents.find(d => d.id === 'DOC-101-DESIGN');
const closeTo = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, a + ' versus ' + b);

test('current task → upstream design, agent advisory, no blind assignment on stage or role alone', () => {
  const data = raw();
  const item = mark(data);
  assert.equal(item.anchor, 'PH-101-2');
  assert.equal(item.task, 'T-101-2-1');
  assert.equal(item.target.id, spec(data).id);
  assert.equal(item.agent, 'ACT-101-1');
  assert.match(item.reason, /设计发布检查清单/);
  assert.ok(!data.requirements[0].phases[1].tasks[0].relatedDocumentIds.includes(item.target.id));
  assert.equal(plan(data).marks.get('R-106').label, '需求说明');
  for (const r of data.requirements.filter(r => r.lifecycle === 'completed')) assert.equal(plan(data).marks.get(r.id), undefined);

  // A shared name, shared person or an Agent reference is insufficient.
  const active = data.requirements[0].phases[1].tasks[0];
  active.dependsOn = [];
  data.edges = data.edges.filter(e => !(e.kind === 'dependsOn' && e.from === active.id));
  assert.equal(mark(data).target.kind, 'task');
  assert.equal(mark(data).label, '受阻任务');
  data.requirements[0].phases[1].tasks[1].state = 'ready';
  assert.equal(mark(data), undefined);
  active.relatedDocumentIds.push(spec(data).id);
  assert.equal(mark(data).target.id, spec(data).id);
  spec(data).updatedAt = '2026-12-16T07:00:01Z';
  assert.equal(mark(data), undefined, 'a future revision is not a current working document');
  delete spec(data).updatedAt;
  assert.equal(mark(data), undefined, 'missing freshness stays unknown');
});

test('explicit person trace distinguishes active and blocked work without guessing the viewer', () => {
  const a = plan(raw());
  assert.equal(a.marksFor('P-ZHOU').get('R-101').target.id, 'DOC-101-DESIGN');
  assert.equal(a.marksFor('P-CHEN').get('R-101').target.id, 'T-101-2-2');
  assert.equal(a.marksFor('P-LIN').has('R-101'), false, 'an upstream designer is not the active implementer');
  assert.equal(a.marksFor('unmapped').size, 0);
  assert.equal(a.marks.get('R-101').target.id, 'DOC-101-DESIGN');
});

test('equally relevant material is grouped, structured agent citation can break ties only in scope', () => {
  const data = raw(), current = data.requirements[0].phases[1].tasks[0];
  const twin = { ...spec(data), id: 'different-design-with-the-same-name' };
  data.documents.unshift(twin);
  data.requirements[0].phases[0].tasks[0].relatedDocumentIds.unshift(twin.id);
  assert.equal(mark(data).target.id, 'DOC-101-DESIGN', 'do not use the first document');
  assert.equal(mark(data).alternative, undefined);
  const agent = data.agentActivities.find(a => a.objectId === current.id);
  for (const patch of [{ status: 'failed' }, { at: '2026-12-16T12:00:00Z' }, { at: '2026-10-01T00:00:00Z' },
    { requirementId: 'R-103' }, { objectId: 'T-101-2-2' }]) {
    const copy = structuredClone(data);
    Object.assign(copy.agentActivities.find(a => a.id === agent.id), patch);
    assert.deepEqual(mark(copy).alternative.map(c => c.target.id).sort(), [twin.id, spec(data).id].sort());
  }
  agent.status = 'failed';
  twin.title = '存档索引'; twin.text = '归档目录树结构';
  assert.equal(mark(data).target.id, 'DOC-101-DESIGN');
  assert.equal(mark(data).alternative, undefined);
  // No magic ID or relation by title. A different work item can consume it via
  // its own explicit dependency, even when the upstream task is in another route.
  const other = data.requirements[5].phases[0];
  other.kind = 'implementation';
  other.tasks[0].dependsOn = [data.requirements[0].phases[0].tasks[0].id];
  other.tasks[0].title = '实现发布检查清单';
  assert.equal(plan(data).marks.get('R-106').target.id, spec(data).id);
});

test('only granted references influence attribution, while a direct prerequisite opens in its own origin', () => {
  const data = raw(), current = data.requirements[0].phases[1].tasks[0];
  for (const refs of [undefined, []]) {
    const view = project({ ...projectSource(data).snapshot, activityReferences: refs });
    assert.equal(attention(view).marks.get('R-101').agent, undefined);
  }
  const foreign = data.requirements.find(r => r.id === 'R-104').phases[1].tasks[0];
  const external = 'DOC-104-DESIGN';
  current.dependsOn.push(foreign.id);
  foreign.relatedDocumentIds.push(external);
  data.edges.find(e => e.from === 'ACT-101-1' && e.to === spec(data).id).to = external;
  assert.equal(mark(data).agent, undefined);
  assert.equal(mark(data).target.id, spec(data).id);
  // The visible foreign design is now the only eligible handoff.
  delete spec(data).text;
  const view = projectSource(data), pick = attention(view).marks.get('R-101');
  assert.equal(pick.target.id, external);
  assert.equal(pick.agent, undefined);
  assert.equal(pick.target.recommendedFrom, 'R-101');
  assert.equal(bindReading(view, pick.target).req, 'R-104');
});

test('each equally relevant material retains the activity that actually cited it', () => {
  const data = raw(), task = data.requirements[0].phases[1].tasks[0];
  const doc = { ...spec(data), id: 'OTHER-DESIGN' };
  const a = { ...data.agentActivities.find(a => a.id === 'ACT-101-1'), id: 'OTHER-ACTIVITY' };
  data.documents.push(doc);
  data.requirements[0].phases[0].tasks[0].relatedDocumentIds.push(doc.id);
  data.agentActivities.push(a);
  task.agentActivityIds.push(a.id);
  data.edges.push({ id: 'OTHER-CITATION', from: a.id, to: doc.id, kind: 'about' });
  const pick = mark(data);
  assert.equal(pick.alternative.length, 2);
  assert.equal(choiceFor(pick, doc.id).agent, a.id);
  assert.equal(choiceFor(pick, spec(data).id).agent, 'ACT-101-1');
});

test('a business handoff changes the recommendation, a passive activity cannot complete work', () => {
  const first = raw(), advanced = raw(2);
  const check = mark(advanced);
  assert.equal(mark(first).target.kind, 'document');
  assert.equal(check.target.id, 'EVD-REV2-R101-1');
  assert.match(check.reason, /worknerve-nextgen-synthetic/);
  delete advanced.evidence.find(e => e.id === check.target.id).source;
  assert.equal(mark(advanced).label, '受阻任务');
  assert.equal(first.requirements[0].phases[1].tasks[0].state, 'active');
  const [design, implementation, verification] = first.requirements[0].phases;
  implementation.state = 'done';
  verification.state = 'current';
  verification.tasks[0].state = 'active';
  const report = first.documents.find(d => d.id === 'DOC-101-2');
  report.text = '验证范围与结果';
  report.updatedAt = '2026-12-16T07:00:01Z';
  assert.equal(mark(first), undefined, 'report dated later than observation is withheld');
  report.updatedAt = '2026-12-15T02:40:00Z';
  assert.equal(mark(first).target.id, report.id);
  verification.state = 'done';
  assert.equal(mark(first), undefined);
  design.state = 'current';
  design.tasks[0].state = 'active';
  assert.equal(mark(first).label, '需求说明');
  first.requirements[0].lifecycle = 'completed';
  assert.equal(mark(first), undefined);
});

test('a narrow requirement view never picks a phase by position when current is unknown or ambiguous', () => {
  for (const count of [0, 2]) {
    const data = raw();
    const req = data.requirements[0];
    req.phases.forEach((phase, i) => { phase.state = i < count ? 'current' : 'unknown'; });
    req.nextNode = null;
    const nav = new CameraDriver(projectSource(data), () => {});
    nav.resize({ width: 375, height: 720 });
    // Inspect the camera destination without a browser animation clock.
    nav.remember = () => {};
    nav.move = dest => { nav.c = dest; };
    nav.current(req.id);
    assert.equal(nav.c.key, req.id);
    assert.equal(nav.c.x, nav.world.byId.get(req.id).center.x);
    assert.equal(nav.row.activePhases.length, count);
  }
});

test('shared work stays reachable without a phase, a duplicate owner or an invented dependency', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'worknerve-shared-'));
  const runtime = createNextGenWorkspaceRuntime({ databasePath: join(dir, 'shared.sqlite') });
  t.after(() => { runtime.close(); rmSync(dir, { recursive: true, maxRetries: 3 }); });
  const data = raw();
  const base = data.requirements[0];
  const task = base.phases[1].tasks[0];
  for (const id of ['AUX-A', 'AUX-B']) {
    data.requirements.push({ ...base, id, title: id, originalPlan: base.currentPlan,
      changes: [], nextNode: null, phases: [] });
    data.edges.push({ id: 'ref-' + id, kind: 'relatedTo',
      from: id === 'AUX-A' ? id : task.id, to: id === 'AUX-A' ? task.id : id });
  }
  const ingested = await runtime.ingest(data, { expectedEpoch: 1 });
  assert.equal(ingested.status, 'ok', JSON.stringify(ingested));
  const view = runtime.openView('A');
  const map = project(view.query({ kind: 'workspace' }).snapshot);
  const neighborhood = view.query({ kind: 'neighborhood', objectId: task.id, depth: 1 });
  for (const id of ['AUX-A', 'AUX-B']) {
    assert.ok(neighborhood.objects.some(o => o.id === id));
    const row = map.byId.get(id);
    assert.deepEqual(row.relatedTasks, [task.id]);
    assert.deepEqual(row.all, []);
    assert.equal(row.current, undefined);
    assert.equal(map.places.get('task/' + task.id).req, base.id);
    assert.equal(map.prerequisites.get(task.id).has(id), false);
    assert.equal(buildWorld(map).byId.get(id).stops.length, 0);
  }
});

test('document body is versioned, scoped, validated and removed atomically with its observation', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'worknerve-day-map-'));
  const databasePath = join(dir, 'synthetic.sqlite');
  let runtime = createNextGenWorkspaceRuntime({ databasePath });
  t.after(() => { runtime.close(); rmSync(dir, { recursive: true, maxRetries: 3 }); });
  const first = raw();
  const doc = spec(first);
  const ingest = data => runtime.ingest(data, { expectedEpoch: 1 });
  assert.equal((await ingest(first)).status, 'ok');
  const scoped = id => runtime.query('A', { kind: 'requirement', requirementId: id }).related.documents;
  const nearby = () => runtime.query('A', { kind: 'neighborhood', objectId: 'T-101-1-1', depth: 1 }).objects;
  assert.equal(spec({ documents: scoped('R-101') }).text, doc.text);
  assert.equal(spec({ documents: scoped('R-106') }), undefined);
  assert.equal(spec({ documents: nearby() }).text, doc.text);
  const changed = raw();
  spec(changed).text = 'body changed in the same source revision';
  assert.equal((await ingest(changed)).status, 'conflict');
  const second = raw(2);
  spec(second).text = { value: 'not a string' };
  assert.equal((await ingest(second)).status, 'invalid');
  assert.equal(spec({ documents: scoped('R-101') }).text, doc.text);
  delete spec(second).text;
  assert.equal((await ingest(second)).status, 'ok');
  assert.ok(!Object.hasOwn(spec({ documents: nearby() }), 'text'));
  assert.equal(spec(runtime.query('A', { kind: 'workspace', version: 1 }).snapshot).text, doc.text);
  runtime.close();
  // Reopen the schema a pre-text release would have left on this disk.
  const db = new DatabaseSync(databasePath);
  try { db.exec('DROP TABLE nextgen_document_text'); } finally { db.close(); }
  runtime = createNextGenWorkspaceRuntime({ databasePath });
  assert.ok(!Object.hasOwn(spec({ documents: scoped('R-101') }), 'text'));
  assert.equal(runtime.query('B', { kind: 'workspace' }).status, 'unavailable');
});

test('opening lens centers the local day and preserves business state, independently of source order or distant outliers', () => {
  const data = raw();
  data.requirements.reverse();
  data.requirements[0].currentPlan = '2050-01-01';
  const view = projectSource(data), nav = new CameraDriver(view, () => {},
    { date: '2026-12-17', time: '08:00', at: day('2026-12-17') - 1 / 6 });
  assert.notEqual(nav.today, view.today);
  for (const [width, height, days] of [[350, 736, 7], [480, 736, 9], [959, 572], [1119, 761], [1510, 980]]) {
    nav.resize({ width, height });
    const pr = projection(nav.c, nav.d);
    const today = day(nav.today);
    if (days) {
      // Portrait opens on complete day cells with today in the middle.
      closeTo(pr.x(today * unit), width / 2);
      closeTo(pr.x((today - days / 2) * unit), 0);
      closeTo(pr.x((today + days / 2) * unit), width);
    } else closeTo(pr.x(today * unit), width / 2);
    assert.ok(width / pr.px <= 21);
    assert.ok(nav.visible.every(r => r.row.r.lifecycle === 'active'));
    assert.equal(nav.visible.length, 16);
    assert.equal(nav.world.today.entries[0].row.r.id, 'R-101');
    const center = pr.point(nav.nodes.get('PH-101-2'));
    assert.ok(Math.abs(center.y - height / 2) < 24 && center.x < width);
    const before = pr.inverse(center);
    for (const axis of ['time', 'density']) {
      const c = new ZoomPath(axis, nav.c, center).advance(nav.c, nav.d, center, 1.55, 1.4);
      const after = projection(c, nav.d).inverse(center);
      closeTo(after.x, before.x); closeTo(after.y, before.y);
      if (axis === 'time') assert.equal(c.z, nav.c.z);
      else closeTo(c.time * c.z, nav.c.time * nav.c.z);
    }
  }
  const after = raw();
  after.observedAt = '2026-12-16T16:30:00Z';
  const next = projectSource(after), driver = new CameraDriver(next, () => {});
  assert.equal(next.today, '2026-12-17', 'use business timezone across midnight');
  assert.notEqual(driver.world.routes[0].row.r.id, 'R-101');
  assert.equal(driver.world.today.entries.find(e => e.row.r.id === 'R-104').signal, '今天交付');
});

test('arrival of evidence and a longer delivery route do not move occupied objects or stack routes', () => {
  const before = buildWorld(projectSource(raw()));
  for (const id of ['R-101', 'R-103', 'R-106']) {
    const after = buildWorld(projectSource(raw(2)), before, id);
    const prev = before.byId.get(id);
    assert.equal(after.byId.get(id).lane, prev.lane);
    for (const route of after.routes) for (const other of after.routes) {
      if (route.lane !== other.lane || route === other) continue;
      assert.ok(other.left > route.right || route.left > other.right);
    }
    for (const key of ['PH-101-2', 'T-101-2-1', 'T-101-2-1/person/P-ZHOU', 'T-101-2-1/activity/ACT-101-1']) {
      if (id !== 'R-101') continue;
      closeTo(after.nodes.get(key).x, before.nodes.get(key).x);
      closeTo(after.nodes.get(key).y, before.nodes.get(key).y);
    }
  }
});

test('test items keep separate histories and a rerun does not count as a second item', () => {
  const data = raw();
  const v = projectSource(data);
  const phase = v.phases.get('PH-104-4');
  assert.deepEqual(phase.tasks.map(v.result), ['进行中', '受阻', '通过', '未通过']);
  assert.equal(v.testRuns.get('T-104-4-3').length, 2);
  data.events = data.events.filter(e => e.objectId !== 'T-104-4-4');
  assert.equal(projectSource(data).result(phase.tasks[3]), '结果待核');
});

test('shared editions keep the entry path and link-only documents agree across projection and SQL', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'worknerve-links-'));
  const runtime = createNextGenWorkspaceRuntime({ databasePath: join(dir, 'scope.sqlite') });
  t.after(() => { runtime.close(); rmSync(dir, { recursive: true, maxRetries: 3 }); });
  const input = raw();
  const shared = 'SHARED-REVIEW';
  const row = 'R-104', phase = 'PH-104-4', task = 'T-104-4-4';
  const documents = [
    [shared, [task, 'T-101-2-1']], ['REQ-ONLY', [row]], ['PHASE-ONLY', [phase]], ['TASK-ONLY', []]
  ];
  for (const [id, links] of documents) {
    input.documents.push({ id, title: '联审记录 ' + id, kind: 'review', version: 'v1', links,
      updatedAt: '2026-12-16T04:35:00Z', text: '联审内容' });
  }
  input.requirements.find(r => r.id === row).phases.flatMap(p => p.tasks)
    .find(t => t.id === task).relatedDocumentIds.push('TASK-ONLY');
  assert.equal((await runtime.ingest(input, { expectedEpoch: 1 })).status, 'ok');
  const query = selector => runtime.query('A', selector);
  const view = project(query({ kind: 'workspace' }).snapshot);
  const scoped = id => query({ kind: 'requirement', requirementId: id }).related.documents.map(d => d.id);
  const adjacent = id => query({ kind: 'neighborhood', objectId: id, depth: 1 }).objects.map(o => o.id);
  const readings = attention(view).readings;
  for (const [id, refs] of documents) {
    assert.ok(scoped(row).includes(id));
    assert.ok(view.byId.get(row).docs.includes(id));
    assert.equal(readings.byReq.get(row).filter(r => r.target.id === id).length, 1);
    assert.equal(readings.all.filter(r => r.target.id === id).length, 1);
    assert.equal(scoped('R-101').includes(id), id === shared);
    assert.ok(!scoped('R-106').includes(id));
    for (const ref of refs.length ? refs : [task]) {
      assert.ok(adjacent(ref).includes(id));
      assert.ok(adjacent(id).includes(ref));
    }
  }
  assert.equal(view.search(shared)[0].req, undefined);
  assert.equal(view.search(shared + ' R-104')[0].req, row);
  assert.equal(view.documentOrigin(shared, 'R-101'), 'R-101');
  assert.equal(view.documentOrigin(shared, row), row);
  assert.equal(view.documentOrigin(shared, 'R-106'), undefined);
  assert.ok(view.documentsFor(view.tasks.get(task)).includes(shared));
  runtime.revoke('A');
  assert.equal(query({ kind: 'neighborhood', objectId: shared }).reason, 'revoked');
});
