// Lean Everyday Enterprise Runtime Host Orchestrator (`@worknerve/dsh-plugin`, ADR-0005).
// Orchestrates SQLite PersistentAdapterFoundation, UnifiedBusinessContext, sync-runner,
// asset-lifecycle, enterprise-http-router, everyday member tools (`worknerve_sources_status`,
// `worknerve_connect_source`), and dynamic `activateWorkshop(targetCtx, extension)` —
// with ZERO static imports of `adapter-packager`, `cdp-explorer`, `workshop-tools`, or `l2-hot-loader`!

import { existsSync, mkdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findForbiddenSecretPath, isValidSha256Digest, normalizeWorkshopWorkspacePath, scrubSecretText, validateAssetPackageManifest, validateCustomLayerSpec, type AdapterPlugin, type AdapterValidationReport, type CustomLayerFilter, type CustomLayerPresentation, type CustomLayerSpec, type FeedbackTriageEntry, type SessionBindingRecord, type SourceTopologyInstance, type TrustedAssetPackageManifest, type WorkshopWorkspaceRecord } from '@worknerve/contracts/adapter-sdk';
import type { AskMapSetupCard, AskMapSetupPlatformItem, NextGenHostArtifact, VerifiedSession } from '@worknerve/contracts/nextgen';
import { analyzeSetupIntent, assembleEnterpriseSubstrate, buildMemberOnboardingChecklist, buildSetupAssemblyInput, compileDeclarativeEndpoints, createConfluencePlugin, createGitHubPlugin, createGitLabPlugin, createICalendarPlugin, createJenkinsPlugin, createMattermostPlugin, createUnifiedBusinessContext, deriveBaseUrlFromTopology, evaluateKnowledgeGuardTransition, openPersistentAdapterFoundation, planWorkshopUpdate, projectCustomLayers, projectEnterpriseToNextGen, resolveConfiguredPortalPlugins, validateSafeRollback, type BoundSourceInstance, type BusinessCapabilitiesReport, type BusinessEvidenceResult, type BusinessTraverseOptions, type BusinessTraverseResult, type EnterpriseNextGenProjection, type EnterpriseScheduleHistoryEntry, type HttpOperationEndpoint, type LocalCliProbeStatus, type MemberLocalCapabilities, type MemberOnboardingChecklist, type ParsedPlatformHint, type PersistentAdapterFoundation, type ProjectedContextAssets, type RollbackHistoryEntry, type RollbackValidationResult, type SubjectGrantInfo, type SubmitBusinessFeedbackInput, type SubmitBusinessFeedbackResult, type UnifiedBusinessContextService, type UnifiedBusinessQueryOptions, type UnifiedBusinessQueryResult, type WorkshopUpdatePlan } from '@worknerve/core/structure';
import { parseIcsWithIcalJs } from '../icalendar.ts';
import { registerTurnTool } from '../native-agent.ts';
import { purgeBrowserProfileSafe, resolveBrowserProfileDir, type AuthBCapturedHostCookies } from './auth-b-login.ts';
import { checkAdapterSdkCompatibility, createEnterpriseAssetLifecycle, FORBIDDEN_APPROVER_RE, WORKNERVE_ADAPTER_SDK_VERSION, type AdapterSdkCompatibilityResult, type DynamicWorkshopBridge, type InstallFromSourceInput, type InstallFromSourceResult, type PersistedSessionBindingRecord } from './asset-lifecycle.ts';
import { enterpriseBasePath, registerEnterpriseHttpRoutes, SAFE_SUBJECT_RE, type ApprovalRequestPayload, type CandidateProbeAuthMode, type CandidateProbeCredentialEntry, type CredentialPromptField, type CredentialPromptPayload, type EnterpriseBridgeEvent, type EverydayAnomalyFeedbackCategory, type EverydayFeedbackReportHttpInput, type EverydayFeedbackReportHttpResult, type NetworkRecoveryHttpResult, type PendingApprovalEntry, type PersonalLayerHttpSummaryItem, type PublishGateHttpPort, type ResetLocalDataHttpResult, type ViewerIdentityCandidateHttpItem, type ViewerIdentityHttpPayload, type WorkshopHeadlessAuthBridgePort, type WorkshopRepoCandidateSummary, type WorkshopWorkflowHttpPayload, type WorkshopWorkflowSummaryHttpPayload, type WorkshopWorkspacesHttpPayload } from './enterprise-http-router.ts';
import { classifySourceNetworkError, createCompositeEnterpriseTransport, createReachabilityChecker, createWorkspaceGitInspector, defaultFsOps, defaultPathOps, detectSingleTokenSourceCredential, TLS_UNTRUSTED_CA_REASON, type BatchConnectResultItem, type HostFsOps, type HostPathOps, type LocalAuthDetectionItem, type SourceReachabilityDiagnosticKind, type SourceReachabilityEntry, type WorkspaceGitActivity, type WorkspaceGitInfo } from './local-auth-detector.ts';
import { classifyNetworkDiagnostics, fingerprintHttpPlatform, normalizeSourceOriginKey, type DetectedHttpPlatform, type FingerprintAuthScheme, type HttpFingerprintInput, type HttpPlatformFingerprint, type NetworkDiagnosticCategory, type NetworkDiagnosticsResult } from './protocol-fingerprint.ts';
import { createEnterpriseSyncRunner, summarizeCorrelationGraph, type MultiHopChainSummary, type SourceSyncStateSnapshot, type SummarizedCorrelationGraph, type WorkshopProbePortalInput } from './sync-runner.ts';

export { checkAdapterSdkCompatibility, classifyNetworkDiagnostics, classifySourceNetworkError, enterpriseBasePath, fingerprintHttpPlatform, normalizeSourceOriginKey, summarizeCorrelationGraph, TLS_UNTRUSTED_CA_REASON, WORKNERVE_ADAPTER_SDK_VERSION, type AdapterSdkCompatibilityResult, type ApprovalRequestPayload, type BatchConnectResultItem, type CandidateProbeAuthMode, type CandidateProbeCredentialEntry, type CredentialPromptField, type CredentialPromptPayload, type DetectedHttpPlatform, type EnterpriseBridgeEvent, type EverydayAnomalyFeedbackCategory, type EverydayFeedbackReportHttpInput, type EverydayFeedbackReportHttpResult, type FingerprintAuthScheme, type HostFsOps, type HostPathOps, type HttpFingerprintInput, type HttpPlatformFingerprint, type InstallFromSourceInput, type InstallFromSourceResult, type LocalAuthDetectionItem, type MultiHopChainSummary, type NetworkDiagnosticCategory, type NetworkDiagnosticsResult, type NetworkRecoveryHttpResult, type PersistedSessionBindingRecord, type ResetLocalDataHttpResult, type SourceReachabilityDiagnosticKind, type SourceReachabilityEntry, type SourceSyncStateSnapshot, type SummarizedCorrelationGraph, type ViewerIdentityCandidateHttpItem, type ViewerIdentityHttpPayload, type WorkshopProbePortalInput, type WorkspaceGitActivity, type WorkspaceGitInfo };

export type ConfirmedSubjectViewerIdentity = Readonly<{
  personId: string;
  displayName?: string;
  confirmedAt: string;
}>;

export type PersonalLayerSummaryItem = PersonalLayerHttpSummaryItem;

export const name = 'worknerve-enterprise-workshop';
export const inject = ['connection', 'connection.authentication', 'loader', 'webServer', 'agentLoop', 'agents', 'sessions', 'tools', 'sessionPersistence', 'workspaceRegistry', 'llm'];
export const enterpriseWorkshopTool = 'worknerve_enterprise_workshop';
export const sourcesStatusTool = 'worknerve_sources_status';
export const connectSourceTool = 'worknerve_connect_source';
export const ENTERPRISE_OFFLINE_PROVIDER = 'worknerve-enterprise-tape';
export const ENTERPRISE_OFFLINE_MODEL = 'fixed-responses';
export const BUNDLED_WORKNERVE_SKILLS = Object.freeze(['worknerve-adapter-init', 'worknerve-platform-inspector', 'worknerve-adapter-builder', 'worknerve-adapter-evolution', 'worknerve-member-onboarding', 'worknerve-standards-curator'] as const);

export type BundledSkillName = (typeof BUNDLED_WORKNERVE_SKILLS)[number];
export type EnterpriseIntentAction = 'status' | 'skills' | 'standards' | 'todo' | 'layers' | 'onboarding' | 'check' | 'sync' | 'help';
export type EnterpriseIntent = Readonly<{ action: EnterpriseIntentAction }>;
export type EnterpriseStandardSummary = Readonly<{ id: string; category: string; title: string; rules: readonly string[] }>;
export type EnterpriseTopologyHint = Readonly<{ sourceInstanceId: string; pluginId: string; label: string; projects: readonly string[]; jobs: readonly string[] }>;
export type EnterpriseWorkshopOverview = Readonly<{ installedPackageId?: string; installedVersion?: string; installedPluginName?: string; workshopPluginActive: boolean; boundSourceCount: number; expiredAuthSources: readonly string[]; skills: readonly Readonly<{ name: string; description: string }>[]; layerCount: number }>;

export type InPlaceSetupPromptOutcome =
  | Readonly<{ handled: false }>
  | Readonly<{ handled: true; ok: false; reason: 'revoked' | 'unavailable' }>
  | Readonly<{ handled: true; ok: true; answer: string; setupCard: AskMapSetupCard }>;

export type ApplySetupCandidateResult =
  | Readonly<{
      ok: true;
      packageId: string;
      packageVersion: string;
      manifestDigest: string;
      needsLoginSourceIds: readonly string[];
      installedSources: readonly Readonly<{
        sourceInstanceId: string;
        pluginId: string;
        label: string;
        authMode: 'public' | 'token' | 'browser-session';
        baseUrl: string | null;
        status: 'ready' | 'action-required';
      }>[];
    }>
  | Readonly<{ ok: false; status: number; error: Readonly<{ code: string; message: string }> }>;

type BridgeRes<T> = Readonly<{ ok: true; value: T }> | Readonly<{ ok: false; error: Readonly<{ code: string; message?: string }> }>;
export type EnterpriseWorkbenchBridge = Readonly<{
  consoleUrl: string; getSubject(): string; getActiveSubject(): string; getLlmMode(): 'live' | 'offline';
  listAvailableSubjects(): readonly string[]; isAuthorized(subject?: string): boolean; isExplicitlyRevoked(subject?: string): boolean; getAuthGeneration(subject?: string): number;
  runInPlaceSetupPrompt(prompt: string, subject?: string, options?: Readonly<{ locale?: 'zh' | 'en' }>): Promise<InPlaceSetupPromptOutcome>;
  queryUnifiedWorkspace(subject?: string, options?: UnifiedBusinessQueryOptions): Readonly<{ ok: true; result: UnifiedBusinessQueryResult }> | Readonly<{ ok: false; reason: 'revoked' | 'unavailable' }>;
  projectNextGen(subject?: string, priorScheduleHistory?: ReadonlyMap<string, EnterpriseScheduleHistoryEntry>): Readonly<{ ok: true; projection: EnterpriseNextGenProjection }> | Readonly<{ ok: false; reason: 'revoked' | 'unavailable' }>;
  traverse(startId: string, options?: BusinessTraverseOptions, subject?: string): BridgeRes<BusinessTraverseResult>;
  evidence(entityId: string, field?: string, subject?: string): BridgeRes<BusinessEvidenceResult>;
  getCapabilities(subject?: string): BridgeRes<BusinessCapabilitiesReport>;
  submitFeedback(input: SubmitBusinessFeedbackInput, subject?: string): BridgeRes<SubmitBusinessFeedbackResult>;
  recordHostArtifact(artifact: Readonly<{ artifactId: string; sessionId: string; workspaceId?: string; targetId: string; kind: 'branch' | 'commit' | 'pr' | 'files'; label: string; ref?: string; observedAt?: string }>, subject?: string): Readonly<{ ok: boolean }>;
  listHostArtifacts(subject?: string): readonly NextGenHostArtifact[];
  recordSeenReceipt(subject: string | undefined, targetKey: string, revision?: number): Readonly<{ ok: boolean; seenRevision?: number; error?: string }>;
  switchSubject(subject: string, options?: Readonly<{ autoGrant?: boolean }>): Readonly<{ ok: boolean; subject: string; authorized: boolean }>;
  leaveSpace(subject?: string): Readonly<{ ok: boolean; subject: string }>;
  rollback(options?: Readonly<{ targetDigest?: string; markCurrentBad?: boolean }>): Promise<Readonly<{ ok: boolean; restoredPackageVersion?: string; restoredDigest?: string; markedKnownBadDigest?: string; reason?: string }>>;
  getStandardsSummary(subject?: string): readonly EnterpriseStandardSummary[];
  getWorkshopOverview(subject?: string): EnterpriseWorkshopOverview;
  getTopologyHints(): readonly EnterpriseTopologyHint[];
  getPendingCredentialPrompts(): readonly CredentialPromptPayload[];
  getPendingApprovalRequests(): readonly ApprovalRequestPayload[];
  subscribe(listener: (event: EnterpriseBridgeEvent) => void): () => void;
  triggerSync(subject?: string, options?: Readonly<{ force?: boolean; reconcileBaseline?: boolean }>): Promise<Readonly<{ ok: boolean }>>;
  grantSubject(subject?: string): Readonly<{ ok: boolean }>; revokeSubject(subject?: string): Readonly<{ ok: boolean }>;
  inspectWorkspaceGit(cwd: string): WorkspaceGitInfo; inspectWorkspaceGitActivity(cwd: string): WorkspaceGitActivity;
  ensureObservationWorkspaceDir(): string;
  saveSessionBinding(binding: Omit<SessionBindingRecord, 'subject' | 'updatedAt'> & Readonly<{ updatedAt?: string }>, subject?: string): Readonly<{ ok: boolean; value?: SessionBindingRecord }>;
  listSessionBindings(subject?: string): readonly SessionBindingRecord[];
  deleteSessionBinding(sessionId: string, subject?: string): Readonly<{ ok: boolean; deleted: boolean }>;
  loadSessionBindings(subject?: string): readonly PersistedSessionBindingRecord[];
  saveSessionBindings(subject: string, records: readonly PersistedSessionBindingRecord[]): void;
  clearSessionBindings(subject: string): void;
  listPersonalLayers(subject?: string): readonly PersonalLayerSummaryItem[];
  previewPersonalLayer(spec: CustomLayerSpec, subject?: string): Readonly<
    | { ok: true; layerId: string; title: string; spec: CustomLayerSpec; hitCount: number; sampleTitles: readonly string[] }
    | { ok: false; error: Readonly<{ code: string; message?: string }> }
  >;
  savePersonalLayer(spec: CustomLayerSpec, subject?: string): Readonly<
    | { ok: true; layer: PersonalLayerSummaryItem; hitCount: number; sampleTitles: readonly string[] }
    | { ok: false; error: Readonly<{ code: string; message?: string }> }
  >;
  deletePersonalLayer(layerId: string, subject?: string): Readonly<
    | { ok: true; layerId: string; deleted: boolean }
    | { ok: false; error: Readonly<{ code: string; message?: string }> }
  >;
  listPersonalLayersForSubject(subject?: string): Readonly<
    | { ok: true; layers: readonly PersonalLayerSummaryItem[] }
    | { ok: false; error: Readonly<{ code: string; message?: string }> }
  >;
  previewPersonalLayerForSubject(subject: string | undefined, spec: CustomLayerSpec): Readonly<
    | { ok: true; layerId: string; title: string; spec: CustomLayerSpec; hitCount: number; sampleTitles: readonly string[] }
    | { ok: false; error: Readonly<{ code: string; message?: string }> }
  >;
  savePersonalLayerForSubject(subject: string | undefined, spec: CustomLayerSpec): Readonly<
    | { ok: true; layer: PersonalLayerSummaryItem; hitCount: number; sampleTitles: readonly string[] }
    | { ok: false; error: Readonly<{ code: string; message?: string }> }
  >;
  deletePersonalLayerForSubject(subject: string | undefined, layerId: string): Readonly<
    | { ok: true; layerId: string; deleted: boolean }
    | { ok: false; error: Readonly<{ code: string; message?: string }> }
  >;
  getConfirmedViewerIdentity(subject?: string): ConfirmedSubjectViewerIdentity | undefined;
  getViewerIdentity(subject?: string): ViewerIdentityHttpPayload;
  setViewerIdentity(
    personId: string | null,
    subject?: string
  ):
    | Readonly<{ ok: true; viewerIdentity: ViewerIdentityHttpPayload }>
    | Readonly<{ ok: false; status: number; error: Readonly<{ code: string; message: string }> }>;
  resetLocalData(subject?: string): Promise<ResetLocalDataHttpResult>;
}>;

export type BundledSkillFrontmatter = Readonly<{ name: string; description: string; role?: string; sdkVersion?: string; assetRevision?: string; metadata: Readonly<Record<string, string>> }>;
export type BundledSkillReference = Readonly<{ name: string; relativePath: string; verified: boolean }>;
export type BundledSkillDescriptor = Readonly<{ name: BundledSkillName; description: string; role?: string; sdkVersion?: string; assetRevision?: string; relativePath: string; verified: boolean; references: readonly BundledSkillReference[] }>;
export type BundledSkillsDiscovery = Readonly<{ verified: boolean; rootPath?: string; skills: readonly BundledSkillDescriptor[]; errors: readonly string[]; canonicalSkillDirs: Readonly<Record<string, string>> }>;
export type EnterpriseNativeTurnRequest = Readonly<{ address: VerifiedSession; choice: EnterpriseIntent; live: () => boolean }>;
export type EnterpriseOfflineTrialFactory = (toolName: string, prepare: (request: EnterpriseNativeTurnRequest | undefined) => Promise<() => string> | (() => string)) => Promise<Readonly<{ provider: string; model: string; namespace: string; available(): boolean; install(ctx: any, receive: (sessionId: string, callId: string, content: string) => EnterpriseNativeTurnRequest | undefined): void }>>;
export type EnterpriseIpcChannel = Readonly<{ connected: () => boolean; onMessage: (l: (m: unknown) => void) => void; offMessage: (l: (m: unknown) => void) => void; send: (m: unknown) => void }>;
export type DynamicWorkshopWorkspaceScopeBridge = Readonly<{
  DEFAULT_WORKSHOP_WORKSPACE_TITLE: string;
  WORKSHOP_MARKER_FILE: string;
  normalizeWorkspacePath: (p: string) => string;
  writeWorkshopWorkspaceMarker: (workspaceDir: string, packageId?: string) => void;
  ensureDefaultWorkshopWorkspaceDir: (worknerveRootDir: string) => string;
  detectAdapterRepoCandidate: (cwd: string) => Readonly<{ isCandidate: boolean; reason?: string; packageId?: string }>;
  resolveAgentWorkspaceCwd: (ctx: any, agentOrSession: any) => string | undefined;
  isTrustedWorkshopPath: (cwd: string | undefined, defaultWorkshopDir: string, trustedPaths: readonly string[]) => boolean;
  buildWorkshopWorkspacePromptContext: (input: any) => string;
  syncAdapterSourcesToWorkspace: (workspaceCwd: string, manifest: TrustedAssetPackageManifest, customModulesSource?: Readonly<Record<string, string>>) => void;
}>;
export type DynamicWorkshopActivationInput = DynamicWorkshopBridge & Readonly<{
  pluginName?: string; packageRootDir?: string; packageVersion?: string; skillsDir?: string; cliScriptPath?: string;
  toolNames?: readonly string[];
  publishGate?: PublishGateHttpPort;
  headlessAuthBridge?: WorkshopHeadlessAuthBridgePort;
  cdpExplorer?: Readonly<{ summarizeWorkshopPortalProbe: (input: any, hooks?: any) => Promise<Readonly<Record<string, unknown>>> }>;
  workspaceScope?: DynamicWorkshopWorkspaceScopeBridge;
  registerWorkshopTools?: (targetCtx: any, deps: any, toolsService?: any, onDisposer?: (dispose: () => void) => void) => readonly unknown[];
}>;
export type EnterpriseWorkshopHostDeps = Readonly<{
  businessDbPath: string; credentialDbPath: string; skillsDir?: string; packageRootDir?: string; artifactOutputDir?: string;
  cliScriptPath?: string; nodeExecutablePath?: string; defaultSubject?: string; llmMode?: 'offline' | 'live'; role?: 'workbench' | 'unified';
  syncIntervalSec?: number; workspaceCacheTtlMs?: number; trace?: boolean; endpointsConfig?: unknown; plugins: readonly AdapterPlugin[];
  probePortal?: (input: WorkshopProbePortalInput) => Promise<Readonly<Record<string, unknown>>>;
  fsOps?: HostFsOps; pathOps?: HostPathOps;
  openFoundation?: (options: Readonly<{ businessDbPath: string; credentialDbPath: string; plugins: readonly AdapterPlugin[]; endpoints: Readonly<Record<string, HttpOperationEndpoint>> }>) => Promise<PersistentAdapterFoundation>;
  buildMemberOnboardingChecklist?: (installedManifest: TrustedAssetPackageManifest, localCapabilities?: MemberLocalCapabilities) => MemberOnboardingChecklist;
  planWorkshopUpdate?: (previousManifest: TrustedAssetPackageManifest, nextManifest: TrustedAssetPackageManifest) => WorkshopUpdatePlan;
  validateSafeRollback?: (targetDigest: string, history: readonly RollbackHistoryEntry[], knownBadDigests: ReadonlySet<string>, options?: Readonly<{ currentDigest?: string; requiredPackageId?: string }>) => RollbackValidationResult;
  createOfflineTrial?: EnterpriseOfflineTrialFactory; ipc?: EnterpriseIpcChannel; nowIso?: () => string; log?: (line: string) => void;
}>;
export type AttachEnterpriseWorkshopOptions = Readonly<{ suppressReadyLog?: boolean; businessDbPath?: string; credentialDbPath?: string; defaultSubject?: string; llmMode?: 'live' | 'offline'; role?: 'workbench' | 'unified'; skillsDir?: string; artifactOutputDir?: string; cliScriptPath?: string; nodeExecutablePath?: string; syncIntervalSec?: number; trace?: boolean }>;

const MAX_SKILL_FILE_BYTES = 256 * 1024;
const MAX_WORKFLOW_JSON_BYTES = 64 * 1024;
const MAX_WORKFLOW_HISTORY_ENTRIES = 12;
const DEFAULT_WORKSPACE_CACHE_TTL_MS = 30_000;
const DEFAULT_WORKSHOP_WORKSPACE_TITLE = 'WorkNerve Adapter 工作坊';
const WORKSHOP_MARKER_FILE = 'worknerve-adapter.workspace.json';
const WORKSHOP_MARKER_SCHEMA_VERSION = 'worknerve.workshop-workspace/v1';
const WORKSHOP_WORKFLOW_DIR = '.worknerve';
const WORKSHOP_WORKFLOW_FILE = 'workflow.json';
const WORKSHOP_WORKFLOW_SCHEMA_VERSION = 'worknerve.workshop-workflow/v1';

type LeanWorkflowStage =
  | 'S0_DISCOVER'
  | 'S1_PROBE'
  | 'S2_AUTHOR'
  | 'S3_DRY_RUN'
  | 'S4_APPROVE'
  | 'S5_MEMBER_VERIFY'
  | 'COMPLETED';

const LEAN_STAGE_ORDER: readonly LeanWorkflowStage[] = Object.freeze([
  'S0_DISCOVER', 'S1_PROBE', 'S2_AUTHOR', 'S3_DRY_RUN', 'S4_APPROVE', 'S5_MEMBER_VERIFY', 'COMPLETED'
]);
const LEAN_ACTIVE_STEPS: readonly Readonly<{ stage: Exclude<LeanWorkflowStage, 'COMPLETED'>; stepNumber: 1 | 2 | 3 | 4 | 5 | 6; label: string }>[] = Object.freeze([
  Object.freeze({ stage: 'S0_DISCOVER', stepNumber: 1, label: '发现与选择平台' }),
  Object.freeze({ stage: 'S1_PROBE', stepNumber: 2, label: '探测平台字段' }),
  Object.freeze({ stage: 'S2_AUTHOR', stepNumber: 3, label: '编排 Adapter 配置' }),
  Object.freeze({ stage: 'S3_DRY_RUN', stepNumber: 4, label: '试跑预览验证' }),
  Object.freeze({ stage: 'S4_APPROVE', stepNumber: 5, label: '人工审批热安装' }),
  Object.freeze({ stage: 'S5_MEMBER_VERIFY', stepNumber: 6, label: '成员登录点亮地图' })
]);
const LEAN_STAGE_META: Readonly<Record<LeanWorkflowStage, Readonly<{ stepNumber: 1 | 2 | 3 | 4 | 5 | 6; stageLabel: string; rank: number }>>> = Object.freeze({
  S0_DISCOVER: Object.freeze({ stepNumber: 1, stageLabel: '发现与选择平台', rank: 0 }),
  S1_PROBE: Object.freeze({ stepNumber: 2, stageLabel: '探测平台字段', rank: 1 }),
  S2_AUTHOR: Object.freeze({ stepNumber: 3, stageLabel: '编排 Adapter 配置', rank: 2 }),
  S3_DRY_RUN: Object.freeze({ stepNumber: 4, stageLabel: '试跑预览验证', rank: 3 }),
  S4_APPROVE: Object.freeze({ stepNumber: 5, stageLabel: '人工审批热安装', rank: 4 }),
  S5_MEMBER_VERIFY: Object.freeze({ stepNumber: 6, stageLabel: '成员登录点亮地图', rank: 5 }),
  COMPLETED: Object.freeze({ stepNumber: 6, stageLabel: '已完成', rank: 6 })
});

function leanDefaultChoices(
  stage: LeanWorkflowStage
): readonly Readonly<{ id: string; label: string; prompt: string; recommended?: boolean }>[] {
  switch (stage) {
    case 'S0_DISCOVER':
      return Object.freeze([
        Object.freeze({ id: 'discover-start', label: '开始引导初始化', prompt: '请按 worknerve-adapter-init 扫描并发现可接入的业务平台，给出编号选项。', recommended: true }),
        Object.freeze({ id: 'discover-url', label: '输入公司平台地址', prompt: '我想直接提供公司业务平台地址（GitLab / Jenkins / 需求门户）开始配置。' }),
        Object.freeze({ id: 'discover-template', label: '试用基础企业模板', prompt: '请基于内置基础企业模板开始初始化 Adapter 配置。' })
      ]);
    case 'S1_PROBE':
      return Object.freeze([
        Object.freeze({ id: 'probe-run', label: '探测已选平台字段', prompt: '请继续探测已选平台的只读接口与字段结构，并给出下一步选项。', recommended: true }),
        Object.freeze({ id: 'probe-author', label: '进入配置编排', prompt: '平台字段已确认，请进入第 3 步编排 6 层零凭据 Adapter 配置。' }),
        Object.freeze({ id: 'probe-more', label: '补充其他平台', prompt: '我想回到平台选择补充或排除其他业务平台。' })
      ]);
    case 'S2_AUTHOR':
      return Object.freeze([
        Object.freeze({ id: 'author-dry-run', label: '立即试跑预览', prompt: '请对当前编排的 Adapter 候选配置执行只读试跑预览验证。', recommended: true }),
        Object.freeze({ id: 'author-tune', label: '微调字段与状态映射', prompt: '我想微调当前 Adapter 的需求字段、状态语义或关联规则映射。' }),
        Object.freeze({ id: 'author-layer', label: '添加自定义图层', prompt: '请帮我为当前 Adapter 添加一个声明式自定义业务图层。' })
      ]);
    case 'S3_DRY_RUN':
      return Object.freeze([
        Object.freeze({ id: 'dryrun-approve', label: '发起人工审批安装', prompt: '试跑结果确认无误，请发起本机人工审批卡片准备热安装。', recommended: true }),
        Object.freeze({ id: 'dryrun-rewind', label: '回退微调映射', prompt: '试跑结果需要调整，请回到第 3 步微调映射后再试跑。' }),
        Object.freeze({ id: 'dryrun-detail', label: '查看试跑样本详情', prompt: '请展示本次试跑各数据源的样本字段映射与告警详情。' })
      ]);
    case 'S4_APPROVE':
      return Object.freeze([
        Object.freeze({ id: 'approve-verify', label: '检查审批与登录状态', prompt: '我已完成审批确认，请检查安装结果并引导成员凭据登录。', recommended: true }),
        Object.freeze({ id: 'approve-reopen', label: '重新发起审批卡片', prompt: '请为当前候选 Adapter 重新发起本机人工审批确认卡片。' }),
        Object.freeze({ id: 'approve-rewind', label: '回退修改配置', prompt: '暂不安装，请回到配置编排阶段继续修改草稿。' })
      ]);
    case 'S5_MEMBER_VERIFY':
      return Object.freeze([
        Object.freeze({ id: 'verify-open-map', label: '打开业务地图登录', prompt: '请检查待登录数据源并协助完成本地只读凭据接入与首次同步。', recommended: true }),
        Object.freeze({ id: 'verify-detect-auth', label: '检测本机已有凭据', prompt: '请检测各数据源连通状态，协助复用本机凭据并触发首次同步。' }),
        Object.freeze({ id: 'verify-evolve', label: '继续补充或演进配置', prompt: '我想在已安装 Adapter 基础上继续补充数据源或调整映射规则。' })
      ]);
    case 'COMPLETED':
      return Object.freeze([
        Object.freeze({ id: 'completed-evolve', label: '演进或新增数据源', prompt: '请检查当前已安装的企业 Adapter 状态，协助新增数据源或演进规则。', recommended: true }),
        Object.freeze({ id: 'completed-status', label: '查看连接与同步状态', prompt: '请调用只读状态工具查看各数据源连接与同步健康度。' })
      ]);
  }
}
const UNAVAILABLE_TURN_REPLY = '本轮未取得企业工作坊只读凭单。请在当前会话发送「状态」「技能」「规范」「待办」「引导」「检查连接」或「同步」。';
const asRecord = (v: unknown): Readonly<Record<string, unknown>> | undefined => v && typeof v === 'object' && !Array.isArray(v) ? (v as Readonly<Record<string, unknown>>) : undefined;
const asNonEmptyString = (v: unknown): string | undefined => typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;

export function resolveDefaultSubject(explicit?: string): string {
  for (const raw of [explicit, process.env.WORKNERVE_SUBJECT, process.env.WORKNERVE_ENTERPRISE_SUBJECT]) {
    if (typeof raw === 'string' && raw.trim().length > 0) {
      const cleaned = raw.trim().replace(/[^A-Za-z0-9._:@-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
      if (cleaned.length > 0 && SAFE_SUBJECT_RE.test(cleaned)) return cleaned;
    }
  }
  try {
    const sanitized = userInfo().username.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
    if (sanitized.length > 0 && SAFE_SUBJECT_RE.test(sanitized)) return sanitized;
  } catch (e) { void e; }
  return 'local-member';
}

export function resolveDefaultWorkNervePaths(subdir = 'worknerve') {
  const envHome = process.env.DSH_HOME?.trim();
  const userHome = process.env.USERPROFILE?.trim() || process.env.HOME?.trim();
  const dshHome = (envHome || (userHome ? join(userHome, '.dsh') : (process.env.TEMP || process.cwd()))).replace(/[\\/]+$/, '');
  const dataDir = join(dshHome, subdir);
  const artifactOutputDir = join(dataDir, 'workshop-artifacts');
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(artifactOutputDir, { recursive: true });
  return Object.freeze({
    dataDir, businessDbPath: join(dataDir, 'enterprise-adapter.sqlite'),
    credentialDbPath: join(dataDir, 'personal-credentials.sqlite'), artifactOutputDir
  });
}

export function parseEnterpriseIntent(text: string): EnterpriseIntent {
  const normalized = typeof text === 'string' ? text.trim() : '';
  const map: Record<string, EnterpriseIntentAction> = {
    '状态': 'status', '进度': 'status', '技能': 'skills', '规范': 'standards', '待办': 'todo',
    '图层': 'layers', 'layers': 'layers', '引导': 'onboarding', '检查连接': 'check', '同步': 'sync'
  };
  return Object.freeze({ action: map[normalized] ?? 'help' });
}

export function parseSkillFrontmatter(markdown: string): BundledSkillFrontmatter | undefined {
  const norm = markdown.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  if (!norm.startsWith('---\n')) return undefined;
  const end = norm.indexOf('\n---\n', 4);
  if (end < 0) return undefined;
  let skillName = '', description = '', mode: 'top' | 'desc' | 'meta' = 'top';
  const metadata: Record<string, string> = {}, descLines: string[] = [];
  const unq = (s: string) => s.replace(/^["']|["']$/g, '');
  for (const line of norm.slice(4, end).split('\n')) {
    const indented = line.startsWith('  ') || line.startsWith('\t');
    if (mode === 'desc' && indented) { descLines.push(line.trim()); continue; }
    if (mode === 'desc') { description = descLines.join(' ').trim(); mode = 'top'; }
    if (mode === 'meta' && indented) { const t = line.trim(), c = t.indexOf(':'); if (c > 0) metadata[t.slice(0, c).trim()] = unq(t.slice(c + 1).trim()); continue; }
    mode = 'top';
    const t = line.trim(), c = t.indexOf(':');
    if (!t || t.startsWith('#') || c <= 0) continue;
    const k = t.slice(0, c).trim(), v = t.slice(c + 1).trim();
    if (k === 'name') skillName = unq(v);
    else if (k === 'description') { if (v === '>-' || v === '>' || v === '|-' || v === '|') mode = 'desc'; else description = unq(v); }
    else if (k === 'metadata') mode = 'meta';
  }
  if (mode === 'desc') description = descLines.join(' ').trim();
  if (!skillName) return undefined;
  return Object.freeze({ name: skillName, description, ...(metadata['worknerve-role'] ? { role: metadata['worknerve-role'] } : {}), ...(metadata['worknerve-sdk-version'] ? { sdkVersion: metadata['worknerve-sdk-version'] } : {}), ...(metadata['worknerve-asset-revision'] ? { assetRevision: metadata['worknerve-asset-revision'] } : {}), metadata: Object.freeze(metadata) });
}

export const isCanonicalPathContained = (root: string, target: string, sepChar: string): boolean => {
  const n = root.endsWith(sepChar) ? root.slice(0, -sepChar.length) : root;
  return target === n || target.startsWith(n + sepChar);
};

function verifyContained(root: string, target: string, expectDir: boolean, fsOps: HostFsOps, pathOps: HostPathOps): string | undefined {
  if (!fsOps.existsSync(target)) return undefined;
  try {
    const st = fsOps.lstatSync(target);
    if (st.isSymbolicLink() || (expectDir ? !st.isDirectory() : (!st.isFile() || st.size > MAX_SKILL_FILE_BYTES))) return undefined;
    const canonical = fsOps.realpathSync(target);
    return isCanonicalPathContained(root, canonical, pathOps.sep) ? canonical : undefined;
  } catch (e) { void e; return undefined; }
}

export function discoverBundledSkills(skillsDir: string, fsOps: HostFsOps, pathOps: HostPathOps, packageRootDir?: string): BundledSkillsDiscovery {
  const errors: string[] = [], skills: BundledSkillDescriptor[] = [], canonicalSkillDirs: Record<string, string> = {};
  const empty = (err: string) => Object.freeze({ verified: false, skills: Object.freeze([]), errors: Object.freeze([err]), canonicalSkillDirs: Object.freeze({}) });
  if (!skillsDir || !fsOps.existsSync(skillsDir)) return empty('Bundled skills directory does not exist');
  let canonicalRoot: string;
  try {
    const rs = fsOps.lstatSync(skillsDir);
    if (rs.isSymbolicLink() || !rs.isDirectory()) return empty('Bundled skills root must be a real non-symlink directory');
    canonicalRoot = fsOps.realpathSync(skillsDir);
    if (packageRootDir && !isCanonicalPathContained(fsOps.realpathSync(packageRootDir), canonicalRoot, pathOps.sep)) return empty('Bundled skills root escapes package root');
  } catch (e) { return empty(e instanceof Error ? e.message : 'Failed to verify skills root'); }

  for (const skillName of BUNDLED_WORKNERVE_SKILLS) {
    const cDir = verifyContained(canonicalRoot, pathOps.join(canonicalRoot, skillName), true, fsOps, pathOps);
    if (!cDir) { errors.push(`Missing or invalid bundled skill directory: ${skillName}`); continue; }
    const cFile = verifyContained(cDir, pathOps.join(cDir, 'SKILL.md'), false, fsOps, pathOps);
    if (!cFile) { errors.push(`Invalid SKILL.md file for ${skillName}`); continue; }
    const fm = parseSkillFrontmatter(fsOps.readFileSync(cFile, 'utf8'));
    if (!fm || fm.name !== skillName) { errors.push(`Invalid or mismatched SKILL.md frontmatter for ${skillName}`); continue; }
    const references: BundledSkillReference[] = [], refsPath = pathOps.join(cDir, 'references');
    if (fsOps.existsSync(refsPath)) {
      const cRefs = verifyContained(cDir, refsPath, true, fsOps, pathOps);
      if (!cRefs) errors.push(`Invalid references directory: ${skillName}`);
      else for (const entry of [...fsOps.readdirSync(cRefs)].sort()) {
        if (!entry.endsWith('.md')) continue;
        const ok = Boolean(verifyContained(cRefs, pathOps.join(cRefs, entry), false, fsOps, pathOps));
        if (!ok) errors.push(`Reference file failed containment check: ${skillName}/references/${entry}`);
        references.push(Object.freeze({ name: entry, relativePath: `references/${entry}`, verified: ok }));
      }
    }
    canonicalSkillDirs[skillName] = cDir;
    skills.push(Object.freeze({ name: skillName, description: fm.description, ...(fm.role ? { role: fm.role } : {}), ...(fm.sdkVersion ? { sdkVersion: fm.sdkVersion } : {}), ...(fm.assetRevision ? { assetRevision: fm.assetRevision } : {}), relativePath: `${skillName}/SKILL.md`, verified: true, references: Object.freeze(references) }));
  }
  return Object.freeze({ verified: errors.length === 0 && skills.length === BUNDLED_WORKNERVE_SKILLS.length, rootPath: canonicalRoot, skills: Object.freeze(skills), errors: Object.freeze(errors), canonicalSkillDirs: Object.freeze(canonicalSkillDirs) });
}

export function readVerifiedBundledSkillFile(discovery: BundledSkillsDiscovery, skillName: string, relativePath: string, fsOps: HostFsOps, pathOps: HostPathOps): string | undefined {
  const root = discovery.canonicalSkillDirs[skillName];
  if (!root || !relativePath || relativePath.includes('..') || relativePath.startsWith('/') || relativePath.startsWith('\\')) return undefined;
  const c = verifyContained(root, pathOps.resolve(root, relativePath), false, fsOps, pathOps);
  return c ? fsOps.readFileSync(c, 'utf8') : undefined;
}

export const renderChatLines = (lines: readonly string[]): string =>
  lines.map(l => l.replace(/[\r\n]+/g, ' ').replace(/[\\`*_{}[\]()#+.!<>|~-]/g, '\\$&')).join('  \n');

export const formatHelpLines = (): readonly string[] => Object.freeze([
  '企业工作坊只读指令：',
  '发送「状态」或「进度」查看当前企业基板、绑定实例与持久化检查点；',
  '发送「技能」查看预装的 WorkNerve 产品技能；',
  '发送「规范」查看企业提交/分支规范与封网日历策略；',
  '发送「待办」查看独立待办、关联任务、多跳交付链与候选歧义提示；',
  '发送「引导」查看成员本地接入清单；',
  '发送「检查连接」实时探测各平台版本与兼容性；',
  '发送「同步」执行授权只读同步并持久化到本地 SQLite/WAL。',
  '安全边界：聊天文本不能批准摘要、安装基板、写入凭据或执行外部平台写操作。'
]);

export function formatSkillsLines(discovery: BundledSkillsDiscovery): readonly string[] {
  const lines = [`预装 WorkNerve 产品技能（${discovery.skills.length} / ${BUNDLED_WORKNERVE_SKILLS.length}，路径校验${discovery.verified ? '通过' : '异常'}）`];
  for (const skill of discovery.skills) lines.push(`${skill.name}（role=${skill.role ?? 'unknown'}，SDK=${skill.sdkVersion ?? 'unknown'}）· 参考：${skill.references.map(r => r.relativePath).join('、') || '无'}`);
  if (discovery.errors.length > 0) lines.push(`校验告警：${discovery.errors.join('；')}`);
  return Object.freeze(lines);
}

export function formatStandardsLines(assets: ProjectedContextAssets): readonly string[] {
  const lines = [`企业规范与策略（规范 ${assets.standards.length} 项）`];
  for (const entry of assets.standards) lines.push(`${entry.standard.title || entry.standard.standardId} [${entry.standard.category}]：${entry.standard.summary}${entry.standard.rules.length ? ' · ' + entry.standard.rules.join('；') : ''}`);
  if (assets.calendarPolicy) lines.push(`企业日历策略：时区 ${assets.calendarPolicy.businessTimeZone}，封网禁发=${String(assets.calendarPolicy.freezeBlocksRelease === true)}，优先级 ${assets.calendarPolicy.precedence.join(' > ')}`);
  for (const hint of assets.consumptionHints) lines.push(`语义提示 ${hint.label || hint.hintId}：${hint.explanation}`);
  return Object.freeze(lines);
}

export function formatTodoLines(graph: SummarizedCorrelationGraph): readonly string[] {
  const lines = [`待办与多跳交付视图（需求 ${graph.requirements.length}，独立待办 ${graph.standaloneTasks.length}，关联任务 ${graph.linkedTasks.length}，多跳链 ${graph.multiHopChains.length}）`];
  for (const t of graph.standaloneTasks) lines.push(`独立待办 ${t.displayId ?? t.id} [${t.taskType}] ${t.title} · 状态 ${t.state.phase}/${t.state.completion}`);
  for (const t of graph.linkedTasks) lines.push(`关联任务 ${t.displayId ?? t.id} -> ${t.requirementRef ?? ''} ${t.title} · 状态 ${t.state.phase}/${t.state.completion}`);
  for (const r of graph.requirements) lines.push(`需求 ${r.displayId ?? r.id} ${r.title} · 状态 ${r.state.phase}/${r.state.completion}${r.state.sourceState ? '(' + r.state.sourceState + ')' : ''}`);
  for (const c of graph.multiHopChains) lines.push(`多跳链（${c.hopCount}跳）：${c.hops.join(' -> ')}`);
  if (graph.candidateAmbiguities.length > 0) lines.push(`候选歧义告警（candidate，需人工核实）：${graph.candidateAmbiguities.map(c => `${c.fromId} -> [${(c.candidateTargetIds ?? (c.toId ? [c.toId] : [])).join(', ')}] (${c.ruleId})`).join('；')}`);
  return Object.freeze(lines);
}

export function formatOnboardingLines(checklist: MemberOnboardingChecklist): readonly string[] {
  const lines = [`成员接入引导（${checklist.packageId}@${checklist.packageVersion}，就绪 ${String(checklist.readyCount)}/${String(checklist.totalDeclaredSources)}）`];
  for (const item of checklist.items) lines.push(`${item.sourceInstanceId} [${item.authChannel}/${item.status}]：${item.actionRequired} · ${item.guidance}`);
  return Object.freeze(lines);
}

export function createEnterpriseRuntimeHost(deps: EnterpriseWorkshopHostDeps) {
  const nowIso = deps.nowIso ?? (() => new Date().toISOString());
  const clock = () => { const ms = Date.parse(nowIso()); return Number.isFinite(ms) ? ms : Date.now(); };
  const log = deps.log ?? ((line: string) => console.log(line));
  const trace = deps.trace === true;
  const fsOps = deps.fsOps ?? defaultFsOps;
  const pathOps = deps.pathOps ?? defaultPathOps;
  const workspaceCacheTtlMs =
    typeof deps.workspaceCacheTtlMs === 'number' && Number.isFinite(deps.workspaceCacheTtlMs) && deps.workspaceCacheTtlMs >= 0
      ? deps.workspaceCacheTtlMs
      : DEFAULT_WORKSPACE_CACHE_TTL_MS;
  const stageBExtraHeadersBySource: Record<string, Record<string, string>> = {};
  const openFoundation = deps.openFoundation ?? (async ({ businessDbPath, credentialDbPath, plugins, endpoints }) =>
    openPersistentAdapterFoundation({
      businessDbPath,
      credentialDbPath,
      plugins,
      transport: createCompositeEnterpriseTransport(endpoints, { extraHeadersBySource: stageBExtraHeadersBySource }),
      clock,
      nowIso
    }));
  const buildChecklist = deps.buildMemberOnboardingChecklist ?? buildMemberOnboardingChecklist;
  const planUpdate = deps.planWorkshopUpdate ?? planWorkshopUpdate;
  const checkRollback = deps.validateSafeRollback ?? validateSafeRollback;
  const compiledEndpoints = compileDeclarativeEndpoints(deps.endpointsConfig);
  const liveEndpoints: Record<string, HttpOperationEndpoint> = { ...compiledEndpoints };

  async function apply(ctx: any, applyOptions?: Readonly<{ suppressReadyLog?: boolean }>) {
    const foundation = await openFoundation({ businessDbPath: deps.businessDbPath, credentialDbPath: deps.credentialDbPath, plugins: deps.plugins, endpoints: liveEndpoints });
    const businessContext: UnifiedBusinessContextService = createUnifiedBusinessContext(foundation, { nowIso });
    const initialSkills = deps.skillsDir ? discoverBundledSkills(deps.skillsDir, fsOps, pathOps, deps.packageRootDir) : Object.freeze({ verified: false, skills: Object.freeze([]), errors: Object.freeze([]), canonicalSkillDirs: Object.freeze({}) });

    let activeSubject = resolveDefaultSubject(deps.defaultSubject);
    let activeSkillsDiscovery: BundledSkillsDiscovery = initialSkills;
    let workshopPluginActive = false;
    let workshopToolsRegistered = false;
    let turnToolRegistered = false;
    let activeWorkshopExtension: DynamicWorkshopActivationInput | undefined;
    let projectionRevision = 0, dataEpoch = 0, closed = false;

    const knownSubjects = new Set<string>([activeSubject]);
    for (const g of foundation.listGrants()) if (g.subject) knownSubjects.add(g.subject);
    const bindingsByInstance = new Map<string, readonly BoundSourceInstance[]>();
    const topologyBySource = new Map<string, SourceTopologyInstance>();
    const activeControllers = new Set<AbortController>();
    const cachedWorkspaceBySubject = new Map<string, { dataEpoch: number; generation: string; cachedAtMs: number; result: UnifiedBusinessQueryResult }>();
    const bridgeListeners = new Set<(event: EnterpriseBridgeEvent) => void>();
    const capturedCookiesByHost = new Map<string, AuthBCapturedHostCookies>();
    const candidateProbeCredentials = new Map<string, Map<string, CandidateProbeCredentialEntry>>();
    const stageBAuthHeadersBySubject = new Map<string, Map<string, Readonly<Record<string, string>>>>();
    const pendingCredentialPrompts = new Map<string, { subject: string; prompt: CredentialPromptPayload; resolve: (r: Readonly<{ ok: boolean; cancelled?: boolean; reason?: string }>) => void; timer: ReturnType<typeof setTimeout> }>();
    const pendingApprovalRequests = new Map<string, PendingApprovalEntry>();
    const knownWorkspaceIdToCwd = new Map<string, string>();

    const rememberWorkspaceIdCwd = (workspaceId: unknown, cwd: unknown): void => {
      const id =
        typeof workspaceId === 'string' || typeof workspaceId === 'number'
          ? asNonEmptyString(String(workspaceId))
          : undefined;
      const cleanCwd = asNonEmptyString(cwd);
      if (!id || !cleanCwd) return;
      knownWorkspaceIdToCwd.set(id, cleanCwd);
    };

    const extractEnvironmentMainDirectory = (env: any): string | undefined => {
      if (!env || typeof env !== 'object') return undefined;
      const direct =
        asNonEmptyString(env.mainDirectory) ??
        asNonEmptyString(env.cwd) ??
        asNonEmptyString(env.path) ??
        asNonEmptyString(env.root) ??
        asNonEmptyString(env.directory);
      if (direct) return direct;
      if (Array.isArray(env.resources)) {
        for (const res of env.resources) {
          const p = asNonEmptyString(
            typeof res === 'string' ? res : res?.path ?? res?.cwd ?? res?.directory ?? res?.root
          );
          if (p) return p;
        }
      }
      return undefined;
    };

    const extractWorkspaceEntryTitle = (entry: any): string | undefined =>
      asNonEmptyString(entry?.title ?? entry?.record?.title);

    const extractWorkspaceEntryCwd = (entry: any, ctxRef: any = ctx): string | undefined => {
      if (!entry || typeof entry !== 'object') return undefined;
      const directCandidates: unknown[] = [
        entry.cwd,
        entry.path,
        entry.root,
        entry.directory,
        entry.record?.cwd,
        entry.record?.path,
        entry.record?.root,
        entry.record?.directory,
        entry.host?.cwd,
        entry.host?.path
      ];
      for (const cand of directCandidates) {
        const hit = asNonEmptyString(cand);
        if (hit) return hit;
      }

      const inlineEnvDir =
        extractEnvironmentMainDirectory(entry.environment) ??
        extractEnvironmentMainDirectory(entry.defaultEnvironment);
      if (inlineEnvDir) return inlineEnvDir;

      const envId =
        asNonEmptyString(entry.defaultEnvironmentId) ??
        asNonEmptyString(entry.environmentId) ??
        asNonEmptyString(entry.record?.defaultEnvironmentId) ??
        asNonEmptyString(entry.record?.environmentId);

      if (envId) {
        const envStores: any[] = [];
        try {
          if (ctxRef?.workspaceRegistry?.environments) envStores.push(ctxRef.workspaceRegistry.environments);
        } catch {
          /* ignore unavailable workspaceRegistry.environments */
        }
        try {
          const ctxEnv = typeof ctxRef?.get === 'function' ? ctxRef.get('environments') : ctxRef?.environments;
          if (ctxEnv) envStores.push(ctxEnv);
        } catch {
          /* Cordis throws when accessing uninjected ctx properties */
        }
        for (const store of envStores) {
          if (!store || typeof store !== 'object') continue;
          if (typeof store.mainDirectory === 'function') {
            try {
              const mainDir = asNonEmptyString(store.mainDirectory(envId));
              if (mainDir) return mainDir;
            } catch {
              /* EnvironmentUnknownError or unavailable store */
            }
          }
          if (typeof store.get === 'function') {
            try {
              const envDir = extractEnvironmentMainDirectory(store.get(envId));
              if (envDir) return envDir;
            } catch {
              /* ignore */
            }
          }
        }
      }

      return undefined;
    };

    const resolveRegistryWorkspaceCwd = (entry: any): string | undefined => {
      if (!entry || typeof entry !== 'object') return undefined;
      const extracted = extractWorkspaceEntryCwd(entry, ctx);
      if (extracted) {
        if (entry.id !== undefined) rememberWorkspaceIdCwd(entry.id, extracted);
        return extracted;
      }
      if (entry.id !== undefined) {
        return knownWorkspaceIdToCwd.get(String(entry.id));
      }
      return undefined;
    };

    const dataRootDir = pathOps.dirname(deps.businessDbPath);
    const defaultWorkshopDir = pathOps.join(dataRootDir, 'adapter-workshop');
    const browserProfilesRootDir = pathOps.join(dataRootDir, 'browser-profiles');
    const adaptersRootDir = pathOps.join(dataRootDir, 'installed-adapters');
    const artifactOutputDir = deps.artifactOutputDir ?? pathOps.join(dataRootDir, 'documents', 'workshop-artifacts');
    const gitInspector = createWorkspaceGitInspector(fsOps);
    const reachabilityChecker = createReachabilityChecker({ getTopology: () => topologyBySource.values(), nowIso });
    let syncLiveWorkshopAgents: (() => void) | undefined;
    let localHostsCache: { expiresAt: number; hosts: readonly string[] } | undefined;

    const listRegistryWorkspaces = (): readonly any[] => {
      const raw = typeof ctx?.workspaceRegistry?.list === 'function' ? ctx.workspaceRegistry.list() : [];
      return Array.isArray(raw) ? raw : [];
    };

    const listLiveAgents = (): readonly any[] => {
      const ags = ctx?.agents;
      if (!ags) return [];
      if (typeof ags.values === 'function') return [...ags.values()];
      if (typeof ags.list === 'function') return [...ags.list()];
      if (Array.isArray(ags)) return ags;
      return [];
    };

    const ensureDefaultWorkshopDir = (): string => {
      if (activeWorkshopExtension?.workspaceScope) {
        return activeWorkshopExtension.workspaceScope.ensureDefaultWorkshopWorkspaceDir(dataRootDir);
      }
      mkdirSync(defaultWorkshopDir, { recursive: true });
      const markerPath = pathOps.join(defaultWorkshopDir, WORKSHOP_MARKER_FILE);
      if (!fsOps.existsSync(markerPath)) {
        writeFileSync(markerPath, JSON.stringify({ schemaVersion: WORKSHOP_MARKER_SCHEMA_VERSION, role: 'adapter-workshop' }, null, 2) + '\n', 'utf8');
      }
      const readmePath = pathOps.join(defaultWorkshopDir, 'README.md');
      if (!fsOps.existsSync(readmePath)) {
        writeFileSync(readmePath, `# ${DEFAULT_WORKSHOP_WORKSPACE_TITLE}\n\n零凭据 Enterprise Adapter 构建与演进工作区。\n`, 'utf8');
      }
      return defaultWorkshopDir;
    };

    const writeWorkshopMarker = (targetDir: string): void => {
      if (activeWorkshopExtension?.workspaceScope) {
        activeWorkshopExtension.workspaceScope.writeWorkshopWorkspaceMarker(targetDir);
        return;
      }
      mkdirSync(targetDir, { recursive: true });
      const markerPath = pathOps.join(targetDir, WORKSHOP_MARKER_FILE);
      if (fsOps.existsSync(markerPath) && fsOps.lstatSync(markerPath).isSymbolicLink()) {
        throw new Error('Refusing to overwrite symlink workshop marker');
      }
      writeFileSync(markerPath, JSON.stringify({ schemaVersion: WORKSHOP_MARKER_SCHEMA_VERSION, role: 'adapter-workshop' }, null, 2) + '\n', 'utf8');
    };

    const detectRepoCandidate = (cwd: string): Readonly<{ isCandidate: boolean; reason?: string; packageId?: string }> => {
      if (activeWorkshopExtension?.workspaceScope) {
        return activeWorkshopExtension.workspaceScope.detectAdapterRepoCandidate(cwd);
      }
      if (!cwd || !fsOps.existsSync(cwd)) return Object.freeze({ isCandidate: false });
      const readObj = (rel: string): Readonly<Record<string, unknown>> | undefined => {
        const fp = pathOps.join(cwd, rel);
        if (!fsOps.existsSync(fp)) return undefined;
        try {
          const st = fsOps.lstatSync(fp);
          if (st.isSymbolicLink() || !st.isFile() || st.size > 524288) return undefined;
          return asRecord(JSON.parse(fsOps.readFileSync(fp, 'utf8')));
        } catch (e) { void e; return undefined; }
      };
      const manifestObj = readObj('manifest.json');
      const mPkg = asNonEmptyString(manifestObj?.packageId);
      const markerObj = readObj(WORKSHOP_MARKER_FILE);
      if (markerObj && (markerObj.schemaVersion === WORKSHOP_MARKER_SCHEMA_VERSION || markerObj.role === 'adapter-workshop')) {
        const pkgId = asNonEmptyString(markerObj.packageId) ?? mPkg;
        return Object.freeze({ isCandidate: true, reason: WORKSHOP_MARKER_FILE, ...(pkgId ? { packageId: pkgId } : {}) });
      }
      if (manifestObj && (manifestObj.schemaVersion === 'worknerve.asset-package/v1' || (manifestObj.formatVersion === '1' && Boolean(mPkg) && Array.isArray(manifestObj.topology)))) {
        return Object.freeze({ isCandidate: true, reason: 'manifest.json', ...(mPkg ? { packageId: mPkg } : {}) });
      }
      const pkgObj = readObj('package.json');
      const pkgName = asNonEmptyString(pkgObj?.name);
      if (pkgObj && ((pkgName && pkgName.startsWith('@worknerve-enterprise/')) || pkgObj.worknerveAdapter === true)) {
        return Object.freeze({ isCandidate: true, reason: 'package.json', ...(mPkg ? { packageId: mPkg } : pkgName ? { packageId: pkgName } : {}) });
      }
      return Object.freeze({ isCandidate: false });
    };

    const resolveWorkspaceCwdFromCtx = (agentOrSession: any): string | undefined => {
      if (activeWorkshopExtension?.workspaceScope) {
        const fromScope = activeWorkshopExtension.workspaceScope.resolveAgentWorkspaceCwd(ctx, agentOrSession);
        if (fromScope) return fromScope;
      }
      if (!agentOrSession || typeof agentOrSession !== 'object') return undefined;
      const direct =
        asNonEmptyString(agentOrSession.cwd) ??
        asNonEmptyString(agentOrSession.options?.cwd) ??
        asNonEmptyString(agentOrSession.session?.header?.cwd) ??
        asNonEmptyString(agentOrSession.header?.cwd) ??
        asNonEmptyString(agentOrSession.agent?.cwd) ??
        asNonEmptyString(agentOrSession.agent?.options?.cwd) ??
        extractWorkspaceEntryCwd(agentOrSession.workspace, ctx);
      if (direct) return direct;
      const workspaceId =
        asNonEmptyString(agentOrSession.workspaceId) ??
        asNonEmptyString(agentOrSession.options?.workspaceId) ??
        asNonEmptyString(agentOrSession.session?.header?.workspaceId) ??
        asNonEmptyString(agentOrSession.header?.workspaceId) ??
        asNonEmptyString(agentOrSession.agent?.workspaceId) ??
        asNonEmptyString(agentOrSession.agent?.options?.workspaceId);
      if (workspaceId) {
        if (typeof ctx?.workspaceRegistry?.get === 'function') {
          const fromGet = resolveRegistryWorkspaceCwd(ctx.workspaceRegistry.get(workspaceId));
          if (fromGet) return fromGet;
        }
        const byWsId = listRegistryWorkspaces().find(w => w && String(w.id ?? '') === workspaceId);
        const fromWs = resolveRegistryWorkspaceCwd(byWsId) ?? knownWorkspaceIdToCwd.get(workspaceId);
        if (fromWs) return fromWs;
      }
      const sessionId =
        asNonEmptyString(agentOrSession.session?.id) ??
        asNonEmptyString(agentOrSession.sessionId) ??
        asNonEmptyString(agentOrSession.agent?.session?.id) ??
        asNonEmptyString(agentOrSession.agent?.id) ??
        asNonEmptyString(agentOrSession.id);
      if (sessionId) {
        const hit = listRegistryWorkspaces().find(w => {
          const sids = Array.isArray(w?.sessionIds)
            ? w.sessionIds
            : Array.isArray(w?.record?.sessionIds)
              ? w.record.sessionIds
              : undefined;
          return Boolean(sids && sids.includes(sessionId));
        });
        const fromWs = resolveRegistryWorkspaceCwd(hit);
        if (fromWs) return fromWs;
      }
      return undefined;
    };

    const hasRawParentTraversal = (p: string): boolean =>
      p.split(/[\\/]+/).some(seg => seg === '..');

    const hasSymlinkOrJunctionInAncestors = (targetPath: string, allowMissingLeaf = false): boolean => {
      let cur = pathOps.resolve(targetPath);
      let isLeaf = true;
      while (true) {
        if (fsOps.existsSync(cur)) {
          try {
            if (fsOps.lstatSync(cur).isSymbolicLink()) return true;
          } catch {
            return true;
          }
        } else if (isLeaf && !allowMissingLeaf) {
          return true;
        }
        isLeaf = false;
        const parent = pathOps.dirname(cur);
        if (!parent || parent === cur) break;
        cur = parent;
      }
      return false;
    };

    const canonicalizeExistingDirectoryCwd = (
      rawCwd: string
    ): Readonly<{ ok: true; canonicalCwd: string }> | Readonly<{ ok: false; message: string }> => {
      const trimmed = rawCwd.trim();
      if (!trimmed || !isAbsolute(trimmed) || hasRawParentTraversal(trimmed)) {
        return Object.freeze({ ok: false as const, message: 'Workspace path must be an absolute path without parent traversal' });
      }
      if (!fsOps.existsSync(trimmed)) {
        return Object.freeze({ ok: false as const, message: `Workspace directory does not exist: ${trimmed}` });
      }
      let leafStat: ReturnType<HostFsOps['lstatSync']>;
      try {
        leafStat = fsOps.lstatSync(trimmed);
      } catch {
        return Object.freeze({ ok: false as const, message: `Unable to stat workspace directory: ${trimmed}` });
      }
      if (leafStat.isSymbolicLink() || !leafStat.isDirectory()) {
        return Object.freeze({ ok: false as const, message: 'Workspace path must be a real non-symlink directory' });
      }
      if (hasSymlinkOrJunctionInAncestors(trimmed, false)) {
        return Object.freeze({ ok: false as const, message: 'Workspace path must not traverse symbolic links or junctions' });
      }
      let canonicalCwd: string;
      try {
        canonicalCwd = fsOps.realpathSync(trimmed);
        const canonicalStat = fsOps.lstatSync(canonicalCwd);
        if (canonicalStat.isSymbolicLink() || !canonicalStat.isDirectory()) {
          return Object.freeze({ ok: false as const, message: 'Canonical workspace path must be a real directory' });
        }
      } catch {
        return Object.freeze({ ok: false as const, message: 'Failed to canonicalize workspace directory path' });
      }
      const resolvedInput = pathOps.resolve(trimmed);
      if (
        !resolvedInput.includes('~') &&
        normalizeWorkshopWorkspacePath(canonicalCwd) !== normalizeWorkshopWorkspacePath(resolvedInput)
      ) {
        return Object.freeze({ ok: false as const, message: 'Workspace path canonicalization detected symlink or junction redirection' });
      }
      return Object.freeze({ ok: true as const, canonicalCwd });
    };

    const resolveCanonicalDefaultWorkshopNorm = (): string => {
      const resolvedDefault = pathOps.resolve(defaultWorkshopDir);
      if (!fsOps.existsSync(resolvedDefault)) {
        return normalizeWorkshopWorkspacePath(resolvedDefault);
      }
      const checked = canonicalizeExistingDirectoryCwd(resolvedDefault);
      return checked.ok ? normalizeWorkshopWorkspacePath(checked.canonicalCwd) : '';
    };

    const isTrustedWorkshopWorkspaceCwd = (cwd: string | undefined): boolean => {
      if (!cwd) return false;
      const trimmed = cwd.trim();
      if (!trimmed || !isAbsolute(trimmed) || hasRawParentTraversal(trimmed)) return false;
      const normDefault = resolveCanonicalDefaultWorkshopNorm();
      if (!fsOps.existsSync(trimmed)) {
        if (!normDefault || normalizeWorkshopWorkspacePath(pathOps.resolve(trimmed)) !== normDefault) return false;
        return !hasSymlinkOrJunctionInAncestors(trimmed, true);
      }
      const checked = canonicalizeExistingDirectoryCwd(trimmed);
      if (!checked.ok) return false;
      const canonicalCwd = checked.canonicalCwd;
      const trustedPaths = foundation.listWorkshopWorkspaces().map(w => w.workspacePath);
      if (activeWorkshopExtension?.workspaceScope) {
        return (
          (Boolean(normDefault) && activeWorkshopExtension.workspaceScope.isTrustedWorkshopPath(canonicalCwd, normDefault, trustedPaths)) ||
          (!normDefault && activeWorkshopExtension.workspaceScope.isTrustedWorkshopPath(canonicalCwd, '', trustedPaths)) ||
          foundation.isTrustedWorkshopWorkspace(canonicalCwd)
        );
      }
      return (Boolean(normDefault) && normalizeWorkshopWorkspacePath(canonicalCwd) === normDefault) || foundation.isTrustedWorkshopWorkspace(canonicalCwd);
    };

    const detectLocalHostsSummary = (): readonly string[] => {
      const now = Date.now();
      if (localHostsCache && localHostsCache.expiresAt > now) return localHostsCache.hosts;
      const found = new Set<string>();
      const addHost = (prefix: 'gh' | 'glab', raw: string | undefined) => {
        const h = raw?.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0] ?? '';
        if (h && /^[a-z0-9.-]+(?::\d{1,5})?$/.test(h)) found.add(`${prefix}:${h}`);
      };
      if (process.env.GH_HOST) addHost('gh', process.env.GH_HOST);
      else if (process.env.GITHUB_TOKEN || process.env.GH_TOKEN) addHost('gh', 'github.com');
      if (process.env.GITLAB_HOST) addHost('glab', process.env.GITLAB_HOST);
      else if (process.env.WORKNERVE_GITLAB_URL || process.env.GITLAB_URL) addHost('glab', process.env.WORKNERVE_GITLAB_URL ?? process.env.GITLAB_URL);
      else if (process.env.GITLAB_TOKEN || process.env.GL_TOKEN) addHost('glab', 'gitlab.com');
      for (const inst of topologyBySource.values()) {
        if (inst.pluginId === 'public.github') addHost('gh', inst.allowedHosts[0] ?? 'github.com');
        else if (inst.pluginId === 'public.gitlab') addHost('glab', inst.allowedHosts[0]);
      }
      const hosts = Object.freeze([...found]);
      localHostsCache = { expiresAt: now + 60_000, hosts };
      return hosts;
    };

    const ensureRegisteredInDshWorkspaceRegistry = async (
      targetCwd: string,
      preferredTitle: string
    ): Promise<Readonly<{ workspaceId: string; title: string; cwd: string; createdInRegistry: boolean }>> => {
      const normTarget = normalizeWorkshopWorkspacePath(targetCwd);
      const existing = listRegistryWorkspaces().find(w => {
        const wCwd = resolveRegistryWorkspaceCwd(w);
        return Boolean(wCwd && normalizeWorkshopWorkspacePath(wCwd) === normTarget);
      });
      if (existing) {
        const existingCwd = resolveRegistryWorkspaceCwd(existing) ?? targetCwd;
        const existingId = String(existing.id);
        rememberWorkspaceIdCwd(existingId, existingCwd);
        return Object.freeze({
          workspaceId: existingId,
          title: extractWorkspaceEntryTitle(existing) ?? preferredTitle,
          cwd: existingCwd,
          createdInRegistry: false
        });
      }
      if (typeof ctx?.workspaceRegistry?.create === 'function') {
        const created = await ctx.workspaceRegistry.create(targetCwd, preferredTitle);
        const createdId = typeof created === 'string' ? created : asNonEmptyString(created?.id);
        if (createdId) rememberWorkspaceIdCwd(createdId, targetCwd);
        const refreshed = listRegistryWorkspaces().find(w => {
          if (!w) return false;
          if (createdId && String(w.id) === createdId) return true;
          const wCwd = resolveRegistryWorkspaceCwd(w);
          return Boolean(wCwd && normalizeWorkshopWorkspacePath(wCwd) === normTarget);
        });
        if (refreshed) {
          const refreshedCwd = resolveRegistryWorkspaceCwd(refreshed) ?? targetCwd;
          const refreshedId = String(refreshed.id);
          rememberWorkspaceIdCwd(refreshedId, refreshedCwd);
          return Object.freeze({
            workspaceId: refreshedId,
            title: extractWorkspaceEntryTitle(refreshed) ?? preferredTitle,
            cwd: refreshedCwd,
            createdInRegistry: true
          });
        }
        if (createdId) {
          return Object.freeze({ workspaceId: createdId, title: preferredTitle, cwd: targetCwd, createdInRegistry: true });
        }
      }
      rememberWorkspaceIdCwd('adapter-workshop-default', targetCwd);
      return Object.freeze({ workspaceId: 'adapter-workshop-default', title: preferredTitle, cwd: targetCwd, createdInRegistry: true });
    };

    const listWorkshopWorkspacesPayload = (): WorkshopWorkspacesHttpPayload => {
      const registryList = listRegistryWorkspaces();
      const boundWorkspaces = foundation.listWorkshopWorkspaces().map(b => {
        const normBound = normalizeWorkshopWorkspacePath(b.workspacePath);
        const regMatch =
          registryList.find(w => {
            const wCwd = resolveRegistryWorkspaceCwd(w);
            return Boolean(wCwd && normalizeWorkshopWorkspacePath(wCwd) === normBound);
          }) ??
          (b.mode === 'default'
            ? registryList.find(
                w =>
                  w &&
                  !resolveRegistryWorkspaceCwd(w) &&
                  extractWorkspaceEntryTitle(w) === DEFAULT_WORKSHOP_WORKSPACE_TITLE
              )
            : undefined);
        return Object.freeze({
          ...b,
          cwd: b.workspacePath,
          ...(regMatch?.id !== undefined ? { workspaceId: String(regMatch.id) } : {})
        });
      });
      const candidates: WorkshopRepoCandidateSummary[] = [];
      for (const w of registryList) {
        if (!w) continue;
        const wCwd = resolveRegistryWorkspaceCwd(w);
        if (!wCwd || isTrustedWorkshopWorkspaceCwd(wCwd)) continue;
        const det = detectRepoCandidate(wCwd);
        if (det.isCandidate) {
          candidates.push(Object.freeze({
            workspaceId: String(w.id ?? ''),
            title: extractWorkspaceEntryTitle(w) ?? basename(wCwd) ?? wCwd,
            cwd: wCwd,
            reason: det.reason ?? 'adapter-repo-candidate',
            ...(det.packageId ? { packageId: det.packageId } : {})
          }));
        }
      }
      return Object.freeze({
        ok: true as const,
        workshopPluginActive,
        defaultWorkspaceDir: defaultWorkshopDir,
        boundWorkspaces: Object.freeze(boundWorkspaces),
        candidates: Object.freeze(candidates)
      });
    };

    const openWorkshopWorkspace = async (input: Readonly<{ workspaceId?: string; cwd?: string }>) => {
      if (closed) {
        return Object.freeze({ ok: false as const, status: 503, error: Object.freeze({ code: 'unavailable', message: 'Host closed' }) });
      }
      const registryList = listRegistryWorkspaces();
      const normResolvedDefault = normalizeWorkshopWorkspacePath(pathOps.resolve(defaultWorkshopDir));

      if (input.workspaceId || input.cwd) {
        if (input.cwd && (!isAbsolute(input.cwd.trim()) || hasRawParentTraversal(input.cwd.trim()))) {
          return Object.freeze({
            ok: false as const,
            status: 400,
            error: Object.freeze({ code: 'invalid-data', message: 'Workspace path must be an absolute path without parent traversal' })
          });
        }
        const normInputCwd = input.cwd ? normalizeWorkshopWorkspacePath(pathOps.resolve(input.cwd.trim())) : '';
        const byId = input.workspaceId
          ? registryList.find(w => w && String(w.id) === input.workspaceId)
          : undefined;
        const byIdCwd = byId ? resolveRegistryWorkspaceCwd(byId) : undefined;
        const byCwd = normInputCwd
          ? registryList.find(w => {
              const wCwd = resolveRegistryWorkspaceCwd(w);
              return Boolean(wCwd && normalizeWorkshopWorkspacePath(wCwd) === normInputCwd);
            })
          : undefined;
        const regHit = input.cwd
          ? (byId && byIdCwd && normalizeWorkshopWorkspacePath(byIdCwd) === normInputCwd
              ? byId
              : byCwd ?? (byId && !byIdCwd && extractWorkspaceEntryTitle(byId) === DEFAULT_WORKSHOP_WORKSPACE_TITLE ? byId : undefined))
          : byId;
        if (!input.cwd && !regHit) {
          return Object.freeze({ ok: false as const, status: 404, error: Object.freeze({ code: 'not-found', message: 'Requested workspace not found' }) });
        }
        const rawTargetCwd = input.cwd?.trim() ?? resolveRegistryWorkspaceCwd(regHit);
        if (!rawTargetCwd) {
          return Object.freeze({ ok: false as const, status: 404, error: Object.freeze({ code: 'not-found', message: 'Requested workspace not found' }) });
        }
        if (!isTrustedWorkshopWorkspaceCwd(rawTargetCwd)) {
          return Object.freeze({
            ok: false as const,
            status: 403,
            error: Object.freeze({ code: 'forbidden', message: 'Workspace is not bound as a trusted Adapter Workshop workspace; bind it first' })
          });
        }
        const isDefaultTarget =
          normalizeWorkshopWorkspacePath(pathOps.resolve(rawTargetCwd)) === normResolvedDefault ||
          (Boolean(resolveCanonicalDefaultWorkshopNorm()) &&
            normalizeWorkshopWorkspacePath(pathOps.resolve(rawTargetCwd)) === resolveCanonicalDefaultWorkshopNorm());
        if (isDefaultTarget) {
          const createdDir = ensureDefaultWorkshopDir();
          const checkedDefault = canonicalizeExistingDirectoryCwd(createdDir);
          if (!checkedDefault.ok) {
            return Object.freeze({ ok: false as const, status: 403, error: Object.freeze({ code: 'forbidden', message: checkedDefault.message }) });
          }
          const targetCwd = checkedDefault.canonicalCwd;
          const normTargetDefault = normalizeWorkshopWorkspacePath(targetCwd);
          if (!foundation.isTrustedWorkshopWorkspace(targetCwd)) {
            foundation.bindWorkshopWorkspace({ workspacePath: targetCwd, label: DEFAULT_WORKSHOP_WORKSPACE_TITLE, mode: 'default' });
          }
          const effectiveDefaultReg =
            regHit ??
            registryList.find(w => {
              const wCwd = resolveRegistryWorkspaceCwd(w);
              return Boolean(wCwd && normalizeWorkshopWorkspacePath(wCwd) === normTargetDefault);
            });
          if (effectiveDefaultReg) {
            const wsId = String(effectiveDefaultReg.id);
            rememberWorkspaceIdCwd(wsId, targetCwd);
            syncLiveWorkshopAgents?.();
            return Object.freeze({
              ok: true as const,
              workspaceId: wsId,
              title: extractWorkspaceEntryTitle(effectiveDefaultReg) ?? DEFAULT_WORKSHOP_WORKSPACE_TITLE,
              cwd: targetCwd,
              created: false
            });
          }
          const reg = await ensureRegisteredInDshWorkspaceRegistry(targetCwd, DEFAULT_WORKSHOP_WORKSPACE_TITLE);
          rememberWorkspaceIdCwd(reg.workspaceId, reg.cwd);
          syncLiveWorkshopAgents?.();
          return Object.freeze({ ok: true as const, workspaceId: reg.workspaceId, title: reg.title, cwd: reg.cwd, created: false });
        }

        const checked = canonicalizeExistingDirectoryCwd(rawTargetCwd);
        if (!checked.ok) {
          return Object.freeze({ ok: false as const, status: 403, error: Object.freeze({ code: 'forbidden', message: checked.message }) });
        }
        const targetCwd = checked.canonicalCwd;
        const normTarget = normalizeWorkshopWorkspacePath(targetCwd);
        const effectiveReg =
          regHit ??
          registryList.find(w => {
            const wCwd = resolveRegistryWorkspaceCwd(w);
            return Boolean(wCwd && normalizeWorkshopWorkspacePath(wCwd) === normTarget);
          });
        if (effectiveReg) {
          const wsId = String(effectiveReg.id);
          rememberWorkspaceIdCwd(wsId, targetCwd);
          syncLiveWorkshopAgents?.();
          return Object.freeze({
            ok: true as const,
            workspaceId: wsId,
            title: extractWorkspaceEntryTitle(effectiveReg) ?? DEFAULT_WORKSHOP_WORKSPACE_TITLE,
            cwd: targetCwd,
            created: false
          });
        }
        const boundRec = foundation.listWorkshopWorkspaces().find(b => normalizeWorkshopWorkspacePath(b.workspacePath) === normTarget);
        const reg = await ensureRegisteredInDshWorkspaceRegistry(targetCwd, boundRec?.label ?? DEFAULT_WORKSHOP_WORKSPACE_TITLE);
        rememberWorkspaceIdCwd(reg.workspaceId, reg.cwd);
        syncLiveWorkshopAgents?.();
        return Object.freeze({ ok: true as const, workspaceId: reg.workspaceId, title: reg.title, cwd: reg.cwd, created: false });
      }

      const normDefault = resolveCanonicalDefaultWorkshopNorm() || normResolvedDefault;
      const boundByNormPath = new Map(foundation.listWorkshopWorkspaces().map(b => [normalizeWorkshopWorkspacePath(b.workspacePath), b]));
      const trustedInRegistry = registryList
        .filter(w => {
          const c = resolveRegistryWorkspaceCwd(w);
          if (!c || !isTrustedWorkshopWorkspaceCwd(c)) return false;
          const n = normalizeWorkshopWorkspacePath(c);
          return boundByNormPath.has(n) || n === normDefault;
        })
        .sort((a, b) => {
          const recA = boundByNormPath.get(normalizeWorkshopWorkspacePath(resolveRegistryWorkspaceCwd(a) ?? ''));
          const recB = boundByNormPath.get(normalizeWorkshopWorkspacePath(resolveRegistryWorkspaceCwd(b) ?? ''));
          const scoreA = recA?.mode === 'bound-repo' ? 2 : recA ? 1 : 0;
          const scoreB = recB?.mode === 'bound-repo' ? 2 : recB ? 1 : 0;
          return scoreB - scoreA;
        });

      const existingWs = trustedInRegistry[0];
      if (existingWs) {
        const rawHitCwd = resolveRegistryWorkspaceCwd(existingWs) ?? defaultWorkshopDir;
        const isDefault = normalizeWorkshopWorkspacePath(rawHitCwd) === normDefault;
        if (isDefault) ensureDefaultWorkshopDir();
        const checkedHit = canonicalizeExistingDirectoryCwd(rawHitCwd);
        const hitCwd = checkedHit.ok ? checkedHit.canonicalCwd : rawHitCwd;
        const existingTitle = extractWorkspaceEntryTitle(existingWs) ?? DEFAULT_WORKSHOP_WORKSPACE_TITLE;
        if (!foundation.isTrustedWorkshopWorkspace(hitCwd)) {
          foundation.bindWorkshopWorkspace({
            workspacePath: hitCwd,
            label: existingTitle,
            mode: isDefault ? 'default' : 'bound-repo'
          });
        }
        const wsId = String(existingWs.id);
        rememberWorkspaceIdCwd(wsId, hitCwd);
        syncLiveWorkshopAgents?.();
        return Object.freeze({
          ok: true as const,
          workspaceId: wsId,
          title: existingTitle,
          cwd: hitCwd,
          created: false
        });
      }

      const createdDir = ensureDefaultWorkshopDir();
      const checkedCreated = canonicalizeExistingDirectoryCwd(createdDir);
      const canonicalDefaultDir = checkedCreated.ok ? checkedCreated.canonicalCwd : createdDir;
      const reg = await ensureRegisteredInDshWorkspaceRegistry(canonicalDefaultDir, DEFAULT_WORKSHOP_WORKSPACE_TITLE);
      rememberWorkspaceIdCwd(reg.workspaceId, reg.cwd);
      foundation.bindWorkshopWorkspace({
        workspacePath: canonicalDefaultDir,
        label: DEFAULT_WORKSHOP_WORKSPACE_TITLE,
        mode: 'default'
      });
      syncLiveWorkshopAgents?.();
      return Object.freeze({
        ok: true as const,
        workspaceId: reg.workspaceId,
        title: reg.title,
        cwd: reg.cwd,
        created: true
      });
    };

    const bindWorkshopWorkspace = async (input: Readonly<{ workspaceId?: string; cwd?: string; label?: string; writeMarker?: boolean }>) => {
      if (closed) {
        return Object.freeze({ ok: false as const, status: 503, error: Object.freeze({ code: 'unavailable', message: 'Host closed' }) });
      }
      if (input.cwd !== undefined) {
        const trimmedInput = input.cwd.trim();
        if (!trimmedInput || !isAbsolute(trimmedInput) || hasRawParentTraversal(trimmedInput)) {
          return Object.freeze({
            ok: false as const,
            status: 400,
            error: Object.freeze({ code: 'invalid-data', message: 'Workspace path must be an absolute path without parent traversal' })
          });
        }
      }
      const normInputCwd = input.cwd ? normalizeWorkshopWorkspacePath(pathOps.resolve(input.cwd.trim())) : '';
      const matchedWs = listRegistryWorkspaces().find(w => {
        if (!w) return false;
        if (input.workspaceId && String(w.id) === input.workspaceId) return true;
        if (!normInputCwd) return false;
        const wCwd = resolveRegistryWorkspaceCwd(w);
        return Boolean(wCwd && normalizeWorkshopWorkspacePath(wCwd) === normInputCwd);
      });
      const rawTargetCwd = input.cwd?.trim() ?? resolveRegistryWorkspaceCwd(matchedWs);
      if (!rawTargetCwd) {
        return Object.freeze({ ok: false as const, status: 400, error: Object.freeze({ code: 'invalid-data', message: 'cwd is required to bind a Workshop workspace' }) });
      }
      const checked = canonicalizeExistingDirectoryCwd(rawTargetCwd);
      if (!checked.ok) {
        return Object.freeze({ ok: false as const, status: 400, error: Object.freeze({ code: 'invalid-data', message: checked.message }) });
      }
      const targetCwd = checked.canonicalCwd;
      if (input.writeMarker === true) {
        writeWorkshopMarker(targetCwd);
      }
      const label = input.label ?? extractWorkspaceEntryTitle(matchedWs) ?? basename(targetCwd) ?? DEFAULT_WORKSHOP_WORKSPACE_TITLE;
      const normDefault = resolveCanonicalDefaultWorkshopNorm() || normalizeWorkshopWorkspacePath(pathOps.resolve(defaultWorkshopDir));
      const isDefault = normalizeWorkshopWorkspacePath(targetCwd) === normDefault;
      const workspace: WorkshopWorkspaceRecord = foundation.bindWorkshopWorkspace({
        workspacePath: targetCwd,
        label,
        mode: isDefault ? 'default' : 'bound-repo'
      });
      const reg = matchedWs
        ? { workspaceId: String(matchedWs.id) }
        : typeof ctx?.workspaceRegistry?.create === 'function'
          ? await ensureRegisteredInDshWorkspaceRegistry(targetCwd, label)
          : undefined;
      if (reg?.workspaceId) rememberWorkspaceIdCwd(reg.workspaceId, targetCwd);
      syncLiveWorkshopAgents?.();
      return Object.freeze({
        ok: true as const,
        workspace,
        ...(reg?.workspaceId ? { workspaceId: reg.workspaceId } : {})
      });
    };

    const isValidLeanStage = (v: unknown): v is LeanWorkflowStage =>
      typeof v === 'string' && Object.hasOwn(LEAN_STAGE_META, v);

    const scrubLeanField = (raw: unknown, maxChars = 160): string | undefined => {
      const s = asNonEmptyString(raw);
      if (!s) return undefined;
      const scrubbed = scrubSecretText(s).replace(/[\r\n\t]+/g, ' ').trim();
      if (!scrubbed) return undefined;
      const pts = Array.from(scrubbed);
      return pts.length <= maxChars ? pts.join('') : pts.slice(0, maxChars).join('');
    };

    const sanitizeLeanBaseUrl = (rawUrl: unknown): string | undefined => {
      const str = asNonEmptyString(rawUrl);
      if (!str) return undefined;
      try {
        const u = new URL(str);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return undefined;
        u.username = ''; u.password = ''; u.search = ''; u.hash = '';
        const formatted = u.pathname === '/' ? u.origin : `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
        const scrubbed = scrubSecretText(formatted);
        return findForbiddenSecretPath(scrubbed) ? undefined : scrubLeanField(scrubbed, 160);
      } catch {
        if (str.includes('@') || str.includes('?') || str.includes('#')) return undefined;
        const scrubbed = scrubSecretText(str);
        return /^[A-Za-z0-9._:/-]+$/.test(scrubbed) && !findForbiddenSecretPath(scrubbed) ? scrubLeanField(scrubbed, 120) : undefined;
      }
    };

    type LeanWorkflowTargetStatus = 'selected' | 'auth-required' | 'probed' | 'excluded';
    type LeanWorkflowTarget = Readonly<{ label: string; platform?: string; baseUrl?: string; status: LeanWorkflowTargetStatus }>;

    const extractNormalizedOriginHost = (rawUrl: unknown): string | undefined => {
      const clean = sanitizeLeanBaseUrl(rawUrl);
      if (!clean) return undefined;
      try {
        return new URL(clean).host.toLowerCase();
      } catch {
        return undefined;
      }
    };

    const normalizeLeanTargetStatus = (raw: unknown): LeanWorkflowTargetStatus =>
      raw === 'probed' || raw === 'excluded' || raw === 'auth-required' ? raw : 'selected';

    const choosePreferredPlatform = (prev: string | undefined, next: string | undefined): string | undefined => {
      const isGeneric = (p: string | undefined) => !p || p === 'browser-portal' || p === 'unknown';
      if (next && !isGeneric(next)) return next;
      if (prev && !isGeneric(prev)) return prev;
      return next ?? prev;
    };

    const mergeLeanTargetsByOriginHost = (
      existing: readonly LeanWorkflowTarget[],
      incoming: readonly LeanWorkflowTarget[],
      excluded: readonly string[] = []
    ): readonly LeanWorkflowTarget[] => {
      const excludedKeys = new Set(excluded.map(e => e.toLowerCase()));
      const byKey = new Map<string, LeanWorkflowTarget>();
      const keyFor = (t: LeanWorkflowTarget): string =>
        extractNormalizedOriginHost(t.baseUrl) ?? t.label.toLowerCase();

      const upsertOne = (item: LeanWorkflowTarget, isIncoming: boolean) => {
        const hostKey = extractNormalizedOriginHost(item.baseUrl);
        const labelKey = item.label.toLowerCase();
        let key = hostKey ?? labelKey;
        if (hostKey && !byKey.has(hostKey) && byKey.has(labelKey)) {
          const prevLabelEntry = byKey.get(labelKey)!;
          byKey.delete(labelKey);
          byKey.set(hostKey, prevLabelEntry);
        }
        const prev = byKey.get(key);
        const mergedPlatform = choosePreferredPlatform(prev?.platform, item.platform);
        const mergedBaseUrl = item.baseUrl ?? prev?.baseUrl;
        const isHostLikeLabel = (lbl: string) => Boolean(hostKey && lbl.toLowerCase() === hostKey);
        const mergedLabel =
          prev && isHostLikeLabel(item.label) && !isHostLikeLabel(prev.label)
            ? prev.label
            : item.label || prev?.label || key;
        const isExcl = excludedKeys.has(labelKey) || (hostKey ? excludedKeys.has(hostKey) : false);
        let status: LeanWorkflowTargetStatus;
        if (isExcl || item.status === 'excluded') {
          status = 'excluded';
        } else if (item.status === 'probed') {
          status = 'probed';
        } else if (isIncoming && item.status === 'auth-required') {
          status = 'auth-required';
        } else if (prev?.status === 'probed') {
          status = 'probed';
        } else if (prev?.status === 'auth-required' && item.status === 'selected') {
          status = 'auth-required';
        } else {
          status = item.status;
        }
        byKey.set(
          key,
          Object.freeze({
            label: mergedLabel,
            ...(mergedPlatform ? { platform: mergedPlatform } : {}),
            ...(mergedBaseUrl ? { baseUrl: mergedBaseUrl } : {}),
            status
          })
        );
      };

      for (const item of existing) upsertOne(item, false);
      for (const item of incoming) upsertOne(item, true);
      return Object.freeze([...byKey.values()].slice(0, 16));
    };

    const normalizeLeanWorkflowRecord = (rec: Readonly<Record<string, unknown>>, fallbackUpdatedAt = new Date(0).toISOString()) => {
      const stage: LeanWorkflowStage = isValidLeanStage(rec.stage) ? rec.stage : 'S0_DISCOVER';
      const meta = LEAN_STAGE_META[stage];
      const rawParsedTargets: LeanWorkflowTarget[] = [];
      if (Array.isArray(rec.selectedTargets)) {
        for (const it of rec.selectedTargets) {
          const r = asRecord(it);
          const label = scrubLeanField(r?.label, 64);
          if (!label) continue;
          const platform = scrubLeanField(r?.platform, 64);
          const baseUrl = sanitizeLeanBaseUrl(r?.baseUrl);
          const st = normalizeLeanTargetStatus(r?.status);
          rawParsedTargets.push(Object.freeze({ label, ...(platform ? { platform } : {}), ...(baseUrl ? { baseUrl } : {}), status: st }));
        }
      }
      const excluded: string[] = [];
      const seenExcluded = new Set<string>();
      if (Array.isArray(rec.excludedTargets)) {
        for (const it of rec.excludedTargets) {
          const c = scrubLeanField(it, 64);
          if (!c || seenExcluded.has(c.toLowerCase())) continue;
          seenExcluded.add(c.toLowerCase());
          excluded.push(c);
          if (excluded.length >= 16) break;
        }
      }
      const targets = mergeLeanTargetsByOriginHost([], rawParsedTargets, excluded);
      const candidateManifestPath = scrubLeanField(rec.candidateManifestPath, 260);
      const dryRaw = asRecord(rec.lastDryRunSummary);
      const clampInt = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(100_000, Math.floor(v)) : 0);
      const lastDryRunSummary =
        dryRaw && typeof dryRaw.ok === 'boolean'
          ? Object.freeze({
              ok: dryRaw.ok,
              requirementCount: clampInt(dryRaw.requirementCount),
              taskCount: clampInt(dryRaw.taskCount),
              documentCount: clampInt(dryRaw.documentCount),
              checkedAt: scrubLeanField(dryRaw.checkedAt, 48) ?? fallbackUpdatedAt
            })
          : undefined;
      let nextChoices = leanDefaultChoices(stage);
      if (Array.isArray(rec.nextChoices) && rec.nextChoices.length >= 2) {
        const custom: Array<Readonly<{ id: string; label: string; prompt: string; recommended?: boolean }>> = [];
        for (const it of rec.nextChoices) {
          const cr = asRecord(it);
          const lbl = scrubLeanField(cr?.label, 36);
          const prm = scrubLeanField(cr?.prompt, 240);
          if (!lbl || !prm) continue;
          const id = scrubLeanField(cr?.id, 48)?.replace(/[^A-Za-z0-9._-]+/g, '-') || `choice-${custom.length + 1}`;
          custom.push(Object.freeze({ id, label: lbl, prompt: prm, ...(cr?.recommended === true ? { recommended: true } : {}) }));
          if (custom.length >= 4) break;
        }
        if (custom.length >= 2) {
          if (!custom.some(c => c.recommended === true)) custom[0] = Object.freeze({ ...custom[0]!, recommended: true });
          nextChoices = Object.freeze(custom);
        }
      }
      const history: Array<Readonly<{ stage: LeanWorkflowStage; note: string; at: string }>> = [];
      if (Array.isArray(rec.history)) {
        for (const it of rec.history) {
          const hr = asRecord(it);
          if (!hr || !isValidLeanStage(hr.stage)) continue;
          history.push(Object.freeze({
            stage: hr.stage,
            note: scrubLeanField(hr.note, 160) ?? hr.stage,
            at: scrubLeanField(hr.at, 48) ?? fallbackUpdatedAt
          }));
        }
      }
      const normalized = Object.freeze({
        schemaVersion: WORKSHOP_WORKFLOW_SCHEMA_VERSION,
        stage,
        stepNumber: meta.stepNumber,
        totalSteps: 6 as const,
        stageLabel: meta.stageLabel,
        updatedAt: scrubLeanField(rec.updatedAt, 48) ?? fallbackUpdatedAt,
        ...(rec.rewound === true ? { rewound: true } : {}),
        selectedTargets: Object.freeze(targets),
        excludedTargets: Object.freeze(excluded),
        ...(candidateManifestPath && !findForbiddenSecretPath(candidateManifestPath) ? { candidateManifestPath } : {}),
        ...(lastDryRunSummary ? { lastDryRunSummary } : {}),
        nextChoices,
        history: Object.freeze(history.slice(-MAX_WORKFLOW_HISTORY_ENTRIES))
      });
      return findForbiddenSecretPath(normalized) ? undefined : normalized;
    };

    const resolveLeanWorkflowPaths = (canonicalRoot: string, forWrite: boolean) => {
      if (!canonicalRoot || !isAbsolute(canonicalRoot) || hasRawParentTraversal(canonicalRoot)) {
        if (forWrite) throw new Error('Invalid workshop workspace path');
        return undefined;
      }
      const dotDir = pathOps.resolve(canonicalRoot, WORKSHOP_WORKFLOW_DIR);
      if (!isCanonicalPathContained(canonicalRoot, dotDir, pathOps.sep)) {
        if (forWrite) throw new Error('Workflow directory escapes workspace');
        return undefined;
      }
      if (fsOps.existsSync(dotDir)) {
        const dst = fsOps.lstatSync(dotDir);
        if (dst.isSymbolicLink() || !dst.isDirectory()) {
          if (forWrite) throw new Error('Refusing symlinked .worknerve directory');
          return undefined;
        }
      }
      const workflowFile = pathOps.resolve(dotDir, WORKSHOP_WORKFLOW_FILE);
      if (!isCanonicalPathContained(dotDir, workflowFile, pathOps.sep)) {
        if (forWrite) throw new Error('Workflow file escapes .worknerve');
        return undefined;
      }
      if (fsOps.existsSync(workflowFile)) {
        const fst = fsOps.lstatSync(workflowFile);
        if (fst.isSymbolicLink() || !fst.isFile()) {
          if (forWrite) throw new Error('Refusing symlinked workflow.json');
          return undefined;
        }
        if (!forWrite && fst.size > MAX_WORKFLOW_JSON_BYTES) return undefined;
      }
      return Object.freeze({ dotDir, workflowFile });
    };

    const readLeanWorkflowState = (canonicalCwd: string) => {
      if (!fsOps.existsSync(canonicalCwd)) return undefined;
      try {
        const paths = resolveLeanWorkflowPaths(canonicalCwd, false);
        if (!paths || !fsOps.existsSync(paths.workflowFile)) return undefined;
        const rawText = fsOps.readFileSync(paths.workflowFile, 'utf8');
        if (Buffer.byteLength(rawText, 'utf8') > MAX_WORKFLOW_JSON_BYTES) return undefined;
        const parsed = asRecord(JSON.parse(scrubSecretText(rawText)));
        if (!parsed || (parsed.schemaVersion !== undefined && parsed.schemaVersion !== WORKSHOP_WORKFLOW_SCHEMA_VERSION)) {
          return undefined;
        }
        return normalizeLeanWorkflowRecord(parsed);
      } catch {
        return undefined;
      }
    };

    const writeLeanWorkflowState = (canonicalCwd: string, rec: Readonly<Record<string, unknown>>) => {
      const paths = resolveLeanWorkflowPaths(canonicalCwd, true)!;
      const normalized = normalizeLeanWorkflowRecord(rec, nowIso());
      if (!normalized) throw new Error('Refusing to persist workflow state failing zero-secret validation');
      const serialized = scrubSecretText(JSON.stringify(normalized, null, 2) + '\n');
      if (Buffer.byteLength(serialized, 'utf8') > MAX_WORKFLOW_JSON_BYTES) {
        throw new Error(`Workflow state exceeds ${MAX_WORKFLOW_JSON_BYTES} byte limit`);
      }
      if (findForbiddenSecretPath(JSON.parse(serialized))) {
        throw new Error('Refusing to write workflow.json containing secret pattern');
      }
      mkdirSync(paths.dotDir, { recursive: true });
      if (fsOps.lstatSync(paths.dotDir).isSymbolicLink()) throw new Error('Refusing symlinked .worknerve directory');
      if (fsOps.existsSync(paths.workflowFile) && fsOps.lstatSync(paths.workflowFile).isSymbolicLink()) {
        throw new Error('Refusing symlinked workflow.json');
      }
      writeFileSync(paths.workflowFile, serialized, 'utf8');
      return normalized;
    };

    const reconcileLeanWorkflowState = (
      persisted: ReturnType<typeof normalizeLeanWorkflowRecord> | undefined,
      facts: Readonly<{ installed: boolean; hasManifestOnDisk: boolean; hasSyncedBusinessData: boolean; pendingLoginCount: number }>
    ) => {
      const persistedStage: LeanWorkflowStage = persisted?.stage ?? 'S0_DISCOVER';
      const explicitlyRewound = persisted?.rewound === true;
      let effectiveStage: LeanWorkflowStage = persistedStage;
      if (facts.installed && facts.hasSyncedBusinessData) {
        if (!explicitlyRewound) effectiveStage = 'COMPLETED';
      } else if (facts.installed && !facts.hasSyncedBusinessData) {
        if (!explicitlyRewound) effectiveStage = 'S5_MEMBER_VERIFY';
      } else {
        if (persistedStage === 'S5_MEMBER_VERIFY' || persistedStage === 'COMPLETED') {
          effectiveStage = persisted?.lastDryRunSummary
            ? 'S3_DRY_RUN'
            : facts.hasManifestOnDisk || Boolean(persisted?.candidateManifestPath)
              ? 'S2_AUTHOR'
              : 'S0_DISCOVER';
        } else if (persistedStage === 'S0_DISCOVER' && facts.hasManifestOnDisk && !explicitlyRewound) {
          effectiveStage = persisted?.lastDryRunSummary ? 'S3_DRY_RUN' : 'S2_AUTHOR';
        }
      }
      const meta = LEAN_STAGE_META[effectiveStage];
      const selectedTargets = persisted?.selectedTargets ?? Object.freeze([]);
      const excludedTargets = persisted?.excludedTargets ?? Object.freeze([]);
      const history = persisted?.history ?? Object.freeze([]);
      const nextChoices = persisted && effectiveStage === persistedStage ? persisted.nextChoices : leanDefaultChoices(effectiveStage);
      const hasProgress =
        effectiveStage !== 'S0_DISCOVER' ||
        selectedTargets.length > 0 ||
        excludedTargets.length > 0 ||
        Boolean(persisted?.candidateManifestPath) ||
        Boolean(persisted?.lastDryRunSummary) ||
        history.length > 0 ||
        facts.hasManifestOnDisk;
      const steps =
        effectiveStage === 'COMPLETED'
          ? Object.freeze(LEAN_ACTIVE_STEPS.map(s => Object.freeze({ ...s, status: 'done' as const })))
          : Object.freeze(
              LEAN_ACTIVE_STEPS.map(s =>
                Object.freeze({
                  ...s,
                  status: s.stepNumber < meta.stepNumber ? ('done' as const) : s.stepNumber === meta.stepNumber ? ('current' as const) : ('pending' as const)
                })
              )
            );
      return Object.freeze({
        schemaVersion: WORKSHOP_WORKFLOW_SCHEMA_VERSION,
        stage: effectiveStage,
        persistedStage,
        stepNumber: meta.stepNumber,
        totalSteps: 6 as const,
        stageLabel: meta.stageLabel,
        hasProgress,
        updatedAt: persisted?.updatedAt ?? new Date(0).toISOString(),
        ...(explicitlyRewound ? { rewound: true } : {}),
        selectedTargets,
        excludedTargets,
        ...(persisted?.candidateManifestPath ? { candidateManifestPath: persisted.candidateManifestPath } : {}),
        ...(persisted?.lastDryRunSummary ? { lastDryRunSummary: persisted.lastDryRunSummary } : {}),
        nextChoices,
        history,
        steps,
        facts: Object.freeze({
          installed: facts.installed,
          hasManifestOnDisk: facts.hasManifestOnDisk,
          hasSyncedBusinessData: facts.hasSyncedBusinessData,
          pendingLoginCount: facts.pendingLoginCount
        })
      });
    };

    const cookieKey = (subject: string, host: string) => `${subject}::${host.toLowerCase()}`;
    const clearSubjectCookies = (subject: string) => {
      const pfx = `${subject}::`;
      for (const k of [...capturedCookiesByHost.keys()]) if (k.startsWith(pfx)) capturedCookiesByHost.delete(k);
    };
    const bumpDataEpoch = (subject?: string) => {
      dataEpoch += 1;
      if (subject) cachedWorkspaceBySubject.delete(subject); else cachedWorkspaceBySubject.clear();
    };
    const notifyBridge = (event: EnterpriseBridgeEvent) => {
      if (event.kind === 'data-changed' || event.kind === 'layers-changed' || event.kind === 'granted' || event.kind === 'revoked' || event.kind === 'subject-switched' || event.kind === 'viewer-identity-changed' || event.kind === 'seen') {
        bumpDataEpoch(event.kind === 'subject-switched' ? undefined : event.subject);
      }
      for (const listener of [...bridgeListeners]) { try { listener(event); } catch (e) { void e; } }
    };
    const getActiveGrant = (subject: string): SubjectGrantInfo | undefined => {
      const g = foundation.getGrant(subject);
      return g && g.active ? g : undefined;
    };
    const isExplicitlyRevoked = (subject = activeSubject): boolean => {
      if (closed) return true;
      const g = foundation.getGrant(subject);
      return Boolean(g && !g.active);
    };
    const createScopedAbortController = () => {
      const controller = new AbortController();
      activeControllers.add(controller);
      return { controller, release: () => { activeControllers.delete(controller); } };
    };
    const resolvePendingCredentialPrompt = (
      requestId: string | undefined,
      sourceInstanceId: string,
      outcome: Readonly<{ ok: boolean; cancelled?: boolean; reason?: string }>
    ): boolean => {
      const cleanReqId = typeof requestId === 'string' && requestId.trim().length > 0 ? requestId.trim() : undefined;
      const cleanSource = typeof sourceInstanceId === 'string' ? sourceInstanceId.trim() : '';
      const normSourceKey = cleanSource ? normalizeSourceOriginKey(cleanSource) : undefined;
      let matchedId = cleanReqId && pendingCredentialPrompts.has(cleanReqId) ? cleanReqId : undefined;
      if (!matchedId && cleanReqId) {
        for (const [id, entry] of pendingCredentialPrompts.entries()) {
          if (entry.prompt.promptId === cleanReqId || entry.prompt.requestId === cleanReqId) {
            matchedId = id;
            break;
          }
        }
      }
      if (!matchedId && cleanSource) {
        const cleanSourceLower = cleanSource.toLowerCase();
        for (const [id, entry] of pendingCredentialPrompts.entries()) {
          const entryOrigin = entry.prompt.originHost?.toLowerCase();
          if (
            entry.prompt.sourceInstanceId === cleanSource ||
            entry.prompt.sourceInstanceId.toLowerCase() === cleanSourceLower ||
            (entryOrigin && (entryOrigin === cleanSourceLower || (normSourceKey && entryOrigin === normSourceKey.toLowerCase())))
          ) {
            matchedId = id;
            break;
          }
        }
      }
      if (!matchedId || !pendingCredentialPrompts.has(matchedId)) return false;
      const entry = pendingCredentialPrompts.get(matchedId)!;
      pendingCredentialPrompts.delete(matchedId);
      clearTimeout(entry.timer);
      notifyBridge(Object.freeze({ kind: 'credential-resolved', subject: activeSubject, requestId: matchedId }));
      try {
        entry.resolve(Object.freeze({ ...outcome }));
      } catch (e) {
        void e;
      }
      return true;
    };

    const normalizeCandidateHost = (raw: string | undefined): string | undefined => normalizeSourceOriginKey(raw);

    const extractHostAndSubpath = (normalizedKey: string): Readonly<{ bareHost: string; path: string }> | undefined => {
      try {
        const parsed = /^https?:\/\//i.test(normalizedKey)
          ? new URL(normalizedKey)
          : new URL(`https://${normalizedKey}`);
        const bareHost = parsed.host.toLowerCase().replace(/:(?:80|443)$/, '');
        const cleanPath = parsed.pathname.replace(/\/{2,}/g, '/').replace(/\/+$/, '');
        return Object.freeze({ bareHost, path: cleanPath === '/' ? '' : cleanPath });
      } catch {
        return undefined;
      }
    };

    const clearSubjectCandidateProbeCredentials = (subject: string) => {
      candidateProbeCredentials.delete(subject);
      const subjStageB = stageBAuthHeadersBySubject.get(subject);
      if (subjStageB) {
        for (const sourceId of subjStageB.keys()) {
          delete stageBExtraHeadersBySource[sourceId];
        }
        stageBAuthHeadersBySubject.delete(subject);
      }
    };

    const recordCapturedLocalCookie = (subject: string, host: string, c: AuthBCapturedHostCookies) => {
      if (closed || !c?.cookieHeader || !c.cookieHeader.trim()) return;
      capturedCookiesByHost.set(cookieKey(subject, host), c);
      const normHost = normalizeCandidateHost(host);
      if (!normHost) return;
      let subjMap = candidateProbeCredentials.get(subject);
      if (!subjMap) {
        subjMap = new Map<string, CandidateProbeCredentialEntry>();
        candidateProbeCredentials.set(subject, subjMap);
      }
      subjMap.set(
        normHost,
        Object.freeze({
          originHost: normHost,
          platformHint: 'portal',
          authMode: 'browser-session',
          secretValue: c.cookieHeader.trim(),
          ...(c.expiresAt ? { expiresAt: c.expiresAt } : {}),
          updatedAt: nowIso()
        })
      );
    };

    const clearCapturedLocalCookie = (subject: string, host: string) => {
      capturedCookiesByHost.delete(cookieKey(subject, host));
      const normHost = normalizeCandidateHost(host);
      if (!normHost) return;
      const subjMap = candidateProbeCredentials.get(subject);
      if (subjMap?.get(normHost)?.authMode === 'browser-session') {
        subjMap.delete(normHost);
      }
    };

    const isCachedCookieExpired = (c: AuthBCapturedHostCookies): boolean => {
      if (!c.expiresAt) return false;
      const expMs = Date.parse(c.expiresAt);
      return Number.isFinite(expMs) && expMs <= clock();
    };

    const readValidCachedCookie = (subject: string, host: string): AuthBCapturedHostCookies | undefined => {
      if (closed || isExplicitlyRevoked(subject)) return undefined;
      const cleanHost = host.trim().toLowerCase();
      if (!cleanHost) return undefined;
      const directKey = cookieKey(subject, cleanHost);
      const direct = capturedCookiesByHost.get(directKey);
      if (direct) {
        if (!isCachedCookieExpired(direct)) return direct;
        capturedCookiesByHost.delete(directKey);
        return undefined;
      }
      const normHost = normalizeCandidateHost(cleanHost);
      if (normHost && normHost !== cleanHost) {
        const normKey = cookieKey(subject, normHost);
        const byNorm = capturedCookiesByHost.get(normKey);
        if (byNorm) {
          if (!isCachedCookieExpired(byNorm)) return byNorm;
          capturedCookiesByHost.delete(normKey);
        }
      }
      return undefined;
    };

    const getCapturedLocalCookie = (subject: string, host: string): AuthBCapturedHostCookies | undefined => {
      const cached = readValidCachedCookie(subject, host);
      if (cached) return cached;
      const cand = findCandidateProbeCredential(subject, host);
      if (cand?.authMode === 'browser-session' && cand.secretValue?.trim()) {
        return Object.freeze({
          cookieHeader: cand.secretValue.trim(),
          expiresAt: cand.expiresAt ?? new Date(clock() + 8 * 3600 * 1000).toISOString()
        });
      }
      return undefined;
    };

    const hasCapturedLocalCookie = (subject: string, host: string): boolean => {
      return Boolean(getCapturedLocalCookie(subject, host));
    };

    const supersedePendingApprovals = (subject = activeSubject, reason = 'superseded'): number => {
      if (pendingApprovalRequests.size === 0) return 0;
      let count = 0;
      for (const [approvalId, entry] of [...pendingApprovalRequests.entries()]) {
        pendingApprovalRequests.delete(approvalId);
        clearTimeout(entry.timer);
        notifyBridge(Object.freeze({ kind: 'approval-resolved', subject, approvalId, approved: false, decision: 'superseded' as const }));
        try { entry.resolve({ ok: false, approved: false, reason }); } catch (e) { void e; }
        count += 1;
      }
      return count;
    };

    const isCandidateEntryExpired = (entry: CandidateProbeCredentialEntry): boolean => {
      if (!entry.expiresAt) return false;
      const expMs = Date.parse(entry.expiresAt);
      return Number.isFinite(expMs) && expMs <= clock();
    };

    const findCandidateProbeCredential = (subject: string, hostOrUrl: string): CandidateProbeCredentialEntry | undefined => {
      if (closed || isExplicitlyRevoked(subject)) return undefined;
      const normKey = normalizeCandidateHost(hostOrUrl);
      if (!normKey) return undefined;
      const subjMap = candidateProbeCredentials.get(subject);
      if (!subjMap || subjMap.size === 0) return undefined;
      const exact = subjMap.get(normKey);
      if (exact && !isCandidateEntryExpired(exact)) return exact;

      const queryParts = extractHostAndSubpath(normKey);
      if (!queryParts) return undefined;

      // 1) Scheme-agnostic exact host+subpath match or longest subpath prefix match on the same host
      //    (guarantees https://rd.corp/gitlab and https://rd.corp/jenkins NEVER collide — T1-02).
      let bestPrefixMatch: CandidateProbeCredentialEntry | undefined;
      let bestPrefixLen = -1;
      let bareHostFallback: CandidateProbeCredentialEntry | undefined;

      for (const [storedKey, entry] of subjMap.entries()) {
        if (isCandidateEntryExpired(entry)) continue;
        const storedParts = extractHostAndSubpath(storedKey);
        if (!storedParts || storedParts.bareHost !== queryParts.bareHost) continue;
        if (storedParts.path === queryParts.path) return entry;
        if (storedParts.path.length > 0) {
          const isPrefix =
            queryParts.path.length > storedParts.path.length &&
            queryParts.path.startsWith(`${storedParts.path}/`);
          if (isPrefix && storedParts.path.length > bestPrefixLen) {
            bestPrefixLen = storedParts.path.length;
            bestPrefixMatch = entry;
          }
        } else if (!bareHostFallback) {
          // Host-only fallback ONLY for stored entries with no subpath (backward compat).
          bareHostFallback = entry;
        }
      }
      return bestPrefixMatch ?? bareHostFallback;
    };

    const synthesizeCandidateSecretFromFields = (
      fields: Readonly<Record<string, string>>,
      explicitMode?: CandidateProbeAuthMode
    ): Readonly<{ secretValue: string; inferredMode?: CandidateProbeAuthMode }> => {
      const pick = (...names: readonly string[]): string | undefined => {
        const lowerTargets = new Set(names.map(n => n.toLowerCase()));
        for (const [k, v] of Object.entries(fields)) {
          if (lowerTargets.has(k.toLowerCase()) && v.trim().length > 0) return v.trim();
        }
        return undefined;
      };
      const entries = Object.entries(fields).filter(([, v]) => v.trim().length > 0);
      if (entries.length === 0) return Object.freeze({ secretValue: '' });

      const headerName = pick('headerName', 'header', 'headerKey');
      const headerValue = pick('headerValue', 'apiKey', 'keyValue');
      if (explicitMode === 'custom-header' || (headerName && headerValue)) {
        const hName = headerName || 'X-API-Key';
        const hVal = headerValue || entries[entries.length - 1]![1]!.trim();
        return Object.freeze({ secretValue: `${hName}: ${hVal}`, inferredMode: 'custom-header' });
      }

      const username = pick('username', 'user', 'account', 'login', 'domainUser', 'workNo', 'employeeId');
      const password = pick('password', 'passwd', 'pass', 'apiToken', 'pat');
      if (username && password) {
        return Object.freeze({
          secretValue: `${username}:${password}`,
          inferredMode: explicitMode ?? 'basic'
        });
      }

      const appId = pick('appKey', 'appId', 'clientId', 'accessKeyId');
      const appSecret = pick('appSecret', 'clientSecret', 'accessKeySecret', 'secretKey');
      if (appId && appSecret) {
        return Object.freeze({
          secretValue: `${appId}:${appSecret}`,
          inferredMode: explicitMode ?? 'multi-field'
        });
      }

      if (entries.length === 1) {
        return Object.freeze({ secretValue: entries[0]![1]!.trim() });
      }

      const primarySecret = pick('token', 'secret', 'password', 'apiKey', 'cookie', 'cookieHeader');
      if (primarySecret) {
        return Object.freeze({ secretValue: primarySecret, inferredMode: explicitMode ?? 'multi-field' });
      }
      return Object.freeze({ secretValue: JSON.stringify(fields), inferredMode: explicitMode ?? 'multi-field' });
    };

    const storeCandidateProbeCredential = (
      subject: string,
      input: Readonly<{
        promptId?: string;
        originHost: string;
        label?: string;
        platformHint?: string;
        authMode?: CandidateProbeAuthMode;
        secretValue?: string;
        fields?: Readonly<Record<string, string>>;
        expiresAt?: string;
      }>
    ):
      | Readonly<{ ok: true; originHost: string; authMode: CandidateProbeAuthMode; configured: true; configuredFields?: readonly string[] }>
      | Readonly<{ ok: false; status: number; error: Readonly<{ code: string; message: string }> }> => {
      if (closed) {
        return Object.freeze({ ok: false as const, status: 503, error: Object.freeze({ code: 'unavailable', message: 'Host closed' }) });
      }
      if (!getActiveGrant(subject)) {
        return Object.freeze({ ok: false as const, status: 403, error: Object.freeze({ code: 'revoked', message: 'Subject not authorized' }) });
      }
      const normHost = normalizeCandidateHost(input.originHost);
      let cleanFields: Record<string, string> | undefined;
      if (input.fields && typeof input.fields === 'object' && !Array.isArray(input.fields)) {
        const acc: Record<string, string> = {};
        for (const [k, v] of Object.entries(input.fields)) {
          const cleanKey = k.trim().slice(0, 64);
          if (!cleanKey || typeof v !== 'string') continue;
          const cleanVal = v.trim().slice(0, 16_384);
          if (cleanVal.length > 0) acc[cleanKey] = cleanVal;
          if (Object.keys(acc).length >= 16) break;
        }
        if (Object.keys(acc).length > 0) cleanFields = acc;
      }
      const explicitSecret = typeof input.secretValue === 'string' ? input.secretValue.trim() : '';
      const synthesized = !explicitSecret && cleanFields
        ? synthesizeCandidateSecretFromFields(cleanFields, input.authMode)
        : undefined;
      const secretValue = explicitSecret || synthesized?.secretValue || '';
      if (!normHost || !secretValue) {
        return Object.freeze({
          ok: false as const,
          status: 400,
          error: Object.freeze({ code: 'invalid-data', message: 'Valid originHost and non-empty secretValue (or fields) are required' })
        });
      }
      const requestedMode = input.authMode ?? synthesized?.inferredMode;
      const authMode: CandidateProbeAuthMode =
        requestedMode === 'basic' ||
        requestedMode === 'bearer' ||
        requestedMode === 'browser-session' ||
        requestedMode === 'custom-header' ||
        requestedMode === 'username-password' ||
        requestedMode === 'multi-field'
          ? requestedMode
          : 'token';
      const platformHint = scrubLeanField(input.platformHint, 48) ?? 'unknown';
      const cleanExpiresAt =
        input.expiresAt && Number.isFinite(Date.parse(input.expiresAt))
          ? input.expiresAt
          : authMode === 'browser-session'
            ? new Date(clock() + 8 * 3600 * 1000).toISOString()
            : undefined;
      let subjMap = candidateProbeCredentials.get(subject);
      if (!subjMap) {
        subjMap = new Map<string, CandidateProbeCredentialEntry>();
        candidateProbeCredentials.set(subject, subjMap);
      }
      subjMap.set(
        normHost,
        Object.freeze({
          originHost: normHost,
          platformHint,
          authMode,
          secretValue,
          ...(cleanFields ? { fields: Object.freeze(cleanFields) } : {}),
          ...(cleanExpiresAt ? { expiresAt: cleanExpiresAt } : {}),
          updatedAt: nowIso()
        })
      );
      if (authMode === 'browser-session') {
        capturedCookiesByHost.set(
          cookieKey(subject, normHost),
          Object.freeze({
            cookieHeader: secretValue,
            expiresAt: cleanExpiresAt ?? new Date(clock() + 8 * 3600 * 1000).toISOString()
          })
        );
      }
      const sourceId = `candidate:${normHost}`;
      let resolved = resolvePendingCredentialPrompt(input.promptId, sourceId, { ok: true });
      if (!resolved) {
        const normHostLower = normHost.toLowerCase();
        for (const [id, entry] of [...pendingCredentialPrompts.entries()]) {
          if (entry.prompt.originHost?.toLowerCase() === normHostLower) {
            resolved = resolvePendingCredentialPrompt(id, entry.prompt.sourceInstanceId, { ok: true });
            break;
          }
        }
      }
      if (!resolved && input.promptId) {
        notifyBridge(Object.freeze({ kind: 'credential-resolved', subject, requestId: input.promptId }));
      }
      const configuredFields = cleanFields ? Object.freeze(Object.keys(cleanFields)) : undefined;
      return Object.freeze({
        ok: true as const,
        originHost: normHost,
        authMode,
        configured: true as const,
        ...(configuredFields ? { configuredFields } : {})
      });
    };

    const sanitizePromptFields = (rawFields: readonly CredentialPromptField[] | undefined): readonly CredentialPromptField[] | undefined => {
      if (!Array.isArray(rawFields) || rawFields.length === 0) return undefined;
      const out: CredentialPromptField[] = [];
      const seenKeys = new Set<string>();
      for (const item of rawFields) {
        if (!item || typeof item !== 'object') continue;
        const rawKey = typeof item.key === 'string' ? item.key.trim().replace(/[^A-Za-z0-9._-]+/g, '') : '';
        const cleanLabel = scrubLeanField(item.label, 48);
        if (!rawKey || !cleanLabel || seenKeys.has(rawKey.toLowerCase())) continue;
        seenKeys.add(rawKey.toLowerCase());
        const kind: CredentialPromptField['kind'] =
          item.kind === 'text' || item.kind === 'secret' || item.kind === 'url' ? item.kind : undefined;
        const placeholder = scrubLeanField(item.placeholder, 120);
        const rawDefault = typeof item.defaultValue === 'string' ? item.defaultValue.trim() : '';
        // Never allow secret pre-fills in defaultValue (Zero-Echo safety)
        const safeDefault =
          rawDefault &&
          kind !== 'secret' &&
          !/password|passwd|pwd|secret|token|cookie|pat|apikey|api[_-]?key|credential|headervalue/i.test(rawKey) &&
          !/密码|密钥|口令|凭据/i.test(cleanLabel) &&
          scrubSecretText(rawDefault) === rawDefault
            ? scrubLeanField(rawDefault, 160)
            : undefined;
        out.push(
          Object.freeze({
            key: rawKey.slice(0, 48),
            label: cleanLabel,
            ...(kind ? { kind } : {}),
            ...(placeholder ? { placeholder } : {}),
            ...(typeof item.required === 'boolean' ? { required: item.required } : {}),
            ...(safeDefault ? { defaultValue: safeDefault } : {})
          })
        );
        if (out.length >= 8) break;
      }
      return out.length > 0 ? Object.freeze(out) : undefined;
    };

    const emitCandidateCredentialPrompt = (
      input: Readonly<{
        promptId?: string;
        originHost: string;
        label?: string;
        authMode?: CandidateProbeAuthMode;
        platformHint?: string;
        placeholder?: string;
        reason?: string;
        fields?: readonly CredentialPromptField[];
        allowBrowserFallback?: boolean;
        browserLoginUrl?: string;
      }>
    ): Readonly<{
      promptId: string;
      originHost: string;
      waitForResolution: () => Promise<Readonly<{ ok: boolean; cancelled?: boolean; reason?: string }>>;
    }> => {
      const normHost = normalizeCandidateHost(input.originHost) ?? input.originHost.trim().toLowerCase();
      const promptId = input.promptId?.trim() || `cand-cred-${globalThis.crypto.randomUUID()}`;
      const authMode: CandidateProbeAuthMode =
        input.authMode === 'basic' ||
        input.authMode === 'bearer' ||
        input.authMode === 'browser-session' ||
        input.authMode === 'custom-header' ||
        input.authMode === 'username-password' ||
        input.authMode === 'multi-field'
          ? input.authMode
          : 'token';
      const platformHint = scrubLeanField(input.platformHint, 48) ?? 'unknown';
      const cleanFields = sanitizePromptFields(input.fields);
      const cleanBrowserLoginUrl = sanitizeLeanBaseUrl(input.browserLoginUrl);
      const sourceInstanceId = `candidate:${normHost}`;
      for (const [id, entry] of [...pendingCredentialPrompts.entries()]) {
        if (entry.prompt.isCandidateProbe && entry.prompt.originHost?.toLowerCase() === normHost) {
          resolvePendingCredentialPrompt(id, entry.prompt.sourceInstanceId, { ok: false, cancelled: true, reason: 'replaced' });
        }
      }
      const prompt: CredentialPromptPayload = Object.freeze({
        requestId: promptId,
        promptId,
        sourceInstanceId,
        label: scrubLeanField(input.label, 80) ?? normHost,
        pluginId: platformHint !== 'unknown' ? `public.${platformHint}` : 'candidate.probe',
        authMode,
        authChannel: authMode === 'browser-session' ? 'Auth-B' : 'Auth-A',
        allowedHosts: Object.freeze([normHost]),
        ...(scrubLeanField(input.reason, 200) ? { reason: scrubLeanField(input.reason, 200) } : {}),
        isCandidateProbe: true,
        originHost: normHost,
        platformHint,
        ...(scrubLeanField(input.placeholder, 120) ? { placeholder: scrubLeanField(input.placeholder, 120) } : {}),
        ...(cleanFields ? { fields: cleanFields } : {}),
        ...(input.allowBrowserFallback === true ? { allowBrowserFallback: true } : {}),
        ...(cleanBrowserLoginUrl ? { browserLoginUrl: cleanBrowserLoginUrl } : {})
      });
      const timer = setTimeout(() => {
        resolvePendingCredentialPrompt(promptId, sourceInstanceId, {
          ok: false,
          cancelled: true,
          reason: 'timed-out-waiting-for-user-input'
        });
      }, 300_000);
      if (typeof timer.unref === 'function') timer.unref();
      let settled = false;
      let resolveCompletion!: (r: Readonly<{ ok: boolean; cancelled?: boolean; reason?: string }>) => void;
      const completion = new Promise<Readonly<{ ok: boolean; cancelled?: boolean; reason?: string }>>(res => {
        resolveCompletion = res;
      });
      const resolveOnce = (outcome: Readonly<{ ok: boolean; cancelled?: boolean; reason?: string }>) => {
        if (settled) return;
        settled = true;
        resolveCompletion(Object.freeze({ ...outcome }));
      };
      pendingCredentialPrompts.set(promptId, { subject: activeSubject, prompt, resolve: resolveOnce, timer });
      notifyBridge(Object.freeze({ kind: 'credential-request', subject: activeSubject, prompt }));
      return Object.freeze({ promptId, originHost: normHost, waitForResolution: () => completion });
    };

    const extractStageBCredentialFromCandidate = (
      matched: CandidateProbeCredentialEntry
    ): Readonly<{ secret: string; extraHeaders?: Readonly<Record<string, string>> }> => {
      const extraHeaders: Record<string, string> = {};
      const pickField = (...names: readonly string[]): string | undefined => {
        if (!matched.fields) return undefined;
        const lowerSet = new Set(names.map(n => n.toLowerCase()));
        for (const [k, v] of Object.entries(matched.fields)) {
          if (lowerSet.has(k.toLowerCase()) && v.trim().length > 0) return v.trim();
        }
        return undefined;
      };

      if (matched.fields) {
        for (const [k, v] of Object.entries(matched.fields)) {
          const cleanKey = k.trim();
          const cleanVal = v.trim();
          if (/^x-[A-Za-z0-9-]+$/i.test(cleanKey) && cleanVal.length > 0) {
            extraHeaders[cleanKey] = cleanVal;
          }
        }
      }

      if (matched.authMode === 'custom-header') {
        let headerName = pickField('headerName', 'header', 'headerKey');
        let headerValue = pickField('headerValue', 'apiKey', 'keyValue');
        if ((!headerName || !headerValue) && matched.secretValue.includes(':')) {
          const colon = matched.secretValue.indexOf(':');
          const parsedName = matched.secretValue.slice(0, colon).trim();
          const parsedVal = matched.secretValue.slice(colon + 1).trim();
          if (!headerName && /^[A-Za-z0-9-]+$/.test(parsedName)) headerName = parsedName;
          if (!headerValue && parsedVal) headerValue = parsedVal;
        }
        if (headerName && headerValue && /^[A-Za-z0-9-]+$/.test(headerName)) {
          extraHeaders[headerName] = headerValue;
        }
        const cleanSecret = headerValue || matched.secretValue;
        return Object.freeze({
          secret: cleanSecret,
          ...(Object.keys(extraHeaders).length > 0 ? { extraHeaders: Object.freeze(extraHeaders) } : {})
        });
      }

      if (matched.authMode === 'multi-field' && matched.fields) {
        const headerName = pickField('headerName', 'header', 'headerKey');
        const headerValue = pickField('headerValue', 'keyValue');
        if (headerName && headerValue && /^[A-Za-z0-9-]+$/.test(headerName)) {
          extraHeaders[headerName] = headerValue;
        }
        const username = pickField('username', 'user', 'account', 'login', 'domainUser', 'workNo', 'employeeId');
        const password = pickField('password', 'passwd', 'pass', 'apiToken', 'pat');
        const appId = pickField('appKey', 'appId', 'clientId', 'accessKeyId');
        const appSecret = pickField('appSecret', 'clientSecret', 'accessKeySecret', 'secretKey');
        const primaryToken = pickField('token', 'secret', 'apiKey', 'headerValue', 'keyValue');
        // Preserve structured non-primary header/tenant fields cleanly without cramming raw JSON into Bearer token (T1-04).
        for (const [k, v] of Object.entries(matched.fields)) {
          const cleanKey = k.trim();
          const cleanVal = v.trim();
          if (!cleanKey || !cleanVal) continue;
          const lower = cleanKey.toLowerCase();
          if (
            lower === 'tenant' || lower === 'tenantid' || lower === 'orgid' ||
            lower === 'workspaceid' || lower === 'region' || lower === 'appid' || lower === 'appkey'
          ) {
            const headerKey = `X-WorkNerve-Auth-${cleanKey.replace(/[^A-Za-z0-9-]/g, '-')}`;
            if (!extraHeaders[headerKey]) extraHeaders[headerKey] = cleanVal;
          }
        }
        const cleanSecret =
          (username && password ? `${username}:${password}` : undefined) ??
          (appId && appSecret ? `${appId}:${appSecret}` : undefined) ??
          primaryToken ??
          Object.values(matched.fields).find(v => v.trim().length > 0)?.trim() ??
          matched.secretValue;
        return Object.freeze({
          secret: cleanSecret,
          ...(Object.keys(extraHeaders).length > 0 ? { extraHeaders: Object.freeze(extraHeaders) } : {})
        });
      }

      return Object.freeze({
        secret: matched.secretValue,
        ...(Object.keys(extraHeaders).length > 0 ? { extraHeaders: Object.freeze(extraHeaders) } : {})
      });
    };

    const seedCandidateProbeCredentialsForManifest = (manifest: TrustedAssetPackageManifest, subject = activeSubject): number => {
      if (closed || isExplicitlyRevoked(subject)) return 0;
      let seeded = 0;
      for (const inst of manifest.topology) {
        if (inst.authMode === 'public') continue;
        if (!Array.isArray(inst.allowedHosts) || inst.allowedHosts.length === 0) continue;
        const targetBase = deriveBaseUrlFromTopology(inst);
        if (!targetBase) continue;
        let targetHost: string;
        try {
          targetHost = new URL(targetBase).host.trim().toLowerCase();
        } catch {
          continue;
        }
        if (!targetHost) continue;
        const allowedLower = new Set(inst.allowedHosts.map(h => h.toLowerCase()));
        if (!allowedLower.has(targetHost)) continue;
        const targetBareHost = targetHost.replace(/:(?:80|443)$/, '');
        const allAllowedMatchTarget = inst.allowedHosts.every(rawHost => {
          if (typeof rawHost !== 'string' || /^https?:\/\//i.test(rawHost.trim())) return false;
          const norm = normalizeCandidateHost(rawHost);
          const parts = norm ? extractHostAndSubpath(norm) : undefined;
          return Boolean(parts && parts.bareHost === targetBareHost);
        });
        if (!allAllowedMatchTarget) continue;

        // T1-02: Look up by full targetBase (preserving subpath such as /gitlab vs /jenkins)
        const matched = findCandidateProbeCredential(subject, targetBase);

        if (inst.authMode === 'browser-session') {
          let cookieHeader = matched?.authMode === 'browser-session' ? matched.secretValue : undefined;
          let expiresAt = matched?.authMode === 'browser-session' ? matched.expiresAt : undefined;
          if (!cookieHeader) {
            const cached = readValidCachedCookie(subject, targetHost);
            if (cached?.cookieHeader) {
              cookieHeader = cached.cookieHeader;
              expiresAt = cached.expiresAt;
            }
          }
          if (!cookieHeader) continue;
          foundation.setCredential(subject, inst.sourceInstanceId, {
            mode: 'browser-session',
            cookieHeader,
            expiresAt: expiresAt ?? new Date(clock() + 8 * 3600 * 1000).toISOString()
          });
          syncRunner?.clearSourceSyncBackoff(subject, inst.sourceInstanceId);
          seeded += 1;
          continue;
        }

        if (!matched || matched.authMode === 'browser-session') continue;
        // T1-04: Preserve custom-header / multi-field auth payloads without cramming JSON into Bearer token
        const extracted = extractStageBCredentialFromCandidate(matched);
        foundation.setCredential(subject, inst.sourceInstanceId, { mode: 'token', secret: extracted.secret });
        if (extracted.extraHeaders && Object.keys(extracted.extraHeaders).length > 0) {
          let subjHeaders = stageBAuthHeadersBySubject.get(subject);
          if (!subjHeaders) {
            subjHeaders = new Map();
            stageBAuthHeadersBySubject.set(subject, subjHeaders);
          }
          subjHeaders.set(inst.sourceInstanceId, extracted.extraHeaders);
          stageBExtraHeadersBySource[inst.sourceInstanceId] = { ...extracted.extraHeaders };
        }
        syncRunner?.clearSourceSyncBackoff(subject, inst.sourceInstanceId);
        seeded += 1;
      }
      return seeded;
    };

    const workshopMetrics = { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, reasoningTokens: 0, totalTokens: 0, llmSteps: 0, turnsCompleted: 0, toolCalls: [] as Array<Readonly<{ tool: string; ok: boolean; durationMs: number; summary?: string }>>, producedArtifacts: [] as Array<Readonly<{ packageId: string; packageVersion: string; digest: string; manifestPath: string; producedAt: string }>> };
    const recordToolMetric = (tool: string, startedAt: number, ok: boolean, summary?: string) => { workshopMetrics.toolCalls.push(Object.freeze({ tool, ok, durationMs: Math.max(0, Date.now() - startedAt), ...(summary ? { summary } : {}) })); };
    const snapshotMetrics = () => Object.freeze({ ...workshopMetrics, toolCallCount: workshopMetrics.toolCalls.length, toolCalls: Object.freeze([...workshopMetrics.toolCalls]), producedArtifacts: Object.freeze([...workshopMetrics.producedArtifacts]), capturedCookiePaths: Object.freeze({}) });
    if (typeof ctx.on === 'function') {
      ctx.on('session/event', (_s: any, ev: any) => {
        const data = asRecord(ev?.data);
        if (!data) return;
        if (ev.type === 'step/start') workshopMetrics.llmSteps += 1;
        else if (ev.type === 'turn/end') workshopMetrics.turnsCompleted += 1;
        else if (ev.type === 'assistant/message') {
          const u = asRecord(data.usage) ?? asRecord(asRecord(data.message)?.usage);
          if (!u) return;
          const inp = Number(u.inputTokens ?? u.promptTokens ?? u.input ?? 0) || 0, out = Number(u.outputTokens ?? u.completionTokens ?? u.output ?? 0) || 0, tot = Number(u.totalTokens ?? u.total ?? inp + out) || 0;
          if (inp > 0 || out > 0 || tot > 0) { workshopMetrics.inputTokens += inp; workshopMetrics.cachedInputTokens += Number(u.cachedInputTokens ?? u.cacheReadTokens ?? 0) || 0; workshopMetrics.outputTokens += out; workshopMetrics.reasoningTokens += Number(u.reasoningTokens ?? 0) || 0; workshopMetrics.totalTokens += tot; }
        }
      });
    }

    let syncRunner!: ReturnType<typeof createEnterpriseSyncRunner>;
    const lifecycle = createEnterpriseAssetLifecycle({
      foundation, businessContext, basePlugins: deps.plugins, compiledEndpoints, liveEndpoints,
      topologyBySource, bindingsByInstance, adaptersRootDir, artifactOutputDir, browserProfilesRootDir,
      dataRootDir, nodeExecutablePath: deps.nodeExecutablePath, fsOps, pathOps, nowIso,
      getDefaultSubject: () => activeSubject, getActiveGrant,
      ensureSubjectGranted: targetSubject => {
        if (isExplicitlyRevoked(targetSubject)) {
          return Object.freeze({ ok: false as const, message: `Subject ${targetSubject} is explicitly revoked` });
        }
        if (!getActiveGrant(targetSubject)) {
          foundation.grant(targetSubject);
          activeSubject = targetSubject;
          knownSubjects.add(targetSubject);
          notifyBridge(Object.freeze({ kind: 'granted', subject: targetSubject }));
        }
        return Object.freeze({ ok: true as const });
      },
      getExpiredAuthSources: () => new Set(syncRunner ? syncRunner.snapshotSyncSchedule().expiredAuthSources : []),
      getWorkshopExtension: () => activeWorkshopExtension,
      createScopedAbortController,
      readCachedCookie: (s, h) => readValidCachedCookie(s, h),
      readCandidateProbeCredential: (s, h) => findCandidateProbeCredential(s, h),
      seedCandidateCredentials: (m, s) => seedCandidateProbeCredentialsForManifest(m, s),
      invalidateReachability: reachabilityChecker.invalidate,
      ensureAutoBackgroundSync: (s, o) => syncRunner?.ensureAutoBackgroundSync(s, o),
      notifyDataChanged: s => notifyBridge(Object.freeze({ kind: 'data-changed', subject: s })),
      checkRollback
    });

    syncRunner = createEnterpriseSyncRunner({
      foundation, fsOps, browserProfilesRootDir, syncIntervalSec: deps.syncIntervalSec, nowIso, clock,
      isClosed: () => closed, getDefaultSubject: () => activeSubject, getActiveGrant,
      topologyBySource, bindingsByInstance, createScopedAbortController,
      checkTopologyReachability: reachabilityChecker.checkTopologyReachability,
      onCookieCaptured: (s, h, c) => { recordCapturedLocalCookie(s, h, c); },
      readCachedCookie: (s, h) => readValidCachedCookie(s, h),
      clearCachedCookie: (s, h) => { clearCapturedLocalCookie(s, h); },
      resolvePendingCredentialPrompt,
      notifyDataChanged: s => notifyBridge(Object.freeze({ kind: 'data-changed', subject: s })),
      probePortalOverride: deps.probePortal
    });

    const activeSubjectsForSweep = new Set<string>(
      foundation.listGrants().filter(g => g.active && Boolean(g.subject)).map(g => g.subject)
    );
    if (getActiveGrant(activeSubject)) activeSubjectsForSweep.add(activeSubject);
    await lifecycle.sweepBrowserProfilesOnStartup(activeSubjectsForSweep);
    await lifecycle.rebindInstalledPackagesAsync();

    function registerBundledSkillsOnCtx(targetCtx: any, discovery: BundledSkillsDiscovery) {
      let registered = false;
      const bindEffect = (d: any) => { if (typeof d === 'function') targetCtx.effect(() => d); else if (d && typeof d.dispose === 'function') targetCtx.effect(() => () => d.dispose()); };
      const attach = (svc: any) => {
        if (registered || !svc) return;
        if (typeof svc.register === 'function') {
          registered = true;
          for (const skill of discovery.skills) {
            const content = readVerifiedBundledSkillFile(discovery, skill.name, 'SKILL.md', fsOps, pathOps), dir = discovery.canonicalSkillDirs[skill.name];
            if (content !== undefined && dir) { try { bindEffect(svc.register({ name: skill.name, description: skill.description, content, path: pathOps.join(dir, 'SKILL.md'), source: 'runtime', invocation: { modelInvocable: true, userInvocable: true } })); } catch (e) { void e; } }
          }
        } else if (typeof svc.registerProvider === 'function') {
          registered = true;
          const readSkill = (sn: string) => readVerifiedBundledSkillFile(discovery, sn, 'SKILL.md', fsOps, pathOps);
          const provider = Object.freeze({
            id: `${name}:${targetCtx?.name ?? 'runtime'}`, name, list: () => discovery.skills, listSkills: () => discovery.skills,
            get: (cand: unknown) => { const n = typeof cand === 'string' ? cand : asNonEmptyString(asRecord(cand)?.name); const content = n ? readSkill(n) : undefined; return n && content !== undefined ? Object.freeze({ name: n, description: discovery.skills.find(s => s.name === n)?.description ?? '', content }) : undefined; },
            read: readSkill, getSkill: readSkill, readReference: (sn: string, rp: string) => readVerifiedBundledSkillFile(discovery, sn, rp, fsOps, pathOps)
          });
          try { bindEffect(svc.registerProvider(() => provider)); } catch (e) { void e; }
        }
      };
      try { const imm = typeof targetCtx.get === 'function' ? targetCtx.get('skills') : targetCtx.skills; if (imm) attach(imm); } catch (e) { void e; }
      if (!registered && typeof targetCtx.inject === 'function') targetCtx.inject(['skills'], (sCtx: any) => attach(sCtx.skills));
    }

    const listAvailableSubjects = (): readonly string[] => {
      for (const g of foundation.listGrants()) if (g.subject) knownSubjects.add(g.subject);
      knownSubjects.add(activeSubject);
      return Object.freeze([...knownSubjects].sort());
    };

    const buildStatusPayload = (subject = activeSubject) => {
      const installed = foundation.listInstalledPackages();
      const ent = installed.find(p => p.scope === 'enterprise');
      const systems = installed.filter(p => p.scope === 'system');
      const grant = foundation.getGrant(subject);
      return Object.freeze({
        ok: true as const, activeSubject: subject,
        enterprisePackage: ent ? Object.freeze({ packageId: ent.packageId, packageVersion: ent.packageVersion, digest: ent.digest, approvedBy: ent.approvedBy, approvedAt: ent.approvedAt, installedAt: ent.installedAt, topologyCount: ent.manifest.topology.length }) : null,
        systemPackages: Object.freeze(systems.map(s => Object.freeze({ packageId: s.packageId, packageVersion: s.packageVersion, systemId: s.systemId, digest: s.digest, approvedBy: s.approvedBy, approvedAt: s.approvedAt }))),
        skills: Object.freeze({ verified: activeSkillsDiscovery.verified, count: activeSkillsDiscovery.skills.length, names: Object.freeze(activeSkillsDiscovery.skills.map(s => s.name)), errors: activeSkillsDiscovery.errors }),
        boundInstances: Object.freeze([...topologyBySource.values()].map(inst => Object.freeze({ instanceId: inst.instanceId, sourceInstanceId: inst.sourceInstanceId, pluginId: inst.pluginId, pluginVersion: inst.pluginVersion, label: inst.label, ...(inst.environment ? { environment: inst.environment } : {}), ...(inst.targetPlatformVersion ? { targetPlatformVersion: inst.targetPlatformVersion } : {}), authMode: inst.authMode, capabilities: Object.freeze((bindingsByInstance.get(inst.sourceInstanceId) ?? []).map(b => b.capability.key)) }))),
        grant: grant ? Object.freeze({ subject: grant.subject, active: grant.active, accessEpoch: grant.accessEpoch, generation: grant.generation }) : Object.freeze({ subject, active: false }),
        checkpoints: Object.freeze(foundation.listCheckpoints(subject)),
        syncSchedule: syncRunner.snapshotSyncSchedule(),
        sourceSyncStates: syncRunner.buildSourceSyncStatesPayload(subject),
        consolePath: `${enterpriseBasePath}/console`
      });
    };

    const readAuthorized = <T>(subject: string, fn: (g: SubjectGrantInfo) => { ok: true; value: T } | { ok: false; error: any }) => {
      const g = getActiveGrant(subject);
      return g ? fn(g) : { ok: false as const, error: { code: 'revoked', message: `Subject ${subject} is revoked or not authorized` } };
    };
    const buildOnboardingPayload = (subject = activeSubject, cliTools?: Readonly<Record<string, LocalCliProbeStatus>>) => {
      const ent = foundation.assets.getEnterprisePackage();
      return ent ? { ok: true as const, subject, checklist: buildChecklist(ent.manifest, { configuredCredentials: foundation.listCredentialStatus(subject), ...(cliTools ? { cliTools } : {}) }) } : { ok: false as const, error: { code: 'not-installed', message: 'No enterprise substrate installed yet' } };
    };
    const readAuthorizedAssets = (subject = activeSubject) => { const r = readAuthorized(subject, g => foundation.querySubjectAssets(subject, g.accessEpoch, g.generation)); return r.ok ? { ok: true as const, subject, assets: r.value } : r; };
    const readAuthorizedGraph = (subject = activeSubject) => { const r = readAuthorized(subject, g => foundation.querySubjectGraph(subject, g.accessEpoch, g.generation)); return r.ok ? { ok: true as const, subject, graph: summarizeCorrelationGraph(r.value) } : r; };
    const readAuthorizedLayers = (subject = activeSubject) => { const r = readAuthorized(subject, g => foundation.projectSubjectLayers(subject, g.accessEpoch, g.generation)); return r.ok ? { ok: true as const, subject, layers: r.value } : r; };
    const listHostArtifacts = (subject = activeSubject): readonly NextGenHostArtifact[] => {
      const g = closed ? undefined : getActiveGrant(subject);
      const r = g ? foundation.listHostArtifacts(subject, g.accessEpoch, g.generation) : undefined;
      return r?.ok ? Object.freeze(r.value.map(x => Object.freeze({ id: x.artifactId, sessionId: x.sessionId, ...(x.workspaceId ? { workspaceId: x.workspaceId } : {}), targetId: x.targetId, kind: x.kind, label: x.label, ...(x.ref ? { ref: x.ref } : {}), observedAt: x.observedAt }))) : Object.freeze([]);
    };

    const computePersonalLayerHits = (subject: string, grant: SubjectGrantInfo, spec: CustomLayerSpec): Readonly<{ hitCount: number; sampleTitles: readonly string[] }> => {
      const gr = foundation.querySubjectGraph(subject, grant.accessEpoch, grant.generation);
      const cr = foundation.querySubjectCalendars(subject, grant.accessEpoch, grant.generation);
      if (!gr.ok || !cr.ok) return Object.freeze({ hitCount: 0, sampleTitles: Object.freeze([]) });
      const projected = projectCustomLayers({
        enterpriseLayers: [],
        personalLayers: [spec],
        snapshot: gr.value,
        calendars: cr.value,
        maxItemsPerLayer: 500
      })[0];
      if (!projected) return Object.freeze({ hitCount: 0, sampleTitles: Object.freeze([]) });
      const sampleTitles: string[] = [];
      for (const item of projected.items) {
        const label = (item.title || item.displayId || item.id).trim();
        if (label && !sampleTitles.includes(label)) {
          sampleTitles.push(label);
          if (sampleTitles.length >= 4) break;
        }
      }
      return Object.freeze({ hitCount: projected.itemCount, sampleTitles: Object.freeze(sampleTitles) });
    };

    const toPersonalLayerSummaryItem = (subject: string, grant: SubjectGrantInfo, spec: CustomLayerSpec): PersonalLayerSummaryItem => {
      const { hitCount, sampleTitles } = computePersonalLayerHits(subject, grant, spec);
      return Object.freeze({
        layerId: spec.layerId,
        title: spec.title,
        ...(spec.description ? { description: spec.description } : {}),
        presentation: spec.presentation,
        defaultVisible: spec.defaultVisible,
        order: spec.order,
        filter: spec.filter,
        spec,
        hitCount,
        sampleTitles
      });
    };

    const listPersonalLayersForSubject = (subject = activeSubject): Readonly<
      | { ok: true; layers: readonly PersonalLayerSummaryItem[] }
      | { ok: false; error: Readonly<{ code: string; message?: string }> }
    > => {
      if (closed) return Object.freeze({ ok: false as const, error: Object.freeze({ code: 'unavailable', message: 'Host closed' }) });
      const g = getActiveGrant(subject);
      if (!g) return Object.freeze({ ok: false as const, error: Object.freeze({ code: 'revoked', message: `Subject ${subject} is not authorized` }) });
      const listed = foundation.listPersonalLayers(subject, g.accessEpoch, g.generation);
      if (!listed.ok) return Object.freeze({ ok: false as const, error: listed.error });
      const sorted = [...listed.value].sort((a, b) => (a.order - b.order) || a.layerId.localeCompare(b.layerId));
      return Object.freeze({
        ok: true as const,
        layers: Object.freeze(sorted.map(spec => toPersonalLayerSummaryItem(subject, g, spec)))
      });
    };

    const previewPersonalLayerForSubject = (subject: string | undefined, spec: CustomLayerSpec): Readonly<
      | { ok: true; layerId: string; title: string; spec: CustomLayerSpec; hitCount: number; sampleTitles: readonly string[] }
      | { ok: false; error: Readonly<{ code: string; message?: string }> }
    > => {
      const subj = subject ?? activeSubject;
      if (closed) return Object.freeze({ ok: false as const, error: Object.freeze({ code: 'unavailable', message: 'Host closed' }) });
      const g = getActiveGrant(subj);
      if (!g) return Object.freeze({ ok: false as const, error: Object.freeze({ code: 'revoked', message: `Subject ${subj} is not authorized` }) });
      const secretHit = findForbiddenSecretPath(spec);
      if (secretHit) {
        return Object.freeze({
          ok: false as const,
          error: Object.freeze({ code: 'invalid-data', message: `Forbidden secret in custom layer spec at ${secretHit}` })
        });
      }
      const valid = validateCustomLayerSpec(spec);
      if (!valid.ok) {
        return Object.freeze({
          ok: false as const,
          error: Object.freeze({ code: 'invalid-data', message: valid.path ? `${valid.reason} at ${valid.path}` : valid.reason })
        });
      }
      const { hitCount, sampleTitles } = computePersonalLayerHits(subj, g, spec);
      return Object.freeze({
        ok: true as const,
        layerId: spec.layerId,
        title: spec.title,
        spec,
        hitCount,
        sampleTitles
      });
    };

    const savePersonalLayerForSubject = (subject: string | undefined, spec: CustomLayerSpec): Readonly<
      | { ok: true; layer: PersonalLayerSummaryItem; hitCount: number; sampleTitles: readonly string[] }
      | { ok: false; error: Readonly<{ code: string; message?: string }> }
    > => {
      const subj = subject ?? activeSubject;
      if (closed) return Object.freeze({ ok: false as const, error: Object.freeze({ code: 'unavailable', message: 'Host closed' }) });
      const g = getActiveGrant(subj);
      if (!g) return Object.freeze({ ok: false as const, error: Object.freeze({ code: 'revoked', message: `Subject ${subj} is not authorized` }) });
      const secretHit = findForbiddenSecretPath(spec);
      if (secretHit) {
        return Object.freeze({
          ok: false as const,
          error: Object.freeze({ code: 'invalid-data', message: `Forbidden secret in custom layer spec at ${secretHit}` })
        });
      }
      const valid = validateCustomLayerSpec(spec);
      if (!valid.ok) {
        return Object.freeze({
          ok: false as const,
          error: Object.freeze({ code: 'invalid-data', message: valid.path ? `${valid.reason} at ${valid.path}` : valid.reason })
        });
      }
      const saved = foundation.upsertPersonalLayer(subj, g.accessEpoch, g.generation, spec);
      if (!saved.ok) return Object.freeze({ ok: false as const, error: saved.error });
      const layer = toPersonalLayerSummaryItem(subj, g, saved.value);
      notifyBridge(Object.freeze({ kind: 'data-changed', subject: subj }));
      return Object.freeze({ ok: true as const, layer, hitCount: layer.hitCount, sampleTitles: layer.sampleTitles });
    };

    const deletePersonalLayerForSubject = (subject: string | undefined, layerId: string): Readonly<
      | { ok: true; layerId: string; deleted: boolean }
      | { ok: false; error: Readonly<{ code: string; message?: string }> }
    > => {
      const subj = subject ?? activeSubject;
      if (closed) return Object.freeze({ ok: false as const, error: Object.freeze({ code: 'unavailable', message: 'Host closed' }) });
      const g = getActiveGrant(subj);
      if (!g) return Object.freeze({ ok: false as const, error: Object.freeze({ code: 'revoked', message: `Subject ${subj} is not authorized` }) });
      const cleanId = typeof layerId === 'string' ? layerId.trim() : '';
      if (!cleanId || findForbiddenSecretPath(cleanId)) {
        return Object.freeze({ ok: false as const, error: Object.freeze({ code: 'invalid-data', message: 'Valid layerId is required' }) });
      }
      const del = foundation.deletePersonalLayer(subj, g.accessEpoch, g.generation, cleanId);
      if (!del.ok) return Object.freeze({ ok: false as const, error: del.error });
      if (del.value.deleted) notifyBridge(Object.freeze({ kind: 'data-changed', subject: subj }));
      return Object.freeze({ ok: true as const, layerId: cleanId, deleted: del.value.deleted });
    };

    type Batch2FoundationMethods = Readonly<{
      getSubjectViewerIdentity?: (
        subject: string
      ) => Readonly<{ personId: string; displayName?: string | null; confirmedAt: string }> | undefined;
      setSubjectViewerIdentity?: (
        subject: string,
        personId: string,
        displayName?: string
      ) => Readonly<{ personId: string; displayName?: string | null; confirmedAt: string }>;
      clearSubjectViewerIdentity?: (subject: string) => boolean;
      resetLocalSubjectData?: (
        subject: string
      ) => Readonly<{
        clearedCredentials: number;
        clearedEntities: number;
        clearedLayers: number;
        clearedSeen?: number;
        clearedIdentity?: boolean;
      }>;
      recordFeedbackTriage?: (record: FeedbackTriageEntry) => unknown;
    }>;
    const foundationExt = foundation as unknown as Batch2FoundationMethods;
    const fallbackViewerIdentities = new Map<string, ConfirmedSubjectViewerIdentity>();

    const queryWorkspaceCached = (
      subject = activeSubject,
      options?: UnifiedBusinessQueryOptions
    ): Readonly<{ ok: true; result: UnifiedBusinessQueryResult }> | Readonly<{ ok: false; reason: 'revoked' | 'unavailable' }> => {
      if (closed) return { ok: false as const, reason: 'unavailable' as const };
      const g = getActiveGrant(subject);
      if (!g) return { ok: false as const, reason: 'revoked' as const };
      const nowMs = clock();
      const cached = cachedWorkspaceBySubject.get(subject);
      if (
        !options &&
        cached &&
        cached.dataEpoch === dataEpoch &&
        cached.generation === g.generation &&
        nowMs >= cached.cachedAtMs &&
        nowMs - cached.cachedAtMs < workspaceCacheTtlMs
      ) {
        return { ok: true as const, result: cached.result };
      }
      const res = businessContext.queryWorkspace(subject, g.accessEpoch, g.generation, options);
      if (!res.ok) return { ok: false as const, reason: 'revoked' as const };
      if (!options) {
        cachedWorkspaceBySubject.set(subject, {
          dataEpoch,
          generation: g.generation,
          cachedAtMs: nowMs,
          result: res.value
        });
      }
      return { ok: true as const, result: res.value };
    };

    const getConfirmedViewerIdentity = (subject = activeSubject): ConfirmedSubjectViewerIdentity | undefined => {
      if (closed || !getActiveGrant(subject)) return undefined;
      const raw =
        typeof foundationExt.getSubjectViewerIdentity === 'function'
          ? foundationExt.getSubjectViewerIdentity(subject)
          : fallbackViewerIdentities.get(subject);
      if (!raw || typeof raw.personId !== 'string' || raw.personId.trim().length === 0) return undefined;
      const displayName = typeof raw.displayName === 'string' && raw.displayName.trim().length > 0
        ? raw.displayName.trim()
        : undefined;
      return Object.freeze({
        personId: raw.personId.trim(),
        ...(displayName ? { displayName } : {}),
        confirmedAt: typeof raw.confirmedAt === 'string' && raw.confirmedAt ? raw.confirmedAt : nowIso()
      });
    };

    const collectEligibleAuthorizedPeople = (
      subject: string,
      grant: SubjectGrantInfo,
      snapshot: UnifiedBusinessQueryResult['snapshot'],
      confirmedPersonId?: string
    ) => {
      const realActorRefsLower = new Set<string>();
      const gr = foundation.querySubjectGraph(subject, grant.accessEpoch, grant.generation);
      if (gr.ok) {
        const pushActor = (raw: string | undefined) => {
          if (typeof raw === 'string' && raw.trim().length > 0) realActorRefsLower.add(raw.trim().toLowerCase());
        };
        for (const r of gr.value.requirements) pushActor(r.ownerRef);
        for (const t of gr.value.tasks) pushActor(t.ownerRef);
        for (const t of gr.value.standaloneTasks) pushActor(t.ownerRef);
        for (const d of gr.value.documents ?? []) pushActor(d.author);
        for (const disc of gr.value.discussions ?? []) pushActor(disc.author);
        for (const c of gr.value.codeActivities) pushActor(c.authorRef);
      }
      const referencedPersonIds = new Set<string>();
      for (const req of snapshot.requirements) {
        for (const phase of req.phases) {
          for (const task of phase.tasks) {
            for (const oid of task.ownerIds) referencedPersonIds.add(oid);
          }
        }
      }
      for (const st of snapshot.standaloneTasks ?? []) {
        for (const oid of st.ownerIds) referencedPersonIds.add(oid);
      }
      for (const edge of snapshot.edges) {
        referencedPersonIds.add(edge.from);
        referencedPersonIds.add(edge.to);
      }
      const subjLower = subject.trim().toLowerCase();
      return snapshot.people.filter(p => {
        const nameLower = (p.name || '').trim().toLowerCase();
        if (confirmedPersonId && p.id === confirmedPersonId) return true;
        if (referencedPersonIds.has(p.id)) return true;
        if (nameLower && realActorRefsLower.has(nameLower)) return true;
        return Boolean(nameLower && nameLower !== subjLower);
      });
    };

    const buildViewerIdentityPayload = (subject = activeSubject): ViewerIdentityHttpPayload => {
      if (closed) {
        return Object.freeze({ matched: false, confirmed: false, candidates: Object.freeze([]) });
      }
      const grant = getActiveGrant(subject);
      if (!grant) {
        return Object.freeze({ matched: false, confirmed: false, candidates: Object.freeze([]) });
      }
      const queried = queryWorkspaceCached(subject);
      if (!queried.ok) {
        return Object.freeze({ matched: false, confirmed: false, candidates: Object.freeze([]) });
      }
      const snapshot = queried.result.snapshot;
      const confirmedRec = getConfirmedViewerIdentity(subject);
      const confirmedInPeople = confirmedRec
        ? snapshot.people.find(p => p.id === confirmedRec.personId)
        : undefined;
      const validConfirmed = Boolean(confirmedRec && (confirmedInPeople || snapshot.people.length === 0));
      const eligiblePeople = collectEligibleAuthorizedPeople(
        subject,
        grant,
        snapshot,
        validConfirmed ? confirmedRec?.personId : undefined
      );
      const candidates: readonly ViewerIdentityCandidateHttpItem[] = Object.freeze(
        eligiblePeople.map(p =>
          Object.freeze({
            id: p.id,
            name: p.name || p.id,
            ...(p.role ? { role: p.role } : {})
          })
        )
      );

      if (validConfirmed && confirmedRec) {
        const displayName = confirmedRec.displayName || confirmedInPeople?.name || confirmedRec.personId;
        return Object.freeze({
          matched: true,
          confirmed: true,
          currentPersonId: confirmedRec.personId,
          currentDisplayName: displayName,
          candidates
        });
      }

      const subjLower = subject.trim().toLowerCase();
      const subjSlugId = `p-${subjLower.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')}`;
      const autoMatched = eligiblePeople.find(p => {
        const idLower = p.id.trim().toLowerCase();
        const nameLower = (p.name || '').trim().toLowerCase();
        return idLower === subjLower || nameLower === subjLower || idLower === subjSlugId;
      });
      if (autoMatched) {
        return Object.freeze({
          matched: true,
          confirmed: false,
          currentPersonId: autoMatched.id,
          currentDisplayName: autoMatched.name || autoMatched.id,
          candidates
        });
      }

      return Object.freeze({
        matched: false,
        confirmed: false,
        candidates
      });
    };

    const setViewerIdentityForSubject = (
      subject: string,
      personId: string | null
    ):
      | Readonly<{ ok: true; viewerIdentity: ViewerIdentityHttpPayload }>
      | Readonly<{ ok: false; status: number; error: Readonly<{ code: string; message: string }> }> => {
      if (closed) {
        return Object.freeze({
          ok: false as const,
          status: 503,
          error: Object.freeze({ code: 'unavailable', message: 'Host closed' })
        });
      }
      const grant = getActiveGrant(subject);
      if (!grant) {
        return Object.freeze({
          ok: false as const,
          status: 403,
          error: Object.freeze({ code: 'revoked', message: `Subject ${subject} is not authorized` })
        });
      }

      if (personId === null) {
        if (typeof foundationExt.clearSubjectViewerIdentity === 'function') {
          foundationExt.clearSubjectViewerIdentity(subject);
        }
        fallbackViewerIdentities.delete(subject);
        notifyBridge(Object.freeze({ kind: 'data-changed', subject }));
        notifyBridge(Object.freeze({ kind: 'viewer-identity-changed', subject }));
        return Object.freeze({
          ok: true as const,
          viewerIdentity: buildViewerIdentityPayload(subject)
        });
      }

      const cleanId = personId.trim();
      if (!cleanId) {
        return Object.freeze({
          ok: false as const,
          status: 400,
          error: Object.freeze({ code: 'invalid-data', message: 'personId must be a non-empty string or null' })
        });
      }
      const queried = queryWorkspaceCached(subject);
      if (!queried.ok) {
        return Object.freeze({
          ok: false as const,
          status: 403,
          error: Object.freeze({ code: 'revoked', message: `Subject ${subject} is not authorized` })
        });
      }
      const eligiblePeople = collectEligibleAuthorizedPeople(subject, grant, queried.result.snapshot);
      const matchedPerson =
        eligiblePeople.find(p => p.id === cleanId) ??
        queried.result.snapshot.people.find(p => p.id === cleanId);
      if (!matchedPerson) {
        return Object.freeze({
          ok: false as const,
          status: 400,
          error: Object.freeze({
            code: 'invalid-data',
            message: `Person "${cleanId}" does not exist in authorized workspace people`
          })
        });
      }
      const displayName = (matchedPerson.name || matchedPerson.id).trim();
      if (typeof foundationExt.setSubjectViewerIdentity === 'function') {
        foundationExt.setSubjectViewerIdentity(subject, matchedPerson.id, displayName);
      } else {
        fallbackViewerIdentities.set(
          subject,
          Object.freeze({ personId: matchedPerson.id, displayName, confirmedAt: nowIso() })
        );
      }
      notifyBridge(Object.freeze({ kind: 'data-changed', subject }));
      notifyBridge(Object.freeze({ kind: 'viewer-identity-changed', subject }));
      return Object.freeze({
        ok: true as const,
        viewerIdentity: buildViewerIdentityPayload(subject)
      });
    };

    const ANOMALY_CATEGORY_META: Readonly<
      Record<EverydayAnomalyFeedbackCategory, Readonly<{ zhLabel: string; ed07Category: string }>>
    > = Object.freeze({
      'wrong-status': Object.freeze({ zhLabel: '状态映射有误', ed07Category: 'enterprise-semantic-error' }),
      'missing-item': Object.freeze({ zhLabel: '漏同步关联任务', ed07Category: 'mapping-drift' }),
      'wrong-link': Object.freeze({ zhLabel: '关系连线错误', ed07Category: 'correlation-error' }),
      'stale-data': Object.freeze({ zhLabel: '数据未更新', ed07Category: 'mapping-drift' }),
      other: Object.freeze({ zhLabel: '其他', ed07Category: 'enterprise-semantic-error' })
    });

    const scrubFeedbackText = (raw: string | undefined, maxChars: number): string => {
      if (typeof raw !== 'string') return '';
      const urlSanitized = raw.replace(/https?:\/\/[^\s"'<>)`]+/gi, rawUrl => {
        try {
          const parsed = new URL(rawUrl);
          parsed.username = '';
          parsed.password = '';
          for (const [k] of [...parsed.searchParams.entries()]) {
            const norm = k.toLowerCase().replace(/[^a-z0-9]/g, '');
            if (/(?:token|secret|password|passwd|cookie|authorization|privatekey|credential|apikey|sessionid|sig|key|auth|jwt|bearer|pat)/.test(norm)) {
              parsed.searchParams.set(k, '[REDACTED]');
            }
          }
          return parsed.toString();
        } catch (err) {
          void err;
          return rawUrl.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/\s@]+@/i, '$1');
        }
      });
      const scrubbed = scrubSecretText(urlSanitized).replace(/[\r\n\t]+/g, ' ').trim();
      if (!scrubbed) return '';
      const pts = Array.from(scrubbed);
      return pts.length <= maxChars ? pts.join('') : pts.slice(0, maxChars).join('');
    };

    const submitEverydayFeedbackReport = (
      subject: string,
      input: EverydayFeedbackReportHttpInput
    ): EverydayFeedbackReportHttpResult => {
      if (closed) {
        return Object.freeze({
          ok: false as const,
          status: 503,
          error: Object.freeze({ code: 'unavailable', message: 'Host closed' })
        });
      }
      const grant = getActiveGrant(subject);
      if (!grant) {
        return Object.freeze({
          ok: false as const,
          status: 403,
          error: Object.freeze({ code: 'revoked', message: `Subject ${subject} is not authorized` })
        });
      }
      const catMeta = ANOMALY_CATEGORY_META[input.category];
      if (!catMeta) {
        return Object.freeze({
          ok: false as const,
          status: 400,
          error: Object.freeze({ code: 'invalid-data', message: 'Invalid anomaly feedback category' })
        });
      }

      const cleanTargetKind = scrubFeedbackText(input.targetKind, 64);
      const cleanTargetId = scrubFeedbackText(input.targetId, 160);
      const cleanSummary = scrubFeedbackText(input.summary, 400);
      const cleanTargetTitle = input.targetTitle ? scrubFeedbackText(input.targetTitle, 180) : '';
      let cleanSourceName = input.sourceName ? scrubFeedbackText(input.sourceName, 120) : '';

      if (!cleanTargetKind || !cleanTargetId || !cleanSummary) {
        return Object.freeze({
          ok: false as const,
          status: 400,
          error: Object.freeze({ code: 'invalid-data', message: 'targetKind, targetId, and summary must be non-empty' })
        });
      }

      let inferredGroupKey: string | null = null;
      const ev = businessContext.evidence(subject, grant.accessEpoch, grant.generation, cleanTargetId);
      if (ev.ok) {
        if (ev.value.groupKey) inferredGroupKey = scrubFeedbackText(ev.value.groupKey, 120) || null;
        if (!cleanSourceName && ev.value.sourceInstanceId) {
          const topo = topologyBySource.get(ev.value.sourceInstanceId);
          cleanSourceName = scrubFeedbackText(topo?.label || ev.value.sourceInstanceId, 120);
        }
      }

      const createdAt = nowIso();
      const feedbackId = `fb-${globalThis.crypto.randomUUID().slice(0, 12)}`;
      const pkg = foundation.assets.getEnterprisePackage();
      const adapterRef = pkg
        ? `${scrubFeedbackText(pkg.manifest.packageId, 80)}@${scrubFeedbackText(pkg.manifest.packageVersion, 40)} (${pkg.digest.slice(0, 19)})`
        : 'uninstalled';

      const sanitizedDetail = scrubSecretText(
        [
          `anomalyCategory=${input.category}`,
          `targetKind=${cleanTargetKind}`,
          `targetId=${cleanTargetId}`,
          ...(cleanTargetTitle ? [`targetTitle=${cleanTargetTitle}`] : []),
          ...(cleanSourceName ? [`source=${cleanSourceName}`] : []),
          `adapter=${adapterRef}`,
          `summary=${cleanSummary}`
        ].join(' | ')
      );

      const entry: FeedbackTriageEntry = Object.freeze({
        feedbackId,
        subject: '[anonymous]',
        category: catMeta.ed07Category,
        targetId: cleanTargetId,
        groupKey: inferredGroupKey,
        summary: scrubSecretText(`[${catMeta.zhLabel}] ${cleanSummary}`).slice(0, 240),
        sanitizedDetail,
        status: 'open',
        createdAt,
        resolvedAt: null,
        resolutionNote: null
      });

      if (typeof foundationExt.recordFeedbackTriage === 'function') {
        foundationExt.recordFeedbackTriage(entry);
      } else {
        foundation.saveFeedbackRecord(entry);
      }

      const targetLine = cleanTargetTitle
        ? `\`[${cleanTargetKind}]\` \`${cleanTargetId}\` — ${cleanTargetTitle}`
        : `\`[${cleanTargetKind}]\` \`${cleanTargetId}\``;
      const mdLines = [
        `### WorkNerve 映射异常反馈 (\`${feedbackId}\`)`,
        `- **Adapter**: \`${adapterRef}\``,
        `- **异常类别**: ${catMeta.zhLabel} (\`${input.category}\` · ED-07 \`${catMeta.ed07Category}\`)`,
        `- **目标对象**: ${targetLine}`,
        ...(cleanSourceName ? [`- **数据来源**: \`${cleanSourceName}\``] : []),
        ...(inferredGroupKey ? [`- **规则组**: \`${inferredGroupKey}\``] : []),
        `- **问题描述**: ${cleanSummary}`,
        `- **记录时间**: \`${createdAt}\``
      ];
      const copyableSummary = scrubSecretText(mdLines.join('\n'));

      notifyBridge(Object.freeze({ kind: 'data-changed', subject }));
      return Object.freeze({
        ok: true as const,
        feedbackId,
        copyableSummary
      });
    };

    const recoverNetworkForSubject = async (subject = activeSubject): Promise<NetworkRecoveryHttpResult> => {
      if (closed) {
        return Object.freeze({
          ok: false as const,
          status: 503,
          error: Object.freeze({ code: 'unavailable', message: 'Host closed' })
        });
      }
      if (isExplicitlyRevoked(subject)) {
        return Object.freeze({
          ok: false as const,
          status: 403,
          error: Object.freeze({ code: 'revoked', message: `Subject ${subject} is revoked` })
        });
      }
      return syncRunner.recoverNetworkForSubject(subject, {
        priorReachability: reachabilityChecker.getLastReachability()
      });
    };

    const purgeSubjectBrowserProfileVerified = async (subject: string): Promise<boolean> => {
      const root = pathOps.resolve(browserProfilesRootDir);
      let profileDir: string;
      try {
        profileDir = resolveBrowserProfileDir(root, subject);
      } catch (err) {
        void err;
        return false;
      }
      if (profileDir === root || !isCanonicalPathContained(root, profileDir, pathOps.sep)) {
        return false;
      }
      try {
        const rootStat = fsOps.lstatSync(root);
        if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) return false;
      } catch (err) {
        void err;
        return false;
      }
      let profileStat: ReturnType<HostFsOps['lstatSync']> | undefined;
      try {
        profileStat = fsOps.lstatSync(profileDir);
      } catch (err) {
        void err;
        profileStat = undefined;
      }
      if (!profileStat) return false;
      if (profileStat.isSymbolicLink() || !profileStat.isDirectory()) {
        return false;
      }
      try {
        const canonicalRoot = fsOps.realpathSync(root);
        const canonicalProfile = fsOps.realpathSync(profileDir);
        if (canonicalProfile === canonicalRoot || !isCanonicalPathContained(canonicalRoot, canonicalProfile, pathOps.sep)) {
          return false;
        }
      } catch (err) {
        void err;
        return false;
      }
      const outcome = await purgeBrowserProfileSafe(root, subject);
      return outcome.purged || outcome.tombstoned;
    };

    const resetLocalDataForSubject = async (subject = activeSubject): Promise<ResetLocalDataHttpResult> => {
      syncRunner.stopSubjectBackgroundSync(subject);
      for (const c of [...activeControllers]) {
        try { c.abort(); } catch (e) { void e; }
      }
      clearSubjectCookies(subject);
      clearSubjectCandidateProbeCredentials(subject);
      supersedePendingApprovals(subject, 'local-data-reset');
      void Promise.resolve(activeWorkshopExtension?.headlessAuthBridge?.cancelQrSessionsForSubject?.(subject, 'local-data-reset')).catch(() => undefined);
      fallbackViewerIdentities.delete(subject);
      for (const [reqId, entry] of [...pendingCredentialPrompts.entries()]) {
        pendingCredentialPrompts.delete(reqId);
        clearTimeout(entry.timer);
        notifyBridge(Object.freeze({ kind: 'credential-resolved', subject, requestId: reqId }));
        entry.resolve({ ok: false, cancelled: true, reason: 'local-data-reset' });
      }

      let clearedCredentials = 0;
      let clearedEntities = 0;
      let clearedLayers = 0;
      if (typeof foundationExt.resetLocalSubjectData === 'function') {
        const counts = foundationExt.resetLocalSubjectData(subject);
        clearedCredentials = counts.clearedCredentials;
        clearedEntities = counts.clearedEntities;
        clearedLayers = counts.clearedLayers;
      } else {
        const prevCreds = foundation.listCredentialStatus(subject);
        clearedCredentials = Object.keys(prevCreds).length;
        const g = getActiveGrant(subject);
        if (g) {
          const gr = foundation.querySubjectGraph(subject, g.accessEpoch, g.generation);
          if (gr.ok) {
            clearedEntities =
              gr.value.requirements.length +
              gr.value.tasks.length +
              gr.value.codeActivities.length +
              gr.value.deliveryRecords.length +
              (gr.value.documents?.length ?? 0) +
              (gr.value.discussions?.length ?? 0);
          }
          const lr = foundation.listPersonalLayers(subject, g.accessEpoch, g.generation);
          if (lr.ok) clearedLayers = lr.value.length;
        }
        foundation.revokeSubject(subject);
      }

      const clearedBrowserProfile = await purgeSubjectBrowserProfileVerified(subject);
      notifyBridge(Object.freeze({ kind: 'revoked', subject }));
      return Object.freeze({
        ok: true as const,
        reset: true as const,
        clearedCredentials,
        clearedEntities,
        clearedLayers,
        clearedBrowserProfile
      });
    };

    const computeSubjectWorkflowRuntimeFacts = (workspaceCwd: string | undefined, subject = activeSubject) => {
      const pkg = foundation.assets.getEnterprisePackage();
      const installed = Boolean(pkg);
      const hasManifestOnDisk = Boolean(
        workspaceCwd && fsOps.existsSync(workspaceCwd) && fsOps.existsSync(pathOps.join(workspaceCwd, 'manifest.json'))
      );
      let hasSyncedBusinessData = false;
      const grant = getActiveGrant(subject);
      if (pkg && grant) {
        const gr = foundation.querySubjectGraph(subject, grant.accessEpoch, grant.generation);
        if (gr.ok) {
          const snap = gr.value;
          hasSyncedBusinessData =
            snap.requirements.length > 0 ||
            snap.tasks.length > 0 ||
            snap.standaloneTasks.length > 0 ||
            snap.codeActivities.length > 0 ||
            snap.deliveryRecords.length > 0 ||
            (snap.documents?.length ?? 0) > 0 ||
            (snap.discussions?.length ?? 0) > 0;
        }
        if (!hasSyncedBusinessData) {
          const cr = foundation.querySubjectCalendars(subject, grant.accessEpoch, grant.generation);
          if (cr.ok && cr.value.length > 0) hasSyncedBusinessData = true;
        }
      }
      let pendingLoginCount = 0;
      if (pkg) {
        const ob = buildOnboardingPayload(subject);
        const expiredSet = new Set(syncRunner.snapshotSyncSchedule().expiredAuthSources);
        if (ob.ok) {
          pendingLoginCount = ob.checklist.items.filter(
            it => it.status === 'action-required' || expiredSet.has(it.sourceInstanceId)
          ).length;
        }
      }
      return Object.freeze({
        installed,
        installedAdapter: pkg
          ? Object.freeze({
              packageId: pkg.manifest.packageId,
              packageVersion: pkg.manifest.packageVersion,
              digest: pkg.digest,
              topologyCount: pkg.manifest.topology.length,
              platforms: Object.freeze([...new Set(pkg.manifest.topology.map(t => t.pluginId))])
            })
          : null,
        hasManifestOnDisk,
        hasSyncedBusinessData,
        pendingLoginCount
      });
    };

    const resolvePrimaryWorkshopCwdForSummary = (): string => {
      const boundList = foundation.listWorkshopWorkspaces();
      const sorted = [...boundList]
        .filter(b => isTrustedWorkshopWorkspaceCwd(b.workspacePath))
        .sort((a, b) => {
          const hasWfA = fsOps.existsSync(pathOps.join(a.workspacePath, WORKSHOP_WORKFLOW_DIR, WORKSHOP_WORKFLOW_FILE)) ? 4 : 0;
          const hasWfB = fsOps.existsSync(pathOps.join(b.workspacePath, WORKSHOP_WORKFLOW_DIR, WORKSHOP_WORKFLOW_FILE)) ? 4 : 0;
          const scoreA = hasWfA + (a.mode === 'bound-repo' ? 2 : 1);
          const scoreB = hasWfB + (b.mode === 'bound-repo' ? 2 : 1);
          return scoreB - scoreA;
        });
      if (sorted[0]) {
        const checked = canonicalizeExistingDirectoryCwd(sorted[0].workspacePath);
        if (checked.ok) return checked.canonicalCwd;
      }
      if (fsOps.existsSync(defaultWorkshopDir)) {
        const checked = canonicalizeExistingDirectoryCwd(defaultWorkshopDir);
        if (checked.ok) return checked.canonicalCwd;
      }
      return pathOps.resolve(defaultWorkshopDir);
    };

    const getCapabilitiesWorkshopWorkflow = (subject = activeSubject): WorkshopWorkflowSummaryHttpPayload => {
      const primaryCwd = resolvePrimaryWorkshopCwdForSummary();
      const trusted = isTrustedWorkshopWorkspaceCwd(primaryCwd);
      const persisted = trusted ? readLeanWorkflowState(primaryCwd) : undefined;
      const facts = computeSubjectWorkflowRuntimeFacts(trusted ? primaryCwd : undefined, subject);
      const reconciled = reconcileLeanWorkflowState(persisted, facts);
      return Object.freeze({
        stage: reconciled.stage,
        stepNumber: reconciled.stepNumber,
        totalSteps: 6 as const,
        stageLabel: reconciled.stageLabel,
        hasProgress: reconciled.hasProgress
      });
    };

    const resolveTrustedHttpWorkflowWorkspace = (
      input: Readonly<{ cwd?: string; workspaceId?: string }>,
      ensureDefaultOnDisk: boolean
    ): Readonly<{ trusted: false }> | Readonly<{ trusted: true; cwd: string; workspaceId?: string }> => {
      const rawCwd = input.cwd?.trim();
      const rawWsId = input.workspaceId?.trim();
      if (!rawCwd && !rawWsId) return Object.freeze({ trusted: false as const });
      if (rawCwd && (!isAbsolute(rawCwd) || hasRawParentTraversal(rawCwd) || !isTrustedWorkshopWorkspaceCwd(rawCwd))) {
        return Object.freeze({ trusted: false as const });
      }
      const normForCompare = (p: string): string => {
        if (fsOps.existsSync(p)) {
          const checked = canonicalizeExistingDirectoryCwd(p);
          if (checked.ok) return normalizeWorkshopWorkspacePath(checked.canonicalCwd);
        }
        return normalizeWorkshopWorkspacePath(pathOps.resolve(p));
      };
      const registryList = listRegistryWorkspaces();
      const byId = rawWsId ? registryList.find(w => w && String(w.id ?? '') === rawWsId) : undefined;
      if (rawWsId && !rawCwd && !byId) return Object.freeze({ trusted: false as const });
      let byIdCwd: string | undefined;
      if (byId) {
        const extractedByIdCwd = extractWorkspaceEntryCwd(byId, ctx);
        byIdCwd = extractedByIdCwd ?? (rawWsId ? knownWorkspaceIdToCwd.get(rawWsId) : undefined);
        if (byIdCwd) {
          if (!isTrustedWorkshopWorkspaceCwd(byIdCwd)) return Object.freeze({ trusted: false as const });
          if (rawCwd && normForCompare(rawCwd) !== normForCompare(byIdCwd)) {
            return Object.freeze({ trusted: false as const });
          }
          if (extractedByIdCwd && byId.id !== undefined) {
            rememberWorkspaceIdCwd(byId.id, extractedByIdCwd);
          }
        } else {
          // DSH 0.4.0-rc.1 entry without cwd/environment store: accept only if rawCwd is a trusted
          // Workshop workspace AND the registry entry is either the default Workshop title or matches
          // a bound trusted Workshop directory (fail closed otherwise).
          if (!rawCwd) return Object.freeze({ trusted: false as const });
          const byIdTitle = extractWorkspaceEntryTitle(byId);
          const normRawCwd = normForCompare(rawCwd);
          const matchingBound = foundation
            .listWorkshopWorkspaces()
            .find(b => normForCompare(b.workspacePath) === normRawCwd);
          const titleMatchesDefault = byIdTitle === DEFAULT_WORKSHOP_WORKSPACE_TITLE;
          const boundAllowsEntry =
            Boolean(matchingBound) &&
            (matchingBound!.mode === 'bound-repo' ||
              !byIdTitle ||
              byIdTitle === matchingBound!.label ||
              byIdTitle === basename(matchingBound!.workspacePath));
          if (!titleMatchesDefault && !boundAllowsEntry) {
            return Object.freeze({ trusted: false as const });
          }
        }
      }
      const candidateCwd = rawCwd ?? byIdCwd;
      if (!candidateCwd || !isTrustedWorkshopWorkspaceCwd(candidateCwd)) {
        return Object.freeze({ trusted: false as const });
      }
      let canonicalCwd: string;
      if (fsOps.existsSync(candidateCwd)) {
        const checked = canonicalizeExistingDirectoryCwd(candidateCwd);
        if (!checked.ok) return Object.freeze({ trusted: false as const });
        canonicalCwd = checked.canonicalCwd;
      } else {
        if (ensureDefaultOnDisk) {
          const createdDir = ensureDefaultWorkshopDir();
          const checked = canonicalizeExistingDirectoryCwd(createdDir);
          if (!checked.ok) return Object.freeze({ trusted: false as const });
          canonicalCwd = checked.canonicalCwd;
        } else {
          canonicalCwd = pathOps.resolve(candidateCwd);
        }
      }
      const normCanonical = normalizeWorkshopWorkspacePath(canonicalCwd);
      const matchedWs =
        byId ??
        registryList.find(w => {
          const wCwd = resolveRegistryWorkspaceCwd(w);
          return Boolean(wCwd && normalizeWorkshopWorkspacePath(wCwd) === normCanonical);
        });
      if (matchedWs?.id !== undefined) {
        rememberWorkspaceIdCwd(matchedWs.id, canonicalCwd);
      }
      return Object.freeze({
        trusted: true as const,
        cwd: canonicalCwd,
        ...(matchedWs?.id !== undefined ? { workspaceId: String(matchedWs.id) } : {})
      });
    };

    const getWorkshopWorkflowPayload = (
      input: Readonly<{ cwd?: string; workspaceId?: string; subject: string }>
    ): WorkshopWorkflowHttpPayload => {
      if (closed) return Object.freeze({ ok: true as const, status: 'ok' as const, trusted: false as const, workflow: null });
      const resolved = resolveTrustedHttpWorkflowWorkspace(input, false);
      if (!resolved.trusted) {
        return Object.freeze({ ok: true as const, status: 'ok' as const, trusted: false as const, workflow: null });
      }
      const persisted = readLeanWorkflowState(resolved.cwd);
      const facts = computeSubjectWorkflowRuntimeFacts(resolved.cwd, input.subject);
      const reconciled = reconcileLeanWorkflowState(persisted, facts);
      return Object.freeze({
        ok: true as const,
        status: 'ok' as const,
        trusted: true as const,
        ...(resolved.workspaceId ? { workspaceId: resolved.workspaceId } : {}),
        cwd: resolved.cwd,
        installed: facts.installed,
        workflow: reconciled
      });
    };

    const mutateWorkshopWorkflowPayload = (
      input: Readonly<{
        cwd?: string;
        workspaceId?: string;
        action: 'rewind' | 'reset';
        targetStage?: string;
        note?: string;
        subject: string;
      }>
    ) => {
      if (closed) {
        return Object.freeze({
          ok: false as const,
          status: 503,
          error: Object.freeze({ code: 'unavailable', message: 'Host closed' })
        });
      }
      const resolved = resolveTrustedHttpWorkflowWorkspace(input, true);
      if (!resolved.trusted) {
        return Object.freeze({
          ok: false as const,
          status: 403,
          error: Object.freeze({ code: 'forbidden', message: 'Workspace is not a trusted WorkNerve Adapter Workshop workspace' })
        });
      }
      try {
        const factsBefore = computeSubjectWorkflowRuntimeFacts(resolved.cwd, input.subject);
        const existing = readLeanWorkflowState(resolved.cwd);
        const at = nowIso();
        let nextPersisted: ReturnType<typeof normalizeLeanWorkflowRecord> | undefined;

        if (input.action === 'reset') {
          const paths = resolveLeanWorkflowPaths(resolved.cwd, true)!;
          if (!factsBefore.installed && !factsBefore.hasManifestOnDisk) {
            if (fsOps.existsSync(paths.workflowFile)) unlinkSync(paths.workflowFile);
            nextPersisted = undefined;
          } else {
            nextPersisted = writeLeanWorkflowState(resolved.cwd, {
              stage: 'S0_DISCOVER',
              updatedAt: at,
              rewound: true,
              selectedTargets: [],
              excludedTargets: [],
              nextChoices: leanDefaultChoices('S0_DISCOVER'),
              history: [{ stage: 'S0_DISCOVER', note: scrubLeanField(input.note, 160) ?? 'Reset onboarding workflow', at }]
            });
          }
        } else {
          const reconciledBefore = reconcileLeanWorkflowState(existing, factsBefore);
          const currentStage = reconciledBefore.stage;
          const currentRank = LEAN_STAGE_META[currentStage].rank;
          let targetStage: LeanWorkflowStage;
          if (isValidLeanStage(input.targetStage) && LEAN_STAGE_META[input.targetStage].rank < currentRank) {
            targetStage = input.targetStage;
          } else if (currentStage === 'COMPLETED' || currentStage === 'S5_MEMBER_VERIFY') {
            targetStage = 'S4_APPROVE';
          } else {
            targetStage = LEAN_STAGE_ORDER[Math.max(0, currentRank - 1)] ?? 'S0_DISCOVER';
          }
          nextPersisted = writeLeanWorkflowState(resolved.cwd, {
            ...(existing ?? {}),
            stage: targetStage,
            updatedAt: at,
            rewound: true,
            selectedTargets: existing?.selectedTargets ?? [],
            excludedTargets: existing?.excludedTargets ?? [],
            nextChoices: leanDefaultChoices(targetStage),
            history: [
              ...(existing?.history ?? []),
              { stage: targetStage, note: scrubLeanField(input.note, 160) ?? `Rewound from ${currentStage} to ${targetStage}`, at }
            ].slice(-MAX_WORKFLOW_HISTORY_ENTRIES)
          });
        }

        const factsAfter = computeSubjectWorkflowRuntimeFacts(resolved.cwd, input.subject);
        const reconciled = reconcileLeanWorkflowState(nextPersisted, factsAfter);
        supersedePendingApprovals(input.subject, 'workflow-rewound');
        return Object.freeze({
          ok: true as const,
          payload: Object.freeze({
            ok: true as const,
            status: 'ok' as const,
            trusted: true as const,
            ...(resolved.workspaceId ? { workspaceId: resolved.workspaceId } : {}),
            cwd: resolved.cwd,
            installed: factsAfter.installed,
            workflow: reconciled
          })
        });
      } catch (err) {
        return Object.freeze({
          ok: false as const,
          status: 400,
          error: Object.freeze({
            code: 'invalid-data',
            message: err instanceof Error ? err.message : 'Failed to update workflow state'
          })
        });
      }
    };

    const upsertWorkflowTarget = (
      workspaceCwd: string,
      target: Readonly<{
        label: string;
        platform?: string;
        baseUrl?: string;
        status: LeanWorkflowTargetStatus;
      }>,
      options?: Readonly<{ stage?: LeanWorkflowStage; note?: string; advanceOnly?: boolean }>
    ): void => {
      if (!workspaceCwd || !fsOps.existsSync(workspaceCwd)) return;
      try {
        const checked = canonicalizeExistingDirectoryCwd(workspaceCwd);
        if (!checked.ok) return;
        const canonicalCwd = checked.canonicalCwd;
        const existing = readLeanWorkflowState(canonicalCwd);
        const at = nowIso();
        const cleanBaseUrl = sanitizeLeanBaseUrl(target.baseUrl);
        const cleanLabel = scrubLeanField(target.label, 64) ?? extractNormalizedOriginHost(cleanBaseUrl) ?? 'target';
        const cleanPlatform = scrubLeanField(target.platform, 64);
        const cleanStatus = normalizeLeanTargetStatus(target.status);
        const incomingItem: LeanWorkflowTarget = Object.freeze({
          label: cleanLabel,
          ...(cleanPlatform ? { platform: cleanPlatform } : {}),
          ...(cleanBaseUrl ? { baseUrl: cleanBaseUrl } : {}),
          status: cleanStatus
        });
        const mergedTargets = mergeLeanTargetsByOriginHost(
          existing?.selectedTargets ?? [],
          [incomingItem],
          existing?.excludedTargets ?? []
        );
        const baseStage: LeanWorkflowStage = existing?.stage ?? 'S0_DISCOVER';
        const requestedStage: LeanWorkflowStage = options?.stage ?? 'S1_PROBE';
        const nextStage: LeanWorkflowStage =
          options?.advanceOnly !== false
            ? LEAN_STAGE_META[requestedStage].rank >= LEAN_STAGE_META[baseStage].rank
              ? requestedStage
              : baseStage
            : requestedStage;
        const noteText = scrubLeanField(options?.note, 160) ?? `Updated target ${cleanLabel} (${cleanStatus})`;
        writeLeanWorkflowState(canonicalCwd, {
          ...(existing ?? {}),
          stage: nextStage,
          updatedAt: at,
          selectedTargets: mergedTargets,
          excludedTargets: existing?.excludedTargets ?? [],
          nextChoices: nextStage !== baseStage || !existing ? leanDefaultChoices(nextStage) : existing.nextChoices,
          history: [...(existing?.history ?? []), { stage: nextStage, note: noteText, at }].slice(-MAX_WORKFLOW_HISTORY_ENTRIES)
        });
        notifyBridge(Object.freeze({ kind: 'data-changed', subject: activeSubject }));
      } catch {
        /* non-fatal workflow target checkpoint */
      }
    };

    const advanceWorkshopWorkflowOnInstall = (manifest: TrustedAssetPackageManifest, explicitWorkspaceCwd?: string): void => {
      const candidateCwds: string[] = [];
      if (explicitWorkspaceCwd && fsOps.existsSync(explicitWorkspaceCwd) && isTrustedWorkshopWorkspaceCwd(explicitWorkspaceCwd)) {
        const checked = canonicalizeExistingDirectoryCwd(explicitWorkspaceCwd);
        if (checked.ok) candidateCwds.push(checked.canonicalCwd);
      } else {
        const primary = resolvePrimaryWorkshopCwdForSummary();
        if (fsOps.existsSync(primary) && isTrustedWorkshopWorkspaceCwd(primary)) {
          const hasExistingProgress =
            fsOps.existsSync(pathOps.join(primary, WORKSHOP_WORKFLOW_DIR, WORKSHOP_WORKFLOW_FILE)) ||
            fsOps.existsSync(pathOps.join(primary, 'manifest.json'));
          if (hasExistingProgress) candidateCwds.push(primary);
        }
      }
      if (candidateCwds.length === 0) return;
      const at = nowIso();
      const incomingTargets: LeanWorkflowTarget[] = manifest.topology.map(inst => {
        const baseUrl = sanitizeLeanBaseUrl(asRecord(inst.scopeConfig)?.baseUrl);
        return Object.freeze({
          label: inst.label || inst.sourceInstanceId,
          platform: inst.pluginId,
          ...(baseUrl ? { baseUrl } : {}),
          status: 'selected' as const
        });
      });
      for (const wsCwd of candidateCwds) {
        try {
          const existing = readLeanWorkflowState(wsCwd);
          const mergedTargets = mergeLeanTargetsByOriginHost(
            existing?.selectedTargets ?? [],
            incomingTargets,
            existing?.excludedTargets ?? []
          );
          writeLeanWorkflowState(wsCwd, {
            ...(existing ?? {}),
            stage: 'S5_MEMBER_VERIFY',
            updatedAt: at,
            rewound: false,
            selectedTargets: mergedTargets,
            excludedTargets: existing?.excludedTargets ?? [],
            nextChoices: leanDefaultChoices('S5_MEMBER_VERIFY'),
            history: [
              ...(existing?.history ?? []),
              {
                stage: 'S5_MEMBER_VERIFY',
                note: `Approved and installed ${manifest.packageId}@${manifest.packageVersion}`,
                at
              }
            ].slice(-MAX_WORKFLOW_HISTORY_ENTRIES)
          });
        } catch {
          /* ignore non-fatal checkpoint sync failure */
        }
      }
    };
    const recordSeenReceipt = (subject: string | undefined, targetKey: string, revision?: number, explicitReceipt?: string) => {
      if (closed) return Object.freeze({ ok: false, error: 'Host closed' });
      const subj = subject ?? activeSubject, g = getActiveGrant(subj);
      if (!g) return Object.freeze({ ok: false, error: 'Subject not authorized' });
      const res = businessContext.recordSeenReceipt(subj, g.accessEpoch, g.generation, targetKey, revision);
      if (!res.ok) return Object.freeze({ ok: false, error: res.error.message ?? res.error.code });
      notifyBridge(Object.freeze({ kind: 'seen', subject: subj, receipt: explicitReceipt ?? `${targetKey}@${res.value.seenRevision}` }));
      return Object.freeze({ ok: true, seenRevision: res.value.seenRevision });
    };
    const leaveSpaceBase = (subject: string) => {
      if (typeof foundationExt.clearSubjectViewerIdentity === 'function') {
        try { foundationExt.clearSubjectViewerIdentity(subject); } catch (e) { void e; }
      }
      fallbackViewerIdentities.delete(subject);
      businessContext.leaveSpace(subject);
      syncRunner.clearSubjectSourceSyncState(subject);
      clearSubjectCookies(subject);
      clearSubjectCandidateProbeCredentials(subject);
      supersedePendingApprovals(subject, 'revoked');
      void Promise.resolve(activeWorkshopExtension?.headlessAuthBridge?.cancelQrSessionsForSubject?.(subject, 'revoked')).catch(() => undefined);
    };
    const leaveSpaceSync = (subject = activeSubject) => { leaveSpaceBase(subject); lifecycle.purgeSubjectBrowserProfileSync(subject); notifyBridge(Object.freeze({ kind: 'revoked', subject })); };
    const leaveSpaceAsync = async (subject = activeSubject) => { leaveSpaceBase(subject); await lifecycle.purgeSubjectBrowserProfileAsync(subject); notifyBridge(Object.freeze({ kind: 'revoked', subject })); };

    const isLocalProbeHost = (host: string): boolean => {
      const clean = host.toLowerCase().split(':')[0] ?? '';
      return clean === '127.0.0.1' || clean === 'localhost' || clean === '::1';
    };

    const buildLocalScanProbeHints = (): readonly ParsedPlatformHint[] => {
      const envUrl = (key: string): string | undefined => {
        const val = process.env[key]?.trim();
        return val && /^https?:\/\//i.test(val) ? val.replace(/\/+$/, '') : undefined;
      };
      return Object.freeze([
        Object.freeze({ pluginId: 'public.github', sourceInstanceId: 'github-main', displayName: 'GitHub 代码与事项', baseUrl: envUrl('WORKNERVE_GITHUB_URL') ?? 'https://github.com', authMode: 'token' as const, capabilities: Object.freeze(['requirements.read', 'code.read']) }),
        Object.freeze({ pluginId: 'public.gitlab', sourceInstanceId: 'gitlab-main', displayName: 'GitLab 代码仓', baseUrl: envUrl('WORKNERVE_GITLAB_URL') ?? envUrl('GITLAB_URL') ?? 'https://gitlab.com', authMode: 'token' as const, capabilities: Object.freeze(['code.read']) }),
        Object.freeze({ pluginId: 'public.jenkins', sourceInstanceId: 'jenkins-main', displayName: 'Jenkins 构建发布', baseUrl: envUrl('WORKNERVE_JENKINS_URL') ?? envUrl('JENKINS_URL') ?? 'http://127.0.0.1:8080', authMode: 'token' as const, capabilities: Object.freeze(['deployments.read']) }),
        Object.freeze({ pluginId: 'public.confluence', sourceInstanceId: 'confluence-main', displayName: 'Confluence 知识库', baseUrl: envUrl('WORKNERVE_CONFLUENCE_URL') ?? envUrl('CONFLUENCE_URL') ?? 'http://127.0.0.1:8090', authMode: 'token' as const, capabilities: Object.freeze(['requirements.read']) }),
        Object.freeze({ pluginId: 'public.mattermost', sourceInstanceId: 'mattermost-main', displayName: 'Mattermost 协作频道', baseUrl: envUrl('WORKNERVE_MATTERMOST_URL') ?? envUrl('MATTERMOST_URL') ?? 'http://127.0.0.1:8065', authMode: 'token' as const, capabilities: Object.freeze(['tasks.read']) })
      ]);
    };

    const capabilitiesForTopology = (inst: SourceTopologyInstance, hints?: readonly ParsedPlatformHint[]): readonly string[] => {
      const matchedHint = hints?.find(h => h.sourceInstanceId === inst.sourceInstanceId || h.pluginId === inst.pluginId);
      if (matchedHint && matchedHint.capabilities.length > 0) return matchedHint.capabilities;
      const plugin = foundation.pluginRegistry.resolve(inst.pluginId, inst.pluginVersion);
      if (plugin) {
        const allowedOps = new Set(inst.allowedOperations);
        const caps = plugin.manifest.capabilities.filter(c => c.operationKeys.some(op => allowedOps.has(op))).map(c => c.key);
        if (caps.length > 0) return Object.freeze(caps);
      }
      return Object.freeze([...inst.allowedOperations]);
    };

    async function runInPlaceSetupPrompt(
      prompt: string,
      subject = activeSubject,
      _options?: Readonly<{ locale?: 'zh' | 'en' }>
    ): Promise<InPlaceSetupPromptOutcome> {
      if (closed) return Object.freeze({ handled: true as const, ok: false as const, reason: 'unavailable' as const });
      const targetSubject = subject || activeSubject;
      if (isExplicitlyRevoked(targetSubject)) return Object.freeze({ handled: true as const, ok: false as const, reason: 'revoked' as const });

      const installedPkg = foundation.assets.getEnterprisePackage();
      const hasInstalledEnterprise = Boolean(installedPkg);
      const activeGrant = getActiveGrant(targetSubject);
      if (hasInstalledEnterprise && !activeGrant) return Object.freeze({ handled: true as const, ok: false as const, reason: 'revoked' as const });

      const existingSources = [...topologyBySource.values()].map(inst => Object.freeze({
        sourceInstanceId: inst.sourceInstanceId,
        pluginId: inst.pluginId,
        displayName: inst.label || inst.sourceInstanceId,
        ...(deriveBaseUrlFromTopology(inst) ? { baseUrl: deriveBaseUrlFromTopology(inst) } : {})
      }));
      const analysis = analyzeSetupIntent(prompt, { hasInstalledEnterprise, existingSources });

      if (analysis.kind === 'none') {
        if (hasInstalledEnterprise) return Object.freeze({ handled: false as const });
        if (!workshopPluginActive) {
          return Object.freeze({
            handled: true as const, ok: true as const,
            answer: '尚未启用工作坊插件，暂无法生成新的企业连接方案。',
            setupCard: Object.freeze({
              kind: 'workshop-disabled' as const, headline: '尚未启用工作坊插件',
              platforms: Object.freeze([]), canApprove: false,
              nextStepHint: '请在 DSH 插件中启用「WorkNerve 企业工作坊」插件后重试，或点击「连接」使用已有团队连接包。'
            })
          });
        }
        return Object.freeze({
          handled: true as const, ok: true as const,
          answer: '请粘贴公司平台地址（如 GitLab / Jenkins / 需求门户），或点击下方按钮扫描本机或试用基础模板。',
          setupCard: Object.freeze({
            kind: 'local-scan' as const, headline: '开始连接你的企业研发空间',
            platforms: Object.freeze([]), canApprove: false,
            nextStepHint: '可直接输入平台 URL，或选择「扫描本机已登录平台」/「试用基础企业模板」。'
          })
        });
      }

      if (analysis.kind === 'scan-local') {
        const creds = foundation.listCredentialStatus(targetSubject);
        const expiredSet = new Set(syncRunner.snapshotSyncSchedule().expiredAuthSources);
        if (hasInstalledEnterprise && topologyBySource.size > 0) {
          const reachability = await reachabilityChecker.checkTopologyReachability({ force: true });
          const platforms: AskMapSetupPlatformItem[] = [];
          const needsLoginSourceIds: string[] = [];
          let detectedAuthCount = 0;
          for (const inst of topologyBySource.values()) {
            const reach = reachability[inst.sourceInstanceId];
            const reachable = reach ? reach.reachable : false;
            const hasValidCred = Boolean(creds[inst.sourceInstanceId]?.valid) && !expiredSet.has(inst.sourceInstanceId);
            const det = inst.authMode === 'token' && !hasValidCred ? await detectSingleTokenSourceCredential(inst) : undefined;
            if (det?.matched) detectedAuthCount += 1;
            const status: AskMapSetupPlatformItem['status'] = !reachable
              ? 'unreachable'
              : (inst.authMode === 'public' || hasValidCred)
                ? 'ready'
                : det?.matched
                  ? 'detected'
                  : 'needs-login';
            if (status === 'needs-login') needsLoginSourceIds.push(inst.sourceInstanceId);
            const baseUrl = deriveBaseUrlFromTopology(inst);
            platforms.push(Object.freeze({
              sourceInstanceId: inst.sourceInstanceId, pluginId: inst.pluginId, displayName: inst.label || inst.sourceInstanceId,
              ...(baseUrl ? { baseUrl } : {}), authMode: inst.authMode, reachable,
              ...(reach?.reason ? { reachabilityReason: reach.reason } : {}),
              localAuthDetected: Boolean(det?.matched || hasValidCred),
              ...(det?.matched ? { localAuthSource: det.channel } : hasValidCred ? { localAuthSource: 'stored-credential' } : {}),
              status, editableUrl: false, readCapabilities: capabilitiesForTopology(inst)
            }));
          }
          const readyCount = platforms.filter(p => p.status === 'ready' || p.status === 'detected').length;
          return Object.freeze({
            handled: true as const, ok: true as const,
            answer: `已完成本机扫描：${platforms.length} 个已配置平台中 ${readyCount} 个可用${detectedAuthCount > 0 ? `（新检测到 ${detectedAuthCount} 项本机凭据）` : ''}。`,
            setupCard: Object.freeze({
              kind: 'local-scan' as const, headline: '本机凭据与已配置平台扫描',
              platforms: Object.freeze(platforms),
              ...(installedPkg ? { packageId: installedPkg.manifest.packageId, packageVersion: installedPkg.manifest.packageVersion } : {}),
              canApprove: false, needsLoginSourceIds: Object.freeze(needsLoginSourceIds),
              ...(needsLoginSourceIds.length > 0 ? { nextStepHint: '可点击顶部「连接」一键自动复用本机凭据或完成登录。' } : {})
            })
          });
        }

        const probeHints = buildLocalScanProbeHints();
        const probeAssembly = buildSetupAssemblyInput({ kind: 'connect-urls', platforms: probeHints, rawUrls: Object.freeze([]), reason: 'local-scan-probe' });
        const probeReach = await createReachabilityChecker({ getTopology: () => probeAssembly.topology, nowIso }).checkTopologyReachability({ force: true });
        const detectedHints: ParsedPlatformHint[] = [];
        const platforms: AskMapSetupPlatformItem[] = [];
        const needsLoginSourceIds: string[] = [];

        for (const inst of probeAssembly.topology) {
          const hint = probeHints.find(h => h.sourceInstanceId === inst.sourceInstanceId);
          const det = inst.authMode === 'token' ? await detectSingleTokenSourceCredential(inst) : undefined;
          const reach = probeReach[inst.sourceInstanceId];
          const reachable = Boolean(reach?.reachable);
          const host = inst.allowedHosts[0] ?? '';
          const envConfigured = Boolean(hint && !['https://github.com', 'https://gitlab.com', 'http://127.0.0.1:8080', 'http://127.0.0.1:8090', 'http://127.0.0.1:8065'].includes(hint.baseUrl));
          const shouldInclude = Boolean(det?.matched) || (reachable && (isLocalProbeHost(host) || envConfigured));
          if (!shouldInclude || !hint) continue;
          detectedHints.push(hint);
          const status: AskMapSetupPlatformItem['status'] = det?.matched ? 'detected' : reachable ? 'needs-login' : 'unreachable';
          if (status === 'needs-login') needsLoginSourceIds.push(inst.sourceInstanceId);
          const baseUrl = deriveBaseUrlFromTopology(inst) ?? hint.baseUrl;
          platforms.push(Object.freeze({
            sourceInstanceId: inst.sourceInstanceId, pluginId: inst.pluginId, displayName: hint.displayName,
            baseUrl, authMode: inst.authMode, reachable,
            ...(reach?.reason ? { reachabilityReason: reach.reason } : {}),
            localAuthDetected: Boolean(det?.matched),
            ...(det?.matched ? { localAuthSource: det.channel } : {}),
            status, editableUrl: true, readCapabilities: hint.capabilities
          }));
        }

        let candidateDigest: string | undefined;
        let packageId: string | undefined;
        let packageVersion: string | undefined;
        if (workshopPluginActive && detectedHints.length > 0) {
          const scanAnalysis = Object.freeze({ kind: 'connect-urls' as const, platforms: Object.freeze(detectedHints), rawUrls: Object.freeze(detectedHints.map(h => h.baseUrl)), reason: 'local-scan-candidate' });
          const assembled = await assembleEnterpriseSubstrate(buildSetupAssemblyInput(scanAnalysis));
          if (assembled.ok) {
            candidateDigest = assembled.value.digest;
            packageId = assembled.value.manifest.packageId;
            packageVersion = assembled.value.manifest.packageVersion;
            lifecycle.stageSetupCandidate({ manifest: assembled.value.manifest, digest: assembled.value.digest, analysis: scanAnalysis, createdAt: nowIso() });
          }
        }

        if (platforms.length === 0) {
          return Object.freeze({
            handled: true as const, ok: true as const,
            answer: '未在本机检测到已登录的研发 CLI 凭据或可达本地服务，可直接输入公司平台地址或试用基础模板。',
            setupCard: Object.freeze({
              kind: 'local-scan' as const, headline: '本机环境扫描完成',
              platforms: Object.freeze([]), canApprove: false,
              nextStepHint: '粘贴公司 GitLab / Jenkins / 需求门户地址，或点击「试用基础企业模板」快速开始。'
            })
          });
        }
        const authCount = platforms.filter(p => p.localAuthDetected).length;
        const canApprove = Boolean(workshopPluginActive && candidateDigest && platforms.length > 0);
        return Object.freeze({
          handled: true as const, ok: true as const,
          answer: canApprove
            ? `已在本机检测到 ${platforms.length} 个平台（${authCount} 个已有本机凭据），确认后将立即启用并自动同步。`
            : `已在本机检测到 ${platforms.length} 个平台（${authCount} 个已有本机凭据），启用工作坊插件后即可一键接入。`,
          setupCard: Object.freeze({
            kind: 'local-scan' as const, headline: '本机已检测到的数据源',
            platforms: Object.freeze(platforms),
            ...(candidateDigest ? { candidateDigest } : {}),
            ...(packageId ? { packageId } : {}),
            ...(packageVersion ? { packageVersion } : {}),
            readOnlySummary: '纯只读接入，本地复用已检测凭据，不修改外部平台数据。',
            canApprove, needsLoginSourceIds: Object.freeze(needsLoginSourceIds),
            ...(canApprove ? { primaryActionLabel: '确认并启用连接' } : { nextStepHint: '请在 DSH 插件中启用「WorkNerve 企业工作坊」插件后重试，或点击「连接」使用已有团队连接包。' })
          })
        });
      }

      if (analysis.kind === 'starter-template' || analysis.kind === 'connect-urls' || analysis.kind === 'add-or-edit-source') {
        if (!workshopPluginActive) {
          return Object.freeze({
            handled: true as const, ok: true as const,
            answer: '当前尚未启用工作坊插件，无法生成或修改企业连接方案。',
            setupCard: Object.freeze({
              kind: 'workshop-disabled' as const, headline: '尚未启用工作坊插件',
              platforms: Object.freeze([]), canApprove: false,
              nextStepHint: '请在 DSH 插件中启用「WorkNerve 企业工作坊」插件后重试，或点击「连接」使用已有团队连接包。'
            })
          });
        }
        const assemblyInput = buildSetupAssemblyInput(analysis, {
          ...(installedPkg ? { existingManifest: installedPkg.manifest } : {}),
          ...(analysis.enterpriseName ? { enterpriseName: analysis.enterpriseName } : {})
        });
        const assembled = await assembleEnterpriseSubstrate(assemblyInput);
        if (!assembled.ok) {
          return Object.freeze({
            handled: true as const, ok: true as const,
            answer: `连接方案未通过校验（${assembled.error.message ?? assembled.error.code}），请检查输入的平台地址后重试。`,
            setupCard: Object.freeze({
              kind: 'candidate-preview' as const, headline: '连接方案校验未通过',
              platforms: Object.freeze([]), canApprove: false,
              nextStepHint: assembled.error.message ?? assembled.error.code
            })
          });
        }

        const manifest = assembled.value.manifest;
        const reachability = await createReachabilityChecker({ getTopology: () => manifest.topology, nowIso }).checkTopologyReachability({ force: true });
        const creds = foundation.listCredentialStatus(targetSubject);
        const expiredSet = new Set(syncRunner.snapshotSyncSchedule().expiredAuthSources);
        lifecycle.stageSetupCandidate({
          manifest, digest: assembled.value.digest, analysis,
          ...(analysis.enterpriseName ? { enterpriseName: analysis.enterpriseName } : {}),
          createdAt: nowIso()
        });

        const platforms: AskMapSetupPlatformItem[] = [];
        const needsLoginSourceIds: string[] = [];
        for (const inst of manifest.topology) {
          const reach = reachability[inst.sourceInstanceId];
          const reachable = Boolean(reach?.reachable);
          const hasStoredCred = Boolean(creds[inst.sourceInstanceId]?.valid) && !expiredSet.has(inst.sourceInstanceId);
          const isPlaceholderHost = (inst.allowedHosts[0] ?? '').toLowerCase().endsWith('.corp.internal');
          const det = inst.authMode === 'token' && !hasStoredCred && !isPlaceholderHost ? await detectSingleTokenSourceCredential(inst) : undefined;
          const localAuthDetected = Boolean(det?.matched || hasStoredCred);
          const status: AskMapSetupPlatformItem['status'] = !reachable
            ? 'unreachable'
            : (inst.authMode === 'public' || hasStoredCred)
              ? 'ready'
              : det?.matched
                ? 'detected'
                : 'needs-login';
          if (inst.authMode !== 'public' && !localAuthDetected) needsLoginSourceIds.push(inst.sourceInstanceId);
          const baseUrl = deriveBaseUrlFromTopology(inst);
          platforms.push(Object.freeze({
            sourceInstanceId: inst.sourceInstanceId, pluginId: inst.pluginId, displayName: inst.label || inst.sourceInstanceId,
            ...(baseUrl ? { baseUrl } : {}), authMode: inst.authMode, reachable,
            ...(reach?.reason ? { reachabilityReason: reach.reason } : {}),
            localAuthDetected,
            ...(det?.matched ? { localAuthSource: det.channel } : hasStoredCred ? { localAuthSource: 'stored-credential' } : {}),
            status, editableUrl: true, readCapabilities: capabilitiesForTopology(inst, analysis.platforms)
          }));
        }

        const reachableCount = platforms.filter(p => p.reachable === true).length;
        const isStarter = analysis.kind === 'starter-template';
        const answer = isStarter
          ? `已生成包含 ${platforms.length} 个平台的基础企业模板（${reachableCount} 个当前可达），可直接调整地址后确认启用。`
          : `已生成包含 ${platforms.length} 个平台的企业连接方案（${reachableCount} 个当前可达），确认后将立即启用并在后台自动同步。`;

        return Object.freeze({
          handled: true as const, ok: true as const, answer,
          setupCard: Object.freeze({
            kind: isStarter ? ('starter-template' as const) : ('candidate-preview' as const),
            headline: isStarter ? '基础企业连接模板' : analysis.kind === 'add-or-edit-source' ? '更新企业数据源方案' : '企业连接方案预览',
            platforms: Object.freeze(platforms),
            candidateDigest: assembled.value.digest,
            packageId: manifest.packageId, packageVersion: manifest.packageVersion,
            ...(analysis.enterpriseName ? { enterpriseName: analysis.enterpriseName } : {}),
            readOnlySummary: '纯只读接入，不修改外部平台数据；确认后本地持久化并自动后台同步。',
            canApprove: true, needsLoginSourceIds: Object.freeze(needsLoginSourceIds),
            primaryActionLabel: '确认并启用连接'
          })
        });
      }

      // diagnose-connection
      if (!hasInstalledEnterprise || topologyBySource.size === 0) {
        return Object.freeze({
          handled: true as const, ok: true as const,
          answer: '当前尚未安装企业连接包，暂无已配置数据源可诊断。',
          setupCard: Object.freeze({
            kind: workshopPluginActive ? ('local-scan' as const) : ('workshop-disabled' as const),
            headline: '尚未配置企业数据源', platforms: Object.freeze([]), canApprove: false,
            nextStepHint: workshopPluginActive
              ? '请先输入公司平台地址、扫描本机已登录平台，或试用基础企业模板。'
              : '请在 DSH 插件中启用「WorkNerve 企业工作坊」插件，或点击「连接」加载已有团队连接包。'
          })
        });
      }

      const [reachability, onboarding] = await Promise.all([
        reachabilityChecker.checkTopologyReachability({ force: true }),
        Promise.resolve(buildOnboardingPayload(targetSubject))
      ]);
      const capRes = activeGrant ? businessContext.capabilities(targetSubject, activeGrant.accessEpoch, activeGrant.generation) : undefined;
      const healthBySource = new Map((capRes?.ok ? capRes.value.runtimeHealth.sources : []).map(s => [s.sourceInstanceId, s]));
      const onboardingBySource = new Map((onboarding.ok ? onboarding.checklist.items : []).map(it => [it.sourceInstanceId, it]));
      const expiredSet = new Set(syncRunner.snapshotSyncSchedule().expiredAuthSources);
      const platforms: AskMapSetupPlatformItem[] = [];
      const needsLoginSourceIds: string[] = [];

      for (const inst of topologyBySource.values()) {
        const reach = reachability[inst.sourceInstanceId];
        const reachable = reach ? reach.reachable : false;
        const obItem = onboardingBySource.get(inst.sourceInstanceId);
        const health = healthBySource.get(inst.sourceInstanceId);
        const needsLogin = expiredSet.has(inst.sourceInstanceId) || obItem?.status === 'action-required';
        const status: AskMapSetupPlatformItem['status'] = !reachable ? 'unreachable' : needsLogin ? 'needs-login' : 'ready';
        if (status === 'needs-login') needsLoginSourceIds.push(inst.sourceInstanceId);
        const reason = !reachable
          ? (reach?.reason ?? '服务不可达')
          : needsLogin
            ? (expiredSet.has(inst.sourceInstanceId) ? '登录会话已过期，需重新登录' : (obItem?.guidance ?? '需要配置个人凭据'))
            : (health?.reason ?? undefined);
        const baseUrl = deriveBaseUrlFromTopology(inst);
        platforms.push(Object.freeze({
          sourceInstanceId: inst.sourceInstanceId, pluginId: inst.pluginId, displayName: inst.label || inst.sourceInstanceId,
          ...(baseUrl ? { baseUrl } : {}), authMode: inst.authMode, reachable,
          ...(reason ? { reachabilityReason: reason } : {}),
          status, editableUrl: false, readCapabilities: capabilitiesForTopology(inst)
        }));
      }

      const readyCount = platforms.filter(p => p.status === 'ready').length;
      const unreachableCount = platforms.filter(p => p.status === 'unreachable').length;
      const loginCount = needsLoginSourceIds.length;
      return Object.freeze({
        handled: true as const, ok: true as const,
        answer: `已诊断 ${platforms.length} 个数据源：${readyCount} 个就绪，${loginCount} 个需登录，${unreachableCount} 个不可达。`,
        setupCard: Object.freeze({
          kind: 'installed-ready' as const, headline: '企业数据源连接诊断',
          platforms: Object.freeze(platforms),
          ...(installedPkg ? { packageId: installedPkg.manifest.packageId, packageVersion: installedPkg.manifest.packageVersion } : {}),
          canApprove: false, needsLoginSourceIds: Object.freeze(needsLoginSourceIds),
          ...(loginCount > 0 ? { nextStepHint: '可点击顶部「连接」完成凭据配置或续期登录。' } : unreachableCount > 0 ? { nextStepHint: '请确认内网服务地址与端口可达，或直接输入新地址更新数据源。' } : {})
        })
      });
    }

    async function applyStagedSetupCandidate(params: Readonly<{
      candidateDigest: string;
      subject?: string;
      editedUrls?: Readonly<Record<string, string>>;
      enterpriseName?: string;
    }>): Promise<ApplySetupCandidateResult> {
      if (closed) return Object.freeze({ ok: false as const, status: 503, error: Object.freeze({ code: 'unavailable', message: 'Host closed' }) });
      const targetSubject = params.subject || activeSubject;
      if (isExplicitlyRevoked(targetSubject)) {
        return Object.freeze({ ok: false as const, status: 403, error: Object.freeze({ code: 'revoked', message: `Subject ${targetSubject} is explicitly revoked` }) });
      }
      const digest = params.candidateDigest.trim();
      const staged = lifecycle.getStagedSetupCandidate(digest);
      if (!staged) {
        return Object.freeze({ ok: false as const, status: 404, error: Object.freeze({ code: 'not-found', message: 'Staged setup candidate not found or expired' }) });
      }

      let manifest = staged.manifest;
      let manifestDigest = staged.digest;
      const hasEditedUrls = Boolean(params.editedUrls && Object.keys(params.editedUrls).length > 0);
      const nextEnterpriseName = params.enterpriseName?.trim() || staged.enterpriseName;
      if (hasEditedUrls || nextEnterpriseName !== staged.enterpriseName) {
        const installedPkg = foundation.assets.getEnterprisePackage();
        const rebuiltInput = buildSetupAssemblyInput(staged.analysis, {
          ...(installedPkg ? { existingManifest: installedPkg.manifest } : {}),
          ...(nextEnterpriseName ? { enterpriseName: nextEnterpriseName } : {}),
          ...(hasEditedUrls ? { editedUrls: params.editedUrls } : {})
        });
        const assembled = await assembleEnterpriseSubstrate(rebuiltInput);
        if (!assembled.ok) {
          return Object.freeze({ ok: false as const, status: 400, error: Object.freeze({ code: assembled.error.code, message: assembled.error.message ?? assembled.error.code }) });
        }
        manifest = assembled.value.manifest;
        manifestDigest = assembled.value.digest;
      }

      if (!getActiveGrant(targetSubject)) {
        foundation.grant(targetSubject);
        activeSubject = targetSubject;
        knownSubjects.add(targetSubject);
        notifyBridge(Object.freeze({ kind: 'granted', subject: targetSubject }));
      }

      const approvedBy = `owner:${targetSubject}`;
      const outcome = await lifecycle.approveAndPackageAdapter({
        manifest, approvedDigest: manifestDigest, approvedBy, subject: targetSubject,
        packageAsPlugin: true, registerInProfile: true
      });
      if (!outcome.ok) {
        return Object.freeze({ ok: false as const, status: 400, error: Object.freeze({ code: outcome.error.code, message: outcome.error.message }) });
      }

      lifecycle.deleteStagedSetupCandidate(digest);
      seedCandidateProbeCredentialsForManifest(manifest, targetSubject);
      advanceWorkshopWorkflowOnInstall(manifest);
      await syncRunner.detectLocalAuthForSubject(targetSubject, { apply: true, overwrite: false });
      syncRunner.ensureAutoBackgroundSync(targetSubject, { runNow: true, force: true });
      notifyBridge(Object.freeze({ kind: 'data-changed', subject: targetSubject }));

      const onboarding = buildOnboardingPayload(targetSubject);
      const statusBySource = new Map((onboarding.ok ? onboarding.checklist.items : []).map(it => [it.sourceInstanceId, it.status]));
      const needsLoginSourceIds = onboarding.ok
        ? onboarding.checklist.items.filter(it => it.status === 'action-required').map(it => it.sourceInstanceId)
        : [];
      const installedSources = manifest.topology.map(inst => Object.freeze({
        sourceInstanceId: inst.sourceInstanceId,
        pluginId: inst.pluginId,
        label: inst.label,
        authMode: inst.authMode,
        baseUrl: deriveBaseUrlFromTopology(inst) ?? null,
        status: (statusBySource.get(inst.sourceInstanceId) ?? (inst.authMode === 'public' ? 'ready' : 'action-required')) as 'ready' | 'action-required'
      }));

      return Object.freeze({
        ok: true as const,
        packageId: outcome.data.packageId,
        packageVersion: outcome.data.packageVersion,
        manifestDigest: outcome.data.digest,
        needsLoginSourceIds: Object.freeze(needsLoginSourceIds),
        installedSources: Object.freeze(installedSources)
      });
    }

    async function executeNativeCommand(choice: EnterpriseIntent): Promise<string> {
      if (choice.action === 'skills') return renderChatLines(formatSkillsLines(activeSkillsDiscovery));
      if (choice.action === 'status') {
        const st = buildStatusPayload(activeSubject);
        return renderChatLines([
          `企业工作坊状态（主体 ${st.activeSubject}，授权=${st.grant.active ? '有效' : '未授权/已撤权'}）`,
          st.enterprisePackage ? `企业基板：${st.enterprisePackage.packageId}@${st.enterprisePackage.packageVersion}（摘要 ${st.enterprisePackage.digest.slice(0, 19)}...，实例 ${st.enterprisePackage.topologyCount} 个）` : '企业基板：尚未安装',
          `预装技能：${st.skills.count} 个（${st.skills.names.join('、')}）`,
          `绑定实例：${st.boundInstances.length} 个 · 持久化检查点：${st.checkpoints.length} 条`
        ]);
      }
      if (choice.action === 'onboarding') {
        const ob = buildOnboardingPayload(activeSubject);
        return renderChatLines(ob.ok ? formatOnboardingLines(ob.checklist) : [`引导不可用：${ob.error.message}`]);
      }
      if (choice.action === 'standards') {
        const r = readAuthorizedAssets(activeSubject);
        return renderChatLines(r.ok ? formatStandardsLines(r.assets) : [`已拒绝读取企业规范（${r.error.code}）：当前主体授权无效或已撤销。`]);
      }
      if (choice.action === 'todo') {
        const r = readAuthorizedGraph(activeSubject);
        return renderChatLines(r.ok ? formatTodoLines(r.graph) : [`已拒绝读取待办与交付图（${r.error.code}）：当前主体授权无效或已撤销。`]);
      }
      if (choice.action === 'layers') {
        const r = readAuthorizedLayers(activeSubject);
        return renderChatLines(r.ok ? [`自定义工作台图层（共 ${r.layers.length} 个）`, ...r.layers.map(l => `[${l.scope}/${l.presentation}${l.visible ? '/显示' : '/隐藏'}] ${l.title} (${l.layerId}) · 命中 ${l.itemCount} 项`)] : [`已拒绝读取自定义图层（${r.error.code}）：当前主体授权无效或已撤销。`]);
      }
      if (choice.action === 'check') {
        const r = await syncRunner.runCheckForSubject(activeSubject);
        if (!r.ok) return renderChatLines([`连接探测已拒绝（${r.error.code}）：${r.error.message}`]);
        return renderChatLines([`连接与版本探测（${r.results.length} 个实例，全部正常=${String(r.allOk)}）`, ...r.results.map(it => it.ok ? `${String(it.sourceInstanceId)}：ok · serverVersion=${String(it.serverVersion ?? 'unknown')} · versionDrift=${String(it.versionDrift)}` : `${String(it.sourceInstanceId)}：失败 (${String(asRecord(it.error)?.code ?? 'error')}) ${String(asRecord(it.error)?.message ?? '')}`)]);
      }
      if (choice.action === 'sync') {
        const r = await syncRunner.runSyncForSubject(activeSubject, { force: true });
        if (!r.ok) return renderChatLines([`同步已拒绝（${r.error.code}）：${r.error.message}`]);
        const lines = [`只读同步完成并已持久化到 SQLite/WAL（成功 ${r.results.filter(x => x.ok === true).length}/${r.results.length}，检查点 ${r.checkpoints.length} 条）`];
        if (r.summary) lines.push(`已同步：需求 ${r.summary.requirements}，独立待办 ${r.summary.standaloneTasks}，关联任务 ${r.summary.linkedTasks}，代码活动 ${r.summary.codeActivities}，构建记录 ${r.summary.deliveryRecords}，多跳链 ${r.summary.multiHopChains}`);
        return renderChatLines(lines);
      }
      return renderChatLines(formatHelpLines());
    }

    async function handleOperatorCommand(cmd: string, rawPayload: unknown) {
      const payload = asRecord(rawPayload) ?? {}, subject = asNonEmptyString(payload.subject) ?? activeSubject;
      const ok = <T>(data: T) => ({ ok: true as const, data }), err = (code: string, message: string) => ({ ok: false as const, error: { code, message } });
      const wrap = <T extends { ok: boolean; error?: any }>(r: T) => r.ok ? ok(r) : { ok: false as const, error: r.error };
      switch (cmd) {
        case 'status': return ok(buildStatusPayload(subject));
        case 'metrics': return ok(snapshotMetrics());
        case 'onboarding': return wrap(buildOnboardingPayload(subject, asRecord(payload.cliTools) as Readonly<Record<string, LocalCliProbeStatus>> | undefined));
        case 'install-substrate': {
          const manifest = payload.manifest as TrustedAssetPackageManifest | undefined, approvedDigest = asNonEmptyString(payload.approvedDigest), approvedBy = asNonEmptyString(payload.approvedBy), approvedAt = asNonEmptyString(payload.approvedAt) ?? nowIso();
          if (!manifest || typeof manifest !== 'object') return err('invalid-data', 'Missing manifest object');
          if (!approvedDigest || !isValidSha256Digest(approvedDigest)) return err('forbidden', 'Valid external SHA-256 approvedDigest is required');
          if (!approvedBy || FORBIDDEN_APPROVER_RE.test(approvedBy)) return err('forbidden', 'External human approvedBy is required (agent self-approval forbidden)');
          const secretHit = findForbiddenSecretPath(manifest);
          if (secretHit) return err('invalid-data', `Forbidden secret in manifest at ${secretHit}`);
          const valid = validateAssetPackageManifest(manifest);
          if (!valid.ok) return err('invalid-data', valid.path ? `${valid.reason} at ${valid.path}` : valid.reason);
          const sdkCheck = checkAdapterSdkCompatibility(asNonEmptyString(payload.worknerveSdkRange) ?? manifest.sdkVersion);
          if (!sdkCheck.compatible) {
            return err(
              'incompatible-sdk',
              sdkCheck.reason ?? `Adapter 需要更高版本的 @worknerve/dsh-plugin SDK (要求 ${sdkCheck.requiredRange}，当前 ${sdkCheck.hostVersion})，请先升级主插件`
            );
          }
          const installed = await foundation.installAssetPackage(manifest, { approvedDigest, approvedBy, approvedAt });
          if (!installed.ok) return { ok: false as const, error: installed.error };
          const at = nowIso();
          const addressedGroups = new Set<string>([
            ...manifest.semantics.map(s => s.groupKey),
            ...manifest.correlationRules.map(r => r.groupKey),
            ...manifest.authorities.map(a => a.groupKey),
            ...(manifest.customModules ?? []).map(m => m.groupKey),
            ...(installed.value.revisionImpact?.affectedGroups ?? [])
          ]);
          const transitions = evaluateKnowledgeGuardTransition(foundation.listQuarantines(), {
            kind: 'package-installed',
            packageId: manifest.packageId,
            packageVersion: manifest.packageVersion,
            digest: installed.value.installed.digest,
            addressedGroups,
            at
          });
          const pendingQuarantines: string[] = [];
          for (const t of transitions) {
            if (foundation.markQuarantinePendingVerification(t.groupKey, at)) pendingQuarantines.push(t.groupKey);
          }
          lifecycle.archiveApprovedManifest(manifest, { approvedDigest: installed.value.installed.digest, approvedBy, approvedAt }, lifecycle.latestValidationReportByDigest.get(installed.value.installed.digest));
          const rebindResult = await lifecycle.rebindInstalledPackagesAsync();
          seedCandidateProbeCredentialsForManifest(manifest, subject);
          advanceWorkshopWorkflowOnInstall(manifest);
          syncRunner.ensureAutoBackgroundSync(activeSubject, { runNow: false });
          notifyBridge(Object.freeze({ kind: 'data-changed', subject: activeSubject }));
          const rec = installed.value.installed;
          return ok(Object.freeze({ packageId: rec.manifest.packageId, packageVersion: rec.manifest.packageVersion, digest: rec.digest, approvedBy: rec.approval.approvedBy, approvedAt: rec.approval.approvedAt, boundInstanceCount: bindingsByInstance.size, pendingQuarantines: Object.freeze(pendingQuarantines), clearedQuarantines: Object.freeze([]), ...(installed.value.revisionImpact ? { revisionImpact: installed.value.revisionImpact } : {}), ...(rebindResult.warnings.length > 0 ? { warnings: rebindResult.warnings } : {}) }));
        }
        case 'grant': {
          const target = asNonEmptyString(payload.subject);
          if (!target) return err('invalid-data', 'Missing subject');
          const g = foundation.grant(target); activeSubject = target; knownSubjects.add(target);
          syncRunner.ensureAutoBackgroundSync(target, { runNow: false });
          notifyBridge(Object.freeze({ kind: 'granted', subject: target }));
          return ok(Object.freeze({ subject: target, active: true, accessEpoch: g.accessEpoch, generation: g.generation }));
        }
        case 'revoke': {
          const target = asNonEmptyString(payload.subject);
          if (!target) return err('invalid-data', 'Missing subject');
          await leaveSpaceAsync(target);
          return ok(Object.freeze({ subject: target, active: false, revoked: true }));
        }
        case 'set-token': {
          const target = asNonEmptyString(payload.subject), sid = asNonEmptyString(payload.sourceInstanceId), secret = asNonEmptyString(payload.secret);
          if (!target || !sid || !secret) return err('invalid-data', 'set-token requires subject, sourceInstanceId, and secret');
          // T1-10: Re-grant owner session cleanly when an authenticated owner submits fresh credentials
          // (e.g. after RESET_LOCAL_DATA), preventing permanent 403 lockout.
          let regranted = false;
          if (!getActiveGrant(target)) {
            foundation.grant(target);
            knownSubjects.add(target);
            regranted = true;
            notifyBridge(Object.freeze({ kind: 'granted', subject: target }));
          }
          foundation.setCredential(target, sid, { mode: 'token', secret }); syncRunner.clearSourceSyncBackoff(target, sid);
          return ok(Object.freeze({ subject: target, sourceInstanceId: sid, mode: 'token', stored: true, ...(regranted ? { regranted: true } : {}) }));
        }
        case 'set-cookie': {
          const target = asNonEmptyString(payload.subject), sid = asNonEmptyString(payload.sourceInstanceId), ch = asNonEmptyString(payload.cookieHeader), exp = asNonEmptyString(payload.expiresAt);
          if (!target || !sid || !ch || !exp || !Number.isFinite(Date.parse(exp))) return err('invalid-data', 'set-cookie requires subject, sourceInstanceId, cookieHeader, and valid ISO expiresAt');
          let regranted = false;
          if (!getActiveGrant(target)) {
            foundation.grant(target);
            knownSubjects.add(target);
            regranted = true;
            notifyBridge(Object.freeze({ kind: 'granted', subject: target }));
          }
          foundation.setCredential(target, sid, { mode: 'browser-session', cookieHeader: ch, expiresAt: exp }); syncRunner.clearSourceSyncBackoff(target, sid);
          return ok(Object.freeze({ subject: target, sourceInstanceId: sid, mode: 'browser-session', expiresAt: exp, stored: true, ...(regranted ? { regranted: true } : {}) }));
        }
        case 'check': return wrap(await syncRunner.runCheckForSubject(subject));
        case 'sync': return wrap(await syncRunner.runSyncForSubject(subject, { force: payload.force !== false, reconcileBaseline: payload.reconcileBaseline === true }));
        case 'graph': return wrap(readAuthorizedGraph(subject));
        case 'layers': return wrap(readAuthorizedLayers(subject));
        case 'standards': return wrap(readAuthorizedAssets(subject));
        case 'set-layer': {
          const g = getActiveGrant(subject), spec = payload.layer as CustomLayerSpec | undefined;
          if (!g) return err('revoked', `Subject ${subject} is revoked or not authorized`);
          if (!spec) return err('invalid-data', 'Missing layer spec');
          const saved = foundation.upsertPersonalLayer(subject, g.accessEpoch, g.generation, spec);
          if (!saved.ok) return { ok: false as const, error: saved.error };
          notifyBridge(Object.freeze({ kind: 'layers-changed', subject })); return ok(saved.value);
        }
        case 'delete-layer': {
          const g = getActiveGrant(subject), lid = asNonEmptyString(payload.layerId);
          if (!g) return err('revoked', `Subject ${subject} is revoked or not authorized`);
          if (!lid) return err('invalid-data', 'Missing layerId');
          const del = foundation.deletePersonalLayer(subject, g.accessEpoch, g.generation, lid);
          if (!del.ok) return { ok: false as const, error: del.error };
          notifyBridge(Object.freeze({ kind: 'layers-changed', subject })); return ok(del.value);
        }
        case 'preview-candidate': { const mp = asNonEmptyString(payload.manifestPath); return mp ? previewCandidateManifestWithSupersede(mp, subject) : err('invalid-data', 'Missing manifestPath'); }
        case 'renew-cookie': { const sid = asNonEmptyString(payload.sourceInstanceId); return sid ? syncRunner.renewAuthBCookieForSource({ subject, sourceInstanceId: sid, ...(asNonEmptyString(payload.url) ? { url: asNonEmptyString(payload.url) } : {}), ...(asNonEmptyString(payload.loginUrl) ? { loginUrl: asNonEmptyString(payload.loginUrl) } : {}), headed: payload.headed === true }) : err('invalid-data', 'Missing sourceInstanceId'); }
        case 'set-sync-schedule': return ok(syncRunner.updateSyncSchedule(typeof payload.intervalSec === 'number' ? payload.intervalSec : Number(payload.intervalSec ?? 0), { explicit: true }));
        case 'plan-update': {
          const ent = foundation.assets.getEnterprisePackage(), next = payload.nextManifest as TrustedAssetPackageManifest | undefined;
          if (!ent) return err('not-installed', 'No installed enterprise substrate baseline');
          if (!next || typeof next !== 'object') return err('invalid-data', 'Missing nextManifest');
          const valid = validateAssetPackageManifest(next);
          return valid.ok ? ok(planUpdate(ent.manifest, next)) : err('invalid-data', valid.reason);
        }
        case 'mark-known-bad': { const d = asNonEmptyString(payload.digest); return d && isValidSha256Digest(d) ? ok(Object.freeze({ digest: d, marked: foundation.markDigestKnownBad(d, { revoked: true }) })) : err('invalid-data', 'Invalid SHA-256 digest'); }
        case 'validate-rollback': {
          const td = asNonEmptyString(payload.targetDigest);
          if (!td) return err('invalid-data', 'Missing targetDigest');
          const knownBad = new Set<string>(), active = foundation.assets.getEnterprisePackage();
          const history: RollbackHistoryEntry[] = foundation.listAssetHistory().map(r => { if (r.knownBad) knownBad.add(r.digest); return Object.freeze({ packageId: r.packageId, packageVersion: r.packageVersion, digest: r.digest, approvedBy: r.approvedBy, approvedAt: r.approvedAt, revoked: r.revoked, brokenInterpretation: r.knownBad }); });
          return ok(checkRollback(td, history, knownBad, active ? { currentDigest: active.digest, requiredPackageId: active.manifest.packageId } : undefined));
        }
        default: return err('unsupported', `Unknown operator command: ${cmd}`);
      }
    }

    const previewCandidateManifestWithSupersede: typeof lifecycle.previewCandidateManifest = async (
      manifestPath,
      subject,
      options
    ) => {
      supersedePendingApprovals(subject, 'new-candidate-preview');
      return lifecycle.previewCandidateManifest(manifestPath, subject, options);
    };

    const fetchCandidateSourceGet = async (
      req: Readonly<{ url: string; platformHint?: string; useStoredCredential?: boolean; timeoutMs?: number }>
    ): Promise<Readonly<{
      ok: boolean;
      status: number;
      contentType: string;
      bodyText: string;
      finalUrl: string;
      headers: Readonly<Record<string, string>>;
      usedCredential: boolean;
      hasStoredCredential: boolean;
      redirectedCrossHost?: boolean;
      error?: string;
    }>> => {
      let currentUrl: URL;
      try {
        currentUrl = new URL(req.url);
      } catch {
        return Object.freeze({ ok: false, status: 0, contentType: '', bodyText: '', finalUrl: req.url, headers: Object.freeze({}), usedCredential: false, hasStoredCredential: false, error: 'Invalid URL' });
      }
      if (currentUrl.protocol !== 'http:' && currentUrl.protocol !== 'https:') {
        return Object.freeze({ ok: false, status: 0, contentType: '', bodyText: '', finalUrl: currentUrl.href, headers: Object.freeze({}), usedCredential: false, hasStoredCredential: false, error: 'Only http/https URLs are permitted' });
      }
      const originHost = currentUrl.host.toLowerCase();
      // T1-02: Lookup using full URL (preserving subpath) so /gitlab and /jenkins never collide.
      const stored = findCandidateProbeCredential(activeSubject, currentUrl.href);
      const hasStoredCredential = Boolean(stored);
      const useCred = req.useStoredCredential !== false && Boolean(stored);
      const timeoutMs = Math.min(6_000, Math.max(500, typeof req.timeoutMs === 'number' && Number.isFinite(req.timeoutMs) ? req.timeoutMs : 6_000));
      const headers: Record<string, string> = { Accept: 'application/json, text/calendar, text/plain, text/html;q=0.8, */*;q=0.5' };
      if (useCred && stored) {
        const hint = (req.platformHint && req.platformHint !== 'auto' ? req.platformHint : stored.platformHint).toLowerCase();
        if (stored.authMode === 'browser-session') {
          headers.Cookie = stored.secretValue;
        } else if (stored.authMode === 'custom-header') {
          const extracted = extractStageBCredentialFromCandidate(stored);
          if (extracted.extraHeaders) Object.assign(headers, extracted.extraHeaders);
        } else if (stored.authMode === 'multi-field') {
          const extracted = extractStageBCredentialFromCandidate(stored);
          if (extracted.extraHeaders) Object.assign(headers, extracted.extraHeaders);
          const looksLikeJsonPayload = extracted.secret.startsWith('{') && extracted.secret.endsWith('}');
          if (!looksLikeJsonPayload && extracted.secret.length > 0) {
            if ((hint === 'jenkins' || hint === 'confluence') && extracted.secret.includes(':')) {
              headers.Authorization = `Basic ${Buffer.from(extracted.secret, 'utf8').toString('base64')}`;
            } else if (hint === 'gitlab') {
              headers['PRIVATE-TOKEN'] = extracted.secret;
            } else if (!extracted.extraHeaders || Object.keys(extracted.extraHeaders).length === 0) {
              headers.Authorization = `Bearer ${extracted.secret}`;
            }
          }
        } else if (
          stored.authMode === 'basic' ||
          stored.authMode === 'username-password' ||
          ((hint === 'jenkins' || hint === 'confluence') && stored.secretValue.includes(':'))
        ) {
          headers.Authorization = `Basic ${Buffer.from(stored.secretValue, 'utf8').toString('base64')}`;
        } else if (stored.authMode === 'bearer' || hint === 'mattermost' || hint === 'github') {
          headers.Authorization = `Bearer ${stored.secretValue}`;
        } else if (hint === 'gitlab') {
          headers['PRIVATE-TOKEN'] = stored.secretValue;
        } else {
          headers.Authorization = `Bearer ${stored.secretValue}`;
          headers['PRIVATE-TOKEN'] = stored.secretValue;
        }
        if (stored.fields) {
          for (const [fKey, fVal] of Object.entries(stored.fields)) {
            if (/^x-[A-Za-z0-9-]+$/i.test(fKey.trim()) && fVal.trim().length > 0) {
              headers[fKey.trim()] = fVal.trim();
            }
          }
        }
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      if (typeof timer.unref === 'function') timer.unref();
      try {
        let target = currentUrl;
        let response: Response | undefined;
        let redirectedCrossHost = false;
        for (let hop = 0; hop < 3; hop += 1) {
          response = await fetch(target.toString(), { method: 'GET', headers, redirect: 'manual', signal: controller.signal });
          if (response.status >= 300 && response.status < 400) {
            const loc = response.headers.get('location');
            if (!loc) break;
            const nextUrl = new URL(loc, target);
            if (nextUrl.host.toLowerCase() !== originHost) {
              redirectedCrossHost = true;
              break;
            }
            target = nextUrl;
            continue;
          }
          break;
        }
        if (!response) {
          return Object.freeze({ ok: false, status: 0, contentType: '', bodyText: '', finalUrl: target.origin + target.pathname, headers: Object.freeze({}), usedCredential: useCred, hasStoredCredential, error: 'No HTTP response' });
        }
        const diagHeaders: Record<string, string> = {};
        for (const hName of ['content-type', 'x-jenkins', 'x-gitlab-meta', 'x-confluence-request-time', 'x-version-id', 'www-authenticate', 'server', 'location']) {
          const val = response.headers.get(hName);
          if (val) diagHeaders[hName] = hName === 'location' ? (sanitizeLeanBaseUrl(val) ?? val.split('?')[0] ?? '') : scrubSecretText(val).slice(0, 200);
        }
        let bodyText = '';
        try {
          bodyText = (await response.text()).slice(0, 128 * 1024);
        } catch {
          bodyText = '';
        }
        return Object.freeze({
          ok: response.ok,
          status: response.status,
          contentType: diagHeaders['content-type'] ?? '',
          bodyText,
          finalUrl: sanitizeLeanBaseUrl(target.toString()) ?? `${target.origin}${target.pathname}`,
          headers: Object.freeze(diagHeaders),
          usedCredential: useCred,
          hasStoredCredential,
          ...(redirectedCrossHost ? { redirectedCrossHost: true } : {})
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return Object.freeze({
          ok: false,
          status: 0,
          contentType: '',
          bodyText: '',
          finalUrl: sanitizeLeanBaseUrl(currentUrl.toString()) ?? `${currentUrl.origin}${currentUrl.pathname}`,
          headers: Object.freeze({}),
          usedCredential: useCred,
          hasStoredCredential,
          error: scrubSecretText(msg).slice(0, 200)
        });
      } finally {
        clearTimeout(timer);
      }
    };

    registerEnterpriseHttpRoutes(ctx, {
      foundation, businessContext, lifecycle: { ...lifecycle, previewCandidateManifest: previewCandidateManifestWithSupersede }, syncRunner, topologyBySource, artifactOutputDir, fsOps, pathOps,
      getDefaultSubject: () => activeSubject, setDefaultSubject: s => { activeSubject = s; },
      addKnownSubject: s => { knownSubjects.add(s); }, listAvailableSubjects, getActiveGrant,
      isWorkshopActive: () => workshopPluginActive,
      getActiveToolNames: () => workshopPluginActive ? [sourcesStatusTool, connectSourceTool, 'worknerve_current_business', ...(activeWorkshopExtension?.toolNames ?? [])] : [sourcesStatusTool, connectSourceTool, 'worknerve_current_business'],
      getSkillsInfo: () => Object.freeze({ verified: activeSkillsDiscovery.verified, skills: activeSkillsDiscovery.skills, errors: activeSkillsDiscovery.errors }),
      getBaseTemplate: () => activeWorkshopExtension?.packager?.BASE_ENTERPRISE_ADAPTER_TEMPLATE ?? null,
      buildStatusPayload, buildOnboardingPayload, readAuthorizedAssets, readAuthorizedGraph, readAuthorizedLayers,
      listHostArtifacts, recordSeenReceipt, checkTopologyReachability: reachabilityChecker.checkTopologyReachability,
      handleOperatorCommand, leaveSpaceAsync, applyStagedSetupCandidate,
      listWorkshopWorkspacesPayload, openWorkshopWorkspace, bindWorkshopWorkspace,
      getCapabilitiesWorkshopWorkflow, getWorkshopWorkflowPayload, mutateWorkshopWorkflowPayload,
      onAdapterApprovedAndInstalled: ({ manifest: approvedManifest, workspaceCwd, subject: approvedSubject }) => {
        seedCandidateProbeCredentialsForManifest(approvedManifest, approvedSubject);
        advanceWorkshopWorkflowOnInstall(approvedManifest, workspaceCwd);
      },
      listPersonalLayersForSubject, previewPersonalLayerForSubject, savePersonalLayerForSubject, deletePersonalLayerForSubject,
      buildViewerIdentityPayload, setViewerIdentityForSubject, recoverNetworkForSubject,
      submitEverydayFeedbackReport, resetLocalDataForSubject, storeCandidateProbeCredential,
      snapshotMetrics, pendingCredentialPrompts, pendingApprovalRequests,
      resolvePendingCredentialPrompt,
      getPublishGate: () => activeWorkshopExtension?.publishGate,
      getWorkshopAuthBridge: () => activeWorkshopExtension?.headlessAuthBridge,
      recordCapturedLocalCookie,
      bridgeListeners, notifyBridge,
      logError: (context, err) => { if (trace) log(`WORKNERVE_ENTERPRISE_ERR ${context}: ${err instanceof Error ? err.message : String(err)}`); }
    });

    syncRunner.ensureAutoBackgroundSync(activeSubject, { runNow: true });

    // Everyday Member Tools (`worknerve_sources_status`, `worknerve_connect_source`) or Offline Turn Tool
    if (deps.llmMode === 'offline' && deps.createOfflineTrial) {
      const trial = await deps.createOfflineTrial(enterpriseWorkshopTool, async request => {
        if (!request?.live()) return () => UNAVAILABLE_TURN_REPLY;
        const replyText = await executeNativeCommand(request.choice);
        return () => (request.live() ? replyText : UNAVAILABLE_TURN_REPLY);
      });
      const tools = registerTurnTool<number, EnterpriseNativeTurnRequest>(ctx, trial, {
        name: enterpriseWorkshopTool,
        description: '只读查询企业适配基板状态、预装产品技能、企业规范、独立待办与多跳交付链，或执行授权探测与同步。',
        receipt: '本轮企业工作坊凭单 ', unavailable: UNAVAILABLE_TURN_REPLY,
        open(address) {
          const valid = () => trial.available() && Boolean(ctx.workspaceRegistry.get(address.workspaceId));
          if (!valid()) return;
          let revision = 0;
          return {
            valid, observing: valid, admission: () => (valid() ? revision : undefined),
            begin(seq, turn, admitted) {
              if (admitted !== revision || !valid() || !Number.isSafeInteger(seq) || !Number.isSafeInteger(turn)) return;
              let choice: EnterpriseIntent | undefined;
              return {
                select(text) { choice = parseEnterpriseIntent(text); },
                issue: () => Boolean(choice && valid()),
                receive(live) { if (!choice || !live()) return; revision += 1; return Object.freeze({ address, choice, live }); },
                end() { revision += 1; }
              };
            }
          };
        }
      });
      turnToolRegistered = true;
      ctx.on('session/event', (session: any, event: any) => {
        if (event.type !== 'agent/inbox/spliced' || !event.data.inserted?.length) return;
        const agent = ctx.agents.get(session.id);
        if (agent?.session === session) tools.attach(agent, event);
      });
    } else if (ctx.tools && typeof ctx.tools.register === 'function') {
      const renderStr = (_a: unknown, v: unknown) => [{ type: 'text' as const, text: typeof v === 'string' ? v : JSON.stringify(v) }];
      const registerMemberTool = (def: any) => {
        const d = ctx.tools.register(def);
        if (typeof d === 'function') ctx.effect(() => d);
        else if (d && typeof d.dispose === 'function') ctx.effect(() => () => d.dispose());
      };
      registerMemberTool({
        name: sourcesStatusTool, host: 'independent',
        description: '只读查看当前已安装企业 Adapter 概览（接入平台、关联规则、企业规范）及各数据源个人凭据连通状态。绝不返回密钥或 Cookie 明文。',
        parameters: { type: 'object', properties: {}, additionalProperties: false },
        output: { schema: { type: 'string' }, render: renderStr },
        async execute() {
          const startedAt = Date.now(), ob = buildOnboardingPayload(activeSubject), details = lifecycle.buildAdapterDetailsPayload(), sched = syncRunner.snapshotSyncSchedule();
          recordToolMetric(sourcesStatusTool, startedAt, true, details ? `${details.packageId}@${details.packageVersion}` : 'not-installed');
          return JSON.stringify({ ok: true, authorized: Boolean(getActiveGrant(activeSubject)), workshopPluginActive, installedPluginName: lifecycle.getInstalledPluginName() ?? null, adapter: details, sources: ob.ok ? ob.checklist.items : [], expiredAuthSources: [...sched.expiredAuthSources], lastSyncAt: sched.lastSyncAt ?? null });
        }
      });
      registerMemberTool({
        name: connectSourceTool, host: 'independent',
        description: '在对话中安全协助用户配置或续期企业数据源个人只读凭据（凭据直写本机 SQLite，绝不回传明文给模型）。支持 method: browser-login | prompt | env | file。',
        parameters: {
          type: 'object',
          properties: {
            sourceInstanceId: { type: 'string' }, method: { type: 'string', enum: ['browser-login', 'prompt', 'env', 'file'] },
            envVar: { type: 'string' }, filePath: { type: 'string' }, deleteAfterRead: { type: 'boolean' },
            loginUrl: { type: 'string' }, reason: { type: 'string' }, autoSync: { type: 'boolean' }
          },
          required: ['sourceInstanceId', 'method'], additionalProperties: false
        },
        output: { schema: { type: 'string' }, render: renderStr },
        async execute(args: unknown) {
          const startedAt = Date.now(), rec = asRecord(args), sid = asNonEmptyString(rec?.sourceInstanceId), method = asNonEmptyString(rec?.method), autoSync = rec?.autoSync !== false;
          const fail = (tag: string, error: string, extra?: Record<string, unknown>) => { recordToolMetric(connectSourceTool, startedAt, false, tag); return JSON.stringify({ ...(extra ?? {}), ok: false, error }); };
          if (!sid || !method) return fail('missing args', 'sourceInstanceId and method are required');
          const inst = topologyBySource.get(sid);
          if (!inst) return fail('unknown source', `Unknown sourceInstanceId "${sid}". Known: ${[...topologyBySource.keys()].join(', ')}`);
          const storeRaw = (rawVal: string) => inst.authMode === 'browser-session'
            ? foundation.setCredential(activeSubject, sid, { mode: 'browser-session', cookieHeader: rawVal, expiresAt: new Date(Date.now() + 8 * 3600 * 1000).toISOString() })
            : foundation.setCredential(activeSubject, sid, { mode: 'token', secret: rawVal });
          const finishSync = async (label: string, extra?: Record<string, unknown>) => {
            syncRunner.clearSourceSyncBackoff(activeSubject, sid); syncRunner.ensureAutoBackgroundSync(activeSubject, { runNow: false });
            const synced = autoSync ? await syncRunner.runSyncForSubject(activeSubject, { force: true }) : undefined;
            recordToolMetric(connectSourceTool, startedAt, true, `${label} ${sid}`);
            return JSON.stringify({ ok: true, sourceInstanceId: sid, method, stored: true, synced: synced ? synced.ok && synced.allOk : false, ...(extra ?? {}) });
          };
          if (method === 'browser-login') {
            const renewed = await syncRunner.renewAuthBCookieForSource({ subject: activeSubject, sourceInstanceId: sid, ...(asNonEmptyString(rec?.loginUrl) ? { loginUrl: asNonEmptyString(rec?.loginUrl) } : {}), headed: true });
            return renewed.ok ? finishSync('browser-login') : fail(renewed.error.message, renewed.error.message);
          }
          if (method === 'env') {
            const envVar = asNonEmptyString(rec?.envVar);
            if (!envVar || !/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(envVar)) return fail('invalid envVar', 'Valid envVar name is required');
            const rawVal = process.env[envVar]?.trim();
            if (!rawVal) return fail('envVar empty', `Environment variable ${envVar} is empty`);
            storeRaw(rawVal); return finishSync('env', { envVar });
          }
          if (method === 'file') {
            const fp = asNonEmptyString(rec?.filePath);
            if (!fp || !fsOps.existsSync(fp)) return fail('file not found', 'Specified credential file does not exist');
            const st = fsOps.lstatSync(fp);
            if (!st.isFile() || st.isSymbolicLink() || st.size > 16384) return fail('invalid file', 'Credential file must be a regular file <= 16KB');
            const rawVal = fsOps.readFileSync(fp, 'utf8').trim();
            if (!rawVal) return fail('empty file', 'Credential file is empty');
            storeRaw(rawVal);
            let deletedFile = false;
            if (rec?.deleteAfterRead === true) { try { unlinkSync(fp); deletedFile = true; } catch (e) { void e; } }
            return finishSync('file', { deletedFile });
          }
          if (method === 'prompt') {
            const requestId = `cred-${globalThis.crypto.randomUUID()}`;
            const prompt: CredentialPromptPayload = Object.freeze({ requestId, sourceInstanceId: sid, label: inst.label || sid, pluginId: inst.pluginId, authMode: inst.authMode, authChannel: inst.authMode === 'browser-session' ? 'Auth-B' : inst.authMode === 'token' ? 'Auth-A' : 'public', allowedHosts: Object.freeze([...inst.allowedHosts]), ...(asNonEmptyString(rec?.reason) ? { reason: asNonEmptyString(rec?.reason) } : {}) });
            const outcome = await new Promise<Readonly<{ ok: boolean; cancelled?: boolean; reason?: string }>>(resP => {
              let settled = false;
              const settleOnce = (result: Readonly<{ ok: boolean; cancelled?: boolean; reason?: string }>) => {
                if (settled) return;
                settled = true;
                resP(Object.freeze({ ...result }));
              };
              const timer = setTimeout(() => {
                if (pendingCredentialPrompts.delete(requestId)) {
                  notifyBridge(Object.freeze({ kind: 'credential-resolved', subject: activeSubject, requestId }));
                  settleOnce({ ok: false, cancelled: true, reason: 'timed-out-waiting-for-user-input' });
                }
              }, 120_000);
              if (typeof timer.unref === 'function') timer.unref();
              pendingCredentialPrompts.set(requestId, { subject: activeSubject, prompt, resolve: settleOnce, timer });
              notifyBridge(Object.freeze({ kind: 'credential-request', subject: activeSubject, prompt }));
            });
            return outcome.ok ? finishSync('prompt') : fail(outcome.reason ?? 'cancelled', outcome.reason ?? 'cancelled', { ...outcome, sourceInstanceId: sid, method });
          }
          return JSON.stringify({ ok: false, error: `Unsupported method: ${method}` });
        }
      });
    }

    function closeHost() {
      if (closed) return;
      closed = true;
      syncRunner.dispose();
      lifecycle.dispose();
      for (const c of activeControllers) { try { c.abort(); } catch (e) { void e; } }
      activeControllers.clear();
      capturedCookiesByHost.clear();
      candidateProbeCredentials.clear();
      stageBAuthHeadersBySubject.clear();
      for (const k of Object.keys(stageBExtraHeadersBySource)) delete stageBExtraHeadersBySource[k];
      for (const [reqId, entry] of [...pendingCredentialPrompts.entries()]) {
        pendingCredentialPrompts.delete(reqId);
        clearTimeout(entry.timer);
        try { entry.resolve(Object.freeze({ ok: false, cancelled: true, reason: 'host-closed' })); } catch (e) { void e; }
      }
      knownWorkspaceIdToCwd.clear();
      supersedePendingApprovals(activeSubject, 'host-closed');
      void Promise.resolve(activeWorkshopExtension?.headlessAuthBridge?.cancelAllQrSessions?.('host-closed')).catch(() => undefined);
      foundation.close();
    }

    const ipc = deps.ipc;
    const onIpcMessage = async (message: unknown) => {
      if (!ipc || !ipc.connected()) return;
      if (message === 'WORKNERVE_TRIAL_CLOSE') { closeHost(); ipc.send('WORKNERVE_TRIAL_CLOSED'); return; }
      const req = asRecord(message);
      if (!req || req.type !== 'enterprise-op' || typeof req.id !== 'string' || typeof req.cmd !== 'string') return;
      try {
        const res = await handleOperatorCommand(req.cmd, req.payload);
        if (trace) log(`WORKNERVE_ENTERPRISE_IPC ${req.cmd} ok=${String(res.ok)}`);
        ipc.send({ type: 'enterprise-op-result', id: req.id, cmd: req.cmd, ok: res.ok, ...(res.ok ? { data: res.data } : { error: res.error }) });
      } catch (err) {
        ipc.send({ type: 'enterprise-op-result', id: req.id, cmd: req.cmd, ok: false, error: { code: 'internal', message: err instanceof Error ? err.message : 'Operator command failed' } });
      }
    };
    if (ipc && ipc.connected()) ipc.onMessage(onIpcMessage);
    ctx.effect(() => () => { if (ipc) ipc.offMessage(onIpcMessage); closeHost(); log('WORKNERVE_DSH_WORKBENCH_RELEASED'); });

    const withBridgeGrant = <T>(subject: string, fn: (g: SubjectGrantInfo) => BridgeRes<T>): BridgeRes<T> => {
      if (closed) return { ok: false as const, error: { code: 'unavailable', message: 'Host closed' } };
      const g = getActiveGrant(subject);
      return g ? fn(g) : { ok: false as const, error: { code: 'revoked', message: 'Subject not authorized' } };
    };
    const bridge: EnterpriseWorkbenchBridge = Object.freeze({
      consoleUrl: `${enterpriseBasePath}/console`,
      getSubject: () => activeSubject, getActiveSubject: () => activeSubject, getLlmMode: () => (deps.llmMode === 'offline' ? 'offline' : 'live'),
      listAvailableSubjects, isAuthorized: (subject = activeSubject) => !closed && Boolean(getActiveGrant(subject)),
      isExplicitlyRevoked,
      getAuthGeneration: (subject = activeSubject) => closed ? 0 : (getActiveGrant(subject)?.generationNumber ?? 0),
      runInPlaceSetupPrompt,
      queryUnifiedWorkspace(subject = activeSubject, options?: UnifiedBusinessQueryOptions) {
        return queryWorkspaceCached(subject, options);
      },
      projectNextGen(subject = activeSubject, priorScheduleHistory?: ReadonlyMap<string, EnterpriseScheduleHistoryEntry>) {
        if (closed) return { ok: false as const, reason: 'unavailable' as const };
        const g = getActiveGrant(subject);
        if (!g) return { ok: false as const, reason: 'revoked' as const };
        const gr = foundation.querySubjectGraph(subject, g.accessEpoch, g.generation), cr = foundation.querySubjectCalendars(subject, g.accessEpoch, g.generation), lr = foundation.projectSubjectLayers(subject, g.accessEpoch, g.generation);
        if (!gr.ok || !cr.ok || !lr.ok) return { ok: false as const, reason: 'revoked' as const };
        projectionRevision += 1;
        return { ok: true as const, projection: projectEnterpriseToNextGen(gr.value, cr.value, lr.value, { sourceRevision: projectionRevision, observedAt: nowIso(), subjectPersonId: subject, ...(priorScheduleHistory?.size ? { priorScheduleHistory } : {}) }) };
      },
      traverse: (startId, options, subject = activeSubject) => withBridgeGrant(subject, g => businessContext.traverse(subject, g.accessEpoch, g.generation, startId, options)),
      evidence: (entityId, field, subject = activeSubject) => withBridgeGrant(subject, g => businessContext.evidence(subject, g.accessEpoch, g.generation, entityId, field)),
      getCapabilities: (subject = activeSubject) => withBridgeGrant(subject, g => businessContext.capabilities(subject, g.accessEpoch, g.generation)),
      submitFeedback: (input, subject = activeSubject) => withBridgeGrant(subject, g => { const r = businessContext.submitFeedback(subject, g.accessEpoch, g.generation, input); if (r.ok) notifyBridge(Object.freeze({ kind: 'data-changed', subject })); return r; }),
      recordHostArtifact: (artifact, subject = activeSubject) => {
        const g = closed ? undefined : getActiveGrant(subject), r = g ? foundation.recordHostArtifact(subject, g.accessEpoch, g.generation, artifact) : undefined;
        if (r?.ok) notifyBridge(Object.freeze({ kind: 'data-changed', subject }));
        return { ok: Boolean(r?.ok) };
      },
      listHostArtifacts,
      recordSeenReceipt: (subject, targetKey, revision) => recordSeenReceipt(subject, targetKey, revision),
      switchSubject: (subject, options) => {
        if (closed || !SAFE_SUBJECT_RE.test(subject)) return { ok: false, subject: activeSubject, authorized: Boolean(getActiveGrant(activeSubject)) };
        activeSubject = subject; knownSubjects.add(subject);
        if (options?.autoGrant === true && !getActiveGrant(subject)) foundation.grant(subject);
        const authorized = Boolean(getActiveGrant(subject));
        if (authorized) syncRunner.ensureAutoBackgroundSync(subject, { runNow: false });
        notifyBridge(Object.freeze({ kind: 'subject-switched', subject }));
        return { ok: true, subject, authorized };
      },
      leaveSpace: (subject = activeSubject) => { if (closed) return { ok: false, subject }; leaveSpaceSync(subject); return { ok: true, subject }; },
      rollback: opts => lifecycle.performSafeRollback({ ...opts, subject: activeSubject }),
      getStandardsSummary: (subject = activeSubject) => {
        const g = closed ? undefined : getActiveGrant(subject), r = g ? foundation.querySubjectAssets(subject, g.accessEpoch, g.generation) : undefined;
        return r?.ok ? Object.freeze(r.value.standards.map(e => Object.freeze({ id: e.standard.standardId, category: e.standard.category, title: e.standard.title, rules: Object.freeze([...e.standard.rules]) }))) : Object.freeze([]);
      },
      getWorkshopOverview: (subject = activeSubject): EnterpriseWorkshopOverview => {
        const pkg = foundation.assets.getEnterprisePackage(), g = getActiveGrant(subject), lr = g ? foundation.projectSubjectLayers(subject, g.accessEpoch, g.generation) : undefined;
        return Object.freeze({ ...(pkg ? { installedPackageId: pkg.manifest.packageId, installedVersion: pkg.manifest.packageVersion } : {}), ...(lifecycle.getInstalledPluginName() ? { installedPluginName: lifecycle.getInstalledPluginName() } : {}), workshopPluginActive, boundSourceCount: bindingsByInstance.size, expiredAuthSources: Object.freeze([...syncRunner.snapshotSyncSchedule().expiredAuthSources]), skills: Object.freeze(workshopPluginActive ? activeSkillsDiscovery.skills.map(s => Object.freeze({ name: s.name, description: s.description })) : []), layerCount: lr?.ok ? lr.value.length : 0 });
      },
      getTopologyHints: () => Object.freeze([...topologyBySource.values()].map(inst => {
        const cfg = asRecord(inst.scopeConfig) ?? {}, projects: string[] = [], jobs: string[] = [];
        for (const p of [cfg.project, ...(Array.isArray(cfg.projects) ? cfg.projects : []), cfg.repo]) if (typeof p === 'string' && p.trim()) projects.push(p.trim());
        for (const j of [cfg.job, ...(Array.isArray(cfg.jobs) ? cfg.jobs : [])]) if (typeof j === 'string' && j.trim()) jobs.push(j.trim());
        return Object.freeze({ sourceInstanceId: inst.sourceInstanceId, pluginId: inst.pluginId, label: inst.label, projects: Object.freeze([...new Set(projects)]), jobs: Object.freeze([...new Set(jobs)]) });
      })),
      getPendingCredentialPrompts: () =>
        Object.freeze([...pendingCredentialPrompts.values()].filter(v => v.subject === activeSubject).map(v => v.prompt)),
      getPendingApprovalRequests: () =>
        Object.freeze([...pendingApprovalRequests.values()].filter(v => !v.subject || v.subject === activeSubject).map(v => v.request)),
      subscribe: listener => { bridgeListeners.add(listener); return () => { bridgeListeners.delete(listener); }; },
      triggerSync: async (subject = activeSubject, options) => closed ? { ok: false } : { ok: (await syncRunner.runSyncForSubject(subject, { force: options?.force !== false, reconcileBaseline: options?.reconcileBaseline === true })).ok },
      grantSubject: (subject = activeSubject) => { if (closed) return { ok: false }; foundation.grant(subject); activeSubject = subject; knownSubjects.add(subject); syncRunner.ensureAutoBackgroundSync(subject, { runNow: true, force: true }); notifyBridge(Object.freeze({ kind: 'granted', subject })); return { ok: true }; },
      revokeSubject: (subject = activeSubject) => { if (closed) return { ok: false }; leaveSpaceSync(subject); return { ok: true }; },
      inspectWorkspaceGit: gitInspector.inspectWorkspaceGit, inspectWorkspaceGitActivity: gitInspector.inspectWorkspaceGitActivity,
      ensureObservationWorkspaceDir: lifecycle.ensureObservationWorkspaceDir,
      saveSessionBinding: lifecycle.saveSessionBinding, listSessionBindings: lifecycle.listSessionBindings, deleteSessionBinding: lifecycle.deleteSessionBinding,
      loadSessionBindings: lifecycle.loadSessionBindings, saveSessionBindings: lifecycle.saveSessionBindings, clearSessionBindings: lifecycle.clearSessionBindings,
      listPersonalLayers: (subject = activeSubject) => {
        const res = listPersonalLayersForSubject(subject);
        return res.ok ? res.layers : Object.freeze([]);
      },
      previewPersonalLayer: (spec, subject = activeSubject) => previewPersonalLayerForSubject(subject, spec),
      savePersonalLayer: (spec, subject = activeSubject) => savePersonalLayerForSubject(subject, spec),
      deletePersonalLayer: (layerId, subject = activeSubject) => deletePersonalLayerForSubject(subject, layerId),
      listPersonalLayersForSubject,
      previewPersonalLayerForSubject,
      savePersonalLayerForSubject,
      deletePersonalLayerForSubject,
      getConfirmedViewerIdentity,
      getViewerIdentity: (subject = activeSubject) => buildViewerIdentityPayload(subject),
      setViewerIdentity: (personId, subject = activeSubject) => setViewerIdentityForSubject(subject, personId),
      resetLocalData: (subject = activeSubject) => resetLocalDataForSubject(subject)
    });

    const runtimeService = Object.freeze({
      async activateWorkshop(workshopCtx: any, extension: DynamicWorkshopActivationInput) {
        if (closed) return;
        const alreadyActive = workshopPluginActive;
        workshopPluginActive = true;
        activeWorkshopExtension = extension;
        if (extension.skillsDir && fsOps.existsSync(extension.skillsDir)) {
          activeSkillsDiscovery = discoverBundledSkills(extension.skillsDir, fsOps, pathOps, extension.packageRootDir);
        }

        const isLiveMode = deps.llmMode !== 'offline';
        const usePerAgentWorkspaceScope =
          isLiveMode && typeof ctx.on === 'function' && Boolean(ctx.workspaceRegistry);

        if (!isLiveMode) {
          if (activeSkillsDiscovery.skills.length > 0) {
            registerBundledSkillsOnCtx(workshopCtx, activeSkillsDiscovery);
          } else if (initialSkills.skills.length > 0) {
            registerBundledSkillsOnCtx(workshopCtx, initialSkills);
          }
        }

        const buildWorkshopToolDeps = (boundAgent?: any) => {
          const shouldRegisterNativeCommandTool = !turnToolRegistered;
          return {
            getPlugins: () => deps.plugins,
            getBundledSkillNames: () => activeSkillsDiscovery.skills.map(s => s.name),
            getActiveSubject: () => activeSubject,
            getActiveGrant: (s = activeSubject) => getActiveGrant(s),
            getInstalledAdapterDetails: lifecycle.buildAdapterDetailsPayload,
            getInstalledEnterprisePackage: () => foundation.assets.getEnterprisePackage(),
            artifactOutputDir, nodeExecutablePath: deps.nodeExecutablePath, nowIso, recordToolMetric,
            onArtifactProduced: (rec: any) => { workshopMetrics.producedArtifacts.push(rec); },
            onCandidateValidated: (p: any) => {
              lifecycle.latestValidationReportByDigest.set(p.digest, p.validationReport);
              if (p.customModulesSource) lifecycle.customModulesSourceByDigest.set(p.digest, p.customModulesSource);
            },
            getCustomModulesSourceByDigest: (d: string) => lifecycle.customModulesSourceByDigest.get(d),
            requestInlineApproval: (reg: any) => {
              supersedePendingApprovals(activeSubject, 'superseded');
              const approvalId = `appr-${globalThis.crypto.randomUUID()}`;
              const reqPayload: ApprovalRequestPayload = Object.freeze({
                type: 'approval-request', approvalId, packageId: reg.manifest.packageId, packageVersion: reg.manifest.packageVersion,
                digest: reg.digest, validationReport: reg.validationReport, topologyCount: reg.manifest.topology.length,
                standardsCount: reg.manifest.standards.length, customModulesCount: reg.manifest.customModules?.length ?? 0,
                limitations: Object.freeze([...(reg.validationReport?.limitations ?? [])])
              });
              const timer = setTimeout(() => { if (pendingApprovalRequests.delete(approvalId)) notifyBridge(Object.freeze({ kind: 'approval-resolved', subject: activeSubject, approvalId, approved: false, decision: 'expired' as const })); }, 300_000);
              if (typeof timer.unref === 'function') timer.unref();
              pendingApprovalRequests.set(approvalId, {
                subject: activeSubject,
                request: reqPayload, manifest: reg.manifest,
                ...(reg.manifestPath ? { manifestPath: reg.manifestPath } : {}),
                ...(reg.workspaceCwd ? { workspaceCwd: reg.workspaceCwd } : {}),
                ...(reg.customModulesSource ? { customModulesSource: reg.customModulesSource } : {}),
                validationReport: reg.validationReport, resolve: () => {}, timer
              });
              notifyBridge(Object.freeze({ kind: 'approval-request', subject: activeSubject, request: reqPayload }));
              return approvalId;
            },
            emitCredentialPrompt: emitCandidateCredentialPrompt,
            hasCandidateProbeCredential: (host: string) => Boolean(findCandidateProbeCredential(activeSubject, host)),
            fetchCandidateSourceGet,
            upsertWorkflowTarget,
            runBrowserProbe: async (input: any) => {
              if (deps.probePortal) return deps.probePortal(input);
              if (!extension.cdpExplorer) throw new Error('Workshop CDP explorer is not loaded');
              return extension.cdpExplorer.summarizeWorkshopPortalProbe(input, {
                onLocalCookieCaptured: (host: string, c: AuthBCapturedHostCookies) => { recordCapturedLocalCookie(activeSubject, host, c); },
                hasLocalCookieForHost: (host: string) => hasCapturedLocalCookie(activeSubject, host),
                getLocalCookieForHost: (host: string) => getCapturedLocalCookie(activeSubject, host)
              });
            },
            onLocalCookieCaptured: (host: string, c: AuthBCapturedHostCookies) => { recordCapturedLocalCookie(activeSubject, host, c); },
            hasLocalCookieForHost: (host: string) => hasCapturedLocalCookie(activeSubject, host),
            getLocalCookieForHost: (host: string) => getCapturedLocalCookie(activeSubject, host),
            previewCandidateManifest: previewCandidateManifestWithSupersede,
            layerOps: {
              upsertPersonalLayer: (s: string, e: string, g: string, spec: CustomLayerSpec) => foundation.upsertPersonalLayer(s, e, g, spec),
              deletePersonalLayer: (s: string, e: string, g: string, lid: string) => foundation.deletePersonalLayer(s, e, g, lid),
              projectSubjectLayers: (s: string, e: string, g: string) => foundation.projectSubjectLayers(s, e, g),
              previewEnterpriseLayer: (s: string, e: string, g: string, spec: CustomLayerSpec) => {
                const gr = foundation.querySubjectGraph(s, e, g), cr = foundation.querySubjectCalendars(s, e, g);
                return gr.ok && cr.ok ? projectCustomLayers({ enterpriseLayers: [spec], personalLayers: [], snapshot: gr.value, calendars: cr.value })[0] : undefined;
              },
              notifyLayersChanged: (s: string) => notifyBridge(Object.freeze({ kind: 'layers-changed', subject: s }))
            },
            evolutionOps: {
              listFeedbackRecords: (o?: { includeResolved?: boolean }) => businessContext.listFeedbackRecords(o?.includeResolved ? undefined : { openOnly: true }),
              listQuarantines: (o?: { includeResolved?: boolean }) => businessContext.listQuarantines({ includeResolved: o?.includeResolved === true }),
              listAssetHistory: () => foundation.listAssetHistory(),
              hasArchivedManifest: lifecycle.hasArchivedManifest,
              recoverQuarantinedGroup: ({ groupKey, note, subject: s }: { groupKey: string; note?: string; subject?: string }) => {
                const recovered = businessContext.recoverQuarantinedGroup(groupKey, note);
                if (recovered) notifyBridge(Object.freeze({ kind: 'data-changed', subject: s ?? activeSubject }));
                return Object.freeze({ ok: true, groupKey, recovered });
              }
            },
            getWorkflowFacts: (wsCwd: string) => computeSubjectWorkflowRuntimeFacts(wsCwd, activeSubject),
            publishGate: extension.publishGate,
            emitPublishGateProposal: ({ subject: pubSubject, proposal }: Readonly<{ subject: string; proposal: any }>) => {
              notifyBridge(Object.freeze({ kind: 'publish-gate', subject: pubSubject, proposal }));
            },
            onWorkflowChanged: (_wsCwd: string, workflow: any, meta?: Readonly<{ action?: string }>) => {
              if (
                meta?.action === 'rewind' ||
                meta?.action === 'reset' ||
                workflow?.stage === 'S0_DISCOVER' ||
                workflow?.stage === 'S1_PROBE' ||
                workflow?.stage === 'S2_AUTHOR'
              ) {
                supersedePendingApprovals(activeSubject, 'workflow-rewound');
              }
              notifyBridge(Object.freeze({ kind: 'data-changed', subject: activeSubject }));
            },
            ...(shouldRegisterNativeCommandTool
              ? { executeNativeCommand: (cmd: EnterpriseIntentAction) => executeNativeCommand({ action: cmd }) }
              : {}),
            ...(isLiveMode
              ? {
                  assertWorkspaceAllowed: (exec: any) => {
                    if (closed || !workshopPluginActive) {
                      return Object.freeze({ ok: false as const, reason: 'Workshop plugin is not active' });
                    }
                    if (!ctx?.workspaceRegistry || typeof ctx.on !== 'function') {
                      return Object.freeze({
                        ok: false as const,
                        reason: 'Workshop tools require live workspaceRegistry scoping and fail closed when unavailable'
                      });
                    }
                    const resolvedCwd = resolveWorkspaceCwdFromCtx(exec?.agent ?? exec ?? boundAgent);
                    if (!isTrustedWorkshopWorkspaceCwd(resolvedCwd)) {
                      return Object.freeze({
                        ok: false as const,
                        reason: 'Workshop tools are restricted to trusted WorkNerve Adapter Workshop workspaces'
                      });
                    }
                    return Object.freeze({ ok: true as const, ...(resolvedCwd ? { workspaceCwd: resolvedCwd } : {}) });
                  }
                }
              : {})
          };
        };

        const bindWorkshopCleanup = (cleanupFn: () => void) => {
          if (typeof workshopCtx?.effect === 'function') workshopCtx.effect(() => cleanupFn);
          else if (typeof ctx?.effect === 'function') ctx.effect(() => cleanupFn);
        };

        if (!workshopToolsRegistered && typeof extension.registerWorkshopTools === 'function') {
          if (usePerAgentWorkspaceScope) {
            const attachedAgents = new WeakSet<object>();
            const perAgentDisposers: Array<() => void> = [];

            const maybeAttachWorkshopToAgent = (agent: any) => {
              if (closed || !workshopPluginActive || !agent || typeof agent !== 'object' || attachedAgents.has(agent)) return;
              const cwd = resolveWorkspaceCwdFromCtx(agent);
              if (!isTrustedWorkshopWorkspaceCwd(cwd)) return;
              const agentTools = agent.ctx?.tools;
              if (!agentTools || typeof agentTools.register !== 'function') return;
              attachedAgents.add(agent);
              if (activeSkillsDiscovery.skills.length > 0 && agent.ctx) {
                registerBundledSkillsOnCtx(agent.ctx, activeSkillsDiscovery);
              }
              extension.registerWorkshopTools!(
                agent.ctx,
                buildWorkshopToolDeps(agent),
                agentTools,
                dispose => { perAgentDisposers.push(dispose); }
              );
            };

            const attachEligibleLiveAgents = () => {
              for (const ag of listLiveAgents()) maybeAttachWorkshopToAgent(ag);
            };
            syncLiveWorkshopAgents = attachEligibleLiveAgents;
            attachEligibleLiveAgents();

            const offAgentCreated = ctx.on('agent/created', ({ agent }: any) => {
              maybeAttachWorkshopToAgent(agent);
            });
            const offSessionTurn = ctx.on('session/event', (session: any, ev: any) => {
              if (ev?.type !== 'turn/start' && ev?.type !== 'agent/inbox/spliced') return;
              const sid = asNonEmptyString(session?.id);
              const ag = sid && typeof ctx.agents?.get === 'function' ? ctx.agents.get(sid) : undefined;
              if (ag) maybeAttachWorkshopToAgent(ag);
            });

            let promptCtxRegistered = false;
            let promptCtxDisposer: (() => void) | undefined;
            const attachWorkshopPromptContext = (sp: any) => {
              if (promptCtxRegistered || !sp || typeof sp.context !== 'function') return;
              promptCtxRegistered = true;
              try {
                const d = sp.context({
                  name: 'worknerve-workshop-context',
                  order: 55,
                  interpolate: false,
                  text(assemblyCtx: any) {
                    if (closed || !workshopPluginActive || !extension.workspaceScope) return '';
                    const cwd = resolveWorkspaceCwdFromCtx(assemblyCtx?.agent ?? assemblyCtx?.session ?? assemblyCtx);
                    if (!cwd || !isTrustedWorkshopWorkspaceCwd(cwd)) return '';
                    const pkg = foundation.assets.getEnterprisePackage();
                    const openFbCount = businessContext.listFeedbackRecords({ openOnly: true }).length;
                    const quarantines = businessContext
                      .listQuarantines({ includeResolved: false })
                      .map(q => Object.freeze({ groupKey: q.groupKey, status: q.status, reason: q.reason }));
                    const wfFacts = computeSubjectWorkflowRuntimeFacts(cwd, activeSubject);
                    return extension.workspaceScope.buildWorkshopWorkspacePromptContext({
                      workspaceCwd: cwd,
                      installedAdapter: pkg
                        ? Object.freeze({
                            packageId: pkg.manifest.packageId,
                            packageVersion: pkg.manifest.packageVersion,
                            digest: pkg.digest,
                            topologyCount: pkg.manifest.topology.length,
                            platforms: Object.freeze([...new Set(pkg.manifest.topology.map(t => t.pluginId))])
                          })
                        : null,
                      localHosts: detectLocalHostsSummary(),
                      openFeedbackCount: openFbCount,
                      quarantines,
                      skillsDir: activeSkillsDiscovery.rootPath ?? extension.skillsDir,
                      skillNames: activeSkillsDiscovery.skills.map(s => s.name),
                      hasSyncedBusinessData: wfFacts.hasSyncedBusinessData,
                      pendingLoginCount: wfFacts.pendingLoginCount
                    });
                  }
                });
                if (typeof d === 'function') promptCtxDisposer = d;
                else if (d && typeof d.dispose === 'function') promptCtxDisposer = () => d.dispose();
              } catch (e) { void e; }
            };
            try {
              const immSp =
                (typeof workshopCtx?.get === 'function' ? workshopCtx.get('systemPrompt') : workshopCtx?.systemPrompt) ??
                (typeof ctx.get === 'function' ? ctx.get('systemPrompt') : ctx.systemPrompt);
              if (immSp) attachWorkshopPromptContext(immSp);
            } catch (e) { void e; }
            if (!promptCtxRegistered) {
              const injTarget = typeof workshopCtx?.inject === 'function' ? workshopCtx : ctx;
              if (typeof injTarget?.inject === 'function') {
                injTarget.inject(['systemPrompt'], (spCtx: any) => attachWorkshopPromptContext(spCtx.systemPrompt));
              }
            }

            workshopToolsRegistered = true;
            bindWorkshopCleanup(() => {
              workshopToolsRegistered = false;
              if (syncLiveWorkshopAgents === attachEligibleLiveAgents) syncLiveWorkshopAgents = undefined;
              try { offAgentCreated?.(); } catch (e) { void e; }
              try { offSessionTurn?.(); } catch (e) { void e; }
              try { promptCtxDisposer?.(); } catch (e) { void e; }
              for (const dispose of perAgentDisposers.splice(0)) {
                try { dispose(); } catch (e) { void e; }
              }
            });
          } else if (!isLiveMode && ctx.tools && typeof ctx.tools.register === 'function') {
            const shouldRegisterNativeCommandTool = !turnToolRegistered;
            extension.registerWorkshopTools(workshopCtx, buildWorkshopToolDeps(), ctx.tools);
            workshopToolsRegistered = true;
            if (shouldRegisterNativeCommandTool) turnToolRegistered = true;
            bindWorkshopCleanup(() => {
              workshopToolsRegistered = false;
              if (shouldRegisterNativeCommandTool) turnToolRegistered = false;
            });
          }
        }
        await lifecycle.rebindInstalledPackagesAsync();
        if (!alreadyActive && typeof workshopCtx?.effect === 'function') {
          workshopCtx.effect(() => () => {
            if ((deps.role ?? 'workbench') === 'workbench') {
              workshopPluginActive = false;
              activeWorkshopExtension = undefined;
            }
          });
        }
      },
      registerCustomPlugin(plugin: AdapterPlugin) {
        if (closed || !plugin?.manifest?.pluginId) return { ok: false as const };
        if (!foundation.pluginRegistry.resolve(plugin.manifest.pluginId, plugin.manifest.pluginVersion)) foundation.pluginRegistry.register(plugin);
        lifecycle.rebindInstalledPackages();
        return { ok: true as const, pluginId: plugin.manifest.pluginId, pluginVersion: plugin.manifest.pluginVersion };
      },
      async registerAdapterPlugin(input: Readonly<{ pluginName: string; pluginDir?: string; manifest: TrustedAssetPackageManifest; approval: Readonly<{ approvedDigest: string; approvedBy: string; approvedAt: string }>; customPlugins?: readonly AdapterPlugin[]; validationReport?: AdapterValidationReport; worknerveSdkRange?: string }>) {
        if (closed) return { ok: false as const };
        return lifecycle.registerAdapterPlugin(input, p => handleOperatorCommand('install-substrate', p));
      },
      listPersonalLayersForSubject,
      previewPersonalLayerForSubject,
      savePersonalLayerForSubject,
      deletePersonalLayerForSubject,
      installFromSource: lifecycle.installFromSource,
      getAdapterDetails: lifecycle.buildAdapterDetailsPayload,
      getStageBSourceAuthHeaders: (sourceInstanceId: string, subject = activeSubject) =>
        stageBAuthHeadersBySubject.get(subject)?.get(sourceInstanceId),
      emitCandidateCredentialPrompt,
      bridge
    });

    if (typeof ctx.provide === 'function') { try { ctx.provide('worknerveEnterprise', runtimeService); } catch (e) { void e; } }
    if (trace) log(`WORKNERVE_ENTERPRISE_SKILLS verified=${String(activeSkillsDiscovery.verified)} count=${activeSkillsDiscovery.skills.length}`);
    if (!applyOptions?.suppressReadyLog) log('WORKNERVE_DSH_WORKBENCH_READY');
    return Object.freeze({ bridge, runtimeService });
  }

  async function applyBridge(ctx: any, applyOptions?: Readonly<{ suppressReadyLog?: boolean }>): Promise<EnterpriseWorkbenchBridge> {
    const { bridge } = await apply(ctx, applyOptions);
    return bridge;
  }

  return Object.freeze({ name, inject: [...inject], apply: applyBridge, applyWithService: apply });
}

function* recording(toolName: string, render?: () => string) {
  yield { type: 'block-start', index: 0, blockType: render ? 'text' : 'tool-call' };
  const block = render === undefined ? { type: 'tool-call', id: globalThis.crypto.randomUUID(), name: toolName, arguments: '{}' } : { type: 'text', text: render() };
  yield block.type === 'text' ? { type: 'text-delta', index: 0, text: block.text } : { type: 'tool-call-delta', index: 0, id: block.id, name: toolName, argumentsDelta: '{}' };
  yield { type: 'block-end', index: 0, block };
  yield { type: 'usage', usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 } };
  yield { type: 'finish', reason: { kind: block.type === 'text' ? 'stop' : 'tool-calls' } };
}

export const createInstalledOfflineTrial: EnterpriseOfflineTrialFactory = async (toolName, prepare) => {
  const dshHome = process.env.DSH_HOME || process.cwd(), canonicalHome = realpathSync(dshHome);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonicalHome));
  const namespace = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  const fallbackText = () => renderChatLines(formatHelpLines());
  const trial = {
    provider: ENTERPRISE_OFFLINE_PROVIDER, model: ENTERPRISE_OFFLINE_MODEL, namespace,
    available() { try { return realpathSync(dshHome) === canonicalHome; } catch (e) { void e; return false; } },
    install(ctx: any, receive: (sessionId: string, callId: string, content: string) => EnterpriseNativeTurnRequest | undefined) {
      if (ctx.llm.listProviders().length > 0) throw new Error('Isolated enterprise offline provider required');
      ctx.llm.registerAdapter([ENTERPRISE_OFFLINE_PROVIDER], {
        providerInfo: (p: string) => ({ id: p, name: p }), providerRetryPolicy: () => undefined, imageRequestPricing: () => undefined,
        imageRequestTarget: (_p: string, _m: string, img: { width: number; height: number; bytes: number }) => ({ width: img.width, height: img.height, maxImageBytes: img.bytes, imageTargetBytes: img.bytes }),
        listModels: async (p: string) => [{ id: ENTERPRISE_OFFLINE_MODEL, name: '企业工作坊 · 固定响应', provider: p }],
        resolveModel: async (p: string, m: string) => ({ provider: p, id: m, name: m }),
        async prepareCall(p: string, m: string) { return { model: await this.resolveModel(p, m), stream: (o: any) => this.stream(o) }; },
        async *stream(req: any) {
          const last = req.messages?.at(-1), hasTool = Array.isArray(req.tools) && req.tools.some((t: any) => t.name === toolName);
          if (req.provider === ENTERPRISE_OFFLINE_PROVIDER && req.model === ENTERPRISE_OFFLINE_MODEL && !req.purpose && req.sessionId && trial.available() && hasTool) {
            if (last?.role === 'user') return yield* recording(toolName);
            if (last?.role === 'tool' && last.content?.length === 1 && last.content[0].type === 'text') {
              return yield* recording(toolName, await prepare(receive(req.sessionId, last.toolCallId, last.content[0].text)));
            }
          }
          yield* recording(toolName, fallbackText);
        }
      });
    }
  };
  return trial;
};

export function loadEndpointsConfigFromEnv(): unknown {
  const filePath = process.env.WORKNERVE_ENTERPRISE_ENDPOINTS_FILE;
  if (typeof filePath === 'string' && filePath.trim().length > 0 && existsSync(filePath)) return JSON.parse(readFileSync(filePath, 'utf8'));
  const inlineJson = process.env.WORKNERVE_ENTERPRISE_ENDPOINTS_JSON;
  return typeof inlineJson === 'string' && inlineJson.trim().length > 0 ? JSON.parse(inlineJson) : {};
}

export async function attachEnterpriseRuntime(ctx: any, applyOptions?: AttachEnterpriseWorkshopOptions): Promise<EnterpriseWorkbenchBridge> {
  const packageRootDir = dirname(fileURLToPath(import.meta.url));
  const dshHome = process.env.DSH_HOME || process.env.TEMP || process.cwd();
  const llmMode = applyOptions?.llmMode ?? (process.env.WORKNERVE_ENTERPRISE_LLM_MODE === 'offline' ? 'offline' : 'live');
  const endpointsConfig = loadEndpointsConfigFromEnv();
  const host = createEnterpriseRuntimeHost({
    businessDbPath: applyOptions?.businessDbPath || process.env.WORKNERVE_ENTERPRISE_DB || join(dshHome, 'enterprise-adapter.sqlite'),
    credentialDbPath: applyOptions?.credentialDbPath || process.env.WORKNERVE_ENTERPRISE_CRED_DB || join(dshHome, 'personal-credentials.sqlite'),
    ...(applyOptions?.skillsDir ? { skillsDir: applyOptions.skillsDir } : {}),
    packageRootDir: applyOptions?.skillsDir ? undefined : packageRootDir,
    artifactOutputDir: applyOptions?.artifactOutputDir || process.env.WORKNERVE_ENTERPRISE_ARTIFACT_DIR || join(dshHome, 'documents', 'workshop-artifacts'),
    cliScriptPath: applyOptions?.cliScriptPath || process.env.WORKNERVE_ENTERPRISE_CLI_SCRIPT || undefined,
    nodeExecutablePath: applyOptions?.nodeExecutablePath || process.env.WORKNERVE_ENTERPRISE_NODE_BIN || undefined,
    defaultSubject: resolveDefaultSubject(applyOptions?.defaultSubject),
    llmMode, role: applyOptions?.role ?? 'workbench',
    ...(typeof applyOptions?.syncIntervalSec === 'number' ? { syncIntervalSec: applyOptions.syncIntervalSec } : {}),
    trace: applyOptions?.trace ?? (process.env.WORKNERVE_DSH_WORKBENCH_TRACE === '1'),
    endpointsConfig,
    plugins: [
      createConfluencePlugin(), createGitLabPlugin(), createJenkinsPlugin(),
      createICalendarPlugin({ parseFeed: parseIcsWithIcalJs }), createGitHubPlugin(),
      createMattermostPlugin(), ...resolveConfiguredPortalPlugins(endpointsConfig)
    ],
    createOfflineTrial: llmMode === 'offline' ? createInstalledOfflineTrial : undefined,
    ipc: {
      connected: () => Boolean(process.connected && typeof process.send === 'function'),
      onMessage: l => process.on('message', l),
      offMessage: l => process.off('message', l),
      send: m => { if (process.connected && typeof process.send === 'function') process.send(m); }
    }
  });
  return host.apply(ctx, applyOptions);
}
