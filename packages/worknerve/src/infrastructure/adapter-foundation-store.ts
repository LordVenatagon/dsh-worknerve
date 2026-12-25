// Narrow SQLite/WAL persistence owner for the Enterprise Adapter Foundation (ADR-0005).
// The trusted sqlite-foundation module supplies two physically separate SQLite handles
// (business state vs isolated local personal credentials); this module never imports a driver.

import type { AssetScope, NormalizedEntityKind } from '@worknerve/contracts/adapter-sdk';

export interface SqliteDatabaseLike {
  exec(sql: string): void;
  prepare(sql: string): {
    get(...parameters: readonly unknown[]): unknown;
    all(...parameters: readonly unknown[]): unknown[];
    run(...parameters: readonly unknown[]): { changes: number | bigint };
  };
  readonly isTransaction: boolean;
  close(): void;
}

export type PersistedInstalledAssetInput = Readonly<{
  scope: AssetScope;
  slotKey: string;
  packageId: string;
  packageVersion: string;
  systemId?: string | null;
  digest: string;
  manifestJson: string;
  approvedBy: string;
  approvedAt: string;
  installedAt: string;
}>;

export type PersistedInstalledAssetRecord = Readonly<{
  scope: AssetScope;
  slotKey: string;
  packageId: string;
  packageVersion: string;
  systemId: string | null;
  digest: string;
  manifestJson: string;
  approvedBy: string;
  approvedAt: string;
  installedAt: string;
}>;

export type PersistedAssetHistoryRecord = Readonly<{
  digest: string;
  scope: AssetScope;
  slotKey: string;
  packageId: string;
  packageVersion: string;
  approvedBy: string;
  approvedAt: string;
  knownBad: boolean;
  revoked: boolean;
}>;

export type PersistedSubjectGrant = Readonly<{
  subject: string;
  active: boolean;
  accessEpoch: number;
  generation: number;
}>;

export const DEFAULT_CHECKPOINT_SCOPE_KEY = 'default' as const;

export type PersistedSourceCheckpointInput = Readonly<{
  subject: string;
  sourceInstanceId: string;
  capability: string;
  scopeKey?: string;
  cursor: string;
  updatedAt: string;
}>;

export type PersistedSourceCheckpoint = Readonly<{
  subject: string;
  sourceInstanceId: string;
  capability: string;
  scopeKey: string;
  cursor: string;
  updatedAt: string;
}>;

export type PersistedSyncedEntityInput = Readonly<{
  entityKind: NormalizedEntityKind;
  entityId: string;
  sourceInstanceId: string;
  payloadJson: string;
}>;

export type PersistedSyncedEntityRecord = Readonly<{
  subject: string;
  entityKind: NormalizedEntityKind;
  entityId: string;
  sourceInstanceId: string;
  payloadJson: string;
  updatedAt: string;
}>;

export type PersistedSyncedLinkHintInput = Readonly<{
  hintId: string;
  payloadJson: string;
}>;

export type PersistedSyncedLinkHintRecord = Readonly<{
  subject: string;
  hintId: string;
  payloadJson: string;
}>;

export type PersistedPersonalCredentialInput = Readonly<{
  subject: string;
  sourceInstanceId: string;
  authMode: 'token' | 'browser-session';
  payloadJson: string;
  expiresAt?: string | null;
  updatedAt: string;
}>;

export type PersistedPersonalCredentialRecord = Readonly<{
  subject: string;
  sourceInstanceId: string;
  authMode: 'token' | 'browser-session';
  payloadJson: string;
  expiresAt: string | null;
  updatedAt: string;
}>;

export type PersistedSyncBatchInput = Readonly<{
  subject: string;
  entities: readonly PersistedSyncedEntityInput[];
  hints: readonly PersistedSyncedLinkHintInput[];
  checkpoint?: PersistedSourceCheckpointInput;
  updatedAt: string;
}>;

export type PersistedQuarantineRecord = Readonly<{
  groupKey: string;
  reason: string;
  feedbackId: string | null;
  quarantinedAt: string;
}>;

export type PersistedPerceptionRuleRecord = Readonly<{
  subject: string;
  ruleId: string;
  kind: string;
  target: string;
  value: string | null;
  reason: string;
  confirmedAt: string;
}>;

export type PersistedFeedbackRecord = Readonly<{
  feedbackId: string;
  subject: string;
  category: string;
  targetId: string | null;
  groupKey: string | null;
  summary: string;
  sanitizedDetail: string;
  status: 'confirmed-local' | 'quarantined' | 'resolved';
  createdAt: string;
  resolvedAt: string | null;
  resolutionNote: string | null;
}>;

export type PersistedHostArtifactRecord = Readonly<{
  subject: string;
  artifactId: string;
  sessionId: string;
  workspaceId: string | null;
  targetId: string;
  kind: 'branch' | 'commit' | 'pr' | 'files';
  label: string;
  ref: string | null;
  observedAt: string;
}>;

export type PersistedSourceHealthRecord = Readonly<{
  subject: string;
  sourceInstanceId: string;
  status: 'fresh' | 'stale' | 'unknown';
  lastObservedAt: string | null;
  reason: string | null;
  updatedAt: string;
}>;

export type PersistedScheduleHistoryRecord = Readonly<{
  subject: string;
  requirementId: string;
  originalPlan: string;
  currentPlan: string;
  changesJson: string;
  updatedAt: string;
}>;

export type AdapterFoundationStore = ReturnType<typeof createAdapterFoundationStore>;

type Row = Readonly<Record<string, unknown>>;

function runInTransaction<T>(db: SqliteDatabaseLike, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}

function asString(value: unknown, field: string): string {
  if (typeof value !== 'string') throw new Error(`Invalid SQLite text column: ${field}`);
  return value;
}

function asNullableString(value: unknown, field: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') throw new Error(`Invalid SQLite nullable text column: ${field}`);
  return value;
}

function asInteger(value: unknown, field: string): number {
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'number' && Number.isInteger(value)) return value;
  throw new Error(`Invalid SQLite integer column: ${field}`);
}

function asScope(value: unknown): AssetScope {
  if (value === 'enterprise' || value === 'system') return value;
  throw new Error(`Invalid persisted asset scope: ${String(value)}`);
}

function asAuthMode(value: unknown): 'token' | 'browser-session' {
  if (value === 'token' || value === 'browser-session') return value;
  throw new Error(`Invalid persisted credential auth_mode: ${String(value)}`);
}

const VALID_ENTITY_KINDS: ReadonlySet<string> = new Set<NormalizedEntityKind>([
  'work.requirement',
  'work.task',
  'work.defect',
  'work.incident',
  'work.change',
  'code.branch',
  'code.commit',
  'code.merge-request',
  'delivery.build',
  'delivery.deployment',
  'calendar.window'
]);

function asEntityKind(value: unknown): NormalizedEntityKind {
  if (typeof value === 'string' && VALID_ENTITY_KINDS.has(value)) {
    return value as NormalizedEntityKind;
  }
  throw new Error(`Invalid persisted entity_kind: ${String(value)}`);
}

function normalizeScopeKey(scopeKey: string | undefined): string {
  if (typeof scopeKey !== 'string') return DEFAULT_CHECKPOINT_SCOPE_KEY;
  const trimmed = scopeKey.trim();
  return trimmed.length > 0 ? trimmed : DEFAULT_CHECKPOINT_SCOPE_KEY;
}

function initBusinessSchema(businessDb: SqliteDatabaseLike): void {
  businessDb.exec(`
    CREATE TABLE IF NOT EXISTS installed_assets (
      scope TEXT NOT NULL,
      slot_key TEXT NOT NULL,
      package_id TEXT NOT NULL,
      package_version TEXT NOT NULL,
      system_id TEXT,
      digest TEXT NOT NULL,
      manifest_json TEXT NOT NULL,
      approved_by TEXT NOT NULL,
      approved_at TEXT NOT NULL,
      installed_at TEXT NOT NULL,
      PRIMARY KEY (scope, slot_key)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS asset_history (
      digest TEXT PRIMARY KEY,
      scope TEXT NOT NULL,
      slot_key TEXT NOT NULL,
      package_id TEXT NOT NULL,
      package_version TEXT NOT NULL,
      approved_by TEXT NOT NULL,
      approved_at TEXT NOT NULL,
      known_bad INTEGER NOT NULL DEFAULT 0,
      revoked INTEGER NOT NULL DEFAULT 0
    ) STRICT;

    CREATE TABLE IF NOT EXISTS subject_grants (
      subject TEXT PRIMARY KEY,
      active INTEGER NOT NULL,
      access_epoch INTEGER NOT NULL,
      generation INTEGER NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS source_checkpoints (
      subject TEXT NOT NULL,
      source_instance_id TEXT NOT NULL,
      capability TEXT NOT NULL,
      scope_key TEXT NOT NULL DEFAULT 'default',
      cursor TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (subject, source_instance_id, capability, scope_key)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS synced_entities (
      subject TEXT NOT NULL,
      entity_kind TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      source_instance_id TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (subject, entity_kind, entity_id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS synced_link_hints (
      subject TEXT NOT NULL,
      hint_id TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      PRIMARY KEY (subject, hint_id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS personal_custom_layers (
      subject TEXT NOT NULL,
      layer_id TEXT NOT NULL,
      spec_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (subject, layer_id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS knowledge_quarantines (
      group_key TEXT PRIMARY KEY,
      reason TEXT NOT NULL,
      feedback_id TEXT,
      quarantined_at TEXT NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS personal_perception_rules (
      subject TEXT NOT NULL,
      rule_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      target TEXT NOT NULL,
      value TEXT,
      reason TEXT NOT NULL,
      confirmed_at TEXT NOT NULL,
      PRIMARY KEY (subject, rule_id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS feedback_triage (
      feedback_id TEXT PRIMARY KEY,
      subject TEXT NOT NULL,
      category TEXT NOT NULL,
      target_id TEXT,
      group_key TEXT,
      summary TEXT NOT NULL,
      sanitized_detail TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      resolved_at TEXT,
      resolution_note TEXT
    ) STRICT;

    CREATE TABLE IF NOT EXISTS host_artifacts (
      subject TEXT NOT NULL,
      artifact_id TEXT NOT NULL,
      session_id TEXT NOT NULL,
      workspace_id TEXT,
      target_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      label TEXT NOT NULL,
      ref TEXT,
      observed_at TEXT NOT NULL,
      PRIMARY KEY (subject, artifact_id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS source_health (
      subject TEXT NOT NULL,
      source_instance_id TEXT NOT NULL,
      status TEXT NOT NULL,
      last_observed_at TEXT,
      reason TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (subject, source_instance_id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS schedule_history (
      subject TEXT NOT NULL,
      requirement_id TEXT NOT NULL,
      original_plan TEXT NOT NULL,
      current_plan TEXT NOT NULL,
      changes_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (subject, requirement_id)
    ) STRICT;
  `);

  // Seamless migration for pre-P0-5 databases that lacked scope_key in source_checkpoints.
  const cols = businessDb.prepare('PRAGMA table_info(source_checkpoints)').all() as Row[];
  const hasScopeKey = cols.some(col => col.name === 'scope_key');
  if (cols.length > 0 && !hasScopeKey) {
    runInTransaction(businessDb, () => {
      businessDb.exec(`
        ALTER TABLE source_checkpoints RENAME TO source_checkpoints_legacy;
        CREATE TABLE source_checkpoints (
          subject TEXT NOT NULL,
          source_instance_id TEXT NOT NULL,
          capability TEXT NOT NULL,
          scope_key TEXT NOT NULL DEFAULT 'default',
          cursor TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (subject, source_instance_id, capability, scope_key)
        ) STRICT;
        INSERT INTO source_checkpoints (subject, source_instance_id, capability, scope_key, cursor, updated_at)
        SELECT subject, source_instance_id, capability, 'default', cursor, updated_at
        FROM source_checkpoints_legacy;
        DROP TABLE source_checkpoints_legacy;
      `);
    });
  }
}

function initCredentialSchema(credentialDb: SqliteDatabaseLike): void {
  credentialDb.exec(`
    CREATE TABLE IF NOT EXISTS personal_credentials (
      subject TEXT NOT NULL,
      source_instance_id TEXT NOT NULL,
      auth_mode TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      expires_at TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (subject, source_instance_id)
    ) STRICT;
  `);
}

export function createAdapterFoundationStore(
  businessDb: SqliteDatabaseLike,
  credentialDb: SqliteDatabaseLike,
  onClose?: () => void
) {
  initBusinessSchema(businessDb);
  initCredentialSchema(credentialDb);

  let closed = false;

  function ensureOpen(): void {
    if (closed) throw new Error('AdapterFoundationStore is closed');
  }

  // Business DB prepared statements
  const upsertInstalledAssetStmt = businessDb.prepare(`
    INSERT INTO installed_assets (
      scope, slot_key, package_id, package_version, system_id,
      digest, manifest_json, approved_by, approved_at, installed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(scope, slot_key) DO UPDATE SET
      package_id = excluded.package_id,
      package_version = excluded.package_version,
      system_id = excluded.system_id,
      digest = excluded.digest,
      manifest_json = excluded.manifest_json,
      approved_by = excluded.approved_by,
      approved_at = excluded.approved_at,
      installed_at = excluded.installed_at
  `);

  const upsertAssetHistoryStmt = businessDb.prepare(`
    INSERT INTO asset_history (
      digest, scope, slot_key, package_id, package_version,
      approved_by, approved_at, known_bad, revoked
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0)
    ON CONFLICT(digest) DO UPDATE SET
      scope = excluded.scope,
      slot_key = excluded.slot_key,
      package_id = excluded.package_id,
      package_version = excluded.package_version,
      approved_by = excluded.approved_by,
      approved_at = excluded.approved_at
  `);

  const selectInstalledAssetsStmt = businessDb.prepare(`
    SELECT scope, slot_key, package_id, package_version, system_id,
           digest, manifest_json, approved_by, approved_at, installed_at
    FROM installed_assets
    ORDER BY CASE WHEN scope = 'enterprise' THEN 0 ELSE 1 END, slot_key ASC
  `);

  const deleteSystemAssetStmt = businessDb.prepare(`
    DELETE FROM installed_assets WHERE scope = 'system' AND slot_key = ?
  `);

  const updateKnownBadStmt = businessDb.prepare(`
    UPDATE asset_history
    SET known_bad = 1,
        revoked = CASE WHEN ? = 1 THEN 1 ELSE revoked END
    WHERE digest = ?
  `);

  const insertKnownBadTombstoneStmt = businessDb.prepare(`
    INSERT INTO asset_history (
      digest, scope, slot_key, package_id, package_version,
      approved_by, approved_at, known_bad, revoked
    ) VALUES (?, 'enterprise', 'unknown', 'unknown', '0.0.0', 'security-policy', '', 1, ?)
  `);

  const selectAssetHistoryStmt = businessDb.prepare(`
    SELECT digest, scope, slot_key, package_id, package_version,
           approved_by, approved_at, known_bad, revoked
    FROM asset_history
    ORDER BY approved_at ASC, digest ASC
  `);

  const upsertGrantStmt = businessDb.prepare(`
    INSERT INTO subject_grants (subject, active, access_epoch, generation)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(subject) DO UPDATE SET
      active = excluded.active,
      access_epoch = excluded.access_epoch,
      generation = excluded.generation
  `);

  const selectGrantsStmt = businessDb.prepare(`
    SELECT subject, active, access_epoch, generation
    FROM subject_grants
    ORDER BY subject ASC
  `);

  const upsertCheckpointStmt = businessDb.prepare(`
    INSERT INTO source_checkpoints (subject, source_instance_id, capability, scope_key, cursor, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(subject, source_instance_id, capability, scope_key) DO UPDATE SET
      cursor = excluded.cursor,
      updated_at = excluded.updated_at
  `);

  const selectAllCheckpointsStmt = businessDb.prepare(`
    SELECT subject, source_instance_id, capability, scope_key, cursor, updated_at
    FROM source_checkpoints
    ORDER BY subject ASC, source_instance_id ASC, capability ASC, scope_key ASC
  `);

  const selectSubjectCheckpointsStmt = businessDb.prepare(`
    SELECT subject, source_instance_id, capability, scope_key, cursor, updated_at
    FROM source_checkpoints
    WHERE subject = ?
    ORDER BY source_instance_id ASC, capability ASC, scope_key ASC
  `);

  const upsertEntityStmt = businessDb.prepare(`
    INSERT INTO synced_entities (subject, entity_kind, entity_id, source_instance_id, payload_json, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(subject, entity_kind, entity_id) DO UPDATE SET
      source_instance_id = excluded.source_instance_id,
      payload_json = excluded.payload_json,
      updated_at = excluded.updated_at
  `);

  const upsertLinkHintStmt = businessDb.prepare(`
    INSERT INTO synced_link_hints (subject, hint_id, payload_json)
    VALUES (?, ?, ?)
    ON CONFLICT(subject, hint_id) DO UPDATE SET
      payload_json = excluded.payload_json
  `);

  const selectAllEntitiesStmt = businessDb.prepare(`
    SELECT subject, entity_kind, entity_id, source_instance_id, payload_json, updated_at
    FROM synced_entities
    ORDER BY subject ASC, entity_kind ASC, entity_id ASC
  `);

  const selectSubjectEntitiesStmt = businessDb.prepare(`
    SELECT subject, entity_kind, entity_id, source_instance_id, payload_json, updated_at
    FROM synced_entities
    WHERE subject = ?
    ORDER BY entity_kind ASC, entity_id ASC
  `);

  const selectAllLinkHintsStmt = businessDb.prepare(`
    SELECT subject, hint_id, payload_json
    FROM synced_link_hints
    ORDER BY subject ASC, hint_id ASC
  `);

  const selectSubjectLinkHintsStmt = businessDb.prepare(`
    SELECT subject, hint_id, payload_json
    FROM synced_link_hints
    WHERE subject = ?
    ORDER BY hint_id ASC
  `);

  const deleteSubjectEntitiesStmt = businessDb.prepare(`
    DELETE FROM synced_entities WHERE subject = ?
  `);

  const deleteSubjectLinkHintsStmt = businessDb.prepare(`
    DELETE FROM synced_link_hints WHERE subject = ?
  `);

  const upsertPersonalLayerStmt = businessDb.prepare(`
    INSERT INTO personal_custom_layers (subject, layer_id, spec_json, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(subject, layer_id) DO UPDATE SET
      spec_json = excluded.spec_json,
      updated_at = excluded.updated_at
  `);

  const selectSubjectPersonalLayersStmt = businessDb.prepare(`
    SELECT subject, layer_id, spec_json, updated_at
    FROM personal_custom_layers
    WHERE subject = ?
    ORDER BY layer_id ASC
  `);

  const deletePersonalLayerStmt = businessDb.prepare(`
    DELETE FROM personal_custom_layers WHERE subject = ? AND layer_id = ?
  `);

  const deleteSubjectPersonalLayersStmt = businessDb.prepare(`
    DELETE FROM personal_custom_layers WHERE subject = ?
  `);

  const deleteSubjectCheckpointsStmt = businessDb.prepare(`
    DELETE FROM source_checkpoints WHERE subject = ?
  `);

  const upsertQuarantineStmt = businessDb.prepare(`
    INSERT INTO knowledge_quarantines (group_key, reason, feedback_id, quarantined_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(group_key) DO UPDATE SET
      reason = excluded.reason,
      feedback_id = excluded.feedback_id,
      quarantined_at = excluded.quarantined_at
  `);

  const deleteQuarantineStmt = businessDb.prepare(`
    DELETE FROM knowledge_quarantines WHERE group_key = ?
  `);

  const selectQuarantinesStmt = businessDb.prepare(`
    SELECT group_key, reason, feedback_id, quarantined_at
    FROM knowledge_quarantines
    ORDER BY quarantined_at ASC, group_key ASC
  `);

  const upsertPerceptionRuleStmt = businessDb.prepare(`
    INSERT INTO personal_perception_rules (subject, rule_id, kind, target, value, reason, confirmed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(subject, rule_id) DO UPDATE SET
      kind = excluded.kind,
      target = excluded.target,
      value = excluded.value,
      reason = excluded.reason,
      confirmed_at = excluded.confirmed_at
  `);

  const deletePerceptionRuleStmt = businessDb.prepare(`
    DELETE FROM personal_perception_rules WHERE subject = ? AND rule_id = ?
  `);

  const deleteSubjectPerceptionRulesStmt = businessDb.prepare(`
    DELETE FROM personal_perception_rules WHERE subject = ?
  `);

  const selectSubjectPerceptionRulesStmt = businessDb.prepare(`
    SELECT subject, rule_id, kind, target, value, reason, confirmed_at
    FROM personal_perception_rules
    WHERE subject = ?
    ORDER BY confirmed_at ASC, rule_id ASC
  `);

  const upsertFeedbackStmt = businessDb.prepare(`
    INSERT INTO feedback_triage (
      feedback_id, subject, category, target_id, group_key,
      summary, sanitized_detail, status, created_at, resolved_at, resolution_note
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(feedback_id) DO UPDATE SET
      status = excluded.status,
      resolved_at = excluded.resolved_at,
      resolution_note = excluded.resolution_note
  `);

  const resolveFeedbackByGroupStmt = businessDb.prepare(`
    UPDATE feedback_triage
    SET status = 'resolved', resolved_at = ?, resolution_note = ?
    WHERE group_key = ? AND status = 'quarantined'
  `);

  const selectFeedbackStmt = businessDb.prepare(`
    SELECT feedback_id, subject, category, target_id, group_key,
           summary, sanitized_detail, status, created_at, resolved_at, resolution_note
    FROM feedback_triage
    ORDER BY created_at DESC, feedback_id ASC
  `);

  const deleteSubjectFeedbackStmt = businessDb.prepare(`
    DELETE FROM feedback_triage WHERE subject = ? AND category = 'personal-preference'
  `);

  const upsertHostArtifactStmt = businessDb.prepare(`
    INSERT INTO host_artifacts (
      subject, artifact_id, session_id, workspace_id, target_id, kind, label, ref, observed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(subject, artifact_id) DO UPDATE SET
      session_id = excluded.session_id,
      workspace_id = excluded.workspace_id,
      target_id = excluded.target_id,
      kind = excluded.kind,
      label = excluded.label,
      ref = excluded.ref,
      observed_at = excluded.observed_at
  `);

  const selectSubjectHostArtifactsStmt = businessDb.prepare(`
    SELECT subject, artifact_id, session_id, workspace_id, target_id, kind, label, ref, observed_at
    FROM host_artifacts
    WHERE subject = ?
    ORDER BY observed_at DESC, artifact_id ASC
  `);

  const deleteSubjectHostArtifactsStmt = businessDb.prepare(`
    DELETE FROM host_artifacts WHERE subject = ?
  `);

  const upsertSourceHealthStmt = businessDb.prepare(`
    INSERT INTO source_health (subject, source_instance_id, status, last_observed_at, reason, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(subject, source_instance_id) DO UPDATE SET
      status = excluded.status,
      last_observed_at = COALESCE(excluded.last_observed_at, source_health.last_observed_at),
      reason = excluded.reason,
      updated_at = excluded.updated_at
  `);

  const selectSubjectSourceHealthStmt = businessDb.prepare(`
    SELECT subject, source_instance_id, status, last_observed_at, reason, updated_at
    FROM source_health
    WHERE subject = ?
    ORDER BY source_instance_id ASC
  `);

  const deleteSubjectSourceHealthStmt = businessDb.prepare(`
    DELETE FROM source_health WHERE subject = ?
  `);

  const upsertScheduleHistoryStmt = businessDb.prepare(`
    INSERT INTO schedule_history (subject, requirement_id, original_plan, current_plan, changes_json, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(subject, requirement_id) DO UPDATE SET
      original_plan = excluded.original_plan,
      current_plan = excluded.current_plan,
      changes_json = excluded.changes_json,
      updated_at = excluded.updated_at
  `);

  const selectSubjectScheduleHistoryStmt = businessDb.prepare(`
    SELECT subject, requirement_id, original_plan, current_plan, changes_json, updated_at
    FROM schedule_history
    WHERE subject = ?
    ORDER BY requirement_id ASC
  `);

  const deleteSubjectScheduleHistoryStmt = businessDb.prepare(`
    DELETE FROM schedule_history WHERE subject = ?
  `);

  // Isolated Personal Credential DB prepared statements
  const upsertCredentialStmt = credentialDb.prepare(`
    INSERT INTO personal_credentials (
      subject, source_instance_id, auth_mode, payload_json, expires_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(subject, source_instance_id) DO UPDATE SET
      auth_mode = excluded.auth_mode,
      payload_json = excluded.payload_json,
      expires_at = excluded.expires_at,
      updated_at = excluded.updated_at
  `);

  const deleteCredentialStmt = credentialDb.prepare(`
    DELETE FROM personal_credentials WHERE subject = ? AND source_instance_id = ?
  `);

  const deleteSubjectCredentialsStmt = credentialDb.prepare(`
    DELETE FROM personal_credentials WHERE subject = ?
  `);

  const selectAllCredentialsStmt = credentialDb.prepare(`
    SELECT subject, source_instance_id, auth_mode, payload_json, expires_at, updated_at
    FROM personal_credentials
    ORDER BY subject ASC, source_instance_id ASC
  `);

  const selectSubjectCredentialsStmt = credentialDb.prepare(`
    SELECT subject, source_instance_id, auth_mode, payload_json, expires_at, updated_at
    FROM personal_credentials
    WHERE subject = ?
    ORDER BY source_instance_id ASC
  `);

  function saveInstalledAsset(record: PersistedInstalledAssetInput): void {
    ensureOpen();
    runInTransaction(businessDb, () => {
      const systemId = record.scope === 'system' ? (record.systemId ?? record.slotKey) : null;
      upsertInstalledAssetStmt.run(
        record.scope,
        record.slotKey,
        record.packageId,
        record.packageVersion,
        systemId,
        record.digest,
        record.manifestJson,
        record.approvedBy,
        record.approvedAt,
        record.installedAt
      );
      upsertAssetHistoryStmt.run(
        record.digest,
        record.scope,
        record.slotKey,
        record.packageId,
        record.packageVersion,
        record.approvedBy,
        record.approvedAt
      );
    });
  }

  function loadInstalledAssets(): readonly PersistedInstalledAssetRecord[] {
    ensureOpen();
    const rows = selectInstalledAssetsStmt.all() as Row[];
    return Object.freeze(rows.map(row => Object.freeze({
      scope: asScope(row.scope),
      slotKey: asString(row.slot_key, 'slot_key'),
      packageId: asString(row.package_id, 'package_id'),
      packageVersion: asString(row.package_version, 'package_version'),
      systemId: asNullableString(row.system_id, 'system_id'),
      digest: asString(row.digest, 'digest'),
      manifestJson: asString(row.manifest_json, 'manifest_json'),
      approvedBy: asString(row.approved_by, 'approved_by'),
      approvedAt: asString(row.approved_at, 'approved_at'),
      installedAt: asString(row.installed_at, 'installed_at')
    })));
  }

  function unmountSystemAsset(systemId: string): boolean {
    ensureOpen();
    return runInTransaction(businessDb, () => {
      const res = deleteSystemAssetStmt.run(systemId);
      return Number(res.changes) > 0;
    });
  }

  function markDigestKnownBad(
    digest: string,
    options?: Readonly<{ revoked?: boolean }>
  ): boolean {
    ensureOpen();
    const revokedFlag = options?.revoked === false ? 0 : 1;
    return runInTransaction(businessDb, () => {
      const res = updateKnownBadStmt.run(revokedFlag, digest);
      if (Number(res.changes) > 0) return true;
      insertKnownBadTombstoneStmt.run(digest, revokedFlag);
      return true;
    });
  }

  function loadAssetHistory(): readonly PersistedAssetHistoryRecord[] {
    ensureOpen();
    const rows = selectAssetHistoryStmt.all() as Row[];
    return Object.freeze(rows.map(row => Object.freeze({
      digest: asString(row.digest, 'digest'),
      scope: asScope(row.scope),
      slotKey: asString(row.slot_key, 'slot_key'),
      packageId: asString(row.package_id, 'package_id'),
      packageVersion: asString(row.package_version, 'package_version'),
      approvedBy: asString(row.approved_by, 'approved_by'),
      approvedAt: asString(row.approved_at, 'approved_at'),
      knownBad: asInteger(row.known_bad, 'known_bad') !== 0,
      revoked: asInteger(row.revoked, 'revoked') !== 0
    })));
  }

  function saveGrant(record: PersistedSubjectGrant): void {
    ensureOpen();
    runInTransaction(businessDb, () => {
      upsertGrantStmt.run(
        record.subject,
        record.active ? 1 : 0,
        record.accessEpoch,
        record.generation
      );
    });
  }

  function loadGrants(): readonly PersistedSubjectGrant[] {
    ensureOpen();
    const rows = selectGrantsStmt.all() as Row[];
    return Object.freeze(rows.map(row => Object.freeze({
      subject: asString(row.subject, 'subject'),
      active: asInteger(row.active, 'active') !== 0,
      accessEpoch: asInteger(row.access_epoch, 'access_epoch'),
      generation: asInteger(row.generation, 'generation')
    })));
  }

  function saveCheckpoint(record: PersistedSourceCheckpointInput): void {
    ensureOpen();
    runInTransaction(businessDb, () => {
      upsertCheckpointStmt.run(
        record.subject,
        record.sourceInstanceId,
        record.capability,
        normalizeScopeKey(record.scopeKey),
        record.cursor,
        record.updatedAt
      );
    });
  }

  function loadCheckpoints(subject?: string): readonly PersistedSourceCheckpoint[] {
    ensureOpen();
    const rows = (subject === undefined
      ? selectAllCheckpointsStmt.all()
      : selectSubjectCheckpointsStmt.all(subject)) as Row[];
    return Object.freeze(rows.map(row => Object.freeze({
      subject: asString(row.subject, 'subject'),
      sourceInstanceId: asString(row.source_instance_id, 'source_instance_id'),
      capability: asString(row.capability, 'capability'),
      scopeKey: asString(row.scope_key, 'scope_key'),
      cursor: asString(row.cursor, 'cursor'),
      updatedAt: asString(row.updated_at, 'updated_at')
    })));
  }

  function upsertEntities(
    subject: string,
    entities: readonly PersistedSyncedEntityInput[],
    updatedAt: string
  ): void {
    ensureOpen();
    if (entities.length === 0) return;
    runInTransaction(businessDb, () => {
      for (const entity of entities) {
        upsertEntityStmt.run(
          subject,
          entity.entityKind,
          entity.entityId,
          entity.sourceInstanceId,
          entity.payloadJson,
          updatedAt
        );
      }
    });
  }

  function upsertLinkHints(
    subject: string,
    hints: readonly PersistedSyncedLinkHintInput[]
  ): void {
    ensureOpen();
    if (hints.length === 0) return;
    runInTransaction(businessDb, () => {
      for (const hint of hints) {
        upsertLinkHintStmt.run(subject, hint.hintId, hint.payloadJson);
      }
    });
  }

  function commitSyncBatch(batch: PersistedSyncBatchInput): void {
    ensureOpen();
    if (batch.entities.length === 0 && batch.hints.length === 0 && !batch.checkpoint) return;
    runInTransaction(businessDb, () => {
      for (const entity of batch.entities) {
        upsertEntityStmt.run(
          batch.subject,
          entity.entityKind,
          entity.entityId,
          entity.sourceInstanceId,
          entity.payloadJson,
          batch.updatedAt
        );
      }
      for (const hint of batch.hints) {
        upsertLinkHintStmt.run(batch.subject, hint.hintId, hint.payloadJson);
      }
      if (batch.checkpoint) {
        upsertCheckpointStmt.run(
          batch.checkpoint.subject,
          batch.checkpoint.sourceInstanceId,
          batch.checkpoint.capability,
          normalizeScopeKey(batch.checkpoint.scopeKey),
          batch.checkpoint.cursor,
          batch.checkpoint.updatedAt
        );
      }
    });
  }

  function loadSubjectSyncedState(subject?: string): Readonly<{
    entities: readonly PersistedSyncedEntityRecord[];
    linkHints: readonly PersistedSyncedLinkHintRecord[];
  }> {
    ensureOpen();
    const entityRows = (subject === undefined
      ? selectAllEntitiesStmt.all()
      : selectSubjectEntitiesStmt.all(subject)) as Row[];
    const hintRows = (subject === undefined
      ? selectAllLinkHintsStmt.all()
      : selectSubjectLinkHintsStmt.all(subject)) as Row[];

    const entities = Object.freeze(entityRows.map(row => Object.freeze({
      subject: asString(row.subject, 'subject'),
      entityKind: asEntityKind(row.entity_kind),
      entityId: asString(row.entity_id, 'entity_id'),
      sourceInstanceId: asString(row.source_instance_id, 'source_instance_id'),
      payloadJson: asString(row.payload_json, 'payload_json'),
      updatedAt: asString(row.updated_at, 'updated_at')
    })));

    const linkHints = Object.freeze(hintRows.map(row => Object.freeze({
      subject: asString(row.subject, 'subject'),
      hintId: asString(row.hint_id, 'hint_id'),
      payloadJson: asString(row.payload_json, 'payload_json')
    })));

    return Object.freeze({ entities, linkHints });
  }

  function clearSubjectSyncedState(subject: string): void {
    ensureOpen();
    runInTransaction(businessDb, () => {
      deleteSubjectEntitiesStmt.run(subject);
      deleteSubjectLinkHintsStmt.run(subject);
      deleteSubjectCheckpointsStmt.run(subject);
    });
  }

  function revokeSubjectAtomic(
    subject: string,
    nextAccessEpoch: number,
    nextGeneration: number
  ): void {
    ensureOpen();
    runInTransaction(businessDb, () => {
      upsertGrantStmt.run(subject, 0, nextAccessEpoch, nextGeneration);
      deleteSubjectEntitiesStmt.run(subject);
      deleteSubjectLinkHintsStmt.run(subject);
      deleteSubjectCheckpointsStmt.run(subject);
      deleteSubjectPersonalLayersStmt.run(subject);
      deleteSubjectPerceptionRulesStmt.run(subject);
      deleteSubjectFeedbackStmt.run(subject);
      deleteSubjectHostArtifactsStmt.run(subject);
      deleteSubjectSourceHealthStmt.run(subject);
      deleteSubjectScheduleHistoryStmt.run(subject);
    });
    runInTransaction(credentialDb, () => {
      deleteSubjectCredentialsStmt.run(subject);
    });
  }

  function purgeInactiveSubjectData(subject: string): void {
    ensureOpen();
    runInTransaction(businessDb, () => {
      deleteSubjectEntitiesStmt.run(subject);
      deleteSubjectLinkHintsStmt.run(subject);
      deleteSubjectCheckpointsStmt.run(subject);
      deleteSubjectPersonalLayersStmt.run(subject);
      deleteSubjectPerceptionRulesStmt.run(subject);
      deleteSubjectFeedbackStmt.run(subject);
      deleteSubjectHostArtifactsStmt.run(subject);
      deleteSubjectSourceHealthStmt.run(subject);
      deleteSubjectScheduleHistoryStmt.run(subject);
    });
    runInTransaction(credentialDb, () => {
      deleteSubjectCredentialsStmt.run(subject);
    });
  }

  function saveQuarantine(record: PersistedQuarantineRecord): void {
    ensureOpen();
    runInTransaction(businessDb, () => {
      upsertQuarantineStmt.run(record.groupKey, record.reason, record.feedbackId, record.quarantinedAt);
    });
  }

  function clearQuarantine(groupKey: string, resolvedAt?: string, resolutionNote?: string): boolean {
    ensureOpen();
    return runInTransaction(businessDb, () => {
      const res = deleteQuarantineStmt.run(groupKey);
      if (resolvedAt) {
        resolveFeedbackByGroupStmt.run(resolvedAt, resolutionNote ?? 'Resolved by adapter upgrade/replay', groupKey);
      }
      return Number(res.changes) > 0;
    });
  }

  function loadQuarantines(): readonly PersistedQuarantineRecord[] {
    ensureOpen();
    const rows = selectQuarantinesStmt.all() as Row[];
    return Object.freeze(rows.map(row => Object.freeze({
      groupKey: asString(row.group_key, 'group_key'),
      reason: asString(row.reason, 'reason'),
      feedbackId: asNullableString(row.feedback_id, 'feedback_id'),
      quarantinedAt: asString(row.quarantined_at, 'quarantined_at')
    })));
  }

  function savePerceptionRule(record: PersistedPerceptionRuleRecord): void {
    ensureOpen();
    runInTransaction(businessDb, () => {
      upsertPerceptionRuleStmt.run(
        record.subject,
        record.ruleId,
        record.kind,
        record.target,
        record.value,
        record.reason,
        record.confirmedAt
      );
    });
  }

  function deletePerceptionRule(subject: string, ruleId: string): boolean {
    ensureOpen();
    return runInTransaction(businessDb, () => {
      const res = deletePerceptionRuleStmt.run(subject, ruleId);
      return Number(res.changes) > 0;
    });
  }

  function loadPerceptionRules(subject: string): readonly PersistedPerceptionRuleRecord[] {
    ensureOpen();
    const rows = selectSubjectPerceptionRulesStmt.all(subject) as Row[];
    return Object.freeze(rows.map(row => Object.freeze({
      subject: asString(row.subject, 'subject'),
      ruleId: asString(row.rule_id, 'rule_id'),
      kind: asString(row.kind, 'kind'),
      target: asString(row.target, 'target'),
      value: asNullableString(row.value, 'value'),
      reason: asString(row.reason, 'reason'),
      confirmedAt: asString(row.confirmed_at, 'confirmed_at')
    })));
  }

  function saveFeedback(record: PersistedFeedbackRecord): void {
    ensureOpen();
    runInTransaction(businessDb, () => {
      upsertFeedbackStmt.run(
        record.feedbackId,
        record.subject,
        record.category,
        record.targetId,
        record.groupKey,
        record.summary,
        record.sanitizedDetail,
        record.status,
        record.createdAt,
        record.resolvedAt,
        record.resolutionNote
      );
    });
  }

  function loadFeedback(): readonly PersistedFeedbackRecord[] {
    ensureOpen();
    const rows = selectFeedbackStmt.all() as Row[];
    return Object.freeze(rows.map(row => {
      const status = asString(row.status, 'status');
      const normalizedStatus: PersistedFeedbackRecord['status'] =
        status === 'confirmed-local' || status === 'quarantined' || status === 'resolved'
          ? status
          : 'quarantined';
      return Object.freeze({
        feedbackId: asString(row.feedback_id, 'feedback_id'),
        subject: asString(row.subject, 'subject'),
        category: asString(row.category, 'category'),
        targetId: asNullableString(row.target_id, 'target_id'),
        groupKey: asNullableString(row.group_key, 'group_key'),
        summary: asString(row.summary, 'summary'),
        sanitizedDetail: asString(row.sanitized_detail, 'sanitized_detail'),
        status: normalizedStatus,
        createdAt: asString(row.created_at, 'created_at'),
        resolvedAt: asNullableString(row.resolved_at, 'resolved_at'),
        resolutionNote: asNullableString(row.resolution_note, 'resolution_note')
      });
    }));
  }

  function saveHostArtifact(record: PersistedHostArtifactRecord): void {
    ensureOpen();
    runInTransaction(businessDb, () => {
      upsertHostArtifactStmt.run(
        record.subject,
        record.artifactId,
        record.sessionId,
        record.workspaceId,
        record.targetId,
        record.kind,
        record.label,
        record.ref,
        record.observedAt
      );
    });
  }

  function loadHostArtifacts(subject: string): readonly PersistedHostArtifactRecord[] {
    ensureOpen();
    const rows = selectSubjectHostArtifactsStmt.all(subject) as Row[];
    return Object.freeze(rows.map(row => {
      const kind = asString(row.kind, 'kind');
      const normalizedKind: PersistedHostArtifactRecord['kind'] =
        kind === 'branch' || kind === 'commit' || kind === 'pr' || kind === 'files' ? kind : 'files';
      return Object.freeze({
        subject: asString(row.subject, 'subject'),
        artifactId: asString(row.artifact_id, 'artifact_id'),
        sessionId: asString(row.session_id, 'session_id'),
        workspaceId: asNullableString(row.workspace_id, 'workspace_id'),
        targetId: asString(row.target_id, 'target_id'),
        kind: normalizedKind,
        label: asString(row.label, 'label'),
        ref: asNullableString(row.ref, 'ref'),
        observedAt: asString(row.observed_at, 'observed_at')
      });
    }));
  }

  function saveSourceHealth(record: PersistedSourceHealthRecord): void {
    ensureOpen();
    runInTransaction(businessDb, () => {
      upsertSourceHealthStmt.run(
        record.subject,
        record.sourceInstanceId,
        record.status,
        record.lastObservedAt,
        record.reason,
        record.updatedAt
      );
    });
  }

  function loadSourceHealth(subject: string): readonly PersistedSourceHealthRecord[] {
    ensureOpen();
    const rows = selectSubjectSourceHealthStmt.all(subject) as Row[];
    return Object.freeze(rows.map(row => {
      const status = asString(row.status, 'status');
      const normalizedStatus: PersistedSourceHealthRecord['status'] =
        status === 'fresh' || status === 'stale' ? status : 'unknown';
      return Object.freeze({
        subject: asString(row.subject, 'subject'),
        sourceInstanceId: asString(row.source_instance_id, 'source_instance_id'),
        status: normalizedStatus,
        lastObservedAt: asNullableString(row.last_observed_at, 'last_observed_at'),
        reason: asNullableString(row.reason, 'reason'),
        updatedAt: asString(row.updated_at, 'updated_at')
      });
    }));
  }

  function saveScheduleHistory(record: PersistedScheduleHistoryRecord): void {
    ensureOpen();
    runInTransaction(businessDb, () => {
      upsertScheduleHistoryStmt.run(
        record.subject,
        record.requirementId,
        record.originalPlan,
        record.currentPlan,
        record.changesJson,
        record.updatedAt
      );
    });
  }

  function loadScheduleHistory(subject: string): readonly PersistedScheduleHistoryRecord[] {
    ensureOpen();
    const rows = selectSubjectScheduleHistoryStmt.all(subject) as Row[];
    return Object.freeze(rows.map(row => Object.freeze({
      subject: asString(row.subject, 'subject'),
      requirementId: asString(row.requirement_id, 'requirement_id'),
      originalPlan: asString(row.original_plan, 'original_plan'),
      currentPlan: asString(row.current_plan, 'current_plan'),
      changesJson: asString(row.changes_json, 'changes_json'),
      updatedAt: asString(row.updated_at, 'updated_at')
    })));
  }

  function savePersonalLayer(subject: string, layerId: string, specJson: string, updatedAt: string): void {
    ensureOpen();
    runInTransaction(businessDb, () => {
      upsertPersonalLayerStmt.run(subject, layerId, specJson, updatedAt);
    });
  }

  function deletePersonalLayer(subject: string, layerId: string): boolean {
    ensureOpen();
    return runInTransaction(businessDb, () => {
      const res = deletePersonalLayerStmt.run(subject, layerId);
      return Number(res.changes) > 0;
    });
  }

  function loadPersonalLayers(subject: string): readonly Readonly<{
    subject: string;
    layerId: string;
    specJson: string;
    updatedAt: string;
  }>[] {
    ensureOpen();
    const rows = selectSubjectPersonalLayersStmt.all(subject) as Row[];
    return Object.freeze(rows.map(row => Object.freeze({
      subject: asString(row.subject, 'subject'),
      layerId: asString(row.layer_id, 'layer_id'),
      specJson: asString(row.spec_json, 'spec_json'),
      updatedAt: asString(row.updated_at, 'updated_at')
    })));
  }

  function saveCredential(record: PersistedPersonalCredentialInput): void {
    ensureOpen();
    runInTransaction(credentialDb, () => {
      upsertCredentialStmt.run(
        record.subject,
        record.sourceInstanceId,
        record.authMode,
        record.payloadJson,
        record.expiresAt ?? null,
        record.updatedAt
      );
    });
  }

  function deleteCredential(subject: string, sourceInstanceId: string): boolean {
    ensureOpen();
    return runInTransaction(credentialDb, () => {
      const res = deleteCredentialStmt.run(subject, sourceInstanceId);
      return Number(res.changes) > 0;
    });
  }

  function deleteSubjectCredentials(subject: string): number {
    ensureOpen();
    return runInTransaction(credentialDb, () => {
      const res = deleteSubjectCredentialsStmt.run(subject);
      return Number(res.changes);
    });
  }

  function loadCredentials(subject?: string): readonly PersistedPersonalCredentialRecord[] {
    ensureOpen();
    const rows = (subject === undefined
      ? selectAllCredentialsStmt.all()
      : selectSubjectCredentialsStmt.all(subject)) as Row[];
    return Object.freeze(rows.map(row => Object.freeze({
      subject: asString(row.subject, 'subject'),
      sourceInstanceId: asString(row.source_instance_id, 'source_instance_id'),
      authMode: asAuthMode(row.auth_mode),
      payloadJson: asString(row.payload_json, 'payload_json'),
      expiresAt: asNullableString(row.expires_at, 'expires_at'),
      updatedAt: asString(row.updated_at, 'updated_at')
    })));
  }

  function close(): void {
    if (closed) return;
    closed = true;
    let firstError: unknown;
    try {
      credentialDb.close();
    } catch (error) {
      firstError = error;
    }
    try {
      businessDb.close();
    } catch (error) {
      if (firstError === undefined) firstError = error;
    }
    if (onClose) {
      try {
        onClose();
      } catch (error) {
        if (firstError === undefined) firstError = error;
      }
    }
    if (firstError !== undefined) throw firstError;
  }

  return Object.freeze({
    saveInstalledAsset,
    loadInstalledAssets,
    unmountSystemAsset,
    markDigestKnownBad,
    loadAssetHistory,
    saveGrant,
    loadGrants,
    saveCheckpoint,
    loadCheckpoints,
    upsertEntities,
    upsertLinkHints,
    commitSyncBatch,
    loadSubjectSyncedState,
    clearSubjectSyncedState,
    revokeSubjectAtomic,
    purgeInactiveSubjectData,
    savePersonalLayer,
    deletePersonalLayer,
    loadPersonalLayers,
    saveQuarantine,
    clearQuarantine,
    loadQuarantines,
    savePerceptionRule,
    deletePerceptionRule,
    loadPerceptionRules,
    saveFeedback,
    loadFeedback,
    saveHostArtifact,
    loadHostArtifacts,
    saveSourceHealth,
    loadSourceHealth,
    saveScheduleHistory,
    loadScheduleHistory,
    saveCredential,
    deleteCredential,
    deleteSubjectCredentials,
    loadCredentials,
    close
  });
}
