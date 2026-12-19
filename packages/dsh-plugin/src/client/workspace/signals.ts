import { nextGenChangeKeys } from '@worknerve/contracts/nextgen';
import {
  activityState, changeId, changeLabel, day, iso, keyOf, md, type Row, type Target, type View
} from './data.ts';

export type Due = NonNullable<Row['delivery']>;
export const urgent = (d?: Due) => !!d && d.days <= 2;
export function countdown(d: Due) {
  return d.days < 0 ? '超期 ' + -d.days + ' 天' : d.days === 0 ? '今天到期'
    : d.days === 1 ? '明天到期' : d.days === 2 ? '后天到期' : md(d.date);
}
export function finishLabel(r: Row) {
  const d = r.delivery;
  if (!d || !urgent(d)) return (r.scheduleConflict || r.r.scheduleCoverage === 'unknown' ? '待核 ' : '交付 ') + md(r.r.currentPlan);
  return d.days < 0 ? '交付' + countdown(d) : ['今天', '明天', '后天'][d.days] + '交付';
}
export function shortDocument(title: string, kind: string) {
  const subject = title.split(' · ').at(-1) ?? title;
  if (subject.length <= 9) return subject;
  if (kind === 'design') return '设计文档';
  if (subject.includes('检查单')) return '检查单';
  return kind === 'brief' ? '需求说明' : kind === 'report' ? '报告' : '交付物';
}

export type Reading = {
  key: string; req: string; target: Target; at?: string; day?: string; when?: number;
  title: string; detail: string; complete?: boolean; priority: number;
};

// Only a complete history supports an ordinal or a count of later changes.
export function changeCount(row: Row) {
  const n = row.r.changes.length;
  return !row.scheduleConflict && row.r.scheduleCoverage === 'complete' ? '改期 ' + n + ' 次' : '已知改期 ' + n + ' 条';
}
export function describeChange({ r, scheduleConflict }: Row, index: number) {
  const complete = !scheduleConflict && r.scheduleCoverage === 'complete';
  const after = r.changes.length - index - 1;
  const current = complete && after === 0 && r.changes[index].next === r.currentPlan;
  const ordinal = complete ? '第 ' + (index + 1) + ' 次改期' : '已记录的改期';
  const context = scheduleConflict ? '排期记录有冲突' : !complete ? '排期记录不完整' : after > 0 ? '此后又改期 ' + after + ' 次' : '最近一次改期';
  const commitment = scheduleConflict || r.scheduleCoverage === 'unknown' ? '交付待核' : '当前交付计划';
  return { complete, current, ordinal, context, commitment };
}

// A plan is a date on the business calendar, never a manufactured event time.
export function timelineLocation(v: View, record: Reading, anchor?: 'plan') {
  const { req, target, at, title, detail } = record;
  if (anchor === 'plan' && target.kind === 'change') {
    const row = v.byId.get(req);
    if (!row) return;
    const { r } = row;
    const index = r.changes.findIndex((_, i) => changeId(r, i) === target.id);
    const planDate = r.changes[index]?.next;
    if (!planDate) return;
    const { current, ordinal, commitment } = describeChange(row, index);
    const label = (current ? '当前计划 ' : '当时计划 ') + md(planDate);
    const live = current ? '' : ' · ' + commitment + ' ' + r.currentPlan;
    return { ...record, planDate, when: day(planDate), label: ordinal + ' · ' + label, compact: label,
      hint: req + ' · ' + ordinal + ' · ' + (current ? '当前计划 ' : '当时计划 ') + planDate + live };
  }
  if (record.when == null || !at) return;
  // Preserve the observable difference between a run and its proof
  // (e.g. 17:12:00 and 17:12:05) without adding :00 to every label.
  const clock = v.time(at).slice(11, 19);
  const stamp = clock.endsWith(':00') ? clock.slice(0, 5) : clock;
  const label = stamp + '  ' + (target.kind === 'change' ? detail : title);
  return { ...record, planDate: undefined, label, compact: label,
    hint: req + ' · ' + v.time(at) + ' · ' + title + ' · ' + detail };
}

// A shared document or event has a single reading identity even when it is
// reached through several tasks. Never use the array position of a change
// as its identity; changeId is only a locator inside the present projection.
export function collectReadings(v: View) {
  const byKey = new Map<string, Reading>();
  const byTarget = new Map<string, Reading[]>();
  const byReq = new Map<string, Reading[]>();
  const observed = Date.parse(v.snapshot.observedAt);
  const put = (req: string, target: Target, key: string, at: string | undefined,
    title: string, detail: string, priority: number, complete = false) => {
    if (!v.places.has(keyOf(target)) || (at && Date.parse(at) > observed)) return;
    const record: Reading = { key, req, target: { ...target, req }, title, detail, at, priority, complete,
      day: at ? v.time(at).slice(0, 10) : undefined, when: v.atDay(at) };
    if (!byKey.has(key)) {
      byKey.set(key, record);
      const k = keyOf(target), list = byTarget.get(k) ?? [];
      list.push(record);
      byTarget.set(k, list);
    }
    const list = byReq.get(req) ?? [];
    list.push(record);
    byReq.set(req, list);
  };
  for (const row of v.rows) {
    const { r } = row;
    const keys = nextGenChangeKeys(r);
    r.changes.forEach((c, i) => {
      const key = JSON.stringify(['change', ...keys[i].exact]);
      put(r.id, { kind: 'change', id: changeId(r, i) }, key, c.occurredAt,
        '交付' + changeLabel(c.prior, c.next), md(c.prior) + ' → ' + md(c.next), 8);
    });
    for (const id of row.docs) {
      const d = v.documents.get(id);
      if (!d) continue;
      const prior = v.edges(id).find(e => e.from === id && e.kind === 'supersedes');
      const old = prior && v.documents.get(prior.to);
      put(r.id, { kind: 'document', id }, JSON.stringify(['doc', id, d.version, d.updatedAt]), d.updatedAt,
        shortDocument(d.title, d.kind) + ' ' + (old ? old.version + ' → ' : '') + d.version,
        d.title + (d.text ? '' : ' · 仅版本信息'), old ? 7 : d.text ? 5 : 2);
    }
    for (const e of row.signals) {
      const complete = e.type === 'task-progress' && e.taskStateAtEvent === 'done';
      const retest = e.type === 'test-passed' && e.at && e.environment?.trim() && e.version?.trim()
        && v.testRuns.get(e.objectId ?? '')?.some(run => run.type === 'test-failed' && run.at &&
          run.version === e.version && run.environment === e.environment && Date.parse(run.at) < Date.parse(e.at!));
      const title = complete ? '任务完成' : e.type === 'test-passed' ? (retest ? '复测通过' : '测试通过')
        : e.type === 'test-failed' ? '测试未通过' : e.type === 'blocked' ? '任务受阻' : '工作记录';
      put(r.id, { kind: 'event', id: e.id }, 'event/' + e.id, e.at, title, e.label,
        complete || e.type.startsWith('test-') ? 6 : 4, complete);
    }
    for (const e of row.evs) put(r.id, { kind: 'evidence', id: e.id },
      JSON.stringify(['evidence', e.id, e.version, e.observedAt]), e.observedAt, '验证证据', e.label, 3);
    for (const a of row.acts) put(r.id, { kind: 'activity', id: a.id },
      JSON.stringify(['activity', a.id, a.status, a.at]), a.at, a.agentName + ' · ' + activityState[a.status], a.summary, 1);
  }
  const latest = (a: Reading, b: Reading) => (b.when ?? -Infinity) - (a.when ?? -Infinity)
    || b.priority - a.priority || a.key.localeCompare(b.key);
  for (const list of byReq.values()) list.sort(latest);
  const all = [...byKey.values()].sort(latest);
  const admitted = v.snapshot.unread && new Set(v.snapshot.unread
    .filter(n => n.arrivedIn === undefined || n.arrivedIn === v.snapshot.version).map(keyOf));
  return { byReq, byTarget, byKey, all, observed, admitted, calendar: v.calendar, agenda: v.agenda };
}
export type Readings = ReturnType<typeof collectReadings>;

// Only arrivals inside the newly observed interval get a pulse. Undated
// versions and older backfill stay accessible without a false "just now".
export function changesSince(before: Readings, next: Readings, pending: ReadonlySet<string>) {
  const unread = new Set<string>(), fresh: Reading[] = [];
  for (const record of next.all) {
    // A corrected observation clock can expose old records again. Only
    // receipts admitted for this viewer may animate in the live workspace.
    if (next.admitted && !next.admitted.has(keyOf(record.target))) continue;
    if (pending.has(record.key)) unread.add(record.key);
    else if (record.at && !before.byKey.has(record.key) && Date.parse(record.at) > before.observed) {
      fresh.push(record);
      unread.add(record.key);
    }
  }
  return { unread, fresh };
}

export type SummaryKind = 'overdue' | 'near' | 'nodes' | 'shift' | 'assets' | 'activity' | 'date' | 'away' | 'period';
export type Summary = { kind: SummaryKind; personal?: boolean; date?: string; req?: string; period?: 'week' | 'month' };
type Period = {
  start: string; end: string; dates: string[]; plans: number; nodes: number; events: number; shifts: number; documents: number;
};
export function calendarScope(rows: readonly Row[], readings: Readings) {
  const deliveries = new Map<string, Row[]>();
  const milestones = new Map<string, number>();
  const daily = new Map<string, Reading[]>();
  const shifts: Row[] = [], overdue: Row[] = [], near: Row[] = [], nodes: Row[] = [];
  const unique = new Map<string, Reading>();
  for (const row of rows) {
    const due = row.delivery;
    if (due) {
      const list = deliveries.get(due.date) ?? [];
      list.push(row);
      deliveries.set(due.date, list);
      if (due.state === 'overdue') overdue.push(row);
      else if (urgent(due)) near.push(row);
    }
    if (row.nodes.some(urgent)) nodes.push(row);
    for (const node of row.nodes) milestones.set(node.date, (milestones.get(node.date) ?? 0) + 1);
    if (row.r.changes.length) shifts.push(row);
    for (const item of readings.byReq.get(row.r.id) ?? []) if (!unique.has(item.key)) unique.set(item.key, item);
  }
  const ordered = readings.all.flatMap(a => unique.get(a.key) ?? []);
  const assets = ordered.filter(a => a.target.kind === 'document');
  for (const record of ordered) if (record.day) {
    const list = daily.get(record.day) ?? [];
    list.push(record);
    daily.set(record.day, list);
  }
  // Coarse scales group the very same calendar days. A date-only
  // commitment stays on its agreed date, even across a month/year boundary.
  const week = new Map<string, Period>(), month = new Map<string, Period>();
  const dates = new Set([...deliveries.keys(), ...milestones.keys(), ...daily.keys(), ...readings.calendar.keys(), ...readings.agenda.keys()]);
  for (const date of [...dates].sort()) {
    const time = day(date);
    const monday = time - ((Math.floor(time) + 3) % 7 + 7) % 7;
    function include(index: Map<string, Period>, start: string, end: string) {
      const p: Period = index.get(start) ?? { start, end, dates: [], plans: 0, nodes: 0, events: 0, shifts: 0, documents: 0 };
      p.dates.push(date);
      p.plans += deliveries.get(date)?.length ?? 0;
      p.nodes += milestones.get(date) ?? 0;
      for (const event of daily.get(date) ?? []) {
        p.events++;
        if (event.target.kind === 'change') p.shifts++;
        if (event.target.kind === 'document') p.documents++;
      }
      index.set(start, p);
    }
    include(week, iso(monday), iso(monday + 6));
    const first = date.slice(0, 8) + '01';
    const next = iso(day(first) + 31).slice(0, 8) + '01';
    include(month, first, iso(day(next) - 1));
  }
  return { rows, deliveries, shifts, overdue, near, nodes, ordered, assets, unique, milestones, daily, week, month };
}
export type Scope = ReturnType<typeof calendarScope>;
