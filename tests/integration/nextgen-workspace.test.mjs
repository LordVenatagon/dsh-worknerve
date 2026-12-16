import assert from 'node:assert/strict';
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
    } finally { db.close(); }
  }

  // Scoped requirement + bounded edge neighborhood come from normalized tables and hide other requirements.
  const scopedResult = view.query({ kind: 'requirement', requirementId: 'R-101' });
  assert.equal(scopedResult.status, 'ok');
  assert.equal(scopedResult.requirement.id, 'R-101');
  assert.ok(scopedResult.requirement.phases.every(p => p.requirementId === 'R-101'));
  assert.ok(scopedResult.requirement.phases.flatMap(p => p.tasks).every(task => task.requirementId === 'R-101'));
  assert.ok(scopedResult.related.evidence.every(e => e.requirementId === 'R-101'));
  assert.ok(scopedResult.related.people.length >= 1 && scopedResult.related.documents.length >= 1 && scopedResult.related.systems.length >= 1);
  assert.ok(scopedResult.edges.length > 0);
  unavailableReason(view.query({ kind: 'requirement', requirementId: 'R-999' }), 'not-found');
  const neighborhood1 = view.query({ kind: 'neighborhood', objectId: 'T-101-2-1', depth: 1 });
  assert.equal(neighborhood1.status, 'ok');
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
