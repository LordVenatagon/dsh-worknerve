import type {
  CalendarDayFacet, CalendarReleaseStatus, CalendarWorkStatus, CivilDate, ClaimFacet, KernelFactInput
} from '@worknerve/contracts/kernel';
import type { WorkNerveKernelV2 } from '@worknerve/core/structure';
import type { AntiHerdSyncCoordinator, SourceSyncRunContext } from './anti-herd-sync.ts';
import type { EnterpriseConfigV2, EnterpriseGitOpsManager } from './enterprise-config-gitops.ts';
import { collectPortalFacts, type DeclarativePortalConfig, type PortalFetchLike } from './portal-collector.ts';
import {
  collectL0LocalFacts, syncThinGitHub, syncThinGitLab, syncThinIcal, syncThinJenkins,
  type FetchLike, type ScannedLocalRepoSummary, type ThinSyncResult
} from './tier-collectors.ts';
import { normalizeHostKey, type StoredCookieRecord, type StoredStaticCredentialRecord } from './unified-auth-engine.ts';

/**
 * End-to-End Host Sync Orchestrator (ADR-0008 v2 · Track 2).
 * Bridges monotonic kernel author sequences, L0 local Git + calendar sync,
 * GitOps enterprise configs, standalone auth credentials, and Anti-Herd scheduling.
 */

type KernelWithAuthorSeq = WorkNerveKernelV2 & Readonly<{
  getNextAuthorSeq?: (author: string) => number;
  getAuthorState?: (author: string) => Readonly<{ lastSeq?: number }> | null | undefined;
}>;

export type RunL0SyncSafeOptions = Readonly<{
  kernel: WorkNerveKernelV2; repoPaths: readonly string[]; includeCalendarDays?: boolean;
  sourceId?: string; author?: string; nowMs?: number;
}>;
export type RunL0SyncSafeResult = Readonly<{
  ok: boolean; sourceId: string; acceptedCount: number; rejectedCount: number;
  repoCount: number; calendarDayCount: number; repos: readonly ScannedLocalRepoSummary[];
}>;
export type EnterpriseSourceSyncDeps = Readonly<{
  kernel: WorkNerveKernelV2; syncCoordinator: AntiHerdSyncCoordinator; gitops: EnterpriseGitOpsManager;
  staticCreds: ReadonlyMap<string, StoredStaticCredentialRecord>;
  hostCookies: ReadonlyMap<string, StoredCookieRecord>;
  sourceId?: string; fetchImpl?: FetchLike & PortalFetchLike; nowMs?: () => number;
}>;
export type EnterpriseSourceKind = 'gitlab' | 'jenkins' | 'portal' | 'github' | 'ical';
export type EnterpriseSourceSyncItemResult = Readonly<{
  sourceId: string; kind: EnterpriseSourceKind; ok: boolean;
  skipped: boolean; notModified: boolean; acceptedCount: number; rejectedCount: number; reason?: string;
}>;
export type EnterpriseSourceSyncSummary = Readonly<{
  ok: boolean; syncedCount: number; acceptedCount: number; rejectedCount: number;
  calendarDaysIngested: number; results: readonly EnterpriseSourceSyncItemResult[];
}>;

type DeployFacet = Extract<ClaimFacet, 'ci.deploy.sit' | 'ci.deploy.uat' | 'ci.deploy.prod'>;
type ResolvedSyncTarget =
  | Readonly<{ kind: 'gitlab'; sourceId: string; host: string; baseUrl: string; spaceId: string; projectPath?: string; intervalMs: number }>
  | Readonly<{ kind: 'jenkins'; sourceId: string; host: string; baseUrl: string; spaceId: string; jobPath?: string; deployFacet?: DeployFacet; anchorNodeId?: string; intervalMs: number }>
  | Readonly<{ kind: 'github'; sourceId: string; host: string; baseUrl: string; spaceId: string; repo?: string; intervalMs: number }>
  | Readonly<{ kind: 'ical'; sourceId: string; host: string; baseUrl: string; spaceId: string; intervalMs: number }>
  | Readonly<{ kind: 'portal'; sourceId: string; host: string; config: DeclarativePortalConfig; intervalMs: number }>;

const fallbackSeqs = new WeakMap<object, Map<string, number>>();
const DEFAULT_POLL_MS = 300_000;
const DEPLOY_FACETS = new Set<string>(['ci.deploy.sit', 'ci.deploy.uat', 'ci.deploy.prod']);
const WORK_STATUSES = new Set<CalendarWorkStatus>(['workday', 'weekend', 'statutory-holiday', 'makeup-workday']);
const RELEASE_STATUSES = new Set<CalendarReleaseStatus>(['open', 'freeze', 'release-window']);

const asRec = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;

const readStr = (rec: Record<string, unknown> | undefined, ...keys: string[]): string | undefined => {
  if (!rec) return undefined;
  for (const k of keys) {
    const val = rec[k];
    if (typeof val === 'string' && val.trim().length > 0) return val.trim();
  }
  return undefined;
};

const stringMap = (raw: Record<string, unknown> | undefined): Record<string, string> => {
  const out: Record<string, string> = {};
  if (raw) for (const [k, v] of Object.entries(raw)) if (typeof v === 'string') out[k] = v;
  return out;
};

export function getSafeNextAuthorSeq(kernel: WorkNerveKernelV2, author: string): number {
  const k = kernel as KernelWithAuthorSeq;
  if (typeof k.getNextAuthorSeq === 'function') return k.getNextAuthorSeq(author);
  if (typeof k.getAuthorState === 'function') return (k.getAuthorState(author)?.lastSeq ?? 0) + 1;
  let perKernel = fallbackSeqs.get(kernel);
  if (!perKernel) { perKernel = new Map<string, number>(); fallbackSeqs.set(kernel, perKernel); }
  return perKernel.get(author) ?? 1;
}

const l0SyncChainByKernel = new WeakMap<WorkNerveKernelV2, Promise<unknown>>();

function appendTracked(kernel: WorkNerveKernelV2, author: string, facts: readonly KernelFactInput[]) {
  if (facts.length === 0) return { accepted: [], rejected: [], headCommitSeq: kernel.getHeadCommitSeq() };
  // Stamp monotonic authorSeq synchronously right before appendFacts so concurrent async
  // collectors (e.g. cold-start + manual scan) can never race on stale startAuthorSeq!
  let nextSeq = getSafeNextAuthorSeq(kernel, author);
  const stamped = facts.map((fact) => {
    const seq = nextSeq++;
    const hasSameAuthor = fact.author === author;
    if (hasSameAuthor && fact.authorSeq === seq) return fact;
    return Object.freeze({
      ...fact,
      author,
      authorSeq: seq,
      id: fact.id.includes(`:${seq}`) ? fact.id : `${fact.id}:s${seq}`
    }) as KernelFactInput;
  });
  const res = kernel.appendFacts(stamped);
  const k = kernel as KernelWithAuthorSeq;
  if (typeof k.getNextAuthorSeq !== 'function' && typeof k.getAuthorState !== 'function' && res.accepted.length > 0) {
    let perKernel = fallbackSeqs.get(kernel);
    if (!perKernel) { perKernel = new Map<string, number>(); fallbackSeqs.set(kernel, perKernel); }
    const maxSeq = res.accepted.reduce((acc, f) => Math.max(acc, f.authorSeq), 0);
    perKernel.set(author, Math.max(perKernel.get(author) ?? 1, maxSeq + 1));
  }
  return res;
}

export async function runL0SyncSafe(opts: RunL0SyncSafeOptions): Promise<RunL0SyncSafeResult> {
  const prev = l0SyncChainByKernel.get(opts.kernel) ?? Promise.resolve();
  const run = prev.catch(() => {}).then(async (): Promise<RunL0SyncSafeResult> => {
    const author = opts.author ?? 'adapter:l0-local';
    const sourceId = opts.sourceId ?? 'l0-local-git';
    const l0 = await collectL0LocalFacts({
      repoPaths: opts.repoPaths, includeCalendarDays: opts.includeCalendarDays,
      startAuthorSeq: getSafeNextAuthorSeq(opts.kernel, author), sourceId, author,
      ...(opts.nowMs !== undefined ? { nowMs: opts.nowMs } : {})
    });
    const app = appendTracked(opts.kernel, author, l0.facts);
    if (app.rejected.length > 0) {
      opts.kernel.recordDiagnostic({
        category: 'sync', level: 'warn', sourceId,
        summary: `L0 sync had ${app.rejected.length} rejected fact(s)`,
        detail: { acceptedCount: app.accepted.length, rejectedCount: app.rejected.length }
      });
    }
    return Object.freeze({
      ok: app.rejected.length === 0, sourceId,
      acceptedCount: app.accepted.length, rejectedCount: app.rejected.length,
      repoCount: l0.repos.length, calendarDayCount: l0.calendarDayCount, repos: l0.repos
    });
  });
  l0SyncChainByKernel.set(opts.kernel, run);
  return run;
}

function findStaticCred(creds: ReadonlyMap<string, StoredStaticCredentialRecord>, host: string, kind?: string): StoredStaticCredentialRecord | undefined {
  if (kind) { const scoped = creds.get(`${host}::${kind}`); if (scoped) return scoped; }
  const direct = creds.get(host);
  if (direct && (!kind || !direct.platformHint || direct.platformHint.toLowerCase() === kind)) return direct;
  const bare = host.split(':')[0];
  for (const [k, v] of creds.entries()) {
    const kHost = k.split('::')[0];
    if ((kHost === host || kHost.split(':')[0] === bare) && (!kind || !v.platformHint || v.platformHint.toLowerCase() === kind)) return v;
  }
  return undefined;
}

function findValidCookie(cookies: ReadonlyMap<string, StoredCookieRecord>, host: string, nowMs: number): string | undefined {
  const match = cookies.get(host) ?? [...cookies.entries()].find(([k]) => k.split(':')[0] === host.split(':')[0])?.[1];
  if (!match?.cookieHeader) return undefined;
  if (match.expiresAt) {
    const exp = Date.parse(match.expiresAt);
    if (Number.isFinite(exp) && exp <= nowMs) return undefined;
  }
  return match.cookieHeader;
}

type BuiltAuthSpec = Readonly<{
  authHeader?: string;
  token?: string;
  extraHeaders?: Readonly<Record<string, string>>;
}>;

function buildAuthSpec(cred: StoredStaticCredentialRecord | undefined, platform: EnterpriseSourceKind): BuiltAuthSpec {
  if (!cred) return Object.freeze({});
  const rawSecret = cred.secretValue?.trim() ?? '';
  if (cred.authMode === 'custom-header') {
    const headerName = cred.fields?.headerName?.trim() || cred.fields?.header?.trim() || cred.fields?.customHeaderName?.trim() || 'X-Api-Key';
    const headerValue = cred.fields?.headerValue?.trim() || rawSecret || cred.fields?.token?.trim() || '';
    if (!headerValue) return Object.freeze({});
    if (headerName.toLowerCase() === 'authorization') return Object.freeze({ authHeader: headerValue });
    return Object.freeze({ extraHeaders: Object.freeze({ [headerName]: headerValue }) });
  }
  if (cred.authMode === 'bearer') {
    const val = rawSecret || cred.fields?.token?.trim() || '';
    return val ? Object.freeze({ authHeader: /^Bearer\s+/i.test(val) ? val : `Bearer ${val}` }) : Object.freeze({});
  }
  if (cred.authMode === 'basic' || (cred.authMode === 'token' && (cred.fields?.username || cred.fields?.user))) {
    const user = (cred.fields?.username ?? cred.fields?.user ?? '').trim();
    const pass = (cred.fields?.password ?? cred.fields?.token ?? rawSecret).trim();
    if (user && pass) {
      const pair = pass.startsWith(`${user}:`) ? pass : `${user}:${pass}`;
      return Object.freeze({ authHeader: `Basic ${Buffer.from(pair).toString('base64')}` });
    }
    if (/^Basic\s+/i.test(rawSecret)) return Object.freeze({ authHeader: rawSecret });
    if (rawSecret.includes(':')) return Object.freeze({ authHeader: `Basic ${Buffer.from(rawSecret).toString('base64')}` });
    if (rawSecret) return Object.freeze({ authHeader: `Basic ${Buffer.from(`${rawSecret}:`).toString('base64')}` });
    return Object.freeze({});
  }
  const tokenVal = rawSecret || cred.fields?.token?.trim() || cred.fields?.privateToken?.trim() || cred.fields?.private_token?.trim() || '';
  if (!tokenVal) return Object.freeze({});
  if (platform === 'gitlab') return Object.freeze({ token: tokenVal });
  if (platform === 'jenkins') {
    return Object.freeze({
      authHeader: tokenVal.includes(':')
        ? `Basic ${Buffer.from(tokenVal).toString('base64')}`
        : (/^(?:Basic|Bearer)\s+/i.test(tokenVal) ? tokenVal : `Bearer ${tokenVal}`)
    });
  }
  return Object.freeze({ authHeader: /^(?:Basic|Bearer|Token)\s+/i.test(tokenVal) ? tokenVal : `Bearer ${tokenVal}` });
}

function extractPortalConfig(raw: Record<string, unknown>, fallbackBaseUrl?: string): DeclarativePortalConfig | null {
  const sourceId = readStr(raw, 'sourceId', 'id');
  const baseUrl = readStr(raw, 'baseUrl', 'url') ?? fallbackBaseUrl;
  const ep = asRec(raw.endpoint);
  const fm = asRec(raw.fieldMap);
  const epPath = readStr(ep, 'path');
  const idField = readStr(fm, 'id');
  if (!sourceId || !baseUrl || !epPath || !idField) return null;
  const epHeaders = stringMap(asRec(ep?.headers));
  return Object.freeze({
    sourceId, baseUrl, spaceId: readStr(raw, 'spaceId') ?? 'space:enterprise',
    endpoint: Object.freeze({
      method: readStr(ep, 'method')?.toUpperCase() === 'POST' ? 'POST' : 'GET', path: epPath,
      ...(asRec(ep?.body) ? { body: asRec(ep?.body) } : {}),
      ...(Object.keys(epHeaders).length > 0 ? { headers: Object.freeze(epHeaders) } : {})
    }),
    itemsPath: readStr(raw, 'itemsPath') ?? 'data.items',
    ...(readStr(raw, 'successCodeField') ? { successCodeField: readStr(raw, 'successCodeField') } : {}),
    ...(raw.successCodeValue !== undefined ? { successCodeValue: raw.successCodeValue as string | number | boolean } : {}),
    fieldMap: Object.freeze({
      id: idField, title: readStr(fm, 'title') ?? idField, status: readStr(fm, 'status') ?? 'status',
      ...(readStr(fm, 'plannedDate') ? { plannedDate: readStr(fm, 'plannedDate') } : {}),
      ...(readStr(fm, 'startDate') ? { startDate: readStr(fm, 'startDate') } : {}),
      ...(readStr(fm, 'owner') ? { owner: readStr(fm, 'owner') } : {}),
      ...(readStr(fm, 'workMode') ? { workMode: readStr(fm, 'workMode') } : {}),
      ...(readStr(fm, 'revision') ? { revision: readStr(fm, 'revision') } : {})
    }),
    statusMap: Object.freeze(stringMap(asRec(raw.statusMap))),
    ...(typeof raw.ttlMs === 'number' && raw.ttlMs >= 10_000 ? { ttlMs: raw.ttlMs } : {})
  });
}

function collectSyncTargets(activeConfig: EnterpriseConfigV2 | null, staticCreds: ReadonlyMap<string, StoredStaticCredentialRecord>): ResolvedSyncTarget[] {
  const byId = new Map<string, ResolvedSyncTarget>();
  const baseUrlById = new Map<string, string>();
  for (const s of activeConfig?.sources ?? []) {
    const id = readStr(s, 'sourceId', 'id');
    const baseUrl = readStr(s, 'baseUrl', 'url');
    if (id && baseUrl) baseUrlById.set(id, baseUrl);
    if (!id || !baseUrl) continue;
    const kind = (readStr(s, 'kind', 'platform', 'type') ?? '').toLowerCase();
    const spaceId = readStr(s, 'spaceId') ?? 'space:enterprise';
    const intervalMs = typeof s.intervalMs === 'number' && s.intervalMs >= 5_000 ? s.intervalMs : DEFAULT_POLL_MS;
    const host = normalizeHostKey(baseUrl);
    if (kind.includes('gitlab')) {
      const projectPath = readStr(s, 'projectPath', 'project', 'repo') ?? (Array.isArray(s.projects) && typeof s.projects[0] === 'string' ? s.projects[0].trim() : undefined);
      byId.set(id, { kind: 'gitlab', sourceId: id, host, baseUrl, spaceId, ...(projectPath ? { projectPath } : {}), intervalMs });
    } else if (kind.includes('jenkins')) {
      const jobPath = readStr(s, 'jobPath', 'job', 'pipeline');
      const rawFacet = readStr(s, 'deployFacet');
      const deployFacet = rawFacet && DEPLOY_FACETS.has(rawFacet) ? (rawFacet as DeployFacet) : undefined;
      byId.set(id, { kind: 'jenkins', sourceId: id, host, baseUrl, spaceId, ...(jobPath ? { jobPath } : {}), deployFacet, anchorNodeId: readStr(s, 'anchorNodeId'), intervalMs });
    } else if (kind.includes('github')) {
      const repo = readStr(s, 'repo', 'projectPath', 'project');
      byId.set(id, { kind: 'github', sourceId: id, host, baseUrl, spaceId, ...(repo ? { repo } : {}), intervalMs });
    } else if (kind.includes('ical') || kind.includes('calendar')) {
      byId.set(id, { kind: 'ical', sourceId: id, host, baseUrl, spaceId, intervalMs });
    } else if (kind.includes('portal') || (asRec(s.endpoint) && asRec(s.fieldMap))) {
      const cfg = extractPortalConfig(s);
      if (cfg) byId.set(cfg.sourceId, { kind: 'portal', sourceId: cfg.sourceId, host, config: cfg, intervalMs });
    }
  }
  for (const m of activeConfig?.portalMappings ?? []) {
    const id = readStr(m, 'sourceId', 'id');
    const cfg = extractPortalConfig(m, id ? baseUrlById.get(id) : undefined);
    if (!cfg) continue;
    const intervalMs = typeof m.intervalMs === 'number' && m.intervalMs >= 5_000 ? m.intervalMs : DEFAULT_POLL_MS;
    byId.set(cfg.sourceId, { kind: 'portal', sourceId: cfg.sourceId, host: normalizeHostKey(cfg.baseUrl), config: cfg, intervalMs });
  }
  for (const [rawKey, cred] of staticCreds.entries()) {
    const host = cred.originHost || rawKey.split('::')[0];
    const hint = (cred.platformHint ?? '').toLowerCase();
    const baseUrl = cred.fields?.baseUrl?.trim() || `https://${host}`;
    const spaceId = cred.fields?.spaceId?.trim() || 'space:enterprise';
    const projectPath = cred.fields?.projectPath?.trim() || cred.fields?.project?.trim();
    const jobPath = cred.fields?.jobPath?.trim() || cred.fields?.job?.trim();
    const repo = cred.fields?.repo?.trim() || projectPath;
    if (hint === 'gitlab' || (!hint && projectPath)) {
      const id = cred.fields?.sourceId?.trim() || `gitlab:${host}`;
      if (!byId.has(id)) byId.set(id, { kind: 'gitlab', sourceId: id, host, baseUrl, spaceId, ...(projectPath ? { projectPath } : {}), intervalMs: DEFAULT_POLL_MS });
    } else if (hint === 'jenkins' || (!hint && jobPath)) {
      const id = cred.fields?.sourceId?.trim() || `jenkins:${host}`;
      if (!byId.has(id)) byId.set(id, { kind: 'jenkins', sourceId: id, host, baseUrl, spaceId, ...(jobPath ? { jobPath } : {}), intervalMs: DEFAULT_POLL_MS });
    } else if (hint === 'github' || (!hint && host.includes('github'))) {
      const id = cred.fields?.sourceId?.trim() || `github:${host}`;
      if (!byId.has(id)) byId.set(id, { kind: 'github', sourceId: id, host, baseUrl, spaceId, ...(repo ? { repo } : {}), intervalMs: DEFAULT_POLL_MS });
    } else if (hint === 'ical' || hint === 'calendar') {
      const id = cred.fields?.sourceId?.trim() || `ical:${host}`;
      if (!byId.has(id)) byId.set(id, { kind: 'ical', sourceId: id, host, baseUrl, spaceId, intervalMs: DEFAULT_POLL_MS });
    }
  }
  return [...byId.values()];
}

function ingestGitOpsCalendars(kernel: WorkNerveKernelV2, activeConfig: EnterpriseConfigV2 | null, nowMs: number): number {
  const rawCals = activeConfig?.calendars ?? [];
  if (rawCals.length === 0) return 0;
  const author = 'adapter:gitops-calendar';
  let seq = getSafeNextAuthorSeq(kernel, author);
  const facts: KernelFactInput[] = [];
  for (const entry of rawCals) {
    for (const d of Array.isArray(entry.days) ? entry.days : [entry]) {
      const rec = asRec(d);
      const civilDate = readStr(rec, 'civilDate', 'date');
      if (!civilDate || !/^\d{4}-\d{2}-\d{2}$/.test(civilDate)) continue;
      const rawWs = readStr(rec, 'workStatus') as CalendarWorkStatus | undefined;
      const rawRs = readStr(rec, 'releaseStatus') as CalendarReleaseStatus | undefined;
      const label = readStr(rec, 'label', 'freezeLabel');
      const payload: CalendarDayFacet = Object.freeze({
        civilDate: civilDate as CivilDate,
        workStatus: rawWs && WORK_STATUSES.has(rawWs) ? rawWs : 'workday',
        releaseStatus: rawRs && RELEASE_STATUSES.has(rawRs) ? rawRs : 'open',
        ...(label ? { label } : {})
      });
      const cur = seq++;
      facts.push(Object.freeze({ id: `gitops-cal:${civilDate}:${cur}`, author, authorKind: 'adapter', authorSeq: cur, occHlc: nowMs + cur, kind: 'calendar.day', payload }));
    }
  }
  return appendTracked(kernel, author, facts).accepted.length;
}

function buildDiscoveryWatermarkResult(
  sourceId: string, kind: string, author: string, startAuthorSeq: number, nowMs: number,
  ok: boolean, health: 'fresh' | 'expired' | 'error', httpStatus?: number, reason?: string
): ThinSyncResult {
  const watermark = Object.freeze({
    sourceId, kind, health, observedMs: nowMs, watermarkAt: new Date(nowMs).toISOString(), ttlMs: DEFAULT_POLL_MS,
    ...(httpStatus !== undefined ? { httpStatus } : {}), ...(health === 'fresh' ? { entityCount: 0 } : {}),
    ...(reason ? { reason } : {})
  });
  const fact: KernelFactInput = Object.freeze({
    id: `${sourceId}:wm:${startAuthorSeq}`, author, authorKind: 'adapter', authorSeq: startAuthorSeq,
    occHlc: nowMs + startAuthorSeq, kind: 'source.watermark', payload: watermark
  });
  return Object.freeze({ ok, notModified: false, facts: Object.freeze([fact]), watermark });
}

async function discoverAndSyncMulti(
  endpoint: string, headers: Record<string, string>, label: string, wmKind: string,
  extractItems: (body: unknown) => string[],
  syncOne: (itemPath: string, seqOffset: number) => Promise<ThinSyncResult>,
  sourceId: string, author: string, startAuthorSeq: number, nowMs: number, fetchImpl?: FetchLike
): Promise<ThinSyncResult> {
  const fetcher: FetchLike = fetchImpl ?? ((u, init) => fetch(u, init));
  let res: Response;
  try { res = await fetcher(endpoint, { method: 'GET', headers, signal: AbortSignal.timeout(15_000) }); }
  catch (err) {
    return buildDiscoveryWatermarkResult(sourceId, wmKind, author, startAuthorSeq, nowMs, false, 'error', undefined, `${label} discovery error: ${(err instanceof Error ? err.message : String(err)).slice(0, 160)}`);
  }
  if (res.status === 401 || res.status === 403) {
    return buildDiscoveryWatermarkResult(sourceId, wmKind, author, startAuthorSeq, nowMs, false, 'expired', res.status, `${label} HTTP ${res.status}`);
  }
  if (!res.ok) {
    return buildDiscoveryWatermarkResult(sourceId, wmKind, author, startAuthorSeq, nowMs, false, 'error', res.status, `${label} HTTP ${res.status}`);
  }
  let body: unknown;
  try { body = await res.json(); } catch {
    return buildDiscoveryWatermarkResult(sourceId, wmKind, author, startAuthorSeq, nowMs, false, 'error', res.status, `${label} discovery invalid JSON`);
  }
  const targets = extractItems(body).slice(0, 3);
  if (targets.length === 0) {
    return buildDiscoveryWatermarkResult(sourceId, wmKind, author, startAuthorSeq, nowMs, true, 'fresh', res.status);
  }
  const combinedFacts: KernelFactInput[] = [];
  let seq = startAuthorSeq;
  let totalEntities = 0;
  let allOk = true;
  let lastReason: string | undefined;
  for (const itemPath of targets) {
    const sub = await syncOne(itemPath, seq);
    for (const f of sub.facts) {
      if (f.kind !== 'source.watermark') { combinedFacts.push(f); seq++; }
    }
    totalEntities += sub.watermark.entityCount ?? 0;
    if (!sub.ok) { allOk = false; lastReason = sub.watermark.reason; }
  }
  const watermark = Object.freeze({
    sourceId, kind: wmKind, health: allOk ? ('fresh' as const) : ('error' as const),
    observedMs: nowMs, watermarkAt: new Date(nowMs).toISOString(), ttlMs: DEFAULT_POLL_MS,
    httpStatus: res.status, entityCount: totalEntities, ...(lastReason ? { reason: lastReason } : {})
  });
  combinedFacts.push(Object.freeze({
    id: `${sourceId}:wm:${seq}`, author, authorKind: 'adapter', authorSeq: seq,
    occHlc: nowMs + seq, kind: 'source.watermark', payload: watermark
  }));
  return Object.freeze({ ok: allOk, notModified: false, facts: Object.freeze(combinedFacts), watermark });
}

async function executeTargetTask(target: ResolvedSyncTarget, runCtx: SourceSyncRunContext, deps: EnterpriseSourceSyncDeps): Promise<EnterpriseSourceSyncItemResult> {
  const nowMs = (deps.nowMs ?? (() => Date.now()))();
  const author = `adapter:${target.sourceId}`;
  const startAuthorSeq = getSafeNextAuthorSeq(deps.kernel, author);
  const etag = runCtx.conditionalHeaders['If-None-Match'];
  const finish = (kind: EnterpriseSourceKind, res: { ok: boolean; notModified: boolean; etag?: string; facts: readonly KernelFactInput[]; watermark: { reason?: string } }) => {
    if (res.etag) runCtx.recordResponseHeaders({ etag: res.etag });
    const app = appendTracked(deps.kernel, author, res.facts);
    return Object.freeze({ sourceId: target.sourceId, kind, ok: res.ok && app.rejected.length === 0, skipped: false, notModified: res.notModified, acceptedCount: app.accepted.length, rejectedCount: app.rejected.length, ...(res.watermark.reason ? { reason: res.watermark.reason } : {}) });
  };

  if (target.kind === 'gitlab') {
    const auth = buildAuthSpec(findStaticCred(deps.staticCreds, target.host, 'gitlab'), 'gitlab');
    if (target.projectPath) {
      return finish('gitlab', await syncThinGitLab({ sourceId: target.sourceId, baseUrl: target.baseUrl, spaceId: target.spaceId, projectPath: target.projectPath, ...auth, etag, author, startAuthorSeq, nowMs, ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}) }));
    }
    const headers: Record<string, string> = { accept: 'application/json', ...(auth.extraHeaders ?? {}) };
    if (auth.authHeader) headers.Authorization = auth.authHeader;
    else if (auth.token) headers['PRIVATE-TOKEN'] = auth.token;
    const ep = `${target.baseUrl.trim().replace(/\/+$/, '')}/api/v4/projects?membership=true&per_page=3`;
    return finish('gitlab', await discoverAndSyncMulti(
      ep, headers, 'GitLab', 't2-gitlab',
      (body) => Array.isArray(body) ? body.map((p) => readStr(asRec(p), 'path_with_namespace')).filter((x): x is string => Boolean(x)) : [],
      (projectPath, seq) => syncThinGitLab({ sourceId: target.sourceId, baseUrl: target.baseUrl, spaceId: target.spaceId, projectPath, ...auth, author, startAuthorSeq: seq, nowMs, ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}) }),
      target.sourceId, author, startAuthorSeq, nowMs, deps.fetchImpl
    ));
  }
  if (target.kind === 'jenkins') {
    const auth = buildAuthSpec(findStaticCred(deps.staticCreds, target.host, 'jenkins'), 'jenkins');
    if (target.jobPath) {
      return finish('jenkins', await syncThinJenkins({ sourceId: target.sourceId, baseUrl: target.baseUrl, spaceId: target.spaceId, jobPath: target.jobPath, authHeader: auth.authHeader, extraHeaders: auth.extraHeaders, etag, deployFacet: target.deployFacet, anchorNodeId: target.anchorNodeId, author, startAuthorSeq, nowMs, ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}) }));
    }
    const headers: Record<string, string> = { accept: 'application/json', ...(auth.extraHeaders ?? {}) };
    if (auth.authHeader) headers.Authorization = auth.authHeader;
    const ep = `${target.baseUrl.trim().replace(/\/+$/, '')}/api/json?tree=jobs[name]`;
    return finish('jenkins', await discoverAndSyncMulti(
      ep, headers, 'Jenkins', 't2-jenkins',
      (body) => { const jobs = asRec(body)?.jobs; return Array.isArray(jobs) ? jobs.map((j) => readStr(asRec(j), 'name')).filter((x): x is string => Boolean(x)) : []; },
      (jobPath, seq) => syncThinJenkins({ sourceId: target.sourceId, baseUrl: target.baseUrl, spaceId: target.spaceId, jobPath, authHeader: auth.authHeader, extraHeaders: auth.extraHeaders, deployFacet: target.deployFacet, anchorNodeId: target.anchorNodeId, author, startAuthorSeq: seq, nowMs, ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}) }),
      target.sourceId, author, startAuthorSeq, nowMs, deps.fetchImpl
    ));
  }
  if (target.kind === 'github') {
    const auth = buildAuthSpec(findStaticCred(deps.staticCreds, target.host, 'github'), 'github');
    return finish('github', await syncThinGitHub({ sourceId: target.sourceId, baseUrl: target.baseUrl, spaceId: target.spaceId, repo: target.repo, authHeader: auth.authHeader, extraHeaders: auth.extraHeaders, etag, author, startAuthorSeq, nowMs, ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}) }));
  }
  if (target.kind === 'ical') {
    const auth = buildAuthSpec(findStaticCred(deps.staticCreds, target.host, 'ical') ?? findStaticCred(deps.staticCreds, target.host, 'calendar'), 'ical');
    return finish('ical', await syncThinIcal({ sourceId: target.sourceId, baseUrl: target.baseUrl, spaceId: target.spaceId, authHeader: auth.authHeader, extraHeaders: auth.extraHeaders, etag, author, startAuthorSeq, nowMs, ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}) }));
  }

  const snap = deps.kernel.getSnapshot(nowMs);
  const priorCount = snap.sources.find((s) => s.sourceId === target.sourceId)?.entityCount ?? snap.entities.filter((e) => e.sourceId === target.sourceId).length;
  const portalAuth = buildAuthSpec(findStaticCred(deps.staticCreds, target.host, 'portal'), 'portal');
  const portalConfig: DeclarativePortalConfig = portalAuth.extraHeaders
    ? Object.freeze({ ...target.config, endpoint: Object.freeze({ ...target.config.endpoint, headers: Object.freeze({ ...(target.config.endpoint.headers ?? {}), ...portalAuth.extraHeaders }) }) })
    : target.config;
  const res = await collectPortalFacts(portalConfig, {
    cookieHeader: findValidCookie(deps.hostCookies, target.host, nowMs),
    authHeader: portalAuth.authHeader,
    etag, author, startAuthorSeq, nowMs,
    ...(priorCount > 0 ? { priorBaselineCount: priorCount } : {}),
    ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {})
  });
  if (res.driftReport) {
    deps.kernel.recordDiagnostic({ category: 'sync', level: 'warn', sourceId: target.sourceId, summary: res.watermark.reason ?? 'Portal schema drift detected', detail: { driftReport: res.driftReport } });
  }
  return finish('portal', res);
}

export async function runEnterpriseSourceSync(deps: EnterpriseSourceSyncDeps): Promise<EnterpriseSourceSyncSummary> {
  const nowMs = (deps.nowMs ?? (() => Date.now()))();
  const activeConfig = deps.gitops.getStatus().activeConfig;
  const allTargets = collectSyncTargets(activeConfig, deps.staticCreds);
  const filterId = deps.sourceId?.trim();
  const targets = !filterId || filterId === 'all'
    ? allTargets
    : allTargets.filter((t) => t.sourceId === filterId || t.kind === filterId || t.host === normalizeHostKey(filterId));
  const calendarDaysIngested = !filterId || filterId === 'all' || filterId === 'gitops-calendar' ? ingestGitOpsCalendars(deps.kernel, activeConfig, nowMs) : 0;
  const results: EnterpriseSourceSyncItemResult[] = [];
  for (const target of targets) {
    const run = await deps.syncCoordinator.runSourceSync(target.sourceId, target.host, (runCtx) => executeTargetTask(target, runCtx, deps));
    results.push(run.skipped || !run.result
      ? Object.freeze({ sourceId: target.sourceId, kind: target.kind, ok: true, skipped: true, notModified: false, acceptedCount: 0, rejectedCount: 0, ...(run.reason ? { reason: run.reason } : {}) })
      : run.result);
  }
  return Object.freeze({
    ok: results.every((r) => r.ok), syncedCount: results.length,
    acceptedCount: results.reduce((sum, r) => sum + r.acceptedCount, 0),
    rejectedCount: results.reduce((sum, r) => sum + r.rejectedCount, 0),
    calendarDaysIngested, results: Object.freeze(results)
  });
}

export function scheduleActiveGitOpsSources(deps: Omit<EnterpriseSourceSyncDeps, 'sourceId'>): () => void {
  const disposers = collectSyncTargets(deps.gitops.getStatus().activeConfig, deps.staticCreds).map((target) =>
    deps.syncCoordinator.scheduleSource({
      sourceId: target.sourceId, host: target.host, baseIntervalMs: target.intervalMs,
      task: (runCtx) => executeTargetTask(target, runCtx, deps),
      onError: (err) => { deps.kernel.recordDiagnostic({ category: 'sync', level: 'error', sourceId: target.sourceId, summary: `Scheduled sync failed: ${err instanceof Error ? err.message : String(err)}` }); }
    })
  );
  return () => { for (const dispose of disposers) try { dispose(); } catch { /* ignore */ } };
}
