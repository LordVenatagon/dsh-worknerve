// Pure deterministic Enterprise-Adapter -> NextGen Workspace projector.
// Translates an ALREADY-AUTHORIZED CorrelationSnapshot + CalendarCandidates +
// ProjectedLayerViews into a strictly valid NextGenSourceSnapshot and
// equal-citizen NextGenMapLayer[] for the NextGen business map workbench.
// Zero I/O, zero Node builtins, zero privilege escalation, zero fabricated
// delivery commitments or enterprise relations.

import type {
  CalendarCandidate,
  CalendarDayKind,
  CodeActivityCandidate,
  DiscussionCandidate,
  DocumentCandidate,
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
  NextGenNotice,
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

export type ProjectableCorrelationSnapshot = Omit<CorrelationSnapshot, 'documents' | 'discussions'> &
  Readonly<{
    documents?: readonly DocumentCandidate[];
    discussions?: readonly DiscussionCandidate[];
  }>;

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
  /** Optional per-target seen revision receipts (`targetKey -> seenRevision`) for honest unread tracking. */
  seenReceipts?: ReadonlyMap<string, number>;
}>;

export type EnterpriseClockSkewWarning = Readonly<{
  source: string;
  aheadMs: number;
  aheadMinutes: number;
  rawObservedAt: string;
  upstreamObservedAt: string;
  message: string;
}>;

export type EnterpriseNextGenProjection = Readonly<{
  snapshot: NextGenSourceSnapshot;
  mapLayers: readonly NextGenMapLayer[];
  viewerPersonId?: string;
  clockSkewWarnings?: readonly EnterpriseClockSkewWarning[];
  unread?: readonly NextGenNotice[];
  unreadCount?: number;
  pinnedTargetIds?: readonly string[];
  highlightedTaskTypes?: readonly string[];
  focusedScopeTargets?: readonly string[];
  entityIdMap: Readonly<
    Record<
      string,
      Readonly<{ kind: 'requirement' | 'task' | 'document' | 'event' | 'evidence'; id: string; requirementId: string }>
    >
  >;
}>;

const CLOCK_SKEW_THRESHOLD_MS = 60_000;
const FREEZE_LABEL_RE = /(?:封网|封版|禁发|freeze)/i;
const RELEASE_WINDOW_LABEL_RE = /(?:发布窗口|发版窗口|可发版|release[\s_-]*window|release)/i;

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

// Backwards-compatible legacy fallback strictly by explicit `resourceType` (ZERO vendor-name string sniffing).
function isLegacyDocumentCodeActivity(code: CodeActivityCandidate): boolean {
  return code.source.resourceType === 'wiki.page' || code.source.resourceType === 'confluence.page';
}

function isLegacyDiscussionCodeActivity(code: CodeActivityCandidate): boolean {
  return code.source.resourceType === 'chat.message' || code.source.resourceType === 'mattermost.post';
}

function deriveDocumentKind(resourceType: string): string {
  const prefix = resourceType.split('.')[0]?.trim().toLowerCase();
  if (!prefix || prefix === 'work' || prefix === 'wiki') return 'document';
  return prefix;
}

function formatDocumentVersion(raw: string | undefined): string {
  if (!raw || raw.trim().length === 0) return 'v1';
  const trimmed = raw.trim();
  return /^\d+$/.test(trimmed) ? `v${trimmed}` : trimmed;
}

function parseNumericVersion(raw: string | undefined, fallback = 1): number {
  if (!raw) return fallback;
  const m = /(\d+)/.exec(raw);
  if (!m) return fallback;
  const n = Number(m[1]);
  return Number.isSafeInteger(n) && n >= 1 ? n : fallback;
}

function calendarKindPrecedence(kind: CalendarDayKind): number {
  switch (kind) {
    case 'freeze':
      return 4;
    case 'release-window':
      return 3;
    case 'workday':
      return 2;
    case 'holiday':
      return 1;
  }
}

function mapCalendarDayToNextGen(
  validDate: string,
  kind: CalendarDayKind,
  rawLabel: string
): NextGenCalendarDay {
  const trimmed = rawLabel.trim();
  if (kind === 'freeze') {
    const label = trimmed
      ? (FREEZE_LABEL_RE.test(trimmed) ? trimmed : `封网 · ${trimmed}`)
      : '封网期';
    return Object.freeze({ date: validDate, kind: 'holiday', label });
  }
  if (kind === 'release-window') {
    const label = trimmed
      ? (RELEASE_WINDOW_LABEL_RE.test(trimmed) ? trimmed : `发布窗口 · ${trimmed}`)
      : '发布窗口';
    return Object.freeze({ date: validDate, kind: 'workday', label });
  }
  if (kind === 'workday') {
    return Object.freeze({ date: validDate, kind: 'workday', label: trimmed || '班' });
  }
  return Object.freeze({ date: validDate, kind: 'holiday', label: trimmed || '休' });
}

export function projectEnterpriseToNextGen(
  snapshot: ProjectableCorrelationSnapshot,
  calendars: readonly CalendarCandidate[],
  projectedLayers: readonly ProjectedLayerView[],
  options: ProjectEnterpriseToNextGenOptions
): EnterpriseNextGenProjection {
  const snapshotDocuments = snapshot.documents ?? [];
  const snapshotDiscussions = snapshot.discussions ?? [];
  const quarantinedSet = new Set((options.quarantinedGroups ?? []).map(q => q.groupKey));
  const perceptionRules = options.personalPerceptionRules ?? [];

  // PER-002: All 5 personal perception rule kinds
  const mutedSources = new Set(
    perceptionRules
      .filter(r => r.kind === 'mute-source' && r.target.trim().length > 0)
      .map(r => r.target.trim().toLowerCase())
  );
  const labelAliases = new Map<string, string>();
  const pinnedTargetsLower = new Set<string>();
  const highlightTaskTypes = new Map<string, string>();
  const focusFilterTargets: string[] = [];

  for (const r of perceptionRules) {
    const targetTrim = r.target.trim();
    if (!targetTrim) continue;
    if (r.kind === 'label-alias' && r.value && r.value.trim().length > 0) {
      labelAliases.set(targetTrim, r.value.trim());
      labelAliases.set(targetTrim.toLowerCase(), r.value.trim());
    } else if (r.kind === 'pin-target') {
      pinnedTargetsLower.add(targetTrim.toLowerCase());
    } else if (r.kind === 'highlight-task-type') {
      highlightTaskTypes.set(
        targetTrim.toLowerCase(),
        r.value && r.value.trim().length > 0 ? r.value.trim() : targetTrim
      );
    } else if (r.kind === 'focus-filter') {
      focusFilterTargets.push(targetTrim.toLowerCase());
    }
  }

  const isMutedSource = (sourceInstanceId: string | undefined): boolean =>
    Boolean(sourceInstanceId && mutedSources.has(sourceInstanceId.trim().toLowerCase()));

  const resolveAlias = (candidates: readonly (string | undefined)[], fallbackTitle: string): string => {
    for (const key of candidates) {
      if (!key) continue;
      const exactHit = labelAliases.get(key.trim());
      if (exactHit) return exactHit;
      const lowerHit = labelAliases.get(key.trim().toLowerCase());
      if (lowerHit) return lowerHit;
    }
    return fallbackTitle;
  };

  const isPinnedKey = (...candidates: readonly (string | undefined)[]): boolean =>
    candidates.some(c => Boolean(c && pinnedTargetsLower.has(c.trim().toLowerCase())));

  const matchHighlightTaskType = (
    taskType: string | undefined,
    entityKind?: string
  ): string | undefined => {
    if (highlightTaskTypes.size === 0) return undefined;
    if (taskType) {
      const hit = highlightTaskTypes.get(taskType.trim().toLowerCase());
      if (hit) return hit;
    }
    if (entityKind) {
      const shortKind = entityKind.replace(/^work\./, '').toLowerCase();
      const hit = highlightTaskTypes.get(shortKind) ?? highlightTaskTypes.get(entityKind.toLowerCase());
      if (hit) return hit;
    }
    return undefined;
  };

  const matchesFocusFilter = (tokens: readonly (string | undefined)[]): boolean => {
    if (focusFilterTargets.length === 0) return false;
    const corpus = tokens
      .filter((t): t is string => Boolean(t && t.trim().length > 0))
      .map(t => t.trim().toLowerCase());
    if (corpus.length === 0) return false;
    return focusFilterTargets.some(needle => corpus.some(hay => hay === needle || hay.includes(needle)));
  };

  const getCandidateGroupKey = (
    explicitGroupKey: string | undefined,
    rawMeta: Readonly<Record<string, unknown>> | undefined
  ): string | undefined => {
    if (explicitGroupKey && explicitGroupKey.trim().length > 0) return explicitGroupKey.trim();
    const metaGroup = rawMeta?.groupKey;
    return typeof metaGroup === 'string' && metaGroup.trim().length > 0 ? metaGroup.trim() : undefined;
  };

  const timeZone = isValidNextGenTimeZone(options.businessTimeZone) ?? 'Asia/Singapore';
  const rawObserved = parseNextGenInstant(options.observedAt) ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const rawObservedMs = Date.parse(rawObserved);
  let maxMs = rawObservedMs;
  const skewBySource = new Map<string, { aheadMs: number; upstreamObservedAt: string }>();
  const skewedEntitySourceById = new Map<string, string>();

  const observeUpstreamInstant = (
    entityId: string,
    sourceInstanceId: string,
    rawInstant: string | undefined
  ): void => {
    const parsed = parseNextGenInstant(rawInstant);
    if (!parsed) return;
    const instantMs = Date.parse(parsed);
    if (instantMs > maxMs) maxMs = instantMs;
    const aheadMs = instantMs - rawObservedMs;
    if (aheadMs > CLOCK_SKEW_THRESHOLD_MS) {
      skewedEntitySourceById.set(entityId, sourceInstanceId);
      const prev = skewBySource.get(sourceInstanceId);
      if (!prev || aheadMs > prev.aheadMs) {
        skewBySource.set(sourceInstanceId, { aheadMs, upstreamObservedAt: parsed });
      }
    }
  };

  for (const doc of snapshotDocuments) {
    const gk = getCandidateGroupKey(doc.groupKey, doc.rawMeta);
    if ((gk && quarantinedSet.has(gk)) || isMutedSource(doc.sourceInstanceId)) continue;
    observeUpstreamInstant(doc.entityId, doc.sourceInstanceId, doc.updatedAt);
  }
  for (const disc of snapshotDiscussions) {
    const gk = getCandidateGroupKey(disc.groupKey, disc.rawMeta);
    if ((gk && quarantinedSet.has(gk)) || isMutedSource(disc.sourceInstanceId)) continue;
    observeUpstreamInstant(disc.entityId, disc.sourceInstanceId, disc.occurredAt);
  }
  for (const c of snapshot.codeActivities) {
    if (quarantinedSet.has(c.groupKey) || isMutedSource(c.source.sourceInstanceId)) continue;
    observeUpstreamInstant(c.id, c.source.sourceInstanceId, c.mergedAt);
  }
  for (const d of snapshot.deliveryRecords) {
    if (quarantinedSet.has(d.groupKey) || isMutedSource(d.source.sourceInstanceId)) continue;
    observeUpstreamInstant(d.id, d.source.sourceInstanceId, d.observedAt);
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

  const clockSkewMessageBySource = new Map<string, string>();
  const clockSkewWarnings: EnterpriseClockSkewWarning[] = [];
  for (const [src, info] of [...skewBySource.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const aheadMinutes = Math.max(1, Math.round(info.aheadMs / 60_000));
    const message = `时钟偏差提示：来源 ${src} 上报时间超前本机时钟约 ${aheadMinutes} 分钟，已保留原事件顺序并标明偏差`;
    clockSkewMessageBySource.set(src, message);
    clockSkewWarnings.push(
      Object.freeze({
        source: src,
        aheadMs: info.aheadMs,
        aheadMinutes,
        rawObservedAt: rawObserved,
        upstreamObservedAt: info.upstreamObservedAt,
        message
      })
    );
  }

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

  const provenance: Record<string, NextGenFieldProvenance> = {};
  const recordProvenance = (
    key: string,
    source: string,
    at: string,
    authoritative: boolean,
    conflict?: string
  ): void => {
    provenance[key] = Object.freeze({
      source,
      observedAt: at,
      ...(options.ruleVersion ? { ruleVersion: options.ruleVersion } : {}),
      authoritative,
      ...(conflict ? { conflict } : {})
    });
  };

  for (const warn of clockSkewWarnings) {
    recordProvenance(
      `clockSkew:${warn.source}`,
      warn.source,
      warn.upstreamObservedAt,
      false,
      warn.message
    );
  }

  const matchedPinnedTargetIds = new Set<string>();
  const matchedHighlightedTaskTypes = new Set<string>();
  const matchedFocusScopeIds = new Set<string>();
  const pinnedLayerTargets: Array<{ requirementId: string; kind: 'task' | 'document' | 'event' | 'evidence' | 'activity'; id: string }> = [];
  const highlightLayerTargets: Array<{ requirementId: string; kind: 'task' | 'document' | 'event' | 'evidence' | 'activity'; id: string }> = [];
  const focusLayerTargets: Array<{ requirementId: string; kind: 'task' | 'document' | 'event' | 'evidence' | 'activity'; id: string }> = [];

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
    pinned: boolean;
    focused: boolean;
    tasks: TaskCandidate[];
  }> = [];

  for (const req of snapshot.requirements) {
    if (quarantinedSet.has(req.groupKey) || isMutedSource(req.source.sourceInstanceId)) continue;
    const id = allocId(req.displayId ?? req.id, 'REQ');
    reqIdByLookup.set(req.id, id);
    reqIdByLookup.set(id, id);
    if (req.displayId) reqIdByLookup.set(req.displayId, id);
    reqIdByLookup.set(req.source.externalId, id);
    entityIdMap[req.id] = Object.freeze({ kind: 'requirement', id, requirementId: id });
    if (req.displayId) entityIdMap[req.displayId] = entityIdMap[req.id];
    ensurePerson(req.ownerRef, 'product');
    ensureSystem(req.groupKey || req.source.sourceInstanceId, req.groupKey || req.source.sourceInstanceId, 'requirement-platform');
    const title = resolveAlias([id, req.id, req.displayId, req.source.externalId], req.title.trim() || id);
    const pinned = isPinnedKey(id, req.id, req.displayId, req.source.externalId);
    const focused = matchesFocusFilter([
      id,
      req.id,
      req.displayId,
      req.title,
      title,
      req.groupKey,
      req.source.sourceInstanceId,
      req.ownerRef
    ]);
    if (pinned) {
      matchedPinnedTargetIds.add(id);
      recordProvenance(`${id}.pinned`, 'personal-perception', observedAt, false);
    }
    if (focused) {
      matchedFocusScopeIds.add(id);
      recordProvenance(`${id}.focusedScope`, 'personal-perception', observedAt, false);
    }
    const validReqPlannedDate = coerceValidDate(req.plannedDate);
    recordProvenance(`${id}.title`, req.source.sourceInstanceId, observedAt, true);
    if (req.state.completion === 'unknown') {
      recordProvenance(
        `${id}.state`,
        req.source.sourceInstanceId,
        observedAt,
        false,
        `来源状态未识别（${req.state.sourceState ?? 'unknown'}），保留未知状态`
      );
    } else {
      recordProvenance(`${id}.state`, req.source.sourceInstanceId, observedAt, true);
    }
    if (validReqPlannedDate) recordProvenance(`${id}.plannedDate`, req.source.sourceInstanceId, observedAt, true);
    projectedReqOrder.push({
      raw: req,
      id,
      title,
      lifecycle: req.state.completion === 'complete' ? 'completed' : 'active',
      plannedDate: validReqPlannedDate,
      actualDate: coerceValidDate(req.actualDate),
      ownerRef: req.ownerRef,
      sourceInstanceId: req.source.sourceInstanceId,
      groupKey: req.groupKey,
      pinned,
      focused,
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

  // Assign tasks to requirements or preserve natively as first-class standaloneTasks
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

  const pendingHighlightEvents: Array<{
    eventIdPreferred: string;
    label: string;
    requirementId?: string;
    objectId?: string;
  }> = [];

  const standaloneWithRank: Array<{ item: NextGenStandaloneTask; rank: number; index: number }> = [];
  for (const [idx, task] of rawStandaloneTasks.entries()) {
    const taskId = allocId(task.displayId ?? task.id, 'T');
    const ownerId = ensurePerson(task.ownerRef, 'engineering');
    const state = mapTaskState(task.state);
    const plannedDate = coerceValidDate(task.plannedDate);
    const actualDate = coerceValidDate(task.actualDate);
    const title = resolveAlias([taskId, task.id, task.displayId, task.source.externalId], task.title.trim() || taskId);
    const pinned = isPinnedKey(taskId, task.id, task.displayId, task.source.externalId);
    const focused = matchesFocusFilter([
      taskId,
      task.id,
      task.displayId,
      task.title,
      title,
      task.taskType,
      task.groupKey,
      task.source.sourceInstanceId,
      task.ownerRef
    ]);
    const highlightBadge = matchHighlightTaskType(task.taskType, task.kind);
    if (pinned) {
      matchedPinnedTargetIds.add(taskId);
      recordProvenance(`${taskId}.pinned`, 'personal-perception', observedAt, false);
    }
    if (focused) {
      matchedFocusScopeIds.add(taskId);
      recordProvenance(`${taskId}.focusedScope`, 'personal-perception', observedAt, false);
    }
    if (highlightBadge) {
      matchedHighlightedTaskTypes.add(task.taskType ?? task.kind);
      recordProvenance(`${taskId}.highlightedTaskType`, 'personal-perception', observedAt, false);
      pendingHighlightEvents.push({
        eventIdPreferred: `EV-HL-${taskId}`,
        label: `[${highlightBadge}] ${title}`
      });
    }
    recordProvenance(`${taskId}.title`, task.source.sourceInstanceId, observedAt, true);
    if (task.state.completion === 'unknown') {
      recordProvenance(
        `${taskId}.state`,
        task.source.sourceInstanceId,
        observedAt,
        false,
        `来源状态未识别（${task.state.sourceState ?? 'unknown'}），保留未知状态`
      );
    } else {
      recordProvenance(`${taskId}.state`, task.source.sourceInstanceId, observedAt, true);
    }
    if (plannedDate) recordProvenance(`${taskId}.plannedDate`, task.source.sourceInstanceId, observedAt, true);
    entityIdMap[task.id] = Object.freeze({ kind: 'task', id: taskId, requirementId: '' });
    if (task.displayId) entityIdMap[task.displayId] = entityIdMap[task.id];
    const rank = pinned ? 2 : focused ? 1 : 0;
    standaloneWithRank.push({
      rank,
      index: idx,
      item: Object.freeze({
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
      })
    });
  }
  standaloneWithRank.sort((a, b) => (b.rank - a.rank) || (a.index - b.index));
  const standaloneTasks: NextGenStandaloneTask[] = standaloneWithRank.map(x => x.item);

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
      pinned: boolean;
      focused: boolean;
    }
  >();

  const primaryTaskByReq = new Map<string, string>();
  const verificationTaskByReq = new Map<string, { taskId: string; phaseId: string }>();

  const reqShells: Array<{
    bucket: (typeof projectedReqOrder)[number];
    originalPlan: string;
    currentPlan: string;
    hasScheduleGap: boolean;
    limitations: string[];
    orderRank: number;
    originalIndex: number;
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

  for (const [reqIdx, bucket] of projectedReqOrder.entries()) {
    const limitations: string[] = [];
    const taskDates = bucket.tasks
      .map(t => coerceValidDate(t.plannedDate))
      .filter((d): d is string => Boolean(d))
      .sort();
    const resolvedPlan = bucket.plannedDate ?? taskDates.at(-1);
    const currentPlan = resolvedPlan ?? fallbackPlanDate;
    const originalPlan = currentPlan;
    const hasScheduleGap = !resolvedPlan;
    if (hasScheduleGap) {
      limitations.push('来源未提供原始交付日期，暂按当前观察窗口展示。');
    }
    if (bucket.raw?.state.completion === 'unknown') {
      limitations.push(`来源状态未识别（${bucket.raw.state.sourceState ?? 'unknown'}），未推定完成状态。`);
    }
    if (bucket.sourceInstanceId) {
      const ownSkewMsg = clockSkewMessageBySource.get(bucket.sourceInstanceId);
      if (ownSkewMsg && !limitations.includes(ownSkewMsg)) {
        limitations.push(ownSkewMsg);
      }
    }

    const grouped = new Map<PhaseKind, TaskCandidate[]>();
    for (const task of bucket.tasks) {
      const kind = normalizePhaseKind(task.state.phase, task.taskType);
      const list = grouped.get(kind) ?? [];
      list.push(task);
      grouped.set(kind, list);
    }

    // Only emit a phase when tasks exist OR the requirement explicitly declared a phase.
    if (grouped.size === 0 && bucket.raw?.state.phase && bucket.raw.state.phase.trim().length > 0) {
      const kind = normalizePhaseKind(bucket.raw.state.phase);
      grouped.set(kind, []);
    }

    let childTaskPinned = false;
    let childTaskFocused = false;

    const phases: (typeof reqShells)[number]['phases'] = [];
    for (const kind of PHASE_ORDER) {
      const phaseTasks = grouped.get(kind);
      if (!phaseTasks) continue;
      const phaseId = allocId(`PH-${bucket.id}-${kind}`, 'PH');
      const rankedTaskIds: Array<{ taskId: string; rank: number; idx: number }> = [];
      const builtTasks: NextGenTask[] = [];

      for (const [tIdx, task] of phaseTasks.entries()) {
        const taskId = allocId(task.displayId ?? task.id, 'T');
        const ownerId = ensurePerson(task.ownerRef ?? bucket.ownerRef, 'engineering');
        const state = mapTaskState(task.state);
        const plannedDate = coerceValidDate(task.plannedDate);
        const actualDate = coerceValidDate(task.actualDate);
        const taskTitle = resolveAlias([taskId, task.id, task.displayId, task.source.externalId], task.title.trim() || taskId);
        recordProvenance(`${taskId}.title`, task.source.sourceInstanceId, observedAt, true);
        if (task.state.completion === 'unknown') {
          recordProvenance(
            `${taskId}.state`,
            task.source.sourceInstanceId,
            observedAt,
            false,
            `来源状态未识别（${task.state.sourceState ?? 'unknown'}），保留未知状态`
          );
        } else {
          recordProvenance(`${taskId}.state`, task.source.sourceInstanceId, observedAt, true);
        }
        if (plannedDate) recordProvenance(`${taskId}.plannedDate`, task.source.sourceInstanceId, observedAt, true);
        const taskPinned = isPinnedKey(taskId, task.id, task.displayId, task.source.externalId);
        const taskFocused = matchesFocusFilter([
          taskId,
          task.id,
          task.displayId,
          task.title,
          taskTitle,
          task.taskType,
          task.groupKey,
          task.source.sourceInstanceId,
          task.ownerRef
        ]);
        const highlightBadge = matchHighlightTaskType(task.taskType, task.kind);

        if (taskPinned) {
          childTaskPinned = true;
          matchedPinnedTargetIds.add(taskId);
          recordProvenance(`${taskId}.pinned`, 'personal-perception', observedAt, false);
          pinnedLayerTargets.push({ requirementId: bucket.id, kind: 'task', id: taskId });
        }
        if (taskFocused || bucket.focused) {
          if (taskFocused) {
            childTaskFocused = true;
            matchedFocusScopeIds.add(taskId);
            recordProvenance(`${taskId}.focusedScope`, 'personal-perception', observedAt, false);
          }
          focusLayerTargets.push({ requirementId: bucket.id, kind: 'task', id: taskId });
        }
        if (bucket.pinned && !taskPinned) {
          pinnedLayerTargets.push({ requirementId: bucket.id, kind: 'task', id: taskId });
        }
        if (highlightBadge) {
          matchedHighlightedTaskTypes.add(task.taskType ?? task.kind);
          recordProvenance(`${taskId}.highlightedTaskType`, 'personal-perception', observedAt, false);
          highlightLayerTargets.push({ requirementId: bucket.id, kind: 'task', id: taskId });
          pendingHighlightEvents.push({
            eventIdPreferred: `EV-HL-${taskId}`,
            label: `[${highlightBadge}] ${taskTitle}`,
            requirementId: bucket.id,
            objectId: taskId
          });
        }

        const mutable = {
          id: taskId,
          phaseId,
          requirementId: bucket.id,
          title: taskTitle,
          state,
          ...(plannedDate ? { plannedDate } : {}),
          ...(actualDate ? { actualDate } : {}),
          ownerIds: ownerId ? [ownerId] : [],
          dependsOn: [] as string[],
          relatedDocumentIds: [] as string[],
          evidenceIds: [] as string[],
          agentActivityIds: [] as string[],
          pinned: taskPinned,
          focused: taskFocused
        };
        taskMutableById.set(taskId, mutable);
        const mappedInfo = { id: taskId, requirementId: bucket.id, phaseId, phaseKind: kind };
        projectedTaskByRawId.set(task.id, mappedInfo);
        projectedTaskByRawId.set(taskId, mappedInfo);
        if (task.displayId) {
          projectedTaskByRawId.set(task.displayId, mappedInfo);
        }
        projectedTaskByRawId.set(task.source.externalId, mappedInfo);
        entityIdMap[task.id] = Object.freeze({ kind: 'task', id: taskId, requirementId: bucket.id });
        if (task.displayId) entityIdMap[task.displayId] = entityIdMap[task.id];
        if (!primaryTaskByReq.has(bucket.id)) primaryTaskByReq.set(bucket.id, taskId);
        if (kind === 'verification' && !verificationTaskByReq.has(bucket.id)) {
          verificationTaskByReq.set(bucket.id, { taskId, phaseId });
        }
        rankedTaskIds.push({
          taskId,
          rank: taskPinned ? 2 : taskFocused ? 1 : 0,
          idx: tIdx
        });
        builtTasks.push(mutable as unknown as NextGenTask);
      }

      rankedTaskIds.sort((a, b) => (b.rank - a.rank) || (a.idx - b.idx));
      const taskIds = rankedTaskIds.map(x => x.taskId);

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
            : bucket.raw?.state.completion === 'unknown'
              ? 'unknown'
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

    const effectivePinned = bucket.pinned || childTaskPinned;
    const effectiveFocused = bucket.focused || childTaskFocused;
    const orderRank = effectivePinned ? 2 : effectiveFocused ? 1 : 0;

    reqShells.push({
      bucket,
      originalPlan,
      currentPlan,
      hasScheduleGap,
      limitations,
      orderRank,
      originalIndex: reqIdx,
      phases
    });
  }

  // Apply PER-002 pin-target & focus-filter prioritization to requirements order
  reqShells.sort((a, b) => (b.orderRank - a.orderRank) || (a.originalIndex - b.originalIndex));

  const reqShellById = new Map(reqShells.map(s => [s.bucket.id, s]));
  const attachClockSkewToRequirement = (requirementId: string | undefined, sourceInstanceId: string): void => {
    if (!requirementId) return;
    const msg = clockSkewMessageBySource.get(sourceInstanceId);
    if (!msg) return;
    const shell = reqShellById.get(requirementId);
    if (shell && !shell.limitations.includes(msg)) {
      shell.limitations.push(msg);
    }
  };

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

  const resolveAnchor = (
    rawId: string,
    linkedKeys?: readonly string[]
  ): { requirementId?: string; taskId?: string; allRequirementIds: readonly string[]; allTaskIds: readonly string[] } => {
    const reqIds = new Set<string>();
    const taskIds = new Set<string>();

    const directTaskId = linkedTaskByEntity.get(rawId);
    if (directTaskId) {
      const task = taskMutableById.get(directTaskId);
      if (task) {
        reqIds.add(task.requirementId);
        taskIds.add(task.id);
      }
    }
    const directReqId = linkedReqByEntity.get(rawId);
    if (directReqId) {
      reqIds.add(directReqId);
      const primaryTid = primaryTaskByReq.get(directReqId);
      if (primaryTid && taskIds.size === 0) taskIds.add(primaryTid);
    }

    for (const key of linkedKeys ?? []) {
      const trimmed = key.trim();
      if (!trimmed) continue;
      const hitTask = projectedTaskByRawId.get(trimmed);
      if (hitTask) {
        taskIds.add(hitTask.id);
        reqIds.add(hitTask.requirementId);
      }
      const hitReq = reqIdByLookup.get(trimmed);
      if (hitReq) {
        reqIds.add(hitReq);
      }
    }

    const reqList = [...reqIds];
    const taskList = [...taskIds];
    const primaryReq = reqList[0];
    const primaryTask = taskList[0] ?? (primaryReq ? primaryTaskByReq.get(primaryReq) : undefined);

    return {
      ...(primaryReq ? { requirementId: primaryReq } : {}),
      ...(primaryTask ? { taskId: primaryTask } : {}),
      allRequirementIds: reqList,
      allTaskIds: taskList
    };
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

  // Emit PER-002 highlight-task-type signal events
  for (const hl of pendingHighlightEvents) {
    const eventId = allocId(hl.eventIdPreferred, 'EV');
    events.push(
      Object.freeze({
        id: eventId,
        type: 'task-highlight',
        label: hl.label,
        at: observedAt,
        ...(hl.requirementId ? { requirementId: hl.requirementId } : {}),
        ...(hl.objectId && usedIds.has(hl.objectId) ? { objectId: hl.objectId } : {}),
        source: 'personal-perception'
      })
    );
  }

  // 5a-1) First-class DocumentCandidates (`correlation.documents`)
  const projectedDocumentEntityIds = new Set<string>();
  for (const doc of snapshotDocuments) {
    const gk = getCandidateGroupKey(doc.groupKey, doc.rawMeta);
    if ((gk && quarantinedSet.has(gk)) || isMutedSource(doc.sourceInstanceId)) continue;
    projectedDocumentEntityIds.add(doc.entityId);

    ensureSystem(doc.sourceInstanceId, doc.sourceInstanceId, doc.resourceType);
    ensurePerson(doc.author, 'product');
    const anchor = resolveAnchor(doc.entityId, doc.linkedEntityIds);
    const at = coerceValidInstant(doc.updatedAt, observedAt) ?? observedAt;
    const extId = typeof doc.rawMeta?.externalId === 'string' && doc.rawMeta.externalId.trim().length > 0
      ? doc.rawMeta.externalId.trim()
      : doc.entityId;
    const rawDisplayId = typeof doc.rawMeta?.displayId === 'string' ? doc.rawMeta.displayId : undefined;
    const docId = allocId(`DOC-${extId}`, 'DOC');
    const docSkewSource = skewedEntitySourceById.get(doc.entityId);
    if (docSkewSource) {
      for (const reqId of anchor.allRequirementIds) {
        attachClockSkewToRequirement(reqId, docSkewSource);
      }
      const skewMsg = clockSkewMessageBySource.get(docSkewSource);
      if (skewMsg) recordProvenance(`${docId}.updatedAt`, doc.sourceInstanceId, at, false, skewMsg);
    }

    const links: string[] = [];
    for (const reqId of anchor.allRequirementIds) {
      if (usedIds.has(reqId)) links.push(reqId);
    }
    for (const tid of anchor.allTaskIds) {
      if (usedIds.has(tid)) links.push(tid);
    }
    if (anchor.taskId && usedIds.has(anchor.taskId) && !links.includes(anchor.taskId)) {
      links.push(anchor.taskId);
    }

    const docTitle = resolveAlias([docId, doc.entityId, rawDisplayId, extId], doc.title.trim() || docId);
    const docSummary = doc.summary && doc.summary.trim().length > 0 ? doc.summary.trim() : undefined;
    recordProvenance(`${docId}.title`, doc.sourceInstanceId, at, true);

    documents.push(
      Object.freeze({
        id: docId,
        title: docTitle,
        kind: deriveDocumentKind(doc.resourceType),
        version: formatDocumentVersion(doc.version ?? doc.source?.revision),
        updatedAt: at,
        ...(docSummary ? { text: docSummary } : {}),
        links: Object.freeze([...new Set(links)])
      })
    );

    const targetTasks = anchor.allTaskIds.length > 0
      ? anchor.allTaskIds
      : (anchor.taskId ? [anchor.taskId] : []);
    for (const tid of targetTasks) {
      const task = taskMutableById.get(tid);
      if (task && !task.relatedDocumentIds.includes(docId)) {
        task.relatedDocumentIds.push(docId);
      }
    }

    if (anchor.requirementId) {
      entityIdMap[doc.entityId] = Object.freeze({ kind: 'document', id: docId, requirementId: anchor.requirementId });
      if (rawDisplayId) entityIdMap[rawDisplayId] = entityIdMap[doc.entityId];
      for (const reqId of anchor.allRequirementIds) {
        pushEdge(reqId, docId, 'references-document', '关联文档');
      }
    }
  }

  // 5a-2) First-class DiscussionCandidates (`correlation.discussions`)
  const projectedDiscussionEntityIds = new Set<string>();
  for (const disc of snapshotDiscussions) {
    const gk = getCandidateGroupKey(disc.groupKey, disc.rawMeta);
    if ((gk && quarantinedSet.has(gk)) || isMutedSource(disc.sourceInstanceId)) continue;
    projectedDiscussionEntityIds.add(disc.entityId);

    const sysId = ensureSystem(disc.sourceInstanceId, disc.sourceInstanceId, disc.resourceType);
    ensurePerson(disc.author, 'engineering');
    const anchor = resolveAnchor(disc.entityId, disc.linkedEntityIds);
    const at = coerceValidInstant(disc.occurredAt, observedAt) ?? observedAt;
    const extId = typeof disc.rawMeta?.externalId === 'string' && disc.rawMeta.externalId.trim().length > 0
      ? disc.rawMeta.externalId.trim()
      : disc.entityId;
    const eventId = allocId(`EV-${disc.sourceInstanceId}-${extId}`, 'EV');

    const discSkewSource = skewedEntitySourceById.get(disc.entityId);
    if (discSkewSource) {
      attachClockSkewToRequirement(anchor.requirementId, discSkewSource);
      const skewMsg = clockSkewMessageBySource.get(discSkewSource);
      if (skewMsg) recordProvenance(`${eventId}.at`, disc.sourceInstanceId, at, false, skewMsg);
    }

    const baseText = (disc.title || disc.body || extId).trim();
    const channelPrefix = disc.channelName && disc.channelName.trim().length > 0 && !baseText.startsWith('[#')
      ? `[#${disc.channelName.trim()}] `
      : '';
    const label = resolveAlias([eventId, disc.entityId, extId], `${channelPrefix}${baseText}`);
    const objectId =
      anchor.taskId && usedIds.has(anchor.taskId)
        ? anchor.taskId
        : anchor.requirementId && usedIds.has(anchor.requirementId)
          ? anchor.requirementId
          : undefined;

    events.push(
      Object.freeze({
        id: eventId,
        type: 'discussion',
        label,
        at,
        ...(anchor.requirementId ? { requirementId: anchor.requirementId } : {}),
        ...(objectId ? { objectId } : {}),
        source: disc.sourceInstanceId
      })
    );

    if (anchor.requirementId) {
      entityIdMap[disc.entityId] = Object.freeze({ kind: 'event', id: eventId, requirementId: anchor.requirementId });
      pushEdge(anchor.requirementId, sysId, 'uses-system');
      if (anchor.taskId) {
        pushEdge(anchor.taskId, eventId, 'discussed-in');
      }
    }
  }

  // 5b) Code Activities (GitLab / GitHub + backwards-compatible fallback for legacy `resourceType === 'confluence.page' | 'mattermost.post'`)
  for (const code of snapshot.codeActivities) {
    if (quarantinedSet.has(code.groupKey) || isMutedSource(code.source.sourceInstanceId)) continue;
    if (projectedDocumentEntityIds.has(code.id) || projectedDiscussionEntityIds.has(code.id)) continue;

    const sysId = ensureSystem(code.source.sourceInstanceId, code.source.sourceInstanceId, code.source.resourceType);
    ensurePerson(code.authorRef, 'engineering');
    const anchor = resolveAnchor(code.id);
    const at = coerceValidInstant(code.mergedAt, observedAt) ?? observedAt;
    const displayTitle = (code.title ?? code.message ?? code.branch ?? code.source.externalId).trim();
    const codeSkewSource = skewedEntitySourceById.get(code.id);
    if (codeSkewSource) {
      attachClockSkewToRequirement(anchor.requirementId, codeSkewSource);
    }

    if (isLegacyDocumentCodeActivity(code)) {
      const docId = allocId(`DOC-${code.source.externalId}`, 'DOC');
      if (codeSkewSource) {
        const skewMsg = clockSkewMessageBySource.get(codeSkewSource);
        if (skewMsg) recordProvenance(`${docId}.updatedAt`, code.source.sourceInstanceId, at, false, skewMsg);
      }
      const links: string[] = [];
      if (anchor.requirementId && usedIds.has(anchor.requirementId)) links.push(anchor.requirementId);
      if (anchor.taskId && usedIds.has(anchor.taskId)) links.push(anchor.taskId);
      const docTitle = resolveAlias([docId, code.id, code.source.externalId], displayTitle || docId);
      documents.push(
        Object.freeze({
          id: docId,
          title: docTitle,
          kind: deriveDocumentKind(code.source.resourceType),
          version: formatDocumentVersion(code.source.revision),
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

    const eventType = isLegacyDiscussionCodeActivity(code) ? 'discussion' : 'code-activity';
    const eventId = allocId(`EV-${code.source.sourceInstanceId}-${code.source.externalId}`, 'EV');
    const labelPrefix = code.branch ? `[${code.branch}] ` : '';
    if (codeSkewSource) {
      const skewMsg = clockSkewMessageBySource.get(codeSkewSource);
      if (skewMsg) recordProvenance(`${eventId}.at`, code.source.sourceInstanceId, at, false, skewMsg);
    }
    const eventLabel = resolveAlias(
      [eventId, code.id, code.source.externalId],
      `${labelPrefix}${displayTitle || code.source.externalId}`
    );
    events.push(
      Object.freeze({
        id: eventId,
        type: eventType,
        label: eventLabel,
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

  // 5c) Delivery Records (Jenkins builds / deployments)
  for (const delivery of snapshot.deliveryRecords) {
    if (quarantinedSet.has(delivery.groupKey) || isMutedSource(delivery.source.sourceInstanceId)) continue;
    const sysId = ensureSystem(delivery.source.sourceInstanceId, delivery.source.sourceInstanceId, 'ci-cd');
    const anchor = resolveAnchor(delivery.id);
    const at = coerceValidInstant(delivery.observedAt, observedAt) ?? observedAt;
    const deliverySkewSource = skewedEntitySourceById.get(delivery.id);
    if (deliverySkewSource) {
      attachClockSkewToRequirement(anchor.requirementId, deliverySkewSource);
    }
    const verifyAnchor = anchor.requirementId ? verificationTaskByReq.get(anchor.requirementId) : undefined;
    const targetTask =
      (anchor.taskId ? taskMutableById.get(anchor.taskId) : undefined) ??
      (verifyAnchor ? taskMutableById.get(verifyAnchor.taskId) : undefined);

    const eventId = allocId(`EV-DEL-${delivery.source.sourceInstanceId}-${delivery.source.externalId}`, 'EV');
    if (deliverySkewSource) {
      const skewMsg = clockSkewMessageBySource.get(deliverySkewSource);
      if (skewMsg) recordProvenance(`${eventId}.at`, delivery.source.sourceInstanceId, at, false, skewMsg);
    }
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

  // 5d) Cross-entity Resolved Relations -> Edges & Explicit Candidate Relations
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
      coverage: shell.limitations.length > 0 ? ('partial' as const) : ('complete' as const),
      limitations: Object.freeze(shell.limitations),
      originalPlan,
      currentPlan,
      scheduleCoverage: shell.hasScheduleGap ? ('partial' as const) : ('complete' as const),
      changes,
      nextNode,
      phases: Object.freeze(phases)
    });
  });

  // 7) Enterprise Calendar Days (statutory holiday, workday, freeze, and release-window preserved!)
  const calDaysByDate = new Map<string, { day: NextGenCalendarDay; precedence: number }>();
  for (const cal of calendars) {
    if (quarantinedSet.has(cal.groupKey) || isMutedSource(cal.source.sourceInstanceId)) continue;
    for (const day of cal.days) {
      const validDate = parseNextGenDate(day.date);
      if (!validDate) continue;
      const precedence = calendarKindPrecedence(day.kind);
      const existing = calDaysByDate.get(validDate);
      if (existing && existing.precedence >= precedence) continue;
      const mapped = mapCalendarDayToNextGen(validDate, day.kind, day.label);
      calDaysByDate.set(validDate, { day: mapped, precedence });
      if (day.kind === 'freeze' || day.kind === 'release-window') {
        recordProvenance(`calendar:${validDate}`, cal.source.sourceInstanceId, observedAt, true);
      }
    }
  }
  const calendar = [...calDaysByDate.values()]
    .map(entry => entry.day)
    .sort((a, b) => a.date.localeCompare(b.date));

  // 8) Project Custom Workbench Layers + PER-002 Personal Perception Layers -> Equal-Citizen NextGenMapLayer[]
  const reqTasksByReqId = new Map<string, string[]>();
  for (const r of requirements) {
    reqTasksByReqId.set(
      r.id,
      r.phases.flatMap(p => p.tasks.map(t => t.id))
    );
  }
  const seenLayerIds = new Set<string>();
  const mapLayers: NextGenMapLayer[] = [];

  const pushUniqueMapLayer = (
    rawLayerId: string,
    index: number,
    label: string,
    rawTargets: readonly Readonly<{
      requirementId: string;
      kind: 'task' | 'document' | 'event' | 'evidence' | 'activity';
      id: string;
    }>[]
  ) => {
    let id = slugifyLayerId(rawLayerId, index);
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
    for (const t of rawTargets) {
      if (!t.requirementId) continue;
      const key = `${t.requirementId}|${t.kind}|${t.id}`;
      if (targetDedup.has(key)) continue;
      targetDedup.add(key);
      targets.push(Object.freeze({ requirementId: t.requirementId, kind: t.kind, id: t.id }));
    }
    mapLayers.push(
      Object.freeze({
        id,
        label: label.trim() || id,
        targets: Object.freeze(targets)
      })
    );
  };

  for (const [index, layer] of projectedLayers.entries()) {
    if (!layer.visible) continue;
    const rawTargets: Array<{
      requirementId: string;
      kind: 'task' | 'document' | 'event' | 'evidence' | 'activity';
      id: string;
    }> = [];

    for (const item of layer.items) {
      const mapped = entityIdMap[item.id] ?? (item.displayId ? entityIdMap[item.displayId] : undefined);
      if (!mapped) continue;
      if (mapped.kind === 'requirement') {
        const reqTasks = reqTasksByReqId.get(mapped.id) ?? [];
        for (const tid of reqTasks) rawTargets.push({ requirementId: mapped.id, kind: 'task', id: tid });
      } else {
        rawTargets.push({ requirementId: mapped.requirementId, kind: mapped.kind, id: mapped.id });
      }
    }

    pushUniqueMapLayer(layer.layerId, index, layer.title, rawTargets);
  }

  if (pinnedLayerTargets.length > 0) {
    pushUniqueMapLayer('per-pinned-targets', mapLayers.length, '个人置顶关注', pinnedLayerTargets);
  }
  if (highlightLayerTargets.length > 0) {
    pushUniqueMapLayer('per-highlight-task-type', mapLayers.length, '个人高亮任务类型', highlightLayerTargets);
  }
  if (focusLayerTargets.length > 0) {
    pushUniqueMapLayer('per-focus-filter', mapLayers.length, '个人焦点范围', focusLayerTargets);
  }

  // 9) Source Freshness & KnowledgeGuard Quarantine DataQuality
  const freshSources: string[] = [];
  const staleSources: Array<{ source: string; lastObservedAt?: string; reason: string }> = [];
  if (options.sourceHealth && options.sourceHealth.length > 0) {
    for (const h of options.sourceHealth) {
      if (h.status === 'stale') {
        const skewNote = clockSkewMessageBySource.get(h.source);
        const baseReason = h.reason?.trim() || '来源暂时不可用，保留历史已提交事实';
        const combinedReason =
          skewNote && !baseReason.includes(skewNote) ? `${baseReason}；${skewNote}` : baseReason;
        staleSources.push(
          Object.freeze({
            source: h.source,
            ...(h.lastObservedAt ? { lastObservedAt: h.lastObservedAt } : {}),
            reason: combinedReason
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
    for (const doc of snapshotDocuments) observedSources.add(doc.sourceInstanceId);
    for (const disc of snapshotDiscussions) observedSources.add(disc.sourceInstanceId);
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

  // 10) Honest Unread Notice Calculation from `options.seenReceipts`
  let unreadNotices: readonly NextGenNotice[] | undefined;
  if (options.seenReceipts !== undefined) {
    const receipts = options.seenReceipts;
    const currentRev = Math.max(1, Math.floor(options.sourceRevision));
    const notices: NextGenNotice[] = [];

    const readSeenRevision = (...keys: readonly (string | undefined)[]): number | undefined => {
      let best: number | undefined;
      for (const k of keys) {
        if (!k) continue;
        const rev = receipts.get(k);
        if (typeof rev === 'number' && Number.isFinite(rev)) {
          best = best === undefined ? rev : Math.max(best, rev);
        }
      }
      return best;
    };

    for (const req of requirements) {
      for (const [idx, ch] of req.changes.entries()) {
        const changeId = `${req.id}/change/${idx}`;
        const changeRev = ch.basis?.version ?? currentRev;
        const seenRev = readSeenRevision(`change/${changeId}`, changeId, req.id);
        if (seenRev === undefined || seenRev < changeRev) {
          notices.push(
            Object.freeze({
              kind: 'change',
              id: changeId,
              receipt: `change/${changeId}@${changeRev}`
            })
          );
        }
      }
    }

    for (const doc of documents) {
      const docRev = parseNumericVersion(doc.version, 1);
      const seenRev = readSeenRevision(`document/${doc.id}`, doc.id, ...doc.links);
      if (seenRev === undefined || seenRev < docRev) {
        notices.push(
          Object.freeze({
            kind: 'document',
            id: doc.id,
            receipt: `document/${doc.id}@${docRev}`
          })
        );
      }
    }

    for (const ev of events) {
      if (ev.source === 'personal-perception') continue;
      const evRev = ev.version ? parseNumericVersion(ev.version, 1) : 1;
      const seenRev = readSeenRevision(`event/${ev.id}`, ev.id, ev.requirementId);
      if (seenRev === undefined || seenRev < evRev) {
        notices.push(
          Object.freeze({
            kind: 'event',
            id: ev.id,
            receipt: `event/${ev.id}@${evRev}`
          })
        );
      }
    }

    for (const evid of evidence) {
      const evidRev = evid.version ?? 1;
      const seenRev = readSeenRevision(`evidence/${evid.id}`, evid.id, evid.requirementId);
      if (seenRev === undefined || seenRev < evidRev) {
        notices.push(
          Object.freeze({
            kind: 'evidence',
            id: evid.id,
            receipt: `evidence/${evid.id}@${evidRev}`
          })
        );
      }
    }

    unreadNotices = Object.freeze(notices);
  }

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
    ...(clockSkewWarnings.length > 0 ? { clockSkewWarnings: Object.freeze(clockSkewWarnings) } : {}),
    ...(unreadNotices !== undefined
      ? { unread: unreadNotices, unreadCount: unreadNotices.length }
      : {}),
    ...(matchedPinnedTargetIds.size > 0
      ? { pinnedTargetIds: Object.freeze([...matchedPinnedTargetIds]) }
      : {}),
    ...(matchedHighlightedTaskTypes.size > 0
      ? { highlightedTaskTypes: Object.freeze([...matchedHighlightedTaskTypes]) }
      : {}),
    ...(matchedFocusScopeIds.size > 0
      ? { focusedScopeTargets: Object.freeze([...matchedFocusScopeIds]) }
      : {}),
    entityIdMap: Object.freeze(entityIdMap)
  });
}
