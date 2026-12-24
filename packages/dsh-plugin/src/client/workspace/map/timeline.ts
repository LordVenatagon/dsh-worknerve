import { mapAssignment, type compactAssignment } from './personalPanel.ts';
import { changeId, changeLabel, day, md, type Row, type View } from '../domain/data.ts';
import { clamp, mix, projection, rowPitch, smooth, unit, type Route } from '../domain/geometry.ts';
import { msg } from '../i18n/locale.ts';
import { phaseSummary } from '../domain/phaseTime.ts';
import { captionWidth } from '../domain/rail.ts';
import { verificationRisk } from '../domain/progress.ts';
import { finishLabel, urgent } from '../domain/signals.ts';
import { rowLayerButton } from '../layers/layerView.ts';
import { icon, type UI } from '../shell/ui.ts';

// Only a deliberate point or keyboard focus projects a stage across the
// shared calendar. Keep disjoint task coverage disjoint, even at a distance.
export function inspectTime(ui: UI) {
  const { nav, hot, h } = ui;
  if (!nav.aligned || ui.records || nav.moving) return null;
  const { x } = projection(nav.lens, nav.d);
  const slice = (from: number, to: number, shift = false) => {
    const left = Math.max(0, x(from * unit)), right = Math.min(nav.d.width, x(to * unit));
    return right > left && h('div', { key: from, 'aria-hidden': true, className: 'wn-time-slice',
      'data-time-slice': hot, 'data-shift': shift, style: { left, width: right - left } });
  };
  if (ui.dayCursor !== undefined) return slice(ui.dayCursor, ui.dayCursor + 1);
  if (!hot || nav.overviewHover) return null;
  const node = nav.nodes.get(hot);
  const route = node && nav.world.byId.get(node.req);
  if (!route || !nav.visible.includes(route)) return null;
  const phase = route.stops.find(s => s.key === hot);
  if (phase) return phase.timing.bands.map(b => slice(b.from, b.to));
  if (route.changes.at(-1)?.key === hot) {
    const change = route.row.r.changes.at(-1);
    if (!change) return null;
    const a = day(change.prior), b = day(change.next);
    return slice(Math.min(a, b), Math.max(a, b), true);
  }
  return null;
}

export type NameSlot = { left: number; width: number; above?: boolean;
  mine?: ReturnType<typeof compactAssignment>; riskInTitle?: boolean };

export function stageRisk(v: View, row: Row) {
  const check = verificationRisk(v, row.r.id, row.current);
  const otherStage = !check && row.blocked.length > 0 && !row.current?.tasks.some(t => t.state === 'blocked');
  const atRisk = check || (otherStage ? msg('其他阶段有受阻任务') : row.blocked.length ? msg('有受阻任务') : '');
  return { check, atRisk, otherStage };
}

// Reserve the same space while pointing and reading. Showing a shortcut
// must never shift its title or steal the hit area of the first stage.
export function timelineShortcut(ui: UI, req: string) {
  const marker = ui.marks.get(req);
  return marker && (marker.fixed || ui.layers.enabled == null && marker.label !== msg('需求说明')) ? marker : undefined;
}

// At low density titles approach a common reading edge. If a stage
// crosses that edge, lift the title clear of its track without swapping
// sides. Keep the same slot through hover, focus and detail changes.
export function nameSlot(width: number, title: string, extraWidth: number,
  targets: { x: number; w: number }[], dates: number[], pitch: number): NameSlot {
  const ideal = Math.min(214, Math.max(88, captionWidth(title, 14))) + extraWidth;
  const edge = Math.min(width, ...targets.map(b => b.x - b.w / 2), ...dates.map(x => x - 14));
  const approach = smooth(43, 78, pitch);
  const left = mix(10, clamp(edge, 26, Math.max(26, width - 675)), approach);
  return { left, width: ideal, above: edge < left + ideal + 6 };
}

export function timelineLayer(ui: UI, slots?: ReadonlyMap<string, NameSlot>, rowHeights?: ReadonlyMap<string, number>) {
  const { nav, h } = ui;
  const { y } = projection(nav.lens, nav.d);
  const defaultPitch = rowPitch * nav.lens.z;
  const focused = nav.nodes.get(ui.hot ?? '')?.req;
  const entries = nav.visible.filter(route => {
    const pitch = rowHeights?.get(route.row.r.id) ?? defaultPitch;
    const top = y(route.center.y);
    return nav.visible.length <= 48 || route.row.r.id === focused || top > -pitch * 2 && top < nav.d.height + pitch * 2;
  }).sort((a, b) => a.center.y - b.center.y);
  return h('nav', { className: 'wn-index wn-aligned wn-strip', 'aria-label': msg('需求与当前阶段') },
    h('div', { className: 'wn-index-list' }, entries.map(route =>
      timelineHeader(ui, route, y(route.center.y), rowHeights?.get(route.row.r.id) ?? defaultPitch, slots?.get(route.row.r.id)))));
}

// Keep each heading on a stable reading edge. Panning changes the
// shared calendar underneath, never the location of the user's task.
function timelineHeader(ui: UI, route: Route, y: number, pitch: number, slot?: NameSlot) {
  const { nav, h, v } = ui;
  const { row, stops, title } = route;
  const { r, current } = row;
  const { x } = projection(nav.lens, nav.d);
  const width = nav.d.width;
  const stage = row.activePhases.map(p => p.title).join('、') || (r.lifecycle === 'completed' ? msg('已完成') : msg('阶段未知'));
  const { atRisk, otherStage } = stageRisk(v, row);
  const pending = (nav.world.today.readings.byReq.get(r.id) ?? []).filter(a => ui.unread.has(a.key));
  const automatic = ui.layers.enabled == null;
  const marker = timelineShortcut(ui, r.id);
  const due = nav.caption(finishLabel(row));
  const deadline = row.delivery;
  const summary = [r.id, r.title, stage, atRisk, due].filter(Boolean).join(' · ');
  const rank = current ? (r.phases.indexOf(current) + 1) + '/' + r.phases.length : '';
  const open = () => ui.visit(title);
  const active = () => ui.current(r.id);
  const isHot = nav.nodes.get(ui.hot ?? '')?.req === r.id;
  const condensed = !!slot || pitch < 78;
  const inset = nav.stack.length && y < 98 ? 76 : 26;
  const left = slot?.left ?? inset;
  const selected = stops.find(s => s.key === ui.hot);
  const index = stops.find(s => s.id === current?.id);
  const legible = index?.timing.bands.some(b =>
    Math.min(width, x(b.to * unit)) - Math.max(0, x(b.from * unit)) >= captionWidth(stage, 14) - 3);
  const cursor = ui.dayCursor;
  const touched = cursor === undefined ? [] : stops.filter(s =>
    s.timing.bands.some(b => b.from < cursor + 1 && b.to > cursor));
  const read = selected ? selected.source.title + '   ' + phaseSummary(selected.source, selected.timing).caption
    : touched.map(s => s.source.title).join(' / ');
  const change = r.changes.at(-1);
  const moved = route.changes.at(-1);
  const known = automatic && change && moved && moved.id === changeId(r, r.changes.length - 1);
  const dateMoved = known ? md(change.prior) + ' → ' + md(change.next) : '';
  const changeTitle = known ? [v.time(change.occurredAt), msg('交付 ') + dateMoved,
    changeLabel(change.prior, change.next)].join(' · ') : '';
  const hover = (id: string) => () => ui.hover(id);
  const reset = () => ui.hover(null);
  const news = pending.length > 0 && h('button', { type: 'button', 'data-row-news': r.id,
    onClick: () => ui.summary({ kind: 'activity', req: r.id }) }, icon(h, 'activity', 14),
    pending.some(p => p.complete) && h('span', { 'data-attention': 'complete' }, msg('任务完成')), pending.length, msg(' 条新变化'));
  return h('div', { className: 'wn-entry wn-progress-entry', key: r.id,
    'data-reading': !!read && !condensed, 'data-inspect': !!selected && !condensed, 'data-on-day': cursor == null ? undefined : touched.length > 0,
    'data-hot': isHot, 'data-arrival': ui.live.has(r.id), 'data-pending': !!pending.length,
    'data-complete': pending.some(p => p.complete), 'data-condensed': condensed,
    'data-above': slot?.above,
    style: { top: y - pitch / 2, height: pitch, left, width: slot?.width, right: slot ? 'auto' : undefined,
      '--dense-label': clamp(Math.floor(pitch * .48), 10, 18) + 'px',
      '--label': Math.max(14, Math.min(38, pitch / 2 - 15)) + 'px' },
    onFocus: () => { if (y < 0 || y > nav.d.height) nav.pan(0, y - nav.d.height / 2); },
    onMouseEnter: hover(r.id), onMouseLeave: () => { if (!nav.overviewHover) reset(); } },
    h('div', { className: 'wn-entry-main', onMouseEnter: hover(r.id) },
      h('button', { type: 'button', 'data-requirement': r.id, 'data-label': r.id, 'data-place': r.id,
        'data-map-req': condensed ? r.id : undefined,
        'aria-label': msg('查看完整需求 · ') + summary, onClick: open },
        h('strong', null, r.title), !condensed && h('small', null, r.id)),
      condensed ? slot?.mine?.button : mapAssignment(ui, r.id),
      slot?.riskInTitle && h('button', { type: 'button', className: 'wn-stage-risk',
        'data-stage-risk': r.id, 'data-place': otherStage ? r.id : current?.id,
        'aria-label': [otherStage ? r.title : stage, atRisk].join(' · '),
        title: [otherStage ? r.title : stage, atRisk].join(' · '), onClick: otherStage ? open : active }, icon(h, 'alert', 14)),
      h('div', { className: 'wn-entry-stage' },
        h('button', { type: 'button', 'data-current': r.id, 'data-place': current?.id ?? r.id,
          'aria-label': [r.title, stage, atRisk].filter(Boolean).join(' · '), onClick: active },
          rank && h('b', null, msg('阶段'), ' ', rank), (!rank || !legible || condensed) && stage),
        !!atRisk && h('button', { type: 'button', className: 'wn-stage-risk',
          'aria-label': [otherStage ? r.title : stage, atRisk].join(' · '),
          onClick: otherStage ? open : active }, icon(h, 'alert', 14), atRisk)),
      !condensed && known && h('button', { type: 'button', 'data-change': r.id, 'data-arrival': ui.live.has(moved.id),
        'data-changed-at': change.occurredAt, 'aria-label': r.title + ' · ' + changeTitle,
        onMouseEnter: hover(moved.key), onMouseLeave: hover(r.id), onFocus: hover(moved.key), onBlur: reset,
        onClick: () => ui.open(moved) }, icon(h, 'change', 15), msg('交付 '), dateMoved),
      !condensed && (!known || urgent(deadline)) && h('button', { type: 'button', 'data-due': r.id, className: 'wn-deadline',
        'data-attention': urgent(deadline) ? deadline?.state : undefined, 'data-tone': deadline?.state,
        title: summary, onClick: () => ui.open(title) }, icon(h, 'flag', 14), due),
      !!read && !condensed && h('span', { className: 'wn-readout', 'data-read-stage': selected?.key }, read),
      rowLayerButton(ui, r.id, condensed || width < 1120),
      !condensed && news,
      marker && h('button', { type: 'button', className: 'wn-shortcut',
        'data-shortcut': marker.target.id, 'data-spot': marker.target.id, 'data-fixed': !!marker.fixed,
        'data-secondary': marker.target.kind === 'task' && !!atRisk && !marker.fixed,
        title: marker.reason, 'aria-label': marker.label + ' · ' + r.title, onClick: () => ui.read(marker) },
        icon(h, marker.fixed ? 'bookmark' : marker.target.kind === 'task' ? 'alert' : marker.target.kind, 15), !condensed && marker.label),
      !condensed && automatic && row.docs.length > 0 && h('button', { type: 'button', 'data-row-docs': r.id,
        'aria-label': r.title + ' · ' + row.docs.length + msg(' 份交付物'), title: msg('查看全部 ') + row.docs.length + msg(' 份交付物'),
        onClick: () => ui.summary({ kind: 'assets', req: r.id }) }, icon(h, 'layers', 15), row.docs.length)));
}
