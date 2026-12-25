// Lean Everyday Enterprise Runtime Host Orchestrator (`@worknerve/dsh-plugin`, ADR-0005).
// Orchestrates SQLite PersistentAdapterFoundation, UnifiedBusinessContext, sync-runner,
// asset-lifecycle, enterprise-http-router, everyday member tools (`worknerve_sources_status`,
// `worknerve_connect_source`), and dynamic `activateWorkshop(targetCtx, extension)` —
// with ZERO static imports of `adapter-packager`, `cdp-explorer`, `workshop-tools`, or `l2-hot-loader`!

import { existsSync, mkdirSync, readFileSync, realpathSync, unlinkSync } from 'node:fs';
import { userInfo } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findForbiddenSecretPath, isValidSha256Digest, validateAssetPackageManifest, type AdapterPlugin, type AdapterValidationReport, type CustomLayerSpec, type SessionBindingRecord, type SourceTopologyInstance, type TrustedAssetPackageManifest } from '@worknerve/contracts/adapter-sdk';
import type { NextGenHostArtifact, VerifiedSession } from '@worknerve/contracts/nextgen';
import { buildMemberOnboardingChecklist, compileDeclarativeEndpoints, createConfluencePlugin, createGitHubPlugin, createGitLabPlugin, createICalendarPlugin, createJenkinsPlugin, createMattermostPlugin, createUnifiedBusinessContext, evaluateKnowledgeGuardTransition, openPersistentAdapterFoundation, planWorkshopUpdate, projectCustomLayers, projectEnterpriseToNextGen, resolveConfiguredPortalPlugins, validateSafeRollback, type BoundSourceInstance, type BusinessCapabilitiesReport, type BusinessEvidenceResult, type BusinessTraverseOptions, type BusinessTraverseResult, type EnterpriseNextGenProjection, type EnterpriseScheduleHistoryEntry, type HttpOperationEndpoint, type LocalCliProbeStatus, type MemberLocalCapabilities, type MemberOnboardingChecklist, type PersistentAdapterFoundation, type ProjectedContextAssets, type RollbackHistoryEntry, type RollbackValidationResult, type SubjectGrantInfo, type SubmitBusinessFeedbackInput, type SubmitBusinessFeedbackResult, type UnifiedBusinessContextService, type UnifiedBusinessQueryOptions, type UnifiedBusinessQueryResult, type WorkshopUpdatePlan } from '@worknerve/core/structure';
import { parseIcsWithIcalJs } from '../icalendar.ts';
import { registerTurnTool } from '../native-agent.ts';
import type { AuthBCapturedHostCookies } from './auth-b-login.ts';
import { createEnterpriseAssetLifecycle, FORBIDDEN_APPROVER_RE, type DynamicWorkshopBridge, type PersistedSessionBindingRecord } from './asset-lifecycle.ts';
import { enterpriseBasePath, registerEnterpriseHttpRoutes, SAFE_SUBJECT_RE, type ApprovalRequestPayload, type CredentialPromptPayload, type EnterpriseBridgeEvent, type PendingApprovalEntry } from './enterprise-http-router.ts';
import { createCompositeEnterpriseTransport, createReachabilityChecker, createWorkspaceGitInspector, defaultFsOps, defaultPathOps, type BatchConnectResultItem, type HostFsOps, type HostPathOps, type LocalAuthDetectionItem, type SourceReachabilityEntry, type WorkspaceGitActivity, type WorkspaceGitInfo } from './local-auth-detector.ts';
import { createEnterpriseSyncRunner, summarizeCorrelationGraph, type MultiHopChainSummary, type SourceSyncStateSnapshot, type SummarizedCorrelationGraph, type WorkshopProbePortalInput } from './sync-runner.ts';

export { enterpriseBasePath, summarizeCorrelationGraph, type ApprovalRequestPayload, type BatchConnectResultItem, type CredentialPromptPayload, type EnterpriseBridgeEvent, type HostFsOps, type HostPathOps, type LocalAuthDetectionItem, type MultiHopChainSummary, type PersistedSessionBindingRecord, type SourceReachabilityEntry, type SourceSyncStateSnapshot, type SummarizedCorrelationGraph, type WorkshopProbePortalInput, type WorkspaceGitActivity, type WorkspaceGitInfo };

export const name = 'worknerve-enterprise-workshop';
export const inject = ['connection', 'connection.authentication', 'loader', 'webServer', 'agentLoop', 'agents', 'sessions', 'tools', 'sessionPersistence', 'workspaceRegistry', 'llm'];
export const enterpriseWorkshopTool = 'worknerve_enterprise_workshop';
export const sourcesStatusTool = 'worknerve_sources_status';
export const connectSourceTool = 'worknerve_connect_source';
export const ENTERPRISE_OFFLINE_PROVIDER = 'worknerve-enterprise-tape';
export const ENTERPRISE_OFFLINE_MODEL = 'fixed-responses';
export const BUNDLED_WORKNERVE_SKILLS = Object.freeze(['worknerve-platform-inspector', 'worknerve-adapter-builder', 'worknerve-adapter-evolution', 'worknerve-member-onboarding'] as const);

export type BundledSkillName = (typeof BUNDLED_WORKNERVE_SKILLS)[number];
export type EnterpriseIntentAction = 'status' | 'skills' | 'standards' | 'todo' | 'layers' | 'onboarding' | 'check' | 'sync' | 'help';
export type EnterpriseIntent = Readonly<{ action: EnterpriseIntentAction }>;
export type EnterpriseStandardSummary = Readonly<{ id: string; category: string; title: string; rules: readonly string[] }>;
export type EnterpriseTopologyHint = Readonly<{ sourceInstanceId: string; pluginId: string; label: string; projects: readonly string[]; jobs: readonly string[] }>;
export type EnterpriseWorkshopOverview = Readonly<{ installedPackageId?: string; installedVersion?: string; installedPluginName?: string; workshopPluginActive: boolean; boundSourceCount: number; expiredAuthSources: readonly string[]; skills: readonly Readonly<{ name: string; description: string }>[]; layerCount: number }>;

type BridgeRes<T> = Readonly<{ ok: true; value: T }> | Readonly<{ ok: false; error: Readonly<{ code: string; message?: string }> }>;
export type EnterpriseWorkbenchBridge = Readonly<{
  consoleUrl: string; getSubject(): string; getActiveSubject(): string; getLlmMode(): 'live' | 'offline';
  listAvailableSubjects(): readonly string[]; isAuthorized(subject?: string): boolean; getAuthGeneration(subject?: string): number;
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
}>;

export type BundledSkillFrontmatter = Readonly<{ name: string; description: string; role?: string; sdkVersion?: string; assetRevision?: string; metadata: Readonly<Record<string, string>> }>;
export type BundledSkillReference = Readonly<{ name: string; relativePath: string; verified: boolean }>;
export type BundledSkillDescriptor = Readonly<{ name: BundledSkillName; description: string; role?: string; sdkVersion?: string; assetRevision?: string; relativePath: string; verified: boolean; references: readonly BundledSkillReference[] }>;
export type BundledSkillsDiscovery = Readonly<{ verified: boolean; rootPath?: string; skills: readonly BundledSkillDescriptor[]; errors: readonly string[]; canonicalSkillDirs: Readonly<Record<string, string>> }>;
export type EnterpriseNativeTurnRequest = Readonly<{ address: VerifiedSession; choice: EnterpriseIntent; live: () => boolean }>;
export type EnterpriseOfflineTrialFactory = (toolName: string, prepare: (request: EnterpriseNativeTurnRequest | undefined) => Promise<() => string> | (() => string)) => Promise<Readonly<{ provider: string; model: string; namespace: string; available(): boolean; install(ctx: any, receive: (sessionId: string, callId: string, content: string) => EnterpriseNativeTurnRequest | undefined): void }>>;
export type EnterpriseIpcChannel = Readonly<{ connected: () => boolean; onMessage: (l: (m: unknown) => void) => void; offMessage: (l: (m: unknown) => void) => void; send: (m: unknown) => void }>;
export type DynamicWorkshopActivationInput = DynamicWorkshopBridge & Readonly<{ pluginName?: string; packageRootDir?: string; packageVersion?: string; skillsDir?: string; cliScriptPath?: string; toolNames?: readonly string[]; cdpExplorer?: Readonly<{ summarizeWorkshopPortalProbe: (input: any, hooks?: any) => Promise<Readonly<Record<string, unknown>>> }>; registerWorkshopTools?: (targetCtx: any, deps: any, toolsService?: any) => readonly unknown[] }>;
export type EnterpriseWorkshopHostDeps = Readonly<{
  businessDbPath: string; credentialDbPath: string; skillsDir?: string; packageRootDir?: string; artifactOutputDir?: string;
  cliScriptPath?: string; nodeExecutablePath?: string; defaultSubject?: string; llmMode?: 'offline' | 'live'; role?: 'workbench' | 'unified';
  syncIntervalSec?: number; trace?: boolean; endpointsConfig?: unknown; plugins: readonly AdapterPlugin[];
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
  const openFoundation = deps.openFoundation ?? (async ({ businessDbPath, credentialDbPath, plugins, endpoints }) =>
    openPersistentAdapterFoundation({ businessDbPath, credentialDbPath, plugins, transport: createCompositeEnterpriseTransport(endpoints), clock, nowIso }));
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
    const cachedWorkspaceBySubject = new Map<string, { dataEpoch: number; generation: string; result: UnifiedBusinessQueryResult }>();
    const bridgeListeners = new Set<(event: EnterpriseBridgeEvent) => void>();
    const capturedCookiesByHost = new Map<string, AuthBCapturedHostCookies>();
    const pendingCredentialPrompts = new Map<string, { prompt: CredentialPromptPayload; resolve: (r: Readonly<{ ok: boolean; cancelled?: boolean; reason?: string }>) => void; timer: ReturnType<typeof setTimeout> }>();
    const pendingApprovalRequests = new Map<string, PendingApprovalEntry>();

    const dataRootDir = pathOps.dirname(deps.businessDbPath);
    const browserProfilesRootDir = pathOps.join(dataRootDir, 'browser-profiles');
    const adaptersRootDir = pathOps.join(dataRootDir, 'installed-adapters');
    const artifactOutputDir = deps.artifactOutputDir ?? pathOps.join(dataRootDir, 'documents', 'workshop-artifacts');
    const gitInspector = createWorkspaceGitInspector(fsOps);
    const reachabilityChecker = createReachabilityChecker({ getTopology: () => topologyBySource.values(), nowIso });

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
      if (event.kind === 'data-changed' || event.kind === 'layers-changed' || event.kind === 'granted' || event.kind === 'revoked' || event.kind === 'subject-switched' || event.kind === 'seen') {
        bumpDataEpoch(event.kind === 'subject-switched' ? undefined : event.subject);
      }
      for (const listener of [...bridgeListeners]) { try { listener(event); } catch (e) { void e; } }
    };
    const getActiveGrant = (subject: string): SubjectGrantInfo | undefined => {
      const g = foundation.getGrant(subject);
      return g && g.active ? g : undefined;
    };
    const createScopedAbortController = () => {
      const controller = new AbortController();
      activeControllers.add(controller);
      return { controller, release: () => { activeControllers.delete(controller); } };
    };
    const resolvePendingCredentialPrompt = (requestId: string | undefined, sourceInstanceId: string, outcome: Readonly<{ ok: boolean; cancelled?: boolean; reason?: string }>): boolean => {
      let matchedId = requestId;
      if (!matchedId) {
        for (const [id, entry] of pendingCredentialPrompts.entries()) if (entry.prompt.sourceInstanceId === sourceInstanceId) { matchedId = id; break; }
      }
      if (!matchedId || !pendingCredentialPrompts.has(matchedId)) return false;
      const entry = pendingCredentialPrompts.get(matchedId)!;
      pendingCredentialPrompts.delete(matchedId);
      clearTimeout(entry.timer);
      notifyBridge(Object.freeze({ kind: 'credential-resolved', subject: activeSubject, requestId: matchedId }));
      entry.resolve(outcome);
      return true;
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
      getDefaultSubject: () => activeSubject, getActiveGrant, getWorkshopExtension: () => activeWorkshopExtension,
      createScopedAbortController, readCachedCookie: (s, h) => capturedCookiesByHost.get(cookieKey(s, h)),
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
      onCookieCaptured: (s, h, c) => { capturedCookiesByHost.set(cookieKey(s, h), c); },
      readCachedCookie: (s, h) => capturedCookiesByHost.get(cookieKey(s, h)),
      clearCachedCookie: (s, h) => { capturedCookiesByHost.delete(cookieKey(s, h)); },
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
    const recordSeenReceipt = (subject: string | undefined, targetKey: string, revision?: number, explicitReceipt?: string) => {
      if (closed) return Object.freeze({ ok: false, error: 'Host closed' });
      const subj = subject ?? activeSubject, g = getActiveGrant(subj);
      if (!g) return Object.freeze({ ok: false, error: 'Subject not authorized' });
      const res = businessContext.recordSeenReceipt(subj, g.accessEpoch, g.generation, targetKey, revision);
      if (!res.ok) return Object.freeze({ ok: false, error: res.error.message ?? res.error.code });
      notifyBridge(Object.freeze({ kind: 'seen', subject: subj, receipt: explicitReceipt ?? `${targetKey}@${res.value.seenRevision}` }));
      return Object.freeze({ ok: true, seenRevision: res.value.seenRevision });
    };
    const leaveSpaceBase = (subject: string) => { businessContext.leaveSpace(subject); syncRunner.clearSubjectSourceSyncState(subject); clearSubjectCookies(subject); };
    const leaveSpaceSync = (subject = activeSubject) => { leaveSpaceBase(subject); lifecycle.purgeSubjectBrowserProfileSync(subject); notifyBridge(Object.freeze({ kind: 'revoked', subject })); };
    const leaveSpaceAsync = async (subject = activeSubject) => { leaveSpaceBase(subject); await lifecycle.purgeSubjectBrowserProfileAsync(subject); notifyBridge(Object.freeze({ kind: 'revoked', subject })); };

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
          foundation.setCredential(target, sid, { mode: 'token', secret }); syncRunner.clearSourceSyncBackoff(target, sid);
          return ok(Object.freeze({ subject: target, sourceInstanceId: sid, mode: 'token', stored: true }));
        }
        case 'set-cookie': {
          const target = asNonEmptyString(payload.subject), sid = asNonEmptyString(payload.sourceInstanceId), ch = asNonEmptyString(payload.cookieHeader), exp = asNonEmptyString(payload.expiresAt);
          if (!target || !sid || !ch || !exp || !Number.isFinite(Date.parse(exp))) return err('invalid-data', 'set-cookie requires subject, sourceInstanceId, cookieHeader, and valid ISO expiresAt');
          foundation.setCredential(target, sid, { mode: 'browser-session', cookieHeader: ch, expiresAt: exp }); syncRunner.clearSourceSyncBackoff(target, sid);
          return ok(Object.freeze({ subject: target, sourceInstanceId: sid, mode: 'browser-session', expiresAt: exp, stored: true }));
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
        case 'preview-candidate': { const mp = asNonEmptyString(payload.manifestPath); return mp ? lifecycle.previewCandidateManifest(mp, subject) : err('invalid-data', 'Missing manifestPath'); }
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

    registerEnterpriseHttpRoutes(ctx, {
      foundation, businessContext, lifecycle, syncRunner, topologyBySource, artifactOutputDir, fsOps, pathOps,
      getDefaultSubject: () => activeSubject, setDefaultSubject: s => { activeSubject = s; },
      addKnownSubject: s => { knownSubjects.add(s); }, listAvailableSubjects, getActiveGrant,
      isWorkshopActive: () => workshopPluginActive,
      getActiveToolNames: () => workshopPluginActive ? [sourcesStatusTool, connectSourceTool, 'worknerve_current_business', ...(activeWorkshopExtension?.toolNames ?? [])] : [sourcesStatusTool, connectSourceTool, 'worknerve_current_business'],
      getSkillsInfo: () => Object.freeze({ verified: activeSkillsDiscovery.verified, skills: activeSkillsDiscovery.skills, errors: activeSkillsDiscovery.errors }),
      getBaseTemplate: () => activeWorkshopExtension?.packager?.BASE_ENTERPRISE_ADAPTER_TEMPLATE ?? null,
      buildStatusPayload, buildOnboardingPayload, readAuthorizedAssets, readAuthorizedGraph, readAuthorizedLayers,
      listHostArtifacts, recordSeenReceipt, checkTopologyReachability: reachabilityChecker.checkTopologyReachability,
      handleOperatorCommand, leaveSpaceAsync, snapshotMetrics, pendingCredentialPrompts, pendingApprovalRequests,
      resolvePendingCredentialPrompt, bridgeListeners, notifyBridge,
      logError: (context, err) => { if (trace) log(`WORKNERVE_ENTERPRISE_ERR ${context}: ${err instanceof Error ? err.message : String(err)}`); }
    });

    syncRunner.ensureAutoBackgroundSync(activeSubject, { runNow: true });

    // Everyday Member Tools (`worknerve_sources_status`, `worknerve_connect_source`) or Offline Turn Tool
    if (deps.llmMode !== 'live' && deps.createOfflineTrial) {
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
              const timer = setTimeout(() => { if (pendingCredentialPrompts.delete(requestId)) { notifyBridge(Object.freeze({ kind: 'credential-resolved', subject: activeSubject, requestId })); resP({ ok: false, reason: 'timed-out-waiting-for-user-input' }); } }, 120_000);
              pendingCredentialPrompts.set(requestId, { prompt, resolve: resP, timer });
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
      getSubject: () => activeSubject, getActiveSubject: () => activeSubject, getLlmMode: () => deps.llmMode ?? 'offline',
      listAvailableSubjects, isAuthorized: (subject = activeSubject) => !closed && Boolean(getActiveGrant(subject)),
      getAuthGeneration: (subject = activeSubject) => closed ? 0 : (getActiveGrant(subject)?.generationNumber ?? 0),
      queryUnifiedWorkspace(subject = activeSubject, options?: UnifiedBusinessQueryOptions) {
        if (closed) return { ok: false as const, reason: 'unavailable' as const };
        const g = getActiveGrant(subject);
        if (!g) return { ok: false as const, reason: 'revoked' as const };
        const cached = cachedWorkspaceBySubject.get(subject);
        if (!options && cached && cached.dataEpoch === dataEpoch && cached.generation === g.generation) return { ok: true as const, result: cached.result };
        const res = businessContext.queryWorkspace(subject, g.accessEpoch, g.generation, options);
        if (!res.ok) return { ok: false as const, reason: 'revoked' as const };
        if (!options) cachedWorkspaceBySubject.set(subject, { dataEpoch, generation: g.generation, result: res.value });
        return { ok: true as const, result: res.value };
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
      getPendingCredentialPrompts: () => Object.freeze([...pendingCredentialPrompts.values()].map(v => v.prompt)),
      getPendingApprovalRequests: () => Object.freeze([...pendingApprovalRequests.values()].map(v => v.request)),
      subscribe: listener => { bridgeListeners.add(listener); return () => { bridgeListeners.delete(listener); }; },
      triggerSync: async (subject = activeSubject, options) => closed ? { ok: false } : { ok: (await syncRunner.runSyncForSubject(subject, { force: options?.force !== false, reconcileBaseline: options?.reconcileBaseline === true })).ok },
      grantSubject: (subject = activeSubject) => { if (closed) return { ok: false }; foundation.grant(subject); activeSubject = subject; knownSubjects.add(subject); syncRunner.ensureAutoBackgroundSync(subject, { runNow: true, force: true }); notifyBridge(Object.freeze({ kind: 'granted', subject })); return { ok: true }; },
      revokeSubject: (subject = activeSubject) => { if (closed) return { ok: false }; leaveSpaceSync(subject); return { ok: true }; },
      inspectWorkspaceGit: gitInspector.inspectWorkspaceGit, inspectWorkspaceGitActivity: gitInspector.inspectWorkspaceGitActivity,
      ensureObservationWorkspaceDir: lifecycle.ensureObservationWorkspaceDir,
      saveSessionBinding: lifecycle.saveSessionBinding, listSessionBindings: lifecycle.listSessionBindings, deleteSessionBinding: lifecycle.deleteSessionBinding,
      loadSessionBindings: lifecycle.loadSessionBindings, saveSessionBindings: lifecycle.saveSessionBindings, clearSessionBindings: lifecycle.clearSessionBindings
    });

    const runtimeService = Object.freeze({
      async activateWorkshop(workshopCtx: any, extension: DynamicWorkshopActivationInput) {
        if (closed) return;
        const alreadyActive = workshopPluginActive;
        workshopPluginActive = true;
        activeWorkshopExtension = extension;
        if (extension.skillsDir && fsOps.existsSync(extension.skillsDir)) {
          activeSkillsDiscovery = discoverBundledSkills(extension.skillsDir, fsOps, pathOps, extension.packageRootDir);
          registerBundledSkillsOnCtx(workshopCtx, activeSkillsDiscovery);
        } else if (initialSkills.skills.length > 0) {
          registerBundledSkillsOnCtx(workshopCtx, initialSkills);
        }
        if (!workshopToolsRegistered && typeof extension.registerWorkshopTools === 'function' && ctx.tools && typeof ctx.tools.register === 'function') {
          const shouldRegisterNativeCommandTool = !turnToolRegistered;
          extension.registerWorkshopTools(workshopCtx, {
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
              const approvalId = `appr-${globalThis.crypto.randomUUID()}`;
              const reqPayload: ApprovalRequestPayload = Object.freeze({
                type: 'approval-request', approvalId, packageId: reg.manifest.packageId, packageVersion: reg.manifest.packageVersion,
                digest: reg.digest, validationReport: reg.validationReport, topologyCount: reg.manifest.topology.length,
                standardsCount: reg.manifest.standards.length, customModulesCount: reg.manifest.customModules?.length ?? 0,
                limitations: Object.freeze([...(reg.validationReport?.limitations ?? [])])
              });
              const timer = setTimeout(() => { if (pendingApprovalRequests.delete(approvalId)) notifyBridge(Object.freeze({ kind: 'approval-resolved', subject: activeSubject, approvalId, approved: false })); }, 300_000);
              if (typeof timer.unref === 'function') timer.unref();
              pendingApprovalRequests.set(approvalId, { request: reqPayload, manifest: reg.manifest, ...(reg.manifestPath ? { manifestPath: reg.manifestPath } : {}), ...(reg.customModulesSource ? { customModulesSource: reg.customModulesSource } : {}), validationReport: reg.validationReport, resolve: () => {}, timer });
              notifyBridge(Object.freeze({ kind: 'approval-request', subject: activeSubject, request: reqPayload }));
              return approvalId;
            },
            runBrowserProbe: async (input: any) => {
              if (deps.probePortal) return deps.probePortal(input);
              if (!extension.cdpExplorer) throw new Error('Workshop CDP explorer is not loaded');
              return extension.cdpExplorer.summarizeWorkshopPortalProbe(input, {
                onLocalCookieCaptured: (host: string, c: AuthBCapturedHostCookies) => { capturedCookiesByHost.set(cookieKey(activeSubject, host), c); },
                hasLocalCookieForHost: (host: string) => capturedCookiesByHost.has(cookieKey(activeSubject, host))
              });
            },
            onLocalCookieCaptured: (host: string, c: AuthBCapturedHostCookies) => { capturedCookiesByHost.set(cookieKey(activeSubject, host), c); },
            hasLocalCookieForHost: (host: string) => capturedCookiesByHost.has(cookieKey(activeSubject, host)),
            previewCandidateManifest: lifecycle.previewCandidateManifest,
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
            ...(shouldRegisterNativeCommandTool
              ? { executeNativeCommand: (cmd: EnterpriseIntentAction) => executeNativeCommand({ action: cmd }) }
              : {})
          }, ctx.tools);
          workshopToolsRegistered = true;
          if (shouldRegisterNativeCommandTool) turnToolRegistered = true;
          if (typeof workshopCtx?.effect === 'function') {
            workshopCtx.effect(() => () => {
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
      async registerAdapterPlugin(input: Readonly<{ pluginName: string; pluginDir?: string; manifest: TrustedAssetPackageManifest; approval: Readonly<{ approvedDigest: string; approvedBy: string; approvedAt: string }>; customPlugins?: readonly AdapterPlugin[]; validationReport?: AdapterValidationReport }>) {
        if (closed) return { ok: false as const };
        for (const cp of input.customPlugins ?? []) {
          if (cp?.manifest?.pluginId && !foundation.pluginRegistry.resolve(cp.manifest.pluginId, cp.manifest.pluginVersion)) foundation.pluginRegistry.register(cp);
        }
        if (input.validationReport) lifecycle.latestValidationReportByDigest.set(input.approval.approvedDigest, input.validationReport);
        const res = await handleOperatorCommand('install-substrate', { manifest: input.manifest, approvedDigest: input.approval.approvedDigest, approvedBy: input.approval.approvedBy, approvedAt: input.approval.approvedAt });
        if (res.ok) {
          lifecycle.setInstalledPluginName(input.pluginName);
          await lifecycle.rebindInstalledPackagesAsync(input.pluginDir);
          syncRunner.ensureAutoBackgroundSync(activeSubject, { runNow: true });
        }
        return res;
      },
      getAdapterDetails: lifecycle.buildAdapterDetailsPayload,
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
  const llmMode = applyOptions?.llmMode ?? (process.env.WORKNERVE_ENTERPRISE_LLM_MODE === 'live' ? 'live' : 'offline');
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
