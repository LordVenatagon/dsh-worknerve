import { day, keyOf, md, phaseState, taskName, taskState, type Snapshot, type Target } from './data.ts';
import { clamp, projection, unit, type Branch, type Stop } from './geometry.ts';
import { completion, releaseReadiness, schedule, verificationCoverage, type Focus } from './progress.ts';
import { avatar, control, icon, type UI } from './ui.ts';

const tone = (s: string) => s === '未通过' ? 'fail' : s === '受阻' || s === '结果不一致' ? 'blocked'
  : s === '通过' || s === '已完成' ? 'pass' : s === '进行中' ? 'active' : 'waiting';

function spot(ui: UI, focus: Focus) {
  const { h, marks, v, read } = ui;
  const mark = marks.get(focus.route.row.r.id);
  if (!mark || !v.places.has(keyOf(mark.target))) return null;
  return h('button', { type: 'button', className: 'wn-relevant', 'data-spot': mark.target.id,
    title: mark.reason, onClick: () => read(mark) }, icon(h, mark.target.kind, 14), mark.label);
}

export function phaseRail(ui: UI, showAll: () => void, hide: () => void) {
  const { h, nav } = ui;
  return h('div', { className: 'wn-index wn-focus-rail', 'data-native': '' },
    h('div', { className: 'wn-index-title' }, control(h, 'undo', '返回上个位置', () => nav.back()),
      h('button', { type: 'button', onClick: showAll, className: 'wn-all' },
        '全部需求', icon(h, 'chevron-down', 14)), h('span', { className: 'wn-fill' }),
      control(h, 'collapse', '收起需求索引', hide)));
}

function heading(ui: UI, focus: Focus, links: () => void) {
  const { h, nav, v, open } = ui;
  const { route, stage, branch } = focus;
  const { r } = route.row;
  const phase = stage.source;
  const label = phase.kind === 'verification' ? '测试明细' : '分项进度';
  const small = !nav.gutter;
  return h('div', { className: 'wn-parent-name', 'data-native': '' },
    h('div', null, small && control(h, 'undo', '返回上个位置', () => nav.back()),
      h('button', { type: 'button', className: 'wn-req-name', 'data-current': r.id, title: r.id + ' · ' + r.title,
        onClick: () => open(route.title) }, r.title),
      h('small', null, r.id), control(h, 'link', '关联需求', links)),
    h('div', null,
      h('button', { type: 'button', className: 'wn-phase-name', 'data-label': phase.id, 'data-place': phase.id,
        onClick: () => branch ? nav.zoom(nav.middle, .8) : open(stage) }, branch && icon(h, 'chevron-left', 14), phase.title),
      h('button', { type: 'button', className: 'wn-phase-total', 'aria-label': label, title: label,
        onClick: () => open(stage) }, completion(v, phase), icon(h, 'chevron-right', 14))),
    spot(ui, focus));
}

function parentLine(ui: UI, focus: Focus) {
  const { h, nav, open } = ui;
  const { stage, route, branch } = focus;
  const { x } = projection(nav.c, nav.d);
  const w = nav.d.width;
  const i = route.stops.indexOf(stage);
  const adjacent = (direction: number) => {
    const to = route.stops[i + direction];
    if (!to) return null;
    const title = to.source.title;
    const hint = (direction < 0 ? '上一阶段' : '下一阶段') + ' · ' + title;
    const progress = Math.max(0, nav.preview * direction / .6);
    return h('button', { type: 'button', className: 'wn-adjacent ' + (direction < 0 ? 'prior' : 'after'),
      'data-go': to.id, 'data-place': to.id, 'aria-label': hint, title: hint + ' · Shift + 滚轮',
      style: { '--fill': progress * 100 + '%' }, onClick: () => nav.go(to) },
      direction < 0 && icon(h, 'arrow', 15), h('span', null, title),
      to.date && w >= 600 && h('small', null, md(to.date)), direction > 0 && icon(h, 'arrow', 15));
  };
  const phase = stage.source;
  const cap = stage.date ? (phase.actualDate ? '实际 ' : '计划 ') + md(stage.date) : '尚未排期';
  const current = route.row.current;
  const at = stage.date ? x(stage.x) : w / 2;
  const pos = clamp(at, Math.min(106, w / 2), Math.max(w / 2, w - 106));
  const delivery = x(day(route.row.r.currentPlan) * unit);
  const start = x(route.left), end = x(route.right);
  const solid = current && route.stops.find(s => s.id === current.id && s.date);
  const pin = (s: Stop) => {
    if (!s.date || x(s.x) < -16 || x(s.x) > w + 16) return null;
    const here = s.id === stage.id;
    return h('button', { type: 'button', key: s.key, 'data-place': s.key, 'data-pin': s.key, 'data-phase': s.id,
      className: 'wn-station ' + s.source.state + (here ? ' here' : ''),
      'aria-label': s.source.title + ' · ' + phaseState[s.source.state] + ' · ' + md(s.date),
      style: { left: x(s.x) }, title: s.source.title + ' · ' + md(s.date),
      onClick: () => !here ? nav.go(s) : branch ? nav.zoom(nav.middle, .8) : open(s) }, h('i', null));
  };
  return h('div', { className: 'wn-parent-axis', 'data-parent-line': route.row.r.id },
    h('i', { className: 'wn-span', style: { left: start, width: Math.max(0, end - start) } }),
    solid && h('i', { className: 'wn-span solid', style: { left: start, width: Math.max(0, x(solid.x) - start) } }),
    route.stops.map(pin),
    h('button', { className: 'wn-milestone', type: 'button', style: { left: pos }, title: phase.title + ' · ' + cap,
      onClick: () => nav.go(stage) }, at < 0 ? '← ' : '', phaseState[phase.state], ' · ', cap, at > w ? ' →' : ''),
    delivery >= 61 && delivery < w - 58 && Math.abs(delivery - pos) > 118 &&
      h('button', { type: 'button', className: 'wn-parent-delivery', style: { left: delivery },
        onClick: () => open(route.title) }, icon(h, 'flag', 14), '交付 ', md(route.row.r.currentPlan)),
    adjacent(-1), adjacent(1));
}

type Signal = Snapshot['events'][number];

function eventText(v: UI['v'], branch: Branch, e: Signal) {
  const runs = v.testRuns.get(branch.id) ?? [];
  const i = runs.indexOf(e);
  if (i >= 0) return { tag: '第 ' + (runs.length - i) + ' 轮', state: e.type === 'test-passed' ? '通过' : '未通过', title: e.label };
  if (e.type === 'task-started') return { tag: '开始', state: '', title: '开始执行' };
  if (e.type === 'repair') return { tag: '修复', state: '', title: e.label };
  if (e.type === 'blocked') return { tag: '受阻', state: '受阻', title: e.label };
  return { tag: '进展', state: '', title: e.label };
}

function track(ui: UI, stage: Stop, branch: Branch, selected: boolean) {
  const { h, v, nav, open } = ui;
  const { x } = projection(nav.c, nav.d);
  const w = nav.d.width;
  const t = branch.source;
  const { history, start, end, actual, plan, runs } = schedule(v, t);
  const left = start != null ? x(start * unit) : undefined;
  const right = end != null ? x(end * unit) : undefined;
  const line = left != null && right != null && right > left;
  const span = line ? right - left : 0;
  const chosen = () => selected ? open(branch) : nav.go(branch);
  const datum = t.actualDate ? '实际 ' + md(t.actualDate) : t.plannedDate ? '计划 ' + md(t.plannedDate) : '尚未排期';
  const opened = (e: Signal) => open({ kind: 'event', id: e.id, req: branch.req });
  const marks: unknown[] = [];
  // Real instants keep their exact x. Adjacent labels share a single
  // annotation when they would collide. All runs remain readable below.
  const reserved: [number, number][] = [];
  for (const e of history.slice().reverse()) {
    if (e.type === 'task-started') continue;
    const { title, tag, state } = eventText(v, branch, e);
    const point = x(v.atDay(e.at)! * unit);
    if (point < 2 || point > w - 2) continue;
    const text = state && state !== '受阻' ? tag + ' · ' + state : e.type === 'repair' ? '修复' : title;
    const len = Math.min(w - 34, Math.min(286, [...text].length * 13 + 18));
    const aligned = clamp(point, len / 2 + 8, w - len / 2 - 8);
    const show = reserved.every(([a,b]) => a > aligned + len / 2 || b < aligned - len / 2);
    if (show) reserved.push([aligned - len / 2, aligned + len / 2]);
    const context = [e.environment, e.version].filter(Boolean).join(' · ');
    marks.push(h('button', { type: 'button', key: e.id, className: 'wn-occurrence', 'data-tick': e.id,
      'data-tone': tone(state), title: [v.time(e.at), e.label, context].filter(Boolean).join(' · '),
      'aria-label': [v.time(e.at), e.label, context].filter(Boolean).join(' · '),
      onClick: () => opened(e), style: { left: point } }, h('i', null),
      show && h('span', { style: { left: aligned - point + 9, maxWidth: len } }, text)));
  }
  const startEvent = v.eventsByTask.get(t.id);
  const design = t.relatedDocumentIds.map(id => v.documents.get(id)).find(d => d?.kind === 'design');
  const center = clamp(right ?? left ?? w / 2, 74, Math.max(w - 88, 74));
  return h('div', { className: 'wn-track', 'data-place': t.id, 'data-task-line': t.id, 'data-tone': tone(v.result(t)) },
    line && h('button', { type: 'button', className: 'wn-duration' + (actual == null ? ' planned' : ''),
      style: { left, width: span }, title: taskName(t, stage.source) + ' · ' + datum, onClick: chosen },
      h('i', null)),
    left != null && startEvent && h('button', { type: 'button', className: 'wn-start-pin', style: { left },
      onClick: () => opened(startEvent), title: '开始 · ' + v.time(startEvent.at), 'aria-label': '开始 · ' + v.time(startEvent.at) },
      (right == null || span > 144) && h('small', null, md(v.time(startEvent.at).slice(0, 10)), ' 开始')),
    plan != null && actual != null && plan !== actual && h('button', { type: 'button',
      className: 'wn-plan-pin', style: { left: x(plan * unit) }, title: '计划 ' + t.plannedDate,
      onClick: chosen }, h('small', null, '计划 ', md(t.plannedDate))),
    right != null && h('button', { type: 'button', className: 'wn-end-pin' + (actual == null ? ' planned' : ''),
      style: { left: right }, title: datum, 'aria-label': taskName(t, stage.source) + ' · ' + datum,
      'data-deadline': t.id, onClick: chosen }, h('i', null)),
    right != null && (right < 0 || right > w) && h('button', { type: 'button',
      className: 'wn-offscreen', style: { left: center }, onClick: () => nav.locate(end!) },
      right < 0 ? '← ' : '', datum, right > w ? ' →' : ''),
    right != null && right >= 0 && right <= w && h('button', { type: 'button', className: 'wn-when',
      style: { left: center }, onClick: chosen }, datum),
    right == null && h('span', { className: 'wn-undated' }, icon(h, 'today', 15), '尚未排期'),
    marks,
    !selected && design && h('button', { type: 'button', className: 'wn-track-doc', title: design.title,
      'data-track-doc': design.id, style: { left: line && span > 275 ? (left + right) / 2 : 65 },
      onClick: () => open({ kind: 'document', id: design.id, req: branch.req }) }, icon(h, 'document', 14),
      '设计文档 ', design.version),
    !line && !history.length && !design && right != null && w > 470 &&
      h('button', { type: 'button', className: 'wn-solo-title', onClick: chosen, style: { left: center } },
        taskName(t, stage.source)),
    runs.length > 0 && !selected && w > 580 && h('button', { type: 'button', className: 'wn-run-count',
      onClick: chosen }, runs.length, ' 轮记录', icon(h, 'chevron-right', 13)));
}

function taskNameplate(ui: UI, stage: Stop, b: Branch, selected: boolean) {
  const { h, v, nav, open } = ui;
  const t = b.source;
  const mine = !!v.viewer && t.ownerIds.includes(v.viewer.personId);
  const name = taskName(t, stage.source);
  const status = v.result(t);
  const scopes = v.testScopes.get(t.id) ?? [];
  return h('div', { className: 'wn-work-name', 'data-live': ui.live.has(t.id), 'data-place': t.id },
    h('button', { type: 'button', 'data-label': t.id, 'data-map-task': t.id, 'data-place': t.id,
      className: 'wn-work-caption', onClick: () => selected ? open(b) : nav.go(b), title: t.title },
      h('strong', null, name), h('span', { className: 'wn-work-state', 'data-tone': tone(status) }, status)),
    h('div', { className: 'wn-owners' }, !t.ownerIds.length && h('small', null, '负责人未知'),
      ...t.ownerIds.map(id => h('button', { type: 'button', key: id, 'data-object': selected ? id : undefined,
        onClick: () => open({ kind: 'person', id, req: b.req }) }, avatar(ui, id), v.name(id))),
      mine && h('small', { className: 'wn-self' }, '我'),
      selected && h('button', { type: 'button', className: 'wn-more-info', 'aria-label': '查看当前对象详情',
        onClick: () => open(b) }, icon(h, 'info', 15), '详情')),
    selected && stage.source.kind === 'verification' && status !== taskState[t.state]
      && h('small', null, '执行', taskState[t.state], ' · 结论', status),
    selected && scopes.length > 0 && h('div', { className: 'wn-test-scopes', 'data-test-scopes': t.id },
      scopes.map(scope => h('small', { key: [scope.environment, scope.version].join('|'), 'data-tone': tone(scope.outcome),
        'data-test-scope': [scope.environment ?? '', scope.version ?? ''].join('|'), title: '该环境与版本的最新结论' },
        scope.environment ?? '环境未注明', ' · ', scope.version ?? '版本未注明', ' · ', scope.outcome))));
}

function connections(ui: UI, b: Branch) {
  const { h, nav, v } = ui;
  const links = (from: boolean) => [...(from ? v.prerequisites : v.dependents).get(b.id) ?? []].map(id => {
    const task = v.tasks.get(id), node = nav.nodes.get(id);
    const p = task && v.phases.get(task.phaseId);
    if (!node || !task || !p) return null;
    const status = v.result(task);
    return h('button', { key: id, type: 'button', 'data-go': id, className: 'wn-work-link',
      onClick: () => nav.go(node), title: task.title + ' · ' + status },
      icon(h, from ? 'chevron-left' : 'arrow', 16), h('span', null,
        h('small', null, from ? '依赖' : '影响', ' · ', p.title, task.requirementId !== b.req ? ' · ' + task.requirementId : ''),
        h('b', null, taskName(task, p)),
        h('small', { className: 'wn-link-state', 'data-tone': tone(status) }, status)));
  });
  const rows = [...links(true), ...links(false)].filter(Boolean);
  return rows.length ? h('div', { className: 'wn-work-links' }, rows) : null;
}

function chronology(ui: UI, stage: Stop, b: Branch) {
  const { h, v, open } = ui;
  const history = v.taskHistory.get(b.id) ?? [];
  const runs = v.testRuns.get(b.id) ?? [];
  const t = b.source;
  const record = (target: Target, at: string | undefined, tag: string, state: string, label: string, from?: string, context?: string) =>
    h('button', { type: 'button', key: keyOf(target), className: 'wn-step', 'data-tone': tone(state),
      'data-record': target.id, title: [v.time(at), label, context, from].filter(Boolean).join(' · '), onClick: () => open(target) },
      h('time', { dateTime: at }, at ? md(v.time(at).slice(0, 10)) : '日期未知',
        at && h('small', null, v.time(at).slice(11, 16))),
      h('i', null), h('span', { className: 'wn-step-main' }, h('b', null, tag, state && tag !== state && ' · ' + state),
        h('span', null, label), context && h('small', { className: 'wn-step-scope' }, context)),
      h('small', { className: 'wn-source' }, from), icon(h, 'chevron-right', 15));
  const events = history.map(e => {
    const { tag, state, title } = eventText(v, b, e);
    return record({ kind: 'event', id: e.id, req: b.req }, e.at, tag, state, title, e.source,
      [e.environment, e.version].filter(Boolean).join(' · ') || undefined);
  });
  const leaves = b.leaves.filter(l => l.kind !== 'person');
  const activities = leaves.filter(l => l.kind === 'activity')
    .sort((a, b) => Number(v.activity.get(b.id)?.status === 'pending-confirmation')
      - Number(v.activity.get(a.id)?.status === 'pending-confirmation'));
  const pendingActivities = activities.filter(l => v.activity.get(l.id)?.status === 'pending-confirmation');
  const allPendingMuted = pendingActivities.length > 0 && pendingActivities.every(l => ui.acknowledged?.has(l.id));
  const closedTask = stage.source.kind !== 'verification' && (b.source.state === 'done' || b.source.state === 'cancelled');
  return h('div', { className: 'wn-journal', 'data-native': '', 'data-activity': b.id },
    h('div', { className: 'wn-journal-top' },
      h('b', null, stage.source.kind === 'verification' ? '测试经过' : '任务活动'),
      runs.length > 0 && h('small', null, runs.length, ' 轮'),
      activities.length > 0 && h('button', { type: 'button', className: 'wn-agent-hint', 'data-agent-hint': activities[0].id,
        title: activities.map(l => v.activity.get(l.id)?.summary).filter(Boolean).join(' '),
        onClick: () => open({ kind: 'activity', id: activities[0].id, req: b.req }) },
        icon(h, 'activity', 13), allPendingMuted ? 'Agent 建议 · 已忽略（仅本次观察）'
          : closedTask && pendingActivities.length > 0 ? 'Agent 建议 · 历史待确认（任务已结束）' : 'Agent 分析 · 仅供参考'),
      h('span', { className: 'wn-fill' }), h('small', null, v.snapshot.businessTimeZone)),
    events.length ? h('div', { className: 'wn-steps' }, events) :
      h('p', { className: 'wn-no-activities' }, '暂无工作日志执行记录',
        (t.actualDate || t.plannedDate || leaves.some(l => l.kind === 'activity')) && h('small', null, [
          t.actualDate ? '实际日期 ' + t.actualDate : t.plannedDate ? '计划日期 ' + t.plannedDate : '',
          leaves.some(l => l.kind === 'activity') ? 'Agent 摘要见下方相关材料' : ''
        ].filter(Boolean).join(' · '))),
    !!leaves.length && h('div', { className: 'wn-assets' }, h('h3', null, '相关材料与活动'),
      leaves.map(l => h('button', { key: l.key, type: 'button', className: 'wn-asset', 'data-object': l.id,
        title: [l.title, l.detail, l.source].filter(Boolean).join(' · '), onClick: () => open(l) },
        icon(h, l.kind, 18), h('span', null, h('b', null, l.title),
          h('small', null, l.detail, l.source && ' · ' + l.source)), icon(h, 'chevron-right', 14)))));
}

export function explore(ui: UI, focus: Focus, links: () => void) {
  const { h, nav, v } = ui;
  const { route, stage, branch } = focus;
  const { y, reveal, slide } = nav.dock;
  const small = !nav.gutter;
  const list = branch ? [branch] : stage.branches;
  const readiness = !branch && stage.source.kind === 'release'
    ? releaseReadiness(v, route.row.r.id, stage.id) : undefined;
  const coverage = !branch && stage.source.kind === 'verification'
    ? verificationCoverage(v, route.row.r.id, stage.id) : undefined;
  const releaseSteps = !branch && stage.source.kind === 'release'
    ? stage.branches.filter(b => v.result(b.source) === '受阻') : [];
  const runbook = !branch && stage.source.kind === 'release'
    ? [...new Set(stage.branches.flatMap(b => b.source.relatedDocumentIds))]
      .map(id => v.documents.get(id)).find(d => !!d && /检查单|回滚/.test(d.title)) : undefined;
  const height = clamp((nav.d.height - 100) / Math.max(4, list.length), 102, 152);
  const key = branch?.key ?? stage.key;
  return h('section', { className: 'wn-explore' + (small ? ' narrow' : '') + (branch ? ' reading' : ''),
    'data-ink': route.row.hue, 'data-explore': stage.key, 'data-name': stage.source.title,
    'aria-label': route.row.r.title + ' · ' + stage.source.title,
    style: { '--gutter': nav.gutter + 'px', '--pitch': height + 'px' } },
    h('div', { className: 'wn-parent', style: { transform: 'translateY(' + (y - 48) + 'px)' } },
      heading(ui, focus, links), parentLine(ui, focus)),
    h('div', { key, className: 'wn-work-scroll', 'data-work-scroll': key,
      style: { opacity: clamp((reveal - .22) / .78, 0, 1), transform: 'translate(' +
        50 * slide + 'px,' + (1 - reveal) * -18 + 'px)', pointerEvents: reveal < .65 ? 'none' : undefined },
      onScroll: (e: { currentTarget: HTMLElement }) => {
        if (nav.c.key === key) nav.c = { ...nav.c, scroll: e.currentTarget.scrollTop };
      } },
      readiness && h('section', { className: 'wn-readiness', 'data-readiness': readiness.phaseId,
        'aria-label': '发布前验证检查' },
        h('div', { className: 'wn-readiness-main' },
          h('div', { className: 'wn-readiness-head' }, h('b', null, '发布前验证检查'),
            h('small', null, readiness.phaseTitle + ' 与发布步骤 · 派生自已观察的结果，不替代正式发布决策')),
          h('div', { className: 'wn-ready-counts' },
            h('span', { 'data-tone': 'pass' }, h('b', null, readiness.passed), ' 通过'),
            readiness.failed > 0 && h('span', { 'data-tone': 'fail' }, h('b', null, readiness.failed), ' 未通过'),
            readiness.blocked > 0 && h('span', { 'data-tone': 'blocked' }, h('b', null, readiness.blocked), ' 受阻'),
            readiness.active > 0 && h('span', { 'data-tone': 'active' }, h('b', null, readiness.active), ' 进行中'),
            readiness.pending > 0 && h('span', { 'data-tone': 'waiting' }, h('b', null, readiness.pending), ' 待完成'),
            h('span', { 'data-tone': 'waiting' }, '共 ', h('b', null, readiness.total), ' 项')),
          readiness.blockers.length > 0
            ? h('div', { className: 'wn-ready-blockers' }, h('small', null, '尚未全部通过：'),
              readiness.blockers.map(({ task, outcome }) => h('button', { key: task.id, type: 'button',
                className: 'wn-ready-blocker', 'data-ready-go': task.id, 'data-tone': tone(outcome),
                title: task.title + ' · ' + outcome,
                onClick: () => { const node = nav.nodes.get(task.id); if (node) nav.go(node); } },
                h('span', null, task.title), h('b', null, outcome))))
            : h('small', { className: 'wn-ready-clear' }, '验证项均已通过；发布仍需按正式决策确认。'),
          releaseSteps.length > 0 && h('div', { className: 'wn-ready-blockers', 'data-ready-steps': '' },
            h('small', null, '发布步骤受阻：'),
            releaseSteps.map(b => h('button', { key: b.id, type: 'button', className: 'wn-ready-blocker',
              'data-ready-step': b.id, 'data-tone': 'blocked', title: b.source.title + ' · 受阻',
              onClick: () => nav.go(b) }, h('span', null, taskName(b.source, stage.source)), h('b', null, '受阻')))),
          runbook && h('button', { type: 'button', className: 'wn-ready-runbook', 'data-runbook': runbook.id,
            onClick: () => ui.open({ kind: 'document', id: runbook.id, req: route.row.r.id }) },
            icon(h, 'document', 14), '阅读检查单与回滚清单'))),
      coverage && h('section', { className: 'wn-readiness wn-coverage', 'data-coverage': coverage.phaseId,
        'aria-label': '测试覆盖与状态' },
        h('div', { className: 'wn-readiness-main' },
          h('div', { className: 'wn-readiness-head' }, h('b', null, '测试覆盖与状态'),
            h('small', null, stage.source.title + ' · 派生自已观察的测试结果')),
          h('div', { className: 'wn-ready-counts' },
            h('span', { 'data-tone': 'pass' }, h('b', null, coverage.passed), ' 通过'),
            coverage.failed > 0 && h('span', { 'data-tone': 'fail' }, h('b', null, coverage.failed), ' 未通过'),
            coverage.blocked > 0 && h('span', { 'data-tone': 'blocked' }, h('b', null, coverage.blocked), ' 受阻'),
            coverage.active > 0 && h('span', { 'data-tone': 'active' }, h('b', null, coverage.active), ' 进行中'),
            coverage.pending > 0 && h('span', { 'data-tone': 'waiting' }, h('b', null, coverage.pending), ' 待完成'),
            h('span', { 'data-tone': 'waiting' }, '共 ', h('b', null, coverage.total), ' 项')),
          h('small', { className: 'wn-coverage-line' },
            '已形成结论 ', h('b', null, coverage.passed + coverage.failed), ' / ', coverage.total,
            ' 项：通过 ', coverage.passed, '、未通过 ', coverage.failed,
            '；尚无结论 ', coverage.blocked + coverage.active + coverage.pending,
            ' 项：进行中 ', coverage.active, '、受阻 ', coverage.blocked,
            coverage.pending > 0 ? '、待完成 ' + coverage.pending : ''))),
      !list.length && h('p', { className: 'wn-no-activities' }, '此阶段暂无可见分项'),
      list.map(b => h('article', { key: b.key, className: 'wn-work-row', 'data-place': b.key, 'data-work-row': b.key,
        'data-state': v.result(b.source) },
        taskNameplate(ui, stage, b, !!branch), track(ui, stage, b, !!branch))),
      branch && h('div', { className: 'wn-work-body' }, h('aside', { className: 'wn-work-aside', 'data-native': '' },
        connections(ui, branch)), chronology(ui, stage, branch))));
}
