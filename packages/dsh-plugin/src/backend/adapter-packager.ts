// Generates a real, self-contained, installable DSH plugin package
// (`@worknerve-enterprise/<slug>`) from a human-approved zero-secret
// Enterprise Adapter manifest (plus optional L2 custom ESM Connector/Mapper
// modules and independent subprocess Holdout validation report), and optionally
// registers it into the active DSH profile so it appears natively in DSH
// `插件 -> 已安装插件`.

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync
} from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import {
  ADAPTER_SDK_VERSION,
  SECRET_SCRUB_PATTERNS,
  STANDARD_ADAPTER_CAPABILITIES,
  canonicalStableJson,
  findForbiddenSecretPath,
  scrubSecretText,
  validateAssetPackageManifest,
  type AdapterValidationCaseResult,
  type AdapterValidationReport,
  type CustomConnectorModuleSpec,
  type TrustedAssetPackageManifest
} from '@worknerve/contracts/adapter-sdk';

// Optional neutral schema example (never auto-installed or forced).
export const BASE_ENTERPRISE_ADAPTER_TEMPLATE = Object.freeze({
  formatVersion: '1' as const,
  description: '基础企业 Adapter 模板（6 层零凭据骨架）：直接基于此结构按公司实际平台增删数据源、修改地址/项目/Job、调整关联规则与企业规范即可，无需从零手写。',
  packageId: 'enterprise.myorg.adapter',
  packageVersion: '1.0.0',
  scope: 'enterprise' as const,
  protocolVersion: '1.0.0-rc.2',
  sdkVersion: ADAPTER_SDK_VERSION,
  plugins: [],
  topology: [
    {
      instanceId: 'portal-main',
      sourceInstanceId: 'portal-main',
      pluginId: 'enterprise.myorg.portal',
      pluginVersion: '1.0.0',
      label: '自研需求与待办门户（按需保留或删除）',
      authMode: 'browser-session',
      allowedHosts: ['portal.corp.internal'],
      allowedOperations: ['portal.req.query', 'portal.todo.list'],
      scopeConfig: {
        baseUrl: 'https://portal.corp.internal',
        reqEndpoint: {
          method: 'POST',
          path: '/api/requirements/search',
          itemsPath: 'data.records',
          fieldMap: { id: 'id', displayId: 'code', title: 'title', status: 'status', plannedDate: 'plannedDate', owner: 'owner' }
        },
        todoEndpoint: {
          method: 'GET',
          path: '/api/todos',
          itemsPath: 'data.items',
          fieldMap: { id: 'id', displayId: 'code', title: 'title', status: 'status', plannedDate: 'dueDate', assignee: 'owner', requirementRef: 'reqCode' }
        }
      }
    },
    {
      instanceId: 'gitlab-main',
      sourceInstanceId: 'gitlab-main',
      pluginId: 'public.gitlab',
      pluginVersion: '1.0.0',
      label: 'GitLab 代码仓',
      authMode: 'token',
      allowedHosts: ['gitlab.corp.internal'],
      allowedOperations: ['gitlab.version.read', 'gitlab.branches.list', 'gitlab.merge_requests.list', 'gitlab.commits.list'],
      scopeConfig: { baseUrl: 'https://gitlab.corp.internal', projects: ['group/repo'] }
    },
    {
      instanceId: 'jenkins-main',
      sourceInstanceId: 'jenkins-main',
      pluginId: 'public.jenkins',
      pluginVersion: '1.0.0',
      label: 'Jenkins 构建发布',
      authMode: 'token',
      allowedHosts: ['jenkins.corp.internal'],
      allowedOperations: ['jenkins.info.read', 'jenkins.job.builds.list'],
      scopeConfig: { baseUrl: 'https://jenkins.corp.internal', jobs: ['service-sit'], environment: 'SIT' }
    }
  ],
  semantics: [],
  correlationRules: [
    {
      ruleId: 'corr-code-req',
      version: '1',
      description: '通过分支名/提交标题中的需求编号关联需求',
      fromKinds: ['code.branch', 'code.commit', 'code.merge-request'],
      targetKind: 'work.requirement',
      relationType: 'implements',
      matchMode: 'exact-display-id',
      sourceField: 'title',
      pattern: '([A-Z]+-\\d{4}-\\d{2}|REQ-\\d+)',
      groupKey: 'corr',
      evidenceRefs: ['starter-template']
    }
  ],
  identityRules: [],
  standards: [
    {
      standardId: 'std-git-commit',
      version: '1.0.0',
      category: 'git-commit',
      title: '代码提交需关联需求或任务编号',
      summary: '提交信息与 MR 标题需携带需求或任务编号以便自动关联交付证据',
      rules: ['提交信息格式：feat(<REQ-ID>): <摘要>', '合并前需通过对应环境构建检查']
    }
  ],
  authorities: [],
  consumptionHints: [],
  layers: [
    {
      layerId: 'enterprise-delivery-evidence',
      version: '1',
      title: '企业交付证据层',
      description: '聚合关联代码提交、MR 与构建发布记录',
      presentation: 'timeline-track',
      defaultVisible: true,
      order: 10,
      groupKey: 'custom-layers',
      filter: { entityKinds: ['code.commit', 'code.merge-request', 'delivery.build', 'work.requirement'] }
    }
  ],
  fixtures: [],
  evidenceRefs: []
});

export const WORKNERVE_ADAPTER_SDK_VERSION = '1.0.0' as const;

export type AdapterSdkCompatibilityResult = Readonly<{
  compatible: boolean;
  requiredRange: string;
  hostVersion: string;
  reason?: string;
}>;

type ParsedSemVer = Readonly<{
  major: number;
  minor: number;
  patch: number;
  prerelease?: string;
}>;

const SEMVER_CORE_RE = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

function parseSemVerStrict(raw: string): ParsedSemVer | undefined {
  const m = SEMVER_CORE_RE.exec(raw.trim());
  if (!m) return undefined;
  const major = Number(m[1]);
  const minor = Number(m[2]);
  const patch = Number(m[3]);
  if (!Number.isSafeInteger(major) || !Number.isSafeInteger(minor) || !Number.isSafeInteger(patch)) {
    return undefined;
  }
  return Object.freeze({
    major,
    minor,
    patch,
    ...(m[4] ? { prerelease: m[4] } : {})
  });
}

function compareSemVerCore(a: ParsedSemVer, b: ParsedSemVer): number {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  if (a.patch !== b.patch) return a.patch - b.patch;
  if (a.prerelease === b.prerelease) return 0;
  if (!a.prerelease && b.prerelease) return 1;
  if (a.prerelease && !b.prerelease) return -1;
  return String(a.prerelease).localeCompare(String(b.prerelease));
}

function matchesSingleSdkComparator(token: string, host: ParsedSemVer): boolean | undefined {
  if (token === '*') return true;
  if (token.startsWith('^')) {
    const req = parseSemVerStrict(token.slice(1));
    if (!req) return undefined;
    if (compareSemVerCore(host, req) < 0) return false;
    if (req.major > 0) return host.major === req.major;
    if (req.minor > 0) return host.major === 0 && host.minor === req.minor;
    return host.major === 0 && host.minor === 0 && host.patch === req.patch;
  }
  if (token.startsWith('~')) {
    const req = parseSemVerStrict(token.slice(1));
    if (!req) return undefined;
    if (compareSemVerCore(host, req) < 0) return false;
    return host.major === req.major && host.minor === req.minor;
  }
  if (token.startsWith('>=')) {
    const req = parseSemVerStrict(token.slice(2));
    if (!req) return undefined;
    return compareSemVerCore(host, req) >= 0;
  }
  if (token.startsWith('<=')) {
    const req = parseSemVerStrict(token.slice(2));
    if (!req) return undefined;
    return compareSemVerCore(host, req) <= 0;
  }
  if (token.startsWith('>')) {
    const req = parseSemVerStrict(token.slice(1));
    if (!req) return undefined;
    return compareSemVerCore(host, req) > 0;
  }
  if (token.startsWith('<')) {
    const req = parseSemVerStrict(token.slice(1));
    if (!req) return undefined;
    return compareSemVerCore(host, req) < 0;
  }
  const exact = parseSemVerStrict(token);
  if (!exact) return undefined;
  if (exact.prerelease === 'draft' && !host.prerelease) {
    return host.major === exact.major && host.minor === exact.minor && host.patch === exact.patch;
  }
  return compareSemVerCore(host, exact) === 0;
}

/**
 * Pure zero-dependency SemVer compatibility check for Enterprise Adapter packages
 * against the installed `@worknerve/dsh-plugin` host SDK version.
 * Supports `*`, exact `x.y.z`, `^x.y.z`, `~x.y.z`, `>=x.y.z` (and space-separated bounds).
 */
export function checkAdapterSdkCompatibility(
  requiredRange: string | undefined,
  hostVersion: string = WORKNERVE_ADAPTER_SDK_VERSION
): AdapterSdkCompatibilityResult {
  const cleanHostRaw = typeof hostVersion === 'string' && hostVersion.trim().length > 0
    ? hostVersion.trim()
    : WORKNERVE_ADAPTER_SDK_VERSION;
  const normalizedHostForParse = cleanHostRaw.endsWith('-draft')
    ? cleanHostRaw.slice(0, -'-draft'.length)
    : cleanHostRaw;
  const parsedHost = parseSemVerStrict(normalizedHostForParse);
  const rawRange = typeof requiredRange === 'string' ? requiredRange.trim() : '';
  const effectiveRange = rawRange.length > 0 ? rawRange : '*';

  if (!parsedHost) {
    return Object.freeze({
      compatible: false,
      requiredRange: effectiveRange,
      hostVersion: cleanHostRaw,
      reason: `Adapter 需要更高版本的 @worknerve/dsh-plugin SDK (要求 ${effectiveRange}，当前 ${cleanHostRaw})，请先升级主插件`
    });
  }

  if (effectiveRange === '*') {
    return Object.freeze({
      compatible: true,
      requiredRange: effectiveRange,
      hostVersion: cleanHostRaw
    });
  }

  const tokens = effectiveRange.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) {
    return Object.freeze({
      compatible: true,
      requiredRange: '*',
      hostVersion: cleanHostRaw
    });
  }

  for (const token of tokens) {
    const verdict = matchesSingleSdkComparator(token, parsedHost);
    if (verdict === undefined) {
      return Object.freeze({
        compatible: false,
        requiredRange: effectiveRange,
        hostVersion: cleanHostRaw,
        reason: `Adapter 需要更高版本的 @worknerve/dsh-plugin SDK (无效范围 ${effectiveRange}，当前 ${cleanHostRaw})，请先升级主插件`
      });
    }
    if (!verdict) {
      return Object.freeze({
        compatible: false,
        requiredRange: effectiveRange,
        hostVersion: cleanHostRaw,
        reason: `Adapter 需要更高版本的 @worknerve/dsh-plugin SDK (要求 ${effectiveRange}，当前 ${cleanHostRaw})，请先升级主插件`
      });
    }
  }

  return Object.freeze({
    compatible: true,
    requiredRange: effectiveRange,
    hostVersion: cleanHostRaw
  });
}

export const PACKAGED_ADAPTER_FILES = Object.freeze([
  'index.mjs',
  'host.js',
  'cordis.patch.yml',
  'manifest.json',
  'approval.json',
  'validation-report.json',
  'connectors'
] as const);

export const JS_IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
export const SAFE_RELATIVE_ENTRY_RE = /^[A-Za-z0-9._/-]+\.(?:mjs|js|ts)$/;

// Quoted string literal credential assignment in JS/TS source (avoids false positives on
// dynamic code expressions like `const token = req.pageToken` while catching hardcoded literals).
const HARDCODED_QUOTED_SECRET_ASSIGNMENT_RE =
  /\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|pat|password|passwd|client[_-]?secret|private[_-]?key|cookie|authorization)\b\s*[:=]\s*['"`][^'"`\r\n]{6,}['"`]/i;

export function computeSha256Digest(content: string): string {
  return `sha256:${createHash('sha256').update(content, 'utf8').digest('hex')}`;
}

export function scanCustomSourceForSecrets(source: string): string | undefined {
  const pathHit = findForbiddenSecretPath(source);
  if (pathHit) return `forbidden-secret-pattern:${pathHit}`;

  if (HARDCODED_QUOTED_SECRET_ASSIGNMENT_RE.test(source)) {
    return 'forbidden-source-secret:hardcoded-secret-assignment';
  }

  for (const rawPattern of SECRET_SCRUB_PATTERNS) {
    // Skip the unquoted generic `key = expr` text-scrubber pattern for JS/TS AST code
    // (covered accurately above by HARDCODED_QUOTED_SECRET_ASSIGNMENT_RE).
    if (rawPattern.source.includes('set-cookie') && rawPattern.source.includes('[:=]')) {
      continue;
    }
    const nonStateful = new RegExp(rawPattern.source, rawPattern.flags.replace(/g/g, ''));
    if (nonStateful.test(source)) {
      return 'forbidden-source-secret:shared-secret-pattern';
    }
  }

  return undefined;
}

const ALLOWED_CUSTOM_MODULE_IMPORTS = new Set([
  '@worknerve/contracts/adapter-sdk',
  '@worknerve/contracts/adapter-sdk.ts'
]);

const IMPORT_FROM_SPECIFIER_RE = /\b(?:import|export)\s+(?:[^'"`;]*?\s+from\s+)?['"]([^'"]+)['"]/g;
const DYNAMIC_LOADER_IN_SOURCE_RE = /\b(?:import|eval|Function)\s*\(|\bcreateRequire\b/;

/**
 * Verifies that compiled ESM source for an L2 custom module contains zero
 * dynamic code execution and imports ONLY the pure `@worknerve/contracts/adapter-sdk`
 * constants/helpers shim (never `node:fs`, `node:child_process`, `node:http`, etc.).
 */
export function scanCustomModuleImports(compiledEsmSource: string): string | undefined {
  if (DYNAMIC_LOADER_IN_SOURCE_RE.test(compiledEsmSource)) {
    return 'forbidden-dynamic-loader';
  }
  IMPORT_FROM_SPECIFIER_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = IMPORT_FROM_SPECIFIER_RE.exec(compiledEsmSource)) !== null) {
    const specifier = match[1]?.trim() ?? '';
    if (!ALLOWED_CUSTOM_MODULE_IMPORTS.has(specifier)) {
      return `forbidden-module-import:${specifier}`;
    }
  }
  return undefined;
}

export function normalizeConnectorRelPath(entry: string): string {
  const normalized = entry.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!normalized || normalized.startsWith('/') || normalized.includes('..') || !SAFE_RELATIVE_ENTRY_RE.test(normalized)) {
    throw new Error(`Unsafe custom module entry path: ${entry}`);
  }
  const base = basename(normalized).replace(/\.(?:js|ts)$/, '.mjs');
  const relPath = normalized.startsWith('connectors/')
    ? normalized.replace(/\.(?:js|ts)$/, '.mjs')
    : `connectors/${base}`;
  if (relPath.includes('..') || !relPath.startsWith('connectors/') || !relPath.endsWith('.mjs')) {
    throw new Error(`Custom module path must resolve under connectors/*.mjs: ${entry}`);
  }
  return relPath;
}

export function ensureContainedPath(rootDir: string, relPath: string): string {
  const canonicalRoot = resolve(rootDir);
  const fullPath = resolve(canonicalRoot, relPath);
  if (fullPath !== canonicalRoot && !fullPath.startsWith(canonicalRoot + sep)) {
    throw new Error(`Path escapes target package directory: ${relPath}`);
  }
  return fullPath;
}

export function isTypeScriptCustomModule(mod: CustomConnectorModuleSpec): boolean {
  return mod.language === 'ts' || mod.entry.toLowerCase().endsWith('.ts');
}

export function compileCustomModuleToEsm(mod: CustomConnectorModuleSpec, source: string): string {
  const compiled = isTypeScriptCustomModule(mod)
    ? stripTypeScriptTypes(source, { mode: 'strip' })
    : source;
  const compiledSecretHit = scanCustomSourceForSecrets(compiled);
  if (compiledSecretHit) {
    throw new Error(`Forbidden secret detected in compiled custom module ${mod.moduleId}: ${compiledSecretHit}`);
  }
  const forbiddenImportHit = scanCustomModuleImports(compiled);
  if (forbiddenImportHit) {
    throw new Error(`Forbidden import or loader in custom module ${mod.moduleId}: ${forbiddenImportHit}`);
  }
  return compiled;
}

/**
 * Emits a tiny, zero-dependency local `node_modules/@worknerve/contracts` ESM
 * shim inside `targetRootDir` so L2 custom modules using value imports such as
 * `import { ADAPTER_SDK_VERSION } from '@worknerve/contracts/adapter-sdk'`
 * resolve cleanly inside isolated `os.tmpdir()` validator/hot-loader
 * subprocesses and standalone packaged `@worknerve-enterprise/<slug>` directories.
 */
export function writeAdapterSdkNodeModulesShim(targetRootDir: string): void {
  const contractsDir = ensureContainedPath(targetRootDir, 'node_modules/@worknerve/contracts');
  mkdirSync(contractsDir, { recursive: true });

  writeFileSync(
    join(contractsDir, 'package.json'),
    JSON.stringify(
      {
        name: '@worknerve/contracts',
        version: '0.1.0',
        private: true,
        type: 'module',
        exports: {
          './adapter-sdk': './adapter-sdk.mjs',
          './adapter-sdk.ts': './adapter-sdk.mjs'
        }
      },
      null,
      2
    ) + '\n',
    'utf8'
  );

  const shimSource = `// Auto-generated pure zero-dependency @worknerve/contracts/adapter-sdk runtime shim.
export const ADAPTER_SDK_VERSION = ${JSON.stringify(ADAPTER_SDK_VERSION)};
export const STANDARD_ADAPTER_CAPABILITIES = Object.freeze(${JSON.stringify([...STANDARD_ADAPTER_CAPABILITIES])});

const IDENTIFIER_RE = /^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,95}$/;
const CAPABILITY_RE = /^[a-z][a-z0-9_.-]{1,63}$/;
const SHA256_DIGEST_RE = /^sha256:[a-f0-9]{64}$/;
const HOST_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*(?::[1-9]\\d{0,4})?$/i;

export const SECRET_SCRUB_PATTERNS = Object.freeze([
  /Bearer\\s+[A-Za-z0-9._~+/=-]{6,}/gi,
  /(?:ghp|gho|ghu|ghs|ghr|glpat)-[A-Za-z0-9_-]{8,}/gi,
  /(?:token|password|passwd|secret|cookie|apikey|api_key|authorization)\\s*[:=]\\s*[^\\s,;]+/gi,
  /[a-z]+:\\/\\/[^/\\s:@]+:[^/\\s@]+@/gi
]);

export function scrubSecretText(text) {
  let out = String(text ?? '');
  for (const pattern of SECRET_SCRUB_PATTERNS) {
    out = out.replace(pattern, '[REDACTED]');
  }
  return out;
}

export function isValidIdentifier(value) {
  return typeof value === 'string' && IDENTIFIER_RE.test(value);
}

export function isValidCapabilityKey(value) {
  return typeof value === 'string' && CAPABILITY_RE.test(value);
}

export function isValidSha256Digest(value) {
  return typeof value === 'string' && SHA256_DIGEST_RE.test(value);
}

export function isValidAllowedHost(value) {
  return typeof value === 'string' && HOST_RE.test(value);
}
`;

  writeFileSync(join(contractsDir, 'adapter-sdk.mjs'), shimSource, 'utf8');
}

export type VerifiedCustomModuleArtifact = Readonly<{
  spec: CustomConnectorModuleSpec;
  relPath: string;
  source: string;
  compiledSha256: string;
}>;

export function verifyCustomModulesForPackaging(
  customModules: readonly CustomConnectorModuleSpec[] | undefined,
  customModulesSource: Readonly<Record<string, string>> | undefined
): readonly VerifiedCustomModuleArtifact[] {
  if (!customModules || customModules.length === 0) return [];
  const verified: VerifiedCustomModuleArtifact[] = [];
  const seenPaths = new Set<string>();

  for (const mod of customModules) {
    if (!JS_IDENTIFIER_RE.test(mod.exportName)) {
      throw new Error(`Invalid custom module exportName for ${mod.moduleId}: ${mod.exportName}`);
    }
    const source = customModulesSource?.[mod.entry];
    if (typeof source !== 'string' || source.trim().length === 0) {
      throw new Error(`Missing source code for custom module ${mod.moduleId} (${mod.entry})`);
    }
    const actualDigest = computeSha256Digest(source);
    if (actualDigest !== mod.sha256) {
      throw new Error(`SHA-256 mismatch for custom module ${mod.moduleId} (${mod.entry}): expected ${mod.sha256}, got ${actualDigest}`);
    }
    const secretHit = scanCustomSourceForSecrets(source);
    if (secretHit) {
      throw new Error(`Forbidden secret detected in custom module ${mod.moduleId} (${mod.entry}): ${secretHit}`);
    }
    const relPath = normalizeConnectorRelPath(mod.entry);
    if (seenPaths.has(relPath)) {
      throw new Error(`Duplicate custom module output path: ${relPath}`);
    }
    let runnableSource: string;
    try {
      runnableSource = compileCustomModuleToEsm(mod, source);
    } catch (err) {
      throw new Error(
        `TypeScript compilation failed for custom module ${mod.moduleId} (${mod.entry}): ${err instanceof Error ? err.message : String(err)}`
      );
    }
    seenPaths.add(relPath);
    verified.push(Object.freeze({
      spec: mod,
      relPath,
      source: runnableSource,
      compiledSha256: computeSha256Digest(runnableSource)
    }));
  }

  return verified;
}

export function slugifyPackageId(packageId: string): string {
  const cleaned = packageId
    .toLowerCase()
    .replace(/^enterprise\./, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'enterprise-adapter';
}

export type PackagedAdapterResult = Readonly<{
  pluginName: string;
  pluginDir: string;
  version: string;
  digest: string;
  registeredInProfile: boolean;
  profilePath?: string;
  customModulesCount: number;
  validationReportPath?: string;
}>;

export type PackagedPluginSummary = Readonly<{
  pluginName: string;
  pluginDir: string;
  version: string;
  packageId?: string;
  digest?: string;
  hasValidationReport: boolean;
  customModuleCount: number;
}>;

export type IndependentHoldoutCase = Readonly<{
  caseId: string;
  kind: 'positive' | 'counterexample';
  groupKey: string;
  pluginId?: string;
  input: unknown;
  expectedMinItems?: number;
  expectReject?: boolean;
}>;

export type IndependentAdapterValidatorOptions = Readonly<{
  manifest: TrustedAssetPackageManifest;
  customModulesSource?: Readonly<Record<string, string>>;
  holdoutCases?: readonly IndependentHoldoutCase[];
  nodeExecutablePath?: string;
  timeoutMs?: number;
}>;

function renderAdapterPluginIndexMjs(
  pluginName: string,
  customModules: readonly Readonly<{ spec: CustomConnectorModuleSpec; relPath: string }>[]
): string {
  const staticImports = customModules
    .map((m, idx) => `import { ${m.spec.exportName} as __customPlugin${idx} } from ${JSON.stringify(`./${m.relPath}`)};`)
    .join('\n');

  const registerCalls = customModules
    .map(
      (m, idx) => `  if (typeof ctx.worknerveEnterprise?.registerCustomPlugin === 'function') {
    const __plugin${idx} = typeof __customPlugin${idx} === 'function' ? __customPlugin${idx}() : __customPlugin${idx};
    await ctx.worknerveEnterprise.registerCustomPlugin(__plugin${idx}, {
      pluginName: name,
      moduleId: ${JSON.stringify(m.spec.moduleId)},
      pluginId: ${JSON.stringify(m.spec.pluginId)},
      sha256: ${JSON.stringify(m.spec.sha256)}
    });
  }`
    )
    .join('\n');

  return `// Auto-generated installable WorkNerve Enterprise Adapter DSH Plugin.
// Strictly declarative & zero-secret: loads ./manifest.json, registers any
// verified L2 custom connector/mapper plugins via static ESM imports, and
// attaches the approved package to the installed @worknerve/dsh-plugin runtime.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
${staticImports ? `${staticImports}\n` : ''}
export const name = ${JSON.stringify(pluginName)};
export const inject = ['worknerveEnterprise'];

export async function apply(ctx) {
  const root = dirname(fileURLToPath(import.meta.url));
  const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
  const approval = JSON.parse(readFileSync(join(root, 'approval.json'), 'utf8'));
  const pkgPath = join(root, 'package.json');
  const pkgJson = existsSync(pkgPath) ? JSON.parse(readFileSync(pkgPath, 'utf8')) : undefined;
  const worknerveSdkRange = typeof pkgJson?.worknerveSdkRange === 'string' ? pkgJson.worknerveSdkRange : undefined;
  const reportPath = join(root, 'validation-report.json');
  const validationReport = existsSync(reportPath)
    ? JSON.parse(readFileSync(reportPath, 'utf8'))
    : undefined;
${registerCalls ? `\n${registerCalls}\n` : ''}
  await ctx.worknerveEnterprise.registerAdapterPlugin({
    pluginName: name,
    pluginDir: root,
    manifest,
    approval,
    ...(worknerveSdkRange ? { worknerveSdkRange } : {}),
    ...(validationReport ? { validationReport } : {})
  });
}
`;
}

function renderAdapterPluginHostJs(): string {
  return `// Compatibility entry re-exporting ./index.mjs
export { name, inject, apply } from './index.mjs';
`;
}

function detectActiveDshProfileDir(): string | undefined {
  const envHome = process.env.DSH_HOME?.trim();
  const userHome = process.env.USERPROFILE?.trim() || process.env.HOME?.trim();
  const dshHome = envHome || (userHome ? join(userHome, '.dsh') : undefined);
  if (!dshHome) return undefined;
  const profilesDir = join(dshHome, 'profiles');
  if (!existsSync(profilesDir)) return undefined;

  // Prefer explicit --profile <name> from process.argv if present
  const profileFlagIdx = process.argv.indexOf('--profile');
  const explicitName = profileFlagIdx >= 0 ? process.argv[profileFlagIdx + 1] : undefined;
  if (explicitName && existsSync(join(profilesDir, explicitName, 'package.json'))) {
    return join(profilesDir, explicitName);
  }
  if (existsSync(join(profilesDir, 'desktop', 'package.json'))) {
    return join(profilesDir, 'desktop');
  }
  try {
    const candidates = readdirSync(profilesDir).filter(d => existsSync(join(profilesDir, d, 'package.json')));
    if (candidates.length === 1) return join(profilesDir, candidates[0]!);
  } catch {
    /* ignore */
  }
  return undefined;
}

function removeNodeModulesEntrySafely(targetNodeModDir: string, resolvedPluginDir: string): void {
  const existingStat = lstatSync(targetNodeModDir, { throwIfNoEntry: false });
  if (!existingStat) return;
  if (existingStat.isSymbolicLink()) {
    // NEVER call rmSync(..., { recursive: true }) on a symlink / Windows NTFS junction:
    // inside Electron on Windows, recursive rmSync traverses junctions and wipes the target folder!
    try {
      unlinkSync(targetNodeModDir);
    } catch {
      rmdirSync(targetNodeModDir);
    }
    return;
  }
  if (resolve(targetNodeModDir) !== resolvedPluginDir) {
    rmSync(targetNodeModDir, { recursive: true, force: true });
  }
}

/**
 * Registers a packaged `@worknerve-enterprise/<slug>` plugin directory into the
 * target (or auto-detected active) DSH profile so DSH loads it natively on boot.
 */
export function registerPluginInDshProfile(params: Readonly<{
  pluginName: string;
  pluginDir: string;
  version: string;
  profileDir?: string;
}>): Readonly<{ registeredInProfile: boolean; profilePath?: string }> {
  const profileDir = params.profileDir ?? detectActiveDshProfileDir();
  if (!profileDir) return Object.freeze({ registeredInProfile: false });

  try {
    const pkgJsonPath = join(profileDir, 'package.json');
    if (!existsSync(pkgJsonPath)) return Object.freeze({ registeredInProfile: false });
    const profilePkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8')) as Record<string, any>;
    const slug = params.pluginName.startsWith('@worknerve-enterprise/')
      ? params.pluginName.slice('@worknerve-enterprise/'.length)
      : slugifyPackageId(params.pluginName);
    const resolvedPluginDir = resolve(params.pluginDir);
    const targetNodeModDir = join(profileDir, 'node_modules', '@worknerve-enterprise', slug);
    removeNodeModulesEntrySafely(targetNodeModDir, resolvedPluginDir);
    mkdirSync(join(profileDir, 'node_modules', '@worknerve-enterprise'), { recursive: true });
    if (resolve(targetNodeModDir) !== resolvedPluginDir) {
      try {
        symlinkSync(resolvedPluginDir, targetNodeModDir, process.platform === 'win32' ? 'junction' : 'dir');
      } catch {
        cpSync(resolvedPluginDir, targetNodeModDir, { recursive: true });
      }
    }

    profilePkg.dependencies = profilePkg.dependencies ?? {};
    profilePkg.dependencies[params.pluginName] = `link:${params.pluginDir.replace(/\\/g, '/')}`;
    profilePkg.dsh = profilePkg.dsh ?? {};
    profilePkg.dsh.profile = profilePkg.dsh.profile ?? {};
    const bundles: string[] = Array.isArray(profilePkg.dsh.profile.bundles)
      ? [...profilePkg.dsh.profile.bundles]
      : [];
    if (!bundles.includes(params.pluginName)) {
      bundles.push(params.pluginName);
      profilePkg.dsh.profile.bundles = bundles;
    }
    writeFileSync(pkgJsonPath, JSON.stringify(profilePkg, null, 2) + '\n', 'utf8');
    return Object.freeze({ registeredInProfile: true, profilePath: pkgJsonPath });
  } catch {
    return Object.freeze({ registeredInProfile: false });
  }
}

/**
 * Lists all packaged `@worknerve-enterprise/*` plugin directories under `adaptersRootDir`.
 */
export function listPackagedEnterprisePlugins(adaptersRootDir: string): readonly PackagedPluginSummary[] {
  if (!adaptersRootDir || !existsSync(adaptersRootDir)) return Object.freeze([]);
  const out: PackagedPluginSummary[] = [];
  try {
    for (const entry of readdirSync(adaptersRootDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const pluginDir = resolve(adaptersRootDir, entry.name);
      const pkgPath = join(pluginDir, 'package.json');
      if (!existsSync(pkgPath)) continue;
      try {
        const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { name?: string; version?: string };
        if (typeof pkg.name !== 'string' || !pkg.name.startsWith('@worknerve-enterprise/')) continue;
        const manifestPath = join(pluginDir, 'manifest.json');
        const approvalPath = join(pluginDir, 'approval.json');
        const manifest = existsSync(manifestPath)
          ? (JSON.parse(readFileSync(manifestPath, 'utf8')) as Partial<TrustedAssetPackageManifest>)
          : undefined;
        const approval = existsSync(approvalPath)
          ? (JSON.parse(readFileSync(approvalPath, 'utf8')) as { approvedDigest?: string })
          : undefined;
        out.push(Object.freeze({
          pluginName: pkg.name,
          pluginDir,
          version: typeof pkg.version === 'string' ? pkg.version : (manifest?.packageVersion ?? '0.0.0'),
          ...(manifest?.packageId ? { packageId: manifest.packageId } : {}),
          ...(approval?.approvedDigest ? { digest: approval.approvedDigest } : {}),
          hasValidationReport: existsSync(join(pluginDir, 'validation-report.json')),
          customModuleCount: Array.isArray(manifest?.customModules) ? manifest.customModules.length : 0
        }));
      } catch {
        /* ignore malformed subdirectory */
      }
    }
  } catch {
    /* ignore unreadable root */
  }
  return Object.freeze(out);
}

function buildIsolatedValidatorHarness(
  verifiedModules: readonly Readonly<{ spec: CustomConnectorModuleSpec; relPath: string }>[]
): string {
  const staticImports = verifiedModules
    .map((m, idx) => `import { ${m.spec.exportName} as __mod${idx} } from ${JSON.stringify(`./${m.relPath}`)};`)
    .join('\n');

  const moduleEntries = verifiedModules
    .map((m, idx) => `  { spec: ${JSON.stringify(m.spec)}, exported: __mod${idx} }`)
    .join(',\n');

  return `// Isolated Independent Holdout & Security Gate Validator Harness (zero credentials env).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
${staticImports ? `${staticImports}\n` : ''}
const FORBIDDEN_SECRET_KEYS = new Set([
  'token', 'accesstoken', 'refreshtoken', 'apitoken', 'pat', 'password', 'passwd',
  'secret', 'clientsecret', 'cookie', 'cookies', 'set-cookie', 'authorization',
  'privatekey', 'credential', 'credentials'
]);
const SECRET_VALUE_PATTERNS = [
  /^[a-z]+:\\/\\/[^/\\s:@]+:[^/\\s@]+@/i,
  /[?&](?:token|access_token|api_key|apikey|secret|password|key|sig)=[^&\\s]+/i,
  /^Bearer\\s+[A-Za-z0-9._~+/=-]{8,}$/i,
  /^(?:ghp|gho|ghu|ghs|ghr|glpat)-[A-Za-z0-9_-]{12,}$/i
];
const ALLOWED_READ_METHODS = new Set(['GET', 'POST', 'GRAPHQL', 'ICAL', 'CUSTOM_READ']);

function findSecret(value, path = '$') {
  if (typeof value === 'string') {
    for (const pattern of SECRET_VALUE_PATTERNS) {
      if (pattern.test(value)) return path;
    }
    return undefined;
  }
  if (!value || typeof value !== 'object') return undefined;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const hit = findSecret(value[i], path + '[' + i + ']');
      if (hit) return hit;
    }
    return undefined;
  }
  for (const [k, v] of Object.entries(value)) {
    const norm = k.toLowerCase().replace(/[_-]/g, '');
    if (FORBIDDEN_SECRET_KEYS.has(norm) || FORBIDDEN_SECRET_KEYS.has(k.toLowerCase())) {
      return path + '.' + k;
    }
    const hit = findSecret(v, path + '.' + k);
    if (hit) return hit;
  }
  return undefined;
}

function countOutputItems(output) {
  if (!output || typeof output !== 'object') return 0;
  return (
    (Array.isArray(output.requirements) ? output.requirements.length : 0) +
    (Array.isArray(output.tasks) ? output.tasks.length : 0) +
    (Array.isArray(output.documents) ? output.documents.length : 0) +
    (Array.isArray(output.discussions) ? output.discussions.length : 0) +
    (Array.isArray(output.codeActivities) ? output.codeActivities.length : 0) +
    (Array.isArray(output.deliveryRecords) ? output.deliveryRecords.length : 0) +
    (Array.isArray(output.calendars) ? output.calendars.length : 0)
  );
}

function validateLoadedPlugin(plugin, spec) {
  if (!plugin || typeof plugin !== 'object') return 'Export did not resolve to an AdapterPlugin object';
  if (!plugin.manifest || typeof plugin.manifest !== 'object') return 'Missing plugin.manifest';
  if (plugin.manifest.pluginId !== spec.pluginId) {
    return 'pluginId mismatch: expected ' + spec.pluginId + ', got ' + String(plugin.manifest.pluginId);
  }
  if (plugin.manifest.readOnly !== true) return 'Custom plugin manifest.readOnly must be strictly true';
  if (!Array.isArray(plugin.manifest.operations) || plugin.manifest.operations.length === 0) {
    return 'Custom plugin must declare at least one read-only operation';
  }
  for (const op of plugin.manifest.operations) {
    if (!op || op.readOnly !== true || !ALLOWED_READ_METHODS.has(op.method)) {
      return 'Non-read-only or unsupported operation in custom plugin: ' + String(op?.key ?? 'unknown');
    }
  }
  if (!plugin.connector || typeof plugin.connector.check !== 'function' || typeof plugin.connector.readPage !== 'function') {
    return 'Custom plugin missing connector.check / connector.readPage';
  }
  if (!plugin.mapper || typeof plugin.mapper.map !== 'function') {
    return 'Custom plugin missing mapper.map';
  }
  const secretHit = findSecret(plugin.manifest);
  if (secretHit) return 'Secret found in custom plugin manifest at ' + secretHit;
  return undefined;
}

async function runHoldoutCase(testCase, pluginsById) {
  const plugin = testCase.pluginId
    ? pluginsById.get(testCase.pluginId)
    : (pluginsById.size === 1 ? [...pluginsById.values()][0] : undefined);

  if (!plugin) {
    return {
      caseId: testCase.caseId,
      kind: testCase.kind,
      groupKey: testCase.groupKey,
      passed: false,
      detail: 'Target custom plugin not loaded or failed integrity gate: ' + String(testCase.pluginId ?? '(default)')
    };
  }

  try {
    let observations;
    let connectorRejected = false;
    const input = testCase.input;

    if (input && typeof input === 'object' && !Array.isArray(input) && typeof input.capabilityKey === 'string') {
      const mockResponses = (input.mockPortResponses && typeof input.mockPortResponses === 'object')
        ? input.mockPortResponses
        : {};
      const readPort = {
        async read(operationKey) {
          if (Object.prototype.hasOwnProperty.call(mockResponses, operationKey)) {
            return { ok: true, value: mockResponses[operationKey] };
          }
          return { ok: false, error: { code: 'unsupported', message: 'No holdout mock for ' + operationKey } };
        }
      };
      const controller = new AbortController();
      const readRes = await plugin.connector.readPage(
        {
          runId: 'holdout-' + testCase.caseId,
          instanceId: 'holdout-inst',
          sourceInstanceId: 'holdout-src',
          authorizationPartition: 'holdout',
          accessEpoch: '1',
          generation: '1',
          scopeKey: 'default',
          observedAt: '2026-01-01T00:00:00.000Z',
          signal: controller.signal
        },
        {
          capabilityKey: input.capabilityKey,
          mode: input.mode ?? 'baseline',
          query: (input.query && typeof input.query === 'object') ? input.query : {}
        },
        readPort
      );
      if (!readRes || readRes.ok !== true) {
        connectorRejected = true;
        observations = [];
      } else {
        observations = Array.isArray(readRes.value?.observations) ? readRes.value.observations : [];
      }
    } else if (input && typeof input === 'object' && !Array.isArray(input) && Array.isArray(input.observations)) {
      observations = input.observations;
    } else if (Array.isArray(input)) {
      observations = input.map((record, i) => ({
        source: { sourceInstanceId: 'holdout-src', resourceType: 'record', externalId: testCase.caseId + '-' + i },
        record
      }));
    } else {
      observations = [{
        source: { sourceInstanceId: 'holdout-src', resourceType: 'record', externalId: testCase.caseId },
        record: input
      }];
    }

    if (connectorRejected) {
      const expectReject = testCase.expectReject === true || (testCase.kind === 'counterexample' && testCase.expectedMinItems === undefined);
      return {
        caseId: testCase.caseId,
        kind: testCase.kind,
        groupKey: testCase.groupKey,
        passed: expectReject,
        detail: expectReject ? 'Connector rejected counterexample as expected' : 'Connector unexpectedly rejected positive input'
      };
    }

    const mapped = plugin.mapper.map({
      observations,
      observedAt: (input && typeof input === 'object' && !Array.isArray(input) && typeof input.observedAt === 'string')
        ? input.observedAt
        : '2026-01-01T00:00:00.000Z',
      sourceInstanceId: (input && typeof input === 'object' && !Array.isArray(input) && typeof input.sourceInstanceId === 'string')
        ? input.sourceInstanceId
        : 'holdout-src',
      ruleSetRef: 'holdout-rules',
      semanticVersionRef: 'holdout-sem'
    });

    const outputSecret = findSecret(mapped);
    if (outputSecret) {
      return {
        caseId: testCase.caseId,
        kind: testCase.kind,
        groupKey: testCase.groupKey,
        passed: false,
        detail: 'Mapper output leaked forbidden secret at ' + outputSecret
      };
    }

    const itemCount = countOutputItems(mapped);
    const diagCount = Array.isArray(mapped?.diagnostics) ? mapped.diagnostics.length : 0;

    if (testCase.expectReject === true) {
      const passed = itemCount === 0;
      return {
        caseId: testCase.caseId,
        kind: testCase.kind,
        groupKey: testCase.groupKey,
        passed,
        detail: passed
          ? 'Counterexample rejected cleanly (0 items emitted, diagnostics=' + diagCount + ')'
          : 'Expected rejection (0 items), but mapper emitted ' + itemCount + ' items'
      };
    }

    if (typeof testCase.expectedMinItems === 'number') {
      const passed = testCase.kind === 'counterexample' && testCase.expectedMinItems === 0
        ? itemCount === 0
        : itemCount >= testCase.expectedMinItems;
      return {
        caseId: testCase.caseId,
        kind: testCase.kind,
        groupKey: testCase.groupKey,
        passed,
        detail: 'Emitted ' + itemCount + ' items (expected ' + (testCase.kind === 'counterexample' && testCase.expectedMinItems === 0 ? '0' : '>=' + testCase.expectedMinItems) + ')'
      };
    }

    if (testCase.kind === 'counterexample') {
      const passed = itemCount === 0;
      return {
        caseId: testCase.caseId,
        kind: testCase.kind,
        groupKey: testCase.groupKey,
        passed,
        detail: passed
          ? 'Counterexample produced 0 items (diagnostics=' + diagCount + ')'
          : 'Counterexample unexpectedly emitted ' + itemCount + ' items'
      };
    }

    const passed = itemCount >= 1;
    return {
      caseId: testCase.caseId,
      kind: testCase.kind,
      groupKey: testCase.groupKey,
      passed,
      detail: passed ? 'Mapped ' + itemCount + ' normalized items' : 'Positive case emitted 0 items'
    };
  } catch (err) {
    const expectReject = testCase.expectReject === true || (testCase.kind === 'counterexample' && testCase.expectedMinItems === undefined);
    const msg = err instanceof Error ? err.message : String(err);
    return {
      caseId: testCase.caseId,
      kind: testCase.kind,
      groupKey: testCase.groupKey,
      passed: expectReject,
      detail: expectReject ? 'Rejected with error as expected: ' + msg : 'Unexpected exception: ' + msg
    };
  }
}

async function main() {
  const root = dirname(fileURLToPath(import.meta.url));
  const payload = JSON.parse(readFileSync(join(root, 'input.json'), 'utf8'));
  const cases = [...payload.preflightCases];
  const pluginsById = new Map();

  const loadedModules = [
${moduleEntries}
  ];

  for (const item of loadedModules) {
    try {
      const plugin = typeof item.exported === 'function' ? item.exported() : item.exported;
      const err = validateLoadedPlugin(plugin, item.spec);
      if (err) {
        cases.push({
          caseId: 'gate:custom-module:' + item.spec.moduleId,
          kind: 'security-gate',
          groupKey: item.spec.groupKey,
          passed: false,
          detail: err
        });
      } else {
        pluginsById.set(item.spec.pluginId, plugin);
        cases.push({
          caseId: 'gate:custom-module:' + item.spec.moduleId,
          kind: 'security-gate',
          groupKey: item.spec.groupKey,
          passed: true,
          detail: 'Verified SHA-256, zero-secret, and read-only AdapterPlugin exports for ' + item.spec.pluginId
        });
      }
    } catch (err) {
      cases.push({
        caseId: 'gate:custom-module:' + item.spec.moduleId,
        kind: 'security-gate',
        groupKey: item.spec.groupKey,
        passed: false,
        detail: 'Failed instantiating custom module: ' + (err instanceof Error ? err.message : String(err))
      });
    }
  }

  for (const hc of payload.holdoutCases) {
    cases.push(await runHoldoutCase(hc, pluginsById));
  }

  const passedCases = cases.filter(c => c.passed).length;
  const failedCases = cases.length - passedCases;
  const report = {
    reportVersion: '1',
    packageId: payload.packageId,
    packageVersion: payload.packageVersion,
    manifestDigest: payload.manifestDigest,
    validatedAt: new Date().toISOString(),
    validatorMode: 'independent-subprocess',
    passed: failedCases === 0,
    totalCases: cases.length,
    passedCases,
    failedCases,
    cases,
    limitations: payload.limitations
  };
  process.stdout.write(JSON.stringify(report));
}

main().catch((err) => {
  process.stderr.write(err instanceof Error ? (err.stack || err.message) : String(err));
  process.exit(1);
});
`;
}

export function buildMinimalCleanEnv(nodeExec: string): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = { NODE_ENV: 'validation' };
  for (const key of ['SystemRoot', 'WINDIR', 'TEMP', 'TMP']) {
    const val = process.env[key];
    if (val) clean[key] = val;
  }
  const versions = process.versions as Record<string, string | undefined>;
  const isElectronBinary =
    nodeExec === process.execPath &&
    (Boolean(versions.electron) || process.env.ELECTRON_RUN_AS_NODE === '1');
  if (isElectronBinary) {
    clean.ELECTRON_RUN_AS_NODE = '1';
  }
  return clean;
}

/**
 * Runs an independent Holdout & Security Gate validator in an isolated Node
 * subprocess with a clean zero-credential environment. Verifies manifest schema,
 * zero-secret gate, custom module SHA-256 & read-only AdapterPlugin contract,
 * and every Holdout positive & counterexample case.
 */
export async function runIndependentAdapterValidator(
  options: IndependentAdapterValidatorOptions
): Promise<AdapterValidationReport> {
  const validatedAt = new Date().toISOString();
  let manifestDigest = 'sha256:' + '0'.repeat(64);
  try {
    manifestDigest = computeSha256Digest(canonicalStableJson(options.manifest));
  } catch {
    /* fallback digest for malformed non-canonical manifest */
  }

  const preflightCases: AdapterValidationCaseResult[] = [];
  const limitations: string[] = [];

  // 1. Manifest schema gate
  const schemaCheck = validateAssetPackageManifest(options.manifest);
  preflightCases.push(Object.freeze({
    caseId: 'gate:manifest-schema',
    kind: 'schema-gate',
    groupKey: 'manifest',
    passed: schemaCheck.ok,
    detail: schemaCheck.ok
      ? 'TrustedAssetPackageManifest schema valid'
      : `Invalid manifest schema: ${schemaCheck.reason}${schemaCheck.path ? ` (${schemaCheck.path})` : ''}`
  }));

  // 2. Zero-secret gate (manifest + custom sources)
  const manifestSecret = findForbiddenSecretPath(options.manifest);
  const sourceSecretHits: string[] = [];
  for (const [entry, src] of Object.entries(options.customModulesSource ?? {})) {
    const hit = scanCustomSourceForSecrets(src);
    if (hit) sourceSecretHits.push(`${entry}: ${hit}`);
  }
  const secretGatePassed = !manifestSecret && sourceSecretHits.length === 0;
  preflightCases.push(Object.freeze({
    caseId: 'gate:zero-secret',
    kind: 'security-gate',
    groupKey: 'security',
    passed: secretGatePassed,
    detail: secretGatePassed
      ? 'Zero inline secrets in manifest and custom module sources'
      : [
          ...(manifestSecret ? [`manifest secret at ${manifestSecret}`] : []),
          ...sourceSecretHits
        ].join('; ')
  }));

  // 3. Verify custom modules SHA-256, safe path, exportName, secret cleanliness, and TS->ESM transpilation before staging into temp dir
  const verifiedModules: Array<Readonly<{ spec: CustomConnectorModuleSpec; relPath: string; source: string }>> = [];
  const seenRelPaths = new Set<string>();
  for (const mod of options.manifest.customModules ?? []) {
    const src = options.customModulesSource?.[mod.entry];
    let errorReason: string | undefined;
    let relPath: string | undefined;
    let runnableSource: string | undefined;

    if (!JS_IDENTIFIER_RE.test(mod.exportName)) {
      errorReason = `Invalid exportName: ${mod.exportName}`;
    } else if (typeof src !== 'string' || src.trim().length === 0) {
      errorReason = `Missing source for declared custom module ${mod.entry}`;
    } else {
      const actualDigest = computeSha256Digest(src);
      if (actualDigest !== mod.sha256) {
        errorReason = `SHA-256 mismatch for ${mod.entry}: expected ${mod.sha256}, got ${actualDigest}`;
      } else {
        const srcSecret = scanCustomSourceForSecrets(src);
        if (srcSecret) {
          errorReason = `Secret detected in ${mod.entry}: ${srcSecret}`;
        } else {
          try {
            relPath = normalizeConnectorRelPath(mod.entry);
            if (seenRelPaths.has(relPath)) {
              errorReason = `Duplicate output module path: ${relPath}`;
            } else {
              runnableSource = compileCustomModuleToEsm(mod, src);
            }
          } catch (err) {
            errorReason = isTypeScriptCustomModule(mod)
              ? `TypeScript compilation failed for ${mod.entry}: ${err instanceof Error ? err.message : String(err)}`
              : (err instanceof Error ? err.message : String(err));
          }
        }
      }
    }

    if (errorReason || !relPath || typeof runnableSource !== 'string') {
      preflightCases.push(Object.freeze({
        caseId: `gate:custom-module:${mod.moduleId}`,
        kind: 'security-gate',
        groupKey: mod.groupKey,
        passed: false,
        detail: errorReason ?? 'Custom module failed preflight integrity check'
      }));
    } else {
      seenRelPaths.add(relPath);
      verifiedModules.push(Object.freeze({ spec: mod, relPath, source: runnableSource }));
    }
  }

  if ((options.holdoutCases?.length ?? 0) === 0) {
    limitations.push('No explicit Holdout cases supplied; validated manifest schema, zero-secret gate, and module contracts only.');
  }

  const tempDir = mkdtempSync(join(tmpdir(), 'worknerve-validator-'));
  try {
    // Emit pure local `@worknerve/contracts/adapter-sdk` shim so L2 TS/ESM modules
    // using value imports (e.g. `import { ADAPTER_SDK_VERSION } from '@worknerve/contracts/adapter-sdk'`)
    // never crash with ERR_MODULE_NOT_FOUND inside the isolated subprocess.
    if (verifiedModules.length > 0) {
      writeAdapterSdkNodeModulesShim(tempDir);
    }

    for (const mod of verifiedModules) {
      const outPath = ensureContainedPath(tempDir, mod.relPath);
      mkdirSync(dirname(outPath), { recursive: true });
      writeFileSync(outPath, mod.source, 'utf8');
    }

    writeFileSync(
      join(tempDir, 'input.json'),
      JSON.stringify({
        packageId: options.manifest.packageId ?? 'unknown',
        packageVersion: options.manifest.packageVersion ?? '0.0.0',
        manifestDigest,
        preflightCases,
        holdoutCases: options.holdoutCases ?? [],
        limitations
      }),
      'utf8'
    );

    const harnessPath = join(tempDir, 'harness.mjs');
    writeFileSync(harnessPath, buildIsolatedValidatorHarness(verifiedModules), 'utf8');

    const nodeExec = options.nodeExecutablePath || process.execPath;
    const timeoutMs = Math.max(2_000, Math.min(options.timeoutMs ?? 15_000, 60_000));

    const runResult = await new Promise<{ code: number | null; stdout: string; stderr: string; timedOut: boolean }>((resolvePromise) => {
      const child = spawn(nodeExec, [harnessPath], {
        cwd: tempDir,
        env: buildMinimalCleanEnv(nodeExec),
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true
      });
      let stdout = '';
      let stderr = '';
      let timedOut = false;

      child.stdout.on('data', (chunk: Buffer | string) => {
        stdout += chunk.toString();
      });
      child.stderr.on('data', (chunk: Buffer | string) => {
        stderr += chunk.toString();
      });

      const timer = setTimeout(() => {
        timedOut = true;
        try { child.kill('SIGKILL'); } catch { /* ignore */ }
      }, timeoutMs);

      child.once('close', (code) => {
        clearTimeout(timer);
        resolvePromise({ code, stdout, stderr, timedOut });
      });
      child.once('error', (err) => {
        clearTimeout(timer);
        resolvePromise({ code: 1, stdout, stderr: err.message, timedOut });
      });
    });

    if (runResult.timedOut || runResult.code !== 0) {
      const safeStderr = scrubSecretText(runResult.stderr.trim()).slice(0, 400);
      const errDetail = runResult.timedOut
        ? `Independent validator subprocess timed out after ${timeoutMs}ms`
        : `Independent validator subprocess failed (code=${runResult.code}): ${safeStderr}`;
      const failedCasesList: AdapterValidationCaseResult[] = [
        ...preflightCases,
        Object.freeze({
          caseId: 'gate:subprocess-execution',
          kind: 'security-gate',
          groupKey: 'runtime',
          passed: false,
          detail: errDetail
        })
      ];
      const passedCount = failedCasesList.filter(c => c.passed).length;
      return Object.freeze({
        reportVersion: '1',
        packageId: options.manifest.packageId ?? 'unknown',
        packageVersion: options.manifest.packageVersion ?? '0.0.0',
        manifestDigest,
        validatedAt,
        validatorMode: 'independent-subprocess',
        passed: false,
        totalCases: failedCasesList.length,
        passedCases: passedCount,
        failedCases: failedCasesList.length - passedCount,
        cases: Object.freeze(failedCasesList),
        limitations: Object.freeze(limitations)
      });
    }

    const parsed = JSON.parse(runResult.stdout) as AdapterValidationReport;
    return Object.freeze({
      ...parsed,
      cases: Object.freeze(parsed.cases.map(c => Object.freeze(c))),
      limitations: Object.freeze([...parsed.limitations])
    });
  } finally {
    try {
      rmSync(tempDir, { recursive: true, force: true });
    } catch {
      /* ignore temp cleanup race */
    }
  }
}

/**
 * Packages an approved zero-secret Enterprise Adapter manifest (plus optional
 * verified L2 custom ESM Connector/Mapper modules and validation report) into
 * a real, self-contained DSH plugin directory (`@worknerve-enterprise/<slug>`)
 * and registers it into the active DSH profile when available.
 */
export function packageEnterpriseAdapterPlugin(params: Readonly<{
  manifest: TrustedAssetPackageManifest;
  approvedDigest: string;
  approvedBy: string;
  approvedAt: string;
  adaptersRootDir: string;
  registerInProfile?: boolean;
  profileDir?: string;
  customModulesSource?: Readonly<Record<string, string>>;
  validationReport?: AdapterValidationReport;
  worknerveSdkRange?: string;
  publishConfig?: Readonly<Record<string, unknown>>;
  publishable?: boolean;
}>): PackagedAdapterResult {
  const secretHit = findForbiddenSecretPath(params.manifest);
  if (secretHit) {
    throw new Error(`Forbidden secret in manifest at ${secretHit}`);
  }
  const valid = validateAssetPackageManifest(params.manifest);
  if (!valid.ok) {
    throw new Error(`Invalid manifest: ${valid.reason}`);
  }
  if (params.validationReport) {
    const reportSecret = findForbiddenSecretPath(params.validationReport);
    if (reportSecret) {
      throw new Error(`Forbidden secret in validationReport at ${reportSecret}`);
    }
  }
  if (params.publishConfig) {
    const publishSecret = findForbiddenSecretPath(params.publishConfig);
    if (publishSecret) {
      throw new Error(`Forbidden secret in publishConfig at ${publishSecret}`);
    }
  }
  const resolvedSdkRange =
    typeof params.worknerveSdkRange === 'string' && params.worknerveSdkRange.trim().length > 0
      ? params.worknerveSdkRange.trim()
      : '^1.0.0';
  if (findForbiddenSecretPath(resolvedSdkRange)) {
    throw new Error('Forbidden secret in worknerveSdkRange');
  }

  const verifiedCustomModules = verifyCustomModulesForPackaging(
    params.manifest.customModules,
    params.customModulesSource
  );

  const slug = slugifyPackageId(params.manifest.packageId);
  const pluginName = `@worknerve-enterprise/${slug}`;
  const pluginDir = resolve(params.adaptersRootDir, slug);
  mkdirSync(pluginDir, { recursive: true });

  // Clean stale connectors and shim directories before writing current verified modules
  const connectorsDir = join(pluginDir, 'connectors');
  rmSync(connectorsDir, { recursive: true, force: true });
  rmSync(join(pluginDir, 'node_modules'), { recursive: true, force: true });

  const compiledModuleDigests: Record<string, string> = {};
  if (verifiedCustomModules.length > 0) {
    writeAdapterSdkNodeModulesShim(pluginDir);
  }
  for (const mod of verifiedCustomModules) {
    const targetPath = ensureContainedPath(pluginDir, mod.relPath);
    mkdirSync(dirname(targetPath), { recursive: true });
    writeFileSync(targetPath, mod.source, 'utf8');
    compiledModuleDigests[mod.relPath] = mod.compiledSha256;
  }

  const platforms = [...new Set(params.manifest.topology.map(t => t.label || t.pluginId))].slice(0, 6).join(' / ');
  const description = `WorkNerve 企业 Adapter 制品（${params.manifest.packageId} · ${params.manifest.topology.length} 个数据源：${platforms}）`;

  const exportsMap: Record<string, string> = {
    '.': './index.mjs',
    './index.mjs': './index.mjs',
    './host.js': './host.js',
    './manifest.json': './manifest.json',
    './package.json': './package.json'
  };

  let validationReportPath: string | undefined;
  const reportFilePath = join(pluginDir, 'validation-report.json');
  if (params.validationReport) {
    writeFileSync(reportFilePath, JSON.stringify(params.validationReport, null, 2) + '\n', 'utf8');
    validationReportPath = reportFilePath;
    exportsMap['./validation-report.json'] = './validation-report.json';
  } else if (existsSync(reportFilePath)) {
    rmSync(reportFilePath, { force: true });
  }

  writeFileSync(
    join(pluginDir, 'package.json'),
    JSON.stringify(
      {
        name: pluginName,
        version: params.manifest.packageVersion,
        description,
        license: 'Apache-2.0',
        private: !params.publishable,
        type: 'module',
        main: './index.mjs',
        worknerveSdkRange: resolvedSdkRange,
        files: [...PACKAGED_ADAPTER_FILES],
        exports: exportsMap,
        ...(params.publishConfig && typeof params.publishConfig === 'object' && !Array.isArray(params.publishConfig)
          ? { publishConfig: params.publishConfig }
          : {}),
        dsh: {
          bundle: { patch: './cordis.patch.yml' }
        }
      },
      null,
      2
    ) + '\n',
    'utf8'
  );

  writeFileSync(
    join(pluginDir, 'cordis.patch.yml'),
    [
      `# Auto-generated WorkNerve Enterprise Adapter bundle patch (${pluginName})`,
      '- insert:',
      `    - id: worknerve-adapter-${slug}`,
      `      name: ${JSON.stringify(pluginName)}`
    ].join('\n') + '\n',
    'utf8'
  );

  writeFileSync(join(pluginDir, 'manifest.json'), JSON.stringify(params.manifest, null, 2) + '\n', 'utf8');
  writeFileSync(
    join(pluginDir, 'approval.json'),
    JSON.stringify(
      {
        approvedDigest: params.approvedDigest,
        approvedBy: params.approvedBy,
        approvedAt: params.approvedAt,
        ...(Object.keys(compiledModuleDigests).length > 0 ? { compiledModuleDigests } : {})
      },
      null,
      2
    ) + '\n',
    'utf8'
  );
  writeFileSync(
    join(pluginDir, 'index.mjs'),
    renderAdapterPluginIndexMjs(pluginName, verifiedCustomModules),
    'utf8'
  );
  writeFileSync(join(pluginDir, 'host.js'), renderAdapterPluginHostJs(), 'utf8');

  let registeredInProfile = false;
  let profilePath: string | undefined;

  if (params.registerInProfile !== false) {
    const reg = registerPluginInDshProfile({
      pluginName,
      pluginDir,
      version: params.manifest.packageVersion,
      ...(params.profileDir ? { profileDir: params.profileDir } : {})
    });
    registeredInProfile = reg.registeredInProfile;
    profilePath = reg.profilePath;
  }

  return Object.freeze({
    pluginName,
    pluginDir,
    version: params.manifest.packageVersion,
    digest: params.approvedDigest,
    registeredInProfile,
    ...(profilePath ? { profilePath } : {}),
    customModulesCount: verifiedCustomModules.length,
    ...(validationReportPath ? { validationReportPath } : {})
  });
}
