// Shared data fetching, reachability, credential, PER-002, ED-07, and quarantine governance hook
// for Layer 1 (`ConnectionPopover`) and Layer 2 (`SpaceGovernanceDrawer`).

import type { CustomLayerFilter, CustomLayerPresentation, CustomLayerSpec } from '@worknerve/contracts/adapter-sdk';
import type { WorkbenchReact } from '../../atlas/WorkbenchApp.ts';
import { msg, tr } from '../i18n/locale.ts';

export type CandidateSummary = {
  fileName: string;
  manifestPath: string;
  packageId: string;
  packageVersion: string;
  digest: string;
  topologyCount: number;
  platforms: string[];
  layerCount: number;
  standardCount: number;
  alreadyInstalled: boolean;
};

export type OnboardingItem = {
  sourceInstanceId: string;
  instanceId?: string;
  pluginId: string;
  label?: string;
  authMode?: string;
  authChannel: 'Auth-A' | 'Auth-B' | 'Auth-C' | string;
  status?: 'ready' | 'action-required' | 'expired';
  actionRequired?: string;
  guidance?: string;
};

export type CustomModuleSummary = {
  entry: string;
  kind?: string;
  pluginId?: string;
  sha256?: string;
  description?: string;
};

export type ValidationReportSummary = {
  passed: boolean;
  totalCases?: number;
  passedCases?: number;
  failedCases?: number;
  summary?: string;
  validatedAt?: string;
  limitations?: string[];
};

export type AdapterDetails = {
  packageId: string;
  packageVersion: string;
  digest: string;
  approvedBy?: string;
  approvedAt?: string;
  installedAt?: string;
  installedPluginName?: string | null;
  protocolVersion?: string;
  sdkVersion?: string;
  topology: Array<{
    instanceId?: string;
    sourceInstanceId: string;
    pluginId: string;
    pluginVersion?: string;
    label: string;
    environment?: string | null;
    targetPlatformVersion?: string | null;
    authMode: string;
    allowedHosts: string[];
    allowedOperations: string[];
  }>;
  correlationRules: Array<{
    ruleId: string;
    description: string;
    fromKinds: string[];
    targetKind: string;
    relationType: string;
    matchMode: string;
    sourceField?: string;
    pattern?: string | null;
  }>;
  standards: Array<{
    standardId: string;
    category: string;
    title: string;
    summary?: string;
    rules: string[];
  }>;
  authorities?: Array<{
    declarationId: string;
    sourceInstanceId: string;
    entityKind: string;
    authoritativeFields: string[];
  }>;
  layers: Array<{
    layerId: string;
    title: string;
    description?: string;
    presentation: string;
    defaultVisible?: boolean;
  }>;
  customModules?: CustomModuleSummary[];
  validationReport?: ValidationReportSummary | null;
};

export type ReachabilityDiagnosticKind =
  | 'ok'
  | 'tls-untrusted-ca'
  | 'network-unreachable'
  | 'dns-failed'
  | 'timeout'
  | 'auth-401';

export type SourceReachabilityEntry = {
  reachable: boolean;
  statusCode?: number;
  latencyMs?: number;
  endpoint: string;
  reason?: string;
  failureKind?: 'invalid-url' | 'tls' | 'timeout' | 'network';
  diagnosticKind?: ReachabilityDiagnosticKind;
  checkedAt: string;
};

export type ReachabilityInfo = SourceReachabilityEntry;

export type ViewerIdentityCandidate = {
  id: string;
  name: string;
  role?: string;
};

export type ViewerIdentityState = {
  matched: boolean;
  confirmed: boolean;
  currentPersonId?: string;
  currentDisplayName?: string;
  candidates: readonly ViewerIdentityCandidate[];
};

export type PerceptionRuleKind =
  | 'mute-source'
  | 'label-alias'
  | 'pin-target'
  | 'highlight-task-type'
  | 'focus-filter';

export type PerceptionRuleItem = {
  ruleId: string;
  kind: PerceptionRuleKind;
  target: string;
  value?: string;
  updatedAt: string;
};

export type OpenFeedbackItem = {
  feedbackId: string;
  category: string;
  summary: string;
  groupKey?: string;
  targetId?: string;
  status: string;
  createdAt: string;
};

export type QuarantineItem = {
  groupKey: string;
  reason: string;
  status: 'active' | 'pending-verification' | 'resolved';
  quarantinedAt?: string;
  feedbackId?: string;
};

export type HostArtifactSummary = {
  id: string;
  sessionId?: string;
  workspaceId?: string;
  targetId: string;
  kind: string;
  label: string;
  ref?: string;
  observedAt: string;
};

export type PersonalLayerRow = {
  layerId: string;
  title: string;
  description?: string;
  presentation: CustomLayerPresentation | string;
  defaultVisible?: boolean;
  order?: number;
  filter?: CustomLayerFilter;
  spec?: CustomLayerSpec;
  hitCount: number;
  sampleTitles: readonly string[];
};

export type StagedPullSdkCheck = {
  compatible: boolean;
  requiredRange: string;
  hostVersion: string;
  reason?: string;
};

export type StagedPullSourceItem = {
  sourceInstanceId: string;
  pluginId?: string;
  label?: string;
  authMode?: string;
  allowedHosts?: readonly string[];
  credentialPreserved?: boolean;
  needsLogin?: boolean;
};

export type StagedPullCandidate = {
  source: string;
  registry?: string;
  sourceKind?: string;
  digest: string;
  packageId: string;
  packageVersion: string;
  topologyCount: number;
  sources: readonly StagedPullSourceItem[];
  sdkCheck: StagedPullSdkCheck;
  validationReport?: ValidationReportSummary | null;
  newSourceIds: readonly string[];
  preservedSourceIds: readonly string[];
};

export type WorkshopWorkflowStage =
  | 'S0_DISCOVER'
  | 'S1_PROBE'
  | 'S2_AUTHOR'
  | 'S3_DRY_RUN'
  | 'S4_APPROVE'
  | 'S5_MEMBER_VERIFY'
  | 'COMPLETED';

export type WorkshopWorkflowTarget = {
  label: string;
  platform?: string;
  baseUrl?: string;
  status: 'selected' | 'probed' | 'excluded' | string;
};

export type WorkshopWorkflowChoice = {
  id: string;
  label: string;
  prompt: string;
  recommended?: boolean;
};

export type WorkshopWorkflowDryRunSummary = {
  ok: boolean;
  requirementCount: number;
  taskCount: number;
  documentCount: number;
  checkedAt: string;
};

export type WorkshopWorkflowHistoryEntry = {
  stage: WorkshopWorkflowStage;
  note: string;
  at: string;
};

export type WorkshopWorkflowStepItem = {
  stage: Exclude<WorkshopWorkflowStage, 'COMPLETED'>;
  stepNumber: 1 | 2 | 3 | 4 | 5 | 6;
  label: string;
  status: 'done' | 'current' | 'pending';
};

export type WorkshopWorkflowState = {
  schemaVersion?: string;
  stage: WorkshopWorkflowStage;
  persistedStage?: WorkshopWorkflowStage;
  stepNumber: number;
  totalSteps: number;
  stageLabel: string;
  updatedAt?: string;
  hasProgress?: boolean;
  rewound?: boolean;
  selectedTargets?: readonly WorkshopWorkflowTarget[];
  excludedTargets?: readonly string[];
  candidateManifestPath?: string;
  lastDryRunSummary?: WorkshopWorkflowDryRunSummary | null;
  nextChoices?: readonly WorkshopWorkflowChoice[];
  history?: readonly WorkshopWorkflowHistoryEntry[];
  steps?: readonly WorkshopWorkflowStepItem[];
  facts?: {
    installed: boolean;
    hasManifestOnDisk: boolean;
    hasSyncedBusinessData: boolean;
    pendingLoginCount: number;
  };
};

export type WorkshopWorkflowSummary = {
  stage: WorkshopWorkflowStage;
  stepNumber: number;
  totalSteps: number;
  stageLabel: string;
  hasProgress: boolean;
  workspaceId?: string;
  cwd?: string;
};

export type WorkshopWorkflowResponse = {
  status?: string;
  ok?: boolean;
  trusted: boolean;
  workspaceId?: string;
  cwd?: string;
  installed?: boolean;
  workflow: WorkshopWorkflowState | null;
};

export type CapabilitiesPayload = {
  ok?: boolean;
  authorized?: boolean;
  workshopPluginActive?: boolean;
  workshopWorkflow?: WorkshopWorkflowSummary | null;
  canRollback?: boolean;
  previousApprovedVersion?: string;
  reachability?: Record<string, ReachabilityInfo>;
  installation?: {
    installed: boolean;
    enterprise?: { packageId: string; packageVersion: string; digest: string };
    systemPackages?: Array<{ systemId: string; packageId: string; packageVersion: string; digest: string }>;
  };
  trust?: {
    verified: boolean;
    digest?: string;
    approvedBy?: string;
    approvedAt?: string;
    knownBadCount: number;
    canRollback?: boolean;
  };
  personalAuth?: Array<{
    sourceInstanceId: string;
    label: string;
    authMode: 'token' | 'browser-session' | 'public' | string;
    status: 'ready' | 'action-required' | 'expired';
    expiresAt?: string;
  }>;
  runtimeHealth?: {
    sources: Array<{
      sourceInstanceId: string;
      status: 'fresh' | 'stale' | 'unknown' | 'auth-expired';
      lastObservedAt?: string;
      lastSuccessAt?: string;
      reason?: string;
    }>;
    quarantinedGroups: Array<{
      groupKey: string;
      reason: string;
      status?: 'active' | 'pending-verification' | 'resolved';
      feedbackId?: string;
      quarantinedAt?: string;
    }>;
  };
  openFeedback?: OpenFeedbackItem[];
  perceptionRules?: PerceptionRuleItem[];
  quarantines?: QuarantineItem[];
  availableGroupKeys?: string[];
  hostArtifacts?: HostArtifactSummary[];
  personalPerceptionRulesCount?: number;
  openFeedbackCount?: number;
  adapterDetails?: Partial<AdapterDetails> | null;
  viewerIdentity?: ViewerIdentityState | null;
  currentSubject?: string;
  availableSubjects?: string[];
};

export type OverviewPayload = {
  ok: boolean;
  authorized: boolean;
  subject: string;
  canRollback?: boolean;
  workshopPluginActive?: boolean;
  installedPluginName?: string | null;
  artifactOutputDir?: string;
  installed: {
    packageId: string;
    packageVersion: string;
    digest: string;
    approvedBy: string;
    approvedAt: string;
    topologyCount: number;
  } | null;
  adapterDetails?: AdapterDetails | null;
  schedule?: {
    intervalSec: number;
    lastSyncAt?: string;
    lastSyncOk?: boolean;
    runCount: number;
    inFlight: boolean;
    expiredAuthSources: string[];
  };
  onboarding: OnboardingItem[];
  layers: Array<{ layerId: string; title: string; scope: string; presentation: string; itemCount: number }>;
  standards: Array<{ standardId: string; category: string; title: string; rules: string[] }>;
  candidates: CandidateSummary[];
};

export type SourceRow = {
  sourceInstanceId: string;
  label: string;
  pluginId: string;
  authMode: string;
  authChannel: string;
  status: 'ready' | 'action-required' | 'expired';
};

export type HonestRowEvaluation =
  | {
      kind: 'unreachable';
      endpointLabel: string;
      diagnosticKind?: ReachabilityDiagnosticKind;
      isTlsUntrustedCa: boolean;
    }
  | { kind: 'needs-login'; expired: boolean }
  | { kind: 'stale' }
  | { kind: 'healthy' };

export interface WorkshopStudioProps {
  surfaceMode?: 'popover' | 'drawer';
  workshopPluginActive?: boolean;
  onClose: () => void;
  onOpenSpaceDrawer?: () => void;
  onGoToChat?: () => void;
  onStartWorkshopChat?: (opts?: { cwd?: string; workspaceId?: string; prompt?: string }) => void;
  onSyncCompleted?: () => void;
  onSubjectSwitched?: () => void;
  onViewerIdentityChanged?: () => void;
  checklistMode?: boolean;
}

export function extractEndpointHost(endpoint?: string): string {
  const raw = (endpoint ?? '').trim();
  if (!raw) return '';
  try {
    return new URL(raw).host || raw;
  } catch {
    return raw.replace(/^https?:\/\//i, '').split('/')[0] ?? raw;
  }
}

export function humanizeEntityKind(raw: string): string {
  const norm = raw.trim().toLowerCase();
  if (norm === 'requirement' || norm === 'requirements') return tr('需求', 'Requirement');
  if (norm === 'task' || norm === 'tasks' || norm === 'linked_task' || norm === 'linked-task') return tr('任务', 'Task');
  if (norm === 'standalone_task' || norm === 'standalone-task') return tr('独立待办', 'Standalone task');
  if (norm === 'code_activity' || norm === 'code-activity' || norm === 'commit' || norm === 'merge_request') return tr('代码活动', 'Code activity');
  if (norm === 'delivery_record' || norm === 'delivery-record' || norm === 'build' || norm === 'pipeline') return tr('构建与发布', 'Build & release');
  if (norm === 'document' || norm === 'documents' || norm === 'doc') return tr('设计/文档', 'Document');
  if (norm === 'discussion' || norm === 'message' || norm === 'thread') return tr('团队讨论', 'Discussion');
  return raw;
}

export function humanizeAuthMode(authMode: string): string {
  if (authMode === 'browser-session') return msg('浏览器会话');
  if (authMode === 'public') return msg('公开只读');
  return msg('个人只读凭据');
}

export function humanizePerceptionRuleKind(kind: PerceptionRuleKind): string {
  switch (kind) {
    case 'mute-source': return msg('静音数据源');
    case 'label-alias': return msg('名称别名');
    case 'pin-target': return msg('置顶关注');
    case 'highlight-task-type': return msg('高亮任务类型');
    case 'focus-filter': return msg('焦点过滤');
  }
}

export function humanizeLayerPresentation(presentation: string | undefined): string {
  switch (presentation) {
    case 'timeline-track': return msg('时间轴轨');
    case 'overlay-band': return msg('叠加带');
    case 'side-feed': return msg('侧边动态');
    case 'badge-alert': return msg('异常角标');
    default: return msg('时间轴轨');
  }
}

export function isJenkinsSource(item: Pick<SourceRow, 'pluginId' | 'sourceInstanceId' | 'label'>): boolean {
  const plugin = (item.pluginId ?? '').toLowerCase();
  const id = (item.sourceInstanceId ?? '').toLowerCase();
  const label = (item.label ?? '').toLowerCase();
  return plugin === 'public.jenkins' || plugin.includes('jenkins') || id.includes('jenkins') || label.includes('jenkins');
}

export function evaluateHonestSourceState(
  item: SourceRow,
  reachabilityMap: Record<string, ReachabilityInfo>,
  runtimeSourceById: ReadonlyMap<
    string,
    { status: 'fresh' | 'stale' | 'unknown' | 'auth-expired' | 'error' | 'failed' | 'unreachable'; lastObservedAt?: string; lastSuccessAt?: string; reason?: string }
  >
): HonestRowEvaluation {
  const reach = reachabilityMap[item.sourceInstanceId];
  if (reach && reach.reachable === false) {
    if (reach.diagnosticKind === 'tls-untrusted-ca') {
      return {
        kind: 'unreachable',
        endpointLabel: msg('HTTPS 自签证书不受信任 · 请通过 NODE_EXTRA_CA_CERTS 或系统根证书信任企业 CA'),
        diagnosticKind: 'tls-untrusted-ca',
        isTlsUntrustedCa: true
      };
    }
    const host = extractEndpointHost(reach.endpoint);
    const endpointLabel = host
      ? `${host} ${msg('服务未启动或不可达')}`
      : (reach.reason || msg('服务未启动或不可达'));
    return {
      kind: 'unreachable',
      endpointLabel,
      ...(reach.diagnosticKind ? { diagnosticKind: reach.diagnosticKind } : {}),
      isTlsUntrustedCa: false
    };
  }
  if (item.authMode !== 'public' && (item.status === 'action-required' || item.status === 'expired')) {
    return { kind: 'needs-login', expired: item.status === 'expired' };
  }
  const health = runtimeSourceById.get(item.sourceInstanceId);
  const hasCachedHistory = Boolean(health?.lastObservedAt || health?.lastSuccessAt);
  if (health?.status === 'auth-expired') {
    if (item.authMode !== 'public') {
      return { kind: 'needs-login', expired: true };
    }
    return {
      kind: 'unreachable',
      endpointLabel: health.reason || tr('认证已过期或暂不可达', 'Authentication expired or unreachable'),
      diagnosticKind: 'auth-401',
      isTlsUntrustedCa: false
    };
  }
  if (health?.status === 'stale') {
    if (hasCachedHistory) {
      return { kind: 'stale' };
    }
    // T1-09: a source failing on day 1 with zero cached history must NEVER map to 'healthy'.
    return {
      kind: 'unreachable',
      endpointLabel: health.reason || tr('首次同步失败或服务不可达', 'Initial sync failed or source unreachable'),
      diagnosticKind: 'network-unreachable',
      isTlsUntrustedCa: false
    };
  }
  if (
    health?.status === 'error'
    || health?.status === 'failed'
    || health?.status === 'unreachable'
    || (health?.status === 'unknown' && !hasCachedHistory && Boolean(health.reason))
  ) {
    return {
      kind: 'unreachable',
      endpointLabel: health.reason || tr('数据源同步失败或服务不可达', 'Source sync failed or unreachable'),
      diagnosticKind: 'network-unreachable',
      isTlsUntrustedCa: false
    };
  }
  return { kind: 'healthy' };
}

const ENTERPRISE_SSE_REFRESH_EVENTS = [
  'data-changed',
  'sync',
  'layers-changed',
  'granted',
  'revoked',
  'subject-switched',
  'viewer-identity-changed',
  'credential-resolved',
  'approval-resolved',
  'workflow-changed',
  'workshop-workflow'
] as const;

const ENTERPRISE_SSE_EVENTS = ['message', ...ENTERPRISE_SSE_REFRESH_EVENTS] as const;
const ENTERPRISE_SSE_REFRESH_EVENT_SET: ReadonlySet<string> = new Set(ENTERPRISE_SSE_REFRESH_EVENTS);
const SSE_RECONNECT_BASE_MS = 1_000;
const SSE_RECONNECT_MAX_MS = 15_000;

type EnterpriseEventSubscriber = {
  onMessage: (event: MessageEvent) => void;
};

let sharedEnterpriseEventSource: EventSource | null = null;
let sharedEventSourceHandlers: {
  source: EventSource;
  onEvent: (event: Event) => void;
  onClosed: (event: Event) => void;
  onRevoked: (event: Event) => void;
  onOpen: () => void;
  onError: () => void;
} | null = null;
let sseReconnectTimer: ReturnType<typeof setTimeout> | null = null;
let sseReconnectAttempt = 0;
let sseTerminalStop = false;
let sseOfflineCached = false;
let sseLifecycleListenersAttached = false;
let sseWasHidden = false;
const enterpriseEventSubscribers = new Set<EnterpriseEventSubscriber>();
const enterpriseConnectionListeners = new Set<() => void>();

export function getEnterpriseOfflineCached(): boolean {
  return sseOfflineCached;
}

export function subscribeEnterpriseConnectionState(listener: () => void): () => void {
  enterpriseConnectionListeners.add(listener);
  return () => {
    enterpriseConnectionListeners.delete(listener);
  };
}

function setEnterpriseOfflineCached(next: boolean): void {
  if (sseOfflineCached === next) return;
  sseOfflineCached = next;
  for (const listener of [...enterpriseConnectionListeners]) {
    try {
      listener();
    } catch {
      /* isolate listener errors */
    }
  }
}

function clearSseReconnectTimer(): void {
  if (sseReconnectTimer !== null) {
    clearTimeout(sseReconnectTimer);
    sseReconnectTimer = null;
  }
}

function closeSharedEnterpriseEventSource(): void {
  const active = sharedEventSourceHandlers;
  const closing = sharedEnterpriseEventSource;
  sharedEventSourceHandlers = null;
  sharedEnterpriseEventSource = null;
  if (active) {
    for (const evName of ENTERPRISE_SSE_EVENTS) {
      if (evName === 'revoked') continue;
      try {
        active.source.removeEventListener(evName, active.onEvent);
      } catch {
        /* ignore */
      }
    }
    try {
      active.source.removeEventListener('revoked', active.onRevoked);
      active.source.removeEventListener('closed', active.onClosed);
      active.source.removeEventListener('open', active.onOpen);
      active.source.removeEventListener('error', active.onError);
    } catch {
      /* ignore */
    }
  }
  if (closing) {
    try {
      closing.close();
    } catch {
      /* ignore */
    }
  }
}

function dispatchEnterpriseEvent(event: Event): void {
  const messageEvent = event as MessageEvent;
  const propagateMetaRefresh = messageEvent.type === 'data-changed' || messageEvent.type === 'layers-changed';
  const syntheticMetaEvent = propagateMetaRefresh
    ? ({ type: 'workflow-changed', data: messageEvent.data ?? '{}' } as MessageEvent)
    : null;
  for (const subscriber of [...enterpriseEventSubscribers]) {
    try {
      subscriber.onMessage(messageEvent);
      if (syntheticMetaEvent) {
        subscriber.onMessage(syntheticMetaEvent);
      }
    } catch {
      /* isolate subscriber errors */
    }
  }
}

function openSharedEnterpriseEventSource(): void {
  if (typeof EventSource === 'undefined' || enterpriseEventSubscribers.size === 0 || sseTerminalStop) {
    return;
  }
  clearSseReconnectTimer();
  closeSharedEnterpriseEventSource();
  try {
    const source = new EventSource('/__worknerve_enterprise/events');
    const onOpen = () => {
      if (sharedEnterpriseEventSource !== source) return;
      const wasOffline = sseOfflineCached;
      sseReconnectAttempt = 0;
      setEnterpriseOfflineCached(false);
      if (wasOffline) {
        dispatchEnterpriseEvent({ type: 'sync', data: '{}' } as MessageEvent);
      }
    };
    const onEvent = (event: Event) => {
      if (sharedEnterpriseEventSource !== source) return;
      const wasOffline = sseOfflineCached;
      sseReconnectAttempt = 0;
      if (wasOffline) setEnterpriseOfflineCached(false);
      if (event.type === 'granted') {
        sseTerminalStop = false;
      }
      dispatchEnterpriseEvent(event);
    };
    const onClosed = (event: Event) => {
      if (sharedEnterpriseEventSource !== source) return;
      // Explicit server `event: closed` stops reconnect loop cleanly (e.g. revoked/shutdown).
      sseTerminalStop = true;
      clearSseReconnectTimer();
      closeSharedEnterpriseEventSource();
      setEnterpriseOfflineCached(false);
      dispatchEnterpriseEvent(event);
    };
    const onRevoked = (event: Event) => {
      if (sharedEnterpriseEventSource !== source) return;
      // Revoked sessions must NEVER reconnect-loop.
      sseTerminalStop = true;
      clearSseReconnectTimer();
      closeSharedEnterpriseEventSource();
      setEnterpriseOfflineCached(false);
      dispatchEnterpriseEvent(event);
    };
    const onError = () => {
      if (sharedEnterpriseEventSource !== source) return;
      if (sseTerminalStop || enterpriseEventSubscribers.size === 0) return;
      closeSharedEnterpriseEventSource();
      setEnterpriseOfflineCached(true);
      const delayMs = Math.min(SSE_RECONNECT_MAX_MS, SSE_RECONNECT_BASE_MS * (2 ** sseReconnectAttempt));
      sseReconnectAttempt = Math.min(sseReconnectAttempt + 1, 10);
      clearSseReconnectTimer();
      sseReconnectTimer = setTimeout(() => {
        sseReconnectTimer = null;
        if (!sseTerminalStop && enterpriseEventSubscribers.size > 0) {
          openSharedEnterpriseEventSource();
        }
      }, delayMs);
    };

    for (const evName of ENTERPRISE_SSE_EVENTS) {
      if (evName === 'revoked') continue;
      source.addEventListener(evName, onEvent);
    }
    source.addEventListener('revoked', onRevoked);
    source.addEventListener('closed', onClosed);
    source.addEventListener('open', onOpen);
    source.addEventListener('error', onError);
    sharedEnterpriseEventSource = source;
    sharedEventSourceHandlers = { source, onEvent, onClosed, onRevoked, onOpen, onError };
  } catch {
    sharedEnterpriseEventSource = null;
    sharedEventSourceHandlers = null;
    setEnterpriseOfflineCached(true);
  }
}

function handleEnterpriseOnline(): void {
  if (sseTerminalStop || enterpriseEventSubscribers.size === 0) return;
  const closedState = typeof EventSource !== 'undefined' && typeof EventSource.CLOSED === 'number'
    ? EventSource.CLOSED
    : 2;
  const needsReconnect = !sharedEnterpriseEventSource
    || sharedEnterpriseEventSource.readyState === closedState
    || sseOfflineCached;
  if (needsReconnect) {
    sseReconnectAttempt = 0;
    clearSseReconnectTimer();
    openSharedEnterpriseEventSource();
  }
  dispatchEnterpriseEvent({ type: 'sync', data: '{}' } as MessageEvent);
}

function handleEnterpriseVisibilityChange(): void {
  if (typeof document === 'undefined') return;
  if (document.visibilityState !== 'visible') {
    sseWasHidden = true;
    return;
  }
  sseWasHidden = false;
  if (sseTerminalStop || enterpriseEventSubscribers.size === 0) return;
  const closedState = typeof EventSource !== 'undefined' && typeof EventSource.CLOSED === 'number'
    ? EventSource.CLOSED
    : 2;
  const needsReconnect = !sharedEnterpriseEventSource
    || sharedEnterpriseEventSource.readyState === closedState
    || sseOfflineCached;
  if (needsReconnect) {
    sseReconnectAttempt = 0;
    clearSseReconnectTimer();
    openSharedEnterpriseEventSource();
  }
  dispatchEnterpriseEvent({ type: 'sync', data: '{}' } as MessageEvent);
}

function attachSseLifecycleListeners(): void {
  if (sseLifecycleListenersAttached) return;
  sseLifecycleListenersAttached = true;
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('online', handleEnterpriseOnline);
  }
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    sseWasHidden = document.visibilityState !== 'visible';
    document.addEventListener('visibilitychange', handleEnterpriseVisibilityChange);
  }
}

function detachSseLifecycleListeners(): void {
  if (!sseLifecycleListenersAttached) return;
  sseLifecycleListenersAttached = false;
  sseWasHidden = false;
  if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
    window.removeEventListener('online', handleEnterpriseOnline);
  }
  if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
    document.removeEventListener('visibilitychange', handleEnterpriseVisibilityChange);
  }
}

export function notifyEnterpriseLayersChanged(): void {
  const layersEv = { type: 'layers-changed', data: '{}' } as MessageEvent;
  const workflowEv = { type: 'workflow-changed', data: '{}' } as MessageEvent;
  for (const subscriber of [...enterpriseEventSubscribers]) {
    try {
      subscriber.onMessage(layersEv);
      subscriber.onMessage(workflowEv);
    } catch {
      /* isolate subscriber errors */
    }
  }
}

export function notifyEnterpriseViewerIdentityChanged(): void {
  const identityEv = { type: 'viewer-identity-changed', data: '{}' } as MessageEvent;
  const workflowEv = { type: 'workflow-changed', data: '{}' } as MessageEvent;
  for (const subscriber of [...enterpriseEventSubscribers]) {
    try {
      subscriber.onMessage(identityEv);
      subscriber.onMessage(workflowEv);
    } catch {
      /* isolate subscriber errors */
    }
  }
}

export function subscribeEnterpriseEvents(onMessage: (event: MessageEvent) => void): () => void {
  if (typeof EventSource === 'undefined') {
    return () => {};
  }
  const entry: EnterpriseEventSubscriber = { onMessage };
  const wasEmpty = enterpriseEventSubscribers.size === 0;
  enterpriseEventSubscribers.add(entry);
  if (wasEmpty) {
    sseTerminalStop = false;
    sseReconnectAttempt = 0;
    attachSseLifecycleListeners();
  }
  if (!sharedEnterpriseEventSource && !sseTerminalStop) {
    openSharedEnterpriseEventSource();
  }
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    enterpriseEventSubscribers.delete(entry);
    if (enterpriseEventSubscribers.size === 0) {
      clearSseReconnectTimer();
      closeSharedEnterpriseEventSource();
      detachSseLifecycleListeners();
      sseTerminalStop = false;
      sseReconnectAttempt = 0;
      setEnterpriseOfflineCached(false);
    }
  };
}

export function useConnectionCapabilities(
  React: WorkbenchReact,
  options: {
    initialWorkshopPluginActive?: boolean;
    onSyncCompleted?: () => void;
    onViewerIdentityChanged?: () => void;
  }
) {
  const { initialWorkshopPluginActive, onSyncCompleted, onViewerIdentityChanged } = options;
  const [overview, setOverview] = React.useState<OverviewPayload | null>(null);
  const [caps, setCaps] = React.useState<CapabilitiesPayload | null>(null);
  const [freshReachOverride, setFreshReachOverride] = React.useState<Record<string, ReachabilityInfo> | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [detectingLocalAuth, setDetectingLocalAuth] = React.useState(false);
  const [savingBySource, setSavingBySource] = React.useState<Record<string, boolean>>({});
  const [refreshingReach, setRefreshingReach] = React.useState(false);
  const [banner, setBanner] = React.useState<{ tone: 'info' | 'ok' | 'err'; text: string } | null>(null);
  const [approver, setApprover] = React.useState('owner');
  const [previewMap, setPreviewMap] = React.useState<Record<string, unknown>>({});
  const [secretInputs, setSecretInputs] = React.useState<Record<string, string>>({});
  const [expandedAuth, setExpandedAuth] = React.useState<Record<string, boolean>>({});
  const [personalLayers, setPersonalLayers] = React.useState<readonly PersonalLayerRow[]>([]);
  const [deletingLayerId, setDeletingLayerId] = React.useState<string | null>(null);
  const [stagedPull, setStagedPull] = React.useState<StagedPullCandidate | null>(null);
  const [pullStaging, setPullStaging] = React.useState(false);
  const [pullApproving, setPullApproving] = React.useState(false);
  const [pullError, setPullError] = React.useState<string | null>(null);
  const [confirmingIdentity, setConfirmingIdentity] = React.useState(false);
  const offlineCached = React.useSyncExternalStore(
    subscribeEnterpriseConnectionState,
    getEnterpriseOfflineCached
  );
  const mountedRef = React.useRef(true);
  const detectingLocalAuthRef = React.useRef(false);
  const savingSetRef = React.useRef<Set<string>>(new Set());
  const sseRefreshInFlightRef = React.useRef(false);
  const sseRefreshQueuedRef = React.useRef(false);

  async function loadState(fresh = false, opts?: { skipPersonalLayers?: boolean }) {
    try {
      const capUrl = fresh ? '/__worknerve_enterprise/capabilities?fresh=1' : '/__worknerve_enterprise/capabilities';
      const requests: Array<Promise<Response | null>> = [
        fetch(capUrl, { credentials: 'same-origin', cache: 'no-store' }).catch(() => null),
        fetch('/__worknerve_enterprise/overview', { credentials: 'same-origin', cache: 'no-store' }).catch(() => null)
      ];
      if (fresh) {
        requests.push(
          fetch('/__worknerve_enterprise/reachability?fresh=1', { credentials: 'same-origin', cache: 'no-store' }).catch(() => null)
        );
      }
      const [capRes, ovRes, reachRes] = await Promise.all(requests);
      const capData = capRes && capRes.ok ? ((await capRes.json()) as CapabilitiesPayload) : null;
      const ovData = ovRes && ovRes.ok ? ((await ovRes.json()) as OverviewPayload) : null;
      const reachData = reachRes && reachRes.ok ? ((await reachRes.json().catch(() => null)) as any) : null;
      if (!mountedRef.current) return;
      if (capData) {
        setCaps(capData);
        if (capData.reachability) setFreshReachOverride(null);
      }
      if (reachData && typeof reachData === 'object') {
        const map = reachData.reachability && typeof reachData.reachability === 'object'
          ? (reachData.reachability as Record<string, ReachabilityInfo>)
          : undefined;
        if (map) setFreshReachOverride(map);
      }
      if (ovData?.ok) {
        setOverview(ovData);
      } else if (!capData) {
        setBanner({ tone: 'err', text: msg('无法读取平台连接状态，请确认插件已启用。') });
      }
      const isAuthorized =
        !opts?.skipPersonalLayers
        && (capData?.authorized === true || ovData?.authorized === true)
        && capData?.authorized !== false
        && ovData?.authorized !== false;
      if (!isAuthorized) {
        setPersonalLayers([]);
        return;
      }
      const plRes = await fetch('/__worknerve_enterprise/personal-layers', {
        credentials: 'same-origin',
        cache: 'no-store'
      }).catch(() => null);
      const plData = plRes && plRes.ok ? ((await plRes.json().catch(() => null)) as any) : null;
      if (!mountedRef.current) return;
      if (plData && typeof plData === 'object' && plData.ok !== false && Array.isArray(plData.layers)) {
        const rows: PersonalLayerRow[] = plData.layers
          .filter((item: any) => item && typeof item === 'object')
          .map((item: any) => {
            const specObj = item.spec && typeof item.spec === 'object' ? (item.spec as CustomLayerSpec) : undefined;
            const layerId = String(item.layerId ?? specObj?.layerId ?? '').trim();
            const title = String(item.title ?? specObj?.title ?? layerId).trim();
            const descRaw = item.description ?? specObj?.description;
            const description = typeof descRaw === 'string' && descRaw.trim() ? descRaw.trim() : undefined;
            const presentation = String(item.presentation ?? specObj?.presentation ?? 'timeline-track');
            const hitCount = typeof item.hitCount === 'number' && Number.isFinite(item.hitCount)
              ? Math.max(0, Math.floor(item.hitCount))
              : 0;
            const sampleTitles: readonly string[] = Array.isArray(item.sampleTitles)
              ? item.sampleTitles.filter((t: unknown) => typeof t === 'string' && t.trim()).map((t: string) => t.trim())
              : [];
            return {
              layerId,
              title,
              ...(description ? { description } : {}),
              presentation,
              ...(typeof item.defaultVisible === 'boolean' ? { defaultVisible: item.defaultVisible } : {}),
              ...(typeof item.order === 'number' ? { order: item.order } : {}),
              ...(item.filter && typeof item.filter === 'object' ? { filter: item.filter as CustomLayerFilter } : {}),
              ...(specObj ? { spec: specObj } : {}),
              hitCount,
              sampleTitles
            };
          })
          .filter((r: PersonalLayerRow) => r.layerId.length > 0);
        setPersonalLayers(rows);
      }
    } catch (err) {
      if (!mountedRef.current) return;
      setBanner({ tone: 'err', text: err instanceof Error ? err.message : msg('读取状态失败') });
    }
  }

  const loadStateRef = React.useRef(loadState);
  loadStateRef.current = loadState;

  React.useEffect(() => {
    mountedRef.current = true;
    void loadStateRef.current(false);

    const scheduleRefresh = () => {
      if (!mountedRef.current) return;
      if (sseRefreshInFlightRef.current) {
        sseRefreshQueuedRef.current = true;
        return;
      }
      sseRefreshInFlightRef.current = true;
      void loadStateRef.current(true).finally(() => {
        sseRefreshInFlightRef.current = false;
        if (sseRefreshQueuedRef.current && mountedRef.current) {
          sseRefreshQueuedRef.current = false;
          scheduleRefresh();
        }
      });
    };

    const unsubscribe = subscribeEnterpriseEvents(ev => {
      if (ENTERPRISE_SSE_REFRESH_EVENT_SET.has(ev.type)) {
        scheduleRefresh();
      }
    });

    return () => {
      mountedRef.current = false;
      sseRefreshQueuedRef.current = false;
      unsubscribe();
    };
  }, []);

  async function refreshReachability() {
    if (refreshingReach || busy) return;
    setRefreshingReach(true);
    try {
      await loadState(true);
      onSyncCompleted?.();
    } finally {
      setRefreshingReach(false);
    }
  }

  async function postEnterprise(path: string, body: Record<string, unknown>, okMessage?: string, freshAfter = false) {
    setBusy(true);
    try {
      const res = await fetch('/__worknerve_enterprise' + path, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-WorkNerve-Owner-Action': '1'
        },
        body: JSON.stringify(body)
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok !== false) {
        if (okMessage) setBanner({ tone: 'ok', text: okMessage });
        const revokedAfterAction = data?.authorized === false || data?.left === true;
        if (revokedAfterAction && mountedRef.current) {
          setPersonalLayers([]);
        }
        await loadState(freshAfter, revokedAfterAction ? { skipPersonalLayers: true } : undefined);
        return data;
      }
      const errMsg = data?.error?.message || data?.error || data?.reason || data?.code || `HTTP ${res.status}`;
      setBanner({ tone: 'err', text: String(errMsg) });
      return data;
    } catch (err) {
      setBanner({ tone: 'err', text: err instanceof Error ? err.message : msg('操作失败') });
      return { ok: false };
    } finally {
      setBusy(false);
    }
  }

  async function runDetectLocalAuth(opts?: { silent?: boolean }) {
    if (detectingLocalAuthRef.current) return;
    detectingLocalAuthRef.current = true;
    setDetectingLocalAuth(true);
    try {
      const res = await fetch('/__worknerve_enterprise/detect-local-auth', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-WorkNerve-Owner-Action': '1'
        },
        body: JSON.stringify({ apply: true })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.ok === false) {
        if (!opts?.silent && mountedRef.current) {
          const errMsg = data?.error?.message || data?.error || data?.reason || data?.code || `HTTP ${res.status}`;
          setBanner({ tone: 'err', text: String(errMsg) });
        }
        return;
      }
      const matchedCount = typeof data.matchedCount === 'number' ? data.matchedCount : 0;
      if (matchedCount > 0) {
        await loadState(true);
        if (!mountedRef.current) return;
        setBanner({
          tone: 'ok',
          text: tr(
            `已自动复用 ${matchedCount} 项本机登录凭据，后台正在同步`,
            `Reused ${matchedCount} local credential(s); syncing in the background`
          )
        });
        onSyncCompleted?.();
      } else if (!opts?.silent && mountedRef.current) {
        setBanner({ tone: 'info', text: msg('未检测到可用的本机凭据，请点击登录或粘贴个人凭据。') });
      }
    } catch (err) {
      if (!opts?.silent && mountedRef.current) {
        setBanner({ tone: 'err', text: err instanceof Error ? err.message : msg('操作失败') });
      }
    } finally {
      detectingLocalAuthRef.current = false;
      if (mountedRef.current) setDetectingLocalAuth(false);
    }
  }

  async function runConnectBatch(opts?: { allowUnreachableOverride?: boolean; sourceIds?: string[] }) {
    const sourceIds = opts?.sourceIds?.filter(Boolean);
    const payload: Record<string, unknown> = {
      headed: true,
      ...(opts?.allowUnreachableOverride ? { allowUnreachableOverride: true } : {}),
      ...(sourceIds && sourceIds.length > 0 ? { sourceIds, sourceInstanceIds: sourceIds } : {})
    };
    const data = await postEnterprise('/connect-batch', payload, undefined, true);
    if (!data || data.ok === false) return;
    const connectedCount = typeof data.connectedCount === 'number' ? data.connectedCount : 0;
    const pendingTokenCount = typeof data.pendingTokenCount === 'number' ? data.pendingTokenCount : 0;
    const unreachableCount = typeof data.unreachableCount === 'number' ? data.unreachableCount : 0;
    const results: Array<{ sourceInstanceId?: string; status?: string }> = Array.isArray(data.results) ? data.results : [];
    setExpandedAuth(prev => {
      const next = { ...prev };
      for (const r of results) {
        if (!r?.sourceInstanceId) continue;
        if (r.status === 'needs-token') next[r.sourceInstanceId] = true;
        else if (r.status === 'connected') next[r.sourceInstanceId] = false;
      }
      if (opts?.allowUnreachableOverride && sourceIds && connectedCount === 0) {
        for (const id of sourceIds) next[id] = true;
      }
      return next;
    });
    if (connectedCount > 0 && pendingTokenCount === 0) {
      setBanner({
        tone: 'ok',
        text: tr(
          `已连接 ${connectedCount} 个平台，后台正在自动同步`,
          `Connected ${connectedCount} platform(s); syncing automatically`
        )
      });
    } else if (connectedCount > 0 && pendingTokenCount > 0) {
      setBanner({
        tone: 'info',
        text: tr(
          `已连接 ${connectedCount} 项，剩余 ${pendingTokenCount} 项请填写个人凭据`,
          `Connected ${connectedCount}; ${pendingTokenCount} remaining need a personal token`
        )
      });
    } else if (pendingTokenCount > 0) {
      setBanner({
        tone: 'info',
        text: tr(
          `有 ${pendingTokenCount} 个平台需填写个人凭据，已为你展开输入框`,
          `${pendingTokenCount} platform(s) require a personal token below`
        )
      });
    } else if (unreachableCount > 0 && !opts?.allowUnreachableOverride) {
      setBanner({
        tone: 'info',
        text: tr(
          `${unreachableCount} 个平台当前不可达，请确认对应服务已启动`,
          `${unreachableCount} platform(s) are currently unreachable`
        )
      });
    }
    onSyncCompleted?.();
  }

  async function renewBrowserCookie(item: SourceRow) {
    const res = await postEnterprise('/owner/renew-cookie', {
      sourceInstanceId: item.sourceInstanceId,
      headed: true
    }, msg('已连接，后台正在自动同步最新数据'), true);
    if (res?.ok !== false) {
      setExpandedAuth(p => ({ ...p, [item.sourceInstanceId]: false }));
      onSyncCompleted?.();
    }
  }

  async function saveCredential(item: SourceRow) {
    const sourceId = item.sourceInstanceId;
    const inputVal = (secretInputs[sourceId] ?? '').trim();
    if (!inputVal || savingSetRef.current.has(sourceId)) return;
    const isBrowserAuth = item.authMode === 'browser-session' || item.authChannel === 'Auth-B';
    savingSetRef.current.add(sourceId);
    setSavingBySource(prev => ({ ...prev, [sourceId]: true }));
    try {
      const res = await fetch('/__worknerve_enterprise/owner/credential', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-WorkNerve-Owner-Action': '1'
        },
        body: JSON.stringify(
          isBrowserAuth
            ? { sourceInstanceId: sourceId, mode: 'browser-session', cookieHeader: inputVal }
            : { sourceInstanceId: sourceId, mode: 'token', secret: inputVal }
        )
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok !== false) {
        if (mountedRef.current) {
          setBanner({ tone: 'ok', text: msg('已连接，后台正在自动同步最新数据') });
          setSecretInputs(p => ({ ...p, [sourceId]: '' }));
          setExpandedAuth(p => ({ ...p, [sourceId]: false }));
        }
        await loadState(true);
        if (mountedRef.current) onSyncCompleted?.();
        return;
      }
      if (mountedRef.current) {
        const errMsg = data?.error?.message || data?.error || data?.reason || data?.code || `HTTP ${res.status}`;
        setBanner({ tone: 'err', text: String(errMsg) });
      }
    } catch (err) {
      if (mountedRef.current) {
        setBanner({ tone: 'err', text: err instanceof Error ? err.message : msg('操作失败') });
      }
    } finally {
      savingSetRef.current.delete(sourceId);
      if (mountedRef.current) {
        setSavingBySource(prev => {
          if (!prev[sourceId]) return prev;
          const next = { ...prev };
          delete next[sourceId];
          return next;
        });
      }
    }
  }

  async function runPreview(manifestPath: string) {
    const data = await postEnterprise('/owner/preview-candidate', { manifestPath }, msg('试跑预览完成，请核对下方映射样例后再批准。'));
    if (data?.ok) {
      setPreviewMap(prev => ({ ...prev, [manifestPath]: data.data ?? data }));
    }
  }

  async function runApprove(manifestPath: string, digestVal: string) {
    const who = approver.trim() || 'owner';
    const data = await postEnterprise(
      '/owner/approve-install',
      { manifestPath, approvedDigest: digestVal, approvedBy: who, packageAsPlugin: true },
      msg('已批准并生效，现在可完成各平台登录并自动同步。'),
      true
    );
    if (data?.ok) onSyncCompleted?.();
  }

  async function submitFeedback(input: {
    category: 'personal-preference' | 'enterprise-semantic-error';
    summary: string;
    targetId?: string;
    groupKey?: string;
    perceptionRule?: { kind: PerceptionRuleKind; target: string; value?: string };
  }): Promise<boolean> {
    const cleanedSummary = input.summary.trim();
    if (!cleanedSummary || busy) return false;
    const payload: Record<string, unknown> = {
      category: input.category,
      summary: cleanedSummary,
      ...(input.targetId?.trim() ? { targetId: input.targetId.trim() } : {}),
      ...(input.groupKey?.trim() ? { groupKey: input.groupKey.trim() } : {}),
      ...(input.perceptionRule ? {
        perceptionRule: {
          kind: input.perceptionRule.kind,
          target: input.perceptionRule.target.trim(),
          ...(input.perceptionRule.value?.trim() ? { value: input.perceptionRule.value.trim() } : {})
        }
      } : {})
    };
    const okLabel = input.perceptionRule ? msg('已保存个人偏好规则。') : msg('已提交反馈并完成自动分流。');
    const res = await postEnterprise('/feedback', payload, okLabel);
    if (res?.ok !== false) {
      onSyncCompleted?.();
      return true;
    }
    return false;
  }

  async function deletePerceptionRule(ruleId: string): Promise<boolean> {
    if (!ruleId || busy) return false;
    const res = await postEnterprise('/perception-rules/delete', { ruleId }, msg('已删除个人偏好规则。'));
    if (res?.ok !== false) {
      onSyncCompleted?.();
      return true;
    }
    return false;
  }

  async function recoverQuarantine(groupKey: string, note?: string): Promise<boolean> {
    if (!groupKey || busy) return false;
    const payload: Record<string, unknown> = {
      groupKey,
      ...(note?.trim() ? { note: note.trim() } : {})
    };
    const res = await postEnterprise('/quarantines/recover', payload, msg('已验证并解除分组隔离。'), true);
    if (res?.ok !== false) {
      onSyncCompleted?.();
      return true;
    }
    return false;
  }

  async function switchSubject(nextSubject: string): Promise<boolean> {
    const cleaned = nextSubject.trim();
    if (!cleaned || busy) return false;
    setStagedPull(null);
    setPullError(null);
    const res = await postEnterprise('/switch-subject', { subject: cleaned }, msg('已切换当前成员身份：') + cleaned, true);
    if (res?.ok !== false) {
      onSyncCompleted?.();
      return true;
    }
    return false;
  }

  async function runRollback() {
    const res = await postEnterprise('/rollback', {}, msg('已回滚至上一已批准的稳定版本。'), true);
    if (res?.ok !== false) onSyncCompleted?.();
  }

  async function runLeaveSpace(subject: string): Promise<boolean> {
    setStagedPull(null);
    setPullError(null);
    const res = await postEnterprise('/leave-space', { subject }, msg('已退出本机空间并清理缓存与凭据。'));
    if (res?.ok !== false) {
      if (mountedRef.current) setPersonalLayers([]);
      onSyncCompleted?.();
      return true;
    }
    return false;
  }

  async function resetLocalData(): Promise<boolean> {
    setStagedPull(null);
    setPullError(null);
    const res = await postEnterprise(
      '/reset-local-data',
      { confirm: 'RESET_LOCAL_DATA' },
      msg('已重置本机个人凭据与浏览器会话，已安装的企业连接包保持保留。'),
      true
    );
    if (res?.ok !== false) {
      if (mountedRef.current) {
        setPersonalLayers([]);
        setSecretInputs({});
        setExpandedAuth({});
      }
      onSyncCompleted?.();
      return true;
    }
    return false;
  }

  async function confirmViewerIdentity(personId: string | null): Promise<boolean> {
    if (busy || confirmingIdentity) return false;
    const cleaned = typeof personId === 'string' && personId.trim() ? personId.trim() : null;
    setConfirmingIdentity(true);
    try {
      const res = await fetch('/__worknerve_enterprise/viewer-identity', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-WorkNerve-Owner-Action': '1'
        },
        body: JSON.stringify({ personId: cleaned })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok !== false) {
        const returnedVi = data?.viewerIdentity && typeof data.viewerIdentity === 'object'
          ? (data.viewerIdentity as ViewerIdentityState)
          : (typeof data?.matched === 'boolean' && Array.isArray(data?.candidates)
              ? (data as ViewerIdentityState)
              : null);
        if (mountedRef.current) {
          if (returnedVi) {
            setCaps(prev => (prev ? { ...prev, viewerIdentity: returnedVi } : { ok: true, viewerIdentity: returnedVi }));
          }
          setBanner({
            tone: 'ok',
            text: cleaned
              ? msg('已确认我的业务身份，「我的工作」视角已同步更新。')
              : msg('已清除手动指定的业务身份。')
          });
        }
        await loadState(false);
        notifyEnterpriseViewerIdentityChanged();
        if (mountedRef.current) {
          onViewerIdentityChanged?.();
          onSyncCompleted?.();
        }
        return true;
      }
      if (mountedRef.current) {
        const errMsg = data?.error?.message || data?.error || data?.reason || data?.code || `HTTP ${res.status}`;
        setBanner({ tone: 'err', text: String(errMsg) });
      }
      return false;
    } catch (err) {
      if (mountedRef.current) {
        setBanner({ tone: 'err', text: err instanceof Error ? err.message : msg('操作失败') });
      }
      return false;
    } finally {
      if (mountedRef.current) setConfirmingIdentity(false);
    }
  }

  async function deletePersonalLayer(layerId: string): Promise<boolean> {
    const cleaned = layerId.trim();
    if (!cleaned || busy || deletingLayerId) return false;
    setDeletingLayerId(cleaned);
    try {
      const res = await fetch('/__worknerve_enterprise/personal-layers', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-WorkNerve-Owner-Action': '1'
        },
        body: JSON.stringify({ action: 'delete', layerId: cleaned })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok !== false) {
        if (mountedRef.current) {
          setPersonalLayers(prev => prev.filter(l => l.layerId !== cleaned));
          setBanner({ tone: 'ok', text: msg('已删除个人图层。') });
        }
        await loadState(true);
        notifyEnterpriseLayersChanged();
        if (mountedRef.current) onSyncCompleted?.();
        return true;
      }
      if (mountedRef.current) {
        const errMsg = data?.error?.message || data?.error || data?.reason || msg('删除个人图层失败，请稍后重试。');
        setBanner({ tone: 'err', text: String(errMsg) });
      }
      return false;
    } catch (err) {
      if (mountedRef.current) {
        setBanner({ tone: 'err', text: err instanceof Error ? err.message : msg('删除个人图层失败，请稍后重试。') });
      }
      return false;
    } finally {
      if (mountedRef.current) setDeletingLayerId(null);
    }
  }

  async function stageInstallFromSource(input: { source: string; registry?: string }): Promise<boolean> {
    const cleanedSource = input.source.trim();
    const cleanedRegistry = input.registry?.trim() || undefined;
    if (!cleanedSource || pullStaging || pullApproving || busy) return false;
    setPullStaging(true);
    setPullError(null);
    setStagedPull(null);
    try {
      const res = await fetch('/__worknerve_enterprise/install-from-source', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-WorkNerve-Owner-Action': '1'
        },
        body: JSON.stringify({
          source: cleanedSource,
          ...(cleanedRegistry ? { registry: cleanedRegistry } : {}),
          approve: false
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!mountedRef.current) return false;
      if (!res.ok || !data || data.ok === false || typeof data.digest !== 'string' || typeof data.packageId !== 'string') {
        const errMsg = data?.error?.message || data?.error || data?.reason || data?.code || msg('拉取或校验企业连接包失败。');
        setPullError(String(errMsg));
        return false;
      }
      const rawSdk = data.sdkCheck && typeof data.sdkCheck === 'object' ? data.sdkCheck : {};
      const sdkCheck: StagedPullSdkCheck = {
        compatible: rawSdk.compatible !== false,
        requiredRange: typeof rawSdk.requiredRange === 'string' && rawSdk.requiredRange ? rawSdk.requiredRange : '*',
        hostVersion: typeof rawSdk.hostVersion === 'string' && rawSdk.hostVersion ? rawSdk.hostVersion : '1.0.0',
        ...(typeof rawSdk.reason === 'string' && rawSdk.reason ? { reason: rawSdk.reason } : {})
      };
      const validationReport: ValidationReportSummary | null =
        data.validationReport && typeof data.validationReport === 'object'
          ? (data.validationReport as ValidationReportSummary)
          : null;
      const sources: readonly StagedPullSourceItem[] = Array.isArray(data.sources) ? data.sources : [];
      const newSourceIds: readonly string[] = Array.isArray(data.newSourceIds) ? data.newSourceIds.map(String) : [];
      const preservedSourceIds: readonly string[] = Array.isArray(data.preservedSourceIds) ? data.preservedSourceIds.map(String) : [];
      const topologyCount = typeof data.topologyCount === 'number' ? data.topologyCount : sources.length;
      setStagedPull({
        source: cleanedSource,
        ...(cleanedRegistry ? { registry: cleanedRegistry } : {}),
        ...(typeof data.sourceKind === 'string' ? { sourceKind: data.sourceKind } : {}),
        digest: data.digest,
        packageId: data.packageId,
        packageVersion: String(data.packageVersion ?? '0.0.0'),
        topologyCount,
        sources,
        sdkCheck,
        validationReport,
        newSourceIds,
        preservedSourceIds
      });
      return true;
    } catch (err) {
      if (mountedRef.current) {
        setPullError(err instanceof Error ? err.message : msg('拉取或校验企业连接包失败。'));
      }
      return false;
    } finally {
      if (mountedRef.current) setPullStaging(false);
    }
  }

  async function approveStagedPull(): Promise<boolean> {
    if (!stagedPull || pullApproving || pullStaging || busy) return false;
    if (!stagedPull.sdkCheck.compatible || (stagedPull.validationReport && !stagedPull.validationReport.passed)) {
      return false;
    }
    setPullApproving(true);
    setPullError(null);
    try {
      const res = await fetch('/__worknerve_enterprise/install-from-source', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-WorkNerve-Owner-Action': '1'
        },
        body: JSON.stringify({
          source: stagedPull.source,
          ...(stagedPull.registry ? { registry: stagedPull.registry } : {}),
          approve: true,
          expectedDigest: stagedPull.digest,
          approvedBy: approver.trim() || currentSubject || 'owner'
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!mountedRef.current) return false;
      if (!res.ok || !data || data.ok === false) {
        const errMsg = data?.error?.message || data?.error || data?.reason || data?.code || msg('安装企业连接包失败。');
        setPullError(String(errMsg));
        return false;
      }
      setStagedPull(null);
      setBanner({ tone: 'ok', text: msg('企业连接包已安装生效，正在后台自动同步。') });
      await loadState(true);
      notifyEnterpriseLayersChanged();
      if (mountedRef.current) onSyncCompleted?.();
      return true;
    } catch (err) {
      if (mountedRef.current) {
        setPullError(err instanceof Error ? err.message : msg('安装企业连接包失败。'));
      }
      return false;
    } finally {
      if (mountedRef.current) setPullApproving(false);
    }
  }

  function clearStagedPull() {
    setStagedPull(null);
    setPullError(null);
  }

  const workshopPluginActive = caps?.workshopPluginActive ?? overview?.workshopPluginActive ?? initialWorkshopPluginActive;
  const installedPkg = caps?.installation?.enterprise ?? overview?.installed ?? null;
  const isInstalled = Boolean(caps?.installation?.installed ?? installedPkg);
  const trust = caps?.trust;
  const canRollback = Boolean(caps?.canRollback ?? trust?.canRollback ?? overview?.canRollback);
  const currentSubject = caps?.currentSubject ?? overview?.subject ?? 'local-member';
  const availableSubjects = Array.isArray(caps?.availableSubjects) && caps.availableSubjects.length > 0
    ? caps.availableSubjects
    : [currentSubject];
  const reachabilityMap: Record<string, ReachabilityInfo> = {
    ...(caps?.reachability ?? {}),
    ...(freshReachOverride ?? {})
  };
  const runtimeSources = caps?.runtimeHealth?.sources ?? [];
  const runtimeSourceById = new Map(runtimeSources.map(s => [s.sourceInstanceId, s]));
  const expiredSet = new Set(overview?.schedule?.expiredAuthSources ?? []);

  const rawDetails: Partial<AdapterDetails> | null =
    (caps?.adapterDetails && Object.keys(caps.adapterDetails).length > 0 ? caps.adapterDetails : null)
    ?? overview?.adapterDetails
    ?? null;
  const topology = rawDetails?.topology ?? overview?.adapterDetails?.topology ?? [];
  const topologyPluginById = new Map(topology.map(t => [t.sourceInstanceId, t.pluginId]));
  const topologyLabelById = new Map(topology.map(t => [t.sourceInstanceId, t.label]));
  const onboardingById = new Map((overview?.onboarding ?? []).map(o => [o.sourceInstanceId, o]));

  const sourceRows: SourceRow[] = [];
  const seenSources = new Set<string>();
  for (const pa of caps?.personalAuth ?? []) {
    seenSources.add(pa.sourceInstanceId);
    const ob = onboardingById.get(pa.sourceInstanceId);
    sourceRows.push({
      sourceInstanceId: pa.sourceInstanceId,
      label: pa.label || ob?.label || topologyLabelById.get(pa.sourceInstanceId) || pa.sourceInstanceId,
      pluginId: ob?.pluginId ?? topologyPluginById.get(pa.sourceInstanceId) ?? pa.authMode,
      authMode: pa.authMode,
      authChannel: ob?.authChannel ?? (pa.authMode === 'browser-session' ? 'Auth-B' : pa.authMode === 'public' ? 'Public' : 'Auth-A'),
      status: expiredSet.has(pa.sourceInstanceId) ? 'expired' : pa.status
    });
  }
  for (const ob of overview?.onboarding ?? []) {
    if (seenSources.has(ob.sourceInstanceId)) continue;
    seenSources.add(ob.sourceInstanceId);
    const isExp = expiredSet.has(ob.sourceInstanceId) || ob.status === 'expired';
    sourceRows.push({
      sourceInstanceId: ob.sourceInstanceId,
      label: ob.label || topologyLabelById.get(ob.sourceInstanceId) || ob.sourceInstanceId,
      pluginId: ob.pluginId,
      authMode: ob.authMode ?? (ob.authChannel === 'Auth-B' ? 'browser-session' : 'token'),
      authChannel: ob.authChannel,
      status: isExp ? 'expired' : ob.status === 'ready' || ob.authMode === 'public' ? 'ready' : 'action-required'
    });
  }
  for (const topo of topology) {
    if (seenSources.has(topo.sourceInstanceId)) continue;
    seenSources.add(topo.sourceInstanceId);
    sourceRows.push({
      sourceInstanceId: topo.sourceInstanceId,
      label: topo.label || topo.sourceInstanceId,
      pluginId: topo.pluginId,
      authMode: topo.authMode,
      authChannel: topo.authMode === 'browser-session' ? 'Auth-B' : topo.authMode === 'public' ? 'Public' : 'Auth-A',
      status: topo.authMode === 'public' ? 'ready' : 'action-required'
    });
  }

  const actionableAuthCount = sourceRows.filter(item => {
    const ev = evaluateHonestSourceState(item, reachabilityMap, runtimeSourceById);
    return ev.kind === 'needs-login';
  }).length;

  const correlationRules = rawDetails?.correlationRules ?? overview?.adapterDetails?.correlationRules ?? [];
  const standards = rawDetails?.standards ?? overview?.adapterDetails?.standards ?? [];
  const authorities = rawDetails?.authorities ?? overview?.adapterDetails?.authorities ?? [];
  const layers = rawDetails?.layers ?? overview?.adapterDetails?.layers ?? [];
  const customModules = rawDetails?.customModules ?? [];
  const validationReport = rawDetails?.validationReport ?? null;
  const digest = installedPkg?.digest ?? trust?.digest ?? overview?.adapterDetails?.digest ?? '';
  const installedPluginName = overview?.installedPluginName ?? rawDetails?.installedPluginName ?? null;

  const candidates = overview?.candidates ?? [];
  const pendingCandidates = candidates.filter(c => !c.alreadyInstalled);
  const visibleCandidates = isInstalled ? pendingCandidates : candidates;

  const perceptionRules: PerceptionRuleItem[] = Array.isArray(caps?.perceptionRules) ? caps.perceptionRules : [];
  const openFeedback: OpenFeedbackItem[] = Array.isArray(caps?.openFeedback) ? caps.openFeedback : [];
  const hostArtifacts: HostArtifactSummary[] = Array.isArray(caps?.hostArtifacts) ? caps.hostArtifacts : [];

  const quarantines: QuarantineItem[] = (() => {
    const byGroup = new Map<string, QuarantineItem>();
    for (const q of caps?.quarantines ?? []) {
      if (!q?.groupKey || q.status === 'resolved') continue;
      byGroup.set(q.groupKey, {
        groupKey: q.groupKey,
        reason: q.reason,
        status: q.status === 'pending-verification' ? 'pending-verification' : 'active',
        quarantinedAt: q.quarantinedAt,
        feedbackId: q.feedbackId
      });
    }
    for (const q of caps?.runtimeHealth?.quarantinedGroups ?? []) {
      if (!q?.groupKey || byGroup.has(q.groupKey) || q.status === 'resolved') continue;
      byGroup.set(q.groupKey, {
        groupKey: q.groupKey,
        reason: q.reason,
        status: q.status === 'pending-verification' ? 'pending-verification' : 'active',
        quarantinedAt: q.quarantinedAt,
        feedbackId: q.feedbackId
      });
    }
    return [...byGroup.values()];
  })();

  const availableGroupKeys: string[] = (() => {
    const keys = new Set<string>();
    for (const k of caps?.availableGroupKeys ?? []) {
      if (typeof k === 'string' && k.trim()) keys.add(k.trim());
    }
    for (const t of topology) {
      if (t.sourceInstanceId) keys.add(t.sourceInstanceId);
      if (t.pluginId) keys.add(t.pluginId);
    }
    for (const r of correlationRules) {
      if (r.ruleId) keys.add(r.ruleId);
    }
    for (const q of quarantines) {
      if (q.groupKey) keys.add(q.groupKey);
    }
    return [...keys];
  })();

  const savingSourceId: string | null = Object.keys(savingBySource).find(id => savingBySource[id]) ?? null;

  const viewerIdentity: ViewerIdentityState | null = (() => {
    const raw = caps?.viewerIdentity;
    if (!raw || typeof raw !== 'object') return null;
    const candidates: ViewerIdentityCandidate[] = Array.isArray(raw.candidates)
      ? raw.candidates
          .filter((c: any) => c && typeof c === 'object' && typeof c.id === 'string' && c.id.trim().length > 0)
          .map((c: any) => ({
            id: String(c.id).trim(),
            name: typeof c.name === 'string' && c.name.trim() ? c.name.trim() : String(c.id).trim(),
            ...(typeof c.role === 'string' && c.role.trim() ? { role: c.role.trim() } : {})
          }))
      : [];
    return {
      matched: raw.matched === true,
      confirmed: raw.confirmed === true,
      ...(typeof raw.currentPersonId === 'string' && raw.currentPersonId.trim()
        ? { currentPersonId: raw.currentPersonId.trim() }
        : {}),
      ...(typeof raw.currentDisplayName === 'string' && raw.currentDisplayName.trim()
        ? { currentDisplayName: raw.currentDisplayName.trim() }
        : {}),
      candidates
    };
  })();

  return {
    overview,
    caps,
    offlineCached,
    busy,
    confirmingIdentity,
    detectingLocalAuth,
    savingSourceId,
    savingBySource,
    refreshingReach,
    banner,
    setBanner,
    approver,
    setApprover,
    previewMap,
    secretInputs,
    setSecretInputs,
    expandedAuth,
    setExpandedAuth,
    workshopPluginActive,
    installedPkg,
    isInstalled,
    trust,
    canRollback,
    currentSubject,
    availableSubjects,
    viewerIdentity,
    reachabilityMap,
    runtimeSourceById,
    sourceRows,
    actionableAuthCount,
    topology,
    correlationRules,
    standards,
    authorities,
    layers,
    customModules,
    validationReport,
    digest,
    installedPluginName,
    visibleCandidates,
    perceptionRules,
    openFeedback,
    quarantines,
    availableGroupKeys,
    hostArtifacts,
    personalLayers,
    deletingLayerId,
    stagedPull,
    pullStaging,
    pullApproving,
    pullError,
    loadState,
    refreshReachability,
    runDetectLocalAuth,
    runConnectBatch,
    renewBrowserCookie,
    saveCredential,
    runPreview,
    runApprove,
    submitFeedback,
    deletePerceptionRule,
    recoverQuarantine,
    switchSubject,
    runRollback,
    runLeaveSpace,
    resetLocalData,
    confirmViewerIdentity,
    deletePersonalLayer,
    stageInstallFromSource,
    approveStagedPull,
    clearStagedPull
  };
}
