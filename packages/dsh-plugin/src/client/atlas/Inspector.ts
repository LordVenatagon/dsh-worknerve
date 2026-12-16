import { zonedLabel } from './format.ts';
import { atlasIcon } from './icons.ts';
import {
  daysBetween, evidenceById, fullDateLabel, lifecycleLabel, latestChange, monthDayLabel, nextNodeCopy,
  nodeById, nodeStateLabel, shortDate, signedDays, sourceBasisText, type AtlasSelection, type TimelineEvidenceView,
  type TimelineNodeView, type TimelineRequirementView, type TimelineRescheduleView
} from './model.ts';

type Props = {
  h: any; item: TimelineRequirementView; selection: AtlasSelection; timeZone: string; today: string;
  closeRef: any; titleRef: any; onClose: () => void;
  onSelectRequirement: (item: TimelineRequirementView, trigger: any, focus?: 'summary' | 'plan' | 'changes') => void;
  onSelectNode: (item: TimelineRequirementView, nodeId: string, trigger: any) => void;
  onSelectChange: (item: TimelineRequirementView, index: number, trigger: any) => void;
  onSelectEvidence: (item: TimelineRequirementView, evidenceId: string, trigger: any) => void;
};

function basisBox(h: any, change: TimelineRescheduleView, timeZone: string, attrs: Record<string, any> = {}) {
  if (!change.basis) {
    return h('div', { className: 'atlas-basis-box', ...attrs },
      h('strong', null, '来源依据'),
      h('span', null, '来源未提供持久 basis（不从静态证据推断）'));
  }
  return h('div', { className: 'atlas-basis-box', 'data-atlas-source-basis': change.basis.id, ...attrs },
    h('strong', null, change.basis.label),
    h('span', { className: 'atlas-basis-id' }, sourceBasisText(change.basis)),
    h('span', null, '来源观察时间（' + timeZone + '）：' + zonedLabel(change.basis.observedAt, timeZone))
  );
}

function changeRoute(h: any, change: TimelineRescheduleView) {
  const delta = daysBetween(change.prior, change.next);
  return h('div', { className: 'atlas-change-route' },
    h('span', null, fullDateLabel(change.prior)),
    h('span', { className: 'atlas-route-arrow', 'aria-hidden': 'true' }, '→'),
    h('span', { className: 'atlas-route-next' }, fullDateLabel(change.next)),
    delta !== undefined ? h('span', { className: 'atlas-change-delta atlas-num' }, signedDays(delta)) : null
  );
}

function evidenceRows(h: any, props: Props, list: readonly TimelineEvidenceView[]) {
  if (list.length === 0) return h('p', { className: 'atlas-insp-note' }, '无可见证据（可能未提供或未获准，不代表没有依据）。');
  return h('ul', { className: 'atlas-insp-list' }, list.map(evidence => {
    const selected = props.selection.kind === 'evidence' && props.selection.evidenceId === evidence.id;
    return h('li', { key: evidence.id },
      h('button', {
        type: 'button', className: 'atlas-insp-row-btn atlas-insp-evidence-btn' + (selected ? ' is-selected' : ''),
        'data-atlas-evidence': evidence.id, 'aria-label': '查看证据 ' + evidence.label,
        onClick: (event: any) => props.onSelectEvidence(props.item, evidence.id, event.currentTarget)
      },
        atlasIcon(h, 'layers', 13),
        h('span', { className: 'atlas-insp-row-main' },
          h('span', { className: 'atlas-insp-evidence-label' }, evidence.label),
          h('span', { className: 'atlas-insp-evidence-meta' },
            evidence.id + ' · 观察 ' + zonedLabel(evidence.observedAt, props.timeZone) + ' · ' + (evidence.source ?? '来源未知') + (evidence.version !== undefined ? ' v' + evidence.version : ''))
        )
      )
    );
  }));
}

function nodeRows(h: any, props: Props, current?: string) {
  return h('ul', { className: 'atlas-insp-list', 'aria-label': '生命周期阶段' }, props.item.nodes.map(node => {
    const selected = props.selection.kind === 'node' && props.selection.nodeId === node.id;
    return h('li', { key: node.id },
      h('button', {
        type: 'button', className: 'atlas-insp-row-btn' + (selected ? ' is-selected' : '') + (node.state === 'current' ? ' is-current' : ''),
        'data-atlas-inspector-node': node.id, onClick: (event: any) => props.onSelectNode(props.item, node.id, event.currentTarget)
      },
        atlasIcon(h, node.kind === 'milestone' ? 'diamond' : 'dot', 13),
        h('span', { className: 'atlas-insp-node-state' }, nodeStateLabel(node.state)),
        h('span', { className: 'atlas-insp-row-main' }, h('strong', null, node.label)),
        h('span', { className: 'atlas-insp-date atlas-num' }, node.plannedDate ?? '日期未知')
      )
    );
  }));
}

function changeRows(h: any, props: Props) {
  const changes = props.item.schedule.changes;
  if (changes.length === 0) return h('p', { className: 'atlas-insp-note' }, '尚无改期记录；原计划与当前计划相同。');
  return h('ul', { className: 'atlas-insp-list', 'aria-label': '改期历史' }, changes.map((change, index) => {
    const selected = props.selection.kind === 'change' && props.selection.index === index;
    const delta = daysBetween(change.prior, change.next);
    return h('li', { key: index },
      h('button', {
        type: 'button', className: 'atlas-insp-row-btn atlas-insp-change-btn' + (selected ? ' is-selected' : ''),
        'data-atlas-inspector-change': String(index + 1),
        'aria-label': '查看改期 ' + String(index + 1) + '：' + change.prior + ' 到 ' + change.next,
        onClick: (event: any) => props.onSelectChange(props.item, index, event.currentTarget)
      },
        h('span', { className: 'atlas-insp-change-index atlas-num' }, String(index + 1)),
        h('span', { className: 'atlas-insp-row-main' },
          h('strong', null, shortDate(change.prior) + ' → ' + shortDate(change.next) + (delta !== undefined ? ' · ' + signedDays(delta) : '')),
          h('small', null, '发生于 ' + zonedLabel(change.occurredAt, props.timeZone) + ' · ' + (change.basis?.label ?? '来源依据未知'))
        ),
        atlasIcon(h, 'chevron-right', 13)
      )
    );
  }));
}

function requirementView(h: any, props: Props) {
  const { item, selection } = props;
  const requirementFocus = selection.kind === 'requirement' ? selection.focus : undefined;
  const count = nextNodeCopy(item, props.today);
  const latest = latestChange(item);
  const focusIndex = selection.kind === 'requirement' && selection.focus === 'changes' && latest ? latest.index : latest?.index;
  const focusChange = focusIndex !== undefined ? item.schedule.changes[focusIndex] : undefined;
  return [
    h('section', { key: 'keyfact', className: 'atlas-insp-section' },
      h('h3', null, requirementFocus === 'plan' ? '当前计划与下一节点' : '下一节点 · 当前最重要事实'),
      h('div', { className: 'atlas-insp-primary' },
        h('span', { className: 'atlas-insp-kicker' }, item.nextNode ? '下一节点 · ' + count.label : count.label),
        h('span', { className: 'atlas-insp-primary-main', 'data-tone': count.tone, 'data-atlas-inspector-next': '' }, count.primary),
        h('span', { className: 'atlas-insp-primary-sub' },
          count.days !== undefined ? '计划日期（date-only）' + count.detail : count.detail)
      ),
      h('div', { className: 'atlas-insp-actions' },
        item.nextNode ? h('button', {
          type: 'button', className: 'atlas-btn', 'data-atlas-inspector-goto-next': '',
          onClick: (event: any) => props.onSelectNode(item, item.nextNode!.id, event.currentTarget)
        }, '查看下一节点') : null
      )
    ),
    h('section', { key: 'plans', className: 'atlas-insp-section' },
      h('h3', null, '计划对照', h('span', { className: 'atlas-insp-hint' }, 'date-only · 保持原计划')),
      h('div', { className: 'atlas-insp-plans' },
        h('div', { className: 'atlas-insp-plan', 'data-plan': 'original', 'data-atlas-original': '' },
          h('span', { className: 'atlas-insp-plan-label' }, '原计划 · 基线保留'),
          h('span', { className: 'atlas-insp-plan-value' }, item.schedule.original),
          h('span', { className: 'atlas-insp-plan-sub' }, '来源计划日期')
        ),
        h('div', { className: 'atlas-insp-plan', 'data-plan': 'current', 'data-atlas-current': '' },
          h('span', { className: 'atlas-insp-plan-label' }, '当前计划'),
          h('span', { className: 'atlas-insp-plan-value' }, item.schedule.current),
          h('span', { className: 'atlas-insp-plan-sub' }, item.schedule.changes.length > 0 ? String(item.schedule.changes.length) + ' 次已提交改期' : '尚未改期')
        )
      )
    ),
    h('section', { key: 'focus', className: 'atlas-insp-section', 'data-atlas-inspector-focus': 'changes' },
      h('h3', null, '本次变化', h('span', { className: 'atlas-insp-hint' }, focusChange ? '改期 ' + String((focusIndex ?? 0) + 1) + ' / ' + String(item.schedule.changes.length) : '无变更')),
      focusChange
        ? h('div', { className: 'atlas-insp-change-focus', 'data-atlas-inspector-change-focus': String((focusIndex ?? 0) + 1) },
            changeRoute(h, focusChange),
            h('div', { className: 'atlas-change-meta' },
              h('div', null, h('b', null, '发生时间（' + props.timeZone + '）'), zonedLabel(focusChange.occurredAt, props.timeZone)),
              h('div', null, h('b', null, '改期前 / 后'), focusChange.prior + ' → ' + focusChange.next)
            ),
            basisBox(h, focusChange, props.timeZone, { 'data-atlas-focus-basis': '' })
          )
        : h('div', { className: 'atlas-insp-change-focus', 'data-tone': 'muted', 'data-atlas-no-changes': '' },
            h('div', { className: 'atlas-insp-primary-sub' }, '当前没有已提交的改期记录；原计划与当前计划均为 ' + item.schedule.current + '。')
          )
    ),
    h('section', { key: 'nodes', className: 'atlas-insp-section' },
      h('h3', null, '生命周期与阶段', h('span', { className: 'atlas-insp-hint' }, String(item.nodes.length) + ' 个节点')),
      nodeRows(h, props)
    ),
    h('section', { key: 'history', className: 'atlas-insp-section' },
      h('h3', null, '改期历史', h('span', { className: 'atlas-insp-hint' }, String(item.schedule.changes.length) + ' 次')),
      changeRows(h, props),
      item.schedule.changes.length > 0 ? h('p', { className: 'atlas-insp-note' }, '历史保留每次改期前后日期；发生时间按业务时区展示，不将观察时间或计划日期当作发生时间。') : null
    ),
    h('section', { key: 'evidence', className: 'atlas-insp-section' },
      h('h3', null, '获准证据', h('span', { className: 'atlas-insp-hint' }, String(item.evidence.length) + ' 项')),
      evidenceRows(h, props, item.evidence)
    ),
    h('section', { key: 'meta', className: 'atlas-insp-section' },
      h('h3', null, '观察范围与质量'),
      h('dl', { className: 'atlas-insp-kv' },
        h('dt', null, '生命周期'), h('dd', null, lifecycleLabel(item.lifecycle)),
        h('dt', null, '计划覆盖'), h('dd', null, item.schedule.coverage === 'complete' ? '完整' : '未知 / 不完整'),
        h('dt', null, '业务时区'), h('dd', null, props.timeZone),
        h('dt', null, '对象身份'), h('dd', null, item.id + ' · ' + item.title)
      ),
      h('p', { className: 'atlas-insp-note' }, '仅呈现当前获准观察内的合成 R-101 事实；未知字段保持未知，不推断负责人、进度、原因或真实交付状态。')
    )
  ];
}

function nodeView(h: any, props: Props, node: TimelineNodeView) {
  const { item } = props;
  const related = item.evidence.filter(evidence => evidence.nodeId === node.id);
  const count = nextNodeCopy(item, props.today);
  return [
    h('section', { key: 'primary', className: 'atlas-insp-section' },
      h('h3', null, '节点事实'),
      h('div', { className: 'atlas-insp-primary' },
        h('span', { className: 'atlas-insp-kicker' }, node.kind === 'milestone' ? '里程碑' : '生命周期阶段'),
        h('span', { className: 'atlas-insp-primary-main', 'data-tone': node.state === 'current' ? 'accent' : undefined },
          node.plannedDate ? fullDateLabel(node.plannedDate) : '计划日期未知'),
        h('span', { className: 'atlas-insp-primary-sub' },
          nodeStateLabel(node.state) + ' · 字段 plannedDate（date-only）' + (node.plannedDate ? ' ' + node.plannedDate : ' 来源未提供'))
      ),
      h('div', { className: 'atlas-insp-actions' },
        h('button', {
          type: 'button', className: 'atlas-btn', 'data-atlas-inspector-parent': '',
          onClick: (event: any) => props.onSelectRequirement(item, event.currentTarget, 'summary')
        }, '返回需求 ' + item.id)
      )
    ),
    h('section', { key: 'meaning', className: 'atlas-insp-section' },
      h('h3', null, '状态与时间语义'),
      h('dl', { className: 'atlas-insp-kv' },
        h('dt', null, '观察状态'), h('dd', null, h('strong', null, nodeStateLabel(node.state))),
        h('dt', null, '计划日期'), h('dd', null, node.plannedDate ?? '未知（来源未提供）'),
        h('dt', null, '实际发生时间'), h('dd', null, '未知（当前 DTO 未提供实际发生时刻，不推断）'),
        h('dt', null, '与下一节点'), h('dd', null, node.state === 'next' ? count.primary + ' · ' + (node.plannedDate ?? '日期未知') : '当前观察 ' + count.label + '（' + count.primary + '）')
      ),
      h('p', { className: 'atlas-insp-note' }, node.state === 'done'
        ? '已完成是正式 DTO 的当前阶段状态；来源未提供实际完成时刻，此处仅显示计划日期，不把计划日期画成实际已发生轨迹。'
        : node.state === 'current' ? '当前阶段由正式 DTO state=current 明确；来源未提供实际发生时间，时间轴仅以空心计划标记与静态强调环表示当前阶段，不画实线/实心进度，也不推断完成百分比。'
          : '后续节点以空心计划标记显示；未提供日期时不放置到时间轴；实际发生时间仍为未知。')
    ),
    h('section', { key: 'evidence', className: 'atlas-insp-section' },
      h('h3', null, '相关获准证据', h('span', { className: 'atlas-insp-hint' }, String(related.length) + ' 项')),
      related.length > 0
        ? evidenceRows(h, props, related)
        : h('p', { className: 'atlas-insp-note', 'data-atlas-no-related-evidence': '' },
            '当前获准证据中没有直接关联到此节点的条目（0 项）；不把需求级证据当作本节点的关联证据。可在需求 Inspector 查看需求级证据。')
    )
  ];
}

function changeView(h: any, props: Props, index: number) {
  const { item } = props;
  const change = item.schedule.changes[index];
  if (!change) return requirementView(h, props);
  const delta = daysBetween(change.prior, change.next);
  return [
    h('section', { key: 'focus', className: 'atlas-insp-section', 'data-atlas-inspector-focus': 'changes' },
      h('h3', null, '本次变化', h('span', { className: 'atlas-insp-hint' }, '改期 ' + String(index + 1) + ' / ' + String(item.schedule.changes.length))),
      h('div', { className: 'atlas-insp-change-focus', 'data-atlas-inspector-change-focus': String(index + 1) },
        changeRoute(h, change),
        h('div', { className: 'atlas-change-meta' },
          h('div', null, h('b', null, '日期差'), delta === undefined ? '未知' : signedDays(delta) + '（按 date-only 日期计算）'),
          h('div', null, h('b', null, '发生时间（' + props.timeZone + '）'), zonedLabel(change.occurredAt, props.timeZone)),
          h('div', null, h('b', null, '改期前 / 后'), change.prior + ' → ' + change.next)
        ),
        basisBox(h, change, props.timeZone, { 'data-atlas-change-basis': '' })
      ),
      h('p', { className: 'atlas-insp-note' }, '本次变化焦点在查看后保留；只呈现持久改期记录与来源依据，不推断延误原因、责任人变化或业务优先级。')
    ),
    h('section', { key: 'history', className: 'atlas-insp-section' },
      h('h3', null, '改期历史与定位'),
      changeRows(h, props),
      h('div', { className: 'atlas-insp-actions' },
        h('button', {
          type: 'button', className: 'atlas-btn', 'data-atlas-inspector-parent': '',
          onClick: (event: any) => props.onSelectRequirement(item, event.currentTarget, 'changes')
        }, '返回需求与计划'),
        index > 0 ? h('button', {
          type: 'button', className: 'atlas-btn', 'data-atlas-inspector-prev-change': '',
          onClick: (event: any) => props.onSelectChange(item, index - 1, event.currentTarget)
        }, '上一改期') : null,
        index < item.schedule.changes.length - 1 ? h('button', {
          type: 'button', className: 'atlas-btn', 'data-atlas-inspector-next-change': '',
          onClick: (event: any) => props.onSelectChange(item, index + 1, event.currentTarget)
        }, '下一改期') : null
      )
    ),
    h('section', { key: 'evidence', className: 'atlas-insp-section' },
      h('h3', null, '关联获准证据', h('span', { className: 'atlas-insp-hint' }, '独立事实')),
      evidenceRows(h, props, item.evidence),
      h('p', { className: 'atlas-insp-note' }, '证据观察时间与本次改期发生时间、计划日期分别展示；关联证据不自动等同已确认因果。')
    )
  ];
}

function evidenceView(h: any, props: Props, evidence: TimelineEvidenceView) {
  const { item } = props;
  const node = nodeById(item, evidence.nodeId);
  return [
    h('section', { key: 'primary', className: 'atlas-insp-section' },
      h('h3', null, '证据事实'),
      h('div', { className: 'atlas-insp-primary' },
        h('span', { className: 'atlas-insp-kicker' }, '获准证据 · ' + (evidence.source ?? '来源未知')),
        h('span', { className: 'atlas-insp-primary-main' }, fullDateLabel(evidence.observedAt ? zonedLabel(evidence.observedAt, props.timeZone).slice(0, 10) : undefined)),
        h('span', { className: 'atlas-insp-primary-sub' }, '观察时间（' + props.timeZone + '）：' + zonedLabel(evidence.observedAt, props.timeZone))
      )
    ),
    h('section', { key: 'details', className: 'atlas-insp-section' },
      h('h3', null, '来源与关联'),
      h('dl', { className: 'atlas-insp-kv' },
        h('dt', null, '证据名称'), h('dd', null, h('strong', null, evidence.label)),
        h('dt', null, '证据 ID'), h('dd', null, evidence.id),
        h('dt', null, '来源 / 版本'), h('dd', null, (evidence.source ?? '未知') + ' / ' + (evidence.version !== undefined ? 'v' + evidence.version : '版本未知')),
        h('dt', null, '观察时间'), h('dd', null, zonedLabel(evidence.observedAt, props.timeZone) + '（' + props.timeZone + '）'),
        h('dt', null, '关联节点'), h('dd', null, node ? h('button', {
          type: 'button', className: 'atlas-btn', 'data-atlas-inspector-node-link': node.id,
          onClick: (event: any) => props.onSelectNode(item, node.id, event.currentTarget)
        }, node.label) : '未知（' + evidence.nodeId + '）')
      ),
      h('div', { className: 'atlas-insp-actions' },
        h('button', {
          type: 'button', className: 'atlas-btn', 'data-atlas-inspector-parent': '',
          onClick: (event: any) => props.onSelectRequirement(item, event.currentTarget, 'summary')
        }, '返回需求 ' + item.id)
      ),
      h('p', { className: 'atlas-insp-note' }, '观察时间是来源对该证据的记录时刻，不等同于计划日期或改期发生时间；静态证据与本次改期持久来源 basis 独立展示。')
    )
  ];
}

export function Inspector(props: Props) {
  const { h, item, selection } = props;
  let eyebrowIcon = 'layers';
  let eyebrow = '需求对象 · REQUIREMENT';
  let title: any = item.title;
  let sub: any = [
    h('span', { key: 'badge', className: 'atlas-badge', 'data-tone': 'live' }, lifecycleLabel(item.lifecycle)),
    h('span', { key: 'id', className: 'atlas-insp-id atlas-num' }, item.id)
  ];
  let content: any[];
  if (selection.kind === 'node') {
    const node = nodeById(item, selection.nodeId);
    if (node) {
      eyebrowIcon = node.kind === 'milestone' ? 'diamond' : 'dot';
      eyebrow = '生命周期节点 · ' + (node.kind === 'milestone' ? 'MILESTONE' : 'PHASE');
      title = node.label;
      sub = [
        h('span', { key: 'state', className: 'atlas-badge', 'data-tone': node.state === 'current' ? 'accent' : 'muted' }, nodeStateLabel(node.state)),
        h('span', { key: 'req', className: 'atlas-insp-id atlas-num' }, item.id + ' ' + item.title)
      ];
      content = nodeView(h, props, node);
    } else content = requirementView(h, props);
  } else if (selection.kind === 'change') {
    const change = item.schedule.changes[selection.index];
    if (change) {
      eyebrowIcon = 'diamond';
      eyebrow = '改期事件 · CHANGE ' + String(selection.index + 1);
      title = '计划改期 ' + String(selection.index + 1);
      sub = [
        h('span', { key: 'badge', className: 'atlas-badge', 'data-tone': 'accent' }, shortDate(change.prior) + ' → ' + shortDate(change.next)),
        h('span', { key: 'req', className: 'atlas-insp-id atlas-num' }, item.id + ' ' + item.title)
      ];
      content = changeView(h, props, selection.index);
    } else content = requirementView(h, props);
  } else if (selection.kind === 'evidence') {
    const evidence = evidenceById(item, selection.evidenceId);
    if (evidence) {
      eyebrowIcon = 'layers';
      eyebrow = '获准证据 · EVIDENCE';
      title = evidence.label;
      sub = [
        h('span', { key: 'badge', className: 'atlas-badge', 'data-tone': 'muted' }, evidence.id),
        h('span', { key: 'source', className: 'atlas-insp-id' }, evidence.source ?? '来源未知')
      ];
      content = evidenceView(h, props, evidence);
    } else content = requirementView(h, props);
  } else {
    content = requirementView(h, props);
  }
  return h('aside', {
    className: 'atlas-inspector', role: 'complementary', 'aria-label': '对象 Inspector',
    'data-atlas-inspector': selection.kind, 'data-atlas-inspector-id': selection.kind === 'requirement' ? item.id
      : selection.kind === 'node' ? selection.nodeId : selection.kind === 'evidence' ? selection.evidenceId : String(selection.index + 1)
  },
    h('div', { className: 'atlas-inspector-head' },
      h('div', { className: 'atlas-inspector-eyebrow' }, atlasIcon(h, eyebrowIcon, 13), h('span', null, eyebrow)),
      h('h2', { className: 'atlas-inspector-title', id: 'atlas-inspector-title', ref: props.titleRef, tabIndex: -1, 'data-atlas-inspector-title': '' }, title),
      h('div', { className: 'atlas-inspector-sub' }, ...sub),
      h('button', {
        type: 'button', className: 'atlas-icon-btn atlas-inspector-close', ref: props.closeRef, onClick: props.onClose,
        'aria-label': '关闭 Inspector', title: '关闭 Inspector', 'data-atlas-close-inspector': ''
      }, atlasIcon(h, 'close', 15))
    ),
    h('div', { className: 'atlas-inspector-scroll', 'data-atlas-inspector-scroll': '' }, ...content)
  );
}
