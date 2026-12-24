import type { NextGenMapLayer } from '@worknerve/contracts/nextgen';
import type { Target, View } from '../domain/data.ts';
import type { Node, Route } from '../domain/geometry.ts';
import type { PersonalWork, WorkScope } from '../domain/personal.ts';
import type { Reading } from '../domain/signals.ts';

// Declarative global layer specification for the NextGen business map.
// Built-in layers and adapter/* layers share one composition, aggregation,
// and collision bus while strictly obeying WorkNerve's authority boundary:
// layers never fabricate facts, dates, ownership, or permissions.

export type LayerKind = 'band' | 'marker' | 'badge' | 'link' | 'summary';
export type LayerCategory =
  | 'personal'
  | 'signals'
  | 'work'
  | 'artifacts'
  | 'agents'
  | 'relations'
  | 'adapter';
export type LayerSurface = 'row' | 'header' | 'stage' | 'moments' | 'canvas';
export type LayerSelection = readonly string[] | null;

export const builtinLayerIds = [
  'my-work',
  'risks',
  'tasks',
  'deliverables',
  'changes',
  'agent-activity',
  'people'
] as const;
export type BuiltinLayerId = (typeof builtinLayerIds)[number];

export const legacyBuiltinLayerIds = ['tasks', 'documents', 'activity'] as const;
export type LegacyBuiltinLayerId = (typeof legacyBuiltinLayerIds)[number];

export const ADAPTER_LAYER_PREFIX = 'adapter/';
export const ADAPTER_LAYER_ID_PATTERN = /^[a-z][a-z0-9._-]{0,79}$/u;

/** Core-only and adapter-admissible target kinds. `change` locators are positional
 * in the current projection and are never admitted from adapter/* definitions. */
export type AdapterTargetKind = NextGenMapLayer['targets'][number]['kind'];
export type CoreFactKind = AdapterTargetKind | 'change';
export const ADAPTER_TARGET_KINDS: ReadonlySet<AdapterTargetKind> = new Set([
  'task',
  'document',
  'event',
  'evidence',
  'activity'
]);

/** Priority tiers enforced by the collision engine so adapters can never evict
 * stage bands, reserved choosers, located pins, or high-priority risk signals. */
export const LAYER_PRIORITY_BOUNDS = {
  skeleton: { min: 100, max: 200 },
  builtin: { min: 50, max: 99 },
  adapter: { min: 40, max: 79 }
} as const;
export const ADAPTER_DEFAULT_PRIORITY = 63;

export function clampAdapterPriority(priority: number): number {
  if (!Number.isFinite(priority)) return ADAPTER_DEFAULT_PRIORITY;
  return Math.max(
    LAYER_PRIORITY_BOUNDS.adapter.min,
    Math.min(LAYER_PRIORITY_BOUNDS.adapter.max, Math.round(priority))
  );
}

/** Reference into the trusted AdmittedFactPool. Carries identity only—never
 * display text, timestamps, coordinates, or permission flags. */
export type FactRef = Readonly<{
  requirementId: string;
  kind: CoreFactKind;
  id: string;
}>;

export function factIdentity(req: string, kind: string, id: string): string {
  return JSON.stringify([req, kind, id]);
}

/** Authorized fact materialized once by the core fact pool (structurally
 * compatible with layerModel.ts `MapFact`). */
export type AdmittedFact = {
  key: string;
  target: Target & { req: string };
  phases: string[];
  title: string;
  detail: string;
  stamp: string;
  when?: number;
  priority: number;
  groups: string[];
};

/** Read-only authorized inputs passed to `LayerSpec.select`. */
export type AdmittedContext = Readonly<{
  view: View;
  readings: ReadonlyMap<string, readonly Reading[]>;
  personal?: PersonalWork;
  acknowledged?: ReadonlySet<string>;
  /** Exact lookup keyed by `factIdentity(req, kind, id)`. */
  admitted: ReadonlyMap<string, AdmittedFact>;
  /** Admitted facts grouped by requirement ID. */
  byReq: ReadonlyMap<string, readonly AdmittedFact[]>;
}>;

/** Two-axis scale visibility rule compatible with fixed rows (Wave 2) and
 * dynamic Focus + Context row heights (Wave 3). */
export type ScaleBand = Readonly<{
  /** Minimum rendered row height (px) where in-row items begin fading in. */
  minPitch?: number;
  /** Rendered row height (px) where in-row items reach full opacity. */
  fadeInPitch?: number;
  /** Optional upper row height (px) above which the layer yields to deeper detail. */
  maxPitch?: number;
  /** Minimum horizontal time scale (px per calendar day). */
  minPxPerDay?: number;
  /** Horizontal time scale (px per day) where items reach full opacity. */
  fadeInPxPerDay?: number;
  /** Optional vertical zoom bounds. */
  minZoom?: number;
  maxZoom?: number;
  /** Fallback presentation when below scale threshold or lacking a calendar date. */
  belowThreshold: 'header-summary' | 'compact-badge' | 'hide';
}>;

export type ScaleMetrics = Readonly<{
  heightPx: number;
  pxPerDay: number;
  zoom: number;
}>;

export type ScaleEvaluation = Readonly<{
  visible: boolean;
  alpha: number;
  fallback: ScaleBand['belowThreshold'] | 'inline';
}>;

function smoothStep(lo: number, hi: number, value: number): number {
  if (hi <= lo) return value >= hi ? 1 : 0;
  const t = Math.max(0, Math.min(1, (value - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
}

/** Pure deterministic evaluation of a layer's `ScaleBand` against current row geometry. */
export function evaluateScaleBand(band: ScaleBand, metrics: ScaleMetrics): ScaleEvaluation {
  const { heightPx, pxPerDay, zoom } = metrics;
  if (band.maxPitch !== undefined && heightPx > band.maxPitch) {
    return { visible: false, alpha: 0, fallback: 'hide' };
  }
  if (band.minZoom !== undefined && zoom < band.minZoom) {
    return { visible: false, alpha: 0, fallback: band.belowThreshold };
  }
  if (band.maxZoom !== undefined && zoom > band.maxZoom) {
    return { visible: false, alpha: 0, fallback: 'hide' };
  }
  let alpha = 1;
  if (band.minPitch !== undefined) {
    const end = band.fadeInPitch ?? band.minPitch;
    alpha *= smoothStep(band.minPitch, end, heightPx);
  }
  if (band.minPxPerDay !== undefined) {
    const end = band.fadeInPxPerDay ?? band.minPxPerDay;
    alpha *= smoothStep(band.minPxPerDay, end, pxPerDay);
  }
  if (alpha <= 0.05) {
    return { visible: false, alpha: 0, fallback: band.belowThreshold };
  }
  return { visible: true, alpha, fallback: 'inline' };
}

export type AggregationRule = Readonly<{
  strategy: 'none' | 'spatial-cluster' | 'chronological-pool' | 'row-summary';
  minSpacingPx?: number;
  maxSpacingPx?: number;
  representative: 'highest-priority' | 'latest' | 'earliest';
  mergeAcrossLayers?: boolean;
}>;

export type LayerSpec = Readonly<{
  id: string;
  label: string;
  icon: string;
  category: LayerCategory;
  kind: LayerKind;
  priority: number;
  scale: ScaleBand;
  aggregate: AggregationRule;
  surfaces: readonly LayerSurface[];
  select(ctx: AdmittedContext): readonly FactRef[];
}>;

// --- Wave 2 / Wave 3 Unified Geometry & Collision Contract ---

export type ScreenBox = {
  x: number;
  y: number;
  w: number;
  h: number;
  reserved?: boolean;
};

/** Dynamic row geometry slice injected into the layer pipeline.
 * Wave 2 supplies fixed `rowPitch * z`; Wave 3 supplies variable Focus + Context
 * row heights and only passes slices inside the virtualized viewport window. */
export type RowGeometrySlice = Readonly<{
  reqId: string;
  route: Route;
  yCenter: number;
  yTop: number;
  heightPx: number;
  focusLevel: 'context' | 'normal' | 'expanded';
}>;

export type AnnotationPayload =
  | Readonly<{
      kind: 'band';
      fromX: number;
      toX: number;
      label?: string;
      tone?: string;
      planned?: boolean;
      facts: readonly AdmittedFact[];
    }>
  | Readonly<{
      kind: 'marker' | 'badge';
      label: string;
      icon: string;
      risk?: boolean;
      count: number;
      facts: readonly AdmittedFact[];
    }>
  | Readonly<{
      kind: 'link';
      fromX: number;
      fromY: number;
      toX: number;
      toY: number;
      angle: number;
      caption: string;
      dependency?: boolean;
      target: Target;
    }>
  | Readonly<{
      kind: 'summary';
      label: string;
      icon: string;
      count: number;
      facts: readonly AdmittedFact[];
    }>;

/** Uniform collision candidate emitted by built-in layers, adapter layers, and
 * core row annotations for the single deterministic placement solver. */
export type AnnotationCandidate = Readonly<{
  key: string;
  layerId: string;
  reqId: string;
  kind: LayerKind;
  /** Exact projected time coordinate in screen px (never mutated by collision). */
  anchorX: number;
  /** Preferred horizontal center in screen px before collision adjustment. */
  preferredX?: number;
  y: number;
  w: number;
  h: number;
  /** Minimum shrinkable width when fitting around `anchorX` (default 54px). */
  minW?: number;
  /** If true, collision may shrink width toward `anchorX` but never detach from it. */
  anchored?: boolean;
  priority: number;
  alpha: number;
  offsets: readonly (readonly [number, number])[];
  stems?: readonly number[];
  node?: Node;
  hue?: number;
  className?: string;
  hint: string;
  props?: Readonly<Record<string, unknown>>;
  /** When suppressed by collision, fold member facts into the row-header bucket. */
  overflowToHeader?: boolean;
  payload: AnnotationPayload;
}>;

export type PlacedAnnotation = Readonly<{
  candidate: AnnotationCandidate;
  box: ScreenBox;
}>;

export type AggregatedGroup = Readonly<{
  left: number;
  width: number;
  anchorX: number;
  facts: readonly AdmittedFact[];
  layerIds: readonly string[];
}>;

/** Per-row output of the unified layer pipeline. Cached per frame so hover
 * previews (`layerIntent.ts`) do O(1) lookup and suppressed/undated facts stay
 * reachable through the row header. */
export type RowLayoutResult = Readonly<{
  reqId: string;
  placed: readonly PlacedAnnotation[];
  suppressed: readonly AdmittedFact[];
  groups: readonly AggregatedGroup[];
  /** Facts routed to the row header (below scale threshold, undated, or suppressed). */
  headerBucket: readonly AdmittedFact[];
}>;

// --- Role / Scenario Layer Presets ---

export type LayerPresetId =
  | 'auto'
  | 'my-delivery'
  | 'risks'
  | 'changes-review'
  | 'stages-only';

export type LayerPreset = Readonly<{
  id: LayerPresetId;
  label: string;
  description: string;
  icon: string;
  /** `null` = adaptive auto disclosure; `string[]` = explicit layer set. */
  layers: LayerSelection;
  requiresViewer?: boolean;
  preferredWorkScope?: WorkScope;
  priorityBoost?: Readonly<Record<string, number>>;
}>;

export const layerPresets: readonly LayerPreset[] = [
  {
    id: 'auto',
    label: '自动显示',
    description: '靠近时展开，停留时预览。',
    icon: 'map',
    layers: null
  },
  {
    id: 'my-delivery',
    label: '本人交付',
    description: '聚焦本人负责任务、交付物与阻塞风险。',
    icon: 'person',
    layers: ['my-work', 'deliverables', 'risks'],
    requiresViewer: true,
    preferredWorkScope: 'mine'
  },
  {
    id: 'risks',
    label: '风险与阻塞',
    description: '集中展示受阻任务、失败验证、改期与待确认建议。',
    icon: 'alert',
    layers: ['risks', 'agent-activity', 'changes'],
    priorityBoost: { risks: 10, 'agent-activity': 4 }
  },
  {
    id: 'changes-review',
    label: '改期与变更复核',
    description: '对照交付改期、文档修订与验证结果。',
    icon: 'change',
    layers: ['changes', 'deliverables', 'risks'],
    priorityBoost: { changes: 8, deliverables: 4 }
  },
  {
    id: 'stages-only',
    label: '仅阶段',
    description: '隐藏叠加标注，仅保留阶段时间线与交付日。',
    icon: 'phase',
    layers: []
  }
] as const;

export const allowedPresetIds: ReadonlySet<LayerPresetId> = new Set(
  layerPresets.map(preset => preset.id)
);

const presetsById = new Map<string, LayerPreset>(
  layerPresets.map(preset => [preset.id, preset])
);

export function presetById(id: string | undefined): LayerPreset | undefined {
  return id ? presetsById.get(id) : undefined;
}

/** Non-destructive soft layer emphasis when `workScope` is active in `auto` mode. */
export function workScopeDefaultBoost(scope?: WorkScope): readonly BuiltinLayerId[] {
  switch (scope) {
    case 'mine':
      return ['my-work'];
    case 'shared':
      return ['my-work', 'people'];
    case 'waiting':
      return ['my-work', 'risks'];
    case 'downstream':
      return ['my-work', 'risks'];
    default:
      return [];
  }
}

// --- Legacy Alias Normalization ---

export const LEGACY_LAYER_ALIASES: Readonly<Record<string, readonly string[]>> = {
  documents: ['deliverables'],
  activity: ['changes', 'agent-activity']
};

export type NormalizeLayerOptions = Readonly<{
  /** When non-empty input loses every entry after allowlist filtering (e.g. a
   * removed adapter or revoked layer), return `null` (auto) instead of `[]`. */
  fallbackToAutoIfEmpty?: boolean;
}>;

/** Normalize and deduplicate a layer selection, resolving legacy IDs (`documents`,
 * `activity`) transparently against `availableIds` while failing closed on
 * unknown or revoked IDs. Exact IDs in `availableIds` always win over aliases. */
export function normalizeLayerSelection(
  selection: LayerSelection,
  availableIds?: ReadonlySet<string>,
  options?: NormalizeLayerOptions
): LayerSelection {
  if (selection === null) return null;
  if (selection.length === 0) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (id: string) => {
    if (!seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  };
  for (const raw of selection) {
    if (typeof raw !== 'string' || !raw) continue;
    if (availableIds) {
      if (availableIds.has(raw)) {
        push(raw);
      } else if (Object.hasOwn(LEGACY_LAYER_ALIASES, raw)) {
        for (const mapped of LEGACY_LAYER_ALIASES[raw]) {
          if (availableIds.has(mapped)) push(mapped);
        }
      }
    } else if (Object.hasOwn(LEGACY_LAYER_ALIASES, raw)) {
      for (const mapped of LEGACY_LAYER_ALIASES[raw]) push(mapped);
    } else {
      push(raw);
    }
  }
  if (!out.length && options?.fallbackToAutoIfEmpty) return null;
  return out;
}

// --- Equal-Citizen Adapter Layer Adapter (`NextGenMapLayer` -> `LayerSpec`) ---

export const DEFAULT_ADAPTER_SCALE: ScaleBand = {
  minPitch: 87,
  fadeInPitch: 109,
  belowThreshold: 'header-summary'
};

export const DEFAULT_ADAPTER_AGGREGATION: AggregationRule = {
  strategy: 'spatial-cluster',
  minSpacingPx: 106,
  maxSpacingPx: 158,
  representative: 'highest-priority',
  mergeAcrossLayers: true
};

/** Wrap an untrusted client-composed `NextGenMapLayer` into an equal-citizen
 * `LayerSpec`. Rejects malformed IDs, blank labels, duplicate IDs, non-adapter
 * target kinds (`change`, `person`, `phase`), and strips any fabricated fields. */
export function adaptNextGenMapLayer(
  raw: NextGenMapLayer | null | undefined,
  seenIds?: Set<string>
): LayerSpec | undefined {
  if (
    !raw ||
    typeof raw.id !== 'string' ||
    !ADAPTER_LAYER_ID_PATTERN.test(raw.id) ||
    typeof raw.label !== 'string' ||
    !raw.label.trim() ||
    !Array.isArray(raw.targets) ||
    seenIds?.has(raw.id)
  ) {
    return undefined;
  }
  seenIds?.add(raw.id);

  const refs: FactRef[] = [];
  const dedupe = new Set<string>();
  for (const target of raw.targets) {
    if (
      !target ||
      typeof target.id !== 'string' ||
      typeof target.requirementId !== 'string' ||
      typeof target.kind !== 'string' ||
      !ADAPTER_TARGET_KINDS.has(target.kind as AdapterTargetKind)
    ) {
      continue;
    }
    const key = factIdentity(target.requirementId, target.kind, target.id);
    if (dedupe.has(key)) continue;
    dedupe.add(key);
    refs.push({
      requirementId: target.requirementId,
      kind: target.kind,
      id: target.id
    });
  }

  return {
    id: ADAPTER_LAYER_PREFIX + raw.id,
    label: raw.label,
    icon: 'layers',
    category: 'adapter',
    kind: 'badge',
    priority: clampAdapterPriority(ADAPTER_DEFAULT_PRIORITY),
    scale: DEFAULT_ADAPTER_SCALE,
    aggregate: DEFAULT_ADAPTER_AGGREGATION,
    surfaces: ['row', 'header', 'stage', 'moments'],
    select(ctx) {
      return refs.filter(ref =>
        ctx.admitted.has(factIdentity(ref.requirementId, ref.kind, ref.id))
      );
    }
  };
}
