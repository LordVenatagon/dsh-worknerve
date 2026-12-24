import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildBuiltinNextGenRevision } from '@worknerve/dsh-plugin/backend';
import { day, project } from '../../packages/dsh-plugin/src/client/workspace/domain/data.ts';
import { composeLayers, groupAtScale, indexLayers } from '../../packages/dsh-plugin/src/client/workspace/layers/layerModel.ts';
import { buildWorld } from '../../packages/dsh-plugin/src/client/workspace/domain/geometry.ts';
import { resolveFocus } from '../../packages/dsh-plugin/src/client/workspace/domain/progress.ts';
import { taskMoments } from '../../packages/dsh-plugin/src/client/workspace/domain/moments.ts';
import { collectReadings } from '../../packages/dsh-plugin/src/client/workspace/domain/signals.ts';
import { projectSource } from './nextgen-project-source.mjs';

const raw = (revision = 4) => structuredClone(buildBuiltinNextGenRevision(revision));
const viewer = { personId: 'P-ZHOU', binding: 'synthetic-demo', label: '合成演示身份' };
const projectViewer = (source = raw(), who = viewer) => project({
  ...source, schema: 'worknerve.nextgen.workspace.v1', version: source.sourceRevision, digest: 'layers-viewer-' + source.sourceRevision
}, who);
const index = (view, custom = [], acknowledged) => indexLayers(view, collectReadings(view).byReq, custom, acknowledged);
const select = (data, enabled = null, ...rows) => composeLayers(data, new Set(rows), enabled);
const ids = facts => facts.map(f => f.target.id);
const find = (layer, req, id) => layer.rows.get(req)?.find(f => f.target.id === id);
const ref = (kind, id, requirementId = 'R-104') => ({ requirementId, kind, id });
const check = ref('task', 'T-104-4-4'), run = ref('event', 'CHECK-T-104-4-4-passed');
const report = ref('document', 'DOC-104-RETEST'), proof = ref('evidence', 'EVD-104-RETEST');
const activity = ref('activity', 'ACT-104-2');
const retest = { id: 'qa.retest', label: '复测', targets: [proof, report, activity, check, run, check] };
const qa = 'adapter/qa.retest';

test('7 built-in layers and adapter memberships use one union and retain authorized task results', () => {
  const view = projectSource(raw());
  const base = index(view);
  const layers = index(view, [retest, { id: 'tasks', label: '独立视图', targets: [
    { ...check, title: 'substitute', detail: 'passed', when: 1, priority: 1000 }, run
  ] }]);
  const all = select(layers, null, 'R-104'), facts = all.pick({ req: 'R-104' });
  assert.deepEqual(ids(facts), ids(base.rows.get('R-104')));
  assert.equal(new Set(facts.map(f => f.key)).size, facts.length);
  // Anonymous view omits `my-work`, exposes the other 6 built-in layers plus adapters.
  assert.ok(!all.definitions.some(d => d.id === 'my-work'), 'my-work must be omitted when anonymous');
  assert.deepEqual(
    all.definitions.filter(d => !d.id.startsWith('adapter/')).map(d => [d.id, d.category, d.kind]),
    [
      ['risks', 'signals', 'badge'],
      ['tasks', 'work', 'marker'],
      ['deliverables', 'artifacts', 'marker'],
      ['changes', 'signals', 'marker'],
      ['agent-activity', 'agents', 'badge'],
      ['people', 'relations', 'summary']
    ]
  );
  assert.deepEqual(find(layers, 'R-104', check.id).groups, ['risks', 'tasks', 'people', qa, 'adapter/tasks']);
  assert.deepEqual(find(layers, 'R-104', report.id).groups, ['deliverables', qa]);
  assert.deepEqual(find(layers, 'R-104', proof.id).groups, ['deliverables', qa]);
  assert.deepEqual(find(layers, 'R-104', run.id).groups, ['changes', qa, 'adapter/tasks']);
  assert.deepEqual(find(layers, 'R-104', activity.id).groups, ['agent-activity', qa]);

  const picked = select(layers, [qa, 'adapter/tasks', qa], 'R-104');
  const subset = picked.pick({ req: 'R-104' });
  assert.deepEqual(ids(subset), [check.id, run.id, report.id, proof.id, activity.id]);
  assert.equal(subset[0].detail, '结果不一致', 'a single passed retest cannot replace the source assessment');
  assert.equal(subset[0].when, day('2026-12-16'));
  assert.equal(subset[0].title, find(base, 'R-104', check.id).title);
  assert.deepEqual(picked.definitions.slice(-2).map(d => [d.id, d.count]), [[qa, 5], ['adapter/tasks', 2]]);
  assert.deepEqual(picked.definitions, all.definitions);
  assert.equal(picked.isLayerActive(qa), true);
  assert.equal(picked.isLayerActive('tasks'), false);
  assert.equal(picked.isKindActive('badge'), true);
  assert.equal(picked.isKindActive('marker'), false);
  assert.equal(picked.specs.get(qa)?.category, 'adapter');

  const none = select(layers, [], 'R-104');
  assert.equal(none.rows.size, 0);
  assert.deepEqual(none.definitions, all.definitions, 'disabled layers can still be turned back on');
  assert.equal(none.activePreset, 'stages-only');
  assert.equal(none.isKindActive('marker'), false);
  assert.deepEqual(select(layers, ['removed'], 'R-104').pick({ req: 'R-104' }), []);

  for (const id of ['risks', 'tasks', 'deliverables', 'changes', 'agent-activity', 'people', qa, 'adapter/tasks']) {
    const only = select(layers, [id], 'R-104');
    assert.deepEqual(only.rows.get('R-104'), facts.filter(f => f.groups.includes(id)));
  }
  const hidden = select(layers, [qa], 'R-101');
  assert.deepEqual(hidden.pick({ req: 'R-104' }), []);
  assert.ok(!hidden.definitions.some(d => d.id === qa));
});

test('my-work is strictly viewer-bound, presets and workScope linkage compose cleanly without fabricating facts', () => {
  const anon = index(projectSource(raw(1)));
  assert.ok(!anon.definitions.some(d => d.id === 'my-work'), 'anonymous portfolio never exposes my-work');

  const view = projectViewer(raw(1));
  const layers = index(view, [retest]);
  const allRows = new Set(view.rows.map(row => row.r.id));

  const auto = composeLayers(layers, allRows, null, undefined, 'waiting');
  assert.equal(auto.activePreset, 'auto');
  assert.equal(auto.enabled, null);
  assert.deepEqual(auto.boostedLayers, ['my-work', 'risks']);
  assert.ok(auto.definitions.some(d => d.id === 'my-work' && d.category === 'personal' && d.kind === 'badge'));

  const mineOnly = composeLayers(layers, allRows, ['my-work']);
  const myFacts = [...mineOnly.rows.values()].flat();
  assert.equal(myFacts.length, 9, 'pending agent advice never inflates my-work task count');
  assert.ok(myFacts.every(f => f.target.kind === 'task'));
  assert.ok(myFacts.every(f => view.tasks.get(f.target.id).ownerIds.includes('P-ZHOU')));
  assert.ok(!myFacts.some(f => f.target.id === 'T-104-4-4' || f.target.id === 'ACT-101-2'));

  const agentOnly = composeLayers(layers, new Set(['R-101']), ['agent-activity']);
  assert.ok(agentOnly.pick({ req: 'R-101' }).some(f => f.target.id === 'ACT-101-2'));
  assert.ok(agentOnly.pick({ req: 'R-101' }).every(f => f.target.kind === 'activity'));

  const myDelivery = composeLayers(layers, allRows, ['my-work', 'deliverables', 'risks'], 'my-delivery');
  assert.equal(myDelivery.activePreset, 'my-delivery');
  assert.deepEqual(myDelivery.boostedLayers, []);
  const customOverride = composeLayers(layers, allRows, ['my-work', 'deliverables', 'risks', 'people'], 'my-delivery');
  assert.equal(customOverride.activePreset, 'custom');

  // Verify `risks` includes failed/blocked events and late requirement changes without fabricating facts.
  const lateSource = raw(4);
  const lateReq = lateSource.requirements.find(r => r.id === 'R-101');
  lateReq.currentPlan = '2026-12-10';
  lateReq.changes.at(-1).next = '2026-12-10';
  const lateView = projectSource(lateSource);
  assert.equal(lateView.byId.get('R-101').late, true);
  const lateLayers = index(lateView);
  const lateRisksR101 = select(lateLayers, ['risks'], 'R-101').pick({ req: 'R-101' });
  assert.ok(lateRisksR101.some(f => f.target.kind === 'change'), 'late requirement change is surfaced in risks');
  const risksR104 = select(lateLayers, ['risks'], 'R-104').pick({ req: 'R-104' });
  assert.ok(risksR104.some(f => f.target.id === 'CHECK-T-104-4-4-failed'), 'test-failed event is surfaced in risks');
  assert.ok(risksR104.some(f => f.target.id === 'BLOCKED-T-104-5-3-2026-12-16'), 'blocked event is surfaced in risks');
});

test('people layer derives strictly from explicit ownership and preserves adapter person/phase rejection', () => {
  const source = raw(1);
  // Clear all owners on one task to ensure unowned tasks are not included in `people`.
  const r101 = source.requirements.find(r => r.id === 'R-101');
  r101.phases[0].tasks[0].ownerIds = [];
  const view = projectSource(source);
  const layers = index(view);
  const visible = select(layers, ['people'], 'R-101');
  const peopleFacts = visible.pick({ req: 'R-101' });
  assert.ok(peopleFacts.length > 0);
  assert.ok(peopleFacts.every(f => f.target.kind === 'task'));
  assert.ok(!peopleFacts.some(f => f.target.id === r101.phases[0].tasks[0].id));
  assert.ok(visible.people('R-101').length > 0);
  assert.deepEqual(select(layers, ['tasks'], 'R-101').people('R-101'), []);
});

test('legacy layer ID aliases normalize seamlessly to the new first-class layer IDs', () => {
  const view = projectSource(raw());
  const layers = index(view, [retest]);

  const byLegacyDocs = select(layers, ['documents'], 'R-104');
  const byDeliverables = select(layers, ['deliverables'], 'R-104');
  assert.deepEqual(byLegacyDocs.enabled, ['deliverables']);
  assert.deepEqual(ids(byLegacyDocs.pick({ req: 'R-104' })), ids(byDeliverables.pick({ req: 'R-104' })));
  assert.equal(byLegacyDocs.isLayerActive('documents'), true);
  assert.equal(byLegacyDocs.isLayerActive('deliverables'), true);

  const byLegacyActivity = select(layers, ['activity'], 'R-104');
  const bySplitActivity = select(layers, ['changes', 'agent-activity'], 'R-104');
  assert.deepEqual(byLegacyActivity.enabled, ['changes', 'agent-activity']);
  assert.deepEqual(ids(byLegacyActivity.pick({ req: 'R-104' })), ids(bySplitActivity.pick({ req: 'R-104' })));
  assert.equal(byLegacyActivity.isLayerActive('activity'), true);
});

test('filtering before folding preserves standalone deliverables, explicit runs and their distinct sources', () => {
  const v = projectSource(raw());
  const b = resolveFocus(buildWorld(v), check.id).branch;
  const layers = index(v, [retest]);
  const projectTask = (enabled, selected) => taskMoments(v, b, select(layers, enabled, b.req), selected);
  assert.deepEqual(projectTask([]), { moments: [], references: [] });
  const selected = projectTask([], run.id).moments;
  assert.deepEqual(ids(selected), [run.id]);
  assert.deepEqual(selected[0].sources, []);
  const deliverables = projectTask(['deliverables']).moments;
  assert.ok(deliverables.every(m => m.asset?.kind === 'document' || m.asset?.kind === 'evidence'));
  assert.equal(v.time(deliverables.find(m => m.target.id === report.id).at), '2026-12-16 17:12:05');
  assert.equal(v.time(deliverables.find(m => m.target.id === proof.id).at), '2026-12-16 17:12:05');
  assert.deepEqual(ids(projectTask(['documents']).moments), ids(deliverables), 'legacy documents alias matches deliverables');
  const changesOnly = projectTask(['changes']).moments.find(m => m.target.id === run.id);
  assert.deepEqual(changesOnly.sources, []);
  const combined = projectTask(['changes', 'deliverables']).moments.find(m => m.target.id === run.id);
  assert.deepEqual(combined.sources.map(s => s.id).sort(), [report.id, proof.id]);
  assert.deepEqual(projectTask([qa]).moments.find(m => m.target.id === run.id).sources.map(s => s.id).sort(),
    [report.id, proof.id]);
});

test('unsupported definitions, positional change locators, missing targets and foreign origins never make a fact', () => {
  const view = projectSource(raw());
  const r = 'R-101', known = ref('task', 'T-101-2-1', r);
  const invalid = [null, {}, ref('person', 'P-ZHOU'), ref('phase', 'PH-104-4'), ref('task', 'missing'),
    ref('event', report.id), ref('change', r + '/change/0', r), ...retest.targets.map(t => ({ ...t, requirementId: r }))];
  const layers = index(view, [null, {}, { ...retest, id: 'not/allowed' }, { ...retest, label: '   ' },
    { ...retest, targets: null }, { ...retest, targets: invalid }, { id: 'valid', label: 'one', targets: [known, ...invalid] },
    { id: 'valid', label: 'two', targets: [check] }]);
  const visible = select(layers, ['adapter/valid', qa], r, 'R-104');
  assert.deepEqual(visible.definitions.filter(d => d.id.startsWith('adapter/')).map(d => [d.label, d.count]), [['one', 1]]);
  assert.deepEqual(ids(visible.pick({ req: r })), [known.id]);
  assert.deepEqual(visible.pick({ req: 'R-104' }), []);
  assert.ok(select(layers, ['changes'], r).rows.get(r).some(f => f.target.kind === 'change'));
  assert.ok(select(layers, ['activity'], r).rows.get(r).some(f => f.target.kind === 'change'));
});

test('shared documents preserve each authorized origin and only the explicitly linked phases', () => {
  const source = raw();
  const doc = source.documents.find(d => d.id === report.id);
  doc.links.push('T-101-2-1', 'T-101-2-1', 'PH-101-3', 'PH-104-2');
  source.requirements[0].phases[1].tasks[0].agentActivityIds.push(activity.id);
  const view = projectSource(source);
  const layers = index(view, [retest, { id: 'shared', label: '共享报告', targets: [
    { ...report, requirementId: 'R-101' }, { ...activity, requirementId: 'R-101' }
  ] }]);
  const visible = select(layers, ['deliverables', 'adapter/shared', qa], 'R-101', 'R-104');
  const local = find(visible, 'R-101', report.id), other = find(visible, 'R-104', report.id);
  assert.deepEqual(local.phases, ['PH-101-2', 'PH-101-3']);
  assert.deepEqual(other.phases, ['PH-104-4', 'PH-104-2']);
  assert.deepEqual(local.groups, ['deliverables', 'adapter/shared']);
  assert.deepEqual(other.groups, ['deliverables', qa]);
  assert.notEqual(local.key, other.key);
  assert.deepEqual(visible.pick({ req: 'R-101', keys: [other.key] }), []);
  assert.deepEqual(visible.pick({ req: 'R-101', keys: [local.key, local.key] }), [local]);
  assert.equal(find(layers, 'R-101', activity.id), undefined, 'a task link cannot transfer a foreign activity');
  assert.deepEqual(find(layers, 'R-104', activity.id).phases, ['PH-104-4']);
});

test('a new projection refreshes facts, drops obsolete keys and cannot reopen a removed grant', () => {
  const current = projectSource(raw());
  const earlier = select(index(projectSource(raw(3)), [retest]), [qa], 'R-104');
  const old = find(earlier, 'R-104', check.id);
  assert.equal(old.detail, '未通过');
  assert.equal(find(earlier, 'R-104', report.id), undefined);
  const visible = select(index(current, [retest]), [qa], 'R-104');
  assert.equal(visible.pick({ req: 'R-104', keys: [old.key] })[0].detail, '结果不一致');
  const prior = find(visible, 'R-104', report.id);
  const changed = raw();
  changed.documents.find(d => d.id === report.id).version = 'v2.0';
  const next = select(index(projectSource(changed), [retest]), [qa], 'R-104');
  assert.deepEqual(next.pick({ req: 'R-104', keys: [prior.key] }), []);
  assert.match(find(next, 'R-104', report.id).title, /v2\.0/);
  const cached = collectReadings(current).byReq;
  for (const t of retest.targets) current.places.delete(t.kind + '/' + t.id);
  const removed = select(indexLayers(current, cached, [retest]), [qa], 'R-104');
  assert.deepEqual(removed.pick({ req: 'R-104', keys: [prior.key, old.key] }), []);
  assert.ok(!removed.definitions.some(d => d.id === qa));
});

test('only admitted readings can supply data, with unlocated facts available through the row', () => {
  const source = raw();
  source.documents.find(d => d.id === report.id).updatedAt = '2099-01-01T00:00:00Z';
  const view = projectSource(source);
  const readings = collectReadings(view).byReq;
  const event = readings.get('R-104').find(r => r.target.id === run.id);
  readings.get('R-104').push(event, event);
  readings.get('R-101').push({ ...event, req: 'R-101', target: { ...event.target, req: 'R-101' } });
  const layers = indexLayers(view, readings, [retest]);
  assert.equal(find(layers, 'R-104', report.id), undefined);
  assert.equal(find(layers, 'R-101', run.id), undefined);
  assert.equal(layers.rows.get('R-104').filter(f => f.target.id === run.id).length, 1);
  const unknown = find(layers, 'R-101', 'EVD-101-2');
  assert.equal(unknown.when, undefined);
  assert.deepEqual(groupAtScale([unknown], () => 25, 80, 40), []);
  assert.deepEqual(find(layers, 'R-104', proof.id).phases, ['PH-104-4']);
});

test('change identity survives reordering, without duplicate locators or reuse for another occurrence', () => {
  const source = raw(), req = 'R-101';
  const [first] = index(projectSource(source)).rows.get(req).filter(f => f.target.kind === 'change');
  const changes = source.requirements[0].changes;
  const count = changes.length;
  changes.reverse();
  changes.push(structuredClone(changes[0]));
  const updated = select(index(projectSource(source)), ['changes'], req);
  const rows = updated.pick({ req }).filter(f => f.target.kind === 'change');
  assert.equal(rows.length, count);
  const [same] = updated.pick({ req, keys: [first.key] });
  assert.equal(same.when, first.when);
  assert.notEqual(same.target.id, first.target.id);
  changes[0].basis.id = 'another-observation';
  changes.pop();
  assert.deepEqual(select(index(projectSource(source)), ['changes'], req).pick({ req, keys: [first.key] }), []);
});

test('a stale task stays unconfirmed, appears in risks and an absent date cannot create a calendar point', () => {
  const source = raw();
  const task = source.requirements.flatMap(r => r.phases.flatMap(p => p.tasks)).find(t => t.id === check.id);
  task.reference = { source: 'sample', number: 'A3', stale: true, lastState: 'blocked' };
  delete task.actualDate;
  delete task.plannedDate;
  source.events = source.events.filter(e => e.objectId !== task.id || e.type !== 'task-started');
  const layer = index(projectSource(source), [retest]);
  const stale = find(layer, 'R-104', check.id);
  assert.match(stale.title, /上次确认/);
  assert.equal(stale.detail, '当前待核');
  assert.equal(stale.when, undefined);
  assert.ok(stale.priority < find(layer, 'R-104', 'T-104-5-3').priority);
  assert.ok(stale.groups.includes('risks'), 'stale task remains discoverable in risks layer');
});

test('wall time, civil dates and actual completion stay distinct across local display zones', () => {
  const source = raw();
  const end = source.events.find(e => e.id === 'LOG-completed-T-108-1-2');
  end.at = '2026-12-15T04:29:00Z';
  const view = project(projectSource(source).snapshot, undefined, 'America/Los_Angeles');
  const layers = index(view);
  const task = find(layers, 'R-108', end.objectId);
  assert.equal(task.when, view.atDay(end.at));
  assert.equal(task.when, find(layers, 'R-108', end.id).when);
  assert.notEqual(task.when, day('2026-12-15'));
  assert.match(task.stamp, /12\/14 18:00 .*20:29/);
  assert.equal(find(layers, 'R-104', check.id).when, day('2026-12-16'));
  const change = find(layers, 'R-101', 'R-101/change/0');
  assert.equal(change.when, view.atDay(source.requirements[0].changes[0].occurredAt));
});

test('a run and two later proofs split at scale without rounding, duplication or invented time', () => {
  const layers = select(index(projectSource(raw()), [retest]), [qa, 'deliverables', 'changes'], 'R-104');
  const facts = [proof, report, run].map(t => find(layers, 'R-104', t.id));
  const t0 = facts[2].when;
  assert.equal(Math.round((facts[1].when - t0) * 86400), 5);
  assert.equal(facts[0].when, facts[1].when);
  assert.match(facts[0].stamp, /17:12:05$/);
  const near = groupAtScale(facts, d => 100 + (d - t0) * 86400 * 22, 320, 84);
  assert.deepEqual(near.map(g => ids(g.facts)), [[run.id], [report.id, proof.id]]);
  const far = groupAtScale([...facts, ...facts], d => 100 + (d - t0) * 86400, 320, 84);
  assert.deepEqual(far.map(g => ids(g.facts)), [[run.id, report.id, proof.id]]);
  assert.equal(far[0].left + far[0].width / 2, 100);
  assert.deepEqual(ids(facts), [proof.id, report.id, run.id], 'the composition order is untouched');
});

test('dense edges, equal priorities and a chain of neighbors retain exact anchors and disjoint hit boxes', () => {
  const points = [0, 1, 77, 79.99, 80, 80.01, 159, 160, 217, 239, 239.99, 240, 360, -1, NaN, Infinity];
  const items = points.map((when, i) => ({ when, key: String(i), priority: i === 3 ? 14 : 5 }));
  const x = d => d;
  for (const width of [1, 5, 40, 240, 360, 900]) for (const room of [1, 42, 80, 120]) {
    const groups = groupAtScale(items, x, width, room);
    assert.deepEqual(groups, groupAtScale([...items].reverse(), x, width, room));
    const keys = groups.flatMap(g => g.facts.map(f => f.key));
    assert.deepEqual(keys.sort(), items.filter(f => f.when >= 0 && f.when < width).map(f => f.key).sort());
    let last = 0, anchor = -Infinity;
    for (const group of groups) {
      const first = group.facts[0].when;
      assert.ok(first - anchor >= room);
      assert.ok(group.facts.every(f => Math.abs(f.when - first) < room));
      assert.ok(last <= group.left && group.left <= first);
      assert.ok(group.width > 0 && group.left + group.width <= width + 1e-9);
      assert.ok(first <= group.left + group.width);
      last = group.left + group.width;
      anchor = first;
    }
  }
  assert.deepEqual(groupAtScale(items, x, 0, 80), []);
});
