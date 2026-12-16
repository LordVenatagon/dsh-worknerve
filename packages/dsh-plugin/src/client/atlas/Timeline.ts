import { zonedLabel } from './format.ts';
import { atlasIcon } from './icons.ts';
import {
  axisTicks, businessDateOfInstant, dateFromDay, estimateTextWidth, isWeekend, monthMarkers, nodeStateLabel, shortDate,
  xForDate, xForDay, type AtlasSelection, type Camera, type Domain, type TimelineRequirementView
} from './model.ts';

export type TimelineMetrics = Readonly<{ rowHeight: number; trackY: number; eventTops: readonly [number, number] }>;

export function Timeline(props: {
  h: any; items: readonly TimelineRequirementView[]; timeZone: string; today: string;
  domain: Domain; camera: Camera; plotWidth: number; metrics: TimelineMetrics; selection: AtlasSelection | null;
  axisRef: any; canvasRef: any;
  emptyTitle: string; emptyBody: string; dragging: boolean;
  onAxisWheel: (event: any) => void; onCanvasWheel: (event: any) => void;
  onCanvasPointerDown: (event: any) => void; onBlankClick: () => void;
  onSelectRequirement: (item: TimelineRequirementView, trigger: any, focus?: 'summary' | 'plan' | 'changes') => void;
  onSelectNode: (item: TimelineRequirementView, nodeId: string, trigger: any) => void;
  onSelectChange: (item: TimelineRequirementView, index: number, trigger: any) => void;
}) {
  const { h, items, timeZone, today, domain, camera, plotWidth, metrics, selection } = props;
  const { pxPerDay, scrollX } = camera;
  const ticks = axisTicks(domain, pxPerDay, scrollX);
  const months = monthMarkers(domain, pxPerDay, scrollX);
  const todayX = xForDate(today, pxPerDay, domain, scrollX);
  const inView = (x: number | undefined, pad = 80) => x !== undefined && x > -pad && x < plotWidth + pad;
  const overview = pxPerDay < 48;
  const microOverview = pxPerDay < 30;
  const clampCenter = (x: number, label: string, fontSize: number, horizontalPadding: number, margin = 6) => {
    const half = (estimateTextWidth(label, fontSize) + horizontalPadding) / 2;
    const min = half + margin;
    const max = Math.max(min, plotWidth - half - margin);
    return Math.max(min, Math.min(max, x));
  };
  const dayLines: { key: string; x: number }[] = [];
  const weekendCols: { key: string; x: number }[] = [];
  for (let day = domain.startDay; day <= domain.endDay; day += 1) {
    const date = dateFromDay(day);
    const x = xForDay(day, pxPerDay, domain, scrollX, 0);
    if (isWeekend(date)) weekendCols.push({ key: date, x });
    dayLines.push({ key: date, x });
  }

  const axis = h('div', {
    className: 'atlas-axis', role: 'slider', tabIndex: 0, 'aria-label': '日期标尺，滚轮缩放时间尺度',
    'aria-valuetext': Math.round(pxPerDay) + ' 像素每天', 'data-atlas-axis': '', ref: props.axisRef,
    onWheel: props.onAxisWheel
  },
    months.filter(marker => inView(marker.x, 140)).map(marker => {
      const width = estimateTextWidth(marker.label, 11.5);
      if (width + 16 > plotWidth) return null;
      const left = Math.min(Math.max(6, marker.x), Math.max(6, plotWidth - width - 8));
      return h('span', { key: marker.key, className: 'atlas-month', style: { left: left + 'px' }, 'data-atlas-month': marker.label }, marker.label);
    }),
    todayX !== undefined && todayX > -40 && todayX < plotWidth + 60
      ? h('span', {
          className: 'atlas-today-tag atlas-num',
          style: { left: clampCenter(todayX, '今天 · ' + shortDate(today).replace('-', '.'), 10.5, 14, 8) + 'px' },
          'data-atlas-today-marker': ''
        }, '今天 · ' + shortDate(today).replace('-', '.'))
      : null,
    ticks.filter(tick => {
      if (!inView(tick.x, 40)) return false;
      const half = estimateTextWidth(String(Number(tick.date.slice(8))), 12.5) / 2 + 5;
      return tick.x - half >= 0 && tick.x + half <= plotWidth;
    }).map(tick =>
      h('span', {
        key: tick.date, className: 'atlas-axis-tick' + (isWeekend(tick.date) ? ' is-weekend' : '') + (tick.date === today ? ' is-today' : ''),
        style: { left: tick.x + 'px' }, 'data-atlas-tick': tick.date, 'aria-hidden': 'true'
      }, String(Number(tick.date.slice(8)))))
  );

  const rows = items.map(item => {
    const selected = selection !== null && selection.reqId === item.id;
    const datedNodes = item.nodes.filter(node => node.plannedDate && /^\d{4}-\d{2}-\d{2}$/.test(node.plannedDate))
      .map(node => ({ node, x: xForDate(node.plannedDate, pxPerDay, domain, scrollX) as number, day: Date.parse(node.plannedDate + 'T00:00:00Z') }))
      .sort((a, b) => a.day - b.day);
    const planPoints = datedNodes.map(entry => entry.x.toFixed(2) + ',' + metrics.trackY).join(' ');
    const actualNodes = datedNodes.filter(entry => entry.node.state === 'done' || entry.node.state === 'current');
    const actualPoints = actualNodes.map(entry => entry.x.toFixed(2) + ',' + metrics.trackY).join(' ');

    const flags: any[] = [];
    const addFlag = (key: string, kind: string, date: string, label: string, onClick: (event: any) => void, aria: string) => {
      const x = xForDate(date, pxPerDay, domain, scrollX) as number;
      if (!(x >= -1 && x <= plotWidth + 1)) return;
      const labelFont = overview ? 10 : 11;
      const horizontal = (overview ? 8 : 12) + 4 + 11; // padding + gap + icon
      const center = clampCenter(x, label, labelFont, horizontal);
      flags.push(h('button', {
        key, type: 'button', className: 'atlas-plan-flag', style: { left: center + 'px' }, 'data-atlas-plan-flag': kind,
        'data-atlas-plan-date': date, 'data-atlas-focus-key': 'flag:' + item.id + ':' + key,
        'aria-label': aria, title: aria, onClick
      }, atlasIcon(h, kind === 'current' ? 'flag' : 'diamond', 11), label));
    };
    const original = item.schedule.original;
    const current = item.schedule.current;
    const changeList = item.schedule.changes;
    if (changeList.length === 0) {
      addFlag('flag-original', 'planned-only', original,
        (original === current ? '原计划 / 当前 ' : '原计划 ') + shortDate(original),
        (event: any) => { event.stopPropagation(); props.onSelectRequirement(item, event.currentTarget, 'plan'); },
        item.id + ' 原计划 ' + original + (original === current ? '，当前计划相同' : '，当前计划 ' + current));
      if (current !== original) {
        addFlag('flag-current', 'current', current, '当前计划 ' + shortDate(current),
          (event: any) => { event.stopPropagation(); props.onSelectRequirement(item, event.currentTarget, 'plan'); },
          item.id + ' 当前计划 ' + current);
      }
    } else {
      addFlag('flag-original', 'original', original, '原计划 ' + shortDate(original),
        (event: any) => { event.stopPropagation(); props.onSelectRequirement(item, event.currentTarget, 'plan'); },
        item.id + ' 原计划 ' + original);
      changeList.forEach((change, index) => {
        const isCurrent = index === changeList.length - 1 && change.next === current;
        const kind = isCurrent ? 'current' : 'intermediate';
        const label = isCurrent ? '当前计划 ' + shortDate(change.next)
          : (index === 0 && changeList.length > 1 ? '中间计划 ' : '改期后 ') + shortDate(change.next);
        addFlag('flag-change-' + index, kind, change.next, label,
          (event: any) => { event.stopPropagation(); props.onSelectChange(item, index, event.currentTarget); },
          item.id + ' ' + label + '（改期 ' + String(index + 1) + ' 后计划日期 ' + change.next + '）');
      });
      if (changeList[changeList.length - 1]?.next !== current) {
        addFlag('flag-current', 'current', current, '当前计划 ' + shortDate(current),
          (event: any) => { event.stopPropagation(); props.onSelectRequirement(item, event.currentTarget, 'plan'); },
          item.id + ' 当前计划 ' + current);
      }
    }

    // Semantic label fit: render "<name> <date>" when adjacent measured
    // estimates fit between real planned dates; otherwise keep real names and
    // let the date axis, plan flags and Inspector carry the exact dates.
    const nodeFont = overview ? 10 : 11;
    const fullText = (node: any) => node.label + ' ' + shortDate(node.plannedDate);
    let fullLabelsFit = !overview;
    if (fullLabelsFit) {
      for (let i = 1; i < datedNodes.length; i += 1) {
        const previous = datedNodes[i - 1];
        const current = datedNodes[i];
        const halfSum = (estimateTextWidth(fullText(previous.node), nodeFont) +
          estimateTextWidth(fullText(current.node), nodeFont) + 8) / 2;
        if (current.x - previous.x < halfSum) { fullLabelsFit = false; break; }
      }
    }
    const compactLabels = !fullLabelsFit;
    const nodes = datedNodes.filter(({ x }) => x >= -2 && x <= plotWidth + 2).map(({ node, x }) => {
      const state = node.state ?? 'unknown';
      const selectedNode = selection?.kind === 'node' && selection.reqId === item.id && selection.nodeId === node.id;
      const label = compactLabels ? node.label : fullText(node);
      const labelCenter = clampCenter(x, label, nodeFont, 4);
      const labelShift = labelCenter - x;
      // Extreme overview: keep every real node glyph/accessible name, but only
      // print the current phase label so adjacent names cannot collide. Dates
      // and identities remain on the axis, flags, glyph aria-labels and Inspector.
      const showLabel = !microOverview || state === 'current';
      return h('button', {
      key: 'node-' + node.id, type: 'button',
        className: 'atlas-node is-' + state + (node.kind === 'milestone' ? ' is-milestone' : '') + (selectedNode ? ' is-selected' : ''),
        style: { left: x + 'px' }, 'data-atlas-node': node.id, 'data-atlas-node-state': state,
        'data-atlas-focus-key': 'node:' + item.id + ':' + node.id,
        'aria-label': node.label + ' · ' + nodeStateLabel(node.state) + ' · 计划日期 ' + (node.plannedDate ?? '未知'),
        onClick: (event: any) => { event.stopPropagation(); props.onSelectNode(item, node.id, event.currentTarget); }
      },
        h('span', { className: 'atlas-node-glyph', 'aria-hidden': 'true' }),
        showLabel ? h('span', {
          className: 'atlas-node-label',
          style: Math.abs(labelShift) > .25 ? { transform: 'translateX(' + labelShift.toFixed(1) + 'px)' } : undefined
        }, label) : null
      );
    });

    // Secondary event rail: real occurredAt anchors in the business timezone,
    // fallback to the changed plan date only when occurredAt is absent/unknown.
    // With more than two committed changes, real events sharing a business date
    // aggregate into a quiet '+N' cluster so fixed-height rows never overlap.
    const eventFont = overview ? 10 : 11;
    const eventHorizontal = (overview ? 8 : 12) + 4 + 11;
    const events: any[] = [];
    if (changeList.length <= 2) {
      changeList.forEach((change, index) => {
        const anchorDate = businessDateOfInstant(change.occurredAt, timeZone) ?? change.next;
        const x = xForDate(anchorDate, pxPerDay, domain, scrollX) as number;
        if (!(x >= -1 && x <= plotWidth + 1)) return;
        const selectedChange = selection?.kind === 'change' && selection.reqId === item.id && selection.index === index;
        const occurred = zonedLabel(change.occurredAt, timeZone);
        const label = '改期 ' + String(index + 1) + ' ' + shortDate(change.prior) + '→' + shortDate(change.next);
        const center = clampCenter(x, label, eventFont, eventHorizontal);
        events.push(h('button', {
          key: 'event-change-' + index, type: 'button',
          className: 'atlas-change-event' + (selectedChange ? ' is-selected' : ''),
          style: { left: center + 'px' }, 'data-lane': String(index % 2), 'data-atlas-change-event': String(index + 1),
          'data-atlas-focus-key': 'change:' + item.id + ':' + index,
          'data-anchor-date': anchorDate,
          'aria-label': '改期 ' + String(index + 1) + '：' + change.prior + ' → ' + change.next + '，发生于 ' + occurred + '（' + timeZone + '）',
          onClick: (event: any) => { event.stopPropagation(); props.onSelectChange(item, index, event.currentTarget); }
        }, atlasIcon(h, 'diamond', 11), h('span', null, label)));
      });
    } else {
      const groups = new Map<string, { date: string; indices: number[] }>();
      changeList.forEach((change, index) => {
        const date = businessDateOfInstant(change.occurredAt, timeZone) ?? change.next;
        const existing = groups.get(date) ?? { date, indices: [] };
        existing.indices.push(index);
        groups.set(date, existing);
      });
      const laneRanges: { min: number; max: number }[][] = [[], []];
      [...groups.values()].sort((a, b) => a.date.localeCompare(b.date)).forEach(group => {
        const x = xForDate(group.date, pxPerDay, domain, scrollX) as number;
        if (!(x >= -1 && x <= plotWidth + 1)) return;
        const label = '改期 ×' + String(group.indices.length) + ' · ' + shortDate(group.date);
        const width = estimateTextWidth(label, eventFont) + eventHorizontal;
        const center = clampCenter(x, label, eventFont, eventHorizontal);
        const range = { min: center - width / 2 - 6, max: center + width / 2 + 6 };
        let lane = laneRanges.findIndex(entries => entries.every(entry => range.max <= entry.min || range.min >= entry.max));
        if (lane < 0) lane = 0;
        laneRanges[lane].push(range);
        const latestIndex = group.indices[group.indices.length - 1];
        const selectedChange = selection?.kind === 'change' && selection.reqId === item.id && group.indices.includes(selection.index);
        const titles = group.indices.map(index => '改期 ' + String(index + 1) + ' ' + changeList[index].prior + '→' + changeList[index].next).join('、');
        events.push(h('button', {
          key: 'event-cluster-' + group.date, type: 'button',
          className: 'atlas-change-event' + (selectedChange ? ' is-selected' : ''),
          style: { left: center + 'px' }, 'data-lane': String(lane),
          'data-atlas-change-cluster': group.date, 'data-atlas-change-count': String(group.indices.length),
          'data-atlas-focus-key': 'cluster:' + item.id + ':' + group.date,
          'data-anchor-date': group.date,
          'aria-label': group.date + '：' + titles + '（共 ' + String(group.indices.length) + ' 次改期）',
          onClick: (event: any) => { event.stopPropagation(); props.onSelectChange(item, latestIndex, event.currentTarget); }
        }, atlasIcon(h, 'diamond', 11), h('span', null, label)));
      });
    }

    return h('div', {
      key: item.id, className: 'atlas-row' + (selected ? ' is-selected' : ''), role: 'group',
      'aria-label': item.id + ' ' + item.title + ' 时间轨迹', 'data-atlas-row': item.id, 'data-selected': selected ? 'true' : 'false'
    },
      selected ? h('span', { className: 'atlas-row-tint', 'aria-hidden': 'true' }) : null,
      datedNodes.length > 1
        ? h('svg', { className: 'atlas-track-svg', 'aria-hidden': 'true', focusable: 'false', 'data-atlas-tracks': '' },
            h('polyline', { points: planPoints, className: 'atlas-track-plan', 'data-atlas-track': 'plan' }),
            actualNodes.length > 1
              ? h('polyline', { points: actualPoints, className: 'atlas-track-actual', 'data-atlas-track': 'actual' })
              : null
          )
        : null,
      ...flags,
      ...nodes,
      ...events
    );
  });

  return h('div', { className: 'atlas-stage' },
    axis,
    h('div', {
      className: 'atlas-canvas' + (props.dragging ? ' is-dragging' : ''), 'data-atlas-canvas': '', ref: props.canvasRef,
      onWheel: props.onCanvasWheel, onMouseDown: props.onCanvasPointerDown,
      onClick: (event: any) => {
        if (event.target?.closest?.('button')) return;
        props.onBlankClick();
      }
    },
      h('div', { className: 'atlas-canvas-back', 'aria-hidden': 'true' },
        weekendCols.map(col => h('span', { key: col.key, className: 'atlas-weekend-col', style: { left: col.x + 'px', width: pxPerDay + 'px' } })),
        dayLines.filter(line => line.x > -1 && line.x < plotWidth + 1).map(line =>
          h('span', { key: line.key, className: 'atlas-grid-line', style: { left: line.x + 'px' } })),
        todayX !== undefined && todayX >= 0 && todayX <= plotWidth
          ? h('span', { className: 'atlas-grid-today', style: { left: todayX + 'px' }, 'data-atlas-today-line': '' })
          : null
      ),
      h('div', { className: 'atlas-rows', 'data-atlas-rows': '' }, ...rows),
      items.length === 0 ? h('div', { className: 'atlas-empty-canvas' },
        h('strong', null, props.emptyTitle),
        h('span', null, props.emptyBody)
      ) : null,
      items.length > 0 ? h('div', { className: 'atlas-canvas-hint', 'aria-hidden': 'true' },
        atlasIcon(h, 'info', 13), h('span', null, '选择需求、轨迹节点、阶段或改期事件，打开对象 Inspector')) : null
    )
  );
}
