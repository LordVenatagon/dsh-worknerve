import {
  activityState, changeId, changeLabel, keyOf, md, type Row, type Target, type View
} from './data.ts';

export type Due = NonNullable<Row['delivery']>;
export const urgent = (d?: Due) => !!d && d.days <= 2;
export function countdown(d: Due) {
  return d.days < 0 ? '超期 ' + -d.days + ' 天' : d.days === 0 ? '今天到期'
    : d.days === 1 ? '明天到期' : d.days === 2 ? '后天到期' : md(d.date);
}
export function finishLabel(r: Row) {
  const d = r.delivery;
  if (!d || !urgent(d)) return (r.r.scheduleCoverage === 'unknown' ? '待核 ' : '交付 ') + md(r.r.currentPlan);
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
    r.changes.forEach((c, i) => {
      const key = JSON.stringify(['change', r.id, c.basis?.id, c.occurredAt, c.prior, c.next]);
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
      const complete = e.type === 'task-progress' && v.tasks.get(e.objectId ?? '')?.state === 'done';
      const title = complete ? '任务完成' : e.type === 'test-passed' ? '复测通过'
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
  return { byReq, byTarget, byKey, all, observed };
}
export type Readings = ReturnType<typeof collectReadings>;

// Only arrivals inside the newly observed interval get a pulse. Undated
// versions and older backfill stay accessible without a false "just now".
export function changesSince(before: Readings, next: Readings, pending: ReadonlySet<string>) {
  const unread = new Set<string>(), fresh: Reading[] = [];
  for (const record of next.all) {
    if (pending.has(record.key)) unread.add(record.key);
    else if (record.at && !before.byKey.has(record.key) && Date.parse(record.at) > before.observed) {
      fresh.push(record);
      unread.add(record.key);
    }
  }
  return { unread, fresh };
}

export type SummaryKind = 'overdue' | 'near' | 'nodes' | 'shift' | 'assets' | 'activity' | 'date';
export type Summary = { kind: SummaryKind; date?: string; req?: string };
export function calendarScope(rows: readonly Row[], readings: Readings) {
  const deliveries = new Map<string, Row[]>();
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
    if (row.r.changes.length) shifts.push(row);
    for (const item of readings.byReq.get(row.r.id) ?? []) if (!unique.has(item.key)) unique.set(item.key, item);
  }
  const ordered = readings.all.flatMap(a => unique.get(a.key) ?? []);
  const assets = ordered.filter(a => a.target.kind === 'document');
  return { deliveries, shifts, overdue, near, nodes, ordered, assets };
}
export type Scope = ReturnType<typeof calendarScope>;
