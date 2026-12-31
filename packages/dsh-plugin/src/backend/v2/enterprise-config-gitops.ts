import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import type { CalendarDayFacet, PersonIdentityBinding } from '@worknerve/contracts/kernel';
import type { AntiHerdSyncCoordinator } from './anti-herd-sync.ts';
import { execSilentCommand } from './silent-exec.ts';

/**
 * Single-Slot Transparent Enterprise Config (Decision A3), Zero-Deadlock GitOps
 * Subscribe/Update/Rollback & Non-Secret Personal Profile Export/Import (Layer 2 Track B).
 */

export const ENTERPRISE_CONFIG_SCHEMA_VERSION = 'worknerve.enterprise-config/v2';
export const SUBSCRIPTIONS_SCHEMA_VERSION = 'worknerve.subscriptions/v2';
export const PERSONAL_PROFILE_SCHEMA_VERSION = 'worknerve.personal-profile/v2';
export const DEFAULT_ENTERPRISE_CONFIG_FILENAME = 'worknerve.enterprise.json';
export const ENTERPRISE_CONFIG_CANDIDATE_FILENAMES = Object.freeze([
  'worknerve.enterprise.json',
  'worknerve.enterprise-config.json',
  'enterprise-config.json',
  '.worknerve/config.json'
] as const);

export type EnterpriseSubscriptionSourceKind = 'git' | 'http-json' | 'local-file' | 'deploy-token';

export type EnterpriseConfigV2 = Readonly<{
  schemaVersion: typeof ENTERPRISE_CONFIG_SCHEMA_VERSION;
  packageId: string; version: string; name: string; description?: string;
  sources: readonly Readonly<Record<string, unknown>>[];
  correlationRules: readonly Readonly<Record<string, unknown>>[];
  portalMappings: readonly Readonly<Record<string, unknown>>[];
  calendars: readonly Readonly<Record<string, unknown>>[];
}>;

export type EnterpriseSubscription = Readonly<{
  sourceKind: EnterpriseSubscriptionSourceKind; urlOrPath: string;
  pinnedRef: string; pinnedSha: string; etag: string | null;
  installedVersion: string; updatedAt: string; configDigest: string;
  packageId?: string; name?: string; configSubpath?: string;
}>;

export type EnterpriseSubscriptionsState = Readonly<{
  schemaVersion: typeof SUBSCRIPTIONS_SCHEMA_VERSION;
  active: EnterpriseSubscription | null; previous: EnterpriseSubscription | null;
  history: readonly EnterpriseSubscription[];
}>;

export type SubscribeEnterpriseInput = Readonly<{
  sourceKind: EnterpriseSubscriptionSourceKind; urlOrPath: string;
  ref?: string; configSubpath?: string;
  deployToken?: string; deployTokenHeader?: string; deployTokenQueryParam?: string;
}>;

export type EnterpriseConfigValidationResult =
  | Readonly<{ ok: true; config: EnterpriseConfigV2; digest: string }>
  | Readonly<{ ok: false; errors: readonly string[]; secretViolations: readonly string[] }>;
export type GitOpsSubscribeResult =
  | Readonly<{ ok: true; subscription: EnterpriseSubscription; config: EnterpriseConfigV2; previous: EnterpriseSubscription | null; summary: string }>
  | Readonly<{ ok: false; authRequired?: boolean; reason: string; errors?: readonly string[]; secretViolations?: readonly string[] }>;
export type GitOpsCheckUpdateResult = Readonly<{
  ok: boolean; authRequired?: boolean; hasUpdate: boolean;
  currentVersion: string | null; latestVersion?: string | null;
  latestRef: string | null; latestSha?: string | null; etag?: string | null; summary: string;
}>;
export type GitOpsApplyUpdateResult =
  | Readonly<{ ok: true; updated: boolean; subscription: EnterpriseSubscription; config: EnterpriseConfigV2; previous: EnterpriseSubscription | null; summary: string }>
  | Readonly<{ ok: false; authRequired?: boolean; reason: string; errors?: readonly string[]; secretViolations?: readonly string[] }>;
export type GitOpsRollbackResult =
  | Readonly<{ ok: true; subscription: EnterpriseSubscription; config: EnterpriseConfigV2; previous: EnterpriseSubscription | null; summary: string }>
  | Readonly<{ ok: false; reason: string }>;

export type PersonalSourceAssetKind =
  | 'gitlab' | 'github' | 'jenkins' | 'ical' | 'portal' | 'cli-gh' | 'cli-glab' | 'external-command';

export type PersonalSourceAssetScope = 'personal' | 'system';

export type SystemAdapterAnchors = Readonly<{
  repos?: readonly string[];
  jenkinsPrefixes?: readonly string[];
  serviceNames?: readonly string[];
}>;

export type PersonalSourceAsset = Readonly<{
  sourceId: string;
  kind: PersonalSourceAssetKind;
  name: string;
  scope: PersonalSourceAssetScope;
  readOnly: true;
  systemSlug?: string;
  anchors?: SystemAdapterAnchors;
  baseUrl?: string;
  spaceId?: string;
  projectPath?: string;
  jobPath?: string;
  repo?: string;
  deployFacet?: 'ci.deploy.sit' | 'ci.deploy.uat' | 'ci.deploy.prod';
  anchorNodeId?: string;
  portalConfig?: Readonly<Record<string, unknown>>;
  capabilityRef?: string;
  command?: string;
  args?: readonly string[];
  timeoutMs?: number;
  intervalMs?: number;
  enabled?: boolean;
  requiresLocalApproval?: boolean;
}>;

export type PersonalProfileV2 = Readonly<{
  schemaVersion: typeof PERSONAL_PROFILE_SCHEMA_VERSION; exportedAt: string; subscription: EnterpriseSubscription | null;
  identityBindings: readonly PersonIdentityBinding[]; personalCalendars: readonly CalendarDayFacet[];
  repoRemoteUrls: readonly string[]; personalSources?: readonly PersonalSourceAsset[];
  preferences: Readonly<Record<string, unknown>>;
}>;
export type PersonalProfileExportInput = Readonly<{
  subscription?: EnterpriseSubscription | null; identityBindings?: readonly PersonIdentityBinding[];
  personalCalendars?: readonly CalendarDayFacet[]; repoRemoteUrls?: readonly string[];
  personalSources?: readonly PersonalSourceAsset[];
  preferences?: Readonly<Record<string, unknown>>; nowIso?: () => string;
}>;
export type PersonalProfileImportResult =
  | Readonly<{ ok: true; profile: PersonalProfileV2 }>
  | Readonly<{ ok: false; errors: readonly string[]; secretViolations: readonly string[] }>;
export type EnterpriseConfigChangeEvent = Readonly<{
  reason: 'subscribe' | 'update' | 'rollback';
  active: EnterpriseSubscription | null; previous: EnterpriseSubscription | null; config: EnterpriseConfigV2 | null;
}>;
export type EnterpriseGitOpsManagerOptions = Readonly<{
  stateDir: string; syncCoordinator?: Pick<AntiHerdSyncCoordinator, 'quiesce' | 'resume'>;
  onConfigChanged?: (event: EnterpriseConfigChangeEvent) => void | Promise<void>;
  fetchFn?: typeof fetch; execCommand?: typeof execSilentCommand; nowIso?: () => string; historyLimit?: number;
}>;

const FORBIDDEN_SECRET_KEY_RE =
  /(?:password|passwd|secret|token|cookie|cookies|cookie[-_]?header|authorization|api[-_]?key|access[-_]?key|bearer|private[-_]?key|session[-_]?id|credential|credentials)$/i;
const ALLOWED_META_KEY_RE = /^(?:authMode|tokenHeaderName|tokenEnvVar|credentialRef|secretRef|cookieName)$/i;
const SECRET_PATTERNS: readonly Readonly<{ label: string; re: RegExp }>[] = [
  { label: 'gitlab-pat', re: /\bglpat-[A-Za-z0-9_-]{8,}/ },
  { label: 'github-pat', re: /\b(?:ghp|gho|ghs|ghu)_[A-Za-z0-9]{12,}|\bgithub_pat_[A-Za-z0-9_]{16,}/ },
  { label: 'aws-key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { label: 'private-key', re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/ },
  { label: 'bearer-header', re: /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/i },
  { label: 'basic-header', re: /\bBasic\s+[A-Za-z0-9+/=]{8,}/i },
  { label: 'url-creds', re: /https?:\/\/[^/\s:@]+:[^/\s@]+@/i },
  { label: 'session-cookie', re: /\b(?:JSESSIONID|SESSIONID|PHPSESSID|_gitlab_session|connect\.sid)=[^;\s]{4,}/i }
];
const GIT_AUTH_ERR_RE = /(?:401|403|authentication failed|could not read username|terminal prompts disabled|permission denied|invalid username or password|access denied)/i;
const LOCAL_ABS_PATH_RE = /^(?:[a-zA-Z]:[\\/]|\\\\|\/(?:Users|home|var|tmp|opt|etc|mnt|root)\/)/;

const sha256Hex = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

function canonicalJson(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canonicalJson).join(',') + ']';
  const rec = v as Record<string, unknown>;
  return '{' + Object.keys(rec).sort().map((k) => JSON.stringify(k) + ':' + canonicalJson(rec[k])).join(',') + '}';
}

const CLI_SECRET_ARG_RE =
  /(?:^|\s)(?:--?(?:token|password|passwd|secret|api[-_]?key|auth|cookie|bearer)(?:=|\s|$)|-H\s+['"]?(?:authorization|private-token|cookie|x-api-key)\s*:)/i;
const CLI_SECRET_HEADER_ARG_RE = /^(?:authorization|private-token|cookie|x-api-key)\s*:/i;
const PERSONAL_SOURCE_KINDS = new Set<PersonalSourceAssetKind>([
  'gitlab', 'github', 'jenkins', 'ical', 'portal', 'cli-gh', 'cli-glab', 'external-command'
]);

export function detectSecrets(val: unknown, path = '$', out: string[] = []): string[] {
  if (typeof val === 'string') {
    for (const p of SECRET_PATTERNS) if (p.re.test(val)) out.push(`${path}: matched ${p.label}`);
    return out;
  }
  if (!val || typeof val !== 'object') return out;
  if (Array.isArray(val)) { val.forEach((item, i) => detectSecrets(item, `${path}[${i}]`, out)); return out; }
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    const next = `${path}.${k}`;
    if (!ALLOWED_META_KEY_RE.test(k) && FORBIDDEN_SECRET_KEY_RE.test(k) && v !== null && v !== undefined && v !== '') {
      out.push(`${next}: forbidden secret key`);
    }
    if (k === 'args') {
      if (typeof v === 'string' && (CLI_SECRET_ARG_RE.test(v) || CLI_SECRET_HEADER_ARG_RE.test(v.trim()))) {
        out.push(`${next}: inline CLI secret flag`);
      } else if (Array.isArray(v)) {
        v.forEach((arg, idx) => {
          if (typeof arg === 'string' && (CLI_SECRET_ARG_RE.test(arg) || CLI_SECRET_HEADER_ARG_RE.test(arg.trim()))) {
            out.push(`${next}[${idx}]: inline CLI secret flag`);
          }
        });
      }
    }
    detectSecrets(v, next, out);
  }
  return out;
}

export function scrubSecrets(val: unknown): unknown {
  if (typeof val === 'string') return SECRET_PATTERNS.some((p) => p.re.test(val)) ? '[REDACTED]' : val;
  if (!val || typeof val !== 'object') return val;
  if (Array.isArray(val)) return val.map(scrubSecrets);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    if (!ALLOWED_META_KEY_RE.test(k) && FORBIDDEN_SECRET_KEY_RE.test(k)) continue;
    out[k] = scrubSecrets(v);
  }
  return out;
}

export function sanitizeRemoteUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    parsed.username = '';
    parsed.password = '';
    for (const key of [...parsed.searchParams.keys()]) {
      if (FORBIDDEN_SECRET_KEY_RE.test(key) || /token|secret|key|auth/i.test(key)) parsed.searchParams.delete(key);
    }
    return parsed.toString();
  } catch {
    return trimmed.replace(/\/\/[^/\s:@]+:[^/\s@]+@/, '//');
  }
}

export function validateEnterpriseConfig(raw: unknown): EnterpriseConfigValidationResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return Object.freeze({ ok: false, errors: ['Enterprise config must be a JSON object'], secretViolations: [] });
  }
  const o = raw as Record<string, unknown>;
  const errors: string[] = [];
  if (o.schemaVersion !== ENTERPRISE_CONFIG_SCHEMA_VERSION) errors.push(`schemaVersion must be '${ENTERPRISE_CONFIG_SCHEMA_VERSION}'`);
  for (const f of ['packageId', 'version', 'name'] as const) {
    if (typeof o[f] !== 'string' || !(o[f] as string).trim()) errors.push(`${f} must be a non-empty string`);
  }
  for (const f of ['sources', 'correlationRules', 'portalMappings', 'calendars'] as const) {
    if (!Array.isArray(o[f])) errors.push(`${f} must be an array`);
  }
  const secretViolations = detectSecrets(o);
  if (secretViolations.length > 0) errors.push(`Enterprise config must contain zero secrets (${secretViolations.length} violation(s))`);
  if (errors.length > 0) return Object.freeze({ ok: false, errors: Object.freeze(errors), secretViolations: Object.freeze(secretViolations) });

  const config: EnterpriseConfigV2 = Object.freeze({
    schemaVersion: ENTERPRISE_CONFIG_SCHEMA_VERSION,
    packageId: (o.packageId as string).trim(), version: (o.version as string).trim(), name: (o.name as string).trim(),
    ...(typeof o.description === 'string' ? { description: o.description } : {}),
    sources: o.sources as readonly Readonly<Record<string, unknown>>[],
    correlationRules: o.correlationRules as readonly Readonly<Record<string, unknown>>[],
    portalMappings: o.portalMappings as readonly Readonly<Record<string, unknown>>[],
    calendars: o.calendars as readonly Readonly<Record<string, unknown>>[]
  });
  return Object.freeze({ ok: true, config, digest: sha256Hex(canonicalJson(config)) });
}

function writeFileAtomic(targetPath: string, content: string): void {
  mkdirSync(dirname(targetPath), { recursive: true });
  const tmp = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, content, 'utf8');
  try { renameSync(tmp, targetPath); } catch {
    writeFileSync(targetPath, content, 'utf8');
    try { rmSync(tmp, { force: true }); } catch { /* ignore */ }
  }
}

const isGitUrl = (u: string): boolean => /\.git(?:$|\?)/i.test(u) || /^(?:ssh:\/\/|git@)/i.test(u);
export const isLocalDiskPath = (u: string): boolean =>
  LOCAL_ABS_PATH_RE.test(u) || /^file:\/\//i.test(u.trim()) || isAbsolute(u);

export function sanitizePersonalSourceForExport(src: PersonalSourceAsset): PersonalSourceAsset {
  const scrubbed = (scrubSecrets(src) ?? {}) as Record<string, unknown>;
  const safeBaseUrl = typeof scrubbed.baseUrl === 'string' && !isLocalDiskPath(scrubbed.baseUrl)
    ? sanitizeRemoteUrl(scrubbed.baseUrl) : undefined;
  const safeCommand = typeof scrubbed.command === 'string' && !isLocalDiskPath(scrubbed.command)
    ? scrubbed.command.trim() : undefined;
  const safeArgs = Array.isArray(scrubbed.args)
    ? scrubbed.args.filter((a): a is string => typeof a === 'string' && !CLI_SECRET_ARG_RE.test(a))
    : undefined;
  const scope: PersonalSourceAssetScope = src.scope === 'system' ? 'system' : 'personal';
  return Object.freeze({
    sourceId: String(scrubbed.sourceId ?? src.sourceId).trim(),
    kind: src.kind,
    name: String(scrubbed.name ?? src.name).trim() || src.sourceId,
    scope,
    readOnly: true as const,
    ...(typeof scrubbed.systemSlug === 'string' && scrubbed.systemSlug.trim() ? { systemSlug: scrubbed.systemSlug.trim() } : {}),
    ...(src.anchors ? { anchors: scrubSecrets(src.anchors) as SystemAdapterAnchors } : {}),
    ...(safeBaseUrl ? { baseUrl: safeBaseUrl } : {}),
    ...(typeof scrubbed.spaceId === 'string' && scrubbed.spaceId.trim() ? { spaceId: scrubbed.spaceId.trim() } : {}),
    ...(typeof scrubbed.projectPath === 'string' && scrubbed.projectPath.trim() ? { projectPath: scrubbed.projectPath.trim() } : {}),
    ...(typeof scrubbed.jobPath === 'string' && scrubbed.jobPath.trim() ? { jobPath: scrubbed.jobPath.trim() } : {}),
    ...(typeof scrubbed.repo === 'string' && scrubbed.repo.trim() ? { repo: scrubbed.repo.trim() } : {}),
    ...(src.deployFacet ? { deployFacet: src.deployFacet } : {}),
    ...(typeof scrubbed.anchorNodeId === 'string' && scrubbed.anchorNodeId.trim() ? { anchorNodeId: scrubbed.anchorNodeId.trim() } : {}),
    ...(scrubbed.portalConfig && typeof scrubbed.portalConfig === 'object' && !Array.isArray(scrubbed.portalConfig)
      ? { portalConfig: scrubbed.portalConfig as Readonly<Record<string, unknown>> } : {}),
    ...(typeof scrubbed.capabilityRef === 'string' && scrubbed.capabilityRef.trim() ? { capabilityRef: scrubbed.capabilityRef.trim() } : {}),
    ...(safeCommand ? { command: safeCommand } : {}),
    ...(safeArgs ? { args: Object.freeze(safeArgs) } : {}),
    ...(typeof scrubbed.timeoutMs === 'number' ? { timeoutMs: scrubbed.timeoutMs } : {}),
    ...(typeof scrubbed.intervalMs === 'number' ? { intervalMs: scrubbed.intervalMs } : {}),
    ...(src.kind === 'external-command' ? { enabled: false, requiresLocalApproval: true } : { enabled: src.enabled !== false })
  });
}

function validateImportedPersonalSources(rawList: unknown, errors: string[]): readonly PersonalSourceAsset[] {
  if (rawList === undefined) return Object.freeze([]);
  if (!Array.isArray(rawList)) { errors.push('personalSources must be an array'); return Object.freeze([]); }
  const out: PersonalSourceAsset[] = [];
  rawList.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { errors.push(`personalSources[${idx}] must be an object`); return; }
    const item = raw as Record<string, unknown>;
    const sourceId = typeof item.sourceId === 'string' ? item.sourceId.trim() : '';
    const kind = typeof item.kind === 'string' ? item.kind.trim() : '';
    if (!sourceId) errors.push(`personalSources[${idx}].sourceId is required`);
    if (!PERSONAL_SOURCE_KINDS.has(kind as PersonalSourceAssetKind)) errors.push(`personalSources[${idx}].kind is unsupported: ${kind}`);
    if (item.readOnly === false) errors.push(`personalSources[${idx}] must be readOnly`);
    if (typeof item.baseUrl === 'string' && item.baseUrl.trim() && isLocalDiskPath(item.baseUrl)) {
      errors.push(`personalSources[${idx}].baseUrl must not be a local disk path`);
    }
    if (typeof item.command === 'string' && item.command.trim() && isLocalDiskPath(item.command)) {
      errors.push(`personalSources[${idx}].command must not contain a machine-local disk path`);
    }
    if (sourceId && PERSONAL_SOURCE_KINDS.has(kind as PersonalSourceAssetKind)) {
      out.push(sanitizePersonalSourceForExport({
        ...(item as unknown as PersonalSourceAsset),
        sourceId,
        kind: kind as PersonalSourceAssetKind,
        name: typeof item.name === 'string' && item.name.trim() ? item.name.trim() : sourceId,
        scope: item.scope === 'system' ? 'system' : 'personal',
        readOnly: true
      }));
    }
  });
  return Object.freeze(out);
}

function extractQueryToken(urlOrPath: string, param = 'deploy_token'): string | undefined {
  if (!/^https?:\/\//i.test(urlOrPath)) return undefined;
  try { const u = new URL(urlOrPath); return u.searchParams.get(param) ?? u.searchParams.get('token') ?? undefined; } catch { return undefined; }
}

export function exportPersonalProfile(input: PersonalProfileExportInput): PersonalProfileV2 {
  const nowIso = input.nowIso ?? (() => new Date().toISOString());
  const sub = input.subscription
    ? Object.freeze({ ...input.subscription, urlOrPath: input.subscription.sourceKind === 'local-file' ? input.subscription.urlOrPath : sanitizeRemoteUrl(input.subscription.urlOrPath) })
    : null;
  const repoRemoteUrls = Array.from(new Set(
    (input.repoRemoteUrls ?? []).map((u) => sanitizeRemoteUrl(String(u))).filter((u) => u.length > 0 && !isLocalDiskPath(u))
  ));
  const personalSources = (input.personalSources ?? []).map(sanitizePersonalSourceForExport);
  return Object.freeze({
    schemaVersion: PERSONAL_PROFILE_SCHEMA_VERSION, exportedAt: nowIso(), subscription: sub,
    identityBindings: Object.freeze((input.identityBindings ?? []).map((b) => scrubSecrets(b) as PersonIdentityBinding)),
    personalCalendars: Object.freeze((input.personalCalendars ?? []).map((c) => scrubSecrets(c) as CalendarDayFacet)),
    repoRemoteUrls: Object.freeze(repoRemoteUrls),
    ...(personalSources.length > 0 ? { personalSources: Object.freeze(personalSources) } : {}),
    preferences: Object.freeze((scrubSecrets(input.preferences ?? {}) ?? {}) as Readonly<Record<string, unknown>>)
  });
}

export function importPersonalProfile(rawJson: string | unknown): PersonalProfileImportResult {
  let parsed: unknown = rawJson;
  if (typeof rawJson === 'string') {
    try { parsed = JSON.parse(rawJson); } catch (err) {
      return Object.freeze({ ok: false, errors: [`Invalid JSON: ${err instanceof Error ? err.message : String(err)}`], secretViolations: [] });
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return Object.freeze({ ok: false, errors: ['Personal profile must be a JSON object'], secretViolations: [] });
  }
  const o = parsed as Record<string, unknown>;
  const errors: string[] = [];
  if (o.schemaVersion !== PERSONAL_PROFILE_SCHEMA_VERSION) errors.push(`schemaVersion must be '${PERSONAL_PROFILE_SCHEMA_VERSION}'`);
  if (!Array.isArray(o.identityBindings)) errors.push('identityBindings must be an array');
  if (!Array.isArray(o.personalCalendars)) errors.push('personalCalendars must be an array');
  if (!Array.isArray(o.repoRemoteUrls)) errors.push('repoRemoteUrls must be an array');
  else for (const u of o.repoRemoteUrls) {
    if (typeof u !== 'string' || !u.trim() || isLocalDiskPath(u)) {
      errors.push(`repoRemoteUrls must contain remote URLs, not local disk paths: ${String(u)}`);
    }
  }
  if (!o.preferences || typeof o.preferences !== 'object' || Array.isArray(o.preferences)) errors.push('preferences must be an object');
  const personalSources = validateImportedPersonalSources(o.personalSources, errors);
  const secretViolations = detectSecrets(o);
  if (secretViolations.length > 0) errors.push(`Personal profile must not contain secrets (${secretViolations.length} violation(s))`);
  if (errors.length > 0) return Object.freeze({ ok: false, errors: Object.freeze(errors), secretViolations: Object.freeze(secretViolations) });

  return Object.freeze({
    ok: true,
    profile: Object.freeze({
      schemaVersion: PERSONAL_PROFILE_SCHEMA_VERSION,
      exportedAt: typeof o.exportedAt === 'string' ? o.exportedAt : new Date().toISOString(),
      subscription: (o.subscription ?? null) as EnterpriseSubscription | null,
      identityBindings: Object.freeze([...(o.identityBindings as PersonIdentityBinding[])]),
      personalCalendars: Object.freeze([...(o.personalCalendars as CalendarDayFacet[])]),
      repoRemoteUrls: Object.freeze((o.repoRemoteUrls as string[]).map(sanitizeRemoteUrl)),
      ...(personalSources.length > 0 ? { personalSources } : {}),
      preferences: Object.freeze({ ...(o.preferences as Record<string, unknown>) })
    })
  });
}

type FetchOutcome =
  | Readonly<{ ok: true; notModified?: false; rawConfig: unknown; pinnedRef: string; pinnedSha: string; etag: string | null }>
  | Readonly<{ ok: true; notModified: true; pinnedRef: string; pinnedSha: string; etag: string | null }>
  | Readonly<{ ok: false; authRequired?: boolean; reason: string }>;

type GitShaOutcome = Readonly<{ ok: true; sha: string } | { ok: false; authRequired?: boolean; reason: string }>;

export function createEnterpriseGitOpsManager(options: EnterpriseGitOpsManagerOptions) {
  const stateDir = resolve(options.stateDir);
  const subscriptionsPath = join(stateDir, 'subscriptions.json');
  const configsDir = join(stateDir, 'enterprise-configs');
  const fetchFn = options.fetchFn ?? globalThis.fetch;
  const execCommand = options.execCommand ?? execSilentCommand;
  const nowIso = options.nowIso ?? (() => new Date().toISOString());
  const historyLimit = Math.max(2, options.historyLimit ?? 20);
  const runtimeDeployTokens = new Map<string, string>();

  const loadSubscriptions = (): EnterpriseSubscriptionsState => {
    const empty = Object.freeze({ schemaVersion: SUBSCRIPTIONS_SCHEMA_VERSION, active: null, previous: null, history: [] });
    if (!existsSync(subscriptionsPath)) return empty;
    try {
      const p = JSON.parse(readFileSync(subscriptionsPath, 'utf8')) as Partial<EnterpriseSubscriptionsState>;
      return Object.freeze({ schemaVersion: SUBSCRIPTIONS_SCHEMA_VERSION, active: p.active ?? null, previous: p.previous ?? null, history: Array.isArray(p.history) ? p.history : [] });
    } catch { return empty; }
  };
  const loadCachedConfig = (digest?: string): EnterpriseConfigV2 | null => {
    if (!digest) return null;
    const p = join(configsDir, `${digest}.json`);
    if (!existsSync(p)) return null;
    try { const r = validateEnterpriseConfig(JSON.parse(readFileSync(p, 'utf8'))); return r.ok ? r.config : null; } catch { return null; }
  };
  let state: EnterpriseSubscriptionsState = loadSubscriptions();
  let activeConfig: EnterpriseConfigV2 | null = loadCachedConfig(state.active?.configDigest);

  const commitSwap = async (
    reason: 'subscribe' | 'update' | 'rollback',
    nextActive: EnterpriseSubscription, nextPrevious: EnterpriseSubscription | null,
    nextConfig: EnterpriseConfigV2, cacheConfig: boolean, afterWrite?: () => void
  ): Promise<void> => {
    await options.syncCoordinator?.quiesce();
    try {
      mkdirSync(configsDir, { recursive: true });
      if (cacheConfig) writeFileAtomic(join(configsDir, `${nextActive.configDigest}.json`), JSON.stringify(nextConfig, null, 2));
      const nextState: EnterpriseSubscriptionsState = Object.freeze({
        schemaVersion: SUBSCRIPTIONS_SCHEMA_VERSION, active: nextActive, previous: nextPrevious,
        history: Object.freeze([nextActive, ...state.history].slice(0, historyLimit))
      });
      writeFileAtomic(subscriptionsPath, JSON.stringify(nextState, null, 2));
      state = nextState;
      activeConfig = nextConfig;
      afterWrite?.();
    } finally {
      options.syncCoordinator?.resume();
    }
    await options.onConfigChanged?.({ reason, active: state.active, previous: state.previous, config: activeConfig });
  };

  const resolveConfigPathInDir = (dirPath: string, configSubpath?: string): string | null => {
    if (configSubpath && configSubpath.trim()) {
      const explicit = join(dirPath, configSubpath.trim());
      return existsSync(explicit) ? explicit : null;
    }
    for (const candidate of ENTERPRISE_CONFIG_CANDIDATE_FILENAMES) {
      const full = join(dirPath, candidate);
      if (existsSync(full)) return full;
    }
    return null;
  };

  const fetchLocal = (urlOrPath: string, configSubpath?: string, ref?: string): FetchOutcome => {
    const resolvedPath = resolve(urlOrPath);
    if (!existsSync(resolvedPath)) return Object.freeze({ ok: false, reason: `Local enterprise config path not found: ${resolvedPath}` });
    const cfgPath = statSync(resolvedPath).isDirectory()
      ? resolveConfigPathInDir(resolvedPath, configSubpath)
      : resolvedPath;
    if (!cfgPath || !existsSync(cfgPath)) {
      const expected = configSubpath ?? ENTERPRISE_CONFIG_CANDIDATE_FILENAMES.join(' | ');
      return Object.freeze({ ok: false, reason: `Config file not found inside directory (${expected}): ${resolvedPath}` });
    }
    try {
      const text = readFileSync(cfgPath, 'utf8');
      return Object.freeze({ ok: true, rawConfig: JSON.parse(text), pinnedRef: ref ?? 'local', pinnedSha: sha256Hex(text), etag: null });
    } catch (err) {
      return Object.freeze({ ok: false, reason: `Failed to parse local config: ${err instanceof Error ? err.message : String(err)}` });
    }
  };

  const fetchHttp = async (
    url: string,
    opts: { etag?: string | null; ref?: string; deployToken?: string; deployTokenHeader?: string; deployTokenQueryParam?: string }
  ): Promise<FetchOutcome> => {
    let targetUrl = url;
    const headers: Record<string, string> = { accept: 'application/json' };
    if (opts.etag) headers['If-None-Match'] = opts.etag;
    if (opts.deployToken) {
      if (opts.deployTokenQueryParam) {
        const u = new URL(url); u.searchParams.set(opts.deployTokenQueryParam, opts.deployToken); targetUrl = u.toString();
      } else {
        const hdr = opts.deployTokenHeader ?? 'Authorization';
        headers[hdr] = hdr.toLowerCase() === 'authorization' ? `Bearer ${opts.deployToken}` : opts.deployToken;
      }
    }
    let res: Response;
    try { res = await fetchFn(targetUrl, { method: 'GET', headers }); }
    catch (err) { return Object.freeze({ ok: false, reason: `HTTP fetch failed: ${err instanceof Error ? err.message : String(err)}` }); }
    if (res.status === 304) return Object.freeze({ ok: true, notModified: true, pinnedRef: opts.ref ?? 'http', pinnedSha: '', etag: res.headers.get('etag') ?? opts.etag ?? null });
    if (res.status === 401 || res.status === 403) return Object.freeze({ ok: false, authRequired: true, reason: `HTTP ${res.status} authentication required for enterprise config` });
    if (!res.ok) return Object.freeze({ ok: false, reason: `HTTP ${res.status} fetching enterprise config` });
    try {
      const text = await res.text();
      return Object.freeze({ ok: true, rawConfig: JSON.parse(text), pinnedRef: opts.ref ?? 'http', pinnedSha: sha256Hex(text), etag: res.headers.get('etag') ?? null });
    } catch (err) { return Object.freeze({ ok: false, reason: `Invalid JSON response: ${err instanceof Error ? err.message : String(err)}` }); }
  };

  const gitFail = (res: { stderr: string; error?: string }, fallback: string) => {
    const detail = (res.stderr || res.error || fallback).trim();
    const authRequired = GIT_AUTH_ERR_RE.test(detail);
    return Object.freeze({ ok: false as const, authRequired, reason: authRequired ? 'Git authentication required (run interactive git login or use deploy-token/http-json/local-file)' : detail });
  };

  const resolveGitSha = async (repoUrl: string, ref: string, deployToken?: string): Promise<GitShaOutcome> => {
    const args = deployToken ? ['-c', `http.extraHeader=Authorization: Bearer ${deployToken}`, 'ls-remote', repoUrl, ref] : ['ls-remote', repoUrl, ref];
    const res = await execCommand({ command: 'git', args, timeoutMs: 12_000, useWindowsSchannel: true });
    if (!res.ok) return gitFail(res, 'git ls-remote failed');
    const sha = res.stdout.split(/\r?\n/).find((l) => l.trim().length > 0)?.trim().split(/\s+/)[0];
    return sha ? Object.freeze({ ok: true, sha }) : Object.freeze({ ok: false, reason: `Git ref '${ref}' not found in remote repository` });
  };

  const fetchGit = async (repoUrl: string, opts: { ref?: string; configSubpath?: string; deployToken?: string }): Promise<FetchOutcome> => {
    const targetRef = opts.ref?.trim() || 'HEAD';
    const isExactSha = /^[0-9a-f]{40}$/i.test(targetRef);
    const remoteRes: GitShaOutcome = isExactSha ? Object.freeze({ ok: true, sha: targetRef }) : await resolveGitSha(repoUrl, targetRef, opts.deployToken);
    if (!remoteRes.ok) return remoteRes;

    const stagingDir = mkdtempSync(join(tmpdir(), 'wn-gitops-'));
    try {
      const authArgs = opts.deployToken ? ['-c', `http.extraHeader=Authorization: Bearer ${opts.deployToken}`] : [];
      const cloneArgs = [...authArgs, 'clone', '--depth', '1', ...(!isExactSha && targetRef !== 'HEAD' ? ['--branch', targetRef] : []), repoUrl, stagingDir];
      const cloneRes = await execCommand({ command: 'git', args: cloneArgs, timeoutMs: 25_000, useWindowsSchannel: true });
      if (!cloneRes.ok) return gitFail(cloneRes, 'git clone failed');
      if (isExactSha) {
        const fetchRes = await execCommand({ command: 'git', args: [...authArgs, 'fetch', '--depth', '1', 'origin', targetRef], cwd: stagingDir, timeoutMs: 15_000, useWindowsSchannel: true });
        if (!fetchRes.ok) return gitFail(fetchRes, 'git fetch sha failed');
        const coRes = await execCommand({ command: 'git', args: ['checkout', targetRef], cwd: stagingDir, timeoutMs: 5_000 });
        if (!coRes.ok) return gitFail(coRes, 'git checkout sha failed');
      }
      const headRes = await execCommand({ command: 'git', args: ['rev-parse', 'HEAD'], cwd: stagingDir, timeoutMs: 5_000 });
      const cfgPath = resolveConfigPathInDir(stagingDir, opts.configSubpath);
      if (!cfgPath) {
        const expected = opts.configSubpath ?? ENTERPRISE_CONFIG_CANDIDATE_FILENAMES.join(' | ');
        return Object.freeze({ ok: false, reason: `Missing enterprise config (${expected}) in repository` });
      }
      return Object.freeze({ ok: true, rawConfig: JSON.parse(readFileSync(cfgPath, 'utf8')), pinnedRef: targetRef, pinnedSha: headRes.ok && headRes.stdout.trim() ? headRes.stdout.trim() : remoteRes.sha, etag: null });
    } catch (err) {
      return Object.freeze({ ok: false, reason: `Git config load error: ${err instanceof Error ? err.message : String(err)}` });
    } finally {
      try { rmSync(stagingDir, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  };

  const fetchSource = async (input: SubscribeEnterpriseInput, etag?: string | null): Promise<FetchOutcome> => {
    if (input.sourceKind === 'local-file') return fetchLocal(input.urlOrPath, input.configSubpath, input.ref);
    if (input.sourceKind === 'http-json') return fetchHttp(input.urlOrPath, { etag, ref: input.ref });
    if (input.sourceKind === 'git') return fetchGit(input.urlOrPath, { ref: input.ref, configSubpath: input.configSubpath });
    const token = input.deployToken ?? extractQueryToken(input.urlOrPath, input.deployTokenQueryParam);
    const cleanUrl = sanitizeRemoteUrl(input.urlOrPath);
    return isGitUrl(cleanUrl)
      ? fetchGit(cleanUrl, { ref: input.ref, configSubpath: input.configSubpath, deployToken: token })
      : fetchHttp(cleanUrl, { etag, ref: input.ref, deployToken: token, deployTokenHeader: input.deployTokenHeader, deployTokenQueryParam: input.deployTokenQueryParam });
  };

  const subscribe = async (input: SubscribeEnterpriseInput): Promise<GitOpsSubscribeResult> => {
    const cleanUrl = input.sourceKind === 'local-file' ? resolve(input.urlOrPath) : sanitizeRemoteUrl(input.urlOrPath);
    const deployToken = input.deployToken ?? extractQueryToken(input.urlOrPath, input.deployTokenQueryParam);
    const fetched = await fetchSource(input);
    if (!fetched.ok) return fetched;
    if (fetched.notModified) return Object.freeze({ ok: false, reason: 'Unexpected 304 during initial subscribe' });
    const val = validateEnterpriseConfig(fetched.rawConfig);
    if (!val.ok) return Object.freeze({ ok: false, reason: val.errors.join('; '), errors: val.errors, secretViolations: val.secretViolations });

    const nextSub: EnterpriseSubscription = Object.freeze({
      sourceKind: input.sourceKind, urlOrPath: cleanUrl, pinnedRef: fetched.pinnedRef, pinnedSha: fetched.pinnedSha,
      etag: fetched.etag, installedVersion: val.config.version, updatedAt: nowIso(), configDigest: val.digest,
      packageId: val.config.packageId, name: val.config.name, ...(input.configSubpath ? { configSubpath: input.configSubpath } : {})
    });
    const prev = state.active;
    await commitSwap('subscribe', nextSub, prev, val.config, true, () => {
      if (input.sourceKind === 'deploy-token' && deployToken) runtimeDeployTokens.set(cleanUrl, deployToken);
    });
    return Object.freeze({
      ok: true,
      subscription: nextSub,
      config: val.config,
      previous: prev,
      summary: `Subscribed to ${val.config.name} (${val.config.version})`
    });
  };

  const checkForUpdates = async (opts?: { deployToken?: string }): Promise<GitOpsCheckUpdateResult> => {
    const active = state.active;
    if (!active) return Object.freeze({ ok: false, hasUpdate: false, currentVersion: null, latestRef: null, summary: 'No active enterprise subscription' });
    const token = opts?.deployToken ?? runtimeDeployTokens.get(active.urlOrPath);
    if (active.sourceKind === 'git' || (active.sourceKind === 'deploy-token' && isGitUrl(active.urlOrPath))) {
      const remote = await resolveGitSha(active.urlOrPath, active.pinnedRef, token);
      if (!remote.ok) return Object.freeze({ ok: false, authRequired: remote.authRequired, hasUpdate: false, currentVersion: active.installedVersion, latestRef: active.pinnedRef, summary: remote.reason });
      const hasUpdate = remote.sha !== active.pinnedSha;
      return Object.freeze({ ok: true, hasUpdate, currentVersion: active.installedVersion, latestRef: active.pinnedRef, latestSha: remote.sha, summary: hasUpdate ? `Update available: ${active.pinnedSha.slice(0, 8)} -> ${remote.sha.slice(0, 8)}` : 'Up to date' });
    }
    const fetched = await fetchSource({ sourceKind: active.sourceKind, urlOrPath: active.urlOrPath, ref: active.pinnedRef, configSubpath: active.configSubpath, deployToken: token }, active.etag);
    if (!fetched.ok) return Object.freeze({ ok: false, authRequired: fetched.authRequired, hasUpdate: false, currentVersion: active.installedVersion, latestRef: active.pinnedRef, summary: fetched.reason });
    if (fetched.notModified) return Object.freeze({ ok: true, hasUpdate: false, currentVersion: active.installedVersion, latestRef: active.pinnedRef, etag: fetched.etag, summary: 'Up to date (304 Not Modified)' });
    const val = validateEnterpriseConfig(fetched.rawConfig);
    if (!val.ok) return Object.freeze({ ok: false, hasUpdate: false, currentVersion: active.installedVersion, latestRef: active.pinnedRef, summary: `Invalid upstream config: ${val.errors.join('; ')}` });
    const hasUpdate = val.digest !== active.configDigest || val.config.version !== active.installedVersion;
    return Object.freeze({ ok: true, hasUpdate, currentVersion: active.installedVersion, latestVersion: val.config.version, latestRef: fetched.pinnedRef, latestSha: fetched.pinnedSha, etag: fetched.etag, summary: hasUpdate ? `Update available: ${active.installedVersion} -> ${val.config.version}` : 'Up to date' });
  };

  const applyUpdate = async (opts?: { ref?: string; deployToken?: string }): Promise<GitOpsApplyUpdateResult> => {
    const active = state.active;
    if (!active) return Object.freeze({ ok: false, reason: 'No active enterprise subscription to update' });
    const token = opts?.deployToken ?? runtimeDeployTokens.get(active.urlOrPath);
    const fetched = await fetchSource({ sourceKind: active.sourceKind, urlOrPath: active.urlOrPath, ref: opts?.ref ?? active.pinnedRef, configSubpath: active.configSubpath, deployToken: token }, active.etag);
    if (!fetched.ok) return fetched;
    if (fetched.notModified && activeConfig) return Object.freeze({ ok: true, updated: false, subscription: active, config: activeConfig, previous: state.previous, summary: 'Already up to date (304 Not Modified)' });
    if (fetched.notModified) return Object.freeze({ ok: false, reason: 'Active cached config missing locally' });
    const val = validateEnterpriseConfig(fetched.rawConfig);
    if (!val.ok) return Object.freeze({ ok: false, reason: val.errors.join('; '), errors: val.errors, secretViolations: val.secretViolations });
    if (val.digest === active.configDigest && fetched.pinnedSha === active.pinnedSha && activeConfig) {
      return Object.freeze({ ok: true, updated: false, subscription: active, config: activeConfig, previous: state.previous, summary: 'Already up to date' });
    }
    const nextSub: EnterpriseSubscription = Object.freeze({
      ...active, pinnedRef: fetched.pinnedRef, pinnedSha: fetched.pinnedSha, etag: fetched.etag,
      installedVersion: val.config.version, updatedAt: nowIso(), configDigest: val.digest,
      packageId: val.config.packageId, name: val.config.name
    });
    await commitSwap('update', nextSub, active, val.config, true);
    return Object.freeze({ ok: true, updated: true, subscription: nextSub, config: val.config, previous: active, summary: `Updated enterprise config from ${active.installedVersion} to ${nextSub.installedVersion}` });
  };

  const rollbackToPrevious = async (): Promise<GitOpsRollbackResult> => {
    const prev = state.previous;
    const current = state.active;
    if (!prev) return Object.freeze({ ok: false, reason: 'No previous enterprise subscription available for rollback' });
    const prevConfig = loadCachedConfig(prev.configDigest);
    if (!prevConfig) return Object.freeze({ ok: false, reason: `Cached config for previous digest ${prev.configDigest} not found` });
    const restored: EnterpriseSubscription = Object.freeze({ ...prev, updatedAt: nowIso() });
    await commitSwap('rollback', restored, current, prevConfig, false);
    return Object.freeze({ ok: true, subscription: restored, config: prevConfig, previous: current, summary: `Rolled back enterprise config to ${restored.installedVersion}` });
  };

  return Object.freeze({ getStatus: () => Object.freeze({ subscriptions: state, activeConfig }), subscribe, checkForUpdates, applyUpdate, rollbackToPrevious });
}

export type EnterpriseGitOpsManager = ReturnType<typeof createEnterpriseGitOpsManager>;
