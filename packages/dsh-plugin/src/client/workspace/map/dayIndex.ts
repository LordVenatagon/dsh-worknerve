import { language, msg, term, weekday } from '../i18n/locale.ts';
import { projection, rowPitch } from '../domain/geometry.ts';
import { assignmentsFor, taskHint } from './personalPanel.ts';
import { rowLayerButton } from '../layers/layerView.ts';
import { mapItem } from '../domain/personal.ts';
import { captionWidth } from '../domain/rail.ts';
import { verificationRisk } from '../domain/progress.ts';
import { traceInfo } from '../domain/connections.ts';
import { keyOf, md } from '../domain/data.ts';
import { countdown, finishLabel, urgent } from '../domain/signals.ts';
import { control, icon, type UI } from '../shell/ui.ts';

// Keep the requirement, its active stage and reading a source independent.
// A missing or ambiguous active stage still has the requirement entrance.
export function dayIndex(ui: UI, hide: () => void, label: string, mobile = false, showAll?: () => void, placed?: ReadonlySet<string>) {
  const { h, nav, v, marks } = ui;
  const ids = new Set(nav.visible.map(route => route.row.r.id));
  const trace = nav.c.trace;
  const list = nav.world.today.entries.filter(it => ids.has(it.row.r.id) && (!trace || traceInfo(nav, it.row)));
  const owns = (row: typeof list[number]['row']) => trace?.kind === 'person'
    && row.activePhases.some(p => p.tasks.some(t => t.ownerIds.includes(trace.id))) ? 1 : 0;
  if (trace?.kind === 'person') list.sort((a, b) => owns(b.row) - owns(a.row));
  const selected = nav.selected?.req;
  const aligned = !mobile && nav.aligned;
  const { y } = projection(nav.lens, nav.d);
  const center = (id: string) => nav.world.byId.get(id)!.center.y;
  if (aligned) list.sort((a,b) => center(a.row.r.id) - center(b.row.r.id));
  const height = rowPitch * nav.lens.z;
  const compact = aligned && height < 94;
  const dense = compact && height < 41;
  const full = (aligned && !compact) || mobile;
  // The aligned map owns the vertical camera. Keep the focused row and a
  // small overscan on either side. The full drawer and search remain intact.
  const inFocus = nav.nodes.get(ui.hot ?? '')?.req;
  const render = aligned && list.length > 48 ? list.filter(({ row }) => {
    const cy = y(center(row.r.id));
    return row.r.id === inFocus || row.r.id === selected || cy > -height * 2 && cy < nav.d.height + height * 2;
  }) : list;
  return h('nav', { className: 'wn-index' + (mobile ? ' compact' : aligned ? ' wn-aligned' + (compact ? ' wn-index-wide' : '') + (dense ? ' dense' : '') : ''), 'aria-label': msg('需求与当前阶段'), 'data-native': '',
    style: nav.backdrop && !mobile ? { opacity: nav.fade, pointerEvents: 'none' } : undefined },
    h('div', { className: 'wn-index-title' },
      h('b', null, trace?.kind === 'person' ? v.name(trace.id) + msg('参与的需求') : trace ? msg('相关需求') : label === msg('进行中') ? msg('当前进度') : label), aligned ? h('button', { className: 'wn-all', type: 'button', onClick: showAll }, msg('全部 '), list.length, icon(h, 'chevron-right', 13)) : h('span', null, list.length),
      h('span', { className: 'wn-fill' }), !aligned && !mobile &&
        h('span', null, md(v.today), ' · ', weekday(new Date(v.today).getUTCDay())),
      control(h, mobile ? 'close' : 'collapse', msg('收起需求索引'), hide)),
    h('div', { className: 'wn-index-list', style: { '--count': Math.max(1, list.length) } },
      render.map(({ row, signal, blocked, change, near }) => {
        if (!mobile && nav.backdrop && row.r.id === nav.local?.route.row.r.id) return null;
        const { r, late, hue } = row;
        const stage = row.activePhases.map(p => p.title).join('、') || (r.lifecycle === 'completed' ? msg('已完成') : msg('阶段未知'));
        const mark = marks.get(r.id);
        const risk = !compact && verificationRisk(v, r.id, row.current);
        const onMap = !compact && placed?.has('mark/' + r.id);
        const mine = assignmentsFor(ui, r.id).filter(item => !placed?.has('my-work/' + item.id));
        const plan = nav.world.byId.get(r.id)?.finish.key;
        const onAxis = plan && placed?.has(plan);
        const node = row.nodes[0];
        const deadline = row.delivery;
        const critical = urgent(deadline);
        const atRisk = urgent(node);
        const pending = (nav.world.today.readings.byReq.get(r.id) ?? []).filter(a => ui.unread.has(a.key));
        const live = ui.live.has(r.id);
        const dayText = ui.layers.enabled ? nav.caption(finishLabel(row)) : r.lifecycle === 'completed' ? msg('已完成') : row.r.scheduleCoverage === 'unknown' ? msg('排期待核')
          : critical ? ui.nav.caption(finishLabel(row)) : atRisk ? (language() === 'en' ? 'Milestone · ' : '节点') + ui.nav.caption(countdown(node))
          : signal.startsWith(msg('交付 ')) && onAxis ? '' : nav.caption(signal);
        const context = ui.layers.enabled ? dayText : r.lifecycle === 'completed' ? '' : r.scheduleCoverage === 'unknown' || critical || atRisk
          || change || (!blocked && near <= 2) ? dayText : !onAxis ? msg('交付 ') + md(r.currentPlan) : '';
        // Allow the heading to wrap before reserving another line for a personal task.
        const taskHeight = captionWidth(r.title, 16) > nav.gutter - 104 ? 136 : 122;
        const showMine = mine.length > 0 && (mobile || aligned && height >= taskHeight && !pending.length);
        const priorityWork = mapItem(mine, v.today)!;
        const needsMe = priorityWork && (priorityWork.at == null || priorityWork.tone === 'overdue'
          || priorityWork.tone === 'blocked' || priorityWork.plannedDate === v.today);
        const material = mark && (trace?.kind === 'person' || mark.target.kind === 'document' || mark.target.kind === 'evidence' || mark.fixed);
        const open = mark && (trace || mark.fixed || mark.label !== msg('需求说明')) && material;
        const hint = [r.id, r.title, stage, dayText, risk].filter(Boolean).join(' · ');
        const shortcut = open && h('button', { type: 'button', className: 'wn-shortcut',
          'data-shortcut': mark.target.id, 'data-fixed': !!mark.fixed,
          'aria-label': mark.label + ' · ' + r.title, 'data-tip': v.places.get(keyOf(mark.target))?.title + ' · ' + mark.reason,
          onClick: () => ui.read(mark) }, icon(h, mark.fixed ? 'bookmark' : mark.target.kind === 'task' ? 'alert' : mark.target.kind, 16),
          !dense && !onMap && !full && mark.label);
        const openTitle = () => { if (mobile) hide(); ui.visit(nav.world.byId.get(r.id)!.title); };
        const openStage = () => { if (mobile) hide(); ui.current(r.id); };
        const status = owns(row) ? msg('当前负责') : risk || (blocked ? msg('受阻') : '');
        const destination = () => ui.goTask(priorityWork);
        const personal = () => ui.showMine(r.id);
        const workHint = mine.map(t => taskHint(ui, t)).join(' / ');
        return h('div', { key: r.id, className: 'wn-entry' + (full ? ' wn-progress-entry' : ''), 'data-ink': hue,
          style: aligned ? { top: y(center(r.id)) - height/2, height } : undefined,
          onFocus: aligned ? () => {
            if (compact) ui.hover(r.id);
            const cy = center(r.id);
            if (y(cy) < 0 || y(cy) > nav.d.height) nav.pan(0, y(cy) - nav.d.height / 2);
          } : undefined,
          'data-arrival': live, 'data-pending': !!pending.length, 'data-complete': pending.some(p => p.complete),
          'data-hot': ui.hot === r.id || nav.nodes.get(ui.hot ?? '')?.req === r.id, 'data-active': selected === r.id,
          onMouseEnter: () => ui.hover(r.id), onMouseLeave: () => { if (!compact) ui.hover(null); } },
          full ? h('div', { className: 'wn-entry-main' },
            h('div', { className: 'wn-entry-heading' },
              h('button', { type: 'button', 'data-requirement': r.id, 'data-place': r.id,
                'data-label': aligned ? r.id : undefined, 'data-tip': msg('查看完整需求 · ') + hint, onClick: openTitle },
                h('strong', null, r.title)),
              h('div', { className: 'wn-reference' },
                h('span', { className: 'wn-ref' }, r.id),
                ui.layers.enabled == null && (shortcut || row.docs.length > 0) && h('div', { className: 'wn-entry-actions' }, shortcut,
                  row.docs.length > 0 && h('button', { type: 'button', 'data-row-docs': r.id,
                    'aria-label': r.title + ' · ' + row.docs.length + msg(' 份交付物'), 'data-tip': msg('查看全部 ') + row.docs.length + msg(' 份交付物'),
                    onClick: () => ui.summary({ kind: 'assets', req: r.id }) }, icon(h, 'layers', 15), row.docs.length)))),
            h('div', { className: 'wn-entry-stage' },
              h('button', { type: 'button', 'data-current': r.id, 'data-place': row.current?.id ?? r.id,
                'data-tip': hint, 'aria-label': [r.title, stage, status].filter(Boolean).join(' · '), onClick: openStage },
                row.current && h('span', { className: 'wn-rank', 'aria-hidden': true },
                  r.phases.indexOf(row.current) + 1, '/', r.phases.length),
                stage, !!row.current && icon(h, 'chevron-right', 13)),
              !nav.inlineRows && rowLayerButton(ui, r.id, true),
              !!status && h('button', { type: 'button', className: 'wn-stage-risk', onClick: openStage }, status),
              mine.length > 0 && !showMine && h('button', { type: 'button', className: 'wn-owned', style: { whiteSpace: 'nowrap' },
                'data-tip': workHint, 'aria-label': r.title + msg(' · 我的 ') + mine.length + msg(' 项 · ') + workHint,
                'data-mine-task': priorityWork.id, 'data-mine-more': mine.length > 1 ? r.id : undefined,
                'data-urgent': !!needsMe, 'data-mine-tone': priorityWork.tone,
                onClick: mine.length > 1 ? personal : destination }, icon(h, 'person', 14),
                mine.length > 1 ? mine.length + msg(' 项') : needsMe ? (priorityWork.at == null ? msg('待排期') :
                  priorityWork.tone === 'overdue' ? msg('已超期') : priorityWork.tone === 'blocked' ? msg('受阻') : nav.caption(msg('今天'))) : msg('我'))),
            h('div', { className: 'wn-commitments' },
              !!context && h('button', { type: 'button', className: 'wn-deadline', 'data-due': r.id, style: { whiteSpace: 'nowrap' },
                'data-attention': critical ? deadline?.state : atRisk && !ui.layers.enabled ? node?.state : undefined,
                'data-tone': critical ? deadline?.state : ui.layers.enabled ? 'normal' : atRisk ? node?.state : change ? 'change' : 'normal',
                'data-tip': [r.title, context, r.scheduleCoverage === 'unknown' ? '' : r.currentPlan].filter(Boolean).join(' · '),
                onClick: () => ui.open({ kind: 'requirement', id: r.id }) },
                icon(h, critical || ui.layers.enabled ? 'flag' : atRisk ? 'clock' : change ? 'change' : 'flag', 14), context),
              (critical || ui.layers.enabled) && atRisk && node.date !== deadline?.date && h('button', { type: 'button',
                className: 'wn-deadline', style: { whiteSpace: 'nowrap' }, 'data-tone': node.state, 'data-attention': node.state, 'data-node-alert': node.targetId,
                'data-tip': v.phases.get(node.targetId)?.title + ' · ' + node.date, onClick: () => {
                  const target = nav.nodes.get(node.targetId);
                  if (target) { if (mobile) hide(); ui.visit(target); }
                } }, (language() === 'en' ? 'Milestone · ' : '节点') + ui.nav.caption(countdown(node))),
              pending.length > 0 && h('button', { type: 'button', 'data-row-news': r.id,
                onClick: () => ui.summary({ kind: 'activity', req: r.id }) }, icon(h, 'activity', 14),
                pending.some(p => p.complete) && h('span', { 'data-attention': 'complete' }, msg('任务完成')), pending.length, msg(' 条新变化'))),
            showMine && h('div', { className: 'wn-personal-row', 'data-mine-list': r.id },
              h('button', { type: 'button', className: 'wn-personal-action',
                'data-mine-task': priorityWork.id, 'data-mine-req': r.id, 'data-mine-tone': priorityWork.tone,
                'data-tip': workHint, onClick: destination },
                icon(h, 'person', 14), priorityWork.shortTitle, h('span', null, ui.nav.caption(priorityWork.when))),
              mine.length > 1 && h('button', { type: 'button', 'data-tip': workHint, 'data-mine-more': r.id,
                'aria-label': msg('查看') + r.title + msg('中我的所有任务'), onClick: personal }, '+' + (mine.length - 1))))
          : h('div', { className: 'wn-seek' },
            h('i', null), h('div', { className: 'wn-entry-main' },
              h('button', { type: 'button', 'data-requirement': r.id, 'data-place': r.id,
                'data-label': aligned ? r.id : undefined, 'data-map-req': compact ? r.id : undefined,
                'data-tip': msg('查看完整需求 · ') + hint, onClick: openTitle }, h('strong', null, r.title)),
              h('button', { type: 'button', 'data-current': r.id, 'data-place': row.current?.id ?? r.id,
                'data-tip': hint, 'aria-label': [r.title, stage, status].filter(Boolean).join(' · '), onClick: openStage },
                h('small', null, !dense && stage, !!status && ' · ' + status,
                  mine.length > 0 && (dense ? msg('我的 ') : msg(' · 我的 ')) + mine.length + msg(' 项')),
                !dense && row.current && icon(h, 'chevron-right', 12)),
              !aligned && !open && h('small', { className: late ? 'wn-danger' : blocked || change ? 'wn-urgent' : '' }, dayText))),
          !full && !nav.inlineRows && (ui.layers.enabled ? rowLayerButton(ui, r.id, true) : shortcut));
      }),
      !list.length && h('p', { className: 'wn-status' }, msg('当前筛选没有需求'))));
}
