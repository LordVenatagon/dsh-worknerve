import type {
  RiskDueState,
  RiskEligibility,
  RiskEndReason,
  RiskEpisodeStatus,
  RiskEvidenceView,
  RiskIntentStatus,
  RiskIntentView,
  RiskPolicyRole,
  RiskPriority,
  RiskProjection,
  RiskTrigger,
  RiskTruth
} from './view.ts';

// Shared pure/application shapes for the synthetic REQ-050 risk episode slice (#67).
// Public consumer DTOs live in ./view.ts; these records are exchanged only
// between the pure Perception domain and its narrow SQLite owner via DI.
export const RISK_RULE_KEY = 'execution-exception' as const;
export const RISK_RULE_VERSION = 'req050-risk/v1';
export const RISK_CHANNEL = 'local-workbench-candidate' as const;
export const RISK_WORKSPACE_SCOPE = 'workspace-a';

export type ConfirmedRiskPolicy = Readonly<{
  profileId: string;
  profileVersion: number;
  subject: string;
  role: RiskPolicyRole;
  ruleKey: typeof RISK_RULE_KEY;
  targetIds: readonly string[];
  trigger: RiskTrigger;
  // Explicit sample configuration. `null` only for immediate; sustained
  // policies must carry their confirmed positive window. There is no fallback
  // or product default anywhere in this module.
  sustainedWindowMs: number | null;
  priority: RiskPriority;
  confirmation: Readonly<{
    kind: 'synthetic-confirmed-policy';
    ref: string;
    confirmedAt: string;
  }>;
}>;

// Public synthetic confirmed profiles for REQ-050. These are fixture policies,
// not product defaults and not an editable policy store.

export type RiskEvidenceEvent = Readonly<{
  seq: number;
  occurrenceKey: string;
  runId: string;
  priorState: 'running' | 'succeeded' | 'failed' | null;
  nextState: 'running' | 'succeeded' | 'failed';
  observedAt: string;
  delivery: 'live' | 'backfill';
}>;

export type RiskTargetFacts = Readonly<{
  targetId: string;
  status: 'running' | 'succeeded' | 'failed';
  sourceVersion: number;
  observedAt: string;
  events: readonly RiskEvidenceEvent[];
  needsConfirmation: boolean;
  reconfirmedAtMs: number | null;
}>;

export type RiskSourceCondition = Readonly<{
  coverage: 'partial' | 'unknown';
  connectivity: 'connected' | 'disconnected';
}>;

// Persisted personal observation/episode state (owned by Perception).
export type RiskEpisodeState = Readonly<{
  subject: string;
  ruleKey: typeof RISK_RULE_KEY;
  targetId: string;
  episodeKey: string;
  episodeSeq: number;
  profileId: string;
  profileVersion: number;
  role: RiskPolicyRole;
  trigger: RiskTrigger;
  sustainedWindowMs: number | null;
  confirmationRef: string;
  status: RiskEpisodeStatus;
  startedAtMs: number;
  startedAt: string;
  continuitySinceMs: number | null;
  continuitySince: string | null;
  continuityInterrupted: boolean;
  lastVerifiedAtMs: number | null;
  lastVerifiedAt: string | null;
  truth: RiskTruth;
  truthReason: string;
  coverage: 'partial' | 'unknown';
  lastEvaluatedAtMs: number;
  lastEvaluatedAt: string;
  endedAtMs: number | null;
  endedAt: string | null;
  endReason: RiskEndReason | null;
  clearedAt: string | null;
  revokedAt: string | null;
  noticeBarred: boolean;
  eligibility: Exclude<RiskEligibility, 'none'>;
  priority: RiskPriority;
  attentionReason: string;
  evidence: readonly RiskEvidenceView[];
}>;

export type RiskDueRecord = Readonly<{
  dueToken: string;
  workKey: string;
  subject: string;
  episodeKey: string;
  profileId: string;
  triggerKind: RiskTrigger;
  dueAtMs: number;
  dueAt: string;
  state: RiskDueState;
  createdAtMs: number;
  createdAt: string;
  updatedAtMs: number;
  updatedAt: string;
  cancelReason: string | null;
  firedAtMs: number | null;
  firedAt: string | null;
  version: number;
}>;

export type RiskIntentRecord = Readonly<{
  intentKey: string;
  subject: string;
  episodeKey: string;
  targetId: string;
  ruleKey: typeof RISK_RULE_KEY;
  profileId: string;
  profileVersion: number;
  triggerKind: RiskTrigger;
  channel: typeof RISK_CHANNEL;
  status: RiskIntentStatus;
  priority: RiskPriority;
  reasonCode: string;
  attemptCount: number;
  version: number;
  createdAtMs: number;
  createdAt: string;
  updatedAtMs: number;
  updatedAt: string;
  acceptedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
}>;

export type RiskPriorState = Readonly<{
  episodes: readonly RiskEpisodeState[];
  dues: readonly RiskDueRecord[];
  intents: readonly RiskIntentRecord[];
}>;

export type RiskEvaluationInput = Readonly<{
  // A source transaction can withdraw obsolete work but never issue a prompt.
  sourceChange?: boolean;
  // Missing external evidence is a delivery veto, never a local receipt.
  missingAcceptanceThrough: ReadonlyMap<string, number>;
  subject: string;
  evaluatedAt: string;
  evaluatedAtMs: number;
  policies: readonly ConfirmedRiskPolicy[];
  condition: RiskSourceCondition;
  targets: readonly RiskTargetFacts[];
  prior: RiskPriorState;
}>;

export type RiskNewDuePlan = Readonly<{
  workKey: string;
  subject: string;
  episodeKey: string;
  profileId: string;
  triggerKind: RiskTrigger;
  dueAtMs: number;
  dueAt: string;
  createdAtMs: number;
  createdAt: string;
  firedImmediately: boolean;
}>;

export type RiskDueTransition = Readonly<{
  dueToken: string;
  to: 'fired' | 'cancelled';
  cancelReason: string | null;
}>;

export type RiskNewIntentPlan = Readonly<{
  intentKey: string;
  subject: string;
  episodeKey: string;
  targetId: string;
  ruleKey: typeof RISK_RULE_KEY;
  profileId: string;
  profileVersion: number;
  triggerKind: RiskTrigger;
  channel: typeof RISK_CHANNEL;
  priority: RiskPriority;
  reasonCode: string;
  createdAtMs: number;
  createdAt: string;
}>;

export type RiskIntentCancellation = Readonly<{
  intentKey: string;
  cancelReason: string;
}>;

export type RiskReconcilePlan = Readonly<{
  episodeUpserts: readonly RiskEpisodeState[];
  newDues: readonly RiskNewDuePlan[];
  dueTransitions: readonly RiskDueTransition[];
  newIntents: readonly RiskNewIntentPlan[];
  intentCancellations: readonly RiskIntentCancellation[];
  intentReactivations: readonly RiskIntentReactivation[];
}>;

export type RiskIntentReactivation = Readonly<{ intentKey: string }>;

export type RiskProjectionInput = Readonly<{
  subject: string;
  requirementId: string;
  evaluatedAt: string | null;
  revision: number;
  basis: Readonly<{
    sourceGeneration: number;
    accessEpoch: string;
    coverage: 'partial' | 'unknown';
    stale: boolean;
  }>;
  episodes: readonly RiskEpisodeState[];
  dues: readonly RiskDueRecord[];
  intents: readonly RiskIntentRecord[];
}>;

export type RiskDomainPort = Readonly<{
  riskPoliciesForSubject(subject: string): readonly ConfirmedRiskPolicy[];
  evaluateRiskEpisode(input: RiskEvaluationInput): RiskReconcilePlan;
  projectRiskView(input: RiskProjectionInput): RiskProjection;
  riskIntentView(intent: RiskIntentRecord): RiskIntentView;
}>;
