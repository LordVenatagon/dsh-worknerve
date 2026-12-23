import type { NextGenMapLayer } from '@worknerve/contracts/nextgen';
import { dateOf, day, keyOf, md, taskName, type Target, type View } from './data.ts';
import { msg, term } from './locale.ts';
import type { Spotlight } from './attention.ts';
import type { PersonalWork } from './personal.ts';
import type { Reading } from './signals.ts';
import { intervalLabel, taskInterval } from './workIntervals.ts';

// A fact can occur in several layers. Membership never changes its time,
// business identity, evidence, or the requirement from which it opens.
export type MapFact = {
  key: string; target: Target & { req: string }; phases: string[];
  title: string; detail: string; stamp: string; when?: number;
  priority: number; groups: string[];
};
type Group = { id: string; label: string; icon: string };
// A change locator only identifies a position in the current projection.
// It is available to the core layer, never as a durable adapter reference.
type Ref = NextGenMapLayer['targets'][number] | { requirementId: string; kind: 'change'; id: string };
export type LayerIndex = {
  definitions: Group[];
  rows: Map<string, MapFact[]>;
};
export type LayerSelection = readonly string[] | null;
export type FactSet = { req: string; keys?: string[] };

const identity = (req: string, kind: string, id: string) => JSON.stringify([req, kind, id]);
const order = (a: MapFact, b: MapFact) => b.priority - a.priority
  || (b.when ?? -Infinity) - (a.when ?? -Infinity) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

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
function inRow(v: View, req: string, record: Reading): record is Reading & { target: { kind: Ref['kind'] } } {
  const { target: t, at } = record;
  if (record.req !== req || t.req !== req) return false;
  const place = v.places.get(keyOf(t));
  if (!place || (place.req && place.req !== req)) return false;
  switch (t.kind) {
    case 'document': return v.documents.has(t.id) && v.documentOrigin(t.id, req) === req && v.documents.get(t.id)!.updatedAt === at;
    case 'event': return place.req === req && v.events.has(t.id) && v.events.get(t.id)!.at === at;
    case 'evidence': return place.req === req && v.evidence.has(t.id) && v.evidence.get(t.id)!.observedAt === at;
    case 'activity': return v.activity.has(t.id) && v.activity.get(t.id)!.at === at
      && (place.req === req || v.byId.get(req)!.acts.some(a => a.id === t.id));
    case 'change': return place.req === req;
    default: return false;
  }
}

export function indexLayers(v: View, readings: ReadonlyMap<string, Reading[]>,
  custom: readonly NextGenMapLayer[]): LayerIndex {
  const tasks: Ref[] = [], documents: Ref[] = [], activity: Ref[] = [];
  const rows = new Map<string, MapFact[]>();
  const admitted = new Map<string, MapFact>();
  const occurrences = new Set<string>();
  const add = (fact: MapFact & { target: { kind: Ref['kind'] } }, targets: Ref[]) => {
    const { req, kind, id } = fact.target;
    const key = identity(req, kind, id);
    if (admitted.has(key) || occurrences.has(fact.key)) return;
    occurrences.add(fact.key);
    admitted.set(key, fact);
    rows.get(req)!.push(fact);
    targets.push({ requirementId: req, kind, id });
  };
  for (const { r } of v.rows) {
    rows.set(r.id, []);
    for (const phase of r.phases) for (const task of phase.tasks) {
      const target = { kind: 'task' as const, id: task.id, req: r.id };
      if (phase.requirementId !== r.id || task.requirementId !== r.id || task.phaseId !== phase.id
        || v.places.get(keyOf(target))?.req !== r.id || v.tasks.get(task.id) !== task) continue;
      const date = dateOf(task), span = taskInterval(v, task);
      const start = v.eventsByTask.get(task.id)?.at;
      const when = span?.precision === 'minute' ? span.to : date ? day(date) : v.atDay(start);
      const stamp = span ? intervalLabel(span) : date ? (task.actualDate ? msg('实际 ') : msg('计划 ')) + md(date)
        : start ? msg('开始 ') + stampAt(v, start) : msg('日期未知');
      const result = v.checks.get(task.id)?.result;
      const priority = task.reference?.stale ? 5 : result === 'failed' || result === 'mixed' ? 14
        : task.state === 'blocked' ? 13 : task.state === 'active' ? 10 : task.state === 'done' ? 4 : 5;
      add({ key: identity(r.id, 'task', task.id), target, phases: [phase.id], title: taskName(task, phase),
        detail: term(v.result(task)), stamp, when, priority, groups: [] }, tasks);
    }
    for (const record of readings.get(r.id) ?? []) {
      if (!inRow(v, r.id, record)) continue;
      const target = { kind: record.target.kind, id: record.target.id, req: r.id };
      add({ key: identity(r.id, target.kind, record.key), target, phases: phasesOf(v, record),
        title: record.title, detail: record.detail, stamp: record.at ? stampAt(v, record.at) : msg('日期未知'),
        when: record.when, priority: record.priority, groups: [] }, target.kind === 'document' ? documents : activity);
    }
    rows.get(r.id)!.sort(order);
  }

  // All layers resolve against the same admitted objects. Nothing in a
  // definition supplies display facts, positions, actions or permissions.
  const definitions: Group[] = [];
  function register(group: Group, targets: readonly Ref[]) {
    const members = new Set<MapFact>();
    for (const ref of targets) {
      if (!ref || typeof ref.id !== 'string' || typeof ref.requirementId !== 'string'
        || typeof ref.kind !== 'string' || (ref.kind === 'change' && group.id !== 'activity')) continue;
      const item = admitted.get(identity(ref.requirementId, ref.kind, ref.id));
      if (item) members.add(item);
    }
    if (!members.size) return;
    for (const item of members) item.groups.push(group.id);
    definitions.push(group);
  }
  register({ id: 'tasks', label: msg('任务层'), icon: 'task' }, tasks);
  register({ id: 'documents', label: msg('交付物'), icon: 'document' }, documents);
  register({ id: 'activity', label: msg('改期与记录'), icon: 'activity' }, activity);
  const names = new Set<string>();
  for (const layer of custom) {
    if (!layer || typeof layer.id !== 'string' || !/^[a-z][a-z0-9._-]{0,79}$/u.test(layer.id)
      || typeof layer.label !== 'string' || !layer.label.trim() || !Array.isArray(layer.targets) || names.has(layer.id)) continue;
    names.add(layer.id);
    register({ id: 'adapter/' + layer.id, label: layer.label, icon: 'layers' }, layer.targets);
  }
  return { definitions, rows };
}

export function composeLayers(index: LayerIndex, visible: ReadonlySet<string>, enabled: LayerSelection) {
  const selected = enabled == null ? null : new Set(enabled);
  const admitted = selected && new Set<string>();
  const totals = new Map<string, number>();
  const rows = new Map<string, MapFact[]>();
  for (const id of visible) {
    const matching = (index.rows.get(id) ?? []).filter(fact => {
      for (const layer of fact.groups) totals.set(layer, (totals.get(layer) ?? 0) + 1);
      if (!selected) return true;
      if (!fact.groups.some(group => selected.has(group))) return false;
      admitted!.add(identity(id, fact.target.kind, fact.target.id));
      return true;
    });
    if (matching.length) rows.set(id, matching);
  }
  const definitions = index.definitions.filter(d => totals.has(d.id)).map(d => ({ ...d, count: totals.get(d.id)! }));
  const pick = ({ req, keys }: FactSet) => {
    const row = rows.get(req) ?? [];
    if (!keys) return row;
    const wanted = new Set(keys);
    return row.filter(f => wanted.has(f.key));
  };
  // All renderers consume the same authorised selection. A layer switch
  // affects annotations, never the identity or time geometry under them.
  const includes = (req: string, kind: Target['kind'], id: string) =>
    !admitted || admitted.has(identity(req, kind, id));
  const spotlight = (req: string, mark: Spotlight) => {
    const accepts = ({ target }: Spotlight) => includes(req, target.kind, target.id);
    if (!mark.alternative) return accepts(mark) ? mark : undefined;
    const choices = mark.alternative.filter(accepts);
    return choices.length > 1 ? { ...choices[0], alternative: choices, label: choices[0].label + ' ' + choices.length } : choices[0];
  };
  return { rows, definitions, enabled, pick, includes, spotlight };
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
