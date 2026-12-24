import { clamp, projection, rowPitch, unit, type Route } from '../domain/geometry.ts';
import { groupAtScale, type FactSet, type MapFact } from './layerModel.ts';
import {
  ADAPTER_LAYER_PREFIX,
  layerPresets,
  presetById,
  type LayerPreset,
  type RowGeometrySlice
} from './layerSpec.ts';
import {
  buildLayerLabelCandidates,
  buildRowGeometrySlice,
  getCachedRowGroups,
  groupLabelKey
} from './layerRenderer.ts';
import { phaseState } from '../domain/data.ts';
import { phaseSummary } from '../domain/phaseTime.ts';
import { completion, type Focus } from '../domain/progress.ts';
import { msg, term } from '../i18n/locale.ts';
import { icon, type UI } from '../shell/ui.ts';

// Even with annotations off, the surrounding stages still tell the
// developer what came before this work and which delivery follows.
export function stageContext(ui: UI, { stage, route, branch }: Focus) {
  const { h, v } = ui;
  return h('nav', { className: 'wn-stage-context', 'aria-label': route.row.r.title, 'data-native': 'task' },
    route.stops.map((item, i) => {
      const { source, timing, id } = item;
      const active = item === stage;
      const time = phaseSummary(source, timing);
      return h('button', { key: id, type: 'button', 'data-context-stage': id,
        'aria-current': active ? 'step' : undefined, title: time.detail,
        onClick: () => active ? branch ? ui.returnToPhase() : ui.open(stage) : ui.visit(item) },
        h('b', null, i + 1), h('span', null, source.title, h('small', null, term(phaseState[source.state]), ' · ', time.caption)),
        h('span', null, completion(v, source)), icon(h, 'chevron-right', 14));
    }));
}

function layerLabel(id: string, label: string) {
  return id.startsWith(ADAPTER_LAYER_PREFIX) ? label : term(label);
}

export function layerButton(ui: UI, small = false) {
  const { layers, h } = ui;
  const active = layers.definitions.filter(d => layers.enabled?.includes(d.id));
  const preset = layers.activePreset !== 'custom' && layers.activePreset !== 'auto'
    ? presetById(layers.activePreset) : undefined;
  const mode = layers.enabled == null ? msg('自动') : !layers.enabled.length ? msg('仅阶段')
    : active.length === 1 && layers.enabled.length === 1 ? layerLabel(active[0].id, active[0].label)
    : preset ? term(preset.label) : String(layers.enabled.length);
  return h('button', { type: 'button', className: 'wn-layer-switch', 'aria-expanded': layers.choosing,
    'data-map-layers': '', 'data-manual': layers.enabled != null,
    onClick: layers.choose, title: msg('图层') + ' · ' + mode, 'aria-label': msg('图层') },
    icon(h, 'layers', 16), !small && msg('图层'), !small && h('b', null, mode),
    !small && icon(h, 'chevron-down', 14));
}

export function layerMenu(ui: UI) {
  const { h, layers, nav, v } = ui;
  const req = (nav.local?.route ?? nav.whole)?.row.r.id;
  const { enabled, select } = layers;
  const picked = enabled ?? [];
  const visiblePresets = layerPresets.filter(preset => !preset.requiresViewer || (!!v.viewer && !!ui.mine));
  const choosePreset = (preset: LayerPreset) => {
    if (layers.applyPreset) layers.applyPreset(preset.id);
    else select(preset.layers ? [...preset.layers] : null);
  };
  const coreLayers = layers.definitions.filter(d => !d.id.startsWith(ADAPTER_LAYER_PREFIX));
  const adapterLayers = layers.definitions.filter(d => d.id.startsWith(ADAPTER_LAYER_PREFIX));
  const renderToggle = (layer: UI['layers']['definitions'][number]) => {
    const on = picked.includes(layer.id);
    return h('button', { key: layer.id, type: 'button', 'data-layer-option': layer.id, 'aria-pressed': on,
      onClick: () => select(on ? picked.filter(k => k !== layer.id) : [...picked, layer.id]) },
      icon(h, layer.icon), h('span', null, layerLabel(layer.id, layer.label)), h('b', null, layer.count),
      h('i', null, on && icon(h, 'complete', 15)));
  };
  return h('div', { className: 'wn-menu wn-layer-menu' },
    h('div', { className: 'wn-layer-presets', role: 'group', 'aria-label': msg('图层预设') },
      ...visiblePresets.map(preset => h('button', {
        key: preset.id,
        type: 'button',
        'data-layer-preset': preset.id,
        'data-layer-option': preset.id === 'auto' ? 'auto' : preset.id === 'stages-only' ? 'none' : undefined,
        'aria-pressed': layers.activePreset === preset.id,
        title: term(preset.description),
        onClick: () => choosePreset(preset)
      }, icon(h, preset.icon, 14), h('span', null, term(preset.label))))),
    h('p', null, msg('全图共用。需求、阶段和交付日始终保留。')),
    coreLayers.length > 0 && h('div', { className: 'wn-layer-section' }, msg('核心图层')),
    ...coreLayers.map(renderToggle),
    adapterLayers.length > 0 && h('div', { className: 'wn-layer-section' }, msg('外部适配图层')),
    ...adapterLayers.map(renderToggle),
    req && rowLayerButton(ui, req),
    h('div', { className: 'wn-layer-actions' },
      h('button', { type: 'button', onClick: layers.choose }, msg('完成'))));
}

// This is also the fallback for undated or suppressed labels. Resolve keys
// afresh on every view revision instead of retaining business content.
export function layerList({ h, v, layers }: UI, set: FactSet) {
  const facts = layers.pick(set);
  if (!facts.length) return h('p', { className: 'wn-info' }, msg('当前范围内没有可见记录。'));
  return h('div', { className: 'wn-layer-list', 'data-return-layer': set.req,
    'data-return-label': set.keys && groupLabelKey(set.keys) },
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
  const label = only.length === 1 ? layerLabel(only[0].id, only[0].label) : msg('相关内容');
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
  const cached = getCachedRowGroups(req);
  if (cached) return [...(cached[index]?.facts ?? [])];
  return groupsFor(ui, req)[index]?.facts ?? [];
}

// Return candidates, not positioned DOM. The map's shared collision pass
// reserves real stage targets and short labels before taking any candidate.
export function layerLabels(ui: UI, route: Route, y: number, slice?: RowGeometrySlice) {
  const rowSlice = slice ?? buildRowGeometrySlice(route, y, rowPitch * ui.nav.c.z);
  return buildLayerLabelCandidates(ui, rowSlice).candidates;
}
