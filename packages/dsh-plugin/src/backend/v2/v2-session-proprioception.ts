import { createHash } from 'node:crypto';
import type {
  CivilDate, DeterministicContextFrameV2, PainKind, ProjectedEntity,
  ProjectedPainAlert, ProjectedWorkspaceSnapshot, SessionBindingMode, SessionBindingV2
} from '@worknerve/contracts/kernel';

/**
 * Layer 3 Track A — DSH Native Session Proprioception & Prompt-Cache-Safe Context (ADR-0008 v2).
 * Enforces Latch-on-Start/Confirm, Maintainer Decisions A4 & A5, and zero-volatile-timestamp frames.
 */

const MAX_CONTEXT_PAINS = 8;
const MAX_FREEZE_DATES = 8;
const FREEZE_LOOKAHEAD_DAYS = 14;
const ISSUE_KEY_PATTERN = /(?:^|[^A-Za-z0-9])([A-Za-z][A-Za-z0-9]{1,15}-\d{1,8})(?=$|[^A-Za-z0-9])/g;
const CIVIL_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export const PORTAL_NOT_YET_UPDATED_LABEL = '由代码/构建事实推进 · 门户尚未更新';

export type SnapshotProvider = Readonly<{ getSnapshot: () => ProjectedWorkspaceSnapshot }>;

export type SessionProprioceptionDeps = Readonly<{
  kernel?: SnapshotProvider; getSnapshot?: () => ProjectedWorkspaceSnapshot;
  initialBindings?: readonly SessionBindingV2[]; onPersistBinding?: (binding: SessionBindingV2) => void;
  onPersistBindings?: (bindings: readonly SessionBindingV2[]) => void;
  onRemoveBinding?: (sessionId: string) => void; nowMs?: () => number;
}>;
export type LatchSessionInput = Readonly<{
  sessionId: string; branch?: string; repo?: string;
  explicitEntityId?: string; ephemeralCapsule?: boolean; nowMs?: number;
}>;
export type LatchSessionResult = Readonly<
  | { ok: true; matched: true; binding: SessionBindingV2; matchedBy: 'existing' | 'explicit' | 'branch-id' | 'branch-linked-id'; extractedKeys: readonly string[] }
  | { ok: false; matched: false; binding: null; matchedBy: 'none'; extractedKeys: readonly string[]; reason: string; error: string }
>;
export type BranchDriftResult = Readonly<{ found: boolean; drifted: boolean; binding: SessionBindingV2 | null }>;
export type ManualBindSessionInput = Readonly<{
  sessionId: string; entityId: string; branch?: string; repo?: string;
  ephemeralCapsule?: boolean; nowMs?: number;
}>;
export type ManualBindResult = Readonly<{ ok: true; binding: SessionBindingV2 } | { ok: false; binding: null; error: string }>;
export type PromoteCapsuleResult = Readonly<{ ok: true; binding: SessionBindingV2; changed: boolean } | { ok: false; binding: null; error: string }>;
export type SessionBindingEvent = Readonly<{
  type: 'latched' | 'bound' | 'promoted' | 'branch-drift' | 'unbound';
  sessionId: string; binding: SessionBindingV2 | null;
}>;
export type SessionBindingListener = (event: SessionBindingEvent) => void;
export type ContextFrameOptions = Readonly<{ referenceDate?: CivilDate }>;
export type AttachSystemPromptOptions = Readonly<{ sectionName?: string; order?: number; referenceDate?: CivilDate }>;

export type SessionProprioceptionManager = Readonly<{
  latchSessionOnStart: (input: LatchSessionInput) => LatchSessionResult;
  observeBranchChange: (sessionId: string, newBranch: string, nowMs?: number) => BranchDriftResult;
  manualBindSession: (input: ManualBindSessionInput) => ManualBindResult;
  promoteCapsuleSession: (sessionId: string, nowMs?: number) => PromoteCapsuleResult;
  unbindSession: (sessionId: string) => boolean;
  getBinding: (sessionId: string) => SessionBindingV2 | null;
  listBindings: (options?: Readonly<{ includeEphemeral?: boolean }>) => readonly SessionBindingV2[];
  subscribe: (listener: SessionBindingListener) => () => void;
  buildDeterministicContextFrame: (sessionId: string, snapshot?: ProjectedWorkspaceSnapshot, options?: ContextFrameOptions) => DeterministicContextFrameV2 | null;
}>;

const compareAscii = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const normalizeOpt = (value: string | undefined): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

export function extractIssueKeysFromBranch(branch?: string): readonly string[] {
  const normalized = normalizeOpt(branch);
  if (!normalized) return Object.freeze([]);
  const seen = new Set<string>();
  const keys: string[] = [];
  ISSUE_KEY_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ISSUE_KEY_PATTERN.exec(normalized)) !== null) {
    const key = match[1].toUpperCase();
    if (!seen.has(key)) { seen.add(key); keys.push(key); }
  }
  return Object.freeze(keys);
}

export function addCivilDays(date: CivilDate, days: number): CivilDate {
  const m = CIVIL_DATE_PATTERN.exec(date);
  if (!m) return date;
  const shifted = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
  const y = String(shifted.getUTCFullYear()).padStart(4, '0');
  const mo = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${mo}-${d}` as CivilDate;
}

function findEntityById(entities: readonly ProjectedEntity[], id: string): ProjectedEntity | undefined {
  const exact = entities.find((e) => e.id === id);
  if (exact) return exact;
  const upper = id.toUpperCase();
  return entities.find((e) => e.id.toUpperCase() === upper);
}

function collectRelevantActivePains(
  entity: ProjectedEntity,
  pains: readonly ProjectedPainAlert[]
): readonly Readonly<{ painId: string; kind: PainKind; severity: 'danger' | 'warning'; summary: string }>[] {
  const entityPainSet = new Set<string>(entity.painIds);
  const byId = new Map<string, ProjectedPainAlert>();
  for (const pain of pains) {
    if (pain.presentationMuted) continue;
    const matchesEntity = pain.entityId === entity.id || entityPainSet.has(pain.painId);
    const matchesSpace = pain.entityId === undefined && pain.spaceId !== undefined && pain.spaceId === entity.spaceId;
    const matchesSource = pain.entityId === undefined && pain.spaceId === undefined && pain.sourceId === entity.sourceId;
    if (matchesEntity || matchesSpace || matchesSource) byId.set(pain.painId, pain);
  }
  return Object.freeze(
    [...byId.values()]
      .sort((a, b) => compareAscii(a.painId, b.painId))
      .slice(0, MAX_CONTEXT_PAINS)
      .map((p) => Object.freeze({ painId: p.painId, kind: p.kind, severity: p.severity, summary: p.summary }))
  );
}

function collectUpcomingFreezeDates(
  snapshot: ProjectedWorkspaceSnapshot,
  referenceDate?: CivilDate
): readonly Readonly<{ civilDate: CivilDate; label?: string }>[] {
  const windowEnd = referenceDate ? addCivilDays(referenceDate, FREEZE_LOOKAHEAD_DAYS) : undefined;
  const byDate = new Map<CivilDate, string | undefined>();
  for (const day of snapshot.calendarDays) {
    if (day.releaseStatus !== 'freeze') continue;
    if (referenceDate && windowEnd && (day.civilDate < referenceDate || day.civilDate > windowEnd)) continue;
    if (!byDate.has(day.civilDate) || (!byDate.get(day.civilDate) && day.label)) byDate.set(day.civilDate, day.label);
  }
  return Object.freeze(
    [...byDate.entries()]
      .sort(([a], [b]) => compareAscii(a, b))
      .slice(0, MAX_FREEZE_DATES)
      .map(([civilDate, label]) => Object.freeze(label ? { civilDate, label } : { civilDate }))
  );
}

export function createSessionProprioceptionManager(deps: SessionProprioceptionDeps): SessionProprioceptionManager {
  const readSnapshot = deps.getSnapshot ?? (deps.kernel ? () => deps.kernel!.getSnapshot() : null);
  if (!readSnapshot) throw new Error('createSessionProprioceptionManager requires deps.kernel or deps.getSnapshot');
  const clock = deps.nowMs ?? (() => Date.now());
  const bindings = new Map<string, SessionBindingV2>();
  const listeners = new Set<SessionBindingListener>();

  for (const initial of deps.initialBindings ?? []) {
    if (initial.sessionId) bindings.set(initial.sessionId, Object.freeze({ ...initial }));
  }

  const notify = (event: SessionBindingEvent): void => {
    for (const listener of listeners) {
      try { listener(event); } catch { /* isolate subscriber failures */ }
    }
  };

  const persistSnapshotList = (): void => {
    if (!deps.onPersistBindings) return;
    try { deps.onPersistBindings(Object.freeze([...bindings.values()])); } catch { /* keep in-memory latch intact */ }
  };

  const persistAndNotify = (
    binding: SessionBindingV2,
    type: Exclude<SessionBindingEvent['type'], 'unbound'>
  ): SessionBindingV2 => {
    const frozen = Object.freeze({ ...binding });
    bindings.set(frozen.sessionId, frozen);
    try { deps.onPersistBinding?.(frozen); } catch { /* keep in-memory latch intact */ }
    persistSnapshotList();
    notify(Object.freeze({ type, sessionId: frozen.sessionId, binding: frozen }));
    return frozen;
  };

  const noMatch = (extractedKeys: readonly string[], reason: string): LatchSessionResult =>
    Object.freeze({ ok: false, matched: false, binding: null, matchedBy: 'none', extractedKeys, reason, error: reason });

  const latchSessionOnStart = (input: LatchSessionInput): LatchSessionResult => {
    const sessionId = normalizeOpt(input.sessionId);
    const extractedKeys = extractIssueKeysFromBranch(input.branch);
    if (!sessionId) return noMatch(extractedKeys, 'sessionId is required');
    const existing = bindings.get(sessionId);
    if (existing) {
      // Latch-on-Start invariant: never silently overwrite an already latched session.
      return Object.freeze({ ok: true, matched: true, binding: existing, matchedBy: 'existing', extractedKeys });
    }

    const snapshot = readSnapshot();
    const explicitId = normalizeOpt(input.explicitEntityId);
    let matchedEntity: ProjectedEntity | undefined;
    let matchedBy: 'explicit' | 'branch-id' | 'branch-linked-id' | 'none' = 'none';
    let bindingMode: SessionBindingMode = 'auto-latched';

    if (explicitId) {
      matchedEntity = findEntityById(snapshot.entities, explicitId);
      if (!matchedEntity) return noMatch(extractedKeys, `Explicit entity not found: ${explicitId}`);
      matchedBy = 'explicit';
      bindingMode = 'manual';
    } else if (extractedKeys.length > 0) {
      for (const key of extractedKeys) {
        const direct = findEntityById(snapshot.entities, key);
        if (direct) { matchedEntity = direct; matchedBy = 'branch-id'; break; }
      }
      if (!matchedEntity) {
        for (const key of extractedKeys) {
          const viaLinked = snapshot.entities.find((e) => e.linkedIds.some((lid) => lid.toUpperCase() === key));
          if (viaLinked) { matchedEntity = viaLinked; matchedBy = 'branch-linked-id'; break; }
        }
      }
    }

    if (!matchedEntity || matchedBy === 'none') {
      return noMatch(
        extractedKeys,
        extractedKeys.length > 0
          ? `No entity matched branch keys: ${extractedKeys.join(', ')}`
          : 'No explicitEntityId or recognizable issue key in branch'
      );
    }

    const ts = input.nowMs ?? clock();
    const latchedBranch = normalizeOpt(input.branch);
    const latchedRepo = normalizeOpt(input.repo);
    const stored = persistAndNotify({
      sessionId, entityId: matchedEntity.id, spaceId: matchedEntity.spaceId, bindingMode,
      ...(latchedBranch ? { latchedBranch } : {}), ...(latchedRepo ? { latchedRepo } : {}),
      ephemeralCapsule: Boolean(input.ephemeralCapsule), promotedToSidebar: false,
      createdAtMs: ts, updatedAtMs: ts
    }, 'latched');
    return Object.freeze({ ok: true, matched: true, binding: stored, matchedBy, extractedKeys });
  };

  const observeBranchChange = (sessionId: string, newBranch: string, nowMs?: number): BranchDriftResult => {
    const existing = bindings.get(sessionId);
    if (!existing) return Object.freeze({ found: false, drifted: false, binding: null });
    const observed = normalizeOpt(newBranch);
    if (!observed || !existing.latchedBranch) {
      return Object.freeze({ found: true, drifted: Boolean(existing.branchDriftDetected), binding: existing });
    }
    if (observed !== existing.latchedBranch) {
      if (existing.branchDriftDetected && existing.observedBranch === observed) {
        return Object.freeze({ found: true, drifted: true, binding: existing });
      }
      // CRITICAL INVARIANT: never silently mutate entityId or latchedBranch on branch switch.
      const stored = persistAndNotify({
        ...existing, branchDriftDetected: true, observedBranch: observed, updatedAtMs: nowMs ?? clock()
      }, 'branch-drift');
      return Object.freeze({ found: true, drifted: true, binding: stored });
    }
    if (existing.branchDriftDetected || existing.observedBranch !== undefined) {
      const { branchDriftDetected: _d, observedBranch: _o, ...cleanBase } = existing;
      const stored = persistAndNotify({ ...cleanBase, branchDriftDetected: false, updatedAtMs: nowMs ?? clock() }, 'branch-drift');
      return Object.freeze({ found: true, drifted: false, binding: stored });
    }
    return Object.freeze({ found: true, drifted: false, binding: existing });
  };

  const manualBindSession = (input: ManualBindSessionInput): ManualBindResult => {
    const sessionId = normalizeOpt(input.sessionId);
    const entityId = normalizeOpt(input.entityId);
    if (!sessionId || !entityId) return Object.freeze({ ok: false, binding: null, error: 'sessionId and entityId are required' });
    const entity = findEntityById(readSnapshot().entities, entityId);
    if (!entity) return Object.freeze({ ok: false, binding: null, error: `Entity not found: ${entityId}` });
    const existing = bindings.get(sessionId);
    const ts = input.nowMs ?? clock();
    const explicitBranch = normalizeOpt(input.branch);
    const adoptedObservedBranch = !explicitBranch && existing?.branchDriftDetected && existing.observedBranch
      && extractIssueKeysFromBranch(existing.observedBranch).includes(entity.id.toUpperCase())
      ? existing.observedBranch
      : undefined;
    const latchedBranch = explicitBranch ?? adoptedObservedBranch ?? existing?.latchedBranch;
    const latchedRepo = normalizeOpt(input.repo) ?? existing?.latchedRepo;
    const stored = persistAndNotify({
      sessionId, entityId: entity.id, spaceId: entity.spaceId, bindingMode: 'manual',
      ...(latchedBranch ? { latchedBranch } : {}), ...(latchedRepo ? { latchedRepo } : {}),
      ephemeralCapsule: input.ephemeralCapsule ?? existing?.ephemeralCapsule ?? false,
      promotedToSidebar: existing?.promotedToSidebar ?? false,
      branchDriftDetected: false, createdAtMs: existing?.createdAtMs ?? ts, updatedAtMs: ts
    }, 'bound');
    return Object.freeze({ ok: true, binding: stored });
  };

  const promoteCapsuleSession = (sessionId: string, nowMs?: number): PromoteCapsuleResult => {
    const existing = bindings.get(sessionId);
    if (!existing) return Object.freeze({ ok: false, binding: null, error: `Session not bound: ${sessionId}` });
    if (existing.promotedToSidebar) return Object.freeze({ ok: true, binding: existing, changed: false });
    const stored = persistAndNotify({ ...existing, promotedToSidebar: true, updatedAtMs: nowMs ?? clock() }, 'promoted');
    return Object.freeze({ ok: true, binding: stored, changed: true });
  };

  const unbindSession = (sessionId: string): boolean => {
    if (!bindings.has(sessionId)) return false;
    bindings.delete(sessionId);
    try { deps.onRemoveBinding?.(sessionId); } catch { /* ignore persistence failure */ }
    persistSnapshotList();
    notify(Object.freeze({ type: 'unbound', sessionId, binding: null }));
    return true;
  };

  const getBinding = (sessionId: string): SessionBindingV2 | null => bindings.get(sessionId) ?? null;

  const listBindings = (options?: Readonly<{ includeEphemeral?: boolean }>): readonly SessionBindingV2[] => {
    const includeEphemeral = options?.includeEphemeral === true;
    return Object.freeze(
      [...bindings.values()]
        .filter((b) => includeEphemeral || !b.ephemeralCapsule || b.promotedToSidebar)
        .sort((a, b) => compareAscii(a.sessionId, b.sessionId))
    );
  };

  const subscribe = (listener: SessionBindingListener): (() => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  };

  const buildDeterministicContextFrame = (
    sessionId: string,
    snapshot?: ProjectedWorkspaceSnapshot,
    options?: ContextFrameOptions
  ): DeterministicContextFrameV2 | null => {
    const binding = bindings.get(sessionId);
    if (!binding) return null;
    const snap = snapshot ?? readSnapshot();
    const entity = findEntityById(snap.entities, binding.entityId);
    if (!entity) return null;

    const sortedLinkedIds = Object.freeze([...new Set(entity.linkedIds)].sort(compareAscii));
    const activePains = collectRelevantActivePains(entity, snap.pains);
    const upcomingFreezeDates = collectUpcomingFreezeDates(snap, options?.referenceDate);
    const branchDriftWarning =
      binding.branchDriftDetected && binding.observedBranch
        ? `Branch drifted from '${binding.latchedBranch ?? 'unknown'}' to '${binding.observedBranch}'; session stays latched to ${binding.entityId} until explicitly rebound.`
        : undefined;

    // Strictly zero volatile timestamps or random IDs inside canonicalBody or stableDigest.
    const canonicalBody = {
      schemaVersion: 'worknerve.context.v2' as const,
      sessionId: binding.sessionId,
      bindingMode: binding.bindingMode,
      entity: Object.freeze({
        id: entity.id, title: entity.title, workMode: entity.workMode, spaceId: entity.spaceId,
        portalStatus: entity.portalStatus, displayStatus: entity.displayStatus,
        advancedByCodeOrCi: entity.advancedByCodeOrCi,
        ...(entity.portalNotYetUpdatedNote ? { portalNotYetUpdatedNote: entity.portalNotYetUpdatedNote } : {}),
        scheduleState: entity.scheduleState, currentPlanDate: entity.currentPlanDate,
        epistemicState: entity.epistemicState, staleSource: entity.staleSource, linkedIds: sortedLinkedIds
      }),
      activePains,
      upcomingFreezeDates,
      ...(branchDriftWarning ? { branchDriftWarning } : {})
    };
    const stableDigest = createHash('sha256').update(JSON.stringify(canonicalBody)).digest('hex');
    return Object.freeze({ ...canonicalBody, stableDigest });
  };

  return Object.freeze({
    latchSessionOnStart, observeBranchChange, manualBindSession, promoteCapsuleSession,
    unbindSession, getBinding, listBindings, subscribe, buildDeterministicContextFrame
  });
}

export function renderContextSectionMarkdown(frame: DeterministicContextFrameV2): string {
  const lines: string[] = [
    `## WorkNerve Context (${frame.entity.id})`,
    `- Title: ${frame.entity.title}`,
    `- Mode: ${frame.entity.workMode} | Space: ${frame.entity.spaceId} | Binding: ${frame.bindingMode}`
  ];
  if (frame.entity.advancedByCodeOrCi) {
    lines.push(`- Status: ${frame.entity.displayStatus} (portal: ${frame.entity.portalStatus} · ${PORTAL_NOT_YET_UPDATED_LABEL})`);
    if (frame.entity.portalNotYetUpdatedNote) lines.push(`- Progress Note: ${frame.entity.portalNotYetUpdatedNote}`);
  } else {
    lines.push(`- Status: ${frame.entity.displayStatus} (portal: ${frame.entity.portalStatus})`);
  }
  const planSuffix = frame.entity.currentPlanDate ? ` (${frame.entity.currentPlanDate})` : '';
  const staleSuffix = frame.entity.staleSource ? ' [stale-source]' : '';
  lines.push(`- Schedule: ${frame.entity.scheduleState}${planSuffix} | Epistemic: ${frame.entity.epistemicState}${staleSuffix}`);
  if (frame.entity.linkedIds.length > 0) lines.push(`- Linked: ${frame.entity.linkedIds.join(', ')}`);
  if (frame.branchDriftWarning) lines.push(`- Branch Drift: ${frame.branchDriftWarning}`);
  if (frame.activePains.length > 0) {
    lines.push('### Active Pains');
    for (const p of frame.activePains) lines.push(`- [${p.severity}/${p.kind}] ${p.painId}: ${p.summary}`);
  }
  if (frame.upcomingFreezeDates.length > 0) {
    lines.push('### Upcoming Freeze Windows');
    for (const f of frame.upcomingFreezeDates) lines.push(`- ${f.civilDate}${f.label ? ` (${f.label})` : ''}`);
  }
  lines.push(`<!-- worknerve-digest:${frame.stableDigest.slice(0, 16)} -->`);
  return lines.join('\n');
}

function extractAssemblySessionId(assemblyCtx: any): string | undefined {
  if (!assemblyCtx || typeof assemblyCtx !== 'object') return undefined;
  return assemblyCtx.session?.id || assemblyCtx.agent?.id || assemblyCtx.sessionId || undefined;
}

export function attachDeterministicSystemPromptContext(
  ctx: any,
  manager: Pick<SessionProprioceptionManager, 'buildDeterministicContextFrame'>,
  getSnapshot: () => ProjectedWorkspaceSnapshot,
  options?: AttachSystemPromptOptions
): () => void {
  if (!ctx || typeof ctx !== 'object') return () => {};
  let registered = false;
  let disposed = false;
  let disposer: (() => void) | undefined;

  const registerOnService = (sp: any): void => {
    if (registered || disposed || !sp || typeof sp.context !== 'function') return;
    registered = true;
    try {
      const handle = sp.context({
        name: options?.sectionName ?? 'worknerve-v2-proprioception',
        order: options?.order ?? 60,
        interpolate: false,
        text: (assemblyCtx: any) => {
          if (disposed) return '';
          const sessionId = extractAssemblySessionId(assemblyCtx);
          if (typeof sessionId !== 'string' || !sessionId) return '';
          const opts = options?.referenceDate ? { referenceDate: options.referenceDate } : undefined;
          const frame = manager.buildDeterministicContextFrame(sessionId, getSnapshot(), opts);
          return frame ? renderContextSectionMarkdown(frame) : '';
        }
      });
      if (typeof handle === 'function') disposer = handle;
      else if (handle && typeof handle.dispose === 'function') disposer = () => handle.dispose();
    } catch { registered = false; }
  };

  try {
    const immediate = typeof ctx.get === 'function' ? ctx.get('systemPrompt') : ctx.systemPrompt;
    if (immediate) registerOnService(immediate);
  } catch { /* wait for Cordis inject */ }

  if (!registered && typeof ctx.inject === 'function') {
    try { ctx.inject(['systemPrompt'], (spCtx: any) => registerOnService(spCtx?.systemPrompt)); } catch { /* optional */ }
  }

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    try { disposer?.(); } catch { /* ignore */ }
    disposer = undefined;
  };
  if (typeof ctx.effect === 'function') {
    try { ctx.effect(() => dispose); } catch { /* optional */ }
  }
  return dispose;
}
