// SQLite-Only Asset Lifecycle, Session Binding Persistence, Windows Lock-Safe
// Browser Profile Cleanup & Zero-Restart L2 Custom Module Rebinding (ADR-0005).
// ZERO `package-history/*.json`, ZERO `session-bindings.json`, ZERO static Workshop imports!

import { execFile, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { ADAPTER_SDK_VERSION, canonicalStableJson, findForbiddenSecretPath, isValidSha256Digest, normalizeWorkshopWorkspacePath, scrubSecretText, SECRET_SCRUB_PATTERNS, STANDARD_ADAPTER_CAPABILITIES, validateAssetPackageManifest, type AdapterPlugin, type AdapterPluginManifest, type AdapterValidationCaseResult, type AdapterValidationReport, type CustomConnectorModuleSpec, type MappingInput, type MappingOutput, type ReadPort, type ReadRequest, type RunContext, type SessionBindingRecord, type SourceTopologyInstance, type TrustedAssetPackageManifest } from '@worknerve/contracts/adapter-sdk';
import { computeManifestDigest, createJsonPortalPlugin, deriveBaseUrlFromTopology, deriveEndpointsForTopologyInstance, expandSyncUnits, type BoundSourceInstance, type HttpOperationEndpoint, type PersistentAdapterFoundation, type RollbackHistoryEntry, type RollbackValidationResult, type SetupIntentAnalysis, type StoredPersonalCredential, type SubjectGrantInfo, type UnifiedBusinessContextService } from '@worknerve/core/structure';
import { purgeBrowserProfileSafe, purgeBrowserProfileSafeSync, sweepInactiveBrowserProfiles, type AuthBCapturedHostCookies } from './auth-b-login.ts';
import { createCompositeEnterpriseTransport, type HostFsOps, type HostPathOps } from './local-auth-detector.ts';

export type CandidateProbeAuthMode =
  | 'token'
  | 'basic'
  | 'bearer'
  | 'browser-session'
  | 'custom-header'
  | 'username-password'
  | 'multi-field'
  | 'form'
  | 'otp'
  | 'qr';

export type GitPullAuthOptions = Readonly<{
  token?: string;
  username?: string;
  password?: string;
  headerName?: string;
  headerValue?: string;
}>;

export type CandidateProbeCredentialEntry = Readonly<{
  originHost: string;
  platformHint: string;
  authMode: CandidateProbeAuthMode;
  secretValue: string;
  fields?: Readonly<Record<string, string>>;
  expiresAt?: string;
  updatedAt: string;
}>;

export type PersistedSessionBindingRecord = Readonly<{
  workspaceId: string; sessionId: string; createdAt: number;
  links: readonly Readonly<{ kind: 'requirement' | 'phase' | 'task'; id: string; requirementId: string; primary: boolean }>[];
}>;
export type LoadedL2Handle = Readonly<{ moduleId: string; pluginId: string; plugin: AdapterPlugin; dispose: () => void }>;
export type StagedSetupCandidate = Readonly<{
  manifest: TrustedAssetPackageManifest;
  digest: string;
  analysis: SetupIntentAnalysis;
  enterpriseName?: string;
  createdAt: string;
}>;
export const WORKNERVE_ADAPTER_SDK_VERSION = '1.0.0' as const;

export type AdapterSdkCompatibilityResult = Readonly<{
  compatible: boolean;
  requiredRange: string;
  hostVersion: string;
  reason?: string;
}>;

type ParsedSdkSemVer = Readonly<{
  major: number;
  minor: number;
  patch: number;
  prerelease?: string;
}>;

const SDK_SEMVER_RE = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

function parseSdkSemVer(raw: string): ParsedSdkSemVer | undefined {
  const m = SDK_SEMVER_RE.exec(raw.trim());
  if (!m) return undefined;
  const major = Number(m[1]), minor = Number(m[2]), patch = Number(m[3]);
  if (!Number.isSafeInteger(major) || !Number.isSafeInteger(minor) || !Number.isSafeInteger(patch)) return undefined;
  return Object.freeze({ major, minor, patch, ...(m[4] ? { prerelease: m[4] } : {}) });
}

function compareSdkSemVer(a: ParsedSdkSemVer, b: ParsedSdkSemVer): number {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  if (a.patch !== b.patch) return a.patch - b.patch;
  if (a.prerelease === b.prerelease) return 0;
  if (!a.prerelease && b.prerelease) return 1;
  if (a.prerelease && !b.prerelease) return -1;
  return String(a.prerelease).localeCompare(String(b.prerelease));
}

function evaluateSdkComparator(token: string, host: ParsedSdkSemVer): boolean | undefined {
  if (token === '*') return true;
  if (token.startsWith('^')) {
    const req = parseSdkSemVer(token.slice(1));
    if (!req) return undefined;
    if (compareSdkSemVer(host, req) < 0) return false;
    if (req.major > 0) return host.major === req.major;
    if (req.minor > 0) return host.major === 0 && host.minor === req.minor;
    return host.major === 0 && host.minor === 0 && host.patch === req.patch;
  }
  if (token.startsWith('~')) {
    const req = parseSdkSemVer(token.slice(1));
    if (!req) return undefined;
    if (compareSdkSemVer(host, req) < 0) return false;
    return host.major === req.major && host.minor === req.minor;
  }
  if (token.startsWith('>=')) {
    const req = parseSdkSemVer(token.slice(2));
    return req ? compareSdkSemVer(host, req) >= 0 : undefined;
  }
  if (token.startsWith('<=')) {
    const req = parseSdkSemVer(token.slice(2));
    return req ? compareSdkSemVer(host, req) <= 0 : undefined;
  }
  if (token.startsWith('>')) {
    const req = parseSdkSemVer(token.slice(1));
    return req ? compareSdkSemVer(host, req) > 0 : undefined;
  }
  if (token.startsWith('<')) {
    const req = parseSdkSemVer(token.slice(1));
    return req ? compareSdkSemVer(host, req) < 0 : undefined;
  }
  const exact = parseSdkSemVer(token);
  if (!exact) return undefined;
  if (exact.prerelease === 'draft' && !host.prerelease) {
    return host.major === exact.major && host.minor === exact.minor && host.patch === exact.patch;
  }
  return compareSdkSemVer(host, exact) === 0;
}

export function checkAdapterSdkCompatibility(
  requiredRange: string | undefined,
  hostVersion: string = WORKNERVE_ADAPTER_SDK_VERSION
): AdapterSdkCompatibilityResult {
  const cleanHostRaw = typeof hostVersion === 'string' && hostVersion.trim().length > 0
    ? hostVersion.trim()
    : WORKNERVE_ADAPTER_SDK_VERSION;
  const hostForParse = cleanHostRaw.endsWith('-draft') ? cleanHostRaw.slice(0, -'-draft'.length) : cleanHostRaw;
  const parsedHost = parseSdkSemVer(hostForParse);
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
    return Object.freeze({ compatible: true, requiredRange: '*', hostVersion: cleanHostRaw });
  }
  const tokens = effectiveRange.split(/\s+/).filter(Boolean);
  for (const token of tokens) {
    const verdict = evaluateSdkComparator(token, parsedHost);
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
  return Object.freeze({ compatible: true, requiredRange: effectiveRange, hostVersion: cleanHostRaw });
}

export type PullSourceKind = 'auto' | 'local-dir' | 'git-url' | 'npm-package';
export type ResolvedPullSourceKind = Exclude<PullSourceKind, 'auto'>;
export type PulledSourceItemSummary = Readonly<{
  sourceInstanceId: string;
  pluginId: string;
  label: string;
  authMode: 'public' | 'token' | 'browser-session';
  allowedHosts: readonly string[];
  credentialPreserved: boolean;
  needsLogin: boolean;
}>;
export type InstallFromSourceInput = Readonly<{
  source?: string;
  kind?: PullSourceKind;
  registry?: string;
  gitAuth?: GitPullAuthOptions;
  approve?: boolean;
  expectedDigest?: string;
  approvedBy?: string;
  subject?: string;
}>;
export type InstallFromSourceStageResult = Readonly<{
  ok: true;
  staged: true;
  sourceKind: ResolvedPullSourceKind;
  digest: string;
  packageId: string;
  packageVersion: string;
  topologyCount: number;
  sources: readonly PulledSourceItemSummary[];
  sdkCheck: AdapterSdkCompatibilityResult;
  validationReport: AdapterValidationReport;
  newSourceIds: readonly string[];
  preservedSourceIds: readonly string[];
}>;
export type InstallFromSourceApprovedResult = Readonly<{
  ok: true;
  installed: true;
  sourceKind: ResolvedPullSourceKind;
  digest: string;
  packageId: string;
  packageVersion: string;
  topologyCount: number;
  newSourceIds: readonly string[];
  preservedSourceIds: readonly string[];
}>;
export type InstallFromSourceFailureResult = Readonly<{
  ok: false;
  status: number;
  error: Readonly<{ code: string; message: string }>;
}>;
export type InstallFromSourceResult =
  | InstallFromSourceStageResult
  | InstallFromSourceApprovedResult
  | InstallFromSourceFailureResult;

type StagedPullCandidateRecord = Readonly<{
  source: string;
  sourceKind: ResolvedPullSourceKind;
  manifest: TrustedAssetPackageManifest;
  digest: string;
  worknerveSdkRange?: string;
  sdkCheck: AdapterSdkCompatibilityResult;
  validationReport: AdapterValidationReport;
  customModulesSource?: Readonly<Record<string, string>>;
  precompiledMjsByRel?: Readonly<Record<string, string>>;
  compiledModuleDigests?: Readonly<Record<string, string>>;
  createdAtMs: number;
}>;

export type DynamicWorkshopBridge = Readonly<{
  packager?: Readonly<{
    BASE_ENTERPRISE_ADAPTER_TEMPLATE: unknown;
    packageEnterpriseAdapterPlugin: (input: any) => Readonly<{ pluginName: string; pluginDir: string; [k: string]: unknown }>;
    runIndependentAdapterValidator?: (options: any) => Promise<AdapterValidationReport>;
  }>;
  l2HotLoader?: Readonly<{ compileAndLoadL2CustomModules: (manifest: TrustedAssetPackageManifest, options?: any) => Promise<readonly LoadedL2Handle[]>; hotRegisterL2CustomModules: (manifest: TrustedAssetPackageManifest, registry: any, options?: any) => Promise<readonly LoadedL2Handle[]> }>;
  workspaceScope?: Readonly<{
    syncAdapterSourcesToWorkspace: (
      workspaceCwd: string,
      manifest: TrustedAssetPackageManifest,
      customModulesSource?: Readonly<Record<string, string>>
    ) => void;
  }>;
}>;

const STAGED_PULL_TTL_MS = 15 * 60 * 1000;
const NPM_PACKAGE_SPEC_RE = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*(?:@[A-Za-z0-9._^~>=<*-]+)?$/;
const SCP_GIT_URL_RE = /^git@([A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?):([A-Za-z0-9._/-]+)$/;
const SAFE_MODULE_ENTRY_RE = /^[A-Za-z0-9._/-]+\.(?:mjs|js|ts)$/;
const HARDCODED_SECRET_ASSIGN_RE =
  /\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|pat|password|passwd|client[_-]?secret|private[_-]?key|cookie|authorization)\b\s*[:=]\s*['"`][^'"`\r\n]{6,}['"`]/i;
const MODULE_IMPORT_SPEC_RE = /\b(?:import|export)\s+(?:[^'"`;]*?\s+from\s+)?['"]([^'"]+)['"]/g;
const FORBIDDEN_DYNAMIC_EXEC_RE = /\b(?:import|eval|Function)\s*\(|\bcreateRequire\b/;
const ALLOWED_ADAPTER_MODULE_IMPORTS = new Set([
  '@worknerve/contracts/adapter-sdk',
  '@worknerve/contracts/adapter-sdk.ts'
]);

function scanModuleSourceSecrets(source: string): string | undefined {
  const pathHit = findForbiddenSecretPath(source);
  if (pathHit) return `forbidden-secret-pattern:${pathHit}`;
  if (HARDCODED_SECRET_ASSIGN_RE.test(source)) return 'forbidden-source-secret:hardcoded-secret-assignment';
  for (const rawPattern of SECRET_SCRUB_PATTERNS) {
    if (rawPattern.source.includes('set-cookie') && rawPattern.source.includes('[:=]')) continue;
    const nonStateful = new RegExp(rawPattern.source, rawPattern.flags.replace(/g/g, ''));
    if (nonStateful.test(source)) return 'forbidden-source-secret:shared-secret-pattern';
  }
  return undefined;
}

function scanModuleSourceImports(source: string): string | undefined {
  if (FORBIDDEN_DYNAMIC_EXEC_RE.test(source)) return 'forbidden-dynamic-loader';
  MODULE_IMPORT_SPEC_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = MODULE_IMPORT_SPEC_RE.exec(source)) !== null) {
    const spec = m[1]?.trim() ?? '';
    if (!ALLOWED_ADAPTER_MODULE_IMPORTS.has(spec)) return `forbidden-module-import:${spec}`;
  }
  return undefined;
}

function hasParentSegment(p: string): boolean {
  return /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(p);
}

function execFileBounded(
  cmd: string,
  args: readonly string[],
  options: Readonly<{ cwd?: string; env?: NodeJS.ProcessEnv; timeoutMs: number }>
): Promise<Readonly<{ stdout: string; stderr: string }>> {
  return new Promise((resolvePromise, rejectPromise) => {
    execFile(
      cmd,
      [...args],
      {
        ...(options.cwd ? { cwd: options.cwd } : {}),
        ...(options.env ? { env: options.env } : {}),
        timeout: options.timeoutMs,
        maxBuffer: 4 * 1024 * 1024,
        encoding: 'utf8',
        windowsHide: true
      },
      (err, stdout, stderr) => {
        if (err) {
          const safeDetail = scrubSecretText(String(stderr || err.message || 'Command failed')).trim().slice(0, 360);
          rejectPromise(new Error(safeDetail || 'External command failed'));
          return;
        }
        resolvePromise(Object.freeze({ stdout: String(stdout ?? ''), stderr: String(stderr ?? '') }));
      }
    );
  });
}

function detectSourceKind(rawSource: string, explicitKind?: PullSourceKind): ResolvedPullSourceKind | undefined {
  if (explicitKind && explicitKind !== 'auto') return explicitKind;
  if (/^(?:https?|ssh):\/\//i.test(rawSource) || /^git@/i.test(rawSource)) return 'git-url';
  if (/^(?:file:|ext::|[a-z0-9+.-]+::)/i.test(rawSource)) return 'git-url';
  if (isAbsolute(rawSource) || /^\.\.?[\\/]/.test(rawSource)) return 'local-dir';
  return 'npm-package';
}

const SHELL_META_RE = /["&|<>^%!]/;

export function validateSafeGitUrl(source: string): string | undefined {
  const trimmed = source.trim();
  if (!trimmed || trimmed.startsWith('-') || /[\s\x00-\x1f\x7f]/.test(trimmed)) {
    return 'Git URL must not start with "-" or contain whitespace/control characters';
  }
  if (SHELL_META_RE.test(trimmed)) {
    return 'Git URL contains forbidden shell metacharacters';
  }
  if (/^file:/i.test(trimmed) || /^[a-z0-9+.-]*::/i.test(trimmed)) {
    return 'Unsafe Git protocol (file:// and ext:: transports are forbidden; use local-dir for local paths)';
  }
  if (/[a-z]+:\/\/[^/\s:@]+:[^/\s@]+@/i.test(trimmed)) {
    return 'Embedded credentials in Git URL are forbidden';
  }
  if (/^(?:https?|ssh):\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:' && parsed.protocol !== 'ssh:') {
        return `Unsupported Git URL protocol: ${parsed.protocol}`;
      }
      if (parsed.password || (parsed.protocol !== 'ssh:' && parsed.username)) {
        return 'Embedded credentials in Git URL are forbidden';
      }
      if (!parsed.hostname || hasParentSegment(parsed.pathname)) {
        return 'Invalid Git URL hostname or path';
      }
      if (SHELL_META_RE.test(parsed.href)) {
        return 'Git URL contains forbidden shell metacharacters';
      }
      return undefined;
    } catch {
      return 'Malformed Git URL';
    }
  }
  const scpMatch = SCP_GIT_URL_RE.exec(trimmed);
  if (scpMatch) {
    const repoPath = scpMatch[2] ?? '';
    if (!repoPath || repoPath.startsWith('-') || repoPath.startsWith('/') || hasParentSegment(repoPath)) {
      return 'Unsafe SCP-style Git repository path';
    }
    return undefined;
  }
  return 'Unsupported Git URL scheme (expected https://, http://, ssh://, or git@host:owner/repo)';
}

function normalizeSafeGitUrl(source: string): string {
  const trimmed = source.trim();
  if (/^(?:https?|ssh):\/\//i.test(trimmed)) {
    return new URL(trimmed).href;
  }
  return trimmed;
}

export type EphemeralGitAuthContext = Readonly<{
  env: NodeJS.ProcessEnv;
  gitArgsPrefix: readonly string[];
  usesAskpass: boolean;
  usesExtraHeader: boolean;
  sanitizedRemoteUrl: string;
  cleanup: () => void;
}>;

/**
 * Builds a Zero-Echo ephemeral Git authentication context for private-repo
 * `git clone` / `git fetch` (`B-02`):
 * - NEVER embeds credentials into `gitUrl` or `.git/config`.
 * - Uses `GIT_CONFIG_COUNT` / `http.extraHeader` (env-only) for explicit headers,
 *   or an ephemeral `GIT_ASKPASS` script reading secrets from env vars only.
 * - Caller MUST invoke `cleanup()` in a `finally` block.
 */
export function buildEphemeralGitAuthContext(
  gitUrl: string,
  auth?: GitPullAuthOptions
): EphemeralGitAuthContext {
  const urlErr = validateSafeGitUrl(gitUrl);
  if (urlErr) {
    throw new Error(urlErr);
  }
  const normalizedUrl = normalizeSafeGitUrl(gitUrl);
  const baseEnv: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_TERMINAL_PROMPT: '0',
    GCM_INTERACTIVE: 'never'
  };
  const headerName = auth?.headerName?.trim();
  const headerValue = auth?.headerValue?.trim();
  const isHttpUrl = /^https?:\/\//i.test(normalizedUrl);

  if (isHttpUrl && headerName && headerValue && /^[A-Za-z0-9-]+$/.test(headerName) && !/[\r\n]/.test(headerValue)) {
    return Object.freeze({
      env: {
        ...baseEnv,
        GIT_CONFIG_COUNT: '1',
        GIT_CONFIG_KEY_0: 'http.extraHeader',
        GIT_CONFIG_VALUE_0: `${headerName}: ${headerValue}`
      },
      gitArgsPrefix: Object.freeze([]),
      usesAskpass: false,
      usesExtraHeader: true,
      sanitizedRemoteUrl: normalizedUrl,
      cleanup: () => {}
    });
  }

  const token = auth?.token?.trim();
  const username = auth?.username?.trim();
  const password = auth?.password?.trim();
  if (isHttpUrl && (token || (username && password))) {
    const askpassUser = username || 'oauth2';
    const askpassPass = password || token || '';
    const tempDir = mkdtempSync(join(tmpdir(), 'wn-git-askpass-'));
    const isWin = process.platform === 'win32';
    const scriptPath = join(tempDir, isWin ? 'askpass.cmd' : 'askpass.sh');
    const scriptBody = isWin
      ? '@echo off\r\nsetlocal DisableDelayedExpansion\r\nset "WN_PROMPT=%~1"\r\nsetlocal EnableDelayedExpansion\r\nif not defined WN_PROMPT (\r\n  echo(!WN_GIT_ASKPASS_PASS!\r\n  exit /b 0\r\n)\r\nset "WN_PROMPT=!WN_PROMPT:"=!"\r\nif /I not "!WN_PROMPT:Username=!"=="!WN_PROMPT!" (\r\n  echo(!WN_GIT_ASKPASS_USER!\r\n) else (\r\n  echo(!WN_GIT_ASKPASS_PASS!\r\n)\r\n'
      : '#!/bin/sh\ncase "$1" in\n  *[Uu]sername*) printf "%s\\n" "$WN_GIT_ASKPASS_USER" ;;\n  *) printf "%s\\n" "$WN_GIT_ASKPASS_PASS" ;;\nesac\n';
    writeFileSync(scriptPath, scriptBody, { encoding: 'utf8', mode: 0o700 });
    return Object.freeze({
      env: {
        ...baseEnv,
        GIT_ASKPASS: scriptPath,
        WN_GIT_ASKPASS_USER: askpassUser,
        WN_GIT_ASKPASS_PASS: askpassPass
      },
      gitArgsPrefix: Object.freeze([]),
      usesAskpass: true,
      usesExtraHeader: false,
      sanitizedRemoteUrl: normalizedUrl,
      cleanup: () => {
        try {
          rmSync(tempDir, { recursive: true, force: true });
        } catch {
          /* best-effort cleanup */
        }
      }
    });
  }

  return Object.freeze({
    env: baseEnv,
    gitArgsPrefix: Object.freeze([]),
    usesAskpass: false,
    usesExtraHeader: false,
    sanitizedRemoteUrl: normalizedUrl,
    cleanup: () => {}
  });
}

function skipQuotedOrComment(source: string, index: number): number {
  const ch = source[index];
  const next = source[index + 1];
  if (ch === '/' && next === '/') {
    const nl = source.indexOf('\n', index + 2);
    return nl < 0 ? source.length : nl + 1;
  }
  if (ch === '/' && next === '*') {
    const end = source.indexOf('*/', index + 2);
    return end < 0 ? source.length : end + 2;
  }
  if (ch === '\'' || ch === '"' || ch === '`') {
    let i = index + 1;
    while (i < source.length) {
      if (source[i] === '\\') { i += 2; continue; }
      if (source[i] === ch) return i + 1;
      i += 1;
    }
    return source.length;
  }
  return index;
}

function stripParamListTypes(paramText: string): string {
  // paramText is the interior of `(...)` for a confirmed function/arrow parameter list.
  let out = '';
  let i = 0;
  const len = paramText.length;
  let brace = 0, angle = 0, paren = 0, bracket = 0;
  while (i < len) {
    const sk = skipQuotedOrComment(paramText, i);
    if (sk > i) { out += paramText.slice(i, sk); i = sk; continue; }
    const c = paramText[i];
    if (brace === 0 && angle === 0 && paren === 0 && bracket === 0 && (c === ':' || (c === '?' && paramText.slice(i + 1).trimStart().startsWith(':')))) {
      if (c === '?') i += 1;
      while (i < len && /\s/.test(paramText[i])) i += 1;
      i += 1; // skip ':'
      let tBrace = 0, tAngle = 0, tParen = 0, tBracket = 0;
      while (i < len) {
        const tsk = skipQuotedOrComment(paramText, i);
        if (tsk > i) { i = tsk; continue; }
        const tc = paramText[i];
        if (tBrace === 0 && tAngle === 0 && tParen === 0 && tBracket === 0 && (tc === ',' || tc === '=')) break;
        if (tc === '=' && paramText[i + 1] === '>') { i += 2; continue; }
        if (tc === '{') tBrace += 1; else if (tc === '}') tBrace -= 1;
        else if (tc === '<') tAngle += 1; else if (tc === '>' && tAngle > 0) tAngle -= 1;
        else if (tc === '(') tParen += 1; else if (tc === ')') tParen -= 1;
        else if (tc === '[') tBracket += 1; else if (tc === ']') tBracket -= 1;
        i += 1;
      }
      continue;
    }
    if (c === '{') brace += 1; else if (c === '}') brace -= 1;
    else if (c === '<') angle += 1; else if (c === '>' && angle > 0) angle -= 1;
    else if (c === '(') paren += 1; else if (c === ')') paren -= 1;
    else if (c === '[') bracket += 1; else if (c === ']') bracket -= 1;
    out += paramText[i++];
  }
  return out;
}

function stripBalancedFunctionSignatures(source: string): string {
  const len = source.length;
  let out = '';
  let i = 0;
  const openParenOutOffsets: number[] = [];
  while (i < len) {
    const skipped = skipQuotedOrComment(source, i);
    if (skipped > i) {
      out += source.slice(i, skipped);
      i = skipped;
      continue;
    }
    if (source[i] === '(') {
      openParenOutOffsets.push(out.length);
      out += '(';
      i += 1;
      continue;
    }
    if (source[i] !== ')') {
      out += source[i++];
      continue;
    }
    const matchingOpen = openParenOutOffsets.pop();
    out += ')';
    i += 1;
    let j = i;
    while (j < len && /\s/.test(source[j])) j += 1;

    const isDirectFnBody = j < len && (source[j] === '{' || (source[j] === '=' && source[j + 1] === '>'));
    if (isDirectFnBody) {
      if (matchingOpen !== undefined) {
        const beforeWord = /([A-Za-z0-9_$]+)\s*$/.exec(out.slice(0, matchingOpen))?.[1];
        const isControlFlow = beforeWord !== undefined && /^(?:if|while|for|switch|with)$/.test(beforeWord);
        if (!isControlFlow) {
          const inner = out.slice(matchingOpen + 1, out.length - 1);
          out = out.slice(0, matchingOpen + 1) + stripParamListTypes(inner) + ')';
        }
      }
      continue;
    }
    if (j >= len || source[j] !== ':') continue;

    let k = j + 1;
    let brace = 0, angle = 0, paren = 0, bracket = 0;
    let hasType = false;
    let expectingOperand = true;
    let matchedEnd = -1;

    while (k < len) {
      const sk = skipQuotedOrComment(source, k);
      if (sk > k) {
        if (brace === 0 && angle === 0 && paren === 0 && bracket === 0 && source[k] !== '/') {
          hasType = true;
          expectingOperand = false;
        }
        k = sk;
        continue;
      }
      const c = source[k];
      if (brace === 0 && angle === 0 && paren === 0 && bracket === 0) {
        if (c === '=' && source[k + 1] === '>') {
          if (hasType) matchedEnd = k;
          break;
        }
        if (c === '{') {
          if (hasType && !expectingOperand) { matchedEnd = k; break; }
          brace = 1;
          k += 1;
          continue;
        }
        if (/\s/.test(c)) { k += 1; continue; }
        if (c === '|' || c === '&') { expectingOperand = true; k += 1; continue; }
        if (c === '<') { angle = 1; hasType = true; expectingOperand = false; k += 1; continue; }
        if (c === '(') { paren = 1; hasType = true; expectingOperand = false; k += 1; continue; }
        if (c === '[') { bracket = 1; hasType = true; expectingOperand = false; k += 1; continue; }
        if (/[A-Za-z0-9_$.]/.test(c)) {
          let wEnd = k + 1;
          while (wEnd < len && /[A-Za-z0-9_$]/.test(source[wEnd])) wEnd += 1;
          const word = source.slice(k, wEnd);
          hasType = true;
          expectingOperand = word === 'readonly' || word === 'keyof' || word === 'typeof' || word === 'asserts' || word === 'is';
          k = wEnd;
          continue;
        }
        break;
      }
      if (c === '=' && source[k + 1] === '>') { k += 2; continue; }
      if (c === '{') brace += 1;
      else if (c === '}') {
        brace -= 1;
        if (brace === 0 && angle === 0 && paren === 0 && bracket === 0) { hasType = true; expectingOperand = false; }
      } else if (c === '<') angle += 1;
      else if (c === '>') {
        if (angle > 0) angle -= 1;
        if (brace === 0 && angle === 0 && paren === 0 && bracket === 0) { hasType = true; expectingOperand = false; }
      } else if (c === '(') paren += 1;
      else if (c === ')') {
        paren -= 1;
        if (brace === 0 && angle === 0 && paren === 0 && bracket === 0) { hasType = true; expectingOperand = false; }
      } else if (c === '[') bracket += 1;
      else if (c === ']') {
        bracket -= 1;
        if (brace === 0 && angle === 0 && paren === 0 && bracket === 0) { hasType = true; expectingOperand = false; }
      }
      k += 1;
    }

    if (matchedEnd > j) {
      if (matchingOpen !== undefined) {
        const inner = out.slice(matchingOpen + 1, out.length - 1);
        out = out.slice(0, matchingOpen + 1) + stripParamListTypes(inner) + ')';
      }
      out += ' ';
      i = matchedEnd;
    }
  }
  return out;
}

function stripLeanTsAnnotations(source: string): string {
  // Lightweight, zero-dependency type-erasure for lean everyday member installs
  // (full TypeScript compilation stays strictly isolated inside Workshop l2-hot-loader).
  const withoutBlocks = source
    .replace(/^\s*import\s+type\s+[^;\n]+;?\s*$/gm, '')
    .replace(/^\s*export\s+(?:type|interface)\s+[A-Za-z0-9_$]+[\s\S]*?(?:\n\}|;)\s*$/gm, '')
    .replace(/^\s*(?:type|interface)\s+[A-Za-z0-9_$]+[\s\S]*?(?:\n\}|;)\s*$/gm, '');
  return stripBalancedFunctionSignatures(withoutBlocks)
    .replace(/(\b(?:const|let|var)\s+[A-Za-z0-9_$]+)\s*:\s*[^=;\n]+(?==)/g, '$1 ')
    .replace(/\s+as\s+(?:const|[A-Za-z0-9_$<>\[\]|&.\s]+)(?=[,;)\]\n}])/g, '');
}

/**
 * Lean non-workshop `.ts`/`.mjs` custom connector compiler (`T1-07`) so members
 * without Workshop installed still emit runnable `connectors/*.mjs` cleanly.
 */
export function compileLeanCustomModuleSource(
  mod: CustomConnectorModuleSpec,
  rawSource: string
): Readonly<{ relMjs: string; compiledCode: string; compiledSha256: string }> {
  const isTs = mod.language === 'ts' || mod.entry.toLowerCase().endsWith('.ts');
  const compiledCode = isTs ? stripLeanTsAnnotations(rawSource) : rawSource;
  const secHit = scanModuleSourceSecrets(compiledCode);
  if (secHit) {
    throw new Error(`Secret detected in compiled custom module ${mod.moduleId}: ${secHit}`);
  }
  const impHit = scanModuleSourceImports(compiledCode);
  if (impHit) {
    throw new Error(`Forbidden import or loader in compiled custom module ${mod.moduleId}: ${impHit}`);
  }
  const relMjs = toPrecompiledRelMjs(mod.entry);
  return Object.freeze({
    relMjs,
    compiledCode,
    compiledSha256: sha256Of(compiledCode)
  });
}

/**
 * Resolves the single-source-of-truth `manifest.json` path (`T1-06`): when a
 * bound workspace Git repo contains a `manifest.json` for the same `packageId`
 * and the caller passed a stale path under `workshop-artifacts/`, prefer the
 * bound workspace `manifest.json` so user edits in the bound repo are never
 * shadowed or silently overwritten.
 */
export function resolveBoundWorkspaceManifestPath(
  candidateManifestPath: string,
  boundWorkspaceDirs: readonly string[],
  artifactOutputDir: string,
  fsOps: Pick<HostFsOps, 'existsSync' | 'readFileSync'>,
  pathOps: Pick<HostPathOps, 'join' | 'dirname'>
): string {
  const normCandidate = normalizeWorkshopWorkspacePath(candidateManifestPath);
  const normArtifactRoot = normalizeWorkshopWorkspacePath(artifactOutputDir);
  const isUnderArtifacts =
    Boolean(normArtifactRoot) &&
    (normCandidate === normArtifactRoot || normCandidate.startsWith(`${normArtifactRoot}/`));
  if (!isUnderArtifacts || boundWorkspaceDirs.length === 0) return candidateManifestPath;

  let candidatePkgId: string | undefined;
  try {
    if (fsOps.existsSync(candidateManifestPath)) {
      const parsed = JSON.parse(fsOps.readFileSync(candidateManifestPath, 'utf8')) as { packageId?: unknown };
      if (typeof parsed?.packageId === 'string' && parsed.packageId.trim()) {
        candidatePkgId = parsed.packageId.trim();
      }
    }
  } catch {
    return candidateManifestPath;
  }

  for (const wsDir of boundWorkspaceDirs) {
    const wsManifestPath = pathOps.join(wsDir, 'manifest.json');
    if (!fsOps.existsSync(wsManifestPath)) continue;
    try {
      const wsParsed = JSON.parse(fsOps.readFileSync(wsManifestPath, 'utf8')) as { packageId?: unknown };
      if (!candidatePkgId || wsParsed?.packageId === candidatePkgId) {
        return wsManifestPath;
      }
    } catch {
      /* ignore malformed workspace manifest */
    }
  }
  return candidateManifestPath;
}

function validateSafeNpmSpecifier(spec: string): string | undefined {
  if (!spec || spec.startsWith('-') || /[\s\x00-\x1f\x7f;&|`$<>()\\'"%]/.test(spec)) {
    return 'Invalid npm package specifier (flags and shell metacharacters are forbidden)';
  }
  if (spec.includes('..') || /^(?:file|git|git\+https?|git\+ssh|https?|link):/i.test(spec)) {
    return 'npm package specifier must be a registry package name (not a URL or file path)';
  }
  if (!NPM_PACKAGE_SPEC_RE.test(spec)) {
    return `Invalid npm package specifier: ${spec}`;
  }
  return undefined;
}

function validateSafeNpmRegistry(registry: string): string | undefined {
  if (registry.startsWith('-') || /[\s\x00-\x1f\x7f;&|`$<>()\\'"%]/.test(registry)) {
    return 'Invalid npm registry URL';
  }
  if (findForbiddenSecretPath(registry)) {
    return 'Embedded credentials or tokens in npm registry URL are forbidden';
  }
  try {
    const u = new URL(registry);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
      return 'npm registry URL must use http:// or https://';
    }
    if (u.username || u.password || !u.hostname) {
      return 'npm registry URL must not contain embedded credentials';
    }
    return undefined;
  } catch {
    return 'Malformed npm registry URL';
  }
}

function resolveNpmPackCommand(nodeExec: string, npmArgs: readonly string[]): Readonly<{ cmd: string; args: readonly string[]; env: NodeJS.ProcessEnv }> {
  const isElectronBin =
    nodeExec === process.execPath &&
    (Boolean((process.versions as Record<string, string | undefined>).electron) || process.env.ELECTRON_RUN_AS_NODE === '1');
  const baseEnv: NodeJS.ProcessEnv = {
    ...process.env,
    npm_config_ignore_scripts: 'true',
    npm_config_audit: 'false',
    npm_config_fund: 'false',
    npm_config_update_notifier: 'false'
  };
  if (process.platform !== 'win32') {
    return Object.freeze({ cmd: 'npm', args: npmArgs, env: baseEnv });
  }
  const pathDirs = (process.env.PATH ?? process.env.Path ?? '').split(';').map(d => d.trim()).filter(Boolean);
  for (const dir of pathDirs) {
    const cmdCandidate = join(dir, 'npm.cmd');
    const batCandidate = join(dir, 'npm.bat');
    if (existsSync(cmdCandidate) || existsSync(batCandidate)) {
      const siblingCliJs = join(dir, 'node_modules', 'npm', 'bin', 'npm-cli.js');
      if (existsSync(siblingCliJs)) {
        return Object.freeze({
          cmd: nodeExec,
          args: [siblingCliJs, ...npmArgs],
          env: isElectronBin ? { ...baseEnv, ELECTRON_RUN_AS_NODE: '1' } : baseEnv
        });
      }
      const wrapper = existsSync(cmdCandidate) ? cmdCandidate : batCandidate;
      return Object.freeze({
        cmd: process.env.ComSpec || 'cmd.exe',
        args: ['/d', '/s', '/c', wrapper, ...npmArgs],
        env: baseEnv
      });
    }
  }
  const directCliJs = join(dirname(nodeExec), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  if (existsSync(directCliJs)) {
    return Object.freeze({
      cmd: nodeExec,
      args: [directCliJs, ...npmArgs],
      env: isElectronBin ? { ...baseEnv, ELECTRON_RUN_AS_NODE: '1' } : baseEnv
    });
  }
  return Object.freeze({
    cmd: process.env.ComSpec || 'cmd.exe',
    args: ['/d', '/s', '/c', 'npm.cmd', ...npmArgs],
    env: baseEnv
  });
}

function writeLeanSdkShim(targetRootDir: string): void {
  const contractsDir = resolve(targetRootDir, 'node_modules', '@worknerve', 'contracts');
  mkdirSync(contractsDir, { recursive: true });
  writeFileSync(
    join(contractsDir, 'package.json'),
    JSON.stringify(
      {
        name: '@worknerve/contracts',
        version: '0.1.0',
        private: true,
        type: 'module',
        exports: { './adapter-sdk': './adapter-sdk.mjs', './adapter-sdk.ts': './adapter-sdk.mjs' }
      },
      null,
      2
    ) + '\n',
    'utf8'
  );
  writeFileSync(
    join(contractsDir, 'adapter-sdk.mjs'),
    [
      `export const ADAPTER_SDK_VERSION = ${JSON.stringify(ADAPTER_SDK_VERSION)};`,
      `export const STANDARD_ADAPTER_CAPABILITIES = Object.freeze(${JSON.stringify([...STANDARD_ADAPTER_CAPABILITIES])});`,
      `const IDENTIFIER_RE = /^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,95}$/;`,
      `const CAPABILITY_RE = /^[a-z][a-z0-9_.-]{1,63}$/;`,
      `const SHA256_DIGEST_RE = /^sha256:[a-f0-9]{64}$/;`,
      `const HOST_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*(?::[1-9]\\d{0,4})?$/i;`,
      `export function isValidIdentifier(v) { return typeof v === 'string' && IDENTIFIER_RE.test(v); }`,
      `export function isValidCapabilityKey(v) { return typeof v === 'string' && CAPABILITY_RE.test(v); }`,
      `export function isValidSha256Digest(v) { return typeof v === 'string' && SHA256_DIGEST_RE.test(v); }`,
      `export function isValidAllowedHost(v) { return typeof v === 'string' && HOST_RE.test(v); }`,
      `export function scrubSecretText(t) { return String(t ?? ''); }`
    ].join('\n') + '\n',
    'utf8'
  );
}

export const FORBIDDEN_APPROVER_RE = /^(?:agent|assistant|llm|model|bot|workshop[-_]?agent|auto[-_]?approver)(?:[:/._-]|$)/i;
const SAFE_JS_IDENT_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const RPC_PREFIX = '__WN_PRECOMPILED_L2__:';

const slugifyPkgId = (packageId: string): string =>
  packageId.toLowerCase().replace(/^enterprise\./, '').replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'enterprise-adapter';
const sha256Of = (text: string): string => `sha256:${createHash('sha256').update(text, 'utf8').digest('hex')}`;
function toPrecompiledRelMjs(entry: string): string {
  const clean = entry.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!clean || clean.includes('..') || clean.startsWith('/')) throw new Error(`Invalid module entry: ${entry}`);
  const mjs = clean.replace(/\.(?:ts|mts|js|mjs)$/i, '.mjs');
  const relPath = mjs.startsWith('connectors/') ? mjs : `connectors/${basename(mjs)}`;
  if (relPath.includes('..') || !relPath.startsWith('connectors/') || !relPath.endsWith('.mjs')) {
    throw new Error(`Invalid module entry: ${entry}`);
  }
  return relPath;
}

function loadApprovedPrecompiledMjsPlugins(manifest: TrustedAssetPackageManifest, expectedDigest: string, adaptersRootDir: string, nodeExecutablePath = process.execPath): readonly LoadedL2Handle[] {
  const specs = manifest.customModules ?? [];
  if (!specs.length) return [];
  const pkgDir = resolve(adaptersRootDir, slugifyPkgId(manifest.packageId)), approvalPath = join(pkgDir, 'approval.json');
  if (!existsSync(pkgDir) || !existsSync(approvalPath)) return [];
  const approval = JSON.parse(readFileSync(approvalPath, 'utf8')) as { approvedDigest?: string; compiledModuleDigests?: Record<string, string> };
  if (approval.approvedDigest !== expectedDigest) return [];
  const stageDir = mkdtempSync(join(tmpdir(), 'wn-l2-mjs-'));
  try {
    writeFileSync(join(stageDir, 'package.json'), '{"name":"wn-l2-stage","private":true,"type":"module"}\n', 'utf8');
    const srcShim = join(pkgDir, 'node_modules', '@worknerve', 'contracts'), dstShim = join(stageDir, 'node_modules', '@worknerve', 'contracts');
    mkdirSync(dstShim, { recursive: true });
    const hasSrcShim = existsSync(join(srcShim, 'package.json')) && existsSync(join(srcShim, 'adapter-sdk.mjs'));
    writeFileSync(join(dstShim, 'package.json'), hasSrcShim ? readFileSync(join(srcShim, 'package.json'), 'utf8') : '{"name":"@worknerve/contracts","type":"module","exports":{"./adapter-sdk":"./adapter-sdk.mjs"}}\n', 'utf8');
    writeFileSync(join(dstShim, 'adapter-sdk.mjs'), hasSrcShim ? readFileSync(join(srcShim, 'adapter-sdk.mjs'), 'utf8') : `export const ADAPTER_SDK_VERSION = ${JSON.stringify(manifest.sdkVersion)};\n`, 'utf8');
    const staged: Array<{ spec: CustomConnectorModuleSpec; rel: string }> = [];
    for (const mod of specs) {
      if (!SAFE_JS_IDENT_RE.test(mod.exportName)) return [];
      const rel = toPrecompiledRelMjs(mod.entry), compiledFile = resolve(pkgDir, rel);
      if (!compiledFile.startsWith(pkgDir + sep) || !existsSync(compiledFile)) return [];
      const code = readFileSync(compiledFile, 'utf8'), expectedSha = approval.compiledModuleDigests?.[rel];
      if (expectedSha && sha256Of(code) !== expectedSha) return [];
      const dst = resolve(stageDir, rel);
      mkdirSync(dirname(dst), { recursive: true });
      writeFileSync(dst, code, 'utf8');
      staged.push({ spec: mod, rel });
    }
    const runnerPath = join(stageDir, '_runner.mjs');
    writeFileSync(runnerPath, [
      `import { readFileSync } from 'node:fs'; import { createInterface } from 'node:readline';`,
      ...staged.map((m, i) => `import { ${m.spec.exportName} as __m${i} } from ${JSON.stringify('./' + m.rel)};`),
      `const P=${JSON.stringify(RPC_PREFIX)},MODS=[${staged.map((m, i) => `{spec:${JSON.stringify(m.spec)},fn:__m${i}}`).join(',')}],emit=v=>process.stdout.write(P+JSON.stringify(v)+'\\n');`,
      `async function load(){const m=new Map(),mf={};for(const x of MODS){const p=typeof x.fn==='function'?await x.fn():x.fn;m.set(x.spec.pluginId,p);mf[x.spec.pluginId]=p.manifest;}return{m,mf};}`,
      `const mode=process.argv[2];`,
      `if(mode==='inspect')load().then(({mf})=>{emit({ok:true,manifests:mf});process.exit(0);}).catch(e=>{emit({ok:false,error:String(e)});process.exit(1);});`,
      `else if(mode==='map')load().then(({m})=>{const q=JSON.parse(readFileSync(0,'utf8'));emit({ok:true,value:m.get(q.pluginId).mapper.map(q.input)});process.exit(0);}).catch(e=>{emit({ok:false,error:String(e)});process.exit(1);});`,
      `else if(mode==='call')load().then(async({m})=>{const q=JSON.parse(process.argv[3]),p=m.get(q.pluginId),pend=new Map();let s=0;const rl=createInterface({input:process.stdin,crlfDelay:Infinity});rl.on('line',l=>{if(!l.startsWith(P))return;const g=JSON.parse(l.slice(P.length)),r=pend.get(g.id);if(r){pend.delete(g.id);r(g.result);}});const port={read:(k,a)=>new Promise(r=>{const id='r'+(++s);pend.set(id,r);emit({kind:'read',id,operationKey:k,params:a});})};const c={...q.ctx,signal:AbortSignal.timeout(15000)};emit({kind:'done',result:q.op==='check'?await p.connector.check(c,port):await p.connector.readPage(c,q.readReq,port)});rl.close();process.exit(0);}).catch(e=>{emit({kind:'done',result:{ok:false,error:{code:'invalid-data',message:String(e)}}});process.exit(1);});`
    ].join('\n') + '\n', 'utf8');
    const isElectronHost = Boolean((process.versions as Record<string, string | undefined>).electron) || process.env.ELECTRON_RUN_AS_NODE === '1';
    const cleanEnv: NodeJS.ProcessEnv = {
      NODE_NO_WARNINGS: '1',
      ...(isElectronHost ? { ELECTRON_RUN_AS_NODE: '1' } : {}),
      ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
      ...(process.env.WINDIR ? { WINDIR: process.env.WINDIR } : {}),
      ...(process.env.TEMP ? { TEMP: process.env.TEMP } : {}),
      ...(process.env.TMP ? { TMP: process.env.TMP } : {})
    };
    const inspect = spawnSync(nodeExecutablePath, [runnerPath, 'inspect'], { cwd: stageDir, env: cleanEnv, encoding: 'utf8', timeout: 8_000, windowsHide: true });
    const line = (inspect.stdout || '').split(/\r?\n/).find(l => l.startsWith(RPC_PREFIX));
    const inspected = line ? (JSON.parse(line.slice(RPC_PREFIX.length)) as { ok: boolean; manifests?: Record<string, AdapterPluginManifest> }) : undefined;
    if (!inspected?.ok || !inspected.manifests) { rmSync(stageDir, { recursive: true, force: true }); return []; }
    let disposed = false;
    const disposeStage = () => { if (!disposed) { disposed = true; try { rmSync(stageDir, { recursive: true, force: true }); } catch (e) { void e; } } };
    const callConnector = (pluginId: string, op: 'check' | 'readPage', ctx: RunContext, port: ReadPort, readReq?: ReadRequest): Promise<any> => new Promise(resolveCall => {
      if (disposed) return resolveCall({ ok: false, error: { code: 'cancelled', message: 'L2 proxy disposed' } });
      const payload = JSON.stringify({ pluginId, op, ctx: { runId: ctx.runId, instanceId: ctx.instanceId, sourceInstanceId: ctx.sourceInstanceId, authorizationPartition: ctx.authorizationPartition, accessEpoch: ctx.accessEpoch, generation: ctx.generation, scopeKey: ctx.scopeKey, observedAt: ctx.observedAt }, readReq });
      const child = spawn(nodeExecutablePath, [runnerPath, 'call', payload], { cwd: stageDir, env: cleanEnv, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
      let buf = '', settled = false;
      const finish = (r: any) => { if (!settled) { settled = true; clearTimeout(timer); try { child.kill(); } catch (e) { void e; } resolveCall(r); } };
      const timer = setTimeout(() => finish({ ok: false, error: { code: 'transient', message: 'L2 subprocess timed out' } }), 15_000);
      child.stdout.setEncoding('utf8').on('data', chunk => {
        buf += chunk;
        for (let idx = buf.indexOf('\n'); idx >= 0; idx = buf.indexOf('\n')) {
          const ln = buf.slice(0, idx).trim(); buf = buf.slice(idx + 1);
          if (!ln.startsWith(RPC_PREFIX)) continue;
          const msg = JSON.parse(ln.slice(RPC_PREFIX.length));
          if (msg.kind === 'done') finish(msg.result);
          else if (msg.kind === 'read') void port.read(msg.operationKey, msg.params ?? {}, ctx.signal).then(r => { if (!settled && child.stdin.writable) child.stdin.write(RPC_PREFIX + JSON.stringify({ id: msg.id, result: r }) + '\n'); });
        }
      });
      child.once('close', () => finish({ ok: false, error: { code: 'transient', message: 'L2 subprocess exited early' } }));
    });
    return staged.map(({ spec }) => Object.freeze({
      moduleId: spec.moduleId, pluginId: spec.pluginId, dispose: disposeStage,
      plugin: Object.freeze({
        manifest: inspected.manifests![spec.pluginId]!,
        connector: Object.freeze({ check: (c: RunContext, p: ReadPort) => callConnector(spec.pluginId, 'check', c, p), readPage: (c: RunContext, r: ReadRequest, p: ReadPort) => callConnector(spec.pluginId, 'readPage', c, p, r) }),
        mapper: Object.freeze({
          map(input: MappingInput): MappingOutput {
            if (disposed) return Object.freeze({});
            const r = spawnSync(nodeExecutablePath, [runnerPath, 'map'], { cwd: stageDir, env: cleanEnv, input: JSON.stringify({ pluginId: spec.pluginId, input }), encoding: 'utf8', timeout: 8_000, windowsHide: true });
            const ln = (r.stdout || '').split(/\r?\n/).find(l => l.startsWith(RPC_PREFIX)), parsed = ln ? JSON.parse(ln.slice(RPC_PREFIX.length)) : undefined;
            return parsed?.ok && parsed.value ? parsed.value : Object.freeze({});
          }
        })
      })
    }));
  } catch (err) { try { rmSync(stageDir, { recursive: true, force: true }); } catch (e) { void e; } void err; return []; }
}

export type AssetLifecycleDeps = Readonly<{
  foundation: PersistentAdapterFoundation; businessContext: UnifiedBusinessContextService;
  basePlugins: readonly AdapterPlugin[]; compiledEndpoints: Readonly<Record<string, HttpOperationEndpoint>>;
  liveEndpoints: Record<string, HttpOperationEndpoint>; topologyBySource: Map<string, SourceTopologyInstance>;
  bindingsByInstance: Map<string, readonly BoundSourceInstance[]>; adaptersRootDir: string;
  artifactOutputDir: string; browserProfilesRootDir: string; dataRootDir: string; nodeExecutablePath?: string;
  fsOps: HostFsOps; pathOps: HostPathOps; nowIso: () => string; getDefaultSubject: () => string;
  getActiveGrant: (subject: string) => SubjectGrantInfo | undefined;
  ensureSubjectGranted?: (subject: string) => Readonly<{ ok: true }> | Readonly<{ ok: false; message: string }>;
  getExpiredAuthSources?: () => ReadonlySet<string>;
  getWorkshopExtension: () => DynamicWorkshopBridge | undefined;
  createScopedAbortController: () => Readonly<{ controller: AbortController; release: () => void }>;
  readCachedCookie: (subject: string, host: string) => AuthBCapturedHostCookies | undefined;
  readCandidateProbeCredential?: (subject: string, host: string) => CandidateProbeCredentialEntry | undefined;
  seedCandidateCredentials?: (manifest: TrustedAssetPackageManifest, subject: string) => number;
  invalidateReachability: () => void;
  ensureAutoBackgroundSync: (subject: string, opts?: Readonly<{ runNow?: boolean }>) => void;
  notifyDataChanged: (subject: string) => void;
  checkRollback: (targetDigest: string, history: readonly RollbackHistoryEntry[], knownBadDigests: ReadonlySet<string>, options?: Readonly<{ currentDigest?: string; requiredPackageId?: string }>) => RollbackValidationResult;
}>;

export function createEnterpriseAssetLifecycle(deps: AssetLifecycleDeps) {
  const latestValidationReportByDigest = new Map<string, AdapterValidationReport>();
  const customModulesSourceByDigest = new Map<string, Readonly<Record<string, string>>>();
  const stagedSetupCandidates = new Map<string, StagedSetupCandidate>();
  const stagedPullCandidatesByDigest = new Map<string, StagedPullCandidateRecord>();
  const activeL2Disposers: Array<() => void> = [];
  let installedAdapterPluginName: string | undefined;
  let previewOpCounter = 0;

  function pruneExpiredStagedPullCandidates(): void {
    const nowMs = Date.now();
    for (const [dig, entry] of [...stagedPullCandidatesByDigest.entries()]) {
      if (nowMs - entry.createdAtMs > STAGED_PULL_TTL_MS) {
        stagedPullCandidatesByDigest.delete(dig);
      }
    }
  }

  function stagePullCandidate(record: StagedPullCandidateRecord): void {
    pruneExpiredStagedPullCandidates();
    stagedPullCandidatesByDigest.delete(record.digest);
    stagedPullCandidatesByDigest.set(record.digest, Object.freeze(record));
    while (stagedPullCandidatesByDigest.size > 24) {
      const oldest = stagedPullCandidatesByDigest.keys().next().value;
      if (!oldest) break;
      stagedPullCandidatesByDigest.delete(oldest);
    }
  }

  function readWorknerveSdkRangeFromDir(dirPath: string | undefined): string | undefined {
    if (!dirPath || !deps.fsOps.existsSync(dirPath)) return undefined;
    const pkgPath = deps.pathOps.join(dirPath, 'package.json');
    if (!deps.fsOps.existsSync(pkgPath)) return undefined;
    try {
      const st = deps.fsOps.lstatSync(pkgPath);
      if (st.isSymbolicLink() || !st.isFile() || st.size > 524_288) return undefined;
      const parsed = JSON.parse(deps.fsOps.readFileSync(pkgPath, 'utf8')) as { worknerveSdkRange?: unknown };
      return typeof parsed?.worknerveSdkRange === 'string' && parsed.worknerveSdkRange.trim().length > 0
        ? parsed.worknerveSdkRange.trim()
        : undefined;
    } catch (e) {
      void e;
      return undefined;
    }
  }

  function evaluateAdapterManifestSdkGate(
    manifest: TrustedAssetPackageManifest,
    explicitRange?: string,
    dirPath?: string
  ): AdapterSdkCompatibilityResult {
    const pkgRange =
      (typeof explicitRange === 'string' && explicitRange.trim().length > 0 ? explicitRange.trim() : undefined) ??
      readWorknerveSdkRangeFromDir(dirPath) ??
      (typeof (manifest as unknown as { worknerveSdkRange?: unknown }).worknerveSdkRange === 'string'
        ? ((manifest as unknown as { worknerveSdkRange: string }).worknerveSdkRange.trim() || undefined)
        : undefined);
    if (pkgRange) {
      const pkgCheck = checkAdapterSdkCompatibility(pkgRange);
      if (!pkgCheck.compatible) return pkgCheck;
    }
    if (typeof manifest.sdkVersion === 'string' && manifest.sdkVersion.trim().length > 0) {
      const manifestCheck = checkAdapterSdkCompatibility(manifest.sdkVersion.trim());
      if (!manifestCheck.compatible) return manifestCheck;
      if (!pkgRange) return manifestCheck;
    }
    return checkAdapterSdkCompatibility(pkgRange);
  }

  function persistLeanApprovedAdapterDir(params: Readonly<{
    manifest: TrustedAssetPackageManifest;
    approvedDigest: string;
    approvedBy: string;
    approvedAt: string;
    worknerveSdkRange?: string;
    validationReport?: AdapterValidationReport;
    customModulesSource?: Readonly<Record<string, string>>;
    precompiledMjsByRel?: Readonly<Record<string, string>>;
    compiledModuleDigests?: Readonly<Record<string, string>>;
  }>): Readonly<{ pluginName: string; pluginDir: string }> {
    const slug = slugifyPkgId(params.manifest.packageId);
    const pluginName = `@worknerve-enterprise/${slug}`;
    const pluginDir = resolve(deps.adaptersRootDir, slug);
    mkdirSync(pluginDir, { recursive: true });
    rmSync(join(pluginDir, 'connectors'), { recursive: true, force: true });
    rmSync(join(pluginDir, 'node_modules'), { recursive: true, force: true });

    const compiledDigests: Record<string, string> = { ...(params.compiledModuleDigests ?? {}) };
    const effectiveMjsByRel: Record<string, string> = { ...(params.precompiledMjsByRel ?? {}) };
    for (const mod of params.manifest.customModules ?? []) {
      const relMjs = toPrecompiledRelMjs(mod.entry);
      if (!effectiveMjsByRel[relMjs]) {
        const rawSrc = params.customModulesSource?.[mod.entry];
        if (typeof rawSrc === 'string' && rawSrc.trim().length > 0) {
          const compiled = compileLeanCustomModuleSource(mod, rawSrc);
          effectiveMjsByRel[compiled.relMjs] = compiled.compiledCode;
          compiledDigests[compiled.relMjs] = compiled.compiledSha256;
        }
      }
    }
    const mjsEntries = Object.entries(effectiveMjsByRel);
    if (mjsEntries.length > 0) {
      writeLeanSdkShim(pluginDir);
      for (const [relPath, code] of mjsEntries) {
        const cleanRel = toPrecompiledRelMjs(relPath);
        const dst = resolve(pluginDir, cleanRel);
        if (!dst.startsWith(pluginDir + sep)) throw new Error(`Unsafe connector path: ${relPath}`);
        mkdirSync(dirname(dst), { recursive: true });
        writeFileSync(dst, code, 'utf8');
        if (!compiledDigests[cleanRel]) compiledDigests[cleanRel] = sha256Of(code);
      }
    }

    const exportsMap: Record<string, string> = {
      '.': './index.mjs',
      './index.mjs': './index.mjs',
      './host.js': './host.js',
      './manifest.json': './manifest.json',
      './package.json': './package.json'
    };
    const reportPath = join(pluginDir, 'validation-report.json');
    if (params.validationReport) {
      writeFileSync(reportPath, JSON.stringify(params.validationReport, null, 2) + '\n', 'utf8');
      exportsMap['./validation-report.json'] = './validation-report.json';
    } else if (existsSync(reportPath)) {
      rmSync(reportPath, { force: true });
    }

    writeFileSync(
      join(pluginDir, 'package.json'),
      JSON.stringify(
        {
          name: pluginName,
          version: params.manifest.packageVersion,
          description: `WorkNerve 企业 Adapter 制品（${params.manifest.packageId}）`,
          license: 'Apache-2.0',
          private: true,
          type: 'module',
          main: './index.mjs',
          worknerveSdkRange: params.worknerveSdkRange?.trim() || '^1.0.0',
          files: ['index.mjs', 'host.js', 'cordis.patch.yml', 'profile.yml', 'manifest.json', 'approval.json', 'validation-report.json', 'connectors'],
          exports: exportsMap,
          dsh: { bundle: { patch: './cordis.patch.yml' } }
        },
        null,
        2
      ) + '\n',
      'utf8'
    );
    writeFileSync(
      join(pluginDir, 'cordis.patch.yml'),
      `# Auto-generated WorkNerve Enterprise Adapter bundle patch (${pluginName})\n- insert:\n    - id: worknerve-adapter-${slug}\n      name: ${JSON.stringify(pluginName)}\n`,
      'utf8'
    );
    const connectorKeys = Object.keys(effectiveMjsByRel).sort();
    writeFileSync(
      join(pluginDir, 'profile.yml'),
      [
        `# WorkNerve Enterprise Adapter Lean Profile (${pluginName})`,
        `packageId: ${JSON.stringify(params.manifest.packageId)}`,
        `packageVersion: ${JSON.stringify(params.manifest.packageVersion)}`,
        `pluginName: ${JSON.stringify(pluginName)}`,
        `approvedDigest: ${JSON.stringify(params.approvedDigest)}`,
        `sdkRange: ${JSON.stringify(params.worknerveSdkRange?.trim() || '^1.0.0')}`,
        `connectors:`,
        ...(connectorKeys.length > 0 ? connectorKeys.map(k => `  - ${JSON.stringify(k)}`) : ['  []'])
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
          ...(Object.keys(compiledDigests).length > 0 ? { compiledModuleDigests: compiledDigests } : {})
        },
        null,
        2
      ) + '\n',
      'utf8'
    );
    const verifiedStaticSpecs = (params.manifest.customModules ?? [])
      .map(spec => ({ spec, relPath: toPrecompiledRelMjs(spec.entry) }))
      .filter(item => SAFE_JS_IDENT_RE.test(item.spec.exportName) && existsSync(join(pluginDir, item.relPath)));
    const staticImports = verifiedStaticSpecs
      .map((m, idx) => `import { ${m.spec.exportName} as __customPlugin${idx} } from ${JSON.stringify(`./${m.relPath}`)};`)
      .join('\n');
    const regCalls = verifiedStaticSpecs
      .map(
        (m, idx) =>
          `  if (typeof ctx.worknerveEnterprise?.registerCustomPlugin === 'function') {\n    const __p${idx} = typeof __customPlugin${idx} === 'function' ? __customPlugin${idx}() : __customPlugin${idx};\n    await ctx.worknerveEnterprise.registerCustomPlugin(__p${idx}, { pluginName: name, moduleId: ${JSON.stringify(m.spec.moduleId)}, pluginId: ${JSON.stringify(m.spec.pluginId)}, sha256: ${JSON.stringify(m.spec.sha256)} });\n  }`
      )
      .join('\n');
    writeFileSync(
      join(pluginDir, 'index.mjs'),
      [
        `import { existsSync, readFileSync } from 'node:fs';`,
        `import { dirname, join } from 'node:path';`,
        `import { fileURLToPath } from 'node:url';`,
        ...(staticImports ? [staticImports] : []),
        `export const name = ${JSON.stringify(pluginName)};`,
        `export const inject = ['worknerveEnterprise'];`,
        `export async function apply(ctx) {`,
        `  const root = dirname(fileURLToPath(import.meta.url));`,
        `  const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));`,
        `  const approval = JSON.parse(readFileSync(join(root, 'approval.json'), 'utf8'));`,
        `  const pkgPath = join(root, 'package.json');`,
        `  const pkgJson = existsSync(pkgPath) ? JSON.parse(readFileSync(pkgPath, 'utf8')) : undefined;`,
        `  const worknerveSdkRange = typeof pkgJson?.worknerveSdkRange === 'string' ? pkgJson.worknerveSdkRange : undefined;`,
        `  const reportPath = join(root, 'validation-report.json');`,
        `  const validationReport = existsSync(reportPath) ? JSON.parse(readFileSync(reportPath, 'utf8')) : undefined;`,
        ...(regCalls ? [regCalls] : []),
        `  await ctx.worknerveEnterprise.registerAdapterPlugin({ pluginName: name, pluginDir: root, manifest, approval, ...(worknerveSdkRange ? { worknerveSdkRange } : {}), ...(validationReport ? { validationReport } : {}) });`,
        `}`
      ].join('\n') + '\n',
      'utf8'
    );
    writeFileSync(join(pluginDir, 'host.js'), `export { name, inject, apply } from './index.mjs';\n`, 'utf8');
    return Object.freeze({ pluginName, pluginDir });
  }

  function stageSetupCandidate(candidate: StagedSetupCandidate): void {
    stagedSetupCandidates.delete(candidate.digest);
    stagedSetupCandidates.set(candidate.digest, Object.freeze(candidate));
    while (stagedSetupCandidates.size > 24) {
      const oldest = stagedSetupCandidates.keys().next().value;
      if (!oldest) break;
      stagedSetupCandidates.delete(oldest);
    }
  }
  const getStagedSetupCandidate = (digest: string): StagedSetupCandidate | undefined => stagedSetupCandidates.get(digest);
  const deleteStagedSetupCandidate = (digest: string): boolean => stagedSetupCandidates.delete(digest);

  const sweepBrowserProfilesOnStartup = async (knownSubjects: Iterable<string>) => { await sweepInactiveBrowserProfiles(deps.browserProfilesRootDir, [...knownSubjects]); };
  const purgeSubjectBrowserProfileSync = (subject: string) => { purgeBrowserProfileSafeSync(deps.browserProfilesRootDir, subject); };
  const purgeSubjectBrowserProfileAsync = async (subject: string) => { await purgeBrowserProfileSafe(deps.browserProfilesRootDir, subject); };

  function archiveApprovedManifest(manifest: TrustedAssetPackageManifest, approval: Readonly<{ approvedDigest: string; approvedBy: string; approvedAt: string }>, validationReport?: AdapterValidationReport): void {
    if (validationReport) latestValidationReportByDigest.set(approval.approvedDigest, validationReport);
    deps.foundation.archiveAssetManifest({
      packageId: manifest.packageId, version: manifest.packageVersion, manifestDigest: approval.approvedDigest,
      manifestJson: JSON.stringify(manifest), validationReportJson: validationReport ? JSON.stringify(validationReport) : null, archivedAt: deps.nowIso()
    });
  }

  function loadValidationReportForDigest(digest: string, packageId?: string): AdapterValidationReport | undefined {
    const mem = latestValidationReportByDigest.get(digest);
    if (mem) return mem;
    if (packageId) {
      try {
        const reportPath = deps.pathOps.join(deps.adaptersRootDir, slugifyPkgId(packageId), 'validation-report.json');
        if (deps.fsOps.existsSync(reportPath)) {
          const parsed = JSON.parse(deps.fsOps.readFileSync(reportPath, 'utf8')) as AdapterValidationReport;
          if (parsed?.reportVersion === '1') { latestValidationReportByDigest.set(digest, parsed); return parsed; }
        }
      } catch (e) { void e; }
    }
    return undefined;
  }

  function loadArchivedManifestByDigest(digest: string) {
    const row = deps.foundation.loadArchivedAssetManifest(digest);
    if (!row) return undefined;
    try {
      const manifest = JSON.parse(row.manifestJson) as TrustedAssetPackageManifest;
      const hist = deps.foundation.listAssetHistory().find(h => h.digest === row.manifestDigest);
      const report = row.validationReportJson ? (JSON.parse(row.validationReportJson) as AdapterValidationReport) : loadValidationReportForDigest(digest, row.packageId);
      if (report) latestValidationReportByDigest.set(row.manifestDigest, report);
      return Object.freeze({ manifest, approval: Object.freeze({ approvedDigest: row.manifestDigest, approvedBy: hist?.approvedBy ?? 'owner:archived', approvedAt: hist?.approvedAt ?? row.archivedAt }), ...(report ? { validationReport: report } : {}) });
    } catch (e) { void e; return undefined; }
  }

  const hasArchivedManifest = (digest: string): boolean => Boolean(deps.foundation.loadArchivedAssetManifest(digest));

  function rebindInstalledPackages(): void {
    deps.bindingsByInstance.clear();
    deps.topologyBySource.clear();
    deps.invalidateReachability();
    for (const pkg of deps.foundation.listInstalledPackages()) {
      if (!hasArchivedManifest(pkg.digest)) {
        archiveApprovedManifest(pkg.manifest, { approvedDigest: pkg.digest, approvedBy: pkg.approvedBy, approvedAt: pkg.approvedAt });
      }
      const customModulePluginIds = new Set((pkg.manifest.customModules ?? []).map(m => m.pluginId));
      const declaredVersionsFor = (pluginId: string): readonly string[] => {
        const versions = new Set<string>();
        for (const p of pkg.manifest.plugins) if (p.pluginId === pluginId && p.pluginVersion) versions.add(p.pluginVersion);
        for (const t of pkg.manifest.topology) if (t.pluginId === pluginId && t.pluginVersion) versions.add(t.pluginVersion);
        return versions.size > 0 ? [...versions] : ['1.0.0'];
      };
      if (pkg.manifest.customModules?.length && !deps.getWorkshopExtension()?.l2HotLoader) {
        const missingCustom = pkg.manifest.customModules.some(m =>
          declaredVersionsFor(m.pluginId).some(ver => !deps.foundation.pluginRegistry.resolve(m.pluginId, ver))
        );
        if (missingCustom) {
          for (const h of loadApprovedPrecompiledMjsPlugins(pkg.manifest, pkg.digest, deps.adaptersRootDir, deps.nodeExecutablePath)) {
            activeL2Disposers.push(h.dispose);
            if (!deps.foundation.pluginRegistry.resolve(h.plugin.manifest.pluginId, h.plugin.manifest.pluginVersion)) deps.foundation.pluginRegistry.register(h.plugin);
          }
        }
      }
      for (const inst of pkg.manifest.topology) {
        deps.topologyBySource.set(inst.sourceInstanceId, inst);
        for (const [opKey, ep] of Object.entries(deriveEndpointsForTopologyInstance(inst))) {
          if (!deps.compiledEndpoints[opKey]) deps.liveEndpoints[opKey] = ep;
        }
        let plugin = deps.foundation.pluginRegistry.resolve(inst.pluginId, inst.pluginVersion);
        if (!plugin && !customModulePluginIds.has(inst.pluginId) && (inst.pluginId.startsWith('enterprise.') || inst.pluginId === 'custom.rest-portal')) {
          const dynamicPortal = createJsonPortalPlugin({ pluginId: inst.pluginId, pluginVersion: inst.pluginVersion, ...(inst.targetPlatformVersion ? { serverVersion: inst.targetPlatformVersion } : {}) });
          deps.foundation.pluginRegistry.register(dynamicPortal);
          plugin = deps.foundation.pluginRegistry.resolve(inst.pluginId, inst.pluginVersion);
        }
        if (!plugin) continue;
        const allowedOps = new Set(inst.allowedOperations);
        const boundList: BoundSourceInstance[] = [];
        for (const cap of plugin.manifest.capabilities) {
          if (!cap.operationKeys.some(op => allowedOps.has(op))) continue;
          const bound = deps.foundation.bindTopologyInstance(inst, cap.key);
          if (bound.ok) boundList.push(bound.value);
        }
        if (boundList.length > 0) deps.bindingsByInstance.set(inst.sourceInstanceId, Object.freeze(boundList));
      }
    }
  }

  async function rebindInstalledPackagesAsync(extraBaseDir?: string): Promise<Readonly<{ warnings: readonly string[] }>> {
    const warnings: string[] = [];
    const ext = deps.getWorkshopExtension();
    if (ext?.l2HotLoader) {
      for (const pkg of deps.foundation.listInstalledPackages()) {
        if (!pkg.manifest.customModules?.length) continue;
        try {
          const handles = await ext.l2HotLoader.hotRegisterL2CustomModules(pkg.manifest, deps.foundation.pluginRegistry, {
            customModulesSource: customModulesSourceByDigest.get(pkg.digest),
            ...(extraBaseDir ? { baseDir: extraBaseDir } : {}), adaptersRootDir: deps.adaptersRootDir,
            ...(deps.nodeExecutablePath ? { nodeExecutablePath: deps.nodeExecutablePath } : {})
          });
          for (const h of handles) activeL2Disposers.push(h.dispose);
        } catch (err) {
          const detail = err instanceof Error ? err.message : String(err);
          const warning = `hotRegisterL2CustomModules failed for ${pkg.manifest.packageId}@${pkg.manifest.packageVersion}: ${detail}`;
          warnings.push(warning);
          console.warn(`[worknerve-asset-lifecycle] ${warning}`);
        }
      }
    }
    rebindInstalledPackages();
    return Object.freeze({ warnings: Object.freeze(warnings) });
  }

  function collectRollbackContext() {
    const activePkg = deps.foundation.assets.getEnterprisePackage(), historyRows = deps.foundation.listAssetHistory();
    const archivedSet = new Set(deps.foundation.listArchivedAssetManifests().map(a => a.manifestDigest)), knownBad = new Set<string>();
    const history: RollbackHistoryEntry[] = historyRows.map(r => { if (r.knownBad) knownBad.add(r.digest); return Object.freeze({ packageId: r.packageId, packageVersion: r.packageVersion, digest: r.digest, approvedBy: r.approvedBy, approvedAt: r.approvedAt, revoked: r.revoked, brokenInterpretation: r.knownBad }); });
    const latestCandidate = () => { for (let i = historyRows.length - 1; i >= 0; i -= 1) { const r = historyRows[i]; if (r && r.scope === 'enterprise' && !r.knownBad && !r.revoked && archivedSet.has(r.digest) && (!activePkg || r.digest !== activePkg.digest)) return r.digest; } return undefined; };
    const opts = activePkg ? { currentDigest: activePkg.digest, requiredPackageId: activePkg.manifest.packageId } : undefined;
    return { activePkg, historyRows, archivedSet, knownBad, history, latestCandidate, opts };
  }

  function hasValidRollbackTarget(): boolean {
    const { historyRows, archivedSet, knownBad, history, activePkg, opts } = collectRollbackContext();
    return historyRows.some(r => r.scope === 'enterprise' && !r.knownBad && !r.revoked && archivedSet.has(r.digest) && (!activePkg || r.digest !== activePkg.digest) && deps.checkRollback(r.digest, history, knownBad, opts).allowed);
  }

  async function performSafeRollback(options?: Readonly<{ targetDigest?: string; markCurrentBad?: boolean; subject?: string }>) {
    const subject = options?.subject ?? deps.getDefaultSubject(), ctx = collectRollbackContext();
    const chosenDigest = options?.targetDigest?.trim() || ctx.latestCandidate();
    if (!chosenDigest) return Object.freeze({ ok: false as const, reason: 'No previous approved enterprise package available for rollback' });
    const verdict = deps.checkRollback(chosenDigest, ctx.history, ctx.knownBad, ctx.opts);
    if (!verdict.allowed) return Object.freeze({ ok: false as const, reason: verdict.reason ?? 'Rollback target rejected by safety check' });
    const archived = loadArchivedManifestByDigest(chosenDigest);
    if (!archived) return Object.freeze({ ok: false as const, reason: `Archived manifest for digest ${chosenDigest} not found` });
    if ((await computeManifestDigest(archived.manifest)) !== chosenDigest) return Object.freeze({ ok: false as const, reason: 'Archived manifest integrity check failed' });
    let markedKnownBadDigest: string | undefined;
    if (options?.markCurrentBad === true && ctx.activePkg && ctx.activePkg.digest !== chosenDigest) {
      deps.foundation.markDigestKnownBad(ctx.activePkg.digest, { revoked: true });
      markedKnownBadDigest = ctx.activePkg.digest;
    }
    const restored = await deps.foundation.installAssetPackage(archived.manifest, { approvedDigest: chosenDigest, approvedBy: archived.approval.approvedBy, approvedAt: archived.approval.approvedAt });
    if (!restored.ok) return Object.freeze({ ok: false as const, reason: restored.error.message ?? restored.error.code });
    // T1-08: Restore/sync the active package directory on disk so disk manifest/approval
    // never split-brains from the rolled-back SQLite manifest digest.
    const rollbackWarnings: string[] = [];
    try {
      const archivedSources = customModulesSourceByDigest.get(chosenDigest);
      const ext = deps.getWorkshopExtension();
      const hasAllArchivedRawSources =
        !(archived.manifest.customModules?.length) ||
        archived.manifest.customModules.every(m => typeof archivedSources?.[m.entry] === 'string');
      if (ext?.packager && hasAllArchivedRawSources) {
        const pkgOut = ext.packager.packageEnterpriseAdapterPlugin({
          manifest: archived.manifest,
          approvedDigest: chosenDigest,
          approvedBy: archived.approval.approvedBy,
          approvedAt: archived.approval.approvedAt,
          adaptersRootDir: deps.adaptersRootDir,
          registerInProfile: false,
          ...(archivedSources ? { customModulesSource: archivedSources } : {}),
          ...(archived.validationReport ? { validationReport: archived.validationReport } : {})
        });
        installedAdapterPluginName = pkgOut.pluginName;
      } else {
        const pkgOut = persistLeanApprovedAdapterDir({
          manifest: archived.manifest,
          approvedDigest: chosenDigest,
          approvedBy: archived.approval.approvedBy,
          approvedAt: archived.approval.approvedAt,
          ...(archivedSources ? { customModulesSource: archivedSources } : {}),
          ...(archived.validationReport ? { validationReport: archived.validationReport } : {})
        });
        installedAdapterPluginName = pkgOut.pluginName;
      }
    } catch (err) {
      rollbackWarnings.push(`Disk rollback sync warning: ${err instanceof Error ? err.message : String(err)}`);
    }
    const rebindResult = await rebindInstalledPackagesAsync();
    const allWarnings = [...rollbackWarnings, ...rebindResult.warnings];
    deps.notifyDataChanged(subject);
    return Object.freeze({ ok: true as const, restoredPackageVersion: archived.manifest.packageVersion, restoredDigest: chosenDigest, diskSynced: rollbackWarnings.length === 0, ...(markedKnownBadDigest ? { markedKnownBadDigest } : {}), ...(allWarnings.length > 0 ? { warnings: Object.freeze(allWarnings) } : {}) });
  }

  async function approveAndPackageAdapter(params: Readonly<{
    manifest: TrustedAssetPackageManifest; approvedDigest: string; approvedBy: string; manifestDir?: string;
    customModulesSource?: Readonly<Record<string, string>>; validationReport?: AdapterValidationReport;
    packageAsPlugin?: boolean; registerInProfile?: boolean; subject?: string;
    activeWorkshopWorkspaceCwd?: string; overwriteBoundWorkspace?: boolean; worknerveSdkRange?: string;
    precompiledMjsByRel?: Readonly<Record<string, string>>;
    compiledModuleDigests?: Readonly<Record<string, string>>;
  }>) {
    const subject = params.subject ?? deps.getDefaultSubject();
    const approvedAt = deps.nowIso();
    if (!isValidSha256Digest(params.approvedDigest)) return { ok: false as const, error: { code: 'forbidden', message: 'Valid SHA-256 approvedDigest is required' } };
    if (!params.approvedBy || FORBIDDEN_APPROVER_RE.test(params.approvedBy)) return { ok: false as const, error: { code: 'forbidden', message: 'External human approvedBy is required' } };
    const sdkGate = evaluateAdapterManifestSdkGate(params.manifest, params.worknerveSdkRange, params.manifestDir);
    if (!sdkGate.compatible) {
      return {
        ok: false as const,
        error: {
          code: 'incompatible-sdk',
          message: sdkGate.reason ?? `Adapter 需要更高版本的 @worknerve/dsh-plugin SDK (要求 ${sdkGate.requiredRange}，当前 ${sdkGate.hostVersion})，请先升级主插件`
        }
      };
    }

    const installOutcome = await deps.businessContext.installWithRollback(
      params.manifest, { approvedDigest: params.approvedDigest, approvedBy: params.approvedBy, approvedAt },
      params.validationReport && !params.validationReport.passed ? async () => ({ ok: false as const, reason: 'Independent adapter validation report did not pass' }) : undefined
    );
    if (!installOutcome.ok) {
      await rebindInstalledPackagesAsync();
      deps.notifyDataChanged(subject);
      return { ok: false as const, rolledBack: installOutcome.rolledBack, ...(installOutcome.restoredPackageVersion ? { restoredPackageVersion: installOutcome.restoredPackageVersion } : {}), ...(installOutcome.markedKnownBadDigest ? { markedKnownBadDigest: installOutcome.markedKnownBadDigest } : {}), error: { code: 'validation-failed', message: installOutcome.reason } };
    }
    if (params.customModulesSource && Object.keys(params.customModulesSource).length > 0) {
      customModulesSourceByDigest.set(installOutcome.digest, params.customModulesSource);
    }
    archiveApprovedManifest(params.manifest, { approvedDigest: installOutcome.digest, approvedBy: params.approvedBy, approvedAt }, params.validationReport);
    const warnings: string[] = [];
    let packaged: Readonly<{ pluginName: string; pluginDir: string; [k: string]: unknown }> | undefined;
    const ext = deps.getWorkshopExtension();
    const hasAllRawCustomSources =
      !(params.manifest.customModules?.length) ||
      params.manifest.customModules.every(m => typeof params.customModulesSource?.[m.entry] === 'string');
    if (params.packageAsPlugin !== false && ext?.packager && hasAllRawCustomSources) {
      try {
        packaged = ext.packager.packageEnterpriseAdapterPlugin({
          manifest: params.manifest, approvedDigest: installOutcome.digest, approvedBy: params.approvedBy,
          approvedAt, adaptersRootDir: deps.adaptersRootDir, registerInProfile: params.registerInProfile !== false,
          ...(params.worknerveSdkRange ? { worknerveSdkRange: params.worknerveSdkRange } : {}),
          ...(params.customModulesSource ? { customModulesSource: params.customModulesSource } : {}),
          ...(params.validationReport ? { validationReport: params.validationReport } : {})
        });
        installedAdapterPluginName = packaged.pluginName;
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err);
        const warning = `packageEnterpriseAdapterPlugin failed for ${params.manifest.packageId}@${params.manifest.packageVersion}: ${detail}`;
        warnings.push(warning);
        console.warn(`[worknerve-asset-lifecycle] ${warning}`);
      }
    } else if (params.packageAsPlugin !== false) {
      try {
        packaged = persistLeanApprovedAdapterDir({
          manifest: params.manifest,
          approvedDigest: installOutcome.digest,
          approvedBy: params.approvedBy,
          approvedAt,
          ...(params.worknerveSdkRange ? { worknerveSdkRange: params.worknerveSdkRange } : {}),
          ...(params.validationReport ? { validationReport: params.validationReport } : {}),
          ...(params.customModulesSource ? { customModulesSource: params.customModulesSource } : {}),
          ...(params.precompiledMjsByRel ? { precompiledMjsByRel: params.precompiledMjsByRel } : {}),
          ...(params.compiledModuleDigests ? { compiledModuleDigests: params.compiledModuleDigests } : {})
        });
        installedAdapterPluginName = packaged.pluginName;
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err);
        warnings.push(`persistLeanApprovedAdapterDir failed: ${detail}`);
      }
    }
    if (ext?.workspaceScope) {
      const targetWorkspaceCwds: string[] = [];
      const explicitCwd = params.activeWorkshopWorkspaceCwd?.trim();
      const defaultWorkshopDir = deps.pathOps.join(deps.dataRootDir, 'adapter-workshop');
      if (
        explicitCwd &&
        (deps.foundation.isTrustedWorkshopWorkspace(explicitCwd) ||
          normalizeWorkshopWorkspacePath(explicitCwd) === normalizeWorkshopWorkspacePath(defaultWorkshopDir))
      ) {
        targetWorkspaceCwds.push(explicitCwd);
      } else {
        const boundRepos = deps.foundation
          .listWorkshopWorkspaces()
          .filter(w => w.mode === 'bound-repo' && deps.fsOps.existsSync(w.workspacePath));
        if (boundRepos.length > 0) {
          const matchingPkg = boundRepos.filter(w => {
            try {
              const mp = deps.pathOps.join(w.workspacePath, 'manifest.json');
              if (!deps.fsOps.existsSync(mp)) return false;
              const parsed = JSON.parse(deps.fsOps.readFileSync(mp, 'utf8')) as { packageId?: unknown };
              return parsed?.packageId === params.manifest.packageId;
            } catch (e) {
              void e;
              return false;
            }
          });
          const chosen = matchingPkg.length > 0 ? matchingPkg : [boundRepos[boundRepos.length - 1]!];
          for (const item of chosen) targetWorkspaceCwds.push(item.workspacePath);
        }
      }

      const resolvedSource = params.customModulesSource ?? customModulesSourceByDigest.get(installOutcome.digest);
      const normManifestDir = params.manifestDir ? normalizeWorkshopWorkspacePath(params.manifestDir) : undefined;
      for (const wsCwd of targetWorkspaceCwds) {
        try {
          // T1-06: Protect user edits in a bound Git workspace repo from being
          // silently overwritten by a stale manifest from workshop-artifacts/.
          const normWsCwd = normalizeWorkshopWorkspacePath(wsCwd);
          const wsManifestPath = deps.pathOps.join(wsCwd, 'manifest.json');
          if (
            params.overwriteBoundWorkspace !== true &&
            normManifestDir &&
            normManifestDir !== normWsCwd &&
            deps.fsOps.existsSync(wsManifestPath)
          ) {
            let existingWsDigest: string | undefined;
            try {
              const existingWsManifest = JSON.parse(deps.fsOps.readFileSync(wsManifestPath, 'utf8'));
              existingWsDigest = await computeManifestDigest(existingWsManifest);
            } catch {
              existingWsDigest = 'unreadable-user-edit';
            }
            if (existingWsDigest !== installOutcome.digest) {
              warnings.push(
                `Preserved bound workspace ${wsCwd} as single source of truth (skipped overwriting user edits from ${params.manifestDir})`
              );
              continue;
            }
          }
          ext.workspaceScope.syncAdapterSourcesToWorkspace(wsCwd, params.manifest, resolvedSource);
        } catch (err) {
          const detail = err instanceof Error ? err.message : String(err);
          const warning = `syncAdapterSourcesToWorkspace failed for ${wsCwd}: ${detail}`;
          warnings.push(warning);
          console.warn(`[worknerve-asset-lifecycle] ${warning}`);
        }
      }
    }
    const rebindResult = await rebindInstalledPackagesAsync(params.manifestDir);
    warnings.push(...rebindResult.warnings);
    deps.seedCandidateCredentials?.(params.manifest, subject);
    deps.ensureAutoBackgroundSync(subject, { runNow: false });
    deps.notifyDataChanged(subject);
    const frozenWarnings = Object.freeze(warnings);
    return {
      ok: true as const,
      data: Object.freeze({
        packageId: installOutcome.packageId, packageVersion: installOutcome.packageVersion, digest: installOutcome.digest,
        approvedBy: params.approvedBy, approvedAt, pendingQuarantines: installOutcome.pendingQuarantines,
        clearedQuarantines: installOutcome.clearedQuarantines, boundInstanceCount: deps.bindingsByInstance.size,
        ...(frozenWarnings.length > 0 ? { warnings: frozenWarnings } : {})
      }),
      ...(packaged ? { packaged } : {}),
      ...(frozenWarnings.length > 0 ? { warnings: frozenWarnings } : {})
    };
  }

  async function previewCandidateManifest(
    manifestPath: string, subject = deps.getDefaultSubject(),
    options?: Readonly<{ customPlugins?: readonly AdapterPlugin[]; customModulesSource?: Readonly<Record<string, string>>; boundWorkspaceCwd?: string }>
  ) {
    // T1-06: Treat bound workspace Git repo as single source of truth during Dry-Run.
    const boundRepoDirs = [
      ...(options?.boundWorkspaceCwd ? [options.boundWorkspaceCwd] : []),
      ...deps.foundation
        .listWorkshopWorkspaces()
        .filter(w => w.mode === 'bound-repo' && deps.fsOps.existsSync(w.workspacePath))
        .map(w => w.workspacePath)
    ];
    const effectiveManifestPath = resolveBoundWorkspaceManifestPath(
      manifestPath,
      boundRepoDirs,
      deps.artifactOutputDir,
      deps.fsOps,
      deps.pathOps
    );
    if (!effectiveManifestPath || !deps.fsOps.existsSync(effectiveManifestPath)) return { ok: false as const, error: { code: 'invalid-data', message: `Manifest file not found: ${effectiveManifestPath}` } };
    let manifest: TrustedAssetPackageManifest;
    try { manifest = JSON.parse(deps.fsOps.readFileSync(effectiveManifestPath, 'utf8')) as TrustedAssetPackageManifest; } catch (e) {
      void e;
      return { ok: false as const, error: { code: 'invalid-data', message: 'Manifest file is not valid JSON' } };
    }
    const secretHit = findForbiddenSecretPath(manifest);
    if (secretHit) return { ok: false as const, error: { code: 'invalid-data', message: `Forbidden secret in candidate manifest at ${secretHit}` } };
    const valid = validateAssetPackageManifest(manifest);
    if (!valid.ok) return { ok: false as const, error: { code: 'invalid-data', message: valid.path ? `${valid.reason} at ${valid.path}` : valid.reason } };
    const digest = await computeManifestDigest(manifest);

    const ephemeralEndpoints: Record<string, HttpOperationEndpoint> = { ...deps.liveEndpoints };
    const ephemeralPlugins = new Map<string, AdapterPlugin>();
    for (const p of deps.basePlugins) ephemeralPlugins.set(`${p.manifest.pluginId}@${p.manifest.pluginVersion}`, p);
    for (const cp of options?.customPlugins ?? []) ephemeralPlugins.set(`${cp.manifest.pluginId}@${cp.manifest.pluginVersion}`, cp);

    const tempL2Disposers: Array<() => void> = [];
    const ext = deps.getWorkshopExtension();
    if (!options?.customPlugins?.length && manifest.customModules?.length && ext?.l2HotLoader) {
      try {
        const loaded = await ext.l2HotLoader.compileAndLoadL2CustomModules(manifest, {
          customModulesSource: options?.customModulesSource ?? customModulesSourceByDigest.get(digest),
          baseDir: deps.pathOps.dirname(effectiveManifestPath), adaptersRootDir: deps.adaptersRootDir,
          ...(deps.nodeExecutablePath ? { nodeExecutablePath: deps.nodeExecutablePath } : {})
        });
        for (const item of loaded) {
          tempL2Disposers.push(item.dispose);
          ephemeralPlugins.set(`${item.plugin.manifest.pluginId}@${item.plugin.manifest.pluginVersion}`, item.plugin);
        }
      } catch (e) { void e; }
    }

    const normalizeHost = (raw: string): string => raw.trim().toLowerCase();
    const nowMs = (): number => {
      const parsed = Date.parse(deps.nowIso());
      return Number.isFinite(parsed) ? parsed : Date.now();
    };
    const isIsoExpired = (expiresAt: string | undefined): boolean => {
      if (!expiresAt) return false;
      const expMs = Date.parse(expiresAt);
      return Number.isFinite(expMs) && expMs <= nowMs();
    };

    const resolveTargetHostForInst = (inst: SourceTopologyInstance): string | undefined => {
      const targetBase = deriveBaseUrlFromTopology(inst);
      if (!targetBase) return undefined;
      let targetHost: string;
      try {
        targetHost = normalizeHost(new URL(targetBase).host);
      } catch {
        return undefined;
      }
      if (!targetHost) return undefined;
      const allowedLower = new Set(inst.allowedHosts.map(h => h.toLowerCase()));
      return allowedLower.has(targetHost) ? targetHost : undefined;
    };

    const findStageACredentialForInst = (inst: SourceTopologyInstance): CandidateProbeCredentialEntry | undefined => {
      if (!deps.readCandidateProbeCredential) return undefined;
      const targetHost = resolveTargetHostForInst(inst);
      if (!targetHost) return undefined;
      const hit = deps.readCandidateProbeCredential(subject, targetHost);
      return hit && !isIsoExpired(hit.expiresAt) ? hit : undefined;
    };

    const extraPreviewHeadersBySource: Record<string, Readonly<Record<string, string>>> = {};
    const customPluginIds = new Set((manifest.customModules ?? []).map(m => m.pluginId));
    for (const inst of manifest.topology) {
      const stageACred = findStageACredentialForInst(inst);
      const hasExplicitTokenHeader = typeof inst.scopeConfig?.tokenHeader === 'string' && inst.scopeConfig.tokenHeader.trim().length > 0;
      const inferredTokenHeader: HttpOperationEndpoint['tokenHeader'] | undefined =
        !hasExplicitTokenHeader && stageACred
          ? stageACred.authMode === 'basic' || stageACred.authMode === 'username-password'
            ? 'basic'
            : stageACred.authMode === 'bearer'
              ? 'bearer'
              : stageACred.authMode === 'token' && stageACred.platformHint === 'gitlab'
                ? 'private-token'
                : undefined
          : undefined;

      if (stageACred) {
        const extraHeaders: Record<string, string> = {};
        if (stageACred.authMode === 'custom-header') {
          const hName = stageACred.fields?.headerName?.trim();
          const hVal = stageACred.fields?.headerValue?.trim();
          if (hName && hVal && /^[A-Za-z0-9-]+$/.test(hName)) {
            extraHeaders[hName] = hVal;
          } else {
            const colon = stageACred.secretValue.indexOf(':');
            if (colon > 0) {
              const k = stageACred.secretValue.slice(0, colon).trim();
              const v = stageACred.secretValue.slice(colon + 1).trim();
              if (/^[A-Za-z0-9-]+$/.test(k) && v) extraHeaders[k] = v;
            }
          }
        }
        if (stageACred.fields) {
          for (const [fKey, fVal] of Object.entries(stageACred.fields)) {
            if (/^x-[A-Za-z0-9-]+$/i.test(fKey.trim()) && fVal.trim().length > 0) {
              extraHeaders[fKey.trim()] = fVal.trim();
            }
          }
        }
        if (Object.keys(extraHeaders).length > 0) {
          extraPreviewHeadersBySource[inst.sourceInstanceId] = Object.freeze(extraHeaders);
        }
      }

      for (const [k, v] of Object.entries(deriveEndpointsForTopologyInstance(inst))) {
        if (!ephemeralEndpoints[k]) {
          ephemeralEndpoints[k] = inferredTokenHeader ? Object.freeze({ ...v, tokenHeader: inferredTokenHeader }) : v;
        }
      }
      const pKey = `${inst.pluginId}@${inst.pluginVersion}`;
      if (!ephemeralPlugins.has(pKey) && !customPluginIds.has(inst.pluginId) && (inst.pluginId.startsWith('enterprise.') || inst.pluginId === 'custom.rest-portal')) {
        ephemeralPlugins.set(pKey, createJsonPortalPlugin({ pluginId: inst.pluginId, pluginVersion: inst.pluginVersion, ...(inst.targetPlatformVersion ? { serverVersion: inst.targetPlatformVersion } : {}) }));
      }
    }

    const transport = createCompositeEnterpriseTransport(ephemeralEndpoints, {
      ...(Object.keys(extraPreviewHeadersBySource).length > 0 ? { extraHeadersBySource: extraPreviewHeadersBySource } : {})
    });
    const grant = deps.getActiveGrant(subject);
    const { controller: ac, release } = deps.createScopedAbortController();
    const sourcePreviews: Array<Readonly<Record<string, unknown>>> = [];
    const discoveredDemandIds = new Set<string>();
    try {
      for (const inst of manifest.topology) {
        const plugin = ephemeralPlugins.get(`${inst.pluginId}@${inst.pluginVersion}`) ?? deps.foundation.pluginRegistry.resolve(inst.pluginId, inst.pluginVersion);
        if (!plugin) {
          sourcePreviews.push(Object.freeze({ sourceInstanceId: inst.sourceInstanceId, ok: false, error: `Plugin ${inst.pluginId}@${inst.pluginVersion} not found` }));
          continue;
        }
        const allowedOps = new Set(inst.allowedOperations);
        const allowedHosts = new Set(inst.allowedHosts.map(h => h.toLowerCase()));
        const targetHost = resolveTargetHostForInst(inst);
        const resolvePreviewCred = ():
          | Readonly<{ source: 'stage-b'; cred: StoredPersonalCredential }>
          | Readonly<{ source: 'stage-a'; cred: StoredPersonalCredential }>
          | undefined => {
          if (inst.authMode === 'public') return undefined;
          // 1. Prefer already-installed Stage-B foundation credentials when present
          if (grant) {
            const h = deps.foundation.broker.resolve(subject, inst.sourceInstanceId, inst.authMode);
            if (h.ok && h.value.mode !== 'public') {
              const mat = deps.foundation.broker.consumeForTrustedTransport(h.value.handleId);
              if (mat) return { source: 'stage-b', cred: mat };
            }
          }
          if (!targetHost) return undefined;
          // 2. Fall back to Stage-A in-memory candidateProbeCredentials solely for targetHost
          const cand = findStageACredentialForInst(inst);
          if (cand && cand.secretValue.trim().length > 0) {
            if (cand.authMode === 'browser-session') {
              return {
                source: 'stage-a',
                cred: {
                  mode: 'browser-session',
                  cookieHeader: cand.secretValue,
                  expiresAt: cand.expiresAt ?? new Date(nowMs() + 8 * 3600 * 1000).toISOString()
                }
              };
            }
            if (cand.authMode !== 'custom-header') {
              return { source: 'stage-a', cred: { mode: 'token', secret: cand.secretValue } };
            }
          }
          // 3. Fall back to local Auth-B cookie cache solely for targetHost
          if (inst.authMode === 'browser-session') {
            const mem = deps.readCachedCookie(subject, targetHost);
            if (mem && mem.cookieHeader.trim().length > 0 && !isIsoExpired(mem.expiresAt)) {
              return {
                source: 'stage-a',
                cred: { mode: 'browser-session', cookieHeader: mem.cookieHeader, expiresAt: mem.expiresAt }
              };
            }
          }
          return undefined;
        };
        const previewPort: ReadPort = {
          async read(operationKey, params, signal) {
            if (!allowedOps.has(operationKey)) return { ok: false, error: { code: 'forbidden', message: `Operation ${operationKey} not allowed` } };
            const resolved = resolvePreviewCred();
            const cred = resolved?.cred;
            const hasStageAExtraHeaders = Boolean(extraPreviewHeadersBySource[inst.sourceInstanceId]);
            const hasCustomHeader = Boolean(!cred && hasStageAExtraHeaders);
            if (inst.authMode !== 'public' && !cred && !hasCustomHeader) {
              return { ok: false, error: { code: 'unauthenticated', message: `No local ${inst.authMode} credential bound for preview` } };
            }
            const usesStageASecret = resolved?.source === 'stage-a' || hasStageAExtraHeaders;
            if (usesStageASecret && !targetHost) {
              return { ok: false, error: { code: 'forbidden', message: 'Target host is not in allowedHosts' } };
            }
            const effectiveAllowedHosts = usesStageASecret && targetHost ? [targetHost] : [...allowedHosts];
            const effectiveMode = hasCustomHeader ? 'public' : (cred ? cred.mode : inst.authMode);
            return transport(
              {
                sourceInstanceId: inst.sourceInstanceId,
                operationKey,
                params,
                allowedHosts: effectiveAllowedHosts,
                credential: { mode: effectiveMode },
                signal
              },
              hasCustomHeader ? undefined : cred
            );
          }
        };
        const runCtx: RunContext = {
          runId: `preview-${++previewOpCounter}-${inst.sourceInstanceId}`, instanceId: inst.instanceId, sourceInstanceId: inst.sourceInstanceId,
          authorizationPartition: subject, accessEpoch: grant?.accessEpoch ?? 'preview', generation: grant?.generation ?? 'preview',
          scopeKey: inst.sourceInstanceId, observedAt: deps.nowIso(), signal: ac.signal
        };
        const chk = await plugin.connector.check(runCtx, previewPort);
        const samples: Record<string, unknown[]> = {};
        const warnings: string[] = [];
        if (chk.ok) {
          for (const cap of plugin.manifest.capabilities) {
            if (!cap.operationKeys.some(op => allowedOps.has(op))) continue;
            const units = expandSyncUnits(inst, cap.key, {
              nowIso: deps.nowIso,
              ...(discoveredDemandIds.size > 0 ? { activeDemandIds: [...discoveredDemandIds] } : {})
            });
            if (!units.length) continue;
            const maxPreviewUnits = Math.min(units.length, 3);
            let totalObservationsForCap = 0;
            let lastCapError: Readonly<{ code: string; message?: string }> | undefined;
            for (let uIdx = 0; uIdx < maxPreviewUnits; uIdx += 1) {
              const unit = units[uIdx]!;
              const pageRes = await plugin.connector.readPage(runCtx, { capabilityKey: cap.key, mode: 'baseline', query: unit.query }, previewPort);
              if (pageRes.ok) {
                lastCapError = undefined;
                totalObservationsForCap += pageRes.value.observations.length;
                const mapped = plugin.mapper.map({ observations: pageRes.value.observations, observedAt: runCtx.observedAt, sourceInstanceId: inst.sourceInstanceId, ruleSetRef: `${manifest.packageId}@${manifest.packageVersion}`, semanticVersionRef: manifest.packageVersion });
                if (mapped.requirements?.length) {
                  for (const r of mapped.requirements) if (r.displayId) discoveredDemandIds.add(r.displayId);
                  samples.requirements = mapped.requirements.slice(0, 3).map(r => ({ displayId: r.displayId, title: r.title, state: r.state }));
                }
                if (mapped.tasks?.length) {
                  for (const t of mapped.tasks) {
                    if (t.displayId) discoveredDemandIds.add(t.displayId);
                    if (t.requirementRef) discoveredDemandIds.add(t.requirementRef);
                  }
                  samples.tasks = mapped.tasks.slice(0, 3).map(t => ({ displayId: t.displayId, title: t.title, requirementRef: t.requirementRef ?? null, state: t.state }));
                }
                if (mapped.codeActivities?.length) samples.codeActivities = mapped.codeActivities.slice(0, 3).map(c => ({ kind: c.kind, branch: c.branch, title: c.title ?? c.message }));
                if (mapped.deliveryRecords?.length) samples.deliveryRecords = mapped.deliveryRecords.slice(0, 3).map(d => ({ jobName: d.jobName, status: d.status, branch: d.branch }));
                if (mapped.documents?.length) samples.documents = mapped.documents.slice(0, 3).map(d => ({ id: d.entityId, title: d.title, spaceKey: d.spaceKey ?? null }));
                if (mapped.discussions?.length) samples.discussions = mapped.discussions.slice(0, 3).map(d => ({ id: d.entityId, title: d.title, author: d.author ?? null }));
                if (mapped.calendars?.length) samples.calendars = mapped.calendars.slice(0, 2).map(c => ({ role: c.calendarRole, daysCount: c.days.length }));
                if (pageRes.value.observations.length > 0) break;
              } else {
                lastCapError = pageRes.error;
              }
            }
            if (lastCapError && totalObservationsForCap === 0) {
              warnings.push(`${cap.key}: ${lastCapError.code} (${lastCapError.message ?? ''})`);
            } else if (totalObservationsForCap === 0) {
              warnings.push(`${cap.key}: 0 observations returned`);
            }
          }
        }
        sourcePreviews.push(Object.freeze({
          sourceInstanceId: inst.sourceInstanceId, pluginId: inst.pluginId, checkOk: chk.ok,
          ...(chk.ok ? { status: chk.value.status, serverVersion: chk.value.serverVersion } : { checkError: chk.error }),
          samples, ...(warnings.length > 0 ? { warnings } : {})
        }));
      }
    } finally {
      release();
      for (const dispose of tempL2Disposers) dispose();
    }
    return { ok: true as const, data: Object.freeze({ status: 'candidate-unapproved', installed: false, packageId: manifest.packageId, packageVersion: manifest.packageVersion, digest, manifestPath: effectiveManifestPath, sources: Object.freeze(sourcePreviews) }) };
  }

  const saveSessionBinding = (binding: Omit<SessionBindingRecord, 'subject' | 'updatedAt'> & Readonly<{ updatedAt?: string }>, subject = deps.getDefaultSubject()): Readonly<{ ok: boolean; value?: SessionBindingRecord }> => {
    const g = deps.getActiveGrant(subject);
    if (!g) return Object.freeze({ ok: false });
    const r = deps.foundation.saveSessionBinding(subject, g.accessEpoch, g.generation, binding);
    return r.ok ? Object.freeze({ ok: true, value: r.value }) : Object.freeze({ ok: false });
  };
  const listSessionBindings = (subject = deps.getDefaultSubject()): readonly SessionBindingRecord[] => {
    const g = deps.getActiveGrant(subject), r = g ? deps.foundation.listSessionBindings(subject, g.accessEpoch, g.generation) : undefined;
    return r?.ok ? r.value : Object.freeze([]);
  };
  const deleteSessionBinding = (sessionId: string, subject = deps.getDefaultSubject()): Readonly<{ ok: boolean; deleted: boolean }> => {
    const g = deps.getActiveGrant(subject), r = g ? deps.foundation.deleteSessionBinding(subject, g.accessEpoch, g.generation, sessionId) : undefined;
    return r?.ok ? Object.freeze({ ok: true, deleted: r.value.deleted }) : Object.freeze({ ok: false, deleted: false });
  };
  function loadSessionBindings(subject = deps.getDefaultSubject()): readonly PersistedSessionBindingRecord[] {
    const out: PersistedSessionBindingRecord[] = [];
    for (const row of listSessionBindings(subject)) {
      try {
        const p = JSON.parse(row.payloadJson) as Partial<PersistedSessionBindingRecord>;
        if (p && typeof p.workspaceId === 'string' && Array.isArray(p.links)) out.push(Object.freeze({ workspaceId: p.workspaceId, sessionId: row.sessionId, createdAt: typeof p.createdAt === 'number' ? p.createdAt : Date.now(), links: Object.freeze([...p.links]) }));
      } catch (e) { void e; }
    }
    return Object.freeze(out);
  }
  function saveSessionBindings(subject: string, records: readonly PersistedSessionBindingRecord[]): void {
    const existingIds = new Set(listSessionBindings(subject).map(r => r.sessionId)), keptIds = new Set<string>();
    for (const rec of records) {
      keptIds.add(rec.sessionId);
      const primary = rec.links.find(l => l.primary) ?? rec.links[0];
      saveSessionBinding({ sessionId: rec.sessionId, targetKind: primary?.kind ?? 'portfolio', targetId: primary?.id ?? null, requirementId: primary?.requirementId ?? null, workspacePath: rec.workspaceId, status: 'bound', confidence: 1, payloadJson: JSON.stringify(rec) }, subject);
    }
    for (const oldId of existingIds) if (!keptIds.has(oldId)) deleteSessionBinding(oldId, subject);
  }
  const clearSessionBindings = (subject: string): void => { for (const row of listSessionBindings(subject)) deleteSessionBinding(row.sessionId, subject); };

  function collectAvailableGroupKeys(): readonly string[] {
    const keys = new Set<string>();
    const m = deps.foundation.assets.getEnterprisePackage()?.manifest;
    if (m) {
      for (const s of m.semantics) if (s.groupKey) keys.add(s.groupKey);
      for (const r of m.correlationRules) if (r.groupKey) keys.add(r.groupKey);
      for (const a of m.authorities) if (a.groupKey) keys.add(a.groupKey);
      for (const l of m.layers ?? []) if (l.groupKey) keys.add(l.groupKey);
      for (const cm of m.customModules ?? []) if (cm.groupKey) keys.add(cm.groupKey);
      for (const t of m.topology) { if (t.sourceInstanceId) keys.add(t.sourceInstanceId); if (t.pluginId) keys.add(t.pluginId); }
    }
    for (const q of deps.businessContext.listQuarantines()) if (q.groupKey && q.status !== 'resolved') keys.add(q.groupKey);
    return Object.freeze([...keys]);
  }

  function buildAdapterDetailsPayload() {
    const pkg = deps.foundation.assets.getEnterprisePackage();
    if (!pkg) return null;
    const m = pkg.manifest;
    return {
      packageId: m.packageId, packageVersion: m.packageVersion, digest: pkg.digest,
      approvedBy: pkg.approval.approvedBy, approvedAt: pkg.approval.approvedAt, installedAt: pkg.approval.approvedAt,
      installedPluginName: installedAdapterPluginName ?? null, protocolVersion: m.protocolVersion, sdkVersion: m.sdkVersion,
      topology: m.topology.map(inst => ({ instanceId: inst.instanceId, sourceInstanceId: inst.sourceInstanceId, pluginId: inst.pluginId, pluginVersion: inst.pluginVersion, label: inst.label, environment: inst.environment ?? null, targetPlatformVersion: inst.targetPlatformVersion ?? null, authMode: inst.authMode, allowedHosts: inst.allowedHosts, allowedOperations: inst.allowedOperations })),
      correlationRules: m.correlationRules.map(r => ({ ruleId: r.ruleId, description: r.description, fromKinds: r.fromKinds, targetKind: r.targetKind, relationType: r.relationType, matchMode: r.matchMode, sourceField: r.sourceField, pattern: r.pattern ?? null, groupKey: r.groupKey })),
      standards: m.standards.map(s => ({ standardId: s.standardId, category: s.category, title: s.title, summary: s.summary, rules: s.rules })),
      calendarPolicy: m.calendarPolicy ?? null,
      authorities: m.authorities.map(a => ({ declarationId: a.declarationId, sourceInstanceId: a.sourceInstanceId, entityKind: a.entityKind, authoritativeFields: a.authoritativeFields, groupKey: a.groupKey })),
      layers: (m.layers ?? []).map(l => ({ layerId: l.layerId, title: l.title, description: l.description ?? '', presentation: l.presentation, defaultVisible: l.defaultVisible, groupKey: l.groupKey })),
      customModules: (m.customModules ?? []).map(cm => ({ moduleId: cm.moduleId, pluginId: cm.pluginId, entry: cm.entry, exportName: cm.exportName, sha256: cm.sha256, language: cm.language, description: cm.description ?? '', groupKey: cm.groupKey })),
      validationReport: loadValidationReportForDigest(pkg.digest, m.packageId) ?? null
    };
  }

  async function discoverCandidateManifests() {
    const installedDigest = deps.foundation.assets.getEnterprisePackage()?.digest, results: Array<Readonly<Record<string, unknown>>> = [];
    const seenPackageIdsFromBound = new Set<string>();
    const candidates: Array<{ label: string; manifestPath: string; sourceOfTruth: 'bound-workspace' | 'workshop-artifacts' }> = [];
    // T1-06: Discover bound workspace Git repos first as single source of truth.
    for (const ws of deps.foundation.listWorkshopWorkspaces()) {
      if (ws.mode !== 'bound-repo' || !deps.fsOps.existsSync(ws.workspacePath)) continue;
      const wsManifest = deps.pathOps.join(ws.workspacePath, 'manifest.json');
      if (!deps.fsOps.existsSync(wsManifest)) continue;
      try {
        const st = deps.fsOps.lstatSync(wsManifest);
        if (st.isFile() && !st.isSymbolicLink() && st.size <= 1048576) {
          candidates.push({ label: `${ws.label || basename(ws.workspacePath)}/manifest.json`, manifestPath: wsManifest, sourceOfTruth: 'bound-workspace' });
        }
      } catch (e) { void e; }
    }
    if (deps.artifactOutputDir && deps.fsOps.existsSync(deps.artifactOutputDir)) {
      let entries: readonly string[] = [];
      try { entries = deps.fsOps.readdirSync(deps.artifactOutputDir); } catch (e) { void e; }
      for (const entryName of entries) {
        if (entryName.startsWith('.')) continue;
        const full = deps.pathOps.join(deps.artifactOutputDir, entryName);
        try {
          const st = deps.fsOps.lstatSync(full);
          if (st.isSymbolicLink()) continue;
          if (st.isFile() && entryName.endsWith('.json') && st.size <= 1048576) candidates.push({ label: entryName, manifestPath: full, sourceOfTruth: 'workshop-artifacts' });
          else if (st.isDirectory()) {
            const nested = deps.pathOps.join(full, 'manifest.json');
            if (deps.fsOps.existsSync(nested)) { const nst = deps.fsOps.lstatSync(nested); if (nst.isFile() && !nst.isSymbolicLink() && nst.size <= 1048576) candidates.push({ label: `${entryName}/manifest.json`, manifestPath: nested, sourceOfTruth: 'workshop-artifacts' }); }
          }
        } catch (e) { void e; }
      }
    }
    for (const item of candidates) {
      try {
        const parsed = JSON.parse(deps.fsOps.readFileSync(item.manifestPath, 'utf8'));
        if (findForbiddenSecretPath(parsed) || !validateAssetPackageManifest(parsed).ok) continue;
        const m = parsed as TrustedAssetPackageManifest;
        if (item.sourceOfTruth === 'bound-workspace') seenPackageIdsFromBound.add(m.packageId);
        else if (seenPackageIdsFromBound.has(m.packageId)) continue;
        const digest = await computeManifestDigest(m);
        results.push(Object.freeze({ fileName: item.label, manifestPath: item.manifestPath, sourceOfTruth: item.sourceOfTruth, packageId: m.packageId, packageVersion: m.packageVersion, digest, topologyCount: m.topology.length, platforms: Object.freeze([...new Set(m.topology.map(t => t.pluginId))]), layerCount: m.layers?.length ?? 0, standardCount: m.standards.length, alreadyInstalled: digest === installedDigest }));
      } catch (e) { void e; }
    }
    return Object.freeze(results.sort((a, b) => String(b.fileName).localeCompare(String(a.fileName))));
  }

  function verifyAdapterPluginRegistration(input: Readonly<{
    pluginName: string;
    pluginDir?: string;
    manifest: TrustedAssetPackageManifest;
    worknerveSdkRange?: string;
  }>): Readonly<{ ok: true; sdkCheck: AdapterSdkCompatibilityResult }> | Readonly<{ ok: false; error: Readonly<{ code: string; message: string }> }> {
    const sdkCheck = evaluateAdapterManifestSdkGate(input.manifest, input.worknerveSdkRange, input.pluginDir);
    if (!sdkCheck.compatible) {
      return Object.freeze({
        ok: false as const,
        error: Object.freeze({
          code: 'incompatible-sdk',
          message: sdkCheck.reason ?? `Adapter 需要更高版本的 @worknerve/dsh-plugin SDK (要求 ${sdkCheck.requiredRange}，当前 ${sdkCheck.hostVersion})，请先升级主插件`
        })
      });
    }
    return Object.freeze({ ok: true as const, sdkCheck });
  }

  async function registerAdapterPlugin(
    input: Readonly<{
      pluginName: string;
      pluginDir?: string;
      manifest: TrustedAssetPackageManifest;
      approval: Readonly<{ approvedDigest: string; approvedBy: string; approvedAt: string }>;
      customPlugins?: readonly AdapterPlugin[];
      validationReport?: AdapterValidationReport;
      worknerveSdkRange?: string;
    }>,
    installSubstrate: (payload: Readonly<{
      manifest: TrustedAssetPackageManifest;
      approvedDigest: string;
      approvedBy: string;
      approvedAt: string;
      worknerveSdkRange?: string;
    }>) => Promise<any>
  ) {
    const sdkVerified = verifyAdapterPluginRegistration(input);
    if (!sdkVerified.ok) return sdkVerified;
    for (const cp of input.customPlugins ?? []) {
      if (cp?.manifest?.pluginId && !deps.foundation.pluginRegistry.resolve(cp.manifest.pluginId, cp.manifest.pluginVersion)) {
        deps.foundation.pluginRegistry.register(cp);
      }
    }
    if (input.validationReport) latestValidationReportByDigest.set(input.approval.approvedDigest, input.validationReport);
    const res = await installSubstrate({
      manifest: input.manifest,
      approvedDigest: input.approval.approvedDigest,
      approvedBy: input.approval.approvedBy,
      approvedAt: input.approval.approvedAt,
      ...(input.worknerveSdkRange ? { worknerveSdkRange: input.worknerveSdkRange } : {})
    });
    if (res.ok) {
      installedAdapterPluginName = input.pluginName;
      await rebindInstalledPackagesAsync(input.pluginDir);
      deps.ensureAutoBackgroundSync(deps.getDefaultSubject(), { runNow: true });
    }
    return res;
  }

  async function runLeanIndependentAdapterValidator(params: Readonly<{
    manifest: TrustedAssetPackageManifest;
    customModulesSource?: Readonly<Record<string, string>>;
    precompiledMjsByRel?: Readonly<Record<string, string>>;
    compiledModuleDigests?: Readonly<Record<string, string>>;
  }>): Promise<AdapterValidationReport> {
    const validatedAt = deps.nowIso();
    let manifestDigest = 'sha256:' + '0'.repeat(64);
    try {
      manifestDigest = sha256Of(canonicalStableJson(params.manifest));
    } catch (e) {
      void e;
    }

    const cases: AdapterValidationCaseResult[] = [];
    const limitations: string[] = [
      'No explicit Holdout cases supplied; validated manifest schema, zero-secret gate, and module contracts only.'
    ];

    const schemaCheck = validateAssetPackageManifest(params.manifest);
    cases.push(Object.freeze({
      caseId: 'gate:manifest-schema',
      kind: 'schema-gate',
      groupKey: 'manifest',
      passed: schemaCheck.ok,
      detail: schemaCheck.ok
        ? 'TrustedAssetPackageManifest schema valid'
        : `Invalid manifest schema: ${schemaCheck.reason}${schemaCheck.path ? ` (${schemaCheck.path})` : ''}`
    }));

    const manifestSecret = findForbiddenSecretPath(params.manifest);
    const sourceSecretHits: string[] = [];
    for (const [entry, src] of Object.entries(params.customModulesSource ?? {})) {
      const hit = scanModuleSourceSecrets(src);
      if (hit) sourceSecretHits.push(`${entry}: ${hit}`);
    }
    for (const [entry, src] of Object.entries(params.precompiledMjsByRel ?? {})) {
      const hit = scanModuleSourceSecrets(src);
      if (hit) sourceSecretHits.push(`${entry}: ${hit}`);
    }
    const secretPassed = !manifestSecret && sourceSecretHits.length === 0;
    cases.push(Object.freeze({
      caseId: 'gate:zero-secret',
      kind: 'security-gate',
      groupKey: 'security',
      passed: secretPassed,
      detail: secretPassed
        ? 'Zero inline secrets in manifest and custom module sources'
        : [...(manifestSecret ? [`manifest secret at ${manifestSecret}`] : []), ...sourceSecretHits].join('; ')
    }));

    const stagedMods: Array<Readonly<{ spec: CustomConnectorModuleSpec; relFile: string; code: string }>> = [];
    const seenRelFiles = new Set<string>();
    for (const mod of params.manifest.customModules ?? []) {
      const rawSrc = params.customModulesSource?.[mod.entry];
      const relMjs = (() => {
        try { return toPrecompiledRelMjs(mod.entry); } catch { return undefined; }
      })();
      const precompiledSrc = relMjs ? params.precompiledMjsByRel?.[relMjs] : undefined;
      let errDetail: string | undefined;
      let chosenRel: string | undefined;
      let chosenCode: string | undefined;

      if (!SAFE_JS_IDENT_RE.test(mod.exportName)) {
        errDetail = `Invalid exportName: ${mod.exportName}`;
      } else if (typeof rawSrc === 'string' && rawSrc.trim().length > 0) {
        const actualSha = sha256Of(rawSrc);
        if (actualSha !== mod.sha256) {
          errDetail = `SHA-256 mismatch for ${mod.entry}: expected ${mod.sha256}, got ${actualSha}`;
        } else {
          const secHit = scanModuleSourceSecrets(rawSrc);
          const impHit = scanModuleSourceImports(rawSrc);
          const normEntry = mod.entry.replace(/\\/g, '/').replace(/^\.\//, '');
          if (secHit) errDetail = `Secret detected in ${mod.entry}: ${secHit}`;
          else if (impHit) errDetail = `Forbidden import or loader in ${mod.entry}: ${impHit}`;
          else if (!SAFE_MODULE_ENTRY_RE.test(normEntry) || normEntry.startsWith('/') || normEntry.includes('..')) {
            errDetail = `Unsafe module entry path: ${mod.entry}`;
          } else {
            try {
              const compiled = compileLeanCustomModuleSource(mod, rawSrc);
              chosenRel = compiled.relMjs;
              chosenCode = compiled.compiledCode;
            } catch (compileErr) {
              errDetail = `TypeScript strip failed for ${mod.entry}: ${compileErr instanceof Error ? compileErr.message : String(compileErr)}`;
            }
          }
        }
      } else if (relMjs && typeof precompiledSrc === 'string' && precompiledSrc.trim().length > 0) {
        const actualMjsSha = sha256Of(precompiledSrc);
        const expectedCompiledSha = params.compiledModuleDigests?.[relMjs];
        if (actualMjsSha !== mod.sha256 && (!expectedCompiledSha || actualMjsSha !== expectedCompiledSha)) {
          errDetail = `Compiled SHA-256 mismatch for ${relMjs}`;
        } else {
          const secHit = scanModuleSourceSecrets(precompiledSrc);
          const impHit = scanModuleSourceImports(precompiledSrc);
          if (secHit) errDetail = `Secret detected in ${relMjs}: ${secHit}`;
          else if (impHit) errDetail = `Forbidden import or loader in ${relMjs}: ${impHit}`;
          else {
            chosenRel = relMjs;
            chosenCode = precompiledSrc;
          }
        }
      } else {
        errDetail = `Missing source for declared custom module ${mod.entry}`;
      }

      if (errDetail || !chosenRel || !chosenCode) {
        cases.push(Object.freeze({
          caseId: `gate:custom-module:${mod.moduleId}`,
          kind: 'security-gate',
          groupKey: mod.groupKey,
          passed: false,
          detail: errDetail ?? 'Custom module failed preflight integrity check'
        }));
      } else if (seenRelFiles.has(chosenRel)) {
        cases.push(Object.freeze({
          caseId: `gate:custom-module:${mod.moduleId}`,
          kind: 'security-gate',
          groupKey: mod.groupKey,
          passed: false,
          detail: `Duplicate custom module path: ${chosenRel}`
        }));
      } else {
        seenRelFiles.add(chosenRel);
        stagedMods.push(Object.freeze({ spec: mod, relFile: chosenRel, code: chosenCode }));
      }
    }

    if (stagedMods.length > 0) {
      const valDir = mkdtempSync(join(tmpdir(), 'wn-lean-validator-'));
      try {
        writeFileSync(join(valDir, 'package.json'), '{"name":"wn-lean-val","private":true,"type":"module"}\n', 'utf8');
        writeLeanSdkShim(valDir);
        for (const m of stagedMods) {
          const dst = resolve(valDir, m.relFile);
          if (!dst.startsWith(valDir + sep)) throw new Error(`Path escapes validator dir: ${m.relFile}`);
          mkdirSync(dirname(dst), { recursive: true });
          writeFileSync(dst, m.code, 'utf8');
        }
        const harnessPath = join(valDir, '_validate.mjs');
        const importsCode = stagedMods
          .map((m, idx) => `import { ${m.spec.exportName} as __mod${idx} } from ${JSON.stringify(`./${m.relFile}`)};`)
          .join('\n');
        const entriesCode = stagedMods
          .map((m, idx) => `  { spec: ${JSON.stringify(m.spec)}, exported: __mod${idx} }`)
          .join(',\n');
        writeFileSync(
          harnessPath,
          [
            importsCode,
            `const ALLOWED = new Set(['GET', 'POST', 'GRAPHQL', 'ICAL', 'CUSTOM_READ']);`,
            `const out = [];`,
            `for (const item of [\n${entriesCode}\n]) {`,
            `  try {`,
            `    const p = typeof item.exported === 'function' ? await item.exported() : item.exported;`,
            `    let err;`,
            `    if (!p || typeof p !== 'object' || !p.manifest) err = 'Missing plugin.manifest';`,
            `    else if (p.manifest.pluginId !== item.spec.pluginId) err = 'pluginId mismatch: ' + String(p.manifest.pluginId);`,
            `    else if (p.manifest.readOnly !== true) err = 'Custom plugin manifest.readOnly must be strictly true';`,
            `    else if (!Array.isArray(p.manifest.operations) || p.manifest.operations.length === 0) err = 'Missing read-only operations';`,
            `    else if (p.manifest.operations.some(op => !op || op.readOnly !== true || !ALLOWED.has(op.method))) err = 'Non-read-only operation declared';`,
            `    else if (!p.connector || typeof p.connector.check !== 'function' || typeof p.connector.readPage !== 'function') err = 'Missing connector.check / connector.readPage';`,
            `    else if (!p.mapper || typeof p.mapper.map !== 'function') err = 'Missing mapper.map';`,
            `    out.push({ caseId: 'gate:custom-module:' + item.spec.moduleId, kind: 'security-gate', groupKey: item.spec.groupKey, passed: !err, detail: err || ('Verified read-only AdapterPlugin exports for ' + item.spec.pluginId) });`,
            `  } catch (e) {`,
            `    out.push({ caseId: 'gate:custom-module:' + item.spec.moduleId, kind: 'security-gate', groupKey: item.spec.groupKey, passed: false, detail: 'Failed instantiating module: ' + String(e?.message || e) });`,
            `  }`,
            `}`,
            `process.stdout.write(JSON.stringify(out));`
          ].join('\n') + '\n',
          'utf8'
        );
        const nodeExec = deps.nodeExecutablePath || process.execPath;
        const isElectronBin =
          nodeExec === process.execPath &&
          (Boolean((process.versions as Record<string, string | undefined>).electron) || process.env.ELECTRON_RUN_AS_NODE === '1');
        const cleanEnv: NodeJS.ProcessEnv = {
          NODE_ENV: 'validation',
          NODE_NO_WARNINGS: '1',
          ...(isElectronBin ? { ELECTRON_RUN_AS_NODE: '1' } : {}),
          ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
          ...(process.env.WINDIR ? { WINDIR: process.env.WINDIR } : {}),
          ...(process.env.TEMP ? { TEMP: process.env.TEMP } : {}),
          ...(process.env.TMP ? { TMP: process.env.TMP } : {})
        };
        const subRes = await new Promise<{ ok: boolean; stdout: string; detail?: string }>(resolveSub => {
          const child = spawn(nodeExec, [harnessPath], { cwd: valDir, env: cleanEnv, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
          let out = '', errOut = '';
          const timer = setTimeout(() => {
            try { child.kill('SIGKILL'); } catch (e) { void e; }
            resolveSub({ ok: false, stdout: '', detail: 'Independent validator subprocess timed out' });
          }, 15_000);
          child.stdout.setEncoding('utf8').on('data', c => { out += c; });
          child.stderr.setEncoding('utf8').on('data', c => { errOut += c; });
          child.once('close', code => {
            clearTimeout(timer);
            if (code !== 0) {
              resolveSub({ ok: false, stdout: out, detail: `Subprocess exited with code ${String(code)}: ${scrubSecretText(errOut).trim().slice(0, 240)}` });
            } else {
              resolveSub({ ok: true, stdout: out });
            }
          });
          child.once('error', err => {
            clearTimeout(timer);
            resolveSub({ ok: false, stdout: out, detail: scrubSecretText(err.message) });
          });
        });
        if (!subRes.ok) {
          cases.push(Object.freeze({
            caseId: 'gate:subprocess-execution',
            kind: 'security-gate',
            groupKey: 'runtime',
            passed: false,
            detail: subRes.detail ?? 'Independent validator subprocess failed'
          }));
        } else {
          const subCases = JSON.parse(subRes.stdout) as AdapterValidationCaseResult[];
          for (const sc of subCases) cases.push(Object.freeze(sc));
        }
      } finally {
        try { rmSync(valDir, { recursive: true, force: true }); } catch (e) { void e; }
      }
    }

    const passedCases = cases.filter(c => c.passed).length;
    const failedCases = cases.length - passedCases;
    return Object.freeze({
      reportVersion: '1',
      packageId: params.manifest.packageId,
      packageVersion: params.manifest.packageVersion,
      manifestDigest,
      validatedAt,
      validatorMode: 'independent-subprocess',
      passed: failedCases === 0,
      totalCases: cases.length,
      passedCases,
      failedCases,
      cases: Object.freeze(cases),
      limitations: Object.freeze(limitations)
    });
  }

  function computePullCredentialDiff(manifest: TrustedAssetPackageManifest, subject: string): Readonly<{
    sources: readonly PulledSourceItemSummary[];
    newSourceIds: readonly string[];
    preservedSourceIds: readonly string[];
    staleSourceIdsToClear: readonly string[];
  }> {
    const creds = deps.foundation.listCredentialStatus(subject);
    const expiredSet = deps.getExpiredAuthSources?.() ?? new Set<string>();
    const prevTopology = new Map<string, SourceTopologyInstance>();
    for (const prev of deps.foundation.assets.getEnterprisePackage()?.manifest.topology ?? []) {
      prevTopology.set(prev.sourceInstanceId, prev);
    }

    const sources: PulledSourceItemSummary[] = [];
    const newSourceIds: string[] = [];
    const preservedSourceIds: string[] = [];
    const staleSourceIdsToClear: string[] = [];

    for (const inst of manifest.topology) {
      if (inst.authMode === 'public') {
        sources.push(Object.freeze({
          sourceInstanceId: inst.sourceInstanceId,
          pluginId: inst.pluginId,
          label: inst.label,
          authMode: inst.authMode,
          allowedHosts: Object.freeze([...inst.allowedHosts]),
          credentialPreserved: false,
          needsLogin: false
        }));
        continue;
      }

      const stored = creds[inst.sourceInstanceId];
      const hasCachedSession =
        inst.authMode === 'browser-session' &&
        inst.allowedHosts.some(
          h =>
            Boolean(deps.readCachedCookie(subject, h)) ||
            deps.readCandidateProbeCredential?.(subject, h)?.authMode === 'browser-session'
        );
      const hasCandidateToken =
        inst.authMode === 'token' &&
        inst.allowedHosts.some(h => {
          const cand = deps.readCandidateProbeCredential?.(subject, h);
          return Boolean(cand && cand.authMode !== 'browser-session');
        });
      const prevInst = prevTopology.get(inst.sourceInstanceId);
      const nextHostsLower = new Set(inst.allowedHosts.map(h => h.toLowerCase()));
      const hostCompatibleWithPrev =
        !prevInst ||
        prevInst.allowedHosts.length === 0 ||
        prevInst.allowedHosts.some(h => nextHostsLower.has(h.toLowerCase()));
      const modeCompatibleWithPrev = !prevInst || prevInst.authMode === inst.authMode;
      const hasValidStored =
        Boolean(stored && stored.valid && stored.mode === inst.authMode && !expiredSet.has(inst.sourceInstanceId));

      if (Boolean(stored) && (!hostCompatibleWithPrev || !modeCompatibleWithPrev)) {
        staleSourceIdsToClear.push(inst.sourceInstanceId);
      }

      const preserved = (hasValidStored || hasCachedSession || hasCandidateToken) && hostCompatibleWithPrev && modeCompatibleWithPrev;
      if (preserved) {
        preservedSourceIds.push(inst.sourceInstanceId);
      } else {
        newSourceIds.push(inst.sourceInstanceId);
      }

      sources.push(Object.freeze({
        sourceInstanceId: inst.sourceInstanceId,
        pluginId: inst.pluginId,
        label: inst.label,
        authMode: inst.authMode,
        allowedHosts: Object.freeze([...inst.allowedHosts]),
        credentialPreserved: preserved,
        needsLogin: !preserved
      }));
    }

    return Object.freeze({
      sources: Object.freeze(sources),
      newSourceIds: Object.freeze(newSourceIds),
      preservedSourceIds: Object.freeze(preservedSourceIds),
      staleSourceIdsToClear: Object.freeze(staleSourceIdsToClear)
    });
  }

  async function resolveAndValidatePullCandidate(
    rawSource: string,
    explicitKind: PullSourceKind | undefined,
    rawRegistry: string | undefined,
    gitAuth?: GitPullAuthOptions,
    subject = deps.getDefaultSubject()
  ): Promise<
    | Readonly<{ ok: true; candidate: StagedPullCandidateRecord }>
    | InstallFromSourceFailureResult
  > {
    const trimmedSource = rawSource.trim();
    if (!trimmedSource) {
      return Object.freeze({ ok: false as const, status: 400, error: Object.freeze({ code: 'invalid-data', message: 'source is required' }) });
    }
    if (trimmedSource.startsWith('-') || /[\x00-\x1f\x7f]/.test(trimmedSource)) {
      return Object.freeze({ ok: false as const, status: 400, error: Object.freeze({ code: 'invalid-data', message: 'Unsafe source argument rejected' }) });
    }
    const sourceKind = detectSourceKind(trimmedSource, explicitKind);
    if (!sourceKind) {
      return Object.freeze({ ok: false as const, status: 400, error: Object.freeze({ code: 'invalid-data', message: 'Unsupported source kind' }) });
    }

    const tempWorkDir = mkdtempSync(join(tmpdir(), 'wn-pull-src-'));
    const stagingDir = join(tempWorkDir, 'staged');
    try {
      let resolvedRootDir = stagingDir;

      if (sourceKind === 'local-dir') {
        if (!isAbsolute(trimmedSource) || hasParentSegment(trimmedSource)) {
          return Object.freeze({
            ok: false as const,
            status: 400,
            error: Object.freeze({ code: 'invalid-data', message: 'local-dir source must be an absolute path without ".."' })
          });
        }
        if (!existsSync(trimmedSource)) {
          return Object.freeze({
            ok: false as const,
            status: 400,
            error: Object.freeze({ code: 'not-found', message: 'Local adapter directory does not exist' })
          });
        }
        const dirStat = lstatSync(trimmedSource);
        if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
          return Object.freeze({
            ok: false as const,
            status: 400,
            error: Object.freeze({ code: 'invalid-data', message: 'local-dir must be a real non-symlink directory' })
          });
        }
        const srcManifestPath = join(trimmedSource, 'manifest.json');
        if (!existsSync(srcManifestPath)) {
          return Object.freeze({
            ok: false as const,
            status: 400,
            error: Object.freeze({ code: 'invalid-data', message: 'local-dir does not contain manifest.json' })
          });
        }
        mkdirSync(stagingDir, { recursive: true });
        for (const topFile of ['manifest.json', 'package.json', 'approval.json']) {
          const srcFile = join(trimmedSource, topFile);
          if (!existsSync(srcFile)) continue;
          const fst = lstatSync(srcFile);
          if (fst.isSymbolicLink() || !fst.isFile() || fst.size > 2 * 1024 * 1024) {
            return Object.freeze({
              ok: false as const,
              status: 400,
              error: Object.freeze({ code: 'invalid-data', message: `Invalid or symlinked ${topFile} in local-dir` })
            });
          }
          cpSync(srcFile, join(stagingDir, topFile));
        }
        const srcConnDir = join(trimmedSource, 'connectors');
        if (existsSync(srcConnDir)) {
          const cst = lstatSync(srcConnDir);
          if (cst.isSymbolicLink() || !cst.isDirectory()) {
            return Object.freeze({
              ok: false as const,
              status: 400,
              error: Object.freeze({ code: 'invalid-data', message: 'connectors/ in local-dir must not be a symlink' })
            });
          }
          const copyConnectorsRec = (srcSub: string, dstSub: string, depth: number) => {
            if (depth > 4) throw new Error('connectors/ directory nesting too deep');
            mkdirSync(dstSub, { recursive: true });
            for (const entry of readdirSync(srcSub)) {
              const sFull = join(srcSub, entry);
              const dFull = join(dstSub, entry);
              const est = lstatSync(sFull);
              if (est.isSymbolicLink()) throw new Error(`Symlink forbidden inside connectors/: ${entry}`);
              if (est.isDirectory()) copyConnectorsRec(sFull, dFull, depth + 1);
              else if (est.isFile() && est.size <= 524_288) cpSync(sFull, dFull);
            }
          };
          copyConnectorsRec(srcConnDir, join(stagingDir, 'connectors'), 0);
        }
      } else if (sourceKind === 'git-url') {
        const gitErr = validateSafeGitUrl(trimmedSource);
        if (gitErr) {
          return Object.freeze({ ok: false as const, status: 400, error: Object.freeze({ code: 'invalid-data', message: gitErr }) });
        }
        // B-02: Zero-Echo ephemeral private-repo Git pull auth (explicit gitAuth or saved host/subpath credential).
        let resolvedGitAuth: GitPullAuthOptions | undefined = gitAuth;
        if (!resolvedGitAuth && /^https?:\/\//i.test(trimmedSource) && deps.readCandidateProbeCredential) {
          try {
            const gitHost = new URL(trimmedSource).host.toLowerCase();
            const savedCred =
              deps.readCandidateProbeCredential(subject, trimmedSource) ??
              deps.readCandidateProbeCredential(subject, gitHost);
            if (savedCred && savedCred.secretValue.trim().length > 0) {
              if (savedCred.authMode === 'custom-header' && savedCred.fields?.headerName && savedCred.fields?.headerValue) {
                resolvedGitAuth = { headerName: savedCred.fields.headerName, headerValue: savedCred.fields.headerValue };
              } else if (savedCred.authMode === 'basic' || savedCred.authMode === 'username-password') {
                const colon = savedCred.secretValue.indexOf(':');
                resolvedGitAuth = colon > 0
                  ? { username: savedCred.secretValue.slice(0, colon), password: savedCred.secretValue.slice(colon + 1) }
                  : { token: savedCred.secretValue };
              } else if (savedCred.authMode !== 'browser-session') {
                resolvedGitAuth = { token: savedCred.secretValue };
              }
            }
          } catch {
            /* ignore malformed host lookup */
          }
        }
        const gitAuthCtx = buildEphemeralGitAuthContext(trimmedSource, resolvedGitAuth);
        try {
          try {
            await execFileBounded(
              'git',
              [...gitAuthCtx.gitArgsPrefix, 'clone', '--depth', '1', '--', gitAuthCtx.sanitizedRemoteUrl, stagingDir],
              {
                env: gitAuthCtx.env,
                timeoutMs: 15_000
              }
            );
          } catch (err) {
            const firstMsg = err instanceof Error ? err.message : String(err);
            if (/dumb http transport does not support shallow/i.test(firstMsg)) {
              try {
                rmSync(stagingDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
                await execFileBounded(
                  'git',
                  [...gitAuthCtx.gitArgsPrefix, 'clone', '--', gitAuthCtx.sanitizedRemoteUrl, stagingDir],
                  {
                    env: gitAuthCtx.env,
                    timeoutMs: 15_000
                  }
                );
              } catch (fallbackErr) {
                return Object.freeze({
                  ok: false as const,
                  status: 400,
                  error: Object.freeze({
                    code: 'pull-failed',
                    message: `Git clone failed: ${scrubSecretText(fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr))}`
                  })
                });
              }
            } else {
              return Object.freeze({
                ok: false as const,
                status: 400,
                error: Object.freeze({
                  code: 'pull-failed',
                  message: `Git clone failed: ${scrubSecretText(firstMsg)}`
                })
              });
            }
          }
        } finally {
          gitAuthCtx.cleanup();
        }
      } else {
        const specErr = validateSafeNpmSpecifier(trimmedSource);
        if (specErr) {
          return Object.freeze({ ok: false as const, status: 400, error: Object.freeze({ code: 'invalid-data', message: specErr }) });
        }
        const trimmedRegistry = typeof rawRegistry === 'string' && rawRegistry.trim().length > 0 ? rawRegistry.trim() : undefined;
        if (trimmedRegistry) {
          const regErr = validateSafeNpmRegistry(trimmedRegistry);
          if (regErr) {
            return Object.freeze({ ok: false as const, status: 400, error: Object.freeze({ code: 'invalid-data', message: regErr }) });
          }
        }
        const packDir = join(tempWorkDir, 'pack');
        mkdirSync(packDir, { recursive: true });
        mkdirSync(stagingDir, { recursive: true });
        const npmArgs = [
          'pack',
          trimmedSource,
          '--ignore-scripts',
          '--pack-destination',
          '.',
          ...(trimmedRegistry ? ['--registry', trimmedRegistry] : [])
        ];
        const nodeExec = deps.nodeExecutablePath || process.execPath;
        const npmCmd = resolveNpmPackCommand(nodeExec, npmArgs);
        try {
          await execFileBounded(npmCmd.cmd, npmCmd.args, {
            cwd: packDir,
            env: npmCmd.env,
            timeoutMs: 20_000
          });
        } catch (err) {
          return Object.freeze({
            ok: false as const,
            status: 400,
            error: Object.freeze({
              code: 'pull-failed',
              message: `npm pack failed: ${scrubSecretText(err instanceof Error ? err.message : String(err))}`
            })
          });
        }
        const tgzFiles = readdirSync(packDir).filter(f => f.endsWith('.tgz'));
        if (tgzFiles.length === 0) {
          return Object.freeze({
            ok: false as const,
            status: 400,
            error: Object.freeze({ code: 'pull-failed', message: 'npm pack did not produce a .tgz archive' })
          });
        }
        const tarballPath = join(packDir, tgzFiles[0]!);
        try {
          const listed = await execFileBounded('tar', ['-tzf', tarballPath], { timeoutMs: 10_000 });
          const entries = listed.stdout.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
          if (entries.length === 0 || entries.length > 512) {
            return Object.freeze({
              ok: false as const,
              status: 400,
              error: Object.freeze({ code: 'invalid-data', message: 'Tarball entry count out of safe bounds' })
            });
          }
          for (const entry of entries) {
            if (entry.startsWith('/') || entry.startsWith('\\') || /^[A-Za-z]:/.test(entry) || hasParentSegment(entry)) {
              return Object.freeze({
                ok: false as const,
                status: 400,
                error: Object.freeze({ code: 'invalid-data', message: 'Unsafe path traversal detected in npm tarball' })
              });
            }
          }
          await execFileBounded('tar', ['-xzf', tarballPath, '-C', stagingDir], { timeoutMs: 15_000 });
        } catch (err) {
          return Object.freeze({
            ok: false as const,
            status: 400,
            error: Object.freeze({
              code: 'pull-failed',
              message: `Tarball extraction failed: ${scrubSecretText(err instanceof Error ? err.message : String(err))}`
            })
          });
        }
        const pkgSubdir = join(stagingDir, 'package');
        if (existsSync(pkgSubdir) && !lstatSync(pkgSubdir).isSymbolicLink() && lstatSync(pkgSubdir).isDirectory()) {
          resolvedRootDir = pkgSubdir;
        }
      }

      const verifyNoSymlinksInTree = (dir: string, depth: number) => {
        if (depth > 5) throw new Error('Extracted package directory tree too deep');
        const st = lstatSync(dir);
        if (st.isSymbolicLink() || !st.isDirectory()) throw new Error('Symlinked directory rejected in pulled package');
        for (const name of readdirSync(dir)) {
          if (name === '.git' || name === 'node_modules') continue;
          const child = join(dir, name);
          const cst = lstatSync(child);
          if (cst.isSymbolicLink()) throw new Error(`Symlink rejected in pulled package: ${name}`);
          if (cst.isDirectory()) verifyNoSymlinksInTree(child, depth + 1);
        }
      };
      verifyNoSymlinksInTree(resolvedRootDir, 0);

      const manifestPath = join(resolvedRootDir, 'manifest.json');
      if (!existsSync(manifestPath) || !lstatSync(manifestPath).isFile() || lstatSync(manifestPath).size > 2 * 1024 * 1024) {
        return Object.freeze({
          ok: false as const,
          status: 400,
          error: Object.freeze({ code: 'invalid-data', message: 'Pulled package is missing a valid manifest.json' })
        });
      }

      let rawManifest: unknown;
      try {
        rawManifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
      } catch {
        return Object.freeze({
          ok: false as const,
          status: 400,
          error: Object.freeze({ code: 'invalid-data', message: 'manifest.json is not valid JSON' })
        });
      }
      const secretHit = findForbiddenSecretPath(rawManifest);
      if (secretHit) {
        return Object.freeze({
          ok: false as const,
          status: 400,
          error: Object.freeze({ code: 'invalid-data', message: `Forbidden secret in pulled manifest.json at ${secretHit}` })
        });
      }
      const validManifest = validateAssetPackageManifest(rawManifest);
      if (!validManifest.ok) {
        return Object.freeze({
          ok: false as const,
          status: 400,
          error: Object.freeze({
            code: 'invalid-data',
            message: validManifest.path ? `${validManifest.reason} at ${validManifest.path}` : validManifest.reason
          })
        });
      }
      const manifest = rawManifest as TrustedAssetPackageManifest;
      const digest = await computeManifestDigest(manifest);

      let worknerveSdkRange: string | undefined;
      const pkgJsonPath = join(resolvedRootDir, 'package.json');
      if (existsSync(pkgJsonPath) && lstatSync(pkgJsonPath).isFile() && lstatSync(pkgJsonPath).size <= 524_288) {
        let pkgJson: Record<string, unknown>;
        try {
          pkgJson = JSON.parse(readFileSync(pkgJsonPath, 'utf8')) as Record<string, unknown>;
        } catch {
          return Object.freeze({
            ok: false as const,
            status: 400,
            error: Object.freeze({ code: 'invalid-data', message: 'package.json in pulled source is not valid JSON' })
          });
        }
        const pkgSecretHit = findForbiddenSecretPath(pkgJson);
        if (pkgSecretHit) {
          return Object.freeze({
            ok: false as const,
            status: 400,
            error: Object.freeze({ code: 'invalid-data', message: `Forbidden secret in package.json at ${pkgSecretHit}` })
          });
        }
        if (typeof pkgJson.worknerveSdkRange === 'string' && pkgJson.worknerveSdkRange.trim().length > 0) {
          worknerveSdkRange = pkgJson.worknerveSdkRange.trim();
        }
      }

      let compiledModuleDigests: Record<string, string> | undefined;
      const approvalJsonPath = join(resolvedRootDir, 'approval.json');
      if (existsSync(approvalJsonPath) && lstatSync(approvalJsonPath).isFile() && lstatSync(approvalJsonPath).size <= 262_144) {
        try {
          const parsedApproval = JSON.parse(readFileSync(approvalJsonPath, 'utf8')) as {
            approvedDigest?: unknown;
            compiledModuleDigests?: Record<string, unknown>;
          };
          if (parsedApproval?.approvedDigest === digest && parsedApproval.compiledModuleDigests && typeof parsedApproval.compiledModuleDigests === 'object') {
            const map: Record<string, string> = {};
            for (const [k, v] of Object.entries(parsedApproval.compiledModuleDigests)) {
              if (typeof v === 'string' && isValidSha256Digest(v)) map[k] = v;
            }
            if (Object.keys(map).length > 0) compiledModuleDigests = map;
          }
        } catch (e) {
          void e;
        }
      }

      const customModulesSource: Record<string, string> = {};
      const precompiledMjsByRel: Record<string, string> = {};
      for (const mod of manifest.customModules ?? []) {
        const cleanEntry = mod.entry.replace(/\\/g, '/').replace(/^\.\//, '');
        const rawCandidate = resolve(resolvedRootDir, cleanEntry);
        if (rawCandidate.startsWith(resolvedRootDir + sep) && existsSync(rawCandidate) && lstatSync(rawCandidate).isFile()) {
          const content = readFileSync(rawCandidate, 'utf8');
          const sec = scanModuleSourceSecrets(content);
          if (sec) {
            return Object.freeze({
              ok: false as const,
              status: 400,
              error: Object.freeze({ code: 'invalid-data', message: `Forbidden secret in custom module ${mod.entry}: ${sec}` })
            });
          }
          if (sha256Of(content) === mod.sha256) {
            customModulesSource[mod.entry] = content;
            // T1-07: Pre-strip TypeScript annotations via lean non-workshop path
            // so lean non-workshop members get runnable connectors/*.mjs cleanly!
            try {
              const compiled = compileLeanCustomModuleSource(mod, content);
              precompiledMjsByRel[compiled.relMjs] = compiled.compiledCode;
              compiledModuleDigests = {
                ...(compiledModuleDigests ?? {}),
                [compiled.relMjs]: compiled.compiledSha256
              };
            } catch (compileErr) {
              return Object.freeze({
                ok: false as const,
                status: 400,
                error: Object.freeze({
                  code: 'invalid-data',
                  message: `Custom module compilation failed for ${mod.entry}: ${compileErr instanceof Error ? compileErr.message : String(compileErr)}`
                })
              });
            }
          } else if (cleanEntry.endsWith('.mjs')) {
            precompiledMjsByRel[toPrecompiledRelMjs(mod.entry)] = content;
          } else {
            customModulesSource[mod.entry] = content;
          }
        }
        const relMjs = toPrecompiledRelMjs(mod.entry);
        const mjsCandidate = resolve(resolvedRootDir, relMjs);
        if (mjsCandidate.startsWith(resolvedRootDir + sep) && existsSync(mjsCandidate) && lstatSync(mjsCandidate).isFile()) {
          const mjsCode = readFileSync(mjsCandidate, 'utf8');
          const sec = scanModuleSourceSecrets(mjsCode);
          if (sec) {
            return Object.freeze({
              ok: false as const,
              status: 400,
              error: Object.freeze({ code: 'invalid-data', message: `Forbidden secret in ${relMjs}: ${sec}` })
            });
          }
          precompiledMjsByRel[relMjs] = mjsCode;
        }
      }

      const connectorsDir = join(resolvedRootDir, 'connectors');
      if (existsSync(connectorsDir) && lstatSync(connectorsDir).isDirectory()) {
        const scanConnectorFiles = (dir: string) => {
          for (const item of readdirSync(dir)) {
            const full = join(dir, item);
            const st = lstatSync(full);
            if (st.isDirectory()) scanConnectorFiles(full);
            else if (st.isFile() && /\.(?:mjs|js|ts)$/i.test(item)) {
              const hit = scanModuleSourceSecrets(readFileSync(full, 'utf8'));
              if (hit) throw new Error(`Forbidden secret in connectors/${item}: ${hit}`);
            }
          }
        };
        try {
          scanConnectorFiles(connectorsDir);
        } catch (err) {
          return Object.freeze({
            ok: false as const,
            status: 400,
            error: Object.freeze({ code: 'invalid-data', message: err instanceof Error ? err.message : String(err) })
          });
        }
      }

      const sdkCheck = evaluateAdapterManifestSdkGate(manifest, worknerveSdkRange);
      const ext = deps.getWorkshopExtension();
      const hasAllRawSources =
        !(manifest.customModules?.length) ||
        manifest.customModules.every(m => typeof customModulesSource[m.entry] === 'string');

      const validationReport =
        ext?.packager?.runIndependentAdapterValidator && hasAllRawSources
          ? await ext.packager.runIndependentAdapterValidator({
              manifest,
              customModulesSource,
              ...(deps.nodeExecutablePath ? { nodeExecutablePath: deps.nodeExecutablePath } : {})
            })
          : await runLeanIndependentAdapterValidator({
              manifest,
              customModulesSource,
              precompiledMjsByRel,
              ...(compiledModuleDigests ? { compiledModuleDigests } : {})
            });

      return Object.freeze({
        ok: true as const,
        candidate: Object.freeze({
          source: trimmedSource,
          sourceKind,
          manifest,
          digest,
          ...(worknerveSdkRange ? { worknerveSdkRange } : {}),
          sdkCheck,
          validationReport,
          ...(Object.keys(customModulesSource).length > 0 ? { customModulesSource: Object.freeze(customModulesSource) } : {}),
          ...(Object.keys(precompiledMjsByRel).length > 0 ? { precompiledMjsByRel: Object.freeze(precompiledMjsByRel) } : {}),
          ...(compiledModuleDigests ? { compiledModuleDigests: Object.freeze(compiledModuleDigests) } : {}),
          createdAtMs: Date.now()
        })
      });
    } finally {
      try {
        rmSync(tempWorkDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      } catch (e) {
        void e;
      }
    }
  }

  async function installFromSource(params: InstallFromSourceInput): Promise<InstallFromSourceResult> {
    pruneExpiredStagedPullCandidates();
    const subject = params.subject ?? deps.getDefaultSubject();

    if (params.approve === true) {
      const expectedDigest = typeof params.expectedDigest === 'string' ? params.expectedDigest.trim() : '';
      if (!isValidSha256Digest(expectedDigest)) {
        return Object.freeze({
          ok: false as const,
          status: 400,
          error: Object.freeze({ code: 'invalid-data', message: 'Valid SHA-256 expectedDigest is required when approve is true' })
        });
      }
      const approvedBy =
        typeof params.approvedBy === 'string' && params.approvedBy.trim().length > 0
          ? params.approvedBy.trim()
          : `owner:${subject}`;
      if (FORBIDDEN_APPROVER_RE.test(approvedBy)) {
        return Object.freeze({
          ok: false as const,
          status: 403,
          error: Object.freeze({ code: 'forbidden', message: 'External human approvedBy is required (agent self-approval forbidden)' })
        });
      }

      let candidate = stagedPullCandidatesByDigest.get(expectedDigest);
      if (!candidate) {
        if (typeof params.source === 'string' && params.source.trim().length > 0) {
          const fresh = await resolveAndValidatePullCandidate(params.source, params.kind, params.registry, params.gitAuth, subject);
          if (!fresh.ok) return fresh;
          if (fresh.candidate.digest !== expectedDigest) {
            return Object.freeze({
              ok: false as const,
              status: 409,
              error: Object.freeze({
                code: 'digest-mismatch',
                message: `Expected digest ${expectedDigest}, but source resolved to ${fresh.candidate.digest}`
              })
            });
          }
          candidate = fresh.candidate;
        } else {
          return Object.freeze({
            ok: false as const,
            status: 404,
            error: Object.freeze({
              code: 'not-found',
              message: 'Staged adapter candidate not found or expired (15-min TTL); please pull and verify again'
            })
          });
        }
      }

      if (!candidate.sdkCheck.compatible) {
        return Object.freeze({
          ok: false as const,
          status: 400,
          error: Object.freeze({
            code: 'incompatible-sdk',
            message:
              candidate.sdkCheck.reason ??
              `Adapter 需要更高版本的 @worknerve/dsh-plugin SDK (要求 ${candidate.sdkCheck.requiredRange}，当前 ${candidate.sdkCheck.hostVersion})，请先升级主插件`
          })
        });
      }
      if (!candidate.validationReport.passed) {
        return Object.freeze({
          ok: false as const,
          status: 400,
          error: Object.freeze({
            code: 'validation-failed',
            message: 'Independent adapter validation report did not pass'
          })
        });
      }

      if (deps.ensureSubjectGranted) {
        const grantCheck = deps.ensureSubjectGranted(subject);
        if (!grantCheck.ok) {
          return Object.freeze({
            ok: false as const,
            status: 403,
            error: Object.freeze({ code: 'revoked', message: grantCheck.message })
          });
        }
      }

      const credDiff = computePullCredentialDiff(candidate.manifest, subject);
      for (const staleId of credDiff.staleSourceIdsToClear) {
        deps.foundation.clearCredential(subject, staleId);
      }

      const approvedOutcome = await approveAndPackageAdapter({
        manifest: candidate.manifest,
        approvedDigest: candidate.digest,
        approvedBy,
        subject,
        ...(candidate.worknerveSdkRange ? { worknerveSdkRange: candidate.worknerveSdkRange } : {}),
        ...(candidate.customModulesSource ? { customModulesSource: candidate.customModulesSource } : {}),
        ...(candidate.precompiledMjsByRel ? { precompiledMjsByRel: candidate.precompiledMjsByRel } : {}),
        ...(candidate.compiledModuleDigests ? { compiledModuleDigests: candidate.compiledModuleDigests } : {}),
        validationReport: candidate.validationReport,
        packageAsPlugin: true,
        registerInProfile: true
      });
      if (!approvedOutcome.ok) {
        return Object.freeze({
          ok: false as const,
          status: 400,
          error: Object.freeze({ code: approvedOutcome.error.code, message: approvedOutcome.error.message })
        });
      }

      stagedPullCandidatesByDigest.delete(expectedDigest);
      latestValidationReportByDigest.set(candidate.digest, candidate.validationReport);
      deps.ensureAutoBackgroundSync(subject, { runNow: true });
      deps.notifyDataChanged(subject);

      return Object.freeze({
        ok: true as const,
        installed: true as const,
        sourceKind: candidate.sourceKind,
        digest: candidate.digest,
        packageId: candidate.manifest.packageId,
        packageVersion: candidate.manifest.packageVersion,
        topologyCount: candidate.manifest.topology.length,
        newSourceIds: credDiff.newSourceIds,
        preservedSourceIds: credDiff.preservedSourceIds
      });
    }

    const resolved = await resolveAndValidatePullCandidate(params.source ?? '', params.kind, params.registry, params.gitAuth, subject);
    if (!resolved.ok) return resolved;
    stagePullCandidate(resolved.candidate);
    const credDiff = computePullCredentialDiff(resolved.candidate.manifest, subject);

    return Object.freeze({
      ok: true as const,
      staged: true as const,
      sourceKind: resolved.candidate.sourceKind,
      digest: resolved.candidate.digest,
      packageId: resolved.candidate.manifest.packageId,
      packageVersion: resolved.candidate.manifest.packageVersion,
      topologyCount: resolved.candidate.manifest.topology.length,
      sources: credDiff.sources,
      sdkCheck: resolved.candidate.sdkCheck,
      validationReport: resolved.candidate.validationReport,
      newSourceIds: credDiff.newSourceIds,
      preservedSourceIds: credDiff.preservedSourceIds
    });
  }

  const ensureObservationWorkspaceDir = (): string => { const d = deps.pathOps.join(deps.dataRootDir, 'observation-workspace'); mkdirSync(d, { recursive: true }); return d; };
  const dispose = (): void => {
    stagedPullCandidatesByDigest.clear();
    for (const fn of activeL2Disposers.splice(0)) { try { fn(); } catch (e) { void e; } }
  };

  return Object.freeze({
    latestValidationReportByDigest, customModulesSourceByDigest,
    stageSetupCandidate, getStagedSetupCandidate, deleteStagedSetupCandidate,
    getInstalledPluginName: () => installedAdapterPluginName,
    setInstalledPluginName: (n: string | undefined) => { installedAdapterPluginName = n; },
    sweepBrowserProfilesOnStartup, purgeSubjectBrowserProfileSync, purgeSubjectBrowserProfileAsync,
    archiveApprovedManifest, loadArchivedManifestByDigest, hasArchivedManifest, loadValidationReportForDigest,
    rebindInstalledPackages, rebindInstalledPackagesAsync, hasValidRollbackTarget, performSafeRollback,
    approveAndPackageAdapter, verifyAdapterPluginRegistration, registerAdapterPlugin, installFromSource,
    previewCandidateManifest, saveSessionBinding, listSessionBindings, deleteSessionBinding,
    loadSessionBindings, saveSessionBindings, clearSessionBindings, collectAvailableGroupKeys,
    buildAdapterDetailsPayload, discoverCandidateManifests, ensureObservationWorkspaceDir, dispose
  });
}
