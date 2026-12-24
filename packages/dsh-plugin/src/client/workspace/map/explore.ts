import { language, msg, runCount, term } from '../i18n/locale.ts';
import { readyProgress } from '../camera/stageSwipe.ts';
import { atHandContext } from './focusSpotlight.ts';
import { day, keyOf, md, phaseState, taskName, type Target } from '../domain/data.ts';
import { phaseLabels, phaseSummary } from '../domain/phaseTime.ts';
import { comparisons, phaseHint, phaseReferences, phaseRibbon } from './phaseRibbon.ts';
import { clamp, projection, unit, type Branch } from '../domain/geometry.ts';
import { eventLinks } from '../domain/eventLinks.ts';
import { eventText, observedAt, relevance, taskMoments, tone } from '../domain/moments.ts';
import { captionWidth, packCaptions } from '../domain/rail.ts';
import { stageContext } from '../layers/layerView.ts';
import { chronology } from './journal.ts';
import { testResults } from '../domain/testResults.ts';
import { track } from './track.ts';
import { completion, releaseReadiness, verificationCoverage, type Focus } from '../domain/progress.ts';
import { avatar, control, icon, type UI } from '../shell/ui.ts';

function spot(ui: UI, focus: Focus) {
  const { h, marks, v, read } = ui;
  const mark = marks.get(focus.route.row.r.id);
  if (!mark || !v.places.has(keyOf(mark.target))) return null;
  // On phones the source list is below the entire journal. Keep the
  // recommendation on its existing material, or here if it lives upstream.
  if (!ui.nav.gutter && focus.branch && !mark.alternative && !mark.fixed
      && focus.branch.leaves.some(l => l.kind !== 'person' && keyOf(l) === keyOf(mark.target))) return null;
  return h('button', { type: 'button', className: 'wn-relevant', 'data-spot': mark.target.id,
    title: mark.reason, onClick: () => read(mark) }, icon(h, mark.target.kind, 14), mark.label);
}

export function phaseRail(ui: UI, showAll: () => void, hide: () => void) {
  const { h } = ui;
  return h('div', { className: 'wn-index wn-focus-rail', 'data-native': '' },
    h('div', { className: 'wn-index-title' }, control(h, 'undo', msg('返回上个位置'), () => ui.back()),
      h('button', { type: 'button', onClick: showAll, className: 'wn-all' },
        msg('全部需求'), icon(h, 'chevron-down', 14)), h('span', { className: 'wn-fill' }),
      control(h, 'collapse', msg('收起需求索引'), hide)));
}

function stageCaption({ stage }: Focus, width: number) {
  const { source, timing } = stage;
  const { caption } = phaseSummary(source, timing);
  const { actual, plan } = phaseLabels(timing);
  const extra = actual && actual !== caption ? actual : plan && plan !== caption ? plan : undefined;
  const label = term(phaseState[source.state]) + ' · ' + caption;
  if (extra && captionWidth(label + extra, 13) + 48 < width) return { label: label + '　' + extra };
  return { label, extra };
}

function heading(ui: UI, focus: Focus, links: () => void, extra?: string) {
  const { h, nav, v, open } = ui;
  const { route, stage, branch } = focus;
  const { r } = route.row;
  const phase = stage.source;
  const coverage = phase.kind === 'verification' ? verificationCoverage(v, r.id, phase.id) : undefined;
  const label = coverage ? msg('测试明细') : msg('分项进度');
  const info = coverage && [
    msg('已形成结论 ') + (coverage.passed + coverage.failed) + ' / ' + coverage.total + msg(' 项'),
    coverage.passed + msg(' 通过'), coverage.failed + msg(' 未通过'), coverage.blocked + msg(' 受阻'),
    coverage.active + msg(' 进行中'), coverage.pending && coverage.pending + msg(' 待完成'),
    coverage.mixed && coverage.mixed + msg(' 结果不一致'), coverage.unresolved && coverage.unresolved + msg(' 待核')
  ].filter(Boolean).join(' · ');
  const small = !nav.gutter;
  const position = (route.stops.indexOf(stage) + 1) + '/' + route.stops.length;
  return h('div', { className: 'wn-parent-name', 'data-native': '' },
    h('div', null, small && control(h, 'undo', msg('返回上个位置'), () => ui.back()),
      h('button', { type: 'button', className: 'wn-req-name', 'data-current': r.id, title: r.id + ' · ' + r.title,
        onClick: () => ui.visit(route.title) }, r.title),
      h('small', null, r.id), control(h, 'link', msg('关联需求'), links)),
    h('div', null,
      h('button', { type: 'button', className: 'wn-step-position', 'data-stage-list': r.id, 'aria-haspopup': 'dialog',
        title: msg('选择阶段'), 'aria-label': [msg('选择阶段'), position, phase.title].join(' · '),
        onClick: () => ui.chooseStage(route.stops.map(s => s.id)) }, position, icon(h, 'chevron-down', 13)),
      h('button', { type: 'button', className: 'wn-phase-name', 'data-label': phase.id, 'data-place': phase.id,
        onClick: () => branch ? ui.returnToPhase() : open(stage) }, branch && icon(h, 'chevron-left', 14), phase.title),
      h('button', { type: 'button', className: 'wn-phase-total', 'aria-label': label, title: info || label, 'data-coverage': coverage?.phaseId,
        onClick: () => open(stage) }, completion(v, phase), icon(h, 'chevron-right', 14))),
    spot(ui, focus),
    extra && h('small', { className: 'wn-stage-extra', 'data-stage-extra': stage.id }, extra));
}

function parentLine(ui: UI, focus: Focus, label: string, placed?: Set<string>) {
  const { h, nav, open, v } = ui;
  const { stage, route, branch } = focus;
  const { x } = projection(nav.lens, nav.d);
  const w = nav.d.width;
  const i = route.stops.indexOf(stage);
  const adjacent = (direction: number) => {
    const to = route.stops[i + direction];
    if (!to) return null;
    const title = to.source.title;
    const hint = (direction < 0 ? msg('上一阶段') : msg('下一阶段')) + ' · ' + title;
    const progress = clamp(nav.preview * direction / readyProgress, 0, 1);
    const anchor = to.timing.center != null ? x(to.timing.center * unit) : to.date ? x(to.x) : direction < 0 ? 0 : w;
    const center = Math.min(w * .24, w >= 600 ? 86 : 68);
    const position = direction < 0 ? clamp(anchor, center, w * .5 - center) : clamp(anchor, w * .5 + center, w - center);
    return h('button', { type: 'button', className: 'wn-adjacent ' + (direction < 0 ? 'prior' : 'after'),
      'data-go': to.id, 'data-place': to.id, 'data-filling': progress > 0 ? '' : undefined, 'aria-label': hint, title: hint + msg(' · Shift + 滚轮'),
      style: { '--fill': progress * 100 + '%', left: position, right: 'auto', transform: 'translateX(-50%)', maxWidth: center * 2 - 4 }, onClick: () => ui.visit(to) },
      direction < 0 && icon(h, 'arrow', 15), h('span', null, title),
      to.date && w >= 600 && h('small', null, md(to.date)), direction > 0 && icon(h, 'arrow', 15));
  };
  const center = stage.timing.center;
  const at = center != null ? x(center * unit) : stage.date ? x(stage.x) : w / 2;
  const activate = () => branch ? ui.returnToPhase() : open(stage);
  const ribbon = phaseRibbon(ui, route, [stage], 'focus', x, 48, activate);
  const size = Math.min(captionWidth(label, 13), w - 14);
  const pos = clamp(at, size / 2 + 6, w - size / 2 - 6);
  const delivery = x(day(route.row.r.currentPlan) * unit);
  const shared = new Map(stage.branches.flatMap(b => b.leaves.filter(l => relevance(v, stage, b, l) === 'shared')
    .map(l => [l.id, l] as const)));
  const anchors = [...shared.values()].flatMap(item => {
    if (!ui.layers.includes(stage.req, item.kind, item.id)) return [];
    const date = observedAt(v, item);
    if (!date) return [];
    const point = x(v.atDay(date)! * unit);
    const caption = item.title + ' ' + item.detail;
    return [{ item, date, caption, x: point, id: item.id, width: Math.min(330, captionWidth(caption, 13) + 22), priority: 4 }];
  });
  const titles = packCaptions([{ id: 'stage/' + stage.id, width: size, x: pos, priority: 6 },
    ...(Math.abs(delivery - pos) > size / 2 + 53 ? [{ id: 'plan/' + route.row.r.id, width: 94, x: delivery, priority: 5 }] : []),
    ...anchors], w, 12);
  const capAt = titles.get('stage/' + stage.id) ?? pos;
  const planAt = titles.get('plan/' + route.row.r.id);
  const hint = phaseHint(route, stage);
  return h('div', { className: 'wn-parent-axis', 'data-parent-line': route.row.r.id },
    ribbon.targets, phaseReferences(ui, route, [stage], x, 48, ribbon.marked, true, activate),
    comparisons(ui, stage, x, 66),
    h('button', { className: 'wn-stage-time', type: 'button', 'data-stage-time': stage.id,
      'data-place': stage.id, style: { left: capAt, maxWidth: size }, title: hint, 'aria-label': hint,
      onClick: activate }, h('span', null, at < 0 && !ribbon.targets.length ? '← ' : '', label,
      at > w && !ribbon.targets.length ? ' →' : '')),
    planAt != null &&
      h('button', { type: 'button', className: 'wn-parent-delivery', style: { left: planAt },
        onClick: () => open(route.title) }, icon(h, 'flag', 14), msg('交付 '), md(route.row.r.currentPlan)),
    anchors.map(({ id, date, caption, x: point, item }) => {
      const center = titles.get(id);
      if (point < 0 || point > w) return null;
      placed?.add(keyOf(item));
      return h('button', { key: id, type: 'button', className: 'wn-shared-doc', 'data-shared': id,
        title: caption + msg(' · 更新于 ') + v.time(date), 'aria-label': msg('共用资料 · ') + caption,
        style: { left: point }, onClick: () => open(item) },
        center != null ? h('i', null) : icon(h, 'document', 14),
        center != null && h('svg', { className: 'wn-leader', 'aria-hidden': true },
          h('path', { d: 'M0 -6 L' + (center - point) + ' -15', fill: 'none', stroke: 'currentColor' })),
        center != null && h('span', { style: { left: center - point + 12 } }, icon(h, 'document', 14), caption));
    }), adjacent(-1), adjacent(1));
}

function taskNameplate(ui: UI, focus: Focus, b: Branch, links: () => void) {
  const { route, stage, branch } = focus;
  const selected = !!branch;
  const { h, v, nav, open } = ui;
  const t = b.source;
  const mine = !!v.viewer && t.ownerIds.includes(v.viewer.personId);
  const name = taskName(t, stage.source);
  const status = v.result(t);
  const scopes = v.testScopes.get(t.id) ?? [];
  const runs = v.testRuns.get(t.id) ?? [];
  const next = [...v.dependents.get(t.id) ?? []].map(id => v.tasks.get(id))
    .find(task => task && task.requirementId === b.req && task.phaseId !== t.phaseId && ui.layers.includes(b.req, 'task', task.id) &&
      (['受阻', '未通过', '结果不一致', '结果待核'].includes(v.result(task))
        || v.phases.get(task.phaseId)?.kind === 'verification'));
  const downstream = next && v.phases.get(next.phaseId);
  const adjacent = (delta: number) => {
    const siblings = stage.branches.filter(t => t === b || ui.layers.includes(t.req, 'task', t.id));
    const to = siblings[siblings.indexOf(b) + delta];
    return to && control(h, delta < 0 ? 'chevron-left' : 'chevron-right',
      (delta < 0 ? msg('上一项 · ') : msg('下一项 · ')) + taskName(to.source, stage.source), () => ui.visit(to), { 'data-sibling': to.id });
  };
  return h('div', { className: 'wn-work-name', 'data-live': ui.live.has(t.id), 'data-place': t.id },
    selected && h('div', { className: 'wn-trail' },
      !nav.gutter && control(h, 'undo', msg('返回上个位置'), () => ui.back()),
      h('button', { type: 'button', 'data-current': route.row.r.id, title: route.row.r.title, onClick: () => ui.visit(route.title) },
        route.row.r.title), icon(h, 'chevron-right', 13),
      h('button', { type: 'button', 'data-label': stage.id, 'data-place': stage.id, onClick: () => ui.returnToPhase() },
        stage.source.title), control(h, 'link', msg('关联需求'), links)),
    h('button', { type: 'button', 'data-label': t.id, 'data-map-task': t.id, 'data-place': t.id,
      className: 'wn-work-caption', onClick: () => selected ? open(b) : ui.visit(b), title: t.title },
      h('strong', null, name), h('span', { className: 'wn-work-state', 'data-tone': tone(status) }, term(status))),
    h('div', { className: 'wn-owners' }, !t.ownerIds.length && h('small', null, msg('负责人未知')),
      ...t.ownerIds.map(id => h('button', { type: 'button', key: id, 'data-object': selected ? id : undefined,
        onClick: () => open({ kind: 'person', id, req: b.req }) }, avatar(ui, id), v.name(id))),
      mine && h('small', { className: 'wn-self' }, msg('我')),
      selected && h('button', { type: 'button', className: 'wn-more-info', 'aria-label': msg('查看当前对象详情'),
        onClick: () => open(b) }, icon(h, 'info', 15), msg('详情')),
      selected && h('span', { className: 'wn-fill' }), selected && adjacent(-1), selected && adjacent(1)),
    !!runs.length && !selected && h('button', { type: 'button', className: 'wn-run-summary',
      onClick: () => ui.visit(b) }, runCount(runs.length), scopes.length > 1 && ' · ' + scopes.length + msg(' 组验证'), icon(h, 'chevron-right', 13)),
    !selected && next && downstream && h('button', { type: 'button', className: 'wn-handoff',
      'data-next-task': next.id, 'data-tone': tone(v.result(next)), onClick: () => { const to = nav.nodes.get(next.id); if (to) ui.visit(to); },
      title: msg('后续依赖 · ') + next.title + ' · ' + term(v.result(next)) },
      icon(h, 'arrow', 13), taskName(next, downstream), h('b', null, term(v.result(next)))),
    selected && h('small', { className: 'wn-execution' },
      [runs.length ? runCount(runs.length) : '', t.actualDate ? msg('实际 ') + md(t.actualDate) : t.plannedDate ? msg('计划 ') + md(t.plannedDate) : '',
        t.plannedDate && t.actualDate && t.plannedDate !== t.actualDate ? msg('原计划 ') + md(t.plannedDate) : ''].filter(Boolean).join('  ·  ')));
}

function connections(ui: UI, b: Branch) {
  const { h, nav, v } = ui;
  const links = (from: boolean) => [...(from ? v.prerequisites : v.dependents).get(b.id) ?? []].map(id => {
    const task = v.tasks.get(id), node = nav.nodes.get(id);
    const p = task && v.phases.get(task.phaseId);
    if (!node || !task || !p || !ui.layers.includes(task.requirementId, 'task', task.id)) return null;
    const status = v.result(task);
    return h('button', { key: id, type: 'button', 'data-go': id, className: 'wn-work-link',
      onClick: () => ui.visit(node), title: task.title + ' · ' + term(status) },
      icon(h, from ? 'chevron-left' : 'arrow', 16), h('span', null,
        h('small', null, from ? msg('依赖') : msg('影响'), ' · ', p.title, task.requirementId !== b.req ? ' · ' + task.requirementId : ''),
        h('b', null, taskName(task, p)),
        h('small', { className: 'wn-link-state', 'data-tone': tone(status) }, term(status))));
  });
  const rows = [...links(true), ...links(false)].filter(Boolean);
  return rows.length ? h('div', { className: 'wn-work-links' }, rows) : null;
}

function recordLinks(ui: UI, b: Branch) {
  const { nav, h, v, open } = ui;
  const id = nav.c.event;
  if (!id || !v.taskHistory.get(b.id)?.some(e => e.id === id)) return null;
  const signal = v.events.get(id)!;
  const scope = v.testScopes.get(b.id)?.find(s => s.runs.includes(signal));
  const linked = eventLinks(v, id).filter(l => l.target.kind === 'event' && ui.layers.includes(l.target.req ?? b.req, 'event', l.target.id));
  const links = linked.filter(l => l.task !== b.id);
  // Only identify a retest when the source connects the runs and both
  // scope fields are known. Matching dates or a shared task do not suffice.
  const relatedRun = scope?.environment && scope.version && scope.outcome !== '结果待核'
    ? linked.find(l => scope.runs.some(r => r.id === l.target.id && Date.parse(r.at!) !== Date.parse(signal.at!))) : undefined;
  const entry: Target = { kind: 'event', id, req: b.req };
  const selected = ui.compare.some(item => keyOf(item) === keyOf(entry));
  const info = eventText(v, b, signal);
  return h('div', { className: 'wn-follow', 'data-story': id },
    h('div', { className: 'wn-follow-title' }, h('b', null, info.tag, ' · ', v.time(signal.at).slice(5, 16).replace('-', '/')),
      h('button', { type: 'button', 'data-add-event': id, 'aria-pressed': selected, onClick: () => ui.toggleCompare(entry) },
        icon(h, 'layers', 14), selected ? msg('移出观察') : msg('加入观察'))),
    h('button', { type: 'button', 'data-source-event': id, title: info.title, className: 'wn-follow-entry', onClick: () => open(entry) },
      icon(h, 'event', 14), msg('查看来源'), h('small', null, v.events.get(id)?.source), icon(h, 'chevron-right', 14)),
    relatedRun && h('button', { type: 'button', 'data-same-version': relatedRun.target.id,
      className: 'wn-counterpart', onClick: () => ui.followEvent(b.id, relatedRun.target.id),
      title: [signal.environment, signal.version, v.time(relatedRun.at), relatedRun.title].join(' · ') },
      icon(h, 'arrow', 14), Date.parse(relatedRun.at!) > Date.parse(signal.at!) ? msg('同版本复测') : msg('同版本前次执行'),
      h('b', null, relatedRun.caption)),
    links.map(({ target, caption, title, task, source }) => h('button', { type: 'button', key: keyOf(target),
      'data-related': target.id, title: [title, source].filter(Boolean).join(' · '),
      onClick: () => {
        if (target.kind === 'event' && task && nav.nodes.get(task)?.kind === 'task'
            && v.taskHistory.get(task)?.some(e => e.id === target.id)) {
          ui.followEvent(task, target.id);
          return;
        }
        open(target);
      } }, icon(h, target.kind, 14), h('span', null, h('b', null, caption), title))));
}

function shelfItems(ui: UI, focus: Focus) {
  const { stage, branch } = focus;
  if (!branch) return [];
  const req = branch.req;
  return atHandContext(ui.v, stage.source, branch.source)
    .filter(item => ui.layers.includes(item.target.req ?? req, item.target.kind, item.target.id));
}

/** `spotted` is the map's own recommendation when it is already one of the
 * shelf's items: it is rendered once, here, instead of as a second button. */
function atHandShelf(ui: UI, items: ReturnType<typeof shelfItems>, spotted?: ReturnType<UI['marks']['get']>) {
  const { h, open, unread } = ui;
  if (!items.length) return null;
  const en = language() === 'en';
  const fresh = new Set(items.filter(item =>
    (ui.nav.world.today.readings.byTarget.get(item.key) ?? []).some(r => unread.has(r.key))).map(item => item.key));
  // One calm line, scoped to this task: the newest material that has not been looked at.
  const news = items.find(item => fresh.has(item.key));
  const whisper = news && (news.target.kind === 'change'
    ? (en ? 'Delivery date adjusted · check why' : '交付已调整 · 点击核对')
    : news.target.kind === 'document'
      ? (en ? `${news.tag} ${news.detail} updated · compare` : `${news.tag} ${news.detail} 已更新 · 点击对照`)
      : (en ? `${news.tag} updated · open` : `${news.tag} 有更新 · 点击查看`));
  return h('div', { className: 'wn-at-hand', 'aria-label': en ? 'At-hand references' : '手边依据' },
    h('div', { className: 'wn-at-hand-head' },
      h('span', null, en ? 'At hand' : '就在手边'),
      h('small', null, en ? 'Ctrl K to search inside' : 'Ctrl K 搜文档段落')),
    news && whisper && h('button', { type: 'button', className: 'wn-at-hand-whisper', 'data-at-hand-whisper': news.target.id,
      title: news.reason, onClick: () => open(news.target) },
      h('i', { className: 'wn-at-hand-dot', 'aria-hidden': true }), h('span', null, whisper)),
    items.map(item => {
      const mark = spotted && keyOf(spotted.target) === item.key ? spotted : undefined;
      const clauses = item.target.kind === 'document' ? item.clauses?.slice(0, 3) : undefined;
      return h('div', { key: item.key, className: 'wn-at-hand-entry' },
        h('button', {
          type: 'button',
          className: 'wn-at-hand-item',
          'data-at-hand': item.target.id,
          'data-spot': mark?.target.id,
          'data-fresh': fresh.has(item.key) ? 'true' : undefined,
          title: mark?.reason ?? item.reason,
          'aria-label': `${item.tag} · ${item.title} · ${item.detail}`,
          onClick: () => mark ? ui.read(mark) : open(item.target)
        },
        icon(h, item.target.kind, 15),
        h('span', null,
          h('b', null, item.title, fresh.has(item.key) && h('i', { className: 'wn-at-hand-dot', 'aria-hidden': true })),
          h('small', null, item.tag, ' · ', item.detail)),
        icon(h, 'chevron-right', 13)),
        !!clauses?.length && h('div', { className: 'wn-clause-row', role: 'group',
          'aria-label': (en ? 'Jump to clause in ' : '直达条款 · ') + item.title },
        clauses.map(clause => h('button', { key: clause, type: 'button', className: 'wn-clause-chip', 'data-clause': clause,
          title: (en ? 'Open at "' : '打开并定位到「') + clause + (en ? '"' : '」'),
          onClick: () => open({ ...item.target, match: clause }) }, clause))));
    }));
}

type Shelf = ReturnType<typeof shelfItems>;

function freshKeys(ui: UI, items: Shelf) {
  return new Set(items.filter(item =>
    (ui.nav.world.today.readings.byTarget.get(item.key) ?? []).some(r => ui.unread.has(r.key))).map(item => item.key));
}

/** A task link rendered as a spatial card; keeps the `wn-work-link` contract. */
function spatialLinks(ui: UI, b: Branch, from: boolean) {
  const { h, nav, v } = ui;
  return [...(from ? v.prerequisites : v.dependents).get(b.id) ?? []].map(id => {
    const task = v.tasks.get(id), node = nav.nodes.get(id);
    const p = task && v.phases.get(task.phaseId);
    if (!node || !task || !p || !ui.layers.includes(task.requirementId, 'task', task.id)) return null;
    const status = v.result(task);
    return h('button', { key: id, type: 'button', 'data-go': id, className: 'wn-work-link wn-spatial-card wn-spatial-link',
      onClick: () => ui.visit(node), title: task.title + ' · ' + term(status) },
      icon(h, from ? 'chevron-left' : 'arrow', 16), h('span', null,
        h('small', null, from ? msg('依赖') : msg('影响'), ' · ', p.title, task.requirementId !== b.req ? ' · ' + task.requirementId : ''),
        h('b', null, taskName(task, p)),
        h('small', { className: 'wn-link-state', 'data-tone': tone(status) }, term(status))));
  }).filter(Boolean);
}

function docCard(ui: UI, item: Shelf[number], fresh: boolean, mark?: ReturnType<UI['marks']['get']>) {
  const { h, open } = ui;
  const en = language() === 'en';
  const clauses = item.target.kind === 'document' ? item.clauses?.slice(0, 3) : undefined;
  return h('div', { key: item.key, className: 'wn-spatial-card wn-doc-card', 'data-fresh': fresh ? 'true' : undefined },
    h('button', { type: 'button', className: 'wn-card-main', 'data-at-hand': item.target.id,
      'data-spot': mark?.target.id, title: mark?.reason ?? item.reason,
      'aria-label': `${item.tag} · ${item.title} · ${item.detail}`,
      onClick: () => mark ? ui.read(mark) : open(item.target) },
    icon(h, item.target.kind, 16),
    h('span', { className: 'wn-card-text' },
      h('b', null, item.title, fresh && h('i', { className: 'wn-at-hand-dot', 'aria-hidden': true })),
      h('small', null, item.tag, ' · ', item.detail),
      fresh && h('em', { className: 'wn-card-fresh' }, en ? 'Just revised · touches this task' : '刚修订 · 涉及本任务'),
      !!item.excerpt && h('span', { className: 'wn-excerpt' }, item.excerpt))),
    !!clauses?.length && h('div', { className: 'wn-clause-row', role: 'group',
      'aria-label': (en ? 'Jump to clause in ' : '直达条款 · ') + item.title },
    clauses.map(clause => h('button', { key: clause, type: 'button', className: 'wn-clause-chip', 'data-clause': clause,
      title: (en ? 'Open at "' : '打开并定位到「') + clause + (en ? '"' : '」'),
      onClick: () => open({ ...item.target, match: clause }) }, clause))));
}

/** Left zone: what this task stands on, plus the specs to read before acting. */
function upstreamZone(ui: UI, focus: Focus, shelf: Shelf, spotted?: ReturnType<UI['marks']['get']>) {
  const { h } = ui;
  const branch = focus.branch!;
  const en = language() === 'en';
  const fresh = freshKeys(ui, shelf);
  const docs = shelf.filter(item => item.target.kind === 'document');
  const tasks = spatialLinks(ui, branch, true);
  return h('div', { className: 'wn-spatial-col is-upstream', 'data-zone': 'upstream' },
    h('h3', { className: 'wn-spatial-head' }, en ? '← Upstream & specs' : '← 上游依据与规范'),
    tasks, docs.map(item => docCard(ui, item, fresh.has(item.key),
      spotted && keyOf(spotted.target) === item.key ? spotted : undefined)),
    !tasks.length && !docs.length && h('p', { className: 'wn-spatial-empty' }, en ? 'No upstream task or spec linked' : '暂无上游任务或规范文档'));
}

/** Center zone: today's commitment, drift and advisory signals, then the run history when it exists. */
function nowZone(ui: UI, focus: Focus, shelf: Shelf, executed: boolean) {
  const { h, v, open } = ui;
  const { stage } = focus;
  const b = focus.branch!;
  const t = b.source;
  const en = language() === 'en';
  const status = v.result(t);
  const dates = [t.actualDate ? msg('实际 ') + md(t.actualDate) : t.plannedDate ? msg('计划 ') + md(t.plannedDate) : '',
    t.plannedDate && t.actualDate && t.plannedDate !== t.actualDate ? msg('原计划 ') + md(t.plannedDate) : ''].filter(Boolean).join('  ·  ');
  const shifts = shelf.filter(item => item.target.kind === 'change');
  const agents = t.agentActivityIds.flatMap(id => {
    const a = v.activity.get(id);
    return a && ui.layers.includes(b.req, 'activity', id) ? [a] : [];
  });
  const card = h('section', { className: 'wn-spatial-card wn-now-card', 'data-now': t.id, 'data-compact': executed ? 'true' : undefined },
    h('div', { className: 'wn-now-line' },
      h('span', { className: 'wn-work-state', 'data-tone': tone(status) }, term(status)),
      !!dates && h('small', null, dates),
      h('small', null, t.ownerIds.length ? t.ownerIds.map(id => v.name(id)).join('、') : msg('负责人未知'))),
    shifts.map(item => h('button', { key: item.key, type: 'button', className: 'wn-now-shift', 'data-now-shift': item.target.id,
      title: item.reason, onClick: () => open(item.target) },
    icon(h, 'change', 14), h('span', null, item.title, ' · ', item.detail), icon(h, 'chevron-right', 13))),
    agents.map(a => h('button', { key: a.id, type: 'button', className: 'wn-now-agent', 'data-now-agent': a.id,
      title: a.summary, onClick: () => open({ kind: 'activity', id: a.id, req: b.req }) },
    icon(h, 'activity', 14), h('span', null, h('b', null, a.agentName, ' · ', a.activity), h('small', null, a.summary)),
    h('em', { className: 'wn-advisory' }, en ? 'Advisory only' : '仅供参考'))),
    !executed && h('p', { className: 'wn-spatial-empty' }, en ? 'No run log yet. Records will appear here by time once work starts.' : '尚无执行日志，开始记录后将按时间呈现于此'));
  return h('div', { className: 'wn-spatial-col is-now', 'data-zone': 'now', 'data-empty': executed ? undefined : 'true' },
    h('h3', { className: 'wn-spatial-head' }, en ? '● Now & changes' : '● 此刻进展与变更'),
    card, chronology(ui, stage, b));
}

/** Right zone: the concrete things that wait on this task. */
function downstreamZone(ui: UI, focus: Focus) {
  const { h, v, open } = ui;
  const { stage } = focus;
  const b = focus.branch!;
  const en = language() === 'en';
  const tasks = spatialLinks(ui, b, false);
  const verify = stage.source.kind === 'verification' ? undefined
    : v.req.get(b.req)?.phases.find(p => p.kind === 'verification' && p.id !== stage.source.id);
  const cov = verify && ui.layers.includes(b.req, 'phase', verify.id) ? verificationCoverage(v, b.req, verify.id) : undefined;
  return h('div', { className: 'wn-spatial-col is-downstream', 'data-zone': 'downstream' },
    h('h3', { className: 'wn-spatial-head' }, en ? 'Downstream →' : '下游触点 →'),
    tasks,
    !!cov && !!verify && cov.total > 0 && h('button', { type: 'button', className: 'wn-spatial-card wn-pulse-card', 'data-downstream-pulse': verify.id,
      title: cov.phaseTitle, onClick: () => open({ kind: 'phase', id: verify.id, req: b.req }) },
    icon(h, 'arrow', 14), h('span', null, en
      ? `Downstream ${cov.phaseTitle} · ${cov.passed}/${cov.total} passed · peek`
      : `下游 ${cov.phaseTitle} · ${cov.passed}/${cov.total} 项通过 · 点击轻看`)),
    !tasks.length && !cov && h('p', { className: 'wn-spatial-empty' }, en ? 'Nothing downstream depends on this yet' : '暂无下游依赖此任务'));
}

function searchButton(ui: UI) {
  const { h } = ui;
  const en = language() === 'en';
  return h('button', { type: 'button', className: 'wn-aside-search', 'data-aside-search': '',
    onClick: (e: { currentTarget: EventTarget | null }) => (e.currentTarget as HTMLElement).dispatchEvent(
      new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true })) },
  icon(h, 'search', 14), en ? 'Ctrl K search this requirement' : 'Ctrl K 搜当前需求文档');
}

function releasePanel({ v, h, nav, layers, visit }: UI, check: NonNullable<ReturnType<typeof releaseReadiness>>) {
  const gap = check.coverage !== 'complete';
  const pending = check.blockers.concat(check.other);
  const go = (id: string) => {
    const node = nav.nodes.get(id);
    if (node) visit(node);
  };
  return h('section', { className: 'wn-readiness', 'data-readiness': check.phaseId,
    'data-ready-state': gap || pending.length ? 'blocked' : 'clear',
    'data-check-coverage': check.coverage, 'aria-label': msg('发布前验证检查') },
    h('div', null, check.groups.length ? check.groups.map(({ phase, tasks, passed }) =>
      h('button', { type: 'button', key: phase.id, className: 'wn-verification',
        'data-check-phase': phase.id, onClick: () => go(phase.id) },
        h('b', null, phase.title, '　', passed, ' / ', tasks.length, msg(' 项通过')),
        h('small', null, tasks.length < phase.tasks.length ? msg('仅统计直接依赖项，仍需发布决策') : msg('根据已观察的测试结果，仍需发布决策'))))
      : h('p', { className: 'wn-no-activities' }, msg('未提供明确的验证前置'))),
    h('div', { className: 'wn-ready-blockers' },
      gap && h('span', { className: 'wn-check-gap' }, check.unresolvedIds.length
        ? msg('另有 ') + check.unresolvedIds.length + msg(' 项前置待核') : msg('验证范围待核')),
      pending.filter(({ task }) => layers.includes(task.requirementId, 'task', task.id)).map(({ task, outcome }) =>
        h('button', { key: task.id, type: 'button', className: 'wn-ready-blocker', 'data-ready-go': task.id,
          'data-tone': tone(outcome), title: task.title + ' · ' + term(outcome), onClick: () => go(task.id) },
          h('span', null, taskName(task, v.phases.get(task.phaseId)!)), h('b', null, term(outcome)), icon(h, 'chevron-right', 14))),
      !gap && !pending.length && h('span', { className: 'wn-ready-clear' }, msg('已列出的验证项均已通过'))));
}

function stageSummary(ui: UI, { stage }: Focus) {
  const { h, v, layers } = ui;
  const totals = new Map<string, number>();
  for (const { source } of stage.branches) {
    const result = v.result(source);
    totals.set(result, (totals.get(result) ?? 0) + 1);
  }
  return h('div', { className: 'wn-layer-empty', 'data-stage-summary': stage.id },
    h('div', null, h('b', null, stage.source.title, ' · ', term(phaseState[stage.source.state])),
      h('p', null, phaseSummary(stage.source, stage.timing).detail)),
    h('div', null, [...totals].map(([state, count]) => h('span', { key: state, 'data-tone': tone(state) }, term(state), ' ', count))),
    h('button', { type: 'button', onClick: () => ui.open(stage) }, msg('查看当前对象详情')),
    !!totals.size && h('button', { type: 'button', 'data-add-layer': 'tasks',
      onClick: () => layers.select([...(layers.enabled ?? []), 'tasks']) }, msg('显示全部任务')));
}

export function explore(ui: UI, focus: Focus, links: () => void) {
  const { h, nav, v } = ui;
  const { route, stage, branch } = focus;
  const { y, reveal, slide } = nav.dock;
  const small = !nav.gutter;
  const list = branch ? [branch] : stage.branches.filter(b => ui.layers.includes(stage.req, 'task', b.id));
  // A task layer may add tracks, but never replace the other chosen facts.
  // Only discount records with an actual, reachable marker at this scale.
  const placed = !branch && ui.layers.enabled ? new Set<string>() : undefined;
  const caption = stageCaption(focus, nav.d.width);
  const axis = !branch && parentLine(ui, focus, caption.label, placed);
  const tracks = list.map(b => h('article', { key: b.key, className: 'wn-work-row', 'data-place': b.key, 'data-work-row': b.key,
    'data-state': v.result(b.source) },
    !(small && branch) && taskNameplate(ui, focus, b, links), track(ui, stage, b, !!branch, placed)));
  const extras = placed && ui.layers.rows.get(stage.req)?.filter(f =>
    f.target.kind !== 'task' && f.phases.includes(stage.id) && !placed.has(keyOf(f.target)));
  const readiness = !branch && stage.source.kind === 'release'
    ? releaseReadiness(v, route.row.r.id, stage.id) : undefined;
  const releaseBlocked = !!(readiness && (readiness.coverage !== 'complete' || readiness.blockers.length + readiness.other.length > 0));
  const height = clamp((nav.d.height - 100 - (readiness ? 72 : 0)) / Math.max(4, list.length), 108, 152);
  const key = branch?.key ?? stage.key;
  const shelf = shelfItems(ui, focus);
  const mark = branch ? ui.marks.get(branch.req) : undefined;
  // On wide screens the recommendation lives in the shelf when it is already one of its items.
  const spotted = !!mark && !!nav.gutter && mark.target.kind !== 'event' && v.places.has(keyOf(mark.target))
    && shelf.some(item => item.key === keyOf(mark.target));
  // Desktop single-task canvas: upstream | now | downstream. `layers=none` keeps the bare record.
  const spatial = !!branch && !!nav.gutter && ui.layers.enabled?.length !== 0;
  const moments = spatial ? taskMoments(v, branch, ui.layers, nav.c.event).moments : [];
  const executed = moments.some(m => m.event);
  const neighbor = nav.preview && route.stops[route.stops.indexOf(stage) + Math.sign(nav.preview)];
  const progress = Math.min(1, Math.abs(nav.preview) / readyProgress);
  return h('section', { className: 'wn-explore' + (small ? ' narrow' : '') + (branch ? ' reading' : ''),
    'data-ink': route.row.hue, 'data-explore': stage.key, 'data-name': stage.source.title,
    'data-release-blocked': releaseBlocked ? 'true' : undefined,
    'aria-label': route.row.r.title + ' · ' + stage.source.title,
    style: { '--gutter': nav.gutter + 'px', '--pitch': height + 'px' } },
    small && branch && taskNameplate(ui, focus, branch, links),
    !branch && h('div', { className: 'wn-parent', style: { transform: 'translateY(' + (y - 48) + 'px)' } },
      heading(ui, focus, links, caption.extra), axis),
    !!progress && !neighbor && h('div', { className: 'wn-phase-preview wn-phase-edge', 'aria-hidden': true,
      style: { [nav.preview > 0 ? 'right' : 'left']: 0, opacity: Math.min(1, progress * 2) } },
      nav.preview > 0 ? msg('已到最后一个阶段') : msg('已到第一个阶段')),
    !!neighbor && h('div', { className: 'wn-phase-preview', 'aria-hidden': true, 'data-preview-stage': neighbor.id,
      style: { [nav.preview > 0 ? 'right' : 'left']: 0, opacity: Math.min(1, progress * 2.3),
        transform: 'translateX(' + Math.sign(nav.preview) * (1 - progress) * 52 + '%)' } },
      h('i', { style: { width: 100 * progress + '%' } }), h('strong', null, neighbor.source.title), h('b', null, progress >= 1 ? msg('松开切换') : msg('继续滑动切换')), h('small', null, completion(v, neighbor.source)),
      neighbor.branches.filter(b => ui.layers.includes(b.req, 'task', b.id)).slice(0, 4).map(b => h('span', { key: b.id }, taskName(b.source, neighbor.source),
        h('small', null, term(v.result(b.source)))))),
    h('div', { key, className: 'wn-work-scroll', 'data-work-scroll': key,
      style: { opacity: clamp((reveal - .22) / .78, 0, 1), transform: 'translate(' +
        50 * slide + 'px,' + (1 - reveal) * -18 + 'px)', pointerEvents: reveal < .65 ? 'none' : undefined } },
      readiness && releasePanel(ui, readiness),
      !list.length && (ui.layers.enabled ? stageSummary(ui, focus)
        : h('p', { className: 'wn-no-activities' }, msg('此阶段暂无可见分项'))),
      !list.length && !extras?.length && ui.layers.enabled && stageContext(ui, focus),
      extras && extras.length > 2
        ? h('button', { type: 'button', className: 'wn-stage-fact', 'data-stage-more': stage.id,
          onClick: () => ui.layers.inspect({ req: stage.req, keys: extras.map(f => f.key) }) },
          icon(h, 'layers'), stage.source.title, ' · ', msg('相关内容'), ' ', extras.length, icon(h, 'chevron-right', 14))
        : extras?.map(f => h('button', { key: f.key, type: 'button', className: 'wn-stage-fact',
        'data-stage-fact': f.target.id, onClick: () => ui.layers.visit(f.target) },
        icon(h, f.target.kind), h('b', null, f.title), h('span', null, f.detail), h('time', null, f.stamp))),
      tracks,
      branch && spatial && h('div', { className: 'wn-work-body' }, h('aside', { className: 'wn-work-aside', 'data-native': 'task' },
        recordLinks(ui, branch), testResults(ui, branch.source),
        !spotted && ui.marks.get(branch.req)?.target.kind !== 'event' && spot(ui, focus), searchButton(ui)),
      h('div', { className: 'wn-work-main' },
        h('section', { className: 'wn-spatial-canvas', 'data-spatial-task': branch.id, 'data-journal': moments.length ? 'true' : undefined,
          'aria-label': language() === 'en' ? 'Task context' : '任务上下文' },
        upstreamZone(ui, focus, shelf, spotted ? mark : undefined), nowZone(ui, focus, shelf, executed), downstreamZone(ui, focus)))),
      branch && !spatial && h('div', { className: 'wn-work-body' }, h('aside', { className: 'wn-work-aside', 'data-native': 'task' },
        recordLinks(ui, branch), testResults(ui, branch.source),
        !spotted && ui.marks.get(branch.req)?.target.kind !== 'event' && spot(ui, focus),
        !small && atHandShelf(ui, shelf, spotted ? mark : undefined),
        connections(ui, branch)), chronology(ui, stage, branch))));
}
