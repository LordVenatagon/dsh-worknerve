import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { buildBuiltinNextGenRevision, createNextGenWorkspaceRuntime } from '@worknerve/dsh-plugin/backend';
import { cedarBaseline } from '../../packages/dsh-plugin/src/backend/nextgen-synthetic.ts';
import { verificationTrial } from '../../packages/dsh-plugin/src/backend/verification-trial.ts';
import { project } from '../../packages/dsh-plugin/src/client/workspace/domain/data.ts';
import { collectReadings } from '../../packages/dsh-plugin/src/client/workspace/domain/signals.ts';

const requirementId = 'R-101', phaseId = 'PH-101-3', taskId = 'T-101-3-1';
const target = { kind: 'task', requirementId, id: taskId };
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'worknerve-verification-'));
  const open = () => createNextGenWorkspaceRuntime({ databasePath: join(dir, 'trial.sqlite') });
  let runtime = open();
  t.after(() => { runtime.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); });
  return {
    get runtime() { return runtime; },
    restart() { runtime.close(); runtime = open(); },
    read: version => runtime.query('A', { kind: 'workspace', version }).snapshot,
    check() {
      const branch = runtime.query('A', { kind: 'requirement', requirementId });
      const task = runtime.query('A', { kind: 'task', taskId });
      assert.equal(branch.requirement.lifecycle, 'active');
      assert.deepEqual(branch.verification, this.read().verification);
      assert.deepEqual(task.check, branch.verification.checks[0]);
      const input = task.prerequisites.find(p => p.taskId === 'T-101-4-1' && p.targetId === taskId);
      return [task.check.result, input.status, branch.verification.releases[0].passed, task.check.scopes.length];
    }
  };
}

function bind(runtime, target) {
  const session = runtime.openSession({ namespace: 'trial', workspaceId: 'demo', sessionId: target.id, createdAt: 1 });
  const version = runtime.meta().version;
  assert.equal(session.mutate({ action: 'focus', requestId: 'bind', target, revision: 0, version }).revision, 1);
  return session;
}

test('R-101: only the same source, phase, target, environment and version can recover a failure', async t => {
  const fail = { id: 'A', type: 'test-failed', at: '2026-12-08T10:30:00+08:00', label: 'same name',
    objectId: taskId, requirementId, source: 'pipeline-a', version: 'K1', environment: 'staging' };
  const pass = { ...fail, id: 'B', type: 'test-passed', at: '2026-12-08T10:45:00+08:00' };
  const split = ['mixed', 'unresolved', 0, 2], recovered = ['passed', 'finished', 1, 1];
  const ambiguous = ['unresolved', 'unresolved', 0, 1];
  for (const [both, second, expected] of [
    [{}, {}, recovered], [{}, { source: 'pipeline-b' }, split], [{}, { version: 'K2' }, split],
    [{}, { environment: 'prod' }, split], [{ targetId: 'service' }, { targetId: 'web' }, split],
    [{}, { targetId: taskId }, split], [{ targetId: 'service' }, {}, recovered],
    [{ version: undefined }, {}, ambiguous], [{ environment: undefined }, {}, ambiguous],
    [{}, { at: '2026-12-08T02:30:00Z' }, ambiguous]
  ]) {
    const env = setup(t);
    const data = cedarBaseline('zhou');
    data.requirements[0].phases[2].tasks[0].state = 'done';
    data.events.push({ ...fail, ...both }, { ...pass, ...both, ...second });
    assert.equal((await env.runtime.ingest(data)).version, 1);
    data.events.reverse();
    assert.equal((await env.runtime.ingest(data)).replayed, true);
    env.restart();
    assert.deepEqual(env.check(), expected);
    const view = project(env.read());
    assert.equal(collectReadings(view).byKey.get('event/B').title, expected === recovered ? '复测通过' : '测试通过');
    assert.equal(view.testRuns.get(taskId).length, 2);
  }
});

test('independent test feeds share native numbers but preserve receipts, current authority and recovery history', async t => {
  const env = setup(t);
  const apply = revision => env.runtime.ingest(verificationTrial(revision));
  assert.equal((await apply(1)).status, 'ok');
  const frames = [], view = env.runtime.openView('A');
  view.observe({ kind: 'workspace' }, { onEvent: frame => frames.push(frame) });
  const bound = bind(env.runtime, target);
  const turn = n => bound.begin(n, n, 1, '2026-12-20T10:00:00Z');
  assert.deepEqual(env.check(), ['failed', 'failed', 0, 1]);
  const started = turn(1);
  assert.equal(started.context().verification.items[0].scope.lastFailure, '51');
  started.end('completed');
  assert.deepEqual(env.check(), ['failed', 'failed', 0, 1]);

  assert.equal((await apply(2)).version, 2);
  assert.equal((await apply(2)).replayed, true);
  assert.deepEqual(env.check(), ['mixed', 'unresolved', 0, 3]);
  const mixed = env.read();
  const attempts = mixed.events.filter(e => e.attemptId === '51');
  assert.equal(new Set(attempts.map(e => e.id)).size, 3);
  assert.deepEqual(attempts.map(e => [e.source, e.targetId]).sort(), [
    ['pipeline-a', 'rollback'], ['pipeline-a', 'signature'], ['pipeline-b', 'rollback']
  ]);
  const active = turn(2);
  assert.equal(active.context().verification.passed, 0);
  assert.equal((await apply(3)).version, 3);
  assert.equal(active.read(2), false);
  assert.deepEqual(env.check(), ['unresolved', 'unresolved', 0, 3]);
  assert.deepEqual(env.read().unread, mixed.unread);
  assert.equal(active.context().verification.items[0].scope.reason, 'disconnected');
  assert.equal(active.context().verification.items[0].scope.lastFailure, '51');
  assert.equal(active.context().verification.items.find(i => i.scope.source === 'pipeline-b').scope.outcome, 'passed');
  assert.equal((await apply(4)).version, 4);
  assert.deepEqual(env.check(), ['passed', 'finished', 1, 3]);
  assert.deepEqual(frames.filter(f => f.type === 'snapshot').map(f => f.snapshot.version), [1, 2, 3, 4]);
  assert.equal((await apply(1)).replayed, true);
  assert.equal(env.read().version, 4);
  const restored = active.context().verification.items[0].scope;
  assert.deepEqual([restored.source, restored.targetId, restored.attempt, restored.lastFailure, restored.recovered],
    ['pipeline-a', 'rollback', '52', '51', true]);
  env.restart();
  assert.equal(active.context(), undefined);
  assert.deepEqual(env.check(), ['passed', 'finished', 1, 3]);
  assert.deepEqual(env.read(2).verification, mixed.verification);
  const scope = env.read().verification.checks[0].scopes.find(s => s.recoveredBy);
  assert.deepEqual(scope.runIds, [scope.recoveredBy, scope.lastFailureId]);
  const history = env.runtime.query('A', { kind: 'task', taskId }).events.filter(e => e.targetId === 'rollback' && e.source === 'pipeline-a');
  assert.deepEqual(history.map(e => [e.id, e.type]), [[scope.lastFailureId, 'test-failed'], [scope.recoveredBy, 'test-passed']]);
  const old = env.runtime.openView('A');
  const resumed = env.runtime.openSession({ namespace: 'trial', workspaceId: 'demo', sessionId: taskId, createdAt: 1 });
  const late = resumed.begin(3, 3, 1, '2026-12-20T10:01:00Z');
  assert.equal(late.context().verification.passed, 1);
  env.runtime.revoke('A');
  assert.equal(late.context(), undefined);
  assert.equal(old.query({ kind: 'workspace', version: 2 }).status, 'unavailable');
  assert.equal((await apply(4)).status, 'unavailable');
  env.runtime.grant('A');
  assert.equal(resumed.page(), undefined);
  assert.equal(old.query({ kind: 'task', taskId }).status, 'unavailable');
});

test('unbound phase, invalid coverage and duplicate attempts cannot forge recovery', async t => {
  const env = setup(t);
  await env.runtime.ingest(verificationTrial(2));
  for (const edit of [
    raw => { raw.events.at(-1).phaseId = 'PH-101-2'; },
    raw => { raw.events.at(-1).attemptId = 51; },
    raw => { raw.events.at(-1).targetId = ' '; },
    raw => { raw.testSources[0].observedAt = '2026-12-15T01:00:00Z'; },
    raw => { raw.testSources.push(raw.testSources[0]); },
    raw => { raw.events.push({ ...raw.events.find(e => e.attemptId), id: 'changed', type: 'test-passed' }); }
  ]) {
    const raw = verificationTrial(3);
    edit(raw);
    assert.equal((await env.runtime.ingest(raw)).status, 'invalid');
    assert.equal(env.read().sourceRevision, 2);
  }
  for (const edit of [
    raw => { raw.events = raw.events.filter(e => e.type !== 'test-failed'); },
    raw => { raw.events.find(e => e.type === 'test-failed').type = 'test-passed'; },
    raw => { delete raw.testSources; }
  ]) {
    const raw = verificationTrial(3);
    edit(raw);
    assert.equal((await env.runtime.ingest(raw)).status, 'conflict');
    assert.deepEqual(env.check(), ['mixed', 'unresolved', 0, 3]);
  }
});

test('old and optional test identities retain the accepted failure across updates and restarts', async t => {
  for (const [directory, omit] of [
    [true, ['attemptId']], [true, ['attemptId', 'phaseId']], [true, ['attemptId', 'phaseId', 'targetId']],
    [false, []], [false, ['attemptId']], [false, ['attemptId', 'phaseId', 'targetId']]
  ]) {
    const env = setup(t);
    const revision = n => {
      const raw = verificationTrial(n);
      if (!directory) delete raw.testSources;
      raw.events = raw.events.filter(e => e.targetId !== 'signature');
      for (const e of raw.events) if (e.targetId) {
        e.id = e.source + '-' + e.attemptId;
        for (const field of omit) delete e[field];
      }
      return raw;
    };
    assert.equal((await env.runtime.ingest(revision(1))).status, 'ok');
    const reject = async raw => assert.equal((await env.runtime.ingest(raw)).status, 'conflict');
    const missing = revision(2);
    missing.events = missing.events.filter(e => e.id !== 'pipeline-a-51');
    await reject(missing);
    if (directory) {
      missing.testSources[0] = { ...revision(1).testSources[0], state: 'disconnected' };
      await reject(missing);
    }
    for (const change of [{ type: 'test-passed' }, { at: '2026-12-15T10:28:00+08:00' },
      { source: 'pipeline-b', attemptId: undefined }, { environment: 'prod' }, { version: 'K2' }, { targetId: 'other' }]) {
      const rewritten = revision(2);
      Object.assign(rewritten.events.find(e => e.id === 'pipeline-a-51'), change);
      await reject(rewritten);
    }
    const moved = JSON.parse(JSON.stringify(revision(4), (_, value) => value === phaseId ? phaseId + '-redo' : value));
    await reject(moved);
    env.restart();
    assert.deepEqual(env.check(), ['failed', 'failed', 0, 1]);
    const mixed = revision(2);
    mixed.events.find(e => e.id === 'pipeline-a-51').label = '更正显示名称';
    assert.equal((await env.runtime.ingest(mixed)).version, 2);
    assert.deepEqual(env.check(), ['mixed', 'unresolved', 0, 2]);
    const recovered = revision(4);
    recovered.testSources = verificationTrial(4).testSources;
    const old = recovered.events.find(e => e.id === 'pipeline-a-51');
    old.phaseId = phaseId;
    if (old.targetId) old.attemptId = '51';
    assert.equal((await env.runtime.ingest(recovered)).version, 3);
    env.restart();
    assert.deepEqual(env.check(), ['passed', 'finished', 1, 2]);
    assert.equal(env.read(1).verification.checks[0].result, 'failed');
    const recovery = env.read().verification.checks[0].scopes.find(s => s.recoveredBy);
    assert.deepEqual(recovery.runIds, ['pipeline-a-52', 'pipeline-a-51']);
  }
});

test('long histories and many targets preserve full test counts in a bounded native summary', async t => {
  const env = setup(t);
  const raw = structuredClone(buildBuiltinNextGenRevision(1));
  const failure = raw.events.find(e => e.id === 'CHECK-T-104-4-4-failed');
  for (let i = 0; i < 96; i++) raw.events.push({ ...failure, id: 'older-' + i,
    at: new Date(Date.parse(failure.at) - (1 + i) * 1000).toISOString() });
  assert.equal((await env.runtime.ingest(raw)).status, 'ok');
  for (const [kind, id, total, passed] of [['requirement', 'R-104', 4, 1], ['phase', 'PH-104-4', 4, 1], ['task', 'T-104-4-4', 1, 0]]) {
    const session = bind(env.runtime, { kind, id, requirementId: 'R-104' });
    const summary = session.begin(1, 1, 1, '2026-12-20T10:00:00Z').context();
    assert.ok(Buffer.byteLength(JSON.stringify(summary)) <= 2048);
    assert.equal(summary.verification.total, total);
    assert.equal(summary.verification.passed, passed);
    assert.equal(summary.verification.items[0].scope.outcome, 'failed');
    assert.ok(!JSON.stringify(summary).includes('runIds'));
  }
  raw.sourceRevision++;
  for (let i = 0; i < 50; i++) raw.events.push({ ...failure, source: '独立检查-' + i, id: 'extra-' + i, type: 'test-passed' });
  assert.equal((await env.runtime.ingest(raw)).status, 'ok');
  const session = bind(env.runtime, { kind: 'task', id: 'T-104-5-1', requirementId: 'R-104' });
  const summary = session.begin(1, 1, 1, '2026-12-20T10:00:00Z').context();
  assert.ok(Buffer.byteLength(JSON.stringify(summary)) <= 2048);
  assert.ok(summary.verification.omitted > 0);
  assert.equal(summary.verification.items[0].scope.outcome, 'failed');
  assert.equal(summary.verification.passed, 1);
});
