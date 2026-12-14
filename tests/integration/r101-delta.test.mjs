import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createManagedBackendRuntime } from '@worknerve/dsh-plugin/backend';

const requirementId = 'R-101';
const unavailable = { status: 'unavailable' };
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const deltaFirst = {
  baseRevision: 0,
  nextRevision: 1,
  requirementId,
  plannedDate: '2026-12-20',
  coverage: 'complete'
};

const deltaSecond = {
  baseRevision: 1,
  nextRevision: 2,
  requirementId,
  plannedDate: '2026-12-22',
  coverage: 'complete'
};

const commandFirst = {
  subject: 'A',
  command: 'delta-1',
  digest: 'delta-d1',
  expectedEpoch: 1,
  delta: deltaFirst
};

const commandSecond = {
  subject: 'A',
  command: 'delta-2',
  digest: 'delta-d2',
  expectedEpoch: 1,
  delta: deltaSecond
};

function scratch(t) {
  const root = mkdtempSync(join(tmpdir(), 'worknerve-r101-delta-'));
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

function inspectApplied(path, current, events, revision) {
  assert.deepEqual(rows(path, 'SELECT id, original, current FROM fact'),
    [['R-101', '2026-12-18', current]]);
  assert.deepEqual(rows(path, 'SELECT seq, prior, next FROM event'), events);
  assert.deepEqual(rows(path, 'SELECT id, revision FROM delta_state'), [['r101', revision]]);
  assert.deepEqual(rows(path, 'SELECT id, seq, coverage FROM checkpoint'),
    [['r101', events.length, 'complete']]);
  assert.deepEqual(rows(path, 'SELECT seq, dirty FROM journal'),
    events.map(([seq]) => [seq, 'R-101']));
}

test('the first delta advances revision 0 to 1 and commits the atomic group', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  try {
    assert.deepEqual(store.deltaState({ subject: 'A' }), { status: 'ok', revision: 0 });
    assert.deepEqual(store.deltaState({ subject: 'B' }), unavailable);

    const result = store.applyDelta(commandFirst);
    assert.equal(result.status, 'ok');
    assert.equal(result.replayed, false);
    assert.match(result.token, uuidPattern);
    assert.deepEqual(store.deltaState({ subject: 'A' }), { status: 'ok', revision: 1 });

    inspectApplied(path, '2026-12-20', [[1, '2026-12-18', '2026-12-20']], 1);
    assert.deepEqual(rows(path, 'SELECT command, digest, seq, date FROM receipt'),
      [['delta-1', 'delta-d1', 1, '2026-12-20']]);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('the second delta advances to revision 2 and an exact replay is idempotent', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  try {
    assert.equal(store.applyDelta(commandFirst).status, 'ok');
    assert.equal(store.applyDelta(commandSecond).status, 'ok');
    assert.deepEqual(store.deltaState({ subject: 'A' }), { status: 'ok', revision: 2 });

    inspectApplied(path, '2026-12-22', [
      [1, '2026-12-18', '2026-12-20'],
      [2, '2026-12-20', '2026-12-22']
    ], 2);
    assert.deepEqual(rows(path, 'SELECT command, digest, seq, date FROM receipt'), [
      ['delta-1', 'delta-d1', 1, '2026-12-20'],
      ['delta-2', 'delta-d2', 2, '2026-12-22']
    ]);

    const second = store.applyDelta(commandSecond);
    const replay = store.applyDelta(commandSecond);
    assert.equal(replay.status, 'ok');
    assert.equal(replay.replayed, true);
    assert.equal(replay.token, second.token);
    assert.deepEqual(store.deltaState({ subject: 'A' }), { status: 'ok', revision: 2 });
    assert.deepEqual(rows(path, 'SELECT seq, prior, next FROM event'), [
      [1, '2026-12-18', '2026-12-20'],
      [2, '2026-12-20', '2026-12-22']
    ]);
    assert.deepEqual(rows(path, 'SELECT command, digest, seq, date FROM receipt'), [
      ['delta-1', 'delta-d1', 1, '2026-12-20'],
      ['delta-2', 'delta-d2', 2, '2026-12-22']
    ]);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('out-of-order and malformed deltas leave the applied state unchanged', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  try {
    assert.equal(store.applyDelta(commandFirst).status, 'ok');

    const stale = {
      ...commandFirst,
      command: 'delta-stale',
      digest: 'delta-stale-d',
      delta: { ...deltaFirst, plannedDate: '2026-12-21' }
    };
    assert.deepEqual(store.applyDelta(stale), { status: 'stale' });

    const jump = {
      ...commandSecond,
      command: 'delta-jump',
      digest: 'delta-jump-d',
      delta: { ...deltaSecond, nextRevision: 3 }
    };
    assert.deepEqual(store.applyDelta(jump), { status: 'invalid' });

    const unknownField = {
      ...commandSecond,
      command: 'delta-extra',
      digest: 'delta-extra-d',
      delta: { ...deltaSecond, extra: 'unknown' }
    };
    assert.deepEqual(store.applyDelta(unknownField), { status: 'invalid' });

    const unknownCoverage = {
      ...commandSecond,
      command: 'delta-coverage',
      digest: 'delta-coverage-d',
      delta: { ...deltaSecond, coverage: 'unknown' }
    };
    assert.deepEqual(store.applyDelta(unknownCoverage), { status: 'invalid' });

    const badDate = {
      ...commandSecond,
      command: 'delta-date',
      digest: 'delta-date-d',
      delta: { ...deltaSecond, plannedDate: '2026-02-30' }
    };
    assert.deepEqual(store.applyDelta(badDate), { status: 'invalid' });

    const wrongRequirement = {
      ...commandSecond,
      command: 'delta-requirement',
      digest: 'delta-requirement-d',
      delta: { ...deltaSecond, requirementId: 'R-102' }
    };
    assert.deepEqual(store.applyDelta(wrongRequirement), { status: 'invalid' });

    assert.deepEqual(store.deltaState({ subject: 'A' }), { status: 'ok', revision: 1 });
    inspectApplied(path, '2026-12-20', [[1, '2026-12-18', '2026-12-20']], 1);
    assert.deepEqual(rows(path, 'SELECT command, digest, seq, date FROM receipt'),
      [['delta-1', 'delta-d1', 1, '2026-12-20']]);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('same command with a different digest or payload conflicts without writing', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  try {
    const first = store.applyDelta(commandFirst);
    assert.equal(first.status, 'ok');

    assert.deepEqual(store.applyDelta({ ...commandFirst, digest: 'delta-d1-other' }),
      { status: 'conflict' });
    assert.deepEqual(store.applyDelta({
      ...commandFirst,
      delta: { ...deltaFirst, plannedDate: '2026-12-21' }
    }), { status: 'conflict' });

    assert.deepEqual(store.applyDelta(commandFirst), {
      status: 'ok',
      command: 'delta-1',
      digest: 'delta-d1',
      token: first.token,
      replayed: true
    });
    assert.deepEqual(store.deltaState({ subject: 'A' }), { status: 'ok', revision: 1 });
    inspectApplied(path, '2026-12-20', [[1, '2026-12-18', '2026-12-20']], 1);
    assert.deepEqual(rows(path, 'SELECT command, digest, seq, date FROM receipt'),
      [['delta-1', 'delta-d1', 1, '2026-12-20']]);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('B and revoked A cannot apply or inspect delta state', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  try {
    assert.deepEqual(store.applyDelta({ ...commandFirst, subject: 'B' }), unavailable);
    // Authorization is decided before the malformed payload is interpreted.
    assert.deepEqual(store.applyDelta({
      ...commandFirst,
      subject: 'B',
      delta: { unknown: true }
    }), unavailable);
    assert.deepEqual(store.deltaState({ subject: 'B' }), unavailable);

    assert.equal(store.applyDelta(commandFirst).status, 'ok');
    assert.deepEqual(store.revoke('A'), { status: 'ok' });
    assert.deepEqual(store.applyDelta(commandSecond), unavailable);
    assert.deepEqual(store.applyDelta(commandFirst), unavailable);
    assert.deepEqual(store.deltaState({ subject: 'A' }), unavailable);
    assert.deepEqual(store.deltaState({ subject: 'B' }), unavailable);

    inspectApplied(path, '2026-12-20', [[1, '2026-12-18', '2026-12-20']], 1);
    assert.deepEqual(rows(path, 'SELECT command, digest, seq, date FROM receipt'),
      [['delta-1', 'delta-d1', 1, '2026-12-20']]);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('revision and applied state survive restart and continue from the persisted revision', async t => {
  const path = scratch(t);
  const first = await open(path);
  try {
    assert.equal(first.store.applyDelta(commandFirst).status, 'ok');
    assert.equal(first.store.applyDelta(commandSecond).status, 'ok');
    assert.deepEqual(first.store.deltaState({ subject: 'A' }), { status: 'ok', revision: 2 });
  } finally {
    assert.equal(await first.runtime.close(), 'closed');
  }

  const second = await open(path);
  try {
    assert.deepEqual(second.store.deltaState({ subject: 'A' }), { status: 'ok', revision: 2 });
    inspectApplied(path, '2026-12-22', [
      [1, '2026-12-18', '2026-12-20'],
      [2, '2026-12-20', '2026-12-22']
    ], 2);
    const replay = second.store.applyDelta(commandSecond);
    assert.equal(replay.status, 'ok');
    assert.equal(replay.replayed, true);

    const deltaThird = {
      baseRevision: 2,
      nextRevision: 3,
      requirementId,
      plannedDate: '2026-12-24',
      coverage: 'complete'
    };
    const commandThird = {
      subject: 'A',
      command: 'delta-3',
      digest: 'delta-d3',
      expectedEpoch: 1,
      delta: deltaThird
    };
    assert.equal(second.store.applyDelta(commandThird).status, 'ok');
    assert.deepEqual(second.store.deltaState({ subject: 'A' }), { status: 'ok', revision: 3 });
    inspectApplied(path, '2026-12-24', [
      [1, '2026-12-18', '2026-12-20'],
      [2, '2026-12-20', '2026-12-22'],
      [3, '2026-12-22', '2026-12-24']
    ], 3);
  } finally {
    assert.equal(await second.runtime.close(), 'closed');
  }

  const third = await open(path);
  try {
    assert.deepEqual(third.store.deltaState({ subject: 'A' }), { status: 'ok', revision: 3 });
    assert.deepEqual(rows(path, 'SELECT id, original, current FROM fact'),
      [['R-101', '2026-12-18', '2026-12-24']]);
    assert.deepEqual(rows(path, 'SELECT id, revision FROM delta_state'), [['r101', 3]]);
  } finally {
    assert.equal(await third.runtime.close(), 'closed');
  }
});

test('revocation persists across restart while the applied revision remains stored', async t => {
  const path = scratch(t);
  const first = await open(path);
  try {
    assert.equal(first.store.applyDelta(commandFirst).status, 'ok');
    assert.deepEqual(first.store.revoke('A'), { status: 'ok' });
  } finally {
    assert.equal(await first.runtime.close(), 'closed');
  }

  const second = await open(path);
  try {
    assert.deepEqual(second.store.deltaState({ subject: 'A' }), unavailable);
    assert.deepEqual(second.store.applyDelta(commandFirst), unavailable);
    assert.deepEqual(second.store.deltaState({ subject: 'B' }), unavailable);
    assert.deepEqual(rows(path, 'SELECT id, revision FROM delta_state'), [['r101', 1]]);
    inspectApplied(path, '2026-12-20', [[1, '2026-12-18', '2026-12-20']], 1);
  } finally {
    assert.equal(await second.runtime.close(), 'closed');
  }
});

test('rejected deltas do not burn the event sequence', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  try {
    assert.deepEqual(store.applyDelta({
      ...commandFirst,
      command: 'delta-invalid',
      digest: 'delta-invalid-d',
      delta: { ...deltaFirst, extra: 'unknown' }
    }), { status: 'invalid' });
    assert.deepEqual(rows(path, 'SELECT seq, prior, next FROM event'), []);
    assert.deepEqual(store.deltaState({ subject: 'A' }), { status: 'ok', revision: 0 });

    assert.equal(store.applyDelta(commandFirst).status, 'ok');
    assert.deepEqual(rows(path, 'SELECT seq, prior, next FROM event'),
      [[1, '2026-12-18', '2026-12-20']]);

    assert.deepEqual(store.applyDelta({
      ...commandFirst,
      command: 'delta-stale',
      digest: 'delta-stale-d',
      delta: { ...deltaFirst, plannedDate: '2026-12-21' }
    }), { status: 'stale' });

    assert.equal(store.applyDelta(commandSecond).status, 'ok');
    assert.deepEqual(rows(path, 'SELECT seq, prior, next FROM event'), [
      [1, '2026-12-18', '2026-12-20'],
      [2, '2026-12-20', '2026-12-22']
    ]);
    assert.deepEqual(rows(path, 'SELECT command, digest, seq, date FROM receipt'), [
      ['delta-1', 'delta-d1', 1, '2026-12-20'],
      ['delta-2', 'delta-d2', 2, '2026-12-22']
    ]);
    assert.deepEqual(rows(path, 'SELECT seq, dirty FROM journal'), [[1, 'R-101'], [2, 'R-101']]);
    assert.deepEqual(store.deltaState({ subject: 'A' }), { status: 'ok', revision: 2 });
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('closed handles return unavailable for delta operations', async t => {
  const path = scratch(t);
  const runtime = createManagedBackendRuntime({ r101DatabasePath: path });
  assert.equal(await runtime.start(), 'started');
  const held = runtime.r101();
  assert.equal(await runtime.close(), 'closed');
  assert.equal(runtime.r101(), undefined);
  assert.deepEqual(held.applyDelta(commandFirst), unavailable);
  assert.deepEqual(held.deltaState({ subject: 'A' }), unavailable);
});
