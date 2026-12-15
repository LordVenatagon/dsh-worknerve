// R-101 synthetic vertical store. The trusted owner keeps the only SQL handle;
// this module receives that handle and never imports a driver itself.

export type R101Occurrence = Readonly<{ prior: string; next: string }>;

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
}>;

export type R101TimelineSchedule = Readonly<{
  status: 'ok';
  original: string;
  current: string;
  coverage: 'complete' | 'unknown';
  changes: readonly Readonly<{ prior: string; next: string; occurredAt?: string }>[];
}> | Readonly<{ status: 'unavailable' }>;

export type R101RescheduleResult =
  | Readonly<{ status: 'ok'; command: string; digest: string; token: string; replayed: boolean }>
  | Readonly<{ status: 'unavailable' | 'stale-epoch' | 'conflict' | 'invalid' }>;

export type R101RevokeResult = Readonly<{ status: 'ok' }>;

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

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isEpoch(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function normalizeValue(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

type ReadUnitValidation =
  | Readonly<{ status: 'ok'; date: string }>
  | Readonly<{ status: 'incomplete' | 'invalid' | 'unavailable' }>;

function validateReadUnit(readUnit: unknown, expectedRequirementId: string): ReadUnitValidation {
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
  }
  return { status: 'ok', date: date as string };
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
  `);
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
  const selectRescheduleTime = database.prepare('SELECT occurred_at AS occurredAt FROM reschedule_time WHERE seq = ?');
  const selectTimelineChanges = database.prepare(
    'SELECT e.prior AS prior, e.next AS next, t.occurred_at AS occurredAt FROM event e ' +
    'LEFT JOIN reschedule_time t ON t.seq = e.seq WHERE e.seq IN (SELECT seq FROM evidence WHERE item = ?) ORDER BY e.seq'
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

  function reschedule(command: R101RescheduleCommand): R101RescheduleResult {
    if (command.requirementId !== requirementId) return { status: 'unavailable' };
    if (!isNonEmptyString(command.command) || !isNonEmptyString(command.digest) ||
        !isNonEmptyString(command.subject) || !isDate(command.date) || !isEpoch(command.expectedEpoch) ||
        (command.occurredAt !== undefined && !isOccurrenceInstant(command.occurredAt))) {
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
        database.exec('COMMIT');
        // Replaying the same command/digest with a different occurrence
        // instant is a conflict, not a silent no-op that hides the mismatch.
        return prior.digest === command.digest && prior.date === command.date &&
          storedOccurredAt === command.occurredAt
          ? {
              status: 'ok',
              command: command.command,
              digest: command.digest,
              token: String(prior.token),
              replayed: true
            }
          : { status: 'conflict' };
      }

      const fact = selectFact.get(requirementId) as Row | undefined;
      if (!fact) {
        database.exec('ROLLBACK');
        return { status: 'unavailable' };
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
              : { occurredAt: String(row.occurredAt) })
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
        date: validated.date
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
        if (Number(removed.changes) > 0) bumpContextRevision.run(writerId);
        database.exec('COMMIT');
      } catch (error) {
        rollback(database);
        throw error;
      }
      return { status: 'ok' };
    },

    close() {
      if (closed) return;
      closed = true;
      database.close();
    }
  };
}
