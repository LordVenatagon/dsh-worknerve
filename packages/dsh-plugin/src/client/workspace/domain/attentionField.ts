import { language } from '../i18n/locale.ts';
import { neighbors, type Row, type View } from './data.ts';
import { clamp, type Route } from './geometry.ts';
import type { PersonalWork } from './personal.ts';
import { verificationRisk } from './progress.ts';

export type GravityFactor = 'mine' | 'risk' | 'fresh' | 'links' | 'due';
export type AttentionMode = 'bell' | 'top' | 'flat';
export type AttentionTier = 'peak' | 'near' | 'periphery';

export const GRAVITY_FACTORS: readonly GravityFactor[] = ['mine', 'risk', 'fresh', 'links', 'due'];
export const DEFAULT_GRAVITY_FACTORS: readonly GravityFactor[] = ['mine', 'risk', 'fresh'];

export interface AttentionRowState {
  reqId: string;
  score: number;
  rank: number;
  tier: AttentionTier;
  /** Visual weight in [0.48, 1.0]; zooms smoothly toward 1.0 as camera pulls back to global view. */
  weight: number;
  /** True when a peripheral row still holds an urgent anomaly that should pop out. */
  popOut: boolean;
  /** Concise human-readable reason for peak focus (zero black-box scoring). */
  reason?: string;
}

export interface AttentionField {
  mode: AttentionMode;
  factors: readonly GravityFactor[];
  peakReqId?: string;
  focusStrength: number;
  rows: ReadonlyMap<string, AttentionRowState>;
  /** Valid slot permutation for CameraDriver.applySlots() indexed by sorted req IDs. */
  slots: number[];
}

export interface AttentionFieldInput {
  view: View;
  mode: AttentionMode;
  factors: readonly GravityFactor[];
  /** Current camera zoom relative to origin (`nav.c.z / nav.origin.z`). */
  zoomRatio: number;
  unread: ReadonlySet<string>;
  unreadByReq: ReadonlyMap<string, readonly { key: string }[]>;
  mine?: PersonalWork;
  anchorReqId?: string;
  pinnedReqId?: string;
  visible: readonly Route[];
  currentSlots: readonly number[];
}

const slotOfLane = (lane: number) => lane < 0 ? -lane * 2 - 1 : lane * 2;

export function gravityFactorLabel(factor: GravityFactor): string {
  const en = language() === 'en';
  switch (factor) {
    case 'mine': return en ? 'Mine' : '与我有关';
    case 'risk': return en ? 'Risks' : '风险阻断';
    case 'fresh': return en ? 'Recent' : '近期异动';
    case 'links': return en ? 'Linked' : '关联链路';
    case 'due': return en ? 'Due soon' : '交付临近';
  }
}

export function attentionModeLabel(mode: AttentionMode): string {
  const en = language() === 'en';
  switch (mode) {
    case 'bell': return en ? 'Center focus' : '正态居中';
    case 'top': return en ? 'Top focus' : '顶部首焦';
    case 'flat': return en ? 'Balanced' : '均衡全局';
  }
}

function rowReason(v: View, row: Row, hasMine: boolean, hasRisk: boolean, hasFresh: boolean, linked: boolean): string | undefined {
  const en = language() === 'en';
  const tags: string[] = [];
  if (hasMine) tags.push(en ? 'Assigned to me' : '我负责');
  if (verificationRisk(v, row.r.id, row.current)) tags.push(en ? 'Verification risk' : '验证异常');
  else if (row.late) tags.push(en ? 'Overdue' : '交付超期');
  else if (row.blocked.length) tags.push(en ? 'Blocked' : '有受阻');
  else if (hasRisk) tags.push(en ? 'At risk' : '需关注风险');
  if (hasFresh && tags.length < 2) tags.push(row.r.changes.length ? (en ? 'Rescheduled' : '近期改期') : (en ? 'New update' : '刚有动态'));
  if (linked && tags.length < 2) tags.push(en ? 'Linked' : '直接关联');
  return tags.length ? tags.slice(0, 2).join(' · ') : undefined;
}

/** Pure, deterministic Gaussian / Top-Decay attention field over authorized rows.
 * Never fabricates facts, dates, or ownership; respects spatial stability by
 * returning candidate `slots` only for explicit user-triggered reordering. */
export function computeAttentionField(input: AttentionFieldInput): AttentionField {
  const { view, mode, factors, zoomRatio, unread, unreadByReq, mine, anchorReqId, pinnedReqId, visible, currentSlots } = input;
  const active = new Set<GravityFactor>(factors);
  const allRows = view.rows;
  const mineActiveReqs = new Set<string>();
  const mineAnyReqs = new Set<string>();
  if (mine) {
    for (const item of mine.current) { mineActiveReqs.add(item.reqId); mineAnyReqs.add(item.reqId); }
    for (const item of mine.later) mineAnyReqs.add(item.reqId);
  }
  const effectiveAnchor = pinnedReqId ?? anchorReqId;
  const anchorRow = effectiveAnchor ? view.byId.get(effectiveAnchor) : undefined;
  const linkedReqs = new Set<string>();
  if (anchorRow) {
    linkedReqs.add(anchorRow.r.id);
    for (const n of neighbors(view, anchorRow)) linkedReqs.add(n.row.r.id);
  }

  const scored = allRows.map((row, baseIdx) => {
    const reqId = row.r.id;
    const hasMineActive = mineActiveReqs.has(reqId);
    const hasMine = mineAnyReqs.has(reqId);
    const verRisk = !!verificationRisk(view, reqId, row.current);
    const hasRisk = row.late || verRisk || row.blocked.length > 0;
    const hasUnread = (unreadByReq.get(reqId) ?? []).some(r => unread.has(r.key));
    const hasFresh = hasUnread || row.r.changes.length > 0;
    const isLinked = linkedReqs.has(reqId);
    const days = row.delivery?.days;
    let score = 0;
    if (pinnedReqId) {
      if (reqId === pinnedReqId) score += 140;
      else if (isLinked) score += 36;
    }
    if (active.has('mine')) score += hasMineActive ? 32 : hasMine ? 14 : 0;
    if (active.has('risk')) score += (row.late ? 24 : 0) + (verRisk ? 28 : 0) + (row.blocked.length ? 16 : 0);
    if (active.has('fresh')) score += (row.r.changes.length ? 14 : 0) + (hasUnread ? 2 : 0);
    if (active.has('links')) score += reqId === effectiveAnchor ? 28 : isLinked ? 18 : 0;
    if (active.has('due') && days != null) {
      score += days <= 0 ? 18 : days <= 3 ? 14 : days <= 7 ? 8 : days <= 14 ? 3 : 0;
    }
    return { row, reqId, score, baseIdx, hasMine, hasRisk, hasFresh, isLinked };
  });

  scored.sort((a, b) => b.score - a.score || a.baseIdx - b.baseIdx || a.reqId.localeCompare(b.reqId));
  const rankByReq = new Map<string, number>();
  const metaByReq = new Map<string, (typeof scored)[number]>();
  scored.forEach((s, i) => {
    rankByReq.set(s.reqId, i);
    metaByReq.set(s.reqId, s);
  });

  // Compute valid slot permutation indexed by sorted requirement IDs.
  const sortedIds = [...view.req.keys()].sort();
  const n = sortedIds.length;
  const slotByReq = new Map<string, number>();
  if (mode === 'bell') {
    scored.forEach((s, i) => slotByReq.set(s.reqId, i));
  } else if (mode === 'top') {
    const minLane = -Math.floor(n / 2);
    scored.forEach((s, i) => slotByReq.set(s.reqId, slotOfLane(minLane + i)));
  } else {
    sortedIds.forEach((id, i) => slotByReq.set(id, currentSlots[i] ?? i));
  }
  const slots = sortedIds.map((id, i) => slotByReq.get(id) ?? currentSlots[i] ?? i);

  // Zoom-coupled sigma flattening: zooming out flattens the field into an unbiased global calendar.
  const focusStrength = mode === 'flat' || active.size === 0 ? 0 : clamp((zoomRatio - 0.56) / 0.34, 0, 1);

  // Compute visual attention tiers against the currently mounted vertical order (stable until explicit reorder).
  const orderedVisible = [...visible].sort((a, b) => a.center.y - b.center.y);
  let peakIdx = -1;
  let bestVisRank = Infinity;
  orderedVisible.forEach((route, idx) => {
    const r = rankByReq.get(route.row.r.id) ?? Infinity;
    if (r < bestVisRank) {
      bestVisRank = r;
      peakIdx = idx;
    }
  });
  const peakReqId = peakIdx >= 0 ? orderedVisible[peakIdx]?.row.r.id : scored[0]?.reqId;

  const rows = new Map<string, AttentionRowState>();
  orderedVisible.forEach((route, idx) => {
    const reqId = route.row.r.id;
    const meta = metaByReq.get(reqId);
    const rank = rankByReq.get(reqId) ?? idx;
    let rawWeight = 1;
    let rawTier: AttentionTier = 'near';
    if (mode === 'bell' && peakIdx >= 0) {
      const dist = Math.abs(idx - peakIdx);
      if (dist === 0) { rawTier = 'peak'; rawWeight = 1; }
      else if (dist === 1) { rawTier = 'near'; rawWeight = 0.89; }
      else {
        rawTier = 'periphery';
        rawWeight = Math.max(0.52, Math.exp(-(dist * dist) / (2 * 1.48 * 1.48)));
      }
    } else if (mode === 'top') {
      if (idx === 0) { rawTier = 'peak'; rawWeight = 1; }
      else if (idx <= 2) { rawTier = 'near'; rawWeight = idx === 1 ? 0.90 : 0.80; }
      else {
        rawTier = 'periphery';
        rawWeight = Math.max(0.52, Math.exp(-(idx * idx) / (2 * 2.15 * 2.15)));
      }
    }
    const weight = Number((1 - (1 - rawWeight) * focusStrength).toFixed(3));
    const tier: AttentionTier = focusStrength < 0.22 ? 'near' : rawTier;
    const popOut = tier === 'periphery' && !!meta?.hasRisk;
    const reason = tier === 'peak' && meta
      ? (reqId === pinnedReqId
        ? (language() === 'en' ? 'Focused' : '手动聚焦')
        : rowReason(view, meta.row, meta.hasMine, meta.hasRisk, meta.hasFresh, meta.isLinked))
      : undefined;
    rows.set(reqId, { reqId, score: meta?.score ?? 0, rank, tier, weight, popOut, reason });
  });

  return { mode, factors: [...active], peakReqId, focusStrength, rows, slots };
}

export interface RowBand {
  reqId: string;
  yCenter: number;
  height: number;
  top: number;
  bottom: number;
  tier: AttentionTier;
}

function routeLanes(route: Route): number {
  const edges = route.stops.flatMap(s => s.timing.bands.flatMap(b =>
    [{ at: b.from, delta: 1 }, { at: b.to, delta: -1 }]));
  let active = 0;
  let peak = 1;
  for (const edge of edges.sort((a, b) => a.at - b.at || a.delta - b.delta)) {
    active += edge.delta;
    if (active > peak) peak = active;
  }
  return peak;
}

/** Variable Focus+Context row geometry anchored on each route's exact world
 * `yCenter` so pointer-anchored zoom has 0px drift on every milestone and
 * background/reload stability is exact, while `peak` (`1.12×`) breathes generously
 * and `periphery` (`0.64×`) recedes cleanly into a compact silhouette. */
export function computeRowGeometry(
  visible: readonly Route[],
  attention: AttentionField,
  yProject: (worldY: number) => number,
  basePitch: number
): ReadonlyMap<string, RowBand> {
  const out = new Map<string, RowBand>();
  if (!visible.length) return out;
  const s = attention.focusStrength;
  for (const route of visible) {
    const reqId = route.row.r.id;
    const tier = attention.rows.get(reqId)?.tier ?? 'near';
    const targetScale = tier === 'peak' ? 1.12 : tier === 'near' ? 0.96 : 0.64;
    const scale = 1 + (targetScale - 1) * s;
    const lanes = routeLanes(route);
    const minH = Math.min(basePitch, 50 + lanes * 32);
    const height = Math.max(minH, Math.round(basePitch * scale));
    const yCenter = yProject(route.center.y);
    out.set(reqId, {
      reqId,
      yCenter,
      height,
      top: yCenter - height / 2,
      bottom: yCenter + height / 2,
      tier
    });
  }
  return out;
}
