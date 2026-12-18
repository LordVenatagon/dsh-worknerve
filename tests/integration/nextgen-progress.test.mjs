import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildBuiltinNextGenRevision, createNextGenWorkspaceRuntime } from '@worknerve/dsh-plugin/backend';
import { activityState, day, project } from '../../packages/dsh-plugin/src/client/workspace/data.ts';
import { buildWorld, projection, unit } from '../../packages/dsh-plugin/src/client/workspace/geometry.ts';
import { completion, phaseWindow, PhaseGesture, releaseReadiness, resolveFocus, schedule, verificationCoverage } from '../../packages/dsh-plugin/src/client/workspace/progress.ts';
import { attention } from '../../packages/dsh-plugin/src/client/workspace/attention.ts';

const data = () => structuredClone(buildBuiltinNextGenRevision(1));
const view = source => project({ ...source, schema: 'worknerve.nextgen.workspace.v1', version: 1, digest: 'observed' });

test('task progress uses only observed events from that task and requirement, with stable event identity', () => {
  const source = data();
  const id = 'T-104-4-4';
  const last = source.events.find(e => e.id === 'CHECK-' + id + '-failed');
  source.events.reverse();
  source.events.push({ ...last, id: 'future', at: '2027-01-01T04:00:00Z', type: 'test-passed' },
    { ...last, id: 'wrong-owner', requirementId: 'R-101', type: 'test-passed' },
    { ...last, id: 'no-time', at: undefined }, { ...last, id: 'no-source', source: undefined });
  const v = view(source);
  const item = v.tasks.get(id);
  const { runs, history, start, end } = schedule(v, item);
  assert.equal(start, day('2026-12-14'));
  assert.equal(end, day('2026-12-16'));
  assert.deepEqual(history.map(e => e.type), ['task-started', 'test-failed', 'repair', 'test-failed', 'repair', 'test-failed']);
  assert.deepEqual(runs.map(e => v.time(e.at)), ['2026-12-16 11:20:00', '2026-12-15 10:05:00', '2026-12-14 15:10:00']);
  assert.equal(item.state, 'done');
  assert.equal(v.result(item), '未通过');
  assert.equal(v.result(v.tasks.get('T-104-4-3')), '通过');
  assert.deepEqual([...v.testScopes.get(id)].map(s => [s.environment, s.version, s.outcome]),
    [['staging', 'migration-2026.12.16', '未通过'], ['staging', 'migration-2026.12.15', '未通过'], ['staging', 'migration-2026.12.14', '未通过']]);
  assert.deepEqual([...v.testScopes.get('T-104-4-3')].map(s => [s.environment, s.version, s.outcome]),
    [['preview', 'v1.4.0', '通过']], 'a repaired retest in the same environment/version supersedes its earlier failure');
  assert.equal(completion(v, v.phases.get(item.phaseId)), '1 / 4 项通过');
  source.events.push({ ...last, id: 'conflicting', type: 'test-passed', at: '2026-12-16T11:20:00+08:00' });
  assert.equal(view(source).result(item), '结果待核', 'a tie across clock offsets is unresolved');
  const mixed = data();
  mixed.events.push({ id: 'PREVIEW-PASS', type: 'test-passed', at: '2026-12-16T04:30:00Z', label: '预发环境复核通过',
    requirementId: 'R-104', objectId: id, source: 'synthetic-ci', environment: 'preview', version: 'migration-2026.12.16' });
  const other = view(mixed), otherItem = other.tasks.get(id);
  const scopes = other.testScopes.get(id);
  assert.ok(scopes.some(s => s.environment === 'preview' && s.outcome === '通过'));
  assert.ok(scopes.some(s => s.environment === 'staging' && s.outcome === '未通过'));
  assert.equal(other.result(otherItem), '结果不一致', 'a pass in preview cannot turn a failed staging version green');
  assert.equal(completion(other, other.phases.get(otherItem.phaseId)), '1 / 4 项通过');
});

test('test environment and version survive the authorized SQLite snapshot and scoped query', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'worknerve-test-scope-'));
  const runtime = createNextGenWorkspaceRuntime({ databasePath: join(directory, 'scope.sqlite') });
  try {
    const first = buildBuiltinNextGenRevision(1);
    assert.equal((await runtime.ingest(first, { expectedEpoch: runtime.meta().epoch })).status, 'ok');
    const read = runtime.query('A', { kind: 'workspace' });
    assert.equal(read.status, 'ok');
    const runs = read.snapshot.events.filter(e => e.objectId === 'T-104-4-4' && e.type.startsWith('test-'));
    assert.deepEqual(runs.map(e => [e.at, e.environment, e.version]).sort(), [
      ['2026-12-14T07:10:00Z', 'staging', 'migration-2026.12.14'],
      ['2026-12-15T02:05:00Z', 'staging', 'migration-2026.12.15'],
      ['2026-12-16T03:20:00Z', 'staging', 'migration-2026.12.16']
    ]);
    const smoke = read.snapshot.events.filter(e => e.objectId === 'T-104-4-3' && e.type.startsWith('test-'));
    assert.ok(smoke.length === 2 && smoke.every(e => e.environment === 'preview' && e.version === 'v1.4.0'));
    const scoped = runtime.query('A', { kind: 'requirement', requirementId: 'R-104' });
    assert.equal(scoped.status, 'ok');
    assert.equal(scoped.related.events.find(e => e.id === 'CHECK-T-104-4-4-failed').version, 'migration-2026.12.16');
  } finally {
    runtime.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('phase focus uses the shared date transform without assuming a number of branches or inventing a start', () => {
  const raw = data();
  const p = raw.requirements.find(r => r.id === 'R-104').phases[2];
  const t = { ...p.tasks[3], id: 'no-date', plannedDate: undefined, actualDate: undefined };
  p.tasks.push(t, { ...t, id: 'date-only', plannedDate: '2026-12-15' });
  const v = view(raw);
  const world = buildWorld(v);
  const focus = resolveFocus(world, p.id);
  assert.equal(focus.stage.branches.length, 6);
  assert.equal(schedule(v, p.tasks[0]).start, day('2026-12-08'));
  assert.deepEqual(schedule(v, t).points, []);
  assert.deepEqual(schedule(v, p.tasks[5]).points, [day('2026-12-15')]);
  assert.equal(resolveFocus(world, t.id).stage.id, p.id);
  assert.equal(resolveFocus(world, 'R-104'), undefined);
  assert.equal(resolveFocus(world, 'unknown'), undefined);
  for (const width of [390, 712, 1119, 1520]) {
    const size = { width, height: 720 };
    const lens = phaseWindow(v, size, focus, 1.2);
    const pr = projection(lens, size);
    for (const task of p.tasks) {
      for (const at of schedule(v, task).points) {
        assert.ok(pr.x(at * unit) > 0 && pr.x(at * unit) < width, 'dated branch in view');
      }
    }
    assert.equal(pr.x(focus.stage.x), pr.x(day(p.plannedDate) * unit));
  }
});

test('the release decision depends on every verification item and review follows that decision', () => {
  const v = view(data());
  const decision = v.tasks.get('T-104-5-1'), review = v.tasks.get('T-104-5-2');
  assert.deepEqual([...v.prerequisites.get(decision.id)].sort(), ['T-104-4-1', 'T-104-4-2', 'T-104-4-3', 'T-104-4-4']);
  assert.ok(v.dependents.get('T-104-4-4').has(decision.id));
  assert.deepEqual(['T-104-4-1', 'T-104-4-2', 'T-104-4-3', 'T-104-4-4'].map(id => v.result(v.tasks.get(id))),
    ['进行中', '受阻', '通过', '未通过']);
  const rollbackCheck = v.tasks.get('T-104-5-3');
  assert.equal(rollbackCheck.state, 'blocked');
  assert.deepEqual([...v.prerequisites.get(rollbackCheck.id)], ['T-104-4-2']);
  assert.deepEqual([...v.prerequisites.get(review.id)].sort(), [decision.id, rollbackCheck.id]);
  const operations = v.tasks.get('T-104-6-1');
  assert.ok(v.prerequisites.get(operations.id).has(review.id), 'operations and review follow the final release review');
  assert.ok(v.dependents.get(review.id).has(operations.id));
  const rollbackReason = v.taskHistory.get(rollbackCheck.id).find(e => e.type === 'blocked');
  assert.ok(rollbackReason);
  assert.match(rollbackReason.label, /回退演练完成快照恢复与验证/);
  assert.ok(Date.parse(rollbackReason.at) <= Date.parse(v.snapshot.observedAt));
  const readiness = releaseReadiness(v, 'R-104', 'PH-104-5');
  assert.deepEqual([readiness.total, readiness.passed, readiness.failed, readiness.blocked, readiness.active, readiness.pending],
    [4, 1, 1, 1, 1, 0]);
  assert.deepEqual(readiness.blockers.map(b => [b.task.id, b.outcome]),
    [['T-104-4-1', '进行中'], ['T-104-4-2', '受阻'], ['T-104-4-4', '未通过']]);
  assert.equal(readiness.phaseId, 'PH-104-4');
  assert.equal(releaseReadiness(v, 'R-104', 'PH-104-4'), undefined, 'a test phase is not a release gate');
  const coverage = verificationCoverage(v, 'R-104', 'PH-104-4');
  assert.deepEqual([coverage.total, coverage.passed, coverage.failed, coverage.blocked, coverage.active, coverage.pending],
    [4, 1, 1, 1, 1, 0]);
  assert.equal(coverage.passed + coverage.failed, 2, 'two items have observed conclusions; blocked/active items do not count as covered');
  assert.equal(verificationCoverage(v, 'R-104', 'PH-104-5'), undefined, 'a release phase is not the verification map');
  assert.equal(verificationCoverage(v, 'R-101', 'PH-101-2'), undefined, 'a development phase is not the verification map');
  const releaseDoc = v.documents.get('DOC-104-RELEASE');
  assert.ok(releaseDoc, 'release decision carries its readable checklist and rollback runbook');
  assert.match(releaseDoc.text, /进入发布前应逐项核实/);
  assert.match(releaseDoc.text, /异常回滚步骤/);
  assert.match(releaseDoc.text, /不替代测试通过、人工确认或正式发布决定/);
  assert.ok(Date.parse(releaseDoc.updatedAt) <= Date.parse(v.snapshot.observedAt));
  assert.ok(v.tasks.get('T-104-5-1').relatedDocumentIds.includes('DOC-104-RELEASE'));
  assert.ok(v.tasks.get('T-104-5-2').relatedDocumentIds.includes('DOC-104-RELEASE'));
  assert.ok(v.tasks.get('T-104-5-3').relatedDocumentIds.includes('DOC-104-RELEASE'));
  assert.ok(releaseDoc.links.includes('T-104-5-3'));
  assert.equal(readiness.passed, 1, 'a written checklist does not turn unmet conditions into passes');
  const rollbackHit = v.search('异常回滚步骤').find(p => p.kind === 'document' && p.id === 'DOC-104-RELEASE');
  assert.ok(rollbackHit, 'readable document body is searchable');
  assert.match(rollbackHit.snippet, /异常回滚步骤/, 'a body-only hit explains itself with a surrounding snippet');
  const designHit = v.search('联合业务键').find(p => p.kind === 'document' && p.id === 'DOC-104-DESIGN');
  assert.ok(designHit);
  assert.match(designHit.snippet, /联合业务键/);
  const repaired = data();
  const testIds = ['T-104-4-1', 'T-104-4-2', 'T-104-4-3', 'T-104-4-4'];
  repaired.events = repaired.events.filter(e => !(testIds.includes(e.objectId) && (e.type === 'test-passed' || e.type === 'test-failed')));
  for (const item of repaired.requirements.find(r => r.id === 'R-104').phases[3].tasks) item.state = 'done';
  for (const id of testIds) repaired.events.push({
    id: 'GREEN-' + id, type: 'test-passed', at: '2026-12-16T04:00:00Z', label: '复测通过', requirementId: 'R-104',
    objectId: id, source: 'synthetic-ci', environment: 'staging', version: 'migration-2026.12.17' });
  const green = releaseReadiness(view(repaired), 'R-104', 'PH-104-5');
  assert.deepEqual([green.total, green.passed, green.failed, green.blocked, green.active, green.pending, green.blockers.length],
    [4, 4, 0, 0, 0, 0, 0], 'readiness comes only from observed latest per-scope results');
});

test('an Agent failure analysis stays advisory on the failed test item and leaves its result unchanged', () => {
  const v = view(data());
  const item = v.tasks.get('T-104-4-4');
  const analysis = v.activity.get('ACT-104-2');
  assert.ok(analysis);
  assert.equal(analysis.requirementId, 'R-104');
  assert.equal(analysis.objectId, item.id);
  assert.equal(analysis.status, 'pending-confirmation');
  assert.match(analysis.summary, /待验证的根因假设/);
  assert.match(analysis.summary, /需人工确认/);
  assert.ok(item.agentActivityIds.includes('ACT-104-2'));
  assert.ok(Date.parse(analysis.at) <= Date.parse(v.snapshot.observedAt));
  assert.equal(item.state, 'done');
  assert.equal(v.result(item), '未通过');
  assert.equal(v.result(v.tasks.get('T-104-4-3')), '通过');
  assert.equal(completion(v, v.phases.get(item.phaseId)), '1 / 4 项通过', 'Agent output never counts as a passed test');
  assert.equal(activityState[analysis.status], '待确认');
  assert.ok(!attention(v).marks.get('R-104')?.reason.includes('ACT-104-2'), 'an unconfirmed Agent result never becomes a material recommendation');
  assert.ok(v.search('待确认').some(p => p.kind === 'activity' && p.id === 'ACT-104-2'), 'the formal result status is searchable');
  assert.ok(v.search('pending-confirmation').some(p => p.kind === 'activity' && p.id === 'ACT-104-2'));
});

test('R-101 design stage shows parallel design branches sharing the design document', () => {
  const v = view(data());
  const design = v.phases.get('PH-101-1');
  assert.deepEqual(design.tasks.map(t => t.id), ['T-101-1-1', 'T-101-1-2']);
  const review = v.tasks.get('T-101-1-2');
  assert.equal(review.title, 'Design · 评审回退演练分组');
  assert.equal(review.state, 'done');
  assert.deepEqual(review.ownerIds, ['P-CHEN']);
  assert.ok(review.relatedDocumentIds.includes('DOC-101-DESIGN'));
  assert.equal(completion(v, design), '2 / 2 项完成');
});

test('one adjacent stage per Shift burst, reversal unwinds the preview, and normal wheel pauses reset it', () => {
  const g = new PhaseGesture();
  assert.equal(g.feed(160, 1000, 0).step, 0);
  assert.equal(g.feed(-160, 1000, 40).progress, 0);
  assert.equal(g.feed(227, 1000, 90).step, 0);
  assert.equal(g.feed(1, 1000, 130).step, 1);
  assert.equal(g.feed(800, 1000, 210).step, 0);
  assert.equal(g.feed(800, 1000, 415).step, 0);
  assert.equal(g.feed(-228, 1000, 665).step, -1);
  g.clear();
  assert.equal(g.feed(140, 390, 670).step, 1);
});
