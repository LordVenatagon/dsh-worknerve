// Cohesive SQLite/WAL Persistence Facade for the Enterprise Adapter Foundation (ADR-0005).
// Composes 4 domain-aligned repositories over 1 shared business WAL connection plus
// 1 physically isolated personal credential WAL connection, coordinated via kernels/transaction.

import { runSqliteTransaction } from '../kernels/transaction/index.ts';
import {
  createAdapterSyncRepo,
  DEFAULT_CHECKPOINT_SCOPE_KEY,
  initAdapterSyncSchema,
  type AtomicSyncCommitInput,
  type SourceCheckpointInput,
  type SyncBatchInput,
  type SyncedEntityInput,
  type SyncedEntityRecord,
  type SyncedLinkHintInput,
  type SyncedLinkHintRecord
} from './adapter-sync-repo.ts';
import {
  createBindingSessionRepo,
  initBindingSessionSchema
} from './binding-session-repo.ts';
import {
  createFactLogRepo,
  DEFAULT_SPACE_ID,
  initFactLogSchema,
  type AppendFactInput,
  type FactPrincipalKind,
  type ListFactsOptions,
  type RecordSourceWatermarkInput,
  type SourceWatermarkRecord,
  type WitnessedFactRecord
} from './fact-log-repo.ts';
import {
  createIntegrationAssetRepo,
  initIntegrationAssetSchema,
  type InstalledAssetInput,
  type InstalledAssetRecord,
  type SqliteRepoDatabaseLike
} from './integration-asset-repo.ts';
import {
  createPerceptionEvolutionRepo,
  initPerceptionEvolutionSchema
} from './perception-evolution-repo.ts';
import {
  createSpaceAclRepo,
  initSpaceAclSchema,
  type SpaceAdapterAclGrantInput,
  type SpaceAdapterAclRecord
} from './space-acl-repo.ts';

export {
  DEFAULT_CHECKPOINT_SCOPE_KEY,
  DEFAULT_SPACE_ID,
  type AppendFactInput,
  type AtomicSyncCommitInput,
  type FactPrincipalKind,
  type InstalledAssetInput,
  type InstalledAssetRecord,
  type ListFactsOptions,
  type RecordSourceWatermarkInput,
  type SourceCheckpointInput,
  type SourceWatermarkRecord,
  type SpaceAdapterAclGrantInput,
  type SpaceAdapterAclRecord,
  type SyncBatchInput,
  type SyncedEntityInput,
  type SyncedEntityRecord,
  type SyncedLinkHintInput,
  type SyncedLinkHintRecord,
  type WitnessedFactRecord
};

export type SqliteDatabaseLike = SqliteRepoDatabaseLike;

export type SubjectGrantRow = Readonly<{
  subject: string;
  active: boolean;
  accessEpoch: number;
  generation: number;
}>;

export type PersonalCredentialInput = Readonly<{
  subject: string;
  sourceInstanceId: string;
  authMode: 'token' | 'browser-session';
  payloadJson: string;
  expiresAt?: string | null;
  updatedAt: string;
}>;

export type PersonalCredentialRow = Readonly<{
  subject: string;
  sourceInstanceId: string;
  authMode: 'token' | 'browser-session';
  payloadJson: string;
  expiresAt: string | null;
  updatedAt: string;
}>;

export type AdapterFoundationStore = ReturnType<typeof createAdapterFoundationStore>;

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

function asInteger(value: unknown, field: string): number {
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'number' && Number.isInteger(value)) return value;
  throw new Error(`Invalid SQLite integer column: ${field}`);
}

function asAuthMode(value: unknown): 'token' | 'browser-session' {
  if (value === 'token' || value === 'browser-session') return value;
  throw new Error(`Invalid persisted credential auth_mode: ${String(value)}`);
}

function initGrantAndCredentialSchema(
  businessDb: SqliteDatabaseLike,
  credentialDb: SqliteDatabaseLike
): void {
  businessDb.exec(`
    CREATE TABLE IF NOT EXISTS subject_grants (
      subject TEXT PRIMARY KEY,
      active INTEGER NOT NULL,
      access_epoch INTEGER NOT NULL,
      generation INTEGER NOT NULL
    ) STRICT;
  `);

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
  initGrantAndCredentialSchema(businessDb, credentialDb);
  initIntegrationAssetSchema(businessDb);
  initAdapterSyncSchema(businessDb);
  initPerceptionEvolutionSchema(businessDb);
  initBindingSessionSchema(businessDb);
  initFactLogSchema(businessDb);
  initSpaceAclSchema(businessDb);

  let closed = false;
  function ensureOpen(): void {
    if (closed) throw new Error('AdapterFoundationStore is closed');
  }

  const integrationRepo = createIntegrationAssetRepo(businessDb, ensureOpen);
  const syncRepo = createAdapterSyncRepo(businessDb, ensureOpen);
  const perceptionEvolutionRepo = createPerceptionEvolutionRepo(businessDb, ensureOpen);
  const bindingSessionRepo = createBindingSessionRepo(businessDb, ensureOpen);
  const factLogRepo = createFactLogRepo(businessDb, ensureOpen);
  const spaceAclRepo = createSpaceAclRepo(businessDb, ensureOpen);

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

  const selectSingleGrantStmt = businessDb.prepare(`
    SELECT subject, active, access_epoch, generation
    FROM subject_grants
    WHERE subject = ?
  `);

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

  function runInBusinessTransaction<T>(fn: () => T): T {
    ensureOpen();
    return runSqliteTransaction(businessDb, fn);
  }

  function saveGrant(record: SubjectGrantRow): void {
    ensureOpen();
    runSqliteTransaction(businessDb, () => {
      upsertGrantStmt.run(record.subject, record.active ? 1 : 0, record.accessEpoch, record.generation);
    });
  }

  function loadGrant(subject: string): SubjectGrantRow | undefined {
    ensureOpen();
    const row = selectSingleGrantStmt.get(subject) as Row | undefined;
    if (!row) return undefined;
    return Object.freeze({
      subject: asString(row.subject, 'subject'),
      active: asInteger(row.active, 'active') !== 0,
      accessEpoch: asInteger(row.access_epoch, 'access_epoch'),
      generation: asInteger(row.generation, 'generation')
    });
  }

  function loadGrants(): readonly SubjectGrantRow[] {
    ensureOpen();
    const rows = selectGrantsStmt.all() as Row[];
    return Object.freeze(rows.map(row => Object.freeze({
      subject: asString(row.subject, 'subject'),
      active: asInteger(row.active, 'active') !== 0,
      accessEpoch: asInteger(row.access_epoch, 'access_epoch'),
      generation: asInteger(row.generation, 'generation')
    })));
  }

  function revokeSubjectAtomic(subject: string, nextAccessEpoch: number, nextGeneration: number): void {
    ensureOpen();
    runSqliteTransaction(businessDb, () => {
      upsertGrantStmt.run(subject, 0, nextAccessEpoch, nextGeneration);
      syncRepo.purgeSubjectSyncData(subject);
      perceptionEvolutionRepo.purgeAndAnonymizeSubjectPerceptionEvolution(subject);
      bindingSessionRepo.purgeSubjectBindingsAndArtifacts(subject);
      factLogRepo.purgeSubjectFactAndWatermarkData(subject);
    });
    runSqliteTransaction(credentialDb, () => {
      deleteSubjectCredentialsStmt.run(subject);
    });
  }

  function purgeInactiveSubjectData(subject: string): void {
    ensureOpen();
    runSqliteTransaction(businessDb, () => {
      syncRepo.purgeSubjectSyncData(subject);
      perceptionEvolutionRepo.purgeAndAnonymizeSubjectPerceptionEvolution(subject);
      bindingSessionRepo.purgeSubjectBindingsAndArtifacts(subject);
      factLogRepo.purgeSubjectFactAndWatermarkData(subject);
    });
    runSqliteTransaction(credentialDb, () => {
      deleteSubjectCredentialsStmt.run(subject);
    });
  }

  function saveCredential(record: PersonalCredentialInput): void {
    ensureOpen();
    runSqliteTransaction(credentialDb, () => {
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
    return runSqliteTransaction(credentialDb, () => {
      const res = deleteCredentialStmt.run(subject, sourceInstanceId);
      return Number(res.changes) > 0;
    });
  }

  function deleteSubjectCredentials(subject: string): number {
    ensureOpen();
    return runSqliteTransaction(credentialDb, () => {
      const res = deleteSubjectCredentialsStmt.run(subject);
      return Number(res.changes);
    });
  }

  function loadCredentials(subject?: string): readonly PersonalCredentialRow[] {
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
    try { credentialDb.close(); } catch (error) { firstError = error; }
    try { businessDb.close(); } catch (error) { if (firstError === undefined) firstError = error; }
    if (onClose) {
      try { onClose(); } catch (error) { if (firstError === undefined) firstError = error; }
    }
    if (firstError !== undefined) throw firstError;
  }

  return Object.freeze({
    runInBusinessTransaction,
    ...integrationRepo,
    ...syncRepo,
    ...perceptionEvolutionRepo,
    ...bindingSessionRepo,
    ...factLogRepo,
    ...spaceAclRepo,
    saveGrant,
    loadGrant,
    loadGrants,
    revokeSubjectAtomic,
    purgeInactiveSubjectData,
    saveCredential,
    deleteCredential,
    deleteSubjectCredentials,
    loadCredentials,
    close
  });
}
