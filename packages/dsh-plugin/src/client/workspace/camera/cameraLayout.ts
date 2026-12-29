import { restoredDensity, savedTime } from './viewport.ts';
import { bindReading } from '../session/scene.ts';
import { day, keyOf, type Filter, type View } from '../domain/data.ts';
import { buildWorld, layoutRows, restoredLayout, clamp, minZoom, projection, rowPitch, unit,
  type Lens, type Size, type Trace, type World } from '../domain/geometry.ts';
import { personalWork, selectWork, workScopes, type PersonalWork, type WorkScope } from '../domain/personal.ts';
import { phaseWindow, resolveFocus } from '../domain/progress.ts';
import { sameCamera, withoutScope, type Camera } from './cameraTypes.ts';

/** World and filter/work-scope layout cache of the camera. Pure TS, no DOM,
 * no animation state: every row layout derives from the authorized view. */
export class CameraWorldCache {
  view: View;
  work?: PersonalWork;
  source: World;
  layouts = new Map<string, World>();
  constructor(view: View) {
    this.view = view;
    this.work = personalWork(view);
    this.source = buildWorld(view);
  }
  layout(filter: Filter, scope?: WorkScope) {
    const activeScope = scope && this.work ? scope : undefined;
    const key = filter + (activeScope ? ':' + activeScope : '');
    let world = this.layouts.get(key);
    if (!world) {
      const base = this.view.filtered(filter);
      const selected = activeScope && this.work ? selectWork(this.work, activeScope).byReq : undefined;
      const rows = selected ? base.filter(row => selected.has(row.r.id)) : base;
      world = layoutRows(this.source, rows);
      this.layouts.set(key, world);
    }
    return world;
  }
  /** Rebuild the world on a saved lane order from this browser. */
  rebuild(slots: readonly number[]) {
    this.source = buildWorld(this.view, restoredLayout(this.view, slots));
    this.layouts.clear();
  }
  /** Accept a new view. Returns the previous layouts when rows were rebuilt,
   * or `undefined` when only readings and personal work changed in place.
   * A lazy `selectedReq` is read only when the rows are rebuilt. */
  reconcileWorld(view: View, selectedReq?: string | (() => string | undefined)): Map<string, World> | undefined {
    if (this.view.rows === view.rows && this.view.viewer?.personId === view.viewer?.personId) {
      const { today } = this.source;
      today.readings = { ...today.readings, calendar: view.calendar, agenda: view.agenda };
      this.view = view;
      this.work = personalWork(view);
      return;
    }
    const previous = this.layouts;
    this.source = buildWorld(view, this.source, typeof selectedReq === 'function' ? selectedReq() : selectedReq);
    this.layouts = new Map();
    this.view = view;
    this.work = personalWork(view);
    return previous;
  }
}

/** Vertical clearance reserved at the bottom of the overview for the persistent
 * translucent bottom input bar so the lowest timeline row can always clear it. */
export const BOTTOM_CHROME_CLEARANCE = 68;

/** Compute safe vertical center/bounds for overview lanes so the lowest row
 * is always reachable above the persistent bottom chrome bar, while compact
 * fitted lists stay centered at `(t + b) / 2` unless their bottom edge intrudes. */
function overviewVerticalRange(t: number, b: number, z: number, height: number) {
  const topInset = Math.max(rowPitch / 2, (height / 2 - 15) / z);
  const bottomInset = Math.max(0, (height / 2 - BOTTOM_CHROME_CLEARANCE) / z);
  const minY = t + topInset;
  const maxY = b - bottomInset;
  const midY = (t + b) / 2;
  const lockedY = b - midY > bottomInset ? maxY : midY;
  return { minY, maxY, lockedY, fitsWithoutScroll: maxY <= minY + 1e-6 };
}

/** Keep a camera within reach of the world and today's date. */
export function safeCamera(cache: CameraWorldCache, c: Camera, d: Size, today: string): Camera {
  const { l, r, t, b } = cache.source.bounds;
  const padX = d.width * .58 / (c.z * c.time), padY = d.height * .34 / c.z;
  let y = clamp(c.y, t - padY, b + padY);
  if (!c.key && !c.trace) {
    const rows = cache.layout(c.filter, c.workScope);
    if (rows.routes.length) {
      const { t, b } = rows.bounds;
      const range = overviewVerticalRange(t, b, c.z, d.height);
      y = range.fitsWithoutScroll ? range.lockedY : clamp(c.y, range.minY, range.maxY);
    }
  }
  return { ...c, x: clamp(c.x, Math.min(l, day(today) * unit) - padX, Math.max(r, day(today) * unit) + padX), y };
}

/** The automatic opening frame of the map, also the overview return destination. */
export function startCamera(cache: CameraWorldCache, d: Size, screen: number, handset: boolean, inlineLift: number, today: string, rail = 0): Camera {
  const { width, height } = d;
  const compact = screen < 960;
  // Portrait uses a week at reading size. Keep time precision independent
  // of lane spacing even on short screens and after rotating the device.
  const phone = handset;
  const z = phone ? clamp((height - 4) / (3 * rowPitch), 1.29, 1.34)
    : compact ? clamp(height / 834, .91, 1.02) : clamp((height - 24) / 850, .655, 1.13);
  const mine = cache.work;
  // Include recent missed dates in the initial calendar. An old overdue
  // item stays reachable by name without compressing months into a phone.
  const past = Math.min(7, Math.max(0, ...(mine?.current.map(t => t.overdueDays) ?? [])));
  const span = 2 * Math.max(5, past + 1.25);
  const drift = Math.abs(day(today) - day(cache.view.today));
  // Portrait always opens on whole days. Widen only if the reference
  // day falls outside the first week, keeping readable date targets.
  const initialDays = width >= 464 ? 9 : 7;
  const capacity = 2 * Math.floor((width / 26 - 1) / 2) + 1;
  const days = drift * 2 < initialDays ? initialDays : Math.max(initialDays, Math.min(capacity, drift * 2 + 3));
  const desktopDays = 20.5 + Math.min(15, Math.max(0, drift - 1) * 2);
  const time = phone ? clamp(width / (days * unit * z), .24, 1.3)
    : compact
    ? Math.max(26.5 / (unit * z), width / (20.5 * unit * z), clamp(width / (span * unit * z), .5, 1.12))
    : clamp(screen / (desktopDays * unit * z), .76, 1.94);
  const x = day(today) * unit - (rail > 0 ? rail / (2 * z * time) : 0);
  // Start around the most urgent requirement where the viewer has current
  // work; other requirements remain part of the same map around it.
  const active = cache.layout('active');
  const centers = active.today.centers;
  const primary = centers.find(e => e.row.r.lifecycle === 'active'
      && (!mine || mine.current.some(item => item.reqId === e.row.r.id)))
    ?? centers.find(e => e.row.r.lifecycle === 'active');
  // Start on a whole row. Leave one neighbor above the priority lane on
  // phones, and allow a two-row viewport to still show both in full.
  const originOffset = phone
    ? height / (2 * z) - (height >= 1.75 * rowPitch * z ? 1.5 : .5) * rowPitch - inlineLift / z
    : compact && mine
    ? clamp(height / (2 * z) - (height >= 510 ? 2.5 : 1.5) * rowPitch - 13, -270, -3)
    : !compact && mine ? clamp((height / 2 - 3) / z - 2.5 * rowPitch, -140, -4) : -4;
  // The overview is a return destination too. A short list may not have
  // the neighboring lanes assumed by the preferred opening offset.
  return safeCamera(cache, { x, y: (active.byId.get(primary?.row.r.id ?? '')?.center.y ?? 0) + originOffset,
    z, time, key: '', filter: 'active', trace: null }, d, today);
}

/** Refit only views that still match automatic framing. Do not undo a
 * reader's calendar pan, scale or chosen moment on a window resize. */
export function refitCamera(cache: CameraWorldCache, c: Camera, home: Camera, zero: Camera, before: Size, size: Size): Camera {
  if (sameCamera(c, home)) return zero;
  if (size.width === before.width) return c;
  const focus = resolveFocus(cache.layout(c.filter, c.workScope), c.key);
  if (focus) {
    const prev = phaseWindow(cache.view, before, focus, c.time);
    if (Math.abs(c.x - prev.x) < .001 && Math.abs(c.z - prev.z) < .001) {
      return { ...c, ...phaseWindow(cache.view, size, focus, c.time) };
    }
  }
  return c;
}

const filters: Filter[] = ['active', 'completed', 'changed', 'late', 'blocked', 'all'];
/** Parse an observation saved in this browser. Only places and business
 * objects still present in the current authorized view are accepted. */
export function savedCamera(cache: CameraWorldCache, raw: any, base: Camera, safe: (c: Camera) => Camera): Camera | undefined {
  if (!raw || typeof raw !== 'object') return;
  const x = Number(raw.x), y = Number(raw.y), z = Number(raw.z), time = Number(raw.time);
  if (![x, y, z, time].every(Number.isFinite) || z <= 0 || time <= 0) return;
  const filter: Filter = filters.includes(raw.filter) ? raw.filter : 'active';
  const view = cache.view;
  const workScope = cache.work && typeof raw.workScope === 'string'
    && (workScopes as readonly string[]).includes(raw.workScope)
    ? raw.workScope as WorkScope : undefined;
  const trace = raw.trace && (raw.trace.kind === 'person' || raw.trace.kind === 'system')
    && typeof raw.trace.id === 'string' && view.places.has(raw.trace.kind + '/' + raw.trace.id)
    ? { kind: raw.trace.kind as Trace['kind'], id: raw.trace.id } : null;
  const nodes = cache.layout(base.filter, base.workScope).nodes;
  let key = typeof raw.key === 'string' && nodes.has(raw.key) ? raw.key : '';
  if (key) {
    const reqId = nodes.get(key)!.req;
    if (!cache.layout(filter, workScope).routes.some(r => r.row.r.id === reqId)) key = '';
  }
  return safe({ ...withoutScope(base), x, y, z: restoredDensity(z), time: savedTime(time, restoredDensity(z)), key, filter,
    ...(workScope ? { workScope } : {}), trace,
    located: !key && raw.located && view.places.has(keyOf(raw.located)) ? raw.located : undefined,
    ...(key && view.taskHistory.get(key)?.some(e => e.id === raw.event) ? { event: raw.event } : {}),
    ...(key && Number.isFinite(raw.scroll) ? { scroll: Math.max(0, raw.scroll) } : {}) });
}

/** Keep a saved or current camera on authorized objects after a new view.
 * If the filter gained or lost a row, retain the same screen position for
 * the nearest surviving requirement, including on Back. Returns `c` itself
 * when nothing changed. */
export function reconcileCamera(cache: CameraWorldCache, previous: Map<string, World>, c: Camera, safe: (c: Camera) => Camera): Camera {
  const view = cache.view;
  const workScope = cache.work ? c.workScope : undefined;
  const event = c.event && view.taskHistory.get(c.key)?.some(e => e.id === c.event) ? c.event : undefined;
  const item = c.located && bindReading(view, c.located);
  const located = item?.revision === 'changed' || (item && !view.places.has(keyOf(item))) ? undefined : item;
  const prior = previous.get(c.filter + (c.workScope ? ':' + c.workScope : ''));
  const layout = cache.layout(c.filter, workScope);
  let y = c.y;
  if (prior && !c.key && !c.trace && (prior.routes.length !== layout.routes.length
      || prior.routes.some((r, i) => r.row.r.id !== layout.routes[i].row.r.id))) {
    const keep = new Set(layout.routes.map(r => r.row.r.id));
    const anchor = prior.routes.filter(r => keep.has(r.row.r.id)).sort((a, b) =>
      Math.abs(a.center.y - c.y) - Math.abs(b.center.y - c.y))[0];
    if (anchor) y += layout.byId.get(anchor.row.r.id)!.center.y - anchor.center.y;
    y = safe({ ...withoutScope(c), ...(workScope ? { workScope } : {}), y }).y;
  }
  return workScope === c.workScope && y === c.y && event === c.event && located?.id === c.located?.id && located?.revision === c.located?.revision
    ? c : { ...withoutScope(c), ...(workScope ? { workScope } : {}), y, event, located };
}

/** The scope's own overview: the launch frame on the scope's first lane. */
export function workOverview(cache: CameraWorldCache, zero: Camera, filter: Filter, scope?: WorkScope): Camera {
  if (!scope || !cache.work) return zero;
  const row = cache.layout(filter, scope).routes[0];
  return { ...zero, filter, workScope: scope, y: row?.center.y ?? 0 };
}

/** Tight rows need space for the requirement name before the time track. */
export function titleInset(z: number, d: Size, aligned: boolean, gutter: number) {
  return aligned && !gutter && z * rowPitch < 78 ? Math.min(255, d.width * .23) : 0;
}

/** Fit every visible lane and day of a layout above the bottom chrome bar. */
export function overviewFrame(world: World, d: Size, aligned: boolean, gutter: number): Lens | undefined {
  const rows = world.routes;
  if (!rows.length) return;
  const { t, b, l, r } = world.bounds;
  const fitHeight = Math.max(rowPitch * minZoom, d.height - 15 - BOTTOM_CHROME_CLEARANCE);
  const z = clamp(fitHeight / (b - t), minZoom, 1.3);
  const inset = titleInset(z, d, aligned, gutter);
  const time = savedTime((d.width - 88 - inset) / ((r - l + 72) * z), z);
  const range = overviewVerticalRange(t, b, z, d.height);
  const y = range.fitsWithoutScroll ? range.lockedY : clamp((t + b) / 2, range.minY, range.maxY);
  return { x: (l + r) / 2 - inset / (2 * time * z), y, time, z };
}

/** The scale that frames a whole requirement inside the detail viewport. */
export function routeScale(detailSize: Size, route: { left: number; right: number }) {
  const width = detailSize.width;
  const margin = Math.min(96, width * .14);
  return clamp((width - 2 * margin) / Math.max(unit, route.right - route.left), minZoom, 3.6);
}

/** Screen y of a lane's docked rail for a camera. */
export function railY(cache: CameraWorldCache, c: Camera, d: Size, id: string, wholeRail: number) {
  return c.key === id && !c.trace ? wholeRail : projection(c, d).y(cache.layout(c.filter, c.workScope).byId.get(id)!.center.y);
}
