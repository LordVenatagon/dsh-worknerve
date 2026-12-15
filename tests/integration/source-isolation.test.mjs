import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createManagedBackendRuntime } from '@worknerve/dsh-plugin/backend';
import * as fx from '../fixtures/source-isolation.mjs';

const situationQuery = { capability: 'requirements.situation.read', requirementId: fx.REQ050 };
const unavailable = { status: 'unavailable' };
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const versionPattern = /^s1:[0-9a-f]{16}$/;
const RUNNING_7 = {
  runId: 'DEP-7', status: 'running', sourceVersion: 6, observedAt: '2026-12-15T09:55:00+08:00'
};
const FAILED_7 = {
  runId: 'DEP-7', status: 'failed', sourceVersion: 7, observedAt: '2026-12-15T10:00:00+08:00'
};
const SUCCEEDED_8 = {
  runId: 'DEP-8', status: 'succeeded', sourceVersion: 2, observedAt: '2026-12-15T09:58:00+08:00'
};
const RESCHEDULE = { prior: '2026-12-18', next: '2026-12-20' };

function scratch(t) {
  const root = mkdtempSync(join(tmpdir(), 'worknerve-req050-'));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  return join(root, 'req050.sqlite');
}

async function open(path) {
  const runtime = createManagedBackendRuntime({ req050DatabasePath: path });
  assert.equal(await runtime.start(), 'started');
  const store = runtime.req050();
  assert.ok(store);
  return { runtime, store };
}

function dbRows(path, sql) {
  const database = new DatabaseSync(path);
  try {
    return database.prepare(sql).all().map(row => Object.values(row));
  } finally {
    database.close();
  }
}

function snapshot(path) {
  return {
    partitions: dbRows(path,
      'SELECT role, account_id, authorization_generation, parent_cursor, coverage, checkpoint_version, ' +
      'last_successful_read_at, last_complete_at, last_observed_at FROM source_partition ORDER BY role'),
    grants: dbRows(path,
      'SELECT g.subject, p.role FROM source_grant g JOIN source_partition p ON p.partition_key = g.partition_key ORDER BY g.subject, p.role'),
    requirements: dbRows(path,
      'SELECT requirement_id, original, planned_date, source_version, observed_at, updated_seq FROM requirement_fact ORDER BY requirement_id'),
    deployments: dbRows(path,
      'SELECT run_id, status, source_version, observed_at, updated_seq FROM deployment_run_fact ORDER BY run_id'),
    events: dbRows(path,
      'SELECT seq, occurrence_key, event_type, entity_id, prior_state, next_state, observed_at, delivery, cause FROM source_event ORDER BY seq'),
    receipts: dbRows(path,
      'SELECT command, digest, outcome, committed_cursor, seq FROM source_receipt ORDER BY command'),
    notifications: dbRows(path,
      'SELECT seq, occurrence_key, run_id, status, observed_at FROM source_notification ORDER BY seq')
  };
}

function semantic(result) {
  assert.equal(result.status, 'ok');
  assert.match(result.version, versionPattern);
  const { version, ...rest } = result;
  return rest;
}

function semanticPerception(result) {
  assert.ok(!('status' in result), 'perception should be available');
  assert.match(result.version, versionPattern);
  const { version, ...rest } = result;
  return rest;
}

const initialSituation = {
  status: 'ok',
  requirementId: 'REQ-050',
  schedule: {
    original: '2026-12-18', plannedDate: '2026-12-18', rescheduled: false,
    occurrences: [], coverage: 'unknown'
  },
  deployment: { outcome: 'unknown', coverage: 'unknown', limitations: ['source-unknown'], runs: [] },
  quality: { coverage: 'unknown', limitations: ['source-unknown'] }
};

const rescheduledUnknownSituation = {
  status: 'ok',
  requirementId: 'REQ-050',
  schedule: {
    original: '2026-12-18', plannedDate: '2026-12-20', rescheduled: true,
    occurrences: [RESCHEDULE], coverage: 'complete'
  },
  deployment: { outcome: 'unknown', coverage: 'unknown', limitations: ['source-unknown'], runs: [] },
  quality: { coverage: 'partial', limitations: ['source-unknown'] }
};

const rescheduledPartialSituation = {
  status: 'ok',
  requirementId: 'REQ-050',
  schedule: {
    original: '2026-12-18', plannedDate: '2026-12-20', rescheduled: true,
    occurrences: [RESCHEDULE], coverage: 'complete'
  },
  deployment: { outcome: 'unknown', coverage: 'partial', limitations: ['source-partial'], runs: [RUNNING_7] },
  quality: { coverage: 'partial', limitations: ['source-partial'] }
};

const rescheduledFailedSituation = {
  status: 'ok',
  requirementId: 'REQ-050',
  schedule: {
    original: '2026-12-18', plannedDate: '2026-12-20', rescheduled: true,
    occurrences: [RESCHEDULE], coverage: 'complete'
  },
  deployment: { outcome: 'failed', coverage: 'partial', limitations: ['source-partial'], runs: [FAILED_7, SUCCEEDED_8] },
  quality: { coverage: 'partial', limitations: ['source-partial'] }
};

function perceptionExpectation(situation) {
  return {
    requirementId: situation.requirementId,
    rescheduled: situation.schedule.rescheduled,
    original: situation.schedule.original,
    plannedDate: situation.schedule.plannedDate,
    occurrences: situation.schedule.occurrences,
    scheduleCoverage: situation.schedule.coverage,
    deployment: {
      outcome: situation.deployment.outcome,
      known: situation.deployment.outcome !== 'unknown',
      coverage: situation.deployment.coverage,
      limitations: situation.deployment.limitations,
      runs: situation.deployment.runs
    },
    quality: situation.quality
  };
}

test('#66 dual-source timeline: requirement reschedule commits while deployment page 2 fails, partial stays approved-only and parent cursor does not advance', async t => {
  const path = scratch(t);
  const first = await open(path);
  const { runtime, store } = first;
  const view = runtime.openView('A');
  const situation = () => view.query(situationQuery);
  try {
    // Initial authorized partition state and consumer view: no observation yet.
    assert.deepEqual(store.checkpoint({ subject: 'A', source: 'requirements' }), {
      status: 'ok', source: 'requirements', account: 'acct-req-7', generation: 1,
      cursor: 'req-c0', coverage: 'unknown', checkpointVersion: 0, approvedGroups: [],
      lastSuccessfulReadAt: null, lastCompleteAt: null, lastObservedAt: null, lastCommitId: null
    });
    assert.deepEqual(store.checkpoint({ subject: 'A', source: 'deployments' }), {
      status: 'ok', source: 'deployments', account: 'acct-dep-3', generation: 1,
      cursor: 'dep-c0', coverage: 'unknown', checkpointVersion: 0, approvedGroups: ['deployment-run-fact'],
      lastSuccessfulReadAt: null, lastCompleteAt: null, lastObservedAt: null, lastCommitId: null
    });
    const initial = await situation();
    assert.deepEqual(semantic(initial), initialSituation);
    const v0 = initial.version;
    const p0 = runtime.req050Perception('A');
    assert.deepEqual(semanticPerception(p0), perceptionExpectation(initialSituation));
    assert.equal(p0.version, v0);

    // Unauthorized/invisible subject and unknown requirement reveal nothing.
    assert.deepEqual(await runtime.openView('B').query(situationQuery), unavailable);
    assert.deepEqual(runtime.req050Perception('B'), unavailable);
    assert.deepEqual(store.checkpoint({ subject: 'B', source: 'requirements' }), unavailable);
    assert.deepEqual(store.receipt({ subject: 'B', source: 'deployments', commandId: 'dep-1' }), unavailable);
    assert.deepEqual(store.notifications({ subject: 'B', source: 'deployments' }), unavailable);
    assert.deepEqual(await view.query({ capability: 'requirements.situation.read', requirementId: 'REQ-999' }), unavailable);
    assert.deepEqual(await view.query({ capability: 'requirements.situation.read' }), unavailable);
    assert.deepEqual(await view.query({ capability: 'requirements.situation.read', requirementId: 'REQ-050', continuation: 'x' }), { status: 'invalid-request' });
    assert.deepEqual(await view.query({ capability: 'requirements.none', requirementId: 'REQ-050' }), { status: 'unsupported' });

    assert.deepEqual(snapshot(path), {
      partitions: [
        ['deployments', 'acct-dep-3', 1, 'dep-c0', 'unknown', 0, null, null, null],
        ['requirements', 'acct-req-7', 1, 'req-c0', 'unknown', 0, null, null, null]
      ],
      grants: [['A', 'deployments'], ['A', 'requirements']],
      requirements: [['REQ-050', '2026-12-18', '2026-12-18', 0, null, null]],
      deployments: [],
      events: [],
      receipts: [],
      notifications: []
    });

    // t1: requirement source commits the known reschedule 12-18 -> 12-20.
    const requirementResult = store.applyRequirementReadUnit(fx.requirementCommand());
    assert.equal(requirementResult.status, 'ok');
    assert.equal(requirementResult.outcome, 'complete');
    assert.equal(requirementResult.replayed, false);
    assert.equal(requirementResult.cursor, 'req-c1');
    assert.equal(requirementResult.coverage, 'complete');
    assert.equal(requirementResult.events, 1);
    assert.equal(requirementResult.notifications, 0);
    assert.match(requirementResult.token, uuidPattern);
    assert.deepEqual(store.checkpoint({ subject: 'A', source: 'requirements' }), {
      status: 'ok', source: 'requirements', account: 'acct-req-7', generation: 1,
      cursor: 'req-c1', coverage: 'complete', checkpointVersion: 1, approvedGroups: [],
      lastSuccessfulReadAt: fx.T0, lastCompleteAt: fx.T0, lastObservedAt: fx.T0,
      lastCommitId: requirementResult.token
    });
    assert.deepEqual(store.checkpoint({ subject: 'A', source: 'deployments' }), {
      status: 'ok', source: 'deployments', account: 'acct-dep-3', generation: 1,
      cursor: 'dep-c0', coverage: 'unknown', checkpointVersion: 0, approvedGroups: ['deployment-run-fact'],
      lastSuccessfulReadAt: null, lastCompleteAt: null, lastObservedAt: null, lastCommitId: null
    });

    // Context/Perception see the known reschedule and deployment still unknown.
    const afterRequirement = await situation();
    assert.deepEqual(semantic(afterRequirement), rescheduledUnknownSituation);
    const v1 = afterRequirement.version;
    assert.notEqual(v1, v0);
    assert.deepEqual(semanticPerception(runtime.req050Perception('A')), perceptionExpectation(rescheduledUnknownSituation));
    assert.equal(runtime.req050Perception('A').deployment.known, false);

    // t2: deployment page 2 fails. Only the approved independent positive group
    // (page-1 DEP-7 running v6) commits as partial; parent cursor/complete time stay.
    const partial = store.applyDeploymentReadUnit(fx.deploymentCommand());
    assert.equal(partial.status, 'ok');
    assert.equal(partial.outcome, 'partial');
    assert.equal(partial.replayed, false);
    assert.equal(partial.cursor, 'dep-c0');
    assert.equal(partial.coverage, 'partial');
    assert.equal(partial.events, 1);
    assert.equal(partial.notifications, 0);
    assert.match(partial.token, uuidPattern);
    assert.deepEqual(store.checkpoint({ subject: 'A', source: 'deployments' }), {
      status: 'ok', source: 'deployments', account: 'acct-dep-3', generation: 1,
      cursor: 'dep-c0', coverage: 'partial', checkpointVersion: 1, approvedGroups: ['deployment-run-fact'],
      lastSuccessfulReadAt: null, lastCompleteAt: null, lastObservedAt: fx.T0,
      lastCommitId: partial.token
    });
    // Requirement partition progress is untouched by the deployment failure.
    assert.deepEqual(store.checkpoint({ subject: 'A', source: 'requirements' }), {
      status: 'ok', source: 'requirements', account: 'acct-req-7', generation: 1,
      cursor: 'req-c1', coverage: 'complete', checkpointVersion: 1, approvedGroups: [],
      lastSuccessfulReadAt: fx.T0, lastCompleteAt: fx.T0, lastObservedAt: fx.T0,
      lastCommitId: requirementResult.token
    });

    // The DEP-7 failure is not yet known: only running v6 was observed. Outcome
    // stays unknown (never inferred success/complete from the missing page).
    const afterPartial = await situation();
    assert.deepEqual(semantic(afterPartial), rescheduledPartialSituation);
    const v2 = afterPartial.version;
    assert.notEqual(v2, v1);
    const partialPerception = runtime.req050Perception('A');
    assert.deepEqual(semanticPerception(partialPerception), perceptionExpectation(rescheduledPartialSituation));
    assert.equal(partialPerception.deployment.known, false);
    assert.equal(Object.isFrozen(afterPartial), true);
    assert.throws(() => { afterPartial.schedule.plannedDate = 'mutated'; }, TypeError);

    // Durable intermediate state: one reschedule event, one partial run event,
    // two receipts, no live notification yet, deployment parent cursor dep-c0.
    const partialState = snapshot(path);
    assert.deepEqual(partialState.requirements, [['REQ-050', '2026-12-18', '2026-12-20', 8, fx.T0, 1]]);
    assert.deepEqual(partialState.deployments, [['DEP-7', 'running', 6, '2026-12-15T09:55:00+08:00', 2]]);
    assert.deepEqual(partialState.events, [
      [1, 'reschedule:2026-12-18->2026-12-20:v8', 'reschedule', 'REQ-050', '2026-12-18', '2026-12-20', fx.T0, 'live', 'business'],
      [2, 'run:DEP-7:status:running:v6', 'deployment-status', 'DEP-7', null, 'running', '2026-12-15T09:55:00+08:00', 'live', 'business']
    ]);
    assert.deepEqual(partialState.receipts, [
      ['dep-1', 'dep-d1', 'partial', 'dep-c0', 2],
      ['req-1', 'req-d1', 'complete', 'req-c1', 1]
    ]);
    assert.deepEqual(partialState.notifications, []);
    assert.deepEqual(partialState.partitions, [
      ['deployments', 'acct-dep-3', 1, 'dep-c0', 'partial', 1, null, null, fx.T0],
      ['requirements', 'acct-req-7', 1, 'req-c1', 'complete', 1, fx.T0, fx.T0, fx.T0]
    ]);

    // Recovery discovers the partial receipt, then continues from the still
    // unchanged parent cursor dep-c0 with a new command id.
    const partialReceipt = store.receipt({ subject: 'A', source: 'deployments', commandId: 'dep-1' });
    assert.equal(partialReceipt.status, 'ok');
    assert.equal(partialReceipt.command, 'dep-1');
    assert.equal(partialReceipt.outcome, 'partial');
    assert.equal(partialReceipt.coverage, 'partial');
    assert.equal(partialReceipt.generation, 1);
    assert.equal(partialReceipt.accessEpoch, 'req050:deployments:g1');
    assert.equal(partialReceipt.committedCursor, 'dep-c0');
    assert.equal(partialReceipt.token, partial.token);
    assert.equal(partialReceipt.seq, 2);
    assert.deepEqual(store.receipt({ subject: 'A', source: 'requirements', commandId: 'req-1' }), {
      status: 'ok', source: 'requirements', command: 'req-1', digest: 'req-d1',
      outcome: 'complete', coverage: 'complete', generation: 1, accessEpoch: 'req050:requirements:g1',
      committedCursor: 'req-c1', token: requirementResult.token, seq: 1
    });
    assert.deepEqual(store.receipt({ subject: 'A', source: 'deployments', commandId: 'missing' }), { status: 'not-found' });

    const recoveryUnit = fx.deploymentOkReadUnit({
      page1: { observedAt: fx.T_RECOVERY },
      page2: { observedAt: fx.T_RECOVERY_PAGE2 }
    });
    const recovery = store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-2', digest: 'dep-d2', expectedCursor: 'dep-c0', mode: 'live', readUnit: recoveryUnit
    }));
    assert.equal(recovery.status, 'ok');
    assert.equal(recovery.outcome, 'partial');
    assert.equal(recovery.replayed, false);
    assert.equal(recovery.cursor, 'dep-c0');
    assert.equal(recovery.coverage, 'partial');
    assert.equal(recovery.events, 2); // DEP-7 failed once + DEP-8 succeeded; DEP-7 running deduped
    assert.equal(recovery.notifications, 1); // one live failure notification for DEP-7
    assert.match(recovery.token, uuidPattern);
    assert.notEqual(recovery.token, partial.token);

    // Final durable facts/receipts/watermarks and notification ledger.
    const finalState = {
      partitions: [
        ['deployments', 'acct-dep-3', 1, 'dep-c0', 'partial', 2, null, null, fx.T_RECOVERY_PAGE2],
        ['requirements', 'acct-req-7', 1, 'req-c1', 'complete', 1, fx.T0, fx.T0, fx.T0]
      ],
      grants: [['A', 'deployments'], ['A', 'requirements']],
      requirements: [['REQ-050', '2026-12-18', '2026-12-20', 8, fx.T0, 1]],
      deployments: [
        ['DEP-7', 'failed', 7, '2026-12-15T10:00:00+08:00', 3],
        ['DEP-8', 'succeeded', 2, '2026-12-15T09:58:00+08:00', 4]
      ],
      events: [
        [1, 'reschedule:2026-12-18->2026-12-20:v8', 'reschedule', 'REQ-050', '2026-12-18', '2026-12-20', fx.T0, 'live', 'business'],
        [2, 'run:DEP-7:status:running:v6', 'deployment-status', 'DEP-7', null, 'running', '2026-12-15T09:55:00+08:00', 'live', 'business'],
        [3, 'run:DEP-7:status:failed:v7', 'deployment-status', 'DEP-7', 'running', 'failed', '2026-12-15T10:00:00+08:00', 'live', 'business'],
        [4, 'run:DEP-8:status:succeeded:v2', 'deployment-status', 'DEP-8', null, 'succeeded', '2026-12-15T09:58:00+08:00', 'live', 'business']
      ],
      receipts: [
        ['dep-1', 'dep-d1', 'partial', 'dep-c0', 2],
        ['dep-2', 'dep-d2', 'partial', 'dep-c0', 4],
        ['req-1', 'req-d1', 'complete', 'req-c1', 1]
      ],
      notifications: [[3, 'run:DEP-7:status:failed:v7', 'DEP-7', 'failed', '2026-12-15T10:00:00+08:00']]
    };
    assert.deepEqual(snapshot(path), finalState);
    assert.deepEqual(store.notifications({ subject: 'A', source: 'deployments' }), {
      status: 'ok',
      notifications: [{
        seq: 3, occurrenceKey: 'run:DEP-7:status:failed:v7', runId: 'DEP-7',
        status: 'failed', observedAt: '2026-12-15T10:00:00+08:00'
      }]
    });
    assert.deepEqual(store.notifications({ subject: 'A', source: 'requirements' }), { status: 'ok', notifications: [] });
    assert.deepEqual(store.checkpoint({ subject: 'A', source: 'deployments' }), {
      status: 'ok', source: 'deployments', account: 'acct-dep-3', generation: 1,
      cursor: 'dep-c0', coverage: 'partial', checkpointVersion: 2, approvedGroups: ['deployment-run-fact'],
      lastSuccessfulReadAt: null, lastCompleteAt: null,
      lastObservedAt: fx.T_RECOVERY_PAGE2, lastCommitId: recovery.token
    });
    // DEP-7 failure exists exactly once in events and as a failed current fact.
    assert.equal(finalState.events.filter(row => row[3] === 'DEP-7' && row[5] === 'failed').length, 1);
    assert.equal(finalState.notifications.filter(row => row[2] === 'DEP-7').length, 1);

    // Consumers: outcome now failed from verified facts, but ordinary pagination
    // coverage is still partial and never complete; known reschedule kept.
    const finalSituation = await situation();
    assert.deepEqual(semantic(finalSituation), rescheduledFailedSituation);
    const v3 = finalSituation.version;
    assert.notEqual(v3, v2);
    assert.deepEqual(await situation(), finalSituation); // deterministic repeated read
    const finalPerception = runtime.req050Perception('A');
    assert.deepEqual(semanticPerception(finalPerception), perceptionExpectation(rescheduledFailedSituation));
    assert.equal(finalPerception.deployment.known, true);
    assert.equal(finalPerception.rescheduled, true);

    // Exact replays return the original receipts, never emit events/notifications.
    const replayRequirement = store.applyRequirementReadUnit(fx.requirementCommand());
    assert.deepEqual(replayRequirement, {
      status: 'ok', outcome: 'complete', command: 'req-1', digest: 'req-d1',
      token: requirementResult.token, replayed: true, cursor: 'req-c1', coverage: 'complete',
      events: 0, notifications: 0
    });
    const replayPartial = store.applyDeploymentReadUnit(fx.deploymentCommand());
    assert.deepEqual(replayPartial, {
      status: 'ok', outcome: 'partial', command: 'dep-1', digest: 'dep-d1',
      token: partial.token, replayed: true, cursor: 'dep-c0', coverage: 'partial',
      events: 0, notifications: 0
    });
    const replayRecovery = store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-2', digest: 'dep-d2', expectedCursor: 'dep-c0', mode: 'live', readUnit: recoveryUnit
    }));
    assert.deepEqual(replayRecovery, {
      status: 'ok', outcome: 'partial', command: 'dep-2', digest: 'dep-d2',
      token: recovery.token, replayed: true, cursor: 'dep-c0', coverage: 'partial',
      events: 0, notifications: 0
    });
    // Same command with a different digest or different plan conflicts.
    assert.deepEqual(store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-2', digest: 'dep-d2-tampered', expectedCursor: 'dep-c0', mode: 'live', readUnit: recoveryUnit
    })), { status: 'conflict' });
    assert.deepEqual(store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-2', digest: 'dep-d2', expectedCursor: 'dep-c0', mode: 'live',
      readUnit: fx.deploymentOkReadUnit({ page2: { items: [fx.deploymentRun('DEP-8', 'succeeded', 2, '2026-12-15T09:58:00+08:00')] } })
    })), { status: 'conflict' });
    assert.deepEqual(store.applyRequirementReadUnit(fx.requirementCommand({
      command: 'req-1', digest: 'req-d1-tampered'
    })), { status: 'conflict' });
    assert.deepEqual(snapshot(path), finalState);
    assert.deepEqual(await situation(), finalSituation);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }

  // Restart persists facts, receipts, coverage, notifications and consumer views.
  const second = await open(path);
  try {
    const reopenedSituation = await second.runtime.openView('A').query(situationQuery);
    assert.deepEqual(semantic(reopenedSituation), rescheduledFailedSituation);
    assert.match(reopenedSituation.version, versionPattern);
    assert.equal(second.runtime.req050Perception('A').deployment.known, true);
    assert.equal(second.store.checkpoint({ subject: 'A', source: 'deployments' }).cursor, 'dep-c0');
    assert.equal(second.store.checkpoint({ subject: 'A', source: 'deployments' }).coverage, 'partial');
    const replay = second.store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-2', digest: 'dep-d2', expectedCursor: 'dep-c0', mode: 'live',
      readUnit: fx.deploymentOkReadUnit({ page1: { observedAt: fx.T_RECOVERY }, page2: { observedAt: fx.T_RECOVERY_PAGE2 } })
    }));
    assert.equal(replay.status, 'ok');
    assert.equal(replay.replayed, true);
    assert.equal(replay.cursor, 'dep-c0');
    assert.equal(replay.coverage, 'partial');
    assert.equal(snapshot(path).events.length, 4);
    assert.equal(snapshot(path).notifications.length, 1);
  } finally {
    assert.equal(await second.runtime.close(), 'closed');
  }
});

test('#66 reconnect backfill never fabricates live notifications; only new live failed observations notify once', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  try {
    const backfillUnit = fx.deploymentOkReadUnit({
      page1: { observedAt: fx.T_BACKFILL },
      page2: {
        observedAt: fx.T_BACKFILL_PAGE2,
        terminalCursor: 'dep-c1',
        items: [
          fx.deploymentRun('DEP-7', 'failed', 7, '2026-12-15T10:00:00+08:00'),
          fx.deploymentRun('DEP-8', 'succeeded', 2, '2026-12-15T09:58:00+08:00'),
          fx.deploymentRun('DEP-9', 'failed', 1, '2026-12-15T10:30:00+08:00')
        ]
      }
    });
    // Reconnect after a disconnect: historical failures (including never-seen
    // DEP-9) are committed as backfill facts, never as live notifications.
    const backfill = store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-backfill-1', digest: 'dep-backfill-d1', expectedCursor: 'dep-c0',
      mode: 'backfill', readUnit: backfillUnit
    }));
    assert.equal(backfill.status, 'ok');
    assert.equal(backfill.outcome, 'partial');
    assert.equal(backfill.cursor, 'dep-c0');
    assert.equal(backfill.coverage, 'partial');
    assert.equal(backfill.notifications, 0);
    assert.deepEqual(store.notifications({ subject: 'A', source: 'deployments' }), { status: 'ok', notifications: [] });
    let state = snapshot(path);
    assert.deepEqual(state.events.map(row => [row[1], row[7], row[8]]), [
      ['run:DEP-7:status:running:v6', 'backfill', 'backfill'],
      ['run:DEP-7:status:failed:v7', 'backfill', 'backfill'],
      ['run:DEP-8:status:succeeded:v2', 'backfill', 'backfill'],
      ['run:DEP-9:status:failed:v1', 'backfill', 'backfill']
    ]);
    assert.equal(state.notifications.length, 0);
    assert.deepEqual(state.deployments.map(row => [row[0], row[1], row[2]]), [
      ['DEP-7', 'failed', 7], ['DEP-8', 'succeeded', 2], ['DEP-9', 'failed', 1]
    ]);
    const backfillSituation = await runtime.openView('A').query(situationQuery);
    assert.equal(backfillSituation.deployment.outcome, 'failed');
    assert.equal(backfillSituation.deployment.coverage, 'partial');
    assert.equal(backfillSituation.quality.coverage, 'partial');
    assert.deepEqual(backfillSituation.deployment.runs, [
      FAILED_7, SUCCEEDED_8,
      { runId: 'DEP-9', status: 'failed', sourceVersion: 1, observedAt: '2026-12-15T10:30:00+08:00' }
    ]);

    // Later live read of the same history does not retroactively notify it.
    const liveSame = store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-live-1', digest: 'dep-live-d1', expectedCursor: 'dep-c0', mode: 'live',
      readUnit: fx.deploymentOkReadUnit({
        page1: { observedAt: fx.T_LIVE_NEW, items: [fx.deploymentRun('DEP-7', 'failed', 7, '2026-12-15T10:00:00+08:00')] },
        page2: {
          observedAt: fx.T_LIVE_NEW_PAGE2, terminalCursor: 'dep-c2',
          items: [fx.deploymentRun('DEP-7', 'failed', 7, '2026-12-15T10:00:00+08:00'), fx.deploymentRun('DEP-8', 'succeeded', 2, '2026-12-15T09:58:00+08:00'), fx.deploymentRun('DEP-9', 'failed', 1, '2026-12-15T10:30:00+08:00')]
        }
      })
    }));
    assert.equal(liveSame.status, 'ok');
    assert.equal(liveSame.outcome, 'partial');
    assert.equal(liveSame.events, 0);
    assert.equal(liveSame.notifications, 0);
    assert.equal(liveSame.cursor, 'dep-c0');
    assert.equal(liveSame.coverage, 'partial');
    assert.deepEqual(store.notifications({ subject: 'A', source: 'deployments' }), { status: 'ok', notifications: [] });

    // A genuinely new live-observed failure notifies exactly once.
    const liveNew = store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-live-2', digest: 'dep-live-d2', expectedCursor: 'dep-c0', mode: 'live',
      readUnit: fx.deploymentOkReadUnit({
        page1: { observedAt: '2026-12-15T10:50:00+08:00', items: [fx.deploymentRun('DEP-7', 'failed', 7, '2026-12-15T10:00:00+08:00')] },
        page2: {
          observedAt: '2026-12-15T10:50:01+08:00', terminalCursor: 'dep-c3',
          items: [
            fx.deploymentRun('DEP-7', 'failed', 7, '2026-12-15T10:00:00+08:00'),
            fx.deploymentRun('DEP-8', 'succeeded', 2, '2026-12-15T09:58:00+08:00'),
            fx.deploymentRun('DEP-9', 'failed', 1, '2026-12-15T10:30:00+08:00'),
            fx.deploymentRun('DEP-10', 'failed', 1, '2026-12-15T10:45:00+08:00')
          ]
        }
      })
    }));
    assert.equal(liveNew.status, 'ok');
    assert.equal(liveNew.outcome, 'partial');
    assert.equal(liveNew.events, 1);
    assert.equal(liveNew.notifications, 1);
    assert.equal(liveNew.cursor, 'dep-c0');
    assert.equal(liveNew.coverage, 'partial');
    assert.deepEqual(store.notifications({ subject: 'A', source: 'deployments' }), {
      status: 'ok',
      notifications: [{
        seq: 5, occurrenceKey: 'run:DEP-10:status:failed:v1', runId: 'DEP-10',
        status: 'failed', observedAt: '2026-12-15T10:45:00+08:00'
      }]
    });
    // Exact replay emits nothing extra.
    const replay = store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-live-2', digest: 'dep-live-d2', expectedCursor: 'dep-c0', mode: 'live',
      readUnit: fx.deploymentOkReadUnit({
        page1: { observedAt: '2026-12-15T10:50:00+08:00', items: [fx.deploymentRun('DEP-7', 'failed', 7, '2026-12-15T10:00:00+08:00')] },
        page2: {
          observedAt: '2026-12-15T10:50:01+08:00', terminalCursor: 'dep-c3',
          items: [
            fx.deploymentRun('DEP-7', 'failed', 7, '2026-12-15T10:00:00+08:00'),
            fx.deploymentRun('DEP-8', 'succeeded', 2, '2026-12-15T09:58:00+08:00'),
            fx.deploymentRun('DEP-9', 'failed', 1, '2026-12-15T10:30:00+08:00'),
            fx.deploymentRun('DEP-10', 'failed', 1, '2026-12-15T10:45:00+08:00')
          ]
        }
      })
    }));
    assert.equal(replay.status, 'ok');
    assert.equal(replay.replayed, true);
    assert.equal(replay.outcome, 'partial');
    assert.equal(replay.coverage, 'partial');
    assert.equal(replay.cursor, 'dep-c0');
    assert.equal(replay.events, 0);
    assert.equal(replay.notifications, 0);

    // A later backfill with a new failure records the fact but no live alert.
    const backfillAgain = store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-backfill-2', digest: 'dep-backfill-d2', expectedCursor: 'dep-c0',
      mode: 'backfill', readUnit: fx.deploymentOkReadUnit({
        page1: { observedAt: '2026-12-15T11:00:00+08:00', items: [fx.deploymentRun('DEP-7', 'failed', 7, '2026-12-15T10:00:00+08:00')] },
        page2: {
          observedAt: '2026-12-15T11:00:01+08:00', terminalCursor: 'dep-c4',
          items: [
            fx.deploymentRun('DEP-7', 'failed', 7, '2026-12-15T10:00:00+08:00'),
            fx.deploymentRun('DEP-11', 'failed', 1, '2026-12-15T10:59:00+08:00')
          ]
        }
      })
    }));
    assert.equal(backfillAgain.status, 'ok');
    assert.equal(backfillAgain.outcome, 'partial');
    assert.equal(backfillAgain.events, 1);
    assert.equal(backfillAgain.notifications, 0);
    assert.equal(backfillAgain.cursor, 'dep-c0');
    assert.equal(backfillAgain.coverage, 'partial');
    state = snapshot(path);
    assert.equal(state.notifications.length, 1);
    assert.equal(state.notifications[0][2], 'DEP-10');
    assert.equal(state.events.filter(row => row[3] === 'DEP-11' && row[5] === 'failed' && row[7] === 'backfill').length, 1);
    assert.equal(state.events.filter(row => row[3] === 'DEP-7' && row[5] === 'failed').length, 1);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('#66 only approved independent positive groups commit partial; aggregates, unapproved groups and incomplete requirements commit nothing', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  try {
    const baseline = snapshot(path);
    // Unapproved positive group on an incomplete deployment read -> not-approved.
    const unapprovedUnit = fx.deploymentIncompleteReadUnit({
      page1: { items: [fx.deploymentRun('DEP-7', 'failed', 7, '2026-12-15T10:00:00+08:00', 'deployment-other')] }
    });
    assert.deepEqual(store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-unapproved', digest: 'dep-u1', readUnit: unapprovedUnit
    })), { status: 'not-approved' });
    assert.deepEqual(snapshot(path), baseline);

    // Derived aggregate summary only -> incomplete, no partial/fact/receipt.
    const summaryOnly = fx.deploymentIncompleteReadUnit({ page1: { items: [fx.deploymentSummary()] } });
    assert.deepEqual(store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-summary', digest: 'dep-s1', readUnit: summaryOnly
    })), { status: 'incomplete' });
    assert.deepEqual(snapshot(path), baseline);

    // Incomplete requirement unit can never commit (requirements partition has
    // no approved partial groups).
    const incompleteRequirement = fx.requirementReadUnit();
    assert.deepEqual(store.applyRequirementReadUnit(fx.requirementCommand({
      readUnit: { status: 'incomplete', pages: [incompleteRequirement.pages[0]] }
    })), { status: 'incomplete' });
    assert.deepEqual(snapshot(path), baseline);

    // Approved run fact plus an aggregate candidate: only the approved
    // positive group commits; the aggregate is quarantined and not persisted.
    const mixed = fx.deploymentIncompleteReadUnit({
      page1: {
        items: [
          fx.deploymentRun('DEP-7', 'running', 6, '2026-12-15T09:55:00+08:00'),
          fx.deploymentSummary({ failedRuns: 1, totalRuns: 2 })
        ]
      }
    });
    const mixedResult = store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-mixed', digest: 'dep-m1', readUnit: mixed
    }));
    assert.equal(mixedResult.status, 'ok');
    assert.equal(mixedResult.outcome, 'partial');
    assert.equal(mixedResult.events, 1);
    assert.equal(mixedResult.cursor, 'dep-c0');
    const afterMixed = snapshot(path);
    assert.deepEqual(afterMixed.deployments, [['DEP-7', 'running', 6, '2026-12-15T09:55:00+08:00', 1]]);
    assert.deepEqual(afterMixed.events.map(row => row[1]), ['run:DEP-7:status:running:v6']);
    assert.deepEqual(afterMixed.receipts, [['dep-mixed', 'dep-m1', 'partial', 'dep-c0', 1]]);
    assert.deepEqual(afterMixed.partitions[0], ['deployments', 'acct-dep-3', 1, 'dep-c0', 'partial', 1, null, null, fx.T0]);

    // Source-crossed units never touch the other partition.
    const beforeCross = snapshot(path);
    assert.deepEqual(store.applyDeploymentReadUnit(fx.deploymentCommand({
      unit: { ...fx.requirementUnit }, command: 'cross-dep-on-req', digest: 'x1',
      expectedCursor: 'req-c0', readUnit: unapprovedUnit
    })), unavailable);
    assert.deepEqual(store.applyRequirementReadUnit(fx.requirementCommand({
      unit: { ...fx.deploymentUnit }, command: 'cross-req-on-dep', digest: 'x2',
      expectedCursor: 'dep-c0'
    })), unavailable);
    assert.deepEqual(snapshot(path), beforeCross);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }

  // Missing page never deletes previously known runs or refreshes complete time.
  const path2 = scratch(t);
  const second = await open(path2);
  try {
    const { runtime: rt, store: st } = second;
    // Ordinary live baseline status=ok: DEP-7 failed v7 + DEP-8 succeeded v2
    // are committed only as approved positive groups, never as complete.
    const baselineUnit = fx.deploymentOkReadUnit();
    const base = st.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-base', digest: 'dep-base-d', readUnit: baselineUnit
    }));
    assert.equal(base.status, 'ok');
    assert.equal(base.outcome, 'partial');
    assert.equal(base.cursor, 'dep-c0');
    assert.equal(base.coverage, 'partial');
    const before = snapshot(path2);
    assert.deepEqual(before.deployments, [
      ['DEP-7', 'failed', 7, '2026-12-15T10:00:00+08:00', 2],
      ['DEP-8', 'succeeded', 2, '2026-12-15T09:58:00+08:00', 3]
    ]);
    // Later partial page 1 omits DEP-7/DEP-8 and observes only a new DEP-9 running.
    const nextPartial = fx.deploymentIncompleteReadUnit({
      page1: {
        observedAt: '2026-12-15T10:20:00+08:00',
        items: [fx.deploymentRun('DEP-9', 'running', 3, '2026-12-15T10:19:00+08:00')]
      }
    });
    const partial = st.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-next-partial', digest: 'dep-next-d', expectedCursor: 'dep-c0',
      readUnit: nextPartial
    }));
    assert.equal(partial.status, 'ok');
    assert.equal(partial.outcome, 'partial');
    assert.equal(partial.cursor, 'dep-c0');
    assert.equal(partial.coverage, 'partial');
    assert.equal(partial.events, 1);
    assert.equal(partial.notifications, 0);
    const after = snapshot(path2);
    // DEP-7 and DEP-8 remain; no deletion/completion/absence inference exists.
    assert.deepEqual(after.deployments, [
      ['DEP-7', 'failed', 7, '2026-12-15T10:00:00+08:00', 2],
      ['DEP-8', 'succeeded', 2, '2026-12-15T09:58:00+08:00', 3],
      ['DEP-9', 'running', 3, '2026-12-15T10:19:00+08:00', 4]
    ]);
    assert.deepEqual(after.events.map(row => [row[1], row[4], row[5]]), [
      ['run:DEP-7:status:running:v6', null, 'running'],
      ['run:DEP-7:status:failed:v7', 'running', 'failed'],
      ['run:DEP-8:status:succeeded:v2', null, 'succeeded'],
      ['run:DEP-9:status:running:v3', null, 'running']
    ]);
    // Parent cursor stays at the pristine baseline; complete timestamps are
    // never written because ordinary pagination cannot prove full coverage.
    assert.deepEqual(after.partitions[0], [
      'deployments', 'acct-dep-3', 1, 'dep-c0', 'partial', 2, null,
      null, '2026-12-15T10:20:00+08:00'
    ]);
    const situationResult = await rt.openView('A').query(situationQuery);
    assert.equal(situationResult.deployment.outcome, 'failed'); // verified failed DEP-7 is still known
    assert.equal(situationResult.deployment.coverage, 'partial');
    assert.deepEqual(situationResult.deployment.limitations, ['source-partial']);
    assert.deepEqual(situationResult.deployment.runs, [
      FAILED_7, SUCCEEDED_8,
      { runId: 'DEP-9', status: 'running', sourceVersion: 3, observedAt: '2026-12-15T10:19:00+08:00' }
    ]);
    assert.equal(situationResult.quality.coverage, 'partial');
    assert.deepEqual(situationResult.quality.limitations, ['source-unknown', 'source-partial']);
    // Schedule was never observed: still unknown, not completed by deployment data.
    assert.equal(situationResult.schedule.coverage, 'unknown');
    assert.equal(situationResult.schedule.plannedDate, '2026-12-18');
    const perceptionResult = rt.req050Perception('A');
    assert.equal(perceptionResult.deployment.known, true);
    assert.equal(perceptionResult.deployment.outcome, 'failed');
    assert.equal(perceptionResult.deployment.coverage, 'partial');
    assert.deepEqual(perceptionResult.deployment.limitations, ['source-partial']);
    assert.deepEqual(perceptionResult.quality.limitations, ['source-unknown', 'source-partial']);
    assert.equal(perceptionResult.rescheduled, false);
    assert.equal(perceptionResult.scheduleCoverage, 'unknown');
  } finally {
    assert.equal(await second.runtime.close(), 'closed');
  }
});

test('#66 source account, scope, duplicate tokens, stale cursor/version and conflicts never pollute either partition', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  try {
    // Establish a valid requirement commit so the requirement partition holds
    // durable facts/receipts/watermark; deployment stays pristine for attacks.
    const reqResult = store.applyRequirementReadUnit(fx.requirementCommand());
    assert.equal(reqResult.status, 'ok');
    const clean = snapshot(path);

    // 1) Cross-used source accounts.
    assert.deepEqual(store.applyDeploymentReadUnit(fx.deploymentCommand({
      account: fx.requirementAccount, command: 'dep-wrong-account', digest: 'w1'
    })), { status: 'account-mismatch' });
    assert.deepEqual(store.applyDeploymentReadUnit(fx.deploymentCommand({
      account: fx.requirementAccount, command: 'dep-wrong-account-complete', digest: 'w2',
      readUnit: fx.deploymentOkReadUnit()
    })), { status: 'account-mismatch' });
    assert.deepEqual(store.applyRequirementReadUnit(fx.requirementCommand({
      account: fx.deploymentAccount, command: 'req-wrong-account', digest: 'w3',
      readUnit: fx.requirementReadUnit({ plannedDate: '2026-12-22', revision: 9 })
    })), { status: 'account-mismatch' });
    assert.deepEqual(snapshot(path), clean);

    // 2) Unknown scope / source-instance identity is not a partition.
    assert.deepEqual(store.applyDeploymentReadUnit(fx.deploymentCommand({
      unit: { ...fx.deploymentUnit, scope: 'environment-staging' }, command: 'dep-wrong-scope', digest: 'w4'
    })), unavailable);
    assert.deepEqual(store.applyRequirementReadUnit(fx.requirementCommand({
      unit: { ...fx.requirementUnit, sourceInstanceId: 'other-requirements' }, command: 'req-wrong-source', digest: 'w5'
    })), unavailable);
    assert.deepEqual(store.applyRequirementReadUnit(fx.requirementCommand({
      unit: { ...fx.requirementUnit, cursorContractVersion: 'req-pagination/v2' },
      command: 'req-wrong-contract', digest: 'w6'
    })), unavailable);
    assert.deepEqual(snapshot(path), clean);

    // 3) Cross-source pages and duplicate/foreign page tokens are invalid.
    const requirementPages = fx.requirementReadUnit().pages;
    const deploymentComplete = fx.deploymentOkReadUnit();
    assert.deepEqual(store.applyRequirementReadUnit(fx.requirementCommand({
      command: 'req-cross-pages', digest: 'w7', readUnit: { status: 'ok', pages: deploymentComplete.pages }
    })), { status: 'invalid' });
    assert.deepEqual(store.applyRequirementReadUnit(fx.requirementCommand({
      command: 'req-dup-token', digest: 'w8',
      readUnit: { status: 'ok', pages: fx.requirementPages({ tokens: ['req-t1', 'req-t1'] }) }
    })), { status: 'invalid' });
    assert.deepEqual(store.applyRequirementReadUnit(fx.requirementCommand({
      command: 'req-foreign-token', digest: 'w9',
      readUnit: { status: 'ok', pages: fx.requirementPages({ tokens: ['dep-t1', 'dep-t2'] }) }
    })), { status: 'invalid' });
    assert.deepEqual(store.applyRequirementReadUnit(fx.requirementCommand({
      command: 'req-token-chain', digest: 'w10',
      readUnit: {
        status: 'ok',
        pages: (() => {
          const pages = fx.requirementPages({ tokens: ['req-t1', 'req-t3'] });
          pages[0].nextPageToken = 'req-t2';
          return pages;
        })()
      }
    })), { status: 'invalid' });
    assert.deepEqual(store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-cross-pages', digest: 'w11',
      readUnit: { status: 'ok', pages: requirementPages }
    })), { status: 'invalid' });
    assert.deepEqual(store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-dup-token-complete', digest: 'w12',
      readUnit: fx.deploymentOkReadUnit({
        page1: { pageToken: 'dep-t1', nextPageToken: 'dep-t1' },
        page2: { pageToken: 'dep-t1' }
      })
    })), { status: 'invalid' });
    assert.deepEqual(store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-foreign-token', digest: 'w13',
      readUnit: fx.deploymentOkReadUnit({
        page1: { pageToken: 'req-t1', nextPageToken: 'dep-t2' }
      })
    })), { status: 'invalid' });
    const wrongIdentityUnit = fx.deploymentOkReadUnit();
    wrongIdentityUnit.pages[1] = { ...wrongIdentityUnit.pages[1], scope: fx.requirementUnit.scope };
    assert.deepEqual(store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-wrong-identity', digest: 'w14', readUnit: wrongIdentityUnit
    })), { status: 'invalid' });
    assert.deepEqual(store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-overclaim-page', digest: 'w15',
      readUnit: { status: 'ok', pages: [fx.deploymentPage1()] }
    })), { status: 'incomplete' });
    assert.deepEqual(snapshot(path), clean);

    // 4) Stale cursor and stale/conflicting versions cannot advance or rewrite.
    assert.deepEqual(store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-stale-cursor', digest: 'w16', expectedCursor: 'dep-c9'
    })), { status: 'stale-cursor' });
    assert.deepEqual(store.applyRequirementReadUnit(fx.requirementCommand({
      command: 'req-stale-cursor', digest: 'w17', expectedCursor: 'req-c0',
      readUnit: fx.requirementReadUnit({ plannedDate: '2026-12-22', revision: 9 })
    })), { status: 'stale-cursor' });
    assert.deepEqual(store.applyRequirementReadUnit(fx.requirementCommand({
      command: 'req-stale-version', digest: 'w18', expectedCursor: 'req-c1',
      readUnit: fx.requirementReadUnit({ plannedDate: '2026-12-22', revision: 7 })
    })), { status: 'stale-version' });
    assert.deepEqual(store.applyRequirementReadUnit(fx.requirementCommand({
      command: 'req-conflict-version', digest: 'w19', expectedCursor: 'req-c1',
      readUnit: fx.requirementReadUnit({ plannedDate: '2026-12-22', revision: 8 })
    })), { status: 'conflict' });
    assert.deepEqual(snapshot(path), clean);

    // Now commit a valid deployment baseline; both partitions are healthy.
    const base = store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-base', digest: 'dep-base-d', mode: 'backfill', readUnit: fx.deploymentOkReadUnit()
    }));
    assert.equal(base.status, 'ok');
    assert.equal(base.outcome, 'partial');
    assert.equal(base.cursor, 'dep-c0');
    assert.equal(base.coverage, 'partial');
    const afterBaseline = snapshot(path);

    // Old deployment version / same version different status: whole unit rolls
    // back, including a first candidate that would otherwise have been new.
    const rollbackUnit = fx.deploymentOkReadUnit({
      page1: {
        observedAt: '2026-12-15T10:20:00+08:00',
        items: [fx.deploymentRun('DEP-7', 'failed', 7, '2026-12-15T10:00:00+08:00')]
      },
      page2: {
        observedAt: '2026-12-15T10:20:01+08:00', terminalCursor: 'dep-c2',
        items: [
          fx.deploymentRun('DEP-9', 'failed', 1, '2026-12-15T10:20:00+08:00'),
          fx.deploymentRun('DEP-7', 'succeeded', 7, '2026-12-15T10:19:00+08:00')
        ]
      }
    });
    assert.deepEqual(store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-rollback-conflict', digest: 'w20', expectedCursor: 'dep-c0', readUnit: rollbackUnit
    })), { status: 'conflict' });
    assert.deepEqual(snapshot(path), afterBaseline);
    const staleRunUnit = fx.deploymentOkReadUnit({
      page1: {
        observedAt: '2026-12-15T10:20:00+08:00',
        items: [fx.deploymentRun('DEP-7', 'failed', 7, '2026-12-15T10:00:00+08:00')]
      },
      page2: {
        observedAt: '2026-12-15T10:20:01+08:00', terminalCursor: 'dep-c2',
        items: [
          fx.deploymentRun('DEP-9', 'failed', 1, '2026-12-15T10:20:00+08:00'),
          fx.deploymentRun('DEP-7', 'failed', 6, '2026-12-15T10:19:00+08:00')
        ]
      }
    });
    assert.deepEqual(store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-rollback-stale', digest: 'w21', expectedCursor: 'dep-c0', readUnit: staleRunUnit
    })), { status: 'stale-version' });
    assert.deepEqual(snapshot(path), afterBaseline);

    // Independent partitions are still usable after all rejected probes.
    const requirementNext = store.applyRequirementReadUnit(fx.requirementCommand({
      command: 'req-2', digest: 'req-d2', expectedCursor: 'req-c1',
      readUnit: fx.requirementReadUnit({ plannedDate: '2026-12-22', revision: 9, terminalCursor: 'req-c2' })
    }));
    assert.equal(requirementNext.status, 'ok');
    assert.equal(requirementNext.cursor, 'req-c2');
    assert.equal(requirementNext.events, 1);
    const requirementFinal = snapshot(path);
    assert.deepEqual(requirementFinal.requirements, [['REQ-050', '2026-12-18', '2026-12-22', 9, fx.T0, 5]]);
    assert.deepEqual(requirementFinal.events.map(row => row[1]), [
      'reschedule:2026-12-18->2026-12-20:v8',
      'run:DEP-7:status:running:v6',
      'run:DEP-7:status:failed:v7',
      'run:DEP-8:status:succeeded:v2',
      'reschedule:2026-12-20->2026-12-22:v9'
    ]);
    // Deployment partition remains exactly at its baseline after requirement work.
    assert.deepEqual(requirementFinal.partitions[0], afterBaseline.partitions[0]);
    assert.deepEqual(requirementFinal.deployments, afterBaseline.deployments);
    assert.deepEqual(requirementFinal.notifications, afterBaseline.notifications);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('#66 confirmed revocation immediately blocks only that source; old generation cannot replay or pollute after reauthorization', async t => {
  const path = scratch(t);
  const first = await open(path);
  try {
    const { runtime, store } = first;
    const requirement = store.applyRequirementReadUnit(fx.requirementCommand());
    assert.equal(requirement.status, 'ok');
    const deploymentBaseline = store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-base', digest: 'dep-base-d', mode: 'backfill', readUnit: fx.deploymentOkReadUnit()
    }));
    assert.equal(deploymentBaseline.status, 'ok');
    assert.equal(deploymentBaseline.outcome, 'partial');
    assert.equal(deploymentBaseline.coverage, 'partial');
    const beforeRevoke = snapshot(path);
    assert.deepEqual(store.notifications({ subject: 'A', source: 'deployments' }), { status: 'ok', notifications: [] });
    assert.deepEqual(await runtime.openView('A').query(situationQuery), await runtime.openView('A').query(situationQuery));

    // Confirmed revocation of the deployment source for A.
    assert.deepEqual(store.revoke({ subject: 'A', source: 'deployments' }), { status: 'ok' });
    // Immediately blocked on the revoked source, including old receipt lookup.
    assert.deepEqual(store.checkpoint({ subject: 'A', source: 'deployments' }), unavailable);
    assert.deepEqual(store.receipt({ subject: 'A', source: 'deployments', commandId: 'dep-base' }), unavailable);
    assert.deepEqual(store.notifications({ subject: 'A', source: 'deployments' }), unavailable);
    assert.deepEqual(store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-after-revoke', digest: 'rev1', unit: fx.deploymentUnit,
      readUnit: fx.deploymentOkReadUnit()
    })), unavailable);
    // Exact old replay is also blocked by the grant check before receipts.
    assert.deepEqual(store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-base', digest: 'dep-base-d', mode: 'backfill', readUnit: fx.deploymentOkReadUnit()
    })), unavailable);
    // Combined Context/Perception fail closed, while the requirement source
    // remains independently authorized and readable.
    assert.deepEqual(await runtime.openView('A').query(situationQuery), unavailable);
    assert.deepEqual(runtime.req050Perception('A'), unavailable);
    assert.deepEqual(store.checkpoint({ subject: 'A', source: 'requirements' }).status, 'ok');
    assert.equal(store.checkpoint({ subject: 'A', source: 'requirements' }).cursor, 'req-c1');
    assert.equal(store.receipt({ subject: 'A', source: 'requirements', commandId: 'req-1' }).status, 'ok');
    const afterRevoke = snapshot(path);
    assert.deepEqual(afterRevoke.grants, [['A', 'requirements']]);
    // Revocation increments the deployment generation/resets baseline and never
    // edits the independent requirement partition.
    assert.deepEqual(afterRevoke.partitions[0], [
      'deployments', 'acct-dep-3', 2, 'dep-c0:g2', 'unknown', 2, null, null, null
    ]);
    assert.deepEqual(afterRevoke.partitions[1], beforeRevoke.partitions[1]);
    assert.deepEqual(afterRevoke.requirements, beforeRevoke.requirements);
    assert.deepEqual(afterRevoke.events, beforeRevoke.events);
    assert.deepEqual(afterRevoke.receipts, beforeRevoke.receipts);

    // Requirement collection still works while deployment is revoked.
    const reqNext = store.applyRequirementReadUnit(fx.requirementCommand({
      command: 'req-2', digest: 'req-d2', expectedCursor: 'req-c1',
      readUnit: fx.requirementReadUnit({ plannedDate: '2026-12-22', revision: 9, terminalCursor: 'req-c2' })
    }));
    assert.equal(reqNext.status, 'ok');
    assert.equal(reqNext.cursor, 'req-c2');
  } finally {
    assert.equal(await first.runtime.close(), 'closed');
  }

  // Restart must not revive the revoked grant (seed is write-once).
  const second = await open(path);
  try {
    const { runtime, store } = second;
    assert.deepEqual(store.checkpoint({ subject: 'A', source: 'deployments' }), unavailable);
    assert.deepEqual(await runtime.openView('A').query(situationQuery), unavailable);
    assert.deepEqual(runtime.req050Perception('A'), unavailable);
    assert.equal(store.checkpoint({ subject: 'A', source: 'requirements' }).cursor, 'req-c2');

    // Reauthorization creates a new generation and baseline; old-generation
    // results (including the old receipt replay) are rejected without writes.
    assert.deepEqual(store.grant({ subject: 'A', source: 'deployments' }), { status: 'ok' });
    const checkpoint = store.checkpoint({ subject: 'A', source: 'deployments' });
    assert.equal(checkpoint.status, 'ok');
    assert.equal(checkpoint.generation, 3);
    assert.equal(checkpoint.cursor, 'dep-c0:g3');
    assert.equal(checkpoint.coverage, 'unknown');
    assert.equal(checkpoint.lastCompleteAt, null);
    assert.deepEqual(checkpoint.approvedGroups, ['deployment-run-fact']);
    const afterGrant = snapshot(path);
    assert.deepEqual(store.receipt({ subject: 'A', source: 'deployments', commandId: 'dep-base' }),
      { status: 'stale-generation' });
    // Documented post-reauth observation: while no new-generation baseline has
    // been read yet, retained historical verified facts may still make outcome
    // "failed"/known=true, but coverage is unknown (never complete) and known
    // only means the historical failed fact, not current-generation coverage.
    const retainedAfterGrant = {
      status: 'ok', requirementId: 'REQ-050',
      schedule: {
        original: '2026-12-18', plannedDate: '2026-12-22', rescheduled: true,
        occurrences: [RESCHEDULE, { prior: '2026-12-20', next: '2026-12-22' }], coverage: 'complete'
      },
      deployment: { outcome: 'failed', coverage: 'unknown', limitations: ['source-unknown'], runs: [FAILED_7, SUCCEEDED_8] },
      quality: { coverage: 'partial', limitations: ['source-unknown'] }
    };
    assert.deepEqual(semantic(await runtime.openView('A').query(situationQuery)), retainedAfterGrant);
    assert.deepEqual(semanticPerception(runtime.req050Perception('A')), perceptionExpectation(retainedAfterGrant));
    assert.equal(runtime.req050Perception('A').deployment.known, true);
    assert.equal(runtime.req050Perception('A').deployment.coverage, 'unknown');

    assert.deepEqual(store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-base', digest: 'dep-base-d', mode: 'backfill', readUnit: fx.deploymentOkReadUnit()
    })), { status: 'stale-generation' });
    assert.deepEqual(store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-old-result', digest: 'old-gen', expectedCursor: 'dep-c1',
      readUnit: fx.deploymentOkReadUnit({
        page2: {
          observedAt: '2026-12-15T10:30:01+08:00', terminalCursor: 'dep-c-old',
          items: [fx.deploymentRun('DEP-7', 'failed', 7, '2026-12-15T10:00:00+08:00'), fx.deploymentRun('DEP-OLD', 'failed', 1, '2026-12-15T10:30:00+08:00')]
        }
      })
    })), { status: 'stale-generation' });
    // F2: after revoke+regrant, retrying the old command id/digest/plan with
    // the CURRENT generation 3 must not replay the gen1 receipt/cursor.
    assert.deepEqual(store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-base', digest: 'dep-base-d', generation: 3, expectedCursor: 'dep-c0:g3',
      mode: 'backfill', readUnit: fx.deploymentOkReadUnit()
    })), { status: 'stale-generation' });
    // Requirement partition is still at its own generation 1 and unaffected;
    // an old-generation deployment command cannot touch it or the deployment facts.
    assert.deepEqual(snapshot(path), afterGrant);
    const reqReplay = store.applyRequirementReadUnit(fx.requirementCommand({
      command: 'req-1', digest: 'req-d1'
    }));
    assert.equal(reqReplay.status, 'ok');
    assert.equal(reqReplay.replayed, true);

    // A fresh baseline at the new generation works; duplicate re-observation
    // of persisted facts does not duplicate events or fabricate notifications.
    const freshUnit = fx.deploymentOkReadUnit({
      page1: {
        observedAt: '2026-12-15T11:10:00+08:00',
        items: [fx.deploymentRun('DEP-7', 'failed', 7, '2026-12-15T10:00:00+08:00')]
      },
      page2: {
        observedAt: '2026-12-15T11:10:01+08:00', terminalCursor: 'dep-c1',
        items: [fx.deploymentRun('DEP-7', 'failed', 7, '2026-12-15T10:00:00+08:00'), fx.deploymentRun('DEP-8', 'succeeded', 2, '2026-12-15T09:58:00+08:00')]
      }
    });
    const fresh = store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-gen3-baseline', digest: 'dep-g3-d', generation: 3,
      expectedCursor: 'dep-c0:g3', mode: 'backfill', readUnit: freshUnit
    }));
    assert.equal(fresh.status, 'ok');
    assert.equal(fresh.outcome, 'partial');
    assert.equal(fresh.cursor, 'dep-c0:g3');
    assert.equal(fresh.coverage, 'partial');
    assert.equal(fresh.events, 0);
    assert.equal(fresh.notifications, 0);
    assert.equal(store.checkpoint({ subject: 'A', source: 'deployments' }).coverage, 'partial');
    assert.equal(store.checkpoint({ subject: 'A', source: 'deployments' }).lastCompleteAt, null);
    assert.equal(store.receipt({ subject: 'A', source: 'deployments', commandId: 'dep-gen3-baseline' }).generation, 3);
    assert.equal(store.receipt({ subject: 'A', source: 'deployments', commandId: 'dep-gen3-baseline' }).coverage, 'partial');
    assert.deepEqual(store.notifications({ subject: 'A', source: 'deployments' }), { status: 'ok', notifications: [] });
    const finalSituation = await runtime.openView('A').query(situationQuery);
    assert.equal(finalSituation.status, 'ok');
    assert.equal(finalSituation.schedule.plannedDate, '2026-12-22');
    assert.equal(finalSituation.schedule.rescheduled, true);
    assert.deepEqual(finalSituation.schedule.occurrences, [RESCHEDULE, { prior: '2026-12-20', next: '2026-12-22' }]);
    assert.equal(finalSituation.deployment.outcome, 'failed');
    assert.equal(finalSituation.deployment.coverage, 'partial');
    assert.deepEqual(finalSituation.deployment.limitations, ['source-partial']);
    assert.deepEqual(finalSituation.deployment.runs, [FAILED_7, SUCCEEDED_8]);
    assert.equal(finalSituation.quality.coverage, 'partial');
    assert.deepEqual(finalSituation.quality.limitations, ['source-partial']);
    // Old DEP-OLD from the rejected old-generation result never appeared.
    assert.deepEqual(snapshot(path).deployments.map(row => row[0]), ['DEP-7', 'DEP-8']);
  } finally {
    assert.equal(await second.runtime.close(), 'closed');
  }
});

test('#66 requirement-source revocation is independent too; regrant creates a fresh generation baseline without affecting deployment', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  try {
    const requirement = store.applyRequirementReadUnit(fx.requirementCommand());
    assert.equal(requirement.status, 'ok');
    const deployment = store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-base', digest: 'dep-base-d', mode: 'backfill', readUnit: fx.deploymentOkReadUnit()
    }));
    assert.equal(deployment.status, 'ok');
    assert.equal(deployment.outcome, 'partial');
    assert.equal(deployment.cursor, 'dep-c0');
    const before = snapshot(path);
    assert.deepEqual(store.revoke({ subject: 'A', source: 'requirements' }), { status: 'ok' });
    assert.deepEqual(store.checkpoint({ subject: 'A', source: 'requirements' }), unavailable);
    assert.deepEqual(store.receipt({ subject: 'A', source: 'requirements', commandId: 'req-1' }), unavailable);
    assert.deepEqual(store.applyRequirementReadUnit(fx.requirementCommand({
      command: 'req-after-revoke', digest: 'req-rev-d'
    })), unavailable);
    assert.deepEqual(store.applyRequirementReadUnit(fx.requirementCommand()), unavailable);
    assert.deepEqual(await runtime.openView('A').query(situationQuery), unavailable);
    assert.deepEqual(runtime.req050Perception('A'), unavailable);
    // Deployment partition stays authorized and collecting.
    assert.equal(store.checkpoint({ subject: 'A', source: 'deployments' }).cursor, 'dep-c0');
    const deploymentNext = store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-after-req-revoke', digest: 'dep-rev-d', expectedCursor: 'dep-c0', mode: 'live',
      readUnit: fx.deploymentOkReadUnit({
        page1: { observedAt: '2026-12-15T10:30:00+08:00', items: [fx.deploymentRun('DEP-7', 'failed', 7, '2026-12-15T10:00:00+08:00')] },
        page2: {
          observedAt: '2026-12-15T10:30:01+08:00', terminalCursor: 'dep-c2',
          items: [
            fx.deploymentRun('DEP-7', 'failed', 7, '2026-12-15T10:00:00+08:00'),
            fx.deploymentRun('DEP-8', 'succeeded', 2, '2026-12-15T09:58:00+08:00'),
            fx.deploymentRun('DEP-9', 'failed', 1, '2026-12-15T10:28:00+08:00')
          ]
        }
      })
    }));
    assert.equal(deploymentNext.status, 'ok');
    assert.equal(deploymentNext.outcome, 'partial');
    assert.equal(deploymentNext.cursor, 'dep-c0');
    assert.equal(deploymentNext.coverage, 'partial');
    assert.equal(deploymentNext.events, 1);
    assert.equal(deploymentNext.notifications, 1);
    const afterDeployment = snapshot(path);
    assert.deepEqual(afterDeployment.grants, [['A', 'deployments']]);
    assert.deepEqual(afterDeployment.partitions[0], [
      'deployments', 'acct-dep-3', 1, 'dep-c0', 'partial', 2, null,
      null, '2026-12-15T10:30:01+08:00'
    ]);
    assert.deepEqual(afterDeployment.partitions[1], [
      'requirements', 'acct-req-7', 2, 'req-c0:g2', 'unknown', 2, null, null, null
    ]);
    assert.deepEqual(afterDeployment.requirements, before.requirements);
    assert.deepEqual(afterDeployment.events.slice(0, 4), before.events);

    // Regrant requirement source: new generation 3, old generation 1 rejected.
    assert.deepEqual(store.grant({ subject: 'A', source: 'requirements' }), { status: 'ok' });
    const reqCheckpoint = store.checkpoint({ subject: 'A', source: 'requirements' });
    assert.equal(reqCheckpoint.status, 'ok');
    assert.equal(reqCheckpoint.generation, 3);
    assert.equal(reqCheckpoint.cursor, 'req-c0:g3');
    assert.equal(reqCheckpoint.coverage, 'unknown');
    const afterGrant = snapshot(path);
    assert.deepEqual(store.receipt({ subject: 'A', source: 'requirements', commandId: 'req-1' }),
      { status: 'stale-generation' });
    assert.deepEqual(store.applyRequirementReadUnit(fx.requirementCommand()), { status: 'stale-generation' });
    // F2: current generation 3 retrying the old command id/digest/plan must
    // not replay the gen1 requirement receipt/cursor either.
    assert.deepEqual(store.applyRequirementReadUnit(fx.requirementCommand({
      command: 'req-1', digest: 'req-d1', generation: 3, expectedCursor: 'req-c0:g3'
    })), { status: 'stale-generation' });
    assert.deepEqual(store.applyRequirementReadUnit(fx.requirementCommand({
      command: 'req-old-gen-2', digest: 'req-old-d', expectedCursor: 'req-c0:g3',
      readUnit: fx.requirementReadUnit({ plannedDate: '2026-12-22', revision: 9 })
    })), { status: 'stale-generation' });
    // Correct new generation but old cursor value is a stale cursor.
    assert.deepEqual(store.applyRequirementReadUnit(fx.requirementCommand({
      command: 'req-new-gen-old-cursor', digest: 'req-old-cursor', generation: 3,
      expectedCursor: 'req-c0', readUnit: fx.requirementReadUnit({ plannedDate: '2026-12-22', revision: 9 })
    })), { status: 'stale-cursor' });
    assert.deepEqual(snapshot(path), afterGrant);
    // Fresh baseline at generation 3 works and keeps the prior business occurrence.
    const fresh = store.applyRequirementReadUnit(fx.requirementCommand({
      command: 'req-gen3-baseline', digest: 'req-g3-d', generation: 3,
      expectedCursor: 'req-c0:g3', readUnit: fx.requirementReadUnit({ plannedDate: '2026-12-20', revision: 8 })
    }));
    assert.equal(fresh.status, 'ok');
    assert.equal(fresh.outcome, 'complete');
    assert.equal(fresh.cursor, 'req-c1');
    assert.equal(fresh.coverage, 'complete');
    assert.equal(fresh.events, 0);
    assert.deepEqual(fresh.coverage, 'complete');
    const finalSituation = await runtime.openView('A').query(situationQuery);
    assert.equal(finalSituation.status, 'ok');
    assert.equal(finalSituation.schedule.plannedDate, '2026-12-20');
    assert.equal(finalSituation.schedule.rescheduled, true);
    assert.deepEqual(finalSituation.schedule.occurrences, [RESCHEDULE]);
    assert.equal(finalSituation.schedule.coverage, 'complete');
    assert.equal(finalSituation.deployment.outcome, 'failed');
    assert.equal(finalSituation.deployment.coverage, 'partial');
    assert.deepEqual(finalSituation.deployment.limitations, ['source-partial']);
    assert.equal(finalSituation.quality.coverage, 'partial');
    assert.deepEqual(finalSituation.quality.limitations, ['source-partial']);
    assert.deepEqual(finalSituation.deployment.runs, [
      FAILED_7, SUCCEEDED_8,
      { runId: 'DEP-9', status: 'failed', sourceVersion: 1, observedAt: '2026-12-15T10:28:00+08:00' }
    ]);
    assert.deepEqual(store.notifications({ subject: 'A', source: 'deployments' }), {
      status: 'ok',
      notifications: [{
        seq: 5, occurrenceKey: 'run:DEP-9:status:failed:v1', runId: 'DEP-9',
        status: 'failed', observedAt: '2026-12-15T10:28:00+08:00'
      }]
    });
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('#66 an external write lock yields SQLITE_BUSY with a clean rollback and retry, never a half-committed deployment unit', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  const external = new DatabaseSync(path);
  try {
    external.exec('PRAGMA busy_timeout = 0');
    external.exec('BEGIN IMMEDIATE');
    let failure;
    assert.throws(() => store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-busy', digest: 'dep-busy-d', readUnit: fx.deploymentOkReadUnit()
    })), error => {
      failure = error;
      return error.code === 'ERR_SQLITE_ERROR' && error.errcode === 5;
    });
    assert.equal(failure.code, 'ERR_SQLITE_ERROR');
    assert.equal(failure.errcode, 5);
    assert.match(failure.errstr, /locked/i);
    assert.equal(external.isTransaction, true);
    assert.deepEqual(snapshot(path), {
      partitions: [
        ['deployments', 'acct-dep-3', 1, 'dep-c0', 'unknown', 0, null, null, null],
        ['requirements', 'acct-req-7', 1, 'req-c0', 'unknown', 0, null, null, null]
      ],
      grants: [['A', 'deployments'], ['A', 'requirements']],
      requirements: [['REQ-050', '2026-12-18', '2026-12-18', 0, null, null]],
      deployments: [],
      events: [],
      receipts: [],
      notifications: []
    });
  } finally {
    if (external.isTransaction) external.exec('ROLLBACK');
    external.close();
  }
  try {
    // Requirement source still commits normally after the deployment busy failure.
    const requirement = store.applyRequirementReadUnit(fx.requirementCommand());
    assert.equal(requirement.status, 'ok');
    assert.equal(requirement.events, 1);
    const retry = store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-busy', digest: 'dep-busy-d', mode: 'backfill', readUnit: fx.deploymentOkReadUnit()
    }));
    assert.equal(retry.status, 'ok');
    assert.equal(retry.replayed, false);
    assert.equal(retry.outcome, 'partial');
    assert.equal(retry.cursor, 'dep-c0');
    assert.equal(retry.coverage, 'partial');
    assert.equal(retry.events, 3);
    assert.equal(retry.notifications, 0);
    const state = snapshot(path);
    assert.equal(state.events.length, 4);
    assert.equal(state.receipts.length, 2);
    assert.deepEqual(state.deployments.map(row => [row[0], row[1], row[2], row[4]]), [
      ['DEP-7', 'failed', 7, 3], ['DEP-8', 'succeeded', 2, 4]
    ]);
    assert.deepEqual(state.partitions[0], [
      'deployments', 'acct-dep-3', 1, 'dep-c0', 'partial', 1, null, null, fx.T0_PAGE2
    ]);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('#66 deployment page-2 failure first does not block the requirement source from committing its reschedule', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  try {
    // Deployment page 2 fails before the requirement source is read.
    const partial = store.applyDeploymentReadUnit(fx.deploymentCommand());
    assert.equal(partial.status, 'ok');
    assert.equal(partial.outcome, 'partial');
    assert.equal(partial.cursor, 'dep-c0');
    // Requirement source still commits its complete two-page read and reschedule.
    const requirement = store.applyRequirementReadUnit(fx.requirementCommand());
    assert.equal(requirement.status, 'ok');
    assert.equal(requirement.outcome, 'complete');
    assert.equal(requirement.cursor, 'req-c1');
    assert.equal(requirement.coverage, 'complete');
    assert.equal(requirement.events, 1);
    assert.deepEqual(store.checkpoint({ subject: 'A', source: 'requirements' }), {
      status: 'ok', source: 'requirements', account: 'acct-req-7', generation: 1,
      cursor: 'req-c1', coverage: 'complete', checkpointVersion: 1, approvedGroups: [],
      lastSuccessfulReadAt: fx.T0, lastCompleteAt: fx.T0, lastObservedAt: fx.T0,
      lastCommitId: requirement.token
    });
    assert.deepEqual(store.checkpoint({ subject: 'A', source: 'deployments' }), {
      status: 'ok', source: 'deployments', account: 'acct-dep-3', generation: 1,
      cursor: 'dep-c0', coverage: 'partial', checkpointVersion: 1, approvedGroups: ['deployment-run-fact'],
      lastSuccessfulReadAt: null, lastCompleteAt: null, lastObservedAt: fx.T0,
      lastCommitId: partial.token
    });
    const state = snapshot(path);
    assert.deepEqual(state.events, [
      [1, 'run:DEP-7:status:running:v6', 'deployment-status', 'DEP-7', null, 'running', '2026-12-15T09:55:00+08:00', 'live', 'business'],
      [2, 'reschedule:2026-12-18->2026-12-20:v8', 'reschedule', 'REQ-050', '2026-12-18', '2026-12-20', fx.T0, 'live', 'business']
    ]);
    assert.deepEqual(state.receipts, [
      ['dep-1', 'dep-d1', 'partial', 'dep-c0', 1],
      ['req-1', 'req-d1', 'complete', 'req-c1', 2]
    ]);
    assert.deepEqual(state.requirements, [['REQ-050', '2026-12-18', '2026-12-20', 8, fx.T0, 2]]);
    assert.deepEqual(state.deployments, [['DEP-7', 'running', 6, '2026-12-15T09:55:00+08:00', 1]]);
    assert.deepEqual(state.notifications, []);
    // Context/Perception: known reschedule, deployment outcome still unknown.
    const situationResult = await runtime.openView('A').query(situationQuery);
    assert.deepEqual(semantic(situationResult), rescheduledPartialSituation);
    const perceptionResult = runtime.req050Perception('A');
    assert.deepEqual(semanticPerception(perceptionResult), perceptionExpectation(rescheduledPartialSituation));
    assert.equal(perceptionResult.rescheduled, true);
    assert.equal(perceptionResult.deployment.known, false);
    assert.equal(perceptionResult.deployment.outcome, 'unknown');
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('#66 F1 ordinary status=ok full pages still commits only approved positive groups as partial, never complete or a parent watermark', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  try {
    const baseline = snapshot(path);
    // status=ok with both ordinary pages present, but only an unapproved run group.
    const unapprovedOk = fx.deploymentOkReadUnit({
      page1: {
        observedAt: fx.T0,
        items: [fx.deploymentRun('DEP-UNAPPROVED', 'failed', 1, '2026-12-15T09:59:00+08:00', 'deployment-other')]
      },
      page2: {
        observedAt: fx.T0_PAGE2,
        items: [fx.deploymentRun('DEP-UNAPPROVED-2', 'failed', 1, '2026-12-15T10:00:00+08:00', 'deployment-other')]
      }
    });
    assert.deepEqual(store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-ok-unapproved', digest: 'f1-u1', readUnit: unapprovedOk
    })), { status: 'not-approved' });
    assert.deepEqual(snapshot(path), baseline);

    // status=ok with approved facts plus an unapproved run fact mixed into page 2.
    const mixedOk = fx.deploymentOkReadUnit({
      page1: { observedAt: fx.T0 },
      page2: {
        observedAt: fx.T0_PAGE2,
        terminalCursor: 'dep-c1',
        items: [
          fx.deploymentRun('DEP-7', 'failed', 7, '2026-12-15T10:00:00+08:00'),
          fx.deploymentRun('DEP-8', 'succeeded', 2, '2026-12-15T09:58:00+08:00'),
          fx.deploymentRun('DEP-UNAPPROVED', 'failed', 1, '2026-12-15T10:00:00+08:00', 'deployment-other')
        ]
      }
    });
    const okResult = store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-ok-mixed', digest: 'f1-m1', readUnit: mixedOk
    }));
    assert.equal(okResult.status, 'ok');
    assert.equal(okResult.outcome, 'partial');
    assert.equal(okResult.cursor, 'dep-c0');
    assert.equal(okResult.coverage, 'partial');
    assert.equal(okResult.replayed, false);
    assert.equal(okResult.events, 3);
    assert.equal(okResult.notifications, 1);
    assert.match(okResult.token, uuidPattern);
    const state = snapshot(path);
    // Only approved run facts/events are stored; the unapproved run is absent.
    assert.deepEqual(state.deployments.map(row => [row[0], row[1], row[2]]), [
      ['DEP-7', 'failed', 7], ['DEP-8', 'succeeded', 2]
    ]);
    assert.deepEqual(state.events.map(row => row[1]), [
      'run:DEP-7:status:running:v6',
      'run:DEP-7:status:failed:v7',
      'run:DEP-8:status:succeeded:v2'
    ]);
    assert.equal(state.events.some(row => row[3] === 'DEP-UNAPPROVED'), false);
    assert.deepEqual(state.partitions[0], [
      'deployments', 'acct-dep-3', 1, 'dep-c0', 'partial', 1, null, null, fx.T0_PAGE2
    ]);
    assert.deepEqual(state.receipts, [['dep-ok-mixed', 'f1-m1', 'partial', 'dep-c0', 3]]);
    assert.deepEqual(state.notifications, [[2, 'run:DEP-7:status:failed:v7', 'DEP-7', 'failed', '2026-12-15T10:00:00+08:00']]);
    assert.deepEqual(dbRows(path,
      'SELECT command, outcome, coverage, generation, access_epoch, committed_cursor, seq FROM source_receipt ORDER BY command'), [
      ['dep-ok-mixed', 'partial', 'partial', 1, 'req050:deployments:g1', 'dep-c0', 3]
    ]);
    assert.deepEqual(store.checkpoint({ subject: 'A', source: 'deployments' }), {
      status: 'ok', source: 'deployments', account: 'acct-dep-3', generation: 1,
      cursor: 'dep-c0', coverage: 'partial', checkpointVersion: 1, approvedGroups: ['deployment-run-fact'],
      lastSuccessfulReadAt: null, lastCompleteAt: null, lastObservedAt: fx.T0_PAGE2, lastCommitId: okResult.token
    });
    // Context/Perception: verified failed fact -> failed/known, but coverage is
    // partial and overall quality is never complete.
    const situationResult = await runtime.openView('A').query(situationQuery);
    assert.equal(situationResult.deployment.outcome, 'failed');
    assert.equal(situationResult.deployment.coverage, 'partial');
    assert.deepEqual(situationResult.deployment.limitations, ['source-partial']);
    assert.deepEqual(situationResult.deployment.runs, [FAILED_7, SUCCEEDED_8]);
    assert.notEqual(situationResult.quality.coverage, 'complete');
    assert.equal(situationResult.quality.coverage, 'partial');
    assert.deepEqual(situationResult.quality.limitations, ['source-unknown', 'source-partial']);
    assert.equal(situationResult.schedule.coverage, 'unknown');
    const perceptionResult = runtime.req050Perception('A');
    assert.equal(perceptionResult.deployment.outcome, 'failed');
    assert.equal(perceptionResult.deployment.known, true);
    assert.equal(perceptionResult.deployment.coverage, 'partial');
    assert.notEqual(perceptionResult.deployment.coverage, 'complete');
    assert.notEqual(perceptionResult.quality.coverage, 'complete');
    assert.equal(perceptionResult.quality.coverage, 'partial');

    // Another status=ok read of the same facts (all duplicates) still remains
    // partial, keeps parent cursor dep-c0, and never notifies again.
    const again = store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-ok-again', digest: 'f1-a1', expectedCursor: 'dep-c0', mode: 'live',
      readUnit: fx.deploymentOkReadUnit({
        page1: { observedAt: '2026-12-15T10:15:00+08:00', items: [fx.deploymentRun('DEP-7', 'failed', 7, '2026-12-15T10:00:00+08:00')] },
        page2: {
          observedAt: '2026-12-15T10:15:01+08:00', terminalCursor: 'dep-c2',
          items: [
            fx.deploymentRun('DEP-7', 'failed', 7, '2026-12-15T10:00:00+08:00'),
            fx.deploymentRun('DEP-8', 'succeeded', 2, '2026-12-15T09:58:00+08:00')
          ]
        }
      })
    }));
    assert.equal(again.status, 'ok');
    assert.equal(again.outcome, 'partial');
    assert.equal(again.cursor, 'dep-c0');
    assert.equal(again.coverage, 'partial');
    assert.equal(again.events, 0);
    assert.equal(again.notifications, 0);
    const afterAgain = snapshot(path);
    assert.deepEqual(afterAgain.partitions[0], [
      'deployments', 'acct-dep-3', 1, 'dep-c0', 'partial', 2, null, null, '2026-12-15T10:15:01+08:00'
    ]);
    assert.deepEqual(afterAgain.notifications, state.notifications);
    assert.deepEqual(afterAgain.deployments, state.deployments);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('#66 F4 higher requirement revision with unchanged plan date preserves updated_seq; F3 replay reports the receipt own outcome/cursor/coverage', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  try {
    const first = store.applyRequirementReadUnit(fx.requirementCommand());
    assert.equal(first.status, 'ok');
    assert.equal(first.outcome, 'complete');
    assert.equal(first.cursor, 'req-c1');
    assert.equal(first.events, 1);
    let state = snapshot(path);
    assert.deepEqual(state.requirements, [['REQ-050', '2026-12-18', '2026-12-20', 8, fx.T0, 1]]);
    assert.deepEqual(state.events.map(row => [row[0], row[1], row[3], row[4], row[5], row[6]]), [
      [1, 'reschedule:2026-12-18->2026-12-20:v8', 'REQ-050', '2026-12-18', '2026-12-20', fx.T0]
    ]);

    // Higher revision, same planned date: knowledge refresh with no business
    // event; updated_seq must remain linked to the previously committed event.
    const second = store.applyRequirementReadUnit(fx.requirementCommand({
      command: 'req-2', digest: 'req-d2', expectedCursor: 'req-c1',
      readUnit: fx.requirementReadUnit({
        plannedDate: '2026-12-20', revision: 9, observedAt: fx.T_RECOVERY, terminalCursor: 'req-c2'
      })
    }));
    assert.equal(second.status, 'ok');
    assert.equal(second.outcome, 'complete');
    assert.equal(second.cursor, 'req-c2');
    assert.equal(second.coverage, 'complete');
    assert.equal(second.events, 0);
    assert.equal(second.notifications, 0);
    state = snapshot(path);
    assert.deepEqual(state.requirements, [['REQ-050', '2026-12-18', '2026-12-20', 9, fx.T_RECOVERY, 1]]);
    assert.deepEqual(state.events.map(row => row[0]), [1]);
    assert.deepEqual(dbRows(path,
      'SELECT command, outcome, coverage, generation, access_epoch, committed_cursor, seq FROM source_receipt ORDER BY command'), [
      ['req-1', 'complete', 'complete', 1, 'req050:requirements:g1', 'req-c1', 1],
      ['req-2', 'complete', 'complete', 1, 'req050:requirements:g1', 'req-c2', null]
    ]);
    assert.deepEqual(store.receipt({ subject: 'A', source: 'requirements', commandId: 'req-2' }), {
      status: 'ok', source: 'requirements', command: 'req-2', digest: 'req-d2',
      outcome: 'complete', coverage: 'complete', generation: 1, accessEpoch: 'req050:requirements:g1',
      committedCursor: 'req-c2', token: second.token, seq: null
    });

    // A later real reschedule advances the audit link to the new event seq.
    const third = store.applyRequirementReadUnit(fx.requirementCommand({
      command: 'req-3', digest: 'req-d3', expectedCursor: 'req-c2',
      readUnit: fx.requirementReadUnit({
        plannedDate: '2026-12-22', revision: 10, observedAt: '2026-12-15T10:20:00+08:00', terminalCursor: 'req-c3'
      })
    }));
    assert.equal(third.status, 'ok');
    assert.equal(third.cursor, 'req-c3');
    assert.equal(third.events, 1);
    state = snapshot(path);
    assert.deepEqual(state.requirements, [['REQ-050', '2026-12-18', '2026-12-22', 10, '2026-12-15T10:20:00+08:00', 2]]);
    assert.deepEqual(state.events.map(row => [row[0], row[1], row[4], row[5]]), [
      [1, 'reschedule:2026-12-18->2026-12-20:v8', '2026-12-18', '2026-12-20'],
      [2, 'reschedule:2026-12-20->2026-12-22:v10', '2026-12-20', '2026-12-22']
    ]);

    // F3: replaying req-1 after the partition advanced to req-c3 returns the
    // receipt's own complete/req-c1 outcome, never the current partition row.
    const replayFirst = store.applyRequirementReadUnit(fx.requirementCommand());
    assert.deepEqual(replayFirst, {
      status: 'ok', outcome: 'complete', command: 'req-1', digest: 'req-d1',
      token: first.token, replayed: true, cursor: 'req-c1', coverage: 'complete',
      events: 0, notifications: 0
    });
    const replaySecond = store.applyRequirementReadUnit(fx.requirementCommand({
      command: 'req-2', digest: 'req-d2', expectedCursor: 'req-c1',
      readUnit: fx.requirementReadUnit({
        plannedDate: '2026-12-20', revision: 9, observedAt: fx.T_RECOVERY, terminalCursor: 'req-c2'
      })
    }));
    assert.deepEqual(replaySecond, {
      status: 'ok', outcome: 'complete', command: 'req-2', digest: 'req-d2',
      token: second.token, replayed: true, cursor: 'req-c2', coverage: 'complete',
      events: 0, notifications: 0
    });
    assert.deepEqual(snapshot(path), state);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('#66 F5 incomplete and status=ok deployment reads reject any non-final terminalCursor as invalid with zero writes', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  try {
    const baseline = snapshot(path);
    const basePage = fx.deploymentPage1();
    // Reproduces the review counterexample: totalPages=3, page 1 (non-final)
    // carries terminalCursor 'dep-c1'; page 2 is valid; failedPage=3.
    const page1 = {
      ...basePage, totalPages: 3, pageToken: 'dep-t1', nextPageToken: 'dep-t2', terminalCursor: 'dep-c1'
    };
    const page2 = {
      ...fx.deploymentPage1({
        items: [fx.deploymentRun('DEP-8', 'running', 1, '2026-12-15T09:58:00+08:00')]
      }),
      page: 2, totalPages: 3, pageToken: 'dep-t2', nextPageToken: 'dep-t3', terminalCursor: null
    };
    assert.deepEqual(store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-bad-incomplete-terminal', digest: 'f5-1',
      readUnit: { status: 'incomplete', pages: [page1, page2], failedPage: 3 }
    })), { status: 'invalid' });
    assert.deepEqual(snapshot(path), baseline);

    // status=ok non-final page carrying terminal evidence is also invalid.
    const okPage1 = { ...basePage, totalPages: 2, pageToken: 'dep-t1', nextPageToken: 'dep-t2', terminalCursor: 'dep-c1' };
    const okPage2 = { ...fx.deploymentPage2({ terminalCursor: 'dep-c2' }) };
    assert.deepEqual(store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-bad-ok-terminal', digest: 'f5-2',
      readUnit: { status: 'ok', pages: [okPage1, okPage2] }
    })), { status: 'invalid' });
    assert.deepEqual(snapshot(path), baseline);

    // The last provided page of an incomplete read must not claim terminal evidence either.
    const incompleteLastTerminal = {
      ...basePage, totalPages: 2, pageToken: 'dep-t1', nextPageToken: 'dep-t2', terminalCursor: 'dep-c1'
    };
    assert.deepEqual(store.applyDeploymentReadUnit(fx.deploymentCommand({
      command: 'dep-bad-incomplete-last-terminal', digest: 'f5-3',
      readUnit: { status: 'incomplete', pages: [incompleteLastTerminal], failedPage: 2 }
    })), { status: 'invalid' });
    assert.deepEqual(snapshot(path), baseline);

    // A well-formed partial read still works after the malformed rejections.
    const valid = store.applyDeploymentReadUnit(fx.deploymentCommand());
    assert.equal(valid.status, 'ok');
    assert.equal(valid.outcome, 'partial');
    assert.equal(valid.cursor, 'dep-c0');
    assert.equal(valid.coverage, 'partial');
    assert.equal(valid.events, 1);
    assert.deepEqual(snapshot(path).deployments, [['DEP-7', 'running', 6, '2026-12-15T09:55:00+08:00', 1]]);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});
