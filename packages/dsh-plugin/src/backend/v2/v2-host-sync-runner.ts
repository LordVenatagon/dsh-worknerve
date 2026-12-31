import type {
  CalendarDayFacet, CalendarReleaseStatus, CalendarWorkStatus, CivilDate, KernelFactInput
} from '@worknerve/contracts/kernel';
import type { WorkNerveKernelV2 } from '@worknerve/core/structure';
import {
  createDefaultAdapterRegistry,
  type AdapterOrigin,
  type AdapterRegistry,
  type AdapterSyncTarget,
  type DeployFacet
} from './adapter-registry.ts';
import type { AntiHerdSyncCoordinator, SourceSyncRunContext } from './anti-herd-sync.ts';
import type {
  EnterpriseConfigV2, EnterpriseGitOpsManager, PersonalSourceAsset, PersonalSourceAssetKind
} from './enterprise-config-gitops.ts';
import type { DeclarativePortalConfig, PortalFetchLike } from './portal-collector.ts';
import {
  collectL0LocalFacts, collectLocalIcsFacts,
  type FetchLike, type ScannedLocalRepoSummary, type SilentExecFn
} from './tier-collectors.ts';
import { normalizeHostKey, type StoredCookieRecord, type StoredStaticCredentialRecord } from './unified-auth-engine.ts';

/**
 * End-to-End Host Sync Orchestrator (ADR-0008 v2 · Track 2).
 * Dispatches all enterprise, personal, system, CLI, and external-command sources
 * uniformly through `AdapterRegistry` with zero per-platform switch bloat.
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
export type RunLocalIcsSyncResult = Readonly<{
  ok: boolean; fileCount: number; acceptedCount: number; rejectedCount: number;
}>;
export type EnterpriseSourceSyncDeps = Readonly<{
  kernel: WorkNerveKernelV2; syncCoordinator: AntiHerdSyncCoordinator; gitops: EnterpriseGitOpsManager;
  staticCreds: ReadonlyMap<string, StoredStaticCredentialRecord>;
  hostCookies: ReadonlyMap<string, StoredCookieRecord>;
  registry?: AdapterRegistry;
  personalSources?: readonly PersonalSourceAsset[];
  sourceId?: string; fetchImpl?: FetchLike & PortalFetchLike; exec?: SilentExecFn; nowMs?: () => number;
}>;
export type EnterpriseSourceKind = PersonalSourceAssetKind;
export type EnterpriseSourceSyncItemResult = Readonly<{
  sourceId: string; kind: EnterpriseSourceKind; origin: AdapterOrigin; ok: boolean;
  skipped: boolean; notModified: boolean; acceptedCount: number; rejectedCount: number; reason?: string;
}>;
export type EnterpriseSourceSyncSummary = Readonly<{
  ok: boolean; syncedCount: number; acceptedCount: number; rejectedCount: number;
  calendarDaysIngested: number; results: readonly EnterpriseSourceSyncItemResult[];
}>;

const fallbackSeqs = new WeakMap<object, Map<string, number>>();
const l0SyncChainByKernel = new WeakMap<WorkNerveKernelV2, Promise<unknown>>();
const defaultRegistry = createDefaultAdapterRegistry();
const DEFAULT_POLL_MS = 300_000;
const DEPLOY_FACETS = new Set<string>(['ci.deploy.sit', 'ci.deploy.uat', 'ci.deploy.prod']);
const WORK_STATUSES = new Set<CalendarWorkStatus>(['workday', 'weekend', 'statutory-holiday', 'makeup-workday']);
const RELEASE_STATUSES = new Set<CalendarReleaseStatus>(['open', 'freeze', 'release-window']);

const asRec = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
const readStr = (rec: Record<string, unknown> | undefined, ...keys: string[]): string | undefined => {
  if (!rec) return undefined;
  for (const k of keys) if (typeof rec[k] === 'string' && (rec[k] as string).trim()) return (rec[k] as string).trim();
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

function appendTracked(kernel: WorkNerveKernelV2, author: string, facts: readonly KernelFactInput[]) {
  if (facts.length === 0) return { accepted: [], rejected: [], headCommitSeq: kernel.getHeadCommitSeq() };
  let nextSeq = getSafeNextAuthorSeq(kernel, author);
  const stamped = facts.map((fact) => {
    const seq = nextSeq++;
    if (fact.author === author && fact.authorSeq === seq) return fact;
    return Object.freeze({ ...fact, author, authorSeq: seq, id: fact.id.includes(`:${seq}`) ? fact.id : `${fact.id}:s${seq}` }) as KernelFactInput;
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

export function runLocalIcsSyncSafe(
  kernel: WorkNerveKernelV2, icsFilePaths: readonly string[], nowMs?: number
): RunLocalIcsSyncResult {
  let acceptedCount = 0, rejectedCount = 0, allOk = true;
  for (const filePath of icsFilePaths) {
    const res = collectLocalIcsFacts(filePath, { ...(nowMs !== undefined ? { nowMs } : {}) });
    const author = `adapter:${res.watermark.sourceId}`;
    const app = appendTracked(kernel, author, res.facts);
    acceptedCount += app.accepted.length;
    rejectedCount += app.rejected.length;
    if (!res.ok || app.rejected.length > 0) allOk = false;
  }
  return Object.freeze({ ok: allOk, fileCount: icsFilePaths.length, acceptedCount, rejectedCount });
}

export function extractPortalConfig(raw: Record<string, unknown>, fallbackBaseUrl?: string): DeclarativePortalConfig | null {
  const sourceId = readStr(raw, 'sourceId', 'id');
  const baseUrl = readStr(raw, 'baseUrl', 'url') ?? fallbackBaseUrl;
  const ep = asRec(raw.endpoint), fm = asRec(raw.fieldMap);
  const epPath = readStr(ep, 'path'), idField = readStr(fm, 'id');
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

export function collectSyncTargets(
  activeConfig: EnterpriseConfigV2 | null,
  staticCreds: ReadonlyMap<string, StoredStaticCredentialRecord>,
  personalSources: readonly PersonalSourceAsset[] = []
): readonly AdapterSyncTarget[] {
  const byId = new Map<string, AdapterSyncTarget>();
  const baseUrlById = new Map<string, string>();

  // 1. Enterprise team package targets (highest precedence — cannot be shadowed by personal configs)
  for (const s of activeConfig?.sources ?? []) {
    const id = readStr(s, 'sourceId', 'id'), baseUrl = readStr(s, 'baseUrl', 'url');
    if (id && baseUrl) baseUrlById.set(id, baseUrl);
    if (!id || !baseUrl) continue;
    const kindStr = (readStr(s, 'kind', 'platform', 'type') ?? '').toLowerCase();
    const spaceId = readStr(s, 'spaceId') ?? 'space:enterprise';
    const intervalMs = typeof s.intervalMs === 'number' && s.intervalMs >= 5_000 ? s.intervalMs : DEFAULT_POLL_MS;
    const host = normalizeHostKey(baseUrl);
    if (kindStr.includes('gitlab')) {
      const projectPath = readStr(s, 'projectPath', 'project', 'repo') ?? (Array.isArray(s.projects) && typeof s.projects[0] === 'string' ? s.projects[0].trim() : undefined);
      byId.set(id, Object.freeze({ kind: 'gitlab', sourceId: id, host, baseUrl, spaceId, scope: 'enterprise', origin: 'team-package', intervalMs, ...(projectPath ? { projectPath } : {}) }));
    } else if (kindStr.includes('jenkins')) {
      const rawFacet = readStr(s, 'deployFacet');
      const deployFacet = rawFacet && DEPLOY_FACETS.has(rawFacet) ? (rawFacet as DeployFacet) : undefined;
      byId.set(id, Object.freeze({ kind: 'jenkins', sourceId: id, host, baseUrl, spaceId, scope: 'enterprise', origin: 'team-package', intervalMs, ...(readStr(s, 'jobPath', 'job', 'pipeline') ? { jobPath: readStr(s, 'jobPath', 'job', 'pipeline') } : {}), ...(deployFacet ? { deployFacet } : {}), ...(readStr(s, 'anchorNodeId') ? { anchorNodeId: readStr(s, 'anchorNodeId') } : {}) }));
    } else if (kindStr.includes('github')) {
      byId.set(id, Object.freeze({ kind: 'github', sourceId: id, host, baseUrl, spaceId, scope: 'enterprise', origin: 'team-package', intervalMs, ...(readStr(s, 'repo', 'projectPath', 'project') ? { repo: readStr(s, 'repo', 'projectPath', 'project') } : {}) }));
    } else if (kindStr.includes('ical') || kindStr.includes('calendar')) {
      byId.set(id, Object.freeze({ kind: 'ical', sourceId: id, host, baseUrl, spaceId, scope: 'enterprise', origin: 'team-package', intervalMs }));
    } else if (kindStr.includes('portal') || (asRec(s.endpoint) && asRec(s.fieldMap))) {
      const cfg = extractPortalConfig(s);
      if (cfg) byId.set(cfg.sourceId, Object.freeze({ kind: 'portal', sourceId: cfg.sourceId, host, baseUrl: cfg.baseUrl, spaceId: cfg.spaceId, scope: 'enterprise', origin: 'team-package', intervalMs, portalConfig: cfg }));
    }
  }
  for (const m of activeConfig?.portalMappings ?? []) {
    const id = readStr(m, 'sourceId', 'id'), cfg = extractPortalConfig(m, id ? baseUrlById.get(id) : undefined);
    if (!cfg) continue;
    const intervalMs = typeof m.intervalMs === 'number' && m.intervalMs >= 5_000 ? m.intervalMs : DEFAULT_POLL_MS;
    byId.set(cfg.sourceId, Object.freeze({ kind: 'portal', sourceId: cfg.sourceId, host: normalizeHostKey(cfg.baseUrl), baseUrl: cfg.baseUrl, spaceId: cfg.spaceId, scope: 'enterprise', origin: 'team-package', intervalMs, portalConfig: cfg }));
  }

  // 2. Registered personal & read-only system assets (never shadow enterprise sourceIds; skip quarantined/disabled)
  for (const src of personalSources) {
    if (src.enabled === false || src.requiresLocalApproval === true) continue;
    if (byId.has(src.sourceId)) continue;
    const origin: AdapterOrigin = src.scope === 'system' ? 'system-package' : (src.kind === 'cli-gh' || src.kind === 'cli-glab' ? 'local-discovery' : 'personal');
    const intervalMs = src.intervalMs && src.intervalMs >= 5_000 ? src.intervalMs : DEFAULT_POLL_MS;
    const spaceId = src.spaceId ?? `space:${src.scope}:${src.sourceId}`;
    const portalConfig = src.kind === 'portal' && src.portalConfig ? extractPortalConfig(src.portalConfig as Record<string, unknown>, src.baseUrl) : null;
    if (src.kind === 'portal' && !portalConfig) continue;
    const baseUrl = portalConfig?.baseUrl ?? src.baseUrl ?? (src.kind === 'cli-gh' ? 'https://github.com' : src.kind === 'cli-glab' ? 'https://gitlab.com' : 'local://adapter');
    const host = src.kind === 'external-command' ? `cmd:${src.sourceId}` : (src.kind === 'cli-gh' ? 'cli:gh' : src.kind === 'cli-glab' ? 'cli:glab' : normalizeHostKey(baseUrl));
    byId.set(src.sourceId, Object.freeze({
      kind: src.kind, sourceId: src.sourceId, host, baseUrl, spaceId, scope: src.scope, origin, intervalMs,
      ...(src.projectPath ? { projectPath: src.projectPath } : {}),
      ...(src.jobPath ? { jobPath: src.jobPath } : {}),
      ...(src.repo ? { repo: src.repo } : {}),
      ...(src.deployFacet ? { deployFacet: src.deployFacet } : {}),
      ...(src.anchorNodeId ? { anchorNodeId: src.anchorNodeId } : {}),
      ...(portalConfig ? { portalConfig } : {}),
      ...(src.command ? { command: src.command } : {}),
      ...(src.args ? { args: src.args } : {}),
      ...(src.timeoutMs ? { timeoutMs: src.timeoutMs } : {}),
      ...(src.capabilityRef ? { capabilityRef: src.capabilityRef } : {}),
      ...(src.systemSlug ? { systemSlug: src.systemSlug } : {}),
      ...(src.anchors ? { anchors: src.anchors } : {})
    }));
  }

  // 3. Backward-compatible standalone credential fallback
  for (const [rawKey, cred] of staticCreds.entries()) {
    const host = cred.originHost || rawKey.split('::')[0], hint = (cred.platformHint ?? '').toLowerCase();
    const baseUrl = cred.fields?.baseUrl?.trim() || `https://${host}`, spaceId = cred.fields?.spaceId?.trim() || 'space:enterprise';
    const projectPath = cred.fields?.projectPath?.trim() || cred.fields?.project?.trim();
    const jobPath = cred.fields?.jobPath?.trim() || cred.fields?.job?.trim();
    const repo = cred.fields?.repo?.trim() || projectPath;
    const add = (kind: 'gitlab' | 'jenkins' | 'github' | 'ical', extra?: Partial<AdapterSyncTarget>) => {
      const id = cred.fields?.sourceId?.trim() || `${kind}:${host}`;
      if (!byId.has(id)) byId.set(id, Object.freeze({ kind, sourceId: id, host, baseUrl, spaceId, scope: 'personal', origin: 'personal', intervalMs: DEFAULT_POLL_MS, ...extra }));
    };
    if (hint === 'gitlab' || (!hint && projectPath)) add('gitlab', projectPath ? { projectPath } : undefined);
    else if (hint === 'jenkins' || (!hint && jobPath)) add('jenkins', jobPath ? { jobPath } : undefined);
    else if (hint === 'github' || (!hint && host.includes('github'))) add('github', repo ? { repo } : undefined);
    else if (hint === 'ical' || hint === 'calendar') add('ical');
  }
  return Object.freeze([...byId.values()]);
}

function ingestGitOpsCalendars(kernel: WorkNerveKernelV2, activeConfig: EnterpriseConfigV2 | null, nowMs: number): number {
  const rawCals = activeConfig?.calendars ?? [];
  if (rawCals.length === 0) return 0;
  const author = 'adapter:gitops-calendar';
  let seq = getSafeNextAuthorSeq(kernel, author);
  const facts: KernelFactInput[] = [];
  for (const entry of rawCals) {
    for (const d of Array.isArray(entry.days) ? entry.days : [entry]) {
      const rec = asRec(d), civilDate = readStr(rec, 'civilDate', 'date');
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

async function executeTargetTask(
  target: AdapterSyncTarget, runCtx: SourceSyncRunContext, deps: EnterpriseSourceSyncDeps
): Promise<EnterpriseSourceSyncItemResult> {
  const nowMs = (deps.nowMs ?? (() => Date.now()))();
  const author = `adapter:${target.sourceId}`;
  const startAuthorSeq = getSafeNextAuthorSeq(deps.kernel, author);
  const registry = deps.registry ?? defaultRegistry;
  let priorBaselineCount: number | undefined;
  if (target.kind === 'portal') {
    const snap = deps.kernel.getSnapshot(nowMs);
    const cnt = snap.sources.find((s) => s.sourceId === target.sourceId)?.entityCount ?? snap.entities.filter((e) => e.sourceId === target.sourceId).length;
    if (cnt > 0) priorBaselineCount = cnt;
  }
  const res = await registry.syncTarget({
    target, etag: runCtx.conditionalHeaders['If-None-Match'], author, startAuthorSeq, nowMs,
    staticCreds: deps.staticCreds, hostCookies: deps.hostCookies,
    ...(priorBaselineCount ? { priorBaselineCount } : {}),
    ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
    ...(deps.exec ? { exec: deps.exec } : {})
  });
  if (res.etag) runCtx.recordResponseHeaders({ etag: res.etag });
  if (res.driftReport) {
    deps.kernel.recordDiagnostic({ category: 'sync', level: 'warn', sourceId: target.sourceId, summary: res.watermark.reason ?? 'Portal schema drift detected', detail: { driftReport: res.driftReport } });
  }
  const app = appendTracked(deps.kernel, author, res.facts);
  return Object.freeze({
    sourceId: target.sourceId, kind: target.kind, origin: target.origin,
    ok: res.ok && app.rejected.length === 0, skipped: false, notModified: res.notModified,
    acceptedCount: app.accepted.length, rejectedCount: app.rejected.length,
    ...(res.watermark.reason ? { reason: res.watermark.reason } : {})
  });
}

export async function runEnterpriseSourceSync(deps: EnterpriseSourceSyncDeps): Promise<EnterpriseSourceSyncSummary> {
  const nowMs = (deps.nowMs ?? (() => Date.now()))();
  const activeConfig = deps.gitops.getStatus().activeConfig;
  const allTargets = collectSyncTargets(activeConfig, deps.staticCreds, deps.personalSources);
  const filterId = deps.sourceId?.trim();
  const targets = !filterId || filterId === 'all'
    ? allTargets
    : allTargets.filter((t) => t.sourceId === filterId || t.kind === filterId || t.host === normalizeHostKey(filterId));
  const calendarDaysIngested = !filterId || filterId === 'all' || filterId === 'gitops-calendar' ? ingestGitOpsCalendars(deps.kernel, activeConfig, nowMs) : 0;
  const results: EnterpriseSourceSyncItemResult[] = [];
  for (const target of targets) {
    const run = await deps.syncCoordinator.runSourceSync(target.sourceId, target.host, (runCtx) => executeTargetTask(target, runCtx, deps));
    results.push(run.skipped || !run.result
      ? Object.freeze({ sourceId: target.sourceId, kind: target.kind, origin: target.origin, ok: true, skipped: true, notModified: false, acceptedCount: 0, rejectedCount: 0, ...(run.reason ? { reason: run.reason } : {}) })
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
  const disposers = collectSyncTargets(deps.gitops.getStatus().activeConfig, deps.staticCreds, deps.personalSources).map((target) =>
    deps.syncCoordinator.scheduleSource({
      sourceId: target.sourceId, host: target.host, baseIntervalMs: target.intervalMs,
      task: (runCtx) => executeTargetTask(target, runCtx, deps),
      onError: (err) => { deps.kernel.recordDiagnostic({ category: 'sync', level: 'error', sourceId: target.sourceId, summary: `Scheduled sync failed: ${err instanceof Error ? err.message : String(err)}` }); }
    })
  );
  return () => { for (const dispose of disposers) try { dispose(); } catch { /* ignore */ } };
}
