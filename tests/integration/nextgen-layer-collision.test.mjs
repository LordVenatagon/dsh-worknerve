import assert from 'node:assert/strict';
import { test } from 'node:test';
import { performance } from 'node:perf_hooks';
import {
  aggregateChronologicalPool,
  aggregateRowFacts,
  aggregateRowSummary,
  aggregateSpatialCluster,
  aggregateSpatialClusterDetailed,
  factOrder
} from '../../packages/dsh-plugin/src/client/workspace/layers/layerAggregate.ts';
import {
  candidateOrder,
  effectivePriority,
  evaluateSliceScale,
  fitAnchoredLabel,
  layoutVisibleRows,
  selectVisibleSlices,
  solveRowCollisions
} from '../../packages/dsh-plugin/src/client/workspace/layers/collisionEngine.ts';
import {
  DEFAULT_ADAPTER_AGGREGATION,
  DEFAULT_ADAPTER_SCALE,
  evaluateScaleBand
} from '../../packages/dsh-plugin/src/client/workspace/layers/layerSpec.ts';

// The legacy references import data.ts, which needs the built contracts
// package (CI runs `pnpm build` first). Without a build the two equivalence
// checks are reported as skipped with the reason, never silently passed.
let groupAtScale, packCaptions, legacySkip = false;
try {
  ({ groupAtScale } = await import('../../packages/dsh-plugin/src/client/workspace/layers/layerModel.ts'));
  ({ packCaptions } = await import('../../packages/dsh-plugin/src/client/workspace/domain/rail.ts'));
} catch (error) {
  if (error?.code !== 'ERR_MODULE_NOT_FOUND') throw error;
  legacySkip = 'legacy reference needs built @worknerve/contracts (pnpm build): ' + error.message.split('\n')[0];
}

// --- fixtures (synthetic, no browser globals) ---
const D0 = 20000;
const fact = (id, when, priority = 5, groups = ['tasks'], req = 'R-1') => ({
  key: JSON.stringify([req, 'task', id]),
  target: { kind: 'task', id, req },
  phases: [],
  title: id,
  detail: '',
  stamp: '',
  when,
  priority,
  groups
});
const rng = seed => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const shuffle = (items, seed) => {
  const r = rng(seed), out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};
const xOf = pxPerDay => d => (d - D0) * pxPerDay;
const keys = group => group.facts.map(f => f.key);
const spatial = { strategy: 'spatial-cluster', representative: 'highest-priority' };

function denseRow(n = 64, seed = 7) {
  const r = rng(seed), facts = [];
  for (let i = 0; i < n; i++) {
    const when = D0 + Math.floor(r() * 12) + (r() < 0.3 ? 0.5 : 0);
    facts.push(fact('T-' + String(i).padStart(3, '0'), when, [4, 5, 10, 13, 14][Math.floor(r() * 5)],
      r() < 0.4 ? ['tasks', 'adapter/qa'] : ['tasks']));
  }
  return facts;
}

const slice = (reqId, yTop, heightPx = 170, focusLevel = 'normal') =>
  ({ reqId, route: {}, yTop, heightPx, yCenter: yTop + heightPx / 2, focusLevel });
const candidate = (key, over = {}) => {
  const facts = over.facts ?? [fact(key, D0 + 1)];
  return {
    key, layerId: 'tasks', reqId: 'R-1', kind: 'badge', anchorX: 300, y: 85, w: 120, h: 22,
    priority: 60, alpha: 1, offsets: [[0, 0]], hint: key,
    payload: { kind: 'badge', label: key, icon: 'task', count: facts.length, facts },
    ...over
  };
};

// --- aggregation ---
test('spatial cluster is permutation invariant and anchors exactly at x(facts[0].when)', () => {
  const facts = denseRow();
  const x = xOf(37);
  for (const representative of ['highest-priority', 'latest', 'earliest']) {
    const rule = { ...spatial, representative };
    const base = aggregateSpatialCluster(facts, x, 420, rule, 64);
    assert.ok(base.length > 3 && base.length < facts.length, 'dense row actually clusters');
    for (let seed = 1; seed <= 25; seed++) {
      assert.deepEqual(aggregateSpatialCluster(shuffle(facts, seed), x, 420, rule, 64), base, representative + ' seed ' + seed);
    }
    for (const [i, g] of base.entries()) {
      assert.equal(g.anchorX, x(g.facts[0].when), 'anchor never moves to the cluster midpoint');
      assert.ok(g.left <= g.anchorX && g.anchorX <= g.left + g.width, 'anchor inside its own span');
      if (i) assert.ok(base[i - 1].left + base[i - 1].width <= g.left, 'disjoint spans');
      assert.deepEqual(g.layerIds, [...new Set(g.facts.flatMap(f => f.groups))].sort());
    }
    if (representative === 'highest-priority') {
      for (const g of base) assert.deepEqual(g.facts, [...g.facts].sort(factOrder));
    }
  }
});

test('spatial cluster reproduces groupAtScale for the legacy rule', { skip: legacySkip }, () => {
  const facts = denseRow(80, 11), x = xOf(29);
  for (const room of [24, 64, 106]) {
    const legacy = groupAtScale(facts.map(f => ({ ...f })), x, 360, room);
    const next = aggregateSpatialCluster(facts, x, 360, spatial, room);
    assert.deepEqual(next.map(g => [g.left, g.width, keys(g)]), legacy.map(g => [g.left, g.width, keys(g)]));
  }
  // Declarative spacing bounds clamp the caller's room.
  const bounded = aggregateSpatialCluster(facts, x, 360, DEFAULT_ADAPTER_AGGREGATION, 10);
  const legacy = groupAtScale(facts.map(f => ({ ...f })), x, 360, DEFAULT_ADAPTER_AGGREGATION.minSpacingPx);
  assert.deepEqual(bounded.map(keys), legacy.map(keys));
});

test('undated facts are routed out of groups and never dropped, for every strategy', () => {
  const facts = [...denseRow(30, 3), fact('U-1', undefined, 14), fact('U-2', NaN, 4), fact('U-3', Infinity, 9),
    fact('OFF-1', D0 + 400, 13), fact('OFF-2', D0 - 3, 5)];
  const x = xOf(30);
  for (const strategy of ['none', 'spatial-cluster', 'chronological-pool', 'row-summary']) {
    const out = aggregateRowFacts(shuffle(facts, 5), x, 400, { ...spatial, strategy, minSpacingPx: 6 }, 48, () => 90);
    assert.deepEqual(out.undated.map(f => f.target.id).sort(), ['U-1', 'U-2', 'U-3'], strategy);
    for (const g of out.groups) assert.ok(g.facts.every(f => Number.isFinite(f.when)), strategy + ' groups are dated');
    const all = [...out.groups.flatMap(g => g.facts), ...out.undated, ...out.offscreen, ...out.overflow].map(f => f.key);
    assert.equal(new Set(all).size, all.length, strategy + ' no duplicates');
    assert.deepEqual([...all].sort(), facts.map(f => f.key).sort(), strategy + ' every fact accounted for');
  }
  const detailed = aggregateSpatialClusterDetailed(facts, x, 400, spatial, 48);
  assert.deepEqual(detailed.offscreen.map(f => f.target.id).sort(), ['OFF-1', 'OFF-2']);
});

const poolFacts = Array.from({ length: 14 }, (_, i) => fact('C-' + i, D0 + Math.floor(i / 3) * 0.6, 30 - i));
const poolX = xOf(48), poolMeasure = f => 40 + f.title.length * 6;

test('chronological pool matches packCaptions centers', { skip: legacySkip }, () => {
  const width = 640;
  const pool = aggregateChronologicalPool(shuffle(poolFacts, 9), poolX, poolMeasure, 6, width);
  const sorted = [...poolFacts].sort(factOrder);
  const reference = packCaptions(sorted.map(f => ({ id: f.key, x: poolX(f.when), width: poolMeasure(f), priority: f.priority })), width, 6, 8);
  assert.equal(pool.groups.length, reference.size);
  for (const g of pool.groups) assert.ok(Math.abs(g.left + g.width / 2 - reference.get(g.facts[0].key)) < 1e-9);
  const narrow = aggregateChronologicalPool(poolFacts, poolX, poolMeasure, 6, 200);
  const narrowRef = packCaptions(sorted.map(f => ({ id: f.key, x: poolX(f.when), width: poolMeasure(f), priority: f.priority })), 200, 6, 8);
  assert.deepEqual(narrow.groups.map(g => g.facts[0].key).sort(), [...narrowRef.keys()].sort());
});

test('chronological pool keeps exact anchor stems, isotonic order and overflow', () => {
  const facts = poolFacts, x = poolX, measure = poolMeasure;
  const pool = aggregateChronologicalPool(shuffle(facts, 9), x, measure, 6, 640);
  assert.deepEqual(aggregateChronologicalPool(shuffle(facts, 4), x, measure, 6, 640), pool, 'permutation invariant');
  assert.equal(pool.groups.length + pool.overflow.length, facts.length);
  for (const g of pool.groups) {
    assert.equal(g.facts.length, 1);
    assert.equal(g.anchorX, x(g.facts[0].when));
    assert.ok(g.left >= 8 - 1e-9 && g.left + g.width <= 640 - 8 + 1e-9, 'inside padded row');
  }
  const chrono = [...pool.groups].sort((a, b) => a.anchorX - b.anchorX || factOrder(a.facts[0], b.facts[0]));
  for (let i = 1; i < chrono.length; i++) assert.ok(chrono[i - 1].left < chrono[i].left, 'captions keep chronological order');
  const byLeft = [...pool.groups].sort((a, b) => a.left - b.left);
  for (let i = 1; i < byLeft.length; i++) assert.ok(byLeft[i - 1].left + byLeft[i - 1].width + 6 <= byLeft[i].left + 1e-9);
  const narrow = aggregateChronologicalPool(facts, x, measure, 6, 200);
  assert.ok(narrow.overflow.length > 0, 'a full row overflows to the header');
  assert.ok(narrow.overflow.every(f => !narrow.groups.some(g => g.facts.includes(f))));
});

test('row summary produces one representative group with +N count', () => {
  const facts = [fact('A', D0 + 1, 5), fact('B', D0 + 4, 14), fact('C', D0 + 2, 9), fact('U', undefined, 99)];
  const g = aggregateRowSummary(shuffle(facts, 2), spatial, xOf(10), 800);
  assert.equal(g.facts.length, 3);
  assert.equal(g.facts[0].target.id, 'B');
  assert.equal(g.anchorX, 40);
  assert.equal(aggregateRowSummary(facts, { ...spatial, representative: 'earliest' }).facts[0].target.id, 'A');
  assert.equal(aggregateRowSummary([fact('U', undefined)], spatial), undefined);
});

// --- collision ---
test('fitAnchoredLabel shrinks and shifts but always keeps the anchor inside', () => {
  const left = { x: 250, y: 0, w: 60, h: 20 }, right = { x: 360, y: 0, w: 40, h: 20 };
  const fit = fitAnchoredLabel(300, 160, 40, 0, 800, [left, right]);
  assert.ok(fit && fit.left <= 300 && 300 <= fit.right);
  assert.ok(fit.left >= 283 && fit.right <= 337);
  assert.equal(fitAnchoredLabel(300, 160, 40, 0, 800, [{ x: 300, y: 0, w: 30, h: 20 }]), undefined, 'covered anchor');
  assert.equal(fitAnchoredLabel(300, 160, 80, 0, 800, [left, right]), undefined, 'below minWidth');
  const edge = fitAnchoredLabel(790, 160, 40, 6, 794, [], { preferredX: 900 });
  assert.ok(edge.right <= 794 && edge.left <= 790 && 790 <= edge.right && edge.w === 160);
  const pushed = fitAnchoredLabel(100, 120, 40, 0, 800, [], { preferredX: 400 });
  assert.ok(pushed.left <= 100 && 100 <= pushed.right, 'preferred offset never detaches the anchor');
  const banded = fitAnchoredLabel(300, 160, 40, 0, 800, [{ ...left, y: 200 }], { y: 0, h: 22 });
  assert.equal(banded.w, 160, 'obstacles in another vertical band are ignored');
});

test('adapters cannot displace reserved stage skeleton or risk alerts; rejects are accounted', () => {
  const row = slice('R-1', 0);
  const stage = { x: 300, y: 85, w: 200, h: 30, reserved: true };
  const riskFact = fact('RISK', D0 + 2, 14);
  const risk = candidate('risk', { layerId: 'risks', priority: 90, anchorX: 600, y: 50, facts: [riskFact] });
  const greedy = candidate('greedy', { layerId: 'adapter/qa', priority: 500, anchorX: 600, y: 50 });
  const onStage = candidate('on-stage', { layerId: 'adapter/qa', priority: 200, anchorX: 300 });
  const moved = candidate('moved', { layerId: 'adapter/qa', priority: 70, anchorX: 900, y: 85, offsets: [[0, 0], [0, -40]] });
  const blocker = candidate('blocker', { layerId: 'tasks', priority: 80, anchorX: 900, y: 85 });
  const faded = candidate('faded', { alpha: 0, anchorX: 1100 });
  const shared = candidate('shared', { layerId: 'adapter/qa', priority: 50, anchorX: 300, facts: [riskFact] });
  const quiet = candidate('quiet', { layerId: 'adapter/qa', priority: 50, anchorX: 300, overflowToHeader: false });
  const all = [greedy, onStage, risk, moved, blocker, faded, shared, quiet];
  assert.equal(effectivePriority(greedy), 79);
  const result = solveRowCollisions(row, all, [stage], [], 1280);
  const placed = new Map(result.placed.map(p => [p.candidate.key, p.box]));
  assert.deepEqual([...placed.keys()].sort(), ['blocker', 'moved', 'risk']);
  assert.equal(placed.get('moved').y, 45, 'second offset used');
  assert.deepEqual(result.suppressedCandidates.map(c => c.key).sort(), ['faded', 'greedy', 'on-stage', 'quiet', 'shared']);
  const sup = result.suppressed.map(f => f.target.id).sort();
  assert.deepEqual(sup, ['faded', 'greedy', 'on-stage', 'quiet'], 'facts visible elsewhere are not repeated');
  assert.deepEqual(result.headerBucket.map(f => f.target.id).sort(), ['faded', 'greedy', 'on-stage']);
  for (const box of placed.values()) assert.ok(!(Math.abs(box.x - stage.x) * 2 < box.w + stage.w + 5 && Math.abs(box.y - stage.y) * 2 < box.h + stage.h + 4));
  for (let seed = 1; seed <= 10; seed++) {
    assert.deepEqual(solveRowCollisions(row, shuffle(all, seed), [stage], [], 1280), result, 'deterministic under permutation');
  }
  const ordered = [...all].sort(candidateOrder).map(c => c.key);
  assert.equal(ordered[0], 'risk');
});

test('anchored labels, soft pins and HUD exclusions', () => {
  const row = slice('R-1', 0);
  const neighbour = { x: 230, y: 85, w: 60, h: 22, reserved: true };
  const anchored = candidate('time', { anchored: true, anchorX: 300, w: 160, minW: 54 });
  const r1 = solveRowCollisions(row, [anchored], [neighbour], [], 1280);
  const box = r1.placed[0].box;
  assert.ok(box.x - box.w / 2 <= 300 && 300 <= box.x + box.w / 2 && box.w < 160 && box.w >= 54);
  const pin = { x: 300, y: 85, w: 24, h: 24, reserved: false };
  const low = candidate('low', { priority: 80 }), high = candidate('high', { priority: 120, layerId: 'stage' });
  assert.deepEqual(solveRowCollisions(row, [low], [pin], [], 1280).placed, []);
  assert.equal(solveRowCollisions(row, [high], [pin], [], 1280).placed.length, 1);
  const adapterHigh = candidate('ad', { priority: 120, layerId: 'adapter/x' });
  assert.deepEqual(solveRowCollisions(row, [adapterHigh], [pin], [], 1280).placed, [], 'adapter priority is clamped below pin override');
  const hud = { x: 300, y: 85, w: 400, h: 60 };
  const hidden = solveRowCollisions(row, [high], [], [hud], 1280);
  assert.equal(hidden.placed.length, 0);
  assert.equal(hidden.headerBucket.length, 1);
  const fallback = candidate('fb', { anchorX: 300, w: 200, minW: 60, offsets: [[0, 0]] });
  const fb = solveRowCollisions(row, [fallback], [neighbour], [], 1280);
  assert.equal(fb.placed.length, 1, 'non-anchored candidate with minW falls back to anchored fitting');
  assert.ok(fb.placed[0].box.w < 200);
});

test('Focus+Context row heights drive scale bands and row clipping', () => {
  const context = slice('R-c', 0, 36, 'context'), normal = slice('R-n', 36, 170), focus = slice('R-f', 206, 220, 'expanded');
  const c = evaluateSliceScale(context, DEFAULT_ADAPTER_SCALE, 30);
  assert.deepEqual([c.visible, c.fallback], [false, 'header-summary']);
  const n = evaluateSliceScale(normal, DEFAULT_ADAPTER_SCALE, 30);
  assert.deepEqual([n.visible, n.alpha, n.fallback], [true, 1, 'inline']);
  const f = evaluateSliceScale(focus, DEFAULT_ADAPTER_SCALE, 30);
  assert.deepEqual([f.visible, f.fallback], [true, 'inline']);
  assert.deepEqual(evaluateScaleBand({ minPitch: 60, maxPitch: 200, belowThreshold: 'compact-badge' }, { heightPx: 220, pxPerDay: 30, zoom: 1 }).fallback, 'hide');
  // A label that cannot fit inside the 36px context row goes to its header.
  const item = candidate('ctx', { reqId: 'R-c', y: 18, offsets: [[0, -38], [0, 38]], alpha: c.alpha || 0.5 });
  const res = solveRowCollisions(context, [item], [], [], 1280);
  assert.equal(res.placed.length, 0);
  assert.deepEqual(res.headerBucket.map(x => x.target.id), ['ctx']);
  const big = solveRowCollisions(focus, [{ ...item, reqId: 'R-f', y: focus.yCenter }], [], [], 1280);
  assert.equal(big.placed.length, 1);
});

// --- 200 requirements / 2000 tasks synthetic benchmark ---
test('layoutVisibleRows: 200-req / 2000-task model, 20 visible rows within frame budget', () => {
  const pxPerDay = 30, viewportWidth = 1440, x = d => (d - D0) * pxPerDay;
  const rows = new Map();
  const r = rng(42);
  for (let i = 0; i < 200; i++) {
    const req = 'R-' + String(i).padStart(3, '0');
    const facts = [];
    for (let t = 0; t < 10; t++) {
      const when = r() < 0.05 ? undefined : D0 + Math.floor(r() * 60) + (r() < 0.2 ? 0.5 : 0);
      const pr = r();
      const groups = pr < 0.1 ? ['risks', 'tasks'] : pr < 0.4 ? ['tasks', 'adapter/qa'] : ['tasks'];
      facts.push(fact(req + '-T' + t, when, pr < 0.1 ? 14 : Math.floor(r() * 10), groups, req));
    }
    rows.set(req, facts);
  }
  assert.equal([...rows.values()].flat().length, 2000);
  let y = 0;
  const slices = [...rows.keys()].map((req, i) => {
    const h = i % 17 === 0 ? 220 : i % 5 === 0 ? 36 : 170;
    const s = slice(req, y, h, h === 220 ? 'expanded' : h === 36 ? 'context' : 'normal');
    y += h;
    return s;
  });
  const visible = selectVisibleSlices(slices, slices[30].yTop, slices[50].yTop);
  assert.deepEqual(visible.map(s => s.reqId), slices.slice(30, 50).map(s => s.reqId));
  assert.equal(selectVisibleSlices(slices, slices[30].yTop + 1, slices[50].yTop + 1).length, 21, 'partial rows included');
  const hud = [{ x: 1300, y: 1100, w: 260, h: 120 }];
  const build = s => {
    const facts = rows.get(s.reqId);
    const agg = aggregateRowFacts(facts, x, viewportWidth, DEFAULT_ADAPTER_AGGREGATION, 106);
    const scale = evaluateSliceScale(s, DEFAULT_ADAPTER_SCALE, pxPerDay);
    const candidates = scale.visible ? agg.groups.map(g => ({
      key: s.reqId + '@' + g.facts[0].key,
      layerId: g.layerIds.includes('risks') ? 'risks' : g.layerIds.includes('adapter/qa') ? 'adapter/qa' : 'tasks',
      reqId: s.reqId, kind: 'badge', anchorX: g.anchorX, y: s.yCenter, w: Math.min(140, g.width + 40), h: 22,
      minW: 54, anchored: true, priority: g.layerIds.includes('risks') ? 90 : 60 + g.facts[0].priority,
      alpha: scale.alpha, offsets: [[0, -38], [0, 38], [96, -38], [-96, -38], [96, 38], [-96, 38]], hint: g.facts[0].title,
      payload: { kind: 'badge', label: g.facts[0].title, icon: 'task', count: g.facts.length, facts: g.facts }
    })) : [];
    const below = scale.visible ? [] : agg.groups.flatMap(g => g.facts);
    const reserved = [{ x: 200, y: s.yCenter, w: 180, h: 24, reserved: true }, { x: 700, y: s.yCenter, w: 300, h: 24, reserved: true }];
    return { candidates, reserved, groups: agg.groups, headerBucket: [...agg.undated, ...agg.overflow, ...below] };
  };
  const run = () => layoutVisibleRows(visible, build, hud, viewportWidth);
  for (let i = 0; i < 5; i++) run();
  const times = [];
  let last;
  for (let i = 0; i < 15; i++) {
    const t0 = performance.now();
    last = run();
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  const median = times[7], worst = times.at(-1);
  const t0 = performance.now();
  const full = layoutVisibleRows(slices, build, hud, viewportWidth);
  const fullMs = performance.now() - t0;
  console.log(`[bench] 20 visible rows: median ${median.toFixed(3)}ms, max ${worst.toFixed(3)}ms; all 200 rows: ${fullMs.toFixed(3)}ms`);
  assert.ok(median < 2, 'visible-window layout median ' + median.toFixed(3) + 'ms exceeds 2ms frame budget');
  assert.equal(last.size, 20);
  assert.equal(full.size, 200);
  assert.deepEqual([...run()], [...last], 'deterministic');
  const placedTotal = [...last.values()].reduce((n, r) => n + r.placed.length, 0);
  const suppressedTotal = [...last.values()].reduce((n, r) => n + r.suppressedCandidates.length, 0);
  console.log(`[bench] visible window placed ${placedTotal}, collision/scale suppressed ${suppressedTotal}`);
  assert.ok(placedTotal > 20 && suppressedTotal > 0, 'benchmark exercises both placement and suppression');
  // Zero unreachable facts: every row fact is placed, in the header, or offscreen.
  for (const s of visible) {
    const res = last.get(s.reqId);
    const agg = aggregateRowFacts(rows.get(s.reqId), x, viewportWidth, DEFAULT_ADAPTER_AGGREGATION, 106);
    const reach = new Set([...res.placed.flatMap(p => p.candidate.payload.facts.map(f => f.key)),
      ...res.headerBucket.map(f => f.key), ...agg.offscreen.map(f => f.key)]);
    for (const f of rows.get(s.reqId)) assert.ok(reach.has(f.key), s.reqId + ' ' + f.key + ' reachable');
    if (s.focusLevel === 'context') assert.equal(res.placed.length, 0, 'context rows collapse to header summary');
    for (const p of res.placed) {
      assert.ok(p.box.y - p.box.h / 2 >= s.yTop && p.box.y + p.box.h / 2 <= s.yTop + s.heightPx);
      assert.ok(p.box.x - p.box.w / 2 <= p.candidate.anchorX && p.candidate.anchorX <= p.box.x + p.box.w / 2);
    }
  }
});

test('mergeAcrossLayers: false isolates personal my-work clusters from generic facts at the same anchor', () => {
  const x = xOf(40);
  const sameDay = D0 + 3;
  const mine1 = fact('MY-1', sameDay, 10, ['my-work', 'tasks']);
  const mine2 = fact('MY-2', sameDay + 0.1, 6, ['my-work', 'tasks']);
  const generic1 = fact('GEN-1', sameDay, 9, ['tasks']);
  const generic2 = fact('GEN-2', sameDay + 0.05, 5, ['deliverables']);
  const generic3 = fact('GEN-3', D0 + 7, 8, ['tasks']);
  const all = [mine1, mine2, generic1, generic2, generic3];

  const isolatedRule = {
    strategy: 'spatial-cluster',
    minSpacingPx: 80,
    maxSpacingPx: 140,
    representative: 'highest-priority',
    mergeAcrossLayers: false
  };
  const sharedRule = {
    strategy: 'spatial-cluster',
    minSpacingPx: 80,
    maxSpacingPx: 140,
    representative: 'highest-priority',
    mergeAcrossLayers: true
  };

  // Partition into isolated (mergeAcrossLayers: false) vs mergeable buckets
  const clusterWithIsolation = items => {
    const isolated = items.filter(f => f.groups.includes('my-work'));
    const shared = items.filter(f => !f.groups.includes('my-work'));
    const mineGroups = aggregateSpatialCluster(isolated, x, 600, isolatedRule, 100);
    const sharedGroups = aggregateSpatialCluster(shared, x, 600, sharedRule, 100);
    return { mineGroups, sharedGroups };
  };

  const base = clusterWithIsolation(all);
  assert.equal(base.mineGroups.length, 1);
  assert.deepEqual(base.mineGroups[0].facts.map(f => f.target.id), ['MY-1', 'MY-2']);
  assert.equal(base.mineGroups[0].anchorX, x(sameDay), 'my-work keeps exact anchorX');
  assert.equal(base.mineGroups[0].facts.some(f => f.target.id.startsWith('GEN-')), false);

  assert.equal(base.sharedGroups.length, 2);
  assert.deepEqual(base.sharedGroups[0].facts.map(f => f.target.id), ['GEN-1', 'GEN-2']);
  assert.equal(base.sharedGroups[0].anchorX, x(sameDay), 'generic cluster keeps exact anchorX');
  assert.deepEqual(base.sharedGroups[1].facts.map(f => f.target.id), ['GEN-3']);

  // Strictly permutation-invariant across 20 shuffles
  for (let seed = 1; seed <= 20; seed++) {
    assert.deepEqual(clusterWithIsolation(shuffle(all, seed)), base, 'seed ' + seed);
  }

  // Feeding isolated my-work + generic groups at the same anchor into solveRowCollisions
  // guarantees my-work (priority 90) wins the primary slot and generic facts stay reachable.
  const row = slice('R-1', 0, 170);
  const candidates = [
    ...base.mineGroups.map(g => candidate('my-work/' + g.facts[0].key, {
      layerId: 'my-work', priority: 90, anchorX: g.anchorX, y: 85, w: 120, h: 22,
      minW: 54, anchored: true, offsets: [[0, -34], [0, 34]], facts: g.facts
    })),
    ...base.sharedGroups.map(g => candidate('tasks/' + g.facts[0].key, {
      layerId: 'tasks', priority: 76, anchorX: g.anchorX, y: 85, w: 120, h: 22,
      minW: 54, anchored: true, offsets: [[0, -34], [0, 34]], facts: g.facts
    }))
  ];
  const solved = solveRowCollisions(row, candidates, [], [], 600);
  const byKey = new Map(solved.placed.map(p => [p.candidate.key, p]));
  const minePlaced = byKey.get('my-work/' + mine1.key);
  const genPlaced = byKey.get('tasks/' + generic1.key);
  assert.ok(minePlaced, 'my-work group placed');
  assert.equal(minePlaced.box.y, 51, 'my-work claims primary upper slot');
  assert.ok(genPlaced, 'co-located generic group takes alternate offset instead of being swallowed');
  assert.equal(genPlaced.box.y, 119, 'generic group moves cleanly to lower slot at same anchorX');
  assert.equal(minePlaced.candidate.anchorX, x(sameDay));
  assert.equal(genPlaced.candidate.anchorX, x(sameDay));
  for (let seed = 1; seed <= 10; seed++) {
    assert.deepEqual(solveRowCollisions(row, shuffle(candidates, seed), [], [], 600), solved, 'collision seed ' + seed);
  }
});
