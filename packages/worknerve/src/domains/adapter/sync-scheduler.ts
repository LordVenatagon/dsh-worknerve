// Pure, unit-testable Enterprise Adapter Sync Scheduler Domain Service.
// Owns per-source independent cadence (30m calendar vs 120s code/CI/portal),
// bounded exponential backoff (up to 15m), dynamic calendar date windows
// (today - 30d .. today + 180d), cursor-invalid automatic baseline fallback,
// and multi-page cursor/incremental loop orchestration via an injected
// `syncPage` callback — zero Node builtins, zero timers, zero SQLite coupling.

import type {
  AdapterCapabilityKey,
  AdapterResult,
  MappingOutput,
  NormalizedEntityKind,
  ReadMode,
  ReadRequest,
  SourceTopologyInstance
} from '@worknerve/contracts/adapter-sdk';
import type { BoundSourceInstance } from './plugin-registry.ts';
import {
  buildSyncQueryForInstance,
  computeDynamicCalendarWindow,
  expandSyncUnits,
  type SyncQueryOptions,
  type SyncUnitSpec
} from './plugins/json-portal.ts';

export {
  buildSyncQueryForInstance,
  computeDynamicCalendarWindow,
  expandSyncUnits,
  type SyncQueryOptions,
  type SyncUnitSpec
};

export const DEFAULT_STANDARD_CADENCE_MS = 120_000;
export const DEFAULT_CALENDAR_CADENCE_MS = 30 * 60 * 1000;
export const MAX_SYNC_BACKOFF_MS = 15 * 60 * 1000;
export const DEFAULT_MAX_PAGES_PER_UNIT = 25;

export type SourceSyncStateSnapshot = Readonly<{
  sourceInstanceId: string;
  cadenceMs: number;
  lastSuccessAt: string | null;
  consecutiveFailures: number;
  nextAllowedAt: string | null;
  nextAllowedAtMs: number;
  lastErrorCode: string | null;
  inBackoff: boolean;
}>;

export type SkippedSourceRecord = Readonly<{
  sourceInstanceId: string;
  reason: 'cadence' | 'backoff';
  cadenceMs: number;
  consecutiveFailures: number;
  nextAllowedAt: string;
  lastErrorCode?: string;
}>;

export type SyncedEntityCounts = Readonly<{
  requirements: number;
  tasks: number;
  codeActivities: number;
  deliveryRecords: number;
  calendars: number;
  documents: number;
  discussions: number;
}>;

export type SyncUnitRunResult =
  | Readonly<{
      sourceInstanceId: string;
      scopeKey: string;
      capability: AdapterCapabilityKey;
      mode: ReadMode;
      pagesRead: number;
      cursorFallback?: true;
      ok: true;
      coverage: 'complete' | 'partial' | 'unknown';
      candidateCheckpoint?: string;
      counts: SyncedEntityCounts;
    }>
  | Readonly<{
      sourceInstanceId: string;
      scopeKey: string;
      capability: AdapterCapabilityKey;
      mode: ReadMode;
      pagesRead: number;
      cursorFallback?: true;
      ok: false;
      error: Readonly<{ code: string; message?: string; retryAfterMs?: number }>;
    }>;

export type SyncPageCallbackInput = Readonly<{
  subject: string;
  binding: BoundSourceInstance;
  request: ReadRequest;
  runId: string;
  scopeKey: string;
  signal: AbortSignal;
}>;

export type SyncPageCallbackOutput = Readonly<{
  mapped: MappingOutput;
  coverage: 'complete' | 'partial' | 'unknown';
  nextPageToken?: string;
  candidateCheckpoint?: string;
}>;

export type ReconcileBaselineCallbackInput = Readonly<{
  subject: string;
  sourceInstanceId: string;
  entityKinds: readonly NormalizedEntityKind[];
  retainEntityIds: readonly string[];
}>;

export type SyncSchedulerOptions = Readonly<{
  clock?: () => number;
  nowIso?: () => string;
  defaultIntervalSec?: number;
  maxPagesPerUnit?: number;
  maxBackoffMs?: number;
}>;

export type RunScheduledSyncInput = Readonly<{
  subject: string;
  topologyBySource: ReadonlyMap<string, SourceTopologyInstance>;
  bindingsByInstance: ReadonlyMap<string, readonly BoundSourceInstance[]>;
  signal: AbortSignal;
  force?: boolean;
  reconcileBaseline?: boolean;
  isClosed?: () => boolean;
  syncPage: (input: SyncPageCallbackInput) => Promise<AdapterResult<SyncPageCallbackOutput>>;
  getCheckpoint?: (
    subject: string,
    sourceInstanceId: string,
    capabilityKey: AdapterCapabilityKey,
    scopeKey: string
  ) => Readonly<{ cursor: string }> | undefined;
  clearCheckpoint?: (
    subject: string,
    sourceInstanceId: string,
    capabilityKey: AdapterCapabilityKey,
    scopeKey: string
  ) => void;
  reconcileSourceBaseline?: (input: ReconcileBaselineCallbackInput) => void;
  getActiveDemandIds?: (subject: string) => readonly string[];
}>;

export type RunScheduledSyncResult = Readonly<{
  subject: string;
  allOk: boolean;
  results: readonly SyncUnitRunResult[];
  skippedSources: readonly SkippedSourceRecord[];
  sourceSyncStates: Readonly<Record<string, SourceSyncStateSnapshot>>;
  expiredAuthSources: readonly string[];
  runCount: number;
  lastSyncAt: string;
}>;

type MutableSourceSyncState = {
  sourceInstanceId: string;
  cadenceMs: number;
  lastSuccessAt?: string;
  consecutiveFailures: number;
  nextAllowedAt?: string;
  nextAllowedAtMs: number;
  lastErrorCode?: string;
};

export function isCalendarSource(
  inst: SourceTopologyInstance | undefined,
  bindings: readonly BoundSourceInstance[]
): boolean {
  if (bindings.length > 0) {
    return bindings.every(
      b => b.capability.key === 'calendar.read' || b.capability.key === 'calendar.subscribe'
    );
  }
  return inst?.pluginId === 'public.ical';
}

export function computeSourceCadenceMs(
  inst: SourceTopologyInstance | undefined,
  bindings: readonly BoundSourceInstance[],
  configuredIntervalSec = 0
): number {
  const rawCustomSec = inst?.scopeConfig?.cadenceSec ?? inst?.scopeConfig?.syncIntervalSec;
  if (typeof rawCustomSec === 'number' && Number.isFinite(rawCustomSec) && rawCustomSec > 0) {
    return Math.max(1000, Math.min(86_400_000, Math.floor(rawCustomSec * 1000)));
  }
  if (isCalendarSource(inst, bindings)) {
    return DEFAULT_CALENDAR_CADENCE_MS;
  }
  if (configuredIntervalSec > 0 && Number.isFinite(configuredIntervalSec)) {
    return Math.max(1000, Math.min(86_400_000, Math.floor(configuredIntervalSec * 1000)));
  }
  return DEFAULT_STANDARD_CADENCE_MS;
}

export function computeExponentialBackoffMs(
  cadenceMs: number,
  consecutiveFailures: number,
  retryAfterMs = 0,
  maxBackoffMs = MAX_SYNC_BACKOFF_MS
): number {
  const exp = Math.max(0, Math.min(consecutiveFailures - 1, 10));
  const rawBackoff = cadenceMs * Math.pow(2, exp);
  const safeRetry = Number.isFinite(retryAfterMs) && retryAfterMs > 0 ? retryAfterMs : 0;
  return Math.min(maxBackoffMs, Math.max(rawBackoff, safeRetry));
}

export function entityKindsForSyncCapability(
  capKey: AdapterCapabilityKey,
  pluginId?: string
): readonly NormalizedEntityKind[] {
  if (capKey === 'requirements.read') {
    return pluginId === 'public.confluence'
      ? Object.freeze(['work.document'])
      : Object.freeze(['work.requirement']);
  }
  if (capKey === 'tasks.read') {
    return pluginId === 'public.mattermost'
      ? Object.freeze(['work.discussion'])
      : Object.freeze(['work.task', 'work.defect', 'work.incident', 'work.change']);
  }
  if (capKey === 'code.read') {
    return Object.freeze(['code.branch', 'code.commit', 'code.merge-request']);
  }
  if (capKey === 'deployments.read') {
    return Object.freeze(['delivery.build', 'delivery.deployment']);
  }
  if (capKey === 'calendar.read' || capKey === 'calendar.subscribe') {
    return Object.freeze(['calendar.window']);
  }
  return Object.freeze([]);
}

export type SyncSchedulerService = ReturnType<typeof createSyncScheduler>;

export function createSyncScheduler(options: SyncSchedulerOptions = {}) {
  const nowIso = options.nowIso ?? (() => new Date().toISOString());
  const clock = options.clock ?? (() => {
    const ms = Date.parse(nowIso());
    return Number.isFinite(ms) ? ms : Date.now();
  });
  const maxPagesPerUnit = Math.max(1, Math.floor(options.maxPagesPerUnit ?? DEFAULT_MAX_PAGES_PER_UNIT));
  const maxBackoffMs = Math.max(1000, Math.floor(options.maxBackoffMs ?? MAX_SYNC_BACKOFF_MS));

  let configuredIntervalSec =
    typeof options.defaultIntervalSec === 'number' &&
    Number.isFinite(options.defaultIntervalSec) &&
    options.defaultIntervalSec > 0
      ? Math.floor(options.defaultIntervalSec)
      : 0;
  let inFlight = false;
  let runCount = 0;
  let opCounter = 0;
  let lastSyncAt: string | undefined;
  let lastSyncOk: boolean | undefined;
  let expiredAuthSources: string[] = [];
  let syncQueue: Promise<unknown> = Promise.resolve();

  const sourceStateByKey = new Map<string, MutableSourceSyncState>();

  function stateKey(subject: string, sourceInstanceId: string): string {
    return `${subject}::${sourceInstanceId}`;
  }

  function runSerialized<T>(task: () => Promise<T>): Promise<T> {
    const next = syncQueue.then(task, task);
    syncQueue = next.then(() => undefined, () => undefined);
    return next;
  }

  function clearSourceBackoff(subject: string, sourceInstanceId: string): void {
    const existing = sourceStateByKey.get(stateKey(subject, sourceInstanceId));
    if (existing) {
      existing.consecutiveFailures = 0;
      existing.lastErrorCode = undefined;
      existing.nextAllowedAt = undefined;
      existing.nextAllowedAtMs = 0;
    }
    expiredAuthSources = expiredAuthSources.filter(id => id !== sourceInstanceId);
  }

  function clearSubjectState(subject: string): void {
    const prefix = `${subject}::`;
    for (const key of [...sourceStateByKey.keys()]) {
      if (key.startsWith(prefix)) {
        sourceStateByKey.delete(key);
      }
    }
  }

  function getSourceStates(
    subject: string,
    topologyBySource: ReadonlyMap<string, SourceTopologyInstance>,
    bindingsByInstance?: ReadonlyMap<string, readonly BoundSourceInstance[]>
  ): Readonly<Record<string, SourceSyncStateSnapshot>> {
    const nowMs = clock();
    const out: Record<string, SourceSyncStateSnapshot> = {};
    for (const [sourceInstanceId, inst] of topologyBySource.entries()) {
      const bindings = bindingsByInstance?.get(sourceInstanceId) ?? [];
      const cadenceMs = computeSourceCadenceMs(inst, bindings, configuredIntervalSec);
      const st = sourceStateByKey.get(stateKey(subject, sourceInstanceId));
      const nextAllowedAtMs = st?.nextAllowedAtMs ?? 0;
      const consecutiveFailures = st?.consecutiveFailures ?? 0;
      out[sourceInstanceId] = Object.freeze({
        sourceInstanceId,
        cadenceMs,
        lastSuccessAt: st?.lastSuccessAt ?? null,
        consecutiveFailures,
        nextAllowedAt: st?.nextAllowedAt ?? null,
        nextAllowedAtMs,
        lastErrorCode: st?.lastErrorCode ?? null,
        inBackoff: consecutiveFailures > 0 && nextAllowedAtMs > nowMs
      });
    }
    return Object.freeze(out);
  }

  async function runSync(input: RunScheduledSyncInput): Promise<RunScheduledSyncResult> {
    return runSerialized(async () => {
      const force = input.force === true;
      const reconcileBaseline = input.reconcileBaseline === true;
      const isClosed = input.isClosed ?? (() => false);

      const results: SyncUnitRunResult[] = [];
      const skippedSources: SkippedSourceRecord[] = [];
      const executedSources = new Set<string>();
      const unauthSourcesThisRun = new Set<string>();
      const inBatchActiveDemandIds: string[] = [];
      const inBatchSeenDemandIds = new Set<string>();

      const recordActiveDemandId = (displayId: string | undefined, completion: string | undefined) => {
        if (completion === 'complete' || completion === 'cancelled') return;
        const trimmed = typeof displayId === 'string' ? displayId.trim() : '';
        if (!trimmed || inBatchSeenDemandIds.has(trimmed) || inBatchActiveDemandIds.length >= 20) return;
        inBatchSeenDemandIds.add(trimmed);
        inBatchActiveDemandIds.push(trimmed);
      };

      const isDemandDrivenGitLab = (inst: SourceTopologyInstance | undefined): boolean => {
        if (!inst || inst.pluginId !== 'public.gitlab') return false;
        const cfg = inst.scopeConfig ?? {};
        if (typeof cfg.project === 'string' && cfg.project.trim().length > 0) return false;
        if (Array.isArray(cfg.projects) && cfg.projects.some(p => typeof p === 'string' && p.trim().length > 0)) {
          return false;
        }
        if (typeof cfg.resource === 'string' && cfg.resource.trim().length > 0) return false;
        const ops = Array.isArray(inst.allowedOperations) && inst.allowedOperations.length > 0
          ? new Set(inst.allowedOperations)
          : undefined;
        return !ops || ops.has('gitlab.merge_requests.mine') || ops.has('gitlab.merge_requests.search');
      };

      const resolveActiveDemandIds = (): readonly string[] => {
        const merged: string[] = [];
        const seen = new Set<string>();
        const push = (raw: string | undefined) => {
          const trimmed = typeof raw === 'string' ? raw.trim() : '';
          if (!trimmed || seen.has(trimmed) || merged.length >= 20) return;
          seen.add(trimmed);
          merged.push(trimmed);
        };
        for (const id of inBatchActiveDemandIds) push(id);
        for (const id of input.getActiveDemandIds?.(input.subject) ?? []) push(id);
        return Object.freeze(merged);
      };

      type UnitPagesOutcome =
        | Readonly<{
            ok: true;
            mode: ReadMode;
            pagesRead: number;
            coverage: 'complete' | 'partial' | 'unknown';
            candidateCheckpoint?: string;
            counts: SyncedEntityCounts;
            observedEntityIds: readonly string[];
            observedEntityKinds: readonly NormalizedEntityKind[];
          }>
        | Readonly<{
            ok: false;
            mode: ReadMode;
            pagesRead: number;
            error: Readonly<{ code: string; message?: string; retryAfterMs?: number }>;
          }>;

      async function syncUnitAllPages(
        binding: BoundSourceInstance,
        capKey: AdapterCapabilityKey,
        unit: SyncUnitSpec,
        mode: ReadMode,
        initialCheckpoint: string | undefined
      ): Promise<UnitPagesOutcome> {
        let pageToken: string | undefined;
        let pagesRead = 0;
        const seenTokens = new Set<string>();
        let totalRequirements = 0;
        let totalTasks = 0;
        let totalCodeActivities = 0;
        let totalDeliveryRecords = 0;
        let totalCalendars = 0;
        let totalDocuments = 0;
        let totalDiscussions = 0;
        let lastCoverage: 'complete' | 'partial' | 'unknown' = 'unknown';
        let lastCandidateCheckpoint: string | undefined;
        const entityIds: string[] = [];
        const entityKinds = new Set<NormalizedEntityKind>(
          entityKindsForSyncCapability(capKey, binding.plugin.manifest.pluginId)
        );

        while (!isClosed() && !input.signal.aborted && pagesRead < maxPagesPerUnit) {
          pagesRead += 1;
          const runId = `sync-${++opCounter}-${unit.scopeKey}-${capKey}-p${pagesRead}`;
          const res = await input.syncPage({
            subject: input.subject,
            binding,
            request: {
              capabilityKey: capKey,
              mode,
              query: unit.query,
              ...(initialCheckpoint !== undefined ? { checkpoint: initialCheckpoint } : {}),
              ...(pageToken !== undefined ? { pageToken } : {})
            },
            runId,
            scopeKey: unit.scopeKey,
            signal: input.signal
          });
          if (!res.ok) {
            return {
              ok: false,
              mode,
              pagesRead,
              error: res.error
            };
          }
          const mapped = res.value.mapped;
          totalRequirements += mapped.requirements?.length ?? 0;
          totalTasks += mapped.tasks?.length ?? 0;
          totalCodeActivities += mapped.codeActivities?.length ?? 0;
          totalDeliveryRecords += mapped.deliveryRecords?.length ?? 0;
          totalCalendars += mapped.calendars?.length ?? 0;
          totalDocuments += mapped.documents?.length ?? 0;
          totalDiscussions += mapped.discussions?.length ?? 0;

          for (const r of mapped.requirements ?? []) {
            entityIds.push(r.id);
            entityKinds.add(r.kind);
            recordActiveDemandId(r.displayId, r.state?.completion);
          }
          for (const t of mapped.tasks ?? []) {
            entityIds.push(t.id);
            entityKinds.add(t.kind);
            recordActiveDemandId(t.displayId, t.state?.completion);
          }
          for (const c of mapped.codeActivities ?? []) {
            entityIds.push(c.id);
            entityKinds.add(c.kind);
          }
          for (const d of mapped.deliveryRecords ?? []) {
            entityIds.push(d.id);
            entityKinds.add(d.kind);
          }
          for (const cal of mapped.calendars ?? []) {
            entityIds.push(cal.id);
            entityKinds.add(cal.kind);
          }
          for (const doc of mapped.documents ?? []) {
            entityIds.push(doc.entityId);
            entityKinds.add(doc.kind);
          }
          for (const disc of mapped.discussions ?? []) {
            entityIds.push(disc.entityId);
            entityKinds.add(disc.kind);
          }

          lastCoverage = res.value.coverage;
          if (res.value.candidateCheckpoint) {
            lastCandidateCheckpoint = res.value.candidateCheckpoint;
          }

          const nextToken = res.value.nextPageToken;
          if (!nextToken) {
            break;
          }
          if (seenTokens.has(nextToken) || pagesRead >= maxPagesPerUnit) {
            lastCoverage = 'partial';
            break;
          }
          seenTokens.add(nextToken);
          pageToken = nextToken;
        }

        if (isClosed() || input.signal.aborted) {
          return {
            ok: false,
            mode,
            pagesRead,
            error: { code: 'cancelled', message: 'Sync aborted before unit completed' }
          };
        }

        return {
          ok: true,
          mode,
          pagesRead,
          coverage: lastCoverage,
          ...(lastCandidateCheckpoint ? { candidateCheckpoint: lastCandidateCheckpoint } : {}),
          counts: Object.freeze({
            requirements: totalRequirements,
            tasks: totalTasks,
            codeActivities: totalCodeActivities,
            deliveryRecords: totalDeliveryRecords,
            calendars: totalCalendars,
            documents: totalDocuments,
            discussions: totalDiscussions
          }),
          observedEntityIds: Object.freeze(entityIds),
          observedEntityKinds: Object.freeze([...entityKinds])
        };
      }

      inFlight = true;
      try {
        const rawEntries = [...input.bindingsByInstance.entries()];
        const hasDemandDrivenGitLab = rawEntries.some(([sid]) => isDemandDrivenGitLab(input.topologyBySource.get(sid)));
        const orderedEntries = hasDemandDrivenGitLab
          ? [
              ...rawEntries.filter(([, bList]) =>
                bList.some(b => b.capability.key === 'requirements.read' || b.capability.key === 'tasks.read')
              ),
              ...rawEntries.filter(([, bList]) =>
                !bList.some(b => b.capability.key === 'requirements.read' || b.capability.key === 'tasks.read')
              )
            ]
          : rawEntries;

        for (const [sourceInstanceId, bindings] of orderedEntries) {
          if (isClosed() || input.signal.aborted) break;
          const inst = input.topologyBySource.get(sourceInstanceId);
          if (!inst) continue;

          const sKey = stateKey(input.subject, sourceInstanceId);
          const cadenceMs = computeSourceCadenceMs(inst, bindings, configuredIntervalSec);
          const existingState = sourceStateByKey.get(sKey);
          const checkNowMs = clock();

          if (!force && existingState && checkNowMs < existingState.nextAllowedAtMs) {
            skippedSources.push(
              Object.freeze({
                sourceInstanceId,
                reason: existingState.consecutiveFailures > 0 ? ('backoff' as const) : ('cadence' as const),
                cadenceMs,
                consecutiveFailures: existingState.consecutiveFailures,
                nextAllowedAt:
                  existingState.nextAllowedAt ?? new Date(existingState.nextAllowedAtMs).toISOString(),
                ...(existingState.lastErrorCode ? { lastErrorCode: existingState.lastErrorCode } : {})
              })
            );
            continue;
          }

          executedSources.add(sourceInstanceId);
          let sourceFailed = false;
          let sourceAbortedOrRevoked = false;
          let firstFailureCode: string | undefined;
          let maxRetryAfterMs = 0;

          for (const binding of bindings) {
            if (isClosed() || input.signal.aborted) break;
            const capKey = binding.capability.key;
            const supportedModes = binding.capability.modes;
            const isCalendarCap = capKey === 'calendar.read' || capKey === 'calendar.subscribe';
            const units = expandSyncUnits(inst, capKey, {
              nowIso,
              ...(capKey === 'code.read' && isDemandDrivenGitLab(inst)
                ? { activeDemandIds: resolveActiveDemandIds() }
                : {})
            });

            let allCapUnitsCompleteFullScan = units.length > 0;
            let capModeAllowsReconcile = false;
            const capRetainedIds = new Set<string>();
            const capEntityKinds = new Set<NormalizedEntityKind>(
              entityKindsForSyncCapability(capKey, binding.plugin.manifest.pluginId)
            );

            for (const unit of units) {
              if (isClosed() || input.signal.aborted) break;
              const savedCheckpoint = input.getCheckpoint?.(
                input.subject,
                sourceInstanceId,
                capKey,
                unit.scopeKey
              );
              let chosenMode: ReadMode = 'baseline';
              let chosenCheckpoint: string | undefined;

              if (isCalendarCap && supportedModes.includes('replace-window')) {
                chosenMode = 'replace-window';
              } else if (savedCheckpoint && supportedModes.includes('incremental')) {
                chosenMode = 'incremental';
                chosenCheckpoint = savedCheckpoint.cursor;
              } else {
                chosenMode = 'baseline';
              }

              let cursorFallback = false;
              let outcome = await syncUnitAllPages(
                binding,
                capKey,
                unit,
                chosenMode,
                chosenCheckpoint
              );

              if (
                !outcome.ok &&
                chosenMode === 'incremental' &&
                outcome.error.code === 'cursor-invalid' &&
                !isClosed() &&
                !input.signal.aborted
              ) {
                cursorFallback = true;
                input.clearCheckpoint?.(input.subject, sourceInstanceId, capKey, unit.scopeKey);
                outcome = await syncUnitAllPages(binding, capKey, unit, 'baseline', undefined);
              }

              if (outcome.ok) {
                const unitIsFullScan =
                  (outcome.mode === 'replace-window' ||
                    (outcome.mode === 'baseline' && reconcileBaseline)) &&
                  outcome.coverage === 'complete';
                if (outcome.mode === 'replace-window' || (outcome.mode === 'baseline' && reconcileBaseline)) {
                  capModeAllowsReconcile = true;
                }
                if (!unitIsFullScan) {
                  allCapUnitsCompleteFullScan = false;
                } else {
                  for (const id of outcome.observedEntityIds) capRetainedIds.add(id);
                  for (const k of outcome.observedEntityKinds) capEntityKinds.add(k);
                }

                results.push(
                  Object.freeze({
                    sourceInstanceId,
                    scopeKey: unit.scopeKey,
                    capability: capKey,
                    mode: outcome.mode,
                    pagesRead: outcome.pagesRead,
                    ...(cursorFallback ? { cursorFallback: true as const } : {}),
                    ok: true as const,
                    coverage: outcome.coverage,
                    ...(outcome.candidateCheckpoint
                      ? { candidateCheckpoint: outcome.candidateCheckpoint }
                      : {}),
                    counts: outcome.counts
                  })
                );
              } else {
                allCapUnitsCompleteFullScan = false;
                if (outcome.error.code === 'cancelled' || outcome.error.code === 'revoked') {
                  sourceAbortedOrRevoked = true;
                } else {
                  sourceFailed = true;
                  if (!firstFailureCode) firstFailureCode = outcome.error.code;
                  if (
                    typeof outcome.error.retryAfterMs === 'number' &&
                    Number.isFinite(outcome.error.retryAfterMs) &&
                    outcome.error.retryAfterMs > maxRetryAfterMs
                  ) {
                    maxRetryAfterMs = outcome.error.retryAfterMs;
                  }
                  if (outcome.error.code === 'unauthenticated') {
                    unauthSourcesThisRun.add(sourceInstanceId);
                  }
                }
                results.push(
                  Object.freeze({
                    sourceInstanceId,
                    scopeKey: unit.scopeKey,
                    capability: capKey,
                    mode: outcome.mode,
                    pagesRead: outcome.pagesRead,
                    ...(cursorFallback ? { cursorFallback: true as const } : {}),
                    ok: false as const,
                    error: outcome.error
                  })
                );
              }
            }

            if (
              capModeAllowsReconcile &&
              allCapUnitsCompleteFullScan &&
              !sourceFailed &&
              !sourceAbortedOrRevoked &&
              !isClosed() &&
              !input.signal.aborted &&
              capEntityKinds.size > 0
            ) {
              const targetKinds =
                isCalendarCap && !reconcileBaseline
                  ? (['calendar.window'] as const)
                  : [...capEntityKinds];
              input.reconcileSourceBaseline?.({
                subject: input.subject,
                sourceInstanceId,
                entityKinds: targetKinds,
                retainEntityIds: [...capRetainedIds]
              });
            }
          }

          if (!isClosed() && !sourceAbortedOrRevoked) {
            const finishedMs = clock();
            const finishedIso = new Date(finishedMs).toISOString();
            if (!sourceFailed) {
              const nextAllowedAtMs = finishedMs + cadenceMs;
              sourceStateByKey.set(sKey, {
                sourceInstanceId,
                cadenceMs,
                lastSuccessAt: finishedIso,
                consecutiveFailures: 0,
                nextAllowedAtMs,
                nextAllowedAt: new Date(nextAllowedAtMs).toISOString(),
                lastErrorCode: undefined
              });
            } else {
              const nextFailures = (existingState?.consecutiveFailures ?? 0) + 1;
              const backoffMs = computeExponentialBackoffMs(
                cadenceMs,
                nextFailures,
                maxRetryAfterMs,
                maxBackoffMs
              );
              const nextAllowedAtMs = finishedMs + backoffMs;
              sourceStateByKey.set(sKey, {
                sourceInstanceId,
                cadenceMs,
                ...(existingState?.lastSuccessAt ? { lastSuccessAt: existingState.lastSuccessAt } : {}),
                consecutiveFailures: nextFailures,
                nextAllowedAtMs,
                nextAllowedAt: new Date(nextAllowedAtMs).toISOString(),
                lastErrorCode: firstFailureCode ?? 'transient'
              });
            }
          }
        }
      } finally {
        inFlight = false;
      }

      const hasBackoffSkip = skippedSources.some(s => s.reason === 'backoff');
      const allOk = results.every(r => r.ok === true) && !hasBackoffSkip;
      runCount += 1;
      const completedAt = nowIso();
      lastSyncAt = completedAt;
      lastSyncOk = allOk;

      const expired = new Set<string>(expiredAuthSources);
      for (const sid of executedSources) {
        if (unauthSourcesThisRun.has(sid)) {
          expired.add(sid);
        } else {
          expired.delete(sid);
        }
      }
      expiredAuthSources = [...expired].sort();

      return Object.freeze({
        subject: input.subject,
        allOk,
        results: Object.freeze(results),
        skippedSources: Object.freeze(skippedSources),
        sourceSyncStates: getSourceStates(input.subject, input.topologyBySource, input.bindingsByInstance),
        expiredAuthSources: Object.freeze([...expiredAuthSources]),
        runCount,
        lastSyncAt: completedAt
      });
    });
  }

  return Object.freeze({
    runSync,
    clearSourceBackoff,
    clearSubjectState,
    getSourceStates,
    setIntervalSec(intervalSec: number) {
      configuredIntervalSec =
        Number.isFinite(intervalSec) && intervalSec > 0
          ? Math.max(1, Math.min(86_400, Math.floor(intervalSec)))
          : 0;
    },
    getIntervalSec: () => configuredIntervalSec,
    isInFlight: () => inFlight,
    getRunCount: () => runCount,
    getLastSyncAt: () => lastSyncAt,
    getLastSyncOk: () => lastSyncOk,
    getExpiredAuthSources: () => Object.freeze([...expiredAuthSources])
  });
}
