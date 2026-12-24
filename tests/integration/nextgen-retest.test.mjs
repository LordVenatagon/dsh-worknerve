import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildBuiltinNextGenRevision, createNextGenWorkspaceRuntime } from '@worknerve/dsh-plugin/backend';
import { project } from '../../packages/dsh-plugin/src/client/workspace/domain/data.ts';

import { releaseReadiness } from '../../packages/dsh-plugin/src/client/workspace/domain/progress.ts';
import { focusSpotlight } from '../../packages/dsh-plugin/src/client/workspace/map/focusSpotlight.ts';

const mapping = 'T-104-3-3', check = 'T-104-4-4';
const failed = 'CHECK-T-104-4-4-failed', passed = 'CHECK-T-104-4-4-passed';
const repair = 'REPAIR-T-104-4-4-2026-12-16', delivery = 'DELIVERY-T-104-3-3-2026-12-16';

test('incomplete run context cannot erase prior failures in the authorized release check', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'worknerve-scope-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 4 }));
  for (const absent of [['version'], ['environment'], ['version', 'environment']]) {
    const runtime = createNextGenWorkspaceRuntime({ databasePath: join(dir, absent.join('-') + '.sqlite') });
    try {
      for (let revision = 1; revision <= 4; revision++) {
        const raw = structuredClone(buildBuiltinNextGenRevision(revision));
        for (const e of raw.events) if (e.objectId === check) for (const field of absent) delete e[field];
        assert.equal((await runtime.ingest(raw, { expectedEpoch: runtime.meta().epoch })).version, revision);
        const v = project(runtime.query('A', { kind: 'workspace', version: revision }).snapshot);
        const task = v.tasks.get(check);
        const expected = revision < 4 ? '未通过' : '结果待核';
        assert.equal(v.result(task), expected, String(absent));
        const ready = releaseReadiness(v, 'R-104', 'PH-104-5');
        assert.equal(ready.passed, 1);
        assert.equal(ready.blockers.find(item => item.task.id === check).outcome, expected);
        if (revision === 4) {
          assert.equal(v.testRuns.get(check).length, 4);
          const mark = focusSpotlight(v, v.phases.get(task.phaseId), task);
          assert.match(mark.reason, /环境或版本缺失/);
          assert.doesNotMatch(mark.reason, /同一时刻/);
        }
      }
    } finally { runtime.close(); }
  }
});

test('R-104 repair and retest preserve earlier runs, scope, readable evidence and the revocation fence', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'worknerve-nextgen-retest-'));
  const databasePath = join(dir, 'retest.sqlite');
  let runtime = createNextGenWorkspaceRuntime({ databasePath });
  t.after(() => {
    runtime.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 4 });
  });
  const ingest = raw => runtime.ingest(raw, { expectedEpoch: runtime.meta().epoch });
  const read = version => runtime.query('A', { kind: 'workspace', version }).snapshot;
  for (const revision of [1, 2]) assert.equal((await ingest(buildBuiltinNextGenRevision(revision))).version, revision);
  const original = read(2);
  const view = runtime.openView('A');
  const events = [];
  view.observe({ kind: 'workspace' }, { onEvent: event => events.push(event) });
  const invalid = structuredClone(buildBuiltinNextGenRevision(3));
  invalid.evidence.find(e => e.id === 'EVD-104-REPAIR').taskId = check;
  assert.equal((await ingest(invalid)).status, 'invalid');
  assert.equal(read().digest, original.digest);
  assert.equal(events.length, 1);

  assert.equal((await ingest(buildBuiltinNextGenRevision(3))).version, 3);
  const handoff = project(read(3));
  assert.equal(handoff.result(handoff.tasks.get(check)), '未通过');
  assert.equal(handoff.testRuns.get(check).length, 3);
  assert.equal(handoff.taskHistory.get(check).at(-1).id, repair);
  assert.equal(handoff.taskHistory.get(mapping).at(-1).id, delivery);
  assert.ok(handoff.prerequisites.get(check).has(mapping));
  assert.ok(handoff.tasks.get(mapping).relatedDocumentIds.includes('DOC-104-DESIGN'));
  assert.deepEqual(handoff.documents.get('DOC-104-REPAIR').links.toSorted(), [mapping, check]);
  assert.ok(!handoff.documents.has('DOC-104-RETEST'));
  assert.equal(handoff.evidence.get('EVD-104-REPAIR').taskId, mapping);
  assert.deepEqual(handoff.tasks.get(mapping).ownerIds, ['P-XU']);

  const change = 'DOC-104-MAPPING-CHANGE', review = 'REVIEW-T-104-3-3-2026-12-16';
  const selfCheck = 'SELF-CHECK-T-104-3-3-2026-12-16';
  assert.ok(!original.documents.some(d => d.id === change));
  assert.deepEqual(handoff.taskHistory.get(mapping).slice(-3).map(e => e.id), [selfCheck, review, delivery]);
  const revision = handoff.documents.get(change);
  assert.ok(handoff.tasks.get(mapping).relatedDocumentIds.includes(change));
  assert.deepEqual(revision.links, [mapping]);
  assert.match(revision.text, /合成演练[\s\S]*许澄[\s\S]*再次试跑新增 0 条[\s\S]*赵清[\s\S]*缺失原因仍待核实/);
  assert.equal(handoff.evidence.get('EVD-104-MAPPING-REVIEW').taskId, mapping);
  const audit = view.query({ kind: 'neighborhood', objectId: change, depth: 1 });
  for (const id of [failed, mapping, 'DOC-104-DESIGN', selfCheck, review, delivery]) {
    assert.ok(audit.objects.some(o => o.id === id), id);
  }
  for (const [person, event] of [['P-XU', selfCheck], ['P-ZHAO', review]]) {
    assert.ok(handoff.edges(event).some(e => e.from === person && e.to === event && e.kind === 'participatesIn'));
  }

  assert.equal((await ingest(buildBuiltinNextGenRevision(4))).version, 4);
  assert.equal((await ingest(buildBuiltinNextGenRevision(4))).replayed, true);
  assert.deepEqual(events.map(e => [e.type, e.snapshot?.sourceRevision ?? e.version]),
    [['snapshot', 2], ['invalidate', 3], ['snapshot', 3], ['invalidate', 4], ['snapshot', 4]]);
  const current = project(events.at(-1).snapshot);
  assert.deepEqual(current.documents.get(change), revision);
  assert.deepEqual(current.taskHistory.get(mapping), handoff.taskHistory.get(mapping));
  assert.deepEqual(current.evidence.get('EVD-104-MAPPING-REVIEW'), handoff.evidence.get('EVD-104-MAPPING-REVIEW'));
  assert.deepEqual(current.testRuns.get(check).map(e => e.id), [passed, ...handoff.testRuns.get(check).map(e => e.id)]);
  assert.deepEqual(current.testScopes.get(check).map(s => [s.environment, s.version, s.outcome]), [
    ['staging', 'migration-2026.12.16', '通过'],
    ['staging', 'migration-2026.12.15', '未通过'],
    ['staging', 'migration-2026.12.14', '未通过']
  ]);
  assert.notEqual(current.result(current.tasks.get(check)), '通过');
  assert.equal(current.tasks.get('T-104-4-2').state, 'blocked');
  assert.equal(current.tasks.get('T-104-5-3').state, 'blocked');
  assert.equal(current.activity.get('ACT-104-2').status, 'pending-confirmation');
  assert.deepEqual(read(2), original);
  assert.equal(read(3).events.some(e => e.id === passed), false);
  const at = id => Date.parse(current.events.get(id).at);
  assert.ok(at(failed) < at(selfCheck) && at(selfCheck) < at(review) && at(review) < at(delivery) && at(delivery) < at(repair) && at(repair) < at(passed));
  for (const revision of [3, 4]) {
    const snapshot = read(revision);
    const instants = [...snapshot.events.map(e => e.at), ...snapshot.documents.map(d => d.updatedAt),
      ...snapshot.evidence.map(e => e.observedAt)];
    assert.ok(instants.filter(Boolean).every(instant => Date.parse(instant) <= Date.parse(snapshot.observedAt)));
  }

  runtime.revoke('A');
  assert.equal(events.at(-1).reason, 'revoked');
  assert.equal(runtime.query('A', { kind: 'workspace', version: 3 }).reason, 'revoked');
  assert.equal(runtime.query('A', { kind: 'neighborhood', objectId: passed }).reason, 'revoked');
  runtime.grant('A');
  assert.equal(view.query({ kind: 'workspace' }).status, 'unavailable');
  runtime.close();
  runtime = createNextGenWorkspaceRuntime({ databasePath });
  const scoped = runtime.query('A', { kind: 'requirement', requirementId: 'R-104' });
  assert.equal(scoped.version, 4);
  for (const id of [change, 'DOC-104-REPAIR', 'DOC-104-RETEST']) {
    const document = scoped.related.documents.find(d => d.id === id);
    assert.match(document.text, /M-17/);
    assert.equal(document.text, current.documents.get(id).text);
    for (const task of document.links) assert.ok(current.tasks.get(task).relatedDocumentIds.includes(id));
  }
  const neighborhood = runtime.query('A', { kind: 'neighborhood', objectId: passed, depth: 2 });
  for (const id of [check, failed, repair, delivery, mapping, 'DOC-104-RETEST', 'DOC-104-REPAIR', 'EVD-104-RETEST']) {
    assert.ok(neighborhood.objects.some(o => o.id === id), id);
  }
  assert.deepEqual(read(2), original);
});
