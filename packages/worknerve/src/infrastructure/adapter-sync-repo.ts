// Adapter Sync Domain SQLite Repository (synced_entities, synced_link_hints,
// source_checkpoints, source_health, schedule_history, seen_receipts, subject_revisions).

import type {
  NormalizedEntityKind,
  ScheduleHistoryEntry,
  SeenReceiptRecord,
  SourceCheckpointEntry,
  SourceHealthEntry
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
      updated_at TEXT NOT NULL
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

  const bumpSubjectRevisionStmt = businessDb.prepare(`
    INSERT INTO subject_revisions (subject, commit_revision, updated_at)
    VALUES (?, 1, ?)
    ON CONFLICT(subject) DO UPDATE SET
      commit_revision = subject_revisions.commit_revision + 1,
      updated_at = excluded.updated_at
  `);

  const selectSubjectRevisionStmt = businessDb.prepare(`
    SELECT commit_revision FROM subject_revisions WHERE subject = ?
  `);

  const selectAllSubjectRevisionsStmt = businessDb.prepare(`
    SELECT subject, commit_revision FROM subject_revisions ORDER BY subject ASC
  `);

  const deleteSubjectRevisionStmt = businessDb.prepare(`
    DELETE FROM subject_revisions WHERE subject = ?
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
      bumpSubjectRevisionStmt.run(subject, updatedAt);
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
          normalizeCheckpointScopeKey(batch.checkpoint.scopeKey),
          batch.checkpoint.cursor,
          batch.checkpoint.updatedAt
        );
      }
      bumpSubjectRevisionStmt.run(batch.subject, batch.updatedAt);
    });
  }

  /**
   * Atomically commits synced_entities, synced_link_hints, source_checkpoints,
   * source_health, schedule_history, and subject commit revision in ONE SQLite transaction.
   */
  function commitSyncWithHealthAndSchedule(input: AtomicSyncCommitInput): number {
    ensureOpen();
    return runSqliteTransaction(businessDb, () => {
      upsertSourceHealthStmt.run(
        input.health.subject,
        input.health.sourceInstanceId,
        input.health.status,
        input.health.lastObservedAt,
        input.health.reason,
        input.health.updatedAt
      );
      for (const entity of input.entities) {
        upsertEntityStmt.run(
          input.subject,
          entity.entityKind,
          entity.entityId,
          entity.sourceInstanceId,
          entity.payloadJson,
          input.updatedAt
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
      return row ? asInteger(row.commit_revision, 'commit_revision') : 1;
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
    runSqliteTransaction(businessDb, () => {
      deleteSubjectEntitiesStmt.run(subject);
      deleteSubjectLinkHintsStmt.run(subject);
      deleteSubjectCheckpointsStmt.run(subject);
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

  function purgeSubjectSyncData(subject: string): void {
    deleteSubjectEntitiesStmt.run(subject);
    deleteSubjectLinkHintsStmt.run(subject);
    deleteSubjectCheckpointsStmt.run(subject);
    deleteSubjectSourceHealthStmt.run(subject);
    deleteSubjectScheduleHistoryStmt.run(subject);
    deleteSubjectSeenReceiptsStmt.run(subject);
    deleteSubjectRevisionStmt.run(subject);
  }

  return Object.freeze({
    bumpCommitRevision,
    getCommitRevision,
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
    purgeSubjectSyncData
  });
}
