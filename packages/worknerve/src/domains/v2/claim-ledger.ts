import type { ClaimFacet, EntityClaimPayload } from '@worknerve/contracts/kernel';

export const PORTAL_NOT_YET_UPDATED_NOTE = '由代码/构建事实推进 · 门户尚未更新';

export type StoredFacetClaim = Readonly<{
  entityId: string;
  facet: ClaimFacet;
  status: string;
  sourceId: string;
  observedMs: number;
  sourceRevision?: number;
  note?: string;
}>;

export type EntityClaimMap = Readonly<Partial<Record<ClaimFacet, StoredFacetClaim>>>;

export type ClaimLedgerState = Readonly<Record<string, EntityClaimMap>>;

export type SemanticDivergenceCode =
  | 'cancelled-but-merged'
  | 'cancelled-but-deployed'
  | 'deployed-but-rollback-noted'
  | 'portal-done-but-ci-failed';

export type SemanticDivergence = Readonly<{
  entityId: string;
  code: SemanticDivergenceCode;
  severity: 'danger' | 'warning';
  summary: string;
  evidence: string;
}>;

export type CiFailureSignal = Readonly<{
  entityId: string;
  facet: 'ci.deploy.sit' | 'ci.deploy.uat' | 'ci.deploy.prod';
  status: string;
  sourceId: string;
  observedMs: number;
}>;

export type ClaimEvaluation = Readonly<{
  portalStatus: string;
  displayStatus: string;
  advancedByCodeOrCi: boolean;
  portalNotYetUpdatedNote?: string;
  isCompleted: boolean;
  divergences: readonly SemanticDivergence[];
  ciFailures: readonly CiFailureSignal[];
}>;

const CANCELLED_STATUSES = new Set(['cancelled', 'canceled', 'abandoned', 'rejected', 'dropped']);
const MERGED_STATUSES = new Set(['merged', 'pr-merged', 'mr-merged', 'code-merged']);
const DEPLOYED_STATUSES = new Set([
  'deployed',
  'passed',
  'success',
  'succeeded',
  'released',
  'live'
]);
const FAILED_CI_STATUSES = new Set(['failed', 'failure', 'error', 'broken', 'aborted', 'timed-out']);
const ROLLBACK_RE = /\b(?:rollback|rolling\s*back|rolled\s*back|revert|reverted|hold)\b|回滚|已回退|回退|暂停发布/i;

const PORTAL_RANK: Readonly<Record<string, number>> = {
  unknown: 0,
  backlog: 0,
  open: 0,
  todo: 0,
  new: 0,
  draft: 0,
  planned: 0,
  tbd: 0,
  'in-progress': 1,
  in_progress: 1,
  developing: 1,
  dev: 1,
  active: 1,
  coding: 1,
  doing: 1,
  review: 1,
  'in-review': 1,
  merged: 2,
  'code-merged': 2,
  'pr-merged': 2,
  'mr-merged': 2,
  'sit-deployed': 3,
  sit: 3,
  testing: 3,
  'in-test': 3,
  qa: 3,
  'uat-deployed': 4,
  uat: 4,
  staging: 4,
  preprod: 4,
  'ready-for-release': 4,
  deployed: 5,
  'prod-deployed': 5,
  released: 5,
  done: 5,
  closed: 5,
  completed: 5,
  live: 5
};

function normalizeToken(value: string | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

function getPortalProgressRank(status: string): number {
  const norm = normalizeToken(status);
  return PORTAL_RANK[norm] ?? 0;
}

export function createEmptyClaimLedger(): ClaimLedgerState {
  return {};
}

/**
 * Out-of-order guard:
 * - If both existing and incoming carry finite numeric `sourceRevision`, reject when `incoming < existing`.
 * - Otherwise reject when `incoming.observedMs < existing.observedMs`.
 */
export function shouldAcceptClaim(
  existing: StoredFacetClaim | undefined,
  incoming: StoredFacetClaim
): boolean {
  if (!existing) return true;
  const hasExistingRev =
    typeof existing.sourceRevision === 'number' && Number.isFinite(existing.sourceRevision);
  const hasIncomingRev =
    typeof incoming.sourceRevision === 'number' && Number.isFinite(incoming.sourceRevision);

  if (hasExistingRev && hasIncomingRev) {
    if (incoming.sourceRevision! < existing.sourceRevision!) return false;
    if (incoming.sourceRevision! > existing.sourceRevision!) return true;
  }
  return incoming.observedMs >= existing.observedMs;
}

/** Records a claim into the per-`(entityId, facet)` ledger with out-of-order rejection. */
export function recordEntityClaim(
  ledger: ClaimLedgerState,
  payload: Pick<
    EntityClaimPayload,
    'entityId' | 'facet' | 'status' | 'sourceId' | 'observedMs' | 'sourceRevision' | 'note'
  >
): Readonly<{ ledger: ClaimLedgerState; accepted: boolean }> {
  const existingMap = ledger[payload.entityId] ?? {};
  const existing = existingMap[payload.facet];
  const incoming: StoredFacetClaim = {
    entityId: payload.entityId,
    facet: payload.facet,
    status: payload.status.trim(),
    sourceId: payload.sourceId,
    observedMs: payload.observedMs,
    ...(typeof payload.sourceRevision === 'number' && Number.isFinite(payload.sourceRevision)
      ? { sourceRevision: payload.sourceRevision }
      : {}),
    ...(payload.note !== undefined ? { note: payload.note } : {})
  };

  if (!shouldAcceptClaim(existing, incoming)) {
    return { ledger, accepted: false };
  }

  return {
    accepted: true,
    ledger: {
      ...ledger,
      [payload.entityId]: {
        ...existingMap,
        [payload.facet]: incoming
      }
    }
  };
}

/**
 * Evaluates all multi-source claims for an entity per Maintainer Decision A4:
 * - `portalStatus` remains strictly authoritative from `portal.lifecycle` (never mutated).
 * - `displayStatus` may advance from objective VCS/CI facts, tagging `advancedByCodeOrCi` +
 *   `portalNotYetUpdatedNote`.
 * - Emits `SemanticDivergence` signals on hard cross-source contradictions and collects CI failures.
 */
export function evaluateEntityClaims(
  entityId: string,
  claims: EntityClaimMap | undefined
): ClaimEvaluation {
  const map = claims ?? {};
  const portalClaim = map['portal.lifecycle'];
  const vcsClaim = map['vcs.merge'];
  const sitClaim = map['ci.deploy.sit'];
  const uatClaim = map['ci.deploy.uat'];
  const prodClaim = map['ci.deploy.prod'];
  const humanClaim = map['human.note'];

  const portalStatus = portalClaim?.status || 'unknown';
  const portalNorm = normalizeToken(portalStatus);
  const portalCancelled = CANCELLED_STATUSES.has(portalNorm);
  const portalRank = getPortalProgressRank(portalStatus);

  const vcsMerged = MERGED_STATUSES.has(normalizeToken(vcsClaim?.status));
  const sitDeployed = DEPLOYED_STATUSES.has(normalizeToken(sitClaim?.status));
  const uatDeployed = DEPLOYED_STATUSES.has(normalizeToken(uatClaim?.status));
  const prodDeployed = DEPLOYED_STATUSES.has(normalizeToken(prodClaim?.status));

  let candidateStatus: string | null = null;
  let candidateRank = -1;
  if (prodDeployed) {
    candidateStatus = 'deployed';
    candidateRank = 5;
  } else if (uatDeployed) {
    candidateStatus = 'uat-deployed';
    candidateRank = 4;
  } else if (sitDeployed) {
    candidateStatus = 'sit-deployed';
    candidateRank = 3;
  } else if (vcsMerged) {
    candidateStatus = 'merged';
    candidateRank = 2;
  }

  const advancedByCodeOrCi = !portalCancelled && candidateStatus !== null && candidateRank > portalRank;
  const displayStatus = advancedByCodeOrCi ? candidateStatus! : portalStatus;
  const portalNotYetUpdatedNote = advancedByCodeOrCi ? PORTAL_NOT_YET_UPDATED_NOTE : undefined;

  const ciFailures: CiFailureSignal[] = [];
  const ciEntries: readonly (readonly ['ci.deploy.sit' | 'ci.deploy.uat' | 'ci.deploy.prod', StoredFacetClaim | undefined])[] = [
    ['ci.deploy.sit', sitClaim],
    ['ci.deploy.uat', uatClaim],
    ['ci.deploy.prod', prodClaim]
  ];
  for (const [facet, claim] of ciEntries) {
    if (claim && FAILED_CI_STATUSES.has(normalizeToken(claim.status))) {
      ciFailures.push({
        entityId,
        facet,
        status: claim.status,
        sourceId: claim.sourceId,
        observedMs: claim.observedMs
      });
    }
  }

  const divergences: SemanticDivergence[] = [];
  if (portalCancelled && (prodDeployed || uatDeployed || sitDeployed)) {
    divergences.push({
      entityId,
      code: 'cancelled-but-deployed',
      severity: 'danger',
      summary: `门户已标记 ${portalStatus}，但 CI 存在部署事实`,
      evidence: `portal=${portalStatus}, prod=${prodClaim?.status ?? '-'}, uat=${uatClaim?.status ?? '-'}, sit=${sitClaim?.status ?? '-'}`
    });
  } else if (portalCancelled && vcsMerged) {
    divergences.push({
      entityId,
      code: 'cancelled-but-merged',
      severity: 'danger',
      summary: `门户已标记 ${portalStatus}，但代码已合并 (${vcsClaim?.status ?? 'merged'})`,
      evidence: `portal=${portalStatus}, vcs.merge=${vcsClaim?.status ?? 'merged'} (${vcsClaim?.sourceId ?? 'vcs'})`
    });
  }

  const humanText = `${humanClaim?.status ?? ''} ${humanClaim?.note ?? ''}`.trim();
  if (prodDeployed && humanText.length > 0 && ROLLBACK_RE.test(humanText)) {
    divergences.push({
      entityId,
      code: 'deployed-but-rollback-noted',
      severity: 'danger',
      summary: '生产构建显示已部署，但人工备注包含回滚/暂停信号',
      evidence: `ci.deploy.prod=${prodClaim?.status ?? 'deployed'}, human.note=${humanText}`
    });
  }

  if (portalRank >= 5 && prodClaim && FAILED_CI_STATUSES.has(normalizeToken(prodClaim.status))) {
    divergences.push({
      entityId,
      code: 'portal-done-but-ci-failed',
      severity: 'danger',
      summary: `门户状态为 ${portalStatus}，但生产构建失败 (${prodClaim.status})`,
      evidence: `portal=${portalStatus}, ci.deploy.prod=${prodClaim.status}`
    });
  }

  const isCompleted =
    portalCancelled ||
    (!divergences.some((d) => d.code === 'deployed-but-rollback-noted') &&
      (portalRank >= 5 || prodDeployed));

  return {
    portalStatus,
    displayStatus,
    advancedByCodeOrCi,
    ...(portalNotYetUpdatedNote ? { portalNotYetUpdatedNote } : {}),
    isCompleted,
    divergences,
    ciFailures
  };
}
