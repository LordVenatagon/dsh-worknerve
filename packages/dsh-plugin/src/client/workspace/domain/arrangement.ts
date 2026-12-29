// Pure conversational canvas arrangement domain kernel (Wave 4 / RM-03).
// ZERO React, shell, styles, map, or session imports.
// Never mutates or fabricates business facts; preserves every requirement on the exact shared calendar axis.
import { daysBetween, type Row, type View } from './data.ts';
import type { PersonalWork } from './personal.ts';
import { verificationRisk } from './progress.ts';

export type ArrangementSort = 'default' | 'risk-first' | 'due-soon' | 'recent-activity' | 'owner';
export type ArrangementGroupBy = 'none' | 'risk' | 'owner' | 'system' | 'window';
export type ArrangementDensity = 'auto' | 'compact' | 'expanded';

export type CanvasArrangementFocus = Readonly<{
  label?: string;
  onlyRisk?: boolean;
  onlyMine?: boolean;
  onlyThisWeek?: boolean;
  query?: string;
  matchedIds?: readonly string[];
  dimOthers?: boolean;
}>;

export type CanvasArrangementSpec = Readonly<{
  sort: ArrangementSort;
  groupBy: ArrangementGroupBy;
  focus?: CanvasArrangementFocus;
  density: ArrangementDensity;
}>;

export type ArrangementGroupHeader = Readonly<{
  key: string;
  label: string;
  count: number;
  tone: 'risk' | 'warn' | 'accent' | 'neutral';
  firstReqId: string;
  rowIds: readonly string[];
}>;

export type AppliedCanvasArrangement = Readonly<{
  spec: CanvasArrangementSpec;
  orderedRows: readonly Row[];
  groupHeaders: readonly ArrangementGroupHeader[];
  dimmedIds: ReadonlySet<string>;
  matchedIds: ReadonlySet<string>;
  matchedCount: number;
  totalCount: number;
  /** Valid slot permutation of 0..n-1 indexed by sorted view requirement IDs, for CameraDriver.applySlots(). */
  slots: readonly number[];
  /** True when the dataset is sparse (<= 3 rows) with auto density, giving rows extra breathing room. */
  sparseAdapted: boolean;
}>;

export type ParsedArrangementIntent = Readonly<{
  spec: CanvasArrangementSpec;
  isReset: boolean;
  reason: string;
}>;

export const DEFAULT_ARRANGEMENT: CanvasArrangementSpec = Object.freeze({
  sort: 'default',
  groupBy: 'none',
  density: 'auto'
});

function hasActiveFocus(focus?: CanvasArrangementFocus): boolean {
  if (!focus) return false;
  return Boolean(
    focus.onlyRisk ||
    focus.onlyMine ||
    focus.onlyThisWeek ||
    (typeof focus.query === 'string' && focus.query.trim().length > 0) ||
    (Array.isArray(focus.matchedIds) && focus.matchedIds.length > 0)
  );
}

export function isDefaultArrangement(spec?: CanvasArrangementSpec | null): boolean {
  if (!spec) return true;
  return spec.sort === 'default'
    && spec.groupBy === 'none'
    && spec.density === 'auto'
    && !hasActiveFocus(spec.focus);
}

export function describeArrangement(spec: CanvasArrangementSpec, locale: string = 'zh'): string {
  const en = locale === 'en';
  if (isDefaultArrangement(spec)) {
    return en ? 'Default map skeleton' : '默认骨架';
  }
  const parts: string[] = [];
  const f = spec.focus;
  if (f?.onlyRisk) parts.push(en ? 'Risks & blockers only' : '只看风险与阻塞');
  if (f?.onlyMine) parts.push(en ? 'Mine only' : '只看我的');
  if (f?.onlyThisWeek) parts.push(en ? 'This week' : '只看本周');
  if (f?.query?.trim()) {
    parts.push(f.label?.trim() || (en ? `Focus "${f.query.trim()}"` : `聚焦「${f.query.trim()}」`));
  }

  if (spec.groupBy === 'risk') parts.push(en ? 'Grouped by risk' : '按风险分组');
  else if (spec.groupBy === 'owner') parts.push(en ? 'Grouped by owner' : '按负责人分组');
  else if (spec.groupBy === 'system') parts.push(en ? 'Grouped by system' : '按系统分组');
  else if (spec.groupBy === 'window') parts.push(en ? 'Grouped by window' : '按交付窗口分组');

  const redundantSort =
    (spec.groupBy === 'risk' && spec.sort === 'risk-first') ||
    (spec.groupBy === 'owner' && spec.sort === 'owner') ||
    (spec.groupBy === 'window' && spec.sort === 'due-soon') ||
    (f?.onlyRisk && spec.sort === 'risk-first' && spec.groupBy === 'none') ||
    (f?.onlyThisWeek && spec.sort === 'due-soon' && spec.groupBy === 'none');

  if (!redundantSort) {
    if (spec.sort === 'risk-first') parts.push(en ? 'Risks first' : '按风险置顶');
    else if (spec.sort === 'due-soon') parts.push(en ? 'Due soon first' : '按交付时间排');
    else if (spec.sort === 'recent-activity') parts.push(en ? 'Recent activity' : '按近期动态排');
    else if (spec.sort === 'owner') parts.push(en ? 'Sorted by owner' : '按负责人排');
  }

  if (spec.density === 'compact') parts.push(en ? 'Compact' : '紧凑模式');
  else if (spec.density === 'expanded') parts.push(en ? 'Expanded' : '宽松展开');

  return parts.length > 0 ? parts.join(' · ') : (en ? 'Custom layout' : '动态排布');
}

function rowSearchHaystack(row: Row, view: View): string {
  const parts: string[] = [row.r.id, row.r.title];
  if (row.system) parts.push(row.system.id, row.system.name);
  for (const pid of row.peopleIds) parts.push(pid, view.name(pid));
  for (const phase of row.r.phases) parts.push(phase.id, phase.title);
  for (const task of row.all) parts.push(task.id, task.title);
  return parts.join(' ').toLowerCase();
}

function matchKeywordRows(view: View, keyword: string): string[] {
  const tokens = keyword.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  const out: string[] = [];
  for (const row of view.rows) {
    const hay = rowSearchHaystack(row, view);
    if (tokens.every(tok => hay.includes(tok))) out.push(row.r.id);
  }
  return out;
}

function cleanFocusKeyword(raw: string): string {
  return raw
    .replace(/^[「『"'`（(【[\s]+/, '')
    .replace(/[」』"'`）)】\]\s，。,.;；!！?？]+$/, '')
    .replace(/(?:相关的?|有关|的需求|需求|的任务|任务|模块|系统|条线|线|items?|related|reqs?|requirements?|tasks?)$/i, '')
    .trim();
}

const RESET_RE = /(?:恢复默认|重置排布|重置布局|恢复默认骨架|恢复骨架|默认骨架|默认排布|默认视图|看全图|取消分组|清除排布|reset\s+(?:layout|arrangement|view|map)|default\s+(?:layout|arrangement|view|skeleton)|restore\s+default|show\s+all)/i;
const RISK_GROUP_RE = /(?:按风险(?:等级|状态)?分组|风险分组|group\s+by\s+risk)/i;
const RISK_SORT_RE = /(?:按风险|风险置顶|高风险优先|风险优先|风险排前|风险排序|阻塞优先|风险从高到低|sort\s+by\s+risk|risk[\s-]*first|risks?\s+(?:on\s+top|first))/i;
const OWNER_GROUP_RE = /(?:按(?:负责人|人员|人|归属人|owner|assignee|person)(?:来|进行)?分组|group\s+by\s+(?:owner|assignee|person|people))/i;
const OWNER_SORT_RE = /(?:按(?:负责人|人员|人|归属人)(?:排|排序)|sort\s+by\s+(?:owner|assignee|person))/i;
const SYSTEM_GROUP_RE = /(?:按(?:系统|模块|服务|应用|域)(?:来|进行)?分组|group\s+by\s+(?:system|module|service))/i;
const WINDOW_GROUP_RE = /(?:按(?:交付|上线|发布|时间)?窗口(?:来|进行)?分组|按周期分组|group\s+by\s+(?:window|week|delivery))/i;
const DUE_SORT_RE = /(?:按(?:时间|上线|截止|交付|到期|排期)(?:顺序|先后)?排|即将上线|截止优先|交付临近|sort\s+by\s+(?:due|date|deadline|delivery)|due[\s-]*soon)/i;
const RECENT_SORT_RE = /(?:按(?:近期|最近)(?:动态|更新|异动|活跃)|recent(?:ly)?\s+(?:activity|updated|changes?))/i;
const ONLY_RISK_RE = /(?:(?:只看|仅看|过滤出?|筛选出?)(?:阻塞|风险|异常|超期|高风险|受阻)|only\s+(?:risks?|blocked|blockers?|overdue|anomalies)|(?:risks?|blockers?)\s+only)/i;
const ONLY_MINE_RE = /(?:(?:只看|仅看)(?:我的|我负责|与我相关|和我有关)|only\s+mine|my\s+(?:items?|work|tasks?)\s+only)/i;
const ONLY_WEEK_RE = /(?:(?:只看|仅看)?本周(?:上线|交付|到期|排期)?|这周(?:上线|交付|到期)|(?:only\s+)?(?:due\s+)?this\s+week)/i;
const COMPACT_RE = /(?:紧凑|收紧|精简行高|密排|compact(?:\s+(?:mode|density|layout|view))?)/i;
const EXPANDED_RE = /(?:宽松|舒展|放大行距|宽松展开|展开排布|展开视图|expanded(?:\s+(?:mode|density|layout|view))?|spacious)/i;
const QUESTION_RE = /(?:[?？]|为什么|为何|怎么|如何|分析|总结|汇报|原因|建议|哪些|多少|进展如何|介绍一下|解释|explain|why\b|how\b|what\b|which\b|summarize|summary|analyze|report)/i;

const KEYWORD_FOCUS_RES = [
  /(?:聚焦于?|专注(?:于)?)\s*([^\s，。,.;；!！?？]{1,28})/,
  /(?:只看|仅看)\s*([^\s，。,.;；!！?？]{1,28}?)(?:相关|有关|模块|系统|需求|任务|$)/,
  /(?:focus(?:\s+on)?|only\s+show|filter\s+(?:by|to))\s+([a-z0-9\u4e00-\u9fff_-]{2,28})/i
];

const RESERVED_FOCUS_TOKENS = /^(?:阻塞|风险|异常|超期|高风险|受阻|我的|我负责|本周|这周|全部|所有|默认|risks?|blocked|blockers?|mine|this|week|all|default)$/i;

/** Deterministic, instant (<10ms) Chinese & English natural-language parser for canvas layout intents. */
export function parseArrangementIntent(
  prompt: string,
  view: View,
  _mine?: PersonalWork
): ParsedArrangementIntent | null {
  const text = typeof prompt === 'string' ? prompt.trim() : '';
  if (!text) return null;

  if (RESET_RE.test(text)) {
    return Object.freeze({ spec: DEFAULT_ARRANGEMENT, isReset: true, reason: 'reset' });
  }

  let sort: ArrangementSort = 'default';
  let groupBy: ArrangementGroupBy = 'none';
  let density: ArrangementDensity = 'auto';
  let onlyRisk = false;
  let onlyMine = false;
  let onlyThisWeek = false;
  let dimOthers: boolean | undefined;
  let query: string | undefined;
  let matchedIds: readonly string[] | undefined;
  let label: string | undefined;
  const reasons: string[] = [];

  if (RISK_GROUP_RE.test(text)) {
    groupBy = 'risk';
    sort = 'risk-first';
    reasons.push('group:risk');
  } else if (OWNER_GROUP_RE.test(text)) {
    groupBy = 'owner';
    sort = 'owner';
    reasons.push('group:owner');
  } else if (SYSTEM_GROUP_RE.test(text)) {
    groupBy = 'system';
    reasons.push('group:system');
  } else if (WINDOW_GROUP_RE.test(text)) {
    groupBy = 'window';
    sort = 'due-soon';
    reasons.push('group:window');
  }

  if (sort === 'default') {
    if (RISK_SORT_RE.test(text)) {
      sort = 'risk-first';
      reasons.push('sort:risk-first');
    } else if (OWNER_SORT_RE.test(text)) {
      sort = 'owner';
      reasons.push('sort:owner');
    } else if (DUE_SORT_RE.test(text)) {
      sort = 'due-soon';
      reasons.push('sort:due-soon');
    } else if (RECENT_SORT_RE.test(text)) {
      sort = 'recent-activity';
      reasons.push('sort:recent-activity');
    }
  }

  if (ONLY_RISK_RE.test(text)) {
    onlyRisk = true;
    dimOthers = false;
    if (sort === 'default') sort = 'risk-first';
    reasons.push('focus:onlyRisk');
  }
  if (ONLY_MINE_RE.test(text)) {
    onlyMine = true;
    if (dimOthers === undefined) dimOthers = true;
    reasons.push('focus:onlyMine');
  }
  if (ONLY_WEEK_RE.test(text)) {
    onlyThisWeek = true;
    if (dimOthers === undefined) dimOthers = true;
    if (sort === 'default') sort = 'due-soon';
    reasons.push('focus:onlyThisWeek');
  }

  if (COMPACT_RE.test(text)) {
    density = 'compact';
    reasons.push('density:compact');
  } else if (EXPANDED_RE.test(text)) {
    density = 'expanded';
    reasons.push('density:expanded');
  }

  // Entity / keyword focus (e.g. "聚焦支付" / "只看结算相关" / "focus payment")
  if (!onlyRisk && !onlyMine && !onlyThisWeek) {
    for (const re of KEYWORD_FOCUS_RES) {
      const m = text.match(re);
      if (!m?.[1]) continue;
      const kw = cleanFocusKeyword(m[1]);
      if (!kw || kw.length < 1 || RESERVED_FOCUS_TOKENS.test(kw)) continue;
      query = kw;
      matchedIds = Object.freeze(matchKeywordRows(view, kw));
      dimOthers = true;
      label = /[a-z]/i.test(text) && !/[\u4e00-\u9fff]/.test(text) ? `Focus "${kw}"` : `聚焦「${kw}」`;
      reasons.push(`focus:query:${kw}`);
      break;
    }
  }

  if (reasons.length === 0) return null;

  const focus: CanvasArrangementFocus | undefined =
    onlyRisk || onlyMine || onlyThisWeek || query
      ? Object.freeze({
          ...(label ? { label } : {}),
          ...(onlyRisk ? { onlyRisk: true } : {}),
          ...(onlyMine ? { onlyMine: true } : {}),
          ...(onlyThisWeek ? { onlyThisWeek: true } : {}),
          ...(query ? { query } : {}),
          ...(matchedIds ? { matchedIds } : {}),
          ...(dimOthers !== undefined ? { dimOthers } : {})
        })
      : undefined;

  const spec: CanvasArrangementSpec = Object.freeze({
    sort,
    groupBy,
    density,
    ...(focus ? { focus } : {})
  });

  return Object.freeze({
    spec,
    isReset: false,
    reason: reasons.join(',')
  });
}

/** True when the prompt is strictly a layout/arrangement command (no analytical question attached). */
export function isPureArrangementCommand(prompt: string): boolean {
  const text = prompt.trim();
  if (!text || text.length > 48) return false;
  return !QUESTION_RE.test(text);
}

function rowRiskScore(row: Row, view: View): number {
  const verRisk = verificationRisk(view, row.r.id, row.current) ? 1 : 0;
  return (row.late ? 100 : 0)
    + (verRisk ? 80 : 0)
    + (row.blocked.length * 40)
    + (row.scheduleConflict ? 30 : 0)
    + (row.r.changes.length * 10)
    + (row.r.lifecycle === 'active' ? 5 : 0);
}

function isRowAtRisk(row: Row, view: View): boolean {
  return Boolean(row.late || row.blocked.length > 0 || row.scheduleConflict || verificationRisk(view, row.r.id, row.current));
}

function primaryOwnerInfo(row: Row, view: View, en: boolean): { key: string; label: string } {
  const currentOwners = row.current?.tasks.flatMap(t => t.ownerIds) ?? [];
  const allOwners = row.all.flatMap(t => t.ownerIds);
  const pid = currentOwners[0] ?? allOwners[0] ?? row.peopleIds[0];
  if (!pid) return { key: '__unassigned__', label: en ? 'Unassigned' : '负责人未知' };
  return { key: pid, label: view.name(pid) };
}

function recentActivityMs(row: Row): number {
  let maxMs = 0;
  const consider = (isoStr?: string) => {
    if (!isoStr) return;
    const t = Date.parse(isoStr);
    if (Number.isFinite(t) && t > maxMs) maxMs = t;
  };
  for (const c of row.r.changes) consider(c.occurredAt);
  for (const e of row.signals) consider(e.at);
  for (const e of row.evs) consider(e.observedAt);
  for (const a of row.acts) consider(a.at);
  return maxMs;
}

function windowBucket(row: Row, today: string, en: boolean): { order: number; key: string; label: string; tone: ArrangementGroupHeader['tone'] } {
  if (row.r.lifecycle === 'completed') {
    return { order: 5, key: 'completed', label: en ? 'Completed' : '已完成', tone: 'neutral' };
  }
  const delta = daysBetween(today, row.r.currentPlan);
  if (row.late || delta < 0) {
    return { order: 0, key: 'overdue', label: en ? 'Overdue' : '已超期', tone: 'risk' };
  }
  if (delta <= 7) {
    return { order: 1, key: 'this-week', label: en ? 'This week' : '本周交付', tone: 'warn' };
  }
  if (delta <= 14) {
    return { order: 2, key: 'next-week', label: en ? 'Next week' : '下周交付', tone: 'accent' };
  }
  if (delta <= 30) {
    return { order: 3, key: 'this-month', label: en ? 'Within 30 days' : '30 天内', tone: 'neutral' };
  }
  return { order: 4, key: 'later', label: en ? 'Later schedule' : '后续排期', tone: 'neutral' };
}

function riskBucket(row: Row, view: View, en: boolean): { order: number; key: string; label: string; tone: ArrangementGroupHeader['tone'] } {
  if (row.r.lifecycle === 'completed') {
    return { order: 3, key: 'completed', label: en ? 'Completed' : '已完成', tone: 'neutral' };
  }
  if (isRowAtRisk(row, view)) {
    return { order: 0, key: 'high-risk', label: en ? 'High risk & blocked' : '高风险 / 阻塞', tone: 'risk' };
  }
  if (row.r.changes.length > 0) {
    return { order: 1, key: 'watch', label: en ? 'Rescheduled / Watch' : '改期关注', tone: 'warn' };
  }
  return { order: 2, key: 'steady', label: en ? 'On track' : '正常推进', tone: 'accent' };
}

function laneForSlot(slot: number): number {
  return slot % 2 ? -(slot + 1) / 2 : slot / 2;
}

/** Build a valid slot permutation (0..n-1 indexed by sorted req IDs) so visual top-to-bottom lanes follow `visualOrder`. */
function buildSlotsForOrder(view: View, visualOrder: readonly Row[]): number[] {
  const sortedIds = [...view.req.keys()].sort();
  const n = sortedIds.length;
  if (n === 0) return [];

  // Map visual positions 0..n-1 (top -> bottom) onto valid slot numbers sorted by ascending lane.
  const slotsTopToBottom = Array.from({ length: n }, (_, s) => ({ s, lane: laneForSlot(s) }))
    .sort((a, b) => a.lane - b.lane)
    .map(item => item.s);

  const seen = new Set<string>();
  const fullOrder: string[] = [];
  for (const row of visualOrder) {
    if (view.req.has(row.r.id) && !seen.has(row.r.id)) {
      seen.add(row.r.id);
      fullOrder.push(row.r.id);
    }
  }
  for (const id of sortedIds) {
    if (!seen.has(id)) {
      seen.add(id);
      fullOrder.push(id);
    }
  }

  const slotById = new Map<string, number>();
  fullOrder.forEach((id, idx) => slotById.set(id, slotsTopToBottom[idx]));
  return sortedIds.map((id, idx) => slotById.get(id) ?? idx);
}

/**
 * Pure, deterministic canvas arrangement engine.
 * NEVER mutates or fabricates business facts and keeps every row on the exact shared calendar time axis.
 */
export function applyCanvasArrangement(
  rows: readonly Row[],
  view: View,
  spec: CanvasArrangementSpec,
  today: string,
  mine?: PersonalWork,
  locale?: string
): AppliedCanvasArrangement {
  const en = (locale ?? view.language) === 'en';
  const baseIndex = new Map<string, number>();
  rows.forEach((row, idx) => baseIndex.set(row.r.id, idx));

  const mineReqIds = new Set<string>();
  if (mine) {
    for (const item of mine.current) mineReqIds.add(item.reqId);
    for (const item of mine.later) mineReqIds.add(item.reqId);
  }
  if (view.viewer) {
    for (const row of rows) {
      if (row.peopleIds.includes(view.viewer.personId)) mineReqIds.add(row.r.id);
    }
  }

  const focus = spec.focus;
  const focusActive = hasActiveFocus(focus);
  const queryMatchedSet: ReadonlySet<string> | undefined =
    focus?.matchedIds && focus.matchedIds.length > 0
      ? new Set(focus.matchedIds)
      : focus?.query?.trim()
        ? new Set(matchKeywordRows(view, focus.query))
        : undefined;

  const matchesFocus = (row: Row): boolean => {
    if (!focusActive || !focus) return true;
    if (focus.onlyRisk && !isRowAtRisk(row, view)) return false;
    if (focus.onlyMine && !mineReqIds.has(row.r.id)) return false;
    if (focus.onlyThisWeek) {
      if (row.r.lifecycle === 'completed') return false;
      const d = daysBetween(today, row.r.currentPlan);
      if (d < -1 || d > 7) return false;
    }
    if (queryMatchedSet !== undefined && !queryMatchedSet.has(row.r.id)) return false;
    return true;
  };

  const matchedIds = new Set<string>();
  const dimmedIds = new Set<string>();
  for (const row of rows) {
    if (matchesFocus(row)) matchedIds.add(row.r.id);
    else if (focusActive) dimmedIds.add(row.r.id);
  }

  const compareRows = (a: Row, b: Row): number => {
    // When focusing with dimOthers=true, promote matched rows above dimmed rows cleanly.
    if (focusActive && focus?.dimOthers !== false) {
      const am = matchedIds.has(a.r.id) ? 0 : 1;
      const bm = matchedIds.has(b.r.id) ? 0 : 1;
      if (am !== bm) return am - bm;
    }
    if (spec.sort === 'risk-first') {
      const diff = rowRiskScore(b, view) - rowRiskScore(a, view);
      if (diff !== 0) return diff;
      const d = daysBetween(today, a.r.currentPlan) - daysBetween(today, b.r.currentPlan);
      if (d !== 0) return d;
    } else if (spec.sort === 'due-soon') {
      const aDone = a.r.lifecycle === 'completed' ? 1 : 0;
      const bDone = b.r.lifecycle === 'completed' ? 1 : 0;
      if (aDone !== bDone) return aDone - bDone;
      const d = daysBetween(today, a.r.currentPlan) - daysBetween(today, b.r.currentPlan);
      if (d !== 0) return d;
    } else if (spec.sort === 'recent-activity') {
      const diff = recentActivityMs(b) - recentActivityMs(a);
      if (diff !== 0) return diff;
    } else if (spec.sort === 'owner') {
      const ao = primaryOwnerInfo(a, view, en);
      const bo = primaryOwnerInfo(b, view, en);
      if (ao.key === '__unassigned__' && bo.key !== '__unassigned__') return 1;
      if (bo.key === '__unassigned__' && ao.key !== '__unassigned__') return -1;
      const cmp = ao.label.localeCompare(bo.label);
      if (cmp !== 0) return cmp;
    }
    return (baseIndex.get(a.r.id) ?? 0) - (baseIndex.get(b.r.id) ?? 0);
  };

  // When dimOthers === false (e.g. "只看阻塞/风险"), orderedRows holds the focused subset,
  // while slots still forms a complete permutation of view.rows placing matched rows at the top.
  const activePool = focusActive && focus?.dimOthers === false
    ? rows.filter(r => matchedIds.has(r.r.id))
    : [...rows];
  const remainderPool = focusActive && focus?.dimOthers === false
    ? rows.filter(r => !matchedIds.has(r.r.id))
    : [];

  let orderedRows: Row[];
  const groupHeaders: ArrangementGroupHeader[] = [];

  if (spec.groupBy === 'none') {
    orderedRows = [...activePool].sort(compareRows);
  } else {
    type Bucket = {
      order: number;
      key: string;
      label: string;
      tone: ArrangementGroupHeader['tone'];
      rows: Row[];
    };
    const buckets = new Map<string, Bucket>();
    for (const row of activePool) {
      let info: { order: number; key: string; label: string; tone: ArrangementGroupHeader['tone'] };
      if (spec.groupBy === 'risk') {
        info = riskBucket(row, view, en);
      } else if (spec.groupBy === 'owner') {
        const owner = primaryOwnerInfo(row, view, en);
        info = {
          order: owner.key === '__unassigned__' ? 1 : 0,
          key: `owner:${owner.key}`,
          label: owner.label,
          tone: owner.key === '__unassigned__' ? 'neutral' : 'accent'
        };
      } else if (spec.groupBy === 'system') {
        const sys = row.system;
        info = {
          order: sys ? 0 : 1,
          key: `system:${sys?.id ?? '__unknown__'}`,
          label: sys?.name ?? (en ? 'System unknown' : '系统未知'),
          tone: sys ? 'accent' : 'neutral'
        };
      } else {
        info = windowBucket(row, today, en);
      }
      const existing = buckets.get(info.key);
      if (existing) existing.rows.push(row);
      else buckets.set(info.key, { ...info, rows: [row] });
    }

    const sortedBuckets = [...buckets.values()].sort((a, b) =>
      a.order - b.order || a.label.localeCompare(b.label)
    );
    orderedRows = [];
    for (const bucket of sortedBuckets) {
      bucket.rows.sort(compareRows);
      if (bucket.rows.length === 0) continue;
      orderedRows.push(...bucket.rows);
      groupHeaders.push(Object.freeze({
        key: bucket.key,
        label: bucket.label,
        count: bucket.rows.length,
        tone: bucket.tone,
        firstReqId: bucket.rows[0].r.id,
        rowIds: Object.freeze(bucket.rows.map(r => r.r.id))
      }));
    }
  }

  const visualRowsForSlots = remainderPool.length > 0
    ? [...orderedRows, ...remainderPool.sort(compareRows)]
    : orderedRows;

  return Object.freeze({
    spec,
    orderedRows: Object.freeze(orderedRows),
    groupHeaders: Object.freeze(groupHeaders),
    dimmedIds,
    matchedIds,
    matchedCount: matchedIds.size,
    totalCount: rows.length,
    slots: Object.freeze(buildSlotsForOrder(view, visualRowsForSlots)),
    sparseAdapted: orderedRows.length > 0 && orderedRows.length <= 3 && spec.density === 'auto'
  });
}
