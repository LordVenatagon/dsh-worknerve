import { language, msg, term, weekday } from '../i18n/locale.ts';
import { calendarMark } from '../domain/calendarReference.ts';
import { dateSource } from '../domain/workCalendar.ts';
import { taskSubject } from '../domain/personalChanges.ts';
import { changeId, changeLabel, day, iso, md, type Row, type Target } from '../domain/data.ts';
import { changeCount, countdown, finishLabel, urgent, type Reading, type Scope, type Summary, type SummaryKind } from '../domain/signals.ts';
import { projection, unit } from '../domain/geometry.ts';
import { groupRows, type RecordPosition, type createRecordWindow } from '../session/recordWindow.ts';
import { layerButton, rowLayerButton } from '../layers/layerView.ts';
import { icon, type UI } from '../shell/ui.ts';

export const headings: Record<SummaryKind, string> = {
  overdue: '交付已超期', near: '三日内交付', nodes: '下一节点临期或超期',
  shift: '交付改期', assets: '交付物', activity: '业务动态', date: '日期汇总', away: '视野外的新变化', period: '时段汇总'
};

// One item, one direction. Bring another requirement into view first;
// use horizontal directions only when its lane is already on screen.
function outside(ui: UI, scope: Scope) {
  const { nav, unread } = ui;
  const directions = new Map<string, string>();
  if (!unread.size || nav.local || nav.whole || nav.c.trace) return directions;
  const view = projection(nav.lens, nav.d);
  for (const key of unread) {
    const record = scope.unique.get(key);
    if (!record || record.when == null) continue;
    const lane = nav.world.byId.get(record.req);
    if (!lane) continue;
    const x = view.x(record.when * unit), y = view.y(lane.center.y);
    if (y < 0) directions.set(key, msg('上方'));
    else if (y > nav.d.height) directions.set(key, msg('下方'));
    else if (x < 0) directions.set(key, msg('左侧'));
    else if (x > nav.d.width) directions.set(key, msg('右侧'));
  }
  return directions;
}

export function summaryStrip(ui: UI, scope: Scope, highlight: string[], focus?: Row, expand?: () => void, inDigest = false) {
  const { h, summary, unread } = ui;
  // On the live desktop map bar keep only commitments that may need action;
  // the complete set of counters lives in the digest popover (`inDigest`).
  const slim = !focus && !expand && !inDigest;
  const assetCaption = expand && language() === 'en' ? 'Files' : msg('交付物');
  const actions = (kind: SummaryKind, name: string, value: number, tone = '') =>
    h('button', { type: 'button', 'data-summary-kind': kind, className: tone,
      'data-tip': term(headings[kind]) + ' · ' + value, onClick: () => summary({ kind }) },
      kind === 'nodes' ? [h('span', { key: 'full', className: 'wn-full-nodes' }, name),
        h('span', { key: 'short', className: 'wn-short-nodes' }, msg('节点预警'))] : name, h('b', null, value));
  const visible = (r: Reading | undefined): r is Reading => !!r && ui.layers.includes(r.req, r.target.kind, r.target.id);
  // Deep inside one requirement, never broadcast other requirements' ticker.
  const scoped = (r: Reading | undefined): r is Reading => visible(r) && (!focus || r.req === focus.r.id);
  const latest = highlight.filter(key => unread.has(key)).map(key => scope.unique.get(key)).find(scoped)
    ?? scope.ordered.find(r => unread.has(r.key) && scoped(r)) ?? scope.ordered.find(r => r.day === ui.v.today && scoped(r));
  const pending = latest && unread.has(latest.key);
  const subject = latest && taskSubject(ui.v, latest);
  const blocked = latest?.target.kind === 'event' && ui.v.events.get(latest.target.id)?.type === 'blocked';
  const recent = latest && (blocked && subject
    ? subject + ' · ' + latest.title
    : latest.title + (subject ? ' · ' + subject : latest.target.kind === 'document' ? '' : ' · ' + latest.detail));
  const due = focus?.nodes[0];
  const directions = outside(ui, scope);
  const areas = new Map<string, number>();
  for (const name of directions.values()) areas.set(name, (areas.get(name) ?? 0) + 1);
  const counts = [...areas].map(([name, n]) => name + ' ' + n + msg(' 条')).join(' · ');
  const digest = (label: string, extra = '') => {
    const asOf = ui.nav.today !== ui.v.today ? ui.v.todayLabel + ' ' + md(ui.v.today) : '';
    return h('button', { type: 'button', className: 'wn-open-summary', onClick: expand,
      'aria-label': [msg('完整汇总'), extra, asOf].filter(Boolean).join(' · ') },
      label, icon(h, 'chevron-down', 14), asOf && h('time', { dateTime: ui.v.today }, asOf));
  };
  if (expand && focus) {
    const sameDay = due?.date && due.date === focus.delivery?.date;
    return h('div', { className: 'wn-summary-strip wn-compact-summary', 'data-native': '', 'aria-label': msg('当前需求汇总') },
      layerButton(ui, true),
      h('div', { className: 'wn-totals' },
        h('button', { type: 'button', onClick: () => ui.open({ kind: 'requirement', id: focus.r.id }),
          'data-attention': urgent(focus.delivery) ? focus.delivery?.state : undefined,
          className: focus.late ? 'is-late' : urgent(focus.delivery) ? 'is-due' : '' },
          icon(h, 'flag', 14), ui.nav.caption(finishLabel(focus)), (ui.nav.today === ui.v.today || focus.late) && urgent(focus.delivery) && md(focus.r.currentPlan)),
        due && !sameDay && urgent(due) && h('button', { type: 'button',
          'data-attention': due.state, className: due.days < 0 ? 'is-late' : 'is-due',
          onClick: () => { const node = ui.nav.nodes.get(due.targetId); if (node) ui.visit(node); } },
          (language() === 'en' ? 'Milestone · ' : '节点') + ui.nav.caption(countdown(due))),
        actions('assets', assetCaption, scope.assets.length)),
      digest(msg('汇总')));
  }
  if (expand && !focus) {
    // On a phone show the commitments that may need action now. Keep all
    // numbers and offscreen shortcuts together, one tap away.
    return h('div', { className: 'wn-summary-strip wn-compact-summary', 'data-native': '', 'aria-label': msg('当前观察范围汇总') },
      layerButton(ui, true),
      h('div', { className: 'wn-totals' },
        scope.overdue.length > 0 && actions('overdue', msg('交付超期'), scope.overdue.length, 'is-late'),
        scope.near.length > 0 && actions('near', scope.overdue.length ? msg('临期') : msg('交付临期'), scope.near.length, 'is-due'),
        !scope.overdue.length && !scope.near.length && scope.nodes.length > 0 && actions('nodes', msg('节点预警'), scope.nodes.length),
        actions('assets', assetCaption, scope.assets.length)),
      digest(directions.size ? msg('视野外 ') + directions.size : msg('汇总'), counts));
  }
  return h('div', { className: 'wn-summary-strip', 'data-native': '', 'aria-label': msg('当前观察范围汇总') },
    !ui.nav.handset && !inDigest && h('div', { className: 'wn-map-display' },
      layerButton(ui, ui.nav.inlineRows),
      focus && rowLayerButton(ui, focus.r.id, true),
      !focus && ui.nav.aligned && h('button', { type: 'button', 'aria-pressed': ui.records, 'data-record-layer': '',
        'data-tip': ui.records ? msg('收起任务与资料') : msg('显示任务与资料'),
        onClick: ui.toggleRecords }, icon(h, ui.records ? 'map' : 'expand', 15), ui.records ? msg('阶段时间线') : msg('任务与资料'))),
    h('div', { className: 'wn-totals', 'data-scoped': !!focus },
      !focus && (!slim || scope.overdue.length > 0) && actions('overdue', msg('交付超期'), scope.overdue.length, scope.overdue.length ? 'is-late' : ''),
      !focus && (!slim || scope.near.length > 0) && actions('near', msg('交付临期'), scope.near.length, scope.near.length ? 'is-due' : ''),
      !focus && !slim && actions('nodes', msg('节点临期或超期'), scope.nodes.length),
      focus && h('button', { type: 'button', 'data-attention': urgent(focus.delivery) ? focus.delivery?.state : undefined, className: focus.late ? 'is-late' : urgent(focus.delivery) ? 'is-due' : '',
        onClick: () => ui.open({ kind: 'requirement', id: focus.r.id }) },
        h('b', null, focus.r.id), ui.nav.caption(finishLabel(focus)), (ui.nav.today === ui.v.today || focus.late) && urgent(focus.delivery) && ' ' + md(focus.r.currentPlan)),
      focus && due && h('button', { type: 'button', 'data-attention': urgent(due) ? due.state : undefined, className: due.days < 0 ? 'is-late' : urgent(due) ? 'is-due' : '',
        onClick: () => { const node = ui.nav.nodes.get(due.targetId); if (node) ui.visit(node); } },
        ui.v.phases.get(due.targetId)?.title, ' ', ui.nav.caption(countdown(due))),
      !slim && (!focus || scope.shifts.length > 0) && actions('shift', msg('改期'), focus ? focus.r.changes.length : scope.shifts.length),
      !slim && actions('assets', assetCaption, scope.assets.length),
      slim && h('button', { type: 'button', className: 'wn-digest-btn', 'data-summary-digest': '',
        'data-tip': msg('完整汇总'), 'aria-label': msg('完整汇总'), onClick: () => ui.openDigest?.() },
        msg('汇总') + ' · ' + msg('改期') + ' ' + scope.shifts.length + ' · ' + assetCaption + ' ' + scope.assets.length,
        icon(h, 'chevron-down', 13))),
    directions.size > 0 && h('button', { type: 'button', className: 'wn-away', 'data-away': directions.size,
      'data-tip': counts + msg('新变化'), 'aria-label': msg('视野外的新变化 · ') + counts, onClick: () => summary({ kind: 'away' }) },
      icon(h, 'map', 15), areas.size > 2 ? msg('视野外 ') + directions.size + msg(' 条') : counts),
    latest && h('button', { type: 'button', className: 'wn-recent', 'data-recent': latest.req,
      'data-unread': !!pending, onClick: () => ui.open(latest.target),
      'data-tip': ui.v.time(latest.at) + ' · ' + recent + (subject ? ' · ' + latest.detail : '') },
      icon(h, 'activity', 16), h('b', { 'data-attention': pending && latest.complete ? 'complete' : undefined }, pending ? msg('新变化') : ui.v.time(latest.at).slice(11, 16)),
      h('span', null, !focus && latest.req + '　', recent),
      icon(h, 'chevron-right', 14)));
}

export function activityScope(ui: UI, selection: Summary) {
  if (selection.kind !== 'activity' || selection.req || !ui.mine) return null;
  const { h } = ui;
  return h('div', { role: 'group', 'aria-label': msg('动态范围'), className: 'wn-activity-scope' },
    [false, true].map(onlyMine => h('button', { type: 'button', key: String(onlyMine),
      'aria-pressed': !!selection.personal === onlyMine,
      onClick: () => ui.summary({ kind: 'activity', personal: onlyMine }) }, onlyMine ? msg('与我相关') : msg('所有动态'))));
}

// Decision readings change what someone should do; the rest is trail.
const decisionEvents = ['blocked', 'test-failed', 'test-passed', 'repair'];
const isDecisionReading = (v: UI['v'], r: Reading) => r.target.kind === 'change' || !!r.complete ||
  (r.target.kind === 'event' && decisionEvents.includes(v.events.get(r.target.id)?.type ?? ''));

export function summaryList(ui: UI, selection: Summary, scope: Scope, visit: (t: Target) => void,
  close: () => void, RecordWindow: ReturnType<typeof createRecordWindow>, position: RecordPosition,
  locate: (target: Target, when: number) => void) {
  const { h, v, nav, unread, open } = ui;
  const { kind, date, req } = selection;
  const personal = nav.world.today.personal;
  const canChoose = kind === 'activity' && !req && !!ui.mine;
  const relevant = canChoose && selection.personal;
  const current = date && calendarMark(v, date);
  const directions = outside(ui, scope);
  const where = (row: Row) => row.r.id + ' · ' + row.r.title;
  const task = (row: Row, title: string, text: unknown, target: Target, tone?: string) =>
    h('button', { type: 'button', className: 'wn-signal-row', 'data-tone': tone, 'data-signal': target.id,
      key: row.r.id + target.id, onClick: () => visit(target) }, icon(h, target.kind === 'requirement' ? 'flag' : target.kind, 17),
      h('span', null, h('strong', null, title), h('span', null, where(row)), h('small', null, text)), icon(h, 'chevron-right', 14));
  const item = (r: Reading) => {
    const row = v.byId.get(r.req)!;
    const direction = directions.get(r.key);
    const subject = taskSubject(v, r);
    const link = relevant ? personal.get(r.key) : undefined;
    const context = link && !link.owned && subject ? link.reason + ' · ' + subject : link?.reason ?? subject;
    return h('div', { className: 'wn-source-line', key: r.key },
      h('button', { type: 'button', className: 'wn-signal-row', 'data-reading': r.target.id,
      'data-signal-tier': isDecisionReading(v, r) ? 'decision' : 'trail',
      'data-unread': unread.has(r.key), onClick: () => open(r.target) },
      icon(h, r.target.kind, 17), h('span', null,
        h('strong', { 'data-attention': r.complete && unread.has(r.key) ? 'complete' : undefined }, r.title, unread.has(r.key) && h('em', null, msg('未查看'))),
        context && h('span', { className: 'wn-record-context' }, context),
        !(link?.owned && r.complete) && h('span', null, r.detail),
        h('small', null, where(row)),
        h('small', null, r.at ? v.time(r.at) : msg('更新时间未知'))), icon(h, 'chevron-right', 14)),
      r.when != null && h('button', { type: 'button', className: 'wn-find-reading', 'data-locate-reading': r.target.id,
        'aria-label': where(row) + msg(' · 定位') + r.title, 'data-tip': msg('在时间线上定位 · ') + v.time(r.at),
        onClick: () => locate(r.target, r.when!) },
        icon(h, 'map', 16), direction || msg('定位')));

  };
  const title = (text: string) => h('h3', null, text);
  const plan = (row: Row) => task(row, ui.nav.caption(finishLabel(row)), h('span', null, msg('交付计划 ') + row.r.currentPlan,
    v.calendar.get(row.r.currentPlan)?.kind === 'holiday' && h('b', { className: 'wn-urgent' }, msg('　休息日交付')),
    row.nodes.filter(urgent).map(node => h('b', { key: node.targetId, className: node.days < 0 ? 'wn-danger' : 'wn-urgent' },
      '　', v.phases.get(node.targetId)?.title ?? msg('下一节点'), ui.nav.caption(countdown(node))))),
    { kind: 'requirement', id: row.r.id, req: row.r.id }, row.delivery?.state);
  const ordered = (list: Row[]) => list.slice().sort((a, b) => a.r.currentPlan.localeCompare(b.r.currentPlan));
  const children: unknown[] = [];
  const groups: ReturnType<typeof groupRows>[] = [];
  const planTerms = (row: Row) => [where(row), ui.nav.caption(finishLabel(row)), row.r.currentPlan,
    ...row.nodes.map(n => v.phases.get(n.targetId)?.title)].join(' ');
  const recordTerms = (r: Reading) => [where(v.byId.get(r.req)!), r.title, r.detail, r.target.id, taskSubject(v, r),
    relevant ? personal.get(r.key)?.reason : '',
    r.at ? v.time(r.at) : msg('更新时间未知'), unread.has(r.key) ? msg('未读') : ''].join(' ');
  const milestone = ({ row, d }: { row: Row; d: Row['nodes'][number] }) =>
    task(row, (v.phases.get(d.targetId)?.title ?? msg('下一节点')) + ' · ' + ui.nav.caption(countdown(d)),
      msg('节点计划 ') + d.date + msg('　交付 ') + row.r.currentPlan,
      { kind: 'phase', id: d.targetId, req: row.r.id }, d.state);
  const milestoneTerms = ({ row, d }: { row: Row; d: Row['nodes'][number] }) =>
    [where(row), d.date, v.phases.get(d.targetId)?.title, ui.nav.caption(countdown(d)), row.r.currentPlan].join(' ');
  if (kind === 'period' && date && selection.period) {
    const period = scope[selection.period].get(date);
    if (period) {
      children.push(h('div', { className: 'wn-day-caption' }, h('b', null, period.start, msg(' 至 '), period.end)),
        title(msg('计划交付 ') + period.plans + msg(' 项　下一节点 ') + period.nodes + msg(' 个')),
        h('p', null, msg('动态 '), period.events, msg(' 条，含改期 '), period.shifts, msg(' 次、交付物 '), period.documents, msg(' 份。')));
      for (const when of period.dates) {
        const plans = scope.deliveries.get(when) ?? [];
        const nodes = scope.milestones.get(when) ?? 0;
        const activity = scope.daily.get(when)?.length ?? 0;
        const calendar = calendarMark(v, when);
        const entries = [plans.length && msg('交付 ') + plans.length, nodes && msg('下一节点 ') + nodes,
          activity && msg('动态 ') + activity, v.agenda.has(when) && msg('订阅日程 ') + v.agenda.get(when)!.length].filter(Boolean).join(' · ');
        children.push(h('button', { type: 'button', key: when, className: 'wn-signal-row', 'data-period-date': when,
          onClick: () => ui.summary({ kind: 'date', date: when, period: selection.period }) },
          h('span', null, h('strong', null, md(when), ' ', weekday(new Date(when).getUTCDay()),
            calendar && (calendar.kind === 'holiday' ? msg(' · 休 ') : msg(' · 班 ')) + calendar.label), h('span', null, entries || msg('无计划交付、下一节点或动态')),
            plans.length > 0 && h('small', null, plans.slice(0, 3).map(row => row.r.title).join('、'), plans.length > 3 && msg(' 等 ') + plans.length + msg(' 项'))), icon(h, 'chevron-right', 14)));
      }
    }
  } else if (kind === 'date' && date) {
    if (selection.period) {
      const p = [...scope[selection.period].values()].find(p => p.start <= date && p.end >= date);
      if (p) children.push(h('button', { type: 'button', className: 'wn-period-back',
        onClick: () => ui.summary({ kind: 'period', period: selection.period, date: p.start }) },
        icon(h, 'chevron-left', 16), selection.period === 'month' ? msg('返回月汇总') : msg('返回周汇总')));
    }
    const i = new Date(date).getUTCDay();
    const adjacent = (delta: number) => h('button', { type: 'button', 'data-tip': delta < 0 ? msg('前一天') : msg('后一天'),
      'aria-label': delta < 0 ? msg('前一天') : msg('后一天'), onClick: () => ui.summary({ kind: 'date', date: iso(day(date) + delta), period: selection.period }) },
      icon(h, delta < 0 ? 'chevron-left' : 'chevron-right', 17));
    children.push(h('div', { className: 'wn-day-caption' }, adjacent(-1),
      h('b', null, date, ' ', weekday(i)), adjacent(1),
      current ? (current.kind === 'holiday' ? msg('休 · ') : msg('班 · ')) + current.label : i === 0 || i === 6 ? msg('周末') : '',
      h('button', { type: 'button', onClick: () => { close(); ui.locateDay(day(date)); } }, msg('居中定位'))));
    const plans = scope.deliveries.get(date) ?? [];
    const events = scope.daily.get(date) ?? [];
    const source = dateSource(v, date);
    if (source) children.push(h('p', { 'data-day-source': date }, source));
    const milestones = scope.rows.flatMap(row => row.nodes.filter(d => d.date === date).map(d => ({ row, d })));
    if (current && current.kind === 'holiday' && (plans.length || milestones.length))
      children.push(h('p', { className: 'wn-urgent' }, msg('休息日仍有计划，交付与节点日期未顺延。')));
    groups.push(groupRows(plans, plan, planTerms, msg('计划交付 · ') + plans.length, msg('交付')),
      groupRows(milestones, milestone, milestoneTerms, msg('下一节点 · ') + milestones.length, msg('节点')),
      groupRows(events, item, recordTerms, msg('当日动态 · ') + events.length, msg('动态'), r => r.target.id));
    const agenda = v.agenda.get(date);
    if (agenda) groups.push(groupRows(agenda,
      e => h('div', { className: 'wn-signal-row', 'data-subscribed-date': date },
        h('b', null, e.time ?? msg('全天')), h('span', null, e.label, e.time && v.displayZone !== v.snapshot.businessTimeZone && h('small', null, ' · ', v.snapshot.businessTimeZone))),
      e => [e.time, e.label].join(' '), msg('订阅日程 · ') + agenda.length, msg('日程')));
  } else if (kind === 'near' || kind === 'overdue') {
    groups.push(groupRows(ordered(scope[kind]), plan, planTerms));
  } else if (kind === 'nodes') {
    const milestones = scope.nodes.flatMap(row => row.nodes.filter(urgent).map(d => ({ row, d })));
    groups.push(groupRows(milestones.sort((a, b) => a.d.days - b.d.days), milestone, milestoneTerms));
  } else if (kind === 'shift') {
    groups.push(groupRows(scope.shifts, row => {
      const { r } = row;
      const c = r.changes.at(-1)!;
      return task(row, changeLabel(r.originalPlan, r.currentPlan) + ' · ' + md(r.originalPlan) + ' → ' + md(r.currentPlan),
        changeCount(row) + (row.scheduleConflict ? msg(' · 排期待核') :
          r.scheduleCoverage === 'complete' && c.occurredAt ? msg(' · 最近 ') + v.time(c.occurredAt) : ''),
        { kind: 'change', id: changeId(r, r.changes.length - 1), req: r.id });
    }, row => [where(row), row.r.originalPlan, row.r.currentPlan, v.time(row.r.changes.at(-1)!.occurredAt)].join(' ')));
  } else {
    const records = relevant ? scope.ordered.flatMap(r => personal.get(r.key)?.reading ?? [])
      : req ? (nav.world.today.readings.byReq.get(req) ?? []).filter(r => kind === 'activity' || r.target.kind === 'document')
      : kind === 'away' ? scope.ordered.filter(r => directions.has(r.key))
      : kind === 'activity' ? scope.ordered : scope.assets;
    const pending = records.filter(e => unread.has(e.key));
    const showPending = pending.length > 0 || position.group === msg('未读') || position.group === msg('其他记录');
    const decisions = pending.filter(r => isDecisionReading(v, r)).length, trail = pending.length - decisions;
    const across = decisions > 0 && trail > 0
      ? (language() === 'en' ? ' · ' + decisions + ' key outcomes · ' + trail + ' trail · Across '
        : ' 条 · 关键结论 ' + decisions + ' · 过程记录 ' + trail + ' · 涉及 ')
      : msg(' 条 · 涉及 ');
    if (showPending) groups.push(groupRows(pending, item, recordTerms,
      msg('未读 ') + pending.length + across + new Set(pending.map(r => r.req)).size + msg(' 条需求'), msg('未读'), r => r.target.id));
    const rest = records.filter(e => !unread.has(e.key));
    if (rest.length) groups.push(groupRows(rest, item, recordTerms, kind === 'activity' ? msg('来源记录') : msg('按更新时间'),
      showPending ? msg('其他记录') : kind === 'activity' ? msg('来源记录') : msg('交付物'), r => r.target.id));
  }
  if (kind === 'date' || groups.some(g => g.entries.length)) {
    children.push(h(RecordWindow, { groups, position, searchable: relevant, key: JSON.stringify([kind, req, date, !!relevant]) }));
  }
  return h('div', { className: 'wn-signal-list' },
    req && h('p', null, v.req.get(req)?.title), children.length ? children
      : h('p', null, relevant ? msg('当前没有与我负责的任务直接相关的变化') : msg('当前范围没有对应记录')),
    h('p', null, kind === 'assets' ? msg('按交付物的版本更新时间标注。缺少时间的资料保留在清单中。')
      : kind === 'activity' || kind === 'away' ? msg('只查看具体记录才会标为已读。定位保留未读状态，仍然超期或受阻的工作会继续提示。')
      : kind === 'shift' ? msg('按需求比较最初与当前交付计划。点开查看每次发生时间和改期依据。')
      : msg('按') + v.todayLabel + ' ' + v.today + msg(' 计算。当日及随后的两天计入临期，节假日不自动改变承诺。')));
}
