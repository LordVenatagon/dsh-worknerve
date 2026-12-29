// Open Adapter SDK contracts (ADR-0005, ED-01/03 aligned).
// Pure TypeScript types and deterministic helpers with zero runtime, storage,
// network, credential or model dependencies.

export const ADAPTER_SDK_VERSION = '1.0.0-draft' as const;

export const STANDARD_ADAPTER_CAPABILITIES = [
  'requirements.read',
  'tasks.read',
  'code.read',
  'deployments.read',
  'calendar.read',
  'calendar.subscribe',
  'identity.read'
] as const;

export type StandardAdapterCapability = (typeof STANDARD_ADAPTER_CAPABILITIES)[number];
export type AdapterCapabilityKey = StandardAdapterCapability | (string & {});

/**
 * Runtime authentication channels managed by the Core Credential Broker:
 * - token: standard personal PAT / API Token / CLI login / token-bearing private URL
 * - browser-session: local personal browser SSO cookie/session for self-built platforms without PAT
 * - public: unauthenticated public or intranet read-only mirror (e.g. statutory holidays)
 */
export type AdapterAuthMode = 'token' | 'browser-session' | 'public';

export type ReadMode = 'baseline' | 'incremental' | 'lookup' | 'replace-window';

export type AdapterFailureCode =
  | 'unauthenticated'
  | 'forbidden'
  | 'not-found'
  | 'rate-limited'
  | 'transient'
  | 'cursor-invalid'
  | 'contract-drift'
  | 'inconsistent-page'
  | 'invalid-data'
  | 'cancelled'
  | 'unsupported'
  | 'revoked';

export type AdapterFailure = Readonly<{
  code: AdapterFailureCode;
  message?: string;
  retryAfterMs?: number;
  diagnosticRef?: string;
}>;

export type AdapterResult<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; error: AdapterFailure }>;

export type SourceRef = Readonly<{
  sourceInstanceId: string;
  resourceType: string;
  externalId: string;
  resourceScope?: string;
  revision?: string;
  locator?: string;
}>;

export type EntityRef = Readonly<{
  namespaceId: string;
  type: string;
  id: string;
}>;

export type RunContext = Readonly<{
  runId: string;
  instanceId: string;
  sourceInstanceId: string;
  authorizationPartition: string;
  accessEpoch: string;
  generation: string;
  scopeKey: string;
  observedAt: string;
  signal: AbortSignal;
}>;

export type OperationDeclaration = Readonly<{
  key: string;
  /** POST is explicitly allowed for read-only query APIs common in self-built platforms. */
  method: 'GET' | 'POST' | 'GRAPHQL' | 'ICAL' | 'CUSTOM_READ';
  readOnly: true;
  description?: string;
}>;

export type CapabilityDeclaration = Readonly<{
  key: AdapterCapabilityKey;
  streamKey: string;
  dependsOn: readonly AdapterCapabilityKey[];
  modes: readonly ReadMode[];
  cursorContractVersion: string;
  operationKeys: readonly string[];
}>;

export type AdapterPluginManifest = Readonly<{
  pluginId: string;
  pluginVersion: string;
  protocolVersion: string;
  sdkVersion: string;
  readOnly: true;
  supportedAuthModes: readonly AdapterAuthMode[];
  capabilities: readonly CapabilityDeclaration[];
  operations: readonly OperationDeclaration[];
  mapperVersion: string;
}>;

export type ReadRequest = Readonly<{
  capabilityKey: AdapterCapabilityKey;
  mode: ReadMode;
  query: Readonly<Record<string, unknown>>;
  checkpoint?: string;
  pageToken?: string;
}>;

/**
 * Narrow capability-injected transport port. Connectors never receive raw
 * credentials, arbitrary URLs, SQLite handles, or other users' contexts.
 */
export type ReadPort = Readonly<{
  read(
    operationKey: string,
    params: Readonly<Record<string, unknown>>,
    signal: AbortSignal
  ): Promise<AdapterResult<unknown>>;
}>;

export type RawObservation = Readonly<{
  source: SourceRef;
  record: unknown;
  observedAt?: string;
  evidenceLocator?: string;
}>;

export type ReadPage = Readonly<{
  observations: readonly RawObservation[];
  nextPageToken?: string;
  snapshotToken?: string;
  coverage: 'complete' | 'partial' | 'unknown';
  candidateCheckpoint?: string;
}>;

export type ConnectionReport = Readonly<{
  status: 'ok' | 'degraded';
  accountRef?: string;
  serverVersion?: string;
  limitations?: readonly string[];
}>;

export type SourceConnector = Readonly<{
  check(ctx: RunContext, port: ReadPort): Promise<AdapterResult<ConnectionReport>>;
  readPage(ctx: RunContext, req: ReadRequest, port: ReadPort): Promise<AdapterResult<ReadPage>>;
}>;

export type NormalizedState = Readonly<{
  phase?: string;
  completion: 'complete' | 'not-complete' | 'cancelled' | 'unknown';
  sourceState?: string;
}>;

export type NormalizedEntityKind =
  | 'work.requirement'
  | 'work.task'
  | 'work.defect'
  | 'work.incident'
  | 'work.change'
  | 'work.document'
  | 'work.discussion'
  | 'code.branch'
  | 'code.commit'
  | 'code.merge-request'
  | 'delivery.build'
  | 'delivery.deployment'
  | 'calendar.window';

export type CorrelationRelationType =
  | 'belongs_to'
  | 'implements'
  | 'verifies'
  | 'produces'
  | 'depends_on'
  | 'blocked_by'
  | 'related_to';

/**
 * Unresolved external link clue emitted during mapping or rule extraction.
 * Resolved asynchronously and incrementally by the Core Correlation Engine.
 */
export type LinkHint = Readonly<{
  hintId: string;
  fromKind: NormalizedEntityKind;
  fromId: string;
  sourceInstanceId: string;
  relationType: CorrelationRelationType;
  targetKind: NormalizedEntityKind;
  matchMode: 'exact-id' | 'exact-display-id' | 'title-match' | 'branch-name' | 'commit-sha';
  rawValue: string;
  ruleId: string;
  evidenceRef?: string;
}>;

export type RequirementCandidate = Readonly<{
  kind: 'work.requirement';
  id: string;
  displayId?: string;
  title: string;
  state: NormalizedState;
  plannedDate?: string;
  actualDate?: string;
  ownerRef?: string;
  source: SourceRef;
  evidenceRefs: readonly string[];
  groupKey: string;
}>;

/**
 * First-class work task aligned with rc.2 (`work.task` only requires title).
 * `requirementRef` is optional so standalone / unlinked todo tasks are
 * preserved without fabricating a parent requirement.
 */
export type TaskCandidate = Readonly<{
  kind: 'work.task' | 'work.defect' | 'work.incident' | 'work.change';
  id: string;
  displayId?: string;
  taskType?: string;
  title: string;
  state: NormalizedState;
  requirementRef?: string;
  plannedDate?: string;
  actualDate?: string;
  ownerRef?: string;
  source: SourceRef;
  evidenceRefs: readonly string[];
  groupKey: string;
}>;

export type CodeActivityCandidate = Readonly<{
  kind: 'code.branch' | 'code.commit' | 'code.merge-request';
  id: string;
  repository: string;
  branch?: string;
  targetBranch?: string;
  commitSha?: string;
  title?: string;
  message?: string;
  mergedAt?: string;
  authorRef?: string;
  mergedCommitShas?: readonly string[];
  source: SourceRef;
  evidenceRefs: readonly string[];
  groupKey: string;
}>;

export type DeliveryRecordCandidate = Readonly<{
  kind: 'delivery.build' | 'delivery.deployment';
  id: string;
  jobName: string;
  environment?: string;
  status: 'running' | 'succeeded' | 'failed' | 'aborted' | 'unknown';
  branch?: string;
  commitSha?: string;
  buildParams?: Readonly<Record<string, string>>;
  observedAt: string;
  source: SourceRef;
  evidenceRefs: readonly string[];
  groupKey: string;
}>;

export type CalendarRole =
  | 'public-statutory'
  | 'enterprise-workday'
  | 'enterprise-freeze'
  | 'enterprise-release'
  | 'personal-private';

export type CalendarDayKind = 'holiday' | 'workday' | 'freeze' | 'release-window';

export type CalendarCandidate = Readonly<{
  kind: 'calendar.window';
  id: string;
  calendarRole: CalendarRole;
  businessTimeZone: string;
  from: string;
  through: string;
  mode: 'replace-window';
  coverage: 'complete';
  revision: number;
  observedAt: string;
  days: readonly Readonly<{ date: string; kind: CalendarDayKind; label: string }>[];
  entries?: readonly Readonly<{ date: string; time?: string; label: string }>[];
  source: SourceRef;
  groupKey: string;
}>;

export type DocumentCandidate = Readonly<{
  kind: 'work.document';
  entityId: string;
  /** Optional uniform id alias when paired with NormalizedCandidate helpers. */
  id?: string;
  sourceInstanceId: string;
  resourceType: string;
  title: string;
  summary?: string;
  url?: string;
  version?: string;
  updatedAt?: string;
  author?: string;
  spaceKey?: string;
  linkedEntityIds?: readonly string[];
  rawMeta?: Readonly<Record<string, unknown>>;
  source?: SourceRef;
  evidenceRefs?: readonly string[];
  groupKey?: string;
}>;

export type DiscussionCandidate = Readonly<{
  kind: 'work.discussion';
  entityId: string;
  /** Optional uniform id alias when paired with NormalizedCandidate helpers. */
  id?: string;
  sourceInstanceId: string;
  resourceType: string;
  title: string;
  body?: string;
  url?: string;
  occurredAt?: string;
  author?: string;
  channelName?: string;
  linkedEntityIds?: readonly string[];
  rawMeta?: Readonly<Record<string, unknown>>;
  source?: SourceRef;
  evidenceRefs?: readonly string[];
  groupKey?: string;
}>;

export type NormalizedCandidate =
  | RequirementCandidate
  | TaskCandidate
  | CodeActivityCandidate
  | DeliveryRecordCandidate
  | CalendarCandidate
  | DocumentCandidate
  | DiscussionCandidate;

export type MappingInput = Readonly<{
  observations: readonly RawObservation[];
  observedAt: string;
  sourceInstanceId: string;
  ruleSetRef: string;
  semanticVersionRef: string;
}>;

export type MappingDiagnostic = Readonly<{
  code: string;
  message: string;
  groupKey?: string;
}>;

export type MappingOutput = Readonly<{
  requirements?: readonly RequirementCandidate[];
  tasks?: readonly TaskCandidate[];
  codeActivities?: readonly CodeActivityCandidate[];
  deliveryRecords?: readonly DeliveryRecordCandidate[];
  calendars?: readonly CalendarCandidate[];
  documents?: readonly DocumentCandidate[];
  discussions?: readonly DiscussionCandidate[];
  linkHints?: readonly LinkHint[];
  diagnostics?: readonly MappingDiagnostic[];
}>;

export type SemanticMapper = Readonly<{
  map(input: MappingInput): MappingOutput;
}>;

export type AdapterPlugin = Readonly<{
  manifest: AdapterPluginManifest;
  connector: SourceConnector;
  mapper: SemanticMapper;
}>;

// ============================================================================
// 6-Layer Enterprise & System Trusted Asset Package Schemas (ADR-0005)
// ============================================================================

/**
 * Shared trusted asset governance skeleton:
 * - 'enterprise': 1 shared package per enterprise (cross-platform facts + standards)
 * - 'system': N on-demand mounted packages per business system (future vertical context)
 */
export type AssetScope = 'enterprise' | 'system';

/** Layer 1: Non-secret multi-instance platform topology template. */
export type SourceTopologyInstance = Readonly<{
  instanceId: string;
  sourceInstanceId: string;
  pluginId: string;
  pluginVersion: string;
  label: string;
  environment?: string;
  /** Optional declared target intranet platform version (e.g. 'gitlab-15.11', 'jenkins-2.387') for offline prep & drift detection. */
  targetPlatformVersion?: string;
  authMode: AdapterAuthMode;
  allowedHosts: readonly string[];
  allowedOperations: readonly string[];
  scopeConfig: Readonly<Record<string, unknown>>;
}>;

/** Layer 2: Enterprise semantic dictionary entry. */
export type SemanticDescriptor = Readonly<{
  formatVersion: '0.1';
  semanticId: string;
  version: string;
  kind: 'state-term' | 'milestone-term' | 'relation-term' | 'task-type-term' | 'calendar-term';
  applicability: Readonly<Record<string, string>>;
  definition: string;
  canonicalTarget: string;
  groupKey: string;
  evidenceRefs: readonly string[];
}>;

/** Layer 3: Cross-platform correlation rule (configured via Workshop, never hardcoded in Core). */
export type CorrelationRuleSpec = Readonly<{
  ruleId: string;
  version: string;
  description: string;
  fromKinds: readonly NormalizedEntityKind[];
  targetKind: NormalizedEntityKind;
  relationType: CorrelationRelationType;
  matchMode: LinkHint['matchMode'];
  /** Optional regex pattern with capture group 1 when declarative extraction is sufficient. */
  pattern?: string;
  /** Which field on the source record to inspect (e.g. 'branch', 'message', 'requirementRef', 'buildParams.REQ_ID'). */
  sourceField?: string;
  groupKey: string;
  evidenceRefs: readonly string[];
}>;

export type CorrelationExtractor = (record: NormalizedCandidate) => readonly LinkHint[];

/** Layer 3: Identity alignment rule (alignment != permission union). */
export type IdentityAlignmentRule = Readonly<{
  ruleId: string;
  sourceInstanceId: string;
  fieldPath: string;
  identityDomain: string;
  role: 'owner' | 'developer' | 'author' | 'triggerer' | 'reviewer';
}>;

/** Layer 4: Enterprise-wide (or system-scoped) reusable standards & shared knowledge. */
export type EnterpriseStandardCategory =
  | 'git-commit'
  | 'branch-naming'
  | 'merge-policy'
  | 'release-window'
  | 'calendar-policy'
  | 'documentation'
  | 'engineering-constraint'
  | 'system-knowledge';

export type EnterpriseStandardSpec = Readonly<{
  standardId: string;
  version: string;
  category: EnterpriseStandardCategory;
  title: string;
  summary: string;
  rules: readonly string[];
  docLinks?: readonly string[];
  applicableScopes?: readonly string[];
  evidenceRefs?: readonly string[];
}>;

export type CalendarPolicySpec = Readonly<{
  policyId: string;
  version: string;
  businessTimeZone: string;
  precedence: readonly ('enterprise-freeze' | 'enterprise-workday' | 'public-statutory' | 'weekend')[];
  freezeBlocksRelease: boolean;
}>;

/** Layer 5: Field-level source authority and pure-data consumption hints. */
export type AuthorityDeclaration = Readonly<{
  declarationId: string;
  sourceInstanceId: string;
  entityKind: NormalizedEntityKind;
  authoritativeFields: readonly string[];
  nonAuthoritativeClaims?: readonly string[];
  groupKey: string;
}>;

export type ConsumptionHint = Readonly<{
  hintId: string;
  targetSemanticId: string;
  surface: 'workbench' | 'agent' | 'both';
  label: string;
  explanation: string;
  constraints?: readonly string[];
}>;

/**
 * Declarative custom workbench layer specification (ADR-0005 Workshop capability).
 * Purely declarative filter & presentation metadata — zero executable code,
 * zero inline secrets, strictly evaluated over already-authorized subject facts.
 */
export type CustomLayerScope = 'enterprise' | 'personal';

export type CustomLayerPresentation = 'timeline-track' | 'overlay-band' | 'side-feed' | 'badge-alert';

export type CustomLayerFilter = Readonly<{
  entityKinds?: readonly NormalizedEntityKind[];
  sourceInstanceIds?: readonly string[];
  resourceTypes?: readonly string[];
  groupKeys?: readonly string[];
  taskTypes?: readonly string[];
  standaloneOnly?: boolean;
  linkedOnly?: boolean;
  completionStates?: readonly NormalizedState['completion'][];
  phases?: readonly string[];
  deliveryStatuses?: readonly DeliveryRecordCandidate['status'][];
  calendarRoles?: readonly CalendarRole[];
  includeRelations?: boolean;
  includeAmbiguitiesOnly?: boolean;
  ownerRefs?: readonly string[];
  titleContains?: string;
}>;

export type CustomLayerSpec = Readonly<{
  layerId: string;
  version: string;
  title: string;
  description?: string;
  presentation: CustomLayerPresentation;
  defaultVisible: boolean;
  order: number;
  filter: CustomLayerFilter;
  groupKey: string;
  evidenceRefs?: readonly string[];
}>;

/** Layer 6: Verification fixtures, evidence and governance metadata. */
export type AdapterTestFixture = Readonly<{
  fixtureId: string;
  description: string;
  kind: 'positive' | 'counterexample';
  groupKey: string;
}>;

/**
 * L2 custom TS/JS Connector/Mapper module declaration inside an enterprise adapter package (ADR-0005 §2.2 & §6).
 * Executed in isolated independent verification / child-process host boundaries with ReadPort-only access.
 */
export type CustomConnectorModuleSpec = Readonly<{
  moduleId: string;
  pluginId: string;
  /** Safe relative module path inside the packaged enterprise adapter (e.g. 'connectors/selfbuilt-req.mjs'). */
  entry: string;
  exportName: string;
  sha256: string;
  language: 'esm' | 'ts';
  description?: string;
  groupKey: string;
}>;

export type CustomModuleSpec = CustomConnectorModuleSpec;

/** Independent Holdout/Oracle validator case result attached to an enterprise adapter release. */
export type AdapterValidationCaseResult = Readonly<{
  caseId: string;
  kind: 'positive' | 'counterexample' | 'security-gate' | 'schema-gate';
  groupKey: string;
  passed: boolean;
  detail: string;
}>;

export type AdapterValidationReport = Readonly<{
  reportVersion: '1';
  packageId: string;
  packageVersion: string;
  manifestDigest: string;
  validatedAt: string;
  validatorMode: 'independent-subprocess' | 'independent-inprocess';
  passed: boolean;
  totalCases: number;
  passedCases: number;
  failedCases: number;
  cases: readonly AdapterValidationCaseResult[];
  limitations: readonly string[];
}>;

/** T03 PER-002 personal perception preference stored locally per subject (never enters shared enterprise manifest). */
export type PersonalPerceptionRuleKind =
  | 'mute-source'
  | 'highlight-task-type'
  | 'pin-target'
  | 'label-alias'
  | 'focus-filter';

export type PersonalPerceptionRule = Readonly<{
  ruleId: string;
  subject: string;
  kind: PersonalPerceptionRuleKind;
  target: string;
  value?: string;
  reason: string;
  confirmedAt: string;
}>;

/** T06 / ED-07 unified feedback triage record separating personal preferences from enterprise semantic defects. */
export type FeedbackTriageCategory =
  | 'personal-preference'
  | 'enterprise-semantic-error'
  | 'mapping-drift'
  | 'correlation-error';

export type FeedbackTriageRecord = Readonly<{
  feedbackId: string;
  subject: string;
  category: FeedbackTriageCategory;
  targetId?: string;
  groupKey?: string;
  summary: string;
  sanitizedDetail: string;
  status: 'open' | 'confirmed-local' | 'quarantined' | 'resolved';
  createdAt: string;
  resolvedAt?: string;
  resolutionNote?: string;
}>;

/**
 * Optional non-secret resource reference slot reserved for future System-level
 * Adapter outbound tool plugins (e.g. DB, SSH, workflow plugins). Execution
 * protocols remain deferred to the System Adapter phase; secrets are forbidden.
 */
export type SystemResourceDescriptorRef = Readonly<{
  resourceId: string;
  kind: 'database' | 'ssh-host' | 'environment' | 'workflow' | (string & {});
  label: string;
  environment?: string;
  nonSecretSpec: Readonly<Record<string, unknown>>;
}>;

export type TrustedAssetPackageManifest = Readonly<{
  formatVersion: '1';
  packageId: string;
  packageVersion: string;
  scope: AssetScope;
  /** Required when scope === 'system'; forbidden when scope === 'enterprise'. */
  systemId?: string;
  dependsOnEnterprise?: Readonly<{ packageId: string; minVersion: string }>;
  protocolVersion: string;
  sdkVersion: string;
  plugins: readonly Readonly<{ pluginId: string; pluginVersion: string }>[];
  /** Optional L2 custom Connector/Mapper modules bundled with the enterprise package (zero inline secrets). */
  customModules?: readonly CustomConnectorModuleSpec[];
  topology: readonly SourceTopologyInstance[];
  semantics: readonly SemanticDescriptor[];
  correlationRules: readonly CorrelationRuleSpec[];
  identityRules: readonly IdentityAlignmentRule[];
  standards: readonly EnterpriseStandardSpec[];
  calendarPolicy?: CalendarPolicySpec;
  authorities: readonly AuthorityDeclaration[];
  consumptionHints: readonly ConsumptionHint[];
  /** Optional enterprise-shared declarative custom workbench layer presets (Layer 6). */
  layers?: readonly CustomLayerSpec[];
  /** Reserved non-secret resource refs for future system-level outbound plugins. */
  resourceDescriptors?: readonly SystemResourceDescriptorRef[];
  fixtures: readonly AdapterTestFixture[];
  evidenceRefs: readonly string[];
}>;

export type AssetRevisionImpact =
  | Readonly<{
      impact: 'no-change';
      requiresKnowledgeGuard: false;
      refreshRegistryOnly: false;
      affectedGroups: readonly string[];
    }>
  | Readonly<{
      impact: 'standard-refresh';
      requiresKnowledgeGuard: false;
      refreshRegistryOnly: true;
      affectedGroups: readonly string[];
      changedStandards: readonly string[];
    }>
  | Readonly<{
      impact: 'mapping-correction';
      requiresKnowledgeGuard: true;
      refreshRegistryOnly: false;
      affectedGroups: readonly string[];
      changedSections: readonly string[];
    }>;

// ============================================================================
// Domain DTO Types (Single Source of Truth replacing leaked Persisted*Record)
// ============================================================================

export type AssetHistoryEntry = Readonly<{
  digest: string;
  scope: AssetScope;
  slotKey: string;
  packageId: string;
  packageVersion: string;
  approvedBy: string;
  approvedAt: string;
  knownBad: boolean;
  revoked: boolean;
}>;

export type FeedbackTriageEntry = Readonly<{
  feedbackId: string;
  subject: string;
  category: string;
  targetId: string | null;
  groupKey: string | null;
  summary: string;
  sanitizedDetail: string;
  status: 'open' | 'confirmed-local' | 'quarantined' | 'resolved';
  createdAt: string;
  resolvedAt: string | null;
  resolutionNote: string | null;
}>;

export type HostArtifactEntry = Readonly<{
  subject: string;
  artifactId: string;
  sessionId: string;
  workspaceId: string | null;
  targetId: string;
  kind: 'branch' | 'commit' | 'pr' | 'files';
  label: string;
  ref: string | null;
  observedAt: string;
}>;

export type PerceptionRuleEntry = Readonly<{
  subject: string;
  ruleId: string;
  kind: string;
  target: string;
  value: string | null;
  reason: string;
  confirmedAt: string;
}>;

export type QuarantineStatus = 'active' | 'pending-verification' | 'resolved';

export type QuarantineRecordEntry = Readonly<{
  groupKey: string;
  reason: string;
  feedbackId: string | null;
  quarantinedAt: string;
  status: QuarantineStatus;
  pendingSince?: string | null;
  verifiedBySyncAt?: string | null;
  resolvedAt?: string | null;
  resolutionNote?: string | null;
}>;

export type ScheduleHistoryEntry = Readonly<{
  subject: string;
  requirementId: string;
  originalPlan: string;
  currentPlan: string;
  changesJson: string;
  updatedAt: string;
}>;

export type SourceCheckpointEntry = Readonly<{
  subject: string;
  sourceInstanceId: string;
  capability: string;
  scopeKey: string;
  cursor: string;
  updatedAt: string;
}>;

export type SourceHealthEntry = Readonly<{
  subject: string;
  sourceInstanceId: string;
  status: 'fresh' | 'stale' | 'unknown';
  lastObservedAt: string | null;
  reason: string | null;
  updatedAt: string;
}>;

/** Disjoint principal kinds defined by ADR 0007 §2.4. */
export type KernelPrincipalKind = 'human' | 'agent' | 'adapter';

export type KernelPrincipal = Readonly<{
  kind: KernelPrincipalKind;
  id: string;
}>;

/** Unified proposal envelope for human-confirmed state mutations, Zero-Echo Dock auth, and Publish Gates (ADR 0007). */
export type ProposalKind =
  | 'feedback-proposal'
  | 'credential-request'
  | 'approval-request'
  | 'publish-gate';

export type ProposalEnvelope<TPayload = Readonly<Record<string, unknown>>> = Readonly<{
  proposalId: string;
  kind: ProposalKind;
  subject: string;
  spaceId: string;
  authGeneration: number;
  sessionId?: string;
  expiresAt: string;
  summary: string;
  payloadHash: string;
  payload: TPayload;
}>;

export type SessionBindingRecord = Readonly<{
  sessionId: string;
  subject: string;
  targetKind: 'requirement' | 'phase' | 'task' | 'portfolio' | 'unbound';
  targetId: string | null;
  requirementId: string | null;
  workspacePath: string | null;
  status: 'bound' | 'suggested' | 'cleared' | 'detached';
  confidence: number;
  payloadJson: string;
  updatedAt: string;
  /** Additive Wave 0 / ADR 0007 anti-rebind & Space persistence fields. */
  detachedAt?: string | null;
  antiRebindUntilEpoch?: number | null;
  boundGitBranch?: string | null;
  spaceId?: string;
}>;

export type ArchivedAssetManifestRecord = Readonly<{
  packageId: string;
  version: string;
  manifestDigest: string;
  manifestJson: string;
  validationReportJson: string | null;
  archivedAt: string;
}>;

export type SeenReceiptRecord = Readonly<{
  subject: string;
  targetKey: string;
  seenRevision: number;
  seenAt: string;
}>;

export type WorkshopWorkspaceRecord = Readonly<{
  workspacePath: string;
  label: string;
  mode: 'default' | 'bound-repo';
  boundAt: string;
}>;

/**
 * Normalizes a local Adapter Workshop workspace path into a canonical lookup key:
 * - Converts backslashes to forward slashes and trims trailing slashes (preserving '/' and 'c:/').
 * - Lowercases Windows drive paths (e.g. 'D:/Repo' -> 'd:/repo') and UNC paths ('//host/share')
 *   for case-insensitive matching while preserving POSIX path case.
 */
export function normalizeWorkshopWorkspacePath(workspacePath: string): string {
  if (typeof workspacePath !== 'string') return '';
  const slashes = workspacePath.trim().replace(/\\/g, '/');
  if (slashes.length === 0) return '';
  if (/^\/+$/.test(slashes)) return '/';
  if (/^[A-Za-z]:\/+$/.test(slashes)) return `${slashes.slice(0, 2).toLowerCase()}/`;
  const stripped = slashes.replace(/\/+$/, '');
  if (/^[A-Za-z]:(?:\/|$)/.test(stripped) || stripped.startsWith('//')) {
    return stripped.toLowerCase();
  }
  return stripped;
}

// ============================================================================
// Pure Deterministic Validation & Canonicalization Helpers
// ============================================================================

const IDENTIFIER_RE = /^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,95}$/;
const CAPABILITY_RE = /^[a-z][a-z0-9_.-]{1,63}$/;
const SHA256_DIGEST_RE = /^sha256:[a-f0-9]{64}$/;
const HOST_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*(?::[1-9]\d{0,4})?$/i;

const FORBIDDEN_SECRET_KEYS = new Set([
  'token',
  'accesstoken',
  'refreshtoken',
  'apitoken',
  'pat',
  'password',
  'passwd',
  'secret',
  'clientsecret',
  'cookie',
  'cookies',
  'set-cookie',
  'authorization',
  'privatekey',
  'credential',
  'credentials'
]);

const SECRET_VALUE_PATTERNS: readonly RegExp[] = [
  /^[a-z]+:\/\/[^/\s:@]+:[^/\s@]+@/i, // URL with embedded user:pass@
  /[?&](?:token|access_token|api_key|apikey|secret|password|key|sig)=[^&\s]+/i, // Query-string secret
  /^Bearer\s+[A-Za-z0-9._~+/=-]{8,}$/i,
  /^(?:ghp|gho|ghu|ghs|ghr|glpat)-[A-Za-z0-9_-]{12,}$/i
];

export const SECRET_SCRUB_PATTERNS: readonly RegExp[] = Object.freeze([
  /\bBearer\s+[A-Za-z0-9._~+/=-]{6,}/gi,
  /\b(?:ghp|gho|ghu|ghs|ghr|glpat|xoxb|xoxp)[_-][A-Za-z0-9_-]{8,}/gi,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/g,
  /[a-z]+:\/\/[^/\s:@'"`]+:[^/\s@'"`]+@/gi,
  /[?&](?:token|access_token|refresh_token|api_key|apikey|secret|password|passwd|key|sig|jwt)=[^&\s'"`]+/gi,
  /\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|private[_-]?key|token|password|passwd|secret|cookie|set-cookie|apikey|authorization)\s*[:=]\s*(?:'[^'\r\n]*'|"[^"\r\n]*"|`[^`\r\n]*`|[^\s,;'"}]+)/gi
]);

/**
 * Deterministically scrubs secret tokens, cookies, embedded URL credentials,
 * private keys, and sensitive query parameters from diagnostic or feedback text.
 */
export function scrubSecretText(text: string): string {
  if (typeof text !== 'string' || text.length === 0) return '';
  let clean = text;
  clean = clean.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{6,}/gi, '[REDACTED]');
  clean = clean.replace(/\b(?:ghp|gho|ghu|ghs|ghr|glpat|xoxb|xoxp)[_-][A-Za-z0-9_-]{8,}/gi, '[REDACTED]');
  clean = clean.replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED]');
  clean = clean.replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----/g, '[REDACTED]');
  clean = clean.replace(/([a-z]+:\/\/)[^/\s:@'"`]+:[^/\s@'"`]+@/gi, '$1[REDACTED]@');
  clean = clean.replace(/([?&](?:token|access_token|refresh_token|api_key|apikey|secret|password|passwd|key|sig|jwt)=)[^&\s'"`]+/gi, '$1[REDACTED]');
  clean = clean.replace(
    /\b((?:api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|private[_-]?key|token|password|passwd|secret|cookie|set-cookie|apikey|authorization)\s*[:=]\s*)(?:'[^'\r\n]*'|"[^"\r\n]*"|`[^`\r\n]*`|[^\s,;'"}]+)/gi,
    '$1[REDACTED]'
  );
  return clean;
}

export function isValidIdentifier(value: unknown): value is string {
  return typeof value === 'string' && IDENTIFIER_RE.test(value);
}

export function isValidCapabilityKey(value: unknown): value is AdapterCapabilityKey {
  return typeof value === 'string' && CAPABILITY_RE.test(value);
}

export function isValidSha256Digest(value: unknown): value is string {
  return typeof value === 'string' && SHA256_DIGEST_RE.test(value);
}

export function isValidAllowedHost(value: unknown): value is string {
  return typeof value === 'string' && HOST_RE.test(value);
}

/**
 * Canonical deterministic JSON serialization with recursively sorted object keys.
 * Rejects non-finite numbers, functions, symbols, undefined in arrays, or cycles.
 */
export function canonicalStableJson(value: unknown): string {
  const seen = new WeakSet<object>();

  function encode(node: unknown): string {
    if (node === null) return 'null';
    if (typeof node === 'boolean') return node ? 'true' : 'false';
    if (typeof node === 'number') {
      if (!Number.isFinite(node)) throw new Error('Non-finite number in canonical JSON');
      return JSON.stringify(node);
    }
    if (typeof node === 'string') return JSON.stringify(node);
    if (typeof node !== 'object') throw new Error('Unsupported value type in canonical JSON');
    if (seen.has(node)) throw new Error('Circular structure in canonical JSON');
    seen.add(node);
    try {
      if (Array.isArray(node)) {
        return '[' + node.map(item => encode(item)).join(',') + ']';
      }
      const record = node as Record<string, unknown>;
      const keys = Object.keys(record).filter(k => record[k] !== undefined).sort();
      return '{' + keys.map(k => JSON.stringify(k) + ':' + encode(record[k])).join(',') + '}';
    } finally {
      seen.delete(node);
    }
  }

  return encode(value);
}

/**
 * Recursively detects accidental inline secrets, cookies, credentials, or
 * token-bearing URLs inside shared asset manifests or configurations.
 */
export function findForbiddenSecretPath(value: unknown, path = '$'): string | undefined {
  if (typeof value === 'string') {
    for (const pattern of SECRET_VALUE_PATTERNS) {
      if (pattern.test(value)) return path;
    }
    return undefined;
  }
  if (!value || typeof value !== 'object') return undefined;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const hit = findForbiddenSecretPath(value[i], `${path}[${i}]`);
      if (hit) return hit;
    }
    return undefined;
  }
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const normalized = key.toLowerCase().replace(/[_-]/g, '');
    if (FORBIDDEN_SECRET_KEYS.has(normalized) || FORBIDDEN_SECRET_KEYS.has(key.toLowerCase())) {
      return `${path}.${key}`;
    }
    const hit = findForbiddenSecretPath(child, `${path}.${key}`);
    if (hit) return hit;
  }
  return undefined;
}

export function validatePluginManifest(manifest: unknown): Readonly<{ ok: true } | { ok: false; reason: string }> {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return { ok: false, reason: 'manifest-not-object' };
  }
  const m = manifest as Partial<AdapterPluginManifest>;
  if (!isValidIdentifier(m.pluginId)) return { ok: false, reason: 'invalid-plugin-id' };
  if (!isValidIdentifier(m.pluginVersion)) return { ok: false, reason: 'invalid-plugin-version' };
  if (!isValidIdentifier(m.protocolVersion)) return { ok: false, reason: 'invalid-protocol-version' };
  if (!isValidIdentifier(m.sdkVersion)) return { ok: false, reason: 'invalid-sdk-version' };
  if (!isValidIdentifier(m.mapperVersion)) return { ok: false, reason: 'invalid-mapper-version' };
  if (m.readOnly !== true) return { ok: false, reason: 'must-be-read-only' };
  if (!Array.isArray(m.supportedAuthModes) || m.supportedAuthModes.length === 0) {
    return { ok: false, reason: 'missing-auth-modes' };
  }
  for (const mode of m.supportedAuthModes) {
    if (mode !== 'token' && mode !== 'browser-session' && mode !== 'public') {
      return { ok: false, reason: 'invalid-auth-mode' };
    }
  }
  if (!Array.isArray(m.operations) || m.operations.length === 0) {
    return { ok: false, reason: 'missing-operations' };
  }
  const opKeys = new Set<string>();
  for (const op of m.operations) {
    if (!op || !isValidIdentifier(op.key) || op.readOnly !== true || opKeys.has(op.key)) {
      return { ok: false, reason: 'invalid-operation' };
    }
    if (!['GET', 'POST', 'GRAPHQL', 'ICAL', 'CUSTOM_READ'].includes(op.method)) {
      return { ok: false, reason: 'invalid-operation-method' };
    }
    opKeys.add(op.key);
  }
  if (!Array.isArray(m.capabilities) || m.capabilities.length === 0) {
    return { ok: false, reason: 'missing-capabilities' };
  }
  const capKeys = new Set<string>();
  for (const cap of m.capabilities) {
    if (!cap || !isValidCapabilityKey(cap.key) || capKeys.has(cap.key)) {
      return { ok: false, reason: 'invalid-capability-key' };
    }
    if (!isValidIdentifier(cap.streamKey) || !isValidIdentifier(cap.cursorContractVersion)) {
      return { ok: false, reason: 'invalid-capability-stream' };
    }
    if (!Array.isArray(cap.modes) || cap.modes.length === 0) {
      return { ok: false, reason: 'invalid-capability-modes' };
    }
    if (!Array.isArray(cap.operationKeys) || cap.operationKeys.length === 0 ||
        cap.operationKeys.some((key: unknown) => typeof key !== 'string' || !opKeys.has(key))) {
      return { ok: false, reason: 'undeclared-capability-operation' };
    }
    capKeys.add(cap.key);
  }
  for (const cap of m.capabilities) {
    if (!Array.isArray(cap.dependsOn)) return { ok: false, reason: 'invalid-capability-deps' };
    for (const dep of cap.dependsOn) {
      if (dep === cap.key || !capKeys.has(dep)) return { ok: false, reason: 'unresolved-capability-dep' };
    }
  }
  return { ok: true };
}

const CUSTOM_LAYER_PRESENTATIONS = new Set<CustomLayerPresentation>([
  'timeline-track',
  'overlay-band',
  'side-feed',
  'badge-alert'
]);

export function validateCustomLayerSpec(
  layer: unknown
): Readonly<{ ok: true } | { ok: false; reason: string; path?: string }> {
  if (!layer || typeof layer !== 'object' || Array.isArray(layer)) {
    return { ok: false, reason: 'custom-layer-not-object' };
  }
  const secretHit = findForbiddenSecretPath(layer);
  if (secretHit) return { ok: false, reason: 'forbidden-inline-secret', path: secretHit };
  const l = layer as Partial<CustomLayerSpec>;
  if (!isValidIdentifier(l.layerId) || !isValidIdentifier(l.version) || !isValidIdentifier(l.groupKey)) {
    return { ok: false, reason: 'invalid-custom-layer-identity' };
  }
  if (typeof l.title !== 'string' || l.title.trim().length === 0 || l.title.length > 120) {
    return { ok: false, reason: 'invalid-custom-layer-title' };
  }
  if (!l.presentation || !CUSTOM_LAYER_PRESENTATIONS.has(l.presentation)) {
    return { ok: false, reason: 'invalid-custom-layer-presentation' };
  }
  if (typeof l.defaultVisible !== 'boolean' || typeof l.order !== 'number' || !Number.isFinite(l.order)) {
    return { ok: false, reason: 'invalid-custom-layer-display' };
  }
  if (!l.filter || typeof l.filter !== 'object' || Array.isArray(l.filter)) {
    return { ok: false, reason: 'invalid-custom-layer-filter' };
  }
  if (l.filter.standaloneOnly === true && l.filter.linkedOnly === true) {
    return { ok: false, reason: 'conflicting-custom-layer-task-filter' };
  }
  if (l.filter.titleContains !== undefined && (typeof l.filter.titleContains !== 'string' || l.filter.titleContains.length > 120)) {
    return { ok: false, reason: 'invalid-custom-layer-title-filter' };
  }
  return { ok: true };
}

export function validateAssetPackageManifest(
  manifest: unknown
): Readonly<{ ok: true } | { ok: false; reason: string; path?: string }> {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return { ok: false, reason: 'manifest-not-object' };
  }
  const secretHit = findForbiddenSecretPath(manifest);
  if (secretHit) return { ok: false, reason: 'forbidden-inline-secret', path: secretHit };

  const m = manifest as Partial<TrustedAssetPackageManifest>;
  if (m.formatVersion !== '1') return { ok: false, reason: 'unsupported-format-version' };
  if (!isValidIdentifier(m.packageId) || !isValidIdentifier(m.packageVersion)) {
    return { ok: false, reason: 'invalid-package-identity' };
  }
  if (m.scope !== 'enterprise' && m.scope !== 'system') {
    return { ok: false, reason: 'invalid-asset-scope' };
  }
  if (m.scope === 'system' && !isValidIdentifier(m.systemId)) {
    return { ok: false, reason: 'system-package-missing-system-id' };
  }
  if (m.scope === 'enterprise' && m.systemId !== undefined) {
    return { ok: false, reason: 'enterprise-package-must-not-set-system-id' };
  }
  if (!isValidIdentifier(m.protocolVersion) || !isValidIdentifier(m.sdkVersion)) {
    return { ok: false, reason: 'invalid-version-pin' };
  }
  if (!Array.isArray(m.plugins) || !Array.isArray(m.topology) || !Array.isArray(m.semantics) ||
      !Array.isArray(m.correlationRules) || !Array.isArray(m.identityRules) ||
      !Array.isArray(m.standards) || !Array.isArray(m.authorities) ||
      !Array.isArray(m.consumptionHints) || !Array.isArray(m.fixtures) || !Array.isArray(m.evidenceRefs)) {
    return { ok: false, reason: 'missing-required-layer-arrays' };
  }
  const instanceIds = new Set<string>();
  const sourceInstanceIds = new Set<string>();
  for (const inst of m.topology) {
    if (!isValidIdentifier(inst.instanceId) || !isValidIdentifier(inst.sourceInstanceId) ||
        !isValidIdentifier(inst.pluginId) || !isValidIdentifier(inst.pluginVersion) ||
        instanceIds.has(inst.instanceId) || sourceInstanceIds.has(inst.sourceInstanceId)) {
      return { ok: false, reason: 'invalid-or-duplicate-topology-instance' };
    }
    if (!Array.isArray(inst.allowedHosts) || inst.allowedHosts.some((h: unknown) => !isValidAllowedHost(h))) {
      return { ok: false, reason: 'invalid-allowed-host' };
    }
    if (!Array.isArray(inst.allowedOperations) || inst.allowedOperations.length === 0) {
      return { ok: false, reason: 'missing-allowed-operations' };
    }
    instanceIds.add(inst.instanceId);
    sourceInstanceIds.add(inst.sourceInstanceId);
  }
  for (const rule of m.correlationRules) {
    if (!isValidIdentifier(rule.ruleId) || !isValidIdentifier(rule.version) || !isValidIdentifier(rule.groupKey) ||
        !Array.isArray(rule.fromKinds) || rule.fromKinds.length === 0 ||
        typeof rule.targetKind !== 'string' || rule.targetKind.length === 0 ||
        typeof rule.relationType !== 'string' || rule.relationType.length === 0 ||
        typeof rule.matchMode !== 'string' || rule.matchMode.length === 0 ||
        typeof rule.sourceField !== 'string' || rule.sourceField.length === 0) {
      return { ok: false, reason: 'invalid-correlation-rule' };
    }
    if (rule.pattern !== undefined) {
      try { new RegExp(rule.pattern); } catch { return { ok: false, reason: 'invalid-correlation-regex' }; }
    }
  }
  for (const std of m.standards) {
    if (!isValidIdentifier(std.standardId) || !isValidIdentifier(std.version) ||
        typeof std.title !== 'string' || std.title.trim().length === 0 ||
        !Array.isArray(std.rules) || std.rules.length === 0) {
      return { ok: false, reason: 'invalid-enterprise-standard' };
    }
  }
  if (m.customModules !== undefined) {
    if (!Array.isArray(m.customModules)) return { ok: false, reason: 'invalid-custom-modules-array' };
    const seenModules = new Set<string>();
    for (let i = 0; i < m.customModules.length; i += 1) {
      const mod = m.customModules[i];
      if (!mod || typeof mod !== 'object' || Array.isArray(mod)) {
        return { ok: false, reason: 'invalid-custom-module', path: `customModules[${i}]` };
      }
      if (!isValidIdentifier(mod.moduleId) || !isValidIdentifier(mod.pluginId) ||
          !isValidIdentifier(mod.exportName) || !isValidIdentifier(mod.groupKey) ||
          seenModules.has(mod.moduleId)) {
        return { ok: false, reason: 'invalid-or-duplicate-custom-module', path: `customModules[${i}]` };
      }
      if (typeof mod.entry !== 'string' || mod.entry.length === 0 ||
          mod.entry.startsWith('/') || mod.entry.startsWith('\\') || mod.entry.includes('..') ||
          !/^[A-Za-z0-9._/-]+\.(?:mjs|js|ts)$/.test(mod.entry)) {
        return { ok: false, reason: 'unsafe-custom-module-entry', path: `customModules[${i}].entry` };
      }
      if (!isValidSha256Digest(mod.sha256)) {
        return { ok: false, reason: 'invalid-custom-module-sha256', path: `customModules[${i}].sha256` };
      }
      if (mod.language !== 'esm' && mod.language !== 'ts') {
        return { ok: false, reason: 'invalid-custom-module-language', path: `customModules[${i}].language` };
      }
      seenModules.add(mod.moduleId);
    }
  }
  if (m.layers !== undefined) {
    if (!Array.isArray(m.layers)) return { ok: false, reason: 'invalid-custom-layers-array' };
    const seenLayerIds = new Set<string>();
    for (let i = 0; i < m.layers.length; i += 1) {
      const check = validateCustomLayerSpec(m.layers[i]);
      if (!check.ok) {
        return { ok: false, reason: check.reason, path: `layers[${i}]${check.path ? '.' + check.path : ''}` };
      }
      const id = m.layers[i]!.layerId;
      if (seenLayerIds.has(id)) {
        return { ok: false, reason: 'duplicate-custom-layer-id', path: `layers[${i}].layerId` };
      }
      seenLayerIds.add(id);
    }
  }
  return { ok: true };
}
