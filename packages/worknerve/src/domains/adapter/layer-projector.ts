// Pure deterministic Custom Workbench Layer Projector (ADR-0005).
// Evaluates enterprise-shared layer presets and per-subject personal custom layers
// strictly over ALREADY-AUTHORIZED subject facts (CorrelationSnapshot + Calendars).
// Zero I/O, zero arbitrary code evaluation, zero privilege escalation.

import type {
  CalendarCandidate,
  CustomLayerFilter,
  CustomLayerPresentation,
  CustomLayerScope,
  CustomLayerSpec,
  NormalizedEntityKind
} from '@worknerve/contracts/adapter-sdk';
import type { CorrelationSnapshot } from './correlation-engine.ts';

export type ProjectedLayerItem = Readonly<{
  itemKind: NormalizedEntityKind | 'calendar.day' | 'relation' | 'ambiguity';
  id: string;
  displayId?: string;
  title: string;
  date?: string;
  status?: string;
  sourceInstanceId?: string;
  resourceType?: string;
  groupKey?: string;
  locator?: string;
  meta?: Readonly<Record<string, string | number | boolean>>;
}>;

export type ProjectedLayerView = Readonly<{
  layerId: string;
  scope: CustomLayerScope;
  overridesEnterprise?: boolean;
  version: string;
  title: string;
  description?: string;
  presentation: CustomLayerPresentation;
  visible: boolean;
  order: number;
  groupKey: string;
  itemCount: number;
  items: readonly ProjectedLayerItem[];
}>;

export type ProjectCustomLayersInput = Readonly<{
  enterpriseLayers: readonly CustomLayerSpec[];
  personalLayers: readonly CustomLayerSpec[];
  snapshot: CorrelationSnapshot;
  calendars: readonly CalendarCandidate[];
  maxItemsPerLayer?: number;
}>;

function matchesStringSet(allowed: readonly string[] | undefined, value: string | undefined): boolean {
  if (!allowed || allowed.length === 0) return true;
  if (!value) return false;
  return allowed.includes(value);
}

function matchesTitle(needle: string | undefined, text: string | undefined): boolean {
  if (!needle || needle.trim().length === 0) return true;
  if (!text) return false;
  return text.toLowerCase().includes(needle.trim().toLowerCase());
}

function wantsKind(filter: CustomLayerFilter, kind: NormalizedEntityKind): boolean {
  if (!filter.entityKinds || filter.entityKinds.length === 0) return true;
  return filter.entityKinds.includes(kind);
}

function hasAnyEntityFilter(filter: CustomLayerFilter): boolean {
  if (filter.calendarRoles && filter.calendarRoles.length > 0 && (!filter.entityKinds || filter.entityKinds.length === 0)) {
    return false;
  }
  if (filter.includeAmbiguitiesOnly === true && (!filter.entityKinds || filter.entityKinds.length === 0)) {
    return false;
  }
  return true;
}

function evaluateLayerItems(
  filter: CustomLayerFilter,
  snapshot: CorrelationSnapshot,
  calendars: readonly CalendarCandidate[],
  maxItems: number
): readonly ProjectedLayerItem[] {
  const items: ProjectedLayerItem[] = [];
  const pushBounded = (item: ProjectedLayerItem): boolean => {
    if (items.length >= maxItems) return false;
    items.push(Object.freeze(item));
    return true;
  };

  if (hasAnyEntityFilter(filter)) {
    // 1) Requirements
    if (wantsKind(filter, 'work.requirement') && !filter.standaloneOnly && !filter.linkedOnly && !filter.taskTypes?.length && !filter.deliveryStatuses?.length) {
      for (const req of snapshot.requirements) {
        if (!matchesStringSet(filter.sourceInstanceIds, req.source.sourceInstanceId)) continue;
        if (!matchesStringSet(filter.resourceTypes, req.source.resourceType)) continue;
        if (!matchesStringSet(filter.groupKeys, req.groupKey)) continue;
        if (!matchesStringSet(filter.completionStates, req.state.completion)) continue;
        if (!matchesStringSet(filter.phases, req.state.phase)) continue;
        if (!matchesStringSet(filter.ownerRefs, req.ownerRef)) continue;
        if (!matchesTitle(filter.titleContains, `${req.displayId ?? ''} ${req.title}`)) continue;
        if (!pushBounded({
          itemKind: 'work.requirement',
          id: req.id,
          ...(req.displayId ? { displayId: req.displayId } : {}),
          title: req.title,
          ...(req.plannedDate || req.actualDate ? { date: req.plannedDate ?? req.actualDate } : {}),
          status: `${req.state.phase ?? 'unknown'}/${req.state.completion}`,
          sourceInstanceId: req.source.sourceInstanceId,
          resourceType: req.source.resourceType,
          groupKey: req.groupKey,
          ...(req.source.locator ? { locator: req.source.locator } : {}),
          ...(req.ownerRef ? { meta: Object.freeze({ ownerRef: req.ownerRef }) } : {})
        })) break;
      }
    }

    // 2) Tasks (linked & standalone)
    if (!filter.deliveryStatuses?.length) {
      for (const task of snapshot.tasks) {
        if (!wantsKind(filter, task.kind)) continue;
        if (filter.standaloneOnly && task.requirementRef) continue;
        if (filter.linkedOnly && !task.requirementRef) continue;
        if (!matchesStringSet(filter.sourceInstanceIds, task.source.sourceInstanceId)) continue;
        if (!matchesStringSet(filter.resourceTypes, task.source.resourceType)) continue;
        if (!matchesStringSet(filter.groupKeys, task.groupKey)) continue;
        if (!matchesStringSet(filter.taskTypes, task.taskType)) continue;
        if (!matchesStringSet(filter.completionStates, task.state.completion)) continue;
        if (!matchesStringSet(filter.phases, task.state.phase)) continue;
        if (!matchesStringSet(filter.ownerRefs, task.ownerRef)) continue;
        if (!matchesTitle(filter.titleContains, `${task.displayId ?? ''} ${task.title}`)) continue;
        if (!pushBounded({
          itemKind: task.kind,
          id: task.id,
          ...(task.displayId ? { displayId: task.displayId } : {}),
          title: task.title,
          ...(task.plannedDate || task.actualDate ? { date: task.plannedDate ?? task.actualDate } : {}),
          status: `${task.state.phase ?? 'unknown'}/${task.state.completion}`,
          sourceInstanceId: task.source.sourceInstanceId,
          resourceType: task.source.resourceType,
          groupKey: task.groupKey,
          ...(task.source.locator ? { locator: task.source.locator } : {}),
          meta: Object.freeze({
            standalone: !task.requirementRef,
            ...(task.taskType ? { taskType: task.taskType } : {}),
            ...(task.requirementRef ? { requirementRef: task.requirementRef } : {})
          })
        })) break;
      }
    }

    // 3) Code Activities
    if (!filter.standaloneOnly && !filter.linkedOnly && !filter.taskTypes?.length && !filter.completionStates?.length && !filter.phases?.length && !filter.deliveryStatuses?.length) {
      for (const code of snapshot.codeActivities) {
        if (!wantsKind(filter, code.kind)) continue;
        if (!matchesStringSet(filter.sourceInstanceIds, code.source.sourceInstanceId)) continue;
        if (!matchesStringSet(filter.resourceTypes, code.source.resourceType)) continue;
        if (!matchesStringSet(filter.groupKeys, code.groupKey)) continue;
        if (!matchesStringSet(filter.ownerRefs, code.authorRef)) continue;
        const label = code.title ?? code.message ?? code.branch ?? code.commitSha ?? code.id;
        if (!matchesTitle(filter.titleContains, `${code.branch ?? ''} ${label}`)) continue;
        if (!pushBounded({
          itemKind: code.kind,
          id: code.id,
          ...(code.branch ? { displayId: code.branch } : {}),
          title: label,
          ...(code.mergedAt ? { date: code.mergedAt.slice(0, 10) } : {}),
          sourceInstanceId: code.source.sourceInstanceId,
          resourceType: code.source.resourceType,
          groupKey: code.groupKey,
          ...(code.commitSha ? { meta: Object.freeze({ commitSha: code.commitSha.slice(0, 12), repository: code.repository }) } : {})
        })) break;
      }
    }

    // 4) Delivery Records (Builds & Deployments)
    if (!filter.standaloneOnly && !filter.linkedOnly && !filter.taskTypes?.length && !filter.completionStates?.length && !filter.phases?.length) {
      for (const del of snapshot.deliveryRecords) {
        if (!wantsKind(filter, del.kind)) continue;
        if (!matchesStringSet(filter.sourceInstanceIds, del.source.sourceInstanceId)) continue;
        if (!matchesStringSet(filter.resourceTypes, del.source.resourceType)) continue;
        if (!matchesStringSet(filter.groupKeys, del.groupKey)) continue;
        if (!matchesStringSet(filter.deliveryStatuses, del.status)) continue;
        if (!matchesTitle(filter.titleContains, `${del.jobName} ${del.branch ?? ''} ${del.environment ?? ''}`)) continue;
        if (!pushBounded({
          itemKind: del.kind,
          id: del.id,
          displayId: del.jobName,
          title: `${del.jobName}${del.branch ? ' (' + del.branch + ')' : ''}`,
          date: del.observedAt.slice(0, 10),
          status: del.status,
          sourceInstanceId: del.source.sourceInstanceId,
          resourceType: del.source.resourceType,
          groupKey: del.groupKey,
          meta: Object.freeze({
            ...(del.environment ? { environment: del.environment } : {}),
            ...(del.commitSha ? { commitSha: del.commitSha.slice(0, 12) } : {})
          })
        })) break;
      }
    }

    // 4b) Documents (work.document) & Discussions (work.discussion)
    if (
      !filter.standaloneOnly &&
      !filter.linkedOnly &&
      !filter.taskTypes?.length &&
      !filter.completionStates?.length &&
      !filter.phases?.length &&
      !filter.deliveryStatuses?.length
    ) {
      for (const doc of snapshot.documents ?? []) {
        if (!wantsKind(filter, doc.kind)) continue;
        const docId = doc.entityId || doc.id;
        if (!docId) continue;
        const sourceInstanceId = doc.source?.sourceInstanceId ?? doc.sourceInstanceId;
        const resourceType = doc.source?.resourceType ?? doc.resourceType;
        const groupKey =
          doc.groupKey ?? (typeof doc.rawMeta?.groupKey === 'string' ? doc.rawMeta.groupKey : undefined);
        const displayId =
          typeof doc.rawMeta?.displayId === 'string' ? doc.rawMeta.displayId : doc.source?.externalId;
        const locator = doc.source?.locator ?? doc.url;
        if (!matchesStringSet(filter.sourceInstanceIds, sourceInstanceId)) continue;
        if (!matchesStringSet(filter.resourceTypes, resourceType)) continue;
        if (!matchesStringSet(filter.groupKeys, groupKey)) continue;
        if (!matchesStringSet(filter.ownerRefs, doc.author)) continue;
        if (!matchesTitle(filter.titleContains, `${displayId ?? ''} ${doc.title} ${doc.summary ?? ''}`)) continue;
        if (
          !pushBounded({
            itemKind: doc.kind,
            id: docId,
            ...(displayId ? { displayId } : {}),
            title: doc.title,
            ...(doc.updatedAt ? { date: doc.updatedAt.slice(0, 10) } : {}),
            ...(doc.version ? { status: `v${doc.version.replace(/^v/i, '')}` } : {}),
            sourceInstanceId,
            resourceType,
            ...(groupKey ? { groupKey } : {}),
            ...(locator ? { locator } : {}),
            ...(doc.spaceKey || doc.author
              ? {
                  meta: Object.freeze({
                    ...(doc.spaceKey ? { spaceKey: doc.spaceKey } : {}),
                    ...(doc.author ? { author: doc.author } : {})
                  })
                }
              : {})
          })
        )
          break;
      }

      for (const disc of snapshot.discussions ?? []) {
        if (!wantsKind(filter, disc.kind)) continue;
        const discId = disc.entityId || disc.id;
        if (!discId) continue;
        const sourceInstanceId = disc.source?.sourceInstanceId ?? disc.sourceInstanceId;
        const resourceType = disc.source?.resourceType ?? disc.resourceType;
        const groupKey =
          disc.groupKey ?? (typeof disc.rawMeta?.groupKey === 'string' ? disc.rawMeta.groupKey : undefined);
        const displayId =
          typeof disc.rawMeta?.displayId === 'string' ? disc.rawMeta.displayId : disc.source?.externalId;
        const locator = disc.source?.locator ?? disc.url;
        if (!matchesStringSet(filter.sourceInstanceIds, sourceInstanceId)) continue;
        if (!matchesStringSet(filter.resourceTypes, resourceType)) continue;
        if (!matchesStringSet(filter.groupKeys, groupKey)) continue;
        if (!matchesStringSet(filter.ownerRefs, disc.author)) continue;
        if (
          !matchesTitle(
            filter.titleContains,
            `${displayId ?? ''} ${disc.title} ${disc.body ?? ''} ${disc.channelName ?? ''}`
          )
        )
          continue;
        if (
          !pushBounded({
            itemKind: disc.kind,
            id: discId,
            ...(displayId ? { displayId } : {}),
            title: disc.title,
            ...(disc.occurredAt ? { date: disc.occurredAt.slice(0, 10) } : {}),
            ...(disc.channelName ? { status: disc.channelName } : {}),
            sourceInstanceId,
            resourceType,
            ...(groupKey ? { groupKey } : {}),
            ...(locator ? { locator } : {}),
            ...(disc.channelName || disc.author
              ? {
                  meta: Object.freeze({
                    ...(disc.channelName ? { channelName: disc.channelName } : {}),
                    ...(disc.author ? { author: disc.author } : {})
                  })
                }
              : {})
          })
        )
          break;
      }
    }
  }

  // 5) Calendar Days (overlay bands: freeze windows, statutory holidays, workdays)
  if (filter.calendarRoles && filter.calendarRoles.length > 0) {
    for (const cal of calendars) {
      if (!filter.calendarRoles.includes(cal.calendarRole)) continue;
      if (!matchesStringSet(filter.sourceInstanceIds, cal.source.sourceInstanceId)) continue;
      for (const day of cal.days) {
        if (!matchesTitle(filter.titleContains, day.label)) continue;
        if (!pushBounded({
          itemKind: 'calendar.day',
          id: `${cal.id}:${day.date}`,
          displayId: day.date,
          title: day.label,
          date: day.date,
          status: day.kind,
          sourceInstanceId: cal.source.sourceInstanceId,
          resourceType: 'calendar.day',
          groupKey: cal.groupKey,
          meta: Object.freeze({ calendarRole: cal.calendarRole })
        })) break;
      }
    }
  }

  // 6) Relations & Candidate Ambiguities
  if (filter.includeRelations === true || filter.includeAmbiguitiesOnly === true) {
    for (const rel of snapshot.relations) {
      if (filter.includeAmbiguitiesOnly && rel.status !== 'candidate') continue;
      if (!pushBounded({
        itemKind: rel.status === 'candidate' ? 'ambiguity' : 'relation',
        id: rel.relationId,
        displayId: rel.ruleId,
        title: rel.status === 'candidate'
          ? `${rel.fromId} -> [${(rel.candidateTargetIds ?? []).join(', ')}] (${rel.rawValue})`
          : `${rel.fromId} -[${rel.relationType}]-> ${rel.toId ?? ''}`,
        status: rel.status,
        meta: Object.freeze({ relationType: rel.relationType, matchMode: rel.matchMode })
      })) break;
    }
  }

  return Object.freeze(items);
}

/**
 * Merges enterprise-shared layer presets with per-subject personal layers
 * (personal layers may add new layers or override visibility/order/filters for
 * that subject only) and projects ready-to-render items strictly from
 * already-authorized subject facts.
 */
export function projectCustomLayers(
  input: ProjectCustomLayersInput
): readonly ProjectedLayerView[] {
  const maxItems = input.maxItemsPerLayer ?? 200;
  const enterpriseById = new Map<string, CustomLayerSpec>();
  for (const layer of input.enterpriseLayers) {
    enterpriseById.set(layer.layerId, layer);
  }
  const personalById = new Map<string, CustomLayerSpec>();
  for (const layer of input.personalLayers) {
    personalById.set(layer.layerId, layer);
  }

  const merged: Array<Readonly<{ spec: CustomLayerSpec; scope: CustomLayerScope; overridesEnterprise: boolean }>> = [];
  for (const ent of input.enterpriseLayers) {
    const override = personalById.get(ent.layerId);
    if (override) {
      merged.push({ spec: override, scope: 'personal', overridesEnterprise: true });
    } else {
      merged.push({ spec: ent, scope: 'enterprise', overridesEnterprise: false });
    }
  }
  for (const pers of input.personalLayers) {
    if (!enterpriseById.has(pers.layerId)) {
      merged.push({ spec: pers, scope: 'personal', overridesEnterprise: false });
    }
  }

  merged.sort((a, b) => (a.spec.order - b.spec.order) || a.spec.layerId.localeCompare(b.spec.layerId));

  return Object.freeze(
    merged.map(({ spec, scope, overridesEnterprise }) => {
      const items = evaluateLayerItems(spec.filter, input.snapshot, input.calendars, maxItems);
      return Object.freeze({
        layerId: spec.layerId,
        scope,
        ...(overridesEnterprise ? { overridesEnterprise: true } : {}),
        version: spec.version,
        title: spec.title,
        ...(spec.description ? { description: spec.description } : {}),
        presentation: spec.presentation,
        visible: spec.defaultVisible,
        order: spec.order,
        groupKey: spec.groupKey,
        itemCount: items.length,
        items
      });
    })
  );
}
