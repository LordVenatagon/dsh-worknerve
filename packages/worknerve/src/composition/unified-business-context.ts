// Unified Single-Backbone Business Context Service (ADR-0005 §6, T03 PER-002, T04, T05, T06 / ED-07).
// Operates directly on the single SQLite WAL PersistentAdapterFoundation — enforcing
// CQRS pure reads (`queryWorkspace` never writes or bumps revisions) and J02-A quarantine governance.

import {
  canonicalStableJson,
  type AdapterResult,
  type FeedbackTriageCategory,
  type FeedbackTriageEntry,
  type FeedbackTriageRecord,
  type PerceptionRuleEntry,
  type PersonalPerceptionRule,
  type PersonalPerceptionRuleKind,
  type QuarantineRecordEntry,
  type QuarantineStatus,
  type SeenReceiptRecord,
  type TrustedAssetPackageManifest
} from '@worknerve/contracts/adapter-sdk';
import {
  nextGenDeadlineState,
  type NextGenChange,
  type NextGenDeadline,
  type NextGenHostArtifact,
  type NextGenMapLayer,
  type NextGenNotice,
  type NextGenRequirement,
  type NextGenWorkspaceSnapshot
} from '@worknerve/contracts/nextgen';
import {
  projectEnterpriseToNextGen,
  type EnterpriseScheduleHistoryEntry,
  type ProjectEnterpriseToNextGenOptions,
  type SourceWatermarkInput
} from '../domains/adapter/enterprise-nextgen-projector.ts';
import { isRequirementEligibleForDeadline } from '../domains/adapter/projector/schedule-projection.ts';
import {
  evaluateKnowledgeGuardTransition,
  isQuarantineBlocking,
  triageFeedbackSubmission
} from '../domains/evolution/index.ts';
import type { ExternalApprovalRecord } from '../domains/integration/asset-registry.ts';
import type { PersistentAdapterFoundation } from './persistent-adapter-foundation.ts';

export type UnifiedBusinessQueryOptions = Readonly<{
  businessTimeZone?: string;
  nowIso?: string;
  subjectPersonId?: string;
  /** Pure view-time evaluation clock in epoch ms (ADR 0007 §2.3 & §3.1). */
  evalTimeMs?: number;
  /** Optional epistemic TTL in ms (`0` disables offline freshness). */
  epistemicTtlMs?: number;
}>;

export type UnifiedBusinessQueryResult = Readonly<{
  snapshot: NextGenWorkspaceSnapshot;
  mapLayers: readonly NextGenMapLayer[];
  viewerPersonId?: string;
  unread?: readonly NextGenNotice[];
  unreadCount?: number;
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
  quarantineStatus?: QuarantineStatus;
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
      status: QuarantineStatus;
      pendingSince?: string;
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
  /** Optional principal kind guard (ADR 0007): non-human principals fail closed. */
  principalKind?: 'human' | 'agent' | 'adapter';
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
      pendingQuarantines: readonly string[];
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

  function toPersonalRules(rows: readonly PerceptionRuleEntry[]): readonly PersonalPerceptionRule[] {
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

  function toHostArtifacts(rows: readonly Readonly<{
    artifactId: string;
    sessionId: string;
    workspaceId: string | null;
    targetId: string;
    kind: 'branch' | 'commit' | 'pr' | 'files';
    label: string;
    ref: string | null;
    observedAt: string;
  }>[]): readonly NextGenHostArtifact[] {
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

  /**
   * Pure CQRS read query (P0-3):
   * - Performs ZERO SQLite writes (`saveScheduleHistory` runs atomically on write/sync commits).
   * - Derives `version` and `sourceRevision` deterministically from persisted `foundation.getCommitRevision(subject)`.
   * - Fails closed (`scheduleCoverage: 'unknown'` + explicit warning) if any `schedule_history.changesJson` row is corrupted.
   */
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
    const seenRes = foundation.listSeenReceipts(subject, accessEpoch, generation);
    if (!seenRes.ok) return seenRes;
    const baselineRes = foundation.getSubjectBaselineState(subject, accessEpoch, generation);
    if (!baselineRes.ok) return baselineRes;

    const priorScheduleHistory = new Map<string, EnterpriseScheduleHistoryEntry>();
    const corruptedScheduleIds = new Set<string>();
    for (const row of schedRes.value) {
      try {
        const parsed = JSON.parse(row.changesJson);
        if (!Array.isArray(parsed)) {
          corruptedScheduleIds.add(row.requirementId);
          continue;
        }
        priorScheduleHistory.set(row.requirementId, Object.freeze({
          originalPlan: row.originalPlan,
          currentPlan: row.currentPlan,
          changes: Object.freeze(parsed as NextGenChange[])
        }));
      } catch {
        // Fail closed on corrupted schedule_history JSON — NEVER swallow and overwrite!
        corruptedScheduleIds.add(row.requirementId);
      }
    }

    const enterprisePkg = foundation.assets.getEnterprisePackage();
    const businessTimeZone =
      queryOptions?.businessTimeZone ??
      enterprisePkg?.manifest.calendarPolicy?.businessTimeZone ??
      'Asia/Singapore';
    const observedAt = queryOptions?.nowIso ?? nowIso();
    const parsedObservedMs = Date.parse(observedAt);
    const evalTimeMs =
      queryOptions?.evalTimeMs !== undefined && Number.isFinite(queryOptions.evalTimeMs)
        ? queryOptions.evalTimeMs
        : (queryOptions?.nowIso !== undefined || options?.nowIso !== undefined) && Number.isFinite(parsedObservedMs)
          ? parsedObservedMs
          : Date.now();
    const version = foundation.getCommitRevision(subject);

    type MaybeWatermarkFoundation = PersistentAdapterFoundation & {
      listSourceWatermarks?: (
        sub: string,
        epoch: string,
        gen: string,
        spaceId?: string
      ) => AdapterResult<readonly SourceWatermarkInput[]>;
    };
    const listWatermarksFn = (foundation as MaybeWatermarkFoundation).listSourceWatermarks;
    const watermarksRes =
      typeof listWatermarksFn === 'function'
        ? listWatermarksFn(subject, accessEpoch, generation)
        : undefined;
    if (watermarksRes && !watermarksRes.ok) return watermarksRes;
    const sourceWatermarks = watermarksRes?.ok ? watermarksRes.value : undefined;

    const quarantines = foundation.listQuarantines().filter(isQuarantineBlocking);
    const hostArtifacts = toHostArtifacts(artifactsRes.value);
    const personalPerceptionRules = toPersonalRules(rulesRes.value);
    const seenReceipts = new Map<string, number>();
    const upsertSeen = (key: string, rev: number): void => {
      const prev = seenReceipts.get(key);
      if (prev === undefined || rev > prev) {
        seenReceipts.set(key, rev);
      }
    };
    for (const r of seenRes.value) {
      upsertSeen(r.targetKey, r.seenRevision);
      const atMatch = /^(.+)@(\d+)$/.exec(r.targetKey);
      if (atMatch) {
        const parsedRev = Number(atMatch[2]);
        upsertSeen(
          atMatch[1],
          Number.isFinite(parsedRev) ? Math.max(r.seenRevision, parsedRev) : r.seenRevision
        );
      }
    }

    const projectorOptions: ProjectEnterpriseToNextGenOptions = {
      sourceRevision: version,
      observedAt,
      evalTimeMs,
      ...(queryOptions?.epistemicTtlMs !== undefined ? { epistemicTtlMs: queryOptions.epistemicTtlMs } : {}),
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
      ...(sourceWatermarks ? { sourceWatermarks } : {}),
      ...(enterprisePkg?.manifest.identityRules?.length
        ? { identityRules: enterprisePkg.manifest.identityRules }
        : {}),
      personalPerceptionRules,
      hostArtifacts,
      ruleVersion: enterprisePkg
        ? `${enterprisePkg.manifest.packageId}@${enterprisePkg.manifest.packageVersion}`
        : undefined,
      seenReceipts
    };

    const projected = projectEnterpriseToNextGen(
      graphRes.value,
      calRes.value,
      layersRes.value,
      projectorOptions
    );

    const requirements: readonly NextGenRequirement[] =
      corruptedScheduleIds.size === 0
        ? projected.snapshot.requirements
        : Object.freeze(
            projected.snapshot.requirements.map(req => {
              if (!corruptedScheduleIds.has(req.id)) return req;
              const warning = '排期变更历史记录损坏，已按 fail-closed 降级为排期覆盖未知 (scheduleCoverage=unknown)';
              return Object.freeze({
                ...req,
                coverage: 'partial' as const,
                scheduleCoverage: 'unknown' as const,
                changes: Object.freeze([]),
                limitations: Object.freeze(
                  req.limitations.includes(warning) ? [...req.limitations] : [...req.limitations, warning]
                )
              });
            })
          );

    const baseSnapshot =
      requirements === projected.snapshot.requirements
        ? projected.snapshot
        : Object.freeze({ ...projected.snapshot, requirements });

    const today = localDateOf(baseSnapshot.observedAt, businessTimeZone);
    const rawReqStateByProjectedId = new Map<string, (typeof graphRes.value.requirements)[number]['state']>();
    for (const rawReq of graphRes.value.requirements) {
      const mapped = projected.entityIdMap[rawReq.id];
      if (mapped && mapped.kind === 'requirement') {
        rawReqStateByProjectedId.set(mapped.id, rawReq.state);
      }
    }
    const deadlines: NextGenDeadline[] = [];
    for (const req of baseSnapshot.requirements) {
      if (!isRequirementEligibleForDeadline(req, rawReqStateByProjectedId.get(req.id))) continue;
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

    const totalPhases = baseSnapshot.requirements.reduce((sum, r) => sum + r.phases.length, 0);
    const totalLinkedTasks = baseSnapshot.requirements.reduce(
      (sum, r) => sum + r.phases.reduce((ps, p) => ps + p.tasks.length, 0),
      0
    );
    const standaloneCount = baseSnapshot.standaloneTasks?.length ?? 0;

    const digest = fastStableDigest(canonicalStableJson(baseSnapshot));

    // First-Sync Silent Baseline Guarantee ("历史不伪实时"):
    // Suppress unread notices for untouched initial historical baseline items while
    // surfacing genuinely new or updated post-baseline deltas and schedule changes.
    let effectiveUnread: readonly NextGenNotice[] | undefined = projected.unread;
    if (effectiveUnread !== undefined && baselineRes.value.baselineRevision > 0 && effectiveUnread.length > 0) {
      const { baselineRevision, baselineEntityKeys } = baselineRes.value;
      const quarantinedGroupSet = new Set(quarantines.map(q => q.groupKey));
      const mutedSourceSet = new Set(
        personalPerceptionRules
          .filter(r => r.kind === 'mute-source' && r.target.trim().length > 0)
          .map(r => r.target.trim().toLowerCase())
      );
      const isMuted = (src: string | undefined): boolean =>
        Boolean(src && mutedSourceSet.has(src.trim().toLowerCase()));
      const resolveGroup = (explicit: string | undefined, rawMeta: Readonly<Record<string, unknown>> | undefined): string | undefined => {
        if (explicit && explicit.trim().length > 0) return explicit.trim();
        const mg = rawMeta?.groupKey;
        return typeof mg === 'string' && mg.trim().length > 0 ? mg.trim() : undefined;
      };

      const docBaselineFlags: boolean[] = [];
      const eventBaselineFlags: boolean[] = [];
      const evidenceBaselineFlags: boolean[] = [];
      const projectedDocRawIds = new Set<string>();
      const projectedDiscRawIds = new Set<string>();

      for (const doc of graphRes.value.documents ?? []) {
        const gk = resolveGroup(doc.groupKey, doc.rawMeta);
        if ((gk && quarantinedGroupSet.has(gk)) || isMuted(doc.sourceInstanceId)) continue;
        projectedDocRawIds.add(doc.entityId);
        const rawId = doc.entityId || doc.id || '';
        docBaselineFlags.push(baselineEntityKeys.has(`work.document:${rawId}`));
      }
      for (const disc of graphRes.value.discussions ?? []) {
        const gk = resolveGroup(disc.groupKey, disc.rawMeta);
        if ((gk && quarantinedGroupSet.has(gk)) || isMuted(disc.sourceInstanceId)) continue;
        projectedDiscRawIds.add(disc.entityId);
        const rawId = disc.entityId || disc.id || '';
        eventBaselineFlags.push(baselineEntityKeys.has(`work.discussion:${rawId}`));
      }
      for (const code of graphRes.value.codeActivities) {
        if (quarantinedGroupSet.has(code.groupKey) || isMuted(code.source.sourceInstanceId)) continue;
        if (projectedDocRawIds.has(code.id) || projectedDiscRawIds.has(code.id)) continue;
        const isBase = baselineEntityKeys.has(`${code.kind}:${code.id}`);
        if (code.source.resourceType === 'wiki.page' || code.source.resourceType === 'confluence.page') {
          docBaselineFlags.push(isBase);
          continue;
        }
        eventBaselineFlags.push(isBase);
        const isLegacyDisc =
          code.source.resourceType === 'chat.message' || code.source.resourceType === 'mattermost.post';
        if (projected.entityIdMap[code.id]?.requirementId && !isLegacyDisc) {
          evidenceBaselineFlags.push(isBase);
        }
      }
      for (const delivery of graphRes.value.deliveryRecords) {
        if (quarantinedGroupSet.has(delivery.groupKey) || isMuted(delivery.source.sourceInstanceId)) continue;
        const isBase = baselineEntityKeys.has(`${delivery.kind}:${delivery.id}`);
        eventBaselineFlags.push(isBase);
        if (projected.entityIdMap[delivery.id]?.requirementId) {
          evidenceBaselineFlags.push(isBase);
        }
      }

      const baselinedDocIds = new Set<string>();
      for (let i = 0; i < baseSnapshot.documents.length && i < docBaselineFlags.length; i += 1) {
        if (docBaselineFlags[i]) baselinedDocIds.add(baseSnapshot.documents[i]!.id);
      }
      const nonPersonalEvents = baseSnapshot.events.filter(ev => ev.source !== 'personal-perception');
      const baselinedEventIds = new Set<string>();
      for (let i = 0; i < nonPersonalEvents.length && i < eventBaselineFlags.length; i += 1) {
        if (eventBaselineFlags[i]) baselinedEventIds.add(nonPersonalEvents[i]!.id);
      }
      const baselinedEvidenceIds = new Set<string>();
      for (let i = 0; i < baseSnapshot.evidence.length && i < evidenceBaselineFlags.length; i += 1) {
        if (evidenceBaselineFlags[i]) baselinedEvidenceIds.add(baseSnapshot.evidence[i]!.id);
      }

      effectiveUnread = Object.freeze(
        effectiveUnread.filter(notice => {
          if (notice.kind === 'document') return !baselinedDocIds.has(notice.id);
          if (notice.kind === 'event') return !baselinedEventIds.has(notice.id);
          if (notice.kind === 'evidence') return !baselinedEvidenceIds.has(notice.id);
          if (notice.kind === 'change') {
            const atMatch = /@(\d+)$/.exec(notice.receipt);
            const rev = atMatch ? Number(atMatch[1]) : Number.POSITIVE_INFINITY;
            return !(Number.isFinite(rev) && rev <= baselineRevision);
          }
          return true;
        })
      );
    }

    // Read-only Local Viewer Identity preference (NEVER mutates baseSnapshot.people or enterprise facts).
    const confirmedViewer = queryOptions?.subjectPersonId
      ? undefined
      : foundation.getSubjectViewerIdentity(subject);
    let effectiveViewerPersonId = projected.viewerPersonId;
    if (confirmedViewer) {
      const matchedPerson = baseSnapshot.people.find(
        p => p.id === confirmedViewer.personId || p.name === confirmedViewer.personId
      );
      if (matchedPerson) {
        effectiveViewerPersonId = matchedPerson.id;
      } else if (baseSnapshot.people.length === 0) {
        effectiveViewerPersonId = confirmedViewer.personId;
      }
    }

    const workspaceSnapshot: NextGenWorkspaceSnapshot = Object.freeze({
      ...baseSnapshot,
      schema: 'worknerve.nextgen.workspace.v1',
      version,
      digest,
      command: 'unified-business-context.query',
      committedAt: baseSnapshot.observedAt,
      stats: Object.freeze({
        requirements: baseSnapshot.requirements.length,
        activeRequirements: baseSnapshot.requirements.filter(r => r.lifecycle === 'active').length,
        completedRequirements: baseSnapshot.requirements.filter(r => r.lifecycle === 'completed').length,
        phases: totalPhases,
        tasks: totalLinkedTasks + standaloneCount,
        standaloneTasks: standaloneCount,
        people: baseSnapshot.people.length,
        documents: baseSnapshot.documents.length,
        systems: baseSnapshot.systems.length,
        events: baseSnapshot.events.length,
        evidence: baseSnapshot.evidence.length,
        agentActivities: baseSnapshot.agentActivities.length,
        edges: baseSnapshot.edges.length
      }),
      outlook: Object.freeze({
        date: today,
        deadlines: Object.freeze(deadlines),
        clock: 'system'
      }),
      ...(effectiveUnread !== undefined ? { unread: effectiveUnread } : {})
    });

    return {
      ok: true,
      value: Object.freeze({
        snapshot: workspaceSnapshot,
        mapLayers: projected.mapLayers,
        ...(effectiveViewerPersonId ? { viewerPersonId: effectiveViewerPersonId } : {}),
        ...(effectiveUnread !== undefined
          ? { unread: effectiveUnread, unreadCount: effectiveUnread.length }
          : {})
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
    const quarantinedSet = new Set(
      foundation.listQuarantines().filter(isQuarantineBlocking).map(q => q.groupKey)
    );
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
    for (const doc of snap.documents) {
      const id = doc.entityId || doc.id;
      if (!id) continue;
      register(
        { id, kind: doc.kind, title: doc.title, source: doc.source?.sourceInstanceId ?? doc.sourceInstanceId, groupKey: doc.groupKey },
        [doc.source?.externalId]
      );
    }
    for (const disc of snap.discussions) {
      const id = disc.entityId || disc.id;
      if (!id) continue;
      register(
        { id, kind: disc.kind, title: disc.title, source: disc.source?.sourceInstanceId ?? disc.sourceInstanceId, groupKey: disc.groupKey },
        [disc.source?.externalId]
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
    const quarantines = new Map(
      foundation.listQuarantines().filter(isQuarantineBlocking).map(q => [q.groupKey, q])
    );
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
      for (const doc of snap.documents) {
        const id = doc.entityId || doc.id;
        if (id === target || doc.source?.externalId === target) {
          found = {
            id: id!,
            kind: doc.kind,
            title: doc.title,
            groupKey: doc.groupKey ?? 'documents',
            sourceInstanceId: doc.source?.sourceInstanceId ?? doc.sourceInstanceId,
            evidenceRefs: doc.evidenceRefs ?? (doc.url ? [doc.url] : []),
            observedAt: doc.updatedAt ?? nowIso(),
            fields: ['title', 'version', 'updatedAt', 'author']
          };
          break;
        }
      }
    }
    if (!found) {
      for (const disc of snap.discussions) {
        const id = disc.entityId || disc.id;
        if (id === target || disc.source?.externalId === target) {
          found = {
            id: id!,
            kind: disc.kind,
            title: disc.title,
            groupKey: disc.groupKey ?? 'discussions',
            sourceInstanceId: disc.source?.sourceInstanceId ?? disc.sourceInstanceId,
            evidenceRefs: disc.evidenceRefs ?? (disc.url ? [disc.url] : []),
            observedAt: disc.occurredAt ?? nowIso(),
            fields: ['title', 'occurredAt', 'author', 'channelName']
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
        ...(q ? { quarantineStatus: q.status, quarantineReason: q.reason } : {}),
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

    const quarantines = foundation
      .listQuarantines()
      .filter(isQuarantineBlocking)
      .map(q =>
        Object.freeze({
          groupKey: q.groupKey,
          reason: q.reason,
          status: q.status,
          ...(q.pendingSince ? { pendingSince: q.pendingSince } : {}),
          ...(q.feedbackId ? { feedbackId: q.feedbackId } : {}),
          quarantinedAt: q.quarantinedAt
        })
      );

    const openFeedbackCount = foundation
      .listFeedbackRecords()
      .filter(f => f.status === 'quarantined' || f.status === 'open').length;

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

  /**
   * Atomically triages and commits PER-002 personal perception rules or ED-07
   * enterprise semantic quarantines alongside `feedback_triage` in ONE transaction.
   */
  function submitFeedback(
    subject: string,
    accessEpoch: string,
    generation: string,
    input: SubmitBusinessFeedbackInput
  ): AdapterResult<SubmitBusinessFeedbackResult> {
    if (input.principalKind !== undefined && input.principalKind !== 'human') {
      return {
        ok: false,
        error: {
          code: 'forbidden',
          message: 'Only human principals may submit feedback mutations'
        }
      };
    }
    if (!foundation.isAuthorized(subject, accessEpoch, generation)) {
      return { ok: false, error: { code: 'revoked', message: 'Subject revoked or stale epoch' } };
    }

    const isCorrelationFeedback =
      input.category === 'correlation-error' ||
      (!input.category &&
        !input.perceptionRule &&
        !/偏好|静音|隐藏|置顶|别名|只看|mute|pin|alias|personal|preference/i.test(`${input.summary} ${input.detail ?? ''}`) &&
        /关联|错绑|链接|分支|correlat|link/i.test(`${input.summary} ${input.detail ?? ''}`));

    let inferredGroupKey: string | undefined;
    if (!input.groupKey && input.targetId?.trim()) {
      if (isCorrelationFeedback) {
        // T3-04: Never derive a broad entity groupKey (e.g. 'req-status') for correlation errors,
        // which would quarantine and wipe every requirement from that platform!
        inferredGroupKey = `correlation:${input.targetId.trim()}`;
      } else {
        const ev = evidence(subject, accessEpoch, generation, input.targetId);
        if (ev.ok && ev.value.groupKey) inferredGroupKey = ev.value.groupKey;
      }
    }

    const decision = triageFeedbackSubmission({
      ...input,
      ...(inferredGroupKey ? { inferredGroupKey } : {})
    });

    const createdAt = nowIso();
    const feedbackId = `fb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

    if (decision.kind === 'personal-rule') {
      const ruleId = `per-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      const ruleEntry: PerceptionRuleEntry = Object.freeze({
        subject,
        ruleId,
        kind: decision.ruleKind,
        target: decision.ruleTarget,
        value: decision.ruleValue ?? null,
        reason: decision.sanitizedDetail,
        confirmedAt: createdAt
      });

      const feedback: FeedbackTriageRecord = Object.freeze({
        feedbackId,
        subject,
        category: decision.category,
        ...(input.targetId ? { targetId: input.targetId } : {}),
        summary: decision.sanitizedSummary,
        sanitizedDetail: decision.sanitizedDetail,
        status: 'confirmed-local',
        createdAt,
        resolvedAt: createdAt,
        resolutionNote: decision.resolutionNote
      });

      const feedbackEntry: FeedbackTriageEntry = Object.freeze({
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

      const commitRes = foundation.submitFeedbackAtomic({
        subject,
        accessEpoch,
        generation,
        feedback: feedbackEntry,
        perceptionRule: ruleEntry
      });
      if (!commitRes.ok) return commitRes;

      const appliedPersonalRule: PersonalPerceptionRule = Object.freeze({
        ruleId: ruleEntry.ruleId,
        subject: ruleEntry.subject,
        kind: decision.ruleKind,
        target: ruleEntry.target,
        ...(ruleEntry.value !== null ? { value: ruleEntry.value } : {}),
        reason: ruleEntry.reason,
        confirmedAt: ruleEntry.confirmedAt
      });

      return {
        ok: true,
        value: Object.freeze({ feedback, appliedPersonalRule })
      };
    }

    if (decision.kind === 'record-only') {
      const feedback: FeedbackTriageRecord = Object.freeze({
        feedbackId,
        subject,
        category: decision.category,
        ...(input.targetId ? { targetId: input.targetId } : {}),
        summary: decision.sanitizedSummary,
        sanitizedDetail: decision.sanitizedDetail,
        status: 'open',
        createdAt
      });

      const feedbackEntry: FeedbackTriageEntry = Object.freeze({
        feedbackId: feedback.feedbackId,
        subject: feedback.subject,
        category: feedback.category,
        targetId: feedback.targetId ?? null,
        groupKey: null,
        summary: feedback.summary,
        sanitizedDetail: feedback.sanitizedDetail,
        status: feedback.status,
        createdAt: feedback.createdAt,
        resolvedAt: null,
        resolutionNote: null
      });

      const commitRes = foundation.submitFeedbackAtomic({
        subject,
        accessEpoch,
        generation,
        feedback: feedbackEntry
      });
      if (!commitRes.ok) return commitRes;

      return {
        ok: true,
        value: Object.freeze({ feedback })
      };
    }

    const feedback: FeedbackTriageRecord = Object.freeze({
      feedbackId,
      subject,
      category: decision.category,
      ...(input.targetId ? { targetId: input.targetId } : {}),
      groupKey: decision.groupKey,
      summary: decision.sanitizedSummary,
      sanitizedDetail: decision.sanitizedDetail,
      status: 'quarantined',
      createdAt
    });

    const feedbackEntry: FeedbackTriageEntry = Object.freeze({
      feedbackId: feedback.feedbackId,
      subject: feedback.subject,
      category: feedback.category,
      targetId: feedback.targetId ?? null,
      groupKey: decision.groupKey,
      summary: feedback.summary,
      sanitizedDetail: feedback.sanitizedDetail,
      status: feedback.status,
      createdAt: feedback.createdAt,
      resolvedAt: null,
      resolutionNote: null
    });

    const commitRes = foundation.submitFeedbackAtomic({
      subject,
      accessEpoch,
      generation,
      feedback: feedbackEntry,
      quarantine: {
        groupKey: decision.groupKey,
        reason: decision.quarantineReason,
        feedbackId,
        quarantinedAt: createdAt,
        status: 'active'
      }
    });
    if (!commitRes.ok) return commitRes;

    return {
      ok: true,
      value: Object.freeze({
        feedback,
        quarantinedGroupKey: decision.groupKey
      })
    };
  }

  function listFeedbackRecords(
    filter?: Readonly<{ status?: FeedbackTriageEntry['status']; openOnly?: boolean }>
  ): readonly FeedbackTriageEntry[] {
    const all = foundation.listFeedbackRecords();
    if (!filter) return all;
    return Object.freeze(
      all.filter(item => {
        if (filter.openOnly && item.status !== 'quarantined' && item.status !== 'open') return false;
        if (filter.status && item.status !== filter.status) return false;
        return true;
      })
    );
  }

  function deletePerceptionRule(
    subject: string,
    accessEpoch: string,
    generation: string,
    ruleId: string
  ): AdapterResult<Readonly<{ deleted: boolean }>> {
    return foundation.deletePerceptionRule(subject, accessEpoch, generation, ruleId);
  }

  function recoverQuarantinedGroup(groupKey: string, resolutionNote?: string): boolean {
    return foundation.verifyAndResolveQuarantine(
      groupKey,
      resolutionNote ?? `Explicitly recovered at ${nowIso()}`,
      false
    );
  }

  function listQuarantines(
    filter?: Readonly<{ includeResolved?: boolean }>
  ): readonly QuarantineRecordEntry[] {
    return foundation.listQuarantines(filter);
  }

  function recordSeenReceipt(
    subject: string,
    accessEpoch: string,
    generation: string,
    targetKey: string,
    seenRevision?: number
  ): AdapterResult<SeenReceiptRecord> {
    return foundation.recordSeenReceipt(subject, accessEpoch, generation, targetKey, seenRevision);
  }

  function listSeenReceipts(
    subject: string,
    accessEpoch: string,
    generation: string
  ): AdapterResult<readonly SeenReceiptRecord[]> {
    return foundation.listSeenReceipts(subject, accessEpoch, generation);
  }

  /**
   * Stages & verifies candidate package via `verifyAfterInstall` BEFORE committing to SQLite
   * or mutating live `base.assets` (P0-2). On commit, enforces J02-A (`STRUCTURE.md` §13.6.1):
   * transitions matching active quarantines to `'pending-verification'` rather than clearing
   * them prematurely before post-upgrade sync/replay verifies real records.
   */
  async function installWithRollback(
    manifest: TrustedAssetPackageManifest,
    approval: ExternalApprovalRecord,
    verifyAfterInstall?: (
      installed: Readonly<{ packageId: string; packageVersion: string; digest: string }>
    ) => Promise<Readonly<{ ok: true } | { ok: false; reason: string }>>
  ): Promise<InstallWithRollbackResult> {
    const previous = foundation.listInstalledPackages().find(p => p.scope === 'enterprise');
    const staged = await foundation.stageAssetPackageInstall(manifest, approval);
    if (!staged.ok) {
      return Object.freeze({
        ok: false,
        rolledBack: false,
        reason: staged.error.message ?? staged.error.code
      });
    }

    const digest = staged.value.digest;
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
        // Staged package never polluted SQLite installed_assets or live base.assets;
        // permanently tombstone bad digest so it can never be installed later.
        foundation.markDigestKnownBad(digest, { revoked: true });
        return Object.freeze({
          ok: false,
          rolledBack: Boolean(previous),
          ...(previous ? { restoredPackageVersion: previous.packageVersion } : {}),
          markedKnownBadDigest: digest,
          reason: `升级验证失败已自动回滚并标记失信摘要: ${verifyResult.reason}`
        });
      }
    }

    const committed = staged.value.commit();
    const at = nowIso();

    const addressedGroups = new Set<string>([
      ...manifest.semantics.map(s => s.groupKey),
      ...manifest.correlationRules.map(r => r.groupKey),
      ...manifest.authorities.map(a => a.groupKey),
      ...(manifest.customModules ?? []).map(m => m.groupKey),
      ...(committed.revisionImpact?.affectedGroups ?? [])
    ]);

    const activeQuarantines = foundation.listQuarantines();
    const transitions = evaluateKnowledgeGuardTransition(activeQuarantines, {
      kind: 'package-installed',
      packageId: manifest.packageId,
      packageVersion: manifest.packageVersion,
      digest,
      addressedGroups,
      at
    });

    const pendingQuarantines: string[] = [];
    for (const t of transitions) {
      if (foundation.markQuarantinePendingVerification(t.groupKey, at)) {
        pendingQuarantines.push(t.groupKey);
      }
    }

    return Object.freeze({
      ok: true,
      packageId: manifest.packageId,
      packageVersion: manifest.packageVersion,
      digest,
      pendingQuarantines: Object.freeze(pendingQuarantines),
      clearedQuarantines: Object.freeze([])
    });
  }

  function leaveSpace(subject: string): void {
    foundation.revokeSubject(subject);
  }

  return Object.freeze({
    queryWorkspace,
    traverse,
    evidence,
    capabilities,
    submitFeedback,
    listFeedbackRecords,
    deletePerceptionRule,
    recoverQuarantinedGroup,
    listQuarantines,
    recordSeenReceipt,
    listSeenReceipts,
    installWithRollback,
    leaveSpace
  });
}
