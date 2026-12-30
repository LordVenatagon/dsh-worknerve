import type {
  CalendarDayFacet, CivilDate, ProjectedEntity, ProjectedPainAlert,
  ProjectedWorkspaceSnapshot, ViewSpecV2, ViewZoomPreset
} from '@worknerve/contracts/kernel';

/**
 * Layer 4 Track A: Pure-TS Canvas 2D Spatial Timeline Engine (ADR-0008 v2).
 * Gaussian Bell-Curve Attention Field + Multi-Phase Continuous Track (`worknerve-calendar.png`),
 * O(R) variable-height prefix sums, O(log R) culling & hit-testing, O(1) zoom, CJK LRU.
 */

export const MS_PER_DAY = 86_400_000, TIMELINE_HEADER_HEIGHT = 56, GROUP_ROW_HEIGHT = 32;
export const ENTITY_ROW_HEIGHT = 92, MIN_PX_PER_DAY = 3, MAX_PX_PER_DAY = 220;
const HEADER_CORNER_W = 136, BAR_H = 28, STAGE_GAP = 2, MAX_MEASURE_CACHE = 2000;
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;
const FONT_FAM = "'Segoe UI','Microsoft YaHei UI','PingFang SC',-apple-system,sans-serif";
const STATUS_LABELS: Readonly<Record<string, string>> = {
  developing: '开发中', testing: '测试中', 'in-progress': '进行中', in_progress: '进行中', verifying: '验收中',
  reviewing: '评审中', implementing: '实施中', active: '进行中', released: '已完成', done: '已完成', closed: '已完成',
  completed: '已完成', verified: '已完成', success: '已完成', merged: '已合入', 'code-merged': '已合入',
  failed: '构建失败', failure: '构建失败', blocked: '已阻塞', running: '运行中', ready: '待验收',
  upcoming: '下一步', next: '下一步', queued: '排队中', planned: '待开始', backlog: '待开始', open: '待开始', todo: '待开始', unknown: '未知'
};
export type TimelineRowKind = 'group' | 'entity';
export type TimelineAttentionTier = 'peak' | 'near' | 'periphery';
export type TimelineLayoutRow = Readonly<{
  rowIndex: number; id: string; kind: TimelineRowKind; label: string; height: number; topY: number;
  groupId?: string; entity?: ProjectedEntity; collapsed?: boolean; count?: number; isUnscheduledGroup?: boolean;
  attentionTier?: TimelineAttentionTier; attentionWeight?: number; attentionReason?: string; popOut?: boolean;
}>;
export type TimelineLayoutModel = Readonly<{ rows: readonly TimelineLayoutRow[]; prefixY: Float64Array; totalHeight: number; totalEntities: number; visibleEntities: number; hiddenByFilterCount: number }>;
export type TimelineCamera = Readonly<{ centerDateMs: number; pxPerDay: number; scrollY: number; viewportWidth: number; viewportHeight: number; bottomSafePadding: number }>;
export type TimelineCanvasRenderer = Readonly<{
  render: (layout: TimelineLayoutModel, snapshot: ProjectedWorkspaceSnapshot, viewSpec: ViewSpecV2, camera: TimelineCamera, themeMode: 'dark' | 'light', selectedId: string | null, hoveredId: string | null) => void;
  destroy: () => void;
}>;
type BarState = 'past' | 'active' | 'next' | 'future';
type BarStyle = Readonly<{ fill: string; stroke: string; ink: string; topHighlight?: string }>;
type StageSeg = Readonly<{ x1: number; w: number; label: string; kind: 'past' | 'next' }>;
type MultiStageGeom = Readonly<{ prev: StageSeg | null; mainX1: number; mainW: number; next: StageSeg | null; totalX1: number; totalX2: number }>;
const PAST_SET = new Set(['released', 'done', 'closed', 'completed', 'finished', 'verified', 'archived', '已完成', '已发布', '已关闭']);
const ACTIVE_SET = new Set(['developing', 'testing', 'in-progress', 'in_progress', 'active', 'verifying', 'implementing', 'reviewing', '进行中', '开发中', '测试中']);
const NEXT_SET = new Set(['upcoming', 'next', 'ready', 'queued', '待验证', '下一步']);
const PREV_DONE_SET = new Set(['testing', 'verifying', 'reviewing', 'ready', 'released', 'done', 'closed', 'completed', 'verified', '测试中', '验收中', '已完成', '已发布']);
const PREV_ACTIVE_SET = new Set(['developing', 'in-progress', 'in_progress', 'implementing', 'active', '开发中', '进行中']);

export function parseCivilDateMs(date: CivilDate | null | undefined): number | null {
  if (!date) return null;
  const [ys, ms, ds] = date.split('-'), y = Number(ys), m = Number(ms), d = Number(ds);
  return Number.isFinite(y) && Number.isFinite(m) && Number.isFinite(d) ? Date.UTC(y, m - 1, d) : null;
}
const scratchDate = new Date(0);
const formatScratchCivil = (): CivilDate => `${scratchDate.getUTCFullYear()}-${String(scratchDate.getUTCMonth() + 1).padStart(2, '0')}-${String(scratchDate.getUTCDate()).padStart(2, '0')}` as CivilDate;
const formatCivilUtc = (ms: number): CivilDate => { scratchDate.setTime(ms); return formatScratchCivil(); };
export const resolveTimelineLod = (pxPerDay: number): ViewZoomPreset =>
  pxPerDay >= 32 ? 'day' : pxPerDay >= 11 ? 'week' : pxPerDay >= 4.5 ? 'month' : 'quarter';

function matchesSearch(e: ProjectedEntity, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  return !q || e.id.toLowerCase().includes(q) || e.title.toLowerCase().includes(q) || e.spaceId.toLowerCase().includes(q) ||
    e.displayStatus.toLowerCase().includes(q) || e.portalStatus.toLowerCase().includes(q) || e.linkedIds.some((id) => id.toLowerCase().includes(q));
}
function resolveGroupMeta(
  entity: ProjectedEntity, viewSpec: ViewSpecV2, spaceNames: ReadonlyMap<string, string>,
  peopleNames: ReadonlyMap<string, string>, activePains: ReadonlyMap<string, ProjectedPainAlert>
): { groupId: string; label: string; order: number } {
  if (viewSpec.groupBy === 'risk') {
    if (entity.painIds.some((id) => activePains.has(id)) || entity.epistemicState === 'drifted') return { groupId: 'group:risk:drifted', label: '漂移与阻塞风险', order: 0 };
    if (entity.staleSource || entity.epistemicState === 'blind') return { groupId: 'group:risk:stale', label: '源失效 / 盲区', order: 1 };
    return entity.epistemicState === 'unknown' ? { groupId: 'group:risk:unknown', label: '状态待确认', order: 2 } : { groupId: 'group:risk:clean', label: '正常推进', order: 3 };
  }
  if (viewSpec.groupBy === 'owner') {
    const primary = entity.participants.find((p) => p.role === 'owner' || p.role === 'assignee') ?? entity.participants[0];
    return primary ? { groupId: `group:owner:${primary.personId}`, label: peopleNames.get(primary.personId) ?? primary.personId, order: 0 }
      : { groupId: 'group:owner:unassigned', label: '未指派', order: 1 };
  }
  if (viewSpec.groupBy === 'release-train') {
    if (entity.workMode === 'release-train') return { groupId: `group:train:${entity.id}`, label: `发版列车 · ${entity.title}`, order: 0 };
    const bucket = entity.currentPlanDate ? entity.currentPlanDate.slice(0, 7) : '常规交付';
    return { groupId: `group:train:${bucket}`, label: `发版批次 · ${bucket}`, order: 1 };
  }
  return { groupId: `group:space:${entity.spaceId}`, label: spaceNames.get(entity.spaceId) ?? entity.spaceId, order: 0 };
}
function scoreAttention(
  entity: ProjectedEntity, evalTimeMs: number, focusId: string | null | undefined, mutedPains: ReadonlySet<string>
): { score: number; hasPain: boolean; reason: string } {
  const pinned = entity.pinned || entity.id === focusId, hasPain = entity.painIds.some((id) => !mutedPains.has(id));
  const st = (entity.displayStatus || entity.portalStatus || '').trim().toLowerCase();
  const planMs = parseCivilDateMs(entity.currentPlanDate ?? entity.originalPlanDate);
  const dueSoon = planMs !== null && !PAST_SET.has(st) && planMs <= evalTimeMs + 7 * MS_PER_DAY;
  const hasRev = entity.scheduleRevisions.length > 0;
  const score = (pinned ? 120 : 0) + (hasPain ? 34 : 0) + (entity.advancedByCodeOrCi ? 18 : 0) + (dueSoon ? 20 : 0) + (hasRev ? 12 : 0);
  const reason = pinned ? '手动聚焦' : hasPain ? '风险阻断' : dueSoon ? '交付临近' : entity.advancedByCodeOrCi ? '进展已更新' : hasRev ? '近期改期' : '当前焦点';
  return { score, hasPain, reason };
}
export function buildTimelineLayout(
  snapshot: ProjectedWorkspaceSnapshot, viewSpec: ViewSpecV2, collapsedGroups: Readonly<Record<string, boolean>>
): TimelineLayoutModel {
  const modeSet = viewSpec.filterWorkModes?.length ? new Set(viewSpec.filterWorkModes) : null;
  const epistemicSet = viewSpec.filterEpistemic?.length ? new Set(viewSpec.filterEpistemic) : null;
  const query = viewSpec.searchQuery ?? '', zoomPreset = viewSpec.zoomPreset ?? 'day';
  const focusStrength = zoomPreset === 'month' || zoomPreset === 'quarter' ? 0 : 1;
  const spaceNames = new Map(snapshot.spaces.map((s) => [s.spaceId, s.name]));
  const peopleNames = new Map(snapshot.people.map((p) => [p.personId, p.displayName]));
  const activePains = new Map(snapshot.pains.filter((p) => !p.presentationMuted).map((p) => [p.painId, p]));
  const mutedPains = new Set(snapshot.pains.filter((p) => p.presentationMuted).map((p) => p.painId));
  const buckets = new Map<string, { id: string; label: string; order: number; entities: ProjectedEntity[] }>();
  const tbd: ProjectedEntity[] = [];
  let matched = 0;

  for (const entity of snapshot.entities) {
    if ((modeSet && !modeSet.has(entity.workMode)) || (epistemicSet && !epistemicSet.has(entity.epistemicState)) || (query && !matchesSearch(entity, query))) continue;
    matched++;
    if (entity.scheduleState === 'tbd') { tbd.push(entity); continue; }
    const meta = resolveGroupMeta(entity, viewSpec, spaceNames, peopleNames, activePains);
    let b = buckets.get(meta.groupId);
    if (!b) { b = { id: meta.groupId, label: meta.label, order: meta.order, entities: [] }; buckets.set(meta.groupId, b); }
    b.entities.push(entity);
  }
  const ordered = [...buckets.values()].sort((a, b) => (a.order !== b.order ? a.order - b.order : a.label.localeCompare(b.label)));
  if (tbd.length > 0) ordered.push({ id: 'group:tbd', label: `未排期 (${tbd.length})`, order: 99, entities: tbd });
  let globalPeakId: string | null = null, bestGlobalScore = -1;
  for (const b of ordered) {
    if (b.id === 'group:tbd') continue;
    for (const e of b.entities) {
      const s = scoreAttention(e, snapshot.evalTimeMs, viewSpec.focusEntityId, mutedPains).score;
      if (s > bestGlobalScore) { bestGlobalScore = s; globalPeakId = e.id; }
    }
  }

  const rows: TimelineLayoutRow[] = [];
  let cursorY = 0;
  for (const bucket of ordered) {
    const collapsed = Boolean(collapsedGroups[bucket.id]), isTbd = bucket.id === 'group:tbd';
    rows.push(Object.freeze({ rowIndex: rows.length, id: bucket.id, kind: 'group', label: bucket.label, height: GROUP_ROW_HEIGHT, topY: cursorY, groupId: bucket.id, collapsed, count: bucket.entities.length, isUnscheduledGroup: isTbd }));
    cursorY += GROUP_ROW_HEIGHT;
    if (collapsed) continue;
    if (focusStrength === 0 || isTbd) {
      for (const entity of bucket.entities) {
        rows.push(Object.freeze({ rowIndex: rows.length, id: entity.id, kind: 'entity', label: entity.title, height: 84, topY: cursorY, groupId: bucket.id, entity, attentionTier: 'near' as const, attentionWeight: 1, popOut: isTbd && entity.painIds.some((id) => !mutedPains.has(id)) }));
        cursorY += 84;
      }
      continue;
    }
    const ranked = bucket.entities.map((entity, idx) => ({ entity, idx, ...scoreAttention(entity, snapshot.evalTimeMs, viewSpec.focusEntityId, mutedPains) })).sort((a, b) => b.score - a.score || a.idx - b.idx);
    const n = ranked.length, center = n <= 2 ? 0 : Math.min(2, Math.floor((n - 1) / 2)), placed = new Array<(typeof ranked)[number]>(n);
    if (n > 0) {
      placed[center] = ranked[0];
      for (let step = 1, cur = 1; cur < n; step++) {
        if (center - step >= 0) placed[center - step] = ranked[cur++];
        if (cur < n && center + step < n) placed[center + step] = ranked[cur++];
      }
    }
    for (let slot = 0; slot < n; slot++) {
      const item = placed[slot], dist = Math.abs(slot - center);
      const isPeak = dist === 0 && (n >= 2 || item.entity.id === globalPeakId);
      const height = isPeak ? 110 : dist <= 1 ? 88 : 68;
      const attentionTier: TimelineAttentionTier = isPeak ? 'peak' : dist <= 1 ? 'near' : 'periphery';
      const attentionWeight = isPeak ? 1 : dist <= 1 ? 0.89 : Number(Math.max(0.56, Math.exp(-(dist * dist) / (2 * 1.48 * 1.48))).toFixed(3));
      rows.push(Object.freeze({ rowIndex: rows.length, id: item.entity.id, kind: 'entity', label: item.entity.title, height, topY: cursorY, groupId: bucket.id, entity: item.entity, attentionTier, attentionWeight, attentionReason: isPeak ? item.reason : undefined, popOut: !isPeak && dist >= 2 ? item.hasPain : false }));
      cursorY += height;
    }
  }
  const prefixY = new Float64Array(rows.length + 1);
  for (let i = 0; i < rows.length; i++) prefixY[i] = rows[i].topY;
  prefixY[rows.length] = cursorY;
  return Object.freeze({ rows: Object.freeze(rows), prefixY, totalHeight: cursorY, totalEntities: snapshot.entities.length, visibleEntities: matched, hiddenByFilterCount: snapshot.entities.length - matched });
}
export function findRowAtY(layout: TimelineLayoutModel, contentY: number): TimelineLayoutRow | null {
  const count = layout.rows.length;
  if (count === 0 || contentY < 0 || contentY >= layout.totalHeight) return null;
  let lo = 0, hi = count - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (contentY < layout.prefixY[mid]) hi = mid - 1; else if (contentY >= layout.prefixY[mid + 1]) lo = mid + 1; else return layout.rows[mid];
  }
  return null;
}
export function getVisibleRowRange(layout: TimelineLayoutModel, scrollY: number, viewportHeight: number): { startIndex: number; endIndex: number } {
  const count = layout.rows.length, topY = Math.max(0, scrollY), bottomY = scrollY + viewportHeight;
  if (count === 0 || viewportHeight <= 0 || bottomY <= 0 || topY >= layout.totalHeight) return { startIndex: 0, endIndex: -1 };
  let lo = 0, hi = count - 1, startIndex = count;
  while (lo <= hi) { const mid = (lo + hi) >>> 1; if (layout.prefixY[mid + 1] > topY) { startIndex = mid; hi = mid - 1; } else lo = mid + 1; }
  lo = startIndex; hi = count - 1; let endIndex = startIndex - 1;
  while (lo <= hi) { const mid = (lo + hi) >>> 1; if (layout.prefixY[mid] < bottomY) { endIndex = mid; lo = mid + 1; } else hi = mid - 1; }
  return { startIndex, endIndex };
}
export const dateToX = (dateMs: number, camera: TimelineCamera): number =>
  camera.viewportWidth / 2 + ((dateMs - camera.centerDateMs) / MS_PER_DAY) * camera.pxPerDay;
export const xToDateMs = (x: number, camera: TimelineCamera): number =>
  camera.centerDateMs + ((x - camera.viewportWidth / 2) / camera.pxPerDay) * MS_PER_DAY;
export function zoomCameraAtPointer(camera: TimelineCamera, pointerX: number, factor: number): TimelineCamera {
  const nextPxPerDay = Math.max(MIN_PX_PER_DAY, Math.min(MAX_PX_PER_DAY, camera.pxPerDay * (Number.isFinite(factor) && factor > 0 ? factor : 1)));
  return Object.freeze({ ...camera, pxPerDay: nextPxPerDay, centerDateMs: xToDateMs(pointerX, camera) - ((pointerX - camera.viewportWidth / 2) / nextPxPerDay) * MS_PER_DAY });
}
const computeBarTop = (rowHeight: number): number => Math.max(42, Math.floor(rowHeight * 0.48));
function computeBarSpan(entity: ProjectedEntity, camera: TimelineCamera): { x1: number; x2: number; isPoint: boolean; days: number | null } {
  const minBarW = resolveTimelineLod(camera.pxPerDay) === 'day' ? 108 : 28;
  if (entity.scheduleState === 'tbd') return { x1: 18, x2: Math.max(158, 18 + minBarW), isPoint: false, days: null };
  const startMs = parseCivilDateMs(entity.startDate), planMs = parseCivilDateMs(entity.currentPlanDate ?? entity.originalPlanDate);
  if (entity.workMode === 'release-train' && planMs !== null) { const cx = dateToX(planMs + MS_PER_DAY * 0.5, camera); return { x1: cx - 14, x2: cx + 14, isPoint: true, days: 1 }; }
  if (startMs !== null && planMs !== null) {
    const lo = Math.min(startMs, planMs), hi = Math.max(startMs, planMs), x1 = dateToX(lo, camera);
    return { x1, x2: Math.max(x1 + minBarW, dateToX(hi + MS_PER_DAY, camera)), isPoint: false, days: Math.max(1, Math.round((hi - lo) / MS_PER_DAY) + 1) };
  }
  const anchor = planMs ?? startMs ?? camera.centerDateMs, rawX1 = dateToX(anchor - 2 * MS_PER_DAY, camera), rawX2 = dateToX(anchor + MS_PER_DAY, camera);
  return { x1: rawX1, x2: Math.max(rawX1 + minBarW, rawX2), isPoint: false, days: 3 };
}
function computeMultiStageGeom(entity: ProjectedEntity, span: { x1: number; x2: number; isPoint: boolean; days: number | null }, camera: TimelineCamera): MultiStageGeom {
  const lod = resolveTimelineLod(camera.pxPerDay), rawW = span.isPoint ? Math.max(26, span.x2 - span.x1) : Math.max(lod === 'day' ? 108 : 26, span.x2 - span.x1);
  if (entity.workMode !== 'requirement' || entity.scheduleState === 'tbd' || span.isPoint || (lod !== 'day' && lod !== 'week')) {
    return { prev: null, mainX1: span.x1, mainW: rawW, next: null, totalX1: span.x1, totalX2: span.x1 + rawW };
  }
  const st = (entity.displayStatus || entity.portalStatus || '').trim().toLowerCase(), isPast = PAST_SET.has(st);
  const hasPrev = PREV_DONE_SET.has(st) || PREV_ACTIVE_SET.has(st), prevLabel = '✓ 前置阶段';
  let prev: StageSeg | null = null, mainX1 = span.x1, mainW = rawW;
  if (hasPrev) {
    const idealW = Math.max(lod === 'day' ? 92 : 60, Math.min(138, Math.round(camera.pxPerDay * (lod === 'day' ? 2.2 : 3.2))));
    if (rawW >= idealW + 112) { prev = { x1: span.x1, w: idealW, label: prevLabel, kind: 'past' }; mainX1 = span.x1 + idealW + STAGE_GAP; mainW = rawW - idealW - STAGE_GAP; }
    else prev = { x1: span.x1 - STAGE_GAP - idealW, w: idealW, label: prevLabel, kind: 'past' };
  }
  const next: StageSeg | null = !isPast ? { x1: mainX1 + mainW + STAGE_GAP, w: lod === 'day' ? 60 : 46, label: '待发布', kind: 'next' } : null;
  return { prev, mainX1, mainW, next, totalX1: prev ? prev.x1 : mainX1, totalX2: next ? next.x1 + next.w : mainX1 + mainW };
}
export function hitTestTimelinePoint(
  layout: TimelineLayoutModel, _snapshot: ProjectedWorkspaceSnapshot, camera: TimelineCamera, x: number, y: number
): { row: TimelineLayoutRow | null; entity: ProjectedEntity | null } {
  if (y < TIMELINE_HEADER_HEIGHT || y > camera.viewportHeight - Math.max(0, camera.bottomSafePadding)) return { row: null, entity: null };
  const contentY = y - TIMELINE_HEADER_HEIGHT + camera.scrollY, row = findRowAtY(layout, contentY);
  if (!row || row.kind !== 'entity' || !row.entity) return { row, entity: null };
  const barTop = computeBarTop(row.height), barH = Math.min(BAR_H, Math.max(22, row.height - barTop - 3)), localY = contentY - row.topY;
  if (localY < barTop || localY > barTop + barH) return { row, entity: null };
  const geom = computeMultiStageGeom(row.entity, computeBarSpan(row.entity, camera), camera);
  const offCue = row.entity.scheduleState !== 'tbd' && ((geom.totalX2 < 8 && x >= 0 && x <= 116) || (geom.totalX1 > camera.viewportWidth - 8 && x >= camera.viewportWidth - 116 && x <= camera.viewportWidth));
  return { row, entity: offCue || (x >= geom.totalX1 - 8 && x <= geom.totalX2 + 8) ? row.entity : null };
}
function classifyBarState(entity: ProjectedEntity): BarState {
  const st = (entity.displayStatus || entity.portalStatus || '').trim().toLowerCase();
  return PAST_SET.has(st) ? 'past' : entity.advancedByCodeOrCi ? 'next' : ACTIVE_SET.has(st) ? 'active' : NEXT_SET.has(st) ? 'next' : 'future';
}
type CanvasPalette = Readonly<{
  bg: string; headerBg: string; groupWash: string; gridLine: string; headerBorder: string; text: string; body: string; muted: string; subtle: string;
  weekendBg: string; weekendText: string; holidayBg: string; holidayFg: string; makeupBg: string; makeupFg: string; freezeInk: string;
  accent: string; todayPillBg: string; todayLine: string; todayWash: string; peakWash: string; rowHover: string; rowSelected: string;
  staleFill: string; staleStroke: string; danger: string; warning: string; a4: string; bars: Readonly<Record<BarState, BarStyle>>;
}>;
const PALETTES: Readonly<Record<'light' | 'dark', CanvasPalette>> = {
  light: {
    bg: '#ffffff', headerBg: '#ffffff', groupWash: 'rgba(244, 246, 249, 0.42)', gridLine: '#eef2f6', headerBorder: '#dde4ec',
    text: '#111827', body: '#334155', muted: '#526072', subtle: '#94a3b8', weekendBg: '#f4f7fa', weekendText: '#3b6399',
    holidayBg: '#f3f1fb', holidayFg: '#6b5b9e', makeupBg: '#fef9ef', makeupFg: '#a14807', freezeInk: 'rgba(51, 65, 85, 0.05)',
    accent: '#0b7a6b', todayPillBg: '#0b7a6b', todayLine: 'rgba(11, 122, 107, 0.36)', todayWash: 'rgba(11, 122, 107, 0.025)',
    peakWash: 'rgba(11, 122, 107, 0.038)', rowHover: 'rgba(11, 122, 107, 0.03)', rowSelected: 'rgba(11, 122, 107, 0.065)',
    staleFill: '#edf1f5', staleStroke: '#94a3b8', danger: '#c0392b', warning: '#a14807', a4: '#0b7a6b',
    bars: { past: { fill: '#e3e9ef', stroke: '#cfd8e3', ink: '#334155' }, active: { fill: '#0c7a6b', stroke: '#0b6e60', ink: '#ffffff', topHighlight: 'rgba(255, 255, 255, 0.22)' }, next: { fill: '#e7f5f2', stroke: '#a7d9cf', ink: '#0b7a6b' }, future: { fill: '#ffffff', stroke: '#cbd5e1', ink: '#334155' } }
  },
  dark: {
    bg: '#11151b', headerBg: '#161b22', groupWash: 'rgba(25, 31, 39, 0.48)', gridLine: '#1f2731', headerBorder: '#2d3744',
    text: '#eef3f8', body: '#c3d0dd', muted: '#a0b2c4', subtle: '#8395a8', weekendBg: '#171e27', weekendText: '#8cb4f5',
    holidayBg: '#221f33', holidayFg: '#b89cf2', makeupBg: '#2b2418', makeupFg: '#f0a868', freezeInk: 'rgba(203, 213, 225, 0.05)',
    accent: '#45c4ab', todayPillBg: '#1f7a6a', todayLine: 'rgba(69, 196, 171, 0.40)', todayWash: 'rgba(69, 196, 171, 0.035)',
    peakWash: 'rgba(69, 196, 171, 0.055)', rowHover: 'rgba(69, 196, 171, 0.05)', rowSelected: 'rgba(69, 196, 171, 0.10)',
    staleFill: '#1e2631', staleStroke: '#556577', danger: '#f2847d', warning: '#f0a868', a4: '#45c4ab',
    bars: { past: { fill: '#26313d', stroke: '#344353', ink: '#c3d0dd' }, active: { fill: '#1f7a6a', stroke: '#2c9381', ink: '#ffffff', topHighlight: 'rgba(255, 255, 255, 0.18)' }, next: { fill: '#183430', stroke: '#2c685d', ink: '#45c4ab' }, future: { fill: '#161b22', stroke: '#3a4858', ink: '#c3d0dd' } }
  }
};
const snap = (v: number): number => Math.floor(v) + 0.5;
const line = (ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, style: string, w = 1): void => { ctx.strokeStyle = style; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); };
function tracePill(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath(); ctx.moveTo(x + rad, y); ctx.lineTo(x + w - rad, y); ctx.arcTo(x + w, y, x + w, y + rad, rad); ctx.lineTo(x + w, y + h - rad); ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad); ctx.lineTo(x + rad, y + h); ctx.arcTo(x, y + h, x, y + h - rad, rad); ctx.lineTo(x, y + rad); ctx.arcTo(x, y, x + rad, y, rad); ctx.closePath();
}
function traceChamfer(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  const c = Math.min(8, h / 2, w / 3);
  ctx.beginPath(); ctx.moveTo(x + c, y); ctx.lineTo(x + w - c, y); ctx.lineTo(x + w, y + h / 2); ctx.lineTo(x + w - c, y + h); ctx.lineTo(x + c, y + h); ctx.lineTo(x, y + h / 2); ctx.closePath();
}
function drawFreezeHatch(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, ink: string): void {
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); ctx.strokeStyle = ink; ctx.lineWidth = 3.5;
  for (let dx = -h; dx < w + h; dx += 11) { ctx.beginPath(); ctx.moveTo(x + dx, y + h); ctx.lineTo(x + dx + h, y); ctx.stroke(); }
  ctx.restore();
}
const resolveDayWash = (facet: CalendarDayFacet | undefined, dow: number, pal: CanvasPalette): string | null =>
  facet?.workStatus === 'statutory-holiday' ? pal.holidayBg : facet?.workStatus === 'makeup-workday' ? pal.makeupBg : (facet ? facet.workStatus === 'weekend' : (dow === 0 || dow === 6)) ? pal.weekendBg : null;

type SnapshotRenderCache = Readonly<{ calMap: Map<CivilDate, CalendarDayFacet>; minCalMs: number; maxCalMs: number; activePains: Map<string, ProjectedPainAlert> }>;

export function createTimelineCanvasRenderer(canvas: HTMLCanvasElement): TimelineCanvasRenderer {
  const measureCache = new Map<string, number>(), snapshotCache = new WeakMap<ProjectedWorkspaceSnapshot, SnapshotRenderCache>();
  const getSnapshotCache = (snapshot: ProjectedWorkspaceSnapshot): SnapshotRenderCache => {
    let hit = snapshotCache.get(snapshot);
    if (hit) return hit;
    const calMap = new Map<CivilDate, CalendarDayFacet>(), activePains = new Map<string, ProjectedPainAlert>();
    let minCalMs = Infinity, maxCalMs = -Infinity;
    for (const d of snapshot.calendarDays) { calMap.set(d.civilDate, d); const ms = parseCivilDateMs(d.civilDate); if (ms !== null) { if (ms < minCalMs) minCalMs = ms; if (ms > maxCalMs) maxCalMs = ms; } }
    for (const p of snapshot.pains) if (!p.presentationMuted) activePains.set(p.painId, p);
    hit = { calMap, minCalMs, maxCalMs, activePains }; snapshotCache.set(snapshot, hit); return hit;
  };
  const measureCached = (ctx: CanvasRenderingContext2D, font: string, text: string): number => {
    const key = `${font}|${text}`, hit = measureCache.get(key);
    if (hit !== undefined) { measureCache.delete(key); measureCache.set(key, hit); return hit; }
    ctx.font = font; const width = ctx.measureText(text).width;
    if (measureCache.size >= MAX_MEASURE_CACHE) { const oldest = measureCache.keys().next().value; if (oldest !== undefined) measureCache.delete(oldest); }
    measureCache.set(key, width); return width;
  };
  const truncateCjk = (ctx: CanvasRenderingContext2D, font: string, text: string, maxW: number): string => {
    if (maxW <= 8 || !text) return '';
    if (measureCached(ctx, font, text) <= maxW) return text;
    const ellW = measureCached(ctx, font, '…');
    if (ellW >= maxW) return '';
    let lo = 0, hi = text.length;
    while (lo < hi) { const mid = (lo + hi + 1) >>> 1; if (measureCached(ctx, font, text.slice(0, mid)) + ellW <= maxW) lo = mid; else hi = mid - 1; }
    return lo > 0 ? text.slice(0, lo) + '…' : '';
  };
  const fitBarLabel = (ctx: CanvasRenderingContext2D, font: string, entity: ProjectedEntity, state: BarState, days: number | null, maxW: number): string => {
    const pfx = state === 'past' ? '✓ ' : '', dur = days !== null ? ` · ${days}天` : '', full = `${pfx}${entity.title}${dur}`;
    if (measureCached(ctx, font, full) <= maxW) return full;
    const stKey = (entity.displayStatus || entity.portalStatus || '').trim().toLowerCase();
    const stCand = `${pfx}${STATUS_LABELS[stKey] ?? (entity.displayStatus || entity.title)}${dur}`;
    if (maxW < 148 && measureCached(ctx, font, stCand) <= maxW) return stCand;
    const durW = dur ? measureCached(ctx, font, dur) : 0;
    if (dur && maxW - durW >= 34) { const head = truncateCjk(ctx, font, `${pfx}${entity.title}`, maxW - durW); if (head) return `${head}${dur}`; }
    return measureCached(ctx, font, stCand) <= maxW ? stCand : truncateCjk(ctx, font, full, maxW);
  };

  const render: TimelineCanvasRenderer['render'] = (layout, snapshot, viewSpec, camera, themeMode, selectedId, hoveredId) => {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rawDpr = canvas.ownerDocument?.defaultView?.devicePixelRatio ?? (typeof window !== 'undefined' ? window.devicePixelRatio : 1);
    const dpr = Math.max(1, Math.min(3, rawDpr || 1)), cssW = Math.max(1, Math.floor(camera.viewportWidth)), cssH = Math.max(1, Math.floor(camera.viewportHeight));
    const targetW = Math.round(cssW * dpr), targetH = Math.round(cssH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) { canvas.width = targetW; canvas.height = targetH; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const pal = PALETTES[themeMode], activeLayers = new Set(viewSpec.activeLayers), lod = resolveTimelineLod(camera.pxPerDay);
    const bodyBottom = Math.max(TIMELINE_HEADER_HEIGHT, cssH - Math.max(0, camera.bottomSafePadding));
    const labelFont = `500 12.5px ${FONT_FAM}`, activeFont = `600 12.5px ${FONT_FAM}`, dayFont = `500 13px ${FONT_FAM}`, dayBoldFont = `600 13px ${FONT_FAM}`, subFont = `500 11px ${FONT_FAM}`, subBoldFont = `600 11px ${FONT_FAM}`;
    ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, cssW, cssH);

    const cached = getSnapshotCache(snapshot), hasCal = cached.calMap.size > 0;
    const minDayMs = Math.floor(xToDateMs(0, camera) / MS_PER_DAY) * MS_PER_DAY - MS_PER_DAY, maxDayMs = Math.ceil(xToDateMs(cssW, camera) / MS_PER_DAY) * MS_PER_DAY + MS_PER_DAY;
    const todayCivil = formatCivilUtc(snapshot.evalTimeMs), todayMonth = scratchDate.getUTCMonth() + 1, todayDateNum = scratchDate.getUTCDate();
    const todayDayMs = parseCivilDateMs(todayCivil) ?? Math.floor(snapshot.evalTimeMs / MS_PER_DAY) * MS_PER_DAY;
    const todayX = lod === 'day' ? dateToX(todayDayMs + MS_PER_DAY * 0.5, camera) : dateToX(snapshot.evalTimeMs, camera);
    if (activeLayers.has('calendar')) {
      for (let dayMs = minDayMs; dayMs <= maxDayMs; dayMs += MS_PER_DAY) {
        scratchDate.setTime(dayMs);
        const dow = scratchDate.getUTCDay(), facet = hasCal && dayMs >= cached.minCalMs && dayMs <= cached.maxCalMs ? cached.calMap.get(formatScratchCivil()) : undefined;
        const x = dateToX(dayMs, camera), w = Math.max(1, camera.pxPerDay), wash = dayMs === todayDayMs ? pal.todayWash : resolveDayWash(facet, dow, pal);
        if (wash) { ctx.fillStyle = wash; ctx.fillRect(x, TIMELINE_HEADER_HEIGHT, w, cssH - TIMELINE_HEADER_HEIGHT); }
        if (facet?.releaseStatus === 'freeze') drawFreezeHatch(ctx, x, TIMELINE_HEADER_HEIGHT, w, cssH - TIMELINE_HEADER_HEIGHT, pal.freezeInk);
        if (lod === 'day' || (lod === 'week' && dow === 1) || (lod === 'month' && scratchDate.getUTCDate() === 1)) line(ctx, snap(x), TIMELINE_HEADER_HEIGHT, snap(x), cssH, pal.gridLine);
      }
    }
    const activePains = cached.activePains, highlights = new Set(viewSpec.highlightEntityIds ?? []);
    const { startIndex, endIndex } = getVisibleRowRange(layout, camera.scrollY, bodyBottom - TIMELINE_HEADER_HEIGHT);
    ctx.save(); ctx.beginPath(); ctx.rect(0, TIMELINE_HEADER_HEIGHT, cssW, Math.max(0, bodyBottom - TIMELINE_HEADER_HEIGHT)); ctx.clip();

    for (let i = startIndex; i <= endIndex; i++) {
      const row = layout.rows[i], rowY = TIMELINE_HEADER_HEIGHT + row.topY - camera.scrollY;
      if (row.kind === 'group') {
        ctx.fillStyle = pal.groupWash; ctx.fillRect(0, rowY, cssW, row.height);
        line(ctx, 0, snap(rowY + row.height - 1), cssW, snap(rowY + row.height - 1), pal.gridLine);
        continue;
      }
      const entity = row.entity;
      if (!entity) continue;
      const isHovered = entity.id === hoveredId, isSelected = entity.id === selectedId || highlights.has(entity.id);
      if (row.attentionTier === 'peak') {
        ctx.fillStyle = pal.peakWash; ctx.fillRect(0, rowY, cssW, row.height);
        ctx.fillStyle = pal.accent; tracePill(ctx, 4, rowY + 10, 3.5, Math.max(8, row.height - 20), 1.75); ctx.fill();
      }
      if (entity.id === selectedId || isHovered) { ctx.fillStyle = entity.id === selectedId ? pal.rowSelected : pal.rowHover; ctx.fillRect(0, rowY, cssW, row.height); }
      line(ctx, 0, snap(rowY + row.height - 1), cssW, snap(rowY + row.height - 1), pal.gridLine);

      const span = computeBarSpan(entity, camera), geom = computeMultiStageGeom(entity, span, camera);
      const barTop = computeBarTop(row.height), barY = rowY + barTop, barH = Math.min(BAR_H, Math.max(22, row.height - barTop - 3));
      const barX = geom.mainX1, barW = geom.mainW, barState = classifyBarState(entity), bStyle = pal.bars[barState], hasMultiStage = geom.prev !== null || geom.next !== null;

      ctx.save();
      if (row.attentionTier === 'periphery' && !row.popOut && !isSelected && !isHovered) ctx.globalAlpha = Math.max(0.62, row.attentionWeight ?? 0.72);
      if (activeLayers.has('delivery') && entity.originalPlanDate && entity.currentPlanDate && entity.originalPlanDate !== entity.currentPlanDate) {
        const origMs = parseCivilDateMs(entity.originalPlanDate);
        if (origMs !== null) { ctx.save(); ctx.setLineDash([3, 3]); line(ctx, snap(dateToX(origMs + MS_PER_DAY * 0.5, camera)), snap(barY + barH / 2), snap(geom.totalX1), snap(barY + barH / 2), pal.subtle, 1.25); ctx.restore(); }
      }
      for (const seg of [geom.prev, geom.next]) {
        if (!seg) continue;
        const st = pal.bars[seg.kind];
        ctx.save(); ctx.fillStyle = st.fill; ctx.strokeStyle = st.stroke; ctx.lineWidth = 1;
        tracePill(ctx, seg.x1, barY, seg.w, barH, 7); ctx.fill(); ctx.stroke();
        const segTxt = truncateCjk(ctx, subFont, seg.label, seg.w - 10);
        if (segTxt) { ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = subFont; ctx.fillStyle = st.ink; ctx.fillText(segTxt, seg.x1 + seg.w / 2, barY + barH / 2); }
        ctx.restore();
      }
      ctx.save();
      ctx.fillStyle = entity.staleSource ? pal.staleFill : bStyle.fill;
      ctx.strokeStyle = isSelected ? pal.accent : (entity.staleSource ? pal.staleStroke : bStyle.stroke);
      ctx.lineWidth = isSelected ? 2 : 1.15;
      if (entity.staleSource) ctx.setLineDash([2, 3]); else if (entity.workMode === 'tech-debt') ctx.setLineDash([5, 3]);
      if (entity.workMode === 'release-train') {
        const cx = (span.x1 + span.x2) / 2;
        ctx.beginPath(); ctx.moveTo(snap(cx), rowY + 40); ctx.lineTo(snap(cx), rowY + row.height - 8); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(cx, barY + 2); ctx.lineTo(cx + 13, barY + 10); ctx.lineTo(cx, barY + 18); ctx.closePath(); ctx.fill(); ctx.stroke();
      } else { (entity.workMode === 'incident-or-todo' ? traceChamfer(ctx, barX, barY, barW, barH) : tracePill(ctx, barX, barY, barW, barH, 7)); ctx.fill(); ctx.stroke(); }
      if (!entity.staleSource && !span.isPoint && bStyle.topHighlight && entity.workMode !== 'incident-or-todo') { ctx.setLineDash([]); line(ctx, barX + 7, snap(barY + 1), barX + barW - 7, snap(barY + 1), bStyle.topHighlight); }
      ctx.restore();

      if (entity.advancedByCodeOrCi && !span.isPoint) { ctx.save(); tracePill(ctx, barX, barY, barW, barH, 7); ctx.clip(); ctx.fillStyle = pal.a4; ctx.fillRect(barX, barY, 4, barH); ctx.restore(); }
      const entityPains = activeLayers.has('pain') ? entity.painIds.map((pid) => activePains.get(pid)).filter((p): p is ProjectedPainAlert => Boolean(p)) : [];
      const hasDanger = entityPains.some((p) => p.severity === 'danger');
      if (hasDanger || entityPains.length > 0 || entity.epistemicState === 'drifted') {
        const painColor = hasDanger ? pal.danger : pal.warning;
        ctx.save(); ctx.strokeStyle = painColor; ctx.lineWidth = 1.6; tracePill(ctx, barX - 2, barY - 2, barW + 4, barH + 4, 8); ctx.stroke();
        ctx.fillStyle = painColor; ctx.beginPath(); ctx.arc(barX + barW - 2, barY + 2, 3.5, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      }
      const barFont = barState === 'active' ? activeFont : labelFont;
      ctx.textBaseline = 'middle';
      if (entity.workMode === 'release-train' || barW < 58) {
        const outX = geom.totalX2 + 8, clipped = truncateCjk(ctx, labelFont, `${barState === 'past' ? '✓ ' : ''}${entity.title}${span.days !== null ? ` ${span.days}天` : ''}`, Math.max(0, cssW - outX - 10));
        if (clipped) { ctx.textAlign = 'left'; ctx.font = labelFont; ctx.fillStyle = entity.staleSource ? pal.muted : pal.body; ctx.fillText(clipped, outX, barY + barH / 2); }
      } else {
        const pad = entity.advancedByCodeOrCi || entity.workMode === 'incident-or-todo' ? 12 : 10;
        const visL = Math.max(0, barX), visR = Math.min(cssW, barX + barW), visW = visR - visL;
        const boxL = visW >= 68 ? visL : barX, boxW = visW >= 68 ? visW : barW;
        const stKey = (entity.displayStatus || entity.portalStatus || '').trim().toLowerCase();
        const stageRaw = `${barState === 'past' ? '✓ ' : ''}${STATUS_LABELS[stKey] ?? (entity.displayStatus || entity.title)}${span.days !== null ? ` · ${span.days}天` : ''}`;
        const text = hasMultiStage ? truncateCjk(ctx, barFont, stageRaw, Math.max(0, boxW - pad * 2)) : fitBarLabel(ctx, barFont, entity, barState, span.days, Math.max(0, boxW - pad * 2));
        if (text) { ctx.textAlign = 'center'; ctx.font = barFont; ctx.fillStyle = entity.staleSource ? pal.muted : bStyle.ink; ctx.fillText(text, boxL + boxW / 2 + (entity.advancedByCodeOrCi ? 2 : 0), barY + barH / 2); }
      }
      if (entity.scheduleState !== 'tbd' && (geom.totalX2 < 8 || geom.totalX1 > cssW - 8)) {
        const offLeft = geom.totalX2 < 8, md = (entity.currentPlanDate ?? entity.originalPlanDate ?? entity.startDate ?? '').slice(5).replace('-', '/');
        const cueLabel = offLeft ? (md ? `← 计划 ${md}` : '← 较早排期') : (md ? `计划 ${md} →` : '后续排期 →');
        const cueW = Math.min(104, Math.max(72, Math.ceil(measureCached(ctx, subFont, cueLabel)) + 16)), cueX = offLeft ? 10 : Math.max(10, cssW - cueW - 10);
        ctx.save(); ctx.fillStyle = pal.bars.future.fill; ctx.strokeStyle = isSelected || isHovered ? pal.accent : pal.headerBorder; ctx.lineWidth = 1;
        tracePill(ctx, cueX, barY + 2, cueW, Math.max(18, barH - 4), 6); ctx.fill(); ctx.stroke();
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = subFont; ctx.fillStyle = isSelected || isHovered ? pal.accent : pal.muted; ctx.fillText(cueLabel, cueX + cueW / 2, barY + barH / 2); ctx.restore();
      }
      ctx.restore();
    }
    ctx.restore();

    if (todayX >= 0 && todayX <= cssW) line(ctx, snap(todayX), TIMELINE_HEADER_HEIGHT, snap(todayX), bodyBottom, pal.todayLine, 1.25);
    ctx.fillStyle = pal.headerBg; ctx.fillRect(0, 0, cssW, TIMELINE_HEADER_HEIGHT);
    const cornerW = cssW >= 260 ? HEADER_CORNER_W : 0;
    ctx.save(); ctx.beginPath(); ctx.rect(cornerW, 0, Math.max(0, cssW - cornerW), TIMELINE_HEADER_HEIGHT - 1); ctx.clip();
    ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    for (let dayMs = minDayMs; dayMs <= maxDayMs; dayMs += MS_PER_DAY) {
      scratchDate.setTime(dayMs);
      const dow = scratchDate.getUTCDay(), dayNum = scratchDate.getUTCDate(), monthNum = scratchDate.getUTCMonth() + 1;
      const facet = hasCal && dayMs >= cached.minCalMs && dayMs <= cached.maxCalMs ? cached.calMap.get(formatScratchCivil()) : undefined;
      const x = dateToX(dayMs, camera), w = Math.max(1, camera.pxPerDay), cx = x + w / 2;
      const wash = resolveDayWash(facet, dow, pal);
      if (activeLayers.has('calendar') && wash) { ctx.fillStyle = wash; ctx.fillRect(x, 0, w, TIMELINE_HEADER_HEIGHT - 1); }
      if (lod === 'day') {
        if (dayMs === todayDayMs) {
          const pillW = Math.min(48, Math.max(40, w - 4));
          ctx.fillStyle = pal.todayPillBg; tracePill(ctx, cx - pillW / 2, 8, pillW, 22, 6); ctx.fill();
          ctx.font = subBoldFont; ctx.fillStyle = '#ffffff'; ctx.fillText(`${monthNum}/${dayNum}`, cx, 19);
          ctx.fillStyle = pal.accent; ctx.fillText('今天', cx, 41);
        } else {
          const isH = facet?.workStatus === 'statutory-holiday', isM = facet?.workStatus === 'makeup-workday', isW = facet ? facet.workStatus === 'weekend' : (dow === 0 || dow === 6);
          ctx.font = dow === 1 || dayNum === 1 ? dayBoldFont : dayFont;
          ctx.fillStyle = isH ? pal.holidayFg : isM ? pal.makeupFg : isW ? pal.weekendText : pal.text;
          ctx.fillText(dayNum === 1 ? `${monthNum}/1` : String(dayNum).padStart(2, '0'), cx, 19);
          ctx.font = isH || isM ? subBoldFont : subFont;
          ctx.fillStyle = isH ? pal.holidayFg : isM ? pal.makeupFg : isW ? pal.weekendText : pal.muted;
          ctx.fillText(isH ? '休' : isM ? '班' : WEEKDAYS[dow], cx, 41);
        }
      } else {
        ctx.textAlign = 'left';
        const nearTop = todayX >= cornerW && todayX <= cssW && Math.abs(x - todayX) < 58, nearSub = todayX >= cornerW && todayX <= cssW && Math.abs(x - todayX) < 44;
        if (dayNum === 1 && !nearTop) { ctx.font = subBoldFont; ctx.fillStyle = pal.text; ctx.fillText(`${scratchDate.getUTCFullYear()}-${String(monthNum).padStart(2, '0')}`, x + 4, 16); }
        if (lod === 'week' && dow === 1 && !nearSub) { ctx.font = subFont; ctx.fillStyle = pal.muted; ctx.fillText(`${monthNum}/${dayNum}`, x + 4, 41); }
        else if (lod === 'quarter' && dayNum === 1 && (monthNum - 1) % 3 === 0 && !nearSub) { ctx.font = subFont; ctx.fillStyle = pal.muted; ctx.fillText(`Q${Math.floor((monthNum - 1) / 3) + 1}`, x + 4, 41); }
        if (camera.pxPerDay >= 15 && !nearSub && (facet?.workStatus === 'makeup-workday' || facet?.workStatus === 'statutory-holiday')) {
          ctx.font = subBoldFont; ctx.fillStyle = facet.workStatus === 'makeup-workday' ? pal.makeupFg : pal.holidayFg;
          ctx.fillText(facet.workStatus === 'makeup-workday' ? '班' : '休', x + 3, 41);
        }
        ctx.textAlign = 'center';
      }
    }
    if (lod !== 'day' && todayX >= cornerW && todayX <= cssW) {
      ctx.fillStyle = pal.todayPillBg; tracePill(ctx, todayX - 22, 8, 44, 21, 6); ctx.fill();
      ctx.font = subBoldFont; ctx.fillStyle = '#ffffff'; ctx.fillText(`${todayMonth}/${todayDateNum}`, todayX, 18.5); ctx.fillStyle = pal.accent; ctx.fillText('今天', todayX, 41);
    }
    ctx.restore();
    if (cornerW > 0) {
      scratchDate.setTime(Number.isFinite(camera.centerDateMs) ? camera.centerDateMs : snapshot.evalTimeMs);
      ctx.fillStyle = pal.headerBg; ctx.fillRect(0, 0, cornerW, TIMELINE_HEADER_HEIGHT - 1); line(ctx, snap(cornerW), 8, snap(cornerW), TIMELINE_HEADER_HEIGHT - 9, pal.gridLine);
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = dayBoldFont; ctx.fillStyle = pal.text; ctx.fillText(`${scratchDate.getUTCFullYear()}年 ${scratchDate.getUTCMonth() + 1}月`, 18, 19);
      ctx.font = subFont; ctx.fillStyle = pal.muted; ctx.fillText(`今天 ${todayMonth}/${todayDateNum}`, 18, 41);
    }
    ctx.textAlign = 'left'; line(ctx, 0, snap(TIMELINE_HEADER_HEIGHT - 1), cssW, snap(TIMELINE_HEADER_HEIGHT - 1), pal.headerBorder);
  };
  return Object.freeze({ render, destroy: () => { measureCache.clear(); } });
}
