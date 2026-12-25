// Pure deterministic Enterprise-Adapter -> NextGen Workspace projector.
// Translates an ALREADY-AUTHORIZED CorrelationSnapshot + CalendarCandidates +
// ProjectedLayerViews into a strictly valid NextGenSourceSnapshot and
// equal-citizen NextGenMapLayer[] for the NextGen business map workbench.
// Zero I/O, zero Node builtins, zero privilege escalation, zero fabricated
// delivery commitments or enterprise relations.

import type {
  CalendarCandidate,
  CodeActivityCandidate,
  NormalizedState,
  PersonalPerceptionRule,
  RequirementCandidate,
  TaskCandidate
} from '@worknerve/contracts/adapter-sdk';
import type {
  NextGenCalendarDay,
  NextGenCandidateRelation,
  NextGenChange,
  NextGenDataQuality,
  NextGenDocument,
  NextGenEdge,
  NextGenEvent,
  NextGenEvidence,
  NextGenFieldProvenance,
  NextGenHostArtifact,
  NextGenMapLayer,
  NextGenPerson,
  NextGenPhase,
  NextGenPhaseState,
  NextGenRequirement,
  NextGenSourceSnapshot,
  NextGenStandaloneTask,
  NextGenSystem,
  NextGenTask,
  NextGenTaskState,
  NextGenTestSource
} from '@worknerve/contracts/nextgen';
import type { CorrelationSnapshot } from './correlation-engine.ts';
import type { ProjectedLayerView } from './layer-projector.ts';
import {
  isValidNextGenTimeZone,
  parseNextGenDate,
  parseNextGenInstant
} from './nextgen.ts';

export type EnterpriseScheduleHistoryEntry = Readonly<{
  originalPlan: string;
  currentPlan: string;
  changes: readonly NextGenChange[];
}>;

export type ProjectEnterpriseToNextGenOptions = Readonly<{
  sourceRevision: number;
  observedAt: string;
  businessTimeZone?: string;
  subjectPersonId?: string;
  priorScheduleHistory?: ReadonlyMap<string, EnterpriseScheduleHistoryEntry>;
  /** KnowledgeGuard locally quarantined groupKeys (C08 / ED-07). */
  quarantinedGroups?: readonly Readonly<{
    groupKey: string;
    reason: string;
    feedbackId?: string;
    quarantinedAt?: string;
  }>[];
  /** Explicit source freshness/staleness diagnostics (T04). */
  sourceHealth?: readonly Readonly<{
    source: string;
    status: 'fresh' | 'stale' | 'unknown';
    lastObservedAt?: string;
    reason?: string;
  }>[];
  /** Personal perception rules applied strictly on read projection for this subject (T03 PER-002). */
  personalPerceptionRules?: readonly PersonalPerceptionRule[];
  /** Host execution artifacts observed from bound DSH sessions (T04). */
  hostArtifacts?: readonly NextGenHostArtifact[];
  /** Optional enterprise adapter package version stamped into field provenance. */
  ruleVersion?: string;
}>;

export type EnterpriseNextGenProjection = Readonly<{
  snapshot: NextGenSourceSnapshot;
  mapLayers: readonly NextGenMapLayer[];
  viewerPersonId?: string;
  entityIdMap: Readonly<
    Record<
      string,
      Readonly<{ kind: 'requirement' | 'task' | 'document' | 'event' | 'evidence'; id: string; requirementId: string }>
    >
  >;
}>;

type PhaseKind = 'discovery' | 'design' | 'implementation' | 'verification' | 'release' | 'operations';

const PHASE_ORDER: readonly PhaseKind[] = [
  'discovery',
  'design',
  'implementation',
  'verification',
  'release',
  'operations'
];

const PHASE_TITLES: Readonly<Record<PhaseKind, string>> = {
  discovery: '发现与分析',
  design: '方案设计',
  implementation: '实施与研发',
  verification: '测试与验证',
  release: '发布与交付',
  operations: '运行与运维'
};

function addDays(isoDate: string, delta: number): string {
  const ms = Date.parse(isoDate + 'T00:00:00Z') + delta * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

function localDateOf(instant: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('sv-SE', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date(instant));
  } catch {
    return instant.slice(0, 10);
  }
}

function slugifyId(input: string, fallback: string): string {
  const clean = input
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return clean.length > 0 ? clean : fallback;
}

function slugifyLayerId(input: string, index: number): string {
  const lower = input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  const candidate = /^[a-z]/.test(lower) ? lower : `layer-${lower || String(index + 1)}`;
  return candidate.slice(0, 79);
}

function normalizePhaseKind(rawPhase: string | undefined, taskType?: string): PhaseKind {
  const value = `${rawPhase ?? ''} ${taskType ?? ''}`.trim().toLowerCase();
  if (!value) return 'implementation';
  if (/discover|analysis|intake|plan|triage|需求|分析|立项/.test(value)) return 'discovery';
  if (/design|spec|rfc|arch|设计|评审/.test(value)) return 'design';
  if (/verif|test|qa|sit|uat|check|验证|测试/.test(value)) return 'verification';
  if (/release|deploy|prod|ship|rollout|发布|上线|交付/.test(value)) return 'release';
  if (/ops|oper|oncall|incident|maint|运维|值班|监控/.test(value)) return 'operations';
  return 'implementation';
}

function mapTaskState(state: NormalizedState): NextGenTaskState {
  if (state.completion === 'complete') return 'done';
  if (state.completion === 'cancelled') return 'cancelled';
  if (state.completion === 'unknown') return 'unknown';
  const raw = `${state.sourceState ?? ''} ${state.phase ?? ''}`.toLowerCase();
  if (/block|stuck|hold|阻塞|挂起/.test(raw)) return 'blocked';
  if (/progress|doing|active|dev|coding|review|verify|testing|进行|处理|开发|测试/.test(raw)) return 'active';
  if (/ready|todo|open|pending|待办|就绪/.test(raw)) return 'ready';
  return 'active';
}

function inferPhaseState(tasks: readonly NextGenTask[], reqCompleted: boolean): NextGenPhaseState {
  if (reqCompleted) return 'done';
  if (tasks.length === 0) return 'planned';
  if (tasks.every(t => t.state === 'done' || t.state === 'cancelled')) return 'done';
  if (tasks.some(t => t.state === 'active' || t.state === 'blocked')) return 'current';
  if (tasks.some(t => t.state === 'ready')) return 'next';
  if (tasks.some(t => t.state === 'planned')) return 'planned';
  return 'unknown';
}

function coerceValidDate(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const direct = parseNextGenDate(raw);
  if (direct) return direct;
  const parsedInstant = parseNextGenInstant(raw);
  if (parsedInstant) return parseNextGenDate(parsedInstant.slice(0, 10));
  return undefined;
}

function coerceValidInstant(raw: string | undefined, maxInstant?: string): string | undefined {
  if (!raw) return undefined;
  let parsed = parseNextGenInstant(raw);
  if (!parsed) {
    const asDate = parseNextGenDate(raw);
    if (asDate) parsed = parseNextGenInstant(`${asDate}T09:00:00Z`);
  }
  if (!parsed) return undefined;
  if (maxInstant && Date.parse(parsed) > Date.parse(maxInstant)) {
    return maxInstant;
  }
  return parsed;
}

function isDocumentCodeActivity(code: CodeActivityCandidate): boolean {
  return (
    code.source.resourceType === 'wiki.page' ||
    code.source.resourceType === 'confluence.page' ||
    code.source.sourceInstanceId.toLowerCase().includes('confluence')
  );
}

function isDiscussionCodeActivity(code: CodeActivityCandidate): boolean {
  return (
    code.source.resourceType === 'chat.message' ||
    code.source.resourceType === 'mattermost.post' ||
    code.source.sourceInstanceId.toLowerCase().includes('mattermost')
  );
}

export function projectEnterpriseToNextGen(
  snapshot: CorrelationSnapshot,
  calendars: readonly CalendarCandidate[],
  projectedLayers: readonly ProjectedLayerView[],
  options: ProjectEnterpriseToNextGenOptions
): EnterpriseNextGenProjection {
  const timeZone = isValidNextGenTimeZone(options.businessTimeZone) ?? 'Asia/Singapore';
  const rawObserved = parseNextGenInstant(options.observedAt) ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  let maxMs = Date.parse(rawObserved);
  for (const c of snapshot.codeActivities) {
    const t = parseNextGenInstant(c.mergedAt);
    if (t && Date.parse(t) > maxMs) maxMs = Date.parse(t);
  }
  for (const d of snapshot.deliveryRecords) {
    const t = parseNextGenInstant(d.observedAt);
    if (t && Date.parse(t) > maxMs) maxMs = Date.parse(t);
  }
  if (options.priorScheduleHistory) {
    for (const hist of options.priorScheduleHistory.values()) {
      for (const ch of hist.changes) {
        const t = parseNextGenInstant(ch.occurredAt);
        if (t && Date.parse(t) >= maxMs) maxMs = Date.parse(t) + 1000;
      }
    }
  }
  const observedAt = new Date(maxMs).toISOString().replace('.000Z', 'Z');
  const today = localDateOf(observedAt, timeZone);
  const fallbackPlanDate = addDays(today, 7);

  const usedIds = new Set<string>();
  const allocId = (preferred: string | undefined, prefix: string): string => {
    const base = preferred && preferred.trim().length > 0 ? slugifyId(preferred, prefix) : prefix;
    if (!usedIds.has(base)) {
      usedIds.add(base);
      return base;
    }
    let seq = 2;
    while (usedIds.has(`${base}-${seq}`)) seq += 1;
    const unique = `${base}-${seq}`;
    usedIds.add(unique);
    return unique;
  };

  const entityIdMap: Record<
    string,
    Readonly<{ kind: 'requirement' | 'task' | 'document' | 'event' | 'evidence'; id: string; requirementId: string }>
  > = {};

  // 1) Systems (derived from real source instances & group keys)
  const systemsByKey = new Map<string, NextGenSystem>();
  const ensureSystem = (key: string, name: string, kind: string): string => {
    const normalized = key.trim() || 'enterprise-source';
    const existing = systemsByKey.get(normalized);
    if (existing) return existing.id;
    const id = allocId(`SYS-${slugifyId(normalized, 'SRC')}`, 'SYS');
    systemsByKey.set(normalized, Object.freeze({ id, name: name.trim() || normalized, kind: kind.trim() || 'source' }));
    return id;
  };

  // 2) People (derived from real ownerRef / authorRef + optional subjectPersonId)
  const peopleByRef = new Map<string, NextGenPerson>();
  const ensurePerson = (rawRef: string | undefined, defaultRole = 'engineering'): string | undefined => {
    if (!rawRef || rawRef.trim().length === 0) return undefined;
    const normalized = rawRef.trim();
    const key = normalized.toLowerCase();
    const existing = peopleByRef.get(key);
    if (existing) return existing.id;
    const id = allocId(`P-${slugifyId(normalized.toUpperCase(), 'MEMBER')}`, 'P');
    peopleByRef.set(
      key,
      Object.freeze({
        id,
        name: normalized,
        role: defaultRole,
        title: '企业成员',
        team: 'Enterprise'
      })
    );
    return id;
  };

  let viewerPersonId: string | undefined;
  if (options.subjectPersonId && options.subjectPersonId.trim().length > 0) {
    viewerPersonId = ensurePerson(options.subjectPersonId, 'engineering');
  }

  const quarantinedSet = new Set((options.quarantinedGroups ?? []).map(q => q.groupKey));
  const perceptionRules = options.personalPerceptionRules ?? [];
  const mutedSources = new Set(
    perceptionRules.filter(r => r.kind === 'mute-source').map(r => r.target.trim().toLowerCase())
  );
  const labelAliases = new Map<string, string>();
  for (const r of perceptionRules) {
    if (r.kind === 'label-alias' && r.value && r.value.trim().length > 0) {
      labelAliases.set(r.target.trim(), r.value.trim());
    }
  }
  const isMutedSource = (sourceInstanceId: string | undefined): boolean =>
    Boolean(sourceInstanceId && mutedSources.has(sourceInstanceId.trim().toLowerCase()));
  const applyLabelAlias = (id: string, title: string): string => labelAliases.get(id) ?? title;

  const provenance: Record<string, NextGenFieldProvenance> = {};
  const recordProvenance = (
    key: string,
    source: string,
    at: string,
    authoritative: boolean
  ): void => {
    provenance[key] = Object.freeze({
      source,
      observedAt: at,
      ...(options.ruleVersion ? { ruleVersion: options.ruleVersion } : {}),
      authoritative
    });
  };

  // 3) Requirements (filter quarantined groups & muted sources; ZERO fake requirement shells)
  const reqIdByLookup = new Map<string, string>();
  const projectedReqOrder: Array<{
    raw?: RequirementCandidate;
    id: string;
    title: string;
    lifecycle: 'active' | 'completed';
    plannedDate?: string;
    actualDate?: string;
    ownerRef?: string;
    sourceInstanceId?: string;
    groupKey?: string;
    tasks: TaskCandidate[];
  }> = [];

  for (const req of snapshot.requirements) {
    if (quarantinedSet.has(req.groupKey) || isMutedSource(req.source.sourceInstanceId)) continue;
    const id = allocId(req.displayId ?? req.id, 'REQ');
    reqIdByLookup.set(req.id, id);
    if (req.displayId) reqIdByLookup.set(req.displayId, id);
    reqIdByLookup.set(req.source.externalId, id);
    entityIdMap[req.id] = Object.freeze({ kind: 'requirement', id, requirementId: id });
    if (req.displayId) entityIdMap[req.displayId] = entityIdMap[req.id];
    ensurePerson(req.ownerRef, 'product');
    ensureSystem(req.groupKey || req.source.sourceInstanceId, req.groupKey || req.source.sourceInstanceId, 'requirement-platform');
    const title = applyLabelAlias(id, req.title.trim() || id);
    recordProvenance(`${id}.title`, req.source.sourceInstanceId, observedAt, true);
    recordProvenance(`${id}.state`, req.source.sourceInstanceId, observedAt, true);
    if (req.plannedDate) recordProvenance(`${id}.plannedDate`, req.source.sourceInstanceId, observedAt, true);
    projectedReqOrder.push({
      raw: req,
      id,
      title,
      lifecycle: req.state.completion === 'complete' ? 'completed' : 'active',
      plannedDate: coerceValidDate(req.plannedDate),
      actualDate: coerceValidDate(req.actualDate),
      ownerRef: req.ownerRef,
      sourceInstanceId: req.source.sourceInstanceId,
      groupKey: req.groupKey,
      tasks: []
    });
  }

  const reqBucketByProjectedId = new Map(projectedReqOrder.map(r => [r.id, r]));

  // Index direct confirmed relations AND multi-hop chains to requirements
  const linkedReqByEntity = new Map<string, string>();
  const linkedTaskByEntity = new Map<string, string>();
  for (const rel of snapshot.relations) {
    if (rel.status !== 'confirmed' || !rel.toId) continue;
    const fromReq = reqIdByLookup.get(rel.fromId);
    const toReq = reqIdByLookup.get(rel.toId);
    if (fromReq && !toReq) linkedReqByEntity.set(rel.toId, fromReq);
    if (toReq && !fromReq) linkedReqByEntity.set(rel.fromId, toReq);
  }
  for (const chain of snapshot.chains) {
    const toReq = reqIdByLookup.get(chain.toId);
    const fromReq = reqIdByLookup.get(chain.fromId);
    if (toReq && !linkedReqByEntity.has(chain.fromId)) {
      linkedReqByEntity.set(chain.fromId, toReq);
    }
    if (fromReq && !linkedReqByEntity.has(chain.toId)) {
      linkedReqByEntity.set(chain.toId, fromReq);
    }
  }

  // Assign tasks to requirements or preserve natively as first-class standaloneTasks (NO fake STANDALONE-TODO requirement)
  const rawStandaloneTasks: TaskCandidate[] = [];
  for (const task of snapshot.tasks) {
    if (quarantinedSet.has(task.groupKey) || isMutedSource(task.source.sourceInstanceId)) continue;
    ensurePerson(task.ownerRef, 'engineering');
    ensureSystem(task.groupKey || task.source.sourceInstanceId, task.groupKey || task.source.sourceInstanceId, 'task-platform');
    const directReq =
      (task.requirementRef ? reqIdByLookup.get(task.requirementRef) : undefined) ??
      linkedReqByEntity.get(task.id);
    const bucket = directReq ? reqBucketByProjectedId.get(directReq) : undefined;
    if (bucket) {
      bucket.tasks.push(task);
    } else {
      rawStandaloneTasks.push(task);
    }
  }

  const standaloneTasks: NextGenStandaloneTask[] = rawStandaloneTasks.map(task => {
    const taskId = allocId(task.displayId ?? task.id, 'T');
    const ownerId = ensurePerson(task.ownerRef, 'engineering');
    const state = mapTaskState(task.state);
    const plannedDate = coerceValidDate(task.plannedDate);
    const actualDate = coerceValidDate(task.actualDate);
    const title = applyLabelAlias(taskId, task.title.trim() || taskId);
    recordProvenance(`${taskId}.title`, task.source.sourceInstanceId, observedAt, true);
    recordProvenance(`${taskId}.state`, task.source.sourceInstanceId, observedAt, true);
    entityIdMap[task.id] = Object.freeze({ kind: 'task', id: taskId, requirementId: '' });
    if (task.displayId) entityIdMap[task.displayId] = entityIdMap[task.id];
    return Object.freeze({
      id: taskId,
      ...(task.taskType ? { taskType: task.taskType } : {}),
      title,
      state,
      ...(plannedDate ? { plannedDate } : {}),
      ...(actualDate ? { actualDate } : {}),
      ownerIds: Object.freeze(ownerId ? [ownerId] : []),
      dependsOn: Object.freeze([]),
      relatedDocumentIds: Object.freeze([]),
      evidenceIds: Object.freeze([]),
      agentActivityIds: Object.freeze([]),
      sourceInstanceId: task.source.sourceInstanceId,
      groupKey: task.groupKey
    });
  });

  // 4) Build Phases & Tasks (phaseless requirements preserve empty `phases: []` when source has no phase)
  const projectedTaskByRawId = new Map<string, { id: string; requirementId: string; phaseId: string; phaseKind: PhaseKind }>();
  const taskMutableById = new Map<
    string,
    {
      id: string;
      phaseId: string;
      requirementId: string;
      title: string;
      state: NextGenTaskState;
      plannedDate?: string;
      actualDate?: string;
      ownerIds: string[];
      dependsOn: string[];
      relatedDocumentIds: string[];
      evidenceIds: string[];
      agentActivityIds: string[];
    }
  >();

  const primaryTaskByReq = new Map<string, string>();
  const verificationTaskByReq = new Map<string, { taskId: string; phaseId: string }>();

  const reqShells: Array<{
    bucket: (typeof projectedReqOrder)[number];
    originalPlan: string;
    currentPlan: string;
    coverage: 'complete' | 'partial' | 'unknown';
    limitations: string[];
    phases: Array<{
      id: string;
      requirementId: string;
      title: string;
      kind: PhaseKind;
      state: NextGenPhaseState;
      plannedDate?: string;
      actualDate?: string;
      plannedWindow?: { start: string; end?: string };
      actualWindow?: { start: string; end?: string };
      taskIds: string[];
    }>;
  }> = [];

  for (const bucket of projectedReqOrder) {
    const limitations: string[] = [];
    const taskDates = bucket.tasks
      .map(t => coerceValidDate(t.plannedDate))
      .filter((d): d is string => Boolean(d))
      .sort();
    const resolvedPlan = bucket.plannedDate ?? taskDates.at(-1);
    const currentPlan = resolvedPlan ?? fallbackPlanDate;
    const originalPlan = currentPlan;
    if (!resolvedPlan) {
      limitations.push('来源未提供原始交付日期，暂按当前观察窗口展示。');
    }

    const grouped = new Map<PhaseKind, TaskCandidate[]>();
    for (const task of bucket.tasks) {
      const kind = normalizePhaseKind(task.state.phase, task.taskType);
      const list = grouped.get(kind) ?? [];
      list.push(task);
      grouped.set(kind, list);
    }

    // Only emit a phase when tasks exist OR the requirement explicitly declared a phase.
    // Phaseless requirements keep `phases: []` instead of fabricating a synthetic default phase.
    if (grouped.size === 0 && bucket.raw?.state.phase && bucket.raw.state.phase.trim().length > 0) {
      const kind = normalizePhaseKind(bucket.raw.state.phase);
      grouped.set(kind, []);
    }

    const phases: (typeof reqShells)[number]['phases'] = [];
    for (const kind of PHASE_ORDER) {
      const phaseTasks = grouped.get(kind);
      if (!phaseTasks) continue;
      const phaseId = allocId(`PH-${bucket.id}-${kind}`, 'PH');
      const taskIds: string[] = [];
      const builtTasks: NextGenTask[] = [];
      for (const task of phaseTasks) {
        const taskId = allocId(task.displayId ?? task.id, 'T');
        const ownerId = ensurePerson(task.ownerRef ?? bucket.ownerRef, 'engineering');
        const state = mapTaskState(task.state);
        const plannedDate = coerceValidDate(task.plannedDate) ?? (resolvedPlan ? currentPlan : undefined);
        const actualDate = coerceValidDate(task.actualDate);
        const mutable = {
          id: taskId,
          phaseId,
          requirementId: bucket.id,
          title: task.title.trim() || taskId,
          state,
          ...(plannedDate ? { plannedDate } : {}),
          ...(actualDate ? { actualDate } : {}),
          ownerIds: ownerId ? [ownerId] : [],
          dependsOn: [] as string[],
          relatedDocumentIds: [] as string[],
          evidenceIds: [] as string[],
          agentActivityIds: [] as string[]
        };
        taskMutableById.set(taskId, mutable);
        projectedTaskByRawId.set(task.id, { id: taskId, requirementId: bucket.id, phaseId, phaseKind: kind });
        if (task.displayId) {
          projectedTaskByRawId.set(task.displayId, { id: taskId, requirementId: bucket.id, phaseId, phaseKind: kind });
        }
        entityIdMap[task.id] = Object.freeze({ kind: 'task', id: taskId, requirementId: bucket.id });
        if (task.displayId) entityIdMap[task.displayId] = entityIdMap[task.id];
        if (!primaryTaskByReq.has(bucket.id)) primaryTaskByReq.set(bucket.id, taskId);
        if (kind === 'verification' && !verificationTaskByReq.has(bucket.id)) {
          verificationTaskByReq.set(bucket.id, { taskId, phaseId });
        }
        taskIds.push(taskId);
        builtTasks.push(mutable as unknown as NextGenTask);
      }

      const phasePlannedDates = builtTasks.map(t => t.plannedDate).filter((d): d is string => Boolean(d)).sort();
      const phaseActualDates = builtTasks.map(t => t.actualDate).filter((d): d is string => Boolean(d)).sort();
      const phasePlannedEnd = phasePlannedDates.at(-1) ?? (resolvedPlan ? currentPlan : undefined);
      const phasePlannedStart = phasePlannedDates[0] ?? (phasePlannedEnd ? addDays(phasePlannedEnd, -3) : undefined);
      const phaseActualEnd = phaseActualDates.at(-1) ?? bucket.actualDate;
      const phaseActualStart = phaseActualDates[0];

      const phaseState =
        builtTasks.length > 0
          ? inferPhaseState(builtTasks, bucket.lifecycle === 'completed')
          : bucket.lifecycle === 'completed'
            ? 'done'
            : 'current';

      phases.push({
        id: phaseId,
        requirementId: bucket.id,
        title: PHASE_TITLES[kind],
        kind,
        state: phaseState,
        ...(phasePlannedEnd ? { plannedDate: phasePlannedEnd } : {}),
        ...(phaseActualEnd && phaseState === 'done' ? { actualDate: phaseActualEnd } : {}),
        ...(phasePlannedStart && phasePlannedEnd
          ? { plannedWindow: { start: phasePlannedStart <= phasePlannedEnd ? phasePlannedStart : phasePlannedEnd, end: phasePlannedEnd } }
          : {}),
        ...(phaseActualStart && phaseActualEnd && phaseActualStart <= phaseActualEnd
          ? { actualWindow: { start: phaseActualStart, end: phaseActualEnd } }
          : phaseActualStart
            ? { actualWindow: { start: phaseActualStart } }
            : {}),
        taskIds
      });
    }

    reqShells.push({
      bucket,
      originalPlan,
      currentPlan,
      coverage: limitations.length > 0 ? 'partial' : 'complete',
      limitations,
      phases
    });
  }

  // Link direct relations & multi-hop chains to tasks
  for (const rel of snapshot.relations) {
    if (!rel.toId) continue;
    const fromTask = projectedTaskByRawId.get(rel.fromId);
    const toTask = projectedTaskByRawId.get(rel.toId);
    if (fromTask && !toTask) linkedTaskByEntity.set(rel.toId, fromTask.id);
    if (toTask && !fromTask) linkedTaskByEntity.set(rel.fromId, toTask.id);
  }
  for (const chain of snapshot.chains) {
    for (const hop of chain.hops) {
      const toTask = projectedTaskByRawId.get(hop.toId);
      if (toTask && !linkedTaskByEntity.has(chain.fromId)) {
        linkedTaskByEntity.set(chain.fromId, toTask.id);
        break;
      }
      const fromTask = projectedTaskByRawId.get(hop.fromId);
      if (fromTask && !linkedTaskByEntity.has(chain.toId)) {
        linkedTaskByEntity.set(chain.toId, fromTask.id);
        break;
      }
    }
  }

  const resolveAnchor = (rawId: string): { requirementId?: string; taskId?: string } => {
    const directTaskId = linkedTaskByEntity.get(rawId);
    if (directTaskId) {
      const task = taskMutableById.get(directTaskId);
      if (task) return { requirementId: task.requirementId, taskId: task.id };
    }
    const directReqId = linkedReqByEntity.get(rawId);
    if (directReqId) {
      return { requirementId: directReqId, taskId: primaryTaskByReq.get(directReqId) };
    }
    return {};
  };

  // 5) Documents, Events, Evidence, TestSources, Edges
  const documents: NextGenDocument[] = [];
  const events: NextGenEvent[] = [];
  const evidence: NextGenEvidence[] = [];
  const testSourcesByName = new Map<string, NextGenTestSource>();
  const edges: NextGenEdge[] = [];
  const edgeDedup = new Set<string>();
  let edgeSeq = 0;

  const pushEdge = (from: string | undefined, to: string | undefined, kind: string, label?: string): void => {
    if (!from || !to || from === to) return;
    if (!usedIds.has(from) || !usedIds.has(to)) return;
    const key = `${from}|${to}|${kind}`;
    if (edgeDedup.has(key)) return;
    edgeDedup.add(key);
    edgeSeq += 1;
    edges.push(
      Object.freeze({
        id: `EDGE-${String(edgeSeq).padStart(4, '0')}`,
        from,
        to,
        kind,
        ...(label ? { label } : {})
      })
    );
  };

  for (const shell of reqShells) {
    const sysKey = shell.bucket.groupKey ?? shell.bucket.sourceInstanceId;
    if (sysKey) {
      const sysId = ensureSystem(sysKey, sysKey, 'requirement-platform');
      pushEdge(shell.bucket.id, sysId, 'uses-system', '来源系统');
    }
  }

  // 5a) Code Activities (GitLab / GitHub / Confluence / Mattermost)
  for (const code of snapshot.codeActivities) {
    if (quarantinedSet.has(code.groupKey) || isMutedSource(code.source.sourceInstanceId)) continue;
    const sysId = ensureSystem(code.source.sourceInstanceId, code.source.sourceInstanceId, code.source.resourceType);
    ensurePerson(code.authorRef, 'engineering');
    const anchor = resolveAnchor(code.id);
    const at = coerceValidInstant(code.mergedAt, observedAt) ?? observedAt;
    const displayTitle = (code.title ?? code.message ?? code.branch ?? code.source.externalId).trim();

    if (isDocumentCodeActivity(code)) {
      const docId = allocId(`DOC-${code.source.externalId}`, 'DOC');
      const links: string[] = [];
      if (anchor.requirementId) links.push(anchor.requirementId);
      if (anchor.taskId) links.push(anchor.taskId);
      documents.push(
        Object.freeze({
          id: docId,
          title: displayTitle || docId,
          kind: 'confluence',
          version: code.source.revision ?? 'v1',
          updatedAt: at,
          links: Object.freeze([...new Set(links)])
        })
      );
      if (anchor.taskId) {
        const task = taskMutableById.get(anchor.taskId);
        if (task && !task.relatedDocumentIds.includes(docId)) task.relatedDocumentIds.push(docId);
      }
      if (anchor.requirementId) {
        entityIdMap[code.id] = Object.freeze({ kind: 'document', id: docId, requirementId: anchor.requirementId });
        pushEdge(anchor.requirementId, docId, 'references-document', '关联文档');
      }
      continue;
    }

    const eventType = isDiscussionCodeActivity(code) ? 'discussion' : 'code-activity';
    const eventId = allocId(`EV-${code.source.sourceInstanceId}-${code.source.externalId}`, 'EV');
    const labelPrefix = code.branch ? `[${code.branch}] ` : '';
    events.push(
      Object.freeze({
        id: eventId,
        type: eventType,
        label: `${labelPrefix}${displayTitle || code.source.externalId}`,
        at,
        ...(anchor.requirementId ? { requirementId: anchor.requirementId } : {}),
        ...(anchor.taskId ? { objectId: anchor.taskId } : anchor.requirementId ? { objectId: anchor.requirementId } : {}),
        source: code.source.sourceInstanceId
      })
    );

    if (anchor.requirementId) {
      entityIdMap[code.id] = Object.freeze({ kind: 'event', id: eventId, requirementId: anchor.requirementId });
      pushEdge(anchor.requirementId, sysId, 'uses-system');
      if (anchor.taskId) {
        pushEdge(anchor.taskId, eventId, eventType === 'discussion' ? 'discussed-in' : 'implemented-by');
      }
      if (eventType === 'code-activity') {
        const evidId = allocId(`EVID-CODE-${code.source.externalId}`, 'EVID');
        const ownerTask = anchor.taskId ? taskMutableById.get(anchor.taskId) : undefined;
        evidence.push(
          Object.freeze({
            id: evidId,
            requirementId: anchor.requirementId,
            ...(ownerTask ? { taskId: ownerTask.id, nodeId: ownerTask.id } : {}),
            label: `${code.source.resourceType}: ${displayTitle || code.source.externalId}`,
            observedAt: at,
            source: code.source.sourceInstanceId
          })
        );
        if (ownerTask && !ownerTask.evidenceIds.includes(evidId)) {
          ownerTask.evidenceIds.push(evidId);
        }
      }
    }
  }

  // 5b) Delivery Records (Jenkins builds / deployments)
  // Emitted as `delivery-build` events + linked evidence rather than immutable
  // `testSources`/`verificationRuns`, so fail-closed revocation purge, scope
  // edits, and adapter rollbacks never deadlock NextGen's monotonic test feed check.
  for (const delivery of snapshot.deliveryRecords) {
    if (quarantinedSet.has(delivery.groupKey) || isMutedSource(delivery.source.sourceInstanceId)) continue;
    const sysId = ensureSystem(delivery.source.sourceInstanceId, delivery.source.sourceInstanceId, 'ci-cd');
    const anchor = resolveAnchor(delivery.id);
    const at = coerceValidInstant(delivery.observedAt, observedAt) ?? observedAt;
    const verifyAnchor = anchor.requirementId ? verificationTaskByReq.get(anchor.requirementId) : undefined;
    const targetTask =
      (anchor.taskId ? taskMutableById.get(anchor.taskId) : undefined) ??
      (verifyAnchor ? taskMutableById.get(verifyAnchor.taskId) : undefined);

    const eventId = allocId(`EV-DEL-${delivery.source.sourceInstanceId}-${delivery.source.externalId}`, 'EV');
    const envLabel = delivery.environment ? `[${delivery.environment}] ` : '';
    const statusLabel = delivery.status ? ` (${delivery.status})` : '';
    const deliveryTitle = `${delivery.jobName} #${delivery.source.externalId}`.trim();
    const buildVersion = delivery.buildParams?.version ?? delivery.commitSha?.slice(0, 8);

    events.push(
      Object.freeze({
        id: eventId,
        type: 'delivery-build',
        label: `${envLabel}${deliveryTitle}${statusLabel}`,
        at,
        ...(anchor.requirementId ? { requirementId: anchor.requirementId } : {}),
        ...(targetTask
          ? { objectId: targetTask.id }
          : anchor.requirementId
            ? { objectId: anchor.requirementId }
            : {}),
        source: delivery.source.sourceInstanceId,
        ...(delivery.environment ? { environment: delivery.environment } : {}),
        ...(buildVersion ? { version: buildVersion } : {})
      })
    );

    if (anchor.requirementId) {
      entityIdMap[delivery.id] = Object.freeze({ kind: 'event', id: eventId, requirementId: anchor.requirementId });
      pushEdge(anchor.requirementId, sysId, 'uses-system', '交付流水线');
      const evidId = allocId(`EVID-DEL-${delivery.source.externalId}`, 'EVID');
      evidence.push(
        Object.freeze({
          id: evidId,
          requirementId: anchor.requirementId,
          ...(targetTask ? { taskId: targetTask.id, nodeId: targetTask.id } : {}),
          label: `${envLabel}${deliveryTitle}${statusLabel}`,
          observedAt: at,
          source: delivery.source.sourceInstanceId
        })
      );
      if (targetTask && !targetTask.evidenceIds.includes(evidId)) {
        targetTask.evidenceIds.push(evidId);
      }
      if (targetTask) {
        pushEdge(targetTask.id, eventId, 'verified-by');
      }
    }
  }

  // 5c) Cross-entity Resolved Relations -> Edges & Explicit Candidate Relations
  const candidateRelations: NextGenCandidateRelation[] = [];
  for (const rel of snapshot.relations) {
    if (rel.status === 'candidate') {
      const fromMapped = entityIdMap[rel.fromId];
      const candidates = rel.candidateTargetIds ?? [];
      for (const candId of candidates) {
        const toMapped = entityIdMap[candId];
        candidateRelations.push(
          Object.freeze({
            id: `${rel.relationId}:${candId}`,
            fromId: fromMapped?.id ?? rel.fromId,
            toId: toMapped?.id ?? candId,
            relationType: rel.relationType,
            reason: `歧义匹配 (${rel.matchMode}: "${rel.rawValue}")，需人工确认`,
            groupKey: rel.ruleId
          })
        );
      }
      continue;
    }
    if (!rel.toId) continue;
    const fromMapped = entityIdMap[rel.fromId];
    const toMapped = entityIdMap[rel.toId];
    if (fromMapped && toMapped && fromMapped.id !== toMapped.id) {
      pushEdge(fromMapped.id, toMapped.id, rel.relationType, rel.ruleId);
    }
  }

  // 6) Finalize Requirements
  const requirements: NextGenRequirement[] = reqShells.map(shell => {
    const phases: NextGenPhase[] = shell.phases.map(p => {
      const tasks: NextGenTask[] = p.taskIds.map(tid => {
        const m = taskMutableById.get(tid)!;
        return Object.freeze({
          id: m.id,
          phaseId: m.phaseId,
          requirementId: m.requirementId,
          title: m.title,
          state: m.state,
          ...(m.plannedDate ? { plannedDate: m.plannedDate } : {}),
          ...(m.actualDate ? { actualDate: m.actualDate } : {}),
          ownerIds: Object.freeze([...new Set(m.ownerIds)]),
          dependsOn: Object.freeze([...new Set(m.dependsOn)]),
          relatedDocumentIds: Object.freeze([...new Set(m.relatedDocumentIds)]),
          evidenceIds: Object.freeze([...new Set(m.evidenceIds)]),
          agentActivityIds: Object.freeze([...new Set(m.agentActivityIds)])
        });
      });
      return Object.freeze({
        id: p.id,
        requirementId: p.requirementId,
        title: p.title,
        kind: p.kind,
        state: p.state,
        ...(p.plannedWindow ? { plannedWindow: Object.freeze(p.plannedWindow) } : {}),
        ...(p.actualWindow ? { actualWindow: Object.freeze(p.actualWindow) } : {}),
        ...(p.plannedDate ? { plannedDate: p.plannedDate } : {}),
        ...(p.actualDate ? { actualDate: p.actualDate } : {}),
        tasks: Object.freeze(tasks)
      });
    });

    const nextPhase = phases.find(p => p.state === 'next' || p.state === 'current');
    const nextNode = nextPhase
      ? Object.freeze({
          id: nextPhase.id,
          title: nextPhase.title,
          ...(nextPhase.plannedDate ? { plannedDate: nextPhase.plannedDate } : {}),
          state: nextPhase.state
        })
      : null;

    const priorHist = options.priorScheduleHistory?.get(shell.bucket.id);
    let originalPlan = shell.originalPlan;
    const currentPlan = shell.currentPlan;
    let changes: readonly NextGenChange[] = Object.freeze([]);
    if (priorHist && parseNextGenDate(priorHist.originalPlan) && parseNextGenDate(priorHist.currentPlan)) {
      originalPlan = priorHist.originalPlan;
      if (currentPlan !== priorHist.currentPlan) {
        const nextIdx = priorHist.changes.length + 1;
        const sourceName = shell.bucket.sourceInstanceId ?? 'enterprise-adapter';
        const change: NextGenChange = Object.freeze({
          prior: priorHist.currentPlan,
          next: currentPlan,
          occurredAt: observedAt,
          basis: Object.freeze({
            id: `ENT-${shell.bucket.id}-R${nextIdx}`,
            label: `来源 ${sourceName} 观察到计划日变更 ${priorHist.currentPlan} → ${currentPlan}`,
            observedAt,
            source: sourceName,
            version: Math.max(1, Math.floor(options.sourceRevision))
          })
        });
        changes = Object.freeze([...priorHist.changes, change]);
      } else {
        changes = Object.freeze([...priorHist.changes]);
      }
    }

    return Object.freeze({
      id: shell.bucket.id,
      title: shell.bucket.title,
      lifecycle: shell.bucket.lifecycle,
      coverage: shell.coverage,
      limitations: Object.freeze(shell.limitations),
      originalPlan,
      currentPlan,
      scheduleCoverage: shell.limitations.length > 0 ? ('partial' as const) : ('complete' as const),
      changes,
      nextNode,
      phases: Object.freeze(phases)
    });
  });

  // 7) Enterprise Calendar Days (statutory holiday / workday only; freeze/release windows stay in custom layers)
  const calDaysByDate = new Map<string, NextGenCalendarDay>();
  for (const cal of calendars) {
    for (const day of cal.days) {
      if (day.kind !== 'holiday' && day.kind !== 'workday') continue;
      const validDate = parseNextGenDate(day.date);
      if (!validDate || calDaysByDate.has(validDate)) continue;
      calDaysByDate.set(
        validDate,
        Object.freeze({
          date: validDate,
          kind: day.kind,
          label: day.label.trim() || (day.kind === 'holiday' ? '休' : '班')
        })
      );
    }
  }
  const calendar = [...calDaysByDate.values()].sort((a, b) => a.date.localeCompare(b.date));

  // 8) Project Custom Workbench Layers -> Equal-Citizen NextGenMapLayer[]
  const reqTasksByReqId = new Map<string, string[]>();
  for (const r of requirements) {
    reqTasksByReqId.set(
      r.id,
      r.phases.flatMap(p => p.tasks.map(t => t.id))
    );
  }
  const seenLayerIds = new Set<string>();
  const mapLayers: NextGenMapLayer[] = [];
  for (const [index, layer] of projectedLayers.entries()) {
    if (!layer.visible) continue;
    let id = slugifyLayerId(layer.layerId, index);
    let suffix = 2;
    while (seenLayerIds.has(id)) {
      id = `${id.slice(0, 74)}-${suffix++}`;
    }
    seenLayerIds.add(id);

    const targets: Array<{
      requirementId: string;
      kind: 'task' | 'document' | 'event' | 'evidence' | 'activity';
      id: string;
    }> = [];
    const targetDedup = new Set<string>();
    const addTarget = (
      requirementId: string,
      kind: 'task' | 'document' | 'event' | 'evidence' | 'activity',
      targetId: string
    ) => {
      if (!requirementId) return;
      const key = `${requirementId}|${kind}|${targetId}`;
      if (targetDedup.has(key)) return;
      targetDedup.add(key);
      targets.push(Object.freeze({ requirementId, kind, id: targetId }));
    };

    for (const item of layer.items) {
      const mapped = entityIdMap[item.id] ?? (item.displayId ? entityIdMap[item.displayId] : undefined);
      if (!mapped) continue;
      if (mapped.kind === 'requirement') {
        const reqTasks = reqTasksByReqId.get(mapped.id) ?? [];
        for (const tid of reqTasks) addTarget(mapped.id, 'task', tid);
      } else {
        addTarget(mapped.requirementId, mapped.kind, mapped.id);
      }
    }

    mapLayers.push(
      Object.freeze({
        id,
        label: layer.title.trim() || id,
        targets: Object.freeze(targets)
      })
    );
  }

  const freshSources: string[] = [];
  const staleSources: Array<{ source: string; lastObservedAt?: string; reason: string }> = [];
  if (options.sourceHealth && options.sourceHealth.length > 0) {
    for (const h of options.sourceHealth) {
      if (h.status === 'stale') {
        staleSources.push(
          Object.freeze({
            source: h.source,
            ...(h.lastObservedAt ? { lastObservedAt: h.lastObservedAt } : {}),
            reason: h.reason?.trim() || '来源暂时不可用，保留历史已提交事实'
          })
        );
      } else if (h.status === 'fresh') {
        freshSources.push(h.source);
      }
    }
  } else {
    const observedSources = new Set<string>();
    for (const r of snapshot.requirements) observedSources.add(r.source.sourceInstanceId);
    for (const t of snapshot.tasks) observedSources.add(t.source.sourceInstanceId);
    for (const c of snapshot.codeActivities) observedSources.add(c.source.sourceInstanceId);
    for (const d of snapshot.deliveryRecords) observedSources.add(d.source.sourceInstanceId);
    freshSources.push(...[...observedSources].sort());
  }

  const dataQuality: NextGenDataQuality = Object.freeze({
    freshSources: Object.freeze(freshSources),
    staleSources: Object.freeze(staleSources),
    quarantinedGroups: Object.freeze(
      (options.quarantinedGroups ?? []).map(q =>
        Object.freeze({
          groupKey: q.groupKey,
          reason: q.reason,
          ...(q.feedbackId ? { feedbackId: q.feedbackId } : {}),
          ...(q.quarantinedAt ? { quarantinedAt: q.quarantinedAt } : {})
        })
      )
    )
  });

  const nextGenSnapshot: NextGenSourceSnapshot = Object.freeze({
    schema: 'worknerve.nextgen.source.v1',
    sourceRevision: Math.max(1, Math.floor(options.sourceRevision)),
    observedAt,
    businessTimeZone: timeZone,
    ...(calendar.length > 0 ? { calendar: Object.freeze(calendar) } : {}),
    ...(testSourcesByName.size > 0
      ? { testSources: Object.freeze([...testSourcesByName.values()].sort((a, b) => a.source.localeCompare(b.source))) }
      : {}),
    requirements: Object.freeze(requirements),
    ...(standaloneTasks.length > 0 ? { standaloneTasks: Object.freeze(standaloneTasks) } : {}),
    people: Object.freeze([...peopleByRef.values()]),
    documents: Object.freeze(documents),
    systems: Object.freeze([...systemsByKey.values()]),
    events: Object.freeze(events),
    evidence: Object.freeze(evidence),
    agentActivities: Object.freeze([]),
    edges: Object.freeze(edges),
    dataQuality,
    ...(candidateRelations.length > 0 ? { candidateRelations: Object.freeze(candidateRelations) } : {}),
    ...(Object.keys(provenance).length > 0 ? { provenance: Object.freeze(provenance) } : {}),
    ...(options.hostArtifacts && options.hostArtifacts.length > 0
      ? { hostArtifacts: Object.freeze(options.hostArtifacts) }
      : {})
  });

  return Object.freeze({
    snapshot: nextGenSnapshot,
    mapLayers: Object.freeze(mapLayers),
    ...(viewerPersonId ? { viewerPersonId } : {}),
    entityIdMap: Object.freeze(entityIdMap)
  });
}
