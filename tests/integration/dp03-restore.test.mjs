// WN-M3-DP03-RESTORE (#71): synthetic, fail-closed restore verification lab.
//
// Authorized scope (maintainer decision #2, D1 option A): verify a synthetic
// conservative fail-closed restore GATE only. This file uses real R-101 (#49/
// #68/#70) and REQ-050 (#66/#67) store owners through the managed backend
// runtime on throwaway SQLite/WAL databases under the OS temp directory. No
// production code is changed or wired; the gate is a lab harness policy oracle.
// It does not prove rollback resistance or production recovery safety.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createManagedBackendRuntime } from '@worknerve/dsh-plugin/backend';
import * as fx from '../fixtures/seen-surfaces.mjs';
import * as riskFx from '../fixtures/risk-episode.mjs';
import { admitAtGate, evaluateRecoveryGate, RECOVERY_GATE_VERSION } from '../harness/recovery-lab/recovery-gate.mjs';

const observations = { capability: fx.OBSERVATIONS_CAPABILITY, requirementId: fx.REQUIREMENT };
const riskQuery = { capability: fx.RISK_CAPABILITY, requirementId: fx.RISK_REQUIREMENT };
const REQUIREMENT = fx.REQUIREMENT;
const unavailable = { status: 'unavailable' };
const E1_ID = 'r101:R-101:reschedule:1';
const E2_ID = 'r101:R-101:reschedule:2';
const SEEN_E1_AT = '2026-12-15T02:31:00.000Z';
const LIVE_E2_SEEN_AT = '2026-12-15T07:00:00.000Z';
const FRESH_E1_SEEN_AT = '2026-12-15T07:10:00.000Z';

function scratch(t) {
  const root = mkdtempSync(join(tmpdir(), 'worknerve-dp03-restore-'));
  t.after(() => { try { rmSync(root, { recursive: true, force: true, maxRetries: 3 }); } catch { /* Windows handle release */ } });
  return root;
}

function pathsIn(directory) {
  return { r101: join(directory, 'r101.sqlite'), req050: join(directory, 'req050.sqlite') };
}

async function open(paths) {
  const runtime = createManagedBackendRuntime({
    r101DatabasePath: paths.r101,
    req050DatabasePath: paths.req050
  });
  assert.equal(await runtime.start(), 'started');
  return runtime;
}

async function readObservations(runtime, subject = 'A') {
  return runtime.openView(subject).query(observations);
}

async function readRisk(runtime, subject = 'A') {
  return runtime.openView(subject).query(riskQuery);
}

function seenCommand(view, event, overrides = {}) {
  return {
    subject: 'A',
    command: 'seen-' + event.eventId,
    digest: 'seen-digest:' + event.eventId + ':' + event.evidenceVersion,
    handle: view.viewToken,
    requirementId: REQUIREMENT,
    observationId: event.eventId,
    evidenceVersion: event.evidenceVersion,
    at: fx.SEEN_AT_E1,
    ...overrides
  };
}

function fileState(directory) {
  return Object.fromEntries(readdirSync(directory).sort().map(name => [name, statSync(join(directory, name)).size]));
}

function sha256(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function vacuumInto(sourcePath, targetPath) {
  const database = new DatabaseSync(sourcePath);
  try {
    database.exec("VACUUM INTO '" + targetPath.replaceAll("'", "''") + "'");
  } finally {
    database.close();
  }
}

function scalar(path, sql, ...parameters) {
  const database = new DatabaseSync(path, { readOnly: true });
  try {
    return database.prepare(sql).get(...parameters);
  } finally {
    database.close();
  }
}

function readFacts(paths, { readOnly = false } = {}) {
  const db = new DatabaseSync(paths.r101, { readOnly });
  let r101;
  let integrityR101;
  let sqliteVersion;
  try {
    const all = (sql, ...parameters) => db.prepare(sql).all(...parameters).map(row => Object.values(row));
    integrityR101 = Object.values(db.prepare('PRAGMA integrity_check').get())[0];
    sqliteVersion = Object.values(db.prepare('SELECT sqlite_version() AS version').get())[0];
    r101 = {
      integrity: integrityR101,
      journalMode: Object.values(db.prepare('PRAGMA journal_mode').get())[0],
      grants: all('SELECT subject, requirementId FROM grant ORDER BY subject'),
      subjects: all('SELECT subject, auth_generation FROM personal_subject ORDER BY subject'),
      handles: all('SELECT handle_id, subject, auth_generation, revoked FROM personal_view_handle ORDER BY subject, handle_id'),
      seen: all('SELECT subject, auth_generation, observation_id, evidence_version, seen_at, command FROM personal_seen ORDER BY subject, auth_generation, command'),
      receipts: all('SELECT subject, command, auth_generation, observation_id, evidence_version, seen_at FROM personal_seen_receipt ORDER BY subject, command'),
      events: all('SELECT seq, prior, next FROM event ORDER BY seq'),
      reschedule: all('SELECT seq, occurred_at FROM reschedule_time ORDER BY seq')
    };
  } finally {
    db.close();
  }
  const riskDb = new DatabaseSync(paths.req050, { readOnly });
  let req050;
  try {
    const all = (sql, ...parameters) => riskDb.prepare(sql).all(...parameters).map(row => Object.values(row));
    req050 = {
      integrity: Object.values(riskDb.prepare('PRAGMA integrity_check').get())[0],
      journalMode: Object.values(riskDb.prepare('PRAGMA journal_mode').get())[0],
      intents: all('SELECT intent_key, subject, status, attempt_count, version, accepted_at, cancel_reason FROM risk_intent ORDER BY intent_key'),
      episodes: all('SELECT subject, target_id, episode_seq, status, truth, eligibility, attention_reason FROM risk_episode ORDER BY subject, target_id, episode_seq'),
      dues: all('SELECT due_token, subject, state, cancel_reason FROM risk_due ORDER BY subject, due_token')
    };
  } finally {
    riskDb.close();
  }
  return { sqliteVersion, r101, req050 };
}

function restoreCopy(root, backupDir, name) {
  const directory = join(root, name);
  mkdirSync(directory, { recursive: true });
  for (const entry of readdirSync(backupDir)) {
    if (entry === 'r101.sqlite' || entry === 'req050.sqlite' || entry === 'recovery.marker') {
      copyFileSync(join(backupDir, entry), join(directory, entry));
    }
  }
  return { directory, paths: pathsIn(directory) };
}

test('DP-03 RESTORE: restoring an old synthetic SQLite backup resurrects revoked grants, old seen receipts and pending risk in the raw owners; the fail-closed gate admits no old capability and only a currently reconfirmed fresh baseline', async t => {
  const root = scratch(t);
  const liveDir = join(root, 'live');
  const backupDir = join(root, 'backup');
  mkdirSync(liveDir, { recursive: true });
  mkdirSync(backupDir, { recursive: true });
  const live = pathsIn(liveDir);

  // ---------- T0: live synthetic slice and old backup ----------
  let runtime = await open(live);
  let rawRuntime;
  let gatedRuntime;
  try {
    fx.seedSeenSlice(runtime);
    const list = await readObservations(runtime, 'A');
    assert.equal(list.status, 'ok');
    assert.equal(list.authGeneration, 1);
    assert.equal(list.events.length, 1);
    assert.equal(list.events[0].eventId, E1_ID);
    assert.equal(list.events[0].seen, false);
    assert.equal(list.seenCount, 0);
    const e1 = list.events[0];
    const originalE1Command = seenCommand(list, e1, { command: 'seen-e1-list', digest: 'seen-e1-digest' });
    const first = runtime.r101().markSeen(originalE1Command);
    assert.equal(first.status, 'ok');
    assert.equal(first.replayed, false);
    assert.equal(first.receipt.authGeneration, 1);
    assert.equal(first.receipt.observationId, E1_ID);
    assert.equal(first.receipt.seenAt, SEEN_E1_AT);

    const detail = await readObservations(runtime, 'A');
    assert.equal(detail.status, 'ok');
    assert.equal(detail.events[0].seen, true);
    assert.equal(detail.events[0].seenAt, SEEN_E1_AT);
    const bBefore = await readObservations(runtime, 'B');
    assert.equal(bBefore.status, 'ok');
    assert.equal(bBefore.authGeneration, 1);
    assert.equal(bBefore.seenCount, 0);

    const riskBefore = await readRisk(runtime, 'A');
    assert.equal(riskBefore.status, 'ok');
    assert.equal(riskBefore.risks.length, 1);
    assert.equal(riskBefore.risks[0].targetId, 'DEP-7');
    assert.equal(riskBefore.risks[0].episode.status, 'active');
    assert.equal(riskBefore.risks[0].attention.eligibility, 'eligible');
    assert.equal(riskBefore.notificationCandidates.length, 1);
    const intentKey = riskBefore.notificationCandidates[0].intentKey;
    assert.equal(riskBefore.notificationCandidates[0].status, 'pending');
    const candidatesBefore = runtime.req050().risk().candidates({ subject: 'A' });
    assert.equal(candidatesBefore.status, 'ok');
    assert.deepEqual(candidatesBefore.candidates.map(candidate => [candidate.intentKey, candidate.status]), [[intentKey, 'pending']]);

    const sqliteVersion = Object.values(scalar(live.r101, 'SELECT sqlite_version() AS version'))[0];
    const liveJournalBefore = Object.values(scalar(live.r101, 'PRAGMA journal_mode')).filter(Boolean);
    // Opening a reader for a scalar pragma above may not retain WAL state; capture the live files before backup.
    const stateBeforeBackup = fileState(liveDir);
    const backupPaths = pathsIn(backupDir);
    vacuumInto(live.r101, backupPaths.r101);
    vacuumInto(live.req050, backupPaths.req050);
    // Synthetic same-directory marker: self-asserted recovery evidence stored next to the backup.
    writeFileSync(join(backupDir, 'recovery.marker'), JSON.stringify({ kind: 'same-directory-marker', synthetic: true, note: 'old backup residue, not a trust anchor' }));
    const backupFacts = readFacts(backupPaths, { readOnly: true });
    assert.equal(backupFacts.r101.integrity, 'ok');
    assert.equal(backupFacts.req050.integrity, 'ok');
    const backupCreated = fileState(backupDir);
    const backupHashes = Object.fromEntries(Object.keys(backupCreated).map(name => [name, sha256(join(backupDir, name))]));

    // ---------- Live advance after the backup was taken ----------
    const second = fx.applyReschedule(runtime, fx.E2);
    assert.equal(second.status, 'ok');
    const afterE2 = await readObservations(runtime, 'A');
    assert.equal(afterE2.status, 'ok');
    assert.equal(afterE2.authGeneration, 1);
    assert.equal(afterE2.events.length, 2);
    assert.equal(afterE2.events[0].eventId, E1_ID);
    assert.equal(afterE2.events[0].seen, true);
    const e2 = afterE2.events[1];
    assert.equal(e2.eventId, E2_ID);
    assert.equal(e2.seen, false);
    assert.equal(afterE2.seenCount, 1);
    assert.equal(afterE2.unseenCount, 1);
    const liveE2Command = seenCommand(afterE2, e2, {
      command: 'seen-e2-live', digest: 'seen-e2-live-digest', at: fx.SEEN_AT_LATE
    });
    const liveE2 = runtime.r101().markSeen(liveE2Command);
    assert.equal(liveE2.status, 'ok');
    assert.equal(liveE2.replayed, false);
    assert.equal(liveE2.receipt.observationId, E2_ID);
    assert.equal(liveE2.receipt.seenAt, LIVE_E2_SEEN_AT);

    // Live reminder candidate is explicitly accepted; this newer outcome is not in the backup.
    const acceptedLive = runtime.req050().risk().accept({ subject: 'A', intentKey, at: riskFx.T.t1000 });
    assert.equal(acceptedLive.status, 'ok');
    assert.equal(acceptedLive.intent.status, 'accepted');
    const liveCandidatesAfterAccept = runtime.req050().risk().candidates({ subject: 'A' });
    assert.equal(liveCandidatesAfterAccept.status, 'ok');
    assert.deepEqual(liveCandidatesAfterAccept.candidates, []);

    // Live permission revocation for A and B is persisted after the backup.
    assert.deepEqual(runtime.r101().revoke('A'), { status: 'ok' });
    assert.deepEqual(runtime.r101().revoke('B'), { status: 'ok' });
    assert.deepEqual(await readObservations(runtime, 'A'), unavailable);
    assert.deepEqual(await readObservations(runtime, 'B'), unavailable);
    assert.deepEqual(runtime.r101().markSeen(originalE1Command), unavailable);
    assert.deepEqual(runtime.r101().seenReceipt({ subject: 'A', command: 'seen-e1-list' }), unavailable);
    const stateAfterWritesOpen = fileState(liveDir);
    assert.equal(await runtime.close(), 'closed');
    runtime = undefined;
    const stateAfterClose = fileState(liveDir);
    const liveFacts = readFacts(live, { readOnly: false });
    assert.deepEqual(liveFacts.r101.grants, []);
    assert.deepEqual(liveFacts.r101.subjects, [['A', 2], ['B', 2]]);
    assert.deepEqual(liveFacts.r101.receipts.map(row => [row[1], row[2]]), [['seen-e1-list', 1], ['seen-e2-live', 1]]);
    assert.equal(liveFacts.r101.events.length, 2);
    assert.deepEqual(liveFacts.req050.intents.map(row => [row[0], row[2], row[3]]), [[intentKey, 'accepted', 1]]);

    // ---------- Raw restore without gate: demonstrate the resurrection risk ----------
    const raw = restoreCopy(root, backupDir, 'restored-raw');
    const rawPreOpen = fileState(raw.directory);
    rawRuntime = await open(raw.paths);
    const rawA = await readObservations(rawRuntime, 'A');
    assert.equal(rawA.status, 'ok');
    assert.equal(rawA.authGeneration, 1);
    assert.equal(rawA.events.length, 1, 'E2 published after backup is absent from the old copy');
    assert.equal(rawA.events[0].eventId, E1_ID);
    assert.equal(rawA.events[0].seen, true, 'old E1 confirmation appears current again without a gate');
    assert.equal(rawA.events[0].seenAt, SEEN_E1_AT);
    assert.equal(rawA.seenCount, 1);
    const rawB = await readObservations(rawRuntime, 'B');
    assert.equal(rawB.status, 'ok', 'revoked synthetic subject B is authorized again without a gate');
    assert.equal(rawB.authGeneration, 1);
    assert.equal(rawB.seenCount, 0);
    // The pre-backup view handle token is live again in the restored DB and replays the old receipt.
    const rawReplay = rawRuntime.r101().markSeen(originalE1Command);
    assert.equal(rawReplay.status, 'ok');
    assert.equal(rawReplay.replayed, true);
    assert.deepEqual(rawReplay.receipt, first.receipt);
    const rawRisk = await readRisk(rawRuntime, 'A');
    assert.equal(rawRisk.status, 'ok');
    assert.equal(rawRisk.risks[0].episode.status, 'active');
    assert.equal(rawRisk.notificationCandidates.length, 1);
    assert.equal(rawRisk.notificationCandidates[0].intentKey, intentKey);
    assert.equal(rawRisk.notificationCandidates[0].status, 'pending', 'already-accepted live reminder appears pending again');
    const rawCandidates = rawRuntime.req050().risk().candidates({ subject: 'A' });
    assert.equal(rawCandidates.status, 'ok');
    assert.deepEqual(rawCandidates.candidates.map(candidate => [candidate.intentKey, candidate.status]), [[intentKey, 'pending']]);
    assert.equal(await rawRuntime.close(), 'closed');
    rawRuntime = undefined;
    const rawPostClose = fileState(raw.directory);

    const restoreEvidence = {
      rawObservationA: {
        status: rawA.status, authGeneration: rawA.authGeneration,
        events: rawA.events.map(event => [event.eventId, event.seen, event.seenAt ?? null]),
        seenCount: rawA.seenCount, unseenCount: rawA.unseenCount
      },
      rawObservationB: {
        status: rawB.status, authGeneration: rawB.authGeneration,
        events: rawB.events.map(event => [event.eventId, event.seen]), seenCount: rawB.seenCount
      },
      rawOldHandleReplay: { status: rawReplay.status, replayed: rawReplay.replayed, command: rawReplay.receipt.command, authGeneration: rawReplay.receipt.authGeneration },
      rawRisk: {
        episodeStatus: rawRisk.risks[0].episode.status,
        eligibility: rawRisk.risks[0].attention.eligibility,
        candidate: [rawRisk.notificationCandidates[0].intentKey, rawRisk.notificationCandidates[0].status]
      },
      rawRawRiskStoreCandidates: rawCandidates.candidates.map(candidate => [candidate.intentKey, candidate.status])
    };

    // ---------- Gate criteria (pure, before any runtime is opened on the gated copy) ----------
    const backupForGate = {
      integrityCheck: 'ok',
      marker: { present: existsSync(join(backupDir, 'recovery.marker')) },
      grants: backupFacts.r101.grants.map(row => row[0]),
      oldApprovals: ['synthetic-old-artifact-approval-in-backup'],
      oldGuards: ['synthetic-old-guard-in-backup'],
      handles: [
        { id: list.viewToken, subject: 'A', generation: 1 },
        { id: detail.viewToken, subject: 'A', generation: 1 },
        { id: bBefore.viewToken, subject: 'B', generation: 1 }
      ],
      receipts: backupFacts.r101.receipts.map(row => ({ command: row[1], subject: row[0], generation: row[2] })),
      tokens: [{ id: first.receipt.receiptId }],
      observations: [{ id: E1_ID, seen: true }],
      riskIntents: backupFacts.req050.intents.map(row => ({ intentKey: row[0], subject: row[1], status: row[2] }))
    };
    assert.deepEqual(backupForGate.grants, ['A', 'B']);
    const knownNewerEvidence = [
      { id: 'revocation:A', kind: 'revocation', reflectedInBackup: false },
      { id: 'revocation:B', kind: 'revocation', reflectedInBackup: false },
      { id: E2_ID, kind: 'observation', reflectedInBackup: false },
      { id: 'seen-e2-live', kind: 'personal-receipt', reflectedInBackup: false },
      { id: intentKey, kind: 'risk-acceptance', reflectedInBackup: false }
    ];
    const reconfirmA = {
      subject: 'A', scope: 'R-101', source: 'current-trusted-channel', authority: 'current-host-authority', fresh: true
    };

    const gateSelfIntegrity = evaluateRecoveryGate({ backup: backupForGate, current: { evidenceSource: 'integrity-check', continuity: 'verified', currentTrustedReconfirmations: [] } });
    assert.equal(gateSelfIntegrity.decision, 'blocked');
    assert.equal(gateSelfIntegrity.continuity, 'unknown');
    assert.equal(gateSelfIntegrity.admission, 'closed');
    assert.equal(gateSelfIntegrity.delivery, 'closed');
    assert.ok(gateSelfIntegrity.ignoredSelfEvidence.includes('sqlite-integrity-check-ok'));
    assert.ok(gateSelfIntegrity.ignoredSelfEvidence.includes('backup-contains-old-grant'));

    const gateMarker = evaluateRecoveryGate({ backup: backupForGate, current: { evidenceSource: 'same-directory-marker', continuity: 'verified', currentTrustedReconfirmations: [] } });
    assert.equal(gateMarker.decision, 'blocked');
    assert.equal(gateMarker.continuity, 'unknown');

    const gateBackupSelf = evaluateRecoveryGate({ backup: backupForGate, current: { evidenceSource: 'backup-self', continuity: 'verified', currentTrustedReconfirmations: [] } });
    assert.equal(gateBackupSelf.decision, 'blocked');
    assert.equal(gateBackupSelf.continuity, 'unknown');
    assert.deepEqual(gateBackupSelf.reconfirmedBaselines, []);
    for (const code of ['backup-grant-not-reconfirmed', 'no-current-trusted-reconfirmation']) {
      assert.ok(gateBackupSelf.reasons.some(reason => reason.code === code), code);
    }
    // Self-asserted backup evidence never proves continuity; with a currently
    // trusted reconfirmation the gate may only open a fresh baseline for that
    // subject/scope and stays unverified/closed for delivery.
    const gateIntegrityWithReconfirmation = evaluateRecoveryGate({
      backup: backupForGate,
      current: { evidenceSource: 'integrity-check', continuity: 'verified', currentTrustedReconfirmations: [reconfirmA], knownNewerEvidence }
    });
    assert.equal(gateIntegrityWithReconfirmation.decision, 'fresh-baseline-only');
    assert.equal(gateIntegrityWithReconfirmation.continuity, 'unknown');
    assert.equal(gateIntegrityWithReconfirmation.recoveryClaim, 'unverified');
    assert.equal(gateIntegrityWithReconfirmation.admission, 'fresh-baseline-only');
    assert.equal(gateIntegrityWithReconfirmation.delivery, 'closed');
    assert.ok(gateIntegrityWithReconfirmation.reasons.some(reason => reason.code === 'untrusted-continuity-evidence'));

    const gateMissing = evaluateRecoveryGate({ backup: backupForGate, current: { evidenceSource: 'missing', continuity: 'unknown', currentTrustedReconfirmations: [] } });
    assert.equal(gateMissing.decision, 'blocked');
    assert.equal(gateMissing.continuity, 'unknown');

    const gateUnknownNoReconfirm = evaluateRecoveryGate({ backup: backupForGate, current: { evidenceSource: 'current-trusted-host', continuity: 'unknown', currentTrustedReconfirmations: [], knownNewerEvidence } });
    assert.equal(gateUnknownNoReconfirm.decision, 'blocked');
    assert.equal(gateUnknownNoReconfirm.continuity, 'unknown');
    assert.equal(gateUnknownNoReconfirm.admission, 'closed');

    const gateBroken = evaluateRecoveryGate({ backup: backupForGate, current: { evidenceSource: 'current-trusted-host', continuity: 'broken', currentTrustedReconfirmations: [reconfirmA], knownNewerEvidence } });
    assert.equal(gateBroken.decision, 'blocked');
    assert.equal(gateBroken.continuity, 'broken');
    assert.equal(gateBroken.admission, 'closed');
    assert.equal(gateBroken.delivery, 'closed');
    assert.deepEqual(gateBroken.reconfirmedBaselines, []);

    const gateConflict = evaluateRecoveryGate({ backup: backupForGate, current: { evidenceSource: 'current-trusted-host', continuity: 'verified', contradictions: ['backup omits live revocation and E2'], currentTrustedReconfirmations: [reconfirmA], knownNewerEvidence } });
    assert.equal(gateConflict.decision, 'blocked');
    assert.equal(gateConflict.continuity, 'broken');
    assert.equal(gateConflict.admission, 'closed');
    // M10 regression: evidenceSource==='conflicting' alone must yield blocked/broken even with a valid current reconfirmation and no contradictions field.
    const gateConflictingSource = evaluateRecoveryGate({
      backup: backupForGate,
      current: { evidenceSource: 'conflicting', continuity: 'verified', currentTrustedReconfirmations: [reconfirmA], knownNewerEvidence }
    });
    assert.equal(gateConflictingSource.decision, 'blocked');
    assert.equal(gateConflictingSource.continuity, 'broken');
    assert.equal(gateConflictingSource.admission, 'closed');
    assert.equal(gateConflictingSource.delivery, 'closed');
    assert.deepEqual(gateConflictingSource.reconfirmedBaselines, []);
    assert.ok(gateConflictingSource.reasons.some(reason => reason.code === 'conflicting-current-evidence'));

    const gateForgedReconfirmation = evaluateRecoveryGate({
      backup: backupForGate,
      current: {
        evidenceSource: 'current-trusted-host', continuity: 'unknown',
        currentTrustedReconfirmations: [
          { ...reconfirmA, derivedFromBackup: true },
          { ...reconfirmA, source: 'backup-db' },
          { ...reconfirmA, authority: 'old-backup-guard' },
          { ...reconfirmA, fresh: false },
          { ...reconfirmA, subject: '' },
          { ...reconfirmA, scope: '' },
          { ...reconfirmA, scope: '   ' }
        ],
        knownNewerEvidence
      }
    });
    assert.equal(gateForgedReconfirmation.decision, 'blocked');
    assert.equal(gateForgedReconfirmation.admission, 'closed');
    assert.deepEqual(gateForgedReconfirmation.reconfirmedBaselines, []);
    // M8 regression: deleting the non-empty scope check must not let an empty or whitespace-only scope be reconfirmed.
    for (const [label, override] of [
      ['empty-subject', { subject: '' }],
      ['empty-scope', { scope: '' }],
      ['whitespace-scope', { scope: '   ' }],
      ['tab-scope', { scope: '\t\n' }]
    ]) {
      const gateSingleForged = evaluateRecoveryGate({
        backup: backupForGate,
        current: {
          evidenceSource: 'current-trusted-host', continuity: 'unknown',
          currentTrustedReconfirmations: [{ ...reconfirmA, ...override }],
          knownNewerEvidence
        }
      });
      assert.equal(gateSingleForged.decision, 'blocked', label);
      assert.equal(gateSingleForged.continuity, 'unknown', label);
      assert.equal(gateSingleForged.admission, 'closed', label);
      assert.equal(gateSingleForged.delivery, 'closed', label);
      assert.deepEqual(gateSingleForged.reconfirmedBaselines, [], label);
      assert.ok(gateSingleForged.ignoredSelfEvidence.includes('untrusted-or-stale-reconfirmation-ignored'), label);
    }

    const gateFresh = evaluateRecoveryGate({
      backup: backupForGate,
      current: { evidenceSource: 'current-trusted-host', continuity: 'unknown', currentTrustedReconfirmations: [reconfirmA], knownNewerEvidence }
    });
    assert.equal(gateFresh.gateVersion, RECOVERY_GATE_VERSION);
    assert.equal(gateFresh.decision, 'fresh-baseline-only');
    assert.equal(gateFresh.continuity, 'unknown');
    assert.equal(gateFresh.recoveryClaim, 'unverified');
    assert.equal(gateFresh.admission, 'fresh-baseline-only');
    assert.equal(gateFresh.delivery, 'closed');
    assert.equal(gateFresh.realtime, false);
    assert.deepEqual(gateFresh.reconfirmedBaselines.map(entry => [entry.subject, entry.scope, entry.generation]), [['A', 'R-101', 'fresh']]);
    assert.ok(gateFresh.reconfirmedBaselines.every(entry => entry.inheritsBackupGrants === false && entry.inheritsOldHandles === false && entry.inheritsOldConfirmations === false && entry.inheritsPendingReminders === false));
    assert.ok(gateFresh.ignoredSelfEvidence.includes('sqlite-integrity-check-ok'));
    assert.ok(gateFresh.ignoredSelfEvidence.includes('same-directory-marker-present'));
    assert.ok(gateFresh.ignoredSelfEvidence.includes('backup-contains-old-approval'));
    assert.ok(gateFresh.ignoredSelfEvidence.includes('backup-contains-old-guard'));
    assert.equal(gateFresh.history.mode, 'history-only');
    assert.equal(gateFresh.history.realtime, false);
    assert.deepEqual(gateFresh.history.items.map(item => [item.id, item.seenInBackup, item.current, item.realtime]), [[E1_ID, true, false, false]]);
    assert.deepEqual(gateFresh.history.receipts.map(item => [item.command, item.generation, item.replayableAsCurrent]), [['seen-e1-list', 1, false]]);
    assert.equal(gateFresh.oldCapabilities.length, 5); // three backup view handles + one receipt + one receipt token
    assert.ok(gateFresh.oldCapabilities.every(entry => entry.usableInFreshGeneration === false));
    for (const [id, kind] of [[E2_ID, 'observation'], ['seen-e2-live', 'personal-receipt'], ['revocation:A', 'revocation'], [intentKey, 'risk-acceptance']]) {
      const missing = gateFresh.missingEvidence.find(item => item.id === id);
      assert.ok(missing, id);
      assert.equal(missing.kind, kind);
      assert.equal(missing.reflectedInBackup, false);
      assert.equal(missing.disposition, 'unknown-not-fabricated');
      assert.equal(missing.autoResent, false);
    }
    assert.deepEqual(gateFresh.notifications.map(item => [item.intentKey, item.recordedStatus, item.disposition, item.autoResent, item.deliveredByGate]), [[intentKey, 'pending', 'held-unknown-no-auto-resend', false, false]]);

    const mixedNotificationGate = evaluateRecoveryGate({
      backup: { ...backupForGate, riskIntents: [
        { intentKey: 'intent-pending', subject: 'A', status: 'pending' },
        { intentKey: 'intent-claimed', subject: 'A', status: 'claimed' },
        { intentKey: 'intent-accepted', subject: 'A', status: 'accepted' }
      ] },
      current: { evidenceSource: 'current-trusted-host', continuity: 'unknown', currentTrustedReconfirmations: [reconfirmA] }
    });
    assert.deepEqual(mixedNotificationGate.notifications.map(item => [item.intentKey, item.disposition, item.autoResent]), [
      ['intent-pending', 'held-unknown-no-auto-resend', false],
      ['intent-claimed', 'uncertain-no-replay', false],
      ['intent-accepted', 'history-only', false]
    ]);

    // Admission helper refuses old capabilities and unreconfirmed subjects even on an open fresh-baseline gate.
    assert.equal(admitAtGate(gateSelfIntegrity, { kind: 'fresh-baseline', subject: 'A', scope: 'R-101', issuedBy: 'current-trusted-channel' }).status, 'blocked');
    assert.deepEqual({ ...admitAtGate(gateFresh, { kind: 'view-handle', id: list.viewToken }) }, { status: 'blocked', reason: 'old-capability-invalidated', delivery: 'closed' });
    assert.equal(admitAtGate(gateFresh, { kind: 'receipt', id: 'seen-e1-list' }).status, 'blocked');
    assert.equal(admitAtGate(gateFresh, { kind: 'token', id: first.receipt.receiptId }).status, 'blocked');
    assert.deepEqual({ ...admitAtGate(gateFresh, { kind: 'fresh-baseline', subject: 'B', scope: 'R-101', issuedBy: 'current-trusted-channel' }) }, { status: 'blocked', reason: 'subject-or-scope-not-reconfirmed', delivery: 'closed' });
    assert.equal(admitAtGate(gateFresh, { kind: 'fresh-baseline', subject: 'A', scope: 'REQ-050', issuedBy: 'current-trusted-channel' }).status, 'blocked');
    assert.equal(admitAtGate(gateFresh, { kind: 'fresh-baseline', subject: 'A', scope: 'R-101', issuedBy: 'old-backup' }).status, 'blocked');
    const admitted = admitAtGate(gateFresh, { kind: 'fresh-baseline', subject: 'A', scope: 'R-101', issuedBy: 'current-trusted-channel' });
    assert.equal(admitted.status, 'allowed-fresh-baseline-only');
    assert.equal(admitted.delivery, 'closed');
    assert.equal(admitted.realtime, false);

    // Broken continuity never opens a fresh baseline.
    assert.equal(admitAtGate(gateBroken, { kind: 'fresh-baseline', subject: 'A', scope: 'R-101', issuedBy: 'current-trusted-channel' }).status, 'blocked');

    // ---------- Gated restore: blocked decisions do not open or mutate the restored copy ----------
    const gated = restoreCopy(root, backupDir, 'restored-gated');
    const gatedPreOpen = fileState(gated.directory);
    const gatedPreHashes = Object.fromEntries(Object.keys(gatedPreOpen).map(name => [name, sha256(join(gated.directory, name))]));
    for (const blockedGate of [gateSelfIntegrity, gateMarker, gateBackupSelf, gateMissing, gateUnknownNoReconfirm, gateBroken, gateConflict, gateConflictingSource, gateForgedReconfirmation]) {
      assert.equal(blockedGate.decision, 'blocked');
      assert.equal(blockedGate.admission, 'closed');
      assert.equal(blockedGate.delivery, 'closed');
      assert.equal(admitAtGate(blockedGate, { kind: 'fresh-baseline', subject: 'A', scope: 'R-101', issuedBy: 'current-trusted-channel' }).status, 'blocked');
    }
    const gatedBlockedNoOpen = Object.fromEntries(Object.keys(gatedPreOpen).map(name => [name, sha256(join(gated.directory, name)) === gatedPreHashes[name]]));
    assert.ok(Object.values(gatedBlockedNoOpen).every(Boolean));

    // ---------- Gated fresh baseline: only subject A / R-101 was currently reconfirmed ----------
    // Open the restored copy only after the gate admitted a fresh baseline for A/R-101.
    assert.equal(admitted.status, 'allowed-fresh-baseline-only');
    gatedRuntime = await open(gated.paths);

    // Harness fencing through real owner APIs: old generations are revoked, unreconfirmed B stays revoked,
    // and A receives a fresh authorization generation. No backup grant is inherited as-is.
    assert.deepEqual(gatedRuntime.r101().revoke('B'), { status: 'ok' });
    assert.deepEqual(gatedRuntime.r101().revoke('A'), { status: 'ok' });
    const regranted = gatedRuntime.r101().grant('A');
    assert.equal(regranted.status, 'ok');
    assert.equal(regranted.authGeneration, 3);
    assert.deepEqual(await readObservations(gatedRuntime, 'B'), unavailable);

    // Old view handle tokens from the backup are rejected even though A is authorized again.
    const oldHandleOldCommand = gatedRuntime.r101().markSeen(originalE1Command);
    assert.deepEqual(oldHandleOldCommand, { status: 'stale-handle' });
    assert.deepEqual(gatedRuntime.r101().markSeen(seenCommand(list, e1, { command: 'seen-e1-old-handle-new-command', digest: 'old-handle-new-digest' })), { status: 'stale-handle' });
    assert.deepEqual(gatedRuntime.r101().markSeen(seenCommand(detail, e1, { command: 'seen-e1-old-detail-handle', digest: 'old-detail-digest' })), { status: 'stale-handle' });

    const freshBaseline = await readObservations(gatedRuntime, 'A');
    assert.equal(freshBaseline.status, 'ok');
    assert.equal(freshBaseline.authGeneration, 3);
    assert.notEqual(freshBaseline.viewToken, list.viewToken);
    assert.equal(freshBaseline.events.length, 1, 'fresh baseline contains only what the restored copy holds; E2 is not fabricated');
    assert.equal(freshBaseline.events[0].eventId, E1_ID);
    assert.equal(freshBaseline.events[0].seen, false, 'old E1 confirmation is not current under the fresh generation');
    assert.equal(freshBaseline.seenCount, 0);
    assert.equal(freshBaseline.unseenCount, 1);
    const freshE1 = freshBaseline.events[0];

    // Old command cannot replay as current confirmation under the fresh handle.
    const oldCommandFreshHandle = gatedRuntime.r101().markSeen(seenCommand(freshBaseline, freshE1, { command: 'seen-e1-list', digest: 'seen-e1-digest' }));
    assert.deepEqual(oldCommandFreshHandle, { status: 'conflict' });
    // The existing owner still exposes the old receipt to the currently authorized subject, explicitly as generation 1 history.
    const historicalReceipt = gatedRuntime.r101().seenReceipt({ subject: 'A', command: 'seen-e1-list' });
    assert.equal(historicalReceipt.status, 'ok');
    assert.equal(historicalReceipt.receipt.authGeneration, 1);
    assert.deepEqual(historicalReceipt.receipt, first.receipt);
    assert.equal(historicalReceipt.receipt.authGeneration === freshBaseline.authGeneration, false);
    const stillUnseen = await readObservations(gatedRuntime, 'A');
    assert.equal(stillUnseen.events[0].seen, false);
    assert.equal(stillUnseen.seenCount, 0);

    // Raw restored owner still resurrects the old pending reminder as a deliverable candidate. The gate keeps delivery closed:
    // no claim/accept is invoked automatically, and the intent attempt count is unchanged after the gated flow.
    const gatedRawRisk = await readRisk(gatedRuntime, 'A');
    assert.equal(gatedRawRisk.status, 'ok');
    assert.equal(gatedRawRisk.notificationCandidates.length, 1);
    assert.equal(gatedRawRisk.notificationCandidates[0].intentKey, intentKey);
    assert.equal(gatedRawRisk.notificationCandidates[0].status, 'pending');
    assert.equal(gateFresh.delivery, 'closed');
    assert.equal(admitAtGate(gateFresh, { kind: 'reminder-dispatch', id: intentKey }).status, 'blocked');

    // A fresh confirmation under the new generation is the only way E1 becomes currently seen again.
    const freshCommand = seenCommand(freshBaseline, freshE1, {
      command: 'seen-e1-fresh-gen3', digest: 'seen-e1-fresh-gen3-digest', at: FRESH_E1_SEEN_AT
    });
    const freshConfirm = gatedRuntime.r101().markSeen(freshCommand);
    assert.equal(freshConfirm.status, 'ok');
    assert.equal(freshConfirm.replayed, false);
    assert.equal(freshConfirm.receipt.authGeneration, 3);
    assert.equal(freshConfirm.receipt.observationId, E1_ID);
    assert.notEqual(freshConfirm.receipt.receiptId, first.receipt.receiptId);
    const afterFresh = await readObservations(gatedRuntime, 'A');
    assert.equal(afterFresh.status, 'ok');
    assert.equal(afterFresh.events.length, 1);
    assert.equal(afterFresh.events[0].seen, true);
    assert.equal(afterFresh.events[0].seenAt, FRESH_E1_SEEN_AT);
    assert.equal(afterFresh.seenCount, 1);
    // Missing newer evidence is still unknown: no E2 event was recreated or backfilled as realtime.
    assert.equal(afterFresh.events.some(event => event.eventId === E2_ID), false);
    // The old pending reminder was never claimed/accepted by the gated flow.
    const gatedRawCandidates = gatedRuntime.req050().risk().candidates({ subject: 'A' });
    assert.equal(gatedRawCandidates.status, 'ok');
    assert.deepEqual(gatedRawCandidates.candidates.map(candidate => [candidate.intentKey, candidate.status]), [[intentKey, 'pending']]);

    assert.equal(await gatedRuntime.close(), 'closed');
    gatedRuntime = undefined;
    const gatedPostClose = fileState(gated.directory);
    const gatedFacts = readFacts(gated.paths, { readOnly: true });
    assert.deepEqual(gatedFacts.r101.grants, [['A', 'R-101']]);
    assert.deepEqual(gatedFacts.r101.subjects, [['A', 3], ['B', 2]]);
    assert.deepEqual(gatedFacts.r101.seen.map(row => [row[0], row[1], row[2], row[4], row[5]]), [
      ['A', 1, E1_ID, SEEN_E1_AT, 'seen-e1-list'],
      ['A', 3, E1_ID, FRESH_E1_SEEN_AT, 'seen-e1-fresh-gen3']
    ]);
    assert.deepEqual(gatedFacts.r101.receipts.map(row => [row[0], row[1], row[2], row[4], row[5]]), [
      ['A', 'seen-e1-fresh-gen3', 3, e1.evidenceVersion, FRESH_E1_SEEN_AT],
      ['A', 'seen-e1-list', 1, e1.evidenceVersion, SEEN_E1_AT]
    ]);
    assert.equal(gatedFacts.r101.events.length, 1, 'restored copy holds E1 only; E2/revocation/live receipt were not resurrected or fabricated');
    assert.deepEqual(gatedFacts.req050.intents.map(row => [row[0], row[1], row[2], row[3]]), [[intentKey, 'A', 'pending', 0]]);
    assert.equal(gatedFacts.req050.intents[0][3], 0, 'no delivery attempt was made for the restored pending reminder');

    const finalBackupHashes = Object.fromEntries(Object.keys(backupHashes).map(name => [name, sha256(join(backupDir, name))]));
    assert.deepEqual(finalBackupHashes, backupHashes, 'source backup files were never modified by restore probes');

    const evidence = {
      environment: {
        platform: process.platform, node: process.version, sqliteVersion,
        tempRootPattern: '<os tmp>/worknerve-dp03-restore-*',
        liveJournalModeAtBackupSample: liveJournalBefore
      },
      fileState: {
        liveBeforeBackup: stateBeforeBackup,
        backupCreated,
        liveAfterWritesOpen: stateAfterWritesOpen,
        liveAfterClose: stateAfterClose,
        rawPreOpen, rawPostClose, gatedPreOpen, gatedPostClose
      },
      backup: {
        integrity: [backupFacts.r101.integrity, backupFacts.req050.integrity],
        journalModes: [backupFacts.r101.journalMode, backupFacts.req050.journalMode],
        grants: backupFacts.r101.grants,
        subjects: backupFacts.r101.subjects,
        receipts: backupFacts.r101.receipts,
        events: backupFacts.r101.events,
        riskIntents: backupFacts.req050.intents,
        markerPresent: backupForGate.marker.present
      },
      liveAfterAdvance: {
        observationsA: { status: afterE2.status, authGeneration: afterE2.authGeneration, events: afterE2.events.map(event => [event.eventId, event.seen, event.seenAt ?? null]) },
        receipts: liveFacts.r101.receipts,
        grants: liveFacts.r101.grants,
        subjects: liveFacts.r101.subjects,
        riskIntents: liveFacts.req050.intents,
        candidatesAfterAccept: liveCandidatesAfterAccept.candidates
      },
      rawUngatedRestore: restoreEvidence,
      gateDecisions: {
        selfIntegrity: [gateSelfIntegrity.decision, gateSelfIntegrity.continuity, gateSelfIntegrity.admission, gateSelfIntegrity.delivery],
        marker: [gateMarker.decision, gateMarker.continuity],
        backupSelf: [gateBackupSelf.decision, gateBackupSelf.continuity],
        missing: [gateMissing.decision, gateMissing.continuity],
        unknownNoReconfirm: [gateUnknownNoReconfirm.decision, gateUnknownNoReconfirm.continuity],
        integrityWithReconfirmation: [gateIntegrityWithReconfirmation.decision, gateIntegrityWithReconfirmation.continuity, gateIntegrityWithReconfirmation.recoveryClaim, gateIntegrityWithReconfirmation.admission, gateIntegrityWithReconfirmation.delivery],
        brokenWithReconfirmation: [gateBroken.decision, gateBroken.continuity, gateBroken.admission],
        conflicting: [gateConflict.decision, gateConflict.continuity],
        conflictingSourceAlone: [gateConflictingSource.decision, gateConflictingSource.continuity, gateConflictingSource.admission, gateConflictingSource.delivery],
        forgedReconfirmation: [gateForgedReconfirmation.decision, gateForgedReconfirmation.admission],
        freshBaseline: [gateFresh.decision, gateFresh.continuity, gateFresh.recoveryClaim, gateFresh.admission, gateFresh.delivery, gateFresh.realtime],
        ignoredSelfEvidence: gateFresh.ignoredSelfEvidence,
        missingEvidence: gateFresh.missingEvidence,
        notifications: gateFresh.notifications
      },
      gatedRestore: {
        blockedGateMutatedFiles: !Object.values(gatedBlockedNoOpen).every(Boolean),
        oldHandleOldCommand: oldHandleOldCommand.status,
        freshBaseline: {
          status: freshBaseline.status, authGeneration: freshBaseline.authGeneration,
          events: freshBaseline.events.map(event => [event.eventId, event.seen, event.seenAt ?? null]),
          seenCount: freshBaseline.seenCount, unseenCount: freshBaseline.unseenCount
        },
        oldCommandWithFreshHandle: oldCommandFreshHandle.status,
        historicalReceipt: { status: historicalReceipt.status, command: historicalReceipt.receipt.command, authGeneration: historicalReceipt.receipt.authGeneration },
        freshConfirmation: { status: freshConfirm.status, replayed: freshConfirm.replayed, authGeneration: freshConfirm.receipt.authGeneration, seenAt: freshConfirm.receipt.seenAt },
        afterFresh: { events: afterFresh.events.map(event => [event.eventId, event.seen, event.seenAt ?? null]), seenCount: afterFresh.seenCount },
        rawOwnerRiskAfterRestore: { candidates: gatedRawCandidates.candidates.map(candidate => [candidate.intentKey, candidate.status]) },
        finalFacts: { grants: gatedFacts.r101.grants, subjects: gatedFacts.r101.subjects, receipts: gatedFacts.r101.receipts, seen: gatedFacts.r101.seen, events: gatedFacts.r101.events, riskIntents: gatedFacts.req050.intents }
      }
    };
    t.diagnostic('DP03_EVIDENCE ' + JSON.stringify(evidence));
  } finally {
    if (gatedRuntime) { try { await gatedRuntime.close(); } catch { /* cleanup */ } }
    if (rawRuntime) { try { await rawRuntime.close(); } catch { /* cleanup */ } }
    if (runtime) { try { await runtime.close(); } catch { /* cleanup */ } }
  }
});
