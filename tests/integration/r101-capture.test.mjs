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
  const root = mkdtempSync(join(tmpdir(), 'worknerve-r101-capture-'));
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

test('capture returns the current journal watermark and dirty target', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  try {
    assert.deepEqual(store.capture({ subject: 'A' }), { status: 'empty' });
    assert.deepEqual(store.capture({ subject: 'B' }), unavailable);

    assert.equal(store.applyReschedule(changeFirst).status, 'ok');
    assert.deepEqual(store.capture({ subject: 'A' }), { status: 'ok', seq: 1, target: 'R-101' });

    assert.equal(store.applyReschedule(changeSecond).status, 'ok');
    assert.deepEqual(store.capture({ subject: 'A' }), { status: 'ok', seq: 2, target: 'R-101' });

    const definition = rows(path, "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'capture'");
    assert.equal(definition.length, 1);
    assert.match(definition[0][0], /STRICT/);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('a capture taken before a newer journal entry is stale and writes nothing', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  try {
    assert.equal(store.applyReschedule(changeFirst).status, 'ok');
    const old = store.capture({ subject: 'A' });
    assert.deepEqual(old, { status: 'ok', seq: 1, target: 'R-101' });

    assert.equal(store.applyReschedule(changeSecond).status, 'ok');
    assert.deepEqual(store.applyEvaluation({
      subject: 'A',
      capture: { seq: old.seq, target: old.target },
      value: 'late'
    }), { status: 'stale' });
    assert.deepEqual(store.applyEvaluation({
      subject: 'A',
      capture: { seq: 2, target: 'R-999' },
      value: 'late'
    }), { status: 'stale' });
    assert.deepEqual(rows(path, 'SELECT seq, target, value FROM capture'), []);

    const fresh = store.capture({ subject: 'A' });
    assert.deepEqual(fresh, { status: 'ok', seq: 2, target: 'R-101' });
    assert.deepEqual(store.applyEvaluation({
      subject: 'A',
      capture: { seq: fresh.seq, target: fresh.target },
      value: 'fresh'
    }), { status: 'ok', seq: 2, target: 'R-101', replayed: false });
    assert.deepEqual(rows(path, 'SELECT seq, target, value FROM capture'), [[2, 'R-101', 'fresh']]);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
  assert.deepEqual(rows(path, 'SELECT seq, target, value FROM capture'), [[2, 'R-101', 'fresh']]);
});

test('the same capture replays one value and rejects a different value', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  try {
    assert.equal(store.applyReschedule(changeFirst).status, 'ok');
    assert.equal(store.applyReschedule(changeSecond).status, 'ok');
    const capture = { seq: 2, target: 'R-101' };

    assert.deepEqual(store.applyEvaluation({
      subject: 'A', capture, value: 'evaluated-12-22'
    }), { status: 'ok', seq: 2, target: 'R-101', replayed: false });
    assert.deepEqual(rows(path, 'SELECT seq, target, value FROM capture'),
      [[2, 'R-101', 'evaluated-12-22']]);

    assert.deepEqual(store.applyEvaluation({
      subject: 'A', capture, value: 'evaluated-12-22'
    }), { status: 'ok', seq: 2, target: 'R-101', replayed: true });
    assert.deepEqual(rows(path, 'SELECT seq, target, value FROM capture'),
      [[2, 'R-101', 'evaluated-12-22']]);

    assert.deepEqual(store.applyEvaluation({
      subject: 'A', capture, value: 'different'
    }), { status: 'conflict' });
    assert.deepEqual(rows(path, 'SELECT seq, target, value FROM capture'),
      [[2, 'R-101', 'evaluated-12-22']]);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('B and revoked A cannot capture or evaluate', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  try {
    assert.equal(store.applyReschedule(changeFirst).status, 'ok');
    assert.equal(store.applyReschedule(changeSecond).status, 'ok');
    const capture = { seq: 2, target: 'R-101' };

    assert.deepEqual(store.capture({ subject: 'B' }), unavailable);
    assert.deepEqual(store.applyEvaluation({ subject: 'B', capture, value: 'b' }), unavailable);
    // Authorization is decided before the malformed payload is interpreted.
    assert.deepEqual(store.applyEvaluation({
      subject: 'B', capture: { seq: 0, target: '' }, value: null
    }), unavailable);

    assert.deepEqual(store.applyEvaluation({ subject: 'A', capture, value: 'a' }),
      { status: 'ok', seq: 2, target: 'R-101', replayed: false });
    assert.deepEqual(store.revoke('A'), { status: 'ok' });
    assert.deepEqual(store.capture({ subject: 'A' }), unavailable);
    assert.deepEqual(store.applyEvaluation({ subject: 'A', capture, value: 'a' }), unavailable);
    assert.deepEqual(store.applyEvaluation({
      subject: 'A', capture: { seq: 0, target: '' }, value: null
    }), unavailable);
    assert.deepEqual(rows(path, 'SELECT seq, target, value FROM capture'), [[2, 'R-101', 'a']]);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('capture values and authorization survive restart', async t => {
  const path = scratch(t);
  const first = await open(path);
  try {
    assert.equal(first.store.applyReschedule(changeFirst).status, 'ok');
    assert.equal(first.store.applyReschedule(changeSecond).status, 'ok');
    assert.deepEqual(first.store.capture({ subject: 'A' }), { status: 'ok', seq: 2, target: 'R-101' });
    assert.deepEqual(first.store.applyEvaluation({
      subject: 'A', capture: { seq: 2, target: 'R-101' }, value: 'persisted'
    }), { status: 'ok', seq: 2, target: 'R-101', replayed: false });
  } finally {
    assert.equal(await first.runtime.close(), 'closed');
  }

  const second = await open(path);
  try {
    assert.deepEqual(second.store.capture({ subject: 'A' }), { status: 'ok', seq: 2, target: 'R-101' });
    assert.deepEqual(second.store.applyEvaluation({
      subject: 'A', capture: { seq: 2, target: 'R-101' }, value: 'persisted'
    }), { status: 'ok', seq: 2, target: 'R-101', replayed: true });
    assert.deepEqual(second.store.applyEvaluation({
      subject: 'A', capture: { seq: 2, target: 'R-101' }, value: 'other'
    }), { status: 'conflict' });
    assert.deepEqual(second.store.capture({ subject: 'B' }), unavailable);
    assert.deepEqual(second.store.revoke('A'), { status: 'ok' });
  } finally {
    assert.equal(await second.runtime.close(), 'closed');
  }

  const third = await open(path);
  try {
    assert.deepEqual(third.store.capture({ subject: 'A' }), unavailable);
    assert.deepEqual(third.store.applyEvaluation({
      subject: 'A', capture: { seq: 2, target: 'R-101' }, value: 'persisted'
    }), unavailable);
    assert.deepEqual(rows(path, 'SELECT seq, target, value FROM capture'), [[2, 'R-101', 'persisted']]);
  } finally {
    assert.equal(await third.runtime.close(), 'closed');
  }
});

test('capture and evaluation are unavailable after close', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  assert.equal(await runtime.close(), 'closed');
  assert.equal(runtime.r101(), undefined);
  assert.deepEqual(store.capture({ subject: 'A' }), unavailable);
  assert.deepEqual(store.applyEvaluation({
    subject: 'A', capture: { seq: 1, target: 'R-101' }, value: 'x'
  }), unavailable);
});

test('evaluation values are canonical text and never coerced', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  try {
    assert.equal(store.applyReschedule(changeFirst).status, 'ok');
    const captured = store.capture({ subject: 'A' });
    assert.equal(captured.status, 'ok');
    assert.deepEqual(store.applyEvaluation({ subject: 'A', capture: captured, value: 1 }), { status: 'invalid' });
    assert.equal(store.applyEvaluation({ subject: 'A', capture: captured, value: '1' }).status, 'ok');
    assert.equal(store.applyEvaluation({ subject: 'A', capture: captured, value: '1' }).replayed, true);
    assert.deepEqual(store.applyEvaluation({ subject: 'A', capture: captured, value: 'true' }), { status: 'conflict' });
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});
