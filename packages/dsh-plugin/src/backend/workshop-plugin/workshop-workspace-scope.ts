// Zero-Trust Workspace Scoping, Repo Candidate Detection, Turn-1 CWD Resolution,
// Compact Workshop Context (<400 tokens + ~80-token deferred SKILL.md index) &
// Repo-First Source Sync for `@worknerve/dsh-workshop-plugin` (ADR-0005).

import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync
} from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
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

const MAX_CANDIDATE_JSON_BYTES = 512 * 1024;
const SAFE_REPO_CONNECTOR_ENTRY_RE = /^[A-Za-z0-9._/-]+\.(?:ts|mts|js|mjs)$/;

const SKILL_INDEX_HINTS: Readonly<Record<string, string>> = Object.freeze({
  'worknerve-platform-inspector': 'L0/L1/L2 read-only portal & API probing',
  'worknerve-adapter-builder': '6-layer zero-secret manifest & L2 TS/ESM connector authoring',
  'worknerve-adapter-evolution': 'ED-07 triage, KnowledgeGuard recovery, intranet rebind & rollback',
  'worknerve-member-onboarding': 'Auth-A/B/C zero-secret local credential onboarding'
});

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

/**
 * Resolves the workspace CWD for an agent, session, tool exec, or prompt assembly context.
 * Handles Trap 1 (first-turn `agent/created` race) by checking direct `agent`/`session` CWD
 * properties, `ctx.agents.get(sessionId)`, AND `ctx.workspaceRegistry` (`workspaceId` & `sessionIds`).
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
      asNonEmptyString(liveAgent?.session?.header?.cwd);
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
    const wsCwd = asNonEmptyString(ws?.cwd ?? ws?.path);
    if (wsCwd) return wsCwd;
  }

  if (typeof registry?.list === 'function') {
    const list = registry.list();
    if (Array.isArray(list)) {
      if (workspaceId) {
        const byWsId = list.find((w: any) => w && String(w.id ?? '') === workspaceId);
        const wsCwd = asNonEmptyString(byWsId?.cwd ?? byWsId?.path);
        if (wsCwd) return wsCwd;
      }
      if (sessionId) {
        const bySession = list.find(
          (w: any) => w && Array.isArray(w.sessionIds) && w.sessionIds.includes(sessionId)
        );
        const wsCwd = asNonEmptyString(bySession?.cwd ?? bySession?.path);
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

/**
 * Builds a compact (<400 tokens) `<worknerve-workshop-context>` prompt block for
 * trusted Adapter Workshop workspaces, including a Claude-Code-style deferred
 * ~80-token metadata index pointing to the 4 bundled `SKILL.md` paths.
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

  const cleanSkillsRoot = input.skillsDir ? input.skillsDir.replace(/\\/g, '/').replace(/\/+$/, '') : '';
  const skillIndexLines = input.skillNames.slice(0, 6).map(skillName => {
    const hint = SKILL_INDEX_HINTS[skillName] ?? 'WorkNerve Adapter Workshop skill';
    const skillPath = cleanSkillsRoot ? `${cleanSkillsRoot}/${skillName}/SKILL.md` : `${skillName}/SKILL.md`;
    return `  - ${skillName}: ${hint} -> ${skillPath}`;
  });

  const block = [
    '<worknerve-workshop-context mode="adapter-workshop">',
    `Workspace: ${cleanCwd} (trusted WorkNerve Adapter Workshop; worknerve_workshop_* tools active; zero secrets; human approval required to install).`,
    `Installed Adapter: ${adapterLine}`,
    `Workspace Files: ${summarizeWorkspaceFiles(input.workspaceCwd)}`,
    `Local CLI Hosts (zero secrets): ${hostsLine}`,
    `Governance: ${govLine}`,
    'Deferred Skills Index (read SKILL.md on demand when relevant):',
    ...skillIndexLines,
    '</worknerve-workshop-context>'
  ].join('\n');

  return scrubSecretText(block);
}

/**
 * Repo-First source sync: writes clean zero-secret `manifest.json`, `package.json`
 * (`"worknerveAdapter": true`), `worknerve-adapter.workspace.json`, and `connectors/*`
 * into the bound Workshop workspace directory (zero SQLite / zero `node_modules` pollution).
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

  writeSafeFile('manifest.json', JSON.stringify(manifest, null, 2) + '\n');
  writeWorkshopWorkspaceMarker(canonicalRoot, manifest.packageId);

  const existingPkg = readSafeJsonObject(join(canonicalRoot, 'package.json')) ?? {};
  const existingName = asNonEmptyString(existingPkg.name);
  const nextPkg = {
    ...existingPkg,
    name:
      existingName && existingName.startsWith('@worknerve-enterprise/')
        ? existingName
        : `@worknerve-enterprise/${slugifyPackageId(manifest.packageId)}`,
    version: manifest.packageVersion,
    private: existingPkg.private !== undefined ? existingPkg.private : true,
    type: 'module',
    worknerveAdapter: true
  };
  writeSafeFile('package.json', JSON.stringify(nextPkg, null, 2) + '\n');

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
