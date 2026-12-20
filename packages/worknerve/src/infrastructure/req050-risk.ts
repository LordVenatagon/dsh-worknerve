import type {
  RiskIntentView,
  RiskProjection,
  RiskEvidenceView
} from '@worknerve/contracts/view';
import type { DeploymentCandidate, SourceCaptureMode } from '@worknerve/contracts/sources';
import {
  RISK_RULE_KEY,
  type ConfirmedRiskPolicy,
  type RiskDomainPort,
  type RiskDueRecord,
  type RiskEpisodeState,
  type RiskEvaluationInput,
  type RiskEvidenceEvent,
  type RiskIntentRecord,
  type RiskNewDuePlan,
  type RiskPriorState,
  type RiskSourceCondition,
  type RiskTargetFacts
} from '@worknerve/contracts/risk';

// Narrow SQLite persistence owner for Perception's synthetic REQ-050 risk
// episodes (#67). It lives inside the same trusted #66 database/connection so
// authorization revocation, source generation fences and perception state
// share one short owner transaction. Pure decisions stay in the domain module.

export interface RiskDatabase {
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

export type RiskEvaluationResult =
  | Readonly<{
      status: 'ok';
      subject: string;
      evaluatedAt: string;
      projection: RiskProjection;
      newCandidates: readonly RiskIntentView[];
    }>
  | Readonly<{ status: 'unavailable' | 'invalid' }>
  | Readonly<{ status: 'stale-due'; reason: string }>;

export type RiskProjectionRead =
  | RiskProjection
  | Readonly<{ status: 'unavailable' }>;

export type RiskDueList =
  | Readonly<{ status: 'ok'; dues: readonly RiskDueRecord[] }>
  | Readonly<{ status: 'unavailable' }>;

export type RiskCandidateList =
  | Readonly<{ status: 'ok'; candidates: readonly RiskIntentView[] }>
  | Readonly<{ status: 'unavailable' }>;

export type RiskHistory =
  | Readonly<{
      status: 'ok';
      episodes: readonly RiskEpisodeState[];
      dues: readonly RiskDueRecord[];
      intents: readonly RiskIntentRecord[];
    }>
  | Readonly<{ status: 'unavailable' }>;

export type RiskIntentCommandResult =
  | Readonly<{ status: 'ok'; intent: RiskIntentView }>
  | Readonly<{ status: 'conflict'; state: string }>
  | Readonly<{ status: 'not-found' | 'unavailable' | 'invalid' }>;

const fixedTimePattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

function normalizeFixedTime(value: unknown): Readonly<{ iso: string; ms: number }> | null {
  if (typeof value !== 'string' || !fixedTimePattern.test(value)) return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  return Object.freeze({ iso: new Date(ms).toISOString(), ms });
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function rollback(database: RiskDatabase) {
  if (database.isTransaction) database.exec('ROLLBACK');
}

const episodeColumns = [
  'subject', 'rule_key', 'target_id', 'episode_key', 'episode_seq',
  'profile_id', 'profile_version', 'role', 'trigger_kind', 'sustained_window_ms',
  'confirmation_ref', 'status', 'started_at_ms', 'started_at', 'continuity_since_ms',
  'continuity_since', 'continuity_interrupted', 'last_verified_at_ms', 'last_verified_at',
  'truth', 'truth_reason', 'coverage', 'last_evaluated_at_ms', 'last_evaluated_at',
  'ended_at_ms', 'ended_at', 'end_reason', 'cleared_at', 'revoked_at',
  'notice_barred', 'eligibility', 'priority', 'attention_reason', 'evidence_json'
] as const;
const episodeKeyColumns = new Set<string>(['subject', 'rule_key', 'target_id', 'episode_key']);

export function seedRiskSchema(database: RiskDatabase, deploymentKey: string) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS risk_subject_state (
      subject TEXT PRIMARY KEY,
      last_evaluated_at_ms INTEGER NOT NULL,
      last_evaluated_at TEXT NOT NULL,
      revision INTEGER NOT NULL CHECK (revision >= 1),
      deployment_generation INTEGER NOT NULL CHECK (deployment_generation >= 0),
      deployment_access_epoch TEXT NOT NULL,
      basis_coverage TEXT NOT NULL CHECK (basis_coverage IN ('partial', 'unknown'))
    ) STRICT;
    CREATE TABLE IF NOT EXISTS risk_episode (
      subject TEXT NOT NULL,
      rule_key TEXT NOT NULL CHECK (rule_key = 'execution-exception'),
      target_id TEXT NOT NULL,
      episode_key TEXT NOT NULL,
      episode_seq INTEGER NOT NULL CHECK (episode_seq >= 1),
      profile_id TEXT NOT NULL,
      profile_version INTEGER NOT NULL CHECK (profile_version >= 1),
      role TEXT NOT NULL CHECK (role IN ('initiator', 'tester')),
      trigger_kind TEXT NOT NULL CHECK (trigger_kind IN ('immediate', 'sustained')),
      sustained_window_ms INTEGER CHECK (sustained_window_ms IS NULL OR sustained_window_ms > 0),
      confirmation_ref TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('active', 'uncertain', 'cleared', 'revoked')),
      started_at_ms INTEGER NOT NULL,
      started_at TEXT NOT NULL,
      continuity_since_ms INTEGER,
      continuity_since TEXT,
      continuity_interrupted INTEGER NOT NULL CHECK (continuity_interrupted IN (0, 1)),
      last_verified_at_ms INTEGER,
      last_verified_at TEXT,
      truth TEXT NOT NULL CHECK (truth IN ('true', 'false', 'unknown')),
      truth_reason TEXT NOT NULL,
      coverage TEXT NOT NULL CHECK (coverage IN ('partial', 'unknown')),
      last_evaluated_at_ms INTEGER NOT NULL,
      last_evaluated_at TEXT NOT NULL,
      ended_at_ms INTEGER,
      ended_at TEXT,
      end_reason TEXT CHECK (end_reason IS NULL OR end_reason IN ('cleared', 'revoked')),
      cleared_at TEXT,
      revoked_at TEXT,
      notice_barred INTEGER NOT NULL CHECK (notice_barred IN (0, 1)),
      eligibility TEXT NOT NULL CHECK (eligibility IN ('eligible', 'deferred', 'unknown', 'suppressed', 'ended')),
      priority TEXT NOT NULL CHECK (priority IN ('urgent', 'attention', 'informational', 'none')),
      attention_reason TEXT NOT NULL,
      evidence_json TEXT NOT NULL,
      PRIMARY KEY (subject, rule_key, target_id, episode_key),
      UNIQUE (subject, target_id, episode_seq)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS risk_due (
      due_token TEXT PRIMARY KEY,
      work_key TEXT NOT NULL,
      subject TEXT NOT NULL,
      episode_key TEXT NOT NULL,
      profile_id TEXT NOT NULL,
      trigger_kind TEXT NOT NULL CHECK (trigger_kind IN ('immediate', 'sustained')),
      due_at_ms INTEGER NOT NULL,
      due_at TEXT NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('scheduled', 'fired', 'cancelled')),
      created_at_ms INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      updated_at_ms INTEGER NOT NULL,
      updated_at TEXT NOT NULL,
      cancel_reason TEXT,
      fired_at_ms INTEGER,
      fired_at TEXT,
      version INTEGER NOT NULL CHECK (version >= 1)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS risk_due_subject_idx ON risk_due(subject, state);
    CREATE TABLE IF NOT EXISTS risk_intent (
      intent_key TEXT PRIMARY KEY,
      subject TEXT NOT NULL,
      episode_key TEXT NOT NULL,
      target_id TEXT NOT NULL,
      rule_key TEXT NOT NULL CHECK (rule_key = 'execution-exception'),
      profile_id TEXT NOT NULL,
      profile_version INTEGER NOT NULL CHECK (profile_version >= 1),
      trigger_kind TEXT NOT NULL CHECK (trigger_kind IN ('immediate', 'sustained')),
      channel TEXT NOT NULL CHECK (channel = 'local-workbench-candidate'),
      status TEXT NOT NULL CHECK (status IN ('pending', 'claimed', 'accepted', 'failed', 'uncertain', 'cancelled')),
      priority TEXT NOT NULL CHECK (priority IN ('urgent', 'attention', 'informational', 'none')),
      reason_code TEXT NOT NULL,
      attempt_count INTEGER NOT NULL CHECK (attempt_count >= 0),
      version INTEGER NOT NULL CHECK (version >= 1),
      created_at_ms INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      updated_at_ms INTEGER NOT NULL,
      updated_at TEXT NOT NULL,
      accepted_at TEXT,
      cancelled_at TEXT,
      cancel_reason TEXT,
      UNIQUE (subject, episode_key, profile_id, trigger_kind, channel)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS risk_intent_subject_idx ON risk_intent(subject, status);
    CREATE TABLE IF NOT EXISTS risk_source_state (
      partition_key TEXT PRIMARY KEY,
      connectivity TEXT NOT NULL CHECK (connectivity IN ('connected', 'disconnected')),
      changed_at_ms INTEGER,
      changed_at TEXT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS risk_target_observation (
      target_id TEXT PRIMARY KEY,
      generation INTEGER NOT NULL,
      last_page_ms INTEGER,
      unconfirmed_at_ms INTEGER,
      needs_confirmation INTEGER NOT NULL CHECK (needs_confirmation IN (0,1)),
      reconfirmed_at_ms INTEGER
    ) STRICT;
    CREATE TABLE IF NOT EXISTS risk_source_interruption (
      partition_key TEXT PRIMARY KEY,
      reconnected_at_ms INTEGER,
      failed_after_ms INTEGER,
      read_failed INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE TABLE IF NOT EXISTS recovery_fence (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      status TEXT NOT NULL CHECK (status IN ('blocked', 'fresh-baseline-only')),
      recovery_incarnation INTEGER NOT NULL CHECK (recovery_incarnation >= 1),
      continuity TEXT NOT NULL CHECK (continuity IN ('verified', 'unknown', 'broken')),
      delivery TEXT NOT NULL CHECK (delivery = 'closed'),
      gate_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS recovery_fenced_intent (
      intent_key TEXT PRIMARY KEY,
      subject TEXT NOT NULL,
      prior_status TEXT NOT NULL CHECK (prior_status IN ('pending', 'claimed', 'accepted')),
      disposition TEXT NOT NULL CHECK (
        disposition IN ('held-unknown-no-auto-resend', 'uncertain-no-replay', 'history-only')
      ),
      cancel_reason TEXT,
      fenced_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS recovery_missing_acceptance (
      intent_key TEXT PRIMARY KEY,
      through_seq INTEGER NOT NULL
    ) STRICT;
  `);
  if (!database.prepare("SELECT 1 FROM pragma_table_info('risk_source_interruption') WHERE name='failed_after_ms'").get()) {
    database.exec('ALTER TABLE risk_source_interruption ADD COLUMN failed_after_ms INTEGER');
  }
  database.prepare(
    "INSERT OR IGNORE INTO risk_source_state(partition_key, connectivity, changed_at_ms, changed_at) VALUES (?, 'connected', NULL, NULL)"
  ).run(deploymentKey);
  // A pre-upgrade partition watermark cannot certify any particular target.
  // Keep historical receipts and evidence, fence delivery until a fresh read.
  const missing = database.prepare(
    'SELECT f.run_id, f.observed_at, p.last_observed_at FROM deployment_run_fact f ' +
    'JOIN source_partition p ON p.partition_key = f.partition_key ' +
    'LEFT JOIN risk_target_observation o ON o.target_id = f.run_id ' +
    'WHERE f.partition_key = ? AND o.target_id IS NULL'
  ).all(deploymentKey) as Row[];
  if (missing.length) {
    const insert = database.prepare(
      'INSERT INTO risk_target_observation(target_id, generation, last_page_ms, needs_confirmation) VALUES (?,0,?,1)'
    );
    for (const row of missing) insert.run(row.run_id, Date.parse(String(row.last_observed_at ?? row.observed_at)));
  }
  return new Set(missing.map(row => String(row.run_id)));
}

function mapEpisodeRow(row: Row): RiskEpisodeState {
  let evidence: RiskEvidenceView[] = [];
  try {
    const parsed: unknown = JSON.parse(String(row.evidence_json));
    if (Array.isArray(parsed)) {
      evidence = parsed.map(item => Object.freeze({
        seq: Number((item as RiskEvidenceView).seq),
        occurrenceKey: String((item as RiskEvidenceView).occurrenceKey),
        runId: String((item as RiskEvidenceView).runId),
        status: (item as RiskEvidenceView).status,
        priorStatus: (item as RiskEvidenceView).priorStatus ?? null,
        observedAt: String((item as RiskEvidenceView).observedAt),
        delivery: (item as RiskEvidenceView).delivery
      }));
    }
  } catch {
    evidence = [];
  }
  return Object.freeze({
    subject: String(row.subject),
    ruleKey: RISK_RULE_KEY,
    targetId: String(row.target_id),
    episodeKey: String(row.episode_key),
    episodeSeq: Number(row.episode_seq),
    profileId: String(row.profile_id),
    profileVersion: Number(row.profile_version),
    role: String(row.role) as RiskEpisodeState['role'],
    trigger: String(row.trigger_kind) as RiskEpisodeState['trigger'],
    sustainedWindowMs: row.sustained_window_ms === null || row.sustained_window_ms === undefined
      ? null : Number(row.sustained_window_ms),
    confirmationRef: String(row.confirmation_ref),
    status: String(row.status) as RiskEpisodeState['status'],
    startedAtMs: Number(row.started_at_ms),
    startedAt: String(row.started_at),
    continuitySinceMs: row.continuity_since_ms === null || row.continuity_since_ms === undefined
      ? null : Number(row.continuity_since_ms),
    continuitySince: row.continuity_since === null || row.continuity_since === undefined
      ? null : String(row.continuity_since),
    continuityInterrupted: Number(row.continuity_interrupted) === 1,
    lastVerifiedAtMs: row.last_verified_at_ms === null || row.last_verified_at_ms === undefined
      ? null : Number(row.last_verified_at_ms),
    lastVerifiedAt: row.last_verified_at === null || row.last_verified_at === undefined
      ? null : String(row.last_verified_at),
    truth: String(row.truth) as RiskEpisodeState['truth'],
    truthReason: String(row.truth_reason),
    coverage: String(row.coverage) as RiskEpisodeState['coverage'],
    lastEvaluatedAtMs: Number(row.last_evaluated_at_ms),
    lastEvaluatedAt: String(row.last_evaluated_at),
    endedAtMs: row.ended_at_ms === null || row.ended_at_ms === undefined ? null : Number(row.ended_at_ms),
    endedAt: row.ended_at === null || row.ended_at === undefined ? null : String(row.ended_at),
    endReason: row.end_reason === null || row.end_reason === undefined
      ? null : String(row.end_reason) as RiskEpisodeState['endReason'],
    clearedAt: row.cleared_at === null || row.cleared_at === undefined ? null : String(row.cleared_at),
    revokedAt: row.revoked_at === null || row.revoked_at === undefined ? null : String(row.revoked_at),
    noticeBarred: Number(row.notice_barred) === 1,
    eligibility: String(row.eligibility) as RiskEpisodeState['eligibility'],
    priority: String(row.priority) as RiskEpisodeState['priority'],
    attentionReason: String(row.attention_reason),
    evidence: Object.freeze(evidence)
  });
}

function episodeParameters(episode: RiskEpisodeState): readonly unknown[] {
  return [
    episode.subject, episode.ruleKey, episode.targetId, episode.episodeKey, episode.episodeSeq,
    episode.profileId, episode.profileVersion, episode.role, episode.trigger, episode.sustainedWindowMs,
    episode.confirmationRef, episode.status, episode.startedAtMs, episode.startedAt,
    episode.continuitySinceMs, episode.continuitySince, episode.continuityInterrupted ? 1 : 0,
    episode.lastVerifiedAtMs, episode.lastVerifiedAt, episode.truth, episode.truthReason,
    episode.coverage, episode.lastEvaluatedAtMs, episode.lastEvaluatedAt, episode.endedAtMs,
    episode.endedAt, episode.endReason, episode.clearedAt, episode.revokedAt,
    episode.noticeBarred ? 1 : 0, episode.eligibility, episode.priority, episode.attentionReason,
    JSON.stringify(episode.evidence)
  ];
}

function mapDueRow(row: Row): RiskDueRecord {
  return Object.freeze({
    dueToken: String(row.due_token),
    workKey: String(row.work_key),
    subject: String(row.subject),
    episodeKey: String(row.episode_key),
    profileId: String(row.profile_id),
    triggerKind: String(row.trigger_kind) as RiskDueRecord['triggerKind'],
    dueAtMs: Number(row.due_at_ms),
    dueAt: String(row.due_at),
    state: String(row.state) as RiskDueRecord['state'],
    createdAtMs: Number(row.created_at_ms),
    createdAt: String(row.created_at),
    updatedAtMs: Number(row.updated_at_ms),
    updatedAt: String(row.updated_at),
    cancelReason: row.cancel_reason === null || row.cancel_reason === undefined ? null : String(row.cancel_reason),
    firedAtMs: row.fired_at_ms === null || row.fired_at_ms === undefined ? null : Number(row.fired_at_ms),
    firedAt: row.fired_at === null || row.fired_at === undefined ? null : String(row.fired_at),
    version: Number(row.version)
  });
}

function mapIntentRow(row: Row): RiskIntentRecord {
  return Object.freeze({
    intentKey: String(row.intent_key),
    subject: String(row.subject),
    episodeKey: String(row.episode_key),
    targetId: String(row.target_id),
    ruleKey: RISK_RULE_KEY,
    profileId: String(row.profile_id),
    profileVersion: Number(row.profile_version),
    triggerKind: String(row.trigger_kind) as RiskIntentRecord['triggerKind'],
    channel: String(row.channel) as RiskIntentRecord['channel'],
    status: String(row.status) as RiskIntentRecord['status'],
    priority: String(row.priority) as RiskIntentRecord['priority'],
    reasonCode: String(row.reason_code),
    attemptCount: Number(row.attempt_count),
    version: Number(row.version),
    createdAtMs: Number(row.created_at_ms),
    createdAt: String(row.created_at),
    updatedAtMs: Number(row.updated_at_ms),
    updatedAt: String(row.updated_at),
    acceptedAt: row.accepted_at === null || row.accepted_at === undefined ? null : String(row.accepted_at),
    cancelledAt: row.cancelled_at === null || row.cancelled_at === undefined ? null : String(row.cancelled_at),
    cancelReason: row.cancel_reason === null || row.cancel_reason === undefined ? null : String(row.cancel_reason)
  });
}

export type RiskOwnerDependencies = Readonly<{
  database: RiskDatabase;
  deploymentKey: string;
  requirementKey: string;
  isClosed: () => boolean;
  domain: RiskDomainPort;
}>;

export function createRiskOwner(dependencies: RiskOwnerDependencies) {
  const { database, deploymentKey, requirementKey, isClosed, domain } = dependencies;
  const selectGrant = database.prepare('SELECT 1 AS allowed FROM source_grant WHERE subject = ? AND partition_key = ?');
  const selectPartition = database.prepare(
    'SELECT coverage, authorization_generation, access_epoch FROM source_partition WHERE partition_key = ?'
  );
  const selectConnectivity = database.prepare(
    'SELECT s.connectivity, s.changed_at_ms, i.read_failed, i.reconnected_at_ms, i.failed_after_ms ' +
    'FROM risk_source_state s LEFT JOIN risk_source_interruption i ON s.partition_key = i.partition_key ' +
    'WHERE s.partition_key = ?'
  );
  const observation = database.prepare('SELECT * FROM risk_target_observation WHERE target_id = ?');
  const record = database.prepare(
    'INSERT INTO risk_target_observation(target_id, generation, last_page_ms, needs_confirmation, reconfirmed_at_ms) ' +
    'VALUES (?, ?, ?, ?, ?) ON CONFLICT(target_id) DO UPDATE SET generation = excluded.generation, ' +
    'last_page_ms = excluded.last_page_ms, needs_confirmation = excluded.needs_confirmation, ' +
    'reconfirmed_at_ms = excluded.reconfirmed_at_ms, ' +
    'unconfirmed_at_ms = CASE WHEN excluded.needs_confirmation = 0 THEN NULL ELSE unconfirmed_at_ms END'
  );
  const selectSubjectState = database.prepare(
    'SELECT last_evaluated_at_ms, last_evaluated_at, revision, deployment_generation, deployment_access_epoch, ' +
    'basis_coverage FROM risk_subject_state WHERE subject = ?'
  );
  const selectEpisodes = database.prepare('SELECT * FROM risk_episode WHERE subject = ? ORDER BY target_id, episode_seq');
  const selectDues = database.prepare('SELECT * FROM risk_due WHERE subject = ? ORDER BY created_at_ms, due_at_ms, due_token');
  const selectIntents = database.prepare('SELECT * FROM risk_intent WHERE subject = ? ORDER BY created_at_ms, intent_key');
  const selectDueByToken = database.prepare('SELECT * FROM risk_due WHERE due_token = ?');
  const selectIntentByKey = database.prepare('SELECT * FROM risk_intent WHERE intent_key = ?');
  const selectFencedIntents = database.prepare('SELECT intent_key FROM recovery_fenced_intent');
  const selectMissingAcceptances = database.prepare('SELECT intent_key, through_seq FROM recovery_missing_acceptance');
  const selectFencedIntent = database.prepare(
    'SELECT disposition, prior_status, cancel_reason FROM recovery_fenced_intent WHERE intent_key = ?'
  );
  const selectDeploymentRuns = database.prepare(
    'SELECT f.run_id, f.status, f.source_version, f.observed_at, o.needs_confirmation, o.reconfirmed_at_ms, ' +
    'o.generation = p.authorization_generation AS current_generation FROM deployment_run_fact f ' +
    'JOIN source_partition p ON f.partition_key = p.partition_key ' +
    'LEFT JOIN risk_target_observation o ON o.target_id = f.run_id WHERE f.partition_key = ? ORDER BY f.run_id'
  );
  const selectDeploymentEvents = database.prepare(
    "SELECT seq, occurrence_key, entity_id, prior_state, next_state, observed_at, delivery FROM source_event " +
    "WHERE partition_key = ? AND event_type = 'deployment-status' ORDER BY seq"
  );

  const episodeInsert = database.prepare(
    'INSERT INTO risk_episode (' + episodeColumns.join(', ') + ') VALUES (' +
    episodeColumns.map(() => '?').join(', ') + ') ON CONFLICT(subject, rule_key, target_id, episode_key) DO UPDATE SET ' +
    episodeColumns.filter(column => !episodeKeyColumns.has(column)).map(column => column + ' = excluded.' + column).join(', ')
  );
  const insertDue = database.prepare(
    'INSERT INTO risk_due(due_token, work_key, subject, episode_key, profile_id, trigger_kind, due_at_ms, due_at, state, ' +
    'created_at_ms, created_at, updated_at_ms, updated_at, cancel_reason, fired_at_ms, fired_at, version) ' +
    'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const fireDue = database.prepare(
    "UPDATE risk_due SET state = 'fired', fired_at_ms = ?, fired_at = ?, updated_at_ms = ?, updated_at = ?, " +
    "cancel_reason = NULL, version = version + 1 WHERE due_token = ? AND subject = ? AND state = 'scheduled'"
  );
  const cancelDue = database.prepare(
    "UPDATE risk_due SET state = 'cancelled', cancel_reason = ?, updated_at_ms = ?, updated_at = ?, " +
    "version = version + 1 WHERE due_token = ? AND subject = ? AND state = 'scheduled'"
  );
  const insertIntent = database.prepare(
    'INSERT INTO risk_intent(intent_key, subject, episode_key, target_id, rule_key, profile_id, profile_version, ' +
    'trigger_kind, channel, status, priority, reason_code, attempt_count, version, created_at_ms, created_at, ' +
    "updated_at_ms, updated_at, accepted_at, cancelled_at, cancel_reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, 0, 1, ?, ?, ?, ?, NULL, NULL, NULL)"
  );
  const cancelIntent = database.prepare(
    "UPDATE risk_intent SET status = 'cancelled', cancelled_at = ?, cancel_reason = ?, updated_at_ms = ?, updated_at = ?, " +
    "version = version + 1 WHERE intent_key = ? AND subject = ? AND status IN ('pending', 'claimed')"
  );
  const reactivateIntent = database.prepare(
    "UPDATE risk_intent SET status = 'pending', cancelled_at = NULL, cancel_reason = NULL, updated_at_ms = ?, " +
    "updated_at = ?, version = version + 1 WHERE intent_key = ? AND subject = ? AND status = 'cancelled' " +
    "AND cancel_reason = 'continuity-uncertain'"
  );
  const upsertSubjectState = database.prepare(
    'INSERT INTO risk_subject_state(subject, last_evaluated_at_ms, last_evaluated_at, revision, deployment_generation, ' +
    'deployment_access_epoch, basis_coverage) VALUES (?, ?, ?, 1, ?, ?, ?) ' +
    'ON CONFLICT(subject) DO UPDATE SET last_evaluated_at_ms = excluded.last_evaluated_at_ms, ' +
    'last_evaluated_at = excluded.last_evaluated_at, revision = risk_subject_state.revision + 1, ' +
    'deployment_generation = excluded.deployment_generation, deployment_access_epoch = excluded.deployment_access_epoch, ' +
    'basis_coverage = excluded.basis_coverage'
  );
  const claimIntent = database.prepare(
    "UPDATE risk_intent SET status = 'claimed', attempt_count = attempt_count + 1, updated_at_ms = ?, updated_at = ?, version = version + 1 WHERE intent_key = ? AND subject = ? AND status = 'pending'"
  );
  const acceptPendingIntent = database.prepare(
    "UPDATE risk_intent SET status = 'accepted', attempt_count = attempt_count + 1, accepted_at = ?, updated_at_ms = ?, updated_at = ?, version = version + 1 WHERE intent_key = ? AND subject = ? AND status = 'pending'"
  );
  const acceptClaimedIntent = database.prepare(
    "UPDATE risk_intent SET status = 'accepted', accepted_at = ?, updated_at_ms = ?, updated_at = ?, version = version + 1 WHERE intent_key = ? AND subject = ? AND status = 'claimed'"
  );

  function authorized(subject: string): boolean {
    if (!isNonEmptyString(subject)) return false;
    return Boolean(selectGrant.get(subject, requirementKey) && selectGrant.get(subject, deploymentKey));
  }

  function loadEpisodes(subject: string): RiskEpisodeState[] {
    return (selectEpisodes.all(subject) as Row[]).map(mapEpisodeRow);
  }
  function loadDues(subject: string): RiskDueRecord[] {
    return (selectDues.all(subject) as Row[]).map(mapDueRow);
  }
  function loadIntents(subject: string): RiskIntentRecord[] {
    return (selectIntents.all(subject) as Row[]).map(mapIntentRow);
  }

  function projectionFor(subject: string, requirementId: string): RiskProjection {
    const state = selectSubjectState.get(subject) as Row | undefined;
    const current = loadPartitionBasis();
    // Recovery-fenced reminders (old pending/claimed/accepted) are history-only
    // and never presented as current attention/candidates; `history()` still
    // returns the raw rows. New intents created under the new basis are not in
    // this table and project normally.
    const fencedKeys = new Set((selectFencedIntents.all() as Row[]).map(row => String(row.intent_key)));
    const basis = state
      ? (() => {
          const storedGeneration = Number(state.deployment_generation);
          const storedEpoch = String(state.deployment_access_epoch);
          const storedCoverage = state.basis_coverage === 'partial' ? 'partial' as const : 'unknown' as const;
          const stale = storedGeneration !== current.generation ||
            storedEpoch !== current.accessEpoch ||
            (storedCoverage === 'partial' && current.coverage !== 'partial');
          return Object.freeze({
            sourceGeneration: storedGeneration,
            accessEpoch: storedEpoch,
            coverage: storedCoverage,
            stale
          });
        })()
      : Object.freeze({
          sourceGeneration: current.generation,
          accessEpoch: current.accessEpoch,
          coverage: current.coverage,
          stale: false
        });
    return domain.projectRiskView({
      subject,
      requirementId,
      evaluatedAt: state ? String(state.last_evaluated_at) : null,
      revision: state ? Number(state.revision) : 0,
      basis,
      episodes: loadEpisodes(subject),
      dues: loadDues(subject),
      intents: loadIntents(subject).filter(intent => !fencedKeys.has(intent.intentKey))
    });
  }

  function loadPartitionBasis(): Readonly<{
    generation: number;
    accessEpoch: string;
    coverage: 'partial' | 'unknown';
  }> {
    const partition = selectPartition.get(deploymentKey) as Row | undefined;
    return Object.freeze({
      generation: partition ? Number(partition.authorization_generation) : 0,
      accessEpoch: partition ? String(partition.access_epoch) : '',
      coverage: partition && partition.coverage === 'partial' ? 'partial' as const : 'unknown' as const
    });
  }

  // Same persisted-basis fence used by the consumer projection, applied to the
  // trusted candidate/due facades so a stale basis never exposes an old
  // pending/claimed intent or scheduled timer as currently executable.
  function isBasisStale(subject: string): boolean {
    const state = selectSubjectState.get(subject) as Row | undefined;
    if (!state) return false;
    const current = loadPartitionBasis();
    const storedGeneration = Number(state.deployment_generation);
    const storedEpoch = String(state.deployment_access_epoch);
    const storedCoverage = state.basis_coverage === 'partial' ? 'partial' : 'unknown';
    return storedGeneration !== current.generation ||
      storedEpoch !== current.accessEpoch ||
      (storedCoverage === 'partial' && current.coverage !== 'partial');
  }

  function loadCondition(): RiskSourceCondition {
    const partition = selectPartition.get(deploymentKey) as Row | undefined;
    const connection = selectConnectivity.get(deploymentKey) as Row | undefined;
    return Object.freeze({
      coverage: partition && partition.coverage === 'partial' ? 'partial' as const : 'unknown' as const,
      connectivity: connection && connection.connectivity === 'connected' ? 'connected' as const : 'disconnected' as const
    });
  }

  function loadTargets(policies: readonly ConfirmedRiskPolicy[]): readonly RiskTargetFacts[] {
    const targetIds = new Set(policies.flatMap(policy => [...policy.targetIds]));
    if (targetIds.size === 0) return Object.freeze([]);
    const eventsByTarget = new Map<string, RiskEvidenceEvent[]>();
    for (const raw of selectDeploymentEvents.all(deploymentKey) as Row[]) {
      const targetId = String(raw.entity_id);
      if (!targetIds.has(targetId)) continue;
      const event: RiskEvidenceEvent = Object.freeze({
        seq: Number(raw.seq),
        occurrenceKey: String(raw.occurrence_key),
        runId: targetId,
        priorState: raw.prior_state === null || raw.prior_state === undefined
          ? null : String(raw.prior_state) as RiskEvidenceEvent['priorState'],
        nextState: String(raw.next_state) as RiskEvidenceEvent['nextState'],
        observedAt: String(raw.observed_at),
        delivery: String(raw.delivery) as RiskEvidenceEvent['delivery']
      });
      const list = eventsByTarget.get(targetId);
      if (list) list.push(event); else eventsByTarget.set(targetId, [event]);
    }
    const targets: RiskTargetFacts[] = [];
    for (const raw of selectDeploymentRuns.all(deploymentKey) as Row[]) {
      const targetId = String(raw.run_id);
      if (!targetIds.has(targetId)) continue;
      targets.push(Object.freeze({
        targetId,
        status: String(raw.status) as RiskTargetFacts['status'],
        sourceVersion: Number(raw.source_version),
        observedAt: String(raw.observed_at),
        needsConfirmation: raw.current_generation !== 1 || raw.needs_confirmation !== 0,
        reconfirmedAtMs: raw.reconfirmed_at_ms == null ? null : Number(raw.reconfirmed_at_ms),
        events: Object.freeze(eventsByTarget.get(targetId) ?? [])
      }));
    }
    return Object.freeze(targets);
  }

  // Called inside the same owner transaction for source safety transitions
  // and explicit, fixed-clock personal evaluations.
  function reconcile(subject: string, fixed: { iso: string; ms: number },
    changed?: ReadonlySet<string>, condition?: RiskSourceCondition) {
    const policies = domain.riskPoliciesForSubject(subject).map(policy => changed
      ? { ...policy, targetIds: policy.targetIds.filter(target => changed.has(target)) }
      : policy).filter(policy => policy.targetIds.length);

    const input: RiskEvaluationInput = Object.freeze({
      subject,
      evaluatedAt: fixed.iso,
      evaluatedAtMs: fixed.ms,
      policies,
      sourceChange: !!changed,
      missingAcceptanceThrough: new Map((selectMissingAcceptances.all() as Row[]).map(row =>
        [String(row.intent_key), Number(row.through_seq)] as const)),
      condition: condition ?? loadCondition(),
      targets: loadTargets(policies),
      prior: Object.freeze({
        episodes: loadEpisodes(subject),
        dues: loadDues(subject),
        intents: loadIntents(subject)
      })
    });
    const plan = domain.evaluateRiskEpisode(input);
    for (const episode of plan.episodeUpserts) {
      episodeInsert.run(...episodeParameters(episode));
    }
    for (const transition of plan.dueTransitions) {
      if (transition.to === 'fired') {
        const changed = fireDue.run(fixed.ms, fixed.iso, fixed.ms, fixed.iso, transition.dueToken, subject);
        if (Number(changed.changes) !== 1) throw new Error('risk due fire transition conflict');
      } else {
        const changed = cancelDue.run(
          transition.cancelReason ?? 'cancelled', fixed.ms, fixed.iso, transition.dueToken, subject
        );
        if (Number(changed.changes) !== 1) throw new Error('risk due cancel transition conflict');
      }
    }
    for (const due of plan.newDues) {
      const dueToken = globalThis.crypto.randomUUID();
      insertDue.run(
        dueToken, due.workKey, due.subject, due.episodeKey, due.profileId, due.triggerKind,
        due.dueAtMs, due.dueAt, due.firedImmediately ? 'fired' : 'scheduled',
        due.createdAtMs, due.createdAt, fixed.ms, fixed.iso, null,
        due.firedImmediately ? fixed.ms : null, due.firedImmediately ? fixed.iso : null, 1
      );
    }
    for (const intent of plan.newIntents) {
      insertIntent.run(
        intent.intentKey, intent.subject, intent.episodeKey, intent.targetId, intent.ruleKey,
        intent.profileId, intent.profileVersion, intent.triggerKind, intent.channel,
        intent.priority, intent.reasonCode, intent.createdAtMs, intent.createdAt, fixed.ms, fixed.iso
      );
    }
    for (const cancellation of plan.intentCancellations) {
      const changed = cancelIntent.run(
        fixed.iso, cancellation.cancelReason, fixed.ms, fixed.iso, cancellation.intentKey, subject
      );
      if (Number(changed.changes) !== 1) throw new Error('risk intent cancel transition conflict');
    }
    for (const reactivation of plan.intentReactivations) {
      const changed = reactivateIntent.run(fixed.ms, fixed.iso, reactivation.intentKey, subject);
      if (Number(changed.changes) !== 1) throw new Error('risk intent reactivation conflict');
    }
    return plan;
  }

  // The source owns the write transaction. Never wait for a timer to notice
  // a withdrawal, and never use another target's timestamp to renew a grant.
  function refresh(changed: ReadonlySet<string>, atMs?: number) {
    if (!changed.size) return;
    const subjects = database.prepare('SELECT subject, last_evaluated_at_ms FROM risk_subject_state').all() as Row[];
    for (const row of subjects) {
      const subject = String(row.subject);
      if (!authorized(subject) ||
          !domain.riskPoliciesForSubject(subject).some(policy => policy.targetIds.some(target => changed.has(target)))) continue;
      // A failed read carries no clock. Retain the last known evaluation
      // time in that case instead of fabricating a source event timestamp.
      const ms = Math.max(Number(row.last_evaluated_at_ms), atMs ?? -Infinity);
      const iso = new Date(ms).toISOString();
      const plan = reconcile(subject, { ms, iso }, changed);
      if (plan.episodeUpserts.length) database.prepare(
        'UPDATE risk_subject_state SET revision = revision + 1, last_evaluated_at_ms = ?, last_evaluated_at = ? WHERE subject = ?'
      ).run(ms, iso, subject);
    }
  }

  function interrupt(failedAfterMs?: number, observed?: ReadonlySet<string>) {
    // Also fence a target that had no row when acquisition failed. A later
    // incomplete read may advance this bound, never erase or rewind it.
    database.prepare(
      'INSERT INTO risk_source_interruption(partition_key, read_failed, failed_after_ms) VALUES (?,1,?) ' +
      'ON CONFLICT(partition_key) DO UPDATE SET read_failed = 1, failed_after_ms = CASE ' +
      'WHEN failed_after_ms IS NULL OR excluded.failed_after_ms > failed_after_ms ' +
      'THEN excluded.failed_after_ms ELSE failed_after_ms END'
    ).run(deploymentKey, failedAfterMs ?? null);
    pauseTargets(failedAfterMs, observed);
  }

  function pauseTargets(atMs?: number, observed?: ReadonlySet<string>) {
    const changed = new Set<string>();
    const pause = database.prepare(
      'UPDATE risk_target_observation SET needs_confirmation = 1, unconfirmed_at_ms = ' +
      '(SELECT MAX(bound) FROM (SELECT ? AS bound UNION ALL SELECT unconfirmed_at_ms ' +
      'UNION ALL SELECT last_evaluated_at_ms FROM risk_episode WHERE target_id = ?)) WHERE target_id = ?'
    );
    for (const row of database.prepare('SELECT target_id, needs_confirmation FROM risk_target_observation').all() as Row[]) {
      const target = String(row.target_id);
      if (observed?.has(target)) continue;
      pause.run(atMs ?? null, target, target);
      if (row.needs_confirmation === 0) changed.add(target);
    }
    refresh(changed, atMs);
  }

  // A delayed page must not certify a period already assessed as unknown.
  // Keep this bound separate from both event time and the last actual page.
  function rememberUnconfirmed(subject: string, ms: number) {
    const source = selectConnectivity.get(deploymentKey) as Row;
    if (source.read_failed !== 1 && source.reconnected_at_ms == null && source.connectivity === 'connected') return;
    const generation = loadPartitionBasis().generation;
    const remember = database.prepare(
      'INSERT INTO risk_target_observation(target_id, generation, needs_confirmation, unconfirmed_at_ms) VALUES (?, ?, 1, ?) ' +
      'ON CONFLICT(target_id) DO UPDATE SET unconfirmed_at_ms = excluded.unconfirmed_at_ms WHERE needs_confirmation = 1 ' +
      'AND (unconfirmed_at_ms IS NULL OR unconfirmed_at_ms < excluded.unconfirmed_at_ms)'
    );
    for (const policy of domain.riskPoliciesForSubject(subject)) {
      for (const target of policy.targetIds) remember.run(target, generation, ms);
    }
  }

  function observe(candidates: readonly DeploymentCandidate[], generation: number, mode: SourceCaptureMode,
    failedAfterMs?: number) {
    const source = selectConnectivity.get(deploymentKey) as Row;
    const seen = new Set<string>();
    const batches = new Map<number, Set<string>>();
    // The transaction has validated monotonic versions. Only the last item
    // for a run can confirm its current fact, including duplicate versions.
    for (const item of [...candidates].reverse()) {
      if (seen.has(item.runId)) continue;
      seen.add(item.runId);
      const prior = observation.get(item.runId) as Row | undefined;
      const page = Date.parse(item.pageObservedAt);
      const previous = prior?.last_page_ms == null ? -Infinity : Number(prior.last_page_ms);
      // A late first page can refer to a failure from before the outage.
      // This applies even when no fact/episode existed at disconnect time.
      const gap = prior ? prior.needs_confirmation === 1 || prior.generation !== generation
        : source.read_failed === 1 || (source.failed_after_ms != null && page <= Number(source.failed_after_ms)) ||
          (source.reconnected_at_ms != null &&
          Math.min(page, Date.parse(item.observedAt)) < Number(source.reconnected_at_ms));
      const connected = source.connectivity === 'connected';
      // A retry in progress cannot establish whether an exception is still
      // current across a missing interval. Wait for a verified outcome.
      const fresh = connected && mode === 'live' && item.status !== 'running' && page > previous &&
        (source.failed_after_ms == null || page > Number(source.failed_after_ms)) &&
        (prior?.unconfirmed_at_ms == null || page >= Number(prior.unconfirmed_at_ms)) &&
        page >= Date.parse(item.observedAt) && (source.reconnected_at_ms == null || page >= Number(source.reconnected_at_ms));
      const pending = !connected || (gap && !fresh);
      record.run(item.runId, generation, Math.max(page, previous), pending ? 1 : 0,
        gap && fresh ? page : prior?.reconfirmed_at_ms ?? null);
      const batch = batches.get(page) ?? new Set<string>();
      batch.add(item.runId);
      batches.set(page, batch);
    }
    for (const [page, targets] of batches) refresh(targets, page);
    if (failedAfterMs !== undefined && mode === 'live') interrupt(failedAfterMs, seen);
  }

  function intentViewAfterWrite(intentKey: string): RiskIntentView {
    const row = selectIntentByKey.get(intentKey) as Row | undefined;
    if (!row) throw new Error('risk intent missing after write');
    return domain.riskIntentView(mapIntentRow(row));
  }

  return {
    // Internal #66 transaction hooks, not exposed on the runtime risk facade.
    interrupt, observe, refresh,
    evaluate(request: Readonly<{ subject: string; evaluatedAt: string; dueToken?: string }>): RiskEvaluationResult {
      if (isClosed()) return { status: 'unavailable' };
      if (!request || !isNonEmptyString(request.subject)) return { status: 'invalid' };
      const fixed = normalizeFixedTime(request.evaluatedAt);
      if (!fixed) return { status: 'invalid' };
      if (request.dueToken !== undefined && !isNonEmptyString(request.dueToken)) return { status: 'invalid' };
      database.exec('BEGIN IMMEDIATE');
      try {
        if (!authorized(request.subject)) {
          rollback(database);
          return { status: 'unavailable' };
        }
        if (request.dueToken !== undefined) {
          const due = selectDueByToken.get(request.dueToken) as Row | undefined;
          if (!due || String(due.subject) !== request.subject) {
            rollback(database);
            return { status: 'stale-due', reason: 'not-current' };
          }
          if (String(due.state) !== 'scheduled') {
            const state = String(due.state);
            rollback(database);
            return {
              status: 'stale-due',
              reason: state === 'fired' ? 'already-fired' : String(due.cancel_reason ?? 'cancelled')
            };
          }
          if (isBasisStale(request.subject)) {
            rollback(database);
            return { status: 'stale-due', reason: 'basis-changed' };
          }
        }
        const subject = request.subject;
        // A generation may have rolled and already regained partial coverage
        // between evaluations. Break continuity before considering fresh facts.
        if (isBasisStale(subject) && loadCondition().coverage === 'partial') {
          const targets = new Set(loadEpisodes(subject).map(episode => episode.targetId));
          reconcile(subject, fixed, targets, { coverage: 'unknown', connectivity: 'connected' });
        }
        rememberUnconfirmed(subject, fixed.ms);
        const plan = reconcile(subject, fixed);
        const basis = loadPartitionBasis();
        upsertSubjectState.run(subject, fixed.ms, fixed.iso, basis.generation, basis.accessEpoch, basis.coverage);
        const projection = projectionFor(subject, 'REQ-050');
        const candidateKeys = [
          ...plan.newIntents.map(intent => intent.intentKey),
          ...plan.intentReactivations.map(intent => intent.intentKey)
        ].filter((intentKey, index, all) => all.indexOf(intentKey) === index);
        const newCandidates = candidateKeys.map(intentKey => intentViewAfterWrite(intentKey));
        database.exec('COMMIT');
        return {
          status: 'ok',
          subject,
          evaluatedAt: fixed.iso,
          projection,
          newCandidates: Object.freeze(newCandidates)
        };
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    readProjection(request: Readonly<{ subject: string; requirementId: string }>): RiskProjectionRead {
      if (isClosed() || !request || !isNonEmptyString(request.subject) ||
          !isNonEmptyString(request.requirementId) || request.requirementId !== 'REQ-050') {
        return { status: 'unavailable' };
      }
      database.exec('BEGIN');
      try {
        if (!authorized(request.subject)) {
          database.exec('COMMIT');
          return { status: 'unavailable' };
        }
        const projection = projectionFor(request.subject, request.requirementId);
        database.exec('COMMIT');
        return projection;
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    due(request: Readonly<{ subject: string }>): RiskDueList {
      if (isClosed()) return { status: 'unavailable' };
      if (!request || !isNonEmptyString(request.subject)) return { status: 'unavailable' };
      database.exec('BEGIN');
      try {
        if (!authorized(request.subject)) {
          database.exec('COMMIT');
          return { status: 'unavailable' };
        }
        const stale = isBasisStale(request.subject);
        const dues = Object.freeze(loadDues(request.subject)
          .filter(due => !stale || due.state !== 'scheduled'));
        database.exec('COMMIT');
        return { status: 'ok', dues };
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    candidates(request: Readonly<{ subject: string }>): RiskCandidateList {
      if (isClosed()) return { status: 'unavailable' };
      if (!request || !isNonEmptyString(request.subject)) return { status: 'unavailable' };
      database.exec('BEGIN');
      try {
        if (!authorized(request.subject)) {
          database.exec('COMMIT');
          return { status: 'unavailable' };
        }
        if (isBasisStale(request.subject)) {
          database.exec('COMMIT');
          return { status: 'ok', candidates: [] };
        }
        const candidates = Object.freeze(loadIntents(request.subject)
          .filter(intent => intent.status === 'pending' || intent.status === 'claimed')
          .map(domain.riskIntentView));
        database.exec('COMMIT');
        return { status: 'ok', candidates };
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    history(request: Readonly<{ subject: string }>): RiskHistory {
      if (isClosed()) return { status: 'unavailable' };
      if (!request || !isNonEmptyString(request.subject)) return { status: 'unavailable' };
      database.exec('BEGIN');
      try {
        if (!authorized(request.subject)) {
          database.exec('COMMIT');
          return { status: 'unavailable' };
        }
        const result: RiskHistory = {
          status: 'ok',
          episodes: Object.freeze(loadEpisodes(request.subject)),
          dues: Object.freeze(loadDues(request.subject)),
          intents: Object.freeze(loadIntents(request.subject))
        };
        database.exec('COMMIT');
        return result;
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    claim(request: Readonly<{ subject: string; intentKey: string; at: string }>): RiskIntentCommandResult {
      if (isClosed()) return { status: 'unavailable' };
      if (!request || !isNonEmptyString(request.subject) || !isNonEmptyString(request.intentKey)) {
        return { status: 'invalid' };
      }
      const fixed = normalizeFixedTime(request.at);
      if (!fixed) return { status: 'invalid' };
      database.exec('BEGIN IMMEDIATE');
      try {
        if (!authorized(request.subject)) {
          rollback(database);
          return { status: 'unavailable' };
        }
        const row = selectIntentByKey.get(request.intentKey) as Row | undefined;
        if (!row || String(row.subject) !== request.subject) {
          rollback(database);
          return { status: 'not-found' };
        }
        const fenced = selectFencedIntent.get(request.intentKey) as Row | undefined;
        if (fenced) {
          rollback(database);
          return { status: 'conflict', state: 'recovery-' + String(fenced.disposition) };
        }
        if (isBasisStale(request.subject)) {
          rollback(database);
          return { status: 'conflict', state: 'basis-changed' };
        }
        if (String(row.status) !== 'pending') {
          const state = String(row.status);
          rollback(database);
          return { status: 'conflict', state };
        }
        const changed = claimIntent.run(fixed.ms, fixed.iso, request.intentKey, request.subject);
        if (Number(changed.changes) !== 1) throw new Error('risk intent claim conflict');
        const intent = intentViewAfterWrite(request.intentKey);
        database.exec('COMMIT');
        return { status: 'ok', intent };
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    accept(request: Readonly<{ subject: string; intentKey: string; at: string }>): RiskIntentCommandResult {
      if (isClosed()) return { status: 'unavailable' };
      if (!request || !isNonEmptyString(request.subject) || !isNonEmptyString(request.intentKey)) {
        return { status: 'invalid' };
      }
      const fixed = normalizeFixedTime(request.at);
      if (!fixed) return { status: 'invalid' };
      database.exec('BEGIN IMMEDIATE');
      try {
        if (!authorized(request.subject)) {
          rollback(database);
          return { status: 'unavailable' };
        }
        const row = selectIntentByKey.get(request.intentKey) as Row | undefined;
        if (!row || String(row.subject) !== request.subject) {
          rollback(database);
          return { status: 'not-found' };
        }
        const fenced = selectFencedIntent.get(request.intentKey) as Row | undefined;
        if (fenced) {
          rollback(database);
          return { status: 'conflict', state: 'recovery-' + String(fenced.disposition) };
        }
        const status = String(row.status);
        if (status === 'accepted') {
          const intent = intentViewAfterWrite(request.intentKey);
          database.exec('COMMIT');
          return { status: 'ok', intent };
        }
        if (isBasisStale(request.subject)) {
          rollback(database);
          return { status: 'conflict', state: 'basis-changed' };
        }
        let changed: { changes: number | bigint };
        if (status === 'pending') {
          changed = acceptPendingIntent.run(fixed.iso, fixed.ms, fixed.iso, request.intentKey, request.subject);
        } else if (status === 'claimed') {
          changed = acceptClaimedIntent.run(fixed.iso, fixed.ms, fixed.iso, request.intentKey, request.subject);
        } else {
          rollback(database);
          return { status: 'conflict', state: status };
        }
        if (Number(changed.changes) !== 1) throw new Error('risk intent accept conflict');
        const intent = intentViewAfterWrite(request.intentKey);
        database.exec('COMMIT');
        return { status: 'ok', intent };
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    setConnectivity(request: Readonly<{ connectivity: 'connected' | 'disconnected'; at: string }>): Readonly<
      { status: 'ok'; connectivity: 'connected' | 'disconnected'; changedAt: string } | { status: 'unavailable' | 'invalid' }
    > {
      if (isClosed()) return { status: 'unavailable' };
      if (!request || (request.connectivity !== 'connected' && request.connectivity !== 'disconnected')) {
        return { status: 'invalid' };
      }
      const fixed = normalizeFixedTime(request.at);
      if (!fixed) return { status: 'invalid' };
      database.exec('BEGIN IMMEDIATE');
      try {
        const existing = selectConnectivity.get(deploymentKey) as Row | undefined;
        if (existing?.changed_at_ms != null && fixed.ms < Number(existing.changed_at_ms)) {
          rollback(database);
          return { status: 'invalid' };
        }
        // Persist every transport heartbeat. Only a real transition back
        // online establishes a lower bound for a post-outage observation.
        if (existing?.connectivity === 'disconnected' && request.connectivity === 'connected') {
          database.prepare(
            'INSERT INTO risk_source_interruption(partition_key, reconnected_at_ms) VALUES (?, ?) ' +
            'ON CONFLICT(partition_key) DO UPDATE SET reconnected_at_ms = excluded.reconnected_at_ms, read_failed = 0'
          ).run(deploymentKey, fixed.ms);
        }
        if (existing) {
          database.prepare(
            'UPDATE risk_source_state SET connectivity = ?, changed_at_ms = ?, changed_at = ? WHERE partition_key = ?'
          ).run(request.connectivity, fixed.ms, fixed.iso, deploymentKey);
        } else {
          database.prepare(
            'INSERT INTO risk_source_state(partition_key, connectivity, changed_at_ms, changed_at) VALUES (?, ?, ?, ?)'
          ).run(deploymentKey, request.connectivity, fixed.ms, fixed.iso);
        }
        if (request.connectivity === 'disconnected') pauseTargets(fixed.ms);
        database.exec('COMMIT');
        return { status: 'ok', connectivity: request.connectivity, changedAt: fixed.iso };
      } catch (error) {
        rollback(database);
        throw error;
      }
    }
  };
}

// Called inside the #66 revoke transaction. Revocation is a personal stop
// reason, never a verified business clearance: open episodes become revoked,
// noticeBarred is persisted, and all scheduled due/undelivered intents are
// cancelled atomically. Accepted handoffs remain recorded history.
export function revokeRiskSubject(database: RiskDatabase, subject: string, at?: string) {
  if (!isNonEmptyString(subject)) return;
  const fixed = normalizeFixedTime(at);
  const atMs = fixed ? fixed.ms : null;
  const atIso = fixed ? fixed.iso : null;
  database.prepare(
    "UPDATE risk_episode SET status = 'revoked', continuity_since_ms = NULL, continuity_since = NULL, " +
    'continuity_interrupted = 1, ended_at_ms = COALESCE(?, ended_at_ms), ended_at = COALESCE(?, ended_at), ' +
    "end_reason = 'revoked', revoked_at = COALESCE(?, revoked_at), notice_barred = 1, eligibility = 'suppressed', " +
    "priority = 'none', truth = 'unknown', truth_reason = 'authorization-revoked', " +
    "attention_reason = 'authorization-revoked', last_evaluated_at_ms = COALESCE(?, last_evaluated_at_ms), " +
    "last_evaluated_at = COALESCE(?, last_evaluated_at) WHERE subject = ? AND status IN ('active', 'uncertain')"
  ).run(atMs, atIso, atIso, atMs, atIso, subject);
  database.prepare(
    "UPDATE risk_due SET state = 'cancelled', cancel_reason = 'revoked', updated_at_ms = COALESCE(?, updated_at_ms), " +
    "updated_at = COALESCE(?, updated_at), version = version + 1 WHERE subject = ? AND state = 'scheduled'"
  ).run(atMs, atIso, subject);
  database.prepare(
    "UPDATE risk_intent SET status = 'cancelled', cancelled_at = COALESCE(?, cancelled_at, updated_at), cancel_reason = 'revoked', " +
    "updated_at_ms = COALESCE(?, updated_at_ms), updated_at = COALESCE(?, updated_at), version = version + 1 " +
    "WHERE subject = ? AND status IN ('pending', 'claimed')"
  ).run(atIso, atMs, atIso, subject);
}

// Recovery-aware admission fence (#71 follow-up). Unlike continuity-uncertain
// (which is a recoverable pause) this is a durable no-replay disposition:
// - old pending intents become cancelled with 'recovery-pending-no-auto-resend';
// - old claimed intents become cancelled with 'recovery-claimed-uncertain-no-replay';
// - old scheduled dues become cancelled with 'recovery-delivery-closed';
// - old accepted intents stay accepted but are recorded history-only;
// - every fenced intent is recorded so claim/accept refuse it, projection does
//   not present it as current attention, and history() remains readable.
// The evaluator only reactivates cancel_reason='continuity-uncertain', so a
// later reconnect/evaluation cannot revive these rows. A new failure episode
// under the new basis gets a new intent key and behaves normally.
export function fenceRiskForRecovery(database: RiskDatabase, atIso: string, missingAcceptanceKeys: readonly string[]) {
  // A restored scheduled episode may already have reached delivery outside
  // this snapshot. Retire its notice stage as well as its old timer token.
  database.exec("UPDATE risk_episode SET notice_barred = 1 WHERE status IN ('active', 'uncertain')");
  // An older snapshot may have neither an episode nor an intent. Retain
  // exact missing keys across restarts without inventing acceptance history.
  const cutoff = database.prepare('SELECT COALESCE(MAX(seq),0) AS seq FROM source_event').get() as Row;
  const block = database.prepare(
    'INSERT OR IGNORE INTO recovery_missing_acceptance(intent_key, through_seq) VALUES (?,?)'
  );
  for (const key of missingAcceptanceKeys) block.run(key, cutoff.seq);
  // A paused handoff can ordinarily resume, but never across restore. The
  // distinct pause reason records whether it was already in flight.
  database.prepare(
    "INSERT OR IGNORE INTO recovery_fenced_intent(intent_key, subject, prior_status, disposition, cancel_reason, fenced_at) " +
    "SELECT intent_key, subject, CASE cancel_reason WHEN 'continuity-uncertain' THEN 'pending' ELSE 'claimed' END, " +
    "CASE cancel_reason WHEN 'continuity-uncertain' THEN 'held-unknown-no-auto-resend' ELSE 'uncertain-no-replay' END, " +
    "cancel_reason, ? FROM risk_intent WHERE status = 'cancelled' AND cancel_reason IN " +
    "('continuity-uncertain', 'continuity-uncertain-claimed')"
  ).run(atIso);
  database.exec(
    "UPDATE risk_intent SET cancel_reason = 'recovery-paused-no-auto-resend', version = version + 1 " +
    "WHERE status = 'cancelled' AND cancel_reason IN ('continuity-uncertain', 'continuity-uncertain-claimed')"
  );
  database.prepare(
    "INSERT OR IGNORE INTO recovery_fenced_intent(intent_key, subject, prior_status, disposition, cancel_reason, fenced_at) " +
    "SELECT intent_key, subject, status, CASE status " +
    "WHEN 'pending' THEN 'held-unknown-no-auto-resend' " +
    "WHEN 'claimed' THEN 'uncertain-no-replay' " +
    "ELSE 'history-only' END, " +
    "CASE status WHEN 'pending' THEN 'recovery-pending-no-auto-resend' " +
    "WHEN 'claimed' THEN 'recovery-claimed-uncertain-no-replay' ELSE cancel_reason END, ? " +
    "FROM risk_intent WHERE status IN ('pending', 'claimed', 'accepted')"
  ).run(atIso);
  database.prepare(
    "UPDATE risk_intent SET status = 'cancelled', cancelled_at = COALESCE(cancelled_at, updated_at), " +
    "cancel_reason = CASE status WHEN 'claimed' THEN 'recovery-claimed-uncertain-no-replay' " +
    "ELSE 'recovery-pending-no-auto-resend' END, updated_at_ms = COALESCE(updated_at_ms, 0), " +
    'updated_at = updated_at, version = version + 1 WHERE status IN (\'pending\', \'claimed\')'
  ).run();
  database.prepare(
    "UPDATE risk_due SET state = 'cancelled', cancel_reason = 'recovery-delivery-closed', " +
    'updated_at = updated_at, version = version + 1 WHERE state = \'scheduled\''
  ).run();
}
