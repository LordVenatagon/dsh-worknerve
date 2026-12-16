// WN-M3-DP03-RESTORE (#71 follow-up): recovery-aware managed runtime enforcement.
//
// Uses only public synthetic data and throwaway SQLite/WAL databases under the
// OS temp directory. Exercises the real production recovery gate, R-101 owner,
// REQ-050/REQ-050-risk owner, and the explicit recovery-aware managed runtime.
// It verifies a bounded fail-closed slice only: not rollback resistance, not a
// production recovery plan, not real hosts/enterprises/external delivery.

import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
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
