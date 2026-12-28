// Zero-Trust Workspace Scoping, Repo Candidate Detection, Turn-1 CWD Resolution,
// Compact Workshop Context (<400 tokens + ~80-token deferred SKILL.md index) &
// Repo-First Source Sync for `@worknerve/dsh-workshop-plugin` (ADR-0005).

import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync
} from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import {
  findForbiddenSecretPath,
  normalizeWorkshopWorkspacePath,
  scrubSecretText,
  type TrustedAssetPackageManifest
} from '@worknerve/contracts/adapter-sdk';
import {
  scanCustomSourceForSecrets,
  slugifyPackageId
} from '../adapter-packager.ts';

export const DEFAULT_WORKSHOP_WORKSPACE_TITLE = 'WorkNerve Adapter 工作坊';
export const WORKSHOP_MARKER_FILE = 'worknerve-adapter.workspace.json';
export const WORKSHOP_MARKER_SCHEMA_VERSION = 'worknerve.workshop-workspace/v1';
export const WORKSHOP_WORKFLOW_DIR = '.worknerve';
export const WORKSHOP_WORKFLOW_FILE = 'workflow.json';
export const WORKSHOP_WORKFLOW_SCHEMA_VERSION = 'worknerve.workshop-workflow/v1';

const MAX_CANDIDATE_JSON_BYTES = 512 * 1024;
const MAX_WORKFLOW_JSON_BYTES = 64 * 1024;
const MAX_WORKFLOW_HISTORY_ENTRIES = 12;
const MAX_CHOICE_LABEL_CHARS = 13;
const SAFE_REPO_CONNECTOR_ENTRY_RE = /^[A-Za-z0-9._/-]+\.(?:ts|mts|js|mjs)$/;

export const SKILL_INDEX_HINTS: Readonly<Record<string, string>> = Object.freeze({
  'worknerve-adapter-init': 'Resumable 6-stage cyclic Stage A onboarding wizard with numbered choices',
  'worknerve-platform-inspector': 'L0/L1/L2 read-only portal & API probing',
  'worknerve-adapter-builder': '6-layer zero-secret manifest & L2 TS/ESM connector authoring',
  'worknerve-adapter-evolution': 'ED-07 triage, KnowledgeGuard recovery, intranet rebind & rollback',
  'worknerve-member-onboarding': 'Auth-A/B/C zero-secret local credential onboarding',
  'worknerve-standards-curator': 'Distill enterprise rules & docLinks from Wiki/URLs into Layer 4 standards'
});

const DEFAULT_ADAPTER_REPO_GITIGNORE =
  [
    '# WorkNerve local workflow state, isolated databases & build outputs (zero secrets in Git)',
    '.worknerve/',
    'node_modules/',
    '*.sqlite*',
    '.env*',
    'dist/',
    '.DS_Store',
    'Thumbs.db'
  ].join('\n') + '\n';

const REQUIRED_ADAPTER_PACKAGE_FILES = [
  'manifest.json',
  WORKSHOP_MARKER_FILE,
  'connectors',
  'README.md'
] as const;

const DEFAULT_CHECK_MANIFEST_SCRIPT = [
  'node -e "',
  "const fs=require('node:fs');",
  "const m=JSON.parse(fs.readFileSync('manifest.json','utf8'));",
  "if(!m||typeof m!=='object'||Array.isArray(m)||!m.packageId||!m.packageVersion||!Array.isArray(m.topology)){throw new Error('Invalid manifest.json structure');}",
  "const badKeys=new Set(['token','accesstoken','refreshtoken','apitoken','pat','password','passwd','secret','clientsecret','cookie','cookies','setcookie','authorization','privatekey','credential','credentials']);",
  "const badVals=[new RegExp('^[a-z]+://[^/ :@]+:[^/ @]+@','i'),new RegExp('[?&](token|access_token|api_key|apikey|secret|password|sig)=[^& ]+','i'),new RegExp('^Bearer +[A-Za-z0-9._~+/=-]{8,}','i'),new RegExp('^(ghp|gho|ghu|ghs|ghr|glpat)[_-][A-Za-z0-9_-]{12,}','i'),new RegExp('-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----')];",
  'const walk=(v,p)=>{',
  "if(typeof v==='string'){for(const r of badVals){if(r.test(v))throw new Error('Forbidden secret value at '+p);}return;}",
  "if(!v||typeof v!=='object')return;",
  "if(Array.isArray(v)){v.forEach((x,i)=>walk(x,p+'['+i+']'));return;}",
  "for(const k of Object.keys(v)){const nk=k.toLowerCase().replace(/[_-]/g,'');if(badKeys.has(nk))throw new Error('Forbidden secret key at '+p+'.'+k);walk(v[k],p+'.'+k);}",
  '};',
  "walk(m,'manifest');",
  "console.log('manifest.json OK ('+m.packageId+'@'+m.packageVersion+')');",
  '"'
].join('');

function buildDefaultAdapterRepoReadme(pkgName: string, packageId: string): string {
  return (
    [
      `# ${pkgName}`,
      '',
      `WorkNerve 企业研发连接包（\`${packageId}\`），采用 6 层零凭据声明式架构（\`manifest.json\` 与可选只读 \`connectors/*\`）。`,
      '',
      '## 1. 本地工作坊迭代',
      '',
      '- 在 DSH 中将本仓库目录绑定为受信任的 **WorkNerve Adapter 工作坊** 工作区，即可通过对话完成平台字段探测、映射编排、自定义图层预览及本机人工审批热安装。',
      '- 提交代码前可运行零依赖静态校验：',
      '  ```bash',
      '  npm run check:manifest',
      '  ```',
      '',
      '## 2. 零凭据 Git 红线',
      '',
      '- 本仓库仅存放零凭据配置与只读连接器代码（`readOnly: true`）。',
      '- **严禁提交**个人 PAT / API Token、密码、带鉴权参数的私有 URL、Auth-B 浏览器 SSO Cookie、`.env*`、`.worknerve/` 本地检查点或 `*.sqlite*` 数据库。成员个人凭据仅保存在各自本机隔离凭据库中。',
      '',
      '## 3. 内网 Git / npm 分发与团队接入',
      '',
      '- **内网 Git 仓库分发**：推送至团队内网 GitLab / GitHub 仓库后，成员在 WorkNerve 工作台「空间治理 -> 安装 / 更新团队企业连接包」粘贴仓库地址即可拉取、核验 SHA-256 摘要并人工确认安装。',
      `- **内网 npm 源分发**：在 \`package.json\` 中设置 \`"private": false\` 并配置 \`"publishConfig": { "registry": "https://npm.corp.internal/" }\` 后发布，成员输入 \`${pkgName}\` 即可一键拉取核验。`
    ].join('\n') + '\n'
  );
}

export type WorkshopWorkflowStage =
  | 'S0_DISCOVER'
  | 'S1_PROBE'
  | 'S2_AUTHOR'
  | 'S3_DRY_RUN'
  | 'S4_APPROVE'
  | 'S5_MEMBER_VERIFY'
  | 'COMPLETED';

export type WorkshopWorkflowActiveStage = Exclude<WorkshopWorkflowStage, 'COMPLETED'>;

export const WORKSHOP_WORKFLOW_STAGE_ORDER: readonly WorkshopWorkflowStage[] = Object.freeze([
  'S0_DISCOVER',
  'S1_PROBE',
  'S2_AUTHOR',
  'S3_DRY_RUN',
  'S4_APPROVE',
  'S5_MEMBER_VERIFY',
  'COMPLETED'
]);

const WORKSHOP_ACTIVE_STEPS: readonly Readonly<{
  stage: WorkshopWorkflowActiveStage;
  stepNumber: 1 | 2 | 3 | 4 | 5 | 6;
  label: string;
}>[] = Object.freeze([
  Object.freeze({ stage: 'S0_DISCOVER', stepNumber: 1, label: '发现与选择平台' }),
  Object.freeze({ stage: 'S1_PROBE', stepNumber: 2, label: '探测平台字段' }),
  Object.freeze({ stage: 'S2_AUTHOR', stepNumber: 3, label: '编排 Adapter 配置' }),
  Object.freeze({ stage: 'S3_DRY_RUN', stepNumber: 4, label: '试跑预览验证' }),
  Object.freeze({ stage: 'S4_APPROVE', stepNumber: 5, label: '人工审批热安装' }),
  Object.freeze({ stage: 'S5_MEMBER_VERIFY', stepNumber: 6, label: '成员登录点亮地图' })
]);

const WORKSHOP_STAGE_META: Readonly<
  Record<WorkshopWorkflowStage, Readonly<{ stepNumber: 1 | 2 | 3 | 4 | 5 | 6; totalSteps: 6; stageLabel: string; rank: number }>>
> = Object.freeze({
  S0_DISCOVER: Object.freeze({ stepNumber: 1, totalSteps: 6, stageLabel: '发现与选择平台', rank: 0 }),
  S1_PROBE: Object.freeze({ stepNumber: 2, totalSteps: 6, stageLabel: '探测平台字段', rank: 1 }),
  S2_AUTHOR: Object.freeze({ stepNumber: 3, totalSteps: 6, stageLabel: '编排 Adapter 配置', rank: 2 }),
  S3_DRY_RUN: Object.freeze({ stepNumber: 4, totalSteps: 6, stageLabel: '试跑预览验证', rank: 3 }),
  S4_APPROVE: Object.freeze({ stepNumber: 5, totalSteps: 6, stageLabel: '人工审批热安装', rank: 4 }),
  S5_MEMBER_VERIFY: Object.freeze({ stepNumber: 6, totalSteps: 6, stageLabel: '成员登录点亮地图', rank: 5 }),
  COMPLETED: Object.freeze({ stepNumber: 6, totalSteps: 6, stageLabel: '已完成', rank: 6 })
});

export type WorkshopWorkflowTarget = Readonly<{
  label: string;
  platform?: string;
  baseUrl?: string;
  status: 'selected' | 'probed' | 'excluded';
}>;

export type WorkshopWorkflowDryRunSummary = Readonly<{
  ok: boolean;
  requirementCount: number;
  taskCount: number;
  documentCount: number;
  checkedAt: string;
}>;

export type WorkshopWorkflowChoice = Readonly<{
  id: string;
  label: string;
  prompt: string;
  recommended?: boolean;
}>;

export type WorkshopWorkflowHistoryEntry = Readonly<{
  stage: WorkshopWorkflowStage;
  note: string;
  at: string;
}>;

export type WorkshopWorkflowStepItem = Readonly<{
  stage: WorkshopWorkflowActiveStage;
  stepNumber: 1 | 2 | 3 | 4 | 5 | 6;
  label: string;
  status: 'done' | 'current' | 'pending';
}>;

export type WorkshopWorkflowState = Readonly<{
  schemaVersion: typeof WORKSHOP_WORKFLOW_SCHEMA_VERSION;
  stage: WorkshopWorkflowStage;
  stepNumber: 1 | 2 | 3 | 4 | 5 | 6;
  totalSteps: 6;
  stageLabel: string;
  updatedAt: string;
  rewound?: boolean;
  selectedTargets: readonly WorkshopWorkflowTarget[];
  excludedTargets: readonly string[];
  candidateManifestPath?: string;
  lastDryRunSummary?: WorkshopWorkflowDryRunSummary;
  nextChoices: readonly WorkshopWorkflowChoice[];
  history: readonly WorkshopWorkflowHistoryEntry[];
}>;

export type WorkshopWorkflowFacts = Readonly<{
  installedAdapter?: WorkshopPromptInstalledAdapterSummary | boolean | null;
  hasManifestOnDisk: boolean;
  hasSyncedBusinessData: boolean;
  pendingLoginCount: number;
}>;

export type ReconciledWorkshopWorkflowState = WorkshopWorkflowState & Readonly<{
  persistedStage: WorkshopWorkflowStage;
  hasProgress: boolean;
  steps: readonly WorkshopWorkflowStepItem[];
  facts: Readonly<{
    installed: boolean;
    hasManifestOnDisk: boolean;
    hasSyncedBusinessData: boolean;
    pendingLoginCount: number;
  }>;
}>;

export type WorkshopWorkflowMutationInput = Readonly<{
  action: 'update' | 'rewind' | 'reset';
  stage?: WorkshopWorkflowStage;
  advanceOnly?: boolean;
  selectedTargets?: readonly WorkshopWorkflowTarget[];
  mergeTargets?: boolean;
  excludedTargets?: readonly string[];
  candidateManifestPath?: string;
  lastDryRunSummary?: WorkshopWorkflowDryRunSummary;
  nextChoices?: readonly WorkshopWorkflowChoice[];
  note?: string;
  nowIso?: () => string;
  installed?: boolean;
  hasManifestOnDisk?: boolean;
}>;

export type AdapterRepoCandidateDetection = Readonly<{
  isCandidate: boolean;
  reason?: string;
  packageId?: string;
}>;

export type WorkshopPromptInstalledAdapterSummary = Readonly<{
  packageId: string;
  packageVersion: string;
  digest?: string;
  topologyCount?: number;
  platforms?: readonly string[];
}>;

export type WorkshopPromptQuarantineSummary = Readonly<{
  groupKey: string;
  status: string;
  reason?: string;
}>;

export type WorkshopPromptContextInput = Readonly<{
  workspaceCwd: string;
  installedAdapter?: WorkshopPromptInstalledAdapterSummary | null;
  localHosts?: readonly string[];
  openFeedbackCount: number;
  quarantines: readonly WorkshopPromptQuarantineSummary[];
  skillsDir?: string;
  skillNames: readonly string[];
  hasSyncedBusinessData?: boolean;
  pendingLoginCount?: number;
  workflowState?: ReconciledWorkshopWorkflowState;
}>;

/**
 * Normalizes a workspace filesystem path:
 * - Converts backslashes to forward slashes and strips trailing slashes (preserving `/` and `c:/`).
 * - Lowercases Windows drive letters (`^[A-Za-z]:/`) for consistent comparison.
 */
export function normalizeWorkspacePath(p: string): string {
  return normalizeWorkshopWorkspacePath(p);
}

function asNonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function readSafeJsonObject(filePath: string): Readonly<Record<string, unknown>> | undefined {
  if (!existsSync(filePath)) return undefined;
  try {
    const st = lstatSync(filePath);
    if (st.isSymbolicLink() || !st.isFile() || st.size > MAX_CANDIDATE_JSON_BYTES) return undefined;
    const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Readonly<Record<string, unknown>>)
      : undefined;
  } catch {
    return undefined;
  }
}

export function writeWorkshopWorkspaceMarker(workspaceDir: string, packageId?: string): void {
  mkdirSync(workspaceDir, { recursive: true });
  const markerPath = join(workspaceDir, WORKSHOP_MARKER_FILE);
  if (existsSync(markerPath)) {
    const st = lstatSync(markerPath);
    if (st.isSymbolicLink()) throw new Error('Refusing to overwrite symlink workshop marker');
  }
  const existing = readSafeJsonObject(markerPath);
  const payload = {
    ...(existing ?? {}),
    schemaVersion: WORKSHOP_MARKER_SCHEMA_VERSION,
    role: 'adapter-workshop',
    ...(packageId ? { packageId } : {})
  };
  writeFileSync(markerPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
}

/**
 * Ensures `<worknerveRootDir>/adapter-workshop/` exists with `worknerve-adapter.workspace.json`
 * and a concise `README.md` (created only if absent).
 */
export function ensureDefaultWorkshopWorkspaceDir(worknerveRootDir: string): string {
  const dir = join(worknerveRootDir, 'adapter-workshop');
  mkdirSync(dir, { recursive: true });
  const markerPath = join(dir, WORKSHOP_MARKER_FILE);
  if (!existsSync(markerPath)) {
    writeWorkshopWorkspaceMarker(dir);
  }
  const readmePath = join(dir, 'README.md');
  if (!existsSync(readmePath)) {
    writeFileSync(
      readmePath,
      [
        '# WorkNerve Adapter 工作坊',
        '',
        '本工作区用于探测企业研发平台接口、编排与验证 6 层零凭据 Enterprise Adapter（`manifest.json` 与可选 `connectors/*.ts`）、试跑预览及演进治理。',
        '',
        '- 任何个人 Token / Cookie 仅保存在本机隔离凭据库，严禁写入本目录或提交到 Git。',
        '- 候选包须经本机人工确认审批后方可安装生效。'
      ].join('\n') + '\n',
      'utf8'
    );
  }
  return dir;
}

/**
 * Detects whether `cwd` looks like a WorkNerve Enterprise Adapter repository.
 * CANDIDATE ONLY — NEVER auto-trusted without explicit local SQLite binding
 * or being the default WorkNerve-created `adapter-workshop` directory.
 */
export function detectAdapterRepoCandidate(cwd: string): AdapterRepoCandidateDetection {
  const clean = asNonEmptyString(cwd);
  if (!clean || !existsSync(clean)) return Object.freeze({ isCandidate: false });
  try {
    const st = lstatSync(clean);
    if (st.isSymbolicLink() || !st.isDirectory()) return Object.freeze({ isCandidate: false });
  } catch {
    return Object.freeze({ isCandidate: false });
  }

  const manifestObj = readSafeJsonObject(join(clean, 'manifest.json'));
  const manifestPkgId = asNonEmptyString(manifestObj?.packageId);

  const markerObj = readSafeJsonObject(join(clean, WORKSHOP_MARKER_FILE));
  if (
    markerObj &&
    (markerObj.schemaVersion === WORKSHOP_MARKER_SCHEMA_VERSION || markerObj.role === 'adapter-workshop')
  ) {
    const pkgId = asNonEmptyString(markerObj.packageId) ?? manifestPkgId;
    return Object.freeze({
      isCandidate: true,
      reason: WORKSHOP_MARKER_FILE,
      ...(pkgId ? { packageId: pkgId } : {})
    });
  }

  if (
    manifestObj &&
    (manifestObj.schemaVersion === 'worknerve.asset-package/v1' ||
      (manifestObj.formatVersion === '1' &&
        Boolean(manifestPkgId) &&
        Array.isArray(manifestObj.topology) &&
        (manifestObj.scope === 'enterprise' || manifestObj.scope === 'system')))
  ) {
    return Object.freeze({
      isCandidate: true,
      reason: 'manifest.json',
      ...(manifestPkgId ? { packageId: manifestPkgId } : {})
    });
  }

  const pkgObj = readSafeJsonObject(join(clean, 'package.json'));
  const pkgName = asNonEmptyString(pkgObj?.name);
  if (pkgObj && ((pkgName && pkgName.startsWith('@worknerve-enterprise/')) || pkgObj.worknerveAdapter === true)) {
    return Object.freeze({
      isCandidate: true,
      reason: 'package.json',
      ...(manifestPkgId ? { packageId: manifestPkgId } : pkgName ? { packageId: pkgName } : {})
    });
  }

  return Object.freeze({ isCandidate: false });
}

function extractEnvironmentMainDirectory(env: any): string | undefined {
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
}

/**
 * Extracts a workspace entry's local directory across both DSH `0.3.x` (`entry.cwd`/`entry.path`)
 * and DSH `0.4.0-rc.1` (`entry.defaultEnvironmentId` / `entry.record.defaultEnvironmentId` resolved
 * via `ctx.workspaceRegistry.environments` or `ctx.environments`).
 */
export function extractWorkspaceEntryCwd(entry: any, ctx?: any): string | undefined {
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
      if (ctx?.workspaceRegistry?.environments) envStores.push(ctx.workspaceRegistry.environments);
    } catch {
      /* ignore unavailable workspaceRegistry.environments */
    }
    try {
      const ctxEnv = typeof ctx?.get === 'function' ? ctx.get('environments') : ctx?.environments;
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
}

/**
 * Resolves the workspace CWD for an agent, session, tool exec, or prompt assembly context.
 * Handles Trap 1 (first-turn `agent/created` race) by checking direct `agent`/`session` CWD
 * properties, `ctx.agents.get(sessionId)`, AND `ctx.workspaceRegistry` (`workspaceId` & `sessionIds`),
 * across both DSH `0.3.x` and DSH `0.4.0-rc.1`.
 */
export function resolveAgentWorkspaceCwd(ctx: any, agentOrSession: any): string | undefined {
  if (!agentOrSession || typeof agentOrSession !== 'object') return undefined;

  const directCandidates: unknown[] = [
    agentOrSession.cwd,
    agentOrSession.options?.cwd,
    agentOrSession.workspace?.cwd,
    agentOrSession.workspace?.path,
    agentOrSession.session?.cwd,
    agentOrSession.session?.header?.cwd,
    agentOrSession.header?.cwd,
    agentOrSession.agent?.cwd,
    agentOrSession.agent?.options?.cwd,
    agentOrSession.agent?.session?.cwd,
    agentOrSession.agent?.session?.header?.cwd
  ];
  for (const cand of directCandidates) {
    const hit = asNonEmptyString(cand);
    if (hit) return hit;
  }

  const fromInlineWorkspace =
    extractWorkspaceEntryCwd(agentOrSession.workspace, ctx) ??
    extractWorkspaceEntryCwd(agentOrSession.agent?.workspace, ctx);
  if (fromInlineWorkspace) return fromInlineWorkspace;

  const directEnvId =
    asNonEmptyString(agentOrSession.environmentId) ??
    asNonEmptyString(agentOrSession.defaultEnvironmentId) ??
    asNonEmptyString(agentOrSession.options?.environmentId) ??
    asNonEmptyString(agentOrSession.session?.header?.environmentId) ??
    asNonEmptyString(agentOrSession.header?.environmentId) ??
    asNonEmptyString(agentOrSession.agent?.environmentId);
  if (directEnvId) {
    const fromDirectEnv = extractWorkspaceEntryCwd({ defaultEnvironmentId: directEnvId }, ctx);
    if (fromDirectEnv) return fromDirectEnv;
  }

  const workspaceId =
    asNonEmptyString(agentOrSession.workspaceId) ??
    asNonEmptyString(agentOrSession.options?.workspaceId) ??
    asNonEmptyString(agentOrSession.session?.header?.workspaceId) ??
    asNonEmptyString(agentOrSession.header?.workspaceId) ??
    asNonEmptyString(agentOrSession.agent?.workspaceId) ??
    asNonEmptyString(agentOrSession.agent?.options?.workspaceId);

  const sessionId =
    asNonEmptyString(agentOrSession.session?.id) ??
    asNonEmptyString(agentOrSession.sessionId) ??
    asNonEmptyString(agentOrSession.agent?.session?.id) ??
    asNonEmptyString(agentOrSession.agent?.id) ??
    asNonEmptyString(agentOrSession.id);

  if (sessionId && typeof ctx?.agents?.get === 'function') {
    const liveAgent = ctx.agents.get(sessionId);
    const fromLiveAgent =
      asNonEmptyString(liveAgent?.cwd) ??
      asNonEmptyString(liveAgent?.options?.cwd) ??
      asNonEmptyString(liveAgent?.session?.header?.cwd) ??
      extractWorkspaceEntryCwd(liveAgent?.workspace, ctx);
    if (fromLiveAgent) return fromLiveAgent;
  }

  if (sessionId && typeof ctx?.sessions?.get === 'function') {
    const liveSession = ctx.sessions.get(sessionId);
    const fromLiveSession =
      asNonEmptyString(liveSession?.cwd) ?? asNonEmptyString(liveSession?.header?.cwd);
    if (fromLiveSession) return fromLiveSession;
  }

  const registry = ctx?.workspaceRegistry;
  if (workspaceId && typeof registry?.get === 'function') {
    const ws = registry.get(workspaceId);
    const wsCwd = extractWorkspaceEntryCwd(ws, ctx);
    if (wsCwd) return wsCwd;
  }

  if (typeof registry?.list === 'function') {
    const list = registry.list();
    if (Array.isArray(list)) {
      if (workspaceId) {
        const byWsId = list.find((w: any) => w && String(w.id ?? '') === workspaceId);
        const wsCwd = extractWorkspaceEntryCwd(byWsId, ctx);
        if (wsCwd) return wsCwd;
      }
      if (sessionId) {
        const bySession = list.find((w: any) => {
          const sids = Array.isArray(w?.sessionIds)
            ? w.sessionIds
            : Array.isArray(w?.record?.sessionIds)
              ? w.record.sessionIds
              : undefined;
          return Boolean(sids && sids.includes(sessionId));
        });
        const wsCwd = extractWorkspaceEntryCwd(bySession, ctx);
        if (wsCwd) return wsCwd;
      }
    }
  }

  return undefined;
}

export function isTrustedWorkshopPath(
  cwd: string | undefined,
  defaultWorkshopDir: string,
  trustedPaths: readonly string[]
): boolean {
  const target = cwd ? normalizeWorkspacePath(cwd) : '';
  if (!target) return false;
  const normDefault = defaultWorkshopDir ? normalizeWorkspacePath(defaultWorkshopDir) : '';
  if (normDefault && target === normDefault) return true;
  for (const trusted of trustedPaths) {
    const normTrusted = trusted ? normalizeWorkspacePath(trusted) : '';
    if (normTrusted && target === normTrusted) return true;
  }
  return false;
}

function summarizeWorkspaceFiles(workspaceCwd: string): string {
  if (!workspaceCwd || !existsSync(workspaceCwd)) return 'none';
  const found: string[] = [];
  for (const topFile of ['manifest.json', 'package.json', WORKSHOP_MARKER_FILE]) {
    if (existsSync(join(workspaceCwd, topFile))) found.push(topFile);
  }
  if (existsSync(join(workspaceCwd, WORKSHOP_WORKFLOW_DIR, WORKSHOP_WORKFLOW_FILE))) {
    found.push('.worknerve/workflow.json');
  }
  for (const subDir of ['connectors', 'fixtures']) {
    const subPath = join(workspaceCwd, subDir);
    if (!existsSync(subPath)) continue;
    try {
      const st = lstatSync(subPath);
      if (!st.isSymbolicLink() && st.isDirectory()) {
        const files = readdirSync(subPath)
          .filter(f => !f.startsWith('.'))
          .sort()
          .slice(0, 4);
        if (files.length > 0) found.push(`${subDir}/(${files.join(',')})`);
      }
    } catch {
      /* ignore unreadable subdirectory */
    }
  }
  return found.length > 0 ? found.join(', ') : 'empty';
}

export function isValidWorkshopWorkflowStage(value: unknown): value is WorkshopWorkflowStage {
  return typeof value === 'string' && Object.hasOwn(WORKSHOP_STAGE_META, value);
}

export function getWorkshopWorkflowStageMeta(stage: WorkshopWorkflowStage) {
  return WORKSHOP_STAGE_META[stage];
}

function truncateCodePoints(text: string, maxChars: number): string {
  const chars = Array.from(text.trim());
  return chars.length <= maxChars ? chars.join('') : chars.slice(0, maxChars).join('');
}

function scrubCleanField(raw: unknown, maxChars = 160): string | undefined {
  const str = asNonEmptyString(raw);
  if (!str) return undefined;
  const scrubbed = scrubSecretText(str).replace(/[\r\n\t]+/g, ' ').trim();
  if (!scrubbed) return undefined;
  return truncateCodePoints(scrubbed, maxChars);
}

export function sanitizeWorkflowBaseUrl(rawUrl: unknown): string | undefined {
  const str = asNonEmptyString(rawUrl);
  if (!str) return undefined;
  try {
    const parsed = new URL(str);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined;
    parsed.username = '';
    parsed.password = '';
    parsed.search = '';
    parsed.hash = '';
    const formatted =
      parsed.pathname === '/' ? parsed.origin : `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
    const scrubbed = scrubSecretText(formatted);
    if (findForbiddenSecretPath(scrubbed)) return undefined;
    return truncateCodePoints(scrubbed, 160);
  } catch {
    if (str.includes('@') || str.includes('?') || str.includes('#')) return undefined;
    const scrubbed = scrubSecretText(str);
    if (!/^[A-Za-z0-9._:/-]+$/.test(scrubbed) || findForbiddenSecretPath(scrubbed)) return undefined;
    return truncateCodePoints(scrubbed, 120);
  }
}

export function defaultChoicesForWorkshopStage(stage: WorkshopWorkflowStage): readonly WorkshopWorkflowChoice[] {
  switch (stage) {
    case 'S0_DISCOVER':
      return Object.freeze([
        Object.freeze({
          id: 'discover-start',
          label: '开始引导初始化',
          prompt: '请按 worknerve-adapter-init 扫描并发现可接入的研发平台，给出编号选项。',
          recommended: true
        }),
        Object.freeze({
          id: 'discover-url',
          label: '输入公司平台地址',
          prompt: '我想直接提供公司研发平台地址（GitLab / Jenkins / 需求门户）开始配置。'
        }),
        Object.freeze({
          id: 'discover-template',
          label: '试用基础企业模板',
          prompt: '请基于内置基础企业模板开始初始化 Adapter 配置。'
        })
      ]);
    case 'S1_PROBE':
      return Object.freeze([
        Object.freeze({
          id: 'probe-run',
          label: '探测已选平台字段',
          prompt: '请继续探测已选平台的只读接口与字段结构，并给出下一步选项。',
          recommended: true
        }),
        Object.freeze({
          id: 'probe-author',
          label: '进入配置编排',
          prompt: '平台字段已确认，请进入第 3 步编排 6 层零凭据 Adapter 配置。'
        }),
        Object.freeze({
          id: 'probe-more',
          label: '补充其他平台',
          prompt: '我想回到平台选择补充或排除其他研发平台。'
        })
      ]);
    case 'S2_AUTHOR':
      return Object.freeze([
        Object.freeze({
          id: 'author-dry-run',
          label: '立即试跑预览',
          prompt: '请对当前编排的 Adapter 候选配置执行只读试跑预览验证。',
          recommended: true
        }),
        Object.freeze({
          id: 'author-tune',
          label: '微调字段与状态映射',
          prompt: '我想微调当前 Adapter 的需求字段、状态语义或关联规则映射。'
        }),
        Object.freeze({
          id: 'author-layer',
          label: '添加自定义图层',
          prompt: '请帮我为当前 Adapter 添加一个声明式自定义业务图层。'
        })
      ]);
    case 'S3_DRY_RUN':
      return Object.freeze([
        Object.freeze({
          id: 'dryrun-approve',
          label: '发起人工审批安装',
          prompt: '试跑结果确认无误，请发起本机人工审批卡片准备热安装。',
          recommended: true
        }),
        Object.freeze({
          id: 'dryrun-rewind',
          label: '回退微调映射',
          prompt: '试跑结果需要调整，请回到第 3 步微调映射后再试跑。'
        }),
        Object.freeze({
          id: 'dryrun-detail',
          label: '查看试跑样本详情',
          prompt: '请展示本次试跑各数据源的样本字段映射与告警详情。'
        })
      ]);
    case 'S4_APPROVE':
      return Object.freeze([
        Object.freeze({
          id: 'approve-verify',
          label: '检查审批与登录状态',
          prompt: '我已完成审批确认，请检查安装结果并引导成员凭据登录。',
          recommended: true
        }),
        Object.freeze({
          id: 'approve-reopen',
          label: '重新发起审批卡片',
          prompt: '请为当前候选 Adapter 重新发起本机人工审批确认卡片。'
        }),
        Object.freeze({
          id: 'approve-rewind',
          label: '回退修改配置',
          prompt: '暂不安装，请回到配置编排阶段继续修改草稿。'
        })
      ]);
    case 'S5_MEMBER_VERIFY':
      return Object.freeze([
        Object.freeze({
          id: 'verify-open-map',
          label: '打开业务地图登录',
          prompt: '请检查待登录数据源并协助完成本地只读凭据接入与首次同步。',
          recommended: true
        }),
        Object.freeze({
          id: 'verify-detect-auth',
          label: '检测本机已有凭据',
          prompt: '请检测各数据源连通状态，协助复用本机凭据并触发首次同步。'
        }),
        Object.freeze({
          id: 'verify-evolve',
          label: '继续补充或演进配置',
          prompt: '我想在已安装 Adapter 基础上继续补充数据源或调整映射规则。'
        })
      ]);
    case 'COMPLETED':
      return Object.freeze([
        Object.freeze({
          id: 'completed-evolve',
          label: '演进或新增数据源',
          prompt: '请检查当前已安装的企业 Adapter 状态，协助新增数据源或演进规则。',
          recommended: true
        }),
        Object.freeze({
          id: 'completed-status',
          label: '查看连接与同步状态',
          prompt: '请调用只读状态工具查看各数据源连接与同步健康度。'
        })
      ]);
  }
}

function sanitizeWorkflowTargets(rawList: unknown): readonly WorkshopWorkflowTarget[] {
  if (!Array.isArray(rawList)) return Object.freeze([]);
  const out: WorkshopWorkflowTarget[] = [];
  const seen = new Set<string>();
  for (const item of rawList) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const label = scrubCleanField(rec.label, 64);
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const platform = scrubCleanField(rec.platform, 64);
    const baseUrl = sanitizeWorkflowBaseUrl(rec.baseUrl);
    const rawStatus = asNonEmptyString(rec.status);
    const status: WorkshopWorkflowTarget['status'] =
      rawStatus === 'probed' || rawStatus === 'excluded' ? rawStatus : 'selected';
    out.push(
      Object.freeze({
        label,
        ...(platform ? { platform } : {}),
        ...(baseUrl ? { baseUrl } : {}),
        status
      })
    );
    if (out.length >= 16) break;
  }
  return Object.freeze(out);
}

function sanitizeExcludedTargets(rawList: unknown): readonly string[] {
  if (!Array.isArray(rawList)) return Object.freeze([]);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of rawList) {
    const clean = scrubCleanField(item, 64);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 16) break;
  }
  return Object.freeze(out);
}

function sanitizeWorkflowChoices(
  rawList: unknown,
  fallbackStage: WorkshopWorkflowStage
): readonly WorkshopWorkflowChoice[] {
  if (!Array.isArray(rawList) || rawList.length < 2) {
    return defaultChoicesForWorkshopStage(fallbackStage);
  }
  const out: WorkshopWorkflowChoice[] = [];
  for (let i = 0; i < rawList.length && out.length < 4; i += 1) {
    const item = rawList[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const label = scrubCleanField(rec.label, MAX_CHOICE_LABEL_CHARS);
    const prompt = scrubCleanField(rec.prompt, 240);
    if (!label || !prompt) continue;
    const id = scrubCleanField(rec.id, 48)?.replace(/[^A-Za-z0-9._-]+/g, '-') || `choice-${out.length + 1}`;
    out.push(
      Object.freeze({
        id,
        label,
        prompt,
        ...(rec.recommended === true ? { recommended: true } : {})
      })
    );
  }
  if (out.length < 2) return defaultChoicesForWorkshopStage(fallbackStage);
  if (!out.some(c => c.recommended === true)) {
    out[0] = Object.freeze({ ...out[0]!, recommended: true });
  }
  return Object.freeze(out);
}

function sanitizeDryRunSummary(raw: unknown): WorkshopWorkflowDryRunSummary | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const rec = raw as Record<string, unknown>;
  if (typeof rec.ok !== 'boolean') return undefined;
  const clampCount = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(100_000, Math.floor(v)) : 0;
  const checkedAt = scrubCleanField(rec.checkedAt, 48) ?? new Date(0).toISOString();
  return Object.freeze({
    ok: rec.ok,
    requirementCount: clampCount(rec.requirementCount),
    taskCount: clampCount(rec.taskCount),
    documentCount: clampCount(rec.documentCount),
    checkedAt
  });
}

function sanitizeWorkflowHistory(rawList: unknown): readonly WorkshopWorkflowHistoryEntry[] {
  if (!Array.isArray(rawList)) return Object.freeze([]);
  const parsed: WorkshopWorkflowHistoryEntry[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    if (!isValidWorkshopWorkflowStage(rec.stage)) continue;
    const note = scrubCleanField(rec.note, 160) ?? rec.stage;
    const at = scrubCleanField(rec.at, 48) ?? new Date(0).toISOString();
    parsed.push(Object.freeze({ stage: rec.stage, note, at }));
  }
  return Object.freeze(parsed.slice(-MAX_WORKFLOW_HISTORY_ENTRIES));
}

function sanitizeCandidateManifestPath(rawPath: unknown): string | undefined {
  const clean = scrubCleanField(rawPath, 260);
  if (!clean || clean.includes('\0') || findForbiddenSecretPath(clean)) return undefined;
  return clean;
}

function buildWorkflowSteps(stage: WorkshopWorkflowStage): readonly WorkshopWorkflowStepItem[] {
  if (stage === 'COMPLETED') {
    return Object.freeze(
      WORKSHOP_ACTIVE_STEPS.map(s => Object.freeze({ ...s, status: 'done' as const }))
    );
  }
  const currentStep = WORKSHOP_STAGE_META[stage].stepNumber;
  return Object.freeze(
    WORKSHOP_ACTIVE_STEPS.map(s =>
      Object.freeze({
        ...s,
        status: s.stepNumber < currentStep ? ('done' as const) : s.stepNumber === currentStep ? ('current' as const) : ('pending' as const)
      })
    )
  );
}

function resolveValidatedWorkflowPaths(
  workspaceCwd: string,
  mode: 'read' | 'write'
): Readonly<{ canonicalRoot: string; dotDir: string; workflowFile: string }> | undefined {
  const clean = asNonEmptyString(workspaceCwd);
  if (!clean || !isAbsolute(clean) || clean.split(/[\\/]+/).some(seg => seg === '..')) {
    if (mode === 'write') throw new Error('Invalid workshop workspace path: path traversal or relative path rejected');
    return undefined;
  }
  if (!existsSync(clean)) {
    if (mode === 'write') throw new Error(`Workshop workspace directory does not exist: ${clean}`);
    return undefined;
  }
  const rootStat = lstatSync(clean);
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    if (mode === 'write') throw new Error('Refusing to access workflow state inside symlink or non-directory workspace');
    return undefined;
  }
  const canonicalRoot = resolve(clean);
  const dotDir = resolve(canonicalRoot, WORKSHOP_WORKFLOW_DIR);
  if (!dotDir.startsWith(canonicalRoot + sep)) {
    if (mode === 'write') throw new Error('Workflow directory escapes workshop workspace');
    return undefined;
  }
  if (existsSync(dotDir)) {
    const dotStat = lstatSync(dotDir);
    if (dotStat.isSymbolicLink() || !dotStat.isDirectory()) {
      if (mode === 'write') throw new Error('Refusing to access symlinked or non-directory .worknerve');
      return undefined;
    }
  }
  const workflowFile = resolve(dotDir, WORKSHOP_WORKFLOW_FILE);
  if (!workflowFile.startsWith(dotDir + sep)) {
    if (mode === 'write') throw new Error('Workflow file escapes .worknerve directory');
    return undefined;
  }
  if (existsSync(workflowFile)) {
    const fileStat = lstatSync(workflowFile);
    if (fileStat.isSymbolicLink() || !fileStat.isFile()) {
      if (mode === 'write') throw new Error('Refusing to access symlinked or non-regular workflow.json');
      return undefined;
    }
    if (mode === 'read' && fileStat.size > MAX_WORKFLOW_JSON_BYTES) {
      return undefined;
    }
  }
  return Object.freeze({ canonicalRoot, dotDir, workflowFile });
}

export function normalizeWorkshopWorkflowState(
  raw: Readonly<Record<string, unknown>>,
  fallbackUpdatedAt?: string
): WorkshopWorkflowState | undefined {
  const stage: WorkshopWorkflowStage = isValidWorkshopWorkflowStage(raw.stage) ? raw.stage : 'S0_DISCOVER';
  const meta = WORKSHOP_STAGE_META[stage];
  const updatedAt = scrubCleanField(raw.updatedAt, 48) ?? fallbackUpdatedAt ?? new Date(0).toISOString();
  const selectedTargets = sanitizeWorkflowTargets(raw.selectedTargets);
  const excludedTargets = sanitizeExcludedTargets(raw.excludedTargets);
  const candidateManifestPath = sanitizeCandidateManifestPath(raw.candidateManifestPath);
  const lastDryRunSummary = sanitizeDryRunSummary(raw.lastDryRunSummary);
  const nextChoices = sanitizeWorkflowChoices(raw.nextChoices, stage);
  const history = sanitizeWorkflowHistory(raw.history);

  const candidate: WorkshopWorkflowState = Object.freeze({
    schemaVersion: WORKSHOP_WORKFLOW_SCHEMA_VERSION,
    stage,
    stepNumber: meta.stepNumber,
    totalSteps: 6,
    stageLabel: meta.stageLabel,
    updatedAt,
    ...(raw.rewound === true ? { rewound: true } : {}),
    selectedTargets,
    excludedTargets,
    ...(candidateManifestPath ? { candidateManifestPath } : {}),
    ...(lastDryRunSummary ? { lastDryRunSummary } : {}),
    nextChoices,
    history
  });

  if (findForbiddenSecretPath(candidate)) {
    return undefined;
  }
  return candidate;
}

export function readWorkshopWorkflowState(workspaceCwd: string): WorkshopWorkflowState | undefined {
  try {
    const paths = resolveValidatedWorkflowPaths(workspaceCwd, 'read');
    if (!paths || !existsSync(paths.workflowFile)) return undefined;
    const rawText = readFileSync(paths.workflowFile, 'utf8');
    if (Buffer.byteLength(rawText, 'utf8') > MAX_WORKFLOW_JSON_BYTES) return undefined;
    const scrubbedText = scrubSecretText(rawText);
    const parsed = JSON.parse(scrubbedText);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined;
    const rec = parsed as Readonly<Record<string, unknown>>;
    if (rec.schemaVersion !== undefined && rec.schemaVersion !== WORKSHOP_WORKFLOW_SCHEMA_VERSION) {
      return undefined;
    }
    return normalizeWorkshopWorkflowState(rec);
  } catch {
    return undefined;
  }
}

export function writeWorkshopWorkflowState(
  workspaceCwd: string,
  stateInput: Partial<WorkshopWorkflowState> & Readonly<{ stage: WorkshopWorkflowStage }>
): WorkshopWorkflowState {
  const paths = resolveValidatedWorkflowPaths(workspaceCwd, 'write')!;
  const secretKeyHit = findForbiddenSecretPath(stateInput);
  if (secretKeyHit && /\.(?:token|secret|password|passwd|cookie|apikey|authorization|privatekey)/i.test(secretKeyHit)) {
    throw new Error(`Refusing to write forbidden secret key into workflow.json at ${secretKeyHit}`);
  }
  const normalized = normalizeWorkshopWorkflowState(
    stateInput as unknown as Readonly<Record<string, unknown>>,
    stateInput.updatedAt ?? new Date().toISOString()
  );
  if (!normalized) {
    throw new Error('Refusing to persist workflow state failing zero-secret validation');
  }
  const serialized = scrubSecretText(JSON.stringify(normalized, null, 2) + '\n');
  if (Buffer.byteLength(serialized, 'utf8') > MAX_WORKFLOW_JSON_BYTES) {
    throw new Error(`Workflow state exceeds ${MAX_WORKFLOW_JSON_BYTES} byte limit`);
  }
  if (findForbiddenSecretPath(JSON.parse(serialized))) {
    throw new Error('Refusing to write workflow.json containing residual secret pattern');
  }
  mkdirSync(paths.dotDir, { recursive: true });
  if (lstatSync(paths.dotDir).isSymbolicLink()) {
    throw new Error('Refusing to write inside symlinked .worknerve directory');
  }
  if (existsSync(paths.workflowFile) && lstatSync(paths.workflowFile).isSymbolicLink()) {
    throw new Error('Refusing to overwrite symlinked workflow.json');
  }
  writeFileSync(paths.workflowFile, serialized, 'utf8');
  return normalized;
}

export function reconcileWorkshopWorkflowState(
  persisted: WorkshopWorkflowState | null | undefined,
  facts: WorkshopWorkflowFacts
): ReconciledWorkshopWorkflowState {
  const isInstalled = Boolean(facts.installedAdapter);
  const hasManifestOnDisk = Boolean(facts.hasManifestOnDisk);
  const hasSyncedBusinessData = Boolean(facts.hasSyncedBusinessData);
  const pendingLoginCount =
    typeof facts.pendingLoginCount === 'number' && Number.isFinite(facts.pendingLoginCount) && facts.pendingLoginCount > 0
      ? Math.floor(facts.pendingLoginCount)
      : 0;

  const persistedStage: WorkshopWorkflowStage = persisted?.stage ?? 'S0_DISCOVER';
  const explicitlyRewound = persisted?.rewound === true;
  let effectiveStage: WorkshopWorkflowStage = persistedStage;

  if (isInstalled && hasSyncedBusinessData) {
    if (!explicitlyRewound) {
      effectiveStage = 'COMPLETED';
    }
  } else if (isInstalled && !hasSyncedBusinessData) {
    if (!explicitlyRewound) {
      effectiveStage = 'S5_MEMBER_VERIFY';
    }
  } else {
    // !isInstalled: objective truth demotes stale S5_MEMBER_VERIFY / COMPLETED,
    // and promotes untouched S0_DISCOVER when manifest.json already exists on disk.
    if (persistedStage === 'S5_MEMBER_VERIFY' || persistedStage === 'COMPLETED') {
      effectiveStage = persisted?.lastDryRunSummary
        ? 'S3_DRY_RUN'
        : hasManifestOnDisk || Boolean(persisted?.candidateManifestPath)
          ? 'S2_AUTHOR'
          : 'S0_DISCOVER';
    } else if (persistedStage === 'S0_DISCOVER' && hasManifestOnDisk && !explicitlyRewound) {
      effectiveStage = persisted?.lastDryRunSummary ? 'S3_DRY_RUN' : 'S2_AUTHOR';
    }
  }

  const meta = WORKSHOP_STAGE_META[effectiveStage];
  const selectedTargets = persisted?.selectedTargets ?? Object.freeze([]);
  const excludedTargets = persisted?.excludedTargets ?? Object.freeze([]);
  const history = persisted?.history ?? Object.freeze([]);
  const nextChoices =
    persisted && effectiveStage === persistedStage
      ? persisted.nextChoices
      : defaultChoicesForWorkshopStage(effectiveStage);

  const hasProgress =
    effectiveStage !== 'S0_DISCOVER' ||
    selectedTargets.length > 0 ||
    excludedTargets.length > 0 ||
    Boolean(persisted?.candidateManifestPath) ||
    Boolean(persisted?.lastDryRunSummary) ||
    history.length > 0 ||
    hasManifestOnDisk;

  return Object.freeze({
    schemaVersion: WORKSHOP_WORKFLOW_SCHEMA_VERSION,
    stage: effectiveStage,
    persistedStage,
    stepNumber: meta.stepNumber,
    totalSteps: 6,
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
    steps: buildWorkflowSteps(effectiveStage),
    facts: Object.freeze({
      installed: isInstalled,
      hasManifestOnDisk,
      hasSyncedBusinessData,
      pendingLoginCount
    })
  });
}

function mergeWorkflowTargets(
  existing: readonly WorkshopWorkflowTarget[],
  incoming: readonly WorkshopWorkflowTarget[],
  excluded: readonly string[]
): readonly WorkshopWorkflowTarget[] {
  const excludedKeys = new Set(excluded.map(e => e.toLowerCase()));
  const byKey = new Map<string, WorkshopWorkflowTarget>();
  for (const item of existing) {
    byKey.set(item.label.toLowerCase(), item);
  }
  for (const item of incoming) {
    const key = item.label.toLowerCase();
    const prev = byKey.get(key);
    byKey.set(
      key,
      Object.freeze({
        label: item.label,
        ...((item.platform ?? prev?.platform) ? { platform: item.platform ?? prev?.platform } : {}),
        ...((item.baseUrl ?? prev?.baseUrl) ? { baseUrl: item.baseUrl ?? prev?.baseUrl } : {}),
        status: excludedKeys.has(key)
          ? 'excluded'
          : item.status === 'probed' || prev?.status === 'probed'
            ? (item.status === 'excluded' ? 'excluded' : 'probed')
            : item.status
      })
    );
  }
  for (const [key, val] of byKey.entries()) {
    if (excludedKeys.has(key) && val.status !== 'excluded') {
      byKey.set(key, Object.freeze({ ...val, status: 'excluded' }));
    }
  }
  return sanitizeWorkflowTargets([...byKey.values()]);
}

export function mutateWorkshopWorkflowState(
  workspaceCwd: string,
  mutation: WorkshopWorkflowMutationInput
): WorkshopWorkflowState | undefined {
  const now = (mutation.nowIso ?? (() => new Date().toISOString()))();
  const existing = readWorkshopWorkflowState(workspaceCwd);

  if (mutation.action === 'reset') {
    const paths = resolveValidatedWorkflowPaths(workspaceCwd, 'write')!;
    if (!mutation.installed && !mutation.hasManifestOnDisk) {
      if (existsSync(paths.workflowFile)) {
        unlinkSync(paths.workflowFile);
      }
      return undefined;
    }
    return writeWorkshopWorkflowState(workspaceCwd, {
      stage: 'S0_DISCOVER',
      updatedAt: now,
      rewound: true,
      selectedTargets: Object.freeze([]),
      excludedTargets: Object.freeze([]),
      nextChoices: defaultChoicesForWorkshopStage('S0_DISCOVER'),
      history: Object.freeze([
        Object.freeze({
          stage: 'S0_DISCOVER',
          note: scrubCleanField(mutation.note, 160) ?? 'Reset onboarding workflow',
          at: now
        })
      ])
    });
  }

  if (mutation.action === 'rewind') {
    const currentStage: WorkshopWorkflowStage =
      existing?.stage ?? (mutation.installed ? 'S5_MEMBER_VERIFY' : mutation.hasManifestOnDisk ? 'S2_AUTHOR' : 'S0_DISCOVER');
    const currentRank = WORKSHOP_STAGE_META[currentStage].rank;
    let targetStage: WorkshopWorkflowStage;
    if (mutation.stage && WORKSHOP_STAGE_META[mutation.stage].rank < currentRank) {
      targetStage = mutation.stage;
    } else if (currentStage === 'COMPLETED' || currentStage === 'S5_MEMBER_VERIFY') {
      targetStage = 'S4_APPROVE';
    } else {
      const prevRank = Math.max(0, currentRank - 1);
      targetStage = WORKSHOP_WORKFLOW_STAGE_ORDER[prevRank] ?? 'S0_DISCOVER';
    }
    const nextHistory = [
      ...(existing?.history ?? []),
      Object.freeze({
        stage: targetStage,
        note: scrubCleanField(mutation.note, 160) ?? `Rewound from ${currentStage} to ${targetStage}`,
        at: now
      })
    ].slice(-MAX_WORKFLOW_HISTORY_ENTRIES);

    return writeWorkshopWorkflowState(workspaceCwd, {
      ...(existing ?? {}),
      stage: targetStage,
      updatedAt: now,
      rewound: true,
      selectedTargets: existing?.selectedTargets ?? Object.freeze([]),
      excludedTargets: existing?.excludedTargets ?? Object.freeze([]),
      nextChoices: mutation.nextChoices
        ? sanitizeWorkflowChoices(mutation.nextChoices, targetStage)
        : defaultChoicesForWorkshopStage(targetStage),
      history: Object.freeze(nextHistory)
    });
  }

  // action === 'update'
  const baseStage: WorkshopWorkflowStage = existing?.stage ?? 'S0_DISCOVER';
  let nextStage: WorkshopWorkflowStage = mutation.stage ?? baseStage;
  if (mutation.advanceOnly && mutation.stage) {
    nextStage =
      WORKSHOP_STAGE_META[mutation.stage].rank >= WORKSHOP_STAGE_META[baseStage].rank
        ? mutation.stage
        : baseStage;
  }

  const nextExcluded =
    mutation.excludedTargets !== undefined
      ? sanitizeExcludedTargets(mutation.excludedTargets)
      : (existing?.excludedTargets ?? Object.freeze([]));

  const incomingTargets =
    mutation.selectedTargets !== undefined ? sanitizeWorkflowTargets(mutation.selectedTargets) : undefined;
  const nextTargets =
    incomingTargets !== undefined
      ? mutation.mergeTargets
        ? mergeWorkflowTargets(existing?.selectedTargets ?? [], incomingTargets, nextExcluded)
        : mergeWorkflowTargets([], incomingTargets, nextExcluded)
      : mergeWorkflowTargets(existing?.selectedTargets ?? [], [], nextExcluded);

  const nextCandidatePath =
    mutation.candidateManifestPath !== undefined
      ? sanitizeCandidateManifestPath(mutation.candidateManifestPath)
      : existing?.candidateManifestPath;
  const nextDryRun =
    mutation.lastDryRunSummary !== undefined
      ? sanitizeDryRunSummary(mutation.lastDryRunSummary)
      : existing?.lastDryRunSummary;

  const stageChanged = nextStage !== baseStage || !existing;
  const nextChoices = mutation.nextChoices
    ? sanitizeWorkflowChoices(mutation.nextChoices, nextStage)
    : stageChanged
      ? defaultChoicesForWorkshopStage(nextStage)
      : existing.nextChoices;

  const nextRewound =
    nextStage === 'S5_MEMBER_VERIFY' || nextStage === 'COMPLETED'
      ? false
      : existing?.rewound === true ||
        (Boolean(mutation.installed) && !mutation.advanceOnly && WORKSHOP_STAGE_META[nextStage].rank < WORKSHOP_STAGE_META.S5_MEMBER_VERIFY.rank);

  const noteText = scrubCleanField(mutation.note, 160);
  const nextHistory =
    noteText || stageChanged
      ? [
          ...(existing?.history ?? []),
          Object.freeze({
            stage: nextStage,
            note: noteText ?? `Updated stage to ${nextStage}`,
            at: now
          })
        ].slice(-MAX_WORKFLOW_HISTORY_ENTRIES)
      : (existing?.history ?? Object.freeze([]));

  return writeWorkshopWorkflowState(workspaceCwd, {
    stage: nextStage,
    updatedAt: now,
    ...(nextRewound ? { rewound: true } : {}),
    selectedTargets: nextTargets,
    excludedTargets: nextExcluded,
    ...(nextCandidatePath ? { candidateManifestPath: nextCandidatePath } : {}),
    ...(nextDryRun ? { lastDryRunSummary: nextDryRun } : {}),
    nextChoices,
    history: Object.freeze(nextHistory)
  });
}

/**
 * Builds a compact (<450 tokens; typically ~370 tokens) `<worknerve-workshop-context>` prompt
 * block for trusted Adapter Workshop workspaces, including reconciled `.worknerve/workflow.json`
 * checkpoint state and a deferred metadata index pointing to up to 6 bundled `SKILL.md` paths.
 */
export function buildWorkshopWorkspacePromptContext(input: WorkshopPromptContextInput): string {
  const cleanCwd = normalizeWorkspacePath(input.workspaceCwd);
  const adapter = input.installedAdapter;
  const adapterLine = adapter
    ? `${adapter.packageId}@${adapter.packageVersion} (sources=${String(adapter.topologyCount ?? 0)}${
        adapter.platforms?.length ? `, plugins=${adapter.platforms.slice(0, 5).join(',')}` : ''
      })`
    : 'none (Stage A initial onboarding)';

  const safeHosts = (input.localHosts ?? [])
    .filter(h => /^[A-Za-z0-9._:-]{2,80}$/.test(h))
    .slice(0, 6);
  const hostsLine = safeHosts.length > 0 ? safeHosts.join(', ') : 'none detected';

  const activeQuarantines = input.quarantines
    .slice(0, 5)
    .map(q => `${q.groupKey}(${q.status})`)
    .join(', ');
  const govLine = `open ED-07 feedback=${String(input.openFeedbackCount)}, quarantines=${activeQuarantines || 'none'}`;

  const wf =
    input.workflowState ??
    reconcileWorkshopWorkflowState(readWorkshopWorkflowState(input.workspaceCwd), {
      installedAdapter: input.installedAdapter ?? null,
      hasManifestOnDisk: Boolean(input.workspaceCwd && existsSync(join(input.workspaceCwd, 'manifest.json'))),
      hasSyncedBusinessData: Boolean(input.hasSyncedBusinessData),
      pendingLoginCount: input.pendingLoginCount ?? 0
    });

  const targetsSummary =
    wf.selectedTargets.length > 0
      ? wf.selectedTargets
          .slice(0, 4)
          .map(t => `${t.label}(${t.status})`)
          .join(', ')
      : 'none';
  const dryRunSummary = wf.lastDryRunSummary
    ? `${wf.lastDryRunSummary.ok ? 'ok' : 'fail'}(req=${wf.lastDryRunSummary.requirementCount},task=${wf.lastDryRunSummary.taskCount},doc=${wf.lastDryRunSummary.documentCount})`
    : 'none';
  const wfLine1 = `Workflow Checkpoint: [${wf.stepNumber}/${wf.totalSteps}] ${wf.stage} (${wf.stageLabel})${
    wf.persistedStage !== wf.stage ? ` [reconciled from ${wf.persistedStage}]` : ''
  }`;
  const wfLine2 = `  Targets: ${targetsSummary} | DryRun: ${dryRunSummary}${
    wf.excludedTargets.length > 0 ? ` | Excluded: ${wf.excludedTargets.slice(0, 3).join(',')}` : ''
  }`;
  const resumeLine =
    'Resume Directive: Reconcile facts via worknerve_workshop_workflow; show [N/6] header + 2-4 numbered choices (1=推荐).';

  const orderedSkillNames = [
    ...(input.skillNames.includes('worknerve-adapter-init') ? ['worknerve-adapter-init'] : []),
    ...input.skillNames.filter(n => n !== 'worknerve-adapter-init')
  ];
  const cleanSkillsRoot = input.skillsDir ? input.skillsDir.replace(/\\/g, '/').replace(/\/+$/, '') : '';
  const skillsHeader = cleanSkillsRoot
    ? `Deferred Skills Index (root=${cleanSkillsRoot}; read <root>/<skill>/SKILL.md):`
    : 'Deferred Skills Index (read SKILL.md on demand):';
  const skillIndexLines = orderedSkillNames.slice(0, 6).map(skillName => {
    const hint = SKILL_INDEX_HINTS[skillName] ?? 'WorkNerve Adapter Workshop skill';
    return `  - ${skillName}/SKILL.md: ${hint}`;
  });

  const block = [
    '<worknerve-workshop-context mode="adapter-workshop">',
    `Workspace: ${cleanCwd} (trusted WorkNerve Adapter Workshop; worknerve_workshop_* active; zero secrets; human approval required).`,
    `Installed Adapter: ${adapterLine}`,
    `Workspace Files: ${summarizeWorkspaceFiles(input.workspaceCwd)}`,
    `Local CLI Hosts: ${hostsLine}`,
    `Governance: ${govLine}`,
    wfLine1,
    wfLine2,
    resumeLine,
    skillsHeader,
    ...skillIndexLines,
    '</worknerve-workshop-context>'
  ].join('\n');

  return scrubSecretText(block);
}

/**
 * Repo-First source sync: writes clean zero-secret `manifest.json`, Git publishing scaffold
 * (`.gitignore`, starter `README.md`, publish-ready `package.json` with `"worknerveAdapter": true`,
 * `"worknerveSdkRange": "^1.0.0"`, `files`, and `scripts["check:manifest"]`),
 * `worknerve-adapter.workspace.json`, and `connectors/*` into the bound Workshop workspace
 * directory (zero SQLite / zero `node_modules` pollution).
 */
export function syncAdapterSourcesToWorkspace(
  workspaceCwd: string,
  manifest: TrustedAssetPackageManifest,
  customModulesSource?: Readonly<Record<string, string>>
): void {
  const cleanDir = asNonEmptyString(workspaceCwd);
  if (!cleanDir) throw new Error('workspaceCwd is required');
  const secretHit = findForbiddenSecretPath(manifest);
  if (secretHit) throw new Error(`Refusing to sync manifest with secret at ${secretHit}`);

  mkdirSync(cleanDir, { recursive: true });
  const rootStat = lstatSync(cleanDir);
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    throw new Error('Refusing to sync Adapter sources into a symlink or non-directory');
  }
  const canonicalRoot = resolve(cleanDir);

  const writeSafeFile = (relPath: string, content: string) => {
    const dst = resolve(canonicalRoot, relPath);
    if (dst !== canonicalRoot && !dst.startsWith(canonicalRoot + sep)) {
      throw new Error(`Path escapes workshop workspace: ${relPath}`);
    }
    mkdirSync(dirname(dst), { recursive: true });
    if (existsSync(dst) && lstatSync(dst).isSymbolicLink()) {
      throw new Error(`Refusing to overwrite symlink file: ${relPath}`);
    }
    writeFileSync(dst, content, 'utf8');
  };

  const writeSafeFileIfAbsent = (relPath: string, content: string) => {
    const dst = resolve(canonicalRoot, relPath);
    if (dst !== canonicalRoot && !dst.startsWith(canonicalRoot + sep)) {
      throw new Error(`Path escapes workshop workspace: ${relPath}`);
    }
    if (existsSync(dst)) {
      if (lstatSync(dst).isSymbolicLink()) {
        throw new Error(`Refusing symlink file in workshop workspace: ${relPath}`);
      }
      return;
    }
    mkdirSync(dirname(dst), { recursive: true });
    writeFileSync(dst, content, 'utf8');
  };

  writeSafeFile('manifest.json', JSON.stringify(manifest, null, 2) + '\n');
  writeWorkshopWorkspaceMarker(canonicalRoot, manifest.packageId);

  const existingPkg = readSafeJsonObject(join(canonicalRoot, 'package.json')) ?? {};
  const existingName = asNonEmptyString(existingPkg.name);
  const pkgName =
    existingName && existingName.startsWith('@worknerve-enterprise/')
      ? existingName
      : `@worknerve-enterprise/${slugifyPackageId(manifest.packageId)}`;

  const mergedFiles: string[] = [...REQUIRED_ADAPTER_PACKAGE_FILES];
  if (Array.isArray(existingPkg.files)) {
    for (const entry of existingPkg.files) {
      const cleanEntry = asNonEmptyString(entry);
      if (cleanEntry && !mergedFiles.includes(cleanEntry)) {
        mergedFiles.push(cleanEntry);
      }
    }
  }

  const existingScripts =
    existingPkg.scripts && typeof existingPkg.scripts === 'object' && !Array.isArray(existingPkg.scripts)
      ? (existingPkg.scripts as Readonly<Record<string, unknown>>)
      : {};
  const mergedScripts: Record<string, string> = {};
  for (const [k, v] of Object.entries(existingScripts)) {
    if (typeof v === 'string' && v.trim().length > 0) {
      mergedScripts[k] = v;
    }
  }
  if (!mergedScripts['check:manifest']) {
    mergedScripts['check:manifest'] = DEFAULT_CHECK_MANIFEST_SCRIPT;
  }

  const existingPublishConfig =
    existingPkg.publishConfig &&
    typeof existingPkg.publishConfig === 'object' &&
    !Array.isArray(existingPkg.publishConfig)
      ? existingPkg.publishConfig
      : undefined;

  const nextPkg: Record<string, unknown> = {
    ...existingPkg,
    name: pkgName,
    version: manifest.packageVersion,
    private: existingPkg.private === false ? false : true,
    type: 'module',
    worknerveAdapter: true,
    worknerveSdkRange: asNonEmptyString(existingPkg.worknerveSdkRange) ?? '^1.0.0',
    files: mergedFiles,
    ...(existingPublishConfig ? { publishConfig: existingPublishConfig } : {}),
    scripts: mergedScripts
  };
  const pkgSecretHit = findForbiddenSecretPath(nextPkg);
  if (pkgSecretHit) {
    throw new Error(`Refusing to sync package.json with secret at ${pkgSecretHit}`);
  }
  writeSafeFile('package.json', JSON.stringify(nextPkg, null, 2) + '\n');

  writeSafeFileIfAbsent('.gitignore', DEFAULT_ADAPTER_REPO_GITIGNORE);
  writeSafeFileIfAbsent('README.md', buildDefaultAdapterRepoReadme(pkgName, manifest.packageId));

  if (customModulesSource) {
    for (const [rawEntry, source] of Object.entries(customModulesSource)) {
      if (typeof source !== 'string') continue;
      const secretInSource = scanCustomSourceForSecrets(source);
      if (secretInSource) {
        throw new Error(`Refusing to sync connector source with secret (${secretInSource})`);
      }
      const norm = rawEntry.replace(/\\/g, '/').replace(/^\.\//, '');
      if (!norm || norm.includes('..') || norm.startsWith('/') || !SAFE_REPO_CONNECTOR_ENTRY_RE.test(norm)) {
        throw new Error(`Unsafe connector entry path: ${rawEntry}`);
      }
      const rel = norm.startsWith('connectors/') ? norm : `connectors/${basename(norm)}`;
      if (rel.includes('..') || !rel.startsWith('connectors/')) {
        throw new Error(`Connector path must stay under connectors/: ${rawEntry}`);
      }
      writeSafeFile(rel, source.endsWith('\n') ? source : source + '\n');
    }
  }
}
