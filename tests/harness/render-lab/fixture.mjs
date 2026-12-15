// WN-M3-H5-RENDER — frozen synthetic Render Lab fixture.
// Public synthetic data only. Pure data + deterministic mutations; no DOM, no
// production import, no host/backend access. The same frozen input feeds the
// independent full-layout oracle and the instrumented windowed view.
//
// Display time is a pure monotone day coordinate: date-only day d uses the
// display-day cell centre u=d+0.5 (visual convention, not local noon).

export const LAB = Object.freeze({
  fixtureVersion: 'render-lab-fixture-v1',
  rows: 500,
  variantRows: 498,
  seed: 0x0690c0de,
  domainStart: '2026-01-01',
  domainDays: 540,
  rowHeight: 84,
  headerHeight: 34,
  // Vertical window overscan (rows before / after the visible row range).
  overscanRowsBefore: 2,
  overscanRowsAfter: 4,
  // Horizontal event overscan in CSS px. Events are laid out per mounted row
  // first, then clipped by this fixed label/bar overscan.
  horizontalOverscanPx: 96,
  pointWidthPx: 14,
  minScalePxPerDay: 1.1,
  maxScalePxPerDay: 24,
  defaultScalePxPerDay: 5.5,
  // Row tracks: primary phase/task, long-running window, secondary actual/doc.
  trackTops: [4, 30, 56],
  depthStepPx: 2,
  barHeights: [16, 12, 10]
});

export function rowIdOf(index) {
  return 'R-' + String(index + 1).padStart(3, '0');
}

// Deterministic per-row generator. 500 and 498 variants share the same first
// 498 rows; the 498 control only removes the final two rows.
export function createFixture(rowCount = LAB.rows) {
  if (!Number.isInteger(rowCount) || rowCount < 1 || rowCount > LAB.rows) {
    throw new RangeError('render-lab synthetic row count must be 1..500');
  }
  const rows = [];
  for (let i = 0; i < rowCount; i += 1) {
    const rowId = rowIdOf(i);
    const base = 190 + ((i * 431 + 37) % 251); // 190..440, spreads rows over the domain
    const longStart = base - 70 - (i % 9) * 5;
    const longEnd = Math.min(LAB.domainDays - 1, longStart + 150 + (i % 7) * 12);
    const phaseStart = base + 8 + (i % 11);
    const phaseEnd = Math.min(LAB.domainDays - 2, phaseStart + 22 + (i % 13));
    const childStart = phaseStart + 3 + (i % 4);
    const childEnd = Math.min(phaseEnd, childStart + 8 + (i % 7));
    const deepStart = childStart + 1 + (i % 2);
    const deepEnd = Math.min(childEnd, deepStart + 3 + (i % 5));
    const gateDay = phaseEnd - 2;
    const actualStart = phaseStart + 5 + (i % 6);
    const actualEnd = actualStart + 4 + (i % 9);
    const docStart = base + 20 + ((i * 3) % 17);
    const docEnd = docStart + 5 + (i % 13);
    const events = [
      {
        key: rowId + '/long', slug: 'long', label: '长期运行窗口 ' + rowId + ' · 跨窗口长区间',
        kind: 'window', track: 1, depth: 0, startDay: longStart, endDay: longEnd,
        importance: i % 4 === 0 ? 'high' : 'normal'
      },
      {
        key: rowId + '/phase', slug: 'phase', label: '阶段计划 ' + rowId,
        kind: 'phase', track: 0, depth: 0, startDay: phaseStart, endDay: phaseEnd,
        importance: 'normal'
      },
      {
        key: rowId + '/child', slug: 'child', label: '子阶段 ' + rowId,
        kind: 'phase', track: 0, depth: 1, startDay: childStart, endDay: childEnd,
        importance: 'normal'
      },
      {
        key: rowId + '/deep', slug: 'deep', label: '深层活动 ' + rowId,
        kind: 'activity', track: 0, depth: 2, startDay: deepStart, endDay: deepEnd,
        importance: 'normal'
      },
      {
        key: rowId + '/deep3', slug: 'deep3', label: '深层任务 ' + rowId,
        kind: 'task', track: 0, depth: 3, startDay: deepStart + 1, endDay: deepEnd,
        importance: 'normal'
      },
      {
        key: rowId + '/gate', slug: 'gate', label: '评审门 ' + rowId,
        kind: 'milestone', track: 0, depth: 1, startDay: gateDay,
        importance: 'high'
      },
      {
        key: rowId + '/actual', slug: 'actual', label: '实际执行 ' + rowId,
        kind: 'actual', track: 2, depth: 1, startDay: actualStart, endDay: actualEnd,
        importance: 'normal'
      },
      {
        key: rowId + '/doc', slug: 'doc', label: '交付物更新 ' + rowId,
        kind: 'deliverable', track: 2, depth: 2, startDay: docStart, endDay: docEnd,
        importance: i % 5 === 0 ? 'high' : 'normal'
      }
    ];
    rows.push({ index: i, rowId, title: rowId + ' 合成需求（Render Lab）', events });
  }
  return rows;
}

const clampDay = (day) => Math.max(0, Math.min(LAB.domainDays - 1, day));

function mapEvents(rows, predicate, mutate) {
  return rows.map((row) => {
    if (!predicate(row)) return row;
    return {
      ...row,
      events: row.events.map((event) => (mutate(event, row) ? { ...event, ...mutate(event, row) } : event))
    };
  });
}

// Named synthetic authorized-view revisions. Stable event keys never change;
// only business dates move, as a reschedule projection would move them.
export const RESCHEDULE_COMMANDS = Object.freeze({
  'wave-defer': {
    label: '改期波次 A（每 3 行：评审门/子阶段/长窗口延后）',
    apply(rows) {
      return mapEvents(rows, (row) => row.index % 3 === 0, (event) => {
        if (event.slug === 'gate') return { startDay: clampDay(event.startDay + 6) };
        if (event.slug === 'long') return { endDay: clampDay(event.endDay + 21) };
        if (event.slug === 'child') return { endDay: clampDay(event.endDay + 4) };
        if (event.slug === 'phase') return { endDay: clampDay(event.endDay + 3) };
        return null;
      });
    }
  },
  'move-anchor-wave': {
    label: '改期波次 B（全部行：长窗口起点/终点、评审门、子阶段改期）',
    apply(rows) {
      return mapEvents(rows, () => true, (event) => {
        if (event.slug === 'long') return { startDay: clampDay(event.startDay + 3), endDay: clampDay(event.endDay + 10) };
        if (event.slug === 'gate') return { startDay: clampDay(event.startDay + 5) };
        if (event.slug === 'child') return { endDay: clampDay(event.endDay + 3) };
        if (event.slug === 'actual') return { startDay: clampDay(event.startDay + 2), endDay: clampDay(event.endDay + 2) };
        return null;
      });
    }
  }
});

export function applyRescheduleCommand(rows, commandId) {
  const command = RESCHEDULE_COMMANDS[commandId];
  if (!command) throw new RangeError('unknown render-lab reschedule command: ' + String(commandId));
  return command.apply(rows);
}

// Simulated authorization fence: revocation is a boolean authority state, not
// a presentation filter. The view must drop all derived layers immediately.
export function createLabState(rowCount = LAB.rows) {
  return { rowCount, granted: true, authGeneration: 1, rows: createFixture(rowCount), revision: 1 };
}

// Tiny stable string hash used only for reporting fixture identity in-page.
export function fnv1a(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return ('00000000' + hash.toString(16)).slice(-8);
}
