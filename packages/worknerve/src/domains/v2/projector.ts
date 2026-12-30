import type {
  CalendarDayFacet, CivilDate, ClaimFacet, EpistemicState, KernelFactEnvelope,
  ParticipantRole, ProjectedEntity, ProjectedPainAlert, ProjectedSpace,
  ProjectedWorkspaceSnapshot, ScheduleRevisionPayload, ScheduleState,
  SourceWatermark, SseDeltaEnvelope, WorkMode
} from '@worknerve/contracts/kernel';
import { type ClaimLedgerState, createEmptyClaimLedger, evaluateEntityClaims, recordEntityClaim } from './claim-ledger.ts';
import {
  type CorrelationGraphState, applyHumanRelationCorrection, applyRelationLink, applyRelationUnlink,
  createEmptyCorrelationGraph, findAnchorNodeForEntity, findLinkedIdsBounded2Hop, listActiveRelations
} from './correlation-graph.ts';
import {
  type IdentityState, applyIdentityBinding, createEmptyIdentityState,
  makeExternalAccountKey, observeExternalAccount, projectCanonicalPeople, resolveParticipants
} from './identity-resolver.ts';
import {
  hasFreezeClash, instantMsToCivilDate, isPlanOverdue, isValidCivilDate,
  mergeCalendarDayFacet, resolveEntitySchedule
} from './time-math.ts';

export type FoldedSpaceRecord = Readonly<{
  spaceId: string; parentId: string | null; name: string;
  runDeps: readonly Readonly<{ targetSpaceId: string; sign: 1 | -1 }>[];
  activeViolations: Readonly<Record<string, string>>;
}>;
export type FoldedEntityRecord = Readonly<{
  entityId: string; workMode: WorkMode; spaceId: string; title: string; sourceId: string;
  hasPortalClaim: boolean; scheduleState?: ScheduleState;
  startDate: CivilDate | null; plannedDate: CivilDate | null;
  participantKeys: readonly string[]; participantRoles: Readonly<Record<string, ParticipantRole>>;
}>;
export type FoldedPainMute = Readonly<{
  painId: string; kind: 'ack-pain' | 'snooze-pain'; snoozeUntilMs?: number; note?: string;
}>;
export type KernelFoldState = Readonly<{
  schemaVersion: 'worknerve.fold.v2'; lastCommitSeq: number;
  spaces: Readonly<Record<string, FoldedSpaceRecord>>;
  entities: Readonly<Record<string, FoldedEntityRecord>>;
  scheduleRevisions: Readonly<Record<string, readonly ScheduleRevisionPayload[]>>;
  claims: ClaimLedgerState; relations: CorrelationGraphState;
  calendarDays: Readonly<Record<string, CalendarDayFacet>>;
  identities: IdentityState;
  sourceWatermarks: Readonly<Record<string, readonly SourceWatermark[]>>;
  painMutes: Readonly<Record<string, FoldedPainMute>>;
  pinnedEntities: Readonly<Record<string, boolean>>;
}>;
export type ProjectFoldOptions = Readonly<{
  evalTimeMs: number; businessTimeZone?: string;
  scopedSpaceIds?: readonly string[]; rootSpaceId?: string;
}>;

const MAX_WATERMARKS_PER_SOURCE = 32;

export function createEmptyFoldState(): KernelFoldState {
  return {
    schemaVersion: 'worknerve.fold.v2', lastCommitSeq: 0, spaces: {}, entities: {},
    scheduleRevisions: {}, claims: createEmptyClaimLedger(), relations: createEmptyCorrelationGraph(),
    calendarDays: {}, identities: createEmptyIdentityState(), sourceWatermarks: {},
    painMutes: {}, pinnedEntities: {}
  };
}
export function serializeFoldState(state: KernelFoldState): string { return JSON.stringify(state); }
export function deserializeFoldState(raw: string): KernelFoldState {
  const parsed = JSON.parse(raw) as Partial<KernelFoldState> | null;
  if (!parsed || typeof parsed !== 'object' || parsed.schemaVersion !== 'worknerve.fold.v2') {
    throw new Error('Invalid KernelFoldState snapshot: unsupported schemaVersion');
  }
  return { ...createEmptyFoldState(), ...parsed, schemaVersion: 'worknerve.fold.v2' };
}

function wouldCreateParentCycle(spaces: Readonly<Record<string, FoldedSpaceRecord>>, spaceId: string, parentId: string | null): boolean {
  let cursor = parentId;
  const visited = new Set<string>([spaceId]);
  while (cursor !== null) {
    if (visited.has(cursor)) return true;
    visited.add(cursor);
    cursor = spaces[cursor]?.parentId ?? null;
  }
  return false;
}

function upsertWatermark(existing: readonly SourceWatermark[] | undefined, incoming: SourceWatermark): readonly SourceWatermark[] {
  if (!Number.isFinite(incoming.observedMs) || !Number.isFinite(incoming.ttlMs)) return existing ?? [];
  const next = (existing ?? []).filter((wm) => wm.observedMs !== incoming.observedMs);
  next.push(incoming);
  next.sort((a, b) => a.observedMs - b.observedMs);
  return next.length > MAX_WATERMARKS_PER_SOURCE ? next.slice(next.length - MAX_WATERMARKS_PER_SOURCE) : next;
}

function foldSingleFact(state: KernelFoldState, fact: KernelFactEnvelope): KernelFoldState {
  switch (fact.kind) {
    case 'space.upsert': {
      const p = fact.payload as KernelFactEnvelope<'space.upsert'>['payload'];
      const prev = state.spaces[p.spaceId];
      const parentId = wouldCreateParentCycle(state.spaces, p.spaceId, p.parentId) ? (prev?.parentId ?? null) : p.parentId;
      const rec: FoldedSpaceRecord = {
        spaceId: p.spaceId, parentId, name: p.name,
        runDeps: p.runDeps ? [...p.runDeps] : (prev?.runDeps ?? []),
        activeViolations: prev?.activeViolations ?? {}
      };
      return { ...state, spaces: { ...state.spaces, [p.spaceId]: rec } };
    }
    case 'space.drift': {
      const p = fact.payload as KernelFactEnvelope<'space.drift'>['payload'];
      const prev = state.spaces[p.spaceId] ?? { spaceId: p.spaceId, parentId: null, name: p.spaceId, runDeps: [], activeViolations: {} };
      const activeViolations = { ...prev.activeViolations };
      if (p.active) activeViolations[p.violationId] = p.reason;
      else delete activeViolations[p.violationId];
      return { ...state, spaces: { ...state.spaces, [p.spaceId]: { ...prev, activeViolations } } };
    }
    case 'entity.claim': {
      const p = fact.payload as KernelFactEnvelope<'entity.claim'>['payload'];
      const { ledger: claims, accepted } = recordEntityClaim(state.claims, p);
      if (!accepted) return state;
      let identities = state.identities;
      const prev = state.entities[p.entityId];
      const keys = new Set<string>(prev?.participantKeys ?? []);
      for (const ref of p.participants ?? []) { identities = observeExternalAccount(identities, ref); keys.add(makeExternalAccountKey(ref)); }
      const facetName = p.facet as string;
      const isAuthoritative = facetName === 'portal.lifecycle' || facetName === 'calendar.plan';
      const prevClaims = state.claims[p.entityId] as Record<string, unknown> | undefined;
      const prevHasAuthoritative = Boolean(prev?.hasPortalClaim || prevClaims?.['portal.lifecycle'] || prevClaims?.['calendar.plan']);
      const protectPrevFields = Boolean(
        !isAuthoritative && prev && (
          prevHasAuthoritative || prev.title.trim().length > 0 ||
          prev.scheduleState === 'scheduled' || prev.startDate !== null || prev.plannedDate !== null
        )
      );
      const keepPrevModeSpace = Boolean(prev && !isAuthoritative && prevHasAuthoritative);
      const scheduleState = protectPrevFields ? prev!.scheduleState : (p.scheduleState ?? prev?.scheduleState);
      const nextEntity: FoldedEntityRecord = {
        entityId: p.entityId,
        workMode: keepPrevModeSpace ? prev!.workMode : p.workMode,
        spaceId: keepPrevModeSpace ? prev!.spaceId : p.spaceId,
        title: protectPrevFields ? (prev!.title.trim() ? prev!.title : (p.title?.trim() || p.entityId)) : (p.title?.trim() || prev?.title || p.entityId),
        sourceId: protectPrevFields ? prev!.sourceId : (isAuthoritative || !prevHasAuthoritative ? p.sourceId : prev!.sourceId),
        hasPortalClaim: Boolean(prevHasAuthoritative || isAuthoritative),
        ...(scheduleState !== undefined ? { scheduleState } : {}),
        startDate: protectPrevFields ? prev!.startDate : (p.startDate !== undefined ? p.startDate : (prev?.startDate ?? null)),
        plannedDate: protectPrevFields ? prev!.plannedDate : (p.plannedDate !== undefined ? p.plannedDate : (prev?.plannedDate ?? null)),
        participantKeys: [...keys], participantRoles: { ...(prev?.participantRoles ?? {}), ...(p.participantRoles ?? {}) }
      };
      return { ...state, claims, identities, entities: { ...state.entities, [p.entityId]: nextEntity } };
    }
    case 'schedule.revision': {
      const p = fact.payload as KernelFactEnvelope<'schedule.revision'>['payload'];
      const prev = state.scheduleRevisions[p.entityId] ?? [];
      if (prev.some((r) => r.revisedAt === p.revisedAt && r.fromDate === p.fromDate && r.toDate === p.toDate && r.source === p.source)) return state;
      return { ...state, scheduleRevisions: { ...state.scheduleRevisions, [p.entityId]: [...prev, p] } };
    }
    case 'relation.link':
      return { ...state, relations: applyRelationLink(state.relations, fact.payload as KernelFactEnvelope<'relation.link'>['payload']) };
    case 'relation.unlink': {
      const p = fact.payload as KernelFactEnvelope<'relation.unlink'>['payload'];
      return { ...state, relations: applyRelationUnlink(state.relations, p.edgeId, p.reason) };
    }
    case 'calendar.day': {
      const p = fact.payload as KernelFactEnvelope<'calendar.day'>['payload'];
      if (!isValidCivilDate(p.civilDate)) return state;
      return { ...state, calendarDays: { ...state.calendarDays, [p.civilDate]: mergeCalendarDayFacet(state.calendarDays[p.civilDate], p) } };
    }
    case 'identity.bind':
      return { ...state, identities: applyIdentityBinding(state.identities, fact.payload as KernelFactEnvelope<'identity.bind'>['payload']) };
    case 'source.watermark': {
      const p = fact.payload as KernelFactEnvelope<'source.watermark'>['payload'];
      return { ...state, sourceWatermarks: { ...state.sourceWatermarks, [p.sourceId]: upsertWatermark(state.sourceWatermarks[p.sourceId], p) } };
    }
    case 'human.correction': {
      const p = fact.payload as KernelFactEnvelope<'human.correction'>['payload'];
      if (p.kind === 'rebind-relation' || p.kind === 'unlink-relation') return { ...state, relations: applyHumanRelationCorrection(state.relations, p) };
      if (p.kind === 'ack-pain' || p.kind === 'snooze-pain') {
        const painId = p.painId ?? p.targetId;
        const mute: FoldedPainMute = { painId, kind: p.kind, ...(p.snoozeUntilMs !== undefined ? { snoozeUntilMs: p.snoozeUntilMs } : {}), ...(p.note !== undefined ? { note: p.note } : {}) };
        return { ...state, painMutes: { ...state.painMutes, [painId]: mute } };
      }
      if (p.kind === 'pin-focus') return { ...state, pinnedEntities: { ...state.pinnedEntities, [p.targetId]: p.pinned ?? true } };
      if (p.kind === 'note' && p.note) {
        const { ledger } = recordEntityClaim(state.claims, { entityId: p.targetId, facet: 'human.note', status: 'noted', sourceId: fact.author, observedMs: fact.occHlc || fact.recordedAtMs, note: p.note });
        return { ...state, claims: ledger };
      }
      return state;
    }
  }
}

/** Deterministically folds fact envelopes in `(commitSeq, author, id)` order. */
export function foldFactsIntoState(state: KernelFoldState, facts: readonly KernelFactEnvelope[]): KernelFoldState {
  if (facts.length === 0) return state;
  const ordered = [...facts].sort((a, b) =>
    a.commitSeq !== b.commitSeq ? a.commitSeq - b.commitSeq
      : a.author !== b.author ? (a.author < b.author ? -1 : 1) : (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
  let current = state;
  for (const fact of ordered) {
    if (current.lastCommitSeq > 0 && fact.commitSeq <= current.lastCommitSeq) continue;
    current = foldSingleFact(current, fact);
    if (fact.commitSeq > current.lastCommitSeq) current = { ...current, lastCommitSeq: fact.commitSeq };
  }
  return current;
}

type VanGelderTruth = 'true' | 'ambiguous' | 'false';
const setsEqual = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean =>
  a.size === b.size && [...a].every((item) => b.has(item));

/** Van Gelder 3-valued alternating fixed-point on `Space` `runDeps` (`+1`/`-1`). */
function evaluateVanGelderSpaces(spaces: Readonly<Record<string, FoldedSpaceRecord>>, baseDrifted: ReadonlySet<string>): ReadonlyMap<string, VanGelderTruth> {
  const ids = Object.keys(spaces);
  const known = new Set(ids);
  const gamma = (assumed: ReadonlySet<string>): Set<string> => {
    const derived = new Set<string>(baseDrifted);
    for (let i = 0; i <= ids.length; i++) {
      let changed = false;
      for (const id of ids) {
        if (derived.has(id)) continue;
        if ((spaces[id]?.runDeps ?? []).some((d) => (d.sign === 1 && derived.has(d.targetSpaceId)) || (d.sign === -1 && known.has(d.targetSpaceId) && !assumed.has(d.targetSpaceId)))) {
          derived.add(id); changed = true;
        }
      }
      if (!changed) break;
    }
    return derived;
  };
  let lower = new Set<string>();
  let upper = new Set<string>(ids);
  for (let s = 0; s <= ids.length + 1; s++) {
    const nextUpper = gamma(lower);
    const nextLower = gamma(nextUpper);
    if (setsEqual(nextLower, lower) && setsEqual(nextUpper, upper)) break;
    lower = nextLower; upper = nextUpper;
  }
  return new Map(ids.map((id) => [id, lower.has(id) ? 'true' : upper.has(id) ? 'ambiguous' : 'false']));
}

function computeReachableSpaces(spaces: Readonly<Record<string, FoldedSpaceRecord>>, options: ProjectFoldOptions): ReadonlySet<string> {
  const reachable = new Set<string>();
  if (options.rootSpaceId) {
    if (spaces[options.rootSpaceId]) {
      const queue = [options.rootSpaceId];
      reachable.add(options.rootSpaceId);
      while (queue.length > 0) {
        const cur = queue.shift()!;
        for (const sp of Object.values(spaces)) {
          if (sp.parentId === cur && !reachable.has(sp.spaceId)) { reachable.add(sp.spaceId); queue.push(sp.spaceId); }
        }
      }
    }
  } else {
    for (const sp of Object.values(spaces)) {
      let cur: string | null = sp.spaceId;
      const seen = new Set<string>();
      while (cur !== null && !seen.has(cur) && spaces[cur]) { seen.add(cur); cur = spaces[cur]!.parentId; }
      if (cur === null) reachable.add(sp.spaceId);
    }
  }
  if (!options.scopedSpaceIds) return reachable;
  const scoped = new Set(options.scopedSpaceIds);
  return new Set([...reachable].filter((id) => scoped.has(id)));
}

function resolveMute(mutes: Readonly<Record<string, FoldedPainMute>>, painId: string, evalTimeMs: number) {
  const mute = mutes[painId];
  if (!mute) return { presentationMuted: false };
  if (mute.kind === 'ack-pain') return { presentationMuted: true };
  return { presentationMuted: mute.snoozeUntilMs === undefined || evalTimeMs < mute.snoozeUntilMs, ...(mute.snoozeUntilMs !== undefined ? { mutedUntilMs: mute.snoozeUntilMs } : {}) };
}

/** Projects folded kernel state into an immutable `ProjectedWorkspaceSnapshot` at `evalTimeMs`. */
export function projectFoldState(state: KernelFoldState, options: ProjectFoldOptions): ProjectedWorkspaceSnapshot {
  const { evalTimeMs } = options;
  const businessTimeZone = options.businessTimeZone ?? 'Asia/Shanghai';
  const todayCivilDate = instantMsToCivilDate(evalTimeMs, businessTimeZone);
  const sourceFreshness = new Map<string, boolean>();
  const projectedSources: SourceWatermark[] = [];
  const painsById = new Map<string, ProjectedPainAlert>();
  const addPain = (alert: Omit<ProjectedPainAlert, 'presentationMuted' | 'mutedUntilMs'>): void => {
    painsById.set(alert.painId, { ...alert, ...resolveMute(state.painMutes, alert.painId, evalTimeMs) });
  };

  for (const sourceId of Object.keys(state.sourceWatermarks).sort()) {
    const list = state.sourceWatermarks[sourceId] ?? [];
    if (list.length === 0) continue;
    let effective: SourceWatermark | undefined;
    for (const wm of list) if (wm.observedMs <= evalTimeMs) effective = wm;
    const reported = effective ?? list[list.length - 1]!;
    projectedSources.push(reported);
    const isFresh = effective !== undefined && effective.health === 'fresh' && effective.ttlMs > 0 && evalTimeMs - effective.observedMs <= effective.ttlMs;
    sourceFreshness.set(sourceId, isFresh);
    if (reported.health === 'schema-drift') addPain({ painId: `schema-drift::${sourceId}`, kind: 'schema-drift', severity: 'danger', sourceId, summary: `数据源 ${sourceId} 结构变更熔断`, evidence: reported.reason ?? `health=schema-drift, observedMs=${String(reported.observedMs)}` });
    else if (!isFresh) addPain({ painId: `source-expired::${sourceId}`, kind: 'source-expired', severity: 'warning', sourceId, summary: `数据源 ${sourceId} 水位过期或不可用 (${reported.health})`, evidence: reported.reason ?? `health=${reported.health}, ageMs=${String(evalTimeMs - reported.observedMs)}, ttlMs=${String(reported.ttlMs)}` });
  }
  const baseDrifted = new Set(Object.values(state.spaces).filter((s) => Object.keys(s.activeViolations).length > 0).map((s) => s.spaceId));
  const vgTruth = evaluateVanGelderSpaces(state.spaces, baseDrifted);
  const reachable = computeReachableSpaces(state.spaces, options);
  for (const spaceId of Object.keys(state.spaces).sort()) {
    const sp = state.spaces[spaceId]!;
    for (const vId of Object.keys(sp.activeViolations).sort()) addPain({ painId: `space-drift::${spaceId}::${vId}`, kind: 'space-drift', severity: 'danger', spaceId, summary: `空间 ${sp.name} 存在漂移违规 (${vId})`, evidence: sp.activeViolations[vId]! });
    if (vgTruth.get(spaceId) === 'ambiguous') addPain({ painId: `space-drift::${spaceId}::neg-cycle`, kind: 'space-drift', severity: 'danger', spaceId, summary: `空间 ${sp.name} 运行依赖存在未解负环 (fail-closed drifted)`, evidence: 'van-gelder=ambiguous' });
  }

  const entityCountBySpace = new Map<string, number>();
  const spaceHasDriftedEntity = new Set<string>();
  const spaceHasStaleEntity = new Set<string>();
  const projectedEntities: ProjectedEntity[] = [];

  for (const entityId of Object.keys(state.entities).sort()) {
    const rec = state.entities[entityId]!;
    const entityClaims = state.claims[entityId];
    const evalResult = evaluateEntityClaims(entityId, entityClaims);
    const revisions = state.scheduleRevisions[entityId] ?? [];
    const schedule = resolveEntitySchedule({ scheduleState: rec.scheduleState, startDate: rec.startDate, plannedDate: rec.plannedDate, revisions });
    const staleSource = sourceFreshness.get(rec.sourceId) !== true;
    const entityPainIds: string[] = [];

    for (const div of evalResult.divergences) {
      const painId = `semantic-divergence::${entityId}::${div.code}`; entityPainIds.push(painId);
      addPain({ painId, kind: 'semantic-divergence', severity: div.severity, entityId, spaceId: rec.spaceId, sourceId: rec.sourceId, summary: div.summary, evidence: div.evidence });
    }
    const anchor = findAnchorNodeForEntity(state.relations, entityId);
    for (const fail of evalResult.ciFailures) {
      const target = anchor?.anchorNodeId ?? entityId;
      const painId = `ci-failure::${target}::${fail.facet}`; entityPainIds.push(painId);
      const fanout = anchor ? ` [anchored=${anchor.anchorNodeId}, fanout=${String(anchor.toIds.length)}]` : '';
      addPain({ painId, kind: 'ci-failure', severity: 'danger', entityId: target, spaceId: rec.spaceId, sourceId: fail.sourceId, summary: `CI 构建失败 (${fail.facet}: ${fail.status})${fanout}`, evidence: `source=${fail.sourceId}, facet=${fail.facet}, status=${fail.status}${fanout}` });
    }
    if (hasFreezeClash(schedule.currentPlanDate, state.calendarDays)) {
      const painId = `freeze-clash::${entityId}::${schedule.currentPlanDate!}`; entityPainIds.push(painId);
      addPain({ painId, kind: 'freeze-clash', severity: 'warning', entityId, spaceId: rec.spaceId, summary: `计划日期 ${schedule.currentPlanDate!} 命中封网窗口`, evidence: `plannedDate=${schedule.currentPlanDate!}, releaseStatus=freeze` });
    }
    if (isPlanOverdue(schedule.currentPlanDate, todayCivilDate, evalResult.isCompleted)) {
      const painId = `overdue::${entityId}`; entityPainIds.push(painId);
      addPain({ painId, kind: 'overdue', severity: 'warning', entityId, spaceId: rec.spaceId, summary: `计划日期 ${schedule.currentPlanDate!} 已超期`, evidence: `currentPlanDate=${schedule.currentPlanDate!}, today=${todayCivilDate}` });
    }

    const spaceBlind = (options.scopedSpaceIds !== undefined || Object.hasOwn(state.spaces, rec.spaceId)) && !reachable.has(rec.spaceId);
    const spaceDrifted = vgTruth.get(rec.spaceId) === 'true' || vgTruth.get(rec.spaceId) === 'ambiguous';
    const directDrift = evalResult.divergences.length > 0 || evalResult.ciFailures.length > 0;
    const epistemicState: EpistemicState = spaceBlind ? 'blind' : directDrift || spaceDrifted ? 'drifted' : staleSource ? 'unknown' : 'clean';
    entityCountBySpace.set(rec.spaceId, (entityCountBySpace.get(rec.spaceId) ?? 0) + 1);
    if (directDrift) spaceHasDriftedEntity.add(rec.spaceId);
    if (staleSource) spaceHasStaleEntity.add(rec.spaceId);

    const refs = rec.participantKeys.map((k) => state.identities.accountsByKey[k]).filter((r): r is NonNullable<typeof r> => r !== undefined);
    const claims: Partial<Record<ClaimFacet, Readonly<{ status: string; observedMs: number; sourceId: string; note?: string }>>> = {};
    for (const [facet, c] of Object.entries(entityClaims ?? {})) {
      if (c) claims[facet as ClaimFacet] = { status: c.status, observedMs: c.observedMs, sourceId: c.sourceId, ...(c.note !== undefined ? { note: c.note } : {}) };
    }
    projectedEntities.push({
      id: entityId, workMode: rec.workMode, spaceId: rec.spaceId, title: rec.title, sourceId: rec.sourceId,
      portalStatus: evalResult.portalStatus, displayStatus: evalResult.displayStatus, advancedByCodeOrCi: evalResult.advancedByCodeOrCi,
      ...(evalResult.portalNotYetUpdatedNote ? { portalNotYetUpdatedNote: evalResult.portalNotYetUpdatedNote } : {}),
      scheduleState: schedule.scheduleState, startDate: schedule.startDate, originalPlanDate: schedule.originalPlanDate,
      currentPlanDate: schedule.currentPlanDate, scheduleRevisions: revisions,
      participants: resolveParticipants(state.identities, refs, rec.participantRoles),
      linkedIds: findLinkedIdsBounded2Hop(state.relations, entityId), claims,
      epistemicState, staleSource, pinned: state.pinnedEntities[entityId] === true, painIds: entityPainIds
    });
  }

  const allPains = [...painsById.keys()].sort().map((id) => painsById.get(id)!);
  const painCountBySpace = new Map<string, number>();
  for (const pain of allPains) if (pain.spaceId) painCountBySpace.set(pain.spaceId, (painCountBySpace.get(pain.spaceId) ?? 0) + 1);
  const anyFresh = [...sourceFreshness.values()].some((f) => f);
  const projectedSpaces: ProjectedSpace[] = Object.keys(state.spaces).sort().map((spaceId) => {
    const sp = state.spaces[spaceId]!;
    const entityCount = entityCountBySpace.get(spaceId) ?? 0;
    const vg = vgTruth.get(spaceId);
    const epistemicState: EpistemicState = !reachable.has(spaceId) ? 'blind'
      : vg === 'true' || vg === 'ambiguous' || spaceHasDriftedEntity.has(spaceId) ? 'drifted'
        : (entityCount > 0 ? spaceHasStaleEntity.has(spaceId) : !anyFresh) ? 'unknown' : 'clean';
    return { spaceId, parentId: sp.parentId, name: sp.name, epistemicState, entityCount, painCount: painCountBySpace.get(spaceId) ?? 0 };
  });

  return {
    schemaVersion: 'worknerve.kernel.v2', commitSeq: state.lastCommitSeq, evalTimeMs, businessTimeZone,
    spaces: projectedSpaces, entities: projectedEntities, relations: listActiveRelations(state.relations),
    calendarDays: Object.keys(state.calendarDays).sort().map((d) => state.calendarDays[d]!),
    people: projectCanonicalPeople(state.identities), sources: projectedSources, pains: allPains
  };
}

function diffByKey<T>(prevItems: readonly T[], nextItems: readonly T[], keyOf: (item: T) => string) {
  const prevMap = new Map(prevItems.map((item) => [keyOf(item), JSON.stringify(item)]));
  const nextKeys = new Set<string>();
  const upserted: T[] = [];
  for (const item of nextItems) {
    const key = keyOf(item); nextKeys.add(key);
    if (prevMap.get(key) !== JSON.stringify(item)) upserted.push(item);
  }
  return { upserted, removedIds: [...prevMap.keys()].filter((k) => !nextKeys.has(k)).sort() };
}

/** Computes a minimal `SseDeltaEnvelope` between two projected workspace snapshots. */
export function computeSseDelta(prev: ProjectedWorkspaceSnapshot | null | undefined, next: ProjectedWorkspaceSnapshot): SseDeltaEnvelope {
  if (!prev) {
    return {
      schemaVersion: 'worknerve.delta.v2', fromCommitSeq: 0, toCommitSeq: next.commitSeq, emittedAtMs: next.evalTimeMs,
      upsertedEntities: next.entities, removedEntityIds: [], upsertedSpaces: next.spaces,
      updatedSources: next.sources, upsertedPains: next.pains, removedPainIds: []
    };
  }
  const entities = diffByKey(prev.entities, next.entities, (e) => e.id);
  const spaces = diffByKey(prev.spaces, next.spaces, (s) => s.spaceId);
  const sources = diffByKey(prev.sources, next.sources, (s) => s.sourceId);
  const pains = diffByKey(prev.pains, next.pains, (p) => p.painId);
  return {
    schemaVersion: 'worknerve.delta.v2', fromCommitSeq: prev.commitSeq, toCommitSeq: next.commitSeq, emittedAtMs: next.evalTimeMs,
    upsertedEntities: entities.upserted, removedEntityIds: entities.removedIds, upsertedSpaces: spaces.upserted,
    updatedSources: sources.upserted, upsertedPains: pains.upserted, removedPainIds: pains.removedIds
  };
}
