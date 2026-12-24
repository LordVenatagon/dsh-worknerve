// Placement and markup of the one `[data-layer-preview]` tooltip. Styles live
// in `styles/floatStyles.ts`. Coordinates come from `tip` and are relative to
// the `[data-mp-app]` root that also hosts this element.
import { clamp } from '../../domain/geometry.ts';
import { icon, type UI } from '../../shell/ui.ts';
import { currentView, type LayerTip } from './intent.ts';
import { explorePreview, overviewPreview, tipPreview, type PreviewModel } from './models.ts';

const richWidth = 334, tipMaxWidth = 280, edge = 8;

// Rough text width so a shrink-to-fit chrome tip can still be centred on its
// anchor and kept inside the root without measuring the DOM.
function textWidth(text: string): number {
  let width = 0;
  for (const ch of text) width += ch.charCodeAt(0) > 0x2e7f ? 13.5 : 7.2;
  return Math.ceil(width) + 28;
}

function modelFor(ui: UI, tip: LayerTip): PreviewModel | null {
  if (tip.tipOnly) return tipPreview(tip.anchor);
  return ui.nav.local || ui.nav.whole ? explorePreview(ui, tip.anchor) : overviewPreview(ui, tip.anchor);
}

// `overlayOpen`: a detail or menu is open. Rich map cards stay hidden behind
// it, while compact `[data-tip]` hints of the open panel itself still show.
export function layerPreview(ui: UI, tip: LayerTip | null, overlayOpen = false): unknown {
  const { nav, layers, h } = ui;
  if (!tip || !currentView(nav, tip)) return null;
  if (!tip.tipOnly && (overlayOpen || layers.choosing)) return null;
  if (!tip.tipOnly && !(nav.local || nav.whole) && ui.records) return null;
  const model = modelFor(ui, tip);
  if (!model) return null;

  const rootW = tip.rootW ?? nav.d.width;
  const rootH = tip.rootH ?? nav.d.height;
  let style: Record<string, number | string>;
  if (model.tipOnly) {
    const maxWidth = Math.min(tipMaxWidth, rootW - edge * 2);
    const width = Math.min(maxWidth, textWidth(model.title));
    const left = clamp(tip.x - width / 2, edge, rootW - width - edge);
    const above = rootH - tip.bottom - 12 < 44 && tip.top > rootH - tip.bottom;
    if (maxWidth < 60) return null;
    style = { width: 'auto', maxWidth, left, [above ? 'bottom' : 'top']: above ? rootH - tip.top + 6 : tip.bottom + 6 };
  } else {
    const width = Math.min(richWidth, rootW - edge * 2);
    const left = clamp(tip.x - width / 2, edge, rootW - width - edge);
    const belowRoom = rootH - tip.bottom - 16;
    const above = belowRoom < 116 && tip.top > rootH - tip.bottom;
    const maxHeight = (above ? tip.top : rootH - tip.bottom) - 16;
    if (maxHeight < 58 || width < 120) return null;
    style = { width, left, maxHeight, [above ? 'bottom' : 'top']: (above ? rootH - tip.top : tip.bottom) + 8 };
  }
  const lines = style.maxHeight as number | undefined;

  return h('div', { role: 'tooltip', 'data-layer-preview': model.target, 'data-tip-only': model.tipOnly ? 'true' : undefined,
    id: tip.id, style,
    ref: (el: HTMLElement | null) => {
      const ids = (tip.anchor.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(id => id && id !== tip.id);
      if (el) ids.push(tip.id);
      if (ids.length) tip.anchor.setAttribute('aria-describedby', ids.join(' '));
      else tip.anchor.removeAttribute('aria-describedby');
    } },
    h('div', { className: 'wn-lp-head' },
      h('strong', null, model.title),
      model.badge && h('em', { className: 'wn-lp-badge', 'data-tone': model.badgeTone }, model.badge),
      model.meta && h('small', null, model.meta),
      model.extra && h('b', null, model.extra)),
    model.summary && h('p', { style: { WebkitLineClamp: lines !== undefined && lines >= 150 ? 3 : 2 } }, model.summary),
    ...model.facts.map(f => h('div', { key: f.key, 'data-preview-fact': f.id, 'data-risk': !!f.risk },
      icon(h, f.icon, 14), h('span', null, f.title, f.stamp && h('time', null, f.stamp)),
      h('small', null, f.detail))));
}
