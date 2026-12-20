import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createManagedBackendRuntime } from '@worknerve/dsh-plugin/backend';
import * as fx from '../fixtures/risk-episode.mjs';

const riskQuery = { capability: 'perception.risk.read', requirementId: fx.REQ050 };
const unavailable = { status: 'unavailable' };
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const versionPattern = /^rv1:[0-9a-f]{16}$/;

function scratch(t) {
  const root = mkdtempSync(join(tmpdir(), 'worknerve-risk-'));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  return join(root, 'req050.sqlite');
}

async function open(path) {
  const runtime = createManagedBackendRuntime({ req050DatabasePath: path });
  assert.equal(await runtime.start(), 'started');
  const store = runtime.req050();
  assert.ok(store);
  assert.ok(store.risk);
  return { runtime, store, risk: store.risk() };
}

// T is an explicitly granted synthetic tester with both source grants. Under
// #66 grant semantics each partition generation increments once (-> g2).
async function openWithTester(t) {
  const path = scratch(t);
  const opened = await open(path);
  assert.deepEqual(opened.store.grant({ subject: 'T', source: 'requirements' }), { status: 'ok' });
  assert.deepEqual(opened.store.grant({ subject: 'T', source: 'deployments' }), { status: 'ok' });
  assert.equal(opened.store.checkpoint({ subject: 'A', source: 'deployments' }).generation, 2);
  assert.equal(opened.store.checkpoint({ subject: 'T', source: 'requirements' }).generation, 2);
  return { ...opened, path };
}

function dbRows(path, sql, ...parameters) {
  const database = new DatabaseSync(path);
  try {
    return database.prepare(sql).all(...parameters).map(row => Object.values(row));
  } finally {
    database.close();
  }
}

function sourceRows(path) {
  return {
    events: dbRows(path, 'SELECT seq, occurrence_key, entity_id, prior_state, next_state, observed_at, delivery, cause FROM source_event ORDER BY seq'),
    notifications: dbRows(path, 'SELECT seq, occurrence_key, run_id, status, observed_at FROM source_notification ORDER BY seq'),
    runs: dbRows(path, 'SELECT run_id, status, source_version, observed_at, updated_seq FROM deployment_run_fact ORDER BY run_id'),
    partitions: dbRows(path, 'SELECT role, generation_dummy FROM (SELECT role, authorization_generation AS generation_dummy, parent_cursor, coverage, checkpoint_version, last_observed_at FROM source_partition) ORDER BY role')
  };
}

function riskItem(projection, targetId) {
  assert.equal(projection.status, 'ok');
  const found = projection.risks.find(item => item.targetId === targetId);
  assert.ok(found, 'expected risk projection for ' + targetId);
  return found;
}

// Reconnect only restores transport. These scenarios include a fresh,
// authorized observation of the same failed version at that exact time.
function confirmFailure(store, observedAt, failure = fx.RUN.dep7Failed7) {
  const result = store.applyDeploymentReadUnit(fx.deploymentCommandFor({
    command: 'confirm-' + observedAt, digest: 'fresh-' + observedAt,
    readUnit: fx.twoPageRead({
      page1: { observedAt, items: [failure] },
      page2: { observedAt, items: [] }
    })
  }));
  assert.equal(result.status, 'ok');
  assert.equal(result.replayed, false);
  assert.equal(result.events, 0);
  assert.equal(result.notifications, 0);
}

async function assertQueryMatches(runtime, subject, projection) {
  const queried = await runtime.openView(subject).query(riskQuery);
  assert.deepEqual(queried, projection);
  assert.match(projection.version, versionPattern);
  assert.equal(projection.stamp.token, projection.version);
  assert.equal(projection.stamp.evaluatedAt, projection.evaluatedAt);
}

const EV_RUNNING_6 = Object.freeze({
  seq: 1, occurrenceKey: 'run:DEP-7:status:running:v6', runId: 'DEP-7',
  status: 'running', priorStatus: null, observedAt: '2026-12-15T09:55:00+08:00', delivery: 'live'
});
const EV_FAILED_7 = Object.freeze({
  seq: 2, occurrenceKey: 'run:DEP-7:status:failed:v7', runId: 'DEP-7',
  status: 'failed', priorStatus: 'running', observedAt: '2026-12-15T10:00:00+08:00', delivery: 'live'
});
const EV_RUNNING_8 = Object.freeze({
  seq: 4, occurrenceKey: 'run:DEP-7:status:running:v8', runId: 'DEP-7',
  status: 'running', priorStatus: 'failed', observedAt: '2026-12-15T10:05:00+08:00', delivery: 'live'
});
const EV_FAILED_9 = Object.freeze({
  seq: 6, occurrenceKey: 'run:DEP-7:status:failed:v9', runId: 'DEP-7',
  status: 'failed', priorStatus: 'running', observedAt: '2026-12-15T10:10:00+08:00', delivery: 'live'
});
const EV_SUCCEEDED_8 = Object.freeze({
  seq: 4, occurrenceKey: 'run:DEP-7:status:succeeded:v8', runId: 'DEP-7',
  status: 'succeeded', priorStatus: 'failed', observedAt: '2026-12-15T10:20:00+08:00', delivery: 'live'
});

const POLICY_A = Object.freeze({
  profileId: 'req050-profile-a-initiator', profileVersion: 1, role: 'initiator', trigger: 'immediate',
  sustainedWindowMs: null, confirmationRef: 'synthetic-confirmation:req050:a:initiator:immediate:v1'
});
const POLICY_T = Object.freeze({
  profileId: 'req050-profile-t-tester', profileVersion: 1, role: 'tester', trigger: 'sustained',
  sustainedWindowMs: 1800000, confirmationRef: 'synthetic-confirmation:req050:t:tester:sustained-30m:v1'
});
const EPISODE_T = 'req050:execution-exception:T:DEP-7:ep1';
const EPISODE_A_7 = 'req050:execution-exception:A:DEP-7:ep1';
const EPISODE_A_8 = 'req050:execution-exception:A:DEP-8:ep1';
const INTENT_T = 'risk-intent:T:DEP-7:' + EPISODE_T + ':req050-profile-t-tester:sustained:local-workbench-candidate';
const INTENT_A_7 = 'risk-intent:A:DEP-7:' + EPISODE_A_7 + ':req050-profile-a-initiator:immediate:local-workbench-candidate';
const INTENT_A_8 = 'risk-intent:A:DEP-8:' + EPISODE_A_8 + ':req050-profile-a-initiator:immediate:local-workbench-candidate';

test('#67 fixed-clock sample: immediate initiator, 30m tester window, independent retry failures keep episode start, 10:30 clock emits no business event and restart never repeats prompts', async t => {
  const path2 = scratch(t);
  const first = await open(path2);
  let { runtime: live, store: liveStore, risk: liveRisk } = first;
  try {
    assert.deepEqual(liveStore.grant({ subject: 'T', source: 'requirements' }), { status: 'ok' });
    assert.deepEqual(liveStore.grant({ subject: 'T', source: 'deployments' }), { status: 'ok' });

    // Initial authorized projection is empty, deterministic and token-free;
    // unauthorized subjects and bad requests reveal nothing.
    const empty = await live.openView('A').query(riskQuery);
    assert.equal(empty.status, 'ok');
    assert.equal(empty.requirementId, 'REQ-050');
    assert.equal(empty.evaluatedAt, null);
    assert.deepEqual(empty.risks, []);
    assert.deepEqual(empty.due, []);
    assert.deepEqual(empty.notificationCandidates, []);
    assert.match(empty.version, versionPattern);
    assert.deepEqual(await live.openView('B').query(riskQuery), unavailable);
    assert.deepEqual(await live.openView('A').query({ capability: 'perception.risk.read', requirementId: 'REQ-999' }), unavailable);
    assert.deepEqual(await live.openView('A').query({ capability: 'perception.risk.read' }), unavailable);
    assert.deepEqual(await live.openView('A').query({ capability: 'perception.risk.read', requirementId: 'REQ-050', continuation: 'x' }), { status: 'invalid-request' });
    assert.deepEqual(await live.openView('A').query({ capability: 'perception.risk.none', requirementId: 'REQ-050' }), { status: 'unsupported' });
    assert.deepEqual(liveRisk.evaluate({ subject: 'B', evaluatedAt: fx.T.t1000 }), unavailable);
    assert.deepEqual(liveRisk.due({ subject: 'B' }), unavailable);
    assert.deepEqual(liveRisk.candidates({ subject: 'B' }), unavailable);
    assert.deepEqual(liveRisk.history({ subject: 'B' }), unavailable);
    assert.deepEqual(liveRisk.projection({ subject: 'B' }), unavailable);

    // 10:00 DEP-7 failed v7 is committed by the real #66 ingestion path.
    const failure = liveStore.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-1', digest: 'dep-d1', readUnit: fx.firstFailureRead()
    }));
    assert.equal(failure.status, 'ok');
    assert.equal(failure.outcome, 'partial');
    assert.equal(failure.cursor, 'dep-c0:g2');
    assert.equal(failure.events, 3);
    assert.equal(failure.notifications, 1);

    // ---- 10:00 initiator A: immediate candidate ----
    const a1000 = liveRisk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1000 });
    assert.equal(a1000.status, 'ok');
    assert.equal(a1000.evaluatedAt, fx.T.t1000Iso);
    assert.equal(a1000.newCandidates.length, 1);
    assert.deepEqual(a1000.newCandidates[0], {
      intentKey: INTENT_A_7, targetId: 'DEP-7', episodeKey: EPISODE_A_7,
      status: 'pending', trigger: 'immediate', priority: 'attention',
      profileId: 'req050-profile-a-initiator', profileVersion: 1,
      reasonCode: 'immediate-failure', attemptCount: 0,
      createdAt: fx.T.t1000Iso, updatedAt: fx.T.t1000Iso,
      acceptedAt: null, cancelledAt: null, cancelReason: null
    });
    const projA1000 = a1000.projection;
    assert.deepEqual(projA1000.risks, [{
      observationId: 'req050-observation:A:execution-exception:DEP-7',
      ruleKey: 'execution-exception', targetId: 'DEP-7',
      signal: {
        truth: 'true', provenance: 'derived', coverage: 'partial', limitations: ['source-partial'],
        ruleVersion: 'req050-risk/v1', evaluatedAt: fx.T.t1000Iso, reasonCode: 'target-failed',
        basisRefs: [
          'req050:deployment-status:1:run:DEP-7:status:running:v6',
          'req050:deployment-status:2:run:DEP-7:status:failed:v7'
        ],
        lastKnown: null, evidence: [EV_RUNNING_6, EV_FAILED_7]
      },
      episode: {
        episodeKey: EPISODE_A_7, status: 'active', startedAt: fx.T.t1000Iso,
        continuity: { status: 'verified', verifiedSince: fx.T.t1000Iso, interrupted: false, lastVerifiedAt: fx.T.t1000Iso },
        endedAt: null, endReason: null, noticeBarred: false
      },
      attention: {
        eligibility: 'eligible', priority: 'attention', trigger: 'immediate',
        reasonCode: 'immediate-failure-eligible', nextDueAt: null,
        policy: POLICY_A, intent: a1000.newCandidates[0]
      }
    }]);
    assert.deepEqual(projA1000.due, []);
    assert.deepEqual(projA1000.notificationCandidates, [a1000.newCandidates[0]]);
    await assertQueryMatches(live, 'A', projA1000);
    assert.deepEqual(liveRisk.projection({ subject: 'A' }), projA1000);
    assert.deepEqual(liveRisk.candidates({ subject: 'A' }), { status: 'ok', candidates: [a1000.newCandidates[0]] });
    // Repeated evaluation/time at the same fact never duplicates the candidate.
    const a1000Again = liveRisk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1000 });
    assert.equal(a1000Again.status, 'ok');
    assert.deepEqual(a1000Again.newCandidates, []);
    assert.equal(liveRisk.candidates({ subject: 'A' }).candidates.length, 1);
    assert.equal(liveRisk.history({ subject: 'A' }).intents.length, 1);

    // Local claim -> accepted handoff is explicit; second claim cannot race.
    const claimedA = liveRisk.claim({ subject: 'A', intentKey: INTENT_A_7, at: fx.T.t1000 });
    assert.equal(claimedA.status, 'ok');
    assert.equal(claimedA.intent.status, 'claimed');
    assert.equal(claimedA.intent.attemptCount, 1);
    assert.deepEqual(liveRisk.claim({ subject: 'A', intentKey: INTENT_A_7, at: fx.T.t1000 }), { status: 'conflict', state: 'claimed' });
    const acceptedA = liveRisk.accept({ subject: 'A', intentKey: INTENT_A_7, at: fx.T.t1000 });
    assert.equal(acceptedA.status, 'ok');
    assert.equal(acceptedA.intent.status, 'accepted');
    assert.equal(acceptedA.intent.attemptCount, 1);
    assert.equal(acceptedA.intent.acceptedAt, fx.T.t1000Iso);
    assert.deepEqual(liveRisk.accept({ subject: 'A', intentKey: INTENT_A_7, at: fx.T.t1005 }), { status: 'ok', intent: acceptedA.intent });
    assert.deepEqual(liveRisk.candidates({ subject: 'A' }), { status: 'ok', candidates: [] });
    const aAfterAccept = await live.openView('A').query(riskQuery);
    assert.deepEqual(aAfterAccept.notificationCandidates, []);
    assert.equal(riskItem(aAfterAccept, 'DEP-7').attention.eligibility, 'eligible');
    assert.equal(riskItem(aAfterAccept, 'DEP-7').attention.intent.status, 'accepted');
    assert.equal(riskItem(aAfterAccept, 'DEP-7').attention.intent.acceptedAt, fx.T.t1000Iso);

    // ---- 10:00 tester T: deferred, explicit confirmed 30m window -> due 10:30 ----
    const t1000 = liveRisk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1000 });
    assert.equal(t1000.status, 'ok');
    assert.deepEqual(t1000.newCandidates, []);
    const projT1000 = t1000.projection;
    assert.deepEqual(projT1000.risks, [{
      observationId: 'req050-observation:T:execution-exception:DEP-7',
      ruleKey: 'execution-exception', targetId: 'DEP-7',
      signal: {
        truth: 'true', provenance: 'derived', coverage: 'partial', limitations: ['source-partial'],
        ruleVersion: 'req050-risk/v1', evaluatedAt: fx.T.t1000Iso, reasonCode: 'target-failed',
        basisRefs: [
          'req050:deployment-status:1:run:DEP-7:status:running:v6',
          'req050:deployment-status:2:run:DEP-7:status:failed:v7'
        ],
        lastKnown: null, evidence: [EV_RUNNING_6, EV_FAILED_7]
      },
      episode: {
        episodeKey: EPISODE_T, status: 'active', startedAt: fx.T.t1000Iso,
        continuity: { status: 'verified', verifiedSince: fx.T.t1000Iso, interrupted: false, lastVerifiedAt: fx.T.t1000Iso },
        endedAt: null, endReason: null, noticeBarred: false
      },
      attention: {
        eligibility: 'deferred', priority: 'attention', trigger: 'sustained',
        reasonCode: 'awaiting-continuous-window', nextDueAt: fx.T.t1030Iso,
        policy: POLICY_T, intent: null
      }
    }]);
    assert.deepEqual(projT1000.due, [{
      episodeKey: EPISODE_T, policyId: 'req050-profile-t-tester', trigger: 'sustained',
      dueAt: fx.T.t1030Iso, state: 'scheduled', cancelReason: null, firedAt: null,
      createdAt: fx.T.t1000Iso, updatedAt: fx.T.t1000Iso
    }]);
    assert.deepEqual(projT1000.notificationCandidates, []);
    await assertQueryMatches(live, 'T', projT1000);
    const dueT1000 = liveRisk.due({ subject: 'T' });
    assert.equal(dueT1000.status, 'ok');
    assert.equal(dueT1000.dues.length, 1);
    const dueToken1 = dueT1000.dues[0].dueToken;
    assert.match(dueToken1, uuidPattern);
    assert.equal(dueT1000.dues[0].state, 'scheduled');
    assert.equal(dueT1000.dues[0].dueAt, fx.T.t1030Iso);
    assert.equal(dueT1000.dues[0].workKey,
      'risk-due:T:DEP-7:' + EPISODE_T + ':req050-profile-t-tester:sustained');
    assert.deepEqual(liveRisk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    // A second 10:00 evaluation does not rotate the due token or add a due.
    const t1000Again = liveRisk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1000 });
    assert.equal(t1000Again.status, 'ok');
    assert.deepEqual(t1000Again.newCandidates, []);
    assert.deepEqual(t1000Again.projection, projT1000);
    assert.equal(liveRisk.due({ subject: 'T' }).dues.length, 1);
    assert.equal(liveRisk.due({ subject: 'T' }).dues[0].dueToken, dueToken1);

    // 10:05 a retry is observed running v8. Running is not verified recovery:
    // same episode/start, continuity continues, due is not reset.
    const retryRunning = liveStore.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-2', digest: 'dep-d2', readUnit: fx.retryRunningRead()
    }));
    assert.equal(retryRunning.status, 'ok');
    assert.equal(retryRunning.events, 2);
    const a1005 = liveRisk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1005 });
    assert.equal(a1005.status, 'ok');
    assert.deepEqual(a1005.newCandidates, []);
    const a1005Risk = riskItem(a1005.projection, 'DEP-7');
    assert.equal(a1005Risk.signal.truth, 'true');
    assert.equal(a1005Risk.signal.reasonCode, 'retry-not-verified-recovery');
    assert.equal(a1005Risk.episode.episodeKey, EPISODE_A_7);
    assert.equal(a1005Risk.episode.status, 'active');
    assert.equal(a1005Risk.episode.startedAt, fx.T.t1000Iso);
    assert.equal(a1005Risk.episode.continuity.verifiedSince, fx.T.t1000Iso);
    assert.equal(a1005Risk.attention.eligibility, 'eligible');
    assert.equal(a1005Risk.attention.reasonCode, 'immediate-failure-already-notified');
    assert.equal(a1005Risk.attention.intent.status, 'accepted');
    assert.deepEqual(a1005Risk.signal.evidence, [EV_RUNNING_6, EV_FAILED_7, EV_RUNNING_8]);
    const t1005 = liveRisk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1005 });
    assert.equal(t1005.status, 'ok');
    assert.deepEqual(t1005.newCandidates, []);
    const t1005Risk = riskItem(t1005.projection, 'DEP-7');
    assert.equal(t1005Risk.signal.truth, 'true');
    assert.equal(t1005Risk.signal.reasonCode, 'retry-not-verified-recovery');
    assert.equal(t1005Risk.episode.startedAt, fx.T.t1000Iso);
    assert.equal(t1005Risk.episode.continuity.verifiedSince, fx.T.t1000Iso);
    assert.equal(t1005Risk.attention.eligibility, 'deferred');
    assert.equal(t1005Risk.attention.nextDueAt, fx.T.t1030Iso);
    assert.equal(t1005.projection.due.length, 1);
    assert.equal(t1005.projection.due[0].state, 'scheduled');
    assert.equal(t1005.projection.due[0].dueAt, fx.T.t1030Iso);
    assert.equal(liveRisk.due({ subject: 'T' }).dues[0].dueToken, dueToken1);

    // 10:10 another attempt fails (v9). It is a distinct committed business
    // event, but the same unresolved target and episode: start stays 10:00.
    const retryFailed = liveStore.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-3', digest: 'dep-d3', readUnit: fx.retryFailedRead()
    }));
    assert.equal(retryFailed.status, 'ok');
    assert.equal(retryFailed.events, 1);
    assert.equal(retryFailed.notifications, 1);
    assert.deepEqual(sourceRows(path2).events.filter(row => row[2] === 'DEP-7' && row[4] === 'failed'), [
      [2, 'run:DEP-7:status:failed:v7', 'DEP-7', 'running', 'failed', '2026-12-15T10:00:00+08:00', 'live', 'business'],
      [6, 'run:DEP-7:status:failed:v9', 'DEP-7', 'running', 'failed', '2026-12-15T10:10:00+08:00', 'live', 'business']
    ]);
    const a1010 = liveRisk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1010 });
    assert.equal(a1010.status, 'ok');
    assert.deepEqual(a1010.newCandidates, []);
    const a1010Risk = riskItem(a1010.projection, 'DEP-7');
    assert.equal(a1010Risk.signal.truth, 'true');
    assert.equal(a1010Risk.signal.reasonCode, 'target-failed');
    assert.deepEqual(a1010Risk.signal.evidence, [EV_RUNNING_6, EV_FAILED_7, EV_RUNNING_8, EV_FAILED_9]);
    assert.equal(a1010Risk.episode.episodeKey, EPISODE_A_7);
    assert.equal(a1010Risk.episode.startedAt, fx.T.t1000Iso);
    assert.equal(a1010Risk.episode.continuity.verifiedSince, fx.T.t1000Iso);
    assert.equal(a1010Risk.attention.eligibility, 'eligible');
    assert.equal(a1010Risk.attention.intent.status, 'accepted');
    const t1010 = liveRisk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1010 });
    assert.equal(t1010.status, 'ok');
    assert.deepEqual(t1010.newCandidates, []);
    const t1010Risk = riskItem(t1010.projection, 'DEP-7');
    assert.equal(t1010Risk.signal.truth, 'true');
    assert.equal(t1010Risk.signal.reasonCode, 'target-failed');
    assert.deepEqual(t1010Risk.signal.evidence, [EV_RUNNING_6, EV_FAILED_7, EV_RUNNING_8, EV_FAILED_9]);
    assert.equal(t1010Risk.episode.episodeKey, EPISODE_T);
    assert.equal(t1010Risk.episode.startedAt, fx.T.t1000Iso);
    assert.equal(t1010Risk.episode.continuity.verifiedSince, fx.T.t1000Iso);
    assert.equal(t1010Risk.episode.continuity.lastVerifiedAt, fx.T.t1010Iso);
    assert.equal(t1010Risk.attention.eligibility, 'deferred');
    assert.equal(t1010Risk.attention.nextDueAt, fx.T.t1030Iso);
    assert.equal(t1010.projection.due.length, 1);
    assert.equal(t1010.projection.due[0].state, 'scheduled');
    assert.equal(t1010.projection.due[0].dueAt, fx.T.t1030Iso);
    assert.equal(liveRisk.due({ subject: 'T' }).dues.length, 1);
    assert.equal(liveRisk.due({ subject: 'T' }).dues[0].dueToken, dueToken1);
    assert.deepEqual(liveRisk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    const historyT1010 = liveRisk.history({ subject: 'T' });
    assert.equal(historyT1010.status, 'ok');
    assert.equal(historyT1010.episodes.length, 1);
    assert.equal(historyT1010.episodes[0].episodeSeq, 1);
    assert.equal(historyT1010.episodes[0].noticeBarred, false);

    // ---- 10:30 continuity holds: clock matures the due; no new source event ----
    const sourceBefore1030 = sourceRows(path2);
    const t1030 = liveRisk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1030 });
    assert.equal(t1030.status, 'ok');
    assert.equal(t1030.evaluatedAt, fx.T.t1030Iso);
    assert.equal(t1030.newCandidates.length, 1);
    const candidateT = t1030.newCandidates[0];
    assert.deepEqual(candidateT, {
      intentKey: INTENT_T, targetId: 'DEP-7', episodeKey: EPISODE_T,
      status: 'pending', trigger: 'sustained', priority: 'attention',
      profileId: 'req050-profile-t-tester', profileVersion: 1,
      reasonCode: 'sustained-window-matured', attemptCount: 0,
      createdAt: fx.T.t1030Iso, updatedAt: fx.T.t1030Iso,
      acceptedAt: null, cancelledAt: null, cancelReason: null
    });
    const projT1030 = t1030.projection;
    const t1030Risk = riskItem(projT1030, 'DEP-7');
    assert.equal(t1030Risk.signal.truth, 'true');
    assert.equal(t1030Risk.episode.status, 'active');
    assert.equal(t1030Risk.episode.episodeKey, EPISODE_T);
    assert.equal(t1030Risk.episode.startedAt, fx.T.t1000Iso);
    assert.deepEqual(t1030Risk.episode.continuity, {
      status: 'verified', verifiedSince: fx.T.t1000Iso, interrupted: false, lastVerifiedAt: fx.T.t1030Iso
    });
    assert.equal(t1030Risk.attention.eligibility, 'eligible');
    assert.equal(t1030Risk.attention.priority, 'attention');
    assert.equal(t1030Risk.attention.trigger, 'sustained');
    assert.equal(t1030Risk.attention.reasonCode, 'sustained-window-matured');
    assert.equal(t1030Risk.attention.nextDueAt, null);
    assert.deepEqual(t1030Risk.attention.policy, POLICY_T);
    assert.deepEqual(t1030Risk.attention.intent, candidateT);
    assert.deepEqual(projT1030.due, [{
      episodeKey: EPISODE_T, policyId: 'req050-profile-t-tester', trigger: 'sustained',
      dueAt: fx.T.t1030Iso, state: 'fired', cancelReason: null, firedAt: fx.T.t1030Iso,
      createdAt: fx.T.t1000Iso, updatedAt: fx.T.t1030Iso
    }]);
    assert.deepEqual(projT1030.notificationCandidates, [candidateT]);
    await assertQueryMatches(live, 'T', projT1030);
    assert.deepEqual(liveRisk.candidates({ subject: 'T' }), { status: 'ok', candidates: [candidateT] });
    const dueT1030 = liveRisk.due({ subject: 'T' });
    assert.equal(dueT1030.dues.length, 1);
    assert.equal(dueT1030.dues[0].dueToken, dueToken1);
    assert.equal(dueT1030.dues[0].state, 'fired');
    assert.equal(dueT1030.dues[0].firedAt, fx.T.t1030Iso);
    // A 10:30 evaluation of A keeps the earlier immediate prompt only.
    const a1030 = liveRisk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1030 });
    assert.equal(a1030.status, 'ok');
    assert.deepEqual(a1030.newCandidates, []);
    assert.equal(riskItem(a1030.projection, 'DEP-7').attention.intent.status, 'accepted');
    assert.deepEqual(a1030.projection.notificationCandidates, []);
    assert.deepEqual(liveRisk.candidates({ subject: 'A' }), { status: 'ok', candidates: [] });

    // The clock reaching 10:30 and the risk evaluation wrote no canonical
    // business event, notification, fact or partition watermark.
    assert.deepEqual(sourceRows(path2), sourceBefore1030);

    // ---- Restart before the tester's pending handoff: recover one intent, no new prompt ----
    assert.equal(await live.close(), 'closed');
    const reopened = await open(path2);
    live = reopened.runtime;
    liveRisk = reopened.risk;
    liveStore = reopened.store;
    assert.deepEqual(await live.openView('T').query(riskQuery), projT1030);
    assert.deepEqual(await live.openView('A').query(riskQuery), a1030.projection);
    assert.deepEqual(liveRisk.candidates({ subject: 'T' }), { status: 'ok', candidates: [candidateT] });
    assert.equal(liveRisk.history({ subject: 'T' }).intents.length, 1);
    const afterRestartT = liveRisk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1030 });
    assert.equal(afterRestartT.status, 'ok');
    assert.deepEqual(afterRestartT.newCandidates, []);
    assert.equal(afterRestartT.projection.notificationCandidates.length, 1);
    assert.equal(afterRestartT.projection.notificationCandidates[0].intentKey, INTENT_T);
    assert.equal(liveRisk.history({ subject: 'T' }).intents.length, 1);
    assert.equal(liveRisk.due({ subject: 'T' }).dues.length, 1);
    assert.equal(liveRisk.due({ subject: 'T' }).dues[0].state, 'fired');
    const afterRestartA = liveRisk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1030 });
    assert.equal(afterRestartA.status, 'ok');
    assert.deepEqual(afterRestartA.newCandidates, []);
    assert.equal(liveRisk.history({ subject: 'A' }).intents.length, 1);
    assert.deepEqual(liveRisk.candidates({ subject: 'A' }), { status: 'ok', candidates: [] });

    // Accepting the recovered intent persists; restarting again still never repeats.
    const acceptedT = liveRisk.accept({ subject: 'T', intentKey: INTENT_T, at: fx.T.t1030 });
    assert.equal(acceptedT.status, 'ok');
    assert.equal(acceptedT.intent.status, 'accepted');
    assert.equal(acceptedT.intent.attemptCount, 1);
    assert.equal(acceptedT.intent.acceptedAt, fx.T.t1030Iso);
    assert.deepEqual(liveRisk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    assert.equal(await live.close(), 'closed');
    const again = await open(path2);
    live = again.runtime;
    liveRisk = again.risk;
    liveStore = again.store;
    const aAfterSecondRestart = await live.openView('A').query(riskQuery);
    assert.equal(riskItem(aAfterSecondRestart, 'DEP-7').attention.intent.status, 'accepted');
    const tAfterSecondRestart = await live.openView('T').query(riskQuery);
    assert.equal(riskItem(tAfterSecondRestart, 'DEP-7').attention.intent.status, 'accepted');
    assert.deepEqual(tAfterSecondRestart.notificationCandidates, []);
    const t1110 = liveRisk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1110 });
    assert.equal(t1110.status, 'ok');
    assert.deepEqual(t1110.newCandidates, []);
    assert.equal(riskItem(t1110.projection, 'DEP-7').attention.intent.status, 'accepted');
    assert.equal(liveRisk.history({ subject: 'T' }).intents.length, 1);
    assert.equal(liveRisk.history({ subject: 'T' }).dues.length, 1);
    assert.deepEqual(liveRisk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    assert.equal(liveRisk.projection({ subject: 'T' }).notificationCandidates.length, 0);
  } finally {
    await live.close();
  }
});

test('#67 recovery at 10:20 cancels the scheduled due and pending intents, keeps failure history, and an old 10:30 timer cannot write a new event or prompt', async t => {
  const { runtime, store, risk, path } = await openWithTester(t);
  try {
    assert.equal(store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-1', digest: 'dep-d1', readUnit: fx.firstFailureRead()
    })).status, 'ok');
    const a1000 = risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1000 });
    assert.equal(a1000.status, 'ok');
    assert.equal(a1000.newCandidates.length, 1);
    const t1000 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1000 });
    assert.equal(t1000.status, 'ok');
    const dueToken = risk.due({ subject: 'T' }).dues[0].dueToken;
    assert.equal(risk.candidates({ subject: 'A' }).candidates.length, 1);

    // 10:20 verified target recovery committed through #66.
    const recovery = store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-2', digest: 'dep-d2', readUnit: fx.recoveryRead()
    }));
    assert.equal(recovery.status, 'ok');
    assert.equal(recovery.events, 2);
    assert.equal(recovery.notifications, 0);
    const sourceBeforeEval = sourceRows(path);

    const a1020 = risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1020 });
    assert.equal(a1020.status, 'ok');
    assert.deepEqual(a1020.newCandidates, []);
    const aRisk = riskItem(a1020.projection, 'DEP-7');
    assert.equal(aRisk.signal.truth, 'false');
    assert.equal(aRisk.signal.reasonCode, 'target-recovered');
    assert.equal(aRisk.signal.evaluatedAt, fx.T.t1020Iso);
    assert.equal(aRisk.signal.lastKnown, null);
    assert.deepEqual(aRisk.signal.evidence, [EV_RUNNING_6, EV_FAILED_7, EV_SUCCEEDED_8]);
    assert.deepEqual(aRisk.episode, {
      episodeKey: EPISODE_A_7, status: 'cleared', startedAt: fx.T.t1000Iso,
      continuity: { status: 'uncertain', verifiedSince: null, interrupted: false, lastVerifiedAt: fx.T.t1000Iso },
      endedAt: fx.T.t1020Iso, endReason: 'cleared', noticeBarred: false
    });
    assert.equal(aRisk.attention.eligibility, 'ended');
    assert.equal(aRisk.attention.priority, 'none');
    assert.equal(aRisk.attention.trigger, 'immediate');
    assert.equal(aRisk.attention.reasonCode, 'verified-recovery');
    assert.equal(aRisk.attention.nextDueAt, null);
    assert.equal(aRisk.attention.intent.status, 'cancelled');
    assert.equal(aRisk.attention.intent.cancelReason, 'cleared');
    assert.equal(aRisk.attention.intent.cancelledAt, fx.T.t1020Iso);
    assert.equal(aRisk.attention.intent.acceptedAt, null);
    assert.deepEqual(a1020.projection.notificationCandidates, []);
    await assertQueryMatches(runtime, 'A', a1020.projection);
    assert.deepEqual(risk.candidates({ subject: 'A' }), { status: 'ok', candidates: [] });

    const t1020 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1020 });
    assert.equal(t1020.status, 'ok');
    assert.deepEqual(t1020.newCandidates, []);
    const tRisk = riskItem(t1020.projection, 'DEP-7');
    assert.equal(tRisk.signal.truth, 'false');
    assert.equal(tRisk.signal.reasonCode, 'target-recovered');
    assert.deepEqual(tRisk.signal.evidence, [EV_RUNNING_6, EV_FAILED_7, EV_SUCCEEDED_8]);
    assert.equal(tRisk.episode.status, 'cleared');
    assert.equal(tRisk.episode.startedAt, fx.T.t1000Iso);
    assert.equal(tRisk.episode.endedAt, fx.T.t1020Iso);
    assert.equal(tRisk.episode.endReason, 'cleared');
    assert.equal(tRisk.attention.eligibility, 'ended');
    assert.equal(tRisk.attention.priority, 'none');
    assert.equal(tRisk.attention.reasonCode, 'verified-recovery');
    assert.equal(tRisk.attention.nextDueAt, null);
    assert.equal(tRisk.attention.intent, null);
    assert.deepEqual(t1020.projection.due, [{
      episodeKey: EPISODE_T, policyId: 'req050-profile-t-tester', trigger: 'sustained',
      dueAt: fx.T.t1030Iso, state: 'cancelled', cancelReason: 'cleared', firedAt: null,
      createdAt: fx.T.t1000Iso, updatedAt: fx.T.t1020Iso
    }]);
    assert.deepEqual(t1020.projection.notificationCandidates, []);
    await assertQueryMatches(runtime, 'T', t1020.projection);
    const dueAfterRecovery = risk.due({ subject: 'T' });
    assert.equal(dueAfterRecovery.dues.length, 1);
    assert.equal(dueAfterRecovery.dues[0].dueToken, dueToken);
    assert.equal(dueAfterRecovery.dues[0].state, 'cancelled');
    assert.equal(dueAfterRecovery.dues[0].cancelReason, 'cleared');
    assert.equal(dueAfterRecovery.dues[0].firedAt, null);
    assert.deepEqual(risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    const history = risk.history({ subject: 'T' });
    assert.equal(history.status, 'ok');
    assert.equal(history.episodes.length, 1);
    assert.equal(history.episodes[0].status, 'cleared');
    assert.equal(history.episodes[0].endedAt, fx.T.t1020Iso);
    assert.equal(history.dues.length, 1);
    assert.equal(history.dues[0].state, 'cancelled');
    assert.equal(history.intents.length, 0);
    // Failure business events remain in the canonical ledger; recovery is a
    // new positive source event and risk reconciliation wrote none.
    assert.equal(sourceRows(path).events.filter(row => row[2] === 'DEP-7' && row[4] === 'failed').length, 1);
    assert.deepEqual(sourceRows(path), sourceBeforeEval);

    // A late old timer token after cancellation is rejected without writes.
    const late = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1030, dueToken });
    assert.deepEqual(late, { status: 'stale-due', reason: 'cleared' });
    assert.deepEqual(risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    assert.deepEqual(risk.due({ subject: 'T' }).dues, dueAfterRecovery.dues);
    // A normal re-evaluation after recovery stays ended and never prompts,
    // while preserving original episode end time and failure evidence.
    const t1030 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1030 });
    assert.equal(t1030.status, 'ok');
    assert.deepEqual(t1030.newCandidates, []);
    const tLater = riskItem(t1030.projection, 'DEP-7');
    assert.equal(tLater.signal.truth, 'false');
    assert.equal(tLater.episode.status, 'cleared');
    assert.equal(tLater.episode.endedAt, fx.T.t1020Iso);
    assert.equal(tLater.attention.eligibility, 'ended');
    assert.equal(tLater.attention.priority, 'none');
    assert.deepEqual(tLater.signal.evidence, [EV_RUNNING_6, EV_FAILED_7, EV_SUCCEEDED_8]);
    assert.equal(t1030.projection.due.length, 1);
    assert.equal(t1030.projection.due[0].state, 'cancelled');
    assert.deepEqual(t1030.projection.notificationCandidates, []);
    assert.deepEqual(sourceRows(path), sourceBeforeEval);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('#67 revoke at 10:15 immediately invalidates the old timer/due/intents; late token stays stale after regrant and fresh baseline never replays the old episode notice', async t => {
  const { runtime, store, risk, path } = await openWithTester(t);
  try {
    assert.equal(store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-1', digest: 'dep-d1', readUnit: fx.firstFailureRead()
    })).status, 'ok');
    assert.equal(risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1000 }).status, 'ok');
    const oldToken = risk.due({ subject: 'T' }).dues[0].dueToken;
    assert.equal(risk.due({ subject: 'T' }).dues[0].state, 'scheduled');
    const eventsBeforeRisk = dbRows(path, 'SELECT seq FROM source_event ORDER BY seq').length;

    // 10:15 authorized revocation through the real #66 management path.
    assert.deepEqual(store.revoke({ subject: 'T', source: 'deployments', at: fx.T.t1015 }), { status: 'ok' });
    // Deployment partition advances generation/reset for all remaining subjects;
    // T's requirements grant still exists but risk requires both grants.
    assert.equal(store.checkpoint({ subject: 'A', source: 'deployments' }).generation, 3);
    assert.equal(store.checkpoint({ subject: 'A', source: 'deployments' }).coverage, 'unknown');
    assert.deepEqual(store.checkpoint({ subject: 'T', source: 'deployments' }), unavailable);
    assert.deepEqual(await runtime.openView('T').query(riskQuery), unavailable);
    assert.deepEqual(await runtime.openView('T').query({ capability: 'requirements.situation.read', requirementId: fx.REQ050 }), unavailable);
    assert.deepEqual(risk.projection({ subject: 'T' }), unavailable);
    assert.deepEqual(risk.due({ subject: 'T' }), unavailable);
    assert.deepEqual(risk.candidates({ subject: 'T' }), unavailable);
    assert.deepEqual(risk.history({ subject: 'T' }), unavailable);
    assert.deepEqual(risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1030, dueToken: oldToken }), unavailable);
    assert.deepEqual(risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1030 }), unavailable);
    assert.deepEqual(dbRows(path, "SELECT state, cancel_reason, fired_at, updated_at FROM risk_due WHERE subject = 'T' ORDER BY created_at_ms"), [
      ['cancelled', 'revoked', null, fx.T.t1015Iso]
    ]);
    assert.deepEqual(dbRows(path, "SELECT status, notice_barred, end_reason, revoked_at, attention_reason FROM risk_episode WHERE subject = 'T' ORDER BY episode_seq"), [
      ['revoked', 1, 'revoked', fx.T.t1015Iso, 'authorization-revoked']
    ]);
    assert.equal(dbRows(path, "SELECT count(*) FROM risk_intent WHERE subject = 'T'")[0][0], 0);

    // Regrant at 10:40: old timer token remains stale; no old prompt/due revives.
    assert.deepEqual(store.grant({ subject: 'T', source: 'deployments' }), { status: 'ok' });
    assert.equal(store.checkpoint({ subject: 'T', source: 'deployments' }).generation, 4);
    assert.equal(store.checkpoint({ subject: 'T', source: 'deployments' }).coverage, 'unknown');
    assert.deepEqual(risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1040, dueToken: oldToken }), ({ status: 'stale-due', reason: 'revoked' }));
    assert.deepEqual(risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    assert.deepEqual(risk.due({ subject: 'T' }).dues.map(due => [due.state, due.cancelReason, due.firedAt]), [['cancelled', 'revoked', null]]);
    // Before a fresh authorized baseline the projection is authorized but has
    // no current risk/due; the revoked episode is history only.
    const beforeBaseline = await runtime.openView('T').query(riskQuery);
    assert.equal(beforeBaseline.status, 'ok');
    assert.deepEqual(beforeBaseline.risks, []);
    // Due history is retained as cancelled; no current risk/candidate/due is active.
    assert.deepEqual(beforeBaseline.due.map(due => [due.state, due.cancelReason, due.firedAt]), [
      ['cancelled', 'revoked', null]
    ]);
    assert.deepEqual(beforeBaseline.notificationCandidates, []);

    // Fresh gen4 baseline re-observes the same still-failed fact as duplicate
    // (no new event/notification); the same episode identity resumes but the
    // notice stays barred and no old timer/due is reactivated.
    const baseline = store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      subject: 'T', command: 'dep-reauth', digest: 'dep-reauth-d', generation: 4,
      expectedCursor: 'dep-c0:g4', readUnit: fx.freshBaselineRead()
    }));
    assert.equal(baseline.status, 'ok');
    assert.equal(baseline.outcome, 'partial');
    assert.equal(baseline.cursor, 'dep-c0:g4');
    assert.equal(baseline.events, 0);
    assert.equal(baseline.notifications, 0);
    const t1045 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1045 });
    assert.equal(t1045.status, 'ok');
    assert.deepEqual(t1045.newCandidates, []);
    const riskT = riskItem(t1045.projection, 'DEP-7');
    assert.equal(riskT.signal.truth, 'true');
    assert.equal(riskT.signal.reasonCode, 'target-failed');
    assert.equal(riskT.episode.episodeKey, EPISODE_T);
    assert.equal(riskT.episode.status, 'active');
    assert.equal(riskT.episode.startedAt, fx.T.t1000Iso);
    assert.equal(riskT.episode.noticeBarred, true);
    assert.deepEqual(riskT.episode.continuity, {
      status: 'verified', verifiedSince: fx.T.t1045Iso, interrupted: true, lastVerifiedAt: fx.T.t1045Iso
    });
    assert.equal(riskT.attention.eligibility, 'suppressed');
    assert.equal(riskT.attention.priority, 'none');
    assert.equal(riskT.attention.reasonCode, 'reauthorization-baseline-no-replay');
    assert.equal(riskT.attention.nextDueAt, null);
    assert.equal(riskT.attention.intent, null);
    assert.deepEqual(t1045.projection.due.map(due => [due.state, due.cancelReason, due.dueAt]), [
      ['cancelled', 'revoked', fx.T.t1030Iso]
    ]);
    assert.deepEqual(t1045.projection.notificationCandidates, []);
    await assertQueryMatches(runtime, 'T', t1045.projection);
    assert.deepEqual(risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    assert.equal(risk.history({ subject: 'T' }).episodes.length, 1);
    assert.equal(risk.history({ subject: 'T' }).episodes[0].revokedAt, fx.T.t1015Iso);
    assert.equal(risk.history({ subject: 'T' }).episodes[0].noticeBarred, true);
    // Old timer still invalid later; normal evaluation still never re-prompts.
    assert.deepEqual(risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1110, dueToken: oldToken }), { status: 'stale-due', reason: 'revoked' });
    const t1110 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1110 });
    assert.equal(t1110.status, 'ok');
    assert.deepEqual(t1110.newCandidates, []);
    assert.equal(t1110.projection.due.length, 1);
    assert.equal(t1110.projection.due[0].state, 'cancelled');
    assert.deepEqual(t1110.projection.notificationCandidates, []);
    assert.equal(risk.history({ subject: 'T' }).intents.length, 0);
    assert.equal(dbRows(path, 'SELECT seq FROM source_event ORDER BY seq').length, eventsBeforeRisk);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('#67 disconnect turns truth unknown with lastKnown, neither clears risk nor escalates to blocked; reconnect does not count the gap; old timer stays invalid and new mature time restarts', async t => {
  const { runtime, store, risk, path } = await openWithTester(t);
  try {
    assert.equal(store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-1', digest: 'dep-d1', readUnit: fx.firstFailureRead()
    })).status, 'ok');
    const a1000 = risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1000 });
    assert.equal(a1000.status, 'ok');
    assert.equal(a1000.newCandidates.length, 1);
    assert.equal(risk.accept({ subject: 'A', intentKey: INTENT_A_7, at: fx.T.t1000 }).status, 'ok');
    assert.equal(risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1000 }).status, 'ok');
    const oldToken = risk.due({ subject: 'T' }).dues[0].dueToken;
    const sourceBeforeDisconnect = sourceRows(path);
    const situationBefore = await runtime.openView('A').query({ capability: 'requirements.situation.read', requirementId: fx.REQ050 });
    assert.equal(situationBefore.status, 'ok');

    // 10:10 source disconnected (trusted operational state, no business fact).
    assert.deepEqual(risk.setConnectivity({ connectivity: 'disconnected', at: fx.T.t1010 }), {
      status: 'ok', connectivity: 'disconnected', changedAt: fx.T.t1010Iso
    });
    const a1010 = risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1010 });
    assert.equal(a1010.status, 'ok');
    assert.deepEqual(a1010.newCandidates, []);
    const aRisk = riskItem(a1010.projection, 'DEP-7');
    assert.equal(aRisk.signal.truth, 'unknown');
    assert.equal(aRisk.signal.reasonCode, 'source-disconnected');
    assert.equal(aRisk.signal.coverage, 'partial');
    assert.deepEqual(aRisk.signal.lastKnown, { truth: 'true', evaluatedAt: fx.T.t1000Iso });
    assert.deepEqual(aRisk.signal.evidence, [EV_RUNNING_6, EV_FAILED_7]);
    assert.equal(aRisk.episode.status, 'uncertain');
    assert.equal(aRisk.episode.startedAt, fx.T.t1000Iso);
    assert.equal(aRisk.episode.endedAt, null);
    assert.equal(aRisk.episode.endReason, null);
    assert.deepEqual(aRisk.episode.continuity, {
      status: 'uncertain', verifiedSince: null, interrupted: true, lastVerifiedAt: fx.T.t1000Iso
    });
    assert.equal(aRisk.attention.eligibility, 'unknown');
    assert.equal(aRisk.attention.priority, 'attention');
    assert.equal(aRisk.attention.reasonCode, 'source-disconnected');
    assert.equal(aRisk.attention.nextDueAt, null);
    assert.equal(aRisk.attention.intent.status, 'accepted');
    assert.equal(aRisk.attention.intent.acceptedAt, fx.T.t1000Iso);
    assert.equal(Object.prototype.hasOwnProperty.call(aRisk, 'blocked'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(aRisk.signal, 'blocked'), false);
    assert.deepEqual(a1010.projection.notificationCandidates, []);
    await assertQueryMatches(runtime, 'A', a1010.projection);

    const t1010 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1010 });
    assert.equal(t1010.status, 'ok');
    assert.deepEqual(t1010.newCandidates, []);
    const tRisk = riskItem(t1010.projection, 'DEP-7');
    assert.equal(tRisk.signal.truth, 'unknown');
    assert.equal(tRisk.signal.reasonCode, 'source-disconnected');
    assert.deepEqual(tRisk.signal.lastKnown, { truth: 'true', evaluatedAt: fx.T.t1000Iso });
    assert.equal(tRisk.episode.status, 'uncertain');
    assert.equal(tRisk.episode.endedAt, null);
    assert.equal(tRisk.episode.endReason, null);
    assert.equal(tRisk.attention.eligibility, 'unknown');
    assert.equal(tRisk.attention.priority, 'attention');
    assert.equal(tRisk.attention.nextDueAt, null);
    assert.equal(tRisk.attention.intent, null);
    assert.deepEqual(t1010.projection.due.map(due => [due.state, due.cancelReason, due.firedAt]), [
      ['cancelled', 'continuity-uncertain', null]
    ]);
    assert.deepEqual(t1010.projection.notificationCandidates, []);
    assert.deepEqual(risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    const dueAfterDisconnect = risk.due({ subject: 'T' });
    assert.equal(dueAfterDisconnect.dues.length, 1);
    assert.equal(dueAfterDisconnect.dues[0].state, 'cancelled');
    assert.equal(dueAfterDisconnect.dues[0].cancelReason, 'continuity-uncertain');

    // Old 10:30 timer is stale; evaluating across the threshold while still
    // disconnected never matures or clears the risk.
    assert.deepEqual(risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1030, dueToken: oldToken }),
      { status: 'stale-due', reason: 'continuity-uncertain' });
    const t1035 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1035 });
    assert.equal(t1035.status, 'ok');
    assert.deepEqual(t1035.newCandidates, []);
    const t1035Risk = riskItem(t1035.projection, 'DEP-7');
    assert.equal(t1035Risk.signal.truth, 'unknown');
    assert.deepEqual(t1035Risk.signal.lastKnown, { truth: 'true', evaluatedAt: fx.T.t1000Iso });
    assert.equal(t1035Risk.episode.status, 'uncertain');
    assert.equal(t1035Risk.episode.endedAt, null);
    assert.equal(t1035.projection.due.length, 1);
    assert.equal(t1035.projection.due[0].state, 'cancelled');
    assert.deepEqual(t1035.projection.notificationCandidates, []);
    // The canonical situation still reports the verified partial failure facts;
    // no derived blocked/business event was written during outage.
    const situationDuring = await runtime.openView('A').query({ capability: 'requirements.situation.read', requirementId: fx.REQ050 });
    assert.equal(situationDuring.status, 'ok');
    assert.equal(situationDuring.deployment.outcome, 'failed');
    assert.equal(situationDuring.deployment.coverage, 'partial');
    assert.deepEqual(sourceRows(path), sourceBeforeDisconnect);

    // 10:40 reconnect: episode identity/start preserved, but verified
    // continuity restarts at 10:40; A never gets a second first-prompt and T
    // gets a new due only 30 minutes of fresh verified continuity later (11:10).
    assert.deepEqual(risk.setConnectivity({ connectivity: 'connected', at: fx.T.t1040 }), {
      status: 'ok', connectivity: 'connected', changedAt: fx.T.t1040Iso
    });
    confirmFailure(store, fx.T.t1040);
    const a1040 = risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1040 });
    assert.equal(a1040.status, 'ok');
    assert.deepEqual(a1040.newCandidates, []);
    const aBack = riskItem(a1040.projection, 'DEP-7');
    assert.equal(aBack.signal.truth, 'true');
    assert.equal(aBack.signal.reasonCode, 'target-failed');
    assert.equal(aBack.signal.lastKnown, null);
    assert.equal(aBack.episode.episodeKey, EPISODE_A_7);
    assert.equal(aBack.episode.status, 'active');
    assert.equal(aBack.episode.startedAt, fx.T.t1000Iso);
    assert.deepEqual(aBack.episode.continuity, {
      status: 'verified', verifiedSince: fx.T.t1040Iso, interrupted: true, lastVerifiedAt: fx.T.t1040Iso
    });
    assert.equal(aBack.attention.eligibility, 'eligible');
    assert.equal(aBack.attention.reasonCode, 'immediate-failure-already-notified');
    assert.equal(aBack.attention.intent.status, 'accepted');
    assert.equal(aBack.attention.nextDueAt, null);
    assert.equal(risk.history({ subject: 'A' }).intents.length, 1);
    assert.deepEqual(risk.candidates({ subject: 'A' }), { status: 'ok', candidates: [] });

    const t1040 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1040 });
    assert.equal(t1040.status, 'ok');
    assert.deepEqual(t1040.newCandidates, []);
    const tBack = riskItem(t1040.projection, 'DEP-7');
    assert.equal(tBack.signal.truth, 'true');
    assert.equal(tBack.signal.reasonCode, 'target-failed');
    assert.equal(tBack.episode.episodeKey, EPISODE_T);
    assert.equal(tBack.episode.status, 'active');
    assert.equal(tBack.episode.startedAt, fx.T.t1000Iso);
    assert.deepEqual(tBack.episode.continuity, {
      status: 'verified', verifiedSince: fx.T.t1040Iso, interrupted: true, lastVerifiedAt: fx.T.t1040Iso
    });
    assert.equal(tBack.attention.eligibility, 'deferred');
    assert.equal(tBack.attention.reasonCode, 'awaiting-continuous-window');
    assert.equal(tBack.attention.nextDueAt, fx.T.t1110Iso);
    assert.equal(t1040.projection.due.length, 2);
    assert.deepEqual(t1040.projection.due.map(due => [due.state, due.dueAt, due.cancelReason]), [
      ['cancelled', fx.T.t1030Iso, 'continuity-uncertain'],
      ['scheduled', fx.T.t1110Iso, null]
    ]);
    const dueAfterReconnect = risk.due({ subject: 'T' });
    const newScheduled = dueAfterReconnect.dues.find(due => due.state === 'scheduled');
    assert.ok(newScheduled);
    const newToken = newScheduled.dueToken;
    assert.notEqual(newToken, oldToken);
    assert.match(newToken, uuidPattern);
    assert.equal(newScheduled.dueAt, fx.T.t1110Iso);
    // 10:35's old threshold must not fire now that T reconnected; only fresh 30m.
    assert.deepEqual(risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    assert.deepEqual(risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1110, dueToken: oldToken }),
      { status: 'stale-due', reason: 'continuity-uncertain' });

    const t1110 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1110, dueToken: newToken });
    assert.equal(t1110.status, 'ok');
    assert.equal(t1110.newCandidates.length, 1);
    const candidate = t1110.newCandidates[0];
    assert.equal(candidate.intentKey, INTENT_T);
    assert.equal(candidate.reasonCode, 'sustained-window-matured');
    assert.equal(candidate.createdAt, fx.T.t1110Iso);
    const t1110Risk = riskItem(t1110.projection, 'DEP-7');
    assert.equal(t1110Risk.episode.episodeKey, EPISODE_T);
    assert.equal(t1110Risk.episode.startedAt, fx.T.t1000Iso);
    assert.equal(t1110Risk.episode.continuity.verifiedSince, fx.T.t1040Iso);
    assert.equal(t1110Risk.attention.eligibility, 'eligible');
    assert.equal(t1110Risk.attention.reasonCode, 'sustained-window-matured');
    assert.deepEqual(t1110.projection.due.map(due => [due.state, due.dueAt, due.firedAt]), [
      ['cancelled', fx.T.t1030Iso, null],
      ['fired', fx.T.t1110Iso, fx.T.t1110Iso]
    ]);
    assert.deepEqual(t1110.projection.notificationCandidates, [candidate]);
    await assertQueryMatches(runtime, 'T', t1110.projection);
    // Old token late even after the new due fired is still rejected, and no
    // duplicate candidate or canonical event appears.
    assert.deepEqual(risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1120, dueToken: oldToken }),
      { status: 'stale-due', reason: 'continuity-uncertain' });
    const t1120 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1120 });
    assert.equal(t1120.status, 'ok');
    assert.deepEqual(t1120.newCandidates, []);
    assert.equal(t1120.projection.notificationCandidates.length, 1);
    assert.equal(t1120.projection.notificationCandidates[0].intentKey, INTENT_T);
    assert.equal(risk.history({ subject: 'T' }).intents.length, 1);
    assert.equal(risk.history({ subject: 'T' }).dues.length, 2);
    assert.deepEqual(sourceRows(path), sourceBeforeDisconnect);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('#67 other target recovery never clears this target risk; episode/due/intent identities stay per target', async t => {
  const { runtime, store, risk, path } = await openWithTester(t);
  try {
    const both = store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-both', digest: 'dep-both-d', readUnit: fx.twoTargetFailureRead()
    }));
    assert.equal(both.status, 'ok');
    assert.equal(both.events, 3);
    assert.equal(both.notifications, 2);
    const a1000 = risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1000 });
    assert.equal(a1000.status, 'ok');
    assert.deepEqual(a1000.projection.risks.map(item => item.targetId), ['DEP-7', 'DEP-8']);
    assert.deepEqual(a1000.newCandidates.map(item => [item.targetId, item.intentKey]), [
      ['DEP-7', INTENT_A_7], ['DEP-8', INTENT_A_8]
    ]);
    assert.equal(riskItem(a1000.projection, 'DEP-7').episode.episodeKey, EPISODE_A_7);
    assert.equal(riskItem(a1000.projection, 'DEP-8').episode.episodeKey, EPISODE_A_8);
    assert.equal(riskItem(a1000.projection, 'DEP-8').signal.truth, 'true');
    // Accept DEP-7 prompt; leave DEP-8 pending so recovery cancels only DEP-8.
    assert.equal(risk.accept({ subject: 'A', intentKey: INTENT_A_7, at: fx.T.t1000 }).status, 'ok');
    const t1000 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1000 });
    assert.equal(t1000.status, 'ok');
    assert.deepEqual(t1000.projection.risks.map(item => item.targetId), ['DEP-7']);
    assert.equal(t1000.projection.due.length, 1);
    const dueToken = risk.due({ subject: 'T' }).dues[0].dueToken;
    const sourceBefore = sourceRows(path);

    // 10:10 only DEP-8 recovers; DEP-7 remains failed in committed facts.
    const recovery = store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-8-ok', digest: 'dep-8-ok-d', readUnit: fx.otherTargetRecoveryRead()
    }));
    assert.equal(recovery.status, 'ok');
    assert.equal(recovery.events, 2);
    assert.equal(recovery.notifications, 0);
    const a1010 = risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1010 });
    assert.equal(a1010.status, 'ok');
    assert.deepEqual(a1010.newCandidates, []);
    assert.deepEqual(a1010.projection.notificationCandidates, []);
    const still7 = riskItem(a1010.projection, 'DEP-7');
    assert.equal(still7.signal.truth, 'true');
    assert.equal(still7.signal.reasonCode, 'target-failed');
    assert.equal(still7.episode.episodeKey, EPISODE_A_7);
    assert.equal(still7.episode.status, 'active');
    assert.equal(still7.episode.startedAt, fx.T.t1000Iso);
    assert.equal(still7.episode.endedAt, null);
    assert.equal(still7.attention.eligibility, 'eligible');
    assert.equal(still7.attention.intent.status, 'accepted');
    assert.equal(still7.attention.intent.intentKey, INTENT_A_7);
    const cleared8 = riskItem(a1010.projection, 'DEP-8');
    assert.equal(cleared8.signal.truth, 'false');
    assert.equal(cleared8.signal.reasonCode, 'target-recovered');
    assert.equal(cleared8.episode.episodeKey, EPISODE_A_8);
    assert.equal(cleared8.episode.status, 'cleared');
    assert.equal(cleared8.episode.endedAt, fx.T.t1010Iso);
    assert.equal(cleared8.episode.endReason, 'cleared');
    assert.equal(cleared8.attention.eligibility, 'ended');
    assert.equal(cleared8.attention.priority, 'none');
    assert.equal(cleared8.attention.intent.status, 'cancelled');
    assert.equal(cleared8.attention.intent.cancelReason, 'cleared');
    assert.equal(cleared8.attention.intent.intentKey, INTENT_A_8);
    await assertQueryMatches(runtime, 'A', a1010.projection);
    assert.deepEqual(risk.candidates({ subject: 'A' }), { status: 'ok', candidates: [] });

    // T has no policy for DEP-8, so its recovery cannot affect T either.
    const t1010 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1010 });
    assert.equal(t1010.status, 'ok');
    assert.deepEqual(t1010.newCandidates, []);
    assert.deepEqual(t1010.projection.risks.map(item => item.targetId), ['DEP-7']);
    assert.equal(riskItem(t1010.projection, 'DEP-7').signal.truth, 'true');
    assert.equal(riskItem(t1010.projection, 'DEP-7').attention.eligibility, 'deferred');
    assert.equal(t1010.projection.due.length, 1);
    assert.equal(t1010.projection.due[0].state, 'scheduled');
    assert.equal(risk.due({ subject: 'T' }).dues[0].dueToken, dueToken);
    assert.equal(risk.due({ subject: 'T' }).dues[0].dueAt, fx.T.t1030Iso);

    // At 10:30 T still matures only for DEP-7; A's DEP-7 remains active and
    // its accepted prompt is unchanged while DEP-8 stays cleared history.
    const t1030 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1030 });
    assert.equal(t1030.status, 'ok');
    assert.equal(t1030.newCandidates.length, 1);
    assert.equal(t1030.newCandidates[0].intentKey, INTENT_T);
    assert.equal(t1030.newCandidates[0].targetId, 'DEP-7');
    const a1030 = risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1030 });
    assert.equal(a1030.status, 'ok');
    assert.deepEqual(a1030.newCandidates, []);
    const final7 = riskItem(a1030.projection, 'DEP-7');
    const final8 = riskItem(a1030.projection, 'DEP-8');
    assert.equal(final7.signal.truth, 'true');
    assert.equal(final7.episode.status, 'active');
    assert.equal(final7.attention.eligibility, 'eligible');
    assert.equal(final7.attention.intent.status, 'accepted');
    assert.equal(final8.signal.truth, 'false');
    assert.equal(final8.episode.status, 'cleared');
    const history = risk.history({ subject: 'A' });
    assert.deepEqual(history.episodes.map(episode => [episode.targetId, episode.status]), [
      ['DEP-7', 'active'], ['DEP-8', 'cleared']
    ]);
    assert.deepEqual(sourceRows(path).events.filter(row => row[2] === 'DEP-7'), sourceBefore.events.filter(row => row[2] === 'DEP-7'));
    assert.equal(sourceRows(path).events.filter(row => row[2] === 'DEP-7' && row[4] === 'failed').length, 1);
    assert.deepEqual(sourceRows(path).runs.find(row => row[0] === 'DEP-7').slice(0, 2), ['DEP-7', 'failed']);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('#67 only confirmed synthetic policies apply: no profile/no covered target means no risk candidate or invented due/default window', async t => {
  // Subject U is granted both sources but has no confirmed profile.
  const path = scratch(t);
  const { runtime, store, risk } = await open(path);
  try {
    assert.deepEqual(store.grant({ subject: 'U', source: 'requirements' }), { status: 'ok' });
    assert.deepEqual(store.grant({ subject: 'U', source: 'deployments' }), { status: 'ok' });
    const failure = store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      subject: 'U', command: 'dep-u1', digest: 'dep-u1-d', readUnit: fx.firstFailureRead()
    }));
    assert.equal(failure.status, 'ok');
    const u1000 = risk.evaluate({ subject: 'U', evaluatedAt: fx.T.t1000 });
    assert.equal(u1000.status, 'ok');
    assert.deepEqual(u1000.newCandidates, []);
    assert.deepEqual(u1000.projection.risks, []);
    assert.deepEqual(u1000.projection.due, []);
    assert.deepEqual(u1000.projection.notificationCandidates, []);
    const u1100 = risk.evaluate({ subject: 'U', evaluatedAt: fx.T.t1110 });
    assert.equal(u1100.status, 'ok');
    assert.deepEqual(u1100.newCandidates, []);
    assert.deepEqual(u1100.projection.risks, []);
    assert.deepEqual(risk.due({ subject: 'U' }), { status: 'ok', dues: [] });
    assert.deepEqual(risk.candidates({ subject: 'U' }), { status: 'ok', candidates: [] });
    assert.deepEqual(risk.history({ subject: 'U' }), { status: 'ok', episodes: [], dues: [], intents: [] });
    await assertQueryMatches(runtime, 'U', u1100.projection);
    // T was never granted and gets no projection/command access.
    assert.deepEqual(await runtime.openView('T').query(riskQuery), unavailable);
    assert.deepEqual(risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1000 }), unavailable);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }

  // Authorized tester T has a confirmed policy only for DEP-7. A failure of
  // DEP-8 must not inherit that 30m window or any implicit rule.
  const path2 = scratch(t);
  const second = await open(path2);
  try {
    assert.deepEqual(second.store.grant({ subject: 'T', source: 'requirements' }), { status: 'ok' });
    assert.deepEqual(second.store.grant({ subject: 'T', source: 'deployments' }), { status: 'ok' });
    assert.equal(second.store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      subject: 'A', command: 'dep-only-8', digest: 'dep-only-8-d', readUnit: fx.onlyOtherTargetFailureRead()
    })).status, 'ok');
    const t1000 = second.risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1000 });
    assert.equal(t1000.status, 'ok');
    assert.deepEqual(t1000.newCandidates, []);
    assert.deepEqual(t1000.projection.risks, []);
    assert.deepEqual(t1000.projection.due, []);
    assert.deepEqual(second.risk.due({ subject: 'T' }), { status: 'ok', dues: [] });
    const t1030 = second.risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1030 });
    assert.equal(t1030.status, 'ok');
    assert.deepEqual(t1030.newCandidates, []);
    assert.deepEqual(t1030.projection.due, []);
    assert.deepEqual(t1030.projection.notificationCandidates, []);
    // The initiator A does have DEP-8 in its confirmed profile, so the same
    // fact supports an immediate candidate only for A and without a due.
    const a1000 = second.risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1000 });
    assert.equal(a1000.status, 'ok');
    assert.equal(a1000.newCandidates.length, 1);
    assert.equal(a1000.newCandidates[0].intentKey, INTENT_A_8);
    assert.equal(a1000.newCandidates[0].targetId, 'DEP-8');
    assert.equal(riskItem(a1000.projection, 'DEP-8').attention.trigger, 'immediate');
    assert.deepEqual(riskItem(a1000.projection, 'DEP-8').attention.policy, POLICY_A);
    assert.deepEqual(a1000.projection.due, []);
  } finally {
    assert.equal(await second.runtime.close(), 'closed');
  }
});

test('#67 two runtime handles race one due: single fired due and single pending intent; external write lock rolls risk evaluation back atomically', async t => {
  const path = scratch(t);
  const one = await open(path);
  let two;
  try {
    assert.deepEqual(one.store.grant({ subject: 'T', source: 'requirements' }), { status: 'ok' });
    assert.deepEqual(one.store.grant({ subject: 'T', source: 'deployments' }), { status: 'ok' });
    assert.equal(one.store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-1', digest: 'dep-d1', readUnit: fx.firstFailureRead()
    })).status, 'ok');
    assert.equal(one.risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1000 }).status, 'ok');
    const dueToken = one.risk.due({ subject: 'T' }).dues[0].dueToken;

    // Second managed runtime opens its own owner connection to the same
    // temporary SQLite file; grants/facts/personal state are shared durably.
    two = createManagedBackendRuntime({ req050DatabasePath: path });
    assert.equal(await two.start(), 'started');
    const riskTwo = two.req050().risk();
    assert.deepEqual(await two.openView('T').query(riskQuery), one.risk.projection({ subject: 'T' }));
    const firstFiring = one.risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1030, dueToken });
    assert.equal(firstFiring.status, 'ok');
    assert.equal(firstFiring.newCandidates.length, 1);
    const secondFiring = riskTwo.evaluate({ subject: 'T', evaluatedAt: fx.T.t1030 });
    assert.equal(secondFiring.status, 'ok');
    assert.deepEqual(secondFiring.newCandidates, []);
    assert.equal(secondFiring.projection.notificationCandidates.length, 1);
    assert.equal(secondFiring.projection.notificationCandidates[0].intentKey, INTENT_T);
    assert.deepEqual(secondFiring.projection.due.map(due => [due.state, due.firedAt]), [['fired', fx.T.t1030Iso]]);
    // Replaying the already-fired token is idempotently rejected, never double.
    assert.deepEqual(riskTwo.evaluate({ subject: 'T', evaluatedAt: fx.T.t1030, dueToken }),
      { status: 'stale-due', reason: 'already-fired' });
    assert.equal(dbRows(path, "SELECT count(*) FROM risk_intent WHERE subject = 'T'")[0][0], 1);
    assert.equal(dbRows(path, "SELECT count(*) FROM risk_due WHERE subject = 'T'")[0][0], 1);
    const accepted = riskTwo.accept({ subject: 'T', intentKey: INTENT_T, at: fx.T.t1030 });
    assert.equal(accepted.status, 'ok');
    assert.equal(accepted.intent.status, 'accepted');
    assert.deepEqual(one.risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    assert.equal(riskItem(await one.runtime.openView('T').query(riskQuery), 'DEP-7').attention.intent.status, 'accepted');
  } finally {
    if (two) assert.equal(await two.close(), 'closed');
    assert.equal(await one.runtime.close(), 'closed');
  }

  // External write lock: the whole evaluation transaction rolls back, leaving
  // the scheduled due and prior state intact; retry after release succeeds once.
  const path2 = scratch(t);
  const locked = await open(path2);
  const external = new DatabaseSync(path2);
  try {
    assert.deepEqual(locked.store.grant({ subject: 'T', source: 'requirements' }), { status: 'ok' });
    assert.deepEqual(locked.store.grant({ subject: 'T', source: 'deployments' }), { status: 'ok' });
    assert.equal(locked.store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-1', digest: 'dep-d1', readUnit: fx.firstFailureRead()
    })).status, 'ok');
    assert.equal(locked.risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1000 }).status, 'ok');
    const dueToken = locked.risk.due({ subject: 'T' }).dues[0].dueToken;
    const before = {
      due: dbRows(path2, "SELECT state, cancel_reason, fired_at, version FROM risk_due WHERE subject = 'T'"),
      intents: dbRows(path2, "SELECT intent_key, status FROM risk_intent WHERE subject = 'T'"),
      state: dbRows(path2, "SELECT last_evaluated_at, revision FROM risk_subject_state WHERE subject = 'T'")
    };
    external.exec('PRAGMA busy_timeout = 0');
    external.exec('BEGIN IMMEDIATE');
    let failure;
    assert.throws(() => locked.risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1030, dueToken }), error => {
      failure = error;
      return error.code === 'ERR_SQLITE_ERROR' && error.errcode === 5;
    });
    assert.equal(failure.code, 'ERR_SQLITE_ERROR');
    assert.equal(failure.errcode, 5);
    assert.match(failure.errstr, /locked/i);
    assert.equal(external.isTransaction, true);
    assert.deepEqual({
      due: dbRows(path2, "SELECT state, cancel_reason, fired_at, version FROM risk_due WHERE subject = 'T'"),
      intents: dbRows(path2, "SELECT intent_key, status FROM risk_intent WHERE subject = 'T'"),
      state: dbRows(path2, "SELECT last_evaluated_at, revision FROM risk_subject_state WHERE subject = 'T'")
    }, before);
    assert.deepEqual(await locked.runtime.openView('T').query(riskQuery), locked.risk.projection({ subject: 'T' }));
    external.exec('ROLLBACK');
    const retry = locked.risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1030, dueToken });
    assert.equal(retry.status, 'ok');
    assert.equal(retry.newCandidates.length, 1);
    assert.equal(retry.projection.due.length, 1);
    assert.equal(retry.projection.due[0].state, 'fired');
    assert.equal(locked.risk.history({ subject: 'T' }).intents.length, 1);
  } finally {
    if (external.isTransaction) external.exec('ROLLBACK');
    external.close();
    assert.equal(await locked.runtime.close(), 'closed');
  }
});

test('#67 only verified clearance followed by a new failure opens a new episode with new due/intent identity; old episode history stays cleared', async t => {
  const { runtime, store, risk } = await openWithTester(t);
  try {
    assert.equal(store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-1', digest: 'dep-d1', readUnit: fx.firstFailureRead()
    })).status, 'ok');
    const a1000 = risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1000 });
    assert.equal(a1000.status, 'ok');
    assert.equal(a1000.newCandidates.length, 1);
    assert.equal(risk.accept({ subject: 'A', intentKey: INTENT_A_7, at: fx.T.t1000 }).status, 'ok');
    const t1000 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1000 });
    assert.equal(t1000.status, 'ok');
    const oldToken = risk.due({ subject: 'T' }).dues[0].dueToken;
    assert.equal(store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-2', digest: 'dep-d2', readUnit: fx.recoveryRead()
    })).status, 'ok');
    assert.equal(risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1020 }).status, 'ok');
    assert.equal(risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1020 }).status, 'ok');
    assert.equal(risk.candidates({ subject: 'T' }).candidates.length, 0);
    assert.equal(risk.due({ subject: 'T' }).dues[0].state, 'cancelled');

    // 10:40 a genuinely new failure after verified clearance (v9 after v8 success).
    const next = store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-3', digest: 'dep-d3', readUnit: fx.newFailureAfterRecoveryRead()
    }));
    assert.equal(next.status, 'ok');
    assert.equal(next.events, 1);
    assert.equal(next.notifications, 1);
    const episode2A = 'req050:execution-exception:A:DEP-7:ep2';
    const episode2T = 'req050:execution-exception:T:DEP-7:ep2';
    const intentA2 = 'risk-intent:A:DEP-7:' + episode2A + ':req050-profile-a-initiator:immediate:local-workbench-candidate';
    const intentT2 = 'risk-intent:T:DEP-7:' + episode2T + ':req050-profile-t-tester:sustained:local-workbench-candidate';
    const a1040 = risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1040 });
    assert.equal(a1040.status, 'ok');
    assert.equal(a1040.newCandidates.length, 1);
    assert.equal(a1040.newCandidates[0].intentKey, intentA2);
    assert.equal(a1040.newCandidates[0].reasonCode, 'immediate-failure');
    const aRisk = riskItem(a1040.projection, 'DEP-7');
    assert.equal(aRisk.episode.episodeKey, episode2A);
    assert.equal(aRisk.episode.status, 'active');
    assert.equal(aRisk.episode.startedAt, fx.T.t1040Iso);
    assert.equal(aRisk.episode.continuity.verifiedSince, fx.T.t1040Iso);
    assert.equal(aRisk.episode.noticeBarred, false);
    assert.equal(aRisk.attention.eligibility, 'eligible');
    assert.equal(aRisk.attention.intent.intentKey, intentA2);
    assert.equal(aRisk.attention.intent.status, 'pending');
    assert.equal(aRisk.signal.evidence.at(-1).occurrenceKey, 'run:DEP-7:status:failed:v9');
    assert.equal(aRisk.signal.evidence.at(-1).priorStatus, 'succeeded');
    assert.equal(aRisk.signal.evidence.at(-1).observedAt, '2026-12-15T10:40:00+08:00');
    const aHistory = risk.history({ subject: 'A' });
    assert.deepEqual(aHistory.episodes.map(episode => [episode.episodeSeq, episode.episodeKey, episode.status]), [
      [1, EPISODE_A_7, 'cleared'],
      [2, episode2A, 'active']
    ]);
    assert.deepEqual(aHistory.intents.map(intent => [intent.episodeKey, intent.status]), [
      [EPISODE_A_7, 'accepted'],
      [episode2A, 'pending']
    ]);

    const t1040 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1040 });
    assert.equal(t1040.status, 'ok');
    assert.deepEqual(t1040.newCandidates, []);
    const tRisk = riskItem(t1040.projection, 'DEP-7');
    assert.equal(tRisk.episode.episodeKey, episode2T);
    assert.equal(tRisk.episode.status, 'active');
    assert.equal(tRisk.episode.startedAt, fx.T.t1040Iso);
    assert.equal(tRisk.attention.eligibility, 'deferred');
    assert.equal(tRisk.attention.nextDueAt, fx.T.t1110Iso);
    assert.deepEqual(t1040.projection.due.map(due => [due.episodeKey, due.state, due.dueAt]), [
      [EPISODE_T, 'cancelled', fx.T.t1030Iso],
      [episode2T, 'scheduled', fx.T.t1110Iso]
    ]);
    // Old token from episode 1 stays invalid even while episode 2 is scheduled.
    assert.deepEqual(risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1110, dueToken: oldToken }),
      { status: 'stale-due', reason: 'cleared' });
    const t1110 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1110 });
    assert.equal(t1110.status, 'ok');
    assert.equal(t1110.newCandidates.length, 1);
    assert.equal(t1110.newCandidates[0].intentKey, intentT2);
    assert.equal(t1110.newCandidates[0].episodeKey, episode2T);
    assert.equal(t1110.newCandidates[0].createdAt, fx.T.t1110Iso);
    assert.deepEqual(t1110.projection.due.map(due => [due.episodeKey, due.state, due.dueAt]), [
      [EPISODE_T, 'cancelled', fx.T.t1030Iso],
      [episode2T, 'fired', fx.T.t1110Iso]
    ]);
    assert.deepEqual(t1110.projection.notificationCandidates.map(candidate => candidate.intentKey), [intentT2]);
    await assertQueryMatches(runtime, 'T', t1110.projection);
    assert.equal(risk.history({ subject: 'T' }).episodes.length, 2);
    assert.equal(risk.history({ subject: 'T' }).dues.length, 2);
    assert.equal(risk.history({ subject: 'T' }).intents.length, 1);
    assert.equal(risk.history({ subject: 'T' }).intents[0].episodeKey, episode2T);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('#67 RE-01 late first evaluation anchors startedAt/continuity to the first failure of the unresolved cycle, not the latest failed attempt (P1/P2)', async t => {
  const { runtime, store, risk } = await openWithTester(t);
  try {
    assert.equal(store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-1', digest: 'dep-d1', readUnit: fx.firstFailureRead()
    })).status, 'ok');
    assert.equal(store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-2', digest: 'dep-d2', readUnit: fx.retryRunningRead()
    })).status, 'ok');
    assert.equal(store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-3', digest: 'dep-d3', readUnit: fx.retryFailedRead()
    })).status, 'ok');
    // P1: T was NOT evaluated at 10:00, 10:05 or 10:10. First evaluation is at 10:10.
    const t1010 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1010 });
    assert.equal(t1010.status, 'ok');
    assert.deepEqual(t1010.newCandidates, []);
    const tRisk = riskItem(t1010.projection, 'DEP-7');
    assert.equal(tRisk.signal.truth, 'true');
    assert.equal(tRisk.signal.reasonCode, 'target-failed');
    assert.deepEqual(tRisk.signal.evidence, [EV_RUNNING_6, EV_FAILED_7, EV_RUNNING_8, EV_FAILED_9]);
    assert.deepEqual(tRisk.episode, {
      episodeKey: EPISODE_T, status: 'active',
      startedAt: fx.T.t1000Iso,
      continuity: {
        status: 'verified', verifiedSince: fx.T.t1000Iso,
        interrupted: false, lastVerifiedAt: fx.T.t1010Iso
      },
      endedAt: null, endReason: null, noticeBarred: false
    });
    assert.equal(tRisk.attention.eligibility, 'deferred');
    assert.equal(tRisk.attention.reasonCode, 'awaiting-continuous-window');
    assert.equal(tRisk.attention.nextDueAt, fx.T.t1030Iso);
    assert.deepEqual(t1010.projection.basis, {
      sourceGeneration: 2, accessEpoch: 'req050:deployments:g2', coverage: 'partial', stale: false
    });
    assert.deepEqual(t1010.projection.due, [{
      episodeKey: EPISODE_T, policyId: 'req050-profile-t-tester', trigger: 'sustained',
      dueAt: fx.T.t1030Iso, state: 'scheduled', cancelReason: null, firedAt: null,
      createdAt: fx.T.t1010Iso, updatedAt: fx.T.t1010Iso
    }]);
    assert.deepEqual(t1010.projection.notificationCandidates, []);
    await assertQueryMatches(runtime, 'T', t1010.projection);
    const t1030 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1030 });
    assert.equal(t1030.status, 'ok');
    assert.equal(t1030.newCandidates.length, 1);
    assert.equal(t1030.newCandidates[0].intentKey, INTENT_T);
    assert.equal(t1030.newCandidates[0].status, 'pending');
    assert.equal(t1030.newCandidates[0].createdAt, fx.T.t1030Iso);
    assert.equal(t1030.newCandidates[0].reasonCode, 'sustained-window-matured');
    const matured = riskItem(t1030.projection, 'DEP-7');
    assert.equal(matured.episode.startedAt, fx.T.t1000Iso);
    assert.equal(matured.episode.continuity.verifiedSince, fx.T.t1000Iso);
    assert.equal(matured.attention.eligibility, 'eligible');
    assert.equal(matured.attention.nextDueAt, null);
    assert.deepEqual(t1030.projection.due.map(due => [due.dueAt, due.state, due.firedAt]), [
      [fx.T.t1030Iso, 'fired', fx.T.t1030Iso]
    ]);
    assert.deepEqual(t1030.projection.notificationCandidates.map(candidate => candidate.intentKey), [INTENT_T]);

    // P2: A also skips all earlier evaluations and first evaluates at 10:10.
    const a1010 = risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1010 });
    assert.equal(a1010.status, 'ok');
    assert.equal(a1010.newCandidates.length, 1);
    assert.equal(a1010.newCandidates[0].intentKey, INTENT_A_7);
    assert.equal(a1010.newCandidates[0].status, 'pending');
    assert.equal(a1010.newCandidates[0].createdAt, fx.T.t1010Iso);
    const aRisk = riskItem(a1010.projection, 'DEP-7');
    assert.equal(aRisk.signal.truth, 'true');
    assert.equal(aRisk.signal.reasonCode, 'target-failed');
    assert.equal(aRisk.episode.episodeKey, EPISODE_A_7);
    assert.equal(aRisk.episode.status, 'active');
    assert.equal(aRisk.episode.startedAt, fx.T.t1000Iso);
    assert.deepEqual(aRisk.episode.continuity, {
      status: 'verified', verifiedSince: fx.T.t1000Iso,
      interrupted: false, lastVerifiedAt: fx.T.t1010Iso
    });
    assert.equal(aRisk.attention.eligibility, 'eligible');
    assert.equal(aRisk.attention.trigger, 'immediate');
    assert.equal(aRisk.attention.intent.status, 'pending');
    assert.deepEqual(a1010.projection.due, []);
    assert.deepEqual(a1010.projection.notificationCandidates.map(candidate => candidate.intentKey), [INTENT_A_7]);
    await assertQueryMatches(runtime, 'A', a1010.projection);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('#67 RE-02 first evaluation during disconnect persists uncertain unknown/lastKnown observation; reconnect restarts continuity at reconnect and never fires from pre-outage failure time (P6)', async t => {
  const { runtime, store, risk, path } = await openWithTester(t);
  try {
    assert.equal(store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-1', digest: 'dep-d1', readUnit: fx.firstFailureRead()
    })).status, 'ok');
    const sourceBefore = sourceRows(path);
    assert.deepEqual(risk.setConnectivity({ connectivity: 'disconnected', at: fx.T.t1005 }), {
      status: 'ok', connectivity: 'disconnected', changedAt: fx.T.t1005Iso
    });
    // Neither subject was evaluated at 10:00; the first evaluation is at 10:10
    // while the deployment source is disconnected.
    const t1010 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1010 });
    assert.equal(t1010.status, 'ok');
    assert.deepEqual(t1010.newCandidates, []);
    assert.equal(t1010.projection.risks.length, 1);
    const tRisk = riskItem(t1010.projection, 'DEP-7');
    assert.equal(tRisk.signal.truth, 'unknown');
    assert.equal(tRisk.signal.reasonCode, 'source-disconnected');
    assert.equal(tRisk.signal.coverage, 'partial');
    assert.deepEqual(tRisk.signal.limitations, ['source-partial']);
    assert.deepEqual(tRisk.signal.evidence, [EV_RUNNING_6, EV_FAILED_7]);
    assert.deepEqual(tRisk.signal.lastKnown, { truth: 'true', evaluatedAt: fx.T.t1000Iso });
    assert.equal(tRisk.episode.episodeKey, EPISODE_T);
    assert.equal(tRisk.episode.status, 'uncertain');
    assert.equal(tRisk.episode.startedAt, fx.T.t1000Iso);
    assert.equal(tRisk.episode.endedAt, null);
    assert.equal(tRisk.episode.endReason, null);
    assert.deepEqual(tRisk.episode.continuity, {
      status: 'uncertain', verifiedSince: null, interrupted: true, lastVerifiedAt: fx.T.t1000Iso
    });
    assert.equal(tRisk.attention.eligibility, 'unknown');
    assert.equal(tRisk.attention.priority, 'attention');
    assert.equal(tRisk.attention.reasonCode, 'source-disconnected');
    assert.equal(tRisk.attention.nextDueAt, null);
    assert.equal(tRisk.attention.intent, null);
    assert.equal(Object.prototype.hasOwnProperty.call(tRisk, 'blocked'), false);
    assert.deepEqual(t1010.projection.due, []);
    assert.deepEqual(t1010.projection.notificationCandidates, []);
    assert.deepEqual(risk.due({ subject: 'T' }), { status: 'ok', dues: [] });
    assert.deepEqual(risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    const tHistory = risk.history({ subject: 'T' });
    assert.equal(tHistory.episodes.length, 1);
    assert.equal(tHistory.episodes[0].status, 'uncertain');
    assert.equal(tHistory.episodes[0].truth, 'unknown');
    assert.equal(tHistory.dues.length, 0);
    assert.equal(tHistory.intents.length, 0);
    await assertQueryMatches(runtime, 'T', t1010.projection);

    const a1010 = risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1010 });
    assert.equal(a1010.status, 'ok');
    assert.deepEqual(a1010.newCandidates, []);
    const aRisk = riskItem(a1010.projection, 'DEP-7');
    assert.equal(aRisk.signal.truth, 'unknown');
    assert.equal(aRisk.signal.reasonCode, 'source-disconnected');
    assert.deepEqual(aRisk.signal.lastKnown, { truth: 'true', evaluatedAt: fx.T.t1000Iso });
    assert.deepEqual(aRisk.signal.evidence, [EV_RUNNING_6, EV_FAILED_7]);
    assert.equal(aRisk.episode.episodeKey, EPISODE_A_7);
    assert.equal(aRisk.episode.status, 'uncertain');
    assert.equal(aRisk.episode.startedAt, fx.T.t1000Iso);
    assert.equal(aRisk.episode.endedAt, null);
    assert.deepEqual(aRisk.episode.continuity, {
      status: 'uncertain', verifiedSince: null, interrupted: true, lastVerifiedAt: fx.T.t1000Iso
    });
    assert.equal(aRisk.attention.eligibility, 'unknown');
    assert.equal(aRisk.attention.intent, null);
    assert.deepEqual(a1010.projection.due, []);
    assert.deepEqual(a1010.projection.notificationCandidates, []);
    assert.equal(a1010.projection.risks.length, 1);
    assert.deepEqual(sourceRows(path), sourceBefore);

    // Reconnect at 10:40: continuity starts at 10:40; T due is 11:10, not 10:30,
    // and nothing matures/candidates at 10:40.
    assert.deepEqual(risk.setConnectivity({ connectivity: 'connected', at: fx.T.t1040 }), {
      status: 'ok', connectivity: 'connected', changedAt: fx.T.t1040Iso
    });
    confirmFailure(store, fx.T.t1040);
    const t1040 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1040 });
    assert.equal(t1040.status, 'ok');
    assert.deepEqual(t1040.newCandidates, []);
    const tBack = riskItem(t1040.projection, 'DEP-7');
    assert.equal(tBack.signal.truth, 'true');
    assert.equal(tBack.signal.reasonCode, 'target-failed');
    assert.equal(tBack.signal.lastKnown, null);
    assert.equal(tBack.episode.episodeKey, EPISODE_T);
    assert.equal(tBack.episode.status, 'active');
    assert.equal(tBack.episode.startedAt, fx.T.t1000Iso);
    assert.deepEqual(tBack.episode.continuity, {
      status: 'verified', verifiedSince: fx.T.t1040Iso, interrupted: true, lastVerifiedAt: fx.T.t1040Iso
    });
    assert.equal(tBack.attention.eligibility, 'deferred');
    assert.equal(tBack.attention.reasonCode, 'awaiting-continuous-window');
    assert.equal(tBack.attention.nextDueAt, fx.T.t1110Iso);
    assert.deepEqual(t1040.projection.due.map(due => [due.dueAt, due.state, due.firedAt, due.cancelReason]), [
      [fx.T.t1110Iso, 'scheduled', null, null]
    ]);
    assert.deepEqual(t1040.projection.notificationCandidates, []);
    assert.deepEqual(risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    const tDue = risk.due({ subject: 'T' });
    assert.equal(tDue.dues.length, 1);
    assert.equal(tDue.dues[0].dueAt, fx.T.t1110Iso);
    assert.equal(tDue.dues[0].state, 'scheduled');
    assert.match(tDue.dues[0].dueToken, uuidPattern);
    const newToken = tDue.dues[0].dueToken;
    assert.equal(tDue.dues.some(due => due.dueAt === fx.T.t1030Iso), false);
    // A's immediate policy creates one candidate on first verified evaluation.
    const a1040 = risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1040 });
    assert.equal(a1040.status, 'ok');
    assert.equal(a1040.newCandidates.length, 1);
    assert.equal(a1040.newCandidates[0].intentKey, INTENT_A_7);
    assert.equal(a1040.newCandidates[0].createdAt, fx.T.t1040Iso);
    const aBack = riskItem(a1040.projection, 'DEP-7');
    assert.equal(aBack.episode.startedAt, fx.T.t1000Iso);
    assert.equal(aBack.episode.continuity.verifiedSince, fx.T.t1040Iso);
    assert.equal(aBack.episode.continuity.interrupted, true);
    assert.equal(aBack.attention.eligibility, 'eligible');

    const t1110 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1110, dueToken: newToken });
    assert.equal(t1110.status, 'ok');
    assert.equal(t1110.newCandidates.length, 1);
    assert.equal(t1110.newCandidates[0].intentKey, INTENT_T);
    assert.equal(t1110.newCandidates[0].createdAt, fx.T.t1110Iso);
    assert.equal(t1110.newCandidates[0].reasonCode, 'sustained-window-matured');
    const finalRisk = riskItem(t1110.projection, 'DEP-7');
    assert.equal(finalRisk.episode.startedAt, fx.T.t1000Iso);
    assert.equal(finalRisk.episode.continuity.verifiedSince, fx.T.t1040Iso);
    assert.equal(finalRisk.attention.eligibility, 'eligible');
    assert.deepEqual(t1110.projection.due.map(due => [due.dueAt, due.state, due.firedAt]), [
      [fx.T.t1110Iso, 'fired', fx.T.t1110Iso]
    ]);
    assert.deepEqual(t1110.projection.notificationCandidates.map(candidate => candidate.intentKey), [INTENT_T]);
    await assertQueryMatches(runtime, 'T', t1110.projection);
    assert.deepEqual(sourceRows(path), sourceBefore);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('#67 RE-03 transient disconnect preserves undelivered pending candidates for restore with same intentKey; accepted remains non-repeating (P4/P5)', async t => {
  // P4: immediate initiator A, pending candidate never claimed/accepted.
  const first = await openWithTester(t);
  try {
    const { runtime, store, risk } = first;
    assert.equal(store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-1', digest: 'dep-d1', readUnit: fx.firstFailureRead()
    })).status, 'ok');
    const a1000 = risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1000 });
    assert.equal(a1000.status, 'ok');
    assert.equal(a1000.newCandidates.length, 1);
    assert.equal(a1000.newCandidates[0].status, 'pending');
    assert.deepEqual(risk.setConnectivity({ connectivity: 'disconnected', at: fx.T.t1010 }), {
      status: 'ok', connectivity: 'disconnected', changedAt: fx.T.t1010Iso
    });
    const a1010 = risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1010 });
    assert.equal(a1010.status, 'ok');
    assert.deepEqual(a1010.newCandidates, []);
    const paused = riskItem(a1010.projection, 'DEP-7');
    assert.equal(paused.signal.truth, 'unknown');
    assert.equal(paused.attention.eligibility, 'unknown');
    assert.equal(paused.attention.intent.status, 'cancelled');
    assert.equal(paused.attention.intent.cancelReason, 'continuity-uncertain');
    assert.equal(paused.attention.intent.cancelledAt, fx.T.t1010Iso);
    assert.equal(paused.attention.intent.acceptedAt, null);
    assert.deepEqual(a1010.projection.notificationCandidates, []);
    assert.deepEqual(risk.candidates({ subject: 'A' }), { status: 'ok', candidates: [] });
    assert.equal(risk.history({ subject: 'A' }).intents.length, 1);

    assert.deepEqual(risk.setConnectivity({ connectivity: 'connected', at: fx.T.t1040 }), {
      status: 'ok', connectivity: 'connected', changedAt: fx.T.t1040Iso
    });
    confirmFailure(store, fx.T.t1040);
    const a1040 = risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1040 });
    assert.equal(a1040.status, 'ok');
    assert.equal(a1040.newCandidates.length, 1);
    const restored = a1040.newCandidates[0];
    assert.deepEqual(restored, {
      intentKey: INTENT_A_7, targetId: 'DEP-7', episodeKey: EPISODE_A_7,
      status: 'pending', trigger: 'immediate', priority: 'attention',
      profileId: 'req050-profile-a-initiator', profileVersion: 1,
      reasonCode: 'immediate-failure', attemptCount: 0,
      createdAt: fx.T.t1000Iso, updatedAt: fx.T.t1040Iso,
      acceptedAt: null, cancelledAt: null, cancelReason: null
    });
    const activeA = riskItem(a1040.projection, 'DEP-7');
    assert.equal(activeA.signal.truth, 'true');
    assert.equal(activeA.episode.episodeKey, EPISODE_A_7);
    assert.equal(activeA.episode.status, 'active');
    assert.equal(activeA.episode.startedAt, fx.T.t1000Iso);
    assert.deepEqual(activeA.episode.continuity, {
      status: 'verified', verifiedSince: fx.T.t1040Iso, interrupted: true, lastVerifiedAt: fx.T.t1040Iso
    });
    assert.equal(activeA.attention.eligibility, 'eligible');
    assert.equal(activeA.attention.reasonCode, 'immediate-failure-candidate-restored');
    assert.deepEqual(activeA.attention.intent, restored);
    assert.deepEqual(a1040.projection.notificationCandidates, [restored]);
    assert.deepEqual(risk.candidates({ subject: 'A' }), { status: 'ok', candidates: [restored] });
    await assertQueryMatches(runtime, 'A', a1040.projection);

    const a1100 = risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1100 });
    assert.equal(a1100.status, 'ok');
    assert.deepEqual(a1100.newCandidates, []);
    const stillPending = riskItem(a1100.projection, 'DEP-7');
    assert.equal(stillPending.attention.eligibility, 'eligible');
    assert.equal(stillPending.attention.reasonCode, 'immediate-failure-candidate-pending');
    assert.equal(stillPending.attention.intent.status, 'pending');
    assert.equal(stillPending.attention.intent.intentKey, INTENT_A_7);
    assert.equal(stillPending.attention.intent.createdAt, fx.T.t1000Iso);
    assert.deepEqual(a1100.projection.notificationCandidates.map(candidate => candidate.intentKey), [INTENT_A_7]);
    assert.deepEqual(risk.candidates({ subject: 'A' }).candidates.map(candidate => candidate.intentKey), [INTENT_A_7]);
    const acceptedA = risk.accept({ subject: 'A', intentKey: INTENT_A_7, at: fx.T.t1100 });
    assert.equal(acceptedA.status, 'ok');
    assert.equal(acceptedA.intent.status, 'accepted');
    assert.equal(acceptedA.intent.attemptCount, 1);
    assert.equal(acceptedA.intent.acceptedAt, fx.T.t1100Iso);
    assert.deepEqual(risk.candidates({ subject: 'A' }), { status: 'ok', candidates: [] });
    const a1110 = risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1110 });
    assert.equal(a1110.status, 'ok');
    assert.deepEqual(a1110.newCandidates, []);
    assert.equal(riskItem(a1110.projection, 'DEP-7').attention.intent.status, 'accepted');
    assert.equal(risk.history({ subject: 'A' }).intents.length, 1);
  } finally {
    assert.equal(await first.runtime.close(), 'closed');
  }

  // P5: sustained tester T already fired at 10:30 and the pending candidate was
  // not claimed/accepted; disconnect at 10:32, reconnect at 10:40.
  const second = await openWithTester(t);
  try {
    const { runtime, store, risk } = second;
    assert.equal(store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-1', digest: 'dep-d1', readUnit: fx.firstFailureRead()
    })).status, 'ok');
    assert.equal(risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1000 }).status, 'ok');
    const dueToken = risk.due({ subject: 'T' }).dues[0].dueToken;
    const t1030 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1030, dueToken });
    assert.equal(t1030.status, 'ok');
    assert.equal(t1030.newCandidates.length, 1);
    assert.equal(t1030.newCandidates[0].status, 'pending');
    assert.deepEqual(risk.candidates({ subject: 'T' }).candidates.map(candidate => candidate.intentKey), [INTENT_T]);
    assert.deepEqual(risk.setConnectivity({ connectivity: 'disconnected', at: fx.T.t1032 }), {
      status: 'ok', connectivity: 'disconnected', changedAt: fx.T.t1032Iso
    });
    const t1032 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1032 });
    assert.equal(t1032.status, 'ok');
    assert.deepEqual(t1032.newCandidates, []);
    const paused = riskItem(t1032.projection, 'DEP-7');
    assert.equal(paused.signal.truth, 'unknown');
    assert.deepEqual(paused.signal.lastKnown, { truth: 'true', evaluatedAt: fx.T.t1030Iso });
    assert.equal(paused.episode.status, 'uncertain');
    assert.equal(paused.attention.eligibility, 'unknown');
    assert.equal(paused.attention.intent.status, 'cancelled');
    assert.equal(paused.attention.intent.cancelReason, 'continuity-uncertain');
    assert.equal(paused.attention.intent.cancelledAt, fx.T.t1032Iso);
    assert.equal(paused.attention.intent.acceptedAt, null);
    assert.deepEqual(t1032.projection.due.map(due => [due.dueAt, due.state, due.firedAt]), [
      [fx.T.t1030Iso, 'fired', fx.T.t1030Iso]
    ]);
    assert.deepEqual(t1032.projection.notificationCandidates, []);
    assert.deepEqual(risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });

    assert.deepEqual(risk.setConnectivity({ connectivity: 'connected', at: fx.T.t1040 }), {
      status: 'ok', connectivity: 'connected', changedAt: fx.T.t1040Iso
    });
    confirmFailure(store, fx.T.t1040);
    const t1040 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1040 });
    assert.equal(t1040.status, 'ok');
    assert.equal(t1040.newCandidates.length, 1);
    const restored = t1040.newCandidates[0];
    assert.deepEqual(restored, {
      intentKey: INTENT_T, targetId: 'DEP-7', episodeKey: EPISODE_T,
      status: 'pending', trigger: 'sustained', priority: 'attention',
      profileId: 'req050-profile-t-tester', profileVersion: 1,
      reasonCode: 'sustained-window-matured', attemptCount: 0,
      createdAt: fx.T.t1030Iso, updatedAt: fx.T.t1040Iso,
      acceptedAt: null, cancelledAt: null, cancelReason: null
    });
    const activeT = riskItem(t1040.projection, 'DEP-7');
    assert.equal(activeT.signal.truth, 'true');
    assert.equal(activeT.episode.episodeKey, EPISODE_T);
    assert.equal(activeT.episode.status, 'active');
    assert.equal(activeT.episode.startedAt, fx.T.t1000Iso);
    assert.deepEqual(activeT.episode.continuity, {
      status: 'verified', verifiedSince: fx.T.t1040Iso, interrupted: true, lastVerifiedAt: fx.T.t1040Iso
    });
    assert.equal(activeT.attention.eligibility, 'eligible');
    assert.equal(activeT.attention.reasonCode, 'sustained-window-matured-candidate-restored');
    assert.equal(activeT.attention.nextDueAt, null);
    assert.deepEqual(activeT.attention.intent, restored);
    assert.deepEqual(t1040.projection.due.map(due => [due.dueAt, due.state, due.firedAt]), [
      [fx.T.t1030Iso, 'fired', fx.T.t1030Iso]
    ]);
    assert.deepEqual(t1040.projection.notificationCandidates, [restored]);
    assert.deepEqual(risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [restored] });
    assert.equal(risk.history({ subject: 'T' }).dues.length, 1);
    assert.equal(risk.history({ subject: 'T' }).intents.length, 1);
    await assertQueryMatches(runtime, 'T', t1040.projection);

    for (const at of [fx.T.t1110, fx.T.t1120]) {
      const again = risk.evaluate({ subject: 'T', evaluatedAt: at });
      assert.equal(again.status, 'ok');
      assert.deepEqual(again.newCandidates, []);
      const riskAgain = riskItem(again.projection, 'DEP-7');
      assert.equal(riskAgain.attention.eligibility, 'eligible');
      assert.equal(riskAgain.attention.reasonCode, 'sustained-window-matured-candidate-pending');
      assert.equal(riskAgain.attention.intent.status, 'pending');
      assert.equal(riskAgain.attention.intent.intentKey, INTENT_T);
      assert.equal(riskAgain.attention.intent.createdAt, fx.T.t1030Iso);
      assert.deepEqual(again.projection.due.map(due => [due.dueAt, due.state, due.firedAt]), [
        [fx.T.t1030Iso, 'fired', fx.T.t1030Iso]
      ]);
      assert.deepEqual(again.projection.notificationCandidates.map(candidate => candidate.intentKey), [INTENT_T]);
      assert.deepEqual(risk.candidates({ subject: 'T' }).candidates.map(candidate => candidate.intentKey), [INTENT_T]);
    }
    const acceptedT = risk.accept({ subject: 'T', intentKey: INTENT_T, at: fx.T.t1120 });
    assert.equal(acceptedT.status, 'ok');
    assert.equal(acceptedT.intent.status, 'accepted');
    assert.equal(acceptedT.intent.acceptedAt, fx.T.t1120Iso);
    assert.deepEqual(risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    const t1130 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1130 });
    assert.equal(t1130.status, 'ok');
    assert.deepEqual(t1130.newCandidates, []);
    assert.equal(riskItem(t1130.projection, 'DEP-7').attention.intent.status, 'accepted');
    assert.deepEqual(t1130.projection.notificationCandidates, []);
    assert.equal(risk.history({ subject: 'T' }).intents.length, 1);
  } finally {
    assert.equal(await second.runtime.close(), 'closed');
  }
});

test('#67 RE-04 other-subject revocation resets the shared deployment generation; still-authorized A read projection is fenced to unknown/lastKnown until re-evaluation under the new basis (P3)', async t => {
  const { runtime, store, risk, path } = await openWithTester(t);
  try {
    assert.equal(store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-1', digest: 'dep-d1', readUnit: fx.firstFailureRead()
    })).status, 'ok');
    const a1000 = risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1000 });
    assert.equal(a1000.status, 'ok');
    assert.equal(a1000.newCandidates.length, 1);
    assert.equal(risk.accept({ subject: 'A', intentKey: INTENT_A_7, at: fx.T.t1000 }).status, 'ok');
    assert.equal(risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1000 }).status, 'ok');
    assert.equal(risk.due({ subject: 'T' }).dues[0].state, 'scheduled');
    assert.deepEqual(dbRows(path,
      "SELECT subject, deployment_generation, deployment_access_epoch, basis_coverage FROM risk_subject_state ORDER BY subject"),
      [
        ['A', 2, 'req050:deployments:g2', 'partial'],
        ['T', 2, 'req050:deployments:g2', 'partial']
      ]);

    // Another subject's revocation bumps the shared deployment partition to
    // generation 3 / coverage unknown. A remains authorized but its stored
    // evaluation is bound to gen2 and must not be served as current.
    assert.deepEqual(store.revoke({ subject: 'T', source: 'deployments', at: fx.T.t1015 }), { status: 'ok' });
    const checkpointA = store.checkpoint({ subject: 'A', source: 'deployments' });
    assert.equal(checkpointA.status, 'ok');
    assert.equal(checkpointA.generation, 3);
    assert.equal(checkpointA.coverage, 'unknown');
    assert.equal(checkpointA.cursor, 'dep-c0:g3');
    assert.deepEqual(await runtime.openView('T').query(riskQuery), unavailable);
    // Raw A rows are still the last committed gen2 evaluation; fence metadata
    // is persisted separately and read-only projection downgrades it.
    assert.deepEqual(dbRows(path,
      "SELECT subject, deployment_generation, deployment_access_epoch, basis_coverage FROM risk_subject_state WHERE subject = 'A'"),
      [['A', 2, 'req050:deployments:g2', 'partial']]);
    assert.deepEqual(dbRows(path, "SELECT status, truth, coverage FROM risk_episode WHERE subject = 'A'"),
      [['active', 'true', 'partial']]);

    const fenced = await runtime.openView('A').query(riskQuery);
    assert.equal(fenced.status, 'ok');
    assert.deepEqual(fenced.basis, {
      sourceGeneration: 2, accessEpoch: 'req050:deployments:g2', coverage: 'unknown', stale: true
    });
    const fencedRisk = riskItem(fenced, 'DEP-7');
    assert.equal(fencedRisk.signal.truth, 'unknown');
    assert.equal(fencedRisk.signal.reasonCode, 'basis-fenced-re-evaluation-required');
    assert.equal(fencedRisk.signal.coverage, 'unknown');
    assert.deepEqual(fencedRisk.signal.limitations, ['source-unknown']);
    assert.equal(fencedRisk.signal.evaluatedAt, fx.T.t1000Iso);
    assert.deepEqual(fencedRisk.signal.lastKnown, { truth: 'true', evaluatedAt: fx.T.t1000Iso });
    assert.deepEqual(fencedRisk.signal.evidence, [EV_RUNNING_6, EV_FAILED_7]);
    assert.equal(fencedRisk.episode.episodeKey, EPISODE_A_7);
    assert.equal(fencedRisk.episode.status, 'uncertain');
    assert.equal(fencedRisk.episode.startedAt, fx.T.t1000Iso);
    assert.equal(fencedRisk.episode.endedAt, null);
    assert.equal(fencedRisk.episode.endReason, null);
    assert.deepEqual(fencedRisk.episode.continuity, {
      status: 'uncertain', verifiedSince: null, interrupted: true, lastVerifiedAt: fx.T.t1000Iso
    });
    assert.equal(fencedRisk.attention.eligibility, 'unknown');
    assert.equal(fencedRisk.attention.priority, 'attention');
    assert.equal(fencedRisk.attention.reasonCode, 'basis-fenced-re-evaluation-required');
    assert.equal(fencedRisk.attention.nextDueAt, null);
    assert.equal(fencedRisk.attention.intent.status, 'accepted');
    assert.equal(fencedRisk.attention.intent.acceptedAt, fx.T.t1000Iso);
    assert.deepEqual(fenced.notificationCandidates, []);
    assert.deepEqual(await runtime.openView('A').query(riskQuery), fenced);
    assert.deepEqual(risk.projection({ subject: 'A' }), fenced);
    assert.deepEqual(risk.candidates({ subject: 'A' }), { status: 'ok', candidates: [] });

    // 10:20 explicit re-evaluation under gen3 commits unknown/lastKnown; same
    // episode/evidence/accepted intent preserved, no new candidate, no blocked.
    const a1020 = risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1020 });
    assert.equal(a1020.status, 'ok');
    assert.equal(a1020.evaluatedAt, fx.T.t1020Iso);
    assert.deepEqual(a1020.newCandidates, []);
    assert.deepEqual(a1020.projection.basis, {
      sourceGeneration: 3, accessEpoch: 'req050:deployments:g3', coverage: 'unknown', stale: false
    });
    const after = riskItem(a1020.projection, 'DEP-7');
    assert.equal(after.signal.truth, 'unknown');
    assert.equal(after.signal.reasonCode, 'deployment-coverage-unknown');
    assert.equal(after.signal.coverage, 'unknown');
    assert.deepEqual(after.signal.limitations, ['source-unknown']);
    assert.equal(after.signal.evaluatedAt, fx.T.t1020Iso);
    assert.deepEqual(after.signal.lastKnown, { truth: 'true', evaluatedAt: fx.T.t1000Iso });
    assert.deepEqual(after.signal.evidence, [EV_RUNNING_6, EV_FAILED_7]);
    assert.equal(after.episode.episodeKey, EPISODE_A_7);
    assert.equal(after.episode.status, 'uncertain');
    assert.equal(after.episode.startedAt, fx.T.t1000Iso);
    assert.equal(after.episode.endedAt, null);
    assert.equal(after.episode.endReason, null);
    assert.deepEqual(after.episode.continuity, {
      status: 'uncertain', verifiedSince: null, interrupted: true, lastVerifiedAt: fx.T.t1000Iso
    });
    assert.equal(after.attention.eligibility, 'unknown');
    assert.equal(after.attention.priority, 'attention');
    assert.equal(after.attention.reasonCode, 'deployment-coverage-unknown');
    assert.equal(after.attention.nextDueAt, null);
    assert.equal(after.attention.intent.status, 'accepted');
    assert.equal(after.attention.intent.acceptedAt, fx.T.t1000Iso);
    assert.equal(after.attention.intent.intentKey, INTENT_A_7);
    assert.equal(Object.prototype.hasOwnProperty.call(after, 'blocked'), false);
    assert.deepEqual(a1020.projection.notificationCandidates, []);
    assert.deepEqual(risk.candidates({ subject: 'A' }), { status: 'ok', candidates: [] });
    await assertQueryMatches(runtime, 'A', a1020.projection);
    assert.deepEqual(dbRows(path,
      "SELECT subject, deployment_generation, deployment_access_epoch, basis_coverage FROM risk_subject_state WHERE subject = 'A'"),
      [['A', 3, 'req050:deployments:g3', 'unknown']]);
    assert.deepEqual(dbRows(path, "SELECT status, truth, truth_reason, coverage FROM risk_episode WHERE subject = 'A'"),
      [['uncertain', 'unknown', 'deployment-coverage-unknown', 'unknown']]);
    assert.equal(risk.history({ subject: 'A' }).intents.length, 1);
    assert.equal(risk.history({ subject: 'A' }).intents[0].status, 'accepted');
    assert.deepEqual(await runtime.openView('T').query(riskQuery), unavailable);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

const EPISODE_T2 = 'req050:execution-exception:T:DEP-7:ep2';
const EPISODE_A2 = 'req050:execution-exception:A:DEP-7:ep2';
const INTENT_T2 = 'risk-intent:T:DEP-7:' + EPISODE_T2 + ':req050-profile-t-tester:sustained:local-workbench-candidate';
const INTENT_A2 = 'risk-intent:A:DEP-7:' + EPISODE_A2 + ':req050-profile-a-initiator:immediate:local-workbench-candidate';
const EV_FAILED_9_RECOVERY = Object.freeze({
  seq: 6, occurrenceKey: 'run:DEP-7:status:failed:v9', runId: 'DEP-7',
  status: 'failed', priorStatus: 'succeeded', observedAt: '2026-12-15T10:40:00+08:00', delivery: 'live'
});
const EV_RUNNING_10_POST_RECOVERY = Object.freeze({
  seq: 6, occurrenceKey: 'run:DEP-7:status:running:v10', runId: 'DEP-7',
  status: 'running', priorStatus: 'succeeded', observedAt: '2026-12-15T10:25:00+08:00', delivery: 'live'
});
const EV_RUNNING_10_RETRY = Object.freeze({
  seq: 7, occurrenceKey: 'run:DEP-7:status:running:v10', runId: 'DEP-7',
  status: 'running', priorStatus: 'failed', observedAt: '2026-12-15T10:45:00+08:00', delivery: 'live'
});

test('#67 RE-05 S9: a running retry after verified recovery with no prior evaluated episode is only cleared history, never a new active risk/due/prompt', async t => {
  const { runtime, store, risk, path } = await openWithTester(t);
  try {
    assert.equal(store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-1', digest: 'dep-d1', readUnit: fx.firstFailureRead()
    })).status, 'ok');
    const recovery = store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-2', digest: 'dep-d2', readUnit: fx.recoveryRead()
    }));
    assert.equal(recovery.status, 'ok');
    assert.equal(recovery.events, 2);
    const newRun = store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-3', digest: 'dep-d3', readUnit: fx.postRecoveryRunningRead()
    }));
    assert.equal(newRun.status, 'ok');
    assert.equal(newRun.events, 1);
    assert.equal(newRun.notifications, 0);
    // 10:00 failed -> 10:20 succeeded (closed cycle) -> 10:25 running v10
    // (priorStatus succeeded). No evaluation happened before 10:25.
    const sourceBefore = sourceRows(path);
    assert.equal(sourceBefore.events.some(row => row[1] === 'run:DEP-7:status:running:v10' && row[3] === 'succeeded'), true);
    const t1025 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1025 });
    assert.equal(t1025.status, 'ok');
    assert.deepEqual(t1025.newCandidates, []);
    assert.equal(t1025.projection.risks.length, 1);
    const tRisk = riskItem(t1025.projection, 'DEP-7');
    assert.equal(tRisk.signal.truth, 'false');
    assert.equal(tRisk.signal.reasonCode, 'target-recovered');
    assert.equal(tRisk.signal.coverage, 'partial');
    assert.equal(tRisk.signal.lastKnown, null);
    assert.equal(tRisk.signal.evidence.at(-1).occurrenceKey, 'run:DEP-7:status:running:v10');
    assert.equal(tRisk.signal.evidence.at(-1).status, 'running');
    assert.equal(tRisk.signal.evidence.at(-1).priorStatus, 'succeeded');
    assert.equal(tRisk.signal.evidence.at(-1).observedAt, '2026-12-15T10:25:00+08:00');
    assert.deepEqual(tRisk.episode, {
      episodeKey: EPISODE_T, status: 'cleared', startedAt: fx.T.t1000Iso,
      continuity: { status: 'uncertain', verifiedSince: null, interrupted: false, lastVerifiedAt: fx.T.t1025Iso },
      endedAt: fx.T.t1020Iso, endReason: 'cleared', noticeBarred: false
    });
    assert.equal(tRisk.attention.eligibility, 'ended');
    assert.equal(tRisk.attention.priority, 'none');
    assert.equal(tRisk.attention.trigger, 'sustained');
    assert.equal(tRisk.attention.reasonCode, 'verified-recovery');
    assert.equal(tRisk.attention.nextDueAt, null);
    assert.equal(tRisk.attention.intent, null);
    assert.deepEqual(t1025.projection.due, []);
    assert.deepEqual(t1025.projection.notificationCandidates, []);
    assert.deepEqual(risk.due({ subject: 'T' }), { status: 'ok', dues: [] });
    assert.deepEqual(risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    const tHistory = risk.history({ subject: 'T' });
    assert.equal(tHistory.episodes.length, 1);
    assert.equal(tHistory.episodes[0].status, 'cleared');
    assert.equal(tHistory.episodes[0].startedAt, fx.T.t1000Iso);
    assert.equal(tHistory.episodes[0].endedAt, fx.T.t1020Iso);
    assert.equal(tHistory.dues.length, 0);
    assert.equal(tHistory.intents.length, 0);
    await assertQueryMatches(runtime, 'T', t1025.projection);

    const a1025 = risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1025 });
    assert.equal(a1025.status, 'ok');
    assert.deepEqual(a1025.newCandidates, []);
    const aRisk = riskItem(a1025.projection, 'DEP-7');
    assert.equal(aRisk.signal.truth, 'false');
    assert.equal(aRisk.signal.reasonCode, 'target-recovered');
    assert.equal(aRisk.episode.episodeKey, EPISODE_A_7);
    assert.equal(aRisk.episode.status, 'cleared');
    assert.equal(aRisk.episode.startedAt, fx.T.t1000Iso);
    assert.equal(aRisk.episode.endedAt, fx.T.t1020Iso);
    assert.equal(aRisk.episode.endReason, 'cleared');
    assert.equal(aRisk.attention.eligibility, 'ended');
    assert.equal(aRisk.attention.priority, 'none');
    assert.equal(aRisk.attention.nextDueAt, null);
    assert.equal(aRisk.attention.intent, null);
    assert.deepEqual(a1025.projection.due, []);
    assert.deepEqual(a1025.projection.notificationCandidates, []);
    assert.deepEqual(risk.candidates({ subject: 'A' }), { status: 'ok', candidates: [] });
    const aHistory = risk.history({ subject: 'A' });
    assert.equal(aHistory.episodes.length, 1);
    assert.equal(aHistory.episodes[0].status, 'cleared');
    assert.equal(aHistory.episodes[0].endedAt, fx.T.t1020Iso);
    assert.equal(aHistory.intents.length, 0);
    await assertQueryMatches(runtime, 'A', a1025.projection);
    assert.deepEqual(sourceRows(path), sourceBefore);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('#67 RE-05 S11: after cleared, new failed cycle then running opens ep2 active retry anchored at first failure 10:40; maturity is 11:10, later failure extends same episode', async t => {
  const { runtime, store, risk } = await openWithTester(t);
  try {
    assert.equal(store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-1', digest: 'dep-d1', readUnit: fx.firstFailureRead()
    })).status, 'ok');
    assert.equal(store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-2', digest: 'dep-d2', readUnit: fx.recoveryRead()
    })).status, 'ok');
    // 10:20 evaluate both -> ep1 cleared, no candidate/due active.
    const t1020 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1020 });
    const a1020 = risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1020 });
    assert.equal(t1020.status, 'ok');
    assert.equal(a1020.status, 'ok');
    assert.equal(riskItem(t1020.projection, 'DEP-7').episode.status, 'cleared');
    assert.equal(riskItem(a1020.projection, 'DEP-7').episode.status, 'cleared');
    assert.deepEqual(riskItem(a1020.projection, 'DEP-7').episode.endedAt, fx.T.t1020Iso);
    assert.deepEqual(a1020.projection.notificationCandidates, []);
    assert.deepEqual(risk.candidates({ subject: 'A' }), { status: 'ok', candidates: [] });
    assert.deepEqual(t1020.projection.due, []);

    const failedAgain = store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-3', digest: 'dep-d3', readUnit: fx.newFailureAfterRecoveryRead()
    }));
    assert.equal(failedAgain.status, 'ok');
    assert.equal(failedAgain.events, 1);
    assert.equal(failedAgain.notifications, 1);
    const retryRunning = store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-4', digest: 'dep-d4', readUnit: fx.newFailureRetryRunningRead()
    }));
    assert.equal(retryRunning.status, 'ok');
    assert.equal(retryRunning.events, 1);
    assert.equal(retryRunning.notifications, 0);
    // Not evaluated at 10:40; first evaluation is at 10:45. 10:40 failed v9
    // opened the new cycle; 10:45 running v10 is retry-not-verified-recovery.
    const t1045 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1045 });
    assert.equal(t1045.status, 'ok');
    assert.deepEqual(t1045.newCandidates, []);
    const tRisk = riskItem(t1045.projection, 'DEP-7');
    assert.equal(tRisk.signal.truth, 'true');
    assert.equal(tRisk.signal.reasonCode, 'retry-not-verified-recovery');
    assert.equal(tRisk.signal.lastKnown, null);
    assert.deepEqual(tRisk.signal.evidence.slice(-2), [EV_FAILED_9_RECOVERY, EV_RUNNING_10_RETRY]);
    assert.equal(tRisk.episode.episodeKey, EPISODE_T2);
    assert.equal(tRisk.episode.status, 'active');
    assert.equal(tRisk.episode.startedAt, fx.T.t1040Iso);
    assert.deepEqual(tRisk.episode.continuity, {
      status: 'verified', verifiedSince: fx.T.t1040Iso, interrupted: false, lastVerifiedAt: fx.T.t1045Iso
    });
    assert.equal(tRisk.episode.endedAt, null);
    assert.equal(tRisk.episode.endReason, null);
    assert.equal(tRisk.episode.noticeBarred, false);
    assert.equal(tRisk.attention.eligibility, 'deferred');
    // Continuity is anchored at the new cycle's first failure 10:40 (failed v9
    // opened the cycle; running v10 is a retry that does not reset the start):
    // 10:40 + 30m = 11:10 SGT.
    assert.equal(tRisk.attention.nextDueAt, fx.T.t1110Iso);
    assert.equal(tRisk.attention.reasonCode, 'awaiting-continuous-window');
    assert.deepEqual(t1045.projection.due.map(due => [due.episodeKey, due.dueAt, due.state, due.firedAt]), [
      [EPISODE_T2, fx.T.t1110Iso, 'scheduled', null]
    ]);
    assert.deepEqual(t1045.projection.notificationCandidates, []);
    assert.deepEqual(risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    const dueAfterOpen = risk.due({ subject: 'T' });
    assert.equal(dueAfterOpen.dues.length, 1);
    assert.equal(dueAfterOpen.dues[0].episodeKey, EPISODE_T2);
    assert.equal(dueAfterOpen.dues[0].dueAt, fx.T.t1110Iso);
    assert.equal(dueAfterOpen.dues[0].state, 'scheduled');
    const dueToken2 = dueAfterOpen.dues[0].dueToken;
    assert.match(dueToken2, uuidPattern);
    await assertQueryMatches(runtime, 'T', t1045.projection);
    const tHistory = risk.history({ subject: 'T' });
    assert.deepEqual(tHistory.episodes.map(episode => [episode.episodeSeq, episode.episodeKey, episode.status, episode.endedAt]), [
      [1, EPISODE_T, 'cleared', fx.T.t1020Iso],
      [2, EPISODE_T2, 'active', null]
    ]);
    assert.equal(tHistory.intents.length, 0);

    const a1045 = risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1045 });
    assert.equal(a1045.status, 'ok');
    assert.equal(a1045.newCandidates.length, 1);
    assert.equal(a1045.newCandidates[0].intentKey, INTENT_A2);
    assert.equal(a1045.newCandidates[0].status, 'pending');
    assert.equal(a1045.newCandidates[0].createdAt, fx.T.t1045Iso);
    assert.equal(a1045.newCandidates[0].reasonCode, 'immediate-failure');
    const aRisk = riskItem(a1045.projection, 'DEP-7');
    assert.equal(aRisk.signal.truth, 'true');
    assert.equal(aRisk.signal.reasonCode, 'retry-not-verified-recovery');
    assert.equal(aRisk.episode.episodeKey, EPISODE_A2);
    assert.equal(aRisk.episode.status, 'active');
    assert.equal(aRisk.episode.startedAt, fx.T.t1040Iso);
    assert.deepEqual(aRisk.episode.continuity, {
      status: 'verified', verifiedSince: fx.T.t1040Iso, interrupted: false, lastVerifiedAt: fx.T.t1045Iso
    });
    assert.equal(aRisk.attention.eligibility, 'eligible');
    assert.equal(aRisk.attention.trigger, 'immediate');
    assert.equal(aRisk.attention.nextDueAt, null);
    assert.equal(aRisk.attention.intent.status, 'pending');
    assert.equal(aRisk.attention.intent.intentKey, INTENT_A2);
    assert.deepEqual(a1045.projection.due, []);
    assert.deepEqual(a1045.projection.notificationCandidates.map(candidate => candidate.intentKey), [INTENT_A2]);
    await assertQueryMatches(runtime, 'A', a1045.projection);
    const aHistory = risk.history({ subject: 'A' });
    assert.deepEqual(aHistory.episodes.map(episode => [episode.episodeKey, episode.status, episode.endedAt]), [
      [EPISODE_A_7, 'cleared', fx.T.t1020Iso],
      [EPISODE_A2, 'active', null]
    ]);
    assert.equal(aHistory.intents.length, 1);
    assert.equal(aHistory.intents[0].episodeKey, EPISODE_A2);

    // Combination: clear -> new failed -> running -> later failed in the same
    // open cycle. It extends the same ep2, never restarts its window.
    const laterFailed = store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-5', digest: 'dep-d5', readUnit: fx.secondFailureInNewCycleRead()
    }));
    assert.equal(laterFailed.status, 'ok');
    assert.equal(laterFailed.events, 1);
    assert.equal(laterFailed.notifications, 1);
    const t1100 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1100 });
    assert.equal(t1100.status, 'ok');
    assert.deepEqual(t1100.newCandidates, []);
    const t1100Risk = riskItem(t1100.projection, 'DEP-7');
    assert.equal(t1100Risk.signal.truth, 'true');
    assert.equal(t1100Risk.signal.reasonCode, 'target-failed');
    assert.equal(t1100Risk.episode.episodeKey, EPISODE_T2);
    assert.equal(t1100Risk.episode.startedAt, fx.T.t1040Iso);
    assert.deepEqual(t1100Risk.episode.continuity, {
      status: 'verified', verifiedSince: fx.T.t1040Iso, interrupted: false, lastVerifiedAt: fx.T.t1100Iso
    });
    assert.equal(t1100Risk.attention.eligibility, 'deferred');
    assert.equal(t1100Risk.attention.nextDueAt, fx.T.t1110Iso);
    assert.deepEqual(t1100.projection.due.map(due => [due.episodeKey, due.dueAt, due.state]), [
      [EPISODE_T2, fx.T.t1110Iso, 'scheduled']
    ]);
    assert.equal(risk.due({ subject: 'T' }).dues[0].dueToken, dueToken2);
    const a1100 = risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1100 });
    assert.equal(a1100.status, 'ok');
    assert.deepEqual(a1100.newCandidates, []);
    assert.equal(riskItem(a1100.projection, 'DEP-7').episode.episodeKey, EPISODE_A2);
    assert.equal(riskItem(a1100.projection, 'DEP-7').attention.intent.status, 'pending');

    // 11:10 exact maturity: the still-open cycle's sustained window fires.
    const t1110 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1110, dueToken: dueToken2 });
    assert.equal(t1110.status, 'ok');
    assert.equal(t1110.newCandidates.length, 1);
    assert.equal(t1110.newCandidates[0].intentKey, INTENT_T2);
    assert.equal(t1110.newCandidates[0].status, 'pending');
    assert.equal(t1110.newCandidates[0].createdAt, fx.T.t1110Iso);
    assert.equal(t1110.newCandidates[0].reasonCode, 'sustained-window-matured');
    const tFinal = riskItem(t1110.projection, 'DEP-7');
    assert.equal(tFinal.episode.episodeKey, EPISODE_T2);
    assert.equal(tFinal.episode.startedAt, fx.T.t1040Iso);
    assert.deepEqual(tFinal.episode.continuity, {
      status: 'verified', verifiedSince: fx.T.t1040Iso, interrupted: false, lastVerifiedAt: fx.T.t1110Iso
    });
    assert.equal(tFinal.attention.eligibility, 'eligible');
    assert.equal(tFinal.attention.reasonCode, 'sustained-window-matured');
    assert.deepEqual(t1110.projection.due.map(due => [due.episodeKey, due.dueAt, due.state, due.firedAt]), [
      [EPISODE_T2, fx.T.t1110Iso, 'fired', fx.T.t1110Iso]
    ]);
    assert.deepEqual(t1110.projection.notificationCandidates.map(candidate => candidate.intentKey), [INTENT_T2]);
    await assertQueryMatches(runtime, 'T', t1110.projection);
    // 11:15 is merely continued active/mature, never a first maturity: no new
    // candidate, the same pending INTENT_T2, and the unique due stays fired@11:10.
    const t1115 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1115 });
    assert.equal(t1115.status, 'ok');
    assert.deepEqual(t1115.newCandidates, []);
    const tMature = riskItem(t1115.projection, 'DEP-7');
    assert.equal(tMature.episode.episodeKey, EPISODE_T2);
    assert.equal(tMature.episode.startedAt, fx.T.t1040Iso);
    assert.equal(tMature.episode.continuity.verifiedSince, fx.T.t1040Iso);
    assert.equal(tMature.attention.eligibility, 'eligible');
    assert.equal(tMature.attention.reasonCode, 'sustained-window-matured-candidate-pending');
    assert.equal(tMature.attention.intent.status, 'pending');
    assert.equal(tMature.attention.intent.intentKey, INTENT_T2);
    assert.equal(tMature.attention.intent.createdAt, fx.T.t1110Iso);
    assert.deepEqual(t1115.projection.due.map(due => [due.episodeKey, due.dueAt, due.state, due.firedAt]), [
      [EPISODE_T2, fx.T.t1110Iso, 'fired', fx.T.t1110Iso]
    ]);
    assert.deepEqual(t1115.projection.notificationCandidates.map(candidate => candidate.intentKey), [INTENT_T2]);
    assert.deepEqual(risk.candidates({ subject: 'T' }).candidates.map(candidate => candidate.intentKey), [INTENT_T2]);
    assert.equal(risk.history({ subject: 'T' }).intents.length, 1);
    assert.equal(risk.history({ subject: 'T' }).intents[0].intentKey, INTENT_T2);
    await assertQueryMatches(runtime, 'T', t1115.projection);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('#67 RE-06 S12: cleared then new failure observed while disconnected persists ep2 uncertain; reconnect restarts continuity at 10:50, due 11:20, and a later disconnect/reconnect restores pending without new due', async t => {
  const { runtime, store, risk } = await openWithTester(t);
  try {
    assert.equal(store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-1', digest: 'dep-d1', readUnit: fx.firstFailureRead()
    })).status, 'ok');
    assert.equal(store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-2', digest: 'dep-d2', readUnit: fx.recoveryRead()
    })).status, 'ok');
    // 10:20 evaluate both -> ep1 cleared at 10:20.
    const t1020 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1020 });
    const a1020 = risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1020 });
    assert.equal(t1020.status, 'ok');
    assert.equal(a1020.status, 'ok');
    assert.equal(riskItem(t1020.projection, 'DEP-7').episode.status, 'cleared');
    assert.equal(riskItem(a1020.projection, 'DEP-7').episode.status, 'cleared');
    assert.equal(riskItem(t1020.projection, 'DEP-7').episode.endedAt, fx.T.t1020Iso);
    assert.deepEqual(t1020.projection.due, []);
    assert.deepEqual(a1020.projection.notificationCandidates, []);
    // 10:40 a new failure opens a new cycle; 10:45 disconnect before evaluation.
    const failedAgain = store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-3', digest: 'dep-d3', readUnit: fx.newFailureAfterRecoveryRead()
    }));
    assert.equal(failedAgain.status, 'ok');
    assert.equal(failedAgain.events, 1);
    assert.equal(failedAgain.notifications, 1);
    assert.deepEqual(risk.setConnectivity({ connectivity: 'disconnected', at: fx.T.t1045 }), {
      status: 'ok', connectivity: 'disconnected', changedAt: fx.T.t1045Iso
    });
    const t1045 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1045 });
    assert.equal(t1045.status, 'ok');
    assert.deepEqual(t1045.newCandidates, []);
    const tPaused = riskItem(t1045.projection, 'DEP-7');
    assert.equal(tPaused.signal.truth, 'unknown');
    assert.equal(tPaused.signal.reasonCode, 'source-disconnected');
    assert.equal(tPaused.signal.coverage, 'partial');
    assert.deepEqual(tPaused.signal.lastKnown, { truth: 'true', evaluatedAt: fx.T.t1040Iso });
    assert.equal(tPaused.signal.evidence.at(-1).occurrenceKey, 'run:DEP-7:status:failed:v9');
    assert.equal(tPaused.signal.evidence.at(-1).status, 'failed');
    assert.equal(tPaused.signal.evidence.at(-1).priorStatus, 'succeeded');
    assert.equal(tPaused.episode.episodeKey, EPISODE_T2);
    assert.equal(tPaused.episode.status, 'uncertain');
    assert.equal(tPaused.episode.startedAt, fx.T.t1040Iso);
    assert.equal(tPaused.episode.endedAt, null);
    assert.equal(tPaused.episode.endReason, null);
    assert.deepEqual(tPaused.episode.continuity, {
      status: 'uncertain', verifiedSince: null, interrupted: true, lastVerifiedAt: fx.T.t1040Iso
    });
    assert.equal(tPaused.attention.eligibility, 'unknown');
    assert.equal(tPaused.attention.priority, 'attention');
    assert.equal(tPaused.attention.reasonCode, 'source-disconnected');
    assert.equal(tPaused.attention.nextDueAt, null);
    assert.equal(tPaused.attention.intent, null);
    assert.deepEqual(t1045.projection.due, []);
    assert.deepEqual(t1045.projection.notificationCandidates, []);
    assert.deepEqual(risk.due({ subject: 'T' }), { status: 'ok', dues: [] });
    assert.deepEqual(risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    const tHistoryPaused = risk.history({ subject: 'T' });
    assert.deepEqual(tHistoryPaused.episodes.map(episode => [episode.episodeKey, episode.status, episode.startedAt, episode.endedAt]), [
      [EPISODE_T, 'cleared', fx.T.t1000Iso, fx.T.t1020Iso],
      [EPISODE_T2, 'uncertain', fx.T.t1040Iso, null]
    ]);
    assert.equal(tHistoryPaused.dues.length, 0);
    assert.equal(tHistoryPaused.intents.length, 0);
    await assertQueryMatches(runtime, 'T', t1045.projection);

    const a1045 = risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1045 });
    assert.equal(a1045.status, 'ok');
    assert.deepEqual(a1045.newCandidates, []);
    const aPaused = riskItem(a1045.projection, 'DEP-7');
    assert.equal(aPaused.signal.truth, 'unknown');
    assert.equal(aPaused.signal.reasonCode, 'source-disconnected');
    assert.deepEqual(aPaused.signal.lastKnown, { truth: 'true', evaluatedAt: fx.T.t1040Iso });
    assert.equal(aPaused.episode.episodeKey, EPISODE_A2);
    assert.equal(aPaused.episode.status, 'uncertain');
    assert.equal(aPaused.episode.startedAt, fx.T.t1040Iso);
    assert.equal(aPaused.episode.endedAt, null);
    assert.equal(aPaused.episode.endReason, null);
    assert.deepEqual(aPaused.episode.continuity, {
      status: 'uncertain', verifiedSince: null, interrupted: true, lastVerifiedAt: fx.T.t1040Iso
    });
    assert.equal(aPaused.attention.eligibility, 'unknown');
    assert.equal(aPaused.attention.reasonCode, 'source-disconnected');
    assert.equal(aPaused.attention.nextDueAt, null);
    assert.equal(aPaused.attention.intent, null);
    assert.deepEqual(a1045.projection.due, []);
    assert.deepEqual(a1045.projection.notificationCandidates, []);
    assert.deepEqual(risk.candidates({ subject: 'A' }), { status: 'ok', candidates: [] });
    await assertQueryMatches(runtime, 'A', a1045.projection);

    // 10:50 reconnect: verified continuity starts at 10:50 (not 10:40), due
    // is 11:20; T must not have a candidate at 10:50. A's first verified
    // immediate candidate of ep2 is generated at 10:50.
    assert.deepEqual(risk.setConnectivity({ connectivity: 'connected', at: fx.T.t1050 }), {
      status: 'ok', connectivity: 'connected', changedAt: fx.T.t1050Iso
    });
    confirmFailure(store, fx.T.t1050, fx.newFailureAfterRecoveryRead().pages[0].items[0]);
    const t1050 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1050 });
    assert.equal(t1050.status, 'ok');
    assert.deepEqual(t1050.newCandidates, []);
    const tBack = riskItem(t1050.projection, 'DEP-7');
    assert.equal(tBack.signal.truth, 'true');
    assert.equal(tBack.signal.reasonCode, 'target-failed');
    assert.equal(tBack.episode.episodeKey, EPISODE_T2);
    assert.equal(tBack.episode.status, 'active');
    assert.equal(tBack.episode.startedAt, fx.T.t1040Iso);
    assert.deepEqual(tBack.episode.continuity, {
      status: 'verified', verifiedSince: fx.T.t1050Iso, interrupted: true, lastVerifiedAt: fx.T.t1050Iso
    });
    assert.equal(tBack.attention.eligibility, 'deferred');
    assert.equal(tBack.attention.reasonCode, 'awaiting-continuous-window');
    assert.equal(tBack.attention.nextDueAt, fx.T.t1120Iso);
    assert.deepEqual(t1050.projection.due.map(due => [due.episodeKey, due.dueAt, due.state, due.createdAt]), [
      [EPISODE_T2, fx.T.t1120Iso, 'scheduled', fx.T.t1050Iso]
    ]);
    assert.deepEqual(t1050.projection.notificationCandidates, []);
    assert.deepEqual(risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    const dueAt1050 = risk.due({ subject: 'T' });
    assert.equal(dueAt1050.dues.length, 1);
    assert.equal(dueAt1050.dues[0].dueAt, fx.T.t1120Iso);
    assert.equal(dueAt1050.dues[0].state, 'scheduled');
    const dueToken2 = dueAt1050.dues[0].dueToken;
    assert.match(dueToken2, uuidPattern);
    assert.equal(t1050.projection.due.some(due => due.dueAt === fx.T.t1110Iso || due.dueAt === fx.T.t1030Iso), false);
    await assertQueryMatches(runtime, 'T', t1050.projection);

    const a1050 = risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1050 });
    assert.equal(a1050.status, 'ok');
    assert.equal(a1050.newCandidates.length, 1);
    assert.equal(a1050.newCandidates[0].intentKey, INTENT_A2);
    assert.equal(a1050.newCandidates[0].status, 'pending');
    assert.equal(a1050.newCandidates[0].createdAt, fx.T.t1050Iso);
    const aBack = riskItem(a1050.projection, 'DEP-7');
    assert.equal(aBack.signal.truth, 'true');
    assert.equal(aBack.episode.episodeKey, EPISODE_A2);
    assert.equal(aBack.episode.startedAt, fx.T.t1040Iso);
    assert.deepEqual(aBack.episode.continuity, {
      status: 'verified', verifiedSince: fx.T.t1050Iso, interrupted: true, lastVerifiedAt: fx.T.t1050Iso
    });
    assert.equal(aBack.attention.eligibility, 'eligible');
    assert.equal(aBack.attention.intent.status, 'pending');
    await assertQueryMatches(runtime, 'A', a1050.projection);

    const t1110 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1110 });
    assert.equal(t1110.status, 'ok');
    assert.deepEqual(t1110.newCandidates, []);
    assert.equal(riskItem(t1110.projection, 'DEP-7').attention.eligibility, 'deferred');
    assert.equal(riskItem(t1110.projection, 'DEP-7').attention.nextDueAt, fx.T.t1120Iso);
    assert.equal(risk.due({ subject: 'T' }).dues[0].dueToken, dueToken2);

    const t1120 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1120, dueToken: dueToken2 });
    assert.equal(t1120.status, 'ok');
    assert.equal(t1120.newCandidates.length, 1);
    assert.equal(t1120.newCandidates[0].intentKey, INTENT_T2);
    assert.equal(t1120.newCandidates[0].createdAt, fx.T.t1120Iso);
    assert.equal(t1120.newCandidates[0].reasonCode, 'sustained-window-matured');
    const tMature = riskItem(t1120.projection, 'DEP-7');
    assert.equal(tMature.episode.episodeKey, EPISODE_T2);
    assert.equal(tMature.episode.startedAt, fx.T.t1040Iso);
    assert.equal(tMature.episode.continuity.verifiedSince, fx.T.t1050Iso);
    assert.equal(tMature.attention.eligibility, 'eligible');
    assert.deepEqual(t1120.projection.due.map(due => [due.dueAt, due.state, due.firedAt]), [
      [fx.T.t1120Iso, 'fired', fx.T.t1120Iso]
    ]);
    assert.deepEqual(t1120.projection.notificationCandidates.map(candidate => candidate.intentKey), [INTENT_T2]);
    assert.deepEqual(risk.candidates({ subject: 'T' }).candidates.map(candidate => candidate.intentKey), [INTENT_T2]);
    await assertQueryMatches(runtime, 'T', t1120.projection);

    // Combination: cleared -> new failed -> disconnect -> reconnect -> due ->
    // disconnect again. The pending candidate is restored with the same
    // intentKey at 11:30 after fresh verified reconnection; no new due is made.
    assert.deepEqual(risk.setConnectivity({ connectivity: 'disconnected', at: fx.T.t1125 }), {
      status: 'ok', connectivity: 'disconnected', changedAt: fx.T.t1125Iso
    });
    const t1125 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1125 });
    assert.equal(t1125.status, 'ok');
    assert.deepEqual(t1125.newCandidates, []);
    const pausedAgain = riskItem(t1125.projection, 'DEP-7');
    assert.equal(pausedAgain.signal.truth, 'unknown');
    assert.equal(pausedAgain.signal.reasonCode, 'source-disconnected');
    assert.deepEqual(pausedAgain.signal.lastKnown, { truth: 'true', evaluatedAt: fx.T.t1120Iso });
    assert.equal(pausedAgain.episode.episodeKey, EPISODE_T2);
    assert.equal(pausedAgain.episode.status, 'uncertain');
    assert.equal(pausedAgain.episode.startedAt, fx.T.t1040Iso);
    assert.equal(pausedAgain.episode.endedAt, null);
    assert.deepEqual(pausedAgain.episode.continuity, {
      status: 'uncertain', verifiedSince: null, interrupted: true, lastVerifiedAt: fx.T.t1120Iso
    });
    assert.equal(pausedAgain.attention.eligibility, 'unknown');
    assert.equal(pausedAgain.attention.nextDueAt, null);
    assert.equal(pausedAgain.attention.intent.status, 'cancelled');
    assert.equal(pausedAgain.attention.intent.cancelReason, 'continuity-uncertain');
    assert.equal(pausedAgain.attention.intent.cancelledAt, fx.T.t1125Iso);
    assert.equal(pausedAgain.attention.intent.acceptedAt, null);
    assert.deepEqual(t1125.projection.due.map(due => [due.dueAt, due.state, due.firedAt]), [
      [fx.T.t1120Iso, 'fired', fx.T.t1120Iso]
    ]);
    assert.deepEqual(t1125.projection.notificationCandidates, []);
    assert.deepEqual(risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });

    assert.deepEqual(risk.setConnectivity({ connectivity: 'connected', at: fx.T.t1130 }), {
      status: 'ok', connectivity: 'connected', changedAt: fx.T.t1130Iso
    });
    confirmFailure(store, fx.T.t1130, fx.newFailureAfterRecoveryRead().pages[0].items[0]);
    const t1130 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1130 });
    assert.equal(t1130.status, 'ok');
    assert.equal(t1130.newCandidates.length, 1);
    const restored = t1130.newCandidates[0];
    assert.deepEqual(restored, {
      intentKey: INTENT_T2, targetId: 'DEP-7', episodeKey: EPISODE_T2,
      status: 'pending', trigger: 'sustained', priority: 'attention',
      profileId: 'req050-profile-t-tester', profileVersion: 1,
      reasonCode: 'sustained-window-matured', attemptCount: 0,
      createdAt: fx.T.t1120Iso, updatedAt: fx.T.t1130Iso,
      acceptedAt: null, cancelledAt: null, cancelReason: null
    });
    const backAgain = riskItem(t1130.projection, 'DEP-7');
    assert.equal(backAgain.signal.truth, 'true');
    assert.equal(backAgain.episode.episodeKey, EPISODE_T2);
    assert.equal(backAgain.episode.status, 'active');
    assert.equal(backAgain.episode.startedAt, fx.T.t1040Iso);
    assert.deepEqual(backAgain.episode.continuity, {
      status: 'verified', verifiedSince: fx.T.t1130Iso, interrupted: true, lastVerifiedAt: fx.T.t1130Iso
    });
    assert.equal(backAgain.attention.eligibility, 'eligible');
    assert.equal(backAgain.attention.reasonCode, 'sustained-window-matured-candidate-restored');
    assert.equal(backAgain.attention.nextDueAt, null);
    assert.equal(backAgain.attention.intent.status, 'pending');
    assert.equal(backAgain.attention.intent.intentKey, INTENT_T2);
    assert.deepEqual(t1130.projection.due.map(due => [due.dueAt, due.state, due.firedAt]), [
      [fx.T.t1120Iso, 'fired', fx.T.t1120Iso]
    ]);
    assert.deepEqual(t1130.projection.notificationCandidates, [restored]);
    assert.deepEqual(risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [restored] });
    assert.equal(risk.history({ subject: 'T' }).dues.length, 1);
    assert.equal(risk.history({ subject: 'T' }).intents.length, 1);
    await assertQueryMatches(runtime, 'T', t1130.projection);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('#67 RE-07 S3b: stale basis hides pending intent and facade candidates; evaluation under new basis cancels old pending, fresh baseline restores same intentKey; accepted history remains in RE-04 path', async t => {
  const { runtime, store, risk, path } = await openWithTester(t);
  try {
    assert.equal(store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-1', digest: 'dep-d1', readUnit: fx.firstFailureRead()
    })).status, 'ok');
    const a1000 = risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1000 });
    assert.equal(a1000.status, 'ok');
    assert.equal(risk.accept({ subject: 'A', intentKey: INTENT_A_7, at: fx.T.t1000 }).status, 'ok');
    assert.equal(risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1000 }).status, 'ok');
    const dueToken1 = risk.due({ subject: 'T' }).dues[0].dueToken;
    const t1030 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1030, dueToken: dueToken1 });
    assert.equal(t1030.status, 'ok');
    assert.equal(t1030.newCandidates.length, 1);
    assert.equal(t1030.newCandidates[0].status, 'pending');
    assert.equal(t1030.newCandidates[0].intentKey, INTENT_T);
    assert.deepEqual(risk.candidates({ subject: 'T' }).candidates.map(candidate => candidate.intentKey), [INTENT_T]);

    // 10:35 A (the initiator) loses its deployments grant. T still has both
    // grants, but the shared partition moved to generation 3 / unknown.
    assert.deepEqual(store.revoke({ subject: 'A', source: 'deployments', at: fx.T.t1035 }), { status: 'ok' });
    const checkpointT = store.checkpoint({ subject: 'T', source: 'deployments' });
    assert.equal(checkpointT.status, 'ok');
    assert.equal(checkpointT.generation, 3);
    assert.equal(checkpointT.coverage, 'unknown');
    assert.equal(checkpointT.cursor, 'dep-c0:g3');
    assert.deepEqual(await runtime.openView('A').query(riskQuery), unavailable);
    // T is still authorized; raw personal state still has old gen2 pending row.
    assert.deepEqual(dbRows(path,
      "SELECT subject, deployment_generation, deployment_access_epoch, basis_coverage FROM risk_subject_state WHERE subject = 'T'"),
      [['T', 2, 'req050:deployments:g2', 'partial']]);
    assert.deepEqual(dbRows(path, "SELECT status, cancel_reason, accepted_at FROM risk_intent WHERE subject = 'T'"),
      [['pending', null, null]]);
    const fenced = await runtime.openView('T').query(riskQuery);
    assert.equal(fenced.status, 'ok');
    assert.deepEqual(fenced.basis, {
      sourceGeneration: 2, accessEpoch: 'req050:deployments:g2', coverage: 'unknown', stale: true
    });
    const fencedRisk = riskItem(fenced, 'DEP-7');
    assert.equal(fencedRisk.signal.truth, 'unknown');
    assert.equal(fencedRisk.signal.reasonCode, 'basis-fenced-re-evaluation-required');
    assert.equal(fencedRisk.signal.coverage, 'unknown');
    assert.deepEqual(fencedRisk.signal.limitations, ['source-unknown']);
    assert.deepEqual(fencedRisk.signal.lastKnown, { truth: 'true', evaluatedAt: fx.T.t1030Iso });
    assert.equal(fencedRisk.episode.episodeKey, EPISODE_T);
    assert.equal(fencedRisk.episode.status, 'uncertain');
    assert.equal(fencedRisk.episode.endedAt, null);
    assert.equal(fencedRisk.attention.eligibility, 'unknown');
    assert.equal(fencedRisk.attention.priority, 'attention');
    assert.equal(fencedRisk.attention.reasonCode, 'basis-fenced-re-evaluation-required');
    assert.equal(fencedRisk.attention.nextDueAt, null);
    // Pending is hidden from both stale projection and trusted candidates.
    assert.equal(fencedRisk.attention.intent, null);
    assert.deepEqual(fenced.notificationCandidates, []);
    assert.deepEqual(await runtime.openView('T').query(riskQuery), fenced);
    assert.deepEqual(risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    // Fired due is non-executable history; it stays visible (no scheduled due exists).
    assert.deepEqual(fenced.due.map(due => [due.dueAt, due.state, due.firedAt]), [
      [fx.T.t1030Iso, 'fired', fx.T.t1030Iso]
    ]);
    assert.deepEqual(risk.due({ subject: 'T' }).dues.map(due => [due.dueAt, due.state, due.firedAt]), [
      [fx.T.t1030Iso, 'fired', fx.T.t1030Iso]
    ]);
    // Raw audit remains the old committed state; facade/projection did not mutate it.
    assert.deepEqual(dbRows(path, "SELECT status, cancel_reason FROM risk_intent WHERE subject = 'T'"), [['pending', null]]);
    assert.deepEqual(dbRows(path, "SELECT state, fired_at FROM risk_due WHERE subject = 'T'"), [['fired', fx.T.t1030Iso]]);

    // Explicit evaluation under the new basis commits unknown and cancels the
    // old pending intent (not deliverable under lost proof).
    const t1035 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1035 });
    assert.equal(t1035.status, 'ok');
    assert.deepEqual(t1035.newCandidates, []);
    assert.deepEqual(t1035.projection.basis, {
      sourceGeneration: 3, accessEpoch: 'req050:deployments:g3', coverage: 'unknown', stale: false
    });
    const afterEval = riskItem(t1035.projection, 'DEP-7');
    assert.equal(afterEval.signal.truth, 'unknown');
    assert.equal(afterEval.signal.reasonCode, 'deployment-coverage-unknown');
    assert.deepEqual(afterEval.signal.lastKnown, { truth: 'true', evaluatedAt: fx.T.t1030Iso });
    assert.equal(afterEval.episode.status, 'uncertain');
    assert.equal(afterEval.episode.startedAt, fx.T.t1000Iso);
    assert.equal(afterEval.attention.eligibility, 'unknown');
    assert.equal(afterEval.attention.reasonCode, 'deployment-coverage-unknown');
    assert.equal(afterEval.attention.nextDueAt, null);
    assert.equal(afterEval.attention.intent.status, 'cancelled');
    assert.equal(afterEval.attention.intent.cancelReason, 'continuity-uncertain');
    assert.equal(afterEval.attention.intent.cancelledAt, fx.T.t1035Iso);
    assert.equal(afterEval.attention.intent.acceptedAt, null);
    assert.deepEqual(t1035.projection.due.map(due => [due.dueAt, due.state, due.firedAt]), [
      [fx.T.t1030Iso, 'fired', fx.T.t1030Iso]
    ]);
    assert.deepEqual(t1035.projection.notificationCandidates, []);
    assert.deepEqual(risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    assert.deepEqual(dbRows(path, "SELECT status, cancel_reason, cancelled_at, accepted_at FROM risk_intent WHERE subject = 'T'"),
      [['cancelled', 'continuity-uncertain', fx.T.t1035Iso, null]]);
    await assertQueryMatches(runtime, 'T', t1035.projection);

    // Fresh gen3 baseline restores coverage partial; 10:45 evaluation
    // reactivates the same pending intentKey (restored, not a new prompt id).
    const baseline = store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      subject: 'T', command: 'dep-reauth', digest: 'dep-reauth-d', generation: 3,
      expectedCursor: 'dep-c0:g3', readUnit: fx.freshBaselineRead()
    }));
    assert.equal(baseline.status, 'ok');
    assert.equal(baseline.events, 0);
    assert.equal(baseline.notifications, 0);
    const t1045 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1045 });
    assert.equal(t1045.status, 'ok');
    assert.equal(t1045.newCandidates.length, 1);
    const restored = t1045.newCandidates[0];
    assert.deepEqual(restored, {
      intentKey: INTENT_T, targetId: 'DEP-7', episodeKey: EPISODE_T,
      status: 'pending', trigger: 'sustained', priority: 'attention',
      profileId: 'req050-profile-t-tester', profileVersion: 1,
      reasonCode: 'sustained-window-matured', attemptCount: 0,
      createdAt: fx.T.t1030Iso, updatedAt: fx.T.t1045Iso,
      acceptedAt: null, cancelledAt: null, cancelReason: null
    });
    assert.deepEqual(t1045.projection.basis, {
      sourceGeneration: 3, accessEpoch: 'req050:deployments:g3', coverage: 'partial', stale: false
    });
    const restoredRisk = riskItem(t1045.projection, 'DEP-7');
    assert.equal(restoredRisk.signal.truth, 'true');
    assert.equal(restoredRisk.signal.reasonCode, 'target-failed');
    assert.equal(restoredRisk.episode.episodeKey, EPISODE_T);
    assert.equal(restoredRisk.episode.status, 'active');
    assert.equal(restoredRisk.episode.startedAt, fx.T.t1000Iso);
    assert.deepEqual(restoredRisk.episode.continuity, {
      status: 'verified', verifiedSince: fx.T.t1045Iso, interrupted: true, lastVerifiedAt: fx.T.t1045Iso
    });
    assert.equal(restoredRisk.attention.eligibility, 'eligible');
    assert.equal(restoredRisk.attention.reasonCode, 'sustained-window-matured-candidate-restored');
    assert.equal(restoredRisk.attention.reasonCode.includes('notice-cancelled'), false);
    assert.equal(restoredRisk.attention.nextDueAt, null);
    assert.equal(restoredRisk.attention.intent.status, 'pending');
    assert.equal(restoredRisk.attention.intent.intentKey, INTENT_T);
    assert.deepEqual(t1045.projection.due.map(due => [due.dueAt, due.state, due.firedAt]), [
      [fx.T.t1030Iso, 'fired', fx.T.t1030Iso]
    ]);
    assert.deepEqual(t1045.projection.notificationCandidates, [restored]);
    assert.deepEqual(risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [restored] });
    assert.equal(risk.history({ subject: 'T' }).intents.length, 1);
    assert.equal(risk.history({ subject: 'T' }).dues.length, 1);
    await assertQueryMatches(runtime, 'T', t1045.projection);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('#67 RE-07 stale scheduled due is hidden/non-executable and old token returns stale-due basis-changed without writes; fresh baseline schedules a new due', async t => {
  const { runtime, store, risk, path } = await openWithTester(t);
  try {
    assert.equal(store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-1', digest: 'dep-d1', readUnit: fx.firstFailureRead()
    })).status, 'ok');
    assert.equal(risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1000 }).status, 'ok');
    const dueToken1 = risk.due({ subject: 'T' }).dues[0].dueToken;
    assert.equal(risk.due({ subject: 'T' }).dues[0].state, 'scheduled');
    assert.deepEqual(dbRows(path, "SELECT state, fired_at FROM risk_due WHERE subject = 'T'"), [['scheduled', null]]);
    const stateBefore = dbRows(path, 'SELECT last_evaluated_at_ms, revision, deployment_generation, deployment_access_epoch, basis_coverage FROM risk_subject_state WHERE subject = ?', 'T');

    // 10:05 A revokes deployments; T stays authorized, partition gen3/unknown.
    assert.deepEqual(store.revoke({ subject: 'A', source: 'deployments', at: fx.T.t1005 }), { status: 'ok' });
    assert.equal(store.checkpoint({ subject: 'T', source: 'deployments' }).generation, 3);
    assert.equal(store.checkpoint({ subject: 'T', source: 'deployments' }).coverage, 'unknown');
    const stale = await runtime.openView('T').query(riskQuery);
    assert.equal(stale.status, 'ok');
    assert.deepEqual(stale.basis, {
      sourceGeneration: 2, accessEpoch: 'req050:deployments:g2', coverage: 'unknown', stale: true
    });
    const staleRisk = riskItem(stale, 'DEP-7');
    assert.equal(staleRisk.signal.truth, 'unknown');
    assert.equal(staleRisk.signal.reasonCode, 'basis-fenced-re-evaluation-required');
    assert.deepEqual(staleRisk.signal.lastKnown, { truth: 'true', evaluatedAt: fx.T.t1000Iso });
    assert.equal(staleRisk.attention.eligibility, 'unknown');
    assert.equal(staleRisk.attention.nextDueAt, null);
    // Scheduled due from the old basis is not shown as current/executable.
    assert.deepEqual(stale.due, []);
    assert.deepEqual(risk.due({ subject: 'T' }), { status: 'ok', dues: [] });
    assert.equal(risk.due({ subject: 'T' }).dues.some(due => due.state === 'scheduled'), false);
    assert.deepEqual(risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    // Raw audit still holds the old scheduled row/token.
    assert.deepEqual(risk.history({ subject: 'T' }).dues.map(due => [due.state, due.dueToken]), [['scheduled', dueToken1]]);
    // Old timer under stale basis is rejected without any write/rotation.
    assert.deepEqual(risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1030, dueToken: dueToken1 }),
      { status: 'stale-due', reason: 'basis-changed' });
    assert.deepEqual(dbRows(path, "SELECT state, fired_at, version, due_token FROM risk_due WHERE subject = 'T'"),
      [['scheduled', null, 1, dueToken1]]);
    assert.deepEqual(dbRows(path, "SELECT count(*) FROM risk_intent WHERE subject = 'T'")[0][0], 0);
    assert.deepEqual(dbRows(path, 'SELECT last_evaluated_at_ms, revision, deployment_generation, deployment_access_epoch, basis_coverage FROM risk_subject_state WHERE subject = ?', 'T'), stateBefore);

    // Explicit evaluation under gen3/unknown cancels the scheduled due.
    const t1035 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1035 });
    assert.equal(t1035.status, 'ok');
    assert.deepEqual(t1035.newCandidates, []);
    assert.equal(riskItem(t1035.projection, 'DEP-7').signal.truth, 'unknown');
    assert.equal(riskItem(t1035.projection, 'DEP-7').attention.eligibility, 'unknown');
    assert.deepEqual(t1035.projection.due.map(due => [due.dueAt, due.state, due.cancelReason, due.firedAt]), [
      [fx.T.t1030Iso, 'cancelled', 'continuity-uncertain', null]
    ]);
    assert.deepEqual(risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    assert.deepEqual(dbRows(path, "SELECT state, cancel_reason, fired_at FROM risk_due WHERE subject = 'T'"),
      [['cancelled', 'continuity-uncertain', null]]);

    // Fresh gen3 baseline + evaluation: new continuity anchor 10:45, new due
    // 11:15 (10:45 + 30m); no old 10:30 due is revived.
    assert.equal(store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      subject: 'T', command: 'dep-reauth', digest: 'dep-reauth-d', generation: 3,
      expectedCursor: 'dep-c0:g3', readUnit: fx.freshBaselineRead()
    })).status, 'ok');
    const t1045 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1045 });
    assert.equal(t1045.status, 'ok');
    assert.deepEqual(t1045.newCandidates, []);
    const freshRisk = riskItem(t1045.projection, 'DEP-7');
    assert.equal(freshRisk.signal.truth, 'true');
    assert.equal(freshRisk.episode.startedAt, fx.T.t1000Iso);
    assert.deepEqual(freshRisk.episode.continuity, {
      status: 'verified', verifiedSince: fx.T.t1045Iso, interrupted: true, lastVerifiedAt: fx.T.t1045Iso
    });
    assert.equal(freshRisk.attention.eligibility, 'deferred');
    assert.equal(freshRisk.attention.nextDueAt, fx.T.t1115Iso);
    assert.deepEqual(t1045.projection.due.map(due => [due.dueAt, due.state, due.cancelReason, due.firedAt]), [
      [fx.T.t1030Iso, 'cancelled', 'continuity-uncertain', null],
      [fx.T.t1115Iso, 'scheduled', null, null]
    ]);
    const freshDue = risk.due({ subject: 'T' });
    assert.equal(freshDue.dues.length, 2);
    const activeDue = freshDue.dues.find(due => due.state === 'scheduled');
    assert.ok(activeDue);
    assert.notEqual(activeDue.dueToken, dueToken1);
    assert.equal(activeDue.dueAt, fx.T.t1115Iso);
    assert.deepEqual(risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    await assertQueryMatches(runtime, 'T', t1045.projection);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('#67 RE-07 stale claimed intent is hidden from stale projection/facade, cancelled with a distinct reason under new basis, never auto-restored, and produces no eligible-without-candidate state', async t => {
  const { runtime, store, risk, path } = await openWithTester(t);
  try {
    assert.equal(store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-1', digest: 'dep-d1', readUnit: fx.firstFailureRead()
    })).status, 'ok');
    // A's immediate event exists; revoke A at 10:35 after T's pending/claimed test data.
    assert.equal(risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1000 }).status, 'ok');
    assert.equal(risk.accept({ subject: 'A', intentKey: INTENT_A_7, at: fx.T.t1000 }).status, 'ok');
    assert.equal(risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1000 }).status, 'ok');
    const dueToken = risk.due({ subject: 'T' }).dues[0].dueToken;
    const t1030 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1030, dueToken });
    assert.equal(t1030.status, 'ok');
    assert.equal(t1030.newCandidates.length, 1);
    const claimed = risk.claim({ subject: 'T', intentKey: INTENT_T, at: fx.T.t1030 });
    assert.equal(claimed.status, 'ok');
    assert.equal(claimed.intent.status, 'claimed');
    assert.equal(claimed.intent.attemptCount, 1);
    assert.deepEqual(risk.candidates({ subject: 'T' }).candidates.map(candidate => [candidate.intentKey, candidate.status]), [
      [INTENT_T, 'claimed']
    ]);

    // 10:35 A loses deployments; T still authorized, stale basis.
    assert.deepEqual(store.revoke({ subject: 'A', source: 'deployments', at: fx.T.t1035 }), { status: 'ok' });
    // Accepted history of the other still-authorized subject path is covered by
    // RE-04; here A is unauthorized and T's claimed intent is not current.
    assert.deepEqual(await runtime.openView('A').query(riskQuery), unavailable);
    const stale = await runtime.openView('T').query(riskQuery);
    assert.equal(stale.status, 'ok');
    assert.deepEqual(stale.basis, {
      sourceGeneration: 2, accessEpoch: 'req050:deployments:g2', coverage: 'unknown', stale: true
    });
    const staleRisk = riskItem(stale, 'DEP-7');
    assert.equal(staleRisk.signal.truth, 'unknown');
    assert.equal(staleRisk.attention.eligibility, 'unknown');
    assert.equal(staleRisk.attention.intent, null);
    assert.equal(staleRisk.attention.nextDueAt, null);
    assert.deepEqual(stale.notificationCandidates, []);
    assert.deepEqual(stale.due.map(due => [due.dueAt, due.state, due.firedAt]), [
      [fx.T.t1030Iso, 'fired', fx.T.t1030Iso]
    ]);
    assert.deepEqual(risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    assert.deepEqual(risk.due({ subject: 'T' }).dues.map(due => [due.state, due.firedAt]), [['fired', fx.T.t1030Iso]]);
    assert.deepEqual(dbRows(path, "SELECT status, attempt_count, accepted_at FROM risk_intent WHERE subject = 'T'"),
      [['claimed', 1, null]]);

    // Evaluate under gen3/unknown: claimed is cancelled distinctly, never restored.
    const t1035 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1035 });
    assert.equal(t1035.status, 'ok');
    assert.deepEqual(t1035.newCandidates, []);
    const afterEval = riskItem(t1035.projection, 'DEP-7');
    assert.equal(afterEval.signal.truth, 'unknown');
    assert.equal(afterEval.signal.reasonCode, 'deployment-coverage-unknown');
    assert.equal(afterEval.attention.eligibility, 'unknown');
    assert.equal(afterEval.attention.reasonCode, 'deployment-coverage-unknown');
    assert.equal(afterEval.attention.intent.status, 'cancelled');
    assert.equal(afterEval.attention.intent.cancelReason, 'continuity-uncertain-claimed');
    assert.equal(afterEval.attention.intent.cancelledAt, fx.T.t1035Iso);
    assert.equal(afterEval.attention.intent.acceptedAt, null);
    assert.equal(afterEval.attention.intent.attemptCount, 1);
    assert.deepEqual(t1035.projection.notificationCandidates, []);
    assert.deepEqual(risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    assert.deepEqual(dbRows(path, "SELECT status, cancel_reason, attempt_count, accepted_at FROM risk_intent WHERE subject = 'T'"),
      [['cancelled', 'continuity-uncertain-claimed', 1, null]]);

    // Fresh baseline and reconnect: static truth is true again, but the
    // previously claimed delivery is uncertain and must not be reissued as a
    // fresh eligible prompt without an executable candidate.
    assert.equal(store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      subject: 'T', command: 'dep-reauth', digest: 'dep-reauth-d', generation: 3,
      expectedCursor: 'dep-c0:g3', readUnit: fx.freshBaselineRead()
    })).status, 'ok');
    const t1045 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1045 });
    assert.equal(t1045.status, 'ok');
    assert.deepEqual(t1045.newCandidates, []);
    const finalRisk = riskItem(t1045.projection, 'DEP-7');
    assert.equal(finalRisk.signal.truth, 'true');
    assert.equal(finalRisk.signal.reasonCode, 'target-failed');
    assert.equal(finalRisk.episode.episodeKey, EPISODE_T);
    assert.equal(finalRisk.episode.status, 'active');
    assert.equal(finalRisk.episode.startedAt, fx.T.t1000Iso);
    assert.equal(finalRisk.attention.eligibility, 'suppressed');
    assert.equal(finalRisk.attention.priority, 'none');
    assert.equal(finalRisk.attention.reasonCode, 'claimed-delivery-uncertain-no-replay');
    assert.equal(finalRisk.attention.nextDueAt, null);
    assert.equal(finalRisk.attention.intent.status, 'cancelled');
    assert.equal(finalRisk.attention.intent.cancelReason, 'continuity-uncertain-claimed');
    assert.equal(finalRisk.attention.intent.acceptedAt, null);
    assert.deepEqual(t1045.projection.due.map(due => [due.dueAt, due.state, due.firedAt]), [
      [fx.T.t1030Iso, 'fired', fx.T.t1030Iso]
    ]);
    assert.deepEqual(t1045.projection.notificationCandidates, []);
    assert.deepEqual(risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    const t1110 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1110 });
    assert.equal(t1110.status, 'ok');
    assert.deepEqual(t1110.newCandidates, []);
    assert.equal(riskItem(t1110.projection, 'DEP-7').attention.eligibility, 'suppressed');
    assert.equal(riskItem(t1110.projection, 'DEP-7').attention.reasonCode, 'claimed-delivery-uncertain-no-replay');
    assert.equal(riskItem(t1110.projection, 'DEP-7').attention.intent.status, 'cancelled');
    assert.deepEqual(risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    assert.equal(risk.history({ subject: 'T' }).intents.length, 1);
    assert.equal(risk.history({ subject: 'T' }).intents[0].status, 'cancelled');
    assert.equal(risk.history({ subject: 'T' }).intents[0].cancelReason, 'continuity-uncertain-claimed');
    await assertQueryMatches(runtime, 'T', t1110.projection);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('#67 RE-08 S13: first evaluation at 10:05 running retry over the 10:00 failed cycle anchors continuity at first failure 10:00; T due matures at 10:30, not 10:35', async t => {
  const { runtime, store, risk } = await openWithTester(t);
  try {
    assert.equal(store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-1', digest: 'dep-d1', readUnit: fx.firstFailureRead()
    })).status, 'ok');
    const retryRunning = store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-2', digest: 'dep-d2', readUnit: fx.retryRunningRead()
    }));
    assert.equal(retryRunning.status, 'ok');
    assert.equal(retryRunning.events, 2);
    assert.equal(retryRunning.notifications, 0);
    // 10:00 was NOT evaluated. First evaluation is at 10:05: failed v7@10:00
    // already opened the cycle; running v8@10:05 is a retry in the same cycle.
    const t1005 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1005 });
    assert.equal(t1005.status, 'ok');
    assert.deepEqual(t1005.newCandidates, []);
    const tRisk = riskItem(t1005.projection, 'DEP-7');
    assert.equal(tRisk.signal.truth, 'true');
    assert.equal(tRisk.signal.reasonCode, 'retry-not-verified-recovery');
    assert.equal(tRisk.signal.lastKnown, null);
    assert.deepEqual(tRisk.signal.evidence.slice(-1), [EV_RUNNING_8]);
    assert.equal(tRisk.episode.episodeKey, EPISODE_T);
    assert.equal(tRisk.episode.status, 'active');
    assert.equal(tRisk.episode.startedAt, fx.T.t1000Iso);
    assert.deepEqual(tRisk.episode.continuity, {
      status: 'verified', verifiedSince: fx.T.t1000Iso, interrupted: false, lastVerifiedAt: fx.T.t1005Iso
    });
    assert.equal(tRisk.episode.endedAt, null);
    assert.equal(tRisk.episode.endReason, null);
    assert.equal(tRisk.attention.eligibility, 'deferred');
    assert.equal(tRisk.attention.reasonCode, 'awaiting-continuous-window');
    assert.equal(tRisk.attention.nextDueAt, fx.T.t1030Iso);
    assert.deepEqual(t1005.projection.due.map(due => [due.episodeKey, due.dueAt, due.state, due.createdAt]), [
      [EPISODE_T, fx.T.t1030Iso, 'scheduled', fx.T.t1005Iso]
    ]);
    assert.deepEqual(t1005.projection.notificationCandidates, []);
    assert.deepEqual(risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    const dueT = risk.due({ subject: 'T' });
    assert.equal(dueT.dues.length, 1);
    assert.equal(dueT.dues[0].dueAt, fx.T.t1030Iso);
    assert.equal(dueT.dues[0].state, 'scheduled');
    const dueToken = dueT.dues[0].dueToken;
    assert.match(dueToken, uuidPattern);
    await assertQueryMatches(runtime, 'T', t1005.projection);

    const a1005 = risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1005 });
    assert.equal(a1005.status, 'ok');
    assert.equal(a1005.newCandidates.length, 1);
    assert.equal(a1005.newCandidates[0].intentKey, INTENT_A_7);
    assert.equal(a1005.newCandidates[0].status, 'pending');
    assert.equal(a1005.newCandidates[0].createdAt, fx.T.t1005Iso);
    assert.equal(a1005.newCandidates[0].reasonCode, 'immediate-failure');
    const aRisk = riskItem(a1005.projection, 'DEP-7');
    assert.equal(aRisk.signal.truth, 'true');
    assert.equal(aRisk.signal.reasonCode, 'retry-not-verified-recovery');
    assert.equal(aRisk.episode.episodeKey, EPISODE_A_7);
    assert.equal(aRisk.episode.status, 'active');
    assert.equal(aRisk.episode.startedAt, fx.T.t1000Iso);
    assert.deepEqual(aRisk.episode.continuity, {
      status: 'verified', verifiedSince: fx.T.t1000Iso, interrupted: false, lastVerifiedAt: fx.T.t1005Iso
    });
    assert.equal(aRisk.attention.eligibility, 'eligible');
    assert.equal(aRisk.attention.trigger, 'immediate');
    assert.equal(aRisk.attention.nextDueAt, null);
    assert.equal(aRisk.attention.intent.status, 'pending');
    assert.deepEqual(a1005.projection.due, []);
    assert.deepEqual(a1005.projection.notificationCandidates.map(candidate => candidate.intentKey), [INTENT_A_7]);
    await assertQueryMatches(runtime, 'A', a1005.projection);

    // 10:30 must mature at the original 10:00-anchored window, not drift to 10:35.
    const t1030 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1030, dueToken });
    assert.equal(t1030.status, 'ok');
    assert.equal(t1030.newCandidates.length, 1);
    assert.equal(t1030.newCandidates[0].intentKey, INTENT_T);
    assert.equal(t1030.newCandidates[0].status, 'pending');
    assert.equal(t1030.newCandidates[0].createdAt, fx.T.t1030Iso);
    assert.equal(t1030.newCandidates[0].reasonCode, 'sustained-window-matured');
    const tMature = riskItem(t1030.projection, 'DEP-7');
    assert.equal(tMature.episode.episodeKey, EPISODE_T);
    assert.equal(tMature.episode.startedAt, fx.T.t1000Iso);
    assert.deepEqual(tMature.episode.continuity, {
      status: 'verified', verifiedSince: fx.T.t1000Iso, interrupted: false, lastVerifiedAt: fx.T.t1030Iso
    });
    assert.equal(tMature.attention.eligibility, 'eligible');
    assert.equal(tMature.attention.reasonCode, 'sustained-window-matured');
    assert.equal(tMature.attention.nextDueAt, null);
    assert.deepEqual(t1030.projection.due.map(due => [due.episodeKey, due.dueAt, due.state, due.firedAt]), [
      [EPISODE_T, fx.T.t1030Iso, 'fired', fx.T.t1030Iso]
    ]);
    assert.deepEqual(t1030.projection.notificationCandidates.map(candidate => candidate.intentKey), [INTENT_T]);
    assert.deepEqual(risk.candidates({ subject: 'T' }).candidates.map(candidate => candidate.intentKey), [INTENT_T]);
    await assertQueryMatches(runtime, 'T', t1030.projection);
    // 10:35 is not the first maturity: still one pending candidate, no new one.
    const t1035 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1035 });
    assert.equal(t1035.status, 'ok');
    assert.deepEqual(t1035.newCandidates, []);
    assert.equal(risk.candidates({ subject: 'T' }).candidates.length, 1);
    assert.equal(risk.history({ subject: 'T' }).intents.length, 1);
    assert.deepEqual(t1035.projection.due.map(due => [due.dueAt, due.state, due.firedAt]), [
      [fx.T.t1030Iso, 'fired', fx.T.t1030Iso]
    ]);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('#67 RE-08 S14: prior active cycle cleared without evaluation then new failed+running anchors ep2 at 10:40; old due cancelled, new due matures at 11:10', async t => {
  const { runtime, store, risk } = await openWithTester(t);
  try {
    assert.equal(store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-1', digest: 'dep-d1', readUnit: fx.firstFailureRead()
    })).status, 'ok');
    // 10:00 evaluated for both: T active ep1 with due, A ep1 pending candidate.
    const t1000 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1000 });
    const a1000 = risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1000 });
    assert.equal(t1000.status, 'ok');
    assert.equal(a1000.status, 'ok');
    assert.equal(t1000.newCandidates.length, 0);
    assert.equal(a1000.newCandidates.length, 1);
    assert.equal(a1000.newCandidates[0].intentKey, INTENT_A_7);
    const dueToken1 = risk.due({ subject: 'T' }).dues[0].dueToken;
    assert.equal(risk.due({ subject: 'T' }).dues[0].state, 'scheduled');
    // 10:20 recovery is NOT evaluated; 10:40 new failed v9 and 10:45 running v10
    // are committed before the next evaluation at 10:45.
    assert.equal(store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-2', digest: 'dep-d2', readUnit: fx.recoveryRead()
    })).events, 2);
    const newFailed = store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-3', digest: 'dep-d3', readUnit: fx.newFailureAfterRecoveryRead()
    }));
    assert.equal(newFailed.status, 'ok');
    assert.equal(newFailed.events, 1);
    assert.equal(newFailed.notifications, 1);
    const newRunning = store.applyDeploymentReadUnit(fx.deploymentCommandFor({
      command: 'dep-4', digest: 'dep-d4', readUnit: fx.newFailureRetryRunningRead()
    }));
    assert.equal(newRunning.status, 'ok');
    assert.equal(newRunning.events, 1);
    assert.equal(newRunning.notifications, 0);

    const t1045 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1045 });
    assert.equal(t1045.status, 'ok');
    assert.deepEqual(t1045.newCandidates, []);
    const tRisk = riskItem(t1045.projection, 'DEP-7');
    assert.equal(tRisk.signal.truth, 'true');
    assert.equal(tRisk.signal.reasonCode, 'retry-not-verified-recovery');
    assert.deepEqual(tRisk.signal.evidence.slice(-2), [EV_FAILED_9_RECOVERY, EV_RUNNING_10_RETRY]);
    assert.equal(tRisk.episode.episodeKey, EPISODE_T2);
    assert.equal(tRisk.episode.status, 'active');
    assert.equal(tRisk.episode.startedAt, fx.T.t1040Iso);
    assert.deepEqual(tRisk.episode.continuity, {
      status: 'verified', verifiedSince: fx.T.t1040Iso, interrupted: false, lastVerifiedAt: fx.T.t1045Iso
    });
    assert.equal(tRisk.attention.eligibility, 'deferred');
    assert.equal(tRisk.attention.reasonCode, 'awaiting-continuous-window');
    assert.equal(tRisk.attention.nextDueAt, fx.T.t1110Iso);
    assert.deepEqual(t1045.projection.due.map(due => [due.episodeKey, due.dueAt, due.state, due.cancelReason, due.firedAt]), [
      [EPISODE_T, fx.T.t1030Iso, 'cancelled', 'cleared', null],
      [EPISODE_T2, fx.T.t1110Iso, 'scheduled', null, null]
    ]);
    assert.deepEqual(t1045.projection.notificationCandidates, []);
    assert.deepEqual(risk.candidates({ subject: 'T' }), { status: 'ok', candidates: [] });
    const tHistory = risk.history({ subject: 'T' });
    assert.deepEqual(tHistory.episodes.map(episode => [episode.episodeKey, episode.status, episode.startedAt, episode.endedAt]), [
      [EPISODE_T, 'cleared', fx.T.t1000Iso, fx.T.t1020Iso],
      [EPISODE_T2, 'active', fx.T.t1040Iso, null]
    ]);
    assert.equal(tHistory.dues.length, 2);
    assert.equal(tHistory.dues[0].dueToken, dueToken1);
    assert.equal(tHistory.dues[0].state, 'cancelled');
    assert.equal(tHistory.dues[0].cancelReason, 'cleared');
    const scheduled2 = tHistory.dues.find(due => due.state === 'scheduled');
    assert.ok(scheduled2);
    assert.notEqual(scheduled2.dueToken, dueToken1);
    assert.equal(scheduled2.dueAt, fx.T.t1110Iso);
    const dueToken2 = scheduled2.dueToken;
    assert.equal(tHistory.intents.length, 0);
    await assertQueryMatches(runtime, 'T', t1045.projection);

    const a1045 = risk.evaluate({ subject: 'A', evaluatedAt: fx.T.t1045 });
    assert.equal(a1045.status, 'ok');
    assert.equal(a1045.newCandidates.length, 1);
    assert.equal(a1045.newCandidates[0].intentKey, INTENT_A2);
    assert.equal(a1045.newCandidates[0].status, 'pending');
    assert.equal(a1045.newCandidates[0].createdAt, fx.T.t1045Iso);
    assert.equal(a1045.newCandidates[0].reasonCode, 'immediate-failure');
    const aRisk = riskItem(a1045.projection, 'DEP-7');
    assert.equal(aRisk.signal.truth, 'true');
    assert.equal(aRisk.signal.reasonCode, 'retry-not-verified-recovery');
    assert.equal(aRisk.episode.episodeKey, EPISODE_A2);
    assert.equal(aRisk.episode.status, 'active');
    assert.equal(aRisk.episode.startedAt, fx.T.t1040Iso);
    assert.deepEqual(aRisk.episode.continuity, {
      status: 'verified', verifiedSince: fx.T.t1040Iso, interrupted: false, lastVerifiedAt: fx.T.t1045Iso
    });
    assert.equal(aRisk.attention.eligibility, 'eligible');
    assert.equal(aRisk.attention.trigger, 'immediate');
    assert.equal(aRisk.attention.intent.intentKey, INTENT_A2);
    assert.equal(aRisk.attention.intent.status, 'pending');
    assert.deepEqual(a1045.projection.notificationCandidates.map(candidate => candidate.intentKey), [INTENT_A2]);
    const aHistory = risk.history({ subject: 'A' });
    assert.deepEqual(aHistory.episodes.map(episode => [episode.episodeKey, episode.status, episode.startedAt, episode.endedAt]), [
      [EPISODE_A_7, 'cleared', fx.T.t1000Iso, fx.T.t1020Iso],
      [EPISODE_A2, 'active', fx.T.t1040Iso, null]
    ]);
    assert.deepEqual(aHistory.intents.map(intent => [intent.episodeKey, intent.intentKey, intent.status, intent.cancelReason]), [
      [EPISODE_A_7, INTENT_A_7, 'cancelled', 'cleared'],
      [EPISODE_A2, INTENT_A2, 'pending', null]
    ]);
    await assertQueryMatches(runtime, 'A', a1045.projection);

    // 11:10 new-cycle due matures exactly (10:40 + 30m), not 11:15.
    const t1110 = risk.evaluate({ subject: 'T', evaluatedAt: fx.T.t1110, dueToken: dueToken2 });
    assert.equal(t1110.status, 'ok');
    assert.equal(t1110.newCandidates.length, 1);
    assert.equal(t1110.newCandidates[0].intentKey, INTENT_T2);
    assert.equal(t1110.newCandidates[0].createdAt, fx.T.t1110Iso);
    assert.equal(t1110.newCandidates[0].reasonCode, 'sustained-window-matured');
    const tFinal = riskItem(t1110.projection, 'DEP-7');
    assert.equal(tFinal.episode.episodeKey, EPISODE_T2);
    assert.equal(tFinal.episode.startedAt, fx.T.t1040Iso);
    assert.deepEqual(tFinal.episode.continuity, {
      status: 'verified', verifiedSince: fx.T.t1040Iso, interrupted: false, lastVerifiedAt: fx.T.t1110Iso
    });
    assert.equal(tFinal.attention.eligibility, 'eligible');
    assert.deepEqual(t1110.projection.due.map(due => [due.episodeKey, due.dueAt, due.state, due.firedAt]), [
      [EPISODE_T, fx.T.t1030Iso, 'cancelled', null],
      [EPISODE_T2, fx.T.t1110Iso, 'fired', fx.T.t1110Iso]
    ]);
    assert.deepEqual(t1110.projection.notificationCandidates.map(candidate => candidate.intentKey), [INTENT_T2]);
    assert.equal(risk.history({ subject: 'T' }).intents.length, 1);
    assert.equal(risk.history({ subject: 'T' }).intents[0].intentKey, INTENT_T2);
    await assertQueryMatches(runtime, 'T', t1110.projection);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});
