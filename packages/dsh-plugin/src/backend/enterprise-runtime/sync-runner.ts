// Enterprise Sync Runner, Per-Source Scheduler Adapter & Everyday Auth-B Cookie Renewal (ADR-0005).
// Delegates cadence, backoff, dynamic calendar windows, and multi-page cursor pagination to
// `@worknerve/core/structure` (`createSyncScheduler`), transparently refreshing Auth-B on 401.

import type { CodeActivityCandidate, DeliveryRecordCandidate, DiscussionCandidate, DocumentCandidate, LinkHint, NormalizedEntityKind, RequirementCandidate, SourceTopologyInstance, TaskCandidate } from '@worknerve/contracts/adapter-sdk';
import { buildSyncQueryForInstance, computeDynamicCalendarWindow, createSyncScheduler, deriveBaseUrlFromTopology, expandInstanceEndpoints, expandSyncUnits, type BoundSourceInstance, type CorrelationSnapshot, type MultiHopChain, type PersistentAdapterFoundation, type ResolvedRelation, type SourceSyncStateSnapshot, type StoredPersonalCredential, type SubjectGrantInfo } from '@worknerve/core/structure';
import { detectLocalBrowserExecutable, isBrowserProfileTombstoned, launchInteractiveAuthBLogin, resolveBrowserProfileDir, silentRefreshBrowserCookies, type AuthBCapturedHostCookies } from './auth-b-login.ts';
import { classifySourceNetworkError, detectSingleTokenSourceCredential, type BatchConnectResultItem, type HostFsOps, type LocalAuthDetectionItem, type SourceReachabilityDiagnosticKind, type SourceReachabilityEntry } from './local-auth-detector.ts';

export { buildSyncQueryForInstance, computeDynamicCalendarWindow, expandInstanceEndpoints, expandSyncUnits };
export type { SourceSyncStateSnapshot };

export type MultiHopChainSummary = Readonly<{
  fromKind: NormalizedEntityKind; fromId: string; toKind: NormalizedEntityKind; toId: string;
  hops: readonly string[]; hopCount: number; evidenceRefs: readonly string[];
}>;

export type SummarizedCorrelationGraph = Readonly<{
  requirements: readonly RequirementCandidate[]; tasks: readonly TaskCandidate[];
  standaloneTasks: readonly TaskCandidate[]; linkedTasks: readonly TaskCandidate[];
  codeActivities: readonly CodeActivityCandidate[]; deliveryRecords: readonly DeliveryRecordCandidate[];
  documents: readonly DocumentCandidate[]; discussions: readonly DiscussionCandidate[];
  relations: readonly ResolvedRelation[]; unresolvedHints: readonly LinkHint[];
  chains: readonly MultiHopChain[]; truncated: boolean;
  multiHopChains: readonly MultiHopChainSummary[]; candidateAmbiguities: readonly ResolvedRelation[];
}>;

export type WorkshopProbePortalInput = Readonly<{
  url: string; loginUrl?: string; readProbes?: readonly string[]; label?: string; version?: string;
  headed?: boolean; persistentProfileDir?: string; additionalUrls?: readonly string[]; timeoutMs?: number;
}>;

const DEFAULT_AUTO_SYNC_INTERVAL_SEC = 120;
const DEFAULT_COOKIE_TTL_MS = 8 * 3600 * 1000;
const asNonEmptyString = (v: unknown): string | undefined => typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;

export function summarizeCorrelationGraph(snapshot: CorrelationSnapshot): SummarizedCorrelationGraph {
  const standaloneTasks = snapshot.standaloneTasks.length > 0 ? snapshot.standaloneTasks : snapshot.tasks.filter(t => !t.requirementRef);
  const linkedTasks = snapshot.tasks.filter(t => Boolean(t.requirementRef));
  const candidateAmbiguities = snapshot.relations.filter(r => r.status === 'candidate');
  const labelById = new Map<string, string>();
  for (const r of snapshot.requirements) labelById.set(r.id, r.displayId ?? r.id);
  for (const t of snapshot.tasks) labelById.set(t.id, t.displayId ?? t.id);
  for (const c of snapshot.codeActivities) labelById.set(c.id, c.branch ?? c.id);
  for (const d of snapshot.deliveryRecords) labelById.set(d.id, d.id);
  for (const doc of snapshot.documents ?? []) { const id = doc.entityId || doc.id; if (id) labelById.set(id, doc.title || id); }
  for (const disc of snapshot.discussions ?? []) { const id = disc.entityId || disc.id; if (id) labelById.set(id, disc.title || id); }
  const labelFor = (id: string): string => labelById.get(id) ?? id;
  const multiHopChains: MultiHopChainSummary[] = snapshot.chains.map(chain => Object.freeze({
    fromKind: chain.fromKind, fromId: chain.fromId, toKind: chain.toKind, toId: chain.toId,
    hops: Object.freeze([labelFor(chain.fromId), ...chain.hops.map(h => labelFor(h.toId))]),
    hopCount: chain.hops.length, evidenceRefs: chain.evidenceRefs
  }));
  return Object.freeze({
    requirements: snapshot.requirements, tasks: snapshot.tasks,
    standaloneTasks: Object.freeze(standaloneTasks), linkedTasks: Object.freeze(linkedTasks),
    codeActivities: snapshot.codeActivities, deliveryRecords: snapshot.deliveryRecords,
    documents: snapshot.documents ?? Object.freeze([]), discussions: snapshot.discussions ?? Object.freeze([]),
    relations: snapshot.relations, unresolvedHints: snapshot.unresolvedHints,
    chains: snapshot.chains, truncated: snapshot.truncated,
    multiHopChains: Object.freeze(multiHopChains), candidateAmbiguities: Object.freeze(candidateAmbiguities)
  });
}

async function trySameOriginFormSsoFallback(entryUrl: string, targetHost: string): Promise<AuthBCapturedHostCookies | undefined> {
  try {
    const entryParsed = new URL(entryUrl);
    if (entryParsed.host.toLowerCase() !== targetHost.toLowerCase()) return undefined;
    const extractSetCookies = (res: Response): string[] => {
      const hdrs = res.headers as unknown as { getSetCookie?: () => string[]; get(n: string): string | null };
      if (typeof hdrs.getSetCookie === 'function') return hdrs.getSetCookie();
      const single = hdrs.get('set-cookie');
      return single ? [single] : [];
    };
    const getRes = await fetch(entryUrl, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(5_000) });
    let rawCookies = extractSetCookies(getRes);
    if (rawCookies.length === 0) {
      const html = await getRes.text();
      const formMatch = /<form\b([^>]*)>/i.exec(html);
      if (formMatch && /method\s*=\s*["']?post["']?/i.test(formMatch[1] ?? '')) {
        const actionMatch = /action\s*=\s*["']([^"']+)["']/i.exec(formMatch[1] ?? '');
        const actionUrl = new URL(actionMatch?.[1] ?? entryParsed.pathname, entryParsed.origin);
        if (actionUrl.host.toLowerCase() === targetHost.toLowerCase()) {
          const postRes = await fetch(actionUrl.toString(), { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(5_000) });
          rawCookies = extractSetCookies(postRes);
        }
      }
    }
    const cookieHeader = rawCookies.map(l => l.split(';')[0]?.trim() ?? '').filter(p => p.includes('=')).join('; ');
    return cookieHeader ? Object.freeze({ cookieHeader, expiresAt: new Date(Date.now() + DEFAULT_COOKIE_TTL_MS).toISOString() }) : undefined;
  } catch (e) { void e; return undefined; }
}

export type EnterpriseSyncRunnerDeps = Readonly<{
  foundation: PersistentAdapterFoundation; fsOps: HostFsOps; browserProfilesRootDir: string;
  syncIntervalSec?: number; nowIso: () => string; clock: () => number; isClosed: () => boolean;
  getDefaultSubject: () => string; getActiveGrant: (subject: string) => SubjectGrantInfo | undefined;
  topologyBySource: ReadonlyMap<string, SourceTopologyInstance>;
  bindingsByInstance: ReadonlyMap<string, readonly BoundSourceInstance[]>;
  createScopedAbortController: () => Readonly<{ controller: AbortController; release: () => void }>;
  checkTopologyReachability: (opts?: Readonly<{ force?: boolean }>) => Promise<Readonly<Record<string, SourceReachabilityEntry>>>;
  onCookieCaptured: (subject: string, host: string, cookie: AuthBCapturedHostCookies) => void;
  readCachedCookie: (subject: string, host: string) => AuthBCapturedHostCookies | undefined;
  clearCachedCookie: (subject: string, host: string) => void;
  resolvePendingCredentialPrompt: (requestId: string | undefined, sourceInstanceId: string, outcome: Readonly<{ ok: boolean; cancelled?: boolean; reason?: string }>) => boolean;
  notifyDataChanged: (subject: string) => void;
  probePortalOverride?: (input: WorkshopProbePortalInput) => Promise<Readonly<Record<string, unknown>>>;
}>;

export function createEnterpriseSyncRunner(deps: EnterpriseSyncRunnerDeps) {
  const scheduler = createSyncScheduler({ clock: deps.clock, nowIso: deps.nowIso, defaultIntervalSec: 0 });
  const parseSec = (raw: number | string | undefined) => {
    const n = typeof raw === 'number' ? raw : (typeof raw === 'string' && raw.trim() ? Number(raw.trim()) : Number.NaN);
    if (!Number.isFinite(n)) return undefined;
    return n <= 0 ? Object.freeze({ intervalSec: 0, disabledByEnv: true }) : Object.freeze({ intervalSec: Math.max(1, Math.min(86_400, Math.floor(n))), disabledByEnv: false });
  };
  const autoSyncPolicy = parseSec(process.env.WORKNERVE_AUTO_SYNC_SEC) ?? parseSec(process.env.WORKNERVE_ENTERPRISE_SYNC_INTERVAL_SEC) ?? parseSec(deps.syncIntervalSec) ?? Object.freeze({ intervalSec: DEFAULT_AUTO_SYNC_INTERVAL_SEC, disabledByEnv: false });

  let userConfiguredSchedule = false;
  let scheduleTimer: ReturnType<typeof setInterval> | undefined;
  let checkOpCounter = 0;
  const queuedBackgroundSyncSubjects = new Map<string, boolean>();
  const pendingBackgroundSyncTimers = new Set<ReturnType<typeof setTimeout>>();

  const hasValidSubjectProfile = (subject: string): boolean =>
    !isBrowserProfileTombstoned(deps.browserProfilesRootDir, subject) &&
    deps.fsOps.existsSync(resolveBrowserProfileDir(deps.browserProfilesRootDir, subject));

  const snapshotSyncSchedule = () => {
    const intervalSec = scheduler.getIntervalSec(), lastSyncAt = scheduler.getLastSyncAt(), lastSyncOk = scheduler.getLastSyncOk();
    return Object.freeze({ enabled: intervalSec > 0, intervalSec, inFlight: scheduler.isInFlight(), runCount: scheduler.getRunCount(), ...(lastSyncAt ? { lastSyncAt } : {}), ...(lastSyncOk !== undefined ? { lastSyncOk } : {}), expiredAuthSources: scheduler.getExpiredAuthSources() });
  };
  const buildSourceSyncStatesPayload = (subject = deps.getDefaultSubject()) =>
    scheduler.getSourceStates(subject, deps.topologyBySource, deps.bindingsByInstance);
  const clearSourceSyncBackoff = (subject: string, sourceInstanceId: string) => scheduler.clearSourceBackoff(subject, sourceInstanceId);
  const clearSubjectSourceSyncState = (subject: string) => scheduler.clearSubjectState(subject);

  async function verifySessionCookieNotRejected(subject: string, sourceInstanceId: string): Promise<boolean> {
    const grant = deps.getActiveGrant(subject);
    const primary = deps.bindingsByInstance.get(sourceInstanceId)?.[0];
    if (!grant || !primary) return true;
    const { controller: ac, release } = deps.createScopedAbortController();
    const timer = setTimeout(() => { try { ac.abort(); } catch (e) { void e; } }, 4_000);
    try {
      const res = await deps.foundation.checkInstanceConnection({
        subject, accessEpoch: grant.accessEpoch, generation: grant.generation, binding: primary,
        runId: `silent-verify-${++checkOpCounter}-${sourceInstanceId}`, scopeKey: sourceInstanceId, signal: ac.signal
      });
      return !(res.ok === false && res.error.code === 'unauthenticated');
    } catch (e) { void e; return true; } finally { clearTimeout(timer); release(); }
  }

  const storeBrowserCookie = (subject: string, sourceInstanceId: string, host: string, cookie: AuthBCapturedHostCookies) => {
    deps.onCookieCaptured(subject, host, cookie);
    deps.foundation.setCredential(subject, sourceInstanceId, { mode: 'browser-session', cookieHeader: cookie.cookieHeader, expiresAt: cookie.expiresAt });
  };
  const markSourceConnected = (subject: string, sourceInstanceId: string) => {
    clearSourceSyncBackoff(subject, sourceInstanceId);
    deps.resolvePendingCredentialPrompt(undefined, sourceInstanceId, { ok: true });
  };

  async function tryTransparentSilentCookieRefresh(subject: string, inst: SourceTopologyInstance, signal: AbortSignal): Promise<boolean> {
    if (deps.isClosed() || signal.aborted || deps.probePortalOverride || inst.authMode !== 'browser-session' || !hasValidSubjectProfile(subject)) return false;
    const baseUrl = deriveBaseUrlFromTopology(inst);
    if (!baseUrl) return false;
    const loginUrl = asNonEmptyString(inst.scopeConfig?.loginUrl);
    const validLogin = loginUrl && /^https?:\/\//i.test(loginUrl) ? loginUrl : undefined;
    const browserPath = detectLocalBrowserExecutable();
    const res = await silentRefreshBrowserCookies({ url: baseUrl, ...(validLogin ? { loginUrl: validLogin } : {}), ...(browserPath ? { executablePath: browserPath } : {}), persistentProfileDir: resolveBrowserProfileDir(deps.browserProfilesRootDir, subject), cookieDomainFilter: new URL(validLogin ?? baseUrl).hostname, timeoutMs: 8_000 });
    if (!res.ok) return false;
    const targetHost = new URL(baseUrl).host.toLowerCase();
    const hostEntry = res.capturedCookiesByHost?.[targetHost];
    const cookieHeader = hostEntry?.cookieHeader ?? res.capturedCookieHeader;
    if (!cookieHeader?.trim()) return false;
    const expiresAt = hostEntry?.expiresAt ?? res.capturedCookieExpiresAt ?? new Date(Date.now() + DEFAULT_COOKIE_TTL_MS).toISOString();
    storeBrowserCookie(subject, inst.sourceInstanceId, targetHost, Object.freeze({ cookieHeader, expiresAt }));
    return true;
  }

  async function runCheckForSubject(subject = deps.getDefaultSubject()) {
    const grant = deps.getActiveGrant(subject);
    if (!grant) return { ok: false as const, error: { code: 'revoked', message: `Subject ${subject} is revoked or not authorized` } };
    if (deps.bindingsByInstance.size === 0) return { ok: false as const, error: { code: 'not-installed', message: 'No bound topology instances available to check' } };
    const { controller: ac, release } = deps.createScopedAbortController();
    const results: Array<Readonly<Record<string, unknown>>> = [];
    try {
      for (const [sourceInstanceId, bindings] of deps.bindingsByInstance.entries()) {
        const primary = bindings[0];
        if (!primary) continue;
        const res = await deps.foundation.checkInstanceConnection({
          subject, accessEpoch: grant.accessEpoch, generation: grant.generation, binding: primary,
          runId: `check-${++checkOpCounter}-${sourceInstanceId}`, scopeKey: sourceInstanceId, signal: ac.signal
        });
        const probeHost = deps.topologyBySource.get(sourceInstanceId)?.allowedHosts[0] ?? sourceInstanceId;
        const diagnosticKind: SourceReachabilityDiagnosticKind = res.ok
          ? 'ok'
          : res.error.code === 'unauthenticated'
            ? 'auth-401'
            : classifySourceNetworkError(res.error.message, probeHost).diagnosticKind;
        results.push(res.ok
          ? Object.freeze({
              sourceInstanceId, instanceId: primary.instanceId, pluginId: primary.plugin.manifest.pluginId,
              ok: true, status: res.value.status, diagnosticKind, versionDrift: res.value.versionDrift === true,
              ...(res.value.serverVersion ? { serverVersion: res.value.serverVersion } : {}),
              ...(res.value.targetPlatformVersion ? { targetPlatformVersion: res.value.targetPlatformVersion } : {}),
              ...(res.value.limitations ? { limitations: res.value.limitations } : {})
            })
          : Object.freeze({ sourceInstanceId, instanceId: primary.instanceId, pluginId: primary.plugin.manifest.pluginId, ok: false, diagnosticKind, error: res.error }));
      }
    } finally { release(); }
    return { ok: true as const, subject, allOk: results.every(r => r.ok === true), results: Object.freeze(results) };
  }

  async function runSyncForSubject(subject = deps.getDefaultSubject(), syncOptions?: Readonly<{ force?: boolean; reconcileBaseline?: boolean }>) {
    if (deps.isClosed()) return { ok: false as const, error: { code: 'unavailable', message: 'Host closed' } };
    const grant = deps.getActiveGrant(subject);
    if (!grant) return { ok: false as const, error: { code: 'revoked', message: `Subject ${subject} is revoked or not authorized` } };
    if (deps.bindingsByInstance.size === 0) return { ok: false as const, error: { code: 'not-installed', message: 'No bound topology instances available to sync' } };

    const active = await (async () => {
      const { controller: ac, release } = deps.createScopedAbortController();
      const attemptedSilentRefresh = new Set<string>();
      try {
        return await scheduler.runSync({
          subject, topologyBySource: deps.topologyBySource, bindingsByInstance: deps.bindingsByInstance,
          signal: ac.signal, force: syncOptions?.force === true, reconcileBaseline: syncOptions?.reconcileBaseline === true,
          isClosed: deps.isClosed,
          getCheckpoint: (subj, sid, capKey, scopeKey) => deps.foundation.getCheckpoint(subj, sid, capKey, scopeKey),
          clearCheckpoint: (subj, sid, capKey, scopeKey) => deps.foundation.clearCheckpoint(subj, sid, capKey, scopeKey),
          getActiveDemandIds: (subj) => {
            const g = deps.getActiveGrant(subj);
            if (!g) return [];
            const graphRes = deps.foundation.querySubjectGraph(subj, g.accessEpoch, g.generation);
            if (!graphRes.ok) return [];
            const seen = new Set<string>();
            const ids: string[] = [];
            const pushId = (raw: string | undefined) => {
              const trimmed = typeof raw === 'string' ? raw.trim() : '';
              if (!trimmed || seen.has(trimmed) || ids.length >= 20) return;
              seen.add(trimmed);
              ids.push(trimmed);
            };
            for (const r of graphRes.value.requirements) {
              if (r.state.completion !== 'complete' && r.state.completion !== 'cancelled') pushId(r.displayId);
            }
            for (const t of graphRes.value.tasks) {
              if (t.state.completion !== 'complete' && t.state.completion !== 'cancelled') pushId(t.displayId);
            }
            return Object.freeze(ids);
          },
          reconcileSourceBaseline: ({ subject: subj, sourceInstanceId, entityKinds, retainEntityIds }) => {
            const g = deps.getActiveGrant(subj);
            if (g) deps.foundation.reconcileSourceBaseline({ subject: subj, accessEpoch: g.accessEpoch, generation: g.generation, sourceInstanceId, entityKinds, retainEntityIds });
          },
          syncPage: async ({ subject: subj, binding, request, runId, scopeKey, signal }) => {
            const g = deps.getActiveGrant(subj);
            if (!g) return { ok: false, error: { code: 'revoked', message: `Subject ${subj} revoked` } };
            let res = await deps.foundation.syncInstancePage({ subject: subj, accessEpoch: g.accessEpoch, generation: g.generation, binding, request, runId, scopeKey, signal, reconcileBaseline: false });
            if (!res.ok && res.error.code === 'unauthenticated' && !signal.aborted && !deps.isClosed() && !attemptedSilentRefresh.has(binding.sourceInstanceId)) {
              attemptedSilentRefresh.add(binding.sourceInstanceId);
              const inst = deps.topologyBySource.get(binding.sourceInstanceId);
              if (inst && await tryTransparentSilentCookieRefresh(subj, inst, signal)) {
                const g2 = deps.getActiveGrant(subj);
                if (g2) res = await deps.foundation.syncInstancePage({ subject: subj, accessEpoch: g2.accessEpoch, generation: g2.generation, binding, request, runId: `${runId}-retry`, scopeKey, signal, reconcileBaseline: false });
              }
            }
            return res;
          }
        });
      } finally { release(); }
    })();
    if (deps.isClosed()) return { ok: false as const, error: { code: 'unavailable', message: 'Host closed' } };
    const postGrant = deps.getActiveGrant(subject);
    const rawGraph = postGrant ? deps.foundation.querySubjectGraph(subject, postGrant.accessEpoch, postGrant.generation) : undefined;
    const graph = rawGraph?.ok ? summarizeCorrelationGraph(rawGraph.value) : undefined;
    deps.notifyDataChanged(subject);
    return {
      ok: true as const, subject, allOk: active.allOk, results: active.results,
      skippedSources: active.skippedSources, sourceSyncStates: active.sourceSyncStates,
      checkpoints: Object.freeze(deps.foundation.listCheckpoints(subject)),
      ...(graph ? { summary: Object.freeze({ requirements: graph.requirements.length, standaloneTasks: graph.standaloneTasks.length, linkedTasks: graph.linkedTasks.length, codeActivities: graph.codeActivities.length, deliveryRecords: graph.deliveryRecords.length, documents: graph.documents.length, discussions: graph.discussions.length, multiHopChains: graph.multiHopChains.length, candidateAmbiguities: graph.candidateAmbiguities.length }) } : {})
    };
  }

  function updateSyncSchedule(intervalSec: number, options?: Readonly<{ explicit?: boolean }>) {
    if (options?.explicit === true) userConfiguredSchedule = true;
    if (scheduleTimer !== undefined) { clearInterval(scheduleTimer); scheduleTimer = undefined; }
    scheduler.setIntervalSec(intervalSec);
    const snap = snapshotSyncSchedule();
    if (snap.intervalSec > 0) {
      scheduleTimer = setInterval(() => {
        if (deps.isClosed() || scheduler.isInFlight()) return;
        const subj = deps.getDefaultSubject();
        if (!deps.getActiveGrant(subj) || deps.bindingsByInstance.size === 0) return;
        void runSyncForSubject(subj, { force: false }).catch(e => { void e; });
      }, snap.intervalSec * 1000);
      if (typeof scheduleTimer.unref === 'function') scheduleTimer.unref();
    }
    return snap;
  }

  function triggerQuietBackgroundSync(subject = deps.getDefaultSubject(), options?: Readonly<{ force?: boolean }>): boolean {
    if (deps.isClosed() || !deps.getActiveGrant(subject) || deps.bindingsByInstance.size === 0) return false;
    const wantForce = options?.force === true;
    if (queuedBackgroundSyncSubjects.has(subject)) {
      if (wantForce) queuedBackgroundSyncSubjects.set(subject, true);
      return true;
    }
    queuedBackgroundSyncSubjects.set(subject, wantForce);
    const timer = setTimeout(() => {
      pendingBackgroundSyncTimers.delete(timer);
      const forceNow = queuedBackgroundSyncSubjects.get(subject) === true;
      queuedBackgroundSyncSubjects.delete(subject);
      if (deps.isClosed() || !deps.getActiveGrant(subject) || deps.bindingsByInstance.size === 0) return;
      void runSyncForSubject(subject, { force: forceNow }).catch(e => { void e; });
    }, 0);
    pendingBackgroundSyncTimers.add(timer);
    if (typeof timer.unref === 'function') timer.unref();
    return true;
  }

  function ensureAutoBackgroundSync(subject = deps.getDefaultSubject(), options?: Readonly<{ runNow?: boolean; force?: boolean }>): void {
    if (deps.isClosed() || deps.bindingsByInstance.size === 0 || !deps.getActiveGrant(subject)) return;
    if (!userConfiguredSchedule && !autoSyncPolicy.disabledByEnv && scheduler.getIntervalSec() === 0 && autoSyncPolicy.intervalSec > 0) {
      updateSyncSchedule(autoSyncPolicy.intervalSec, { explicit: false });
    }
    if (options?.runNow === true && !autoSyncPolicy.disabledByEnv) {
      triggerQuietBackgroundSync(subject, { force: options?.force === true });
    }
  }

  async function renewAuthBCookieForSource(params: Readonly<{ subject: string; sourceInstanceId: string; url?: string; loginUrl?: string; headed?: boolean; ephemeral?: boolean }>) {
    const inst = deps.topologyBySource.get(params.sourceInstanceId);
    const targetUrl = params.url ?? (inst ? deriveBaseUrlFromTopology(inst) : undefined);
    if (!targetUrl) return { ok: false as const, error: { code: 'invalid-data', message: 'Missing target url for cookie renewal' } };
    const host = new URL(targetUrl).host.toLowerCase();
    const entryHost = params.loginUrl ? new URL(params.loginUrl).host.toLowerCase() : host;
    const profileDir = params.ephemeral === true ? undefined : resolveBrowserProfileDir(deps.browserProfilesRootDir, params.subject);
    const browserPath = detectLocalBrowserExecutable();

    if (params.headed === true && profileDir && hasValidSubjectProfile(params.subject) && !deps.probePortalOverride) {
      deps.clearCachedCookie(params.subject, host);
      deps.clearCachedCookie(params.subject, entryHost);
      const silentRes = await silentRefreshBrowserCookies({
        url: targetUrl, ...(params.loginUrl ? { loginUrl: params.loginUrl } : {}),
        ...(browserPath ? { executablePath: browserPath } : {}), persistentProfileDir: profileDir,
        cookieDomainFilter: new URL(params.loginUrl ?? targetUrl).hostname, timeoutMs: 8_000
      });
      const silentCookie = silentRes.capturedCookiesByHost?.[host]?.cookieHeader ?? silentRes.capturedCookieHeader;
      if (silentRes.ok && silentCookie) {
        const silentExpiresAt = silentRes.capturedCookiesByHost?.[host]?.expiresAt ?? silentRes.capturedCookieExpiresAt ?? new Date(Date.now() + DEFAULT_COOKIE_TTL_MS).toISOString();
        storeBrowserCookie(params.subject, params.sourceInstanceId, host, Object.freeze({ cookieHeader: silentCookie, expiresAt: silentExpiresAt }));
        if (await verifySessionCookieNotRejected(params.subject, params.sourceInstanceId)) {
          clearSourceSyncBackoff(params.subject, params.sourceInstanceId);
          return { ok: true as const, data: Object.freeze({ subject: params.subject, sourceInstanceId: params.sourceInstanceId, renewed: true, expiresAt: silentExpiresAt, mode: 'silent-headless-refresh', silentRefresh: true }) };
        }
      }
    }
    if (deps.probePortalOverride) {
      await deps.probePortalOverride({ url: targetUrl, ...(params.loginUrl ? { loginUrl: params.loginUrl } : {}), headed: params.headed === true, ...(profileDir ? { persistentProfileDir: profileDir } : {}) });
      const cached = deps.readCachedCookie(params.subject, host) ?? deps.readCachedCookie(params.subject, entryHost);
      if (!cached?.cookieHeader) return { ok: false as const, error: { code: 'unauthenticated', message: 'Browser login completed without capturing a session cookie' } };
      deps.foundation.setCredential(params.subject, params.sourceInstanceId, { mode: 'browser-session', cookieHeader: cached.cookieHeader, expiresAt: cached.expiresAt });
      clearSourceSyncBackoff(params.subject, params.sourceInstanceId);
      return { ok: true as const, data: Object.freeze({ subject: params.subject, sourceInstanceId: params.sourceInstanceId, renewed: true, expiresAt: cached.expiresAt, mode: params.headed === true ? 'headed-manual-sso' : 'headless' }) };
    }
    deps.clearCachedCookie(params.subject, host);
    deps.clearCachedCookie(params.subject, entryHost);
    const authRes = await launchInteractiveAuthBLogin({ url: targetUrl, ...(params.loginUrl ? { loginUrl: params.loginUrl } : {}), ...(browserPath ? { executablePath: browserPath } : {}), ...(profileDir ? { persistentProfileDir: profileDir } : {}), cookieDomainFilter: new URL(params.loginUrl ?? targetUrl).hostname, headed: params.headed === true, timeoutMs: params.headed === true ? 180_000 : 12_000 });
    let cookieHeader = authRes.capturedCookiesByHost?.[host]?.cookieHeader ?? authRes.capturedCookiesByHost?.[entryHost]?.cookieHeader ?? authRes.capturedCookieHeader;
    let expiresAt = authRes.capturedCookiesByHost?.[host]?.expiresAt ?? authRes.capturedCookieExpiresAt ?? new Date(Date.now() + DEFAULT_COOKIE_TTL_MS).toISOString();
    if (!cookieHeader && params.loginUrl && params.headed !== true) {
      const formCookie = await trySameOriginFormSsoFallback(params.loginUrl, host);
      if (formCookie) { cookieHeader = formCookie.cookieHeader; expiresAt = formCookie.expiresAt; }
    }
    if (!cookieHeader) return { ok: false as const, error: { code: 'unauthenticated', message: authRes.error ?? 'Browser login completed without capturing a session cookie' } };
    const stored = Object.freeze({ cookieHeader, expiresAt });
    deps.onCookieCaptured(params.subject, entryHost, stored);
    storeBrowserCookie(params.subject, params.sourceInstanceId, host, stored);
    clearSourceSyncBackoff(params.subject, params.sourceInstanceId);
    return { ok: true as const, data: Object.freeze({ subject: params.subject, sourceInstanceId: params.sourceInstanceId, renewed: true, expiresAt, mode: params.headed === true ? 'headed-manual-sso' : 'headless' }) };
  }

  async function verifyAndPersistTokenCandidate(
    subject: string,
    inst: SourceTopologyInstance,
    candidateSecret: string,
    preserveExistingOnFailure: boolean
  ): Promise<Readonly<{ ok: true } | { ok: false; reason: string }>> {
    if (deps.isClosed()) {
      return { ok: false, reason: '工作区已关闭，未持久化候选凭据' };
    }
    const grant = deps.getActiveGrant(subject);
    const primary = deps.bindingsByInstance.get(inst.sourceInstanceId)?.[0];
    if (!grant || !primary) {
      return { ok: false, reason: '当前主体未授权或数据源未就绪，未持久化候选凭据' };
    }

    let previousCred: StoredPersonalCredential | undefined;
    if (preserveExistingOnFailure) {
      const prevRes = deps.foundation.broker.resolve(subject, inst.sourceInstanceId, 'token');
      if (prevRes.ok && prevRes.value.mode !== 'public') {
        const handleId = prevRes.value.handleId;
        try {
          previousCred = deps.foundation.broker.consumeForTrustedTransport(handleId);
        } finally {
          deps.foundation.broker.releaseHandle(handleId);
        }
      }
    }

    const restoreOrClear = () => {
      try {
        if (previousCred) {
          deps.foundation.setCredential(subject, inst.sourceInstanceId, previousCred);
        } else {
          deps.foundation.clearCredential(subject, inst.sourceInstanceId);
        }
        clearSourceSyncBackoff(subject, inst.sourceInstanceId);
      } catch (e) {
        void e;
      }
    };

    const { controller: ac, release } = deps.createScopedAbortController();
    const timer = setTimeout(() => {
      try { ac.abort(); } catch (e) { void e; }
    }, 4_000);

    try {
      deps.foundation.setCredential(subject, inst.sourceInstanceId, { mode: 'token', secret: candidateSecret });
      const checkRes = await deps.foundation.checkInstanceConnection({
        subject,
        accessEpoch: grant.accessEpoch,
        generation: grant.generation,
        binding: primary,
        runId: `local-auth-verify-${++checkOpCounter}-${inst.sourceInstanceId}`,
        scopeKey: inst.sourceInstanceId,
        signal: ac.signal
      });
      if (!checkRes.ok || deps.isClosed() || !deps.getActiveGrant(subject)) {
        restoreOrClear();
        const code = !checkRes.ok ? checkRes.error.code : 'unavailable';
        const reason =
          code === 'unauthenticated' || code === 'forbidden'
            ? '检测到本机候选凭据但目标平台拒绝授权，已保留待登录状态'
            : '检测到本机候选凭据但目标平台当前不可达或校验失败，已保留待登录状态';
        return { ok: false, reason };
      }
      clearSourceSyncBackoff(subject, inst.sourceInstanceId);
      deps.resolvePendingCredentialPrompt(undefined, inst.sourceInstanceId, { ok: true });
      return { ok: true };
    } catch (e) {
      void e;
      restoreOrClear();
      return { ok: false, reason: '检测到本机候选凭据但连接校验异常，已保留待登录状态' };
    } finally {
      clearTimeout(timer);
      release();
    }
  }

  async function detectLocalAuthForSubject(
    subject: string,
    options?: Readonly<{ apply?: boolean; overwrite?: boolean; sourceInstanceIds?: readonly string[] }>
  ) {
    const applyCreds = options?.apply !== false;
    const overwrite = options?.overwrite === true;
    const filterIds = options?.sourceInstanceIds?.length ? new Set(options.sourceInstanceIds) : undefined;
    const creds = deps.foundation.listCredentialStatus(subject);
    const expiredSet = new Set(scheduler.getExpiredAuthSources());

    const eligibleInstances: SourceTopologyInstance[] = [];
    for (const inst of deps.topologyBySource.values()) {
      if (inst.authMode !== 'token' || (filterIds && !filterIds.has(inst.sourceInstanceId))) continue;
      if (Boolean(creds[inst.sourceInstanceId]?.valid) && !expiredSet.has(inst.sourceInstanceId) && !overwrite) continue;
      eligibleInstances.push(inst);
    }

    const perInstanceOutcomes = await Promise.all(
      eligibleInstances.map(async (inst): Promise<LocalAuthDetectionItem> => {
        const det = await detectSingleTokenSourceCredential(inst);
        if (!det.matched) {
          return Object.freeze({
            sourceInstanceId: inst.sourceInstanceId,
            label: inst.label,
            matched: false,
            reason: det.reason
          });
        }
        if (!applyCreds) {
          return Object.freeze({
            sourceInstanceId: inst.sourceInstanceId,
            label: inst.label,
            matched: true,
            channel: det.channel,
            reason: det.reason
          });
        }
        const hadValidNonExpired =
          Boolean(creds[inst.sourceInstanceId]?.valid) && !expiredSet.has(inst.sourceInstanceId);
        const verified = await verifyAndPersistTokenCandidate(subject, inst, det.secret, hadValidNonExpired);
        if (!verified.ok) {
          return Object.freeze({
            sourceInstanceId: inst.sourceInstanceId,
            label: inst.label,
            matched: false,
            reason: verified.reason
          });
        }
        return Object.freeze({
          sourceInstanceId: inst.sourceInstanceId,
          label: inst.label,
          matched: true,
          channel: det.channel,
          reason: det.reason
        });
      })
    );

    const matchedCount = perInstanceOutcomes.filter(item => item.matched).length;
    if (applyCreds && matchedCount > 0) {
      ensureAutoBackgroundSync(subject, { runNow: true, force: true });
      deps.notifyDataChanged(subject);
    }
    return Object.freeze({ ok: true as const, matchedCount, results: Object.freeze(perInstanceOutcomes) });
  }

  async function runChainedAuthBSession(params: Readonly<{ subject: string; sources: readonly SourceTopologyInstance[]; headed: boolean; timeoutMs: number; persistentProfileDir: string }>) {
    const targets: Array<{ inst: SourceTopologyInstance; baseUrl: string; entryUrl: string; host: string }> = [];
    for (const inst of params.sources) {
      const baseUrl = deriveBaseUrlFromTopology(inst);
      if (!baseUrl) continue;
      const login = asNonEmptyString(inst.scopeConfig?.loginUrl);
      const entryUrl = login && /^https?:\/\//i.test(login) ? login : baseUrl;
      targets.push({ inst, baseUrl, entryUrl, host: new URL(baseUrl).host.toLowerCase() });
    }
    const bySourceId = new Map<string, AuthBCapturedHostCookies>();
    if (targets.length === 0) return { ok: false as const, bySourceId };
    const primary = targets[0]!;
    const additionalUrls: string[] = [];
    const pushUrl = (u: string) => { if (u !== primary.entryUrl && !additionalUrls.includes(u)) additionalUrls.push(u); };
    if (primary.baseUrl !== primary.entryUrl) pushUrl(primary.baseUrl);
    for (let i = 1; i < targets.length; i += 1) {
      pushUrl(targets[i]!.entryUrl);
      if (targets[i]!.baseUrl !== targets[i]!.entryUrl) pushUrl(targets[i]!.baseUrl);
    }
    const browserPath = detectLocalBrowserExecutable();
    const res = await launchInteractiveAuthBLogin({
      url: primary.entryUrl, ...(additionalUrls.length > 0 ? { additionalUrls } : {}),
      ...(browserPath ? { executablePath: browserPath } : {}), persistentProfileDir: params.persistentProfileDir,
      cookieDomainFilter: new URL(primary.entryUrl).hostname, headed: params.headed, timeoutMs: params.timeoutMs
    });
    if (!res.ok) return { ok: false as const, error: res.error, bySourceId };
    const defaultExpiresAt = new Date(Date.now() + DEFAULT_COOKIE_TTL_MS).toISOString();
    for (const item of targets) {
      const entryHost = new URL(item.entryUrl).host.toLowerCase();
      const fromMap = res.capturedCookiesByHost?.[item.host] ?? res.capturedCookiesByHost?.[entryHost];
      const hdr = fromMap?.cookieHeader?.trim() ? fromMap.cookieHeader : (item === primary ? res.capturedCookieHeader : undefined);
      const exp = fromMap?.expiresAt || res.capturedCookieExpiresAt || defaultExpiresAt;
      if (hdr && hdr.trim().length > 0) {
        const cookieObj = Object.freeze({ cookieHeader: hdr, expiresAt: exp });
        bySourceId.set(item.inst.sourceInstanceId, cookieObj);
        deps.onCookieCaptured(params.subject, item.host, cookieObj);
      }
    }
    return { ok: true as const, bySourceId };
  }

  async function connectBatchForSubject(subject: string, options?: Readonly<{
    headed?: boolean; allowHeadlessProbe?: boolean; allowUnreachableOverride?: boolean;
    sourceInstanceIds?: readonly string[]; sourceIds?: readonly string[];
  }>) {
    const rawFilter = options?.sourceIds?.length ? options.sourceIds : options?.sourceInstanceIds;
    const filterIds = rawFilter?.length ? new Set(rawFilter) : undefined;
    const allowUnreachable = options?.allowUnreachableOverride === true;
    const reachability = await deps.checkTopologyReachability({ force: true });
    const creds = deps.foundation.listCredentialStatus(subject);
    const expiredSet = new Set(scheduler.getExpiredAuthSources());
    const resultsById = new Map<string, BatchConnectResultItem>();
    const orderedInstances: SourceTopologyInstance[] = [];
    const pendingBrowserSources: SourceTopologyInstance[] = [];
    let connectedCount = 0, unreachableCount = 0, pendingTokenCount = 0;

    const pendingTokenInstances: SourceTopologyInstance[] = [];

    for (const inst of deps.topologyBySource.values()) {
      if (filterIds && !filterIds.has(inst.sourceInstanceId)) continue;
      orderedInstances.push(inst);
      const reach = reachability[inst.sourceInstanceId];
      if ((!reach || !reach.reachable) && !allowUnreachable) {
        unreachableCount += 1;
        resultsById.set(inst.sourceInstanceId, Object.freeze({ sourceInstanceId: inst.sourceInstanceId, label: inst.label, status: 'unreachable', reason: reach?.reason ?? `服务未启动或不可达 (${inst.allowedHosts[0] ?? 'unknown'})` }));
        continue;
      }
      if (inst.authMode === 'public') {
        resultsById.set(inst.sourceInstanceId, Object.freeze({ sourceInstanceId: inst.sourceInstanceId, label: inst.label, status: 'already-connected', channel: 'public' }));
        continue;
      }
      if (Boolean(creds[inst.sourceInstanceId]?.valid) && !expiredSet.has(inst.sourceInstanceId)) {
        resultsById.set(inst.sourceInstanceId, Object.freeze({ sourceInstanceId: inst.sourceInstanceId, label: inst.label, status: 'already-connected', channel: creds[inst.sourceInstanceId]?.mode }));
        continue;
      }
      if (inst.authMode === 'token') {
        pendingTokenInstances.push(inst);
      } else if (inst.authMode === 'browser-session') {
        pendingBrowserSources.push(inst);
      }
    }

    if (pendingTokenInstances.length > 0) {
      await Promise.all(
        pendingTokenInstances.map(async (inst) => {
          const det = await detectSingleTokenSourceCredential(inst);
          if (det.matched) {
            const verified = await verifyAndPersistTokenCandidate(subject, inst, det.secret, false);
            if (verified.ok) {
              connectedCount += 1;
              resultsById.set(
                inst.sourceInstanceId,
                Object.freeze({
                  sourceInstanceId: inst.sourceInstanceId,
                  label: inst.label,
                  status: 'connected',
                  channel: det.channel,
                  reason: det.reason
                })
              );
              return;
            }
          }
          pendingTokenCount += 1;
          resultsById.set(
            inst.sourceInstanceId,
            Object.freeze({
              sourceInstanceId: inst.sourceInstanceId,
              label: inst.label,
              status: 'needs-token',
              reason: det.matched
                ? '检测到本机候选凭据但连接校验未通过，请粘贴有效个人 Token'
                : '未在本机检测到已有凭据，请粘贴个人 Token'
            })
          );
        })
      );
    }

    if (pendingBrowserSources.length > 0) {
      const profileDir = resolveBrowserProfileDir(deps.browserProfilesRootDir, subject);
      let remaining = [...pendingBrowserSources];
      if (hasValidSubjectProfile(subject) && !deps.probePortalOverride) {
        const silentOutcome = await runChainedAuthBSession({ subject, sources: remaining, headed: false, timeoutMs: 8_000, persistentProfileDir: profileDir });
        const stillPending: SourceTopologyInstance[] = [];
        for (const bInst of remaining) {
          const cookie = silentOutcome.bySourceId.get(bInst.sourceInstanceId);
          if (cookie) {
            deps.foundation.setCredential(subject, bInst.sourceInstanceId, { mode: 'browser-session', cookieHeader: cookie.cookieHeader, expiresAt: cookie.expiresAt });
            if (await verifySessionCookieNotRejected(subject, bInst.sourceInstanceId)) {
              markSourceConnected(subject, bInst.sourceInstanceId);
              connectedCount += 1;
              resultsById.set(bInst.sourceInstanceId, Object.freeze({ sourceInstanceId: bInst.sourceInstanceId, label: bInst.label, status: 'connected', channel: 'silent-headless-refresh', reason: '已通过持久化浏览器会话静默续期' }));
              continue;
            }
            deps.foundation.clearCredential(subject, bInst.sourceInstanceId);
          }
          stillPending.push(bInst);
        }
        remaining = stillPending;
      }
      if (remaining.length > 0) {
        if (options?.headed !== false || options?.allowHeadlessProbe === true) {
          const useHeaded = !(options?.allowHeadlessProbe === true && options?.headed !== true);
          const chainedOutcome = await runChainedAuthBSession({ subject, sources: remaining, headed: useHeaded, timeoutMs: useHeaded ? 180_000 : 20_000, persistentProfileDir: profileDir });
          for (const bInst of remaining) {
            const cookie = chainedOutcome.bySourceId.get(bInst.sourceInstanceId);
            if (cookie) {
              deps.foundation.setCredential(subject, bInst.sourceInstanceId, { mode: 'browser-session', cookieHeader: cookie.cookieHeader, expiresAt: cookie.expiresAt });
              markSourceConnected(subject, bInst.sourceInstanceId);
              connectedCount += 1;
              resultsById.set(bInst.sourceInstanceId, Object.freeze({ sourceInstanceId: bInst.sourceInstanceId, label: bInst.label, status: 'connected', channel: useHeaded ? 'browser-sso-chain' : 'headless-sso-chain', reason: remaining.length > 1 ? '已通过单次浏览器会话串联完成登录' : '已通过浏览器会话完成登录' }));
            } else {
              resultsById.set(bInst.sourceInstanceId, Object.freeze({ sourceInstanceId: bInst.sourceInstanceId, label: bInst.label, status: 'needs-browser', reason: chainedOutcome.ok ? '未捕获到有效浏览器会话 Cookie' : '浏览器登录未完成' }));
            }
          }
        } else {
          for (const bInst of remaining) resultsById.set(bInst.sourceInstanceId, Object.freeze({ sourceInstanceId: bInst.sourceInstanceId, label: bInst.label, status: 'needs-browser', reason: '需要拉起浏览器完成 SSO 登录' }));
        }
      }
    }

    if (connectedCount > 0) {
      ensureAutoBackgroundSync(subject, { runNow: true, force: true });
      deps.notifyDataChanged(subject);
    }
    const orderedResults = orderedInstances.map(inst => resultsById.get(inst.sourceInstanceId)).filter((x): x is BatchConnectResultItem => Boolean(x));
    return Object.freeze({ ok: true, connectedCount, unreachableCount, pendingTokenCount, results: Object.freeze(orderedResults) });
  }

  function resetSubjectSyncBackoffs(subject = deps.getDefaultSubject()): readonly string[] {
    const resetIds: string[] = [];
    for (const sourceInstanceId of deps.topologyBySource.keys()) {
      scheduler.clearSourceBackoff(subject, sourceInstanceId);
      resetIds.push(sourceInstanceId);
    }
    return Object.freeze(resetIds);
  }

  function stopSubjectBackgroundSync(subject = deps.getDefaultSubject()): void {
    queuedBackgroundSyncSubjects.delete(subject);
    if (subject === deps.getDefaultSubject()) {
      if (scheduleTimer !== undefined) {
        clearInterval(scheduleTimer);
        scheduleTimer = undefined;
      }
      userConfiguredSchedule = false;
      scheduler.setIntervalSec(0);
    }
    scheduler.clearSubjectState(subject);
  }

  async function recoverNetworkForSubject(
    subject = deps.getDefaultSubject(),
    options?: Readonly<{ priorReachability?: Readonly<Record<string, SourceReachabilityEntry>> }>
  ) {
    const priorStates = buildSourceSyncStatesPayload(subject);
    const grant = deps.getActiveGrant(subject);
    const priorHealthRes = grant
      ? deps.foundation.listSourceHealth(subject, grant.accessEpoch, grant.generation)
      : undefined;
    const priorStaleSet = new Set(
      (priorHealthRes?.ok ? priorHealthRes.value : [])
        .filter(h => h.status === 'stale')
        .map(h => h.sourceInstanceId)
    );
    const priorReach = options?.priorReachability ?? {};

    resetSubjectSyncBackoffs(subject);
    const reachability = await deps.checkTopologyReachability({ force: true });

    const recoveredSourceIds: string[] = [];
    for (const sourceInstanceId of deps.topologyBySource.keys()) {
      const nowReachable = reachability[sourceInstanceId]?.reachable === true;
      if (!nowReachable) continue;
      const priorState = priorStates[sourceInstanceId];
      const wasUnreachableOrFailing =
        priorReach[sourceInstanceId]?.reachable === false ||
        (priorState?.consecutiveFailures ?? 0) > 0 ||
        Boolean(priorState?.inBackoff) ||
        (priorReach[sourceInstanceId] === undefined && priorStaleSet.has(sourceInstanceId));
      if (wasUnreachableOrFailing) {
        recoveredSourceIds.push(sourceInstanceId);
      }
    }

    if (recoveredSourceIds.length > 0 && !deps.isClosed() && deps.getActiveGrant(subject)) {
      ensureAutoBackgroundSync(subject, { runNow: false });
      triggerQuietBackgroundSync(subject, { force: true });
      deps.notifyDataChanged(subject);
    }

    return Object.freeze({
      ok: true as const,
      reachability,
      recoveredSourceIds: Object.freeze(recoveredSourceIds)
    });
  }

  function dispose(): void {
    if (scheduleTimer !== undefined) { clearInterval(scheduleTimer); scheduleTimer = undefined; }
    for (const timer of pendingBackgroundSyncTimers) clearTimeout(timer);
    pendingBackgroundSyncTimers.clear();
    queuedBackgroundSyncSubjects.clear();
  }

  return Object.freeze({
    scheduler, snapshotSyncSchedule, buildSourceSyncStatesPayload, clearSourceSyncBackoff,
    clearSubjectSourceSyncState, resetSubjectSyncBackoffs, stopSubjectBackgroundSync, recoverNetworkForSubject,
    updateSyncSchedule, triggerQuietBackgroundSync, ensureAutoBackgroundSync,
    runCheckForSubject, runSyncForSubject, renewAuthBCookieForSource, detectLocalAuthForSubject,
    connectBatchForSubject, dispose
  });
}
