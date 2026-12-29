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

export type FailureCycle = Readonly<{ startMs: number; endMs: number | null }>;

// Canonical evidence is ordered by source event sequence. Cycles partition the
// target history: a failed event opens a cycle at its observedAt (the FIRST
// failure after the previous verified recovery), further failed/running events
// do not move its start, and a succeeded event closes the open cycle at its
// observedAt (verified recovery). Running before any failure opens nothing.
// `openCycle` is non-null only when the canonical history currently has an
// unresolved failure cycle; after a succeeded recovery a later running attempt
// is NOT an exception until it actually fails again.
function failureCycles(evidence: readonly RiskEvidenceView[], fallbackMs: number): Readonly<{
  cycles: readonly FailureCycle[];
  openCycle: FailureCycle | null;
  lastClosedCycle: FailureCycle | null;
}> {
  const cycles: FailureCycle[] = [];
  let openStartMs: number | null = null;
  for (const event of evidence) {
    const observed = parseTime(event.observedAt) ?? fallbackMs;
    if (event.status === 'failed') {
      if (openStartMs === null) openStartMs = observed;
    } else if (event.status === 'succeeded') {
      if (openStartMs !== null) {
        cycles.push(Object.freeze({ startMs: openStartMs, endMs: observed }));
        openStartMs = null;
      }
    }
  }
  let openCycle: FailureCycle | null = null;
  if (openStartMs !== null) {
    openCycle = Object.freeze({ startMs: openStartMs, endMs: null });
    cycles.push(openCycle);
  }
  let lastClosedCycle: FailureCycle | null = null;
  for (let index = cycles.length - 1; index >= 0; index -= 1) {
    if (cycles[index].endMs !== null) {
      lastClosedCycle = cycles[index];
      break;
    }
  }
  return Object.freeze({
    cycles: Object.freeze(cycles),
    openCycle,
    lastClosedCycle
  });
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
    const key = intentKeyFor(subject, targetId, episode.episodeKey, policy.profileId, policy.trigger);
    if (input.missingAcceptanceThrough.has(key)) {
      return { eligibility: 'suppressed', priority: 'none', attentionReason: 'recovery-delivery-closed' };
    }
    // Ingestion may cancel obsolete work in the source transaction. Only
    // the explicit personal evaluation clock may schedule, fire or restore it.
    if (input.sourceChange) {
      const prior = episodes.find(item => item.episodeKey === episode.episodeKey);
      return prior?.status === 'active'
        ? { eligibility: prior.eligibility, priority: prior.priority, attentionReason: prior.attentionReason }
        : { eligibility: 'deferred', priority: policy.priority, attentionReason: 'awaiting-evaluation' };
    }
    const stageIntents = intents
      .filter(intent => intent.episodeKey === episode.episodeKey && intent.profileId === policy.profileId &&
        intent.triggerKind === policy.trigger && intent.channel === RISK_CHANNEL)
      .sort((left, right) => left.createdAtMs - right.createdAtMs);
    const existing = stageIntents[0];
    const scheduled = dues.find(due => due.episodeKey === episode.episodeKey && due.profileId === policy.profileId &&
      due.triggerKind === policy.trigger && due.state === 'scheduled');
    if (existing?.status === 'cancelled' && existing.cancelReason?.startsWith('recovery-')) {
      return { eligibility: 'suppressed', priority: 'none', attentionReason: 'recovery-delivery-closed' };
    }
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
        if (existing.status === 'cancelled' && existing.cancelReason === 'continuity-uncertain-claimed') {
          return { eligibility: 'suppressed', priority: 'none', attentionReason: 'claimed-delivery-uncertain-no-replay' };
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
      if (existing.status === 'cancelled' && existing.cancelReason === 'continuity-uncertain-claimed') {
        return { eligibility: 'suppressed', priority: 'none', attentionReason: 'claimed-delivery-uncertain-no-replay' };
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

  const pauseOpenAttention = (episode: RiskEpisodeState, reason: string) => {
    for (const due of dues) {
      if (due.episodeKey === episode.episodeKey && due.state === 'scheduled') cancelDue(due.dueToken, reason);
    }
    for (const intent of intents) {
      if (intent.episodeKey !== episode.episodeKey) continue;
      if (intent.status === 'pending') {
        cancelIntent(intent.intentKey, reason);
      } else if (intent.status === 'claimed') {
        // A claimed intent may already be in flight (treated like the delivered
        // side for duplicate protection). It is paused with a distinct reason
        // and never auto-restored as a new prompt.
        cancelIntent(intent.intentKey, reason === 'continuity-uncertain' ? 'continuity-uncertain-claimed' : reason);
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
      if (input.sourceChange && (!prior || prior.status === 'revoked')) continue;
      if (!facts && !prior) continue;
      const evidence = facts ? evidenceView(facts.events) : prior?.evidence ?? Object.freeze([]);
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

      // Proof classification from the last authorized committed fact and the
      // host-reported source connectivity. Whether a failure cycle is actually
      // open is decided below from ordered canonical evidence, not from the
      // mere presence of historical failures or a running retry.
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
      } else if (facts.needsConfirmation || (facts.reconfirmedAtMs !== null && facts.reconfirmedAtMs > nowMs)) {
        proof = 'unknown';
        proofReason = 'target-awaiting-confirmation';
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

      const factObservedMs = facts ? parseTime(facts.observedAt) ?? nowMs : nowMs;
      const cycleHistory = failureCycles(evidence, factObservedMs);
      const openCycle = cycleHistory.openCycle;
      const openCycleStartMs = openCycle ? openCycle.startMs : null;
      const lastClosedCycle = cycleHistory.lastClosedCycle;

      // The restored DB might predate even the episode. Preserve its reserved
      // key until a later, live recovery and another failure are both proven.
      // Older cycles already in the backup cannot free that key.
      function sequenceForOpenCycle(seq: number) {
        // Persisted episode sequences already consume their own closure.
        if (prior || !input.missingAcceptanceThrough.size || !openCycle) return seq;
        for (const event of evidence) {
          if (event.status !== 'succeeded' || event.delivery !== 'live') continue;
          const key = intentKeyFor(subject, targetId, episodeKeyFor(subject, targetId, seq), policy.profileId, policy.trigger);
          const through = input.missingAcceptanceThrough.get(key);
          if (through !== undefined && event.seq > through) seq++;
        }
        return seq;
      }

      const pushClearedHistory = (seq: number, cycle: FailureCycle) => {
        const endedMs = cycle.endMs ?? nowMs;
        const endedIso = isoFromMs(endedMs);
        pushEpisode(Object.freeze({
          ...baseEpisode(seq, cycle.startMs),
          status: 'cleared',
          continuitySinceMs: null,
          continuitySince: null,
          truth: 'false',
          truthReason: 'target-recovered',
          lastVerifiedAtMs: nowMs,
          lastVerifiedAt: nowIso,
          endedAtMs: endedMs,
          endedAt: endedIso,
          endReason: 'cleared',
          clearedAt: endedIso,
          eligibility: 'ended',
          priority: 'none',
          attentionReason: 'verified-recovery',
          evidence
        }));
      };

      // Open a new active episode for an actually open failure cycle. Both a
      // failed evaluation and a running retry over an already-open cycle anchor
      // verified continuity at the cycle's first failure (openCycleStartMs):
      // running is not verified recovery and a retry never resets the
      // sustained-impact start. Only an unknown connection/coverage interval
      // (or re-confirmation after a prior uncertain episode) restarts the
      // continuity anchor at the re-confirming evaluation time. A cleared
      // cycle never passes its old continuity to a later episode.
      const pushNewActive = (
        seq: number,
        startedAtMs: number,
        truthReason: string,
        continuitySinceMs: number,
        interrupted: boolean
      ) => {
        // A first evaluation may have missed an entire disconnect/reconnect.
        // Keep the original failure in history, never count the unseen gap.
        if (facts?.reconfirmedAtMs != null && facts.reconfirmedAtMs > startedAtMs) {
          continuitySinceMs = facts.reconfirmedAtMs;
          interrupted = true;
        }
        const episode: RiskEpisodeState = Object.freeze({
          ...baseEpisode(sequenceForOpenCycle(seq), startedAtMs),
          continuitySinceMs,
          continuitySince: isoFromMs(continuitySinceMs),
          continuityInterrupted: interrupted,
          truthReason
        });
        const attention = activeAttention(policy, episode, targetId);
        pushEpisode(Object.freeze({ ...episode, ...attention }));
      };

      // New failure cycle first observed while connection/coverage is unknown:
      // persist unknown + lastKnown from the new cycle's first failure; do not
      // inherit the old cleared projection and do not count the unknown gap.
      const pushNewUncertain = (seq: number, startedAtMs: number, reason: string) => {
        pushEpisode(Object.freeze({
          ...baseEpisode(sequenceForOpenCycle(seq), startedAtMs),
          status: 'uncertain',
          continuitySinceMs: null,
          continuitySince: null,
          continuityInterrupted: true,
          lastVerifiedAtMs: startedAtMs,
          lastVerifiedAt: isoFromMs(startedAtMs),
          truth: 'unknown',
          truthReason: reason,
          eligibility: 'unknown',
          priority: policy.priority,
          attentionReason: reason,
          evidence
        }));
      };

      // 1. No prior episode: derive current state from evidence cycles. A
      // running retry after a verified succeeded recovery has openCycle=null
      // and is only cleared history (S9); running after an actually open
      // failure cycle (or a failed fact) is the current unresolved anomaly.
      if (!prior) {
        if (!facts) continue;
        if (proof === 'exception' || ((proof === 'running' || proof === 'unknown') && openCycleStartMs !== null)) {
          const startedAtMs = openCycleStartMs ?? factObservedMs;
          if (proof === 'unknown') pushNewUncertain(1, startedAtMs, proofReason);
          else if (proof === 'running') pushNewActive(1, startedAtMs, 'retry-not-verified-recovery', startedAtMs, false);
          else pushNewActive(1, startedAtMs, 'target-failed', startedAtMs, false);
        } else if (lastClosedCycle) {
          pushClearedHistory(1, lastClosedCycle);
        }
        continue;
      }

      // 2. Prior revoked episode (authorization was withdrawn). It is never
      // treated as cleared; reauthorization resumes the same episode identity
      // with noticeBarred so baseline re-observation cannot replay a first
      // prompt. Running only resumes when an actual failure cycle is open.
      if (prior.status === 'revoked') {
        if ((proof === 'exception' || (proof === 'running' && openCycleStartMs !== null)) &&
            condition.connectivity === 'connected') {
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

      // 3. Prior cleared episode: a cleared cycle is closed. Only a NEW failure
      // cycle opened by evidence after that clearance (openCycleStartMs non-null)
      // creates episodeSeq+1. While its proof is unknown it is persisted as a
      // new uncertain cycle (S12); while its proof is running it is an active
      // retry-not-verified-recovery episode whose continuity starts at the
      // first trusted observation now (S11). A running attempt with no new
      // failure (openCycle null) never reopens the cleared cycle.
      if (prior.status === 'cleared') {
        if (openCycleStartMs !== null && proof !== 'cleared') {
          const seq = prior.episodeSeq + 1;
          if (proof === 'unknown') pushNewUncertain(seq, openCycleStartMs, proofReason);
          else if (proof === 'running') pushNewActive(seq, openCycleStartMs, 'retry-not-verified-recovery', openCycleStartMs, false);
          else pushNewActive(seq, openCycleStartMs, 'target-failed', openCycleStartMs, false);
        } else if (proof === 'exception') {
          // Defensive fallback if a failed fact exists without a derived open
          // cycle start; never keep reporting the old cleared cycle.
          pushNewActive(prior.episodeSeq + 1, factObservedMs, 'target-failed', factObservedMs, false);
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
      // Detect canonical closure of THIS prior cycle (a succeeded event after
      // its first failure) even when no evaluation happened at recovery time.
      // The old episode is finalized at the actual recovery observedAt; any
      // later open failure cycle gets a fresh episode identity (no inheritance
      // of old continuity/due/intent).
      const closedForPrior = cycleHistory.cycles.find(cycle =>
        cycle.endMs !== null && cycle.startMs === prior.startedAtMs
      ) ?? null;
      if (closedForPrior !== null && proof !== 'unknown') {
        const endedMs = closedForPrior.endMs as number;
        const endedIso = isoFromMs(endedMs);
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
          endedAtMs: endedMs,
          endedAt: endedIso,
          endReason: 'cleared',
          clearedAt: endedIso,
          eligibility: 'ended',
          priority: 'none',
          attentionReason: 'verified-recovery',
          evidence
        });
        pauseOpenAttention(cleared, 'cleared');
        pushEpisode(cleared);
        if (openCycleStartMs !== null && openCycleStartMs >= endedMs) {
          const seq = prior.episodeSeq + 1;
          if (proof === 'running') pushNewActive(seq, openCycleStartMs, 'retry-not-verified-recovery', openCycleStartMs, false);
          else if (proof === 'exception') pushNewActive(seq, openCycleStartMs, 'target-failed', openCycleStartMs, false);
        } else if (lastClosedCycle && lastClosedCycle.startMs > closedForPrior.startMs) {
          pushClearedHistory(prior.episodeSeq + 1, lastClosedCycle);
        }
        continue;
      }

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

      // The source may have positively confirmed the failure long before
      // the next clock tick. A generation change still requires a personal
      // evaluation under the new grant, independently of source connectivity.
      const sourceAnchor = prior.status === 'uncertain' &&
        (prior.truthReason === 'source-disconnected' || prior.truthReason === 'target-awaiting-confirmation') &&
        facts?.reconfirmedAtMs != null && facts.reconfirmedAtMs >= prior.lastEvaluatedAtMs
        ? facts.reconfirmedAtMs : null;
      if (proof === 'unknown' || (proof === 'running' && sourceAnchor === null &&
          (prior.status !== 'active' || prior.continuitySinceMs === null))) {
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
        // pause it with cancelReason continuity-uncertain so a verified
        // reconnect can restore the same candidate. A claimed intent may
        // already be in flight: pause it with a distinct reason and never
        // auto-restore it as a new first prompt.
        pauseOpenAttention(uncertain, 'continuity-uncertain');
        pushEpisode(uncertain);
        continue;
      }

      // Restoring an interrupted candidate is a personal policy decision.
      // Keep the pause in force until the next explicit evaluation.
      if (input.sourceChange && prior.status === 'uncertain') continue;

      // Current proof still supports the same unresolved target anomaly cycle.
      const reestablished = sourceAnchor !== null ||
        (proof === 'exception' && (prior.status === 'uncertain' || prior.continuitySinceMs === null));
      const anchor = sourceAnchor ?? nowMs;
      const truthReason = proof === 'running' ? 'retry-not-verified-recovery' : 'target-failed';
      const active: RiskEpisodeState = Object.freeze({
        ...prior,
        ...policyFields,
        status: 'active',
        continuitySinceMs: reestablished ? anchor : prior.continuitySinceMs,
        continuitySince: reestablished ? isoFromMs(anchor) : prior.continuitySince,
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

function latestOpenFailureAt(evidence: readonly RiskEvidenceView[]): string | null {
  let latestFailed: string | null = null;
  for (const event of evidence) {
    if (event.status === 'failed') latestFailed = event.observedAt;
    else if (event.status === 'succeeded') latestFailed = null;
  }
  return latestFailed;
}

export type RiskEpistemicState = 'blind' | 'drifted' | 'unknown' | 'clean';

/**
 * Pure ADR 0007 §3.1 anti-masking predicate: returns true when a verified
 * active failure episode (or open unrecovered failed evidence) is present,
 * even if the source is currently disconnected or basis-fenced/stale.
 */
export function hasVerifiedActiveRiskFailure(item: RiskProjectionItem): boolean {
  if (item.signal.truth === 'true') return true;
  if (item.episode.status !== 'active' && item.episode.status !== 'uncertain') return false;
  if (item.signal.lastKnown?.truth === 'true') return true;
  return latestOpenFailureAt(item.signal.evidence) !== null;
}

/**
 * Pure MECE 4-state epistemic classification (Blind > Drifted > Unknown > Clean)
 * for a projected risk item. Staleness or disconnection NEVER masks or downgrades
 * an already-verified active failure into 'unknown' or 'clean'.
 */
export function classifyRiskEpistemicState(
  item: RiskProjectionItem,
  options?: Readonly<{ inScope?: boolean; stale?: boolean }>
): RiskEpistemicState {
  if (options?.inScope === false) return 'blind';
  if (hasVerifiedActiveRiskFailure(item)) return 'drifted';
  if (options?.stale === true || item.signal.truth === 'unknown' || item.signal.coverage === 'unknown') {
    return 'unknown';
  }
  return 'clean';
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
        const lastKnownAt = episode.lastVerifiedAt ?? latestOpenFailureAt(episode.evidence);
        const lastKnown = openEpisode && lastKnownAt
          ? Object.freeze({ truth: 'true' as const, evaluatedAt: lastKnownAt })
          : null;
        // A stale pending/claimed intent is not a current deliverable or a
        // current claim target; accepted/cancelled history remains visible.
        const fencedIntent = intent && (intent.status === 'pending' || intent.status === 'claimed') ? null : intent;
        const attention: RiskAttentionView = Object.freeze({
          eligibility: openEpisode ? 'unknown' : episode.eligibility,
          priority: episode.priority,
          trigger: episode.trigger,
          reasonCode: openEpisode ? fencedReason : episode.attentionReason,
          nextDueAt: null,
          policy,
          intent: fencedIntent ? riskIntentView(fencedIntent) : null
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
          lastKnown: (() => {
            if (episode.truth !== 'unknown') return null;
            const lastKnownAt = episode.lastVerifiedAt ?? latestOpenFailureAt(episode.evidence);
            return lastKnownAt ? Object.freeze({ truth: 'true' as const, evaluatedAt: lastKnownAt }) : null;
          })(),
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
  // Stale basis: a scheduled due from the old basis is not a current
  // executable timer; fired/cancelled due history stays visible.
  const dueSummaries: RiskDueSummary[] = dues
    .filter(due => !stale || due.state !== 'scheduled')
    .map(due => Object.freeze({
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
