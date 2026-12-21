// Trusted NextGen Workspace SQLite owner. One private handle is supplied by
// sqlite-foundation; every commit replaces the normalized object/relation/history
// projection atomically, records a content-addressed receipt/watermark and keeps
// versioned snapshots for historical queries. Reads use normalized SQL tables
// for requirement scope and bounded edge-neighborhood queries (never a single
// JSON blob as the only store).
import type {
  NextGenAgentActivity, NextGenCalendarReading, NextGenChange, NextGenDocument, NextGenEdge, NextGenEvent, NextGenEvidence,
  NextGenGrantResult, NextGenNotice, NextGenPerson, NextGenPhase, NextGenQuery, NextGenRequirement, NextGenSystem, NextGenTask,
  NextGenWorkspaceObservation, NextGenWorkspaceSnapshot, NextGenWorkspaceStats, TaskRead
} from '@worknerve/contracts/nextgen';
import { applySqliteMigrations } from './sqlite-migrations.ts';
import { scheduleReviewStore, type ReviewRecord } from './schedule-review.ts';
import { sessionMigration, sessionCapacityMigration, sessionDeliveryMigration, sessionObservationMigration, sessionRecords, linkedSessions } from './native-sessions.ts';
import { reconcileTargets, recordTaskReads, sessionTargetMigration } from './session-targets.ts';
import { adapterInstallation, type InstancePolicy } from './adapter-installation.ts';

type Database = { exec(sql: string): void; prepare(sql: string): any; close(): void; isTransaction?: boolean };
type Meta = Readonly<{ version: number; epoch: number; sourceRevision: number; digest: string; command: string; committedAt: string }>;
export type ScheduleCursor = Readonly<{ stream: string; revision: number; digest: string; pendingThrough?: number }>;
export type ScheduleCommit = Readonly<{
  cursor: ScheduleCursor; expectedVersion: number; subject: string; generation: number;
  review?: Readonly<{ action: 'correct' | 'validate'; record: ReviewRecord }>;
  origin?: Readonly<{
    rule: string; field: string; process: string; state: number; action: string;
    snapshot: string; editId: string; auditId: string;
  }>;
}>;
export type RepositoryCheck = Readonly<{
  prior?: string; checkedAt: number; seenAt: number;
  epoch: number; generation: number; expectedVersion: number; current: () => boolean;
}>;
type Grant = Readonly<{ subject: string; active: boolean; generation: number }>;
export type NextGenStoreChange =
  | Readonly<{ type: 'review' }>
  | Readonly<{ type: 'calendar-access'; subject: string }>
  | Readonly<{ type: 'seen'; subject: string; generation: number; receipt: string }>
  | Readonly<{ type: 'commit'; version: number; digest: string; sourceRevision: number }>
  | Readonly<{ type: 'revoke'; subject: string; generation: number }>
  | Readonly<{ type: 'grant'; subject: string; generation: number }>;

const INITIAL_AT = '2026-12-16T07:00:00Z';

function statsOf(observation: NextGenWorkspaceObservation): NextGenWorkspaceStats {
  let phases = 0; let tasks = 0;
  for (const r of observation.requirements) { phases += r.phases.length; for (const p of r.phases) tasks += p.tasks.length; }
  return Object.freeze({
    requirements: observation.requirements.length,
    activeRequirements: observation.requirements.filter(r => r.lifecycle === 'active').length,
    completedRequirements: observation.requirements.filter(r => r.lifecycle === 'completed').length,
    phases, tasks, people: observation.people.length, documents: observation.documents.length, systems: observation.systems.length,
    events: observation.events.length, evidence: observation.evidence.length, agentActivities: observation.agentActivities.length, edges: observation.edges.length
  });
}
function phaseWindows(row: Record<string, string | null>) {
  const window = (start: string, end: string | null) => Object.freeze({ start, ...(end != null && { end }) });
  return {
    ...(row.planned_start != null && { plannedWindow: window(row.planned_start, row.planned_end) }),
    ...(row.actual_start != null && { actualWindow: window(row.actual_start, row.actual_end) })
  };
}

const optional = (value: string | undefined) => value === undefined ? null : value;
const json = (value: unknown) => JSON.stringify(value);
const parse = <T>(value: string | null, fallback: T): T => value === null || value === undefined ? fallback : JSON.parse(value) as T;

export function createNextGenStore(database: Database, personal?: InstancePolicy, releaseLease?: () => void, taskTrial = false) {
  const principal = personal?.subject ?? 'A';
  const listeners = new Set<(change: NextGenStoreChange) => void>();
  // A separate optional projection keeps pre-existing databases and older
  // document versions readable without backfilling text they never contained.
  const documentRows = 'SELECT d.*, t.content FROM nextgen_document d LEFT JOIN nextgen_document_text t ON d.id=t.document_id AND d.version=t.version';
  // Keep explicit edge records separate. Both projected columns are also
  // navigable references, even when only one endpoint lists the other.
  const documentRefs = `WITH refs(doc, anchor) AS (
    SELECT d.id, link.value FROM nextgen_document d, json_each(d.links_json) link
    WHERE link.value IN (SELECT id FROM nextgen_requirement UNION ALL SELECT id FROM nextgen_phase UNION ALL SELECT id FROM nextgen_task)
    UNION ALL
    SELECT ref.value, t.id FROM nextgen_task t, json_each(t.related_document_ids_json) ref
  ) `;
  const document = (row: any): NextGenDocument => ({
    id: row.id, title: row.title, kind: row.kind, version: row.version,
    ...(row.updated_at !== null ? { updatedAt: row.updated_at } : {}),
    ...(row.content !== null ? { text: row.content } : {}), links: parse(row.links_json, [])
  });
  const one = (sql: string, ...params: any[]) => database.prepare(sql).get(...params);
  const all = (sql: string, ...params: any[]) => database.prepare(sql).all(...params) as any[];
  const run = (sql: string, ...params: any[]) => database.prepare(sql).run(...params);

  applySqliteMigrations(database, 'nextgen', [
    {
      version: 1,
      name: 'nextgen-baseline',
      revision: 'nextgen-baseline-2026-12-18',
      apply: database => database.exec(`
    CREATE TABLE IF NOT EXISTS nextgen_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS nextgen_grant (
      subject TEXT PRIMARY KEY CHECK(length(subject) > 0), active INTEGER NOT NULL CHECK(active IN (0,1)),
      generation INTEGER NOT NULL CHECK(generation >= 1), updated_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS nextgen_unread (
      subject TEXT NOT NULL REFERENCES nextgen_grant(subject), generation INTEGER NOT NULL,
      identity TEXT NOT NULL, kind TEXT NOT NULL, target TEXT NOT NULL,
      visible INTEGER NOT NULL DEFAULT 1 CHECK(visible IN (0,1)), arrived_in INTEGER NOT NULL DEFAULT 0,
      receipt TEXT NOT NULL UNIQUE DEFAULT (lower(hex(randomblob(16)))),
      PRIMARY KEY (subject,generation,identity)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS nextgen_receipt (
      command TEXT PRIMARY KEY, digest TEXT NOT NULL, source_revision INTEGER NOT NULL, version INTEGER NOT NULL,
      token TEXT NOT NULL, committed_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS nextgen_snapshot_version (
      version INTEGER PRIMARY KEY CHECK(version >= 1), digest TEXT NOT NULL, source_revision INTEGER NOT NULL,
      snapshot_json TEXT NOT NULL, created_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS nextgen_requirement (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, lifecycle TEXT NOT NULL CHECK(lifecycle IN ('active','completed')),
      coverage TEXT NOT NULL CHECK(coverage IN ('complete','partial','unknown')), limitations_json TEXT NOT NULL,
      original_plan TEXT NOT NULL, current_plan TEXT NOT NULL, schedule_coverage TEXT NOT NULL CHECK(schedule_coverage IN ('complete','partial','unknown')),
      next_node_json TEXT, version INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS nextgen_change (
      requirement_id TEXT NOT NULL REFERENCES nextgen_requirement(id) ON DELETE CASCADE, seq INTEGER NOT NULL,
      prior TEXT NOT NULL, next TEXT NOT NULL, occurred_at TEXT, basis_json TEXT, PRIMARY KEY(requirement_id, seq)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS nextgen_phase (
      id TEXT PRIMARY KEY, requirement_id TEXT NOT NULL REFERENCES nextgen_requirement(id) ON DELETE CASCADE,
      ord INTEGER NOT NULL, title TEXT NOT NULL, kind TEXT NOT NULL, state TEXT NOT NULL,
      planned_date TEXT, actual_date TEXT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS nextgen_task (
      id TEXT PRIMARY KEY, phase_id TEXT NOT NULL REFERENCES nextgen_phase(id) ON DELETE CASCADE,
      requirement_id TEXT NOT NULL REFERENCES nextgen_requirement(id) ON DELETE CASCADE, ord INTEGER NOT NULL,
      title TEXT NOT NULL, state TEXT NOT NULL, planned_date TEXT, actual_date TEXT,
      owner_ids_json TEXT NOT NULL, depends_on_json TEXT NOT NULL, related_document_ids_json TEXT NOT NULL,
      evidence_ids_json TEXT NOT NULL, agent_activity_ids_json TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS nextgen_person (id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, title TEXT NOT NULL, team TEXT) STRICT;
    CREATE TABLE IF NOT EXISTS nextgen_document (id TEXT PRIMARY KEY, title TEXT NOT NULL, kind TEXT NOT NULL, version TEXT NOT NULL, updated_at TEXT, links_json TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS nextgen_system (id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS nextgen_event (id TEXT PRIMARY KEY, type TEXT NOT NULL, at TEXT, label TEXT NOT NULL, requirement_id TEXT, object_id TEXT, source TEXT, environment TEXT, version TEXT, task_state_at_event TEXT) STRICT;
    CREATE TABLE IF NOT EXISTS nextgen_evidence (
      id TEXT PRIMARY KEY, requirement_id TEXT NOT NULL REFERENCES nextgen_requirement(id) ON DELETE CASCADE, node_id TEXT, task_id TEXT,
      label TEXT NOT NULL, observed_at TEXT, source TEXT, version INTEGER
    ) STRICT;
    CREATE TABLE IF NOT EXISTS nextgen_agent_activity (
      id TEXT PRIMARY KEY, agent_id TEXT NOT NULL, agent_name TEXT NOT NULL, activity TEXT NOT NULL, at TEXT,
      requirement_id TEXT REFERENCES nextgen_requirement(id) ON DELETE CASCADE, object_id TEXT, status TEXT NOT NULL, summary TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS nextgen_edge (id TEXT PRIMARY KEY, from_id TEXT NOT NULL, to_id TEXT NOT NULL, kind TEXT NOT NULL, label TEXT) STRICT;
    CREATE INDEX IF NOT EXISTS nextgen_edge_from ON nextgen_edge(from_id);
    CREATE INDEX IF NOT EXISTS nextgen_edge_to ON nextgen_edge(to_id);
    CREATE INDEX IF NOT EXISTS nextgen_edge_kind ON nextgen_edge(kind);
    CREATE INDEX IF NOT EXISTS nextgen_phase_req ON nextgen_phase(requirement_id);
    CREATE INDEX IF NOT EXISTS nextgen_task_phase ON nextgen_task(phase_id);
    CREATE INDEX IF NOT EXISTS nextgen_task_req ON nextgen_task(requirement_id);
    CREATE INDEX IF NOT EXISTS nextgen_evidence_req ON nextgen_evidence(requirement_id);
    CREATE INDEX IF NOT EXISTS nextgen_event_req ON nextgen_event(requirement_id);
    CREATE INDEX IF NOT EXISTS nextgen_agent_req ON nextgen_agent_activity(requirement_id);
  `),
    },
    {
      version: 2,
      name: 'nextgen-event-context',
      revision: 'nextgen-event-context-2026-12-18',
      apply: () => {
        // Older trial databases predate test run context. Keep old events
        // readable without inventing an environment, version or state.
        const eventColumns = new Set(all('PRAGMA table_info(nextgen_event)').map((row: any) => row.name));
        if (!eventColumns.has('environment')) run('ALTER TABLE nextgen_event ADD COLUMN environment TEXT');
        if (!eventColumns.has('task_state_at_event')) run('ALTER TABLE nextgen_event ADD COLUMN task_state_at_event TEXT');
        if (!eventColumns.has('version')) run('ALTER TABLE nextgen_event ADD COLUMN version TEXT');
      }
    },
    {
      version: 3,
      name: 'nextgen-notice-arrival',
      revision: 'nextgen-notice-arrival-2026-12-18',
      apply: () => {
        // Existing receipts have no first-arrival version. A zero version
        // keeps them unread without replaying a first-arrival pulse after an upgrade.
        const noticeColumns = new Set(all('PRAGMA table_info(nextgen_unread)').map(row => row.name));
        if (!noticeColumns.has('visible')) run('ALTER TABLE nextgen_unread ADD COLUMN visible INTEGER NOT NULL DEFAULT 1 CHECK(visible IN (0,1))');
        if (!noticeColumns.has('arrived_in')) run('ALTER TABLE nextgen_unread ADD COLUMN arrived_in INTEGER NOT NULL DEFAULT 0');
      }
    },
    {
      version: 4,
      name: 'nextgen-work-calendar',
      revision: 'nextgen-work-calendar-2026-12-19',
      apply: db => db.exec(`
        CREATE TABLE nextgen_calendar (
          subject TEXT PRIMARY KEY REFERENCES nextgen_grant(subject),
          generation INTEGER NOT NULL, binding TEXT NOT NULL,
          revision INTEGER NOT NULL CHECK(revision > 0), reading TEXT NOT NULL
        ) STRICT;`)
    },
    {
      version: 5,
      name: 'nextgen-schedule-origin',
      revision: 'nextgen-schedule-origin-2026-12-20-2',
      // Private refs for evidence review. Never synthesize native bindings
      // for previous workspaces or copy the source pages into a projection.
      apply: db => db.exec(`
        CREATE TABLE nextgen_schedule_origin (
          workspace_version INTEGER PRIMARY KEY REFERENCES nextgen_snapshot_version(version),
          source_revision INTEGER NOT NULL, source_digest TEXT NOT NULL, audit_id TEXT NOT NULL,
          binding TEXT NOT NULL, generation INTEGER NOT NULL, refs_json TEXT NOT NULL,
          edit_id TEXT GENERATED ALWAYS AS (json_extract(refs_json,'$.editId')) NOT NULL,
          snapshot_id TEXT GENERATED ALWAYS AS (json_extract(refs_json,'$.snapshot')) NOT NULL,
          UNIQUE(binding,source_revision), UNIQUE(binding,audit_id),
          UNIQUE(binding,edit_id), UNIQUE(binding,snapshot_id)
        ) STRICT;`)
    },
    sessionMigration,
    {
      version: 7, name: 'nextgen-test-targets', revision: 'nextgen-test-targets-2026-12-20',
      // Preserve pre-existing event references, historical bytes and receipts.
      apply: db => db.exec(`
        ALTER TABLE nextgen_event ADD COLUMN phase_id TEXT;
        ALTER TABLE nextgen_event ADD COLUMN target_id TEXT;
        ALTER TABLE nextgen_event ADD COLUMN attempt_id TEXT;
        CREATE TABLE nextgen_test_source (
          source TEXT PRIMARY KEY, observed_at TEXT NOT NULL,
          state TEXT NOT NULL CHECK(state IN ('current','disconnected'))
        ) STRICT;`)
    },
    sessionTargetMigration,
    sessionCapacityMigration,
    sessionDeliveryMigration,
    sessionObservationMigration,
    {
      version: 12, name: 'nextgen-phase-windows', revision: 'nextgen-phase-windows-2026-12-21',
      // Never backfill durations from milestones, task dates or adjacent phases.
      apply: db => db.exec(`
        ALTER TABLE nextgen_phase ADD COLUMN planned_start TEXT;
        ALTER TABLE nextgen_phase ADD COLUMN planned_end TEXT;
        ALTER TABLE nextgen_phase ADD COLUMN actual_start TEXT;
        ALTER TABLE nextgen_phase ADD COLUMN actual_end TEXT;`)
    }
  ]);

  // Optional projection. A pre-text workspace has no rows to backfill,
  // even when its base schema is already current.
  database.exec('CREATE TABLE IF NOT EXISTS nextgen_document_text (document_id TEXT PRIMARY KEY, version TEXT NOT NULL, content TEXT NOT NULL) STRICT;');

  const getMetaValue = (key: string): string | undefined => one('SELECT value FROM nextgen_meta WHERE key = ?', key)?.value;
  const fresh = getMetaValue('initialized') !== '1';
  if (!fresh && (getMetaValue('personalScope') !== personal?.partition || (getMetaValue('taskTrial') === '1') !== taskTrial))
    throw new Error('Workspace belongs to another profile');
  if (fresh) {
    database.exec('BEGIN IMMEDIATE');
    try {
      for (const [key, value] of Object.entries({ initialized: '1', version: '0', epoch: '1', sourceRevision: '0', digest: '', command: '', committedAt: INITIAL_AT })) {
        run('INSERT OR IGNORE INTO nextgen_meta(key, value) VALUES(?, ?)', key, value);
      }
      if (personal) run("INSERT INTO nextgen_meta VALUES('personalScope',?)", personal.partition);
      if (taskTrial) run("INSERT INTO nextgen_meta VALUES('taskTrial','1')");
      run('INSERT INTO nextgen_grant(subject, active, generation, updated_at) VALUES(?, ?, 1, ?)',
        principal, personal ? 0 : 1, INITIAL_AT);
      database.exec('COMMIT');
    } catch (error) { if (database.isTransaction !== false) try { database.exec('ROLLBACK'); } catch { /* ignore */ } throw error; }
  }

  const meta = (): Meta => ({
    version: Number(getMetaValue('version') ?? 0), epoch: Number(getMetaValue('epoch') ?? 1),
    sourceRevision: Number(getMetaValue('sourceRevision') ?? 0), digest: getMetaValue('digest') ?? '',
    command: getMetaValue('command') ?? '', committedAt: getMetaValue('committedAt') ?? INITIAL_AT
  });
  // Single synthetic writer. Arm the recovery fence *before* permitting any
  // read. An interrupted process or failed revocation cannot leave a clean
  // close behind. This is not protection against restoring an old database.
  const installation = personal && adapterInstallation(database, personal, fresh);
  const guard = 'pendingGrant:' + principal;
  const owner = one('SELECT lower(hex(randomblob(16))) AS id').id;
  let denied = run('INSERT OR IGNORE INTO nextgen_meta(key,value) VALUES(?,?)', guard, owner).changes !== 1;
  const interrupted = denied;
  let revoking = false;
  let lastGeneration = one('SELECT generation FROM nextgen_grant WHERE subject=?', principal)?.generation ?? 0;
  if (installation && (denied || installation.read().pending)) {
    // Interrupted shutdown, failed withdrawal or pre-activation crash. The
    // last committed pointer stays put. Require fresh consent before reuse.
    const state = installation.change({ operation: 'revoke', id: globalThis.crypto.randomUUID(),
      revision: installation.read().revision });
    lastGeneration = state.generation;
    run('UPDATE nextgen_meta SET value=? WHERE key=?', owner, guard);
    denied = false;
  }
  const getGrant = (subject: string): Grant | undefined => {
    if (subject !== principal) return;
    if (denied) return { subject, active: false, generation: lastGeneration };
    const row = one('SELECT subject, active, generation FROM nextgen_grant WHERE subject = ?', subject);
    if (!row) return;
    const active = row.active === 1 && getMetaValue(guard) === owner && (!installation || installation.active());
    return Object.freeze({ subject: row.subject, active, generation: row.generation });
  };
  const review = personal?.scheduleReview && installation ? scheduleReviewStore(database, personal.partition, () => {
    const grant = getGrant(principal);
    if (!grant?.active) return;
    const { version, epoch, digest } = meta();
    return { version, epoch, digest, generation: grant.generation, installation: installation.read().revision };
  }, () => {
    for (const listener of [...listeners]) { try { listener({ type: 'review' }); } catch { /* independent observers */ } }
  }, interrupted) : undefined;

  const readVersion = (version: number): NextGenWorkspaceSnapshot | undefined => {
    const row = one('SELECT snapshot_json FROM nextgen_snapshot_version WHERE version = ?', version);
    return row ? JSON.parse(row.snapshot_json) as NextGenWorkspaceSnapshot : undefined;
  };
  const readCurrentSnapshot = (): NextGenWorkspaceSnapshot | undefined => {
    const m = meta(); return m.version > 0 ? readVersion(m.version) : undefined;
  };
  // The immutable read row points to the receipt of its first commit.
  // Connectivity changes publish views without moving that checkpoint.
  function taskCheckpoint(unit: string) {
    if (!taskTrial || !getGrant(principal)?.active) return;
    const row = one('SELECT revision,version,observation FROM nextgen_task_read WHERE unit=? ORDER BY revision DESC LIMIT 1', unit);
    if (row) return { version: Number(row.version),
      read: { unit, revision: Number(row.revision), items: JSON.parse(row.observation) } as TaskRead };
  }
  function taskStatus(version: number): NextGenWorkspaceObservation['taskSources'] {
    if (!taskTrial || !getGrant(principal)?.active) return;
    const row = one("SELECT json_extract(snapshot_json,'$.taskSources') AS sources FROM nextgen_snapshot_version WHERE version=?", version);
    if (row?.sources) return JSON.parse(row.sources);
  }

  type Arrival = Pick<NextGenNotice, 'kind' | 'id'> & { identity: string; visible: boolean };
  const unread = (subject: string, generation: number): readonly NextGenNotice[] =>
    all('SELECT kind,target AS id,receipt,arrived_in AS arrivedIn FROM nextgen_unread WHERE subject = ? AND generation = ? AND visible=1 ORDER BY receipt',
      subject, generation);
  function markSeen(subject: string, generation: number, receipt: string): boolean {
    if (typeof receipt !== 'string' || !/^[a-f0-9]{32}$/.test(receipt)) return false;
    // The subject and generation come from the live view. Duplicate and
    // absent receipts have the same response; only a real read wakes peers.
    const { changes } = run(`DELETE FROM nextgen_unread WHERE subject=? AND generation=? AND receipt=? AND visible=1
      AND EXISTS (SELECT 1 FROM nextgen_grant WHERE subject=? AND generation=? AND active=1)`,
      subject, generation, receipt, subject, generation);
    if (changes) for (const listener of [...listeners]) {
      try { listener({ type: 'seen', subject, generation, receipt }); } catch { /* isolated observer */ }
    }
    return true;
  }

  // This source owns only R-101 updates. The portfolio has a different
  // revision, and revoking a reader never rewinds a committed source cursor.
  function scheduleCursor(): ScheduleCursor | undefined {
    const text = getMetaValue('r101Source');
    if (text === undefined) return;
    const c = JSON.parse(text);
    if (!c || typeof c.stream !== 'string' || !c.stream || !Number.isSafeInteger(c.revision) ||
        c.revision < 0 || typeof c.digest !== 'string' || !c.digest ||
        (c.pendingThrough !== undefined && (!Number.isSafeInteger(c.pendingThrough) || c.pendingThrough <= c.revision)))
      throw new Error('Invalid schedule checkpoint');
    return c;
  }

  // Only the synthetic change desk promises one immutable edition per
  // snapshot, edit and audit. These are separate namespaces within a binding.
  // Compare every committed edition, not only the latest cursor.
  function hasScheduleConflict(cursor: ScheduleCursor, origin: NonNullable<ScheduleCommit['origin']>) {
    return !!one(`SELECT 1 FROM nextgen_schedule_origin
      WHERE binding=? AND (source_revision<>? OR source_digest<>?)
        AND (source_revision=? OR audit_id=? OR edit_id=? OR snapshot_id=?) LIMIT 1`,
      cursor.stream, cursor.revision, cursor.digest, cursor.revision, origin.auditId, origin.editId, origin.snapshot);
  }

  // A server deadline is operational state. It survives a restart without
  // changing the source cursor, workspace version or any personal receipts.
  type ScheduleDelay = Readonly<{ stream: string; until: number; status: 'rate-limited' | 'unavailable' }>;
  let delay: ScheduleDelay | undefined;
  function scheduleDelay(stream: string) {
    const text = getMetaValue('r101Retry');
    if (!delay && text !== undefined) {
      const saved = JSON.parse(text);
      if (!saved || typeof saved.stream !== 'string' || !Number.isSafeInteger(saved.until) ||
        !['rate-limited', 'unavailable'].includes(saved.status)) throw new Error('Invalid retry deadline');
      delay = saved;
    }
    if (delay?.stream === stream && delay.until > Date.now()) return delay.status;
  }
  function deferSchedule(next: ScheduleDelay) {
    delay = next;
    run("INSERT INTO nextgen_meta(key,value) VALUES('r101Retry',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", json(next));
  }

  // Seeing a later revision is not permission to apply it. Keep
  // just the missing upper bound across a 204, a restart or a partial catch-up.
  // The same statement fences the cursor and the grant. No business commit.
  function recordScheduleGap(prior: ScheduleCursor, through: number, subject: string, generation: number): boolean {
    const result = run(`UPDATE nextgen_meta SET value = json_set(value, '$.pendingThrough',
        max(coalesce(json_extract(value, '$.pendingThrough'), 0), ?))
      WHERE key = 'r101Source' AND json_extract(value, '$.stream') = ?
        AND json_extract(value, '$.revision') = ? AND json_extract(value, '$.digest') = ?
        AND EXISTS (SELECT 1 FROM nextgen_grant WHERE subject=? AND generation=? AND active=1)`,
      through, prior.stream, prior.revision, prior.digest, subject, generation);
    return !!result.changes;
  }

  // A successful authorization check can renew access without a business
  // revision. The changed and unchanged paths share the same CAS and fence.
  const repositoryVerification = () => getMetaValue('githubVerification');
  function saveVerification(check: RepositoryCheck, predecessor: Meta, version: number, digest: string) {
    const grant = getGrant(principal);
    if (!installation || !grant?.active || grant.generation !== check.generation ||
        predecessor.epoch !== check.epoch || predecessor.version !== check.expectedVersion ||
        repositoryVerification() !== check.prior || !version || !digest ||
        !Number.isSafeInteger(check.checkedAt) || !Number.isSafeInteger(check.seenAt) ||
        check.seenAt < check.checkedAt) throw Error('Invalid repository verification');
    const receipt = { epoch: check.epoch, generation: check.generation, version, digest,
      checkedAt: check.checkedAt, seenAt: check.seenAt };
    run("INSERT INTO nextgen_meta(key,value) VALUES('githubVerification',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      json(receipt));
    // The write lock may have waited past expiry. Check again immediately
    // before commit even if the expiry timer has not fired.
    if (!check.current()) throw Error('Repository grant expired');
  }
  // A clean shutdown can happen before re-authorization. Only advance the
  // local clock floor on the exact receipt. This cannot grant or renew access.
  function recordRepositoryClock(prior: string, seenAt: number) {
    try {
      if (denied || !Number.isSafeInteger(seenAt)) return false;
      return run(`UPDATE nextgen_meta SET value=json_set(value,'$.seenAt',?)
        WHERE key='githubVerification' AND value=? AND json_extract(value,'$.seenAt')<=?
          AND EXISTS (SELECT 1 FROM nextgen_meta WHERE key=? AND value=?)`,
        seenAt, prior, seenAt, guard, owner).changes === 1;
    } catch { return false; }
  }
  function confirmRepository(check: RepositoryCheck) {
    try {
      database.exec('BEGIN IMMEDIATE');
      const m = meta();
      saveVerification(check, m, m.version, m.digest);
      database.exec('COMMIT');
      return true;
    } catch {
      if (database.isTransaction !== false) try { database.exec('ROLLBACK'); } catch { /* already rolled back */ }
      return false;
    }
  }

  function applyObservation(input: Readonly<{
    observation: NextGenWorkspaceObservation; command: string; digest: string; expectedEpoch: number;
    committedAt: string; sourceRevision: number; generation: number;
    schedule?: ScheduleCommit;
    tasks?: { expectedVersion: number; reads: readonly TaskRead[] };
    repositoryCheck?: RepositoryCheck;
    continuesTestFeeds?: (prior: NextGenWorkspaceSnapshot, next: NextGenWorkspaceObservation) => boolean;
    arrivals: (old: NextGenWorkspaceSnapshot | undefined, now: NextGenWorkspaceSnapshot, through: number) => {
      current: ReadonlyMap<string, Arrival>; enriched: ReadonlyMap<string, Arrival>; added: readonly Arrival[];
    };
  }>): Readonly<{ status: 'ok'; command: string; digest: string; token: string; replayed: boolean; version: number; sourceRevision: number }> | Readonly<{ status: 'stale-epoch' | 'stale' | 'conflict' | 'invalid' | 'unavailable' }> {
    const { observation, command, digest, expectedEpoch, committedAt, sourceRevision } = input;
    try {
      database.exec('BEGIN IMMEDIATE');
      const m = meta();
      if (!Number.isInteger(expectedEpoch) || expectedEpoch !== m.epoch) { database.exec('ROLLBACK'); return { status: 'stale-epoch' }; }
      const schedule = input.schedule;
      const checkpoint = scheduleCursor();
      const grant = getGrant(principal);
      if (!grant?.active || grant.generation !== input.generation) {
        database.exec('ROLLBACK'); return { status: 'stale-epoch' };
      }
      if (!!input.tasks !== taskTrial) throw Error('Task source scope changed');
      if (input.tasks && input.tasks.expectedVersion !== m.version) {
        database.exec('ROLLBACK'); return { status: 'stale' };
      }
      const correction = schedule?.review?.action === 'correct';
      const caseBefore = review?.read();
      if (schedule?.review && (!caseBefore || caseBefore.revision + 1 !== schedule.review.record.revision ||
          caseBefore.first !== schedule.review.record.first || caseBefore.second !== schedule.review.record.second ||
          caseBefore.replacement !== schedule.review.record.replacement || caseBefore.reportDigest !== schedule.review.record.reportDigest))
        throw Error('Stale case');
      if (review && review.blocked() !== correction) throw Error('Schedule isolated');
      if (correction && (caseBefore?.phase !== 'approved' || caseBefore.approvalEpoch !== m.epoch ||
          caseBefore.base !== m.version || !checkpoint || checkpoint.digest !== caseBefore.first ||
          schedule?.cursor.digest !== checkpoint.digest || schedule.origin || sourceRevision !== m.sourceRevision))
        throw Error('Invalid correction');
      if (review && checkpoint?.revision === 7 && !correction &&
          (caseBefore?.phase !== 'resuming' || schedule?.review?.action !== 'validate' ||
           schedule.cursor.digest !== caseBefore.second)) throw Error('Unverified schedule');
      if (schedule) {
        if (grant.subject !== schedule.subject || grant.generation !== schedule.generation) {
          database.exec('ROLLBACK'); return { status: 'stale-epoch' };
        }
        if (m.version !== schedule.expectedVersion || (checkpoint
          ? checkpoint.stream !== schedule.cursor.stream || checkpoint.revision + Number(!correction) !== schedule.cursor.revision
          : m.version !== 0)) {
          database.exec('ROLLBACK'); return { status: 'stale' };
        }
        if (schedule.origin && hasScheduleConflict(schedule.cursor, schedule.origin)) {
          database.exec('ROLLBACK'); return { status: 'conflict' };
        }
      } else if (checkpoint) {
        database.exec('ROLLBACK'); return { status: 'conflict' };
      }
      const prior = one('SELECT command, digest, version, token, source_revision FROM nextgen_receipt WHERE command = ?', command);
      if (prior) {
        database.exec('COMMIT');
        if (prior.digest !== digest) return { status: 'conflict' };
        return { status: 'ok', command, digest, token: prior.token, replayed: true, version: prior.version, sourceRevision: prior.source_revision };
      }
      if (sourceRevision < m.sourceRevision) { database.exec('ROLLBACK'); return { status: 'stale' }; }
      if (!correction && !input.tasks && sourceRevision === m.sourceRevision) { database.exec('ROLLBACK'); return { status: 'conflict' }; }
      const version = m.version + 1;
      const token = 'nextgen:' + digest + ':' + String(version);
      const snapshot: NextGenWorkspaceSnapshot = Object.freeze({
        ...observation, schema: 'worknerve.nextgen.workspace.v1', version, digest, command, committedAt, stats: statsOf(observation)
      });
      // Derive the delta against the committed predecessor under this write
      // lock. Pending attention and the observation advance in one transaction.
      // Source corrections can have newer revision numbers and earlier
      // observation clocks. Preserve the highest assessed instant across
      // restart and rollback without modifying the original source time.
      const saved = getMetaValue('attentionThrough');
      const through = saved === undefined
        ? all('SELECT created_at FROM nextgen_snapshot_version').reduce((n, r) => Math.max(n, Date.parse(r.created_at)), -Infinity)
        : Number(saved);
      const previous = readCurrentSnapshot();
      if (previous && input.continuesTestFeeds && !input.continuesTestFeeds(previous, observation)) {
        database.exec('ROLLBACK'); return { status: 'conflict' };
      }
      const notices = input.arrivals(previous, snapshot, through);
      const upper = Math.max(through, Date.parse(snapshot.observedAt));
      run("INSERT INTO nextgen_meta(key,value) VALUES('attentionThrough',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        String(upper));
      for (const row of all('SELECT identity, target, receipt, visible FROM nextgen_unread')) {
        const target = notices.current.get(row.identity) ?? notices.enriched.get(row.identity);
        if (!target) run('DELETE FROM nextgen_unread WHERE receipt=?', row.receipt);
        else if (target.identity !== row.identity || target.id !== row.target || Number(target.visible) !== row.visible) {
          run('UPDATE nextgen_unread SET identity=?, target=?, visible=? WHERE receipt=?',
            target.identity, target.id, Number(target.visible), row.receipt);
        }
      }
      if (correction && notices.added.length) throw Error('Correction cannot add arrivals');
      for (const n of notices.added) run(`INSERT INTO nextgen_unread(subject,generation,identity,kind,target,arrived_in)
        SELECT subject,generation,?,?,?,? FROM nextgen_grant WHERE active=1`, n.identity, n.kind, n.id, version);
      const assignments = input.tasks && recordTaskReads(database, input.tasks.reads, version);
      // Replace normalized current projection atomically (children first).
      for (const table of ['nextgen_edge', 'nextgen_agent_activity', 'nextgen_evidence', 'nextgen_event', 'nextgen_task', 'nextgen_phase', 'nextgen_change', 'nextgen_requirement', 'nextgen_person', 'nextgen_document_text', 'nextgen_document', 'nextgen_system']) {
        run('DELETE FROM ' + table);
      }
      for (const p of observation.people) run('INSERT INTO nextgen_person(id,name,role,title,team) VALUES(?,?,?,?,?)', p.id, p.name, p.role, p.title, optional(p.team));
      for (const d of observation.documents) {
        run('INSERT INTO nextgen_document(id,title,kind,version,updated_at,links_json) VALUES(?,?,?,?,?,?)', d.id, d.title, d.kind, d.version, optional(d.updatedAt), json(d.links));
        if (d.text !== undefined) run('INSERT INTO nextgen_document_text(document_id,version,content) VALUES(?,?,?)', d.id, d.version, d.text);
      }
      for (const s of observation.systems) run('INSERT INTO nextgen_system(id,name,kind) VALUES(?,?,?)', s.id, s.name, s.kind);
      for (const r of observation.requirements) {
        run('INSERT INTO nextgen_requirement(id,title,lifecycle,coverage,limitations_json,original_plan,current_plan,schedule_coverage,next_node_json,version) VALUES(?,?,?,?,?,?,?,?,?,?)',
          r.id, r.title, r.lifecycle, r.coverage, json(r.limitations), r.originalPlan, r.currentPlan, r.scheduleCoverage, r.nextNode === null ? null : json(r.nextNode), version);
        r.changes.forEach((c, index) => run('INSERT INTO nextgen_change(requirement_id,seq,prior,next,occurred_at,basis_json) VALUES(?,?,?,?,?,?)',
          r.id, index, c.prior, c.next, optional(c.occurredAt), c.basis === undefined ? null : json(c.basis)));
        r.phases.forEach((phase, phaseOrd) => {
          run('INSERT INTO nextgen_phase(id,requirement_id,ord,title,kind,state,planned_date,actual_date,planned_start,planned_end,actual_start,actual_end) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
            phase.id, r.id, phaseOrd, phase.title, phase.kind, phase.state, optional(phase.plannedDate), optional(phase.actualDate),
            optional(phase.plannedWindow?.start), optional(phase.plannedWindow?.end),
            optional(phase.actualWindow?.start), optional(phase.actualWindow?.end));
          phase.tasks.forEach((task, taskOrd) => run('INSERT INTO nextgen_task(id,phase_id,requirement_id,ord,title,state,planned_date,actual_date,owner_ids_json,depends_on_json,related_document_ids_json,evidence_ids_json,agent_activity_ids_json,assignment,reference_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
            task.id, phase.id, r.id, taskOrd, task.title, task.state, optional(task.plannedDate), optional(task.actualDate), json(task.ownerIds), json(task.dependsOn), json(task.relatedDocumentIds), json(task.evidenceIds), json(task.agentActivityIds),
            optional(assignments?.get(task.id)), task.reference ? json(task.reference) : null));
        });
      }
      run('DELETE FROM nextgen_test_source');
      for (const s of observation.testSources ?? []) run('INSERT INTO nextgen_test_source VALUES(?,?,?)', s.source, s.observedAt, s.state);
      for (const e of observation.events) run(`INSERT INTO nextgen_event(id,type,at,label,requirement_id,object_id,source,
        environment,version,task_state_at_event,phase_id,target_id,attempt_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        e.id, e.type, optional(e.at), e.label, optional(e.requirementId), optional(e.objectId), optional(e.source),
        optional(e.environment), optional(e.version), optional(e.taskStateAtEvent), optional(e.phaseId),
        optional(e.targetId), optional(e.attemptId));
      for (const e of observation.evidence) run('INSERT INTO nextgen_evidence(id,requirement_id,node_id,task_id,label,observed_at,source,version) VALUES(?,?,?,?,?,?,?,?)', e.id, e.requirementId, optional(e.nodeId), optional(e.taskId), e.label, optional(e.observedAt), optional(e.source), e.version === undefined ? null : e.version);
      for (const a of observation.agentActivities) run('INSERT INTO nextgen_agent_activity(id,agent_id,agent_name,activity,at,requirement_id,object_id,status,summary) VALUES(?,?,?,?,?,?,?,?,?)', a.id, a.agentId, a.agentName, a.activity, optional(a.at), optional(a.requirementId), optional(a.objectId), a.status, a.summary);
      for (const e of observation.edges) run('INSERT INTO nextgen_edge(id,from_id,to_id,kind,label) VALUES(?,?,?,?,?)', e.id, e.from, e.to, e.kind, optional(e.label));
      run('INSERT INTO nextgen_receipt(command,digest,source_revision,version,token,committed_at) VALUES(?,?,?,?,?,?)', command, digest, sourceRevision, version, token, committedAt);
      run('INSERT INTO nextgen_snapshot_version(version,digest,source_revision,snapshot_json,created_at) VALUES(?,?,?,?,?)', version, digest, sourceRevision, json(snapshot), committedAt);
      reconcileTargets(database, version);
      if (schedule && !correction) {
        if (schedule.origin) {
          const { auditId, ...refs } = schedule.origin;
          run(`INSERT INTO nextgen_schedule_origin(workspace_version,source_revision,source_digest,audit_id,binding,generation,refs_json)
            VALUES(?,?,?,?,?,?,?)`, version, schedule.cursor.revision, schedule.cursor.digest, auditId, schedule.cursor.stream,
            schedule.generation, json({ format: 1, ...refs, ...(installation && {
              instanceId: personal!.instanceId, epoch: m.epoch, version: installation.read().version,
              profileDigest: installation.installed(installation.read().version)!.digest
            }) }));
        }
        const pending = checkpoint?.pendingThrough;
        const cursor = pending && pending > schedule.cursor.revision
          ? { ...schedule.cursor, pendingThrough: pending } : schedule.cursor;
        run("INSERT INTO nextgen_meta(key,value) VALUES('r101Source',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
          json(cursor));
      }
      for (const [key, value] of Object.entries({ version: String(version), sourceRevision: String(sourceRevision), digest, command, committedAt })) {
        run('UPDATE nextgen_meta SET value = ? WHERE key = ?', value, key);
      }
      if (review && schedule) {
        const basis = review.basis();
        if (!basis || basis.epoch !== expectedEpoch || basis.generation !== input.generation) throw Error('Lost access');
        if (!caseBefore && schedule.origin && schedule.cursor.revision === 7) {
          review.append('observe', { revision: 1, phase: 'available', base: version, first: schedule.cursor.digest,
            reported: false, diagnostic: false }, basis, token);
        } else if (schedule.review) {
          // Read back both representations under the owner lock. A mismatch
          // rolls back the new facts, guard, cursor, unread and receipt together.
          const row = loadRequirement('R-101');
          const saved = readCurrentSnapshot()?.requirements.find(r => r.id === 'R-101');
          const prior = readVersion(m.version)?.requirements.find(r => r.id === 'R-101');
          const count = correction ? 0 : 1;
          const change = row?.changes[0];
          if (!row || !saved || !prior || row.changes.length !== count || saved.changes.length !== count ||
              row.currentPlan !== saved.currentPlan || row.originalPlan !== prior.originalPlan ||
              (correction ? row.currentPlan !== prior.originalPlan || prior.changes.length !== 1 ||
                !!one("SELECT 1 FROM nextgen_unread WHERE kind='change'") :
                change?.prior !== prior.currentPlan || change?.next !== row.currentPlan ||
                change?.basis?.id !== schedule.origin?.auditId || saved.changes[0].basis?.id !== change?.basis?.id ||
                one("SELECT count(*) AS n FROM nextgen_unread WHERE kind='change'").n !== 1))
            throw Error('Schedule projection mismatch');
          review.append(schedule.review.action, schedule.review.record, basis, token);
        }
      }
      if (observation.repository) {
        if (!input.repositoryCheck || observation.repository.accessEpoch !== m.epoch)
          throw Error('Missing repository check');
        saveVerification(input.repositoryCheck, m, version, digest);
      }
      database.exec('COMMIT');
      const change: NextGenStoreChange = { type: 'commit', version, digest, sourceRevision };
      for (const listener of [...listeners]) { try { listener(change); } catch { /* observers are isolated */ } }
      return { status: 'ok', command, digest, token, replayed: false, version, sourceRevision };
    } catch {
      try { if (database.isTransaction !== false) database.exec('ROLLBACK'); } catch { /* already rolled back */ }
      return { status: 'unavailable' };
    }
  }

  // This checkpoint belongs to the calendar reader only. Never touch the
  // workspace version, attention frontier, source receipts or business history.
  type CalendarScope = Readonly<{ subject: string; generation: number; key: string }>;
  const calendarRow = ({ subject, generation, key }: CalendarScope) =>
    one('SELECT revision, reading FROM nextgen_calendar WHERE subject=? AND generation=? AND binding=?', subject, generation, key);
  const calendarCheckpoint = (scope: CalendarScope): NextGenCalendarReading | undefined => {
    const row = calendarRow(scope);
    return row && JSON.parse(row.reading);
  };
  const forgetCalendar = ({ subject, generation, key }: CalendarScope) =>
    run('DELETE FROM nextgen_calendar WHERE subject=? AND generation=? AND binding=?', subject, generation, key);
  const calendarAllowed = () => !installation || (installation.active() && installation.read().calendar);
  function commitCalendar(scope: CalendarScope, reading: NextGenCalendarReading) {
    try {
      database.exec('BEGIN IMMEDIATE');
      const grant = getGrant(scope.subject);
      if (!grant?.active || grant.generation !== scope.generation || !calendarAllowed()) {
        database.exec('ROLLBACK');
        return 'revoked';
      }
      const previous = calendarRow(scope);
      const content = json(reading);
      if (previous && previous.revision >= reading.revision) {
        database.exec('COMMIT');
        if (previous.revision > reading.revision) return 'stale';
        return previous.reading === content ? 'replayed' : 'conflict';
      }
      run(`INSERT INTO nextgen_calendar(subject,generation,binding,revision,reading) VALUES(?,?,?,?,?)
           ON CONFLICT(subject) DO UPDATE SET generation=excluded.generation,binding=excluded.binding,
             revision=excluded.revision,reading=excluded.reading`,
        scope.subject, scope.generation, scope.key, reading.revision, content);
      database.exec('COMMIT');
      return 'ok';
    } catch {
      if (database.isTransaction !== false) try { database.exec('ROLLBACK'); } catch { /* already closed */ }
      return 'unavailable';
    }
  }

  function revoke(subject: string): NextGenGrantResult {
    if (subject !== principal) return { status: 'invalid' };
    if (revoking) return { status: 'unavailable' };
    // Fence every consumer and cancel outstanding reads synchronously, even
    // if obtaining the write lock or persisting the revocation later fails.
    denied = revoking = true;
    const generation = lastGeneration + 1;
    for (const listener of [...listeners]) { try { listener({ type: 'revoke', subject, generation }); } catch { /* isolated */ } }
    try {
      if (installation) {
        const state = installation.change({ operation: 'revoke', id: globalThis.crypto.randomUUID(),
          revision: installation.read().revision });
        lastGeneration = state.generation;
        denied = false;
        return { status: 'ok', authGeneration: state.generation };
      }
      database.exec('BEGIN IMMEDIATE');
      run('DELETE FROM nextgen_unread WHERE subject=?', subject);
      run('DELETE FROM nextgen_calendar WHERE subject=?', subject);
      const update = run('UPDATE nextgen_grant SET active = 0, generation = ?, updated_at = ? WHERE subject = ? AND generation=?',
        generation, INITIAL_AT, subject, lastGeneration);
      if (update.changes !== 1) throw new Error('Grant changed');
      database.exec('COMMIT');
      lastGeneration = generation;
      return { status: 'ok', authGeneration: generation };
    } catch { try { if (database.isTransaction !== false) database.exec('ROLLBACK'); } catch { /* ignore */ } return { status: 'unavailable' }; }
    finally { revoking = false; }
  }
  function grant(subject: string): NextGenGrantResult {
    if (installation || subject !== 'A') return { status: 'invalid' };
    if (revoking) return { status: 'unavailable' };
    try {
      database.exec('BEGIN IMMEDIATE');
      const current = one('SELECT active, generation FROM nextgen_grant WHERE subject = ?', subject);
      if (!current) { database.exec('ROLLBACK'); return { status: 'invalid' }; }
      // Another open DSH tab may have already restored this grant.
      // A delayed duplicate must not retire its observer or erase readings.
      if (current.active === 1 && !denied && getMetaValue(guard) === owner) {
        database.exec('COMMIT');
        return { status: 'ok', authGeneration: current.generation };
      }
      const generation = current.generation + 1;
      run('DELETE FROM nextgen_unread WHERE subject=?', subject);
      run('DELETE FROM nextgen_calendar WHERE subject=?', subject);
      run('INSERT INTO nextgen_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', guard, owner);
      const update = run('UPDATE nextgen_grant SET active = 1, generation = ?, updated_at = ? WHERE subject = ?', generation, INITIAL_AT, subject);
      if (update.changes !== 1 || getMetaValue(guard) !== owner) throw new Error('Grant unavailable');
      database.exec('COMMIT');
      lastGeneration = generation;
      denied = false;
      for (const listener of [...listeners]) { try { listener({ type: 'grant', subject, generation }); } catch { /* isolated */ } }
      return { status: 'ok', authGeneration: generation };
    } catch { try { if (database.isTransaction !== false) database.exec('ROLLBACK'); } catch { /* ignore */ } return { status: 'unavailable' }; }
  }

  const readEdge = (row: any): NextGenEdge => ({ id: row.id, from: row.from_id, to: row.to_id, kind: row.kind, ...(row.label !== null ? { label: row.label } : {}) });
  function readEvent(row: any) {
    return { id: row.id, type: row.type, label: row.label,
      ...(row.at != null ? { at: row.at } : {}),
      ...(row.requirement_id != null ? { requirementId: row.requirement_id } : {}),
      ...(row.object_id != null ? { objectId: row.object_id } : {}),
      ...(row.source != null ? { source: row.source } : {}),
      ...(row.phase_id != null ? { phaseId: row.phase_id } : {}),
      ...(row.target_id != null ? { targetId: row.target_id } : {}),
      ...(row.attempt_id != null ? { attemptId: row.attempt_id } : {}),
      ...(row.task_state_at_event != null ? { taskStateAtEvent: row.task_state_at_event } : {}),
      ...(row.environment != null ? { environment: row.environment } : {}),
      ...(row.version != null ? { version: row.version } : {}) };
  }
  function loadRequirement(requirementId: string): NextGenRequirement | undefined {
    const r = one('SELECT * FROM nextgen_requirement WHERE id = ?', requirementId);
    if (!r) return undefined;
    const changes: NextGenChange[] = all('SELECT prior, next, occurred_at, basis_json FROM nextgen_change WHERE requirement_id = ? ORDER BY seq', requirementId).map(row => Object.freeze({
      prior: row.prior, next: row.next, ...(row.occurred_at !== null ? { occurredAt: row.occurred_at } : {}), ...(row.basis_json !== null ? { basis: parse<any>(row.basis_json, undefined) } : {})
    }));
    const tasksByPhase = new Map<string, NextGenTask[]>();
    for (const row of all('SELECT * FROM nextgen_task WHERE requirement_id = ? ORDER BY phase_id, ord', requirementId)) {
      const task: NextGenTask = Object.freeze({
        id: row.id, phaseId: row.phase_id, requirementId: row.requirement_id, title: row.title, state: row.state,
        ...(row.reference_json !== null && { reference: Object.freeze(JSON.parse(row.reference_json)) }),
        ...(row.planned_date !== null ? { plannedDate: row.planned_date } : {}), ...(row.actual_date !== null ? { actualDate: row.actual_date } : {}),
        ownerIds: parse(row.owner_ids_json, []), dependsOn: parse(row.depends_on_json, []), relatedDocumentIds: parse(row.related_document_ids_json, []),
        evidenceIds: parse(row.evidence_ids_json, []), agentActivityIds: parse(row.agent_activity_ids_json, [])
      });
      const list = tasksByPhase.get(row.phase_id) ?? []; list.push(task); tasksByPhase.set(row.phase_id, list);
    }
    const phases: NextGenPhase[] = all('SELECT * FROM nextgen_phase WHERE requirement_id = ? ORDER BY ord', requirementId).map(row => Object.freeze({
      id: row.id, requirementId: row.requirement_id, title: row.title, kind: row.kind, state: row.state,
      ...(row.planned_date !== null ? { plannedDate: row.planned_date } : {}), ...(row.actual_date !== null ? { actualDate: row.actual_date } : {}),
      ...phaseWindows(row),
      tasks: Object.freeze(tasksByPhase.get(row.id) ?? [])
    }));
    const requirement: NextGenRequirement = Object.freeze({
      id: r.id, title: r.title, lifecycle: r.lifecycle, coverage: r.coverage, limitations: parse(r.limitations_json, []),
      originalPlan: r.original_plan, currentPlan: r.current_plan, scheduleCoverage: r.schedule_coverage,
      changes: Object.freeze(changes), nextNode: r.next_node_json === null ? null : parse<any>(r.next_node_json, null), phases: Object.freeze(phases)
    });
    return requirement;
  }

  type BranchSelector = Extract<NextGenQuery, { kind: 'requirement' | 'task' | 'task-document' }>;
  function branch(requirement: NextGenRequirement, selector: BranchSelector) {
    const { id: requirementId, phases } = requirement;
    const phaseIds = phases.map(p => p.id); const taskIds = phases.flatMap(p => p.tasks.map(t => t.id));
    const anchors = new Set([requirementId, ...phaseIds, ...taskIds]);
    const roots = json([...anchors]);
    // Follow an explicit constraint from a root once. Never fan out again
    // through a shared owner, document, service or another requirement.
    const direct = all(`SELECT * FROM nextgen_edge WHERE from_id IN (SELECT value FROM json_each(?))
      OR to_id IN (SELECT value FROM json_each(?)) ORDER BY rowid`, roots, roots);
    const references = new Set<string>();
    for (const edge of direct) references.add(anchors.has(edge.from_id) ? edge.to_id : edge.from_id);
    for (const phase of phases) for (const task of phase.tasks) {
      for (const owner of task.ownerIds) references.add(owner);
      for (const doc of task.relatedDocumentIds) references.add(doc);
    }
    const ids = json([...references]);
    const people = all('SELECT * FROM nextgen_person WHERE id IN (SELECT value FROM json_each(?)) ORDER BY rowid', ids)
      .map(row => ({ id: row.id, name: row.name, role: row.role, title: row.title, ...(row.team !== null ? { team: row.team } : {}) }));
    const systems = all('SELECT * FROM nextgen_system WHERE id IN (SELECT value FROM json_each(?)) ORDER BY rowid', ids)
      .map(row => ({ id: row.id, name: row.name, kind: row.kind }));
    // A task outline never joins the text table. For a follow-up fetch,
    // only the requested edition can supply a body in this read transaction.
    const columns = selector.kind === 'task' ? 'SELECT d.*, NULL AS content FROM nextgen_document d'
      : selector.kind === 'task-document' ? documentRows + ' AND t.document_id=?' : documentRows;
    const args = selector.kind === 'task-document' ? [selector.documentId, ids, roots] : [ids, roots];
    const documents = all(columns + `
      WHERE d.id IN (SELECT value FROM json_each(?))
         OR EXISTS (SELECT 1 FROM json_each(d.links_json) WHERE value IN (SELECT value FROM json_each(?)))
      ORDER BY d.rowid`, ...args).map(document);
    // Explicit ownership wins. For unassigned records follow an identified
    // local object, or the direct edge when there is no object attribution.
    const attribution = `WHERE requirement_id = ?
      OR (requirement_id IS NULL AND (object_id IN (SELECT value FROM json_each(?))
        OR (object_id IS NULL AND id IN (SELECT value FROM json_each(?))))) ORDER BY rowid`;
    const events = all('SELECT * FROM nextgen_event ' + attribution, requirementId, roots, ids).map(readEvent);
    const evidence = all('SELECT * FROM nextgen_evidence WHERE requirement_id = ?', requirementId).map(row => ({ id: row.id, requirementId: row.requirement_id, ...(row.node_id !== null ? { nodeId: row.node_id } : {}), ...(row.task_id !== null ? { taskId: row.task_id } : {}), label: row.label, ...(row.observed_at !== null ? { observedAt: row.observed_at } : {}), ...(row.source !== null ? { source: row.source } : {}), ...(row.version !== null ? { version: row.version } : {}) }));
    const agentActivities = all('SELECT * FROM nextgen_agent_activity ' + attribution, requirementId, roots, ids)
      .map(row => ({ id: row.id, agentId: row.agent_id, agentName: row.agent_name, activity: row.activity, ...(row.at !== null ? { at: row.at } : {}), ...(row.requirement_id !== null ? { requirementId: row.requirement_id } : {}), ...(row.object_id !== null ? { objectId: row.object_id } : {}), status: row.status, summary: row.summary }));
    // Keep paths such as activity → design and report → test result when
    // both endpoints already belong here. No additional object is admitted.
    const materials = [...documents, ...events, ...evidence, ...agentActivities].map(item => item.id);
    const local = new Set([...materials, ...people.map(p => p.id), ...systems.map(s => s.id)]);
    const evidenceLinks = materials.length ? all(`SELECT * FROM nextgen_edge
      WHERE from_id IN (SELECT value FROM json_each(?)) OR to_id IN (SELECT value FROM json_each(?))
      ORDER BY rowid`, json(materials), json(materials))
      .filter(e => local.has(e.from_id) && local.has(e.to_id)) : [];
    const edges: NextGenEdge[] = [...direct, ...evidenceLinks].map(readEdge);
    const testSources = all(`SELECT source, observed_at AS observedAt, state FROM nextgen_test_source
      WHERE source IN (SELECT source FROM nextgen_event WHERE requirement_id=? AND type IN ('test-failed','test-passed'))`,
      requirementId);
    return { requirement, related: { people, documents, systems, events, evidence, agentActivities, edges,
      ...(testSources.length && { testSources }) }, edges };
  }
  // All normalized rows and the source time must come from one SQLite read
  // snapshot even if another trusted handle advances the portfolio.
  function readRequirementScoped(selector: BranchSelector, subject: string, generation: number) {
    database.exec('BEGIN');
    try {
      const grant = getGrant(subject);
      if (!grant?.active || grant.generation !== generation) return { status: 'grant-required' } as const;
      const m = meta();
      if (selector.kind === 'task-document' && selector.digest !== m.digest)
        return { status: 'basis-changed' } as const;
      const id = selector.kind === 'requirement' ? selector.requirementId
        : one('SELECT requirement_id FROM nextgen_task WHERE id=?', selector.taskId)?.requirement_id;
      const requirement = typeof id === 'string' ? loadRequirement(id) : undefined;
      if (!requirement) return { status: 'not-found' } as const;
      const record = one(`SELECT json_extract(snapshot_json, '$.observedAt') AS observedAt,
        json_extract(snapshot_json, '$.businessTimeZone') AS businessTimeZone
        FROM nextgen_snapshot_version WHERE version=? AND digest=? AND source_revision=?`,
        m.version, m.digest, m.sourceRevision);
      if (!record?.observedAt || !record.businessTimeZone) return { status: 'unavailable' } as const;
      return {
        status: 'ok', ...branch(requirement, selector), version: m.version, digest: m.digest, sourceRevision: m.sourceRevision,
        ...(taskTrial && selector.kind === 'requirement' && id === 'R-101' && { taskSources: taskStatus(m.version) }),
        observedAt: String(record.observedAt), businessTimeZone: String(record.businessTimeZone)
      } as const;
    } finally { database.exec('ROLLBACK'); }
  }
  function loadObject(id: string): any | undefined {
    const req = loadRequirement(id);
    if (req) return req;
    const phase = one('SELECT * FROM nextgen_phase WHERE id = ?', id);
    if (phase) return { objectType: 'phase', id: phase.id, requirementId: phase.requirement_id, title: phase.title, kind: phase.kind, state: phase.state, ...phaseWindows(phase), ...(phase.planned_date !== null ? { plannedDate: phase.planned_date } : {}), ...(phase.actual_date !== null ? { actualDate: phase.actual_date } : {}) };
    const task = one('SELECT * FROM nextgen_task WHERE id = ?', id);
    if (task) return { objectType: 'task', id: task.id, phaseId: task.phase_id, requirementId: task.requirement_id, title: task.title, state: task.state, ...(task.reference_json && { reference: JSON.parse(task.reference_json) }), ...(task.planned_date !== null ? { plannedDate: task.planned_date } : {}), ...(task.actual_date !== null ? { actualDate: task.actual_date } : {}), ownerIds: parse(task.owner_ids_json, []), dependsOn: parse(task.depends_on_json, []), relatedDocumentIds: parse(task.related_document_ids_json, []), evidenceIds: parse(task.evidence_ids_json, []), agentActivityIds: parse(task.agent_activity_ids_json, []) };
    const person = one('SELECT * FROM nextgen_person WHERE id = ?', id); if (person) return { objectType: 'person', id: person.id, name: person.name, role: person.role, title: person.title, ...(person.team !== null ? { team: person.team } : {}) };
    const doc = one(documentRows + ' WHERE d.id = ?', id);
    if (doc) return { objectType: 'document', ...document(doc) };
    const sys = one('SELECT * FROM nextgen_system WHERE id = ?', id); if (sys) return { objectType: 'system', id: sys.id, name: sys.name, kind: sys.kind };
    const event = one('SELECT * FROM nextgen_event WHERE id = ?', id); if (event) return { objectType: 'event', ...readEvent(event) };
    const evid = one('SELECT * FROM nextgen_evidence WHERE id = ?', id); if (evid) return { objectType: 'evidence', id: evid.id, requirementId: evid.requirement_id, ...(evid.node_id !== null ? { nodeId: evid.node_id } : {}), ...(evid.task_id !== null ? { taskId: evid.task_id } : {}), label: evid.label, ...(evid.observed_at !== null ? { observedAt: evid.observed_at } : {}), ...(evid.source !== null ? { source: evid.source } : {}), ...(evid.version !== null ? { version: evid.version } : {}) };
    const agent = one('SELECT * FROM nextgen_agent_activity WHERE id = ?', id); if (agent) return { objectType: 'agentActivity', id: agent.id, agentId: agent.agent_id, agentName: agent.agent_name, activity: agent.activity, ...(agent.at !== null ? { at: agent.at } : {}), ...(agent.requirement_id !== null ? { requirementId: agent.requirement_id } : {}), ...(agent.object_id !== null ? { objectId: agent.object_id } : {}), status: agent.status, summary: agent.summary };
    return undefined;
  }
  function readNeighborhood(rootId: string, depth: number): { root: string; depth: number; objects: readonly unknown[]; edges: readonly NextGenEdge[] } | undefined {
    if (!loadObject(rootId)) return undefined;
    const seenNodes = new Set([rootId]);
    const edges = new Map<string, NextGenEdge>();
    let frontier = [rootId];
    for (let step = 0; step < depth && frontier.length; step++) {
      const next: string[] = [];
      const visit = (id: string) => { if (!seenNodes.has(id)) { seenNodes.add(id); next.push(id); } };
      const batch = json(frontier);
      const nearby = all(documentRefs + `
        SELECT doc, anchor FROM refs WHERE anchor IN (SELECT value FROM json_each(?))
          OR doc IN (SELECT value FROM json_each(?))`, batch, batch);
      for (const ref of nearby) { visit(ref.doc); visit(ref.anchor); }
      for (const row of all(`SELECT * FROM nextgen_edge WHERE from_id IN (SELECT value FROM json_each(?))
          OR to_id IN (SELECT value FROM json_each(?))`, batch, batch)) {
        edges.set(row.id, readEdge(row));
        visit(row.from_id);
        visit(row.to_id);
      }
      frontier = next;
    }
    const objects: unknown[] = []; for (const id of seenNodes) { const obj = loadObject(id); if (obj) objects.push(obj); }
    return { root: rootId, depth, objects, edges: [...edges.values()] };
  }

  function subscribe(listener: (change: NextGenStoreChange) => void): () => void {
    listeners.add(listener); return () => { listeners.delete(listener); };
  }
  function close() {
    try {
      if (!denied && !review?.failed()) run('DELETE FROM nextgen_meta WHERE key=? AND value=?', guard, owner);
    } finally { try { database.close(); } finally { releaseLease?.(); } }
  }
  const personalControl = installation && {
    read: installation.read, installed: installation.installed,
    sessions: (namespace: string) => getGrant(principal)?.active
      ? linkedSessions(database, principal, meta().epoch, namespace) : [],
    change(input: Parameters<typeof installation.change>[0]) {
      if (denied || revoking || getMetaValue(guard) !== owner) throw new Error('Grant unavailable');
      const state = installation.change(input);
      lastGeneration = state.generation;
      const event: NextGenStoreChange = input.calendar !== undefined
        ? { type: 'calendar-access', subject: principal }
        : { type: getGrant(principal)?.active ? 'grant' : 'revoke', subject: principal, generation: state.generation };
      for (const listener of [...listeners]) { try { listener(event); } catch { /* independent consumers */ } }
      return state;
    }
  };
  const sessions = sessionRecords(database, owner, (s, version) => {
    const grant = getGrant(s.subject);
    return !!grant?.active && grant.generation === s.generation && (version === undefined || version === meta().version);
  });
  return { principal, personalControl, review, repositoryVerification, confirmRepository, recordRepositoryClock, calendarAllowed, meta, getGrant, sessions, scheduleCursor, hasScheduleConflict, recordScheduleGap, scheduleDelay, deferSchedule, calendarCheckpoint, commitCalendar, forgetCalendar, taskCheckpoint, taskStatus, unread, markSeen, readVersion, readCurrentSnapshot, applyObservation, revoke, grant, readRequirementScoped, readNeighborhood, subscribe, close };
}
export type NextGenStore = ReturnType<typeof createNextGenStore>;
