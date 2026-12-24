import { dateOf, day, md, type Phase, type View } from './data.ts';
import { msg } from '../i18n/locale.ts';
import { intervalLabel, phaseIntervals, type WorkInterval } from './workIntervals.ts';

export type PhaseBand = WorkInterval & { kind: 'plan' | 'actual' | 'tasks' };
type Endpoint = NonNullable<Phase['plannedWindow']>;

// Project instants in the reader's zone and keep civil dates in their own
// calendar cells. Never use a phase date or its neighbor to close a window.
function windowTime(v: View, input: Endpoint | undefined, kind: 'plan' | 'actual') {
  if (!input) return;
  const { start, end } = input;
  const civil = start.length === 10;
  const at = (s: string) => civil ? day(s) - .5 : v.atDay(s)!;
  const from = at(start);
  const to = end && (at(end) + (civil ? 1 : 0));
  const stamp = (s: string) => civil ? md(s) : v.time(s).slice(5,16).replace('-', '/');
  // During a repeated wall-clock hour the two instants can be ordered
  // without being drawable left-to-right. Keep both original stamps.
  const band: PhaseBand | undefined = to && to > from ? {
    kind, from, to, planned: kind === 'plan', precision: civil ? 'day' : 'minute',
    ...(!civil && { elapsedMinutes: (Date.parse(end!) - Date.parse(start)) / 60000 })
  } : undefined;
  return { from, band, start: stamp(start), end: end && stamp(end), source: input };
}

export function phaseTime(v: View, p: Phase) {
  const plan = windowTime(v, p.plannedWindow, 'plan');
  const actual = windowTime(v, p.actualWindow, 'actual');
  const coverage: PhaseBand[] = phaseIntervals(v, p).map(span => ({ ...span, kind: 'tasks' }));
  // Prefer execution. Preserve disjoint task runs if no stage span exists.
  const primary = actual?.band ?? plan?.band;
  const bands = primary ? [primary] : coverage;
  const limits = [plan?.from, plan?.band?.to, actual?.from, actual?.band?.to,
    ...coverage.flatMap(s => [s.from, s.to])].filter((n): n is number => n != null);
  const center = bands.length ? (bands[0].from + bands.at(-1)!.to) / 2 : actual?.from ?? plan?.from;
  // A source date is centred in its day, never at midnight or at the
  // synthetic end of a bar. Only the same civil end date of the same
  // source duplicates the painted range. Keep minute evidence separate.
  const date = dateOf(p);
  const kind: 'actual' | 'plan' = p.actualDate ? 'actual' : 'plan';
  const milestone = date ? {
    date, kind, at: day(date),
    repeated: primary?.precision === 'day' && primary.to === day(date) + .5 && (kind === 'actual' ? actual : plan)?.source.end === date
  } : undefined;
  return { plan, actual, coverage, bands, limits, center, milestone };
}
export type PhaseTime = ReturnType<typeof phaseTime>;

export function windowLabel(time: PhaseTime['actual']) {
  if (!time) return '';
  if (time.band) return intervalLabel({ ...time.band, planned: false });
  if (!time.end) return time.start + ' · ' + msg('结束未知');
  return time.source.start + ' – ' + time.source.end;
}

export function phaseLabels(t: PhaseTime) {
  const plan = t.plan && (t.plan.end ? msg('阶段计划') : msg('计划开始')) + ' ' + windowLabel(t.plan);
  const actual = t.actual && (t.actual.end ? msg('实际执行') : msg('实际开始')) + ' ' + windowLabel(t.actual);
  const tasks = t.coverage.length ? msg('任务覆盖') + ' ' + t.coverage.map(intervalLabel).join(' / ') : '';
  return { plan, actual, tasks };
}

export function phaseSummary(p: Phase, t: PhaseTime) {
  const { plan, actual, tasks } = phaseLabels(t);
  const milestone = p.actualDate ? msg('实际日期') + ' ' + md(p.actualDate)
    : p.plannedDate ? msg('计划日期') + ' ' + md(p.plannedDate) : '';
  const caption = (t.actual?.band && actual) || (t.plan?.band && plan) || actual || plan || tasks || milestone || msg('日期未知');
  const baseline = p.actualDate && p.plannedDate && p.actualDate !== p.plannedDate ? msg('计划日期') + ' ' + md(p.plannedDate) : '';
  const detail = [plan, actual, tasks, baseline, milestone].filter(Boolean).join(' · ') || msg('日期未知');
  return { caption, detail };
}
