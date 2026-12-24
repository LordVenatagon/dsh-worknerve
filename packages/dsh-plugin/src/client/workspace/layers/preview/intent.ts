// One hover / focus intent engine for the whole `[data-mp-app]` root: map
// objects (rich domain cards) and chrome controls (`[data-tip]`, compact
// single-line tips) share the same timing, hide rules and coordinate space.
import type { CameraDriver } from '../../camera/camera.ts';

export const mapSubjects = '[data-stage-span],[data-short-span],[data-current],[data-requirement],[data-change],[data-layer-row],[data-layer-group],'
  + '[data-duration],[data-map-task],[data-marker],[data-tick],[data-deadline],[data-planned],[data-plan-caption],[data-when],[data-record-group],'
  + '[data-stage-time],[data-next-task],[data-go],[data-life-task],[data-life-material],[data-life-update],[data-phase-field],[data-phase],.wn-life-caption';
export const tipSubject = '[data-tip]';
const subjects = mapSubjects + ',' + tipSubject;
const overlays = '[data-pane],[role=menu]';

const mapDelay = 220, tipDelay = 320;
let sequence = 0;

type Candidate = {
  anchor: HTMLElement;
  camera: CameraDriver['c']; world: CameraDriver['world']; size: CameraDriver['d'];
  tipOnly: boolean;
};
// Coordinates are CSS pixels relative to the `[data-mp-app]` root.
export type LayerTip = Candidate & {
  id: string; x: number; top: number; bottom: number; rootW: number; rootH: number;
};

// A chrome tip does not depend on the camera. A map card does: it must vanish
// as soon as the view it described has moved on.
export const currentView = (nav: CameraDriver, tip: Candidate) => tip.anchor.isConnected
  && (tip.tipOnly || (!nav.moving && tip.camera === nav.c && tip.world === nav.world && tip.size === nav.d));

// Listen for real movement, not pointerover. Scrolling or closing a menu
// can put a new button under a stationary mouse without any intent to read.
export function bindLayerIntent(rootEl: HTMLElement, nav: CameraDriver, show: (tip: LayerTip | null) => void) {
  const doc = rootEl.ownerDocument;
  const tree = rootEl.getRootNode() as Document | ShadowRoot;
  const ctrl = new AbortController();
  const options = { signal: ctrl.signal, capture: true, passive: true };
  const id = 'wn-layer-preview-' + ++sequence;
  let timer = 0, visible = false, keyboard = true;
  let pending: (Candidate & { x: number; y: number }) | undefined;
  const activeSurface = () => rootEl.dataset.timeline === 'stages' || !!nav.local || !!nav.whole;
  const hide = () => {
    if (!pending) return;
    clearTimeout(timer);
    pending = undefined;
    if (visible) show(null);
    visible = false;
  };
  function point(event: PointerEvent | FocusEvent) {
    const pointer = 'pointerType' in event ? event : null;
    if (pointer ? pointer.pointerType !== 'mouse' || pointer.buttons : !keyboard) return hide();
    const anchor = (event.target as Element | null)?.closest?.<HTMLElement>(subjects);
    // Elements without a subject (native `title`, plain text) hide at once.
    if (!anchor) return hide();
    const tipOnly = !anchor.matches(mapSubjects);
    if (!tipOnly && (!activeSurface() || nav.moving)) return hide();
    const x = pointer?.clientX ?? 0, y = pointer?.clientY ?? 0;
    if (pointer && pending?.anchor === anchor && currentView(nav, pending) &&
      (visible || Math.hypot(x - pending.x, y - pending.y) <= 5)) return;
    hide();
    const size = nav.d;
    const candidate: Candidate = { anchor, camera: nav.c, world: nav.world, size, tipOnly };
    pending = { ...candidate, x, y };
    timer = window.setTimeout(() => {
      // Open panes and menus own the surface: only their own tips may appear.
      if (!currentView(nav, candidate) || doc.hidden ||
        (!tipOnly && (!activeSurface() || rootEl.querySelector(overlays))) ||
        (pointer ? !anchor.contains(tree.elementFromPoint(x, y)) : tree.activeElement !== anchor)) return hide();
      const frame = rootEl.getBoundingClientRect(), box = anchor.getBoundingClientRect();
      if (!frame.width || !frame.height || !box.width || !box.height) return hide();
      if (tipOnly) {
        if (box.bottom <= frame.top || box.top >= frame.bottom || box.right <= frame.left || box.left >= frame.right) return hide();
      } else {
        const plane = rootEl.querySelector<HTMLElement>('[data-plane]')?.getBoundingClientRect() ?? frame;
        if (box.bottom <= plane.top || box.top >= plane.bottom ||
          box.right <= plane.left - nav.gutter || box.left >= plane.right) return hide();
      }
      const rootW = rootEl.clientWidth || frame.width, rootH = rootEl.clientHeight || frame.height;
      const sx = rootW / frame.width, sy = rootH / frame.height;
      visible = true;
      show({ ...candidate, id, rootW, rootH,
        x: ((pointer ? x : (box.left + box.right) / 2) - frame.left) * sx,
        top: (box.top - frame.top) * sy,
        bottom: (box.bottom - frame.top) * sy });
    }, pointer ? (tipOnly ? tipDelay : mapDelay) : 0);
  }
  // A menu or detail restores focus after Escape. Only Tab requests
  // another keyboard preview. Click and gesture handlers remain untouched.
  doc.addEventListener('keydown', e => { keyboard = e.key === 'Tab'; hide(); }, options);
  doc.addEventListener('pointerdown', () => { keyboard = false; hide(); }, options);
  for (const type of ['wheel', 'click', 'pointercancel', 'visibilitychange']) doc.addEventListener(type, hide, options);
  window.addEventListener('blur', hide, options);
  rootEl.addEventListener('pointermove', point, options);
  rootEl.addEventListener('focusin', point, options);
  rootEl.addEventListener('focusout', hide, options);
  rootEl.addEventListener('pointerleave', hide, { signal: ctrl.signal });
  return () => { ctrl.abort(); clearTimeout(timer); };
}
