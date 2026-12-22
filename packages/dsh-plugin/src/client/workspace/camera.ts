import { maxPreviewShift, readyProgress, recoilMs } from './stageSwipe.ts';
import { keepSubjectVisible, overviewDensity, panWindow, restoredDensity, savedTime, scaleAt, type ZoomAxis } from './viewport.ts';
import { pixels, sameScale, ZoomPath } from './zoomPath.ts';
import { datedCaption, localClock } from './calendarReference.ts';
import { bindReading, validSlots, type LocatedTarget } from './scene.ts';
import { timelineLocation } from './signals.ts';
import { day, keyOf, type Filter, type Target, type View } from './data.ts';
import { buildWorld, restoredLayout, clamp, mix, minZoom, maxZoom, projection, rowPitch, smooth, unit,
  type Lens, type Node as Landmark, type Point, type Size, type Trace, type World } from './geometry.ts';
import { personalWork } from './personal.ts';
import { phaseWindow, phaseExtent, resolveFocus } from './progress.ts';

export type Camera = Lens & { key: string; event?: string; located?: LocatedTarget; scroll?: number; filter: Filter; trace: Trace | null };
export type Bookmark = { c: Camera; focus?: string; opener?: string | string[]; onReturn?: () => void };
const ease = (t: number) => 1 - (1 - t) ** 3;
const length = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const same = (a: Camera, b: Camera) => length(a, b) < .00001 && Math.abs(a.time - b.time) < .00001
  && a.key === b.key && a.located?.id === b.located?.id && a.located?.revision === b.located?.revision
  && a.located?.anchor === b.located?.anchor && a.event === b.event && (a.scroll ?? 0) === (b.scroll ?? 0) && Math.abs(a.z - b.z) < .00001 && a.filter === b.filter && a.trace === b.trace;

export class CameraDriver {
  c: Camera;
  d: Size = { width: 1440, height: 780 };
  world: World;
  stack: Bookmark[] = [];
  root: HTMLElement | null = null;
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
  private zooming = false;
  view: View;
  notify: () => void;
  private zero: Camera;
  clock: ReturnType<typeof localClock>;
  constructor(view: View, notify: () => void, clock = localClock()) {
    this.clock = clock;
    this.view = view;
    this.notify = notify;
    this.world = buildWorld(view);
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
    const screen = this.root?.clientWidth || width;
    const compact = screen < 960;
    // Portrait uses a week at reading size. Keep time precision independent
    // of lane spacing even on short screens and after rotating the device.
    const phone = this.handset;
    const z = phone ? clamp((height - 4) / (3 * rowPitch), 1.29, 1.34)
      : compact ? clamp(height / 834, .91, 1.02) : clamp((height - 24) / 850, .655, 1.13);
    const mine = personalWork(this.view);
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
    const centers = this.world.today.centers;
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
    return this.safe({ x, y: (this.world.byId.get(primary?.row.r.id ?? '')?.center.y ?? 0) + originOffset,
      z, time, key: '', filter: 'active', trace: null });
  }
  resize(size: Size) {
    if (size.width < 1 || size.height < 1) return;
    const before = this.d, home = this.zero;
    const width = this.root?.clientWidth || size.width;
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
      const focus = resolveFocus(this.world, c.key);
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
  restore(state: { c: unknown; slots?: number[]; stack?: ReadonlyArray<{ c: unknown; focus?: unknown }> }): boolean {
    const filters: Filter[] = ['active', 'completed', 'changed', 'late', 'blocked', 'all'];
    const saved = (raw: any): Camera | undefined => {
      if (!raw || typeof raw !== 'object') return;
      const x = Number(raw.x), y = Number(raw.y), z = Number(raw.z), time = Number(raw.time);
      if (![x, y, z, time].every(Number.isFinite) || z <= 0 || time <= 0) return;
      const filter: Filter = filters.includes(raw.filter) ? raw.filter : 'active';
      const trace = raw.trace && (raw.trace.kind === 'person' || raw.trace.kind === 'system')
        && typeof raw.trace.id === 'string' && this.view.places.has(raw.trace.kind + '/' + raw.trace.id)
        ? { kind: raw.trace.kind as Trace['kind'], id: raw.trace.id } : null;
      let key = typeof raw.key === 'string' && this.nodes.has(raw.key) ? raw.key : '';
      if (key) {
        const route = this.world.byId.get(this.nodes.get(key)!.req);
        const visible = new Set(this.view.filtered(filter));
        if (!route || !visible.has(route.row)) key = '';
      }
      return this.safe({ ...this.c, x, y, z: restoredDensity(z), time: savedTime(time, restoredDensity(z)), key, filter, trace,
        located: !key && raw.located && this.view.places.has(keyOf(raw.located)) ? raw.located : undefined,
        ...(key && this.view.taskHistory.get(key)?.some(e => e.id === raw.event) ? { event: raw.event } : {}),
        ...(key && Number.isFinite(raw.scroll) ? { scroll: Math.max(0, raw.scroll) } : {}) });
    };
    let camera = saved(state?.c);
    if (!camera) return false;
    this.stop();
    this.zoomPath = undefined;
    const slots = state.slots;
    if (validSlots(this.view, slots) && slots.some((index, i) => this.world.slots[i] !== index)) {
      this.world = buildWorld(this.view, restoredLayout(this.view, slots));
      this.zero = this.start();
      camera = saved(state.c)!;
    }
    this.initial = false;
    this.c = camera;
    this.stack = (Array.isArray(state.stack) ? state.stack : []).flatMap(entry => {
      const c = saved(entry?.c);
      return c ? [{ c, ...(typeof entry.focus === 'string' ? { focus: entry.focus } : {}) }] : [];
    }).slice(-48);
    this.notify();
    return true;
  }
  get nodes() { return this.world.nodes; }
  get visible() {
    const rows = new Set(this.view.filtered(this.c.filter));
    return this.world.routes.filter(route => rows.has(route.row));
  }
  get selected() { return this.nodes.get(this.c.key); }
  get local() { return resolveFocus(this.world, this.flight?.key ?? this.c.key); }
  get whole() { return !this.c.trace && !this.local ? this.world.byId.get(this.c.key) : undefined; }
  get moving() { return !!this.motion; }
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
  get gutter() { return Math.max(0, (this.root?.clientWidth ?? this.d.width) - this.d.width); }
  // The overview uses the full calendar. Entering a requirement reserves
  // a rail. Measure its CSS width before calculating the target camera.
  private get detailSize(): Size {
    const rail = this.root?.querySelector<HTMLElement>('[data-rail-size]');
    return rail && rail.offsetWidth ? { ...this.d, width: this.d.width - rail.offsetWidth } : this.d;
  }
  get row() { return this.view.byId.get(this.selected?.req ?? ''); }
  // A lane starts above its geometric half-pitch to fit the title above the rail.
  get inlineLift() { return this.handset ? 14 : 9; }
  get rowLift() { return clamp(rowPitch * this.c.z * .15 - 3, 0, this.inlineLift); }
  get handset() { return (this.root?.clientWidth || this.d.width) <= 600; }
  get inlineRows() {
    const c = this.backdrop ?? this.c;
    return !c.key && !c.trace && (this.root?.clientWidth || this.d.width) < 960;
  }
  get aligned() {
    const c = this.backdrop ?? this.c;
    return !c.key && !c.trace && !!this.root && this.root.clientWidth >= 960 && this.indexOpen;
  }
  get origin() { return this.zero; }
  get middle() { return { x: this.d.width / 2, y: this.d.height / 2 }; }
  reconcile(view: View) {
    if (this.view.rows === view.rows) {
      const { today } = this.world;
      this.world = { ...this.world, today: { ...today, readings: { ...today.readings, calendar: view.calendar, agenda: view.agenda } } };
      this.view = view;
      return;
    }
    this.world = buildWorld(view, this.world, this.selected?.req);
    this.view = view;
    this.zero = this.start();
    const safe = (c: Camera) => (!c.key || this.nodes.has(c.key))
      && (!c.trace || view.places.has(c.trace.kind + '/' + c.trace.id));
    const checked = (c: Camera) => {
      const event = c.event && view.taskHistory.get(c.key)?.some(e => e.id === c.event) ? c.event : undefined;
      const item = c.located && bindReading(view, c.located);
      const located = item?.revision === 'changed' || (item && !view.places.has(keyOf(item))) ? undefined : item;
      return event === c.event && located?.id === c.located?.id && located?.revision === c.located?.revision
        ? c : { ...c, event, located };
    };
    this.stack = this.stack.filter(b => safe(b.c)).map(b => ({ ...b, c: checked(b.c) }));
    this.c = checked(this.c);
    if (this.destination && checked(this.destination) !== this.destination) this.stop();
    if (!safe(this.c) || (this.destination && !safe(this.destination))) {
      this.stop();
      this.zoomPath = undefined;
      this.c = { ...this.c, key: '', event: undefined, scroll: 0, trace: null };
    }
  }
  stop() {
    cancelAnimationFrame(this.motion);
    cancelAnimationFrame(this.recoil);
    this.flight = undefined;
    this.preview = 0;
    if (this.motion && this.zooming) this.zoomPath = undefined;
    this.motion = 0;
    this.destination = null;
  }
  private remember(onReturn?: () => void) {
    const c = this.c;
    if (!onReturn && this.stack.at(-1) && same(this.stack.at(-1)!.c, c)) return;
    const tree = this.root?.getRootNode() as Document | ShadowRoot | undefined;
    const active = tree?.activeElement as HTMLElement | null;
    const data = active && this.root?.contains(active) ? active.dataset : undefined;
    // Multiple controls can lead to the same object. Keep its exact opener
    // only in this live view. Persist just the validated object id.
    const list = data?.layerItem && active?.closest<HTMLElement>('[data-return-layer]')?.dataset;
    const layer = data?.layerReq ?? (list && list.returnLayer);
    const focus = layer ?? data?.tick ?? data?.record ?? data?.place ?? data?.returnGroup;
    const group = data?.returnGroup ?? (data?.stageGroup && data.place);
    const attr = (name: string, value: string) => '[data-' + name + '="' + CSS.escape(value) + '"]';
    let opener: Bookmark['opener'] = group ? 'button[data-stage-group]' + attr('place', group)
      : data?.returnList ? 'button' + attr('stage-list', data.returnList) : undefined;
    if (layer) {
      // The menu is gone on return. Prefer the same group, then the row
      // and finally the requirement if the visible layers have changed.
      const label = list ? list.returnLabel : data?.label;
      opener = ['button' + attr('layer-row', layer), 'button' + attr('label', layer) + attr('place', layer)];
      if (label) opener.unshift('button:not([tabindex="-1"])' + attr('layer-req', layer) + attr('label', label));
    }
    if (!opener && data && active) {
      for (const name of ['record-group', 'stage-start', 'phase-field', 'stage-open', 'stage-time', 'duration', 'deadline', 'planned', 'plan-caption', 'label', 'pin', 'current', 'overview-stage', 'range-edge', 'source-day']) {
        const value = active.getAttribute('data-' + name);
        if (!value) continue;
        opener = 'button' + attr(name, value) + (data.place ? attr('place', data.place) : '');
        break;
      }
    }
    const history = this.stack.slice(-47);
    // Long sessions can exceed the bookmark budget. Preserve the launch
    // view while moving through stages, even after the first 48 stops.
    const first = this.stack[0];
    if (this.stack.length > 47 && c.key && !first.c.key && !first.c.trace
        && !history.some(entry => !entry.c.key && !entry.c.trace)) history[0] = first;
    this.stack = [...history, { c, onReturn, focus, opener }];
  }
  private focus(key?: string, marker?: string, opener?: Bookmark['opener']) {
    const revision = this.focusRevision;
    requestAnimationFrame(() => {
      if (!this.root || revision !== this.focusRevision) return;
      const id = key && CSS.escape(key);
      const located = marker && this.root.querySelector<HTMLElement>('button[data-located="' + CSS.escape(marker) + '"]');
      let origin: HTMLElement | null = null;
      if (opener) for (const selector of Array.isArray(opener) ? opener : [opener]) {
        origin = this.root.querySelector<HTMLElement>(selector);
        if (origin) break;
      }
      const el = origin || located || id && (this.root.querySelector<HTMLElement>('button[data-record="' + id + '"]')
        ?? this.root.querySelector<HTMLElement>('button[data-tick="' + id + '"]')
        ?? this.root.querySelector<HTMLElement>('button[data-place="' + id + '"]:not([tabindex="-1"])')
        ?? this.root.querySelector<HTMLElement>('button[data-place="' + id + '"]'));
      // The all-requirements dialog and the aligned index share object ids.
      // An offscreen duplicate would pan the restored map via its onFocus.
      // Return focus to the dialog opener and leave Tab navigation intact.
      const row = el && el.closest('.wn-aligned .wn-entry');
      if (row && row.parentElement) {
        const box = row.getBoundingClientRect(), clip = row.parentElement.getBoundingClientRect();
        const center = box.top + box.height / 2;
        if (center < clip.top || center > clip.bottom) {
          (this.root.querySelector<HTMLElement>('.wn-all') ?? this.root).focus({ preventScroll: true });
          return;
        }
      }
      (el || this.root).focus({ preventScroll: true });
    });
  }
  // Return directly to the overview that actually launched this visit.
  // Skip intermediate detail callbacks: Escape still retraces them one by one.
  returnToMap() {
    while (this.stack.length) {
      const { c } = this.stack[this.stack.length - 1];
      if (!c.key && !c.trace) return this.back(false, false);
      this.stack.pop();
    }
    this.reset();
  }
  private laneRange?: { world: World; filter: Filter; lo: number; hi: number };
  private safe(c: Camera): Camera {
    const { l, r, t, b } = this.world.bounds;
    const padX = this.d.width * .34 / (c.z * c.time), padY = this.d.height * .34 / c.z;
    let y = clamp(c.y, t - padY, b + padY);
    if (!c.key && !c.trace) {
      // Hidden historical lanes and deep task geometry can extend well
      // beyond the list. At a scroll limit keep a visible row in reach.
      if (this.laneRange?.world !== this.world || this.laneRange.filter !== c.filter) {
        let lo = Infinity, hi = -Infinity;
        const visible = new Set(this.view.filtered(c.filter));
        for (const route of this.world.routes) {
          if (!visible.has(route.row)) continue;
          lo = Math.min(lo, route.center.y);
          hi = Math.max(hi, route.center.y);
        }
        this.laneRange = { world: this.world, filter: c.filter, lo, hi };
      }
      const { lo, hi } = this.laneRange;
      if (lo <= hi) {
        // Preserve room for a pointer-anchored zoom out of a compact
        // overview, with no abrupt change at a semantic zoom threshold.
        const inset = smooth(.24, .52, c.z) * Math.min((hi - lo) / 2,
          Math.max(0, (this.d.height / 2 - 15) / c.z - rowPitch / 2));
        y = clamp(y, lo + inset, hi - inset);
      }
    }
    return { ...c, x: clamp(c.x, Math.min(l, day(this.today) * unit) - padX, Math.max(r, day(this.today) * unit) + padX), y };
  }
  private railY(c: Camera, id: string) {
    return c.key === id && !c.trace ? this.wholeRail : projection(c, this.d).y(this.world.byId.get(id)!.center.y);
  }
  get wholeRail() { return this.gutter ? 79 : this.handset ? 116 : 125; }
  private move(dest: Camera, ms: number, done?: () => void, anchor?: Point, fly = false) {
    const dock = this.dock;
    const leaving = this.local;
    // Retargeting a wheel flight carries its intended scale through
    // the next event. A separate interrupted gesture starts afresh.
    this.zooming = false;
    this.stop();
    this.zooming = !!anchor;
    // A later user action wins. Closing the previous panel may itself
    // move focus during this animation and must not cancel the transfer.
    const revision = ++this.focusRevision;
    if (!anchor) this.zoomPath = undefined;
    this.initial = false;
    const c = this.c, goal = this.safe(dest);
    if (!goal.key || !this.view.taskHistory.get(goal.key)?.some(e => e.id === goal.event)) delete goal.event;
    const entering = resolveFocus(this.world, goal.key);
    const focus = entering ?? leaving;
    const sameRoute = entering && leaving && entering.route === leaving.route;
    const crossing = sameRoute && leaving.stage !== entering.stage;
    const direction = crossing ? Math.sign(entering.route.stops.indexOf(entering.stage)
      - leaving.route.stops.indexOf(leaving.stage)) : 0;
    const startY = focus && !leaving ? this.railY(c, focus.route.row.r.id) : dock.y;
    const endY = focus && !entering ? this.railY(goal, focus.route.row.r.id) : 48;
    if (!ms || this.reduced) {
      this.c = goal;
      this.notify();
      done?.();
      return;
    }
    this.destination = goal;
    const end = anchor && scaleAt(c, this.d, anchor, goal.z, goal.time);
    const start = performance.now();
    const step = (now: number) => {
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
        if (revision === this.focusRevision) done?.();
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
        this.motion = requestAnimationFrame(step);
      }
      this.notify();
    };
    this.motion = requestAnimationFrame(step);
  }
  now() {
    this.remember();
    // Leave a focused phase explicitly. Preserve reading precision when
    // already close, or show the surrounding day for a coarse overview.
    const base = this.local || this.whole ? this.zero : this.c;
    const width = Math.max(310, Math.min(1550, this.d.width * .8));
    const time = Math.max(base.time, width / (base.z * unit));
    this.move({ ...base, x: this.clock.at * unit, time, located: undefined }, 290, undefined, undefined, true);
  }
  reset() {
    this.stack = [];
    this.move(this.zero, 380, () => this.focus(), undefined, true);
  }
  back(all = false, restorePanel = true) {
    if (all) return this.reset();
    const prev = this.stack.pop();
    if (!prev) return this.reset();
    this.move(prev.c, 370, () => {
      if (restorePanel && prev.onReturn) prev.onReturn();
      else this.focus(prev.c.event ?? prev.focus, undefined, prev.opener);
    }, undefined, true);
  }
  pan(dx: number, dy: number, ms = 0) {
    const c = this.c;
    const focus = this.local, route = this.whole;
    if (focus || route) {
      if (dy) this.root?.querySelector('[data-work-scroll]')?.scrollBy({ top: dy });
      if (!dx) return 0;
      const extent = focus ? phaseExtent(this.view, focus) : null;
      const { x, excess } = panWindow(c, this.d.width, extent ? extent.first * unit : route!.left,
        extent ? extent.last * unit : route!.right, dx);
      if (Math.abs(x - c.x) > 1e-7) this.move({ ...c, x }, ms);
      return excess;
    }
    this.move({ ...c, x: c.x + dx / (c.z * c.time), y: c.y + dy / c.z }, ms);
    return 0;
  }
  returnToPhase() {
    const stage = this.local?.stage;
    if (!stage) return;
    if (this.stack.at(-1)?.c.key === stage.key) this.back(false, false);
    else this.go(stage);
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
  locate(n: number, req?: string, reading?: LocatedTarget, onReturn?: () => void) {
    this.remember(onReturn);
    const at = req && this.world.byId.get(req);
    if (!at) { this.move({ ...this.c, located: undefined, x: n * unit }, 280); return; }
    // A notice can belong to an off-screen lane or to a different filter.
    // Bring both axes into view. The previous observation is one Esc away.
    const base = (this.aligned && this.c.z >= .65) || (this.inlineRows && this.c.z >= .73) ? this.c : this.zero;
    const filter = at.row.r.lifecycle === 'completed' ? 'all' : base.filter;
    const y = projection(base, this.d).y(at.center.y);
    const edge = rowPitch * base.z * .5;
    const located = reading && bindReading(this.view, { kind: reading.kind, id: reading.id, req, ...(reading.anchor ? { anchor: reading.anchor } : {}) });
    this.move({ ...base, filter, key: '', trace: null, event: undefined, located, x: n * unit,
      y: y < edge || y > this.d.height - edge ? at.center.y : base.y },
      310, () => this.focus(at.row.r.id, this.located?.target.id), undefined, true);
  }
  jump(point: Point) {
    this.remember();
    this.move({ ...this.c, ...point, key: '' }, 340, undefined, undefined, true);
  }
  current(id: string) {
    const route = this.world.byId.get(id);
    if (!route) return;
    const current = route.stops.find(s => s.id === route.row.current?.id);
    this.go(current ?? route.title);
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
    this.c = { ...this.c, event: id, scroll: this.root?.querySelector('[data-work-scroll]')?.scrollTop };
    this.notify();
  }
  followEvent(taskId: string, id: string, onReturn?: () => void) {
    const node = this.nodes.get(taskId);
    if (node?.kind !== 'task' || !this.view.taskHistory.get(taskId)?.some(e => e.id === id)) return false;
    const pin = this.root?.querySelector<HTMLElement>('[data-tick="' + CSS.escape(id) + '"] i')?.getBoundingClientRect();
    this.fromTick = pin && !this.reduced ? { x: pin.left + pin.width / 2, y: pin.top + pin.height / 2 } : undefined;
    if (taskId !== this.c.key) this.go(node, true, id, onReturn);
    else {
      if (this.c.event !== id || onReturn) this.remember(onReturn);
      this.stop();
      const stamp = this.view.atDay(this.view.events.get(id)?.at);
      const at = stamp != null ? stamp * unit : this.c.x;
      const px = projection(this.c, this.d).x(at);
      const x = px < 0 || px > this.d.width ? at : this.c.x;
      this.c = { ...this.c, x, event: id, scroll: undefined };
      this.notify();
      this.focus(id);
    }
    return true;
  }
  adjacent(direction: number) {
    const focus = this.local;
    if (!focus) return;
    const stages = focus.route.stops;
    const next = stages[stages.indexOf(focus.stage) + direction];
    if (!next) return;
    this.remember();
    this.c = { ...this.c, x: this.lens.x };
    this.go(next, false);
  }
  go(node: Landmark, remember = true, event?: string, onReturn?: () => void): void {
    const route = this.world.byId.get(node.req)!;
    if (remember) this.remember(onReturn);
    const filter = this.visible.includes(route) ? this.c.filter : route.row.r.lifecycle;
    const focus = resolveFocus(this.world, node.key);
    if (focus) {
      this.move({ ...this.c, ...phaseWindow(this.view, this.detailSize, focus, this.c.time), key: node.key,
        scroll: event ? undefined : 0, event, filter },
        340, () => this.focus(event ?? node.key), undefined, true);
      return;
    }
    const width = this.d.width, h = this.d.height;
    let z: number, point: Point;
    if (node.kind === 'requirement' && node.key === node.id) {
      z = this.routeScale(route);
      point = route.center;
    } else {
      z = node.kind === 'task' ? clamp(Math.min(width / (183 * this.c.time), h / 152), 3.25, maxZoom)
        : clamp(Math.min(width / (310 * this.c.time), h / 227), 2.2, 4.5);
      point = node;
    }
    const next = { ...this.c, key: node.key, x: point.x, y: point.y, z, time: node.kind === 'requirement' ? 1 : this.c.time, filter, scroll: 0, event: undefined,
      trace: node.kind === 'requirement' ? null : this.c.trace };
    this.move(next, 290, () => this.focus(node.key), undefined, true);
  }
  find(t: Target) {
    return this.nodes.get(t.id) ?? [...this.nodes.values()].find(n => n.id === t.id && (!t.req || n.req === t.req));
  }
  filter(filter: Filter) {
    this.remember();
    const results = new Set(this.view.filtered(filter));
    const routes = this.world.routes.filter(r => results.has(r.row));
    const y = routes.map(r => r.center.y).sort((a, b) => Math.abs(a) - Math.abs(b))[0] ?? 0;
    this.move({ ...this.zero, filter, y }, 320, () => this.focus());
  }
  trace(trace: Trace | null) {
    this.remember();
    const matches = this.visible.filter(({ row }) => !trace || (trace.kind === 'person'
      ? row.peopleIds.includes(trace.id) : row.system?.id === trace.id));
    const owns = (route: World['routes'][number]) => !!trace && trace.kind === 'person'
      && route.row.activePhases.some(p => p.tasks.some(t => t.ownerIds.includes(trace.id))) ? 1 : 0;
    const at = matches.sort((a, b) => owns(b) - owns(a) || length(a.center, this.c) - length(b.center, this.c))[0];
    const stop = at?.stops.find(o => o.id === at.row.current?.id);
    const goal = trace && at ? { ...this.zero, x: stop?.x ?? at.center.x, y: at.center.y,
      key: at.title.key, filter: this.c.filter } : this.c;
    this.move({ ...goal, trace }, 385, () => this.focus(), undefined, true);
  }
  private routeScale(route: { left: number; right: number }) {
    const width = this.detailSize.width;
    const margin = Math.min(96, width * .14);
    return clamp((width - 2 * margin) / Math.max(unit, route.right - route.left), minZoom, 3.6);
  }
  private overviewFrame(): Lens | undefined {
    const rows = this.visible;
    if (!rows.length) return;
    const l = Math.min(...rows.map(r => r.left)) - 60, r = Math.max(...rows.map(r => r.right)) + 60;
    const t = Math.min(...rows.map(r => r.center.y)) - 140, b = Math.max(...rows.map(r => r.center.y)) + 140;
    const z = clamp(Math.min(this.d.width / (r - l), (this.d.height - 32) / (b - t)), minZoom, 1.3);
    // Tight rows need space for the requirement name before the time track.
    const inset = this.aligned && !this.gutter && z * rowPitch < 78 ? Math.min(255, this.d.width * .23) : 0;
    const time = savedTime((this.d.width - 88 - inset) / ((r - l) * z), z);
    return { x: (l + r) / 2 - inset / (2 * time * z), y: (t + b) / 2, time, z };
  }
  fit() {
    const frame = this.overviewFrame();
    if (!frame) return;
    this.remember();
    this.move({ ...this.c, ...frame, located: undefined, key: '', event: undefined, scroll: 0 }, 340);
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
    const frame = this.frame;
    const linked = axis === 'both';
    if (frame) {
      if (axis === 'density') return false;
      axis = 'time';
      point = { x: point.x < 0 ? this.middle.x : clamp(point.x, 0, this.d.width), y: this.middle.y };
      if (to) to = { x: to.x, y: this.middle.y };
    }
    const from = this.zooming && this.destination ? this.destination : this.c;
    // The fit limit applies only to the linked map. A user deliberately
    // widening the date ruler can still reach monthly summaries.
    const floor = linked && !frame && !from.trace && !from.key ? this.overviewFrame() : undefined;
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
  zoomStep(factor: number, axis: ZoomAxis) {
    if (this.local || this.whole) {
      if (factor < 1 && this.atFrame) this.returnToMap();
      else this.zoom(this.middle, factor);
    } else this.zoom(this.middle, factor, axis);
  }
  previewStage(progress: number) {
    cancelAnimationFrame(this.recoil);
    if (this.reduced) { this.preview = progress; this.notify(); return; }
    if (progress || !this.preview) {
      this.preview = progress;
      this.notify();
      return;
    }
    const start = performance.now(), initial = this.preview;
    const release = (now: number) => {
      const t = clamp((now - start) / recoilMs, 0, 1);
      this.preview = initial * (1 - ease(t));
      if (t < 1) this.recoil = requestAnimationFrame(release);
      this.notify();
    };
    this.recoil = requestAnimationFrame(release);
  }
}
