import type {
  DeploymentCandidate,
  DeploymentCandidateGroup,
  DeploymentCommitPlan,
  DeploymentRunStatus,
  ReadUnitPlanResult,
  RequirementCommitPlan,
  SourceUnitIdentity
} from '@worknerve/contracts/sources';

// Pure Adapter-domain validation of synthetic source observations. No IO, DB,
// authorization or clock access happens here; the trusted composition passes
// normalized plans to the narrow transaction owner, which rechecks authority,
// generation, account binding, approval, CAS and receipts inside its write
// transaction.

type RecordValue = Readonly<Record<string, unknown>>;

const deploymentRunStatuses = new Set(['running', 'succeeded', 'failed']);
const requirementPageKeys = new Set([
  'page', 'totalPages', 'pageToken', 'nextPageToken', 'terminalCursor',
  'sourceInstanceId', 'scope', 'capability', 'observedAt',
  'requirementId', 'plannedDate', 'revision', 'items'
]);
const deploymentPageKeys = new Set([
  'page', 'totalPages', 'pageToken', 'nextPageToken', 'terminalCursor',
  'sourceInstanceId', 'scope', 'capability', 'observedAt', 'items'
]);
const requirementItemKeys = new Set(['requirementId', 'plannedDate']);
const runItemKeys = new Set(['kind', 'groupKey', 'runId', 'status', 'sourceVersion', 'observedAt']);
const summaryItemKeys = new Set(['kind', 'groupKey', 'totalRuns', 'failedRuns', 'observedAt']);
const timestampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

function isRecord(value: unknown): value is RecordValue {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function hasOnlyKeys(value: RecordValue, allowed: ReadonlySet<string>): boolean {
  return Object.keys(value).every(key => allowed.has(key));
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00.000Z');
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function isTimestamp(value: unknown): value is string {
  return typeof value === 'string' && timestampPattern.test(value) && Number.isFinite(Date.parse(value));
}

function isVersion(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function sameSourceIdentity(unit: SourceUnitIdentity, page: RecordValue): boolean {
  return page.sourceInstanceId === unit.sourceInstanceId &&
    page.scope === unit.scope &&
    page.capability === unit.capability;
}

function invalid(): Readonly<{ status: 'invalid' }> {
  return { status: 'invalid' };
}

// Opaque page tokens are namespaced by the approved synthetic source contract;
// a token issued for one partition's contract is never interpreted by another.
function tokenNamespace(unit: SourceUnitIdentity): string | undefined {
  if (unit.capability === 'requirements.read' && unit.cursorContractVersion === 'req-pagination/v1') {
    return 'req-';
  }
  if (unit.capability === 'deployment.read' && unit.cursorContractVersion === 'deployment-pages/v1') {
    return 'dep-';
  }
  return undefined;
}

// Requirement platform read unit: an ordinary two-plus page consistent read
// that is only complete with every page, a continuous unique page-token chain,
// a null terminal next token and an explicit terminal cursor.
export function validateRequirementReadUnit(
  unit: SourceUnitIdentity,
  readUnit: unknown
): ReadUnitPlanResult<RequirementCommitPlan> {
  if (!isRecord(readUnit)) return invalid();
  const status = readUnit.status;
  if (status === 'invalid' || status === 'incomplete' || status === 'unavailable') {
    return { status };
  }
  if (status !== 'ok') return invalid();
  const prefix = tokenNamespace(unit);
  if (!prefix) return invalid();
  const pages = readUnit.pages;
  if (!Array.isArray(pages) || pages.length === 0) return { status: 'incomplete' };

  const tokens = new Set<string>();
  let totalPages: number | undefined;
  let requirementId: string | undefined;
  let plannedDate: string | undefined;
  let revision: number | undefined;
  let observedAt: string | undefined;
  let previousNextToken: string | undefined;

  for (let index = 0; index < pages.length; index += 1) {
    const page = pages[index];
    if (!isRecord(page) || !hasOnlyKeys(page, requirementPageKeys)) return invalid();
    if (page.page !== index + 1) return invalid();
    if (!isVersion(page.totalPages)) return invalid();
    if (totalPages === undefined) totalPages = page.totalPages;
    else if (totalPages !== page.totalPages) return invalid();
    if (!isNonEmptyString(page.pageToken) || !page.pageToken.startsWith(prefix)) return invalid();
    if (tokens.has(page.pageToken)) return invalid();
    tokens.add(page.pageToken);
    if (index > 0 && previousNextToken !== page.pageToken) return invalid();
    if (page.nextPageToken !== null &&
        (!isNonEmptyString(page.nextPageToken) || !page.nextPageToken.startsWith(prefix))) {
      return invalid();
    }
    if (page.terminalCursor !== null &&
        (!isNonEmptyString(page.terminalCursor) || !page.terminalCursor.startsWith(prefix))) {
      return invalid();
    }
    if (page.terminalCursor !== null && page.terminalCursor === page.pageToken) return invalid();
    if (!sameSourceIdentity(unit, page)) return invalid();
    if (!isTimestamp(page.observedAt)) return invalid();
    if (!isNonEmptyString(page.requirementId)) return invalid();
    if (!isDate(page.plannedDate)) return invalid();
    if (!isVersion(page.revision)) return invalid();
    if (requirementId === undefined) requirementId = page.requirementId;
    else if (requirementId !== page.requirementId) return invalid();
    if (plannedDate === undefined) plannedDate = page.plannedDate;
    else if (plannedDate !== page.plannedDate) return invalid();
    if (revision === undefined) revision = page.revision;
    else if (revision !== page.revision) return invalid();
    if (!Array.isArray(page.items) || page.items.length === 0) return { status: 'incomplete' };
    for (const item of page.items) {
      if (!isRecord(item) || !hasOnlyKeys(item, requirementItemKeys)) return invalid();
      if (item.requirementId !== page.requirementId || item.plannedDate !== page.plannedDate) return invalid();
    }
    previousNextToken = page.nextPageToken ?? undefined;
    observedAt = page.observedAt;
  }

  if (totalPages === undefined || pages.length !== totalPages) return { status: 'incomplete' };
  const last = pages[pages.length - 1] as RecordValue;
  if (last.nextPageToken !== null || last.terminalCursor === null || last.terminalCursor === undefined) {
    return { status: 'incomplete' };
  }
  // Non-final pages must not claim a terminal cursor or the end of the chain.
  for (let index = 0; index < pages.length - 1; index += 1) {
    const page = pages[index] as RecordValue;
    if (page.nextPageToken === null || page.terminalCursor !== null) return invalid();
  }
  const plan: RequirementCommitPlan = Object.freeze({
    kind: 'requirement-complete',
    requirementId: requirementId as string,
    plannedDate: plannedDate as string,
    revision: revision as number,
    observedAt: observedAt as string,
    terminalCursor: last.terminalCursor as string,
    planDigest: JSON.stringify([
      'requirement-complete', requirementId, plannedDate, revision, observedAt, last.terminalCursor
    ])
  });
  return { status: 'ok', plan };
}

// Deployment platform read unit: ordinary pagination without a consistency
// token or an approved independent segment cursor. Even a status=ok chain with
// every page only exposes approved positive run-observation groups as partial;
// it never becomes a complete unit and never yields a parent watermark.
// Derived summaries are quarantined and never committed from any ordinary read.
export function validateDeploymentReadUnit(
  unit: SourceUnitIdentity,
  readUnit: unknown
): ReadUnitPlanResult<DeploymentCommitPlan> & { readonly failedAfterMs?: number } {
  if (!isRecord(readUnit)) return invalid();
  const status = readUnit.status;
  if (status === 'invalid' || status === 'unavailable') return { status };
  if (status !== 'ok' && status !== 'incomplete') return invalid();
  const prefix = tokenNamespace(unit);
  if (!prefix) return invalid();
  const pages = readUnit.pages;
  if (!Array.isArray(pages) || pages.length === 0) return { status: 'incomplete' };

  const tokens = new Set<string>();
  let totalPages: number | undefined;
  let previousNextToken: string | undefined;
  let observedAt: string | undefined;
  const groups = new Map<string, DeploymentCandidate[]>();
  let latestPageMs: number | undefined;
  const failed = (status: 'invalid' | 'incomplete' = 'invalid') =>
    latestPageMs === undefined ? { status } : { status, failedAfterMs: latestPageMs };

  for (let index = 0; index < pages.length; index += 1) {
    const page = pages[index];
    if (!isRecord(page) || !hasOnlyKeys(page, deploymentPageKeys)) return failed();
    if (page.page !== index + 1) return failed();
    if (!isVersion(page.totalPages)) return failed();
    if (totalPages === undefined) totalPages = page.totalPages;
    else if (totalPages !== page.totalPages) return failed();
    if (pages.length > (totalPages as number)) return failed();
    if (!isNonEmptyString(page.pageToken) || !page.pageToken.startsWith(prefix)) return failed();
    if (tokens.has(page.pageToken)) return failed();
    tokens.add(page.pageToken);
    if (index > 0 && previousNextToken !== page.pageToken) return failed();
    if (page.nextPageToken !== null &&
        (!isNonEmptyString(page.nextPageToken) || !page.nextPageToken.startsWith(prefix))) {
      return failed();
    }
    if (page.terminalCursor !== null &&
        (!isNonEmptyString(page.terminalCursor) || !page.terminalCursor.startsWith(prefix))) {
      return failed();
    }
    if (!sameSourceIdentity(unit, page)) return failed();
    if (!isTimestamp(page.observedAt)) return failed();
    if (!Array.isArray(page.items)) return failed();

    for (const item of page.items) {
      if (!isRecord(item)) return failed();
      if (item.kind === 'deployment-run') {
        if (!hasOnlyKeys(item, runItemKeys)) return failed();
        if (!isNonEmptyString(item.groupKey) || !isNonEmptyString(item.runId)) return failed();
        if (typeof item.status !== 'string' || !deploymentRunStatuses.has(item.status)) return failed();
        if (!isVersion(item.sourceVersion)) return failed();
        if (!isTimestamp(item.observedAt)) return failed();
        const candidate: DeploymentCandidate = Object.freeze({
          runId: item.runId,
          status: item.status as DeploymentRunStatus,
          sourceVersion: item.sourceVersion,
          observedAt: item.observedAt,
          pageObservedAt: page.observedAt
        });
        const group = groups.get(item.groupKey);
        if (group) group.push(candidate);
        else groups.set(item.groupKey, [candidate]);
      } else if (item.kind === 'deployment-summary') {
        if (!hasOnlyKeys(item, summaryItemKeys)) return failed();
        if (!isNonEmptyString(item.groupKey)) return failed();
        if (!isCount(item.totalRuns) || !isCount(item.failedRuns) || item.failedRuns > item.totalRuns) {
          return failed();
        }
        if (!isTimestamp(item.observedAt)) return failed();
        // Derived aggregate: never an independent positive group candidate.
      } else {
        return failed();
      }
    }
    // Only fully validated pages may set a lower bound for a later failure.
    // A malformed item, foreign token or bad terminal marker on this page
    // invalidates the entire page, including its apparent observation time.
    if (index < pages.length - 1 || status === 'incomplete') {
      if (page.nextPageToken === null || page.terminalCursor !== null) return failed();
    } else if (pages.length !== totalPages || page.nextPageToken !== null || !isNonEmptyString(page.terminalCursor)) {
      if (pages.length < totalPages && page.nextPageToken !== null && page.terminalCursor === null) {
        latestPageMs = Math.max(latestPageMs ?? -Infinity, Date.parse(page.observedAt));
      }
      return failed('incomplete');
    }
    latestPageMs = Math.max(latestPageMs ?? -Infinity, Date.parse(page.observedAt));
    previousNextToken = page.nextPageToken ?? undefined;
    observedAt = page.observedAt;
  }

  if (totalPages === undefined || latestPageMs === undefined) return failed();
  if (status === 'incomplete') {
    const failedPage = readUnit.failedPage;
    if (failedPage !== pages.length + 1 || failedPage > totalPages) return failed();
  }

  // Ordinary pagination (incomplete or all pages present) can only commit
  // positive run-observation groups selected by the trusted approval check.
  // Its terminalCursor marker is never promoted to a parent cursor or complete
  // coverage. Empty eligibility means nothing can be committed.
  if (groups.size === 0) return failed('incomplete');
  const frozenGroups: readonly DeploymentCandidateGroup[] = Object.freeze(
    [...groups.entries()].map(([groupKey, list]) => Object.freeze({
      groupKey,
      candidates: Object.freeze(list)
    }))
  );
  const plan: DeploymentCommitPlan = Object.freeze({
    kind: 'deployment-partial',
    groups: frozenGroups,
    observedAt: observedAt as string,
    // Keep #66 receipt identity. A replay never renews a target observation.
    planDigest: JSON.stringify([
      'deployment-partial',
      observedAt,
      frozenGroups.map(group => [
        group.groupKey,
        group.candidates.map(candidate => [
          candidate.runId, candidate.status, candidate.sourceVersion, candidate.observedAt
        ])
      ])
    ])
  });
  // Valid pages bound the missing observation from below. This is not the
  // failure time or evidence that every target was seen at the latest time.
  return status === 'incomplete' ? { status: 'ok', plan, failedAfterMs: latestPageMs } : { status: 'ok', plan };
}
