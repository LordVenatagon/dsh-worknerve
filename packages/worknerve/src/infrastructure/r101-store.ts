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
}>;

export type R101RescheduleResult =
  | Readonly<{ status: 'ok'; command: string; digest: string; token: string; replayed: boolean }>
  | Readonly<{ status: 'unavailable' | 'stale-epoch' | 'conflict' | 'invalid' }>;

export type R101RevokeResult = Readonly<{ status: 'ok' }>;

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

type Row = Readonly<Record<string, unknown>>;

function isDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00.000Z');
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isEpoch(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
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
    CREATE TABLE IF NOT EXISTS writer (
      id TEXT PRIMARY KEY,
      epoch INTEGER NOT NULL CHECK (epoch > 0)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS grant (
      subject TEXT NOT NULL,
      requirementId TEXT NOT NULL,
      PRIMARY KEY (subject, requirementId)
    ) STRICT;
  `);
  if (!initialized) {
    database.exec('BEGIN IMMEDIATE');
    try {
      database.prepare('INSERT INTO fact(id, original, current) VALUES (?, ?, ?)')
        .run(requirementId, initialDate, initialDate);
      database.prepare('INSERT INTO checkpoint(id, seq, coverage) VALUES (?, ?, ?)')
        .run(writerId, 0, 'unknown');
      database.prepare('INSERT INTO writer(id, epoch) VALUES (?, ?)').run(writerId, 1);
      database.prepare('INSERT INTO grant(subject, requirementId) VALUES (?, ?)')
        .run(initialSubject, requirementId);
      database.exec('COMMIT');
    } catch (error) {
      rollback(database);
      throw error;
    }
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
  const selectReceipt = database.prepare('SELECT digest, token, date FROM receipt WHERE command = ?');
  const selectNextSequence = database.prepare('SELECT coalesce(max(seq), 0) + 1 AS seq FROM event');
  const updateFact = database.prepare('UPDATE fact SET current = ? WHERE id = ? AND current = ?');
  const insertEvidence = database.prepare('INSERT INTO evidence(seq, item, payload) VALUES (?, ?, ?)');
  const insertEvent = database.prepare('INSERT INTO event(seq, prior, next) VALUES (?, ?, ?)');
  const updateCheckpoint = database.prepare('UPDATE checkpoint SET seq = ?, coverage = ? WHERE id = ?');
  const insertReceipt = database.prepare('INSERT INTO receipt(command, digest, token, seq, date) VALUES (?, ?, ?, ?, ?)');
  const insertJournal = database.prepare('INSERT INTO journal(seq, dirty) VALUES (?, ?)');
  const deleteGrants = database.prepare('DELETE FROM grant WHERE subject = ?');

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

    applyReschedule(command: R101RescheduleCommand): R101RescheduleResult {
      if (command.requirementId !== requirementId) return { status: 'unavailable' };
      if (!isNonEmptyString(command.command) || !isNonEmptyString(command.digest) ||
          !isNonEmptyString(command.subject) || !isDate(command.date) || !isEpoch(command.expectedEpoch)) {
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
          database.exec('COMMIT');
          return prior.digest === command.digest && prior.date === command.date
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

        const sequence = Number((selectNextSequence.get() as Row).seq);
        const changed = updateFact.run(date, requirementId, current);
        if (Number(changed.changes) !== 1) {
          database.exec('ROLLBACK');
          return { status: 'conflict' };
        }
        insertEvidence.run(sequence, requirementId, new TextEncoder().encode(current + '->' + date));
        insertEvent.run(sequence, current, date);
        updateCheckpoint.run(sequence, 'complete', writerId);
        const token = globalThis.crypto.randomUUID();
        insertReceipt.run(command.command, command.digest, token, sequence, date);
        insertJournal.run(sequence, requirementId);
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

    revoke(subject: string): R101RevokeResult {
      if (!isNonEmptyString(subject)) return { status: 'ok' };
      database.exec('BEGIN IMMEDIATE');
      try {
        deleteGrants.run(subject);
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
