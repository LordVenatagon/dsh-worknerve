import type { AdmittedFact, AggregatedGroup, AggregationRule } from './layerSpec.ts';

// Declarative per-row aggregation for the unified layer pipeline (W2-B).
// Pure and DOM-free. Every strategy keeps a fact's exact projected time
// coordinate: only the label/hit span may move, never the anchor. Facts
// without a calendar date are routed to `undated` (row header), never dropped.

export type DatedFact = AdmittedFact & { when: number };
export type DayToX = (day: number) => number;

/** Hard cap of a single group's hit/label span (matches `groupAtScale`). */
export const MAX_GROUP_WIDTH = 172;

const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const whenOf = (f: AdmittedFact) => (Number.isFinite(f.when) ? (f.when as number) : -Infinity);
const isDated = (f: AdmittedFact): f is DatedFact => Number.isFinite(f.when);

/** Canonical fact order (identical to `layerModel.ts`): priority desc, newest
 * first, then key. Additional tie breaks make it total, so any permutation of
 * the same input yields the same output. */
export function factOrder(a: AdmittedFact, b: AdmittedFact): number {
  return (
    b.priority - a.priority ||
    whenOf(b) - whenOf(a) ||
    compareText(a.key, b.key) ||
    compareText(a.target.req, b.target.req) ||
    compareText(a.target.kind, b.target.kind) ||
    compareText(a.target.id, b.target.id) ||
    compareText(a.title, b.title) ||
    compareText(a.stamp, b.stamp) ||
    compareText(a.detail, b.detail)
  );
}

/** Order in which facts claim anchors / become `facts[0]` for a rule. */
export function representativeOrder(
  representative: AggregationRule['representative']
): (a: AdmittedFact, b: AdmittedFact) => number {
  switch (representative) {
    case 'latest':
      return (a, b) => whenOf(b) - whenOf(a) || factOrder(a, b);
    case 'earliest':
      return (a, b) => {
        const wa = Number.isFinite(a.when) ? (a.when as number) : Infinity;
        const wb = Number.isFinite(b.when) ? (b.when as number) : Infinity;
        return wa - wb || factOrder(a, b);
      };
    default:
      return factOrder;
  }
}

/** Sort and drop duplicate occurrence keys; the canonical first copy wins. */
function canonical(items: readonly AdmittedFact[], order = factOrder): AdmittedFact[] {
  const seen = new Set<string>();
  return [...items].sort(order).filter(fact => {
    if (seen.has(fact.key)) return false;
    seen.add(fact.key);
    return true;
  });
}

const layerIdsOf = (facts: readonly AdmittedFact[]) =>
  [...new Set(facts.flatMap(f => f.groups))].sort(compareText);

type Slot = { at: number; facts: AdmittedFact[] };

/** Split [0, width) into disjoint spans around sorted anchors. */
function partition(slots: Slot[], width: number, gap: number): AggregatedGroup[] {
  const sorted = slots.sort((a, b) => a.at - b.at || factOrder(a.facts[0], b.facts[0]));
  return sorted.map(({ at, facts }, i) => {
    const low = i === 0 ? 0 : (sorted[i - 1].at + at) / 2 + gap;
    const high = i === sorted.length - 1 ? width : (at + sorted[i + 1].at) / 2 - gap;
    const space = Math.max(0, Math.min(MAX_GROUP_WIDTH, high - low));
    const left = Math.max(low, Math.min(high - space, at - space / 2));
    return { left, width: space, anchorX: at, facts, layerIds: layerIdsOf(facts) };
  });
}

function spacingOf(rule: AggregationRule | undefined, roomPx: number): number {
  const lo = rule?.minSpacingPx ?? 0;
  const hi = rule?.maxSpacingPx ?? Infinity;
  const base = Number.isFinite(roomPx) && roomPx > 0 ? roomPx : lo > 0 ? lo : 1;
  const spacing = Math.min(hi, Math.max(lo, base));
  return spacing > 0 && Number.isFinite(spacing) ? spacing : 1;
}

export type SpatialClusterResult = {
  groups: AggregatedGroup[];
  undated: AdmittedFact[];
  /** Dated facts whose exact anchor lies outside [0, width). */
  offscreen: AdmittedFact[];
};

/** Generalized `groupAtScale`: the highest-ranked fact claims its exact anchor
 * first; at most one anchor per `roomPx` cell (neighbours checked both ways).
 * `group.anchorX === xOfDay(group.facts[0].when)` always holds. */
export function aggregateSpatialClusterDetailed(
  items: readonly AdmittedFact[],
  xOfDay: DayToX,
  width: number,
  rule: AggregationRule | undefined,
  roomPx: number
): SpatialClusterResult {
  const order = representativeOrder(rule?.representative ?? 'highest-priority');
  const facts = canonical(items, order);
  const undated = facts.filter(f => !isDated(f)).sort(factOrder);
  if (!(width > 0 && Number.isFinite(width))) {
    return { groups: [], undated, offscreen: facts.filter(isDated) };
  }
  const spacing = spacingOf(rule, roomPx);
  const slots = new Map<number, Slot>();
  const offscreen: AdmittedFact[] = [];
  for (const fact of facts) {
    if (!isDated(fact)) continue;
    const at = xOfDay(fact.when);
    if (!(at >= 0 && at < width)) {
      offscreen.push(fact);
      continue;
    }
    const cell = Math.floor(at / spacing);
    let closest: Slot | undefined;
    let distance = spacing;
    for (const index of [cell - 1, cell, cell + 1]) {
      const candidate = slots.get(index);
      if (candidate && Math.abs(candidate.at - at) < distance) {
        closest = candidate;
        distance = Math.abs(candidate.at - at);
      }
    }
    if (closest) closest.facts.push(fact);
    else slots.set(cell, { at, facts: [fact] });
  }
  return { groups: partition([...slots.values()], width, Math.min(3, spacing / 4)), undated, offscreen };
}

export function aggregateSpatialCluster(
  items: readonly AdmittedFact[],
  xOfDay: DayToX,
  width: number,
  rule: AggregationRule | undefined,
  roomPx: number
): AggregatedGroup[] {
  return aggregateSpatialClusterDetailed(items, xOfDay, width, rule, roomPx).groups;
}

export type ChronologicalPoolResult = {
  groups: AggregatedGroup[];
  /** Dated, on-screen facts that did not fit in the row (route to header). */
  overflow: AdmittedFact[];
  undated: AdmittedFact[];
  offscreen: AdmittedFact[];
};

/** Isotonic (PAV) caption packing, compatible with `rail.ts:packCaptions`:
 * captions keep chronological order and pool adjacent collisions around their
 * mean offset; each group keeps a stem at the exact anchor. Admission when
 * the row is full is by canonical priority (permutation invariant). */
export function aggregateChronologicalPool(
  items: readonly AdmittedFact[],
  xOfDay: DayToX,
  measureWidth: (fact: AdmittedFact) => number,
  minGapPx = 6,
  viewportWidth = Infinity,
  pad = 8
): ChronologicalPoolResult {
  const facts = canonical(items);
  const undated = facts.filter(f => !isDated(f));
  const width = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : Infinity;
  const gap = Number.isFinite(minGapPx) && minGapPx >= 0 ? minGapPx : 6;
  const offscreen: AdmittedFact[] = [];
  const overflow: AdmittedFact[] = [];
  let remaining = width === Infinity ? Infinity : width - pad * 2 + gap;
  const rounding = width === Infinity ? 0 : Number.EPSILON * width * facts.length;
  const admitted: { fact: DatedFact; x: number; w: number }[] = [];
  for (const fact of facts) {
    if (!isDated(fact)) continue;
    const x = xOfDay(fact.when);
    if (!(x >= 0 && x <= width)) {
      offscreen.push(fact);
      continue;
    }
    const w = measureWidth(fact);
    if (!(w > 0 && Number.isFinite(w)) || w + gap > remaining + rounding) {
      overflow.push(fact);
      continue;
    }
    remaining = Math.max(0, remaining - (w + gap));
    admitted.push({ fact, x, w });
  }
  admitted.sort((a, b) => a.x - b.x || factOrder(a.fact, b.fact));
  const blocks: { start: number; count: number; mean: number }[] = [];
  let offset = pad;
  const centers = admitted.map((item, index) => {
    const at = offset + item.w / 2;
    offset += item.w + gap;
    const last = { start: index, count: 1, mean: item.x - at };
    while (blocks.length && blocks[blocks.length - 1].mean > last.mean) {
      const prior = blocks.pop()!;
      last.start = prior.start;
      last.mean = (prior.mean * prior.count + last.mean * last.count) / (prior.count + last.count);
      last.count += prior.count;
    }
    blocks.push(last);
    return at;
  });
  const groups: AggregatedGroup[] = [];
  for (const block of blocks) {
    const shift = Math.max(0, Math.min(remaining, block.mean));
    for (let i = block.start; i < block.start + block.count; i++) {
      const { fact, x, w } = admitted[i];
      const center = centers[i] + shift;
      groups.push({ left: center - w / 2, width: w, anchorX: x, facts: [fact], layerIds: layerIdsOf([fact]) });
    }
  }
  return { groups, overflow, undated, offscreen };
}

/** One representative row-level summary (`+N`) of all dated facts. Undated
 * facts are reported separately by `aggregateRowFacts`. */
export function aggregateRowSummary(
  items: readonly AdmittedFact[],
  rule: AggregationRule | undefined,
  xOfDay?: DayToX,
  viewportWidth = 0
): AggregatedGroup | undefined {
  const facts = canonical(items, representativeOrder(rule?.representative ?? 'highest-priority')).filter(isDated);
  if (!facts.length) return undefined;
  const at = xOfDay ? xOfDay(facts[0].when as number) : 0;
  const width = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 0;
  return { left: 0, width, anchorX: Number.isFinite(at) ? at : 0, facts, layerIds: layerIdsOf(facts) };
}

export type RowAggregation = {
  groups: AggregatedGroup[];
  /** Facts without a finite calendar date: row header only. */
  undated: AdmittedFact[];
  /** Dated facts outside the current horizontal viewport (reachable by panning). */
  offscreen: AdmittedFact[];
  /** Dated, on-screen facts a strategy could not place (route to header). */
  overflow: AdmittedFact[];
};

/** Dispatch by `rule.strategy`. Invariants for every strategy: groups never
 * contain undated facts; every input fact appears exactly once across
 * `groups`, `undated`, `offscreen`, and `overflow`. */
export function aggregateRowFacts(
  facts: readonly AdmittedFact[],
  xOfDay: DayToX,
  viewportWidth: number,
  rule: AggregationRule,
  roomPx: number,
  measureWidth: (fact: AdmittedFact) => number = () => roomPx
): RowAggregation {
  switch (rule.strategy) {
    case 'spatial-cluster': {
      const out = aggregateSpatialClusterDetailed(facts, xOfDay, viewportWidth, rule, roomPx);
      return { ...out, overflow: [] };
    }
    case 'chronological-pool': {
      const gap = rule.minSpacingPx ?? 6;
      return aggregateChronologicalPool(facts, xOfDay, measureWidth, gap, viewportWidth);
    }
    case 'row-summary': {
      const all = canonical(facts);
      const summary = aggregateRowSummary(all, rule, xOfDay, viewportWidth);
      return { groups: summary ? [summary] : [], undated: all.filter(f => !isDated(f)), offscreen: [], overflow: [] };
    }
    default: {
      const all = canonical(facts);
      const undated = all.filter(f => !isDated(f));
      const offscreen: AdmittedFact[] = [];
      const slots: Slot[] = [];
      const width = viewportWidth > 0 && Number.isFinite(viewportWidth) ? viewportWidth : 0;
      for (const fact of all) {
        if (!isDated(fact)) continue;
        const at = xOfDay(fact.when);
        if (at >= 0 && at < width) slots.push({ at, facts: [fact] });
        else offscreen.push(fact);
      }
      return { groups: partition(slots, width, 0), undated, offscreen, overflow: [] };
    }
  }
}
