import { recoilMs } from './stageSwipe.ts';
import { scaleAt } from './viewport.ts';
import type { ZoomPath } from './zoomPath.ts';
import type { Filter, View } from '../domain/data.ts';
import { clamp, mix, projection, unit, type Lens, type Point, type Size, type World } from '../domain/geometry.ts';
import type { WorkScope } from '../domain/personal.ts';
import { resolveFocus, type Focus } from '../domain/progress.ts';
import { ease, sameCamera, type Bookmark, type Camera, type CameraHost, type FlightState, type Operation, type Outcome,
  type PendingNav, type StagedNav } from './cameraTypes.ts';

function cubicBezier(x1: number, y1: number, x2: number, y2: number) {
  const sampleX = (u: number) => (((3 * x1 - 3 * x2 + 1) * u + (3 * x2 - 6 * x1)) * u + 3 * x1) * u;
  const sampleY = (u: number) => (((3 * y1 - 3 * y2 + 1) * u + (3 * y2 - 6 * y1)) * u + 3 * y1) * u;
  return (t: number) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    let lo = 0, hi = 1, u = t;
    for (let i = 0; i < 12; i++) {
      u = (lo + hi) * .5;
      if (sampleX(u) < t) lo = u;
      else hi = u;
    }
    return sampleY(u);
  };
}

/** Smooth deceleration curve matching CSS `cubic-bezier(0.22, 1, 0.36, 1)`. */
export const easeSmooth = cubicBezier(0.22, 1, 0.36, 1);

/** What the motion engine reads from and writes to its camera. The facade
 * supplies live accessors, so a later reassignment is always observed. */
export interface MotionContext {
  c: Camera;
  stack: Bookmark[];
  readonly host: CameraHost | undefined;
  readonly d: Size;
  readonly view: View;
  readonly middle: Point;
  readonly local: Focus | undefined;
  readonly onRollback: (() => void) | undefined;
  notify(): void;
  emitFrame(): void;
  hasFrameListeners(): boolean;
  onReducedTransition?(): void;
  insetFor(c: Camera): number;
  safe(c: Camera): Camera;
  layout(filter: Filter, scope?: WorkScope): World;
  railY(c: Camera, id: string): number;
  /** The camera leaves its automatic opening frame. */
  depart(): void;
}

/** rAF flight/zoom/recoil loop and the navigation transaction: a staged
 * return bookmark, the pending flight, retargeting and interruption rollback. */
export class CameraMotion {
  private readonly ctx: MotionContext;
  private settle?: (result: Outcome) => void;
  private focusAtStart = 0;
  private focusRevision = 0;
  private motion = 0;
  private recoil = 0;
  private panSettleTimer = 0;
  private retargeting = false;
  safeInsetLeft = 0;
  flight?: FlightState;
  preview = 0;
  reduced = false;
  destination: Camera | null = null;
  zoomPath?: ZoomPath;
  motionKind: 'zoom' | 'pan' | 'navigate' = 'pan';
  pendingNav?: PendingNav;
  stagedNav?: StagedNav;
  constructor(ctx: MotionContext) { this.ctx = ctx; }

  get moving() { return !!this.motion; }
  get navigating() { return this.moving && this.motionKind === 'navigate'; }
  get observation() { return this.navigating && this.destination ? this.destination : this.ctx.c; }
  get dock() { return this.flight ?? { y: 48, reveal: 1, slide: 0 }; }
  get backdrop() { return this.flight?.outside; }
  get fade() { return this.backdrop ? 1 - clamp(this.dock.reveal / .78, 0, 1) : 0; }
  setReduced(value: boolean) {
    this.reduced = value;
    if (value) this.preview = 0;
  }
  retainFocus() { this.focusRevision++; }
  /** A later user action wins over a focus transfer still in flight. */
  claimFocus() { this.focusAtStart = ++this.focusRevision; }
  /** Forget any staged or pending navigation without touching the flight. */
  clearNav() {
    this.pendingNav = undefined;
    this.stagedNav = undefined;
  }

  /** Synchronize `safeInsetLeft` with the current settled camera (e.g. after resize or restore). */
  syncInset() {
    if (!this.motion) this.safeInsetLeft = this.ctx.insetFor(this.ctx.c);
  }

  /** Flush any deferred direct-pan React reconciliation immediately. */
  flushPanSettle() {
    if (this.panSettleTimer) {
      clearTimeout(this.panSettleTimer);
      this.panSettleTimer = 0;
      this.ctx.notify();
    }
  }

  stop(reason: Outcome = 'interrupted', notify = true) {
    const ctx = this.ctx;
    const wasMoving = !!this.motion || !!this.recoil;
    const pending = this.pendingNav;
    const goal = this.destination;
    if (this.panSettleTimer) {
      clearTimeout(this.panSettleTimer);
      this.panSettleTimer = 0;
    }
    this.pendingNav = undefined;
    this.stagedNav = undefined;
    ctx.host?.cancel(this.motion);
    ctx.host?.cancel(this.recoil);
    this.recoil = 0;
    this.flight = undefined;
    this.preview = 0;
    if (this.motion && this.motionKind === 'zoom') this.zoomPath = undefined;
    this.motion = 0;
    this.destination = null;
    if (reason === 'done' && goal) {
      ctx.c = goal;
    }
    this.safeInsetLeft = ctx.insetFor(ctx.c);
    const settle = this.settle;
    this.settle = undefined;
    settle?.(reason);
    let rolledBack = false;
    if (reason === 'interrupted' && !this.retargeting && pending) {
      const unmoved = sameCamera(ctx.c, pending.origin);
      const keyChanged = pending.origin.key !== pending.goalKey || ctx.c.key !== pending.origin.key || !!pending.departed;
      if (unmoved || keyChanged) {
        if (pending.pushed && ctx.stack.length === pending.stackLength + 1) {
          ctx.stack.pop();
          rolledBack = true;
        }
        if (keyChanged && !sameCamera(ctx.c, pending.origin)) {
          ctx.c = pending.origin;
          this.safeInsetLeft = ctx.insetFor(ctx.c);
          rolledBack = true;
        }
        if (rolledBack || unmoved) ctx.onRollback?.();
      }
    }
    if (notify && !this.retargeting && ((reason === 'interrupted' && (rolledBack || wasMoving)) || (reason === 'done' && wasMoving))) ctx.notify();
  }

  /** Stop the current flight in place while the caller retargets at once. */
  interruptInPlace() {
    this.stagedNav = undefined;
    this.retargeting = true;
    try {
      this.stop('interrupted', false);
    } finally {
      this.retargeting = false;
    }
  }

  remember(onReturn?: () => void, preserveInFlight = false) {
    const ctx = this.ctx;
    // Retargeting an active navigation keeps its original origin bookmark so
    // unarrived intermediate destinations never pollute the return stack.
    // Drilling deeper into the in-flight target preserves it as a return stop.
    if (this.navigating && this.pendingNav && !preserveInFlight) {
      let keepReturn = this.pendingNav.onReturn;
      if (this.pendingNav.pushed && ctx.stack.length === this.pendingNav.stackLength + 1) {
        const top = ctx.stack[this.pendingNav.stackLength];
        if (top && !top.onReturn && onReturn) {
          ctx.stack = [...ctx.stack.slice(0, -1), { ...top, onReturn }];
          keepReturn = onReturn;
        }
      }
      this.stagedNav = { origin: this.pendingNav.origin, stackLength: this.pendingNav.stackLength,
        pushed: this.pendingNav.pushed, onReturn: keepReturn,
        departed: !!(this.pendingNav.departed || this.pendingNav.origin.key !== this.pendingNav.goalKey || ctx.c.key !== this.pendingNav.origin.key) };
      return;
    }
    // A drag or ruler adjustment uses the point the user actually saw.
    const c = this.observation;
    if (!onReturn && ctx.stack.at(-1) && sameCamera(ctx.stack.at(-1)!.c, c)) {
      this.stagedNav = { origin: c, stackLength: ctx.stack.length, pushed: false, onReturn };
      return;
    }
    const { focus, opener } = ctx.host?.origin() ?? {};
    const history = ctx.stack.slice(-47);
    // Long sessions can exceed the bookmark budget. Preserve the launch
    // view while moving through stages, even after the first 48 stops.
    const first = ctx.stack[0];
    if (ctx.stack.length > 47 && c.key && !first.c.key && !first.c.trace
        && !history.some(entry => !entry.c.key && !entry.c.trace)) history[0] = first;
    ctx.stack = [...history, { c, onReturn, focus, opener }];
    this.stagedNav = { origin: c, stackLength: ctx.stack.length - 1, pushed: true, onReturn };
  }

  focus(key?: string, marker?: string, opener?: Bookmark['opener']) {
    const host = this.ctx.host, revision = this.focusAtStart;
    if (host && revision === this.focusRevision)
      host.focus(key, marker, opener, () => this.ctx.host === host && revision === this.focusRevision);
  }

  move(dest: Camera, ms: number, done?: () => void, anchor?: Point, fly = false): Operation {
    const ctx = this.ctx;
    const wasNavigating = this.navigating;
    const dock = this.dock;
    const leaving = ctx.local;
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
    ctx.depart();
    const c = ctx.c, goal = ctx.safe(dest);
    if (!goal.key || !ctx.view.taskHistory.get(goal.key)?.some(e => e.id === goal.event)) delete goal.event;
    if (fly && wasNavigating && staged?.pushed && !staged.onReturn && ctx.stack.length === staged.stackLength + 1
        && (sameCamera(goal, staged.origin) || (!!goal.key && goal.key === staged.origin.key
          && goal.event === staged.origin.event && goal.filter === staged.origin.filter
          && goal.workScope === staged.origin.workScope && goal.trace === staged.origin.trace))) {
      ctx.stack.pop();
      staged = { ...staged, pushed: false };
    }
    const entering = resolveFocus(ctx.layout(goal.filter, goal.workScope), goal.key);
    const focus = entering ?? leaving;
    const sameRoute = entering && leaving && entering.route === leaving.route;
    const crossing = sameRoute && leaving.stage !== entering.stage;
    const direction = crossing ? Math.sign(entering.route.stops.indexOf(entering.stage)
      - leaving.route.stops.indexOf(leaving.stage)) : 0;
    const startY = focus && !leaving ? ctx.railY(c, focus.route.row.r.id) : dock.y;
    const endY = focus && !entering ? ctx.railY(goal, focus.route.row.r.id) : 48;
    const startInset = this.safeInsetLeft;
    const endInset = ctx.insetFor(goal);
    const host = ctx.host;
    if (!host || !ms || this.reduced) {
      ctx.c = goal;
      this.safeInsetLeft = endInset;
      done?.();
      const pureDirectPan = !!host && !ms && !this.reduced && !fly && !anchor
        && this.motionKind === 'pan' && !goal.key && !c.key && !goal.trace && !c.trace
        && goal.filter === c.filter && goal.workScope === c.workScope && goal.event === c.event
        && Math.abs(goal.z - c.z) < 1e-8 && Math.abs(goal.time - c.time) < 1e-8
        && ctx.hasFrameListeners();
      if (pureDirectPan) {
        ctx.emitFrame();
        if (this.panSettleTimer) clearTimeout(this.panSettleTimer);
        this.panSettleTimer = setTimeout(() => {
          this.panSettleTimer = 0;
          ctx.notify();
        }, 90) as unknown as number;
      } else {
        ctx.notify();
      }
      if (this.reduced && host && ms > 0) ctx.onReducedTransition?.();
      return 'done';
    }
    this.destination = goal;
    this.pendingNav = fly && staged ? { ...staged, goalKey: goal.key } : undefined;
    const result = new Promise<Outcome>(resolve => { this.settle = resolve; });
    const end = anchor && scaleAt(c, ctx.d, anchor, goal.z, goal.time);
    const start = host.now();
    let lastNotified = c;
    const isScaleFlight = Math.abs(goal.z - c.z) > 1e-5 || Math.abs(goal.time - c.time) > 1e-5;
    const step = (now: number) => {
      // A late frame of a superseded flight must not touch the camera.
      if (this.destination !== goal) return;
      const d = ctx.d;
      const t = clamp((now - start) / ms, 0, 1);
      const p = fly ? t * t * (3 - 2 * t) : easeSmooth(t);
      let lens: Lens;
      if (anchor && end) {
        lens = scaleAt(c, d, anchor, c.z * Math.pow(goal.z / c.z, p), c.time * Math.pow(goal.time / c.time, p));
        lens.x += (goal.x - end.x) * p;
        lens.y += (goal.y - end.y) * p;
      } else {
        lens = { x: mix(c.x, goal.x, p), y: mix(c.y, goal.y, p),
          z: c.z * Math.pow(goal.z / c.z, p),
          time: c.time * Math.pow(goal.time / c.time, p) };
      }
      if (t >= 1) {
        this.flight = undefined;
        ctx.c = goal;
        this.safeInsetLeft = endInset;
        this.destination = null;
        this.motion = 0;
        this.pendingNav = undefined;
        const settle = this.settle;
        this.settle = undefined;
        settle?.('done');
        done?.();
        ctx.notify();
      } else {
        this.safeInsetLeft = mix(startInset, endInset, p);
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
            const sx = mix(projection(c, d).x(at), projection(goal, d).x(at), p);
            lens.x = at + (ctx.middle.x - sx) / (lens.z * lens.time);
          }
        }
        // Copy continuous coordinates only. A zoom never changes the target.
        const next = ctx.safe({ ...goal, x: lens.x, y: lens.y, z: lens.z, time: lens.time });
        ctx.c = next;
        this.motion = host.frame(step);
        if (ctx.hasFrameListeners()) {
          ctx.emitFrame();
          const semanticChanged = next.key !== lastNotified.key
            || next.filter !== lastNotified.filter
            || next.workScope !== lastNotified.workScope
            || next.trace !== lastNotified.trace
            || next.event !== lastNotified.event;
          // In detail/explore/lifecycle views (`local`/`whole`/entering/leaving) or whenever
          // zoom/time-axis scale changes move DOM ticks/tracks, keep DOM and <canvas> in
          // 100% 0px-drift frame lock every rAF tick instead of throttling chrome updates.
          // Reserve the decoupled emitFrame() fast path strictly for pure overview 2D pans.
          const inDetail = !!focus || !!entering || !!leaving || !!next.key || !!c.key || !!ctx.local;
          const scaleChanged = isScaleFlight
            || Math.abs(next.z - lastNotified.z) > 1e-4
            || Math.abs(next.time - lastNotified.time) > 1e-4;
          if (semanticChanged || inDetail || scaleChanged) {
            lastNotified = next;
            ctx.notify();
          }
        } else {
          ctx.notify();
        }
      }
    };
    this.motion = host.frame(step);
    return result;
  }

  previewStage(progress: number) {
    const ctx = this.ctx;
    const host = ctx.host;
    host?.cancel(this.recoil);
    if (!host || this.reduced) { this.preview = progress; ctx.notify(); return; }
    if (progress || !this.preview) {
      this.preview = progress;
      ctx.notify();
      return;
    }
    const start = host.now(), initial = this.preview;
    const release = (now: number) => {
      const t = clamp((now - start) / recoilMs, 0, 1);
      this.preview = initial * (1 - ease(t));
      if (t < 1) this.recoil = host.frame(release);
      ctx.notify();
    };
    this.recoil = host.frame(release);
  }
}
