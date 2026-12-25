import { clamp } from './geometry.ts';

// Native hit boxes matter as much as the visible marks. Keep x exact,
// reserve the dated pins and give the selected or latest outcome first
// choice of a separate button. The last row holds any explicit choosers.
export const markerSize = 24;
// A two-hour task can put its start and day-level deadline just a few
// pixels apart. The start is a source event; the deadline opens the task.
// A separate planned date can use the caption row when both are crowded.
export function placePins(start?: number, end?: number, plan?: number) {
  const rows: [number[], number[]] = [[], []];
  const reserve = (x?: number) => {
    if (x == null) return;
    for (const row of [0, 1]) {
      if (rows[row].every(at => Math.abs(at - x) >= markerSize)) {
        rows[row].push(x);
        return row;
      }
    }
  };
  reserve(start);
  const endRow = reserve(end);
  const planRow = reserve(plan);
  return { rows, endRow, planRow };
}

export function packMarkers<T extends { x: number; priority: number }>(items: T[], pins: [number[], number[]], maxRows = 2) {
  type Slot = { x: number; row: number; items: T[] };
  const slots: Slot[] = [];
  let pending = [...items].sort((a, b) => b.priority - a.priority || a.x - b.x);
  const rows = Math.max(2, maxRows);
  for (let row = 0; row < rows; row++) {
    const occupied = row < pins.length ? [...pins[row]] : [];
    pending = pending.filter(item => {
      if (occupied.some(x => Math.abs(x - item.x) < markerSize)) return true;
      slots.push({ x: item.x, row, items: [item] });
      occupied.push(item.x);
      return false;
    });
  }
  // Bound a group by its first anchor. A chain of close neighbours
  // should never swallow a whole row.
  let last: Slot | undefined;
  for (const item of pending.sort((a, b) => a.x - b.x)) {
    if (last && item.x - last.x < markerSize) last.items.push(item);
    else {
      last = { x: item.x, row: rows, items: [item] };
      slots.push(last);
    }
  }
  return slots.sort((a, b) => a.x - b.x || a.row - b.row);
}

// Date text below the bar can yield horizontal space to a second row.
// Its actual date marker remains on the original coordinate.
export function freeLabel(at: number, width: number, half: number, occupied: number[]): number | undefined {
  const margin = half + markerSize / 2 + 3;
  const options = [clamp(at, half, width - half)];
  for (const x of occupied) options.push(x - margin, x + margin);
  return options.filter(x => x >= half && x <= width - half && Math.abs(at - x) <= 2 * half
    && occupied.every(block => Math.abs(block - x) >= margin - .001))
    .sort((a, b) => Math.abs(a - at) - Math.abs(b - at))[0];
}

export type Callout = { id: string; x: number; width: number; priority?: number };

/** Each marker stays at its actual date. Move only captions, in chronological
 * order. Pool adjacent collisions around their mean, then respect both edges.
 * When the row is full the remaining marks still lead to the complete list. */
export function packCaptions(items: Callout[], width: number, gap = 6, pad = 8) {
  const placed = new Map<string, number>();
  let remaining = width - pad * 2 + gap;
  // Equal fractions of a row can add up to a few ulps more than the row.
  // Only allow for rounding, never a missing pixel of actual space.
  const rounding = Number.EPSILON * width * items.length;
  const visible = [...items].filter(i => i.x >= 0 && i.x <= width && i.width > 0)
    .sort((a,b) => (b.priority ?? 0) - (a.priority ?? 0))
    .filter(i => {
      if (i.width + gap > remaining + rounding) return false;
      remaining = Math.max(0, remaining - (i.width + gap));
      return true;
    }).sort((a,b) => a.x - b.x);
  const blocks: { start: number; count: number; mean: number }[] = [];
  let offset = pad;
  const centers = visible.map((item, index) => {
    const at = offset + item.width / 2;
    offset += item.width + gap;
    const last = { start: index, count: 1, mean: item.x - at };
    while (blocks.length && blocks.at(-1)!.mean > last.mean) {
      const prior = blocks.pop()!;
      last.start = prior.start;
      last.mean = (prior.mean * prior.count + last.mean * last.count) / (prior.count + last.count);
      last.count += prior.count;
    }
    blocks.push(last);
    return at;
  });
  for (const block of blocks) {
    const shift = clamp(block.mean, 0, remaining);
    for (let i = block.start; i < block.start + block.count; i++) placed.set(visible[i].id, centers[i] + shift);
  }
  return placed;
}

export const captionWidth = (text: string, size = 13) => Math.ceil([...text].reduce((w, c) =>
  w + (c.charCodeAt(0) > 127 ? 1.03 : /[ilI .]/.test(c) ? .34 : .64), 0) * size) + 18;
