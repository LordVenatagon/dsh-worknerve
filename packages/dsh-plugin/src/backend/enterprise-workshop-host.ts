import {
  ADAPTER_SDK_VERSION,
  findForbiddenSecretPath,
  isValidSha256Digest,
  validateAssetPackageManifest,
  type AdapterCapabilityKey,
  type AdapterPlugin,
  type AdapterResult,
  type CodeActivityCandidate,
  type CorrelationRelationType,
  type DeliveryRecordCandidate,
  type LinkHint,
  type MappingOutput,
  type NormalizedEntityKind,
  type ReadRequest,
  type RequirementCandidate,
  type SemanticMapper,
  type SourceConnector,
  type SourceTopologyInstance,
  type TaskCandidate,
  type TrustedAssetPackageManifest
} from '@worknerve/contracts/adapter-sdk';
import type { VerifiedSession } from '@worknerve/contracts/nextgen';
import { registerTurnTool } from './native-agent.ts';

// Formal DSH Host plugin for the Enterprise Adapter Foundation & Workshop
// (ADR-0005). Keeps all package-level imports strictly within contracts and
// sibling backend files so architecture-check passes cleanly; runtime Node,
// SQLite/WAL, and public plugin dependencies are wired by the build entry in
// scripts/build-dsh-plugin.mjs (or injected directly in unit tests).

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
export const enterpriseBasePath = '/__worknerve_enterprise';
export const ENTERPRISE_OFFLINE_PROVIDER = 'worknerve-enterprise-tape';
export const ENTERPRISE_OFFLINE_MODEL = 'fixed-responses';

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
  | 'onboarding'
  | 'check'
  | 'sync'
  | 'help';

export type EnterpriseIntent = Readonly<{ action: EnterpriseIntentAction }>;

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

export type HttpOperationEndpointLike = Readonly<{
  method: 'GET' | 'POST';
  baseUrl: string;
  buildRequest: (params: Readonly<Record<string, unknown>>) => Readonly<{
    path: string;
    body?: string;
    contentType?: string;
  }>;
  tokenHeader?: 'private-token' | 'bearer' | 'basic';
  responseKind?: 'json' | 'text';
}>;

export type ResolvedRelationLike = Readonly<{
  relationId: string;
  status: 'confirmed' | 'candidate';
  relationType: CorrelationRelationType;
  fromKind: NormalizedEntityKind;
  fromId: string;
  toKind: NormalizedEntityKind;
  toId?: string;
  candidateTargetIds?: readonly string[];
  ruleId: string;
  matchMode: LinkHint['matchMode'];
  rawValue: string;
  evidenceRefs: readonly string[];
}>;

export type MultiHopChainLike = Readonly<{
  fromKind: NormalizedEntityKind;
  fromId: string;
  toKind: NormalizedEntityKind;
  toId: string;
  hops: readonly Readonly<{
    relationId: string;
    fromKind: NormalizedEntityKind;
    fromId: string;
    toKind: NormalizedEntityKind;
    toId: string;
    relationType: CorrelationRelationType;
    ruleId: string;
  }>[];
  evidenceRefs: readonly string[];
}>;

export type CorrelationSnapshotLike = Readonly<{
  requirements: readonly RequirementCandidate[];
  tasks: readonly TaskCandidate[];
  standaloneTasks: readonly TaskCandidate[];
  codeActivities: readonly CodeActivityCandidate[];
  deliveryRecords: readonly DeliveryRecordCandidate[];
  relations: readonly ResolvedRelationLike[];
  unresolvedHints: readonly LinkHint[];
  chains: readonly MultiHopChainLike[];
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
  relations: readonly ResolvedRelationLike[];
  unresolvedHints: readonly LinkHint[];
  chains: readonly MultiHopChainLike[];
  multiHopChains: readonly MultiHopChainSummary[];
  candidateAmbiguities: readonly ResolvedRelationLike[];
}>;

export type SubjectGrantInfoLike = Readonly<{
  subject: string;
  active: boolean;
  accessEpoch: string;
  generation: string;
  accessEpochNumber?: number;
  generationNumber?: number;
}>;

export type InstalledPackageSummaryLike = Readonly<{
  scope: 'enterprise' | 'system';
  slotKey: string;
  packageId: string;
  packageVersion: string;
  systemId?: string;
  digest: string;
  approvedBy: string;
  approvedAt: string;
  installedAt: string;
  manifest: TrustedAssetPackageManifest;
}>;

export type PersistedCheckpointLike = Readonly<{
  subject: string;
  sourceInstanceId: string;
  capability: string;
  cursor: string;
  updatedAt: string;
}>;

export type PersistedAssetHistoryLike = Readonly<{
  digest: string;
  scope: 'enterprise' | 'system';
  slotKey: string;
  packageId: string;
  packageVersion: string;
  approvedBy: string;
  approvedAt: string;
  knownBad: boolean;
  revoked: boolean;
}>;

export type LocalCredentialStatusLike = Readonly<{
  mode: 'token' | 'browser-session';
  valid: boolean;
  expiresAt?: string;
}>;

export type StoredPersonalCredentialLike =
  | Readonly<{ mode: 'token'; secret: string }>
  | Readonly<{ mode: 'browser-session'; cookieHeader: string; expiresAt: string }>;

export type BoundSourceInstanceLike = Readonly<{
  instanceId: string;
  sourceInstanceId: string;
  capability: Readonly<{ key: AdapterCapabilityKey }>;
  plugin: AdapterPlugin;
  authMode: SourceTopologyInstance['authMode'];
  allowedHosts: readonly string[];
  allowedOperations: readonly string[];
  targetPlatformVersion?: string;
}>;

export type PersistentFoundationLike = Readonly<{
  pluginRegistry: Readonly<{
    resolve(pluginId: string, pluginVersion: string): AdapterPlugin | undefined;
    list(): readonly Readonly<{ pluginId: string; pluginVersion: string }>[];
  }>;
  assets: Readonly<{
    getEnterprisePackage(): Readonly<{
      digest: string;
      approval?: Readonly<{ approvedDigest?: string; approvedBy: string; approvedAt: string }>;
      approvedBy?: string;
      approvedAt?: string;
      manifest: TrustedAssetPackageManifest;
    }> | undefined;
    getSystemPackage(systemId: string): Readonly<{
      digest: string;
      approval?: Readonly<{ approvedDigest?: string; approvedBy: string; approvedAt: string }>;
      approvedBy?: string;
      approvedAt?: string;
      manifest: TrustedAssetPackageManifest;
    }> | undefined;
  }>;
  installAssetPackage(
    manifest: TrustedAssetPackageManifest,
    approval: Readonly<{ approvedDigest: string; approvedBy: string; approvedAt: string }>
  ): Promise<AdapterResult<Readonly<{
    installed: Readonly<{
      digest: string;
      approval?: Readonly<{ approvedDigest?: string; approvedBy: string; approvedAt: string }>;
      approvedBy?: string;
      approvedAt?: string;
      manifest: TrustedAssetPackageManifest;
    }>;
    revisionImpact?: unknown;
  }>>>;
  bindTopologyInstance(
    topology: SourceTopologyInstance,
    capabilityKey: AdapterCapabilityKey
  ): AdapterResult<BoundSourceInstanceLike>;
  checkInstanceConnection(params: Readonly<{
    subject: string;
    accessEpoch: string;
    generation: string;
    binding: BoundSourceInstanceLike;
    runId: string;
    scopeKey: string;
    signal: AbortSignal;
  }>): Promise<AdapterResult<Readonly<{
    status: 'ok' | 'degraded';
    accountRef?: string;
    serverVersion?: string;
    targetPlatformVersion?: string;
    versionDrift?: boolean;
    limitations?: readonly string[];
  }>>>;
  syncInstancePage(params: Readonly<{
    subject: string;
    accessEpoch: string;
    generation: string;
    binding: BoundSourceInstanceLike;
    request: ReadRequest;
    runId: string;
    scopeKey: string;
    signal: AbortSignal;
  }>): Promise<AdapterResult<Readonly<{
    mapped: MappingOutput;
    coverage: 'complete' | 'partial' | 'unknown';
    candidateCheckpoint?: string;
  }>>>;
  querySubjectGraph(
    subject: string,
    accessEpoch: string,
    generation: string
  ): AdapterResult<CorrelationSnapshotLike>;
  querySubjectAssets(
    subject: string,
    accessEpoch: string,
    generation: string
  ): AdapterResult<Readonly<Record<string, unknown>>>;
  grant(subject: string): Readonly<{ accessEpoch: string; generation: string }>;
  revokeSubject(subject: string): void;
  getGrant(subject: string): SubjectGrantInfoLike | undefined;
  listGrants(): readonly SubjectGrantInfoLike[];
  setCredential(subject: string, sourceInstanceId: string, credential: StoredPersonalCredentialLike): void;
  clearCredential(subject: string, sourceInstanceId: string): void;
  listCredentialStatus(subject: string): Readonly<Record<string, LocalCredentialStatusLike>>;
  getCheckpoint(subject: string, sourceInstanceId: string, capability: string): PersistedCheckpointLike | undefined;
  listCheckpoints(subject?: string): readonly PersistedCheckpointLike[];
  listInstalledPackages(): readonly InstalledPackageSummaryLike[];
  listAssetHistory(): readonly PersistedAssetHistoryLike[];
  markDigestKnownBad(digest: string, options?: Readonly<{ revoked?: boolean }>): boolean;
  close(): void;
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

export type EnterpriseWorkshopHostDeps = Readonly<{
  businessDbPath: string;
  credentialDbPath: string;
  skillsDir: string;
  packageRootDir?: string;
  defaultSubject?: string;
  llmMode?: 'offline' | 'live';
  trace?: boolean;
  endpointsConfig?: unknown;
  plugins: readonly AdapterPlugin[];
  fsOps: HostFsOps;
  pathOps: HostPathOps;
  openFoundation: (options: Readonly<{
    businessDbPath: string;
    credentialDbPath: string;
    plugins: readonly AdapterPlugin[];
    endpoints: Readonly<Record<string, HttpOperationEndpointLike>>;
  }>) => Promise<PersistentFoundationLike>;
  buildMemberOnboardingChecklist: (
    installedManifest: TrustedAssetPackageManifest,
    localCapabilities?: Readonly<{
      configuredCredentials?: Readonly<Record<string, LocalCredentialStatusLike>>;
      cliTools?: Readonly<Record<string, Readonly<{ available: boolean; authenticated?: boolean; accountRef?: string; version?: string }>>>;
    }>
  ) => Readonly<Record<string, unknown>>;
  planWorkshopUpdate: (
    previousManifest: TrustedAssetPackageManifest,
    nextManifest: TrustedAssetPackageManifest
  ) => Readonly<Record<string, unknown>>;
  validateSafeRollback: (
    targetDigest: string,
    history: readonly Readonly<{
      packageId: string;
      packageVersion: string;
      digest: string;
      approvedBy: string;
      approvedAt: string;
      revoked?: boolean;
      brokenInterpretation?: boolean;
    }>[],
    knownBadDigests: ReadonlySet<string>,
    options?: Readonly<{ currentDigest?: string; requiredPackageId?: string }>
  ) => Readonly<Record<string, unknown>>;
  createOfflineTrial?: EnterpriseOfflineTrialFactory;
  ipc?: EnterpriseIpcChannel;
  nowIso?: () => string;
  log?: (line: string) => void;
}>;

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

function buildDeclarativeEndpoint(spec: DeclarativeEndpointSpec): HttpOperationEndpointLike {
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
): Record<string, HttpOperationEndpointLike> {
  const out: Record<string, HttpOperationEndpointLike> = {};
  if (spec.pluginId === 'public.gitlab') {
    const tokenHeader = spec.tokenHeader ?? 'private-token';
    out[`${sourceInstanceId}::gitlab.version.read`] = buildDeclarativeEndpoint({
      method: 'GET', baseUrl: spec.baseUrl, tokenHeader, path: '/api/v4/version'
    });
    out[`${sourceInstanceId}::gitlab.branches.list`] = buildDeclarativeEndpoint({
      method: 'GET', baseUrl: spec.baseUrl, tokenHeader,
      pathTemplate: '/api/v4/projects/{project}/repository/branches?page={page}'
    });
    out[`${sourceInstanceId}::gitlab.merge_requests.list`] = buildDeclarativeEndpoint({
      method: 'GET', baseUrl: spec.baseUrl, tokenHeader,
      pathTemplate: '/api/v4/projects/{project}/merge_requests'
    });
    out[`${sourceInstanceId}::gitlab.commits.list`] = buildDeclarativeEndpoint({
      method: 'GET', baseUrl: spec.baseUrl, tokenHeader,
      pathTemplate: '/api/v4/projects/{project}/repository/commits'
    });
  } else if (spec.pluginId === 'public.jenkins') {
    const tokenHeader = spec.tokenHeader ?? 'basic';
    out[`${sourceInstanceId}::jenkins.info.read`] = buildDeclarativeEndpoint({
      method: 'GET', baseUrl: spec.baseUrl, tokenHeader, path: '/api/json?tree=mode,jobs[name]'
    });
    out[`${sourceInstanceId}::jenkins.job.builds.list`] = buildDeclarativeEndpoint({
      method: 'GET', baseUrl: spec.baseUrl, tokenHeader,
      pathTemplate: '/job/{job}/api/json?tree=name,builds[number,result,building,timestamp,actions[_class,lastBuiltRevision[SHA1,branch[name]],parameters[name,value]]]'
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
): Readonly<Record<string, HttpOperationEndpointLike>> {
  const compiled: Record<string, HttpOperationEndpointLike> = {};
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
      supportedAuthModes: Object.freeze(['browser-session'] as const),
      operations: Object.freeze([
        {
          key: reqOpKey,
          method: 'POST' as const,
          readOnly: true as const,
          description: 'Read-only POST query for self-built requirements'
        },
        {
          key: todoOpKey,
          method: 'POST' as const,
          readOnly: true as const,
          description: 'Read-only POST query for linked & standalone todos'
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
          const res = await port.read(reqOpKey, { page, pageSize }, ctx.signal);
          if (!res.ok) return res;
          const payload = asRecord(res.value);
          const body = asRecord(payload?.data) ?? payload;
          const items = Array.isArray(body?.items) ? body.items : [];
          return {
            ok: true as const,
            value: Object.freeze({
              observations: Object.freeze(items.map((item: any) => Object.freeze({
                source: Object.freeze({
                  sourceInstanceId: ctx.sourceInstanceId,
                  resourceType: 'portal.requirement',
                  externalId: String(item.reqNo)
                }),
                record: Object.freeze({ ...item })
              }))),
              ...(body?.hasMore ? { nextPageToken: String(page + 1) } : {}),
              coverage: (body?.hasMore ? 'partial' : 'complete') as 'partial' | 'complete',
              ...(!body?.hasMore ? { candidateCheckpoint: `portal-req:p${page}:${ctx.observedAt}` } : {})
            })
          };
        }
        if (req.capabilityKey === 'tasks.read') {
          const res = await port.read(todoOpKey, { page, pageSize }, ctx.signal);
          if (!res.ok) return res;
          const payload = asRecord(res.value);
          const body = asRecord(payload?.data) ?? payload;
          const items = Array.isArray(body?.items) ? body.items : [];
          return {
            ok: true as const,
            value: Object.freeze({
              observations: Object.freeze(items.map((item: any) => Object.freeze({
                source: Object.freeze({
                  sourceInstanceId: ctx.sourceInstanceId,
                  resourceType: 'portal.todo',
                  externalId: String(item.todoNo)
                }),
                record: Object.freeze({ ...item })
              }))),
              ...(body?.hasMore ? { nextPageToken: String(page + 1) } : {}),
              coverage: (body?.hasMore ? 'partial' : 'complete') as 'partial' | 'complete',
              ...(!body?.hasMore ? { candidateCheckpoint: `portal-todo:p${page}:${ctx.observedAt}` } : {})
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
          if (obs.source.resourceType === 'portal.requirement') {
            const statusCode = Number(rec.statusCode);
            const state = statusCode === 90
              ? { phase: 'released', completion: 'complete' as const, sourceState: String(statusCode) }
              : statusCode === 30
                ? { phase: 'testing', completion: 'not-complete' as const, sourceState: String(statusCode) }
                : { phase: 'developing', completion: 'not-complete' as const, sourceState: String(statusCode) };
            requirements.push(Object.freeze({
              kind: 'work.requirement' as const,
              id: String(rec.id),
              displayId: String(rec.reqNo),
              title: String(rec.title),
              state: Object.freeze(state),
              ...(typeof rec.plannedDate === 'string' && rec.plannedDate ? { plannedDate: rec.plannedDate } : {}),
              ...(typeof rec.owner === 'string' && rec.owner ? { ownerRef: rec.owner } : {}),
              source: obs.source,
              evidenceRefs: Object.freeze([`portal:${obs.source.sourceInstanceId}:req:${String(rec.reqNo)}`]),
              groupKey: 'req-status'
            }));
          } else if (obs.source.resourceType === 'portal.todo') {
            const statusCode = Number(rec.statusCode);
            const state = statusCode === 90
              ? { phase: 'done', completion: 'complete' as const, sourceState: String(statusCode) }
              : { phase: 'in-progress', completion: 'not-complete' as const, sourceState: String(statusCode) };
            tasks.push(Object.freeze({
              kind: 'work.task' as const,
              id: String(rec.id),
              displayId: String(rec.todoNo),
              taskType: String(rec.todoType ?? 'TASK'),
              title: String(rec.title),
              state: Object.freeze(state),
              ...(typeof rec.reqNo === 'string' && rec.reqNo.length > 0 ? { requirementRef: rec.reqNo } : {}),
              ...(typeof rec.plannedDate === 'string' && rec.plannedDate ? { plannedDate: rec.plannedDate } : {}),
              ...(typeof rec.assignee === 'string' && rec.assignee ? { ownerRef: rec.assignee } : {}),
              source: obs.source,
              evidenceRefs: Object.freeze([`portal:${obs.source.sourceInstanceId}:todo:${String(rec.todoNo)}`]),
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
  snapshot: CorrelationSnapshotLike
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

export function formatStandardsLines(assets: Readonly<Record<string, unknown>>): readonly string[] {
  const standards = Array.isArray(assets.standards) ? assets.standards : [];
  const hints = Array.isArray(assets.consumptionHints) ? assets.consumptionHints : [];
  const cal = asRecord(assets.calendarPolicy);
  const lines = [`企业规范与策略（规范 ${standards.length} 项）`];
  for (const raw of standards) {
    const entry = asRecord(raw);
    if (!entry) continue;
    // ProjectedContextAssets.standards wraps each EnterpriseStandardSpec inside
    // LayeredStandardEntry (`{ sourceScope, packageId, packageVersion, standard }`).
    const std = asRecord(entry.standard) ?? entry;
    const rules = Array.isArray(std.rules) ? std.rules.join('；') : '';
    lines.push(`${String(std.title ?? std.standardId)} [${String(std.category ?? '')}]：${String(std.summary ?? '')}${rules ? ' · ' + rules : ''}`);
  }
  if (cal) {
    const precedence = Array.isArray(cal.precedence) ? cal.precedence.join(' > ') : '';
    lines.push(
      `企业日历策略：时区 ${String(cal.businessTimeZone ?? '')}，封网禁发=${String(cal.freezeBlocksRelease === true)}，优先级 ${precedence}`
    );
  }
  for (const raw of hints) {
    const hint = asRecord(raw);
    if (!hint) continue;
    lines.push(`语义提示 ${String(hint.label ?? hint.hintId)}：${String(hint.explanation ?? '')}`);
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

export function formatOnboardingLines(checklist: Readonly<Record<string, unknown>>): readonly string[] {
  const items = Array.isArray(checklist.items) ? checklist.items : [];
  const lines = [
    `成员接入引导（${String(checklist.packageId ?? '')}@${String(checklist.packageVersion ?? '')}，就绪 ${String(checklist.readyCount ?? 0)}/${String(checklist.totalDeclaredSources ?? items.length)}）`
  ];
  for (const raw of items) {
    const item = asRecord(raw);
    if (!item) continue;
    lines.push(
      `${String(item.sourceInstanceId)} [${String(item.authChannel)}/${String(item.status)}]：${String(item.actionRequired)} · ${String(item.guidance ?? '')}`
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
  const compiledEndpoints = compileDeclarativeEndpoints(deps.endpointsConfig);

  async function apply(ctx: any) {
    const foundation = await deps.openFoundation({
      businessDbPath: deps.businessDbPath,
      credentialDbPath: deps.credentialDbPath,
      plugins: deps.plugins,
      endpoints: compiledEndpoints
    });

    const skillsDiscovery = discoverBundledSkills(
      deps.skillsDir,
      deps.fsOps,
      deps.pathOps,
      deps.packageRootDir
    );

    let activeSubject = deps.defaultSubject || 'zhou';
    const bindingsByInstance = new Map<string, readonly BoundSourceInstanceLike[]>();
    const topologyBySource = new Map<string, SourceTopologyInstance>();
    const activeControllers = new Set<AbortController>();
    let opCounter = 0;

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
        for (const inst of pkg.manifest.topology) {
          topologyBySource.set(inst.sourceInstanceId, inst);
          const plugin = foundation.pluginRegistry.resolve(inst.pluginId, inst.pluginVersion);
          if (!plugin) continue;
          const allowedOps = new Set(inst.allowedOperations);
          const boundList: BoundSourceInstanceLike[] = [];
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

    // Register bundled 3 product skills provider if installed DSH exposes a skills service.
    // Cordis 4.2.0 throws synchronously when reading undeclared properties on `ctx`,
    // so read via `ctx.get?.('skills')` inside a safe guard instead of bare `ctx.skills`.
    let skillsService: any;
    try {
      skillsService = typeof ctx.get === 'function' ? ctx.get('skills') : ctx.skills;
    } catch {
      skillsService = undefined;
    }
    if (skillsService && typeof skillsService.registerProvider === 'function') {
      const skillProvider = Object.freeze({
        id: name,
        name,
        list: () => skillsDiscovery.skills,
        listSkills: () => skillsDiscovery.skills,
        get: (candidate: unknown) => {
          const targetName = typeof candidate === 'string'
            ? candidate
            : asNonEmptyString(asRecord(candidate)?.name);
          if (!targetName) return undefined;
          const content = readVerifiedBundledSkillFile(
            skillsDiscovery,
            targetName,
            'SKILL.md',
            deps.fsOps,
            deps.pathOps
          );
          if (content === undefined) return undefined;
          const meta = skillsDiscovery.skills.find(s => s.name === targetName);
          return Object.freeze({
            name: targetName,
            description: meta?.description ?? '',
            content
          });
        },
        read: (skillName: string) =>
          readVerifiedBundledSkillFile(skillsDiscovery, skillName, 'SKILL.md', deps.fsOps, deps.pathOps),
        getSkill: (skillName: string) =>
          readVerifiedBundledSkillFile(skillsDiscovery, skillName, 'SKILL.md', deps.fsOps, deps.pathOps),
        readReference: (skillName: string, relativePath: string) =>
          readVerifiedBundledSkillFile(skillsDiscovery, skillName, relativePath, deps.fsOps, deps.pathOps)
      });
      try {
        // Installed DSH `@deepseek-ai/dsh-skill` expects `registerProvider((control) => provider)`.
        const disposer = skillsService.registerProvider(() => skillProvider);
        if (typeof disposer === 'function') {
          ctx.effect(() => disposer);
        } else if (disposer && typeof disposer.dispose === 'function') {
          ctx.effect(() => () => disposer.dispose());
        }
      } catch {
        // Never abort Host activation if a host variant exposes an incompatible skills provider API.
      }
    }

    function getActiveGrant(subject: string): SubjectGrantInfoLike | undefined {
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
        checkpoints: Object.freeze(checkpoints)
      });
    }

    function buildOnboardingPayload(
      subject = activeSubject,
      cliTools?: Readonly<Record<string, Readonly<{ available: boolean; authenticated?: boolean; accountRef?: string; version?: string }>>>
    ) {
      const enterprise = foundation.assets.getEnterprisePackage();
      if (!enterprise) {
        return {
          ok: false as const,
          error: { code: 'not-installed', message: 'No enterprise substrate installed yet' }
        };
      }
      const configuredCredentials = foundation.listCredentialStatus(subject);
      const checklist = deps.buildMemberOnboardingChecklist(enterprise.manifest, {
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

    async function runSyncForSubject(subject = activeSubject) {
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
      try {
        for (const [sourceInstanceId, bindings] of bindingsByInstance.entries()) {
          const inst = topologyBySource.get(sourceInstanceId);
          if (!inst) continue;
          for (const binding of bindings) {
            const capKey = binding.capability.key;
            const runId = `sync-${++opCounter}-${sourceInstanceId}-${capKey}`;
            const query = buildSyncQueryForInstance(inst, capKey);
            const res = await foundation.syncInstancePage({
              subject,
              accessEpoch: grant.accessEpoch,
              generation: grant.generation,
              binding,
              request: {
                capabilityKey: capKey,
                mode: 'baseline',
                query
              },
              runId,
              scopeKey: sourceInstanceId,
              signal: ac.signal
            });
            if (res.ok) {
              results.push(Object.freeze({
                sourceInstanceId,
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
                capability: capKey,
                ok: false,
                error: res.error
              }));
            }
          }
        }
      } finally {
        release();
      }
      const graphRes = readAuthorizedGraph(subject);
      const checkpoints = foundation.listCheckpoints(subject);
      const allOk = results.every(r => r.ok === true);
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

    registerGetRoute(`${enterpriseBasePath}/onboarding`, (_req, res) => {
      const result = buildOnboardingPayload(activeSubject);
      if (!result.ok) {
        return sendJson(res, { ok: false, code: result.error.code, error: result.error.message }, 404);
      }
      sendJson(res, result, 200);
    });

    // -------------------------------------------------------------------------
    // Native DSH Turn Tool (`worknerve_enterprise_workshop`)
    // -------------------------------------------------------------------------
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
      // Live LLM mode: narrow read-only tool with strict enum (zero write/approval capability).
      const allowedLiveActions = new Set<EnterpriseIntentAction>([
        'status', 'skills', 'standards', 'todo', 'onboarding', 'check', 'sync'
      ]);
      ctx.tools.register({
        name: enterpriseWorkshopTool,
        host: 'independent',
        description: 'Read-only enterprise adapter workshop tool (status, skills, standards, todo, onboarding, check, sync). Never approves digests, installs packages, writes credentials, or mutates external platforms.',
        parameters: {
          type: 'object',
          properties: {
            command: {
              type: 'string',
              enum: ['status', 'skills', 'standards', 'todo', 'onboarding', 'check', 'sync']
            }
          },
          required: ['command'],
          additionalProperties: false
        },
        async execute(args: unknown) {
          const rec = asRecord(args);
          const cmd = typeof rec?.command === 'string' ? (rec.command as EnterpriseIntentAction) : undefined;
          if (!cmd || !allowedLiveActions.has(cmd)) {
            return renderChatLines(formatHelpLines());
          }
          return executeNativeCommand({ action: cmd });
        }
      });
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

        case 'onboarding': {
          const cliTools = asRecord(payload.cliTools) as
            | Readonly<Record<string, Readonly<{ available: boolean; authenticated?: boolean; accountRef?: string; version?: string }>>>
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
          rebindInstalledPackages();
          const instRecord = installed.value.installed;
          return {
            ok: true as const,
            data: Object.freeze({
              packageId: instRecord.manifest.packageId,
              packageVersion: instRecord.manifest.packageVersion,
              digest: instRecord.digest,
              approvedBy: instRecord.approval?.approvedBy ?? instRecord.approvedBy ?? approvedBy,
              approvedAt: instRecord.approval?.approvedAt ?? instRecord.approvedAt ?? approvedAt,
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
          return { ok: true as const, data: deps.planWorkshopUpdate(enterprise.manifest, nextManifest) };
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
          const history = historyRows.map(row => {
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
          const verdict = deps.validateSafeRollback(targetDigest, history, knownBad, {
            ...(active ? { currentDigest: active.digest, requiredPackageId: active.manifest.packageId } : {})
          });
          return { ok: true as const, data: verdict };
        }

        default:
          return { ok: false as const, error: { code: 'unsupported', message: `Unknown operator command: ${cmd}` } };
      }
    }

    let closed = false;
    function closeHost() {
      if (closed) return;
      closed = true;
      for (const controller of activeControllers) {
        try { controller.abort(); } catch { /* ignore abort errors on close */ }
      }
      activeControllers.clear();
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

    if (trace) {
      log(`WORKNERVE_ENTERPRISE_SKILLS verified=${String(skillsDiscovery.verified)} count=${skillsDiscovery.skills.length}`);
    }
    log('WORKNERVE_DSH_WORKBENCH_READY');
  }

  return Object.freeze({
    name,
    inject: [...inject],
    apply
  });
}

let defaultApply: ((ctx: any) => Promise<void>) | undefined;

export function registerDefaultEnterpriseWorkshopApply(fn: (ctx: any) => Promise<void>): void {
  defaultApply = fn;
}

export async function apply(ctx: any): Promise<void> {
  if (!defaultApply) {
    throw new Error('Enterprise Workshop Host runtime dependencies not wired; load dist/enterprise-workshop/host.js or call createEnterpriseWorkshopHost(deps)');
  }
  return defaultApply(ctx);
}
