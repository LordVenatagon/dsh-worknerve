import { maxPreviewShift, readyProgress } from './stageSwipe.ts';
import { keepSubjectVisible, overviewDensity, overviewPanBounds, panOverview, panWindow, type ZoomAxis } from './viewport.ts';
import { pixels, sameScale, ZoomPath } from './zoomPath.ts';
import { datedCaption, localClock } from '../domain/calendarReference.ts';
import { bindReading, validSlots, type LocatedTarget } from '../session/scene.ts';
import { timelineLocation } from '../domain/signals.ts';
import { day, keyOf, type Filter, type Target, type View } from '../domain/data.ts';
import { clamp, maxZoom, projection, rowPitch, unit,
  type Lens, type Node as Landmark, type Point, type Size, type Trace, type World } from '../domain/geometry.ts';
import { workScopes, type PersonalWork, type WorkScope } from '../domain/personal.ts';
import { phaseWindow, phaseExtent, resolveFocus } from '../domain/progress.ts';
import { length, withoutScope, type Bookmark, type Camera, type CameraHost, type Operation, type Outcome } from './cameraTypes.ts';
import { CameraWorldCache, overviewFrame, railY, reconcileCamera, refitCamera, routeScale, safeCamera, savedCamera, startCamera,
  titleInset, workOverview } from './cameraLayout.ts';
import { CameraMotion, type MotionContext } from './cameraMotion.ts';

export type { Bookmark, Camera, CameraHost, Operation, Outcome } from './cameraTypes.ts';

/** Facade of the pure camera engine: layouts in `cameraLayout.ts`, flights
 * and the navigation transaction in `cameraMotion.ts`. */
export class CameraDriver {
  c: Camera;
  d: Size = { width: 1440, height: 780 };
  stack: Bookmark[] = [];
  host?: CameraHost;
  indexOpen = true;
  notify: () => void;
  onRollback?: () => void;
  clock: ReturnType<typeof localClock>;
  private readonly cache: CameraWorldCache;
  private readonly motion: CameraMotion = new CameraMotion(this.motionContext());
  private readonly frameListeners = new Set<() => void>();
  private readonly reducedListeners = new Set<() => void>();
  private cachedRail = 0;
  private initial = true;
  private viewportWidth = 0;
  private zero: Camera;
  constructor(view: View, notify: () => void, clock = localClock()) {
    this.clock = clock;
    this.cache = new CameraWorldCache(view);
    this.notify = notify;
    this.c = this.start();
    this.zero = this.c;
  }
  /** Subscribe to 60fps rAF camera ticks without forcing full React chrome reconciliation. */
  onFrame(listener: () => void) {
    this.frameListeners.add(listener);
    return () => { this.frameListeners.delete(listener); };
  }
  /** Subscribe to reduced-motion transition cues (for 140ms opacity cross-fade). */
  onReducedTransition(listener: () => void) {
    this.reducedListeners.add(listener);
    return () => { this.reducedListeners.delete(listener); };
  }
  /** Flush any deferred direct-pan React reconciliation immediately. */
  flushFrame() { this.motion.flushPanSettle(); }
  private motionContext(): MotionContext {
    const self = this;
    return {
      get c() { return self.c; }, set c(value) { self.c = value; },
      get stack() { return self.stack; }, set stack(value) { self.stack = value; },
      get host() { return self.host; }, get d() { return self.d; }, get view() { return self.view; },
      get middle() { return self.middle; }, get local() { return self.local; }, get onRollback() { return self.onRollback; },
      notify: () => self.notify(),
      emitFrame: () => { for (const fn of self.frameListeners) fn(); },
      hasFrameListeners: () => self.frameListeners.size > 0,
      onReducedTransition: () => { for (const fn of self.reducedListeners) fn(); },
      insetFor: c => self.overlayRailFor(c),
      safe: c => self.safe(c), layout: (filter, scope) => self.layout(filter, scope),
      railY: (c, id) => self.railY(c, id), depart: () => { self.initial = false; },
    };
  }
  get view() { return this.cache.view; }
  set view(view: View) { this.cache.view = view; }
  get work(): PersonalWork | undefined { return this.cache.work; }
  set work(work: PersonalWork | undefined) { this.cache.work = work; }
  private layout(filter: Filter, scope?: WorkScope) { return this.cache.layout(filter, scope); }
  get world() { return this.layout(this.c.filter, this.c.workScope); }
  get preview() { return this.motion.preview; }
  set preview(value: number) { this.motion.preview = value; }
  retainFocus() { this.motion.retainFocus(); }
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
    const screen = this.host?.width || this.d.width;
    const base = startCamera(this.cache, this.d, screen, this.handset, this.inlineLift, this.today);
    const flexGutter = Math.max(0, (this.host?.width ?? this.d.width) - this.d.width);
    const rail = titleInset(base.z, this.d, screen >= 960 && this.indexOpen, flexGutter);
    return rail ? startCamera(this.cache, this.d, screen, this.handset, this.inlineLift, this.today, rail) : base;
  }
  resize(size: Size) {
    if (size.width < 1 || size.height < 1) return;
    const measuredRail = this.host?.rail;
    if (measuredRail && measuredRail > 0) this.cachedRail = measuredRail;
    const before = this.d, home = this.zero;
    const width = this.host?.width || size.width;
    // The full-width timeline and the detail rail share a viewport.
    // Opening the rail must not refit a saved task against the timeline.
    const resized = this.viewportWidth !== width || before.height !== size.height;
    this.viewportWidth = width;
    if (size.width !== before.width || size.height !== before.height) this.motion.zoomPath = undefined;
    this.d = size;
    this.zero = this.start();
    const refit = (c: Camera) => refitCamera(this.cache, c, home, this.zero, before, size);
    if (this.initial) this.c = this.zero;
    else if (!this.moving) this.c = refit(this.c);
    if (resized && this.stack.length) this.stack = this.stack.map(entry => ({ ...entry, c: refit(entry.c) }));
    this.motion.syncInset();
    this.notify();
  }
  /** Restore an observation saved in this browser. Only places and business
   * objects still present in the current authorized view are accepted. */
  restore(state: { c: unknown; slots?: number[]; stack?: ReadonlyArray<{ c: unknown; focus?: unknown }> }, notify = true): boolean {
    const saved = (raw: unknown) => savedCamera(this.cache, raw, this.c, c => this.safe(c));
    let camera = saved(state?.c);
    if (!camera) return false;
    this.motion.clearNav();
    this.stop('interrupted', false);
    this.motion.zoomPath = undefined;
    const slots = state.slots;
    if (validSlots(this.view, slots) && slots.some((index, i) => this.world.slots[i] !== index)) {
      this.cache.rebuild(slots);
      this.zero = this.start();
      camera = saved(state.c)!;
    }
    this.initial = false;
    this.c = camera;
    this.motion.syncInset();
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
  get local() { return resolveFocus(this.world, this.motion.flight?.key ?? this.c.key); }
  get whole() { return !this.c.trace && !this.local ? this.world.byId.get(this.c.key) : undefined; }
  get moving() { return this.motion.moving; }
  get navigating() { return this.motion.navigating; }
  get observation() { return this.motion.observation; }
  get overviewHover() { return !this.local && !this.whole && this.aligned && this.c.z < .52; }
  requirementAt(y: number) {
    const t = projection(this.c, this.d).inverse({ x: 0, y }).y;
    return this.visible.find(r => Math.abs(r.center.y - t) <= rowPitch / 2)?.row.r.id;
  }
  get reduceMotion() { return this.motion.reduced; }
  set reduceMotion(value: boolean) { this.motion.setReduced(value); }
  get dock() { return this.motion.dock; }
  get backdrop() { return this.motion.backdrop; }
  get fade() { return this.motion.fade; }
  /** The preview is a temporary movement on the existing date axis. It
   * never mutates the user's bookmark, saved scale or observation history. */
  get lens(): Camera {
    const focus = this.local;
    if (!focus) return this.c;
    const { stage, route } = focus;
    const neighbor = route.stops[route.stops.indexOf(stage) + Math.sign(this.preview)];
    const anchor = (s: typeof stage) => s.timing.center != null ? s.timing.center * unit : s.x;
    const dx = !this.reduceMotion && this.preview && neighbor && (neighbor.date || neighbor.timing.center != null)
      && (stage.date || stage.timing.center != null) ? anchor(neighbor) - anchor(stage) : 0;
    const span = this.d.width / (this.c.z * this.c.time);
    return { ...this.c, x: this.c.x + clamp(dx, -span, span) * maxPreviewShift * Math.abs(this.preview) / readyProgress,
      y: route.center.y + (this.middle.y - this.dock.y) / this.c.z };
  }
  get safeInsetLeft() { return this.motion.safeInsetLeft; }
  private overlayRailFor(c: Camera): number {
    if (!this.host || !this.indexOpen) return 0;
    const screen = this.host.width || this.d.width;
    if (screen < 960) return 0;
    const world = this.layout(c.filter, c.workScope);
    const hasDetail = !!resolveFocus(world, c.key) || (!c.trace && world.byId.has(c.key));
    if (!hasDetail) return 0;
    const measured = this.host.rail;
    if (measured && measured > 0) this.cachedRail = measured;
    return this.cachedRail;
  }
  get gutter() {
    const flexGutter = Math.max(0, (this.host?.width ?? this.d.width) - this.d.width);
    if (flexGutter > 0) return flexGutter;
    return this.local || this.whole ? this.overlayRailFor(this.c) : 0;
  }
  // The overview uses the full calendar. Entering a requirement reserves
  // an overlay rail. Measure its CSS width before calculating the target camera.
  private get detailSize(): Size {
    const measured = this.host?.rail;
    if (measured && measured > 0) this.cachedRail = measured;
    const screen = this.host?.width || this.d.width;
    const rail = this.indexOpen && screen >= 960 ? (measured || this.cachedRail) : 0;
    return rail ? { ...this.d, width: Math.max(1, this.d.width - rail) } : this.d;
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
    const previous = this.cache.reconcileWorld(view, () => this.selected?.req);
    if (!previous) return;
    this.zero = this.start();
    const safe = (c: Camera) => (!c.key || this.nodes.has(c.key))
      && (!c.trace || view.places.has(c.trace.kind + '/' + c.trace.id));
    const checked = (c: Camera) => reconcileCamera(this.cache, previous, c, next => this.safe(next));
    const destination = this.motion.destination;
    if (destination && (!safe(destination) || checked(destination) !== destination)) {
      this.stop('interrupted', false);
      this.motion.zoomPath = undefined;
    }
    this.stack = this.stack.filter(b => safe(b.c)).map(b => ({ ...b, c: checked(b.c) }));
    this.c = checked(this.c);
    if (!safe(this.c)) {
      this.motion.clearNav();
      this.stop('interrupted', false);
      this.motion.zoomPath = undefined;
      this.c = { ...this.c, key: '', event: undefined, scroll: 0, trace: null };
    }
  }
  /** Record the reading position of the open subject. A flight owns the
   * camera, so a scroll during it is ignored. Does not notify. */
  setScroll(scroll: number) {
    if (!this.c.key || this.moving || this.c.scroll === scroll) return false;
    this.c = { ...this.c, scroll };
    return true;
  }
  stop(reason: Outcome = 'interrupted', notify = true) { this.motion.stop(reason, notify); }
  private remember(onReturn?: () => void, preserveInFlight = false) { this.motion.remember(onReturn, preserveInFlight); }
  private focus(key?: string, marker?: string, opener?: Bookmark['opener']) { this.motion.focus(key, marker, opener); }
  private move(dest: Camera, ms: number, done?: () => void, anchor?: Point, fly = false): Operation {
    return this.motion.move(dest, ms, done, anchor, fly);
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
  private safe(c: Camera): Camera { return safeCamera(this.cache, c, this.d, this.today); }
  private railY(c: Camera, id: string) { return railY(this.cache, c, this.d, id, this.wholeRail); }
  get wholeRail() { return this.gutter ? 79 : this.handset ? 116 : 125; }
  private workOverview(scope?: WorkScope): Camera {
    return workOverview(this.cache, this.zero, this.observation.filter, scope);
  }
  setWorkScope(scope?: WorkScope): Operation {
    if (scope && (!this.work || !(workScopes as readonly string[]).includes(scope))) return 'unavailable';
    const current = this.observation;
    if (scope === current.workScope && !current.key && !current.trace && !this.navigating) return 'done';
    const launch = this.stack.find(entry => !entry.c.key && !entry.c.trace && !entry.c.workScope)?.c;
    const overview = [...this.stack].reverse().find(entry => !entry.c.key && !entry.c.trace)?.c;
    const base = current.key || current.trace ? overview ?? this.zero : current;
    const ms = this.frameListeners.size > 0 ? 240 : 0;
    this.motion.clearNav();
    if (!scope) {
      this.stack = [];
      return this.move(launch ?? withoutScope(base), ms);
    }
    if (!current.workScope && !base.workScope) this.stack = [{ c: launch ?? withoutScope(base) }];
    else this.stack = launch ? [{ c: launch }] : [];
    const row = this.layout(base.filter, scope).routes[0];
    return this.move({ ...withoutScope(base), key: '', trace: null, located: undefined, event: undefined, scroll: 0,
      workScope: scope, y: row?.center.y ?? 0 }, ms);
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
    this.motion.clearNav();
    this.stack = scope ? this.stack.filter(({ c }) => !c.key && !c.trace && !c.workScope).slice(0, 1) : [];
    return this.move(this.workOverview(scope), 380, () => this.focus(), undefined, true);
  }
  back(all = false, restorePanel = true): Operation {
    if (all) return this.reset();
    this.motion.clearNav();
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
    const todayX = day(this.today) * unit;
    const x = c.trace || c.key ? target
      : panOverview(c, this.d.width, l, r, target, this.titleInset(c.z), todayX, ms === 0);
    this.move({ ...c, x, y: c.y + dy / c.z }, ms);
    return 0;
  }
  /** Spring smoothly back into overview bounds after a rubber-band drag release,
   * or flush pending direct-pan chrome reconciliation when already in bounds. */
  settleOverview() {
    if (this.local || this.whole || this.c.key || this.c.trace) return;
    const { l, r } = this.world.bounds;
    const { min, max } = overviewPanBounds(this.c, this.d.width, l, r, this.titleInset(this.c.z), day(this.today) * unit);
    const clamped = clamp(this.c.x, min, max);
    if (Math.abs(clamped - this.c.x) > 1e-4) {
      this.move({ ...this.c, x: clamped }, 220);
    } else {
      this.flushFrame();
    }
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
    const x = panOverview(base, this.d.width, l, r, point.x, this.titleInset(base.z), day(this.today) * unit);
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
    this.fromTick = !this.reduceMotion ? this.host?.tick(id) : undefined;
    if (this.navigating || taskId !== this.c.key) return this.go(node, true, id, onReturn);
    else {
      if (this.c.event !== id || onReturn) this.remember(onReturn);
      this.motion.interruptInPlace();
      const stamp = this.view.atDay(this.view.events.get(id)?.at);
      const at = stamp != null ? stamp * unit : this.c.x;
      const px = projection(this.c, this.d).x(at);
      const rail = this.overlayRailFor(this.c);
      const x = px < rail || px > this.d.width ? at - (rail ? rail / (2 * this.c.z * this.c.time) : 0) : this.c.x;
      const moved = Math.abs(x - this.c.x) > 1e-4;
      if (moved) {
        return this.move({ ...this.c, x, event: id, scroll: undefined }, 240, () => this.focus(id));
      }
      this.c = { ...this.c, x, event: id, scroll: undefined };
      this.notify();
      this.motion.claimFocus();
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
  private isDescendant(parentKey: string, targetNode: Landmark): boolean {
    if (this.view.phases.has(parentKey)) {
      return targetNode.kind === 'task' && this.view.tasks.get(targetNode.id)?.phaseId === parentKey;
    }
    if (this.view.req.has(parentKey)) {
      return targetNode.req === parentKey && targetNode.key !== parentKey;
    }
    return false;
  }
  go(target: Target & { key?: string; phase?: string }, remember = true, event?: string, onReturn?: () => void): Operation {
    const node = this.find(target);
    if (!node || (event && !this.view.taskHistory.get(node.key)?.some(e => e.id === event))) return 'unavailable';
    const current = this.world.byId.get(node.req)!;
    const base = this.observation;
    const scope = base.workScope;
    const drillingDeeper = this.motion.navigating
      && (!this.motion.observation.key || this.isDescendant(this.motion.observation.key, node));
    if (remember) this.remember(onReturn, drillingDeeper);
    const inScope = !!scope && this.layout(base.filter, scope).routes.some(r => r.row.r.id === node.req);
    const workScope = inScope ? scope : undefined;
    const filter = inScope ? base.filter
      : this.layout(base.filter).routes.some(r => r.row.r.id === node.req) ? base.filter : current.row.r.lifecycle;
    const destination = this.layout(filter, workScope);
    const route = destination.byId.get(node.req)!;
    const focus = resolveFocus(destination, node.key);
    const cam = { ...withoutScope(this.c), ...(workScope ? { workScope } : {}) };
    if (focus) {
      const win = phaseWindow(this.view, this.detailSize, focus, base.time);
      const targetCam: Camera = { ...cam, ...win, key: node.key, scroll: event ? undefined : 0, event, filter };
      const rail = this.overlayRailFor(targetCam);
      if (rail > 0) targetCam.x -= rail / (2 * targetCam.z * targetCam.time);
      return this.move(targetCam, 340, () => this.focus(event ?? node.key), undefined, true);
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
    const next: Camera = { ...cam, key: node.key, x: point.x, y: point.y, z, time: node.kind === 'requirement' ? 1 : this.c.time, filter, scroll: 0, event: undefined,
      trace: node.kind === 'requirement' ? null : this.c.trace };
    const rail = this.overlayRailFor(next);
    if (rail > 0) next.x -= rail / (2 * next.z * next.time);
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
    const rail = this.titleInset(this.zero.z);
    const todayX = day(this.today) * unit;
    const x = filter === 'active' || filter === 'all' || !routes.length ? this.zero.x
      : panOverview(this.zero, this.d.width, l, r, this.zero.x, rail, todayX);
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
  private routeScale(route: { left: number; right: number }) { return routeScale(this.detailSize, route); }
  private titleInset(z: number) { return titleInset(z, this.d, this.aligned, this.gutter); }
  private overviewFrame(): Lens | undefined { return overviewFrame(this.world, this.d, this.aligned, this.gutter); }
  fit(): Operation {
    const base = this.motion.observation;
    const frame = overviewFrame(this.layout(base.filter, base.workScope), this.d, this.aligned, this.gutter);
    if (!frame) return 'unavailable';
    this.remember(undefined, true);
    return this.move({ ...base, ...frame, located: undefined, key: '', event: undefined, scroll: 0 }, 340, undefined, undefined, true);
  }
  private get frame(): Lens | undefined {
    const focus = this.local, route = this.whole;
    if (focus) return phaseWindow(this.view, this.d, focus, this.c.time);
    if (route) return { ...route.center, z: this.routeScale(route), time: 1 };
  }
  get atFrame() {
    const frame = this.frame;
    return !!frame && pixels(this.motion.destination ?? this.c) <= pixels(frame) + .01;
  }
  // Linked zoom stops at the useful extent of a single subject. Fine
  // adjustments on the date ruler can still compare a wider range.
  zoom(point: Point, factor: number, axis: ZoomAxis = 'both', direct = false, to?: Point): boolean {
    if (!Number.isFinite(factor) || factor <= 0 || (factor === 1 && !to)) return false;
    if (this.navigating) this.stop('interrupted');
    const motion = this.motion;
    const frame = this.frame;
    const linked = axis === 'both';
    if (frame) {
      if (axis === 'density') return false;
      axis = 'time';
      point = { x: point.x < 0 ? this.middle.x : clamp(point.x, 0, this.d.width), y: this.middle.y };
      if (to) to = { x: to.x, y: this.middle.y };
    }
    const from = motion.motionKind === 'zoom' && motion.destination ? motion.destination : this.c;
    // The fit limit applies only to the linked map. A user deliberately
    // widening the date ruler can still reach monthly summaries.
    const floor = axis !== 'time' && !frame && !from.trace && !from.key ? this.overviewFrame() : undefined;
    if (!motion.zoomPath || motion.zoomPath.axis !== axis) motion.zoomPath = new ZoomPath(axis, from, point);
    const path = motion.zoomPath;
    const lens = path.advance(from, this.d, point, factor, overviewDensity(this.handset),
      floor ? { z: floor.z, px: pixels(floor) } : undefined, to);
    if (linked && frame && factor < 1 && pixels(lens) <= pixels(frame) + .01) {
      if (pixels(from) > pixels(frame) + .01) {
        const target = Math.abs(pixels(lens) - pixels(frame)) < .01
          ? lens : { ...frame, z: from.z, time: pixels(frame) / (from.z * unit) };
        this.move({ ...this.c, ...target }, direct ? 0 : 150, undefined, point);
        motion.zoomPath = undefined;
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
    const settled = path.returned;
    if (settled) motion.zoomPath = undefined;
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
  previewStage(progress: number) { this.motion.previewStage(progress); }
  /** Explicitly apply a validated lane-slot permutation (e.g. when user changes
   * attention gravity or switches Bell-Curve / Top-Decay layout). Never runs on
   * background updates so rows stay spatially stable under the pointer. */
  applySlots(slots: readonly number[]) {
    if (!validSlots(this.view, slots)) return false;
    if (slots.every((index, i) => this.world.slots[i] === index)) return false;
    this.motion.clearNav();
    this.stop('interrupted', false);
    this.motion.zoomPath = undefined;
    this.cache.rebuild(slots);
    this.zero = this.start();
    if (!this.local && !this.whole) {
      const target = this.safe({ ...this.c, y: this.zero.y });
      if (Math.abs(target.y - this.c.y) > 1e-4) {
        this.move(target, 240);
        return true;
      }
      this.c = target;
    }
    this.notify();
    return true;
  }
}
