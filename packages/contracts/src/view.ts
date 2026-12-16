import type { SituationRun } from './sources.ts';

export type RequirementView = Readonly<{
  id: string;
  title: string;
  plannedDate: string;
}>;

// Bounded requirements.read selectors. Only public projected fields are
// accepted; any additional field is rejected when pagination is requested.
export type RequirementSortField = 'id' | 'title' | 'plannedDate';
export type RequirementSortDirection = 'asc' | 'desc';
export type RequirementSort = Readonly<{
  field: RequirementSortField;
  direction?: RequirementSortDirection;
}>;
export type RequirementFilter = Readonly<{
  plannedDateFrom?: string;
  plannedDateTo?: string;
  titleContains?: string;
}>;
export type RequirementPageRequest = Readonly<{
  pageSize?: number;
  maxItems?: number;
  filter?: RequirementFilter;
  sort?: RequirementSort;
  continuation?: string;
}>;
export type RequirementPageLimitation = 'budget-exhausted';
export type RequirementPage = Readonly<{
  hasMore: boolean;
  remainingBudget: number;
  continuation?: string;
  limitations: readonly RequirementPageLimitation[];
}>;

export type ViewRequest = Readonly<{
  capability: string;
  requirementId?: string;
  // Workbench timeline scope (default active). Ignored by other capabilities
  // except their existing validation rules.
  lifecycle?: TimelineLifecycle;
}> & RequirementPageRequest;

export type ViewResult =
  | Readonly<{
      status: 'ok';
      requirements: readonly RequirementView[];
      coverage: 'complete' | 'unknown';
      page?: RequirementPage;
    }>
  | Readonly<{
      status:
        | 'unavailable'
        | 'unsupported'
        | 'cancelled'
        | 'cursor-invalid'
        | 'invalid-request';
    }>;

export type ContextCoverage = 'complete' | 'partial' | 'unknown';
export type ContextNodeKind = 'requirement' | 'phase' | 'milestone';
export type ContextNodeState = 'done' | 'current' | 'next' | 'later';
export type ContextRelation = 'has-phase' | 'next';
export type ContextNodeField = 'label' | 'state' | 'plannedDate';
export type ContextEvidenceField = 'label' | 'observedAt' | 'source' | 'version';
export type ContextLimitation =
  | 'source-partial'
  | 'source-unknown'
  | 'invalid-source-record'
  | 'node-budget'
  | 'edge-budget'
  | 'depth-budget'
  | 'evidence-budget';

// Narrow resources checked by Authorization before Context projects a node,
// edge, evidence item or an optional field. They are internal trusted ports,
// not additional wire fields.
export type ContextResourceRef =
  | Readonly<{ kind: 'node'; requirementId: string; nodeId: string }>
  | Readonly<{ kind: 'node-field'; requirementId: string; nodeId: string; field: ContextNodeField }>
  | Readonly<{ kind: 'edge'; requirementId: string; edgeId: string }>
  | Readonly<{ kind: 'evidence'; requirementId: string; evidenceId: string }>
  | Readonly<{
      kind: 'evidence-field';
      requirementId: string;
      evidenceId: string;
      field: ContextEvidenceField;
    }>;

export type ContextNodeView = Readonly<{
  id: string;
  kind: ContextNodeKind;
  label?: string;
  state?: ContextNodeState;
  plannedDate?: string;
}>;

export type ContextEdgeView = Readonly<{
  id: string;
  from: string;
  to: string;
  relation: ContextRelation;
}>;

export type ContextEvidenceView = Readonly<{
  id: string;
  nodeId: string;
  label?: string;
  observedAt?: string;
  source?: string;
  version?: number;
}>;

export type RequirementContextResult =
  | Readonly<{
      status: 'ok';
      requirementId: string;
      version: string;
      quality: Readonly<{
        coverage: ContextCoverage;
        limitations: readonly ContextLimitation[];
      }>;
      counts: Readonly<{ nodes: number; edges: number; evidence: number }>;
      nodes: readonly ContextNodeView[];
      edges: readonly ContextEdgeView[];
      evidence: readonly ContextEvidenceView[];
    }>
  | Readonly<{ status: 'unavailable' | 'unsupported' | 'cancelled' }>;

// Additive synthetic REQ-050 situation capability (#66). Context keeps the
// known requirement schedule separate from the deployment facet's coverage and
// verified run facts. An unobserved or incomplete deployment keeps outcome
// "unknown"; failed is used only when a verified failed-run fact is committed.
// No absence, completion or full coverage is inferred from missing pages.
export type SituationLimitation = 'source-partial' | 'source-unknown';
// Ordinary deployment pagination has no consistency proof or approved segment
// cursor, so its coverage can only be partial (positive observations) or
// unknown. It is never "complete" and overall quality is never "complete".
export type SituationDeploymentCoverage = 'partial' | 'unknown';
export type RequirementSituationResult =
  | Readonly<{
      status: 'ok';
      requirementId: string;
      version: string;
      schedule: Readonly<{
        original: string;
        plannedDate: string;
        rescheduled: boolean;
        occurrences: readonly Readonly<{ prior: string; next: string }>[];
        coverage: ContextCoverage;
      }>;
      deployment: Readonly<{
        outcome: 'unknown' | 'failed';
        coverage: SituationDeploymentCoverage;
        limitations: readonly SituationLimitation[];
        runs: readonly SituationRun[];
      }>;
      quality: Readonly<{
        coverage: SituationDeploymentCoverage;
        limitations: readonly SituationLimitation[];
      }>;
    }>
  | Readonly<{ status: 'unavailable' | 'unsupported' | 'cancelled' }>;

// Additive synthetic REQ-050 deployment-risk episode contract (#67). This is a
// derived personal perception projection, not a formal business state/event.
// Truth, continuity, episode lifecycle and personal attention eligibility are
// independent dimensions. The projection never carries internal scheduler
// tokens and cannot write back canonical facts.
export type RiskTruth = 'true' | 'false' | 'unknown';
export type RiskContinuityStatus = 'verified' | 'uncertain';
export type RiskEpisodeStatus = 'active' | 'uncertain' | 'cleared' | 'revoked';
export type RiskEligibility = 'eligible' | 'deferred' | 'unknown' | 'suppressed' | 'ended';
export type RiskPriority = 'urgent' | 'attention' | 'informational' | 'none';
export type RiskTrigger = 'immediate' | 'sustained';
export type RiskIntentStatus =
  | 'pending'
  | 'claimed'
  | 'accepted'
  | 'failed'
  | 'uncertain'
  | 'cancelled';
export type RiskDueState = 'scheduled' | 'fired' | 'cancelled';
export type RiskEndReason = 'cleared' | 'revoked';
export type RiskPolicyRole = 'initiator' | 'tester';

export type RiskEvidenceView = Readonly<{
  seq: number;
  occurrenceKey: string;
  runId: string;
  status: 'running' | 'succeeded' | 'failed';
  priorStatus: 'running' | 'succeeded' | 'failed' | null;
  observedAt: string;
  delivery: 'live' | 'backfill';
}>;

export type RiskIntentView = Readonly<{
  intentKey: string;
  targetId: string;
  episodeKey: string;
  status: RiskIntentStatus;
  trigger: RiskTrigger;
  priority: RiskPriority;
  profileId: string;
  profileVersion: number;
  reasonCode: string;
  attemptCount: number;
  createdAt: string;
  updatedAt: string;
  acceptedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
}>;

export type RiskAttentionView = Readonly<{
  eligibility: RiskEligibility;
  priority: RiskPriority;
  trigger: RiskTrigger;
  reasonCode: string;
  nextDueAt: string | null;
  policy: Readonly<{
    profileId: string;
    profileVersion: number;
    role: RiskPolicyRole;
    trigger: RiskTrigger;
    // Explicit confirmed window in milliseconds; null for immediate policies.
    sustainedWindowMs: number | null;
    confirmationRef: string;
  }>;
  intent: RiskIntentView | null;
}>;

export type RiskProjectionItem = Readonly<{
  observationId: string;
  ruleKey: 'execution-exception';
  targetId: string;
  signal: Readonly<{
    truth: RiskTruth;
    provenance: 'derived';
    coverage: SituationDeploymentCoverage;
    limitations: readonly SituationLimitation[];
    ruleVersion: string;
    evaluatedAt: string;
    reasonCode: string;
    basisRefs: readonly string[];
    lastKnown: Readonly<{ truth: 'true'; evaluatedAt: string }> | null;
    evidence: readonly RiskEvidenceView[];
  }>;
  episode: Readonly<{
    episodeKey: string;
    status: RiskEpisodeStatus;
    startedAt: string;
    continuity: Readonly<{
      status: RiskContinuityStatus;
      verifiedSince: string | null;
      interrupted: boolean;
      lastVerifiedAt: string | null;
    }>;
    endedAt: string | null;
    endReason: RiskEndReason | null;
    noticeBarred: boolean;
  }>;
  attention: RiskAttentionView;
}>;

// Workbench-facing due history summary. Opaque scheduler tokens stay in the
// trusted runtime facade, not in the consumer projection.
export type RiskDueSummary = Readonly<{
  episodeKey: string;
  policyId: string;
  trigger: RiskTrigger;
  dueAt: string;
  state: RiskDueState;
  cancelReason: string | null;
  firedAt: string | null;
  createdAt: string;
  updatedAt: string;
}>;

export type RiskProjection = Readonly<{
  status: 'ok';
  subject: string;
  requirementId: string;
  evaluatedAt: string | null;
  version: string;
  stamp: Readonly<{ token: string; evaluatedAt: string | null }>;
  // Deployment source basis fence persisted with the personal evaluation. A
  // read-only projection whose persisted generation/epoch/coverage no longer
  // matches the current partition is derived as stale (unknown + lastKnown),
  // never as the old current truth/coverage.
  basis: Readonly<{
    sourceGeneration: number;
    accessEpoch: string;
    coverage: SituationDeploymentCoverage;
    stale: boolean;
  }>;
  risks: readonly RiskProjectionItem[];
  due: readonly RiskDueSummary[];
  notificationCandidates: readonly RiskIntentView[];
}>;

export type RiskQueryResult = RiskProjection;

// Additive personal observation projection (#70). It exposes only stable
// event identities, their shown evidence version and the caller's own
// persisted seen state for that exact version. It never contains other subjects' state, scheduler
// tokens or raw storage. The opaque view token is bound to the caller's
// current authorization generation and is required for explicit seen commands.
export type PersonalObservationEventView = Readonly<{
  eventId: string;
  evidenceVersion: string;
  requirementId: string;
  prior: string;
  next: string;
  occurredAt?: string;
  seen: boolean;
  seenAt?: string;
}>;

export type PersonalObservationProjection = Readonly<{
  status: 'ok';
  subject: string;
  requirementId: string;
  authGeneration: number;
  viewToken: string;
  events: readonly PersonalObservationEventView[];
  seenCount: number;
  unseenCount: number;
}>;

// Durable receipt returned by an explicit mark-seen command. It is a
// personal-observation receipt, not a business fact receipt or a UI transport
// acknowledgement, and it never resolves or clears a continuous risk.
export type SeenReceiptView = Readonly<{
  receiptId: string;
  command: string;
  digest: string;
  subject: string;
  requirementId: string;
  observationId: string;
  evidenceVersion: string;
  authGeneration: number;
  seenAt: string;
}>;

export type MarkSeenCommand = Readonly<{
  subject: string;
  command: string;
  digest: string;
  handle: string;
  requirementId: string;
  observationId: string;
  evidenceVersion: string;
  at: string;
}>;

export type MarkSeenResult =
  | Readonly<{
      status: 'ok';
      command: string;
      digest: string;
      replayed: boolean;
      receipt: SeenReceiptView;
    }>
  // A command for an already confirmed exact event/version persists its own
  // alias fingerprint and returns the original confirmation receipt; replaying
  // that command with the same fingerprint repeats already-seen, while a
  // different digest/payload is a conflict. seenReceipt resolves the alias to
  // that original receipt.
  | Readonly<{ status: 'already-seen'; receipt: SeenReceiptView }>
  | Readonly<{
      status: 'unavailable' | 'stale-handle' | 'stale-version' | 'conflict' | 'invalid';
    }>;

export type SeenReceiptLookupResult =
  | Readonly<{ status: 'ok'; receipt: SeenReceiptView }>
  | Readonly<{ status: 'not-found' | 'unavailable' }>;

export type ViewQueryResult =
  | ViewResult
  | RequirementContextResult
  | RequirementSituationResult
  | RiskQueryResult
  | WorkbenchTimelineResult
  | PersonalObservationProjection;

// Additive Workbench timeline projection (M3 #68). This is a read-only
// authorized projection for the requirements timeline: named lifecycle
// nodes, the explicit next node, original/current schedule and reschedule
// occurrences. Planned dates stay date-only; occurrence instants keep their
// offset and are rendered in the confirmed business time zone by consumers.
// Unknown dates, unknown next nodes and partial coverage are expressed as
// absence of a value plus quality, never guessed or collapsed to an empty list.
export type TimelineLifecycle = 'active' | 'completed';
export type TimelineNodeKind = 'phase' | 'milestone';
export type TimelineNodeView = Readonly<{
  id: string;
  kind: TimelineNodeKind;
  label: string;
  state?: ContextNodeState;
  plannedDate?: string;
}>;
export type TimelineEvidenceView = Readonly<{
  id: string;
  nodeId: string;
  label: string;
  observedAt?: string;
  source?: string;
  version?: number;
}>;
// Additive authorized reschedule source basis persisted with a committed
// read-unit occurrence (for example a synthetic loopback requirements source).
export type TimelineOccurrenceBasisView = Readonly<{
  id: string;
  label: string;
  observedAt?: string;
  source?: string;
  version?: number;
}>;
export type TimelineRescheduleView = Readonly<{
  prior: string;
  next: string;
  // Authoritative occurrence instant when the committed source recorded it.
  // Absence means unknown: consumers must not substitute observedAt or a date.
  occurredAt?: string;
  // Optional authorized source metadata that accompanied the committed
  // read-unit occurrence; absent for legacy read-unit/direct commits.
  basis?: TimelineOccurrenceBasisView;
}>;
export type TimelineNextNodeView = Readonly<{
  id: string;
  label: string;
  plannedDate?: string;
}>;
// Additive bounded timeline list continuation metadata (#68b). Present only
// when the caller explicitly requests a paged lifecycle list (pageSize,
// maxItems or continuation). Legacy unpaged list/detail calls omit `page`.
export type TimelinePageLimitation = 'budget-exhausted';
export type TimelinePage = Readonly<{
  hasMore: boolean;
  remainingBudget: number;
  continuation?: string;
  limitations: readonly TimelinePageLimitation[];
}>;
export type TimelineRequirementView = Readonly<{
  id: string;
  title: string;
  lifecycle: TimelineLifecycle;
  schedule: Readonly<{
    original: string;
    current: string;
    rescheduled: boolean;
    changes: readonly TimelineRescheduleView[];
    coverage: ContextCoverage;
  }>;
  nodes: readonly TimelineNodeView[];
  // Projected only from an explicit `state: 'next'` lifecycle node. Never
  // chosen by date, title or array order. null means the source did not make
  // the next node explicit (or made several conflicting ones explicit).
  nextNode: TimelineNextNodeView | null;
  evidence: readonly TimelineEvidenceView[];
  quality: Readonly<{ coverage: ContextCoverage; limitations: readonly ContextLimitation[] }>;
}>;
export type WorkbenchTimelineResult =
  | Readonly<{
      status: 'ok';
      scope: TimelineLifecycle | 'requirement';
      businessTimeZone: string;
      items: readonly TimelineRequirementView[];
      coverage: ContextCoverage;
      limitations: readonly ContextLimitation[];
      version: string;
      // Present only for paged lifecycle list requests; `items` is then one
      // authorized page while `version`/`coverage`/`limitations` describe the
      // complete authorized baseline that the continuation token binds.
      page?: TimelinePage;
    }>
  | Readonly<{ status: 'unavailable' | 'unsupported' | 'cancelled' | 'invalid-request' | 'cursor-invalid' }>;

// Authorized snapshot lifecycle (M3 #64). A snapshot is a full, unpaginated
// authorized projection at a verified cut. Delta transport is deliberately not
// required: this first contract delivers invalidation + fresh snapshots and
// falls back to explicitly bounded polling when no wake transport exists.
export type ViewSnapshotMode = 'invalidation' | 'polling';
export type ViewSnapshotLimitation =
  | 'coverage-unknown'
  | 'source-partial'
  | 'source-unknown'
  | 'invalid-source-record'
  | 'node-budget'
  | 'edge-budget'
  | 'depth-budget'
  | 'evidence-budget';
export type ViewSnapshotQuality = Readonly<{
  coverage: ContextCoverage;
  limitations: readonly ViewSnapshotLimitation[];
}>;
export type ViewSnapshotBasis = Readonly<{
  // Canonical query identity, e.g. requirements.read:* or requirements.context.read:R-101.
  query: string;
  // Opaque immutable snapshot identity derived from query + authorized version + subscription incarnation.
  basis: string;
  // Opaque authorized projection version; changes only when the authorized view/quality changes.
  version: string;
  // Process-scoped subscription generation; a new observe() always gets a new incarnation.
  incarnation: number;
}>;
export type ViewSnapshotData = Extract<ViewQueryResult, { status: 'ok' }>;
export type ViewSnapshot = Readonly<{
  status: 'ok';
  basis: ViewSnapshotBasis;
  quality: ViewSnapshotQuality;
  mode: ViewSnapshotMode;
  // Explicit freshness contract. Even invalidation mode keeps a bounded poll as
  // a safety net because no reliable cross-process push is proven yet.
  freshness: Readonly<{ pollIntervalMs: number; maxStalenessMs: number }>;
  result: ViewSnapshotData;
}>;
export type ViewSnapshotEvent =
  | Readonly<{
      type: 'snapshot';
      sequence: number;
      incarnation: number;
      snapshot: ViewSnapshot;
    }>
  | Readonly<{
      type: 'invalidate';
      sequence: number;
      incarnation: number;
      reason: 'changed';
      previous: Readonly<{ basis: string; version: string }>;
    }>;
export type ViewSnapshotCloseReason =
  | 'disconnected'
  | 'revoked'
  | 'expired'
  | 'capacity'
  | 'generation-closed'
  | 'unavailable'
  | 'unsupported'
  | 'invalid-request'
  | 'error';
export type ViewSnapshotClosed = Readonly<{
  type: 'closed';
  incarnation: number;
  reason: ViewSnapshotCloseReason;
}>;
export interface ViewSnapshotObserver {
  onEvent(event: ViewSnapshotEvent): void;
  onClosed?(closed: ViewSnapshotClosed): void;
}
export interface ViewSnapshotHandle {
  readonly incarnation: number;
  // Explicit bounded-refetch trigger (for example after UI resume). Refetch is
  // coalesced/serialized; it cannot bypass authorization or overwrite a newer incarnation.
  refresh(): void;
  // Releases only this subscription. No further callbacks are delivered.
  cancel(): void;
  active(): boolean;
}
export interface ViewSnapshotScheduler {
  // Coalesced next-turn scheduling for wake hints (default: queueMicrotask).
  defer(task: () => void): () => void;
  // One-shot bounded timer (default: unref'ed setTimeout).
  timer(delayMs: number, task: () => void): () => void;
}

export interface ViewClient {
  query(request: ViewRequest, signal?: AbortSignal): Promise<ViewQueryResult>;
  onClose(listener: () => void): () => void;
  // Optional additive snapshot lifecycle. Legacy/fake ViewClients remain valid.
  observe?(request: ViewRequest, observer: ViewSnapshotObserver): ViewSnapshotHandle;
  // Optional additive, opt-in Delta lifecycle (#65). It shares the existing
  // authorized view result shape and never changes the legacy query/observe
  // Snapshot default. Consumers that do not call it keep Snapshot/invalidation.
  observeDelta?(request: ViewRequest, observer: ViewDeltaObserver): ViewDeltaHandle;
}

// Additive opt-in authorized Delta lifecycle (M3 #65). A Delta frame carries
// the complete authorized visible state after one atomic canonical batch; a
// consumer never receives collection-by-collection partial state. The
// versioned projection name is part of the client contract so a host/consumer
// can prove which mapping produced the visible result. The canonical rc.2
// Snapshot/Delta wire remains owned by @worknerve/contracts/delta.
export type ViewDeltaInvalidationReason =
  | 'base-mismatch'
  | 'stream-mismatch'
  | 'epoch-mismatch'
  | 'protocol-mismatch'
  | 'codec-mismatch'
  | 'digest-conflict'
  | 'receipt-conflict'
  | 'malformed'
  | 'slow-consumer'
  | 'reset'
  | 'changed'
  | 'refresh'
  | 'projection-unavailable'
  | 'rejected';

export type ViewDeltaSnapshot = Readonly<{
  status: 'ok';
  basis: ViewSnapshotBasis;
  quality: ViewSnapshotQuality;
  mode: 'delta';
  projection: string;
  freshness: Readonly<{ pollIntervalMs: number; maxStalenessMs: number }>;
  revision: number;
  result: ViewSnapshotData;
}>;

export type ViewDeltaFrame = Readonly<{
  status: 'ok';
  basis: ViewSnapshotBasis;
  quality: ViewSnapshotQuality;
  projection: string;
  freshness: Readonly<{ pollIntervalMs: number; maxStalenessMs: number }>;
  result: ViewSnapshotData;
  baseRevision: number;
  revision: number;
  commitId: string;
  receiptId: string;
  digest: string;
}>;

export type ViewDeltaEvent =
  | Readonly<{
      type: 'snapshot';
      sequence: number;
      incarnation: number;
      reason: 'baseline' | 'resnapshot' | 'fallback';
      snapshot: ViewDeltaSnapshot | ViewSnapshot;
    }>
  | Readonly<{
      type: 'delta';
      sequence: number;
      incarnation: number;
      frame: ViewDeltaFrame;
    }>
  | Readonly<{
      type: 'invalidate';
      sequence: number;
      incarnation: number;
      reason: ViewDeltaInvalidationReason;
      previous: Readonly<{ basis: string; version: string; revision?: number }>;
    }>;

export interface ViewDeltaObserver {
  onEvent(event: ViewDeltaEvent): void;
  onClosed?(closed: ViewSnapshotClosed): void;
}

export interface ViewDeltaHandle extends ViewSnapshotHandle {}
