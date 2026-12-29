// Pure View-Time MECE 4-State Epistemic Evaluator (ADR 0007 §3.1).
// Strict mutually exclusive & collectively exhaustive priority:
//   Blind (!inScope) > Drifted (drift/quarantine/syncFailure) > Unknown (no fresh wm / ttl<=0) > Clean
// Zero I/O, zero wall-clock reads (evalTimeMs is strictly caller-supplied).

import type {
  EpistemicState,
  NextGenDataQuality,
  SpaceEpistemicSummary
} from '@worknerve/contracts/nextgen';

export const DEFAULT_SPACE_ID = 's_root' as const;
export const DEFAULT_EPISTEMIC_TTL_MS = 60 * 60 * 1000;

export type EpistemicViewInput = Readonly<{
  inScope: boolean;
  hasDrift?: boolean;
  hasQuarantine?: boolean;
  hasSyncFailure?: boolean;
  watermarksMs: readonly number[];
  evalTimeMs: number;
  ttlMs: number;
}>;

export type SourceHealthInput = Readonly<{
  source: string;
  status: 'fresh' | 'stale' | 'unknown' | 'failed';
  lastObservedAt?: string;
  reason?: string;
}>;

export type SourceWatermarkInput = Readonly<{
  spaceId?: string;
  sourceInstanceId: string;
  observedMs: number;
  commitSeq?: number;
}>;

export type QuarantinedGroupInput = Readonly<{
  groupKey: string;
  reason: string;
  feedbackId?: string;
  quarantinedAt?: string;
}>;

const EPISTEMIC_PRIORITY: Readonly<Record<EpistemicState, number>> = {
  blind: 4,
  drifted: 3,
  unknown: 2,
  clean: 1
};

/**
 * Resolves the latest watermark observed at or before `evalTimeMs` (`max { t <= evalTimeMs }`).
 * Future watermarks (`t > evalTimeMs`) NEVER grant freshness (ADR 0007 §2.3 & §3.1).
 */
export function resolveEffectiveWatermarkMs(
  watermarksMs: readonly number[],
  evalTimeMs: number
): number | null {
  if (!Number.isFinite(evalTimeMs)) return null;
  let maxWm: number | null = null;
  for (const wm of watermarksMs) {
    if (typeof wm === 'number' && Number.isFinite(wm) && wm <= evalTimeMs) {
      if (maxWm === null || wm > maxWm) maxWm = wm;
    }
  }
  return maxWm;
}

/**
 * Pure MECE 4-state view evaluator (ADR 0007 §3.1):
 * - `blind`: `!inScope`
 * - `drifted`: `hasDrift || hasQuarantine || hasSyncFailure` (staleness NEVER masks drift!)
 * - `unknown`: no watermark `<= evalTimeMs`, or `ttlMs <= 0`, or `evalTimeMs - maxWm > ttlMs`
 * - `clean`: in scope, no drift/quarantine/failure, and effective watermark within TTL
 */
export function evaluateEpistemicView(input: EpistemicViewInput): EpistemicState {
  if (!input.inScope) return 'blind';
  if (input.hasDrift || input.hasQuarantine || input.hasSyncFailure) return 'drifted';
  if (!Number.isFinite(input.ttlMs) || input.ttlMs <= 0) return 'unknown';
  const maxWm = resolveEffectiveWatermarkMs(input.watermarksMs, input.evalTimeMs);
  if (maxWm === null) return 'unknown';
  if (input.evalTimeMs - maxWm > input.ttlMs) return 'unknown';
  return 'clean';
}

export function combineEpistemicStates(states: readonly EpistemicState[]): EpistemicState {
  if (states.length === 0) return 'unknown';
  let winner: EpistemicState = 'clean';
  for (const s of states) {
    if (EPISTEMIC_PRIORITY[s] > EPISTEMIC_PRIORITY[winner]) {
      winner = s;
    }
  }
  return winner;
}

export type BuildDataQualityInput = Readonly<{
  sourceHealth?: readonly SourceHealthInput[];
  sourceWatermarks?: readonly SourceWatermarkInput[];
  quarantinedGroups?: readonly QuarantinedGroupInput[];
  clockSkewMessageBySource: ReadonlyMap<string, string>;
  evalTimeMs: number;
  ttlMs?: number;
  spaceId?: string;
  inScope?: boolean;
  hasDrift?: boolean;
}>;

/**
 * Builds NextGenDataQuality with backward-compatible `freshSources`/`staleSources`/`quarantinedGroups`
 * AND ADR 0007 additive epistemic fields (`epistemicState`, `spaceId`, `watermarkMs`, `ttlMs`, `perSpaceStates`).
 *
 * Fail-closed guarantee: when BOTH `sourceHealth` and `sourceWatermarks` are absent/empty,
 * `freshSources` stays empty (`[]`) and `epistemicState` resolves to `'unknown'` (or `'drifted'`
 * if quarantined / `'blind'` if out of scope) — NEVER defaulting observed sources to optimistic fresh!
 */
export function buildNextGenDataQuality(input: BuildDataQualityInput): NextGenDataQuality {
  const spaceId = input.spaceId?.trim() || DEFAULT_SPACE_ID;
  const inScope = input.inScope ?? true;
  const ttlMs = input.ttlMs !== undefined && Number.isFinite(input.ttlMs)
    ? Math.max(0, input.ttlMs)
    : DEFAULT_EPISTEMIC_TTL_MS;

  const freshSources: string[] = [];
  const staleSources: Array<Readonly<{ source: string; lastObservedAt?: string; reason: string }>> = [];
  const freshHealthWatermarksMs: number[] = [];
  const lastKnownHealthWatermarksMs: number[] = [];
  let hasSyncFailure = false;
  let hasStaleSource = false;

  if (input.sourceHealth && input.sourceHealth.length > 0) {
    for (const h of input.sourceHealth) {
      const parsedMs = h.lastObservedAt ? Date.parse(h.lastObservedAt) : Number.NaN;
      if (Number.isFinite(parsedMs)) lastKnownHealthWatermarksMs.push(parsedMs);
      if (h.status === 'stale' || h.status === 'failed') {
        if (h.status === 'failed') hasSyncFailure = true;
        else hasStaleSource = true;
        const skewNote = input.clockSkewMessageBySource.get(h.source);
        const baseReason = h.reason?.trim() || '来源暂时不可用，保留历史已提交事实';
        const combinedReason =
          skewNote && !baseReason.includes(skewNote) ? `${baseReason}；${skewNote}` : baseReason;
        staleSources.push(Object.freeze({
          source: h.source,
          ...(h.lastObservedAt ? { lastObservedAt: h.lastObservedAt } : {}),
          reason: combinedReason
        }));
      } else if (h.status === 'fresh') {
        freshSources.push(h.source);
        if (Number.isFinite(parsedMs)) freshHealthWatermarksMs.push(parsedMs);
      }
    }
  }

  const quarantinedGroups = Object.freeze(
    (input.quarantinedGroups ?? []).map(q => Object.freeze({
      groupKey: q.groupKey,
      reason: q.reason,
      ...(q.feedbackId ? { feedbackId: q.feedbackId } : {}),
      ...(q.quarantinedAt ? { quarantinedAt: q.quarantinedAt } : {})
    }))
  );
  const hasQuarantine = quarantinedGroups.length > 0;
  const hasDrift = Boolean(input.hasDrift);

  const watermarksBySpace = new Map<string, number[]>();
  if (input.sourceWatermarks && input.sourceWatermarks.length > 0) {
    for (const wm of input.sourceWatermarks) {
      if (!Number.isFinite(wm.observedMs)) continue;
      const sid = wm.spaceId?.trim() || spaceId;
      const list = watermarksBySpace.get(sid) ?? [];
      list.push(wm.observedMs);
      watermarksBySpace.set(sid, list);
      if (
        (!input.sourceHealth || input.sourceHealth.length === 0) &&
        wm.observedMs <= input.evalTimeMs &&
        ttlMs > 0 &&
        input.evalTimeMs - wm.observedMs <= ttlMs &&
        !freshSources.includes(wm.sourceInstanceId)
      ) {
        freshSources.push(wm.sourceInstanceId);
      }
    }
  } else if (freshHealthWatermarksMs.length > 0) {
    watermarksBySpace.set(spaceId, freshHealthWatermarksMs);
  }
  if (!watermarksBySpace.has(spaceId)) watermarksBySpace.set(spaceId, []);

  const perSpaceStates: SpaceEpistemicSummary[] = [];
  for (const [sid, wms] of [...watermarksBySpace.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const baseState = evaluateEpistemicView({
      inScope, hasDrift, hasQuarantine, hasSyncFailure,
      watermarksMs: wms, evalTimeMs: input.evalTimeMs, ttlMs
    });
    // Stale-only NEVER escalates to red 'drifted' and NEVER claims 'clean'; Drifted+Stale stays 'drifted'.
    const state: EpistemicState = baseState === 'clean' && hasStaleSource ? 'unknown' : baseState;
    const effectiveWm = resolveEffectiveWatermarkMs(wms, input.evalTimeMs);
    const displayWm =
      effectiveWm ?? (sid === spaceId ? resolveEffectiveWatermarkMs(lastKnownHealthWatermarksMs, input.evalTimeMs) : null);
    const reason =
      state === 'blind'
        ? 'out-of-scope'
        : state === 'drifted'
          ? hasQuarantine ? 'quarantined-groups-active' : hasSyncFailure ? 'source-sync-failure' : 'semantic-drift'
          : state === 'unknown'
            ? hasStaleSource
              ? 'source-stale-needs-refresh'
              : ttlMs <= 0 ? 'offline-freshness-disabled' : effectiveWm === null ? 'no-valid-watermark' : 'watermark-ttl-expired'
            : undefined;
    perSpaceStates.push(Object.freeze({
      spaceId: sid, epistemicState: state, watermarkMs: displayWm, ttlMs,
      ...(reason ? { reason } : {})
    }));
  }

  const overallState = combineEpistemicStates(perSpaceStates.map(s => s.epistemicState));
  const primarySummary = perSpaceStates.find(s => s.spaceId === spaceId) ?? perSpaceStates[0];

  return Object.freeze({
    freshSources: Object.freeze(freshSources),
    staleSources: Object.freeze(staleSources),
    quarantinedGroups,
    epistemicState: overallState,
    spaceId,
    watermarkMs: primarySummary?.watermarkMs ?? null,
    ttlMs,
    perSpaceStates: Object.freeze(perSpaceStates)
  });
}
