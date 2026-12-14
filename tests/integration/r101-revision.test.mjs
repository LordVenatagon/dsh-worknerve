import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createManagedBackendRuntime } from '@worknerve/dsh-plugin/backend';

const requirementId = 'R-101';
const unavailable = { status: 'unavailable' };

function scratch(t) {
  const root = mkdtempSync(join(tmpdir(), 'worknerve-r101-revision-'));
  const path = join(root, 'r101.sqlite');
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  return path;
}

async function open(path) {
  const runtime = createManagedBackendRuntime({ r101DatabasePath: path });
  assert.equal(await runtime.start(), 'started');
  const store = runtime.r101();
  assert.ok(store);
  return { runtime, store };
}

function rows(path, sql) {
  const database = new DatabaseSync(path);
  try {
    return database.prepare(sql).all().map(row => Object.values(row));
  } finally {
    database.close();
  }
}

function readUnit(plannedDate) {
  return {
    status: 'ok',
    pages: [1, 2].map(page => ({
      page,
      totalPages: 2,
      requirementId,
      plannedDate,
      coverage: 'complete',
      revision: 7,
      complete: true,
      items: [{ requirementId, plannedDate }]
    }))
  };
}

const rescheduleFirst = {
  subject: 'A',
  command: 'res-1',
  digest: 'res-d1',
  expectedEpoch: 1,
  requirementId,
  date: '2026-12-20'
};

const rescheduleSecond = {
  subject: 'A',
  command: 'res-2',
  digest: 'res-d2',
  expectedEpoch: 1,
  requirementId,
  date: '2026-12-22'
};

function delta(baseRevision, nextRevision, plannedDate, command, digest) {
  return {
    subject: 'A',
    command,
    digest,
    expectedEpoch: 1,
    delta: {
      baseRevision,
      nextRevision,
      requirementId,
      plannedDate,
      coverage: 'complete'
    }
  };
}

function readCommand(plannedDate, command, digest) {
  return {
    subject: 'A',
    command,
    digest,
    expectedEpoch: 1,
    requirementId,
    readUnit: readUnit(plannedDate)
  };
}

function revisionOf(path) {
  return rows(path, 'SELECT id, revision FROM delta_state');
}

test('a reschedule advances revision and the next delta must use that base', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  try {
    assert.deepEqual(store.deltaState({ subject: 'A' }), { status: 'ok', revision: 0 });

    const rescheduled = store.applyReschedule(rescheduleFirst);
    assert.equal(rescheduled.status, 'ok');
    assert.deepEqual(store.deltaState({ subject: 'A' }), { status: 'ok', revision: 1 });
    assert.deepEqual(revisionOf(path), [['r101', 1]]);
    assert.deepEqual(rows(path, 'SELECT seq, prior, next FROM event'),
      [[1, '2026-12-18', '2026-12-20']]);

    const replay = store.applyReschedule(rescheduleFirst);
    assert.equal(replay.status, 'ok');
    assert.equal(replay.replayed, true);
    assert.deepEqual(store.deltaState({ subject: 'A' }), { status: 'ok', revision: 1 });

    assert.equal(store.applyDelta(delta(1, 2, '2026-12-22', 'delta-1', 'delta-d1')).status, 'ok');
    assert.deepEqual(store.deltaState({ subject: 'A' }), { status: 'ok', revision: 2 });
    assert.deepEqual(rows(path, 'SELECT seq, prior, next FROM event'), [
      [1, '2026-12-18', '2026-12-20'],
      [2, '2026-12-20', '2026-12-22']
    ]);

    assert.deepEqual(store.applyDelta(delta(0, 1, '2026-12-23', 'delta-old', 'delta-old-d')),
      { status: 'stale' });
    assert.deepEqual(store.deltaState({ subject: 'A' }), { status: 'ok', revision: 2 });
    assert.deepEqual(revisionOf(path), [['r101', 2]]);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('a read unit advances revision and the next delta must use that base', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  try {
    assert.deepEqual(store.deltaState({ subject: 'A' }), { status: 'ok', revision: 0 });
    assert.equal(store.applyReadUnit(readCommand('2026-12-20', 'read-1', 'read-d1')).status, 'ok');
    assert.deepEqual(store.deltaState({ subject: 'A' }), { status: 'ok', revision: 1 });
    assert.deepEqual(revisionOf(path), [['r101', 1]]);

    const replay = store.applyReadUnit(readCommand('2026-12-20', 'read-1', 'read-d1'));
    assert.equal(replay.status, 'ok');
    assert.equal(replay.replayed, true);
    assert.deepEqual(store.deltaState({ subject: 'A' }), { status: 'ok', revision: 1 });

    assert.equal(store.applyDelta(delta(1, 2, '2026-12-22', 'delta-1', 'delta-d1')).status, 'ok');
    assert.deepEqual(store.deltaState({ subject: 'A' }), { status: 'ok', revision: 2 });
    assert.deepEqual(store.applyDelta(delta(0, 1, '2026-12-23', 'delta-old', 'delta-old-d')),
      { status: 'stale' });
    assert.deepEqual(store.deltaState({ subject: 'A' }), { status: 'ok', revision: 2 });
    assert.deepEqual(rows(path, 'SELECT seq, prior, next FROM event'), [
      [1, '2026-12-18', '2026-12-20'],
      [2, '2026-12-20', '2026-12-22']
    ]);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('a reschedule after a delta advances revision and makes the old delta base stale', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  try {
    assert.equal(store.applyDelta(delta(0, 1, '2026-12-20', 'delta-1', 'delta-d1')).status, 'ok');
    assert.deepEqual(store.deltaState({ subject: 'A' }), { status: 'ok', revision: 1 });

    assert.equal(store.applyReschedule(rescheduleSecond).status, 'ok');
    assert.deepEqual(store.deltaState({ subject: 'A' }), { status: 'ok', revision: 2 });
    assert.deepEqual(rows(path, 'SELECT seq, prior, next FROM event'), [
      [1, '2026-12-18', '2026-12-20'],
      [2, '2026-12-20', '2026-12-22']
    ]);

    assert.deepEqual(store.applyDelta(delta(1, 2, '2026-12-23', 'delta-old', 'delta-old-d')),
      { status: 'stale' });
    assert.deepEqual(store.deltaState({ subject: 'A' }), { status: 'ok', revision: 2 });
    assert.deepEqual(revisionOf(path), [['r101', 2]]);

    assert.equal(store.applyDelta(delta(2, 3, '2026-12-24', 'delta-2', 'delta-d2')).status, 'ok');
    assert.deepEqual(store.deltaState({ subject: 'A' }), { status: 'ok', revision: 3 });
    assert.deepEqual(rows(path, 'SELECT seq, prior, next FROM event'), [
      [1, '2026-12-18', '2026-12-20'],
      [2, '2026-12-20', '2026-12-22'],
      [3, '2026-12-22', '2026-12-24']
    ]);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('revision remains continuous across restart after mixed reschedule and delta commits', async t => {
  const path = scratch(t);
  const first = await open(path);
  try {
    assert.equal(first.store.applyReschedule(rescheduleFirst).status, 'ok');
    assert.equal(first.store.applyDelta(delta(1, 2, '2026-12-22', 'delta-1', 'delta-d1')).status, 'ok');
    assert.deepEqual(first.store.deltaState({ subject: 'A' }), { status: 'ok', revision: 2 });
  } finally {
    assert.equal(await first.runtime.close(), 'closed');
  }

  const second = await open(path);
  try {
    assert.deepEqual(second.store.deltaState({ subject: 'A' }), { status: 'ok', revision: 2 });
    assert.deepEqual(rows(path, 'SELECT id, original, current FROM fact'),
      [['R-101', '2026-12-18', '2026-12-22']]);
    assert.deepEqual(rows(path, 'SELECT seq, prior, next FROM event'), [
      [1, '2026-12-18', '2026-12-20'],
      [2, '2026-12-20', '2026-12-22']
    ]);
    assert.equal(second.store.applyDelta(delta(2, 3, '2026-12-24', 'delta-2', 'delta-d2')).status, 'ok');
    assert.deepEqual(second.store.deltaState({ subject: 'A' }), { status: 'ok', revision: 3 });
  } finally {
    assert.equal(await second.runtime.close(), 'closed');
  }

  const third = await open(path);
  try {
    assert.deepEqual(third.store.deltaState({ subject: 'A' }), { status: 'ok', revision: 3 });
    assert.deepEqual(revisionOf(path), [['r101', 3]]);
    assert.deepEqual(rows(path, 'SELECT id, original, current FROM fact'),
      [['R-101', '2026-12-18', '2026-12-24']]);
    assert.deepEqual(rows(path, 'SELECT seq, prior, next FROM event'), [
      [1, '2026-12-18', '2026-12-20'],
      [2, '2026-12-20', '2026-12-22'],
      [3, '2026-12-22', '2026-12-24']
    ]);
  } finally {
    assert.equal(await third.runtime.close(), 'closed');
  }
});

test('failed reschedule, read-unit and delta paths do not advance revision or burn sequences', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  try {
    assert.deepEqual(store.deltaState({ subject: 'A' }), { status: 'ok', revision: 0 });

    assert.deepEqual(store.applyReschedule({ ...rescheduleFirst, command: 'bad-res', digest: 'bad-res-d', date: '2026-02-30' }),
      { status: 'invalid' });
    assert.deepEqual(store.applyReadUnit({
      ...readCommand('2026-12-20', 'bad-read', 'bad-read-d'),
      readUnit: { status: 'invalid' }
    }), { status: 'invalid' });
    assert.deepEqual(store.applyDelta({
      ...delta(0, 1, '2026-12-20', 'bad-delta', 'bad-delta-d'),
      delta: { ...delta(0, 1, '2026-12-20', 'bad-delta', 'bad-delta-d').delta, coverage: 'unknown' }
    }), { status: 'invalid' });
    assert.deepEqual(store.deltaState({ subject: 'A' }), { status: 'ok', revision: 0 });
    assert.deepEqual(rows(path, 'SELECT seq, prior, next FROM event'), []);

    assert.equal(store.applyReschedule(rescheduleFirst).status, 'ok');
    assert.deepEqual(store.deltaState({ subject: 'A' }), { status: 'ok', revision: 1 });
    assert.deepEqual(store.applyReschedule({ ...rescheduleFirst, digest: 'res-d1-other' }),
      { status: 'conflict' });
    assert.deepEqual(store.applyReadUnit({
      ...readCommand('2026-12-20', 'bad-read-2', 'bad-read-d2'),
      readUnit: { status: 'invalid' }
    }), { status: 'invalid' });
    assert.deepEqual(store.applyDelta(delta(0, 1, '2026-12-21', 'delta-old', 'delta-old-d')),
      { status: 'stale' });
    assert.deepEqual(store.deltaState({ subject: 'A' }), { status: 'ok', revision: 1 });
    assert.deepEqual(rows(path, 'SELECT seq, prior, next FROM event'),
      [[1, '2026-12-18', '2026-12-20']]);

    assert.equal(store.applyDelta(delta(1, 2, '2026-12-22', 'delta-1', 'delta-d1')).status, 'ok');
    assert.deepEqual(store.deltaState({ subject: 'A' }), { status: 'ok', revision: 2 });
    assert.deepEqual(store.applyReschedule({ ...rescheduleSecond, date: '2026-02-30' }),
      { status: 'invalid' });
    assert.deepEqual(store.deltaState({ subject: 'A' }), { status: 'ok', revision: 2 });

    assert.equal(store.applyReadUnit(readCommand('2026-12-24', 'read-2', 'read-d2')).status, 'ok');
    assert.deepEqual(store.deltaState({ subject: 'A' }), { status: 'ok', revision: 3 });
    assert.deepEqual(store.applyDelta(delta(2, 3, '2026-12-25', 'delta-old-2', 'delta-old-d2')),
      { status: 'stale' });
    assert.deepEqual(store.deltaState({ subject: 'A' }), { status: 'ok', revision: 3 });
    assert.deepEqual(revisionOf(path), [['r101', 3]]);
    assert.deepEqual(rows(path, 'SELECT seq, prior, next FROM event'), [
      [1, '2026-12-18', '2026-12-20'],
      [2, '2026-12-20', '2026-12-22'],
      [3, '2026-12-22', '2026-12-24']
    ]);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});
