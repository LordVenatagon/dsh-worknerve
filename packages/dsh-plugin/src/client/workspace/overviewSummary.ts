import { changeId, changeLabel, day, md, type Row, type Target } from './data.ts';
import { countdown, finishLabel, urgent, type Reading, type Scope, type Summary, type SummaryKind } from './signals.ts';
import { icon, type UI } from './ui.ts';

export const headings: Record<SummaryKind, string> = {
  overdue: '交付已超期', near: '今天到后天交付', nodes: '下一节点临期或超期',
  shift: '交付改期', assets: '交付物', activity: '业务动态', date: '日期汇总'
};

export function summaryStrip(ui: UI, scope: Scope, focus?: Row) {
  const { h, summary, unread } = ui;
  const actions = (kind: SummaryKind, name: string, value: number, tone = '') =>
    h('button', { type: 'button', 'data-summary-kind': kind, className: tone,
      title: headings[kind] + ' · ' + value, onClick: () => summary({ kind }) },
      name, h('b', null, value));
  const latest = scope.ordered.find(r => unread.has(r.key)) ?? scope.ordered.find(r => r.day === ui.v.today);
  const pending = latest && unread.has(latest.key);
  const due = focus?.nodes[0];
  return h('div', { className: 'wn-summary-strip', 'data-native': '', 'aria-label': '当前观察范围汇总' },
    h('div', { className: 'wn-totals' },
      !focus && actions('overdue', '交付超期', scope.overdue.length, scope.overdue.length ? 'is-late' : ''),
      !focus && actions('near', '今明后交付', scope.near.length, scope.near.length ? 'is-due' : ''),
      !focus && actions('nodes', '节点临期或超期', scope.nodes.length),
      focus && h('button', { type: 'button', className: focus.late ? 'is-late' : urgent(focus.delivery) ? 'is-due' : '',
        onClick: () => ui.open({ kind: 'requirement', id: focus.r.id }) },
        h('b', null, focus.r.id), finishLabel(focus), urgent(focus.delivery) && md(focus.r.currentPlan)),
      focus && due && h('button', { type: 'button', className: due.days < 0 ? 'is-late' : urgent(due) ? 'is-due' : '',
        onClick: () => { const node = ui.nav.nodes.get(due.targetId); if (node) ui.nav.go(node); } },
        ui.v.phases.get(due.targetId)?.title, countdown(due)),
      (!focus || scope.shifts.length > 0) && actions('shift', '改期', focus ? focus.r.changes.length : scope.shifts.length),
      actions('assets', '交付物', scope.assets.length)),
    latest && h('button', { type: 'button', className: 'wn-recent', 'data-recent': latest.req,
      'data-unread': !!pending, onClick: () => ui.open(latest.target),
      title: ui.v.time(latest.at) + ' · ' + latest.title + ' · ' + latest.detail },
      icon(h, 'activity', 16), h('b', null, pending ? '新变化' : ui.v.time(latest.at).slice(11, 16)),
      h('span', null, !focus && latest.req + '　', latest.title, latest.target.kind === 'document' ? '' : ' · ' + latest.detail),
      icon(h, 'chevron-right', 14)));
}

export function summaryList(ui: UI, selection: Summary, scope: Scope, visit: (t: Target) => void, close: () => void) {
  const { h, v, nav, unread, open } = ui;
  const { kind, date, req } = selection;
  const current = date && v.calendar.get(date);
  const where = (row: Row) => row.r.id + ' · ' + row.r.title;
  const task = (row: Row, title: string, text: string, target: Target, tone?: string) =>
    h('button', { type: 'button', className: 'wn-signal-row', 'data-tone': tone, 'data-signal': target.id,
      key: row.r.id + target.id, onClick: () => visit(target) }, icon(h, target.kind === 'requirement' ? 'flag' : target.kind, 17),
      h('span', null, h('strong', null, title), h('span', null, where(row)), h('small', null, text)), icon(h, 'chevron-right', 14));
  const item = (r: Reading) => {
    const row = v.byId.get(r.req)!;
    return h('button', { type: 'button', key: r.key, className: 'wn-signal-row', 'data-reading': r.target.id,
      'data-unread': unread.has(r.key), onClick: () => open(r.target) },
      icon(h, r.target.kind, 17), h('span', null,
        h('strong', null, r.title, unread.has(r.key) && h('em', null, '未查看')),
        h('span', null, r.detail), h('small', null, where(row)),
        h('small', null, r.at ? v.time(r.at) : '更新时间未知')), icon(h, 'chevron-right', 14));
  };
  const title = (text: string) => h('h3', null, text);
  const plan = (row: Row) => task(row, finishLabel(row), '交付计划 ' + row.r.currentPlan,
    { kind: 'requirement', id: row.r.id, req: row.r.id }, row.delivery?.state);
  const ordered = (list: Row[]) => list.slice().sort((a, b) => a.r.currentPlan.localeCompare(b.r.currentPlan));
  const children: unknown[] = [];
  if (kind === 'date' && date) {
    const i = new Date(date).getUTCDay();
    children.push(h('div', { className: 'wn-day-caption' }, h('b', null, date, ' 周', '日一二三四五六'[i]),
      current ? (current.kind === 'holiday' ? '休 · ' : '班 · ') + current.label : i === 0 || i === 6 ? '周末' : '',
      h('button', { type: 'button', onClick: () => { close(); nav.locate(day(date)); } }, '居中定位')));
    const plans = scope.deliveries.get(date) ?? [];
    const events = scope.ordered.filter(e => e.day === date);
    children.push(title('计划交付 · ' + plans.length), ...plans.map(plan),
      title('当日动态 · ' + events.length), ...events.map(item));
  } else if (kind === 'near' || kind === 'overdue') {
    children.push(...ordered(scope[kind]).map(plan));
  } else if (kind === 'nodes') {
    const milestones = scope.nodes.flatMap(row => row.nodes.filter(urgent).map(d => ({ row, d })));
    for (const { row, d } of milestones.sort((a, b) => a.d.days - b.d.days)) {
      children.push(task(row, (v.phases.get(d.targetId)?.title ?? '下一节点') + ' · ' + countdown(d),
        '节点计划 ' + d.date + '　交付 ' + row.r.currentPlan,
        { kind: 'phase', id: d.targetId, req: row.r.id }, d.state));
    }
  } else if (kind === 'shift') {
    for (const row of scope.shifts) {
      const { r } = row;
      const c = r.changes.at(-1)!;
      children.push(task(row, changeLabel(r.originalPlan, r.currentPlan) + ' · ' + md(r.originalPlan) + ' → ' + md(r.currentPlan),
        r.changes.length + ' 次改期 · 最近 ' + v.time(c.occurredAt),
        { kind: 'change', id: changeId(r, r.changes.length - 1), req: r.id }));
    }
  } else {
    const records = req ? (nav.world.today.readings.byReq.get(req) ?? []).filter(r => kind === 'activity' || r.target.kind === 'document')
      : kind === 'activity' ? scope.ordered : scope.assets;
    const pending = records.filter(e => unread.has(e.key));
    if (pending.length) children.push(title('本次连接尚未查看 · ' + pending.length), ...pending.map(item));
    const rest = records.filter(e => !unread.has(e.key));
    if (rest.length) children.push(title(kind === 'activity' ? '来源记录' : '按更新时间'), ...rest.map(item));
  }
  return h('div', { className: 'wn-signal-list' },
    req && h('p', null, v.req.get(req)?.title), children.length ? children : h('p', null, '当前范围没有对应记录'),
    h('p', null, kind === 'assets' ? '按交付物的版本更新时间标注。缺少时间的资料保留在清单中。'
      : kind === 'activity' ? '仅标记本次连接后收到的新记录。查看记录不会解除超期或受阻。'
      : kind === 'shift' ? '按需求比较最初与当前交付计划。点开查看每次发生时间和改期依据。'
      : '按合成观察日 ' + v.today + ' 计算。今天、明天和后天到期均计入临期，节假日不自动改变承诺。'));
}
