// Additive NextGen Workspace contracts. This is a separate synthetic portfolio
// domain used for spatial business exploration; it does not change the legacy
// R-101 timeline DTO, capability, routes or database.

import type { SourceUnitIdentity } from './sources.ts';
// Narrow DTOs for the synthetic DSH integration. These types are local to
// NextGen and do not extend rc.2, its authority model or its activity schema.

export type BusinessTarget = Readonly<{
  kind: 'requirement' | 'phase' | 'task';
  requirementId: string;
  id: string;
}>;
/** Optional display grouping for a NextGen client composition. References
 * are resolved against the viewer's current projection. This type is not a
 * snapshot field, a transport extension, or a way to supply facts or code.
 * Keep a shared document's requirement context in each reference. */
export type NextGenMapLayer = Readonly<{
  id: string;
  label: string;
  targets: readonly Readonly<{
    requirementId: string;
    kind: 'task' | 'document' | 'event' | 'evidence' | 'activity';
    id: string;
  }>[];
}>;

export type NativeAddress = Readonly<{ workspaceId: string; sessionId: string }>;
export type VerifiedSession = NativeAddress & Readonly<{ namespace: string; createdAt: number }>;
export type BindingAction = 'attach' | 'focus' | 'clear' | 'detach';
export type NativeOutcome = 'running' | 'completed' | 'failed' | 'cancelled' | 'unknown';
export type NativeObservation = 'observed' | 'unknown';
export type NativeActivity = Readonly<{
  start: number; turn: number; state: NativeOutcome;
  observedAt: string; observation: NativeObservation; endReason?: Exclude<NativeOutcome, 'running'>;
  readVersion?: number;
}>;
/** Approved display fields. Neither field is an object or permission key. */
export type TaskReference = Readonly<{ source: string; number: string; revision?: number;
  stale?: true; lastState?: NextGenTaskState }>;
export type BindingLabel = BusinessTarget & Readonly<{ title: string; requirement: string; reference?: TaskReference }>;

// Internal to the isolated synthetic host. The two collection ports are
// pinned by composition and never deserialized from a client or source page.
export type TaskSource = 'harbour' | 'meadow';
export type TaskReadRequest = Readonly<{
  after?: number; signal: AbortSignal;
  /** Only a trusted port can report a transport outage. Data and cancellation cannot. */
  unavailable(): never;
}>;
export type TaskReader = { read(request: TaskReadRequest): unknown };
/** Keep the original synchronous sample fixtures usable during migration. */
export type TaskReaders = Readonly<Record<TaskSource, TaskReader | ((sample: number) => unknown)>>;
/** The source checkpoint and its first durable receipt survive a connection change. */
export type TaskSourceStatus = Readonly<{
  source: string; state: 'current' | 'unavailable'; changedIn: number;
  revision?: number; receivedIn?: number;
  coverage: 'observed' | 'missing' | 'withdrawn' | 'unknown';
}>;
export type TaskRead = Readonly<{
  unit: string; revision: number;
  items: readonly Readonly<{
    id: string; sourceKey: string; slot: string; relation: string; phase: string; withdrawn: boolean;
    reference: TaskReference; title: string; state: NextGenTaskState;
  }>[];
}>;
export type NativeLink = BindingLabel & Readonly<{
  primary: boolean; activities: readonly NativeActivity[];
}>;
export type BindingPage = Readonly<{
  revision: number; generation: number; version: number;
  taskSources?: readonly TaskSourceStatus[];
  links: readonly NativeLink[];
  related: readonly (NativeAddress & Pick<NativeLink, 'primary' | 'activities'>)[];
  target?: BindingLabel;
  /** Only for a new target. Derived from visible choices and the public revision. */
  additionLimit?: 'release' | 'full';
}>;
/** Authorized, local state of the bounded R-101 review. Never a source fact. */
export type ScheduleReview = Readonly<{
  revision: number;
  phase: 'available' | 'pending' | 'quarantined' | 'approved' | 'restored' | 'resuming' | 'verified';
  reported: boolean; diagnostic: boolean;
  /** Only the live workspace can submit a discrepancy against this consent period. */
  reportReceipt?: string;
}>;
export type WorkSummary = Readonly<{
  scheduleReview?: ScheduleReview;
  /** Only the selected verification or its explicitly declared tests. */
  verification?: Readonly<{
    total: number; passed: number; omitted: number;
    items: readonly Readonly<{
      taskId: string; phaseId: string;
      result: NextGenTestCheck['result']; observed: NextGenTestOutcome;
      scope?: Readonly<{
        source: string; targetId?: string; environment?: string; version?: string;
        outcome: NextGenTestCheck['scopes'][number]['outcome'];
        reason?: NextGenTestCheck['scopes'][number]['reason'];
        attempt?: string; lastFailure?: string; recovered?: true;
      }>;
    }>[];
  }>;
  target: BindingLabel; state: string; plannedDate?: string;
  currentPlan?: string; coverage: NextGenCoverage; scheduleCoverage: NextGenCoverage;
  change?: NextGenChange;
  /** Changes since the same native session/target delivery basis. */
  changes?: readonly NextGenChange[];
  changeState?: 'initial' | 'new' | 'none' | 'unknown';
  comparedWith?: number;
  changedFields?: readonly string[];
  omittedChanges?: number;
  /** Public evidence only. Project fields never enter a native turn. */
  repository?: Readonly<{
    number: number; pullRequests: readonly string[]; children: readonly number[];
    reason?: string; scope: string;
  }>;
  observedAt: string; version: number; sourceRevision: number;
}>;

/** Bounded task context handed to an already-bound native Turn. The query
 * projection is owned by Business Context and carries no document body. */
export type NativeContextResult =
  | Readonly<{ status: 'ok'; context: NextGenTaskContext }>
  | Readonly<{ status: 'unavailable'; reason: 'target-not-task' | 'not-found' | 'basis-changed' | 'budget-exceeded' | 'revoked' }>;

export type NextGenCoverage = 'complete' | 'partial' | 'unknown';
export type NextGenLifecycle = 'active' | 'completed';
export type NextGenPhaseState = 'done' | 'current' | 'next' | 'later' | 'planned' | 'unknown';
export type NextGenTaskState = 'planned' | 'ready' | 'active' | 'blocked' | 'done' | 'cancelled' | 'unknown';
export type NextGenAgentStatus = 'completed' | 'active' | 'queued' | 'failed' | 'unknown' | 'pending-confirmation';

export type NextGenBasis = Readonly<{
  id: string;
  label: string;
  observedAt?: string;
  source?: string;
  version?: number;
}>;

export type NextGenChange = Readonly<{
  prior: string;
  next: string;
  occurredAt?: string;
  basis?: NextGenBasis;
}>;

export type NextGenNextNode = Readonly<{
  id: string;
  title: string;
  plannedDate?: string;
  state?: string;
}>;

export type NextGenTask = Readonly<{
  id: string;
  reference?: TaskReference;
  phaseId: string;
  requirementId: string;
  title: string;
  state: NextGenTaskState;
  plannedDate?: string;
  actualDate?: string;
  ownerIds: readonly string[];
  dependsOn: readonly string[];
  relatedDocumentIds: readonly string[];
  evidenceIds: readonly string[];
  agentActivityIds: readonly string[];
}>;

/** First-class standalone task (rc.2 `work.task`) without requiring a parent requirement. */
export type NextGenStandaloneTask = Readonly<{
  id: string;
  reference?: TaskReference;
  taskType?: string;
  title: string;
  state: NextGenTaskState;
  plannedDate?: string;
  actualDate?: string;
  ownerIds: readonly string[];
  dependsOn: readonly string[];
  relatedDocumentIds: readonly string[];
  evidenceIds: readonly string[];
  agentActivityIds: readonly string[];
  sourceInstanceId?: string;
  groupKey?: string;
}>;

/** Field-level provenance for transparent enterprise fact attribution (T04/T06). */
export type NextGenFieldProvenance = Readonly<{
  source: string;
  observedAt: string;
  ruleVersion?: string;
  authoritative: boolean;
  conflict?: string;
}>;

/** Ambiguous or unconfirmed cross-platform correlation preserved explicitly (ADR-0005). */
export type NextGenCandidateRelation = Readonly<{
  id: string;
  fromId: string;
  toId: string;
  relationType: string;
  reason: string;
  sourceInstanceId?: string;
  groupKey?: string;
}>;

/** Host execution artifact observed from DSH native sessions (never official enterprise completion). */
export type NextGenHostArtifact = Readonly<{
  id: string;
  sessionId: string;
  workspaceId?: string;
  targetId: string;
  kind: 'branch' | 'commit' | 'pr' | 'files';
  label: string;
  ref?: string;
  observedAt: string;
}>;

/** Explicit source freshness & KnowledgeGuard partial-quarantine status (T04/T06/C08). */
export type NextGenDataQuality = Readonly<{
  freshSources: readonly string[];
  staleSources: readonly Readonly<{
    source: string;
    lastObservedAt?: string;
    reason: string;
  }>[];
  quarantinedGroups: readonly Readonly<{
    groupKey: string;
    reason: string;
    feedbackId?: string;
    quarantinedAt?: string;
  }>[];
}>;

/** Supplied by the source. Civil dates include the end day. Instants use
 * [start, end). An absent end is unknown, never "until now" or the due date. */
export type NextGenPhaseWindow = Readonly<{ start: string; end?: string }>;

export type NextGenPhase = Readonly<{
  id: string;
  requirementId: string;
  title: string;
  kind: string;
  state: NextGenPhaseState;
  plannedWindow?: NextGenPhaseWindow;
  actualWindow?: NextGenPhaseWindow;
  plannedDate?: string;
  actualDate?: string;
  tasks: readonly NextGenTask[];
}>;

export type NextGenRequirement = Readonly<{
  id: string;
  title: string;
  lifecycle: NextGenLifecycle;
  coverage: NextGenCoverage;
  limitations: readonly string[];
  originalPlan: string;
  currentPlan: string;
  scheduleCoverage: NextGenCoverage;
  changes: readonly NextGenChange[];
  nextNode: NextGenNextNode | null;
  phases: readonly NextGenPhase[];
}>;

// Check normalized facts without sorting, filling gaps or rewriting source
// coverage. Older persisted snapshots predate this admission check.
export function nextGenScheduleIssue(r: Pick<NextGenRequirement, 'scheduleCoverage' | 'originalPlan' | 'currentPlan' | 'changes'>) {
  if (r.scheduleCoverage !== 'complete') return;
  let expected = r.originalPlan, lastKnown = -Infinity;
  for (const [i, change] of r.changes.entries()) {
    if (change.prior !== expected) return { path: 'changes[' + i + '].prior', message: 'complete schedule has a gap' };
    if (change.occurredAt) {
      const instant = Date.parse(change.occurredAt);
      if (instant < lastKnown) return { path: 'changes[' + i + '].occurredAt', message: 'complete schedule is out of order' };
      lastKnown = instant;
    }
    expected = change.next;
  }
  if (expected !== r.currentPlan) return { path: 'currentPlan', message: 'complete schedule does not end at current plan' };
}

// The array index is only a locator. The exact tuple also preserves the
// encoding of existing personal receipts and tab bookmarks. A provider can
// supply missing proof later, but only one dated transition may claim it.
export function nextGenChangeKeys(r: Pick<NextGenRequirement, 'id' | 'changes'>) {
  const counts = new Map<string, number>();
  const keys = r.changes.map(c => {
    const exact = [r.id, c.basis?.id, c.occurredAt, c.prior, c.next] as const;
    const pending = [r.id, undefined, c.occurredAt, c.prior, c.next] as const;
    const key = JSON.stringify(pending);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    return { exact, pending, key };
  });
  return keys.map(({ exact, pending, key }) => ({
    exact, provisional: pending[2] !== undefined && counts.get(key) === 1 ? pending : undefined
  }));
}

export type NextGenPerson = Readonly<{
  id: string; name: string; role: string; title: string; team?: string;
}>;

export type NextGenDocument = Readonly<{
  id: string; title: string; kind: string; version: string; updatedAt?: string;
  /** Optional plain text from this document version. Absence means metadata only. */
  text?: string;
  links: readonly string[];
}>;

export type NextGenSystem = Readonly<{ id: string; name: string; kind: string }>;

export type NextGenEvent = Readonly<{
  id: string; type: string; at?: string; label: string;
  requirementId?: string; objectId?: string; source?: string;
  /** Source-reported task state at this individual progress event. */
  taskStateAtEvent?: NextGenTask['state'];
  /** Optional test execution context. Runs in different environments or
   * versions must not be merged into one another's result. */
  environment?: string; version?: string;
  /** Source-local test target and attempt. id remains the global event
   * reference used by the graph, reading receipts and historical links. */
  phaseId?: string; targetId?: string; attemptId?: string;
}>;

/** Last successful observation of this test source. A transport gap is
 * coverage information, never an additional test or a business event. */
export type NextGenTestSource = Readonly<{
  source: string; observedAt: string; state: 'current' | 'disconnected';
}>;

export type NextGenEvidence = Readonly<{
  id: string; requirementId: string; nodeId?: string; taskId?: string; label: string;
  observedAt?: string; source?: string; version?: number;
}>;

export type NextGenAgentActivity = Readonly<{
  id: string; agentId: string; agentName: string; activity: string; at?: string;
  requirementId?: string; objectId?: string; status: NextGenAgentStatus; summary: string;
}>;

export type NextGenEdge = Readonly<{
  id: string; from: string; to: string; kind: string; label?: string;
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
  revision: number; observedAt: string; days: readonly NextGenCalendarDay[];
  entries?: readonly NextGenCalendarEntry[];
}>;
export type NextGenCalendarObservation = NextGenCalendarReading & Readonly<{
  schema: 'worknerve.nextgen.calendar.v1'; unit: SourceUnitIdentity;
  accountBinding: string; coverage: NextGenCoverage; mode: 'replace-window';
}>;

/** Internal trusted assembly only. A notification is a hint to read the
 * pinned source again. No URL, credential or source selector comes from DSH. */
export type NextGenCalendarSubscription = NextGenCalendarWindow & Readonly<{
  subject: string; unit: SourceUnitIdentity; accountBinding: string; label: string;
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

/** NextGen's requirement view uses nested records for local containment.
 * Shared objects keep their identity across typed edges. This shape does
 * not prescribe an enterprise hierarchy or the Canonical storage model. */
/** A bounded observation of the maintained repository. Issue identity and
 * official state do not depend on membership in the private Project. */
export type ProjectValue = Readonly<{ field: string; value: string | null; option?: string }>;
export type RepositoryIssue = Readonly<{
  id: string; number: number; title: string; state: 'OPEN' | 'CLOSED'; reason: string | null;
  updatedAt: string; createdAt: string; closedAt: string | null;
  project?: Readonly<{ id: string; archived: boolean; fields: Readonly<Record<string, ProjectValue>> }>;
  children: readonly Readonly<{ id: string; number: number; relation: 'native' | 'historical' | 'current' }>[];
}>;
export type RepositoryRun = Readonly<{
  source: 'suite' | 'run'; id: number; attempt: number; workflow: number; name: string; sha: string;
  event: string; status: string; conclusion: string | null; updatedAt: string;
}>;
export type RepositoryPull = Readonly<{
  id: string; number: number; title: string; state: 'OPEN' | 'MERGED' | 'CLOSED';
  draft: boolean; head: string; merge: string | null; mergedAt: string | null;
  updatedAt: string; refs: readonly number[];
}>;
export type RepositoryObservation = Readonly<{
  repo: 'LordVenatagon/dsh-worknerve'; databaseId: 1485374853;
  issues: readonly RepositoryIssue[]; pulls: readonly RepositoryPull[]; runs: readonly RepositoryRun[];
  coverage: Readonly<{
    history: boolean; issuesTotal: number; excludedIssues: readonly number[]; excludedPulls: readonly number[];
  }>;
  openTotal: number; pullsTotal: number; missingRuns: readonly string[]; pending: boolean;
}>;
export type RepositoryChange = Readonly<{
  issue: string; field: string; prior: string; next: string;
  previousObservation: string; observation: string;
}>;
export type RepositoryView = RepositoryObservation & Readonly<{
  changes: readonly RepositoryChange[];
  /** A local authorization fence. It is independent of native source IDs. */
  accessEpoch: number;
}>;

export type NextGenSourceSnapshot = Readonly<{
  schema: 'worknerve.nextgen.source.v1';
  sourceRevision: number;
  observedAt: string;
  businessTimeZone: string;
  /** Provider-declared exceptions for display. They never shift a plan or change the counting policy. */
  calendar?: readonly NextGenCalendarDay[];
  requirements: readonly NextGenRequirement[];
  /** First-class standalone tasks without any fabricated parent requirement shell (ADR-0005 §6). */
  standaloneTasks?: readonly NextGenStandaloneTask[];
  people: readonly NextGenPerson[];
  documents: readonly NextGenDocument[];
  systems: readonly NextGenSystem[];
  testSources?: readonly NextGenTestSource[];
  events: readonly NextGenEvent[];
  evidence: readonly NextGenEvidence[];
  agentActivities: readonly NextGenAgentActivity[];
  edges: readonly NextGenEdge[];
  /** Optional explicit freshness and KnowledgeGuard partial-quarantine markers. */
  dataQuality?: NextGenDataQuality;
  /** Optional ambiguous candidate relations preserved without forcing false links. */
  candidateRelations?: readonly NextGenCandidateRelation[];
  /** Optional attribute-level provenance keyed by `<entityId>.<field>` or `<entityId>`. */
  provenance?: Readonly<Record<string, NextGenFieldProvenance>>;
  /** Optional host execution artifacts observed from bound DSH sessions. */
  hostArtifacts?: readonly NextGenHostArtifact[];
}>;

export type NextGenWorkspaceStats = Readonly<{
  requirements: number; activeRequirements: number; completedRequirements: number;
  phases: number; tasks: number; standaloneTasks?: number; people: number; documents: number; systems: number;
  events: number; evidence: number; agentActivities: number; edges: number;
}>;

/** Canonical validated observation (before trusted version/digest envelope). */
export type NextGenWorkspaceObservation = Readonly<Omit<NextGenSourceSnapshot, 'schema'> & {
  taskSources?: readonly TaskSourceStatus[];
  /** Digest of the unchanged requirement stream before task composition. */
  taskBaseDigest?: string;
  repository?: RepositoryView;
  schema: 'worknerve.nextgen.observation.v1';
}>;

/** Explicit references in one authorized observation. Proof can arrive
 * after the action. It never becomes one of the action's original inputs. */
export type NextGenActivityReferences = Readonly<{
  activityId: string;
  taskId: string;
  citedEventIds: readonly string[];
  documentIds: readonly string[];
  evidenceIds: readonly string[];
}>;

/** Test observations are distinct from task progress and release approval.
 * Keys refer to the same authorized read, never the live head of an old view. */
export type NextGenTestOutcome = 'passed' | 'failed' | 'mixed' | 'unresolved';
export type NextGenTestCheck = Readonly<{
  taskId: string; phaseId: string;
  observed: NextGenTestOutcome;
  result: Exclude<NextGenTaskState, 'done'> | NextGenTestOutcome;
  scopes: readonly Readonly<{
    source: string; targetId?: string;
    environment?: string; version?: string;
    outcome: Exclude<NextGenTestOutcome, 'mixed'>;
    reason?: 'disconnected' | 'incomplete' | 'conflict';
    /** Exact evidence in this scope. No recovery is implied by task completion. */
    lastFailureId?: string; recoveredBy?: string;
    /** Newest first. A tied or incomplete scope can remain unresolved. */
    runIds: readonly string[];
  }>[];
}>;

export type NextGenReleaseCheck = Readonly<{
  phaseId: string;
  /** Only direct prerequisites in this requirement, deduplicated. */
  testIds: readonly string[];
  otherTaskIds: readonly string[];
  /** Explicit references that cannot be resolved as local prerequisites. */
  unresolvedIds: readonly string[];
  coverage: NextGenCoverage;
  passed: number;
}>;

/** A direct reference, never a decision about the dependent task.
 * Finished describes a single explicitly completed input, not readiness. */
export type NextGenPrerequisite = Readonly<{
  taskId: string;
  targetId: string;
  status: 'finished' | 'open' | 'blocked' | 'failed' | 'unresolved';
}>;

export type NextGenVerification = Readonly<{
  /** Absent on older hosts. No entry implies no declared input, not approval. */
  prerequisites?: readonly NextGenPrerequisite[];
  checks: readonly NextGenTestCheck[];
  releases: readonly NextGenReleaseCheck[];
}>;

/** Read-time assessment of known, open date commitments in the authorized view.
 * Separate from the immutable source, its digest, and historical occurrences. */
export type NextGenDeadline = Readonly<{
  requirementId: string; targetId: string; kind: 'delivery' | 'node'; date: string;
  days: number; state: 'overdue' | 'today' | 'soon' | 'later';
  /** Current delivery minus the explicit next node, in calendar days. Not a dependency or a blocker. */
  daysAfterNextNode?: number;
}>;
/** Approved inclusive calendar window. Also used to check a received projection. */
export function nextGenDeadlineState(days: number): NextGenDeadline['state'] {
  return days < 0 ? 'overdue' : days === 0 ? 'today' : days <= 2 ? 'soon' : 'later';
}
/** Personal, opaque reading receipts. A receipt cannot change a schedule,
 * mark work complete or be reused after the current grant is withdrawn. */
export type NextGenNotice = Readonly<{
  kind: 'change' | 'event' | 'document' | 'activity' | 'evidence';
  id: string; receipt: string;
  /** First admitted workspace version. An older receipt may become visible again without a new arrival. */
  arrivedIn?: number;
}>;
export type NextGenOutlook = Readonly<{
  date: string; deadlines: readonly NextGenDeadline[];
  /** Absent for a historical or fixed observation. Never advances the source cutoff. */
  clock?: 'system' | 'trial';
}>;

export type NextGenWorkspaceSnapshot = Readonly<Omit<NextGenWorkspaceObservation, 'schema'> & {
  schema: 'worknerve.nextgen.workspace.v1';
  version: number;
  digest: string;
  command: string;
  committedAt: string;
  stats: NextGenWorkspaceStats;
  /** Absent in snapshots stored before projection or served by an earlier host. */
  outlook?: NextGenOutlook;
  /** Computed on read, including stored history. Older hosts can omit it. */
  verification?: NextGenVerification;
  /** Sparse read-time projection. Older hosts may omit it. */
  activityReferences?: readonly NextGenActivityReferences[];
  /** Only on the current granted read. Never part of the source or a historical snapshot. */
  unread?: readonly NextGenNotice[];
  scheduleReview?: ScheduleReview;
  /** Current authorized subscription only. Absence keeps legacy inline behavior. */
  workCalendar?: NextGenWorkCalendar;
}>;

export type NextGenQuery =
  | Readonly<{ kind: 'workspace'; version?: number }>
  | Readonly<{ kind: 'requirement'; requirementId: string }>
  | Readonly<{ kind: 'task'; taskId: string }>
  | Readonly<{ kind: 'task-document'; taskId: string; documentId: string; digest: string }>
  | Readonly<{ kind: 'neighborhood'; objectId: string; depth?: number }>;

/** Current authorized branch. A direct reference may point outside the
 * branch without importing the other requirement's history or documents. */
export type NextGenRequirementContext = Readonly<{
  taskSources?: readonly TaskSourceStatus[];
  scheduleReview?: ScheduleReview;
  version: number; digest: string; sourceRevision: number;
  observedAt: string; businessTimeZone: string; outlook: NextGenOutlook;
  verification: NextGenVerification;
  activityReferences: readonly NextGenActivityReferences[];
  requirement: NextGenRequirement; edges: readonly NextGenEdge[];
  related: Pick<NextGenSourceSnapshot, 'people' | 'documents' | 'systems' | 'testSources' | 'events' | 'evidence' | 'agentActivities' | 'edges'>;
}>;

type ReadBasis = Pick<NextGenRequirementContext, 'scheduleReview' | 'version' | 'digest' | 'sourceRevision' | 'observedAt' | 'businessTimeZone'>;
type TaskRef = Omit<NextGenTask, 'dependsOn' | 'relatedDocumentIds' | 'evidenceIds' | 'agentActivityIds'>;
type Material = Omit<NextGenDocument, 'links'>;

/** Focused read on the current authorized observation. Only direct neighbors
 * are described. A document body is selected separately against this digest. */
export type NextGenTaskContext = ReadBasis & Readonly<{
  parent: Readonly<{
    requirement: Omit<NextGenRequirement, 'changes' | 'phases'>;
    phase: Omit<NextGenPhase, 'tasks'>;
  }>;
  task: NextGenTask;
  outlook: NextGenOutlook;
  check?: NextGenTestCheck;
  prerequisites: readonly NextGenPrerequisite[];
  linkedTasks: readonly TaskRef[];
  activityReferences: readonly NextGenActivityReferences[];
  documents: readonly Omit<NextGenDocument, 'text'>[];
}> & Pick<NextGenSourceSnapshot, 'people' | 'events' | 'evidence' | 'agentActivities' | 'edges'>;

export type NextGenTaskDocument = ReadBasis & Readonly<{ taskId: string; document: Material }>;

export type NextGenQueryResult =
  | Readonly<{ status: 'ok'; publicSummary: WorkSummary }>
  | Readonly<{ status: 'ok'; snapshot: NextGenWorkspaceSnapshot }>
  | (Readonly<{ status: 'ok' }> & (NextGenRequirementContext | NextGenTaskContext | NextGenTaskDocument))
  | Readonly<{ status: 'ok'; scheduleReview?: ScheduleReview; root: string; depth: number; objects: readonly unknown[]; edges: readonly NextGenEdge[]; version: number; digest: string }>
  | Readonly<{ status: 'unavailable'; reason: 'unavailable' | 'revoked' | 'grant-required' | 'not-found' | 'version-unavailable' | 'invalid-query' | 'basis-changed' | 'budget-exceeded' | 'schedule-quarantined' }>;

/** Authenticated demo viewer binding for the personal default view.
 * Only the built-in synthetic demonstration environment supplies this
 * identity. It is a demo binding for presentation, not part of a source
 * observation or workspace snapshot, and it grants no access or authority of
 * its own: the viewer route is readable only while the same owner grant that
 * authorizes the workspace read is active. */
export type NextGenViewer = Readonly<{
  personId: string;
  binding: 'synthetic-demo' | 'enterprise-subject';
  label: string;
  /** Presentation hint for the built-in calendar rehearsal only. */
  calendarSimulation?: true;
  nativeSession?: true;
}>;

/** Result of the authenticated viewer read. `viewer: null` means the
 * authorized snapshot is readable but does not contain the demo person, so no
 * identity is asserted. Unavailable reasons mirror the workspace read. */
export type NextGenViewerResult =
  | Readonly<{ status: 'ok'; viewer: NextGenViewer | null }>
  | Readonly<{ status: 'unavailable'; reason: 'unavailable' | 'revoked' | 'grant-required' | 'not-found' | 'unauthorized' | 'method-not-allowed' }>;

export type NextGenApplyResult =
  | Readonly<{ status: 'ok'; command: string; digest: string; token: string; replayed: boolean; version: number; sourceRevision: number; taskSources?: readonly TaskSourceStatus[] }>
  | Readonly<{ status: 'invalid'; errors?: readonly string[] }>
  | Readonly<{ status: 'stale-epoch' | 'stale' | 'conflict' | 'unavailable' }>;

export type NextGenGrantResult =
  | Readonly<{ status: 'ok'; authGeneration: number }>
  | Readonly<{ status: 'invalid' | 'unavailable' }>;

export type NextGenObserveEvent =
  | Readonly<{ type: 'outlook'; outlook: NextGenOutlook;
      basis: Pick<NextGenWorkspaceSnapshot, 'version' | 'digest' | 'sourceRevision'> }>
  | Readonly<{ type: 'calendar'; calendar: NextGenWorkCalendar;
      basis: Pick<NextGenWorkspaceSnapshot, 'version' | 'digest' | 'sourceRevision'> }>
  | Readonly<{ type: 'seen'; receipt: string }>
  | Readonly<{ type: 'snapshot'; snapshot: NextGenWorkspaceSnapshot; basis: Readonly<{ version: number; digest: string; sourceRevision: number; query: NextGenQuery }> }>
  | Readonly<{ type: 'invalidate'; reason: 'source-updated'; version: number }>
  | Readonly<{ type: 'closed'; reason: 'revoked' | 'cancelled' | 'closed' | 'schedule-quarantined' }>;
