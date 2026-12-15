// WN-M3-H5-RENDER — independent full-layout oracle.
// Deliberately non-virtualized: scans ALL rows and ALL events and evaluates the
// closed-form display-time geometry directly. It imports only the frozen
// fixture constants and never imports the windowed view, its layout cache, or
// any React code. A failure here is a failure of the expectation, not of the UI.

import { LAB } from './fixture.mjs';

export const DEFAULT_TRANSFORM = Object.freeze({
  originDay: 0,
  pxPerDay: LAB.defaultScalePxPerDay,
  scrollX: 0,
  scrollY: 0
});

function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value));
}

export function maxScrollX(pxPerDay, plotWidth) {
  return Math.max(0, LAB.domainDays * pxPerDay - plotWidth);
}

export function maxScrollY(rows, bodyHeight) {
  return Math.max(0, rows.length * LAB.rowHeight - bodyHeight);
}

// Oracle transform expectation for pinch/ctrl-wheel zoom in display time.
// u = origin + (scrollX + anchorX) / s
// scrollX' = (u - origin) * s' - anchorX, then clamped to the real domain.
export function expectedZoom(transform, factor, anchorX, plotWidth) {
  const nextScale = clamp(transform.pxPerDay * factor, LAB.minScalePxPerDay, LAB.maxScalePxPerDay);
  const u = transform.originDay + (transform.scrollX + anchorX) / transform.pxPerDay;
  const rawScrollX = (u - transform.originDay) * nextScale - anchorX;
  const scrollX = clamp(rawScrollX, 0, maxScrollX(nextScale, plotWidth));
  return { ...transform, pxPerDay: nextScale, scrollX, rawScrollX };
}

export function expectedPan(transform, dxPx, dyPx, plotWidth, rows, bodyHeight) {
  return {
    ...transform,
    scrollX: clamp(transform.scrollX + dxPx, 0, maxScrollX(transform.pxPerDay, plotWidth)),
    scrollY: clamp(transform.scrollY + dyPx, 0, maxScrollY(rows, bodyHeight))
  };
}

export function anchorDateX(day, transform) {
  return (day + 0.5 - transform.originDay) * transform.pxPerDay - transform.scrollX;
}

function eventRect(event, transform) {
  const startX = (event.startDay + 0.5 - transform.originDay) * transform.pxPerDay - transform.scrollX;
  if (event.endDay === undefined || event.endDay === null) {
    return { x: startX - LAB.pointWidthPx / 2, width: LAB.pointWidthPx, anchorX: startX };
  }
  const endX = (event.endDay + 0.5 - transform.originDay) * transform.pxPerDay - transform.scrollX;
  return { x: startX, width: endX - startX, anchorX: startX };
}

// Full unclipped layout of every event of every row.
export function layoutFull(rows, view) {
  const { transform, plotWidth, bodyHeight } = view;
  const items = [];
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex];
    const rowTop = rowIndex * LAB.rowHeight - transform.scrollY;
    for (const event of row.events) {
      const rect = eventRect(event, transform);
      const track = event.track;
      items.push({
        key: event.key,
        rowId: row.rowId,
        rowIndex,
        slug: event.slug,
        kind: event.kind,
        track,
        depth: event.depth,
        startDay: event.startDay,
        endDay: event.endDay ?? null,
        anchorX: rect.anchorX,
        x: rect.x,
        y: rowTop + LAB.trackTops[track] + event.depth * LAB.depthStepPx,
        width: rect.width,
        height: LAB.barHeights[track]
      });
    }
  }
  return items;
}

// Required geometry: every event on every row whose vertical row overlaps the
// body AND whose horizontal bar rect overlaps the plot. Long intervals that
// began left of the viewport still intersect and therefore MUST be present.
export function expectedGeometry(rows, view) {
  const all = layoutFull(rows, view);
  const { plotWidth, bodyHeight } = view;
  const required = all.filter((item) =>
    item.y + item.height > 0 && item.y < bodyHeight && item.x + item.width > 0 && item.x < plotWidth
  );
  const requiredRowIndexes = [...new Set(required.map((item) => item.rowIndex))];
  const longCrossing = required.filter((item) => item.slug === 'long' && (item.x < 0 || item.x + item.width > plotWidth));
  return {
    all,
    required,
    requiredRowIndexes,
    stats: {
      totalRows: rows.length,
      totalEvents: all.length,
      requiredRows: requiredRowIndexes.length,
      requiredEvents: required.length,
      requiredLongCrossing: longCrossing.length,
      requiredLongCrossingLeft: required.filter((item) => item.slug === 'long' && item.x < 0 && item.x + item.width > 0).length,
      requiredLongCrossingRight: required.filter((item) => item.slug === 'long' && item.x >= 0 && item.x < plotWidth && item.x + item.width > plotWidth).length,
      requiredLongSpanningBoth: required.filter((item) => item.slug === 'long' && item.x < 0 && item.x + item.width > plotWidth).length
    }
  };
}

// Compare actual DOM geometry with the independent oracle.
// - every required visible event must be present (missing = omission);
// - every mounted event must exist in the oracle full layout and match it;
// - extra mounted overscan events/rows are allowed only if geometry matches.
export function compareGeometry(expected, actual, options = {}) {
  const tolerancePx = options.tolerancePx ?? 0.05;
  const observedEvents = Array.isArray(actual) ? actual : actual.events;
  const expectedByKey = new Map(expected.all.map((item) => [item.key, item]));
  const actualByKey = new Map(observedEvents.map((item) => [item.key, item]));
  const missingRequired = [];
  const mismatches = [];
  const unexpected = [];
  for (const item of expected.required) {
    if (!actualByKey.has(item.key)) missingRequired.push(item.key);
  }
  for (const observed of observedEvents) {
    const oracle = expectedByKey.get(observed.key);
    if (!oracle) {
      unexpected.push(observed.key);
      continue;
    }
    const diffs = {
      x: observed.x - oracle.x,
      y: observed.y - oracle.y,
      width: observed.width - oracle.width,
      height: observed.height - oracle.height
    };
    if (Object.values(diffs).some((value) => Math.abs(value) > tolerancePx)) {
      mismatches.push({
        key: observed.key, slug: observed.slug,
        observed: { x: observed.x, y: observed.y, width: observed.width, height: observed.height },
        expected: { x: oracle.x, y: oracle.y, width: oracle.width, height: oracle.height },
        diffs
      });
    }
  }
  const mountedKeys = new Set(observedEvents.map((item) => item.key));
  const missingLong = missingRequired.filter((key) => key.endsWith('/long'));
  return {
    pass: missingRequired.length === 0 && mismatches.length === 0 && unexpected.length === 0,
    tolerancePx,
    requiredEvents: expected.required.length,
    mountedEvents: observedEvents.length,
    missingRequired,
    missingLong,
    mismatches,
    unexpected,
    coverage: expected.required.length === 0 ? 1 : (expected.required.length - missingRequired.length) / expected.required.length,
    mountedKeysInRequired: [...mountedKeys].filter((key) => expected.required.some((item) => item.key === key)).length
  };
}

export function compareTicks(expected, actual, tolerancePx = 0.05) {
  const expectedMap = new Map(expected.map((tick) => [tick.day, tick.x]));
  const actualMap = new Map(actual.map((tick) => [tick.day, tick.x]));
  const missing = [];
  const mismatches = [];
  for (const [day, x] of expectedMap) {
    if (!actualMap.has(day)) {
      missing.push(day);
      continue;
    }
    if (Math.abs(actualMap.get(day) - x) > tolerancePx) {
      mismatches.push({ day, expected: x, observed: actualMap.get(day) });
    }
  }
  return { pass: missing.length === 0 && mismatches.length === 0, expectedTicks: expectedMap.size, actualTicks: actualMap.size, missing, mismatches };
}

// Ruler ticks: every visible integer display day in the domain whose centre is
// inside the plot width. Kept intentionally simple so geometry is observable
// from real DOM pixels independent of the event bars.
export function expectedTicks(view) {
  const { transform, plotWidth } = view;
  const ticks = [];
  const roughlyVisible = Math.ceil(plotWidth / Math.max(0.001, transform.pxPerDay)) + 2;
  const first = Math.max(0, Math.floor(transform.scrollX / transform.pxPerDay + transform.originDay) - 2);
  const last = Math.min(LAB.domainDays - 1, first + roughlyVisible + 3);
  for (let day = first; day <= last; day += 1) {
    const x = anchorDateX(day, transform);
    if (x >= 0 && x <= plotWidth) ticks.push({ day, x });
  }
  return ticks;
}
