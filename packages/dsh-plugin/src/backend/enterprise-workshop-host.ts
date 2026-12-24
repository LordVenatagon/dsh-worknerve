import { spawn } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ADAPTER_SDK_VERSION,
  findForbiddenSecretPath,
  isValidSha256Digest,
  validateAssetPackageManifest,
  validateCustomLayerSpec,
  type AdapterCapabilityKey,
  type AdapterPlugin,
  type CodeActivityCandidate,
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
import type { VerifiedSession } from '@worknerve/contracts/nextgen';
import {
  assembleEnterpriseSubstrate,
  buildMemberOnboardingChecklist,
  createConfluencePlugin,
  createGitHubPlugin,
  createGitLabPlugin,
  createICalendarPlugin,
  createJenkinsPlugin,
  createMattermostPlugin,
  createScopedHttpTransport,
  openPersistentAdapterFoundation,
  planWorkshopUpdate,
  projectCustomLayers,
  validateSafeRollback,
  type BoundSourceInstance,
  type CorrelationSnapshot,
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
  type SubjectGrantInfo,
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
export const workshopDiscoverTool = 'worknerve_workshop_discover';
export const workshopProbePortalTool = 'worknerve_workshop_probe_portal';
export const workshopAssembleAdapterTool = 'worknerve_workshop_assemble_adapter';
export const workshopDefineLayerTool = 'worknerve_workshop_define_layer';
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
  | 'layers'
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

  async function apply(ctx: any) {
    const foundation = await openFoundation({
      businessDbPath: deps.businessDbPath,
      credentialDbPath: deps.credentialDbPath,
      plugins: deps.plugins,
      endpoints: compiledEndpoints
    });

    const skillsDiscovery = discoverBundledSkills(
      deps.skillsDir,
      fsOps,
      pathOps,
      deps.packageRootDir
    );

    let activeSubject = deps.defaultSubject || 'zhou';
    const bindingsByInstance = new Map<string, readonly BoundSourceInstance[]>();
    const topologyBySource = new Map<string, SourceTopologyInstance>();
    const activeControllers = new Set<AbortController>();
    let opCounter = 0;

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
        for (const inst of pkg.manifest.topology) {
          topologyBySource.set(inst.sourceInstanceId, inst);
          const plugin = foundation.pluginRegistry.resolve(inst.pluginId, inst.pluginVersion);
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

    // Register bundled 3 product skills provider if installed DSH exposes a skills service.
    // Cordis 4.2.0 throws synchronously when reading undeclared properties on `ctx`,
    // so read via `ctx.get?.('skills')` inside a safe guard instead of bare `ctx.skills`.
    let skillsService: any;
    try {
      skillsService = typeof ctx.get === 'function' ? ctx.get('skills') : ctx.skills;
    } catch {
      skillsService = undefined;
    }
    if (skillsService && typeof skillsService.register === 'function') {
      // Installed DSH `@deepseek-ai/dsh-skill` official runtime skill registration API.
      for (const skill of skillsDiscovery.skills) {
        const content = readVerifiedBundledSkillFile(
          skillsDiscovery,
          skill.name,
          'SKILL.md',
          fsOps,
          pathOps
        );
        const skillDir = skillsDiscovery.canonicalSkillDirs[skill.name];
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
            ctx.effect(() => disposer);
          } else if (disposer && typeof disposer.dispose === 'function') {
            ctx.effect(() => () => disposer.dispose());
          }
        } catch {
          // Never abort Host activation on duplicate or host-variant skill registration.
        }
      }
    } else if (skillsService && typeof skillsService.registerProvider === 'function') {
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
            fsOps,
            pathOps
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
          readVerifiedBundledSkillFile(skillsDiscovery, skillName, 'SKILL.md', fsOps, pathOps),
        getSkill: (skillName: string) =>
          readVerifiedBundledSkillFile(skillsDiscovery, skillName, 'SKILL.md', fsOps, pathOps),
        readReference: (skillName: string, relativePath: string) =>
          readVerifiedBundledSkillFile(skillsDiscovery, skillName, relativePath, fsOps, pathOps)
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
        checkpoints: Object.freeze(checkpoints)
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

    registerGetRoute(`${enterpriseBasePath}/metrics`, (_req, res) => {
      sendJson(res, { ok: true, metrics: snapshotMetrics() }, 200);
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
      // Live LLM mode: register 4 compact, token-efficient Workshop tools with valid
      // DSH `output: { schema, render }` definitions. Strictly zero self-approval,
      // zero credential exposure, and zero external writes.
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

      async function runLocalBrowserProbe(input: WorkshopProbePortalInput): Promise<Readonly<Record<string, unknown>>> {
        if (deps.probePortal) return deps.probePortal(input);
        const cliScript = deps.cliScriptPath ?? process.env.WORKNERVE_ENTERPRISE_CLI_SCRIPT;
        const nodeBin = deps.nodeExecutablePath ?? process.env.WORKNERVE_ENTERPRISE_NODE_BIN ?? process.execPath;
        if (!cliScript || !fsOps.existsSync(cliScript)) {
          throw new Error('Browser probe runner not configured (set WORKNERVE_ENTERPRISE_CLI_SCRIPT)');
        }
        const probeDir = pathOps.join(artifactOutputDir, '_probe');
        mkdirSync(probeDir, { recursive: true });
        const parsed = new URL(input.url);
        const safeHost = parsed.host.replace(/[^A-Za-z0-9._-]/g, '_');
        const seq = ++opCounter;
        const bundleOut = pathOps.join(probeDir, `bundle-${seq}-${safeHost}.json`);
        const cookieOut = pathOps.join(probeDir, `cookie-${safeHost}.json`);
        const args = [
          cliScript,
          'probe-browser',
          '--url', input.url,
          '--out', bundleOut,
          '--cookie-out', cookieOut
        ];
        if (input.loginUrl) args.push('--login-url', input.loginUrl);
        if (input.label) args.push('--label', input.label);
        if (input.version) args.push('--version', input.version);
        for (const p of input.readProbes ?? []) {
          if (typeof p === 'string' && p.trim().length > 0) args.push('--read-probe', p.trim());
        }

        const probeEnv: Record<string, string | undefined> = { ...process.env };
        delete probeEnv.ELECTRON_RUN_AS_NODE;
        if (probeEnv.WORKNERVE_PROBE_USERPROFILE) {
          probeEnv.USERPROFILE = probeEnv.WORKNERVE_PROBE_USERPROFILE;
          probeEnv.HOME = probeEnv.WORKNERVE_PROBE_USERPROFILE;
        }
        if (probeEnv.WORKNERVE_PROBE_LOCALAPPDATA) {
          probeEnv.LOCALAPPDATA = probeEnv.WORKNERVE_PROBE_LOCALAPPDATA;
        }
        if (probeEnv.WORKNERVE_PROBE_APPDATA) {
          probeEnv.APPDATA = probeEnv.WORKNERVE_PROBE_APPDATA;
        }

        const cliJson = await new Promise<Record<string, unknown>>((resolvePromise, rejectPromise) => {
          const child = spawn(nodeBin, args, {
            cwd: pathOps.dirname(pathOps.dirname(cliScript)),
            windowsHide: true,
            stdio: ['ignore', 'pipe', 'pipe'],
            env: probeEnv
          });
          let stdout = '';
          let stderr = '';
          const timer = setTimeout(() => {
            try { child.kill(); } catch { /* ignore */ }
            rejectPromise(new Error('probe-browser timed out'));
          }, 45_000);
          child.stdout.setEncoding('utf8').on('data', d => { stdout += d; });
          child.stderr.setEncoding('utf8').on('data', d => { stderr += d; });
          child.once('error', err => { clearTimeout(timer); rejectPromise(err); });
          child.once('close', code => {
            clearTimeout(timer);
            if (code !== 0) {
              return rejectPromise(new Error(`probe-browser exited ${String(code)}: ${stderr.slice(-400) || stdout.slice(-400)}`));
            }
            try {
              resolvePromise(JSON.parse(stdout) as Record<string, unknown>);
            } catch (error) {
              rejectPromise(new Error(`Invalid probe-browser output: ${error instanceof Error ? error.message : String(error)}`));
            }
          });
        });

        // Distill zero-secret bundle into a compact ~400-token structural summary for the LLM.
        // NEVER read or return raw Auth-B cookie content into LLM context!
        const bundleRaw = JSON.parse(fsOps.readFileSync(bundleOut, 'utf8')) as Record<string, unknown>;
        const candidateOps = Array.isArray(bundleRaw.candidateOperations)
          ? bundleRaw.candidateOperations.map((op: any) => ({
              key: op.key,
              method: op.method,
              path: op.path,
              responseFieldKeys: Array.isArray(op.responseFieldKeys) ? op.responseFieldKeys.slice(0, 12) : []
            }))
          : [];
        const domClues = Array.isArray(bundleRaw.domSnapshots)
          ? bundleRaw.domSnapshots.flatMap((snap: any) =>
              Array.isArray(snap.semanticClues) ? snap.semanticClues : []
            ).slice(0, 12)
          : [];
        const blocked = Array.isArray(bundleRaw.blockedEndpoints)
          ? bundleRaw.blockedEndpoints.map((b: any) => `${String(b.method ?? 'POST')} ${String(b.path ?? '')} (${String(b.reason ?? 'blocked')})`)
          : [];

        if (cliJson.cookieCaptured === true) {
          workshopMetrics.capturedCookiePaths[parsed.host] = cookieOut;
        }

        return Object.freeze({
          ok: true,
          targetOriginHost: cliJson.targetOriginHost ?? parsed.host,
          authMode: cliJson.authMode ?? 'browser-session',
          cookieCapturedLocally: cliJson.cookieCaptured === true,
          verifiedZeroSecrets: cliJson.verifiedZeroSecrets === true,
          l0Exchanges: cliJson.l0Exchanges ?? 0,
          l1Probes: cliJson.l1Probes ?? 0,
          l2Blocked: cliJson.l2Blocked ?? blocked.length,
          blockedWriteEndpoints: blocked,
          candidateOperations: candidateOps,
          domSemanticClues: domClues,
          recommendedPortalPlugin: {
            pluginId: 'enterprise.acme.portal',
            pluginVersion: '1.0.0',
            authMode: 'browser-session',
            allowedOperations: ['portal.req.query', 'portal.todo.list']
          }
        });
      }

      // Tool 1: Compact SDK & plugin vocabulary discovery (~350 tokens).
      ctx.tools.register({
        name: workshopDiscoverTool,
        host: 'independent',
        description: 'Discover available WorkNerve Adapter SDK plugins, exact allowedOperations, scopeConfig keys, correlationRule schema, calendarRoles, and bundled skills in one compact call. Call this FIRST before assembling an enterprise adapter.',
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
            plugins,
            customPortalConvention: {
              pluginIdPattern: 'enterprise.<tenant>.portal',
              pluginVersion: '1.0.0',
              authMode: 'browser-session',
              allowedOperations: ['portal.req.query', 'portal.todo.list']
            },
            scopeConfigHints: {
              'public.gitlab': { project: '<owner/project-slug>' },
              'public.jenkins': { job: '<job-or-folder/job>' },
              'public.confluence': { spaceKey: '<optional-space-key>', limit: 10 },
              'public.mattermost': { channelId: '<channel-id>', perPage: 20 },
              'public.github': { repo: '<owner/repo>', perPage: 10 },
              'public.ical': {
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
      ctx.tools.register({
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
            version: { type: 'string', description: 'Optional declared platform version.' }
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
              ...(asNonEmptyString(rec?.version) ? { version: asNonEmptyString(rec?.version) } : {})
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
      ctx.tools.register({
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
            evidenceRefs: { type: 'array', items: { type: 'string' } }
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

          writeFileSync(manifestPath, JSON.stringify(assembled.value.manifest, null, 2) + '\n', 'utf8');
          writeFileSync(digestPath, assembled.value.digest + '\n', 'utf8');
          writeFileSync(
            readmePath,
            [
              `WorkNerve Enterprise Adapter Candidate (Unapproved)`,
              `Package: ${packageId}@${packageVersion}`,
              `Digest:  ${assembled.value.digest}`,
              `Status:  candidate-unapproved (requires external human review & digest approval before installation)`,
              `Instances: ${assembled.value.manifest.topology.length}`,
              `Correlation Rules: ${assembled.value.manifest.correlationRules.length}`,
              `Standards: ${assembled.value.manifest.standards.length}`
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

          return JSON.stringify({
            ok: true,
            status: 'candidate-unapproved',
            requiresExternalApproval: true,
            verifiedZeroSecrets: true,
            packageId,
            packageVersion,
            digest: assembled.value.digest,
            manifestPath,
            counts: {
              topology: assembled.value.manifest.topology.length,
              semantics: assembled.value.manifest.semantics.length,
              correlationRules: assembled.value.manifest.correlationRules.length,
              standards: assembled.value.manifest.standards.length,
              authorities: assembled.value.manifest.authorities.length
            }
          });
        }
      });

      // Tool 4: Workshop declarative custom layer authoring & live preview.
      // Supports saving per-subject personal layers to SQLite (never mutating shared
      // enterprise manifests) and validating/previewing enterprise layer candidates.
      ctx.tools.register({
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
      ctx.tools.register({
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
          rebindInstalledPackages();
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
          return { ok: true as const, data: saved.value };
        }

        case 'delete-layer': {
          const grant = getActiveGrant(subject);
          if (!grant) return { ok: false as const, error: { code: 'revoked', message: `Subject ${subject} is revoked or not authorized` } };
          const layerId = asNonEmptyString(payload.layerId);
          if (!layerId) return { ok: false as const, error: { code: 'invalid-data', message: 'Missing layerId' } };
          const del = foundation.deletePersonalLayer(subject, grant.accessEpoch, grant.generation, layerId);
          if (!del.ok) return { ok: false as const, error: del.error };
          return { ok: true as const, data: del.value };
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

export async function apply(ctx: any): Promise<void> {
  const packageRootDir = dirname(fileURLToPath(import.meta.url));
  const configuredSkills = process.env.WORKNERVE_ENTERPRISE_SKILLS_DIR;
  const skillsDir = typeof configuredSkills === 'string' && configuredSkills.trim().length > 0
    ? configuredSkills
    : join(packageRootDir, 'skills');
  const dshHome = process.env.DSH_HOME || process.env.TEMP || process.cwd();
  const businessDbPath = process.env.WORKNERVE_ENTERPRISE_DB || join(dshHome, 'enterprise-adapter.sqlite');
  const credentialDbPath = process.env.WORKNERVE_ENTERPRISE_CRED_DB || join(dshHome, 'personal-credentials.sqlite');
  const defaultSubject = process.env.WORKNERVE_ENTERPRISE_SUBJECT || 'zhou';
  const llmMode = process.env.WORKNERVE_ENTERPRISE_LLM_MODE === 'live' ? 'live' : 'offline';
  const trace = process.env.WORKNERVE_DSH_WORKBENCH_TRACE === '1';

  const endpointsConfig = loadEndpointsConfigFromEnv();
  const host = createEnterpriseWorkshopHost({
    businessDbPath,
    credentialDbPath,
    skillsDir,
    packageRootDir: configuredSkills ? undefined : packageRootDir,
    artifactOutputDir: process.env.WORKNERVE_ENTERPRISE_ARTIFACT_DIR || join(dshHome, 'documents', 'workshop-artifacts'),
    cliScriptPath: process.env.WORKNERVE_ENTERPRISE_CLI_SCRIPT || undefined,
    nodeExecutablePath: process.env.WORKNERVE_ENTERPRISE_NODE_BIN || undefined,
    defaultSubject,
    llmMode,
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

  await host.apply(ctx);
}
