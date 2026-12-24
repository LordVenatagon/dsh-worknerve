import type { NextGenMapLayer } from '@worknerve/contracts/nextgen';
import { dateOf, day, keyOf, md, taskName, type Target, type View } from '../domain/data.ts';
import { msg, term } from '../i18n/locale.ts';
import type { Spotlight } from '../domain/attention.ts';
import { personalWork, type PersonalWork, type WorkScope } from '../domain/personal.ts';
import type { Reading } from '../domain/signals.ts';
import { intervalLabel, taskInterval } from '../domain/workIntervals.ts';
import {
  ADAPTER_LAYER_PREFIX,
  LEGACY_LAYER_ALIASES,
  adaptNextGenMapLayer,
  factIdentity,
  layerPresets,
  normalizeLayerSelection,
  presetById,
  workScopeDefaultBoost,
  type AdmittedContext,
  type AdmittedFact,
  type CoreFactKind,
  type FactRef,
  type LayerCategory,
  type LayerKind,
  type LayerPresetId,
  type LayerSelection,
  type LayerSpec
} from './layerSpec.ts';

// A fact can occur in several layers. Membership never changes its time,
// business identity, evidence, or the requirement from which it opens.
export type MapFact = AdmittedFact;
export type { LayerCategory, LayerKind, LayerPresetId, LayerSelection, LayerSpec } from './layerSpec.ts';

export type LayerDefinition = {
  id: string;
  label: string;
  icon: string;
  category: LayerCategory;
  kind: LayerKind;
};
export type LayerDefinitionWithCount = LayerDefinition & { count: number };

export type AdmittedFactPool = {
  rows: Map<string, MapFact[]>;
  admitted: Map<string, MapFact>;
  peopleByReq: Map<string, readonly string[]>;
};

export type LayerIndex = {
  definitions: LayerDefinition[];
  specs: ReadonlyMap<string, LayerSpec>;
  rows: Map<string, MapFact[]>;
  peopleByReq: ReadonlyMap<string, readonly string[]>;
};
export type FactSet = { req: string; keys?: string[] };

const order = (a: MapFact, b: MapFact) =>
  b.priority - a.priority ||
  (b.when ?? -Infinity) - (a.when ?? -Infinity) ||
  (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

function stampAt(v: View, at: string) {
  const local = v.time(at).slice(5, 19);
  return local.endsWith(':00') ? local.slice(0, -3) : local;
}

// A document may have both direct phase links and links through tasks.
// Never infer a phase from proximity or a task in another requirement.
function phasesOf(v: View, { req, target: t }: Reading) {
  const local = (id: string) => v.phases.get(id)?.requirementId === req;
  if (t.kind === 'document') {
    const tasks = (v.documentTasks.get(t.id) ?? []).filter(task => task.requirementId === req);
    return [...new Set([...tasks.map(task => task.phaseId), ...v.documents.get(t.id)!.links].filter(local))];
  }
  if (t.kind === 'evidence') {
    const proof = v.evidence.get(t.id)!;
    const phase = v.taskForEvidence(proof)?.phaseId ?? (!proof.taskId && proof.nodeId);
    return phase && local(phase) ? [phase] : [];
  }
  const event = t.kind === 'event' ? v.events.get(t.id) : undefined;
  const ref = t.kind === 'activity' ? v.activity.get(t.id)?.objectId : event?.objectId ?? event?.phaseId;
  if (!ref) return [];
  const task = v.tasks.get(ref);
  const phase = task?.requirementId === req ? task.phaseId : ref;
  return local(phase) && (!event?.phaseId || phase === event.phaseId) ? [phase] : [];
}

// Readings come from the same authorized view as the calendar. Check the
// origin even for IDs which are visible elsewhere on this map.
function inRow(v: View, req: string, record: Reading): record is Reading & { target: { kind: CoreFactKind } } {
  const { target: t, at } = record;
  if (record.req !== req || t.req !== req) return false;
  const place = v.places.get(keyOf(t));
  if (!place || (place.req && place.req !== req)) return false;
  switch (t.kind) {
    case 'document':
      return v.documents.has(t.id) && v.documentOrigin(t.id, req) === req && v.documents.get(t.id)!.updatedAt === at;
    case 'event':
      return place.req === req && v.events.has(t.id) && v.events.get(t.id)!.at === at;
    case 'evidence':
      return place.req === req && v.evidence.has(t.id) && v.evidence.get(t.id)!.observedAt === at;
    case 'activity':
      return (
        v.activity.has(t.id) &&
        v.activity.get(t.id)!.at === at &&
        (place.req === req || v.byId.get(req)!.acts.some(a => a.id === t.id))
      );
    case 'change':
      return place.req === req;
    default:
      return false;
  }
}

// Single trusted producer of MapFacts. Built-in specs and adapter/* definitions
// only select against this admitted pool and never supply facts, dates,
// ownership, or permissions.
export function buildAdmittedFactPool(
  v: View,
  readings: ReadonlyMap<string, readonly Reading[]>,
  _personal?: PersonalWork,
  _acknowledged?: ReadonlySet<string>
): AdmittedFactPool {
  const rows = new Map<string, MapFact[]>();
  const admitted = new Map<string, MapFact>();
  const peopleByReq = new Map<string, readonly string[]>();
  const occurrences = new Set<string>();
  const add = (fact: MapFact & { target: { kind: CoreFactKind } }) => {
    const { req, kind, id } = fact.target;
    const key = factIdentity(req, kind, id);
    if (admitted.has(key) || occurrences.has(fact.key)) return;
    occurrences.add(fact.key);
    admitted.set(key, fact);
    rows.get(req)!.push(fact);
  };
  for (const row of v.rows) {
    const { r } = row;
    rows.set(r.id, []);
    const collaborators = [...new Set(row.peopleIds)].filter(
      personId => v.people.has(personId) && v.places.has('person/' + personId)
    );
    if (collaborators.length) peopleByReq.set(r.id, collaborators);

    for (const phase of r.phases) {
      for (const task of phase.tasks) {
        const target = { kind: 'task' as const, id: task.id, req: r.id };
        if (
          phase.requirementId !== r.id ||
          task.requirementId !== r.id ||
          task.phaseId !== phase.id ||
          v.places.get(keyOf(target))?.req !== r.id ||
          v.tasks.get(task.id) !== task
        ) {
          continue;
        }
        const date = dateOf(task);
        const span = taskInterval(v, task);
        const start = v.eventsByTask.get(task.id)?.at;
        const when = span?.precision === 'minute' ? span.to : date ? day(date) : v.atDay(start);
        const stamp = span
          ? intervalLabel(span)
          : date
            ? (task.actualDate ? msg('实际 ') : msg('计划 ')) + md(date)
            : start
              ? msg('开始 ') + stampAt(v, start)
              : msg('日期未知');
        const result = v.checks.get(task.id)?.result;
        const priority = task.reference?.stale
          ? 5
          : result === 'failed' || result === 'mixed'
            ? 14
            : task.state === 'blocked'
              ? 13
              : task.state === 'active'
                ? 10
                : task.state === 'done'
                  ? 4
                  : 5;
        add({
          key: factIdentity(r.id, 'task', task.id),
          target,
          phases: [phase.id],
          title: taskName(task, phase),
          detail: term(v.result(task)),
          stamp,
          when,
          priority,
          groups: []
        });
      }
    }
    for (const record of readings.get(r.id) ?? []) {
      if (!inRow(v, r.id, record)) continue;
      const target = { kind: record.target.kind, id: record.target.id, req: r.id };
      add({
        key: factIdentity(r.id, target.kind, record.key),
        target,
        phases: phasesOf(v, record),
        title: record.title,
        detail: record.detail,
        stamp: record.at ? stampAt(v, record.at) : msg('日期未知'),
        when: record.when,
        priority: record.priority,
        groups: []
      });
    }
    rows.get(r.id)!.sort(order);
  }
  return { rows, admitted, peopleByReq };
}

function collectByKinds(ctx: AdmittedContext, kinds: ReadonlySet<CoreFactKind>): FactRef[] {
  const refs: FactRef[] = [];
  for (const [reqId, facts] of ctx.byReq) {
    for (const fact of facts) {
      const kind = fact.target.kind as CoreFactKind;
      if (kinds.has(kind)) refs.push({ requirementId: reqId, kind, id: fact.target.id });
    }
  }
  return refs;
}

const taskKinds: ReadonlySet<CoreFactKind> = new Set(['task']);
const deliverableKinds: ReadonlySet<CoreFactKind> = new Set(['document', 'evidence']);
const changeKinds: ReadonlySet<CoreFactKind> = new Set(['change', 'event']);
const agentKinds: ReadonlySet<CoreFactKind> = new Set(['activity']);

const defaultCluster = {
  strategy: 'spatial-cluster' as const,
  minSpacingPx: 106,
  maxSpacingPx: 158,
  representative: 'highest-priority' as const,
  mergeAcrossLayers: true
};

/** 7 first-class built-in declarative LayerSpecs sharing one composition bus
 * with equal-citizen `adapter/*` layers. */
export function builtinLayerSpecs(): readonly LayerSpec[] {
  return [
    {
      id: 'my-work',
      label: term('本人工作'),
      icon: 'person',
      category: 'personal',
      kind: 'badge',
      priority: 90,
      scale: { minPitch: 87, fadeInPitch: 124, belowThreshold: 'compact-badge' },
      aggregate: { ...defaultCluster, mergeAcrossLayers: false },
      surfaces: ['row', 'header', 'stage', 'moments'],
      select(ctx) {
        if (!ctx.personal) return [];
        return ctx.personal.all.map(item => ({
          requirementId: item.reqId,
          kind: 'task' as const,
          id: item.id
        }));
      }
    },
    {
      id: 'risks',
      label: term('风险与阻塞'),
      icon: 'alert',
      category: 'signals',
      kind: 'badge',
      priority: 92,
      scale: { minPitch: 78, fadeInPitch: 109, belowThreshold: 'compact-badge' },
      aggregate: defaultCluster,
      surfaces: ['row', 'header', 'stage', 'moments'],
      select(ctx) {
        const refs: FactRef[] = [];
        const { view } = ctx;
        for (const row of view.rows) {
          const reqId = row.r.id;
          for (const fact of ctx.byReq.get(reqId) ?? []) {
            const { kind, id } = fact.target;
            if (kind === 'task') {
              const task = view.tasks.get(id);
              if (!task) continue;
              const check = view.checks.get(id)?.result;
              if (
                task.state === 'blocked' ||
                check === 'failed' ||
                check === 'mixed' ||
                !!task.reference?.stale
              ) {
                refs.push({ requirementId: reqId, kind: 'task', id });
              }
            } else if (kind === 'event') {
              const event = view.events.get(id);
              if (event && (event.type === 'test-failed' || event.type === 'blocked')) {
                refs.push({ requirementId: reqId, kind: 'event', id });
              }
            } else if (kind === 'change' && row.late) {
              refs.push({ requirementId: reqId, kind: 'change', id });
            }
          }
        }
        return refs;
      }
    },
    {
      id: 'tasks',
      label: term('任务'),
      icon: 'task',
      category: 'work',
      kind: 'marker',
      priority: 76,
      scale: { minPitch: 87, fadeInPitch: 109, belowThreshold: 'header-summary' },
      aggregate: defaultCluster,
      surfaces: ['row', 'header', 'stage', 'moments'],
      select: ctx => collectByKinds(ctx, taskKinds)
    },
    {
      id: 'deliverables',
      label: term('交付物'),
      icon: 'document',
      category: 'artifacts',
      kind: 'marker',
      priority: 74,
      scale: { minPitch: 87, fadeInPitch: 109, belowThreshold: 'header-summary' },
      aggregate: defaultCluster,
      surfaces: ['row', 'header', 'stage', 'moments'],
      select: ctx => collectByKinds(ctx, deliverableKinds)
    },
    {
      id: 'changes',
      label: term('改期与变更'),
      icon: 'change',
      category: 'signals',
      kind: 'marker',
      priority: 78,
      scale: { minPitch: 87, fadeInPitch: 109, belowThreshold: 'header-summary' },
      aggregate: { ...defaultCluster, representative: 'latest' },
      surfaces: ['row', 'header', 'stage', 'moments', 'canvas'],
      select: ctx => collectByKinds(ctx, changeKinds)
    },
    {
      id: 'agent-activity',
      label: term('Agent 活动与待确认'),
      icon: 'agent',
      category: 'agents',
      kind: 'badge',
      priority: 72,
      scale: { minPitch: 87, fadeInPitch: 109, belowThreshold: 'header-summary' },
      aggregate: { ...defaultCluster, representative: 'latest' },
      surfaces: ['row', 'header', 'stage', 'moments'],
      select: ctx => collectByKinds(ctx, agentKinds)
    },
    {
      id: 'people',
      label: term('协作者/责任人'),
      icon: 'person',
      category: 'relations',
      kind: 'summary',
      priority: 68,
      scale: { minPitch: 96, fadeInPitch: 124, belowThreshold: 'header-summary' },
      aggregate: { strategy: 'row-summary', representative: 'highest-priority', mergeAcrossLayers: false },
      surfaces: ['row', 'header', 'stage', 'canvas'],
      select(ctx) {
        const refs: FactRef[] = [];
        const { view } = ctx;
        for (const [reqId, facts] of ctx.byReq) {
          for (const fact of facts) {
            if (fact.target.kind !== 'task') continue;
            const task = view.tasks.get(fact.target.id);
            if (!task) continue;
            if (task.ownerIds.some(pid => view.people.has(pid) && view.places.has('person/' + pid))) {
              refs.push({ requirementId: reqId, kind: 'task', id: fact.target.id });
            }
          }
        }
        return refs;
      }
    }
  ];
}

export function indexLayers(
  v: View,
  readings: ReadonlyMap<string, readonly Reading[]>,
  custom: readonly NextGenMapLayer[] = [],
  acknowledged?: ReadonlySet<string>
): LayerIndex {
  const personal = personalWork(v, acknowledged);
  const { rows, admitted, peopleByReq } = buildAdmittedFactPool(v, readings, personal, acknowledged);
  const ctx: AdmittedContext = { view: v, readings, personal, acknowledged, admitted, byReq: rows };

  const definitions: LayerDefinition[] = [];
  const specs = new Map<string, LayerSpec>();

  function register(spec: LayerSpec) {
    const isAdapter = spec.id.startsWith(ADAPTER_LAYER_PREFIX);
    const members = new Set<MapFact>();
    for (const ref of spec.select(ctx)) {
      if (
        !ref ||
        typeof ref.id !== 'string' ||
        typeof ref.requirementId !== 'string' ||
        typeof ref.kind !== 'string' ||
        (ref.kind === 'change' && isAdapter)
      ) {
        continue;
      }
      const item = admitted.get(factIdentity(ref.requirementId, ref.kind, ref.id));
      if (item) members.add(item);
    }
    if (!members.size) return;
    for (const item of members) item.groups.push(spec.id);
    specs.set(spec.id, spec);
    definitions.push({
      id: spec.id,
      label: spec.label,
      icon: spec.icon,
      category: spec.category,
      kind: spec.kind
    });
  }

  for (const spec of builtinLayerSpecs()) register(spec);

  const seenAdapterIds = new Set<string>();
  for (const layer of custom) {
    const spec = adaptNextGenMapLayer(layer, seenAdapterIds);
    if (spec) register(spec);
  }
  return { definitions, specs, rows, peopleByReq };
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return set.size === b.length && b.every(id => set.has(id));
}

function resolveActivePreset(
  normalized: LayerSelection,
  availableIds: ReadonlySet<string>,
  requested?: LayerPresetId | 'custom'
): LayerPresetId | 'custom' {
  if (normalized === null) return 'auto';
  if (normalized.length === 0) {
    return requested === 'custom' ? 'custom' : 'stages-only';
  }
  if (requested === 'custom') return 'custom';
  if (requested) {
    const spec = presetById(requested);
    if (spec?.layers && spec.layers.length) {
      const expected = normalizeLayerSelection(spec.layers, availableIds) ?? [];
      if (expected.length && sameSet(normalized, expected)) return requested;
    }
    return 'custom';
  }
  for (const candidate of layerPresets) {
    if (!candidate.layers || !candidate.layers.length) continue;
    const expected = normalizeLayerSelection(candidate.layers, availableIds) ?? [];
    if (expected.length && sameSet(normalized, expected)) return candidate.id;
  }
  return 'custom';
}

export function composeLayers(
  index: LayerIndex,
  visible: ReadonlySet<string>,
  enabled: LayerSelection,
  preset?: LayerPresetId | 'custom',
  workScope?: WorkScope
) {
  const availableIds = new Set(index.definitions.map(d => d.id));
  const normalized = normalizeLayerSelection(enabled, availableIds);
  const selected = normalized == null ? null : new Set(normalized);
  const admitted = selected && new Set<string>();
  const totals = new Map<string, number>();
  const rows = new Map<string, MapFact[]>();
  for (const id of visible) {
    const matching = (index.rows.get(id) ?? []).filter(fact => {
      for (const layer of fact.groups) totals.set(layer, (totals.get(layer) ?? 0) + 1);
      if (!selected) return true;
      if (!fact.groups.some(group => selected.has(group))) return false;
      admitted!.add(factIdentity(id, fact.target.kind, fact.target.id));
      return true;
    });
    if (matching.length) rows.set(id, matching);
  }
  const definitions: LayerDefinitionWithCount[] = index.definitions
    .filter(d => totals.has(d.id))
    .map(d => ({ ...d, count: totals.get(d.id)! }));
  const visibleDefIds = new Set(definitions.map(d => d.id));

  const pick = ({ req, keys }: FactSet) => {
    const row = rows.get(req) ?? [];
    if (!keys) return row;
    const wanted = new Set(keys);
    return row.filter(f => wanted.has(f.key));
  };
  // All renderers consume the same authorized selection. A layer switch
  // affects annotations, never the identity or time geometry under them.
  const includes = (req: string, kind: Target['kind'], id: string) =>
    !admitted || admitted.has(factIdentity(req, kind, id));
  const spotlight = (req: string, mark: Spotlight) => {
    const accepts = ({ target }: Spotlight) => includes(req, target.kind, target.id);
    if (!mark.alternative) return accepts(mark) ? mark : undefined;
    const choices = mark.alternative.filter(accepts);
    return choices.length > 1
      ? { ...choices[0], alternative: choices, label: choices[0].label + ' ' + choices.length }
      : choices[0];
  };
  const isLayerActive = (id: string): boolean => {
    const check = (candidate: string) =>
      selected === null ? visibleDefIds.has(candidate) : selected.has(candidate);
    if (check(id)) return true;
    if (Object.hasOwn(LEGACY_LAYER_ALIASES, id)) {
      return LEGACY_LAYER_ALIASES[id].some(check);
    }
    return false;
  };
  const isKindActive = (kind: LayerKind): boolean =>
    definitions.some(d => d.kind === kind && isLayerActive(d.id));
  const activePreset = resolveActivePreset(normalized, visibleDefIds, preset);
  const boostedLayers: readonly string[] =
    normalized === null ? workScopeDefaultBoost(workScope).filter(id => visibleDefIds.has(id)) : [];
  const people = (req: string): readonly string[] =>
    visible.has(req) && isLayerActive('people') ? (index.peopleByReq.get(req) ?? []) : [];

  return {
    rows,
    definitions,
    enabled: normalized,
    activePreset,
    boostedLayers,
    specs: index.specs,
    pick,
    includes,
    spotlight,
    isLayerActive,
    isKindActive,
    people
  };
}
export type LayerView = ReturnType<typeof composeLayers>;

// The primary action, the +N and its scoped list use the same
// authorized subset when a layer declares only some of the tasks.
export function mapAssignments(mine: PersonalWork | undefined, layers: Pick<LayerView, 'includes'>, req: string) {
  return mine?.byReq.get(req)?.filter(item => layers.includes(req, 'task', item.id)) ?? [];
}

export type MapGroup = { left: number; width: number; facts: MapFact[] };

// Give the highest priority facts their exact projected anchors first.
// Only a label can shift at an edge. Its anchor is x(facts[0].when).
export function groupAtScale(items: MapFact[], x: (day: number) => number, width: number, room: number): MapGroup[] {
  if (!(width > 0 && Number.isFinite(width))) return [];
  const spacing = Number.isFinite(room) && room > 0 ? room : 1;
  const seen = new Set<string>();
  const slots = new Map<number, { at: number; facts: MapFact[] }>();
  const dated = items.filter((f): f is MapFact & { when: number } => Number.isFinite(f.when));
  for (const fact of dated.sort(order)) {
    if (seen.has(fact.key)) continue;
    const at = x(fact.when);
    if (!(at >= 0 && at < width)) continue;
    seen.add(fact.key);
    // At most one anchor per cell. Check both neighbors, so points on
    // opposite sides of a cell boundary still share one hit target.
    const cell = Math.floor(at / spacing);
    let closest, distance = spacing;
    for (const index of [cell - 1, cell, cell + 1]) {
      const candidate = slots.get(index);
      if (candidate && Math.abs(candidate.at - at) < distance) {
        closest = candidate;
        distance = Math.abs(candidate.at - at);
      }
    }
    if (closest) closest.facts.push(fact);
    else slots.set(cell, { at, facts: [fact] });
  }
  const groups = [...slots.values()].sort((a, b) => a.at - b.at);
  const gap = Math.min(3, spacing / 4);
  return groups.map(({ at, facts }, i) => {
    const low = i === 0 ? 0 : (groups[i - 1].at + at) / 2 + gap;
    const high = i === groups.length - 1 ? width : (at + groups[i + 1].at) / 2 - gap;
    const space = Math.min(172, high - low);
    return { left: Math.max(low, Math.min(high - space, at - space / 2)), width: space, facts };
  });
}
