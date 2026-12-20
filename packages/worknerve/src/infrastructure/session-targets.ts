// The original single-portfolio ids are durable within this workspace. An
// imported task also has a qualified object id and a distinct assignment.
// A gap ends continuity for pending input. Only an observed reassignment ends
// the binding permanently. Neither changes any already witnessed Turn.
import type { BusinessTarget, NextGenWorkspaceSnapshot, TaskRead } from '@worknerve/contracts/nextgen';

type Database = { exec(sql: string): void; prepare(sql: string): any };

export function targetPath(db: Database, target: BusinessTarget, version: number) {
  const { kind, id } = target;
  if (kind === 'requirement') {
    if (db.prepare('SELECT 1 FROM nextgen_requirement WHERE id=?').get(id)) return JSON.stringify([id]);
    // The repository workspace has no normalized release rows. Its stable
    // locator uses the repository database id and the Issue node id.
    if (id.startsWith('gh:') && db.prepare(`SELECT 1 FROM nextgen_snapshot_version s,
      json_each(s.snapshot_json,'$.repository.issues') AS issue
      WHERE s.version=? AND 'gh:' || json_extract(s.snapshot_json,'$.repository.databaseId') ||
        ':' || json_extract(issue.value,'$.id')=? LIMIT 1`).get(version, id)) return JSON.stringify([id, 'issue']);
  } else if (kind === 'phase') {
    const phase = db.prepare('SELECT requirement_id FROM nextgen_phase WHERE id=?').get(id);
    if (phase) return JSON.stringify([phase.requirement_id, id]);
  } else if (kind === 'task') {
    const task = db.prepare('SELECT requirement_id, phase_id, assignment FROM nextgen_task WHERE id=?').get(id);
    if (task) return JSON.stringify([task.requirement_id, task.phase_id, id, task.assignment]);
  }
}

// Bound edges alone need a continuity fence. Resolve against the normalized
// projection inside its owner's write transaction, before publication.
export function reconcileTargets(db: Database, version: number) {
  const active = db.prepare(`SELECT edge,target,path,visible_since FROM nextgen_session_edge
    WHERE removed IS NULL AND path IS NOT NULL`).all();
  if (!active.length) return;
  const save = db.prepare('UPDATE nextgen_session_edge SET path=?, visible_since=? WHERE edge=?');
  const paths = new Map<string, string | undefined>();
  for (const row of active) {
    const [requirementId, kind, id] = JSON.parse(row.target);
    if (!paths.has(row.target)) paths.set(row.target, targetPath(db, { requirementId, kind, id }, version));
    const path = paths.get(row.target);
    const retained = path && path !== row.path ? null : row.path;
    const since = retained && path ? row.visible_since ?? version : null;
    if (retained !== row.path || since !== row.visible_since) save.run(retained, since, row.edge);
  }
}

// Preserve read evidence and retired identities independently of the
// replaceable current projection. An omitted row does not withdraw a link.
export function recordTaskReads(db: Database, reads: readonly TaskRead[], version: number) {
  const byId = new Map<string, string>();
  const one = (sql: string, ...args: unknown[]) => db.prepare(sql).get(...args);
  const run = (sql: string, ...args: unknown[]) => db.prepare(sql).run(...args);
  for (const { unit, revision, items } of reads) {
    const latest = one('SELECT revision,observation FROM nextgen_task_read WHERE unit=? ORDER BY revision DESC LIMIT 1', unit);
    const observation = JSON.stringify(items);
    if (latest && latest.revision === revision) {
      if (observation !== latest.observation) throw Error('Conflicting task evidence');
    } else {
      if (latest && revision !== latest.revision + 1) throw Error('Discontinuous task read');
      run('INSERT INTO nextgen_task_read(unit,revision,version,observation) VALUES(?,?,?,?)', unit, revision, version, observation);
    }
    for (const { id, slot, sourceKey, relation, phase, withdrawn } of items) {
      const known = one('SELECT source_key,retired FROM nextgen_task_identity WHERE id=?', id);
      if (known && (known.retired !== null || known.source_key !== sourceKey)) throw Error('Retired or conflicting identity');
      if (!known) {
        if (withdrawn) throw Error('Unknown task withdrawal');
        const prior = one('SELECT id FROM nextgen_task_identity WHERE slot=? AND retired IS NULL', slot);
        if (prior) {
          run('UPDATE nextgen_task_identity SET retired=? WHERE id=?', version, prior.id);
          run('UPDATE nextgen_task_assignment SET withdrawn=? WHERE task=? AND withdrawn IS NULL', version, prior.id);
        }
        run('INSERT INTO nextgen_task_identity(id,slot,source_key) VALUES(?,?,?)', id, slot, sourceKey);
      }
      const assignment = one('SELECT phase,withdrawn FROM nextgen_task_assignment WHERE task=? AND relation=?', id, relation);
      if (withdrawn) {
        if (!assignment || assignment.phase !== phase) throw Error('Unknown assignment');
        run('UPDATE nextgen_task_assignment SET withdrawn=? WHERE task=? AND relation=? AND withdrawn IS NULL', version, id, relation);
        continue;
      }
      if (assignment && (assignment.withdrawn !== null || assignment.phase !== phase)) throw Error('Invalid assignment lineage');
      if (!assignment) {
        run('UPDATE nextgen_task_assignment SET withdrawn=? WHERE task=? AND withdrawn IS NULL', version, id);
        run('INSERT INTO nextgen_task_assignment(task,relation,phase,started) VALUES(?,?,?,?)', id, relation, phase, version);
      }
      byId.set(id, relation);
    }
  }
  return byId;
}

// v6/v7 retained the exact acknowledged command and immutable observation
// versions, but no capture version for an unread Turn. A wall clock or the
// last snapshot cannot prove that a task never moved away and back.
function migrateLinks(db: Database, current: number) {
  type Link = { edge: string; addedAt: number; target: string; expected: string; path?: string; gaps: number[] };
  const links: Link[] = [];
  const rows = db.prepare(`SELECT e.edge,e.target,c.command FROM nextgen_session_edge e
    JOIN nextgen_session_command c ON c.scope=e.scope AND c.revision=e.added
    WHERE e.removed IS NULL`).all();
  for (const { edge, target, command } of rows) {
    const [action, key, addedAt] = JSON.parse(command);
    if (key !== target || !['attach', 'focus'].includes(action) ||
        !Number.isSafeInteger(addedAt) || addedAt <= 0 || addedAt > current) continue;
    const [requirement, kind, id] = JSON.parse(key);
    links.push({ edge, addedAt, target: JSON.stringify([kind, id]), expected: requirement, gaps: [] });
  }
  if (!links.length) return;
  const first = links.reduce((start, link) => Math.min(start, link.addedAt), current);
  let next = first;
  const snapshots = db.prepare('SELECT version,snapshot_json FROM nextgen_snapshot_version WHERE version>=? ORDER BY version');
  for (const { version, snapshot_json } of snapshots.iterate(first)) {
    if (version !== next++) return; // An incomplete ledger cannot certify any earlier interval.
    const saved: NextGenWorkspaceSnapshot = JSON.parse(snapshot_json);
    if (saved.version !== version) return;
    const index = new Map<string, string>();
    const put = (kind: string, id: string, ...path: (string | null)[]) =>
      index.set(JSON.stringify([kind, id]), JSON.stringify(path));
    for (const r of saved.requirements) {
      put('requirement', r.id, r.id);
      for (const p of r.phases) {
        put('phase', p.id, r.id, p.id);
        for (const t of p.tasks) put('task', t.id, r.id, p.id, t.id, null);
      }
    }
    const repo = saved.repository;
    if (repo) for (const issue of repo.issues) {
      const id = 'gh:' + repo.databaseId + ':' + issue.id;
      put('requirement', id, id, 'issue');
    }
    for (const link of links) {
      if (version < link.addedAt) continue;
      const path = index.get(link.target);
      if (version === link.addedAt) {
        if (path && JSON.parse(path)[0] === link.expected) link.path = path;
      } else if (!path) link.gaps.push(version);
      else if (path !== link.path) link.path = undefined;
    }
  }
  if (next !== current + 1) return;
  const save = db.prepare('UPDATE nextgen_session_edge SET path=?,visible_since=? WHERE edge=?');
  const quarantine = db.prepare('UPDATE nextgen_native_turn SET verifiable=0 WHERE edge=? AND start=?');
  const turns = db.prepare(`SELECT t.start,t.read_version,json_extract(c.command,'$[2]') AS earliest
    FROM nextgen_native_turn t LEFT JOIN nextgen_session_command c ON c.scope=t.scope AND c.revision=t.revision
    WHERE t.edge=?`);
  for (const { edge, path, gaps } of links) {
    if (!path) continue;
    save.run(path, gaps.at(-1) === current ? null : current, edge);
    if (!gaps.length) continue;
    // Never delete prior work. Show only starts bounded by a continuous
    // interval from the witnessed choice through its confirmed read.
    for (const turn of turns.all(edge)) {
      const from = turn.earliest, through = turn.read_version ?? current;
      if (!Number.isSafeInteger(from) || from > through || through > current || gaps.some(v => v >= from && v <= through))
        quarantine.run(edge, turn.start);
    }
  }
}

export const sessionTargetMigration = {
  version: 8, name: 'nextgen-session-targets', revision: 'nextgen-session-targets-2026-12-20',
  apply(db: Database) {
    db.exec(`
      ALTER TABLE nextgen_task ADD COLUMN assignment TEXT;
      ALTER TABLE nextgen_task ADD COLUMN reference_json TEXT;
      ALTER TABLE nextgen_native_turn ADD COLUMN verifiable INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE nextgen_session_edge ADD COLUMN path TEXT;
      ALTER TABLE nextgen_session_edge ADD COLUMN visible_since INTEGER;
      DROP INDEX nextgen_active_link;
      CREATE UNIQUE INDEX nextgen_active_link ON nextgen_session_edge(scope,target)
        WHERE removed IS NULL AND path IS NOT NULL;
      CREATE TABLE nextgen_task_identity (
        id TEXT PRIMARY KEY, slot TEXT NOT NULL, source_key TEXT NOT NULL UNIQUE,
        retired INTEGER CHECK(retired IS NULL OR retired>0)
      ) STRICT;
      CREATE UNIQUE INDEX nextgen_current_identity ON nextgen_task_identity(slot) WHERE retired IS NULL;
      CREATE TABLE nextgen_task_assignment (
        task TEXT NOT NULL REFERENCES nextgen_task_identity(id), relation TEXT NOT NULL,
        phase TEXT NOT NULL, started INTEGER NOT NULL, withdrawn INTEGER, PRIMARY KEY(task,relation)
      ) STRICT;
      CREATE UNIQUE INDEX nextgen_current_assignment ON nextgen_task_assignment(task) WHERE withdrawn IS NULL;
      CREATE TABLE nextgen_task_read (
        unit TEXT NOT NULL, revision INTEGER NOT NULL, version INTEGER NOT NULL, observation TEXT NOT NULL,
        PRIMARY KEY(unit,revision)
      ) STRICT;
    `);
    const version = Number(db.prepare("SELECT value FROM nextgen_meta WHERE key='version'").get()?.value ?? 0);
    migrateLinks(db, version);
    reconcileTargets(db, version);
  }
};
