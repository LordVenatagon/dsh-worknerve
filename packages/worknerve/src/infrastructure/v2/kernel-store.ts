// Layer 1 SQLite WAL Fact Store, Snapshots, Compaction & Sanitized Diagnostics (ADR-0007 §2.3 / ADR-0008 v2).
// Node 24.22.3 node:sqlite (DatabaseSync) parity. Uses native node:crypto SHA-256 (zero hand-rolled crypto).

import { createHash } from 'node:crypto';
import type {
  DiagnosticEvent, KernelFactEnvelope, KernelFactInput, KernelFactKind, KernelFactPayloadMap, SourceWatermark
} from '@worknerve/contracts/kernel';

export const KERNEL_V2_SCHEMA_VERSION = 1 as const;
export const KERNEL_V2_SNAPSHOT_INTERVAL_FACTS = 5_000 as const;
export const KERNEL_V2_DIAGNOSTIC_CAP = 500 as const;
export const DEFAULT_WATERMARK_ROLLUP_AGE_MS = 24 * 60 * 60 * 1000;

type SqlPrimitive = string | number | bigint | null;

export interface KernelV2Statement {
  get(...parameters: readonly SqlPrimitive[]): Record<string, unknown> | undefined;
  all(...parameters: readonly SqlPrimitive[]): Record<string, unknown>[];
  run(...parameters: readonly SqlPrimitive[]): { changes: number | bigint; lastInsertRowid: number | bigint };
}

export interface KernelV2Database {
  exec(sql: string): void;
  prepare(sql: string): KernelV2Statement;
  readonly isTransaction: boolean;
  close(): void;
}

export type RejectedFact = Readonly<{ id: string; author: string; reason: string }>;
export type AppendFactsResult = Readonly<{ accepted: readonly KernelFactEnvelope[]; rejected: readonly RejectedFact[]; headCommitSeq: number }>;
export type AuthorChainState = Readonly<{ author: string; lastSeq: number; lastOccHlc: number; tripped: boolean; tripReason: string | null }>;
export type KernelV2SnapshotRecord = Readonly<{ commitSeq: number; stateJson: string }>;
export type WatermarkRollupRecord = Readonly<{ sourceId: string; bucketHour: string; health: SourceWatermark['health']; lastObservedMs: number; sampleCount: number }>;
export type CompactOptions = Readonly<{ nowMs?: number; rollupOlderThanMs?: number }>;
export type CompactResult = Readonly<{ rolledUpWatermarks: number; checkpointed: boolean }>;
export type DiagnosticEventInput = Readonly<{
  atMs?: number;
  category: DiagnosticEvent['category'];
  level: DiagnosticEvent['level'];
  sourceId?: string;
  summary: string;
  detail?: Readonly<Record<string, unknown>>;
}>;

export interface KernelV2Store {
  appendFacts(inputs: readonly KernelFactInput[], options?: Readonly<{ nowMs?: number }>): AppendFactsResult;
  listFactsAfter(afterCommitSeq: number, pageSize?: number): KernelFactEnvelope[];
  iterateFactsAfter(afterCommitSeq: number, pageSize?: number): Generator<KernelFactEnvelope[]>;
  getHeadCommitSeq(): number;
  getAuthorState(author: string): AuthorChainState | undefined;
  hasFactId(author: string, id: string): boolean;
  saveSnapshot(commitSeq: number, stateJson: string): void;
  loadLatestSnapshot(): KernelV2SnapshotRecord | undefined;
  compact(options?: CompactOptions): CompactResult;
  listWatermarkRollups(sourceId?: string): WatermarkRollupRecord[];
  recordDiagnostic(event: DiagnosticEventInput): DiagnosticEvent;
  listDiagnostics(limit?: number): DiagnosticEvent[];
  rebuildCache(): void;
  close(): void;
}

const VALID_AUTHOR_KINDS = new Set<string>(['human', 'adapter', 'system']);
const VALID_FACT_KINDS = new Set<string>([
  'space.upsert', 'space.drift', 'entity.claim', 'schedule.revision', 'relation.link',
  'relation.unlink', 'calendar.day', 'identity.bind', 'source.watermark', 'human.correction'
]);
const VALID_DIAG_CATEGORIES = new Set<string>(['sync', 'auth', 'correlation', 'projection', 'migration', 'gitops']);
const VALID_DIAG_LEVELS = new Set<string>(['info', 'warn', 'error']);

const SECRET_KEY_RE =
  /(token|password|passwd|pwd|cookie|secret|authorization|auth_header|api[_-]?key|access[_-]?key|private[_-]?key|credential|session[_-]?id|bearer)/i;
const BEARER_OR_BASIC_RE = /\b(Bearer|Basic)\s+[A-Za-z0-9\-._~+/=]+/gi;
const INLINE_SECRET_RE =
  /\b(token|password|passwd|secret|cookie|api[_-]?key|authorization)\s*([:=])\s*([^\s;,&"']+)/gi;

const MIGRATION_V1_NAME = 'v1_kernel_fact_store';
const MIGRATION_V1_DDL = `
CREATE TABLE IF NOT EXISTS kernel_v2_facts (
  commit_seq INTEGER PRIMARY KEY AUTOINCREMENT,
  fact_id TEXT NOT NULL CHECK (length(fact_id) > 0),
  author TEXT NOT NULL CHECK (length(author) > 0),
  author_kind TEXT NOT NULL CHECK (author_kind IN ('human', 'adapter', 'system')),
  author_seq INTEGER NOT NULL CHECK (author_seq >= 1),
  occ_hlc INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (length(kind) > 0),
  payload_json TEXT NOT NULL,
  digest TEXT NOT NULL CHECK (length(digest) > 0),
  recorded_at_ms INTEGER NOT NULL,
  UNIQUE(author, fact_id)
) STRICT;
CREATE INDEX IF NOT EXISTS idx_kernel_v2_facts_kind_seq ON kernel_v2_facts(kind, commit_seq);
CREATE INDEX IF NOT EXISTS idx_kernel_v2_facts_author_seq ON kernel_v2_facts(author, author_seq);
CREATE TABLE IF NOT EXISTS kernel_v2_author_state (
  author TEXT PRIMARY KEY CHECK (length(author) > 0),
  last_seq INTEGER NOT NULL CHECK (last_seq >= 0),
  last_occ_hlc INTEGER NOT NULL,
  tripped INTEGER NOT NULL DEFAULT 0 CHECK (tripped IN (0, 1)),
  trip_reason TEXT
) STRICT;
CREATE TABLE IF NOT EXISTS kernel_v2_snapshots (
  commit_seq INTEGER PRIMARY KEY CHECK (commit_seq >= 0),
  state_json TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS kernel_v2_watermark_rollup (
  source_id TEXT NOT NULL CHECK (length(source_id) > 0),
  bucket_hour TEXT NOT NULL CHECK (length(bucket_hour) > 0),
  health TEXT NOT NULL CHECK (length(health) > 0),
  last_observed_ms INTEGER NOT NULL,
  sample_count INTEGER NOT NULL CHECK (sample_count >= 1),
  PRIMARY KEY(source_id, bucket_hour)
) STRICT;
CREATE TABLE IF NOT EXISTS kernel_v2_diagnostics (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  at_ms INTEGER NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('sync', 'auth', 'correlation', 'projection', 'migration', 'gitops')),
  level TEXT NOT NULL CHECK (level IN ('info', 'warn', 'error')),
  source_id TEXT,
  summary TEXT NOT NULL,
  detail_json TEXT
) STRICT;`;

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(item => canonicalJson(item)).join(',') + ']';
  const record = value as Record<string, unknown>;
  const entries: string[] = [];
  for (const key of Object.keys(record).sort()) {
    const v = record[key];
    if (v !== undefined) entries.push(JSON.stringify(key) + ':' + canonicalJson(v));
  }
  return '{' + entries.join(',') + '}';
}

function computeFactDigest(input: KernelFactInput, payloadJson: string): string {
  const preimage = canonicalJson({
    author: input.author, authorKind: input.authorKind, authorSeq: input.authorSeq,
    id: input.id, kind: input.kind, occHlc: input.occHlc, payloadJson
  });
  return 'sha256:' + createHash('sha256').update(preimage).digest('hex');
}

function scrubText(text: string): string {
  return text.replace(BEARER_OR_BASIC_RE, '$1 [REDACTED]').replace(INLINE_SECRET_RE, '$1$2[REDACTED]');
}

function scrubNestedValue(value: unknown): unknown {
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') return scrubText(value);
  if (Array.isArray(value)) return value.map(item => scrubNestedValue(item));
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) out[k] = SECRET_KEY_RE.test(k) ? '[REDACTED]' : scrubNestedValue(v);
    }
    return out;
  }
  return String(value);
}

function sanitizeDiagnosticDetail(
  detail: Readonly<Record<string, unknown>> | undefined
): Readonly<Record<string, string | number | boolean | null>> | undefined {
  if (!detail) return undefined;
  const sanitized: Record<string, string | number | boolean | null> = {};
  for (const [key, raw] of Object.entries(detail)) {
    if (raw === undefined) continue;
    if (SECRET_KEY_RE.test(key)) sanitized[key] = '[REDACTED]';
    else if (raw === null || typeof raw === 'boolean') sanitized[key] = raw;
    else if (typeof raw === 'number') sanitized[key] = Number.isFinite(raw) ? raw : null;
    else if (typeof raw === 'string') sanitized[key] = scrubText(raw);
    else sanitized[key] = JSON.stringify(scrubNestedValue(raw));
  }
  return sanitized;
}

function runImmediateTx<T>(db: KernelV2Database, fn: () => T): T {
  if (db.isTransaction) return fn();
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

function applyKernelV2Migrations(db: KernelV2Database): void {
  runImmediateTx(db, () => {
    db.exec(`CREATE TABLE IF NOT EXISTS kernel_v2_schema_migrations (
      version INTEGER PRIMARY KEY CHECK (version >= 1),
      name TEXT NOT NULL CHECK (length(name) > 0),
      applied_at_ms INTEGER NOT NULL
    ) STRICT`);
    const applied = db.prepare('SELECT version, name FROM kernel_v2_schema_migrations ORDER BY version ASC').all();
    for (const row of applied) {
      const version = Number(row.version);
      if (version > KERNEL_V2_SCHEMA_VERSION) throw new Error(`Unsupported future kernel_v2 schema version: ${version}`);
      if (version === KERNEL_V2_SCHEMA_VERSION && row.name !== MIGRATION_V1_NAME) {
        throw new Error(`Schema migration v1 mismatch: ${String(row.name)}`);
      }
    }
    if (applied.length === 0) {
      db.exec(MIGRATION_V1_DDL);
      db.prepare('INSERT INTO kernel_v2_schema_migrations(version, name, applied_at_ms) VALUES (?, ?, ?)')
        .run(KERNEL_V2_SCHEMA_VERSION, MIGRATION_V1_NAME, Date.now());
    }
  });
}

function rowToFactEnvelope(row: Record<string, unknown>): KernelFactEnvelope {
  const kind = String(row.kind) as KernelFactKind;
  return {
    commitSeq: Number(row.commit_seq),
    id: String(row.fact_id),
    author: String(row.author),
    authorKind: String(row.author_kind) as KernelFactInput['authorKind'],
    authorSeq: Number(row.author_seq),
    occHlc: Number(row.occ_hlc),
    kind,
    payload: JSON.parse(String(row.payload_json)) as KernelFactPayloadMap[typeof kind],
    digest: String(row.digest),
    recordedAtMs: Number(row.recorded_at_ms)
  };
}

function rowToDiagnostic(row: Record<string, unknown>): DiagnosticEvent {
  return {
    seq: Number(row.seq),
    atMs: Number(row.at_ms),
    category: String(row.category) as DiagnosticEvent['category'],
    level: String(row.level) as DiagnosticEvent['level'],
    summary: String(row.summary),
    ...(typeof row.source_id === 'string' ? { sourceId: row.source_id } : {}),
    ...(typeof row.detail_json === 'string' ? { detail: JSON.parse(row.detail_json) as DiagnosticEvent['detail'] } : {})
  };
}

const toBucketHour = (ms: number): string => new Date(ms).toISOString().slice(0, 13) + ':00:00Z';

export function createKernelV2Store(database: KernelV2Database): KernelV2Store {
  applyKernelV2Migrations(database);

  const selectAuthorStmt = database.prepare(
    'SELECT author, last_seq, last_occ_hlc, tripped, trip_reason FROM kernel_v2_author_state WHERE author = ?'
  );
  const upsertAuthorStmt = database.prepare(
    `INSERT INTO kernel_v2_author_state (author, last_seq, last_occ_hlc, tripped, trip_reason) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(author) DO UPDATE SET last_seq = excluded.last_seq, last_occ_hlc = excluded.last_occ_hlc,
       tripped = excluded.tripped, trip_reason = excluded.trip_reason`
  );
  const checkDupFactStmt = database.prepare('SELECT 1 AS hit FROM kernel_v2_facts WHERE author = ? AND fact_id = ?');
  const insertFactStmt = database.prepare(
    `INSERT INTO kernel_v2_facts (fact_id, author, author_kind, author_seq, occ_hlc, kind, payload_json, digest, recorded_at_ms)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const headSeqStmt = database.prepare(
    `SELECT MAX(v) AS head FROM (
      SELECT COALESCE(MAX(commit_seq), 0) AS v FROM kernel_v2_facts
      UNION ALL
      SELECT COALESCE((SELECT seq FROM sqlite_sequence WHERE name = 'kernel_v2_facts'), 0) AS v
    )`
  );
  const FACT_COLS = 'commit_seq, fact_id, author, author_kind, author_seq, occ_hlc, kind, payload_json, digest, recorded_at_ms';
  const listFactsAllStmt = database.prepare(`SELECT ${FACT_COLS} FROM kernel_v2_facts WHERE commit_seq > ? ORDER BY commit_seq ASC`);
  const listFactsPageStmt = database.prepare(`SELECT ${FACT_COLS} FROM kernel_v2_facts WHERE commit_seq > ? ORDER BY commit_seq ASC LIMIT ?`);
  const saveSnapshotStmt = database.prepare(
    `INSERT INTO kernel_v2_snapshots (commit_seq, state_json, created_at_ms) VALUES (?, ?, ?)
     ON CONFLICT(commit_seq) DO UPDATE SET state_json = excluded.state_json, created_at_ms = excluded.created_at_ms`
  );
  const loadSnapshotStmt = database.prepare('SELECT commit_seq, state_json FROM kernel_v2_snapshots ORDER BY commit_seq DESC LIMIT 1');
  const selectWatermarksStmt = database.prepare(
    `SELECT commit_seq, payload_json, recorded_at_ms FROM kernel_v2_facts
     WHERE kind = 'source.watermark'
       AND commit_seq NOT IN (
         SELECT MAX(commit_seq) FROM kernel_v2_facts
         WHERE kind = 'source.watermark'
         GROUP BY COALESCE(NULLIF(json_extract(payload_json, '$.sourceId'), ''), 'unknown')
       )
     ORDER BY commit_seq ASC`
  );
  const upsertRollupStmt = database.prepare(
    `INSERT INTO kernel_v2_watermark_rollup (source_id, bucket_hour, health, last_observed_ms, sample_count) VALUES (?, ?, ?, ?, 1)
     ON CONFLICT(source_id, bucket_hour) DO UPDATE SET
       health = CASE WHEN excluded.last_observed_ms >= kernel_v2_watermark_rollup.last_observed_ms
         THEN excluded.health ELSE kernel_v2_watermark_rollup.health END,
       last_observed_ms = MAX(kernel_v2_watermark_rollup.last_observed_ms, excluded.last_observed_ms),
       sample_count = kernel_v2_watermark_rollup.sample_count + 1`
  );
  const deleteFactBySeqStmt = database.prepare('DELETE FROM kernel_v2_facts WHERE commit_seq = ?');
  const listAllRollupsStmt = database.prepare(
    'SELECT source_id, bucket_hour, health, last_observed_ms, sample_count FROM kernel_v2_watermark_rollup ORDER BY source_id ASC, bucket_hour ASC'
  );
  const listSourceRollupsStmt = database.prepare(
    'SELECT source_id, bucket_hour, health, last_observed_ms, sample_count FROM kernel_v2_watermark_rollup WHERE source_id = ? ORDER BY bucket_hour ASC'
  );
  const insertDiagStmt = database.prepare(
    'INSERT INTO kernel_v2_diagnostics (at_ms, category, level, source_id, summary, detail_json) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const trimDiagStmt = database.prepare(
    'DELETE FROM kernel_v2_diagnostics WHERE seq NOT IN (SELECT seq FROM kernel_v2_diagnostics ORDER BY seq DESC LIMIT ?)'
  );
  const listDiagStmt = database.prepare(
    'SELECT seq, at_ms, category, level, source_id, summary, detail_json FROM kernel_v2_diagnostics ORDER BY seq DESC LIMIT ?'
  );

  let closed = false;
  const getHeadCommitSeq = (): number => Number(headSeqStmt.get()?.head ?? 0);

  function appendFacts(inputs: readonly KernelFactInput[], options?: Readonly<{ nowMs?: number }>): AppendFactsResult {
    if (inputs.length === 0) return { accepted: [], rejected: [], headCommitSeq: getHeadCommitSeq() };
    const recordedAtMs = options?.nowMs ?? Date.now();
    const accepted: KernelFactEnvelope[] = [];
    const rejected: RejectedFact[] = [];

    runImmediateTx(database, () => {
      for (const input of inputs) {
        const id = typeof input?.id === 'string' ? input.id : '';
        const author = typeof input?.author === 'string' ? input.author : '';
        if (
          id.trim().length === 0 || author.trim().length === 0 || !VALID_AUTHOR_KINDS.has(input.authorKind) ||
          !VALID_FACT_KINDS.has(input.kind) || !Number.isSafeInteger(input.authorSeq) || input.authorSeq < 1 ||
          !Number.isSafeInteger(input.occHlc) || typeof input.payload !== 'object' || input.payload === null
        ) {
          rejected.push({ id, author, reason: 'invalid_fact_envelope' });
          continue;
        }
        const row = selectAuthorStmt.get(author);
        const lastSeq = row ? Number(row.last_seq) : 0;
        const lastOccHlc = row ? Number(row.last_occ_hlc) : 0;
        if (row && Number(row.tripped) === 1) {
          rejected.push({ id, author, reason: typeof row.trip_reason === 'string' ? row.trip_reason : 'author_circuit_tripped' });
          continue;
        }
        let tripReason: string | null = null;
        if (input.authorSeq !== lastSeq + 1) tripReason = `author_seq_mismatch: expected ${lastSeq + 1}, got ${input.authorSeq}`;
        else if (row && input.occHlc < lastOccHlc) tripReason = `occ_hlc_regression: ${input.occHlc} < ${lastOccHlc}`;
        else if (checkDupFactStmt.get(author, id)) tripReason = `duplicate_fact_id: ${id}`;
        if (tripReason !== null) {
          upsertAuthorStmt.run(author, lastSeq, lastOccHlc, 1, tripReason);
          rejected.push({ id, author, reason: tripReason });
          continue;
        }
        const payloadJson = canonicalJson(input.payload);
        const digest = computeFactDigest(input, payloadJson);
        const res = insertFactStmt.run(id, author, input.authorKind, input.authorSeq, input.occHlc, input.kind, payloadJson, digest, recordedAtMs);
        upsertAuthorStmt.run(author, input.authorSeq, input.occHlc, 0, null);
        accepted.push({ ...input, payload: JSON.parse(payloadJson), commitSeq: Number(res.lastInsertRowid), digest, recordedAtMs });
      }
    });
    return { accepted, rejected, headCommitSeq: getHeadCommitSeq() };
  }

  function listFactsAfter(afterCommitSeq: number, pageSize?: number): KernelFactEnvelope[] {
    const since = Number.isFinite(afterCommitSeq) ? Math.max(0, Math.floor(afterCommitSeq)) : 0;
    const rows = pageSize !== undefined
      ? listFactsPageStmt.all(since, Math.max(1, Math.floor(pageSize)))
      : listFactsAllStmt.all(since);
    return rows.map(rowToFactEnvelope);
  }

  function* iterateFactsAfter(afterCommitSeq: number, pageSize = 1_000): Generator<KernelFactEnvelope[]> {
    const step = Math.max(1, Math.floor(pageSize));
    let cursor = Number.isFinite(afterCommitSeq) ? Math.max(0, Math.floor(afterCommitSeq)) : 0;
    while (true) {
      const page = listFactsAfter(cursor, step);
      if (page.length === 0) break;
      yield page;
      cursor = page[page.length - 1]!.commitSeq;
      if (page.length < step) break;
    }
  }

  function getAuthorState(author: string): AuthorChainState | undefined {
    const row = selectAuthorStmt.get(author);
    if (!row) return undefined;
    return {
      author: String(row.author), lastSeq: Number(row.last_seq), lastOccHlc: Number(row.last_occ_hlc),
      tripped: Number(row.tripped) === 1, tripReason: typeof row.trip_reason === 'string' ? row.trip_reason : null
    };
  }

  function saveSnapshot(commitSeq: number, stateJson: string): void {
    if (!Number.isSafeInteger(commitSeq) || commitSeq < 0) throw new Error(`Invalid snapshot commitSeq: ${commitSeq}`);
    runImmediateTx(database, () => { saveSnapshotStmt.run(commitSeq, stateJson, Date.now()); });
  }

  function loadLatestSnapshot(): KernelV2SnapshotRecord | undefined {
    const row = loadSnapshotStmt.get();
    return row ? { commitSeq: Number(row.commit_seq), stateJson: String(row.state_json) } : undefined;
  }

  function compact(options?: CompactOptions): CompactResult {
    const cutoffMs = (options?.nowMs ?? Date.now()) - (options?.rollupOlderThanMs ?? DEFAULT_WATERMARK_ROLLUP_AGE_MS);
    let rolledUpWatermarks = 0;
    runImmediateTx(database, () => {
      for (const row of selectWatermarksStmt.all()) {
        const wm = JSON.parse(String(row.payload_json)) as Partial<SourceWatermark>;
        const observedMs = typeof wm.observedMs === 'number' && Number.isFinite(wm.observedMs) ? wm.observedMs : Number(row.recorded_at_ms);
        if (observedMs >= cutoffMs) continue;
        const sourceId = typeof wm.sourceId === 'string' && wm.sourceId.length > 0 ? wm.sourceId : 'unknown';
        const health = typeof wm.health === 'string' && wm.health.length > 0 ? wm.health : 'offline';
        upsertRollupStmt.run(sourceId, toBucketHour(observedMs), health, observedMs);
        deleteFactBySeqStmt.run(Number(row.commit_seq));
        rolledUpWatermarks += 1;
      }
      trimDiagStmt.run(KERNEL_V2_DIAGNOSTIC_CAP);
    });
    const cpRow = database.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get();
    const checkpointed = cpRow !== undefined && Number(cpRow.busy ?? 1) === 0;
    database.exec('PRAGMA incremental_vacuum(64)');
    return { rolledUpWatermarks, checkpointed };
  }

  function listWatermarkRollups(sourceId?: string): WatermarkRollupRecord[] {
    const rows = sourceId ? listSourceRollupsStmt.all(sourceId) : listAllRollupsStmt.all();
    return rows.map(row => ({
      sourceId: String(row.source_id), bucketHour: String(row.bucket_hour),
      health: String(row.health) as SourceWatermark['health'],
      lastObservedMs: Number(row.last_observed_ms), sampleCount: Number(row.sample_count)
    }));
  }

  function recordDiagnostic(event: DiagnosticEventInput): DiagnosticEvent {
    if (!VALID_DIAG_CATEGORIES.has(event.category) || !VALID_DIAG_LEVELS.has(event.level)) {
      throw new Error(`Invalid diagnostic event category/level: ${event.category}/${event.level}`);
    }
    const atMs = event.atMs ?? Date.now();
    const summary = scrubText(event.summary);
    const detail = sanitizeDiagnosticDetail(event.detail);
    const sourceId = event.sourceId ?? null;
    const seq = runImmediateTx(database, () => {
      const res = insertDiagStmt.run(atMs, event.category, event.level, sourceId, summary, detail ? JSON.stringify(detail) : null);
      trimDiagStmt.run(KERNEL_V2_DIAGNOSTIC_CAP);
      return Number(res.lastInsertRowid);
    });
    return {
      seq, atMs, category: event.category, level: event.level, summary,
      ...(sourceId !== null ? { sourceId } : {}), ...(detail ? { detail } : {})
    };
  }

  function listDiagnostics(limit = KERNEL_V2_DIAGNOSTIC_CAP): DiagnosticEvent[] {
    return listDiagStmt.all(Math.min(KERNEL_V2_DIAGNOSTIC_CAP, Math.max(1, Math.floor(limit)))).map(rowToDiagnostic);
  }

  function rebuildCache(): void {
    runImmediateTx(database, () => {
      database.exec('DELETE FROM kernel_v2_snapshots');
      database.exec('DELETE FROM kernel_v2_diagnostics');
    });
  }

  function close(): void {
    if (closed) return;
    closed = true;
    database.close();
  }

  function hasFactId(author: string, id: string): boolean {
    return checkDupFactStmt.get(author, id) !== undefined;
  }

  return {
    appendFacts, listFactsAfter, iterateFactsAfter, getHeadCommitSeq, getAuthorState, hasFactId,
    saveSnapshot, loadLatestSnapshot, compact, listWatermarkRollups, recordDiagnostic, listDiagnostics, rebuildCache, close
  };
}
