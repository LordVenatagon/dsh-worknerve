import { atlasIcon } from './icons.ts';
import { monthDayLabel, weekdayLabel, type AtlasSelection, type Density, type OkTimeline, type Scope, type Theme, type ViewState } from './model.ts';

type AnyProps = Record<string, any>;

export function TopBar(props: {
  h: any; theme: Theme; stateKind: string; demoOpen: boolean; onToggleTheme: () => void;
  onOpenSearch: () => void; onToggleDemo: () => void; searchTriggerRef: any; demoTriggerRef: any; demoWrapRef: any; demoPopoverRef: any;
  demo: AnyProps;
}) {
  const { h, theme, stateKind, demoOpen } = props;
  const liveLabel = stateKind === 'ready' ? '实时观察'
    : stateKind === 'loading' || stateKind === 'idle' ? '连接中'
      : stateKind === 'granted' ? '已恢复 · 待重读' : '不可用';
  return h('header', { className: 'atlas-topbar', 'data-atlas-topbar': '' },
    h('div', { className: 'atlas-brand' },
      h('span', { className: 'atlas-brand-mark' }, atlasIcon(h, 'brand', 24)),
      h('span', { className: 'atlas-brand-name' }, 'WorkNerve'),
      h('span', { className: 'atlas-brand-sep', 'aria-hidden': 'true' }, '/'),
      h('span', { className: 'atlas-brand-module' }, '需求动态')
    ),
    h('div', { className: 'atlas-topbar-spacer' }),
    h('div', { className: 'atlas-topbar-actions' },
      h('button', {
        type: 'button', className: 'atlas-search-trigger', ref: props.searchTriggerRef, onClick: props.onOpenSearch,
        'aria-label': '搜索需求与对象', 'data-atlas-search-trigger': ''
      }, atlasIcon(h, 'search', 15), h('span', { className: 'atlas-search-label' }, '搜索'), h('kbd', { className: 'atlas-kbd' }, 'Ctrl K')),
      h('div', { className: 'atlas-synth-wrap', ref: props.demoWrapRef },
        h('button', {
          type: 'button', className: 'atlas-synth-trigger', ref: props.demoTriggerRef,
          'aria-haspopup': 'dialog', 'aria-expanded': demoOpen, 'aria-label': '合成数据 · 演示控制',
          'data-atlas-demo-trigger': '', onClick: props.onToggleDemo
        }, h('span', { className: 'atlas-synth-dot', 'aria-hidden': 'true' }),
          h('span', null, '合成数据'), atlasIcon(h, 'chevron-down', 12)),
        demoOpen ? h('div', { ref: props.demoPopoverRef }, DemoPopover({ h, ...props.demo, onClose: props.onToggleDemo })) : null
      ),
      h('span', { className: 'atlas-live-state', 'data-state': stateKind, 'data-atlas-live-state': '', role: 'status' },
        h('i', { 'aria-hidden': 'true' }), liveLabel),
      h('button', {
        type: 'button', className: 'atlas-icon-btn', onClick: props.onToggleTheme,
        'aria-label': theme === 'light' ? '切换到深色主题' : '切换到浅色主题',
        'aria-pressed': theme === 'dark', title: theme === 'light' ? '切换到深色主题' : '切换到浅色主题',
        'data-atlas-theme-toggle': ''
      }, atlasIcon(h, theme === 'light' ? 'moon' : 'sun', 16))
    )
  );
}

export function Heading(props: { h: any; state: ViewState; scope: Scope; summary: readonly Readonly<{ key: string; label: string; tone?: string }>[]; today: string; timeZone: string }) {
  const { h, state, scope, summary, today, timeZone } = props;
  const granted = state.kind === 'unavailable' && state.reason === 'granted';
  return h('section', { className: 'atlas-heading', 'data-atlas-heading': '' },
    h('div', { className: 'atlas-heading-main' },
      h('h1', null, '需求动态'),
      state.kind === 'ready'
        ? h('div', { className: 'atlas-summary', 'aria-label': scope === 'completed' ? '已完成历史范围摘要' : '未归档需求范围摘要', 'data-atlas-summary': '' },
            summary.map(item => h('span', {
              key: item.key, className: 'atlas-summary-item', 'data-tone': item.tone, 'data-atlas-summary-item': item.key
            }, item.label)))
        : h('div', { className: 'atlas-summary atlas-summary-empty', 'data-atlas-summary-empty': '' },
            state.kind === 'loading' || state.kind === 'idle' ? '正在读取获准观察…'
              : granted ? '已恢复授权，等待重新读取'
                : '暂无可显示的需求内容')
    ),
    h('div', { className: 'atlas-observe-date' },
      h('strong', { 'data-atlas-today-label': '' }, monthDayLabel(today) + ' · ' + weekdayLabel(today)),
      h('span', { 'data-atlas-timezone': '' }, timeZone + ' · 观察基准')
    )
  );
}

export function Toolbar(props: {
  h: any; stateKind: string; density: Density; theme: Theme; scope: Scope; notice: string;
  rangeLabel: string; zoomLabel: string;
  onPrevRange: () => void; onNextRange: () => void; onToday: () => void; onFit: () => void;
  onZoomOut: () => void; onZoomIn: () => void; onDensity: (density: Density) => void; onScope: (scope: Scope) => void;
}) {
  const { h, stateKind } = props;
  const disabled = stateKind !== 'ready';
  const toolButton = (label: string, iconName: string, handler: () => void, extra: AnyProps = {}) =>
    h('button', {
      type: 'button', className: 'atlas-tool-btn', 'aria-label': label, title: label,
      onClick: handler, disabled, ...extra
    }, atlasIcon(h, iconName, 15));
  return h('div', { className: 'atlas-toolbar', role: 'toolbar', 'aria-label': '时间与观察工具栏', 'data-atlas-toolbar': '' },
    h('div', { className: 'atlas-tool-group' },
      toolButton('向前移动日期范围', 'chevron-left', props.onPrevRange, { 'data-atlas-range-prev': '' }),
      h('span', { className: 'atlas-range-label', 'data-atlas-range-label': '' }, props.rangeLabel),
      toolButton('向后移动日期范围', 'chevron-right', props.onNextRange, { 'data-atlas-range-next': '' })
    ),
    h('div', { className: 'atlas-tool-sep', 'aria-hidden': 'true' }),
    h('button', { type: 'button', className: 'atlas-tool-btn', onClick: props.onToday, disabled, 'aria-label': '回到今天', 'data-atlas-today': '' },
      atlasIcon(h, 'today', 15), h('span', null, '今天')),
    h('button', { type: 'button', className: 'atlas-tool-btn', onClick: props.onFit, disabled, 'aria-label': '适配全部日期', title: '适配全部日期', 'data-atlas-fit': '' },
      atlasIcon(h, 'fit', 15), h('span', null, '适配')),
    h('div', { className: 'atlas-tool-sep', 'aria-hidden': 'true' }),
    h('div', { className: 'atlas-tool-group', role: 'group', 'aria-label': '时间尺度缩放' },
      toolButton('缩小时间尺度', 'minus', props.onZoomOut, { 'data-atlas-zoom-out': '' }),
      toolButton('放大时间尺度', 'plus', props.onZoomIn, { 'data-atlas-zoom-in': '' }),
      h('span', { className: 'atlas-zoom-readout', 'data-atlas-zoom-readout': '' }, props.zoomLabel)
    ),
    h('div', { className: 'atlas-tool-sep', 'aria-hidden': 'true' }),
    h('div', { className: 'atlas-tool-group' },
      h('span', { className: 'atlas-tool-label' }, '密度'),
      h('div', { className: 'atlas-segmented', role: 'group', 'aria-label': '行密度' },
        h('button', { type: 'button', 'aria-pressed': props.density === 'comfortable', onClick: () => props.onDensity('comfortable'), 'data-atlas-density': 'comfortable' }, '舒适'),
        h('button', { type: 'button', 'aria-pressed': props.density === 'compact', onClick: () => props.onDensity('compact'), 'data-atlas-density': 'compact' }, '紧凑')
      )
    ),
    h('div', { className: 'atlas-tool-sep', 'aria-hidden': 'true' }),
    h('div', { className: 'atlas-tool-group' },
      h('span', { className: 'atlas-tool-label' }, '生命周期'),
      h('select', {
        className: 'atlas-select', 'aria-label': '生命周期筛选', value: props.scope,
        onChange: (event: any) => props.onScope(event.target.value === 'completed' ? 'completed' : 'active'),
        'data-atlas-scope-select': ''
      },
        h('option', { value: 'active' }, '未归档'),
        h('option', { value: 'completed' }, '已完成（历史）')
      )
    ),
    props.notice ? h('span', { className: 'atlas-notice', role: 'status', 'data-atlas-notice': '', title: props.notice }, props.notice) : null,
    h('div', { className: 'atlas-tool-spacer' }),
    h('span', { className: 'atlas-tool-label atlas-source-mode', 'data-atlas-source-mode': '' }, '业务时间 · 合成观察')
  );
}

export function Footer(props: { h: any }) {
  const { h } = props;
  const item = (label: string, mark: any, secondary = false) =>
    h('span', { className: 'atlas-legend-item', 'data-secondary': secondary || undefined }, mark, label);
  return h('footer', { className: 'atlas-footer', 'data-atlas-footer': '' },
    h('div', { className: 'atlas-legend', 'aria-label': '轨迹图例' },
      item('计划轨迹（虚线）', h('i', { className: 'atlas-legend-mark atlas-line-dash', 'aria-hidden': 'true' })),
      item('计划节点', h('i', { className: 'atlas-legend-mark atlas-circle-outline', 'aria-hidden': 'true' })),
      item('当前阶段（空心的强调环）', h('i', { className: 'atlas-legend-mark atlas-circle-current', 'aria-hidden': 'true' })),
      item('计划日期', h('i', { className: 'atlas-legend-mark atlas-flag', 'aria-hidden': 'true' }, atlasIcon(h, 'flag', 11))),
      item('改期事件', h('i', { className: 'atlas-legend-mark atlas-event', 'aria-hidden': 'true' }, atlasIcon(h, 'diamond', 11))),
      item('证据', h('i', { className: 'atlas-legend-mark atlas-event', 'aria-hidden': 'true' }, atlasIcon(h, 'layers', 11)), true)
    ),
    h('div', { className: 'atlas-footer-hint' },
      h('span', null, h('b', null, '日期标尺 / Ctrl+滚轮'), ' 缩放'),
      h('span', null, h('b', null, 'Shift+滚轮'), ' 横移'),
      h('span', null, h('b', null, '拖动'), ' 平移'),
      h('span', { 'data-atlas-actual-legend': '' }, '实际发生时间未知 · 轨迹仅示计划')
    )
  );
}

function DemoPopover(props: AnyProps) {
  const { h, busy, ready, nextSynthetic, currentDate, notice, revokedView, granted, handlers, onClose } = props;
  return h('div', {
    className: 'atlas-demo-popover', role: 'dialog', 'aria-label': '模拟数据与演示控制',
    'data-atlas-demo-popover': '', onClick: (event: any) => event.stopPropagation()
  },
    h('div', { className: 'atlas-demo-head' },
      h('h2', null, '模拟数据 · 演示控制'),
      h('button', { type: 'button', className: 'atlas-icon-btn', onClick: onClose, 'aria-label': '关闭演示控制' }, atlasIcon(h, 'close', 14))
    ),
    h('p', { className: 'atlas-demo-sub' }, '仅本机临时 SQLite/WAL 的合成 R-101 数据，用于试用观察闭环；不会写入企业系统或正式业务。'),
    h('div', { className: 'atlas-demo-section' },
      h('h3', null, '合成来源更新（正式受管读单元链路）'),
      h('div', { className: 'atlas-demo-actions' },
        ready && nextSynthetic ? h('button', {
          type: 'button', className: 'atlas-btn', 'data-variant': 'primary',
          'data-atlas-synthetic-reschedule': nextSynthetic.date, disabled: busy,
          onClick: () => handlers.onReschedule()
        }, '模拟来源改期到 ' + nextSynthetic.date) : null,
        ready && !nextSynthetic ? h('p', { className: 'atlas-insp-note', 'data-atlas-synthetic-idle': '' },
          '内建合成来源已到达当前计划 ' + (currentDate ?? '未知') + '；可继续从外部自动来源同步或换新临时库试用。') : null,
        ready ? h('button', {
          type: 'button', className: 'atlas-btn', 'data-variant': 'danger',
          'data-atlas-synthetic-revoke': '', disabled: busy, onClick: () => handlers.onRevoke()
        }, '模拟来源撤权') : null,
        !ready && revokedView ? h('button', {
          type: 'button', className: 'atlas-btn', 'data-variant': 'primary',
          'data-atlas-synthetic-grant': '', disabled: busy, onClick: () => handlers.onGrant()
        }, '模拟恢复授权') : null,
        !ready ? h('button', {
          type: 'button', className: 'atlas-btn', 'data-variant': granted ? 'primary' : undefined,
          'data-atlas-retry': '', disabled: busy, onClick: () => handlers.onRetry()
        }, '重新连接并读取') : null
      ),
      notice ? h('p', { className: 'atlas-demo-status', role: 'status', 'data-atlas-demo-notice': '' }, notice) : null
    ),
    h('div', { className: 'atlas-demo-foot' },
      '默认内建 provider 只在点击时读取，不自动轮询；若 Host 由运营者配置外部来源，更新会自动经 observe Snapshot 原位刷新。合成撤权立即清空受限内容；恢复授权后点“重新连接并读取”获取新基线。')
  );
}

export function SearchPalette(props: {
  h: any; query: string; onQuery: (q: string) => void; inputRef: any; items: readonly any[];
  layerRef: any; onSelect: (selection: AtlasSelection) => void; onClose: () => void;
}) {
  const { h, query, items } = props;
  const q = query.trim().toLowerCase();
  const matches = items.filter(item => !q || item.id.toLowerCase().includes(q) || item.title.toLowerCase().includes(q));
  const choose = (reqId: string) => props.onSelect({ kind: 'requirement', reqId, focus: 'summary' });
  return h('div', {
    className: 'atlas-command-layer', 'data-atlas-command-layer': '', ref: props.layerRef,
    onMouseDown: (event: any) => { if (event.target === event.currentTarget) props.onClose(); }
  },
    h('div', { className: 'atlas-command', role: 'dialog', 'aria-modal': 'true', 'aria-label': '搜索需求与对象', 'data-atlas-command': '' },
      h('div', { className: 'atlas-command-input-wrap' },
        atlasIcon(h, 'search', 16),
        h('input', {
          ref: props.inputRef, className: 'atlas-command-input', type: 'search', value: query,
          onChange: (event: any) => props.onQuery(event.target.value), 'aria-label': '搜索需求 ID 或标题',
          placeholder: '搜索需求 ID 或标题…', 'data-atlas-search-input': '',
          onKeyDown: (event: any) => {
            if (event.key === 'Enter' && matches.length > 0) { event.preventDefault(); choose(matches[0].id); }
            if (event.key === 'Escape') { event.preventDefault(); props.onClose(); }
          }
        }),
        h('kbd', { className: 'atlas-kbd' }, 'Esc')
      ),
      h('div', { className: 'atlas-command-list', role: 'listbox', 'aria-label': '搜索匹配需求', 'data-atlas-search-results': '' },
        matches.length === 0
          ? h('div', { className: 'atlas-command-empty' }, q ? '没有匹配的获准需求：' + query : '当前没有可定位的需求')
          : [
              h('div', { key: 'label', className: 'atlas-command-group' }, '当前获准范围 · ' + String(matches.length) + ' 项'),
              ...matches.map(item => h('button', {
                key: item.id, type: 'button', role: 'option', className: 'atlas-command-result',
                'data-atlas-search-result': item.id, onClick: () => choose(item.id)
              },
                h('span', { className: 'atlas-command-result-id atlas-num' }, item.id),
                h('strong', null, item.title),
                h('small', null, item.lifecycle === 'completed' ? '已完成' : '未归档')
              ))
            ]
      ),
      h('div', { className: 'atlas-command-foot' }, '仅搜索当前已获准观察范围内的对象', h('span', null, 'Enter 打开首项 · Esc 关闭'))
    )
  );
}
