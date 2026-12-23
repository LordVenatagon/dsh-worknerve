import { md } from './data.ts';
import { msg, term } from './locale.ts';
import { mapAssignments } from './layerModel.ts';
import { mapItem, prerequisiteHint, type MineItem } from './personal.ts';
import { captionWidth } from './rail.ts';
import { icon, type UI } from './ui.ts';

function taskHint(ui: UI, item: MineItem) {
  return [msg('我的工作'), item.row.r.title, item.phaseTitle, item.shortTitle, term(item.outcome), ui.nav.caption(item.when)].join(' · ');
}

// In the overview the headline has room for ownership and urgent state.
// Keep the same direct action even when there isn't room for a task name.
export function compactAssignment(ui: UI, req: string) {
  const { h } = ui;
  const tasks = mapAssignments(ui.mine, ui.layers, req);
  const item = mapItem(tasks, ui.v.today);
  if (!item) return;
  const warning = item.tone === 'blocked' ? msg('受阻') : item.tone === 'overdue' ? msg('已超期') : '';
  const label = warning ? msg('我') + ' · ' + warning : msg('我');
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
  const tasks = mapAssignments(ui.mine, ui.layers, req);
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
  const { h, v, mine, nav, unread } = ui;
  if (!mine) return null;
  const changes = nav.world.today.personal;
  const pending = nav.world.today.readings.all.flatMap(({ key }) => {
    const change = unread.has(key) && changes.get(key);
    return change ? [change] : [];
  });
  const lead = pending.find(c => c.reading.complete) ?? pending[0];
  const subjects = new Map<string, Set<string>>();
  for (const item of mine.all) {
    const requests = subjects.get(item.shortTitle) ?? new Set<string>();
    requests.add(item.reqId);
    subjects.set(item.shortTitle, requests);
  }
  const row = (item: MineItem) => {
    const hint = prerequisiteHint(v, item);
    const repeated = !mineReq && subjects.get(item.shortTitle)!.size > 1;
    const subject = repeated ? item.row.r.title : item.shortTitle;
    const context = repeated ? item.shortTitle : item.row.r.title;
    return h('button', { type: 'button', key: item.id, className: 'wn-mine-row tone-' + item.tone,
      'data-mine-task': item.id, 'data-mine-req': item.reqId, 'data-mine-tone': item.tone,
      title: [item.reqId, item.title, term(item.outcome), ui.nav.caption(item.when), hint].filter(Boolean).join(' · '),
      onClick: () => ui.goTask(item) },
      h('i', { className: 'wn-mine-dot' }),
      h('span', { className: 'wn-mine-row-main' }, h('strong', null, subject),
        h('small', null, item.reqId + ' · ' + context + (mineReq ? ' · ' + item.phaseTitle : '')),
        hint && h('small', { 'data-mine-input': item.id }, hint)),
      h('span', { className: 'wn-mine-row-meta' }, h('b', null, term(item.outcome)), h('small', { 'data-overdue': item.overdueDays > 0 }, ui.nav.caption(item.when)),
        item.pendingAgents.length > 0 && h('small', { className: 'wn-mine-agent-badge', 'data-mine-agent-badge': item.pendingAgents.length,
          title: item.pendingAgents.map(a => a.summary).join(' ') }, msg('Agent 待确认 '), item.pendingAgents.length)));
  };
  const selected = mineReq && mapAssignments(mine, ui.layers, mineReq);
  const asOf = nav.today !== v.today && h('time', { dateTime: v.today }, v.todayLabel + ' ' + md(v.today));
  if (mineReq && selected) return h('div', { className: 'wn-mine-pane', 'data-mine-pane': '', 'data-mine-person': mine.personId },
    h('h3', { className: 'wn-mine-heading' }, v.req.get(mineReq)?.title ?? msg('当前需求'), asOf),
    h('div', { className: 'wn-mine-rows' }, selected.length ? selected.map(row)
      : h('p', { className: 'wn-mine-empty' }, ui.layers.enabled == null
        ? msg('当前需求已没有分配给你的未完成工作。') : msg('当前范围内没有可见记录。'))),
    h('button', { type: 'button', className: 'wn-mine-return', onClick: showAll },
      msg('我的全部任务'), icon(h, 'chevron-right')));
  return h('div', { className: 'wn-mine-pane', 'data-mine-pane': '', 'data-mine-person': mine.personId },
    h('div', { className: 'wn-mine-who' },
      h('span', { className: 'wn-face wn-mine-face', 'data-ink': mine.name.charCodeAt(0) % 5 }, mine.name.slice(0, 1)),
      h('div', { className: 'wn-mine-who-main' }, h('b', null, mine.name),
        h('small', null, [mine.title, mine.team].filter(Boolean).join(' · ')),
        h('em', { 'data-mine-binding': mine.binding }, mine.label ?? msg('查看者绑定'))),
      h('button', { type: 'button', className: 'wn-primary wn-mine-return', 'data-mine-return': '',
        'aria-label': msg('回到地图，定位我的工作'), onClick: reset },
        icon(h, 'today', 15), msg('回到地图'))),
    lead && h('button', { type: 'button', className: 'wn-mine-updates', 'data-personal-pending': pending.length,
      onClick: () => ui.summary({ kind: 'activity', personal: true }) },
      h('span', null, h('strong', null, msg('与我相关 · '), pending.length, msg(' 条未查看')),
        h('small', null, lead.reading.req, ' · ', lead.reading.complete && lead.owned ? msg('已完成 ') + lead.owned : lead.reading.title)), icon(h, 'chevron-right', 16)),
    h('h3', { className: 'wn-mine-heading' }, msg('现在 '), h('b', null, mine.current.length), msg(' 项'), asOf,
      h('em', { className: 'wn-mine-total', 'data-mine-total': mine.all.length, 'data-mine-pending': mine.pendingAgents.length },
        (mine.pendingAgents.length > 0 ? msg('待确认建议 ') + mine.pendingAgents.length + ' · ' : '') + msg('共 ') + mine.all.length + msg(' 项'))),
    mine.current.length ? h('div', { className: 'wn-mine-rows' }, mine.current.map(row))
      : h('p', { className: 'wn-mine-empty' }, msg('当前没有明确分配给你的进行中工作。')),
    mine.later.length > 0 && h('h3', { className: 'wn-mine-heading' }, msg('接下来 '), h('b', null, mine.later.length), msg(' 项')),
    mine.later.length > 0 && h('div', { className: 'wn-mine-rows' }, mine.later.map(row)));
}
