// Integration Domain SQLite Repository (installed_assets, asset_history, asset_manifest_archive, workshop_workspaces).
// Shares the single business WAL SQLite connection and transaction kernel.

import {
  normalizeWorkshopWorkspacePath,
  type ArchivedAssetManifestRecord,
  type AssetHistoryEntry,
  type AssetScope,
  type WorkshopWorkspaceRecord
} from '@worknerve/contracts/adapter-sdk';
import {
  runSqliteTransaction,
  type TransactionalSqliteLike
} from '../kernels/transaction/index.ts';

export interface SqliteStatementLike {
  get(...parameters: readonly unknown[]): unknown;
  all(...parameters: readonly unknown[]): unknown[];
  run(...parameters: readonly unknown[]): { changes: number | bigint };
}

export interface SqliteRepoDatabaseLike extends TransactionalSqliteLike {
  prepare(sql: string): SqliteStatementLike;
  close(): void;
}

export type InstalledAssetInput = Readonly<{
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

export type InstalledAssetRecord = Readonly<{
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

function asScope(value: unknown): AssetScope {
  if (value === 'enterprise' || value === 'system') return value;
  throw new Error(`Invalid persisted asset scope: ${String(value)}`);
}

function asWorkshopWorkspaceMode(value: unknown): WorkshopWorkspaceRecord['mode'] {
  if (value === 'default' || value === 'bound-repo') return value;
  throw new Error(`Invalid persisted workshop workspace mode: ${String(value)}`);
}

export function initIntegrationAssetSchema(businessDb: SqliteRepoDatabaseLike): void {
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

    CREATE TABLE IF NOT EXISTS asset_manifest_archive (
      package_id TEXT NOT NULL,
      version TEXT NOT NULL,
      manifest_digest TEXT PRIMARY KEY,
      manifest_json TEXT NOT NULL,
      validation_report_json TEXT,
      archived_at TEXT NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS workshop_workspaces (
      workspace_path TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      mode TEXT NOT NULL,
      bound_at TEXT NOT NULL
    ) STRICT;
  `);
}

export function createIntegrationAssetRepo(
  businessDb: SqliteRepoDatabaseLike,
  ensureOpen: () => void
) {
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

  const upsertArchiveStmt = businessDb.prepare(`
    INSERT INTO asset_manifest_archive (
      package_id, version, manifest_digest, manifest_json, validation_report_json, archived_at
    ) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(manifest_digest) DO UPDATE SET
      package_id = excluded.package_id,
      version = excluded.version,
      manifest_json = excluded.manifest_json,
      validation_report_json = COALESCE(excluded.validation_report_json, asset_manifest_archive.validation_report_json),
      archived_at = excluded.archived_at
  `);

  const selectArchiveByDigestStmt = businessDb.prepare(`
    SELECT package_id, version, manifest_digest, manifest_json, validation_report_json, archived_at
    FROM asset_manifest_archive
    WHERE manifest_digest = ?
  `);

  const selectAllArchivesStmt = businessDb.prepare(`
    SELECT package_id, version, manifest_digest, manifest_json, validation_report_json, archived_at
    FROM asset_manifest_archive
    ORDER BY archived_at DESC, manifest_digest ASC
  `);

  const selectPackageArchivesStmt = businessDb.prepare(`
    SELECT package_id, version, manifest_digest, manifest_json, validation_report_json, archived_at
    FROM asset_manifest_archive
    WHERE package_id = ?
    ORDER BY archived_at DESC, manifest_digest ASC
  `);

  const upsertWorkshopWorkspaceStmt = businessDb.prepare(`
    INSERT INTO workshop_workspaces (
      workspace_path, label, mode, bound_at
    ) VALUES (?, ?, ?, ?)
    ON CONFLICT(workspace_path) DO UPDATE SET
      label = excluded.label,
      mode = excluded.mode,
      bound_at = excluded.bound_at
  `);

  const deleteWorkshopWorkspaceStmt = businessDb.prepare(`
    DELETE FROM workshop_workspaces WHERE workspace_path = ?
  `);

  const selectWorkshopWorkspacesStmt = businessDb.prepare(`
    SELECT workspace_path, label, mode, bound_at
    FROM workshop_workspaces
    ORDER BY CASE WHEN mode = 'default' THEN 0 ELSE 1 END, bound_at ASC, workspace_path ASC
  `);

  const selectWorkshopWorkspaceExistsStmt = businessDb.prepare(`
    SELECT 1 AS present FROM workshop_workspaces WHERE workspace_path = ?
  `);

  function mapArchiveRow(row: Row): ArchivedAssetManifestRecord {
    return Object.freeze({
      packageId: asString(row.package_id, 'package_id'),
      version: asString(row.version, 'version'),
      manifestDigest: asString(row.manifest_digest, 'manifest_digest'),
      manifestJson: asString(row.manifest_json, 'manifest_json'),
      validationReportJson: asNullableString(row.validation_report_json, 'validation_report_json'),
      archivedAt: asString(row.archived_at, 'archived_at')
    });
  }

  function saveInstalledAsset(record: InstalledAssetInput): void {
    ensureOpen();
    runSqliteTransaction(businessDb, () => {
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
      upsertArchiveStmt.run(
        record.packageId,
        record.packageVersion,
        record.digest,
        record.manifestJson,
        null,
        record.installedAt
      );
    });
  }

  function loadInstalledAssets(): readonly InstalledAssetRecord[] {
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
    return runSqliteTransaction(businessDb, () => {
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
    return runSqliteTransaction(businessDb, () => {
      const res = updateKnownBadStmt.run(revokedFlag, digest);
      if (Number(res.changes) > 0) return true;
      insertKnownBadTombstoneStmt.run(digest, revokedFlag);
      return true;
    });
  }

  function loadAssetHistory(): readonly AssetHistoryEntry[] {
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

  function archiveAssetManifest(record: ArchivedAssetManifestRecord): ArchivedAssetManifestRecord {
    ensureOpen();
    const frozen: ArchivedAssetManifestRecord = Object.freeze({
      packageId: record.packageId,
      version: record.version,
      manifestDigest: record.manifestDigest,
      manifestJson: record.manifestJson,
      validationReportJson: record.validationReportJson ?? null,
      archivedAt: record.archivedAt
    });
    runSqliteTransaction(businessDb, () => {
      upsertArchiveStmt.run(
        frozen.packageId,
        frozen.version,
        frozen.manifestDigest,
        frozen.manifestJson,
        frozen.validationReportJson,
        frozen.archivedAt
      );
    });
    return frozen;
  }

  function loadArchivedAssetManifest(manifestDigest: string): ArchivedAssetManifestRecord | undefined {
    ensureOpen();
    const row = selectArchiveByDigestStmt.get(manifestDigest) as Row | undefined;
    return row ? mapArchiveRow(row) : undefined;
  }

  function listArchivedAssetManifests(packageId?: string): readonly ArchivedAssetManifestRecord[] {
    ensureOpen();
    const rows = (packageId === undefined
      ? selectAllArchivesStmt.all()
      : selectPackageArchivesStmt.all(packageId)) as Row[];
    return Object.freeze(rows.map(mapArchiveRow));
  }

  function bindWorkshopWorkspace(
    record: Omit<WorkshopWorkspaceRecord, 'boundAt'> & Readonly<{ boundAt?: string }>
  ): WorkshopWorkspaceRecord {
    ensureOpen();
    const workspacePath = normalizeWorkshopWorkspacePath(record.workspacePath);
    if (workspacePath.length === 0) {
      throw new Error('Invalid workshop workspace path');
    }
    const mode = asWorkshopWorkspaceMode(record.mode);
    const trimmedLabel = typeof record.label === 'string' ? record.label.trim() : '';
    const label = trimmedLabel.length > 0 ? trimmedLabel : workspacePath;
    const boundAt = typeof record.boundAt === 'string' && record.boundAt.length > 0
      ? record.boundAt
      : new Date().toISOString();
    const frozen: WorkshopWorkspaceRecord = Object.freeze({
      workspacePath,
      label,
      mode,
      boundAt
    });
    runSqliteTransaction(businessDb, () => {
      upsertWorkshopWorkspaceStmt.run(
        frozen.workspacePath,
        frozen.label,
        frozen.mode,
        frozen.boundAt
      );
    });
    return frozen;
  }

  function unbindWorkshopWorkspace(workspacePath: string): boolean {
    ensureOpen();
    const normalized = normalizeWorkshopWorkspacePath(workspacePath);
    if (normalized.length === 0) return false;
    return runSqliteTransaction(businessDb, () => {
      const res = deleteWorkshopWorkspaceStmt.run(normalized);
      return Number(res.changes) > 0;
    });
  }

  function listWorkshopWorkspaces(): readonly WorkshopWorkspaceRecord[] {
    ensureOpen();
    const rows = selectWorkshopWorkspacesStmt.all() as Row[];
    return Object.freeze(rows.map(row => Object.freeze({
      workspacePath: asString(row.workspace_path, 'workspace_path'),
      label: asString(row.label, 'label'),
      mode: asWorkshopWorkspaceMode(row.mode),
      boundAt: asString(row.bound_at, 'bound_at')
    })));
  }

  function isTrustedWorkshopWorkspace(workspacePath: string): boolean {
    ensureOpen();
    const normalized = normalizeWorkshopWorkspacePath(workspacePath);
    if (normalized.length === 0) return false;
    return selectWorkshopWorkspaceExistsStmt.get(normalized) !== undefined;
  }

  return Object.freeze({
    saveInstalledAsset,
    loadInstalledAssets,
    unmountSystemAsset,
    markDigestKnownBad,
    loadAssetHistory,
    archiveAssetManifest,
    loadArchivedAssetManifest,
    listArchivedAssetManifests,
    bindWorkshopWorkspace,
    unbindWorkshopWorkspace,
    listWorkshopWorkspaces,
    isTrustedWorkshopWorkspace
  });
}
