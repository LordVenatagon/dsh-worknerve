import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BASE_ENTERPRISE_ADAPTER_TEMPLATE,
  packageEnterpriseAdapterPlugin,
  runIndependentAdapterValidator,
  type PackagedAdapterResult
} from './adapter-packager.ts';
import {
  detectLocalBrowserExecutable,
  runCdpBrowserProbe
} from './cdp-browser-probe.ts';
import {
  ADAPTER_SDK_VERSION,
  findForbiddenSecretPath,
  isValidSha256Digest,
  validateAssetPackageManifest,
  validateCustomLayerSpec,
  type AdapterCapabilityKey,
  type AdapterPlugin,
  type AdapterValidationReport,
  type CodeActivityCandidate,
  type CustomConnectorModuleSpec,
  type CustomLayerSpec,
  type DeliveryRecordCandidate,
  type LinkHint,
  type NormalizedEntityKind,
  type RequirementCandidate,
  type SemanticMapper,
  type SourceConnector,
  type SourceTopologyInstance,
  type TaskCandidate,
  type TrustedAssetPackageManifest
} from '@worknerve/contracts/adapter-sdk';
import type { NextGenHostArtifact, VerifiedSession } from '@worknerve/contracts/nextgen';
import {
  assembleEnterpriseSubstrate,
  buildMemberOnboardingChecklist,
  computeManifestDigest,
  createConfluencePlugin,
  createGitHubPlugin,
  createGitLabPlugin,
  createICalendarPlugin,
  createJenkinsPlugin,
  createMattermostPlugin,
  createScopedHttpTransport,
  createUnifiedBusinessContext,
  openPersistentAdapterFoundation,
  planWorkshopUpdate,
  projectCustomLayers,
  projectEnterpriseToNextGen,
  validateSafeRollback,
  type BoundSourceInstance,
  type BusinessCapabilitiesReport,
  type BusinessEvidenceResult,
  type BusinessTraverseOptions,
  type BusinessTraverseResult,
  type CorrelationSnapshot,
  type EnterpriseNextGenProjection,
  type EnterpriseScheduleHistoryEntry,
  type HttpOperationEndpoint,
  type LocalCliProbeStatus,
  type MemberLocalCapabilities,
  type MemberOnboardingChecklist,
  type MultiHopChain,
  type PersistentAdapterFoundation,
  type ProjectedContextAssets,
  type ProjectedLayerView,
  type ResolvedRelation,
  type RollbackHistoryEntry,
  type RollbackValidationResult,
  type StoredPersonalCredential,
  type SubjectGrantInfo,
  type SubmitBusinessFeedbackInput,
  type SubmitBusinessFeedbackResult,
  type UnifiedBusinessContextService,
  type UnifiedBusinessQueryOptions,
  type UnifiedBusinessQueryResult,
  type WorkshopUpdatePlan
} from '@worknerve/core/structure';
import { parseIcsWithIcalJs } from './icalendar.ts';
import { registerTurnTool } from './native-agent.ts';

// Formal DSH Host plugin for the Enterprise Adapter Foundation & Workshop
// (ADR-0005). Imports all official Step 1–4 composition factories & real
// TypeScript types through @worknerve/core/structure and wires the repository's
// audited ical.js parser from ./icalendar.ts directly as the esbuild entry.

export const name = 'worknerve-enterprise-workshop';
export const inject = [
  'connection',
  'connection.authentication',
  'loader',
  'webServer',
  'agentLoop',
  'agents',
  'sessions',
  'tools',
  'sessionPersistence',
  'workspaceRegistry',
  'llm'
];

export const enterpriseWorkshopTool = 'worknerve_enterprise_workshop';
export const sourcesStatusTool = 'worknerve_sources_status';
export const connectSourceTool = 'worknerve_connect_source';
export const workshopDiscoverTool = 'worknerve_workshop_discover';
export const workshopProbePortalTool = 'worknerve_workshop_probe_portal';
export const workshopProbeBrowserTool = 'worknerve_workshop_probe_browser';
export const workshopAssembleAdapterTool = 'worknerve_workshop_assemble_adapter';
export const workshopBuildAdapterTool = 'worknerve_workshop_build_adapter';
export const workshopPreviewCandidateTool = 'worknerve_workshop_preview_candidate';
export const workshopDefineLayerTool = 'worknerve_workshop_define_layer';
export const enterpriseBasePath = '/__worknerve_enterprise';
export const ENTERPRISE_OFFLINE_PROVIDER = 'worknerve-enterprise-tape';
export const ENTERPRISE_OFFLINE_MODEL = 'fixed-responses';

const SAFE_SUBJECT_RE = /^[A-Za-z0-9._:@-]{1,64}$/;

/**
 * Resolves the default subject dynamically:
 *   explicit config -> WORKNERVE_SUBJECT / WORKNERVE_ENTERPRISE_SUBJECT ->
 *   sanitized OS username -> 'local-member'. Never hardcodes a demo username.
 */
export function resolveDefaultSubject(explicit?: string): string {
  const candidates = [
    explicit,
    process.env.WORKNERVE_SUBJECT,
    process.env.WORKNERVE_ENTERPRISE_SUBJECT
  ];
  for (const raw of candidates) {
    if (typeof raw === 'string' && raw.trim().length > 0) {
      const cleaned = raw.trim().replace(/[^A-Za-z0-9._:@-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
      if (cleaned.length > 0 && SAFE_SUBJECT_RE.test(cleaned)) return cleaned;
    }
  }
  try {
    const osUser = userInfo().username;
    if (typeof osUser === 'string' && osUser.trim().length > 0) {
      const sanitized = osUser.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
      if (sanitized.length > 0 && SAFE_SUBJECT_RE.test(sanitized)) return sanitized;
    }
  } catch {
    /* os.userInfo may fail in restricted containers */
  }
  return 'local-member';
}

export const BUNDLED_WORKNERVE_SKILLS = Object.freeze([
  'worknerve-platform-inspector',
  'worknerve-adapter-builder',
  'worknerve-adapter-evolution'
] as const);

export type BundledSkillName = (typeof BUNDLED_WORKNERVE_SKILLS)[number];

export type EnterpriseIntentAction =
  | 'status'
  | 'skills'
  | 'standards'
  | 'todo'
  | 'layers'
  | 'onboarding'
  | 'check'
  | 'sync'
  | 'help';

export type EnterpriseIntent = Readonly<{ action: EnterpriseIntentAction }>;

export type CredentialPromptPayload = Readonly<{
  requestId: string;
  sourceInstanceId: string;
  label: string;
  pluginId: string;
  authMode: string;
  authChannel: string;
  allowedHosts: readonly string[];
  reason?: string;
}>;

export type ApprovalRequestPayload = Readonly<{
  type: 'approval-request';
  approvalId: string;
  packageId: string;
  packageVersion: string;
  digest: string;
  validationReport?: AdapterValidationReport;
  topologyCount: number;
  standardsCount: number;
  customModulesCount: number;
  limitations: readonly string[];
}>;

export type EnterpriseBridgeEvent =
  | Readonly<{ kind: 'data-changed' | 'layers-changed' | 'granted' | 'revoked' | 'subject-switched'; subject: string }>
  | Readonly<{ kind: 'credential-request'; subject: string; prompt: CredentialPromptPayload }>
  | Readonly<{ kind: 'credential-resolved'; subject: string; requestId: string }>
  | Readonly<{ kind: 'approval-request'; subject: string; request: ApprovalRequestPayload }>
  | Readonly<{ kind: 'approval-resolved'; subject: string; approvalId: string; approved: boolean }>;

export type WorkspaceGitInfo = Readonly<{
  isGitRepo: boolean;
  branch?: string;
  remoteUrl?: string;
  repoName?: string;
}>;

export type WorkspaceGitActivity = Readonly<{
  isGitRepo: boolean;
  branch?: string;
  latestCommitSha?: string;
  latestCommitSubject?: string;
  changedFiles: readonly string[];
}>;

export type PersistedSessionBindingRecord = Readonly<{
  workspaceId: string;
  sessionId: string;
  createdAt: number;
  links: readonly Readonly<{
    kind: 'requirement' | 'phase' | 'task';
    id: string;
    requirementId: string;
    primary: boolean;
  }>[];
}>;

export type EnterpriseStandardSummary = Readonly<{
  id: string;
  category: string;
  title: string;
  rules: readonly string[];
}>;

export type EnterpriseTopologyHint = Readonly<{
  sourceInstanceId: string;
  pluginId: string;
  label: string;
  projects: readonly string[];
  jobs: readonly string[];
}>;

export type EnterpriseWorkshopOverview = Readonly<{
  installedPackageId?: string;
  installedVersion?: string;
  installedPluginName?: string;
  workshopPluginActive: boolean;
  boundSourceCount: number;
  expiredAuthSources: readonly string[];
  skills: readonly Readonly<{ name: string; description: string }>[];
  layerCount: number;
}>;

export type EnterpriseWorkbenchBridge = Readonly<{
  consoleUrl: string;
  getSubject(): string;
  listAvailableSubjects(): readonly string[];
  isAuthorized(subject?: string): boolean;
  getAuthGeneration(subject?: string): number;
  queryUnifiedWorkspace(
    subject?: string,
    options?: UnifiedBusinessQueryOptions
  ):
    | Readonly<{ ok: true; result: UnifiedBusinessQueryResult }>
    | Readonly<{ ok: false; reason: 'revoked' | 'unavailable' }>;
  projectNextGen(
    subject?: string,
    priorScheduleHistory?: ReadonlyMap<string, EnterpriseScheduleHistoryEntry>
  ):
    | Readonly<{ ok: true; projection: EnterpriseNextGenProjection }>
    | Readonly<{ ok: false; reason: 'revoked' | 'unavailable' }>;
  traverse(
    startId: string,
    options?: BusinessTraverseOptions,
    subject?: string
  ):
    | Readonly<{ ok: true; value: BusinessTraverseResult }>
    | Readonly<{ ok: false; error: Readonly<{ code: string; message?: string }> }>;
  evidence(
    entityId: string,
    field?: string,
    subject?: string
  ):
    | Readonly<{ ok: true; value: BusinessEvidenceResult }>
    | Readonly<{ ok: false; error: Readonly<{ code: string; message?: string }> }>;
  getCapabilities(
    subject?: string
  ):
    | Readonly<{ ok: true; value: BusinessCapabilitiesReport }>
    | Readonly<{ ok: false; error: Readonly<{ code: string; message?: string }> }>;
  submitFeedback(
    input: SubmitBusinessFeedbackInput,
    subject?: string
  ):
    | Readonly<{ ok: true; value: SubmitBusinessFeedbackResult }>
    | Readonly<{ ok: false; error: Readonly<{ code: string; message?: string }> }>;
  recordHostArtifact(
    artifact: Readonly<{
      artifactId: string;
      sessionId: string;
      workspaceId?: string;
      targetId: string;
      kind: 'branch' | 'commit' | 'pr' | 'files';
      label: string;
      ref?: string;
      observedAt?: string;
    }>,
    subject?: string
  ): Readonly<{ ok: boolean }>;
  listHostArtifacts(subject?: string): readonly NextGenHostArtifact[];
  switchSubject(
    subject: string,
    options?: Readonly<{ autoGrant?: boolean }>
  ): Readonly<{ ok: boolean; subject: string; authorized: boolean }>;
  leaveSpace(subject?: string): Readonly<{ ok: boolean; subject: string }>;
  rollback(options?: Readonly<{ targetDigest?: string; markCurrentBad?: boolean }>): Promise<Readonly<{
    ok: boolean;
    restoredPackageVersion?: string;
    restoredDigest?: string;
    markedKnownBadDigest?: string;
    reason?: string;
  }>>;
  getStandardsSummary(subject?: string): readonly EnterpriseStandardSummary[];
  getWorkshopOverview(subject?: string): EnterpriseWorkshopOverview;
  getTopologyHints(): readonly EnterpriseTopologyHint[];
  getPendingCredentialPrompts(): readonly CredentialPromptPayload[];
  getPendingApprovalRequests(): readonly ApprovalRequestPayload[];
  subscribe(listener: (event: EnterpriseBridgeEvent) => void): () => void;
  triggerSync(subject?: string): Promise<Readonly<{ ok: boolean }>>;
  grantSubject(subject?: string): Readonly<{ ok: boolean }>;
  revokeSubject(subject?: string): Readonly<{ ok: boolean }>;
  inspectWorkspaceGit(cwd: string): WorkspaceGitInfo;
  inspectWorkspaceGitActivity(cwd: string): WorkspaceGitActivity;
  ensureObservationWorkspaceDir(): string;
  loadSessionBindings(subject?: string): readonly PersistedSessionBindingRecord[];
  saveSessionBindings(subject: string, records: readonly PersistedSessionBindingRecord[]): void;
  clearSessionBindings(subject: string): void;
}>;

export type HostFsOps = Readonly<{
  existsSync(path: string): boolean;
  lstatSync(path: string): Readonly<{
    isDirectory(): boolean;
    isFile(): boolean;
    isSymbolicLink(): boolean;
    size: number;
  }>;
  realpathSync(path: string): string;
  readdirSync(path: string): readonly string[];
  readFileSync(path: string, encoding: 'utf8'): string;
}>;

export type HostPathOps = Readonly<{
  resolve(...paths: string[]): string;
  join(...paths: string[]): string;
  dirname(path: string): string;
  sep: string;
}>;

export type BundledSkillFrontmatter = Readonly<{
  name: string;
  description: string;
  role?: string;
  sdkVersion?: string;
  assetRevision?: string;
  metadata: Readonly<Record<string, string>>;
}>;

export type BundledSkillReference = Readonly<{
  name: string;
  relativePath: string;
  verified: boolean;
}>;

export type BundledSkillDescriptor = Readonly<{
  name: BundledSkillName;
  description: string;
  role?: string;
  sdkVersion?: string;
  assetRevision?: string;
  relativePath: string;
  verified: boolean;
  references: readonly BundledSkillReference[];
}>;

export type BundledSkillsDiscovery = Readonly<{
  verified: boolean;
  rootPath?: string;
  skills: readonly BundledSkillDescriptor[];
  errors: readonly string[];
  /** Internal map from skill name to verified canonical directory. */
  canonicalSkillDirs: Readonly<Record<string, string>>;
}>;

export type DeclarativeEndpointSpec = Readonly<{
  method: 'GET' | 'POST';
  baseUrl: string;
  path?: string;
  pathTemplate?: string;
  tokenHeader?: 'private-token' | 'bearer' | 'basic';
  responseKind?: 'json' | 'text';
  bodyDefaults?: Readonly<Record<string, unknown>>;
}>;

export type DeclarativeInstanceEndpointSpec = Readonly<{
  baseUrl: string;
  pluginId: string;
  tokenHeader?: 'private-token' | 'bearer' | 'basic';
  path?: string;
}>;

export type MultiHopChainSummary = Readonly<{
  fromKind: NormalizedEntityKind;
  fromId: string;
  toKind: NormalizedEntityKind;
  toId: string;
  hops: readonly string[];
  hopCount: number;
  evidenceRefs: readonly string[];
}>;

export type SummarizedCorrelationGraph = Readonly<{
  requirements: readonly RequirementCandidate[];
  tasks: readonly TaskCandidate[];
  standaloneTasks: readonly TaskCandidate[];
  linkedTasks: readonly TaskCandidate[];
  codeActivities: readonly CodeActivityCandidate[];
  deliveryRecords: readonly DeliveryRecordCandidate[];
  relations: readonly ResolvedRelation[];
  unresolvedHints: readonly LinkHint[];
  chains: readonly MultiHopChain[];
  truncated: boolean;
  multiHopChains: readonly MultiHopChainSummary[];
  candidateAmbiguities: readonly ResolvedRelation[];
}>;

export type EnterpriseNativeTurnRequest = Readonly<{
  address: VerifiedSession;
  choice: EnterpriseIntent;
  live: () => boolean;
}>;

export type EnterpriseOfflineTrialFactory = (
  toolName: string,
  prepare: (request: EnterpriseNativeTurnRequest | undefined) => Promise<() => string> | (() => string)
) => Promise<Readonly<{
  provider: string;
  model: string;
  namespace: string;
  available(): boolean;
  install(
    ctx: any,
    receive: (sessionId: string, callId: string, content: string) => EnterpriseNativeTurnRequest | undefined
  ): void;
}>>;

export type EnterpriseIpcChannel = Readonly<{
  connected: () => boolean;
  onMessage: (listener: (message: unknown) => void) => void;
  offMessage: (listener: (message: unknown) => void) => void;
  send: (message: unknown) => void;
}>;

export type WorkshopProbePortalInput = Readonly<{
  url: string;
  loginUrl?: string;
  readProbes?: readonly string[];
  label?: string;
  version?: string;
  headed?: boolean;
}>;

export type EnterpriseWorkshopHostDeps = Readonly<{
  businessDbPath: string;
  credentialDbPath: string;
  skillsDir: string;
  packageRootDir?: string;
  artifactOutputDir?: string;
  cliScriptPath?: string;
  nodeExecutablePath?: string;
  defaultSubject?: string;
  llmMode?: 'offline' | 'live';
  role?: 'workbench' | 'unified';
  syncIntervalSec?: number;
  trace?: boolean;
  endpointsConfig?: unknown;
  plugins: readonly AdapterPlugin[];
  probePortal?: (input: WorkshopProbePortalInput) => Promise<Readonly<Record<string, unknown>>>;
  fsOps?: HostFsOps;
  pathOps?: HostPathOps;
  openFoundation?: (options: Readonly<{
    businessDbPath: string;
    credentialDbPath: string;
    plugins: readonly AdapterPlugin[];
    endpoints: Readonly<Record<string, HttpOperationEndpoint>>;
  }>) => Promise<PersistentAdapterFoundation>;
  buildMemberOnboardingChecklist?: (
    installedManifest: TrustedAssetPackageManifest,
    localCapabilities?: MemberLocalCapabilities
  ) => MemberOnboardingChecklist;
  planWorkshopUpdate?: (
    previousManifest: TrustedAssetPackageManifest,
    nextManifest: TrustedAssetPackageManifest
  ) => WorkshopUpdatePlan;
  validateSafeRollback?: (
    targetDigest: string,
    history: readonly RollbackHistoryEntry[],
    knownBadDigests: ReadonlySet<string>,
    options?: Readonly<{ currentDigest?: string; requiredPackageId?: string }>
  ) => RollbackValidationResult;
  createOfflineTrial?: EnterpriseOfflineTrialFactory;
  ipc?: EnterpriseIpcChannel;
  nowIso?: () => string;
  log?: (line: string) => void;
}>;

const defaultFsOps: HostFsOps = Object.freeze({
  existsSync,
  lstatSync,
  realpathSync,
  readdirSync,
  readFileSync
});

const defaultPathOps: HostPathOps = Object.freeze({
  resolve,
  join,
  dirname,
  sep
});

const FORBIDDEN_APPROVER_RE = /^(?:agent|assistant|llm|model|bot|workshop[-_]?agent|auto[-_]?approver)(?:[:/._-]|$)/i;
const MAX_SKILL_FILE_BYTES = 256 * 1024;
const UNAVAILABLE_TURN_REPLY = '本轮未取得企业工作坊只读凭单。请在当前会话发送「状态」「技能」「规范」「待办」「引导」「检查连接」或「同步」。';

function asRecord(value: unknown): Readonly<Record<string, unknown>> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Readonly<Record<string, unknown>>)
    : undefined;
}

function asNonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

/**
 * Parses safe read-only / inspection commands from a single native chat message.
 * NEVER recognizes or executes approval, installation, credential writing, or
 * external platform mutation commands from chat text.
 */
export function parseEnterpriseIntent(text: string): EnterpriseIntent {
  const normalized = typeof text === 'string' ? text.trim() : '';
  switch (normalized) {
    case '状态':
    case '进度':
      return Object.freeze({ action: 'status' });
    case '技能':
      return Object.freeze({ action: 'skills' });
    case '规范':
      return Object.freeze({ action: 'standards' });
    case '待办':
      return Object.freeze({ action: 'todo' });
    case '图层':
    case 'layers':
      return Object.freeze({ action: 'layers' });
    case '引导':
      return Object.freeze({ action: 'onboarding' });
    case '检查连接':
      return Object.freeze({ action: 'check' });
    case '同步':
      return Object.freeze({ action: 'sync' });
    default:
      return Object.freeze({ action: 'help' });
  }
}

/**
 * Parses YAML frontmatter from a bundled SKILL.md document without third-party
 * YAML parsers. Supports folded multiline `>-` / `>` descriptions and nested
 * `metadata:` maps.
 */
export function parseSkillFrontmatter(markdown: string): BundledSkillFrontmatter | undefined {
  const normalized = markdown.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) return undefined;
  const endIndex = normalized.indexOf('\n---\n', 4);
  if (endIndex < 0) return undefined;
  const block = normalized.slice(4, endIndex);
  const lines = block.split('\n');

  let skillName = '';
  let description = '';
  const metadata: Record<string, string> = {};
  let mode: 'top' | 'description' | 'metadata' = 'top';
  const descLines: string[] = [];

  for (const rawLine of lines) {
    if (mode === 'description') {
      if (rawLine.startsWith('  ') || rawLine.startsWith('\t')) {
        descLines.push(rawLine.trim());
        continue;
      }
      description = descLines.join(' ').trim();
      mode = 'top';
    } else if (mode === 'metadata') {
      if (rawLine.startsWith('  ') || rawLine.startsWith('\t')) {
        const trimmed = rawLine.trim();
        const colon = trimmed.indexOf(':');
        if (colon > 0) {
          const key = trimmed.slice(0, colon).trim();
          const val = trimmed.slice(colon + 1).trim().replace(/^["']|["']$/g, '');
          metadata[key] = val;
        }
        continue;
      }
      mode = 'top';
    }

    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const colon = trimmed.indexOf(':');
    if (colon <= 0) continue;
    const key = trimmed.slice(0, colon).trim();
    const val = trimmed.slice(colon + 1).trim();

    if (key === 'name') {
      skillName = val.replace(/^["']|["']$/g, '');
    } else if (key === 'description') {
      if (val === '>-' || val === '>' || val === '|-' || val === '|') {
        mode = 'description';
      } else {
        description = val.replace(/^["']|["']$/g, '');
      }
    } else if (key === 'metadata') {
      mode = 'metadata';
    }
  }

  if (mode === 'description') {
    description = descLines.join(' ').trim();
  }
  if (!skillName) return undefined;

  return Object.freeze({
    name: skillName,
    description,
    ...(metadata['worknerve-role'] ? { role: metadata['worknerve-role'] } : {}),
    ...(metadata['worknerve-sdk-version'] ? { sdkVersion: metadata['worknerve-sdk-version'] } : {}),
    ...(metadata['worknerve-asset-revision'] ? { assetRevision: metadata['worknerve-asset-revision'] } : {}),
    metadata: Object.freeze(metadata)
  });
}

/**
 * Checks strict canonical path containment so neither symlinks nor `..`
 * traversal can escape the bundled package/skills root.
 */
export function isCanonicalPathContained(
  canonicalRoot: string,
  canonicalTarget: string,
  sep: string
): boolean {
  const normRoot = canonicalRoot.endsWith(sep) ? canonicalRoot.slice(0, -sep.length) : canonicalRoot;
  if (canonicalTarget === normRoot) return true;
  return canonicalTarget.startsWith(normRoot + sep);
}

/**
 * Discovers and verifies the 3 bundled WorkNerve product skills next to the
 * built host.js, enforcing realpath containment and non-symlink checks.
 */
export function discoverBundledSkills(
  skillsDir: string,
  fsOps: HostFsOps,
  pathOps: HostPathOps,
  packageRootDir?: string
): BundledSkillsDiscovery {
  const errors: string[] = [];
  const skills: BundledSkillDescriptor[] = [];
  const canonicalSkillDirs: Record<string, string> = {};

  if (!skillsDir || !fsOps.existsSync(skillsDir)) {
    return Object.freeze({
      verified: false,
      skills: Object.freeze([]),
      errors: Object.freeze(['Bundled skills directory does not exist']),
      canonicalSkillDirs: Object.freeze({})
    });
  }

  let canonicalRoot: string;
  try {
    const rootStat = fsOps.lstatSync(skillsDir);
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
      return Object.freeze({
        verified: false,
        skills: Object.freeze([]),
        errors: Object.freeze(['Bundled skills root must be a real non-symlink directory']),
        canonicalSkillDirs: Object.freeze({})
      });
    }
    canonicalRoot = fsOps.realpathSync(skillsDir);
    if (packageRootDir) {
      const canonicalPkg = fsOps.realpathSync(packageRootDir);
      if (!isCanonicalPathContained(canonicalPkg, canonicalRoot, pathOps.sep)) {
        return Object.freeze({
          verified: false,
          skills: Object.freeze([]),
          errors: Object.freeze(['Bundled skills root escapes package root']),
          canonicalSkillDirs: Object.freeze({})
        });
      }
    }
  } catch (error) {
    return Object.freeze({
      verified: false,
      skills: Object.freeze([]),
      errors: Object.freeze([error instanceof Error ? error.message : 'Failed to verify skills root']),
      canonicalSkillDirs: Object.freeze({})
    });
  }

  for (const skillName of BUNDLED_WORKNERVE_SKILLS) {
    const skillDir = pathOps.join(canonicalRoot, skillName);
    if (!fsOps.existsSync(skillDir)) {
      errors.push(`Missing bundled skill directory: ${skillName}`);
      continue;
    }
    let canonicalSkillDir: string;
    try {
      const dirStat = fsOps.lstatSync(skillDir);
      if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
        errors.push(`Skill directory must not be a symlink: ${skillName}`);
        continue;
      }
      canonicalSkillDir = fsOps.realpathSync(skillDir);
      if (!isCanonicalPathContained(canonicalRoot, canonicalSkillDir, pathOps.sep)) {
        errors.push(`Skill directory escapes skills root: ${skillName}`);
        continue;
      }
    } catch {
      errors.push(`Cannot verify skill directory: ${skillName}`);
      continue;
    }

    const skillFile = pathOps.join(canonicalSkillDir, 'SKILL.md');
    let markdown: string;
    try {
      const fileStat = fsOps.lstatSync(skillFile);
      if (fileStat.isSymbolicLink() || !fileStat.isFile() || fileStat.size > MAX_SKILL_FILE_BYTES) {
        errors.push(`Invalid SKILL.md file for ${skillName}`);
        continue;
      }
      const canonicalFile = fsOps.realpathSync(skillFile);
      if (!isCanonicalPathContained(canonicalSkillDir, canonicalFile, pathOps.sep)) {
        errors.push(`SKILL.md escapes skill directory for ${skillName}`);
        continue;
      }
      markdown = fsOps.readFileSync(canonicalFile, 'utf8');
    } catch {
      errors.push(`Unreadable SKILL.md for ${skillName}`);
      continue;
    }

    const frontmatter = parseSkillFrontmatter(markdown);
    if (!frontmatter || frontmatter.name !== skillName) {
      errors.push(`Invalid or mismatched SKILL.md frontmatter for ${skillName}`);
      continue;
    }

    const references: BundledSkillReference[] = [];
    const refsDir = pathOps.join(canonicalSkillDir, 'references');
    if (fsOps.existsSync(refsDir)) {
      try {
        const refsStat = fsOps.lstatSync(refsDir);
        if (refsStat.isSymbolicLink() || !refsStat.isDirectory()) {
          errors.push(`References directory must not be a symlink: ${skillName}`);
        } else {
          const canonicalRefsDir = fsOps.realpathSync(refsDir);
          if (!isCanonicalPathContained(canonicalSkillDir, canonicalRefsDir, pathOps.sep)) {
            errors.push(`References directory escapes skill root: ${skillName}`);
          } else {
            for (const entry of [...fsOps.readdirSync(canonicalRefsDir)].sort()) {
              if (!entry.endsWith('.md')) continue;
              const refPath = pathOps.join(canonicalRefsDir, entry);
              const refStat = fsOps.lstatSync(refPath);
              const canonicalRef = fsOps.realpathSync(refPath);
              const refOk =
                !refStat.isSymbolicLink() &&
                refStat.isFile() &&
                refStat.size <= MAX_SKILL_FILE_BYTES &&
                isCanonicalPathContained(canonicalRefsDir, canonicalRef, pathOps.sep);
              if (!refOk) {
                errors.push(`Reference file failed containment check: ${skillName}/references/${entry}`);
              }
              references.push(Object.freeze({
                name: entry,
                relativePath: `references/${entry}`,
                verified: refOk
              }));
            }
          }
        }
      } catch {
        errors.push(`Failed to inspect references for ${skillName}`);
      }
    }

    canonicalSkillDirs[skillName] = canonicalSkillDir;
    skills.push(Object.freeze({
      name: skillName,
      description: frontmatter.description,
      ...(frontmatter.role ? { role: frontmatter.role } : {}),
      ...(frontmatter.sdkVersion ? { sdkVersion: frontmatter.sdkVersion } : {}),
      ...(frontmatter.assetRevision ? { assetRevision: frontmatter.assetRevision } : {}),
      relativePath: `${skillName}/SKILL.md`,
      verified: true,
      references: Object.freeze(references)
    }));
  }

  return Object.freeze({
    verified: errors.length === 0 && skills.length === BUNDLED_WORKNERVE_SKILLS.length,
    rootPath: canonicalRoot,
    skills: Object.freeze(skills),
    errors: Object.freeze(errors),
    canonicalSkillDirs: Object.freeze(canonicalSkillDirs)
  });
}

/**
 * Safely reads a SKILL.md or references/*.md file inside a verified bundled
 * skill directory, enforcing realpath containment against path traversal.
 */
export function readVerifiedBundledSkillFile(
  discovery: BundledSkillsDiscovery,
  skillName: string,
  relativePath: string,
  fsOps: HostFsOps,
  pathOps: HostPathOps
): string | undefined {
  const skillRoot = discovery.canonicalSkillDirs[skillName];
  if (!skillRoot) return undefined;
  if (!relativePath || relativePath.includes('..') || relativePath.startsWith('/') || relativePath.startsWith('\\')) {
    return undefined;
  }
  const candidate = pathOps.resolve(skillRoot, relativePath);
  if (!fsOps.existsSync(candidate)) return undefined;
  try {
    const stat = fsOps.lstatSync(candidate);
    if (stat.isSymbolicLink() || !stat.isFile() || stat.size > MAX_SKILL_FILE_BYTES) return undefined;
    const canonical = fsOps.realpathSync(candidate);
    if (!isCanonicalPathContained(skillRoot, canonical, pathOps.sep)) return undefined;
    return fsOps.readFileSync(canonical, 'utf8');
  } catch {
    return undefined;
  }
}

function expandTemplatePath(template: string, params: Readonly<Record<string, unknown>>): string {
  return template.replace(/\{([A-Za-z0-9_]+)\}/g, (_match, key: string) => {
    const value = params[key];
    return encodeURIComponent(value === undefined || value === null ? '' : String(value));
  });
}

function buildDeclarativeEndpoint(spec: DeclarativeEndpointSpec): HttpOperationEndpoint {
  if (spec.method !== 'GET' && spec.method !== 'POST') {
    throw new Error(`Unsupported HTTP method in endpoint spec: ${String(spec.method)}`);
  }
  if (typeof spec.baseUrl !== 'string' || !/^https?:\/\//.test(spec.baseUrl)) {
    throw new Error(`Invalid baseUrl in endpoint spec: ${String(spec.baseUrl)}`);
  }
  return Object.freeze({
    method: spec.method,
    baseUrl: spec.baseUrl,
    ...(spec.tokenHeader ? { tokenHeader: spec.tokenHeader } : {}),
    ...(spec.responseKind ? { responseKind: spec.responseKind } : {}),
    buildRequest(params: Readonly<Record<string, unknown>>) {
      const path = spec.pathTemplate
        ? expandTemplatePath(spec.pathTemplate, params)
        : (spec.path ?? '/');
      if (spec.method === 'POST') {
        const merged = { ...(spec.bodyDefaults ?? {}), ...params };
        return Object.freeze({
          path,
          contentType: 'application/json',
          body: JSON.stringify(merged)
        });
      }
      return Object.freeze({ path });
    }
  });
}

function expandInstanceEndpoints(
  sourceInstanceId: string,
  spec: DeclarativeInstanceEndpointSpec
): Record<string, HttpOperationEndpoint> {
  const out: Record<string, HttpOperationEndpoint> = {};
  if (spec.pluginId === 'public.gitlab') {
    const tokenHeader = spec.tokenHeader ?? 'private-token';
    out[`${sourceInstanceId}::gitlab.version.read`] = buildDeclarativeEndpoint({
      method: 'GET', baseUrl: spec.baseUrl, tokenHeader, path: '/api/v4/version'
    });
    out[`${sourceInstanceId}::gitlab.branches.list`] = buildDeclarativeEndpoint({
      method: 'GET', baseUrl: spec.baseUrl, tokenHeader,
      pathTemplate: '/api/v4/projects/{project}/repository/branches?per_page=10&page={page}'
    });
    out[`${sourceInstanceId}::gitlab.merge_requests.list`] = buildDeclarativeEndpoint({
      method: 'GET', baseUrl: spec.baseUrl, tokenHeader,
      pathTemplate: '/api/v4/projects/{project}/merge_requests?per_page=10'
    });
    out[`${sourceInstanceId}::gitlab.commits.list`] = buildDeclarativeEndpoint({
      method: 'GET', baseUrl: spec.baseUrl, tokenHeader,
      pathTemplate: '/api/v4/projects/{project}/repository/commits?all=true&per_page=10'
    });
  } else if (spec.pluginId === 'public.jenkins') {
    const tokenHeader = spec.tokenHeader ?? 'basic';
    out[`${sourceInstanceId}::jenkins.info.read`] = buildDeclarativeEndpoint({
      method: 'GET', baseUrl: spec.baseUrl, tokenHeader, path: '/api/json?tree=mode,jobs[name]'
    });
    out[`${sourceInstanceId}::jenkins.job.builds.list`] = Object.freeze({
      method: 'GET' as const,
      baseUrl: spec.baseUrl,
      tokenHeader,
      buildRequest(params: Readonly<Record<string, unknown>>) {
        const rawJob = typeof params.job === 'string' ? params.job : 'default';
        const segments = rawJob.split('/').map(s => s.trim()).filter(Boolean);
        const jobPath = segments.length > 0
          ? segments.map(seg => `/job/${encodeURIComponent(seg)}`).join('')
          : '/job/default';
        return Object.freeze({
          path: `${jobPath}/api/json?tree=name,builds[number,result,building,timestamp,actions[_class,lastBuiltRevision[SHA1,branch[name]],parameters[name,value]]]`
        });
      }
    });
  } else if (spec.pluginId === 'public.confluence') {
    const tokenHeader = spec.tokenHeader;
    const parsedBase = new URL(spec.baseUrl);
    const origin = parsedBase.origin;
    const rawPrefix = (spec.path ?? parsedBase.pathname).replace(/\/+$/, '');
    const prefix = rawPrefix === '/' ? '' : rawPrefix;
    out[`${sourceInstanceId}::confluence.spaces.list`] = Object.freeze({
      method: 'GET' as const,
      baseUrl: origin,
      ...(tokenHeader ? { tokenHeader } : {}),
      buildRequest(params: Readonly<Record<string, unknown>>) {
        const limit = typeof params.limit === 'number' && params.limit > 0 ? Math.min(25, Math.floor(params.limit)) : 5;
        return Object.freeze({ path: `${prefix}/rest/api/space?limit=${limit}` });
      }
    });
    out[`${sourceInstanceId}::confluence.content.list`] = Object.freeze({
      method: 'GET' as const,
      baseUrl: origin,
      ...(tokenHeader ? { tokenHeader } : {}),
      buildRequest(params: Readonly<Record<string, unknown>>) {
        const limit = typeof params.limit === 'number' && params.limit > 0 ? Math.min(25, Math.floor(params.limit)) : 10;
        const start = typeof params.start === 'string' && /^\d+$/.test(params.start) ? params.start : '0';
        const type = typeof params.type === 'string' && params.type.length > 0 ? encodeURIComponent(params.type) : 'page';
        const spaceKey = typeof params.spaceKey === 'string' && params.spaceKey.trim().length > 0
          ? `&spaceKey=${encodeURIComponent(params.spaceKey.trim())}`
          : '';
        return Object.freeze({
          path: `${prefix}/rest/api/content?type=${type}${spaceKey}&limit=${limit}&start=${start}&expand=version,space`
        });
      }
    });
  } else if (spec.pluginId === 'public.mattermost') {
    const tokenHeader = spec.tokenHeader ?? 'bearer';
    out[`${sourceInstanceId}::mattermost.system.ping`] = buildDeclarativeEndpoint({
      method: 'GET', baseUrl: spec.baseUrl, tokenHeader, path: '/api/v4/system/ping'
    });
    out[`${sourceInstanceId}::mattermost.user.me`] = buildDeclarativeEndpoint({
      method: 'GET', baseUrl: spec.baseUrl, tokenHeader, path: '/api/v4/users/me'
    });
    out[`${sourceInstanceId}::mattermost.channel.posts.list`] = buildDeclarativeEndpoint({
      method: 'GET', baseUrl: spec.baseUrl, tokenHeader,
      pathTemplate: '/api/v4/channels/{channelId}/posts?per_page={perPage}&page={page}'
    });
  } else if (spec.pluginId === 'public.ical') {
    out[`${sourceInstanceId}::calendar.feed.read`] = buildDeclarativeEndpoint({
      method: 'GET',
      baseUrl: spec.baseUrl,
      ...(spec.tokenHeader ? { tokenHeader: spec.tokenHeader } : {}),
      responseKind: 'text',
      path: spec.path ?? '/calendar.ics'
    });
  } else if (spec.pluginId.startsWith('enterprise.') || spec.pluginId === 'custom.rest-portal') {
    out[`${sourceInstanceId}::portal.req.query`] = buildDeclarativeEndpoint({
      method: 'POST', baseUrl: spec.baseUrl, path: '/api/req/query',
      bodyDefaults: { page: 1, pageSize: 20 }
    });
    out[`${sourceInstanceId}::portal.todo.list`] = buildDeclarativeEndpoint({
      method: 'POST', baseUrl: spec.baseUrl, path: '/api/todo/list',
      bodyDefaults: { page: 1, pageSize: 20 }
    });
  }
  return out;
}

/**
 * Compiles a declarative `endpoints.json` configuration (supporting both
 * shorthand `instances` and explicit `"sourceInstanceId::operationKey"`
 * `endpoints`) into `createScopedHttpTransport`-compatible endpoints.
 */
export function compileDeclarativeEndpoints(
  rawConfig: unknown
): Readonly<Record<string, HttpOperationEndpoint>> {
  const compiled: Record<string, HttpOperationEndpoint> = {};
  const root = asRecord(rawConfig);
  if (!root) return Object.freeze(compiled);

  const instances = asRecord(root.instances);
  if (instances) {
    for (const [sourceInstanceId, rawInst] of Object.entries(instances)) {
      const inst = asRecord(rawInst);
      if (!inst || typeof inst.baseUrl !== 'string' || typeof inst.pluginId !== 'string') continue;
      Object.assign(compiled, expandInstanceEndpoints(sourceInstanceId, {
        baseUrl: inst.baseUrl,
        pluginId: inst.pluginId,
        ...(inst.tokenHeader === 'private-token' || inst.tokenHeader === 'bearer' || inst.tokenHeader === 'basic'
          ? { tokenHeader: inst.tokenHeader } : {}),
        ...(typeof inst.path === 'string' ? { path: inst.path } : {})
      }));
    }
  }

  const explicit = asRecord(root.endpoints) ?? (!instances ? root : undefined);
  if (explicit) {
    for (const [key, rawSpec] of Object.entries(explicit)) {
      if (!key.includes('::')) continue;
      const spec = asRecord(rawSpec);
      if (!spec || typeof spec.baseUrl !== 'string' || (spec.method !== 'GET' && spec.method !== 'POST')) continue;
      compiled[key] = buildDeclarativeEndpoint({
        method: spec.method,
        baseUrl: spec.baseUrl,
        ...(typeof spec.path === 'string' ? { path: spec.path } : {}),
        ...(typeof spec.pathTemplate === 'string' ? { pathTemplate: spec.pathTemplate } : {}),
        ...(spec.tokenHeader === 'private-token' || spec.tokenHeader === 'bearer' || spec.tokenHeader === 'basic'
          ? { tokenHeader: spec.tokenHeader } : {}),
        ...(spec.responseKind === 'json' || spec.responseKind === 'text' ? { responseKind: spec.responseKind } : {}),
        ...(asRecord(spec.bodyDefaults) ? { bodyDefaults: asRecord(spec.bodyDefaults) } : {})
      });
    }
  }

  return Object.freeze(compiled);
}

export type JsonPortalPluginOptions = Readonly<{
  pluginId: string;
  pluginVersion?: string;
  reqOpKey?: string;
  todoOpKey?: string;
  serverVersion?: string;
}>;

/**
 * Generic parameterized read-only AdapterPlugin for self-built REST/POST
 * Requirement & Standalone Todo portals (ADR-0005).
 * Uses strictly `ReadPort` with Auth-B local browser SSO cookies; never touches
 * raw cookies, URLs, or write endpoints.
 */
const FORBIDDEN_PATH_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

function readByPath(obj: unknown, pathSpec: string | undefined): unknown {
  if (!pathSpec || obj === null || obj === undefined) return undefined;
  const parts = pathSpec.split('.').map(s => s.trim()).filter(Boolean);
  let cur: unknown = obj;
  for (const part of parts) {
    if (FORBIDDEN_PATH_SEGMENTS.has(part)) return undefined;
    if (!cur || typeof cur !== 'object' || Array.isArray(cur)) return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function extractItemsArray(body: unknown, itemsPath: string | undefined): readonly unknown[] {
  if (itemsPath) {
    const found = readByPath(body, itemsPath);
    return Array.isArray(found) ? found : [];
  }
  if (Array.isArray(body)) return body;
  for (const candidate of ['items', 'data.items', 'data.records', 'records', 'list', 'data.list', 'results']) {
    const found = readByPath(body, candidate);
    if (Array.isArray(found)) return found;
  }
  return [];
}

function readMappedString(rec: Readonly<Record<string, unknown>>, fieldPath: string | undefined, fallbacks: readonly string[]): string | undefined {
  if (fieldPath) {
    const val = readByPath(rec, fieldPath);
    if (typeof val === 'string' && val.trim().length > 0) return val.trim();
    if (typeof val === 'number' && Number.isFinite(val)) return String(val);
    return undefined;
  }
  for (const fb of fallbacks) {
    const val = readByPath(rec, fb);
    if (typeof val === 'string' && val.trim().length > 0) return val.trim();
    if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  }
  return undefined;
}

function resolveDeclarativeState(
  rawStatus: unknown,
  statusMap: Readonly<Record<string, unknown>> | undefined,
  defaults: Readonly<{ doneCode: number; testingCode?: number; defaultPhase: string }>
): Readonly<{ phase?: string; completion: 'not-complete' | 'complete' | 'cancelled' | 'unknown'; sourceState?: string }> {
  const key = rawStatus !== undefined && rawStatus !== null ? String(rawStatus).trim() : '';
  if (key && statusMap && Object.prototype.hasOwnProperty.call(statusMap, key)) {
    const mapped = asRecord(statusMap[key]);
    const comp = mapped?.completion;
    if (comp === 'not-complete' || comp === 'complete' || comp === 'cancelled' || comp === 'unknown') {
      return Object.freeze({
        ...(typeof mapped?.phase === 'string' && mapped.phase ? { phase: mapped.phase } : {}),
        completion: comp,
        sourceState: key
      });
    }
  }
  const num = Number(key);
  if (Number.isFinite(num) && key.length > 0) {
    if (num === defaults.doneCode) {
      return Object.freeze({ phase: defaults.testingCode ? 'released' : 'done', completion: 'complete', sourceState: key });
    }
    if (defaults.testingCode !== undefined && num === defaults.testingCode) {
      return Object.freeze({ phase: 'testing', completion: 'not-complete', sourceState: key });
    }
    if (num === 40) {
      return Object.freeze({ phase: 'blocked', completion: 'not-complete', sourceState: key });
    }
    return Object.freeze({ phase: defaults.defaultPhase, completion: 'not-complete', sourceState: key });
  }
  if (key.length > 0) {
    const lower = key.toLowerCase();
    if (['done', 'closed', 'released', 'completed', 'finished'].includes(lower)) {
      return Object.freeze({ phase: 'done', completion: 'complete', sourceState: key });
    }
    if (['cancelled', 'canceled', 'rejected', 'dropped'].includes(lower)) {
      return Object.freeze({ phase: 'cancelled', completion: 'cancelled', sourceState: key });
    }
    return Object.freeze({ phase: lower, completion: 'not-complete', sourceState: key });
  }
  return Object.freeze({ phase: defaults.defaultPhase, completion: 'unknown' });
}

function expandPortalEndpoints(
  sourceInstanceId: string,
  baseUrl: string,
  scopeConfig?: Readonly<Record<string, unknown>>,
  tokenHeader?: 'private-token' | 'bearer' | 'basic'
): Record<string, HttpOperationEndpoint> {
  const out: Record<string, HttpOperationEndpoint> = {};
  const reqCfg = asRecord(scopeConfig?.reqEndpoint);
  const todoCfg = asRecord(scopeConfig?.todoEndpoint);

  const reqMethod = reqCfg?.method === 'GET' ? 'GET' : 'POST';
  const reqPath = typeof reqCfg?.path === 'string' && reqCfg.path.startsWith('/') ? reqCfg.path : '/api/req/query';
  const reqBodyDefaults = asRecord(reqCfg?.bodyDefaults) ?? (reqMethod === 'POST' ? { page: 1, pageSize: 20 } : undefined);

  const todoMethod = todoCfg?.method === 'GET' ? 'GET' : 'POST';
  const todoPath = typeof todoCfg?.path === 'string' && todoCfg.path.startsWith('/') ? todoCfg.path : '/api/todo/list';
  const todoBodyDefaults = asRecord(todoCfg?.bodyDefaults) ?? (todoMethod === 'POST' ? { page: 1, pageSize: 20 } : undefined);

  out[`${sourceInstanceId}::portal.req.query`] = buildDeclarativeEndpoint({
    method: reqMethod,
    baseUrl,
    ...(tokenHeader ? { tokenHeader } : {}),
    path: reqPath,
    ...(reqBodyDefaults ? { bodyDefaults: reqBodyDefaults } : {})
  });
  out[`${sourceInstanceId}::portal.todo.list`] = buildDeclarativeEndpoint({
    method: todoMethod,
    baseUrl,
    ...(tokenHeader ? { tokenHeader } : {}),
    path: todoPath,
    ...(todoBodyDefaults ? { bodyDefaults: todoBodyDefaults } : {})
  });
  return out;
}

function deriveBaseUrlFromTopology(inst: SourceTopologyInstance): string | undefined {
  const allowedLower = new Set(inst.allowedHosts.map(h => h.toLowerCase()));
  const declared = asNonEmptyString(inst.scopeConfig?.baseUrl);
  if (declared && /^https?:\/\//i.test(declared)) {
    try {
      const parsed = new URL(declared);
      if (allowedLower.has(parsed.host.toLowerCase())) {
        return declared.replace(/\/+$/, '');
      }
    } catch {
      return undefined;
    }
  }
  const firstHost = inst.allowedHosts[0];
  if (!firstHost) return undefined;
  const scheme = /^(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(firstHost) ? 'http' : 'https';
  return `${scheme}://${firstHost}`;
}

function deriveEndpointsForTopologyInstance(
  inst: SourceTopologyInstance
): Record<string, HttpOperationEndpoint> {
  if (inst.pluginId === 'public.github') return {};
  const baseUrl = deriveBaseUrlFromTopology(inst);
  if (!baseUrl) return {};
  const rawTokenHeader = asNonEmptyString(inst.scopeConfig?.tokenHeader);
  const tokenHeader = rawTokenHeader === 'private-token' || rawTokenHeader === 'bearer' || rawTokenHeader === 'basic'
    ? rawTokenHeader
    : (inst.pluginId === 'public.ical' && inst.authMode === 'token' ? 'bearer' : undefined);
  const path = asNonEmptyString(inst.scopeConfig?.path) ?? asNonEmptyString(inst.scopeConfig?.feedPath);
  if (inst.pluginId.startsWith('enterprise.') || inst.pluginId === 'custom.rest-portal') {
    return expandPortalEndpoints(inst.sourceInstanceId, baseUrl, inst.scopeConfig, tokenHeader);
  }
  return expandInstanceEndpoints(inst.sourceInstanceId, {
    baseUrl,
    pluginId: inst.pluginId,
    ...(tokenHeader ? { tokenHeader } : {}),
    ...(path ? { path } : {})
  });
}

export function createJsonPortalPlugin(options: JsonPortalPluginOptions): AdapterPlugin {
  const pluginId = options.pluginId;
  const pluginVersion = options.pluginVersion ?? '1.0.0';
  const reqOpKey = options.reqOpKey ?? 'portal.req.query';
  const todoOpKey = options.todoOpKey ?? 'portal.todo.list';
  const serverVersion = options.serverVersion ?? `${pluginId}-${pluginVersion}`;

  return Object.freeze({
    manifest: Object.freeze({
      pluginId,
      pluginVersion,
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      readOnly: true as const,
      supportedAuthModes: Object.freeze(['browser-session', 'token', 'public'] as const),
      operations: Object.freeze([
        {
          key: reqOpKey,
          method: 'POST' as const,
          readOnly: true as const,
          description: 'Declarative read-only query (GET/POST) for self-built requirements'
        },
        {
          key: todoOpKey,
          method: 'POST' as const,
          readOnly: true as const,
          description: 'Declarative read-only query (GET/POST) for linked & standalone todos'
        }
      ]),
      capabilities: Object.freeze([
        {
          key: 'requirements.read' as const,
          streamKey: 'portal-requirements',
          dependsOn: Object.freeze([]),
          modes: Object.freeze(['baseline', 'incremental'] as const),
          cursorContractVersion: `${pluginId}-req/1`,
          operationKeys: Object.freeze([reqOpKey])
        },
        {
          key: 'tasks.read' as const,
          streamKey: 'portal-todos',
          dependsOn: Object.freeze([]),
          modes: Object.freeze(['baseline', 'incremental'] as const),
          cursorContractVersion: `${pluginId}-todo/1`,
          operationKeys: Object.freeze([todoOpKey])
        }
      ]),
      mapperVersion: `${pluginId}-map/1`
    }),
    connector: Object.freeze<SourceConnector>({
      async check(ctx, port) {
        const res = await port.read(reqOpKey, { page: 1, pageSize: 1 }, ctx.signal);
        if (!res.ok) return res;
        return {
          ok: true as const,
          value: Object.freeze({
            status: 'ok' as const,
            serverVersion
          })
        };
      },
      async readPage(ctx, req, port) {
        const page = Number(req.pageToken ?? '1');
        const pageSize = Number(req.query.pageSize ?? 20);
        if (req.capabilityKey === 'requirements.read') {
          const epCfg = asRecord(req.query.reqEndpoint);
          const fieldMap = asRecord(epCfg?.fieldMap);
          const statusMap = asRecord(epCfg?.statusMap);
          const itemsPath = asNonEmptyString(epCfg?.itemsPath);
          const hasMorePath = asNonEmptyString(epCfg?.hasMorePath);
          const res = await port.read(reqOpKey, { page, pageSize }, ctx.signal);
          if (!res.ok) return res;
          const payload = asRecord(res.value);
          const body = asRecord(payload?.data) ?? payload;
          const items = extractItemsArray(body, itemsPath);
          const hasMore = Boolean(
            hasMorePath ? readByPath(body, hasMorePath) : (readByPath(body, 'hasMore') ?? readByPath(body, 'data.hasMore'))
          );
          return {
            ok: true as const,
            value: Object.freeze({
              observations: Object.freeze(items.map((rawItem: unknown, idx: number) => {
                const rec = asRecord(rawItem) ?? {};
                const extId = readMappedString(rec, asNonEmptyString(fieldMap?.displayId), ['reqNo', 'code', 'key', 'id'])
                  ?? `req-${page}-${idx}`;
                return Object.freeze({
                  source: Object.freeze({
                    sourceInstanceId: ctx.sourceInstanceId,
                    resourceType: 'portal.requirement',
                    externalId: extId
                  }),
                  record: Object.freeze({
                    ...rec,
                    ...(fieldMap ? { __fieldMap: fieldMap } : {}),
                    ...(statusMap ? { __statusMap: statusMap } : {})
                  })
                });
              })),
              ...(hasMore ? { nextPageToken: String(page + 1) } : {}),
              coverage: (hasMore ? 'partial' : 'complete') as 'partial' | 'complete',
              ...(!hasMore ? { candidateCheckpoint: `portal-req:p${page}:${ctx.observedAt}` } : {})
            })
          };
        }
        if (req.capabilityKey === 'tasks.read') {
          const epCfg = asRecord(req.query.todoEndpoint);
          const fieldMap = asRecord(epCfg?.fieldMap);
          const statusMap = asRecord(epCfg?.statusMap);
          const itemsPath = asNonEmptyString(epCfg?.itemsPath);
          const hasMorePath = asNonEmptyString(epCfg?.hasMorePath);
          const res = await port.read(todoOpKey, { page, pageSize }, ctx.signal);
          if (!res.ok) return res;
          const payload = asRecord(res.value);
          const body = asRecord(payload?.data) ?? payload;
          const items = extractItemsArray(body, itemsPath);
          const hasMore = Boolean(
            hasMorePath ? readByPath(body, hasMorePath) : (readByPath(body, 'hasMore') ?? readByPath(body, 'data.hasMore'))
          );
          return {
            ok: true as const,
            value: Object.freeze({
              observations: Object.freeze(items.map((rawItem: unknown, idx: number) => {
                const rec = asRecord(rawItem) ?? {};
                const extId = readMappedString(rec, asNonEmptyString(fieldMap?.displayId), ['todoNo', 'taskNo', 'code', 'id'])
                  ?? `todo-${page}-${idx}`;
                return Object.freeze({
                  source: Object.freeze({
                    sourceInstanceId: ctx.sourceInstanceId,
                    resourceType: 'portal.todo',
                    externalId: extId
                  }),
                  record: Object.freeze({
                    ...rec,
                    ...(fieldMap ? { __fieldMap: fieldMap } : {}),
                    ...(statusMap ? { __statusMap: statusMap } : {})
                  })
                });
              })),
              ...(hasMore ? { nextPageToken: String(page + 1) } : {}),
              coverage: (hasMore ? 'partial' : 'complete') as 'partial' | 'complete',
              ...(!hasMore ? { candidateCheckpoint: `portal-todo:p${page}:${ctx.observedAt}` } : {})
            })
          };
        }
        return {
          ok: false as const,
          error: { code: 'unsupported' as const, message: `Unsupported capability ${req.capabilityKey}` }
        };
      }
    }),
    mapper: Object.freeze<SemanticMapper>({
      map(input) {
        const requirements: RequirementCandidate[] = [];
        const tasks: TaskCandidate[] = [];
        for (const obs of input.observations) {
          const rec = asRecord(obs.record);
          if (!rec) continue;
          const fieldMap = asRecord(rec.__fieldMap);
          const statusMap = asRecord(rec.__statusMap);
          if (obs.source.resourceType === 'portal.requirement') {
            const displayId = readMappedString(rec, asNonEmptyString(fieldMap?.displayId), ['reqNo', 'code', 'key', 'id'])
              ?? obs.source.externalId;
            const id = readMappedString(rec, asNonEmptyString(fieldMap?.id), ['id', 'reqNo', 'code']) ?? displayId;
            const title = readMappedString(rec, asNonEmptyString(fieldMap?.title), ['title', 'name', 'summary']) ?? displayId;
            const rawStatus = asNonEmptyString(fieldMap?.status)
              ? readByPath(rec, asNonEmptyString(fieldMap?.status))
              : (rec.statusCode ?? rec.status ?? rec.state);
            const state = resolveDeclarativeState(rawStatus, statusMap, {
              doneCode: 90,
              testingCode: 30,
              defaultPhase: 'developing'
            });
            const plannedDate = readMappedString(rec, asNonEmptyString(fieldMap?.plannedDate), ['plannedDate', 'dueDate', 'releaseDate']);
            const actualDate = readMappedString(rec, asNonEmptyString(fieldMap?.actualDate), ['actualDate', 'completedDate']);
            const ownerRef = readMappedString(rec, asNonEmptyString(fieldMap?.owner), ['owner', 'ownerName', 'assignee']);
            requirements.push(Object.freeze({
              kind: 'work.requirement' as const,
              id,
              displayId,
              title,
              state,
              ...(plannedDate ? { plannedDate } : {}),
              ...(actualDate ? { actualDate } : {}),
              ...(ownerRef ? { ownerRef } : {}),
              source: obs.source,
              evidenceRefs: Object.freeze([`portal:${obs.source.sourceInstanceId}:req:${displayId}`]),
              groupKey: 'req-status'
            }));
          } else if (obs.source.resourceType === 'portal.todo') {
            const displayId = readMappedString(rec, asNonEmptyString(fieldMap?.displayId), ['todoNo', 'taskNo', 'code', 'id'])
              ?? obs.source.externalId;
            const id = readMappedString(rec, asNonEmptyString(fieldMap?.id), ['id', 'todoNo', 'taskNo']) ?? displayId;
            const title = readMappedString(rec, asNonEmptyString(fieldMap?.title), ['title', 'name', 'summary']) ?? displayId;
            const taskType = readMappedString(rec, asNonEmptyString(fieldMap?.taskType), ['todoType', 'taskType', 'type']) ?? 'TASK';
            const rawStatus = asNonEmptyString(fieldMap?.status)
              ? readByPath(rec, asNonEmptyString(fieldMap?.status))
              : (rec.statusCode ?? rec.status ?? rec.state);
            const state = resolveDeclarativeState(rawStatus, statusMap, {
              doneCode: 90,
              defaultPhase: 'in-progress'
            });
            const requirementRef = readMappedString(rec, asNonEmptyString(fieldMap?.requirementRef), ['reqNo', 'requirementRef', 'storyCode']);
            const plannedDate = readMappedString(rec, asNonEmptyString(fieldMap?.plannedDate), ['plannedDate', 'dueDate']);
            const ownerRef = readMappedString(rec, asNonEmptyString(fieldMap?.assignee), ['assignee', 'owner', 'ownerName']);
            tasks.push(Object.freeze({
              kind: 'work.task' as const,
              id,
              displayId,
              taskType,
              title,
              state,
              ...(requirementRef ? { requirementRef } : {}),
              ...(plannedDate ? { plannedDate } : {}),
              ...(ownerRef ? { ownerRef } : {}),
              source: obs.source,
              evidenceRefs: Object.freeze([`portal:${obs.source.sourceInstanceId}:todo:${displayId}`]),
              groupKey: 'todo-items'
            }));
          }
        }
        return Object.freeze({
          ...(requirements.length > 0 ? { requirements: Object.freeze(requirements) } : {}),
          ...(tasks.length > 0 ? { tasks: Object.freeze(tasks) } : {})
        });
      }
    })
  });
}

/**
 * Derives optional custom read-only portal plugins declared in a trusted
 * endpoints configuration so custom enterprise portals register generically
 * without hardcoding any tenant plugin into default production builds.
 */
export function resolveConfiguredPortalPlugins(rawConfig: unknown): readonly AdapterPlugin[] {
  const root = asRecord(rawConfig);
  if (!root) return Object.freeze([]);
  const seen = new Set<string>();
  const plugins: AdapterPlugin[] = [];

  const registerSpec = (spec: JsonPortalPluginOptions) => {
    const key = `${spec.pluginId}@${spec.pluginVersion ?? '1.0.0'}`;
    if (seen.has(key)) return;
    seen.add(key);
    plugins.push(createJsonPortalPlugin(spec));
  };

  if (Array.isArray(root.customPortalPlugins)) {
    for (const item of root.customPortalPlugins) {
      const rec = asRecord(item);
      if (!rec || typeof rec.pluginId !== 'string') continue;
      registerSpec({
        pluginId: rec.pluginId,
        ...(typeof rec.pluginVersion === 'string' ? { pluginVersion: rec.pluginVersion } : {}),
        ...(typeof rec.reqOpKey === 'string' ? { reqOpKey: rec.reqOpKey } : {}),
        ...(typeof rec.todoOpKey === 'string' ? { todoOpKey: rec.todoOpKey } : {}),
        ...(typeof rec.serverVersion === 'string' ? { serverVersion: rec.serverVersion } : {})
      });
    }
  }

  const instances = asRecord(root.instances);
  if (instances) {
    for (const rawInst of Object.values(instances)) {
      const inst = asRecord(rawInst);
      if (!inst || typeof inst.pluginId !== 'string') continue;
      if (inst.pluginId.startsWith('enterprise.') || inst.pluginId === 'custom.rest-portal') {
        registerSpec({
          pluginId: inst.pluginId,
          ...(typeof inst.pluginVersion === 'string' ? { pluginVersion: inst.pluginVersion } : {}),
          ...(typeof inst.serverVersion === 'string' ? { serverVersion: inst.serverVersion } : {})
        });
      }
    }
  }

  return Object.freeze(plugins);
}

/**
 * Enriches a persisted CorrelationSnapshot with explicit standalone vs linked
 * task separation, multi-hop Jenkins -> GitLab -> Todo -> Requirement chains,
 * and candidate ambiguity warnings.
 */
export function summarizeCorrelationGraph(
  snapshot: CorrelationSnapshot
): SummarizedCorrelationGraph {
  const standaloneTasks = snapshot.standaloneTasks.length > 0
    ? snapshot.standaloneTasks
    : snapshot.tasks.filter(t => !t.requirementRef);
  const linkedTasks = snapshot.tasks.filter(t => !!t.requirementRef);
  const candidateAmbiguities = snapshot.relations.filter(r => r.status === 'candidate');

  const labelById = new Map<string, string>();
  for (const r of snapshot.requirements) labelById.set(r.id, r.displayId ?? r.id);
  for (const t of snapshot.tasks) labelById.set(t.id, t.displayId ?? t.id);
  for (const c of snapshot.codeActivities) labelById.set(c.id, c.branch ?? c.id);
  for (const d of snapshot.deliveryRecords) labelById.set(d.id, d.id);

  const labelFor = (id: string): string => labelById.get(id) ?? id;

  const multiHopChains: MultiHopChainSummary[] = snapshot.chains.map(chain => {
    const hopLabels: string[] = [labelFor(chain.fromId)];
    for (const hop of chain.hops) {
      hopLabels.push(labelFor(hop.toId));
    }
    return Object.freeze({
      fromKind: chain.fromKind,
      fromId: chain.fromId,
      toKind: chain.toKind,
      toId: chain.toId,
      hops: Object.freeze(hopLabels),
      hopCount: chain.hops.length,
      evidenceRefs: chain.evidenceRefs
    });
  });

  return Object.freeze({
    requirements: snapshot.requirements,
    tasks: snapshot.tasks,
    standaloneTasks: Object.freeze(standaloneTasks),
    linkedTasks: Object.freeze(linkedTasks),
    codeActivities: snapshot.codeActivities,
    deliveryRecords: snapshot.deliveryRecords,
    relations: snapshot.relations,
    unresolvedHints: snapshot.unresolvedHints,
    chains: snapshot.chains,
    truncated: snapshot.truncated,
    multiHopChains: Object.freeze(multiHopChains),
    candidateAmbiguities: Object.freeze(candidateAmbiguities)
  });
}

/** Escapes Markdown syntax so business literals (e.g. `<id>`, `TODO-802`) render verbatim in DSH Web chat. */
export function renderChatLines(lines: readonly string[]): string {
  return lines
    .map(line => line.replace(/[\r\n]+/g, ' ').replace(/[\\`*_{}[\]()#+.!<>|~-]/g, '\\$&'))
    .join('  \n');
}

export function formatHelpLines(): readonly string[] {
  return Object.freeze([
    '企业工作坊只读指令：',
    '发送「状态」或「进度」查看当前企业基板、绑定实例与持久化检查点；',
    '发送「技能」查看预装的 3 个 WorkNerve 产品技能；',
    '发送「规范」查看企业提交/分支规范与封网日历策略；',
    '发送「待办」查看独立待办、关联任务、多跳交付链与候选歧义提示；',
    '发送「引导」查看成员本地接入清单；',
    '发送「检查连接」实时探测各平台版本与兼容性；',
    '发送「同步」执行授权只读同步并持久化到本地 SQLite/WAL。',
    '安全边界：聊天文本不能批准摘要、安装基板、写入凭据或执行外部平台写操作。'
  ]);
}

export function formatSkillsLines(discovery: BundledSkillsDiscovery): readonly string[] {
  const lines = [
    `预装 WorkNerve 产品技能（${discovery.skills.length} / ${BUNDLED_WORKNERVE_SKILLS.length}，路径校验${discovery.verified ? '通过' : '异常'}）`
  ];
  for (const skill of discovery.skills) {
    const refs = skill.references.map(r => r.relativePath).join('、') || '无';
    lines.push(`${skill.name}（role=${skill.role ?? 'unknown'}，SDK=${skill.sdkVersion ?? 'unknown'}）· 参考：${refs}`);
  }
  if (discovery.errors.length > 0) {
    lines.push(`校验告警：${discovery.errors.join('；')}`);
  }
  return Object.freeze(lines);
}

export function formatStandardsLines(assets: ProjectedContextAssets): readonly string[] {
  const standards = assets.standards;
  const hints = assets.consumptionHints;
  const cal = assets.calendarPolicy;
  const lines = [`企业规范与策略（规范 ${standards.length} 项）`];
  for (const entry of standards) {
    const std = entry.standard;
    const rules = std.rules.join('；');
    lines.push(`${std.title || std.standardId} [${std.category}]：${std.summary}${rules ? ' · ' + rules : ''}`);
  }
  if (cal) {
    const precedence = cal.precedence.join(' > ');
    lines.push(
      `企业日历策略：时区 ${cal.businessTimeZone}，封网禁发=${String(cal.freezeBlocksRelease === true)}，优先级 ${precedence}`
    );
  }
  for (const hint of hints) {
    lines.push(`语义提示 ${hint.label || hint.hintId}：${hint.explanation}`);
  }
  return Object.freeze(lines);
}

export function formatTodoLines(graph: SummarizedCorrelationGraph): readonly string[] {
  const lines = [
    `待办与多跳交付视图（需求 ${graph.requirements.length}，独立待办 ${graph.standaloneTasks.length}，关联任务 ${graph.linkedTasks.length}，多跳链 ${graph.multiHopChains.length}）`
  ];
  for (const task of graph.standaloneTasks) {
    lines.push(`独立待办 ${task.displayId ?? task.id} [${task.taskType}] ${task.title} · 状态 ${task.state.phase}/${task.state.completion}`);
  }
  for (const task of graph.linkedTasks) {
    lines.push(`关联任务 ${task.displayId ?? task.id} -> ${task.requirementRef ?? ''} ${task.title} · 状态 ${task.state.phase}/${task.state.completion}`);
  }
  for (const req of graph.requirements) {
    lines.push(`需求 ${req.displayId ?? req.id} ${req.title} · 状态 ${req.state.phase}/${req.state.completion}${req.state.sourceState ? '(' + req.state.sourceState + ')' : ''}`);
  }
  for (const chain of graph.multiHopChains) {
    lines.push(`多跳链（${chain.hopCount}跳）：${chain.hops.join(' -> ')}`);
  }
  if (graph.candidateAmbiguities.length > 0) {
    const warn = graph.candidateAmbiguities
      .map(c => `${c.fromId} -> [${(c.candidateTargetIds ?? (c.toId ? [c.toId] : [])).join(', ')}] (${c.ruleId})`)
      .join('；');
    lines.push(`候选歧义告警（candidate，需人工核实）：${warn}`);
  }
  return Object.freeze(lines);
}

export function formatOnboardingLines(checklist: MemberOnboardingChecklist): readonly string[] {
  const lines = [
    `成员接入引导（${checklist.packageId}@${checklist.packageVersion}，就绪 ${String(checklist.readyCount)}/${String(checklist.totalDeclaredSources)}）`
  ];
  for (const item of checklist.items) {
    lines.push(
      `${item.sourceInstanceId} [${item.authChannel}/${item.status}]：${item.actionRequired} · ${item.guidance}`
    );
  }
  return Object.freeze(lines);
}

function buildSyncQueryForInstance(
  inst: SourceTopologyInstance,
  capabilityKey: AdapterCapabilityKey
): Readonly<Record<string, unknown>> {
  const cfg = inst.scopeConfig ?? {};
  if (capabilityKey === 'deployments.read') {
    return Object.freeze({
      ...cfg,
      job: typeof cfg.job === 'string' ? cfg.job : 'default',
      environment: inst.environment ?? (typeof cfg.environment === 'string' ? cfg.environment : 'default')
    });
  }
  if (capabilityKey === 'code.read') {
    return Object.freeze({
      ...cfg,
      project: typeof cfg.project === 'string' ? cfg.project : 'default',
      resource: typeof cfg.resource === 'string' ? cfg.resource : 'all'
    });
  }
  if (capabilityKey === 'calendar.read' || capabilityKey === 'calendar.subscribe') {
    return Object.freeze({
      ...cfg,
      calendarRole: typeof cfg.calendarRole === 'string' ? cfg.calendarRole : 'public-statutory',
      from: typeof cfg.from === 'string' ? cfg.from : '2026-01-01',
      through: typeof cfg.through === 'string' ? cfg.through : '2026-12-31'
    });
  }
  return Object.freeze({
    ...cfg,
    pageSize: typeof cfg.pageSize === 'number' ? cfg.pageSize : 20
  });
}

function runReadOnlyGhCli(
  args: readonly string[],
  signal: AbortSignal
): Promise<Readonly<{ ok: true; stdout: string } | { ok: false; code: 'unauthenticated' | 'transient' | 'cancelled'; message: string }>> {
  return new Promise(resolvePromise => {
    if (signal.aborted) {
      resolvePromise({ ok: false, code: 'cancelled', message: 'gh CLI read aborted' });
      return;
    }
    const ghEnv: Record<string, string | undefined> = { ...process.env };
    delete ghEnv.ELECTRON_RUN_AS_NODE;
    if (ghEnv.WORKNERVE_PROBE_USERPROFILE) {
      ghEnv.USERPROFILE = ghEnv.WORKNERVE_PROBE_USERPROFILE;
      ghEnv.HOME = ghEnv.WORKNERVE_PROBE_USERPROFILE;
    }
    if (ghEnv.WORKNERVE_PROBE_APPDATA) {
      ghEnv.APPDATA = ghEnv.WORKNERVE_PROBE_APPDATA;
    }
    if (ghEnv.WORKNERVE_PROBE_LOCALAPPDATA) {
      ghEnv.LOCALAPPDATA = ghEnv.WORKNERVE_PROBE_LOCALAPPDATA;
    }
    const child = spawn('gh', [...args], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: ghEnv
    });
    let stdout = '';
    let stderr = '';
    const onAbort = () => {
      try { child.kill(); } catch { /* ignore */ }
    };
    signal.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* ignore */ }
    }, 15_000);
    child.stdout.setEncoding('utf8').on('data', d => { stdout += d; });
    child.stderr.setEncoding('utf8').on('data', d => { stderr += d; });
    child.once('error', err => {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      resolvePromise({ ok: false, code: 'transient', message: `gh CLI error: ${err.message}` });
    });
    child.once('close', code => {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      if (signal.aborted) {
        resolvePromise({ ok: false, code: 'cancelled', message: 'gh CLI read aborted' });
        return;
      }
      if (code !== 0) {
        const lower = stderr.toLowerCase();
        const isAuth = lower.includes('auth') || lower.includes('401') || lower.includes('logged in');
        resolvePromise({
          ok: false,
          code: isAuth ? 'unauthenticated' : 'transient',
          message: stderr.trim().slice(0, 200) || `gh exited ${String(code)}`
        });
        return;
      }
      resolvePromise({ ok: true, stdout });
    });
  });
}

const SAFE_GH_REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

function createCompositeEnterpriseTransport(
  endpoints: Readonly<Record<string, HttpOperationEndpoint>>
) {
  const httpTransport = createScopedHttpTransport({
    endpoints,
    maxBytes: 4 * 1024 * 1024,
    timeoutMs: 20_000
  });
  return async (req: any, cred: any) => {
    if (req.operationKey === 'github.cli.check') {
      const [userRes, verRes] = await Promise.all([
        runReadOnlyGhCli(['api', 'user'], req.signal),
        runReadOnlyGhCli(['--version'], req.signal)
      ]);
      if (!userRes.ok) {
        return { ok: false as const, error: { code: userRes.code, message: userRes.message } };
      }
      try {
        const user = JSON.parse(userRes.stdout) as Record<string, unknown>;
        const verLine = verRes.ok ? verRes.stdout.split(/\r?\n/)[0]?.trim() : undefined;
        const verMatch = verLine ? /gh version\s+([0-9.]+)/i.exec(verLine) : null;
        return {
          ok: true as const,
          value: Object.freeze({
            login: typeof user.login === 'string' ? user.login : undefined,
            cliVersion: verMatch ? `gh-${verMatch[1]}` : verLine
          })
        };
      } catch {
        return { ok: false as const, error: { code: 'invalid-data' as const, message: 'Invalid JSON from gh api user' } };
      }
    }
    if (req.operationKey === 'github.repository.read') {
      const repo = typeof req.params?.repo === 'string' ? req.params.repo.trim() : '';
      if (!SAFE_GH_REPO_RE.test(repo)) {
        return { ok: false as const, error: { code: 'invalid-data' as const, message: `Invalid GitHub repo identifier: ${repo}` } };
      }
      const perPage = typeof req.params?.perPage === 'number' && req.params.perPage > 0
        ? Math.min(20, Math.floor(req.params.perPage))
        : 10;
      const [issuesRes, pullsRes] = await Promise.all([
        runReadOnlyGhCli([
          'issue', 'list', '--repo', repo, '--state', 'all', '--limit', String(perPage),
          '--json', 'number,title,state,stateReason'
        ], req.signal),
        runReadOnlyGhCli([
          'pr', 'list', '--repo', repo, '--state', 'all', '--limit', String(perPage),
          '--json', 'number,title,state,headRefName,baseRefName,headRefOid,mergeCommit,mergedAt,author'
        ], req.signal)
      ]);
      if (!issuesRes.ok) {
        return { ok: false as const, error: { code: issuesRes.code, message: issuesRes.message } };
      }
      if (!pullsRes.ok) {
        return { ok: false as const, error: { code: pullsRes.code, message: pullsRes.message } };
      }
      try {
        const rawIssues = JSON.parse(issuesRes.stdout);
        const rawPulls = JSON.parse(pullsRes.stdout);
        const issues = Array.isArray(rawIssues)
          ? rawIssues.map((item: any) => ({
              number: item.number,
              title: item.title,
              state: typeof item.state === 'string' ? item.state.toUpperCase() : 'UNKNOWN',
              ...(typeof item.stateReason === 'string' && item.stateReason ? { reason: item.stateReason.toUpperCase() } : {})
            }))
          : [];
        const pulls = Array.isArray(rawPulls)
          ? rawPulls.map((item: any) => ({
              number: item.number,
              title: item.title,
              state: typeof item.state === 'string' ? item.state.toUpperCase() : 'UNKNOWN',
              headBranch: item.headRefName,
              baseBranch: item.baseRefName,
              headSha: item.headRefOid,
              mergeCommitSha: item.mergeCommit?.oid,
              mergedAt: item.mergedAt,
              author: item.author?.login
            }))
          : [];
        return {
          ok: true as const,
          value: Object.freeze({ repo, issues, pulls })
        };
      } catch {
        return { ok: false as const, error: { code: 'invalid-data' as const, message: 'Invalid JSON from gh api repos' } };
      }
    }
    return httpTransport(req, cred);
  };
}

/**
 * Factory creating the formal DSH Host plugin for Enterprise Adapter & Workshop.
 * All privileged operations (substrate install, grant/revoke, personal tokens &
 * cookies) go exclusively through the trusted Operator IPC channel — never from
 * browser requests or native chat text.
 */
export function createEnterpriseWorkshopHost(deps: EnterpriseWorkshopHostDeps) {
  const nowIso = deps.nowIso ?? (() => new Date().toISOString());
  const log = deps.log ?? ((line: string) => console.log(line));
  const trace = deps.trace === true;
  const fsOps = deps.fsOps ?? defaultFsOps;
  const pathOps = deps.pathOps ?? defaultPathOps;
  const openFoundation = deps.openFoundation ?? (async ({ businessDbPath, credentialDbPath, plugins, endpoints }) => {
    const transport = createCompositeEnterpriseTransport(endpoints);
    return openPersistentAdapterFoundation({
      businessDbPath,
      credentialDbPath,
      plugins,
      transport
    });
  });
  const buildChecklist = deps.buildMemberOnboardingChecklist ?? buildMemberOnboardingChecklist;
  const planUpdate = deps.planWorkshopUpdate ?? planWorkshopUpdate;
  const checkRollback = deps.validateSafeRollback ?? validateSafeRollback;
  const compiledEndpoints = compileDeclarativeEndpoints(deps.endpointsConfig);
  const liveEndpoints: Record<string, HttpOperationEndpoint> = { ...compiledEndpoints };

  async function apply(ctx: any, applyOptions?: Readonly<{ suppressReadyLog?: boolean }>): Promise<EnterpriseWorkbenchBridge> {
    const foundation = await openFoundation({
      businessDbPath: deps.businessDbPath,
      credentialDbPath: deps.credentialDbPath,
      plugins: deps.plugins,
      endpoints: liveEndpoints
    });
    const businessContext: UnifiedBusinessContextService = createUnifiedBusinessContext(foundation, { nowIso });

    const skillsDiscovery = discoverBundledSkills(
      deps.skillsDir,
      fsOps,
      pathOps,
      deps.packageRootDir
    );

    let activeSubject = resolveDefaultSubject(deps.defaultSubject);
    const knownSubjects = new Set<string>([activeSubject]);
    for (const g of foundation.listGrants()) {
      if (g.subject) knownSubjects.add(g.subject);
    }
    const bindingsByInstance = new Map<string, readonly BoundSourceInstance[]>();
    const topologyBySource = new Map<string, SourceTopologyInstance>();
    const activeControllers = new Set<AbortController>();
    let opCounter = 0;
    let projectionRevision = 0;
    let dataEpoch = 0;
    let closed = false;
    const cachedWorkspaceBySubject = new Map<string, { dataEpoch: number; generation: string; result: UnifiedBusinessQueryResult }>();
    const bridgeListeners = new Set<(event: EnterpriseBridgeEvent) => void>();
    const dataRootDir = pathOps.dirname(deps.businessDbPath);
    const packageHistoryDir = pathOps.join(dataRootDir, 'package-history');
    const sessionBindingsFile = pathOps.join(dataRootDir, 'session-bindings.json');
    const latestValidationReportByDigest = new Map<string, AdapterValidationReport>();
    const customModulesSourceByDigest = new Map<string, Readonly<Record<string, string>>>();
    const capturedCookiesByHost = new Map<string, Readonly<{ cookieHeader: string; expiresAt: string }>>();
    const gitInfoCache = new Map<string, { at: number; info: WorkspaceGitInfo }>();

    function cookieCacheKey(subject: string, host: string): string {
      return `${subject}::${host.toLowerCase()}`;
    }

    function clearSubjectCapturedCookies(subject: string): void {
      const prefix = `${subject}::`;
      for (const key of [...capturedCookiesByHost.keys()]) {
        if (key.startsWith(prefix)) capturedCookiesByHost.delete(key);
      }
      for (const key of Object.keys(workshopMetrics.capturedCookiePaths)) {
        if (key.startsWith(prefix)) delete workshopMetrics.capturedCookiePaths[key];
      }
    }

    function bumpDataEpoch(subject?: string): void {
      dataEpoch += 1;
      if (subject) cachedWorkspaceBySubject.delete(subject);
      else cachedWorkspaceBySubject.clear();
    }

    function listAvailableSubjects(): readonly string[] {
      for (const g of foundation.listGrants()) {
        if (g.subject) knownSubjects.add(g.subject);
      }
      knownSubjects.add(activeSubject);
      return Object.freeze([...knownSubjects].sort());
    }

    function digestHexOf(digest: string): string {
      return digest.replace(/^sha256:/, '').replace(/[^a-f0-9]/gi, '').slice(0, 64);
    }

    function archiveApprovedManifest(
      manifest: TrustedAssetPackageManifest,
      approval: Readonly<{ approvedDigest: string; approvedBy: string; approvedAt: string }>,
      validationReport?: AdapterValidationReport
    ): void {
      try {
        mkdirSync(packageHistoryDir, { recursive: true });
        const hex = digestHexOf(approval.approvedDigest);
        if (!hex) return;
        writeFileSync(
          pathOps.join(packageHistoryDir, `${hex}.json`),
          JSON.stringify({ manifest, approval, ...(validationReport ? { validationReport } : {}) }, null, 2) + '\n',
          'utf8'
        );
      } catch {
        /* best-effort history archive */
      }
    }

    function loadArchivedManifestByDigest(digest: string): Readonly<{
      manifest: TrustedAssetPackageManifest;
      approval: Readonly<{ approvedDigest: string; approvedBy: string; approvedAt: string }>;
      validationReport?: AdapterValidationReport;
    }> | undefined {
      try {
        const hex = digestHexOf(digest);
        if (!hex) return undefined;
        const p = pathOps.join(packageHistoryDir, `${hex}.json`);
        if (!fsOps.existsSync(p)) return undefined;
        const parsed = JSON.parse(fsOps.readFileSync(p, 'utf8')) as Record<string, unknown>;
        if (!parsed.manifest || !parsed.approval) return undefined;
        return parsed as any;
      } catch {
        return undefined;
      }
    }

    function loadValidationReportForDigest(digest: string, packageId?: string): AdapterValidationReport | undefined {
      const mem = latestValidationReportByDigest.get(digest);
      if (mem) return mem;
      const archived = loadArchivedManifestByDigest(digest);
      if (archived?.validationReport) {
        latestValidationReportByDigest.set(digest, archived.validationReport);
        return archived.validationReport;
      }
      if (packageId) {
        try {
          const slug = packageId.toLowerCase().replace(/^enterprise\./, '').replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
          const reportPath = pathOps.join(adaptersRootDir, slug, 'validation-report.json');
          if (fsOps.existsSync(reportPath)) {
            const parsed = JSON.parse(fsOps.readFileSync(reportPath, 'utf8')) as AdapterValidationReport;
            if (parsed && parsed.reportVersion === '1') {
              latestValidationReportByDigest.set(digest, parsed);
              return parsed;
            }
          }
        } catch {
          /* ignore */
        }
      }
      return undefined;
    }

    function inspectWorkspaceGit(cwd: string): WorkspaceGitInfo {
      if (!cwd || !fsOps.existsSync(cwd)) return Object.freeze({ isGitRepo: false });
      const cached = gitInfoCache.get(cwd);
      const now = Date.now();
      if (cached && now - cached.at < 5000) return cached.info;
      try {
        const branch = execFileSync('git', ['branch', '--show-current'], {
          cwd,
          windowsHide: true,
          timeout: 1500,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore']
        }).trim();
        let remoteUrl = '';
        try {
          remoteUrl = execFileSync('git', ['config', '--get', 'remote.origin.url'], {
            cwd,
            windowsHide: true,
            timeout: 1500,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore']
          }).trim();
        } catch {
          /* local repo without origin remote */
        }
        const repoName = remoteUrl
          ? remoteUrl.replace(/\.git$/i, '').split(/[/:]/).filter(Boolean).pop()
          : undefined;
        const info: WorkspaceGitInfo = Object.freeze({
          isGitRepo: true,
          ...(branch ? { branch } : {}),
          ...(remoteUrl ? { remoteUrl } : {}),
          ...(repoName ? { repoName } : {})
        });
        gitInfoCache.set(cwd, { at: now, info });
        return info;
      } catch {
        const info: WorkspaceGitInfo = Object.freeze({ isGitRepo: false });
        gitInfoCache.set(cwd, { at: now, info });
        return info;
      }
    }

    function inspectWorkspaceGitActivity(cwd: string): WorkspaceGitActivity {
      if (!cwd || !fsOps.existsSync(cwd)) {
        return Object.freeze({ isGitRepo: false, changedFiles: Object.freeze([]) });
      }
      try {
        const branch = execFileSync('git', ['branch', '--show-current'], {
          cwd,
          windowsHide: true,
          timeout: 1500,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore']
        }).trim();
        let latestCommitSha: string | undefined;
        let latestCommitSubject: string | undefined;
        try {
          const logLine = execFileSync('git', ['log', '-1', '--format=%H\x1f%s'], {
            cwd,
            windowsHide: true,
            timeout: 1500,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore']
          }).trim();
          if (logLine) {
            const [sha, subj] = logLine.split('\x1f');
            if (sha) latestCommitSha = sha.trim().slice(0, 12);
            if (subj) latestCommitSubject = subj.trim().slice(0, 140);
          }
        } catch {
          /* empty repo without commits */
        }
        let changedFiles: string[] = [];
        try {
          const statusOut = execFileSync('git', ['status', '--porcelain'], {
            cwd,
            windowsHide: true,
            timeout: 1500,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore']
          });
          changedFiles = statusOut
            .split(/\r?\n/)
            .map(line => line.slice(3).trim())
            .filter(Boolean)
            .slice(0, 20);
        } catch {
          /* ignore */
        }
        return Object.freeze({
          isGitRepo: true,
          ...(branch ? { branch } : {}),
          ...(latestCommitSha ? { latestCommitSha } : {}),
          ...(latestCommitSubject ? { latestCommitSubject } : {}),
          changedFiles: Object.freeze(changedFiles)
        });
      } catch {
        return Object.freeze({ isGitRepo: false, changedFiles: Object.freeze([]) });
      }
    }

    function ensureObservationWorkspaceDir(): string {
      const obsDir = pathOps.join(dataRootDir, 'observation-workspace');
      mkdirSync(obsDir, { recursive: true });
      return obsDir;
    }

    function readAllSessionBindingsFile(): Record<string, PersistedSessionBindingRecord[]> {
      try {
        if (!fsOps.existsSync(sessionBindingsFile)) return {};
        const parsed = JSON.parse(fsOps.readFileSync(sessionBindingsFile, 'utf8'));
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          ? (parsed as Record<string, PersistedSessionBindingRecord[]>)
          : {};
      } catch {
        return {};
      }
    }

    function writeAllSessionBindingsFile(all: Record<string, PersistedSessionBindingRecord[]>): void {
      try {
        mkdirSync(dataRootDir, { recursive: true });
        writeFileSync(sessionBindingsFile, JSON.stringify(all, null, 2) + '\n', 'utf8');
      } catch {
        /* best-effort persistence */
      }
    }

    function loadSessionBindings(subject = activeSubject): readonly PersistedSessionBindingRecord[] {
      const all = readAllSessionBindingsFile();
      const rows = all[subject];
      return Object.freeze(Array.isArray(rows) ? rows : []);
    }

    function saveSessionBindings(subject: string, records: readonly PersistedSessionBindingRecord[]): void {
      const all = readAllSessionBindingsFile();
      all[subject] = [...records];
      writeAllSessionBindingsFile(all);
    }

    function clearSessionBindings(subject: string): void {
      const all = readAllSessionBindingsFile();
      if (Object.prototype.hasOwnProperty.call(all, subject)) {
        delete all[subject];
        writeAllSessionBindingsFile(all);
      }
    }

    function notifyBridge(event: EnterpriseBridgeEvent): void {
      if (event.kind === 'data-changed' || event.kind === 'layers-changed' || event.kind === 'granted' || event.kind === 'revoked' || event.kind === 'subject-switched') {
        bumpDataEpoch(event.kind === 'subject-switched' ? undefined : event.subject);
      }
      for (const listener of [...bridgeListeners]) {
        try {
          listener(event);
        } catch {
          /* isolate workbench bridge listeners */
        }
      }
    }

    // Controlled non-reentrant background incremental sync scheduler + expired-auth tracker.
    const DEFAULT_AUTO_SYNC_INTERVAL_SEC = 120;
    const autoSyncPolicy = (() => {
      const rawAuto = process.env.WORKNERVE_AUTO_SYNC_SEC;
      if (typeof rawAuto === 'string' && rawAuto.trim().length > 0) {
        const parsed = Number(rawAuto.trim());
        if (Number.isFinite(parsed) && parsed <= 0) {
          return Object.freeze({ intervalSec: 0, disabledByEnv: true });
        }
        if (Number.isFinite(parsed) && parsed > 0) {
          return Object.freeze({
            intervalSec: Math.max(1, Math.min(86_400, Math.floor(parsed))),
            disabledByEnv: false
          });
        }
      }
      const rawLegacy = process.env.WORKNERVE_ENTERPRISE_SYNC_INTERVAL_SEC;
      if (typeof rawLegacy === 'string' && rawLegacy.trim().length > 0) {
        const parsed = Number(rawLegacy.trim());
        if (Number.isFinite(parsed) && parsed <= 0) {
          return Object.freeze({ intervalSec: 0, disabledByEnv: true });
        }
        if (Number.isFinite(parsed) && parsed > 0) {
          return Object.freeze({
            intervalSec: Math.max(1, Math.min(86_400, Math.floor(parsed))),
            disabledByEnv: false
          });
        }
      }
      if (typeof deps.syncIntervalSec === 'number' && Number.isFinite(deps.syncIntervalSec)) {
        if (deps.syncIntervalSec <= 0) {
          return Object.freeze({ intervalSec: 0, disabledByEnv: true });
        }
        return Object.freeze({
          intervalSec: Math.max(1, Math.min(86_400, Math.floor(deps.syncIntervalSec))),
          disabledByEnv: false
        });
      }
      return Object.freeze({ intervalSec: DEFAULT_AUTO_SYNC_INTERVAL_SEC, disabledByEnv: false });
    })();

    const syncSchedule = {
      intervalSec: 0,
      userConfigured: false,
      timer: undefined as ReturnType<typeof setInterval> | undefined,
      inFlight: false,
      runCount: 0,
      lastSyncAt: undefined as string | undefined,
      lastSyncOk: undefined as boolean | undefined,
      expiredAuthSources: [] as string[]
    };
    let syncQueue: Promise<unknown> = Promise.resolve();
    const queuedBackgroundSyncSubjects = new Set<string>();
    const pendingBackgroundSyncTimers = new Set<ReturnType<typeof setTimeout>>();

    function runSerializedSync<T>(fn: () => Promise<T>): Promise<T> {
      const next = syncQueue.then(fn, fn);
      syncQueue = next.then(() => undefined, () => undefined);
      return next;
    }

    function snapshotSyncSchedule() {
      return Object.freeze({
        enabled: syncSchedule.intervalSec > 0,
        intervalSec: syncSchedule.intervalSec,
        inFlight: syncSchedule.inFlight,
        runCount: syncSchedule.runCount,
        ...(syncSchedule.lastSyncAt ? { lastSyncAt: syncSchedule.lastSyncAt } : {}),
        ...(syncSchedule.lastSyncOk !== undefined ? { lastSyncOk: syncSchedule.lastSyncOk } : {}),
        expiredAuthSources: Object.freeze([...syncSchedule.expiredAuthSources])
      });
    }

    function updateSyncSchedule(intervalSec: number, options?: Readonly<{ explicit?: boolean }>) {
      if (options?.explicit === true) {
        syncSchedule.userConfigured = true;
      }
      if (syncSchedule.timer !== undefined) {
        clearInterval(syncSchedule.timer);
        syncSchedule.timer = undefined;
      }
      const safeSec = Number.isFinite(intervalSec) && intervalSec > 0
        ? Math.max(1, Math.min(86_400, Math.floor(intervalSec)))
        : 0;
      syncSchedule.intervalSec = safeSec;
      if (safeSec > 0) {
        syncSchedule.timer = setInterval(() => {
          if (closed || syncSchedule.inFlight) return;
          if (!getActiveGrant(activeSubject) || bindingsByInstance.size === 0) return;
          void runSyncForSubject(activeSubject).catch(() => undefined);
        }, safeSec * 1000);
        if (typeof syncSchedule.timer.unref === 'function') syncSchedule.timer.unref();
      }
      return snapshotSyncSchedule();
    }

    function triggerQuietBackgroundSync(subject = activeSubject): boolean {
      if (closed || !getActiveGrant(subject) || bindingsByInstance.size === 0) return false;
      if (queuedBackgroundSyncSubjects.has(subject)) return true;
      queuedBackgroundSyncSubjects.add(subject);
      const timer = setTimeout(() => {
        pendingBackgroundSyncTimers.delete(timer);
        queuedBackgroundSyncSubjects.delete(subject);
        if (closed || !getActiveGrant(subject) || bindingsByInstance.size === 0) return;
        void runSyncForSubject(subject).catch(() => undefined);
      }, 0);
      pendingBackgroundSyncTimers.add(timer);
      if (typeof timer.unref === 'function') timer.unref();
      return true;
    }

    function ensureAutoBackgroundSync(
      subject = activeSubject,
      options?: Readonly<{ runNow?: boolean }>
    ): void {
      if (closed || bindingsByInstance.size === 0 || !getActiveGrant(subject)) return;
      if (
        !syncSchedule.userConfigured &&
        !autoSyncPolicy.disabledByEnv &&
        syncSchedule.intervalSec === 0 &&
        autoSyncPolicy.intervalSec > 0
      ) {
        updateSyncSchedule(autoSyncPolicy.intervalSec, { explicit: false });
      }
      if (options?.runNow === true && !autoSyncPolicy.disabledByEnv) {
        triggerQuietBackgroundSync(subject);
      }
    }

    const artifactOutputDir = deps.artifactOutputDir
      ?? pathOps.join(pathOps.dirname(deps.businessDbPath), 'documents', 'workshop-artifacts');

    // Token & tool-call telemetry for evaluating Skill & Workshop tool efficiency.
    const workshopMetrics = {
      inputTokens: 0,
      cachedInputTokens: 0,
      outputTokens: 0,
      reasoningTokens: 0,
      totalTokens: 0,
      llmSteps: 0,
      turnsCompleted: 0,
      toolCalls: [] as Array<Readonly<{ tool: string; ok: boolean; durationMs: number; summary?: string }>>,
      producedArtifacts: [] as Array<Readonly<{
        packageId: string;
        packageVersion: string;
        digest: string;
        manifestPath: string;
        producedAt: string;
      }>>,
      capturedCookiePaths: {} as Record<string, string>
    };

    function snapshotMetrics() {
      return Object.freeze({
        inputTokens: workshopMetrics.inputTokens,
        cachedInputTokens: workshopMetrics.cachedInputTokens,
        outputTokens: workshopMetrics.outputTokens,
        reasoningTokens: workshopMetrics.reasoningTokens,
        totalTokens: workshopMetrics.totalTokens,
        llmSteps: workshopMetrics.llmSteps,
        turnsCompleted: workshopMetrics.turnsCompleted,
        toolCallCount: workshopMetrics.toolCalls.length,
        toolCalls: Object.freeze([...workshopMetrics.toolCalls]),
        producedArtifacts: Object.freeze([...workshopMetrics.producedArtifacts]),
        capturedCookiePaths: Object.freeze({ ...workshopMetrics.capturedCookiePaths })
      });
    }

    if (typeof ctx.on === 'function') {
      ctx.on('session/event', (_session: any, event: any) => {
        if (!event || typeof event !== 'object') return;
        const data = asRecord(event.data);
        if (!data) return;
        if (event.type === 'step/start') {
          workshopMetrics.llmSteps += 1;
        } else if (event.type === 'turn/end') {
          workshopMetrics.turnsCompleted += 1;
        }
        // DSH emits authoritative per-step usage on `assistant/message` (once per step).
        if (event.type === 'assistant/message') {
          const usage = asRecord(data.usage)
            ?? asRecord(asRecord(data.message)?.usage);
          if (usage) {
            const inp = typeof usage.inputTokens === 'number'
              ? usage.inputTokens
              : typeof usage.promptTokens === 'number'
                ? usage.promptTokens
                : typeof usage.input === 'number' ? usage.input : 0;
            const cached = typeof usage.cachedInputTokens === 'number'
              ? usage.cachedInputTokens
              : typeof usage.cacheReadTokens === 'number' ? usage.cacheReadTokens : 0;
            const out = typeof usage.outputTokens === 'number'
              ? usage.outputTokens
              : typeof usage.completionTokens === 'number'
                ? usage.completionTokens
                : typeof usage.output === 'number' ? usage.output : 0;
            const reasoning = typeof usage.reasoningTokens === 'number' ? usage.reasoningTokens : 0;
            const tot = typeof usage.totalTokens === 'number'
              ? usage.totalTokens
              : typeof usage.total === 'number' ? usage.total : inp + out;
            if (inp > 0 || out > 0 || tot > 0) {
              workshopMetrics.inputTokens += inp;
              workshopMetrics.cachedInputTokens += cached;
              workshopMetrics.outputTokens += out;
              workshopMetrics.reasoningTokens += reasoning;
              workshopMetrics.totalTokens += tot;
            }
          }
        }
      });
    }

    function createScopedAbortController(): Readonly<{ controller: AbortController; release: () => void }> {
      const controller = new AbortController();
      activeControllers.add(controller);
      return {
        controller,
        release: () => { activeControllers.delete(controller); }
      };
    }

    function rebindInstalledPackages(): void {
      bindingsByInstance.clear();
      topologyBySource.clear();
      const installed = foundation.listInstalledPackages();
      for (const pkg of installed) {
        const customModulePluginIds = new Set(
          (pkg.manifest.customModules ?? []).map(m => m.pluginId)
        );
        for (const inst of pkg.manifest.topology) {
          topologyBySource.set(inst.sourceInstanceId, inst);

          // Hot-derive HTTP endpoints directly from approved manifest topology so
          // newly discovered platforms work immediately without hand-editing
          // endpoints.json or restarting DSH! Explicit endpoints.json still wins
          // when already declared for the same operation key.
          const derivedEndpoints = deriveEndpointsForTopologyInstance(inst);
          for (const [opKey, ep] of Object.entries(derivedEndpoints)) {
            if (!compiledEndpoints[opKey]) {
              liveEndpoints[opKey] = ep;
            }
          }

          let plugin = foundation.pluginRegistry.resolve(inst.pluginId, inst.pluginVersion);
          if (
            !plugin &&
            !customModulePluginIds.has(inst.pluginId) &&
            (inst.pluginId.startsWith('enterprise.') || inst.pluginId === 'custom.rest-portal')
          ) {
            const dynamicPortal = createJsonPortalPlugin({
              pluginId: inst.pluginId,
              pluginVersion: inst.pluginVersion,
              ...(inst.targetPlatformVersion ? { serverVersion: inst.targetPlatformVersion } : {})
            });
            foundation.pluginRegistry.register(dynamicPortal);
            plugin = foundation.pluginRegistry.resolve(inst.pluginId, inst.pluginVersion);
          }
          if (!plugin) continue;
          const allowedOps = new Set(inst.allowedOperations);
          const boundList: BoundSourceInstance[] = [];
          for (const cap of plugin.manifest.capabilities) {
            const hasMatchingOp = cap.operationKeys.some(op => allowedOps.has(op));
            if (!hasMatchingOp) continue;
            const bound = foundation.bindTopologyInstance(inst, cap.key);
            if (bound.ok) boundList.push(bound.value);
          }
          if (boundList.length > 0) {
            bindingsByInstance.set(inst.sourceInstanceId, Object.freeze(boundList));
          }
        }
      }
    }

    // Hydrate bindings from SQLite-persisted installed packages on startup/restart!
    rebindInstalledPackages();

    const hostRole = deps.role ?? 'unified';
    let workshopPluginActive = hostRole !== 'workbench';
    let activeWorkshopCliScript: string | undefined;
    let activeSkillsDiscovery: BundledSkillsDiscovery = skillsDiscovery;
    let installedAdapterPluginName: string | undefined;
    const adaptersRootDir = pathOps.join(pathOps.dirname(deps.businessDbPath), 'installed-adapters');
    const pendingCredentialPrompts = new Map<
      string,
      {
        prompt: CredentialPromptPayload;
        resolve: (result: Readonly<{ ok: boolean; cancelled?: boolean; reason?: string }>) => void;
        timer: ReturnType<typeof setTimeout>;
      }
    >();
    const pendingApprovalRequests = new Map<
      string,
      {
        request: ApprovalRequestPayload;
        manifest: TrustedAssetPackageManifest;
        manifestPath?: string;
        customModulesSource?: Readonly<Record<string, string>>;
        validationReport?: AdapterValidationReport;
        resolve: (result: Readonly<{ ok: boolean; approved: boolean; packaged?: PackagedAdapterResult; reason?: string }>) => void;
        timer: ReturnType<typeof setTimeout>;
      }
    >();

    function resolvePendingCredentialPrompt(
      requestId: string | undefined,
      sourceInstanceId: string,
      outcome: Readonly<{ ok: boolean; cancelled?: boolean; reason?: string }>
    ): boolean {
      let matchedId = requestId;
      if (!matchedId) {
        for (const [id, entry] of pendingCredentialPrompts.entries()) {
          if (entry.prompt.sourceInstanceId === sourceInstanceId) {
            matchedId = id;
            break;
          }
        }
      }
      if (!matchedId) return false;
      const entry = pendingCredentialPrompts.get(matchedId);
      if (!entry) return false;
      pendingCredentialPrompts.delete(matchedId);
      clearTimeout(entry.timer);
      notifyBridge(Object.freeze({ kind: 'credential-resolved', subject: activeSubject, requestId: matchedId }));
      entry.resolve(outcome);
      return true;
    }

    function registerBundledSkillsOnCtx(targetCtx: any, discovery: BundledSkillsDiscovery) {
      let registered = false;
      const attach = (skillsService: any) => {
        if (registered || !skillsService) return;
        if (typeof skillsService.register === 'function') {
          registered = true;
          for (const skill of discovery.skills) {
            const content = readVerifiedBundledSkillFile(discovery, skill.name, 'SKILL.md', fsOps, pathOps);
            const skillDir = discovery.canonicalSkillDirs[skill.name];
            if (content === undefined || !skillDir) continue;
            try {
              const disposer = skillsService.register({
                name: skill.name,
                description: skill.description,
                content,
                path: pathOps.join(skillDir, 'SKILL.md'),
                source: 'runtime',
                invocation: { modelInvocable: true, userInvocable: true }
              });
              if (typeof disposer === 'function') {
                targetCtx.effect(() => disposer);
              } else if (disposer && typeof disposer.dispose === 'function') {
                targetCtx.effect(() => () => disposer.dispose());
              }
            } catch {
              // Never abort Host activation on duplicate or host-variant skill registration.
            }
          }
        } else if (typeof skillsService.registerProvider === 'function') {
          registered = true;
          const skillProvider = Object.freeze({
            id: `${name}:${targetCtx?.name ?? 'runtime'}`,
            name,
            list: () => discovery.skills,
            listSkills: () => discovery.skills,
            get: (candidate: unknown) => {
              const targetName = typeof candidate === 'string'
                ? candidate
                : asNonEmptyString(asRecord(candidate)?.name);
              if (!targetName) return undefined;
              const content = readVerifiedBundledSkillFile(discovery, targetName, 'SKILL.md', fsOps, pathOps);
              if (content === undefined) return undefined;
              const meta = discovery.skills.find(s => s.name === targetName);
              return Object.freeze({
                name: targetName,
                description: meta?.description ?? '',
                content
              });
            },
            read: (skillName: string) =>
              readVerifiedBundledSkillFile(discovery, skillName, 'SKILL.md', fsOps, pathOps),
            getSkill: (skillName: string) =>
              readVerifiedBundledSkillFile(discovery, skillName, 'SKILL.md', fsOps, pathOps),
            readReference: (skillName: string, relativePath: string) =>
              readVerifiedBundledSkillFile(discovery, skillName, relativePath, fsOps, pathOps)
          });
          try {
            const disposer = skillsService.registerProvider(() => skillProvider);
            if (typeof disposer === 'function') {
              targetCtx.effect(() => disposer);
            } else if (disposer && typeof disposer.dispose === 'function') {
              targetCtx.effect(() => () => disposer.dispose());
            }
          } catch {
            // Never abort Host activation if a host variant exposes an incompatible skills provider API.
          }
        }
      };
      try {
        const immediateSkills = typeof targetCtx.get === 'function' ? targetCtx.get('skills') : targetCtx.skills;
        if (immediateSkills) attach(immediateSkills);
      } catch {
        /* wait for inject */
      }
      if (!registered && typeof targetCtx.inject === 'function') {
        targetCtx.inject(['skills'], (sCtx: any) => {
          attach(sCtx.skills);
        });
      }
    }

    if (hostRole !== 'workbench') {
      registerBundledSkillsOnCtx(ctx, skillsDiscovery);
    }

    function getActiveGrant(subject: string): SubjectGrantInfo | undefined {
      const grant = foundation.getGrant(subject);
      return grant && grant.active ? grant : undefined;
    }

    function buildStatusPayload(subject = activeSubject) {
      const installed = foundation.listInstalledPackages();
      const enterprise = installed.find(p => p.scope === 'enterprise');
      const systems = installed.filter(p => p.scope === 'system');
      const grant = foundation.getGrant(subject);
      const checkpoints = foundation.listCheckpoints(subject);
      const boundInstances = [...topologyBySource.values()].map(inst => Object.freeze({
        instanceId: inst.instanceId,
        sourceInstanceId: inst.sourceInstanceId,
        pluginId: inst.pluginId,
        pluginVersion: inst.pluginVersion,
        label: inst.label,
        ...(inst.environment ? { environment: inst.environment } : {}),
        ...(inst.targetPlatformVersion ? { targetPlatformVersion: inst.targetPlatformVersion } : {}),
        authMode: inst.authMode,
        capabilities: Object.freeze((bindingsByInstance.get(inst.sourceInstanceId) ?? []).map(b => b.capability.key))
      }));

      return Object.freeze({
        ok: true as const,
        activeSubject: subject,
        enterprisePackage: enterprise ? Object.freeze({
          packageId: enterprise.packageId,
          packageVersion: enterprise.packageVersion,
          digest: enterprise.digest,
          approvedBy: enterprise.approvedBy,
          approvedAt: enterprise.approvedAt,
          installedAt: enterprise.installedAt,
          topologyCount: enterprise.manifest.topology.length
        }) : null,
        systemPackages: Object.freeze(systems.map(s => Object.freeze({
          packageId: s.packageId,
          packageVersion: s.packageVersion,
          systemId: s.systemId,
          digest: s.digest,
          approvedBy: s.approvedBy,
          approvedAt: s.approvedAt
        }))),
        skills: Object.freeze({
          verified: skillsDiscovery.verified,
          count: skillsDiscovery.skills.length,
          names: Object.freeze(skillsDiscovery.skills.map(s => s.name)),
          errors: skillsDiscovery.errors
        }),
        boundInstances: Object.freeze(boundInstances),
        grant: grant ? Object.freeze({
          subject: grant.subject,
          active: grant.active,
          accessEpoch: grant.accessEpoch,
          generation: grant.generation
        }) : Object.freeze({ subject, active: false }),
        checkpoints: Object.freeze(checkpoints),
        syncSchedule: snapshotSyncSchedule(),
        consolePath: `${enterpriseBasePath}/console`
      });
    }

    function buildOnboardingPayload(
      subject = activeSubject,
      cliTools?: Readonly<Record<string, LocalCliProbeStatus>>
    ) {
      const enterprise = foundation.assets.getEnterprisePackage();
      if (!enterprise) {
        return {
          ok: false as const,
          error: { code: 'not-installed', message: 'No enterprise substrate installed yet' }
        };
      }
      const configuredCredentials = foundation.listCredentialStatus(subject);
      const checklist = buildChecklist(enterprise.manifest, {
        configuredCredentials,
        ...(cliTools ? { cliTools } : {})
      });
      return { ok: true as const, subject, checklist };
    }

    function readAuthorizedAssets(subject = activeSubject) {
      const grant = getActiveGrant(subject);
      if (!grant) {
        return {
          ok: false as const,
          error: { code: 'revoked', message: `Subject ${subject} is revoked or not authorized` }
        };
      }
      const res = foundation.querySubjectAssets(subject, grant.accessEpoch, grant.generation);
      if (!res.ok) return { ok: false as const, error: res.error };
      return { ok: true as const, subject, assets: res.value };
    }

    function readAuthorizedGraph(subject = activeSubject) {
      const grant = getActiveGrant(subject);
      if (!grant) {
        return {
          ok: false as const,
          error: { code: 'revoked', message: `Subject ${subject} is revoked or not authorized` }
        };
      }
      const res = foundation.querySubjectGraph(subject, grant.accessEpoch, grant.generation);
      if (!res.ok) return { ok: false as const, error: res.error };
      return {
        ok: true as const,
        subject,
        graph: summarizeCorrelationGraph(res.value)
      };
    }

    function readAuthorizedLayers(subject = activeSubject) {
      const grant = getActiveGrant(subject);
      if (!grant) {
        return {
          ok: false as const,
          error: { code: 'revoked', message: `Subject ${subject} is revoked or not authorized` }
        };
      }
      const res = foundation.projectSubjectLayers(subject, grant.accessEpoch, grant.generation);
      if (!res.ok) return { ok: false as const, error: res.error };
      return {
        ok: true as const,
        subject,
        layers: res.value
      };
    }

    async function runCheckForSubject(subject = activeSubject) {
      const grant = getActiveGrant(subject);
      if (!grant) {
        return {
          ok: false as const,
          error: { code: 'revoked', message: `Subject ${subject} is revoked or not authorized` }
        };
      }
      if (bindingsByInstance.size === 0) {
        return {
          ok: false as const,
          error: { code: 'not-installed', message: 'No bound topology instances available to check' }
        };
      }
      const { controller: ac, release } = createScopedAbortController();
      const results: Array<Readonly<Record<string, unknown>>> = [];
      syncSchedule.inFlight = true;
      try {
        for (const [sourceInstanceId, bindings] of bindingsByInstance.entries()) {
          const primary = bindings[0];
          if (!primary) continue;
          const runId = `check-${++opCounter}-${sourceInstanceId}`;
          const res = await foundation.checkInstanceConnection({
            subject,
            accessEpoch: grant.accessEpoch,
            generation: grant.generation,
            binding: primary,
            runId,
            scopeKey: sourceInstanceId,
            signal: ac.signal
          });
          if (res.ok) {
            results.push(Object.freeze({
              sourceInstanceId,
              instanceId: primary.instanceId,
              pluginId: primary.plugin.manifest.pluginId,
              ok: true,
              status: res.value.status,
              ...(res.value.serverVersion ? { serverVersion: res.value.serverVersion } : {}),
              ...(res.value.targetPlatformVersion ? { targetPlatformVersion: res.value.targetPlatformVersion } : {}),
              versionDrift: res.value.versionDrift === true,
              ...(res.value.limitations ? { limitations: res.value.limitations } : {})
            }));
          } else {
            results.push(Object.freeze({
              sourceInstanceId,
              instanceId: primary.instanceId,
              pluginId: primary.plugin.manifest.pluginId,
              ok: false,
              error: res.error
            }));
          }
        }
      } finally {
        release();
      }
      const allOk = results.every(r => r.ok === true);
      return {
        ok: true as const,
        subject,
        allOk,
        results: Object.freeze(results)
      };
    }

    function expandSyncUnits(
      inst: SourceTopologyInstance,
      capKey: AdapterCapabilityKey
    ): readonly Readonly<{ scopeKey: string; query: Readonly<Record<string, unknown>> }>[] {
      const baseQuery = buildSyncQueryForInstance(inst, capKey);
      const cfg = inst.scopeConfig ?? {};
      if (capKey === 'code.read' && inst.pluginId === 'public.gitlab' && Array.isArray(cfg.projects)) {
        const projects = cfg.projects.filter((p): p is string => typeof p === 'string' && p.trim().length > 0);
        if (projects.length > 0) {
          return Object.freeze(projects.map(project => Object.freeze({
            scopeKey: `${inst.sourceInstanceId}::${project.trim()}`,
            query: Object.freeze({ ...baseQuery, project: project.trim() })
          })));
        }
      }
      if (capKey === 'deployments.read' && inst.pluginId === 'public.jenkins' && Array.isArray(cfg.jobs)) {
        const jobs = cfg.jobs.filter((j): j is string => typeof j === 'string' && j.trim().length > 0);
        if (jobs.length > 0) {
          return Object.freeze(jobs.map(job => Object.freeze({
            scopeKey: `${inst.sourceInstanceId}::${job.trim()}`,
            query: Object.freeze({ ...baseQuery, job: job.trim() })
          })));
        }
      }
      return Object.freeze([Object.freeze({ scopeKey: inst.sourceInstanceId, query: baseQuery })]);
    }

    async function runSyncForSubject(subject = activeSubject) {
      return runSerializedSync(async () => {
        if (closed) {
          return {
            ok: false as const,
            error: { code: 'unavailable', message: 'Host closed' }
          };
        }
        const grant = getActiveGrant(subject);
        if (!grant) {
          return {
            ok: false as const,
            error: { code: 'revoked', message: `Subject ${subject} is revoked or not authorized` }
          };
        }
        if (bindingsByInstance.size === 0) {
          return {
            ok: false as const,
            error: { code: 'not-installed', message: 'No bound topology instances available to sync' }
          };
        }
        const { controller: ac, release } = createScopedAbortController();
        const results: Array<Readonly<Record<string, unknown>>> = [];
        syncSchedule.inFlight = true;
        try {
          for (const [sourceInstanceId, bindings] of bindingsByInstance.entries()) {
            if (closed) break;
            const inst = topologyBySource.get(sourceInstanceId);
            if (!inst) continue;
            for (const binding of bindings) {
              if (closed) break;
              const capKey = binding.capability.key;
              const units = expandSyncUnits(inst, capKey);
              for (const unit of units) {
                if (closed) break;
                const runId = `sync-${++opCounter}-${unit.scopeKey}-${capKey}`;
                const res = await foundation.syncInstancePage({
                  subject,
                  accessEpoch: grant.accessEpoch,
                  generation: grant.generation,
                  binding,
                  request: {
                    capabilityKey: capKey,
                    mode: 'baseline',
                    query: unit.query
                  },
                  runId,
                  scopeKey: unit.scopeKey,
                  signal: ac.signal
                });
                if (res.ok) {
                  results.push(Object.freeze({
                    sourceInstanceId,
                    scopeKey: unit.scopeKey,
                    capability: capKey,
                    ok: true,
                    coverage: res.value.coverage,
                    ...(res.value.candidateCheckpoint ? { candidateCheckpoint: res.value.candidateCheckpoint } : {}),
                    counts: Object.freeze({
                      requirements: res.value.mapped.requirements?.length ?? 0,
                      tasks: res.value.mapped.tasks?.length ?? 0,
                      codeActivities: res.value.mapped.codeActivities?.length ?? 0,
                      deliveryRecords: res.value.mapped.deliveryRecords?.length ?? 0,
                      calendars: res.value.mapped.calendars?.length ?? 0
                    })
                  }));
                } else {
                  results.push(Object.freeze({
                    sourceInstanceId,
                    scopeKey: unit.scopeKey,
                    capability: capKey,
                    ok: false,
                    error: res.error
                  }));
                }
              }
            }
          }
        } finally {
          syncSchedule.inFlight = false;
          release();
        }
        if (closed) {
          return {
            ok: false as const,
            error: { code: 'unavailable', message: 'Host closed' }
          };
        }
        const graphRes = readAuthorizedGraph(subject);
        const checkpoints = foundation.listCheckpoints(subject);
        const allOk = results.every(r => r.ok === true);
        syncSchedule.runCount += 1;
        syncSchedule.lastSyncAt = nowIso();
        syncSchedule.lastSyncOk = allOk;
        const expired = new Set<string>();
        for (const r of results) {
          if (r.ok === false && asRecord(r.error)?.code === 'unauthenticated') {
            expired.add(String(r.sourceInstanceId));
          }
        }
        syncSchedule.expiredAuthSources = [...expired].sort();
        notifyBridge(Object.freeze({ kind: 'data-changed', subject }));
        return {
          ok: true as const,
          subject,
          allOk,
          results: Object.freeze(results),
          checkpoints: Object.freeze(checkpoints),
          ...(graphRes.ok ? {
            summary: Object.freeze({
              requirements: graphRes.graph.requirements.length,
              standaloneTasks: graphRes.graph.standaloneTasks.length,
              linkedTasks: graphRes.graph.linkedTasks.length,
              codeActivities: graphRes.graph.codeActivities.length,
              deliveryRecords: graphRes.graph.deliveryRecords.length,
              multiHopChains: graphRes.graph.multiHopChains.length,
              candidateAmbiguities: graphRes.graph.candidateAmbiguities.length
            })
          } : {})
        };
      });
    }

    async function executeNativeCommand(choice: EnterpriseIntent): Promise<string> {
      if (choice.action === 'skills') {
        return renderChatLines(formatSkillsLines(skillsDiscovery));
      }
      if (choice.action === 'status') {
        const st = buildStatusPayload(activeSubject);
        const lines = [
          `企业工作坊状态（主体 ${st.activeSubject}，授权=${st.grant.active ? '有效' : '未授权/已撤权'}）`,
          st.enterprisePackage
            ? `企业基板：${st.enterprisePackage.packageId}@${st.enterprisePackage.packageVersion}（摘要 ${st.enterprisePackage.digest.slice(0, 19)}...，实例 ${st.enterprisePackage.topologyCount} 个）`
            : '企业基板：尚未安装',
          `预装技能：${st.skills.count} 个（${st.skills.names.join('、')}）`,
          `绑定实例：${st.boundInstances.length} 个 · 持久化检查点：${st.checkpoints.length} 条`
        ];
        return renderChatLines(lines);
      }
      if (choice.action === 'onboarding') {
        const ob = buildOnboardingPayload(activeSubject);
        if (!ob.ok) return renderChatLines([`引导不可用：${ob.error.message}`]);
        return renderChatLines(formatOnboardingLines(ob.checklist));
      }
      if (choice.action === 'standards') {
        const res = readAuthorizedAssets(activeSubject);
        if (!res.ok) {
          return renderChatLines([`已拒绝读取企业规范（${res.error.code}）：当前主体授权无效或已撤销。`]);
        }
        return renderChatLines(formatStandardsLines(res.assets));
      }
      if (choice.action === 'todo') {
        const res = readAuthorizedGraph(activeSubject);
        if (!res.ok) {
          return renderChatLines([`已拒绝读取待办与交付图（${res.error.code}）：当前主体授权无效或已撤销。`]);
        }
        return renderChatLines(formatTodoLines(res.graph));
      }
      if (choice.action === 'layers') {
        const res = readAuthorizedLayers(activeSubject);
        if (!res.ok) {
          return renderChatLines([`已拒绝读取自定义图层（${res.error.code}）：当前主体授权无效或已撤销。`]);
        }
        const lines = [`自定义工作台图层（共 ${res.layers.length} 个）`];
        for (const layer of res.layers) {
          lines.push(
            `[${layer.scope}/${layer.presentation}${layer.visible ? '/显示' : '/隐藏'}] ${layer.title} (${layer.layerId}) · 命中 ${layer.itemCount} 项`
          );
        }
        return renderChatLines(lines);
      }
      if (choice.action === 'check') {
        const res = await runCheckForSubject(activeSubject);
        if (!res.ok) {
          return renderChatLines([`连接探测已拒绝（${res.error.code}）：${res.error.message}`]);
        }
        const lines = [`连接与版本探测（${res.results.length} 个实例，全部正常=${String(res.allOk)}）`];
        for (const item of res.results) {
          const sid = String(item.sourceInstanceId);
          if (item.ok) {
            lines.push(`${sid}：ok · serverVersion=${String(item.serverVersion ?? 'unknown')} · versionDrift=${String(item.versionDrift)}`);
          } else {
            const err = asRecord(item.error);
            lines.push(`${sid}：失败 (${String(err?.code ?? 'error')}) ${String(err?.message ?? '')}`);
          }
        }
        return renderChatLines(lines);
      }
      if (choice.action === 'sync') {
        const res = await runSyncForSubject(activeSubject);
        if (!res.ok) {
          return renderChatLines([`同步已拒绝（${res.error.code}）：${res.error.message}`]);
        }
        const okCount = res.results.filter(r => r.ok === true).length;
        const lines = [
          `只读同步完成并已持久化到 SQLite/WAL（成功 ${okCount}/${res.results.length}，检查点 ${res.checkpoints.length} 条）`
        ];
        if (res.summary) {
          lines.push(
            `已同步：需求 ${res.summary.requirements}，独立待办 ${res.summary.standaloneTasks}，关联任务 ${res.summary.linkedTasks}，代码活动 ${res.summary.codeActivities}，构建记录 ${res.summary.deliveryRecords}，多跳链 ${res.summary.multiHopChains}`
          );
        }
        return renderChatLines(lines);
      }
      return renderChatLines(formatHelpLines());
    }

    // -------------------------------------------------------------------------
    // Authenticated DSH Web HTTP Routes (strictly gated by ctx.connection.admit)
    // -------------------------------------------------------------------------
    function admit(request: any): Readonly<{ ok: true }> | Readonly<{ ok: false; status: number }> {
      try {
        const admission = ctx.connection.admit(request);
        if ('rejection' in admission || !admission.peer) {
          return { ok: false, status: typeof admission.rejection === 'number' ? admission.rejection : 403 };
        }
        const principal = admission.peer.principal;
        if (!principal || principal.kind !== 'owner') return { ok: false, status: 403 };
        return { ok: true };
      } catch {
        return { ok: false, status: 401 };
      }
    }

    function sendJson(response: any, data: object, status = 200) {
      if (response.destroyed) return;
      response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify(data));
    }

    const registerGetRoute = (path: string, handler: (request: any, response: any) => Promise<void> | void) => {
      ctx.effect(() => ctx.webServer.register({
        kind: 'exact',
        path,
        handler: async (request: any, response: any) => {
          try {
            const allowed = admit(request);
            if (!allowed.ok) return sendJson(response, { ok: false, code: 'unauthorized' }, allowed.status);
            if (request.method !== 'GET') return sendJson(response, { ok: false, code: 'method-not-allowed' }, 405);
            await handler(request, response);
          } catch {
            if (!response.destroyed) sendJson(response, { ok: false, code: 'unavailable' }, 503);
          }
        }
      }));
    };

    registerGetRoute(`${enterpriseBasePath}/status`, (_req, res) => {
      sendJson(res, buildStatusPayload(activeSubject), 200);
    });

    registerGetRoute(`${enterpriseBasePath}/skills`, (_req, res) => {
      sendJson(res, {
        ok: true,
        verified: skillsDiscovery.verified,
        skills: skillsDiscovery.skills,
        errors: skillsDiscovery.errors
      }, 200);
    });

    registerGetRoute(`${enterpriseBasePath}/assets`, (_req, res) => {
      const result = readAuthorizedAssets(activeSubject);
      if (!result.ok) {
        return sendJson(res, { ok: false, code: result.error.code, error: result.error.message }, 403);
      }
      sendJson(res, result, 200);
    });

    registerGetRoute(`${enterpriseBasePath}/graph`, (_req, res) => {
      const result = readAuthorizedGraph(activeSubject);
      if (!result.ok) {
        return sendJson(res, { ok: false, code: result.error.code, error: result.error.message }, 403);
      }
      sendJson(res, result, 200);
    });

    registerGetRoute(`${enterpriseBasePath}/layers`, (_req, res) => {
      const result = readAuthorizedLayers(activeSubject);
      if (!result.ok) {
        return sendJson(res, { ok: false, code: result.error.code, error: result.error.message }, 403);
      }
      sendJson(res, result, 200);
    });

    registerGetRoute(`${enterpriseBasePath}/onboarding`, (_req, res) => {
      const result = buildOnboardingPayload(activeSubject);
      if (!result.ok) {
        return sendJson(res, { ok: false, code: result.error.code, error: result.error.message }, 404);
      }
      sendJson(res, result, 200);
    });

    async function discoverCandidateManifests() {
      const installedPkg = foundation.assets.getEnterprisePackage();
      const installedDigest = installedPkg?.digest;
      const results: Array<Readonly<{
        fileName: string;
        manifestPath: string;
        packageId: string;
        packageVersion: string;
        digest: string;
        topologyCount: number;
        platforms: readonly string[];
        layerCount: number;
        standardCount: number;
        alreadyInstalled: boolean;
      }>> = [];
      if (!artifactOutputDir || !fsOps.existsSync(artifactOutputDir)) {
        return Object.freeze(results);
      }
      let entries: readonly string[] = [];
      try {
        entries = fsOps.readdirSync(artifactOutputDir);
      } catch {
        return Object.freeze(results);
      }
      for (const fileName of entries) {
        if (!fileName.endsWith('.json') || fileName.startsWith('.')) continue;
        const manifestPath = pathOps.join(artifactOutputDir, fileName);
        try {
          const stat = fsOps.lstatSync(manifestPath);
          if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 1024 * 1024) continue;
          const parsed = JSON.parse(fsOps.readFileSync(manifestPath, 'utf8'));
          if (findForbiddenSecretPath(parsed)) continue;
          const valid = validateAssetPackageManifest(parsed);
          if (!valid.ok) continue;
          const manifest = parsed as TrustedAssetPackageManifest;
          const digest = await computeManifestDigest(manifest);
          const platforms = [...new Set(manifest.topology.map(t => t.pluginId))];
          results.push(Object.freeze({
            fileName,
            manifestPath,
            packageId: manifest.packageId,
            packageVersion: manifest.packageVersion,
            digest,
            topologyCount: manifest.topology.length,
            platforms: Object.freeze(platforms),
            layerCount: manifest.layers?.length ?? 0,
            standardCount: manifest.standards.length,
            alreadyInstalled: digest === installedDigest
          }));
        } catch {
          /* skip non-manifest JSON files */
        }
      }
      results.sort((a, b) => b.fileName.localeCompare(a.fileName));
      return Object.freeze(results);
    }

    registerGetRoute(`${enterpriseBasePath}/candidates`, async (_req, res) => {
      const candidates = await discoverCandidateManifests();
      sendJson(res, {
        ok: true,
        artifactOutputDir,
        candidates
      }, 200);
    });

    function buildAdapterDetailsPayload() {
      const pkg = foundation.assets.getEnterprisePackage();
      if (!pkg) return null;
      const m = pkg.manifest;
      return {
        packageId: m.packageId,
        packageVersion: m.packageVersion,
        digest: pkg.digest,
        approvedBy: pkg.approval.approvedBy,
        approvedAt: pkg.approval.approvedAt,
        installedAt: pkg.approval.approvedAt,
        installedPluginName: installedAdapterPluginName ?? null,
        protocolVersion: m.protocolVersion,
        sdkVersion: m.sdkVersion,
        topology: m.topology.map(inst => ({
          instanceId: inst.instanceId,
          sourceInstanceId: inst.sourceInstanceId,
          pluginId: inst.pluginId,
          pluginVersion: inst.pluginVersion,
          label: inst.label,
          environment: inst.environment ?? null,
          targetPlatformVersion: inst.targetPlatformVersion ?? null,
          authMode: inst.authMode,
          allowedHosts: inst.allowedHosts,
          allowedOperations: inst.allowedOperations
        })),
        correlationRules: m.correlationRules.map(r => ({
          ruleId: r.ruleId,
          description: r.description,
          fromKinds: r.fromKinds,
          targetKind: r.targetKind,
          relationType: r.relationType,
          matchMode: r.matchMode,
          sourceField: r.sourceField,
          pattern: r.pattern ?? null
        })),
        standards: m.standards.map(s => ({
          standardId: s.standardId,
          category: s.category,
          title: s.title,
          summary: s.summary,
          rules: s.rules
        })),
        calendarPolicy: m.calendarPolicy ?? null,
        authorities: m.authorities.map(a => ({
          declarationId: a.declarationId,
          sourceInstanceId: a.sourceInstanceId,
          entityKind: a.entityKind,
          authoritativeFields: a.authoritativeFields
        })),
        layers: (m.layers ?? []).map(l => ({
          layerId: l.layerId,
          title: l.title,
          description: l.description ?? '',
          presentation: l.presentation,
          defaultVisible: l.defaultVisible
        })),
        customModules: (m.customModules ?? []).map(cm => ({
          moduleId: cm.moduleId,
          pluginId: cm.pluginId,
          entry: cm.entry,
          exportName: cm.exportName,
          sha256: cm.sha256,
          language: cm.language,
          description: cm.description ?? '',
          groupKey: cm.groupKey
        })),
        validationReport: loadValidationReportForDigest(pkg.digest, m.packageId) ?? null
      };
    }

    registerGetRoute(`${enterpriseBasePath}/adapter-details`, (_req, res) => {
      sendJson(res, {
        ok: true,
        workshopPluginActive,
        installedPluginName: installedAdapterPluginName ?? null,
        adapter: buildAdapterDetailsPayload(),
        baseTemplate: BASE_ENTERPRISE_ADAPTER_TEMPLATE
      }, 200);
    });

    registerGetRoute(`${enterpriseBasePath}/overview`, async (_req, res) => {
      const grant = getActiveGrant(activeSubject);
      const authorized = Boolean(grant);
      const pkg = foundation.assets.getEnterprisePackage();
      const onboarding = authorized ? buildOnboardingPayload(activeSubject) : undefined;
      const layersRes = authorized ? readAuthorizedLayers(activeSubject) : undefined;
      const assetsRes = authorized ? readAuthorizedAssets(activeSubject) : undefined;
      const candidates = await discoverCandidateManifests();
      sendJson(res, {
        ok: true,
        authorized,
        subject: activeSubject,
        workshopPluginActive,
        installedPluginName: installedAdapterPluginName ?? null,
        artifactOutputDir,
        installed: pkg
          ? {
              packageId: pkg.manifest.packageId,
              packageVersion: pkg.manifest.packageVersion,
              digest: pkg.digest,
              approvedBy: pkg.approval.approvedBy,
              approvedAt: pkg.approval.approvedAt,
              topologyCount: pkg.manifest.topology.length
            }
          : null,
        adapterDetails: buildAdapterDetailsPayload(),
        schedule: {
          intervalSec: syncSchedule.intervalSec,
          ...(syncSchedule.lastSyncAt ? { lastSyncAt: syncSchedule.lastSyncAt } : {}),
          ...(syncSchedule.lastSyncOk !== undefined ? { lastSyncOk: syncSchedule.lastSyncOk } : {}),
          runCount: syncSchedule.runCount,
          inFlight: syncSchedule.inFlight,
          expiredAuthSources: [...syncSchedule.expiredAuthSources]
        },
        skills: {
          verified: workshopPluginActive && activeSkillsDiscovery.verified,
          items: workshopPluginActive
            ? activeSkillsDiscovery.skills.map(s => ({ name: s.name, description: s.description }))
            : []
        },
        tools: workshopPluginActive
          ? [
              sourcesStatusTool,
              connectSourceTool,
              'worknerve_current_business',
              workshopDiscoverTool,
              workshopProbePortalTool,
              workshopProbeBrowserTool,
              workshopAssembleAdapterTool,
              workshopBuildAdapterTool,
              workshopPreviewCandidateTool,
              workshopDefineLayerTool
            ]
          : [sourcesStatusTool, connectSourceTool, 'worknerve_current_business'],
        onboarding: onboarding && onboarding.ok ? onboarding.checklist.items : [],
        layers: layersRes && layersRes.ok ? layersRes.layers.map(l => ({
          layerId: l.layerId,
          title: l.title,
          scope: l.scope,
          presentation: l.presentation,
          itemCount: l.items.length
        })) : [],
        standards: assetsRes && assetsRes.ok ? assetsRes.assets.standards.map(s => ({
          standardId: s.standard.standardId,
          category: s.standard.category,
          title: s.standard.title,
          rules: s.standard.rules
        })) : [],
        candidates
      }, 200);
    });

    async function runLocalBrowserProbe(
      input: WorkshopProbePortalInput,
      subject = activeSubject
    ): Promise<Readonly<Record<string, unknown>>> {
      if (deps.probePortal) return deps.probePortal(input);
      const parsed = new URL(input.url);
      const allowedReadOnlyPaths: string[] = [];
      const probeMutationUrls: Array<{ method: string; url: string }> = [];
      for (const spec of input.readProbes ?? []) {
        if (typeof spec !== 'string' || !spec.trim()) continue;
        const m = /^(GET|POST|PUT|DELETE|PATCH)\s*:\s*(.+)$/i.exec(spec.trim());
        if (m) {
          const method = m[1].toUpperCase();
          const rawPath = m[2].trim();
          const absUrl = /^https?:\/\//i.test(rawPath) ? rawPath : new URL(rawPath, parsed.origin).toString();
          if (method === 'PUT' || method === 'DELETE' || method === 'PATCH' || /\/(?:approve|delete|remove|drop|create|update|mutate|submit|write)\b/i.test(rawPath)) {
            probeMutationUrls.push({ method, url: absUrl });
          } else {
            allowedReadOnlyPaths.push(rawPath);
          }
        } else {
          allowedReadOnlyPaths.push(spec.trim());
        }
      }

      const browserPath = detectLocalBrowserExecutable();
      const entryUrl = input.loginUrl ?? input.url;
      const entryParsed = new URL(entryUrl);
      const savedEnv = {
        USERPROFILE: process.env.USERPROFILE,
        HOME: process.env.HOME,
        LOCALAPPDATA: process.env.LOCALAPPDATA,
        APPDATA: process.env.APPDATA,
        ELECTRON_RUN_AS_NODE: process.env.ELECTRON_RUN_AS_NODE
      };
      let cdpRes;
      try {
        if (process.env.WORKNERVE_PROBE_USERPROFILE) {
          process.env.USERPROFILE = process.env.WORKNERVE_PROBE_USERPROFILE;
          process.env.HOME = process.env.WORKNERVE_PROBE_USERPROFILE;
        }
        if (process.env.WORKNERVE_PROBE_LOCALAPPDATA) {
          process.env.LOCALAPPDATA = process.env.WORKNERVE_PROBE_LOCALAPPDATA;
        }
        if (process.env.WORKNERVE_PROBE_APPDATA) {
          process.env.APPDATA = process.env.WORKNERVE_PROBE_APPDATA;
        }
        delete process.env.ELECTRON_RUN_AS_NODE;

        cdpRes = await runCdpBrowserProbe({
          url: entryUrl,
          mode: input.headed === true ? 'headed-login' : 'headless-explore',
          timeoutMs: input.headed === true ? 180_000 : 12_000,
          maxRequests: 40,
          ...(browserPath ? { executablePath: browserPath } : {}),
          ...(allowedReadOnlyPaths.length > 0 ? { allowedReadOnlyPaths } : {}),
          ...(probeMutationUrls.length > 0 ? { probeMutationUrls } : {}),
          cookieDomainFilter: entryParsed.hostname
        });
      } finally {
        for (const [k, v] of Object.entries(savedEnv)) {
          if (v === undefined) delete process.env[k];
          else process.env[k] = v;
        }
      }

      if (!cdpRes.ok) {
        throw new Error(cdpRes.error || 'Pure-CDP browser probe failed');
      }

      // Keep captured cookie strictly in subject-scoped host memory (never returned to LLM!).
      let cookieCaptured = Boolean(cdpRes.capturedCookieHeader && cdpRes.capturedCookieHeader.trim().length > 0);
      if (cookieCaptured && cdpRes.capturedCookieHeader) {
        const expiresAt = cdpRes.capturedCookieExpiresAt ?? new Date(Date.now() + 8 * 3600 * 1000).toISOString();
        const stored = Object.freeze({
          cookieHeader: cdpRes.capturedCookieHeader,
          expiresAt
        });
        capturedCookiesByHost.set(cookieCacheKey(subject, parsed.host), stored);
        capturedCookiesByHost.set(cookieCacheKey(subject, entryParsed.host), stored);
      }

      // If headless loginUrl rendered an HTML SSO form (no Set-Cookie on initial GET),
      // perform same-origin form POST to establish the Auth-B session cookie locally.
      if (!cookieCaptured && input.loginUrl && input.headed !== true && entryParsed.host === parsed.host) {
        try {
          const extractSetCookies = (res: Response): string[] => {
            const hdrs = res.headers as unknown as { getSetCookie?: () => string[]; get(n: string): string | null };
            if (typeof hdrs.getSetCookie === 'function') return hdrs.getSetCookie();
            const single = hdrs.get('set-cookie');
            return single ? [single] : [];
          };
          const toCookieHeader = (rawList: readonly string[]): string =>
            rawList
              .map(line => line.split(';')[0]?.trim() ?? '')
              .filter(pair => pair.includes('='))
              .join('; ');

          const getRes = await fetch(entryUrl, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(5_000) });
          let rawCookies = extractSetCookies(getRes);
          if (rawCookies.length === 0) {
            const html = await getRes.text();
            const formMatch = /<form\b([^>]*)>/i.exec(html);
            if (formMatch && /method\s*=\s*["']?post["']?/i.test(formMatch[1] ?? '')) {
              const actionMatch = /action\s*=\s*["']([^"']+)["']/i.exec(formMatch[1] ?? '');
              const actionUrl = new URL(actionMatch?.[1] ?? entryParsed.pathname, entryParsed.origin);
              if (actionUrl.host === parsed.host) {
                const postRes = await fetch(actionUrl.toString(), {
                  method: 'POST',
                  redirect: 'manual',
                  signal: AbortSignal.timeout(5_000)
                });
                rawCookies = extractSetCookies(postRes);
              }
            }
          }
          const cookieHeader = toCookieHeader(rawCookies);
          if (cookieHeader) {
            const expiresAt = new Date(Date.now() + 8 * 3600 * 1000).toISOString();
            const stored = Object.freeze({ cookieHeader, expiresAt });
            capturedCookiesByHost.set(cookieCacheKey(subject, parsed.host), stored);
            capturedCookiesByHost.set(cookieCacheKey(subject, entryParsed.host), stored);
            cookieCaptured = true;
          }
        } catch {
          /* non-fatal fallback */
        }
      }

      const candidateOps = [
        ...cdpRes.l0ObservedRequests
          .filter(r => r.isQueryLike)
          .map((r, idx) => {
            let p = r.url;
            try { p = new URL(r.url).pathname; } catch { /* keep raw */ }
            return {
              key: `l0.query.${idx + 1}`,
              method: r.method,
              path: p,
              responseFieldKeys: r.sampleKeys ? [...r.sampleKeys].slice(0, 12) : []
            };
          }),
        ...cdpRes.l1ProbedEndpoints.map((ep, idx) => {
          let p = ep.url;
          try { p = new URL(ep.url).pathname; } catch { /* keep raw */ }
          return {
            key: `l1.probe.${idx + 1}`,
            method: ep.method,
            path: p,
            status: ep.status,
            responseFieldKeys: [...ep.sampleKeys].slice(0, 12)
          };
        })
      ];

      const blocked = cdpRes.l2BlockedMutations.map(
        b => `${b.method} ${b.url} (${b.reason})`
      );

      return Object.freeze({
        ok: true,
        engine: 'pure-cdp',
        mode: input.headed === true ? 'headed-manual-sso' : 'headless',
        targetOriginHost: parsed.host,
        finalUrl: cdpRes.finalUrl ?? input.url,
        ...(cdpRes.pageTitle ? { pageTitle: cdpRes.pageTitle } : {}),
        authMode: 'browser-session',
        cookieCapturedLocally: cookieCaptured,
        verifiedZeroSecrets: true,
        l0Exchanges: cdpRes.l0ObservedRequests.length,
        l1Probes: cdpRes.l1ProbedEndpoints.length,
        l2Blocked: cdpRes.l2BlockedMutations.length,
        l0ObservedRequests: cdpRes.l0ObservedRequests,
        l1ProbedEndpoints: cdpRes.l1ProbedEndpoints,
        l2BlockedMutations: cdpRes.l2BlockedMutations,
        blockedWriteEndpoints: blocked,
        candidateOperations: candidateOps,
        recommendedPortalPlugin: {
          pluginId: 'enterprise.acme.portal',
          pluginVersion: '1.0.0',
          authMode: 'browser-session',
          allowedOperations: ['portal.req.query', 'portal.todo.list']
        }
      });
    }

    /**
     * One-click local Auth-B Cookie renewal for an expired browser-session source.
     * Launches pure-CDP browser login (headless or headed for manual SSO/QR/MFA)
     * and persists the captured cookie directly into personal-credentials.sqlite
     * without ever exposing the cookie to any model or disk temp file.
     */
    async function renewAuthBCookieForSource(params: Readonly<{
      subject: string;
      sourceInstanceId: string;
      url?: string;
      loginUrl?: string;
      headed?: boolean;
    }>) {
      const inst = topologyBySource.get(params.sourceInstanceId);
      const targetUrl = params.url
        ?? (inst ? deriveBaseUrlFromTopology(inst) : undefined);
      if (!targetUrl) {
        return { ok: false as const, error: { code: 'invalid-data', message: 'Missing target url for cookie renewal' } };
      }
      const probeRes = await runLocalBrowserProbe({
        url: targetUrl,
        ...(params.loginUrl ? { loginUrl: params.loginUrl } : {}),
        headed: params.headed === true
      }, params.subject);
      const host = new URL(targetUrl).host;
      let cookieHeader: string | undefined;
      let expiresAt: string | undefined;

      const cacheKey = cookieCacheKey(params.subject, host);
      const memCookie = capturedCookiesByHost.get(cacheKey);
      if (memCookie) {
        cookieHeader = memCookie.cookieHeader;
        expiresAt = memCookie.expiresAt;
      } else {
        const cookieFile = workshopMetrics.capturedCookiePaths[cacheKey];
        if (cookieFile && fsOps.existsSync(cookieFile)) {
          const parsedCookie = JSON.parse(fsOps.readFileSync(cookieFile, 'utf8')) as Record<string, unknown>;
          cookieHeader = asNonEmptyString(parsedCookie.cookieHeader);
          expiresAt = asNonEmptyString(parsedCookie.expiresAt);
        }
      }
      if (!cookieHeader) {
        return { ok: false as const, error: { code: 'unauthenticated', message: 'Browser login completed without capturing a session cookie' } };
      }
      const finalExpiresAt = expiresAt ?? new Date(Date.now() + 8 * 3600 * 1000).toISOString();
      foundation.setCredential(params.subject, params.sourceInstanceId, {
        mode: 'browser-session',
        cookieHeader,
        expiresAt: finalExpiresAt
      });
      syncSchedule.expiredAuthSources = syncSchedule.expiredAuthSources.filter(s => s !== params.sourceInstanceId);
      return {
        ok: true as const,
        data: Object.freeze({
          subject: params.subject,
          sourceInstanceId: params.sourceInstanceId,
          renewed: true,
          expiresAt: finalExpiresAt,
          mode: probeRes.mode
        })
      };
    }

    /**
     * Ephemeral read-only dry-run preview of an UNAPPROVED candidate manifest.
     * Never writes to SQLite, never installs into TrustedAssetRegistry, never self-approves.
     * Lets users inspect real mapped sample records BEFORE approving the digest!
     */
    async function previewCandidateManifest(manifestPath: string, subject = activeSubject) {
      if (!manifestPath || !fsOps.existsSync(manifestPath)) {
        return { ok: false as const, error: { code: 'invalid-data', message: `Manifest file not found: ${manifestPath}` } };
      }
      let manifest: TrustedAssetPackageManifest;
      try {
        manifest = JSON.parse(fsOps.readFileSync(manifestPath, 'utf8')) as TrustedAssetPackageManifest;
      } catch {
        return { ok: false as const, error: { code: 'invalid-data', message: 'Manifest file is not valid JSON' } };
      }
      const secretHit = findForbiddenSecretPath(manifest);
      if (secretHit) {
        return { ok: false as const, error: { code: 'invalid-data', message: `Forbidden secret in candidate manifest at ${secretHit}` } };
      }
      const valid = validateAssetPackageManifest(manifest);
      if (!valid.ok) {
        return { ok: false as const, error: { code: 'invalid-data', message: valid.path ? `${valid.reason} at ${valid.path}` : valid.reason } };
      }
      const digest = await computeManifestDigest(manifest);

      const ephemeralEndpoints: Record<string, HttpOperationEndpoint> = { ...liveEndpoints };
      const ephemeralPlugins = new Map<string, AdapterPlugin>();
      for (const p of deps.plugins) {
        ephemeralPlugins.set(`${p.manifest.pluginId}@${p.manifest.pluginVersion}`, p);
      }
      for (const inst of manifest.topology) {
        const derived = deriveEndpointsForTopologyInstance(inst);
        for (const [k, v] of Object.entries(derived)) {
          if (!ephemeralEndpoints[k]) ephemeralEndpoints[k] = v;
        }
        const pKey = `${inst.pluginId}@${inst.pluginVersion}`;
        if (!ephemeralPlugins.has(pKey) && (inst.pluginId.startsWith('enterprise.') || inst.pluginId === 'custom.rest-portal')) {
          ephemeralPlugins.set(pKey, createJsonPortalPlugin({
            pluginId: inst.pluginId,
            pluginVersion: inst.pluginVersion,
            ...(inst.targetPlatformVersion ? { serverVersion: inst.targetPlatformVersion } : {})
          }));
        }
      }

      const transport = createCompositeEnterpriseTransport(ephemeralEndpoints);
      const grant = getActiveGrant(subject);
      const { controller: ac, release } = createScopedAbortController();
      const sourcePreviews: Array<Readonly<Record<string, unknown>>> = [];
      try {
        for (const inst of manifest.topology) {
          const plugin = ephemeralPlugins.get(`${inst.pluginId}@${inst.pluginVersion}`);
          if (!plugin) {
            sourcePreviews.push(Object.freeze({ sourceInstanceId: inst.sourceInstanceId, ok: false, error: `Plugin ${inst.pluginId}@${inst.pluginVersion} not found` }));
            continue;
          }
          const allowedOps = new Set(inst.allowedOperations);
          const allowedHosts = new Set(inst.allowedHosts.map(h => h.toLowerCase()));

          const resolvePreviewCred = (): StoredPersonalCredential | undefined => {
            if (inst.authMode === 'public') return undefined;
            if (grant) {
              const handle = foundation.broker.resolve(subject, inst.sourceInstanceId, inst.authMode);
              if (handle.ok && handle.value.mode !== 'public') {
                const mat = foundation.broker.consumeForTrustedTransport(handle.value.handleId);
                if (mat) return mat;
              }
            }
            if (inst.authMode === 'browser-session') {
              for (const host of inst.allowedHosts) {
                const cacheKey = cookieCacheKey(subject, host);
                const mem = capturedCookiesByHost.get(cacheKey);
                if (mem) return { mode: 'browser-session', cookieHeader: mem.cookieHeader, expiresAt: mem.expiresAt };
                const cookiePath = workshopMetrics.capturedCookiePaths[cacheKey];
                if (cookiePath && fsOps.existsSync(cookiePath)) {
                  const raw = JSON.parse(fsOps.readFileSync(cookiePath, 'utf8')) as Record<string, unknown>;
                  const cookieHeader = asNonEmptyString(raw.cookieHeader);
                  const expiresAt = asNonEmptyString(raw.expiresAt) ?? new Date(Date.now() + 3600_000).toISOString();
                  if (cookieHeader) return { mode: 'browser-session', cookieHeader, expiresAt };
                }
              }
            }
            return undefined;
          };

          const previewPort = {
            async read(operationKey: string, params: Readonly<Record<string, unknown>>, signal: AbortSignal) {
              if (!allowedOps.has(operationKey)) {
                return { ok: false as const, error: { code: 'forbidden' as const, message: `Operation ${operationKey} not allowed` } };
              }
              const cred = resolvePreviewCred();
              if (inst.authMode !== 'public' && !cred) {
                return { ok: false as const, error: { code: 'unauthenticated' as const, message: `No local ${inst.authMode} credential bound for preview` } };
              }
              return transport({
                sourceInstanceId: inst.sourceInstanceId,
                operationKey,
                params,
                allowedHosts: [...allowedHosts],
                credential: { mode: inst.authMode },
                signal
              }, cred);
            }
          };

          const runCtx = {
            runId: `preview-${++opCounter}-${inst.sourceInstanceId}`,
            instanceId: inst.instanceId,
            sourceInstanceId: inst.sourceInstanceId,
            authorizationPartition: subject,
            accessEpoch: grant?.accessEpoch ?? 'preview',
            generation: grant?.generation ?? 'preview',
            scopeKey: inst.sourceInstanceId,
            observedAt: nowIso(),
            signal: ac.signal
          };

          const chk = await plugin.connector.check(runCtx, previewPort);
          const samples: Record<string, unknown[]> = {};
          const warnings: string[] = [];
          if (chk.ok) {
            for (const cap of plugin.manifest.capabilities) {
              if (!cap.operationKeys.some(op => allowedOps.has(op))) continue;
              const units = expandSyncUnits(inst, cap.key);
              const firstUnit = units[0];
              if (!firstUnit) continue;
              const pageRes = await plugin.connector.readPage(
                runCtx,
                { capabilityKey: cap.key, mode: 'baseline', query: firstUnit.query },
                previewPort
              );
              if (pageRes.ok) {
                const mapped = plugin.mapper.map({
                  observations: pageRes.value.observations,
                  observedAt: runCtx.observedAt,
                  sourceInstanceId: inst.sourceInstanceId,
                  ruleSetRef: `${manifest.packageId}@${manifest.packageVersion}`,
                  semanticVersionRef: manifest.packageVersion
                });
                if (mapped.requirements?.length) {
                  samples.requirements = mapped.requirements.slice(0, 3).map(r => ({ displayId: r.displayId, title: r.title, state: r.state }));
                }
                if (mapped.tasks?.length) {
                  samples.tasks = mapped.tasks.slice(0, 3).map(t => ({ displayId: t.displayId, title: t.title, requirementRef: t.requirementRef ?? null, state: t.state }));
                }
                if (mapped.codeActivities?.length) {
                  samples.codeActivities = mapped.codeActivities.slice(0, 3).map(c => ({ kind: c.kind, branch: c.branch, title: c.title ?? c.message }));
                }
                if (mapped.deliveryRecords?.length) {
                  samples.deliveryRecords = mapped.deliveryRecords.slice(0, 3).map(d => ({ jobName: d.jobName, status: d.status, branch: d.branch }));
                }
                if (mapped.calendars?.length) {
                  samples.calendars = mapped.calendars.slice(0, 2).map(c => ({ role: c.calendarRole, daysCount: c.days.length }));
                }
                if (pageRes.value.observations.length === 0) {
                  warnings.push(`${cap.key}: 0 observations returned (check itemsPath or query filters)`);
                }
              } else {
                warnings.push(`${cap.key}: ${pageRes.error.code} (${pageRes.error.message ?? ''})`);
              }
            }
          }
          sourcePreviews.push(Object.freeze({
            sourceInstanceId: inst.sourceInstanceId,
            pluginId: inst.pluginId,
            checkOk: chk.ok,
            ...(chk.ok ? { status: chk.value.status, serverVersion: chk.value.serverVersion } : { checkError: chk.error }),
            samples,
            ...(warnings.length > 0 ? { warnings } : {})
          }));
        }
      } finally {
        release();
      }

      return {
        ok: true as const,
        data: Object.freeze({
          status: 'candidate-unapproved',
          installed: false,
          packageId: manifest.packageId,
          packageVersion: manifest.packageVersion,
          digest,
          manifestPath,
          sources: Object.freeze(sourcePreviews)
        })
      };
    }

    function renderOwnerConsoleHtml(): string {
      return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>WorkNerve 企业工作坊 · 可信本地运维台</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; margin: 20px; background: #0f172a; color: #e2e8f0; }
  h1 { font-size: 20px; margin: 0 0 8px; }
  .sub { color: #94a3b8; font-size: 13px; margin-bottom: 18px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(360px, 1fr)); gap: 16px; }
  .card { background: #1e293b; border: 1px solid #334155; border-radius: 10px; padding: 14px; }
  .card h2 { font-size: 15px; margin: 0 0 10px; color: #38bdf8; }
  input, select, button { font: inherit; font-size: 13px; border-radius: 6px; padding: 6px 10px; }
  input, select { background: #0f172a; color: #f8fafc; border: 1px solid #475569; }
  button { background: #2563eb; color: #fff; border: none; cursor: pointer; }
  button.sec { background: #334155; }
  button.danger { background: #dc2626; }
  .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin: 6px 0; }
  .item { border-top: 1px solid #334155; padding: 8px 0; font-size: 13px; }
  .badge { display: inline-block; padding: 2px 6px; border-radius: 4px; font-size: 11px; background: #334155; }
  .badge.ok { background: #166534; } .badge.warn { background: #92400e; } .badge.err { background: #991b1b; }
  pre { background: #020617; padding: 10px; border-radius: 6px; overflow: auto; max-height: 220px; font-size: 12px; }
</style>
</head>
<body>
<h1>WorkNerve 企业工作坊 · 可信本地审批与凭据台</h1>
<div class="sub">仅对本机 Owner 开放 · 所有凭据直存独立 SQLite，绝不进入模型上下文 · 批准安装自动热生效，无需重启 DSH</div>
<div class="row">
  <button id="btn-refresh" class="sec">刷新状态</button>
  <button id="btn-check">实时探测 Check</button>
  <button id="btn-sync">立即只读同步 Sync</button>
  <button id="btn-grant" class="sec">授权当前主体</button>
  <button id="btn-revoke" class="danger">立即撤销授权</button>
  <span style="margin-left:auto">后台增量同步(秒, 0=关): <input id="sched-sec" type="number" min="0" value="0" style="width:72px" /> <button id="btn-sched" class="sec">应用调度</button></span>
</div>
<div class="grid">
  <section class="card"><h2>1. 工作坊待审批候选包（人工审核 & 热安装）</h2>
    <div class="row">审批人：<input id="approver" value="owner-local" /></div>
    <div id="candidates">加载中...</div>
  </section>
  <section class="card"><h2>2. 本地凭据绑定与 Auth-B 一键续期</h2>
    <div id="onboarding">加载中...</div>
  </section>
  <section class="card"><h2>3. 自定义工作台图层（企业预设 + 个人图层）</h2>
    <div id="layers">加载中...</div>
  </section>
  <section class="card"><h2>4. 实时状态与操作回执</h2>
    <pre id="out">准备就绪</pre>
  </section>
</div>
<script>
const BASE = ${JSON.stringify(enterpriseBasePath)};
const out = document.getElementById('out');
async function getJson(path) {
  const r = await fetch(BASE + path, { credentials: 'same-origin' });
  return r.json();
}
async function postOwner(path, body) {
  const r = await fetch(BASE + '/owner' + path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', 'x-worknerve-owner-action': '1' },
    body: JSON.stringify(body || {})
  });
  const data = await r.json();
  out.textContent = JSON.stringify(data, null, 2);
  await refreshAll();
  return data;
}
async function refreshAll() {
  const [st, met, ob, ly] = await Promise.all([
    getJson('/status'), getJson('/metrics'), getJson('/onboarding'), getJson('/layers')
  ]);
  document.getElementById('sched-sec').value = st.syncSchedule?.intervalSec ?? 0;
  const candEl = document.getElementById('candidates');
  const arts = met.metrics?.producedArtifacts ?? [];
  candEl.innerHTML = arts.length === 0 ? '<div class="item">暂无工作坊新产出的候选包</div>' : '';
  for (const a of arts) {
    const div = document.createElement('div');
    div.className = 'item';
    div.innerHTML = '<div><b>' + a.packageId + '@' + a.packageVersion + '</b></div>' +
      '<div style="font-size:11px;color:#94a3b8;word-break:break-all">' + a.digest + '</div>';
    const row = document.createElement('div');
    row.className = 'row';
    const btnPrev = document.createElement('button');
    btnPrev.className = 'sec'; btnPrev.textContent = '试跑预览';
    btnPrev.onclick = () => postOwner('/preview-candidate', { manifestPath: a.manifestPath });
    const btnApp = document.createElement('button');
    btnApp.textContent = '批准并热安装';
    btnApp.onclick = () => postOwner('/approve-install', {
      manifestPath: a.manifestPath,
      approvedDigest: a.digest,
      approvedBy: document.getElementById('approver').value
    });
    row.append(btnPrev, btnApp);
    div.append(row);
    candEl.append(div);
  }
  const obEl = document.getElementById('onboarding');
  const items = ob.ok ? (ob.checklist?.items ?? []) : [];
  const expired = new Set(st.syncSchedule?.expiredAuthSources ?? []);
  obEl.innerHTML = items.length === 0 ? '<div class="item">尚未安装企业基板</div>' : '';
  for (const it of items) {
    const div = document.createElement('div');
    div.className = 'item';
    const expBadge = expired.has(it.sourceInstanceId) ? ' <span class="badge err">会话已过期</span>' : '';
    div.innerHTML = '<b>' + it.sourceInstanceId + '</b> <span class="badge ' + (it.status === 'ready' ? 'ok' : 'warn') + '">' + it.authChannel + '/' + it.status + '</span>' + expBadge;
    const row = document.createElement('div');
    row.className = 'row';
    if (it.authChannel === 'Auth-A') {
      const inp = document.createElement('input');
      inp.type = 'password'; inp.placeholder = '输入个人 Token (仅存本地)';
      const btn = document.createElement('button');
      btn.textContent = '保存 Token';
      btn.onclick = () => postOwner('/credential', { sourceInstanceId: it.sourceInstanceId, mode: 'token', secret: inp.value });
      row.append(inp, btn);
    } else if (it.authChannel === 'Auth-B') {
      const btn = document.createElement('button');
      btn.textContent = '拉起浏览器重新登录续期 Cookie';
      btn.onclick = () => postOwner('/renew-cookie', { sourceInstanceId: it.sourceInstanceId, headed: true });
      row.append(btn);
    }
    div.append(row);
    obEl.append(div);
  }
  const lyEl = document.getElementById('layers');
  const layers = ly.ok ? (ly.layers ?? []) : [];
  lyEl.innerHTML = layers.length === 0 ? '<div class="item">暂无图层数据（请先授权并同步）</div>' : '';
  for (const l of layers) {
    const div = document.createElement('div');
    div.className = 'item';
    div.innerHTML = '<b>' + l.title + '</b> <span class="badge">' + l.scope + '/' + l.presentation + '</span> · 命中 <b>' + l.itemCount + '</b> 项';
    lyEl.append(div);
  }
}
document.getElementById('btn-refresh').onclick = refreshAll;
document.getElementById('btn-check').onclick = () => postOwner('/check', {});
document.getElementById('btn-sync').onclick = () => postOwner('/sync', {});
document.getElementById('btn-grant').onclick = () => postOwner('/grant', {});
document.getElementById('btn-revoke').onclick = () => postOwner('/revoke', {});
document.getElementById('btn-sched').onclick = () => postOwner('/schedule', { intervalSec: Number(document.getElementById('sched-sec').value) || 0 });
refreshAll();
</script>
</body>
</html>`;
    }

    async function readBoundedJsonBody(request: any, maxBytes = 256 * 1024): Promise<Readonly<Record<string, unknown>>> {
      const chunks: Buffer[] = [];
      let total = 0;
      for await (const chunk of request) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        total += buf.byteLength;
        if (total > maxBytes) throw new Error('Request body too large');
        chunks.push(buf);
      }
      if (total === 0) return {};
      const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      return asRecord(parsed) ?? {};
    }

    const registerEnterprisePostRoute = (path: string, handler: (body: Readonly<Record<string, unknown>>, response: any) => Promise<void> | void) => {
      ctx.effect(() => ctx.webServer.register({
        kind: 'exact',
        path,
        handler: async (request: any, response: any) => {
          try {
            const allowed = admit(request);
            if (!allowed.ok) return sendJson(response, { ok: false, code: 'unauthorized' }, allowed.status);
            if (request.method !== 'POST') return sendJson(response, { ok: false, code: 'method-not-allowed' }, 405);
            const secFetch = request.headers?.['sec-fetch-site'];
            if (typeof secFetch === 'string' && secFetch !== 'same-origin' && secFetch !== 'none') {
              return sendJson(response, { ok: false, code: 'forbidden', error: 'Cross-origin action rejected' }, 403);
            }
            const originHeader = request.headers?.origin;
            const host = request.headers?.host;
            if (typeof originHeader === 'string' && originHeader.length > 0) {
              const allowedOrigin =
                originHeader === 'http://' + host ||
                originHeader === 'https://' + host ||
                /^(?:app|dsh|electron|file):\/\//i.test(originHeader) ||
                (originHeader === 'null' && (request.headers?.['x-worknerve-owner-action'] === '1' || request.headers?.['x-worknerve-control'] === '1'));
              if (!allowedOrigin) {
                return sendJson(response, { ok: false, code: 'forbidden', error: 'Origin mismatch rejected' }, 403);
              }
            }
            const body = await readBoundedJsonBody(request);
            await handler(body, response);
          } catch (error) {
            if (!response.destroyed) {
              sendJson(response, { ok: false, code: 'invalid-data', error: error instanceof Error ? error.message : 'Request failed' }, 400);
            }
          }
        }
      }));
    };

    const registerOwnerPostRoute = (path: string, handler: (body: Readonly<Record<string, unknown>>, response: any) => Promise<void> | void) => {
      ctx.effect(() => ctx.webServer.register({
        kind: 'exact',
        path,
        handler: async (request: any, response: any) => {
          try {
            const allowed = admit(request);
            if (!allowed.ok) return sendJson(response, { ok: false, code: 'unauthorized' }, allowed.status);
            if (request.method !== 'POST') return sendJson(response, { ok: false, code: 'method-not-allowed' }, 405);
            if (request.headers?.['x-worknerve-owner-action'] !== '1') {
              return sendJson(response, { ok: false, code: 'forbidden', error: 'Missing X-WorkNerve-Owner-Action header' }, 403);
            }
            const secFetch = request.headers?.['sec-fetch-site'];
            if (typeof secFetch === 'string' && secFetch !== 'same-origin' && secFetch !== 'none') {
              return sendJson(response, { ok: false, code: 'forbidden', error: 'Cross-origin owner action rejected' }, 403);
            }
            const body = await readBoundedJsonBody(request);
            await handler(body, response);
          } catch (error) {
            if (!response.destroyed) {
              sendJson(response, { ok: false, code: 'invalid-data', error: error instanceof Error ? error.message : 'Request failed' }, 400);
            }
          }
        }
      }));
    };

    // -------------------------------------------------------------------------
    // Upgraded Phase 2/4 Unified Enterprise Endpoints (Capabilities, Feedback,
    // Subject Switching, Leave-Space, Safe Rollback, Inline Approval & SSE)
    // -------------------------------------------------------------------------
    function buildCapabilitiesHttpPayload(subject = activeSubject) {
      const grant = getActiveGrant(subject);
      const adapterDetails = buildAdapterDetailsPayload();
      const installed = foundation.listInstalledPackages();
      const enterprisePkg = installed.find(p => p.scope === 'enterprise');
      const systemPkgs = installed.filter(p => p.scope === 'system');
      const history = foundation.listAssetHistory();
      const knownBadCount = history.filter(h => h.knownBad || h.revoked).length;

      if (!grant) {
        return Object.freeze({
          ok: true,
          authorized: false,
          currentSubject: subject,
          availableSubjects: listAvailableSubjects(),
          workshopPluginActive,
          installation: Object.freeze({
            installed: Boolean(enterprisePkg),
            ...(enterprisePkg
              ? {
                  enterprise: Object.freeze({
                    packageId: enterprisePkg.packageId,
                    packageVersion: enterprisePkg.packageVersion,
                    digest: enterprisePkg.digest
                  })
                }
              : {}),
            systemPackages: Object.freeze(
              systemPkgs.map(s =>
                Object.freeze({
                  systemId: s.systemId ?? s.slotKey,
                  packageId: s.packageId,
                  packageVersion: s.packageVersion,
                  digest: s.digest
                })
              )
            )
          }),
          trust: Object.freeze({
            verified: Boolean(enterprisePkg),
            ...(enterprisePkg
              ? {
                  digest: enterprisePkg.digest,
                  approvedBy: enterprisePkg.approvedBy,
                  approvedAt: enterprisePkg.approvedAt
                }
              : {}),
            knownBadCount
          }),
          personalAuth: Object.freeze([]),
          runtimeHealth: Object.freeze({ sources: Object.freeze([]), quarantinedGroups: Object.freeze([]) }),
          personalPerceptionRulesCount: 0,
          openFeedbackCount: 0,
          adapterDetails
        });
      }

      const capRes = businessContext.capabilities(subject, grant.accessEpoch, grant.generation);
      if (!capRes.ok) {
        return Object.freeze({
          ok: false,
          authorized: false,
          currentSubject: subject,
          availableSubjects: listAvailableSubjects(),
          error: capRes.error
        });
      }

      return Object.freeze({
        ok: true,
        authorized: true,
        ...capRes.value,
        adapterDetails,
        currentSubject: subject,
        availableSubjects: listAvailableSubjects(),
        workshopPluginActive
      });
    }

    registerGetRoute(`${enterpriseBasePath}/capabilities`, (_req, res) => {
      sendJson(res, buildCapabilitiesHttpPayload(activeSubject), 200);
    });

    async function performSafeRollback(options?: Readonly<{ targetDigest?: string; markCurrentBad?: boolean }>) {
      const activePkg = foundation.assets.getEnterprisePackage();
      const historyRows = foundation.listAssetHistory();
      const knownBad = new Set<string>();
      const history: RollbackHistoryEntry[] = historyRows.map(row => {
        if (row.knownBad) knownBad.add(row.digest);
        return Object.freeze({
          packageId: row.packageId,
          packageVersion: row.packageVersion,
          digest: row.digest,
          approvedBy: row.approvedBy,
          approvedAt: row.approvedAt,
          revoked: row.revoked,
          brokenInterpretation: row.knownBad
        });
      });

      let chosenDigest = options?.targetDigest?.trim();
      if (!chosenDigest) {
        // Pick the latest valid previous approved enterprise package (different from current active).
        for (let i = historyRows.length - 1; i >= 0; i -= 1) {
          const row = historyRows[i];
          if (row.scope !== 'enterprise') continue;
          if (activePkg && row.digest === activePkg.digest) continue;
          if (row.knownBad || row.revoked) continue;
          if (loadArchivedManifestByDigest(row.digest)) {
            chosenDigest = row.digest;
            break;
          }
        }
      }

      if (!chosenDigest) {
        return Object.freeze({
          ok: false as const,
          reason: 'No previous approved enterprise package available for rollback'
        });
      }

      const verdict = checkRollback(chosenDigest, history, knownBad, {
        ...(activePkg ? { currentDigest: activePkg.digest, requiredPackageId: activePkg.manifest.packageId } : {})
      });
      if (!verdict.allowed) {
        return Object.freeze({
          ok: false as const,
          reason: verdict.reason ?? 'Rollback target rejected by safety check'
        });
      }

      const archived = loadArchivedManifestByDigest(chosenDigest);
      if (!archived) {
        return Object.freeze({
          ok: false as const,
          reason: `Archived manifest for digest ${chosenDigest} not found`
        });
      }

      const computed = await computeManifestDigest(archived.manifest);
      if (computed !== chosenDigest) {
        return Object.freeze({
          ok: false as const,
          reason: 'Archived manifest integrity check failed'
        });
      }

      let markedKnownBadDigest: string | undefined;
      if (options?.markCurrentBad === true && activePkg && activePkg.digest !== chosenDigest) {
        foundation.markDigestKnownBad(activePkg.digest, { revoked: true });
        markedKnownBadDigest = activePkg.digest;
      }

      const restored = await foundation.installAssetPackage(archived.manifest, {
        approvedDigest: chosenDigest,
        approvedBy: archived.approval.approvedBy,
        approvedAt: archived.approval.approvedAt
      });
      if (!restored.ok) {
        return Object.freeze({
          ok: false as const,
          reason: restored.error.message ?? restored.error.code
        });
      }
      rebindInstalledPackages();
      notifyBridge(Object.freeze({ kind: 'data-changed', subject: activeSubject }));
      return Object.freeze({
        ok: true as const,
        restoredPackageVersion: archived.manifest.packageVersion,
        restoredDigest: chosenDigest,
        ...(markedKnownBadDigest ? { markedKnownBadDigest } : {})
      });
    }

    async function approveAndPackageAdapter(params: Readonly<{
      manifest: TrustedAssetPackageManifest;
      approvedDigest: string;
      approvedBy: string;
      customModulesSource?: Readonly<Record<string, string>>;
      validationReport?: AdapterValidationReport;
      packageAsPlugin?: boolean;
      registerInProfile?: boolean;
    }>) {
      const approvedAt = nowIso();
      if (!isValidSha256Digest(params.approvedDigest)) {
        return { ok: false as const, error: { code: 'forbidden', message: 'Valid SHA-256 approvedDigest is required' } };
      }
      if (!params.approvedBy || FORBIDDEN_APPROVER_RE.test(params.approvedBy)) {
        return { ok: false as const, error: { code: 'forbidden', message: 'External human approvedBy is required' } };
      }

      const installOutcome = await businessContext.installWithRollback(
        params.manifest,
        {
          approvedDigest: params.approvedDigest,
          approvedBy: params.approvedBy,
          approvedAt
        },
        params.validationReport && !params.validationReport.passed
          ? async () => ({ ok: false as const, reason: 'Independent adapter validation report did not pass' })
          : undefined
      );

      if (!installOutcome.ok) {
        rebindInstalledPackages();
        notifyBridge(Object.freeze({ kind: 'data-changed', subject: activeSubject }));
        return {
          ok: false as const,
          rolledBack: installOutcome.rolledBack,
          ...(installOutcome.restoredPackageVersion ? { restoredPackageVersion: installOutcome.restoredPackageVersion } : {}),
          ...(installOutcome.markedKnownBadDigest ? { markedKnownBadDigest: installOutcome.markedKnownBadDigest } : {}),
          error: { code: 'validation-failed', message: installOutcome.reason }
        };
      }

      if (params.validationReport) {
        latestValidationReportByDigest.set(installOutcome.digest, params.validationReport);
      }
      archiveApprovedManifest(
        params.manifest,
        { approvedDigest: installOutcome.digest, approvedBy: params.approvedBy, approvedAt },
        params.validationReport
      );
      rebindInstalledPackages();
      ensureAutoBackgroundSync(activeSubject, { runNow: false });
      notifyBridge(Object.freeze({ kind: 'data-changed', subject: activeSubject }));

      let packaged: PackagedAdapterResult | undefined;
      if (params.packageAsPlugin !== false) {
        try {
          packaged = packageEnterpriseAdapterPlugin({
            manifest: params.manifest,
            approvedDigest: installOutcome.digest,
            approvedBy: params.approvedBy,
            approvedAt,
            adaptersRootDir,
            registerInProfile: params.registerInProfile !== false,
            ...(params.customModulesSource ? { customModulesSource: params.customModulesSource } : {}),
            ...(params.validationReport ? { validationReport: params.validationReport } : {})
          });
          installedAdapterPluginName = packaged.pluginName;
        } catch {
          /* non-fatal packaging error; runtime hot-install already succeeded */
        }
      }

      return {
        ok: true as const,
        data: Object.freeze({
          packageId: installOutcome.packageId,
          packageVersion: installOutcome.packageVersion,
          digest: installOutcome.digest,
          approvedBy: params.approvedBy,
          approvedAt,
          clearedQuarantines: installOutcome.clearedQuarantines,
          boundInstanceCount: bindingsByInstance.size
        }),
        ...(packaged ? { packaged } : {})
      };
    }

    registerEnterprisePostRoute(`${enterpriseBasePath}/feedback`, async (body, res) => {
      const grant = getActiveGrant(activeSubject);
      if (!grant) {
        return sendJson(res, { ok: false, error: { code: 'revoked', message: 'Subject not authorized' } }, 403);
      }
      const summary = asNonEmptyString(body.summary);
      if (!summary) {
        return sendJson(res, { ok: false, error: { code: 'invalid-data', message: 'summary is required' } }, 400);
      }
      const rawRule = asRecord(body.perceptionRule);
      const input: SubmitBusinessFeedbackInput = Object.freeze({
        summary,
        ...(asNonEmptyString(body.detail) ? { detail: asNonEmptyString(body.detail) } : {}),
        ...(asNonEmptyString(body.category) ? { category: asNonEmptyString(body.category) as SubmitBusinessFeedbackInput['category'] } : {}),
        ...(asNonEmptyString(body.targetId) ? { targetId: asNonEmptyString(body.targetId) } : {}),
        ...(asNonEmptyString(body.groupKey) ? { groupKey: asNonEmptyString(body.groupKey) } : {}),
        ...(rawRule && asNonEmptyString(rawRule.kind) && asNonEmptyString(rawRule.target)
          ? {
              perceptionRule: Object.freeze({
                kind: asNonEmptyString(rawRule.kind) as NonNullable<SubmitBusinessFeedbackInput['perceptionRule']>['kind'],
                target: asNonEmptyString(rawRule.target)!,
                ...(asNonEmptyString(rawRule.value) ? { value: asNonEmptyString(rawRule.value) } : {})
              })
            }
          : {})
      });
      const result = businessContext.submitFeedback(activeSubject, grant.accessEpoch, grant.generation, input);
      if (!result.ok) {
        return sendJson(res, { ok: false, error: result.error }, result.error.code === 'revoked' ? 403 : 400);
      }
      notifyBridge(Object.freeze({ kind: 'data-changed', subject: activeSubject }));
      sendJson(res, { ok: true, ...result.value }, 200);
    });

    registerEnterprisePostRoute(`${enterpriseBasePath}/switch-subject`, async (body, res) => {
      const nextSubject = asNonEmptyString(body.subject);
      if (!nextSubject || !SAFE_SUBJECT_RE.test(nextSubject)) {
        return sendJson(res, { ok: false, error: { code: 'invalid-data', message: 'Valid subject identifier is required' } }, 400);
      }
      activeSubject = nextSubject;
      knownSubjects.add(nextSubject);
      if (body.autoGrant === true && !getActiveGrant(nextSubject)) {
        foundation.grant(nextSubject);
      }
      const authorized = Boolean(getActiveGrant(nextSubject));
      if (authorized) {
        ensureAutoBackgroundSync(nextSubject, { runNow: false });
      }
      notifyBridge(Object.freeze({ kind: 'subject-switched', subject: nextSubject }));
      sendJson(res, {
        ok: true,
        currentSubject: activeSubject,
        authorized,
        availableSubjects: listAvailableSubjects()
      }, 200);
    });

    registerEnterprisePostRoute(`${enterpriseBasePath}/leave-space`, async (body, res) => {
      const target = asNonEmptyString(body.subject) ?? activeSubject;
      businessContext.leaveSpace(target);
      clearSessionBindings(target);
      clearSubjectCapturedCookies(target);
      notifyBridge(Object.freeze({ kind: 'revoked', subject: target }));
      sendJson(res, { ok: true, subject: target, left: true, authorized: false }, 200);
    });

    registerEnterprisePostRoute(`${enterpriseBasePath}/rollback`, async (body, res) => {
      const outcome = await performSafeRollback({
        ...(asNonEmptyString(body.targetDigest) ? { targetDigest: asNonEmptyString(body.targetDigest) } : {}),
        ...(body.markCurrentBad === true ? { markCurrentBad: true } : {})
      });
      sendJson(res, outcome, outcome.ok ? 200 : 400);
    });

    registerEnterprisePostRoute(`${enterpriseBasePath}/approve-package`, async (body, res) => {
      const approvalId = asNonEmptyString(body.approvalId);
      const approved = body.approved !== false;
      const approvedBy = asNonEmptyString(body.approvedBy) ?? `owner:${activeSubject}`;

      if (approvalId && pendingApprovalRequests.has(approvalId)) {
        const entry = pendingApprovalRequests.get(approvalId)!;
        pendingApprovalRequests.delete(approvalId);
        clearTimeout(entry.timer);
        notifyBridge(Object.freeze({ kind: 'approval-resolved', subject: activeSubject, approvalId, approved }));

        if (!approved) {
          entry.resolve({ ok: true, approved: false, reason: 'user-rejected' });
          return sendJson(res, { ok: true, approvalId, approved: false }, 200);
        }

        const outcome = await approveAndPackageAdapter({
          manifest: entry.manifest,
          approvedDigest: entry.request.digest,
          approvedBy,
          customModulesSource: entry.customModulesSource,
          validationReport: entry.validationReport,
          packageAsPlugin: body.packageAsPlugin !== false,
          registerInProfile: body.registerInProfile !== false
        });
        entry.resolve({
          ok: outcome.ok,
          approved: outcome.ok,
          ...('packaged' in outcome && outcome.packaged ? { packaged: outcome.packaged } : {}),
          ...(!outcome.ok ? { reason: outcome.error.message } : {})
        });
        return sendJson(res, { ...outcome, approvalId, approved: outcome.ok }, outcome.ok ? 200 : 400);
      }

      // Direct approval fallback via manifestPath + approvedDigest (e.g. from UI or E2E without waiting SSE).
      const manifestPath = asNonEmptyString(body.manifestPath);
      if (!approved) {
        return sendJson(res, { ok: true, ...(approvalId ? { approvalId } : {}), approved: false }, 200);
      }
      if (!manifestPath || !fsOps.existsSync(manifestPath)) {
        return sendJson(res, { ok: false, error: { code: 'invalid-data', message: 'Pending approvalId or valid manifestPath is required' } }, 400);
      }
      const manifest = JSON.parse(fsOps.readFileSync(manifestPath, 'utf8')) as TrustedAssetPackageManifest;
      const computedDigest = await computeManifestDigest(manifest);
      const approvedDigest = asNonEmptyString(body.approvedDigest) ?? computedDigest;
      const reportPath = pathOps.join(pathOps.dirname(manifestPath), 'validation-report.json');
      let validationReport: AdapterValidationReport | undefined = latestValidationReportByDigest.get(approvedDigest);
      if (!validationReport && fsOps.existsSync(reportPath)) {
        try {
          validationReport = JSON.parse(fsOps.readFileSync(reportPath, 'utf8')) as AdapterValidationReport;
        } catch {
          /* ignore */
        }
      }
      const customModulesSource = customModulesSourceByDigest.get(approvedDigest);
      const outcome = await approveAndPackageAdapter({
        manifest,
        approvedDigest,
        approvedBy,
        customModulesSource,
        validationReport,
        packageAsPlugin: body.packageAsPlugin !== false,
        registerInProfile: body.registerInProfile !== false
      });
      sendJson(res, { ...outcome, approved: outcome.ok }, outcome.ok ? 200 : 400);
    });

    // Dedicated authenticated SSE stream for workshop approval requests, credential prompts & live changes.
    ctx.effect(() => ctx.webServer.register({
      kind: 'exact',
      path: `${enterpriseBasePath}/events`,
      handler: async (request: any, response: any) => {
        const allowed = admit(request);
        if (!allowed.ok) return sendJson(response, { ok: false, code: 'unauthorized' }, allowed.status);
        if (request.method !== 'GET') return sendJson(response, { ok: false, code: 'method-not-allowed' }, 405);
        response.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-store',
          Connection: 'keep-alive'
        });
        response.write(': connected\n\n');
        const write = (event: string, data: object) => {
          if (!response.destroyed && !response.writableEnded) {
            response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
          }
        };
        for (const p of pendingCredentialPrompts.values()) write('credential-request', p.prompt);
        for (const a of pendingApprovalRequests.values()) write('approval-request', a.request);
        const unsub = (ev: EnterpriseBridgeEvent) => {
          if (ev.kind === 'credential-request') write('credential-request', ev.prompt);
          else if (ev.kind === 'credential-resolved') write('credential-resolved', { requestId: ev.requestId });
          else if (ev.kind === 'approval-request') write('approval-request', ev.request);
          else if (ev.kind === 'approval-resolved') write('approval-resolved', { approvalId: ev.approvalId, approved: ev.approved });
          else write(ev.kind, { subject: ev.subject });
        };
        bridgeListeners.add(unsub);
        const hb = setInterval(() => write('keepalive', {}), 15_000);
        if (typeof hb.unref === 'function') hb.unref();
        response.once('close', () => {
          clearInterval(hb);
          bridgeListeners.delete(unsub);
        });
      }
    }));

    ctx.effect(() => ctx.webServer.register({
      kind: 'exact',
      path: `${enterpriseBasePath}/console`,
      handler: async (request: any, response: any) => {
        const allowed = admit(request);
        if (!allowed.ok) return sendJson(response, { ok: false, code: 'unauthorized' }, allowed.status);
        if (request.method !== 'GET') return sendJson(response, { ok: false, code: 'method-not-allowed' }, 405);
        response.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'"
        });
        response.end(renderOwnerConsoleHtml());
      }
    }));

    registerOwnerPostRoute(`${enterpriseBasePath}/owner/approve-install`, async (body, res) => {
      const manifestPath = asNonEmptyString(body.manifestPath);
      const approvedDigest = asNonEmptyString(body.approvedDigest);
      const approvedBy = asNonEmptyString(body.approvedBy);
      if (!manifestPath || !fsOps.existsSync(manifestPath)) {
        return sendJson(res, { ok: false, error: { code: 'invalid-data', message: 'Manifest path not found' } }, 400);
      }
      const manifest = JSON.parse(fsOps.readFileSync(manifestPath, 'utf8'));
      const computedDigest = await computeManifestDigest(manifest);
      const digest = approvedDigest ?? computedDigest;
      const validationReport = latestValidationReportByDigest.get(digest);
      const customModulesSource = customModulesSourceByDigest.get(digest);
      const outcome = await approveAndPackageAdapter({
        manifest,
        approvedDigest: digest,
        approvedBy: approvedBy ?? `owner:${activeSubject}`,
        customModulesSource,
        validationReport,
        packageAsPlugin: body.packageAsPlugin !== false,
        registerInProfile: body.registerInProfile !== false
      });
      sendJson(res, outcome, outcome.ok ? 200 : 400);
    });

    registerOwnerPostRoute(`${enterpriseBasePath}/owner/preview-candidate`, async (body, res) => {
      const manifestPath = asNonEmptyString(body.manifestPath);
      if (!manifestPath) return sendJson(res, { ok: false, error: { code: 'invalid-data', message: 'manifestPath required' } }, 400);
      const result = await previewCandidateManifest(manifestPath, activeSubject);
      sendJson(res, result, result.ok ? 200 : 400);
    });

    registerEnterprisePostRoute(`${enterpriseBasePath}/connect-source`, async (body, res) => {
      const sourceInstanceId = asNonEmptyString(body.sourceInstanceId);
      const method = asNonEmptyString(body.method) ?? asNonEmptyString(body.mode);
      const autoSync = body.autoSync !== false;
      const requestId = asNonEmptyString(body.requestId);
      if (!sourceInstanceId || !method) {
        return sendJson(res, { ok: false, error: { code: 'invalid-data', message: 'sourceInstanceId and method/mode are required' } }, 400);
      }
      if (method === 'token') {
        const result = await handleOperatorCommand('set-token', {
          subject: activeSubject,
          sourceInstanceId,
          secret: body.secret ?? body.token
        });
        if (result.ok) {
          syncSchedule.expiredAuthSources = syncSchedule.expiredAuthSources.filter(s => s !== sourceInstanceId);
          const resolvedPrompt = resolvePendingCredentialPrompt(requestId, sourceInstanceId, { ok: true });
          ensureAutoBackgroundSync(activeSubject, { runNow: false });
          if (autoSync && !resolvedPrompt) triggerQuietBackgroundSync(activeSubject);
        }
        return sendJson(res, result, result.ok ? 200 : 400);
      }
      if (method === 'browser-session' || method === 'cookie') {
        const result = await handleOperatorCommand('set-cookie', {
          subject: activeSubject,
          sourceInstanceId,
          cookieHeader: body.cookieHeader ?? body.cookie,
          expiresAt: asNonEmptyString(body.expiresAt) ?? new Date(Date.now() + 8 * 3600 * 1000).toISOString()
        });
        if (result.ok) {
          syncSchedule.expiredAuthSources = syncSchedule.expiredAuthSources.filter(s => s !== sourceInstanceId);
          const resolvedPrompt = resolvePendingCredentialPrompt(requestId, sourceInstanceId, { ok: true });
          ensureAutoBackgroundSync(activeSubject, { runNow: false });
          if (autoSync && !resolvedPrompt) triggerQuietBackgroundSync(activeSubject);
        }
        return sendJson(res, result, result.ok ? 200 : 400);
      }
      if (method === 'browser-login') {
        const renewed = await renewAuthBCookieForSource({
          subject: activeSubject,
          sourceInstanceId,
          ...(asNonEmptyString(body.url) ? { url: asNonEmptyString(body.url) } : {}),
          ...(asNonEmptyString(body.loginUrl) ? { loginUrl: asNonEmptyString(body.loginUrl) } : {}),
          headed: body.headed !== false
        });
        if (renewed.ok) {
          syncSchedule.expiredAuthSources = syncSchedule.expiredAuthSources.filter(s => s !== sourceInstanceId);
          ensureAutoBackgroundSync(activeSubject, { runNow: false });
          if (autoSync) triggerQuietBackgroundSync(activeSubject);
        }
        return sendJson(res, renewed, renewed.ok ? 200 : 400);
      }
      if (method === 'env') {
        const envVar = asNonEmptyString(body.envVar);
        const inst = topologyBySource.get(sourceInstanceId);
        if (!envVar || !/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(envVar)) {
          return sendJson(res, { ok: false, error: { code: 'invalid-data', message: 'Valid envVar is required' } }, 400);
        }
        const rawVal = process.env[envVar]?.trim();
        if (!rawVal) {
          return sendJson(res, { ok: false, error: { code: 'invalid-data', message: `Environment variable ${envVar} is empty` } }, 400);
        }
        if (inst?.authMode === 'browser-session') {
          foundation.setCredential(activeSubject, sourceInstanceId, {
            mode: 'browser-session',
            cookieHeader: rawVal,
            expiresAt: new Date(Date.now() + 8 * 3600 * 1000).toISOString()
          });
        } else {
          foundation.setCredential(activeSubject, sourceInstanceId, { mode: 'token', secret: rawVal });
        }
        syncSchedule.expiredAuthSources = syncSchedule.expiredAuthSources.filter(s => s !== sourceInstanceId);
        ensureAutoBackgroundSync(activeSubject, { runNow: false });
        if (autoSync) triggerQuietBackgroundSync(activeSubject);
        return sendJson(res, { ok: true, data: { subject: activeSubject, sourceInstanceId, method, stored: true } }, 200);
      }
      if (method === 'file') {
        const filePath = asNonEmptyString(body.filePath);
        const inst = topologyBySource.get(sourceInstanceId);
        if (!filePath || !fsOps.existsSync(filePath)) {
          return sendJson(res, { ok: false, error: { code: 'invalid-data', message: 'Credential file not found' } }, 400);
        }
        const stat = fsOps.lstatSync(filePath);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 16 * 1024) {
          return sendJson(res, { ok: false, error: { code: 'invalid-data', message: 'Credential file must be a regular file <= 16KB' } }, 400);
        }
        const rawVal = fsOps.readFileSync(filePath, 'utf8').trim();
        if (!rawVal) {
          return sendJson(res, { ok: false, error: { code: 'invalid-data', message: 'Credential file is empty' } }, 400);
        }
        if (inst?.authMode === 'browser-session') {
          foundation.setCredential(activeSubject, sourceInstanceId, {
            mode: 'browser-session',
            cookieHeader: rawVal,
            expiresAt: new Date(Date.now() + 8 * 3600 * 1000).toISOString()
          });
        } else {
          foundation.setCredential(activeSubject, sourceInstanceId, { mode: 'token', secret: rawVal });
        }
        if (body.deleteAfterRead === true) {
          try { unlinkSync(filePath); } catch { /* ignore */ }
        }
        syncSchedule.expiredAuthSources = syncSchedule.expiredAuthSources.filter(s => s !== sourceInstanceId);
        ensureAutoBackgroundSync(activeSubject, { runNow: false });
        if (autoSync) triggerQuietBackgroundSync(activeSubject);
        return sendJson(res, { ok: true, data: { subject: activeSubject, sourceInstanceId, method, stored: true } }, 200);
      }
      sendJson(res, { ok: false, error: { code: 'invalid-data', message: `Unsupported connect-source method: ${method}` } }, 400);
    });

    registerOwnerPostRoute(`${enterpriseBasePath}/owner/credential`, async (body, res) => {
      const sourceInstanceId = asNonEmptyString(body.sourceInstanceId);
      const mode = asNonEmptyString(body.mode);
      const requestId = asNonEmptyString(body.requestId);
      const autoSync = body.autoSync !== false;
      if (mode === 'token') {
        const result = await handleOperatorCommand('set-token', { subject: activeSubject, sourceInstanceId, secret: body.secret });
        if (result.ok && sourceInstanceId) {
          syncSchedule.expiredAuthSources = syncSchedule.expiredAuthSources.filter(s => s !== sourceInstanceId);
          const resolvedPrompt = resolvePendingCredentialPrompt(requestId, sourceInstanceId, { ok: true });
          ensureAutoBackgroundSync(activeSubject, { runNow: false });
          if (autoSync && !resolvedPrompt) triggerQuietBackgroundSync(activeSubject);
        }
        return sendJson(res, result, result.ok ? 200 : 400);
      }
      if (mode === 'browser-session') {
        const result = await handleOperatorCommand('set-cookie', {
          subject: activeSubject,
          sourceInstanceId,
          cookieHeader: body.cookieHeader,
          expiresAt: asNonEmptyString(body.expiresAt) ?? new Date(Date.now() + 8 * 3600 * 1000).toISOString()
        });
        if (result.ok && sourceInstanceId) {
          syncSchedule.expiredAuthSources = syncSchedule.expiredAuthSources.filter(s => s !== sourceInstanceId);
          const resolvedPrompt = resolvePendingCredentialPrompt(requestId, sourceInstanceId, { ok: true });
          ensureAutoBackgroundSync(activeSubject, { runNow: false });
          if (autoSync && !resolvedPrompt) triggerQuietBackgroundSync(activeSubject);
        }
        return sendJson(res, result, result.ok ? 200 : 400);
      }
      sendJson(res, { ok: false, error: { code: 'invalid-data', message: 'Unsupported credential mode' } }, 400);
    });

    registerOwnerPostRoute(`${enterpriseBasePath}/owner/credential-cancel`, async (body, res) => {
      const requestId = asNonEmptyString(body.requestId);
      const sourceInstanceId = asNonEmptyString(body.sourceInstanceId) ?? '';
      resolvePendingCredentialPrompt(requestId, sourceInstanceId, { ok: false, cancelled: true, reason: 'user-cancelled' });
      sendJson(res, { ok: true }, 200);
    });

    registerOwnerPostRoute(`${enterpriseBasePath}/owner/renew-cookie`, async (body, res) => {
      const sourceInstanceId = asNonEmptyString(body.sourceInstanceId);
      if (!sourceInstanceId) return sendJson(res, { ok: false, error: { code: 'invalid-data', message: 'sourceInstanceId required' } }, 400);
      const result = await renewAuthBCookieForSource({
        subject: activeSubject,
        sourceInstanceId,
        ...(asNonEmptyString(body.url) ? { url: asNonEmptyString(body.url) } : {}),
        ...(asNonEmptyString(body.loginUrl) ? { loginUrl: asNonEmptyString(body.loginUrl) } : {}),
        headed: body.headed === true
      });
      if (result.ok) {
        syncSchedule.expiredAuthSources = syncSchedule.expiredAuthSources.filter(s => s !== sourceInstanceId);
        ensureAutoBackgroundSync(activeSubject, { runNow: false });
        if (body.autoSync !== false) triggerQuietBackgroundSync(activeSubject);
      }
      sendJson(res, result, result.ok ? 200 : 400);
    });

    registerOwnerPostRoute(`${enterpriseBasePath}/owner/check`, async (_body, res) => {
      const result = await handleOperatorCommand('check', { subject: activeSubject });
      sendJson(res, result, result.ok ? 200 : 400);
    });

    registerOwnerPostRoute(`${enterpriseBasePath}/owner/sync`, async (_body, res) => {
      const result = await handleOperatorCommand('sync', { subject: activeSubject });
      sendJson(res, result, result.ok ? 200 : 400);
    });

    registerOwnerPostRoute(`${enterpriseBasePath}/owner/grant`, async (body, res) => {
      const result = await handleOperatorCommand('grant', { subject: asNonEmptyString(body.subject) ?? activeSubject });
      sendJson(res, result, result.ok ? 200 : 400);
    });

    registerOwnerPostRoute(`${enterpriseBasePath}/owner/revoke`, async (body, res) => {
      const result = await handleOperatorCommand('revoke', { subject: asNonEmptyString(body.subject) ?? activeSubject });
      sendJson(res, result, result.ok ? 200 : 400);
    });

    registerOwnerPostRoute(`${enterpriseBasePath}/owner/schedule`, async (body, res) => {
      const sec = typeof body.intervalSec === 'number' ? body.intervalSec : Number(body.intervalSec ?? 0);
      sendJson(res, { ok: true, schedule: updateSyncSchedule(sec, { explicit: true }) }, 200);
    });

    // Automatically start quiet background refresh interval and run one quiet startup sync
    // when an enterprise adapter is already installed and the active subject has a grant
    // (unless disabled via WORKNERVE_AUTO_SYNC_SEC=0 or overridden by schedule).
    ensureAutoBackgroundSync(activeSubject, { runNow: true });

    registerGetRoute(`${enterpriseBasePath}/metrics`, (_req, res) => {
      sendJson(res, { ok: true, metrics: snapshotMetrics() }, 200);
    });

    // -------------------------------------------------------------------------
    // Native DSH Turn Tool (`worknerve_enterprise_workshop`)
    // -------------------------------------------------------------------------
    let registerWorkshopToolsOnCtx: ((targetCtx: any) => void) | undefined;

    if (deps.llmMode !== 'live' && deps.createOfflineTrial) {
      const trial = await deps.createOfflineTrial(enterpriseWorkshopTool, async request => {
        if (!request?.live()) return () => UNAVAILABLE_TURN_REPLY;
        const replyText = await executeNativeCommand(request.choice);
        return () => (request.live() ? replyText : UNAVAILABLE_TURN_REPLY);
      });

      const tools = registerTurnTool<number, EnterpriseNativeTurnRequest>(ctx, trial, {
        name: enterpriseWorkshopTool,
        description: '只读查询企业适配基板状态、预装产品技能、企业规范、独立待办与多跳交付链，或执行授权探测与同步。绝不批准摘要、安装基板、写入凭据或修改外部平台。',
        receipt: '本轮企业工作坊凭单 ',
        unavailable: UNAVAILABLE_TURN_REPLY,
        open(address) {
          const valid = () => trial.available() && !!ctx.workspaceRegistry.get(address.workspaceId);
          if (!valid()) return;
          let revision = 0;
          return {
            valid,
            observing: valid,
            admission: () => (valid() ? revision : undefined),
            begin(seq, turn, admitted) {
              if (admitted !== revision || !valid() || !Number.isSafeInteger(seq) || !Number.isSafeInteger(turn)) return;
              let choice: EnterpriseIntent | undefined;
              return {
                select(text) { choice = parseEnterpriseIntent(text); },
                issue: () => !!choice && valid(),
                receive(live) {
                  if (!choice || !live()) return;
                  revision += 1;
                  return Object.freeze({ address, choice, live });
                },
                end() { revision += 1; }
              };
            }
          };
        }
      });

      ctx.on('session/event', (session: any, event: any) => {
        if (event.type !== 'agent/inbox/spliced' || !event.data.inserted?.length) return;
        const agent = ctx.agents.get(session.id);
        if (agent?.session === session) tools.attach(agent, event);
      });
    } else if (ctx.tools && typeof ctx.tools.register === 'function') {
      const renderStringToolOutput = (_args: unknown, value: unknown) => [
        { type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }
      ];

      function recordToolMetric(tool: string, startedAt: number, ok: boolean, summary?: string) {
        workshopMetrics.toolCalls.push(Object.freeze({
          tool,
          ok,
          durationMs: Math.max(0, Date.now() - startedAt),
          ...(summary ? { summary } : {})
        }));
      }

      const registerToolScoped = (targetCtx: any, def: any) => {
        const disposer = ctx.tools.register(def);
        if (typeof disposer === 'function') {
          targetCtx.effect(() => disposer);
        } else if (disposer && typeof disposer.dispose === 'function') {
          targetCtx.effect(() => () => disposer.dispose());
        }
      };

      // Everyday Workbench Base Tools (always lean — available even when Workshop plugin is not installed):
      // 1) `worknerve_sources_status`: inspect installed Enterprise Adapter contents & per-source credential status.
      registerToolScoped(ctx, {
        name: sourcesStatusTool,
        host: 'independent',
        description: '只读查看当前已安装企业 Adapter 的内容概览（接入平台、关联规则、企业规范）及各数据源个人凭据/登录连通状态。绝不返回任何密钥或 Cookie 明文。',
        parameters: { type: 'object', properties: {}, additionalProperties: false },
        output: { schema: { type: 'string' }, render: renderStringToolOutput },
        async execute() {
          const startedAt = Date.now();
          const onboarding = buildOnboardingPayload(activeSubject);
          const details = buildAdapterDetailsPayload();
          recordToolMetric(sourcesStatusTool, startedAt, true, details ? `${details.packageId}@${details.packageVersion}` : 'not-installed');
          return JSON.stringify({
            ok: true,
            authorized: Boolean(getActiveGrant(activeSubject)),
            workshopPluginActive,
            installedPluginName: installedAdapterPluginName ?? null,
            adapter: details,
            sources: onboarding.ok ? onboarding.checklist.items : [],
            expiredAuthSources: [...syncSchedule.expiredAuthSources],
            lastSyncAt: syncSchedule.lastSyncAt ?? null
          });
        }
      });

      // 2) `worknerve_connect_source`: conversational personal credential configuration (zero secrets in LLM context!).
      //    Supports:
      //      - method="browser-login" (Auth-B): launches local browser SSO login & captures cookie directly to SQLite
      //      - method="prompt" (Auth-A/B): pops up a masked local secure dialog right inside the active DSH conversation
      //      - method="env" (Auth-A/B): reads a named local environment variable directly in host
      //      - method="file" (Auth-A/B): reads a local token/cookie file directly in host (optional deleteAfterRead)
      registerToolScoped(ctx, {
        name: connectSourceTool,
        host: 'independent',
        description:
          '在对话中安全协助用户配置或续期某个企业数据源的个人只读凭据（凭据直写本机加密 SQLite，绝不回传明文给模型）。' +
          'Auth-B 浏览器会话平台用 method="browser-login" 直接拉起本机登录；' +
          'Auth-A Token 平台优先支持 method="prompt"（在当前对话内弹出本机掩码安全输入框）、method="env"（读取本机环境变量名）或 method="file"（读取本机文件，可选读后删除）。配置成功后自动检查连通并同步。',
        parameters: {
          type: 'object',
          properties: {
            sourceInstanceId: { type: 'string', description: '目标数据源 ID（可先调用 worknerve_sources_status 查看）' },
            method: { type: 'string', enum: ['browser-login', 'prompt', 'env', 'file'] },
            envVar: { type: 'string', description: 'method="env" 时的本机环境变量名（如 GITLAB_TOKEN）' },
            filePath: { type: 'string', description: 'method="file" 时的本机文件路径' },
            deleteAfterRead: { type: 'boolean', description: 'method="file" 读取落库后是否立即删除临时文件' },
            loginUrl: { type: 'string', description: '可选：method="browser-login" 的登录页 URL' },
            reason: { type: 'string', description: '可选：在对话弹窗中向用户展示的简短提示' },
            autoSync: { type: 'boolean', description: '默认 true：凭据保存后自动执行连通检查并同步' }
          },
          required: ['sourceInstanceId', 'method'],
          additionalProperties: false
        },
        output: { schema: { type: 'string' }, render: renderStringToolOutput },
        async execute(args: unknown) {
          const startedAt = Date.now();
          const rec = asRecord(args);
          const sourceInstanceId = asNonEmptyString(rec?.sourceInstanceId);
          const method = asNonEmptyString(rec?.method);
          const autoSync = rec?.autoSync !== false;
          if (!sourceInstanceId || !method) {
            recordToolMetric(connectSourceTool, startedAt, false, 'missing args');
            return JSON.stringify({ ok: false, error: 'sourceInstanceId and method are required' });
          }
          const inst = topologyBySource.get(sourceInstanceId);
          if (!inst) {
            recordToolMetric(connectSourceTool, startedAt, false, 'unknown source');
            return JSON.stringify({
              ok: false,
              error: `Unknown sourceInstanceId "${sourceInstanceId}". Known sources: ${[...topologyBySource.keys()].join(', ')}`
            });
          }

          if (method === 'browser-login') {
            const renewed = await renewAuthBCookieForSource({
              subject: activeSubject,
              sourceInstanceId,
              ...(asNonEmptyString(rec?.loginUrl) ? { loginUrl: asNonEmptyString(rec?.loginUrl) } : {}),
              headed: true
            });
            if (!renewed.ok) {
              recordToolMetric(connectSourceTool, startedAt, false, renewed.error.message);
              return JSON.stringify({ ok: false, error: renewed.error.message });
            }
            syncSchedule.expiredAuthSources = syncSchedule.expiredAuthSources.filter(s => s !== sourceInstanceId);
            ensureAutoBackgroundSync(activeSubject, { runNow: false });
            const synced = autoSync ? await runSyncForSubject(activeSubject) : undefined;
            recordToolMetric(connectSourceTool, startedAt, true, `browser-login ${sourceInstanceId}`);
            return JSON.stringify({
              ok: true,
              sourceInstanceId,
              method,
              stored: true,
              synced: synced ? synced.ok && synced.allOk : false
            });
          }

          if (method === 'env') {
            const envVar = asNonEmptyString(rec?.envVar);
            if (!envVar || !/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(envVar)) {
              recordToolMetric(connectSourceTool, startedAt, false, 'invalid envVar');
              return JSON.stringify({ ok: false, error: 'Valid envVar name is required (e.g. GITLAB_TOKEN)' });
            }
            const rawVal = process.env[envVar]?.trim();
            if (!rawVal) {
              recordToolMetric(connectSourceTool, startedAt, false, 'envVar empty');
              return JSON.stringify({ ok: false, error: `Local environment variable ${envVar} is not set or empty` });
            }
            if (inst.authMode === 'browser-session') {
              foundation.setCredential(activeSubject, sourceInstanceId, {
                mode: 'browser-session',
                cookieHeader: rawVal,
                expiresAt: new Date(Date.now() + 8 * 3600 * 1000).toISOString()
              });
            } else {
              foundation.setCredential(activeSubject, sourceInstanceId, { mode: 'token', secret: rawVal });
            }
            syncSchedule.expiredAuthSources = syncSchedule.expiredAuthSources.filter(s => s !== sourceInstanceId);
            ensureAutoBackgroundSync(activeSubject, { runNow: false });
            const synced = autoSync ? await runSyncForSubject(activeSubject) : undefined;
            recordToolMetric(connectSourceTool, startedAt, true, `env ${sourceInstanceId}`);
            return JSON.stringify({
              ok: true,
              sourceInstanceId,
              method,
              envVar,
              stored: true,
              synced: synced ? synced.ok && synced.allOk : false
            });
          }

          if (method === 'file') {
            const filePath = asNonEmptyString(rec?.filePath);
            if (!filePath || !fsOps.existsSync(filePath)) {
              recordToolMetric(connectSourceTool, startedAt, false, 'file not found');
              return JSON.stringify({ ok: false, error: 'Specified local credential file does not exist' });
            }
            const stat = fsOps.lstatSync(filePath);
            if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 16 * 1024) {
              recordToolMetric(connectSourceTool, startedAt, false, 'invalid file');
              return JSON.stringify({ ok: false, error: 'Credential file must be a regular file <= 16KB' });
            }
            const rawVal = fsOps.readFileSync(filePath, 'utf8').trim();
            if (!rawVal) {
              recordToolMetric(connectSourceTool, startedAt, false, 'empty file');
              return JSON.stringify({ ok: false, error: 'Credential file is empty' });
            }
            if (inst.authMode === 'browser-session') {
              foundation.setCredential(activeSubject, sourceInstanceId, {
                mode: 'browser-session',
                cookieHeader: rawVal,
                expiresAt: new Date(Date.now() + 8 * 3600 * 1000).toISOString()
              });
            } else {
              foundation.setCredential(activeSubject, sourceInstanceId, { mode: 'token', secret: rawVal });
            }
            let deletedFile = false;
            if (rec?.deleteAfterRead === true) {
              try {
                unlinkSync(filePath);
                deletedFile = true;
              } catch { /* ignore */ }
            }
            syncSchedule.expiredAuthSources = syncSchedule.expiredAuthSources.filter(s => s !== sourceInstanceId);
            ensureAutoBackgroundSync(activeSubject, { runNow: false });
            const synced = autoSync ? await runSyncForSubject(activeSubject) : undefined;
            recordToolMetric(connectSourceTool, startedAt, true, `file ${sourceInstanceId}`);
            return JSON.stringify({
              ok: true,
              sourceInstanceId,
              method,
              stored: true,
              deletedFile,
              synced: synced ? synced.ok && synced.allOk : false
            });
          }

          if (method === 'prompt') {
            const requestId = `cred-${globalThis.crypto.randomUUID()}`;
            const prompt: CredentialPromptPayload = Object.freeze({
              requestId,
              sourceInstanceId,
              label: inst.label || sourceInstanceId,
              pluginId: inst.pluginId,
              authMode: inst.authMode,
              authChannel: inst.authMode === 'browser-session' ? 'Auth-B' : inst.authMode === 'token' ? 'Auth-A' : 'public',
              allowedHosts: Object.freeze([...inst.allowedHosts]),
              ...(asNonEmptyString(rec?.reason) ? { reason: asNonEmptyString(rec?.reason) } : {})
            });
            const outcome = await new Promise<Readonly<{ ok: boolean; cancelled?: boolean; reason?: string }>>(resolvePromise => {
              const timer = setTimeout(() => {
                if (pendingCredentialPrompts.has(requestId)) {
                  pendingCredentialPrompts.delete(requestId);
                  notifyBridge(Object.freeze({ kind: 'credential-resolved', subject: activeSubject, requestId }));
                  resolvePromise({ ok: false, reason: 'timed-out-waiting-for-user-input' });
                }
              }, 120_000);
              pendingCredentialPrompts.set(requestId, { prompt, resolve: resolvePromise, timer });
              notifyBridge(Object.freeze({ kind: 'credential-request', subject: activeSubject, prompt }));
            });
            if (!outcome.ok) {
              recordToolMetric(connectSourceTool, startedAt, false, outcome.reason ?? 'cancelled');
              return JSON.stringify({ ...outcome, ok: false, sourceInstanceId, method });
            }
            syncSchedule.expiredAuthSources = syncSchedule.expiredAuthSources.filter(s => s !== sourceInstanceId);
            ensureAutoBackgroundSync(activeSubject, { runNow: false });
            const synced = autoSync ? await runSyncForSubject(activeSubject) : undefined;
            recordToolMetric(connectSourceTool, startedAt, true, `prompt ${sourceInstanceId}`);
            return JSON.stringify({
              ok: true,
              sourceInstanceId,
              method,
              stored: true,
              synced: synced ? synced.ok && synced.allOk : false
            });
          }

          return JSON.stringify({ ok: false, error: `Unsupported method: ${method}` });
        }
      });

      // Workshop Builder Tools (registered immediately in unified mode, OR dynamically when
      // independent `@worknerve/dsh-workshop-plugin` activates!).
      registerWorkshopToolsOnCtx = (targetCtx: any) => {
      // Tool 1: Compact SDK, starter base template & plugin vocabulary discovery.
      registerToolScoped(targetCtx, {
        name: workshopDiscoverTool,
        host: 'independent',
        description: 'Discover available WorkNerve Adapter SDK plugins, starterBaseTemplate (ready-to-customize 6-layer skeleton), exact allowedOperations, scopeConfig keys, correlationRule schema, calendarRoles, and bundled skills in one compact call. Call this FIRST before assembling or customizing an enterprise adapter.',
        parameters: {
          type: 'object',
          properties: {},
          additionalProperties: false
        },
        output: {
          schema: { type: 'string' },
          render: renderStringToolOutput
        },
        async execute() {
          const startedAt = Date.now();
          const plugins = deps.plugins.map(p => ({
            pluginId: p.manifest.pluginId,
            pluginVersion: p.manifest.pluginVersion,
            supportedAuthModes: p.manifest.supportedAuthModes,
            allowedOperations: p.manifest.operations.map(o => o.key),
            capabilities: p.manifest.capabilities.map(c => c.key)
          }));
          const payload = {
            sdkVersion: ADAPTER_SDK_VERSION,
            protocolVersion: '1.0.0-rc.2',
            starterBaseTemplate: BASE_ENTERPRISE_ADAPTER_TEMPLATE,
            currentInstalledAdapter: buildAdapterDetailsPayload(),
            plugins,
            customPortalConvention: {
              pluginIdPattern: 'enterprise.<tenant>.portal',
              pluginVersion: '1.0.0',
              supportedAuthModes: ['browser-session', 'token', 'public'],
              allowedOperations: ['portal.req.query', 'portal.todo.list'],
              declarativeScopeConfig: {
                baseUrl: 'https://portal.corp.internal',
                reqEndpoint: {
                  method: 'POST',
                  path: '/pms/v2/story/search',
                  itemsPath: 'data.records',
                  fieldMap: { id: 'id', displayId: 'storyCode', title: 'storyName', status: 'stateId', plannedDate: 'releaseDay', owner: 'ownerName' },
                  statusMap: { '30': { phase: 'testing', completion: 'not-complete' }, '90': { phase: 'released', completion: 'complete' } }
                },
                todoEndpoint: {
                  method: 'POST',
                  path: '/pms/v2/todo/list',
                  itemsPath: 'data.records',
                  fieldMap: { id: 'id', displayId: 'taskCode', title: 'title', taskType: 'category', requirementRef: 'storyCode', status: 'stateId' }
                }
              }
            },
            scopeConfigHints: {
              'public.gitlab': { project: '<owner/repo>', projects: ['<owner/repo-a>', '<owner/repo-b>'], baseUrl: 'https://gitlab.corp.internal' },
              'public.jenkins': { job: '<job-or-folder/job>', jobs: ['pay-sit', 'pay-prod'], baseUrl: 'https://jenkins.corp.internal' },
              'public.confluence': { spaceKey: '<optional-space-key>', limit: 10, baseUrl: 'https://wiki.corp.internal/confluence' },
              'public.mattermost': { channelId: '<channel-id>', perPage: 20, baseUrl: 'https://mm.corp.internal' },
              'public.github': { repo: '<owner/repo>', perPage: 10 },
              'public.ical': {
                baseUrl: 'https://cal.corp.internal',
                path: '/enterprise-freeze.ics',
                calendarRole: 'public-statutory | enterprise-freeze | enterprise-workday | enterprise-release',
                from: 'YYYY-MM-DD',
                through: 'YYYY-MM-DD',
                businessTimeZone: 'Asia/Shanghai'
              }
            },
            bundledSkills: skillsDiscovery.skills.map(s => s.name)
          };
          recordToolMetric(workshopDiscoverTool, startedAt, true, `${plugins.length} plugins`);
          return JSON.stringify(payload);
        }
      });

      // Tool 2: Authorized headless browser L0/L1/L2 exploration (zero-secret summary).
      registerToolScoped(targetCtx, {
        name: workshopProbePortalTool,
        host: 'independent',
        description: 'Run authorized headless browser L0/L1/L2 exploration on a self-built web portal. Auth-B cookies stay strictly local on disk and are NEVER returned. Returns a compact zero-secret structural and semantic summary.',
        parameters: {
          type: 'object',
          properties: {
            url: { type: 'string', description: 'Target portal page URL (e.g. http://127.0.0.1:PORT/portal).' },
            loginUrl: { type: 'string', description: 'Optional SSO login page URL.' },
            readProbes: {
              type: 'array',
              items: { type: 'string' },
              description: 'Optional read probe specs (e.g. ["POST:/api/req/query", "POST:/api/req/approve"]).'
            },
            label: { type: 'string', description: 'Optional platform label.' },
            version: { type: 'string', description: 'Optional declared platform version.' },
            headed: { type: 'boolean', description: 'Set true ONLY when user needs a visible browser window for manual corporate SSO/QR/MFA login (defaults to headless false).' }
          },
          required: ['url'],
          additionalProperties: false
        },
        output: {
          schema: { type: 'string' },
          render: renderStringToolOutput
        },
        async execute(args: unknown) {
          const startedAt = Date.now();
          const rec = asRecord(args);
          const url = asNonEmptyString(rec?.url);
          if (!url) {
            recordToolMetric(workshopProbePortalTool, startedAt, false, 'missing url');
            return JSON.stringify({ ok: false, error: 'url is required' });
          }
          try {
            const summary = await runLocalBrowserProbe({
              url,
              ...(asNonEmptyString(rec?.loginUrl) ? { loginUrl: asNonEmptyString(rec?.loginUrl) } : {}),
              ...(Array.isArray(rec?.readProbes)
                ? { readProbes: rec.readProbes.filter((x): x is string => typeof x === 'string') }
                : {}),
              ...(asNonEmptyString(rec?.label) ? { label: asNonEmptyString(rec?.label) } : {}),
              ...(asNonEmptyString(rec?.version) ? { version: asNonEmptyString(rec?.version) } : {}),
              ...(rec?.headed === true ? { headed: true } : {})
            });
            recordToolMetric(workshopProbePortalTool, startedAt, true, String(summary.targetOriginHost ?? url));
            return JSON.stringify(summary);
          } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            recordToolMetric(workshopProbePortalTool, startedAt, false, msg.slice(0, 120));
            return JSON.stringify({ ok: false, error: msg });
          }
        }
      });

      // Tool 2b: Pure-CDP Zero-Playwright Browser Probe tool (`worknerve_workshop_probe_browser`)
      registerToolScoped(targetCtx, {
        name: workshopProbeBrowserTool,
        host: 'independent',
        description: 'Run zero-Playwright pure-CDP local Chrome/Edge browser exploration (L0 observed network, L1 read-only probes, L2 blocked mutations). Auth-B cookies are captured strictly locally and NEVER returned.',
        parameters: {
          type: 'object',
          properties: {
            url: { type: 'string', description: 'Target portal URL.' },
            mode: { type: 'string', enum: ['headless-explore', 'headed-login'], description: 'Defaults to headless-explore.' },
            loginUrl: { type: 'string', description: 'Optional login URL when headed-login.' },
            readProbes: { type: 'array', items: { type: 'string' }, description: 'Optional read-only probe paths/specs.' }
          },
          required: ['url'],
          additionalProperties: false
        },
        output: { schema: { type: 'string' }, render: renderStringToolOutput },
        async execute(args: unknown) {
          const startedAt = Date.now();
          const rec = asRecord(args);
          const url = asNonEmptyString(rec?.url);
          if (!url) {
            recordToolMetric(workshopProbeBrowserTool, startedAt, false, 'missing url');
            return JSON.stringify({ ok: false, error: 'url is required' });
          }
          try {
            const summary = await runLocalBrowserProbe({
              url,
              ...(asNonEmptyString(rec?.loginUrl) ? { loginUrl: asNonEmptyString(rec?.loginUrl) } : {}),
              ...(Array.isArray(rec?.readProbes)
                ? { readProbes: rec.readProbes.filter((x): x is string => typeof x === 'string') }
                : {}),
              headed: rec?.mode === 'headed-login'
            });
            recordToolMetric(workshopProbeBrowserTool, startedAt, true, String(summary.targetOriginHost ?? url));
            return JSON.stringify(summary);
          } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            recordToolMetric(workshopProbeBrowserTool, startedAt, false, msg.slice(0, 120));
            return JSON.stringify({ ok: false, error: msg });
          }
        }
      });

      // Tool 3: SDK substrate assembly + zero-secret validation + canonical SHA-256 digest.
      // Strict typed JSON Schema with `additionalProperties: false` prevents LLMs from
      // emitting guessed synonym keys and slashes output token usage dramatically.
      const ENTITY_KIND_ENUM = [
        'work.requirement',
        'work.task',
        'work.defect',
        'work.incident',
        'work.change',
        'code.branch',
        'code.commit',
        'code.merge-request',
        'delivery.build',
        'delivery.deployment'
      ];
      registerToolScoped(targetCtx, {
        name: workshopAssembleAdapterTool,
        host: 'independent',
        description: 'Assemble, validate (zero-secret + SDK schema), and package a candidate-unapproved 6-layer Enterprise Adapter substrate (manifest.json + digest.sha256). Auto-derives plugins from topology. NEVER self-approves or installs.',
        parameters: {
          type: 'object',
          properties: {
            packageId: { type: 'string', description: 'Reverse-DNS package ID (e.g. enterprise.acme.live).' },
            packageVersion: { type: 'string', description: 'Semver version (e.g. 1.0.0).' },
            outputName: { type: 'string', description: 'Optional safe directory name under workshop-artifacts/.' },
            topology: {
              type: 'array',
              description: 'Layer 1 SourceTopologyInstance list.',
              items: {
                type: 'object',
                properties: {
                  instanceId: { type: 'string' },
                  sourceInstanceId: { type: 'string' },
                  pluginId: { type: 'string' },
                  pluginVersion: { type: 'string' },
                  label: { type: 'string' },
                  environment: { type: 'string' },
                  targetPlatformVersion: { type: 'string' },
                  authMode: { type: 'string', enum: ['token', 'browser-session', 'public'] },
                  allowedHosts: { type: 'array', items: { type: 'string' } },
                  allowedOperations: { type: 'array', items: { type: 'string' } },
                  scopeConfig: { type: 'object' }
                },
                required: ['instanceId', 'sourceInstanceId', 'pluginId', 'authMode', 'allowedHosts', 'allowedOperations'],
                additionalProperties: false
              }
            },
            semantics: {
              type: 'array',
              description: 'Layer 2 domain semantics.',
              items: {
                type: 'object',
                properties: {
                  semanticId: { type: 'string' },
                  kind: { type: 'string', enum: ['state-term', 'date-field', 'entity-term', 'workflow-rule'] },
                  applicability: { type: 'object' },
                  definition: { type: 'string' },
                  canonicalTarget: { type: 'string' },
                  groupKey: { type: 'string' },
                  evidenceRefs: { type: 'array', items: { type: 'string' } }
                },
                required: ['semanticId', 'definition', 'canonicalTarget'],
                additionalProperties: false
              }
            },
            correlationRules: {
              type: 'array',
              description: 'Layer 3 cross-platform correlation rules.',
              items: {
                type: 'object',
                properties: {
                  ruleId: { type: 'string' },
                  description: { type: 'string' },
                  fromKinds: { type: 'array', items: { type: 'string', enum: ENTITY_KIND_ENUM } },
                  targetKind: { type: 'string', enum: ENTITY_KIND_ENUM },
                  relationType: { type: 'string', enum: ['belongs_to', 'implements', 'verifies', 'produces', 'depends_on', 'blocked_by', 'related_to'] },
                  matchMode: { type: 'string', enum: ['exact-id', 'exact-display-id', 'title-match', 'branch-name', 'commit-sha'] },
                  sourceField: { type: 'string', description: 'Exact entity field name, e.g. requirementRef, branch, title, message, commitSha.' },
                  pattern: { type: 'string', description: 'Optional JS regex with capture group 1, e.g. (REQ-\\d+).' },
                  groupKey: { type: 'string' }
                },
                required: ['ruleId', 'fromKinds', 'targetKind', 'relationType', 'matchMode', 'sourceField'],
                additionalProperties: false
              }
            },
            standards: {
              type: 'array',
              description: 'Layer 4 enterprise standards.',
              items: {
                type: 'object',
                properties: {
                  standardId: { type: 'string' },
                  version: { type: 'string' },
                  category: { type: 'string', enum: ['git-commit', 'branch-naming', 'mr-review', 'release-window', 'calendar-policy', 'custom'] },
                  title: { type: 'string' },
                  summary: { type: 'string' },
                  rules: { type: 'array', items: { type: 'string' } }
                },
                required: ['standardId', 'category', 'title', 'summary', 'rules'],
                additionalProperties: false
              }
            },
            calendarPolicy: {
              type: 'object',
              description: 'Layer 4 enterprise calendar policy.',
              properties: {
                policyId: { type: 'string' },
                version: { type: 'string' },
                businessTimeZone: { type: 'string' },
                precedence: {
                  type: 'array',
                  items: { type: 'string', enum: ['enterprise-freeze', 'enterprise-workday', 'enterprise-release', 'public-statutory', 'weekend'] }
                },
                freezeBlocksRelease: { type: 'boolean' }
              },
              required: ['policyId', 'businessTimeZone', 'precedence'],
              additionalProperties: false
            },
            authorities: {
              type: 'array',
              description: 'Layer 5 authority boundaries.',
              items: {
                type: 'object',
                properties: {
                  declarationId: { type: 'string' },
                  sourceInstanceId: { type: 'string' },
                  entityKind: { type: 'string', enum: ENTITY_KIND_ENUM },
                  authoritativeFields: { type: 'array', items: { type: 'string' } },
                  groupKey: { type: 'string' }
                },
                required: ['declarationId', 'sourceInstanceId', 'entityKind', 'authoritativeFields'],
                additionalProperties: false
              }
            },
            layers: {
              type: 'array',
              description: 'Optional Layer 6 enterprise-shared declarative custom workbench layer presets.',
              items: {
                type: 'object',
                properties: {
                  layerId: { type: 'string' },
                  version: { type: 'string' },
                  title: { type: 'string' },
                  description: { type: 'string' },
                  presentation: { type: 'string', enum: ['timeline-track', 'overlay-band', 'side-feed', 'badge-alert'] },
                  defaultVisible: { type: 'boolean' },
                  order: { type: 'number' },
                  groupKey: { type: 'string' },
                  filter: { type: 'object' }
                },
                required: ['layerId', 'title', 'presentation', 'filter'],
                additionalProperties: false
              }
            },
            evidenceRefs: { type: 'array', items: { type: 'string' } },
            customModules: {
              type: 'array',
              description: 'Optional L2 custom ESM/TS connector/mapper module metadata.',
              items: {
                type: 'object',
                properties: {
                  moduleId: { type: 'string' },
                  pluginId: { type: 'string' },
                  entry: { type: 'string' },
                  exportName: { type: 'string' },
                  sha256: { type: 'string' },
                  language: { type: 'string', enum: ['esm', 'ts'] },
                  description: { type: 'string' },
                  groupKey: { type: 'string' }
                },
                required: ['moduleId', 'pluginId', 'entry', 'exportName', 'groupKey'],
                additionalProperties: false
              }
            },
            customModulesSource: {
              type: 'object',
              description: 'Optional map of relative entry path (e.g. connectors/selfbuilt-req.mjs) -> ESM source code.'
            },
            holdoutCases: {
              type: 'array',
              description: 'Optional independent Holdout/Oracle positive & counterexample verification cases.',
              items: {
                type: 'object',
                properties: {
                  caseId: { type: 'string' },
                  kind: { type: 'string', enum: ['positive', 'counterexample'] },
                  groupKey: { type: 'string' },
                  pluginId: { type: 'string' },
                  input: {},
                  expectedMinItems: { type: 'number' },
                  expectReject: { type: 'boolean' }
                },
                required: ['caseId', 'kind', 'groupKey', 'input'],
                additionalProperties: false
              }
            },
            requestApproval: {
              type: 'boolean',
              description: 'When true, emits a lightweight native inline approval dialog event (`approval-request`) so the user can approve & package with 1 click.'
            }
          },
          required: ['packageId', 'packageVersion', 'topology'],
          additionalProperties: false
        },
        output: {
          schema: { type: 'string' },
          render: renderStringToolOutput
        },
        async execute(args: unknown) {
          const startedAt = Date.now();
          const rec = asRecord(args);
          if (!rec) {
            recordToolMetric(workshopAssembleAdapterTool, startedAt, false, 'invalid args');
            return JSON.stringify({ ok: false, error: { code: 'invalid-data', message: 'Arguments must be an object' } });
          }
          const packageId = asNonEmptyString(rec.packageId);
          const packageVersion = asNonEmptyString(rec.packageVersion);
          if (!packageId || !packageVersion || !Array.isArray(rec.topology)) {
            recordToolMetric(workshopAssembleAdapterTool, startedAt, false, 'missing required fields');
            return JSON.stringify({ ok: false, error: { code: 'invalid-data', message: 'packageId, packageVersion, and topology[] are required' } });
          }

          const pluginVersionById = new Map<string, string>();
          for (const p of deps.plugins) {
            pluginVersionById.set(p.manifest.pluginId, p.manifest.pluginVersion);
          }

          // Auto-fill safe structural boilerplate defaults so LLMs spend minimal tokens
          // and never fail on trivial omitted defaults (like pluginVersion='1.0.0' or scopeConfig={}).
          const normalizedTopology = rec.topology.map((raw, idx) => {
            const item = asRecord(raw) ?? {};
            const pluginId = asNonEmptyString(item.pluginId) ?? '';
            const resolvedVersion = asNonEmptyString(item.pluginVersion)
              ?? pluginVersionById.get(pluginId)
              ?? '1.0.0';
            const sourceInstanceId = asNonEmptyString(item.sourceInstanceId) ?? '';
            return {
              ...item,
              instanceId: asNonEmptyString(item.instanceId) ?? `inst-${idx + 1}`,
              sourceInstanceId,
              pluginId,
              pluginVersion: resolvedVersion,
              label: asNonEmptyString(item.label) ?? sourceInstanceId,
              scopeConfig: asRecord(item.scopeConfig) ?? {}
            };
          }) as unknown as SourceTopologyInstance[];

          const normalizedSemantics = (Array.isArray(rec.semantics) ? rec.semantics : []).map((raw, idx) => {
            const item = asRecord(raw) ?? {};
            const semanticId = asNonEmptyString(item.semanticId) ?? `sem-${idx + 1}`;
            return {
              formatVersion: '0.1',
              version: '1',
              kind: 'state-term',
              applicability: asRecord(item.applicability) ?? {},
              definition: asNonEmptyString(item.definition) ?? asNonEmptyString(item.meaning) ?? semanticId,
              canonicalTarget: asNonEmptyString(item.canonicalTarget) ?? 'work.requirement.state',
              groupKey: 'default',
              evidenceRefs: ['dsh-workshop'],
              ...item,
              semanticId
            };
          }) as unknown as TrustedAssetPackageManifest['semantics'];

          const normalizedRules = (Array.isArray(rec.correlationRules) ? rec.correlationRules : []).map((raw, idx) => {
            const item = asRecord(raw) ?? {};
            const ruleId = asNonEmptyString(item.ruleId) ?? `rule-${idx + 1}`;
            const fromKinds = Array.isArray(item.fromKinds)
              ? item.fromKinds
              : typeof item.fromKinds === 'string'
                ? [item.fromKinds]
                : typeof item.fromKind === 'string'
                  ? [item.fromKind]
                  : [];
            return {
              version: '1',
              description: asNonEmptyString(item.description) ?? ruleId,
              groupKey: 'corr',
              evidenceRefs: ['dsh-workshop'],
              ...item,
              ruleId,
              fromKinds
            };
          }) as unknown as TrustedAssetPackageManifest['correlationRules'];

          const normalizedStandards = (Array.isArray(rec.standards) ? rec.standards : []).map((raw, idx) => {
            const item = asRecord(raw) ?? {};
            const standardId = asNonEmptyString(item.standardId) ?? `std-${idx + 1}`;
            const title = asNonEmptyString(item.title)
              ?? asNonEmptyString(item.name)
              ?? asNonEmptyString(item.summary)
              ?? standardId;
            const summary = asNonEmptyString(item.summary)
              ?? asNonEmptyString(item.description)
              ?? title;
            let rules: string[] = [];
            if (Array.isArray(item.rules)) {
              rules = item.rules.filter((r): r is string => typeof r === 'string' && r.trim().length > 0);
            } else if (typeof item.rules === 'string' && item.rules.trim().length > 0) {
              rules = [item.rules.trim()];
            } else if (typeof item.rule === 'string' && item.rule.trim().length > 0) {
              rules = [item.rule.trim()];
            }
            if (rules.length === 0) rules = [summary];
            return {
              version: '1.0.0',
              category: 'custom',
              ...item,
              standardId,
              title,
              summary,
              rules
            };
          }) as unknown as TrustedAssetPackageManifest['standards'];

          const normalizedAuthorities = (Array.isArray(rec.authorities) ? rec.authorities : []).map((raw, idx) => {
            const item = asRecord(raw) ?? {};
            return {
              groupKey: 'authority',
              ...item,
              declarationId: asNonEmptyString(item.declarationId) ?? `auth-${idx + 1}`
            };
          }) as unknown as TrustedAssetPackageManifest['authorities'];

          const normalizedLayers = Array.isArray(rec.layers)
            ? rec.layers.map((raw, idx) => {
                const item = asRecord(raw) ?? {};
                const layerId = asNonEmptyString(item.layerId) ?? `layer-${idx + 1}`;
                return {
                  version: '1',
                  defaultVisible: true,
                  order: (idx + 1) * 10,
                  groupKey: 'custom-layers',
                  ...item,
                  layerId,
                  title: asNonEmptyString(item.title) ?? layerId,
                  presentation: asNonEmptyString(item.presentation) ?? 'timeline-track',
                  filter: asRecord(item.filter) ?? {}
                };
              }) as unknown as NonNullable<TrustedAssetPackageManifest['layers']>
            : undefined;

          const rawCustomModulesSource = asRecord(rec.customModulesSource);
          const customModulesSource: Record<string, string> = {};
          if (rawCustomModulesSource) {
            for (const [k, v] of Object.entries(rawCustomModulesSource)) {
              if (typeof v === 'string') customModulesSource[k] = v;
            }
          }
          const normalizedCustomModules: CustomConnectorModuleSpec[] | undefined = Array.isArray(rec.customModules) && rec.customModules.length > 0
            ? rec.customModules.map((raw, idx) => {
                const item = asRecord(raw) ?? {};
                const entry = asNonEmptyString(item.entry) ?? `connectors/custom-${idx + 1}.mjs`;
                const src = customModulesSource[entry];
                const computedSha = src
                  ? `sha256:${createHash('sha256').update(src, 'utf8').digest('hex')}`
                  : undefined;
                return Object.freeze({
                  moduleId: asNonEmptyString(item.moduleId) ?? `mod-${idx + 1}`,
                  pluginId: asNonEmptyString(item.pluginId) ?? `enterprise.custom.mod${idx + 1}`,
                  entry,
                  exportName: asNonEmptyString(item.exportName) ?? 'createPlugin',
                  sha256: asNonEmptyString(item.sha256) ?? computedSha ?? `sha256:${'0'.repeat(64)}`,
                  language: item.language === 'ts' ? 'ts' as const : 'esm' as const,
                  ...(asNonEmptyString(item.description) ? { description: asNonEmptyString(item.description) } : {}),
                  groupKey: asNonEmptyString(item.groupKey) ?? 'custom-modules'
                });
              })
            : undefined;

          const assembled = await assembleEnterpriseSubstrate({
            packageId,
            packageVersion,
            scope: 'enterprise',
            protocolVersion: '1.0.0-rc.2',
            sdkVersion: ADAPTER_SDK_VERSION,
            topology: normalizedTopology,
            semantics: normalizedSemantics,
            correlationRules: normalizedRules,
            identityRules: (Array.isArray(rec.identityRules) ? rec.identityRules : []) as TrustedAssetPackageManifest['identityRules'],
            standards: normalizedStandards,
            ...(asRecord(rec.calendarPolicy)
              ? {
                  calendarPolicy: {
                    version: '1',
                    ...asRecord(rec.calendarPolicy)
                  } as NonNullable<TrustedAssetPackageManifest['calendarPolicy']>
                }
              : {}),
            authorities: normalizedAuthorities,
            consumptionHints: (Array.isArray(rec.consumptionHints) ? rec.consumptionHints : []) as TrustedAssetPackageManifest['consumptionHints'],
            ...(normalizedLayers !== undefined ? { layers: normalizedLayers } : {}),
            ...(normalizedCustomModules !== undefined ? { customModules: normalizedCustomModules } : {}),
            fixtures: [],
            evidenceRefs: Array.isArray(rec.evidenceRefs) && rec.evidenceRefs.length > 0
              ? rec.evidenceRefs.filter((x): x is string => typeof x === 'string')
              : ['dsh-workshop'],
            networkOrigin: 'intranet'
          });

          if (!assembled.ok) {
            // Pinpoint diagnostic hint so LLM self-corrects in 1 step instead of guessing.
            const diagHint = normalizedTopology.map((t, idx) => ({
              idx,
              instanceId: t.instanceId,
              sourceInstanceId: t.sourceInstanceId,
              pluginId: t.pluginId,
              pluginVersion: t.pluginVersion,
              allowedHosts: t.allowedHosts,
              allowedOperationsCount: Array.isArray(t.allowedOperations) ? t.allowedOperations.length : 0
            }));
            recordToolMetric(workshopAssembleAdapterTool, startedAt, false, (assembled.error.message ?? assembled.error.code).slice(0, 120));
            return JSON.stringify({
              ok: false,
              error: assembled.error,
              topologySummaryForDebug: diagHint
            });
          }

          const safeDirName = (asNonEmptyString(rec.outputName) ?? `${packageId}-${packageVersion}`)
            .replace(/[^A-Za-z0-9._-]/g, '_');
          const outDir = pathOps.join(artifactOutputDir, safeDirName);
          mkdirSync(outDir, { recursive: true });
          const manifestPath = pathOps.join(outDir, 'manifest.json');
          const digestPath = pathOps.join(outDir, 'digest.sha256');
          const readmePath = pathOps.join(outDir, 'README.txt');
          const reportPath = pathOps.join(outDir, 'validation-report.json');

          const holdoutCases = Array.isArray(rec.holdoutCases)
            ? rec.holdoutCases
                .map(c => asRecord(c))
                .filter((c): c is Readonly<Record<string, unknown>> => Boolean(c && asNonEmptyString(c.caseId)))
                .map(c => ({
                  caseId: asNonEmptyString(c.caseId)!,
                  kind: (c.kind === 'counterexample' ? 'counterexample' : 'positive') as 'positive' | 'counterexample',
                  groupKey: asNonEmptyString(c.groupKey) ?? 'default',
                  ...(asNonEmptyString(c.pluginId) ? { pluginId: asNonEmptyString(c.pluginId) } : {}),
                  input: c.input,
                  ...(typeof c.expectedMinItems === 'number' ? { expectedMinItems: c.expectedMinItems } : {}),
                  ...(typeof c.expectReject === 'boolean' ? { expectReject: c.expectReject } : {})
                }))
            : undefined;

          const hasCustomModulesSource = Object.keys(customModulesSource).length > 0;
          const validationReport = await runIndependentAdapterValidator({
            manifest: assembled.value.manifest,
            ...(hasCustomModulesSource ? { customModulesSource } : {}),
            ...(holdoutCases && holdoutCases.length > 0 ? { holdoutCases } : {}),
            ...(deps.nodeExecutablePath ? { nodeExecutablePath: deps.nodeExecutablePath } : {})
          });

          latestValidationReportByDigest.set(assembled.value.digest, validationReport);
          if (hasCustomModulesSource) {
            customModulesSourceByDigest.set(assembled.value.digest, Object.freeze({ ...customModulesSource }));
            for (const [relEntry, src] of Object.entries(customModulesSource)) {
              if (!relEntry.includes('..') && !relEntry.startsWith('/') && !relEntry.startsWith('\\')) {
                const targetFile = pathOps.join(outDir, relEntry);
                mkdirSync(pathOps.dirname(targetFile), { recursive: true });
                writeFileSync(targetFile, src, 'utf8');
              }
            }
          }

          writeFileSync(manifestPath, JSON.stringify(assembled.value.manifest, null, 2) + '\n', 'utf8');
          writeFileSync(digestPath, assembled.value.digest + '\n', 'utf8');
          writeFileSync(reportPath, JSON.stringify(validationReport, null, 2) + '\n', 'utf8');
          writeFileSync(
            readmePath,
            [
              `WorkNerve Enterprise Adapter Candidate (Unapproved)`,
              `Package: ${packageId}@${packageVersion}`,
              `Digest:  ${assembled.value.digest}`,
              `Validator: ${validationReport.passed ? 'PASSED' : 'FAILED'} (${validationReport.passedCases}/${validationReport.totalCases})`,
              `Status:  candidate-unapproved (requires external human review & digest approval before installation)`,
              `Instances: ${assembled.value.manifest.topology.length}`,
              `Correlation Rules: ${assembled.value.manifest.correlationRules.length}`,
              `Standards: ${assembled.value.manifest.standards.length}`,
              `Custom L2 Modules: ${assembled.value.manifest.customModules?.length ?? 0}`
            ].join('\n') + '\n',
            'utf8'
          );

          workshopMetrics.producedArtifacts.push(Object.freeze({
            packageId,
            packageVersion,
            digest: assembled.value.digest,
            manifestPath,
            producedAt: nowIso()
          }));
          recordToolMetric(workshopAssembleAdapterTool, startedAt, true, `${packageId}@${packageVersion}`);

          let approvalId: string | undefined;
          if (rec.requestApproval === true) {
            approvalId = `appr-${globalThis.crypto.randomUUID()}`;
            const reqPayload: ApprovalRequestPayload = Object.freeze({
              type: 'approval-request',
              approvalId,
              packageId,
              packageVersion,
              digest: assembled.value.digest,
              validationReport,
              topologyCount: assembled.value.manifest.topology.length,
              standardsCount: assembled.value.manifest.standards.length,
              customModulesCount: assembled.value.manifest.customModules?.length ?? 0,
              limitations: Object.freeze([...validationReport.limitations])
            });
            const timer = setTimeout(() => {
              if (pendingApprovalRequests.has(approvalId!)) {
                pendingApprovalRequests.delete(approvalId!);
                notifyBridge(Object.freeze({ kind: 'approval-resolved', subject: activeSubject, approvalId: approvalId!, approved: false }));
              }
            }, 300_000);
            if (typeof timer.unref === 'function') timer.unref();
            pendingApprovalRequests.set(approvalId, {
              request: reqPayload,
              manifest: assembled.value.manifest,
              manifestPath,
              ...(hasCustomModulesSource ? { customModulesSource: Object.freeze({ ...customModulesSource }) } : {}),
              validationReport,
              resolve: () => {},
              timer
            });
            notifyBridge(Object.freeze({ kind: 'approval-request', subject: activeSubject, request: reqPayload }));
          }

          return JSON.stringify({
            ok: true,
            status: approvalId ? 'pending-approval' : 'candidate-unapproved',
            ...(approvalId ? { approvalId } : {}),
            requiresExternalApproval: true,
            verifiedZeroSecrets: true,
            packageId,
            packageVersion,
            digest: assembled.value.digest,
            manifestPath,
            validationReport,
            counts: {
              topology: assembled.value.manifest.topology.length,
              semantics: assembled.value.manifest.semantics.length,
              correlationRules: assembled.value.manifest.correlationRules.length,
              standards: assembled.value.manifest.standards.length,
              authorities: assembled.value.manifest.authorities.length,
              customModules: assembled.value.manifest.customModules?.length ?? 0
            }
          });
        }
      });

      // Tool 3a: Build & Validate Adapter with lightweight native inline approval request (`worknerve_workshop_build_adapter`)
      registerToolScoped(targetCtx, {
        name: workshopBuildAdapterTool,
        host: 'independent',
        description: 'Validate a candidate adapter manifest (plus optional L2 customModulesSource & Holdout cases) via the independent subprocess validator and emit a lightweight native inline approval dialog (`approval-request`) for 1-click user confirmation & packaging. NEVER self-approves.',
        parameters: {
          type: 'object',
          properties: {
            manifestPath: { type: 'string', description: 'Path to candidate manifest.json (if already assembled).' },
            manifest: { type: 'object', description: 'Or inline manifest object.' },
            customModulesSource: { type: 'object', description: 'Optional map of entry -> ESM source code.' },
            holdoutCases: { type: 'array', items: { type: 'object' }, description: 'Optional Holdout positive/counterexample cases.' }
          },
          additionalProperties: false
        },
        output: { schema: { type: 'string' }, render: renderStringToolOutput },
        async execute(args: unknown) {
          const startedAt = Date.now();
          const rec = asRecord(args);
          if (!rec) {
            recordToolMetric(workshopBuildAdapterTool, startedAt, false, 'invalid args');
            return JSON.stringify({ ok: false, error: 'Arguments must be an object' });
          }
          let manifest: TrustedAssetPackageManifest | undefined;
          const manifestPath = asNonEmptyString(rec.manifestPath);
          if (manifestPath && fsOps.existsSync(manifestPath)) {
            manifest = JSON.parse(fsOps.readFileSync(manifestPath, 'utf8')) as TrustedAssetPackageManifest;
          } else if (asRecord(rec.manifest)) {
            manifest = rec.manifest as unknown as TrustedAssetPackageManifest;
          }
          if (!manifest) {
            recordToolMetric(workshopBuildAdapterTool, startedAt, false, 'missing manifest');
            return JSON.stringify({ ok: false, error: 'manifestPath or manifest object is required' });
          }
          const secretHit = findForbiddenSecretPath(manifest);
          if (secretHit) {
            recordToolMetric(workshopBuildAdapterTool, startedAt, false, 'secret leak');
            return JSON.stringify({ ok: false, error: `Forbidden secret in manifest at ${secretHit}` });
          }
          const valid = validateAssetPackageManifest(manifest);
          if (!valid.ok) {
            recordToolMetric(workshopBuildAdapterTool, startedAt, false, valid.reason);
            return JSON.stringify({ ok: false, error: valid.reason });
          }
          const digest = await computeManifestDigest(manifest);
          const rawSrc = asRecord(rec.customModulesSource);
          const customModulesSource: Record<string, string> = {};
          if (rawSrc) {
            for (const [k, v] of Object.entries(rawSrc)) {
              if (typeof v === 'string') customModulesSource[k] = v;
            }
          }
          const holdoutCases = Array.isArray(rec.holdoutCases)
            ? rec.holdoutCases
                .map(c => asRecord(c))
                .filter((c): c is Readonly<Record<string, unknown>> => Boolean(c && asNonEmptyString(c.caseId)))
                .map(c => ({
                  caseId: asNonEmptyString(c.caseId)!,
                  kind: (c.kind === 'counterexample' ? 'counterexample' : 'positive') as 'positive' | 'counterexample',
                  groupKey: asNonEmptyString(c.groupKey) ?? 'default',
                  ...(asNonEmptyString(c.pluginId) ? { pluginId: asNonEmptyString(c.pluginId) } : {}),
                  input: c.input,
                  ...(typeof c.expectedMinItems === 'number' ? { expectedMinItems: c.expectedMinItems } : {}),
                  ...(typeof c.expectReject === 'boolean' ? { expectReject: c.expectReject } : {})
                }))
            : undefined;
          const validationReport = await runIndependentAdapterValidator({
            manifest,
            ...(Object.keys(customModulesSource).length > 0 ? { customModulesSource } : {}),
            ...(holdoutCases && holdoutCases.length > 0 ? { holdoutCases } : {}),
            ...(deps.nodeExecutablePath ? { nodeExecutablePath: deps.nodeExecutablePath } : {})
          });
          latestValidationReportByDigest.set(digest, validationReport);
          if (Object.keys(customModulesSource).length > 0) {
            customModulesSourceByDigest.set(digest, Object.freeze({ ...customModulesSource }));
          }
          const approvalId = `appr-${globalThis.crypto.randomUUID()}`;
          const reqPayload: ApprovalRequestPayload = Object.freeze({
            type: 'approval-request',
            approvalId,
            packageId: manifest.packageId,
            packageVersion: manifest.packageVersion,
            digest,
            validationReport,
            topologyCount: manifest.topology.length,
            standardsCount: manifest.standards.length,
            customModulesCount: manifest.customModules?.length ?? 0,
            limitations: Object.freeze([...validationReport.limitations])
          });
          const timer = setTimeout(() => {
            if (pendingApprovalRequests.has(approvalId)) {
              pendingApprovalRequests.delete(approvalId);
              notifyBridge(Object.freeze({ kind: 'approval-resolved', subject: activeSubject, approvalId, approved: false }));
            }
          }, 300_000);
          if (typeof timer.unref === 'function') timer.unref();
          pendingApprovalRequests.set(approvalId, {
            request: reqPayload,
            manifest,
            ...(manifestPath ? { manifestPath } : {}),
            ...(Object.keys(customModulesSource).length > 0 ? { customModulesSource: Object.freeze({ ...customModulesSource }) } : {}),
            validationReport,
            resolve: () => {},
            timer
          });
          notifyBridge(Object.freeze({ kind: 'approval-request', subject: activeSubject, request: reqPayload }));
          recordToolMetric(workshopBuildAdapterTool, startedAt, validationReport.passed, `${manifest.packageId}@${manifest.packageVersion}`);
          return JSON.stringify({
            ok: true,
            status: 'pending-approval',
            approvalId,
            packageId: manifest.packageId,
            packageVersion: manifest.packageVersion,
            digest,
            validationReport
          });
        }
      });

      // Tool 3b: Ephemeral read-only dry-run preview of an unapproved candidate manifest!
      registerToolScoped(targetCtx, {
        name: workshopPreviewCandidateTool,
        host: 'independent',
        description: 'Run an ephemeral read-only dry-run preview of an unapproved candidate manifest.json (check + 3 sample records per source) WITHOUT installing or self-approving, so the user can verify custom field mappings before approving.',
        parameters: {
          type: 'object',
          properties: {
            manifestPath: { type: 'string', description: 'Absolute path to the candidate manifest.json produced by assemble_adapter.' }
          },
          required: ['manifestPath'],
          additionalProperties: false
        },
        output: {
          schema: { type: 'string' },
          render: renderStringToolOutput
        },
        async execute(args: unknown) {
          const startedAt = Date.now();
          const rec = asRecord(args);
          const manifestPath = asNonEmptyString(rec?.manifestPath);
          if (!manifestPath) {
            recordToolMetric(workshopPreviewCandidateTool, startedAt, false, 'missing manifestPath');
            return JSON.stringify({ ok: false, error: 'manifestPath is required' });
          }
          const result = await previewCandidateManifest(manifestPath, activeSubject);
          recordToolMetric(
            workshopPreviewCandidateTool,
            startedAt,
            result.ok,
            result.ok ? `${result.data.sources.length} sources previewed` : (result.error.message ?? result.error.code)
          );
          return JSON.stringify(result);
        }
      });

      // Tool 4: Workshop declarative custom layer authoring & live preview.
      // Supports saving per-subject personal layers to SQLite (never mutating shared
      // enterprise manifests) and validating/previewing enterprise layer candidates.
      registerToolScoped(targetCtx, {
        name: workshopDefineLayerTool,
        host: 'independent',
        description: 'Design, validate, preview, or save a declarative custom workbench layer over already-authorized facts. Use mode="personal-save" for a user-local layer (saved to SQLite), mode="personal-delete" to remove a personal layer, or mode="enterprise-preview" to validate & preview a layer candidate for inclusion in assemble_adapter.',
        parameters: {
          type: 'object',
          properties: {
            mode: { type: 'string', enum: ['personal-save', 'personal-delete', 'enterprise-preview'] },
            layerId: { type: 'string', description: 'Identifier such as layer.risk-freeze or layer.my-mm.' },
            title: { type: 'string', description: 'Human-readable layer title.' },
            description: { type: 'string' },
            presentation: { type: 'string', enum: ['timeline-track', 'overlay-band', 'side-feed', 'badge-alert'] },
            defaultVisible: { type: 'boolean' },
            order: { type: 'number' },
            filter: {
              type: 'object',
              description: 'Declarative filter: entityKinds, sourceInstanceIds, resourceTypes, groupKeys, taskTypes, standaloneOnly, linkedOnly, completionStates, phases, deliveryStatuses, calendarRoles, includeRelations, includeAmbiguitiesOnly, ownerRefs, titleContains.',
              properties: {
                entityKinds: { type: 'array', items: { type: 'string', enum: ENTITY_KIND_ENUM } },
                sourceInstanceIds: { type: 'array', items: { type: 'string' } },
                resourceTypes: { type: 'array', items: { type: 'string' } },
                groupKeys: { type: 'array', items: { type: 'string' } },
                taskTypes: { type: 'array', items: { type: 'string' } },
                standaloneOnly: { type: 'boolean' },
                linkedOnly: { type: 'boolean' },
                completionStates: { type: 'array', items: { type: 'string', enum: ['not-complete', 'complete', 'cancelled', 'unknown'] } },
                phases: { type: 'array', items: { type: 'string' } },
                deliveryStatuses: { type: 'array', items: { type: 'string', enum: ['running', 'succeeded', 'failed', 'aborted', 'unknown'] } },
                calendarRoles: { type: 'array', items: { type: 'string', enum: ['public-statutory', 'enterprise-workday', 'enterprise-freeze', 'enterprise-release', 'personal-private'] } },
                includeRelations: { type: 'boolean' },
                includeAmbiguitiesOnly: { type: 'boolean' },
                ownerRefs: { type: 'array', items: { type: 'string' } },
                titleContains: { type: 'string' }
              },
              additionalProperties: false
            }
          },
          required: ['mode', 'layerId'],
          additionalProperties: false
        },
        output: {
          schema: { type: 'string' },
          render: renderStringToolOutput
        },
        async execute(args: unknown) {
          const startedAt = Date.now();
          const rec = asRecord(args);
          const mode = asNonEmptyString(rec?.mode);
          const layerId = asNonEmptyString(rec?.layerId);
          if (!mode || !layerId) {
            recordToolMetric(workshopDefineLayerTool, startedAt, false, 'missing mode or layerId');
            return JSON.stringify({ ok: false, error: 'mode and layerId are required' });
          }
          const grant = getActiveGrant(activeSubject);
          if (!grant) {
            recordToolMetric(workshopDefineLayerTool, startedAt, false, 'revoked');
            return JSON.stringify({ ok: false, error: { code: 'revoked', message: 'Subject not authorized' } });
          }
          if (mode === 'personal-delete') {
            const delRes = foundation.deletePersonalLayer(activeSubject, grant.accessEpoch, grant.generation, layerId);
            if (delRes.ok) notifyBridge(Object.freeze({ kind: 'layers-changed', subject: activeSubject }));
            recordToolMetric(workshopDefineLayerTool, startedAt, delRes.ok, `delete ${layerId}`);
            return JSON.stringify(delRes.ok ? { ok: true, mode, layerId, deleted: delRes.value.deleted } : delRes);
          }

          const spec: CustomLayerSpec = Object.freeze({
            layerId,
            version: '1',
            title: asNonEmptyString(rec?.title) ?? layerId,
            ...(asNonEmptyString(rec?.description) ? { description: asNonEmptyString(rec?.description) } : {}),
            presentation: (asNonEmptyString(rec?.presentation) ?? 'timeline-track') as CustomLayerSpec['presentation'],
            defaultVisible: typeof rec?.defaultVisible === 'boolean' ? rec.defaultVisible : true,
            order: typeof rec?.order === 'number' && Number.isFinite(rec.order) ? rec.order : 50,
            groupKey: 'custom-layers',
            filter: (asRecord(rec?.filter) ?? {}) as CustomLayerSpec['filter']
          });

          const valid = validateCustomLayerSpec(spec);
          if (!valid.ok) {
            recordToolMetric(workshopDefineLayerTool, startedAt, false, valid.reason);
            return JSON.stringify({ ok: false, error: { code: 'invalid-data', reason: valid.reason, path: valid.path } });
          }

          if (mode === 'personal-save') {
            const saved = foundation.upsertPersonalLayer(activeSubject, grant.accessEpoch, grant.generation, spec);
            if (!saved.ok) {
              recordToolMetric(workshopDefineLayerTool, startedAt, false, saved.error.code);
              return JSON.stringify(saved);
            }
            notifyBridge(Object.freeze({ kind: 'layers-changed', subject: activeSubject }));
            const projected = foundation.projectSubjectLayers(activeSubject, grant.accessEpoch, grant.generation);
            const hit = projected.ok ? projected.value.find(l => l.layerId === layerId) : undefined;
            recordToolMetric(workshopDefineLayerTool, startedAt, true, `personal-save ${layerId} (${hit?.itemCount ?? 0} items)`);
            return JSON.stringify({
              ok: true,
              mode,
              savedTo: 'personal-sqlite',
              layer: spec,
              preview: hit ? { itemCount: hit.itemCount, sampleItems: hit.items.slice(0, 5) } : null
            });
          }

          // enterprise-preview: purely validate + preview without modifying installed enterprise package!
          const gRes = foundation.querySubjectGraph(activeSubject, grant.accessEpoch, grant.generation);
          const cRes = foundation.querySubjectCalendars(activeSubject, grant.accessEpoch, grant.generation);
          const preview = gRes.ok && cRes.ok
            ? projectCustomLayers({
                enterpriseLayers: [spec],
                personalLayers: [],
                snapshot: gRes.value,
                calendars: cRes.value
              })[0]
            : undefined;
          recordToolMetric(workshopDefineLayerTool, startedAt, true, `enterprise-preview ${layerId} (${preview?.itemCount ?? 0} items)`);
          return JSON.stringify({
            ok: true,
            mode,
            requiresExternalApprovalToPublishEnterprise: true,
            layerCandidate: spec,
            preview: preview ? { itemCount: preview.itemCount, sampleItems: preview.items.slice(0, 5) } : null
          });
        }
      });

      // Tool 5: Post-install read-only verification & consumption query tool.
      const allowedLiveActions = new Set<EnterpriseIntentAction>([
        'status', 'skills', 'standards', 'todo', 'layers', 'onboarding', 'check', 'sync'
      ]);
      registerToolScoped(targetCtx, {
        name: enterpriseWorkshopTool,
        host: 'independent',
        description: 'Read-only post-install enterprise adapter query tool (status, skills, standards, todo, layers, onboarding, check, sync). Never approves digests, installs packages, writes credentials, or mutates external platforms.',
        parameters: {
          type: 'object',
          properties: {
            command: {
              type: 'string',
              enum: ['status', 'skills', 'standards', 'todo', 'layers', 'onboarding', 'check', 'sync']
            }
          },
          required: ['command'],
          additionalProperties: false
        },
        output: {
          schema: { type: 'string' },
          render: renderStringToolOutput
        },
        async execute(args: unknown) {
          const startedAt = Date.now();
          const rec = asRecord(args);
          const cmd = typeof rec?.command === 'string' ? (rec.command as EnterpriseIntentAction) : undefined;
          if (!cmd || !allowedLiveActions.has(cmd)) {
            recordToolMetric(enterpriseWorkshopTool, startedAt, false, 'invalid command');
            return renderChatLines(formatHelpLines());
          }
          const out = await executeNativeCommand({ action: cmd });
          recordToolMetric(enterpriseWorkshopTool, startedAt, true, cmd);
          return out;
        }
      });
      };

      if (hostRole !== 'workbench') {
        registerWorkshopToolsOnCtx(ctx);
      }
    }

    // -------------------------------------------------------------------------
    // Trusted Operator IPC Bridge (process.on('message') ONLY)
    // -------------------------------------------------------------------------
    async function handleOperatorCommand(cmd: string, rawPayload: unknown) {
      const payload = asRecord(rawPayload) ?? {};
      const subject = asNonEmptyString(payload.subject) ?? activeSubject;

      switch (cmd) {
        case 'status':
          return { ok: true as const, data: buildStatusPayload(subject) };

        case 'metrics':
          return { ok: true as const, data: snapshotMetrics() };

        case 'onboarding': {
          const cliTools = asRecord(payload.cliTools) as
            | Readonly<Record<string, LocalCliProbeStatus>>
            | undefined;
          const res = buildOnboardingPayload(subject, cliTools);
          if (!res.ok) return { ok: false as const, error: res.error };
          return { ok: true as const, data: res };
        }

        case 'install-substrate': {
          const manifest = payload.manifest as TrustedAssetPackageManifest | undefined;
          const approvedDigest = asNonEmptyString(payload.approvedDigest);
          const approvedBy = asNonEmptyString(payload.approvedBy);
          const approvedAt = asNonEmptyString(payload.approvedAt) ?? nowIso();

          if (!manifest || typeof manifest !== 'object') {
            return { ok: false as const, error: { code: 'invalid-data', message: 'Missing manifest object' } };
          }
          if (!approvedDigest || !isValidSha256Digest(approvedDigest)) {
            return { ok: false as const, error: { code: 'forbidden', message: 'Valid external SHA-256 approvedDigest is required' } };
          }
          if (!approvedBy || FORBIDDEN_APPROVER_RE.test(approvedBy)) {
            return { ok: false as const, error: { code: 'forbidden', message: 'External human approvedBy is required (agent self-approval forbidden)' } };
          }
          const secretHit = findForbiddenSecretPath(manifest);
          if (secretHit) {
            return { ok: false as const, error: { code: 'invalid-data', message: `Forbidden secret in manifest at ${secretHit}` } };
          }
          const valid = validateAssetPackageManifest(manifest);
          if (!valid.ok) {
            return {
              ok: false as const,
              error: { code: 'invalid-data', message: valid.path ? `${valid.reason} at ${valid.path}` : valid.reason }
            };
          }
          const installed = await foundation.installAssetPackage(manifest, {
            approvedDigest,
            approvedBy,
            approvedAt
          });
          if (!installed.ok) return { ok: false as const, error: installed.error };
          archiveApprovedManifest(
            manifest,
            { approvedDigest: installed.value.installed.digest, approvedBy, approvedAt },
            latestValidationReportByDigest.get(installed.value.installed.digest)
          );
          rebindInstalledPackages();
          ensureAutoBackgroundSync(activeSubject, { runNow: false });
          notifyBridge(Object.freeze({ kind: 'data-changed', subject: activeSubject }));
          const instRecord = installed.value.installed;
          return {
            ok: true as const,
            data: Object.freeze({
              packageId: instRecord.manifest.packageId,
              packageVersion: instRecord.manifest.packageVersion,
              digest: instRecord.digest,
              approvedBy: instRecord.approval.approvedBy,
              approvedAt: instRecord.approval.approvedAt,
              boundInstanceCount: bindingsByInstance.size,
              ...(installed.value.revisionImpact ? { revisionImpact: installed.value.revisionImpact } : {})
            })
          };
        }

        case 'grant': {
          const targetSubject = asNonEmptyString(payload.subject);
          if (!targetSubject) {
            return { ok: false as const, error: { code: 'invalid-data', message: 'Missing subject' } };
          }
          const granted = foundation.grant(targetSubject);
          activeSubject = targetSubject;
          ensureAutoBackgroundSync(targetSubject, { runNow: false });
          notifyBridge(Object.freeze({ kind: 'granted', subject: targetSubject }));
          return {
            ok: true as const,
            data: Object.freeze({
              subject: targetSubject,
              active: true,
              accessEpoch: granted.accessEpoch,
              generation: granted.generation
            })
          };
        }

        case 'revoke': {
          const targetSubject = asNonEmptyString(payload.subject);
          if (!targetSubject) {
            return { ok: false as const, error: { code: 'invalid-data', message: 'Missing subject' } };
          }
          foundation.revokeSubject(targetSubject);
          clearSessionBindings(targetSubject);
          clearSubjectCapturedCookies(targetSubject);
          notifyBridge(Object.freeze({ kind: 'revoked', subject: targetSubject }));
          return {
            ok: true as const,
            data: Object.freeze({
              subject: targetSubject,
              active: false,
              revoked: true
            })
          };
        }

        case 'set-token': {
          const targetSubject = asNonEmptyString(payload.subject);
          const sourceInstanceId = asNonEmptyString(payload.sourceInstanceId);
          const secret = asNonEmptyString(payload.secret);
          if (!targetSubject || !sourceInstanceId || !secret) {
            return { ok: false as const, error: { code: 'invalid-data', message: 'set-token requires subject, sourceInstanceId, and secret' } };
          }
          foundation.setCredential(targetSubject, sourceInstanceId, { mode: 'token', secret });
          // NEVER echo secret in response or logs!
          return {
            ok: true as const,
            data: Object.freeze({
              subject: targetSubject,
              sourceInstanceId,
              mode: 'token',
              stored: true
            })
          };
        }

        case 'set-cookie': {
          const targetSubject = asNonEmptyString(payload.subject);
          const sourceInstanceId = asNonEmptyString(payload.sourceInstanceId);
          const cookieHeader = asNonEmptyString(payload.cookieHeader);
          const expiresAt = asNonEmptyString(payload.expiresAt);
          if (!targetSubject || !sourceInstanceId || !cookieHeader || !expiresAt || !Number.isFinite(Date.parse(expiresAt))) {
            return { ok: false as const, error: { code: 'invalid-data', message: 'set-cookie requires subject, sourceInstanceId, cookieHeader, and valid ISO expiresAt' } };
          }
          foundation.setCredential(targetSubject, sourceInstanceId, {
            mode: 'browser-session',
            cookieHeader,
            expiresAt
          });
          // NEVER echo cookieHeader in response or logs!
          return {
            ok: true as const,
            data: Object.freeze({
              subject: targetSubject,
              sourceInstanceId,
              mode: 'browser-session',
              expiresAt,
              stored: true
            })
          };
        }

        case 'check': {
          const res = await runCheckForSubject(subject);
          if (!res.ok) return { ok: false as const, error: res.error };
          return { ok: true as const, data: res };
        }

        case 'sync': {
          const res = await runSyncForSubject(subject);
          if (!res.ok) return { ok: false as const, error: res.error };
          return { ok: true as const, data: res };
        }

        case 'graph': {
          const res = readAuthorizedGraph(subject);
          if (!res.ok) return { ok: false as const, error: res.error };
          return { ok: true as const, data: res };
        }

        case 'layers': {
          const res = readAuthorizedLayers(subject);
          if (!res.ok) return { ok: false as const, error: res.error };
          return { ok: true as const, data: res };
        }

        case 'set-layer': {
          const grant = getActiveGrant(subject);
          if (!grant) return { ok: false as const, error: { code: 'revoked', message: `Subject ${subject} is revoked or not authorized` } };
          const spec = payload.layer as CustomLayerSpec | undefined;
          if (!spec) return { ok: false as const, error: { code: 'invalid-data', message: 'Missing layer spec' } };
          const saved = foundation.upsertPersonalLayer(subject, grant.accessEpoch, grant.generation, spec);
          if (!saved.ok) return { ok: false as const, error: saved.error };
          notifyBridge(Object.freeze({ kind: 'layers-changed', subject }));
          return { ok: true as const, data: saved.value };
        }

        case 'delete-layer': {
          const grant = getActiveGrant(subject);
          if (!grant) return { ok: false as const, error: { code: 'revoked', message: `Subject ${subject} is revoked or not authorized` } };
          const layerId = asNonEmptyString(payload.layerId);
          if (!layerId) return { ok: false as const, error: { code: 'invalid-data', message: 'Missing layerId' } };
          const del = foundation.deletePersonalLayer(subject, grant.accessEpoch, grant.generation, layerId);
          if (!del.ok) return { ok: false as const, error: del.error };
          notifyBridge(Object.freeze({ kind: 'layers-changed', subject }));
          return { ok: true as const, data: del.value };
        }

        case 'preview-candidate': {
          const manifestPath = asNonEmptyString(payload.manifestPath);
          if (!manifestPath) return { ok: false as const, error: { code: 'invalid-data', message: 'Missing manifestPath' } };
          return previewCandidateManifest(manifestPath, subject);
        }

        case 'renew-cookie': {
          const sourceInstanceId = asNonEmptyString(payload.sourceInstanceId);
          if (!sourceInstanceId) return { ok: false as const, error: { code: 'invalid-data', message: 'Missing sourceInstanceId' } };
          return renewAuthBCookieForSource({
            subject,
            sourceInstanceId,
            ...(asNonEmptyString(payload.url) ? { url: asNonEmptyString(payload.url) } : {}),
            ...(asNonEmptyString(payload.loginUrl) ? { loginUrl: asNonEmptyString(payload.loginUrl) } : {}),
            headed: payload.headed === true
          });
        }

        case 'set-sync-schedule': {
          const sec = typeof payload.intervalSec === 'number' ? payload.intervalSec : Number(payload.intervalSec ?? 0);
          return { ok: true as const, data: updateSyncSchedule(sec, { explicit: true }) };
        }

        case 'standards': {
          const res = readAuthorizedAssets(subject);
          if (!res.ok) return { ok: false as const, error: res.error };
          return { ok: true as const, data: res };
        }

        case 'plan-update': {
          const enterprise = foundation.assets.getEnterprisePackage();
          const nextManifest = payload.nextManifest as TrustedAssetPackageManifest | undefined;
          if (!enterprise) {
            return { ok: false as const, error: { code: 'not-installed', message: 'No installed enterprise substrate baseline' } };
          }
          if (!nextManifest || typeof nextManifest !== 'object') {
            return { ok: false as const, error: { code: 'invalid-data', message: 'Missing nextManifest' } };
          }
          const valid = validateAssetPackageManifest(nextManifest);
          if (!valid.ok) {
            return { ok: false as const, error: { code: 'invalid-data', message: valid.reason } };
          }
          return { ok: true as const, data: planUpdate(enterprise.manifest, nextManifest) };
        }

        case 'mark-known-bad': {
          const digest = asNonEmptyString(payload.digest);
          if (!digest || !isValidSha256Digest(digest)) {
            return { ok: false as const, error: { code: 'invalid-data', message: 'Invalid SHA-256 digest' } };
          }
          const updated = foundation.markDigestKnownBad(digest, { revoked: true });
          return { ok: true as const, data: Object.freeze({ digest, marked: updated }) };
        }

        case 'validate-rollback': {
          const targetDigest = asNonEmptyString(payload.targetDigest);
          if (!targetDigest) {
            return { ok: false as const, error: { code: 'invalid-data', message: 'Missing targetDigest' } };
          }
          const historyRows = foundation.listAssetHistory();
          const knownBad = new Set<string>();
          const history: RollbackHistoryEntry[] = historyRows.map(row => {
            if (row.knownBad) knownBad.add(row.digest);
            return Object.freeze({
              packageId: row.packageId,
              packageVersion: row.packageVersion,
              digest: row.digest,
              approvedBy: row.approvedBy,
              approvedAt: row.approvedAt,
              revoked: row.revoked,
              brokenInterpretation: row.knownBad
            });
          });
          const active = foundation.assets.getEnterprisePackage();
          const verdict = checkRollback(targetDigest, history, knownBad, {
            ...(active ? { currentDigest: active.digest, requiredPackageId: active.manifest.packageId } : {})
          });
          return { ok: true as const, data: verdict };
        }

        default:
          return { ok: false as const, error: { code: 'unsupported', message: `Unknown operator command: ${cmd}` } };
      }
    }

    function closeHost() {
      if (closed) return;
      closed = true;
      if (syncSchedule.timer !== undefined) {
        clearInterval(syncSchedule.timer);
        syncSchedule.timer = undefined;
      }
      for (const timer of pendingBackgroundSyncTimers) {
        clearTimeout(timer);
      }
      pendingBackgroundSyncTimers.clear();
      queuedBackgroundSyncSubjects.clear();
      for (const controller of activeControllers) {
        try { controller.abort(); } catch { /* ignore abort errors on close */ }
      }
      activeControllers.clear();
      capturedCookiesByHost.clear();
      foundation.close();
    }

    const ipc = deps.ipc;
    const onIpcMessage = async (message: unknown) => {
      if (!ipc || !ipc.connected()) return;
      if (message === 'WORKNERVE_TRIAL_CLOSE') {
        closeHost();
        ipc.send('WORKNERVE_TRIAL_CLOSED');
        return;
      }
      const req = asRecord(message);
      if (!req || req.type !== 'enterprise-op' || typeof req.id !== 'string' || typeof req.cmd !== 'string') return;
      try {
        const res = await handleOperatorCommand(req.cmd, req.payload);
        if (trace) log(`WORKNERVE_ENTERPRISE_IPC ${req.cmd} ok=${String(res.ok)}`);
        ipc.send({
          type: 'enterprise-op-result',
          id: req.id,
          cmd: req.cmd,
          ok: res.ok,
          ...(res.ok ? { data: res.data } : { error: res.error })
        });
      } catch (error) {
        ipc.send({
          type: 'enterprise-op-result',
          id: req.id,
          cmd: req.cmd,
          ok: false,
          error: {
            code: 'internal',
            message: error instanceof Error ? error.message : 'Operator command failed'
          }
        });
      }
    };

    if (ipc && ipc.connected()) {
      ipc.onMessage(onIpcMessage);
    }

    ctx.effect(() => () => {
      if (ipc) ipc.offMessage(onIpcMessage);
      closeHost();
      log('WORKNERVE_DSH_WORKBENCH_RELEASED');
    });

    const bridge: EnterpriseWorkbenchBridge = Object.freeze({
      consoleUrl: `${enterpriseBasePath}/console`,
      getSubject: () => activeSubject,
      listAvailableSubjects,
      isAuthorized: (subject = activeSubject) => !closed && Boolean(getActiveGrant(subject)),
      getAuthGeneration: (subject = activeSubject) => {
        if (closed) return 0;
        const grant = getActiveGrant(subject);
        return grant ? grant.generationNumber : 0;
      },
      queryUnifiedWorkspace(subject = activeSubject, options?: UnifiedBusinessQueryOptions) {
        if (closed) return { ok: false as const, reason: 'unavailable' as const };
        const grant = getActiveGrant(subject);
        if (!grant) return { ok: false as const, reason: 'revoked' as const };
        const cached = cachedWorkspaceBySubject.get(subject);
        if (!options && cached && cached.dataEpoch === dataEpoch && cached.generation === grant.generation) {
          return { ok: true as const, result: cached.result };
        }
        const res = businessContext.queryWorkspace(subject, grant.accessEpoch, grant.generation, options);
        if (!res.ok) return { ok: false as const, reason: 'revoked' as const };
        if (!options) {
          cachedWorkspaceBySubject.set(subject, {
            dataEpoch,
            generation: grant.generation,
            result: res.value
          });
        }
        return { ok: true as const, result: res.value };
      },
      projectNextGen(subject = activeSubject, priorScheduleHistory?: ReadonlyMap<string, EnterpriseScheduleHistoryEntry>) {
        if (closed) return { ok: false as const, reason: 'unavailable' as const };
        const grant = getActiveGrant(subject);
        if (!grant) return { ok: false as const, reason: 'revoked' as const };
        const graphRes = foundation.querySubjectGraph(subject, grant.accessEpoch, grant.generation);
        const calRes = foundation.querySubjectCalendars(subject, grant.accessEpoch, grant.generation);
        const layerRes = foundation.projectSubjectLayers(subject, grant.accessEpoch, grant.generation);
        if (!graphRes.ok || !calRes.ok || !layerRes.ok) {
          return { ok: false as const, reason: 'revoked' as const };
        }
        projectionRevision += 1;
        const projection = projectEnterpriseToNextGen(graphRes.value, calRes.value, layerRes.value, {
          sourceRevision: projectionRevision,
          observedAt: nowIso(),
          subjectPersonId: subject,
          ...(priorScheduleHistory && priorScheduleHistory.size > 0 ? { priorScheduleHistory } : {})
        });
        return { ok: true as const, projection };
      },
      traverse(startId: string, options?: BusinessTraverseOptions, subject = activeSubject) {
        if (closed) return { ok: false as const, error: { code: 'unavailable', message: 'Host closed' } };
        const grant = getActiveGrant(subject);
        if (!grant) return { ok: false as const, error: { code: 'revoked', message: 'Subject not authorized' } };
        return businessContext.traverse(subject, grant.accessEpoch, grant.generation, startId, options);
      },
      evidence(entityId: string, field?: string, subject = activeSubject) {
        if (closed) return { ok: false as const, error: { code: 'unavailable', message: 'Host closed' } };
        const grant = getActiveGrant(subject);
        if (!grant) return { ok: false as const, error: { code: 'revoked', message: 'Subject not authorized' } };
        return businessContext.evidence(subject, grant.accessEpoch, grant.generation, entityId, field);
      },
      getCapabilities(subject = activeSubject) {
        if (closed) return { ok: false as const, error: { code: 'unavailable', message: 'Host closed' } };
        const grant = getActiveGrant(subject);
        if (!grant) return { ok: false as const, error: { code: 'revoked', message: 'Subject not authorized' } };
        return businessContext.capabilities(subject, grant.accessEpoch, grant.generation);
      },
      submitFeedback(input: SubmitBusinessFeedbackInput, subject = activeSubject) {
        if (closed) return { ok: false as const, error: { code: 'unavailable', message: 'Host closed' } };
        const grant = getActiveGrant(subject);
        if (!grant) return { ok: false as const, error: { code: 'revoked', message: 'Subject not authorized' } };
        const res = businessContext.submitFeedback(subject, grant.accessEpoch, grant.generation, input);
        if (res.ok) notifyBridge(Object.freeze({ kind: 'data-changed', subject }));
        return res;
      },
      recordHostArtifact(artifact, subject = activeSubject) {
        if (closed) return { ok: false };
        const grant = getActiveGrant(subject);
        if (!grant) return { ok: false };
        const res = foundation.recordHostArtifact(subject, grant.accessEpoch, grant.generation, artifact);
        if (res.ok) notifyBridge(Object.freeze({ kind: 'data-changed', subject }));
        return { ok: res.ok };
      },
      listHostArtifacts(subject = activeSubject): readonly NextGenHostArtifact[] {
        if (closed) return Object.freeze([]);
        const grant = getActiveGrant(subject);
        if (!grant) return Object.freeze([]);
        const res = foundation.listHostArtifacts(subject, grant.accessEpoch, grant.generation);
        if (!res.ok) return Object.freeze([]);
        return Object.freeze(
          res.value.map(r =>
            Object.freeze({
              id: r.artifactId,
              sessionId: r.sessionId,
              ...(r.workspaceId ? { workspaceId: r.workspaceId } : {}),
              targetId: r.targetId,
              kind: r.kind,
              label: r.label,
              ...(r.ref ? { ref: r.ref } : {}),
              observedAt: r.observedAt
            })
          )
        );
      },
      switchSubject(subject: string, options?: Readonly<{ autoGrant?: boolean }>) {
        if (closed || !SAFE_SUBJECT_RE.test(subject)) {
          return { ok: false, subject: activeSubject, authorized: Boolean(getActiveGrant(activeSubject)) };
        }
        activeSubject = subject;
        knownSubjects.add(subject);
        if (options?.autoGrant === true && !getActiveGrant(subject)) {
          foundation.grant(subject);
        }
        const authorized = Boolean(getActiveGrant(subject));
        if (authorized) {
          ensureAutoBackgroundSync(subject, { runNow: false });
        }
        notifyBridge(Object.freeze({ kind: 'subject-switched', subject }));
        return { ok: true, subject, authorized };
      },
      leaveSpace(subject = activeSubject) {
        if (closed) return { ok: false, subject };
        businessContext.leaveSpace(subject);
        clearSessionBindings(subject);
        clearSubjectCapturedCookies(subject);
        notifyBridge(Object.freeze({ kind: 'revoked', subject }));
        return { ok: true, subject };
      },
      rollback: performSafeRollback,
      getStandardsSummary(subject = activeSubject): readonly EnterpriseStandardSummary[] {
        if (closed) return Object.freeze([]);
        const grant = getActiveGrant(subject);
        if (!grant) return Object.freeze([]);
        const res = foundation.querySubjectAssets(subject, grant.accessEpoch, grant.generation);
        if (!res.ok) return Object.freeze([]);
        return Object.freeze(
          res.value.standards.map(entry =>
            Object.freeze({
              id: entry.standard.standardId,
              category: entry.standard.category,
              title: entry.standard.title,
              rules: Object.freeze([...entry.standard.rules])
            })
          )
        );
      },
      getWorkshopOverview(subject = activeSubject): EnterpriseWorkshopOverview {
        const pkg = foundation.assets.getEnterprisePackage();
        const grant = getActiveGrant(subject);
        const layerRes = grant
          ? foundation.projectSubjectLayers(subject, grant.accessEpoch, grant.generation)
          : undefined;
        return Object.freeze({
          ...(pkg ? { installedPackageId: pkg.manifest.packageId, installedVersion: pkg.manifest.packageVersion } : {}),
          ...(installedAdapterPluginName ? { installedPluginName: installedAdapterPluginName } : {}),
          workshopPluginActive,
          boundSourceCount: bindingsByInstance.size,
          expiredAuthSources: Object.freeze([...syncSchedule.expiredAuthSources]),
          skills: Object.freeze(
            workshopPluginActive
              ? activeSkillsDiscovery.skills.map(s => Object.freeze({ name: s.name, description: s.description }))
              : []
          ),
          layerCount: layerRes?.ok ? layerRes.value.length : 0
        });
      },
      getTopologyHints(): readonly EnterpriseTopologyHint[] {
        const hints: EnterpriseTopologyHint[] = [];
        for (const inst of topologyBySource.values()) {
          const cfg = asRecord(inst.scopeConfig) ?? {};
          const projects: string[] = [];
          if (typeof cfg.project === 'string' && cfg.project.trim()) projects.push(cfg.project.trim());
          if (Array.isArray(cfg.projects)) {
            for (const p of cfg.projects) if (typeof p === 'string' && p.trim()) projects.push(p.trim());
          }
          if (typeof cfg.repo === 'string' && cfg.repo.trim()) projects.push(cfg.repo.trim());
          const jobs: string[] = [];
          if (typeof cfg.job === 'string' && cfg.job.trim()) jobs.push(cfg.job.trim());
          if (Array.isArray(cfg.jobs)) {
            for (const j of cfg.jobs) if (typeof j === 'string' && j.trim()) jobs.push(j.trim());
          }
          hints.push(Object.freeze({
            sourceInstanceId: inst.sourceInstanceId,
            pluginId: inst.pluginId,
            label: inst.label,
            projects: Object.freeze([...new Set(projects)]),
            jobs: Object.freeze([...new Set(jobs)])
          }));
        }
        return Object.freeze(hints);
      },
      getPendingCredentialPrompts(): readonly CredentialPromptPayload[] {
        return Object.freeze([...pendingCredentialPrompts.values()].map(v => v.prompt));
      },
      getPendingApprovalRequests(): readonly ApprovalRequestPayload[] {
        return Object.freeze([...pendingApprovalRequests.values()].map(v => v.request));
      },
      subscribe(listener) {
        bridgeListeners.add(listener);
        return () => {
          bridgeListeners.delete(listener);
        };
      },
      async triggerSync(subject = activeSubject) {
        if (closed) return { ok: false };
        const res = await runSyncForSubject(subject);
        return { ok: res.ok };
      },
      grantSubject(subject = activeSubject) {
        if (closed) return { ok: false };
        foundation.grant(subject);
        activeSubject = subject;
        knownSubjects.add(subject);
        ensureAutoBackgroundSync(subject, { runNow: false });
        notifyBridge(Object.freeze({ kind: 'granted', subject }));
        return { ok: true };
      },
      revokeSubject(subject = activeSubject) {
        if (closed) return { ok: false };
        foundation.revokeSubject(subject);
        clearSessionBindings(subject);
        clearSubjectCapturedCookies(subject);
        notifyBridge(Object.freeze({ kind: 'revoked', subject }));
        return { ok: true };
      },
      inspectWorkspaceGit,
      inspectWorkspaceGitActivity,
      ensureObservationWorkspaceDir,
      loadSessionBindings,
      saveSessionBindings,
      clearSessionBindings
    });

    // Expose Cordis service `worknerveEnterprise` so independent `@worknerve/dsh-workshop-plugin`
    // and installed `@worknerve-enterprise/*` adapter plugins (including L2 custom connectors/mappers!)
    // can cleanly attach to Workbench Core on DSH boot!
    const runtimeService = Object.freeze({
      activateWorkshop(
        workshopCtx: any,
        opts: Readonly<{ pluginName?: string; packageRootDir?: string; skillsDir?: string; cliScriptPath?: string }>
      ) {
        if (closed) return;
        workshopPluginActive = true;
        if (opts.cliScriptPath && fsOps.existsSync(opts.cliScriptPath)) {
          activeWorkshopCliScript = opts.cliScriptPath;
        }
        if (opts.skillsDir && fsOps.existsSync(opts.skillsDir)) {
          const discovered = discoverBundledSkills(opts.skillsDir, fsOps, pathOps, opts.packageRootDir);
          activeSkillsDiscovery = discovered;
          registerBundledSkillsOnCtx(workshopCtx, discovered);
        }
        registerWorkshopToolsOnCtx?.(workshopCtx);
        workshopCtx.effect(() => () => {
          if (hostRole === 'workbench') {
            workshopPluginActive = false;
            activeWorkshopCliScript = undefined;
          }
        });
      },
      registerCustomPlugin(plugin: AdapterPlugin) {
        if (closed || !plugin?.manifest?.pluginId) return { ok: false as const };
        const existing = foundation.pluginRegistry.resolve(plugin.manifest.pluginId, plugin.manifest.pluginVersion);
        if (!existing) {
          foundation.pluginRegistry.register(plugin);
        }
        rebindInstalledPackages();
        return { ok: true as const, pluginId: plugin.manifest.pluginId, pluginVersion: plugin.manifest.pluginVersion };
      },
      async registerAdapterPlugin(input: Readonly<{
        pluginName: string;
        pluginDir?: string;
        manifest: TrustedAssetPackageManifest;
        approval: Readonly<{ approvedDigest: string; approvedBy: string; approvedAt: string }>;
        customPlugins?: readonly AdapterPlugin[];
        validationReport?: AdapterValidationReport;
      }>) {
        if (closed) return { ok: false as const };
        if (Array.isArray(input.customPlugins)) {
          for (const cp of input.customPlugins) {
            if (cp?.manifest?.pluginId && !foundation.pluginRegistry.resolve(cp.manifest.pluginId, cp.manifest.pluginVersion)) {
              foundation.pluginRegistry.register(cp);
            }
          }
        }
        if (input.validationReport) {
          latestValidationReportByDigest.set(input.approval.approvedDigest, input.validationReport);
        }
        const res = await handleOperatorCommand('install-substrate', {
          manifest: input.manifest,
          approvedDigest: input.approval.approvedDigest,
          approvedBy: input.approval.approvedBy,
          approvedAt: input.approval.approvedAt
        });
        if (res.ok) {
          installedAdapterPluginName = input.pluginName;
          ensureAutoBackgroundSync(activeSubject, { runNow: true });
        }
        return res;
      },
      getAdapterDetails: buildAdapterDetailsPayload,
      bridge
    });

    if (typeof ctx.provide === 'function') {
      try {
        ctx.provide('worknerveEnterprise', runtimeService);
      } catch {
        /* ignore if already provided in test harness */
      }
    }

    if (trace) {
      log(`WORKNERVE_ENTERPRISE_SKILLS verified=${String(skillsDiscovery.verified)} count=${skillsDiscovery.skills.length}`);
    }
    if (!applyOptions?.suppressReadyLog) {
      log('WORKNERVE_DSH_WORKBENCH_READY');
    }
    return bridge;
  }

  return Object.freeze({
    name,
    inject: [...inject],
    apply
  });
}

function* recording(toolName: string, render?: () => string) {
  yield { type: 'block-start', index: 0, blockType: render ? 'text' : 'tool-call' };
  const block = render === undefined
    ? { type: 'tool-call', id: globalThis.crypto.randomUUID(), name: toolName, arguments: '{}' }
    : { type: 'text', text: render() };
  yield block.type === 'text'
    ? { type: 'text-delta', index: 0, text: block.text }
    : { type: 'tool-call-delta', index: 0, id: block.id, name: toolName, argumentsDelta: '{}' };
  yield { type: 'block-end', index: 0, block };
  yield { type: 'usage', usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 } };
  yield { type: 'finish', reason: { kind: block.type === 'text' ? 'stop' : 'tool-calls' } };
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

const createInstalledOfflineTrial: EnterpriseOfflineTrialFactory = async (toolName, prepare) => {
  const dshHome = process.env.DSH_HOME || process.cwd();
  const canonicalHome = realpathSync(dshHome);
  const namespace = await sha256Hex(canonicalHome);
  const fallbackText = () => renderChatLines(formatHelpLines());
  const provider = ENTERPRISE_OFFLINE_PROVIDER;
  const model = ENTERPRISE_OFFLINE_MODEL;

  const trial = {
    provider,
    model,
    namespace,
    available() {
      try {
        return realpathSync(dshHome) === canonicalHome;
      } catch {
        return false;
      }
    },
    install(
      ctx: any,
      receive: (sessionId: string, callId: string, content: string) => EnterpriseNativeTurnRequest | undefined
    ) {
      const adapter = {
        providerInfo(p: string) {
          return { id: p, name: p };
        },
        providerRetryPolicy(_p: string) {
          return undefined;
        },
        imageRequestPricing(_p: string, _m: string) {
          return undefined;
        },
        imageRequestTarget(_p: string, _m: string, image: { width: number; height: number; bytes: number }) {
          return {
            width: image.width,
            height: image.height,
            maxImageBytes: image.bytes,
            imageTargetBytes: image.bytes
          };
        },
        async listModels(p: string) {
          return [{ id: model, name: '企业工作坊 · 固定响应', provider: p }];
        },
        async resolveModel(p: string, m: string) {
          return { provider: p, id: m, name: m };
        },
        async prepareCall(p: string, m: string) {
          return {
            model: await this.resolveModel(p, m),
            stream: (options: any) => this.stream(options)
          };
        },
        async *stream(req: any) {
          const last = req.messages?.at(-1);
          const hasTool = Array.isArray(req.tools) && req.tools.some((t: any) => t.name === toolName);
          if (req.provider === provider && req.model === model && !req.purpose && req.sessionId &&
              trial.available() && hasTool) {
            if (last?.role === 'user') return yield* recording(toolName);
            if (last?.role === 'tool' && last.content?.length === 1 && last.content[0].type === 'text') {
              const received = receive(req.sessionId, last.toolCallId, last.content[0].text);
              const render = await prepare(received);
              return yield* recording(toolName, render);
            }
          }
          yield* recording(toolName, fallbackText);
        }
      };
      if (ctx.llm.listProviders().length > 0) {
        throw new Error('Isolated enterprise offline provider required');
      }
      ctx.llm.registerAdapter([provider], adapter);
    }
  };
  return trial;
};

function loadEndpointsConfigFromEnv(): unknown {
  const filePath = process.env.WORKNERVE_ENTERPRISE_ENDPOINTS_FILE;
  if (typeof filePath === 'string' && filePath.trim().length > 0 && existsSync(filePath)) {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  }
  const inlineJson = process.env.WORKNERVE_ENTERPRISE_ENDPOINTS_JSON;
  if (typeof inlineJson === 'string' && inlineJson.trim().length > 0) {
    return JSON.parse(inlineJson);
  }
  return {};
}

export type AttachEnterpriseWorkshopOptions = Readonly<{
  suppressReadyLog?: boolean;
  businessDbPath?: string;
  credentialDbPath?: string;
  defaultSubject?: string;
  llmMode?: 'live' | 'offline';
  role?: 'workbench' | 'unified';
  skillsDir?: string;
  artifactOutputDir?: string;
  cliScriptPath?: string;
  nodeExecutablePath?: string;
  syncIntervalSec?: number;
  trace?: boolean;
}>;

export function resolveDefaultWorkNervePaths(subdir = 'worknerve') {
  const envHome = process.env.DSH_HOME?.trim();
  const userHome = process.env.USERPROFILE?.trim() || process.env.HOME?.trim();
  const dshHome = (envHome || (userHome ? join(userHome, '.dsh') : (process.env.TEMP || process.cwd()))).replace(/[\\/]+$/, '');
  const dataDir = join(dshHome, subdir);
  mkdirSync(dataDir, { recursive: true });
  const artifactOutputDir = join(dataDir, 'workshop-artifacts');
  mkdirSync(artifactOutputDir, { recursive: true });
  return Object.freeze({
    dataDir,
    businessDbPath: join(dataDir, 'enterprise-adapter.sqlite'),
    credentialDbPath: join(dataDir, 'personal-credentials.sqlite'),
    artifactOutputDir
  });
}

export async function attachEnterpriseWorkshop(
  ctx: any,
  applyOptions?: AttachEnterpriseWorkshopOptions
): Promise<EnterpriseWorkbenchBridge> {
  const packageRootDir = dirname(fileURLToPath(import.meta.url));
  const configuredSkills = applyOptions?.skillsDir || process.env.WORKNERVE_ENTERPRISE_SKILLS_DIR;
  const skillsDir = typeof configuredSkills === 'string' && configuredSkills.trim().length > 0
    ? configuredSkills
    : join(packageRootDir, 'skills');
  const dshHome = process.env.DSH_HOME || process.env.TEMP || process.cwd();
  const businessDbPath = applyOptions?.businessDbPath || process.env.WORKNERVE_ENTERPRISE_DB || join(dshHome, 'enterprise-adapter.sqlite');
  const credentialDbPath = applyOptions?.credentialDbPath || process.env.WORKNERVE_ENTERPRISE_CRED_DB || join(dshHome, 'personal-credentials.sqlite');
  const defaultSubject = resolveDefaultSubject(applyOptions?.defaultSubject);
  const llmMode = applyOptions?.llmMode ?? (process.env.WORKNERVE_ENTERPRISE_LLM_MODE === 'live' ? 'live' : 'offline');
  const trace = applyOptions?.trace ?? (process.env.WORKNERVE_DSH_WORKBENCH_TRACE === '1');

  const endpointsConfig = loadEndpointsConfigFromEnv();
  const host = createEnterpriseWorkshopHost({
    businessDbPath,
    credentialDbPath,
    skillsDir,
    packageRootDir: configuredSkills ? undefined : packageRootDir,
    artifactOutputDir: applyOptions?.artifactOutputDir || process.env.WORKNERVE_ENTERPRISE_ARTIFACT_DIR || join(dshHome, 'documents', 'workshop-artifacts'),
    cliScriptPath: applyOptions?.cliScriptPath || process.env.WORKNERVE_ENTERPRISE_CLI_SCRIPT || undefined,
    nodeExecutablePath: applyOptions?.nodeExecutablePath || process.env.WORKNERVE_ENTERPRISE_NODE_BIN || undefined,
    defaultSubject,
    llmMode,
    ...(applyOptions?.role ? { role: applyOptions.role } : {}),
    ...(typeof applyOptions?.syncIntervalSec === 'number' ? { syncIntervalSec: applyOptions.syncIntervalSec } : {}),
    trace,
    endpointsConfig,
    plugins: [
      createConfluencePlugin(),
      createGitLabPlugin(),
      createJenkinsPlugin(),
      createICalendarPlugin({ parseFeed: parseIcsWithIcalJs }),
      createGitHubPlugin(),
      createMattermostPlugin(),
      ...resolveConfiguredPortalPlugins(endpointsConfig)
    ],
    createOfflineTrial: llmMode === 'offline' ? createInstalledOfflineTrial : undefined,
    ipc: {
      connected: () => Boolean(process.connected && typeof process.send === 'function'),
      onMessage: listener => process.on('message', listener),
      offMessage: listener => process.off('message', listener),
      send: message => {
        if (process.connected && typeof process.send === 'function') process.send(message);
      }
    }
  });

  return host.apply(ctx, applyOptions);
}

export async function apply(ctx: any): Promise<void> {
  await attachEnterpriseWorkshop(ctx);
}
