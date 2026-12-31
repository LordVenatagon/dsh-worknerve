import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import type {
  CalendarDayFacet, CalendarWorkStatus, CivilDate, ClaimFacet, ExternalPrincipalRef,
  KernelFactInput, KernelFactKind, KernelFactPayloadMap, SourceWatermark, WorkMode
} from '@worknerve/contracts/kernel';
import { execSilentCommand, type SilentExecOptions, type SilentExecResult } from './silent-exec.ts';

/**
 * L0 Local Collector, T1 CLI Probe & T2 Thin OSS Reachability/Sync (ADR-0008 v2 · Layer 2 Track A).
 *
 * - All subprocess calls route through `execSilentCommand` (zero console windows, zero prompts).
 * - L0 local work items never fabricate planned dates (`scheduleState: 'tbd'`).
 * - T2 OSS reachability is a 1s zero-credential check with ZERO Stage A field probing / JSON dictionaries.
 * - T2 thin GitLab/Jenkins sync preserves URL subpaths and supports conditional GET (`If-None-Match` / `ETag`).
 */

export type SilentExecFn = (options: SilentExecOptions) => Promise<SilentExecResult>;
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

type CalendarDaySpec = readonly [CivilDate, number, Extract<CalendarWorkStatus, 'statutory-holiday' | 'makeup-workday'>, string];

function expandCalendarSpecs(specs: readonly CalendarDaySpec[]): readonly CalendarDayFacet[] {
  const out: CalendarDayFacet[] = [];
  for (const [start, count, workStatus, label] of specs) {
    const [y, m, d] = start.split('-').map(Number);
    for (let i = 0; i < count; i++) {
      const dt = new Date(Date.UTC(y, m - 1, d + i));
      const civilDate = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}` as CivilDate;
      out.push(Object.freeze({ civilDate, workStatus, releaseStatus: 'open', label }));
    }
  }
  return Object.freeze(out);
}

/** Built-in Chinese statutory holidays & makeup workdays (2025–2027; orthogonal `releaseStatus: 'open'`). */
export const BUILTIN_CN_STATUTORY_CALENDAR_DAYS: readonly CalendarDayFacet[] = expandCalendarSpecs([
  ['2025-01-01', 1, 'statutory-holiday', '元旦'], ['2025-01-26', 1, 'makeup-workday', '春节调休补班'],
  ['2025-01-28', 8, 'statutory-holiday', '春节'], ['2025-02-08', 1, 'makeup-workday', '春节调休补班'],
  ['2025-04-27', 1, 'makeup-workday', '劳动节调休补班'], ['2025-05-01', 5, 'statutory-holiday', '劳动节'],
  ['2025-09-28', 1, 'makeup-workday', '国庆调休补班'], ['2025-10-01', 8, 'statutory-holiday', '国庆节'],
  ['2025-10-11', 1, 'makeup-workday', '国庆调休补班'], ['2026-01-01', 3, 'statutory-holiday', '元旦'],
  ['2026-01-04', 1, 'makeup-workday', '元旦调休补班'], ['2026-02-14', 1, 'makeup-workday', '春节调休补班'],
  ['2026-02-15', 9, 'statutory-holiday', '春节'], ['2026-02-28', 1, 'makeup-workday', '春节调休补班'],
  ['2026-04-04', 3, 'statutory-holiday', '清明节'], ['2026-05-01', 5, 'statutory-holiday', '劳动节'],
  ['2026-05-09', 1, 'makeup-workday', '劳动节调休补班'], ['2026-06-19', 3, 'statutory-holiday', '端午节'],
  ['2026-09-20', 1, 'makeup-workday', '国庆调休补班'], ['2026-09-25', 3, 'statutory-holiday', '中秋节'],
  ['2026-10-01', 7, 'statutory-holiday', '国庆节'], ['2026-10-10', 1, 'makeup-workday', '国庆调休补班'],
  ['2027-01-01', 3, 'statutory-holiday', '元旦'], ['2027-02-06', 7, 'statutory-holiday', '春节'],
  ['2027-04-05', 1, 'statutory-holiday', '清明节'], ['2027-05-01', 5, 'statutory-holiday', '劳动节'],
  ['2027-06-09', 1, 'statutory-holiday', '端午节'], ['2027-09-15', 1, 'statutory-holiday', '中秋节'],
  ['2027-10-01', 7, 'statutory-holiday', '国庆节']
]);

function createFactEmitter(sourceId: string, author: string, nowMs: number, startSeq: number) {
  let seq = startSeq;
  const facts: KernelFactInput[] = [];
  function push<K extends KernelFactKind>(idSuffix: string, kind: K, payload: KernelFactPayloadMap[K]): void {
    const currentSeq = seq++;
    const fact: KernelFactInput<K> = Object.freeze({
      id: `${sourceId}:${idSuffix}:${currentSeq}`,
      author,
      authorKind: 'adapter',
      authorSeq: currentSeq,
      occHlc: nowMs + currentSeq,
      kind,
      payload
    });
    facts.push(fact as KernelFactInput);
  }
  return { facts, push };
}

function slugify(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'default';
}

function inferWorkMode(text: string): WorkMode {
  const lower = text.toLowerCase();
  if (/(^|\/|-)(fix|bug|hotfix|incident|todo)\b/.test(lower)) return 'incident-or-todo';
  if (/(^|\/|-)(refactor|chore|debt|cleanup)\b/.test(lower)) return 'tech-debt';
  if (/(^|\/|-)(release|train)\b/.test(lower)) return 'release-train';
  return 'requirement';
}

function extractIssueKey(text: string): string | undefined {
  return /\b([A-Z]{2,10}-\d+)\b/.exec(text)?.[1];
}

function sanitizeRemoteUrl(raw: string): string {
  return raw.trim().replace(/^(https?:\/\/)[^/@\s]+@/i, '$1');
}

// ---------------------------------------------------------------------------
// 1. L0 Zero-Config Local Collector
// ---------------------------------------------------------------------------
export type CollectL0LocalFactsOptions = Readonly<{
  repoPaths: readonly string[]; sourceId?: string; author?: string; startAuthorSeq?: number;
  nowMs?: number; ttlMs?: number; includeCalendarDays?: boolean; exec?: SilentExecFn;
}>;

export type ScannedLocalRepoSummary = Readonly<{
  repoPath: string; repoName: string; branch: string; shortHead: string;
  remoteUrl: string; commitCount: number; userName?: string; userEmail?: string;
}>;

export type CollectL0LocalFactsResult = Readonly<{
  facts: readonly KernelFactInput[]; watermark: SourceWatermark;
  repos: readonly ScannedLocalRepoSummary[]; calendarDayCount: number;
}>;

export async function collectL0LocalFacts(options: CollectL0LocalFactsOptions): Promise<CollectL0LocalFactsResult> {
  const run = options.exec ?? execSilentCommand;
  const sourceId = options.sourceId ?? 'l0-local-git';
  const nowMs = options.nowMs ?? Date.now();
  const ttlMs = options.ttlMs ?? 5 * 60_000;
  const emitter = createFactEmitter(sourceId, options.author ?? 'adapter:l0-local', nowMs, options.startAuthorSeq ?? 1);

  const repos: ScannedLocalRepoSummary[] = [];
  let rootSpaceEmitted = false;
  let identityBound = false;

  for (const repoPath of options.repoPaths) {
    const git = (args: readonly string[]) => run({ command: 'git', args, cwd: repoPath, timeoutMs: 3_000 });
    const [branchRes, headRes, remoteRes, logRes, nameRes, emailRes] = await Promise.all([
      git(['rev-parse', '--abbrev-ref', 'HEAD']),
      git(['rev-parse', '--short', 'HEAD']),
      git(['remote', 'get-url', 'origin']),
      git(['log', '-n', '10', '--format=%H|%cI|%s']),
      git(['config', 'user.name']),
      git(['config', 'user.email'])
    ]);
    if (!branchRes.ok || !headRes.ok) continue;

    if (!rootSpaceEmitted) {
      rootSpaceEmitted = true;
      emitter.push('space-root', 'space.upsert', Object.freeze({ spaceId: 'space:local', parentId: null, name: 'Local Workspaces' }));
    }

    const repoName = basename(repoPath.replace(/[\\/]+$/, '')) || 'local-repo';
    const repoSlug = slugify(repoName);
    const branch = branchRes.stdout.trim() || 'HEAD';
    const shortHead = headRes.stdout.trim();
    const remoteUrl = remoteRes.ok ? sanitizeRemoteUrl(remoteRes.stdout) : '';
    const userName = nameRes.ok ? nameRes.stdout.trim() : '';
    const userEmail = emailRes.ok ? emailRes.stdout.trim() : '';
    const spaceId = `space:local:${repoSlug}`;

    emitter.push(`space-${repoSlug}`, 'space.upsert', Object.freeze({ spaceId, parentId: 'space:local', name: repoName }));

    let selfPrincipal: ExternalPrincipalRef | undefined;
    if (userName || userEmail) {
      selfPrincipal = Object.freeze({
        sourceInstanceId: 'local-git',
        externalId: userEmail || userName,
        ...(userEmail ? { email: userEmail } : {}),
        ...(userName ? { displayName: userName } : {}),
        kind: 'human'
      });
      if (!identityBound) {
        identityBound = true;
        emitter.push('identity-self', 'identity.bind', Object.freeze({
          personId: 'person:self', account: selfPrincipal, verifiedBy: 'local-git-self', boundAt: new Date(nowMs).toISOString()
        }));
      }
    }

    const branchSlug = slugify(branch);
    const linkedIssueKey = extractIssueKey(branch);
    const entityId = `local-branch:${repoSlug}:${branchSlug}`;
    emitter.push(`branch-${repoSlug}-${branchSlug}`, 'entity.claim', Object.freeze({
      entityId, workMode: inferWorkMode(branch), spaceId, title: `${repoName} · ${branch}`,
      sourceId, facet: 'vcs.merge', status: 'in-progress', observedMs: nowMs,
      scheduleState: 'tbd', startDate: null, plannedDate: null,
      ...(selfPrincipal ? { participants: Object.freeze([selfPrincipal]) } : {}),
      rawMetadata: Object.freeze({ branch, shortHead, remoteUrl: remoteUrl || null, linkedIssueKey: linkedIssueKey ?? null })
    }));

    const commitLines = logRes.ok ? logRes.stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean) : [];
    for (const line of commitLines) {
      const p1 = line.indexOf('|');
      const p2 = p1 > 0 ? line.indexOf('|', p1 + 1) : -1;
      if (p1 <= 0 || p2 <= p1) continue;
      const commitSha = line.slice(0, p1).trim();
      const subject = line.slice(p2 + 1).trim();
      if (!commitSha) continue;
      emitter.push(`commit-${repoSlug}-${commitSha.slice(0, 12)}`, 'relation.link', Object.freeze({
        edgeId: `edge:local-commit:${repoSlug}:${commitSha.slice(0, 12)}`,
        fromId: entityId,
        toId: extractIssueKey(subject) ?? linkedIssueKey ?? `commit:${commitSha.slice(0, 12)}`,
        relationKind: 'implements', sourceId, commitSha, repo: remoteUrl || repoName, evidence: subject.slice(0, 160)
      }));
    }

    repos.push(Object.freeze({
      repoPath, repoName, branch, shortHead, remoteUrl, commitCount: commitLines.length,
      ...(userName ? { userName } : {}), ...(userEmail ? { userEmail } : {})
    }));
  }

  let calendarDayCount = 0;
  if (options.includeCalendarDays !== false) {
    for (const day of BUILTIN_CN_STATUTORY_CALENDAR_DAYS) {
      emitter.push(`cal-${day.civilDate}`, 'calendar.day', day);
      calendarDayCount++;
    }
  }

  const watermark: SourceWatermark = Object.freeze({
    sourceId, kind: 'l0-local-git', health: 'fresh', observedMs: nowMs,
    watermarkAt: new Date(nowMs).toISOString(), ttlMs, entityCount: repos.length
  });
  if (options.repoPaths.length > 0 && repos.length > 0) {
    emitter.push('watermark', 'source.watermark', watermark);
  }
  return Object.freeze({ facts: Object.freeze(emitter.facts), watermark, repos: Object.freeze(repos), calendarDayCount });
}

// ---------------------------------------------------------------------------
// 2. T1 Local CLI Probe
// ---------------------------------------------------------------------------
export type LocalCliToolStatus = Readonly<{
  tool: 'git' | 'gh' | 'glab'; available: boolean; authenticated: boolean;
  version?: string; diagnostic?: string; durationMs: number;
}>;

export type LocalCliProbeReport = Readonly<{
  probedAtMs: number; git: LocalCliToolStatus; gh: LocalCliToolStatus; glab: LocalCliToolStatus;
  preferredTier: Readonly<{ github: 't1-cli' | 't2-http'; gitlab: 't1-cli' | 't2-http' }>;
}>;

async function probeOneCli(tool: 'git' | 'gh' | 'glab', run: SilentExecFn, timeoutMs: number): Promise<LocalCliToolStatus> {
  const startedAt = Date.now();
  const verRes = await run({ command: tool, args: ['--version'], timeoutMs });
  if (!verRes.ok) {
    return Object.freeze({
      tool, available: false, authenticated: false,
      diagnostic: verRes.timedOut ? 'version check timed out' : (verRes.error ?? 'not installed'),
      durationMs: Date.now() - startedAt
    });
  }
  const version = verRes.stdout.split(/\r?\n/)[0]?.trim() || 'installed';
  if (tool === 'git') {
    return Object.freeze({ tool, available: true, authenticated: true, version, durationMs: Date.now() - startedAt });
  }
  const authRes = await run({ command: tool, args: ['auth', 'status'], timeoutMs });
  return Object.freeze({
    tool, available: true, authenticated: authRes.ok, version,
    ...(!authRes.ok ? { diagnostic: authRes.timedOut ? 'auth status timed out' : 'not authenticated' } : {}),
    durationMs: Date.now() - startedAt
  });
}

export async function probeLocalCliTools(
  options?: Readonly<{ exec?: SilentExecFn; timeoutMs?: number }>
): Promise<LocalCliProbeReport> {
  const run = options?.exec ?? execSilentCommand;
  const timeoutMs = Math.min(3_000, Math.max(300, options?.timeoutMs ?? 3_000));
  const [git, gh, glab] = await Promise.all([
    probeOneCli('git', run, timeoutMs),
    probeOneCli('gh', run, timeoutMs),
    probeOneCli('glab', run, timeoutMs)
  ]);
  return Object.freeze({
    probedAtMs: Date.now(), git, gh, glab,
    preferredTier: Object.freeze({
      github: gh.available && gh.authenticated ? 't1-cli' : 't2-http',
      gitlab: glab.available && glab.authenticated ? 't1-cli' : 't2-http'
    })
  });
}

// ---------------------------------------------------------------------------
// 3. T2 Thin OSS Reachability & Conditional Sync (Zero Stage A Field Probing!)
// ---------------------------------------------------------------------------
export type OssReachabilityReport = Readonly<{
  reachable: boolean; normalizedUrl: string; preservedSubpath: string; httpStatus: number | null;
  authRequired: boolean; tlsError: boolean; proxyError: boolean; timedOut: boolean;
  latencyMs: number; platformHint?: string; redirectLocation?: string; diagnostic: string;
}>;

export async function checkOssReachability(
  rawUrl: string,
  hint?: string,
  options?: Readonly<{ timeoutMs?: number; fetchImpl?: FetchLike }>
): Promise<OssReachabilityReport> {
  const startedAt = Date.now();
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return Object.freeze({
      reachable: false, normalizedUrl: rawUrl.trim(), preservedSubpath: '', httpStatus: null,
      authRequired: false, tlsError: false, proxyError: false, timedOut: false,
      latencyMs: Date.now() - startedAt, ...(hint ? { platformHint: hint } : {}), diagnostic: 'Invalid OSS base URL'
    });
  }

  const preservedSubpath = parsed.pathname.replace(/\/+$/, '') || '/';
  const normalizedUrl = `${parsed.origin}${preservedSubpath === '/' ? '' : preservedSubpath}`;
  const timeoutMs = Math.max(200, options?.timeoutMs ?? 1_000);
  const fetcher: FetchLike = options?.fetchImpl ?? ((u, init) => fetch(u, init));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref?.();

  try {
    const res = await fetcher(normalizedUrl, { method: 'GET', redirect: 'manual', signal: controller.signal });
    await res.body?.cancel?.().catch(() => {});
    const authRequired = res.status === 401 || res.status === 403;
    const redirectLocation = res.headers.get('location') ?? undefined;
    return Object.freeze({
      reachable: true, normalizedUrl, preservedSubpath, httpStatus: res.status, authRequired,
      tlsError: false, proxyError: res.status === 407, timedOut: false, latencyMs: Date.now() - startedAt,
      ...(hint ? { platformHint: hint } : {}), ...(redirectLocation ? { redirectLocation } : {}),
      diagnostic: authRequired ? `Reachable (HTTP ${res.status}); credentials required` : `Reachable (HTTP ${res.status})`
    });
  } catch (err) {
    const cause = (err as { cause?: { message?: string; code?: string } })?.cause;
    const combined = `${err instanceof Error ? err.message : String(err)} ${cause?.message ?? ''} ${cause?.code ?? ''}`.trim();
    const timedOut = controller.signal.aborted || /abort|timeout/i.test(combined);
    const tlsError = /CERT|TLS|SSL|SELF_SIGNED|UNABLE_TO_VERIFY/i.test(combined);
    const proxyError = /PROXY|ECONNREFUSED.*proxy|407/i.test(combined);
    const diagnostic = timedOut ? `Timed out after ${timeoutMs}ms`
      : tlsError ? `TLS/CA verification failed: ${combined.slice(0, 180)}`
      : proxyError ? `Proxy connection failed: ${combined.slice(0, 180)}`
      : `Network error: ${combined.slice(0, 180)}`;
    return Object.freeze({
      reachable: false, normalizedUrl, preservedSubpath, httpStatus: null, authRequired: false,
      tlsError, proxyError, timedOut, latencyMs: Date.now() - startedAt,
      ...(hint ? { platformHint: hint } : {}), diagnostic
    });
  } finally {
    clearTimeout(timer);
  }
}

export type ThinSyncResult = Readonly<{
  ok: boolean; notModified: boolean; etag?: string; facts: readonly KernelFactInput[]; watermark: SourceWatermark;
}>;

function makeThinResult(
  emitter: ReturnType<typeof createFactEmitter>,
  ok: boolean, notModified: boolean, watermark: SourceWatermark, etag?: string
): ThinSyncResult {
  emitter.push('wm', 'source.watermark', watermark);
  return Object.freeze({ ok, notModified, ...(etag ? { etag } : {}), facts: Object.freeze(emitter.facts), watermark });
}

type ThinSourceKind = 't2-gitlab' | 't2-jenkins' | 't2-github' | 't2-ical';

async function fetchThinJson(
  emitter: ReturnType<typeof createFactEmitter>,
  opts: Readonly<{ sourceId: string; etag?: string; fetchImpl?: FetchLike }>,
  endpoint: string, headers: Record<string, string>, kind: ThinSourceKind, label: string, nowMs: number, ttlMs: number
): Promise<Readonly<{ early: ThinSyncResult } | { res: Response; body: unknown }>> {
  const wm = (health: SourceWatermark['health'], httpStatus?: number, reason?: string): SourceWatermark => Object.freeze({
    sourceId: opts.sourceId, kind, health, observedMs: nowMs, watermarkAt: new Date(nowMs).toISOString(), ttlMs,
    ...(httpStatus !== undefined ? { httpStatus } : {}), ...(reason ? { reason } : {})
  });
  let res: Response;
  try {
    res = await (opts.fetchImpl ?? ((u, init) => fetch(u, init)))(endpoint, { method: 'GET', headers, signal: AbortSignal.timeout(15_000) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { early: makeThinResult(emitter, false, false, wm('error', undefined, `${label} network error: ${msg.slice(0, 180)}`), opts.etag) };
  }
  const nextEtag = res.headers.get('etag') ?? opts.etag;
  if (res.status === 304) return { early: makeThinResult(emitter, true, true, wm('fresh', 304), nextEtag) };
  if (res.status === 401 || res.status === 403 || !res.ok) {
    const health = res.status === 401 || res.status === 403 ? 'expired' : 'error';
    return { early: makeThinResult(emitter, false, false, wm(health, res.status, `${label} HTTP ${res.status}`), nextEtag) };
  }
  try { return { res, body: await res.json() }; } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { early: makeThinResult(emitter, false, false, wm('error', res.status, `${label} invalid JSON: ${msg.slice(0, 180)}`), nextEtag) };
  }
}

function finalizeThinSync(
  emitter: ReturnType<typeof createFactEmitter>, res: Response, sourceId: string,
  kind: ThinSourceKind, nowMs: number, ttlMs: number, entityCount: number, prevEtag?: string
): ThinSyncResult {
  const watermark: SourceWatermark = Object.freeze({
    sourceId, kind, health: 'fresh', observedMs: nowMs, watermarkAt: new Date(nowMs).toISOString(), ttlMs, httpStatus: res.status, entityCount
  });
  return makeThinResult(emitter, true, false, watermark, res.headers.get('etag') ?? prevEtag);
}

export type SyncThinGitLabOptions = Readonly<{
  sourceId: string; baseUrl: string; spaceId: string; projectPath: string;
  token?: string; authHeader?: string; extraHeaders?: Readonly<Record<string, string>>;
  etag?: string; author?: string; startAuthorSeq?: number; nowMs?: number; ttlMs?: number; fetchImpl?: FetchLike;
}>;

export async function syncThinGitLab(opts: SyncThinGitLabOptions): Promise<ThinSyncResult> {
  const nowMs = opts.nowMs ?? Date.now();
  const ttlMs = opts.ttlMs ?? 5 * 60_000;
  const endpoint = `${opts.baseUrl.trim().replace(/\/+$/, '')}/api/v4/projects/${encodeURIComponent(opts.projectPath)}/merge_requests?state=all&per_page=50`;
  const headers: Record<string, string> = { accept: 'application/json', ...(opts.extraHeaders ?? {}) };
  if (opts.authHeader) headers.Authorization = opts.authHeader;
  else if (opts.token) headers['PRIVATE-TOKEN'] = opts.token;
  if (opts.etag) headers['If-None-Match'] = opts.etag;

  const emitter = createFactEmitter(opts.sourceId, opts.author ?? `adapter:${opts.sourceId}`, nowMs, opts.startAuthorSeq ?? 1);
  const fetched = await fetchThinJson(emitter, opts, endpoint, headers, 't2-gitlab', 'GitLab', nowMs, ttlMs);
  if ('early' in fetched) return fetched.early;
  const { res, body: rawItems } = fetched;
  const items = Array.isArray(rawItems) ? rawItems : [];

  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const mr = raw as Record<string, unknown>;
    const iid = typeof mr.iid === 'number' ? mr.iid : Number(mr.iid);
    if (!Number.isFinite(iid)) continue;
    const title = typeof mr.title === 'string' ? mr.title : `MR !${iid}`;
    const state = typeof mr.state === 'string' ? mr.state.toLowerCase() : 'opened';
    const sha = typeof mr.merge_commit_sha === 'string' && mr.merge_commit_sha
      ? mr.merge_commit_sha : typeof mr.sha === 'string' ? mr.sha : undefined;
    const entityId = `gitlab:${opts.projectPath}:mr:${iid}`;
    const linkedIssue = extractIssueKey(`${title} ${typeof mr.source_branch === 'string' ? mr.source_branch : ''}`);
    const mrAuthor = mr.author && typeof mr.author === 'object' ? (mr.author as Record<string, unknown>) : null;
    const participants: ExternalPrincipalRef[] = mrAuthor && mrAuthor.id !== undefined
      ? [Object.freeze({ sourceInstanceId: opts.sourceId, externalId: String(mrAuthor.id), ...(typeof mrAuthor.name === 'string' ? { displayName: mrAuthor.name } : {}) })]
      : [];

    emitter.push(`mr-${iid}`, 'entity.claim', Object.freeze({
      entityId: linkedIssue ?? entityId, workMode: inferWorkMode(title), spaceId: opts.spaceId, title,
      sourceId: opts.sourceId, facet: 'vcs.merge', status: state === 'merged' ? 'merged' : state === 'closed' ? 'closed' : 'open',
      observedMs: nowMs,
      ...(participants.length > 0 ? { participants: Object.freeze(participants) } : {}),
      rawMetadata: Object.freeze({ mrIid: iid, commitSha: sha ?? null, projectPath: opts.projectPath })
    }));
    if (sha || linkedIssue) {
      emitter.push(`mr-edge-${iid}`, 'relation.link', Object.freeze({
        edgeId: `edge:gitlab:${opts.projectPath}:mr:${iid}`, fromId: entityId, toId: linkedIssue ?? `repo:${opts.projectPath}`,
        relationKind: state === 'merged' ? 'merges' : 'implements', sourceId: opts.sourceId,
        ...(sha ? { commitSha: sha } : {}), mrIid: iid, repo: opts.projectPath
      }));
    }
  }
  return finalizeThinSync(emitter, res, opts.sourceId, 't2-gitlab', nowMs, ttlMs, items.length, opts.etag);
}

export type SyncThinJenkinsOptions = Readonly<{
  sourceId: string; baseUrl: string; spaceId: string; jobPath: string;
  authHeader?: string; extraHeaders?: Readonly<Record<string, string>>;
  etag?: string; deployFacet?: Extract<ClaimFacet, 'ci.deploy.sit' | 'ci.deploy.uat' | 'ci.deploy.prod'>;
  anchorNodeId?: string; author?: string; startAuthorSeq?: number; nowMs?: number; ttlMs?: number; fetchImpl?: FetchLike;
}>;

export async function syncThinJenkins(opts: SyncThinJenkinsOptions): Promise<ThinSyncResult> {
  const nowMs = opts.nowMs ?? Date.now();
  const ttlMs = opts.ttlMs ?? 5 * 60_000;
  const jobUrlPath = opts.jobPath.split('/').map((s) => s.trim()).filter(Boolean).map((seg) => `/job/${encodeURIComponent(seg)}`).join('');
  const endpoint = `${opts.baseUrl.trim().replace(/\/+$/, '')}${jobUrlPath}/api/json?tree=name,url,builds[number,result,building,timestamp,url,actions[lastBuiltRevision[SHA1]]]`;
  const headers: Record<string, string> = { accept: 'application/json', ...(opts.extraHeaders ?? {}) };
  if (opts.authHeader) headers.Authorization = opts.authHeader;
  if (opts.etag) headers['If-None-Match'] = opts.etag;

  const emitter = createFactEmitter(opts.sourceId, opts.author ?? `adapter:${opts.sourceId}`, nowMs, opts.startAuthorSeq ?? 1);
  const fetched = await fetchThinJson(emitter, opts, endpoint, headers, 't2-jenkins', 'Jenkins', nowMs, ttlMs);
  if ('early' in fetched) return fetched.early;
  const { res, body: rawBody } = fetched;
  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as Record<string, unknown>;
  const builds = Array.isArray(body?.builds) ? body.builds : [];
  const jobName = typeof body?.name === 'string' ? body.name : opts.jobPath;
  const facet = opts.deployFacet ?? 'ci.deploy.sit';

  for (const raw of builds) {
    if (!raw || typeof raw !== 'object') continue;
    const b = raw as Record<string, unknown>;
    const num = typeof b.number === 'number' ? b.number : Number(b.number);
    if (!Number.isFinite(num)) continue;
    const resultStr = b.building === true ? 'running' : (typeof b.result === 'string' ? b.result.toLowerCase() : 'unknown');
    const actions = Array.isArray(b.actions) ? b.actions : [];
    const commitSha = actions
      .map((act) => (act as { lastBuiltRevision?: { SHA1?: unknown } } | null)?.lastBuiltRevision?.SHA1)
      .find((v): v is string => typeof v === 'string' && v.trim().length > 0)?.trim();
    const entityId = opts.anchorNodeId ?? `jenkins:${opts.jobPath}`;

    emitter.push(`build-${num}`, 'entity.claim', Object.freeze({
      entityId, workMode: 'release-train', spaceId: opts.spaceId, title: `${jobName} #${num}`,
      sourceId: opts.sourceId, facet, status: resultStr, sourceRevision: num,
      observedMs: typeof b.timestamp === 'number' ? b.timestamp : nowMs,
      rawMetadata: Object.freeze({ buildNumber: num, result: resultStr, commitSha: commitSha ?? null })
    }));
    if (commitSha) {
      emitter.push(`build-edge-${num}`, 'relation.link', Object.freeze({
        edgeId: `edge:jenkins:${opts.jobPath}:build:${num}`, fromId: `jenkins:${opts.jobPath}:build:${num}`,
        toId: entityId, relationKind: 'deploys', sourceId: opts.sourceId, commitSha,
        ...(opts.anchorNodeId ? { anchorNodeId: opts.anchorNodeId } : {})
      }));
    }
  }
  return finalizeThinSync(emitter, res, opts.sourceId, 't2-jenkins', nowMs, ttlMs, builds.length, opts.etag);
}

export type SyncThinGitHubOptions = Readonly<{
  sourceId: string; baseUrl: string; spaceId: string; repo?: string;
  authHeader?: string; extraHeaders?: Readonly<Record<string, string>>;
  etag?: string; author?: string; startAuthorSeq?: number; nowMs?: number; ttlMs?: number; fetchImpl?: FetchLike;
}>;

export async function syncThinGitHub(opts: SyncThinGitHubOptions): Promise<ThinSyncResult> {
  const nowMs = opts.nowMs ?? Date.now();
  const ttlMs = opts.ttlMs ?? 5 * 60_000;
  const trimmedBase = opts.baseUrl.trim().replace(/\/+$/, '');
  const apiBase = /^https?:\/\/(?:www\.)?github\.com$/i.test(trimmedBase) ? 'https://api.github.com' : trimmedBase;
  const cleanRepo = opts.repo?.trim().replace(/^\/+|\/+$/g, '');
  const endpoint = cleanRepo
    ? `${apiBase}/repos/${cleanRepo}/issues?state=open&per_page=20`
    : `${apiBase}/user/issues?filter=assigned&per_page=20`;
  const headers: Record<string, string> = {
    accept: 'application/vnd.github+json', 'user-agent': 'WorkNerve-v2', ...(opts.extraHeaders ?? {})
  };
  if (opts.authHeader) headers.Authorization = opts.authHeader;
  if (opts.etag) headers['If-None-Match'] = opts.etag;

  const emitter = createFactEmitter(opts.sourceId, opts.author ?? `adapter:${opts.sourceId}`, nowMs, opts.startAuthorSeq ?? 1);
  const fetched = await fetchThinJson(emitter, opts, endpoint, headers, 't2-github', 'GitHub', nowMs, ttlMs);
  if ('early' in fetched) return fetched.early;
  const { res, body: rawItems } = fetched;
  const items = Array.isArray(rawItems) ? rawItems : [];
  let entityCount = 0;

  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const num = typeof item.number === 'number' ? item.number : Number(item.number);
    if (!Number.isFinite(num)) continue;
    const title = typeof item.title === 'string' && item.title.trim() ? item.title.trim() : `#${num}`;
    const state = typeof item.state === 'string' ? item.state.toLowerCase() : 'open';
    const repoObj = item.repository && typeof item.repository === 'object' ? (item.repository as Record<string, unknown>) : null;
    const repoName = cleanRepo || (typeof repoObj?.full_name === 'string' ? repoObj.full_name : 'github');
    const isPr = Boolean(item.pull_request);
    const linkedIssue = extractIssueKey(title);
    const entityId = linkedIssue ?? `github:${repoName}#${num}`;
    const msObj = item.milestone && typeof item.milestone === 'object' ? (item.milestone as Record<string, unknown>) : null;
    const dueOn = typeof msObj?.due_on === 'string' && /^\d{4}-\d{2}-\d{2}/.test(msObj.due_on)
      ? (msObj.due_on.slice(0, 10) as CivilDate) : null;
    const actor = (item.assignee ?? item.user) as Record<string, unknown> | null | undefined;
    const participants: ExternalPrincipalRef[] = actor && typeof actor === 'object' && actor.login
      ? [Object.freeze({ sourceInstanceId: opts.sourceId, externalId: String(actor.id ?? actor.login), displayName: String(actor.login) })]
      : [];

    emitter.push(`gh-${num}`, 'entity.claim', Object.freeze({
      entityId, workMode: inferWorkMode(title), spaceId: opts.spaceId, title, sourceId: opts.sourceId,
      facet: isPr ? 'vcs.merge' : 'portal.lifecycle',
      status: isPr ? (state === 'closed' ? 'merged' : 'open') : (state === 'closed' ? 'done' : 'developing'),
      observedMs: nowMs, scheduleState: dueOn ? 'scheduled' : 'tbd', startDate: null, plannedDate: dueOn,
      ...(participants.length > 0 ? { participants: Object.freeze(participants) } : {}),
      rawMetadata: Object.freeze({ issueNumber: num, repo: repoName, isPullRequest: isPr })
    }));
    entityCount++;
  }
  return finalizeThinSync(emitter, res, opts.sourceId, 't2-github', nowMs, ttlMs, entityCount, opts.etag);
}

export type SyncThinIcalOptions = Readonly<{
  sourceId: string; baseUrl: string; spaceId: string;
  authHeader?: string; extraHeaders?: Readonly<Record<string, string>>;
  etag?: string; author?: string; startAuthorSeq?: number; nowMs?: number; ttlMs?: number; fetchImpl?: FetchLike;
}>;

function parseIcsCivilDate(raw: string | undefined): CivilDate | null {
  if (!raw) return null;
  const m = /(\d{4})(\d{2})(\d{2})/.exec(raw.trim());
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${m[1]}-${m[2]}-${m[3]}` as CivilDate;
}

const MAX_LOCAL_ICS_BYTES = 5 * 1024 * 1024;

export function parseIcsTextToFacts(
  text: string,
  opts: Readonly<{ sourceId: string; spaceId: string; author: string; startAuthorSeq: number; nowMs: number }>
): Readonly<{ facts: readonly KernelFactInput[]; entityCount: number }> {
  const emitter = createFactEmitter(opts.sourceId, opts.author, opts.nowMs, opts.startAuthorSeq);
  const unfolded = text.replace(/\r?\n[ \t]/g, '');
  const blocks = unfolded.split(/BEGIN:VEVENT/i).slice(1, 101);
  let count = 0;
  for (let i = 0; i < blocks.length; i++) {
    const body = blocks[i].split(/END:VEVENT/i)[0] ?? '';
    const fields = new Map<string, string>();
    for (const line of body.split(/\r?\n/)) {
      const idx = line.indexOf(':');
      if (idx <= 0) continue;
      const key = line.slice(0, idx).split(';')[0].trim().toUpperCase();
      const val = line.slice(idx + 1).trim().replace(/\\n/g, ' ').replace(/\\([,;\\])/g, '$1');
      if (key && val && !fields.has(key)) fields.set(key, val);
    }
    const startDate = parseIcsCivilDate(fields.get('DTSTART'));
    if (!startDate) continue;
    const endDate = parseIcsCivilDate(fields.get('DTEND')) ?? startDate;
    const summary = fields.get('SUMMARY') || `日程 ${startDate}`;
    const uid = fields.get('UID') || `${startDate}-${i}`;
    const metaText = `${summary} ${fields.get('CATEGORIES') ?? ''}`;
    const isFreeze = /封网|冻结|freeze|blackout/i.test(metaText);
    const isHoliday = /休假|放假|节假日|holiday/i.test(metaText);
    if (isFreeze || isHoliday) {
      emitter.push(`cal-${startDate}-${i}`, 'calendar.day', Object.freeze({
        civilDate: startDate,
        workStatus: isHoliday ? 'statutory-holiday' : 'workday',
        releaseStatus: isFreeze ? 'freeze' : 'open',
        label: summary.slice(0, 60)
      }));
    }
    emitter.push(`evt-${i}`, 'entity.claim', Object.freeze({
      entityId: `ical:${slugify(uid)}`, workMode: isFreeze ? 'release-train' : 'requirement',
      spaceId: opts.spaceId, title: summary.slice(0, 140), sourceId: opts.sourceId,
      facet: 'portal.lifecycle', status: 'scheduled', observedMs: opts.nowMs,
      scheduleState: 'scheduled', startDate, plannedDate: endDate >= startDate ? endDate : startDate,
      rawMetadata: Object.freeze({ uid, isFreeze, isHoliday })
    }));
    count++;
  }
  return Object.freeze({ facts: Object.freeze(emitter.facts), entityCount: count });
}

export function collectLocalIcsFacts(
  filePath: string,
  opts?: Readonly<{ sourceId?: string; spaceId?: string; author?: string; startAuthorSeq?: number; nowMs?: number; ttlMs?: number }>
): ThinSyncResult {
  const resolved = resolve(filePath.trim()), nowMs = opts?.nowMs ?? Date.now(), ttlMs = opts?.ttlMs ?? 10 * 60_000;
  const sourceId = opts?.sourceId ?? `local-ics:${slugify(basename(resolved))}`;
  const author = opts?.author ?? `adapter:${sourceId}`, startAuthorSeq = opts?.startAuthorSeq ?? 1, spaceId = opts?.spaceId ?? 'space:local';
  const singleWm = (health: SourceWatermark['health'], reason?: string): ThinSyncResult => {
    const wm: SourceWatermark = Object.freeze({ sourceId, kind: 'l0-local-ics', health, observedMs: nowMs, watermarkAt: new Date(nowMs).toISOString(), ttlMs, ...(reason ? { reason } : {}) });
    return makeThinResult(createFactEmitter(sourceId, author, nowMs, startAuthorSeq), health === 'fresh', false, wm);
  };
  if (!existsSync(resolved)) return singleWm('offline', `Local ICS file not found: ${basename(resolved)}`);
  try {
    const st = statSync(resolved);
    if (!st.isFile() || !resolved.toLowerCase().endsWith('.ics')) return singleWm('error', 'Target path must be a .ics file');
    if (st.size > MAX_LOCAL_ICS_BYTES) return singleWm('error', `Local ICS file exceeds 5MB limit (${st.size} bytes)`);
    const parsed = parseIcsTextToFacts(readFileSync(resolved, 'utf8'), { sourceId, spaceId, author, startAuthorSeq, nowMs });
    const wm: SourceWatermark = Object.freeze({ sourceId, kind: 'l0-local-ics', health: 'fresh', observedMs: nowMs, watermarkAt: new Date(nowMs).toISOString(), ttlMs, entityCount: parsed.entityCount });
    const seq = startAuthorSeq + parsed.facts.length;
    const wmFact: KernelFactInput = Object.freeze({ id: `${sourceId}:wm:${seq}`, author, authorKind: 'adapter', authorSeq: seq, occHlc: nowMs + seq, kind: 'source.watermark', payload: wm });
    return Object.freeze({ ok: true, notModified: false, facts: Object.freeze([...parsed.facts, wmFact]), watermark: wm });
  } catch (err) {
    return singleWm('error', `Local ICS read error: ${(err instanceof Error ? err.message : String(err)).slice(0, 160)}`);
  }
}

export async function syncThinIcal(opts: SyncThinIcalOptions): Promise<ThinSyncResult> {
  const nowMs = opts.nowMs ?? Date.now(), ttlMs = opts.ttlMs ?? 10 * 60_000;
  const headers: Record<string, string> = { accept: 'text/calendar, text/plain, */*', ...(opts.extraHeaders ?? {}) };
  if (opts.authHeader) headers.Authorization = opts.authHeader;
  if (opts.etag) headers['If-None-Match'] = opts.etag;
  const author = opts.author ?? `adapter:${opts.sourceId}`, startAuthorSeq = opts.startAuthorSeq ?? 1;
  const emitter = createFactEmitter(opts.sourceId, author, nowMs, startAuthorSeq);
  const wm = (health: SourceWatermark['health'], httpStatus?: number, reason?: string): SourceWatermark => Object.freeze({
    sourceId: opts.sourceId, kind: 't2-ical', health, observedMs: nowMs, watermarkAt: new Date(nowMs).toISOString(), ttlMs,
    ...(httpStatus !== undefined ? { httpStatus } : {}), ...(reason ? { reason } : {})
  });
  let res: Response;
  try { res = await (opts.fetchImpl ?? ((u, init) => fetch(u, init)))(opts.baseUrl.trim(), { method: 'GET', headers, signal: AbortSignal.timeout(15_000) }); }
  catch (err) { return makeThinResult(emitter, false, false, wm('error', undefined, `iCal network error: ${(err instanceof Error ? err.message : String(err)).slice(0, 180)}`), opts.etag); }
  const nextEtag = res.headers.get('etag') ?? opts.etag;
  if (res.status === 304) return makeThinResult(emitter, true, true, wm('fresh', 304), nextEtag);
  if (res.status === 401 || res.status === 403 || !res.ok) return makeThinResult(emitter, false, false, wm(res.status === 401 || res.status === 403 ? 'expired' : 'error', res.status, `iCal HTTP ${res.status}`), nextEtag);
  const parsed = parseIcsTextToFacts(await res.text(), { sourceId: opts.sourceId, spaceId: opts.spaceId, author, startAuthorSeq, nowMs });
  const watermark: SourceWatermark = Object.freeze({ sourceId: opts.sourceId, kind: 't2-ical', health: 'fresh', observedMs: nowMs, watermarkAt: new Date(nowMs).toISOString(), ttlMs, httpStatus: res.status, entityCount: parsed.entityCount });
  const seq = startAuthorSeq + parsed.facts.length;
  const wmFact: KernelFactInput = Object.freeze({ id: `${opts.sourceId}:wm:${seq}`, author, authorKind: 'adapter', authorSeq: seq, occHlc: nowMs + seq, kind: 'source.watermark', payload: watermark });
  return Object.freeze({ ok: true, notModified: false, ...(nextEtag ? { etag: nextEtag } : {}), facts: Object.freeze([...parsed.facts, wmFact]), watermark });
}
