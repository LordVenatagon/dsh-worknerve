import { maxPreviewShift, readyProgress, recoilMs } from './stageSwipe.ts';
import { keepSubjectVisible, overviewDensity, panOverview, panWindow, restoredDensity, savedTime, scaleAt, type ZoomAxis } from './viewport.ts';
import { pixels, sameScale, ZoomPath } from './zoomPath.ts';
import { datedCaption, localClock } from './calendarReference.ts';
import { bindReading, validSlots, type LocatedTarget } from './scene.ts';
import { timelineLocation } from './signals.ts';
import { day, keyOf, type Filter, type Target, type View } from './data.ts';
import { buildWorld, layoutRows, restoredLayout, clamp, mix, minZoom, maxZoom, projection, rowPitch, unit,
  type Lens, type Node as Landmark, type Point, type Size, type Trace, type World } from './geometry.ts';
import { personalWork, selectWork, workScopes, type PersonalWork, type WorkScope } from './personal.ts';
import { phaseWindow, phaseExtent, resolveFocus } from './progress.ts';

export type Camera = Lens & { key: string; event?: string; located?: LocatedTarget; scroll?: number; filter: Filter; workScope?: WorkScope; trace: Trace | null };
export type Bookmark = { c: Camera; focus?: string; opener?: string | string[]; onReturn?: () => void };
export type Outcome = 'done' | 'unavailable' | 'interrupted' | 'revoked' | 'disposed';
export type Operation = Outcome | Promise<Outcome>;
export interface CameraHost {
  readonly width: number;
  readonly rail?: number;
  readonly scroll?: number;
  scrollBy(top: number): void;
  tick(id: string): Point | undefined;
  now(): number;
  frame(step: (now: number) => void): number;
  cancel(id: number): void;
  origin(): Pick<Bookmark, 'opener' | 'focus'>;
  focus(key: string | undefined, marker: string | undefined, opener: Bookmark['opener'], current: () => boolean): void;
}

const ease = (t: number) => 1 - (1 - t) ** 3;
const length = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const same = (a: Camera, b: Camera) => length(a, b) < .00001 && Math.abs(a.time - b.time) < .00001
  && a.key === b.key && a.located?.id === b.located?.id && a.located?.revision === b.located?.revision
  && a.located?.anchor === b.located?.anchor && a.event === b.event && (a.scroll ?? 0) === (b.scroll ?? 0) && Math.abs(a.z - b.z) < .00001 && a.filter === b.filter && a.workScope === b.workScope && a.trace === b.trace;

function withoutScope(c: Camera): Camera {
  if (!('workScope' in c)) return c;
  const { workScope: _, ...rest } = c;
  return rest;
}

export class CameraDriver {
  c: Camera;
  d: Size = { width: 1440, height: 780 };
  work?: PersonalWork;
  private source: World;
  private layouts = new Map<string, World>();
  private layout(filter: Filter, scope?: WorkScope) {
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
  get world() { return this.layout(this.c.filter, this.c.workScope); }
  stack: Bookmark[] = [];
  host?: CameraHost;
  private settle?: (result: Outcome) => void;
  private focusAtStart = 0;
  indexOpen = true;
  private motion = 0;
  private focusRevision = 0;
  retainFocus() { this.focusRevision++; }
  // Transient animation coordinates are never saved as a separate map level.
  private flight?: { key: string; y: number; reveal: number; slide: number; outside?: Camera };
  private recoil = 0;
  preview = 0;
  private reduced = false;
  private initial = true;
  private viewportWidth = 0;
  private destination: Camera | null = null;
  private zoomPath?: ZoomPath;
  private motionKind: 'zoom' | 'pan' | 'navigate' = 'pan';
  private pendingNav?: { origin: Camera; stackLength: number; pushed: boolean; onReturn?: () => void; goalKey: string; departed?: boolean };
  private stagedNav?: { origin: Camera; stackLength: number; pushed: boolean; onReturn?: () => void; departed?: boolean };
  private retargeting = false;
  view: View;
  notify: () => void;
  onRollback?: () => void;
  private zero: Camera;
  clock: ReturnType<typeof localClock>;
  constructor(view: View, notify: () => void, clock = localClock()) {
    this.clock = clock;
    this.view = view;
    this.notify = notify;
    this.work = personalWork(view);
    this.source = buildWorld(view);
    this.c = this.start();
    this.zero = this.c;
  }
  get today() { return this.clock.date; }
  caption(text: string) { return datedCaption(text, this.view.today, this.today); }
  setClock(clock: ReturnType<typeof localClock>) {
    if (this.today === clock.date && this.clock.time === clock.time) return;
    const midnight = this.today !== clock.date;
    this.clock = clock;
    if (midnight) {
      this.zero = this.start();
      this.initial = false;
    }
    this.notify();
  }
  start(): Camera {
    const { width, height } = this.d;
    const screen = this.host?.width || width;
    const compact = screen < 960;
    // Portrait uses a week at reading size. Keep time precision independent
    // of lane spacing even on short screens and after rotating the device.
    const phone = this.handset;
    const z = phone ? clamp((height - 4) / (3 * rowPitch), 1.29, 1.34)
      : compact ? clamp(height / 834, .91, 1.02) : clamp((height - 24) / 850, .655, 1.13);
    const mine = this.work;
    // Include recent missed dates in the initial calendar. An old overdue
    // item stays reachable by name without compressing months into a phone.
    const past = Math.min(7, Math.max(0, ...(mine?.current.map(t => t.overdueDays) ?? [])));
    const span = 2 * Math.max(5, past + 1.25);
    const drift = Math.abs(day(this.today) - day(this.view.today));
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
    const x = day(this.today) * unit;
    // Start around the most urgent requirement where the viewer has current
    // work; other requirements remain part of the same map around it.
    const active = this.layout('active');
    const centers = active.today.centers;
    const primary = centers.find(e => e.row.r.lifecycle === 'active'
        && (!mine || mine.current.some(item => item.reqId === e.row.r.id)))
      ?? centers.find(e => e.row.r.lifecycle === 'active');
    // Start on a whole row. Leave one neighbor above the priority lane on
    // phones, and allow a two-row viewport to still show both in full.
    const originOffset = phone
      ? height / (2 * z) - (height >= 1.75 * rowPitch * z ? 1.5 : .5) * rowPitch - this.inlineLift / z
      : compact && mine
      ? clamp(height / (2 * z) - (height >= 510 ? 2.5 : 1.5) * rowPitch - 13, -270, -3)
      : !compact && mine ? clamp((height / 2 - 3) / z - 2.5 * rowPitch, -140, -4) : -4;
    // The overview is a return destination too. A short list may not have
    // the neighboring lanes assumed by the preferred opening offset.
    return this.safe({ x, y: (active.byId.get(primary?.row.r.id ?? '')?.center.y ?? 0) + originOffset,
      z, time, key: '', filter: 'active', trace: null });
  }
  resize(size: Size) {
    if (size.width < 1 || size.height < 1) return;
    const before = this.d, home = this.zero;
    const width = this.host?.width || size.width;
    // The full-width timeline and the detail rail share a viewport.
    // Opening the rail must not refit a saved task against the timeline.
    const resized = this.viewportWidth !== width || before.height !== size.height;
    this.viewportWidth = width;
    if (size.width !== before.width || size.height !== before.height) this.zoomPath = undefined;
    this.d = size;
    this.zero = this.start();
    // Refit only views that still match automatic framing. Do not undo a
    // reader's calendar pan, scale or chosen moment on a window resize.
    const refit = (c: Camera) => {
      if (same(c, home)) return this.zero;
      if (size.width === before.width) return c;
      const focus = resolveFocus(this.layout(c.filter, c.workScope), c.key);
      if (focus) {
        const prev = phaseWindow(this.view, before, focus, c.time);
        if (Math.abs(c.x - prev.x) < .001 && Math.abs(c.z - prev.z) < .001) {
          return { ...c, ...phaseWindow(this.view, size, focus, c.time) };
        }
      }
      return c;
    };
    if (this.initial) this.c = this.zero;
    else if (!this.moving) this.c = refit(this.c);
    if (resized && this.stack.length) this.stack = this.stack.map(entry => ({ ...entry, c: refit(entry.c) }));
    this.notify();
  }
  /** Restore an observation saved in this browser. Only places and business
   * objects still present in the current authorized view are accepted. */
  restore(state: { c: unknown; slots?: number[]; stack?: ReadonlyArray<{ c: unknown; focus?: unknown }> }, notify = true): boolean {
    const filters: Filter[] = ['active', 'completed', 'changed', 'late', 'blocked', 'all'];
    const saved = (raw: any): Camera | undefined => {
      if (!raw || typeof raw !== 'object') return;
      const x = Number(raw.x), y = Number(raw.y), z = Number(raw.z), time = Number(raw.time);
      if (![x, y, z, time].every(Number.isFinite) || z <= 0 || time <= 0) return;
      const filter: Filter = filters.includes(raw.filter) ? raw.filter : 'active';
      const workScope = this.work && typeof raw.workScope === 'string'
        && (workScopes as readonly string[]).includes(raw.workScope)
        ? raw.workScope as WorkScope : undefined;
      const trace = raw.trace && (raw.trace.kind === 'person' || raw.trace.kind === 'system')
        && typeof raw.trace.id === 'string' && this.view.places.has(raw.trace.kind + '/' + raw.trace.id)
        ? { kind: raw.trace.kind as Trace['kind'], id: raw.trace.id } : null;
      let key = typeof raw.key === 'string' && this.nodes.has(raw.key) ? raw.key : '';
      if (key) {
        const reqId = this.nodes.get(key)!.req;
        if (!this.layout(filter, workScope).routes.some(r => r.row.r.id === reqId)) key = '';
      }
      return this.safe({ ...withoutScope(this.c), x, y, z: restoredDensity(z), time: savedTime(time, restoredDensity(z)), key, filter,
        ...(workScope ? { workScope } : {}), trace,
        located: !key && raw.located && this.view.places.has(keyOf(raw.located)) ? raw.located : undefined,
        ...(key && this.view.taskHistory.get(key)?.some(e => e.id === raw.event) ? { event: raw.event } : {}),
        ...(key && Number.isFinite(raw.scroll) ? { scroll: Math.max(0, raw.scroll) } : {}) });
    };
    let camera = saved(state?.c);
    if (!camera) return false;
    this.pendingNav = undefined;
    this.stagedNav = undefined;
    this.stop('interrupted', false);
    this.zoomPath = undefined;
    const slots = state.slots;
    if (validSlots(this.view, slots) && slots.some((index, i) => this.world.slots[i] !== index)) {
      this.source = buildWorld(this.view, restoredLayout(this.view, slots));
      this.layouts.clear();
      this.zero = this.start();
      camera = saved(state.c)!;
    }
    this.initial = false;
    this.c = camera;
    this.stack = (Array.isArray(state.stack) ? state.stack : []).flatMap(entry => {
      const c = saved(entry?.c);
      return c ? [{ c, ...(typeof entry.focus === 'string' ? { focus: entry.focus } : {}) }] : [];
    }).slice(-48);
    if (notify) this.notify();
    return true;
  }
  get nodes() { return this.world.nodes; }
  get visible() { return this.world.routes; }
  get selected() { return this.nodes.get(this.c.key); }
  get local() { return resolveFocus(this.world, this.flight?.key ?? this.c.key); }
  get whole() { return !this.c.trace && !this.local ? this.world.byId.get(this.c.key) : undefined; }
  get moving() { return !!this.motion; }
  get navigating() { return this.moving && this.motionKind === 'navigate'; }
  get observation() { return this.navigating && this.destination ? this.destination : this.c; }
  get overviewHover() { return !this.local && !this.whole && this.aligned && this.c.z < .52; }
  requirementAt(y: number) {
    const t = projection(this.c, this.d).inverse({ x: 0, y }).y;
    return this.visible.find(r => Math.abs(r.center.y - t) <= rowPitch / 2)?.row.r.id;
  }
  get reduceMotion() { return this.reduced; }
  set reduceMotion(value: boolean) {
    this.reduced = value;
    if (value) this.preview = 0;
  }
  get dock() { return this.flight ?? { y: 48, reveal: 1, slide: 0 }; }
  get backdrop() { return this.flight?.outside; }
  get fade() { return this.backdrop ? 1 - clamp(this.dock.reveal / .78, 0, 1) : 0; }
  /** The preview is a temporary movement on the existing date axis. It
   * never mutates the user's bookmark, saved scale or observation history. */
  get lens(): Camera {
    const focus = this.local;
    if (!focus) return this.c;
    const { stage, route } = focus;
    const neighbor = route.stops[route.stops.indexOf(stage) + Math.sign(this.preview)];
    const anchor = (s: typeof stage) => s.timing.center != null ? s.timing.center * unit : s.x;
    const dx = !this.reduced && this.preview && neighbor && (neighbor.date || neighbor.timing.center != null)
      && (stage.date || stage.timing.center != null) ? anchor(neighbor) - anchor(stage) : 0;
    const span = this.d.width / (this.c.z * this.c.time);
    return { ...this.c, x: this.c.x + clamp(dx, -span, span) * maxPreviewShift * Math.abs(this.preview) / readyProgress,
      y: route.center.y + (this.middle.y - this.dock.y) / this.c.z };
  }
  get gutter() { return Math.max(0, (this.host?.width ?? this.d.width) - this.d.width); }
  // The overview uses the full calendar. Entering a requirement reserves
  // a rail. Measure its CSS width before calculating the target camera.
  private get detailSize(): Size {
    const rail = this.host?.rail;
    return rail ? { ...this.d, width: this.d.width - rail } : this.d;
  }
  get row() { return this.view.byId.get(this.selected?.req ?? ''); }
  // A lane starts above its geometric half-pitch to fit the title above the rail.
  get inlineLift() { return this.handset ? 14 : 9; }
  get rowLift() { return clamp(rowPitch * this.c.z * .15 - 3, 0, this.inlineLift); }
  get handset() { return (this.host?.width || this.d.width) <= 600; }
  get inlineRows() {
    const c = this.backdrop ?? this.c;
    return !c.key && !c.trace && (this.host?.width || this.d.width) < 960;
  }
  get aligned() {
    const c = this.backdrop ?? this.c;
    return !c.key && !c.trace && (this.host?.width || this.d.width) >= 960 && this.indexOpen;
  }
  get origin() { return this.zero; }
  get middle() { return { x: this.d.width / 2, y: this.d.height / 2 }; }
  reconcile(view: View) {
    if (this.view.rows === view.rows && this.view.viewer?.personId === view.viewer?.personId) {
      const { today } = this.source;
      today.readings = { ...today.readings, calendar: view.calendar, agenda: view.agenda };
      this.view = view;
      this.work = personalWork(view);
      return;
    }
    const previous = this.layouts;
    this.source = buildWorld(view, this.source, this.selected?.req);
    this.layouts = new Map();
    this.view = view;
    this.work = personalWork(view);
    this.zero = this.start();
    const safe = (c: Camera) => (!c.key || this.nodes.has(c.key))
      && (!c.trace || view.places.has(c.trace.kind + '/' + c.trace.id));
    const checked = (c: Camera) => {
      const workScope = this.work ? c.workScope : undefined;
      const event = c.event && view.taskHistory.get(c.key)?.some(e => e.id === c.event) ? c.event : undefined;
      const item = c.located && bindReading(view, c.located);
      const located = item?.revision === 'changed' || (item && !view.places.has(keyOf(item))) ? undefined : item;
      // If the filter gained or lost a row, retain the same screen
      // position for the nearest surviving requirement, including on Back.
      const prior = previous.get(c.filter + (c.workScope ? ':' + c.workScope : ''));
      const layout = this.layout(c.filter, workScope);
      let y = c.y;
      if (prior && !c.key && !c.trace && (prior.routes.length !== layout.routes.length
          || prior.routes.some((r, i) => r.row.r.id !== layout.routes[i].row.r.id))) {
        const keep = new Set(layout.routes.map(r => r.row.r.id));
        const anchor = prior.routes.filter(r => keep.has(r.row.r.id)).sort((a, b) =>
          Math.abs(a.center.y - c.y) - Math.abs(b.center.y - c.y))[0];
        if (anchor) y += layout.byId.get(anchor.row.r.id)!.center.y - anchor.center.y;
        y = this.safe({ ...withoutScope(c), ...(workScope ? { workScope } : {}), y }).y;
      }
      return workScope === c.workScope && y === c.y && event === c.event && located?.id === c.located?.id && located?.revision === c.located?.revision
        ? c : { ...withoutScope(c), ...(workScope ? { workScope } : {}), y, event, located };
    };
    if (this.destination && (!safe(this.destination) || checked(this.destination) !== this.destination)) {
      this.stop('interrupted', false);
      this.zoomPath = undefined;
    }
    this.stack = this.stack.filter(b => safe(b.c)).map(b => ({ ...b, c: checked(b.c) }));
    this.c = checked(this.c);
    if (!safe(this.c)) {
      this.pendingNav = undefined;
      this.stagedNav = undefined;
      this.stop('interrupted', false);
      this.zoomPath = undefined;
      this.c = { ...this.c, key: '', event: undefined, scroll: 0, trace: null };
    }
  }
  stop(reason: Outcome = 'interrupted', notify = true) {
    const wasMoving = !!this.motion || !!this.recoil;
    const pending = this.pendingNav;
    this.pendingNav = undefined;
    this.stagedNav = undefined;
    this.host?.cancel(this.motion);
    this.host?.cancel(this.recoil);
    this.recoil = 0;
    this.flight = undefined;
    this.preview = 0;
    if (this.motion && this.motionKind === 'zoom') this.zoomPath = undefined;
    this.motion = 0;
    this.destination = null;
    const settle = this.settle;
    this.settle = undefined;
    settle?.(reason);
    let rolledBack = false;
    if (reason === 'interrupted' && !this.retargeting && pending) {
      const unmoved = same(this.c, pending.origin);
      const keyChanged = pending.origin.key !== pending.goalKey || this.c.key !== pending.origin.key || !!pending.departed;
      if (unmoved || keyChanged) {
        if (pending.pushed && this.stack.length === pending.stackLength + 1) {
          this.stack.pop();
          rolledBack = true;
        }
        if (keyChanged && !same(this.c, pending.origin)) {
          this.c = pending.origin;
          rolledBack = true;
        }
        if (rolledBack || unmoved) this.onRollback?.();
      }
    }
    if (notify && !this.retargeting && reason === 'interrupted' && (rolledBack || wasMoving)) this.notify();
  }
  private remember(onReturn?: () => void) {
    // Retargeting an active navigation keeps its original origin bookmark so
    // unarrived intermediate destinations never pollute the return stack.
    if (this.navigating && this.pendingNav) {
      let keepReturn = this.pendingNav.onReturn;
      if (this.pendingNav.pushed && this.stack.length === this.pendingNav.stackLength + 1) {
        const top = this.stack[this.pendingNav.stackLength];
        if (top && !top.onReturn && onReturn) {
          this.stack = [...this.stack.slice(0, -1), { ...top, onReturn }];
          keepReturn = onReturn;
        }
      }
      this.stagedNav = { origin: this.pendingNav.origin, stackLength: this.pendingNav.stackLength,
        pushed: this.pendingNav.pushed, onReturn: keepReturn,
        departed: !!(this.pendingNav.departed || this.pendingNav.origin.key !== this.pendingNav.goalKey || this.c.key !== this.pendingNav.origin.key) };
      return;
    }
    // A drag or ruler adjustment uses the point the user actually saw.
    const c = this.observation;
    if (!onReturn && this.stack.at(-1) && same(this.stack.at(-1)!.c, c)) {
      this.stagedNav = { origin: c, stackLength: this.stack.length, pushed: false, onReturn };
      return;
    }
    const { focus, opener } = this.host?.origin() ?? {};
    const history = this.stack.slice(-47);
    // Long sessions can exceed the bookmark budget. Preserve the launch
    // view while moving through stages, even after the first 48 stops.
    const first = this.stack[0];
    if (this.stack.length > 47 && c.key && !first.c.key && !first.c.trace
        && !history.some(entry => !entry.c.key && !entry.c.trace)) history[0] = first;
    this.stack = [...history, { c, onReturn, focus, opener }];
    this.stagedNav = { origin: c, stackLength: this.stack.length - 1, pushed: true, onReturn };
  }
  private focus(key?: string, marker?: string, opener?: Bookmark['opener']) {
    const host = this.host, revision = this.focusAtStart;
    if (host && revision === this.focusRevision)
      host.focus(key, marker, opener, () => this.host === host && revision === this.focusRevision);
  }
  // Return directly to the overview that actually launched this visit.
  // Skip intermediate detail callbacks: Escape still retraces them one by one.
  returnToMap() {
    const scope = this.observation.workScope;
    if (!this.observation.key && !this.observation.trace && scope
        && !this.stack.some(({ c }) => !c.key && !c.trace && c.workScope === scope)) {
      return this.reset();
    }
    while (this.stack.length) {
      const { c } = this.stack[this.stack.length - 1];
      if (!c.key && !c.trace) return this.back(false, false);
      this.stack.pop();
    }
    return this.reset();
  }
  private safe(c: Camera): Camera {
    const { l, r, t, b } = this.source.bounds;
    const padX = this.d.width * .34 / (c.z * c.time), padY = this.d.height * .34 / c.z;
    let y = clamp(c.y, t - padY, b + padY);
    if (!c.key && !c.trace) {
      const rows = this.layout(c.filter, c.workScope);
      if (rows.routes.length) {
        const { t, b } = rows.bounds;
        const inset = Math.min((b - t) / 2, Math.max(rowPitch / 2, (this.d.height / 2 - 15) / c.z));
        y = clamp(c.y, t + inset, b - inset);
      }
    }
    return { ...c, x: clamp(c.x, Math.min(l, day(this.today) * unit) - padX, Math.max(r, day(this.today) * unit) + padX), y };
  }
  private railY(c: Camera, id: string) {
    return c.key === id && !c.trace ? this.wholeRail : projection(c, this.d).y(this.layout(c.filter, c.workScope).byId.get(id)!.center.y);
  }
  get wholeRail() { return this.gutter ? 79 : this.handset ? 116 : 125; }
  private move(dest: Camera, ms: number, done?: () => void, anchor?: Point, fly = false): Operation {
    const wasNavigating = this.navigating;
    const dock = this.dock;
    const leaving = this.local;
    let staged = this.stagedNav;
    this.stagedNav = undefined;
    // Retargeting a wheel flight carries its intended scale through
    // the next event. A separate interrupted gesture starts afresh.
    this.motionKind = 'pan';
    this.retargeting = fly;
    try {
      this.stop('interrupted', false);
    } finally {
      this.retargeting = false;
    }
    this.motionKind = anchor ? 'zoom' : fly ? 'navigate' : 'pan';
    // A later user action wins. Closing the previous panel may itself
    // move focus during this animation and must not cancel the transfer.
    this.focusAtStart = ++this.focusRevision;
    if (!anchor) this.zoomPath = undefined;
    this.initial = false;
    const c = this.c, goal = this.safe(dest);
    if (!goal.key || !this.view.taskHistory.get(goal.key)?.some(e => e.id === goal.event)) delete goal.event;
    if (fly && wasNavigating && staged?.pushed && !staged.onReturn && this.stack.length === staged.stackLength + 1
        && (same(goal, staged.origin) || (!!goal.key && goal.key === staged.origin.key
          && goal.event === staged.origin.event && goal.filter === staged.origin.filter
          && goal.workScope === staged.origin.workScope && goal.trace === staged.origin.trace))) {
      this.stack.pop();
      staged = { ...staged, pushed: false };
    }
    const entering = resolveFocus(this.layout(goal.filter, goal.workScope), goal.key);
    const focus = entering ?? leaving;
    const sameRoute = entering && leaving && entering.route === leaving.route;
    const crossing = sameRoute && leaving.stage !== entering.stage;
    const direction = crossing ? Math.sign(entering.route.stops.indexOf(entering.stage)
      - leaving.route.stops.indexOf(leaving.stage)) : 0;
    const startY = focus && !leaving ? this.railY(c, focus.route.row.r.id) : dock.y;
    const endY = focus && !entering ? this.railY(goal, focus.route.row.r.id) : 48;
    const host = this.host;
    if (!host || !ms || this.reduced) {
      this.c = goal;
      done?.();
      this.notify();
      return 'done';
    }
    this.destination = goal;
    this.pendingNav = fly && staged ? { ...staged, goalKey: goal.key } : undefined;
    const result = new Promise<Outcome>(resolve => { this.settle = resolve; });
    const end = anchor && scaleAt(c, this.d, anchor, goal.z, goal.time);
    const start = host.now();
    const step = (now: number) => {
      if (this.destination !== goal) return;
      const t = clamp((now - start) / ms, 0, 1);
      const p = fly ? t * t * (3 - 2 * t) : ease(t);
      let lens: Lens;
      if (anchor && end) {
        lens = scaleAt(c, this.d, anchor, c.z * Math.pow(goal.z / c.z, p), c.time * Math.pow(goal.time / c.time, p));
        lens.x += (goal.x - end.x) * p;
        lens.y += (goal.y - end.y) * p;
      } else {
        lens = { x: mix(c.x, goal.x, p), y: mix(c.y, goal.y, p),
          z: c.z * Math.pow(goal.z / c.z, p),
          time: c.time * Math.pow(goal.time / c.time, p) };
      }
      if (t >= 1) {
        this.flight = undefined;
        this.c = goal;
        this.destination = null;
        this.motion = 0;
        this.pendingNav = undefined;
        const settle = this.settle;
        this.settle = undefined;
        settle?.('done');
        done?.();
      } else {
        if (focus && !anchor) {
          const moving = !!entering !== !!leaving || crossing || entering?.branch !== leaving?.branch;
          this.flight = { key: entering ? goal.key : c.key, y: mix(startY, endY, p),
            outside: !entering ? goal : !leaving ? c : undefined,
            reveal: !moving ? 1 : !entering ? 1 - p : leaving ? .28 + .72 * p : p,
            slide: direction * (1 - p) };
          // Keep the selected interval on a smooth screen-space path when
          // its time window changes, including entry from a distant overview.
          if (moving && (focus.stage.date || focus.stage.timing.center != null)) {
            const at = focus.stage.timing.center != null ? focus.stage.timing.center * unit : focus.stage.x;
            const sx = mix(projection(c, this.d).x(at), projection(goal, this.d).x(at), p);
            lens.x = at + (this.middle.x - sx) / (lens.z * lens.time);
          }
        }
        // Copy continuous coordinates only. A zoom never changes the target.
        this.c = this.safe({ ...goal, x: lens.x, y: lens.y, z: lens.z, time: lens.time });
        this.motion = host.frame(step);
      }
      this.notify();
    };
    this.motion = host.frame(step);
    return result;
  }
  private workOverview(scope?: WorkScope): Camera {
    if (!scope || !this.work) return this.zero;
    const filter = this.observation.filter;
    const row = this.layout(filter, scope).routes[0];
    return { ...this.zero, filter, workScope: scope, y: row?.center.y ?? 0 };
  }
  setWorkScope(scope?: WorkScope): Operation {
    if (scope && (!this.work || !(workScopes as readonly string[]).includes(scope))) return 'unavailable';
    const current = this.observation;
    if (scope === current.workScope && !current.key && !current.trace && !this.navigating) return 'done';
    const launch = this.stack.find(entry => !entry.c.key && !entry.c.trace && !entry.c.workScope)?.c;
    const overview = [...this.stack].reverse().find(entry => !entry.c.key && !entry.c.trace)?.c;
    const base = current.key || current.trace ? overview ?? this.zero : current;
    this.pendingNav = undefined;
    this.stagedNav = undefined;
    if (!scope) {
      this.stack = [];
      return this.move(launch ?? withoutScope(base), 0);
    }
    if (!current.workScope && !base.workScope) this.stack = [{ c: launch ?? withoutScope(base) }];
    else this.stack = launch ? [{ c: launch }] : [];
    const row = this.layout(base.filter, scope).routes[0];
    return this.move({ ...withoutScope(base), key: '', trace: null, located: undefined, event: undefined, scroll: 0,
      workScope: scope, y: row?.center.y ?? 0 }, 0);
  }
  now(): Operation {
    this.remember();
    // Leave a focused phase explicitly. Preserve reading precision when
    // already close, or show the surrounding day for a coarse overview.
    const base = this.local || this.whole ? this.workOverview(this.observation.workScope) : this.observation;
    const width = Math.max(310, Math.min(1550, this.d.width * .8));
    const time = Math.max(base.time, width / (base.z * unit));
    return this.move({ ...base, x: this.clock.at * unit, time, located: undefined }, 290, undefined, undefined, true);
  }
  reset(): Operation {
    const scope = this.observation.workScope;
    this.pendingNav = undefined;
    this.stagedNav = undefined;
    this.stack = scope ? this.stack.filter(({ c }) => !c.key && !c.trace && !c.workScope).slice(0, 1) : [];
    return this.move(this.workOverview(scope), 380, () => this.focus(), undefined, true);
  }
  back(all = false, restorePanel = true): Operation {
    if (all) return this.reset();
    this.pendingNav = undefined;
    this.stagedNav = undefined;
    const prev = this.stack.pop();
    if (!prev) return this.reset();
    return this.move(prev.c, 370, () => {
      if (restorePanel && prev.onReturn) prev.onReturn();
      else this.focus(prev.c.event ?? prev.focus, undefined, prev.opener);
    }, undefined, true);
  }
  pan(dx: number, dy: number, ms = 0) {
    if (this.navigating) this.stop('interrupted');
    const c = this.c;
    const focus = this.local, route = this.whole;
    if (focus || route) {
      if (dy) this.host?.scrollBy(dy);
      if (!dx) return 0;
      const extent = focus ? phaseExtent(this.view, focus) : null;
      const { x, excess } = panWindow(c, this.d.width, extent ? extent.first * unit : route!.left,
        extent ? extent.last * unit : route!.right, dx);
      if (Math.abs(x - c.x) > 1e-7) this.move({ ...c, x }, ms);
      return excess;
    }
    const { l, r } = this.world.bounds;
    const target = c.x + dx / (c.z * c.time);
    const x = c.trace || c.key ? target : panOverview(c, this.d.width, l, r, target, this.titleInset(c.z));
    this.move({ ...c, x, y: c.y + dy / c.z }, ms);
    return 0;
  }
  returnToPhase(): Operation {
    const stage = this.local?.stage;
    if (!stage) return 'unavailable';
    if (this.stack.at(-1)?.c.key === stage.key) return this.back(false, false);
    return this.go(stage);
  }
  get located() {
    if (!this.c.key && this.c.located) return this.locationOf(this.c.located);
  }
  locationOf(item: LocatedTarget) {
    if (item.revision === 'changed' || item.cluster) return;
    if (item.kind === 'document' && !this.view.documentOrigin(item.id, item.req)) return;
    const readings = this.world.today.readings;
    const record = item.req
      ? readings.byReq.get(item.req)?.find(r => keyOf(r.target) === keyOf(item))
      : readings.byTarget.get(keyOf(item))?.[0];
    return record && timelineLocation(this.view, record, item.anchor);
  }
  locate(n: number, req?: string, reading?: LocatedTarget, onReturn?: () => void): Operation {
    const obs = this.observation;
    const obsLayout = this.layout(obs.filter, obs.workScope);
    if (!Number.isFinite(n) || (req != null && !obsLayout.byId.has(req))) return 'unavailable';
    this.remember(onReturn);
    const row = req && obsLayout.byId.get(req);
    if (!row) return this.move({ ...obs, located: undefined, x: n * unit }, 280, undefined, undefined, true);
    // A notice can belong to an off-screen lane or to a different filter.
    // Bring both axes into view. The previous observation is one Esc away.
    const width = this.host?.width || this.d.width;
    const overview = !obs.key && !obs.trace;
    const base = overview && ((width >= 960 && this.indexOpen && obs.z >= .65) || (width < 960 && obs.z >= .73))
      ? obs : this.workOverview(obs.workScope);
    const inside = this.layout(base.filter, base.workScope).routes.some(r => r.row === row.row);
    const filter = inside ? base.filter : 'all';
    const workScope = inside ? base.workScope : undefined;
    const at = this.layout(filter, workScope).byId.get(row.row.r.id)!;
    const y = projection(base, this.d).y(at.center.y);
    const edge = rowPitch * base.z * .5;
    const located = reading && bindReading(this.view, { kind: reading.kind, id: reading.id, req, ...(reading.anchor ? { anchor: reading.anchor } : {}) });
    return this.move({ ...withoutScope(base), ...(workScope ? { workScope } : {}), filter, key: '', trace: null, event: undefined, located, x: n * unit,
      y: y < edge || y > this.d.height - edge ? at.center.y : base.y },
      310, () => this.focus(at.row.r.id, this.located?.target.id), undefined, true);
  }
  jump(point: Point): Operation {
    this.remember();
    const base = this.observation;
    const { l, r } = this.layout(base.filter, base.workScope).bounds;
    const x = panOverview(base, this.d.width, l, r, point.x, this.titleInset(base.z));
    return this.move({ ...base, x, y: point.y, key: '' }, 340, undefined, undefined, true);
  }
  current(id: string): Operation {
    const route = this.world.byId.get(id);
    if (!route) return 'unavailable';
    const current = route.stops.find(s => s.id === route.row.current?.id);
    return this.go(current ?? route.title);
  }
  /** A round belongs to a task. Keep its source id, not an ordinal that may
   * change on a later observation. A new visit gets a fresh scroll target. */
  private fromTick?: Point;
  takeTickOrigin() {
    const point = this.fromTick;
    this.fromTick = undefined;
    return point;
  }
  pickRecord(taskId: string, id: string) {
    if (this.c.key !== taskId || !this.view.taskHistory.get(taskId)?.some(e => e.id === id)) return;
    this.c = { ...this.c, event: id, scroll: this.host?.scroll };
    this.notify();
  }
  followEvent(taskId: string, id: string, onReturn?: () => void): Operation | false {
    const node = this.nodes.get(taskId);
    if (node?.kind !== 'task' || !this.view.taskHistory.get(taskId)?.some(e => e.id === id)) return false;
    this.fromTick = !this.reduced ? this.host?.tick(id) : undefined;
    if (this.navigating || taskId !== this.c.key) return this.go(node, true, id, onReturn);
    else {
      if (this.c.event !== id || onReturn) this.remember(onReturn);
      this.stagedNav = undefined;
      this.retargeting = true;
      try {
        this.stop('interrupted', false);
      } finally {
        this.retargeting = false;
      }
      const stamp = this.view.atDay(this.view.events.get(id)?.at);
      const at = stamp != null ? stamp * unit : this.c.x;
      const px = projection(this.c, this.d).x(at);
      const x = px < 0 || px > this.d.width ? at : this.c.x;
      this.c = { ...this.c, x, event: id, scroll: undefined };
      this.notify();
      this.focusAtStart = ++this.focusRevision;
      this.focus(id);
    }
    return 'done' as const;
  }
  adjacent(direction: number): Operation {
    const focus = this.local;
    if (!focus) return 'unavailable';
    const stages = focus.route.stops;
    const next = stages[stages.indexOf(focus.stage) + direction];
    if (!next) return 'unavailable';
    this.remember();
    this.c = { ...this.c, x: this.lens.x };
    return this.go(next, false);
  }
  go(target: Target & { key?: string; phase?: string }, remember = true, event?: string, onReturn?: () => void): Operation {
    const node = this.find(target);
    if (!node || (event && !this.view.taskHistory.get(node.key)?.some(e => e.id === event))) return 'unavailable';
    const current = this.world.byId.get(node.req)!;
    const base = this.observation;
    const scope = base.workScope;
    if (remember) this.remember(onReturn);
    const inScope = !!scope && this.layout(base.filter, scope).routes.some(r => r.row.r.id === node.req);
    const workScope = inScope ? scope : undefined;
    const filter = inScope ? base.filter
      : this.layout(base.filter).routes.some(r => r.row.r.id === node.req) ? base.filter : current.row.r.lifecycle;
    const destination = this.layout(filter, workScope);
    const route = destination.byId.get(node.req)!;
    const focus = resolveFocus(destination, node.key);
    const cam = { ...withoutScope(this.c), ...(workScope ? { workScope } : {}) };
    if (focus) {
      return this.move({ ...cam, ...phaseWindow(this.view, this.detailSize, focus, base.time), key: node.key,
        scroll: event ? undefined : 0, event, filter },
        340, () => this.focus(event ?? node.key), undefined, true);
    }
    const width = this.d.width, h = this.d.height;
    let z: number, point: Point;
    if (node.kind === 'requirement' && node.key === node.id) {
      z = this.routeScale(route);
      point = route.center;
    } else {
      z = node.kind === 'task' ? clamp(Math.min(width / (183 * this.c.time), h / 152), 3.25, maxZoom)
        : clamp(Math.min(width / (310 * this.c.time), h / 227), 2.2, 4.5);
      point = destination.nodes.get(node.key) ?? node;
    }
    const next = { ...cam, key: node.key, x: point.x, y: point.y, z, time: node.kind === 'requirement' ? 1 : this.c.time, filter, scroll: 0, event: undefined,
      trace: node.kind === 'requirement' ? null : this.c.trace };
    return this.move(next, 290, () => this.focus(node.key), undefined, true);
  }
  find(t: Target & { key?: string; phase?: string }) {
    const matches = (n: Landmark) => n.kind === t.kind && n.id === t.id
      && (t.req == null || n.req === t.req) && (t.phase == null || n.phase === t.phase);
    const node = this.nodes.get(t.key ?? t.id);
    if (node) return matches(node) ? node : undefined;
    if (!t.key && t.kind !== 'phase' && t.kind !== 'task' && t.kind !== 'requirement')
      return [...this.nodes.values()].find(matches);
  }
  filter(filter: Filter): Operation {
    this.remember();
    const scope = this.observation.workScope;
    const { bounds: { l, r }, routes } = this.layout(filter, scope);
    const x = filter === 'active' || filter === 'all' || !routes.length ? this.zero.x
      : panOverview({ ...this.zero, x: (l + r) / 2 }, this.d.width, l, r, this.zero.x);
    const y = scope ? routes[0]?.center.y ?? 0 : filter === 'active' ? this.zero.y : 0;
    return this.move({ ...this.zero, ...(scope ? { workScope: scope } : {}), filter, x, y }, 320, () => this.focus(), undefined, true);
  }
  trace(trace: Trace | null): Operation {
    this.remember();
    const base = this.observation;
    const matchRow = ({ row }: World['routes'][number]) => !trace || (trace.kind === 'person'
      ? row.peopleIds.includes(trace.id) : row.system?.id === trace.id);
    let workScope = base.workScope;
    let matches = this.layout(base.filter, workScope).routes.filter(matchRow);
    if (trace && workScope && !matches.length) {
      const fallback = this.layout(base.filter).routes.filter(matchRow);
      if (fallback.length) {
        workScope = undefined;
        matches = fallback;
      }
    }
    const owns = (route: World['routes'][number]) => !!trace && trace.kind === 'person'
      && route.row.activePhases.some(p => p.tasks.some(t => t.ownerIds.includes(trace.id))) ? 1 : 0;
    const at = matches.sort((a, b) => owns(b) - owns(a) || length(a.center, base) - length(b.center, base))[0];
    const stop = at?.stops.find(o => o.id === at.row.current?.id);
    const goal = trace && at
      ? { ...this.zero, ...(workScope ? { workScope } : {}), x: stop?.x ?? at.center.x, y: at.center.y,
          key: at.title.key, filter: base.filter }
      : { ...withoutScope(base), ...(workScope ? { workScope } : {}) };
    return this.move({ ...goal, trace }, 385, () => this.focus(), undefined, true);
  }
  private routeScale(route: { left: number; right: number }) {
    const width = this.detailSize.width;
    const margin = Math.min(96, width * .14);
    return clamp((width - 2 * margin) / Math.max(unit, route.right - route.left), minZoom, 3.6);
  }
  private titleInset(z: number) {
    return this.aligned && !this.gutter && z * rowPitch < 78 ? Math.min(255, this.d.width * .23) : 0;
  }
  private overviewFrame(): Lens | undefined {
    const rows = this.visible;
    if (!rows.length) return;
    const { t, b, l, r } = this.world.bounds;
    const z = clamp((this.d.height - 30) / (b - t), minZoom, 1.3);
    // Tight rows need space for the requirement name before the time track.
    const inset = this.titleInset(z);
    const time = savedTime((this.d.width - 88 - inset) / ((r - l + 72) * z), z);
    return { x: (l + r) / 2 - inset / (2 * time * z), y: (t + b) / 2, time, z };
  }
  fit(): Operation {
    const frame = this.overviewFrame();
    if (!frame) return 'unavailable';
    this.remember();
    return this.move({ ...this.c, ...frame, located: undefined, key: '', event: undefined, scroll: 0 }, 340, undefined, undefined, true);
  }
  private get frame(): Lens | undefined {
    const focus = this.local, route = this.whole;
    if (focus) return phaseWindow(this.view, this.d, focus, this.c.time);
    if (route) return { ...route.center, z: this.routeScale(route), time: 1 };
  }
  get atFrame() {
    const frame = this.frame;
    return !!frame && pixels(this.destination ?? this.c) <= pixels(frame) + .01;
  }
  // Linked zoom stops at the useful extent of a single subject. Fine
  // adjustments on the date ruler can still compare a wider range.
  zoom(point: Point, factor: number, axis: ZoomAxis = 'both', direct = false, to?: Point): boolean {
    if (!Number.isFinite(factor) || factor <= 0 || (factor === 1 && !to)) return false;
    if (this.navigating) this.stop('interrupted');
    const frame = this.frame;
    const linked = axis === 'both';
    if (frame) {
      if (axis === 'density') return false;
      axis = 'time';
      point = { x: point.x < 0 ? this.middle.x : clamp(point.x, 0, this.d.width), y: this.middle.y };
      if (to) to = { x: to.x, y: this.middle.y };
    }
    const from = this.motionKind === 'zoom' && this.destination ? this.destination : this.c;
    // The fit limit applies only to the linked map. A user deliberately
    // widening the date ruler can still reach monthly summaries.
    const floor = axis !== 'time' && !frame && !from.trace && !from.key ? this.overviewFrame() : undefined;
    if (!this.zoomPath || this.zoomPath.axis !== axis) this.zoomPath = new ZoomPath(axis, from, point);
    const lens = this.zoomPath.advance(from, this.d, point, factor, overviewDensity(this.handset),
      floor ? { z: floor.z, px: pixels(floor) } : undefined, to);
    if (linked && frame && factor < 1 && pixels(lens) <= pixels(frame) + .01) {
      if (pixels(from) > pixels(frame) + .01) {
        const target = Math.abs(pixels(lens) - pixels(frame)) < .01
          ? lens : { ...frame, z: from.z, time: pixels(frame) / (from.z * unit) };
        this.move({ ...this.c, ...target }, direct ? 0 : 150, undefined, point);
        this.zoomPath = undefined;
      }
      return true;
    }
    if (linked && frame && pixels(lens) > pixels(frame) + .01) {
      const scope = this.local;
      const extent = scope && phaseExtent(this.view, scope);
      const route = this.whole;
      lens.x = keepSubjectVisible(lens, this.d.width, extent ? extent.first * unit : route!.left,
        extent ? extent.last * unit : route!.right);
    }
    // When all rows and all days fit, leave a readable centred map. Do
    // not let extra detents shrink data into an empty corner.
    if (linked && floor && factor < 1 && sameScale(lens, floor)) {
      lens.x = floor.x;
      lens.y = floor.y;
    }
    if (sameScale(from, lens) && length(from, lens) < 1e-7) return false;
    const settled = this.zoomPath.returned;
    if (settled) this.zoomPath = undefined;
    this.move({ ...this.c, ...lens }, direct ? 0 : 105, undefined, point);
    return settled;
  }
  zoomStep(factor: number, axis: ZoomAxis, onBack?: () => void) {
    if (this.local || this.whole) {
      if (factor < 1 && this.atFrame) {
        if (onBack) onBack();
        else this.back(false, false);
      } else this.zoom(this.middle, factor);
    } else this.zoom(this.middle, factor, axis);
  }
  previewStage(progress: number) {
    const host = this.host;
    host?.cancel(this.recoil);
    if (!host || this.reduced) { this.preview = progress; this.notify(); return; }
    if (progress || !this.preview) {
      this.preview = progress;
      this.notify();
      return;
    }
    const start = host.now(), initial = this.preview;
    const release = (now: number) => {
      const t = clamp((now - start) / recoilMs, 0, 1);
      this.preview = initial * (1 - ease(t));
      if (t < 1) this.recoil = host.frame(release);
      this.notify();
    };
    this.recoil = host.frame(release);
  }
}
