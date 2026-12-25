import type { Owner } from '@worknerve/contracts/structure';

// Shared trusted atomic commit & epoch-fence mechanism (STRUCTURE.md §13.6.2 / J02-B).
// Keeps bare structure-probe checkAvailability() returning 'unavailable' per structure.test.mjs.
export const owner = { id: 'transaction', kind: 'kernel', design: 'DD01' } as const satisfies Owner;

export function checkAvailability() {
  return { status: 'unavailable' } as const;
}

export interface TransactionalSqliteLike {
  exec(sql: string): void;
  readonly isTransaction: boolean;
}

export type EpochFenceExpectation =
  | string
  | Readonly<{
      accessEpoch: string;
      generation?: string;
    }>;

export type EpochFenceActual =
  | string
  | Readonly<{
      active?: boolean;
      accessEpoch: string;
      generation?: string;
    }>
  | undefined
  | null;

export class EpochFenceError extends Error {
  readonly code = 'revoked' as const;

  constructor(message = 'Authorization epoch fence check failed') {
    super(message);
    this.name = 'EpochFenceError';
  }
}

const activeSavepointDepth = new WeakMap<TransactionalSqliteLike, number>();

/**
 * Executes `fn` atomically inside a SQLite write transaction (`BEGIN IMMEDIATE`).
 * Re-entrant / nested calls on the same connection safely isolate via SQLite
 * `SAVEPOINT` so composed repository operations either commit or roll back as one unit.
 */
export function runSqliteTransaction<T>(db: TransactionalSqliteLike, fn: () => T): T {
  if (!db.isTransaction) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      if (db.isTransaction) {
        db.exec('ROLLBACK');
      }
      throw error;
    }
  }

  const nextDepth = (activeSavepointDepth.get(db) ?? 0) + 1;
  activeSavepointDepth.set(db, nextDepth);
  const savepointName = `wn_tx_sp_${nextDepth}`;
  db.exec(`SAVEPOINT ${savepointName}`);
  try {
    const result = fn();
    db.exec(`RELEASE SAVEPOINT ${savepointName}`);
    return result;
  } catch (error) {
    if (db.isTransaction) {
      db.exec(`ROLLBACK TO SAVEPOINT ${savepointName}`);
      db.exec(`RELEASE SAVEPOINT ${savepointName}`);
    }
    throw error;
  } finally {
    if (nextDepth === 1) {
      activeSavepointDepth.delete(db);
    } else {
      activeSavepointDepth.set(db, nextDepth - 1);
    }
  }
}

export function isEpochFenceValid(
  expected: EpochFenceExpectation,
  actual: EpochFenceActual
): boolean {
  if (!actual) return false;
  const expEpoch = typeof expected === 'string' ? expected : expected.accessEpoch;
  const expGen = typeof expected === 'string' ? undefined : expected.generation;

  if (typeof actual === 'string') {
    return expEpoch.length > 0 && expEpoch === actual;
  }
  if (actual.active === false) return false;
  if (!expEpoch || expEpoch !== actual.accessEpoch) return false;
  if (expGen !== undefined && actual.generation !== undefined && expGen !== actual.generation) {
    return false;
  }
  return true;
}

/**
 * Enforces linearizable authorization epoch fencing inside a write boundary.
 * Throws `EpochFenceError` (`code: 'revoked'`) if the grant was revoked or advanced.
 */
export function assertEpochFence(
  expected: EpochFenceExpectation,
  actual: EpochFenceActual,
  context?: string
): void {
  if (!isEpochFenceValid(expected, actual)) {
    throw new EpochFenceError(
      context
        ? `Subject revoked or stale epoch during ${context}`
        : 'Subject revoked or stale epoch'
    );
  }
}
