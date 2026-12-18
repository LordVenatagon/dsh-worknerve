import { projection, rowPitch } from './geometry.ts';
import { verificationRisk } from './progress.ts';
import { traceInfo } from './connections.ts';
import { keyOf, md } from './data.ts';
import { countdown, finishLabel, urgent } from './signals.ts';
import { control, icon, type UI } from './ui.ts';

// Keep the requirement, its active stage and reading a source independent.
// A missing or ambiguous active stage still has the requirement entrance.
export function dayIndex(ui: UI, hide: () => void, label: string, mobile = false, showAll?: () => void, placed?: ReadonlySet<string>) {
  const { h, nav, v, marks } = ui;
  const mineWork = ui.mine;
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
  // At the default aligned scale each row has room for its personal tasks
  // under the requirement title. On very short rows they collapse to a count
  // so the title and route stay aligned.
  const showMine = mobile || (aligned && height >= 124);
  const compact = aligned && height < 94;
  const dense = compact && height < 41;
  // The aligned map owns the vertical camera. Keep the focused row and a
  // small overscan on either side. The full drawer and search remain intact.
  const inFocus = nav.nodes.get(ui.hot ?? '')?.req;
  const render = aligned && list.length > 48 ? list.filter(({ row }) => {
    const cy = y(center(row.r.id));
    return row.r.id === inFocus || row.r.id === selected || cy > -height * 2 && cy < nav.d.height + height * 2;
  }) : list;
  return h('nav', { className: 'wn-index' + (mobile ? ' compact' : aligned ? ' wn-aligned' + (compact ? ' wn-index-wide' : '') + (dense ? ' dense' : '') : ''), 'aria-label': '需求与当前阶段', 'data-native': '',
    style: nav.backdrop && !mobile ? { opacity: nav.fade, pointerEvents: 'none' } : undefined },
    h('div', { className: 'wn-index-title' },
      h('b', null, trace?.kind === 'person' ? v.name(trace.id) + '参与的需求' : trace ? '相关需求' : label === '进行中' ? '当前进度' : label), aligned ? h('button', { className: 'wn-all', type: 'button', onClick: showAll }, '全部 ', list.length, icon(h, 'chevron-right', 13)) : h('span', null, list.length),
      h('span', { className: 'wn-fill' }), h('span', null, md(v.today), ' · 周', '日一二三四五六'[new Date(v.today).getUTCDay()]),
      control(h, mobile ? 'close' : 'collapse', '收起需求索引', hide)),
    h('div', { className: 'wn-index-list', style: { '--count': Math.max(1, list.length) } },
      render.map(({ row, signal, blocked, change }) => {
        if (!mobile && nav.backdrop && row.r.id === nav.local?.route.row.r.id) return null;
        const { r, late, hue } = row;
        const stage = row.activePhases.map(p => p.title).join('、') || (r.lifecycle === 'completed' ? '已完成' : '阶段未知');
        const mark = marks.get(r.id);
        const risk = !compact && verificationRisk(v, r.id, row.current);
        const onMap = !compact && placed?.has('mark/' + r.id);
        const mine = (mineWork?.byReq.get(r.id) ?? []).filter(item => !placed?.has('my-work/' + item.id));
        const personalCount = !showMine && !compact && aligned && mine.length > 0;
        const plan = nav.world.byId.get(r.id)?.finish.key;
        const onAxis = plan && placed?.has(plan);
        const node = row.nodes[0];
        const deadline = row.delivery;
        const critical = urgent(deadline);
        const atRisk = urgent(node);
        const pending = (nav.world.today.readings.byReq.get(r.id) ?? []).filter(a => ui.unread.has(a.key));
        const live = ui.live.has(r.id);
        const dayText = r.lifecycle === 'completed' ? '已完成' : row.r.scheduleCoverage === 'unknown' ? '排期待核'
          : critical ? finishLabel(row) : atRisk ? '节点' + countdown(node)
          : signal.startsWith('交付 ') && onAxis ? '' : signal;
        const context = [dayText, !onAxis && !dayText.includes(md(r.currentPlan)) && r.lifecycle === 'active'
          ? (critical ? md(r.currentPlan) : '交付 ' + md(r.currentPlan)) : ''].filter(Boolean).join('　');
        const material = mark && (trace?.kind === 'person' || mark.target.kind === 'document' || mark.target.kind === 'evidence' || mark.fixed);
        const open = mark && (trace || mark.fixed || mark.label !== '需求说明') && material;
        const hint = [r.id, r.title, stage, dayText, risk].filter(Boolean).join(' · ');
        return h('div', { key: r.id, className: 'wn-entry', 'data-ink': hue,
          style: aligned ? { top: y(center(r.id)) - height/2, height } : undefined,
          onFocus: aligned ? () => {
            if (compact) ui.hover(r.id);
            const cy = center(r.id);
            if (y(cy) < 0 || y(cy) > nav.d.height) nav.pan(0, y(cy) - nav.d.height / 2);
          } : undefined,
          'data-arrival': live, 'data-pending': !!pending.length, 'data-complete': pending.some(p => p.complete),
          'data-hot': ui.hot === r.id || nav.nodes.get(ui.hot ?? '')?.req === r.id, 'data-active': selected === r.id,
          onMouseEnter: () => ui.hover(r.id), onMouseLeave: () => { if (!compact) ui.hover(null); } },
          h('div', { className: 'wn-seek' },
            h('i', null), h('div', { className: 'wn-entry-main' },
              h('button', { type: 'button', 'data-requirement': r.id, 'data-place': r.id,
                'data-label': aligned ? r.id : undefined, 'data-map-req': compact ? r.id : undefined,
                title: '查看完整需求 · ' + hint, onClick: () => { if (mobile) hide(); nav.go(nav.world.byId.get(r.id)!.title); } },
                h('strong', null, r.title)),
              h('button', { type: 'button', 'data-current': r.id, 'data-place': row.current?.id ?? r.id,
                title: hint, 'aria-label': [r.title, stage, risk].filter(Boolean).join(' · '),
                onClick: () => { if (mobile) hide(); nav.current(r.id); } },
                h('small', null, aligned && !compact && r.id + ' · ', !dense && stage,
                  owns(row) ? ' · 当前负责' : risk ? h('span', { className: 'wn-test-alert' }, ' · ', risk) : blocked && !signal.includes('受阻') ? ' · 受阻' : '',
                  !personalCount && !showMine && mine.length ? (dense ? '我的 ' : ' · 我的 ') + mine.length + ' 项' : ''),
                !dense && row.current && !(aligned && risk) && icon(h, 'chevron-right', 12)),
              aligned && !compact && context && h('div', { className: 'wn-commitments' },
                h('button', { type: 'button', className: 'wn-deadline', 'data-due': r.id,
                  'data-attention': critical ? deadline?.state : atRisk ? node?.state : undefined,
                  'data-tone': critical ? deadline?.state : atRisk ? node?.state : change ? 'change' : 'normal',
                  title: r.title + ' · ' + context,
                  onClick: () => ui.open({ kind: 'requirement', id: r.id }) }, context),
                critical && atRisk && node.date !== deadline?.date && h('button', { type: 'button',
                  className: 'wn-deadline', 'data-tone': node.state, 'data-attention': node.state, 'data-node-alert': node.targetId,
                  title: v.phases.get(node.targetId)?.title + ' · ' + node.date, onClick: () => {
                    const target = nav.nodes.get(node.targetId);
                    if (target) nav.go(target);
                  } }, '节点' + countdown(node)))),
            !aligned && !open && h('small', { className: late ? 'wn-danger' : blocked || change ? 'wn-urgent' : '' }, dayText)),
          open && h('button', { type: 'button', className: 'wn-shortcut' + (mark.target.kind === 'task' && !mark.fixed ? ' wn-urgent' : ''), 'data-shortcut': mark.target.id,
            'aria-label': mark.label + ' · ' + r.title, title: v.places.get(keyOf(mark.target))?.title + ' · ' + mark.reason,
            onClick: () => ui.read(mark) }, icon(h, mark.fixed ? 'bookmark' : mark.target.kind === 'task' ? 'alert' : mark.target.kind, 15), !dense && !onMap && mark.label),
          !compact && (pending.length > 0 || aligned && row.docs.length > 0 || personalCount) && h('div', { className: 'wn-row-links' },
            pending.length > 0 && h('button', { type: 'button', 'data-row-news': r.id,
              onClick: () => ui.summary({ kind: 'activity', req: r.id }) }, icon(h, 'activity', 14),
              pending.some(p => p.complete) && h('span', { 'data-attention': 'complete' }, '任务完成'), pending.length, ' 条新变化'),
            aligned && row.docs.length > 0 && h('button', { type: 'button', 'data-row-docs': r.id,
              onClick: () => ui.summary({ kind: 'assets', req: r.id }) }, icon(h, 'document', 14), row.docs.length, ' 份交付物'),
            personalCount && h('button', { type: 'button', title: mine.map(item => item.title).join('、'),
              onClick: () => ui.goTask(mine[0]) }, '我的 ', mine.length, ' 项')),
          showMine && mine.length > 0 && h('div', { className: 'wn-mine-list', 'data-mine-list': r.id },
            mine.slice(0, 2).map(item => h('button', { key: item.id, type: 'button', className: 'wn-mine-item tone-' + item.tone,
              'data-mine-task': item.id, 'data-mine-req': r.id, 'data-mine-tone': item.tone,
              title: r.id + ' ' + r.title + ' · ' + item.title + ' · ' + item.outcome + ' · ' + item.when,
              onClick: () => ui.goTask(item) },
              h('span', { className: 'wn-mine-own' }, '我'),
              h('span', { className: 'wn-mine-chip-main' }, h('strong', null, item.shortTitle),
                h('small', null, (item.phaseTitle === stage ? '' : item.phaseTitle + ' · ') + item.outcome + ' · ' + item.when)))),
            mine.length > 2 && h('small', { className: 'wn-mine-more' }, '+' + (mine.length - 2))));
      }),
      !list.length && h('p', { className: 'wn-status' }, '当前筛选没有需求')));
}
