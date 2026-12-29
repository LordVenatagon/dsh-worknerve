// Binding & Host Session Domain SQLite Repository (session_bindings, host_artifacts).
// Replaces legacy raw writeFileSync session-bindings.json with WAL-fenced SQLite persistence.

import type {
  HostArtifactEntry,
  SessionBindingRecord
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

function asNumber(value: unknown, field: string): number {
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  throw new Error(`Invalid SQLite numeric column: ${field}`);
}

function asNullableNumber(value: unknown, field: string): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  throw new Error(`Invalid SQLite nullable numeric column: ${field}`);
}

export function initBindingSessionSchema(businessDb: SqliteRepoDatabaseLike): void {
  businessDb.exec(`
    CREATE TABLE IF NOT EXISTS session_bindings (
      session_id TEXT NOT NULL,
      subject TEXT NOT NULL,
      target_kind TEXT NOT NULL,
      target_id TEXT,
      requirement_id TEXT,
      workspace_path TEXT,
      status TEXT NOT NULL,
      confidence REAL NOT NULL DEFAULT 0,
      payload_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      detached_at TEXT,
      anti_rebind_until_epoch INTEGER,
      bound_git_branch TEXT,
      space_id TEXT NOT NULL DEFAULT 's_root',
      PRIMARY KEY (subject, session_id)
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
  `);

  // Additive migration for pre-existing databases created before Wave 0.
  const cols = new Set(
    (businessDb.prepare(`PRAGMA table_info(session_bindings)`).all() as Row[])
      .map(r => (typeof r.name === 'string' ? r.name : ''))
  );
  if (!cols.has('detached_at')) {
    businessDb.exec(`ALTER TABLE session_bindings ADD COLUMN detached_at TEXT`);
  }
  if (!cols.has('anti_rebind_until_epoch')) {
    businessDb.exec(`ALTER TABLE session_bindings ADD COLUMN anti_rebind_until_epoch INTEGER`);
  }
  if (!cols.has('bound_git_branch')) {
    businessDb.exec(`ALTER TABLE session_bindings ADD COLUMN bound_git_branch TEXT`);
  }
  if (!cols.has('space_id')) {
    businessDb.exec(`ALTER TABLE session_bindings ADD COLUMN space_id TEXT NOT NULL DEFAULT 's_root'`);
  }
}

export function createBindingSessionRepo(
  businessDb: SqliteRepoDatabaseLike,
  ensureOpen: () => void
) {
  const upsertSessionBindingStmt = businessDb.prepare(`
    INSERT INTO session_bindings (
      session_id, subject, target_kind, target_id, requirement_id,
      workspace_path, status, confidence, payload_json, updated_at,
      detached_at, anti_rebind_until_epoch, bound_git_branch, space_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(subject, session_id) DO UPDATE SET
      target_kind = excluded.target_kind,
      target_id = excluded.target_id,
      requirement_id = excluded.requirement_id,
      workspace_path = excluded.workspace_path,
      status = excluded.status,
      confidence = excluded.confidence,
      payload_json = excluded.payload_json,
      updated_at = excluded.updated_at,
      detached_at = excluded.detached_at,
      anti_rebind_until_epoch = excluded.anti_rebind_until_epoch,
      bound_git_branch = excluded.bound_git_branch,
      space_id = excluded.space_id
  `);

  const selectSubjectSessionBindingsStmt = businessDb.prepare(`
    SELECT session_id, subject, target_kind, target_id, requirement_id,
           workspace_path, status, confidence, payload_json, updated_at,
           detached_at, anti_rebind_until_epoch, bound_git_branch, space_id
    FROM session_bindings
    WHERE subject = ?
    ORDER BY updated_at DESC, session_id ASC
  `);

  const deleteSessionBindingStmt = businessDb.prepare(`
    DELETE FROM session_bindings WHERE subject = ? AND session_id = ?
  `);

  const deleteSubjectSessionBindingsStmt = businessDb.prepare(`
    DELETE FROM session_bindings WHERE subject = ?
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

  function saveSessionBinding(record: SessionBindingRecord): SessionBindingRecord {
    ensureOpen();
    const frozen: SessionBindingRecord = Object.freeze({
      sessionId: record.sessionId,
      subject: record.subject,
      targetKind: record.targetKind,
      targetId: record.targetId ?? null,
      requirementId: record.requirementId ?? null,
      workspacePath: record.workspacePath ?? null,
      status: record.status,
      confidence: record.confidence,
      payloadJson: record.payloadJson,
      updatedAt: record.updatedAt,
      detachedAt: record.detachedAt ?? null,
      antiRebindUntilEpoch: record.antiRebindUntilEpoch ?? null,
      boundGitBranch: record.boundGitBranch ?? null,
      spaceId: record.spaceId && record.spaceId.trim() ? record.spaceId.trim() : 's_root'
    });
    runSqliteTransaction(businessDb, () => {
      upsertSessionBindingStmt.run(
        frozen.sessionId,
        frozen.subject,
        frozen.targetKind,
        frozen.targetId,
        frozen.requirementId,
        frozen.workspacePath,
        frozen.status,
        frozen.confidence,
        frozen.payloadJson,
        frozen.updatedAt,
        frozen.detachedAt ?? null,
        frozen.antiRebindUntilEpoch ?? null,
        frozen.boundGitBranch ?? null,
        frozen.spaceId ?? 's_root'
      );
    });
    return frozen;
  }

  function loadSessionBindings(subject: string): readonly SessionBindingRecord[] {
    ensureOpen();
    const rows = selectSubjectSessionBindingsStmt.all(subject) as Row[];
    return Object.freeze(rows.map(row => {
      const targetKindRaw = asString(row.target_kind, 'target_kind');
      const targetKind: SessionBindingRecord['targetKind'] =
        targetKindRaw === 'requirement' ||
        targetKindRaw === 'phase' ||
        targetKindRaw === 'task' ||
        targetKindRaw === 'portfolio'
          ? targetKindRaw
          : 'unbound';
      const statusRaw = asString(row.status, 'status');
      const status: SessionBindingRecord['status'] =
        statusRaw === 'bound' ||
        statusRaw === 'suggested' ||
        statusRaw === 'cleared' ||
        statusRaw === 'detached'
          ? statusRaw
          : 'unbound' as never;
      return Object.freeze({
        sessionId: asString(row.session_id, 'session_id'),
        subject: asString(row.subject, 'subject'),
        targetKind,
        targetId: asNullableString(row.target_id, 'target_id'),
        requirementId: asNullableString(row.requirement_id, 'requirement_id'),
        workspacePath: asNullableString(row.workspace_path, 'workspace_path'),
        status: status === ('unbound' as never) ? 'cleared' : status,
        confidence: asNumber(row.confidence, 'confidence'),
        payloadJson: asString(row.payload_json, 'payload_json'),
        updatedAt: asString(row.updated_at, 'updated_at'),
        detachedAt: asNullableString(row.detached_at, 'detached_at'),
        antiRebindUntilEpoch: asNullableNumber(row.anti_rebind_until_epoch, 'anti_rebind_until_epoch'),
        boundGitBranch: asNullableString(row.bound_git_branch, 'bound_git_branch'),
        spaceId: asNullableString(row.space_id, 'space_id') ?? 's_root'
      });
    }));
  }

  function deleteSessionBinding(subject: string, sessionId: string): boolean {
    ensureOpen();
    return runSqliteTransaction(businessDb, () => {
      const res = deleteSessionBindingStmt.run(subject, sessionId);
      return Number(res.changes) > 0;
    });
  }

  function saveHostArtifact(record: HostArtifactEntry): HostArtifactEntry {
    ensureOpen();
    const frozen: HostArtifactEntry = Object.freeze({ ...record });
    runSqliteTransaction(businessDb, () => {
      upsertHostArtifactStmt.run(
        frozen.subject,
        frozen.artifactId,
        frozen.sessionId,
        frozen.workspaceId,
        frozen.targetId,
        frozen.kind,
        frozen.label,
        frozen.ref,
        frozen.observedAt
      );
    });
    return frozen;
  }

  function loadHostArtifacts(subject: string): readonly HostArtifactEntry[] {
    ensureOpen();
    const rows = selectSubjectHostArtifactsStmt.all(subject) as Row[];
    return Object.freeze(rows.map(row => {
      const kind = asString(row.kind, 'kind');
      const normalizedKind: HostArtifactEntry['kind'] =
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

  function purgeSubjectBindingsAndArtifacts(subject: string): void {
    deleteSubjectSessionBindingsStmt.run(subject);
    deleteSubjectHostArtifactsStmt.run(subject);
  }

  return Object.freeze({
    saveSessionBinding,
    loadSessionBindings,
    deleteSessionBinding,
    saveHostArtifact,
    loadHostArtifacts,
    purgeSubjectBindingsAndArtifacts
  });
}
