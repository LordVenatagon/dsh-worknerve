// Public synthetic WN-M3-SEEN-LIFECYCLE (#70 residual): real temporary
// SQLite/WAL integration tests for personal_view_handle GC, per-subject active
// cap, rollback, history preservation and recovery-aware compatibility.
// Expectations are literal and independent of production output. No real
// enterprise data, credentials, hosts, external delivery or deployment.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createManagedBackendRuntime } from '@worknerve/dsh-plugin/backend';
import * as fx from '../fixtures/seen-surfaces.mjs';

const observations = { capability: fx.OBSERVATIONS_CAPABILITY, requirementId: fx.REQUIREMENT };
const unavailable = { status: 'unavailable' };
// Independent literal expectation: internal resource-protection bound, not a
// product SLA, per subject current generation active handles.
const LIMIT = 64;

function scratch(t, prefix = 'worknerve-seen-lifecycle-') {
  const root = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => { try { rmSync(root, { recursive: true, force: true, maxRetries: 3 }); } catch { /* Windows handle release */ } });
  return { root, r101: join(root, 'r101.sqlite'), req050: join(root, 'req050.sqlite'), delta: join(root, 'delta.sqlite') };
}

async function openLegacy(paths) {
  const runtime = createManagedBackendRuntime({ r101DatabasePath: paths.r101, req050DatabasePath: paths.req050 });
  assert.equal(await runtime.start(), 'started');
  return runtime;
}

async function openRecovery(paths) {
  const runtime = createManagedBackendRuntime({
    r101DatabasePath: paths.r101,
    req050DatabasePath: paths.req050,
    deltaDatabasePath: paths.delta,
    recovery: { mode: 'fail-closed' }
  });
  assert.equal(await runtime.start(), 'started');
  return runtime;
}

function reconfirm(subject, scope) {
  return Object.freeze({
    subject, scope, source: 'current-trusted-channel', authority: 'current-host-authority', fresh: true
  });
}

function recoveryAdmissionInput() {
  return {
    backup: {
      integrityCheck: 'ok', marker: { present: false }, grants: [], oldApprovals: [], oldGuards: [],
      handles: [], receipts: [], tokens: [], observations: [], riskIntents: []
    },
    current: {
      evidenceSource: 'current-trusted-host',
      continuity: 'unknown',
      currentTrustedReconfirmations: [reconfirm('A', 'R-101')],
      knownNewerEvidence: []
    }
  };
}

function dbRows(path, sql, ...parameters) {
  const database = new DatabaseSync(path, { readOnly: true });
  try {
    return database.prepare(sql).all(...parameters).map(row => Object.values(row));
  } finally {
    database.close();
  }
}

function writeDb(path, sql, ...parameters) {
  const database = new DatabaseSync(path);
  try {
    return database.prepare(sql).run(...parameters);
  } finally {
    database.close();
  }
}

function handleRows(path) {
  return dbRows(
    path,
    'SELECT rowid, handle_id, subject, auth_generation, revoked FROM personal_view_handle ORDER BY rowid ASC'
  ).map(row => ({
    rowid: Number(row[0]), handleId: String(row[1]), subject: String(row[2]),
    generation: Number(row[3]), revoked: Number(row[4])
  }));
}

function historySnapshot(path) {
  return {
    seen: dbRows(path,
      'SELECT subject, auth_generation, observation_id, evidence_version, seen_at, command, token, receipt_digest ' +
      'FROM personal_seen ORDER BY subject, auth_generation, observation_id, evidence_version'),
    receipts: dbRows(path,
      'SELECT subject, command, digest, receipt_id, requirement_id, observation_id, evidence_version, auth_generation, seen_at ' +
      'FROM personal_seen_receipt ORDER BY subject, command'),
    aliases: dbRows(path,
      'SELECT subject, command, digest, requirement_id, observation_id, evidence_version, auth_generation, seen_at, original_receipt_id ' +
      'FROM personal_seen_command_alias ORDER BY subject, command')
  };
}

async function readObservations(runtime, subject = 'A') {
  return runtime.openView(subject).query(observations);
}

function seenCommand(view, event, overrides = {}) {
  return {
    subject: 'A',
    command: 'seen-' + event.eventId,
    digest: 'seen-digest:' + event.eventId + ':' + event.evidenceVersion,
    handle: view.viewToken,
    requirementId: fx.REQUIREMENT,
    observationId: event.eventId,
    evidenceVersion: event.evidenceVersion,
    at: fx.SEEN_AT_E1,
    ...overrides
  };
}

test('SEEN-LIFECYCLE-1: >200 authorized reads keep exactly 64 active handles per subject in rowid order, newest works, evicted handles are stale with zero writes, and seen/receipt/alias/canonical history + restart remain intact', async t => {
  const paths = scratch(t);
  let runtime = await openLegacy(paths);
  try {
    fx.seedSeenSlice(runtime);
    const first = await readObservations(runtime, 'A');
    assert.equal(first.status, 'ok');
    assert.equal(first.authGeneration, 1);
    const e1 = first.events[0];
    const firstReceipt = runtime.r101().markSeen(seenCommand(first, e1, {
      command: 'life-e1', digest: 'life-e1-digest', at: '2026-12-15T02:31:00Z'
    }));
    assert.equal(firstReceipt.status, 'ok');
    assert.equal(firstReceipt.replayed, false);
    const alias = runtime.r101().markSeen(seenCommand(first, e1, {
      command: 'life-alias', digest: 'life-alias-digest', at: '2026-12-15T02:32:00Z'
    }));
    assert.deepEqual(alias, { status: 'already-seen', receipt: firstReceipt.receipt });

    const issued = [first.viewToken];
    for (let index = 0; index < 219; index += 1) {
      const view = await readObservations(runtime, 'A');
      assert.equal(view.status, 'ok');
      assert.equal(view.authGeneration, 1);
      issued.push(view.viewToken);
      if (index === 0 || index === 62 || index === 63 || index === 64 || index === 218) {
        const rows = handleRows(paths.r101);
        assert.ok(rows.length <= LIMIT, 'active handles must never exceed limit at read ' + (index + 2));
        assert.deepEqual(rows.map(row => row.handleId), issued.slice(-LIMIT));
      }
    }
    assert.equal(issued.length, 220);
    let rows = handleRows(paths.r101);
    assert.equal(rows.length, LIMIT);
    assert.ok(rows.every(row => row.subject === 'A' && row.generation === 1 && row.revoked === 0));
    assert.deepEqual(rows.map(row => row.handleId), issued.slice(-LIMIT));
    const evictedOldest = issued[0];
    assert.equal(rows.some(row => row.handleId === evictedOldest), false);
    // The oldest handle within the retained window is the next to be evicted.
    const windowOldest = rows[0].handleId;
    assert.equal(windowOldest, issued[issued.length - LIMIT]);

    // Confirm E2 with a newly issued handle; the previously newest window
    // handle can still replay its primary receipt.
    assert.equal(fx.applyReschedule(runtime, fx.E2).status, 'ok');
    const afterE2 = await readObservations(runtime, 'A');
    assert.equal(afterE2.status, 'ok');
    assert.equal(afterE2.events.length, 2);
    const newestHandle = issued[issued.length - 1];
    const replayNewest = runtime.r101().markSeen({
      ...seenCommand(first, e1, { command: 'life-e1', digest: 'life-e1-digest', at: '2026-12-15T02:31:00Z' }),
      handle: newestHandle
    });
    assert.deepEqual(replayNewest, {
      status: 'ok', command: 'life-e1', digest: 'life-e1-digest', replayed: true, receipt: firstReceipt.receipt
    });
    const e2Confirmed = runtime.r101().markSeen(seenCommand(afterE2, afterE2.events[1], {
      command: 'life-e2', digest: 'life-e2-digest', at: fx.SEEN_AT_LATE
    }));
    assert.equal(e2Confirmed.status, 'ok');
    assert.equal(e2Confirmed.replayed, false);
    assert.equal((await readObservations(runtime, 'A')).events.filter(event => event.seen).length, 2);
    const historyBefore = historySnapshot(paths.r101);
    assert.equal(historyBefore.seen.length, 2);
    assert.equal(historyBefore.receipts.length, 2);
    assert.equal(historyBefore.aliases.length, 1);
    const canonicalBefore = dbRows(paths.r101, 'SELECT command, digest, token, seq, date FROM receipt ORDER BY command');
    const factsBefore = dbRows(paths.r101, 'SELECT id, original, current FROM fact ORDER BY id');
    const eventsBefore = dbRows(paths.r101, 'SELECT seq, prior, next FROM event ORDER BY seq');
    const grantsBefore = dbRows(paths.r101, 'SELECT subject, requirementId FROM grant ORDER BY subject');

    // Evicted handles stay stale: no new seen/receipt/alias row, no new
    // confirmation, no resurrection, even with the current event version and
    // a correct command payload.
    const evictedAttempt = runtime.r101().markSeen(seenCommand(afterE2, afterE2.events[1], {
      command: 'life-evicted-attempt', digest: 'life-evicted-attempt-digest',
      handle: evictedOldest, at: '2026-12-15T08:00:00Z'
    }));
    assert.deepEqual(evictedAttempt, { status: 'stale-handle' });
    const evictedReplay = runtime.r101().markSeen({
      ...seenCommand(first, e1, { command: 'life-e1', digest: 'life-e1-digest', at: '2026-12-15T02:31:00Z' }),
      handle: evictedOldest
    });
    assert.deepEqual(evictedReplay, { status: 'stale-handle' });
    // seenReceipt has no handle parameter: historical receipts remain
    // queryable by the authorized subject, including the alias command.
    assert.deepEqual(runtime.r101().seenReceipt({ subject: 'A', command: 'life-e1' }), {
      status: 'ok', receipt: firstReceipt.receipt
    });
    assert.deepEqual(runtime.r101().seenReceipt({ subject: 'A', command: 'life-alias' }), {
      status: 'ok', receipt: firstReceipt.receipt
    });
    assert.deepEqual(historySnapshot(paths.r101), historyBefore);
    assert.deepEqual(dbRows(paths.r101, 'SELECT command, digest, token, seq, date FROM receipt ORDER BY command'), canonicalBefore);
    assert.deepEqual(dbRows(paths.r101, 'SELECT id, original, current FROM fact ORDER BY id'), factsBefore);
    assert.deepEqual(dbRows(paths.r101, 'SELECT seq, prior, next FROM event ORDER BY seq'), eventsBefore);
    assert.deepEqual(dbRows(paths.r101, 'SELECT subject, requirementId FROM grant ORDER BY subject'), grantsBefore);

    // Repeated close/reopen on the same SQLite/WAL files stays bounded and
    // preserves every history row; a fresh read evicts only the oldest active.
    let expectedHandleIds = handleRows(paths.r101).map(row => row.handleId);
    let evictedByLastRead;
    for (let cycle = 0; cycle < 3; cycle += 1) {
      assert.equal(await runtime.close(), 'closed');
      runtime = await openLegacy(paths);
      assert.deepEqual(handleRows(paths.r101).map(row => row.handleId), expectedHandleIds);
      assert.equal(handleRows(paths.r101).length, LIMIT);
      evictedByLastRead = expectedHandleIds[0];
      const read = await readObservations(runtime, 'A');
      assert.equal(read.status, 'ok');
      expectedHandleIds = [...expectedHandleIds.slice(1), read.viewToken];
      const after = handleRows(paths.r101);
      assert.equal(after.length, LIMIT);
      assert.deepEqual(after.map(row => row.handleId), expectedHandleIds);
      assert.ok(after.every(row => row.subject === 'A' && row.generation === 1 && row.revoked === 0));
      assert.deepEqual(historySnapshot(paths.r101), historyBefore);
    }
    // Oldest handle of the previous window was evicted by the last read; it is
    // stale and cannot submit even with the current event version.
    assert.deepEqual(runtime.r101().markSeen({
      ...seenCommand(afterE2, afterE2.events[1], { command: 'life-window-oldest', digest: 'life-window-oldest-digest' }),
      handle: evictedByLastRead
    }), { status: 'stale-handle' });
    assert.deepEqual(historySnapshot(paths.r101), historyBefore);
  } finally {
    await runtime.close();
  }
});

test('SEEN-LIFECYCLE-2: revocation/regrant reclaim old-generation and revoked rows immediately, keep 64 newest active handles per authorized subject, and preserve seen/receipt/alias history across cycles', async t => {
  const paths = scratch(t);
  let runtime = await openLegacy(paths);
  try {
    fx.seedSeenSlice(runtime);
    const aTokens = [];
    const bTokens = [];
    for (let index = 0; index < 80; index += 1) {
      const view = await readObservations(runtime, 'A');
      assert.equal(view.status, 'ok');
      aTokens.push(view.viewToken);
    }
    for (let index = 0; index < 80; index += 1) {
      const view = await readObservations(runtime, 'B');
      assert.equal(view.status, 'ok');
      bTokens.push(view.viewToken);
    }
    let rows = handleRows(paths.r101);
    assert.equal(rows.length, LIMIT * 2);
    assert.deepEqual(rows.filter(row => row.subject === 'A').map(row => row.handleId), aTokens.slice(-LIMIT));
    assert.deepEqual(rows.filter(row => row.subject === 'B').map(row => row.handleId), bTokens.slice(-LIMIT));
    assert.ok(rows.every(row => row.generation === 1 && row.revoked === 0));

    // Both subjects confirm E1 independently; A also creates an alias command.
    const aView = await readObservations(runtime, 'A');
    const aE1 = aView.events[0];
    const aReceipt = runtime.r101().markSeen(seenCommand(aView, aE1, {
      subject: 'A', command: 'life-a-e1', digest: 'life-a-e1-digest', at: '2026-12-15T02:31:00Z'
    }));
    assert.equal(aReceipt.status, 'ok');
    const aAlias = runtime.r101().markSeen(seenCommand(aView, aE1, {
      subject: 'A', command: 'life-a-alias', digest: 'life-a-alias-digest', at: '2026-12-15T02:32:00Z'
    }));
    assert.deepEqual(aAlias, { status: 'already-seen', receipt: aReceipt.receipt });
    const bView = await readObservations(runtime, 'B');
    const bE1 = bView.events[0];
    const bReceipt = runtime.r101().markSeen(seenCommand(bView, bE1, {
      subject: 'B', command: 'life-b-e1', digest: 'life-b-e1-digest', at: '2026-12-15T02:33:00Z'
    }));
    assert.equal(bReceipt.status, 'ok');
    const historyAfterConfirm = historySnapshot(paths.r101);
    assert.equal(historyAfterConfirm.seen.length, 2);
    assert.equal(historyAfterConfirm.receipts.length, 2);
    assert.equal(historyAfterConfirm.aliases.length, 1);
    const aOldestEvicted = aTokens[aTokens.length - LIMIT];
    assert.equal(handleRows(paths.r101).some(row => row.handleId === aOldestEvicted), false);

    // Revocation of A purges every A handle row immediately (no revoked=1 or
    // old-generation residue); B's 64 current-generation handles are untouched.
    const bWindowBefore = handleRows(paths.r101).filter(row => row.subject === 'B');
    assert.deepEqual(runtime.r101().revoke('A'), { status: 'ok' });
    rows = handleRows(paths.r101);
    assert.equal(rows.length, LIMIT);
    assert.deepEqual(rows, bWindowBefore);
    assert.equal(rows.some(row => row.subject === 'A'), false);
    assert.equal(rows.some(row => row.revoked !== 0), false);
    assert.deepEqual(dbRows(paths.r101, 'SELECT auth_generation FROM personal_subject WHERE subject = ?', 'A'), [[2]]);
    assert.deepEqual(await readObservations(runtime, 'A'), unavailable);
    // Old A token cannot submit while revoked and the missing/purged row does
    // not change the established unavailable/conflict semantics.
    assert.deepEqual(runtime.r101().markSeen(seenCommand(aView, aE1, {
      subject: 'A', command: 'life-a-after-revoke', digest: 'life-a-after-revoke-digest'
    })), unavailable);
    assert.deepEqual(runtime.r101().seenReceipt({ subject: 'A', command: 'life-a-e1' }), unavailable);
    assert.deepEqual(historySnapshot(paths.r101), historyAfterConfirm);

    // B remains operational; its oldest active handle is evicted on the next
    // read while the newest can still act, and its alias command is durable.
    const bRead = await readObservations(runtime, 'B');
    assert.equal(bRead.status, 'ok');
    assert.equal(bRead.authGeneration, 1);
    assert.equal(bRead.events[0].seen, true);
    assert.equal(handleRows(paths.r101).length, LIMIT);
    const bOldest = bWindowBefore[0].handleId;
    assert.equal(handleRows(paths.r101).some(row => row.handleId === bOldest), false);
    const bAlias = runtime.r101().markSeen(seenCommand(bRead, bE1, {
      subject: 'B', command: 'life-b-alias', digest: 'life-b-alias-digest', at: '2026-12-15T02:34:00Z'
    }));
    assert.deepEqual(bAlias, { status: 'already-seen', receipt: bReceipt.receipt });
    assert.deepEqual(runtime.r101().seenReceipt({ subject: 'B', command: 'life-b-alias' }), {
      status: 'ok', receipt: bReceipt.receipt
    });

    // Regrant A -> generation 3. Old-generation handles were already reclaimed;
    // old tokens stay stale, old seen/alias history is queryable but not
    // replayed as current, and a new baseline starts unseen.
    assert.equal(runtime.r101().grant('A').authGeneration, 3);
    rows = handleRows(paths.r101);
    assert.equal(rows.some(row => row.subject === 'A'), false);
    assert.equal(rows.length, LIMIT);
    assert.deepEqual(runtime.r101().markSeen(seenCommand(aView, aE1, {
      subject: 'A', command: 'life-a-old-handle', digest: 'life-a-old-handle-digest'
    })), { status: 'stale-handle' });
    assert.deepEqual(runtime.r101().seenReceipt({ subject: 'A', command: 'life-a-e1' }), {
      status: 'ok', receipt: aReceipt.receipt
    });
    assert.deepEqual(runtime.r101().seenReceipt({ subject: 'A', command: 'life-a-alias' }), {
      status: 'ok', receipt: aReceipt.receipt
    });
    const freshA = await readObservations(runtime, 'A');
    assert.equal(freshA.status, 'ok');
    assert.equal(freshA.authGeneration, 3);
    assert.equal(freshA.events[0].seen, false);
    assert.equal(freshA.seenCount, 0);
    // Reusing the old alias command through the new handle is still a conflict
    // (generation 1 vs 3); the new generation needs its own explicit command.
    assert.deepEqual(runtime.r101().markSeen(seenCommand(freshA, freshA.events[0], {
      subject: 'A', command: 'life-a-alias', digest: 'life-a-alias-digest', at: '2026-12-15T02:32:00Z'
    })), { status: 'conflict' });
    const freshReceipt = runtime.r101().markSeen(seenCommand(freshA, freshA.events[0], {
      subject: 'A', command: 'life-a-e1-gen3', digest: 'life-a-e1-gen3-digest', at: '2026-12-15T03:00:00Z'
    }));
    assert.equal(freshReceipt.status, 'ok');
    assert.equal(freshReceipt.replayed, false);
    assert.equal(freshReceipt.receipt.authGeneration, 3);
    assert.notEqual(freshReceipt.receipt.receiptId, aReceipt.receipt.receiptId);

    // Generation-3 large read volume: A active handles capped at 64 gen3, B
    // active handles capped at 64 gen1, zero revoked/old rows, all history intact.
    const gen3Tokens = [freshA.viewToken];
    for (let index = 0; index < 149; index += 1) {
      const view = await readObservations(runtime, 'A');
      assert.equal(view.status, 'ok');
      assert.equal(view.authGeneration, 3);
      gen3Tokens.push(view.viewToken);
    }
    rows = handleRows(paths.r101);
    assert.equal(rows.filter(row => row.subject === 'A').length, LIMIT);
    assert.equal(rows.filter(row => row.subject === 'B').length, LIMIT);
    assert.equal(rows.length, LIMIT * 2);
    assert.ok(rows.every(row => row.revoked === 0));
    assert.ok(rows.filter(row => row.subject === 'A').every(row => row.generation === 3));
    assert.ok(rows.filter(row => row.subject === 'B').every(row => row.generation === 1));
    assert.deepEqual(rows.filter(row => row.subject === 'A').map(row => row.handleId), gen3Tokens.slice(-LIMIT));
    const historyAfterAll = historySnapshot(paths.r101);
    assert.equal(historyAfterAll.seen.length, 3);
    assert.equal(historyAfterAll.receipts.length, 3);
    assert.equal(historyAfterAll.aliases.length, 2);
    assert.ok(historyAfterAll.seen.some(row => row[0] === 'A' && row[1] === 1 && row[5] === 'life-a-e1'));
    assert.ok(historyAfterAll.seen.some(row => row[0] === 'A' && row[1] === 3 && row[5] === 'life-a-e1-gen3'));
    assert.ok(historyAfterAll.seen.some(row => row[0] === 'B' && row[1] === 1 && row[5] === 'life-b-e1'));
    assert.ok(historyAfterAll.aliases.some(row => row[0] === 'A' && row[1] === 'life-a-alias' && row[8] === aReceipt.receipt.receiptId));
    assert.ok(historyAfterAll.aliases.some(row => row[0] === 'B' && row[1] === 'life-b-alias' && row[8] === bReceipt.receipt.receiptId));
    // Evicted gen-3 handle is stale; history query by command still resolves.
    const gen3Evicted = gen3Tokens[0];
    assert.deepEqual(runtime.r101().markSeen(seenCommand(freshA, freshA.events[0], {
      subject: 'A', command: 'life-a-gen3-evicted', digest: 'life-a-gen3-evicted-digest',
      handle: gen3Evicted, at: '2026-12-15T04:00:00Z'
    })), { status: 'stale-handle' });
    assert.deepEqual(runtime.r101().seenReceipt({ subject: 'A', command: 'life-a-e1-gen3' }), {
      status: 'ok', receipt: freshReceipt.receipt
    });
    assert.deepEqual(historySnapshot(paths.r101), historyAfterAll);

    // Restart keeps both subjects bounded and all histories addressable; next
    // read trims only the oldest active handle of the reading subject.
    assert.equal(await runtime.close(), 'closed');
    runtime = await openLegacy(paths);
    rows = handleRows(paths.r101);
    assert.equal(rows.length, LIMIT * 2);
    assert.equal(rows.filter(row => row.subject === 'A').length, LIMIT);
    assert.equal(rows.filter(row => row.subject === 'B').length, LIMIT);
    const beforeAReadIds = rows.filter(row => row.subject === 'A').map(row => row.handleId);
    const nextA = await readObservations(runtime, 'A');
    assert.equal(nextA.status, 'ok');
    const afterARead = handleRows(paths.r101).filter(row => row.subject === 'A');
    assert.equal(afterARead.length, LIMIT);
    assert.deepEqual(afterARead.map(row => row.handleId), [...beforeAReadIds.slice(1), nextA.viewToken]);
    assert.deepEqual(historySnapshot(paths.r101), historyAfterAll);
  } finally {
    await runtime.close();
  }
});

test('SEEN-LIFECYCLE-3: a failed readPersonal insert rolls back handle eviction with no partial state; open trims legacy over-cap active rows and purges revoked/old-generation rows while histories stay intact', async t => {
  const paths = scratch(t);
  let runtime = await openLegacy(paths);
  try {
    fx.seedSeenSlice(runtime);
    const first = await readObservations(runtime, 'A');
    const e1 = first.events[0];
    const confirmed = runtime.r101().markSeen(seenCommand(first, e1, {
      command: 'life-rb-e1', digest: 'life-rb-e1-digest', at: '2026-12-15T02:31:00Z'
    }));
    assert.equal(confirmed.status, 'ok');
    const alias = runtime.r101().markSeen(seenCommand(first, e1, {
      command: 'life-rb-alias', digest: 'life-rb-alias-digest', at: '2026-12-15T02:32:00Z'
    }));
    assert.deepEqual(alias, { status: 'already-seen', receipt: confirmed.receipt });
    for (let index = 0; index < 70; index += 1) {
      assert.equal((await readObservations(runtime, 'A')).status, 'ok');
    }
    const before = handleRows(paths.r101);
    assert.equal(before.length, LIMIT);
    const historyBefore = historySnapshot(paths.r101);
    assert.equal(historyBefore.seen.length, 1);
    assert.equal(historyBefore.receipts.length, 1);
    assert.equal(historyBefore.aliases.length, 1);

    // Force the insert (after eviction in the same transaction) to fail using
    // a synthetic trigger only in this temporary database.
    writeDb(paths.r101,
      "CREATE TRIGGER synthetic_fail_personal_handle_insert BEFORE INSERT ON personal_view_handle " +
      "WHEN NEW.subject = 'A' BEGIN SELECT RAISE(ABORT, 'synthetic-insert-failure'); END");
    const failed = await readObservations(runtime, 'A');
    assert.deepEqual(failed, unavailable);
    writeDb(paths.r101, 'DROP TRIGGER synthetic_fail_personal_handle_insert');
    // Eviction and insert were in one BEGIN IMMEDIATE transaction: identical
    // handle rows and history survive the failed read with no partial state.
    assert.deepEqual(handleRows(paths.r101), before);
    assert.deepEqual(historySnapshot(paths.r101), historyBefore);

    // Next read succeeds: oldest active row is evicted, new handle is retained.
    const recoveredRead = await readObservations(runtime, 'A');
    assert.equal(recoveredRead.status, 'ok');
    const afterRecovery = handleRows(paths.r101);
    assert.equal(afterRecovery.length, LIMIT);
    assert.equal(afterRecovery.some(row => row.handleId === before[0].handleId), false);
    assert.equal(afterRecovery[afterRecovery.length - 1].handleId, recoveredRead.viewToken);
    assert.deepEqual(afterRecovery.slice(0, -1).map(row => row.handleId), before.slice(1).map(row => row.handleId));
    assert.deepEqual(historySnapshot(paths.r101), historyBefore);
    assert.deepEqual(runtime.r101().markSeen({
      ...seenCommand(first, e1, { command: 'life-rb-evicted', digest: 'life-rb-evicted-digest', at: '2026-12-15T02:40:00Z' }),
      handle: before[0].handleId
    }), { status: 'stale-handle' });
    assert.deepEqual(historySnapshot(paths.r101), historyBefore);

    // Simulate an older temporary database with over-cap active rows plus
    // revoked/old-generation residue. Reopen trims/purges immediately while
    // preserving seen/receipt/alias history, and old tokens remain stale.
    assert.equal(await runtime.close(), 'closed');
    const database = new DatabaseSync(paths.r101);
    try {
      const insert = database.prepare(
        'INSERT INTO personal_view_handle(handle_id, subject, auth_generation, revoked) VALUES (?, ?, ?, ?)'
      );
      for (let index = 0; index < 50; index += 1) {
        insert.run('legacy-active-' + String(index).padStart(2, '0'), 'A', 1, 0);
      }
      insert.run('legacy-revoked-a', 'A', 1, 1);
      insert.run('legacy-oldgen-b', 'B', 9, 0);
      insert.run('legacy-ungranted-c', 'C', 1, 0);
    } finally {
      database.close();
    }
    assert.equal(handleRows(paths.r101).length, LIMIT + 50 + 3);
    runtime = await openLegacy(paths);
    const reopened = handleRows(paths.r101);
    assert.equal(reopened.length, LIMIT, 'open cleanup bounds active rows and removes residue');
    assert.ok(reopened.every(row => row.subject === 'A' && row.generation === 1 && row.revoked === 0));
    assert.equal(reopened.some(row => row.handleId === 'legacy-revoked-a' || row.handleId === 'legacy-oldgen-b' || row.handleId === 'legacy-ungranted-c'), false);
    assert.equal(reopened.some(row => row.handleId === before[0].handleId), false);
    assert.deepEqual(historySnapshot(paths.r101), historyBefore);
    // The retained newest legacy active rows plus next new handle stay stable.
    const beforeNext = handleRows(paths.r101).map(row => row.handleId);
    const nextRead = await readObservations(runtime, 'A');
    assert.equal(nextRead.status, 'ok');
    assert.deepEqual(handleRows(paths.r101).map(row => row.handleId), [...beforeNext.slice(1), nextRead.viewToken]);
    assert.deepEqual(historySnapshot(paths.r101), historyBefore);
  } finally {
    await runtime.close();
  }
});

test('SEEN-LIFECYCLE-4: recovery-aware blocked start and repeated fresh admissions fence/clean old handles in bounds, repeated fresh reads stay <=64, and legacy seen/receipt/alias history is never deleted or replayed as current', async t => {
  const paths = scratch(t);
  // Legacy pre-recovery state with confirmed seen + alias and a live handle.
  let legacy = await openLegacy(paths);
  let legacyHandleToken;
  let legacyReceipt;
  try {
    fx.seedSeenSlice(legacy);
    const before = await readObservations(legacy, 'A');
    assert.equal(before.status, 'ok');
    assert.equal(before.authGeneration, 1);
    legacyHandleToken = before.viewToken;
    const confirmed = legacy.r101().markSeen(seenCommand(before, before.events[0], {
      command: 'life-rec-legacy-e1', digest: 'life-rec-legacy-e1-digest', at: '2026-12-15T02:31:00Z'
    }));
    assert.equal(confirmed.status, 'ok');
    legacyReceipt = confirmed.receipt;
    const alias = legacy.r101().markSeen(seenCommand(before, before.events[0], {
      command: 'life-rec-legacy-alias', digest: 'life-rec-legacy-alias-digest', at: '2026-12-15T02:32:00Z'
    }));
    assert.deepEqual(alias, { status: 'already-seen', receipt: legacyReceipt });
    for (let index = 0; index < 80; index += 1) {
      assert.equal((await readObservations(legacy, 'A')).status, 'ok');
    }
    assert.equal(handleRows(paths.r101).length, LIMIT);
  } finally {
    assert.equal(await legacy.close(), 'closed');
  }
  const legacyHistory = historySnapshot(paths.r101);
  assert.equal(legacyHistory.seen.length, 1);
  assert.equal(legacyHistory.receipts.length, 1);
  assert.equal(legacyHistory.aliases.length, 1);

  let runtime = await openRecovery(paths);
  try {
    let state = runtime.recovery().state();
    assert.equal(state.status, 'blocked');
    assert.equal(state.recoveryIncarnation, 1);
    // Blocked recovery start immediately fences and purges every old handle;
    // raw grants are withdrawn, but personal history stays intact.
    assert.equal(handleRows(paths.r101).length, 0);
    assert.deepEqual(dbRows(paths.r101, 'SELECT subject FROM grant'), []);
    assert.deepEqual(historySnapshot(paths.r101), legacyHistory);
    assert.deepEqual(runtime.r101().markSeen({
      ...seenCommand({ viewToken: legacyHandleToken }, { eventId: 'r101:R-101:reschedule:1', evidenceVersion: legacyReceipt.evidenceVersion }),
      handle: legacyHandleToken, command: 'life-rec-legacy-e1', digest: 'life-rec-legacy-e1-digest', at: '2026-12-15T02:31:00Z'
    }), unavailable);

    // Explicit fresh admission: new generation, old tokens stale, old seen
    // history not current; old receipt/alias remain queryable as history.
    const admitted = runtime.recovery().admit(recoveryAdmissionInput());
    assert.equal(admitted.decision, 'fresh-baseline-only');
    state = runtime.recovery().state();
    assert.equal(state.status, 'fresh-baseline-only');
    assert.equal(state.recoveryIncarnation, 2);
    assert.equal(handleRows(paths.r101).length, 0);
    const fresh = await readObservations(runtime, 'A');
    assert.equal(fresh.status, 'ok');
    assert.ok(fresh.authGeneration > 1);
    assert.equal(fresh.events[0].seen, false);
    assert.equal(fresh.seenCount, 0);
    assert.deepEqual(runtime.r101().markSeen({
      ...seenCommand(fresh, fresh.events[0], { command: 'life-rec-old-token', digest: 'life-rec-old-token-digest' }),
      handle: legacyHandleToken
    }), { status: 'stale-handle' });
    assert.deepEqual(runtime.r101().seenReceipt({ subject: 'A', command: 'life-rec-legacy-e1' }), {
      status: 'ok', receipt: legacyReceipt
    });
    assert.deepEqual(runtime.r101().seenReceipt({ subject: 'A', command: 'life-rec-legacy-alias' }), {
      status: 'ok', receipt: legacyReceipt
    });
    const freshConfirm = runtime.r101().markSeen(seenCommand(fresh, fresh.events[0], {
      command: 'life-rec-fresh-e1', digest: 'life-rec-fresh-e1-digest', at: '2026-12-15T04:00:00Z'
    }));
    assert.equal(freshConfirm.status, 'ok');
    assert.equal(freshConfirm.replayed, false);
    assert.notEqual(freshConfirm.receipt.receiptId, legacyReceipt.receiptId);
    assert.ok(freshConfirm.receipt.authGeneration > legacyReceipt.authGeneration);
    const freshAlias = runtime.r101().markSeen(seenCommand(fresh, fresh.events[0], {
      command: 'life-rec-fresh-alias', digest: 'life-rec-fresh-alias-digest', at: '2026-12-15T04:01:00Z'
    }));
    assert.deepEqual(freshAlias, { status: 'already-seen', receipt: freshConfirm.receipt });
    const historyFresh = historySnapshot(paths.r101);
    assert.equal(historyFresh.seen.length, 2);
    assert.equal(historyFresh.receipts.length, 2);
    assert.equal(historyFresh.aliases.length, 2);
    assert.ok(historyFresh.seen.some(row => row[5] === 'life-rec-legacy-e1'));
    assert.ok(historyFresh.seen.some(row => row[5] === 'life-rec-fresh-e1'));

    // Repeated fresh reads stay bounded at 64 active handles for the current
    // generation, with the oldest fresh token evicted and history intact.
    const freshWindow = [fresh.viewToken];
    for (let index = 0; index < 199; index += 1) {
      const view = await readObservations(runtime, 'A');
      assert.equal(view.status, 'ok');
      assert.equal(view.authGeneration, fresh.authGeneration);
      freshWindow.push(view.viewToken);
    }
    let rows = handleRows(paths.r101);
    assert.equal(rows.length, LIMIT);
    assert.ok(rows.every(row => row.subject === 'A' && row.generation === fresh.authGeneration && row.revoked === 0));
    assert.deepEqual(rows.map(row => row.handleId), freshWindow.slice(-LIMIT));
    assert.deepEqual(historySnapshot(paths.r101), historyFresh);
    const freshEvicted = freshWindow[0];
    assert.deepEqual(runtime.r101().markSeen(seenCommand(fresh, fresh.events[0], {
      command: 'life-rec-evicted', digest: 'life-rec-evicted-digest', handle: freshEvicted, at: '2026-12-15T05:00:00Z'
    })), { status: 'stale-handle' });
    assert.deepEqual(historySnapshot(paths.r101), historyFresh);

    // A second explicit fresh admission rotates generation/incarnation and
    // purges all prior fresh handles; history survives and new reads are
    // bounded again.
    const readmitted = runtime.recovery().admit(recoveryAdmissionInput());
    assert.equal(readmitted.decision, 'fresh-baseline-only');
    state = runtime.recovery().state();
    assert.equal(state.status, 'fresh-baseline-only');
    assert.equal(state.recoveryIncarnation, 3);
    assert.equal(handleRows(paths.r101).length, 0);
    assert.deepEqual(runtime.r101().markSeen({
      ...seenCommand(fresh, fresh.events[0], { command: 'life-rec-after-readmit', digest: 'life-rec-after-readmit-digest' }),
      handle: freshWindow[freshWindow.length - 1]
    }), { status: 'stale-handle' });
    const readmittedBaseline = await readObservations(runtime, 'A');
    assert.equal(readmittedBaseline.status, 'ok');
    assert.equal(readmittedBaseline.events[0].seen, false);
    assert.ok(readmittedBaseline.authGeneration > fresh.authGeneration);
    const readmittedWindow = [readmittedBaseline.viewToken];
    for (let index = 0; index < 99; index += 1) {
      const view = await readObservations(runtime, 'A');
      assert.equal(view.status, 'ok');
      readmittedWindow.push(view.viewToken);
    }
    rows = handleRows(paths.r101);
    assert.equal(rows.length, LIMIT);
    assert.ok(rows.every(row => row.generation === readmittedBaseline.authGeneration && row.revoked === 0));
    assert.deepEqual(rows.map(row => row.handleId), readmittedWindow.slice(-LIMIT));
    assert.deepEqual(historySnapshot(paths.r101), historyFresh);

    // Restart recovery-aware: option A starts blocked, fences/purges handles,
    // keeps history, and requires another explicit admit for a bounded fresh.
    assert.equal(await runtime.close(), 'closed');
    runtime = await openRecovery(paths);
    assert.equal(runtime.recovery().state().status, 'blocked');
    assert.equal(runtime.recovery().state().recoveryIncarnation, 4);
    assert.equal(handleRows(paths.r101).length, 0);
    assert.deepEqual(dbRows(paths.r101, 'SELECT subject FROM grant'), []);
    assert.deepEqual(historySnapshot(paths.r101), historyFresh);
    const reopenedAdmit = runtime.recovery().admit(recoveryAdmissionInput());
    assert.equal(reopenedAdmit.decision, 'fresh-baseline-only');
    assert.equal(runtime.recovery().state().recoveryIncarnation, 5);
    const reopenedBaseline = await readObservations(runtime, 'A');
    assert.equal(reopenedBaseline.status, 'ok');
    assert.equal(reopenedBaseline.events[0].seen, false);
    assert.ok(reopenedBaseline.authGeneration > readmittedBaseline.authGeneration);
    for (let index = 0; index < 80; index += 1) {
      assert.equal((await readObservations(runtime, 'A')).status, 'ok');
    }
    rows = handleRows(paths.r101);
    assert.equal(rows.length, LIMIT);
    assert.ok(rows.every(row => row.generation === reopenedBaseline.authGeneration && row.revoked === 0));
    assert.deepEqual(historySnapshot(paths.r101), historyFresh);
  } finally {
    await runtime.close();
  }
});
