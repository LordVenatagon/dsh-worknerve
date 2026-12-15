// WN-M3-H5-RENDER — windowed view layout. This module is the code under test:
// it never imports oracle.mjs. The independent oracle lives in oracle.mjs and
// recomputes all geometry from scratch.

import { LAB } from './fixture.mjs';

export interface Transform {
  originDay: number;
  pxPerDay: number;
  scrollX: number;
  scrollY: number;
}

export interface RowWindow {
  first: number;
  last: number; // exclusive
  firstVisible: number;
  lastVisibleExclusive: number;
}

export interface LaidOutEvent {
  event: any;
  left: number;
  right: number;
  width: number;
  topInRow: number;
  height: number;
}

export function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

export function maxScrollX(pxPerDay: number, plotWidth: number): number {
  return Math.max(0, LAB.domainDays * pxPerDay - plotWidth);
}

export function maxScrollY(rowCount: number, bodyHeight: number): number {
  return Math.max(0, rowCount * LAB.rowHeight - bodyHeight);
}

// O(1) fixed-row-height prefix/ceil window with bounded overscan. The visible
// row range is derived from the same scrollY used by both rail and plot.
export function computeRowWindow(rowCount: number, scrollY: number, bodyHeight: number): RowWindow {
  const firstVisible = clamp(Math.floor(scrollY / LAB.rowHeight), 0, Math.max(0, rowCount - 1));
  const lastVisibleExclusive = clamp(Math.ceil((scrollY + bodyHeight) / LAB.rowHeight), 0, rowCount);
  const first = Math.max(0, firstVisible - LAB.overscanRowsBefore);
  const last = Math.min(rowCount, Math.max(lastVisibleExclusive, firstVisible + 1) + LAB.overscanRowsAfter);
  return { first, last, firstVisible, lastVisibleExclusive };
}

// Per-row layout: compute every event rect for this row first, then select
// using full interval intersection (not just the start point). Horizontal
// filtering is an overscan selection only; geometry itself is never altered.
export function layoutRowEvents(row: any, transform: Transform): LaidOutEvent[] {
  const result: LaidOutEvent[] = [];
  for (const event of row.events) {
    const anchorX = (event.startDay + 0.5 - transform.originDay) * transform.pxPerDay - transform.scrollX;
    let left: number;
    let width: number;
    if (event.endDay === undefined || event.endDay === null) {
      width = LAB.pointWidthPx;
      left = anchorX - LAB.pointWidthPx / 2;
    } else {
      const endX = (event.endDay + 0.5 - transform.originDay) * transform.pxPerDay - transform.scrollX;
      left = anchorX;
      width = endX - anchorX;
    }
    result.push({
      event,
      left,
      right: left + width,
      width,
      topInRow: LAB.trackTops[event.track] + event.depth * LAB.depthStepPx,
      height: LAB.barHeights[event.track]
    });
  }
  return result;
}

// `fault` is a deliberately broken lab mutation used only as a counterexample
// probe (start-clip = classic interval bug that drops long spans entering from
// the left). Normal operation uses the interval-intersection path.
export function selectRowEvents(row: any, transform: Transform, plotWidth: number, fault: string): LaidOutEvent[] {
  const layout = layoutRowEvents(row, transform);
  if (fault === 'start-clip') {
    return layout.filter((item) => item.left >= 0 && item.left < plotWidth);
  }
  const overscan = LAB.horizontalOverscanPx;
  return layout.filter((item) => item.right > -overscan && item.left < plotWidth + overscan);
}

export function computeZoom(transform: Transform, factor: number, anchorX: number, plotWidth: number): Transform {
  const nextScale = clamp(transform.pxPerDay * factor, LAB.minScalePxPerDay, LAB.maxScalePxPerDay);
  // Pointer date anchor in continuous display time.
  const u = transform.originDay + (transform.scrollX + anchorX) / transform.pxPerDay;
  const rawScrollX = (u - transform.originDay) * nextScale - anchorX;
  const scrollX = clamp(rawScrollX, 0, maxScrollX(nextScale, plotWidth));
  return { ...transform, pxPerDay: nextScale, scrollX };
}

export function computePan(transform: Transform, dx: number, dy: number, plotWidth: number, rowCount: number, bodyHeight: number): Transform {
  return {
    ...transform,
    scrollX: clamp(transform.scrollX + dx, 0, maxScrollX(transform.pxPerDay, plotWidth)),
    scrollY: clamp(transform.scrollY + dy, 0, maxScrollY(rowCount, bodyHeight))
  };
}

export function visibleTicks(transform: Transform, plotWidth: number): { day: number; x: number }[] {
  const ticks: { day: number; x: number }[] = [];
  if (plotWidth <= 0) return ticks;
  const first = Math.max(0, Math.floor(transform.scrollX / transform.pxPerDay + transform.originDay));
  const last = Math.min(LAB.domainDays - 1, Math.ceil((transform.scrollX + plotWidth) / transform.pxPerDay + transform.originDay));
  for (let day = first; day <= last; day += 1) {
    const x = (day + 0.5 - transform.originDay) * transform.pxPerDay - transform.scrollX;
    if (x >= 0 && x <= plotWidth) ticks.push({ day, x });
  }
  return ticks;
}

export function dateLabel(day: number): string {
  return new Date(Date.UTC(2026, 0, 1 + day)).toISOString().slice(0, 10);
}
