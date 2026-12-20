import { bindReading, validSlots, type LocatedTarget } from './scene.ts';
import { timelineLocation } from './signals.ts';
import { day, keyOf, type Filter, type Target, type View } from './data.ts';
import { anchored, buildWorld, restoredLayout, clamp, containsRegion, ownsDate, regionPad, mix, minZoom, maxZoom, projection, rowPitch, smooth, unit,
  type Lens, type Node as Landmark, type Point, type Size, type Trace, type World } from './geometry.ts';
import { personalWork } from './personal.ts';
import { phaseWindow, PhaseGesture, resolveFocus } from './progress.ts';

export type Camera = Lens & { key: string; event?: string; located?: LocatedTarget; scroll?: number; filter: Filter; trace: Trace | null };
export type Bookmark = { c: Camera; focus?: string; onReturn?: () => void };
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
  canvas: HTMLElement | null = null;
  private motion = 0;
  // Transient animation coordinates are never saved as a separate map level.
  private flight?: { key: string; y: number; reveal: number; slide: number; outside?: Camera };
  private recoil = 0;
  private gesture = new PhaseGesture();
  preview = 0;
  private reduced = false;
  private initial = true;
  private destination: Camera | null = null;
  private burst = -Infinity;
  private direction = 0;
  private wheelTime = -Infinity;
  private previousAxis = false;
  private lastHit = '';
  private lastPoint: Point | null = null;
  private lastSign = 0;
  private holdPin = false;
  view: View;
  notify: () => void;
  private zero: Camera;
  constructor(view: View, notify: () => void) {
    this.view = view;
    this.notify = notify;
    this.world = buildWorld(view);
    this.c = this.start();
    this.zero = this.c;
  }
  start(): Camera {
    const { width, height } = this.d;
    // Leave more room for upcoming milestones than for elapsed days. Keep
    // progress legible, irrespective of how many other routes are in scope.
    const compact = (this.root?.clientWidth || width) < 960;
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
    const time = phone ? clamp(width / ((width >= 464 ? 9 : 7) * unit * z), .5, 1.3)
      : compact
      ? Math.max(26.5 / (unit * z), width / (20.5 * unit * z), clamp(width / (span * unit * z), .5, 1.12))
      : clamp(width / (20.5 * unit * z), 1.06, 1.94);
    const x = day(this.view.today) * unit + width * (phone || (compact && past) ? 0 : .082) / (z * time);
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
      : compact && mine && height >= 510
      ? clamp(height / (2 * z) - 2.5 * rowPitch - 13, -270, -3)
      : !compact && mine ? clamp((height / 2 - 3) / z - 2.5 * rowPitch, -140, -4) : -4;
    // The overview is a return destination too. A short list may not have
    // the neighboring lanes assumed by the preferred opening offset.
    return this.safe({ x, y: (this.world.byId.get(primary?.row.r.id ?? '')?.center.y ?? 0) + originOffset,
      z, time, key: '', filter: 'active', trace: null });
  }
  resize(size: Size) {
    if (size.width < 1 || size.height < 1) return;
    const before = this.d, home = this.zero;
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
    if (this.stack.length) this.stack = this.stack.map(entry => ({ ...entry, c: refit(entry.c) }));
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
      return this.safe({ ...this.c, x, y, z: clamp(z, minZoom, maxZoom), time: clamp(time, .5, 3.5), key, filter, trace,
        located: !key && raw.located && this.view.places.has(keyOf(raw.located)) ? raw.located : undefined,
        ...(key && this.view.taskHistory.get(key)?.some(e => e.id === raw.event) ? { event: raw.event } : {}),
        ...(key && Number.isFinite(raw.scroll) ? { scroll: Math.max(0, raw.scroll) } : {}) });
    };
    let camera = saved(state?.c);
    if (!camera) return false;
    this.stop();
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
    const dx = this.preview && neighbor?.date && stage.date ? neighbor.x - stage.x : 0;
    const span = this.d.width / (this.c.z * this.c.time);
    return { ...this.c, x: this.c.x + clamp(dx, -span, span) * Math.abs(this.preview),
      y: route.center.y + (this.middle.y - this.dock.y) / this.c.z };
  }
  get gutter() { return Math.max(0, (this.root?.clientWidth ?? this.d.width) - this.d.width); }
  get row() { return this.view.byId.get(this.selected?.req ?? ''); }
  // A lane starts above its geometric half-pitch to fit the title above the rail.
  get inlineLift() { return this.handset ? 14 : 9; }
  get handset() { return (this.root?.clientWidth || this.d.width) <= 600; }
  get inlineRows() {
    const c = this.backdrop ?? this.c;
    return !c.key && !c.trace && (c.filter === 'active' || c.filter === 'all') &&
      (this.root?.clientWidth || this.d.width) < 960 && c.z >= .73 && c.z < (this.handset ? 1.43 : 1.26);
  }
  get aligned() {
    const c = this.backdrop ?? this.c;
    return !c.key && !c.trace && (c.filter === 'active' || c.filter === 'all') &&
      !!this.root && this.root.clientWidth >= 960 && this.d.width < this.root.clientWidth - 200;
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
      this.c = { ...this.c, key: '', event: undefined, scroll: 0, trace: null };
    }
  }
  stop() {
    cancelAnimationFrame(this.motion);
    cancelAnimationFrame(this.recoil);
    this.flight = undefined;
    this.preview = 0;
    this.motion = 0;
    this.destination = null;
  }
  private remember(onReturn?: () => void) {
    const c = this.c;
    if (!onReturn && this.stack.at(-1) && same(this.stack.at(-1)!.c, c)) return;
    this.stack = [...this.stack.slice(-47), { c, onReturn, focus: (document.activeElement as HTMLElement)?.dataset?.tick
      ?? (document.activeElement as HTMLElement)?.dataset?.record ?? (document.activeElement as HTMLElement)?.dataset?.place }];
  }
  private focus(key?: string, marker?: string) {
    requestAnimationFrame(() => {
      if (!this.root) return;
      const id = key && CSS.escape(key);
      const located = marker && this.root.querySelector<HTMLElement>('button[data-located="' + CSS.escape(marker) + '"]');
      const el = located || id && (this.root.querySelector<HTMLElement>('button[data-record="' + id + '"]')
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
  private laneRange?: { world: World; filter: Filter; lo: number; hi: number };
  private safe(c: Camera): Camera {
    const { l, r, t, b } = this.world.bounds;
    const padX = this.d.width * .34 / (c.z * c.time), padY = this.d.height * .34 / c.z;
    let y = clamp(c.y, t - padY, b + padY);
    if (!c.key && !c.trace && (c.filter === 'active' || c.filter === 'all')) {
      // Hidden historical lanes and deep task geometry can extend well
      // beyond the list. At a scroll limit keep a visible row in reach.
      if (this.laneRange?.world !== this.world || this.laneRange.filter !== c.filter) {
        let lo = Infinity, hi = -Infinity;
        for (const route of this.world.routes) {
          if (c.filter === 'active' && route.row.r.lifecycle !== 'active') continue;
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
    return { ...c, x: clamp(c.x, l - padX, r + padX), y };
  }
  private railY(c: Camera, id: string) {
    return c.key === id && !c.trace ? this.wholeRail : projection(c, this.d).y(this.world.byId.get(id)!.center.y);
  }
  get wholeRail() { return this.gutter ? 79 : this.handset ? 116 : 125; }
  private move(dest: Camera, ms: number, done?: () => void, anchor?: Point, fly = false) {
    const dock = this.dock;
    const leaving = this.local;
    this.stop();
    if (!anchor) this.lastPoint = null;
    this.initial = false;
    const c = this.c, goal = this.safe(dest);
    if (!goal.key || !this.view.taskHistory.get(goal.key)?.some(e => e.id === goal.event)) delete goal.event;
    const a = projection(c, this.d).point(goal);
    const span = length(a, this.middle) / Math.max(1, Math.min(this.d.width, this.d.height));
    const entering = resolveFocus(this.world, goal.key);
    const focus = entering ?? leaving;
    const sameRoute = entering && leaving && entering.route === leaving.route;
    const crossing = sameRoute && leaving.stage !== entering.stage;
    const direction = crossing ? Math.sign(entering.route.stops.indexOf(entering.stage)
      - leaving.route.stops.indexOf(leaving.stage)) : 0;
    const startY = focus && !leaving ? this.railY(c, focus.route.row.r.id) : dock.y;
    const endY = focus && !entering ? this.railY(goal, focus.route.row.r.id) : 48;
    const hump = fly && !sameRoute ? clamp(Math.log(Math.max(1, span * 1.3)), 0, 2.1) : 0;
    if (!ms || this.reduced) {
      this.c = goal;
      this.notify();
      done?.();
      return;
    }
    this.destination = goal;
    const start = performance.now();
    const step = (now: number) => {
      const t = clamp((now - start) / ms, 0, 1);
      const p = fly ? t * t * (3 - 2 * t) : ease(t);
      let lens: Lens;
      if (anchor) {
        lens = anchored(c, this.d, anchor, Math.pow(goal.z / c.z, p));
        lens = anchored(lens, this.d, anchor, Math.pow(goal.time / c.time, p), true);
      } else {
        lens = { x: mix(c.x, goal.x, p), y: mix(c.y, goal.y, p),
          z: clamp(c.z * Math.exp(Math.log(goal.z / c.z) * p - Math.sin(p * Math.PI) * hump), minZoom, maxZoom),
          time: c.time * Math.pow(goal.time / c.time, p) };
      }
      if (t >= 1) {
        this.flight = undefined;
        this.c = goal;
        this.destination = null;
        this.motion = 0;
        done?.();
      } else {
        if (focus && !anchor) {
          const moving = !!entering !== !!leaving || crossing || entering?.branch !== leaving?.branch;
          this.flight = { key: entering ? goal.key : c.key, y: mix(startY, endY, p),
            outside: !entering ? goal : !leaving ? c : undefined,
            reveal: !moving ? 1 : !entering ? 1 - p : leaving ? .28 + .72 * p : p,
            slide: direction * (1 - p) };
          // Keep the selected milestone on a smooth screen-space path when
          // its time window changes, including entry from a distant overview.
          if (moving && focus.stage.date) {
            const at = focus.stage.x;
            const sx = mix(projection(c, this.d).x(at), projection(goal, this.d).x(at), p);
            lens.x = at + (this.middle.x - sx) / (lens.z * lens.time);
          }
        }
        // anchored() receives a Camera at runtime. Copy only its continuous
        // coordinates so the old key cannot shadow the new hit for one frame.
        this.c = this.safe({ ...goal, x: lens.x, y: lens.y, z: lens.z, time: lens.time });
        this.motion = requestAnimationFrame(step);
      }
      this.notify();
    };
    this.motion = requestAnimationFrame(step);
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
      else this.focus(prev.c.event ?? prev.focus);
    }, undefined, true);
  }
  pan(dx: number, dy: number, ms = 0) {
    const c = this.c;
    if (this.local || this.whole) {
      if (dy) this.root?.querySelector('[data-work-scroll]')?.scrollBy({ top: dy });
      if (!dx) return;
      dy = 0;
    }
    this.move({ ...c, x: c.x + dx / (c.z * c.time), y: c.y + dy / c.z }, ms);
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
    const base = this.aligned && this.c.z >= .65 || this.inlineRows ? this.c : this.zero;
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
      this.move({ ...this.c, ...phaseWindow(this.view, this.d, focus, this.c.time), key: node.key,
        scroll: event ? undefined : 0, event, filter },
        340, () => this.focus(event ?? node.key), undefined, true);
      return;
    }
    const width = this.d.width, h = this.d.height;
    let z: number, point: Point;
    if (node.kind === 'requirement' && node.key === node.id) {
      const margin = Math.min(96, width * .14);
      const fit = (width - 2 * margin) / (Math.max(unit, route.right - route.left) * this.c.time);
      z = clamp(fit, minZoom, 3.6);
      point = route.center;
    } else {
      z = node.kind === 'task' ? clamp(Math.min(width / (183 * this.c.time), h / 152), 3.25, maxZoom)
        : clamp(Math.min(width / (310 * this.c.time), h / 227), 2.2, 4.5);
      point = node;
    }
    const next = { ...this.c, key: node.key, x: point.x, y: point.y, z, filter, scroll: 0, event: undefined,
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
  fit() {
    const rows = this.visible;
    if (!rows.length) return;
    this.remember();
    const l = Math.min(...rows.map(r => r.left)) - 60, r = Math.max(...rows.map(r => r.right)) + 60;
    const t = Math.min(...rows.map(r => r.center.y)) - 140, b = Math.max(...rows.map(r => r.center.y)) + 140;
    const z = clamp(Math.min(this.d.width / (r - l), (this.d.height - 32) / (b - t)), minZoom, 1.3);
    const time = clamp((this.d.width - 88) / ((r - l) * z), .5, 3.5);
    this.move({ ...this.c, located: undefined, x: (l + r) / 2, y: (t + b) / 2, time, key: '', event: undefined, scroll: 0, z }, 340);
  }
  private region(point: Point) {
    const pr = projection(this.c, this.d);
    if (this.aligned || this.inlineRows) {
      const mid = point.y + (this.inlineRows ? this.inlineLift : 0);
      const radius = rowPitch * .5 * this.c.z;
      return this.visible.find(r => {
        const dy = mid - pr.y(r.center.y);
        return dy >= -radius && dy < radius;
      });
    }
    return this.visible.find(r => containsRegion(r.outline.map(pr.point), point, regionPad(this.c.z)));
  }
  private near(point: Point) {
    // A pinch has no single event target. Resolve the visible label at its
    // initial midpoint before capture, including labels packed away from a pin.
    const rect = this.canvas?.getBoundingClientRect();
    const element = rect && document.elementFromPoint(rect.left + point.x, rect.top + point.y)
      ?.closest<HTMLElement>('[data-place]');
    const hit = element?.dataset.place;
    if (hit && this.canvas?.contains(element) && this.nodes.has(hit)) return hit;
    const local = this.local;
    if (local || this.whole) return local?.branch?.key ?? local?.stage.key ?? this.c.key;
    const pr = projection(this.c, this.d);
    let key = '', dist = Infinity;
    const test = (node: Landmark) => {
      const d = length(point, pr.point(node));
      if (d < dist) { key = node.key; dist = d; }
    };
    const home = this.region(point);
    if (home && (this.inlineRows || this.c.z <= 1.18)) {
      const pin = home.stops.filter(s => s.date && ownsDate(s) && length(point, pr.point(s)) < 15)
        .sort((a, b) => length(point, pr.point(a)) - length(point, pr.point(b)))[0];
      return pin?.key ?? home.title.key;
    }
    for (const route of home ? [home] : this.visible) {
      test(route.title);
      for (const stop of route.stops) {
        if (ownsDate(stop)) test(stop);
        if (this.c.z > 1.23) for (const task of stop.branches) test(task);
      }
    }
    return key;
  }
  zoom(point: Point, factor: number, axis = false, hit?: string, direct = false) {
    if (!axis) {
      if (factor < 1) {
        // Zoom out skips sibling visits. Esc still retraces each visit.
        const kind = this.nodes.get(this.c.key)?.kind;
        if (kind === 'phase' || kind === 'task') {
          while (this.stack.length) {
            const prior = this.nodes.get(this.stack[this.stack.length - 1].c.key)?.kind;
            if (prior !== 'task' && !(kind === 'phase' && prior === 'phase')) break;
            this.stack.pop();
          }
        }
        // A task reached directly from search, personal work or a dependency
        // still belongs to its own phase. Escape retraces visits instead.
        const local = this.local;
        if (local?.branch && this.stack.at(-1)?.c.key !== local.stage.key) {
          this.go(local.stage, false);
          return;
        }
        if (this.stack.length || this.c.key) this.back(false, false);
        else if (this.c.z >= this.origin.z) this.fit();
        return;
      }
      const target = this.nodes.get(hit || this.near(point));
      if (!target) return;
      if (target.kind === 'task' || target.kind === 'phase' || target.kind === 'requirement') {
        if (target.key === this.c.key && this.whole) {
          this.current(target.req);
        } else if (target.key === this.c.key) {
          const branches = this.world.byId.get(target.req)?.stops.find(s => s.id === target.id)?.branches;
          const pr = projection(this.c,this.d);
          const closest = this.local ? branches?.[0]
            : branches?.slice().sort((a,b) => length(pr.point(a),point) - length(pr.point(b),point))[0];
          if (closest) this.go(closest);
        } else this.go(target);
      }
      return;
    }
    const now = performance.now(), sign = Math.sign(factor - 1);
    const steady = this.lastPoint && length(this.lastPoint, point) < 6 && axis === this.previousAxis;
    const grouped = steady && now - this.wheelTime < 285;
    // A label may slide to avoid another one as the view grows. Keep the
    // geographic point behind the original hit, even if the DOM target changes.
    if (!direct && !grouped) this.remember();
    if (!direct && (!steady || (!grouped && hit))) {
      this.lastHit = hit || this.near(point);
      this.holdPin = !!hit;
    }
    const picked = this.nodes.get(this.lastHit);
    const pr = projection(this.c, this.d);
    // Requirement names live above their route. At reading distance their
    // vertical offset stays in screen pixels, so zooming a name on the lower
    // edge keeps both the name and the stage line within reach.
    const titleRoute = picked && this.world.byId.get(picked.key);
    const at = picked && pr.point(titleRoute ? { x: picked.x, y: titleRoute.center.y } : picked);
    const snap = !axis && !direct && this.holdPin && at && length(at, point) <= 180;
    // Only snap to visible map features. Directional shortcuts may refer to
    // a place several screens away.
    const anchor = snap ? at : point;
    // Accumulate only outstanding scale. When reversing, interrupt from the
    // displayed transform instead of completing a stale pan or fly-to.
    const start = this.destination && grouped && sign === this.lastSign ? this.destination : this.c;
    const scale = (axis ? start.time / this.c.time : start.z / this.c.z) * factor;
    const z = anchored(this.c, this.d, anchor, scale, axis);
    const key = axis ? this.c.key : this.lastHit;
    const target = { ...this.c, ...z, key };
    // The inverse may be a second, slower gesture. Restore identity as well
    // as coordinates, skipping only bookmarks along the retraced path.
    let index = this.stack.length - 1;
    while (index >= 0 && !same(this.stack[index].c, target)) index--;
    const restored = index < 0 ? null : this.stack.splice(index)[0];
    this.wheelTime = now;
    this.lastPoint = point;
    this.lastSign = sign;
    this.previousAxis = axis;
    this.move(restored?.c ?? target, direct ? 0 : 100, undefined, anchor);
  }

  bind(root: HTMLElement, board: HTMLElement) {
    this.root = root;
    this.canvas = board;
    const ctrl = new AbortController(), signal = ctrl.signal;
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    const prefs = () => { this.reduced = media.matches; if (this.reduced) this.preview = 0; };
    prefs();
    media.addEventListener('change', prefs, { signal });
    const local = (e: MouseEvent) => {
      const rect = board.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };
    const key = (el: Element) => el.closest<HTMLElement>('[data-place]')?.dataset.place;
    const eligible = (el: Element) => el.closest('[data-plane],[data-ruler]') && !el.closest('[data-native]');
    // Task history and its sources replace the stage under the user's
    // fingers. A second touch can still zoom out at that same position.
    const taskReading = (el: Element) => el.closest<HTMLElement>('[data-native]')?.dataset.native === 'task'
      && !el.closest('input,textarea,select,[contenteditable]');
    let previewTimer = 0;
    const clearGesture = () => {
      clearTimeout(previewTimer);
      this.gesture.clear();
      if (!this.preview) return;
      const start = performance.now(), initial = this.preview;
      cancelAnimationFrame(this.recoil);
      const release = (now: number) => {
        const t = clamp((now - start) / 150, 0, 1);
        this.preview = initial * (1 - ease(t));
        if (t < 1) this.recoil = requestAnimationFrame(release);
        this.notify();
      };
      this.recoil = requestAnimationFrame(release);
    };
    root.addEventListener('keyup', e => { if (e.key === 'Shift') clearGesture(); }, { signal });
    window.addEventListener('blur', clearGesture, { signal });
    root.addEventListener('wheel', e => {
      const el = e.target as Element;
      if (this.aligned && el.closest('.wn-aligned .wn-index-list') && !e.altKey && !e.ctrlKey) {
        e.preventDefault();
        this.pan(0, e.deltaY * ([1, 16, this.d.height][e.deltaMode] ?? 1));
        return;
      }
      const indexZoom = (e.altKey || e.ctrlKey) && el.closest<HTMLElement>('.wn-index:not(.compact) button[data-place]');
      // Shift-wheel inside a focused phase switches adjacent stages even when
      // the pointer rests over the reading surface (activity, links, notes),
      // but not over floating controls or temporary observation tools.
      const shiftLocal = e.shiftKey && !!this.local && !!el.closest('[data-plane]')
        && !el.closest('.wn-compare, .wn-zoom, .wn-minimap, input, textarea, [contenteditable]');
      const readingZoom = (e.altKey || e.ctrlKey) && taskReading(el);
      if (!eligible(el) && !indexZoom && !shiftLocal && !readingZoom) {
        // A reverse flight can replace the reading pane with the gap
        // between two index buttons under a stationary pointer. Those
        // intermediate ticks still belong to the ongoing modified gesture.
        if ((e.altKey || e.ctrlKey) && !e.shiftKey && el.closest('.wn-index:not(.compact) .wn-index-list')
          && Math.sign(e.deltaY) === this.direction && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
          const now = performance.now();
          if (this.destination || now - this.burst < 320) {
            e.preventDefault();
            this.burst = now;
          }
        }
        return;
      }
      const scroll = el.closest<HTMLElement>('[data-work-scroll]');
      if (!e.shiftKey && !e.altKey && !e.ctrlKey && scroll && scroll.scrollHeight > scroll.clientHeight
        && Math.abs(e.deltaY) > Math.abs(e.deltaX)) return;
      e.preventDefault();
      const ratio = [1, 16, this.d.height * .8][e.deltaMode] ?? 1;
      const dx = e.deltaX * ratio, dy = e.deltaY * ratio;
      if (e.shiftKey && this.local && !el.closest('[data-ruler]')) {
        const delta = Math.abs(dx) > Math.abs(dy) ? dx : dy;
        const { step, progress } = this.gesture.feed(delta, this.d.width, performance.now());
        cancelAnimationFrame(this.recoil);
        if (step) this.adjacent(step);
        else {
          this.preview = this.reduced ? 0 : progress;
          this.notify();
        }
        clearTimeout(previewTimer);
        previewTimer = window.setTimeout(clearGesture, 250);
        return;
      }
      clearGesture();
      if (e.shiftKey || Math.abs(dx) > Math.abs(dy)) {
        this.pan(e.shiftKey ? dy || dx : dx, e.shiftKey ? 0 : dy);
        return;
      }
      if (!el.closest('[data-ruler]')) {
        const time = performance.now();
        // A burst that already started a direct zoom-in/navigation must not
        // stack another gesture while its 340ms flight is still settling;
        // otherwise five fast wheel ticks could jump overview -> phase -> task.
        // Reversing direction is still allowed to interrupt the flight.
        const sign = Math.sign(dy);
        if (this.destination && sign === this.direction) {
          // Keep the burst alive while the flight settles so a continued
          // scroll after arrival is still the same gesture, not a new zoom.
          this.burst = time;
          this.direction = sign;
          return;
        }
        // Keep a burst together across jittery trackpad/USB tick delivery and
        // the end of a flight; a deliberate pause (>320ms) starts a new zoom.
        const repeated = time - this.burst < 320 && sign === this.direction;
        this.burst = time;
        this.direction = sign;
        if (repeated || !dy) return;
      }
      const tick = el.closest<HTMLElement>('[data-tick]');
      if (dy < 0 && tick?.dataset.tick && this.followEvent(tick.closest<HTMLElement>('[data-task-line]')?.dataset.taskLine ?? '', tick.dataset.tick)) return;
      this.zoom(local(e), Math.exp(clamp(-dy * (e.ctrlKey ? .006 : .0023), -2, 2)),
        !!el.closest('[data-ruler]'), key(el));
    }, { passive: false, signal });
    const points = new Map<number, Point>();
    const pair = () => {
      const [a, b] = [...points.values()];
      return { span: length(a, b), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
    };
    let pinchStart = 0, stepped = false, pairOnly = false, touch = false;
    let pressed = { x: 0, y: 0 };
    let moved = false, axis = false, suppress = false, vx = 0, vy = 0, at = 0;
    root.addEventListener('pointerdown', e => {
      suppress = false;
      const el = e.target as Element;
      const reading = e.pointerType === 'touch' && taskReading(el);
      if (e.button !== 0 || (!reading && !eligible(el)) || points.size >= 2) return;
      if (points.size && (!touch || e.pointerType !== 'touch')) return;
      pressed = local(e);
      points.set(e.pointerId, pressed);
      vx = vy = 0;
      if (points.size === 1) {
        touch = e.pointerType === 'touch';
        pairOnly = reading;
        stepped = moved = false;
        axis = !!el.closest('[data-ruler]');
        at = performance.now();
        // Observe the first finger without capturing it, stopping a flight,
        // saving a bookmark, or disturbing native scrolling and activation.
        if (reading) return;
      }
      clearGesture();
      this.stop();
      this.lastPoint = null;
      if (points.size === 2) {
        pairOnly = true;
        if (axis) this.remember();
        pinchStart = pair().span;
        stepped = false;
        this.lastHit = this.near(pair().mid);
        for (const id of points.keys()) root.setPointerCapture(id);
        moved = true;
      }
    }, { signal });
    root.addEventListener('pointermove', e => {
      if (!points.has(e.pointerId)) return;
      const p = local(e);
      if (points.size === 2) {
        const before = pair();
        points.set(e.pointerId, p);
        const after = pair();
        if (!axis) {
          if (!stepped && Math.abs(after.span - pinchStart) > 14) {
            stepped = true;
            this.zoom(after.mid, after.span / pinchStart, false, this.lastHit);
          }
          return;
        }
        if (before.span > 1 && after.span > 1) {
          this.zoom(before.mid, after.span / before.span, axis, this.lastHit, true);
          this.pan(before.mid.x - after.mid.x, axis ? 0 : before.mid.y - after.mid.y);
        }
        return;
      }
      // After a pair, lifting one finger must not turn the remainder into a drag.
      if (pairOnly) {
        points.set(e.pointerId, p);
        return;
      }
      if (!moved && length(pressed, p) < 4) return;
      if (!moved) {
        moved = true;
        this.remember();
        root.setPointerCapture(e.pointerId);
      }
      const dx = pressed.x - p.x, dy = axis ? 0 : pressed.y - p.y;
      const now = performance.now(), elapsed = clamp(now - at, 8, 90);
      vx = mix(vx, dx / elapsed, .55);
      vy = mix(vy, dy / elapsed, .55);
      at = now;
      points.set(e.pointerId, p);
      pressed = p;
      this.pan(dx, dy);
    }, { signal });
    const finish = (e: PointerEvent) => {
      // Touch implicitly captures the child under the finger. Moving capture
      // to the surface emits a bubbling loss on that child, not a release.
      if (e.type === 'lostpointercapture' && e.target !== root && root.hasPointerCapture(e.pointerId)) return;
      if (!points.delete(e.pointerId)) return;
      if (points.size) { pressed = [...points.values()][0]; return; }
      suppress = moved;
      if (moved && e.type === 'pointerup' && !this.reduced && performance.now() - at < 77 && Math.hypot(vx, vy) > .08) {
        const gain = Math.min(125, 340 / Math.hypot(vx, vy));
        this.pan(gain * vx, gain * vy, 320);
      }
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
      root.addEventListener(type, finish, { signal });
    root.addEventListener('click', e => {
      const el = e.target as Element;
      if (suppress && e.detail && (eligible(el) || taskReading(el))) {
        suppress = false;
        e.preventDefault();
        e.stopPropagation();
      }
    }, { capture: true, signal });
    board.addEventListener('click', e => {
      if (e.defaultPrevented || moved || e.target !== board || this.local) return;
      const region = this.region(local(e));
      if (region) this.go(region.title);
    }, { signal });
    board.addEventListener('dblclick', e => {
      if (e.target === board && (this.c.z > 1.28 || !this.region(local(e)))) this.zoom(local(e), e.shiftKey ? .5 : 2);
    }, { signal });
    return () => {
      ctrl.abort();
      clearTimeout(previewTimer);
      this.stop();
      this.root = null;
      this.canvas = null;
    };
  }
}
