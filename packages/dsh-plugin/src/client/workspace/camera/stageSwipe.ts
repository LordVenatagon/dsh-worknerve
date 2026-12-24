import { clamp } from '../domain/geometry.ts';

// Map Shift-wheel and edge pulls to the same presentation scale.
export const readyProgress = .6;
export const coastMs = 205;
export const recoilMs = 155;
export const maxPreviewShift = .22;

// Pull past a real phase boundary. Rendering progress and committing a
// navigation are separate: a reversal, cancellation or lost touch never visits.
export class StageSwipe {
  private distance = 0;
  private threshold = 1;
  private phase = '';
  private last = 0;
  get active() { return !!this.distance; }
  clear() { this.distance = 0; this.phase = ''; this.last = 0; }
  pull(phase: string, excess: number, width: number, now: number, wheel = false) {
    if (phase !== this.phase || (wheel && now - this.last > coastMs)) this.clear();
    this.phase = phase;
    this.last = now;
    const threshold = this.threshold = clamp(width * .18, 72, 175);
    if (this.distance * excess < 0 && Math.abs(excess) > 3) this.distance = 0;
    else this.distance = clamp(this.distance + excess, -threshold * 1.15, threshold * 1.15);
    return this.distance / threshold;
  }
  finish(phase: string) {
    const direction = this.phase === phase && Math.abs(this.distance) >= this.threshold ? Math.sign(this.distance) : 0;
    this.clear();
    return direction;
  }
}
