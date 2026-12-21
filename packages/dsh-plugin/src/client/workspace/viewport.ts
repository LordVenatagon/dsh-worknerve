import { clamp, maxZoom, minZoom, projection, unit, type Lens, type Point, type Size } from './geometry.ts';

// The scene still serializes z and time for compatibility. Here we work in
// pixels per day and vertical density, so changing one axis cannot move the other.
export type ZoomAxis = 'time' | 'density' | 'both';
const minPixels = 2;
const maxPixels = 16_000;
export function scaleAt(c: Lens, size: Size, point: Point, z: number, time: number): Lens {
  const before = projection(c, size).inverse(point);
  const after = projection({ ...c, z, time }, size).inverse(point);
  return { x: c.x + (before.x - after.x), y: c.y + (before.y - after.y), z, time };
}

export function zoomLens(c: Lens, size: Size, point: Point, factor: number, axis: ZoomAxis, maxDensity: number): Lens {
  const density = axis === 'time' ? c.z : clamp(c.z * factor, minZoom, maxDensity);
  const px = c.z * c.time * unit;
  const pixels = axis === 'density' ? px : clamp(px * factor, minPixels, maxPixels);
  return scaleAt(c, size, point, density, pixels / (unit * density));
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

export const overviewDensity = (handset: boolean) => handset ? 1.41 : 1.23;
export const restoredDensity = (z: number) => clamp(z, minZoom, maxZoom);
