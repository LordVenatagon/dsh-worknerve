import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { buildBuiltinNextGenRevision, createNextGenWorkspaceRuntime } from '@worknerve/dsh-plugin/backend';
import { taskTrial } from '../../packages/dsh-plugin/src/backend/task-trial.ts';

const address = { namespace: 'demo', workspaceId: 'workspace', sessionId: 'release', createdAt: 12 };
const at = '2026-12-20T10:00:00Z';
const target = row => ({ kind: 'task', requirementId: 'R-101', id: row.id });
function environment(t) {
  const dir = mkdtempSync(join(tmpdir(), 'worknerve-tasks-'));
  const databasePath = join(dir, 'workspace.sqlite');
  const ports = { harbour: taskTrial.harbour, meadow: taskTrial.meadow };
  const open = () => createNextGenWorkspaceRuntime({ databasePath, taskReaders: {
    harbour: v => ports.harbour(v), meadow: v => ports.meadow(v)
  } });
  let runtime = open();
  t.after(() => { runtime.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 4 }); });
  const inspect = fn => {
    const db = new DatabaseSync(databasePath);
    try { return fn(db); } finally { db.close(); }
  };
  return {
    ports, inspect,
    get runtime() { return runtime; },
    session: () => runtime.openSession(address),
    apply: v => runtime.ingest(buildBuiltinNextGenRevision(v)),
    restart() {
      runtime.close();
      assert.throws(() => createNextGenWorkspaceRuntime({ databasePath }), /another profile/);
      runtime = open();
    },
    current() {
      const branch = runtime.query('A', { kind: 'requirement', requirementId: 'R-101' });
      const rows = branch.requirement.phases.flatMap(p => p.tasks.filter(t => t.reference));
      const snapshot = runtime.query('A', { kind: 'workspace' }).snapshot;
      assert.deepEqual(snapshot.requirements.find(r => r.id === 'R-101').phases.flatMap(p => p.tasks.filter(t => t.reference)), rows);
      assert.doesNotMatch(JSON.stringify(rows), /sourceKey|incarnation|release-1|synthetic-harbour/);
      return rows;
    }
  };
}

test('Equal task numbers use independent source identities and assignment histories in both directions', async t => {
  const env = environment(t);
  assert.equal((await env.apply(1)).status, 'ok');
  assert.equal((await env.apply(1)).replayed, true);
  const rows = env.current();
  const a = target(rows.find(r => r.reference.source === '星港'));
  const b = target(rows.find(r => r.reference.source === '青禾'));
  assert.notEqual(a.id, b.id);
  assert.deepEqual(rows.map(t => t.reference.number), ['TASK-209', 'TASK-209']);
  const s = env.session();
  assert.equal(s.page({ ...a, id: 'TASK-209' }), undefined);
  assert.ok(s.mutate({ version: 1, revision: 0, target: a, action: 'focus', requestId: 'a' }));
  assert.ok(s.mutate({ version: 1, revision: 1, target: b, action: 'attach', requestId: 'b' }));
  const first = s.begin(1, 1, 2, at);
  assert.equal(first.context().target.reference.source, '星港');
  assert.ok(first.read(1));
  assert.ok(first.end('completed'));
  assert.equal((await env.apply(2)).status, 'ok');
  assert.equal(s.admission(), undefined);
  assert.equal(s.begin(2, 2, 2, at), undefined);
  assert.equal(s.page(a), undefined);
  assert.equal(s.page(b).target.title, '核对交付边界');
  assert.deepEqual(s.page(b).related[0].activities, []);
  assert.ok(s.mutate({ version: 2, revision: 2, target: b, action: 'focus', requestId: 'c' }));
  const second = s.begin(3, 3, 3, at);
  assert.equal(second.context().target.reference.source, '青禾');
  assert.equal((await env.apply(3)).status, 'ok');
  assert.equal(second.read(3), false);
  env.restart();
  const restored = env.session();
  assert.deepEqual(restored.page(a).related[0].activities.map(i => i.turn), [1]);
  assert.equal(restored.page(b), undefined);
  const c = target(env.current().find(r => r.reference.source === '青禾'));
  assert.notEqual(b.id, c.id);
  assert.deepEqual(restored.page(c).related, []);
  assert.equal(restored.begin(4, 4, 3, at), undefined);
  assert.ok(restored.mutate({ version: 3, revision: 3, target: c, action: 'focus', requestId: 'd' }));
  const running = restored.begin(5, 5, 4, at);
  assert.equal(running.context().target.id, c.id);
  assert.equal((await env.apply(4)).status, 'ok');
  assert.equal(running.context(), undefined);
  assert.deepEqual(restored.page(c).related, []);
  assert.deepEqual(restored.page().links, []);
  assert.equal(restored.page(a), undefined);
  assert.equal(env.current()[0].id, c.id);
  assert.ok(restored.mutate({ version: 4, revision: 4, target: c, action: 'focus', requestId: 'e' }));
  assert.deepEqual(restored.page(c).related[0].activities, []);
  const fifth = { ...buildBuiltinNextGenRevision(4), sourceRevision: 5 };
  const old = taskTrial.harbour(3).items[0];
  env.ports.harbour = () => ({ revision: 85, items: [old] });
  env.ports.meadow = () => taskTrial.meadow(4);
  assert.equal((await env.runtime.ingest(fifth)).status, 'unavailable', 'a withdrawn relationship is terminal');
  assert.equal(restored.page(a), undefined);
  env.inspect(db => {
    assert.equal(db.prepare('SELECT count(*) AS n FROM nextgen_task_identity').get().n, 3);
    assert.equal(db.prepare('SELECT count(*) AS n FROM nextgen_task_assignment WHERE withdrawn IS NULL').get().n, 1);
    assert.deepEqual(db.prepare('SELECT max(revision) n FROM nextgen_task_read GROUP BY unit ORDER BY n').all().map(r => r.n), [16, 84]);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  });
  env.ports.harbour = () => ({ revision: 85, items: [{ ...old, relation: 'new-release' }] });
  assert.equal((await env.runtime.ingest(fifth)).status, 'ok');
  assert.deepEqual(restored.page(a).related, []);
  assert.deepEqual(restored.page().links.map(l => l.id), [c.id]);
});

test('Pinned readers reject mixed, unproven and conflicting evidence atomically, including stale incarnations', async t => {
  const env = environment(t);
  const a = taskTrial.harbour(1), b = taskTrial.meadow(1);
  const item = b.items[0];
  assert.equal((await env.apply(1)).status, 'ok');
  const old = target(env.current().find(t => t.reference.source === '青禾'));
  const session = env.session();
  assert.ok(session.mutate({ version: 1, revision: 0, target: old, action: 'focus', requestId: 'focus' }));
  const pending = session.admission();
  const before = env.runtime.meta();
  for (const page of [
    { ...b, sourceInstanceId: 'synthetic-harbour' },
    { ...b, items: [{ ...item, subject: 'B' }] },
    { ...b, items: [{ ...item, incarnation: '' }] },
    { ...b, items: [{ ...item, phase: 'PH-102-1' }] },
    { ...b, items: [item, item] },
    { ...b, items: [{ ...item, title: 'same revision conflict' }] },
    { ...b, revision: 22 }
  ]) {
    env.ports.meadow = () => page;
    assert.notEqual((await env.apply(2)).status, 'ok');
    assert.deepEqual(env.runtime.meta(), before);
    assert.deepEqual(session.admission(), pending);
  }
  const forged = structuredClone(buildBuiltinNextGenRevision(2));
  forged.requirements.find(r => r.id === 'R-101').phases[0].tasks[0].id = old.id;
  assert.notEqual((await env.runtime.ingest(forged)).status, 'ok');
  env.ports.meadow = taskTrial.meadow;
  env.inspect(db => db.exec(`CREATE TRIGGER interrupt_source BEFORE INSERT ON nextgen_snapshot_version
    BEGIN SELECT RAISE(ABORT,'rollback'); END`));
  assert.equal((await env.apply(2)).status, 'unavailable');
  env.inspect(db => {
    assert.equal(db.prepare('SELECT count(*) n FROM nextgen_task_read').get().n, 2);
    db.exec('DROP TRIGGER interrupt_source');
  });
  assert.deepEqual(session.admission(), pending);
  env.ports.harbour = () => a; // Unchanged read while the other unit advances.
  env.ports.meadow = () => ({ revision: b.revision + 1, items: [{ ...item, number: 'TASK-317', title: 'renamed' }] });
  assert.equal((await env.apply(2)).status, 'ok');
  const turn = session.begin(1, 1, pending, at);
  assert.equal(turn.context().target.reference.number, 'TASK-317');
  assert.equal(turn.context().target.id, old.id);
  env.ports.meadow = taskTrial.meadow;
  assert.equal((await env.apply(3)).status, 'ok');
  env.ports.meadow = () => ({ ...b, revision: b.revision + 3 });
  assert.equal((await env.apply(4)).status, 'unavailable');
  assert.equal(session.page(old), undefined);
  assert.equal(turn.context(), undefined);
  assert.equal(env.runtime.meta().version, 3);
});
