import { clamp, projection, rowPitch, smooth, unit, type Route } from './geometry.ts';
import { groupAtScale, type FactSet, type MapFact } from './layerModel.ts';
import { phaseState } from './data.ts';
import { phaseSummary } from './phaseTime.ts';
import { completion, type Focus } from './progress.ts';
import { msg, term } from './locale.ts';
import { captionWidth } from './rail.ts';
import { icon, type UI } from './ui.ts';

// Even with annotations off, the surrounding stages still tell the
// developer what came before this work and which delivery follows.
export function stageContext(ui: UI, { stage, route, branch }: Focus) {
  const { h, nav, v } = ui;
  return h('nav', { className: 'wn-stage-context', 'aria-label': route.row.r.title, 'data-native': 'task' },
    route.stops.map((item, i) => {
      const { source, timing, id } = item;
      const active = item === stage;
      const time = phaseSummary(source, timing);
      return h('button', { key: id, type: 'button', 'data-context-stage': id,
        'aria-current': active ? 'step' : undefined, title: time.detail,
        onClick: () => active ? branch ? nav.returnToPhase() : ui.open(stage) : nav.go(item) },
        h('b', null, i + 1), h('span', null, source.title, h('small', null, term(phaseState[source.state]), ' · ', time.caption)),
        h('span', null, completion(v, source)), icon(h, 'chevron-right', 14));
    }));
}

export function layerButton(ui: UI, small = false) {
  const { layers, h } = ui;
  const active = layers.definitions.filter(d => layers.enabled?.includes(d.id));
  const mode = layers.enabled == null ? msg('自动') : !layers.enabled.length ? msg('仅阶段')
    : active.length === 1 && layers.enabled.length === 1 ? active[0].label : String(layers.enabled.length);
  return h('button', { type: 'button', className: 'wn-layer-switch', 'aria-expanded': layers.choosing,
    'data-map-layers': '', 'data-manual': layers.enabled != null,
    onClick: layers.choose, title: msg('图层') + ' · ' + mode, 'aria-label': msg('图层') },
    icon(h, 'layers', 16), !small && msg('图层'), !small && h('b', null, mode),
    !small && icon(h, 'chevron-down', 14));
}

export function layerMenu(ui: UI) {
  const { h, layers, nav } = ui;
  const req = (nav.local?.route ?? nav.whole)?.row.r.id;
  const { enabled, select } = layers;
  const picked = enabled ?? [];
  return h('div', { className: 'wn-menu wn-layer-menu' },
    h('button', { type: 'button', 'data-layer-option': 'auto', 'aria-pressed': enabled === null,
      onClick: () => select(null) }, icon(h, 'map'), msg('自动显示'), h('small', null, msg('靠近时展开，停留时预览。'))),
    h('p', null, msg('全图共用。需求、阶段和交付日始终保留。')),
    ...layers.definitions.map(layer => {
      const on = picked.includes(layer.id);
      return h('button', { key: layer.id, type: 'button', 'data-layer-option': layer.id, 'aria-pressed': on,
        onClick: () => select(on ? picked.filter(k => k !== layer.id) : [...picked, layer.id]) },
        icon(h, layer.icon), h('span', null, layer.label), h('b', null, layer.count),
        h('i', null, on && icon(h, 'complete', 15)));
    }),
    req && rowLayerButton(ui, req),
    h('div', { className: 'wn-layer-actions' },
      h('button', { type: 'button', 'data-layer-option': 'none', 'aria-pressed': enabled != null && !picked.length,
        onClick: () => select([]) }, msg('仅阶段')),
      h('button', { type: 'button', onClick: layers.choose }, msg('完成'))));
}

// A group can move to a different slot or change its leading fact. Only
// the same set of occurrences still identifies the original opener.
const groupLabel = (keys: string[]) => 'layer/' + JSON.stringify([...keys].sort());

// This is also the fallback for undated or suppressed labels. Resolve keys
// afresh on every view revision instead of retaining business content.
export function layerList({ h, v, layers }: UI, set: FactSet) {
  const facts = layers.pick(set);
  if (!facts.length) return h('p', { className: 'wn-info' }, msg('当前范围内没有可见记录。'));
  return h('div', { className: 'wn-layer-list', 'data-return-layer': set.req,
    'data-return-label': set.keys && groupLabel(set.keys) },
    h('h3', null, v.req.get(set.req)?.title, ' · ', facts.length),
    ...facts.map(fact => h('button', { type: 'button', key: fact.key, 'data-layer-item': fact.target.id,
      onClick: () => layers.visit(fact.target) }, icon(h, fact.target.kind),
      h('span', null, h('b', null, fact.title), h('small', null,
        fact.target.kind === 'task' && v.phases.get(fact.phases[0])?.title, fact.target.kind === 'task' && ' · ', fact.detail)),
      h('time', null, fact.stamp))));
}

export function rowLayerButton({ h, layers }: UI, req: string, compact = false) {
  const facts = layers.rows.get(req);
  if (layers.enabled == null || !facts?.length) return null;
  const only = layers.definitions.filter(d => layers.enabled?.includes(d.id));
  const label = only.length === 1 ? only[0].label : msg('相关内容');
  return h('button', { type: 'button', 'data-layer-row': req, className: 'wn-layer-count',
    'aria-label': label + ' · ' + facts.length, onClick: () => layers.inspect({ req }) },
    icon(h, 'layers', 14), !compact && h('span', null, label), h('b', null, facts.length));
}

// Every layer shares one row budget. A compact row falls back to its
// heading. At reading scale the same facts can separate along the ruler.
function groupsFor(ui: UI, req: string) {
  const items = ui.layers.rows.get(req);
  if (!items) return [];
  const { x, px } = projection(ui.nav.c, ui.nav.d);
  const room = clamp(176 - px / 2, 106, 158);
  return groupAtScale(items, n => x(n * unit), ui.nav.d.width, room);
}

export function factsForGroup(ui: UI, req: string, index: number): MapFact[] {
  return groupsFor(ui, req)[index]?.facts ?? [];
}

// Return candidates, not positioned DOM. The map's shared collision pass
// reserves real stage targets and short labels before taking any candidate.
export function layerLabels(ui: UI, route: Route, y: number) {
  const { h, nav, layers, dayCursor } = ui;
  const pitch = rowPitch * nav.c.z;
  const { x, px } = projection(nav.c, nav.d);
  const alpha = layers.enabled == null ? smooth(73, 91, px) * smooth(135, 162, pitch) : smooth(87, 109, pitch);
  if (alpha <= .05 || !layers.rows.has(route.row.r.id)) return [];
  const req = route.row.r.id;
  const offset = Math.min(pitch / 2 - 15, 38);
  return groupsFor(ui, req).flatMap(({ left, width, facts }, i) => {
    if (width < 43) return [];
    const first = facts[0];
    const many = facts.length > 1;
    const full = width >= 73;
    const label = first.title;
    const w = Math.min(width, Math.max(57, captionWidth(label) + (many ? 53 : 26)));
    const anchor = x(first.when! * unit);
    const start = clamp(anchor - w / 2, left, left + width - w);
    const hint = [route.row.r.title, first.title, first.detail, first.stamp,
      many && msg('图层共 ') + facts.length].filter(Boolean).join(' · ');
    const keys = facts.map(f => f.key);
    return [{ key: groupLabel(keys), node: route.title, w, h: 24,
      pt: { x: start + w / 2, y }, anchorX: anchor, offsets: [[0, offset]], alpha,
      priority: 63 + first.priority, className: 'wn-layer-chip', hint,
      props: { 'data-layer-req': req, 'data-layer-group': i, 'data-layer-size': facts.length, 'data-risk': first.priority >= 13,
        'data-under-day': dayCursor == null ? undefined : facts.some(f => Math.floor(f.when!) === dayCursor) },
      content: h('span', null, icon(h, first.priority >= 13 ? 'alert' : first.target.kind, 14), full && h('span', null, label),
        many && h('b', null, '+' + (facts.length - 1)),
        h('i', { 'aria-hidden': true })),
      onClick: () => many ? layers.inspect({ req, keys }) : layers.visit(first.target) }];
  });
}
