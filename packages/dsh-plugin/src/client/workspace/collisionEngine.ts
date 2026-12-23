import {
  ADAPTER_LAYER_PREFIX,
  clampAdapterPriority,
  evaluateScaleBand,
  type AdmittedFact,
  type AggregatedGroup,
  type AnnotationCandidate,
  type PlacedAnnotation,
  type RowGeometrySlice,
  type RowLayoutResult,
  type ScaleBand,
  type ScaleEvaluation,
  type ScreenBox
} from './layerSpec.ts';

// Unified deterministic collision solver for built-in and adapter layers (W2-B).
// Pure and DOM-free. Boxes are center based (`x`, `y` = center), matching
// `routes.ts`. Placement is greedy in a strict total order and never evicts:
// reserved stage skeleton / header slots and HUD exclusions are immutable,
// and a placed box can only block later (lower-ranked) candidates. Anything
// rejected is accounted for in `suppressed` / `headerBucket`.

/** Candidates at or below this alpha are treated as below their scale band. */
export const MIN_VISIBLE_ALPHA = 0.045;
/** Default shrink limit for anchored time labels (matches `routes.ts`). */
export const DEFAULT_MIN_LABEL_WIDTH = 54;
/** Non-reserved pins (`reserved: false`) only block candidates below this. */
export const PIN_OVERRIDE_PRIORITY = 96;
/** Horizontal viewport inset on each side. */
export const EDGE_PAD = 6;
const FIT_MARGIN = 3;

/** Same padded overlap test as `routes.ts` (5px horizontal, 4px vertical). */
export function boxesCollide(a: ScreenBox, b: ScreenBox): boolean {
  return Math.abs(a.x - b.x) * 2 < a.w + b.w + 5 && Math.abs(a.y - b.y) * 2 < a.h + b.h + 4;
}

const verticallyOverlaps = (y: number, h: number, b: ScreenBox) => Math.abs(y - b.y) * 2 < h + b.h + 4;
const clamp = (value: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, value));
const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export type AnchoredFit = { x: number; w: number; left: number; right: number };
export type FitOptions = Readonly<{
  /** Preferred label center before fitting (defaults to `anchorX`). */
  preferredX?: number;
  /** When both are set, only obstacles overlapping this vertical band count. */
  y?: number;
  h?: number;
}>;

/** Fit a time label of `preferredWidth` around `anchorX` inside [minX, maxX].
 * The span may shift to stay on screen and shrink away from obstacles on
 * either side, but always contains `anchorX` (a fact never slides into a
 * neighbouring day). Returns `undefined` when fewer than `minWidth` px remain. */
export function fitAnchoredLabel(
  anchorX: number,
  preferredWidth: number,
  minWidth: number,
  minX: number,
  maxX: number,
  obstacles: readonly ScreenBox[],
  options: FitOptions = {}
): AnchoredFit | undefined {
  if (![anchorX, preferredWidth, minWidth, minX, maxX].every(Number.isFinite)) return undefined;
  if (anchorX < minX || anchorX > maxX || preferredWidth <= 0) return undefined;
  const span = Math.min(preferredWidth, maxX - minX);
  const center = Number.isFinite(options.preferredX) ? (options.preferredX as number) : anchorX;
  let left = clamp(center - span / 2, minX, maxX - span);
  // Shift (never past the anchor) so that the anchor stays inside the span.
  if (anchorX < left) left = anchorX;
  else if (anchorX > left + span) left = anchorX - span;
  let right = left + span;
  const probe: ScreenBox = { x: (left + right) / 2, y: options.y ?? 0, w: span, h: options.h ?? 0 };
  const banded = options.y !== undefined && options.h !== undefined;
  for (const other of obstacles) {
    if (banded ? !boxesCollide(probe, other) : Math.abs(probe.x - other.x) * 2 >= probe.w + other.w + 5) continue;
    if (other.x < anchorX) left = Math.max(left, other.x + other.w / 2 + FIT_MARGIN);
    else right = Math.min(right, other.x - other.w / 2 - FIT_MARGIN);
  }
  if (right - left < minWidth || anchorX < left || anchorX > right) return undefined;
  return { x: (left + right) / 2, w: right - left, left, right };
}

/** Effective solver rank: adapter layers are clamped into their tier, so an
 * adapter can never outrank skeleton (>= 100) or risk/my-work (>= 85) alerts. */
export function effectivePriority(candidate: AnnotationCandidate): number {
  const p = Number.isFinite(candidate.priority) ? candidate.priority : 0;
  return candidate.layerId.startsWith(ADAPTER_LAYER_PREFIX) ? clampAdapterPriority(p) : p;
}

/** Strict total order: (priority desc, anchorX asc, key asc). */
export function candidateOrder(a: AnnotationCandidate, b: AnnotationCandidate): number {
  return (
    effectivePriority(b) - effectivePriority(a) ||
    (Number.isFinite(a.anchorX) ? a.anchorX : Infinity) - (Number.isFinite(b.anchorX) ? b.anchorX : Infinity) ||
    compareText(a.key, b.key) ||
    compareText(a.layerId, b.layerId)
  );
}

/** Evaluate a layer scale band against a (Wave 2 fixed or Wave 3 Focus +
 * Context) row slice. */
export function evaluateSliceScale(
  slice: RowGeometrySlice,
  band: ScaleBand,
  pxPerDay: number,
  zoom = 1
): ScaleEvaluation {
  return evaluateScaleBand(band, { heightPx: slice.heightPx, pxPerDay, zoom });
}

export const factsOfCandidate = (c: AnnotationCandidate): readonly AdmittedFact[] =>
  c.payload.kind === 'link' ? [] : c.payload.facts;

export type SolveOptions = Readonly<{
  /** Aggregated groups to carry through into the row result. */
  groups?: readonly AggregatedGroup[];
  /** Facts already routed to the header (undated, offscreen-overflow, below scale). */
  headerBucket?: readonly AdmittedFact[];
  /** Require boxes to stay inside [yTop, yTop + heightPx] (default true). */
  clipToRow?: boolean;
}>;

export type RowLayout = RowLayoutResult & {
  /** Every candidate rejected by scale or collision, in solver order. */
  suppressedCandidates: readonly AnnotationCandidate[];
};

/** Deterministic single-row placement. */
export function solveRowCollisions(
  slice: RowGeometrySlice,
  candidates: readonly AnnotationCandidate[],
  reserved: readonly ScreenBox[],
  hudExclusions: readonly ScreenBox[],
  viewportWidth: number,
  options: SolveOptions = {}
): RowLayout {
  const clipToRow = options.clipToRow ?? true;
  const rowTop = slice.yTop;
  const rowBottom = slice.yTop + slice.heightPx;
  // Immutable obstacles. `reserved: false` boxes are soft pins.
  const hard: ScreenBox[] = [
    ...reserved.filter(b => b.reserved !== false).map(b => ({ ...b, reserved: true })),
    ...hudExclusions.map(b => ({ ...b, reserved: true }))
  ];
  const soft: ScreenBox[] = reserved.filter(b => b.reserved === false);
  const taken: ScreenBox[] = [...hard];
  const placed: PlacedAnnotation[] = [];
  const rejected: AnnotationCandidate[] = [];
  const seenKeys = new Set<string>();
  const vw = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 0;

  const insideRow = (y: number, h: number) =>
    !clipToRow || (y - h / 2 >= rowTop - 1e-9 && y + h / 2 <= rowBottom + 1e-9);

  for (const c of [...candidates].sort(candidateOrder)) {
    if (seenKeys.has(c.key)) continue;
    seenKeys.add(c.key);
    if (!(c.alpha > MIN_VISIBLE_ALPHA) || !(c.w > 0) || !(c.h > 0) || vw <= 0) {
      rejected.push(c);
      continue;
    }
    const priority = effectivePriority(c);
    const obstacles = priority < PIN_OVERRIDE_PRIORITY ? [...taken, ...soft] : taken;
    const width = Math.min(vw - 2 * EDGE_PAD - 2, c.w);
    const minW = Math.min(width, c.minW ?? DEFAULT_MIN_LABEL_WIDTH);
    const baseX = Number.isFinite(c.preferredX) ? (c.preferredX as number) : c.anchorX;
    const offsets = c.offsets.length ? c.offsets : ([[0, 0]] as const);
    const anchorOk = Number.isFinite(c.anchorX);
    let selected: ScreenBox | undefined;

    const tryFit = (dx: number, dy: number): ScreenBox | undefined => {
      if (!anchorOk) return undefined;
      const y = c.y + dy;
      if (!insideRow(y, c.h)) return undefined;
      const fit = fitAnchoredLabel(c.anchorX, width, minW, EDGE_PAD, vw - EDGE_PAD, obstacles, {
        preferredX: baseX + dx,
        y,
        h: c.h
      });
      if (!fit) return undefined;
      const box = { x: fit.x, y, w: fit.w, h: c.h };
      return obstacles.some(o => boxesCollide(box, o)) ? undefined : box;
    };

    if (c.anchored) {
      for (const [dx, dy] of offsets) if ((selected = tryFit(dx, dy))) break;
    } else {
      for (const [dx, dy] of offsets) {
        const center = clamp(baseX + dx, width / 2 + EDGE_PAD, vw - width / 2 - EDGE_PAD);
        if (Math.abs(center - baseX - dx) > width * 0.57) continue;
        const y = c.y + dy;
        if (!insideRow(y, c.h)) continue;
        const box = { x: center, y, w: width, h: c.h };
        if (obstacles.some(o => boxesCollide(box, o))) continue;
        selected = box;
        break;
      }
      // Fallback: shrink around the exact anchor when the candidate allows it.
      if (!selected && c.minW !== undefined) {
        for (const [dx, dy] of offsets) if ((selected = tryFit(dx, dy))) break;
      }
    }
    if (!selected) {
      rejected.push(c);
      continue;
    }
    taken.push(selected);
    placed.push({ candidate: c, box: selected });
  }

  // Suppression accounting: facts reachable through a placed annotation are
  // not repeated; everything else is folded into suppressed / header bucket.
  const visible = new Set<string>();
  for (const p of placed) for (const f of factsOfCandidate(p.candidate)) visible.add(f.key);
  const suppressed: AdmittedFact[] = [];
  const header: AdmittedFact[] = [];
  const inSuppressed = new Set<string>();
  const inHeader = new Set<string>();
  const pushHeader = (fact: AdmittedFact) => {
    if (inHeader.has(fact.key) || visible.has(fact.key)) return;
    inHeader.add(fact.key);
    header.push(fact);
  };
  for (const fact of options.headerBucket ?? []) pushHeader(fact);
  for (const c of rejected) {
    for (const fact of factsOfCandidate(c)) {
      if (visible.has(fact.key)) continue;
      if (!inSuppressed.has(fact.key)) {
        inSuppressed.add(fact.key);
        suppressed.push(fact);
      }
      if (c.overflowToHeader !== false) pushHeader(fact);
    }
  }
  return {
    reqId: slice.reqId,
    placed,
    suppressed,
    groups: options.groups ?? [],
    headerBucket: header,
    suppressedCandidates: rejected
  };
}

export type RowCandidates = {
  candidates: AnnotationCandidate[];
  reserved: ScreenBox[];
  groups: AggregatedGroup[];
  headerBucket: AdmittedFact[];
};

/** Lay out only the provided (virtualized, visible) slices. Each row is
 * solved independently against its own reserved boxes plus shared HUD
 * exclusions; duplicate `reqId` slices are ignored after the first. */
export function layoutVisibleRows(
  slices: readonly RowGeometrySlice[],
  buildCandidates: (slice: RowGeometrySlice) => RowCandidates,
  hudExclusions: readonly ScreenBox[],
  viewportWidth: number
): Map<string, RowLayout> {
  const out = new Map<string, RowLayout>();
  for (const slice of slices) {
    if (out.has(slice.reqId)) continue;
    const built = buildCandidates(slice);
    const hud = hudExclusions.filter(b => verticallyOverlaps(slice.yTop + slice.heightPx / 2, slice.heightPx, b));
    out.set(
      slice.reqId,
      solveRowCollisions(slice, built.candidates, built.reserved, hud, viewportWidth, {
        groups: built.groups,
        headerBucket: built.headerBucket
      })
    );
  }
  return out;
}

/** Binary-search the slices (sorted by `yTop`) intersecting
 * [top - overscan, bottom + overscan]. Wave 3 vertical virtualization seam. */
export function selectVisibleSlices(
  slices: readonly RowGeometrySlice[],
  top: number,
  bottom: number,
  overscanPx = 0
): RowGeometrySlice[] {
  const lo = top - overscanPx;
  const hi = bottom + overscanPx;
  let a = 0;
  let b = slices.length;
  while (a < b) {
    const mid = (a + b) >> 1;
    if (slices[mid].yTop + slices[mid].heightPx <= lo) a = mid + 1;
    else b = mid;
  }
  const out: RowGeometrySlice[] = [];
  for (let i = a; i < slices.length && slices[i].yTop < hi; i++) out.push(slices[i]);
  return out;
}
