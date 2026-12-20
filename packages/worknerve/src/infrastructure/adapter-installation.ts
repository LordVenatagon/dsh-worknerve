import { applySqliteMigrations } from './sqlite-migrations.ts';

type Database = { exec(sql: string): void; prepare(sql: string): any; isTransaction?: boolean };
export type InstalledProfile = Readonly<{ version: number; digest: string; material: string }>;
export type InstancePolicy = Readonly<{
  subject: string; partition: string; accountBinding: string; instanceId: string; calendar: boolean;
  scheduleReview?: boolean;
  permitsCalendar(version: number): boolean;
  live(): boolean; trusted(item: InstalledProfile): boolean;
}>;
type Instance = {
  version: number; revision: number; authorized: boolean; enabled: boolean; calendar: boolean;
  generation: number; pending: string | null; outcome: string | null;
};
type Change = {
  operation: string; id: string; revision: number;
  detach?: boolean;
  enabled?: boolean; authorized?: boolean; calendar?: boolean; stage?: InstalledProfile; finish?: 'activated' | 'restored'; artifact?: InstalledProfile;
};

// One personally bound workspace. The existing grant and epoch remain the
// authority. The installation contains immutable data only, never code.
export function adapterInstallation(db: Database, identity: InstancePolicy, fresh: boolean) {
  const { subject, partition } = identity;
  const one = (sql: string, ...args: unknown[]) => db.prepare(sql).get(...args);
  const run = (sql: string, ...args: unknown[]) => db.prepare(sql).run(...args);
  applySqliteMigrations(db, 'adapter-installation', [{
    version: 1, name: 'personal-installation', revision: 'adapter-installation-2026-12-20',
    apply(database) {
      database.exec(`
        CREATE TABLE installation (
          version INTEGER PRIMARY KEY CHECK(version > 0), digest TEXT UNIQUE NOT NULL, material TEXT NOT NULL
        ) STRICT;
        CREATE TABLE adapter_instance (
          slot INTEGER PRIMARY KEY CHECK(slot=1), partition TEXT NOT NULL, revision INTEGER NOT NULL,
          version INTEGER REFERENCES installation(version), enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
          calendar INTEGER NOT NULL CHECK(calendar IN (0,1)), pending TEXT, outcome TEXT,
          CHECK((enabled=0 AND calendar=0) OR version IS NOT NULL)
        ) STRICT;
        CREATE TABLE lifecycle_journal (
          id TEXT PRIMARY KEY, operation TEXT NOT NULL, base_revision INTEGER UNIQUE NOT NULL,
          previous_version INTEGER, target_version INTEGER, digest TEXT, generation INTEGER NOT NULL,
          outcome TEXT NOT NULL, recorded TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        ) STRICT;`);
    }
  }]);
  if (fresh) run('INSERT INTO adapter_instance VALUES(1,?,0,NULL,0,0,NULL,NULL)', partition);

  function read(): Instance {
    const row = one(`SELECT i.*,g.generation,g.active FROM adapter_instance i JOIN nextgen_grant g ON g.subject=?
      WHERE slot=1 AND partition=?`, subject, partition);
    if (!row || (row.enabled && !row.active) || (row.calendar && (!identity.calendar || !identity.permitsCalendar(row.version))))
      throw new Error('Invalid personal instance');
    return { revision: row.revision, version: row.version ?? 0, generation: row.generation, authorized: !!row.active,
      enabled: !!row.enabled, calendar: !!row.calendar, pending: row.pending, outcome: row.outcome };
  }
  const installed = (version: number): InstalledProfile | undefined =>
    one('SELECT * FROM installation WHERE version=?', version);
  const verified = (state: Instance) => {
    const artifact = installed(state.version);
    return !!artifact && identity.trusted(artifact);
  };
  function active() {
    const state = read();
    return !state.pending && state.enabled && state.authorized && identity.live() && verified(state);
  }

  // The old pointer is never overwritten in preparation. An interrupted
  // switch is unambiguous: a pending id means activation never committed.
  function change(input: Change) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const old = read();
      const { revision, operation, id, stage, finish } = input;
      const revoke = operation === 'revoke';
      const interrupt = revoke || (operation === 'disable' && input.enabled === false);
      const valid = revoke || (identity.live() && (!old.version || verified(old)) &&
        (finish ? old.pending === id : !old.pending || interrupt));
      if (!valid || old.revision !== revision) throw new Error('Stale instance');
      let version = old.version;
      let pending: string | null = null;
      let outcome = 'committed';
      const calendarOnly = input.calendar !== undefined;
      const generation = old.generation + (calendarOnly ? 0 : 1);
      if (input.detach) {
        if (!version || old.authorized || old.enabled || old.calendar || stage || finish || operation !== 'uninstall')
          throw new Error('Release grants first');
        version = 0;
        outcome = 'detached';
      } else if (stage) {
        if (!identity.trusted(stage)) throw new Error('Untrusted profile');
        pending = id;
        outcome = 'quiesced';
      } else if (finish) {
        const intent = one("SELECT * FROM lifecycle_journal WHERE id=? AND operation=? AND outcome='quiesced'", id, operation);
        if (!intent || intent.base_revision + 1 !== revision || intent.generation !== old.generation ||
            (intent.previous_version ?? 0) !== old.version) throw new Error('Missing switch intent');
        if (finish === 'activated') {
          const artifact = input.artifact;
          if (!artifact || artifact.version !== intent.target_version || artifact.digest !== intent.digest ||
              !identity.trusted(artifact)) throw new Error('Untrusted target');
          if (!installed(artifact.version)) run('INSERT INTO installation VALUES(?,?,?)',
            artifact.version, artifact.digest, artifact.material);
          const prior = installed(artifact.version)!;
          if (prior.digest !== artifact.digest || prior.material !== artifact.material) throw new Error('Version conflict');
          version = artifact.version;
        }
        outcome = finish;
      }
      const enabled = !revoke && (input.enabled ?? old.enabled);
      const authorized = !revoke && (input.authorized ?? old.authorized);
      const calendar = !revoke && (input.calendar ?? (old.calendar && identity.permitsCalendar(version)));
      if ((enabled && !authorized) || (calendar && (!authorized || !identity.calendar || !identity.permitsCalendar(version)))) throw new Error('Missing authorization');
      if (revoke || input.authorized !== undefined) {
        run("UPDATE nextgen_meta SET value=CAST(CAST(value AS INTEGER)+1 AS TEXT) WHERE key='epoch'");
        run("DELETE FROM nextgen_meta WHERE key='githubVerification'");
        run('DELETE FROM nextgen_unread WHERE subject=?', subject);
      } else if (generation !== old.generation) {
        run('UPDATE nextgen_unread SET generation=? WHERE subject=? AND generation=?', generation, subject, old.generation);
      }
      if (!calendar) run('DELETE FROM nextgen_calendar WHERE subject=?', subject);
      else if (generation !== old.generation) run('UPDATE nextgen_calendar SET generation=? WHERE subject=? AND generation=?',
        generation, subject, old.generation);
      if (finish || (interrupt && old.pending)) {
        const result = run("UPDATE lifecycle_journal SET outcome=?, generation=? WHERE id=? AND outcome='quiesced'",
          finish ?? 'cancelled', generation, old.pending);
        if (result.changes !== 1) throw new Error('Missing pending operation');
      }
      if (!finish) run('INSERT INTO lifecycle_journal(id,operation,base_revision,previous_version,target_version,digest,generation,outcome) VALUES(?,?,?,?,?,?,?,?)',
        id, operation, revision, old.version || null, stage?.version ?? null,
        stage?.digest ?? (input.detach ? installed(old.version)?.digest : null), generation, outcome);
      run('UPDATE nextgen_grant SET active=?, generation=?, updated_at=CURRENT_TIMESTAMP WHERE subject=?',
        Number(authorized), generation, subject);
      run('UPDATE adapter_instance SET revision=revision+1,version=?,enabled=?,calendar=?,pending=?,outcome=? WHERE slot=1',
        version || null, Number(enabled), Number(calendar), pending, outcome);
      // Only local, detached registrations. Profiles in the read-only
      // catalog, other people's stores and historical audit facts survive.
      if (input.detach) run('DELETE FROM installation WHERE NOT EXISTS (SELECT 1 FROM adapter_instance i WHERE i.version=installation.version)');
      const state = read();
      db.exec('COMMIT');
      return state;
    } catch (error) {
      if (db.isTransaction !== false) db.exec('ROLLBACK');
      throw error;
    }
  }
  read();
  return { read, installed, active, change, identity };
}
