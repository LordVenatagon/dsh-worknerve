// Append-Only Witnessed Fact Log & Per-Space Source Watermarks SQLite Repository (ADR 0007 §2.3).
// Decouples three clocks:
//   1. commit_seq (local witnessed fold order, INTEGER PRIMARY KEY AUTOINCREMENT)
//   2. occ_hlc (domain occurrence metadata, forward-only per principal)
//   3. evalTimeMs (view-time freshness parameter — NEVER read or persisted during Fold!)

import { canonicalStableJson } from '@worknerve/contracts/adapter-sdk';
import { runSqliteTransaction } from '../kernels/transaction/index.ts';
import type { SqliteRepoDatabaseLike } from './integration-asset-repo.ts';

export const DEFAULT_SPACE_ID = 's_root' as const;
export type FactPrincipalKind = 'human' | 'agent' | 'adapter';

export type AppendFactInput = Readonly<{
  subject: string;
  spaceId?: string;
  principalKind: FactPrincipalKind;
  principalId: string;
  authorSeq?: number;
  occHlc?: string;
  factKind: string;
  entityKey: string;
  payload: unknown;
  committedAt: string;
}>;

export type WitnessedFactRecord = Readonly<{
  commitSeq: number;
  subject: string;
  spaceId: string;
  principalKind: FactPrincipalKind;
  principalId: string;
  authorSeq: number;
  occHlc: string;
  factKind: string;
  entityKey: string;
  payloadDigest: string;
  payloadJson: string;
  committedAt: string;
}>;

export type ListFactsOptions = Readonly<{
  spaceId?: string;
  factKind?: string;
  sinceCommitSeq?: number;
  limit?: number;
}>;

export type RecordSourceWatermarkInput = Readonly<{
  subject: string;
  spaceId?: string;
  sourceInstanceId: string;
  observedMs: number;
  commitSeq: number;
}>;

export type SourceWatermarkRecord = Readonly<{
  subject: string;
  spaceId: string;
  sourceInstanceId: string;
  observedMs: number;
  commitSeq: number;
}>;

type Row = Readonly<Record<string, unknown>>;
const VALID_PRINCIPALS: ReadonlySet<string> = new Set<FactPrincipalKind>(['human', 'agent', 'adapter']);
const UTF8_ENCODER = new TextEncoder();

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]);
const SHA256_H0 = new Uint32Array([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
]);

const rotr = (x: number, n: number): number => (x >>> n) | (x << (32 - n));

/** Pure synchronous FIPS 180-4 SHA-256 digest over canonical UTF-8 JSON (zero Node builtin imports). */
export function computeCanonicalPayloadDigest(canonicalJson: string): string {
  const bytes = UTF8_ENCODER.encode(canonicalJson);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let [h0, h1, h2, h3, h4, h5, h6, h7] = SHA256_H0;
  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i += 1) {
      const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + SHA256_K[i] + w[i]) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return `sha256:${[h0, h1, h2, h3, h4, h5, h6, h7].map(v => v.toString(16).padStart(8, '0')).join('')}`;
}

function asString(value: unknown, field: string): string {
  if (typeof value !== 'string') throw new Error(`Invalid SQLite text column: ${field}`);
  return value;
}

function asInteger(value: unknown, field: string): number {
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'number' && Number.isInteger(value)) return value;
  throw new Error(`Invalid SQLite integer column: ${field}`);
}

function asPrincipalKind(value: unknown): FactPrincipalKind {
  if (typeof value === 'string' && VALID_PRINCIPALS.has(value)) return value as FactPrincipalKind;
  throw new Error(`Invalid fact_log principal_kind: ${String(value)}`);
}

function normalizeSpaceId(spaceId: string | undefined): string {
  return typeof spaceId === 'string' && spaceId.trim().length > 0 ? spaceId.trim() : DEFAULT_SPACE_ID;
}

function requireNonEmpty(value: string, label: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Fact log requires non-empty ${label}`);
  }
  return value.trim();
}

export function initFactLogSchema(businessDb: SqliteRepoDatabaseLike): void {
  businessDb.exec(`
    CREATE TABLE IF NOT EXISTS fact_log (
      commit_seq INTEGER PRIMARY KEY AUTOINCREMENT,
      subject TEXT NOT NULL,
      space_id TEXT NOT NULL DEFAULT 's_root',
      principal_kind TEXT NOT NULL CHECK(principal_kind IN ('human','agent','adapter')),
      principal_id TEXT NOT NULL,
      author_seq INTEGER NOT NULL,
      occ_hlc TEXT NOT NULL,
      fact_kind TEXT NOT NULL,
      entity_key TEXT NOT NULL,
      payload_digest TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      committed_at TEXT NOT NULL,
      UNIQUE(subject, principal_id, author_seq)
    ) STRICT;

    CREATE INDEX IF NOT EXISTS idx_fact_log_subject_space_seq
      ON fact_log (subject, space_id, commit_seq);

    CREATE TABLE IF NOT EXISTS source_watermarks (
      subject TEXT NOT NULL,
      space_id TEXT NOT NULL DEFAULT 's_root',
      source_instance_id TEXT NOT NULL,
      observed_ms INTEGER NOT NULL,
      commit_seq INTEGER NOT NULL,
      PRIMARY KEY (subject, space_id, source_instance_id, observed_ms)
    ) STRICT;

    CREATE INDEX IF NOT EXISTS idx_source_watermarks_lookup
      ON source_watermarks (subject, space_id, source_instance_id, observed_ms);
  `);
}

export function createFactLogRepo(businessDb: SqliteRepoDatabaseLike, ensureOpen: () => void) {
  const selectLastPrincipalStmt = businessDb.prepare(`
    SELECT author_seq, occ_hlc FROM fact_log
    WHERE subject = ? AND principal_id = ?
    ORDER BY author_seq DESC LIMIT 1
  `);
  const insertFactStmt = businessDb.prepare(`
    INSERT INTO fact_log (
      subject, space_id, principal_kind, principal_id, author_seq,
      occ_hlc, fact_kind, entity_key, payload_digest, payload_json, committed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const selectFactByAuthorStmt = businessDb.prepare(`
    SELECT commit_seq, subject, space_id, principal_kind, principal_id, author_seq,
           occ_hlc, fact_kind, entity_key, payload_digest, payload_json, committed_at
    FROM fact_log WHERE subject = ? AND principal_id = ? AND author_seq = ?
  `);
  const selectSubjectFactsStmt = businessDb.prepare(`
    SELECT commit_seq, subject, space_id, principal_kind, principal_id, author_seq,
           occ_hlc, fact_kind, entity_key, payload_digest, payload_json, committed_at
    FROM fact_log
    WHERE subject = ?
      AND (? IS NULL OR space_id = ?)
      AND (? IS NULL OR fact_kind = ?)
      AND commit_seq > ?
    ORDER BY commit_seq ASC LIMIT ?
  `);
  const upsertWatermarkStmt = businessDb.prepare(`
    INSERT INTO source_watermarks (subject, space_id, source_instance_id, observed_ms, commit_seq)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(subject, space_id, source_instance_id, observed_ms) DO UPDATE SET
      commit_seq = MAX(source_watermarks.commit_seq, excluded.commit_seq)
  `);
  const selectAllWatermarksStmt = businessDb.prepare(`
    SELECT subject, space_id, source_instance_id, observed_ms, commit_seq
    FROM source_watermarks WHERE subject = ?
    ORDER BY space_id ASC, source_instance_id ASC, observed_ms ASC
  `);
  const selectSpaceWatermarksStmt = businessDb.prepare(`
    SELECT subject, space_id, source_instance_id, observed_ms, commit_seq
    FROM source_watermarks WHERE subject = ? AND space_id = ?
    ORDER BY source_instance_id ASC, observed_ms ASC
  `);
  const selectMaxWatermarkStmt = businessDb.prepare(`
    SELECT MAX(observed_ms) AS max_observed_ms
    FROM source_watermarks
    WHERE subject = ? AND space_id = ? AND source_instance_id = ? AND observed_ms <= ?
  `);
  const deleteSubjectFactsStmt = businessDb.prepare(`DELETE FROM fact_log WHERE subject = ?`);
  const deleteSubjectWatermarksStmt = businessDb.prepare(`DELETE FROM source_watermarks WHERE subject = ?`);

  const mapFactRow = (row: Row): WitnessedFactRecord => Object.freeze({
    commitSeq: asInteger(row.commit_seq, 'commit_seq'),
    subject: asString(row.subject, 'subject'),
    spaceId: asString(row.space_id, 'space_id'),
    principalKind: asPrincipalKind(row.principal_kind),
    principalId: asString(row.principal_id, 'principal_id'),
    authorSeq: asInteger(row.author_seq, 'author_seq'),
    occHlc: asString(row.occ_hlc, 'occ_hlc'),
    factKind: asString(row.fact_kind, 'fact_kind'),
    entityKey: asString(row.entity_key, 'entity_key'),
    payloadDigest: asString(row.payload_digest, 'payload_digest'),
    payloadJson: asString(row.payload_json, 'payload_json'),
    committedAt: asString(row.committed_at, 'committed_at')
  });

  const mapWatermarkRow = (row: Row): SourceWatermarkRecord => Object.freeze({
    subject: asString(row.subject, 'subject'),
    spaceId: asString(row.space_id, 'space_id'),
    sourceInstanceId: asString(row.source_instance_id, 'source_instance_id'),
    observedMs: asInteger(row.observed_ms, 'observed_ms'),
    commitSeq: asInteger(row.commit_seq, 'commit_seq')
  });

  function appendFact(input: AppendFactInput): WitnessedFactRecord {
    ensureOpen();
    const subject = requireNonEmpty(input.subject, 'subject');
    const spaceId = normalizeSpaceId(input.spaceId);
    const principalKind = asPrincipalKind(input.principalKind);
    const principalId = requireNonEmpty(input.principalId, 'principalId');
    const factKind = requireNonEmpty(input.factKind, 'factKind');
    const entityKey = requireNonEmpty(input.entityKey, 'entityKey');
    const committedAt = requireNonEmpty(input.committedAt, 'committedAt');
    const payloadJson = canonicalStableJson(input.payload === undefined ? null : input.payload);
    const payloadDigest = computeCanonicalPayloadDigest(payloadJson);

    return runSqliteTransaction(businessDb, () => {
      const lastRow = selectLastPrincipalStmt.get(subject, principalId) as Row | undefined;
      const lastSeq = lastRow ? asInteger(lastRow.author_seq, 'author_seq') : 0;
      const lastHlc = lastRow ? asString(lastRow.occ_hlc, 'occ_hlc') : undefined;

      let authorSeq: number;
      if (input.authorSeq === undefined) {
        authorSeq = lastSeq + 1;
      } else {
        if (!Number.isSafeInteger(input.authorSeq) || input.authorSeq < 1) {
          throw new Error(`Invalid authorSeq ${String(input.authorSeq)}: must be a positive integer`);
        }
        if (lastSeq === 0 && input.authorSeq !== 1) {
          throw new Error(`Forward-only author_seq violation: first fact must use 1, got ${input.authorSeq}`);
        }
        if (lastSeq > 0 && input.authorSeq < lastSeq) {
          throw new Error(`Forward-only author_seq regression: ${input.authorSeq} < ${lastSeq}`);
        }
        if (lastSeq > 0 && input.authorSeq > lastSeq + 1) {
          throw new Error(`Forward-only author_seq gap: expected ${lastSeq + 1}, got ${input.authorSeq}`);
        }
        // input.authorSeq === lastSeq falls through to SQLite UNIQUE(subject, principal_id, author_seq).
        authorSeq = input.authorSeq;
      }

      let occHlc: string;
      if (input.occHlc !== undefined) {
        occHlc = requireNonEmpty(input.occHlc, 'occHlc');
        if (lastHlc !== undefined && occHlc < lastHlc) {
          throw new Error(`Forward-only occ_hlc regression for ${subject}/${principalId}: ${occHlc} < ${lastHlc}`);
        }
      } else {
        occHlc = lastHlc !== undefined && committedAt < lastHlc ? lastHlc : committedAt;
      }

      insertFactStmt.run(
        subject, spaceId, principalKind, principalId, authorSeq,
        occHlc, factKind, entityKey, payloadDigest, payloadJson, committedAt
      );
      const inserted = selectFactByAuthorStmt.get(subject, principalId, authorSeq) as Row | undefined;
      if (!inserted) throw new Error(`Failed to reload appended fact ${subject}/${principalId}#${authorSeq}`);
      return mapFactRow(inserted);
    });
  }

  function listFacts(subject: string, options?: ListFactsOptions): readonly WitnessedFactRecord[] {
    ensureOpen();
    const spaceFilter = options?.spaceId !== undefined ? normalizeSpaceId(options.spaceId) : null;
    const kindFilter = options?.factKind?.trim() || null;
    const since = typeof options?.sinceCommitSeq === 'number' && Number.isSafeInteger(options.sinceCommitSeq)
      ? options.sinceCommitSeq : 0;
    const limit = typeof options?.limit === 'number' && Number.isSafeInteger(options.limit) && options.limit > 0
      ? options.limit : 10_000;
    const rows = selectSubjectFactsStmt.all(
      subject, spaceFilter, spaceFilter, kindFilter, kindFilter, since, limit
    ) as Row[];
    return Object.freeze(rows.map(mapFactRow));
  }

  function recordSourceWatermark(input: RecordSourceWatermarkInput): SourceWatermarkRecord {
    ensureOpen();
    const subject = requireNonEmpty(input.subject, 'subject');
    const spaceId = normalizeSpaceId(input.spaceId);
    const sourceInstanceId = requireNonEmpty(input.sourceInstanceId, 'sourceInstanceId');
    if (typeof input.observedMs !== 'number' || !Number.isFinite(input.observedMs)) {
      throw new Error(`Invalid watermark observedMs: ${String(input.observedMs)} (must be finite)`);
    }
    const observedMs = Math.trunc(input.observedMs);
    if (!Number.isSafeInteger(input.commitSeq) || input.commitSeq < 1) {
      throw new Error(`Invalid watermark commitSeq: ${String(input.commitSeq)} (must be positive integer)`);
    }
    return runSqliteTransaction(businessDb, () => {
      upsertWatermarkStmt.run(subject, spaceId, sourceInstanceId, observedMs, input.commitSeq);
      return Object.freeze({ subject, spaceId, sourceInstanceId, observedMs, commitSeq: input.commitSeq });
    });
  }

  function listSourceWatermarks(subject: string, spaceId?: string): readonly SourceWatermarkRecord[] {
    ensureOpen();
    const rows = (spaceId !== undefined
      ? selectSpaceWatermarksStmt.all(subject, normalizeSpaceId(spaceId))
      : selectAllWatermarksStmt.all(subject)) as Row[];
    return Object.freeze(rows.map(mapWatermarkRow));
  }

  function resolveMaxWatermarkAtEvalTime(
    subject: string,
    spaceId: string,
    sourceInstanceId: string,
    evalTimeMs: number
  ): number | null {
    ensureOpen();
    if (typeof evalTimeMs !== 'number' || !Number.isFinite(evalTimeMs)) return null;
    const row = selectMaxWatermarkStmt.get(
      subject, normalizeSpaceId(spaceId), sourceInstanceId, Math.floor(evalTimeMs)
    ) as Row | undefined;
    if (!row || row.max_observed_ms === null || row.max_observed_ms === undefined) return null;
    return asInteger(row.max_observed_ms, 'max_observed_ms');
  }

  function purgeSubjectFactAndWatermarkData(subject: string): void {
    deleteSubjectWatermarksStmt.run(subject);
    deleteSubjectFactsStmt.run(subject);
  }

  return Object.freeze({
    appendFact,
    listFacts,
    recordSourceWatermark,
    listSourceWatermarks,
    resolveMaxWatermarkAtEvalTime,
    purgeSubjectFactAndWatermarkData
  });
}
