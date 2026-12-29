// WN-M3-DP03-RESTORE (#71 follow-up): recovery-aware managed runtime enforcement.
//
// Uses only public synthetic data and throwaway SQLite/WAL databases under the
// OS temp directory. Exercises the real production recovery gate, R-101 owner,
// REQ-050/REQ-050-risk owner, and the explicit recovery-aware managed runtime.
// It verifies a bounded fail-closed slice only: not rollback resistance, not a
// production recovery plan, not real hosts/enterprises/external delivery.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, truncateSync, writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  admitAtGate, createManagedBackendRuntime, evaluateRecoveryGate, RECOVERY_GATE_VERSION
} from '@worknerve/dsh-plugin/backend';
import * as fx from '../fixtures/seen-surfaces.mjs';
import * as riskFx from '../fixtures/risk-episode.mjs';
import * as harnessGate from '../harness/recovery-lab/recovery-gate.mjs';

const observations = { capability: fx.OBSERVATIONS_CAPABILITY, requirementId: fx.REQUIREMENT };
const riskQuery = { capability: fx.RISK_CAPABILITY, requirementId: fx.RISK_REQUIREMENT };
const E1_ID = 'r101:R-101:reschedule:1';
const E2_ID = 'r101:R-101:reschedule:2';
const unavailable = { status: 'unavailable' };
const RECOVERY = { mode: 'fail-closed' };
const TEST_WORKSPACE = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function scratch(t, prefix = 'worknerve-dp03-runtime-') {
  const root = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => { try { rmSync(root, { recursive: true, force: true, maxRetries: 3 }); } catch { /* Windows handle release */ } });
  return root;
}

function pathsIn(directory) {
  return { r101: join(directory, 'r101.sqlite'), req050: join(directory, 'req050.sqlite') };
}

async function openLegacy(paths) {
  const runtime = createManagedBackendRuntime({ r101DatabasePath: paths.r101, req050DatabasePath: paths.req050 });
  assert.equal(await runtime.start(), 'started');
  return runtime;
}

async function openRecovery(paths) {
  const runtime = createManagedBackendRuntime({
    r101DatabasePath: paths.r101, req050DatabasePath: paths.req050,
    deltaDatabasePath: join(dirname(paths.r101), 'delta.sqlite'), recovery: RECOVERY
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
    requirementId: 'R-101',
    observationId: event.eventId,
    evidenceVersion: event.evidenceVersion,
    at: fx.SEEN_AT_E1,
    ...overrides
  };
}

function vacuumInto(sourcePath, targetPath) {
  const database = new DatabaseSync(sourcePath);
  try {
    database.exec("VACUUM INTO '" + targetPath.replaceAll("'", "''") + "'");
  } finally {
    database.close();
  }
}

function dbRows(path, sql, ...parameters) {
  const database = new DatabaseSync(path, { readOnly: true });
  try {
    return database.prepare(sql).all(...parameters).map(row => Object.values(row));
  } finally {
    database.close();
  }
}

function dbExec(path, sql, ...parameters) {
  const database = new DatabaseSync(path);
  try {
    if (parameters.length === 0) database.exec(sql);
    else database.prepare(sql).run(...parameters);
  } finally {
    database.close();
  }
}

function legacyRuntime(paths) {
  return createManagedBackendRuntime({ r101DatabasePath: paths.r101, req050DatabasePath: paths.req050 });
}

function recoveryRuntime(paths, withDelta = true) {
  return createManagedBackendRuntime({
    r101DatabasePath: paths.r101, req050DatabasePath: paths.req050,
    ...(withDelta ? { deltaDatabasePath: join(dirname(paths.r101), 'delta.sqlite') } : {}),
    recovery: RECOVERY
  });
}

async function assertLegacyRefusesMarked(paths, label, expectedReason = 'recovery-marked-requires-recovery-mode') {
  const legacy = legacyRuntime(paths);
  let started;
  try {
    started = await legacy.start();
    assert.equal(started, 'unavailable', label + ': legacy start must refuse marked DB');
    assert.deepEqual({ ...legacy.recovery().state() }, {
      enabled: false, status: 'unavailable', admission: 'closed', delivery: 'closed', realtime: false,
      recoveryClaim: 'unverified', reason: expectedReason
    }, label + ': refused legacy state must not claim live legacy delivery');
    assert.equal(legacy.r101(), undefined, label);
    assert.equal(legacy.req050(), undefined, label);
    assert.equal(legacy.r101Source('A'), undefined, label);
    assert.deepEqual(await legacy.openView('A').query(observations), unavailable, label);
    assert.deepEqual(await legacy.openView('T').query(riskQuery), unavailable, label);
    const second = await legacy.start();
    assert.equal(second, 'unavailable', label + ': repeated legacy start still refuses');
    assert.equal(legacy.recovery().state().status, 'unavailable', label);
    assert.equal(legacy.recovery().state().reason, expectedReason, label);
  } finally {
    try { await legacy.close(); } catch { /* cleanup */ }
  }
}

// Recovery-aware start on damaged/corrupted state must either fail to start
// unavailable (zero facades) or start strictly blocked/closed with no grants.
async function assertRecoveryFailClosed(paths, label, { expectStarted = undefined } = {}) {
  const runtime = recoveryRuntime(paths, false);
  let started;
  let threw = false;
  let outcome;
  try {
    started = await runtime.start();
  } catch {
    threw = true;
  }
  if (!threw && started === 'started') {
    if (expectStarted === false) assert.fail(label + ': expected fail-closed unavailable start');
    const state = runtime.recovery().state();
    assert.equal(state.enabled, true, label);
    assert.equal(state.status, 'blocked', label + ' started must be blocked, not fresh');
    assert.equal(state.admission, 'closed', label);
    assert.equal(state.delivery, 'closed', label);
    assert.equal(state.realtime, false, label);
    assert.deepEqual(state.reconfirmations, [], label);
    assert.deepEqual(await readObservations(runtime, 'A'), unavailable, label);
    assert.deepEqual(await readRisk(runtime, 'A'), unavailable, label);
    assert.deepEqual(runtime.r101().snapshotHead(), unavailable, label);
    assert.deepEqual(runtime.req050().risk().setConnectivity({ connectivity: 'disconnected', at: riskFx.T.t1010 }), unavailable, label);
    // Raw DB must carry the blocked fence and no grants, and old reminders stay canceled/fenced.
    assert.deepEqual(dbRows(paths.r101, 'SELECT status FROM recovery_state'), [['blocked']], label);
    assert.deepEqual(dbRows(paths.r101, 'SELECT subject FROM grant'), [], label);
    assert.deepEqual(dbRows(paths.req050, 'SELECT subject FROM source_grant'), [], label);
    assert.deepEqual(dbRows(paths.req050, 'SELECT status FROM recovery_fence'), [['blocked']], label);
    const intents = dbRows(paths.req050, 'SELECT status, cancel_reason FROM risk_intent ORDER BY intent_key');
    assert.ok(intents.every(row => row[0] === 'cancelled' || (row[0] === 'accepted' && row[1] === null) || row[0] === 'cancelled'),
      label + ' reminders must not be deliverable: ' + JSON.stringify(intents));
    assert.ok(intents.every(row => row[0] !== 'pending' && row[0] !== 'claimed'), label);
    outcome = {
      label, outcome: 'started-blocked', status: state.status, continuity: state.continuity,
      grants: 0, deliverableCandidates: 0
    };
  } else {
    if (expectStarted === true) assert.fail(label + ': expected started blocked');
    assert.equal(threw, false, label + ' start should resolve unavailable');
    assert.equal(started, 'unavailable', label);
    const state = runtime.recovery().state();
    assert.notEqual(state.status, 'fresh-baseline-only', label);
    assert.equal(state.admission, 'closed', label);
    assert.equal(state.delivery, 'closed', label);
    assert.equal(runtime.r101(), undefined, label);
    assert.equal(runtime.req050(), undefined, label);
    assert.deepEqual(await runtime.openView('A').query(observations), unavailable, label);
    assert.deepEqual(runtime.recovery().admit({}), { status: 'unavailable', reason: 'runtime-unavailable' }, label);
    outcome = { label, outcome: threw ? 'threw-fail-closed' : 'start-unavailable', status: state.status };
  }
  try { await runtime.close(); } catch { /* cleanup */ }
  return outcome;
}

function fileState(directory) {
  return Object.fromEntries(readdirSync(directory).sort().map(name => [name, statSync(join(directory, name)).size]));
}

function restoreCopy(root, backupDir, name) {
  const directory = join(root, name);
  mkdirSync(directory, { recursive: true });
  for (const entry of ['r101.sqlite', 'req050.sqlite']) {
    copyFileSync(join(backupDir, entry), join(directory, entry));
  }
  return { directory, paths: pathsIn(directory) };
}

function reconfirm(subject, scope) {
  return Object.freeze({
    subject, scope, source: 'current-trusted-channel', authority: 'current-host-authority', fresh: true
  });
}

const FULL_RECONFIRM = Object.freeze([
  reconfirm('A', 'R-101'), reconfirm('A', 'REQ-050'), reconfirm('T', 'REQ-050')
]);

function gateInput(archive, current = {}) {
  return {
    backup: {
      integrityCheck: 'ok',
      marker: { present: true },
      grants: ['A', 'B', 'T'],
      oldApprovals: ['synthetic-old-artifact-approval'],
      oldGuards: ['synthetic-old-guard'],
      handles: [{ id: archive.oldHandleToken, subject: 'A', generation: 1 }],
      receipts: [{ command: 'seen-e1-list', subject: 'A', generation: 1 }],
      tokens: [{ id: archive.oldReceiptId }],
      observations: [{ id: E1_ID, seen: true }],
      riskIntents: [
        { intentKey: archive.intentPendingA, subject: 'A', status: 'pending' },
        { intentKey: archive.intentT, subject: 'T', status: 'claimed' }
      ]
    },
    current: {
      evidenceSource: 'current-trusted-host',
      continuity: 'unknown',
      currentTrustedReconfirmations: FULL_RECONFIRM,
      knownNewerEvidence: [
        { id: 'revocation:A', kind: 'revocation', reflectedInBackup: false },
        { id: 'revocation:B', kind: 'revocation', reflectedInBackup: false },
        { id: E2_ID, kind: 'observation', reflectedInBackup: false },
        { id: 'seen-e2-live', kind: 'personal-receipt', reflectedInBackup: false },
        { id: archive.intentPendingA, kind: 'risk-acceptance', reflectedInBackup: false }
      ],
      ...current
    }
  };
}

// Produce four consistent synthetic backups at successive live states:
// pending -> scheduled -> claimed -> accepted.
async function prepareArchive(t) {
  const root = scratch(t);
  const liveDir = join(root, 'live');
  mkdirSync(liveDir, { recursive: true });
  const live = pathsIn(liveDir);
  const backupDirs = {
    pending: join(root, 'backup-pending'),
    scheduled: join(root, 'backup-scheduled'),
    claimed: join(root, 'backup-claimed'),
    accepted: join(root, 'backup-accepted')
  };
  for (const dir of Object.values(backupDirs)) mkdirSync(dir, { recursive: true });
  const runtime = await openLegacy(live);
  try {
    fx.seedSeenSlice(runtime);
    const list = await readObservations(runtime, 'A');
    assert.equal(list.status, 'ok');
    assert.equal(list.events.length, 1);
    const e1 = list.events[0];
    const originalE1Command = seenCommand(list, e1, { command: 'seen-e1-list', digest: 'seen-e1-digest' });
    const first = runtime.r101().markSeen(originalE1Command);
    assert.equal(first.status, 'ok');
    assert.equal(first.replayed, false);
    const riskA = await readRisk(runtime, 'A');
    assert.equal(riskA.status, 'ok');
    assert.equal(riskA.notificationCandidates.length, 1);
    const intentPendingA = riskA.notificationCandidates[0].intentKey;
    assert.equal(riskA.notificationCandidates[0].status, 'pending');
    const snapshot = name => {
      vacuumInto(live.r101, join(backupDirs[name], 'r101.sqlite'));
      vacuumInto(live.req050, join(backupDirs[name], 'req050.sqlite'));
    };
    snapshot('pending');

    // Tester T evaluation at 10:00 creates a sustained due scheduled at 10:30.
    const t1000 = runtime.req050().risk().evaluate({ subject: 'T', evaluatedAt: riskFx.T.t1000 });
    assert.equal(t1000.status, 'ok');
    assert.equal(t1000.newCandidates.length, 0);
    const dueT = runtime.req050().risk().due({ subject: 'T' });
    assert.equal(dueT.status, 'ok');
    assert.equal(dueT.dues.length, 1);
    assert.equal(dueT.dues[0].state, 'scheduled');
    const scheduledDueToken = dueT.dues[0].dueToken;
    snapshot('scheduled');

    // At 10:30 the window matures: new pending candidate for T, then claimed.
    const t1030 = runtime.req050().risk().evaluate({ subject: 'T', evaluatedAt: riskFx.T.t1030 });
    assert.equal(t1030.status, 'ok');
    assert.equal(t1030.newCandidates.length, 1);
    const intentT = t1030.newCandidates[0].intentKey;
    assert.equal(t1030.newCandidates[0].status, 'pending');
    const claimedT = runtime.req050().risk().claim({ subject: 'T', intentKey: intentT, at: riskFx.T.t1030 });
    assert.equal(claimedT.status, 'ok');
    assert.equal(claimedT.intent.status, 'claimed');
    assert.equal(claimedT.intent.attemptCount, 1);
    snapshot('claimed');

    // Accept the claimed handoff: it becomes old accepted history.
    const acceptedT = runtime.req050().risk().accept({ subject: 'T', intentKey: intentT, at: riskFx.T.t1030 });
    assert.equal(acceptedT.status, 'ok');
    assert.equal(acceptedT.intent.status, 'accepted');
    snapshot('accepted');
    return {
      root, liveDir, live, backupDirs, originalE1Command, e1,
      oldHandleToken: list.viewToken,
      oldReceiptId: first.receipt.receiptId,
      intentPendingA, intentT, scheduledDueToken
    };
  } finally {
    await runtime.close();
  }
}

test('DP-03 production recovery policy is the single implementation re-exported by the harness', () => {
  assert.equal(harnessGate.RECOVERY_GATE_VERSION, RECOVERY_GATE_VERSION);
  assert.equal(typeof harnessGate.evaluateRecoveryGate, 'function');
  assert.equal(typeof harnessGate.admitAtGate, 'function');
  assert.equal(typeof evaluateRecoveryGate, 'function');
  assert.equal(typeof admitAtGate, 'function');
  const backup = {
    integrityCheck: 'ok', marker: { present: true }, grants: ['A'],
    handles: [{ id: 'h1', subject: 'A', generation: 1 }],
    receipts: [{ command: 'seen-e1-list', subject: 'A', generation: 1 }],
    tokens: [{ id: 't1' }], observations: [{ id: E1_ID, seen: true }],
    riskIntents: [{ intentKey: 'i1', subject: 'A', status: 'pending' }]
  };
  const blocked = { backup, current: { evidenceSource: 'integrity-check', continuity: 'verified', currentTrustedReconfirmations: [] } };
  const fresh = {
    backup,
    current: { evidenceSource: 'current-trusted-host', continuity: 'unknown', currentTrustedReconfirmations: [reconfirm('A', 'R-101')] }
  };
  for (const input of [blocked, fresh]) {
    assert.deepEqual(harnessGate.evaluateRecoveryGate(input), evaluateRecoveryGate(input));
  }
  assert.equal(evaluateRecoveryGate(blocked).decision, 'blocked');
  assert.equal(evaluateRecoveryGate(fresh).decision, 'fresh-baseline-only');
  assert.equal(admitAtGate(evaluateRecoveryGate(fresh), { kind: 'view-handle', id: 'h1' }).status, 'blocked');
  assert.equal(admitAtGate(evaluateRecoveryGate(fresh), { kind: 'fresh-baseline', subject: 'A', scope: 'R-101', issuedBy: 'current-trusted-channel' }).status, 'allowed-fresh-baseline-only');
});

test('DP-03 recovery-aware runtime starts persisted blocked, fails closed on every surface, keeps legacy opt-out explicit, then opens only a reconfirmed fresh baseline and keeps old pending/claimed reminders undeliverable across restart', async t => {
  const archive = await prepareArchive(t);
  const root = archive.root;

  // Legacy opt-out: without recovery option the old raw restore behaviour and API remain unchanged.
  const legacyCopy = restoreCopy(root, archive.backupDirs.claimed, 'restored-legacy');
  const legacy = await openLegacy(legacyCopy.paths);
  try {
    assert.equal(legacy.recovery().enabled, false);
    assert.deepEqual({ ...legacy.recovery().state() }, { enabled: false, status: 'legacy', delivery: 'legacy', realtime: true });
    assert.equal(legacy.recovery().admit(gateInput(archive)).status, 'unavailable');
    assert.equal(legacy.r101().markSeen(archive.originalE1Command).status, 'ok');
    const legacyRisk = legacy.req050().risk();
    const legacyA = legacyRisk.candidates({ subject: 'A' });
    const legacyT = legacyRisk.candidates({ subject: 'T' });
    assert.equal(legacyA.status, 'ok');
    assert.deepEqual(legacyA.candidates.map(candidate => [candidate.intentKey, candidate.status]), [[archive.intentPendingA, 'pending']]);
    assert.equal(legacyT.status, 'ok');
    assert.deepEqual(legacyT.candidates.map(candidate => [candidate.intentKey, candidate.status]), [[archive.intentT, 'claimed']]);
  } finally {
    assert.equal(await legacy.close(), 'closed');
  }

  // Recovery-aware copy: explicitly enabled by the host.
  const restored = restoreCopy(root, archive.backupDirs.claimed, 'restored-claimed');
  let runtime = await openRecovery(restored.paths);
  try {
    let state = runtime.recovery().state();
    assert.equal(state.enabled, true);
    assert.equal(state.status, 'blocked');
    assert.equal(state.admission, 'closed');
    assert.equal(state.delivery, 'closed');
    assert.equal(state.realtime, false);
    assert.equal(state.recoveryClaim, 'unverified');
    assert.equal(state.continuity, 'unknown');
    assert.equal(state.recoveryIncarnation, 1);

    // All runtime surfaces fail closed while blocked.
    assert.deepEqual(await readObservations(runtime, 'A'), unavailable);
    assert.deepEqual(await readRisk(runtime, 'A'), unavailable);
    assert.deepEqual(await runtime.openView('A').query({ capability: fx.TIMELINE_CAPABILITY, requirementId: fx.REQUIREMENT }), unavailable);
    assert.deepEqual(runtime.r101().read({ subject: 'A', requirementId: 'R-101' }), unavailable);
    assert.deepEqual(runtime.r101().markSeen(archive.originalE1Command), unavailable);
    assert.deepEqual(runtime.r101().seenReceipt({ subject: 'A', command: 'seen-e1-list' }), unavailable);
    assert.deepEqual(runtime.r101().grant('B'), unavailable);
    assert.deepEqual(runtime.r101().revoke('A'), unavailable);
    assert.deepEqual(runtime.r101().applyReschedule({}), unavailable);
    assert.deepEqual(runtime.r101().snapshotHead(), unavailable);
    const blockedRisk = runtime.req050().risk();
    for (const method of ['evaluate', 'projection', 'due', 'candidates', 'history', 'claim', 'accept', 'setConnectivity']) {
      assert.deepEqual(blockedRisk[method]({}), unavailable, method);
    }
    assert.deepEqual(runtime.req050().checkpoint({ subject: 'A', source: 'deployments' }), unavailable);
    assert.deepEqual(runtime.req050().receipt({ subject: 'A', source: 'deployments', commandId: 'x' }), unavailable);
    assert.deepEqual(runtime.req050().grant({ subject: 'B', source: 'requirements' }), unavailable);
    assert.equal(runtime.r101Source('A'), undefined);
    assert.equal(runtime.r101View('A'), undefined);
    assert.equal(runtime.r101Perception('A').status, 'unavailable');
    assert.equal(runtime.req050Perception('A').status, 'unavailable');
    assert.deepEqual(runtime.delta().authorizationState('A'), unavailable);
    assert.deepEqual(runtime.delta().read('any-handle'), unavailable);
    const observeReasons = [];
    const blockedView = runtime.openView('A');
    const snapshotHandle = blockedView.observe(observations, {
      onEvent() { observeReasons.push('unexpected-snapshot-event'); },
      onClosed(closed) { observeReasons.push('snapshot:' + closed.reason); }
    });
    assert.equal(snapshotHandle.active(), false);
    const deltaHandle = blockedView.observeDelta(observations, {
      onEvent() { observeReasons.push('unexpected-delta-event'); },
      onClosed(closed) { observeReasons.push('delta:' + closed.reason); }
    });
    assert.equal(deltaHandle.active(), false);
    assert.deepEqual(observeReasons, ['snapshot:unavailable', 'delta:unavailable']);

    // Persisted blocked fence and owner-level reminder disposition are real SQLite state.
    assert.deepEqual(dbRows(restored.paths.r101, 'SELECT status, incarnation, continuity, delivery FROM recovery_state'), [['blocked', 1, 'unknown', 'closed']]);
    assert.deepEqual(dbRows(restored.paths.r101, 'SELECT subject, requirementId FROM grant'), []);
    assert.equal(dbRows(restored.paths.r101, 'SELECT count(*) FROM personal_view_handle WHERE revoked = 0')[0][0], 0);
    assert.deepEqual(
      dbRows(restored.paths.req050, 'SELECT subject, prior_status, disposition, cancel_reason FROM recovery_fenced_intent ORDER BY subject'),
      [
        ['A', 'pending', 'held-unknown-no-auto-resend', 'recovery-pending-no-auto-resend'],
        ['T', 'claimed', 'uncertain-no-replay', 'recovery-claimed-uncertain-no-replay']
      ]
    );
    const intentsAfterBlocked = dbRows(restored.paths.req050, 'SELECT intent_key, subject, status, attempt_count, cancel_reason FROM risk_intent ORDER BY subject');
    assert.deepEqual(intentsAfterBlocked, [
      [archive.intentPendingA, 'A', 'cancelled', 0, 'recovery-pending-no-auto-resend'],
      [archive.intentT, 'T', 'cancelled', 1, 'recovery-claimed-uncertain-no-replay']
    ]);
    assert.deepEqual(dbRows(restored.paths.req050, 'SELECT subject FROM source_grant ORDER BY subject'), []);
    assert.deepEqual(dbRows(restored.paths.req050, 'SELECT status, recovery_incarnation, delivery FROM recovery_fence'), [['blocked', 1, 'closed']]);

    // Close/reopen cannot clear the persisted blocked fence or revive reminders.
    assert.equal(await runtime.close(), 'closed');
    runtime = await openRecovery(restored.paths);
    state = runtime.recovery().state();
    assert.equal(state.status, 'blocked');
    assert.equal(state.recoveryIncarnation, 2);
    assert.deepEqual(await readObservations(runtime, 'A'), unavailable);
    assert.deepEqual(await readRisk(runtime, 'A'), unavailable);
    assert.deepEqual(dbRows(restored.paths.r101, 'SELECT status, incarnation FROM recovery_state'), [['blocked', 2]]);
    assert.deepEqual(
      dbRows(restored.paths.req050, 'SELECT subject, status, cancel_reason FROM risk_intent ORDER BY subject'),
      [['A', 'cancelled', 'recovery-pending-no-auto-resend'], ['T', 'cancelled', 'recovery-claimed-uncertain-no-replay']]
    );

    // Broken continuity with valid-looking reconfirmations still does not open.
    const brokenAdmit = runtime.recovery().admit(gateInput(archive, { continuity: 'broken' }));
    assert.equal(brokenAdmit.decision, 'blocked');
    assert.equal(brokenAdmit.continuity, 'broken');
    assert.equal(brokenAdmit.runtime.status, 'blocked');
    assert.equal(runtime.recovery().state().status, 'blocked');
    assert.deepEqual(await readObservations(runtime, 'A'), unavailable);

    // Fake/backup-self evidence is still rejected through the runtime admit path.
    const selfAdmit = runtime.recovery().admit(gateInput(archive, {
      evidenceSource: 'integrity-check', continuity: 'verified', currentTrustedReconfirmations: []
    }));
    assert.equal(selfAdmit.decision, 'blocked');
    assert.equal(selfAdmit.continuity, 'unknown');
    assert.equal(runtime.recovery().state().status, 'blocked');

    // A whitespace-only reconfirmation scope is ignored and cannot open a baseline.
    const forgedScopeAdmit = runtime.recovery().admit(gateInput(archive, {
      continuity: 'unknown', currentTrustedReconfirmations: [{ ...reconfirm('A', 'R-101'), scope: '   ' }]
    }));
    assert.equal(forgedScopeAdmit.decision, 'blocked');
    assert.equal(forgedScopeAdmit.admission, 'closed');
    assert.equal(runtime.recovery().state().status, 'blocked');
    assert.deepEqual(await readObservations(runtime, 'A'), unavailable);

    // Valid current trusted reconfirmation with continuity unknown opens only a fresh baseline.
    const admitted = runtime.recovery().admit(gateInput(archive));
    assert.equal(admitted.decision, 'fresh-baseline-only');
    assert.equal(admitted.continuity, 'unknown');
    assert.equal(admitted.recoveryClaim, 'unverified');
    assert.equal(admitted.admission, 'fresh-baseline-only');
    assert.equal(admitted.delivery, 'closed');
    assert.equal(admitted.realtime, false);
    assert.equal(admitted.runtime.status, 'fresh-baseline-only');
    assert.equal(admitted.runtime.recoveryClaim, 'unverified');
    assert.equal(admitted.runtime.delivery, 'closed');
    assert.deepEqual(admitted.runtime.reconfirmations.map(entry => [entry.subject, entry.scope]), [
      ['A', 'R-101'], ['A', 'REQ-050'], ['T', 'REQ-050']
    ]);
    state = runtime.recovery().state();
    assert.equal(state.status, 'fresh-baseline-only');
    // blocked start (1), blocked reopen (2), broken admit (3), fake/self admit (4), forged scope admit (5), fresh admit (6)
    assert.equal(state.recoveryIncarnation, 6);
    assert.equal(state.continuity, 'unknown');
    assert.equal(state.recoveryClaim, 'unverified');

    // Fresh baseline: E1 is unseen in a new generation, old handle/receipt cannot act as current.
    const freshBaseline = await readObservations(runtime, 'A');
    assert.equal(freshBaseline.status, 'ok');
    assert.ok(freshBaseline.authGeneration > 1);
    assert.equal(freshBaseline.events.length, 1);
    assert.equal(freshBaseline.events[0].eventId, E1_ID);
    assert.equal(freshBaseline.events[0].seen, false);
    assert.equal(freshBaseline.seenCount, 0);
    assert.equal(freshBaseline.unseenCount, 1);
    const freshE1 = freshBaseline.events[0];
    assert.deepEqual(runtime.r101().markSeen(archive.originalE1Command), { status: 'stale-handle' });
    const oldCommandFreshHandle = runtime.r101().markSeen(seenCommand(freshBaseline, freshE1, {
      command: 'seen-e1-list', digest: 'seen-e1-digest'
    }));
    assert.equal(oldCommandFreshHandle.status, 'conflict');
    const historicalReceipt = runtime.r101().seenReceipt({ subject: 'A', command: 'seen-e1-list' });
    assert.equal(historicalReceipt.status, 'ok');
    assert.equal(historicalReceipt.receipt.authGeneration, 1);
    assert.equal((await readObservations(runtime, 'A')).events[0].seen, false, 'old receipt history never marks current seen');
    const freshSeen = runtime.r101().markSeen(seenCommand(freshBaseline, freshE1, {
      command: 'seen-e1-fresh-incarnation', digest: 'seen-e1-fresh-digest', at: '2026-12-16T01:10:00Z'
    }));
    assert.equal(freshSeen.status, 'ok');
    assert.equal(freshSeen.replayed, false);
    assert.ok(freshSeen.receipt.authGeneration > 1);
    assert.notEqual(freshSeen.receipt.receiptId, archive.oldReceiptId);
    const afterFreshSeen = await readObservations(runtime, 'A');
    assert.equal(afterFreshSeen.events[0].seen, true);
    assert.equal(afterFreshSeen.events[0].seenAt, '2026-12-16T01:10:00.000Z');

    // Unreconfirmed subject B and out-of-scope grants remain closed.
    assert.deepEqual(await readObservations(runtime, 'B'), unavailable);
    assert.deepEqual(await readRisk(runtime, 'B'), unavailable);
    assert.deepEqual(runtime.r101().grant('B'), unavailable);
    assert.deepEqual(runtime.r101().read({ subject: 'B', requirementId: 'R-101' }), unavailable);
    assert.deepEqual(runtime.req050().grant({ subject: 'B', source: 'deployments' }), unavailable);
    assert.deepEqual(runtime.req050().grant({ subject: 'C', source: 'requirements' }), unavailable);

    // Direct owner/facade risk calls: old pending/claimed are cancelled and held, never deliverable.
    const risk = runtime.req050().risk();
    assert.deepEqual(risk.candidates({ subject: 'A' }), { status: 'ok', candidates: [] });
    assert.deepEqual(risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    const historyA = risk.history({ subject: 'A' });
    assert.equal(historyA.status, 'ok');
    assert.deepEqual(historyA.intents.map(intent => [intent.intentKey, intent.status, intent.cancelReason, intent.attemptCount]), [
      [archive.intentPendingA, 'cancelled', 'recovery-pending-no-auto-resend', 0]
    ]);
    const historyT = risk.history({ subject: 'T' });
    assert.equal(historyT.status, 'ok');
    assert.deepEqual(historyT.intents.map(intent => [intent.intentKey, intent.status, intent.cancelReason, intent.attemptCount]), [
      [archive.intentT, 'cancelled', 'recovery-claimed-uncertain-no-replay', 1]
    ]);
    const dueT = risk.due({ subject: 'T' });
    assert.equal(dueT.status, 'ok');
    assert.equal(dueT.dues.some(due => due.state === 'scheduled'), false);
    const projectionA = risk.projection({ subject: 'A' });
    const projectionT = risk.projection({ subject: 'T' });
    assert.equal(projectionA.status, 'ok');
    assert.equal(projectionT.status, 'ok');
    assert.deepEqual(projectionA.notificationCandidates, []);
    assert.deepEqual(projectionT.notificationCandidates, []);
    assert.ok(projectionA.risks.every(item => item.attention.intent === null), 'fenced old intents are not current attention');
    assert.ok(projectionT.risks.every(item => item.attention.intent === null), 'fenced claimed intent is not current attention');
    assert.deepEqual(risk.claim({ subject: 'A', intentKey: archive.intentPendingA, at: riskFx.T.t1000 }), {
      status: 'conflict', state: 'recovery-held-unknown-no-auto-resend'
    });
    assert.deepEqual(risk.accept({ subject: 'A', intentKey: archive.intentPendingA, at: riskFx.T.t1000 }), {
      status: 'conflict', state: 'recovery-held-unknown-no-auto-resend'
    });
    assert.deepEqual(risk.claim({ subject: 'T', intentKey: archive.intentT, at: riskFx.T.t1030 }), {
      status: 'conflict', state: 'recovery-uncertain-no-replay'
    });
    assert.deepEqual(risk.accept({ subject: 'T', intentKey: archive.intentT, at: riskFx.T.t1030 }), {
      status: 'conflict', state: 'recovery-uncertain-no-replay'
    });
    // No attempt was added by the refused calls, and a restart still cannot revive them.
    assert.deepEqual(
      dbRows(restored.paths.req050, 'SELECT subject, status, attempt_count, cancel_reason FROM risk_intent ORDER BY subject'),
      [['A', 'cancelled', 0, 'recovery-pending-no-auto-resend'], ['T', 'cancelled', 1, 'recovery-claimed-uncertain-no-replay']]
    );
    assert.equal(await runtime.close(), 'closed');
    runtime = await openRecovery(restored.paths);
    // Option A: every recovery-aware restart persists blocked with a new incarnation.
    // Old fresh reconfirmations are never reconstructed automatically.
    assert.equal(runtime.recovery().state().status, 'blocked');
    assert.equal(runtime.recovery().state().continuity, 'unknown');
    assert.equal(runtime.recovery().state().recoveryIncarnation, 7);
    assert.deepEqual(runtime.recovery().state().reconfirmations, []);
    assert.deepEqual(dbRows(restored.paths.r101, 'SELECT status, incarnation, reconfirmations_json FROM recovery_state'), [['blocked', 7, '[]']]);
    assert.deepEqual(dbRows(restored.paths.r101, 'SELECT subject FROM grant'), []);
    assert.deepEqual(dbRows(restored.paths.req050, 'SELECT subject FROM source_grant'), []);
    assert.deepEqual(await readObservations(runtime, 'A'), unavailable);
    assert.deepEqual(runtime.req050().risk().candidates({ subject: 'A' }), unavailable);
    // A fresh explicit admit opens a new fresh incarnation; old fresh handles/receipts still fail.
    const readmitted = runtime.recovery().admit(gateInput(archive));
    assert.equal(readmitted.decision, 'fresh-baseline-only');
    assert.equal(runtime.recovery().state().status, 'fresh-baseline-only');
    assert.equal(runtime.recovery().state().recoveryIncarnation, 8);
    assert.deepEqual(runtime.r101().markSeen(seenCommand(freshBaseline, freshE1, {
      command: 'seen-e1-fresh-incarnation', digest: 'seen-e1-fresh-digest', at: '2026-12-16T01:10:00Z'
    })), { status: 'stale-handle' });
    const afterReopenBaseline = await readObservations(runtime, 'A');
    assert.equal(afterReopenBaseline.status, 'ok');
    assert.equal(afterReopenBaseline.events[0].seen, false, 'old confirmation is history under new incarnation');
    assert.ok(afterReopenBaseline.authGeneration > freshSeen.receipt.authGeneration);
    assert.deepEqual(runtime.req050().risk().candidates({ subject: 'A' }), { status: 'ok', candidates: [] });
    assert.deepEqual(runtime.req050().risk().candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    assert.equal(runtime.req050().risk().history({ subject: 'T' }).intents[0].status, 'cancelled');

    // A later blocked admission immediately fences existing handles/views and persists across restart.
    const openView = runtime.openView('A');
    const beforeBlock = await openView.query(observations);
    assert.equal(beforeBlock.status, 'ok');
    const blockedAgain = runtime.recovery().admit(gateInput(archive, {
      evidenceSource: 'conflicting', continuity: 'verified'
    }));
    assert.equal(blockedAgain.decision, 'blocked');
    assert.equal(blockedAgain.continuity, 'broken');
    assert.equal(runtime.recovery().state().status, 'blocked');
    assert.deepEqual(await openView.query(observations), unavailable, 'existing view handle is immediately fenced');
    assert.deepEqual(runtime.r101().markSeen(seenCommand(beforeBlock, beforeBlock.events[0], {
      command: 'seen-after-reblock', digest: 'seen-after-reblock-digest'
    })), unavailable);
    assert.deepEqual(await readObservations(runtime, 'A'), unavailable);
    assert.deepEqual(runtime.req050().risk().candidates({ subject: 'A' }), unavailable);
    assert.equal(await runtime.close(), 'closed');
    runtime = await openRecovery(restored.paths);
    assert.equal(runtime.recovery().state().status, 'blocked');
    assert.equal(runtime.recovery().state().continuity, 'unknown');
    assert.equal(runtime.recovery().state().recoveryIncarnation, 10);
    assert.deepEqual(runtime.recovery().state().reconfirmations, []);
    assert.deepEqual(await readObservations(runtime, 'A'), unavailable);
    assert.deepEqual(dbRows(restored.paths.r101, 'SELECT subject FROM grant'), []);
    assert.deepEqual(dbRows(restored.paths.req050, 'SELECT subject FROM source_grant'), []);
    assert.deepEqual(await runtime.close(), 'closed');
    runtime = undefined;
  } finally {
    if (runtime) { try { await runtime.close(); } catch { /* cleanup */ } }
  }
});

test('DP-03 fresh baseline enforces reconfirmed subject and scope only; admitted accepted reminder is history-only; scheduled due stays cancelled', async t => {
  const archive = await prepareArchive(t);
  const root = archive.root;

  // Scope boundary: only A/R-101 reconfirmed -> R-101 fresh view works, REQ-050 risk is denied.
  const scopeCopy = restoreCopy(root, archive.backupDirs.pending, 'restored-scope');
  let scopeRuntime = await openRecovery(scopeCopy.paths);
  try {
    const scopeAdmit = scopeRuntime.recovery().admit(gateInput(archive, {
      currentTrustedReconfirmations: [reconfirm('A', 'R-101')]
    }));
    assert.equal(scopeAdmit.decision, 'fresh-baseline-only');
    assert.equal(scopeRuntime.recovery().state().status, 'fresh-baseline-only');
    const aView = await readObservations(scopeRuntime, 'A');
    assert.equal(aView.status, 'ok');
    assert.equal(aView.authGeneration, 1 + 2, 'blocked start + fresh admission rotate A generation');
    assert.deepEqual(await readRisk(scopeRuntime, 'A'), unavailable, 'R-101 reconfirmation does not open REQ-050 scope');
    assert.deepEqual(scopeRuntime.req050().risk().projection({ subject: 'A' }), unavailable);
    assert.deepEqual(scopeRuntime.req050().risk().candidates({ subject: 'A' }), unavailable);
    assert.deepEqual(scopeRuntime.req050().risk().history({ subject: 'A' }), unavailable);
    assert.equal(scopeRuntime.req050Perception('A').status, 'unavailable');
    assert.deepEqual(scopeRuntime.req050().grant({ subject: 'A', source: 'requirements' }), unavailable);
    assert.deepEqual(await readObservations(scopeRuntime, 'T'), unavailable);
    assert.deepEqual(await readRisk(scopeRuntime, 'T'), unavailable, 'T was not reconfirmed at all');
    assert.deepEqual(scopeRuntime.req050().checkpoint({ subject: 'A', source: 'deployments' }), unavailable);
    // A fresh runtime admission can widen only with a new valid current reconfirmation and new incarnation.
    const widened = scopeRuntime.recovery().admit(gateInput(archive, {
      currentTrustedReconfirmations: [reconfirm('A', 'R-101'), reconfirm('A', 'REQ-050')]
    }));
    assert.equal(widened.decision, 'fresh-baseline-only');
    assert.equal(scopeRuntime.recovery().state().recoveryIncarnation, 3);
    const aHistory = scopeRuntime.req050().risk().history({ subject: 'A' });
    assert.equal(aHistory.status, 'ok');
    assert.deepEqual(aHistory.intents.map(intent => [intent.intentKey, intent.status, intent.cancelReason]), [
      [archive.intentPendingA, 'cancelled', 'recovery-pending-no-auto-resend']
    ]);
    assert.deepEqual(scopeRuntime.req050().risk().candidates({ subject: 'A' }), { status: 'ok', candidates: [] });
    assert.deepEqual(scopeRuntime.req050().risk().candidates({ subject: 'T' }), unavailable);
    assert.equal(await scopeRuntime.close(), 'closed');
    scopeRuntime = undefined;
  } finally {
    if (scopeRuntime) { try { await scopeRuntime.close(); } catch { /* cleanup */ } }
  }

  // Scheduled due from the old backup stays cancelled with a recovery reason.
  const scheduledCopy = restoreCopy(root, archive.backupDirs.scheduled, 'restored-scheduled');
  const scheduledRuntime = await openRecovery(scheduledCopy.paths);
  try {
    assert.equal(scheduledRuntime.recovery().state().status, 'blocked');
    assert.deepEqual(await scheduledRuntime.close(), 'closed');
  } catch (error) {
    try { await scheduledRuntime.close(); } catch { /* cleanup */ }
    throw error;
  }
  const scheduledReopened = await openRecovery(scheduledCopy.paths);
  try {
    const admittedScheduled = scheduledReopened.recovery().admit(gateInput(archive));
    assert.equal(admittedScheduled.decision, 'fresh-baseline-only');
    const due = scheduledReopened.req050().risk().due({ subject: 'T' });
    assert.equal(due.status, 'ok');
    assert.equal(due.dues.length, 1);
    assert.equal(due.dues[0].dueToken, archive.scheduledDueToken);
    assert.equal(due.dues[0].state, 'cancelled');
    assert.equal(due.dues[0].cancelReason, 'recovery-delivery-closed');
    assert.deepEqual(scheduledReopened.req050().risk().candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    const staleDue = scheduledReopened.req050().risk().evaluate({
      subject: 'T', evaluatedAt: riskFx.T.t1030, dueToken: archive.scheduledDueToken
    });
    assert.deepEqual(staleDue, { status: 'stale-due', reason: 'recovery-delivery-closed' });
    assert.deepEqual(
      dbRows(scheduledCopy.paths.req050, "SELECT state, cancel_reason FROM risk_due WHERE subject = 'T'"),
      [['cancelled', 'recovery-delivery-closed']]
    );
    assert.equal(await scheduledReopened.close(), 'closed');
  } finally {
    try { await scheduledReopened.close(); } catch { /* cleanup */ }
  }

  // Accepted old reminder: history-only, accept/claim refused, projection not current.
  const acceptedCopy = restoreCopy(root, archive.backupDirs.accepted, 'restored-accepted');
  const acceptedRuntime = await openRecovery(acceptedCopy.paths);
  try {
    const acceptedAdmit = acceptedRuntime.recovery().admit(gateInput(archive, {
      currentTrustedReconfirmations: [reconfirm('A', 'R-101'), reconfirm('A', 'REQ-050'), reconfirm('T', 'REQ-050')]
    }));
    assert.equal(acceptedAdmit.decision, 'fresh-baseline-only');
    const risk = acceptedRuntime.req050().risk();
    const history = risk.history({ subject: 'T' });
    assert.equal(history.status, 'ok');
    assert.deepEqual(history.intents.map(intent => [intent.intentKey, intent.status, intent.attemptCount, intent.cancelReason]), [
      [archive.intentT, 'accepted', 1, null]
    ]);
    assert.deepEqual(risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    const projection = risk.projection({ subject: 'T' });
    assert.equal(projection.status, 'ok');
    assert.deepEqual(projection.notificationCandidates, []);
    assert.ok(projection.risks.every(item => item.attention.intent === null), 'old accepted is history-only, not current attention');
    assert.deepEqual(risk.accept({ subject: 'T', intentKey: archive.intentT, at: riskFx.T.t1040 }), {
      status: 'conflict', state: 'recovery-history-only'
    });
    assert.deepEqual(risk.claim({ subject: 'T', intentKey: archive.intentT, at: riskFx.T.t1040 }), {
      status: 'conflict', state: 'recovery-history-only'
    });
    assert.deepEqual(
      dbRows(acceptedCopy.paths.req050, 'SELECT subject, prior_status, disposition FROM recovery_fenced_intent ORDER BY subject'),
      [['A', 'pending', 'held-unknown-no-auto-resend'], ['T', 'accepted', 'history-only']]
    );
    assert.deepEqual(
      dbRows(acceptedCopy.paths.req050, "SELECT status, attempt_count, accepted_at FROM risk_intent WHERE subject = 'T'"),
      [['accepted', 1, riskFx.T.t1030Iso]]
    );
    assert.equal(await acceptedRuntime.close(), 'closed');
  } finally {
    try { await acceptedRuntime.close(); } catch { /* cleanup */ }
  }
});

test('DP-03 missed acceptance suppresses the exact reminder even before a due or episode existed in the backup', async t => {
  const archive = await prepareArchive(t);
  for (const snapshot of ['scheduled', 'pending', 'no-early-evaluation', 'next-already-accepted']) {
    const later = snapshot === 'no-early-evaluation';
    const nextAccepted = snapshot === 'next-already-accepted';
    const backup = later ? 'pending' : nextAccepted ? 'scheduled' : snapshot;
    const copy = restoreCopy(archive.root, archive.backupDirs[backup], 'missing-acceptance-' + snapshot);
    const first = await openRecovery(copy.paths);
    try {
      const input = gateInput(archive, {
        knownNewerEvidence: [{
          id: nextAccepted ? archive.intentT.replace(':ep1:', ':ep2:') : archive.intentT,
          kind: 'risk-acceptance', reflectedInBackup: false
        }]
      });
      assert.equal(first.recovery().admit(input).decision, 'fresh-baseline-only');
    } finally { await first.close(); }
    // Losing the external evidence on the next restart cannot undo the fence.
    const runtime = await openRecovery(copy.paths);
    try {
      assert.equal(runtime.recovery().admit(gateInput(archive, { knownNewerEvidence: [] })).decision, 'fresh-baseline-only');
      const store = runtime.req050(), risk = store.risk(), who = { subject: 'T' };
      const source = store.checkpoint({ ...who, source: 'deployments' });
      const commit = (id, readUnit) => store.applyDeploymentReadUnit(riskFx.deploymentCommandFor({
        ...who, generation: source.generation, expectedCursor: source.cursor,
        command: id, digest: 'digest-' + id, readUnit
      }));
      assert.equal(commit('baseline', riskFx.freshBaselineRead()).events, 0);
      for (const evaluatedAt of later ? [] : [riskFx.T.t1041, riskFx.fixedAt('11:11')]) {
        const current = risk.evaluate({ ...who, evaluatedAt });
        assert.deepEqual(current.newCandidates, [], snapshot);
        assert.deepEqual((await readRisk(runtime, 'T')).notificationCandidates, []);
        assert.equal(risk.due(who).dues.some(item => item.state === 'scheduled'), false);
        assert.deepEqual(risk.history(who).intents, []);
      }
      assert.notEqual(risk.accept({ ...who, intentKey: archive.intentT, at: riskFx.fixedAt('11:12') }).status, 'ok');
      const read = (status, sourceVersion, hhmm) => {
        const observedAt = riskFx.fixedAt(hhmm);
        return riskFx.twoPageRead({
          page1: { observedAt, items: [{ ...riskFx.RUN.dep7Failed7, status, sourceVersion, observedAt }] },
          page2: { observedAt, items: [] }
        });
      };
      assert.equal(commit('success', read('succeeded', 8, '11:15')).status, 'ok');
      assert.equal(commit('new-failure', read('failed', 9, '11:20')).status, 'ok');
      const newCycle = risk.evaluate({ ...who, evaluatedAt: riskFx.fixedAt('11:50') });
      if (nextAccepted) {
        assert.deepEqual(newCycle.newCandidates, []);
        assert.deepEqual(risk.history(who).intents, []);
        continue;
      }
      assert.equal(newCycle.newCandidates.length, 1);
      const { intentKey } = newCycle.newCandidates[0];
      assert.notEqual(intentKey, archive.intentT);
      assert.equal(risk.accept({ ...who, intentKey, at: riskFx.fixedAt('11:51') }).status, 'ok');
    } finally { await runtime.close(); }
  }
});

test('DP-03 a candidate paused by an outage before restore remains history-only after fresh source confirmation', async t => {
  const archive = await prepareArchive(t);
  const restored = restoreCopy(archive.root, archive.backupDirs.pending, 'restored-paused');
  const legacy = await openLegacy(restored.paths);
  try {
    const risk = legacy.req050().risk();
    risk.setConnectivity({ connectivity: 'disconnected', at: riskFx.T.t1010 });
    assert.equal(risk.history({ subject: 'A' }).intents[0].cancelReason, 'continuity-uncertain');
  } finally { await legacy.close(); }
  const runtime = await openRecovery(restored.paths);
  try {
    assert.equal(runtime.recovery().admit(gateInput(archive)).decision, 'fresh-baseline-only');
    const store = runtime.req050();
    const risk = store.risk();
    const checkpoint = store.checkpoint({ subject: 'A', source: 'deployments' });
    assert.equal(risk.setConnectivity({ connectivity: 'connected', at: riskFx.T.t1040 }).status, 'ok');
    const result = store.applyDeploymentReadUnit(riskFx.deploymentCommandFor({
      command: 'confirmed', digest: 'fresh', generation: checkpoint.generation, expectedCursor: checkpoint.cursor,
      readUnit: riskFx.freshBaselineRead()
    }));
    assert.equal(result.status, 'ok');
    const current = risk.evaluate({ subject: 'A', evaluatedAt: riskFx.T.t1041 });
    assert.deepEqual(current.newCandidates, []);
    assert.deepEqual(current.projection.notificationCandidates, []);
    assert.deepEqual(risk.candidates({ subject: 'A' }).candidates, []);
    assert.equal(risk.accept({ subject: 'A', intentKey: archive.intentPendingA, at: riskFx.T.t1045 }).status, 'conflict');
  } finally { await runtime.close(); }
});

test('DP-03 new explicit business event/evaluation under the new basis can create and accept a new reminder normally while old pending stays held', async t => {
  const archive = await prepareArchive(t);
  const restored = restoreCopy(archive.root, archive.backupDirs.pending, 'restored-new-business');
  let runtime = await openRecovery(restored.paths);
  try {
    assert.equal(runtime.recovery().state().status, 'blocked');
    const admitted = runtime.recovery().admit(gateInput(archive));
    assert.equal(admitted.decision, 'fresh-baseline-only');
    const risk = runtime.req050().risk();
    // Old pending A is held/cancelled, not deliverable.
    assert.deepEqual(risk.candidates({ subject: 'A' }), { status: 'ok', candidates: [] });
    assert.deepEqual(risk.history({ subject: 'A' }).intents.map(intent => [intent.status, intent.cancelReason]), [
      ['cancelled', 'recovery-pending-no-auto-resend']
    ]);
    // New explicit business read under T's reconfirmed REQ-050 scope and the new partition basis.
    const deployments = runtime.req050().checkpoint({ subject: 'T', source: 'deployments' });
    assert.equal(deployments.status, 'ok');
    assert.equal(deployments.coverage, 'unknown');
    assert.ok(deployments.generation > 1, 'recovery fence moved the source partition to a new generation');
    const command = riskFx.deploymentCommandFor({
      command: 'dep-recovery-new-live', digest: 'dep-recovery-new-live-digest',
      generation: deployments.generation, expectedCursor: deployments.cursor,
      subject: 'T', account: deployments.account, readUnit: riskFx.retryFailedRead()
    });
    const committed = runtime.req050().applyDeploymentReadUnit(command);
    assert.equal(committed.status, 'ok');
    const checkpointAfter = runtime.req050().checkpoint({ subject: 'T', source: 'deployments' });
    assert.equal(checkpointAfter.status, 'ok');
    assert.equal(checkpointAfter.coverage, 'partial');

    // Later explicit evaluation for T (no prior episodes in this backup) creates a fresh candidate.
    const evaluated = risk.evaluate({ subject: 'T', evaluatedAt: riskFx.T.t1100 });
    assert.equal(evaluated.status, 'ok');
    const freshIntent = evaluated.newCandidates[0];
    assert.ok(freshIntent, 'new explicit business evaluation creates a new candidate');
    assert.equal(freshIntent.status, 'pending');
    assert.equal(freshIntent.trigger, 'sustained');
    assert.equal(freshIntent.targetId, 'DEP-7');
    assert.deepEqual(risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [freshIntent] });
    // Old A reminder is still held and never auto-resent.
    assert.deepEqual(risk.candidates({ subject: 'A' }), { status: 'ok', candidates: [] });
    assert.deepEqual(risk.history({ subject: 'A' }).intents.map(intent => [intent.status, intent.cancelReason]), [
      ['cancelled', 'recovery-pending-no-auto-resend']
    ]);
    // The new reminder can be explicitly accepted; the old pending one still cannot.
    const acceptedNew = risk.accept({ subject: 'T', intentKey: freshIntent.intentKey, at: riskFx.T.t1100 });
    assert.equal(acceptedNew.status, 'ok');
    assert.equal(acceptedNew.intent.status, 'accepted');
    assert.deepEqual(risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    assert.deepEqual(risk.accept({ subject: 'A', intentKey: archive.intentPendingA, at: riskFx.T.t1100 }), {
      status: 'conflict', state: 'recovery-held-unknown-no-auto-resend'
    });
    const finalIntents = dbRows(restored.paths.req050, 'SELECT intent_key, subject, status, cancel_reason FROM risk_intent ORDER BY subject, status');
    assert.ok(finalIntents.some(row => row[1] === 'T' && row[2] === 'accepted'));
    assert.ok(finalIntents.some(row => row[0] === archive.intentPendingA && row[1] === 'A' && row[2] === 'cancelled' && row[3] === 'recovery-pending-no-auto-resend'));
    assert.equal(await runtime.close(), 'closed');
    runtime = undefined;
  } finally {
    if (runtime) { try { await runtime.close(); } catch { /* cleanup */ } }
  }
});

test('DP-03 F1 regression: explicit revocations inside a fresh incarnation persist, cannot be undone by direct grant, restart returns blocked and old fresh handles/reconfirmations do not auto-reopen', async t => {
  const archive = await prepareArchive(t);
  const restored = restoreCopy(archive.root, archive.backupDirs.claimed, 'restored-revocation-persist');
  let runtime = await openRecovery(restored.paths);
  try {
    assert.equal(runtime.recovery().state().status, 'blocked');
    const admitted = runtime.recovery().admit(gateInput(archive));
    assert.equal(admitted.decision, 'fresh-baseline-only');
    assert.equal(runtime.recovery().state().recoveryIncarnation, 2);
    const initialView = await readObservations(runtime, 'A');
    assert.equal(initialView.status, 'ok');
    const oldFreshCommand = seenCommand(initialView, initialView.events[0], {
      command: 'seen-before-revoke', digest: 'seen-before-revoke-digest', at: '2026-12-16T01:30:00Z'
    });
    const initialSeen = runtime.r101().markSeen(oldFreshCommand);
    assert.equal(initialSeen.status, 'ok');
    const tCheckpointBefore = runtime.req050().checkpoint({ subject: 'T', source: 'deployments' });
    assert.equal(tCheckpointBefore.status, 'ok');
    const aGenerationBefore = initialSeen.receipt.authGeneration;

    // Explicit revocations inside the same fresh incarnation.
    assert.deepEqual(runtime.r101().revoke('A'), { status: 'ok' });
    assert.deepEqual(runtime.req050().revoke({ subject: 'T', source: 'deployments' }), { status: 'ok' });

    // Immediate denial; direct grant is disabled in recovery-aware mode and cannot undo revocation.
    assert.deepEqual(await readObservations(runtime, 'A'), unavailable);
    assert.deepEqual(runtime.r101().read({ subject: 'A', requirementId: 'R-101' }), unavailable);
    assert.deepEqual(runtime.r101().markSeen(oldFreshCommand), unavailable);
    assert.deepEqual(runtime.r101().markSeen(seenCommand(initialView, initialView.events[0], {
      command: 'seen-after-revoke', digest: 'seen-after-revoke-digest'
    })), unavailable);
    assert.deepEqual(runtime.r101().grant('A'), unavailable);
    assert.deepEqual(await readObservations(runtime, 'A'), unavailable);
    assert.deepEqual(runtime.req050().grant({ subject: 'T', source: 'deployments' }), unavailable);
    assert.deepEqual(runtime.req050().checkpoint({ subject: 'T', source: 'deployments' }), unavailable);
    assert.deepEqual(runtime.req050().checkpoint({ subject: 'T', source: 'requirements' }), unavailable);
    assert.deepEqual(await readRisk(runtime, 'T'), unavailable);
    assert.deepEqual(runtime.req050().risk().history({ subject: 'T' }), unavailable);
    assert.deepEqual(runtime.req050().risk().candidates({ subject: 'T' }), unavailable);

    // Persisted recovery_state reflects the withdrawal; only A/REQ-050 remains reconfirmed.
    const stateAfterRevoke = runtime.recovery().state();
    assert.equal(stateAfterRevoke.status, 'fresh-baseline-only');
    assert.equal(stateAfterRevoke.recoveryIncarnation, 2);
    assert.deepEqual(stateAfterRevoke.reconfirmations.map(entry => [entry.subject, entry.scope]), [['A', 'REQ-050']]);
    assert.deepEqual(
      dbRows(restored.paths.r101, 'SELECT status, reconfirmations_json FROM recovery_state'),
      [['fresh-baseline-only', JSON.stringify([{ subject: 'A', scope: 'REQ-050' }])]]
    );
    // A's still-reconfirmed REQ-050 scope can read only history (old pending remains canceled).
    const aRiskHistory = runtime.req050().risk().history({ subject: 'A' });
    assert.equal(aRiskHistory.status, 'ok');
    assert.deepEqual(aRiskHistory.intents.map(intent => [intent.intentKey, intent.status, intent.cancelReason]), [
      [archive.intentPendingA, 'cancelled', 'recovery-pending-no-auto-resend']
    ]);
    assert.deepEqual(runtime.req050().risk().candidates({ subject: 'A' }), { status: 'ok', candidates: [] });
    // R-101 grants are gone; T's revoked deployments source is gone (remaining raw requirement grant does not authorize scope).
    assert.deepEqual(dbRows(restored.paths.r101, 'SELECT subject, requirementId FROM grant'), []);
    assert.deepEqual(
      dbRows(restored.paths.req050, 'SELECT g.subject, p.role FROM source_grant g JOIN source_partition p ON p.partition_key = g.partition_key ORDER BY g.subject, p.role'),
      [['A', 'deployments'], ['A', 'requirements'], ['T', 'requirements']]
    );

    // Option A: close/reopen always persists blocked with a new incarnation, no old reconfirmations/grants reconstructed.
    assert.equal(await runtime.close(), 'closed');
    runtime = await openRecovery(restored.paths);
    let reopenState = runtime.recovery().state();
    assert.equal(reopenState.status, 'blocked');
    assert.equal(reopenState.continuity, 'unknown');
    assert.equal(reopenState.recoveryIncarnation, 3);
    assert.equal(reopenState.admission, 'closed');
    assert.deepEqual(reopenState.reconfirmations, []);
    assert.deepEqual(
      dbRows(restored.paths.r101, 'SELECT status, incarnation, reconfirmations_json FROM recovery_state'),
      [['blocked', 3, '[]']]
    );
    assert.deepEqual(dbRows(restored.paths.r101, 'SELECT subject FROM grant'), []);
    assert.deepEqual(dbRows(restored.paths.req050, 'SELECT subject FROM source_grant'), []);
    assert.deepEqual(await readObservations(runtime, 'A'), unavailable);
    assert.deepEqual(runtime.r101().read({ subject: 'A', requirementId: 'R-101' }), unavailable);
    assert.deepEqual(runtime.r101().markSeen(oldFreshCommand), unavailable);
    assert.deepEqual(runtime.req050().checkpoint({ subject: 'T', source: 'deployments' }), unavailable);
    assert.deepEqual(await readRisk(runtime, 'A'), unavailable);
    assert.deepEqual(await readRisk(runtime, 'T'), unavailable);

    // A new explicit admit with only A/REQ-050 reopens only that scope; revoked A/R-101 and T/REQ-050 stay closed.
    const narrow = runtime.recovery().admit(gateInput(archive, {
      currentTrustedReconfirmations: [reconfirm('A', 'REQ-050')]
    }));
    assert.equal(narrow.decision, 'fresh-baseline-only');
    assert.equal(runtime.recovery().state().recoveryIncarnation, 4);
    assert.deepEqual(runtime.recovery().state().reconfirmations.map(entry => [entry.subject, entry.scope]), [['A', 'REQ-050']]);
    assert.deepEqual(await readObservations(runtime, 'A'), unavailable);
    assert.deepEqual(runtime.req050().checkpoint({ subject: 'T', source: 'deployments' }), unavailable);
    assert.deepEqual(runtime.req050().checkpoint({ subject: 'T', source: 'requirements' }), unavailable);
    assert.deepEqual(runtime.req050().risk().history({ subject: 'T' }), unavailable);
    assert.equal(runtime.req050().risk().history({ subject: 'A' }).status, 'ok');

    // Another explicit admit that includes A/R-101 reopens R-101 only for that new incarnation;
    // old fresh handle/receipt stay stale/history and the pre-revocation confirmation is not inherited.
    const reopened = runtime.recovery().admit(gateInput(archive, {
      currentTrustedReconfirmations: [reconfirm('A', 'R-101')]
    }));
    assert.equal(reopened.decision, 'fresh-baseline-only');
    assert.equal(runtime.recovery().state().recoveryIncarnation, 5);
    assert.deepEqual(runtime.recovery().state().reconfirmations.map(entry => [entry.subject, entry.scope]), [['A', 'R-101']]);
    const newBaseline = await readObservations(runtime, 'A');
    assert.equal(newBaseline.status, 'ok');
    assert.ok(newBaseline.authGeneration > aGenerationBefore);
    assert.equal(newBaseline.events[0].seen, false, 'pre-revocation confirmation is history only');
    assert.equal(newBaseline.seenCount, 0);
    assert.deepEqual(runtime.r101().markSeen(oldFreshCommand), { status: 'stale-handle' });
    const oldCommandNewHandle = runtime.r101().markSeen(seenCommand(newBaseline, newBaseline.events[0], {
      command: 'seen-before-revoke', digest: 'seen-before-revoke-digest', at: '2026-12-16T01:30:00Z'
    }));
    assert.equal(oldCommandNewHandle.status, 'conflict');
    const historical = runtime.r101().seenReceipt({ subject: 'A', command: 'seen-before-revoke' });
    assert.equal(historical.status, 'ok');
    assert.equal(historical.receipt.authGeneration, aGenerationBefore);
    assert.equal((await readObservations(runtime, 'A')).events[0].seen, false);
    // T (not included) remains denied and old pending/claimed rows stay persistently disabled.
    assert.deepEqual(runtime.req050().checkpoint({ subject: 'T', source: 'deployments' }), unavailable);
    assert.deepEqual(runtime.req050().risk().history({ subject: 'T' }), unavailable);
    assert.deepEqual(
      dbRows(restored.paths.req050, 'SELECT subject, status, attempt_count, cancel_reason FROM risk_intent ORDER BY subject'),
      [['A', 'cancelled', 0, 'recovery-pending-no-auto-resend'], ['T', 'cancelled', 1, 'recovery-claimed-uncertain-no-replay']]
    );
    assert.equal(await runtime.close(), 'closed');
    runtime = undefined;
  } finally {
    if (runtime) { try { await runtime.close(); } catch { /* cleanup */ } }
  }
});

test('DP-03 F2 regression: facades captured while fresh are fenced after a blocking admission and cannot read or write', async t => {
  const archive = await prepareArchive(t);
  const restored = restoreCopy(archive.root, archive.backupDirs.claimed, 'restored-facade-epoch');
  const runtime = await openRecovery(restored.paths);
  try {
    const admitted = runtime.recovery().admit(gateInput(archive));
    assert.equal(admitted.decision, 'fresh-baseline-only');
    assert.equal(runtime.recovery().state().recoveryIncarnation, 2);
    const oldR101 = runtime.r101();
    const oldReq = runtime.req050();
    const oldRisk = oldReq.risk();
    const oldSource = runtime.r101Source('A');
    const oldView = runtime.openView('A');
    const beforeBlock = await oldView.query(observations);
    assert.equal(beforeBlock.status, 'ok');
    assert.equal(oldSource.cut().status, 'ok');
    assert.equal(oldSource.head().status, 'ok');
    assert.equal(oldR101.snapshotHead().status, 'ok');

    const blocked = runtime.recovery().admit(gateInput(archive, {
      evidenceSource: 'conflicting', continuity: 'verified'
    }));
    assert.equal(blocked.decision, 'blocked');
    assert.equal(blocked.continuity, 'broken');
    assert.equal(runtime.recovery().state().status, 'blocked');
    assert.equal(runtime.recovery().state().recoveryIncarnation, 3);
    assert.deepEqual(runtime.recovery().state().reconfirmations, []);
    assert.deepEqual(dbRows(restored.paths.r101, 'SELECT subject FROM grant'), []);
    assert.deepEqual(dbRows(restored.paths.req050, 'SELECT subject FROM source_grant'), []);

    // Snapshot DB state after the blocking admission; old-facade calls below must not change any of it.
    const snapshot = () => ({
      grants: dbRows(restored.paths.r101, 'SELECT subject, requirementId FROM grant ORDER BY subject'),
      sourceGrants: dbRows(restored.paths.req050, 'SELECT subject, partition_key FROM source_grant ORDER BY subject, partition_key'),
      riskSourceState: dbRows(restored.paths.req050, 'SELECT partition_key, connectivity, changed_at_ms, changed_at FROM risk_source_state ORDER BY partition_key'),
      riskIntents: dbRows(restored.paths.req050, 'SELECT intent_key, status, attempt_count, cancel_reason FROM risk_intent ORDER BY intent_key'),
      recoveryState: dbRows(restored.paths.r101, 'SELECT status, incarnation, continuity FROM recovery_state'),
      recoveryFence: dbRows(restored.paths.req050, 'SELECT status, recovery_incarnation, delivery FROM recovery_fence')
    });
    const beforeOldFacadeCalls = snapshot();
    assert.deepEqual(beforeOldFacadeCalls.recoveryState, [['blocked', 3, 'broken']]);
    assert.equal(beforeOldFacadeCalls.riskSourceState.length, 1);
    assert.deepEqual(beforeOldFacadeCalls.riskSourceState.map(row => row.slice(1)), [['connected', null, null]]);

    // Old view/source closures from the fresh incarnation are fenced.
    assert.deepEqual(await oldView.query(observations), unavailable);
    assert.deepEqual(oldSource.cut(), { status: 'unavailable' });
    assert.deepEqual(oldSource.head(), { status: 'unavailable' });

    // Old R-101 facade closure: no snapshot head, revoke, grant, read or write succeeds.
    assert.deepEqual(oldR101.snapshotHead(), unavailable);
    assert.deepEqual(oldR101.revoke('A'), unavailable);
    assert.deepEqual(oldR101.grant('A'), unavailable);
    assert.deepEqual(oldR101.read({ subject: 'A', requirementId: 'R-101' }), unavailable);
    assert.deepEqual(oldR101.markSeen(archive.originalE1Command), unavailable);
    assert.deepEqual(oldR101.seenReceipt({ subject: 'A', command: 'seen-e1-list' }), unavailable);
    assert.deepEqual(oldR101.applyReschedule({}), unavailable);
    assert.deepEqual(oldR101.capture({ subject: 'A' }), unavailable);
    assert.deepEqual(oldR101.deltaState({ subject: 'A' }), unavailable);

    // Old REQ-050 facade closure: no checkpoint/receipt/notification/revoke/grant/commit succeeds.
    assert.deepEqual(oldReq.checkpoint({ subject: 'T', source: 'deployments' }), unavailable);
    assert.deepEqual(oldReq.checkpoint({ subject: 'A', source: 'requirements' }), unavailable);
    assert.deepEqual(oldReq.receipt({ subject: 'A', source: 'deployments', commandId: 'x' }), unavailable);
    assert.deepEqual(oldReq.notifications({ subject: 'T', source: 'deployments' }), unavailable);
    assert.deepEqual(oldReq.revoke({ subject: 'T', source: 'requirements' }), unavailable);
    assert.deepEqual(oldReq.grant({ subject: 'T', source: 'deployments' }), unavailable);
    assert.deepEqual(oldReq.applyDeploymentReadUnit({}), unavailable);
    assert.deepEqual(oldReq.applyRequirementReadUnit({}), unavailable);

    // Old risk facet closure: every method unavailable, especially setConnectivity cannot write.
    assert.deepEqual(oldRisk.evaluate({ subject: 'A', evaluatedAt: riskFx.T.t1000 }), unavailable);
    assert.deepEqual(oldRisk.projection({ subject: 'A' }), unavailable);
    assert.deepEqual(oldRisk.due({ subject: 'T' }), unavailable);
    assert.deepEqual(oldRisk.candidates({ subject: 'A' }), unavailable);
    assert.deepEqual(oldRisk.history({ subject: 'A' }), unavailable);
    assert.deepEqual(oldRisk.claim({ subject: 'A', intentKey: archive.intentPendingA, at: riskFx.T.t1000 }), unavailable);
    assert.deepEqual(oldRisk.accept({ subject: 'A', intentKey: archive.intentPendingA, at: riskFx.T.t1000 }), unavailable);
    assert.deepEqual(oldRisk.setConnectivity({ connectivity: 'disconnected', at: riskFx.T.t1010 }), unavailable);
    assert.deepEqual(oldRisk.setConnectivity({ connectivity: 'connected', at: riskFx.T.t1020 }), unavailable);
    assert.deepEqual(oldReq.risk().setConnectivity({ connectivity: 'disconnected', at: riskFx.T.t1010 }), unavailable);

    // New facade lookups after blocking are also closed.
    assert.deepEqual(runtime.r101().snapshotHead(), unavailable);
    assert.deepEqual(runtime.req050().risk().setConnectivity({ connectivity: 'disconnected', at: riskFx.T.t1010 }), unavailable);

    // No old-facade call changed any persisted state.
    assert.deepEqual(snapshot(), beforeOldFacadeCalls);
    assert.deepEqual(await runtime.close(), 'closed');
  } finally {
    try { await runtime.close(); } catch { /* cleanup */ }
  }
});

test('DP-03 O1 regression: withdrawing the last reconfirmation persists blocked in both owners, fences every subject/global op and old facades, survives restart blocked, and only a new explicit admit reopens', async t => {
  const archive = await prepareArchive(t);
  const restored = restoreCopy(archive.root, archive.backupDirs.claimed, 'restored-o1-last-withdraw');
  let runtime = await openRecovery(restored.paths);
  try {
    assert.equal(runtime.recovery().state().status, 'blocked');
    const admitted = runtime.recovery().admit(gateInput(archive));
    assert.equal(admitted.decision, 'fresh-baseline-only');
    assert.equal(runtime.recovery().state().recoveryIncarnation, 2);
    const oldR101 = runtime.r101();
    const oldRisk = runtime.req050().risk();
    assert.equal((await readObservations(runtime, 'A')).status, 'ok');
    assert.equal((await readRisk(runtime, 'A')).status, 'ok');
    assert.equal(oldR101.snapshotHead().status, 'ok');

    // Three reconfirmations exist: A/R-101, A/REQ-050, T/REQ-050.
    assert.deepEqual(runtime.r101().revoke('A'), { status: 'ok' });
    let state = runtime.recovery().state();
    assert.equal(state.status, 'fresh-baseline-only');
    assert.equal(state.recoveryIncarnation, 2);
    assert.deepEqual(state.reconfirmations.map(entry => [entry.subject, entry.scope]), [['A', 'REQ-050'], ['T', 'REQ-050']]);
    assert.deepEqual(runtime.req050().revoke({ subject: 'A', source: 'requirements' }), { status: 'ok' });
    state = runtime.recovery().state();
    assert.equal(state.status, 'fresh-baseline-only');
    assert.deepEqual(state.reconfirmations.map(entry => [entry.subject, entry.scope]), [['T', 'REQ-050']]);

    // Last reconfirmation withdrawn: O1 requires persisted blocked/closed, not fresh+[].
    assert.deepEqual(runtime.req050().revoke({ subject: 'T', source: 'deployments' }), { status: 'ok' });
    state = runtime.recovery().state();
    assert.equal(state.status, 'blocked');
    assert.equal(state.admission, 'closed');
    assert.equal(state.delivery, 'closed');
    assert.equal(state.realtime, false);
    assert.equal(state.recoveryClaim, 'unverified');
    assert.equal(state.continuity, 'unknown');
    assert.equal(state.recoveryIncarnation, 3);
    assert.deepEqual(state.reconfirmations, []);

    // Both SQLite owners carry the same blocked/closed fence; no grants remain.
    assert.deepEqual(
      dbRows(restored.paths.r101, 'SELECT status, incarnation, continuity, delivery, reconfirmations_json FROM recovery_state'),
      [['blocked', 3, 'unknown', 'closed', '[]']]
    );
    assert.deepEqual(
      dbRows(restored.paths.req050, 'SELECT status, recovery_incarnation, continuity, delivery FROM recovery_fence'),
      [['blocked', 3, 'unknown', 'closed']]
    );
    assert.deepEqual(dbRows(restored.paths.r101, 'SELECT subject FROM grant'), []);
    assert.deepEqual(dbRows(restored.paths.req050, 'SELECT subject FROM source_grant'), []);

    // Every subject and global operation is unavailable on new facades and previously captured facades.
    for (const subject of ['A', 'B', 'T']) {
      assert.deepEqual(await readObservations(runtime, subject), unavailable, subject);
      assert.deepEqual(await readRisk(runtime, subject), unavailable, subject);
      assert.deepEqual(runtime.r101().read({ subject, requirementId: 'R-101' }), unavailable, subject);
    }
    assert.deepEqual(runtime.r101().snapshotHead(), unavailable);
    assert.deepEqual(runtime.r101().grant('A'), unavailable);
    assert.deepEqual(runtime.r101().markSeen(archive.originalE1Command), unavailable);
    assert.deepEqual(runtime.req050().checkpoint({ subject: 'A', source: 'deployments' }), unavailable);
    assert.deepEqual(runtime.req050().checkpoint({ subject: 'T', source: 'deployments' }), unavailable);
    assert.deepEqual(runtime.req050().risk().setConnectivity({ connectivity: 'disconnected', at: riskFx.T.t1010 }), unavailable);
    assert.deepEqual(runtime.req050().risk().candidates({ subject: 'A' }), unavailable);
    assert.deepEqual(runtime.req050().risk().history({ subject: 'T' }), unavailable);
    assert.deepEqual(oldR101.snapshotHead(), unavailable);
    assert.deepEqual(oldR101.revoke('A'), unavailable);
    assert.deepEqual(oldRisk.setConnectivity({ connectivity: 'disconnected', at: riskFx.T.t1010 }), unavailable);
    assert.deepEqual(oldRisk.candidates({ subject: 'A' }), unavailable);
    assert.equal(dbRows(restored.paths.req050, 'SELECT connectivity FROM risk_source_state')[0][0], 'connected');
    assert.deepEqual(dbRows(restored.paths.r101, 'SELECT status, incarnation FROM recovery_state'), [['blocked', 3]]);
    assert.deepEqual(dbRows(restored.paths.req050, 'SELECT status, recovery_incarnation FROM recovery_fence'), [['blocked', 3]]);

    // close/reopen remains blocked (new incarnation), global ops still unavailable.
    assert.equal(await runtime.close(), 'closed');
    runtime = await openRecovery(restored.paths);
    state = runtime.recovery().state();
    assert.equal(state.status, 'blocked');
    assert.equal(state.recoveryIncarnation, 4);
    assert.deepEqual(state.reconfirmations, []);
    assert.deepEqual(await readObservations(runtime, 'A'), unavailable);
    assert.deepEqual(runtime.r101().snapshotHead(), unavailable);
    assert.deepEqual(runtime.req050().risk().setConnectivity({ connectivity: 'disconnected', at: riskFx.T.t1010 }), unavailable);
    assert.deepEqual(
      dbRows(restored.paths.r101, 'SELECT status, incarnation, reconfirmations_json FROM recovery_state'),
      [['blocked', 4, '[]']]
    );
    assert.deepEqual(
      dbRows(restored.paths.req050, 'SELECT status, recovery_incarnation FROM recovery_fence'),
      [['blocked', 4]]
    );
    assert.equal(dbRows(restored.paths.req050, 'SELECT connectivity FROM risk_source_state')[0][0], 'connected');

    // Only a new explicit valid admit reopens fresh; old reminders remain canceled.
    const reopened = runtime.recovery().admit(gateInput(archive));
    assert.equal(reopened.decision, 'fresh-baseline-only');
    assert.equal(runtime.recovery().state().status, 'fresh-baseline-only');
    assert.equal(runtime.recovery().state().recoveryIncarnation, 5);
    const baseline = await readObservations(runtime, 'A');
    assert.equal(baseline.status, 'ok');
    assert.equal(baseline.events[0].seen, false);
    assert.deepEqual(runtime.req050().risk().candidates({ subject: 'A' }), { status: 'ok', candidates: [] });
    assert.deepEqual(runtime.req050().risk().candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    assert.equal(await runtime.close(), 'closed');
    runtime = undefined;
  } finally {
    if (runtime) { try { await runtime.close(); } catch { /* cleanup */ } }
  }
});

test('DP-03 anti-bypass: recovery-marked blocked and fresh databases refuse legacy runtime access without clearing markers; recovery-aware reopen stays blocked until a new explicit admit; ordinary unmarked legacy stays compatible', async t => {
  const archive = await prepareArchive(t);

  // ---- blocked marked DB ----
  const blockedCopy = restoreCopy(archive.root, archive.backupDirs.claimed, 'marked-blocked');
  let rec = await openRecovery(blockedCopy.paths);
  assert.equal(rec.recovery().state().status, 'blocked');
  assert.equal(await rec.close(), 'closed');
  await assertLegacyRefusesMarked(blockedCopy.paths, 'blocked-marked');
  // Markers and owner state were not cleared by legacy attempts; old grants/reminders are not exposed or recreated.
  assert.deepEqual(dbRows(blockedCopy.paths.r101, 'SELECT status, incarnation FROM recovery_state'), [['blocked', 1]]);
  assert.deepEqual(dbRows(blockedCopy.paths.req050, 'SELECT status, recovery_incarnation, delivery FROM recovery_fence'), [['blocked', 1, 'closed']]);
  assert.deepEqual(dbRows(blockedCopy.paths.r101, 'SELECT subject FROM grant'), []);
  assert.deepEqual(dbRows(blockedCopy.paths.req050, 'SELECT subject FROM source_grant'), []);
  assert.deepEqual(
    dbRows(blockedCopy.paths.req050, 'SELECT subject, status, cancel_reason FROM risk_intent ORDER BY subject'),
    [['A', 'cancelled', 'recovery-pending-no-auto-resend'], ['T', 'cancelled', 'recovery-claimed-uncertain-no-replay']]
  );
  rec = await openRecovery(blockedCopy.paths);
  assert.equal(rec.recovery().state().status, 'blocked');
  assert.equal(rec.recovery().state().recoveryIncarnation, 2);
  assert.deepEqual(await readObservations(rec, 'A'), unavailable);
  assert.deepEqual(rec.req050().risk().candidates({ subject: 'A' }), unavailable);
  assert.equal(await rec.close(), 'closed');

  // ---- fresh marked DB (contains fresh grants, fresh seen row, old reminders fenced) ----
  const freshCopy = restoreCopy(archive.root, archive.backupDirs.claimed, 'marked-fresh');
  rec = await openRecovery(freshCopy.paths);
  assert.equal(rec.recovery().state().status, 'blocked');
  assert.equal(rec.recovery().admit(gateInput(archive)).decision, 'fresh-baseline-only');
  assert.equal(rec.recovery().state().status, 'fresh-baseline-only');
  assert.equal(rec.recovery().state().recoveryIncarnation, 2);
  const freshBaseline = await readObservations(rec, 'A');
  assert.equal(freshBaseline.status, 'ok');
  assert.equal(freshBaseline.events[0].seen, false);
  const freshSeen = rec.r101().markSeen(seenCommand(freshBaseline, freshBaseline.events[0], {
    command: 'seen-in-fresh-before-legacy-probe', digest: 'seen-in-fresh-before-legacy-probe-digest',
    at: '2026-12-16T02:00:00Z'
  }));
  assert.equal(freshSeen.status, 'ok');
  assert.equal((await readObservations(rec, 'A')).events[0].seen, true);
  assert.equal(await rec.close(), 'closed');
  const freshGrantsBefore = dbRows(freshCopy.paths.r101, 'SELECT subject, requirementId FROM grant ORDER BY subject');
  const freshSourceGrantsBefore = dbRows(freshCopy.paths.req050, 'SELECT subject, partition_key FROM source_grant ORDER BY subject, partition_key');
  const freshSeenBefore = dbRows(freshCopy.paths.r101, 'SELECT subject, auth_generation, observation_id, command FROM personal_seen ORDER BY subject, auth_generation, command');
  assert.deepEqual(freshGrantsBefore, [['A', 'R-101']]);
  assert.equal(freshSourceGrantsBefore.length, 4);
  assert.ok(freshSeenBefore.some(row => row[3] === 'seen-in-fresh-before-legacy-probe'));

  // Legacy runtime must refuse and expose nothing, leaving markers/grants/reminders untouched.
  await assertLegacyRefusesMarked(freshCopy.paths, 'fresh-marked');
  assert.deepEqual(dbRows(freshCopy.paths.r101, 'SELECT status, incarnation FROM recovery_state'), [['fresh-baseline-only', 2]]);
  assert.deepEqual(dbRows(freshCopy.paths.req050, 'SELECT status, recovery_incarnation FROM recovery_fence'), [['fresh-baseline-only', 2]]);
  assert.deepEqual(dbRows(freshCopy.paths.r101, 'SELECT subject, requirementId FROM grant ORDER BY subject'), freshGrantsBefore);
  assert.deepEqual(dbRows(freshCopy.paths.req050, 'SELECT subject, partition_key FROM source_grant ORDER BY subject, partition_key'), freshSourceGrantsBefore);
  assert.deepEqual(dbRows(freshCopy.paths.r101, 'SELECT subject, auth_generation, observation_id, command FROM personal_seen ORDER BY subject, auth_generation, command'), freshSeenBefore);

  // Recovery-aware reopen under option A is blocked (new incarnation), clears old grants, and never inherits the old fresh seen.
  rec = await openRecovery(freshCopy.paths);
  assert.equal(rec.recovery().state().status, 'blocked');
  assert.equal(rec.recovery().state().recoveryIncarnation, 3);
  assert.deepEqual(rec.recovery().state().reconfirmations, []);
  assert.deepEqual(await readObservations(rec, 'A'), unavailable);
  assert.deepEqual(dbRows(freshCopy.paths.r101, 'SELECT status, incarnation, reconfirmations_json FROM recovery_state'), [['blocked', 3, '[]']]);
  assert.deepEqual(dbRows(freshCopy.paths.req050, 'SELECT status, recovery_incarnation FROM recovery_fence'), [['blocked', 3]]);
  assert.deepEqual(dbRows(freshCopy.paths.r101, 'SELECT subject FROM grant'), []);
  assert.deepEqual(dbRows(freshCopy.paths.req050, 'SELECT subject FROM source_grant'), []);
  const readmitted = rec.recovery().admit(gateInput(archive));
  assert.equal(readmitted.decision, 'fresh-baseline-only');
  assert.equal(rec.recovery().state().recoveryIncarnation, 4);
  const reopenBaseline = await readObservations(rec, 'A');
  assert.equal(reopenBaseline.status, 'ok');
  assert.equal(reopenBaseline.events[0].seen, false, 'seen recorded before legacy probe/restart is history only');
  assert.ok(reopenBaseline.authGeneration > freshSeen.receipt.authGeneration);
  assert.deepEqual(rec.r101().markSeen(seenCommand(freshBaseline, freshBaseline.events[0], {
    command: 'seen-in-fresh-before-legacy-probe', digest: 'seen-in-fresh-before-legacy-probe-digest',
    at: '2026-12-16T02:00:00Z'
  })), { status: 'stale-handle' });
  assert.deepEqual(rec.req050().risk().candidates({ subject: 'A' }), { status: 'ok', candidates: [] });
  assert.deepEqual(rec.req050().risk().candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
  assert.equal(rec.req050().risk().history({ subject: 'A' }).intents[0].cancelReason, 'recovery-pending-no-auto-resend');
  assert.equal(await rec.close(), 'closed');

  // ---- ordinary never-recovery-marked legacy DB still works exactly as legacy ----
  const plainDir = join(archive.root, 'plain-legacy-new');
  mkdirSync(plainDir, { recursive: true });
  const plain = await openLegacy(pathsIn(plainDir));
  try {
    fx.seedSeenSlice(plain);
    const legacyView = await readObservations(plain, 'A');
    assert.equal(legacyView.status, 'ok');
    assert.equal(plain.recovery().enabled, false);
    assert.equal(plain.recovery().state().status, 'legacy');
    const legacyRiskA = plain.req050().risk().candidates({ subject: 'A' });
    assert.equal(legacyRiskA.status, 'ok');
    assert.equal(legacyRiskA.candidates.length, 1);
    assert.equal(legacyRiskA.candidates[0].status, 'pending');
    assert.deepEqual(dbRows(pathsIn(plainDir).r101, 'SELECT count(*) FROM recovery_state'), [[0]]);
    assert.deepEqual(dbRows(pathsIn(plainDir).req050, 'SELECT count(*) FROM recovery_fence'), [[0]]);
  } finally {
    assert.equal(await plain.close(), 'closed');
  }
  // An older unmarked temp backup (made before any recovery use) still opens in legacy mode.
  const unmarkedOld = restoreCopy(archive.root, archive.backupDirs.pending, 'unmarked-old-legacy');
  const oldLegacy = await openLegacy(unmarkedOld.paths);
  try {
    const oldView = await readObservations(oldLegacy, 'A');
    assert.equal(oldView.status, 'ok');
    assert.equal(oldView.events[0].seen, true);
    const oldCandidates = oldLegacy.req050().risk().candidates({ subject: 'A' });
    assert.equal(oldCandidates.status, 'ok');
    assert.equal(oldCandidates.candidates.length, 1);
    assert.equal(oldCandidates.candidates[0].status, 'pending');
  } finally {
    assert.equal(await oldLegacy.close(), 'closed');
  }
});

test('DP-03 anti-bypass markers: any durable recovery marker independently blocks legacy opt-out; recovery-aware start on a marked old DB still begins blocked and clears grants', async t => {
  const archive = await prepareArchive(t);
  const cases = [];

  // 1. R-101 recovery_state row only.
  const r101Only = restoreCopy(archive.root, archive.backupDirs.claimed, 'marker-r101-only');
  dbExec(r101Only.paths.r101,
    "INSERT INTO recovery_state(id, status, incarnation, continuity, delivery, reconfirmations_json, gate_json, updated_at) VALUES (1, 'blocked', 1, 'unknown', 'closed', '[]', '{}', '2026-12-16T00:00:00.000Z')");
  cases.push(['r101-recovery-state-only', r101Only.paths, 2]);

  // 2. REQ-050 recovery_fence row only.
  const fenceOnly = restoreCopy(archive.root, archive.backupDirs.claimed, 'marker-req-fence-only');
  dbExec(fenceOnly.paths.req050,
    "INSERT INTO recovery_fence(id, status, recovery_incarnation, continuity, delivery, gate_json, updated_at) VALUES (1, 'blocked', 1, 'unknown', 'closed', '{}', '2026-12-16T00:00:00.000Z')");
  cases.push(['req050-recovery-fence-only', fenceOnly.paths, 1]);

  // 3. REQ-050 recovery_fenced_intent row only.
  const fencedOnly = restoreCopy(archive.root, archive.backupDirs.claimed, 'marker-fenced-intent-only');
  dbExec(fencedOnly.paths.req050,
    "INSERT INTO recovery_fenced_intent(intent_key, subject, prior_status, disposition, cancel_reason, fenced_at) VALUES ('synthetic-old-intent', 'A', 'pending', 'held-unknown-no-auto-resend', 'recovery-pending-no-auto-resend', '2026-12-16T00:00:00.000Z')");
  cases.push(['req050-fenced-intent-only', fencedOnly.paths, 1]);

  // 4. Recovery-* cancel_reason residue only (no fence/recovery_state rows).
  const reasonOnly = restoreCopy(archive.root, archive.backupDirs.claimed, 'marker-recovery-reason-only');
  dbExec(reasonOnly.paths.req050,
    "UPDATE risk_intent SET status = 'cancelled', cancel_reason = 'recovery-pending-no-auto-resend' WHERE subject = 'A' AND status = 'pending'");
  cases.push(['req050-recovery-reason-only', reasonOnly.paths, 1]);

  for (const [label, paths, expectedIncarnation] of cases) {
    const legacy = legacyRuntime(paths);
    try {
      assert.equal(await legacy.start(), 'unavailable', label);
      assert.equal(legacy.r101(), undefined, label);
      assert.equal(legacy.req050(), undefined, label);
      assert.deepEqual(await legacy.openView('A').query(observations), unavailable, label);
    } finally {
      try { await legacy.close(); } catch { /* cleanup */ }
    }
    // Recovery-aware start must not trust/inherit the leftover marker: option A persists blocked and fences owners.
    let runtime = await openRecovery(paths);
    try {
      const state = runtime.recovery().state();
      assert.equal(state.status, 'blocked', label);
      assert.equal(state.recoveryIncarnation, expectedIncarnation, label);
      assert.equal(state.admission, 'closed', label);
      assert.deepEqual(state.reconfirmations, [], label);
      assert.deepEqual(await readObservations(runtime, 'A'), unavailable, label);
      assert.deepEqual(await readRisk(runtime, 'A'), unavailable, label);
      assert.equal(runtime.recovery().admit({}).decision, 'blocked', label);
      assert.deepEqual(dbRows(paths.r101, 'SELECT status, incarnation FROM recovery_state'), [['blocked', expectedIncarnation + 1]], label);
      assert.deepEqual(dbRows(paths.req050, 'SELECT status, recovery_incarnation FROM recovery_fence'), [['blocked', expectedIncarnation + 1]], label);
      assert.deepEqual(dbRows(paths.r101, 'SELECT subject FROM grant'), [], label);
      assert.deepEqual(dbRows(paths.req050, 'SELECT subject FROM source_grant'), [], label);
      assert.ok(dbRows(paths.req050, 'SELECT status FROM risk_intent').every(row => row[0] === 'cancelled' || row[0] === 'accepted'), label);
      assert.equal(await runtime.close(), 'closed');
      runtime = undefined;
    } finally {
      if (runtime) { try { await runtime.close(); } catch { /* cleanup */ } }
    }
  }
});

test('DP-03 state corruption/migration matrix: invalid recovery JSON, unknown status/continuity, malformed/missing recovery tables and malformed fence never open fresh or legacy; recovery-aware is blocked/unavailable with zero authorization', async t => {
  const archive = await prepareArchive(t);
  // Build a fresh marked recovery DB once, then mutate throwaway copies for each corruption case.
  const baseDir = join(archive.root, 'corrupt-fresh-base');
  mkdirSync(baseDir, { recursive: true });
  const basePaths = pathsIn(baseDir);
  for (const entry of ['r101.sqlite', 'req050.sqlite']) {
    copyFileSync(join(archive.backupDirs.claimed, entry), join(baseDir, entry));
  }
  let runtime = await openRecovery(basePaths);
  try {
    assert.equal(runtime.recovery().state().status, 'blocked');
    assert.equal(runtime.recovery().admit(gateInput(archive)).decision, 'fresh-baseline-only');
    const baseView = await readObservations(runtime, 'A');
    assert.equal(runtime.r101().markSeen(seenCommand(baseView, baseView.events[0], {
      command: 'seen-corrupt-base', digest: 'seen-corrupt-base-digest', at: '2026-12-16T02:10:00Z'
    })).status, 'ok');
    assert.equal(await runtime.close(), 'closed');
    runtime = undefined;
  } finally {
    if (runtime) { try { await runtime.close(); } catch { /* cleanup */ } }
  }

  const variants = [
    {
      name: 'invalid-reconfirmations-json',
      db: 'r101',
      sql: "UPDATE recovery_state SET reconfirmations_json = '{not-json', status = 'fresh-baseline-only', incarnation = 9 WHERE id = 1"
    },
    {
      name: 'fresh-with-empty-reconfirmations-and-invalid-gate',
      db: 'r101',
      sql: "UPDATE recovery_state SET gate_json = 'not-json', reconfirmations_json = '[]', status = 'fresh-baseline-only', incarnation = 9 WHERE id = 1"
    },
    {
      name: 'unknown-recovery-status',
      db: 'r101',
      sql: "PRAGMA ignore_check_constraints=ON; UPDATE recovery_state SET status = 'bogus', incarnation = 9 WHERE id = 1"
    },
    {
      name: 'unknown-continuity',
      db: 'r101',
      sql: "PRAGMA ignore_check_constraints=ON; UPDATE recovery_state SET continuity = 'mystery', incarnation = 9 WHERE id = 1"
    },
    {
      name: 'malformed-recovery-state-schema',
      db: 'r101',
      sql: "DROP TABLE recovery_state; CREATE TABLE recovery_state (id INTEGER PRIMARY KEY, status TEXT);"
    },
    {
      name: 'missing-recovery-state-table-req-still-marked',
      db: 'r101',
      sql: "DROP TABLE recovery_state;"
    },
    {
      name: 'malformed-recovery-fence-row',
      db: 'req050',
      sql: "PRAGMA ignore_check_constraints=ON; UPDATE recovery_fence SET status = 'bogus', recovery_incarnation = 9, gate_json = 'not-json'"
    }
  ];
  const matrix = [];
  for (const variant of variants) {
    const copy = restoreCopy(archive.root, baseDir, 'corrupt-' + variant.name);
    dbExec(copy.paths[variant.db], variant.sql);
    // A marked database is never handed back to legacy, even when its state is corrupt.
    await assertLegacyRefusesMarked(
      copy.paths, variant.name,
      variant.name === 'malformed-recovery-state-schema' ? 'legacy-runtime-unavailable' : 'recovery-marked-requires-recovery-mode'
    );
    const firstOutcome = await assertRecoveryFailClosed(copy.paths, variant.name);
    // Second recovery-aware attempt still fails closed (unusable runtime or blocked persisted; never fresh).
    const secondOutcome = await assertRecoveryFailClosed(copy.paths, variant.name + '-retry');
    matrix.push({ variant: variant.name, legacy: 'unavailable', first: firstOutcome.outcome, second: secondOutcome.outcome });
  }
  t.diagnostic('DP03_CORRUPT_STATE_MATRIX ' + JSON.stringify(matrix));
});

test('DP-03 WAL/SHM/recovery-copy fault matrix: incomplete or corrupted active SQLite/WAL/SHM copies either fail start unavailable or start strictly blocked with zero old authorization/deliverable reminders', async t => {
  const archive = await prepareArchive(t);
  const liveDir = join(archive.root, 'wal-live');
  mkdirSync(liveDir, { recursive: true });
  const livePaths = pathsIn(liveDir);
  for (const entry of ['r101.sqlite', 'req050.sqlite']) {
    copyFileSync(join(archive.backupDirs.claimed, entry), join(liveDir, entry));
  }
  const legacy = await openLegacy(livePaths);
  const snapshotNames = [
    'r101.sqlite', 'r101.sqlite-wal', 'r101.sqlite-shm',
    'req050.sqlite', 'req050.sqlite-wal', 'req050.sqlite-shm'
  ];
  let sizes;
  try {
    assert.equal(legacy.recovery().enabled, false);
    const legacyView = await readObservations(legacy, 'A');
    assert.equal(legacyView.status, 'ok');
    assert.equal(legacyView.events[0].seen, true);
    assert.equal(legacy.req050().risk().setConnectivity({ connectivity: 'connected', at: riskFx.T.t1010 }).status, 'ok');
    sizes = Object.fromEntries(snapshotNames.map(name => [name, statSync(join(liveDir, name)).size]));
    assert.ok(sizes['r101.sqlite-wal'] > 0 && sizes['req050.sqlite-wal'] > 0, JSON.stringify(sizes));
    // Copy the active database plus WAL/SHM into isolated fault directories while the legacy writer is still open.
    for (const variant of ['wal-garbage', 'wal-truncated', 'missing-wal-stale-shm', 'missing-shm-wal-present', 'shm-garbage', 'db-only-no-wal-shm', 'db-header-garbage']) {
      const dir = join(archive.root, variant);
      mkdirSync(dir, { recursive: true });
      const names = variant === 'db-only-no-wal-shm' || variant === 'db-header-garbage'
        ? ['r101.sqlite', 'req050.sqlite']
        : snapshotNames;
      for (const name of names) copyFileSync(join(liveDir, name), join(dir, name));
    }
  } finally {
    assert.equal(await legacy.close(), 'closed');
  }
  const pathsOf = variant => pathsIn(join(archive.root, variant));
  const r101Wal = join(archive.root, 'wal-garbage', 'r101.sqlite-wal');
  const reqWal = join(archive.root, 'wal-garbage', 'req050.sqlite-wal');
  writeFileSync(r101Wal, Buffer.alloc(64, 0xff));
  writeFileSync(reqWal, Buffer.alloc(64, 0xff));

  for (const name of ['r101.sqlite-wal', 'req050.sqlite-wal']) {
    truncateSync(join(archive.root, 'wal-truncated', name), 100);
  }

  rmSync(join(archive.root, 'missing-wal-stale-shm', 'r101.sqlite-wal'));
  rmSync(join(archive.root, 'missing-wal-stale-shm', 'req050.sqlite-wal'));
  rmSync(join(archive.root, 'missing-shm-wal-present', 'r101.sqlite-shm'));
  rmSync(join(archive.root, 'missing-shm-wal-present', 'req050.sqlite-shm'));
  writeFileSync(join(archive.root, 'shm-garbage', 'r101.sqlite-shm'), Buffer.alloc(64, 0xaa));
  writeFileSync(join(archive.root, 'shm-garbage', 'req050.sqlite-shm'), Buffer.alloc(64, 0xaa));
  writeFileSync(join(archive.root, 'db-header-garbage', 'r101.sqlite'), Buffer.alloc(128, 0xaa));
  writeFileSync(join(archive.root, 'db-header-garbage', 'req050.sqlite'), Buffer.alloc(128, 0xaa));

  const matrix = [];
  for (const variant of ['wal-garbage', 'wal-truncated', 'missing-wal-stale-shm', 'missing-shm-wal-present', 'shm-garbage', 'db-only-no-wal-shm', 'db-header-garbage']) {
    const outcome = await assertRecoveryFailClosed(pathsOf(variant), variant);
    matrix.push({ variant, outcome: outcome.outcome, status: outcome.status });
  }
  t.diagnostic('DP03_WAL_STATE_MATRIX ' + JSON.stringify(matrix));
});

test('DP-03 BUSY/single-writer matrix: external BEGIN IMMEDIATE locks make recovery-aware start/admit fail closed without partial owner state, release+retry converges consistently', async t => {
  const archive = await prepareArchive(t);
  const snapshot = paths => ({
    r101Marker: dbRows(paths.r101, 'SELECT count(*) FROM recovery_state')[0][0],
    reqMarker: dbRows(paths.req050, 'SELECT count(*) FROM recovery_fence')[0][0],
    reqFenced: dbRows(paths.req050, 'SELECT count(*) FROM recovery_fenced_intent')[0][0],
    recoveryStateRow: dbRows(paths.r101, 'SELECT status, incarnation, continuity, delivery, reconfirmations_json, gate_json, updated_at FROM recovery_state').map(row => [row[0], row[1], row[2], row[3], row[4], row[5], row[6]]),
    recoveryFenceRow: dbRows(paths.req050, 'SELECT status, recovery_incarnation, continuity, delivery, gate_json, updated_at FROM recovery_fence').map(row => [row[0], row[1], row[2], row[3], row[4], row[5]]),
    fencedIntents: dbRows(paths.req050, 'SELECT intent_key, subject, prior_status, disposition, cancel_reason, fenced_at FROM recovery_fenced_intent ORDER BY intent_key'),
    r101Grants: dbRows(paths.r101, 'SELECT subject, requirementId FROM grant ORDER BY subject'),
    reqGrants: dbRows(paths.req050, 'SELECT subject, partition_key FROM source_grant ORDER BY subject, partition_key'),
    riskIntents: dbRows(paths.req050, 'SELECT intent_key, subject, status, attempt_count, cancel_reason FROM risk_intent ORDER BY intent_key'),
    riskDue: dbRows(paths.req050, 'SELECT due_token, subject, state, cancel_reason FROM risk_due ORDER BY due_token'),
    sourceState: dbRows(paths.req050, 'SELECT partition_key, connectivity, changed_at_ms, changed_at FROM risk_source_state ORDER BY partition_key')
  });

  // Start locked on R-101: preflight write probe fails before either owner is touched.
  const startLockR101 = restoreCopy(archive.root, archive.backupDirs.claimed, 'busy-start-lock-r101');
  const beforeStartR101 = snapshot(startLockR101.paths);
  let locker = new DatabaseSync(startLockR101.paths.r101);
  locker.exec('PRAGMA busy_timeout=0');
  locker.exec('BEGIN IMMEDIATE');
  let runtime = recoveryRuntime(startLockR101.paths, false);
  let started = await runtime.start();
  assert.equal(started, 'unavailable');
  let state = runtime.recovery().state();
  assert.equal(state.status, 'unavailable');
  assert.equal(state.admission, 'closed');
  assert.equal(state.delivery, 'closed');
  assert.equal(runtime.r101(), undefined);
  assert.equal(runtime.req050(), undefined);
  assert.deepEqual(await runtime.openView('A').query(observations), unavailable);
  assert.deepEqual({ ...runtime.recovery().admit({}) }, { status: 'unavailable', reason: 'runtime-unavailable' });
  assert.deepEqual(snapshot(startLockR101.paths), beforeStartR101, 'R-101 lock failure must not partially fence either owner');
  locker.exec('ROLLBACK');
  locker.close();
  runtime = await openRecovery(startLockR101.paths);
  assert.equal(runtime.recovery().state().status, 'blocked');
  assert.equal(runtime.recovery().state().recoveryIncarnation, 1);
  assert.deepEqual(dbRows(startLockR101.paths.r101, 'SELECT status, incarnation FROM recovery_state'), [['blocked', 1]]);
  assert.deepEqual(dbRows(startLockR101.paths.req050, 'SELECT status, recovery_incarnation FROM recovery_fence'), [['blocked', 1]]);
  assert.equal(runtime.recovery().admit(gateInput(archive)).decision, 'fresh-baseline-only');
  assert.equal(runtime.recovery().state().recoveryIncarnation, 2);
  assert.equal(await runtime.close(), 'closed');

  // Start locked on REQ-050: R-101 probe is read/rollback only; risk fence transaction fails and rolls back.
  const startLockReq = restoreCopy(archive.root, archive.backupDirs.claimed, 'busy-start-lock-req050');
  const beforeStartReq = snapshot(startLockReq.paths);
  locker = new DatabaseSync(startLockReq.paths.req050);
  locker.exec('PRAGMA busy_timeout=0');
  locker.exec('BEGIN IMMEDIATE');
  runtime = recoveryRuntime(startLockReq.paths, false);
  started = await runtime.start();
  assert.equal(started, 'unavailable');
  state = runtime.recovery().state();
  assert.equal(state.status, 'unavailable');
  assert.equal(state.admission, 'closed');
  assert.equal(state.delivery, 'closed');
  assert.equal(runtime.r101(), undefined);
  assert.equal(runtime.req050(), undefined);
  assert.deepEqual(snapshot(startLockReq.paths), beforeStartReq, 'REQ-050 lock failure must not partially fence either owner');
  locker.exec('ROLLBACK');
  locker.close();
  runtime = await openRecovery(startLockReq.paths);
  assert.equal(runtime.recovery().state().status, 'blocked');
  assert.equal(runtime.recovery().state().recoveryIncarnation, 1);
  assert.deepEqual(dbRows(startLockReq.paths.r101, 'SELECT status, incarnation FROM recovery_state'), [['blocked', 1]]);
  assert.deepEqual(dbRows(startLockReq.paths.req050, 'SELECT status, recovery_incarnation FROM recovery_fence'), [['blocked', 1]]);
  assert.equal(runtime.recovery().admit(gateInput(archive)).decision, 'fresh-baseline-only');
  assert.equal(await runtime.close(), 'closed');

  // Admit locked on each owner while already fresh: failed admit leaves both SQLite files unchanged,
  // fences the old runtime/facades, leaks no SQLite details, and requires a new runtime after release.
  for (const ownerDb of ['r101', 'req050']) {
    const copy = restoreCopy(archive.root, archive.backupDirs.claimed, 'busy-admit-lock-' + ownerDb);
    runtime = await openRecovery(copy.paths);
    assert.equal(runtime.recovery().admit(gateInput(archive)).decision, 'fresh-baseline-only');
    assert.equal(runtime.recovery().state().recoveryIncarnation, 2);
    const oldR101 = runtime.r101();
    const oldRisk = runtime.req050().risk();
    assert.equal(oldR101.snapshotHead().status, 'ok');
    const beforeAdmitLock = snapshot(copy.paths);
    locker = new DatabaseSync(copy.paths[ownerDb]);
    locker.exec('PRAGMA busy_timeout=0');
    locker.exec('BEGIN IMMEDIATE');
    const failedAdmit = runtime.recovery().admit(gateInput(archive));
    assert.deepEqual({ ...failedAdmit }, { status: 'unavailable', reason: 'recovery-fence-failed' }, ownerDb);
    assert.equal(/SQLITE|busy|locked|error/i.test(JSON.stringify(failedAdmit)), false, 'error details must not leak');
    state = runtime.recovery().state();
    assert.equal(state.status, 'unavailable');
    assert.equal(state.admission, 'closed');
    assert.equal(state.delivery, 'closed');
    assert.deepEqual(oldR101.snapshotHead(), unavailable);
    assert.deepEqual(oldRisk.setConnectivity({ connectivity: 'disconnected', at: riskFx.T.t1020 }), unavailable);
    assert.deepEqual(await readObservations(runtime, 'A'), unavailable);
    assert.deepEqual(snapshot(copy.paths), beforeAdmitLock, ownerDb + ' lock failure must not partially change either owner');
    locker.exec('ROLLBACK');
    locker.close();
    await runtime.close();
    // New recovery-aware runtime after release: option A blocked, then explicit admit converges consistently.
    runtime = await openRecovery(copy.paths);
    assert.equal(runtime.recovery().state().status, 'blocked');
    assert.equal(runtime.recovery().state().recoveryIncarnation, 3);
    assert.deepEqual(dbRows(copy.paths.r101, 'SELECT status, incarnation FROM recovery_state'), [['blocked', 3]]);
    assert.deepEqual(dbRows(copy.paths.req050, 'SELECT status, recovery_incarnation FROM recovery_fence'), [['blocked', 3]]);
    assert.equal(runtime.recovery().admit(gateInput(archive)).decision, 'fresh-baseline-only');
    assert.equal(runtime.recovery().state().recoveryIncarnation, 4);
    assert.deepEqual(dbRows(copy.paths.r101, 'SELECT status, incarnation FROM recovery_state'), [['fresh-baseline-only', 4]]);
    assert.deepEqual(dbRows(copy.paths.req050, 'SELECT status, recovery_incarnation FROM recovery_fence'), [['fresh-baseline-only', 4]]);
    assert.equal((await readObservations(runtime, 'A')).status, 'ok');
    assert.equal(await runtime.close(), 'closed');
    runtime = undefined;
  }
});

test('DP-03 two recovery-aware instances: a second start supersedes the first fresh instance in SQLite; old facades and admits are fenced, no double-fresh authorization, only one explicit fresh incarnation remains', async t => {
  const archive = await prepareArchive(t);
  const copy = restoreCopy(archive.root, archive.backupDirs.claimed, 'two-recovery-instances');
  const first = await openRecovery(copy.paths);
  let second;
  try {
    assert.equal(first.recovery().state().status, 'blocked');
    assert.equal(first.recovery().admit(gateInput(archive)).decision, 'fresh-baseline-only');
    assert.equal(first.recovery().state().status, 'fresh-baseline-only');
    assert.equal(first.recovery().state().recoveryIncarnation, 2);
    const oldR101 = first.r101();
    const oldRisk = first.req050().risk();
    const oldView = first.openView('A');
    assert.equal(oldR101.snapshotHead().status, 'ok');
    assert.equal((await oldView.query(observations)).status, 'ok');
    assert.equal(first.recovery().state().reconfirmations.length, 3);

    second = await openRecovery(copy.paths);
    assert.equal(second.recovery().state().status, 'blocked');
    assert.equal(second.recovery().state().recoveryIncarnation, 3);
    assert.deepEqual(second.recovery().state().reconfirmations, []);
    // Persisted state is blocked; first instance's fresh state is superseded and all old capabilities are fenced.
    assert.equal(first.recovery().state().status, 'unavailable');
    assert.equal(first.recovery().state().reason, 'recovery-state-superseded');
    assert.equal(first.recovery().state().admission, 'closed');
    assert.equal(first.recovery().state().delivery, 'closed');
    assert.deepEqual(await oldView.query(observations), unavailable);
    assert.deepEqual(oldR101.snapshotHead(), unavailable);
    assert.deepEqual(oldR101.revoke('A'), unavailable);
    assert.deepEqual(oldRisk.setConnectivity({ connectivity: 'disconnected', at: riskFx.T.t1020 }), unavailable);
    assert.deepEqual(await readObservations(first, 'A'), unavailable);
    assert.deepEqual(first.r101().snapshotHead(), unavailable);
    assert.deepEqual(first.req050().risk().candidates({ subject: 'A' }), unavailable);
    const staleAdmit = first.recovery().admit(gateInput(archive));
    assert.deepEqual({ ...staleAdmit }, { status: 'unavailable', reason: 'runtime-unavailable' });
    assert.deepEqual(dbRows(copy.paths.r101, 'SELECT status, incarnation, reconfirmations_json FROM recovery_state'), [['blocked', 3, '[]']]);
    assert.deepEqual(dbRows(copy.paths.req050, 'SELECT status, recovery_incarnation FROM recovery_fence'), [['blocked', 3]]);
    assert.deepEqual(dbRows(copy.paths.r101, 'SELECT subject FROM grant'), []);
    assert.deepEqual(dbRows(copy.paths.req050, 'SELECT subject FROM source_grant'), []);
    assert.deepEqual(await readObservations(second, 'A'), unavailable);

    // Only the second instance, with a new explicit admit, opens a fresh baseline.
    assert.equal(second.recovery().admit(gateInput(archive)).decision, 'fresh-baseline-only');
    assert.equal(second.recovery().state().status, 'fresh-baseline-only');
    assert.equal(second.recovery().state().recoveryIncarnation, 4);
    const secondBaseline = await readObservations(second, 'A');
    assert.equal(secondBaseline.status, 'ok');
    assert.equal(secondBaseline.events[0].seen, false);
    assert.equal(second.r101().snapshotHead().status, 'ok');
    // First instance remains superseded/unusable even after second becomes fresh.
    assert.equal(first.recovery().state().status, 'unavailable');
    assert.deepEqual(oldR101.snapshotHead(), unavailable);
    assert.deepEqual(oldRisk.setConnectivity({ connectivity: 'disconnected', at: riskFx.T.t1030 }), unavailable);
    const stillStaleAdmit = first.recovery().admit(gateInput(archive));
    assert.deepEqual({ ...stillStaleAdmit }, { status: 'unavailable', reason: 'runtime-unavailable' });
    assert.deepEqual(dbRows(copy.paths.r101, 'SELECT status, incarnation FROM recovery_state'), [['fresh-baseline-only', 4]]);
    assert.deepEqual(dbRows(copy.paths.req050, 'SELECT status, recovery_incarnation FROM recovery_fence'), [['fresh-baseline-only', 4]]);
    assert.deepEqual(dbRows(copy.paths.r101, 'SELECT subject, requirementId FROM grant ORDER BY subject'), [['A', 'R-101']]);
    assert.equal(await second.close(), 'closed');
    second = undefined;
    await first.close();
  } finally {
    if (second) { try { await second.close(); } catch { /* cleanup */ } }
    try { await first.close(); } catch { /* cleanup */ }
  }
});

test('DP-03 abrupt child process termination (SIGKILL, not hardware power loss): recovery-aware DB with fresh WAL state reopens blocked with a new incarnation, no old grants/handles/reminders revive and SQLite remains usable', async t => {
  const archive = await prepareArchive(t);
  const copy = restoreCopy(archive.root, archive.backupDirs.claimed, 'killed-child');
  const infoPath = join(archive.root, 'killed-child-info.json');
  const backendUrl = pathToFileURL(join(TEST_WORKSPACE, 'packages', 'dsh-plugin', 'dist', 'backend.js')).href;
  const childCode = [
    "import { writeFileSync } from 'node:fs';",
    "import { createManagedBackendRuntime } from '" + backendUrl + "';",
    "const rt = createManagedBackendRuntime({ r101DatabasePath: process.env.CHILD_R101, req050DatabasePath: process.env.CHILD_REQ050, recovery: { mode: 'fail-closed' } });",
    "const started = await rt.start();",
    "const admitted = rt.recovery().admit(JSON.parse(process.env.CHILD_GATE));",
    "const view = await rt.openView('A').query({ capability: process.env.CHILD_OBS_CAP, requirementId: 'R-101' });",
    "let seen = null;",
    "let cmd = null;",
    "if (view.status === 'ok' && view.events.length > 0) {",
    "  const event = view.events[0];",
    "  cmd = { subject: 'A', command: 'seen-child-before-kill', digest: 'seen-child-before-kill-digest', handle: view.viewToken, requirementId: 'R-101', observationId: event.eventId, evidenceVersion: event.evidenceVersion, at: '2026-12-16T02:30:00Z' };",
    "  seen = rt.r101().markSeen(cmd);",
    "}",
    "writeFileSync(process.env.CHILD_INFO, JSON.stringify({ pid: process.pid, started, decision: admitted.decision, status: rt.recovery().state().status, incarnation: rt.recovery().state().recoveryIncarnation, handle: view.viewToken, seenStatus: seen && seen.status, receipt: seen && seen.receipt, cmd }));",
    "process.kill(process.pid, 'SIGKILL');"
  ].join('\n');
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', childCode], {
    cwd: TEST_WORKSPACE,
    encoding: 'utf8',
    timeout: 30000,
    windowsHide: true,
    env: {
      ...process.env,
      CHILD_R101: copy.paths.r101,
      CHILD_REQ050: copy.paths.req050,
      CHILD_INFO: infoPath,
      CHILD_GATE: JSON.stringify(gateInput(archive)),
      CHILD_OBS_CAP: fx.OBSERVATIONS_CAPABILITY
    }
  });
  assert.equal(existsSync(infoPath), true, 'child info missing; status=' + String(child.status) + ' signal=' + String(child.signal) + ' stderr=' + String(child.stderr));
  assert.ok(child.status !== 0 || child.signal !== null, 'child must terminate abruptly, got status=' + String(child.status));
  const info = JSON.parse(readFileSync(infoPath, 'utf8'));
  assert.equal(info.started, 'started');
  assert.equal(info.decision, 'fresh-baseline-only');
  assert.equal(info.status, 'fresh-baseline-only');
  assert.equal(info.incarnation, 2);
  assert.equal(info.handle.length > 0, true);
  assert.equal(info.seenStatus, 'ok');
  t.diagnostic('DP03_CHILD_KILL ' + JSON.stringify({
    childStatus: child.status, childSignal: child.signal,
    started: info.started, decision: info.decision, incarnation: info.incarnation, seenStatus: info.seenStatus
  }));
  // No runtime.close(): fresh state + grants + seen rows were left in SQLite/WAL by the killed child.
  const rawAfterKill = dbRows(copy.paths.r101, 'SELECT subject FROM grant');
  assert.deepEqual(rawAfterKill, [['A']]);
  const rawSeenAfterKill = dbRows(copy.paths.r101, "SELECT command, auth_generation FROM personal_seen WHERE command = 'seen-child-before-kill'");
  assert.equal(rawSeenAfterKill.length, 1);

  // Parent recovery-aware reopen: option A always blocked/new incarnation, no old grants or reminder revived.
  let runtime = await openRecovery(copy.paths);
  try {
    const state = runtime.recovery().state();
    assert.equal(state.status, 'blocked');
    assert.equal(state.continuity, 'unknown');
    assert.equal(state.recoveryIncarnation, 3);
    assert.deepEqual(state.reconfirmations, []);
    assert.deepEqual(await readObservations(runtime, 'A'), unavailable);
    assert.deepEqual(runtime.r101().markSeen(info.cmd), unavailable);
    assert.deepEqual(dbRows(copy.paths.r101, 'SELECT status, incarnation, reconfirmations_json FROM recovery_state'), [['blocked', 3, '[]']]);
    assert.deepEqual(dbRows(copy.paths.req050, 'SELECT status, recovery_incarnation FROM recovery_fence'), [['blocked', 3]]);
    assert.deepEqual(dbRows(copy.paths.r101, 'SELECT subject FROM grant'), []);
    assert.deepEqual(dbRows(copy.paths.req050, 'SELECT subject FROM source_grant'), []);
    assert.deepEqual(
      dbRows(copy.paths.req050, 'SELECT subject, status, cancel_reason FROM risk_intent ORDER BY subject'),
      [['A', 'cancelled', 'recovery-pending-no-auto-resend'], ['T', 'cancelled', 'recovery-claimed-uncertain-no-replay']]
    );
    assert.deepEqual(dbRows(copy.paths.r101, 'PRAGMA integrity_check'), [['ok']]);
    assert.deepEqual(dbRows(copy.paths.req050, 'PRAGMA integrity_check'), [['ok']]);

    // New explicit admit opens fresh gen newer than child's; old child handle/receipt are stale/history only.
    assert.equal(runtime.recovery().admit(gateInput(archive)).decision, 'fresh-baseline-only');
    assert.equal(runtime.recovery().state().recoveryIncarnation, 4);
    const reopenBaseline = await readObservations(runtime, 'A');
    assert.equal(reopenBaseline.status, 'ok');
    assert.equal(reopenBaseline.events[0].seen, false);
    assert.ok(reopenBaseline.authGeneration > info.receipt.authGeneration);
    assert.deepEqual(runtime.r101().markSeen(info.cmd), { status: 'stale-handle' });
    const oldCmdNewHandle = runtime.r101().markSeen(seenCommand(reopenBaseline, reopenBaseline.events[0], {
      command: 'seen-child-before-kill', digest: 'seen-child-before-kill-digest', at: '2026-12-16T02:30:00Z'
    }));
    assert.equal(oldCmdNewHandle.status, 'conflict');
    assert.equal(runtime.r101().seenReceipt({ subject: 'A', command: 'seen-child-before-kill' }).receipt.authGeneration, info.receipt.authGeneration);
    assert.equal((await readObservations(runtime, 'A')).events[0].seen, false);
    assert.deepEqual(runtime.req050().risk().candidates({ subject: 'A' }), { status: 'ok', candidates: [] });
    assert.deepEqual(runtime.req050().risk().candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    assert.equal(await runtime.close(), 'closed');
    runtime = undefined;
  } finally {
    if (runtime) { try { await runtime.close(); } catch { /* cleanup */ } }
  }
});

test('DP-03 F3 regression: a superseded recovery-aware instance cannot read the new fresh generation through r101Perception/req050Perception, while fresh, blocked and ordinary legacy perception paths remain correct', async t => {
  const archive = await prepareArchive(t);
  const copy = restoreCopy(archive.root, archive.backupDirs.claimed, 'f3-perception-supersede');
  let first = await openRecovery(copy.paths);
  let second;
  let third;
  try {
    assert.equal(first.recovery().state().status, 'blocked');
    assert.equal(first.recovery().admit(gateInput(archive)).decision, 'fresh-baseline-only');
    assert.equal(first.recovery().state().recoveryIncarnation, 2);
    // Normal fresh perceptions for the first instance.
    const firstR101 = first.r101Perception('A');
    assert.equal(firstR101.status, undefined);
    assert.equal(firstR101.original, '2026-12-18');
    assert.equal(firstR101.next, '2026-12-20');
    assert.equal(firstR101.changed, true);
    assert.equal(firstR101.coverage, 'complete');
    const firstReqA = first.req050Perception('A');
    assert.equal(firstReqA.requirementId, 'REQ-050');
    assert.equal(typeof firstReqA.plannedDate, 'string');
    assert.equal(typeof firstReqA.version, 'string');
    assert.equal(firstReqA.deployment.outcome, 'failed');
    const firstReqT = first.req050Perception('T');
    assert.equal(firstReqT.requirementId, 'REQ-050');
    assert.equal(typeof firstReqT.plannedDate, 'string');

    // Second instance starts blocked inc3: first perceptions must become unavailable immediately.
    second = await openRecovery(copy.paths);
    assert.equal(second.recovery().state().status, 'blocked');
    assert.equal(second.recovery().state().recoveryIncarnation, 3);
    assert.equal(first.recovery().state().status, 'unavailable');
    assert.equal(first.recovery().state().reason, 'recovery-state-superseded');
    assert.deepEqual(first.r101Perception('A'), { status: 'unavailable' });
    assert.deepEqual(first.req050Perception('A'), { status: 'unavailable' });
    assert.deepEqual(first.req050Perception('T'), { status: 'unavailable' });

    // Second instance opens fresh inc4 with new generations and new protected data.
    assert.equal(second.recovery().admit(gateInput(archive)).decision, 'fresh-baseline-only');
    assert.equal(second.recovery().state().recoveryIncarnation, 4);
    assert.equal(first.recovery().state().status, 'unavailable');
    assert.equal(first.recovery().state().reason, 'recovery-state-superseded');
    const leakedR101 = first.r101Perception('A');
    assert.deepEqual(leakedR101, { status: 'unavailable' });
    for (const key of ['original', 'next', 'changed', 'occurrences', 'coverage']) {
      assert.equal(Object.hasOwn(leakedR101, key), false, 'superseded r101Perception must not expose ' + key);
    }
    const leakedReqA = first.req050Perception('A');
    assert.deepEqual(leakedReqA, { status: 'unavailable' });
    for (const key of ['requirementId', 'plannedDate', 'version', 'deployment', 'quality', 'rescheduled', 'original', 'occurrences']) {
      assert.equal(Object.hasOwn(leakedReqA, key), false, 'superseded req050Perception(A) must not expose ' + key);
    }
    const leakedReqT = first.req050Perception('T');
    assert.deepEqual(leakedReqT, { status: 'unavailable' });
    for (const key of ['requirementId', 'plannedDate', 'version', 'deployment', 'quality', 'rescheduled', 'original', 'occurrences']) {
      assert.equal(Object.hasOwn(leakedReqT, key), false, 'superseded req050Perception(T) must not expose ' + key);
    }
    // Other first-instance surfaces stay unavailable too.
    assert.deepEqual(first.r101().snapshotHead(), unavailable);
    assert.deepEqual(first.r101().read({ subject: 'A', requirementId: 'R-101' }), unavailable);
    assert.deepEqual(first.req050().checkpoint({ subject: 'A', source: 'deployments' }), unavailable);
    assert.deepEqual(await first.openView('A').query(observations), unavailable);
    assert.equal(first.r101Source('A'), undefined);
    assert.equal(first.r101View('A'), undefined);
    assert.deepEqual({ ...first.recovery().admit(gateInput(archive)) }, { status: 'unavailable', reason: 'runtime-unavailable' });

    // Only the second (current) instance can read new fresh perception data.
    const secondR101 = second.r101Perception('A');
    assert.equal(secondR101.status, undefined);
    assert.equal(secondR101.original, '2026-12-18');
    assert.equal(secondR101.next, '2026-12-20');
    assert.equal(secondR101.changed, true);
    assert.deepEqual(secondR101.occurrences, firstR101.occurrences);
    const secondReqA = second.req050Perception('A');
    assert.equal(secondReqA.requirementId, 'REQ-050');
    assert.equal(typeof secondReqA.plannedDate, 'string');
    assert.equal(typeof secondReqA.version, 'string');
    assert.equal(secondReqA.deployment.outcome, 'failed');
    const secondReqT = second.req050Perception('T');
    assert.equal(secondReqT.requirementId, 'REQ-050');
    assert.equal(typeof secondReqT.plannedDate, 'string');
    // Fresh second instance scopes are intact: B was never reconfirmed.
    assert.deepEqual(second.req050Perception('B'), { status: 'unavailable' });
    assert.deepEqual(second.r101Perception('B'), { status: 'unavailable' });

    // Blocked recovery-aware runtime: perception unavailable shapes on a new fresh open.
    assert.equal(await second.close(), 'closed');
    second = undefined;
    third = await openRecovery(copy.paths);
    assert.equal(third.recovery().state().status, 'blocked');
    assert.deepEqual(third.r101Perception('A'), { status: 'unavailable' });
    assert.deepEqual(third.req050Perception('A'), { status: 'unavailable' });
    assert.deepEqual(third.req050Perception('T'), { status: 'unavailable' });
    assert.equal(await third.close(), 'closed');
    third = undefined;

    // Ordinary never-recovery-marked legacy DB: perception behavior unchanged.
    const legacyDir = join(archive.root, 'f3-plain-legacy');
    mkdirSync(legacyDir, { recursive: true });
    const legacy = await openLegacy(pathsIn(legacyDir));
    try {
      fx.seedSeenSlice(legacy);
      const legacyR101 = legacy.r101Perception('A');
      assert.equal(legacyR101.next, '2026-12-20');
      assert.equal(legacyR101.original, '2026-12-18');
      const legacyReq = legacy.req050Perception('A');
      assert.equal(legacyReq.requirementId, 'REQ-050');
      assert.equal(typeof legacyReq.plannedDate, 'string');
      assert.equal(legacy.recovery().state().status, 'legacy');
      assert.equal(legacy.recovery().state().realtime, true);
    } finally {
      assert.equal(await legacy.close(), 'closed');
    }
    assert.equal(await first.close(), 'closed');
    first = undefined;
  } finally {
    if (third) { try { await third.close(); } catch { /* cleanup */ } }
    if (second) { try { await second.close(); } catch { /* cleanup */ } }
    if (first) { try { await first.close(); } catch { /* cleanup */ } }
  }
});

test('DP-03 O3 regression: a transient legacy acquisition failure reports unavailable/refused, and a successful retry on the same runtime clears the stale refusal back to legacy/realtime true', async t => {
  const root = scratch(t, 'worknerve-dp03-o3-');
  const dir = join(root, 'transient-legacy');
  mkdirSync(dir, { recursive: true });
  const paths = pathsIn(dir);
  // External writer lock makes the first legacy open/seed attempt fail transiently.
  let locker = new DatabaseSync(paths.r101);
  locker.exec('PRAGMA busy_timeout=0');
  locker.exec('BEGIN IMMEDIATE');
  const runtime = legacyRuntime(paths);
  try {
    const first = await runtime.start();
    assert.equal(first, 'unavailable');
    assert.deepEqual({ ...runtime.recovery().state() }, {
      enabled: false, status: 'unavailable', admission: 'closed', delivery: 'closed', realtime: false,
      recoveryClaim: 'unverified', reason: 'legacy-runtime-unavailable'
    });
    assert.equal(runtime.r101(), undefined);
    assert.equal(runtime.req050(), undefined);
    assert.deepEqual(await runtime.openView('A').query(observations), unavailable);
    assert.deepEqual({ ...runtime.recovery().admit({}) }, { status: 'unavailable', reason: 'recovery-not-enabled' });

    // Remove the transient condition and retry the SAME runtime instance.
    locker.exec('ROLLBACK');
    locker.close();
    locker = undefined;
    const second = await runtime.start();
    assert.equal(second, 'started');
    assert.deepEqual({ ...runtime.recovery().state() }, {
      enabled: false, status: 'legacy', delivery: 'legacy', realtime: true
    });
    // Working legacy behavior is fully available again, not just the state label.
    fx.seedSeenSlice(runtime);
    const view = await readObservations(runtime, 'A');
    assert.equal(view.status, 'ok');
    assert.equal(view.events[0].eventId, E1_ID);
    assert.equal(runtime.r101().snapshotHead().status, 'ok');
    const risk = await readRisk(runtime, 'A');
    assert.equal(risk.status, 'ok');
    assert.equal(risk.notificationCandidates.length, 1);
    assert.equal(risk.notificationCandidates[0].status, 'pending');
    assert.deepEqual({ ...runtime.recovery().state() }, {
      enabled: false, status: 'legacy', delivery: 'legacy', realtime: true
    });
    // A marked database still refuses on the same/any legacy runtime.
    assert.equal(await runtime.close(), 'closed');
  } finally {
    if (locker) {
      try { locker.exec('ROLLBACK'); } catch { /* cleanup */ }
      try { locker.close(); } catch { /* cleanup */ }
    }
    try { await runtime.close(); } catch { /* cleanup */ }
  }
});
