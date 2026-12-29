import { clamp, maxZoom, minZoom, projection, unit, type Lens, type Point, type Size } from '../domain/geometry.ts';

// The scene still serializes z and time for compatibility. Here we work in
// pixels per day and vertical density, so changing one axis cannot move the other.
export type ZoomAxis = 'time' | 'density' | 'both';
export const minPixels = 2;
export const maxPixels = 16_000;
export function scaleAt(c: Lens, size: Size, point: Point, z: number, time: number): Lens {
  const before = projection(c, size).inverse(point);
  const after = projection({ ...c, z, time }, size).inverse(point);
  return { x: c.x + (before.x - after.x), y: c.y + (before.y - after.y), z, time };
}

export function savedTime(time: number, z: number) {
  return clamp(time, minPixels / (unit * z), maxPixels / (unit * z));
}

// Give the first and last meaningful dates a little breathing room. A short
// phase already fits and can be swiped directly. A zoomed phase pans first.
export function panWindow(c: Lens, width: number, left: number, right: number, dx: number) {
  const scale = c.z * c.time;
  const middle = (left + right) / 2;
  const inset = Math.max(0, width / 2 - Math.min(122, width * .18)) / scale;
  const min = Math.min(left + inset, middle), max = Math.max(right - inset, middle);
  // Respect an intentionally off-center zoom until the user pans back in.
  const x = clamp(c.x + dx / scale, Math.min(min, c.x), Math.max(max, c.x));
  return { x, excess: dx - (x - c.x) * scale };
}

// Compute unlocked horizontal pan bounds for the shared overview calendar.
// When content is narrower than the viewport (lo > hi), unlock across [hi, lo]
// (and include todayX when supplied) instead of dead-locking at c.x.
export function overviewPanBounds(c: Lens, width: number, left: number, right: number, rail = 0, todayX?: number) {
  const scale = c.z * c.time;
  const available = Math.max(1, width - rail);
  const offset = rail / (2 * scale);
  const inset = (available / 2 - Math.min(44, available * .12)) / scale;
  const lo = left + inset - offset, hi = right - inset - offset;
  let min = Math.min(lo, hi);
  let max = Math.max(lo, hi);
  if (todayX != null && Number.isFinite(todayX)) {
    const todayCenter = todayX - offset;
    min = Math.min(min, todayCenter - inset);
    max = Math.max(max, todayCenter + inset);
  }
  return { min, max, available, scale };
}

// The overview has a single shared date scale. Constrain pans by the
// visible rows' actual dates, preserving legitimate gaps between them.
// Narrow content unlocks across its symmetric viewport span (including Today)
// with optional soft rubber-band damping beyond bounds during live gestures.
export function panOverview(
  c: Lens,
  width: number,
  left: number,
  right: number,
  target: number,
  rail = 0,
  todayX?: number,
  rubberBand = false
) {
  const { min, max, available, scale } = overviewPanBounds(c, width, left, right, rail, todayX);
  const hardMin = Math.min(min, c.x);
  const hardMax = Math.max(max, c.x);
  if (!rubberBand) return clamp(target, hardMin, hardMax);
  const maxOver = (available * .15) / scale;
  const delta = target - c.x;
  if (target < min && delta < 0) {
    const currentOver = Math.max(0, min - c.x);
    const overDelta = Math.min(c.x, min) - target;
    return min - Math.min(maxOver, currentOver + overDelta * .28);
  }
  if (target > max && delta > 0) {
    const currentOver = Math.max(0, c.x - max);
    const overDelta = target - Math.max(c.x, max);
    return max + Math.min(maxOver, currentOver + overDelta * .28);
  }
  return clamp(target, hardMin - maxOver, hardMax + maxOver);
}

// A pointer in the padding of a fitted detail must not zoom every
// task off the screen. Keep the nearer edge inside the viewport without
// moving the anchor when it already points at the work.
export function keepSubjectVisible(c: Lens, width: number, left: number, right: number) {
  const margin = width * .08 / (c.z * c.time);
  return clamp(c.x, left - margin, right + margin);
}

export const overviewDensity = (handset: boolean) => handset ? 1.41 : 1.23;
export const restoredDensity = (z: number) => clamp(z, minZoom, maxZoom);
