import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildBuiltinNextGenRevision, createNextGenWorkspaceRuntime } from '@worknerve/dsh-plugin/backend';
import { project } from '../../packages/dsh-plugin/src/client/workspace/domain/data.ts';
import { bindReading, sanitizeScene } from '../../packages/dsh-plugin/src/client/workspace/session/scene.ts';
import { changeCount, describeChange, finishLabel, calendarScope, changesSince, collectReadings } from '../../packages/dsh-plugin/src/client/workspace/domain/signals.ts';
import { nextGenOutlook } from '../../packages/worknerve/src/domains/perception/nextgen.ts';

// This suite also verifies compatibility with older inline providers.
const raw = (n = 1) => ({ ...structuredClone(buildBuiltinNextGenRevision(n)), calendar: [
  { date: '2026-12-19', kind: 'workday', label: '项目调休补班' },
  { date: '2026-12-25', kind: 'holiday', label: '年末假期' },
  { date: '2027-01-01', kind: 'holiday', label: '新年假期' }
] });
function exercise(t) {
  const dir = mkdtempSync(join(tmpdir(), 'wn-calendar-'));
  const databasePath = join(dir, 'workspace.sqlite');
  let runtime = createNextGenWorkspaceRuntime({ databasePath });
  t.after(() => { runtime.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); });
  return {
    ingest: source => runtime.ingest(source, { expectedEpoch: runtime.meta().epoch }),
    snap: version => runtime.query('A', { kind: 'workspace', version }).snapshot,
    current: () => runtime,
    restart: () => { runtime.close(); runtime = createNextGenWorkspaceRuntime({ databasePath }); }
  };
}

test('business time and calendar exceptions never change a deadline, invent a change, or count closed work', async t => {
  const { ingest, snap, restart } = exercise(t);
  assert.equal((await ingest(raw())).status, 'ok');
  restart();
  const s = snap(), v = project(s), readings = collectReadings(v);
  const scope = calendarScope(v.filtered('active'), readings);
  assert.equal(v.calendar.get('2026-12-19').kind, 'workday');
  assert.equal(v.calendar.get('2026-12-25').kind, 'holiday');
  assert.equal(v.calendar.get('2026-12-20'), undefined);
  assert.deepEqual(s.unread, []);
  assert.equal(scope.overdue.length, 3);
  const week = scope.week.get('2026-12-14');
  assert.deepEqual([week.end, week.plans, week.nodes, week.events], ['2026-12-20', 5, 4, 50]);
  assert.ok(week.dates.includes('2026-12-19'), 'explicit working Saturday has no source event');
  assert.equal(scope.week.get('2026-12-28').end, '2027-01-03');
  assert.deepEqual([...scope.month.values()].map(m => [m.end, m.plans]),
    [['2026-11-30', 0], ['2026-12-31', 10], ['2027-01-31', 5]]);
  const selected = calendarScope([v.byId.get('R-104')], readings);
  assert.equal(selected.week.get('2026-12-14').plans, 1);
  assert.ok(selected.week.get('2026-12-14').events < week.events);
  assert.equal(selected.month.get('2027-01-01').plans, 0);
  assert.deepEqual(scope.deliveries.get('2026-12-17').map(r => r.r.id), ['R-104','R-114']);
  assert.equal(v.byId.get('R-114').nodes[0].days, -3);
  assert.equal(v.byId.get('R-114').delivery.days, 1);
  assert.ok(!s.outlook.deadlines.some(d => d.requirementId === 'R-116' || v.req.get(d.requirementId).lifecycle !== 'active'));
  const due = (id, at) => nextGenOutlook(s, at).deadlines.find(d => d.targetId === id);
  assert.equal(due('PH-107-3','2026-12-16T09:00:00Z').days, 2);
  assert.equal(due('R-104', '2026-12-14T15:59:59Z').state, 'later');
  assert.equal(due('R-104', '2026-12-14T16:00:00Z').state, 'soon');
  assert.equal(due('R-104', '2026-12-16T16:00:00Z').state, 'today');
  assert.equal(due('R-104', '2026-12-17T16:00:00Z').days, -1);
  assert.equal(due('R-101', '2026-12-24T03:00:00Z').days, 2, 'holiday is not a plan extension');
  assert.deepEqual(snap(), s);
  assert.equal(scope.assets.length, new Set(scope.assets.map(d => d.target.id)).size);
  assert.equal(scope.assets.find(d => d.target.id === 'DOC-116-1').when, undefined);
  assert.equal(scope.assets.find(d => d.target.id === 'DOC-104-DESIGN').day, '2026-12-10');
  assert.equal(readings.byReq.get('R-101').filter(e => e.target.kind === 'change').length, 4);
  assert.deepEqual(calendarScope([v.byId.get('R-104')], readings).near.map(r => r.r.id), ['R-104']);
});

test('invalid or double-booked calendar entries fail before commit, older providers still work', async t => {
  const { ingest, snap } = exercise(t);
  for (const calendar of [null, {}, [false], [{ date: '2026-02-29', label: 'X', kind: 'holiday' }],
    [{ date: '2026-12-21', label: '', kind: 'holiday' }], [{ date: '2026-12-21', kind: 'sick', label: 'X' }],
    [raw().calendar[0], { ...raw().calendar[0], kind: 'holiday' }]]) {
    const result = await ingest({ ...raw(), calendar });
    assert.equal(result.status, 'invalid');
    assert.match(result.errors.join(' '), /calendar/);
    assert.equal(snap(), undefined);
  }
  const older = raw(); delete older.calendar;
  assert.equal((await ingest(older)).status, 'ok');
  assert.equal(project(snap()).calendar.size, 0);
  assert.equal((await ingest({ ...older, calendar: [] })).replayed, true);
  assert.equal((await ingest(raw())).status, 'conflict');
});

test('calendar readings are per live grant, version-bound, atomic, and independent of business state', async t => {
  const { ingest, snap, current, restart } = exercise(t);
  await ingest(raw());
  const owner = current().openView('A');
  const other = current().openView('B');
  assert.equal(other, undefined);
  const stream = [];
  const handle = owner.observe({ kind: 'workspace' }, { onEvent: e => stream.push(e) });
  assert.equal((await ingest(raw(2))).status, 'ok');
  const original = snap();
  assert.equal(original.unread.length, 5);
  assert.deepEqual(original.unread, stream.at(-1).snapshot.unread);
  assert.equal(snap(1).unread, undefined);
  assert.equal(snap(2).unread, undefined);
  const update = original.unread.find(r => r.kind === 'change');
  assert.equal(update.id, 'R-103/change/0');
  const v = project(original);
  assert.equal(v.byId.get('R-103').late, false);
  assert.equal(v.byId.get('R-103').nodes[0].state, 'overdue');
  assert.equal(v.documents.get('DOC-101-DESIGN').version, 'v1.2');
  assert.equal(v.documents.get('DOC-101-DESIGN-R3').version, 'v1.3');
  assert.ok(v.edges('DOC-101-DESIGN').some(e => e.from === 'DOC-101-DESIGN-R3' && e.kind === 'supersedes'));
  assert.equal(owner.markSeen('R-103/change/0'), false);
  assert.equal(owner.markSeen(update.receipt), true);
  assert.equal(owner.markSeen(update.receipt), true);
  assert.deepEqual(stream.map(e => e.type), ['snapshot','invalidate','snapshot','seen']);
  assert.equal(snap().unread.length, 4);
  assert.deepEqual(snap().outlook, original.outlook);
  assert.equal(snap().digest, original.digest);
  assert.equal((await ingest(raw(2))).replayed, true);
  assert.equal(snap().unread.length, 4);
  handle.cancel(); restart();
  assert.equal(snap().unread.length, 4);
  await ingest(raw(3)); await ingest(raw(4));
  const all = snap(), read = collectReadings(project(all));
  assert.ok(all.unread.every(n => read.byTarget.has(n.kind + '/' + n.id)));
  assert.ok(all.unread.some(n => n.id === 'DOC-104-RETEST'));
  assert.ok(!all.unread.some(n => n.id === update.id));
  const stale = current().openView('A');
  assert.equal(current().revoke('A').status, 'ok');
  assert.equal(stale.markSeen(all.unread[0].receipt), false);
  assert.equal(snap(), undefined);
  assert.equal(current().grant('A').status, 'ok');
  assert.equal(stale.markSeen(all.unread[0].receipt), false);
  assert.deepEqual(snap().unread, []);
});

test('a standalone document revision arrives, backfill and clock changes do not create notifications', async t => {
  const { ingest, snap } = exercise(t);
  const a = raw(); await ingest(a);
  const copy = structuredClone(a);
  const doc = copy.documents.find(d => d.id === 'DOC-104-DESIGN');
  Object.assign(doc, { updatedAt: '2026-12-16T07:30:00Z', version: 'v1.4', text: '本次修订仅更改设计稿。' });
  Object.assign(copy, { sourceRevision: 2, observedAt: '2026-12-16T08:00:00Z' });
  assert.equal((await ingest(copy)).status, 'ok');
  const latest = snap();
  assert.deepEqual(latest.unread.map(n => n.id), ['DOC-104-DESIGN']);
  assert.equal(project(snap(1)).documents.get(doc.id).version, 'v1.3');
  assert.equal(project(latest).documents.get(doc.id).version, 'v1.4');
  const target = { kind: 'document', id: doc.id, req: 'R-104' };
  const open = bindReading(project(snap(1)), target);
  assert.equal(bindReading(project(latest), open).revision, 'changed');
  assert.notEqual(bindReading(project(latest), target).revision, 'changed');
  assert.ok(!JSON.stringify(open).includes('v1.'), 'no source version text in the reading token');
  const b = structuredClone(copy);
  b.observedAt = '2026-12-17T16:30:00Z';
  b.sourceRevision = 3;
  b.documents.find(d => d.id === 'DOC-101-1').updatedAt = '2026-12-10T06:00:00Z';
  assert.equal((await ingest(b)).status, 'ok');
  assert.deepEqual(snap().unread, latest.unread);
  assert.equal(project(snap()).byId.get('R-104').delivery.state, 'overdue');
  const corrected = structuredClone(b);
  corrected.sourceRevision = 4;
  const withdrawn = corrected.documents.find(d => d.id === doc.id);
  delete withdrawn.updatedAt;
  delete withdrawn.text;
  await ingest(corrected);
  assert.deepEqual(snap().unread, []);
});

test('reading a change follows its source identity across index changes, never another date at that index', async t => {
  const { ingest, snap } = exercise(t);
  await ingest(raw());
  const original = snap();
  const target = { kind: 'change', id: 'R-101/change/1', req: 'R-101' };
  const reading = bindReading(project(original), target);
  const last = bindReading(project(original), { ...target, id: 'R-101/change/3' });
  const reordered = structuredClone(original);
  reordered.requirements.find(r => r.id === 'R-101').changes.shift();
  assert.equal(bindReading(project(reordered), reading).id, 'R-101/change/0');
  const restored = sanitizeScene(project(reordered), { version: 1, details: [last],
    camera: { x: 1, y: 2, z: 1, time: 1, located: last } });
  assert.equal(restored.details[0].id, 'R-101/change/2');
  assert.equal(restored.camera.located.revision, last.revision);
  assert.equal(restored.camera.located.id, 'R-101/change/2');
  reordered.requirements.find(r => r.id === 'R-101').changes.shift();
  assert.equal(bindReading(project(reordered), reading), undefined);
});

test('the baseline cannot lose a concurrent read or withdrawal, or be requested as a historical feed', async t => {
  const { ingest, current, snap } = exercise(t);
  await ingest(raw()); await ingest(raw(2));
  const owner = current().openView('A');
  for (const query of [{ kind: 'workspace', version: 1 }, { kind: 'requirement', requirementId: 'R-101' }]) {
    const types = [];
    owner.observe(query, { onEvent: event => types.push(event.type) });
    assert.deepEqual(types, ['closed']);
  }
  const log = [];
  owner.observe({ kind: 'workspace' }, { onEvent: event => {
    log.push(event.type);
    if (event.type === 'snapshot') owner.markSeen(event.snapshot.unread[0].receipt);
  } });
  assert.deepEqual(log, ['snapshot', 'seen']);
  assert.equal(snap().unread.length, 4);
  const concurrent = [];
  owner.observe({ kind: 'workspace' }, { onEvent: event => {
    concurrent.push(event.type);
    if (event.type === 'snapshot') current().revoke('A');
  } });
  assert.deepEqual(concurrent, ['snapshot', 'closed']);
  assert.deepEqual(log, ['snapshot', 'seen', 'closed']);
});
test('a late restore in another tab preserves the current grant, observer and unread receipts', async t => {
  const { current, ingest, snap } = exercise(t);
  await ingest(raw()); await ingest(raw(2));
  assert.equal(current().revoke('A').status, 'ok');
  const grant = current().grant('A');
  assert.equal(grant.authGeneration, 3);
  const viewer = current().openView('A');
  const log = [];
  viewer.observe({ kind: 'workspace' }, { onEvent: e => log.push(e.type) });
  await ingest(raw(3));
  const before = snap().unread;
  assert.equal(before.length, 8);
  assert.deepEqual(current().grant('A'), grant);
  assert.deepEqual(snap().unread, before);
  assert.equal(viewer.markSeen(before[0].receipt), true);
  assert.deepEqual(log, ['snapshot', 'invalidate', 'snapshot', 'seen']);
});

test('an observed interval cannot become new again across restart, clock rollback or withdrawal', async t => {
  const { current, ingest, snap, restart } = exercise(t);
  await ingest(raw());
  const duplicate = raw(2);
  const changes = duplicate.requirements.find(r => r.id === 'R-103').changes;
  changes.push({ ...changes[0] });
  const before = snap();
  const rejected = await ingest(duplicate);
  assert.equal(rejected.status, 'invalid');
  assert.match(rejected.errors.join(' '), /duplicate change occurrence/);
  assert.deepEqual(snap(), before);
  assert.equal((await ingest(raw(2))).status, 'ok');
  const viewer = current().openView('A');
  for (const entry of snap().unread) assert.equal(viewer.markSeen(entry.receipt), true);
  assert.deepEqual(snap().unread, []);
  for (const [version, source] of [[3, raw(2)], [5, raw(1)]]) {
    assert.equal((await ingest({ ...source, sourceRevision: version, observedAt: '2026-12-16T07:00:00Z' })).status, 'ok');
    const earlier = collectReadings(project(snap()));
    restart();
    assert.equal((await ingest({ ...raw(2), sourceRevision: version + 1 })).status, 'ok');
    assert.deepEqual(snap().unread, []);
    const restored = collectReadings(project(snap()));
    assert.deepEqual(changesSince(earlier, restored, new Set()).fresh, []);
  }
  assert.equal((await ingest({ ...raw(3), sourceRevision: 7 })).status, 'ok');
  assert.equal(snap().unread.length, 8);
});

test('a later task completion cannot turn historical progress into completion', async t => {
  const { current, ingest, snap, restart } = exercise(t);
  await ingest(raw());
  const source = raw(2);
  const done = source.events.find(event => event.id === 'EVT-REV2-R101-1');
  const progress = { ...done, id: 'halfway', label: '进度 50%', at: '2026-12-16T07:20:00Z' };
  delete progress.taskStateAtEvent;
  for (const fields of [{ requirementId: 'R-103' }, { type: 'blocked' }, { taskStateAtEvent: 'unknown-value' }, { at: undefined }]) {
    const invalid = { ...source, events: [...source.events, { ...progress, taskStateAtEvent: 'done', ...fields }] };
    assert.equal((await ingest(invalid)).status, 'invalid');
  }
  source.events.push(progress);
  assert.equal((await ingest(source)).status, 'ok');
  restart();
  const events = current().query('A', { kind: 'requirement', requirementId: 'R-101' }).related.events;
  assert.equal(events.find(e => e.id === done.id).taskStateAtEvent, 'done');
  const around = current().query('A', { kind: 'neighborhood', objectId: done.id });
  assert.equal(around.objects.find(e => e.id === done.id).taskStateAtEvent, 'done');
  assert.equal(events.find(e => e.id === progress.id).taskStateAtEvent, undefined);
  const list = collectReadings(project(snap())).byReq.get('R-101');
  assert.equal(list.find(e => e.target.id === done.id).complete, true);
  assert.equal(list.find(e => e.target.id === progress.id).complete, false);
  assert.equal(list.find(e => e.target.id === progress.id).detail, '进度 50%');
});
test('a partial clock rollback suspends unread records without consuming or replaying them', async t => {
  const { current, ingest, snap, restart } = exercise(t);
  await ingest(raw()); await ingest(raw(2));
  const owner = current().openView('A');
  const read = snap().unread.find(n => n.kind === 'change');
  assert.equal(owner.markSeen(read.receipt), true);
  const before = snap().unread;
  assert.equal(before.length, 4);
  const revision = async (sourceRevision, time) => {
    const observedAt = '2026-12-16T' + time + ':00Z';
    assert.equal((await ingest({ ...raw(2), sourceRevision, observedAt })).status, 'ok');
    return collectReadings(project(snap()));
  };
  const partial = await revision(3, '08:19');
  assert.equal(snap().unread.length, 1);
  const hidden = before.find(n => n.id === 'EVT-REV2-R101-1');
  owner.markSeen(hidden.receipt); // Stale client, no longer visible.
  const visible = await revision(4, '08:25');
  assert.deepEqual(snap().unread, before);
  assert.deepEqual(changesSince(partial, visible, new Set()).fresh, []);
  const earlier = await revision(5, '07:00');
  assert.deepEqual(snap().unread, []);
  restart();
  const restored = await revision(6, '08:25');
  assert.deepEqual(snap().unread, before);
  assert.deepEqual(changesSince(earlier, restored, new Set()).fresh, []);
  assert.equal((await ingest({ ...raw(3), sourceRevision: 7 })).status, 'ok');
  assert.equal(snap().unread.length, 12);
  const delta = changesSince(restored, collectReadings(project(snap())), new Set());
  assert.equal(delta.fresh.length, 8);
  assert.ok(!snap().unread.some(n => n.receipt === read.receipt));
});

test('suspended receipts are still removed by withdrawal or revocation', async t => {
  const { current, ingest, snap } = exercise(t);
  await ingest(raw()); await ingest(raw(2));
  const rewind = { ...raw(2), sourceRevision: 3, observedAt: '2026-12-16T07:00:00Z' };
  await ingest(rewind);
  await ingest({ ...raw(), sourceRevision: 4 });
  await ingest({ ...raw(2), sourceRevision: 5 });
  assert.deepEqual(snap().unread, []);
  await ingest({ ...raw(3), sourceRevision: 6 });
  assert.equal(snap().unread.length, 8);
  await ingest({ ...raw(3), sourceRevision: 7, observedAt: rewind.observedAt });
  assert.deepEqual(snap().unread, []);
  current().revoke('A');
  current().grant('A');
  await ingest({ ...raw(3), sourceRevision: 8 });
  assert.deepEqual(snap().unread, []);
});

test('late evidence completes the same reschedule without consuming, duplicating or replaying its receipt', async t => {
  const { current, ingest, snap, restart } = exercise(t);
  const change = source => source.requirements.find(r => r.id === 'R-103').changes[0];
  await ingest(raw());
  const pending = raw(2);
  delete change(pending).basis;
  assert.equal((await ingest(pending)).status, 'ok');
  const initial = snap(), notice = initial.unread.find(n => n.kind === 'change');
  assert.equal(notice.arrivedIn, 2);
  const target = bindReading(project(initial), { kind: 'change', id: notice.id, req: 'R-103' });
  restart();
  const supported = raw(3);
  change(supported).occurredAt = '2026-12-16T16:15:00+08:00';
  assert.equal((await ingest(supported)).status, 'ok');
  restart();
  const latest = snap();
  assert.deepEqual(latest.unread.filter(n => n.kind === 'change'), [notice]);
  assert.equal(change(snap(2)).basis, undefined, 'no retroactive edit');
  assert.equal(change(latest).basis.id, 'SYN-NEXT-103-02');
  const old = collectReadings(project(initial)), next = collectReadings(project(latest));
  assert.ok(!changesSince(old, next, new Set()).fresh.some(e => e.target.kind === 'change'));
  const confirmed = bindReading(project(latest), target);
  assert.equal(confirmed.id, notice.id);
  assert.equal(confirmed.revision, bindReading(project(latest), { kind: 'change', id: notice.id }).revision);
  assert.ok(current().openView('A').markSeen(notice.receipt));
  await ingest(raw(4));
  assert.ok(!snap().unread.some(n => n.kind === 'change'));
  assert.equal(current().query('B', { kind: 'workspace' }).status, 'unavailable');
});

test('reading or revoking before enrichment never creates another personal arrival', async t => {
  const { current, ingest, snap, restart } = exercise(t);
  await ingest(raw());
  const pending = raw(2);
  delete pending.requirements.find(r => r.id === 'R-103').changes[0].basis;
  await ingest(pending);
  const notice = snap().unread.find(n => n.kind === 'change');
  current().openView('A').markSeen(notice.receipt);
  await ingest(raw(3));
  assert.ok(!snap().unread.some(n => n.kind === 'change'));
  current().revoke('A');
  restart();
  current().grant('A');
  await ingest(raw(4));
  assert.ok(!snap().unread.some(n => n.kind === 'change'));
});

test('a supplied source identity cannot be silently exchanged, and ambiguous backfill never picks a winner', async t => {
  const { ingest, snap } = exercise(t);
  await ingest(raw());
  await ingest(raw(2));
  const previous = project(snap());
  const open = bindReading(previous, { kind: 'change', id: 'R-103/change/0' });
  const replaced = raw(3);
  replaced.requirements.find(r => r.id === 'R-103').changes[0].basis.id = 'replacement';
  await ingest(replaced);
  assert.equal(bindReading(project(snap()), open), undefined);
  assert.ok(!snap().unread.some(n => n.kind === 'change'));
  const missing = structuredClone(snap());
  const events = missing.requirements.find(r => r.id === 'R-103').changes;
  delete events[0].basis;
  const provisional = bindReading(project(missing), { kind: 'change', id: 'R-103/change/0' });
  events[0].basis = { id: 'x', label: 'first' };
  events.push({ ...events[0], basis: { id: 'y', label: 'second' } });
  assert.equal(bindReading(project(missing), provisional), undefined);
  delete events[0].basis;
  const ambiguous = bindReading(project(missing), { kind: 'change', id: 'R-103/change/0' });
  events.shift();
  assert.equal(bindReading(project(missing), ambiguous), undefined, 'the remaining sourced record was already present');
});

test('a complete schedule must connect original, each change and current delivery without guessing missing history', async t => {
  const { current, ingest, snap } = exercise(t);
  await ingest(raw());
  const start = snap(), stream = [];
  current().openView('A').observe({ kind: 'workspace' }, { onEvent: e => stream.push(e.type) });
  for (const mutate of [
    r => r.currentPlan = '2026-12-17',
    r => r.originalPlan = '2026-12-01',
    r => r.changes[1].prior = '2026-12-05',
    r => r.changes = []
  ]) {
    const data = raw(2);
    mutate(data.requirements.find(r => r.id === 'R-101'));
    const result = await ingest(data);
    assert.equal(result.status, 'invalid');
    assert.match(result.errors.join(' '), /complete schedule/);
    assert.deepEqual(snap(), start);
  }
  assert.deepEqual(stream, ['snapshot']);
  const incomplete = raw(2);
  const row = incomplete.requirements.find(r => r.id === 'R-103');
  row.scheduleCoverage = 'partial';
  row.currentPlan = '2026-12-17';
  assert.equal((await ingest(incomplete)).status, 'ok');
  assert.equal(snap().requirements.find(r => r.id === row.id).scheduleCoverage, 'partial');
});

test('a complete chronology compares known instants across gaps and offsets without sorting the source', async t => {
  const { current, ingest, snap } = exercise(t);
  await ingest(raw());
  const baseline = snap(), events = [];
  current().openView('A').observe({ kind: 'workspace' }, { onEvent: e => events.push(e.type) });
  const source = raw(2), row = source.requirements.find(r => r.id === 'R-101');
  const first = row.changes[0], last = row.changes.at(-1);
  [first.occurredAt, last.occurredAt] = [last.occurredAt, first.occurredAt];
  [first.basis.observedAt, last.basis.observedAt] = [last.basis.observedAt, first.basis.observedAt];
  const invalid = await ingest(source);
  assert.equal(invalid.status, 'invalid');
  assert.match(invalid.errors.join(' '), /occurredAt.*out of order/);
  delete row.changes[1].occurredAt;
  delete row.changes[2].occurredAt;
  assert.equal((await ingest(source)).status, 'invalid', 'an absent intermediate time must not hide inversion');
  assert.deepEqual(snap(), baseline);
  assert.deepEqual(events, ['snapshot']);
  first.occurredAt = '2026-12-15T10:30:00+08:00';
  assert.equal((await ingest(source)).status, 'ok', 'equal normalized instants do not contradict source order');
  const kept = snap().requirements.find(r => r.id === row.id).changes;
  assert.deepEqual(kept.map(c => c.prior), row.changes.map(c => c.prior));
  assert.equal(kept[1].occurredAt, undefined);
});

test('a previously persisted contradiction stays inspectable without a false latest change or deadline', async t => {
  const { ingest, snap } = exercise(t);
  await ingest(raw());
  const old = structuredClone(snap());
  const req = old.requirements.find(r => r.id === 'R-101');
  req.changes[0].occurredAt = '2026-12-16T06:50:00Z';
  const before = structuredClone(req.changes);
  const updated = nextGenOutlook(old);
  assert.ok(!updated.deadlines.some(d => d.requirementId === req.id && d.kind === 'delivery'));
  assert.deepEqual(updated.deadlines.filter(d => d.kind === 'node'), old.outlook.deadlines.filter(d => d.kind === 'node'));
  const row = project(old).byId.get(req.id);
  assert.equal(row.delivery, undefined);
  assert.equal(row.scheduleConflict, true);
  assert.equal(changeCount(row), '已知改期 4 条');
  assert.match(finishLabel(row), /待核/);
  assert.equal(describeChange(row, 3).context, '排期记录有冲突');
  assert.equal(describeChange(row, 3).current, false);
  assert.deepEqual(req.changes, before);
});
