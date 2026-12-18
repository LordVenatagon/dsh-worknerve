import { projection, rowPitch } from './geometry.ts';
import { verificationRisk } from './progress.ts';
import { traceInfo } from './connections.ts';
import { keyOf, md } from './data.ts';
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
  return h('nav', { className: 'wn-index' + (mobile ? ' compact' : aligned ? ' wn-aligned' + (compact ? ' wn-index-wide' : '') + (dense ? ' dense' : '') : ''), 'aria-label': '需求与当前阶段', 'data-native': '',
    style: nav.backdrop && !mobile ? { opacity: nav.fade, pointerEvents: 'none' } : undefined },
    h('div', { className: 'wn-index-title' },
      h('b', null, trace?.kind === 'person' ? v.name(trace.id) + '参与的需求' : trace ? '相关需求' : label === '进行中' ? '当前进度' : label), aligned ? h('button', { className: 'wn-all', type: 'button', onClick: showAll }, '全部 ', list.length, icon(h, 'chevron-right', 13)) : h('span', null, list.length),
      h('span', { className: 'wn-fill' }), h('span', null, md(v.today), ' · 周', '日一二三四五六'[new Date(v.today).getUTCDay()]),
      control(h, mobile ? 'close' : 'collapse', '收起需求索引', hide)),
    h('div', { className: 'wn-index-list', style: { '--count': Math.max(1, list.length) } },
      list.map(({ row, signal, blocked, change }) => {
        if (!mobile && nav.backdrop && row.r.id === nav.local?.route.row.r.id) return null;
        const { r, late, hue } = row;
        const stage = row.activePhases.map(p => p.title).join('、') || (r.lifecycle === 'completed' ? '已完成' : '阶段未知');
        const mark = marks.get(r.id);
        const risk = !compact && verificationRisk(v, r.id, row.current);
        const onMap = !compact && placed?.has('mark/' + r.id);
        const mine = (mineWork?.byReq.get(r.id) ?? []).filter(item => !placed?.has('my-work/' + item.id));
        const plan = nav.world.byId.get(r.id)?.finish.key;
        const onAxis = plan && placed?.has(plan);
        const due = onAxis ? '' : '交付 ' + md(r.currentPlan);
        const context = [signal, due].filter(Boolean).join('　');
        const material = mark && (trace?.kind === 'person' || mark.target.kind === 'document' || mark.target.kind === 'evidence' || mark.fixed);
        const open = mark && (trace || mark.fixed || mark.label !== '需求说明') && material;
        const hint = [r.id, r.title, stage, signal, risk].filter(Boolean).join(' · ');
        return h('div', { key: r.id, className: 'wn-entry', 'data-ink': hue,
          style: aligned ? { top: y(center(r.id)) - height/2, height } : undefined,
          onFocus: aligned ? () => {
            if (compact) ui.hover(r.id);
            const cy = center(r.id);
            if (y(cy) < 0 || y(cy) > nav.d.height) nav.pan(0, y(cy) - nav.d.height / 2);
          } : undefined,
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
                  owns(row) ? ' · 当前负责' : risk ? ' · ' + risk : blocked && !signal.includes('受阻') ? ' · 受阻' : '',
                  !showMine && mine.length ? (dense ? '我的 ' : ' · 我的 ') + mine.length + ' 项' : ''),
                !dense && row.current && icon(h, 'chevron-right', 12)),
              aligned && !compact && context && h('small', { className: late ? 'wn-danger' : blocked ? 'wn-urgent' : '' }, context)),
            !aligned && !open && h('small', { className: late ? 'wn-danger' : blocked || change ? 'wn-urgent' : '' }, signal)),
          open && h('button', { type: 'button', className: 'wn-shortcut' + (mark.target.kind === 'task' && !mark.fixed ? ' wn-urgent' : ''), 'data-shortcut': mark.target.id,
            'aria-label': mark.label + ' · ' + r.title, title: v.places.get(keyOf(mark.target))?.title + ' · ' + mark.reason,
            onClick: () => ui.read(mark) }, icon(h, mark.fixed ? 'bookmark' : mark.target.kind === 'task' ? 'alert' : mark.target.kind, 15), !dense && !onMap && mark.label),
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
