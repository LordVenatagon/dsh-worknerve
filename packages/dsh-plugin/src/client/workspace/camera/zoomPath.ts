import { clamp, minZoom, unit, type Lens, type Point, type Size } from '../domain/geometry.ts';
import { maxPixels, minPixels, scaleAt, type ZoomAxis } from './viewport.ts';

export const pixels = (lens: Lens) => lens.z * lens.time * unit;
export const sameScale = (a: Lens, b: Lens) =>
  Math.abs(a.z - b.z) < 1e-8 && Math.abs(pixels(a) - pixels(b)) < 1e-6;
type Limit = { z: number; px: number };

// The two axes saturate at different times. Applying the next multiplier to
// already clamped values loses the starting ratio. Keep one logarithmic
// distance from the last independently chosen scale, never a list of events.
export class ZoomPath {
  private offset = 0;
  private saturated = false;
  returned = false;
  private anchor: Point;
  private start: Lens;
  private readonly origin: Lens;

  readonly axis: ZoomAxis;
  constructor(axis: ZoomAxis, base: Lens, point: Point) {
    this.axis = axis;
    this.start = { x: base.x, y: base.y, z: base.z, time: base.time };
    this.origin = this.start;
    this.anchor = point;
  }

  advance(from: Lens, size: Size, point: Point, factor: number, maxDensity: number,
    floor: Limit = { z: minZoom, px: minPixels }, to: Point = point): Lens {
    const px = pixels(this.start), z = this.start.z;
    const low = Math.min(px, Math.max(minPixels, floor.px));
    const sparse = Math.min(z, Math.max(minZoom, floor.z));
    const high = Math.max(z, maxDensity);
    const horizontal = this.axis !== 'density', vertical = this.axis !== 'time';
    // No accumulated input beyond a hard stop. The very next detent in
    // the opposite direction must move something.
    const lower = Math.min(horizontal ? low / px : 1, vertical ? sparse / z : 1);
    const upper = Math.max(horizontal ? maxPixels / px : 1, vertical ? high / z : 1);
    const prior = this.offset, intent = prior + Math.log(factor);
    this.offset = clamp(intent, Math.log(lower), Math.log(upper));
    this.returned = this.saturated && prior !== 0 && Math.sign(prior) * intent <= 1e-9;
    if (this.returned || Math.abs(this.offset) < 1e-9) {
      this.offset = 0;
      this.saturated = false;
    } else if (this.offset !== intent) this.saturated = true;
    if (this.returned) {
      // A clamped pinch may cross the starting scale on just one finger's
      // move. Restore the original centre too, not that transient midpoint.
      this.anchor = to;
      this.start = this.origin;
      return { ...this.origin };
    }
    const ratio = Math.exp(this.offset);
    const density = vertical ? clamp(z * ratio, sparse, high) : z;
    const width = horizontal ? clamp(px * ratio, low, maxPixels) : px;
    const stable = Math.hypot(point.x - this.anchor.x, point.y - this.anchor.y) < 2;
    const base = stable ? this.start : from;
    const next = stable && this.offset === 0 ? { ...this.start }
      : scaleAt(base, size, stable ? this.anchor : point, density, width / (density * unit));
    // Pinch translation and scale are a single transform. Preserve the
    // centre even if one finger is delivered before the other.
    if (to !== point) {
      next.x += (point.x - to.x) / (next.z * next.time);
      if (vertical) next.y += (point.y - to.y) / next.z;
    }
    if (!stable || to !== point) {
      this.anchor = to;
      const origin = scaleAt(next, size, to, z, this.start.time);
      this.start = origin;
    }
    return next;
  }
}

// A wheel burst can finish a zoom or go back one step. It cannot do
// both. Ignore the inertial tail even when the content under it changes,
// but never extend a lockout indefinitely across continuous scrolling.
export class ZoomIntent {
  private previous = -Infinity;
  private lockedAt = -Infinity;
  private sign = 0;
  private locked = false;
  reset() {
    this.locked = false;
    this.previous = -Infinity;
    this.lockedAt = -Infinity;
  }
  wheel(delta: number, now: number, atOverview: boolean) {
    if (now - this.previous > 240 || (this.locked && now - this.lockedAt > 240) || Math.sign(delta) !== this.sign) this.reset();
    this.sign = Math.sign(delta);
    this.previous = now;
    if (this.locked) return 'hold';
    // A detail is a navigation choice, independent of its current scale.
    if (delta > 0 && !atOverview) {
      this.locked = true;
      this.lockedAt = now;
      return 'return';
    }
    return 'zoom';
  }
  settle() {
    this.locked = true;
    this.lockedAt = this.previous;
  }
}
