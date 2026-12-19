// R-101 synthetic vertical store. The trusted owner keeps the only SQL handle;
// this module receives that handle and never imports a driver itself.

import type {
  MarkSeenCommand,
  MarkSeenResult,
  PersonalObservationProjection,
  SeenReceiptLookupResult,
  SeenReceiptView
} from '@worknerve/contracts/view';

export type R101Occurrence = Readonly<{ prior: string; next: string }>;

export type R101OccurrenceBasis = Readonly<{
  id: string;
  label: string;
  observedAt?: string;
  source?: string;
  version?: number;
}>;

export type R101ReadResult = Readonly<{
  original: string;
  current: string;
  occurrences: readonly R101Occurrence[];
  coverage: 'complete' | 'unknown';
}> | Readonly<{ status: 'unavailable' }>;

export type R101RescheduleCommand = Readonly<{
  command: string;
  digest: string;
  expectedEpoch: number;
  subject: string;
  requirementId: string;
  date: string;
  // Additive optional occurrence instant for the timeline projection (#68).
  // When absent the occurrence time stays unknown; it is never guessed from
  // the date, receipt, or observation time.
  occurredAt?: string;
  // Additive optional source basis carried by a verified read-unit occurrence.
  basis?: R101OccurrenceBasis;
  // Additive sourced read-unit observation revision. Present only for sourced
  // read-units carrying occurrence/provenance; enforced against the durable
  // per-requirement source high-water mark inside the commit transaction.
  sourceRevision?: number;
}>;

export type R101TimelineSchedule = Readonly<{
  status: 'ok';
  original: string;
  current: string;
  coverage: 'complete' | 'unknown';
  changes: readonly Readonly<{
    prior: string; next: string; occurredAt?: string; basis?: R101OccurrenceBasis;
  }>[];
}> | Readonly<{ status: 'unavailable' }>;

export type R101RescheduleResult =
  | Readonly<{ status: 'ok'; command: string; digest: string; token: string; replayed: boolean }>
  | Readonly<{ status: 'unavailable' | 'stale-epoch' | 'stale' | 'baseline-required' | 'conflict' | 'invalid' }>;

export type R101RevokeResult = Readonly<{ status: 'ok' }>;

export type R101GrantResult =
  | Readonly<{ status: 'ok'; authGeneration: number }>
  | Readonly<{ status: 'invalid' | 'unavailable' }>;

export type R101PersonalObservationResult =
  | PersonalObservationProjection
  | Readonly<{ status: 'unavailable' | 'invalid' }>;

export type R101Capture = Readonly<{ seq: number; target: string }>;

export type R101CaptureCommand = Readonly<{ subject: string }>;

export type R101CaptureResult =
  | Readonly<{ status: 'ok'; seq: number; target: string }>
  | Readonly<{ status: 'empty' | 'unavailable' }>;

// Evaluation values are canonical text; callers serialize their own payload so
// `1` and `"1"` cannot collapse into the same persisted value.
export type R101EvaluationValue = string;

export type R101EvaluationCommand = Readonly<{
  subject: string;
  capture: R101Capture;
  value: R101EvaluationValue;
}>;

export type R101EvaluationResult =
  | Readonly<{ status: 'ok'; seq: number; target: string; replayed: boolean }>
  | Readonly<{ status: 'unavailable' | 'stale' | 'conflict' | 'invalid' }>;

export type R101ReadUnitPage = Readonly<{
  page: number;
  totalPages: number;
  requirementId: string;
  plannedDate: string;
  coverage: 'complete' | 'unknown';
  revision: number;
  complete: boolean;
  items: readonly Readonly<{ requirementId: string; plannedDate: string }>[];
  // Additive optional occurrence metadata from the verified source read unit.
  // Legacy pages without this field stay valid and commit date-only changes.
  occurrence?: Readonly<{ occurredAt?: string; basis?: R101OccurrenceBasis }>;
}>;

export type R101ReadUnit =
  | Readonly<{ status: 'ok'; pages: readonly R101ReadUnitPage[] }>
  | Readonly<{ status: 'incomplete' | 'invalid' | 'unavailable' }>;

export type R101ReadUnitCommand = Readonly<{
  command: string;
  digest: string;
  expectedEpoch: number;
  subject: string;
  requirementId: string;
  readUnit: R101ReadUnit;
}>;

export type R101ReadUnitResult =
  | R101RescheduleResult
  | Readonly<{ status: 'incomplete' }>;

export type R101Delta = Readonly<{
  baseRevision: number;
  nextRevision: number;
  requirementId: string;
  plannedDate: string;
  coverage: 'complete';
}>;

export type R101ApplyDeltaCommand = Readonly<{
  subject: string;
  command: string;
  digest: string;
  expectedEpoch: number;
  delta: R101Delta;
}>;

export type R101ApplyDeltaResult =
  | Readonly<{ status: 'ok'; command: string; digest: string; token: string; replayed: boolean }>
  | Readonly<{ status: 'unavailable' | 'stale' | 'stale-epoch' | 'conflict' | 'invalid' }>;

export type R101DeltaStateCommand = Readonly<{ subject: string }>;

export type R101DeltaStateResult =
  | Readonly<{ status: 'ok'; revision: number }>
  | Readonly<{ status: 'unavailable' }>;

export type R101RecoveryStatus = 'blocked' | 'fresh-baseline-only';
export type R101RecoveryContinuity = 'verified' | 'unknown' | 'broken';
export type R101RecoveryReconfirmation = Readonly<{ subject: string; scope: string }>;
export type R101RecoveryState = Readonly<{
  status: R101RecoveryStatus;
  incarnation: number;
  continuity: R101RecoveryContinuity;
  delivery: 'closed';
  reconfirmations: readonly R101RecoveryReconfirmation[];
  gateJson: string;
  updatedAt: string;
}>;
export type R101RecoveryDecision = Readonly<{
  status: R101RecoveryStatus;
  continuity: R101RecoveryContinuity;
  reconfirmations: readonly R101RecoveryReconfirmation[];
  gateJson: string;
  updatedAt: string;
}>;
export type R101RecoveryDecisionResult =
  | Readonly<{ status: 'ok'; state: R101RecoveryState }>
  | Readonly<{ status: 'invalid' | 'unavailable' }>;

export interface R101Database {
  exec(sql: string): void;
  prepare(sql: string): {
    get(...parameters: readonly unknown[]): unknown;
    all(...parameters: readonly unknown[]): unknown[];
    run(...parameters: readonly unknown[]): { changes: number | bigint };
  };
  readonly isTransaction: boolean;
  close(): void;
}

const requirementId = 'R-101';
const writerId = 'r101';
const initialDate = '2026-12-18';
const initialSubject = 'A';
// Internal resource-protection bound, not a product SLA: per subject, only
// current-authorization-generation active personal observation handles are
// retained, up to this many. Older active handles are evicted in creation
// (rowid) order when a new handle is issued; revoked/old-generation handles
// are reclaimed in natural owner transactions and remain stale when missing.
export const PERSONAL_VIEW_HANDLE_LIMIT = 64;
const contextInitialVersion = 7;
const contextSeedNodes: readonly (readonly [
  string, 'requirement' | 'phase' | 'milestone', string, string | null, string | null
])[] = [
  ['R-101', 'requirement', 'Release preparation', null, '2026-12-18'],
  ['R-101-P1', 'phase', 'Design', 'done', '2026-12-10'],
  ['R-101-P2', 'phase', 'Implementation', 'current', '2026-12-18'],
  ['R-101-P3', 'phase', 'Verification', 'next', '2026-12-20'],
  ['R-101-P4', 'milestone', 'Release decision', 'later', '2026-12-22']
];
const contextSeedEdges: readonly (readonly [string, string, string, 'has-phase' | 'next'])[] = [
  ['R-101-E01', 'R-101', 'R-101-P1', 'has-phase'],
  ['R-101-E02', 'R-101-P1', 'R-101-P2', 'next'],
  ['R-101-E03', 'R-101-P2', 'R-101-P3', 'next'],
  ['R-101-E04', 'R-101-P3', 'R-101-P4', 'next']
];
const contextSeedEvidence: readonly (readonly [
  string, string, string, string, string, number
])[] = [
  ['R-101-V1', 'R-101-P2', 'Implementation checkpoint accepted', '2026-12-18T09:00:00+08:00', 'synthetic-ci', 1],
  ['R-101-V2', 'R-101-P3', 'Verification readiness evidence', '2026-12-18T09:05:00+08:00', 'synthetic-ci', 1]
];

type Row = Readonly<Record<string, unknown>>;

function isDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00.000Z');
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function isOccurrenceInstant(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!match) return false;
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || Number(match[4]) > 23 || Number(match[5]) > 59 || Number(match[6]) > 59) return false;
  const base = new Date(Date.UTC(Number(match[1]), month - 1, day));
  if (base.getUTCFullYear() !== Number(match[1]) || base.getUTCMonth() !== month - 1 || base.getUTCDate() !== day) return false;
  if (match[8] !== 'Z' && (Number(match[8].slice(1, 3)) > 23 || Number(match[8].slice(4, 6)) > 59)) return false;
  return Number.isFinite(Date.parse(value));
}

type BasisValidation =
  | Readonly<{ status: 'ok'; basis?: R101OccurrenceBasis }>
  | Readonly<{ status: 'invalid' }>;

function validateOccurrenceBasis(value: unknown): BasisValidation {
  if (value === undefined) return { status: 'ok' };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { status: 'invalid' };
  const raw = value as Record<string, unknown>;
  const allowed = new Set(['id', 'label', 'observedAt', 'source', 'version']);
  if (Object.keys(raw).some(key => !allowed.has(key))) return { status: 'invalid' };
  if (!isNonEmptyString(raw.id) || !isNonEmptyString(raw.label)) return { status: 'invalid' };
  if (raw.observedAt !== undefined && !isOccurrenceInstant(raw.observedAt)) return { status: 'invalid' };
  if (raw.source !== undefined && !isNonEmptyString(raw.source)) return { status: 'invalid' };
  if (raw.version !== undefined && (typeof raw.version !== 'number' || !Number.isSafeInteger(raw.version) || raw.version < 0)) {
    return { status: 'invalid' };
  }
  return {
    status: 'ok',
    basis: Object.freeze({
      id: raw.id,
      label: raw.label,
      ...(raw.observedAt === undefined ? {} : { observedAt: raw.observedAt }),
      ...(raw.source === undefined ? {} : { source: raw.source }),
      ...(raw.version === undefined ? {} : { version: raw.version })
    })
  };
}

function basisText(basis: R101OccurrenceBasis | undefined): string {
  return basis === undefined ? 'none' : JSON.stringify([
    basis.id, basis.label, basis.observedAt ?? null, basis.source ?? null, basis.version ?? null
  ]);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

// Personal observation content version. It binds the exact shown event
// identity and evidence content and never includes UI location, auth epoch or
// timestamps, so a later unrelated event cannot change it.
function hashText(text: string): string {
  let first = 0x811c9dc5 >>> 0;
  let second = 0x9e3779b9 >>> 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193) >>> 0;
    second = Math.imul(second ^ code, 0x85ebca6b) >>> 0;
  }
  return first.toString(16).padStart(8, '0') + second.toString(16).padStart(8, '0');
}

function rescheduleEventId(seq: number): string {
  return 'r101:R-101:reschedule:' + String(seq);
}

function rescheduleEvidenceVersion(eventId: string, prior: string, next: string, occurredAt: string | undefined): string {
  return 'ev1:' + hashText(JSON.stringify(['r101-evidence/v1', eventId, prior, next, occurredAt ?? null]));
}

function normalizeSeenInstant(value: unknown): string | undefined {
  if (!isOccurrenceInstant(value)) return undefined;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
}

function isEpoch(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function normalizeValue(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

type ReadUnitValidation =
  | Readonly<{ status: 'ok'; date: string; occurredAt?: string; basis?: R101OccurrenceBasis; sourceRevision?: number }>
  | Readonly<{ status: 'incomplete' | 'invalid' | 'unavailable' }>;

export function validateReadUnit(readUnit: unknown, expectedRequirementId: string): ReadUnitValidation {
  if (!readUnit || typeof readUnit !== 'object') return { status: 'invalid' };
  const status = (readUnit as { status?: unknown }).status;
  if (status === 'incomplete' || status === 'invalid' || status === 'unavailable') {
    return { status };
  }
  if (status !== 'ok') return { status: 'invalid' };

  const pages = (readUnit as { pages?: unknown }).pages;
  // The fixed synthetic source has exactly two pages. A shorter or longer
  // response is incomplete even if every returned page claims to be final.
  if (!Array.isArray(pages) || pages.length !== 2) return { status: 'incomplete' };

  let revision: number | undefined;
  let date: string | undefined;
  let occurrenceCanonical: string | undefined;
  let occurrenceValue: Readonly<{ occurredAt?: string; basis?: R101OccurrenceBasis }> | undefined;
  for (let index = 0; index < pages.length; index += 1) {
    const page = pages[index] as Partial<R101ReadUnitPage> | undefined;
    if (!page || typeof page !== 'object' || Array.isArray(page)) return { status: 'invalid' };
    if (typeof page.page !== 'number' || page.page !== index + 1) return { status: 'incomplete' };
    if (typeof page.totalPages !== 'number' || page.totalPages !== pages.length) return { status: 'incomplete' };
    if (page.requirementId !== expectedRequirementId) return { status: 'invalid' };
    if (typeof page.plannedDate !== 'string' || !isDate(page.plannedDate)) return { status: 'invalid' };
    if (page.coverage !== 'complete') return { status: 'incomplete' };
    if (page.complete !== true) return { status: 'incomplete' };
    if (typeof page.revision !== 'number' || !Number.isSafeInteger(page.revision) || page.revision < 0) {
      return { status: 'invalid' };
    }
    if (revision === undefined) revision = page.revision;
    else if (revision !== page.revision) return { status: 'invalid' };
    if (date === undefined) date = page.plannedDate;
    else if (date !== page.plannedDate) return { status: 'invalid' };
    if (!Array.isArray(page.items) || page.items.length === 0) return { status: 'incomplete' };
    for (const item of page.items) {
      if (!item || typeof item !== 'object' ||
          (item as { requirementId?: unknown }).requirementId !== expectedRequirementId ||
          (item as { plannedDate?: unknown }).plannedDate !== page.plannedDate) {
        return { status: 'invalid' };
      }
    }
    let pageOccurrenceCanonical = 'none';
    const rawOccurrence = (page as { occurrence?: unknown }).occurrence;
    if (rawOccurrence !== undefined) {
      if (!rawOccurrence || typeof rawOccurrence !== 'object' || Array.isArray(rawOccurrence)) {
        return { status: 'invalid' };
      }
      const occurrence = rawOccurrence as Record<string, unknown>;
      const allowed = new Set(['occurredAt', 'basis']);
      if (Object.keys(occurrence).some(key => !allowed.has(key))) return { status: 'invalid' };
      let occurredAt: string | undefined;
      if (occurrence.occurredAt !== undefined) {
        if (!isOccurrenceInstant(occurrence.occurredAt)) return { status: 'invalid' };
        occurredAt = occurrence.occurredAt;
      }
      let basis: R101OccurrenceBasis | undefined;
      if (occurrence.basis !== undefined) {
        const validatedBasis = validateOccurrenceBasis(occurrence.basis);
        if (validatedBasis.status !== 'ok' || validatedBasis.basis === undefined) return { status: 'invalid' };
        basis = validatedBasis.basis;
      }
      if (occurredAt === undefined && basis === undefined) return { status: 'invalid' };
      occurrenceValue = Object.freeze({
        ...(occurredAt === undefined ? {} : { occurredAt }),
        ...(basis === undefined ? {} : { basis })
      });
      pageOccurrenceCanonical = JSON.stringify([occurredAt ?? null, basisText(basis)]);
    }
    if (occurrenceCanonical === undefined) occurrenceCanonical = pageOccurrenceCanonical;
    else if (occurrenceCanonical !== pageOccurrenceCanonical) return { status: 'invalid' };
  }
  return {
    status: 'ok',
    date: date as string,
    ...(occurrenceValue?.occurredAt === undefined ? {} : { occurredAt: occurrenceValue.occurredAt }),
    ...(occurrenceValue?.basis === undefined ? {} : { basis: occurrenceValue.basis }),
    // Sourced provenance pages carry occurrence; only this path advances or is
    // fenced by the durable source revision watermark. Legacy minimal pages
    // remain date-only compatible and do not participate in the watermark.
    ...(occurrenceValue === undefined ? {} : { sourceRevision: revision as number })
  };
}

const deltaKeys = new Set(['baseRevision', 'nextRevision', 'requirementId', 'plannedDate', 'coverage']);

type DeltaValidation =
  | Readonly<{ status: 'ok'; payload: string }>
  | Readonly<{ status: 'invalid' }>;

function validateDelta(delta: unknown): DeltaValidation {
  if (!delta || typeof delta !== 'object' || Array.isArray(delta)) return { status: 'invalid' };
  const keys = Object.keys(delta);
  if (keys.length !== deltaKeys.size || keys.some(key => !deltaKeys.has(key))) {
    return { status: 'invalid' };
  }
  const value = delta as Partial<R101Delta> & Record<string, unknown>;
  if (typeof value.baseRevision !== 'number' || !Number.isSafeInteger(value.baseRevision) ||
      value.baseRevision < 0) {
    return { status: 'invalid' };
  }
  if (typeof value.nextRevision !== 'number' || !Number.isSafeInteger(value.nextRevision) ||
      value.nextRevision !== value.baseRevision + 1) {
    return { status: 'invalid' };
  }
  if (value.requirementId !== requirementId) return { status: 'invalid' };
  if (typeof value.plannedDate !== 'string' || !isDate(value.plannedDate)) return { status: 'invalid' };
  if (value.coverage !== 'complete') return { status: 'invalid' };
  return {
    status: 'ok',
    payload: JSON.stringify([
      value.baseRevision,
      value.nextRevision,
      value.requirementId,
      value.plannedDate,
      value.coverage
    ])
  };
}

function rollback(database: R101Database) {
  if (database.isTransaction) database.exec('ROLLBACK');
}

function seed(database: R101Database) {
  // A database that already carries the writer table has completed its initial
  // seed. Re-running the fixture insert on every open would revive a revoked
  // grant, so the initial grant is written exactly once.
  const initialized = database.prepare(
    "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'writer'"
  ).get() !== undefined;
  database.exec('BEGIN IMMEDIATE');
  try {
    // F-110-01 upgrade baseline detection. A pre-watermark (#109 or earlier)
    // database can carry sourced reschedule history whose source revision was
    // never persisted, so an empty new watermark table must not be read as
    // "no sourced observation was ever committed". source_schema_meta marks
    // that the watermark-aware schema/bootstrap has run; if it is absent on an
    // existing database with any event history, persist a fail-closed marker.
    const hadSchemaMeta = database.prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'source_schema_meta'"
    ).get() !== undefined;
    const schemaTracked = initialized && hadSchemaMeta && database.prepare(
      "SELECT 1 AS present FROM source_schema_meta WHERE key = 'source_watermark'"
    ).get() !== undefined;
    const hadEventHistory = initialized && database.prepare(
      'SELECT 1 AS present FROM event LIMIT 1'
    ).get() !== undefined;
    database.exec(`
    CREATE TABLE IF NOT EXISTS fact (
      id TEXT PRIMARY KEY,
      original TEXT NOT NULL,
      current TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS evidence (
      seq INTEGER PRIMARY KEY,
      item TEXT NOT NULL REFERENCES fact(id) ON DELETE RESTRICT,
      payload BLOB NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS event (
      seq INTEGER PRIMARY KEY REFERENCES evidence(seq) ON DELETE RESTRICT,
      prior TEXT NOT NULL,
      next TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS checkpoint (
      id TEXT PRIMARY KEY,
      seq INTEGER NOT NULL,
      coverage TEXT NOT NULL CHECK (coverage IN ('unknown', 'complete'))
    ) STRICT;
    CREATE TABLE IF NOT EXISTS receipt (
      command TEXT PRIMARY KEY,
      digest TEXT NOT NULL,
      token TEXT NOT NULL UNIQUE,
      seq INTEGER NOT NULL REFERENCES event(seq) ON DELETE RESTRICT,
      date TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS journal (
      seq INTEGER PRIMARY KEY REFERENCES event(seq) ON DELETE RESTRICT,
      dirty TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS capture (
      seq INTEGER NOT NULL REFERENCES journal(seq) ON DELETE RESTRICT,
      target TEXT NOT NULL,
      value TEXT NOT NULL,
      PRIMARY KEY (seq, target)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS delta_state (
      id TEXT PRIMARY KEY,
      revision INTEGER NOT NULL CHECK (revision >= 0)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS writer (
      id TEXT PRIMARY KEY,
      epoch INTEGER NOT NULL CHECK (epoch > 0)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS grant (
      subject TEXT NOT NULL,
      requirementId TEXT NOT NULL,
      PRIMARY KEY (subject, requirementId)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS context_state (
      id TEXT PRIMARY KEY,
      version INTEGER NOT NULL CHECK (version >= 0),
      revision INTEGER NOT NULL CHECK (revision >= 0)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS context_node (
      requirement_id TEXT NOT NULL REFERENCES fact(id) ON DELETE RESTRICT,
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      label TEXT NOT NULL,
      state TEXT,
      planned_date TEXT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS context_edge (
      requirement_id TEXT NOT NULL REFERENCES fact(id) ON DELETE RESTRICT,
      id TEXT PRIMARY KEY,
      from_id TEXT NOT NULL REFERENCES context_node(id) ON DELETE RESTRICT,
      to_id TEXT NOT NULL REFERENCES context_node(id) ON DELETE RESTRICT,
      relation TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS context_evidence (
      requirement_id TEXT NOT NULL REFERENCES fact(id) ON DELETE RESTRICT,
      id TEXT PRIMARY KEY,
      node_id TEXT NOT NULL REFERENCES context_node(id) ON DELETE RESTRICT,
      label TEXT NOT NULL,
      observed_at TEXT NOT NULL,
      source TEXT NOT NULL,
      version INTEGER NOT NULL CHECK (version >= 0)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS reschedule_time (
      seq INTEGER PRIMARY KEY REFERENCES event(seq) ON DELETE RESTRICT,
      occurred_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS reschedule_basis (
      seq INTEGER PRIMARY KEY REFERENCES event(seq) ON DELETE RESTRICT,
      id TEXT NOT NULL,
      label TEXT NOT NULL,
      observed_at TEXT,
      source TEXT,
      version INTEGER CHECK (version IS NULL OR version >= 0)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS source_watermark (
      requirement_id TEXT PRIMARY KEY,
      revision INTEGER NOT NULL CHECK (revision >= 0),
      seq INTEGER NOT NULL REFERENCES event(seq) ON DELETE RESTRICT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS source_baseline_required (
      requirement_id TEXT PRIMARY KEY,
      reason TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS source_schema_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS personal_subject (
      subject TEXT PRIMARY KEY,
      auth_generation INTEGER NOT NULL CHECK (auth_generation >= 1)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS personal_view_handle (
      handle_id TEXT PRIMARY KEY,
      subject TEXT NOT NULL,
      auth_generation INTEGER NOT NULL CHECK (auth_generation >= 1),
      revoked INTEGER NOT NULL DEFAULT 0 CHECK (revoked IN (0, 1))
    ) STRICT;
    CREATE TABLE IF NOT EXISTS personal_seen (
      subject TEXT NOT NULL,
      auth_generation INTEGER NOT NULL CHECK (auth_generation >= 1),
      requirement_id TEXT NOT NULL,
      observation_id TEXT NOT NULL,
      evidence_version TEXT NOT NULL,
      seen_at TEXT NOT NULL,
      command TEXT NOT NULL,
      token TEXT NOT NULL UNIQUE,
      receipt_digest TEXT NOT NULL,
      PRIMARY KEY (subject, auth_generation, requirement_id, observation_id, evidence_version)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS personal_seen_receipt (
      subject TEXT NOT NULL,
      command TEXT NOT NULL,
      digest TEXT NOT NULL,
      receipt_id TEXT NOT NULL UNIQUE,
      requirement_id TEXT NOT NULL,
      observation_id TEXT NOT NULL,
      evidence_version TEXT NOT NULL,
      auth_generation INTEGER NOT NULL CHECK (auth_generation >= 1),
      seen_at TEXT NOT NULL,
      PRIMARY KEY (subject, command)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS personal_seen_command_alias (
      subject TEXT NOT NULL,
      command TEXT NOT NULL,
      digest TEXT NOT NULL,
      requirement_id TEXT NOT NULL,
      observation_id TEXT NOT NULL,
      evidence_version TEXT NOT NULL,
      auth_generation INTEGER NOT NULL CHECK (auth_generation >= 1),
      seen_at TEXT NOT NULL,
      original_receipt_id TEXT NOT NULL REFERENCES personal_seen_receipt(receipt_id) ON DELETE RESTRICT,
      PRIMARY KEY (subject, command)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS recovery_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      status TEXT NOT NULL CHECK (status IN ('blocked', 'fresh-baseline-only')),
      incarnation INTEGER NOT NULL CHECK (incarnation >= 1),
      continuity TEXT NOT NULL CHECK (continuity IN ('verified', 'unknown', 'broken')),
      delivery TEXT NOT NULL CHECK (delivery = 'closed'),
      reconfirmations_json TEXT NOT NULL,
      gate_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    ) STRICT;
    `);
    if (!schemaTracked) {
      if (hadEventHistory) {
        database.prepare(
          'INSERT OR IGNORE INTO source_baseline_required(requirement_id, reason) VALUES (?, ?)'
        ).run(requirementId, 'legacy-reschedule-history-without-source-watermark');
      }
      database.prepare(
        "INSERT OR IGNORE INTO source_schema_meta(key, value) VALUES ('source_watermark', '1')"
      ).run();
    }
    // Synthetic in-place upgrade for temporary databases created by the first
    // #70 candidate: seen identity now includes evidence_version. Earlier rows
    // keep their recorded version and only match a currently shown event when
    // that exact version is still current. Fresh databases already have the
    // five-column key and skip this migration.
    const seenKeyColumns = (database.prepare('PRAGMA table_info(personal_seen)').all() as Row[])
      .filter(row => Number(row.pk) > 0)
      .map(row => String(row.name))
      .sort();
    const expectedSeenKey = ['auth_generation', 'evidence_version', 'observation_id', 'requirement_id', 'subject'];
    if (seenKeyColumns.join(',') !== expectedSeenKey.join(',')) {
      database.exec(`
        ALTER TABLE personal_seen RENAME TO personal_seen_unversioned;
        CREATE TABLE personal_seen (
          subject TEXT NOT NULL,
          auth_generation INTEGER NOT NULL CHECK (auth_generation >= 1),
          requirement_id TEXT NOT NULL,
          observation_id TEXT NOT NULL,
          evidence_version TEXT NOT NULL,
          seen_at TEXT NOT NULL,
          command TEXT NOT NULL,
          token TEXT NOT NULL UNIQUE,
          receipt_digest TEXT NOT NULL,
          PRIMARY KEY (subject, auth_generation, requirement_id, observation_id, evidence_version)
        ) STRICT;
        INSERT INTO personal_seen(
          subject, auth_generation, requirement_id, observation_id,
          evidence_version, seen_at, command, token, receipt_digest
        )
        SELECT subject, auth_generation, requirement_id, observation_id,
               evidence_version, seen_at, command, token, receipt_digest
        FROM personal_seen_unversioned;
        DROP TABLE personal_seen_unversioned;
      `);
    }
    if (!initialized) {
      database.prepare('INSERT INTO fact(id, original, current) VALUES (?, ?, ?)')
        .run(requirementId, initialDate, initialDate);
      database.prepare('INSERT INTO checkpoint(id, seq, coverage) VALUES (?, ?, ?)')
        .run(writerId, 0, 'unknown');
      database.prepare('INSERT INTO writer(id, epoch) VALUES (?, ?)').run(writerId, 1);
      database.prepare('INSERT INTO grant(subject, requirementId) VALUES (?, ?)')
        .run(initialSubject, requirementId);
    }
    database.prepare('INSERT OR IGNORE INTO context_state(id, version, revision) VALUES (?, ?, ?)')
      .run(writerId, contextInitialVersion, 1);
    const insertContextNode = database.prepare(
      'INSERT OR IGNORE INTO context_node(requirement_id, id, kind, label, state, planned_date) VALUES (?, ?, ?, ?, ?, ?)'
    );
    for (const [id, kind, label, state, plannedDate] of contextSeedNodes) {
      insertContextNode.run(requirementId, id, kind, label, state, plannedDate);
    }
    const insertContextEdge = database.prepare(
      'INSERT OR IGNORE INTO context_edge(requirement_id, id, from_id, to_id, relation) VALUES (?, ?, ?, ?, ?)'
    );
    for (const [id, from, to, relation] of contextSeedEdges) {
      insertContextEdge.run(requirementId, id, from, to, relation);
    }
    const insertContextEvidence = database.prepare(
      'INSERT OR IGNORE INTO context_evidence(requirement_id, id, node_id, label, observed_at, source, version) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    for (const [id, nodeId, label, observedAt, source, version] of contextSeedEvidence) {
      insertContextEvidence.run(requirementId, id, nodeId, label, observedAt, source, version);
    }
    database.prepare('INSERT OR IGNORE INTO delta_state(id, revision) VALUES (?, ?)')
      .run(writerId, 0);
    // Existing or freshly seeded grants start at authorization generation 1.
    // Later revoke/regrant cycles advance this generation without touching
    // the canonical fact/event tables.
    database.prepare('INSERT OR IGNORE INTO personal_subject(subject, auth_generation) SELECT subject, 1 FROM grant').run();
    // Restart/reopen is also a natural cleanup point for handle rows that can
    // no longer be accepted; personal seen/receipt/alias history is untouched.
    database.prepare('DELETE FROM personal_view_handle WHERE revoked = 1').run();
    database.prepare(
      'DELETE FROM personal_view_handle WHERE NOT EXISTS (' +
      'SELECT 1 FROM personal_subject ps WHERE ps.subject = personal_view_handle.subject ' +
      'AND ps.auth_generation = personal_view_handle.auth_generation)'
    ).run();
    database.prepare(
      'DELETE FROM personal_view_handle WHERE NOT EXISTS (' +
      'SELECT 1 FROM grant g WHERE g.subject = personal_view_handle.subject AND g.requirementId = ?)'
    ).run(requirementId);
    // Bound any over-cap active rows left by an older database/slice on open:
    // keep the newest handles (highest rowids) per subject.
    const activeHandleOwners = database.prepare(
      'SELECT DISTINCT subject, auth_generation AS generation FROM personal_view_handle WHERE revoked = 0'
    ).all() as Row[];
    const countActiveAtOpen = database.prepare(
      'SELECT count(*) AS active FROM personal_view_handle ' +
      'WHERE subject = ? AND auth_generation = ? AND revoked = 0'
    );
    const deleteOldestAtOpen = database.prepare(
      'DELETE FROM personal_view_handle WHERE rowid IN (' +
      'SELECT rowid FROM personal_view_handle WHERE subject = ? AND auth_generation = ? AND revoked = 0 ' +
      'ORDER BY rowid ASC LIMIT ?)'
    );
    for (const owner of activeHandleOwners) {
      const subject = String(owner.subject);
      const generation = Number(owner.generation);
      const active = Number((countActiveAtOpen.get(subject, generation) as Row | undefined)?.active ?? 0);
      if (Number.isSafeInteger(active) && active > PERSONAL_VIEW_HANDLE_LIMIT) {
        deleteOldestAtOpen.run(subject, generation, active - PERSONAL_VIEW_HANDLE_LIMIT);
      }
    }
    database.exec('COMMIT');
  } catch (error) {
    rollback(database);
    throw error;
  }
}

export function createR101Store(database: R101Database) {
  seed(database);
  let closed = false;

  const selectAuthorization = database.prepare(
    'SELECT 1 AS allowed FROM grant WHERE subject = ? AND requirementId = ?'
  );
  const selectFact = database.prepare('SELECT original, current FROM fact WHERE id = ?');
  const selectCheckpoint = database.prepare('SELECT coverage FROM checkpoint WHERE id = ?');
  const selectOccurrences = database.prepare(
    'SELECT prior, next FROM event WHERE seq IN (SELECT seq FROM evidence WHERE item = ?) ORDER BY seq'
  );
  const selectWriter = database.prepare('SELECT epoch FROM writer WHERE id = ?');
  const selectReceipt = database.prepare('SELECT digest, token, date, seq FROM receipt WHERE command = ?');
  const selectNextSequence = database.prepare('SELECT coalesce(max(seq), 0) + 1 AS seq FROM event');
  const selectLatestEventSequence = database.prepare('SELECT coalesce(max(seq), 0) AS seq FROM event');
  const updateFact = database.prepare('UPDATE fact SET current = ? WHERE id = ? AND current = ?');
  const insertEvidence = database.prepare('INSERT INTO evidence(seq, item, payload) VALUES (?, ?, ?)');
  const insertEvent = database.prepare('INSERT INTO event(seq, prior, next) VALUES (?, ?, ?)');
  const insertRescheduleTime = database.prepare('INSERT INTO reschedule_time(seq, occurred_at) VALUES (?, ?)');
  const insertRescheduleBasis = database.prepare(
    'INSERT INTO reschedule_basis(seq, id, label, observed_at, source, version) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const selectRescheduleBasis = database.prepare(
    'SELECT id, label, observed_at AS observedAt, source, version FROM reschedule_basis WHERE seq = ?'
  );
  const selectSourceWatermark = database.prepare(
    'SELECT revision FROM source_watermark WHERE requirement_id = ?'
  );
  const selectSourceBaselineRequired = database.prepare(
    'SELECT reason FROM source_baseline_required WHERE requirement_id = ?'
  );
  const upsertSourceWatermark = database.prepare(
    'INSERT INTO source_watermark(requirement_id, revision, seq) VALUES (?, ?, ?) ' +
    'ON CONFLICT(requirement_id) DO UPDATE SET revision = excluded.revision, seq = excluded.seq'
  );
  const selectRescheduleTime = database.prepare('SELECT occurred_at AS occurredAt FROM reschedule_time WHERE seq = ?');
  const selectTimelineChanges = database.prepare(
    'SELECT e.prior AS prior, e.next AS next, t.occurred_at AS occurredAt, ' +
    'b.id AS basisId, b.label AS basisLabel, b.observed_at AS basisObservedAt, b.source AS basisSource, b.version AS basisVersion ' +
    'FROM event e LEFT JOIN reschedule_time t ON t.seq = e.seq LEFT JOIN reschedule_basis b ON b.seq = e.seq ' +
    'WHERE e.seq IN (SELECT seq FROM evidence WHERE item = ?) ORDER BY e.seq'
  );
  const updateCheckpoint = database.prepare('UPDATE checkpoint SET seq = ?, coverage = ? WHERE id = ?');
  const insertReceipt = database.prepare('INSERT INTO receipt(command, digest, token, seq, date) VALUES (?, ?, ?, ?, ?)');
  const insertJournal = database.prepare('INSERT INTO journal(seq, dirty) VALUES (?, ?)');
  const selectLatestJournal = database.prepare('SELECT seq, dirty FROM journal ORDER BY seq DESC LIMIT 1');
  const selectCapture = database.prepare('SELECT value FROM capture WHERE seq = ? AND target = ?');
  const insertCapture = database.prepare('INSERT INTO capture(seq, target, value) VALUES (?, ?, ?)');
  const selectEvidencePayload = database.prepare('SELECT payload FROM evidence WHERE seq = ?');
  const selectDeltaState = database.prepare('SELECT revision FROM delta_state WHERE id = ?');
  const updateDeltaState = database.prepare(
    'UPDATE delta_state SET revision = ? WHERE id = ? AND revision = ?'
  );
  const deleteGrants = database.prepare('DELETE FROM grant WHERE subject = ?');
  const selectContextState = database.prepare('SELECT version, revision FROM context_state WHERE id = ?');
  const bumpContextRevision = database.prepare(
    'UPDATE context_state SET revision = revision + 1 WHERE id = ?'
  );
  const selectContextNodes = database.prepare(
    'SELECT id, kind, label, state, planned_date AS plannedDate FROM context_node WHERE requirement_id = ? ORDER BY id'
  );
  const selectContextEdges = database.prepare(
    'SELECT id, from_id AS fromId, to_id AS toId, relation FROM context_edge WHERE requirement_id = ? ORDER BY id'
  );
  const selectContextEvidence = database.prepare(
    'SELECT id, node_id AS nodeId, label, observed_at AS observedAt, source, version ' +
    'FROM context_evidence WHERE requirement_id = ? ORDER BY id'
  );
  const selectPersonalGeneration = database.prepare(
    'SELECT auth_generation AS authGeneration FROM personal_subject WHERE subject = ?'
  );
  const insertPersonalSubject = database.prepare(
    'INSERT OR IGNORE INTO personal_subject(subject, auth_generation) VALUES (?, 1)'
  );
  const bumpPersonalGeneration = database.prepare(
    'UPDATE personal_subject SET auth_generation = auth_generation + 1 WHERE subject = ?'
  );
  const insertPersonalHandle = database.prepare(
    'INSERT INTO personal_view_handle(handle_id, subject, auth_generation) VALUES (?, ?, ?)'
  );
  const selectPersonalHandle = database.prepare(
    'SELECT subject, auth_generation AS authGeneration, revoked FROM personal_view_handle WHERE handle_id = ?'
  );
  const revokePersonalHandles = database.prepare(
    'UPDATE personal_view_handle SET revoked = 1 WHERE subject = ? AND revoked = 0'
  );
  const purgeRevokedPersonalHandles = database.prepare(
    'DELETE FROM personal_view_handle WHERE revoked = 1'
  );
  const purgeOldGenerationPersonalHandles = database.prepare(
    'DELETE FROM personal_view_handle WHERE NOT EXISTS (' +
    'SELECT 1 FROM personal_subject ps WHERE ps.subject = personal_view_handle.subject ' +
    'AND ps.auth_generation = personal_view_handle.auth_generation)'
  );
  const purgeUngrantedPersonalHandles = database.prepare(
    'DELETE FROM personal_view_handle WHERE NOT EXISTS (' +
    'SELECT 1 FROM grant g WHERE g.subject = personal_view_handle.subject AND g.requirementId = ?)'
  );
  const countActivePersonalHandles = database.prepare(
    'SELECT count(*) AS active FROM personal_view_handle ' +
    'WHERE subject = ? AND auth_generation = ? AND revoked = 0'
  );
  const evictOldestActivePersonalHandles = database.prepare(
    'DELETE FROM personal_view_handle WHERE rowid IN (' +
    'SELECT rowid FROM personal_view_handle WHERE subject = ? AND auth_generation = ? AND revoked = 0 ' +
    'ORDER BY rowid ASC LIMIT ?)'
  );
  const insertGrantRow = database.prepare(
    'INSERT OR IGNORE INTO grant(subject, requirementId) VALUES (?, ?)'
  );
  const selectPersonalEvents = database.prepare(
    'SELECT e.seq AS seq, e.prior AS prior, e.next AS next, t.occurred_at AS occurredAt ' +
    'FROM event e LEFT JOIN reschedule_time t ON t.seq = e.seq ' +
    'WHERE e.seq IN (SELECT seq FROM evidence WHERE item = ?) ORDER BY e.seq'
  );
  const selectPersonalSeen = database.prepare(
    'SELECT subject, requirement_id AS requirementId, observation_id AS observationId, ' +
    'evidence_version AS evidenceVersion, seen_at AS seenAt, command, token AS receiptId, ' +
    'receipt_digest AS digest, auth_generation AS authGeneration ' +
    'FROM personal_seen WHERE subject = ? AND auth_generation = ? AND requirement_id = ?'
  );
  const selectPersonalSeenOne = database.prepare(
    'SELECT subject, requirement_id AS requirementId, observation_id AS observationId, ' +
    'evidence_version AS evidenceVersion, seen_at AS seenAt, command, token AS receiptId, ' +
    'receipt_digest AS digest, auth_generation AS authGeneration ' +
    'FROM personal_seen WHERE subject = ? AND auth_generation = ? AND requirement_id = ? ' +
    'AND observation_id = ? AND evidence_version = ?'
  );
  const insertPersonalSeen = database.prepare(
    'INSERT INTO personal_seen(subject, auth_generation, requirement_id, observation_id, ' +
    'evidence_version, seen_at, command, token, receipt_digest) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const selectPersonalReceipt = database.prepare(
    'SELECT receipt_id AS receiptId, command, digest, subject, requirement_id AS requirementId, ' +
    'observation_id AS observationId, evidence_version AS evidenceVersion, ' +
    'auth_generation AS authGeneration, seen_at AS seenAt ' +
    'FROM personal_seen_receipt WHERE subject = ? AND command = ?'
  );
  const insertPersonalReceipt = database.prepare(
    'INSERT INTO personal_seen_receipt(subject, command, digest, receipt_id, requirement_id, ' +
    'observation_id, evidence_version, auth_generation, seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const selectPersonalReceiptById = database.prepare(
    'SELECT receipt_id AS receiptId, command, digest, subject, requirement_id AS requirementId, ' +
    'observation_id AS observationId, evidence_version AS evidenceVersion, ' +
    'auth_generation AS authGeneration, seen_at AS seenAt ' +
    'FROM personal_seen_receipt WHERE receipt_id = ?'
  );
  const selectPersonalAlias = database.prepare(
    'SELECT subject, command, digest, requirement_id AS requirementId, observation_id AS observationId, ' +
    'evidence_version AS evidenceVersion, auth_generation AS authGeneration, seen_at AS seenAt, ' +
    'original_receipt_id AS originalReceiptId ' +
    'FROM personal_seen_command_alias WHERE subject = ? AND command = ?'
  );
  const insertPersonalAlias = database.prepare(
    'INSERT INTO personal_seen_command_alias(subject, command, digest, requirement_id, observation_id, ' +
    'evidence_version, auth_generation, seen_at, original_receipt_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const selectRecoveryRow = database.prepare('SELECT * FROM recovery_state WHERE id = 1');
  const upsertRecoveryRow = database.prepare(
    'INSERT INTO recovery_state(id, status, incarnation, continuity, delivery, reconfirmations_json, gate_json, updated_at) ' +
    "VALUES (1, ?, ?, ?, 'closed', ?, ?, ?) ON CONFLICT(id) DO UPDATE SET status = excluded.status, " +
    'incarnation = excluded.incarnation, continuity = excluded.continuity, delivery = excluded.delivery, ' +
    'reconfirmations_json = excluded.reconfirmations_json, gate_json = excluded.gate_json, updated_at = excluded.updated_at'
  );
  const updateRecoveryAuthorizationRow = database.prepare(
    'UPDATE recovery_state SET reconfirmations_json = ?, gate_json = ? WHERE id = 1'
  );
  const downgradeRecoveryRow = database.prepare(
    "UPDATE recovery_state SET status = 'blocked', continuity = 'unknown', reconfirmations_json = '[]', gate_json = ? WHERE id = 1"
  );
  const selectRecoveryMarker = database.prepare('SELECT 1 AS present FROM recovery_state LIMIT 1');
  const selectExistingGrantSubjects = database.prepare('SELECT subject FROM grant WHERE requirementId = ? ORDER BY subject');
  const revokeAllPersonalHandles = database.prepare('UPDATE personal_view_handle SET revoked = 1 WHERE revoked = 0');

  // Reclaim only personal view-handle rows that can never be accepted again:
  // revoked handles, handles from a superseded authorization generation, and
  // handles of subjects with no current R-101 grant. Personal seen/receipt/
  // alias history and canonical facts/events/grants are never touched here.
  function purgePersonalHandles(): void {
    purgeRevokedPersonalHandles.run();
    purgeOldGenerationPersonalHandles.run();
    purgeUngrantedPersonalHandles.run(requirementId);
  }

  // Keep at most `keepAtMost` active handles for this subject/generation by
  // evicting the oldest rowids. Called inside the readPersonal write
  // transaction before inserting the new handle.
  function trimActivePersonalHandles(subject: string, generation: number, keepAtMost: number): void {
    const row = countActivePersonalHandles.get(subject, generation) as Row | undefined;
    const active = Number(row?.active ?? 0);
    if (!Number.isSafeInteger(active) || active < 0) throw new Error('Invalid personal handle count');
    if (active > keepAtMost) {
      evictOldestActivePersonalHandles.run(subject, generation, active - keepAtMost);
    }
  }

  function isRecoveryStatus(value: unknown): value is R101RecoveryStatus {
    return value === 'blocked' || value === 'fresh-baseline-only';
  }
  function isRecoveryContinuity(value: unknown): value is R101RecoveryContinuity {
    return value === 'verified' || value === 'unknown' || value === 'broken';
  }
  function parseRecoveryRow(row: Row): R101RecoveryState | null {
    try {
      if (!isRecoveryStatus(row.status) || !isRecoveryContinuity(row.continuity) ||
          row.delivery !== 'closed' || !Number.isSafeInteger(Number(row.incarnation)) ||
          Number(row.incarnation) < 1 || typeof row.gate_json !== 'string' ||
          typeof row.updated_at !== 'string' || row.updated_at.length === 0) return null;
      const raw = JSON.parse(String(row.reconfirmations_json));
      if (!Array.isArray(raw)) return null;
      const reconfirmations: R101RecoveryReconfirmation[] = [];
      for (const entry of raw) {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
        const subject = (entry as { subject?: unknown }).subject;
        const scope = (entry as { scope?: unknown }).scope;
        if (typeof subject !== 'string' || subject.trim().length === 0 ||
            typeof scope !== 'string' || scope.trim().length === 0) return null;
        reconfirmations.push(Object.freeze({ subject, scope }));
      }
      if (!isRecoveryStatus(row.status)) return null;
      return Object.freeze({
        status: row.status,
        incarnation: Number(row.incarnation),
        continuity: row.continuity as R101RecoveryContinuity,
        delivery: 'closed' as const,
        reconfirmations: Object.freeze(reconfirmations),
        gateJson: row.gate_json,
        updatedAt: row.updated_at
      });
    } catch {
      return null;
    }
  }
  function recoveryState(): R101RecoveryState | null {
    if (closed) return null;
    const row = selectRecoveryRow.get() as Row | undefined;
    return row ? parseRecoveryRow(row) : null;
  }
  function hasRecoveryMarker(): boolean {
    if (closed) return true;
    try {
      return selectRecoveryMarker.get() !== undefined;
    } catch {
      return true;
    }
  }
  function probeRecoveryWriteLock(): boolean {
    if (closed) return false;
    try {
      database.exec('BEGIN IMMEDIATE');
      database.exec('ROLLBACK');
      return true;
    } catch {
      try { if (database.isTransaction) database.exec('ROLLBACK'); } catch { /* preserve probe failure */ }
      return false;
    }
  }

  // Recovery-aware admission (#71 follow-up): persist the gate decision and rotate
  // authorization generations/revoke every old personal handle in one SQLite
  // transaction. Only currently reconfirmed subject/scope entries get an R-101
  // grant; backup-resident grants are never inherited.
  function commitRecoveryDecision(decision: R101RecoveryDecision): R101RecoveryDecisionResult {
    if (closed) return { status: 'unavailable' };
    if (!decision || typeof decision !== 'object' || !isRecoveryStatus(decision.status) ||
        !isRecoveryContinuity(decision.continuity) || typeof decision.gateJson !== 'string' ||
        typeof decision.updatedAt !== 'string' || decision.updatedAt.trim().length === 0 ||
        !Array.isArray(decision.reconfirmations)) return { status: 'invalid' };
    const canonical: R101RecoveryReconfirmation[] = [];
    const seen = new Set<string>();
    for (const entry of decision.reconfirmations) {
      if (!entry || typeof entry !== 'object' || !isNonEmptyString(entry.subject) || !isNonEmptyString(entry.scope)) {
        return { status: 'invalid' };
      }
      const subject = entry.subject;
      const scope = entry.scope;
      const key = subject + '\u0000' + scope;
      if (!seen.has(key)) {
        seen.add(key);
        canonical.push(Object.freeze({ subject, scope }));
      }
    }
    canonical.sort((left, right) => left.subject.localeCompare(right.subject) || left.scope.localeCompare(right.scope));
    database.exec('BEGIN IMMEDIATE');
    try {
      const previous = selectRecoveryRow.get() as Row | undefined;
      const nextIncarnation = (previous ? Number(previous.incarnation) : 0) + 1;
      const existingGrants = (selectExistingGrantSubjects.all(requirementId) as Row[]).map(row => String(row.subject));
      for (const subject of existingGrants) {
        const removed = deleteGrants.run(subject);
        if (Number(removed.changes) > 0) {
          bumpContextRevision.run(writerId);
          insertPersonalSubject.run(subject);
          bumpPersonalGeneration.run(subject);
          revokePersonalHandles.run(subject);
        }
      }
      // Every pre-recovery personal handle is revoked; fresh handles are only
      // issued by readPersonal after this transaction commits.
      revokeAllPersonalHandles.run();
      purgePersonalHandles();
      const wanted = canonical.filter(entry => entry.scope === requirementId).map(entry => entry.subject);
      for (const subject of wanted) {
        if (selectAuthorization.get(subject, requirementId)) continue;
        const subjectRow = selectPersonalGeneration.get(subject) as Row | undefined;
        if (!subjectRow) insertPersonalSubject.run(subject);
        else bumpPersonalGeneration.run(subject);
        insertGrantRow.run(subject, requirementId);
        bumpContextRevision.run(writerId);
      }
      const state: R101RecoveryState = Object.freeze({
        status: decision.status,
        incarnation: Number.isSafeInteger(nextIncarnation) && nextIncarnation >= 1 ? nextIncarnation : 1,
        continuity: decision.continuity,
        delivery: 'closed' as const,
        reconfirmations: Object.freeze(canonical),
        gateJson: decision.gateJson,
        updatedAt: decision.updatedAt
      });
      upsertRecoveryRow.run(
        state.status, state.incarnation, state.continuity,
        JSON.stringify(state.reconfirmations), state.gateJson, state.updatedAt
      );
      database.exec('COMMIT');
      return { status: 'ok' as const, state };
    } catch (error) {
      rollback(database);
      throw error;
    }
  }

  // Explicit revocation inside a fresh recovery incarnation withdraws the
  // subject/scope from persisted reconfirmations so state()/restart cannot
  // present it as currently authorized; a later explicit admit(input) is
  // required to open it again. gate_json keeps the admission-time decision
  // with reconfirmedBaselines narrowed for audit consistency.
  function withdrawRecoveryScope(subject: string, scope: string): R101RecoveryState | null {
    if (closed || !isNonEmptyString(subject) || !isNonEmptyString(scope)) return null;
    database.exec('BEGIN IMMEDIATE');
    try {
      const row = selectRecoveryRow.get() as Row | undefined;
      const currentState = row ? parseRecoveryRow(row) : null;
      if (!currentState || currentState.status !== 'fresh-baseline-only') {
        database.exec('COMMIT');
        return null;
      }
      const remaining = currentState.reconfirmations.filter(entry =>
        !(entry.subject === subject && entry.scope === scope));
      let gateJson = currentState.gateJson;
      try {
        const gate = JSON.parse(gateJson) as { reconfirmedBaselines?: unknown };
        if (gate && typeof gate === 'object' && Array.isArray(gate.reconfirmedBaselines)) {
          gate.reconfirmedBaselines = gate.reconfirmedBaselines.filter((entry: unknown) => {
            if (!entry || typeof entry !== 'object') return true;
            const candidate = entry as { subject?: unknown; scope?: unknown };
            return !(candidate.subject === subject && candidate.scope === scope);
          });
          gateJson = JSON.stringify(gate);
        }
      } catch { /* Keep the original audit gate JSON if it is not parseable. */ }
      if (remaining.length === 0) {
        // O1: never persist fresh-baseline-only with zero reconfirmations.
        let downgradedGate = gateJson;
        try {
          const gate = JSON.parse(gateJson) as Record<string, unknown>;
          if (gate && typeof gate === 'object') {
            gate.decision = 'blocked';
            gate.recoveryClaim = 'unverified';
            gate.continuity = 'unknown';
            gate.admission = 'closed';
            gate.delivery = 'closed';
            gate.realtime = false;
            gate.reconfirmedBaselines = [];
            gate.reasons = [{
              code: 'all-reconfirmations-withdrawn',
              detail: 'explicit revocation removed every reconfirmed subject/scope; admission downgraded to blocked'
            }];
            downgradedGate = JSON.stringify(gate);
          }
        } catch { /* fall back to the already narrowed audit JSON */ }
        downgradeRecoveryRow.run(downgradedGate);
        database.exec('COMMIT');
        return Object.freeze({
          ...currentState,
          status: 'blocked' as const,
          continuity: 'unknown' as const,
          delivery: 'closed' as const,
          reconfirmations: Object.freeze([]),
          gateJson: downgradedGate
        });
      }
      updateRecoveryAuthorizationRow.run(JSON.stringify(remaining), gateJson);
      database.exec('COMMIT');
      return Object.freeze({
        ...currentState,
        reconfirmations: Object.freeze(remaining),
        gateJson
      });
    } catch (error) {
      rollback(database);
      throw error;
    }
  }

  function receiptView(row: Row): SeenReceiptView {
    return Object.freeze({
      receiptId: String(row.receiptId),
      command: String(row.command),
      digest: String(row.digest),
      subject: String(row.subject),
      requirementId: String(row.requirementId),
      observationId: String(row.observationId),
      evidenceVersion: String(row.evidenceVersion),
      authGeneration: Number(row.authGeneration),
      seenAt: String(row.seenAt)
    });
  }

  type ObservedEvent = Readonly<{
    eventId: string;
    evidenceVersion: string;
    prior: string;
    next: string;
    occurredAt?: string;
  }>;

  function observedEvents(): ObservedEvent[] {
    return (selectPersonalEvents.all(requirementId) as Row[]).map(row => {
      const eventId = rescheduleEventId(Number(row.seq));
      const prior = String(row.prior);
      const next = String(row.next);
      const occurredAt = row.occurredAt === null || row.occurredAt === undefined
        ? undefined : String(row.occurredAt);
      return {
        eventId,
        evidenceVersion: rescheduleEvidenceVersion(eventId, prior, next, occurredAt),
        prior,
        next,
        ...(occurredAt === undefined ? {} : { occurredAt })
      };
    });
  }

  function reschedule(command: R101RescheduleCommand): R101RescheduleResult {
    if (command.requirementId !== requirementId) return { status: 'unavailable' };
    const basisCheck = validateOccurrenceBasis(command.basis);
    if (basisCheck.status !== 'ok') return { status: 'invalid' };
    const basis = basisCheck.basis;
    if (!isNonEmptyString(command.command) || !isNonEmptyString(command.digest) ||
        !isNonEmptyString(command.subject) || !isDate(command.date) || !isEpoch(command.expectedEpoch) ||
        (command.occurredAt !== undefined && !isOccurrenceInstant(command.occurredAt)) ||
        (command.sourceRevision !== undefined && (
          typeof command.sourceRevision !== 'number' || !Number.isSafeInteger(command.sourceRevision) ||
          command.sourceRevision < 0))) {
      return { status: 'invalid' };
    }
    const { subject, expectedEpoch, date } = command;

    database.exec('BEGIN IMMEDIATE');
    try {
      // Current authorization and fence are checked before any receipt lookup,
      // so a revoked subject cannot rediscover an old outcome.
      if (!selectAuthorization.get(subject, requirementId)) {
        database.exec('ROLLBACK');
        return { status: 'unavailable' };
      }
      const writer = selectWriter.get(writerId) as Row | undefined;
      if (!writer || Number(writer.epoch) !== expectedEpoch) {
        database.exec('ROLLBACK');
        return { status: 'stale-epoch' };
      }

      const prior = selectReceipt.get(command.command) as Row | undefined;
      if (prior) {
        const storedTime = selectRescheduleTime.get(Number(prior.seq)) as Row | undefined;
        const storedOccurredAt = storedTime ? String(storedTime.occurredAt) : undefined;
        const storedBasisRow = selectRescheduleBasis.get(Number(prior.seq)) as Row | undefined;
        const storedBasis: R101OccurrenceBasis | undefined = storedBasisRow
          ? {
              id: String(storedBasisRow.id),
              label: String(storedBasisRow.label),
              ...(storedBasisRow.observedAt === null || storedBasisRow.observedAt === undefined
                ? {} : { observedAt: String(storedBasisRow.observedAt) }),
              ...(storedBasisRow.source === null || storedBasisRow.source === undefined
                ? {} : { source: String(storedBasisRow.source) }),
              ...(storedBasisRow.version === null || storedBasisRow.version === undefined
                ? {} : { version: Number(storedBasisRow.version) })
            }
          : undefined;
        database.exec('COMMIT');
        // Replaying the same command/digest with a different occurrence
        // instant is a conflict, not a silent no-op that hides the mismatch.
        return prior.digest === command.digest && prior.date === command.date &&
          storedOccurredAt === command.occurredAt && basisText(storedBasis) === basisText(basis)
          ? {
              status: 'ok',
              command: command.command,
              digest: command.digest,
              token: String(prior.token),
              replayed: true
            }
          : { status: 'conflict' };
      }

      // Upgraded pre-watermark databases with reschedule history must establish
      // a trusted fresh baseline; no non-replay sourced observation (not even a
      // higher revision) may write or resolve the marker. Receipt replay above
      // remains exact/idempotent, and legacy/direct unsourced paths below are
      // intentionally unaffected.
      if (command.sourceRevision !== undefined) {
        const baseline = selectSourceBaselineRequired.get(requirementId) as Row | undefined;
        if (baseline !== undefined) {
          database.exec('ROLLBACK');
          return { status: 'baseline-required' };
        }
      }

      const fact = selectFact.get(requirementId) as Row | undefined;
      if (!fact) {
        database.exec('ROLLBACK');
        return { status: 'unavailable' };
      }
      // Sourced provenance fence: an already committed observation is handled
      // above as an exact receipt replay even when newer revisions exist. Any
      // other sourced observation must be strictly newer than the durable high
      // water mark; equal/older revisions fail closed with zero side effects.
      if (command.sourceRevision !== undefined) {
        const high = selectSourceWatermark.get(requirementId) as Row | undefined;
        if (high !== undefined && command.sourceRevision <= Number(high.revision)) {
          database.exec('ROLLBACK');
          return { status: 'stale' };
        }
      }
      const current = String(fact.current);
      if (current === date) {
        database.exec('ROLLBACK');
        return { status: 'invalid' };
      }

      // Reschedules and read units share the same applied revision as deltas.
      const state = selectDeltaState.get(writerId) as Row | undefined;
      const revision = state ? Number(state.revision) : Number.NaN;
      if (!Number.isSafeInteger(revision) || revision < 0 || revision >= Number.MAX_SAFE_INTEGER) {
        database.exec('ROLLBACK');
        return { status: 'conflict' };
      }

      const sequence = Number((selectNextSequence.get() as Row).seq);
      const changed = updateFact.run(date, requirementId, current);
      if (Number(changed.changes) !== 1) {
        database.exec('ROLLBACK');
        return { status: 'conflict' };
      }
      insertEvidence.run(sequence, requirementId, new TextEncoder().encode(current + '->' + date));
      insertEvent.run(sequence, current, date);
      if (command.occurredAt !== undefined) {
        insertRescheduleTime.run(sequence, command.occurredAt);
      }
      if (basis !== undefined) {
        insertRescheduleBasis.run(
          sequence, basis.id, basis.label,
          basis.observedAt ?? null, basis.source ?? null, basis.version ?? null
        );
      }
      if (command.sourceRevision !== undefined) {
        upsertSourceWatermark.run(requirementId, command.sourceRevision, sequence);
      }
      updateCheckpoint.run(sequence, 'complete', writerId);
      const token = globalThis.crypto.randomUUID();
      insertReceipt.run(command.command, command.digest, token, sequence, date);
      insertJournal.run(sequence, requirementId);
      const advanced = updateDeltaState.run(revision + 1, writerId, revision);
      if (Number(advanced.changes) !== 1) {
        database.exec('ROLLBACK');
        return { status: 'conflict' };
      }
      database.exec('COMMIT');
      return {
        status: 'ok',
        command: command.command,
        digest: command.digest,
        token,
        replayed: false
      };
    } catch (error) {
      rollback(database);
      throw error;
    }
  }

  return {
    read(request: Readonly<{ subject: string; requirementId: string }>): R101ReadResult {
      if (!isNonEmptyString(request.subject) || request.requirementId !== requirementId) {
        return { status: 'unavailable' };
      }
      // One read transaction keeps authorization, fact, checkpoint and
      // occurrences on the same committed snapshot.
      database.exec('BEGIN');
      try {
        // Unauthorized and nonexistent requirements intentionally share one result.
        const allowed = selectAuthorization.get(request.subject, requirementId);
        const fact = selectFact.get(requirementId) as Row | undefined;
        let result: R101ReadResult;
        if (!allowed || !fact) {
          result = { status: 'unavailable' };
        } else {
          const checkpoint = selectCheckpoint.get(writerId) as Row | undefined;
          const coverage = checkpoint?.coverage === 'complete' ? 'complete' : 'unknown';
          const occurrences = (selectOccurrences.all(requirementId) as Row[]).map(row => ({
            prior: String(row.prior),
            next: String(row.next)
          }));
          result = {
            original: String(fact.original),
            current: String(fact.current),
            occurrences,
            coverage
          };
        }
        database.exec('COMMIT');
        return result;
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    applyReschedule: reschedule,

    // Additive authorized read for the Workbench timeline projection (#68).
    // Only committed reschedule occurrences are returned; applied read-units
    // and deltas are separate M3 paths and do not invent occurrence times.
    readTimelineSchedule(request: Readonly<{ subject: string; requirementId: string }>): R101TimelineSchedule {
      if (closed || !isNonEmptyString(request?.subject) || request.requirementId !== requirementId) {
        return { status: 'unavailable' };
      }
      database.exec('BEGIN');
      try {
        const allowed = selectAuthorization.get(request.subject, requirementId);
        const fact = selectFact.get(requirementId) as Row | undefined;
        let result: R101TimelineSchedule;
        if (!allowed || !fact) {
          result = { status: 'unavailable' };
        } else {
          const checkpoint = selectCheckpoint.get(writerId) as Row | undefined;
          const coverage = checkpoint?.coverage === 'complete' ? 'complete' : 'unknown';
          const changes = (selectTimelineChanges.all(requirementId) as Row[]).map(row => ({
            prior: String(row.prior),
            next: String(row.next),
            ...(row.occurredAt === null || row.occurredAt === undefined
              ? {}
              : { occurredAt: String(row.occurredAt) }),
            ...(row.basisId === null || row.basisId === undefined
              ? {}
              : {
                  basis: {
                    id: String(row.basisId),
                    label: String(row.basisLabel),
                    ...(row.basisObservedAt === null || row.basisObservedAt === undefined
                      ? {} : { observedAt: String(row.basisObservedAt) }),
                    ...(row.basisSource === null || row.basisSource === undefined
                      ? {} : { source: String(row.basisSource) }),
                    ...(row.basisVersion === null || row.basisVersion === undefined
                      ? {} : { version: Number(row.basisVersion) })
                  }
                })
          }));
          result = {
            status: 'ok',
            original: String(fact.original),
            current: String(fact.current),
            coverage,
            changes
          };
        }
        database.exec('COMMIT');
        return result;
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    applyReadUnit(command: R101ReadUnitCommand): R101ReadUnitResult {
      if (command.requirementId !== requirementId) return { status: 'unavailable' };
      if (!isNonEmptyString(command.command) || !isNonEmptyString(command.digest) ||
          !isNonEmptyString(command.subject) || !isEpoch(command.expectedEpoch)) {
        return { status: 'invalid' };
      }
      // Authorization is decided before the payload is interpreted, so an
      // unauthorized caller learns nothing about read-unit validity. The
      // commit path re-checks it inside the write transaction.
      if (!selectAuthorization.get(command.subject, requirementId)) {
        return { status: 'unavailable' };
      }
      const validated = validateReadUnit(command.readUnit, requirementId);
      if (validated.status !== 'ok') return { status: validated.status };
      return reschedule({
        command: command.command,
        digest: command.digest,
        expectedEpoch: command.expectedEpoch,
        subject: command.subject,
        requirementId: command.requirementId,
        date: validated.date,
        ...(validated.occurredAt === undefined ? {} : { occurredAt: validated.occurredAt }),
        ...(validated.basis === undefined ? {} : { basis: validated.basis }),
        ...(validated.sourceRevision === undefined ? {} : { sourceRevision: validated.sourceRevision })
      });
    },

    applyDelta(command: R101ApplyDeltaCommand): R101ApplyDeltaResult {
      if (closed) return { status: 'unavailable' };
      if (!command || !isNonEmptyString(command.subject)) return { status: 'invalid' };
      if (!isNonEmptyString(command.command) || !isNonEmptyString(command.digest) ||
          !isEpoch(command.expectedEpoch)) {
        return { status: 'invalid' };
      }
      const { subject, expectedEpoch } = command;

      database.exec('BEGIN IMMEDIATE');
      try {
        // Authorization is decided before the delta payload is interpreted.
        if (!selectAuthorization.get(subject, requirementId)) {
          database.exec('ROLLBACK');
          return { status: 'unavailable' };
        }
        const writer = selectWriter.get(writerId) as Row | undefined;
        if (!writer || Number(writer.epoch) !== expectedEpoch) {
          database.exec('ROLLBACK');
          return { status: 'stale-epoch' };
        }

        const validated = validateDelta(command.delta);
        if (validated.status !== 'ok') {
          database.exec('ROLLBACK');
          return { status: 'invalid' };
        }
        const delta = command.delta;

        // Exact replay is decided before the revision check so an already
        // committed command remains idempotent after later revisions.
        const prior = selectReceipt.get(command.command) as Row | undefined;
        if (prior) {
          const evidence = selectEvidencePayload.get(Number(prior.seq)) as Row | undefined;
          const priorPayload = evidence?.payload instanceof Uint8Array
            ? new TextDecoder().decode(evidence.payload)
            : undefined;
          database.exec('COMMIT');
          return prior.digest === command.digest &&
            prior.date === delta.plannedDate &&
            priorPayload === validated.payload
            ? {
                status: 'ok',
                command: command.command,
                digest: command.digest,
                token: String(prior.token),
                replayed: true
              }
            : { status: 'conflict' };
        }

        const state = selectDeltaState.get(writerId) as Row | undefined;
        if (!state || Number(state.revision) !== delta.baseRevision) {
          database.exec('ROLLBACK');
          return { status: 'stale' };
        }

        const fact = selectFact.get(requirementId) as Row | undefined;
        if (!fact) {
          database.exec('ROLLBACK');
          return { status: 'unavailable' };
        }
        const current = String(fact.current);
        if (current === delta.plannedDate) {
          database.exec('ROLLBACK');
          return { status: 'invalid' };
        }

        const sequence = Number((selectNextSequence.get() as Row).seq);
        const changed = updateFact.run(delta.plannedDate, requirementId, current);
        if (Number(changed.changes) !== 1) {
          database.exec('ROLLBACK');
          return { status: 'conflict' };
        }
        insertEvidence.run(sequence, requirementId, new TextEncoder().encode(validated.payload));
        insertEvent.run(sequence, current, delta.plannedDate);
        updateCheckpoint.run(sequence, 'complete', writerId);
        const token = globalThis.crypto.randomUUID();
        insertReceipt.run(command.command, command.digest, token, sequence, delta.plannedDate);
        insertJournal.run(sequence, requirementId);
        const advanced = updateDeltaState.run(delta.nextRevision, writerId, delta.baseRevision);
        if (Number(advanced.changes) !== 1) {
          database.exec('ROLLBACK');
          return { status: 'conflict' };
        }
        database.exec('COMMIT');
        return {
          status: 'ok',
          command: command.command,
          digest: command.digest,
          token,
          replayed: false
        };
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    deltaState(request: R101DeltaStateCommand): R101DeltaStateResult {
      if (closed) return { status: 'unavailable' };
      if (!request || !isNonEmptyString(request.subject)) return { status: 'unavailable' };
      database.exec('BEGIN');
      try {
        if (!selectAuthorization.get(request.subject, requirementId)) {
          database.exec('ROLLBACK');
          return { status: 'unavailable' };
        }
        const state = selectDeltaState.get(writerId) as Row | undefined;
        database.exec('COMMIT');
        return state
          ? { status: 'ok', revision: Number(state.revision) }
          : { status: 'unavailable' };
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    capture(request: R101CaptureCommand): R101CaptureResult {
      if (closed) return { status: 'unavailable' };
      if (!request || !isNonEmptyString(request.subject)) return { status: 'unavailable' };
      database.exec('BEGIN IMMEDIATE');
      try {
        if (!selectAuthorization.get(request.subject, requirementId)) {
          database.exec('ROLLBACK');
          return { status: 'unavailable' };
        }
        const latest = selectLatestJournal.get() as Row | undefined;
        database.exec('COMMIT');
        return latest
          ? { status: 'ok', seq: Number(latest.seq), target: String(latest.dirty) }
          : { status: 'empty' };
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    applyEvaluation(command: R101EvaluationCommand): R101EvaluationResult {
      if (closed) return { status: 'unavailable' };
      if (!command || !isNonEmptyString(command.subject)) return { status: 'invalid' };
      database.exec('BEGIN IMMEDIATE');
      try {
        // Authorization is decided before the payload is interpreted.
        if (!selectAuthorization.get(command.subject, requirementId)) {
          database.exec('ROLLBACK');
          return { status: 'unavailable' };
        }
        const capture = command.capture;
        if (!capture || typeof capture !== 'object' ||
            !Number.isSafeInteger(capture.seq) || capture.seq < 1 ||
            !isNonEmptyString(capture.target)) {
          database.exec('ROLLBACK');
          return { status: 'invalid' };
        }
        const value = normalizeValue(command.value);
        if (value === undefined) {
          database.exec('ROLLBACK');
          return { status: 'invalid' };
        }
        const latest = selectLatestJournal.get() as Row | undefined;
        if (!latest || Number(latest.seq) !== capture.seq || String(latest.dirty) !== capture.target) {
          database.exec('ROLLBACK');
          return { status: 'stale' };
        }
        const prior = selectCapture.get(capture.seq, capture.target) as Row | undefined;
        if (prior) {
          database.exec('COMMIT');
          return String(prior.value) === value
            ? { status: 'ok', seq: capture.seq, target: capture.target, replayed: true }
            : { status: 'conflict' };
        }
        insertCapture.run(capture.seq, capture.target, value);
        database.exec('COMMIT');
        return { status: 'ok', seq: capture.seq, target: capture.target, replayed: false };
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    contextReadable(subject: string, requestedRequirementId: string) {
      return requestedRequirementId === requirementId && !!selectAuthorization.get(subject, requirementId);
    },

    // Additive read-only durable head for snapshot catch-up. It reads only
    // existing M2 tables inside one short read transaction and never mutates
    // tables, grants, revisions, or journal rows.
    snapshotHead(): Readonly<{ status: 'ok'; head: string }> | Readonly<{ status: 'unavailable' }> {
      if (closed) return { status: 'unavailable' };
      try {
        database.exec('BEGIN');
        try {
          const delta = selectDeltaState.get(writerId) as Row | undefined;
          const context = selectContextState.get(writerId) as Row | undefined;
          const latest = selectLatestEventSequence.get() as Row | undefined;
          database.exec('COMMIT');
          const revision = delta ? Number(delta.revision) : Number.NaN;
          const contextRevision = context ? Number(context.revision) : Number.NaN;
          const sequence = latest ? Number(latest.seq) : Number.NaN;
          if (!Number.isSafeInteger(revision) || revision < 0 ||
              !Number.isSafeInteger(contextRevision) || contextRevision < 0 ||
              !Number.isSafeInteger(sequence) || sequence < 0) {
            return { status: 'unavailable' };
          }
          return {
            status: 'ok',
            head: 'r101:' + String(revision) + ':' + String(contextRevision) + ':' + String(sequence)
          };
        } catch (error) {
          rollback(database);
          throw error;
        }
      } catch {
        return { status: 'unavailable' };
      }
    },

    contextRevision() {
      const state = selectContextState.get(writerId) as Row | undefined;
      const revision = state ? Number(state.revision) : Number.NaN;
      return Number.isSafeInteger(revision) && revision >= 0 ? revision : 0;
    },

    // Additive personal observation projection (#70). Reading is an authorized,
    // side-effect-free observation of the caller's own personal record: it
    // issues an opaque view token for later explicit commands but never marks
    // an event seen and never touches facts, risk, due work or receipts.
    personalGeneration(subject: string): number | null {
      if (closed || !isNonEmptyString(subject)) return null;
      try {
        const row = selectPersonalGeneration.get(subject) as Row | undefined;
        const generation = Number(row?.authGeneration);
        return Number.isSafeInteger(generation) && generation >= 1 ? generation : null;
      } catch {
        return null;
      }
    },

    readPersonal(request: Readonly<{ subject: string; requirementId: string }>): R101PersonalObservationResult {
      if (closed) return { status: 'unavailable' };
      if (!request || typeof request.subject !== 'string' || request.requirementId !== requirementId) {
        return { status: 'invalid' };
      }
      const { subject } = request;
      if (!isNonEmptyString(subject)) return { status: 'invalid' };
      database.exec('BEGIN IMMEDIATE');
      try {
        if (!selectAuthorization.get(subject, requirementId)) {
          database.exec('ROLLBACK');
          return { status: 'unavailable' };
        }
        insertPersonalSubject.run(subject);
        const generationRow = selectPersonalGeneration.get(subject) as Row | undefined;
        const generation = Number(generationRow?.authGeneration);
        if (!Number.isSafeInteger(generation) || generation < 1) {
          database.exec('ROLLBACK');
          return { status: 'unavailable' };
        }
        // Natural cleanup transaction: remove handles that can no longer be
        // accepted, then keep room for exactly one new handle under the
        // per-subject active bound. Insert failure rolls the eviction back.
        purgePersonalHandles();
        trimActivePersonalHandles(subject, generation, PERSONAL_VIEW_HANDLE_LIMIT - 1);
        const viewToken = globalThis.crypto.randomUUID();
        insertPersonalHandle.run(viewToken, subject, generation);
        const seenRows = selectPersonalSeen.all(subject, generation, requirementId) as Row[];
        // Seen state is version-specific: a confirmation of an earlier
        // evidence version never marks a newly shown/changed version as seen.
        const seenByVersion = new Map(seenRows.map(row => [
          String(row.observationId) + '\u0000' + String(row.evidenceVersion), row
        ]));
        const events = observedEvents().map(event => {
          const seenRow = seenByVersion.get(event.eventId + '\u0000' + event.evidenceVersion);
          return Object.freeze({
            ...event,
            requirementId,
            seen: seenRow !== undefined,
            ...(seenRow === undefined ? {} : { seenAt: String(seenRow.seenAt) })
          });
        });
        database.exec('COMMIT');
        const seenCount = events.filter(event => event.seen).length;
        return Object.freeze({
          status: 'ok' as const,
          subject,
          requirementId,
          authGeneration: generation,
          viewToken,
          events: Object.freeze(events),
          seenCount,
          unseenCount: events.length - seenCount
        });
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    // Explicit user action only: confirms exactly one already-shown event at
    // its current evidence version for the caller's current authorization
    // generation. Same command+digest replays the durable receipt; mismatching
    // reuse is rejected; a late confirmation never consumes other events,
    // risk, due work or another subject's state.
    markSeen(command: MarkSeenCommand): MarkSeenResult {
      if (closed) return { status: 'unavailable' };
      if (!command || typeof command !== 'object') return { status: 'invalid' };
      const at = normalizeSeenInstant(command.at);
      if (!isNonEmptyString(command.subject) || !isNonEmptyString(command.command) ||
          !isNonEmptyString(command.digest) || !isNonEmptyString(command.handle) ||
          !isNonEmptyString(command.observationId) || !isNonEmptyString(command.evidenceVersion) ||
          typeof command.requirementId !== 'string' || at === undefined) {
        return { status: 'invalid' };
      }
      if (command.requirementId !== requirementId) return { status: 'unavailable' };
      const { subject, command: commandId, digest, handle, observationId, evidenceVersion } = command;
      database.exec('BEGIN IMMEDIATE');
      try {
        // Current authorization is checked before receipt/handle lookup, so a
        // revoked subject cannot rediscover an old outcome or confirmation.
        if (!selectAuthorization.get(subject, requirementId)) {
          database.exec('ROLLBACK');
          return { status: 'unavailable' };
        }
        insertPersonalSubject.run(subject);
        purgePersonalHandles();
        const generationRow = selectPersonalGeneration.get(subject) as Row | undefined;
        const generation = Number(generationRow?.authGeneration);
        const handleRow = selectPersonalHandle.get(handle) as Row | undefined;
        if (!Number.isSafeInteger(generation) || generation < 1 || !handleRow ||
            String(handleRow.subject) !== subject || Number(handleRow.revoked) !== 0 ||
            Number(handleRow.authGeneration) !== generation) {
          database.exec('ROLLBACK');
          return { status: 'stale-handle' };
        }

        const prior = selectPersonalReceipt.get(subject, commandId) as Row | undefined;
        if (prior) {
          const same = String(prior.digest) === digest &&
            String(prior.requirementId) === command.requirementId &&
            String(prior.observationId) === observationId &&
            String(prior.evidenceVersion) === evidenceVersion &&
            Number(prior.authGeneration) === generation &&
            String(prior.seenAt) === at;
          database.exec('COMMIT');
          return same
            ? {
                status: 'ok',
                command: commandId,
                digest,
                replayed: true,
                receipt: receiptView(prior)
              }
            : { status: 'conflict' };
        }

        // A command that previously returned already-seen is also a durable
        // processing result. Its exact request fingerprint is bound to
        // (subject, command); replay returns the original confirmation receipt
        // and any changed digest/payload/time is a conflict, never a new write.
        const alias = selectPersonalAlias.get(subject, commandId) as Row | undefined;
        if (alias) {
          const same = String(alias.digest) === digest &&
            String(alias.requirementId) === command.requirementId &&
            String(alias.observationId) === observationId &&
            String(alias.evidenceVersion) === evidenceVersion &&
            Number(alias.authGeneration) === generation &&
            String(alias.seenAt) === at;
          if (!same) {
            database.exec('COMMIT');
            return { status: 'conflict' };
          }
          const original = selectPersonalReceiptById.get(String(alias.originalReceiptId)) as Row | undefined;
          database.exec('COMMIT');
          return original
            ? { status: 'already-seen', receipt: receiptView(original) }
            : { status: 'unavailable' };
        }

        const event = observedEvents().find(item => item.eventId === observationId);
        if (!event) {
          database.exec('ROLLBACK');
          return { status: 'unavailable' };
        }
        if (event.evidenceVersion !== evidenceVersion) {
          database.exec('ROLLBACK');
          return { status: 'stale-version' };
        }

        // Only a confirmation of this exact event and this exact evidence
        // version counts as already-seen. A changed version requires a new
        // explicit confirmation and keeps the earlier version's record as
        // history; a stale version was rejected above.
        const existing = selectPersonalSeenOne.get(
          subject, generation, requirementId, observationId, evidenceVersion
        ) as Row | undefined;
        if (existing) {
          // A single-use confirmation is never duplicated: a different command
          // for an already confirmed exact event/version returns the original
          // receipt and records only this command's durable alias fingerprint.
          const original = selectPersonalReceipt.get(subject, String(existing.command)) as Row | undefined;
          if (!original) {
            database.exec('ROLLBACK');
            return { status: 'unavailable' };
          }
          insertPersonalAlias.run(
            subject, commandId, digest, requirementId, observationId, evidenceVersion, generation, at, String(original.receiptId)
          );
          database.exec('COMMIT');
          return { status: 'already-seen', receipt: receiptView(original) };
        }

        const token = globalThis.crypto.randomUUID();
        insertPersonalSeen.run(
          subject, generation, requirementId, observationId, evidenceVersion, at, commandId, token, digest
        );
        insertPersonalReceipt.run(
          subject, commandId, digest, token, requirementId, observationId, evidenceVersion, generation, at
        );
        database.exec('COMMIT');
        return {
          status: 'ok',
          command: commandId,
          digest,
          replayed: false,
          receipt: {
            receiptId: token,
            command: commandId,
            digest,
            subject,
            requirementId,
            observationId,
            evidenceVersion,
            authGeneration: generation,
            seenAt: at
          }
        };
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    seenReceipt(request: Readonly<{ subject: string; command: string }>): SeenReceiptLookupResult {
      if (closed) return { status: 'unavailable' };
      if (!request || !isNonEmptyString(request.subject) || !isNonEmptyString(request.command)) {
        return { status: 'unavailable' };
      }
      database.exec('BEGIN');
      try {
        if (!selectAuthorization.get(request.subject, requirementId)) {
          database.exec('COMMIT');
          return { status: 'unavailable' };
        }
        const row = selectPersonalReceipt.get(request.subject, request.command) as Row | undefined;
        let resolved = row;
        if (!resolved) {
          const alias = selectPersonalAlias.get(request.subject, request.command) as Row | undefined;
          if (alias) {
            resolved = selectPersonalReceiptById.get(String(alias.originalReceiptId)) as Row | undefined;
          }
        }
        database.exec('COMMIT');
        return resolved ? { status: 'ok', receipt: receiptView(resolved) } : { status: 'not-found' };
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    grant(subject: string): R101GrantResult {
      if (closed) return { status: 'unavailable' };
      if (!isNonEmptyString(subject)) return { status: 'invalid' };
      database.exec('BEGIN IMMEDIATE');
      try {
        const existing = selectAuthorization.get(subject, requirementId);
        const subjectRow = selectPersonalGeneration.get(subject) as Row | undefined;
        if (!subjectRow) {
          insertPersonalSubject.run(subject);
        } else if (!existing) {
          // A re-grant starts a fresh authorization generation: handles and
          // seen confirmations from the revoked generation never revive.
          bumpPersonalGeneration.run(subject);
        }
        if (!existing) {
          insertGrantRow.run(subject, requirementId);
          bumpContextRevision.run(writerId);
        }
        const generationRow = selectPersonalGeneration.get(subject) as Row | undefined;
        const authGeneration = Number(generationRow?.authGeneration);
        purgePersonalHandles();
        database.exec('COMMIT');
        return { status: 'ok', authGeneration };
      } catch (error) {
        rollback(database);
        throw error;
      }
    },

    contextVersion(requestedRequirementId: string) {
      if (closed || requestedRequirementId !== requirementId) {
        return { status: 'unavailable' as const };
      }
      const state = selectContextState.get(writerId) as Row | undefined;
      const version = state ? Number(state.version) : Number.NaN;
      return Number.isSafeInteger(version) && version >= 0
        ? { status: 'ok' as const, version }
        : { status: 'unavailable' as const };
    },

    contextSnapshot(requestedRequirementId: string) {
      if (closed || requestedRequirementId !== requirementId) {
        return { status: 'unavailable' as const };
      }
      const state = selectContextState.get(writerId) as Row | undefined;
      const version = state ? Number(state.version) : Number.NaN;
      if (!Number.isSafeInteger(version) || version < 0) return { status: 'unavailable' as const };
      const nodes = (selectContextNodes.all(requirementId) as Row[]).map(row => ({
        id: String(row.id),
        kind: String(row.kind),
        label: String(row.label),
        state: row.state === null || row.state === undefined ? undefined : String(row.state),
        plannedDate: row.plannedDate === null || row.plannedDate === undefined ? undefined : String(row.plannedDate)
      }));
      const edges = (selectContextEdges.all(requirementId) as Row[]).map(row => ({
        id: String(row.id),
        from: String(row.fromId),
        to: String(row.toId),
        relation: String(row.relation)
      }));
      const evidence = (selectContextEvidence.all(requirementId) as Row[]).map(row => ({
        id: String(row.id),
        nodeId: String(row.nodeId),
        label: String(row.label),
        observedAt: String(row.observedAt),
        source: String(row.source),
        version: Number(row.version)
      }));
      return { status: 'ok' as const, version, coverage: 'complete' as const, nodes, edges, evidence };
    },

    revoke(subject: string): R101RevokeResult {
      if (!isNonEmptyString(subject)) return { status: 'ok' };
      database.exec('BEGIN IMMEDIATE');
      try {
        const removed = deleteGrants.run(subject);
        if (Number(removed.changes) > 0) {
          bumpContextRevision.run(writerId);
          // Known revocation is an immediate personal stop: all issued view
          // tokens for the subject are permanently revoked and the
          // authorization generation advances in the same transaction.
          insertPersonalSubject.run(subject);
          bumpPersonalGeneration.run(subject);
          revokePersonalHandles.run(subject);
        }
        purgePersonalHandles();
        database.exec('COMMIT');
      } catch (error) {
        rollback(database);
        throw error;
      }
      return { status: 'ok' };
    },

    recoveryState,
    hasRecoveryMarker,
    probeRecoveryWriteLock,
    commitRecoveryDecision,
    withdrawRecoveryScope,

    close() {
      if (closed) return;
      closed = true;
      database.close();
    }
  };
}
