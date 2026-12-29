import { md } from '../domain/data.ts';
import { language, msg, term } from '../i18n/locale.ts';
import { mapAssignments } from '../layers/layerModel.ts';
import { hasWorkScope, mapItem, workReason, workScopeLabel, workScopes, type MineItem, type WorkScope } from '../domain/personal.ts';
import { captionWidth } from '../domain/rail.ts';
import { icon, type UI } from '../shell/ui.ts';

export function assignmentsFor(ui: UI, req: string) {
  return ui.workScope
    ? (ui.work?.byReq.get(req) ?? []).filter(t => ui.layers.includes(req, 'task', t.id))
    : mapAssignments(ui.mine, ui.layers, req);
}

export function taskHint(ui: UI, item: MineItem) {
  return [msg('我的工作'), item.row.r.title, item.phaseTitle, item.shortTitle, term(item.outcome),
    ui.nav.caption(item.when), workReason(ui.v, item, ui.workScope ?? 'mine')].filter(Boolean).join(' · ');
}

// In the overview the headline has room for ownership and urgent state.
// Keep the same direct action even when there isn't room for a task name.
export function compactAssignment(ui: UI, req: string) {
  const { h } = ui;
  const tasks = assignmentsFor(ui, req);
  const item = mapItem(tasks, ui.v.today);
  if (!item) return;
  const warning = item.tone === 'blocked' ? msg('受阻') : item.tone === 'overdue' ? msg('已超期') : '';
  const mode = ui.workScope && ui.workScope !== 'mine' ? term(workScopeLabel[ui.workScope]) : msg('我');
  const label = warning && mode === msg('我') ? mode + ' · ' + warning : mode;
  const hint = taskHint(ui, item);
  return { item, width: captionWidth(label, 12),
    button: h('button', { type: 'button', className: 'wn-compact-assignment', 'data-place': item.id,
      'data-mine-task': item.id, 'data-mine-req': req, 'data-mine-tone': item.tone,
      title: hint, 'aria-label': hint, onClick: () => ui.goTask(item) }, label) };
}

// Keep the same task, timing and destination on the large and narrow maps.
// Opening the primary task never detours through a list of other assignments.
export function mapAssignment(ui: UI, req: string) {
  const { h, nav, v } = ui;
  const tasks = assignmentsFor(ui, req);
  if (!tasks.length) return null;
  const item = mapItem(tasks, v.today)!;
  const status = term(item.outcome), when = nav.caption(item.when);
  const stamp = nav.handset && item.plannedDate && !item.overdueDays ? md(item.plannedDate) : when;
  const hint = taskHint(ui, item);
  return h('div', { className: 'wn-assignment', 'data-mine-list': req },
    h('button', { type: 'button', 'data-mine-task': item.id, 'data-mine-req': req,
      'data-place': item.id, 'data-mine-tone': item.tone, title: hint, 'aria-label': hint,
      onClick: () => ui.goTask(item) },
      h('i', null, msg('我')), h('b', null, item.shortTitle), h('span', null, status), h('time', null, stamp)),
    tasks.length > 1 && h('button', { type: 'button', 'data-mine-more': req,
      'aria-label': msg('查看') + item.row.r.title + msg('中我的所有任务'),
      onClick: () => ui.showMine(req) }, '+' + (tasks.length - 1)));
}

export function personalPanel(ui: UI, mineReq: string | undefined, showAll: () => void, reset: () => void) {
  const { h, v, mine, nav, unread, workScope } = ui;
  if (!mine) return null;
  const work = ui.work ?? mine;
  const changes = nav.world.today.personal;
  const pending = nav.world.today.readings.all.flatMap(({ key }) => {
    const change = unread.has(key) && changes.get(key);
    return change ? [change] : [];
  });
  const lead = pending.find(c => c.reading.complete) ?? pending[0];
  const row = (item: MineItem) => {
    const hint = workReason(v, item, workScope ?? 'mine');
    // One grammar for every row: the action first, then the requirement it belongs to.
    return h('button', { type: 'button', key: item.id, className: 'wn-mine-row tone-' + item.tone,
      'data-mine-task': item.id, 'data-mine-req': item.reqId, 'data-mine-tone': item.tone,
      title: [item.reqId, item.title, term(item.outcome), ui.nav.caption(item.when), hint].filter(Boolean).join(' · '),
      onClick: () => ui.goTask(item) },
      h('i', { className: 'wn-mine-dot' }),
      h('span', { className: 'wn-mine-row-main' }, h('strong', null, item.shortTitle),
        h('small', null, item.reqId + ' · ' + item.row.r.title + (mineReq ? ' · ' + item.phaseTitle : '')),
        hint && h('small', { 'data-mine-input': item.id, 'data-work-reason': workScope }, hint)),
      h('span', { className: 'wn-mine-row-meta' }, h('b', null, term(item.outcome)), h('small', { 'data-overdue': item.overdueDays > 0 }, ui.nav.caption(item.when)),
        item.pendingAgents.length > 0 && h('small', { className: 'wn-mine-agent-badge', 'data-mine-agent-badge': item.pendingAgents.length,
          title: item.pendingAgents.map(a => a.summary).join(' ') }, msg('Agent 待确认 '), item.pendingAgents.length)));
  };
  const isUrgent = (item: MineItem) => item.overdueDays > 0 || item.tone === 'blocked' || item.pendingAgents.length > 0;
  const urgentItems = work.current.filter(isUrgent), normalItems = work.current.filter(item => !isUrgent(item));
  const split = urgentItems.length > 0 && normalItems.length > 0;
  const subhead = (label: string, count: number, urgent = false) =>
    h('div', { className: 'wn-mine-subhead' + (urgent ? ' is-urgent' : '') }, label, ' ', h('b', null, count));
  const selected = mineReq && assignmentsFor(ui, mineReq);
  const asOf = nav.today !== v.today && h('time', { dateTime: v.today }, v.todayLabel + ' ' + md(v.today));
  if (mineReq && selected) return h('div', { className: 'wn-mine-pane', 'data-mine-pane': '', 'data-mine-person': mine.personId },
    h('h3', { className: 'wn-mine-heading' }, v.req.get(mineReq)?.title ?? msg('当前需求'), asOf),
    h('div', { className: 'wn-mine-rows' }, selected.length ? selected.map(row)
      : h('p', { className: 'wn-mine-empty' }, workScope ? msg('这个工作视角下没有任务。')
        : ui.layers.enabled == null ? msg('当前需求已没有分配给你的未完成工作。') : msg('当前范围内没有可见记录。'))),
    h('button', { type: 'button', className: 'wn-mine-return', onClick: showAll },
      msg(workScope ? '当前视角的全部任务' : '我的全部任务'), icon(h, 'chevron-right')));
  return h('div', { className: 'wn-mine-pane', 'data-mine-pane': '', 'data-mine-person': mine.personId },
    h('div', { className: 'wn-mine-who' },
      h('span', { className: 'wn-face wn-mine-face', 'data-ink': mine.name.charCodeAt(0) % 5 }, mine.name.slice(0, 1)),
      h('div', { className: 'wn-mine-who-main' }, h('b', null, mine.name),
        h('small', null, [mine.title, mine.team].filter(Boolean).join(' · ')),
        h('em', { 'data-mine-binding': mine.binding }, mine.label ?? msg('查看者绑定'))),
      h('button', { type: 'button', className: 'wn-primary wn-mine-return', 'data-mine-return': '',
        'aria-label': msg(workScope ? '查看地图中的工作' : '回到地图，定位我的工作'), onClick: reset },
        icon(h, workScope ? 'map' : 'today', 15), msg(workScope ? '查看地图中的工作' : '回到地图'))),
    h('div', {
      className: 'wn-work-scope-select',
      role: 'group',
      'aria-label': msg('工作视角'),
      'data-work-scope-select': workScope ?? ''
    },
      h('span', { className: 'wn-work-scope-label' }, msg('工作视角')),
      h('div', {
        className: 'wn-scope-pills',
        role: 'radiogroup',
        'aria-label': msg('工作视角'),
        onKeyDown: (event: KeyboardEvent) => {
          const allOptions: ReadonlyArray<WorkScope | undefined> = [undefined, ...workScopes];
          const currentIdx = allOptions.indexOf(workScope);
          let nextIdx = -1;
          if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIdx = (currentIdx + 1) % allOptions.length;
          else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') nextIdx = (currentIdx - 1 + allOptions.length) % allOptions.length;
          else if (event.key === 'Home') nextIdx = 0;
          else if (event.key === 'End') nextIdx = allOptions.length - 1;
          if (nextIdx < 0) return;
          event.preventDefault();
          event.stopPropagation();
          ui.setWorkScope?.(allOptions[nextIdx]);
          const host = event.currentTarget as HTMLElement | null;
          const buttons = host?.querySelectorAll<HTMLButtonElement>('[data-work-scope-option]');
          buttons?.[nextIdx]?.focus({ preventScroll: true });
        }
      },
        h('button', {
          type: 'button',
          role: 'radio',
          className: 'wn-scope-pill',
          'aria-checked': !workScope,
          'data-work-scope-option': '',
          onClick: () => ui.setWorkScope?.(undefined)
        }, msg('全图')),
        workScopes.map(scope => {
          const count = mine.all.filter(item => hasWorkScope(item, scope)).length;
          return h('button', {
            type: 'button',
            role: 'radio',
            key: scope,
            className: 'wn-scope-pill',
            'aria-checked': workScope === scope,
            'data-work-scope-option': scope,
            onClick: () => ui.setWorkScope?.(scope)
          }, term(workScopeLabel[scope]), h('b', null, count));
        }))),
    !workScope && lead && h('button', { type: 'button', className: 'wn-mine-updates', 'data-personal-pending': pending.length,
      onClick: () => ui.summary({ kind: 'activity', personal: true }) },
      h('span', null, h('strong', null, msg('与我相关 · '), pending.length, msg(' 条未查看')),
        h('small', null, lead.reading.req, ' · ', lead.reading.complete && lead.owned ? msg('已完成 ') + lead.owned : lead.reading.title)), icon(h, 'chevron-right', 16)),
    h('h3', { className: 'wn-mine-heading' }, msg('现在 '), h('b', null, work.current.length), msg(' 项'), asOf,
      h('em', { className: 'wn-mine-total', 'data-mine-total': work.all.length, 'data-mine-pending': work.pendingAgents.length },
        (work.pendingAgents.length > 0 ? msg('待确认建议 ') + work.pendingAgents.length + ' · ' : '') + msg('共 ') + work.all.length + msg(' 项'))),
    work.current.length ? h('div', { className: 'wn-mine-rows' }, split
      ? [subhead(language() === 'en' ? 'Needs attention first' : '需优先处理', urgentItems.length, true), urgentItems.map(row),
        subhead(language() === 'en' ? 'In progress' : '常规推进', normalItems.length), normalItems.map(row)]
      : work.current.map(row))
      : h('p', { className: 'wn-mine-empty' }, msg(workScope ? '这个工作视角下没有进行中的任务。' : '当前没有明确分配给你的进行中工作。')),
    work.later.length > 0 && h('h3', { className: 'wn-mine-heading' }, msg('接下来 '), h('b', null, work.later.length), msg(' 项')),
    work.later.length > 0 && h('div', { className: 'wn-mine-rows' }, work.later.map(row)));
}
