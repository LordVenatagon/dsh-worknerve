import * as sqlite from 'node:sqlite';
import { createR101Store } from './r101-store.ts';
import { createDeltaStore } from './delta-store.ts';
import { createReq050Store } from './req050-store.ts';
import { createNextGenStore } from './nextgen-store.ts';
import { createAdapterFoundationStore } from './adapter-foundation-store.ts';
import { createKernelV2Store, type KernelV2Store } from './v2/kernel-store.ts';
import type { InstancePolicy } from './adapter-installation.ts';
import type { RiskDomainPort } from '@worknerve/contracts/risk';

export type SQLiteInfo = Readonly<{
  version: string;
  sourceId: string;
  journalMode: 'wal';
}>;

type Check = Readonly<{ name: string; outcome: 'pass' | 'fail' }>;

// Local foundation diagnostics only. The trusted owner never exposes a SQL handle.
function openChecks(database: sqlite.DatabaseSync) {
  database.exec(`CREATE TABLE IF NOT EXISTS foundation_checks (
    run TEXT NOT NULL CHECK (length(run) > 0),
    name TEXT NOT NULL CHECK (length(name) > 0),
    outcome TEXT NOT NULL CHECK (outcome IN ('pass', 'fail')),
    PRIMARY KEY (run, name)
  ) STRICT`);
  const insert = database.prepare('INSERT INTO foundation_checks(run, name, outcome) VALUES (?, ?, ?)');
  const select = database.prepare('SELECT outcome FROM foundation_checks WHERE run = ? AND name = ?');
  return {
    record(run: string, batch: readonly Check[]) {
      if (!batch.length) throw new Error('An empty diagnostic batch has no result');
      database.exec('BEGIN IMMEDIATE');
      try {
        for (const check of batch) insert.run(run, check.name, check.outcome);
        database.exec('COMMIT');
      } catch (error) {
        if (database.isTransaction) database.exec('ROLLBACK');
        throw error;
      }
    },
    lookup(run: string, name: string) {
      const value = select.get(run, name)?.outcome;
      if (value !== undefined && value !== 'pass' && value !== 'fail') throw new Error('Invalid diagnostic result');
      return value;
    }
  };
}

export function openFoundationDatabase(path: string) {
  const native = sqlite as typeof sqlite & { Database?: typeof sqlite.DatabaseSync };
  const Database = native.Database ?? native.DatabaseSync;
  const database = new Database(path, {
    allowExtension: false,
    enableDoubleQuotedStringLiterals: false,
    enableForeignKeyConstraints: true
  });
  try {
    const row = database.prepare('SELECT sqlite_version() AS version, sqlite_source_id() AS sourceId').get();
    const mode = database.prepare('PRAGMA journal_mode=WAL').get()?.journal_mode;
    if (typeof row?.version !== 'string' || typeof row.sourceId !== 'string' || mode !== 'wal') {
      throw new Error('SQLite foundation requires a WAL-backed database');
    }
    const info: SQLiteInfo = { version: row.version, sourceId: row.sourceId, journalMode: mode };
    return { info, checks: openChecks(database), close: () => database.close() };
  } catch (error) {
    database.close();
    throw error;
  }
}

// The R-101 synthetic vertical slice needs its own fixed schema and a writable
// snapshot store. It follows the same trusted connection policy as the
// foundation store: one owner, WAL, FULL synchronous writes and enforced FKs.
export function openR101Store(path: string) {
  const native = sqlite as typeof sqlite & { Database?: typeof sqlite.DatabaseSync };
  const Database = native.Database ?? native.DatabaseSync;
  const database = new Database(path, {
    allowExtension: false,
    enableDoubleQuotedStringLiterals: false,
    enableForeignKeyConstraints: true
  });
  try {
    database.exec('PRAGMA busy_timeout = 1000');
    const journalMode = database.prepare('PRAGMA journal_mode=WAL').get()?.journal_mode;
    database.exec('PRAGMA synchronous=FULL');
    const checks = {
      foreignKeys: database.prepare('PRAGMA foreign_keys').get()?.foreign_keys,
      journalMode,
      synchronous: database.prepare('PRAGMA synchronous').get()?.synchronous,
      busyTimeout: database.prepare('PRAGMA busy_timeout').get()?.timeout
    };
    if (checks.foreignKeys !== 1 || checks.journalMode !== 'wal' ||
        checks.synchronous !== 2 || checks.busyTimeout !== 1000) {
      throw new Error('R-101 store requires WAL, FULL synchronous writes and enforced foreign keys');
    }
    return createR101Store(database);
  } catch (error) {
    database.close();
    throw error;
  }
}

// The synthetic REQ-050 dual-source slice (#66) shares the same single-owner
// connection policy: private handle, WAL, FULL synchronous writes and enforced
// foreign keys. It is a separate database file from the M2 R-101 slice.
export function openReq050Store(path: string, riskDomain: RiskDomainPort) {
  const native = sqlite as typeof sqlite & { Database?: typeof sqlite.DatabaseSync };
  const Database = native.Database ?? native.DatabaseSync;
  const database = new Database(path, {
    allowExtension: false,
    enableDoubleQuotedStringLiterals: false,
    enableForeignKeyConstraints: true
  });
  try {
    database.exec('PRAGMA busy_timeout = 1000');
    const journalMode = database.prepare('PRAGMA journal_mode=WAL').get()?.journal_mode;
    database.exec('PRAGMA synchronous=FULL');
    const checks = {
      foreignKeys: database.prepare('PRAGMA foreign_keys').get()?.foreign_keys,
      journalMode,
      synchronous: database.prepare('PRAGMA synchronous').get()?.synchronous,
      busyTimeout: database.prepare('PRAGMA busy_timeout').get()?.timeout
    };
    if (checks.foreignKeys !== 1 || checks.journalMode !== 'wal' ||
        checks.synchronous !== 2 || checks.busyTimeout !== 1000) {
      throw new Error('REQ-050 source store requires WAL, FULL synchronous writes and enforced foreign keys');
    }
    return createReq050Store(database, riskDomain);
  } catch (error) {
    database.close();
    throw error;
  }
}

// The full rc.2/C08 Delta stream keeps the same single-owner connection policy:
// WAL, FULL synchronous writes, enforced foreign keys and a bounded busy wait.
// The SQLite handle stays private to the narrow Delta store.
export function openDeltaStore(path: string) {
  const native = sqlite as typeof sqlite & { Database?: typeof sqlite.DatabaseSync };
  const Database = native.Database ?? native.DatabaseSync;
  const database = new Database(path, {
    allowExtension: false,
    enableDoubleQuotedStringLiterals: false,
    enableForeignKeyConstraints: true
  });
  try {
    database.exec('PRAGMA busy_timeout = 1000');
    const journalMode = database.prepare('PRAGMA journal_mode=WAL').get()?.journal_mode;
    database.exec('PRAGMA synchronous=FULL');
    const checks = {
      foreignKeys: database.prepare('PRAGMA foreign_keys').get()?.foreign_keys,
      journalMode,
      synchronous: database.prepare('PRAGMA synchronous').get()?.synchronous,
      busyTimeout: database.prepare('PRAGMA busy_timeout').get()?.timeout
    };
    if (checks.foreignKeys !== 1 || checks.journalMode !== 'wal' ||
        checks.synchronous !== 2 || checks.busyTimeout !== 1000) {
      throw new Error('Delta store requires WAL, FULL synchronous writes and enforced foreign keys');
    }
    return createDeltaStore(database);
  } catch (error) {
    database.close();
    throw error;
  }
}

// Additive NextGen Workspace store: separate SQLite file, same single-owner
// connection policy (WAL, FULL synchronous writes, enforced FKs, busy wait).
export function openNextGenStore(path: string, personal?: InstancePolicy, taskTrial = false) {
  const native = sqlite as typeof sqlite & { Database?: typeof sqlite.DatabaseSync };
  const Database = native.Database ?? native.DatabaseSync;
  const database = new Database(path, {
    allowExtension: false,
    enableDoubleQuotedStringLiterals: false,
    enableForeignKeyConstraints: true
  });
  try {
    database.exec('PRAGMA busy_timeout = 1000');
    const journalMode = database.prepare('PRAGMA journal_mode=WAL').get()?.journal_mode;
    database.exec('PRAGMA synchronous=FULL');
    const checks = {
      foreignKeys: database.prepare('PRAGMA foreign_keys').get()?.foreign_keys,
      journalMode,
      synchronous: database.prepare('PRAGMA synchronous').get()?.synchronous,
      busyTimeout: database.prepare('PRAGMA busy_timeout').get()?.timeout
    };
    if (checks.foreignKeys !== 1 || checks.journalMode !== 'wal' ||
        checks.synchronous !== 2 || checks.busyTimeout !== 1000) {
      throw new Error('NextGen store requires WAL, FULL synchronous writes, enforced foreign keys and busy timeout');
    }
    if (!personal && !taskTrial) return createNextGenStore(database);
    // The isolated owner holds an OS-released writer lease. A second live
    // launch cannot take over a grant or perform crash recovery on its peer.
    const lease = new Database(path + '.writer', { allowExtension: false });
    try {
      lease.exec('BEGIN EXCLUSIVE');
      return createNextGenStore(database, personal, () => lease.close(), taskTrial);
    } catch (error) { lease.close(); throw error; }
  } catch (error) {
    database.close();
    throw error;
  }
}

function openStrictWalDatabase(path: string, label: string): sqlite.DatabaseSync {
  const native = sqlite as typeof sqlite & { Database?: typeof sqlite.DatabaseSync };
  const Database = native.Database ?? native.DatabaseSync;
  const database = new Database(path, {
    allowExtension: false,
    enableDoubleQuotedStringLiterals: false,
    enableForeignKeyConstraints: true
  });
  try {
    database.exec('PRAGMA busy_timeout = 1000');
    const journalMode = database.prepare('PRAGMA journal_mode=WAL').get()?.journal_mode;
    database.exec('PRAGMA synchronous=FULL');
    const checks = {
      foreignKeys: database.prepare('PRAGMA foreign_keys').get()?.foreign_keys,
      journalMode,
      synchronous: database.prepare('PRAGMA synchronous').get()?.synchronous,
      busyTimeout: database.prepare('PRAGMA busy_timeout').get()?.timeout
    };
    if (checks.foreignKeys !== 1 || checks.journalMode !== 'wal' ||
        checks.synchronous !== 2 || checks.busyTimeout !== 1000) {
      throw new Error(`${label} requires WAL, FULL synchronous writes, enforced foreign keys and busy timeout`);
    }
    return database;
  } catch (error) {
    database.close();
    throw error;
  }
}

// Enterprise Adapter Foundation durable store (ADR-0005): two physically
// separate SQLite/WAL files (business state vs isolated local personal
// credentials), both using the same strict WAL + FULL sync + FK policy,
// guarded by an OS-released `.writer` exclusive lease lock.
export function openAdapterFoundationStore(businessDbPath: string, credentialDbPath: string) {
  if (!businessDbPath || !credentialDbPath) {
    throw new Error('Adapter Foundation store requires both businessDbPath and credentialDbPath');
  }
  const normalizedBusiness = businessDbPath.trim().replace(/\\/g, '/').toLowerCase();
  const normalizedCredential = credentialDbPath.trim().replace(/\\/g, '/').toLowerCase();
  if (normalizedBusiness === normalizedCredential) {
    throw new Error('Personal credential database must be isolated from business database');
  }
  const native = sqlite as typeof sqlite & { Database?: typeof sqlite.DatabaseSync };
  const Database = native.Database ?? native.DatabaseSync;
  // The isolated owner holds an OS-released writer lease so two processes
  // cannot split-brain the same adapter DB.
  const lease = new Database(businessDbPath + '.writer', { allowExtension: false });
  let businessDb: sqlite.DatabaseSync | undefined;
  let credentialDb: sqlite.DatabaseSync | undefined;
  try {
    lease.exec('BEGIN EXCLUSIVE');
    businessDb = openStrictWalDatabase(businessDbPath, 'Adapter Foundation business store');
    credentialDb = openStrictWalDatabase(credentialDbPath, 'Adapter Foundation credential store');
    return createAdapterFoundationStore(businessDb, credentialDb, () => {
      try {
        if (lease.isTransaction) lease.exec('ROLLBACK');
      } finally {
        lease.close();
      }
    });
  } catch (error) {
    try { credentialDb?.close(); } catch { /* ignore secondary close error */ }
    try { businessDb?.close(); } catch { /* ignore secondary close error */ }
    try {
      if (lease.isTransaction) lease.exec('ROLLBACK');
    } catch { /* ignore */ }
    try { lease.close(); } catch { /* ignore */ }
    throw error;
  }
}

// WorkNerve v2 Layer 1 SQLite WAL Fact Store (ADR-0007 / ADR-0008 v2).
// Node 24.22.3 parity: WAL, NORMAL sync, 5000ms busy_timeout, incremental auto-vacuum,
// enforced FKs, and NO permanent `.writer` exclusive lease lock.
export function openKernelV2Store(path: string): KernelV2Store {
  const native = sqlite as typeof sqlite & { Database?: typeof sqlite.DatabaseSync };
  const Database = native.Database ?? native.DatabaseSync;
  const database = new Database(path, {
    allowExtension: false,
    enableDoubleQuotedStringLiterals: false,
    enableForeignKeyConstraints: true
  });
  try {
    database.exec('PRAGMA auto_vacuum=INCREMENTAL');
    database.exec('PRAGMA foreign_keys=ON');
    database.exec('PRAGMA busy_timeout=5000');
    const journalMode = database.prepare('PRAGMA journal_mode=WAL').get()?.journal_mode;
    database.exec('PRAGMA synchronous=NORMAL');
    const foreignKeys = database.prepare('PRAGMA foreign_keys').get()?.foreign_keys;
    const synchronous = database.prepare('PRAGMA synchronous').get()?.synchronous;
    const busyTimeout = database.prepare('PRAGMA busy_timeout').get()?.timeout;
    const expectedJournal = path === ':memory:' ? 'memory' : 'wal';
    if (foreignKeys !== 1 || journalMode !== expectedJournal ||
        synchronous !== 1 || busyTimeout !== 5000) {
      throw new Error('Kernel v2 store requires WAL, NORMAL synchronous writes, incremental vacuum, foreign keys and 5000ms busy timeout');
    }
    return createKernelV2Store(database);
  } catch (error) {
    database.close();
    throw error;
  }
}
