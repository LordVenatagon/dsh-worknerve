// Public synthetic fixture for the REQ-050 dual-source isolation slice (#66).
// Only synthetic identifiers, dates and observations. Expectations live in the
// integration test and are written independently from implementation output.

export const REQ050 = 'REQ-050';

export const requirementUnit = Object.freeze({
  packageId: 'worknerve.req050.synthetic',
  packageVersion: '1.0.0',
  instanceId: 'instance-a',
  sourceInstanceId: 'synthetic-requirements',
  stream: 'requirements',
  capability: 'requirements.read',
  scope: 'workspace-a',
  cursorContractVersion: 'req-pagination/v1'
});

export const deploymentUnit = Object.freeze({
  packageId: 'worknerve.req050.synthetic',
  packageVersion: '1.0.0',
  instanceId: 'instance-a',
  sourceInstanceId: 'synthetic-deployments',
  stream: 'deployments',
  capability: 'deployment.read',
  scope: 'environment-prod',
  cursorContractVersion: 'deployment-pages/v1'
});

export const requirementAccount = 'acct-req-7';
export const deploymentAccount = 'acct-dep-3';

export const T0 = '2026-12-15T10:00:00+08:00';
export const T0_PAGE2 = '2026-12-15T10:00:01+08:00';
export const T_RECOVERY = '2026-12-15T10:10:00+08:00';
export const T_RECOVERY_PAGE2 = '2026-12-15T10:10:01+08:00';
export const T_BACKFILL = '2026-12-15T10:40:00+08:00';
export const T_BACKFILL_PAGE2 = '2026-12-15T10:40:01+08:00';
export const T_LIVE_NEW = '2026-12-15T10:50:00+08:00';
export const T_LIVE_NEW_PAGE2 = '2026-12-15T10:50:01+08:00';

export function requirementPages(options = {}) {
  const {
    plannedDate = '2026-12-20',
    revision = 8,
    observedAt = T0,
    tokens = ['req-t1', 'req-t2'],
    terminalCursor = 'req-c1'
  } = options;
  const base = {
    totalPages: 2,
    sourceInstanceId: requirementUnit.sourceInstanceId,
    scope: requirementUnit.scope,
    capability: requirementUnit.capability,
    observedAt,
    requirementId: REQ050,
    plannedDate,
    revision
  };
  return [
    {
      page: 1, ...base,
      pageToken: tokens[0],
      nextPageToken: tokens[1] ?? null,
      terminalCursor: null,
      items: [{ requirementId: REQ050, plannedDate }]
    },
    {
      page: 2, ...base,
      pageToken: tokens[1],
      nextPageToken: null,
      terminalCursor,
      items: [{ requirementId: REQ050, plannedDate }]
    }
  ];
}

export function requirementReadUnit(options = {}) {
  return { status: 'ok', pages: requirementPages(options) };
}

export function requirementCommand(overrides = {}) {
  return {
    unit: { ...requirementUnit },
    subject: 'A',
    account: requirementAccount,
    generation: 1,
    mode: 'live',
    command: 'req-1',
    digest: 'req-d1',
    expectedCursor: 'req-c0',
    readUnit: requirementReadUnit(),
    ...overrides
  };
}

export function deploymentRun(runId, status, sourceVersion, observedAt, groupKey = 'deployment-run-fact') {
  return { kind: 'deployment-run', groupKey, runId, status, sourceVersion, observedAt };
}

export function deploymentSummary(overrides = {}) {
  return {
    kind: 'deployment-summary',
    groupKey: 'deployment-summary',
    totalRuns: 2,
    failedRuns: 1,
    observedAt: '2026-12-15T10:00:00+08:00',
    ...overrides
  };
}

export function deploymentPage1(options = {}) {
  const {
    observedAt = T0,
    pageToken = 'dep-t1',
    nextPageToken = 'dep-t2',
    items = [deploymentRun('DEP-7', 'running', 6, '2026-12-15T09:55:00+08:00')]
  } = options;
  return {
    page: 1,
    totalPages: 2,
    pageToken,
    nextPageToken,
    terminalCursor: null,
    sourceInstanceId: deploymentUnit.sourceInstanceId,
    scope: deploymentUnit.scope,
    capability: deploymentUnit.capability,
    observedAt,
    items
  };
}

// Deployment pages are ordinary pagination without a consistency token or
// approved segment cursor. `terminalCursor` is only terminal evidence checked
// by the validator; it is never promoted to a parent watermark by #66.
export function deploymentPage2(options = {}) {
  const {
    observedAt = T0_PAGE2,
    pageToken = 'dep-t2',
    nextPageToken = null,
    terminalCursor = 'dep-c1',
    items = [
      deploymentRun('DEP-7', 'failed', 7, '2026-12-15T10:00:00+08:00'),
      deploymentRun('DEP-8', 'succeeded', 2, '2026-12-15T09:58:00+08:00')
    ]
  } = options;
  return {
    page: 2,
    totalPages: 2,
    pageToken,
    nextPageToken,
    terminalCursor,
    sourceInstanceId: deploymentUnit.sourceInstanceId,
    scope: deploymentUnit.scope,
    capability: deploymentUnit.capability,
    observedAt,
    items
  };
}

// status=ok with all ordinary pages present still has no consistency proof:
// callers must expect only approved positive groups as partial, parent cursor
// unchanged, coverage partial and lastCompleteAt null.
export function deploymentOkReadUnit(options = {}) {
  return {
    status: 'ok',
    pages: [deploymentPage1(options.page1), deploymentPage2(options.page2)]
  };
}

export function deploymentIncompleteReadUnit(options = {}) {
  return {
    status: 'incomplete',
    pages: [deploymentPage1(options.page1)],
    failedPage: 2
  };
}

export function deploymentCommand(overrides = {}) {
  return {
    unit: { ...deploymentUnit },
    subject: 'A',
    account: deploymentAccount,
    generation: 1,
    mode: 'live',
    command: 'dep-1',
    digest: 'dep-d1',
    expectedCursor: 'dep-c0',
    readUnit: deploymentIncompleteReadUnit(),
    ...overrides
  };
}
