import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createManagedBackendRuntime } from '@worknerve/dsh-plugin/backend';

const requirementId = 'R-101';
const unavailable = { status: 'unavailable' };
const initial = {
  original: '2026-12-18',
  current: '2026-12-18',
  occurrences: [],
  coverage: 'unknown'
};
const firstOccurrence = { prior: '2026-12-18', next: '2026-12-20' };
const secondOccurrence = { prior: '2026-12-20', next: '2026-12-22' };

function scratch(t) {
  const root = mkdtempSync(join(tmpdir(), 'worknerve-r101-store-'));
  const path = join(root, 'r101.sqlite');
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  return path;
}

async function open(path) {
  const runtime = createManagedBackendRuntime({ r101DatabasePath: path });
  assert.equal(runtime.r101(), undefined);
  assert.equal(await runtime.start(), 'started');
  const store = runtime.r101();
  assert.ok(store);
  return { runtime, store };
}

function rows(database, sql) {
  return database.prepare(sql).all().map(row => Object.values(row));
}

function inspect(path, check) {
  const database = new DatabaseSync(path);
  try {
    assert.deepEqual(rows(database, 'PRAGMA foreign_key_check'), []);
    assert.deepEqual(rows(database, 'PRAGMA quick_check'), [['ok']]);
    check(database);
  } finally {
    database.close();
  }
}

const changeFirst = {
  command: 'change-1',
  digest: 'sample-20',
  expectedEpoch: 1,
  subject: 'A',
  requirementId,
  date: '2026-12-20'
};

const changeSecond = {
  command: 'change-2',
  digest: 'sample-22',
  expectedEpoch: 1,
  subject: 'A',
  requirementId,
  date: '2026-12-22'
};

test('the first reschedule commits one atomic group and preserves the original date', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  try {
    assert.deepEqual(store.read({ subject: 'A', requirementId }), initial);

    const first = store.applyReschedule(changeFirst);
    assert.equal(first.status, 'ok');
    assert.equal(first.replayed, false);
    assert.match(first.token, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

    assert.deepEqual(store.read({ subject: 'A', requirementId }), {
      original: '2026-12-18',
      current: '2026-12-20',
      occurrences: [firstOccurrence],
      coverage: 'complete'
    });
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
  assert.equal(runtime.r101(), undefined);

  inspect(path, database => {
    assert.deepEqual(rows(database, 'SELECT id, original, current FROM fact'),
      [['R-101', '2026-12-18', '2026-12-20']]);
    assert.deepEqual(rows(database, 'SELECT seq, item, length(payload) FROM evidence'),
      [[1, 'R-101', 22]]);
    assert.deepEqual(rows(database, 'SELECT seq, prior, next FROM event'),
      [[1, '2026-12-18', '2026-12-20']]);
    assert.deepEqual(rows(database, 'SELECT id, seq, coverage FROM checkpoint'),
      [['r101', 1, 'complete']]);
    assert.deepEqual(rows(database, 'SELECT command, digest, seq, date FROM receipt'),
      [['change-1', 'sample-20', 1, '2026-12-20']]);
    assert.deepEqual(rows(database, 'SELECT seq, dirty FROM journal'), [[1, 'R-101']]);
  });
});

test('the second reschedule keeps the original and adds an independent occurrence', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  try {
    assert.equal(store.applyReschedule(changeFirst).status, 'ok');
    assert.equal(store.applyReschedule(changeSecond).status, 'ok');
    assert.deepEqual(store.read({ subject: 'A', requirementId }), {
      original: '2026-12-18',
      current: '2026-12-22',
      occurrences: [firstOccurrence, secondOccurrence],
      coverage: 'complete'
    });
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }

  inspect(path, database => {
    assert.deepEqual(rows(database, 'SELECT id, original, current FROM fact'),
      [['R-101', '2026-12-18', '2026-12-22']]);
    assert.deepEqual(rows(database, 'SELECT seq, prior, next FROM event'),
      [[1, '2026-12-18', '2026-12-20'], [2, '2026-12-20', '2026-12-22']]);
    assert.deepEqual(rows(database, 'SELECT seq, item FROM evidence'),
      [[1, 'R-101'], [2, 'R-101']]);
    assert.deepEqual(rows(database, 'SELECT seq, dirty FROM journal'),
      [[1, 'R-101'], [2, 'R-101']]);
    assert.deepEqual(rows(database, 'SELECT command, digest, seq, date FROM receipt'),
      [['change-1', 'sample-20', 1, '2026-12-20'], ['change-2', 'sample-22', 2, '2026-12-22']]);
    assert.deepEqual(rows(database, 'SELECT id, seq, coverage FROM checkpoint'),
      [['r101', 2, 'complete']]);
  });
});

test('an exact replay returns the durable receipt and a different digest is rejected', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  try {
    const first = store.applyReschedule(changeFirst);
    assert.equal(first.status, 'ok');

    const replay = store.applyReschedule(changeFirst);
    assert.deepEqual(replay, {
      status: 'ok',
      command: 'change-1',
      digest: 'sample-20',
      token: first.token,
      replayed: true
    });

    assert.deepEqual(store.applyReschedule({ ...changeFirst, digest: 'sample-21' }), { status: 'conflict' });
    assert.deepEqual(store.read({ subject: 'A', requirementId }), {
      original: '2026-12-18',
      current: '2026-12-20',
      occurrences: [firstOccurrence],
      coverage: 'complete'
    });
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }

  inspect(path, database => {
    assert.deepEqual(rows(database, 'SELECT command, digest, seq, date FROM receipt'),
      [['change-1', 'sample-20', 1, '2026-12-20']]);
    assert.deepEqual(rows(database, 'SELECT seq, prior, next FROM event'),
      [[1, '2026-12-18', '2026-12-20']]);
    assert.deepEqual(rows(database, 'SELECT seq, item FROM evidence'), [[1, 'R-101']]);
    assert.deepEqual(rows(database, 'SELECT seq, dirty FROM journal'), [[1, 'R-101']]);
  });
});

test('a stale writer epoch is rejected while the persisted current fence is accepted', async t => {
  const path = scratch(t);
  const first = await open(path);
  try {
    assert.equal(first.store.applyReschedule(changeFirst).status, 'ok');
  } finally {
    assert.equal(await first.runtime.close(), 'closed');
  }

  const database = new DatabaseSync(path);
  try {
    database.exec("UPDATE writer SET epoch = 2 WHERE id = 'r101'");
  } finally {
    database.close();
  }

  const second = await open(path);
  try {
    assert.deepEqual(second.store.applyReschedule({ ...changeSecond, expectedEpoch: 1 }),
      { status: 'stale-epoch' });
    assert.deepEqual(second.store.read({ subject: 'A', requirementId }), {
      original: '2026-12-18',
      current: '2026-12-20',
      occurrences: [firstOccurrence],
      coverage: 'complete'
    });

    assert.equal(second.store.applyReschedule({ ...changeSecond, expectedEpoch: 2 }).status, 'ok');
    assert.deepEqual(second.store.read({ subject: 'A', requirementId }), {
      original: '2026-12-18',
      current: '2026-12-22',
      occurrences: [firstOccurrence, secondOccurrence],
      coverage: 'complete'
    });
  } finally {
    assert.equal(await second.runtime.close(), 'closed');
  }
});

test('a failing write rolls back the whole atomic group', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  try {
    const database = new DatabaseSync(path);
    try {
      database.exec("CREATE TRIGGER reject_event BEFORE INSERT ON event BEGIN SELECT RAISE(ABORT, 'injected'); END");
    } finally {
      database.close();
    }

    assert.throws(() => store.applyReschedule(changeFirst), /injected/);
    assert.deepEqual(store.read({ subject: 'A', requirementId }), initial);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }

  inspect(path, database => {
    assert.deepEqual(rows(database, 'SELECT id, original, current FROM fact'),
      [['R-101', '2026-12-18', '2026-12-18']]);
    assert.deepEqual(rows(database, 'SELECT seq, item FROM evidence'), []);
    assert.deepEqual(rows(database, 'SELECT seq, prior, next FROM event'), []);
    assert.deepEqual(rows(database, 'SELECT id, seq, coverage FROM checkpoint'),
      [['r101', 0, 'unknown']]);
    assert.deepEqual(rows(database, 'SELECT command, digest, seq, date FROM receipt'), []);
    assert.deepEqual(rows(database, 'SELECT seq, dirty FROM journal'), []);
  });
});

test('unauthorized subjects and unknown requirements share one unavailable result', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  try {
    assert.deepEqual(store.read({ subject: 'B', requirementId }), unavailable);
    assert.deepEqual(store.read({ subject: 'A', requirementId: 'R-999' }), unavailable);
    assert.deepEqual(store.read({ subject: 'B', requirementId: 'R-999' }), unavailable);

    assert.deepEqual(store.applyReschedule({ ...changeFirst, subject: 'B' }), unavailable);
    assert.deepEqual(store.read({ subject: 'A', requirementId }), initial);

    assert.deepEqual(store.revoke('A'), { status: 'ok' });
    assert.deepEqual(store.read({ subject: 'A', requirementId }), unavailable);
    assert.deepEqual(store.applyReschedule(changeFirst), unavailable);
    assert.deepEqual(store.read({ subject: 'B', requirementId }), unavailable);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }

  const reopened = await open(path);
  try {
    assert.deepEqual(reopened.store.read({ subject: 'A', requirementId }), unavailable);
    assert.deepEqual(reopened.store.applyReschedule(changeFirst), unavailable);
  } finally {
    assert.equal(await reopened.runtime.close(), 'closed');
  }
});

test('closing and reopening preserves the committed state and the grant', async t => {
  const path = scratch(t);
  const first = await open(path);
  try {
    assert.equal(first.store.applyReschedule(changeFirst).status, 'ok');
  } finally {
    assert.equal(await first.runtime.close(), 'closed');
  }

  const second = await open(path);
  try {
    assert.deepEqual(second.store.read({ subject: 'A', requirementId }), {
      original: '2026-12-18',
      current: '2026-12-20',
      occurrences: [firstOccurrence],
      coverage: 'complete'
    });
    assert.equal(second.store.applyReschedule(changeSecond).status, 'ok');
    assert.equal(second.store.applyReschedule(changeSecond).replayed, true);
  } finally {
    assert.equal(await second.runtime.close(), 'closed');
  }

  const third = await open(path);
  try {
    assert.deepEqual(third.store.read({ subject: 'A', requirementId }), {
      original: '2026-12-18',
      current: '2026-12-22',
      occurrences: [firstOccurrence, secondOccurrence],
      coverage: 'complete'
    });
  } finally {
    assert.equal(await third.runtime.close(), 'closed');
  }
});

test('a replay with the same command and digest but a different date is a conflict', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  try {
    assert.equal(store.applyReschedule(changeFirst).status, 'ok');
    assert.deepEqual(store.applyReschedule({ ...changeFirst, date: '2026-12-21' }), { status: 'conflict' });
    assert.deepEqual(store.read({ subject: 'A', requirementId }), {
      original: '2026-12-18',
      current: '2026-12-20',
      occurrences: [firstOccurrence],
      coverage: 'complete'
    });
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }

  inspect(path, database => {
    assert.deepEqual(rows(database, 'SELECT command, digest, seq, date FROM receipt'),
      [['change-1', 'sample-20', 1, '2026-12-20']]);
    assert.deepEqual(rows(database, 'SELECT seq, prior, next FROM event'),
      [[1, '2026-12-18', '2026-12-20']]);
  });
});

test('a committed command cannot be replayed after revocation, even across reopen', async t => {
  const path = scratch(t);
  const first = await open(path);
  try {
    assert.equal(first.store.applyReschedule(changeFirst).status, 'ok');
    assert.deepEqual(first.store.revoke('A'), { status: 'ok' });
    assert.deepEqual(first.store.applyReschedule(changeFirst), unavailable);
  } finally {
    assert.equal(await first.runtime.close(), 'closed');
  }

  const second = await open(path);
  try {
    assert.deepEqual(second.store.applyReschedule(changeFirst), unavailable);
    assert.deepEqual(second.store.read({ subject: 'A', requirementId }), unavailable);
  } finally {
    assert.equal(await second.runtime.close(), 'closed');
  }
});

test('a failing last write rolls back the group and does not burn the sequence', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  try {
    const database = new DatabaseSync(path);
    try {
      database.exec("CREATE TRIGGER reject_journal BEFORE INSERT ON journal BEGIN SELECT RAISE(ABORT, 'injected-journal'); END");
    } finally {
      database.close();
    }
    assert.throws(() => store.applyReschedule(changeFirst), /injected-journal/);
    assert.deepEqual(store.read({ subject: 'A', requirementId }), initial);

    const cleanup = new DatabaseSync(path);
    try {
      cleanup.exec('DROP TRIGGER reject_journal');
    } finally {
      cleanup.close();
    }
    assert.equal(store.applyReschedule(changeFirst).status, 'ok');
    assert.deepEqual(store.read({ subject: 'A', requirementId }), {
      original: '2026-12-18',
      current: '2026-12-20',
      occurrences: [firstOccurrence],
      coverage: 'complete'
    });
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }

  inspect(path, database => {
    assert.deepEqual(rows(database, 'SELECT seq, prior, next FROM event'),
      [[1, '2026-12-18', '2026-12-20']]);
    assert.deepEqual(rows(database, 'SELECT seq, dirty FROM journal'), [[1, 'R-101']]);
  });
});

test('a store handle is fenced after the runtime closes', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  assert.equal(await runtime.close(), 'closed');
  assert.equal(runtime.r101(), undefined);
  assert.throws(() => store.read({ subject: 'A', requirementId }), /R-101 store unavailable/);
  assert.throws(() => store.applyReschedule(changeFirst), /R-101 store unavailable/);
});
