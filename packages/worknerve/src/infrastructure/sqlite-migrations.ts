export type MigrationDatabase = Readonly<{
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
  checksum: string;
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

function rollback(database: MigrationDatabase): void {
  try {
    if (database.isTransaction !== false) database.exec('ROLLBACK');
  } catch {
    // Preserve the original migration failure.
  }
}

export function applySqliteMigrations(
  database: MigrationDatabase,
  scope: string,
  migrations: readonly SqliteMigration[]
): void {
  if (!/^[A-Za-z0-9._-]+$/.test(scope)) throw new Error('Invalid SQLite migration scope');
  const ordered = [...migrations].sort((left, right) => left.version - right.version);
  const seen = new Set<number>();
  for (const migration of ordered) {
    if (!Number.isSafeInteger(migration.version) || migration.version < 1 || seen.has(migration.version)) {
      throw new Error('Invalid SQLite migration versions');
    }
    if (!migration.name || !migration.checksum) throw new Error('Invalid SQLite migration metadata');
    seen.add(migration.version);
  }
  database.exec(migrationTable);
  const applied = new Map(
    database.prepare('SELECT version, name, checksum FROM worknerve_schema_migration WHERE scope = ? ORDER BY version').all(scope)
      .map(row => [Number(row.version), { name: String(row.name), checksum: String(row.checksum) }])
  );
  for (const [version, entry] of applied) {
    const migration = ordered.find(candidate => candidate.version === version);
    if (!migration || migration.name !== entry.name || migration.checksum !== entry.checksum) {
      throw new Error('SQLite migration history mismatch for ' + scope + ' v' + version);
    }
  }
  for (const migration of ordered) {
    if (applied.has(migration.version)) continue;
    const previous = Math.max(0, ...applied.keys());
    if (migration.version !== previous + 1) {
      throw new Error('SQLite migration gap for ' + scope + ': expected v' + (previous + 1) + ', got v' + migration.version);
    }
    database.exec('BEGIN IMMEDIATE');
    try {
      migration.apply(database);
      database.prepare(
        'INSERT INTO worknerve_schema_migration(scope, version, name, checksum, applied_at) VALUES (?, ?, ?, ?, ?)'
      ).run(scope, migration.version, migration.name, migration.checksum, new Date().toISOString());
      database.exec('COMMIT');
      applied.set(migration.version, { name: migration.name, checksum: migration.checksum });
    } catch (error) {
      rollback(database);
      throw new Error('SQLite migration failed for ' + scope + ' v' + migration.version, { cause: error });
    }
  }
}
