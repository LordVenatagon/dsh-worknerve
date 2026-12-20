// Shared contracts for the synthetic REQ-050 dual-source isolation slice (#66).
// These types describe narrow trusted collection ports and authorized read
// results. They do not add a public wire protocol, external SDK or real
// enterprise connector.

export type SourceRole = 'requirements' | 'deployments';
export type SourceCaptureMode = 'live' | 'backfill';
export type SourceCoverage = 'unknown' | 'partial' | 'complete';
export type DeploymentRunStatus = 'running' | 'succeeded' | 'failed';

// C08 ReadUnitKey identity fields. The account binding, authorization
// generation and cursor are execution basis and are carried separately.
export type SourceUnitIdentity = Readonly<{
  packageId: string;
  packageVersion: string;
  instanceId: string;
  sourceInstanceId: string;
  stream: string;
  capability: string;
  scope: string;
  cursorContractVersion: string;
}>;

const sourceUnitIdentityFields = [
  'packageId', 'packageVersion', 'instanceId', 'sourceInstanceId',
  'stream', 'capability', 'scope', 'cursorContractVersion'
] as const;

// Canonical partition identity derived only from the C08 ReadUnitKey fields.
// Account binding, authorization generation and cursor are execution basis and
// deliberately excluded so a rebind can never silently become another unit.
export function sourcePartitionKey(unit: unknown): string | undefined {
  if (!unit || typeof unit !== 'object' || Array.isArray(unit)) return undefined;
  const values: string[] = [];
  for (const field of sourceUnitIdentityFields) {
    const value = (unit as Record<string, unknown>)[field];
    if (typeof value !== 'string' || value.length === 0) return undefined;
    values.push(value);
  }
  return 'req050:' + JSON.stringify(values);
}

export type SourceFailureStatus =
  | 'unavailable'
  | 'invalid'
  | 'incomplete'
  | 'conflict'
  | 'stale-generation'
  | 'stale-cursor'
  | 'stale-version'
  | 'account-mismatch'
  | 'not-approved';

export type SourceCommitResult =
  | Readonly<{
      status: 'ok';
      outcome: 'complete' | 'partial';
      command: string;
      digest: string;
      token: string;
      replayed: boolean;
      cursor: string;
      coverage: SourceCoverage;
      events: number;
      notifications: number;
    }>
  | Readonly<{ status: SourceFailureStatus }>;

export type RequirementReadItem = Readonly<{ requirementId: string; plannedDate: string }>;

export type RequirementReadPage = Readonly<{
  page: number;
  totalPages: number;
  pageToken: string;
  nextPageToken: string | null;
  terminalCursor: string | null;
  sourceInstanceId: string;
  scope: string;
  capability: string;
  observedAt: string;
  requirementId: string;
  plannedDate: string;
  revision: number;
  items: readonly RequirementReadItem[];
}>;

export type RequirementReadUnit =
  | Readonly<{ status: 'ok'; pages: readonly RequirementReadPage[] }>
  | Readonly<{ status: 'incomplete' | 'invalid' | 'unavailable' }>;

export type DeploymentRunItem = Readonly<{
  kind: 'deployment-run';
  groupKey: string;
  runId: string;
  status: DeploymentRunStatus;
  sourceVersion: number;
  observedAt: string;
}>;

// Derived aggregate rows are not independent positive records: an incomplete
// ordinary pagination read must never commit them.
export type DeploymentSummaryItem = Readonly<{
  kind: 'deployment-summary';
  groupKey: string;
  totalRuns: number;
  failedRuns: number;
  observedAt: string;
}>;

export type DeploymentReadItem = DeploymentRunItem | DeploymentSummaryItem;

export type DeploymentReadPage = Readonly<{
  page: number;
  totalPages: number;
  pageToken: string;
  nextPageToken: string | null;
  terminalCursor: string | null;
  sourceInstanceId: string;
  scope: string;
  capability: string;
  observedAt: string;
  items: readonly DeploymentReadItem[];
}>;

export type DeploymentReadUnit =
  | Readonly<{ status: 'ok'; pages: readonly DeploymentReadPage[] }>
  | Readonly<{ status: 'incomplete'; pages: readonly DeploymentReadPage[]; failedPage: number }>
  | Readonly<{ status: 'invalid' | 'unavailable' }>;

// Normalized, pure-domain plans. Only the trusted composition builds these from
// untrusted source observations before calling the narrow store owner.
export type RequirementCommitPlan = Readonly<{
  kind: 'requirement-complete';
  requirementId: string;
  plannedDate: string;
  revision: number;
  observedAt: string;
  terminalCursor: string;
  planDigest: string;
}>;

export type DeploymentCandidate = Readonly<{
  runId: string;
  status: DeploymentRunStatus;
  sourceVersion: number;
  observedAt: string;
  // Acquisition evidence for this item, independent of the source event time.
  pageObservedAt: string;
}>;

export type DeploymentCandidateGroup = Readonly<{
  groupKey: string;
  candidates: readonly DeploymentCandidate[];
}>;

// deployment.read is ordinary pagination without a consistency token or an
// approved segment cursor. There is deliberately no "complete" plan: even a
// status=ok read with every page must only commit approved independent positive
// groups as partial and never advance the deployment parent cursor.
export type DeploymentCommitPlan = Readonly<{
  kind: 'deployment-partial';
  groups: readonly DeploymentCandidateGroup[];
  observedAt: string;
  planDigest: string;
}>;

export type ReadUnitPlanResult<T> =
  | Readonly<{ status: 'ok'; plan: T }>
  | Readonly<{ status: 'invalid' | 'incomplete' | 'unavailable' }>;

export type RequirementReadUnitCommand = Readonly<{
  unit: SourceUnitIdentity;
  subject: string;
  account: string;
  generation: number;
  mode: SourceCaptureMode;
  command: string;
  digest: string;
  expectedCursor: string;
  readUnit: RequirementReadUnit;
}>;

export type DeploymentReadUnitCommand = Readonly<{
  unit: SourceUnitIdentity;
  subject: string;
  account: string;
  generation: number;
  mode: SourceCaptureMode;
  command: string;
  digest: string;
  expectedCursor: string;
  readUnit: DeploymentReadUnit;
}>;

export type SourceCheckpointView = Readonly<{
  status: 'ok';
  source: SourceRole;
  account: string;
  generation: number;
  cursor: string;
  coverage: SourceCoverage;
  checkpointVersion: number;
  approvedGroups: readonly string[];
  lastSuccessfulReadAt: string | null;
  lastCompleteAt: string | null;
  lastObservedAt: string | null;
  lastCommitId: string | null;
}>;

export type SourceReceiptView =
  | Readonly<{
      status: 'ok';
      source: SourceRole;
      command: string;
      digest: string;
      outcome: 'complete' | 'partial';
      coverage: 'complete' | 'partial';
      generation: number;
      accessEpoch: string;
      committedCursor: string;
      token: string;
      seq: number | null;
    }>
  | Readonly<{ status: 'not-found' | 'unavailable' | 'stale-generation' }>;

export type SourceNotificationView = Readonly<{
  seq: number;
  occurrenceKey: string;
  runId: string;
  status: 'failed';
  observedAt: string;
}>;

export type SituationRun = Readonly<{
  runId: string;
  status: DeploymentRunStatus;
  sourceVersion: number;
  observedAt: string;
}>;

// Raw authorized projection read from the committed store snapshot. Context
// adds quality/version and never writes facts.
export type SituationSourceSnapshot = Readonly<{
  status: 'ok';
  requirementId: string;
  schedule: Readonly<{
    original: string;
    plannedDate: string;
    occurrences: readonly Readonly<{ prior: string; next: string }>[];
    coverage: SourceCoverage;
  }>;
  deployment: Readonly<{
    coverage: SourceCoverage;
    lastCompleteAt: string | null;
    lastObservedAt: string | null;
    runs: readonly SituationRun[];
  }>;
}>;
