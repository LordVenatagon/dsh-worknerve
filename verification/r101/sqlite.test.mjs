import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { open, seed, reschedule } from './fixture.mjs';

function withConnection(path, check) {
  const db = open(path);
  try { return check(db); } finally { db.close(); }
}

function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'worknerve-r101-'));
  t.after(() => rmSync(root, { recursive: true, maxRetries: 3 }));
  const path = join(root, 'probe.sqlite');
  withConnection(path, db => {
    seed(db);
    t.diagnostic(JSON.stringify({ node: process.version, platform: process.platform,
      ...db.prepare('SELECT sqlite_version() version, sqlite_source_id() source').get() }));
  });
  return path;
}

// Read every row independently. Never derive expected state from the writer's output.
function verify(db, committed) {
  const rows = sql => db.prepare(sql).all().map(row => Object.values(row));
  assert.deepEqual(rows('SELECT id, original, current FROM fact'),
    [['R-101', '2026-12-18', committed ? '2026-12-20' : '2026-12-18']]);
  assert.deepEqual(rows('SELECT seq, item, length(payload) FROM evidence'), committed ? [[1, 'R-101', 8]] : []);
  assert.deepEqual(rows('SELECT seq, prior, next FROM event'),
    committed ? [[1, '2026-12-18', '2026-12-20']] : []);
  assert.deepEqual(rows('SELECT id, seq, coverage FROM checkpoint'),
    committed ? [['fixture', 1, 'complete']] : [['fixture', 0, 'unknown']]);
  assert.deepEqual(rows('SELECT seq, dirty FROM journal'), committed ? [[1, 'R-101']] : []);
  assert.deepEqual(rows('SELECT command, digest, seq FROM receipt'),
    committed ? [['change-1', 'sample-20', 1]] : []);
  assert.deepEqual(rows('PRAGMA foreign_key_check'), []);
  assert.deepEqual(rows('PRAGMA quick_check'), [['ok']]);
  const token = db.prepare('SELECT token FROM receipt').get()?.token;
  if (committed) assert.match(token, /^[0-9a-f-]{36}$/);
  return token;
}

function run(db, options) {
  const request = reschedule(db, options);
  let step;
  do { step = request.next(); } while (!step.done);
  return step.value;
}

async function interrupt(path, phase, atBarrier) {
  const writer = fork(new URL('./writer.mjs', import.meta.url), [], {
    execArgv: [], windowsHide: true, stdio: ['ignore', 'ignore', 'inherit', 'ipc']
  });
  const exit = once(writer, 'exit');
  try {
    const marker = once(writer, 'message', { signal: AbortSignal.timeout(10000) });
    writer.send({ path, stopAt: phase });
    const [actual] = await Promise.race([marker, exit]);
    const midWrite = phase === 'mid-write';
    assert.deepEqual(actual, { phase, transaction: midWrite, progress: {
      current: '2026-12-20', seq: 1, proofs: 1, events: 1, receipts: midWrite ? 0 : 1, entries: midWrite ? 0 : 1
    } });
    atBarrier();
  } finally {
    if (writer.exitCode === null && writer.signalCode === null) writer.kill('SIGKILL');
    const [code, signal] = await exit;
    assert.equal(signal, 'SIGKILL', 'expected forced termination, got exit ' + code);
  }
}

test('normal commit preserves the original date and returns the durable receipt', t => {
  const path = setup(t);
  const token = withConnection(path, db => run(db));
  assert.equal(withConnection(path, db => verify(db, true)), token);
});

test('pending changes stay invisible, block a competing writer and roll back on kill', async t => {
  const path = setup(t);
  await interrupt(path, 'mid-write', () => withConnection(path, db => {
    verify(db, false);
    assert.throws(() => db.exec('BEGIN IMMEDIATE'), { code: 'ERR_SQLITE_ERROR', errcode: 5 });
    assert.equal(db.isTransaction, false);
  }));
  withConnection(path, db => {
    verify(db, false);
    assert.equal(run(db), verify(db, true));
  });
});

test('lost response after COMMIT preserves one event and the original receipt', async t => {
  const path = setup(t);
  let persisted;
  await interrupt(path, 'committed', () => {
    persisted = withConnection(path, db => verify(db, true));
  });
  withConnection(path, db => {
    assert.equal(verify(db, true), persisted);
    assert.equal(run(db), persisted);
    assert.throws(() => run(db, { digest: 'different' }), /digest conflict/);
    assert.equal(db.isTransaction, false);
  });
  assert.equal(withConnection(path, db => verify(db, true)), persisted);
});

test('SQLite page limit rejects a write after updating fact, without partial progress', t => {
  const path = setup(t);
  withConnection(path, db => {
    let updated;
    db.function('observe_update', current => { updated = current; return null; });
    db.exec('CREATE TEMP TRIGGER saw_update AFTER UPDATE ON fact BEGIN SELECT observe_update(new.current); END');
    const { page_count } = db.prepare('PRAGMA page_count').get();
    assert.equal(db.prepare('PRAGMA max_page_count=' + page_count).get().max_page_count, page_count);
    assert.throws(() => run(db, { bytes: 1024 * 1024 }), { code: 'ERR_SQLITE_ERROR', errcode: 13 });
    assert.equal(updated, '2026-12-20');
    assert.equal(db.isTransaction, false);
  });
  withConnection(path, db => verify(db, false));
});
