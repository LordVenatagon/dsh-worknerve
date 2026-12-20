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
function environment(t, readers) {
  const dir = mkdtempSync(join(tmpdir(), 'worknerve-tasks-'));
  const databasePath = join(dir, 'workspace.sqlite');
  const ports = { harbour: taskTrial.harbour, meadow: taskTrial.meadow };
  const open = () => createNextGenWorkspaceRuntime({ databasePath, taskReaders: readers ?? {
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

test('Task checkpoints move independently while the complete requirement basis stays pinned', async t => {
  const samples = { harbour: 1, meadow: 1 };
  const calls = [];
  const reader = name => ({ read({ after }) {
    calls.push([name, after]);
    return taskTrial[name](samples[name]);
  } });
  const env = environment(t, { harbour: reader('harbour'), meadow: reader('meadow') });
  const first = await env.apply(1);
  const view = env.runtime.openView('A');
  const frames = [];
  const sub = view.observe({ kind: 'workspace' }, { onEvent(e) { if (e.type === 'snapshot') frames.push(e.snapshot); } });
  const { events, taskBaseDigest, unread } = frames[0];
  assert.ok(first.token);
  assert.deepEqual(calls.splice(0), [['harbour', undefined], ['meadow', undefined]]);
  const original = target(env.current().find(t => t.reference.source === '青禾'));
  const s = env.session();
  assert.ok(s.mutate({ version: 1, revision: 0, target: original, action: 'focus', requestId: 'choose' }));
  samples.meadow = 2;
  const renamed = await env.runtime.refreshTasks('meadow');
  assert.deepEqual(calls.splice(0), [['meadow', 13]]);
  assert.equal(renamed.sourceRevision, 1);
  assert.equal(renamed.version, 2);
  assert.equal(s.page(original).target.title, '核对交付边界');
  assert.equal(s.page(original).target.reference.revision, 14);
  assert.equal((await env.apply(1)).replayed, true);
  assert.equal((await env.runtime.refreshTasks()).token, renamed.token);
  const forged = structuredClone(buildBuiltinNextGenRevision(1));
  forged.requirements[0].title += 'another portfolio';
  assert.equal((await env.runtime.ingest(forged)).status, 'conflict');
  samples.harbour = 2;
  assert.equal((await env.apply(1)).version, 3);
  assert.equal(env.current().length, 1);
  samples.harbour = 3;
  samples.meadow = 3;
  assert.equal((await env.apply(1)).version, 4);
  assert.equal(s.admission(), undefined);
  samples.harbour = 4;
  samples.meadow = 4;
  assert.equal((await env.apply(1)).version, 5);
  assert.equal(frames.at(-1).taskSources[0].coverage, 'withdrawn');
  assert.deepEqual(frames.map(f => f.taskSources.map(s => s.revision)),
    [[81, 13], [81, 14], [82, 14], [83, 15], [84, 16]]);
  for (const f of frames) {
    assert.equal(f.taskBaseDigest, taskBaseDigest);
    assert.equal(f.sourceRevision, 1);
    assert.deepEqual(f.unread, unread);
    assert.deepEqual(f.events, events);
  }
  sub.cancel();
  env.restart();
  const prior = env.runtime.query('A', { kind: 'workspace', version: 2 }).snapshot;
  assert.deepEqual(prior.taskSources, renamed.taskSources);
  assert.equal((await env.runtime.refreshTasks()).replayed, true);
  assert.equal(env.session().page(original), undefined);
  assert.equal(env.runtime.meta().version, 5);
});

test('An explicit outage retains evidence, independently advances peers, and reconnects at the same revision after restart', async t => {
  const calls = [];
  const source = { harbour: 1, meadow: 1 };
  const reader = name => ({ async read({ after, unavailable }) {
    calls.push([name, after]);
    if (!source[name]) unavailable();
    return taskTrial[name](source[name]);
  } });
  const env = environment(t, { harbour: reader('harbour'), meadow: reader('meadow') });
  await env.apply(1);
  const task = target(env.current().find(t => t.reference.source === '星港'));
  const s = env.session();
  assert.ok(s.mutate({ version: 1, revision: 0, target: task, action: 'focus', requestId: 'choose' }));
  source.harbour = 0;
  source.meadow = 2;
  calls.length = 0;
  const outage = await env.apply(2);
  assert.deepEqual(calls, [['harbour', 81], ['meadow', 13]]);
  assert.equal(outage.version, 2);
  assert.equal(outage.sourceRevision, 2);
  assert.deepEqual(outage.taskSources, [
    { source: '星港', state: 'unavailable', revision: 81, receivedIn: 1, changedIn: 2, coverage: 'observed' },
    { source: '青禾', state: 'current', revision: 14, receivedIn: 2, changedIn: 2, coverage: 'observed' }
  ]);
  assert.equal(s.page().links[0].reference.stale, true);
  assert.equal(env.current().find(t => t.reference.source === '青禾').title, '核对交付边界');
  const read = s.begin(1, 1, s.admission(), at);
  assert.equal(read.context().target.reference.stale, true);
  assert.equal(read.context().state, 'unknown');
  assert.equal(read.context().target.reference.lastState, 'active');
  assert.equal(env.current().find(t => t.reference.source === '星港').state, 'unknown');
  assert.ok(read.read(2) && read.end('completed'));
  assert.equal((await env.runtime.refreshTasks('harbour')).token, outage.token);
  env.restart();
  assert.equal(env.session().page().links[0].reference.stale, true);
  source.harbour = 1;
  const restored = await env.runtime.refreshTasks('harbour');
  assert.equal(restored.version, 3);
  assert.equal(restored.taskSources[0].receivedIn, 1);
  assert.equal(restored.taskSources[0].state, 'current');
  assert.equal(restored.taskSources[0].changedIn, 3);
  assert.equal(env.session().page().links[0].reference.stale, undefined);
  assert.equal(env.session().page().links[0].activities.length, 1);
  assert.equal((await env.runtime.refreshTasks('harbour')).token, restored.token);
  source.harbour = 0;
  assert.equal((await env.runtime.refreshTasks('harbour')).version, 4);
  source.harbour = 1;
  assert.equal((await env.runtime.refreshTasks()).version, 5);
  env.inspect(db => {
    const history = db.prepare('SELECT revision,version FROM nextgen_task_read ORDER BY revision').all();
    assert.deepEqual(history.map(r => [r.revision, r.version]), [[13, 1], [14, 2], [81, 1]]);
    assert.equal(db.prepare('SELECT count(*) n FROM nextgen_receipt').get().n, 5);
  });
});

test('A cold outage has no checkpoint. Bad data, unknown exceptions and cancellations cannot impersonate it', async t => {
  let read = ({ unavailable }) => unavailable();
  let sample = 1;
  const env = environment(t, { harbour: { read: req => read(req) }, meadow: { read: () => taskTrial.meadow(sample) } });
  const first = await env.apply(1);
  assert.deepEqual(first.taskSources[0], { source: '星港', coverage: 'unknown', state: 'unavailable', changedIn: 1 });
  assert.equal(env.current().length, 1);
  sample = 2;
  for (read of [() => ({ state: 'unavailable' }), () => { throw Error('temporary'); },
    () => { throw new DOMException('cancel', 'AbortError'); }, () => ({ ...taskTrial.harbour(1), owner: 'A' })]) {
    assert.equal((await env.runtime.refreshTasks()).status, 'invalid');
    assert.equal(env.runtime.meta().version, 1);
  }
  read = req => { assert.equal(req.after, undefined); return taskTrial.harbour(1); };
  assert.equal((await env.runtime.refreshTasks()).version, 2);
  assert.equal(env.current().length, 2);
});

test('Independent reads can finish in either order. Cancellation, revocation and late replies never publish', async t => {
  let blocked;
  let sample = 1, attempts = 0;
  const env = environment(t, {
    harbour: { read({ signal }) {
      attempts++;
      if (!blocked) return taskTrial.harbour(1);
      blocked.started.resolve(signal);
      return blocked.page.promise;
    } },
    meadow: { read: () => taskTrial.meadow(sample) }
  });
  await env.apply(1);
  const hold = () => blocked = { started: Promise.withResolvers(), page: Promise.withResolvers() };
  const pending = hold();
  const controller = new AbortController();
  const first = env.runtime.refreshTasks('harbour', { signal: controller.signal });
  const reading = await pending.started.promise;
  const second = env.runtime.refreshTasks('harbour');
  const third = env.runtime.refreshTasks('harbour');
  sample = 2;
  assert.equal((await env.runtime.refreshTasks('meadow')).version, 2);
  controller.abort();
  assert.equal((await first).status, 'unavailable');
  assert.equal(reading.aborted, false);
  pending.page.resolve(taskTrial.harbour(2));
  const committed = await Promise.all([second, third]);
  assert.deepEqual(committed.map(r => r.version), [3, 3]);
  assert.equal(committed[0].token, committed[1].token);
  assert.deepEqual(committed.map(r => r.replayed).sort(), [false, true]);
  assert.equal(attempts, 2);
  assert.equal(env.current()[0].title, '核对交付边界');
  const late = hold();
  const operation = env.runtime.refreshTasks('harbour');
  const signal = await late.started.promise;
  const view = env.runtime.openView('A');
  const session = env.session();
  assert.equal(env.runtime.revoke('A').status, 'ok');
  assert.equal((await operation).status, 'unavailable');
  assert.equal(signal.aborted, true);
  late.page.resolve(taskTrial.harbour(3));
  assert.equal(view.query({ kind: 'workspace' }).status, 'unavailable');
  assert.equal(session.page(), undefined);
  env.restart();
  assert.equal((await env.runtime.refreshTasks('harbour')).status, 'unavailable');
  assert.equal(env.runtime.meta().version, 3);
});

for (const harbour of ['offline', 'empty']) {
  test('A shared ' + harbour + ' result cannot suppress the other source in a later joint commit', async t => {
    const started = Promise.withResolvers(), other = Promise.withResolvers();
    const release = Promise.withResolvers(), rename = Promise.withResolvers();
    let active = false, attempts = 0;
    const env = environment(t, {
      harbour: { async read({ unavailable }) {
        if (!active) return taskTrial.harbour(1);
        attempts++;
        started.resolve();
        await release.promise;
        return harbour === 'offline' ? unavailable() : taskTrial.harbour(2);
      } },
      meadow: { read() {
        if (!active) return taskTrial.meadow(1);
        other.resolve();
        return rename.promise;
      } }
    });
    await env.apply(1);
    const selected = target(env.current().find(row => row.reference.source === '青禾'));
    assert.ok(env.session().mutate({ version: 1, revision: 0, target: selected, action: 'focus', requestId: 'task' }));
    active = true;
    const one = env.runtime.refreshTasks('harbour');
    await started.promise;
    const both = env.runtime.refreshTasks();
    await other.promise;
    release.resolve();
    const first = await one;
    assert.equal(first.version, 2);
    assert.equal(attempts, 1);
    rename.resolve(taskTrial.meadow(2));
    const second = await both;
    assert.equal(second.status, 'ok');
    assert.equal(second.version, 3);
    assert.deepEqual(second.taskSources[0], first.taskSources[0]);
    assert.equal(second.taskSources[1].receivedIn, 3);
    assert.equal(second.sourceRevision, 1);
    assert.equal(attempts, 1);
    env.restart();
    assert.equal(env.session().page().links[0].title, '核对交付边界');
    assert.equal((await env.runtime.refreshTasks()).token, second.token);
  });
}

for (const race of ['same', 'conflict', 'ABA', 'cancelled', 'bad phase']) {
  test('A delayed joint read reconciles a matching rename only once — ' + race, async t => {
    const entered = Promise.withResolvers(), delayed = Promise.withResolvers();
    const controller = new AbortController();
    let active = false, mode = 'rename';
    const env = environment(t, {
      harbour: { async read({ unavailable }) {
        if (!active) return taskTrial.harbour(1);
        entered.resolve();
        await delayed.promise;
        if (race !== 'bad phase') return unavailable();
        const page = taskTrial.harbour(3);
        return { revision: 82, items: [{ ...page.items[0], phase: 'PH-102-1' }] };
      } },
      meadow: { read({ unavailable }) {
        if (!active) return taskTrial.meadow(1);
        if (mode === 'down') return unavailable();
        return taskTrial.meadow(mode === 'replacement' ? 3 : 2);
      } }
    });
    await env.apply(1);
    active = true;
    const both = env.runtime.refreshTasks(undefined, { signal: controller.signal });
    await entered.promise;
    const first = await env.runtime.refreshTasks('meadow');
    assert.equal(first.version, 2);
    if (race === 'ABA' || race === 'conflict') {
      mode = race === 'ABA' ? 'down' : 'replacement';
      assert.equal((await env.runtime.refreshTasks('meadow')).version, 3);
      if (race === 'ABA') {
        mode = 'rename';
        assert.equal((await env.runtime.refreshTasks('meadow')).version, 4);
      }
    }
    const prior = env.runtime.meta();
    if (race === 'cancelled') controller.abort();
    delayed.resolve();
    const result = await both;
    if (race === 'same') {
      assert.equal(result.status, 'ok');
      assert.deepEqual(result.taskSources[1], first.taskSources[1]);
      assert.equal(result.taskSources[0].state, 'unavailable');
      assert.equal(result.version, 3);
    } else {
      assert.equal(result.status, race === 'cancelled' ? 'unavailable' : race === 'bad phase' ? 'invalid' : 'stale');
      assert.deepEqual(env.runtime.meta(), prior);
    }
  });
}

for (const race of ['same revision with different evidence', 'changed portfolio']) {
  test('Joint reads reject ' + race, async t => {
    const env = environment(t);
    await env.apply(1);
    const entered = Promise.withResolvers(), release = Promise.withResolvers();
    const changedBase = race === 'changed portfolio';
    const slow = changedBase ? 1 : 2;
    env.ports.harbour = async sample => {
      if (sample === slow) { entered.resolve(); await release.promise; }
      return taskTrial.harbour(1);
    };
    env.ports.meadow = sample => {
      if (sample === slow) return taskTrial.meadow(2);
      if (changedBase) return taskTrial.meadow(1);
      const page = taskTrial.meadow(2);
      return { ...page, items: [{ ...page.items[0], title: 'different evidence' }] };
    };
    const pending = env.apply(slow);
    await entered.promise;
    const first = await (changedBase ? env.apply(2) : env.runtime.refreshTasks('meadow'));
    assert.equal(first.version, 2);
    release.resolve();
    assert.equal((await pending).status, 'stale');
    assert.equal(env.runtime.meta().digest, first.digest);
    assert.equal(env.current().find(t => t.reference.source === '青禾').title,
      changedBase ? '核对交付范围' : 'different evidence');
  });
}

test('A non-cooperating port can time out without losing its peer or applying a late reply', async t => {
  const entered = Promise.withResolvers(), delayed = Promise.withResolvers();
  let slow = false;
  const env = environment(t, {
    harbour: { read({ signal }) {
      if (!slow) return taskTrial.harbour(1);
      entered.resolve(signal);
      return delayed.promise;
    } },
    meadow: { read: () => taskTrial.meadow(slow ? 2 : 1) }
  });
  await env.apply(1);
  const deadlines = [];
  t.mock.method(AbortSignal, 'timeout', () => {
    const timeout = new AbortController();
    deadlines.push(timeout);
    return timeout.signal;
  });
  slow = true;
  const pending = env.runtime.refreshTasks();
  const signal = await entered.promise;
  deadlines[0].abort(new DOMException('read deadline', 'TimeoutError'));
  const result = await pending;
  assert.equal(signal.aborted, true);
  assert.deepEqual(result.taskSources.map(s => [s.state, s.revision]), [['unavailable', 81], ['current', 14]]);
  delayed.resolve(taskTrial.harbour(2));
  slow = false;
  const restored = await env.runtime.refreshTasks('harbour');
  assert.equal(restored.taskSources[0].revision, 81);
  assert.equal(env.current().length, 2);
});

test('A pre-health snapshot retains both source receipts and no newer status leaks into its history', async t => {
  const env = environment(t);
  await env.apply(1);
  env.inspect(db => db.exec(`UPDATE nextgen_snapshot_version SET snapshot_json=
    json_remove(snapshot_json,'$.taskBaseDigest','$.taskSources') WHERE version=1`));
  env.restart();
  const before = env.runtime.query('A', { kind: 'workspace', version: 1 }).snapshot;
  assert.equal(before.taskSources, undefined);
  const upgraded = await env.runtime.refreshTasks();
  assert.deepEqual(upgraded.taskSources.map(s => [s.revision, s.receivedIn]), [[81, 1], [13, 1]]);
  assert.equal(upgraded.sourceRevision, 1);
  assert.equal((await env.runtime.refreshTasks()).replayed, true);
  assert.deepEqual(env.runtime.query('A', { kind: 'workspace', version: 1 }).snapshot, before);
});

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
