import type {
  TimelineEvidenceView,
  TimelineLifecycle,
  TimelineNodeView,
  TimelineRequirementView,
  TimelineRescheduleView,
  WorkbenchTimelineResult
} from '@worknerve/contracts/view';

export type {
  TimelineEvidenceView, TimelineLifecycle, TimelineNodeView, TimelineRequirementView,
  TimelineRescheduleView, WorkbenchTimelineResult
} from '@worknerve/contracts/view';

export type OkTimeline = Extract<WorkbenchTimelineResult, { status: 'ok' }>;
export type Scope = TimelineLifecycle;
export type Density = 'comfortable' | 'compact';
export type Theme = 'light' | 'dark';
export type ViewState =
  | { kind: 'idle' | 'loading' }
  | { kind: 'ready'; data: OkTimeline }
  | { kind: 'unavailable'; revoked?: boolean; reason?: string };

export type AtlasSelection =
  | Readonly<{ kind: 'requirement'; reqId: string; focus?: 'summary' | 'plan' | 'changes' }>
  | Readonly<{ kind: 'node'; reqId: string; nodeId: string }>
  | Readonly<{ kind: 'change'; reqId: string; index: number }>
  | Readonly<{ kind: 'evidence'; reqId: string; evidenceId: string }>;

export type Camera = Readonly<{ pxPerDay: number; scrollX: number }>;

export type Domain = Readonly<{
  startDay: number;
  endDay: number;
  startDate: string;
  endDate: string;
  totalDays: number;
  // True known business date boundaries (without display padding), used to
  // guarantee that default/overview cameras never hide the latest real plan.
  dataMinDay: number;
  dataMaxDay: number;
  dataMinDate: string;
  dataMaxDate: string;
}>;

export const DAY_MS = 86_400_000;
export const MIN_PX_PER_DAY = 24;
export const MAX_PX_PER_DAY = 170;

export const syntheticSchedule: Readonly<Record<string, Readonly<{ date: string; occurredAt: string }>>> = Object.freeze({
  '2026-12-18': Object.freeze({ date: '2026-12-20', occurredAt: '2026-12-15T02:30:00Z' }),
  '2026-12-20': Object.freeze({ date: '2026-12-22', occurredAt: '2026-12-15T06:45:00Z' }),
  '2026-12-22': Object.freeze({ date: '2026-12-24', occurredAt: '2026-12-16T02:30:00Z' }),
  '2026-12-24': Object.freeze({ date: '2026-12-26', occurredAt: '2026-12-16T06:45:00Z' })
});

export function isOkTimeline(value: any): value is OkTimeline {
  return !!value && typeof value === 'object' && value.status === 'ok' &&
    Array.isArray(value.items) && typeof value.version === 'string' &&
    typeof value.businessTimeZone === 'string' && typeof value.coverage === 'string';
}

export function parseDateOnly(date: string): number | undefined {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return undefined;
  const parsed = Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)));
  if (!Number.isFinite(parsed)) return undefined;
  const normalized = new Date(parsed).toISOString().slice(0, 10);
  return normalized === date ? parsed / DAY_MS : undefined;
}

export function dateFromDay(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

export function shortDate(date: string | undefined): string {
  return typeof date === 'string' && date.length >= 10 ? date.slice(5, 10) : '未知';
}

export function monthDayLabel(date: string | undefined): string {
  if (!date || date.length < 10) return '未知日期';
  return Number(date.slice(5, 7)) + '月' + Number(date.slice(8, 10)) + '日';
}

export function fullDateLabel(date: string | undefined): string {
  if (!date || date.length < 10) return '未知';
  return date.slice(0, 4) + '年' + monthDayLabel(date);
}

const weekdayNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function weekdayLabel(date: string): string {
  const day = parseDateOnly(date);
  return day === undefined ? '' : weekdayNames[new Date(day * DAY_MS).getUTCDay()];
}

export function todayInTimeZone(timeZone: string, now = Date.now()): string {
  try {
    const formatted = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(new Date(now));
    if (/^\d{4}-\d{2}-\d{2}$/.test(formatted)) return formatted;
  } catch { /* fall through to UTC */ }
  return new Date(now).toISOString().slice(0, 10);
}

export function businessDateOfInstant(instant: string | undefined, timeZone: string): string | undefined {
  if (typeof instant !== 'string' || Number.isNaN(Date.parse(instant))) return undefined;
  try {
    const formatted = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(new Date(instant));
    return /^\d{4}-\d{2}-\d{2}$/.test(formatted) ? formatted : undefined;
  } catch {
    return new Date(instant).toISOString().slice(0, 10);
  }
}

export function daysBetween(from: string | undefined, to: string | undefined): number | undefined {
  if (!from || !to) return undefined;
  const a = parseDateOnly(from);
  const b = parseDateOnly(to);
  if (a === undefined || b === undefined) return undefined;
  return b - a;
}

export function signedDays(days: number): string {
  return (days > 0 ? '+' : '') + String(days) + ' 天';
}

// Conservative local width estimate for canvas label collision/clamping. It is
// only layout geometry (not business data); actual text is always rendered by
// DOM so fonts remain accessible and selectable by the browser.
export function estimateTextWidth(text: string, fontSize = 11): number {
  let units = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code >= 0x2e80) units += 1.02; // CJK / full-width glyphs
    else if (char === ' ') units += 0.32;
    else if ('ilI1.,:;|·→'.includes(char)) units += 0.34;
    else if ('mwMW@'.includes(char)) units += 0.86;
    else units += 0.58;
  }
  return Math.ceil(units * fontSize);
}

export function isWeekend(date: string): boolean {
  const day = parseDateOnly(date);
  if (day === undefined) return false;
  const weekday = new Date(day * DAY_MS).getUTCDay();
  return weekday === 0 || weekday === 6;
}

export function addDays(date: string, delta: number): string {
  const day = parseDateOnly(date);
  return day === undefined ? date : dateFromDay(day + delta);
}

function collectDomainDates(items: readonly TimelineRequirementView[], timeZone: string, today: string): number[] {
  const dates: number[] = [];
  const add = (date: string | undefined) => {
    const day = date ? parseDateOnly(date) : undefined;
    if (day !== undefined) dates.push(day);
  };
  for (const item of items) {
    add(item.schedule.original);
    add(item.schedule.current);
    for (const node of item.nodes) add(node.plannedDate);
    add(item.nextNode?.plannedDate);
    for (const change of item.schedule.changes) {
      add(change.prior);
      add(change.next);
      add(businessDateOfInstant(change.occurredAt, timeZone));
      add(businessDateOfInstant(change.basis?.observedAt, timeZone));
    }
    for (const evidence of item.evidence) add(businessDateOfInstant(evidence.observedAt, timeZone));
  }
  if (dates.length === 0) {
    const center = parseDateOnly(today) ?? 0;
    return [center - 3, center + 3];
  }
  return dates;
}

export function buildDomain(items: readonly TimelineRequirementView[], timeZone: string, today: string): Domain {
  const dates = collectDomainDates(items, timeZone, today);
  const rawMin = Math.min(...dates);
  const rawMax = Math.max(...dates);
  const paddedMin = rawMin - 2;
  const paddedMax = Math.max(rawMax + 2, paddedMin + 6);
  return Object.freeze({
    startDay: paddedMin,
    endDay: paddedMax,
    startDate: dateFromDay(paddedMin),
    endDate: dateFromDay(paddedMax),
    totalDays: paddedMax - paddedMin + 1,
    dataMinDay: rawMin,
    dataMaxDay: rawMax,
    dataMinDate: dateFromDay(rawMin),
    dataMaxDate: dateFromDay(rawMax)
  });
}

export function contentWidth(domain: Domain, pxPerDay: number): number {
  return domain.totalDays * pxPerDay;
}

export function clampScroll(scrollX: number, pxPerDay: number, domain: Domain, plotWidth: number): number {
  const maxScroll = Math.max(0, contentWidth(domain, pxPerDay) - plotWidth);
  return Math.max(0, Math.min(maxScroll, Number.isFinite(scrollX) ? scrollX : 0));
}

export function xForDay(day: number, pxPerDay: number, domain: Domain, scrollX: number, anchor = 0.5): number {
  return (day - domain.startDay + anchor) * pxPerDay - scrollX;
}

export function xForDate(date: string | undefined, pxPerDay: number, domain: Domain, scrollX: number, anchor = 0.5): number | undefined {
  const day = date ? parseDateOnly(date) : undefined;
  if (day === undefined) return undefined;
  return xForDay(day, pxPerDay, domain, scrollX, anchor);
}

export function scrollForToday(today: string, pxPerDay: number, plotWidth: number, domain: Domain): number {
  const day = parseDateOnly(today);
  if (day === undefined) return 0;
  // ~50% keeps today near the Atlas 54% preference while leaving the real
  // R-101 current-plan node and its full label visible at DSH-embedded widths.
  return clampScroll((day - domain.startDay + 0.5) * pxPerDay - plotWidth * 0.50, pxPerDay, domain, plotWidth);
}

export function defaultCamera(plotWidth: number, domain: Domain, today: string): Camera {
  const fit = plotWidth / Math.max(1, domain.totalDays);
  // Atlas 4.5.6 default preference: max(fit, min(76, max(60, plotRoom / 17))).
  const pxPerDay = Math.max(fit, Math.min(76, Math.max(60, plotWidth / 17)));
  const preferred = Object.freeze({
    pxPerDay: Math.max(MIN_PX_PER_DAY, Math.min(MAX_PX_PER_DAY, pxPerDay)),
    scrollX: scrollForToday(today, pxPerDay, plotWidth, domain)
  });
  // If the preferred today-centred camera would leave the latest known plan
  // boundary outside the plot (e.g. after several reschedules), fall back to
  // the all-real-dates fit instead of showing a partial edge.
  return coversKnownBoundaries(preferred, domain, plotWidth) ? preferred : fitCamera(plotWidth, domain, today);
}

export function fitCamera(plotWidth: number, domain: Domain, today = ''): Camera {
  const pxPerDay = Math.max(MIN_PX_PER_DAY, Math.min(MAX_PX_PER_DAY, plotWidth / Math.max(1, domain.totalDays)));
  return Object.freeze({ pxPerDay, scrollX: 0 });
}

export function coversKnownBoundaries(camera: Camera, domain: Domain, plotWidth: number, margin = 0): boolean {
  const first = xForDay(domain.dataMinDay, camera.pxPerDay, domain, camera.scrollX);
  const last = xForDay(domain.dataMaxDay, camera.pxPerDay, domain, camera.scrollX);
  return first >= margin && last <= plotWidth - margin && first <= last;
}

// Camera used while an inline Inspector is open in an embedded DSH main panel:
// cover every real known plan/reschedule boundary with side breathing room,
// cap the overview density at 34 px/day for readable labels, and let the axis
// plus flags carry dates when density is too low for full node labels.
export function inspectorInlineCamera(plotWidth: number, domain: Domain, _today: string): Camera {
  const fit = plotWidth / Math.max(1, domain.totalDays);
  const span = Math.max(1, domain.dataMaxDay - domain.dataMinDay);
  const margin = Math.min(40, plotWidth * 0.08);
  const fitRealBoundaries = (plotWidth - margin * 2) / span;
  const overviewPx = Math.min(34, fitRealBoundaries);
  const pxPerDay = Math.max(MIN_PX_PER_DAY, Math.min(MAX_PX_PER_DAY, Math.max(fit, overviewPx)));
  if (pxPerDay >= 30) {
    // Readable overview density (for example two reschedules): keep 34 px/day
    // and right-align the padding boundary; all real nodes/flags still fit.
    return Object.freeze({
      pxPerDay,
      scrollX: clampScroll(contentWidth(domain, pxPerDay) - plotWidth, pxPerDay, domain, plotWidth)
    });
  }
  // Extremely dense overview (long real range such as four reschedules): reduce
  // density enough to cover the full real data span with breathing room on both sides.
  const dataMinX = xForDay(domain.dataMinDay, pxPerDay, domain, 0);
  const dataMaxX = xForDay(domain.dataMaxDay, pxPerDay, domain, 0);
  const desired = (dataMinX + dataMaxX) / 2 - plotWidth / 2;
  const coverScroll = Math.max(0, dataMaxX - (plotWidth - margin));
  const minScroll = Math.min(coverScroll, Math.max(0, dataMinX - margin));
  const centered = Math.max(minScroll, Math.min(coverScroll, desired));
  return Object.freeze({
    pxPerDay,
    scrollX: clampScroll(centered, pxPerDay, domain, plotWidth)
  });
}

export function zoomCamera(
  camera: Camera, anchorX: number, targetPxPerDay: number, domain: Domain, plotWidth: number
): Camera {
  const nextPx = Math.max(MIN_PX_PER_DAY, Math.min(MAX_PX_PER_DAY, targetPxPerDay));
  const timeAtAnchor = (camera.scrollX + Math.max(0, anchorX)) / camera.pxPerDay;
  return Object.freeze({
    pxPerDay: nextPx,
    scrollX: clampScroll(timeAtAnchor * nextPx - Math.max(0, anchorX), nextPx, domain, plotWidth)
  });
}

export function panCamera(camera: Camera, deltaPx: number, domain: Domain, plotWidth: number): Camera {
  return Object.freeze({
    pxPerDay: camera.pxPerDay,
    scrollX: clampScroll(camera.scrollX + deltaPx, camera.pxPerDay, domain, plotWidth)
  });
}

export type AxisTick = Readonly<{ day: number; date: string; x: number; kind: 'day' | 'week' | 'month' }>;
export type MonthMarker = Readonly<{ key: string; label: string; x: number }>;

export function axisTicks(domain: Domain, pxPerDay: number, scrollX: number): readonly AxisTick[] {
  const step = pxPerDay >= 46 ? 1 : pxPerDay >= 28 ? 2 : pxPerDay >= 16 ? 3 : pxPerDay >= 8 ? 7 : 14;
  const ticks: AxisTick[] = [];
  for (let day = domain.startDay; day <= domain.endDay; day += 1) {
    const date = dateFromDay(day);
    const dayNumber = day - domain.startDay + 1;
    const knownBoundary = day === domain.dataMinDay || day === domain.dataMaxDay;
    if (step > 1 && dayNumber !== 1 && dayNumber !== domain.totalDays && dayNumber % step !== 0 && !knownBoundary) continue;
    ticks.push(Object.freeze({
      day, date, x: xForDay(day, pxPerDay, domain, scrollX),
      kind: step === 1 && new Date(day * DAY_MS).getUTCDay() === 1 ? 'week' : 'day'
    }));
  }
  return ticks;
}

export function monthMarkers(domain: Domain, pxPerDay: number, scrollX: number): readonly MonthMarker[] {
  const markers: MonthMarker[] = [];
  for (let day = domain.startDay; day <= domain.endDay; day += 1) {
    const date = dateFromDay(day);
    if (day === domain.startDay || date.endsWith('-01')) {
      markers.push(Object.freeze({
        key: date.slice(0, 7) + (day === domain.startDay ? '-' + date : ''),
        label: Number(date.slice(5, 7)) + '月 · ' + date.slice(0, 4),
        x: xForDay(day, pxPerDay, domain, scrollX, 0.08)
      }));
    }
  }
  return markers;
}

export function nodeStateLabel(state: string | undefined): string {
  switch (state) {
    case 'done': return '已完成';
    case 'current': return '当前阶段';
    case 'next': return '下一节点';
    case 'later': return '后续阶段';
    default: return '状态未知';
  }
}

export function lifecycleLabel(lifecycle: TimelineLifecycle): string {
  return lifecycle === 'completed' ? '已完成' : '进行中';
}

export function currentPhase(item: TimelineRequirementView): TimelineNodeView | undefined {
  return item.nodes.find(node => node.state === 'current');
}

export function nextNodeCopy(item: TimelineRequirementView, today: string): Readonly<{
  label: string; date?: string; days?: number; primary: string; detail: string; tone: 'normal' | 'soon' | 'today' | 'late' | 'unknown' | 'done';
}> {
  if (item.lifecycle === 'completed') return { label: '已完成', primary: '已归档', detail: '历史需求', tone: 'done' };
  const next = item.nextNode;
  if (!next) return { label: '下一节点未明确', primary: '—', detail: '来源未明确，不猜测', tone: 'unknown' };
  const date = next.plannedDate;
  if (!date) return { label: next.label, primary: '待排期', detail: '计划日期未知', tone: 'unknown' };
  const days = daysBetween(today, date);
  if (days === undefined) return { label: next.label, primary: '日期未知', detail: date, tone: 'unknown' };
  if (days < 0) return { label: next.label, primary: '逾期 ' + String(Math.abs(days)) + ' 天', detail: date, tone: 'late', days };
  if (days === 0) return { label: next.label, primary: '今天', detail: date, tone: 'today', days };
  if (days <= 3) return { label: next.label, primary: '剩 ' + String(days) + ' 天', detail: date, tone: 'soon', days };
  return { label: next.label, primary: '剩 ' + String(days) + ' 天', detail: date, tone: 'normal', days };
}

export function nextSyntheticUpdate(item: TimelineRequirementView | undefined) {
  return item ? syntheticSchedule[item.schedule.current] : undefined;
}

export function latestChange(item: TimelineRequirementView): Readonly<{ change: TimelineRescheduleView; index: number }> | undefined {
  const index = item.schedule.changes.length - 1;
  return index >= 0 ? { change: item.schedule.changes[index], index } : undefined;
}

export function sourceBasisText(basis: NonNullable<TimelineRescheduleView['basis']>): string {
  return [
    basis.id,
    basis.source ? '来源 ' + basis.source : '来源未知',
    basis.version !== undefined ? '版本 ' + basis.version : '版本未知'
  ].join(' · ');
}

export function evidenceById(item: TimelineRequirementView, id: string): TimelineEvidenceView | undefined {
  return item.evidence.find(evidence => evidence.id === id);
}

export function nodeById(item: TimelineRequirementView, id: string): TimelineNodeView | undefined {
  return item.nodes.find(node => node.id === id);
}

export function summaryFor(items: readonly TimelineRequirementView[], coverage: string, scope: Scope = 'active'): ReadonlyArray<Readonly<{ key: string; label: string; tone?: string }>> {
  let rescheduled = 0;
  let changes = 0;
  let evidence = 0;
  let knownNext = 0;
  for (const item of items) {
    if (item.schedule.rescheduled) rescheduled += 1;
    changes += item.schedule.changes.length;
    evidence += item.evidence.length;
    if (item.nextNode?.plannedDate) knownNext += 1;
  }
  const summary: { key: string; label: string; tone?: string }[] = [
    scope === 'completed'
      ? { key: 'completed', label: items.length + ' 项已完成（历史）' }
      : { key: 'active', label: items.length + ' 项未归档' }
  ];
  if (rescheduled > 0) summary.push({ key: 'rescheduled', label: rescheduled + ' 项已改期', tone: 'accent' });
  if (changes > 0) summary.push({ key: 'changes', label: changes + ' 次计划变更', tone: 'accent' });
  if (knownNext > 0) summary.push({ key: 'next', label: knownNext + ' 个下一节点' });
  if (evidence > 0) summary.push({ key: 'evidence', label: evidence + ' 项获准证据' });
  summary.push({
    key: 'coverage',
    label: coverage === 'complete' ? '覆盖完整'
      : coverage === 'partial' ? '覆盖不完整' : '覆盖未知',
    tone: coverage === 'complete' ? undefined : 'warning'
  });
  return summary;
}
