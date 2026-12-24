import type { CameraDriver } from '../camera/camera.ts';
import { phaseState } from '../domain/data.ts';
import { clamp } from '../domain/geometry.ts';
import { factsForGroup } from './layerView.ts';
import { getCachedRowGroups } from './layerRenderer.ts';
import { msg, term } from '../i18n/locale.ts';
import { phaseLabels, phaseSummary } from '../domain/phaseTime.ts';
import { finishLabel } from '../domain/signals.ts';
import { icon, type UI } from '../shell/ui.ts';

const subjects = '[data-stage-span],[data-short-span],[data-current],[data-requirement],[data-change],[data-layer-row],[data-layer-group]';
let sequence = 0;
type Candidate = {
  anchor: HTMLElement;
  camera: CameraDriver['c']; world: CameraDriver['world']; size: CameraDriver['d'];
};
export type LayerTip = Candidate & { id: string; x: number; top: number; bottom: number };

const currentView = (nav: CameraDriver, tip: Candidate) => !nav.moving && tip.anchor.isConnected
  && tip.camera === nav.c && tip.world === nav.world && tip.size === nav.d;

// Listen for real movement, not pointerover. Scrolling or closing a menu
// can put a new button under a stationary mouse without any intent to read.
export function bindLayerIntent(board: HTMLElement, nav: CameraDriver, show: (tip: LayerTip | null) => void) {
  const doc = board.ownerDocument;
  const tree = board.getRootNode() as Document | ShadowRoot;
  const ctrl = new AbortController();
  const options = { signal: ctrl.signal, capture: true, passive: true };
  const id = 'wn-layer-preview-' + ++sequence;
  const root = board.closest<HTMLElement>('[data-mp-app]');
  let timer = 0, visible = false, keyboard = true;
  let pending: (Candidate & { x: number; y: number }) | undefined;
  const hide = () => {
    if (!pending) return;
    clearTimeout(timer);
    pending = undefined;
    if (visible) show(null);
    visible = false;
  };
  function point(event: PointerEvent | FocusEvent) {
    const pointer = 'pointerType' in event ? event : null;
    if (root?.dataset.timeline !== 'stages' || nav.moving ||
      (pointer ? pointer.pointerType !== 'mouse' || pointer.buttons : !keyboard)) return hide();
    const anchor = (event.target as Element).closest<HTMLElement>(subjects);
    if (!anchor) return hide();
    const x = pointer?.clientX ?? 0, y = pointer?.clientY ?? 0;
    if (pointer && pending?.anchor === anchor && currentView(nav, pending) &&
      (visible || Math.hypot(x - pending.x, y - pending.y) <= 5)) return;
    hide();
    const size = nav.d;
    const candidate = { anchor, camera: nav.c, world: nav.world, size };
    pending = { ...candidate, x, y };
    timer = window.setTimeout(() => {
      if (!currentView(nav, candidate) || doc.hidden || root.dataset.timeline !== 'stages' ||
        root.querySelector('[data-pane],[role=menu]') ||
        (pointer ? !anchor.contains(tree.elementFromPoint(x, y)) : tree.activeElement !== anchor)) return hide();
      const plane = board.getBoundingClientRect(), box = anchor.getBoundingClientRect();
      if (!box.width || !box.height || box.bottom <= plane.top || box.top >= plane.bottom ||
        box.left >= plane.right || box.right <= plane.left) return hide();
      visible = true;
      show({ ...candidate, id,
        x: ((pointer ? x : (box.left + box.right) / 2) - plane.left) * size.width / plane.width,
        top: (box.top - plane.top) * size.height / plane.height,
        bottom: (box.bottom - plane.top) * size.height / plane.height });
    }, pointer ? 260 : 0);
  }
  // A menu or detail restores focus after Escape. Only Tab requests
  // another keyboard preview. Click and gesture handlers remain untouched.
  doc.addEventListener('keydown', e => { keyboard = e.key === 'Tab'; hide(); }, options);
  doc.addEventListener('pointerdown', () => { keyboard = false; hide(); }, options);
  for (const type of ['wheel', 'click', 'pointercancel', 'visibilitychange']) doc.addEventListener(type, hide, options);
  window.addEventListener('blur', hide, options);
  board.addEventListener('pointermove', point, options);
  board.addEventListener('focusin', point, options);
  board.addEventListener('focusout', hide, options);
  board.addEventListener('pointerleave', hide, { signal: ctrl.signal });
  return () => { ctrl.abort(); clearTimeout(timer); };
}

export function layerPreview(ui: UI, tip: LayerTip | null): unknown {
  const { nav, layers, h } = ui;
  if (!tip || !currentView(nav, tip) || ui.records || layers.choosing || nav.local || nav.whole) return null;
  const data = tip.anchor.dataset;
  const phase = data.stageSpan ?? data.shortSpan;
  const req = phase ? nav.nodes.get(phase)?.req :
    data.requirement ?? data.current ?? data.change ?? data.layerRow ?? data.layerReq;
  const route = req && nav.world.byId.get(req);
  if (!route || !nav.visible.includes(route)) return null;
  const { r, current } = route.row;
  const stage = route.stops.find(s => s.id === (data.current ? current?.id : phase));
  const bundle = data.layerGroup != null || data.layerRow != null;
  if (phase && !stage) return null;
  let target = r.id, title = r.title, summary = '';
  let facts = layers.rows.get(r.id) ?? [];
  if (stage) {
    target = stage.id;
    title = stage.source.title + ' · ' + term(phaseState[stage.source.state]);
    const { plan, actual } = phaseLabels(stage.timing);
    summary = [plan, actual].filter(Boolean).join(' · ') || phaseSummary(stage.source, stage.timing).caption;
    facts = facts.filter(f => f.phases.includes(stage.id));
  } else if (data.change) {
    const change = data.located ?? data.place ?? route.changes.at(-1)?.id;
    const fact = facts.find(f => f.target.kind === 'change' && f.target.id === change);
    if (!fact) return null;
    target = fact.target.id;
    summary = [fact.stamp, fact.title, fact.detail].join(' · ');
    facts = [];
  } else if (bundle) {
    if (data.layerGroup != null) {
      const idx = Number(data.layerGroup);
      const cached = getCachedRowGroups(r.id);
      facts = cached ? [...(cached[idx]?.facts ?? [])] : factsForGroup(ui, r.id, idx);
    }
    if (!facts.length) return null;
    if (data.layerGroup != null) target = facts[0].target.id;
  } else {
    summary = [current?.title, nav.caption(finishLabel(route.row))].filter(Boolean).join(' · ');
  }
  const width = Math.min(334, nav.d.width - 16);
  const left = clamp(tip.x - width / 2, 8, nav.d.width - width - 8);
  const belowRoom = nav.d.height - tip.bottom - 16;
  const above = belowRoom < 116 && tip.top > nav.d.height - tip.bottom;
  const maxHeight = (above ? tip.top : nav.d.height - tip.bottom) - 16;
  if (maxHeight < 58 || width < 120) return null;
  const style = { width, left, maxHeight, [above ? 'bottom' : 'top']: (above ? nav.d.height - tip.top : tip.bottom) + 8 };
  return h('div', { role: 'tooltip', 'data-layer-preview': target, id: tip.id, style,
    ref: (el: HTMLElement | null) => {
      const ids = (tip.anchor.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(id => id && id !== tip.id);
      if (el) ids.push(tip.id);
      if (ids.length) tip.anchor.setAttribute('aria-describedby', ids.join(' '));
      else tip.anchor.removeAttribute('aria-describedby');
    } },
    h('div', null, h('strong', null, title), h('small', null, r.id), bundle && facts.length > 2 && h('b', null, '+' + (facts.length - 2))),
    summary && h('p', { style: { WebkitLineClamp: maxHeight >= 150 ? 3 : 2 } }, summary),
    ...facts.slice(0, 2).map(f => {
      const risk = f.priority >= 13;
      return h('div', { key: f.key, 'data-preview-fact': f.target.id, 'data-risk': risk },
        icon(h, risk ? 'alert' : f.target.kind, 14), h('span', null, f.title, bundle && h('time', null, f.stamp)),
        h('small', null, f.detail));
    }));
}

export const layerIntentStyles = `
.wn[data-timeline=stages] [data-layer-preview] {
  position: absolute; z-index: 11; pointer-events: none; overflow: hidden; padding: 10px 13px;
  font-size: 13px; line-height: 1.45; color: var(--text); background: var(--paper);
  border-radius: 11px; border: 1px solid var(--line); box-shadow: var(--shadow);
  & div { display: flex; align-items: center; gap: 7px }
  & :is(strong, span, small) { white-space: nowrap; text-overflow: ellipsis; overflow: hidden }
  & strong { margin-right: auto; font-size: 13.5px; font-weight: 650 }
  & b { font-size: 12px; color: var(--accent) }
  & p { color: var(--body); font-size: 12px; margin-top: 4px; overflow: hidden;
    display: -webkit-box; -webkit-box-orient: vertical }
  & [data-preview-fact] { margin-top: 6px; color: var(--body); font-size: 12.5px }
  & [data-preview-fact] span { flex-shrink: 0; max-width: 54% }
  & time { display: block; color: var(--muted); font-size: 11.5px; overflow: hidden; text-overflow: ellipsis }
  & [data-preview-fact] small { margin-left: auto; font-size: 11.5px }
  & [data-risk=true] svg { color: var(--warning) }
  & [data-risk=true] small { color: var(--warning); background: var(--warn-bg);
    padding: 1px 6px; border-radius: 5px; font-weight: 600 }
}
`;
