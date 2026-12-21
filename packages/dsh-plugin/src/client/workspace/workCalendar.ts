import { md, type View } from './data.ts';
import type { Scope } from './signals.ts';
import { icon, type UI } from './ui.ts';

export function dateSource(v: View, date: string) {
  const c = v.snapshot.workCalendar;
  if (!c) return '';
  if (c.state === 'unavailable') return '工作日历暂不可用，休假与补班待确认。';
  if (date < c.from || date > c.through) return '超出日历订阅范围，休假与补班待确认。';
  return c.label + ' · ' + v.time(c.observedAt) + ' 更新 · ' + v.displayZone;
}

export function calendarConnection({ h, v, summary }: UI, scope: Scope, waiting: boolean, simulate: () => void) {
  const c = v.snapshot.workCalendar;
  if (!c) return null;
  if (c.state === 'unavailable') return h('div', { className: 'wn-calendar-source', role: 'status' },
    h('strong', null, '工作日历暂不可用'), h('div', null, '休假与补班待确认。交付计划仍按业务来源显示。'));
  const nextWorkday = c.days.find(d => d.kind === 'workday' && d.date >= v.today);
  const holidays = c.days.filter(d => d.kind === 'holiday' && d.date >= v.today);
  const impact = holidays.flatMap(d => {
    const plans = scope.deliveries.get(d.date)?.length ?? 0, nodes = scope.milestones.get(d.date) ?? 0;
    if (!plans && !nodes) return [];
    const count = [plans && plans + ' 项交付', nodes && nodes + ' 个节点'].filter(Boolean).join('、');
    return [h('button', { type: 'button', key: d.date, 'data-calendar-impact': d.date,
      onClick: () => summary({ kind: 'date', date: d.date }) },
      h('span', null, md(d.date), ' ', d.label, ' · ', count), icon(h, 'chevron-right', 16))];
  });
  return h('div', { className: 'wn-calendar-source', 'data-calendar-source': c.revision },
    h('div', null, h('strong', null, c.label), ' · 已订阅'),
    h('time', { dateTime: c.observedAt }, v.time(c.observedAt), ' 更新 · ', v.displayZone, ' · 日程按 ', c.businessTimeZone),
    h('div', null, c.from, ' 至 ', c.through),
    impact.length > 0 && h('div', { className: 'wn-affected-days' }, impact),
    h('div', { role: 'status' }, nextWorkday && (md(nextWorkday.date) + ' ' + nextWorkday.label + '。'),
      impact.length ? '休息日交付不自动顺延。' : ''),
    v.viewer?.binding === 'synthetic-demo' && v.viewer.calendarSimulation && c.revision === 1 && h('button', { type: 'button', className: 'wn-primary', disabled: waiting,
      onClick: simulate }, '模拟调休通知'));
}
