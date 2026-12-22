import { beforePhaseWindows, dropPhaseWindows } from './fixtures/legacy-phase-windows.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { buildBuiltinNextGenRevision, createNextGenWorkspaceRuntime } from '@worknerve/dsh-plugin/backend';

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), 'worknerve-nextgen-workspace-'));
  t.after(() => { try { rmSync(dir, { recursive: true, force: true, maxRetries: 4 }); } catch { /* windows release */ } });
  return join(dir, 'nextgen.sqlite');
}
function clone(value) { return JSON.parse(JSON.stringify(value)); }
const unavailableReason = (result, reason) => assert.deepEqual(result, { status: 'unavailable', reason });

test('NextGen synthetic portfolio: strict adapter → normalized SQLite → authorized full/scoped/neighborhood/version queries → observe/revoke/grant', async t => {
  const path = scratch(t);
  let runtime = createNextGenWorkspaceRuntime({ databasePath: path });
  assert.deepEqual(runtime.query('A', { kind: 'workspace' }), { status: 'unavailable', reason: 'not-found' });
  const raw1 = buildBuiltinNextGenRevision(1);
  assert.equal(raw1.schema, 'worknerve.nextgen.source.v1');
  assert.equal(raw1.requirements.length, 22);
  assert.equal(raw1.requirements.filter(r => r.lifecycle === 'active').length, 16);
  assert.equal(raw1.requirements.filter(r => r.lifecycle === 'completed').length, 6);
  const r101 = raw1.requirements.find(r => r.id === 'R-101');
  assert.deepEqual(r101.changes.map(c => [c.prior, c.next]), [['2026-12-18', '2026-12-20'], ['2026-12-20', '2026-12-22'], ['2026-12-22', '2026-12-24'], ['2026-12-24', '2026-12-26']]);
  assert.equal(r101.nextNode.title, 'Verification');
  assert.ok(raw1.requirements.some(r => r.coverage === 'partial' || r.coverage === 'unknown'));
  assert.ok(raw1.requirements.some(r => r.nextNode === null));
  assert.ok(raw1.requirements.some(r => r.phases.some(p => !p.plannedDate)));
  assert.ok(raw1.requirements.some(r => r.phases.some(p => p.tasks.some(task => task.ownerIds.length === 0))));
  assert.ok(raw1.requirements.some(r => r.changes.some(c => !c.occurredAt || !c.basis)));
  assert.ok(raw1.evidence.some(e => !e.observedAt || !e.source));
  assert.ok(raw1.agentActivities.some(a => !a.at || a.status === 'unknown'));

  const first = await runtime.ingest(raw1, { expectedEpoch: 1 });
  assert.equal(first.status, 'ok'); assert.equal(first.version, 1); assert.equal(first.replayed, false);
  let view = runtime.openView('A');
  assert.ok(view); assert.equal(view.generation, 1);
  const initial = view.query({ kind: 'workspace' });
  assert.equal(initial.status, 'ok');
  const snap1 = initial.snapshot;
  assert.equal(snap1.schema, 'worknerve.nextgen.workspace.v1');
  assert.equal(snap1.version, 1);
  assert.equal(snap1.stats.requirements, 22);
  assert.equal(snap1.stats.activeRequirements, 16); assert.equal(snap1.stats.completedRequirements, 6);
  assert.ok(snap1.stats.phases >= 70 && snap1.stats.tasks >= 100);
  assert.ok(Object.values(snap1.stats).filter(value => typeof value === 'number').reduce((a, b) => a + b, 0) > 150);
  assert.ok(snap1.stats.edges >= 200);
  const r101Snapshot = snap1.requirements.find(r => r.id === 'R-101');
  assert.equal(r101Snapshot.currentPlan, '2026-12-26');
  assert.equal(r101Snapshot.changes.length, 4);
  assert.ok(r101Snapshot.changes.every(c => c.occurredAt && c.basis && c.basis.observedAt && c.basis.source && c.basis.version));
  const phaseStates = r101Snapshot.phases.map(p => p.state);
  assert.deepEqual(phaseStates, ['done', 'current', 'next', 'later']);
  assert.ok(r101Snapshot.phases.every(p => p.tasks.length >= 1));
  const taskIds = new Set(snap1.requirements.flatMap(r => r.phases.flatMap(p => p.tasks.map(t => t.id))));
  for (const edge of snap1.edges) {
    if (edge.from.startsWith('E-') || edge.to.startsWith('E-')) continue;
    if (edge.kind === 'changedBy') continue;
    assert.ok(edge.from && edge.to && edge.kind, 'edge must have endpoints/kind');
  }
  assert.ok(taskIds.size > 0);

  // SQLite STRICT normalized tables hold real rows (not only one JSON blob).
  {
    const db = new DatabaseSync(path);
    try {
      const tables = db.prepare("SELECT name, sql FROM sqlite_master WHERE type='table' AND name LIKE 'nextgen_%'").all();
      assert.ok(tables.length >= 12);
      assert.ok(tables.every(row => /STRICT/.test(String(row.sql))));
      for (const [table, expected] of [['nextgen_requirement', snap1.stats.requirements], ['nextgen_phase', snap1.stats.phases], ['nextgen_task', snap1.stats.tasks], ['nextgen_person', snap1.stats.people], ['nextgen_document', snap1.stats.documents], ['nextgen_system', snap1.stats.systems], ['nextgen_event', snap1.stats.events], ['nextgen_evidence', snap1.stats.evidence], ['nextgen_agent_activity', snap1.stats.agentActivities], ['nextgen_edge', snap1.stats.edges]]) {
        assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ' + table).get().n, expected, table + ' persisted row count');
      }
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM nextgen_change').get().n, snap1.requirements.reduce((n, r) => n + r.changes.length, 0));
      assert.equal(db.prepare('PRAGMA journal_mode').get().journal_mode, 'wal');
      assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
      const migrations = db.prepare(
        'SELECT version, name FROM worknerve_schema_migration WHERE scope = ? ORDER BY version'
      ).all('nextgen').map(row => ({ version: row.version, name: row.name }));
      assert.deepEqual(migrations, [
        { version: 1, name: 'nextgen-baseline' },
        { version: 2, name: 'nextgen-event-context' },
        { version: 3, name: 'nextgen-notice-arrival' },
        { version: 4, name: 'nextgen-work-calendar' },
        { version: 5, name: 'nextgen-schedule-origin' },
        { version: 6, name: 'nextgen-native-session' },
        { version: 7, name: 'nextgen-test-targets' },
        { version: 8, name: 'nextgen-session-targets' },
        { version: 9, name: 'nextgen-session-capacity' },
        { version: 10, name: 'nextgen-native-delivery' },
        { version: 11, name: 'nextgen-native-observation' },
        { version: 12, name: 'nextgen-phase-windows' }
      ], 'NextGen schema migrations are recorded in order');
    } finally { db.close(); }
  }

  // Scoped requirement + bounded edge neighborhood come from normalized tables and hide other requirements.
  const scopedResult = view.query({ kind: 'requirement', requirementId: 'R-101' });
  assert.equal(scopedResult.status, 'ok');
  assert.equal(scopedResult.requirement.id, 'R-101');
  const plan = { start: '2026-12-11', end: '2026-12-18' };
  const started = { start: '2026-12-11T01:00:00Z' };
  const phase = scopedResult.requirement.phases[1];
  assert.deepEqual(phase.plannedWindow, plan);
  assert.deepEqual(phase.actualWindow, started, 'open execution has no invented end');
  assert.deepEqual(snap1.requirements[0].phases[1], phase);
  assert.deepEqual(snap1.requirements[0].phases[3].plannedWindow, { start: '2026-12-22', end: '2026-12-22' });
  assert.deepEqual(snap1.requirements.find(r => r.id === 'R-103').phases[4].plannedWindow,
    { start: '2026-12-14T02:00:00Z', end: '2026-12-14T04:00:00Z' });
  assert.ok(!('plannedWindow' in snap1.requirements.find(r => r.id === 'R-108').phases[0]));
  assert.ok(scopedResult.requirement.phases.every(p => p.requirementId === 'R-101'));
  assert.ok(scopedResult.requirement.phases.flatMap(p => p.tasks).every(task => task.requirementId === 'R-101'));
  assert.ok(scopedResult.related.evidence.every(e => e.requirementId === 'R-101'));
  assert.ok(scopedResult.related.people.length >= 1 && scopedResult.related.documents.length >= 1 && scopedResult.related.systems.length >= 1);
  assert.ok(scopedResult.edges.length > 0);
  unavailableReason(view.query({ kind: 'requirement', requirementId: 'R-999' }), 'not-found');
  const neighborhood1 = view.query({ kind: 'neighborhood', objectId: 'T-101-2-1', depth: 1 });
  assert.equal(neighborhood1.status, 'ok');
  const neighbor = neighborhood1.objects.find(o => o.id === phase.id);
  assert.deepEqual(neighbor.plannedWindow, plan);
  assert.deepEqual(neighbor.actualWindow, started);
  assert.equal(neighborhood1.root, 'T-101-2-1'); assert.equal(neighborhood1.depth, 1);
  assert.ok(neighborhood1.objects.some(o => o.id === 'T-101-2-1'));
  assert.ok(neighborhood1.objects.some(o => o.id === 'PH-101-2' || o.id === 'R-101' || o.objectType === 'phase' || o.objectType === 'requirement'));
  assert.ok(neighborhood1.edges.some(e => e.to === 'T-101-2-1' || e.from === 'T-101-2-1'));
  const neighborhood2 = view.query({ kind: 'neighborhood', objectId: 'T-101-2-1', depth: 2 });
  assert.equal(neighborhood2.status, 'ok');
  assert.ok(neighborhood2.objects.length >= neighborhood1.objects.length);
  assert.ok(neighborhood2.edges.length >= neighborhood1.edges.length);
  unavailableReason(view.query({ kind: 'neighborhood', objectId: 'NOPE', depth: 1 }), 'not-found');
  unavailableReason(view.query({ kind: 'neighborhood', objectId: 'R-101', depth: 3 }), 'invalid-query');
  assert.equal(view.query({ kind: 'workspace', version: 1 }).snapshot.version, 1);
  assert.equal(view.query({ kind: 'workspace', version: 99 }).status, 'unavailable');

  // Observe baseline, exact replay (no notification), revision 2 invalidate→fresh snapshot.
  const events = [];
  const observer = view.observe({ kind: 'workspace' }, { onEvent: event => events.push(event) });
  assert.equal(events.length, 1); assert.equal(events[0].type, 'snapshot'); assert.equal(events[0].snapshot.version, 1);
  const replay = await runtime.ingest(clone(raw1), { expectedEpoch: 1 });
  assert.equal(replay.status, 'ok'); assert.equal(replay.replayed, true); assert.equal(replay.version, 1);
  assert.equal(events.length, 1, 'identical observation replay must not notify observers');
  const raw2 = buildBuiltinNextGenRevision(2);
  const second = await runtime.ingest(raw2, { expectedEpoch: 1 });
  assert.equal(second.status, 'ok'); assert.equal(second.version, 2); assert.equal(second.replayed, false);
  assert.deepEqual(events.map(e => e.type), ['snapshot', 'invalidate', 'snapshot']);
  assert.equal(events[1].version, 2);
  const snap2 = events[2].snapshot;
  assert.equal(snap2.version, 2);
  assert.equal(snap2.requirements.find(r => r.id === 'R-103').currentPlan, '2026-12-30');
  assert.equal(snap2.requirements.find(r => r.id === 'R-103').changes.at(-1).occurredAt, '2026-12-16T08:15:00Z');
  assert.equal(snap2.requirements.find(r => r.id === 'R-103').changes.at(-1).basis.id, 'SYN-NEXT-103-02');
  const task101 = snap2.requirements.find(r => r.id === 'R-101').phases[1].tasks[0];
  assert.equal(task101.state, 'done'); assert.equal(task101.actualDate, '2026-12-16');
  assert.ok(task101.evidenceIds.includes('EVD-REV2-R101-1'));
  assert.ok(snap2.evidence.some(e => e.id === 'EVD-REV2-R101-1' && e.observedAt === '2026-12-16T08:20:05Z'));
  assert.ok(snap2.agentActivities.some(a => a.id === 'ACT-REV2-R101-1' && a.status === 'completed'));
  assert.ok(snap2.events.some(e => e.id === 'EVT-REV2-R101-1' && e.type === 'task-progress'));
  assert.ok(snap2.stats.evidence > snap1.stats.evidence && snap2.stats.agentActivities > snap1.stats.agentActivities && snap2.stats.events > snap1.stats.events);
  const version2 = view.query({ kind: 'workspace', version: 2 });
  assert.equal(version2.status, 'ok'); assert.equal(version2.snapshot.version, 2);
  assert.equal(view.query({ kind: 'workspace', version: 1 }).snapshot.requirements.find(r => r.id === 'R-103').currentPlan, raw1.requirements.find(r => r.id === 'R-103').currentPlan, 'historical version remains queryable');

  // Stale / conflict / stale-epoch / malformed observations have zero side effects.
  const stale = clone(raw2); stale.sourceRevision = 1; stale.observedAt = '2026-12-16T08:26:00Z'; stale.requirements[5].title += ' (stale mutation)';
  assert.equal((await runtime.ingest(stale, { expectedEpoch: 1 })).status, 'stale');
  const conflict = clone(raw2); conflict.requirements[4].title += ' (conflicting same revision)';
  assert.equal((await runtime.ingest(conflict, { expectedEpoch: 1 })).status, 'conflict');
  const staleEpoch = clone(raw2); staleEpoch.sourceRevision = 3; staleEpoch.observedAt = '2026-12-16T09:00:00Z'; staleEpoch.requirements[2].title += ' (stale epoch)';
  assert.equal((await runtime.ingest(staleEpoch, { expectedEpoch: 0 })).status, 'stale-epoch');
  const malformedCases = [
    ...[null, {}, { end: plan.end }, { start: '2026-02-29' }, { ...plan, duration: 1 },
      { start: plan.end, end: plan.start }, { start: plan.start, end: started.start },
      { ...started, end: started.start }, { ...started, end: '2026-12-11T08:00:00+08:00' },
      { start: '2026-12-11T01:00:00' }, { ...started, end: null }
    ].map(actualWindow => ({
      mutate: raw => { raw.requirements[0].phases[1].actualWindow = actualWindow; },
      label: 'invalid phase window ' + JSON.stringify(actualWindow)
    })),
    { mutate: raw => { raw.requirements[0].title = ''; }, label: 'missing title' },
    { mutate: raw => { raw.requirements.push(clone(raw.requirements[0])); }, label: 'duplicate requirement id' },
    { mutate: raw => { raw.requirements[1].phases[0].tasks[0].ownerIds.push('P-UNKNOWN'); }, label: 'unknown owner reference' },
    { mutate: raw => { raw.edges.push({ id: 'E-BAD', from: 'R-101', to: 'NO-SUCH-OBJECT', kind: 'about' }); }, label: 'dangling edge' },
    { mutate: raw => { raw.requirements.find(r => r.changes.length > 0).changes[0].occurredAt = 'not-an-instant'; }, label: 'invalid occurrence time' },
    { mutate: raw => { delete raw.requirements[0].phases; }, label: 'missing phases' },
    { mutate: raw => { raw.sourceRevision = 0; }, label: 'invalid source revision' }
  ];
  for (const [index, entry] of malformedCases.entries()) {
    const bad = clone(raw2); bad.sourceRevision = 4 + index; bad.observedAt = '2026-12-16T09:10:00Z'; entry.mutate(bad);
    const result = await runtime.ingest(bad, { expectedEpoch: 1 });
    assert.equal(result.status, 'invalid', entry.label + ' should be rejected by adapter');
    assert.ok(Array.isArray(result.errors) && result.errors.length > 0, entry.label + ' errors reported');
  }
  // Source failure / invalid envelope also cannot change state or notify.
  for (const bad of [null, {}, { ...clone(raw2), schema: 'wrong', sourceRevision: 9 }, { ...clone(raw2), sourceRevision: 9, requirements: 'broken' }]) {
    assert.equal((await runtime.ingest(bad, { expectedEpoch: 1 })).status, 'invalid');
  }
  const eventsBefore = events.length;
  assert.equal(runtime.query('A', { kind: 'workspace' }).snapshot.version, 2);
  assert.equal(events.length, eventsBefore, 'rejected observations must not invalidate observers');
  assert.equal(runtime.meta().version, 2); assert.equal(runtime.meta().sourceRevision, 2);

  // Restart on the same SQLite: all normalized objects, history, evidence, Agent activity, versions persist.
  observer.cancel();
  runtime.close();
  runtime = createNextGenWorkspaceRuntime({ databasePath: path });
  assert.equal(runtime.meta().version, 2);
  const reopenedView = runtime.openView('A');
  assert.ok(reopenedView);
  const restarted = reopenedView.query({ kind: 'workspace' });
  assert.equal(restarted.status, 'ok');
  assert.deepEqual(restarted.snapshot.requirements, snap2.requirements);
  assert.deepEqual(restarted.snapshot.people, snap2.people);
  assert.deepEqual(restarted.snapshot.documents, snap2.documents);
  assert.deepEqual(restarted.snapshot.systems, snap2.systems);
  assert.deepEqual(restarted.snapshot.events, snap2.events);
  assert.deepEqual(restarted.snapshot.evidence, snap2.evidence);
  assert.deepEqual(restarted.snapshot.agentActivities, snap2.agentActivities);
  assert.deepEqual(restarted.snapshot.edges, snap2.edges);
  assert.deepEqual(restarted.snapshot.stats, snap2.stats);
  assert.equal(reopenedView.query({ kind: 'workspace', version: 1 }).snapshot.version, 1);
  assert.equal(reopenedView.query({ kind: 'workspace', version: 2 }).snapshot.digest, snap2.digest);
  assert.equal(reopenedView.query({ kind: 'requirement', requirementId: 'R-101' }).requirement.phases[1].tasks[0].state, 'done');
  // Exact replay across restart is still idempotent (no new version / notification).
  const replayAfterRestart = await runtime.ingest(clone(raw2), { expectedEpoch: 1 });
  assert.equal(replayAfterRestart.status, 'ok'); assert.equal(replayAfterRestart.replayed, true); assert.equal(replayAfterRestart.version, 2);
  // A stale revision after restart is zero-side-effect.
  const oldAfterRestart = clone(raw1); oldAfterRestart.observedAt = '2026-12-16T07:00:01Z';
  assert.equal((await runtime.ingest(oldAfterRestart, { expectedEpoch: 1 })).status, 'stale');

  // Authorization: only synthetic subject A is granted; revoke closes observers, old handles are invalidated,
  // grant increments generation and requires a fresh handle/baseline. Unauthorized B/Mallory never read.
  const stream2 = [];
  const obs2 = reopenedView.observe({ kind: 'workspace' }, { onEvent: event => stream2.push(event) });
  assert.equal(stream2.length, 1); assert.equal(stream2[0].type, 'snapshot');
  assert.ok(reopenedView.query({ kind: 'requirement', requirementId: 'R-101' }).status === 'ok');
  assert.equal(runtime.openView('B'), undefined);
  assert.deepEqual(runtime.query('B', { kind: 'workspace' }), { status: 'unavailable', reason: 'grant-required' });
  assert.deepEqual(runtime.query('Mallory', { kind: 'neighborhood', objectId: 'R-101', depth: 1 }), { status: 'unavailable', reason: 'grant-required' });
  const revoked = runtime.revoke('A');
  assert.equal(revoked.status, 'ok'); assert.equal(revoked.authGeneration, 2);
  assert.equal(stream2.at(-1).type, 'closed'); assert.equal(stream2.at(-1).reason, 'revoked');
  assert.deepEqual(reopenedView.query({ kind: 'workspace' }), { status: 'unavailable', reason: 'grant-required' });
  assert.deepEqual(runtime.query('A', { kind: 'workspace' }), { status: 'unavailable', reason: 'revoked' });
  assert.equal(runtime.openView('A'), undefined);
  const streamBeforeGrant = stream2.length;
  const granted = runtime.grant('A');
  assert.equal(granted.status, 'ok'); assert.equal(granted.authGeneration, 3);
  assert.equal(stream2.length, streamBeforeGrant, 'old revoked observer must not revive after grant');
  assert.deepEqual(reopenedView.query({ kind: 'workspace' }), { status: 'unavailable', reason: 'grant-required' }, 'old pre-revoke handle cannot read the new grant baseline');
  const freshView = runtime.openView('A');
  assert.ok(freshView); assert.equal(freshView.generation, 3);
  const fresh = freshView.query({ kind: 'workspace' });
  assert.equal(fresh.status, 'ok'); assert.equal(fresh.snapshot.version, 2); assert.deepEqual(fresh.snapshot.requirements, snap2.requirements);
  // Grant state persists across restart; fresh handle generation 3 remains required.
  runtime.close();
  runtime = createNextGenWorkspaceRuntime({ databasePath: path });
  assert.equal(runtime.openView('A').generation, 3);
  assert.equal(runtime.query('A', { kind: 'workspace' }).snapshot.version, 2);
  assert.deepEqual(runtime.revoke('A'), { status: 'ok', authGeneration: 4 });
  assert.deepEqual(runtime.query('A', { kind: 'workspace' }), { status: 'unavailable', reason: 'revoked' });
  runtime.close();
});

test('NextGen adapter rejects malformed raw observations without touching storage', async t => {
  const path = scratch(t);
  const runtime = createNextGenWorkspaceRuntime({ databasePath: path });
  const raw = buildBuiltinNextGenRevision(1);
  const cases = [];
  const badSchema = clone(raw); badSchema.schema = 'wrong'; cases.push(['schema', badSchema]);
  const badTimeZone = clone(raw); badTimeZone.businessTimeZone = ''; cases.push(['timezone', badTimeZone]);
  const noPeople = clone(raw); delete noPeople.people; cases.push(['people', noPeople]);
  const badEvidenceRef = clone(raw); badEvidenceRef.evidence[0].requirementId = 'R-999'; cases.push(['evidence requirement', badEvidenceRef]);
  const badSelfDependency = clone(raw); badSelfDependency.requirements[1].phases[0].tasks[0].dependsOn = [badSelfDependency.requirements[1].phases[0].tasks[0].id]; cases.push(['self dependency', badSelfDependency]);
  for (const [label, candidate] of cases) {
    const result = await runtime.ingest(candidate, { expectedEpoch: 1 });
    assert.equal(result.status, 'invalid', label);
    assert.ok(result.errors.length > 0, label + ' must explain error');
  }
  assert.equal(runtime.meta().version, 0);
  assert.deepEqual(runtime.query('A', { kind: 'workspace' }), { status: 'unavailable', reason: 'not-found' });
  runtime.close();
});

// ---- PR #115 F-115-01 / F-115-02 targeted invalid-zero-side-effect regressions ----
function dbFingerprint(path) {
  const db = new DatabaseSync(path);
  try {
    const meta = Object.fromEntries(db.prepare('SELECT key, value FROM nextgen_meta ORDER BY key').all().map(row => [row.key, row.value]));
    const tables = ['nextgen_receipt', 'nextgen_snapshot_version', 'nextgen_requirement', 'nextgen_change', 'nextgen_phase', 'nextgen_task', 'nextgen_person', 'nextgen_document', 'nextgen_system', 'nextgen_event', 'nextgen_evidence', 'nextgen_agent_activity', 'nextgen_edge'];
    const counts = Object.fromEntries(tables.map(table => [table, db.prepare('SELECT COUNT(*) AS n FROM ' + table).get().n]));
    return { meta, counts };
  } finally { db.close(); }
}
async function expectInvalidNoSideEffects(runtime, path, raw, expectedErrors, label, events) {
  const before = JSON.stringify(runtime.meta());
  const dbBefore = JSON.stringify(dbFingerprint(path));
  const eventsBefore = events ? events.length : 0;
  const result = await runtime.ingest(raw, { expectedEpoch: 1 });
  assert.equal(result.status, 'invalid', label + ' must be rejected: ' + JSON.stringify(result));
  assert.ok(Array.isArray(result.errors) && result.errors.length > 0, label + ' must explain validation errors');
  for (const pattern of expectedErrors) assert.ok(result.errors.some(reason => pattern.test(reason)), label + ' expected error ' + pattern + ', got ' + JSON.stringify(result.errors));
  assert.equal(JSON.stringify(runtime.meta()), before, label + ': meta/version/digest must be unchanged');
  assert.equal(JSON.stringify(dbFingerprint(path)), dbBefore, label + ': rows/receipts/versions must be unchanged');
  if (events) assert.equal(events.length, eventsBefore, label + ': observers must not be notified');
}

test('F-115-01: real calendar/instant/timezone/version/string-array validation rejects malformed facts with zero side effects', async t => {
  const path = scratch(t);
  const runtime = createNextGenWorkspaceRuntime({ databasePath: path });
  const raw1 = buildBuiltinNextGenRevision(1);
  const first = await runtime.ingest(raw1, { expectedEpoch: 1 });
  assert.equal(first.status, 'ok'); assert.equal(first.version, 1);
  const view = runtime.openView('A'); assert.ok(view);
  const events = [];
  view.observe({ kind: 'workspace' }, { onEvent: event => events.push(event) });
  assert.equal(events.length, 1);
  const candidate = () => { const raw = clone(raw1); raw.sourceRevision = 2; raw.observedAt = '2026-12-16T08:10:00Z'; return raw; };
  const req101 = raw => raw.requirements.find(r => r.id === 'R-101');
  const req102 = raw => raw.requirements.find(r => r.id === 'R-102');
  const cases = [
    ['explicit invalid originalPlan 2026-02-31', raw => { req101(raw).originalPlan = '2026-02-31'; }, [/originalPlan/]],
    ['explicit invalid occurredAt 2026-13-40T99:99:99Z', raw => { req102(raw).changes[0].occurredAt = '2026-13-40T99:99:99Z'; }, [/occurredAt/]],
    ['explicit invalid plannedDate 2026-04-31', raw => { req102(raw).phases[0].plannedDate = '2026-04-31'; }, [/plannedDate/]],
    ['explicit invalid IANA timezone Not/AZone', raw => { raw.businessTimeZone = 'Not/AZone'; }, [/businessTimeZone/]],
    ['explicit negative basis version -3', raw => { req101(raw).changes[0].basis.version = -3; }, [/basis\.version/]],
    ['explicit object in limitations array', raw => { raw.requirements.find(r => r.coverage !== 'complete').limitations = [{ hack: true }]; }, [/limitations/]],
    ['non-leap year Feb 29 occurredAt', raw => { req101(raw).changes[0].occurredAt = '2025-02-29T10:00:00Z'; }, [/occurredAt/]],
    ['invalid month April 31 task plannedDate', raw => { req101(raw).phases[1].tasks[0].plannedDate = '2026-04-31'; }, [/plannedDate/]],
    ['invalid 24:00:00 hour instant', raw => { req101(raw).changes[0].occurredAt = '2026-12-16T24:00:00Z'; }, [/occurredAt/]],
    ['invalid minute 60 instant', raw => { raw.observedAt = '2026-12-16T08:60:00Z'; }, [/observedAt/]],
    ['invalid second 60 leap-second-like instant', raw => { req101(raw).changes[0].basis.observedAt = '2026-12-15T06:45:60Z'; }, [/basis\.observedAt/]],
    ['invalid offset +15:00', raw => { raw.observedAt = '2026-12-16T08:15:00+15:00'; }, [/observedAt/]],
    ['invalid offset +08:60', raw => { raw.observedAt = '2026-12-16T08:15:00+08:60'; }, [/observedAt/]],
    ['invalid offset +24:00', raw => { raw.observedAt = '2026-12-16T08:15:00+24:00'; }, [/observedAt/]],
    ['invalid offset without colon', raw => { raw.observedAt = '2026-12-16T08:15:00+0800'; }, [/observedAt/]],
    ['year out of accepted range', raw => { req101(raw).originalPlan = '1969-12-31'; }, [/originalPlan/]],
    ['fractional sourceRevision', raw => { raw.sourceRevision = 2.5; }, [/sourceRevision/]],
    ['zero sourceRevision', raw => { raw.sourceRevision = 0; }, [/sourceRevision/]],
    ['evidence negative version', raw => { raw.evidence[0].version = -1; }, [/version/]],
    ['evidence fractional version', raw => { raw.evidence[0].version = 1.5; }, [/version/]],
    ['basis fractional version', raw => { req101(raw).changes[0].basis.version = 1.5; }, [/basis\.version/]],
    ['limitations empty string item', raw => { raw.requirements.find(r => r.coverage !== 'complete').limitations = ['']; }, [/limitations/]],
    ['limitations number item', raw => { raw.requirements.find(r => r.coverage !== 'complete').limitations = [123]; }, [/limitations/]],
    ['limitations null item', raw => { raw.requirements.find(r => r.coverage !== 'complete').limitations = [null]; }, [/limitations/]],
    ['task ownerIds object item', raw => { req101(raw).phases[1].tasks[0].ownerIds = [{ id: 'P-LIN' }]; }, [/ownerIds/]],
    ['task dependsOn empty string', raw => { req101(raw).phases[1].tasks[0].dependsOn = ['']; }, [/dependsOn/]],
    ['task evidenceIds number item', raw => { req101(raw).phases[1].tasks[0].evidenceIds = [123]; }, [/evidenceIds/]],
    ['document links object item', raw => { raw.documents[0].links = [{ id: 'R-101' }]; }, [/links/]],
    ['document updatedAt invalid calendar', raw => { raw.documents[0].updatedAt = '2026-02-30T08:00:00Z'; }, [/updatedAt/]],
    ['event at invalid offset', raw => { raw.events[0].at = '2026-12-16T08:00:00+19:00'; }, [/\.at/]],
    ['evidence observedAt invalid date', raw => { raw.evidence[0].observedAt = '2026-06-31T05:00:00Z'; }, [/observedAt/]],
    ['agent activity at invalid time', raw => { raw.agentActivities[0].at = '2026-12-16T08:15:61Z'; }, [/\.at/]],
    ['nextNode plannedDate invalid', raw => { req101(raw).nextNode.plannedDate = '2026-12-32'; }, [/nextNode\.plannedDate/]],
    ['businessTimeZone non-string object', raw => { raw.businessTimeZone = { zone: 'Asia/Singapore' }; }, [/businessTimeZone/]],
    ['requirement title object not coerced', raw => { req101(raw).title = { text: 'x' }; }, [/title/]],
    ['task title number not coerced', raw => { req101(raw).phases[1].tasks[0].title = 42; }, [/title/]],
    ['observedAt date-only not instant', raw => { raw.observedAt = '2026-12-16'; }, [/observedAt/]],
    ['occurredAt invalid calendar in another requirement', raw => { req102(raw).phases[1].tasks[0].actualDate = '2026-11-31'; }, [/actualDate/]]
  ];
  const seen = new Set();
  for (const [index, [label, mutate, expected]] of cases.entries()) {
    const raw = candidate(); mutate(raw);
    await expectInvalidNoSideEffects(runtime, path, raw, expected, label, events);
    seen.add(label);
  }
  assert.equal(seen.size, cases.length);
  assert.equal(runtime.meta().version, 1); assert.equal(runtime.meta().sourceRevision, 1);
  runtime.close();
});

test('F-115-01 canonical normalization: valid leap day, valid offsets normalize to UTC deterministically and replay idempotently', async t => {
  const path = scratch(t);
  const runtime = createNextGenWorkspaceRuntime({ databasePath: path });
  const raw = clone(buildBuiltinNextGenRevision(1));
  raw.observedAt = '2026-12-16T15:00:00+08:00';
  raw.requirements.find(r => r.id === 'R-101').phases[0].plannedDate = '2024-02-29';
  raw.requirements.find(r => r.id === 'R-102').changes[0].occurredAt = '2026-12-16T02:30:00.123+08:00';
  // Keep the subsequent change later than the offset under test so the
  // complete history is coherent. The normalized instant and replay stay identical.
  raw.requirements.find(r => r.id === 'R-102').changes[1].occurredAt = '2026-12-16T06:45:00Z';
  raw.businessTimeZone = 'Asia/Singapore';
  const first = await runtime.ingest(raw, { expectedEpoch: 1 });
  assert.equal(first.status, 'ok', JSON.stringify(first));
  assert.equal(first.version, 1);
  const view = runtime.openView('A');
  const snapshot = view.query({ kind: 'workspace' }).snapshot;
  assert.equal(snapshot.committedAt, '2026-12-16T07:00:00Z');
  assert.equal(snapshot.observedAt, '2026-12-16T07:00:00Z');
  assert.equal(snapshot.businessTimeZone, 'Asia/Singapore');
  assert.equal(snapshot.requirements.find(r => r.id === 'R-101').phases[0].plannedDate, '2024-02-29');
  assert.equal(snapshot.requirements.find(r => r.id === 'R-102').changes[0].occurredAt, '2026-12-15T18:30:00.123Z');
  // Same semantic observation with equivalent +00:00 / Z representation is canonicalized to the same command/digest.
  const equivalent = clone(raw); equivalent.observedAt = '2026-12-16T07:00:00Z';
  equivalent.requirements.find(r => r.id === 'R-102').changes[0].occurredAt = '2026-12-15T18:30:00.123Z';
  const replay = await runtime.ingest(equivalent, { expectedEpoch: 1 });
  assert.equal(replay.status, 'ok'); assert.equal(replay.version, 1); assert.equal(replay.replayed, true);
  runtime.close();
});

test('F-115-02: global identity collisions and dangling/misowned references are rejected with zero side effects', async t => {
  const path = scratch(t);
  const runtime = createNextGenWorkspaceRuntime({ databasePath: path });
  const raw1 = buildBuiltinNextGenRevision(1);
  const first = await runtime.ingest(raw1, { expectedEpoch: 1 });
  assert.equal(first.status, 'ok');
  const view = runtime.openView('A'); assert.ok(view);
  const events = [];
  view.observe({ kind: 'workspace' }, { onEvent: event => events.push(event) });
  const candidate = () => { const raw = clone(raw1); raw.sourceRevision = 2; raw.observedAt = '2026-12-16T08:30:00Z'; return raw; };
  const req101 = raw => raw.requirements.find(r => r.id === 'R-101');
  const req102 = raw => raw.requirements.find(r => r.id === 'R-102');
  const cases = [];

  // 1) Cross-type duplicate ID: phase takes person P-LIN identity and all direct references/edges follow.
  cases.push(['cross-type duplicate ID phase/person', raw => {
    const phase = req102(raw).phases[0]; const oldId = phase.id; phase.id = 'P-LIN';
    for (const edge of raw.edges) { if (edge.from === oldId) edge.from = 'P-LIN'; if (edge.to === oldId) edge.to = 'P-LIN'; }
    if (req102(raw).nextNode && req102(raw).nextNode.id === oldId) req102(raw).nextNode.id = 'P-LIN';
    for (const event of raw.events) if (event.objectId === oldId) event.objectId = 'P-LIN';
    for (const ev of raw.evidence) if (ev.nodeId === oldId) ev.nodeId = 'P-LIN';
    for (const act of raw.agentActivities) if (act.objectId === oldId) act.objectId = 'P-LIN';
  }, [/duplicate global object id P-LIN/]]);
  // 2) Dangling task.agentActivityIds.
  cases.push(['dangling task activity reference', raw => { req102(raw).phases[0].tasks[0].agentActivityIds.push('ACT-DOES-NOT-EXIST'); }, [/unknown agent activity ACT-DOES-NOT-EXIST/]]);
  // 3) Dangling nextNode.
  cases.push(['dangling nextNode ghost', raw => { req102(raw).nextNode = { id: 'NO-SUCH-NODE', title: 'Ghost', plannedDate: '2026-12-30', state: 'next' }; }, [/nextNode.*unknown phase NO-SUCH-NODE/]]);
  // 4) Evidence cross-requirement ownership, with taskId present (old bug skipped nodeId ownership).
  cases.push(['evidence taskId belongs to another requirement', raw => {
    const ev = raw.evidence.find(e => e.id === 'EVD-101-1');
    ev.taskId = req102(raw).phases[1].tasks[0].id;
    // keep requirementId R-101 and nodeId T-101-1-1 unchanged
  }, [/taskId.*task belongs to another requirement/]]);
  cases.push(['evidence nodeId belongs to another requirement while taskId matches', raw => {
    const ev = raw.evidence.find(e => e.id === 'EVD-101-1');
    ev.nodeId = req102(raw).phases[1].tasks[0].id;
    // keep taskId T-101-1-1 / requirementId R-101
  }, [/nodeId.*task belongs to another requirement/, /nodeId\/taskId disagree/]]);
  cases.push(['evidence nodeId phase does not contain evidence task', raw => {
    const ev = raw.evidence.find(e => e.id === 'EVD-101-1');
    const otherPhase = req101(raw).phases.find(p => p.id !== req101(raw).phases[0].id && !p.tasks.some(t => t.id === ev.taskId));
    ev.nodeId = otherPhase.id;
  }, [/nodeId.*phase does not contain evidence task/]]);
  cases.push(['evidence taskId mismatched without reciprocal task.evidenceIds', raw => {
    const ev = raw.evidence.find(e => e.id === 'EVD-101-1');
    const otherTask = req101(raw).phases[1].tasks[0];
    ev.taskId = otherTask.id; ev.nodeId = otherTask.id;
  }, [/does not include it/]]);
  // 5) Dangling document link.
  cases.push(['dangling document.links target', raw => { raw.documents[0].links.push('NO-SUCH-LINK-TARGET'); }, [/unknown object reference NO-SUCH-LINK-TARGET/]]);
  // Additional identity/ownership checks.
  cases.push(['task references activity of another requirement', raw => {
    const foreign = raw.agentActivities.find(a => a.requirementId === 'R-102');
    req101(raw).phases[1].tasks[0].agentActivityIds.push(foreign.id);
  }, [/belongs to another requirement/, /does not reference this task/]]);
  cases.push(['activity referenced by task points at a phase instead of the task', raw => {
    const activity = raw.agentActivities.find(a => a.id === 'ACT-102-1');
    activity.objectId = req102(raw).phases[0].id;
  }, [/does not reference this task/]]);
  cases.push(['task evidenceIds includes evidence of another requirement', raw => {
    const foreignEvidence = raw.evidence.find(e => e.requirementId === 'R-102');
    req101(raw).phases[1].tasks[0].evidenceIds.push(foreignEvidence.id);
  }, [/belongs to another requirement/]]);
  cases.push(['task evidenceIds includes unknown evidence', raw => { req101(raw).phases[1].tasks[0].evidenceIds.push('EVD-NOT-THERE'); }, [/unknown evidence EVD-NOT-THERE/]]);
  cases.push(['task agentActivityIds includes unknown activity', raw => { req101(raw).phases[1].tasks[0].agentActivityIds.push('ACT-NOT-THERE'); }, [/unknown agent activity ACT-NOT-THERE/]]);
  cases.push(['nextNode title does not match referenced phase', raw => { req101(raw).nextNode.title = 'Fake Verification'; }, [/nextNode.*title does not match/]]);
  cases.push(['nextNode plannedDate does not match referenced phase', raw => { req101(raw).nextNode.plannedDate = '2026-12-21'; }, [/nextNode.*plannedDate does not match/]]);
  cases.push(['nextNode state does not match referenced phase', raw => { req101(raw).nextNode.state = 'done'; }, [/nextNode.*state does not match/]]);
  cases.push(['nextNode references phase of another requirement', raw => { req102(raw).nextNode = { ...req102(raw).nextNode, id: 'PH-101-3', title: 'Verification', plannedDate: '2026-12-20', state: 'next' }; }, [/nextNode.*belongs to another requirement/]]);
  cases.push(['event objectId dangling', raw => { raw.events[0].objectId = 'NO-SUCH-EVENT-OBJECT'; }, [/objectId.*unknown object/]]);
  cases.push(['agent activity objectId dangling', raw => { raw.agentActivities[0].objectId = 'NO-SUCH-ACTIVITY-OBJECT'; }, [/objectId.*unknown object/]]);
  cases.push(['edge endpoint dangling', raw => { raw.edges.push({ id: 'E-BAD-EDGE', from: 'R-101', to: 'NO-SUCH-EDGE-TARGET', kind: 'relatedTo' }); }, [/endpoint not found/]]);
  cases.push(['duplicate evidence id colliding with task id', raw => { raw.evidence[0].id = req101(raw).phases[0].tasks[0].id; }, [/duplicate global object id/]]);
  cases.push(['agent activity requirementId/objectId cross-requirement', raw => { const a = raw.agentActivities.find(x => x.id === 'ACT-102-1'); a.objectId = req101(raw).phases[1].tasks[0].id; }, [/requirementId\/objectId belong to different requirements/]]);

  for (const [label, mutate, expected] of cases) {
    const raw = candidate(); mutate(raw);
    await expectInvalidNoSideEffects(runtime, path, raw, expected, label, events);
  }
  assert.equal(runtime.meta().version, 1); assert.equal(runtime.meta().sourceRevision, 1);
  // After all rejected mutants, a valid revision-2 commit still works and identities resolve deterministically.
  const valid2 = buildBuiltinNextGenRevision(2);
  const committed = await runtime.ingest(valid2, { expectedEpoch: 1 });
  assert.equal(committed.status, 'ok'); assert.equal(committed.version, 2);
  const personNode = view.query({ kind: 'neighborhood', objectId: 'P-LIN', depth: 1 });
  assert.equal(personNode.status, 'ok');
  assert.equal(personNode.objects.find(o => o.id === 'P-LIN').objectType, 'person', 'P-LIN must resolve to the person, never a phase');
  assert.ok(personNode.objects.every(o => !(o.objectType === 'phase' && o.id === 'P-LIN')));
  const r102Scoped = view.query({ kind: 'requirement', requirementId: 'R-102' });
  assert.equal(r102Scoped.status, 'ok');
  assert.equal(r102Scoped.requirement.phases[0].id, 'PH-102-1');
  assert.ok(r102Scoped.requirement.phases.every(p => p.id !== 'P-LIN'));
  runtime.close();
});

test('runtime.close notifies active observers with closed reason closed and is idempotent', async t => {
  const path = scratch(t);
  const runtime = createNextGenWorkspaceRuntime({ databasePath: path });
  const first = await runtime.ingest(buildBuiltinNextGenRevision(1), { expectedEpoch: 1 });
  assert.equal(first.status, 'ok');
  const view = runtime.openView('A');
  const events = [];
  const closedCallbacks = [];
  view.observe({ kind: 'workspace' }, { onEvent: event => events.push(event), onClosed: event => closedCallbacks.push(event) });
  assert.deepEqual(events.map(e => e.type), ['snapshot']);
  runtime.close();
  assert.deepEqual(events.map(e => e.type), ['snapshot', 'closed']);
  assert.equal(events[1].reason, 'closed');
  assert.equal(closedCallbacks.length, 1); assert.equal(closedCallbacks[0].reason, 'closed');
  runtime.close(); // idempotent, no duplicate notification
  assert.equal(events.length, 2);
  assert.deepEqual(view.query({ kind: 'workspace' }), { status: 'unavailable', reason: 'grant-required' });
});

function inspectDatabase(path, inspect) {
  const db = new DatabaseSync(path);
  try { return inspect(db); } finally { db.close(); }
}

test('an interrupted synthetic writer needs a new grant before the previous workspace can be used again', async t => {
  const databasePath = scratch(t);
  const open = () => createNextGenWorkspaceRuntime({ databasePath });
  const initial = open();
  assert.equal((await initial.ingest(buildBuiltinNextGenRevision(1))).status, 'ok');
  initial.close();
  const child = spawnSync(process.execPath, ['--input-type=module', '--eval', `
    import { createNextGenWorkspaceRuntime } from '@worknerve/dsh-plugin/backend';
    const runtime = createNextGenWorkspaceRuntime({ databasePath: process.argv[1] });
    process.exit(runtime.openView('A') ? 0 : 1);
  `, databasePath], { windowsHide: true, timeout: 10000 });
  assert.equal(child.status, 0);
  const denied = open();
  unavailableReason(denied.query('A', { kind: 'workspace', version: 1 }), 'revoked');
  assert.equal((await denied.ingest(buildBuiltinNextGenRevision(2))).status, 'unavailable');
  denied.close();
  const active = open();
  assert.equal(active.openView('A'), undefined);
  assert.equal(active.grant('A').status, 'ok');
  const owner = active.openView('A');
  assert.equal(owner.query({ kind: 'workspace' }).snapshot.version, 1);
  const pending = active.ingest(buildBuiltinNextGenRevision(2));
  active.revoke('A');
  active.grant('A');
  assert.equal((await pending).status, 'stale-epoch');
  assert.equal(active.meta().version, 1);
  assert.equal(owner.query({ kind: 'workspace' }).status, 'unavailable');
  assert.equal((await active.ingest(buildBuiltinNextGenRevision(2))).status, 'ok');
  active.close();
  const restored = open();
  assert.equal(restored.query('A', { kind: 'workspace' }).snapshot.version, 2);
  restored.close();
});

test('pre-ledger upgrade keeps source history, grants, seen state and replay tokens intact across restarts', async t => {
  const databasePath = scratch(t);
  const open = () => createNextGenWorkspaceRuntime({ databasePath });
  const legacy = revision => beforePhaseWindows(buildBuiltinNextGenRevision(revision));
  const raw = legacy(2);
  const runtime = open();
  try {
    await runtime.ingest(legacy(1), { expectedEpoch: 1 });
    await runtime.ingest(raw, { expectedEpoch: 1 });
    const view = runtime.openView('A');
    const unread = view.query({ kind: 'workspace' }).snapshot.unread;
    assert.ok(unread.length > 1);
    assert.ok(view.markSeen(unread[0].receipt));
  } finally { runtime.close(); }

  const durable = db => [
    'SELECT * FROM nextgen_snapshot_version ORDER BY version',
    'SELECT * FROM nextgen_receipt ORDER BY command',
    'SELECT * FROM nextgen_grant ORDER BY subject',
    'SELECT subject,generation,identity,receipt FROM nextgen_unread ORDER BY receipt'
  ].map(sql => db.prepare(sql).all());
  const before = inspectDatabase(databasePath, db => {
    db.exec(`DROP TABLE worknerve_schema_migration;
      ${dropPhaseWindows}
      DROP TABLE nextgen_task_read;
      DROP TABLE nextgen_task_assignment;
      DROP TABLE nextgen_task_identity;
      ALTER TABLE nextgen_task DROP COLUMN assignment;
      ALTER TABLE nextgen_task DROP COLUMN reference_json;
      DROP TABLE nextgen_native_delivery;
      DROP TABLE nextgen_native_turn;
      DROP TABLE nextgen_session_command;
      DROP TABLE nextgen_session_edge;
      DROP TABLE nextgen_session_scope;
      DROP TABLE nextgen_schedule_origin;
      DROP TABLE nextgen_calendar;
      DROP TABLE nextgen_test_source;
      ALTER TABLE nextgen_event DROP COLUMN phase_id;
      ALTER TABLE nextgen_event DROP COLUMN target_id;
      ALTER TABLE nextgen_event DROP COLUMN attempt_id;
      ALTER TABLE nextgen_event DROP COLUMN environment;
      ALTER TABLE nextgen_event DROP COLUMN version;
      ALTER TABLE nextgen_event DROP COLUMN task_state_at_event;
      ALTER TABLE nextgen_unread DROP COLUMN visible;
      ALTER TABLE nextgen_unread DROP COLUMN arrived_in;`);
    return durable(db);
  });
  let ledger;
  for (let i = 0; i < 2; i++) {
    const upgraded = open();
    try {
      assert.equal(upgraded.query('A', { kind: 'workspace', version: 1 }).snapshot.version, 1);
      const phases = upgraded.query('A', { kind: 'requirement', requirementId: 'R-101' }).requirement.phases;
      assert.ok(phases.every(p => !('plannedWindow' in p) && !('actualWindow' in p)), 'no fictional backfill');
      assert.ok(upgraded.query('A', { kind: 'workspace' }).snapshot.unread.every(n => n.arrivedIn === 0));
      assert.equal((await upgraded.ingest(raw, { expectedEpoch: 1 })).replayed, true);
      assert.equal(upgraded.query('B', { kind: 'workspace' }).reason, 'grant-required');
    } finally { upgraded.close(); }
    inspectDatabase(databasePath, db => {
      assert.deepEqual(durable(db), before);
      assert.equal(db.prepare('PRAGMA quick_check').get().quick_check, 'ok');
      assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
      const rows = db.prepare('SELECT * FROM worknerve_schema_migration ORDER BY version').all();
      assert.equal(rows.length, 12);
      if (ledger) assert.deepEqual(rows, ledger);
      ledger = rows;
    });
  }
});

for (const step of [3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) test('a failed upgrade at step ' + step + ' rolls back earlier steps, can retry, and rejects a changed migration ledger', t => {
  const databasePath = scratch(t);
  const open = () => createNextGenWorkspaceRuntime({ databasePath });
  const initial = open();
  initial.revoke('A');
  initial.close();
  inspectDatabase(databasePath, db => db.exec(`
    DELETE FROM worknerve_schema_migration WHERE version > 1;
    ${dropPhaseWindows}
    DROP TABLE nextgen_task_read;
    DROP TABLE nextgen_task_assignment;
    DROP TABLE nextgen_task_identity;
    ALTER TABLE nextgen_task DROP COLUMN assignment;
    ALTER TABLE nextgen_task DROP COLUMN reference_json;
    DROP TABLE nextgen_native_delivery;
    DROP TABLE nextgen_native_turn;
    DROP TABLE nextgen_session_command;
    DROP TABLE nextgen_session_edge;
    DROP TABLE nextgen_session_scope;
    DROP TABLE nextgen_schedule_origin;
    DROP TABLE nextgen_calendar;
    DROP TABLE nextgen_test_source;
    ALTER TABLE nextgen_event DROP COLUMN phase_id;
    ALTER TABLE nextgen_event DROP COLUMN target_id;
    ALTER TABLE nextgen_event DROP COLUMN attempt_id;
    ALTER TABLE nextgen_event DROP COLUMN environment;
    ALTER TABLE nextgen_unread DROP COLUMN arrived_in;
    CREATE TRIGGER fail_step BEFORE INSERT ON worknerve_schema_migration WHEN NEW.version = ${step}
      BEGIN SELECT RAISE(ABORT, 'injected upgrade failure'); END;`));
  assert.throws(open, /injected upgrade failure/);
  inspectDatabase(databasePath, db => {
    assert.deepEqual(db.prepare('SELECT version FROM worknerve_schema_migration').all().map(r => r.version), [1]);
    assert.ok(!db.prepare('PRAGMA table_info(nextgen_phase)').all().some(r => r.name === 'planned_start'));
    assert.ok(!db.prepare('PRAGMA table_info(nextgen_event)').all().some(r => r.name === 'environment'));
    assert.ok(!db.prepare('PRAGMA table_info(nextgen_unread)').all().some(r => r.name === 'arrived_in'));
    assert.equal(db.prepare("SELECT name FROM sqlite_schema WHERE name='nextgen_calendar'").get(), undefined);
    assert.equal(db.prepare("SELECT name FROM sqlite_schema WHERE name='nextgen_schedule_origin'").get(), undefined);
    assert.equal(db.prepare("SELECT name FROM sqlite_schema WHERE name='nextgen_session_scope'").get(), undefined);
    assert.equal(db.prepare("SELECT name FROM sqlite_schema WHERE name='nextgen_test_source'").get(), undefined);
    assert.equal(db.prepare("SELECT name FROM sqlite_schema WHERE name='nextgen_native_delivery'").get(), undefined);
    db.exec('DROP TRIGGER fail_step');
  });
  const retry = open();
  try { unavailableReason(retry.query('A', { kind: 'workspace' }), 'revoked'); } finally { retry.close(); }
  inspectDatabase(databasePath, db => db.exec("UPDATE worknerve_schema_migration SET checksum='other' WHERE version=2"));
  assert.throws(open, /history mismatch/);
});
