// Per-Space Adapter ACL SQLite Repository (ADR 0007 §4.2).
// Enforces human-granted, space-scoped adapter write permissions with fail-closed revocation.
// Shares the single business WAL SQLite connection and transaction kernel.

import { runSqliteTransaction } from '../kernels/transaction/index.ts';
import { DEFAULT_SPACE_ID } from './fact-log-repo.ts';
import type { SqliteRepoDatabaseLike } from './integration-asset-repo.ts';

export type SpaceAdapterAclGrantInput = Readonly<{
  spaceId: string;
  sourceInstanceId: string;
  allowedCapabilities: readonly string[];
  grantedByHuman: string;
  grantCommitSeq: number;
}>;

export type SpaceAdapterAclRecord = Readonly<{
  spaceId: string;
  sourceInstanceId: string;
  allowedCapabilities: readonly string[];
  grantedByHuman: string;
  grantCommitSeq: number;
  revokedAt: string | null;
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

function normalizeSpaceId(spaceId: string | undefined): string {
  return typeof spaceId === 'string' && spaceId.trim().length > 0 ? spaceId.trim() : DEFAULT_SPACE_ID;
}

function requireNonEmpty(value: string, label: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`space_adapter_acl requires non-empty ${label}`);
  }
  return value.trim();
}

function normalizeCapabilities(capabilities: readonly string[]): readonly string[] {
  if (!Array.isArray(capabilities)) {
    throw new Error('space_adapter_acl requires allowedCapabilities array');
  }
  const unique = new Set<string>();
  for (const cap of capabilities) {
    if (typeof cap === 'string' && cap.trim().length > 0) {
      unique.add(cap.trim());
    }
  }
  return Object.freeze([...unique].sort());
}

function parseCapabilitiesStrict(json: string): readonly string[] | undefined {
  try {
    const parsed = JSON.parse(json);
    if (!Array.isArray(parsed)) return undefined;
    const out: string[] = [];
    for (const item of parsed) {
      if (typeof item !== 'string' || item.trim().length === 0) return undefined;
      out.push(item.trim());
    }
    return Object.freeze(out);
  } catch {
    return undefined;
  }
}

export function initSpaceAclSchema(businessDb: SqliteRepoDatabaseLike): void {
  businessDb.exec(`
    CREATE TABLE IF NOT EXISTS space_adapter_acl (
      space_id TEXT NOT NULL,
      source_instance_id TEXT NOT NULL,
      allowed_capabilities_json TEXT NOT NULL,
      granted_by_human TEXT NOT NULL,
      grant_commit_seq INTEGER NOT NULL,
      revoked_at TEXT,
      PRIMARY KEY (space_id, source_instance_id)
    ) STRICT;

    CREATE INDEX IF NOT EXISTS idx_space_adapter_acl_active
      ON space_adapter_acl (space_id, revoked_at);
  `);
}

export function createSpaceAclRepo(
  businessDb: SqliteRepoDatabaseLike,
  ensureOpen: () => void
) {
  const upsertAclStmt = businessDb.prepare(`
    INSERT INTO space_adapter_acl (
      space_id, source_instance_id, allowed_capabilities_json,
      granted_by_human, grant_commit_seq, revoked_at
    ) VALUES (?, ?, ?, ?, ?, NULL)
    ON CONFLICT(space_id, source_instance_id) DO UPDATE SET
      allowed_capabilities_json = excluded.allowed_capabilities_json,
      granted_by_human = excluded.granted_by_human,
      grant_commit_seq = excluded.grant_commit_seq,
      revoked_at = NULL
  `);

  const revokeAclStmt = businessDb.prepare(`
    UPDATE space_adapter_acl
    SET revoked_at = ?
    WHERE space_id = ? AND source_instance_id = ? AND revoked_at IS NULL
  `);

  const selectSingleAclStmt = businessDb.prepare(`
    SELECT space_id, source_instance_id, allowed_capabilities_json,
           granted_by_human, grant_commit_seq, revoked_at
    FROM space_adapter_acl
    WHERE space_id = ? AND source_instance_id = ?
  `);

  const selectActiveAllStmt = businessDb.prepare(`
    SELECT space_id, source_instance_id, allowed_capabilities_json,
           granted_by_human, grant_commit_seq, revoked_at
    FROM space_adapter_acl
    WHERE revoked_at IS NULL
    ORDER BY space_id ASC, source_instance_id ASC
  `);

  const selectActiveBySpaceStmt = businessDb.prepare(`
    SELECT space_id, source_instance_id, allowed_capabilities_json,
           granted_by_human, grant_commit_seq, revoked_at
    FROM space_adapter_acl
    WHERE space_id = ? AND revoked_at IS NULL
    ORDER BY source_instance_id ASC
  `);

  const selectAllBySpaceStmt = businessDb.prepare(`
    SELECT space_id, source_instance_id, allowed_capabilities_json,
           granted_by_human, grant_commit_seq, revoked_at
    FROM space_adapter_acl
    WHERE space_id = ?
    ORDER BY source_instance_id ASC
  `);

  const selectHasAnyAclStmt = businessDb.prepare(`
    SELECT 1 AS present FROM space_adapter_acl LIMIT 1
  `);

  const selectHasAclForSourceStmt = businessDb.prepare(`
    SELECT 1 AS present FROM space_adapter_acl WHERE source_instance_id = ? LIMIT 1
  `);

  const deleteAllAclsStmt = businessDb.prepare(`
    DELETE FROM space_adapter_acl
  `);

  const deleteSpaceAclsStmt = businessDb.prepare(`
    DELETE FROM space_adapter_acl WHERE space_id = ?
  `);

  function mapAclRow(row: Row): SpaceAdapterAclRecord {
    const rawCaps = asString(row.allowed_capabilities_json, 'allowed_capabilities_json');
    const parsedCaps = parseCapabilitiesStrict(rawCaps);
    if (!parsedCaps) {
      throw new Error(`Corrupted allowed_capabilities_json in space_adapter_acl`);
    }
    return Object.freeze({
      spaceId: asString(row.space_id, 'space_id'),
      sourceInstanceId: asString(row.source_instance_id, 'source_instance_id'),
      allowedCapabilities: parsedCaps,
      grantedByHuman: asString(row.granted_by_human, 'granted_by_human'),
      grantCommitSeq: asInteger(row.grant_commit_seq, 'grant_commit_seq'),
      revokedAt: asNullableString(row.revoked_at, 'revoked_at')
    });
  }

  function grantSpaceAdapterAcl(input: SpaceAdapterAclGrantInput): SpaceAdapterAclRecord {
    ensureOpen();
    const spaceId = normalizeSpaceId(input.spaceId);
    const sourceInstanceId = requireNonEmpty(input.sourceInstanceId, 'sourceInstanceId');
    const grantedByHuman = requireNonEmpty(input.grantedByHuman, 'grantedByHuman');
    const allowedCapabilities = normalizeCapabilities(input.allowedCapabilities);
    if (allowedCapabilities.length === 0) {
      throw new Error('space_adapter_acl requires at least one allowed capability');
    }
    if (!Number.isSafeInteger(input.grantCommitSeq) || input.grantCommitSeq < 0) {
      throw new Error(`Invalid grantCommitSeq ${String(input.grantCommitSeq)}: must be non-negative integer`);
    }
    const capsJson = JSON.stringify(allowedCapabilities);
    return runSqliteTransaction(businessDb, () => {
      upsertAclStmt.run(
        spaceId,
        sourceInstanceId,
        capsJson,
        grantedByHuman,
        input.grantCommitSeq
      );
      return Object.freeze({
        spaceId,
        sourceInstanceId,
        allowedCapabilities,
        grantedByHuman,
        grantCommitSeq: input.grantCommitSeq,
        revokedAt: null
      });
    });
  }

  function revokeSpaceAdapterAcl(
    spaceId: string,
    sourceInstanceId: string,
    revokedAt: string
  ): boolean {
    ensureOpen();
    const cleanSpace = normalizeSpaceId(spaceId);
    const cleanSource = requireNonEmpty(sourceInstanceId, 'sourceInstanceId');
    const cleanAt = requireNonEmpty(revokedAt, 'revokedAt');
    return runSqliteTransaction(businessDb, () => {
      const res = revokeAclStmt.run(cleanAt, cleanSpace, cleanSource);
      return Number(res.changes) > 0;
    });
  }

  function listActiveSpaceAdapterAcls(spaceId?: string): readonly SpaceAdapterAclRecord[] {
    ensureOpen();
    const rows = (spaceId !== undefined
      ? selectActiveBySpaceStmt.all(normalizeSpaceId(spaceId))
      : selectActiveAllStmt.all()) as Row[];
    return Object.freeze(rows.map(mapAclRow));
  }

  function listAllSpaceAdapterAclsForSpace(spaceId: string): readonly SpaceAdapterAclRecord[] {
    ensureOpen();
    const rows = selectAllBySpaceStmt.all(normalizeSpaceId(spaceId)) as Row[];
    return Object.freeze(rows.map(mapAclRow));
  }

  function hasAnySpaceAdapterAcl(sourceInstanceId?: string): boolean {
    ensureOpen();
    if (sourceInstanceId !== undefined && sourceInstanceId.trim().length > 0) {
      return selectHasAclForSourceStmt.get(sourceInstanceId.trim()) !== undefined;
    }
    return selectHasAnyAclStmt.get() !== undefined;
  }

  function isAdapterAllowedForSpace(
    spaceId: string,
    sourceInstanceId: string,
    capability?: string
  ): boolean {
    ensureOpen();
    if (typeof sourceInstanceId !== 'string' || sourceInstanceId.trim().length === 0) {
      return false;
    }
    const row = selectSingleAclStmt.get(
      normalizeSpaceId(spaceId),
      sourceInstanceId.trim()
    ) as Row | undefined;
    if (!row) return false;
    if (row.revoked_at !== null && row.revoked_at !== undefined) return false;
    const rawCaps = typeof row.allowed_capabilities_json === 'string'
      ? row.allowed_capabilities_json
      : '';
    const caps = parseCapabilitiesStrict(rawCaps);
    if (!caps || caps.length === 0) return false;
    if (capability === undefined || capability.trim().length === 0) {
      return true;
    }
    const cleanCap = capability.trim();
    return caps.includes('*') || caps.includes(cleanCap);
  }

  function purgeAllSpaceAdapterAcls(): number {
    ensureOpen();
    return runSqliteTransaction(businessDb, () => {
      const res = deleteAllAclsStmt.run();
      return Number(res.changes);
    });
  }

  function purgeSpaceAdapterAclsForSpace(spaceId: string): number {
    ensureOpen();
    return runSqliteTransaction(businessDb, () => {
      const res = deleteSpaceAclsStmt.run(normalizeSpaceId(spaceId));
      return Number(res.changes);
    });
  }

  return Object.freeze({
    grantSpaceAdapterAcl,
    revokeSpaceAdapterAcl,
    listActiveSpaceAdapterAcls,
    listAllSpaceAdapterAclsForSpace,
    hasAnySpaceAdapterAcl,
    isAdapterAllowedForSpace,
    purgeAllSpaceAdapterAcls,
    purgeSpaceAdapterAclsForSpace
  });
}
