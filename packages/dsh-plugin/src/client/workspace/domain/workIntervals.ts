import { dayCount, msg } from '../i18n/locale.ts';
import { dateOf, day, iso, md, type Phase, type Task, type View } from './data.ts';

// Measured at the source's precision. [from, to) is either an observed
// interval or the calendar dates touched, never an inferred hour of completion.
export type WorkInterval = {
  from: number; to: number; planned: boolean; precision: 'minute' | 'day'; elapsedMinutes?: number;
};

export function taskInterval(v: View, t: Task): WorkInterval | undefined {
  const started = v.eventsByTask.get(t.id)?.at;
  const from = v.atDay(started);
  if (!started || from == null) return;
  const date = dateOf(t);
  const completed = t.state === 'done' && (v.taskHistory.get(t.id) ?? []).find(e =>
    e.type === 'completed' && !!e.at && Date.parse(e.at) >= Date.parse(started)
    && (!t.actualDate || v.businessDate(e.at) === t.actualDate));
  if (completed && completed.at) {
    const to = v.atDay(completed.at)!;
    // A repeated local time during a clock change cannot be drawn backwards.
    const elapsedMinutes = (Date.parse(completed.at) - Date.parse(started)) / 60000;
    return to > from ? { from, to, planned: false, precision: 'minute', elapsedMinutes } : undefined;
  }
  if (!date || t.state === 'cancelled') return;
  const to = day(date) + .5;
  if (to <= from) return;
  return { from: Math.floor(from), to, planned: !t.actualDate, precision: 'day' };
}

export function phaseIntervals(v: View, phase: Phase): WorkInterval[] {
  const spans = phase.tasks.map(task => taskInterval(v, task))
    .filter((s): s is WorkInterval => !!s).sort((a, b) => a.from - b.from);
  const result: WorkInterval[] = [];
  for (const span of spans) {
    const prev = result.at(-1);
    if (!prev || span.from > prev.to) result.push({ ...span });
    else {
      prev.to = Math.max(prev.to, span.to);
      delete prev.elapsedMinutes;
      prev.planned ||= span.planned;
      if (span.precision === 'day') prev.precision = 'day';
    }
  }
  return result;
}

export function durationLabel(span: WorkInterval) {
  const minutes = span.elapsedMinutes;
  if (minutes !== undefined) {
    if (minutes < 1) return msg('不足 1 分钟');
    if (minutes < 60 || minutes % 60) return Math.round(minutes) + msg(' 分钟');
    return minutes / 60 + msg(' 小时');
  }
  if (span.precision === 'day') return dayCount(Math.ceil(span.to) - Math.floor(span.from));
}

function wall(n: number) {
  const minutes = Math.floor((n - Math.floor(n)) * 1440 + 1e-6);
  return String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0');
}
export function intervalLabel(span: WorkInterval) {
  const { from, to, precision, planned } = span;
  const a = iso(from), b = iso(precision === 'day' ? Math.ceil(to) - 1 : to);
  const end = a.slice(0, 4) === b.slice(0, 4) ? md(b) : b;
  if (precision === 'minute') return md(a) + ' ' + wall(from) + ' – ' + (a === b ? '' : end + ' ') + wall(to);
  return md(a) + (a === b ? msg(' · 1 天') : ' – ' + end) + (planned ? msg(' · 含计划') : '');
}
