// Synthetic NextGen trial, calendar subscription, and repository observation contracts.
// Leaf contract module (depends only on ./sources.ts) re-exported by ./nextgen.ts.

import type { SourceUnitIdentity } from './sources.ts';

export type NextGenCoverage = 'complete' | 'partial' | 'unknown';
export type NextGenTaskState = 'planned' | 'ready' | 'active' | 'blocked' | 'done' | 'cancelled' | 'unknown';

/** Approved display fields. Neither field is an object or permission key. */
export type TaskReference = Readonly<{
  source: string;
  number: string;
  revision?: number;
  stale?: true;
  lastState?: NextGenTaskState;
}>;

// Internal to the isolated synthetic host. The two collection ports are
// pinned by composition and never deserialized from a client or source page.
export type TaskSource = 'harbour' | 'meadow';
export type TaskReadRequest = Readonly<{
  after?: number;
  signal: AbortSignal;
  /** Only a trusted port can report a transport outage. Data and cancellation cannot. */
  unavailable(): never;
}>;
export type TaskReader = { read(request: TaskReadRequest): unknown };
/** Keep the original synchronous sample fixtures usable during migration. */
export type TaskReaders = Readonly<Record<TaskSource, TaskReader | ((sample: number) => unknown)>>;
/** The source checkpoint and its first durable receipt survive a connection change. */
export type TaskSourceStatus = Readonly<{
  source: string;
  state: 'current' | 'unavailable';
  changedIn: number;
  revision?: number;
  receivedIn?: number;
  coverage: 'observed' | 'missing' | 'withdrawn' | 'unknown';
}>;
export type TaskRead = Readonly<{
  unit: string;
  revision: number;
  items: readonly Readonly<{
    id: string;
    sourceKey: string;
    slot: string;
    relation: string;
    phase: string;
    withdrawn: boolean;
    reference: TaskReference;
    title: string;
    state: NextGenTaskState;
  }>[];
}>;

/** Authorized, local state of the bounded R-101 review. Never a source fact. */
export type ScheduleReview = Readonly<{
  revision: number;
  phase: 'available' | 'pending' | 'quarantined' | 'approved' | 'restored' | 'resuming' | 'verified';
  reported: boolean;
  diagnostic: boolean;
  /** Only the live workspace can submit a discrepancy against this consent period. */
  reportReceipt?: string;
}>;

export type NextGenCalendarDay = Readonly<{
  date: string;
  kind: 'holiday' | 'workday';
  label: string;
}>;

/** Read-only subscription entries. They are not requirement events. */
export type NextGenCalendarEntry = Readonly<{ date: string; label: string; time?: string }>;

/** A calendar read replaces exactly one approved interval. The adapter
 * supplies days, never a rescheduled requirement or an access decision. */
export type NextGenCalendarWindow = Readonly<{ businessTimeZone: string; from: string; through: string }>;
export type NextGenCalendarReading = NextGenCalendarWindow & Readonly<{
  revision: number;
  observedAt: string;
  days: readonly NextGenCalendarDay[];
  entries?: readonly NextGenCalendarEntry[];
}>;
export type NextGenCalendarObservation = NextGenCalendarReading & Readonly<{
  schema: 'worknerve.nextgen.calendar.v1';
  unit: SourceUnitIdentity;
  accountBinding: string;
  coverage: NextGenCoverage;
  mode: 'replace-window';
}>;

/** Internal trusted assembly only. A notification is a hint to read the
 * pinned source again. No URL, credential or source selector comes from DSH. */
export type NextGenCalendarSubscription = NextGenCalendarWindow & Readonly<{
  subject: string;
  unit: SourceUnitIdentity;
  accountBinding: string;
  label: string;
  /** Address fingerprint only. The URL and tokens stay in the trusted reader. */
  resourceKey?: string;
  versioning?: 'source' | 'content';
  read(request: Readonly<{ signal: AbortSignal; checkpoint: number }>): Promise<unknown>;
  /** Keep upstream notifications separate from an explicit local refresh.
   * Two-argument readers can continue to use the ordinary hint path. */
  watch(changed: () => Promise<void>, withdrawn: () => void, refresh?: () => Promise<void>): () => void;
}>;

/** Only the current grant receives this projection. Its sequence can advance
 * independently of both the source revision and the business version. */
export type NextGenWorkCalendar =
  | Readonly<{ state: 'unavailable'; sequence: number }>
  | (NextGenCalendarReading & Readonly<{ state: 'current'; sequence: number; label: string }>);

/** A bounded observation of the maintained repository. Issue identity and
 * official state do not depend on membership in the private Project. */
export type ProjectValue = Readonly<{ field: string; value: string | null; option?: string }>;
export type RepositoryIssue = Readonly<{
  id: string;
  number: number;
  title: string;
  state: 'OPEN' | 'CLOSED';
  reason: string | null;
  updatedAt: string;
  createdAt: string;
  closedAt: string | null;
  project?: Readonly<{ id: string; archived: boolean; fields: Readonly<Record<string, ProjectValue>> }>;
  children: readonly Readonly<{ id: string; number: number; relation: 'native' | 'historical' | 'current' }>[];
}>;
export type RepositoryRun = Readonly<{
  source: 'suite' | 'run';
  id: number;
  attempt: number;
  workflow: number;
  name: string;
  sha: string;
  event: string;
  status: string;
  conclusion: string | null;
  updatedAt: string;
}>;
export type RepositoryPull = Readonly<{
  id: string;
  number: number;
  title: string;
  state: 'OPEN' | 'MERGED' | 'CLOSED';
  draft: boolean;
  head: string;
  merge: string | null;
  mergedAt: string | null;
  updatedAt: string;
  refs: readonly number[];
}>;
export type RepositoryObservation = Readonly<{
  repo: 'LordVenatagon/dsh-worknerve';
  databaseId: 1485374853;
  issues: readonly RepositoryIssue[];
  pulls: readonly RepositoryPull[];
  runs: readonly RepositoryRun[];
  coverage: Readonly<{
    history: boolean;
    issuesTotal: number;
    excludedIssues: readonly number[];
    excludedPulls: readonly number[];
  }>;
  openTotal: number;
  pullsTotal: number;
  missingRuns: readonly string[];
  pending: boolean;
}>;
export type RepositoryChange = Readonly<{
  issue: string;
  field: string;
  prior: string;
  next: string;
  previousObservation: string;
  observation: string;
}>;
export type RepositoryView = RepositoryObservation & Readonly<{
  changes: readonly RepositoryChange[];
  /** A local authorization fence. It is independent of native source IDs. */
  accessEpoch: number;
}>;
