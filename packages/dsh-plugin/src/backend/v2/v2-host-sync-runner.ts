import type {
  CalendarDayFacet, CalendarReleaseStatus, CalendarWorkStatus, CivilDate, ClaimFacet, KernelFactInput
} from '@worknerve/contracts/kernel';
import type { WorkNerveKernelV2 } from '@worknerve/core/structure';
import type { AntiHerdSyncCoordinator, SourceSyncRunContext } from './anti-herd-sync.ts';
import type { EnterpriseConfigV2, EnterpriseGitOpsManager } from './enterprise-config-gitops.ts';
import { collectPortalFacts, type DeclarativePortalConfig, type PortalFetchLike } from './portal-collector.ts';
import {
  collectL0LocalFacts, syncThinGitLab, syncThinJenkins, type FetchLike, type ScannedLocalRepoSummary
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
export type EnterpriseSourceSyncItemResult = Readonly<{
  sourceId: string; kind: 'gitlab' | 'jenkins' | 'portal'; ok: boolean;
  skipped: boolean; notModified: boolean; acceptedCount: number; rejectedCount: number; reason?: string;
}>;
export type EnterpriseSourceSyncSummary = Readonly<{
  ok: boolean; syncedCount: number; acceptedCount: number; rejectedCount: number;
  calendarDaysIngested: number; results: readonly EnterpriseSourceSyncItemResult[];
}>;

type DeployFacet = Extract<ClaimFacet, 'ci.deploy.sit' | 'ci.deploy.uat' | 'ci.deploy.prod'>;
type ResolvedSyncTarget =
  | Readonly<{ kind: 'gitlab'; sourceId: string; host: string; baseUrl: string; spaceId: string; projectPath: string; intervalMs: number }>
  | Readonly<{ kind: 'jenkins'; sourceId: string; host: string; baseUrl: string; spaceId: string; jobPath: string; deployFacet?: DeployFacet; anchorNodeId?: string; intervalMs: number }>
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

function buildAuthHeader(cred: StoredStaticCredentialRecord | undefined): string | undefined {
  if (!cred) return undefined;
  if (cred.authMode === 'bearer' && cred.secretValue) return `Bearer ${cred.secretValue}`;
  if (cred.authMode === 'basic' || (cred.authMode === 'token' && (cred.fields?.username || cred.fields?.user))) {
    const user = cred.fields?.username ?? cred.fields?.user ?? '';
    const pass = cred.fields?.password ?? cred.fields?.token ?? cred.secretValue ?? '';
    if (user && pass) return `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;
    if (cred.secretValue?.startsWith('Basic ')) return cred.secretValue;
    if (cred.secretValue?.includes(':')) return `Basic ${Buffer.from(cred.secretValue).toString('base64')}`;
  }
  return undefined;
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
      if (projectPath) byId.set(id, { kind: 'gitlab', sourceId: id, host, baseUrl, spaceId, projectPath, intervalMs });
    } else if (kind.includes('jenkins')) {
      const jobPath = readStr(s, 'jobPath', 'job', 'pipeline');
      const rawFacet = readStr(s, 'deployFacet');
      const deployFacet = rawFacet && DEPLOY_FACETS.has(rawFacet) ? (rawFacet as DeployFacet) : undefined;
      if (jobPath) byId.set(id, { kind: 'jenkins', sourceId: id, host, baseUrl, spaceId, jobPath, deployFacet, anchorNodeId: readStr(s, 'anchorNodeId'), intervalMs });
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
    if ((hint === 'gitlab' || projectPath) && projectPath) {
      const id = cred.fields?.sourceId?.trim() || `gitlab:${host}`;
      if (!byId.has(id)) byId.set(id, { kind: 'gitlab', sourceId: id, host, baseUrl, spaceId, projectPath, intervalMs: DEFAULT_POLL_MS });
    } else if ((hint === 'jenkins' || jobPath) && jobPath) {
      const id = cred.fields?.sourceId?.trim() || `jenkins:${host}`;
      if (!byId.has(id)) byId.set(id, { kind: 'jenkins', sourceId: id, host, baseUrl, spaceId, jobPath, intervalMs: DEFAULT_POLL_MS });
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

async function executeTargetTask(target: ResolvedSyncTarget, runCtx: SourceSyncRunContext, deps: EnterpriseSourceSyncDeps): Promise<EnterpriseSourceSyncItemResult> {
  const nowMs = (deps.nowMs ?? (() => Date.now()))();
  const author = `adapter:${target.sourceId}`;
  const startAuthorSeq = getSafeNextAuthorSeq(deps.kernel, author);
  const etag = runCtx.conditionalHeaders['If-None-Match'];
  const finish = (kind: 'gitlab' | 'jenkins' | 'portal', res: { ok: boolean; notModified: boolean; etag?: string; facts: readonly KernelFactInput[]; watermark: { reason?: string } }) => {
    if (res.etag) runCtx.recordResponseHeaders({ etag: res.etag });
    const app = appendTracked(deps.kernel, author, res.facts);
    return Object.freeze({ sourceId: target.sourceId, kind, ok: res.ok && app.rejected.length === 0, skipped: false, notModified: res.notModified, acceptedCount: app.accepted.length, rejectedCount: app.rejected.length, ...(res.watermark.reason ? { reason: res.watermark.reason } : {}) });
  };

  if (target.kind === 'gitlab') {
    const cred = findStaticCred(deps.staticCreds, target.host, 'gitlab');
    const token = cred?.secretValue || cred?.fields?.token || cred?.fields?.privateToken || cred?.fields?.private_token;
    return finish('gitlab', await syncThinGitLab({ sourceId: target.sourceId, baseUrl: target.baseUrl, spaceId: target.spaceId, projectPath: target.projectPath, token, etag, author, startAuthorSeq, nowMs, ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}) }));
  }
  if (target.kind === 'jenkins') {
    return finish('jenkins', await syncThinJenkins({ sourceId: target.sourceId, baseUrl: target.baseUrl, spaceId: target.spaceId, jobPath: target.jobPath, authHeader: buildAuthHeader(findStaticCred(deps.staticCreds, target.host, 'jenkins')), etag, deployFacet: target.deployFacet, anchorNodeId: target.anchorNodeId, author, startAuthorSeq, nowMs, ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}) }));
  }

  const snap = deps.kernel.getSnapshot(nowMs);
  const priorCount = snap.sources.find((s) => s.sourceId === target.sourceId)?.entityCount ?? snap.entities.filter((e) => e.sourceId === target.sourceId).length;
  const res = await collectPortalFacts(target.config, {
    cookieHeader: findValidCookie(deps.hostCookies, target.host, nowMs),
    authHeader: buildAuthHeader(findStaticCred(deps.staticCreds, target.host, 'portal')),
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
