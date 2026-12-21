import type { BusinessTarget, NativeActivity, NativeObservation, NativeOutcome, VerifiedSession } from '@worknerve/contracts/nextgen';

import { targetPath } from './session-targets.ts';

type Database = { exec(sql: string): void; prepare(sql: string): any };
type Scope = VerifiedSession & { subject: string; generation: number; accessEpoch?: number };
type Edge = { edge: string; target: BusinessTarget; since: number };
type Mutation = { add?: BusinessTarget; remove?: string; discard?: boolean; primary: string | null };

export const sessionMigration = {
  version: 6, name: 'nextgen-native-session', revision: 'nextgen-native-session-2026-12-20',
  apply: (db: Database) => db.exec(`
    CREATE TABLE nextgen_session_scope (
      scope TEXT PRIMARY KEY, partition TEXT NOT NULL, session_id TEXT NOT NULL, created INTEGER NOT NULL,
      revision INTEGER NOT NULL, primary_edge TEXT
    ) STRICT;
    CREATE INDEX nextgen_session_reverse ON nextgen_session_scope(partition,session_id);
    CREATE TABLE nextgen_session_edge (
      edge TEXT PRIMARY KEY, scope TEXT NOT NULL REFERENCES nextgen_session_scope(scope),
      target TEXT NOT NULL, added INTEGER NOT NULL, removed INTEGER
    ) STRICT;
    CREATE UNIQUE INDEX nextgen_active_link ON nextgen_session_edge(scope,target) WHERE removed IS NULL;
    CREATE INDEX nextgen_subject_links ON nextgen_session_edge(target,scope) WHERE removed IS NULL;
    CREATE TABLE nextgen_session_command (
      scope TEXT NOT NULL, request_id TEXT NOT NULL, command TEXT NOT NULL, revision INTEGER NOT NULL,
      confirmed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(scope,request_id)
    ) STRICT;
    CREATE TABLE nextgen_native_turn (
      scope TEXT NOT NULL, start INTEGER NOT NULL, turn INTEGER NOT NULL, edge TEXT NOT NULL REFERENCES nextgen_session_edge(edge),
      revision INTEGER NOT NULL, owner TEXT NOT NULL, state TEXT NOT NULL, observed_at TEXT NOT NULL,
      read_version INTEGER, PRIMARY KEY(scope,start)
    ) STRICT;
    CREATE INDEX nextgen_activity_edge ON nextgen_native_turn(edge,start DESC);
  `)
};

// Missing checkpoints (including upgrades) always take the conservative
// public revision bound. Never initialize them from the number of live rows.
export const sessionCapacityMigration = {
  version: 9, name: 'nextgen-session-capacity', revision: 'nextgen-session-capacity-2026-12-20',
  apply: (db: Database) => db.exec(`
    ALTER TABLE nextgen_session_scope ADD COLUMN capacity_version INTEGER;
    ALTER TABLE nextgen_session_scope ADD COLUMN reserved INTEGER CHECK(reserved BETWEEN 0 AND 16);
  `)
};

// Only a confirmed handoff can establish a comparison point. No business
// text, project fields, or legacy UI activity are copied into this index.
export const sessionDeliveryMigration = {
  version: 10, name: 'nextgen-native-delivery', revision: 'nextgen-native-delivery-2026-12-21',
  apply: (db: Database) => db.exec(`
    CREATE TABLE nextgen_native_delivery (
      scope TEXT NOT NULL, start INTEGER NOT NULL, edge TEXT NOT NULL, selector TEXT NOT NULL,
      generation INTEGER NOT NULL, visible_since INTEGER NOT NULL, review_revision INTEGER,
      basis_version INTEGER NOT NULL REFERENCES nextgen_snapshot_version(version),
      basis_digest TEXT NOT NULL, received_at TEXT NOT NULL, PRIMARY KEY(scope,start),
      FOREIGN KEY(scope,start) REFERENCES nextgen_native_turn(scope,start)
    ) STRICT;
    CREATE INDEX nextgen_delivery_lookup
      ON nextgen_native_delivery(scope,edge,selector,generation,visible_since,start DESC);
  `)
};

export const sessionObservationMigration = {
  version: 11, name: 'nextgen-native-observation', revision: 'nextgen-native-observation-2026-12-21',
  apply: (db: Database) => db.exec(`
    ALTER TABLE nextgen_native_turn ADD COLUMN end_reason TEXT CHECK(end_reason IN ('completed','failed','cancelled','unknown'));
    ALTER TABLE nextgen_native_turn ADD COLUMN observation TEXT NOT NULL DEFAULT 'unknown' CHECK(observation IN ('observed','unknown'));
  `)
};

const limit = 16;
function partition(s: Scope) {
  // A compatible instance switch retires execution handles, not explicit
  // user choices. Legacy workspaces use a grant generation as before.
  return JSON.stringify([s.subject, s.accessEpoch ?? s.generation, s.namespace, s.workspaceId]);
}

// Recover only already-linked addresses, never enumerate host conversations.
export function linkedSessions(db: Database, subject: string, epoch: number, namespace: string): VerifiedSession[] {
  const rows = db.prepare(`SELECT s.partition, s.session_id, s.created FROM nextgen_session_scope s
    WHERE json_extract(s.partition,'$[0]')=? AND json_extract(s.partition,'$[1]')=?
      AND json_extract(s.partition,'$[2]')=? AND EXISTS
      (SELECT 1 FROM nextgen_session_edge e WHERE e.scope=s.scope AND e.removed IS NULL)`)
    .all(subject, epoch, namespace);
  return rows.map((row: any) => ({ namespace, workspaceId: JSON.parse(row.partition)[3],
    sessionId: row.session_id, createdAt: row.created }));
}

export function sessionRecords(db: Database, writer: string, current: (s: Scope, version?: number) => boolean) {
  const one = (sql: string, ...args: unknown[]) => db.prepare(sql).get(...args);
  const all = (sql: string, ...args: unknown[]) => db.prepare(sql).all(...args) as any[];
  const run = (sql: string, ...args: unknown[]) => db.prepare(sql).run(...args);
  // Every operation is scoped to the authenticated actor, grant, trusted DSH
  // namespace, actual workspace and native session incarnation.
  return (s: Scope) => {
    const owner = s.accessEpoch === undefined ? writer : writer + ':' + s.generation;
    const space = partition(s);
    const scope = JSON.stringify([space, s.sessionId, s.createdAt]);
    function snapshot(version?: number) {
      const head = one('SELECT revision,primary_edge,capacity_version,reserved FROM nextgen_session_scope WHERE scope=?', scope);
      const rows = all(`SELECT edge,target,visible_since FROM nextgen_session_edge
        WHERE scope=? AND removed IS NULL AND visible_since IS NOT NULL ORDER BY added`, scope);
      const edges: Edge[] = rows.map(row => {
        const [requirementId, kind, id] = JSON.parse(row.target);
        return { edge: row.edge, target: { kind, requirementId, id }, since: row.visible_since };
      });
      const revision = Number(head?.revision ?? 0);
      // At most one link was added per confirmed revision. On a new
      // projection, equal public revisions must start with the same bound.
      // Within it only an explicit release can reset to the visible count.
      const reserved = head && head.capacity_version === version && head.reserved !== null
        ? Number(head.reserved) : Math.min(revision, limit);
      const additionLimit = edges.length >= limit ? 'full' as const : reserved >= limit ? 'release' as const : undefined;
      return { revision, primary: (head?.primary_edge ?? null) as string | null, edges, reserved, additionLimit };
    }
    const activities = (edge: string): NativeActivity[] => all(`SELECT start,turn,state,owner,observed_at,end_reason,observation,read_version
       FROM nextgen_native_turn WHERE edge=? AND verifiable=1 ORDER BY start DESC LIMIT 5`, edge).map(row => ({
      start: row.start, turn: row.turn, observedAt: row.observed_at,
      // No end event was witnessed before the trusted owner stopped.
      state: row.state === 'running' && row.owner !== owner ? 'unknown' : row.state,
      observation: row.state === 'running' && row.owner !== owner ? 'unknown' : row.observation,
      ...(row.end_reason === null ? {} : { endReason: row.end_reason }),
      ...(row.read_version === null ? {} : { readVersion: row.read_version })
    }));

    function reverse(target: string) {
      return all(`SELECT s.session_id, s.created, e.edge, e.edge=s.primary_edge AS chosen
        FROM nextgen_session_edge e JOIN nextgen_session_scope s USING(scope)
        WHERE s.partition=? AND e.target=? AND e.removed IS NULL AND e.visible_since IS NOT NULL
        ORDER BY e.rowid DESC LIMIT 32`, space, target)
        .map(row => ({ sessionId: String(row.session_id), workspaceId: s.workspaceId, createdAt: Number(row.created),
          primary: !!row.chosen, activities: activities(row.edge) }));
    }

    function mutate(input: { requestId: string; version: number; revision: number; action: string; target: string },
      decide: (state: ReturnType<typeof snapshot>, newId: string) => Mutation | undefined) {
      const { requestId, version, revision, action, target } = input;
      const command = JSON.stringify([action, target, version, revision,
        ...(s.accessEpoch === undefined ? [] : [s.generation])]);
      db.exec('BEGIN IMMEDIATE');
      try {
        const prior = one('SELECT command, revision FROM nextgen_session_command WHERE scope=? AND request_id=?', scope, requestId);
        const apply = () => {
          if (!current(s)) return;
          if (prior) return prior.command === command ? { revision: Number(prior.revision), replayed: true } : undefined;
          if (!current(s, version)) return;
          const state = snapshot(version);
          if (state.revision !== revision) return;
          const edge = String(one('SELECT lower(hex(randomblob(16))) AS edge').edge);
          const update = decide(state, edge);
          if (!update || (update.add && state.additionLimit)) return;
          const path = update.add && targetPath(db, update.add, version);
          if (update.add && (!path || JSON.parse(path)[0] !== update.add.requirementId)) return;
          const reserved = update.discard ? state.edges.length :
            state.reserved + Number(!!update.add) - Number(!!update.remove);
          run(`INSERT INTO nextgen_session_scope(scope,partition,session_id,created,revision,primary_edge,capacity_version,reserved)
            VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(scope) DO UPDATE SET revision=excluded.revision,
            primary_edge=excluded.primary_edge, capacity_version=excluded.capacity_version, reserved=excluded.reserved`,
            scope, space, s.sessionId, s.createdAt, revision + 1, update.primary, version, reserved);
          if (path) run('INSERT INTO nextgen_session_edge(edge,scope,target,added,path,visible_since) VALUES(?,?,?,?,?,?)',
            edge, scope, target, revision + 1, path, version);
          if (update.remove) run('UPDATE nextgen_session_edge SET removed=? WHERE scope=? AND edge=? AND removed IS NULL',
            revision + 1, scope, update.remove);
          if (update.discard) run('UPDATE nextgen_session_edge SET removed=? WHERE scope=? AND removed IS NULL AND visible_since IS NULL',
            revision + 1, scope);
          run('INSERT INTO nextgen_session_command(scope,request_id,command,revision) VALUES(?,?,?,?)', scope, requestId, command, revision + 1);
          return { revision: revision + 1, replayed: false };
        };
        const result = apply();
        db.exec('COMMIT');
        return result;
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    }

    function prior(edge: string, since: number, selector: string) {
      const row = one(`SELECT start,basis_version,basis_digest,review_revision
        FROM nextgen_native_delivery WHERE scope=? AND edge=? AND selector=? AND generation=? AND visible_since=?
        ORDER BY start DESC LIMIT 1`, scope, edge, selector, s.generation, since);
      if (row) return { start: Number(row.start), version: Number(row.basis_version),
        digest: String(row.basis_digest), review: row.review_revision as number | null };
    }

    function begin(start: number, turn: number, revision: number, observedAt: string, edge: string, since: number, version: number) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const added = current(s, version) && !!run(`INSERT INTO nextgen_native_turn(scope,start,turn,edge,revision,owner,state,observed_at,observation)
          SELECT s.scope,?,?,s.primary_edge,s.revision,?,'running',?,'unknown' FROM nextgen_session_scope s
          JOIN nextgen_session_edge e ON e.edge=s.primary_edge AND e.scope=s.scope AND e.removed IS NULL
          WHERE s.scope=? AND s.revision=? AND e.edge=? AND e.visible_since=? AND NOT EXISTS
            (SELECT 1 FROM nextgen_native_turn WHERE scope=s.scope AND start>=?)`,
          start, turn, owner, observedAt, scope, revision, edge, since, start).changes;
        db.exec('COMMIT');
        return added;
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    }

    function active(start: number, since: number) {
      const row = one(`SELECT e.target FROM nextgen_native_turn t JOIN nextgen_session_edge e ON e.edge=t.edge
        WHERE t.scope=? AND t.start=? AND t.owner=? AND t.state='running' AND e.removed IS NULL AND e.visible_since=?`, scope, start, owner, since);
      if (!row) return;
      const [requirementId, kind, id] = JSON.parse(row.target);
      return { requirementId, kind, id } as BusinessTarget;
    }

    function read(start: number, since: number, edge: string,
      receipt: { version: number; digest: string; selector: string; prior?: number; review: number | null }) {
      const { version, digest, selector, review } = receipt;
      db.exec('BEGIN IMMEDIATE');
      try {
        // An older pending Turn cannot acknowledge a later delivery. Both the
        // reader's receipt and the visible activity must commit, or neither.
        const latest = prior(edge, since, selector);
        const accepted = current(s, version) && latest?.start === receipt.prior &&
          (!latest || latest.start < start) && !!active(start, since) && !!run(`UPDATE nextgen_native_turn SET read_version=?
          WHERE scope=? AND start=? AND edge=? AND owner=? AND state='running' AND read_version IS NULL
            AND EXISTS(SELECT 1 FROM nextgen_snapshot_version WHERE version=? AND digest=?)`,
          version, scope, start, edge, owner, version, digest).changes;
        if (!accepted) { db.exec('ROLLBACK'); return false; }
        run(`INSERT INTO nextgen_native_delivery(scope,start,edge,selector,generation,visible_since,
          review_revision,basis_version,basis_digest,received_at) VALUES(?,?,?,?,?,?,?,?,?,?)`,
          scope, start, edge, selector, s.generation, since, review, version, digest, new Date().toISOString());
        db.exec('COMMIT');
        return true;
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    }
    function end(start: number, outcome: Exclude<NativeOutcome, 'running'>, observation: NativeObservation = outcome === 'unknown' ? 'unknown' : 'observed') {
      return !!run(`UPDATE nextgen_native_turn SET state=?, end_reason=?, observation=? WHERE scope=? AND start=? AND owner=? AND state='running'`,
        outcome, outcome, observation, scope, start, owner).changes;
    }
    // Private host subscription eligibility is independent of admission.
    const observing = () => !!one('SELECT 1 FROM nextgen_session_edge WHERE scope=? AND removed IS NULL LIMIT 1', scope);
    return { snapshot, reverse, activities, mutate, begin, active, prior, read, end, observing };
  };
}
