import {
  sourcePartitionKey,
  type DeploymentCommitPlan,
  type RequirementCommitPlan,
  type SituationSourceSnapshot,
  type SourceCaptureMode,
  type SourceCheckpointView,
  type SourceCommitResult,
  type SourceNotificationView,
  type SourceReceiptView,
  type SourceRole,
  type SourceUnitIdentity
} from '@worknerve/contracts/sources';
import type { RiskDomainPort } from '@worknerve/contracts/risk';
import { createRiskOwner, fenceRiskForRecovery, revokeRiskSubject, seedRiskSchema } from './req050-risk.ts';

// Narrow SQLite owner for the synthetic REQ-050 dual-source vertical (#66).
// It follows the M2/#49 owner discipline (one private handle, WAL/FULL, short
// BEGIN IMMEDIATE transactions, durable receipt before retry, grant and
// generation fences) without altering the R-101 slice or its schema. Every
// partition owns its account binding, approval contract, parent cursor,
// coverage, facts, receipts and events. No SQL handle escapes this module.

export interface Req050Database {
  exec(sql: string): void;
  prepare(sql: string): {
    get(...parameters: readonly unknown[]): unknown;
    all(...parameters: readonly unknown[]): unknown[];
    run(...parameters: readonly unknown[]): { changes: number | bigint };
  };
  readonly isTransaction: boolean;
  close(): void;
}

type Row = Readonly<Record<string, unknown>>;

export type RequirementCommitInput = Readonly<{
  partitionKey: string;
  subject: string;
  account: string;
  generation: number;
  mode: SourceCaptureMode;
  command: string;
  digest: string;
  expectedCursor: string;
  plan: RequirementCommitPlan;
}>;

export type DeploymentCommitInput = Readonly<{
  partitionKey: string;
  subject: string;
  account: string;
  generation: number;
  mode: SourceCaptureMode;
  command: string;
  digest: string;
  expectedCursor: string;
  failedAfterMs: number | undefined;
  plan: DeploymentCommitPlan | Readonly<{ kind: 'read-failed'; status: 'invalid' | 'unavailable' | 'incomplete' }>;
}>;

export type Req050GateResult =
  | Readonly<{ status: 'ok' }>
  | Readonly<{ status: 'unavailable' | 'account-mismatch' | 'stale-generation' | 'invalid' }>;
export type Req050GrantResult =
  | Readonly<{ status: 'ok' }>
  | Readonly<{ status: 'invalid' | 'unavailable' }>;
export type Req050ReceiptLookup =
  | SourceReceiptView
  | Readonly<{ status: 'not-found' | 'unavailable' }>;
export type Req050NotificationList =
  | Readonly<{ status: 'ok'; notifications: readonly SourceNotificationView[] }>
  | Readonly<{ status: 'unavailable' }>;
export type Req050SituationRead =
  | SituationSourceSnapshot
  | Readonly<{ status: 'unavailable' }>;

const packageId = 'worknerve.req050.synthetic';
const packageVersion = '1.0.0';
const instanceId = 'instance-a';

export const req050RequirementUnit: SourceUnitIdentity = Object.freeze({
  packageId,
  packageVersion,
  instanceId,
  sourceInstanceId: 'synthetic-requirements',
  stream: 'requirements',
  capability: 'requirements.read',
  scope: 'workspace-a',
  cursorContractVersion: 'req-pagination/v1'
});

export const req050DeploymentUnit: SourceUnitIdentity = Object.freeze({
  packageId,
  packageVersion,
  instanceId,
  sourceInstanceId: 'synthetic-deployments',
  stream: 'deployments',
  capability: 'deployment.read',
  scope: 'environment-prod',
  cursorContractVersion: 'deployment-pages/v1'
});

const requirementAccount = 'acct-req-7';
const deploymentAccount = 'acct-dep-3';
const requirementBaseline = 'req-c0';
const deploymentBaseline = 'dep-c0';
const requirementKey = sourcePartitionKey(req050RequirementUnit) as string;
const deploymentKey = sourcePartitionKey(req050DeploymentUnit) as string;
const initialSubject = 'A';
const initialRequirement = 'REQ-050';
const initialPlannedDate = '2026-12-18';
const approvedDeploymentGroups = JSON.stringify(['deployment-run-fact']);

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
}

function isRole(value: unknown): value is SourceRole {
  return value === 'requirements' || value === 'deployments';
}

function isMode(value: unknown): value is SourceCaptureMode {
  return value === 'live' || value === 'backfill';
}

function rollback(database: Req050Database) {
  if (database.isTransaction) database.exec('ROLLBACK');
}

function normalizeCoverage(value: unknown): 'complete' | 'partial' | 'unknown' {
  return value === 'complete' || value === 'partial' ? value : 'unknown';
}

function parseApprovedGroups(value: unknown): string[] {
  if (typeof value !== 'string') return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter(isNonEmptyString) : [];
  } catch {
    return [];
  }
}

function seed(database: Req050Database, createRisk: () => ReturnType<typeof createRiskOwner>) {
  const initialized = database.prepare(
    "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'source_partition'"
  ).get() !== undefined;
  database.exec('BEGIN IMMEDIATE');
  try {
    database.exec(`
    CREATE TABLE IF NOT EXISTS source_partition (
      partition_key TEXT PRIMARY KEY,
      role TEXT NOT NULL UNIQUE CHECK (role IN ('requirements', 'deployments')),
      package_id TEXT NOT NULL,
      package_version TEXT NOT NULL,
      instance_id TEXT NOT NULL,
      source_instance_id TEXT NOT NULL,
      stream TEXT NOT NULL,
      capability TEXT NOT NULL,
      scope TEXT NOT NULL,
      cursor_contract_version TEXT NOT NULL,
      account_id TEXT NOT NULL,
      authorization_generation INTEGER NOT NULL CHECK (authorization_generation >= 1),
      access_epoch TEXT NOT NULL,
      approved_groups TEXT NOT NULL,
      baseline_cursor TEXT NOT NULL,
      parent_cursor TEXT NOT NULL,
      coverage TEXT NOT NULL CHECK (coverage IN ('unknown', 'partial', 'complete')),
      checkpoint_version INTEGER NOT NULL CHECK (checkpoint_version >= 0),
      last_successful_read_at TEXT,
      last_complete_at TEXT,
      last_observed_at TEXT,
      last_commit_id TEXT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS source_grant (
      subject TEXT NOT NULL,
      partition_key TEXT NOT NULL REFERENCES source_partition(partition_key) ON DELETE RESTRICT,
      PRIMARY KEY (subject, partition_key)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS requirement_fact (
      partition_key TEXT NOT NULL REFERENCES source_partition(partition_key) ON DELETE RESTRICT,
      requirement_id TEXT NOT NULL,
      original TEXT NOT NULL,
      planned_date TEXT NOT NULL,
      source_version INTEGER NOT NULL CHECK (source_version >= 0),
      observed_at TEXT,
      updated_seq INTEGER,
      PRIMARY KEY (partition_key, requirement_id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS deployment_run_fact (
      partition_key TEXT NOT NULL REFERENCES source_partition(partition_key) ON DELETE RESTRICT,
      run_id TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('running', 'succeeded', 'failed')),
      source_version INTEGER NOT NULL CHECK (source_version >= 1),
      observed_at TEXT NOT NULL,
      updated_seq INTEGER,
      PRIMARY KEY (partition_key, run_id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS source_event (
      seq INTEGER PRIMARY KEY,
      partition_key TEXT NOT NULL REFERENCES source_partition(partition_key) ON DELETE RESTRICT,
      occurrence_key TEXT NOT NULL,
      event_type TEXT NOT NULL CHECK (event_type IN ('reschedule', 'deployment-status')),
      entity_id TEXT NOT NULL,
      prior_state TEXT,
      next_state TEXT NOT NULL,
      observed_at TEXT NOT NULL,
      delivery TEXT NOT NULL CHECK (delivery IN ('live', 'backfill')),
      cause TEXT NOT NULL CHECK (cause IN ('business', 'backfill')),
      commit_id TEXT NOT NULL,
      UNIQUE (partition_key, occurrence_key)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS source_notification (
      seq INTEGER PRIMARY KEY REFERENCES source_event(seq) ON DELETE RESTRICT,
      partition_key TEXT NOT NULL REFERENCES source_partition(partition_key) ON DELETE RESTRICT,
      occurrence_key TEXT NOT NULL,
      run_id TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status = 'failed'),
      observed_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS source_receipt (
      partition_key TEXT NOT NULL REFERENCES source_partition(partition_key) ON DELETE RESTRICT,
      command TEXT NOT NULL CHECK (length(command) > 0),
      digest TEXT NOT NULL,
      plan_digest TEXT NOT NULL,
      outcome TEXT NOT NULL CHECK (outcome IN ('complete', 'partial')),
      coverage TEXT NOT NULL CHECK (coverage IN ('complete', 'partial')),
      generation INTEGER NOT NULL CHECK (generation >= 1),
      access_epoch TEXT NOT NULL CHECK (length(access_epoch) > 0),
      token TEXT NOT NULL UNIQUE,
      seq INTEGER REFERENCES source_event(seq) ON DELETE RESTRICT,
      committed_cursor TEXT NOT NULL,
      PRIMARY KEY (partition_key, command),
      CHECK ((outcome = 'complete' AND coverage = 'complete') OR (outcome = 'partial' AND coverage = 'partial'))
    ) STRICT;
    `);
    const missing = seedRiskSchema(database, deploymentKey);
    if (!initialized) {
      const insertPartition = database.prepare(`
        INSERT INTO source_partition(
          partition_key, role, package_id, package_version, instance_id,
          source_instance_id, stream, capability, scope, cursor_contract_version,
          account_id, authorization_generation, access_epoch, approved_groups,
          baseline_cursor, parent_cursor, coverage, checkpoint_version
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      insertPartition.run(
        requirementKey, 'requirements', req050RequirementUnit.packageId, req050RequirementUnit.packageVersion,
        req050RequirementUnit.instanceId, req050RequirementUnit.sourceInstanceId, req050RequirementUnit.stream,
        req050RequirementUnit.capability, req050RequirementUnit.scope, req050RequirementUnit.cursorContractVersion,
        requirementAccount, 1, 'req050:requirements:g1', JSON.stringify([]),
        requirementBaseline, requirementBaseline, 'unknown', 0
      );
      insertPartition.run(
        deploymentKey, 'deployments', req050DeploymentUnit.packageId, req050DeploymentUnit.packageVersion,
        req050DeploymentUnit.instanceId, req050DeploymentUnit.sourceInstanceId, req050DeploymentUnit.stream,
        req050DeploymentUnit.capability, req050DeploymentUnit.scope, req050DeploymentUnit.cursorContractVersion,
        deploymentAccount, 1, 'req050:deployments:g1', approvedDeploymentGroups,
        deploymentBaseline, deploymentBaseline, 'unknown', 0
      );
      database.prepare(
        'INSERT INTO requirement_fact(partition_key, requirement_id, original, planned_date, source_version, observed_at, updated_seq) ' +
        'VALUES (?, ?, ?, ?, ?, NULL, NULL)'
      ).run(requirementKey, initialRequirement, initialPlannedDate, initialPlannedDate, 0);
      const insertGrant = database.prepare('INSERT INTO source_grant(subject, partition_key) VALUES (?, ?)');
      insertGrant.run(initialSubject, requirementKey);
      insertGrant.run(initialSubject, deploymentKey);
    }
    const risk = createRisk();
    risk.refresh(missing);
    database.exec('COMMIT');
    return risk;
  } catch (error) {
    rollback(database);
    throw error;
  }
}

export function createReq050Store(database: Req050Database, riskDomain: RiskDomainPort) {
  let closed = false;
  const risk = seed(database, () => createRiskOwner({
    database,
    deploymentKey,
    requirementKey,
    isClosed: () => closed,
    domain: riskDomain
  }));

  const selectPartitionByKey = database.prepare('SELECT * FROM source_partition WHERE partition_key = ?');
  const selectPartitionByRole = database.prepare('SELECT * FROM source_partition WHERE role = ?');
  const selectGrant = database.prepare('SELECT 1 AS allowed FROM source_grant WHERE subject = ? AND partition_key = ?');
  const selectRecoveryFenceMarker = database.prepare('SELECT 1 AS present FROM recovery_fence LIMIT 1');
  const selectRecoveryFencedIntentMarker = database.prepare('SELECT 1 AS present FROM recovery_fenced_intent LIMIT 1');
  const selectMissingAcceptanceMarker = database.prepare('SELECT 1 AS present FROM recovery_missing_acceptance LIMIT 1');
  const selectRecoveryIntentReasonMarker = database.prepare(
    "SELECT 1 AS present FROM risk_intent WHERE cancel_reason LIKE 'recovery-%' LIMIT 1"
  );
  const selectRecoveryDueReasonMarker = database.prepare(
    "SELECT 1 AS present FROM risk_due WHERE cancel_reason LIKE 'recovery-%' LIMIT 1"
  );
  const selectReceipt = database.prepare(
    'SELECT digest, plan_digest, outcome, coverage, generation, access_epoch, token, seq, committed_cursor ' +
    'FROM source_receipt WHERE partition_key = ? AND command = ?'
  );
  const insertReceipt = database.prepare(
    'INSERT INTO source_receipt(partition_key, command, digest, plan_digest, outcome, coverage, generation, access_epoch, token, seq, committed_cursor) ' +
    'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const selectRequirementFact = database.prepare(
    'SELECT original, planned_date, source_version, updated_seq FROM requirement_fact WHERE partition_key = ? AND requirement_id = ?'
  );
  const updateRequirementFact = database.prepare(
    'UPDATE requirement_fact SET planned_date = ?, source_version = ?, observed_at = ?, updated_seq = ? ' +
    'WHERE partition_key = ? AND requirement_id = ? AND source_version = ?'
  );
  const selectRescheduleEvents = database.prepare(
    "SELECT prior_state AS prior, next_state AS next FROM source_event WHERE partition_key = ? AND event_type = 'reschedule' ORDER BY seq"
  );
  const selectDeploymentRun = database.prepare(
    'SELECT status, source_version, observed_at, updated_seq FROM deployment_run_fact WHERE partition_key = ? AND run_id = ?'
  );
  const insertDeploymentRun = database.prepare(
    'INSERT INTO deployment_run_fact(partition_key, run_id, status, source_version, observed_at, updated_seq) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const updateDeploymentRun = database.prepare(
    'UPDATE deployment_run_fact SET status = ?, source_version = ?, observed_at = ?, updated_seq = ? ' +
    'WHERE partition_key = ? AND run_id = ? AND source_version = ?'
  );
  const selectDeploymentRuns = database.prepare(
    'SELECT run_id, status, source_version, observed_at FROM deployment_run_fact WHERE partition_key = ? ORDER BY run_id'
  );
  const selectOccurrence = database.prepare(
    'SELECT seq FROM source_event WHERE partition_key = ? AND occurrence_key = ?'
  );
  const selectNextSequence = database.prepare('SELECT coalesce(max(seq), 0) + 1 AS seq FROM source_event');
  const insertEvent = database.prepare(
    'INSERT INTO source_event(seq, partition_key, occurrence_key, event_type, entity_id, prior_state, next_state, observed_at, delivery, cause, commit_id) ' +
    'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const insertNotification = database.prepare(
    "INSERT INTO source_notification(seq, partition_key, occurrence_key, run_id, status, observed_at) VALUES (?, ?, ?, ?, 'failed', ?)"
  );
  const selectNotifications = database.prepare(
    'SELECT seq, occurrence_key, run_id, status, observed_at FROM source_notification WHERE partition_key = ? ORDER BY seq'
  );
  const updatePartitionComplete = database.prepare(
    "UPDATE source_partition SET parent_cursor = ?, coverage = 'complete', checkpoint_version = checkpoint_version + 1, " +
    'last_successful_read_at = ?, last_complete_at = ?, last_observed_at = ?, last_commit_id = ? ' +
    'WHERE partition_key = ? AND parent_cursor = ?'
  );
  const updatePartitionPartial = database.prepare(
    "UPDATE source_partition SET coverage = 'partial', checkpoint_version = checkpoint_version + 1, " +
    'last_observed_at = ?, last_commit_id = ? WHERE partition_key = ? AND parent_cursor = ?'
  );
  const deleteGrant = database.prepare('DELETE FROM source_grant WHERE subject = ? AND partition_key = ?');
  const insertGrant = database.prepare('INSERT INTO source_grant(subject, partition_key) VALUES (?, ?)');
  const updatePartitionReset = database.prepare(
    "UPDATE source_partition SET authorization_generation = ?, access_epoch = ?, parent_cursor = ?, coverage = 'unknown', " +
    'checkpoint_version = checkpoint_version + 1, last_successful_read_at = NULL, last_complete_at = NULL, ' +
    'last_observed_at = NULL, last_commit_id = NULL WHERE partition_key = ?'
  );

  function authorizedPartition(subject: string, role: SourceRole): Row | undefined {
    if (closed || !isNonEmptyString(subject)) return undefined;
    const partition = selectPartitionByRole.get(role) as Row | undefined;
    if (!partition || !selectGrant.get(subject, String(partition.partition_key))) return undefined;
    return partition;
  }

  function replayResult(
    prior: Row,
    command: string,
    digest: string,
    planDigest: string
  ): SourceCommitResult {
    if (String(prior.digest) !== digest || String(prior.plan_digest) !== planDigest) {
      return { status: 'conflict' };
    }
    return {
      status: 'ok',
      outcome: prior.outcome === 'partial' ? 'partial' : 'complete',
      command,
      digest,
      token: String(prior.token),
      replayed: true,
      cursor: String(prior.committed_cursor),
      // A replay reports the receipt's own committed outcome/coverage/cursor,
      // never the current partition row's later or reset coverage (F3).
      coverage: prior.coverage === 'partial' ? 'partial' : 'complete',
      events: 0,
      notifications: 0
    };
  }

  return {
    // Owned Perception risk episodes/due/intents (#67). Same private handle and
    // owner transactions as the synthetic sources above.
    risk,

    // Authority-first precheck so the trusted composition never interprets an
    // untrusted read unit for an unauthorized/revoked/wrong-generation caller.
    // The write transaction repeats every check authoritatively.
    gate(request: Readonly<{
      role: SourceRole;
      partitionKey: string;
      subject: string;
      account: string;
      generation: number;
    }>): Req050GateResult {
      if (closed) return { status: 'unavailable' };
      if (!request || !isRole(request.role) || !isNonEmptyString(request.partitionKey) ||
          !isNonEmptyString(request.subject) || !isNonEmptyString(request.account) ||
          !isPositiveInteger(request.generation)) {
        return { status: 'invalid' };
      }
      database.exec('BEGIN');
      try {
        const partition = selectPartitionByKey.get(request.partitionKey) as Row | undefined;
        let result: Req050GateResult;
        if (!partition || partition.role !== request.role) result = { status: 'unavailable' };
        else if (!selectGrant.get(request.subject, request.partitionKey)) result = { status: 'unavailable' };
        else if (String(partition.account_id) !== request.account) result = { status: 'account-mismatch' };
        else if (Number(partition.authorization_generation) !== request.generation) {
          result = { status: 'stale-generation' };
        } else result = { status: 'ok' };
        database.exec('COMMIT');
        return result;
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    commitRequirement(input: RequirementCommitInput): SourceCommitResult {
      if (closed) return { status: 'unavailable' };
      if (!input || !isNonEmptyString(input.partitionKey) || !isNonEmptyString(input.subject) ||
          !isNonEmptyString(input.account) || !isNonEmptyString(input.command) ||
          !isNonEmptyString(input.digest) || !isNonEmptyString(input.expectedCursor) ||
          !isPositiveInteger(input.generation) || !isMode(input.mode) ||
          !input.plan || input.plan.kind !== 'requirement-complete') {
        return { status: 'invalid' };
      }
      const { plan } = input;
      if (!isNonEmptyString(plan.requirementId) || !isNonEmptyString(plan.plannedDate) ||
          !isPositiveInteger(plan.revision) || !isNonEmptyString(plan.observedAt) ||
          !isNonEmptyString(plan.terminalCursor) || !isNonEmptyString(plan.planDigest)) {
        return { status: 'invalid' };
      }
      database.exec('BEGIN IMMEDIATE');
      try {
        const partition = selectPartitionByKey.get(input.partitionKey) as Row | undefined;
        if (!partition || partition.role !== 'requirements') { rollback(database); return { status: 'unavailable' }; }
        if (!selectGrant.get(input.subject, input.partitionKey)) { rollback(database); return { status: 'unavailable' }; }
        if (String(partition.account_id) !== input.account) { rollback(database); return { status: 'account-mismatch' }; }
        if (Number(partition.authorization_generation) !== input.generation) {
          rollback(database);
          return { status: 'stale-generation' };
        }
        const prior = selectReceipt.get(input.partitionKey, input.command) as Row | undefined;
        if (prior) {
          database.exec('COMMIT');
          // A receipt only proves a committed outcome under its own
          // authorization generation/epoch. After revoke+regrant the same
          // command id/digest cannot replay an old cursor/outcome (F2).
          if (Number(prior.generation) !== input.generation ||
              String(prior.access_epoch) !== String(partition.access_epoch)) {
            return { status: 'stale-generation' };
          }
          return replayResult(prior, input.command, input.digest, plan.planDigest);
        }
        if (String(partition.parent_cursor) !== input.expectedCursor) {
          rollback(database);
          return { status: 'stale-cursor' };
        }
        const fact = selectRequirementFact.get(input.partitionKey, plan.requirementId) as Row | undefined;
        if (!fact) { rollback(database); return { status: 'unavailable' }; }
        const version = Number(fact.source_version);
        const currentDate = String(fact.planned_date);
        if (plan.revision < version) { rollback(database); return { status: 'stale-version' }; }
        if (plan.revision === version && plan.plannedDate !== currentDate) {
          rollback(database);
          return { status: 'conflict' };
        }
        const token = globalThis.crypto.randomUUID();
        let events = 0;
        let lastSeq: number | null = null;
        const previousUpdatedSeq = fact.updated_seq === null || fact.updated_seq === undefined
          ? null : Number(fact.updated_seq);
        if (plan.revision > version) {
          // A higher revision with an unchanged plan date is a knowledge
          // refresh, not a new business event: keep the audit link to the
          // previously committed reschedule event (F4).
          let updatedSeq: number | null = previousUpdatedSeq;
          if (plan.plannedDate !== currentDate) {
            const occurrenceKey = 'reschedule:' + currentDate + '->' + plan.plannedDate + ':v' + String(plan.revision);
            const existingOccurrence = selectOccurrence.get(input.partitionKey, occurrenceKey) as Row | undefined;
            if (!existingOccurrence) {
              const seq = Number((selectNextSequence.get() as Row).seq);
              insertEvent.run(
                seq, input.partitionKey, occurrenceKey, 'reschedule', plan.requirementId,
                currentDate, plan.plannedDate, plan.observedAt, input.mode,
                input.mode === 'live' ? 'business' : 'backfill', token
              );
              events += 1;
              lastSeq = seq;
              updatedSeq = seq;
            }
          }
          const changed = updateRequirementFact.run(
            plan.plannedDate, plan.revision, plan.observedAt, updatedSeq,
            input.partitionKey, plan.requirementId, version
          );
          if (Number(changed.changes) !== 1) { rollback(database); return { status: 'conflict' }; }
        }
        const advanced = updatePartitionComplete.run(
          plan.terminalCursor, plan.observedAt, plan.observedAt, plan.observedAt, token,
          input.partitionKey, input.expectedCursor
        );
        if (Number(advanced.changes) !== 1) { rollback(database); return { status: 'stale-cursor' }; }
        insertReceipt.run(
          input.partitionKey, input.command, input.digest, plan.planDigest,
          'complete', 'complete', input.generation, String(partition.access_epoch),
          token, lastSeq, plan.terminalCursor
        );
        database.exec('COMMIT');
        return {
          status: 'ok', outcome: 'complete', command: input.command, digest: input.digest,
          token, replayed: false, cursor: plan.terminalCursor, coverage: 'complete',
          events, notifications: 0
        };
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    commitDeployment(input: DeploymentCommitInput): SourceCommitResult {
      if (closed) return { status: 'unavailable' };
      if (!input || !isNonEmptyString(input.partitionKey) || !isNonEmptyString(input.subject) ||
          !isNonEmptyString(input.account) || !isNonEmptyString(input.command) ||
          !isNonEmptyString(input.digest) || !isNonEmptyString(input.expectedCursor) ||
          !isPositiveInteger(input.generation) || !isMode(input.mode) || !input.plan ||
          (input.plan.kind !== 'read-failed' && (input.plan.kind !== 'deployment-partial' ||
          !isNonEmptyString(input.plan.observedAt) || !isNonEmptyString(input.plan.planDigest)))) {
        return { status: 'invalid' };
      }
      const { plan } = input;
      database.exec('BEGIN IMMEDIATE');
      try {
        const partition = selectPartitionByKey.get(input.partitionKey) as Row | undefined;
        if (!partition || partition.role !== 'deployments') { rollback(database); return { status: 'unavailable' }; }
        if (!selectGrant.get(input.subject, input.partitionKey)) { rollback(database); return { status: 'unavailable' }; }
        if (String(partition.account_id) !== input.account) { rollback(database); return { status: 'account-mismatch' }; }
        if (Number(partition.authorization_generation) !== input.generation) {
          rollback(database);
          return { status: 'stale-generation' };
        }
        const prior = selectReceipt.get(input.partitionKey, input.command) as Row | undefined;
        if (plan.kind === 'read-failed') {
          // Failed acquisition affects the live risk proof only. Never let a
          // late request or a replay disturb an already committed observation.
          if (!prior && input.mode === 'live' && String(partition.parent_cursor) === input.expectedCursor) {
            risk.interrupt(input.failedAfterMs);
          }
          database.exec('COMMIT');
          return { status: plan.status };
        }
        if (prior) {
          database.exec('COMMIT');
          if (Number(prior.generation) !== input.generation ||
              String(prior.access_epoch) !== String(partition.access_epoch)) {
            return { status: 'stale-generation' };
          }
          return replayResult(prior, input.command, input.digest, plan.planDigest);
        }
        if (String(partition.parent_cursor) !== input.expectedCursor) {
          rollback(database);
          return { status: 'stale-cursor' };
        }
        const approved = new Set(parseApprovedGroups(partition.approved_groups));
        // deployment.read is ordinary pagination without a consistency proof
        // or approved segment cursor: every read, including status=ok with all
        // pages present, commits only approved independent positive groups as
        // partial. Nothing else is ever persisted and the parent cursor never
        // advances here (F1).
        const eligible = plan.groups.filter(group => approved.has(group.groupKey));
        if (eligible.length === 0) {
          // The failed read of this authorized partition is still real. No
          // unapproved item is committed or used to confirm any target.
          if (input.failedAfterMs !== undefined && input.mode === 'live') risk.interrupt(input.failedAfterMs);
          database.exec('COMMIT');
          return { status: 'not-approved' };
        }
        const candidates = eligible.flatMap(group => [...group.candidates]);
        const token = globalThis.crypto.randomUUID();
        let events = 0;
        let notifications = 0;
        let lastSeq: number | null = null;

        for (const candidate of candidates) {
          const existing = selectDeploymentRun.get(input.partitionKey, candidate.runId) as Row | undefined;
          const priorStatus = existing ? String(existing.status) : null;
          const priorVersion = existing ? Number(existing.source_version) : -1;
          if (existing && priorVersion > candidate.sourceVersion) {
            rollback(database);
            return { status: 'stale-version' };
          }
          if (existing && priorVersion === candidate.sourceVersion) {
            if (priorStatus !== candidate.status) { rollback(database); return { status: 'conflict' }; }
            continue;
          }
          const statusChanged = existing === undefined || priorStatus !== candidate.status;
          let eventSeq: number | null = null;
          if (statusChanged) {
            const occurrenceKey = 'run:' + candidate.runId + ':status:' + candidate.status + ':v' + String(candidate.sourceVersion);
            const occurrence = selectOccurrence.get(input.partitionKey, occurrenceKey) as Row | undefined;
            if (!occurrence) {
              const seq = Number((selectNextSequence.get() as Row).seq);
              insertEvent.run(
                seq, input.partitionKey, occurrenceKey, 'deployment-status', candidate.runId,
                priorStatus, candidate.status, candidate.observedAt, input.mode,
                input.mode === 'live' ? 'business' : 'backfill', token
              );
              eventSeq = seq;
              lastSeq = seq;
              events += 1;
              if (candidate.status === 'failed' && input.mode === 'live') {
                insertNotification.run(seq, input.partitionKey, occurrenceKey, candidate.runId, candidate.observedAt);
                notifications += 1;
              }
            }
          }
          if (existing) {
            const previousUpdatedSeq = existing.updated_seq === null || existing.updated_seq === undefined
              ? null : Number(existing.updated_seq);
            const changed = updateDeploymentRun.run(
              candidate.status, candidate.sourceVersion, candidate.observedAt,
              eventSeq ?? previousUpdatedSeq, input.partitionKey, candidate.runId, priorVersion
            );
            if (Number(changed.changes) !== 1) { rollback(database); return { status: 'conflict' }; }
          } else {
            insertDeploymentRun.run(
              input.partitionKey, candidate.runId, candidate.status, candidate.sourceVersion,
              candidate.observedAt, eventSeq
            );
          }
        }

        const marked = updatePartitionPartial.run(
          plan.observedAt, token, input.partitionKey, input.expectedCursor
        );
        if (Number(marked.changes) !== 1) { rollback(database); return { status: 'stale-cursor' }; }
        risk.observe(candidates, input.generation, input.mode, input.failedAfterMs);
        const outcome = 'partial' as const;
        const committedCursor = String(partition.parent_cursor);
        insertReceipt.run(
          input.partitionKey, input.command, input.digest, plan.planDigest,
          outcome, 'partial', input.generation, String(partition.access_epoch),
          token, lastSeq, committedCursor
        );
        database.exec('COMMIT');
        return {
          status: 'ok', outcome, command: input.command, digest: input.digest,
          token, replayed: false, cursor: committedCursor,
          coverage: 'partial',
          events, notifications
        };
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    checkpoint(request: Readonly<{ subject: string; source: SourceRole }>): SourceCheckpointView | Readonly<{ status: 'unavailable' }> {
      if (!request || !isRole(request.source)) return { status: 'unavailable' };
      database.exec('BEGIN');
      try {
        const partition = authorizedPartition(request.subject, request.source);
        if (!partition) { database.exec('COMMIT'); return { status: 'unavailable' }; }
        const result: SourceCheckpointView = {
          status: 'ok',
          source: request.source,
          account: String(partition.account_id),
          generation: Number(partition.authorization_generation),
          cursor: String(partition.parent_cursor),
          coverage: normalizeCoverage(partition.coverage),
          checkpointVersion: Number(partition.checkpoint_version),
          approvedGroups: parseApprovedGroups(partition.approved_groups),
          lastSuccessfulReadAt: partition.last_successful_read_at === null || partition.last_successful_read_at === undefined
            ? null : String(partition.last_successful_read_at),
          lastCompleteAt: partition.last_complete_at === null || partition.last_complete_at === undefined
            ? null : String(partition.last_complete_at),
          lastObservedAt: partition.last_observed_at === null || partition.last_observed_at === undefined
            ? null : String(partition.last_observed_at),
          lastCommitId: partition.last_commit_id === null || partition.last_commit_id === undefined
            ? null : String(partition.last_commit_id)
        };
        database.exec('COMMIT');
        return result;
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    receipt(request: Readonly<{ subject: string; source: SourceRole; commandId: string }>): Req050ReceiptLookup {
      if (!request || !isRole(request.source) || !isNonEmptyString(request.commandId)) {
        return { status: 'unavailable' };
      }
      database.exec('BEGIN');
      try {
        const partition = authorizedPartition(request.subject, request.source);
        if (!partition) { database.exec('COMMIT'); return { status: 'unavailable' }; }
        const row = selectReceipt.get(String(partition.partition_key), request.commandId) as Row | undefined;
        database.exec('COMMIT');
        if (!row) return { status: 'not-found' };
        // A receipt from an older authorization generation/epoch is not proof
        // under the current basis and its old committed cursor must not be
        // mistaken for the current watermark (F2).
        if (Number(row.generation) !== Number(partition.authorization_generation) ||
            String(row.access_epoch) !== String(partition.access_epoch)) {
          return { status: 'stale-generation' };
        }
        return {
          status: 'ok',
          source: request.source,
          command: request.commandId,
          digest: String(row.digest),
          outcome: row.outcome === 'partial' ? 'partial' : 'complete',
          coverage: row.coverage === 'partial' ? 'partial' : 'complete',
          generation: Number(row.generation),
          accessEpoch: String(row.access_epoch),
          committedCursor: String(row.committed_cursor),
          token: String(row.token),
          seq: row.seq === null || row.seq === undefined ? null : Number(row.seq)
        };
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    notifications(request: Readonly<{ subject: string; source: SourceRole }>): Req050NotificationList {
      if (!request || !isRole(request.source)) return { status: 'unavailable' };
      database.exec('BEGIN');
      try {
        const partition = authorizedPartition(request.subject, request.source);
        if (!partition) { database.exec('COMMIT'); return { status: 'unavailable' }; }
        const rows = selectNotifications.all(String(partition.partition_key)) as Row[];
        database.exec('COMMIT');
        return {
          status: 'ok',
          notifications: rows.map(row => Object.freeze({
            seq: Number(row.seq),
            occurrenceKey: String(row.occurrence_key),
            runId: String(row.run_id),
            status: 'failed' as const,
            observedAt: String(row.observed_at)
          }))
        };
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    readSituationSnapshot(request: Readonly<{ subject: string; requirementId: string }>): Req050SituationRead {
      if (closed || !request || !isNonEmptyString(request.subject) ||
          !isNonEmptyString(request.requirementId)) {
        return { status: 'unavailable' };
      }
      database.exec('BEGIN');
      try {
        const requirementPartition = authorizedPartition(request.subject, 'requirements');
        const deploymentPartition = authorizedPartition(request.subject, 'deployments');
        if (!requirementPartition || !deploymentPartition) {
          database.exec('COMMIT');
          return { status: 'unavailable' };
        }
        const requirementPartitionKey = String(requirementPartition.partition_key);
        const deploymentPartitionKey = String(deploymentPartition.partition_key);
        const fact = selectRequirementFact.get(requirementPartitionKey, request.requirementId) as Row | undefined;
        if (!fact) { database.exec('COMMIT'); return { status: 'unavailable' }; }
        const occurrences = (selectRescheduleEvents.all(requirementPartitionKey) as Row[]).map(row => Object.freeze({
          prior: String(row.prior),
          next: String(row.next)
        }));
        const runs = (selectDeploymentRuns.all(deploymentPartitionKey) as Row[]).map(row => Object.freeze({
          runId: String(row.run_id),
          status: String(row.status) as 'running' | 'succeeded' | 'failed',
          sourceVersion: Number(row.source_version),
          observedAt: String(row.observed_at)
        }));
        const snapshot: SituationSourceSnapshot = Object.freeze({
          status: 'ok' as const,
          requirementId: request.requirementId,
          schedule: Object.freeze({
            original: String(fact.original),
            plannedDate: String(fact.planned_date),
            occurrences: Object.freeze(occurrences),
            coverage: normalizeCoverage(requirementPartition.coverage)
          }),
          deployment: Object.freeze({
            coverage: normalizeCoverage(deploymentPartition.coverage),
            lastCompleteAt: deploymentPartition.last_complete_at === null || deploymentPartition.last_complete_at === undefined
              ? null : String(deploymentPartition.last_complete_at),
            lastObservedAt: deploymentPartition.last_observed_at === null || deploymentPartition.last_observed_at === undefined
              ? null : String(deploymentPartition.last_observed_at),
            runs: Object.freeze(runs)
          })
        });
        database.exec('COMMIT');
        return snapshot;
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    revoke(request: Readonly<{ subject: string; source: SourceRole; at?: string }>): Req050GrantResult {
      if (closed) return { status: 'unavailable' };
      if (!request || !isNonEmptyString(request.subject) || !isRole(request.source)) {
        return { status: 'invalid' };
      }
      database.exec('BEGIN IMMEDIATE');
      try {
        const partition = selectPartitionByRole.get(request.source) as Row | undefined;
        if (!partition) { rollback(database); return { status: 'unavailable' }; }
        const partitionKey = String(partition.partition_key);
        const removed = deleteGrant.run(request.subject, partitionKey);
        if (Number(removed.changes) > 0) {
          const generation = Number(partition.authorization_generation) + 1;
          const cursor = String(partition.baseline_cursor) + ':g' + String(generation);
          updatePartitionReset.run(
            generation, 'req050:' + request.source + ':g' + String(generation), cursor, partitionKey
          );
          // Revocation is an immediate personal safety stop for deployment risk:
          // the same transaction cancels scheduled due and undelivered intents.
          revokeRiskSubject(database, request.subject, request.at);
        }
        database.exec('COMMIT');
        return { status: 'ok' };
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    grant(request: Readonly<{ subject: string; source: SourceRole }>): Req050GrantResult {
      if (closed) return { status: 'unavailable' };
      if (!request || !isNonEmptyString(request.subject) || !isRole(request.source)) {
        return { status: 'invalid' };
      }
      database.exec('BEGIN IMMEDIATE');
      try {
        const partition = selectPartitionByRole.get(request.source) as Row | undefined;
        if (!partition) { rollback(database); return { status: 'unavailable' }; }
        const partitionKey = String(partition.partition_key);
        if (selectGrant.get(request.subject, partitionKey)) {
          database.exec('COMMIT');
          return { status: 'ok' };
        }
        insertGrant.run(request.subject, partitionKey);
        const generation = Number(partition.authorization_generation) + 1;
        const cursor = String(partition.baseline_cursor) + ':g' + String(generation);
        updatePartitionReset.run(
          generation, 'req050:' + request.source + ':g' + String(generation), cursor, partitionKey
        );
        database.exec('COMMIT');
        return { status: 'ok' };
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    // Recovery-aware admission fence (#71 follow-up): durable no-replay
    // disposition for old reminders plus fresh source authorization generations.
    // Only subjects reconfirmed for scope 'REQ-050' receive new source grants;
    // all previous grants are removed and both partitions move to a new
    // generation/basis so later explicit business events can be re-read live.
    applyRecoveryFence(request: Readonly<{
      missingAcceptanceKeys: readonly string[];
      status: 'blocked' | 'fresh-baseline-only';
      recoveryIncarnation: number;
      continuity: 'verified' | 'unknown' | 'broken';
      reconfirmations: readonly Readonly<{ subject: string; scope: string }>[];
      gateJson: string;
      updatedAt: string;
    }>): Readonly<{ status: 'ok'; grantedSubjects: readonly string[] }> | Readonly<{ status: 'invalid' | 'unavailable' }> {
      if (closed) return { status: 'unavailable' };
      if (!request || typeof request !== 'object' ||
          (request.status !== 'blocked' && request.status !== 'fresh-baseline-only') ||
          !Number.isSafeInteger(request.recoveryIncarnation) || request.recoveryIncarnation < 1 ||
          (request.continuity !== 'verified' && request.continuity !== 'unknown' && request.continuity !== 'broken') ||
          typeof request.gateJson !== 'string' || !isNonEmptyString(request.updatedAt) ||
          !Array.isArray(request.reconfirmations)) return { status: 'invalid' };
      const canonical: { subject: string; scope: string }[] = [];
      const seen = new Set<string>();
      for (const entry of request.reconfirmations) {
        if (!entry || typeof entry !== 'object' || !isNonEmptyString(entry.subject) || !isNonEmptyString(entry.scope)) {
          return { status: 'invalid' };
        }
        const key = entry.subject + '\u0000' + entry.scope;
        if (!seen.has(key)) {
          seen.add(key);
          canonical.push({ subject: entry.subject, scope: entry.scope });
        }
      }
      canonical.sort((left, right) => left.subject.localeCompare(right.subject) || left.scope.localeCompare(right.scope));
      const grantedSubjects = [...new Set(
        canonical.filter(entry => entry.scope === 'REQ-050').map(entry => entry.subject)
      )].sort();
      database.exec('BEGIN IMMEDIATE');
      try {
        fenceRiskForRecovery(database, request.updatedAt, request.missingAcceptanceKeys);
        database.prepare(
          'INSERT INTO recovery_fence(id, status, recovery_incarnation, continuity, delivery, gate_json, updated_at) ' +
          "VALUES (1, ?, ?, ?, 'closed', ?, ?) ON CONFLICT(id) DO UPDATE SET status = excluded.status, " +
          'recovery_incarnation = excluded.recovery_incarnation, continuity = excluded.continuity, ' +
          'delivery = excluded.delivery, gate_json = excluded.gate_json, updated_at = excluded.updated_at'
        ).run(
          request.status, request.recoveryIncarnation, request.continuity,
          request.gateJson, request.updatedAt
        );
        for (const role of ['requirements', 'deployments'] as const) {
          const partition = selectPartitionByRole.get(role) as Row | undefined;
          if (!partition) { rollback(database); return { status: 'unavailable' }; }
          const partitionKey = String(partition.partition_key);
          const generation = Number(partition.authorization_generation) + 1;
          const cursor = String(partition.baseline_cursor) + ':g' + String(generation);
          updatePartitionReset.run(
            generation, 'req050:' + role + ':g' + String(generation), cursor, partitionKey
          );
        }
        database.prepare('DELETE FROM source_grant').run();
        for (const subject of grantedSubjects) {
          insertGrant.run(subject, requirementKey);
          insertGrant.run(subject, deploymentKey);
        }
        database.exec('COMMIT');
        return { status: 'ok' as const, grantedSubjects: Object.freeze(grantedSubjects) };
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    // Legacy runtime anti-bypass marker (#71 hardening): any durable recovery
    // fence/cancellation residue marks this REQ-050 database as recovery-managed.
    // A malformed/unreadable marker fails closed (returns true).
    hasRecoveryMarker(): boolean {
      if (closed) return true;
      try {
        return selectRecoveryFenceMarker.get() !== undefined ||
          selectRecoveryFencedIntentMarker.get() !== undefined ||
          selectMissingAcceptanceMarker.get() !== undefined ||
          selectRecoveryIntentReasonMarker.get() !== undefined ||
          selectRecoveryDueReasonMarker.get() !== undefined;
      } catch {
        return true;
      }
    },

    close() {
      if (closed) return;
      closed = true;
      database.close();
    }
  };
}
