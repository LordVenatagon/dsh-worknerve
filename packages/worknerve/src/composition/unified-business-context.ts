// Unified Single-Backbone Business Context Service (ADR-0005 §6, T03 PER-002, T04, T05, T06 / ED-07).
// Operates directly on the single SQLite WAL PersistentAdapterFoundation — eliminating
// dual-database flattening and synthetic requirement shells.

import {
  canonicalStableJson,
  type AdapterResult,
  type FeedbackTriageCategory,
  type FeedbackTriageRecord,
  type PersonalPerceptionRule,
  type PersonalPerceptionRuleKind,
  type TrustedAssetPackageManifest
} from '@worknerve/contracts/adapter-sdk';
import {
  nextGenDeadlineState,
  type NextGenChange,
  type NextGenDeadline,
  type NextGenHostArtifact,
  type NextGenMapLayer,
  type NextGenWorkspaceSnapshot
} from '@worknerve/contracts/nextgen';
import {
  projectEnterpriseToNextGen,
  type EnterpriseScheduleHistoryEntry
} from '../domains/adapter/enterprise-nextgen-projector.ts';
import type { ExternalApprovalRecord } from '../domains/integration/asset-registry.ts';
import type { PersistentAdapterFoundation } from './persistent-adapter-foundation.ts';

export type UnifiedBusinessQueryOptions = Readonly<{
  businessTimeZone?: string;
  nowIso?: string;
  subjectPersonId?: string;
}>;

export type UnifiedBusinessQueryResult = Readonly<{
  snapshot: NextGenWorkspaceSnapshot;
  mapLayers: readonly NextGenMapLayer[];
  viewerPersonId?: string;
}>;

export type BusinessTraverseOptions = Readonly<{
  maxDepth?: number;
  maxEntities?: number;
  relationTypes?: readonly string[];
}>;

export type BusinessTraverseNode = Readonly<{
  id: string;
  kind: string;
  title: string;
  state?: string;
  source?: string;
  groupKey?: string;
  depth: number;
}>;

export type BusinessTraverseEdge = Readonly<{
  from: string;
  to: string;
  relationType: string;
  status: 'confirmed' | 'candidate' | 'host-artifact';
  ruleId?: string;
}>;

export type BusinessTraverseResult = Readonly<{
  rootId: string;
  maxDepth: number;
  maxEntities: number;
  nodes: readonly BusinessTraverseNode[];
  edges: readonly BusinessTraverseEdge[];
  hostArtifacts: readonly NextGenHostArtifact[];
  truncated: boolean;
  limitations: readonly string[];
}>;

export type BusinessEvidenceResult = Readonly<{
  entityId: string;
  entityKind: string;
  title: string;
  groupKey?: string;
  quarantined: boolean;
  quarantineReason?: string;
  sourceInstanceId?: string;
  sourceHealth: 'fresh' | 'stale' | 'unknown';
  sourceHealthReason?: string;
  fieldProvenance: Readonly<Record<string, Readonly<{
    source: string;
    observedAt: string;
    ruleVersion?: string;
    authoritative: boolean;
  }>>>;
  evidenceRefs: readonly string[];
  candidateRelations: readonly Readonly<{
    relationId: string;
    targetIds: readonly string[];
    relationType: string;
    rawValue: string;
  }>[];
  hostArtifacts: readonly NextGenHostArtifact[];
}>;

export type BusinessCapabilitiesReport = Readonly<{
  installation: Readonly<{
    installed: boolean;
    enterprise?: Readonly<{ packageId: string; packageVersion: string; digest: string }>;
    systemPackages: readonly Readonly<{ systemId: string; packageId: string; packageVersion: string; digest: string }>[];
  }>;
  trust: Readonly<{
    verified: boolean;
    digest?: string;
    approvedBy?: string;
    approvedAt?: string;
    knownBadCount: number;
  }>;
  personalAuth: readonly Readonly<{
    sourceInstanceId: string;
    label: string;
    authMode: 'token' | 'browser-session' | 'public';
    status: 'ready' | 'action-required' | 'expired';
    expiresAt?: string;
  }>[];
  runtimeHealth: Readonly<{
    sources: readonly Readonly<{
      sourceInstanceId: string;
      status: 'fresh' | 'stale' | 'unknown';
      lastObservedAt?: string;
      reason?: string;
    }>[];
    quarantinedGroups: readonly Readonly<{
      groupKey: string;
      reason: string;
      feedbackId?: string;
      quarantinedAt: string;
    }>[];
  }>;
  personalPerceptionRulesCount: number;
  openFeedbackCount: number;
}>;

export type SubmitBusinessFeedbackInput = Readonly<{
  summary: string;
  detail?: string;
  category?: FeedbackTriageCategory;
  targetId?: string;
  groupKey?: string;
  /** Optional explicit personal perception rule payload when category === 'personal-preference'. */
  perceptionRule?: Readonly<{
    kind: PersonalPerceptionRuleKind;
    target: string;
    value?: string;
  }>;
}>;

export type SubmitBusinessFeedbackResult = Readonly<{
  feedback: FeedbackTriageRecord;
  appliedPersonalRule?: PersonalPerceptionRule;
  quarantinedGroupKey?: string;
}>;

export type InstallWithRollbackResult =
  | Readonly<{
      ok: true;
      packageId: string;
      packageVersion: string;
      digest: string;
      clearedQuarantines: readonly string[];
    }>
  | Readonly<{
      ok: false;
      rolledBack: boolean;
      restoredPackageVersion?: string;
      markedKnownBadDigest?: string;
      reason: string;
    }>;

export type UnifiedBusinessContextService = ReturnType<typeof createUnifiedBusinessContext>;

const SECRET_SCRUB_PATTERNS: readonly RegExp[] = [
  /Bearer\s+[A-Za-z0-9._~+/=-]{6,}/gi,
  /(?:ghp|gho|ghu|ghs|ghr|glpat)-[A-Za-z0-9_-]{8,}/gi,
  /(?:token|password|passwd|secret|cookie|apikey|api_key|authorization)\s*[:=]\s*[^\s,;]+/gi,
  /[a-z]+:\/\/[^/\s:@]+:[^/\s@]+@/gi
];

function sanitizeFeedbackDetail(raw: string): string {
  let clean = raw.trim().slice(0, 1000);
  for (const pattern of SECRET_SCRUB_PATTERNS) {
    clean = clean.replace(pattern, '[REDACTED]');
  }
  return clean;
}

function classifyFeedbackCategory(input: SubmitBusinessFeedbackInput): FeedbackTriageCategory {
  if (input.category) return input.category;
  if (input.perceptionRule) return 'personal-preference';
  const text = `${input.summary} ${input.detail ?? ''}`.toLowerCase();
  if (/偏好|静音|隐藏|置顶|别名|只看|mute|pin|alias|personal|preference/.test(text)) {
    return 'personal-preference';
  }
  if (/关联|错绑|链接|分支|correlat|link/.test(text)) {
    return 'correlation-error';
  }
  if (/漂移|字段|升级|版本|drift|schema/.test(text)) {
    return 'mapping-drift';
  }
  return 'enterprise-semantic-error';
}

function fastStableDigest(input: string): string {
  // Deterministic 64-bit FNV-1a pair encoded as hex (zero external deps, pure synchronous).
  let h1 = 0xcbf29ce484222325n;
  let h2 = 0x84222325cbf29ce4n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < input.length; i += 1) {
    const c = BigInt(input.charCodeAt(i));
    h1 = ((h1 ^ c) * prime) & mask;
    h2 = ((h2 ^ (c + BigInt(i))) * prime) & mask;
  }
  return `ubc:${h1.toString(16).padStart(16, '0')}${h2.toString(16).padStart(16, '0')}`;
}

function daysBetween(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86_400_000);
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

export function createUnifiedBusinessContext(
  foundation: PersistentAdapterFoundation,
  options?: Readonly<{ nowIso?: () => string }>
) {
  const nowIso = options?.nowIso ?? (() => new Date().toISOString());
  const subjectVersionSeq = new Map<string, number>();

  function toPersonalRules(
    rows: readonly Readonly<{
      subject: string;
      ruleId: string;
      kind: string;
      target: string;
      value: string | null;
      reason: string;
      confirmedAt: string;
    }>[]
  ): readonly PersonalPerceptionRule[] {
    return Object.freeze(
      rows.map(r =>
        Object.freeze({
          ruleId: r.ruleId,
          subject: r.subject,
          kind: (r.kind as PersonalPerceptionRuleKind) || 'focus-filter',
          target: r.target,
          ...(r.value !== null ? { value: r.value } : {}),
          reason: r.reason,
          confirmedAt: r.confirmedAt
        })
      )
    );
  }

  function toHostArtifacts(
    rows: readonly Readonly<{
      artifactId: string;
      sessionId: string;
      workspaceId: string | null;
      targetId: string;
      kind: 'branch' | 'commit' | 'pr' | 'files';
      label: string;
      ref: string | null;
      observedAt: string;
    }>[]
  ): readonly NextGenHostArtifact[] {
    return Object.freeze(
      rows.map(r =>
        Object.freeze({
          id: r.artifactId,
          sessionId: r.sessionId,
          ...(r.workspaceId ? { workspaceId: r.workspaceId } : {}),
          targetId: r.targetId,
          kind: r.kind,
          label: r.label,
          ...(r.ref ? { ref: r.ref } : {}),
          observedAt: r.observedAt
        })
      )
    );
  }

  function queryWorkspace(
    subject: string,
    accessEpoch: string,
    generation: string,
    queryOptions?: UnifiedBusinessQueryOptions
  ): AdapterResult<UnifiedBusinessQueryResult> {
    if (!foundation.isAuthorized(subject, accessEpoch, generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Subject revoked or stale epoch' } };
    }
    const graphRes = foundation.querySubjectGraph(subject, accessEpoch, generation);
    if (!graphRes.ok) return graphRes;
    const calRes = foundation.querySubjectCalendars(subject, accessEpoch, generation);
    if (!calRes.ok) return calRes;
    const layersRes = foundation.projectSubjectLayers(subject, accessEpoch, generation);
    if (!layersRes.ok) return layersRes;
    const rulesRes = foundation.listPerceptionRules(subject, accessEpoch, generation);
    if (!rulesRes.ok) return rulesRes;
    const artifactsRes = foundation.listHostArtifacts(subject, accessEpoch, generation);
    if (!artifactsRes.ok) return artifactsRes;
    const healthRes = foundation.listSourceHealth(subject, accessEpoch, generation);
    if (!healthRes.ok) return healthRes;
    const schedRes = foundation.listScheduleHistory(subject, accessEpoch, generation);
    if (!schedRes.ok) return schedRes;

    const priorScheduleHistory = new Map<string, EnterpriseScheduleHistoryEntry>();
    for (const row of schedRes.value) {
      try {
        const changes = JSON.parse(row.changesJson) as NextGenChange[];
        priorScheduleHistory.set(row.requirementId, Object.freeze({
          originalPlan: row.originalPlan,
          currentPlan: row.currentPlan,
          changes: Object.freeze(Array.isArray(changes) ? changes : [])
        }));
      } catch {
        // Ignore corrupted schedule entry rather than crashing read projection.
      }
    }

    const enterprisePkg = foundation.assets.getEnterprisePackage();
    const businessTimeZone =
      queryOptions?.businessTimeZone ??
      enterprisePkg?.manifest.calendarPolicy?.businessTimeZone ??
      'Asia/Singapore';
    const observedAt = queryOptions?.nowIso ?? nowIso();
    const version = (subjectVersionSeq.get(subject) ?? 0) + 1;
    subjectVersionSeq.set(subject, version);

    const quarantines = foundation.listQuarantines();
    const hostArtifacts = toHostArtifacts(artifactsRes.value);
    const personalPerceptionRules = toPersonalRules(rulesRes.value);

    const projected = projectEnterpriseToNextGen(
      graphRes.value,
      calRes.value,
      layersRes.value,
      {
        sourceRevision: version,
        observedAt,
        businessTimeZone,
        subjectPersonId: queryOptions?.subjectPersonId ?? subject,
        priorScheduleHistory,
        quarantinedGroups: quarantines.map(q => ({
          groupKey: q.groupKey,
          reason: q.reason,
          ...(q.feedbackId ? { feedbackId: q.feedbackId } : {}),
          quarantinedAt: q.quarantinedAt
        })),
        sourceHealth: healthRes.value.map(h => ({
          source: h.sourceInstanceId,
          status: h.status,
          ...(h.lastObservedAt ? { lastObservedAt: h.lastObservedAt } : {}),
          ...(h.reason ? { reason: h.reason } : {})
        })),
        personalPerceptionRules,
        hostArtifacts,
        ruleVersion: enterprisePkg
          ? `${enterprisePkg.manifest.packageId}@${enterprisePkg.manifest.packageVersion}`
          : undefined
      }
    );

    // Persist updated requirement schedule histories directly in enterprise-adapter.sqlite.
    for (const req of projected.snapshot.requirements) {
      const prior = priorScheduleHistory.get(req.id);
      if (!prior || prior.currentPlan !== req.currentPlan || prior.changes.length !== req.changes.length) {
        foundation.saveScheduleHistory(
          subject,
          req.id,
          req.originalPlan,
          req.currentPlan,
          JSON.stringify(req.changes)
        );
      }
    }

    const today = localDateOf(projected.snapshot.observedAt, businessTimeZone);
    const deadlines: NextGenDeadline[] = [];
    for (const req of projected.snapshot.requirements) {
      if (req.lifecycle === 'completed') continue;
      const days = daysBetween(today, req.currentPlan);
      deadlines.push(
        Object.freeze({
          requirementId: req.id,
          targetId: req.id,
          kind: 'delivery',
          date: req.currentPlan,
          days,
          state: nextGenDeadlineState(days)
        })
      );
    }

    const totalPhases = projected.snapshot.requirements.reduce((sum, r) => sum + r.phases.length, 0);
    const totalLinkedTasks = projected.snapshot.requirements.reduce(
      (sum, r) => sum + r.phases.reduce((ps, p) => ps + p.tasks.length, 0),
      0
    );
    const standaloneCount = projected.snapshot.standaloneTasks?.length ?? 0;

    const digest = fastStableDigest(canonicalStableJson(projected.snapshot));
    const workspaceSnapshot: NextGenWorkspaceSnapshot = Object.freeze({
      ...projected.snapshot,
      schema: 'worknerve.nextgen.workspace.v1',
      version,
      digest,
      command: 'unified-business-context.query',
      committedAt: projected.snapshot.observedAt,
      stats: Object.freeze({
        requirements: projected.snapshot.requirements.length,
        activeRequirements: projected.snapshot.requirements.filter(r => r.lifecycle === 'active').length,
        completedRequirements: projected.snapshot.requirements.filter(r => r.lifecycle === 'completed').length,
        phases: totalPhases,
        tasks: totalLinkedTasks + standaloneCount,
        standaloneTasks: standaloneCount,
        people: projected.snapshot.people.length,
        documents: projected.snapshot.documents.length,
        systems: projected.snapshot.systems.length,
        events: projected.snapshot.events.length,
        evidence: projected.snapshot.evidence.length,
        agentActivities: projected.snapshot.agentActivities.length,
        edges: projected.snapshot.edges.length
      }),
      outlook: Object.freeze({
        date: today,
        deadlines: Object.freeze(deadlines),
        clock: 'system'
      })
    });

    return {
      ok: true,
      value: Object.freeze({
        snapshot: workspaceSnapshot,
        mapLayers: projected.mapLayers,
        ...(projected.viewerPersonId ? { viewerPersonId: projected.viewerPersonId } : {})
      })
    };
  }

  function traverse(
    subject: string,
    accessEpoch: string,
    generation: string,
    startId: string,
    traverseOptions?: BusinessTraverseOptions
  ): AdapterResult<BusinessTraverseResult> {
    if (!foundation.isAuthorized(subject, accessEpoch, generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Subject revoked or stale epoch' } };
    }
    const graphRes = foundation.querySubjectGraph(subject, accessEpoch, generation);
    if (!graphRes.ok) return graphRes;
    const artifactsRes = foundation.listHostArtifacts(subject, accessEpoch, generation);
    if (!artifactsRes.ok) return artifactsRes;

    const maxDepth = Math.max(1, Math.min(4, Math.floor(traverseOptions?.maxDepth ?? 2)));
    const maxEntities = Math.max(1, Math.min(50, Math.floor(traverseOptions?.maxEntities ?? 20)));
    const allowedRelTypes = traverseOptions?.relationTypes?.length
      ? new Set(traverseOptions.relationTypes)
      : undefined;
    const quarantinedSet = new Set(foundation.listQuarantines().map(q => q.groupKey));
    const snap = graphRes.value;

    type EntityMeta = { id: string; kind: string; title: string; state?: string; source?: string; groupKey?: string };
    const byId = new Map<string, EntityMeta>();
    const lookupAlias = new Map<string, string>();

    const register = (meta: EntityMeta, aliases: readonly (string | undefined)[]) => {
      if (meta.groupKey && quarantinedSet.has(meta.groupKey)) return;
      byId.set(meta.id, meta);
      lookupAlias.set(meta.id, meta.id);
      for (const a of aliases) {
        if (a && a.trim().length > 0) lookupAlias.set(a.trim(), meta.id);
      }
    };

    for (const r of snap.requirements) {
      register(
        { id: r.id, kind: r.kind, title: r.title, state: r.state.sourceState ?? r.state.completion, source: r.source.sourceInstanceId, groupKey: r.groupKey },
        [r.displayId, r.source.externalId]
      );
    }
    for (const t of snap.tasks) {
      register(
        { id: t.id, kind: t.kind, title: t.title, state: t.state.sourceState ?? t.state.completion, source: t.source.sourceInstanceId, groupKey: t.groupKey },
        [t.displayId, t.source.externalId]
      );
    }
    for (const c of snap.codeActivities) {
      register(
        { id: c.id, kind: c.kind, title: c.title ?? c.message ?? c.branch ?? c.id, source: c.source.sourceInstanceId, groupKey: c.groupKey },
        [c.source.externalId, c.branch, c.commitSha]
      );
    }
    for (const d of snap.deliveryRecords) {
      register(
        { id: d.id, kind: d.kind, title: `${d.jobName} (${d.status})`, state: d.status, source: d.source.sourceInstanceId, groupKey: d.groupKey },
        [d.source.externalId]
      );
    }

    const rootCanonical = lookupAlias.get(startId.trim());
    if (!rootCanonical || !byId.has(rootCanonical)) {
      return { ok: false, error: { code: 'invalid-data', message: `Target not found or quarantined: ${startId}` } };
    }

    const adjacency = new Map<string, BusinessTraverseEdge[]>();
    const addAdj = (from: string, to: string, relationType: string, status: BusinessTraverseEdge['status'], ruleId?: string) => {
      if (!byId.has(from) || !byId.has(to)) return;
      if (allowedRelTypes && !allowedRelTypes.has(relationType)) return;
      const edge: BusinessTraverseEdge = Object.freeze({ from, to, relationType, status, ...(ruleId ? { ruleId } : {}) });
      const listA = adjacency.get(from) ?? [];
      listA.push(edge);
      adjacency.set(from, listA);
      const listB = adjacency.get(to) ?? [];
      listB.push(edge);
      adjacency.set(to, listB);
    };

    for (const rel of snap.relations) {
      if (rel.status === 'confirmed' && rel.toId) {
        addAdj(rel.fromId, rel.toId, rel.relationType, 'confirmed', rel.ruleId);
      } else if (rel.status === 'candidate' && rel.candidateTargetIds) {
        for (const cand of rel.candidateTargetIds) {
          addAdj(rel.fromId, cand, rel.relationType, 'candidate', rel.ruleId);
        }
      }
    }
    for (const task of snap.tasks) {
      if (task.requirementRef) {
        const reqId = lookupAlias.get(task.requirementRef);
        if (reqId) addAdj(task.id, reqId, 'belongs_to', 'confirmed', 'direct-requirement-ref');
      }
    }

    const visited = new Map<string, number>();
    const queue: Array<{ id: string; depth: number }> = [{ id: rootCanonical, depth: 0 }];
    visited.set(rootCanonical, 0);
    const nodes: BusinessTraverseNode[] = [];
    const seenEdges = new Set<string>();
    const edges: BusinessTraverseEdge[] = [];
    let truncated = false;

    while (queue.length > 0) {
      const current = queue.shift()!;
      if (nodes.length >= maxEntities) {
        truncated = true;
        break;
      }
      const meta = byId.get(current.id)!;
      nodes.push(Object.freeze({ ...meta, depth: current.depth }));
      if (current.depth >= maxDepth) continue;

      for (const edge of adjacency.get(current.id) ?? []) {
        const neighbor = edge.from === current.id ? edge.to : edge.from;
        const edgeKey = `${edge.from}|${edge.to}|${edge.relationType}|${edge.status}`;
        if (!seenEdges.has(edgeKey)) {
          seenEdges.add(edgeKey);
          edges.push(edge);
        }
        if (!visited.has(neighbor)) {
          if (visited.size >= maxEntities) {
            truncated = true;
            continue;
          }
          visited.set(neighbor, current.depth + 1);
          queue.push({ id: neighbor, depth: current.depth + 1 });
        }
      }
    }

    const visitedSet = new Set(nodes.map(n => n.id));
    const relatedArtifacts = toHostArtifacts(artifactsRes.value).filter(a => {
      const resolved = lookupAlias.get(a.targetId) ?? a.targetId;
      return visitedSet.has(resolved) || a.targetId === startId;
    });

    const limitations: string[] = [];
    if (quarantinedSet.size > 0) {
      limitations.push(`KnowledgeGuard 已局部隔离 ${quarantinedSet.size} 个受影响规则组: ${[...quarantinedSet].join(', ')}`);
    }
    if (truncated) {
      limitations.push(`图谱遍历已按预算截断 (maxDepth=${maxDepth}, maxEntities=${maxEntities})`);
    }

    return {
      ok: true,
      value: Object.freeze({
        rootId: rootCanonical,
        maxDepth,
        maxEntities,
        nodes: Object.freeze(nodes),
        edges: Object.freeze(edges),
        hostArtifacts: Object.freeze(relatedArtifacts),
        truncated,
        limitations: Object.freeze(limitations)
      })
    };
  }

  function evidence(
    subject: string,
    accessEpoch: string,
    generation: string,
    entityId: string,
    field?: string
  ): AdapterResult<BusinessEvidenceResult> {
    if (!foundation.isAuthorized(subject, accessEpoch, generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Subject revoked or stale epoch' } };
    }
    const graphRes = foundation.querySubjectGraph(subject, accessEpoch, generation);
    if (!graphRes.ok) return graphRes;
    const healthRes = foundation.listSourceHealth(subject, accessEpoch, generation);
    if (!healthRes.ok) return healthRes;
    const artifactsRes = foundation.listHostArtifacts(subject, accessEpoch, generation);
    if (!artifactsRes.ok) return artifactsRes;

    const snap = graphRes.value;
    const target = entityId.trim();
    const healthBySource = new Map(healthRes.value.map(h => [h.sourceInstanceId, h]));
    const quarantines = new Map(foundation.listQuarantines().map(q => [q.groupKey, q]));
    const enterprisePkg = foundation.assets.getEnterprisePackage();
    const ruleVersion = enterprisePkg
      ? `${enterprisePkg.manifest.packageId}@${enterprisePkg.manifest.packageVersion}`
      : undefined;

    type FoundEntity = {
      id: string;
      kind: string;
      title: string;
      groupKey: string;
      sourceInstanceId: string;
      evidenceRefs: readonly string[];
      observedAt: string;
      fields: readonly string[];
    };

    let found: FoundEntity | undefined;
    for (const r of snap.requirements) {
      if (r.id === target || r.displayId === target || r.source.externalId === target) {
        found = {
          id: r.id, kind: r.kind, title: r.title, groupKey: r.groupKey,
          sourceInstanceId: r.source.sourceInstanceId, evidenceRefs: r.evidenceRefs,
          observedAt: nowIso(), fields: ['title', 'state', 'plannedDate', 'ownerRef']
        };
        break;
      }
    }
    if (!found) {
      for (const t of snap.tasks) {
        if (t.id === target || t.displayId === target || t.source.externalId === target) {
          found = {
            id: t.id, kind: t.kind, title: t.title, groupKey: t.groupKey,
            sourceInstanceId: t.source.sourceInstanceId, evidenceRefs: t.evidenceRefs,
            observedAt: nowIso(), fields: ['title', 'state', 'plannedDate', 'requirementRef', 'taskType']
          };
          break;
        }
      }
    }
    if (!found) {
      for (const c of snap.codeActivities) {
        if (c.id === target || c.source.externalId === target) {
          found = {
            id: c.id, kind: c.kind, title: c.title ?? c.message ?? c.branch ?? c.id, groupKey: c.groupKey,
            sourceInstanceId: c.source.sourceInstanceId, evidenceRefs: c.evidenceRefs,
            observedAt: c.mergedAt ?? nowIso(), fields: ['branch', 'commitSha', 'title', 'mergedAt']
          };
          break;
        }
      }
    }
    if (!found) {
      for (const d of snap.deliveryRecords) {
        if (d.id === target || d.source.externalId === target) {
          found = {
            id: d.id, kind: d.kind, title: `${d.jobName} (${d.status})`, groupKey: d.groupKey,
            sourceInstanceId: d.source.sourceInstanceId, evidenceRefs: d.evidenceRefs,
            observedAt: d.observedAt, fields: ['status', 'environment', 'branch', 'commitSha']
          };
          break;
        }
      }
    }

    if (!found) {
      return { ok: false, error: { code: 'invalid-data', message: `Entity not found: ${entityId}` } };
    }

    const q = quarantines.get(found.groupKey);
    const h = healthBySource.get(found.sourceInstanceId);
    const authSet = new Set(
      (enterprisePkg?.manifest.authorities ?? [])
        .filter(a => a.sourceInstanceId === found.sourceInstanceId && a.entityKind === found.kind)
        .flatMap(a => a.authoritativeFields)
    );

    const fieldProvenance: Record<string, Readonly<{
      source: string;
      observedAt: string;
      ruleVersion?: string;
      authoritative: boolean;
    }>> = {};
    const selectedFields = field ? [field] : found.fields;
    for (const f of selectedFields) {
      fieldProvenance[f] = Object.freeze({
        source: found.sourceInstanceId,
        observedAt: h?.lastObservedAt ?? found.observedAt,
        ...(ruleVersion ? { ruleVersion } : {}),
        authoritative: authSet.size === 0 ? true : authSet.has(f)
      });
    }

    const candidateRelations = snap.relations
      .filter(rel => rel.status === 'candidate' && (rel.fromId === found.id || rel.candidateTargetIds?.includes(found.id)))
      .map(rel =>
        Object.freeze({
          relationId: rel.relationId,
          targetIds: Object.freeze([...(rel.candidateTargetIds ?? [])]),
          relationType: rel.relationType,
          rawValue: rel.rawValue
        })
      );

    const hostArtifacts = toHostArtifacts(artifactsRes.value).filter(
      a => a.targetId === found.id || a.targetId === target
    );

    return {
      ok: true,
      value: Object.freeze({
        entityId: found.id,
        entityKind: found.kind,
        title: found.title,
        groupKey: found.groupKey,
        quarantined: Boolean(q),
        ...(q ? { quarantineReason: q.reason } : {}),
        sourceInstanceId: found.sourceInstanceId,
        sourceHealth: h?.status ?? 'fresh',
        ...(h?.reason ? { sourceHealthReason: h.reason } : {}),
        fieldProvenance: Object.freeze(fieldProvenance),
        evidenceRefs: found.evidenceRefs,
        candidateRelations: Object.freeze(candidateRelations),
        hostArtifacts: Object.freeze(hostArtifacts)
      })
    };
  }

  function capabilities(
    subject: string,
    accessEpoch: string,
    generation: string
  ): AdapterResult<BusinessCapabilitiesReport> {
    if (!foundation.isAuthorized(subject, accessEpoch, generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Subject revoked or stale epoch' } };
    }
    const installed = foundation.listInstalledPackages();
    const enterprise = installed.find(p => p.scope === 'enterprise');
    const systemPkgs = installed.filter(p => p.scope === 'system');
    const history = foundation.listAssetHistory();
    const knownBadCount = history.filter(h => h.knownBad || h.revoked).length;
    const creds = foundation.listCredentialStatus(subject);
    const healthRes = foundation.listSourceHealth(subject, accessEpoch, generation);
    if (!healthRes.ok) return healthRes;
    const rulesRes = foundation.listPerceptionRules(subject, accessEpoch, generation);
    if (!rulesRes.ok) return rulesRes;
    const healthBySource = new Map(healthRes.value.map(h => [h.sourceInstanceId, h]));

    const personalAuth = (enterprise?.manifest.topology ?? []).map(inst => {
      if (inst.authMode === 'public') {
        return Object.freeze({
          sourceInstanceId: inst.sourceInstanceId,
          label: inst.label,
          authMode: 'public' as const,
          status: 'ready' as const
        });
      }
      const c = creds[inst.sourceInstanceId];
      if (!c) {
        return Object.freeze({
          sourceInstanceId: inst.sourceInstanceId,
          label: inst.label,
          authMode: inst.authMode,
          status: 'action-required' as const
        });
      }
      return Object.freeze({
        sourceInstanceId: inst.sourceInstanceId,
        label: inst.label,
        authMode: inst.authMode,
        status: c.valid ? ('ready' as const) : ('expired' as const),
        ...(c.expiresAt ? { expiresAt: c.expiresAt } : {})
      });
    });

    const sourcesHealth = (enterprise?.manifest.topology ?? []).map(inst => {
      const h = healthBySource.get(inst.sourceInstanceId);
      return Object.freeze({
        sourceInstanceId: inst.sourceInstanceId,
        status: h?.status ?? ('unknown' as const),
        ...(h?.lastObservedAt ? { lastObservedAt: h.lastObservedAt } : {}),
        ...(h?.reason ? { reason: h.reason } : {})
      });
    });

    const quarantines = foundation.listQuarantines().map(q =>
      Object.freeze({
        groupKey: q.groupKey,
        reason: q.reason,
        ...(q.feedbackId ? { feedbackId: q.feedbackId } : {}),
        quarantinedAt: q.quarantinedAt
      })
    );

    const openFeedbackCount = foundation
      .listFeedbackRecords()
      .filter(f => f.status === 'quarantined').length;

    return {
      ok: true,
      value: Object.freeze({
        installation: Object.freeze({
          installed: Boolean(enterprise),
          ...(enterprise
            ? {
                enterprise: Object.freeze({
                  packageId: enterprise.packageId,
                  packageVersion: enterprise.packageVersion,
                  digest: enterprise.digest
                })
              }
            : {}),
          systemPackages: Object.freeze(
            systemPkgs.map(s =>
              Object.freeze({
                systemId: s.systemId ?? s.slotKey,
                packageId: s.packageId,
                packageVersion: s.packageVersion,
                digest: s.digest
              })
            )
          )
        }),
        trust: Object.freeze({
          verified: Boolean(enterprise),
          ...(enterprise
            ? {
                digest: enterprise.digest,
                approvedBy: enterprise.approvedBy,
                approvedAt: enterprise.approvedAt
              }
            : {}),
          knownBadCount
        }),
        personalAuth: Object.freeze(personalAuth),
        runtimeHealth: Object.freeze({
          sources: Object.freeze(sourcesHealth),
          quarantinedGroups: Object.freeze(quarantines)
        }),
        personalPerceptionRulesCount: rulesRes.value.length,
        openFeedbackCount
      })
    };
  }

  function submitFeedback(
    subject: string,
    accessEpoch: string,
    generation: string,
    input: SubmitBusinessFeedbackInput
  ): AdapterResult<SubmitBusinessFeedbackResult> {
    if (!foundation.isAuthorized(subject, accessEpoch, generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Subject revoked or stale epoch' } };
    }
    const category = classifyFeedbackCategory(input);
    const createdAt = nowIso();
    const feedbackId = `fb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const sanitizedDetail = sanitizeFeedbackDetail(input.detail ?? input.summary);

    if (category === 'personal-preference') {
      const ruleId = `per-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      const ruleKind: PersonalPerceptionRuleKind = input.perceptionRule?.kind ?? 'focus-filter';
      const ruleTarget = (input.perceptionRule?.target ?? input.targetId ?? 'default').trim();
      const ruleRes = foundation.upsertPerceptionRule(subject, accessEpoch, generation, {
        ruleId,
        kind: ruleKind,
        target: ruleTarget,
        value: input.perceptionRule?.value,
        reason: sanitizedDetail
      });
      if (!ruleRes.ok) return ruleRes;

      const feedback: FeedbackTriageRecord = Object.freeze({
        feedbackId,
        subject,
        category,
        ...(input.targetId ? { targetId: input.targetId } : {}),
        summary: input.summary.trim().slice(0, 200),
        sanitizedDetail,
        status: 'confirmed-local',
        createdAt,
        resolvedAt: createdAt,
        resolutionNote: `已按个人感知规则 (PER-002) 仅对当前主体生效: ${ruleKind}(${ruleTarget})`
      });
      foundation.saveFeedbackRecord({
        feedbackId: feedback.feedbackId,
        subject: feedback.subject,
        category: feedback.category,
        targetId: feedback.targetId ?? null,
        groupKey: null,
        summary: feedback.summary,
        sanitizedDetail: feedback.sanitizedDetail,
        status: feedback.status,
        createdAt: feedback.createdAt,
        resolvedAt: feedback.resolvedAt ?? null,
        resolutionNote: feedback.resolutionNote ?? null
      });

      const appliedPersonalRule: PersonalPerceptionRule = Object.freeze({
        ruleId: ruleRes.value.ruleId,
        subject: ruleRes.value.subject,
        kind: ruleKind,
        target: ruleRes.value.target,
        ...(ruleRes.value.value !== null ? { value: ruleRes.value.value } : {}),
        reason: ruleRes.value.reason,
        confirmedAt: ruleRes.value.confirmedAt
      });

      return {
        ok: true,
        value: Object.freeze({ feedback, appliedPersonalRule })
      };
    }

    // ED-07 Enterprise semantic / mapping / correlation discrepancy -> KnowledgeGuard local quarantine.
    let groupKey = input.groupKey?.trim();
    if (!groupKey && input.targetId) {
      const ev = evidence(subject, accessEpoch, generation, input.targetId);
      if (ev.ok && ev.value.groupKey) groupKey = ev.value.groupKey;
    }
    if (!groupKey) groupKey = 'enterprise-semantic';

    foundation.quarantineGroup(groupKey, `${category}: ${sanitizedDetail}`, feedbackId);

    const feedback: FeedbackTriageRecord = Object.freeze({
      feedbackId,
      subject,
      category,
      ...(input.targetId ? { targetId: input.targetId } : {}),
      groupKey,
      summary: input.summary.trim().slice(0, 200),
      sanitizedDetail,
      status: 'quarantined',
      createdAt
    });
    foundation.saveFeedbackRecord({
      feedbackId: feedback.feedbackId,
      subject: feedback.subject,
      category: feedback.category,
      targetId: feedback.targetId ?? null,
      groupKey,
      summary: feedback.summary,
      sanitizedDetail: feedback.sanitizedDetail,
      status: feedback.status,
      createdAt: feedback.createdAt,
      resolvedAt: null,
      resolutionNote: null
    });

    return {
      ok: true,
      value: Object.freeze({
        feedback,
        quarantinedGroupKey: groupKey
      })
    };
  }

  function recoverQuarantinedGroup(groupKey: string, resolutionNote?: string): boolean {
    return foundation.clearQuarantine(groupKey, resolutionNote);
  }

  async function installWithRollback(
    manifest: TrustedAssetPackageManifest,
    approval: ExternalApprovalRecord,
    verifyAfterInstall?: (installed: Readonly<{ packageId: string; packageVersion: string; digest: string }>) => Promise<Readonly<{ ok: true } | { ok: false; reason: string }>>
  ): Promise<InstallWithRollbackResult> {
    const previous = foundation.listInstalledPackages().find(p => p.scope === 'enterprise');
    const installRes = await foundation.installAssetPackage(manifest, approval);
    if (!installRes.ok) {
      return Object.freeze({
        ok: false,
        rolledBack: false,
        reason: installRes.error.message ?? installRes.error.code
      });
    }

    const digest = installRes.value.installed.digest;
    if (verifyAfterInstall) {
      let verifyResult: Readonly<{ ok: true } | { ok: false; reason: string }>;
      try {
        verifyResult = await verifyAfterInstall({
          packageId: manifest.packageId,
          packageVersion: manifest.packageVersion,
          digest
        });
      } catch (error) {
        verifyResult = { ok: false, reason: error instanceof Error ? error.message : String(error) };
      }

      if (!verifyResult.ok) {
        // Mark failed digest known-bad so it can never be re-installed, then atomically restore previous good package.
        foundation.markDigestKnownBad(digest, { revoked: true });
        let restoredVersion: string | undefined;
        if (previous) {
          const rollbackRes = await foundation.installAssetPackage(previous.manifest, {
            approvedDigest: previous.digest,
            approvedBy: previous.approvedBy,
            approvedAt: previous.approvedAt
          });
          if (rollbackRes.ok) restoredVersion = previous.packageVersion;
        }
        return Object.freeze({
          ok: false,
          rolledBack: Boolean(restoredVersion),
          ...(restoredVersion ? { restoredPackageVersion: restoredVersion } : {}),
          markedKnownBadDigest: digest,
          reason: `升级验证失败已自动回滚并标记失信摘要: ${verifyResult.reason}`
        });
      }
    }

    // Automatically clear KnowledgeGuard quarantines whose groupKey is addressed by a mapping-correction upgrade.
    const clearedQuarantines: string[] = [];
    const activeQuarantines = foundation.listQuarantines();
    const manifestGroups = new Set<string>([
      ...manifest.semantics.map(s => s.groupKey),
      ...manifest.correlationRules.map(r => r.groupKey),
      ...manifest.authorities.map(a => a.groupKey),
      ...(manifest.customModules ?? []).map(m => m.groupKey)
    ]);
    for (const q of activeQuarantines) {
      if (manifestGroups.has(q.groupKey) || installRes.value.revisionImpact?.affectedGroups.includes(q.groupKey)) {
        if (foundation.clearQuarantine(q.groupKey, `Resolved by ${manifest.packageId}@${manifest.packageVersion} (${digest})`)) {
          clearedQuarantines.push(q.groupKey);
        }
      }
    }

    return Object.freeze({
      ok: true,
      packageId: manifest.packageId,
      packageVersion: manifest.packageVersion,
      digest,
      clearedQuarantines: Object.freeze(clearedQuarantines)
    });
  }

  function leaveSpace(subject: string): void {
    subjectVersionSeq.delete(subject);
    foundation.revokeSubject(subject);
  }

  return Object.freeze({
    queryWorkspace,
    traverse,
    evidence,
    capabilities,
    submitFeedback,
    recoverQuarantinedGroup,
    installWithRollback,
    leaveSpace
  });
}
