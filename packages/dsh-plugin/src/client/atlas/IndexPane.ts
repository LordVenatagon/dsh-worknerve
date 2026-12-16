import { atlasIcon } from './icons.ts';
import { currentPhase, latestChange, lifecycleLabel, nextNodeCopy, type AtlasSelection, type Scope, type TimelineRequirementView } from './model.ts';

export function IndexPane(props: {
  h: any; items: readonly TimelineRequirementView[]; today: string; selection: AtlasSelection | null;
  scope: Scope; width: number;
  onSelectRequirement: (item: TimelineRequirementView, trigger: any) => void;
  onSelectChanges: (item: TimelineRequirementView, index: number, trigger: any) => void;
  onResizeStart: (event: any) => void; resizing: boolean;
  onResizeBy: (delta: number) => void; onResizeTo: (value: number) => void;
}) {
  const { h, items, today, selection } = props;
  return h('aside', { className: 'atlas-index-pane', 'aria-label': '需求索引', 'data-atlas-index-pane': '' },
    h('div', { className: 'atlas-index-head' },
      h('span', null, '需求 / 当前阶段'),
      h('span', { className: 'atlas-count atlas-num', 'data-atlas-index-count': '' }, String(items.length) + ' 项')
    ),
    h('div', { className: 'atlas-index-scroll', role: 'list', id: 'atlas-index-list', 'data-atlas-index-list': '',
      'aria-label': props.scope === 'completed' ? '已完成需求（历史）' : '未归档需求' },
      items.map(item => {
        const phase = currentPhase(item);
        const count = nextNodeCopy(item, today);
        const selected = selection !== null && selection.reqId === item.id;
        const requirementSelected = selection?.kind === 'requirement' && selection.reqId === item.id;
        const latest = latestChange(item);
        const changeCount = item.schedule.changes.length;
        return h('div', {
          key: item.id, role: 'listitem', className: 'atlas-index-row' + (selected ? ' is-selected' : '') + (changeCount > 0 ? ' has-changes' : ''),
          'data-atlas-index-row': item.id, 'data-selected': selected ? 'true' : 'false'
        },
          h('button', {
            type: 'button', className: 'atlas-index-hit', 'data-atlas-requirement': item.id,
            'data-atlas-focus-key': 'req:' + item.id, 'aria-pressed': requirementSelected,
            'aria-label': '查看需求 ' + item.id + ' ' + item.title,
            onClick: (event: any) => props.onSelectRequirement(item, event.currentTarget)
          },
            h('span', { className: 'atlas-index-main' },
              h('span', { className: 'atlas-index-title', title: item.title }, item.title),
              h('span', { className: 'atlas-index-meta' },
                h('span', { className: 'atlas-index-phase', 'data-current': phase?.state === 'current' ? 'true' : 'false' },
                  phase ? phase.label : lifecycleLabel(item.lifecycle)),
                h('span', { className: 'atlas-index-id atlas-num', 'data-atlas-requirement-id': '' }, item.id)
              )
            ),
            h('span', { className: 'atlas-countdown', 'data-tone': count.tone, 'data-atlas-countdown': count.tone },
              h('span', { className: 'atlas-countdown-next', 'data-atlas-next-label': '' }, count.label),
              h('span', { className: 'atlas-countdown-primary', 'data-atlas-next-count': '' }, count.primary),
              count.detail ? h('span', { className: 'atlas-countdown-detail atlas-num' }, count.detail) : null
            )
          ),
          changeCount > 0
            ? h('button', {
                type: 'button', className: 'atlas-index-change', 'data-atlas-index-change': item.id,
                'data-atlas-focus-key': 'changes:' + item.id,
                'aria-label': '查看 ' + item.id + ' 的 ' + String(changeCount) + ' 次计划变更',
                onClick: (event: any) => props.onSelectChanges(item, latest ? latest.index : 0, event.currentTarget)
              }, atlasIcon(h, 'diamond', 11), h('span', null, String(changeCount) + ' 次计划变更'))
            : h('span', { className: 'atlas-index-nochange' }, '尚无改期')
        );
      })
    ),
    h('div', {
      className: 'atlas-index-resizer' + (props.resizing ? ' is-dragging' : ''), role: 'separator',
      tabIndex: 0, 'aria-orientation': 'vertical', 'aria-label': '调整需求索引宽度',
      'aria-controls': 'atlas-index-list', 'aria-valuemin': 240, 'aria-valuemax': 420,
      'aria-valuenow': props.width, 'aria-valuetext': props.width + ' 像素；左右方向键调整，每次 8 像素，Shift 32 像素',
      'data-atlas-index-resizer': '', 'data-atlas-index-width': String(props.width),
      onMouseDown: props.onResizeStart,
      onKeyDown: (event: any) => {
        const step = event.shiftKey ? 32 : 8;
        if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') { event.preventDefault(); event.stopPropagation(); props.onResizeBy(-step); }
        else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') { event.preventDefault(); event.stopPropagation(); props.onResizeBy(step); }
        else if (event.key === 'Home') { event.preventDefault(); event.stopPropagation(); props.onResizeTo(240); }
        else if (event.key === 'End') { event.preventDefault(); event.stopPropagation(); props.onResizeTo(420); }
      }
    })
  );
}
