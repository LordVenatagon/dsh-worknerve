import type { NextGenMapLayer } from '@worknerve/contracts/nextgen';
import { CameraDriver, type Operation, type Outcome } from './camera.ts';
import { traceInfo } from './connections.ts';
import { keyOf, type Target, type View } from './data.ts';
import { composeLayers, indexLayers, type LayerSelection } from './layerModel.ts';
import { rememberReader, type ReaderPosition, type ReaderTrigger, type ListTrip } from './listReturn.ts';
import { personalWork } from './personal.ts';
import { bindReading, observation, sanitizeScene, sceneKey, type LocatedTarget, type Scene } from './scene.ts';
import { calendarScope } from './signals.ts';

type Checkpoint = Scene & { scope: string; enabled?: LayerSelection };
type Reference = Target & { phase?: string; task?: string };

// Resolve references against the live projection. A label, array position or
// a caller's parent hint cannot move an object to a different requirement.
function resolve(v: View, t: Reference): Target | undefined {
  const { kind, id, req, revision, match, recommendedFrom } = t;
  const base: Target = { kind, id, req, revision, match, recommendedFrom };
  if (t.cluster && kind !== 'change') {
    const cluster = t.cluster.flatMap(item => item.cluster ? [] : resolve(v, item) ?? []);
    return cluster.length ? { ...cluster[0], cluster } : undefined;
  }
  const bound = bindReading(v, t.cluster ? { ...base, cluster: t.cluster } : base);
  const p = bound && v.places.get(keyOf(bound));
  if (!bound || !p || p.kind !== kind || p.id !== bound.id) return;
  if (req != null && (!v.byId.has(req) || (kind !== 'document' && p.req && p.req !== req))) return;
  if (recommendedFrom && kind === 'document' && !v.documentOrigin(id, recommendedFrom)) return;
  if (t.task && kind === 'document') {
    const source = v.tasks.get(t.task);
    if (!source || (req && source.requirementId !== req) || !v.documentsFor(source).includes(id)) return;
    bound.req = source.requirementId;
  }
  if (kind === 'task') {
    const task = v.tasks.get(id);
    if (!task || task.requirementId !== p.req || (t.phase && t.phase !== task.phaseId) || !v.phases.get(task.phaseId)?.tasks.includes(task)) return;
  }
  if (kind === 'phase' && v.phases.get(id)?.requirementId !== p.req) return;
  return { ...bound, req: bound.req ?? p.req };
}

// One live observation per authorized panel. All references are local to this
// lifetime. Rendering can add motion, focus and list offsets but is optional.
export function createObservation(view: View, custom: readonly NextGenMapLayer[] = [], signal?: AbortSignal) {
  const listeners = new Set<() => void>();
  let ended: 'revoked' | 'disposed' | undefined;
  let revision = 0;
  const nav = new CameraDriver(view, changed);
  let selection = nav.c.key;
  let details: Target[] = [];
  const memory = new Map<string, Target[]>();
  let compared: Target[] = [], fixed = new Map<string, Target>(), acknowledged: string[] = [];
  let enabled: LayerSelection = null;
  let index = indexLayers(view, nav.world.today.readings.byReq, custom);
  let scope: { key: string; calendar: ReturnType<typeof calendarScope> } | undefined;
  let origin: ListTrip | undefined;
  const offsets = new Map<number, ReaderPosition>();
  const reader: { focus?: ReaderTrigger; resume?: (list: ListTrip) => void } = {};

  function commit(items: Target[]) {
    details = items;
    if (nav.c.key) memory.set(nav.c.key, items);
  }
  function rebind(path: Target[]) {
    return path.flatMap(t => resolve(nav.view, t) ?? []);
  }
  function changed() {
    if (ended) return;
    if (selection !== nav.c.key) {
      selection = nav.c.key;
      if (details.length) {
        const saved = rebind(memory.get(selection) ?? []);
        const node = nav.selected;
        commit(saved.length ? saved : node?.kind === 'task' ? rebind([node]) : []);
      }
    }
    revision++;
    for (const listener of listeners) listener();
  }
  function finish(reason: 'revoked' | 'disposed') {
    if (ended) return;
    ended = reason;
    signal?.removeEventListener('abort', revoke);
    nav.stop(reason);
    nav.host = undefined;
    nav.stack = [];
    memory.clear();
    details = []; compared = []; acknowledged = []; fixed.clear();
    origin = undefined;
    offsets.clear();
    reader.resume = undefined;
    revision++;
    for (const listener of listeners) listener();
    listeners.clear();
  }
  const revoke = () => finish('revoked');
  if (signal?.aborted) revoke();
  else signal?.addEventListener('abort', revoke, { once: true });

  function replace(v: View, notify = true) {
    if (ended) return ended;
    if (v.viewer?.personId !== nav.view.viewer?.personId || v.viewer?.binding !== nav.view.viewer?.binding) {
      revoke();
      return ended;
    }
    nav.reconcile(v);
    selection = nav.c.key;
    scope = undefined;
    index = indexLayers(v, nav.world.today.readings.byReq, custom);
    details = rebind(details);
    for (const [key, path] of memory) {
      if (nav.nodes.has(key)) memory.set(key, rebind(path));
      else memory.delete(key);
    }
    compared = compared.flatMap(t => observation(v, t) ?? []);
    fixed = new Map([...fixed].flatMap(([req, t]) => {
      const current = v.req.has(req) && observation(v, t);
      return current ? [[req, current] as const] : [];
    }));
    acknowledged = acknowledged.filter(id => v.activity.get(id)?.status === 'pending-confirmation');
    if (notify) changed();
    return 'done';
  }

  function read(t: Reference) {
    const v = nav.view;
    const target = !ended && resolve(v, t);
    if (!target || target.revision === 'changed') return;
    return target;
  }
  function describe(t: Reference) {
    const target = read(t);
    if (!target) return;
    const v = nav.view;
    const { kind, id, req } = target;
    const task = kind === 'task' ? v.tasks.get(id) : undefined;
    const phase = kind === 'phase' ? v.phases.get(id) : undefined;
    const requirement = kind === 'requirement' ? v.req.get(id) : undefined;
    const document = kind === 'document' ? v.documents.get(id) : undefined;
    const event = kind === 'event' && v.events.get(id)?.objectId;
    const round = event && v.taskHistory.get(event)?.some(e => e.id === id) ? event : undefined;
    const entry = kind === 'phase' || kind === 'task' || kind === 'requirement';
    return { target, place: v.places.get(keyOf(target))!, task, phase, requirement, document, round,
      documents: task ? v.documentsFor(task).flatMap(id => {
        const ref = read({ kind: 'document', id, req, task: task.id });
        return ref ? [{ ...ref, task: task.id }] : [];
      }) : [], location: nav.locationOf(target),
      action: round ? 'round' : entry && nav.find(target) ? 'enter' : 'read' };
  }
  function open(t: Reference, list?: ListTrip): Outcome {
    const target = read(t);
    if (!target) return ended ?? 'unavailable';
    if (!details.length) origin = list;
    if (target.kind === 'event' && nav.local?.branch && nav.view.events.get(target.id)?.objectId === nav.local.branch.id)
      nav.pickRecord(nav.local.branch.id, target.id);
    commit([...details.slice(-15), target]);
    changed();
    return 'done';
  }
  function close() {
    if (ended) return;
    origin = undefined;
    commit([]);
    changed();
  }
  function resume(list: ListTrip) {
    const target = list.place.target && read(list.place.target);
    origin = undefined;
    commit([]);
    reader.resume?.({ ...list, place: { ...list.place, target } });
  }
  function returning(trigger: ReaderTrigger, list?: ListTrip) {
    const trip = rememberReader(details, offsets, origin, trigger);
    if (!trip) return list ? () => resume(list) : undefined;
    return () => {
      selection = nav.c.key;
      offsets.clear();
      for (const [level, at] of trip.offsets) offsets.set(level, at);
      origin = trip.list;
      reader.focus = trip.trigger;
      commit(rebind(trip.path));
      if (!details.length && trip.list) resume(trip.list);
    };
  }
  function previous(): Operation {
    if (ended) return ended;
    if (!details.length) return nav.c.key || nav.stack.length ? nav.back() : 'unavailable';
    if (details.length === 1 && origin) resume(origin);
    else {
      if (details.length > 1) reader.focus = { object: details.at(-1)!.id };
      commit(details.slice(0, -1));
    }
    changed();
    return 'done';
  }
  function visit(t: Reference, list?: ListTrip, inspect = false): Operation {
    const item = describe(t);
    if (!item) return ended ?? 'unavailable';
    const { target, round: event, action } = item;
    const { id } = target;
    if (action === 'read') return open(target, list);
    const back = returning(event ? { event: id } : { action: 'place' }, list);
    origin = undefined;
    commit([]);
    const result = event ? nav.followEvent(event, id, back) : nav.go(target, true, undefined, back);
    if (inspect) {
      selection = event ?? id;
      details = [target];
      memory.set(selection, details);
    }
    if (inspect || nav.moving) changed();
    return result || 'unavailable';
  }
  function locate(t: LocatedTarget, list?: ListTrip): Operation {
    const target = read(t);
    const at = target && nav.locationOf({ ...target, anchor: t.anchor });
    if (at?.when == null) return ended ?? 'unavailable';
    const back = returning({ action: t.anchor ?? 'actual' }, list);
    commit([]);
    origin = undefined;
    return nav.locate(at.when, at.req, { ...at.target, anchor: t.anchor }, back);
  }
  function layers() {
    const ids = new Set(nav.visible.filter(r => !nav.c.trace || traceInfo(nav, r.row)).map(r => r.row.r.id));
    const focus = nav.local?.route ?? nav.whole;
    if (focus) ids.add(focus.row.r.id);
    return composeLayers(index, ids, enabled);
  }
  function calendar() {
    const focus = nav.local?.route.row ?? nav.whole?.row;
    const { filter, trace } = nav.c;
    const key = JSON.stringify([filter, trace?.kind, trace?.id, focus?.r.id]);
    if (scope?.key !== key) {
      const rows = focus ? [focus] : nav.visible.filter(r => !trace || traceInfo(nav, r.row)).map(r => r.row);
      scope = { key, calendar: calendarScope(rows, nav.world.today.readings) };
    }
    return scope.calendar;
  }
  function scene(): Checkpoint | undefined {
    if (ended) return;
    return { version: 1, scope: sceneKey(nav.view), enabled, camera: { ...nav.observation }, slots: nav.world.slots,
      stack: nav.stack.map(({ c, focus }) => ({ c: { ...c }, focus })),
      details, compare: compared, fixed: [...fixed], acknowledged };
  }
  function validLayers(ids: LayerSelection) {
    return ids === null || (Array.isArray(ids) && ids.every(id => index.definitions.some(d => d.id === id)));
  }
  function restore(raw: Checkpoint) {
    if (ended || raw?.scope !== sceneKey(nav.view) || !validLayers(raw.enabled ?? null)) return false;
    const saved = sanitizeScene(nav.view, raw);
    if (!saved || !nav.restore({ c: saved.camera, stack: saved.stack, slots: saved.slots }, false)) return false;
    enabled = raw.enabled ? [...raw.enabled] : null;
    origin = undefined;
    offsets.clear();
    selection = nav.c.key;
    memory.clear();
    commit(rebind(saved.details));
    compared = saved.compare;
    fixed = new Map(saved.fixed);
    acknowledged = saved.acknowledged;
    changed();
    return true;
  }
  return {
    subscribe(listener: () => void) {
      if (!ended) listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getSnapshot: () => revision,
    get status() { return ended ?? 'ready'; },
    get camera() { return ended ? undefined : nav; },
    context() {
      if (ended) return;
      return { view: nav.view, camera: nav.observation, selected: nav.selected, located: nav.located,
        details, origin, compared, fixed, acknowledged, enabled, canGoBack: !!(details.length || nav.stack.length || nav.c.key) };
    },
    search: (query: string) => ended ? [] : nav.view.search(query),
    mine: () => ended ? undefined : personalWork(nav.view, new Set(acknowledged)),
    layers: () => ended ? undefined : layers(),
    calendar: () => ended ? undefined : calendar(),
    select(next: LayerSelection): Outcome {
      if (ended) return ended;
      if (!validLayers(next)) return 'unavailable';
      enabled = next && [...new Set(next)];
      changed();
      return 'done';
    },
    acknowledge(id: string) {
      if (ended || nav.view.activity.get(id)?.status !== 'pending-confirmation') return;
      acknowledged = acknowledged.includes(id) ? acknowledged.filter(x => x !== id) : [...acknowledged, id];
      changed();
    },
    compare(t?: Target) {
      if (ended) return;
      const current = t && observation(nav.view, t);
      if (t && !current) return;
      compared = !current ? [] : compared.some(o => keyOf(o) === keyOf(current))
        ? compared.filter(o => keyOf(o) !== keyOf(current)) : [...compared, current];
      changed();
    },
    fix(req: string, t?: Target) {
      if (ended) return;
      const current = t && read({ ...t, req });
      if (t && !current) return;
      fixed = new Map(fixed);
      if (current) fixed.set(req, current);
      else fixed.delete(req);
      changed();
    },
    replace, read, describe, open, close, previous, visit, locate, scene, restore, reader, offsets,
    dispose: () => finish('disposed')
  };
}
