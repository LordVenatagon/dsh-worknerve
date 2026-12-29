import type { CameraDriver } from './camera.ts';
import { titleInset } from './cameraLayout.ts';
import { overviewPanBounds } from './viewport.ts';
import { day } from '../domain/data.ts';
import { clamp, mix, unit, type Point } from '../domain/geometry.ts';
import { ZoomIntent } from './zoomPath.ts';
import { PhaseGesture } from '../domain/progress.ts';
import { coastMs, readyProgress, StageSwipe } from './stageSwipe.ts';

const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
const reading = (el: Element) => el.closest('[data-native="task"]') && !el.closest('input,textarea,select,[contenteditable]');
const map = (el: Element) => el.closest('[data-plane],[data-ruler]') && !el.closest('[data-native]');
const block = '.wn-compare,.wn-zoom,.wn-minimap,input,textarea,select,[contenteditable]';

// Normalize browser input here. Object selection belongs to the actual
// button/interval clicked, never to the closest node under a zoom gesture.
export function bindMapInput(nav: CameraDriver, root: HTMLElement, board: HTMLElement,
  actions?: { back: (all?: boolean, restorePanel?: boolean) => unknown; adjacent: (direction: -1 | 1) => unknown; stop: () => void }) {
  const ctrl = new AbortController(), signal = ctrl.signal;
  const local = (e: MouseEvent): Point => {
    const rect = board.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };
  const swipe = new StageSwipe(), shortcut = new PhaseGesture();
  const intent = new ZoomIntent();
  root.ownerDocument.addEventListener('pointerdown', () => nav.retainFocus(), { capture: true, signal });
  root.ownerDocument.addEventListener('keydown', event => {
    if (event.key === 'Tab' || event.key === 'Enter' || event.key === ' ') nav.retainFocus();
  }, { capture: true, signal });
  let timer = 0, settleTimer = 0, locked = false, ignoreTailUntil = 0;
  const clearOverviewSettle = () => {
    if (settleTimer) {
      clearTimeout(settleTimer);
      settleTimer = 0;
    }
  };
  const scheduleOverviewSettle = () => {
    clearOverviewSettle();
    settleTimer = window.setTimeout(() => {
      settleTimer = 0;
      nav.settleOverview();
    }, 120);
  };
  const isOverviewOverscrolled = () => {
    if (nav.local || nav.whole || nav.c.key || nav.c.trace) return false;
    const { l, r } = nav.world.bounds;
    const rail = titleInset(nav.c.z, nav.d, nav.aligned, nav.gutter);
    const { min, max } = overviewPanBounds(nav.c, nav.d.width, l, r, rail, day(nav.today) * unit);
    return nav.c.x < min - 1e-4 || nav.c.x > max + 1e-4;
  };
  const cancel = () => {
    clearTimeout(timer);
    clearOverviewSettle();
    swipe.clear();
    shortcut.clear();
    locked = false;
    if (nav.preview) nav.previewStage(0);
  };
  const commit = (step: number) => {
    const focus = nav.local;
    if (step && focus && focus.route.stops[focus.route.stops.indexOf(focus.stage) + step]) {
      const dir: -1 | 1 = step < 0 ? -1 : 1;
      if (actions) actions.adjacent(dir);
      else nav.adjacent(dir);
    } else if (nav.preview) nav.previewStage(0);
  };
  const release = (wheel = false) => {
    clearTimeout(timer);
    const step = swipe.finish(nav.c.key);
    if (wheel && (step || locked)) ignoreTailUntil = performance.now() + 350;
    commit(step);
    shortcut.clear();
    locked = false;
  };
  const horizontal = (delta: number, wheel: boolean) => {
    const excess = nav.pan(delta, 0);
    if (!nav.local) return;
    // A deliberate reversal cancels the pull even if the return motion
    // is fully consumed by the calendar and has no remaining excess.
    if (nav.preview * delta < 0) { cancel(); return; }
    if (Math.abs(excess) < .01) return;
    const amount = swipe.pull(nav.c.key, excess, nav.d.width, performance.now(), wheel);
    nav.previewStage(amount * readyProgress);
  };
  const settle = () => {
    clearTimeout(timer);
    timer = window.setTimeout(() => release(true), coastMs);
  };
  window.addEventListener('blur', () => { points.clear(); cancel(); intent.reset(); clearPinch(); }, { signal });
  root.addEventListener('keyup', e => {
    if (e.key === 'Shift') cancel();
    if (e.key === 'Control' || e.key === 'Meta') intent.reset();
  }, { signal });
  root.addEventListener('wheel', e => {
    const el = e.target as Element;
    if (el.closest(block)) return;
    const index = nav.aligned && el.closest('.wn-aligned .wn-index-list');
    const ruler = !!el.closest('[data-ruler]');
    const phase = nav.local && el.closest('[data-plane]');
    const linked = (e.ctrlKey || e.metaKey) && !e.altKey;
    const onBoard = linked && el.closest('.wn-content') && !el.closest('[data-pane],.wn-compare');
    if (!onBoard && !index && !map(el) && !reading(el) && !(phase && e.shiftKey)) return;
    const ratio = [1, 16, nav.d.height * .8][e.deltaMode] ?? 1;
    const dx = e.deltaX * ratio, dy = e.deltaY * ratio;
    const modified = e.ctrlKey || e.metaKey || e.altKey;
    const vertical = Math.abs(dy) >= Math.abs(dx);
    const scroll = el.closest<HTMLElement>('[data-work-scroll]');
    if (!e.shiftKey && !modified && vertical && (reading(el) || (scroll && scroll.scrollHeight > scroll.clientHeight))) return;
    e.preventDefault();
    if (!dx && !dy) return;
    if (modified || (ruler && vertical && !e.shiftKey)) {
      cancel();
      const point = local(e);
      if (index || point.x < 0) point.x = nav.middle.x;
      if (ruler) point.y = nav.middle.y;
      const delta = vertical ? dy : dx;
      if (linked) {
        const inDetail = !!(nav.local || nav.whole);
        const action = intent.wheel(delta, performance.now(), !inDetail);
        if (action === 'return') {
          if (actions) actions.back(false, false);
          else nav.back(false, false);
        }
        if (action !== 'zoom') return;
        if (nav.zoom(point, Math.exp(clamp(-delta * .004, -1, 1))) && inDetail) intent.settle();
      } else {
        intent.reset();
        nav.zoom(point, Math.exp(clamp(-delta * .0023, -1, 1)), e.altKey ? 'density' : 'time');
      }
      return;
    }
    if (phase && !ruler && (e.shiftKey || !vertical) && performance.now() < ignoreTailUntil) {
      ignoreTailUntil = performance.now() + coastMs;
      return;
    }
    if (e.shiftKey && phase && !ruler) {
      if (!locked) {
        const { step, progress } = shortcut.feed(vertical ? dy : dx, nav.d.width, performance.now());
        if (step) { locked = true; commit(step); }
        else nav.previewStage(progress);
      }
      settle();
      return;
    }
    if (!vertical && phase && !ruler) {
      horizontal(dx, true);
      settle();
      return;
    }
    cancel();
    const inDetail = !!(nav.local || nav.whole);
    const panX = e.shiftKey || ruler ? (vertical ? dy : dx) : (index ? 0 : dx);
    const panY = e.shiftKey || ruler || (inDetail && !vertical) ? 0 : dy;
    nav.pan(panX, panY);
    if (panX && !inDetail && !nav.c.key && !nav.c.trace) {
      scheduleOverviewSettle();
    }
  }, { passive: false, signal });

  const points = new Map<number, Point>();
  const pair = () => {
    const [a, b] = [...points.values()];
    return { span: distance(a, b), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  };
  // Touch adjustment can target a larger adjacent button and even change
  // click coordinates. Only pointerdown retains the physical contact point.
  let touchedBand: HTMLButtonElement | undefined;
  let touch = false, ruler = false, paired = false, nativeScroll = false;
  let moved = false, suppress = false, horizontalDrag = false;
  let pinchStart: ReturnType<typeof pair> | undefined;
  let collapse = false, settledDirection = 0;
  const clearPinch = () => {
    pinchStart = undefined;
    collapse = false;
    settledDirection = 0;
    delete root.dataset.mapReturn;
  };
  let pressed = { x: 0, y: 0 }, vx = 0, vy = 0, at = 0;
  root.addEventListener('pointerdown', e => {
    touchedBand = undefined;
    suppress = false;
    intent.reset();
    const el = e.target as Element;
    if (e.button !== 0 || el.closest(block) || (!map(el) && !reading(el)) || points.size >= 2) return;
    if (points.size && (!touch || e.pointerType !== 'touch')) return;
    cancel();
    pressed = local(e);
    points.set(e.pointerId, pressed);
    vx = vy = 0;
    if (points.size === 1) {
      touch = e.pointerType === 'touch';
      nativeScroll = !!reading(el);
      moved = paired = horizontalDrag = false;
      ruler = !!el.closest('[data-ruler]');
      at = performance.now();
      if (nativeScroll) return;
      if (touch && !ruler) {
        const tree = root.getRootNode() as Document | ShadowRoot;
        const hit = tree.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLButtonElement>('button[data-stage-span]');
        if (hit && board.contains(hit)) touchedBand = hit;
      }
    }
    // A click may immediately continue a pending navigation. Only dragging
    // or pinching chooses a new position. Touch still stops inertial pans.
    if (!nav.navigating || points.size > 1 || !el.closest('button')) {
      const animating = nav.moving || !!nav.preview;
      if (actions) actions.stop();
      else nav.stop();
      if (animating) nav.previewStage(0);
    }
    if (points.size === 2) {
      paired = moved = true;
      // A native text reader never exits on pinch. Over the actual map
      // a deliberate inward pinch can release to the previous view.
      clearPinch();
      if (!ruler && !nativeScroll && nav.atFrame) pinchStart = pair();
      for (const id of points.keys()) root.setPointerCapture(id);
    }
  }, { signal });
  root.addEventListener('pointermove', e => {
    if (!points.has(e.pointerId)) return;
    const p = local(e);
    if (points.size === 2) {
      const before = pinchStart ?? pair();
      points.set(e.pointerId, p);
      const after = pair();
      if (before.span > 1 && after.span > 1) {
        const factor = after.span / before.span;
        if (pinchStart) {
          // Until the direction is clear, compare to the original span.
          // An inward pull cancelled by opening back to 100% is a no-op.
          if (factor <= 1.04) {
            collapse = factor < .76;
            if (factor < .91) root.dataset.mapReturn = collapse ? 'ready' : 'pull';
            else delete root.dataset.mapReturn;
            return;
          }
          clearPinch();
        }
        const direction = Math.sign(factor - 1);
        if (settledDirection && (!direction || direction === settledDirection)) return;
        const settled = nav.zoom(before.mid, factor,
          ruler || nativeScroll ? 'time' : 'both', true, after.mid);
        settledDirection = settled ? direction : 0;
      }
      return;
    }
    if (paired || (!moved && distance(pressed, p) < 5)) return;
    if (!moved) {
      horizontalDrag = Math.abs(pressed.x - p.x) > Math.abs(pressed.y - p.y) * 1.3;
      if (nativeScroll && !horizontalDrag) { points.set(e.pointerId, p); return; }
      moved = true;
      root.setPointerCapture(e.pointerId);
    }
    const dx = pressed.x - p.x, dy = ruler ? 0 : pressed.y - p.y;
    const now = performance.now(), elapsed = clamp(now - at, 8, 90);
    vx = mix(vx, dx / elapsed, .55);
    vy = mix(vy, dy / elapsed, .55);
    at = now;
    points.set(e.pointerId, p);
    pressed = p;
    const inDetail = !!(nav.local || nav.whole);
    if (nav.local && !ruler && horizontalDrag) horizontal(dx, false);
    else if (inDetail && !ruler) nav.pan(horizontalDrag ? dx : 0, horizontalDrag ? 0 : dy);
    else nav.pan(dx, dy);
  }, { signal });
  const finish = (e: PointerEvent) => {
    if (e.type === 'lostpointercapture' && e.target !== root && root.hasPointerCapture(e.pointerId)) return;
    if (!points.delete(e.pointerId)) return;
    if (e.type !== 'pointerup') clearPinch();
    if (points.size) return;
    suppress = moved;
    if (moved || paired || e.type !== 'pointerup') touchedBand = undefined;
    if (e.type !== 'pointerup' || paired) {
      cancel();
      if (paired && collapse && nav.atFrame) {
        if (actions) actions.back(false, false);
        else nav.back(false, false);
      }
      clearPinch();
      if (!paired && moved) nav.settleOverview();
      return;
    }
    if (swipe.active) { release(); return; }
    const inDetail = !!(nav.local || nav.whole);
    if (moved && isOverviewOverscrolled()) {
      nav.settleOverview();
    } else if (moved && !nav.reduceMotion && performance.now() - at < 77) {
      if (inDetail && !ruler) {
        if (horizontalDrag && Math.abs(vx) > .08) {
          const gain = Math.min(125, 340 / Math.abs(vx));
          nav.pan(gain * vx, 0, 320);
        } else if (!horizontalDrag && Math.abs(vy) > .08) {
          const gain = Math.min(125, 340 / Math.abs(vy));
          root.querySelector<HTMLElement>('[data-work-scroll]')?.scrollBy({ top: gain * vy, behavior: 'smooth' });
        }
      } else if (Math.hypot(vx, vy) > .08) {
        const gain = Math.min(125, 340 / Math.hypot(vx, vy));
        nav.pan(gain * vx, ruler ? 0 : gain * vy, 320);
      }
    } else if (moved) {
      nav.settleOverview();
    }
  };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
    root.addEventListener(type, finish, { signal });
  root.addEventListener('click', e => {
    const el = e.target as Element;
    const band = touchedBand;
    touchedBand = undefined;
    if (suppress && e.detail && (map(el) || reading(el) || el === root)) {
      suppress = false;
      e.preventDefault();
      e.stopPropagation();
    } else if (band && e.detail && !band.contains(el) && board.contains(band) && board.contains(el)) {
      // Route a completed tap through the original button, including its
      // focus bookmark. Drags, cancelled taps and pinches never enter here.
      e.preventDefault();
      e.stopPropagation();
      band.focus({ preventScroll: true });
      band.click();
    }
  }, { capture: true, signal });
  return () => { ctrl.abort(); clearTimeout(timer); clearOverviewSettle(); clearPinch(); };
}
