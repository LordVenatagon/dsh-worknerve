import {
  DEFAULT_ADAPTER_AGGREGATION,
  DEFAULT_ADAPTER_SCALE,
  type AdmittedFact,
  type AggregatedGroup,
  type AggregationRule,
  type AnnotationCandidate,
  type RowGeometrySlice,
  type ScaleBand,
  type ScreenBox
} from './layerSpec.ts';
import { aggregateRowFacts, aggregateSpatialClusterDetailed } from './layerAggregate.ts';
import {
  evaluateSliceScale,
  solveRowCollisions,
  type RowLayout,
  type SolveOptions
} from './collisionEngine.ts';
import { clamp, projection, unit, type Node, type Point, type Route } from './geometry.ts';
import { msg } from './locale.ts';
import { captionWidth } from './rail.ts';
import { icon, type UI } from './ui.ts';

// Unified layer renderer bridge (W2-R).
// Connects the pure-TS aggregation/collision pipeline (`layerAggregate.ts`,
// `collisionEngine.ts`) to `routes.ts`, `layerView.ts`, and `layerIntent.ts`
// while keeping the Wave 3 Focus+Context `RowGeometrySlice` seam explicit.

/** Build a row geometry slice from a rendered row's screen y and height.
 * Wave 2 callers pass `rowPitch * nav.c.z`; Wave 3 Focus+Context passes the
 * row's dynamic height and focus level without changing downstream callers. */
export function buildRowGeometrySlice(
  route: Route,
  yCenter: number,
  heightPx: number,
  focusLevel: RowGeometrySlice['focusLevel'] = 'normal'
): RowGeometrySlice {
  const h = Number.isFinite(heightPx) && heightPx > 0 ? heightPx : 0;
  return {
    reqId: route.row.r.id,
    route,
    yCenter,
    yTop: yCenter - h / 2,
    heightPx: h,
    focusLevel
  };
}

// --- Per-frame row group cache (O(1) hover preview lookup for layerIntent.ts) ---

const rowGroupCache = new Map<string, readonly AggregatedGroup[]>();

export function cacheRowGroups(req: string, groups: readonly AggregatedGroup[]): void {
  rowGroupCache.set(req, groups);
}

export function getCachedRowGroups(req: string): readonly AggregatedGroup[] | undefined {
  return rowGroupCache.get(req);
}

export function clearRowGroupCache(): void {
  rowGroupCache.clear();
}

// --- Candidate & label generation ---

/** Exact `layerView.ts` group identity so focus return follows the same set of
 * occurrences even if a group shifts slot or changes its leading fact. */
export function groupLabelKey(keys: readonly string[]): string {
  return 'layer/' + JSON.stringify([...keys].sort());
}

/** Auto-mode scale band matching legacy `smooth(73, 91, px) * smooth(135, 162, pitch)`. */
export const AUTO_LAYER_SCALE: ScaleBand = {
  minPitch: 135,
  fadeInPitch: 162,
  minPxPerDay: 73,
  fadeInPxPerDay: 91,
  belowThreshold: 'header-summary'
};

/** Explicit-layer scale band matching legacy `smooth(87, 109, pitch)`. */
export const EXPLICIT_LAYER_SCALE: ScaleBand = DEFAULT_ADAPTER_SCALE;

/** Label descriptor structurally identical to `layerView.ts:layerLabels` and
 * `routes.ts:Label` so existing renderers can adopt it directly. */
export type LayerLabelItem = {
  key: string;
  node: Node;
  w: number;
  h: number;
  pt: Point;
  anchorX: number;
  offsets: number[][];
  alpha: number;
  priority: number;
  className: string;
  hint: string;
  props: {
    'data-layer-req': string;
    'data-layer-group': number;
    'data-layer-size': number;
    'data-risk': boolean;
    'data-under-day': boolean | undefined;
  };
  content: unknown;
  onClick: () => void;
};

export type BuildLayerCandidatesOptions = Readonly<{
  rule?: AggregationRule;
  scale?: ScaleBand;
  /** Populate `rowGroupCache` for this row so hover previews are O(1) (default true). */
  cacheGroups?: boolean;
}>;

export type BuiltLayerRow = {
  candidates: LayerLabelItem[];
  /** Unified collision-engine candidates corresponding 1:1 with `candidates`. */
  annotations: AnnotationCandidate[];
  groups: AggregatedGroup[];
  suppressedCount: number;
  undated: AdmittedFact[];
};

const MIN_CHIP_SPAN = 43;
const FULL_CHIP_SPAN = 73;
const CHIP_HEIGHT = 24;

/** Build per-row layer chip candidates from a `RowGeometrySlice` using
 * `layerAggregate.ts` and `collisionEngine.ts:evaluateSliceScale`. Preserves
 * every `data-*` attribute, key, anchor, and click handler expected by
 * `layerIntent.ts`, `cameraHost.ts`, and `routes.ts`. */
export function buildLayerLabelCandidates(
  ui: UI,
  slice: RowGeometrySlice,
  options: BuildLayerCandidatesOptions = {}
): BuiltLayerRow {
  const { h, nav, layers, dayCursor } = ui;
  const req = slice.reqId;
  const items = layers.rows.get(req);
  if (!items?.length) {
    if (options.cacheGroups !== false) cacheRowGroups(req, []);
    return { candidates: [], annotations: [], groups: [], suppressedCount: 0, undated: [] };
  }

  const { x, px } = projection(nav.c, nav.d);
  const scaleBand = options.scale ?? (layers.enabled == null ? AUTO_LAYER_SCALE : EXPLICIT_LAYER_SCALE);
  const scale = evaluateSliceScale(slice, scaleBand, px, nav.c.z);
  const room = clamp(176 - px / 2, 106, 158);
  const rule = options.rule ?? DEFAULT_ADAPTER_AGGREGATION;
  const xOfDay = (dayNumber: number) => x(dayNumber * unit);

  const aggregated =
    rule.strategy === 'spatial-cluster'
      ? { ...aggregateSpatialClusterDetailed(items, xOfDay, nav.d.width, rule, room), overflow: [] as AdmittedFact[] }
      : aggregateRowFacts(items, xOfDay, nav.d.width, rule, room, fact => Math.max(57, captionWidth(fact.title) + 26));

  if (options.cacheGroups !== false) cacheRowGroups(req, aggregated.groups);

  if (!scale.visible) {
    const suppressedCount = aggregated.groups.reduce((n, g) => n + g.facts.length, 0) + aggregated.overflow.length;
    return {
      candidates: [],
      annotations: [],
      groups: aggregated.groups,
      suppressedCount,
      undated: aggregated.undated
    };
  }

  const offset = Math.min(slice.heightPx / 2 - 15, 38);
  const route = slice.route;
  const candidates: LayerLabelItem[] = [];
  const annotations: AnnotationCandidate[] = [];
  let suppressedCount = aggregated.overflow.length;

  aggregated.groups.forEach((group, i) => {
    const { left, width, anchorX, facts, layerIds } = group;
    if (width < MIN_CHIP_SPAN || !facts.length) {
      suppressedCount += facts.length;
      return;
    }
    const first = facts[0];
    const many = facts.length > 1;
    const full = width >= FULL_CHIP_SPAN;
    const label = first.title;
    const w = Math.min(width, Math.max(57, captionWidth(label) + (many ? 53 : 26)));
    const start = clamp(anchorX - w / 2, left, left + width - w);
    const center = start + w / 2;
    const hint = [
      route.row.r.title,
      first.title,
      first.detail,
      first.stamp,
      many && msg('图层共 ') + facts.length
    ]
      .filter(Boolean)
      .join(' · ');
    const keys = facts.map(f => f.key);
    const key = groupLabelKey(keys);
    const risk = first.priority >= 13;
    const underDay = dayCursor == null ? undefined : facts.some(f => Number.isFinite(f.when) && Math.floor(f.when!) === dayCursor);
    const props = {
      'data-layer-req': req,
      'data-layer-group': i,
      'data-layer-size': facts.length,
      'data-risk': risk,
      'data-under-day': underDay
    };
    const priority = 63 + first.priority;
    const iconName = risk ? 'alert' : first.target.kind;

    candidates.push({
      key,
      node: route.title,
      w,
      h: CHIP_HEIGHT,
      pt: { x: center, y: slice.yCenter },
      anchorX,
      offsets: [[0, offset]],
      alpha: scale.alpha,
      priority,
      className: 'wn-layer-chip',
      hint,
      props,
      content: h(
        'span',
        null,
        icon(h, iconName, 14),
        full && h('span', null, label),
        many && h('b', null, '+' + (facts.length - 1)),
        h('i', { 'aria-hidden': true })
      ),
      onClick: () => (many ? layers.inspect({ req, keys }) : layers.visit(first.target))
    });

    const layerId = layerIds.find(id => !id.startsWith('adapter/')) ?? layerIds[0] ?? 'tasks';
    annotations.push({
      key,
      layerId,
      reqId: req,
      kind: 'badge',
      anchorX,
      preferredX: center,
      y: slice.yCenter,
      w,
      h: CHIP_HEIGHT,
      minW: 54,
      anchored: true,
      priority,
      alpha: scale.alpha,
      offsets: [[0, offset]],
      node: route.title,
      className: 'wn-layer-chip',
      hint,
      props,
      overflowToHeader: true,
      payload: {
        kind: 'badge',
        label,
        icon: iconName,
        risk,
        count: facts.length,
        facts
      }
    });
  });

  return {
    candidates,
    annotations,
    groups: aggregated.groups,
    suppressedCount,
    undated: aggregated.undated
  };
}

/** Thin unified collision wrapper over `collisionEngine.ts:solveRowCollisions`
 * so `routes.ts`, `timeline.ts`, and `inlineRoute.ts` share one solver with
 * zero duplicated collision math. */
export function solveUnifiedRow(
  slice: RowGeometrySlice,
  candidates: readonly AnnotationCandidate[],
  reserved: readonly ScreenBox[],
  hudExclusions: readonly ScreenBox[],
  viewportWidth: number,
  options?: SolveOptions
): RowLayout {
  return solveRowCollisions(slice, candidates, reserved, hudExclusions, viewportWidth, options);
}
