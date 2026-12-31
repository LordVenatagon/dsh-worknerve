import { basename } from 'node:path';
import type {
  CalendarDayFacet, CalendarReleaseStatus, CalendarWorkStatus, CivilDate, ClaimFacet,
  EntityClaimPayload, KernelFactInput, ProbeAuthMode, RelationEdgePayload,
  ScheduleRevisionPayload, SourceWatermark, WorkMode
} from '@worknerve/contracts/kernel';
import {
  detectSecrets, scrubSecrets, type PersonalSourceAssetKind
} from './enterprise-config-gitops.ts';
import { collectPortalFacts, type DeclarativePortalConfig, type PortalFetchLike } from './portal-collector.ts';
import { execSilentCommand } from './silent-exec.ts';
import {
  syncThinGitHub, syncThinGitLab, syncThinIcal, syncThinJenkins,
  type FetchLike, type SilentExecFn, type ThinSyncResult
} from './tier-collectors.ts';
import type { StoredCookieRecord, StoredStaticCredentialRecord } from './unified-auth-engine.ts';

/**
 * Unified Pluggable Adapter Registry (ADR-0005 / ADR-0006 / ADR-0007 / ADR-0008).
 *
 * - Single self-describing descriptor contract across `personal | enterprise | system` scopes.
 * - All inbound sources emit standard ADR-0007 Fact primitives (deterministic, zero LLM).
 * - External CLI & read-only command adapters route exclusively through `execSilentCommand`.
 */

export type AdapterScope = 'personal' | 'enterprise' | 'system';
export type AdapterOrigin = 'builtin' | 'local-discovery' | 'personal' | 'team-package' | 'system-package';
export type AdapterFieldType = 'text' | 'url' | 'password' | 'select' | 'json';

export type AdapterFieldSpec = Readonly<{
  key: string;
  label: string;
  type: AdapterFieldType;
  required?: boolean;
  placeholder?: string;
  defaultValue?: string;
  options?: readonly Readonly<{ value: string; label: string }>[];
}>;

export type DeployFacet = Extract<ClaimFacet, 'ci.deploy.sit' | 'ci.deploy.uat' | 'ci.deploy.prod'>;

export type AdapterSyncTarget = Readonly<{
  kind: PersonalSourceAssetKind;
  sourceId: string;
  host: string;
  baseUrl: string;
  spaceId: string;
  scope: AdapterScope;
  origin: AdapterOrigin;
  intervalMs: number;
  projectPath?: string;
  jobPath?: string;
  repo?: string;
  deployFacet?: DeployFacet;
  anchorNodeId?: string;
  portalConfig?: DeclarativePortalConfig;
  command?: string;
  args?: readonly string[];
  timeoutMs?: number;
  capabilityRef?: string;
}>;

export const DEV_CLI_PROBE_CANDIDATES = Object.freeze([
  'git', 'gh', 'glab', 'kubectl', 'docker', 'helm', 'az', 'gcloud', 'aws', 'tea', 'acli'
] as const);

export type InstalledDevCliInfo = Readonly<{
  tool: string;
  available: true;
  authenticated?: boolean;
}>;

/**
 * Fast, silent, non-interactive PATH presence check for real dev CLIs (< 1.5s, zero console windows).
 * Returns ONLY executables genuinely present on this host; never fabricates uninstalled tools.
 */
export async function probeInstalledDevClis(
  options?: Readonly<{
    exec?: SilentExecFn;
    candidates?: readonly string[];
    authByTool?: Readonly<Record<string, boolean | undefined>>;
    timeoutMs?: number;
  }>
): Promise<readonly InstalledDevCliInfo[]> {
  const run = options?.exec ?? execSilentCommand;
  const candidates = options?.candidates ?? DEV_CLI_PROBE_CANDIDATES;
  const timeoutMs = Math.min(1_200, Math.max(250, options?.timeoutMs ?? 900));
  const lookupCmd = process.platform === 'win32' ? 'where.exe' : 'which';
  const results = await Promise.all(candidates.map(async (tool) => {
    const res = await run({ command: lookupCmd, args: [tool], timeoutMs, maxOutputBytes: 4_096 }).catch(() => null);
    if (!res?.ok || !res.stdout.trim()) return null;
    const auth = options?.authByTool?.[tool];
    return Object.freeze({ tool, available: true as const, ...(typeof auth === 'boolean' ? { authenticated: auth } : {}) });
  }));
  return Object.freeze(results.filter((item): item is InstalledDevCliInfo => item !== null));
}

export type AdapterSyncContext = Readonly<{
  target: AdapterSyncTarget;
  etag?: string;
  author: string;
  startAuthorSeq: number;
  nowMs: number;
  staticCreds: ReadonlyMap<string, StoredStaticCredentialRecord>;
  hostCookies: ReadonlyMap<string, StoredCookieRecord>;
  priorBaselineCount?: number;
  fetchImpl?: FetchLike & PortalFetchLike;
  exec?: SilentExecFn;
}>;

export type AdapterSyncOutput = Readonly<{
  ok: boolean;
  notModified: boolean;
  etag?: string;
  facts: readonly KernelFactInput[];
  watermark: SourceWatermark;
  driftReport?: string;
}>;

export type AdapterDescriptor = Readonly<{
  id: string;
  kind: PersonalSourceAssetKind;
  name: string;
  description: string;
  scope: AdapterScope;
  origin: AdapterOrigin;
  readOnly: true;
  capabilityRef?: string;
  supportsOssProbe?: boolean;
  defaultAuthMode: ProbeAuthMode;
  authModes: readonly ProbeAuthMode[];
  fields: readonly AdapterFieldSpec[];
  sync: (ctx: AdapterSyncContext) => Promise<AdapterSyncOutput>;
}>;

export type AdapterDescriptorPublic = Omit<AdapterDescriptor, 'sync'>;

export type AdapterRegistry = Readonly<{
  register: (descriptor: AdapterDescriptor) => void;
  get: (kindOrId: string) => AdapterDescriptor | undefined;
  list: () => readonly AdapterDescriptorPublic[];
  syncTarget: (ctx: AdapterSyncContext) => Promise<AdapterSyncOutput>;
}>;

const DEFAULT_POLL_MS = 300_000;
const MAX_EXTERNAL_FACTS = 2_000;
const WORK_MODES = new Set<WorkMode>(['requirement', 'incident-or-todo', 'tech-debt', 'release-train']);
const CLAIM_FACETS = new Set<ClaimFacet>(['portal.lifecycle', 'vcs.merge', 'ci.deploy.sit', 'ci.deploy.uat', 'ci.deploy.prod', 'human.note']);
const RELATION_KINDS = new Set<RelationEdgePayload['relationKind']>(['implements', 'merges', 'deploys', 'blocks', 'depends-on', 'anchors-release']);
const WORK_STATUSES = new Set<CalendarWorkStatus>(['workday', 'weekend', 'statutory-holiday', 'makeup-workday']);
const RELEASE_STATUSES = new Set<CalendarReleaseStatus>(['open', 'freeze', 'release-window']);
const FORBIDDEN_SHELL_EXECUTABLES = new Set([
  'cmd', 'command', 'powershell', 'pwsh', 'git-bash',
  'sh', 'bash', 'zsh', 'dash', 'ksh', 'csh', 'fish',
  'wsl', 'cscript', 'wscript', 'mshta'
]);

export function isForbiddenShellCommand(command: string): boolean {
  const rawName = basename(command.trim().replace(/^["']|["']$/g, '')).toLowerCase();
  const baseName = rawName.replace(/\.(?:exe|cmd|bat|com)$/i, '');
  return !baseName || FORBIDDEN_SHELL_EXECUTABLES.has(baseName);
}

const asRec = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
const readStr = (r: Record<string, unknown> | undefined, ...keys: string[]): string | undefined => {
  if (!r) return undefined;
  for (const k of keys) if (typeof r[k] === 'string' && (r[k] as string).trim()) return (r[k] as string).trim();
  return undefined;
};

function findStaticCred(creds: ReadonlyMap<string, StoredStaticCredentialRecord>, host: string, kind?: string) {
  if (kind) { const scoped = creds.get(`${host}::${kind}`); if (scoped) return scoped; }
  const direct = creds.get(host);
  if (direct && (!kind || !direct.platformHint || direct.platformHint.toLowerCase() === kind)) return direct;
  const bare = host.split(':')[0];
  for (const [k, v] of creds.entries()) {
    const kh = k.split('::')[0];
    if ((kh === host || kh.split(':')[0] === bare) && (!kind || !v.platformHint || v.platformHint.toLowerCase() === kind)) return v;
  }
  return undefined;
}

function findValidCookie(cookies: ReadonlyMap<string, StoredCookieRecord>, host: string, nowMs: number): string | undefined {
  const m = cookies.get(host) ?? [...cookies.entries()].find(([k]) => k.split(':')[0] === host.split(':')[0])?.[1];
  if (!m?.cookieHeader) return undefined;
  if (m.expiresAt) { const exp = Date.parse(m.expiresAt); if (Number.isFinite(exp) && exp <= nowMs) return undefined; }
  return m.cookieHeader;
}

type BuiltAuthSpec = Readonly<{ authHeader?: string; token?: string; extraHeaders?: Readonly<Record<string, string>> }>;

function buildAuthSpec(cred: StoredStaticCredentialRecord | undefined, platform: string): BuiltAuthSpec {
  if (!cred) return Object.freeze({});
  const raw = cred.secretValue?.trim() ?? '';
  if (cred.authMode === 'custom-header') {
    const name = cred.fields?.headerName?.trim() || cred.fields?.header?.trim() || cred.fields?.customHeaderName?.trim() || 'X-Api-Key';
    const val = cred.fields?.headerValue?.trim() || raw || cred.fields?.token?.trim() || '';
    if (!val) return Object.freeze({});
    return name.toLowerCase() === 'authorization' ? Object.freeze({ authHeader: val }) : Object.freeze({ extraHeaders: Object.freeze({ [name]: val }) });
  }
  if (cred.authMode === 'bearer') {
    const val = raw || cred.fields?.token?.trim() || '';
    return val ? Object.freeze({ authHeader: /^Bearer\s+/i.test(val) ? val : `Bearer ${val}` }) : Object.freeze({});
  }
  if (cred.authMode === 'basic' || (cred.authMode === 'token' && (cred.fields?.username || cred.fields?.user))) {
    const user = (cred.fields?.username ?? cred.fields?.user ?? '').trim();
    const pass = (cred.fields?.password ?? cred.fields?.token ?? raw).trim();
    if (user && pass) return Object.freeze({ authHeader: `Basic ${Buffer.from(pass.startsWith(`${user}:`) ? pass : `${user}:${pass}`).toString('base64')}` });
    if (/^Basic\s+/i.test(raw)) return Object.freeze({ authHeader: raw });
    if (raw) return Object.freeze({ authHeader: `Basic ${Buffer.from(raw.includes(':') ? raw : `${raw}:`).toString('base64')}` });
    return Object.freeze({});
  }
  const tok = raw || cred.fields?.token?.trim() || cred.fields?.privateToken?.trim() || cred.fields?.private_token?.trim() || '';
  if (!tok) return Object.freeze({});
  if (platform === 'gitlab') return Object.freeze({ token: tok });
  if (platform === 'jenkins') {
    return Object.freeze({ authHeader: tok.includes(':') ? `Basic ${Buffer.from(tok).toString('base64')}` : (/^(?:Basic|Bearer)\s+/i.test(tok) ? tok : `Bearer ${tok}`) });
  }
  return Object.freeze({ authHeader: /^(?:Basic|Bearer|Token)\s+/i.test(tok) ? tok : `Bearer ${tok}` });
}

function makeWatermarkOutput(
  ctx: AdapterSyncContext, kind: string, ok: boolean, health: SourceWatermark['health'],
  opts?: Readonly<{ httpStatus?: number; entityCount?: number; reason?: string; extraFacts?: readonly KernelFactInput[] }>
): AdapterSyncOutput {
  const extra = opts?.extraFacts ?? [];
  const seq = ctx.startAuthorSeq + extra.length;
  const watermark: SourceWatermark = Object.freeze({
    sourceId: ctx.target.sourceId, kind, health, observedMs: ctx.nowMs,
    watermarkAt: new Date(ctx.nowMs).toISOString(), ttlMs: DEFAULT_POLL_MS,
    ...(opts?.httpStatus !== undefined ? { httpStatus: opts.httpStatus } : {}),
    ...(opts?.entityCount !== undefined ? { entityCount: opts.entityCount } : (health === 'fresh' ? { entityCount: 0 } : {})),
    ...(opts?.reason ? { reason: opts.reason } : {})
  });
  const wmFact: KernelFactInput = Object.freeze({
    id: `${ctx.target.sourceId}:wm:${seq}`, author: ctx.author, authorKind: 'adapter',
    authorSeq: seq, occHlc: ctx.nowMs + seq, kind: 'source.watermark', payload: watermark
  });
  return Object.freeze({ ok, notModified: false, facts: Object.freeze([...extra, wmFact]), watermark });
}

async function discoverAndSyncMulti(
  ctx: AdapterSyncContext, endpoint: string, headers: Record<string, string>, label: string, wmKind: string,
  extractItems: (body: unknown) => string[], syncOne: (itemPath: string, seqOffset: number) => Promise<ThinSyncResult>
): Promise<AdapterSyncOutput> {
  const fetcher: FetchLike = ctx.fetchImpl ?? ((u, init) => fetch(u, init));
  let res: Response;
  try { res = await fetcher(endpoint, { method: 'GET', headers, signal: AbortSignal.timeout(15_000) }); }
  catch (err) { return makeWatermarkOutput(ctx, wmKind, false, 'error', { reason: `${label} discovery error: ${(err instanceof Error ? err.message : String(err)).slice(0, 160)}` }); }
  if (res.status === 401 || res.status === 403) return makeWatermarkOutput(ctx, wmKind, false, 'expired', { httpStatus: res.status, reason: `${label} HTTP ${res.status}` });
  if (!res.ok) return makeWatermarkOutput(ctx, wmKind, false, 'error', { httpStatus: res.status, reason: `${label} HTTP ${res.status}` });
  let body: unknown;
  try { body = await res.json(); } catch { return makeWatermarkOutput(ctx, wmKind, false, 'error', { httpStatus: res.status, reason: `${label} discovery invalid JSON` }); }
  const targets = extractItems(body).slice(0, 3);
  if (targets.length === 0) return makeWatermarkOutput(ctx, wmKind, true, 'fresh', { httpStatus: res.status, entityCount: 0 });
  const combined: KernelFactInput[] = [];
  let seq = ctx.startAuthorSeq, totalEntities = 0, allOk = true, lastReason: string | undefined;
  for (const itemPath of targets) {
    const sub = await syncOne(itemPath, seq);
    for (const f of sub.facts) if (f.kind !== 'source.watermark') { combined.push(f); seq++; }
    totalEntities += sub.watermark.entityCount ?? 0;
    if (!sub.ok) { allOk = false; lastReason = sub.watermark.reason; }
  }
  return makeWatermarkOutput(ctx, wmKind, allOk, allOk ? 'fresh' : 'error', { httpStatus: res.status, entityCount: totalEntities, reason: lastReason, extraFacts: combined });
}

export async function syncLocalCliAdapter(ctx: AdapterSyncContext, tool: 'gh' | 'glab'): Promise<AdapterSyncOutput> {
  const run = ctx.exec ?? execSilentCommand;
  const wmKind = `t1-${tool}`;
  const repo = ctx.target.repo?.trim() || ctx.target.projectPath?.trim();
  const args = tool === 'gh'
    ? ['api', '--method', 'GET', repo ? `/repos/${repo.replace(/^\/+|\/+$/g, '')}/issues?state=open&per_page=20` : '/user/issues?filter=assigned&state=open&per_page=20']
    : ['api', '--method', 'GET', repo ? `projects/${encodeURIComponent(repo)}/merge_requests?state=opened&per_page=20` : 'merge_requests?scope=assigned_to_me&state=opened&per_page=20'];
  const res = await run({ command: tool, args, timeoutMs: 10_000, maxOutputBytes: 512 * 1024 });
  if (!res.ok) {
    const detail = (res.stderr || res.error || `${tool} exit ${res.exitCode}`).trim();
    const isAuth = /401|403|not logged|authenticate|token|login/i.test(detail);
    const isMissing = /ENOENT|not found|not recognized/i.test(detail);
    return makeWatermarkOutput(ctx, wmKind, false, isMissing ? 'offline' : (isAuth ? 'expired' : 'error'), { reason: `${tool} CLI failed: ${detail.slice(0, 160)}` });
  }
  let parsed: unknown;
  try { parsed = JSON.parse(res.stdout); } catch {
    return makeWatermarkOutput(ctx, wmKind, false, 'error', { reason: `${tool} CLI returned non-JSON output` });
  }
  const items = Array.isArray(parsed) ? parsed : [];
  const facts: KernelFactInput[] = [];
  let seq = ctx.startAuthorSeq;
  for (const raw of items.slice(0, 50)) {
    const item = asRec(raw);
    if (!item) continue;
    const num = Number(tool === 'gh' ? item.number : item.iid);
    if (!Number.isFinite(num)) continue;
    const title = readStr(item, 'title') ?? `${tool.toUpperCase()} #${num}`;
    const state = (readStr(item, 'state') ?? 'open').toLowerCase();
    const issueKey = /\b([A-Z]{2,10}-\d+)\b/.exec(title)?.[1];
    const entityId = issueKey ?? `${tool}:${repo || 'me'}#${num}`;
    const cur = seq++;
    facts.push(Object.freeze({
      id: `${ctx.target.sourceId}:${tool}-${num}:${cur}`, author: ctx.author, authorKind: 'adapter',
      authorSeq: cur, occHlc: ctx.nowMs + cur, kind: 'entity.claim',
      payload: Object.freeze({
        entityId, workMode: 'requirement' as const, spaceId: ctx.target.spaceId, title: title.slice(0, 160),
        sourceId: ctx.target.sourceId, facet: tool === 'glab' || Boolean(item.pull_request) ? 'vcs.merge' as const : 'portal.lifecycle' as const,
        status: state === 'merged' ? 'merged' : state === 'closed' ? 'done' : 'in-progress',
        observedMs: ctx.nowMs, scheduleState: 'tbd' as const, startDate: null, plannedDate: null
      })
    }));
  }
  return makeWatermarkOutput(ctx, wmKind, true, 'fresh', { entityCount: facts.length, extraFacts: facts });
}

export async function syncExternalCommandAdapter(ctx: AdapterSyncContext): Promise<AdapterSyncOutput> {
  const wmKind = 'external-command';
  const cmd = ctx.target.command?.trim() ?? '';
  if (!cmd || isForbiddenShellCommand(cmd)) {
    return makeWatermarkOutput(ctx, wmKind, false, 'error', { reason: `Blocked or invalid external command: ${cmd || '<empty>'}` });
  }
  const args = ctx.target.args ?? [];
  const argSecrets = detectSecrets({ args });
  if (argSecrets.length > 0) {
    return makeWatermarkOutput(ctx, wmKind, false, 'error', { reason: 'External command arguments contain forbidden secret patterns' });
  }
  const timeoutMs = Math.min(15_000, Math.max(500, ctx.target.timeoutMs ?? 8_000));
  const run = ctx.exec ?? execSilentCommand;
  const res = await run({ command: cmd, args, timeoutMs, maxOutputBytes: 512 * 1024 });
  if (!res.ok) {
    return makeWatermarkOutput(ctx, wmKind, false, 'error', {
      reason: res.timedOut ? `External command timed out after ${timeoutMs}ms` : `External command failed (code ${res.exitCode ?? 'err'}): ${(res.stderr || res.error || '').slice(0, 140)}`
    });
  }
  let parsed: unknown;
  try { parsed = JSON.parse(res.stdout); } catch {
    return makeWatermarkOutput(ctx, wmKind, false, 'error', { reason: 'External command stdout must be valid JSON' });
  }
  const rawFacts = Array.isArray(parsed) ? parsed : (Array.isArray(asRec(parsed)?.facts) ? (asRec(parsed)!.facts as unknown[]) : null);
  if (!rawFacts) return makeWatermarkOutput(ctx, wmKind, false, 'error', { reason: 'External command JSON must be a Fact array or { facts: [...] }' });
  if (rawFacts.length > MAX_EXTERNAL_FACTS) {
    return makeWatermarkOutput(ctx, wmKind, false, 'error', { reason: `External command exceeded max ${MAX_EXTERNAL_FACTS} facts per run` });
  }
  const scopedSpaceId = ctx.target.spaceId || `space:${ctx.target.scope}:${ctx.target.sourceId}`;
  const accepted: KernelFactInput[] = [];
  let seq = ctx.startAuthorSeq;
  for (let i = 0; i < rawFacts.length; i++) {
    const rec = asRec(rawFacts[i]);
    if (!rec) return makeWatermarkOutput(ctx, wmKind, false, 'error', { reason: `Fact[${i}] must be an object` });
    if (rec.authorKind !== undefined && rec.authorKind !== 'adapter') {
      return makeWatermarkOutput(ctx, wmKind, false, 'error', { reason: `Fact[${i}] forged non-adapter authorKind` });
    }
    const kind = readStr(rec, 'kind');
    const payload = asRec(rec.payload);
    if (!kind || !payload) return makeWatermarkOutput(ctx, wmKind, false, 'error', { reason: `Fact[${i}] missing kind or payload` });
    if (kind === 'source.watermark') continue;
    if (detectSecrets(payload).length > 0) {
      return makeWatermarkOutput(ctx, wmKind, false, 'error', { reason: `Fact[${i}] rejected: payload contains secret pattern` });
    }
    const cur = seq++;
    if (kind === 'entity.claim') {
      const entityId = readStr(payload, 'entityId');
      const status = readStr(payload, 'status');
      const workMode = (readStr(payload, 'workMode') ?? 'requirement') as WorkMode;
      const facet = (readStr(payload, 'facet') ?? 'portal.lifecycle') as ClaimFacet;
      if (!entityId || !status || !WORK_MODES.has(workMode) || !CLAIM_FACETS.has(facet)) {
        return makeWatermarkOutput(ctx, wmKind, false, 'error', { reason: `Fact[${i}] invalid entity.claim schema` });
      }
      const cleanPayload: EntityClaimPayload = Object.freeze({
        entityId, workMode, spaceId: scopedSpaceId, sourceId: ctx.target.sourceId, facet, status,
        ...(readStr(payload, 'title') ? { title: readStr(payload, 'title')!.slice(0, 180) } : {}),
        observedMs: ctx.nowMs,
        ...(payload.scheduleState === 'scheduled' || payload.scheduleState === 'tbd' || payload.scheduleState === 'unbounded' ? { scheduleState: payload.scheduleState } : {}),
        ...(typeof payload.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(payload.startDate) ? { startDate: payload.startDate as CivilDate } : {}),
        ...(typeof payload.plannedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(payload.plannedDate) ? { plannedDate: payload.plannedDate as CivilDate } : {}),
        ...(asRec(payload.rawMetadata) ? { rawMetadata: scrubSecrets(payload.rawMetadata) as Readonly<Record<string, string | number | boolean | null>> } : {})
      });
      accepted.push(Object.freeze({ id: `${ctx.target.sourceId}:ext:${cur}`, author: ctx.author, authorKind: 'adapter', authorSeq: cur, occHlc: ctx.nowMs + cur, kind: 'entity.claim', payload: cleanPayload }));
    } else if (kind === 'relation.link') {
      const edgeId = readStr(payload, 'edgeId'), fromId = readStr(payload, 'fromId'), toId = readStr(payload, 'toId');
      const relationKind = readStr(payload, 'relationKind') as RelationEdgePayload['relationKind'] | undefined;
      if (!edgeId || !fromId || !toId || !relationKind || !RELATION_KINDS.has(relationKind)) {
        return makeWatermarkOutput(ctx, wmKind, false, 'error', { reason: `Fact[${i}] invalid relation.link schema` });
      }
      const cleanPayload: RelationEdgePayload = Object.freeze({
        edgeId, fromId, toId, relationKind, sourceId: ctx.target.sourceId,
        ...(readStr(payload, 'commitSha') ? { commitSha: readStr(payload, 'commitSha') } : {}),
        ...(readStr(payload, 'repo') ? { repo: readStr(payload, 'repo') } : {}),
        ...(readStr(payload, 'evidence') ? { evidence: readStr(payload, 'evidence')!.slice(0, 180) } : {})
      });
      accepted.push(Object.freeze({ id: `${ctx.target.sourceId}:ext:${cur}`, author: ctx.author, authorKind: 'adapter', authorSeq: cur, occHlc: ctx.nowMs + cur, kind: 'relation.link', payload: cleanPayload }));
    } else if (kind === 'calendar.day') {
      const civilDate = readStr(payload, 'civilDate');
      const workStatus = readStr(payload, 'workStatus') as CalendarWorkStatus | undefined;
      const releaseStatus = readStr(payload, 'releaseStatus') as CalendarReleaseStatus | undefined;
      if (!civilDate || !/^\d{4}-\d{2}-\d{2}$/.test(civilDate) || !workStatus || !WORK_STATUSES.has(workStatus) || !releaseStatus || !RELEASE_STATUSES.has(releaseStatus)) {
        return makeWatermarkOutput(ctx, wmKind, false, 'error', { reason: `Fact[${i}] invalid calendar.day schema` });
      }
      const cleanPayload: CalendarDayFacet = Object.freeze({
        civilDate: civilDate as CivilDate, workStatus, releaseStatus,
        ...(readStr(payload, 'label') ? { label: readStr(payload, 'label')!.slice(0, 80) } : {})
      });
      accepted.push(Object.freeze({ id: `${ctx.target.sourceId}:ext:${cur}`, author: ctx.author, authorKind: 'adapter', authorSeq: cur, occHlc: ctx.nowMs + cur, kind: 'calendar.day', payload: cleanPayload }));
    } else if (kind === 'schedule.revision') {
      const entityId = readStr(payload, 'entityId'), revisedAt = readStr(payload, 'revisedAt'), source = readStr(payload, 'source');
      if (!entityId || !revisedAt || (source !== 'portal-audit' && source !== 'poll-inferred' && source !== 'human-confirmed')) {
        return makeWatermarkOutput(ctx, wmKind, false, 'error', { reason: `Fact[${i}] invalid schedule.revision schema` });
      }
      const cleanPayload: ScheduleRevisionPayload = Object.freeze({
        entityId, revisedAt, source,
        fromDate: typeof payload.fromDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(payload.fromDate) ? (payload.fromDate as CivilDate) : null,
        toDate: typeof payload.toDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(payload.toDate) ? (payload.toDate as CivilDate) : null,
        ...(readStr(payload, 'reason') ? { reason: readStr(payload, 'reason')!.slice(0, 160) } : {})
      });
      accepted.push(Object.freeze({ id: `${ctx.target.sourceId}:ext:${cur}`, author: ctx.author, authorKind: 'adapter', authorSeq: cur, occHlc: ctx.nowMs + cur, kind: 'schedule.revision', payload: cleanPayload }));
    } else {
      return makeWatermarkOutput(ctx, wmKind, false, 'error', { reason: `Fact[${i}] unsupported inbound kind "${kind}"` });
    }
  }
  return makeWatermarkOutput(ctx, wmKind, true, 'fresh', { entityCount: accepted.length, extraFacts: accepted });
}

export function createDefaultAdapterRegistry(): AdapterRegistry {
  const byKind = new Map<string, AdapterDescriptor>();
  const register = (d: AdapterDescriptor) => { byKind.set(d.kind, d); byKind.set(d.id, d); };
  const builtins: readonly AdapterDescriptor[] = [
    {
      id: 'builtin.portal', kind: 'portal', name: '业务门户 / 项目系统', description: '自研需求/任务门户（支持表单登录或声明式 JSON 映射）',
      scope: 'personal', origin: 'builtin', readOnly: true, supportsOssProbe: false, defaultAuthMode: 'username-password',
      authModes: ['username-password', 'browser-session', 'form', 'multi-field', 'otp', 'qr', 'token', 'bearer', 'custom-header'],
      fields: [{ key: 'baseUrl', label: '平台地址', type: 'url', required: true, placeholder: 'https://portal.corp.example.com' }],
      sync: async (ctx) => {
        if (!ctx.target.portalConfig) return makeWatermarkOutput(ctx, 't3-portal', false, 'error', { reason: 'Portal declarative mapping not configured' });
        const auth = buildAuthSpec(findStaticCred(ctx.staticCreds, ctx.target.host, 'portal'), 'portal');
        const cfg: DeclarativePortalConfig = auth.extraHeaders
          ? Object.freeze({ ...ctx.target.portalConfig, endpoint: Object.freeze({ ...ctx.target.portalConfig.endpoint, headers: Object.freeze({ ...(ctx.target.portalConfig.endpoint.headers ?? {}), ...auth.extraHeaders }) }) })
          : ctx.target.portalConfig;
        return collectPortalFacts(cfg, {
          cookieHeader: findValidCookie(ctx.hostCookies, ctx.target.host, ctx.nowMs), authHeader: auth.authHeader,
          etag: ctx.etag, author: ctx.author, startAuthorSeq: ctx.startAuthorSeq, nowMs: ctx.nowMs,
          ...(ctx.priorBaselineCount ? { priorBaselineCount: ctx.priorBaselineCount } : {}), ...(ctx.fetchImpl ? { fetchImpl: ctx.fetchImpl } : {})
        });
      }
    },
    {
      id: 'builtin.gitlab', kind: 'gitlab', name: 'GitLab', description: '合并请求与提交线索（留空项目路径即按本人权限自动发现）',
      scope: 'personal', origin: 'builtin', readOnly: true, capabilityRef: 'vcs.gitlab.rest', supportsOssProbe: true, defaultAuthMode: 'token',
      authModes: ['token', 'bearer', 'custom-header'],
      fields: [
        { key: 'baseUrl', label: '实例地址', type: 'url', required: true, placeholder: 'https://gitlab.example.com' },
        { key: 'projectPath', label: '项目路径（可选）', type: 'text', required: false, placeholder: 'group/repo（留空自动发现）' }
      ],
      sync: async (ctx) => {
        const auth = buildAuthSpec(findStaticCred(ctx.staticCreds, ctx.target.host, 'gitlab'), 'gitlab');
        if (ctx.target.projectPath) {
          return syncThinGitLab({ sourceId: ctx.target.sourceId, baseUrl: ctx.target.baseUrl, spaceId: ctx.target.spaceId, projectPath: ctx.target.projectPath, ...auth, etag: ctx.etag, author: ctx.author, startAuthorSeq: ctx.startAuthorSeq, nowMs: ctx.nowMs, ...(ctx.fetchImpl ? { fetchImpl: ctx.fetchImpl } : {}) });
        }
        const headers: Record<string, string> = { accept: 'application/json', ...(auth.extraHeaders ?? {}) };
        if (auth.authHeader) headers.Authorization = auth.authHeader; else if (auth.token) headers['PRIVATE-TOKEN'] = auth.token;
        return discoverAndSyncMulti(
          ctx, `${ctx.target.baseUrl.trim().replace(/\/+$/, '')}/api/v4/projects?membership=true&per_page=3`, headers, 'GitLab', 't2-gitlab',
          (body) => Array.isArray(body) ? body.map((p) => readStr(asRec(p), 'path_with_namespace')).filter((x): x is string => Boolean(x)) : [],
          (projectPath, seq) => syncThinGitLab({ sourceId: ctx.target.sourceId, baseUrl: ctx.target.baseUrl, spaceId: ctx.target.spaceId, projectPath, ...auth, author: ctx.author, startAuthorSeq: seq, nowMs: ctx.nowMs, ...(ctx.fetchImpl ? { fetchImpl: ctx.fetchImpl } : {}) })
        );
      }
    },
    {
      id: 'builtin.github', kind: 'github', name: 'GitHub', description: 'Issue、PR 与里程碑排期（支持 PAT 或本机 gh 一键启用）',
      scope: 'personal', origin: 'builtin', readOnly: true, capabilityRef: 'vcs.github.rest', supportsOssProbe: true, defaultAuthMode: 'token',
      authModes: ['token', 'bearer'],
      fields: [
        { key: 'baseUrl', label: '实例地址', type: 'url', required: true, placeholder: 'https://github.com', defaultValue: 'https://github.com' },
        { key: 'repo', label: '仓库（可选）', type: 'text', required: false, placeholder: 'owner/repo（留空同步我参与的事项）' }
      ],
      sync: async (ctx) => {
        const auth = buildAuthSpec(findStaticCred(ctx.staticCreds, ctx.target.host, 'github'), 'github');
        return syncThinGitHub({ sourceId: ctx.target.sourceId, baseUrl: ctx.target.baseUrl, spaceId: ctx.target.spaceId, repo: ctx.target.repo, authHeader: auth.authHeader, extraHeaders: auth.extraHeaders, etag: ctx.etag, author: ctx.author, startAuthorSeq: ctx.startAuthorSeq, nowMs: ctx.nowMs, ...(ctx.fetchImpl ? { fetchImpl: ctx.fetchImpl } : {}) });
      }
    },
    {
      id: 'builtin.jenkins', kind: 'jenkins', name: 'Jenkins', description: 'CI 构建与环境发布信号（留空任务路径自动发现）',
      scope: 'personal', origin: 'builtin', readOnly: true, capabilityRef: 'ci.jenkins.rest', supportsOssProbe: true, defaultAuthMode: 'basic',
      authModes: ['basic', 'token', 'bearer'],
      fields: [
        { key: 'baseUrl', label: '实例地址', type: 'url', required: true, placeholder: 'https://jenkins.example.com' },
        { key: 'jobPath', label: '任务路径（可选）', type: 'text', required: false, placeholder: 'job-name（留空自动发现）' }
      ],
      sync: async (ctx) => {
        const auth = buildAuthSpec(findStaticCred(ctx.staticCreds, ctx.target.host, 'jenkins'), 'jenkins');
        if (ctx.target.jobPath) {
          return syncThinJenkins({ sourceId: ctx.target.sourceId, baseUrl: ctx.target.baseUrl, spaceId: ctx.target.spaceId, jobPath: ctx.target.jobPath, authHeader: auth.authHeader, extraHeaders: auth.extraHeaders, etag: ctx.etag, deployFacet: ctx.target.deployFacet, anchorNodeId: ctx.target.anchorNodeId, author: ctx.author, startAuthorSeq: ctx.startAuthorSeq, nowMs: ctx.nowMs, ...(ctx.fetchImpl ? { fetchImpl: ctx.fetchImpl } : {}) });
        }
        const headers: Record<string, string> = { accept: 'application/json', ...(auth.extraHeaders ?? {}) };
        if (auth.authHeader) headers.Authorization = auth.authHeader;
        return discoverAndSyncMulti(
          ctx, `${ctx.target.baseUrl.trim().replace(/\/+$/, '')}/api/json?tree=jobs[name]`, headers, 'Jenkins', 't2-jenkins',
          (body) => { const jobs = asRec(body)?.jobs; return Array.isArray(jobs) ? jobs.map((j) => readStr(asRec(j), 'name')).filter((x): x is string => Boolean(x)) : []; },
          (jobPath, seq) => syncThinJenkins({ sourceId: ctx.target.sourceId, baseUrl: ctx.target.baseUrl, spaceId: ctx.target.spaceId, jobPath, authHeader: auth.authHeader, extraHeaders: auth.extraHeaders, deployFacet: ctx.target.deployFacet, anchorNodeId: ctx.target.anchorNodeId, author: ctx.author, startAuthorSeq: seq, nowMs: ctx.nowMs, ...(ctx.fetchImpl ? { fetchImpl: ctx.fetchImpl } : {}) })
        );
      }
    },
    {
      id: 'builtin.ical', kind: 'ical', name: '日历订阅 (iCal)', description: '封网日历、发版窗口或个人 .ics 订阅链接',
      scope: 'personal', origin: 'builtin', readOnly: true, capabilityRef: 'calendar.ical', supportsOssProbe: true, defaultAuthMode: 'bearer',
      authModes: ['bearer', 'token', 'basic'],
      fields: [{ key: 'baseUrl', label: '日历链接 (.ics)', type: 'url', required: true, placeholder: 'https://calendar.example.com/team.ics' }],
      sync: async (ctx) => {
        const auth = buildAuthSpec(findStaticCred(ctx.staticCreds, ctx.target.host, 'ical') ?? findStaticCred(ctx.staticCreds, ctx.target.host, 'calendar'), 'ical');
        return syncThinIcal({ sourceId: ctx.target.sourceId, baseUrl: ctx.target.baseUrl, spaceId: ctx.target.spaceId, authHeader: auth.authHeader, extraHeaders: auth.extraHeaders, etag: ctx.etag, author: ctx.author, startAuthorSeq: ctx.startAuthorSeq, nowMs: ctx.nowMs, ...(ctx.fetchImpl ? { fetchImpl: ctx.fetchImpl } : {}) });
      }
    },
    {
      id: 'builtin.cli-gh', kind: 'cli-gh', name: '本机 GitHub CLI (gh)', description: '零凭据复用本机已登录 gh 只读同步',
      scope: 'personal', origin: 'local-discovery', readOnly: true, capabilityRef: 'vcs.cli.gh', defaultAuthMode: 'token', authModes: ['token'],
      fields: [{ key: 'repo', label: '仓库过滤（可选）', type: 'text', required: false, placeholder: 'owner/repo（留空同步我参与的事项）' }],
      sync: (ctx) => syncLocalCliAdapter(ctx, 'gh')
    },
    {
      id: 'builtin.cli-glab', kind: 'cli-glab', name: '本机 GitLab CLI (glab)', description: '零凭据复用本机已登录 glab 只读同步',
      scope: 'personal', origin: 'local-discovery', readOnly: true, capabilityRef: 'vcs.cli.glab', defaultAuthMode: 'token', authModes: ['token'],
      fields: [{ key: 'projectPath', label: '项目过滤（可选）', type: 'text', required: false, placeholder: 'group/repo（留空同步指派给我的 MR）' }],
      sync: (ctx) => syncLocalCliAdapter(ctx, 'glab')
    },
    {
      id: 'builtin.external-command', kind: 'external-command', name: '外部只读命令适配器', description: '运行输出标准 ADR-0007 Fact JSON 的本机只读命令',
      scope: 'personal', origin: 'personal', readOnly: true, capabilityRef: 'fact.command.readonly', defaultAuthMode: 'token', authModes: ['token'],
      fields: [
        { key: 'sourceId', label: '源标识', type: 'text', required: true, placeholder: 'custom-jira-cli' },
        { key: 'command', label: '只读命令', type: 'text', required: true, placeholder: 'node 或只读 CLI 名称（禁 shell）' },
        { key: 'args', label: '参数（空格或 JSON 数组）', type: 'text', required: false, placeholder: './read-facts.mjs --readonly' }
      ],
      sync: syncExternalCommandAdapter
    }
  ];
  for (const d of builtins) register(d);

  const list = (): readonly AdapterDescriptorPublic[] => {
    const seen = new Set<string>();
    const out: AdapterDescriptorPublic[] = [];
    for (const d of byKind.values()) {
      if (seen.has(d.id)) continue;
      seen.add(d.id);
      const { sync: _ignored, ...pub } = d;
      out.push(Object.freeze(pub));
    }
    return Object.freeze(out);
  };

  return Object.freeze({
    register,
    get: (kindOrId: string) => byKind.get(kindOrId),
    list,
    syncTarget: async (ctx: AdapterSyncContext) => {
      const desc = byKind.get(ctx.target.kind);
      if (!desc) return makeWatermarkOutput(ctx, ctx.target.kind, false, 'error', { reason: `No adapter registered for kind "${ctx.target.kind}"` });
      return desc.sync(ctx);
    }
  });
}
