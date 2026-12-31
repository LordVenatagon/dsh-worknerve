/**
 * @worknerve/contracts/kernel — Single Source of Truth for WorkNerve v2 (ADR-0008 v2 · Layer 1).
 *
 * All cross-tier protocol enums (ProbeAuthMode, LayerId, WorkMode, ScheduleState,
 * CalendarDayFacet, PrincipalKind, SourceWatermark, SseDelta, ViewSpecV2 shell,
 * and ADR-0007 KernelFactEnvelope) are defined ONLY here.
 */

// ---------------------------------------------------------------------------
// 1. Auth Mode Single Source of Truth (zero duplicate whitelists allowed elsewhere)
// ---------------------------------------------------------------------------
export const PROBE_AUTH_MODES = Object.freeze([
  'token',
  'basic',
  'bearer',
  'browser-session',
  'custom-header',
  'username-password',
  'multi-field',
  'form',
  'otp',
  'qr'
] as const);

export type ProbeAuthMode = (typeof PROBE_AUTH_MODES)[number];

export const STATIC_API_AUTH_MODE_LIST = Object.freeze([
  'token',
  'basic',
  'bearer',
  'custom-header'
] as const);

export const PORTAL_INTERACTIVE_AUTH_MODE_LIST = Object.freeze([
  'browser-session',
  'username-password',
  'multi-field',
  'form',
  'otp',
  'qr'
] as const);

const PROBE_AUTH_MODE_SET = new Set<string>(PROBE_AUTH_MODES);
const STATIC_API_MODE_SET = new Set<string>(STATIC_API_AUTH_MODE_LIST);
const PORTAL_INTERACTIVE_MODE_SET = new Set<string>(PORTAL_INTERACTIVE_AUTH_MODE_LIST);

export function isProbeAuthMode(value: unknown): value is ProbeAuthMode {
  return typeof value === 'string' && PROBE_AUTH_MODE_SET.has(value);
}

export type AuthModeChannel = 'static-api' | 'portal-interactive';

export function classifyProbeAuthChannel(
  mode: ProbeAuthMode,
  platformHint?: string
): AuthModeChannel {
  if (STATIC_API_MODE_SET.has(mode)) {
    return 'static-api';
  }
  if (PORTAL_INTERACTIVE_MODE_SET.has(mode)) {
    return 'portal-interactive';
  }
  const hint = (platformHint ?? '').trim().toLowerCase();
  if (hint === 'portal') {
    return 'portal-interactive';
  }
  return 'portal-interactive';
}

// ---------------------------------------------------------------------------
// 2. Layers, Work Modes & Time-Math Primitives
// ---------------------------------------------------------------------------
export const LAYER_IDS = Object.freeze([
  'delivery',
  'code',
  'ci',
  'calendar',
  'pain',
  'personal'
] as const);

export type LayerId = (typeof LAYER_IDS)[number];

export const DEFAULT_ACTIVE_LAYERS: readonly LayerId[] = Object.freeze([
  'delivery',
  'code',
  'ci',
  'calendar',
  'pain',
  'personal'
]);

export const WORK_MODES = Object.freeze([
  'requirement',
  'incident-or-todo',
  'tech-debt',
  'release-train'
] as const);

export type WorkMode = (typeof WORK_MODES)[number];

export const SCHEDULE_STATES = Object.freeze([
  'scheduled',
  'tbd',
  'unbounded'
] as const);

export type ScheduleState = (typeof SCHEDULE_STATES)[number];

/** Strictly civil business calendar date (`YYYY-MM-DD`), never synthesized into UTC timestamps. */
export type CivilDate = `${number}-${number}-${number}`;

export const CALENDAR_WORK_STATUSES = Object.freeze([
  'workday',
  'weekend',
  'statutory-holiday',
  'makeup-workday'
] as const);

export type CalendarWorkStatus = (typeof CALENDAR_WORK_STATUSES)[number];

export const CALENDAR_RELEASE_STATUSES = Object.freeze([
  'open',
  'freeze',
  'release-window'
] as const);

export type CalendarReleaseStatus = (typeof CALENDAR_RELEASE_STATUSES)[number];

export type CalendarDayFacet = Readonly<{
  civilDate: CivilDate;
  workStatus: CalendarWorkStatus;
  releaseStatus: CalendarReleaseStatus;
  label?: string;
}>;

// ---------------------------------------------------------------------------
// 3. Cross-Source Identity & Multi-Role Participants
// ---------------------------------------------------------------------------
export const PRINCIPAL_KINDS = Object.freeze(['human', 'bot', 'service'] as const);
export type PrincipalKind = (typeof PRINCIPAL_KINDS)[number];

export type ExternalPrincipalRef = Readonly<{
  sourceInstanceId: string;
  externalId: string;
  email?: string;
  displayName?: string;
  kind?: PrincipalKind;
}>;

export type ParticipantRole = 'owner' | 'assignee' | 'reviewer' | 'qa' | 'pm' | 'release-manager' | 'contributor';

export type ParticipantRef = Readonly<{
  personId: string;
  role: ParticipantRole;
}>;

export type CanonicalPerson = Readonly<{
  personId: string;
  kind: PrincipalKind;
  displayName: string;
  primaryEmail?: string;
  accounts: readonly ExternalPrincipalRef[];
  isSelf?: boolean;
}>;

export type PersonIdentityBinding = Readonly<{
  personId: string;
  account: ExternalPrincipalRef;
  verifiedBy: 'sso-id' | 'human-confirmed' | 'local-git-self';
  boundAt: string;
}>;

// ---------------------------------------------------------------------------
// 4. Per-Source Watermark & Health (Partial Offline Degradation)
// ---------------------------------------------------------------------------
export type SourceHealth = 'fresh' | 'expired' | 'schema-drift' | 'error' | 'offline';

export type SourceWatermark = Readonly<{
  sourceId: string;
  kind: string;
  health: SourceHealth;
  observedMs: number;
  watermarkAt: string;
  ttlMs: number;
  httpStatus?: number;
  entityCount?: number;
  reason?: string;
}>;

// ---------------------------------------------------------------------------
// 5. ADR-0007 Kernel Fact Envelopes (Append-Only Double-Temporal Log)
// ---------------------------------------------------------------------------
export type ClaimFacet =
  | 'portal.lifecycle'
  | 'vcs.merge'
  | 'ci.deploy.sit'
  | 'ci.deploy.uat'
  | 'ci.deploy.prod'
  | 'human.note';

export type EntityClaimPayload = Readonly<{
  entityId: string;
  workMode: WorkMode;
  spaceId: string;
  title?: string;
  sourceId: string;
  facet: ClaimFacet;
  status: string;
  /** Optional integer/monotonic revision from source; non-monotonic revisions never overwrite newer claims. */
  sourceRevision?: number;
  observedMs: number;
  scheduleState?: ScheduleState;
  startDate?: CivilDate | null;
  plannedDate?: CivilDate | null;
  participants?: readonly ExternalPrincipalRef[];
  participantRoles?: Readonly<Record<string, ParticipantRole>>;
  note?: string;
  rawMetadata?: Readonly<Record<string, string | number | boolean | null>>;
}>;

export type ScheduleRevisionPayload = Readonly<{
  entityId: string;
  fromDate: CivilDate | null;
  toDate: CivilDate | null;
  revisedAt: string;
  source: 'portal-audit' | 'poll-inferred' | 'human-confirmed';
  reason?: string;
}>;

export type RelationEdgePayload = Readonly<{
  edgeId: string;
  fromId: string;
  toId: string;
  relationKind: 'implements' | 'merges' | 'deploys' | 'blocks' | 'depends-on' | 'anchors-release';
  sourceId: string;
  /** Immutable VCS/CI anchors survive branch renames. */
  commitSha?: string;
  mrIid?: number;
  repo?: string;
  /** Optional Service/Release node anchor for multi-service monorepo fan-out. */
  anchorNodeId?: string;
  evidence?: string;
}>;

export type SpaceUpsertPayload = Readonly<{
  spaceId: string;
  parentId: string | null;
  name: string;
  runDeps?: readonly Readonly<{ targetSpaceId: string; sign: 1 | -1 }>[];
}>;

export type SpaceDriftPayload = Readonly<{
  spaceId: string;
  violationId: string;
  active: boolean;
  reason: string;
}>;

export type HumanCorrectionKind =
  | 'rebind-relation'
  | 'unlink-relation'
  | 'ack-pain'
  | 'snooze-pain'
  | 'pin-focus'
  | 'note';

export type HumanCorrectionPayload = Readonly<{
  correctionId: string;
  kind: HumanCorrectionKind;
  targetId: string;
  painId?: string;
  edgeId?: string;
  newTargetId?: string;
  snoozeUntilMs?: number;
  note?: string;
  pinned?: boolean;
}>;

export type KernelFactPayloadMap = {
  'space.upsert': SpaceUpsertPayload;
  'space.drift': SpaceDriftPayload;
  'entity.claim': EntityClaimPayload;
  'schedule.revision': ScheduleRevisionPayload;
  'relation.link': RelationEdgePayload;
  'relation.unlink': Readonly<{ edgeId: string; reason?: string }>;
  'calendar.day': CalendarDayFacet;
  'identity.bind': PersonIdentityBinding;
  'source.watermark': SourceWatermark;
  'human.correction': HumanCorrectionPayload;
};

export type KernelFactKind = keyof KernelFactPayloadMap;

export type KernelFactInput<K extends KernelFactKind = KernelFactKind> = Readonly<{
  id: string;
  author: string;
  authorKind: 'human' | 'adapter' | 'system';
  authorSeq: number;
  occHlc: number;
  kind: K;
  payload: KernelFactPayloadMap[K];
}>;

export type KernelFactEnvelope<K extends KernelFactKind = KernelFactKind> = KernelFactInput<K> & Readonly<{
  commitSeq: number;
  digest: string;
  recordedAtMs: number;
}>;

// ---------------------------------------------------------------------------
// 6. Projected View Model, Epistemic States, Pain & SSE Delta
// ---------------------------------------------------------------------------
export type EpistemicState = 'blind' | 'drifted' | 'unknown' | 'clean';

export type PainKind =
  | 'semantic-divergence'
  | 'ci-failure'
  | 'freeze-clash'
  | 'source-expired'
  | 'schema-drift'
  | 'space-drift'
  | 'overdue';

export type ProjectedPainAlert = Readonly<{
  painId: string;
  kind: PainKind;
  severity: 'danger' | 'warning';
  entityId?: string;
  spaceId?: string;
  sourceId?: string;
  summary: string;
  evidence: string;
  /** Strictly presentation-level mute/ack; NEVER clears kernel `Drifted` state. */
  presentationMuted: boolean;
  mutedUntilMs?: number;
}>;

export type ProjectedEntity = Readonly<{
  id: string;
  workMode: WorkMode;
  spaceId: string;
  title: string;
  sourceId: string;
  /** Canonical lifecycle strictly from authoritative portal claim (never mutated by code/CI). */
  portalStatus: string;
  /** Effective display progress per Maintainer Decision A4 (may advance from objective code/CI facts). */
  displayStatus: string;
  advancedByCodeOrCi: boolean;
  portalNotYetUpdatedNote?: string;
  scheduleState: ScheduleState;
  startDate: CivilDate | null;
  originalPlanDate: CivilDate | null;
  currentPlanDate: CivilDate | null;
  scheduleRevisions: readonly ScheduleRevisionPayload[];
  participants: readonly ParticipantRef[];
  linkedIds: readonly string[];
  claims: Readonly<Partial<Record<ClaimFacet, Readonly<{ status: string; observedMs: number; sourceId: string; note?: string }>>>>;
  epistemicState: EpistemicState;
  staleSource: boolean;
  pinned: boolean;
  painIds: readonly string[];
}>;

export type ProjectedSpace = Readonly<{
  spaceId: string;
  parentId: string | null;
  name: string;
  epistemicState: EpistemicState;
  entityCount: number;
  painCount: number;
}>;

export type ProjectedWorkspaceSnapshot = Readonly<{
  schemaVersion: 'worknerve.kernel.v2';
  commitSeq: number;
  evalTimeMs: number;
  businessTimeZone: string;
  spaces: readonly ProjectedSpace[];
  entities: readonly ProjectedEntity[];
  relations: readonly RelationEdgePayload[];
  calendarDays: readonly CalendarDayFacet[];
  people: readonly CanonicalPerson[];
  sources: readonly SourceWatermark[];
  pains: readonly ProjectedPainAlert[];
}>;

export type SseDeltaEnvelope = Readonly<{
  schemaVersion: 'worknerve.delta.v2';
  fromCommitSeq: number;
  toCommitSeq: number;
  emittedAtMs: number;
  upsertedEntities: readonly ProjectedEntity[];
  removedEntityIds: readonly string[];
  upsertedSpaces: readonly ProjectedSpace[];
  updatedSources: readonly SourceWatermark[];
  upsertedPains: readonly ProjectedPainAlert[];
  removedPainIds: readonly string[];
}>;

export type DiagnosticEvent = Readonly<{
  seq: number;
  atMs: number;
  category: 'sync' | 'auth' | 'correlation' | 'projection' | 'migration' | 'gitops';
  level: 'info' | 'warn' | 'error';
  sourceId?: string;
  summary: string;
  detail?: Readonly<Record<string, string | number | boolean | null>>;
}>;

/** Frozen versioned ViewSpecV2 shared between Layer 3 Agent tools & Layer 4 Hybrid Canvas UI. */
export type ViewGroupBy = 'flat' | 'space' | 'risk' | 'owner' | 'release-train';
export type ViewZoomPreset = 'day' | 'week' | 'month' | 'quarter';

export type ViewSpecV2 = Readonly<{
  version: 1;
  activeLayers: readonly LayerId[];
  groupBy: ViewGroupBy;
  focusEntityId?: string | null;
  zoomPreset?: ViewZoomPreset;
  scrollToDate?: CivilDate | null;
  filterWorkModes?: readonly WorkMode[];
  filterEpistemic?: readonly EpistemicState[];
  searchQuery?: string;
  /** Maintainer Decision A2: full-screen focused vertical timeline for a leaf entity. */
  verticalLeafEntityId?: string | null;
  highlightEntityIds?: readonly string[];
  /** Concise human/agent reason shown in the Undo toast & top filter badge. */
  reason?: string;
}>;

export type SessionBindingMode = 'auto-latched' | 'manual';

/** Maintainer Decision A5 & Latch-on-Start/Confirm session binding record. */
export type SessionBindingV2 = Readonly<{
  sessionId: string;
  entityId: string;
  spaceId: string;
  bindingMode: SessionBindingMode;
  latchedBranch?: string;
  latchedRepo?: string;
  /** True when initiated from WorkNerve's bottom capsule; hidden from DSH native sidebar until promoted. */
  ephemeralCapsule: boolean;
  /** Flips true ONLY when user explicitly clicks "转入 DSH 原生会话 ↗" (Decision A5). */
  promotedToSidebar: boolean;
  /** True when current Git HEAD diverged from latchedBranch without silent auto-rebind. */
  branchDriftDetected?: boolean;
  observedBranch?: string;
  createdAtMs: number;
  updatedAtMs: number;
}>;

/** Deterministic, prompt-cache-safe context frame for DSH `ctx.systemPrompt.context()`. */
export type DeterministicContextFrameV2 = Readonly<{
  schemaVersion: 'worknerve.context.v2';
  sessionId: string;
  bindingMode: SessionBindingMode;
  entity: Readonly<{
    id: string;
    title: string;
    workMode: WorkMode;
    spaceId: string;
    portalStatus: string;
    displayStatus: string;
    advancedByCodeOrCi: boolean;
    portalNotYetUpdatedNote?: string;
    scheduleState: ScheduleState;
    currentPlanDate: CivilDate | null;
    epistemicState: EpistemicState;
    staleSource: boolean;
    linkedIds: readonly string[];
  }>;
  activePains: readonly Readonly<{
    painId: string;
    kind: PainKind;
    severity: 'danger' | 'warning';
    summary: string;
  }>[];
  upcomingFreezeDates: readonly Readonly<{
    civilDate: CivilDate;
    label?: string;
  }>[];
  branchDriftWarning?: string;
  /** Stable SHA-256 digest of the canonical frame (changes ONLY when business facts change). */
  stableDigest: string;
}>;

export type PainReflexInjectionV2 = Readonly<{
  sessionId: string;
  entityId: string;
  trigger: 'tools/pre-execute' | 'tools/post-execute' | 'agent/pre-step';
  toolName?: string;
  painIds: readonly string[];
  additionalContext: string;
  digest: string;
}>;

export const WORKNERVE_V2_TOOL_NAMES = Object.freeze([
  'worknerve_query_facts',
  'worknerve_set_canvas_view',
  'worknerve_link_session',
  'worknerve_sync_source',
  'worknerve_register_source'
] as const);

export type WorkNerveV2ToolName = (typeof WORKNERVE_V2_TOOL_NAMES)[number];
