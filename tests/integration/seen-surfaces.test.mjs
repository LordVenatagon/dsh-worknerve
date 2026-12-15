import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createManagedBackendRuntime } from '@worknerve/dsh-plugin/backend';
import * as fx from '../fixtures/seen-surfaces.mjs';

const observations = { capability: fx.OBSERVATIONS_CAPABILITY, requirementId: fx.REQUIREMENT };
const timelineTarget = { capability: fx.TIMELINE_CAPABILITY, requirementId: fx.REQUIREMENT };
const riskQuery = { capability: fx.RISK_CAPABILITY, requirementId: fx.RISK_REQUIREMENT };
const unavailable = { status: 'unavailable' };
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const versionPattern = /^ev1:[0-9a-f]{16}$/;

function scratch(t) {
  const root = mkdtempSync(join(tmpdir(), 'worknerve-seen-'));
  t.after(() => { try { rmSync(root, { recursive: true, force: true, maxRetries: 3 }); } catch { /* Windows handle release */ } });
  return { root, r101: join(root, 'r101.sqlite'), req050: join(root, 'req050.sqlite') };
}

async function open(paths) {
  const runtime = createManagedBackendRuntime({
    r101DatabasePath: paths.r101,
    req050DatabasePath: paths.req050
  });
  assert.equal(await runtime.start(), 'started');
  return runtime;
}

function dbRows(path, sql, ...parameters) {
  const database = new DatabaseSync(path);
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

function seenRows(path) {
  return dbRows(path, 'SELECT subject, auth_generation, observation_id, evidence_version, seen_at, command FROM personal_seen ORDER BY subject, auth_generation, observation_id');
}

function receiptRows(path) {
  return dbRows(path, 'SELECT subject, command, digest, receipt_id, observation_id, evidence_version, auth_generation, seen_at FROM personal_seen_receipt ORDER BY subject, command');
}

function factRows(path) {
  return {
    fact: dbRows(path, 'SELECT id, original, current FROM fact ORDER BY id'),
    events: dbRows(path, 'SELECT seq, prior, next FROM event ORDER BY seq'),
    receipts: dbRows(path, 'SELECT command, digest, token, seq, date FROM receipt ORDER BY command')
  };
}

async function readObservations(runtime, subject = 'A') {
  return runtime.openView(subject).query(observations);
}

async function readRisk(runtime, subject = 'A') {
  return runtime.openView(subject).query(riskQuery);
}

function seenCommand(projection, event, overrides = {}) {
  return {
    subject: 'A',
    command: 'seen-' + event.eventId,
    digest: 'seen-digest:' + event.eventId + ':' + event.evidenceVersion,
    handle: projection.viewToken,
    requirementId: fx.REQUIREMENT,
    observationId: event.eventId,
    evidenceVersion: event.evidenceVersion,
    at: fx.SEEN_AT_E1,
    ...overrides
  };
}

test('#70 dual-view interleaved explicit seen syncs through one persistent personal record, replays the same receipt after response loss, and survives runtime restart while risk stays independent', async t => {
  const paths = scratch(t);
  let runtime = await open(paths);
  try {
    fx.seedSeenSlice(runtime);
    const factBefore = factRows(paths.r101);
    const riskBefore = await readRisk(runtime, 'A');
    assert.equal(riskBefore.status, 'ok');
    assert.equal(riskBefore.risks.length, 1);
    assert.equal(riskBefore.risks[0].targetId, 'DEP-7');
    assert.equal(riskBefore.risks[0].signal.truth, 'true');
    assert.equal(riskBefore.risks[0].episode.status, 'active');
    assert.equal(riskBefore.risks[0].attention.eligibility, 'eligible');
    assert.equal(riskBefore.notificationCandidates.length, 1);
    assert.equal(riskBefore.notificationCandidates[0].status, 'pending');
    assert.deepEqual(riskBefore.notificationCandidates[0].reasonCode, 'immediate-failure');

    // List view and detail view each hold their own authorized view handle.
    const list = await readObservations(runtime, 'A');
    const detail = await readObservations(runtime, 'A');
    assert.equal(list.status, 'ok');
    assert.equal(detail.status, 'ok');
    assert.match(list.viewToken, uuidPattern);
    assert.match(detail.viewToken, uuidPattern);
    assert.notEqual(list.viewToken, detail.viewToken);
    assert.equal(list.subject, 'A');
    assert.equal(list.requirementId, 'R-101');
    assert.equal(list.authGeneration, 1);
    assert.equal(list.events.length, 1);
    assert.equal(list.seenCount, 0);
    assert.equal(list.unseenCount, 1);
    const e1 = list.events[0];
    assert.equal(e1.eventId, 'r101:R-101:reschedule:1');
    assert.match(e1.evidenceVersion, versionPattern);
    assert.equal(e1.prior, '2026-12-18');
    assert.equal(e1.next, '2026-12-20');
    assert.equal(e1.occurredAt, fx.E1.occurredAt);
    assert.equal(e1.seen, false);
    assert.deepEqual(detail.events, list.events);
    // Reading (rendering, opening list/detail, receiving a frame) never marks seen.
    assert.equal(seenRows(paths.r101).length, 0);
    assert.equal(receiptRows(paths.r101).length, 0);

    // Explicit view from the list view: one command, one confirmation.
    const command = seenCommand(list, e1, { command: 'seen-e1-list', digest: 'seen-e1-list-digest' });
    const marked = runtime.r101().markSeen(command);
    assert.equal(marked.status, 'ok');
    assert.equal(marked.replayed, false);
    assert.equal(marked.command, 'seen-e1-list');
    assert.equal(marked.digest, 'seen-e1-list-digest');
    assert.equal(marked.receipt.command, 'seen-e1-list');
    assert.equal(marked.receipt.observationId, e1.eventId);
    assert.equal(marked.receipt.evidenceVersion, e1.evidenceVersion);
    assert.equal(marked.receipt.authGeneration, 1);
    assert.equal(marked.receipt.subject, 'A');
    assert.equal(marked.receipt.seenAt, '2026-12-15T02:31:00.000Z');
    assert.match(marked.receipt.receiptId, uuidPattern);

    // Detail view now sees the same event as seen without another confirmation.
    const detailAfter = await readObservations(runtime, 'A');
    assert.equal(detailAfter.status, 'ok');
    assert.notEqual(detailAfter.viewToken, detail.viewToken);
    assert.equal(detailAfter.events[0].seen, true);
    assert.equal(detailAfter.events[0].seenAt, '2026-12-15T02:31:00.000Z');
    assert.equal(detailAfter.seenCount, 1);
    assert.equal(detailAfter.unseenCount, 0);
    assert.equal(detailAfter.events[0].evidenceVersion, e1.evidenceVersion);
    assert.equal(seenRows(paths.r101).length, 1);
    assert.equal(receiptRows(paths.r101).length, 1);

    // Independent risk projection and canonical facts are untouched by seen.
    assert.deepEqual(await readRisk(runtime, 'A'), riskBefore);
    assert.deepEqual(factRows(paths.r101), factBefore);
    const timeline = await runtime.openView('A').query(timelineTarget);
    assert.equal(timeline.status, 'ok');
    assert.equal(timeline.items[0].schedule.current, '2026-12-20');

    // Response lost: look up the same command's durable receipt and replay the
    // exact command; both return the original receipt, nothing is duplicated.
    const lookup = runtime.r101().seenReceipt({ subject: 'A', command: 'seen-e1-list' });
    assert.deepEqual(lookup, { status: 'ok', receipt: marked.receipt });
    const replay = runtime.r101().markSeen(command);
    assert.deepEqual(replay, {
      status: 'ok', command: 'seen-e1-list', digest: 'seen-e1-list-digest', replayed: true, receipt: marked.receipt
    });
    assert.equal(seenRows(paths.r101).length, 1);
    assert.equal(receiptRows(paths.r101).length, 1);
    assert.equal((await readObservations(runtime, 'A')).events[0].seen, true);

    // A new command for the already confirmed exact event returns the original
    // receipt and does not create a second confirmation.
    const duplicate = runtime.r101().markSeen(seenCommand(detailAfter, e1, {
      command: 'seen-e1-detail-again', digest: 'seen-e1-detail-again-digest', at: '2026-12-15T02:32:00Z'
    }));
    assert.deepEqual(duplicate, { status: 'already-seen', receipt: marked.receipt });
    assert.equal(seenRows(paths.r101).length, 1);
    assert.equal(receiptRows(paths.r101).length, 1);

    // Another authorized subject has a separate personal record/seen state.
    assert.equal(runtime.r101().grant('B').status, 'ok');
    const bBefore = await readObservations(runtime, 'B');
    assert.equal(bBefore.status, 'ok');
    assert.equal(bBefore.subject, 'B');
    assert.equal(bBefore.events.length, 1);
    assert.equal(bBefore.events[0].seen, false);
    assert.equal(bBefore.seenCount, 0);
    assert.equal(bBefore.unseenCount, 1);
    assert.deepEqual(seenRows(paths.r101).filter(row => row[0] === 'B'), []);

    // Close/reopen the runtime on the same SQLite databases: A keeps seen and
    // the receipt; B keeps unseen; risk remains the same active/candidate risk.
    assert.equal(await runtime.close(), 'closed');
    runtime = await open(paths);
    const aAfterRestart = await readObservations(runtime, 'A');
    assert.equal(aAfterRestart.status, 'ok');
    assert.equal(aAfterRestart.events[0].seen, true);
    assert.equal(aAfterRestart.events[0].seenAt, '2026-12-15T02:31:00.000Z');
    assert.equal(aAfterRestart.seenCount, 1);
    assert.equal(aAfterRestart.unseenCount, 0);
    assert.deepEqual(runtime.r101().seenReceipt({ subject: 'A', command: 'seen-e1-list' }), { status: 'ok', receipt: marked.receipt });
    const bAfterRestart = await readObservations(runtime, 'B');
    assert.equal(bAfterRestart.events[0].seen, false);
    assert.equal(bAfterRestart.seenCount, 0);
    assert.deepEqual(await readRisk(runtime, 'A'), riskBefore);
    assert.deepEqual(factRows(paths.r101), factBefore);
  } finally {
    await runtime.close();
  }
});

test('#70 late E1 confirmation after E2 arrives confirms only E1, keeps E2 unseen, keeps persistent risk and its pending new follow-up, and never touches B', async t => {
  const paths = scratch(t);
  const runtime = await open(paths);
  t.after(() => runtime.close());
  fx.seedSeenSlice(runtime);
  assert.equal(runtime.r101().grant('B').status, 'ok');

  // Both views first show only E1; no explicit command has been sent.
  const listHandle = await readObservations(runtime, 'A');
  const detailHandle = await readObservations(runtime, 'A');
  assert.equal(listHandle.events.length, 1);
  assert.equal(listHandle.events[0].seen, false);
  assert.equal(detailHandle.events[0].seen, false);
  // Repeated renders/queries, timeline refresh and risk reads do not mark seen.
  await readObservations(runtime, 'A');
  await readObservations(runtime, 'A');
  await runtime.openView('A').query(timelineTarget);
  await readRisk(runtime, 'A');
  assert.equal(seenRows(paths.r101).length, 0);
  assert.equal(receiptRows(paths.r101).length, 0);

  // E2 (a second, independent reschedule occurrence) arrives after E1 was shown.
  const second = fx.applyReschedule(runtime, fx.E2);
  assert.equal(second.status, 'ok');
  const riskBeforeLate = await readRisk(runtime, 'A');
  const bBefore = await readObservations(runtime, 'B');

  const expanded = await readObservations(runtime, 'A');
  assert.equal(expanded.status, 'ok');
  assert.equal(expanded.events.length, 2);
  const e1 = expanded.events[0];
  const e2 = expanded.events[1];
  assert.equal(e1.eventId, 'r101:R-101:reschedule:1');
  assert.equal(e2.eventId, 'r101:R-101:reschedule:2');
  assert.equal(e1.evidenceVersion, listHandle.events[0].evidenceVersion);
  assert.notEqual(e1.evidenceVersion, e2.evidenceVersion);
  assert.equal(e2.prior, '2026-12-20');
  assert.equal(e2.next, '2026-12-22');
  assert.equal(e2.occurredAt, fx.E2.occurredAt);
  assert.equal(e2.seen, false);
  assert.equal(expanded.unseenCount, 2);
  assert.equal(expanded.seenCount, 0);

  // Only E1's exact shown version can be confirmed with E1's version; E2's
  // evidence version rejects E1's version as stale.
  const wrongVersion = runtime.r101().markSeen(seenCommand(expanded, e2, {
    command: 'seen-wrong-version', digest: 'seen-wrong-version-digest', evidenceVersion: e1.evidenceVersion
  }));
  assert.deepEqual(wrongVersion, { status: 'stale-version' });
  assert.equal(seenRows(paths.r101).length, 0);
  assert.equal(receiptRows(paths.r101).length, 0);

  // Late E1 confirmation uses the earlier list handle (issued before E2) and
  // E1's unchanged evidence version; it must succeed for E1 only.
  const late = runtime.r101().markSeen(seenCommand(listHandle, e1, {
    command: 'seen-e1-late', digest: 'seen-e1-late-digest', at: fx.SEEN_AT_LATE
  }));
  assert.equal(late.status, 'ok');
  assert.equal(late.replayed, false);
  assert.equal(late.receipt.observationId, e1.eventId);
  assert.equal(late.receipt.evidenceVersion, e1.evidenceVersion);
  assert.equal(late.receipt.seenAt, '2026-12-15T07:00:00.000Z');
  // A response-lost replay of that same late E1 command returns the original
  // receipt and still confirms only E1: E2 remains unseen.
  const lateReplay = runtime.r101().markSeen(seenCommand(listHandle, e1, {
    command: 'seen-e1-late', digest: 'seen-e1-late-digest', at: fx.SEEN_AT_LATE
  }));
  assert.deepEqual(lateReplay, {
    status: 'ok', command: 'seen-e1-late', digest: 'seen-e1-late-digest', replayed: true, receipt: late.receipt
  });
  assert.deepEqual(runtime.r101().seenReceipt({ subject: 'A', command: 'seen-e1-late' }), {
    status: 'ok', receipt: late.receipt
  });
  assert.equal(seenRows(paths.r101).length, 1);
  assert.equal(receiptRows(paths.r101).length, 1);

  const afterLate = await readObservations(runtime, 'A');
  assert.equal(afterLate.events.length, 2);
  assert.equal(afterLate.events.find(event => event.eventId === e1.eventId).seen, true);
  assert.equal(afterLate.events.find(event => event.eventId === e2.eventId).seen, false);
  assert.equal(afterLate.seenCount, 1);
  assert.equal(afterLate.unseenCount, 1);
  assert.equal('seenAt' in afterLate.events.find(event => event.eventId === e2.eventId), false);
  assert.equal(seenRows(paths.r101).length, 1);
  assert.equal(receiptRows(paths.r101).length, 1);

  // The persistent #67 risk projection is exactly unchanged: still active,
  // true, eligible and carrying its pending local candidate/new follow-up.
  const riskAfterLate = await readRisk(runtime, 'A');
  assert.deepEqual(riskAfterLate, riskBeforeLate);
  assert.equal(riskAfterLate.risks[0].signal.truth, 'true');
  assert.equal(riskAfterLate.risks[0].episode.status, 'active');
  assert.equal(riskAfterLate.risks[0].attention.eligibility, 'eligible');
  assert.equal(riskAfterLate.notificationCandidates.length, 1);
  assert.equal(riskAfterLate.notificationCandidates[0].status, 'pending');
  assert.equal(riskAfterLate.notificationCandidates[0].intentKey, riskBeforeLate.notificationCandidates[0].intentKey);
  assert.equal(riskAfterLate.version, riskBeforeLate.version);

  // Another subject's personal state and the shared events are unchanged.
  const bAfter = await readObservations(runtime, 'B');
  assert.equal(bAfter.status, 'ok');
  assert.equal(bAfter.events.length, 2);
  assert.ok(bAfter.events.every(event => event.seen === false));
  assert.equal(bAfter.seenCount, 0);
  assert.equal(bAfter.unseenCount, 2);
  assert.deepEqual(bAfter.events.map(event => [event.eventId, event.evidenceVersion, event.seen]),
    bBefore.events.length === 1
      ? [[e1.eventId, e1.evidenceVersion, false], [e2.eventId, e2.evidenceVersion, false]]
      : bBefore.events.map(event => [event.eventId, event.evidenceVersion, false]));
  assert.deepEqual(seenRows(paths.r101).filter(row => row[0] === 'B'), []);
  assert.equal(receiptRows(paths.r101).length, 1);
});

test('#70 revocation rejects old view submissions and receipt lookup; regrant creates a fresh generation whose new baseline does not replay old seen, while old handles and old commands stay invalid', async t => {
  const paths = scratch(t);
  const runtime = await open(paths);
  t.after(() => runtime.close());
  fx.seedSeenSlice(runtime);
  const riskBefore = await readRisk(runtime, 'A');

  const oldView = await readObservations(runtime, 'A');
  assert.equal(oldView.authGeneration, 1);
  const e1 = oldView.events[0];
  const first = runtime.r101().markSeen(seenCommand(oldView, e1, {
    command: 'seen-gen1', digest: 'seen-gen1-digest'
  }));
  assert.equal(first.status, 'ok');
  assert.equal(first.receipt.authGeneration, 1);
  assert.equal((await readObservations(runtime, 'A')).events[0].seen, true);

  // Revoke R-101 authorization: old handle, old command replay and receipt
  // lookup are rejected and the old view reads unavailable. Risk is owned by
  // the separate REQ-050 store and is not rewritten by this R-101 revocation.
  runtime.r101().revoke('A');
  assert.deepEqual(await readObservations(runtime, 'A'), unavailable);
  assert.deepEqual(runtime.r101().markSeen(seenCommand(oldView, e1, {
    command: 'seen-after-revoke', digest: 'seen-after-revoke-digest'
  })), unavailable);
  assert.deepEqual(runtime.r101().markSeen(seenCommand(oldView, e1, {
    command: 'seen-gen1', digest: 'seen-gen1-digest'
  })), unavailable);
  assert.deepEqual(runtime.r101().seenReceipt({ subject: 'A', command: 'seen-gen1' }), unavailable);
  assert.equal(seenRows(paths.r101).length, 1);

  // Regrant: a new authorization generation is issued. The new baseline shows
  // E1 unseen again (old seen is retained as history but not replayed), and the
  // fresh view token is the only usable handle.
  const regranted = runtime.r101().grant('A');
  assert.equal(regranted.status, 'ok');
  assert.equal(regranted.authGeneration, 3);
  const newView = await readObservations(runtime, 'A');
  assert.equal(newView.status, 'ok');
  assert.equal(newView.authGeneration, 3);
  assert.notEqual(newView.viewToken, oldView.viewToken);
  assert.equal(newView.events[0].seen, false);
  assert.equal(newView.seenCount, 0);
  assert.equal(newView.unseenCount, 1);
  // Old seen row remains as historical audit under generation 1 only.
  assert.equal(seenRows(paths.r101).length, 1);
  assert.equal(seenRows(paths.r101)[0][1], 1);

  // Old handle rejected even though the subject is authorized again.
  assert.deepEqual(runtime.r101().markSeen(seenCommand(oldView, e1, {
    command: 'seen-old-handle-regranted', digest: 'seen-old-handle-regranted-digest'
  })), { status: 'stale-handle' });
  // Old command cannot be replayed through the new generation/handle: the
  // stored receipt belongs to generation 1 and is a conflict, not seen replay.
  assert.deepEqual(runtime.r101().markSeen(seenCommand(newView, e1, {
    command: 'seen-gen1', digest: 'seen-gen1-digest'
  })), { status: 'conflict' });
  assert.equal(newView.events[0].seen, false);
  assert.equal(seenRows(paths.r101).length, 1);
  assert.equal(receiptRows(paths.r101).length, 1);
  // Historical receipt lookup is still available to the currently authorized
  // subject, but it is explicitly generation 1 and does not mark generation 3.
  const historical = runtime.r101().seenReceipt({ subject: 'A', command: 'seen-gen1' });
  assert.equal(historical.status, 'ok');
  assert.equal(historical.receipt.authGeneration, 1);
  assert.equal((await readObservations(runtime, 'A')).events[0].seen, false);

  // A fresh explicit confirmation under generation 3 persists alongside history.
  const fresh = runtime.r101().markSeen(seenCommand(newView, e1, {
    command: 'seen-gen3', digest: 'seen-gen3-digest', at: '2026-12-15T03:00:00Z'
  }));
  assert.equal(fresh.status, 'ok');
  assert.equal(fresh.replayed, false);
  assert.equal(fresh.receipt.authGeneration, 3);
  assert.notEqual(fresh.receipt.receiptId, first.receipt.receiptId);
  const afterFresh = await readObservations(runtime, 'A');
  assert.equal(afterFresh.events[0].seen, true);
  assert.equal(afterFresh.events[0].seenAt, '2026-12-15T03:00:00.000Z');
  assert.equal(seenRows(paths.r101).length, 2);
  assert.equal(receiptRows(paths.r101).length, 2);
  assert.deepEqual(await readRisk(runtime, 'A'), riskBefore);
});

test('#70 marked-seen commands are bound to trusted subject, current handle/auth generation, exact event identity and displayed evidence version with strict idempotency conflicts', async t => {
  const paths = scratch(t);
  const runtime = await open(paths);
  t.after(() => runtime.close());
  fx.seedSeenSlice(runtime);
  const aView = await readObservations(runtime, 'A');
  const e1 = aView.events[0];
  assert.equal(runtime.r101().grant('B').status, 'ok');
  const bView = await readObservations(runtime, 'B');

  // Malformed / forged requests are rejected without any write.
  assert.deepEqual(runtime.r101().markSeen({ ...seenCommand(aView, e1), subject: '' }), { status: 'invalid' });
  assert.deepEqual(runtime.r101().markSeen({ ...seenCommand(aView, e1), handle: '' }), { status: 'invalid' });
  assert.deepEqual(runtime.r101().markSeen({ ...seenCommand(aView, e1), at: '2026-12-15 10:31' }), { status: 'invalid' });
  assert.deepEqual(runtime.r101().markSeen({ ...seenCommand(aView, e1), requirementId: 'R-999' }), { status: 'unavailable' });
  assert.deepEqual(runtime.r101().markSeen({ ...seenCommand(aView, e1), observationId: 'r101:R-101:reschedule:99' }), { status: 'unavailable' });
  // B cannot use A's handle (even with B's own authorized subject); an unknown
  // handle is rejected the same way. B's own handle is valid only for B.
  assert.equal(bView.subject, 'B');
  assert.deepEqual(runtime.r101().markSeen(seenCommand(aView, e1, { subject: 'B', handle: aView.viewToken })), { status: 'stale-handle' });
  assert.deepEqual(runtime.r101().markSeen(seenCommand(aView, e1, { handle: bView.viewToken })), { status: 'stale-handle' });
  assert.deepEqual(runtime.r101().markSeen(seenCommand(aView, e1, { handle: 'forged-handle' })), { status: 'stale-handle' });
  // Unauthorized subject C cannot read or submit.
  assert.deepEqual(await readObservations(runtime, 'C'), unavailable);
  assert.deepEqual(runtime.r101().markSeen(seenCommand(aView, e1, { subject: 'C' })), { status: 'unavailable' });
  assert.deepEqual(runtime.r101().seenReceipt({ subject: 'C', command: 'x' }), unavailable);
  assert.equal(seenRows(paths.r101).length, 0);
  assert.equal(receiptRows(paths.r101).length, 0);

  // Evidence version must match the exact shown event content.
  assert.deepEqual(runtime.r101().markSeen(seenCommand(aView, e1, { evidenceVersion: 'ev1:0000000000000000' })), { status: 'stale-version' });
  assert.deepEqual(runtime.r101().seenReceipt({ subject: 'A', command: 'seen-' + e1.eventId }), { status: 'not-found' });

  const command = seenCommand(aView, e1, { command: 'seen-bound-1', digest: 'seen-bound-digest-1' });
  const original = runtime.r101().markSeen(command);
  assert.equal(original.status, 'ok');
  assert.equal(original.replayed, false);

  // Same command with an altered digest, payload version, event or time is a
  // conflict with zero writes and leaves the original receipt intact.
  for (const altered of [
    { ...command, digest: 'seen-bound-digest-other' },
    { ...command, evidenceVersion: 'ev1:ffffffffffffffff' },
    { ...command, observationId: 'r101:R-101:reschedule:2' },
    { ...command, at: '2026-12-15T02:32:00Z' },
    { ...command, handle: 'forged-handle' }
  ]) {
    const result = runtime.r101().markSeen(altered);
    assert.ok(result.status === 'conflict' || result.status === 'stale-handle', JSON.stringify(result));
  }
  assert.equal(seenRows(paths.r101).length, 1);
  assert.equal(receiptRows(paths.r101).length, 1);
  assert.deepEqual(runtime.r101().seenReceipt({ subject: 'A', command: 'seen-bound-1' }), { status: 'ok', receipt: original.receipt });

  // Malformed queries and pagination misuse fail cleanly without marking seen.
  assert.deepEqual(await runtime.openView('A').query({ capability: fx.OBSERVATIONS_CAPABILITY }), unavailable);
  assert.deepEqual(await runtime.openView('A').query({ capability: fx.OBSERVATIONS_CAPABILITY, requirementId: 'R-101', pageSize: 2 }), { status: 'invalid-request' });
  assert.deepEqual(await runtime.openView('A').query({ capability: fx.OBSERVATIONS_CAPABILITY, requirementId: 'R-101', continuation: 'x' }), { status: 'invalid-request' });
  assert.deepEqual(await runtime.openView('A').query({ capability: 'perception.observations.unknown', requirementId: 'R-101' }), { status: 'unsupported' });
  // B's personal record is untouched by A's receipt/seen.
  const bAfter = await readObservations(runtime, 'B');
  assert.equal(bAfter.events[0].seen, false);
  assert.equal(bAfter.seenCount, 0);
  assert.deepEqual(seenRows(paths.r101).filter(row => row[0] === 'B'), []);
});

test('#70 SEEN-R1 S4: after the same event content changes to a new evidence version, the old confirmation is not current seen, the new version requires a new explicit confirmation, and the old version record remains as history', async t => {
  const paths = scratch(t);
  const runtime = await open(paths);
  t.after(() => runtime.close());
  fx.seedSeenSlice(runtime);
  const before = await readObservations(runtime, 'A');
  assert.equal(before.status, 'ok');
  assert.equal(before.events.length, 1);
  const eventId = before.events[0].eventId;
  const versionV1 = before.events[0].evidenceVersion;
  // The review's independent S4 version for the original E1 content.
  assert.equal(versionV1, 'ev1:8c49f4cae6541636');
  assert.equal(before.events[0].occurredAt, '2026-12-15T02:30:00Z');

  const firstCommand = seenCommand(before, before.events[0], {
    command: 'probe-s4-v1', digest: 'probe-s4-v1-digest', at: '2026-12-15T02:31:00Z'
  });
  const first = runtime.r101().markSeen(firstCommand);
  assert.equal(first.status, 'ok');
  assert.equal(first.replayed, false);
  assert.equal(first.receipt.evidenceVersion, versionV1);
  assert.equal((await readObservations(runtime, 'A')).events[0].seen, true);

  // Synthetic future content correction (no public correction command in this
  // slice): only the owner's event occurrence instant changes for the same
  // stable eventId. The content-bound evidence version must change.
  writeDb(
    paths.r101,
    'UPDATE reschedule_time SET occurred_at = ? WHERE seq = (SELECT seq FROM event ORDER BY seq LIMIT 1)',
    '2026-12-15T02:35:00Z'
  );

  const afterChange = await readObservations(runtime, 'A');
  assert.equal(afterChange.status, 'ok');
  assert.equal(afterChange.events.length, 1);
  const changed = afterChange.events[0];
  assert.equal(changed.eventId, eventId);
  assert.equal(changed.occurredAt, '2026-12-15T02:35:00Z');
  assert.equal(changed.evidenceVersion, 'ev1:0fa52561296aedad');
  assert.notEqual(changed.evidenceVersion, versionV1);
  // The never-confirmed new version is NOT reported as seen by the old record.
  assert.equal(changed.seen, false);
  assert.equal('seenAt' in changed, false);
  assert.equal(afterChange.seenCount, 0);
  assert.equal(afterChange.unseenCount, 1);

  // Replaying the old command is only an idempotent receipt replay; it does not
  // confirm the changed version. Old version with a new command is stale;
  // reusing the old command for the new version/digest is a conflict.
  const oldReplay = runtime.r101().markSeen(firstCommand);
  assert.deepEqual(oldReplay, {
    status: 'ok', command: 'probe-s4-v1', digest: 'probe-s4-v1-digest', replayed: true, receipt: first.receipt
  });
  assert.deepEqual(runtime.r101().markSeen(seenCommand(afterChange, changed, {
    command: 'probe-s4-stale-v1', digest: 'probe-s4-stale-v1-digest', evidenceVersion: versionV1, at: '2026-12-15T02:40:00Z'
  })), { status: 'stale-version' });
  assert.deepEqual(runtime.r101().markSeen(seenCommand(afterChange, changed, {
    command: 'probe-s4-v1', digest: 'probe-s4-v1-digest-v2', at: '2026-12-15T02:40:00Z'
  })), { status: 'conflict' });
  assert.equal((await readObservations(runtime, 'A')).events[0].seen, false);
  assert.equal(seenRows(paths.r101).length, 1);
  assert.equal(receiptRows(paths.r101).length, 1);

  // The new version needs its own explicit confirmation with the current
  // handle/version and produces a distinct receipt; the old row is retained.
  const newCommand = seenCommand(afterChange, changed, {
    command: 'probe-s4-v2', digest: 'probe-s4-v2-digest', at: '2026-12-15T02:41:00Z'
  });
  const confirmed = runtime.r101().markSeen(newCommand);
  assert.equal(confirmed.status, 'ok');
  assert.equal(confirmed.replayed, false);
  assert.equal(confirmed.receipt.evidenceVersion, 'ev1:0fa52561296aedad');
  assert.notEqual(confirmed.receipt.receiptId, first.receipt.receiptId);
  assert.equal(confirmed.receipt.seenAt, '2026-12-15T02:41:00.000Z');
  const finalView = await readObservations(runtime, 'A');
  assert.equal(finalView.events[0].evidenceVersion, 'ev1:0fa52561296aedad');
  assert.equal(finalView.events[0].seen, true);
  assert.equal(finalView.events[0].seenAt, '2026-12-15T02:41:00.000Z');
  assert.equal(finalView.seenCount, 1);
  assert.equal(finalView.unseenCount, 0);
  // Both version records and both receipts remain as durable history.
  assert.deepEqual(
    dbRows(paths.r101, 'SELECT observation_id, evidence_version, seen_at, command FROM personal_seen WHERE subject = ? ORDER BY evidence_version', 'A'),
    [
      [eventId, 'ev1:0fa52561296aedad', '2026-12-15T02:41:00.000Z', 'probe-s4-v2'],
      [eventId, 'ev1:8c49f4cae6541636', '2026-12-15T02:31:00.000Z', 'probe-s4-v1']
    ]
  );
  assert.equal(receiptRows(paths.r101).length, 2);
  assert.equal(runtime.r101().seenReceipt({ subject: 'A', command: 'probe-s4-v1' }).receipt.evidenceVersion, 'ev1:8c49f4cae6541636');
  assert.equal(runtime.r101().seenReceipt({ subject: 'A', command: 'probe-s4-v2' }).receipt.evidenceVersion, 'ev1:0fa52561296aedad');
  // The superseded version is no longer current and cannot be re-confirmed.
  assert.deepEqual(runtime.r101().markSeen(seenCommand(finalView, finalView.events[0], {
    command: 'probe-s4-old-version-again', digest: 'probe-s4-old-version-again-digest',
    evidenceVersion: versionV1, at: '2026-12-15T02:42:00Z'
  })), { status: 'stale-version' });
});

test('#70 SEEN-R2 S2: an already-seen alias command durably binds its fingerprint, is receipt-queryable, replays idempotently, and cannot later be reused with another digest/payload to confirm a new event', async t => {
  const paths = scratch(t);
  const runtime = await open(paths);
  t.after(() => runtime.close());
  fx.seedSeenSlice(runtime);
  fx.applyReschedule(runtime, fx.E2);
  const view = await readObservations(runtime, 'A');
  assert.equal(view.status, 'ok');
  const e1 = view.events[0];
  const e2 = view.events[1];
  assert.equal(e1.eventId, 'r101:R-101:reschedule:1');
  assert.equal(e2.eventId, 'r101:R-101:reschedule:2');

  const originalCommand = seenCommand(view, e1, {
    command: 'probe-s2-late-e1', digest: 'probe-s2-original-digest', at: '2026-12-15T02:31:00Z'
  });
  const original = runtime.r101().markSeen(originalCommand);
  assert.equal(original.status, 'ok');
  assert.equal(original.replayed, false);

  const aliasCommand = seenCommand(view, e1, {
    command: 'probe-s2-alias', digest: 'alias-digest-1', at: '2026-12-15T02:32:00Z'
  });
  const alias = runtime.r101().markSeen(aliasCommand);
  assert.deepEqual(alias, { status: 'already-seen', receipt: original.receipt });
  // The alias command result is durably recorded and its receipt is queryable
  // as the original confirmation receipt, not not-found.
  assert.deepEqual(runtime.r101().seenReceipt({ subject: 'A', command: 'probe-s2-alias' }), {
    status: 'ok', receipt: original.receipt
  });
  assert.equal(seenRows(paths.r101).length, 1);
  assert.equal(receiptRows(paths.r101).length, 1);
  assert.equal(aliasRows(paths.r101).length, 1);

  // Same alias command + same fingerprint is idempotent and returns the same
  // original receipt; no new seen/receipt/alias row.
  assert.deepEqual(runtime.r101().markSeen(aliasCommand), { status: 'already-seen', receipt: original.receipt });
  assert.equal(seenRows(paths.r101).length, 1);
  assert.equal(receiptRows(paths.r101).length, 1);
  assert.equal(aliasRows(paths.r101).length, 1);

  // The S2 attack: reuse the same alias command with a changed digest and a
  // different (unseen) E2 target/version and a fresh legal handle. It must be a
  // conflict with zero writes; E2 stays unseen and no new receipt is created.
  const freshHandleView = await readObservations(runtime, 'A');
  const reused = runtime.r101().markSeen(seenCommand(freshHandleView, e2, {
    command: 'probe-s2-alias', digest: 'alias-digest-CHANGED', at: '2026-12-15T02:33:00Z'
  }));
  assert.deepEqual(reused, { status: 'conflict' });
  // Also changing only time/version/observation under the same alias command conflicts.
  assert.deepEqual(runtime.r101().markSeen({ ...aliasCommand, at: '2026-12-15T02:34:00Z' }), { status: 'conflict' });
  assert.deepEqual(runtime.r101().markSeen({ ...aliasCommand, digest: 'alias-digest-CHANGED' }), { status: 'conflict' });
  assert.equal(seenRows(paths.r101).length, 1);
  assert.equal(receiptRows(paths.r101).length, 1);
  assert.equal(aliasRows(paths.r101).length, 1);
  const afterAttack = await readObservations(runtime, 'A');
  assert.equal(afterAttack.events.find(event => event.eventId === e2.eventId).seen, false);
  assert.equal(afterAttack.seenCount, 1);
  assert.equal(afterAttack.unseenCount, 1);
  assert.deepEqual(runtime.r101().seenReceipt({ subject: 'A', command: 'probe-s2-alias' }), {
    status: 'ok', receipt: original.receipt
  });

  // A genuinely new command can confirm E2 explicitly; the alias command stays
  // bound to its original E1 processing result and cannot confirm E2 later.
  const e2Command = seenCommand(freshHandleView, e2, {
    command: 'probe-s2-e2', digest: 'probe-s2-e2-digest', at: '2026-12-15T02:35:00Z'
  });
  const e2Confirmed = runtime.r101().markSeen(e2Command);
  assert.equal(e2Confirmed.status, 'ok');
  assert.equal(e2Confirmed.replayed, false);
  assert.equal(e2Confirmed.receipt.observationId, e2.eventId);
  assert.notEqual(e2Confirmed.receipt.receiptId, original.receipt.receiptId);
  assert.equal(seenRows(paths.r101).length, 2);
  assert.equal(receiptRows(paths.r101).length, 2);
  assert.equal(aliasRows(paths.r101).length, 1);
  assert.deepEqual(runtime.r101().markSeen(seenCommand(freshHandleView, e2, {
    command: 'probe-s2-alias', digest: 'alias-digest-CHANGED', at: '2026-12-15T02:33:00Z'
  })), { status: 'conflict' });
  assert.deepEqual(runtime.r101().seenReceipt({ subject: 'A', command: 'probe-s2-alias' }), {
    status: 'ok', receipt: original.receipt
  });
});

function aliasRows(path) {
  return dbRows(path, 'SELECT subject, command, digest, observation_id, evidence_version, auth_generation, seen_at, original_receipt_id FROM personal_seen_command_alias ORDER BY subject, command');
}

test('#70 synthetic temp-DB upgrade: a first-candidate personal_seen table (without evidence_version in its key) is migrated in place with history preserved and version-specific behavior applied', async t => {
  const paths = scratch(t);
  let runtime = await open(paths);
  try {
    fx.seedSeenSlice(runtime);
    const before = await readObservations(runtime, 'A');
    const first = runtime.r101().markSeen(seenCommand(before, before.events[0], {
      command: 'probe-migrate-v1', digest: 'probe-migrate-v1-digest', at: '2026-12-15T02:31:00Z'
    }));
    assert.equal(first.status, 'ok');
    assert.equal(await runtime.close(), 'closed');

    // Recreate the exact first-candidate four-column primary key on this
    // temporary database, preserving the existing row and receipt.
    const database = new DatabaseSync(paths.r101);
    try {
      database.exec(`
        ALTER TABLE personal_seen RENAME TO personal_seen_newshape;
        CREATE TABLE personal_seen (
          subject TEXT NOT NULL,
          auth_generation INTEGER NOT NULL CHECK (auth_generation >= 1),
          requirement_id TEXT NOT NULL,
          observation_id TEXT NOT NULL,
          evidence_version TEXT NOT NULL,
          seen_at TEXT NOT NULL,
          command TEXT NOT NULL,
          token TEXT NOT NULL UNIQUE,
          receipt_digest TEXT NOT NULL,
          PRIMARY KEY (subject, auth_generation, requirement_id, observation_id)
        ) STRICT;
        INSERT INTO personal_seen SELECT * FROM personal_seen_newshape;
        DROP TABLE personal_seen_newshape;
      `);
      const pk = database.prepare('PRAGMA table_info(personal_seen)').all()
        .filter(row => Number(row.pk) > 0).map(row => String(row.name)).sort();
      assert.deepEqual(pk, ['auth_generation', 'observation_id', 'requirement_id', 'subject']);
    } finally {
      database.close();
    }

    runtime = await open(paths);
    const pkAfter = dbRows(paths.r101, 'PRAGMA table_info(personal_seen)')
      .filter(row => Number(row[5]) > 0).map(row => String(row[1])).sort();
    assert.deepEqual(pkAfter, ['auth_generation', 'evidence_version', 'observation_id', 'requirement_id', 'subject']);
    // The migrated v1 row is still valid for the unchanged current version.
    const reopened = await readObservations(runtime, 'A');
    assert.equal(reopened.status, 'ok');
    assert.equal(reopened.events[0].evidenceVersion, 'ev1:8c49f4cae6541636');
    assert.equal(reopened.events[0].seen, true);
    assert.equal(reopened.events[0].seenAt, '2026-12-15T02:31:00.000Z');
    assert.equal(seenRows(paths.r101).length, 1);

    // Once content changes, the migrated old row no longer makes the new
    // version seen, and a new explicit confirmation adds a second row.
    writeDb(
      paths.r101,
      'UPDATE reschedule_time SET occurred_at = ? WHERE seq = (SELECT seq FROM event ORDER BY seq LIMIT 1)',
      '2026-12-15T02:35:00Z'
    );
    const changed = await readObservations(runtime, 'A');
    assert.equal(changed.events[0].evidenceVersion, 'ev1:0fa52561296aedad');
    assert.equal(changed.events[0].seen, false);
    assert.equal(changed.seenCount, 0);
    const second = runtime.r101().markSeen(seenCommand(changed, changed.events[0], {
      command: 'probe-migrate-v2', digest: 'probe-migrate-v2-digest', at: '2026-12-15T02:36:00Z'
    }));
    assert.equal(second.status, 'ok');
    assert.equal(second.replayed, false);
    assert.equal(seenRows(paths.r101).length, 2);
    assert.equal((await readObservations(runtime, 'A')).events[0].seen, true);
  } finally {
    await runtime.close();
  }
});

test('#70 per-view authorization fence: an old personal-observation ViewClient handle is permanently unavailable after revoke and cannot read the regranted generation baseline, while a fresh view reads generation 3', async t => {
  const paths = scratch(t);
  const runtime = await open(paths);
  t.after(() => runtime.close());
  fx.seedSeenSlice(runtime);
  const oldHandle = runtime.openView('A');
  const unusedOldHandle = runtime.openView('A');
  const before = await oldHandle.query(observations);
  assert.equal(before.status, 'ok');
  assert.equal(before.authGeneration, 1);
  assert.equal(before.events[0].seen, false);
  // Confirm E1 in generation 1, then revoke and regrant.
  assert.equal(runtime.r101().markSeen(seenCommand(before, before.events[0], {
    command: 'probe-view-fence', digest: 'probe-view-fence-digest'
  })).status, 'ok');
  runtime.r101().revoke('A');
  const duringRevoke = await oldHandle.query(observations);
  assert.deepEqual(duringRevoke, unavailable);
  const viewOpenedWhileRevoked = runtime.openView('A');
  assert.equal(runtime.r101().grant('A').authGeneration, 3);

  // Old handles stay fenced forever: the one queried during revoke, the one
  // that was never queried, and the one opened while revoked.
  assert.deepEqual(await oldHandle.query(observations), unavailable);
  assert.deepEqual(await unusedOldHandle.query(observations), unavailable);
  assert.deepEqual(await viewOpenedWhileRevoked.query(observations), unavailable);
  assert.deepEqual(await oldHandle.query(observations), unavailable);

  // A fresh view opened after regrant reads the fresh generation-3 baseline:
  // no old seen replay, and the old token cannot submit.
  const fresh = runtime.openView('A');
  const afterRegrant = await fresh.query(observations);
  assert.equal(afterRegrant.status, 'ok');
  assert.equal(afterRegrant.authGeneration, 3);
  assert.equal(afterRegrant.events[0].seen, false);
  assert.equal(afterRegrant.seenCount, 0);
  assert.deepEqual(runtime.r101().markSeen(seenCommand(before, before.events[0], {
    command: 'probe-old-view-token', digest: 'probe-old-view-token-digest'
  })), { status: 'stale-handle' });
  // The fresh view can submit, and the old view still cannot observe that state.
  const marked = runtime.r101().markSeen(seenCommand(afterRegrant, afterRegrant.events[0], {
    command: 'probe-fresh-view', digest: 'probe-fresh-view-digest', at: '2026-12-15T03:00:00Z'
  }));
  assert.equal(marked.status, 'ok');
  assert.equal((await fresh.query(observations)).events[0].seen, true);
  assert.deepEqual(await oldHandle.query(observations), unavailable);
  assert.deepEqual(await unusedOldHandle.query(observations), unavailable);
});
