// Adapter Sync Domain SQLite Repository (synced_entities, synced_link_hints,
// source_checkpoints, source_health, schedule_history, seen_receipts, subject_revisions).

import {
  canonicalStableJson,
  type NormalizedEntityKind,
  type ReadMode,
  type ScheduleHistoryEntry,
  type SeenReceiptRecord,
  type SourceCheckpointEntry,
  type SourceHealthEntry
} from '@worknerve/contracts/adapter-sdk';
import { runSqliteTransaction } from '../kernels/transaction/index.ts';
import type { SqliteRepoDatabaseLike } from './integration-asset-repo.ts';

export const DEFAULT_CHECKPOINT_SCOPE_KEY = 'default' as const;

export type SourceCheckpointInput = Readonly<{
  subject: string;
  sourceInstanceId: string;
  capability: string;
  scopeKey?: string;
  cursor: string;
  updatedAt: string;
}>;

export type SyncedEntityInput = Readonly<{
  entityKind: NormalizedEntityKind;
  entityId: string;
  sourceInstanceId: string;
  payloadJson: string;
}>;

export type SyncedEntityRecord = Readonly<{
  subject: string;
  entityKind: NormalizedEntityKind;
  entityId: string;
  sourceInstanceId: string;
  payloadJson: string;
  updatedAt: string;
  isBaseline?: boolean;
}>;

export type SubjectViewerIdentityRecord = Readonly<{
  personId: string;
  displayName?: string;
  confirmedAt: string;
}>;

export type SubjectSyncResetCounts = Readonly<{
  entityCount: number;
  seenCount: number;
  hadViewerIdentity: boolean;
}>;

export type SyncedLinkHintInput = Readonly<{
  hintId: string;
  payloadJson: string;
}>;

export type SyncedLinkHintRecord = Readonly<{
  subject: string;
  hintId: string;
  payloadJson: string;
}>;

export type SyncBatchInput = Readonly<{
  subject: string;
  entities: readonly SyncedEntityInput[];
  hints: readonly SyncedLinkHintInput[];
  checkpoint?: SourceCheckpointInput;
  updatedAt: string;
}>;

export type AtomicSyncCommitInput = Readonly<{
  subject: string;
  sourceInstanceId: string;
  capability?: string;
  scopeKey?: string;
  mode?: ReadMode;
  hasMorePages?: boolean;
  entities: readonly SyncedEntityInput[];
  hints: readonly SyncedLinkHintInput[];
  checkpoint?: SourceCheckpointInput;
  health: SourceHealthEntry;
  scheduleUpdates?: readonly ScheduleHistoryEntry[];
  updatedAt: string;
}>;

type Row = Readonly<Record<string, unknown>>;

const VALID_ENTITY_KINDS: ReadonlySet<string> = new Set<NormalizedEntityKind>([
  'work.requirement',
  'work.task',
  'work.defect',
  'work.incident',
  'work.change',
  'work.document',
  'work.discussion',
  'code.branch',
  'code.commit',
  'code.merge-request',
  'delivery.build',
  'delivery.deployment',
  'calendar.window'
]);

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

function asEntityKind(value: unknown): NormalizedEntityKind {
  if (typeof value === 'string' && VALID_ENTITY_KINDS.has(value)) {
    return value as NormalizedEntityKind;
  }
  throw new Error(`Invalid persisted entity_kind: ${String(value)}`);
}

export function normalizeCheckpointScopeKey(scopeKey: string | undefined): string {
  if (typeof scopeKey !== 'string') return DEFAULT_CHECKPOINT_SCOPE_KEY;
  const trimmed = scopeKey.trim();
  return trimmed.length > 0 ? trimmed : DEFAULT_CHECKPOINT_SCOPE_KEY;
}

export function computeEntityBaselineFingerprint(payloadJson: string): string {
  try {
    const parsed = JSON.parse(payloadJson) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const clone: Record<string, unknown> = { ...(parsed as Record<string, unknown>) };
      delete clone.observedAt;
      return canonicalStableJson(clone);
    }
  } catch {
    // Fall back to raw JSON string if unparseable.
  }
  return payloadJson;
}

export function initAdapterSyncSchema(businessDb: SqliteRepoDatabaseLike): void {
  businessDb.exec(`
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
      is_baseline INTEGER NOT NULL DEFAULT 0,
      baseline_fingerprint TEXT,
      PRIMARY KEY (subject, entity_kind, entity_id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS synced_link_hints (
      subject TEXT NOT NULL,
      hint_id TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      PRIMARY KEY (subject, hint_id)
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

    CREATE TABLE IF NOT EXISTS seen_receipts (
      subject TEXT NOT NULL,
      target_key TEXT NOT NULL,
      seen_revision INTEGER NOT NULL,
      seen_at TEXT NOT NULL,
      PRIMARY KEY (subject, target_key)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS subject_revisions (
      subject TEXT PRIMARY KEY,
      commit_revision INTEGER NOT NULL,
      baseline_revision INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS source_baseline_markers (
      subject TEXT NOT NULL,
      source_instance_id TEXT NOT NULL,
      capability TEXT NOT NULL,
      scope_key TEXT NOT NULL DEFAULT 'default',
      baseline_revision INTEGER NOT NULL,
      completed_at TEXT NOT NULL,
      PRIMARY KEY (subject, source_instance_id, capability, scope_key)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS subject_viewer_identities (
      subject TEXT PRIMARY KEY,
      person_id TEXT NOT NULL,
      display_name TEXT,
      confirmed_at TEXT NOT NULL
    ) STRICT;
  `);

  const cols = businessDb.prepare('PRAGMA table_info(source_checkpoints)').all() as Row[];
  const hasScopeKey = cols.some(col => col.name === 'scope_key');
  if (cols.length > 0 && !hasScopeKey) {
    runSqliteTransaction(businessDb, () => {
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

  const entCols = businessDb.prepare('PRAGMA table_info(synced_entities)').all() as Row[];
  if (entCols.length > 0) {
    const hasIsBaseline = entCols.some(col => col.name === 'is_baseline');
    const hasBaselineFp = entCols.some(col => col.name === 'baseline_fingerprint');
    if (!hasIsBaseline || !hasBaselineFp) {
      runSqliteTransaction(businessDb, () => {
        if (!hasIsBaseline) {
          businessDb.exec('ALTER TABLE synced_entities ADD COLUMN is_baseline INTEGER NOT NULL DEFAULT 0;');
        }
        if (!hasBaselineFp) {
          businessDb.exec('ALTER TABLE synced_entities ADD COLUMN baseline_fingerprint TEXT;');
        }
      });
    }
  }

  const revCols = businessDb.prepare('PRAGMA table_info(subject_revisions)').all() as Row[];
  if (revCols.length > 0 && !revCols.some(col => col.name === 'baseline_revision')) {
    runSqliteTransaction(businessDb, () => {
      businessDb.exec('ALTER TABLE subject_revisions ADD COLUMN baseline_revision INTEGER NOT NULL DEFAULT 0;');
    });
  }
}

export function createAdapterSyncRepo(
  businessDb: SqliteRepoDatabaseLike,
  ensureOpen: () => void
) {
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

  const deleteSubjectCheckpointsStmt = businessDb.prepare(`
    DELETE FROM source_checkpoints WHERE subject = ?
  `);

  const deleteSingleCheckpointStmt = businessDb.prepare(`
    DELETE FROM source_checkpoints
    WHERE subject = ? AND source_instance_id = ? AND capability = ? AND scope_key = ?
  `);

  const upsertEntityStmt = businessDb.prepare(`
    INSERT INTO synced_entities (
      subject, entity_kind, entity_id, source_instance_id, payload_json, updated_at, is_baseline, baseline_fingerprint
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(subject, entity_kind, entity_id) DO UPDATE SET
      source_instance_id = excluded.source_instance_id,
      payload_json = excluded.payload_json,
      updated_at = excluded.updated_at,
      is_baseline = CASE
        WHEN excluded.is_baseline = 1 THEN 1
        WHEN synced_entities.is_baseline = 1
          AND synced_entities.baseline_fingerprint IS NOT NULL
          AND synced_entities.baseline_fingerprint = excluded.baseline_fingerprint
        THEN 1
        ELSE 0
      END,
      baseline_fingerprint = CASE
        WHEN excluded.is_baseline = 1 THEN excluded.baseline_fingerprint
        WHEN synced_entities.is_baseline = 1
          AND synced_entities.baseline_fingerprint IS NOT NULL
          AND synced_entities.baseline_fingerprint = excluded.baseline_fingerprint
        THEN synced_entities.baseline_fingerprint
        ELSE NULL
      END
  `);

  const upsertLinkHintStmt = businessDb.prepare(`
    INSERT INTO synced_link_hints (subject, hint_id, payload_json)
    VALUES (?, ?, ?)
    ON CONFLICT(subject, hint_id) DO UPDATE SET
      payload_json = excluded.payload_json
  `);

  const selectAllEntitiesStmt = businessDb.prepare(`
    SELECT subject, entity_kind, entity_id, source_instance_id, payload_json, updated_at, is_baseline
    FROM synced_entities
    ORDER BY subject ASC, entity_kind ASC, entity_id ASC
  `);

  const selectSubjectEntitiesStmt = businessDb.prepare(`
    SELECT subject, entity_kind, entity_id, source_instance_id, payload_json, updated_at, is_baseline
    FROM synced_entities
    WHERE subject = ?
    ORDER BY entity_kind ASC, entity_id ASC
  `);

  const selectSubjectBaselineEntityKeysStmt = businessDb.prepare(`
    SELECT entity_kind, entity_id
    FROM synced_entities
    WHERE subject = ? AND is_baseline = 1
    ORDER BY entity_kind ASC, entity_id ASC
  `);

  const countSubjectEntitiesStmt = businessDb.prepare(`
    SELECT COUNT(*) AS c FROM synced_entities WHERE subject = ?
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

  const selectSubjectSourceEntitiesStmt = businessDb.prepare(`
    SELECT entity_kind, entity_id
    FROM synced_entities
    WHERE subject = ? AND source_instance_id = ?
    ORDER BY entity_kind ASC, entity_id ASC
  `);

  const deleteSingleSyncedEntityStmt = businessDb.prepare(`
    DELETE FROM synced_entities
    WHERE subject = ? AND entity_kind = ? AND entity_id = ?
  `);

  const deleteSingleSyncedLinkHintStmt = businessDb.prepare(`
    DELETE FROM synced_link_hints
    WHERE subject = ? AND hint_id = ?
  `);

  const deleteSubjectEntitiesStmt = businessDb.prepare(`
    DELETE FROM synced_entities WHERE subject = ?
  `);

  const deleteSubjectLinkHintsStmt = businessDb.prepare(`
    DELETE FROM synced_link_hints WHERE subject = ?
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

  const deleteSingleSourceHealthStmt = businessDb.prepare(`
    DELETE FROM source_health WHERE subject = ? AND source_instance_id = ?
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

  const upsertSeenReceiptStmt = businessDb.prepare(`
    INSERT INTO seen_receipts (subject, target_key, seen_revision, seen_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(subject, target_key) DO UPDATE SET
      seen_revision = CASE
        WHEN excluded.seen_revision > seen_receipts.seen_revision THEN excluded.seen_revision
        ELSE seen_receipts.seen_revision
      END,
      seen_at = excluded.seen_at
  `);

  const selectSubjectSeenReceiptsStmt = businessDb.prepare(`
    SELECT subject, target_key, seen_revision, seen_at
    FROM seen_receipts
    WHERE subject = ?
    ORDER BY target_key ASC
  `);

  const deleteSubjectSeenReceiptsStmt = businessDb.prepare(`
    DELETE FROM seen_receipts WHERE subject = ?
  `);

  const countSubjectSeenReceiptsStmt = businessDb.prepare(`
    SELECT COUNT(*) AS c FROM seen_receipts WHERE subject = ?
  `);

  const bumpSubjectRevisionStmt = businessDb.prepare(`
    INSERT INTO subject_revisions (subject, commit_revision, baseline_revision, updated_at)
    VALUES (?, 1, 0, ?)
    ON CONFLICT(subject) DO UPDATE SET
      commit_revision = subject_revisions.commit_revision + 1,
      updated_at = excluded.updated_at
  `);

  const selectSubjectRevisionStmt = businessDb.prepare(`
    SELECT commit_revision, baseline_revision FROM subject_revisions WHERE subject = ?
  `);

  const setSubjectBaselineRevisionIfUnsetStmt = businessDb.prepare(`
    UPDATE subject_revisions
    SET baseline_revision = ?
    WHERE subject = ? AND baseline_revision = 0
  `);

  const selectAllSubjectRevisionsStmt = businessDb.prepare(`
    SELECT subject, commit_revision FROM subject_revisions ORDER BY subject ASC
  `);

  const deleteSubjectRevisionStmt = businessDb.prepare(`
    DELETE FROM subject_revisions WHERE subject = ?
  `);

  const selectBaselineMarkerStmt = businessDb.prepare(`
    SELECT baseline_revision
    FROM source_baseline_markers
    WHERE subject = ? AND source_instance_id = ? AND capability = ? AND scope_key = ?
  `);

  const upsertBaselineMarkerStmt = businessDb.prepare(`
    INSERT INTO source_baseline_markers (
      subject, source_instance_id, capability, scope_key, baseline_revision, completed_at
    ) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(subject, source_instance_id, capability, scope_key) DO UPDATE SET
      baseline_revision = excluded.baseline_revision,
      completed_at = excluded.completed_at
  `);

  const deleteSubjectBaselineMarkersStmt = businessDb.prepare(`
    DELETE FROM source_baseline_markers WHERE subject = ?
  `);

  const selectSubjectViewerIdentityStmt = businessDb.prepare(`
    SELECT subject, person_id, display_name, confirmed_at
    FROM subject_viewer_identities
    WHERE subject = ?
  `);

  const upsertSubjectViewerIdentityStmt = businessDb.prepare(`
    INSERT INTO subject_viewer_identities (subject, person_id, display_name, confirmed_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(subject) DO UPDATE SET
      person_id = excluded.person_id,
      display_name = excluded.display_name,
      confirmed_at = excluded.confirmed_at
  `);

  const deleteSubjectViewerIdentityStmt = businessDb.prepare(`
    DELETE FROM subject_viewer_identities WHERE subject = ?
  `);

  function bumpCommitRevision(subject: string, updatedAt: string): number {
    ensureOpen();
    return runSqliteTransaction(businessDb, () => {
      bumpSubjectRevisionStmt.run(subject, updatedAt);
      const row = selectSubjectRevisionStmt.get(subject) as Row | undefined;
      return row ? asInteger(row.commit_revision, 'commit_revision') : 1;
    });
  }

  function getCommitRevision(subject: string): number {
    ensureOpen();
    const row = selectSubjectRevisionStmt.get(subject) as Row | undefined;
    return row ? asInteger(row.commit_revision, 'commit_revision') : 1;
  }

  function getBaselineRevision(subject: string): number {
    ensureOpen();
    const row = selectSubjectRevisionStmt.get(subject) as Row | undefined;
    return row ? asInteger(row.baseline_revision, 'baseline_revision') : 0;
  }

  function loadSubjectBaselineEntityKeys(subject: string): ReadonlySet<string> {
    ensureOpen();
    const rows = selectSubjectBaselineEntityKeysStmt.all(subject) as Row[];
    const keys = new Set<string>();
    for (const row of rows) {
      keys.add(`${asEntityKind(row.entity_kind)}:${asString(row.entity_id, 'entity_id')}`);
    }
    return keys;
  }

  function loadAllCommitRevisions(): Readonly<Record<string, number>> {
    ensureOpen();
    const rows = selectAllSubjectRevisionsStmt.all() as Row[];
    const out: Record<string, number> = {};
    for (const row of rows) {
      out[asString(row.subject, 'subject')] = asInteger(row.commit_revision, 'commit_revision');
    }
    return Object.freeze(out);
  }

  function saveCheckpoint(record: SourceCheckpointInput): void {
    ensureOpen();
    runSqliteTransaction(businessDb, () => {
      upsertCheckpointStmt.run(
        record.subject,
        record.sourceInstanceId,
        record.capability,
        normalizeCheckpointScopeKey(record.scopeKey),
        record.cursor,
        record.updatedAt
      );
    });
  }

  function deleteCheckpoint(
    subject: string,
    sourceInstanceId: string,
    capability: string,
    scopeKey?: string
  ): boolean {
    ensureOpen();
    return runSqliteTransaction(businessDb, () => {
      const res = deleteSingleCheckpointStmt.run(
        subject,
        sourceInstanceId,
        capability,
        normalizeCheckpointScopeKey(scopeKey)
      );
      return Number(res.changes) > 0;
    });
  }

  function loadCheckpoints(subject?: string): readonly SourceCheckpointEntry[] {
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
    entities: readonly SyncedEntityInput[],
    updatedAt: string
  ): void {
    ensureOpen();
    if (entities.length === 0) return;
    runSqliteTransaction(businessDb, () => {
      const priorCountRow = countSubjectEntitiesStmt.get(subject) as Row | undefined;
      const isInitial = (priorCountRow ? asInteger(priorCountRow.c, 'c') : 0) === 0;
      for (const entity of entities) {
        const fp = computeEntityBaselineFingerprint(entity.payloadJson);
        upsertEntityStmt.run(
          subject,
          entity.entityKind,
          entity.entityId,
          entity.sourceInstanceId,
          entity.payloadJson,
          updatedAt,
          isInitial ? 1 : 0,
          fp
        );
      }
      bumpSubjectRevisionStmt.run(subject, updatedAt);
      if (isInitial) {
        const revRow = selectSubjectRevisionStmt.get(subject) as Row | undefined;
        const commitRev = revRow ? asInteger(revRow.commit_revision, 'commit_revision') : 1;
        setSubjectBaselineRevisionIfUnsetStmt.run(commitRev, subject);
      }
    });
  }

  function upsertLinkHints(
    subject: string,
    hints: readonly SyncedLinkHintInput[]
  ): void {
    ensureOpen();
    if (hints.length === 0) return;
    runSqliteTransaction(businessDb, () => {
      for (const hint of hints) {
        upsertLinkHintStmt.run(subject, hint.hintId, hint.payloadJson);
      }
    });
  }

  function commitSyncBatch(batch: SyncBatchInput): void {
    ensureOpen();
    if (batch.entities.length === 0 && batch.hints.length === 0 && !batch.checkpoint) return;
    runSqliteTransaction(businessDb, () => {
      const priorCountRow = countSubjectEntitiesStmt.get(batch.subject) as Row | undefined;
      const isInitial = (priorCountRow ? asInteger(priorCountRow.c, 'c') : 0) === 0;
      for (const entity of batch.entities) {
        const fp = computeEntityBaselineFingerprint(entity.payloadJson);
        upsertEntityStmt.run(
          batch.subject,
          entity.entityKind,
          entity.entityId,
          entity.sourceInstanceId,
          entity.payloadJson,
          batch.updatedAt,
          isInitial ? 1 : 0,
          fp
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
          normalizeCheckpointScopeKey(batch.checkpoint.scopeKey),
          batch.checkpoint.cursor,
          batch.checkpoint.updatedAt
        );
      }
      bumpSubjectRevisionStmt.run(batch.subject, batch.updatedAt);
      if (isInitial && batch.entities.length > 0) {
        const revRow = selectSubjectRevisionStmt.get(batch.subject) as Row | undefined;
        const commitRev = revRow ? asInteger(revRow.commit_revision, 'commit_revision') : 1;
        setSubjectBaselineRevisionIfUnsetStmt.run(commitRev, batch.subject);
      }
    });
  }

  /**
   * Atomically commits synced_entities, synced_link_hints, source_checkpoints,
   * source_health, schedule_history, First-Sync Silent Baseline markers,
   * and subject commit revision in ONE SQLite transaction.
   */
  function commitSyncWithHealthAndSchedule(input: AtomicSyncCommitInput): number {
    ensureOpen();
    return runSqliteTransaction(businessDb, () => {
      const priorCountRow = countSubjectEntitiesStmt.get(input.subject) as Row | undefined;
      const priorEntityCount = priorCountRow ? asInteger(priorCountRow.c, 'c') : 0;
      const capability = input.capability ?? input.checkpoint?.capability;
      const scopeKey = normalizeCheckpointScopeKey(input.scopeKey ?? input.checkpoint?.scopeKey);
      const hasStreamBaseline = capability
        ? Boolean(selectBaselineMarkerStmt.get(input.subject, input.sourceInstanceId, capability, scopeKey))
        : priorEntityCount > 0;
      const isInitialBaseline = !hasStreamBaseline && input.mode !== 'incremental';

      upsertSourceHealthStmt.run(
        input.health.subject,
        input.health.sourceInstanceId,
        input.health.status,
        input.health.lastObservedAt,
        input.health.reason,
        input.health.updatedAt
      );
      for (const entity of input.entities) {
        const fp = computeEntityBaselineFingerprint(entity.payloadJson);
        upsertEntityStmt.run(
          input.subject,
          entity.entityKind,
          entity.entityId,
          entity.sourceInstanceId,
          entity.payloadJson,
          input.updatedAt,
          isInitialBaseline ? 1 : 0,
          fp
        );
      }
      for (const hint of input.hints) {
        upsertLinkHintStmt.run(input.subject, hint.hintId, hint.payloadJson);
      }
      if (input.checkpoint) {
        upsertCheckpointStmt.run(
          input.checkpoint.subject,
          input.checkpoint.sourceInstanceId,
          input.checkpoint.capability,
          normalizeCheckpointScopeKey(input.checkpoint.scopeKey),
          input.checkpoint.cursor,
          input.checkpoint.updatedAt
        );
      }
      for (const sched of input.scheduleUpdates ?? []) {
        upsertScheduleHistoryStmt.run(
          sched.subject,
          sched.requirementId,
          sched.originalPlan,
          sched.currentPlan,
          sched.changesJson,
          sched.updatedAt
        );
      }
      bumpSubjectRevisionStmt.run(input.subject, input.updatedAt);
      const row = selectSubjectRevisionStmt.get(input.subject) as Row | undefined;
      const commitRev = row ? asInteger(row.commit_revision, 'commit_revision') : 1;

      const postCountRow = countSubjectEntitiesStmt.get(input.subject) as Row | undefined;
      const postEntityCount = postCountRow ? asInteger(postCountRow.c, 'c') : 0;
      if (priorEntityCount === 0 && postEntityCount > 0) {
        setSubjectBaselineRevisionIfUnsetStmt.run(commitRev, input.subject);
      }
      if (isInitialBaseline && capability && !input.hasMorePages && postEntityCount > 0) {
        upsertBaselineMarkerStmt.run(
          input.subject,
          input.sourceInstanceId,
          capability,
          scopeKey,
          commitRev,
          input.updatedAt
        );
      }
      return commitRev;
    });
  }

  function pruneSourceEntities(
    subject: string,
    sourceInstanceId: string,
    entityKinds: readonly NormalizedEntityKind[],
    retainEntityIds: ReadonlySet<string>
  ): readonly string[] {
    ensureOpen();
    if (entityKinds.length === 0) return Object.freeze([]);
    const kindSet = new Set<NormalizedEntityKind>(entityKinds);
    return runSqliteTransaction(businessDb, () => {
      const rows = selectSubjectSourceEntitiesStmt.all(subject, sourceInstanceId) as Row[];
      const prunedIds: string[] = [];
      for (const row of rows) {
        const kind = asEntityKind(row.entity_kind);
        const entityId = asString(row.entity_id, 'entity_id');
        if (kindSet.has(kind) && !retainEntityIds.has(entityId)) {
          deleteSingleSyncedEntityStmt.run(subject, kind, entityId);
          prunedIds.push(entityId);
        }
      }
      if (prunedIds.length > 0) {
        const prunedSet = new Set(prunedIds);
        const hintRows = selectSubjectLinkHintsStmt.all(subject) as Row[];
        for (const hRow of hintRows) {
          const hintId = asString(hRow.hint_id, 'hint_id');
          const payloadJson = asString(hRow.payload_json, 'payload_json');
          try {
            const parsed = JSON.parse(payloadJson) as Record<string, unknown>;
            if (
              parsed &&
              parsed.sourceInstanceId === sourceInstanceId &&
              typeof parsed.fromKind === 'string' &&
              kindSet.has(parsed.fromKind as NormalizedEntityKind) &&
              typeof parsed.fromId === 'string' &&
              prunedSet.has(parsed.fromId)
            ) {
              deleteSingleSyncedLinkHintStmt.run(subject, hintId);
            }
          } catch {
            // Leave malformed hints untouched for strict hydration handling.
          }
        }
      }
      return Object.freeze(prunedIds);
    });
  }

  function loadSubjectSyncedState(subject?: string): Readonly<{
    entities: readonly SyncedEntityRecord[];
    linkHints: readonly SyncedLinkHintRecord[];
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
      updatedAt: asString(row.updated_at, 'updated_at'),
      isBaseline: asInteger(row.is_baseline ?? 0, 'is_baseline') !== 0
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
    runSqliteTransaction(businessDb, () => {
      deleteSubjectEntitiesStmt.run(subject);
      deleteSubjectLinkHintsStmt.run(subject);
      deleteSubjectCheckpointsStmt.run(subject);
      deleteSubjectBaselineMarkersStmt.run(subject);
    });
  }

  function saveSourceHealth(record: SourceHealthEntry): void {
    ensureOpen();
    runSqliteTransaction(businessDb, () => {
      upsertSourceHealthStmt.run(
        record.subject,
        record.sourceInstanceId,
        record.status,
        record.lastObservedAt,
        record.reason,
        record.updatedAt
      );
      bumpSubjectRevisionStmt.run(record.subject, record.updatedAt);
    });
  }

  function clearSourceHealth(subject: string, sourceInstanceId: string): boolean {
    ensureOpen();
    return runSqliteTransaction(businessDb, () => {
      const res = deleteSingleSourceHealthStmt.run(subject, sourceInstanceId);
      return Number(res.changes) > 0;
    });
  }

  function loadSourceHealth(subject: string): readonly SourceHealthEntry[] {
    ensureOpen();
    const rows = selectSubjectSourceHealthStmt.all(subject) as Row[];
    return Object.freeze(rows.map(row => {
      const status = asString(row.status, 'status');
      const normalizedStatus: SourceHealthEntry['status'] =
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

  function saveScheduleHistory(record: ScheduleHistoryEntry): void {
    ensureOpen();
    runSqliteTransaction(businessDb, () => {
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

  function loadScheduleHistory(subject: string): readonly ScheduleHistoryEntry[] {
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

  function recordSeenReceipt(record: SeenReceiptRecord): SeenReceiptRecord {
    ensureOpen();
    const frozen: SeenReceiptRecord = Object.freeze({
      subject: record.subject,
      targetKey: record.targetKey,
      seenRevision: record.seenRevision,
      seenAt: record.seenAt
    });
    runSqliteTransaction(businessDb, () => {
      upsertSeenReceiptStmt.run(
        frozen.subject,
        frozen.targetKey,
        frozen.seenRevision,
        frozen.seenAt
      );
    });
    return frozen;
  }

  function loadSeenReceipts(subject: string): readonly SeenReceiptRecord[] {
    ensureOpen();
    const rows = selectSubjectSeenReceiptsStmt.all(subject) as Row[];
    return Object.freeze(rows.map(row => Object.freeze({
      subject: asString(row.subject, 'subject'),
      targetKey: asString(row.target_key, 'target_key'),
      seenRevision: asInteger(row.seen_revision, 'seen_revision'),
      seenAt: asString(row.seen_at, 'seen_at')
    })));
  }

  function getSubjectViewerIdentity(subject: string): SubjectViewerIdentityRecord | undefined {
    ensureOpen();
    const row = selectSubjectViewerIdentityStmt.get(subject) as Row | undefined;
    if (!row) return undefined;
    const displayName = asNullableString(row.display_name, 'display_name');
    return Object.freeze({
      personId: asString(row.person_id, 'person_id'),
      ...(displayName !== null && displayName.length > 0 ? { displayName } : {}),
      confirmedAt: asString(row.confirmed_at, 'confirmed_at')
    });
  }

  function setSubjectViewerIdentity(
    subject: string,
    personId: string,
    displayName: string | undefined,
    confirmedAt: string
  ): SubjectViewerIdentityRecord {
    ensureOpen();
    const normalizedPersonId = personId.trim();
    if (!normalizedPersonId) {
      throw new Error('Viewer identity personId must be non-empty');
    }
    const normalizedDisplayName =
      typeof displayName === 'string' && displayName.trim().length > 0 ? displayName.trim() : undefined;
    runSqliteTransaction(businessDb, () => {
      upsertSubjectViewerIdentityStmt.run(
        subject,
        normalizedPersonId,
        normalizedDisplayName ?? null,
        confirmedAt
      );
    });
    return Object.freeze({
      personId: normalizedPersonId,
      ...(normalizedDisplayName !== undefined ? { displayName: normalizedDisplayName } : {}),
      confirmedAt
    });
  }

  function clearSubjectViewerIdentity(subject: string): boolean {
    ensureOpen();
    return runSqliteTransaction(businessDb, () => {
      const res = deleteSubjectViewerIdentityStmt.run(subject);
      return Number(res.changes) > 0;
    });
  }

  function inspectSubjectSyncResetCounts(subject: string): SubjectSyncResetCounts {
    ensureOpen();
    const entityRow = countSubjectEntitiesStmt.get(subject) as Row | undefined;
    const seenRow = countSubjectSeenReceiptsStmt.get(subject) as Row | undefined;
    const identityRow = selectSubjectViewerIdentityStmt.get(subject) as Row | undefined;
    return Object.freeze({
      entityCount: entityRow ? asInteger(entityRow.c, 'c') : 0,
      seenCount: seenRow ? asInteger(seenRow.c, 'c') : 0,
      hadViewerIdentity: Boolean(identityRow)
    });
  }

  function purgeSubjectSyncData(subject: string): void {
    deleteSubjectEntitiesStmt.run(subject);
    deleteSubjectLinkHintsStmt.run(subject);
    deleteSubjectCheckpointsStmt.run(subject);
    deleteSubjectBaselineMarkersStmt.run(subject);
    deleteSubjectSourceHealthStmt.run(subject);
    deleteSubjectScheduleHistoryStmt.run(subject);
    deleteSubjectSeenReceiptsStmt.run(subject);
    deleteSubjectRevisionStmt.run(subject);
    deleteSubjectViewerIdentityStmt.run(subject);
  }

  return Object.freeze({
    bumpCommitRevision,
    getCommitRevision,
    getBaselineRevision,
    loadSubjectBaselineEntityKeys,
    loadAllCommitRevisions,
    saveCheckpoint,
    deleteCheckpoint,
    loadCheckpoints,
    upsertEntities,
    upsertLinkHints,
    commitSyncBatch,
    commitSyncWithHealthAndSchedule,
    pruneSourceEntities,
    loadSubjectSyncedState,
    clearSubjectSyncedState,
    saveSourceHealth,
    clearSourceHealth,
    loadSourceHealth,
    saveScheduleHistory,
    loadScheduleHistory,
    recordSeenReceipt,
    loadSeenReceipts,
    getSubjectViewerIdentity,
    setSubjectViewerIdentity,
    clearSubjectViewerIdentity,
    inspectSubjectSyncResetCounts,
    purgeSubjectSyncData
  });
}
