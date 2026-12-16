import { zonedLabel } from './format.ts';
import { atlasIcon } from './icons.ts';
import {
  axisTicks, businessDateOfInstant, dateFromDay, estimateTextWidth, isWeekend, monthMarkers, nodeStateLabel, shortDate,
  xForDate, xForDay, type AtlasSelection, type Camera, type Domain, type TimelineRequirementView
} from './model.ts';

export type TimelineMetrics = Readonly<{
  rowHeight: number; trackY: number; eventTops: readonly [number, number];
  labelTop: number; labelStep: number; labelRows: number; compact: boolean;
}>;

type FlagSpec = {
  key: string; kind: string; date: string; x: number; width: number; label: string; aria: string;
  onClick: (event: any) => void;
};

export function Timeline(props: {
  h: any; items: readonly TimelineRequirementView[]; timeZone: string; today: string;
  domain: Domain; camera: Camera; plotWidth: number; metrics: TimelineMetrics; selection: AtlasSelection | null;
  layoutWidth: number;
  axisRef: any; canvasRef: any;
  axisMin: number; axisMax: number; axisNow: number; rangeLabel: string; onAxisKeyDown: (event: any) => void;
  canvasHint: string;
  emptyTitle: string; emptyBody: string; dragging: boolean;
  onAxisWheel: (event: any) => void; onCanvasWheel: (event: any) => void;
  onCanvasPointerDown: (event: any) => void; onBlankClick: () => void;
  onSelectRequirement: (item: TimelineRequirementView, trigger: any, focus?: 'summary' | 'plan' | 'changes') => void;
  onSelectNode: (item: TimelineRequirementView, nodeId: string, trigger: any) => void;
  onSelectChange: (item: TimelineRequirementView, index: number, trigger: any) => void;
}) {
  const { h, items, timeZone, today, domain, camera, plotWidth, metrics, selection } = props;
  const layoutWidth = props.layoutWidth ?? plotWidth;
  const { pxPerDay, scrollX } = camera;
  const ticks = axisTicks(domain, pxPerDay, scrollX);
  const months = monthMarkers(domain, pxPerDay, scrollX);
  const todayX = xForDate(today, pxPerDay, domain, scrollX);
  const inView = (x: number | undefined, pad = 80) => x !== undefined && x > -pad && x < plotWidth + pad;
  const overview = pxPerDay < 58;
  const tinyOverview = pxPerDay < 36;
  const clampCenter = (x: number, label: string, fontSize: number, horizontalPadding: number, margin = 6) => {
    const half = (estimateTextWidth(label, fontSize) + horizontalPadding) / 2;
    const min = half + margin;
    const max = Math.max(min, layoutWidth - half - margin);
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
    className: 'atlas-axis', role: 'slider', tabIndex: 0, 'aria-label': '时间轴水平位置，方向键平移日期范围，滚轮缩放时间尺度',
    'aria-orientation': 'horizontal', 'aria-valuemin': props.axisMin, 'aria-valuemax': props.axisMax,
    'aria-valuenow': props.axisNow,
    'aria-valuetext': props.rangeLabel + '，' + Math.round(pxPerDay) + ' 像素每天',
    'data-atlas-axis': '', ref: props.axisRef, onWheel: props.onAxisWheel, onKeyDown: props.onAxisKeyDown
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
    const visibleDated = datedNodes.filter(entry => entry.x >= -2 && entry.x <= layoutWidth + 2);
    const planPoints = datedNodes.map(entry => entry.x.toFixed(2) + ',' + metrics.trackY).join(' ');

    // Only a source-provided actual occurrence date can enter the actual track.
    // The current R-101 DTO exposes plannedDate + planned state only, so no
    // "actual"/current solid progress line or filled actual glyph is invented.
    const actualDateOf = (node: any): string | undefined => {
      const value = node?.actualDate ?? node?.actualAt ?? node?.actualOccurredAt ?? node?.occurredAt;
      return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined;
    };
    const actualPoints = datedNodes.flatMap(entry => {
      const date = actualDateOf(entry.node);
      if (!date) return [];
      const x = xForDate(date, pxPerDay, domain, scrollX);
      return x === undefined ? [] : [x.toFixed(2) + ',' + metrics.trackY];
    });

    // Plan-state flags: every real original/intermediate/current plan boundary
    // is kept visible. Labels shorten semantically at overview density and are
    // packed with measured width so boxes never overlap; a subtle stem keeps the
    // true date anchor visible whenever a box is shifted by packing.
    const flags: FlagSpec[] = [];
    const flagShowIcon = pxPerDay >= 48;
    const flagFont = 11;
    const flagHorizontal = (overview ? 8 : 12) + (flagShowIcon ? 15 : 0);
    const addFlag = (key: string, kind: string, date: string, label: string, onClick: (event: any) => void, aria: string) => {
      const x = xForDate(date, pxPerDay, domain, scrollX);
      if (x === undefined || x < -1 || x > layoutWidth + 1) return;
      // Conservative packing width (arrow glyphs and tabular digits render a
      // little wider than the estimate); boxes end up with a small safe gap.
      const width = estimateTextWidth(label, flagFont) + flagHorizontal + (label.startsWith('→') ? 11 : 4);
      flags.push({ key, kind, date, x, width, label, aria, onClick });
    };
    const original = item.schedule.original;
    const current = item.schedule.current;
    const changeList = item.schedule.changes;
    const originalLabel = (tinyOverview ? '原 ' : '原计划 ') + shortDate(original);
    const currentLabel = (tinyOverview ? '当前 ' : '当前计划 ') + shortDate(current);
    if (changeList.length === 0) {
      addFlag('flag-original', 'planned-only', original,
        original === current ? '原计划 / 当前 ' + shortDate(original) : originalLabel,
        (event: any) => { event.stopPropagation(); props.onSelectRequirement(item, event.currentTarget, 'plan'); },
        item.id + ' 原计划 ' + original + (original === current ? '，当前计划相同' : '，当前计划 ' + current));
      if (current !== original) {
        addFlag('flag-current', 'current', current, currentLabel,
          (event: any) => { event.stopPropagation(); props.onSelectRequirement(item, event.currentTarget, 'plan'); },
          item.id + ' 当前计划 ' + current);
      }
    } else {
      addFlag('flag-original', 'original', original, originalLabel,
        (event: any) => { event.stopPropagation(); props.onSelectRequirement(item, event.currentTarget, 'plan'); },
        item.id + ' 原计划 ' + original);
      changeList.forEach((change, index) => {
        const isCurrent = index === changeList.length - 1 && change.next === current;
        const kind = isCurrent ? 'current' : 'intermediate';
        const fullLabel = overviewofFlagLabel(index, changeList.length, change.next, isCurrent);
        const label = isCurrent ? currentLabel
          : overview ? '→' + shortDate(change.next) : fullLabel;
        addFlag('flag-change-' + index, kind, change.next, label,
          (event: any) => { event.stopPropagation(); props.onSelectChange(item, index, event.currentTarget); },
          item.id + ' ' + fullLabel + '（改期 ' + String(index + 1) + ' 后计划日期 ' + change.next + '）');
      });
      if (changeList[changeList.length - 1]?.next !== current) {
        addFlag('flag-current', 'current', current, currentLabel,
          (event: any) => { event.stopPropagation(); props.onSelectRequirement(item, event.currentTarget, 'plan'); },
          item.id + ' 当前计划 ' + current);
      }
    }
    const flagGap = pxPerDay < 34 ? 0 : (overview ? 4 : 6);
    const flagMargin = overview ? 1 : 6;
    const packed = flags.slice().sort((a, b) => a.x - b.x).map(flag => ({ ...flag, left: 0, anchorX: flag.x }));
    let cursor = flagMargin;
    for (const flag of packed) {
      flag.left = Math.max(flag.x - flag.width / 2, cursor);
      cursor = flag.left + flag.width + flagGap;
    }
    if (packed.length > 0) {
      const overflow = packed[packed.length - 1].left + packed[packed.length - 1].width - (layoutWidth - flagMargin);
      if (overflow > 0) {
        for (const flag of packed) flag.left = Math.max(flagMargin, flag.left - overflow);
        // If clamping the first box still leaves overlap on a very narrow plot,
        // re-pack from the left with the minimum gap; the actual range is small.
        if (packed.some((flag, index) => index > 0 && flag.left < packed[index - 1].left + packed[index - 1].width + flagGap - 0.5)) {
          let left = flagMargin;
          const usable = layoutWidth - flagMargin * 2;
          const total = packed.reduce((sum, flag) => sum + flag.width, 0);
          const gap = packed.length > 1 ? Math.min(flagGap, Math.max(0, (usable - total) / (packed.length - 1))) : 0;
          for (const flag of packed) { flag.left = left; left += flag.width + gap; }
        }
      }
    }
    const flagNodes = [
      ...packed.filter(flag => Math.abs((flag.left + flag.width / 2) - flag.anchorX) > .75).map(flag =>
        h('span', {
          key: 'stem-' + flag.key, className: 'atlas-flag-stem', 'aria-hidden': 'true',
          style: { left: flag.anchorX + 'px', top: 'calc(var(--atlas-flag-top) + 18px)' }, 'data-atlas-flag-stem': flag.date
        })),
      ...packed.map(flag => h('button', {
        key: flag.key, type: 'button', className: 'atlas-plan-flag', style: { left: flag.left + 'px' },
        'data-atlas-plan-flag': flag.kind, 'data-atlas-plan-date': flag.date, 'data-atlas-plan-anchor-x': flag.anchorX.toFixed(1),
        'data-atlas-focus-key': 'flag:' + item.id + ':' + flag.key, 'aria-label': flag.aria, title: flag.aria,
        onClick: flag.onClick
      }, flagShowIcon ? atlasIcon(h, flag.kind === 'current' ? 'flag' : 'diamond', 11) : null, flag.label))
    ];

    // Readable node labels: 13px names (with dates when two rows fit), 11px
    // names only at the densest overview; never 10px and never hidden. Two
    // staggered label rows in comfortable density avoid collisions without
    // touching the true date-anchored glyph or the Inspector.
    type NodeLabelLayout = { text: string; row: number; left: number; width: number; shift: number; fontPx: number };
    const nodeGap = 4;
    const tryNodeLayout = (fontPx: number, withDate: boolean, rowsCount: number, gap: number): Record<string, NodeLabelLayout> | null => {
      const rowsState = Array.from({ length: rowsCount }, () => ({ maxRight: -Infinity }));
      const result: Record<string, NodeLabelLayout> = {};
      for (const entry of visibleDated) {
        const text = withDate ? entry.node.label + ' ' + shortDate(entry.node.plannedDate) : entry.node.label;
        const width = estimateTextWidth(text, fontPx) + 4;
        const desiredLeft = Math.max(6, Math.min(layoutWidth - 6 - width, entry.x - width / 2));
        let chosen = -1;
        let chosenLeft = desiredLeft;
        for (let rowIndex = 0; rowIndex < rowsState.length; rowIndex += 1) {
          // Prefer the anchor-centred box; if another label on this row is in
          // the way, nudge right only as far as needed (small offsets stay
          // readable under their glyph) while keeping the box inside the plot.
          const requiredLeft = Math.max(desiredLeft, rowsState[rowIndex].maxRight + gap);
          if (requiredLeft + width <= layoutWidth - 6 && requiredLeft - desiredLeft <= 28) {
            chosen = rowIndex; chosenLeft = requiredLeft; break;
          }
        }
        if (chosen < 0) return null;
        rowsState[chosen].maxRight = chosenLeft + width;
        result[entry.node.id] = { text, row: chosen, left: chosenLeft, width, shift: (chosenLeft + width / 2) - entry.x, fontPx };
      }
      return result;
    };
    let nodeLayout: Record<string, NodeLabelLayout> | null = {};
    if (visibleDated.length > 0) {
      const rowsCount = metrics.labelRows;
      nodeLayout = tryNodeLayout(13, true, rowsCount, nodeGap)
        ?? tryNodeLayout(13, false, rowsCount, nodeGap)
        ?? tryNodeLayout(13, false, rowsCount, 0)
        ?? tryNodeLayout(11, false, rowsCount, 2)
        ?? tryNodeLayout(11, false, rowsCount, 0);
      if (!nodeLayout) {
        nodeLayout = {};
        visibleDated.forEach((entry, index) => {
          const text = entry.node.label;
          const width = estimateTextWidth(text, 11) + 4;
          const left = Math.max(6, Math.min(layoutWidth - 6 - width, entry.x - width / 2));
          nodeLayout![entry.node.id] = { text, row: rowsCount > 1 ? index % rowsCount : 0, left, width, shift: (left + width / 2) - entry.x, fontPx: 11 };
        });
      }
    }
    const nodeButtonTop = metrics.trackY - 6;
    const nodes = visibleDated.map(({ node, x }) => {
      const state = node.state ?? 'unknown';
      const selectedNode = selection?.kind === 'node' && selection.reqId === item.id && selection.nodeId === node.id;
      const lay = nodeLayout![node.id];
      const labelTop = metrics.labelTop + lay.row * metrics.labelStep - nodeButtonTop;
      return h('button', {
        key: 'node-' + node.id, type: 'button',
        className: 'atlas-node is-' + state + (node.kind === 'milestone' ? ' is-milestone' : '') + (selectedNode ? ' is-selected' : ''),
        style: { left: x + 'px' }, 'data-atlas-node': node.id, 'data-atlas-node-state': state,
        'data-actual-known': 'false', 'data-atlas-node-label-row': String(lay.row),
        'data-atlas-focus-key': 'node:' + item.id + ':' + node.id,
        'aria-label': node.label + ' · ' + nodeStateLabel(node.state) + ' · 计划日期 ' + (node.plannedDate ?? '未知') + ' · 实际发生时间未知',
        onClick: (event: any) => { event.stopPropagation(); props.onSelectNode(item, node.id, event.currentTarget); }
      },
        h('span', { className: 'atlas-node-glyph', 'aria-hidden': 'true' }),
        h('span', {
          className: 'atlas-node-label', 'data-atlas-node-label': '',
          style: {
            top: labelTop + 'px', fontSize: lay.fontPx + 'px', lineHeight: lay.fontPx >= 13 ? '18px' : '16px',
            transform: 'translateX(-50%) translateX(' + lay.shift.toFixed(1) + 'px)'
          }
        }, lay.text)
      );
    });

    // Secondary event rail anchored by real occurredAt (business timezone),
    // fallback next date only when occurrence is unknown. >2 changes aggregate
    // per business date into a compact cluster; lane assignment uses measured
    // width so pills never overlap in the two fixed lanes.
    const eventFont = 11.5;
    const eventHorizontal = 27;
    const events: any[] = [];
    if (changeList.length <= 2) {
      changeList.forEach((change, index) => {
        const anchorDate = businessDateOfInstant(change.occurredAt, timeZone) ?? change.next;
        const x = xForDate(anchorDate, pxPerDay, domain, scrollX);
        if (x === undefined || x < -1 || x > layoutWidth + 1) return;
        const selectedChange = selection?.kind === 'change' && selection.reqId === item.id && selection.index === index;
        const occurred = zonedLabel(change.occurredAt, timeZone);
        const label = '改期 ' + String(index + 1) + ' ' + shortDate(change.prior) + '→' + shortDate(change.next);
        const center = clampCenter(x, label, eventFont, eventHorizontal);
        events.push(h('button', {
          key: 'event-change-' + index, type: 'button',
          className: 'atlas-change-event' + (selectedChange ? ' is-selected' : ''),
          style: { left: center + 'px' }, 'data-lane': String(index % 2), 'data-atlas-change-event': String(index + 1),
          'data-atlas-focus-key': 'change:' + item.id + ':' + index, 'data-anchor-date': anchorDate,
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
        const x = xForDate(group.date, pxPerDay, domain, scrollX);
        if (x === undefined || x < -1 || x > layoutWidth + 1) return;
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
          'data-atlas-focus-key': 'cluster:' + item.id + ':' + group.date, 'data-anchor-date': group.date,
          'aria-label': group.date + '：' + titles + '（共 ' + String(group.indices.length) + ' 次改期）',
          onClick: (event: any) => { event.stopPropagation(); props.onSelectChange(item, latestIndex, event.currentTarget); }
        }, atlasIcon(h, 'diamond', 11), h('span', null, label)));
      });
    }

    return h('div', {
      key: item.id, className: 'atlas-row' + (selected ? ' is-selected' : ''), role: 'group',
      'aria-label': item.id + ' ' + item.title + ' 计划时间轨迹', 'data-atlas-row': item.id, 'data-selected': selected ? 'true' : 'false'
    },
      selected ? h('span', { className: 'atlas-row-tint', 'aria-hidden': 'true' }) : null,
      datedNodes.length > 1
        ? h('svg', { className: 'atlas-track-svg', 'aria-hidden': 'true', focusable: 'false', 'data-atlas-tracks': '' },
            h('polyline', { points: planPoints, className: 'atlas-track-plan', 'data-atlas-track': 'plan' }),
            actualPoints.length > 1
              ? h('polyline', { points: actualPoints.join(' '), className: 'atlas-track-actual', 'data-atlas-track': 'actual' })
              : null
          )
        : null,
      ...flagNodes,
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
        atlasIcon(h, 'info', 13), h('span', null, props.canvasHint)) : null
    )
  );
}

function overviewofFlagLabel(index: number, total: number, next: string, isCurrent: boolean): string {
  if (isCurrent) return '当前计划 ' + shortDate(next);
  return (index === 0 && total > 1 ? '中间计划 ' : '改期后 ') + shortDate(next);
}
