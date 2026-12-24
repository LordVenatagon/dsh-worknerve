import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildBuiltinNextGenRevision } from '@worknerve/dsh-plugin/backend';
import { day } from '../../packages/dsh-plugin/src/client/workspace/domain/data.ts';
import { projectSource } from './nextgen-project-source.mjs';
import { buildWorld, projection, unit } from '../../packages/dsh-plugin/src/client/workspace/domain/geometry.ts';
import { observedAt, strands, taskMoments } from '../../packages/dsh-plugin/src/client/workspace/domain/moments.ts';
import { phaseWindow, resolveFocus, schedule } from '../../packages/dsh-plugin/src/client/workspace/domain/progress.ts';
import { eventLinks, eventText, sourceEvents } from '../../packages/dsh-plugin/src/client/workspace/domain/eventLinks.ts';
import { runContext } from '../../packages/dsh-plugin/src/client/workspace/domain/sourceTrail.ts';
import { freeLabel, markerSize, packCaptions, packMarkers, placePins } from '../../packages/dsh-plugin/src/client/workspace/domain/rail.ts';

const check = 'T-104-4-4', mapping = 'T-104-3-3', pass = 'CHECK-T-104-4-4-passed';
const raw = () => structuredClone(buildBuiltinNextGenRevision(4));
function inspect(data, id = check) {
  const v = projectSource(data);
  const focus = resolveFocus(buildWorld(v), id);
  return { v, focus, ...taskMoments(v, focus.branch) };
}
const ids = list => list.map(item => item.id);

test('retest sources open from their own run and retain their original seconds', () => {
  const { v, moments } = inspect(raw());
  const run = moments.find(m => m.target.id === pass);
  assert.equal(v.time(run.at), '2026-12-16 17:12:00');
  for (const id of ['DOC-104-RETEST', 'EVD-104-RETEST']) {
    const leaf = run.sources.find(l => l.id === id);
    assert.ok(leaf, id);
    assert.equal(v.time(observedAt(v, leaf)), '2026-12-16 17:12:05');
    assert.ok(!moments.some(m => m.target.id === id), 'do not duplicate the same source as a new occurrence');
  }
  assert.ok(moments.some(m => m.target.id === 'DOC-104-REPAIR'), 'the earlier repair input keeps its own time');
});

test('matching times cannot establish ownership, and a close timestamp across a minute is distinct', () => {
  const data = raw();
  const evidence = data.evidence.find(e => e.id === 'EVD-104-RETEST');
  const doc = data.documents.find(d => d.id === 'DOC-104-RETEST');
  doc.updatedAt = '2026-12-16T17:11:59+08:00';
  for (const patch of [{ taskId: mapping }, { requirementId: 'R-101' }]) {
    const copy = structuredClone(data);
    Object.assign(copy.evidence.find(e => e.id === evidence.id), patch);
    const { moments } = inspect(copy);
    const run = moments.find(m => m.target.id === pass);
    assert.ok(!ids(run.sources).includes(evidence.id));
    assert.ok(moments.some(m => m.target.id === doc.id));
  }
  data.edges = data.edges.filter(e => !(e.from === evidence.id && e.to === pass));
  assert.ok(inspect(data).moments.some(m => m.target.id === evidence.id), 'no event link despite the same minute');
});

test('a crowded midnight handoff keeps the selected event, business dates and true temporal order on a phone', () => {
  const data = raw();
  const sample = data.events.find(e => e.id === pass);
  const stamps = ['2026-12-15T15:59:59Z', '2026-12-16T00:00:01+08:00'];
  data.events.unshift(...stamps.map((at, i) => ({ ...sample, at, id: 'handoff-' + i, type: 'checkpoint' })).reverse());
  const { moments } = inspect(data);
  const pair = moments.filter(m => m.target.id.startsWith('handoff-'));
  assert.deepEqual(pair.map(m => m.date), ['2026-12-15', '2026-12-16']);
  assert.equal(Math.round((pair[1].n - pair[0].n) * 86400), 2);
  const x = n => 150 + (n - pair[0].n) * 48;
  const groups = strands(moments, 310, x, pair[1].target.id);
  assert.deepEqual(groups.flatMap(g => g.items.map(m => m.target.id)), moments.map(m => m.target.id));
  const selected = groups.find(g => g.pin.target.id === pair[1].target.id);
  assert.equal(selected?.x, x(pair[1].n));
});

test('short tasks keep the source start separate from both date controls and subsequent events', () => {
  for (const delta of [0, 0.5, 6, 23.99, 24, 48]) {
    const start = 144, end = start + delta, plan = end + delta;
    const pins = placePins(start, end, plan);
    assert.equal(pins.rows[0][0], start);
    assert.equal(pins.endRow, delta < markerSize ? 1 : 0);
    assert.equal(pins.planRow, 2 * delta < markerSize ? undefined : 0);
    const marks = packMarkers([{ x: end, priority: 10 }], pins.rows);
    assert.ok(marks[0].row === 2 || pins.rows[marks[0].row].every(x => Math.abs(x - end) >= markerSize));
    assert.equal(marks[0].x, end);
  }
  assert.equal(placePins(10, 122, 121).planRow, 1);
  assert.equal(placePins(undefined, 122).endRow, 0);
});

test('nearby events keep their times and independent hit areas, with an explicit group only on overflow', () => {
  const items = [12, 12, 13, 15, 36, 37, 69, 70, 71, 72, 74, 95].map((x, id) =>
    ({ id, x, priority: id === 3 || id === 10 ? 10 : 1 }));
  const original = structuredClone(items);
  const pins = [12, 36];
  const slots = packMarkers(items, [pins, []]);
  assert.deepEqual(items, original);
  assert.deepEqual(slots.flatMap(s => s.items.map(item => item.id)).sort((a, b) => a - b), items.map(item => item.id));
  for (const slot of slots) {
    assert.equal(slot.x, slot.items[0].x);
    assert.ok(slot.items.every(item => item.x - slot.x >= 0 && item.x - slot.x < markerSize));
    if (slot.row === 0) assert.ok(pins.every(x => Math.abs(x - slot.x) >= markerSize));
    for (const other of slots) {
      if (other !== slot && other.row === slot.row) assert.ok(Math.abs(other.x - slot.x) >= markerSize);
    }
    if (slot.items.length > 1) assert.equal(slot.row, 2);
  }
  assert.deepEqual(slots.find(s => s.x === 15).items, [items[3]]);
  assert.deepEqual(slots.find(s => s.x === 74).items, [items[10]]);
  assert.deepEqual(slots.find(s => s.x === 12).items.map(i => i.id), [0,1,2]);
  const marks = [235, 297];
  const date = freeLabel(299, 390, 35, marks);
  assert.ok(date <= 355 && marks.every(x => Math.abs(date - x) >= 35 + markerSize / 2));
  assert.equal(freeLabel(90, 180, 39, [30, 90, 150]), undefined);
});

test('dense captions stay on the ruler in order, reserving room for the selected run', () => {
  const marks = [0, 2, 147, 148, 149, 308, 310].map((x, i) =>
    ({ id: 'run-' + i, x, width: 72 + i, priority: i === 3 ? 10 : 1 }));
  const before = structuredClone(marks);
  for (const width of [310, 850]) {
    const placed = packCaptions(marks, width);
    assert.ok(placed.has('run-3'));
    let right = 0;
    for (const item of marks.filter(m => placed.has(m.id))) {
      const center = placed.get(item.id);
      assert.ok(center - item.width / 2 >= right, item.id + ' overlaps or crosses the left edge');
      right = center + item.width / 2;
      assert.ok(right <= width);
    }
    if (width === 850) assert.equal(placed.size, marks.length, 'when all fit, keep every caption readable');
  }
  assert.deepEqual(marks, before, 'label placement must not move the actual timestamps');
});

test('equal fractional columns fit exactly, without dropping a caption or weakening priorities', () => {
  const pad = 16, gap = 10;
  for (const width of [892, 893, 894, 922.5, 952, 1074]) {
    const pitch = (width - 2 * pad + gap) / 3;
    const columns = [width * .7, width * .8, width * .9].map((x, i) =>
      ({ id: String(i), x, width: pitch - gap, priority: i }));
    const centers = packCaptions(columns, width, gap, pad);
    assert.equal(centers.size, 3);
    for (const [index, c] of columns.entries()) {
      assert.ok(Math.abs(centers.get(c.id) - (pad + index * pitch + c.width / 2)) < 1e-8);
    }
    const missing = packCaptions(columns, width - .01, gap, pad);
    assert.deepEqual([...missing.keys()], ['1', '2']);
  }
});

test('one deadline is not a duration, and a missing date does not borrow a reference or future timestamp', () => {
  const data = raw();
  const task = data.requirements.flatMap(r => r.phases.flatMap(p => p.tasks)).find(t => t.id === mapping);
  data.events = data.events.filter(e => e.objectId !== mapping);
  delete task.actualDate;
  const onlyDue = inspect(data, mapping);
  assert.deepEqual(schedule(onlyDue.v, task).points, [day(task.plannedDate)]);
  delete task.plannedDate;
  delete data.documents.find(d => d.id === 'DOC-104-DESIGN').updatedAt;
  data.documents.find(d => d.id === 'DOC-104-REPAIR').updatedAt = '2027-01-01T00:00:00Z';
  const { v, moments, references } = inspect(data, mapping);
  assert.deepEqual(schedule(v, task).points, []);
  assert.ok(ids(references).includes('DOC-104-DESIGN'));
  assert.ok(!moments.some(m => m.target.id === 'DOC-104-REPAIR'));
  assert.ok(moments.some(m => m.target.id === 'DOC-104-MAPPING-CHANGE'), 'observed materials keep their own dates');
});

test('archived design remains reachable without compressing the current repair work', () => {
  const data = raw();
  const doc = data.documents.find(d => d.id === 'DOC-104-DESIGN');
  doc.updatedAt = '2001-01-01T09:00:00Z';
  const { v, focus, moments, references } = inspect(data, mapping);
  assert.ok(moments.some(m => m.target.id === doc.id) || ids(references).includes(doc.id));
  const withoutArchive = structuredClone(data);
  withoutArchive.documents = withoutArchive.documents.filter(d => d.id !== doc.id);
  const recent = inspect(withoutArchive, mapping);
  for (const width of [390, 1260]) {
    const size = { width, height: 700 };
    const { x, px } = projection(phaseWindow(v, size, focus, 1), size);
    const points = schedule(v, focus.branch.source).points.map(n => x(n * unit));
    assert.ok(Math.min(...points) >= 0 && Math.max(...points) <= width);
    const baseline = projection(phaseWindow(recent.v, size, recent.focus, 1), size);
    assert.ok(px >= baseline.px - 1e-6, 'the archive alone must not shrink the recent work');
  }
});

test('a report and its proof link to exactly the fourth run, preserving their own versions, times and outcomes', () => {
  const { v } = inspect(raw());
  const expected = v.events.get(pass);
  for (const [kind, id] of [['document', 'DOC-104-RETEST'], ['evidence', 'EVD-104-RETEST']]) {
    const linked = sourceEvents(v, { kind, id, req: 'R-104' });
    assert.equal(linked.length, 1);
    const [{ event, source, task, at }] = linked;
    assert.equal(event, expected);
    assert.equal(task.id, check);
    assert.equal(source.req, 'R-104');
    assert.ok(eventLinks(v, pass).some(item => item.target.id === id && item.at === at));
    assert.equal(Date.parse(at) - Date.parse(event.at), 5000);
    assert.equal(eventText(v, task, event).tag, '第 4 轮');
    assert.deepEqual(runContext(v, task, event), {
      scopeLabel: 'staging · migration-2026.12.16', note: '测试项结果不一致 · 另有 2 个版本未通过'
    });
  }
  const failed = v.events.get('CHECK-T-104-4-4-failed');
  assert.match(runContext(v, v.tasks.get(check), failed).note, /该构建后续运行通过/);
  assert.equal(v.result(v.tasks.get(check)), '结果不一致');
});

test('only directed, authorized source edges qualify in either direction, including a task-node proof', () => {
  const id = 'EVD-104-RETEST', target = { kind: 'evidence', id, req: 'R-104' };
  const attempt = (change, qualifies = false) => {
    const data = raw(), proof = data.evidence.find(e => e.id === id);
    const edge = data.edges.find(e => e.from === id && e.to === pass);
    change(data, proof, edge, data.events.find(e => e.id === pass));
    const { v } = inspect(data);
    assert.equal(sourceEvents(v, target).length, Number(qualifies));
    assert.equal(eventLinks(v, pass).some(e => e.target.id === id), qualifies);
    assert.equal(sourceEvents(v, { ...target, req: 'R-101' }).length, 0);
  };
  attempt((data, proof, edge) => { delete proof.taskId; proof.nodeId = check; data.edges.push({ ...edge, id: 'also' }); }, true);
  attempt((_, proof) => { proof.nodeId = mapping; });
  attempt((_, proof) => { proof.requirementId = 'R-101'; });
  attempt((_, proof) => { proof.observedAt = '2099-12-16T09:12:00Z'; });
  attempt((_, proof, edge) => { edge.kind = 'relatedTo'; });
  attempt((_, proof, edge) => { [edge.to, edge.from] = [edge.from, edge.to]; });
  attempt((_, proof, edge, run) => { delete run.at; });
  attempt((_, proof, edge, run) => { run.at = '2099-12-16T09:12:00Z'; });
  attempt((_, proof, edge, run) => { delete run.source; });
  attempt((data, proof, edge, run) => { proof.observedAt = run.at; data.edges.splice(data.edges.indexOf(edge), 1); });
});

test('a shared edition preserves all explicit records for the chosen origin and never guesses between requirements', () => {
  const data = raw(), target = { kind: 'document', id: 'DOC-104-MAPPING-CHANGE' };
  data.documents.find(d => d.id === target.id).links.push('T-101-2-1');
  const { v } = inspect(data);
  assert.deepEqual(sourceEvents(v, target), []);
  assert.deepEqual(sourceEvents(v, { ...target, req: 'R-101' }), []);
  const links = sourceEvents(v, { ...target, req: 'R-104' });
  assert.deepEqual(links.map(l => l.event.id), [
    'DELIVERY-T-104-3-3-2026-12-16', 'REVIEW-T-104-3-3-2026-12-16', 'SELF-CHECK-T-104-3-3-2026-12-16'
  ]);
  assert.ok(links.every(l => l.task.id === mapping));
});
