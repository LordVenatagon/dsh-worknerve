// Pure Evolution Domain Governance Services (DD08, ED-07, PER-002, STRUCTURE.md J02-A).
// Zero I/O, zero SQLite handles, zero Node builtins.

import {
  isValidSha256Digest,
  scrubSecretText,
  type AssetHistoryEntry,
  type FeedbackTriageCategory,
  type PersonalPerceptionRuleKind,
  type QuarantineRecordEntry
} from '@worknerve/contracts/adapter-sdk';

export type TriageFeedbackInput = Readonly<{
  summary: string;
  detail?: string;
  category?: FeedbackTriageCategory;
  targetId?: string;
  groupKey?: string;
  inferredGroupKey?: string;
  perceptionRule?: Readonly<{
    kind: PersonalPerceptionRuleKind;
    target: string;
    value?: string;
  }>;
}>;

export type TriageFeedbackDecision =
  | Readonly<{
      kind: 'personal-rule';
      category: 'personal-preference';
      sanitizedSummary: string;
      sanitizedDetail: string;
      ruleKind: PersonalPerceptionRuleKind;
      ruleTarget: string;
      ruleValue?: string;
      resolutionNote: string;
    }>
  | Readonly<{
      kind: 'record-only';
      category: Exclude<FeedbackTriageCategory, 'personal-preference'>;
      sanitizedSummary: string;
      sanitizedDetail: string;
    }>
  | Readonly<{
      kind: 'quarantine';
      category: Exclude<FeedbackTriageCategory, 'personal-preference'>;
      sanitizedSummary: string;
      sanitizedDetail: string;
      groupKey: string;
      quarantineReason: string;
    }>;

export type KnowledgeGuardEvent =
  | Readonly<{
      kind: 'package-installed';
      packageId: string;
      packageVersion: string;
      digest: string;
      addressedGroups: ReadonlySet<string>;
      at: string;
    }>
  | Readonly<{
      kind: 'post-upgrade-sync-verified';
      verifiedGroups: ReadonlySet<string>;
      sourceInstanceId: string;
      at: string;
      note?: string;
    }>
  | Readonly<{
      kind: 'explicit-operator-recovery';
      groupKey: string;
      at: string;
      note?: string;
    }>;

export type QuarantineTransition = Readonly<{
  groupKey: string;
  previousStatus: QuarantineRecordEntry['status'];
  nextStatus: QuarantineRecordEntry['status'];
  record: QuarantineRecordEntry;
}>;

export type EvolutionRollbackCheckInput = Readonly<{
  targetDigest: string;
  history: readonly AssetHistoryEntry[];
  knownBadDigests?: ReadonlySet<string> | readonly string[];
  currentDigest?: string;
  requiredPackageId?: string;
  activeQuarantines?: readonly QuarantineRecordEntry[];
}>;

export type EvolutionRollbackCheckResult =
  | Readonly<{
      ok: true;
      target: AssetHistoryEntry;
      requiresQuarantineReverification: boolean;
      guardedGroupKeys: readonly string[];
    }>
  | Readonly<{
      ok: false;
      reason:
        | 'invalid-target-digest'
        | 'known-bad-digest'
        | 'not-in-approved-history'
        | 'revoked-revision'
        | 'package-id-mismatch'
        | 'already-active-digest';
      message: string;
    }>;

function classifyCategory(input: TriageFeedbackInput): FeedbackTriageCategory {
  if (input.category) return input.category;
  if (input.perceptionRule) return 'personal-preference';
  const text = `${input.summary} ${input.detail ?? ''}`.toLowerCase();
  if (/偏好|静音|隐藏|置顶|别名|只看|mute|pin|alias|personal|preference/.test(text)) {
    return 'personal-preference';
  }
  if (/关联|错绑|链接|分支|correlat|link/.test(text)) {
    return 'correlation-error';
  }
  if (/漂移|字段|升级|版本|drift|schema/.test(text)) {
    return 'mapping-drift';
  }
  return 'enterprise-semantic-error';
}

/**
 * Pure feedback triage separating PER-002 personal perception rules from
 * ED-07 enterprise semantic/mapping/correlation discrepancies with deterministic secret scrubbing.
 */
export function triageFeedbackSubmission(input: TriageFeedbackInput): TriageFeedbackDecision {
  const category = classifyCategory(input);
  const sanitizedSummary = scrubSecretText(input.summary.trim()).slice(0, 200);
  const rawDetail = (input.detail ?? input.summary).trim().slice(0, 1000);
  const sanitizedDetail = scrubSecretText(rawDetail);

  if (category === 'personal-preference') {
    const ruleKind: PersonalPerceptionRuleKind = input.perceptionRule?.kind ?? 'focus-filter';
    const ruleTarget = (input.perceptionRule?.target ?? input.targetId ?? 'default').trim() || 'default';
    const ruleValue = input.perceptionRule?.value;
    return Object.freeze({
      kind: 'personal-rule',
      category: 'personal-preference',
      sanitizedSummary,
      sanitizedDetail,
      ruleKind,
      ruleTarget,
      ...(ruleValue !== undefined ? { ruleValue } : {}),
      resolutionNote: `已按个人感知规则 (PER-002) 仅对当前主体生效: ${ruleKind}(${ruleTarget})`
    });
  }

  const groupKey =
    input.groupKey?.trim() ||
    input.inferredGroupKey?.trim();

  if (!groupKey) {
    return Object.freeze({
      kind: 'record-only',
      category,
      sanitizedSummary,
      sanitizedDetail
    });
  }

  return Object.freeze({
    kind: 'quarantine',
    category,
    sanitizedSummary,
    sanitizedDetail,
    groupKey,
    quarantineReason: `${category}: ${sanitizedDetail}`
  });
}

/**
 * Returns true whenever a quarantine entry must continue blocking unverified facts
 * from workspace/traverse projection (both `'active'` and `'pending-verification'`).
 */
export function isQuarantineBlocking(entry: Pick<QuarantineRecordEntry, 'status'>): boolean {
  return entry.status === 'active' || entry.status === 'pending-verification';
}

/**
 * Enforces STRUCTURE.md J02-A ("安装成功不能关闭修复"):
 * - `package-installed`: moves matching `'active'` quarantines to `'pending-verification'`
 *   (NEVER directly to `'resolved'`).
 * - `post-upgrade-sync-verified`: resolves ONLY `'pending-verification'` quarantines when
 *   fresh post-upgrade sync/replay observations arrive cleanly for those groupKeys.
 * - `explicit-operator-recovery`: resolves an `'active'` or `'pending-verification'` quarantine
 *   by explicit human/operator recovery confirmation.
 */
export function evaluateKnowledgeGuardTransition(
  quarantines: readonly QuarantineRecordEntry[],
  event: KnowledgeGuardEvent
): readonly QuarantineTransition[] {
  const transitions: QuarantineTransition[] = [];

  if (event.kind === 'package-installed') {
    for (const q of quarantines) {
      if (q.status === 'active' && event.addressedGroups.has(q.groupKey)) {
        const updated: QuarantineRecordEntry = Object.freeze({
          ...q,
          status: 'pending-verification',
          pendingSince: event.at
        });
        transitions.push(Object.freeze({
          groupKey: q.groupKey,
          previousStatus: q.status,
          nextStatus: 'pending-verification',
          record: updated
        }));
      }
    }
    return Object.freeze(transitions);
  }

  if (event.kind === 'post-upgrade-sync-verified') {
    for (const q of quarantines) {
      if (q.status === 'pending-verification' && event.verifiedGroups.has(q.groupKey)) {
        const note =
          event.note ??
          `Verified by post-upgrade sync from ${event.sourceInstanceId} at ${event.at}`;
        const updated: QuarantineRecordEntry = Object.freeze({
          ...q,
          status: 'resolved',
          verifiedBySyncAt: event.at,
          resolvedAt: event.at,
          resolutionNote: note
        });
        transitions.push(Object.freeze({
          groupKey: q.groupKey,
          previousStatus: q.status,
          nextStatus: 'resolved',
          record: updated
        }));
      }
    }
    return Object.freeze(transitions);
  }

  for (const q of quarantines) {
    if (q.groupKey === event.groupKey && (q.status === 'active' || q.status === 'pending-verification')) {
      const note = event.note ?? `Explicitly verified and recovered at ${event.at}`;
      const updated: QuarantineRecordEntry = Object.freeze({
        ...q,
        status: 'resolved',
        verifiedBySyncAt: q.verifiedBySyncAt ?? event.at,
        resolvedAt: event.at,
        resolutionNote: note
      });
      transitions.push(Object.freeze({
        groupKey: q.groupKey,
        previousStatus: q.status,
        nextStatus: 'resolved',
        record: updated
      }));
    }
  }

  return Object.freeze(transitions);
}

/**
 * Pure rollback governance check over persisted asset history and active KnowledgeGuard state.
 */
export function validateRollbackSafety(
  input: EvolutionRollbackCheckInput
): EvolutionRollbackCheckResult {
  if (!isValidSha256Digest(input.targetDigest)) {
    return Object.freeze({
      ok: false,
      reason: 'invalid-target-digest',
      message: `Invalid SHA-256 rollback digest: ${String(input.targetDigest)}`
    });
  }

  const badSet =
    input.knownBadDigests instanceof Set
      ? input.knownBadDigests
      : new Set(input.knownBadDigests ?? []);
  if (badSet.has(input.targetDigest)) {
    return Object.freeze({
      ok: false,
      reason: 'known-bad-digest',
      message: `Rollback target ${input.targetDigest} is marked known-bad`
    });
  }

  const entry = input.history.find(h => h.digest === input.targetDigest);
  if (!entry) {
    return Object.freeze({
      ok: false,
      reason: 'not-in-approved-history',
      message: `Rollback target ${input.targetDigest} is not in approved asset history`
    });
  }

  if (entry.knownBad || entry.revoked) {
    return Object.freeze({
      ok: false,
      reason: 'revoked-revision',
      message: `Rollback target ${input.targetDigest} is revoked or known-bad`
    });
  }

  if (input.requiredPackageId && entry.packageId !== input.requiredPackageId) {
    return Object.freeze({
      ok: false,
      reason: 'package-id-mismatch',
      message: `Rollback target belongs to ${entry.packageId}, expected ${input.requiredPackageId}`
    });
  }

  if (input.currentDigest && entry.digest === input.currentDigest) {
    return Object.freeze({
      ok: false,
      reason: 'already-active-digest',
      message: `Rollback target ${input.targetDigest} is already active`
    });
  }

  const guardedGroupKeys = Object.freeze(
    (input.activeQuarantines ?? [])
      .filter(isQuarantineBlocking)
      .map(q => q.groupKey)
  );

  return Object.freeze({
    ok: true,
    target: entry,
    requiresQuarantineReverification: guardedGroupKeys.length > 0,
    guardedGroupKeys
  });
}
