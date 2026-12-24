import type { NextGenMapLayer } from '@worknerve/contracts/nextgen';
import { localClock } from '../domain/calendarReference.ts';
import { CameraDriver, type Camera, type CameraHost, type Operation, type Outcome } from '../camera/camera.ts';
import { traceInfo } from '../domain/connections.ts';
import { keyOf, type Filter, type Target, type View } from '../domain/data.ts';
import type { Point, Size, Trace, World } from '../domain/geometry.ts';
import { composeLayers, indexLayers, type LayerPresetId, type LayerSelection } from '../layers/layerModel.ts';
import {
  LEGACY_LAYER_ALIASES,
  layerPresets,
  normalizeLayerSelection,
  presetById
} from '../layers/layerSpec.ts';
import { rememberReader, type ReaderPosition, type ReaderTrigger, type ListTrip } from './listReturn.ts';
import { personalWork, selectWork, workScopes, type WorkList, type WorkScope } from '../domain/personal.ts';
import { observation, sanitizeScene, sceneKey, type LocatedTarget, type Scene } from './scene.ts';
import { calendarScope } from '../domain/signals.ts';
import { rebindTargets, resolveTarget, type Reference } from './targetResolve.ts';
import type { ZoomAxis } from '../camera/viewport.ts';

export type { Reference } from './targetResolve.ts';
export type Checkpoint = Scene & { scope: string; enabled?: LayerSelection };
export type ViewportReadState = {
  readonly size: Size;
  readonly lens: Camera;
  readonly local: CameraDriver['local'];
  readonly whole: CameraDriver['whole'];
  readonly visible: CameraDriver['visible'];
  readonly bounds: World['bounds'];
  readonly today: string;
  readonly clock: CameraDriver['clock'];
  readonly moving: boolean;
  readonly navigating: boolean;
  readonly atFrame: boolean;
  readonly aligned: boolean;
  readonly inlineRows: boolean;
  readonly handset: boolean;
  readonly overviewHover: boolean;
  locationOf(target: LocatedTarget): ReturnType<CameraDriver['locationOf']>;
  requirementAt(y: number): string | undefined;
};
export type ObservationSession = ReturnType<typeof createObservation>;
export type ObservationContext = NonNullable<ReturnType<ObservationSession['context']>>;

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
  let layerPreset: LayerPresetId | undefined;
  let activeCustom: readonly NextGenMapLayer[] = custom;
  let index = indexLayers(view, nav.world.today.readings.byReq, activeCustom, new Set(acknowledged));
  let layerIdSet: ReadonlySet<string> = new Set(index.definitions.map(d => d.id));
  const emptyLayerIds: ReadonlySet<string> = new Set();
  const buildPresetIds = (): ReadonlySet<LayerPresetId> => new Set(
    layerPresets
      .filter(p => !p.requiresViewer || (!!nav.view.viewer && !!nav.work))
      .map(p => p.id)
  );
  let presetIdSet: ReadonlySet<LayerPresetId> = buildPresetIds();
  const emptyPresetIds: ReadonlySet<LayerPresetId> = new Set();
  let scope: { key: string; calendar: ReturnType<typeof calendarScope> } | undefined;
  let origin: ListTrip | undefined;
  let pendingRestore: { details: Target[]; origin?: ListTrip; key: string; hadMemory: boolean; memory?: Target[] } | undefined;
  let navToken = 0;
  const offsets = new Map<number, ReaderPosition>();
  const reader: { focus?: ReaderTrigger; resume?: (list: ListTrip) => void } = {};

  nav.onRollback = () => {
    if (ended || !pendingRestore) return;
    const saved = pendingRestore;
    pendingRestore = undefined;
    if (saved.key) {
      if (saved.hadMemory) memory.set(saved.key, saved.memory!);
      else memory.delete(saved.key);
    }
    selection = nav.c.key;
    const rebound = rebind(saved.details);
    origin = rebound.length ? saved.origin : undefined;
    commit(rebound);
  };

  function commit(items: Target[]) {
    details = items;
    if (nav.c.key) memory.set(nav.c.key, items);
  }
  function rebind(path: Target[]) {
    return rebindTargets(nav.view, path);
  }
  function changed() {
    if (ended) return;
    if (selection !== nav.c.key) {
      selection = nav.c.key;
      origin = undefined;
      if (details.length) {
        const saved = rebind(memory.get(selection) ?? []);
        const node = nav.selected;
        commit(saved.length ? saved : node?.kind === 'task' ? rebind([node]) : []);
      }
    }
    revision++;
    for (const listener of listeners) listener();
  }
  function finish(reason: 'revoked' | 'disposed', notify = true) {
    if (ended) return;
    ended = reason;
    pendingRestore = undefined;
    signal?.removeEventListener('abort', revoke);
    nav.stop(reason, false);
    nav.host = undefined;
    nav.stack = [];
    memory.clear();
    details = []; compared = []; acknowledged = []; fixed.clear();
    layerPreset = undefined;
    origin = undefined;
    offsets.clear();
    reader.resume = undefined;
    revision++;
    if (notify) for (const listener of listeners) listener();
    listeners.clear();
  }
  const revoke = () => finish('revoked');
  if (signal?.aborted) revoke();
  else signal?.addEventListener('abort', revoke, { once: true });

  function replace(v: View, notify = true) {
    if (ended) return ended;
    if (v.viewer?.personId !== nav.view.viewer?.personId || v.viewer?.binding !== nav.view.viewer?.binding) {
      finish('revoked', notify);
      return ended;
    }
    nav.reconcile(v);
    selection = nav.c.key;
    scope = undefined;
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
    index = indexLayers(v, nav.world.today.readings.byReq, activeCustom, new Set(acknowledged));
    layerIdSet = new Set(index.definitions.map(d => d.id));
    presetIdSet = buildPresetIds();
    if (enabled && enabled.length) {
      enabled = normalizeLayerSelection(enabled, layerIdSet, { fallbackToAutoIfEmpty: true });
      if (enabled === null) layerPreset = undefined;
    }
    if (layerPreset && !presetIdSet.has(layerPreset)) layerPreset = undefined;
    if (notify) changed();
    return 'done';
  }

  function setCustomLayers(next: readonly NextGenMapLayer[], notify = true) {
    if (ended) return;
    activeCustom = next;
    index = indexLayers(nav.view, nav.world.today.readings.byReq, activeCustom, new Set(acknowledged));
    layerIdSet = new Set(index.definitions.map(d => d.id));
    if (enabled && enabled.length) {
      enabled = normalizeLayerSelection(enabled, layerIdSet, { fallbackToAutoIfEmpty: true });
      if (enabled === null) layerPreset = undefined;
    }
    if (notify) changed();
  }

  function read(t: Reference) {
    const v = nav.view;
    const target = !ended && resolveTarget(v, t);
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
    pendingRestore = undefined;
    if (!details.length) origin = list;
    if (target.kind === 'event' && nav.local?.branch && nav.view.events.get(target.id)?.objectId === nav.local.branch.id)
      nav.pickRecord(nav.local.branch.id, target.id);
    commit([...details.slice(-15), target]);
    changed();
    return 'done';
  }
  function close() {
    if (ended) return;
    pendingRestore = undefined;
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
    pendingRestore = undefined;
    if (!details.length) return nav.c.key || nav.stack.length ? nav.back() : 'unavailable';
    if (details.length === 1 && origin) resume(origin);
    else {
      if (details.length > 1) reader.focus = { object: details.at(-1)!.id };
      commit(details.slice(0, -1));
    }
    changed();
    return 'done';
  }
  const allowedFilters = new Set<Filter>(['active', 'completed', 'changed', 'late', 'blocked', 'all']);
  function clearAndRun(run: () => Operation | false, keepDetails = false): Operation {
    const prevDetails = details;
    const prevOrigin = origin;
    const prevKey = nav.c.key;
    const hadMemory = prevKey ? memory.has(prevKey) : false;
    const prevMemory = hadMemory ? memory.get(prevKey) : undefined;
    const prevPendingRestore = pendingRestore;
    const had = !keepDetails && (prevDetails.length > 0 || prevOrigin !== undefined);
    const before = revision;
    if (!pendingRestore || !nav.navigating) {
      pendingRestore = { details: prevDetails, origin: prevOrigin, key: prevKey, hadMemory, memory: prevMemory };
    }
    const token = ++navToken;
    if (!keepDetails) {
      origin = undefined;
      commit([]);
    }
    const raw = run();
    if (raw === false || raw === 'unavailable') {
      pendingRestore = prevPendingRestore;
      origin = prevOrigin;
      details = prevDetails;
      if (prevKey) {
        if (hadMemory) memory.set(prevKey, prevMemory!);
        else memory.delete(prevKey);
      }
      return 'unavailable';
    }
    if (raw instanceof Promise) {
      raw.then(() => {
        if (navToken === token) pendingRestore = undefined;
      });
    } else if (navToken === token) {
      pendingRestore = undefined;
    }
    if ((had || nav.moving) && revision === before) changed();
    return raw;
  }
  function visit(t: Reference, list?: ListTrip, inspect = false, follow = false): Operation {
    if (ended) return ended;
    const item = describe(t);
    if (!item) return 'unavailable';
    const { target, round: event, action } = item;
    const { id } = target;
    if (action === 'read') return open(target, list);
    const keep = follow && details.length > 0 && !origin && !list && !inspect;
    const back = keep ? undefined : returning(event ? { event: id } : { action: 'place' }, list);
    const result = clearAndRun(() => event ? nav.followEvent(event, id, back) : nav.go(target, true, undefined, back), keep);
    if (result === 'unavailable') return 'unavailable';
    const expectedKey = event ?? id;
    if (inspect) {
      if (result instanceof Promise) {
        return result.then(outcome => {
          if (outcome === 'done' && !ended && nav.c.key === expectedKey) {
            selection = nav.c.key;
            commit([target]);
            changed();
          }
          return outcome;
        });
      }
      if (result === 'done' && !ended && nav.c.key === expectedKey) {
        selection = nav.c.key;
        commit([target]);
        changed();
      }
    }
    return result;
  }
  function followEvent(taskId: string, eventId: string, list?: ListTrip): Operation {
    if (ended) return ended;
    const task = nav.view.tasks.get(taskId);
    const node = nav.nodes.get(taskId);
    const event = nav.view.events.get(eventId);
    if (!task || node?.kind !== 'task' || event?.objectId !== taskId
        || !nav.view.taskHistory.get(taskId)?.some(e => e.id === eventId)) return 'unavailable';
    const back = returning({ event: eventId }, list);
    return clearAndRun(() => nav.followEvent(taskId, eventId, back));
  }
  function current(reqId: string): Operation {
    if (ended) return ended;
    if (!nav.view.byId.has(reqId) || !nav.world.byId.has(reqId)) return 'unavailable';
    return clearAndRun(() => nav.current(reqId));
  }
  function returnToPhase(): Operation {
    if (ended) return ended;
    if (!nav.local?.stage) return 'unavailable';
    return clearAndRun(() => nav.returnToPhase());
  }
  function returnToMap(): Operation {
    if (ended) return ended;
    return clearAndRun(() => nav.returnToMap());
  }
  function reset(): Operation {
    if (ended) return ended;
    return clearAndRun(() => nav.reset());
  }
  function fit(): Operation {
    if (ended) return ended;
    return clearAndRun(() => nav.fit());
  }
  function now(): Operation {
    if (ended) return ended;
    return clearAndRun(() => nav.now());
  }
  function filter(next: Filter): Operation {
    if (ended) return ended;
    if (!allowedFilters.has(next)) return 'unavailable';
    return clearAndRun(() => nav.filter(next));
  }
  function setWorkScope(next?: WorkScope): Operation {
    if (ended) return ended;
    if (next !== undefined && (!(workScopes as readonly string[]).includes(next) || !nav.work)) return 'unavailable';
    const obs = nav.observation;
    if (next === obs.workScope && !obs.key && !obs.trace && !nav.navigating) return 'done';
    return clearAndRun(() => nav.setWorkScope(next));
  }
  function trace(next: Trace | null): Operation {
    if (ended) return ended;
    if (next !== null && ((next.kind !== 'person' && next.kind !== 'system')
        || typeof next.id !== 'string' || !nav.view.places.has(keyOf(next)))) return 'unavailable';
    return clearAndRun(() => nav.trace(next));
  }
  function adjacent(direction: -1 | 1): Operation {
    if (ended) return ended;
    const focus = nav.local;
    if ((direction !== -1 && direction !== 1) || !focus) return 'unavailable';
    const stages = focus.route.stops;
    if (!stages[stages.indexOf(focus.stage) + direction]) return 'unavailable';
    return clearAndRun(() => nav.adjacent(direction));
  }
  function locateDay(dayNumber: number): Operation {
    if (ended) return ended;
    if (!Number.isFinite(dayNumber)) return 'unavailable';
    return clearAndRun(() => nav.locate(dayNumber));
  }
  function back(all = false, restorePanel = true): Operation {
    if (ended) return ended;
    const keep = !all && restorePanel && details.length > 0 && !origin && !!nav.c.key;
    return clearAndRun(() => nav.back(all, restorePanel), keep);
  }
  function stop(reason: Outcome = 'interrupted') {
    if (ended) return;
    const wasMoving = nav.moving;
    const before = revision;
    nav.stop(reason);
    if (wasMoving && revision === before) changed();
  }
  function locate(t: LocatedTarget, list?: ListTrip): Operation {
    if (ended) return ended;
    const target = read(t);
    const at = target && nav.locationOf({ ...target, anchor: t.anchor });
    if (at?.when == null) return 'unavailable';
    const back = returning({ action: t.anchor ?? 'actual' }, list);
    return clearAndRun(() => nav.locate(at.when!, at.req, { ...at.target, anchor: t.anchor }, back));
  }
  function currentPreset(): LayerPresetId | 'custom' {
    if (enabled === null) return 'auto';
    if (enabled.length === 0) return 'stages-only';
    if (layerPreset && layerPreset !== 'auto' && layerPreset !== 'stages-only') {
      const spec = presetById(layerPreset);
      if (spec?.layers?.length) {
        const expected = normalizeLayerSelection(spec.layers, layerIdSet) ?? [];
        if (expected.length === enabled.length && expected.every(id => enabled!.includes(id))) {
          return layerPreset;
        }
      }
    }
    return 'custom';
  }
  function layers() {
    const ids = new Set(nav.visible.filter(r => !nav.c.trace || traceInfo(nav, r.row)).map(r => r.row.r.id));
    const focus = nav.local?.route ?? nav.whole;
    if (focus) ids.add(focus.row.r.id);
    return composeLayers(index, ids, enabled, currentPreset(), nav.observation.workScope);
  }
  function calendar() {
    const focus = nav.local?.route.row ?? nav.whole?.row;
    const { filter, workScope, trace } = nav.c;
    const key = JSON.stringify([filter, workScope, trace?.kind, trace?.id, focus?.r.id]);
    if (scope?.key !== key) {
      const rows = focus ? [focus] : nav.visible.filter(r => !trace || traceInfo(nav, r.row)).map(r => r.row);
      scope = { key, calendar: calendarScope(rows, nav.world.today.readings) };
    }
    return scope.calendar;
  }
  function scene(): Checkpoint | undefined {
    if (ended) return;
    return {
      version: 1,
      scope: sceneKey(nav.view),
      enabled,
      ...(layerPreset ? { layerPreset } : {}),
      camera: { ...nav.observation },
      slots: nav.world.slots,
      stack: nav.stack.map(({ c, focus }) => ({ c: { ...c }, focus })),
      details,
      compare: compared,
      fixed: [...fixed],
      acknowledged
    };
  }
  function validLayerId(id: unknown): id is string {
    if (typeof id !== 'string') return false;
    if (layerIdSet.has(id)) return true;
    if (Object.hasOwn(LEGACY_LAYER_ALIASES, id)) {
      return LEGACY_LAYER_ALIASES[id].some(mapped => layerIdSet.has(mapped));
    }
    return false;
  }
  function validLayers(ids: LayerSelection) {
    return ids === null || (Array.isArray(ids) && ids.every(validLayerId));
  }
  function validPreset(value: unknown): value is LayerPresetId | undefined {
    return value === undefined || (typeof value === 'string' && presetIdSet.has(value as LayerPresetId));
  }
  function validWorkScope(value: unknown) {
    return value === undefined || (!!nav.work && typeof value === 'string' && (workScopes as readonly string[]).includes(value));
  }
  function allowedLayerIds(): ReadonlySet<string> {
    return ended ? emptyLayerIds : layerIdSet;
  }
  function allowedPresetIds(): ReadonlySet<LayerPresetId> {
    return ended ? emptyPresetIds : presetIdSet;
  }
  function viewport(): ViewportReadState | undefined {
    if (ended) return;
    return {
      size: nav.d,
      lens: nav.lens,
      local: nav.local,
      whole: nav.whole,
      visible: nav.visible,
      bounds: nav.world.bounds,
      today: nav.today,
      clock: nav.clock,
      moving: nav.moving,
      navigating: nav.navigating,
      atFrame: nav.atFrame,
      aligned: nav.aligned,
      inlineRows: nav.inlineRows,
      handset: nav.handset,
      overviewHover: nav.overviewHover,
      locationOf: target => ended ? undefined : nav.locationOf(target),
      requirementAt: y => ended ? undefined : nav.requirementAt(y)
    };
  }
  function attachHost(host?: CameraHost) {
    if (ended) return;
    nav.host = host;
  }
  function setScroll(scroll: number) {
    return !ended && nav.setScroll(scroll);
  }
  function setIndexOpen(open: boolean) {
    if (ended) return;
    nav.indexOpen = open;
  }
  function setReduceMotion(reduced: boolean) {
    if (ended) return;
    nav.reduceMotion = reduced;
  }
  function setClock(clock: ReturnType<typeof localClock>) {
    if (ended) return;
    nav.setClock(clock);
  }
  function resize(size: Size) {
    if (ended) return;
    nav.resize(size);
  }
  function pan(dx: number, dy: number, ms = 0) {
    return ended ? 0 : nav.pan(dx, dy, ms);
  }
  function zoom(point: Point, factor: number, axis?: ZoomAxis, direct?: boolean, to?: Point) {
    return !ended && nav.zoom(point, factor, axis, direct, to);
  }
  function zoomStep(factor: number, axis: ZoomAxis) {
    if (ended) return;
    nav.zoomStep(factor, axis, () => { back(false, false); });
  }
  function previewStage(progress: number) {
    if (ended) return;
    nav.previewStage(progress);
  }
  function restore(raw: Checkpoint) {
    if (ended || raw?.scope !== sceneKey(nav.view) || !validLayers(raw.enabled ?? null)
        || !validPreset(raw.layerPreset)
        || !validWorkScope(raw?.camera?.workScope)
        || (Array.isArray(raw?.stack) && raw.stack.some(entry => !validWorkScope(entry?.c?.workScope)))) return false;
    const normalizedEnabled = raw.enabled !== undefined && raw.enabled !== null
      ? normalizeLayerSelection(raw.enabled, layerIdSet) : raw.enabled;
    const candidate = normalizedEnabled === raw.enabled ? raw : { ...raw, enabled: normalizedEnabled };
    const saved = sanitizeScene(nav.view, candidate, allowedLayerIds(), allowedPresetIds());
    if (!saved || !nav.restore({ c: saved.camera, stack: saved.stack, slots: saved.slots }, false)) return false;
    pendingRestore = undefined;
    const restoredPreset = saved.layerPreset as LayerPresetId | undefined;
    if (saved.enabled !== undefined && saved.enabled !== null) {
      enabled = [...saved.enabled];
    } else if (restoredPreset && restoredPreset !== 'auto') {
      const spec = presetById(restoredPreset);
      enabled = spec?.layers ? [...(normalizeLayerSelection(spec.layers, layerIdSet) ?? [])] : null;
    } else {
      enabled = null;
    }
    layerPreset = restoredPreset;
    origin = undefined;
    offsets.clear();
    selection = nav.c.key;
    memory.clear();
    commit(rebind(saved.details));
    compared = saved.compare;
    fixed = new Map(saved.fixed);
    acknowledged = saved.acknowledged;
    index = indexLayers(nav.view, nav.world.today.readings.byReq, custom, new Set(acknowledged));
    layerIdSet = new Set(index.definitions.map(d => d.id));
    presetIdSet = buildPresetIds();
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
      return { view: nav.view, camera: nav.observation, workScope: nav.observation.workScope, selected: nav.selected, located: nav.located,
        details, origin, compared, fixed, acknowledged, enabled, layerPreset: currentPreset(),
        canGoBack: !!(details.length || nav.stack.length || nav.c.key),
        canGoToPhase: !!nav.local?.stage && nav.c.key !== nav.local.stage.key,
        canGoToMap: !!(nav.local || nav.whole) };
    },
    viewport,
    allowedLayerIds,
    allowedPresetIds,
    search: (query: string) => ended ? [] : nav.view.search(query),
    mine: () => ended ? undefined : personalWork(nav.view, new Set(acknowledged)),
    work(next?: WorkScope): WorkList | undefined {
      if (ended) return;
      if (next !== undefined && !(workScopes as readonly string[]).includes(next)) return;
      const m = personalWork(nav.view, new Set(acknowledged));
      return m && selectWork(m, next ?? nav.observation.workScope);
    },
    layers: () => ended ? undefined : layers(),
    calendar: () => ended ? undefined : calendar(),
    select(next: LayerSelection): Outcome {
      if (ended) return ended;
      if (!validLayers(next)) return 'unavailable';
      if (next === null) {
        enabled = null;
        layerPreset = 'auto';
      } else {
        const normalized = normalizeLayerSelection(next, layerIdSet);
        enabled = normalized ? [...normalized] : [];
        layerPreset = undefined;
      }
      changed();
      return 'done';
    },
    applyPreset(id: LayerPresetId): Outcome {
      if (ended) return ended;
      const spec = typeof id === 'string' ? presetById(id) : undefined;
      if (!spec || !presetIdSet.has(spec.id)) return 'unavailable';
      if (spec.id === 'auto') {
        enabled = null;
        layerPreset = 'auto';
      } else if (spec.id === 'stages-only') {
        enabled = [];
        layerPreset = 'stages-only';
      } else {
        const resolved = normalizeLayerSelection(spec.layers, layerIdSet);
        enabled = resolved ? [...resolved] : [];
        layerPreset = spec.id;
      }
      changed();
      return 'done';
    },
    acknowledge(id: string) {
      if (ended || nav.view.activity.get(id)?.status !== 'pending-confirmation') return;
      acknowledged = acknowledged.includes(id) ? acknowledged.filter(x => x !== id) : [...acknowledged, id];
      index = indexLayers(nav.view, nav.world.today.readings.byReq, activeCustom, new Set(acknowledged));
      layerIdSet = new Set(index.definitions.map(d => d.id));
      changed();
    },
    compare(t?: Target) {
      if (ended) return;
      if (!t) {
        if (!compared.length) return;
        compared = [];
        changed();
        return;
      }
      const valid = read(t);
      const current = valid && observation(nav.view, valid);
      if (!current) return;
      compared = compared.some(o => keyOf(o) === keyOf(current))
        ? compared.filter(o => keyOf(o) !== keyOf(current)) : [...compared, current];
      changed();
    },
    fix(req: string, t?: Target) {
      if (ended || !nav.view.byId.has(req)) return;
      if (!t) {
        if (!fixed.has(req)) return;
        fixed = new Map(fixed);
        fixed.delete(req);
        changed();
        return;
      }
      const current = read({ ...t, req });
      const place = current && nav.view.places.get(keyOf(current));
      const route = nav.view.byId.get(req)!;
      if (!current || !place || (place.req !== req && !route.docs.includes(place.id))) return;
      fixed = new Map(fixed);
      fixed.set(req, current);
      changed();
    },
    replace, setCustomLayers, read, describe, open, close, previous, visit, followEvent, current, returnToPhase, returnToMap,
    reset, fit, now, filter, setWorkScope, trace, adjacent, locateDay, back, stop, locate, scene, restore, reader, offsets,
    attachHost, setScroll, setIndexOpen, setReduceMotion, setClock, resize, pan, zoom, zoomStep, previewStage,
    applySlots: (slots: readonly number[]) => ended ? false : nav.applySlots(slots),
    dispose: () => finish('disposed')
  };
}
