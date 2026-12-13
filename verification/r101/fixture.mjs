// A single public R-101 example. No production schema, caller identity or SQL port.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export function open(path) {
  const db = new DatabaseSync(path, { allowExtension: false });
  try {
    db.exec('PRAGMA busy_timeout=75; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL');
    for (const [name, expected] of Object.entries({
      foreign_keys: 1, journal_mode: 'wal', synchronous: 2, busy_timeout: 75
    })) assert.deepEqual(Object.values(db.prepare('PRAGMA ' + name).get()), [expected], name);
    const { version, source } = db.prepare('SELECT sqlite_version() version, sqlite_source_id() source').get();
    const [major, minor, patch] = version.split('.').map(Number);
    assert.ok(major > 3 || (major === 3 && (minor > 51 || (minor === 51 && patch >= 3))));
    assert.ok(source.length > 20);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export function seed(db) {
  db.exec(`
    CREATE TABLE fact(id TEXT PRIMARY KEY, original TEXT NOT NULL, current TEXT NOT NULL) STRICT;
    CREATE TABLE evidence(seq INTEGER PRIMARY KEY, item TEXT REFERENCES fact, payload BLOB) STRICT;
    CREATE TABLE event(seq INTEGER PRIMARY KEY REFERENCES evidence, prior TEXT, next TEXT) STRICT;
    CREATE TABLE checkpoint(id TEXT PRIMARY KEY, seq INTEGER, coverage TEXT) STRICT;
    CREATE TABLE receipt(command TEXT PRIMARY KEY, digest TEXT, token TEXT, seq INTEGER REFERENCES event) STRICT;
    CREATE TABLE journal(seq INTEGER PRIMARY KEY REFERENCES event, dirty TEXT NOT NULL) STRICT;
    INSERT INTO fact VALUES ('R-101','2026-12-18','2026-12-18');
    INSERT INTO checkpoint VALUES ('fixture',0,'unknown');
  `);
}

// The generator exposes two deterministic intervention points to the test process.
// No business reply is available until the caller advances past the second point.
export function* reschedule(db, { digest = 'sample-20', bytes = 8 } = {}) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const prior = db.prepare("SELECT digest, token FROM receipt WHERE command='change-1'").get();
    if (prior) {
      if (prior.digest !== digest) throw new Error('digest conflict');
      db.exec('COMMIT');
      return prior.token;
    }
    const changed = db.prepare("UPDATE fact SET current=? WHERE id='R-101' AND current=?")
      .run('2026-12-20', '2026-12-18');
    assert.equal(changed.changes, 1);
    db.prepare("INSERT INTO evidence VALUES (1,'R-101',zeroblob(?))").run(bytes);
    db.exec(`INSERT INTO event VALUES (1,'2026-12-18','2026-12-20');
      UPDATE checkpoint SET seq=1, coverage='complete' WHERE id='fixture';`);
    yield 'mid-write';
    const token = randomUUID();
    db.prepare("INSERT INTO receipt VALUES ('change-1',?,?,1)").run(digest, token);
    db.exec("INSERT INTO journal VALUES (1,'R-101'); COMMIT");
    yield 'committed';
    return token;
  } finally {
    if (db.isTransaction) db.exec('ROLLBACK');
  }
}
