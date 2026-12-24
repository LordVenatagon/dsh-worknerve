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

// The overview has a single shared date scale. Constrain pans by the
// visible rows' actual dates, preserving legitimate gaps between them.
// A fitted map stays put. A direct jump (today or a specific reading)
// may start outside the range, in which case panning back is still possible.
export function panOverview(c: Lens, width: number, left: number, right: number, target: number, rail = 0) {
  const scale = c.z * c.time;
  const available = width - rail;
  const offset = rail / (2 * scale);
  const inset = (available / 2 - Math.min(44, available * .12)) / scale;
  const lo = left + inset - offset, hi = right - inset - offset;
  if (lo <= hi) return clamp(target, Math.min(lo, c.x), Math.max(hi, c.x));
  const fit = clamp(c.x, hi, lo);
  return clamp(target, Math.min(fit, c.x), Math.max(fit, c.x));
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
