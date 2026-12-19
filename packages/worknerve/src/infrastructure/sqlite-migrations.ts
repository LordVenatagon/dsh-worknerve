type MigrationDatabase = Readonly<{
  exec(sql: string): void;
  prepare(sql: string): {
    all(...params: unknown[]): readonly Record<string, unknown>[];
    get(...params: unknown[]): Record<string, unknown> | undefined;
    run(...params: unknown[]): { changes?: number };
  };
  isTransaction?: boolean;
}>;

export type SqliteMigration = Readonly<{
  version: number;
  name: string;
  /** Immutable release identifier for this step, independent of JS bundling. */
  revision: string;
  apply(database: MigrationDatabase): void;
}>;

const migrationTable = [
  'CREATE TABLE IF NOT EXISTS worknerve_schema_migration (',
  '  scope TEXT NOT NULL CHECK(length(scope) > 0),',
  '  version INTEGER NOT NULL CHECK(version >= 1),',
  '  name TEXT NOT NULL CHECK(length(name) > 0),',
  '  checksum TEXT NOT NULL CHECK(length(checksum) > 0),',
  '  applied_at TEXT NOT NULL,',
  '  PRIMARY KEY(scope, version),',
  '  UNIQUE(scope, name)',
  ') STRICT'
].join('\n');

// Lock before reading the ledger so simultaneous opens cannot both plan the
// same upgrade. A failed step leaves the entire old layout and history intact.
export function applySqliteMigrations(
  database: MigrationDatabase, scope: string, migrations: readonly SqliteMigration[]
) {
  if (!/^[A-Za-z0-9._-]+$/.test(scope)) throw new Error('Invalid SQLite migration scope');
  const names = new Set<string>();
  migrations.forEach(({ version, name, revision }, i) => {
    if (version !== i + 1 || !name || names.has(name) || !revision) throw new Error('Invalid SQLite migration plan');
    names.add(name);
  });
  database.exec('BEGIN IMMEDIATE');
  try {
    database.exec(migrationTable);
    const history = database.prepare(
      'SELECT version, name, checksum FROM worknerve_schema_migration WHERE scope = ? ORDER BY version'
    ).all(scope);
    history.forEach((entry, i) => {
      const step = migrations[i];
      if (!step || entry.version !== step.version || entry.name !== step.name || entry.checksum !== step.revision) {
        throw new Error('SQLite migration history mismatch for ' + scope + ' v' + entry.version);
      }
    });
    for (const step of migrations.slice(history.length)) {
      step.apply(database);
      database.prepare(
        'INSERT INTO worknerve_schema_migration(scope, version, name, checksum, applied_at) VALUES (?, ?, ?, ?, ?)'
      ).run(scope, step.version, step.name, step.revision, new Date().toISOString());
    }
    database.exec('COMMIT');
  } catch (error) {
    if (database.isTransaction !== false) database.exec('ROLLBACK');
    throw error;
  }
}
