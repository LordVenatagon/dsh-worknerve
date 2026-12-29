import { calendarMonth, language, msg, term, weekday } from '../i18n/locale.ts';
import type { RowBand } from '../domain/attentionField.ts';
import { stageMarks } from './stageMarks.ts';
import { layerLabels } from '../layers/layerView.ts';
import { buildRowGeometrySlice, clearRowGroupCache, shouldVirtualizeRow } from '../layers/layerRenderer.ts';
import { nameSlot, stageRisk, stageRiskDetails, stageRiskSummary, timelineShortcut, type NameSlot } from './timeline.ts';
import { assignmentsFor, compactAssignment, taskHint } from './personalPanel.ts';
import { calendarMark, minuteStep, timeLabel } from '../domain/calendarReference.ts';
import { changeLabel, day, iso, md, phaseState, rowHasGap, taskName, taskState } from '../domain/data.ts';
import { clamp, ownsDate, projection, rowPitch, calendarMarksFit, smooth, unit, type Node, type Point } from '../domain/geometry.ts';
import { changeCount, finishLabel, shortDocument, urgent, type Scope } from '../domain/signals.ts';
import { inlineRoute } from './inlineRoute.ts';
import { guide, traceInfo, ways } from '../domain/connections.ts';
import { packCaptions, captionWidth } from '../domain/rail.ts';
import { at, avatar, icon, type UI } from '../shell/ui.ts';

export function calendar({ h, v, nav, summary, records, locateDay }: UI, scope: Scope, cursor: (at?: number) => void) {
  const { x, inverse, px } = projection(nav.lens, nav.d);
  const w = nav.d.width;
  const start = Math.floor(inverse({ x: 0, y: 0 }).x / unit);
  const end = Math.ceil(inverse({ x: w, y: 0 }).x / unit);
  const ticks = [];
  const mid = iso(nav.lens.x / unit);
  const railInset = Math.ceil(nav.safeInsetLeft);
  const margin = railInset + (w >= 710 ? 116 : 0);
  const step = px < 3 ? 30 : px < 6 ? 14 : px < 11 ? 7 : px < 14 ? 4 : px < 25 ? 2 : 1;
  const u = x(day(nav.today) * unit);
  for (let i = start; i < end; i++) {
    const date = iso(i), current = date === nav.today;
    const dow = ((i + 4) % 7 + 7) % 7;
    const exception = calendarMark(v, date);
    const weekend = !exception && (dow === 0 || dow === 6);
    const tone = exception?.kind ?? (weekend ? 'weekend' : 'weekday');
    const off = exception ? (exception.kind === 'holiday' ? msg('休') : msg('班')) : '';
    const appointments = v.agenda.get(date)?.length ?? 0;
    const meta = date + ' ' + weekday(dow) + (exception ? ' · ' + exception.label : '')
      + (appointments ? ' · ' + appointments + msg(' 项订阅日程') : '');
    const pos = x((i + .5) * unit);
    const major = date.endsWith('-01') || dow === 1;
    const n = scope.deliveries.get(date)?.length ?? 0;
    if (tone !== 'weekday' && px >= 8) ticks.push(h('span', { key: 'shade/' + date, className: 'wn-day-shade',
      'aria-hidden': true, 'data-calendar-kind': tone, style: { left: pos - px/2, width: px } }));
    if (px <= 117 && px >= 26 && pos >= margin + 13 && pos < w - 13) {
      const wd = weekday(dow, px < 60);
      const milestones = scope.milestones.get(date) ?? 0;
      const events = scope.daily.get(date)?.length ?? 0;
      const detail = meta + ' · ' + n + msg(' 项计划交付 · ') + milestones + msg(' 个下一节点 · ') + events + msg(' 条动态');
      const narrowDay = language() === 'en' && px < 40;
      const caption = narrowDay && exception?.kind === 'workday' && px < 34 ? 'W'
        : off || (current ? msg(narrowDay ? '今' : '今天') : narrowDay ? wd.slice(0, 2) : wd);
      if (nav.handset && px >= 40) {
        // One finger-sized day target. The date panel also offers centering.
        const heading = current || date.endsWith('-01') ? md(date) : +date.slice(8);
        ticks.push(h('button', { key: 'day/' + date, type: 'button', className: 'wn-calendar-day',
          'data-day-summary': date, 'data-calendar-kind': tone, 'data-has-plans': n > 0,
          'data-activity-count': events, 'aria-current': current ? 'date' : undefined, 'aria-label': detail + msg(' · 查看当日记录'),
          style: { left: pos, width: Math.min(px, 104) }, onClick: () => summary({ kind: 'date', date }) },
          h('b', { 'data-date': date }, heading),
          h('span', null, caption)));
        continue;
      }
      ticks.push(h('button', { key: 'day/' + date, type: 'button', 'data-day-summary': date, 'data-calendar-kind': tone,
        'data-has-plans': n > 0, className: 'wn-day-value', style: { left: pos, width: Math.min(108, px - 1) },
        'data-activity-count': events, title: detail, 'aria-label': detail + msg(' · 查看当日记录'),
        onClick: () => summary({ kind: 'date', date }) }, caption));
    }
    if (px > 117) {
      const interval = minuteStep(px);
      const now = x(nav.clock.at * unit);
      for (let j = 0; j < 1440; j += interval) {
        const tx = x((i + j / 1440) * unit);
        const pad = interval < 60 ? 24 : 13;
        if (tx > margin + pad && tx < w - pad && Math.abs(tx - now) > pad + 28) ticks.push(h('span', { key: date + j,
          className: 'wn-hour', style: { left: tx } }, interval < 60 ? timeLabel(j) : timeLabel(j).slice(0, 2)));
      }
      if (current && now > margin + 24 && now < w - 24) ticks.push(h('time', { key: 'now', className: 'wn-hour wn-now',
        dateTime: date + 'T' + nav.clock.time, style: { left: now }, title: msg('本地时间 · ') + v.displayZone }, nav.clock.time));
    }
    const pad = current ? (px > 80 ? 44 : px < 39 ? 12 : 19) : px > 117 ? 48 : date.endsWith('-01') || step >= 4 ? 20 : 13;
    // Keep the date in view when a single day extends beyond both edges.
    const anchor = px > 117 ? (Math.max(margin, pos - px/2) + Math.min(w, pos + px/2)) / 2 : pos;
    if (anchor < margin + pad || anchor > w - pad || (!current && (i % step !== 0 || px <= 117 && Math.abs(pos - u) < (px > 80 ? 47 : px < 39 ? 12 : 20) + pad))) continue;
    const text = current ? px > 80 ? msg('今天 ') + md(date) : px < 39 ? date.slice(8) : md(date)
      : px > 117 ? md(date) + ' ' + weekday(dow) + (off ? ' · ' + off : '')
      : date.endsWith('-01') && px >= 42 || step >= 4 ? md(date) : date.slice(8);
    ticks.push(h('button', { type: 'button', key: date, 'data-date': date, title: msg('定位 ') + meta,
      'aria-label': msg('定位 ') + meta, 'data-calendar-kind': tone,
      'data-reference-day': date === v.today && nav.today !== v.today ? 'true' : undefined,
      onClick: () => locateDay(i + .5), 'aria-current': current ? 'date' : undefined,
      className: 'wn-date' + (current ? ' current' : major ? ' major' : weekend ? ' weekend' : ''),
      style: { left: anchor } }, text));
  }
  if (px < 26) {
    const period = px >= 11 ? 'week' : 'month';
    for (const p of scope[period].values()) {
      const from = Math.max(margin, x((day(p.start) - .5) * unit));
      const to = Math.min(w, x((day(p.end) + .5) * unit));
      const room = to - from - 4;
      if (room < 50) continue;
      const label = p.start + msg(' 至 ') + p.end + msg(' · 交付 ') + p.plans + msg(' · 下一节点 ') + p.nodes + msg(' · 动态 ') + p.events;
      const main = p.plans ? msg('交付 ') + p.plans : p.nodes ? msg('节点 ') + p.nodes : p.events ? msg('动态 ') + p.events : msg('调休日历');
      const name = period === 'month' ? calendarMonth(p.start) : md(p.start) + msg(' 起');
      const extra = room >= 117 && p.plans && p.nodes ? msg(' · 节点 ') + p.nodes : '';
      ticks.push(h('button', { type: 'button', className: 'wn-range-value', title: label, 'aria-label': label,
        'data-period-summary': p.start, 'data-period-unit': period, key: period + p.start,
        style: { left: from + 2, width: room }, onClick: () => summary({ kind: 'period', date: p.start, period }) },
        (room >= 195 || period === 'month' && room >= 105) && h('span', null, name), h('b', null, main), extra));
    }
  }
  const follow = nav.aligned && !records && px >= 26 && px <= 117;
  const clear = () => cursor();
  return h('div', { className: 'wn-calendar', 'data-ruler': '',
    onPointerMove: follow ? (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.buttons || nav.moving) return;
      const local = e.clientX - (e.currentTarget as HTMLElement).getBoundingClientRect().left;
      cursor(local < margin ? undefined : Math.floor(inverse({ x: local, y: 0 }).x / unit));
    } : undefined,
    onFocus: follow ? (e: FocusEvent) => {
      const data = (e.target as HTMLElement).dataset;
      const date = data.daySummary || data.date;
      cursor(date ? Math.floor(day(date)) : undefined);
    } : undefined,
    onPointerLeave: clear, onPointerDown: clear, onBlur: clear, onWheel: clear, 'aria-label': msg('日期标尺，滚轮调整时间精度') },
    h('button', { type: 'button', className: 'wn-period', 'data-source-day': v.today,
      style: railInset > 0 ? { marginLeft: railInset - 13 } : undefined,
      title: (language() === 'en' ? 'View reference day ' : '定位' + v.todayLabel + ' ') + v.today + msg(' · 交付状态按此日计算'), onClick: () => locateDay(day(v.today)) }, h('b', null, calendarMonth(mid, true)),
      h('small', null, v.todayLabel + ' ' + md(v.today))), ticks);
}

const measure = (s: string, px: number) => Math.ceil([...s].reduce((n, c) =>
  n + (/[^\x00-\x7f]/.test(c) ? 1.02 : /[ilI .]/.test(c) ? .33 : .64), 0) * px);
type Box = { x: number; y: number; w: number; h: number; reserved?: boolean };
type Label = {
  key: string; node?: Node; pt: Point; priority: number; alpha: number; className: string;
  w: number; h: number; offsets: number[][]; content: unknown; hint: string; onClick: () => void;
  props?: Record<string, unknown>; hue?: number; anchors?: number[]; anchorX?: number; attnWeight?: number;
};
const collision = (a: Box, b: Box) => Math.abs(a.x - b.x) * 2 < a.w + b.w + 5 && Math.abs(a.y - b.y) * 2 < a.h + b.h + 4;

// A time label may give up space on either side of its own anchor.
// Never slide the underlying fact into a neighbouring day to make it fit.
function fitAnchoredLabel(box: Box, anchor: number, obstacles: Box[]) {
  let left = box.x - box.w / 2, right = box.x + box.w / 2;
  for (const other of obstacles) {
    if (!collision(box, other)) continue;
    if (other.x < anchor) left = Math.max(left, other.x + other.w / 2 + 3);
    else right = Math.min(right, other.x - other.w / 2 - 3);
  }
  if (right - left < 54 || anchor < left || anchor > right) return false;
  box.x = (left + right) / 2;
  box.w = right - left;
  return true;
}

function labelLayer(ui: UI, labels: Label[], buttons: unknown[], pins: Box[], overviewOpen: boolean) {
  const { nav, h } = ui;
  const w = nav.d.width, height = nav.d.height;
  // A group is the only direct entry for every stage sharing its hit area.
  // Reserve it even against high-priority labels in short or resized lanes.
  const taken = pins.filter(p => p.reserved);
  const visible = new Set<string>();
  const compact = w < 710;
  // Keep the actual hit targets stable while making room for nearby names.
  for (const l of labels.sort((a, b) => b.priority - a.priority)) {
    if (l.alpha < .045) continue;
    const width = Math.min(w - 14, l.w);
    const { x, y } = l.pt;
    let selected: Box | null = null;
    for (const [dx, dy] of l.offsets) {
      const center = clamp(x + dx, width / 2 + 6, w - width / 2 - 6);
      if (Math.abs(center - x - dx) > width * .57 || y + dy - l.h / 2 < 3 || y + dy + l.h / 2 > height - 6) continue;
      const box = { x: center, y: y + dy, w: width, h: l.h };
      if (!nav.handset && nav.stack.length && box.y - box.h / 2 < 64 && box.x - box.w / 2 < (nav.selected ? (compact ? 320 : 448) : 64)) continue;
      if (nav.c.trace && box.y - box.h / 2 < (w > 880 ? 66 : 133) && box.x + box.w / 2 > w - 386) continue;
      if (overviewOpen && box.x + box.w / 2 > w - 239 && box.y + box.h / 2 > height - 140) continue;
      if (l.anchorX != null && (!fitAnchoredLabel(box, l.anchorX, taken) || !fitAnchoredLabel(box, l.anchorX, pins))) continue;
      if (taken.some(other => collision(box, other))) continue;
      if ((l.priority < 96 || l.className.startsWith('wn-spot') || l.className.startsWith('wn-leaf')) && pins.some(other => collision(box, other))) continue;
      selected = box;
      break;
    }
    if (!selected) continue;
    taken.push(selected);
    visible.add(l.key);
    const n = l.node;
    const personal = l.key.startsWith('my-work/');
    const dx = x - selected.x, dy = y - selected.y;
    const align = l.className === 'wn-short-interval' && !dy ? dx > 0 ? 'flex-end' : 'flex-start' : undefined;
    const baseOpacity = l.props?.['data-under-day'] === false ? .43 : l.alpha;
    buttons.push(h('button', { type: 'button', key: l.key, className: 'wn-label ' + l.className,
      style: { ...at(selected.x, selected.y), opacity: baseOpacity < 1 ? baseOpacity : undefined,
        '--attn-weight': l.attnWeight != null ? String(l.attnWeight) : undefined,
        width: selected.w, '--tick': l.anchorX == null ? undefined : (l.anchorX - selected.x + selected.w / 2) + 'px',
        justifyContent: align, pointerEvents: l.alpha > .48 ? 'auto' : 'none' },
      tabIndex: l.alpha > .48 ? 0 : -1,
      'data-ink': l.hue, 'data-place': n?.key, 'data-label': l.key, 'data-hint': l.hint, 'aria-label': l.hint,
      onMouseEnter: () => ui.hover(n?.key ?? null), onMouseLeave: () => { if (!nav.overviewHover) ui.hover(null); },
      onClick: l.onClick, ...l.props }, l.content,
      l.anchors && h('svg', { className: 'wn-fact-stem', 'aria-hidden': true },
        l.anchors.map((px, i) => {
          const foot = dy - Math.sign(dy) * 11;
          const sx = clamp(px - selected.x, -width/2 + 8, width/2 - 8);
          return h('g', { key: i }, h('path', { d: 'M' + sx + ' ' + Math.sign(dy) * 12 + ' L' + (px - selected.x) + ' ' + foot,
            fill: 'none', stroke: 'currentColor' }),
          h('circle', { cx: px - selected.x, cy: foot, r: 2.7, fill: 'currentColor', 'data-anchor': px }));
        })),
      nav.aligned && l.className.startsWith('wn-stage') && Math.abs(dx) > 13 &&
        h('svg', { className: 'wn-fact-stem', 'aria-hidden': true }, h('path', {
          d: 'M0 ' + (Math.sign(dy) * 19) + ' L' + dx + ' ' + (dy - Math.sign(dy)*7), fill: 'none', stroke: 'currentColor' })),
      personal && h('svg', { className: 'wn-work-stem', 'aria-hidden': true },
        h('path', { d: 'M0 18 L' + dx + ' ' + (dy - 8), fill: 'none', stroke: 'currentColor' }),
        h('circle', { cx: dx, cy: dy - 8, r: 2.5, fill: 'currentColor', 'data-mine-anchor': n?.id }))));
  }
  return visible;
}

let lastRowGroupCacheKey = '';

export function routes(ui: UI, overviewOpen = false) {
  const { h, v, nav, open, live } = ui;
  const { z, trace } = nav.c;
  const { width, height } = nav.d;
  const enabledKey = ui.layers.enabled === null ? 'auto' : ui.layers.enabled.join(',');
  const rowGeomKey = ui.rowGeom ? `${ui.rowGeom.size}:${ui.attention?.focusStrength.toFixed(2) ?? ''}` : 'none';
  const cacheKey = `${v.snapshot.version}|${v.snapshot.digest}|${nav.c.filter}|${nav.c.workScope ?? ''}|${z.toFixed(4)}|${nav.c.time.toFixed(4)}|${width}|${enabledKey}|${ui.layers.activePreset}|${rowGeomKey}`;
  if (cacheKey !== lastRowGroupCacheKey) {
    lastRowGroupCacheKey = cacheKey;
    clearRowGroupCache();
  }
  const { point } = projection(nav.c, nav.d);
  const located = nav.located;
  const labels: Label[] = [], buttons: unknown[] = [], pins: Box[] = [];
  const slots = new Map<string, NameSlot>();
  const on = (p: Point, pad = 0) => p.x > -pad && p.x < width + pad && p.y > -pad && p.y < height + pad;
  const overview = 1 - smooth(2.29, 3.15, z);
  const selected = nav.selected;
  function hit(n: Node, pt: Point, size: number, hint: string, click: () => void, attrs = {}) {
    if (!on(pt, 2)) return;
    if (size >= 21) pins.push({ ...pt, w: 16, h: 16 });
    buttons.push(h('button', { key: 'point/' + n.key, type: 'button', className: 'wn-hit', 'data-place': n.key,
      'data-pin': n.key, tabIndex: -1, 'aria-label': hint, 'data-hint': hint,
      onMouseEnter: () => ui.hover(n.key), onMouseLeave: () => { if (!nav.overviewHover) ui.hover(null); },
      style: { ...at(pt.x, pt.y), width: size, height: size }, onClick: click, ...attrs }));
  }
  const totalRows = nav.visible.length;
  const hoveredReq = ui.hot ? nav.nodes.get(ui.hot)?.req : undefined;
  const pinnedReqs = ui.pinned?.size ? new Set([...ui.pinned.values()].map(t => t.req ?? (t.kind === 'requirement' ? t.id : undefined))) : undefined;
  const useRowGeom = nav.aligned && !ui.records && !!ui.rowGeom;
  const stageYOf = (band: RowBand) => band.yCenter;
  const shiftReq = (p: Point, reqId: string): Point => {
    const band = useRowGeom ? ui.rowGeom?.get(reqId) : undefined;
    const rt = band ? nav.world.byId.get(reqId) : undefined;
    return band && rt ? { x: p.x, y: p.y + (stageYOf(band) - point(rt.center).y) } : p;
  };
  const arrangement = ui.arrangement;
  const arrDimmed = arrangement?.dimmedIds;
  const arrFilterOut = Boolean(arrangement && arrangement.spec.focus?.dimOthers === false && (arrDimmed?.size ?? 0) > 0);
  const arrGroupByFirst = new Map(
    (arrangement?.groupHeaders ?? []).map(g => [g.firstReqId, g] as const)
  );
  for (const route of nav.visible) {
    const { row, title, finish, stops } = route;
    if (selected?.phase && z > 2 && selected.req !== row.r.id) continue;
    const { r, system, hue, blocked } = row;
    if (arrFilterOut && arrDimmed?.has(r.id)) continue;
    const isArrDimmed = Boolean(!arrFilterOut && arrDimmed?.has(r.id));
    const arrGroup = arrGroupByFirst.get(r.id);
    const attn = ui.attention?.rows.get(r.id);
    const isRowHot = hoveredReq === r.id;
    const name = r.title;
    const basePitch = rowPitch * z;
    const band = useRowGeom ? ui.rowGeom?.get(r.id) : undefined;
    const rawMiddle = point(route.center);
    const rowY = band ? band.yCenter : rawMiddle.y;
    const rowHeight = band ? band.height : basePitch;
    const stageY = band ? stageYOf(band) : rawMiddle.y;
    const yShift = stageY - rawMiddle.y;
    const middle = { x: rawMiddle.x, y: stageY };
    const shiftPt = (p: Point): Point => yShift ? { x: p.x, y: p.y + yShift } : p;
    const keepMounted = selected?.req === r.id || hoveredReq === r.id || located?.req === r.id || !!pinnedReqs?.has(r.id);
    if (shouldVirtualizeRow(rowY, rowHeight / 2, height, totalRows, keepMounted)) continue;
    if (arrGroup && !nav.backdrop && rowY > -32 && rowY < height + 32) {
      const headerTop = Math.max(4, Math.round(rowY - rowHeight / 2 + 2));
      const headerLeft = Math.max(12, Math.round(nav.safeInsetLeft + 14));
      buttons.push(h('div', {
        key: 'arr-group/' + arrGroup.key,
        className: 'wn-arr-group-pill tone-' + arrGroup.tone,
        'data-arrangement-group': arrGroup.key,
        style: { top: headerTop, left: headerLeft }
      }, h('span', null, arrGroup.label), h('b', null, arrGroup.count)));
    }
    const focusLevel = attn?.tier === 'peak' ? 'expanded' : attn?.tier === 'periphery' ? 'context' : 'normal';
    const slice = buildRowGeometrySlice(route, rowY, rowHeight, focusLevel);
    if (rowY < -180 * z - 180 || rowY > height + 180 * z + 180) continue;
    if (nav.inlineRows && !nav.backdrop) {
      buttons.push(inlineRoute(ui, route, middle.y, slice.heightPx));
      continue;
    }
    const { targets, named, marked, grouped, short, reserved, leftRoom, rightRoom, dates } = stageMarks(ui, route, stageY, slice.heightPx);
    let slot: NameSlot | undefined;
    if (nav.aligned && !ui.records && basePitch < 78) {
      const mine = compactAssignment(ui, r.id);
      const extra = (timelineShortcut(ui, r.id) ? 33 : 0) + (mine?.width ?? 0)
        + (ui.layers.enabled && ui.layers.rows.has(r.id) ? 54 : 0);
      slot = nameSlot(width, name, extra, reserved, dates, slice.heightPx);
      slot.mine = mine;
      slots.set(r.id, slot);
    }
    if (!nav.backdrop && middle.y > -12 && middle.y < height + 12) {
      if ((attn || isArrDimmed) && targets.length) {
        buttons.push(h('div', { key: 'row-stages/' + r.id, className: 'wn-row-stages' + (isArrDimmed ? ' is-arr-dimmed' : ''),
          'data-attention-tier': attn?.tier,
          'data-attention-pop': attn?.popOut ? 'true' : undefined,
          'data-hot': isRowHot ? 'true' : undefined,
          'data-arr-dimmed': isArrDimmed ? 'true' : undefined,
          style: { ...(attn ? { '--attn-weight': String(attn.weight) } : {}), ...(isArrDimmed ? { opacity: 0.30 } : {}) } }, targets));
      } else {
        buttons.push(...targets);
      }
      pins.push(...reserved);
    }
    if (!nav.backdrop && nav.aligned) for (const item of short) {
      const { s, x, y, duration, hint } = item;
      const cursor = ui.dayCursor;
      if (!ui.records && z < .52) continue;
      const text = ui.records ? duration : s.source.title + '  ' + duration;
      const labelWidth = captionWidth(text, 13) - (ui.records ? 0 : 10);
      const space = labelWidth / 2 + 4 + Math.max(14, item.length / 2);
      labels.push({ key: 'duration/' + s.id + '/' + x, node: s, pt: { x, y }, hue, priority: ui.records ? 94 : 97,
        alpha: 1, w: labelWidth, h: 22, offsets: ui.records ? [[0,29],[-43,29],[43,29],[0,-30],[-43,-30],[43,-30]]
          : [[space,0],[-space,0], ...(y <= middle.y ? [[0,32]] : [])],
        className: 'wn-short-interval', hint, anchors: ui.records ? [x] : undefined,
        attnWeight: attn?.weight,
        props: { title: ui.records ? hint : undefined, 'data-short-span': s.id,
          'data-attention-tier': attn?.tier, 'data-hot': isRowHot ? 'true' : undefined,
          'data-under-day': cursor == null ? undefined : s.timing.bands.some(b => b.from < cursor + 1 && b.to > cursor) },
        onClick: () => ui.visit(s), content: text });
    }
    const chosen = located?.req === r.id ? located : undefined;
    const position = chosen?.when != null ? shiftPt(point({ x: chosen.when * unit, y: route.center.y })) : undefined;
    const locatedHere = chosen && position && on(position);
    if (locatedHere && position) {
      const { target, label: text, hint, planDate } = chosen;
      labels.push({ key: 'located/' + target.id, node: { ...title, ...target, req: r.id }, pt: position,
        priority: 160, alpha: 1, className: 'wn-located', anchors: [position.x],
        offsets: [[0,-38],[0,38],[96,-38],[-96,-38],[96,38],[-96,38]],
        w: Math.min(335, measure(text, 13) + 49), h: 28, hue, hint, onClick: () => open(target),
        props: { 'data-located': target.id, title: hint,
          ...(target.kind === 'change' ? { 'data-change': r.id, 'data-changed-at': planDate ? undefined : chosen.at, 'data-plan-date': planDate } : {}),
          ...(target.kind === 'document' ? { 'data-material': target.id, 'data-updated-at': chosen.at } : {}) },
        content: h('span', null, icon(h, target.kind, 15), text) });
    }
    const reason = traceInfo(nav, row);
    const strength = trace && !reason ? .15 : selected && selected.req !== r.id ? 1 - smooth(1.03, 2.4, z) * .52 : 1;
    const focus = selected?.req === r.id;
    const active = r.lifecycle === 'active';
    const next = r.nextNode;
    const jump = () => ui.visit(title);
    const root = shiftPt(point(title));
    if (selected?.key === r.id && z > nav.origin.z) root.y = middle.y - 89 * nav.origin.z;
    const tiny = z < .52;
    const expanded = nav.overviewHover && (ui.hot === r.id || nav.nodes.get(ui.hot ?? '')?.req === r.id);
    if (nav.overviewHover && middle.y > 10 && middle.y < height - 10) {
      const positioned = (s: typeof stops[number]) => s.timing.center != null
        ? point({ x: s.timing.center * unit, y: s.y }).x : point(s).x;
      const points = stops.filter(s => s.date || s.timing.center != null).map(s => ({ id: s.id, x: positioned(s),
        width: Math.max(s.id === next?.id ? 90 : 78, captionWidth(s.source.title, 13)), priority: s.id === next?.id || s.source.state === 'current' ? 2 : 1 }));
      const pen = row.current && stops.find(s => s.id === row.current?.id);
      // Reserve the real width of the names before positioning the delivery
      // note. Hovering a row must not move the note from under the pointer.
      const positions = packCaptions(points, width, 5, 12);
      const last = Math.max(point(finish).x, ...reserved.map(b => b.x + b.w / 2), ...points.map(p => Math.max(p.x, (positions.get(p.id) ?? p.x) + p.width / 2)));
      const first = Math.min(point(finish).x, ...reserved.map(b => b.x - b.w / 2), ...points.map(p => Math.min(p.x, (positions.get(p.id) ?? p.x) - p.width / 2)));
      const limit = slot && slot.left > last ? slot.left : width;
      const inset = slot && slot.left < first ? slot.left + slot.width : 0;
      const amount = Math.max(0, limit - last - 12);
      const lead = first - Math.max(inset, middle.y < 68 ? 70 : 15);
      const after = amount >= 186 || amount >= lead;
      const room = (after ? amount : lead) - 25;
      const when = (next?.plannedDate ? next.title + ' ' + md(next.plannedDate) : '') || msg('待定');
      if (slot) {
        const { check, atRisk, otherStage } = stageRisk(v, row);
        const ownBlock = !check && blocked.length === 1 && blocked[0].id === slot.mine?.item.id;
        const alert = ownBlock ? '' : atRisk;
        const stage = otherStage ? '' : pen?.source.title;
        // Leave dated marks and their hit boxes in place. Use the available
        // margin for a stage action first, then a delivery, then another date.
        const risk = alert && [stage && stage + ' ' + alert, check && msg('阶段') + ' · ' + check, alert]
          .find(s => s && captionWidth(s, 12) <= room);
        slot.riskInTitle = !!alert && !risk;
        const free = room - (risk ? captionWidth(risk, 12) : 0);
        const due = (row.late ? msg('交付已超期') + ' ' : msg('交付 ')) + md(r.currentPlan);
        const milestone = next?.plannedDate === r.currentPlan ? next?.title : when;
        const note = (expanded || row.late || blocked.length || urgent(row.delivery)) && captionWidth(due, 12) <= free
          ? !risk && next && milestone && captionWidth(milestone + '　' + due, 12) <= free ? milestone + '　' + due : due
          : '';
        if (note || risk) {
          const farRiskHeader = [r.title, stage, risk].filter(Boolean).join(' · ');
          const farRiskInfo = risk ? stageRiskSummary(farRiskHeader, stageRiskDetails(v, row)) : undefined;
          buttons.push(h('div', { key: 'summary/' + r.id, className: 'wn-far-note',
            'data-summary': r.id, 'data-late': row.late,
            'data-attention-tier': attn?.tier,
            'data-attention-pop': attn?.popOut ? 'true' : undefined,
            'data-hot': isRowHot ? 'true' : undefined,
            style: { left: after ? last + 24 : first - 24, top: middle.y, height: Math.min(23, slice.heightPx - 1),
              '--attn-weight': attn ? String(attn.weight) : undefined,
              transform: 'translate(' + (after ? 0 : -100) + '%,-50%)' } },
            risk && h('button', { type: 'button', 'data-stage-risk': r.id, 'data-place': otherStage ? r.id : pen?.id,
              'data-risk-detail': farRiskInfo?.detail || undefined,
              title: farRiskInfo?.title ?? farRiskHeader,
              onClick: () => otherStage ? ui.visit(title) : ui.current(r.id) }, risk),
            note && h('button', { type: 'button', 'data-place': r.id,
              title: [r.title, pen?.source.title, next && msg('下一步 ') + when, msg('交付 ') + r.currentPlan].filter(Boolean).join(' · '),
              onClick: () => ui.visit(title) }, note)));
        }
      }
      if (expanded) {
        // The overview expands *within* the pointed row. Never cover the
        // preceding requirement or move the calendar underneath the cursor.
        const half = slice.heightPx / 2 - .5;
        const clearance = Math.max(5, ...reserved.filter(b => b.y === middle.y).map(b => b.h / 2 + .75));
        const hLabel = clamp(Math.floor(half - clearance), 11, 22);
        const rail = Math.min(half - hLabel / 2, hLabel / 2 + clearance);
        buttons.push(h('div', { className: 'wn-far-stages', key: 'names/' + r.id, 'data-overview-row': r.id,
          'data-attention-tier': attn?.tier,
          'data-ink': hue, style: { top: middle.y - half, height: half * 2 } },
          stops.map(s => {
            const center = positions.get(s.id);
            if (center == null) return null;
            const radius = (points.find(p => p.id === s.id)?.width ?? 0) / 2;
            if (slot?.above && half - rail - hLabel / 2 < 17
              && center + radius > slot.left && center - radius < slot.left + slot.width) return null;
            // A label packed across a different date must never intercept
            // even the edge of the interval that triggered the expansion.
            if (reserved.some(b => Math.abs(b.x - center) < radius + b.w / 2
              && Math.abs(b.y - middle.y + rail) < (b.h + hLabel) / 2 + .4)) return null;
            const px = positioned(s);
            return h('button', { type: 'button', key: s.id, 'data-place': s.key, 'data-overview-stage': s.id,
              className: 'wn-far-phase ' + s.source.state,
              title: [s.source.title, term(phaseState[s.source.state]), s.date && md(s.date)].filter(Boolean).join(' · '),
              style: { left: center, top: half - rail, height: hLabel, fontSize: Math.min(12, hLabel) }, onClick: () => ui.visit(s) },
              h('b', null, s.source.title),
              h('svg', { className: 'wn-leader', 'aria-hidden': true }, h('path', {
                d: 'M0 ' + hLabel / 2 + ' L' + (px - center) + ' ' + rail, stroke: 'currentColor', fill: 'none' })));
          })));
      }
    }
    const quiet = z < 1.26;
    const chosenTitle = selected?.key === title.key;
    const describe = ((chosenTitle && z > 1.45) || (focus && z > 1.85 && overview > .35)) && width > 570;
    const nearby = row.activePhases.map(p => p.title).join('、') || (active ? msg('当前未知') : msg('已完成'));
    const summary = nearby + (next ? ' → ' + next.title + ' ' + md(next.plannedDate) : '');
    const tw = clamp(Math.max(measure(name, tiny ? 14 : 19) + (tiny ? 22 : 36),
      describe ? Math.max(288, measure(summary, 13) + 32) : 0), tiny ? 100 : 229, tiny ? 271 : 457);
    const desc = [r.id, name, system?.name, nearby,
      next?.title, next?.plannedDate, msg('计划交付 ') + r.currentPlan].filter(Boolean).join(' · ');
    const tag = reason || (blocked.length > 0 ? blocked.length + msg(' 项受阻')
      : rowHasGap(r) ? msg('资料待核') : !active ? msg('已完成') : '');
    const mineCount = assignmentsFor(ui, r.id).filter(t => t.group === 'current').length;
    const pt = { x: clamp(root.x, Math.min(point(finish).x - 60, tw / 2 + 23),
      Math.max(point(stops[0] ?? title).x - 32, width - tw / 2 - 14)), y: root.y };
    const left = point(stops[0] ?? title);
    // A growing caption must not move its map anchor. Only clamp at a
    // viewport edge when the route is still visible but its title would vanish.
    if (quiet && !tiny && left.x < width - 28 && point(finish).x > 24) {
      pt.x = clamp(root.x, tw / 2 + (width < 710 ? 8 : 23), width - 14 - tw / 2);
    }
    // On narrow maps there is no index. Keep each title beside its own
    // intervals, even when neighboring rows have more room.
    const room = Math.max(leftRoom, rightRoom);
    const titleWidth = tiny ? Math.min(tw, Math.max(45, room - 16)) : tw;
    if (tiny) {
      pt.x = leftRoom >= titleWidth + 16 || leftRoom >= rightRoom
        ? leftRoom - 8 - titleWidth / 2 : width - rightRoom + 8 + titleWidth / 2;
      pt.y = middle.y;
    }
    const centered = middle.y < height + 21 * z || chosenTitle || (z > 1.7 && focus);
    if (!tiny && centered && middle.y > 60 && middle.y < height) pt.y = Math.max(width < 710 ? 45 : 36, pt.y);
    if (!nav.aligned && !(focus && selected?.phase && z > 2.35 && stops.some(s => s.id === selected.phase && s.branches.some(t => t.startX != null))) && centered && on(pt, 40) && (middle.y > -24 || chosenTitle) && (tiny || !quiet || width >= 710 || left.x < width && point(finish).x > width * .33)) labels.push({
      key: r.id, node: title, pt, hue, priority: 98 + (focus ? 22 : 0) + (reason ? 20 : 0),
      alpha: (chosenTitle ? 1 : overview) * strength * (isArrDimmed ? 0.30 : 1), w: titleWidth, h: tiny ? Math.min(22, slice.heightPx - 5) : describe ? 90 : 54,
      className: 'wn-place' + (tiny ? ' tiny' : '') + (live.has(r.id) ? ' is-live' : '') + (isArrDimmed ? ' is-arr-dimmed' : ''),
      offsets: tiny ? [[0, 0]]
        : [[0, 0], [0, -18], [45, 10], [-36, 10], [0, -43]],
      content: h('span', null,
        h('strong', null, name),
        !tiny && h('span', { className: 'wn-location' }, h('i', null), r.id,
          h('span', null, system?.name ?? msg('系统未知')), tag && h('em', { className: (blocked.length || row.late) && !reason ? 'wn-danger' : '' }, tag),
          mineCount > 0 && h('em', { className: 'wn-mine-tag' }, msg('我的 ') + mineCount + msg(' 项'))),
        !tiny && (describe || z < .60) && h('small', null, summary),
        describe && h('small', null, msg('交付 '), md(r.currentPlan), '　', row.all.length, msg(' 项任务 · '),
          row.docs.length, msg(' 份交付物 · '), row.evs.length, msg(' 条证据'))),
      hint: desc, onClick: jump, props: { 'data-map-req': r.id }
    });
    if (nav.aligned && !ui.records || ui.layers.enabled) {
      if (nav.backdrop) continue;
      for (const s of stops) {
        if (!s.date || !ownsDate(s) || marked.has(s) || grouped.has(s)) continue;
        const hint = [name, s.source.title, term(phaseState[s.source.state]), md(s.date)].join(' · ');
        hit(s, shiftPt(point(s)), 28, hint, () => ui.visit(s), { 'data-phase': s.id, 'data-parent': r.id, tabIndex: 0 });
      }
      if (!tiny && rowY > -slice.heightPx && rowY < height)
        labels.push(...layerLabels(ui, route, rowY, slice));
      const peer = stops.find(s => s.dateAnchor && s.id !== s.dateAnchor && grouped.has(s));
      if (peer?.date && !tiny) {
        const text = peer.source.title + '  ' + msg('同日 ') + md(peer.date);
        labels.push({ key: peer.key, node: peer, pt: shiftPt(point(peer)), w: captionWidth(text,13) + 15,
          h: 23, priority: 96, alpha: 1, className: 'wn-lane-note', hint: name + ' · ' + text,
          attnWeight: attn?.weight,
          props: { 'data-attention-tier': attn?.tier, 'data-hot': isRowHot ? 'true' : undefined,
            'data-under-day': ui.dayCursor == null ? undefined : Math.floor(day(peer.date)) === ui.dayCursor },
          offsets: [[115,32],[-115,32],[145,0]], onClick: () => ui.visit(peer), content: text });
      }
      continue;
    }
    if (nav.aligned && slice.heightPx >= 124) {
      for (const item of assignmentsFor(ui, r.id)) {
        const task = nav.nodes.get(item.id);
        if (!task || item.at == null) continue;
        const pt = point({ x: item.at * unit, y: route.center.y });
        if (!on(pt)) continue;
        const detail = term(item.outcome) + ' · ' + ui.nav.caption(item.when);
        const w = Math.max(132, measure(item.shortTitle, 13) + 46, measure(detail, 12) + 44);
        if (w > width * .4) continue; // Keep a long title in the index.
        const side = w * .5 + 52;
        const priority = item.group === 'later' ? 72 : 92;
        labels.push({ key: 'my-work/' + item.id, node: task, pt, hue, w, h: 40,
          className: 'wn-my-work tone-' + item.tone, priority, alpha: 1,
          offsets: [[0,-42],[-side,-42],[side,-42],[-side - 69,-42],[side + 69,-42]],
          hint: taskHint(ui, item),
          content: h('span', { className: 'wn-my-work-text' },
            h('i', null, msg('我')), h('b', null, item.shortTitle), h('small', null, detail)),
          props: { 'data-mine-task': item.id, 'data-mine-req': r.id, 'data-mine-tone': item.tone },
          onClick: () => ui.goTask(item) });
      }
    }
    const end = point(finish);
    const due = row.delivery;
    const closeDue = urgent(due);
    const plan = { x: end.x - 20, y: middle.y - (nav.aligned ? 43 : Math.max(54, 83 * z)) };
    if (on(end, 18)) {
      const label = r.id + msg(' 计划交付 ') + r.currentPlan;
      const click = () => open({ kind: 'requirement', id: r.id });
      if (calendarMarksFit(nav.c)) hit(finish, { x: end.x + 5, y: end.y - 24 }, 22, label, click);
      if (!nav.aligned || focus || z >= 1.15) labels.push({ key: finish.key, node: finish, pt: end, hue, priority: 95, alpha: smooth(.29, .65, z) * strength,
        className: 'wn-delivery' + (row.late ? ' wn-danger' : closeDue ? ' wn-soon' : ''), w: closeDue ? 118 : 100, h: 28,
        offsets: nav.aligned ? [[-42,-44],[-70,-31],[0,-47]] : quiet ? [[-42, plan.y - end.y - (r.changes.length ? 12 : 0)], [-40, -53], [0, -47], [-55, -30]] :
          [[-29, -52], [-42, -45], [0, -49], [-62, -24], [0, -81]],
        content: h('span', { 'data-attention': closeDue ? due?.state : undefined }, closeDue ? icon(h, 'flag', 14) : null, row.late ? msg('超期 ') : msg('交付 '), h('b', null, md(r.currentPlan))),
        hint: label, onClick: click, props: { 'data-plan': r.currentPlan } });
    }
    // Keep the version's own update time even when a current task also
    // recommends the same document. The stem, not the caption, owns time.
    if (nav.aligned && slice.heightPx >= 105 && (!trace || reason)) {
      const docs = (nav.world.today.readings.byReq.get(r.id) ?? [])
        .filter(f => f.target.kind === 'document' && f.when != null && !(locatedHere && f.key === chosen?.key))
        .map(f => ({ f, x: point({ x: f.when! * unit, y: route.center.y }).x }))
        .filter(d => d.x >= 2 && d.x <= width - 2).sort((a, b) => a.x - b.x);
      // The complete set is available on the requirement timeline. At
      // working scale surface the active stage's source, the latest material
      // and unread updates. These can be different versions of one document.
      const brief = z < 1.12 && !focus && !reason;
      const latest = docs.at(-1);
      const reference = ui.marks.get(r.id)?.target;
      const important = (d: typeof docs[number]) => d === latest || ui.unread.has(d.f.key)
        || (reference?.kind === 'document' && d.f.target.id === reference.id)
        || v.documents.get(d.f.target.id)?.kind === 'design' && row.current?.kind === 'implementation';
      const groups: (typeof docs)[] = [];
      for (const d of docs) {
        const last = groups.at(-1);
        if (last && d.x - last[0].x < 88) last.push(d);
        else groups.push([d]);
      }
      for (const group of groups) {
        group.sort((a,b) => b.x - a.x || b.f.priority - a.f.priority);
        const { f, x } = group[0];
        if (brief && !group.some(important)) continue;
        const doc = v.documents.get(f.target.id)!;
        const text = shortDocument(doc.title, doc.kind);
        const count = group.length;
        const hint = group.map(d => v.time(d.f.at) + ' · ' + d.f.title + ' · ' + d.f.detail).join('；');
        const w = 68 + measure(text, 13) + (count > 1 ? 29 : 0);
        const lane = Math.min(47, slice.heightPx / 2 - 15);
        const rise = Math.max(19, lane - 18);
        const gap = .53 * w + 20;
        const isNew = group.some(d => ui.unread.has(d.f.key));
        const anchor = { ...title, id: doc.id, kind: 'document' as const, key: r.id };
        labels.push({ key: 'material/' + r.id + '/' + doc.id, node: anchor, pt: { x, y: middle.y }, hue,
          w, h: 27, priority: isNew ? 90 : f.priority >= 5 ? 79 : 59, alpha: strength,
          className: 'wn-material', anchors: group.map(d => d.x), hint,
          offsets: [[0,-lane],[-gap,-lane],[gap,-lane],[0,lane],[-gap,lane],[gap,lane],
            [-(w+32),-lane],[w+32,-lane],[0,-rise]],
          props: { 'data-material': doc.id, 'data-updated-at': doc.updatedAt, 'data-unread': isNew,
            'data-arrival': count === 1 && live.has(doc.id), title: hint },
          onClick: () => open(count === 1 ? f.target : { ...f.target, cluster: group.map(d => d.f.target) }),
          content: h('span', null, icon(h, 'document', 15), h('b', null, text), h('small', null, doc.version),
            count > 1 && h('em', null, '+' + (count-1))) });
      }
    }
    const mark = ui.marks.get(r.id);
    if (mark && (!trace || reason) && (mark.fixed || focus || !nav.aligned || mark.target.kind !== 'document'
        || mark.label === msg('设计文档') || z >= 1.12)) {
      const phase = nav.nodes.get(mark.anchor);
      const task = mark.task ? nav.nodes.get(mark.task) : undefined;
      const n = z >= 2.55 && task && on(point(task)) ? task : phase;
      const nearby = task && nav.nodes.get(task.id + '/' + mark.target.kind + '/' + mark.target.id);
      const atSource = nearby && selected?.task === task?.id && z >= 3.25 && on(point(nearby), -30) && !mark.alternative;
      if (!(tiny && grouped.size && mark.target.kind === 'task' && !mark.fixed) && !atSource && n && on(point(n), 12) && (focus || !selected || z < 1.5)) {
        const target = mark.target;
        const isBlock = target.kind === 'task' && !mark.fixed;
        const dot = tiny || (isBlock && z > 2.35) || (!mark.fixed && !focus && !trace && (mark.label === msg('需求说明') || isBlock));
        const w = dot ? 26 : 40 + measure(mark.label, 13);
        const hint = name + ' · ' + mark.label + '。' + mark.reason;
        const ax = point(n);
        const dy = z >= 1.6 ? 42 : -Math.min(53, 27 + 17 * z);
        labels.push({ key: 'mark/' + r.id, node: n, pt: ax, hue, w, h: dot ? 26 : 29,
          priority: (trace && focus ? 60 : 0) + ((mark.fixed || !dot || mark.label === msg('设计文档')) ? 97.5 : 85), alpha: strength,
          offsets: tiny ? [[29, 7], [-29, 7], [38, 1], [-38, 1], [0, 24], [0, -27], [57, 14]]
            : dot ? [[29, -33], [-30, -29], [37, 22], [0, -39], [52, -14], [-46, -6]]
            : [[0, dy], [w * .6, dy], [-w * .6, dy], [w * .65, -dy], [-w * .65, -dy], [0, dy * 2]],
          className: 'wn-spot' + (dot ? ' dot' : '') + (isBlock ? ' warn' : ''), hint,
          content: h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 5 } },
            icon(h, mark.fixed ? 'bookmark' : isBlock ? 'alert' : target.kind, 16), !dot && mark.label),
          props: { title: hint, 'data-spot': target.id }, onClick: () => ui.read(mark) });
      }
    }
    const alignedStops = nav.aligned && !tiny ? packCaptions(stops.flatMap(s => {
      const now = s.source.state === 'current', immediate = s.id === next?.id;
      if (!s.date || !now && !immediate && ownsDate(s)) return [];
      return [{ id: s.id, x: point(s).x, width: Math.max(immediate ? 110 : 84, measure(s.source.title, now ? 16 : 14) + 12),
        priority: now ? 3 : immediate ? 2 : 1 }];
    }), width, 8) : undefined;
    for (const s of stops) {
      const p = point(s);
      if (!on(p, 145 * z + 70)) continue;
      const a = s.source, isCurrent = a.state === 'current', isNext = a.id === next?.id;
      const status = term(phaseState[a.state]);
      const nodeDue = row.nodes.find(d => d.targetId === a.id);
      const dateText = s.date ? (a.actualDate ? msg('实际 ') : msg('计划 ')) + md(s.date) : msg('日期未知');
      const anchor = ownsDate(s);
      const others = s.dateAnchor && anchor ? stops.filter(it => it !== s && it.date === s.date) : [];
      const hint = [r.id, a.title, status, dateText, a.tasks.length + msg(' 项任务'),
        others.length && msg('同日还有') + others.map(it => it.source.title).join('、')].filter(Boolean).join(' · ');
      const choose = () => z > 3.1 && selected?.phase === s.id ? open(s) : ui.visit(s);
      // A named interval can have a separate deadline outside the band.
      if (on(p, 15) && s.date && anchor && !marked.has(s) && !grouped.has(s)) {
        hit(s, p, 28, hint, choose, { 'data-phase': a.id, 'data-parent': r.id });
      }
      if (on(p, 15) && s.date && !named.has(s)) {
        const detail = !anchor || isCurrent || isNext || z >= 1.17;
        const near = selected?.phase === s.id;
        const deep = near && z > 2.35 && !selected?.task;
        const w = Math.max(deep ? 162 : urgent(nodeDue) ? 108 : detail ? 82 : 46, measure(a.title, isCurrent ? 15 : 13) + 11);
        const offset = z < 1.6 ? 1 : (isCurrent || s.branches[0]?.y > s.y) ? -1 : 1;
        const dy = deep ? 66 : nav.aligned ? (detail ? (grouped.has(s) ? 40 : 43) : 22) : detail ? 35 + Math.min(14, z * 3.2) : 25;
        const pad = Math.max(0, (112 - 2 * unit * nav.c.z * nav.c.time) / 2);
        const packed = alignedStops?.get(s.id);
        const push = packed != null ? packed - p.x : z < 1.55 ? (isCurrent ? -1 : isNext ? 1 : 0) * pad : 0;
        labels.push({ key: s.key, node: s, pt: p, hue, w, h: deep ? 67 : detail ? 44 : 25,
          priority: (focus && isCurrent ? 55 : 0) + (isCurrent ? 97 : isNext ? 96 : !anchor ? 91 : 63) + (near ? 22 : 0),
          alpha: strength * smooth(isCurrent || isNext ? .32 : .48, isCurrent || isNext ? .56 : .7, z),
          offsets: packed != null ? [[push,dy],[push + 10,dy],[push - 10,dy],[push,dy + 8],[push,-dy - 10]]
            : !anchor ? [[w + 38, dy], [-w - 38, dy], [w + 38, -dy - 8], [-w - 38, -dy - 8],
            [2 * w + 38, dy], [-2 * w - 38, dy]] : quiet ? [[push, dy], [0, dy], [w * .28, dy], [-w * .28, dy], [w * .36, dy], [0, -dy - 10]] :
            [[push, offset * dy], [0, offset * dy], [-w * .23, offset * dy], [w * .23, offset * dy], [0, -offset * dy],
            [w * .5 + 18, 0], [-w * .5 - 18, 0]],
          className: 'wn-stage state-' + a.state + (deep ? ' selected' : '') + (!anchor ? ' wn-same-day' : ''),
          attnWeight: attn?.weight,
          hint, onClick: choose, props: { 'aria-label': hint, 'data-same-day': !anchor ? s.dateAnchor : undefined, 'data-due-node': nodeDue?.state, 'data-attention-tier': attn?.tier, 'data-hot': isRowHot ? 'true' : undefined },
          content: h('span', null, h('b', null, a.title),
            detail && h('small', { 'data-attention': urgent(nodeDue) ? nodeDue?.state : undefined }, !anchor ? msg('同日 ') + md(s.date) : isNext ? (nodeDue?.state === 'overdue' ? msg('已超期 ') : nodeDue?.state === 'today' ? nav.today === v.today ? msg('今天到期 ') : msg('到期 ') : msg('下一步 ')) + md(s.date)
              : isCurrent ? msg('当前 · ') + md(s.date) : dateText),
            deep && h('small', null, a.tasks.filter(t => t.state === 'done').length, '/', a.tasks.length,
              a.kind === 'verification' ? msg(' 已执行 · 测试明细') : msg(' 已完成 · 分项进度'))) });
      }
      if (!focus || selected?.phase !== s.key) continue;
      for (const branch of s.branches) {
        if (selected.task && selected.task !== branch.id) continue;
        const t = branch.source, b = point(branch);
        if (!on(b, 55 * z + 30)) continue;
        const chosen = selected?.task === t.id;
        const visible = smooth(1.13, 1.4, z) * (focus || !selected ? 1 : 0);
        const info = chosen || (z > 1.89 && (!selected?.phase || selected.phase === s.id));
        const person = trace?.kind === 'person' && t.ownerIds.includes(trace.id);
        const title = taskName(t, a);
        const outcome = v.result(t);
        const owners = t.ownerIds.map(v.name).join('、');
        const detail = t.actualDate ? msg('实际 ') + md(t.actualDate) : msg('计划 ') + md(t.plannedDate);
        const hint = `${t.title} · ${term(outcome)} · ${detail} · ${owners || msg('负责人未知')}`;
        const click = () => z > 3 && chosen ? open(branch) : ui.visit(branch);
        if (on(b)) {
          if (z > 1.26 && visible > .3) hit(branch, b, z > 1.3 ? 25 : 17, hint, click, { 'data-map-task': t.id, 'data-parent': r.id });
          const side = Math.sign(branch.y - s.y);
          const track = branch.startX != null && !chosen;
          const labelAt = track ? { x: Math.max(102, (point({x:branch.startX!,y:branch.y}).x + b.x)/2), y: b.y } : b;
          labels.push({ key: branch.key, node: branch, pt: labelAt, hue, w: info ? 179 : 143, h: info ? 69 : 41,
            priority: (track ? 114 : chosen || person ? 118 : t.state === 'blocked' ? 79 : 68) + (z > 2 ? 24 : 0),
            alpha: strength * (person ? smooth(1.19, 1.48, z) : visible), className: 'wn-task t-' + (outcome === '未通过' ? 'failed' : t.state) + (chosen ? ' selected' : '') + (live.has(t.id) ? ' is-live' : ''),
            offsets: track ? [[0,-(info ? 47 : 31)],[130,-47],[0,45],[-64,-46],[62,-46],[185,0]] : [[0, -side * (info ? 55 : 35)], [0, side * (info ? 55 : 35)], [info ? 111 : 95, 0], [info ? -111 : -95, 0]],
            content: h('span', null, h('strong', null, title),
              h('small', null, h('i', null), term(outcome), '　', detail),
              info && h('span', { className: 'wn-attribution' }, t.ownerIds.slice(0, 2).map(id => avatar(ui, id)), owners || msg('负责人未知'))),
            hint, onClick: click });
        }
        if (chosen && z > 3.2) {
          for (const [i, event] of (v.testRuns.get(t.id) ?? []).entries()) {
            const passed = event.type === 'test-passed';
            const time = v.time(event.at).slice(11,16);
            const pos = point({x: v.atDay(event.at)! * unit, y: branch.y});
            const dy = i % 2 ? -132 : 94;
            labels.push({ key: event.id, pt: pos, node: branch, priority: 128, alpha: smooth(3.2,4,z),
              w: 189, h: 54, offsets: [[0,dy],[100,dy],[-100,dy]], className: 'wn-task ' + (passed ? 'selected' : 't-failed'),
              hint: event.label, onClick: () => open({kind:'event',id:event.id,req:r.id}),
              content: h('span', null,h('strong',null,msg('第 '),v.testRuns.get(t.id)!.length-i,msg(' 轮 · '),time,passed?msg(' 通过'):msg(' 未通过')),
                h('small',null,event.label.split('，').at(-1))) });
          }
        }
        if (branch.startX != null && !chosen) continue;
        for (const l of branch.leaves) {
          const leaf = point(l);
          const reveal = chosen ? smooth(1.95, 3.24, z) : selected?.phase && selected.phase !== s.key
            ? 0 : smooth(3.26, 4.5, z);
          if (!on(leaf) || reveal < .08 || (!focus && selected)) continue;
          const hint = l.title + ' · ' + l.detail;
          const marked = chosen && mark?.target.id === l.id && !mark.alternative && mark.task === t.id && z >= 3.25 && on(leaf, -30);
          const read = () => open(l);
          hit(l, leaf, 21, hint, read, { 'data-leaf': l.id });
          const wide = z > 3.18;
          const full = wide && chosen && z > 4.1 && l.source;
          const w = clamp(Math.max(measure(l.title, 13) + 45, wide ? measure(l.detail, 12) + 50 : 0,
            full ? measure(full, 12) + 48 : 0), wide ? 111 : 71, 301);
          const dx = Math.sign(leaf.x - b.x) || 1;
          labels.push({ key: l.key, node: l, pt: leaf, hue, w, h: full ? 69 : wide ? 50 : 32,
            priority: selected?.key === l.key ? 120 : chosen ? (l.kind === 'evidence' ? 109 : 103) : 72, alpha: reveal * strength, className: 'wn-leaf obj-' + l.kind + (marked ? ' wn-match' : ''),
            offsets: [[(w / 2 + 14) * dx, 0], [0, 49], [0, -49], [(w / 2 + 14) * dx, 32],
              [(w / 2 + 14) * dx, -32], [-(w / 2 + 12) * dx, 0],
              [0, -79], [0, 79], [-(w / 2 + 16) * dx, 39], [-(w / 2 + 16) * dx, -39]],
            content: h('span', null, icon(h, l.kind, 17), h('span', null, h('b', null, l.title), wide && h('small', null, l.detail), full && h('small', null, full))),
            hint, onClick: read, props: { 'data-spot': marked ? l.id : undefined, 'data-object': l.id, 'data-map-evidence': l.kind === 'evidence' ? l.id : undefined } });
        }
      }
    }
    for (const [i, n] of route.changes.entries()) {
      if (locatedHere && chosen?.target.kind === 'change') continue;
      if (focus && selected?.phase && z > 2.35) continue;
      if (!quiet && selected && (!focus || selected.phase)) continue;
      const p = point(n);
      const detail = z > 3;
      if ((!on(p, 5) && (!quiet || !on(end))) || (!detail && i !== route.changes.length - 1)) continue;
      const change = r.changes[Number(n.id.split('/').pop())];
      const hint = `${r.id} · ${v.time(change.occurredAt)} · ${change.prior} → ${change.next}`;
      const text = detail ? md(change.prior) + ' → ' + md(change.next)
        : z < 1.25 ? `${changeCount(row)} · ${changeLabel(r.originalPlan, r.currentPlan)}`
        : `${changeCount(row)} · ${md(r.originalPlan)} → ${md(r.currentPlan)} · ${changeLabel(r.originalPlan, r.currentPlan)}`;
      if (z > 1.3) hit(n, p, 18, hint, () => open(n));
      const anchored = nav.aligned && on(p, 3);
      const target = anchored ? { x: p.x, y: middle.y } : quiet ? { ...plan, x: Math.min(plan.x, width - 25) } : p;
      const lateMove = r.currentPlan > r.originalPlan;
      labels.push({ key: n.key, pt: target, anchors: anchored ? [p.x] : undefined, hue, node: n, priority: focus ? 94 : 84,
        w: Math.max(measure(text, 12) + 39, detail ? 128 : quiet ? 168 : 263), h: 27,
        offsets: anchored ? [[0,-41],[109,-41],[-109,-41],[0,38],[144,38],[-144,38],[183,-41],[-183,-41]]
          : nav.aligned ? [[-185,0],[-62,21]] : quiet ? [[-61, 18], [-177, -7], [-174, 20], [-155, 0]] : [[0, 28], [72, 28], [-64, 28], [-123, 30], [0, 53]],
        alpha: strength * smooth(.5, .67, z), className: 'wn-shift' + (quiet ? ' summary' : ''),
        content: h('span', null, icon(h, 'change', 15), text), hint, onClick: () => open(n), props: { 'data-change': r.id, 'data-later': lateMove, 'data-arrival': live.has(n.id),
          'data-changed-at': change.occurredAt, title: hint } });
    }
    for (const e of route.events) {
      // Inside a single stage the map answers that stage's own questions.
      // Requirement-level feed events from other stages would float over its
      // objects without a relation to them, so they stay at the route level.
      if (z < 1.42 || selected && (!focus || selected.phase)) continue;
      const p = point(e);
      if (!on(p)) continue;
      labels.push({ key: e.key, node: e, pt: p, hue, priority: 41, alpha: strength * smooth(.64, 1.12, z),
        className: 'wn-feed', w: 123, h: 26, offsets: [[0, -21], [0, 22]], hint: e.title + ' ' + e.detail,
        content: h('span', null, icon(h, 'event', 14), e.title), onClick: () => open(e) });
    }
  }
  for (const { from, to, edge, text } of ways(nav)) {
    const { pt, angle } = guide(shiftReq(point(from), from.req), shiftReq(point(to), to.req), nav.d);
    const routeLink = to.req !== from.req;
    if (routeLink && selected?.phase && from.kind !== 'task') continue;
    const jump = routeLink ? nav.nodes.get(to.req)! : to;
    const dependency = from.kind === 'task' && to.kind === 'task';
    const hint = text + ' · ' + (v.places.get(jump.kind + '/' + jump.id)?.title ?? jump.id);
    const caption = routeLink ? from.req + ' ' + text : text;
    const w = measure(caption, 12) + 40;
    labels.push({ key: 'to/' + edge, pt, node: jump, priority: dependency ? 101 : routeLink ? 80 : 81, alpha: smooth(.35, .64, z),
      className: 'wn-thread' + (dependency ? ' dependency' : ''), w, h: 30,
      offsets: [[0, 0], [0, -35], [0, 35], [-65, 0], [65, 0], [-35, 60], [35, -64], [-80, 96], [45, 110],
        [0, -92], [0, 92], [0, -128], [0, 129], [0, -166], [0, 166]],
      hint, onClick: () => ui.visit(jump), props: { 'data-go': jump.key },
      content: h('span', null, h('i', { style: { transform: `rotate(${angle}rad)` } }, icon(h, 'arrow', 15)), caption) });
  }
  const placed = labelLayer(ui, labels, buttons, pins, overviewOpen);
  return { buttons, placed, slots };
}
