import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createManagedBackendRuntime } from '@worknerve/dsh-plugin/backend';
import { createR101Store } from '../../packages/worknerve/src/infrastructure/r101-store.ts';

const requirementId = 'R-101';
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function scratch(t) {
  const root = mkdtempSync(join(tmpdir(), 'worknerve-r101-failure-'));
  const path = join(root, 'r101.sqlite');
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  return path;
}

function rows(path, sql) {
  const database = new DatabaseSync(path);
  try {
    return database.prepare(sql).all().map(row => Object.values(row));
  } finally {
    database.close();
  }
}

function configure(database) {
  database.exec('PRAGMA busy_timeout = 1000');
  database.exec('PRAGMA journal_mode=WAL');
  database.exec('PRAGMA synchronous=FULL');
  database.exec('PRAGMA foreign_keys=ON');
}

const busyCommand = {
  command: 'busy-1',
  digest: 'busy-d1',
  expectedEpoch: 1,
  subject: 'A',
  requirementId,
  date: '2026-12-20'
};

const fullCommand = {
  command: 'full-1',
  digest: 'full-d1',
  expectedEpoch: 1,
  subject: 'A',
  requirementId,
  date: '2026-12-20'
};

test('an external write lock yields SQLITE_BUSY and a clean retry', async t => {
  const path = scratch(t);
  const runtime = createManagedBackendRuntime({ r101DatabasePath: path });
  try {
    assert.equal(await runtime.start(), 'started');
    const store = runtime.r101();
    const external = new DatabaseSync(path);
    let failure;
    try {
      external.exec('PRAGMA busy_timeout = 0');
      external.exec('BEGIN IMMEDIATE');
      assert.equal(external.isTransaction, true);

      assert.throws(() => store.applyReschedule(busyCommand), error => {
        failure = error;
        return error.code === 'ERR_SQLITE_ERROR' && error.errcode === 5;
      });
      assert.equal(failure.code, 'ERR_SQLITE_ERROR');
      // SQLite's SQLITE_BUSY is error code 5. node:sqlite exposes the numeric
      // errcode and the native "database is locked" text, not the symbolic name.
      assert.equal(failure.errcode, 5);
      assert.match(failure.errstr, /locked/i);
    } finally {
      if (external.isTransaction) external.exec('ROLLBACK');
      external.close();
    }

    // The failed attempt must not leave a half group or burn the first sequence.
    assert.deepEqual(rows(path, 'SELECT id, original, current FROM fact'),
      [['R-101', '2026-12-18', '2026-12-18']]);
    assert.deepEqual(rows(path, 'SELECT seq, prior, next FROM event'), []);
    assert.deepEqual(rows(path, 'SELECT seq, item FROM evidence'), []);
    assert.deepEqual(rows(path, 'SELECT command, digest, seq FROM receipt'), []);
    assert.deepEqual(rows(path, 'SELECT seq, dirty FROM journal'), []);
    assert.deepEqual(rows(path, 'SELECT id, seq, coverage FROM checkpoint'),
      [['r101', 0, 'unknown']]);

    const retry = store.applyReschedule(busyCommand);
    assert.equal(retry.status, 'ok');
    assert.equal(retry.replayed, false);
    assert.match(retry.token, uuidPattern);
    assert.deepEqual(rows(path, 'SELECT id, original, current FROM fact'),
      [['R-101', '2026-12-18', '2026-12-20']]);
    assert.deepEqual(rows(path, 'SELECT seq, prior, next FROM event'),
      [[1, '2026-12-18', '2026-12-20']]);
    assert.deepEqual(rows(path, 'SELECT command, digest, seq FROM receipt'),
      [['busy-1', 'busy-d1', 1]]);
    assert.deepEqual(rows(path, 'SELECT seq, dirty FROM journal'), [[1, 'R-101']]);
    assert.deepEqual(rows(path, 'SELECT seq, item FROM evidence'), [[1, 'R-101']]);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('a capacity failure on the store connection rolls back and does not burn the sequence', async t => {
  // PRAGMA max_page_count is per connection and the managed runtime owns its
  // private connection. This capacity case therefore drives the same
  // production store factory with a test-owned connection so the limit applies
  // to the writer; the external-lock case above uses the managed runtime.
  const path = scratch(t);
  const database = new DatabaseSync(path, { allowExtension: false, enableForeignKeyConstraints: true });
  let store;
  let originalMax;
  try {
    configure(database);
    store = createR101Store(database);
    database.exec('CREATE TABLE filler(payload BLOB) STRICT');
    database.exec(`CREATE TRIGGER reject_full AFTER INSERT ON evidence BEGIN
      INSERT INTO filler(payload) VALUES (zeroblob(1048576));
    END`);
    const pageCount = database.prepare('PRAGMA page_count').get().page_count;
    originalMax = database.prepare('PRAGMA max_page_count').get().max_page_count;
    assert.equal(database.prepare('PRAGMA max_page_count=' + pageCount).get().max_page_count, pageCount);

    let failure;
    assert.throws(() => store.applyReschedule(fullCommand), error => {
      failure = error;
      return error.code === 'ERR_SQLITE_ERROR' && error.errcode === 13;
    });
    assert.equal(failure.code, 'ERR_SQLITE_ERROR');
    // SQLite's SQLITE_FULL is error code 13.
    assert.equal(failure.errcode, 13);
    assert.match(failure.errstr, /full/i);
    assert.equal(database.isTransaction, false);

    assert.deepEqual(rows(path, 'SELECT id, original, current FROM fact'),
      [['R-101', '2026-12-18', '2026-12-18']]);
    assert.deepEqual(rows(path, 'SELECT seq, prior, next FROM event'), []);
    assert.deepEqual(rows(path, 'SELECT seq, item FROM evidence'), []);
    assert.deepEqual(rows(path, 'SELECT command, digest, seq FROM receipt'), []);
    assert.deepEqual(rows(path, 'SELECT seq, dirty FROM journal'), []);
    assert.deepEqual(rows(path, 'SELECT id, seq, coverage FROM checkpoint'),
      [['r101', 0, 'unknown']]);
  } finally {
    if (store) store.close();
    else database.close();
  }

  // Reopen the same file and confirm the failed group left the old state. Then
  // remove the injected capacity fault and retry on a fresh store connection.
  const reopened = new DatabaseSync(path, { allowExtension: false, enableForeignKeyConstraints: true });
  let reopenedStore;
  try {
    configure(reopened);
    assert.equal(reopened.prepare('PRAGMA max_page_count').get().max_page_count, originalMax);
    assert.deepEqual(reopened.prepare('SELECT id, original, current FROM fact').all().map(row => Object.values(row)),
      [['R-101', '2026-12-18', '2026-12-18']]);
    assert.deepEqual(reopened.prepare('SELECT seq, prior, next FROM event').all().map(row => Object.values(row)), []);
    assert.deepEqual(reopened.prepare('SELECT seq, item FROM evidence').all().map(row => Object.values(row)), []);
    assert.deepEqual(reopened.prepare('SELECT command, digest, seq FROM receipt').all().map(row => Object.values(row)), []);
    assert.deepEqual(reopened.prepare('SELECT seq, dirty FROM journal').all().map(row => Object.values(row)), []);
    assert.deepEqual(reopened.prepare('SELECT id, seq, coverage FROM checkpoint').all().map(row => Object.values(row)),
      [['r101', 0, 'unknown']]);

    reopened.exec('DROP TRIGGER reject_full');
    reopened.exec('DROP TABLE filler');
    assert.equal(reopened.prepare('PRAGMA max_page_count=' + originalMax).get().max_page_count, originalMax);

    reopenedStore = createR101Store(reopened);
    const retry = reopenedStore.applyReschedule(fullCommand);
    assert.equal(retry.status, 'ok');
    assert.equal(retry.replayed, false);
    assert.match(retry.token, uuidPattern);

    assert.deepEqual(rows(path, 'SELECT id, original, current FROM fact'),
      [['R-101', '2026-12-18', '2026-12-20']]);
    assert.deepEqual(rows(path, 'SELECT seq, prior, next FROM event'),
      [[1, '2026-12-18', '2026-12-20']]);
    assert.deepEqual(rows(path, 'SELECT command, digest, seq FROM receipt'),
      [['full-1', 'full-d1', 1]]);
    assert.deepEqual(rows(path, 'SELECT seq, dirty FROM journal'), [[1, 'R-101']]);
    assert.deepEqual(rows(path, 'SELECT seq, item FROM evidence'), [[1, 'R-101']]);
  } finally {
    if (reopenedStore) reopenedStore.close();
    else reopened.close();
  }
});
