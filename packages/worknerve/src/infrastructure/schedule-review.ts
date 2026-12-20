import type { ScheduleReview } from '@worknerve/contracts/nextgen';
import { applySqliteMigrations } from './sqlite-migrations.ts';

type Database = { exec(sql: string): void; prepare(sql: string): any; isTransaction?: boolean };
export type ReviewBasis = Readonly<{
  epoch: number; generation: number; version: number; installation: number; digest: string;
}>;
export type ReviewRecord = ScheduleReview & {
  base: number; first: string; second?: string; replacement?: string; reportDigest?: string;
  approvalEpoch?: number;
};

// Private append-only control records. One source instance, one scoped case.
// Neither the reporter nor the diagnostic can supply a decision or a date.
export function scheduleReviewStore(db: Database, partition: string, basis: () => ReviewBasis | undefined,
  notify: () => void, interrupted: boolean) {
  applySqliteMigrations(db, 'schedule-review', [{
    version: 1, name: 'schedule-review', revision: 'schedule-review-2026-12-20',
    apply(database) {
      database.exec(`
        CREATE TABLE schedule_review (
          revision INTEGER PRIMARY KEY, partition TEXT NOT NULL, operation TEXT NOT NULL, phase TEXT NOT NULL,
          epoch INTEGER NOT NULL, generation INTEGER NOT NULL, installation INTEGER NOT NULL,
          workspace_version INTEGER NOT NULL REFERENCES nextgen_snapshot_version(version),
          workspace_digest TEXT NOT NULL, first_digest TEXT NOT NULL, second_digest TEXT,
          replacement TEXT, report_digest TEXT, approval_epoch INTEGER, base INTEGER NOT NULL,
          reported INTEGER NOT NULL, diagnostic INTEGER NOT NULL, receipt TEXT UNIQUE NOT NULL,
          recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        ) STRICT;`);
    }
  }]);
  const latest = db.prepare('SELECT * FROM schedule_review ORDER BY revision DESC LIMIT 1');
  function read(): ReviewRecord | undefined {
    const row = latest.get();
    if (!row) return;
    if (row.partition !== partition) throw Error('Mismatched case');
    // Never carry an unexecuted approval or an in-flight resume through
    // withdrawal, a fresh consent period or an installation switch.
    const now = basis();
    const stale = !now || now.epoch !== row.epoch || now.generation !== row.generation;
    const phase = stale && row.phase === 'approved' ? 'quarantined'
      : stale && row.phase === 'resuming' ? 'restored' : row.phase;
    return { revision: row.revision, phase, first: row.first_digest, base: row.base,
      reported: !!row.reported, diagnostic: !!row.diagnostic, second: row.second_digest,
      replacement: phase === 'quarantined' ? undefined : row.replacement,
      reportDigest: row.report_digest, approvalEpoch: phase === 'quarantined' ? undefined : row.approval_epoch };
  }

  function append(action: string, record: ReviewRecord, expected: ReviewBasis, receipt: string) {
    const now = basis();
    if (!now || now.epoch !== expected.epoch || now.generation !== expected.generation ||
        now.installation !== expected.installation || now.version !== expected.version || now.digest !== expected.digest ||
        (read()?.revision ?? 0) + 1 !== record.revision) throw Error('Stale review');
    db.prepare(`INSERT INTO schedule_review(revision,partition,operation,phase,epoch,generation,installation,
      workspace_version,workspace_digest,first_digest,second_digest,replacement,report_digest,approval_epoch,
      base,reported,diagnostic,receipt) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      record.revision, partition, action, record.phase, now.epoch, now.generation, now.installation,
      now.version, now.digest, record.first, record.second ?? null, record.replacement ?? null,
      record.reportDigest ?? null, record.approvalEpoch ?? null, record.base,
      Number(record.reported), Number(record.diagnostic), receipt);
  }

  // Retire every in-flight read before attempting to persist a confirmed
  // error. A failed write stays fenced, including a normal shutdown.
  // The process owner marker is durable before any reads. If a crash or
  // disk error prevented the verify record itself, a pending diagnostic
  // is ambiguous. Keep it unreadable until a *new* explicit verification.
  // This also covers a failure to persist the more specific barrier.
  const pending = read();
  const barrier = 'scheduleReviewFence';
  let stopping = !!db.prepare('SELECT 1 FROM nextgen_meta WHERE key=?').get(barrier) ||
    !!(interrupted && pending?.phase === 'pending' && pending.diagnostic);
  let fence = 0;
  function blocked() {
    const phase = read()?.phase;
    return stopping || phase === 'quarantined' || phase === 'approved';
  }
  function change(action: string, record: ReviewRecord, expected: ReviewBasis, receipt: string = globalThis.crypto.randomUUID()) {
    if (action === 'verify') {
      stopping = true;
      fence++;
      notify();
      db.prepare('INSERT OR IGNORE INTO nextgen_meta(key,value) VALUES(?,?)').run(barrier, String(record.revision));
    }
    try {
      db.exec('BEGIN IMMEDIATE');
      append(action, record, expected, receipt);
      if (action === 'verify') db.prepare('DELETE FROM nextgen_meta WHERE key=?').run(barrier);
      db.exec('COMMIT');
      if (action === 'verify') stopping = false;
    } catch (error) {
      if (db.isTransaction !== false) db.exec('ROLLBACK');
      throw error;
    }
    notify();
  }
  function projection(): ScheduleReview | undefined {
    const row = read();
    if (!row) return;
    const { revision, phase, reported, diagnostic } = row;
    return { revision, phase, reported, diagnostic };
  }
  return { read, append, change, blocked, projection, basis, fence: () => fence, failed: () => stopping };
}
