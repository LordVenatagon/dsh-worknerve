import type {
  RiskAttentionView,
  RiskContinuityStatus,
  RiskDueState,
  RiskDueSummary,
  RiskEligibility,
  RiskEndReason,
  RiskEpisodeStatus,
  RiskEvidenceView,
  RiskIntentStatus,
  RiskIntentView,
  RiskPolicyRole,
  RiskPriority,
  RiskProjection,
  RiskProjectionItem,
  RiskTrigger,
  RiskTruth,
  SituationLimitation
} from '@worknerve/contracts/view';

// Pure, deterministic Perception domain for the synthetic REQ-050 deployment
// risk episode slice (#67). This module never reads storage, models, wall
// clocks or random sources. The trusted application/store supplies authorized
// committed facts, the fixed evaluation clock and prior personal state, then
// persists the returned plan in one owner transaction.
import {
  RISK_RULE_KEY,
  RISK_RULE_VERSION,
  RISK_CHANNEL,
  RISK_WORKSPACE_SCOPE,
  type ConfirmedRiskPolicy,
  type RiskDueRecord,
  type RiskDueTransition,
  type RiskEpisodeState,
  type RiskEvaluationInput,
  type RiskEvidenceEvent,
  type RiskIntentRecord,
  type RiskIntentCancellation,
  type RiskIntentReactivation,
  type RiskNewDuePlan,
  type RiskNewIntentPlan,
  type RiskPriorState,
  type RiskProjectionInput,
  type RiskReconcilePlan,
  type RiskSourceCondition,
  type RiskTargetFacts
} from '@worknerve/contracts/risk';
export {
  RISK_RULE_KEY,
  RISK_RULE_VERSION,
  RISK_CHANNEL,
  RISK_WORKSPACE_SCOPE
} from '@worknerve/contracts/risk';
export type {
  ConfirmedRiskPolicy,
  RiskDueRecord,
  RiskDueTransition,
  RiskEpisodeState,
  RiskEvaluationInput,
  RiskEvidenceEvent,
  RiskIntentRecord,
  RiskIntentCancellation,
  RiskIntentReactivation,
  RiskNewDuePlan,
  RiskNewIntentPlan,
  RiskPriorState,
  RiskProjectionInput,
  RiskReconcilePlan,
  RiskSourceCondition,
  RiskTargetFacts
} from '@worknerve/contracts/risk';

// Public synthetic confirmed profiles for REQ-050. These are fixture policies,
// not product defaults and not an editable policy store.
export const confirmedReq050RiskPolicies: readonly ConfirmedRiskPolicy[] = Object.freeze([
  Object.freeze({
    profileId: 'req050-profile-a-initiator',
    profileVersion: 1,
    subject: 'A',
    role: 'initiator',
    ruleKey: RISK_RULE_KEY,
    targetIds: Object.freeze(['DEP-7', 'DEP-8']),
    trigger: 'immediate',
    sustainedWindowMs: null,
    priority: 'attention',
    confirmation: Object.freeze({
      kind: 'synthetic-confirmed-policy',
      ref: 'synthetic-confirmation:req050:a:initiator:immediate:v1',
      confirmedAt: '2026-12-15T09:00:00+08:00'
    })
  }),
  Object.freeze({
    profileId: 'req050-profile-t-tester',
    profileVersion: 1,
    subject: 'T',
    role: 'tester',
    ruleKey: RISK_RULE_KEY,
    targetIds: Object.freeze(['DEP-7']),
    trigger: 'sustained',
    // Synthetic 30-minute tolerance from the approved sample; explicitly not a
    // default for other subjects or targets.
    sustainedWindowMs: 30 * 60 * 1000,
    priority: 'attention',
    confirmation: Object.freeze({
      kind: 'synthetic-confirmed-policy',
      ref: 'synthetic-confirmation:req050:t:tester:sustained-30m:v1',
      confirmedAt: '2026-12-15T09:00:00+08:00'
    })
  })
]);

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isUsablePolicy(policy: unknown): policy is ConfirmedRiskPolicy {
  if (!policy || typeof policy !== 'object') return false;
  const candidate = policy as Partial<ConfirmedRiskPolicy>;
  if (!isNonEmptyString(candidate.profileId) || !isNonEmptyString(candidate.subject)) return false;
  if (!Number.isSafeInteger(candidate.profileVersion) || (candidate.profileVersion as number) < 1) return false;
  if (candidate.ruleKey !== RISK_RULE_KEY) return false;
  if (candidate.role !== 'initiator' && candidate.role !== 'tester') return false;
  if (!Array.isArray(candidate.targetIds) || candidate.targetIds.length === 0 ||
      !candidate.targetIds.every(isNonEmptyString)) return false;
  if (!candidate.confirmation || candidate.confirmation.kind !== 'synthetic-confirmed-policy' ||
      !isNonEmptyString(candidate.confirmation.ref) || !isNonEmptyString(candidate.confirmation.confirmedAt)) {
    return false;
  }
  if (candidate.priority !== 'attention' && candidate.priority !== 'informational') return false;
  if (candidate.trigger === 'immediate') return candidate.sustainedWindowMs === null;
  if (candidate.trigger === 'sustained') {
    return typeof candidate.sustainedWindowMs === 'number' &&
      Number.isSafeInteger(candidate.sustainedWindowMs) && candidate.sustainedWindowMs > 0;
  }
  return false;
}

// Filtering is fail closed: a malformed/unconfirmed policy has no effect and
// never falls back to a built-in window.
export function usableRiskPolicies(policies: readonly ConfirmedRiskPolicy[]): readonly ConfirmedRiskPolicy[] {
  if (!Array.isArray(policies)) return Object.freeze([]);
  return Object.freeze(policies.filter(isUsablePolicy));
}

export function riskPoliciesForSubject(subject: string): readonly ConfirmedRiskPolicy[] {
  return usableRiskPolicies(confirmedReq050RiskPolicies.filter(policy => policy.subject === subject));
}

function isoFromMs(ms: number): string {
  return new Date(ms).toISOString();
}

function parseTime(value: string): number | null {
  if (typeof value !== 'string') return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function evidenceView(events: readonly RiskEvidenceEvent[]): readonly RiskEvidenceView[] {
  return Object.freeze([...events]
    .sort((left, right) => left.seq - right.seq)
    .map(event => Object.freeze({
      seq: event.seq,
      occurrenceKey: event.occurrenceKey,
      runId: event.runId,
      status: event.nextState,
      priorStatus: event.priorState,
      observedAt: event.observedAt,
      delivery: event.delivery
    })));
}

function episodeKeyFor(subject: string, targetId: string, seq: number): string {
  return 'req050:' + RISK_RULE_KEY + ':' + subject + ':' + targetId + ':ep' + String(seq);
}

function workKeyFor(subject: string, targetId: string, episodeKey: string, profileId: string, trigger: RiskTrigger): string {
  return 'risk-due:' + subject + ':' + targetId + ':' + episodeKey + ':' + profileId + ':' + trigger;
}

function intentKeyFor(subject: string, targetId: string, episodeKey: string, profileId: string, trigger: RiskTrigger): string {
  return 'risk-intent:' + subject + ':' + targetId + ':' + episodeKey + ':' + profileId + ':' + trigger + ':' + RISK_CHANNEL;
}

// Canonical evidence is ordered by source event sequence. The start of an
// unresolved anomaly cycle is the FIRST failure after the last verified
// recovery (succeeded), not the latest failed attempt. Retry failures keep the
// same cycle start; running before any failure does not start a cycle. When a
// cleared cycle is observed for the first time, `clearedStartMs` is its first
// failure.
function failureCycleStarts(evidence: readonly RiskEvidenceView[], fallbackMs: number): Readonly<{
  openStartMs: number | null;
  clearedStartMs: number | null;
}> {
  let openStartMs: number | null = null;
  let clearedStartMs: number | null = null;
  for (const event of evidence) {
    const observed = parseTime(event.observedAt);
    if (event.status === 'failed') {
      if (openStartMs === null) openStartMs = observed ?? fallbackMs;
    } else if (event.status === 'succeeded') {
      if (openStartMs !== null) {
        clearedStartMs = openStartMs;
        openStartMs = null;
      }
    }
  }
  return Object.freeze({ openStartMs, clearedStartMs });
}

// Deterministic reconciliation. Identity is stable: episodeKey derives from
// subject/rule/target/sequence; the due token is allocated by the application
// (not here); the intent key derives from subject/episode/policy/stage/channel.
export function evaluateRiskEpisode(input: RiskEvaluationInput): RiskReconcilePlan {
  const nowMs = input.evaluatedAtMs;
  const nowIso = isoFromMs(nowMs);
  const subject = input.subject;
  const policies = usableRiskPolicies(input.policies);
  const episodes = input.prior.episodes.filter(episode => episode.subject === subject);
  const dues = input.prior.dues.filter(due => due.subject === subject);
  const intents = input.prior.intents.filter(intent => intent.subject === subject);
  const targets = new Map(input.targets.map(target => [target.targetId, target] as const));
  const condition = input.condition;

  const episodeUpserts: RiskEpisodeState[] = [];
  const newDues: RiskNewDuePlan[] = [];
  const dueTransitions: RiskDueTransition[] = [];
  const newIntents: RiskNewIntentPlan[] = [];
  const intentCancellations: RiskIntentCancellation[] = [];
  const intentReactivations: RiskIntentReactivation[] = [];

  const pushEpisode = (episode: RiskEpisodeState) => {
    const existing = episodeUpserts.findIndex(item => item.episodeKey === episode.episodeKey && item.targetId === episode.targetId);
    if (existing >= 0) episodeUpserts[existing] = episode;
    else episodeUpserts.push(episode);
  };
  const cancelDue = (dueToken: string, cancelReason: string) => {
    if (!dueTransitions.some(item => item.dueToken === dueToken)) {
      dueTransitions.push(Object.freeze({ dueToken, to: 'cancelled' as const, cancelReason }));
    }
  };
  const fireDue = (dueToken: string) => {
    const existing = dueTransitions.findIndex(item => item.dueToken === dueToken);
    const transition = Object.freeze({ dueToken, to: 'fired' as const, cancelReason: null });
    if (existing >= 0) dueTransitions[existing] = transition;
    else dueTransitions.push(transition);
  };
  const cancelIntent = (intentKey: string, cancelReason: string) => {
    if (!intentCancellations.some(item => item.intentKey === intentKey)) {
      intentCancellations.push(Object.freeze({ intentKey, cancelReason }));
    }
  };
  const addIntent = (policy: ConfirmedRiskPolicy, episode: RiskEpisodeState, targetId: string, reasonCode: string) => {
    const intentKey = intentKeyFor(subject, targetId, episode.episodeKey, policy.profileId, policy.trigger);
    if (newIntents.some(item => item.intentKey === intentKey)) return;
    newIntents.push(Object.freeze({
      intentKey,
      subject,
      episodeKey: episode.episodeKey,
      targetId,
      ruleKey: RISK_RULE_KEY,
      profileId: policy.profileId,
      profileVersion: policy.profileVersion,
      triggerKind: policy.trigger,
      channel: RISK_CHANNEL,
      priority: policy.priority,
      reasonCode,
      createdAtMs: nowMs,
      createdAt: nowIso
    }));
  };
  const reactivateIntent = (intentKey: string) => {
    if (!intentReactivations.some(item => item.intentKey === intentKey)) {
      intentReactivations.push(Object.freeze({ intentKey }));
    }
  };

  const activeAttention = (
    policy: ConfirmedRiskPolicy,
    episode: RiskEpisodeState,
    targetId: string
  ): Pick<RiskEpisodeState, 'eligibility' | 'priority' | 'attentionReason'> => {
    const stageIntents = intents
      .filter(intent => intent.episodeKey === episode.episodeKey && intent.profileId === policy.profileId &&
        intent.triggerKind === policy.trigger && intent.channel === RISK_CHANNEL)
      .sort((left, right) => left.createdAtMs - right.createdAtMs);
    const existing = stageIntents[0];
    const scheduled = dues.find(due => due.episodeKey === episode.episodeKey && due.profileId === policy.profileId &&
      due.triggerKind === policy.trigger && due.state === 'scheduled');
    if (episode.noticeBarred) {
      if (scheduled) cancelDue(scheduled.dueToken, 'reauthorization-baseline');
      for (const intent of stageIntents) {
        if (intent.status === 'pending' || intent.status === 'claimed') {
          cancelIntent(intent.intentKey, 'reauthorization-baseline');
        }
      }
      return { eligibility: 'suppressed', priority: 'none', attentionReason: 'reauthorization-baseline-no-replay' };
    }
    if (policy.trigger === 'immediate') {
      if (scheduled) cancelDue(scheduled.dueToken, 'already-notified');
      if (existing) {
        if (existing.status === 'cancelled' && existing.cancelReason === 'continuity-uncertain') {
          reactivateIntent(existing.intentKey);
          return { eligibility: 'eligible', priority: policy.priority, attentionReason: 'immediate-failure-candidate-restored' };
        }
        const reason = existing.status === 'accepted'
          ? 'immediate-failure-already-notified'
          : existing.status === 'cancelled'
            ? 'immediate-failure-notice-cancelled'
            : 'immediate-failure-candidate-pending';
        return { eligibility: 'eligible', priority: policy.priority, attentionReason: reason };
      }
      addIntent(policy, episode, targetId, 'immediate-failure');
      return { eligibility: 'eligible', priority: policy.priority, attentionReason: 'immediate-failure-eligible' };
    }
    // Sustained policy. Window was validated as a positive integer above.
    const windowMs = policy.sustainedWindowMs as number;
    if (existing) {
      if (scheduled) cancelDue(scheduled.dueToken, 'already-notified');
      if (existing.status === 'cancelled' && existing.cancelReason === 'continuity-uncertain') {
        reactivateIntent(existing.intentKey);
        return { eligibility: 'eligible', priority: policy.priority, attentionReason: 'sustained-window-matured-candidate-restored' };
      }
      const reason = existing.status === 'accepted'
        ? 'sustained-window-matured-already-notified'
        : existing.status === 'cancelled'
          ? 'sustained-notice-cancelled'
          : 'sustained-window-matured-candidate-pending';
      return { eligibility: 'eligible', priority: policy.priority, attentionReason: reason };
    }
    if (scheduled) {
      if (nowMs >= scheduled.dueAtMs) {
        fireDue(scheduled.dueToken);
        addIntent(policy, episode, targetId, 'sustained-window-matured');
        return { eligibility: 'eligible', priority: policy.priority, attentionReason: 'sustained-window-matured' };
      }
      return { eligibility: 'deferred', priority: policy.priority, attentionReason: 'awaiting-continuous-window' };
    }
    if (episode.continuitySinceMs === null) {
      return { eligibility: 'unknown', priority: policy.priority, attentionReason: 'continuity-base-unknown' };
    }
    const dueAtMs = episode.continuitySinceMs + windowMs;
    const dueAt = isoFromMs(dueAtMs);
    const firedImmediately = nowMs >= dueAtMs;
    const workKey = workKeyFor(subject, targetId, episode.episodeKey, policy.profileId, policy.trigger);
    if (!newDues.some(item => item.workKey === workKey)) {
      newDues.push(Object.freeze({
        workKey,
        subject,
        episodeKey: episode.episodeKey,
        profileId: policy.profileId,
        triggerKind: policy.trigger,
        dueAtMs,
        dueAt,
        createdAtMs: nowMs,
        createdAt: nowIso,
        firedImmediately
      }));
    }
    if (firedImmediately) {
      addIntent(policy, episode, targetId, 'sustained-window-matured');
      return { eligibility: 'eligible', priority: policy.priority, attentionReason: 'sustained-window-matured' };
    }
    return { eligibility: 'deferred', priority: policy.priority, attentionReason: 'awaiting-continuous-window' };
  };

  const pauseOpenAttention = (episode: RiskEpisodeState, reason: string, cancelClaimed = true) => {
    for (const due of dues) {
      if (due.episodeKey === episode.episodeKey && due.state === 'scheduled') cancelDue(due.dueToken, reason);
    }
    for (const intent of intents) {
      if (intent.episodeKey === episode.episodeKey &&
          (intent.status === 'pending' || (cancelClaimed && intent.status === 'claimed'))) {
        cancelIntent(intent.intentKey, reason);
      }
    }
  };

  const seenTargets = new Set<string>();
  for (const policy of policies) {
    for (const targetId of policy.targetIds) {
      if (seenTargets.has(targetId)) continue;
      seenTargets.add(targetId);
      const facts = targets.get(targetId);
      const priorEpisodes = episodes.filter(episode => episode.targetId === targetId);
      const prior = priorEpisodes.sort((left, right) => left.episodeSeq - right.episodeSeq)[priorEpisodes.length - 1];
      if (!facts && !prior) continue;
      const evidence = facts ? evidenceView(facts.events) : prior?.evidence ?? Object.freeze([]);
      const hasFailureHistory = evidence.some(item => item.status === 'failed');
      const policyFields = {
        profileId: policy.profileId,
        profileVersion: policy.profileVersion,
        role: policy.role,
        trigger: policy.trigger,
        sustainedWindowMs: policy.sustainedWindowMs,
        confirmationRef: policy.confirmation.ref
      } as const;
      const baseEpisode = (seq: number, startedAtMs: number): RiskEpisodeState => Object.freeze({
        subject,
        ruleKey: RISK_RULE_KEY,
        targetId,
        episodeKey: episodeKeyFor(subject, targetId, seq),
        episodeSeq: seq,
        ...policyFields,
        status: 'active',
        startedAtMs,
        startedAt: isoFromMs(startedAtMs),
        continuitySinceMs: startedAtMs,
        continuitySince: isoFromMs(startedAtMs),
        continuityInterrupted: false,
        lastVerifiedAtMs: nowMs,
        lastVerifiedAt: nowIso,
        truth: 'true',
        truthReason: 'target-failed',
        coverage: condition.coverage,
        lastEvaluatedAtMs: nowMs,
        lastEvaluatedAt: nowIso,
        endedAtMs: null,
        endedAt: null,
        endReason: null,
        clearedAt: null,
        revokedAt: null,
        noticeBarred: false,
        eligibility: 'deferred',
        priority: policy.priority,
        attentionReason: 'awaiting-evaluation',
        evidence
      });

      // proof classification from the last authorized committed facts and the
      // host-reported source connectivity. Disconnect never clears.
      let proof: 'exception' | 'running' | 'cleared' | 'unknown';
      let proofReason: string;
      if (condition.connectivity === 'disconnected') {
        proof = 'unknown';
        proofReason = 'source-disconnected';
      } else if (condition.coverage !== 'partial') {
        proof = 'unknown';
        proofReason = 'deployment-coverage-unknown';
      } else if (!facts) {
        proof = 'unknown';
        proofReason = 'target-facts-unavailable';
      } else if (facts.status === 'failed') {
        proof = 'exception';
        proofReason = 'target-failed';
      } else if (facts.status === 'succeeded') {
        proof = 'cleared';
        proofReason = 'target-recovered';
      } else {
        proof = 'running';
        proofReason = 'retry-not-verified-recovery';
      }

      // 1. No prior episode: establish a current episode or an audited cleared
      // history when the first evaluation already sees verified recovery.
      if (!prior) {
        if (!facts) continue;
        const factObservedMs = parseTime(facts.observedAt) ?? nowMs;
        const cycle = failureCycleStarts(evidence, factObservedMs);
        const cycleStartMs = cycle.openStartMs ?? factObservedMs;
        const pushClearedHistory = (startedAtMs: number) => {
          pushEpisode(Object.freeze({
            ...baseEpisode(1, startedAtMs),
            status: 'cleared',
            continuitySinceMs: null,
            continuitySince: null,
            truth: 'false',
            truthReason: 'target-recovered',
            lastVerifiedAtMs: nowMs,
            lastVerifiedAt: nowIso,
            endedAtMs: nowMs,
            endedAt: nowIso,
            endReason: 'cleared',
            clearedAt: nowIso,
            eligibility: 'ended',
            priority: 'none',
            attentionReason: 'verified-recovery',
            evidence
          }));
        };
        if (proof === 'exception' || (proof === 'running' && hasFailureHistory) ||
            (proof === 'unknown' && hasFailureHistory && facts.status !== 'succeeded')) {
          if (proof === 'unknown') {
            // First evaluation arrives while the source is disconnected or
            // coverage is unknown, but committed failure evidence exists. Keep
            // an explicit uncertain observation with lastKnown=true and the
            // first failure of the unresolved cycle as start; continuity is
            // deliberately unproven (null) so reconnect cannot count the gap.
            pushEpisode(Object.freeze({
              ...baseEpisode(1, cycleStartMs),
              status: 'uncertain',
              continuitySinceMs: null,
              continuitySince: null,
              continuityInterrupted: true,
              lastVerifiedAtMs: cycleStartMs,
              lastVerifiedAt: isoFromMs(cycleStartMs),
              truth: 'unknown',
              truthReason: proofReason,
              eligibility: 'unknown',
              priority: policy.priority,
              attentionReason: proofReason,
              evidence
            }));
          } else {
            const episode = baseEpisode(1, cycleStartMs);
            const attention = activeAttention(policy, episode, targetId);
            const truthReason = proof === 'exception' ? 'target-failed' : 'retry-not-verified-recovery';
            pushEpisode(Object.freeze({ ...episode, truthReason, ...attention }));
          }
        } else if ((proof === 'cleared' || proof === 'unknown') && hasFailureHistory && facts.status === 'succeeded') {
          // The last committed fact already verified recovery even if the link
          // is now disconnected: keep a cleared history from the first failure
          // of that cleared cycle, never a current active risk.
          pushClearedHistory(cycle.clearedStartMs ?? cycleStartMs);
        }
        continue;
      }

      // 2. Prior revoked episode (authorization was withdrawn). It is never
      // treated as cleared; reauthorization resumes the same episode identity
      // with noticeBarred so baseline re-observation cannot replay a first
      // prompt.
      if (prior.status === 'revoked') {
        if ((proof === 'exception' || (proof === 'running' && hasFailureHistory)) && condition.connectivity === 'connected') {
          const resumed: RiskEpisodeState = Object.freeze({
            ...prior,
            ...policyFields,
            status: 'active',
            continuitySinceMs: nowMs,
            continuitySince: nowIso,
            continuityInterrupted: true,
            lastVerifiedAtMs: nowMs,
            lastVerifiedAt: nowIso,
            truth: 'true',
            truthReason: proof === 'exception' ? 'target-failed' : 'retry-not-verified-recovery',
            coverage: condition.coverage,
            lastEvaluatedAtMs: nowMs,
            lastEvaluatedAt: nowIso,
            endedAtMs: null,
            endedAt: null,
            endReason: null,
            clearedAt: null,
            noticeBarred: true,
            evidence
          });
          const attention = activeAttention(policy, resumed, targetId);
          pushEpisode(Object.freeze({ ...resumed, ...attention }));
        } else if (proof === 'cleared') {
          const cleared: RiskEpisodeState = Object.freeze({
            ...prior,
            ...policyFields,
            status: 'cleared',
            continuitySinceMs: null,
            continuitySince: null,
            continuityInterrupted: true,
            truth: 'false',
            truthReason: 'target-recovered',
            coverage: condition.coverage,
            lastEvaluatedAtMs: nowMs,
            lastEvaluatedAt: nowIso,
            endedAtMs: nowMs,
            endedAt: nowIso,
            endReason: 'cleared',
            clearedAt: nowIso,
            noticeBarred: true,
            eligibility: 'ended',
            priority: 'none',
            attentionReason: 'verified-recovery',
            evidence
          });
          pauseOpenAttention(cleared, 'cleared');
          pushEpisode(cleared);
        } else {
          const stillRevoked: RiskEpisodeState = Object.freeze({
            ...prior,
            ...policyFields,
            status: 'revoked',
            truth: 'unknown',
            truthReason: proof === 'unknown' ? proofReason : 'reauthorization-awaiting-baseline',
            coverage: condition.coverage,
            lastEvaluatedAtMs: nowMs,
            lastEvaluatedAt: nowIso,
            eligibility: 'suppressed',
            priority: 'none',
            attentionReason: 'authorization-revoked',
            evidence
          });
          pauseOpenAttention(stillRevoked, 'revoked');
          pushEpisode(stillRevoked);
        }
        continue;
      }

      // 3. Prior cleared episode: only a newly verified failure creates a new
      // episode; re-evaluation and retry-running keep the cleared history.
      if (prior.status === 'cleared') {
        if (proof === 'exception') {
          const cycle = failureCycleStarts(evidence, parseTime(facts?.observedAt ?? '') ?? nowMs);
          const startedAtMs = cycle.openStartMs ?? parseTime(facts?.observedAt ?? '') ?? nowMs;
          const episode = baseEpisode(prior.episodeSeq + 1, startedAtMs);
          const attention = activeAttention(policy, episode, targetId);
          pushEpisode(Object.freeze({ ...episode, ...attention }));
        } else {
          const history: RiskEpisodeState = Object.freeze({
            ...prior,
            ...policyFields,
            coverage: condition.coverage,
            lastEvaluatedAtMs: nowMs,
            lastEvaluatedAt: nowIso,
            evidence
          });
          pushEpisode(history);
        }
        continue;
      }

      // 4. Prior open episode (active or uncertain).
      if (proof === 'cleared') {
        const cleared: RiskEpisodeState = Object.freeze({
          ...prior,
          ...policyFields,
          status: 'cleared',
          continuitySinceMs: null,
          continuitySince: null,
          continuityInterrupted: prior.continuityInterrupted,
          truth: 'false',
          truthReason: 'target-recovered',
          coverage: condition.coverage,
          lastEvaluatedAtMs: nowMs,
          lastEvaluatedAt: nowIso,
          endedAtMs: nowMs,
          endedAt: nowIso,
          endReason: 'cleared',
          clearedAt: nowIso,
          eligibility: 'ended',
          priority: 'none',
          attentionReason: 'verified-recovery',
          evidence
        });
        pauseOpenAttention(cleared, 'cleared');
        pushEpisode(cleared);
        continue;
      }

      if (proof === 'unknown' || (proof === 'running' && (prior.status !== 'active' || prior.continuitySinceMs === null))) {
        const truthReason = proof === 'unknown' ? proofReason : 'retry-continuity-uncertain';
        const uncertain: RiskEpisodeState = Object.freeze({
          ...prior,
          ...policyFields,
          status: 'uncertain',
          continuitySinceMs: null,
          continuitySince: null,
          continuityInterrupted: true,
          truth: 'unknown',
          truthReason,
          coverage: condition.coverage,
          lastEvaluatedAtMs: nowMs,
          lastEvaluatedAt: nowIso,
          eligibility: 'unknown',
          priority: policy.priority,
          attentionReason: truthReason,
          evidence
        });
        // A pending intent was only generated locally and never handed off:
        // pause it, but remember the stable intent so a verified reconnect can
        // restore the same candidate. A claimed intent may already be in flight
        // (treated like the delivered side for duplicate protection).
        pauseOpenAttention(uncertain, 'continuity-uncertain', false);
        pushEpisode(uncertain);
        continue;
      }

      // Current proof still supports the unresolved target anomaly.
      const reestablished = proof === 'exception' && (prior.status === 'uncertain' || prior.continuitySinceMs === null);
      const truthReason = proof === 'running' ? 'retry-not-verified-recovery' : 'target-failed';
      const active: RiskEpisodeState = Object.freeze({
        ...prior,
        ...policyFields,
        status: 'active',
        continuitySinceMs: reestablished ? nowMs : prior.continuitySinceMs,
        continuitySince: reestablished ? nowIso : prior.continuitySince,
        continuityInterrupted: reestablished ? true : prior.continuityInterrupted,
        lastVerifiedAtMs: nowMs,
        lastVerifiedAt: nowIso,
        truth: 'true',
        truthReason,
        coverage: condition.coverage,
        lastEvaluatedAtMs: nowMs,
        lastEvaluatedAt: nowIso,
        evidence
      });
      const attention = activeAttention(policy, active, targetId);
      pushEpisode(Object.freeze({ ...active, ...attention }));
    }
  }

  return Object.freeze({
    episodeUpserts: Object.freeze(episodeUpserts),
    newDues: Object.freeze(newDues),
    dueTransitions: Object.freeze(dueTransitions),
    newIntents: Object.freeze(newIntents),
    intentCancellations: Object.freeze(intentCancellations),
    intentReactivations: Object.freeze(intentReactivations)
  });
}

function hash64(text: string): string {
  let first = 0x811c9dc5 >>> 0;
  let second = 0x9e3779b9 >>> 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193) >>> 0;
    second = Math.imul(second ^ code, 0x85ebca6b) >>> 0;
  }
  return first.toString(16).padStart(8, '0') + second.toString(16).padStart(8, '0');
}

export function riskIntentView(intent: RiskIntentRecord): RiskIntentView {
  return Object.freeze({
    intentKey: intent.intentKey,
    targetId: intent.targetId,
    episodeKey: intent.episodeKey,
    status: intent.status,
    trigger: intent.triggerKind,
    priority: intent.priority,
    profileId: intent.profileId,
    profileVersion: intent.profileVersion,
    reasonCode: intent.reasonCode,
    attemptCount: intent.attemptCount,
    createdAt: intent.createdAt,
    updatedAt: intent.updatedAt,
    acceptedAt: intent.acceptedAt,
    cancelledAt: intent.cancelledAt,
    cancelReason: intent.cancelReason
  });
}

// Deterministic authorized projection built only from persisted personal state.
// No scheduler tokens are exposed here. A consumer never receives a fresh
// random view id; the stamp changes only when the derived content changes.
// A persisted evaluation is bound to a source basis fence (deployment
// generation/access epoch/coverage). If the partition moves to another basis,
// read-only projection never keeps serving the old current truth/coverage: open
// risk is derived as unknown + lastKnown until an evaluation commits under the
// new basis.
export function projectRiskView(input: RiskProjectionInput): RiskProjection {
  const episodes = input.episodes.filter(episode => episode.subject === input.subject);
  const dues = input.dues
    .filter(due => due.subject === input.subject)
    .sort((left, right) => left.createdAtMs - right.createdAtMs || left.dueAtMs - right.dueAtMs || left.dueToken.localeCompare(right.dueToken));
  const intents = input.intents
    .filter(intent => intent.subject === input.subject)
    .sort((left, right) => left.createdAtMs - right.createdAtMs || left.intentKey.localeCompare(right.intentKey));
  const stale = input.basis.stale === true;
  const fencedReason = 'basis-fenced-re-evaluation-required';

  const latestByTarget = new Map<string, RiskEpisodeState>();
  for (const episode of episodes) {
    // Revocation is a personal stop reason, not a current risk projection.
    // Revoked rows remain in personal history and in the raw owner tables; a
    // later authorized baseline may resume the same episode as barred.
    if (episode.status === 'revoked') continue;
    const existing = latestByTarget.get(episode.targetId);
    if (!existing || episode.episodeSeq > existing.episodeSeq) latestByTarget.set(episode.targetId, episode);
  }
  const risks: RiskProjectionItem[] = [...latestByTarget.values()]
    .sort((left, right) => left.targetId.localeCompare(right.targetId))
    .map(episode => {
      const scheduled = dues.find(due => due.episodeKey === episode.episodeKey && due.profileId === episode.profileId &&
        due.triggerKind === episode.trigger && due.state === 'scheduled');
      const intent = intents.find(item => item.episodeKey === episode.episodeKey && item.profileId === episode.profileId &&
        item.triggerKind === episode.trigger && item.channel === RISK_CHANNEL) ?? null;
      const policy = Object.freeze({
        profileId: episode.profileId,
        profileVersion: episode.profileVersion,
        role: episode.role,
        trigger: episode.trigger,
        sustainedWindowMs: episode.sustainedWindowMs,
        confirmationRef: episode.confirmationRef
      });
      const basisRefs = Object.freeze(episode.evidence.map(item =>
        'req050:deployment-status:' + String(item.seq) + ':' + item.occurrenceKey
      ));
      if (stale) {
        const openEpisode = episode.status === 'active' || episode.status === 'uncertain';
        const unknownLimitations: readonly SituationLimitation[] = Object.freeze(['source-unknown']);
        const lastKnown = openEpisode && episode.lastVerifiedAt
          ? Object.freeze({ truth: 'true' as const, evaluatedAt: episode.lastVerifiedAt })
          : null;
        const attention: RiskAttentionView = Object.freeze({
          eligibility: openEpisode ? 'unknown' : episode.eligibility,
          priority: episode.priority,
          trigger: episode.trigger,
          reasonCode: openEpisode ? fencedReason : episode.attentionReason,
          nextDueAt: null,
          policy,
          intent: intent ? riskIntentView(intent) : null
        });
        return Object.freeze({
          observationId: 'req050-observation:' + input.subject + ':' + RISK_RULE_KEY + ':' + episode.targetId,
          ruleKey: RISK_RULE_KEY,
          targetId: episode.targetId,
          signal: Object.freeze({
            truth: openEpisode ? 'unknown' as const : episode.truth,
            provenance: 'derived' as const,
            coverage: 'unknown' as const,
            limitations: unknownLimitations,
            ruleVersion: RISK_RULE_VERSION,
            evaluatedAt: episode.lastEvaluatedAt,
            reasonCode: openEpisode ? fencedReason : episode.truthReason,
            basisRefs,
            lastKnown,
            evidence: episode.evidence
          }),
          episode: Object.freeze({
            episodeKey: episode.episodeKey,
            status: openEpisode ? 'uncertain' as const : episode.status,
            startedAt: episode.startedAt,
            continuity: Object.freeze({
              status: 'uncertain' as const,
              verifiedSince: null,
              interrupted: openEpisode ? true : episode.continuityInterrupted,
              lastVerifiedAt: episode.lastVerifiedAt
            }),
            endedAt: openEpisode ? null : episode.endedAt,
            endReason: openEpisode ? null : episode.endReason,
            noticeBarred: episode.noticeBarred
          }),
          attention
        });
      }
      const limitations: SituationLimitation[] = episode.coverage === 'partial' ? ['source-partial'] : ['source-unknown'];
      const continuityStatus: RiskContinuityStatus = episode.status === 'active' && episode.continuitySinceMs !== null
        ? 'verified'
        : 'uncertain';
      const attention: RiskAttentionView = Object.freeze({
        eligibility: episode.eligibility,
        priority: episode.priority,
        trigger: episode.trigger,
        reasonCode: episode.attentionReason,
        nextDueAt: scheduled ? scheduled.dueAt : null,
        policy,
        intent: intent ? riskIntentView(intent) : null
      });
      return Object.freeze({
        observationId: 'req050-observation:' + input.subject + ':' + RISK_RULE_KEY + ':' + episode.targetId,
        ruleKey: RISK_RULE_KEY,
        targetId: episode.targetId,
        signal: Object.freeze({
          truth: episode.truth,
          provenance: 'derived' as const,
          coverage: episode.coverage,
          limitations: Object.freeze(limitations),
          ruleVersion: RISK_RULE_VERSION,
          evaluatedAt: episode.lastEvaluatedAt,
          reasonCode: episode.truthReason,
          basisRefs,
          lastKnown: episode.truth === 'unknown' && episode.lastVerifiedAt
            ? Object.freeze({ truth: 'true' as const, evaluatedAt: episode.lastVerifiedAt })
            : null,
          evidence: episode.evidence
        }),
        episode: Object.freeze({
          episodeKey: episode.episodeKey,
          status: episode.status,
          startedAt: episode.startedAt,
          continuity: Object.freeze({
            status: continuityStatus,
            verifiedSince: episode.status === 'active' ? episode.continuitySince : null,
            interrupted: episode.continuityInterrupted,
            lastVerifiedAt: episode.lastVerifiedAt
          }),
          endedAt: episode.endedAt,
          endReason: episode.endReason,
          noticeBarred: episode.noticeBarred
        }),
        attention
      });
    });
  const dueSummaries: RiskDueSummary[] = dues.map(due => Object.freeze({
    episodeKey: due.episodeKey,
    policyId: due.profileId,
    trigger: due.triggerKind,
    dueAt: due.dueAt,
    state: due.state,
    cancelReason: due.cancelReason,
    firedAt: due.firedAt,
    createdAt: due.createdAt,
    updatedAt: due.updatedAt
  }));
  // A fenced/stale basis does not expose old pending/claimed prompts as current
  // deliverable candidates; re-evaluation under the new authorized basis must
  // commit unknown/lastKnown and any subsequent transitions first.
  const candidates: RiskIntentView[] = stale
    ? []
    : intents.filter(intent => intent.status === 'pending' || intent.status === 'claimed').map(riskIntentView);
  const basis = Object.freeze({
    sourceGeneration: input.basis.sourceGeneration,
    accessEpoch: input.basis.accessEpoch,
    coverage: stale ? 'unknown' as const : input.basis.coverage,
    stale
  });
  const risksFrozen = Object.freeze(risks);
  const dueFrozen = Object.freeze(dueSummaries);
  const candidatesFrozen = Object.freeze(candidates);
  const body = JSON.stringify([
    input.subject,
    input.requirementId,
    input.evaluatedAt,
    basis,
    risksFrozen,
    dueFrozen,
    candidatesFrozen
  ]);
  const version = 'rv1:' + hash64(body);
  return Object.freeze({
    status: 'ok' as const,
    subject: input.subject,
    requirementId: input.requirementId,
    evaluatedAt: input.evaluatedAt,
    version,
    stamp: Object.freeze({ token: version, evaluatedAt: input.evaluatedAt }),
    basis,
    risks: risksFrozen,
    due: dueFrozen,
    notificationCandidates: candidatesFrozen
  });
}
