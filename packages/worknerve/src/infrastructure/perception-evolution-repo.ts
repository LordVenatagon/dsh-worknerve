// Perception & Evolution Domain SQLite Repository (personal_custom_layers,
// personal_perception_rules, feedback_triage, knowledge_quarantines).

import type {
  FeedbackTriageEntry,
  PerceptionRuleEntry,
  QuarantineRecordEntry,
  QuarantineStatus
} from '@worknerve/contracts/adapter-sdk';
import { runSqliteTransaction } from '../kernels/transaction/index.ts';
import type { SqliteRepoDatabaseLike } from './integration-asset-repo.ts';

type Row = Readonly<Record<string, unknown>>;

function asString(value: unknown, field: string): string {
  if (typeof value !== 'string') throw new Error(`Invalid SQLite text column: ${field}`);
  return value;
}

function asNullableString(value: unknown, field: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') throw new Error(`Invalid SQLite nullable text column: ${field}`);
  return value;
}

function asQuarantineStatus(value: unknown): QuarantineStatus {
  if (value === 'active' || value === 'pending-verification' || value === 'resolved') {
    return value;
  }
  return 'active';
}

export function initPerceptionEvolutionSchema(businessDb: SqliteRepoDatabaseLike): void {
  businessDb.exec(`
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
      quarantined_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      pending_since TEXT,
      verified_by_sync_at TEXT,
      resolved_at TEXT,
      resolution_note TEXT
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
  `);

  // Seamless forward migration for pre-J02-A knowledge_quarantines tables.
  const qCols = businessDb.prepare('PRAGMA table_info(knowledge_quarantines)').all() as Row[];
  const colNames = new Set(qCols.map(c => String(c.name)));
  if (qCols.length > 0 && !colNames.has('status')) {
    runSqliteTransaction(businessDb, () => {
      businessDb.exec(`
        ALTER TABLE knowledge_quarantines ADD COLUMN status TEXT NOT NULL DEFAULT 'active';
        ALTER TABLE knowledge_quarantines ADD COLUMN pending_since TEXT;
        ALTER TABLE knowledge_quarantines ADD COLUMN verified_by_sync_at TEXT;
        ALTER TABLE knowledge_quarantines ADD COLUMN resolved_at TEXT;
        ALTER TABLE knowledge_quarantines ADD COLUMN resolution_note TEXT;
      `);
    });
  }
}

export function createPerceptionEvolutionRepo(
  businessDb: SqliteRepoDatabaseLike,
  ensureOpen: () => void
) {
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

  const upsertQuarantineStmt = businessDb.prepare(`
    INSERT INTO knowledge_quarantines (
      group_key, reason, feedback_id, quarantined_at,
      status, pending_since, verified_by_sync_at, resolved_at, resolution_note
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(group_key) DO UPDATE SET
      reason = excluded.reason,
      feedback_id = excluded.feedback_id,
      quarantined_at = excluded.quarantined_at,
      status = excluded.status,
      pending_since = excluded.pending_since,
      verified_by_sync_at = excluded.verified_by_sync_at,
      resolved_at = excluded.resolved_at,
      resolution_note = excluded.resolution_note
  `);

  const markPendingQuarantineStmt = businessDb.prepare(`
    UPDATE knowledge_quarantines
    SET status = 'pending-verification',
        pending_since = ?
    WHERE group_key = ? AND status = 'active'
  `);

  const resolveQuarantineStmt = businessDb.prepare(`
    UPDATE knowledge_quarantines
    SET status = 'resolved',
        verified_by_sync_at = COALESCE(?, verified_by_sync_at),
        resolved_at = ?,
        resolution_note = ?
    WHERE group_key = ? AND status IN ('active', 'pending-verification')
  `);

  const selectBlockingQuarantinesStmt = businessDb.prepare(`
    SELECT group_key, reason, feedback_id, quarantined_at,
           status, pending_since, verified_by_sync_at, resolved_at, resolution_note
    FROM knowledge_quarantines
    WHERE status IN ('active', 'pending-verification')
    ORDER BY quarantined_at ASC, group_key ASC
  `);

  const selectAllQuarantinesStmt = businessDb.prepare(`
    SELECT group_key, reason, feedback_id, quarantined_at,
           status, pending_since, verified_by_sync_at, resolved_at, resolution_note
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

  const deletePersonalFeedbackBySubjectStmt = businessDb.prepare(`
    DELETE FROM feedback_triage WHERE subject = ? AND category = 'personal-preference'
  `);

  const anonymizeEnterpriseFeedbackBySubjectStmt = businessDb.prepare(`
    UPDATE feedback_triage
    SET subject = '[revoked]'
    WHERE subject = ? AND category != 'personal-preference'
  `);

  function mapQuarantineRow(row: Row): QuarantineRecordEntry {
    return Object.freeze({
      groupKey: asString(row.group_key, 'group_key'),
      reason: asString(row.reason, 'reason'),
      feedbackId: asNullableString(row.feedback_id, 'feedback_id'),
      quarantinedAt: asString(row.quarantined_at, 'quarantined_at'),
      status: asQuarantineStatus(row.status),
      pendingSince: asNullableString(row.pending_since, 'pending_since'),
      verifiedBySyncAt: asNullableString(row.verified_by_sync_at, 'verified_by_sync_at'),
      resolvedAt: asNullableString(row.resolved_at, 'resolved_at'),
      resolutionNote: asNullableString(row.resolution_note, 'resolution_note')
    });
  }

  function savePersonalLayer(subject: string, layerId: string, specJson: string, updatedAt: string): void {
    ensureOpen();
    runSqliteTransaction(businessDb, () => {
      upsertPersonalLayerStmt.run(subject, layerId, specJson, updatedAt);
    });
  }

  function deletePersonalLayer(subject: string, layerId: string): boolean {
    ensureOpen();
    return runSqliteTransaction(businessDb, () => {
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

  function saveQuarantine(
    record: Omit<QuarantineRecordEntry, 'status'> & Readonly<{ status?: QuarantineStatus }>
  ): QuarantineRecordEntry {
    ensureOpen();
    const normalized: QuarantineRecordEntry = Object.freeze({
      groupKey: record.groupKey,
      reason: record.reason,
      feedbackId: record.feedbackId ?? null,
      quarantinedAt: record.quarantinedAt,
      status: record.status ?? 'active',
      pendingSince: record.pendingSince ?? null,
      verifiedBySyncAt: record.verifiedBySyncAt ?? null,
      resolvedAt: record.resolvedAt ?? null,
      resolutionNote: record.resolutionNote ?? null
    });
    runSqliteTransaction(businessDb, () => {
      upsertQuarantineStmt.run(
        normalized.groupKey,
        normalized.reason,
        normalized.feedbackId,
        normalized.quarantinedAt,
        normalized.status,
        normalized.pendingSince ?? null,
        normalized.verifiedBySyncAt ?? null,
        normalized.resolvedAt ?? null,
        normalized.resolutionNote ?? null
      );
    });
    return normalized;
  }

  function markQuarantinePendingVerification(groupKey: string, pendingSince: string): boolean {
    ensureOpen();
    return runSqliteTransaction(businessDb, () => {
      const res = markPendingQuarantineStmt.run(pendingSince, groupKey);
      return Number(res.changes) > 0;
    });
  }

  function verifyAndResolveQuarantine(
    groupKey: string,
    resolvedAt: string,
    resolutionNote?: string,
    verifiedBySyncAt?: string | null
  ): boolean {
    ensureOpen();
    const note = resolutionNote ?? 'Verified and resolved after post-upgrade sync';
    return runSqliteTransaction(businessDb, () => {
      const res = resolveQuarantineStmt.run(
        verifiedBySyncAt ?? null,
        resolvedAt,
        note,
        groupKey
      );
      if (Number(res.changes) > 0) {
        resolveFeedbackByGroupStmt.run(resolvedAt, note, groupKey);
        return true;
      }
      return false;
    });
  }

  function clearQuarantine(groupKey: string, resolvedAt?: string, resolutionNote?: string): boolean {
    ensureOpen();
    const at = resolvedAt ?? new Date().toISOString();
    return verifyAndResolveQuarantine(groupKey, at, resolutionNote ?? 'Explicitly recovered');
  }

  function loadQuarantines(
    options?: Readonly<{ includeResolved?: boolean }>
  ): readonly QuarantineRecordEntry[] {
    ensureOpen();
    const rows = (options?.includeResolved
      ? selectAllQuarantinesStmt.all()
      : selectBlockingQuarantinesStmt.all()) as Row[];
    return Object.freeze(rows.map(mapQuarantineRow));
  }

  function savePerceptionRule(record: PerceptionRuleEntry): void {
    ensureOpen();
    runSqliteTransaction(businessDb, () => {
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
    return runSqliteTransaction(businessDb, () => {
      const res = deletePerceptionRuleStmt.run(subject, ruleId);
      return Number(res.changes) > 0;
    });
  }

  function loadPerceptionRules(subject: string): readonly PerceptionRuleEntry[] {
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

  function saveFeedback(record: FeedbackTriageEntry): void {
    ensureOpen();
    runSqliteTransaction(businessDb, () => {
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

  /**
   * Atomically commits feedback_triage alongside either a PER-002 personal perception rule
   * or an ED-07 KnowledgeGuard quarantine in ONE SQLite transaction.
   */
  function commitFeedbackTriageAtomic(params: Readonly<{
    feedback: FeedbackTriageEntry;
    perceptionRule?: PerceptionRuleEntry;
    quarantine?: Omit<QuarantineRecordEntry, 'status'> & Readonly<{ status?: QuarantineStatus }>;
  }>): void {
    ensureOpen();
    runSqliteTransaction(businessDb, () => {
      if (params.perceptionRule) {
        savePerceptionRule(params.perceptionRule);
      }
      if (params.quarantine) {
        saveQuarantine(params.quarantine);
      }
      saveFeedback(params.feedback);
    });
  }

  function loadFeedback(): readonly FeedbackTriageEntry[] {
    ensureOpen();
    const rows = selectFeedbackStmt.all() as Row[];
    return Object.freeze(rows.map(row => {
      const status = asString(row.status, 'status');
      const normalizedStatus: FeedbackTriageEntry['status'] =
        status === 'open' ||
        status === 'confirmed-local' ||
        status === 'quarantined' ||
        status === 'resolved'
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

  /**
   * Purges personal layers & perception rules, deletes personal-preference feedback rows,
   * and anonymizes shared enterprise ED-07 feedback_triage rows (`subject = '[revoked]'`).
   */
  function purgeAndAnonymizeSubjectPerceptionEvolution(subject: string): void {
    deleteSubjectPersonalLayersStmt.run(subject);
    deleteSubjectPerceptionRulesStmt.run(subject);
    deletePersonalFeedbackBySubjectStmt.run(subject);
    anonymizeEnterpriseFeedbackBySubjectStmt.run(subject);
  }

  return Object.freeze({
    savePersonalLayer,
    deletePersonalLayer,
    loadPersonalLayers,
    saveQuarantine,
    markQuarantinePendingVerification,
    verifyAndResolveQuarantine,
    clearQuarantine,
    loadQuarantines,
    savePerceptionRule,
    deletePerceptionRule,
    loadPerceptionRules,
    saveFeedback,
    commitFeedbackTriageAtomic,
    loadFeedback,
    purgeAndAnonymizeSubjectPerceptionEvolution
  });
}
