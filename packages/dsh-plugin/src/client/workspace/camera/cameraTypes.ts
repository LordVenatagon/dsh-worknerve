import type { Filter } from '../domain/data.ts';
import type { Lens, Point, Trace } from '../domain/geometry.ts';
import type { WorkScope } from '../domain/personal.ts';
import type { LocatedTarget } from '../session/scene.ts';

/** Shared vocabulary of the pure camera engine. Zero DOM, zero state:
 * `cameraLayout.ts`, `cameraMotion.ts` and the `camera.ts` facade build on it. */
export type Camera = Lens & { key: string; event?: string; located?: LocatedTarget; scroll?: number; filter: Filter; workScope?: WorkScope; trace: Trace | null };
export type Bookmark = { c: Camera; focus?: string; opener?: string | string[]; onReturn?: () => void };
export type Outcome = 'done' | 'unavailable' | 'interrupted' | 'revoked' | 'disposed';
export type Operation = Outcome | Promise<Outcome>;
export interface CameraHost {
  readonly width: number;
  readonly rail?: number;
  readonly scroll?: number;
  scrollBy(top: number): void;
  tick(id: string): Point | undefined;
  now(): number;
  frame(step: (now: number) => void): number;
  cancel(id: number): void;
  origin(): Pick<Bookmark, 'opener' | 'focus'>;
  focus(key: string | undefined, marker: string | undefined, opener: Bookmark['opener'], current: () => boolean): void;
}

/** Transient animation coordinates. They are never saved as a separate map level. */
export type FlightState = { key: string; y: number; reveal: number; slide: number; outside?: Camera };
/** A navigation whose return bookmark is decided but whose flight has not started. */
export type StagedNav = { origin: Camera; stackLength: number; pushed: boolean; onReturn?: () => void; departed?: boolean };
/** A navigation flight in progress. An interruption may roll it back to `origin`. */
export type PendingNav = StagedNav & { goalKey: string };

export const ease = (t: number) => 1 - (1 - t) ** 3;
export const length = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export const sameCamera = (a: Camera, b: Camera) => length(a, b) < .00001 && Math.abs(a.time - b.time) < .00001
  && a.key === b.key && a.located?.id === b.located?.id && a.located?.revision === b.located?.revision
  && a.located?.anchor === b.located?.anchor && a.event === b.event && (a.scroll ?? 0) === (b.scroll ?? 0) && Math.abs(a.z - b.z) < .00001 && a.filter === b.filter && a.workScope === b.workScope && a.trace === b.trace;

export function withoutScope(c: Camera): Camera {
  if (!('workScope' in c)) return c;
  const { workScope: _, ...rest } = c;
  return rest;
}
