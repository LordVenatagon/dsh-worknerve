import { msg, term } from './locale.ts';
import { phaseState } from './data.ts';
import { calendarMarksFit, clamp, ownsDate, unit, type Route, type Stop } from './geometry.ts';
import { phaseSummary, type PhaseBand } from './phaseTime.ts';
import { captionWidth } from './rail.ts';
import { durationLabel, intervalLabel } from './workIntervals.ts';
import type { UI } from './ui.ts';

type Project = (x: number) => number;
type Band = {
  stage: Stop; span: PhaseBand; start: number; end: number; left: number; right: number;
  origin: number; hit: number; lane: number; lanes: number;
};

// Assign lanes from time alone. A larger touch target must never turn two
// consecutive stages into what looks like parallel work.
export function projectBands(stages: Stop[], x: Project, width: number, target: number): Band[] {
  const bands = stages.flatMap(stage => stage.timing.bands.flatMap(span => {
    const start = x(span.from * unit), end = x(span.to * unit);
    const left = Math.max(0, start), right = Math.min(width, end);
    // Do not leave a phantom target for a clipped sliver past the last
    // addressable pixel. Keep complete subpixel intervals on the map.
    if (right <= left || (start < 0 || end > width) && right - left < 1) return [];
    return [{ stage, span, start, end, left, right, origin: left, hit: right - left, lane: 0, lanes: 1 }];
  })).sort((a,b) => a.start - b.start);
  let first = 0, right = -Infinity, low = 0;
  const ends: number[] = [];
  const flush = (end: number) => {
    if (first === end) return;
    // Outside this set of parallel intervals, the next item may use the
    // entire row height. Share the gap across all lanes before expanding.
    const high = end === bands.length ? width : (right + bands[end].left) / 2;
    const tracks: Band[][] = [];
    const now = bands.slice(first, end).find(b => b.stage.source.state === 'current')?.lane ?? 0;
    for (; first < end; first++) {
      const b = bands[first];
      b.lanes = ends.length;
      if (b.lane === now) b.lane = 0;
      else if (!b.lane) b.lane = now;
      (tracks[b.lane] ??= []).push(b);
    }
    for (const track of tracks) expandHits(track, target, low, high);
    low = high;
    ends.length = 0;
  };
  for (const [index, band] of bands.entries()) {
    if (band.left >= right) flush(index);
    const free = ends.findIndex(edge => edge <= band.left);
    band.lane = free < 0 ? ends.length : free;
    ends[band.lane] = band.right;
    right = Math.max(right, band.right);
  }
  flush(bands.length);
  return bands;
}

// Only transparent targets grow. Share the space between close neighbors.
function expandHits(track: Band[], target: number, start: number, end: number) {
  for (const [i, b] of track.entries()) {
    if (b.hit >= target) continue;
    const prev = track[i - 1], next = track[i + 1];
    const low = prev ? (prev.right + b.left) / 2 : start;
    const high = next ? (next.left + b.right) / 2 : end;
    b.hit = Math.min(target, high - low);
    b.origin = clamp((b.left + b.right - b.hit) / 2, Math.max(low, b.right - b.hit), Math.min(high - b.hit, b.left));
  }
}

export function phaseHint(route: Route, stage: Stop) {
  return [route.row.r.title, stage.source.title, term(phaseState[stage.source.state]),
    phaseSummary(stage.source, stage.timing).detail].join(' · ');
}

type Mode = 'map' | 'requirement' | 'focus';
export function phaseRibbon(ui: UI, route: Route, stages: Stop[], mode: Mode, x: Project, y: number,
  activate: (stage: Stop) => void) {
  const { h, nav } = ui;
  const width = nav.d.width, overview = mode === 'map', focus = mode === 'focus';
  const compact = overview && nav.c.z < .52;
  const bands = projectBands(stages, x, width, nav.handset ? 38 : 28);
  const reserved: { x: number; y: number; w: number; h: number; reserved: true }[] = [];
  const named = new Set<Stop>(), marked = new Set<Stop>();
  const short: { s: Stop; x: number; y: number; duration: string; hint: string }[] = [];
  const targets = bands.map(({ stage: s, span, start, end, left, right, origin, hit, lane, lanes }) => {
    const hint = phaseHint(route, s);
    const length = right - left;
    const inline = overview && nav.inlineRows;
    const available = compact ? 12 : inline ? 28 : overview ? 44 : focus ? 36 : 56;
    const height = Math.min(compact ? 8 : overview ? 29 : 32, available / lanes);
    const offset = overview && !inline ? (lane % 2 ? 1 : -1) * Math.ceil(lane / 2) : lane - (lanes - 1) / 2;
    const top = y + offset * height;
    const at = x(s.x);
    reserved.push({ x: origin + hit / 2, y: top, w: hit, h: height - 3, reserved: true });
    const tick = !!s.date && ownsDate(s, focus ? s : undefined) && at >= left && at < right;
    if (tick) marked.add(s);
    const duration = durationLabel(span) ?? '';
    const name = s.source.title;
    const room = length - (tick ? 10 : 0);
    const canWrite = height >= 19 && !compact;
    const titleWidth = captionWidth(name, 14);
    const showName = canWrite && !named.has(s) && room >= titleWidth;
    if (showName) named.add(s);
    const detail = span.kind === 'tasks' ? msg('任务覆盖') + ' · ' + duration : duration;
    const caption = canWrite && room >= (showName ? titleWidth : 0) + captionWidth(detail, 12)
      && (showName || length >= 42) ? detail : '';
    if (!showName && !caption && duration && end - start < 66 && !compact && !nav.inlineRows && overview) {
      short.push({ s, x: (left + right) / 2, y: top, duration, hint });
    }
    return h('button', { key: 'range/' + s.id + '/' + span.from, type: 'button', className: 'wn-interval',
      'data-ribbon': mode, 'data-ink': route.row.hue, 'data-stage-span': s.id, 'data-place': s.id,
      'data-phase': tick || !s.date ? s.id : undefined, 'data-stage-start': span.from, 'data-stage-end': span.to,
      'data-label': overview && !nav.inlineRows && showName ? s.id : undefined, 'data-source': span.kind,
      'data-precision': span.precision, 'data-planned': span.planned, 'data-small': compact,
      'data-state': s.source.state, 'data-left': start < 0, 'data-right': end > width, title: hint, 'aria-label': hint,
      style: { top, left: origin, width: hit, height: lanes > 1 ? height : compact ? Math.min(23, 144 * nav.c.z) : 32 },
      onClick: () => activate(s) },
      h('span', { style: { left: left - origin, width: length, height: Math.max(2, height - (compact ? 0 : 3)) } },
        (showName || caption) && h('b', null, showName && h('strong', null, name), caption && h('small', null, caption)),
        tick && h('i', { 'data-band-tick': s.id, 'data-pin': s.id, 'aria-hidden': true, style: { left: at - left } })));
  });
  return { targets, named, marked, short, reserved };
}

/** A missing end gets a bracket at the known start, never a projection
 * through today. Omit adjacent milestones from the selected phase header. */
export function phaseReferences(ui: UI, route: Route, stages: Stop[], x: Project, y: number,
  marked: Set<Stop>, focus: boolean, activate: (s: Stop) => void, startsOnly = false) {
  const { h, nav } = ui;
  const width = nav.d.width;
  return stages.flatMap(s => {
    if (startsOnly && ![s.timing.plan, s.timing.actual].some(t => t && !t.end)) return [];
    if (startsOnly && !calendarMarksFit(nav.c) && s.timing.bands.length) return [];
    const hint = phaseHint(route, s);
    const entry = (left: number, kind: 'actual' | 'plan' | 'date') => {
      if (left < 0 || left > width) return null;
      const date = kind === 'date';
      return h('button', { key: kind + '/' + s.id, type: 'button', className: 'wn-stage-mark',
        style: { left, top: y }, 'data-place': s.id, 'data-ink': route.row.hue, 'data-pin': date ? s.id : undefined,
        'data-stage-open': date ? undefined : s.id, 'data-source': kind, 'data-overlay': !date && !!s.timing.bands.length,
        'data-phase': date ? s.id : undefined, title: hint, 'aria-label': hint,
        onClick: () => activate(s) }, h('i', { 'aria-hidden': true }));
    };
    return [
      !startsOnly && s.date && !marked.has(s) && ownsDate(s, focus ? s : undefined) && entry(x(s.x), 'date'),
      ...(['plan','actual'] as const).map(kind => {
        const time = s.timing[kind];
        return time && !time.end && entry(x(time.from * unit), kind);
      })
    ];
  });
}

// A second track preserves planned vs executed dates and task coverage.
// Never widen the selected phase or join gaps between separate task runs.
export function comparisons(ui: UI, stage: Stop, x: Project, y: number) {
  const { h, nav } = ui;
  const { plan, actual, coverage } = stage.timing;
  const primary = actual?.band ?? plan?.band;
  if (!primary) return null;
  const alternative = plan?.band && actual?.band && (plan.band.from !== primary.from || plan.band.to !== primary.to);
  const spans = [...(alternative ? [plan!.band!] : []), ...coverage.filter(s => s.from !== primary.from || s.to !== primary.to)];
  return spans.map(span => {
    const left = Math.max(0, x(span.from * unit)), right = Math.min(nav.d.width, x(span.to * unit));
    if (right <= left) return null;
    const label = span.kind === 'tasks' ? msg('任务覆盖') : msg('阶段计划');
    const detail = label + ' ' + intervalLabel(span.kind === 'tasks' ? span : { ...span, planned: false });
    const width = right - left;
    const text = width > captionWidth(detail, 12) + 32 ? detail : width > captionWidth(label) ? label : '';
    return h('button', { key: span.kind + '/' + span.from, type: 'button', className: 'wn-compare-span',
      title: detail, 'aria-label': detail, 'data-source': span.kind, 'data-place': stage.id,
      'data-planned': span.planned, 'data-comparison': stage.id, onClick: () => ui.open(stage),
      style: { left, width, top: y + (alternative && span.kind === 'tasks' ? 22 : 0) } },
      text && h('span', null, text));
  });
}
