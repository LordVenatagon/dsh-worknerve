import type { CalendarDayFacet, CivilDate, ProjectedEntity, ProjectedPainAlert, ProjectedWorkspaceSnapshot, ViewSpecV2, ViewZoomPreset } from '@worknerve/contracts/kernel';

/** Layer 4 Track A: Pure-TS Canvas 2D Spatial Timeline Engine (ADR-0008 v2). Truthful bars, 6 layers, deterministic attention. */

export const MS_PER_DAY = 86_400_000, TIMELINE_HEADER_HEIGHT = 56, GROUP_ROW_HEIGHT = 32;
export const ENTITY_ROW_HEIGHT = 92, MIN_PX_PER_DAY = 3, MAX_PX_PER_DAY = 220;
const HEADER_CORNER_W = 136, BAR_H = 28, MAX_MEASURE_CACHE = 2000;
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const, FONT_FAM = "'Segoe UI','Microsoft YaHei UI','PingFang SC',-apple-system,sans-serif";
const STATUS_LABELS: Readonly<Record<string, string>> = {
  developing: '开发中', testing: '测试中', 'in-progress': '进行中', in_progress: '进行中', verifying: '验收中', reviewing: '评审中', implementing: '实施中', active: '进行中',
  released: '已完成', done: '已完成', closed: '已完成', completed: '已完成', verified: '已完成', success: '已完成', passed: '已完成', finished: '已完成', merged: '已合入',
  'code-merged': '已合入', code_merged: '已合入', failed: '构建失败', failure: '构建失败', blocked: '已阻塞', running: '运行中', ready: '待验收', upcoming: '下一步', next: '下一步',
  queued: '排队中', planned: '待处理', backlog: '待处理', open: '待处理', todo: '待处理', unknown: '未知'
};
export type TimelineRowKind = 'group' | 'entity'; export type TimelineAttentionTier = 'peak' | 'near' | 'periphery'; export type TimelineUrgencyTone = 'overdue' | 'today' | 'soon' | 'normal';
export type TimelineLayoutRow = Readonly<{
  rowIndex: number; id: string; kind: TimelineRowKind; label: string; height: number; topY: number;
  groupId?: string; entity?: ProjectedEntity; collapsed?: boolean; count?: number; isUnscheduledGroup?: boolean;
  attentionTier?: TimelineAttentionTier; attentionWeight?: number; attentionReason?: string; popOut?: boolean; isSelfParticipant?: boolean;
  urgencyLabel?: string; urgencyTone?: TimelineUrgencyTone; relationCount?: number; primaryPainText?: string;
}>;
export type TimelineLayoutModel = Readonly<{ rows: readonly TimelineLayoutRow[]; prefixY: Float64Array; totalHeight: number; totalEntities: number; visibleEntities: number; hiddenByFilterCount: number; unscheduledEntities: readonly ProjectedEntity[] }>;
export type TimelineCamera = Readonly<{ centerDateMs: number; pxPerDay: number; scrollY: number; viewportWidth: number; viewportHeight: number; bottomSafePadding: number }>;
export type TimelineHitResult = Readonly<{ row: TimelineLayoutRow | null; entity: ProjectedEntity | null; hitKind?: 'bar' | 'offscreen-cue'; targetDateMs?: number }>;
export type TimelineCanvasRenderer = Readonly<{
  render: (layout: TimelineLayoutModel, snapshot: ProjectedWorkspaceSnapshot, viewSpec: ViewSpecV2, camera: TimelineCamera, themeMode: 'dark' | 'light', selectedId: string | null, hoveredId: string | null) => void;
  destroy: () => void;
}>;
type BarState = 'past' | 'active' | 'next' | 'future'; type BarStyle = Readonly<{ fill: string; stroke: string; ink: string; topHighlight?: string }>;
type BarSpanKind = 'duration' | 'milestone' | 'start-only' | 'unbounded' | 'tbd' | 'release-train';
type BarSpan = Readonly<{ x1: number; x2: number; kind: BarSpanKind; days: number | null; anchorX?: number; targetDateMs?: number }>;
const PAST_SET = new Set(['released', 'done', 'closed', 'completed', 'finished', 'verified', 'archived', 'passed', 'success', '已完成', '已发布', '已关闭']), ACTIVE_SET = new Set(['developing', 'testing', 'in-progress', 'in_progress', 'active', 'verifying', 'implementing', 'reviewing', '进行中', '开发中', '测试中']);
const NEXT_SET = new Set(['upcoming', 'next', 'ready', 'queued', '待验证', '下一步']), FAIL_SET = new Set(['failed', 'failure', 'error', 'blocked', 'rejected', '构建失败', '已阻塞', '未通过']);

export function parseCivilDateMs(date: CivilDate | null | undefined): number | null {
  if (!date) return null;
  const [ys, ms, ds] = date.split('-'), y = Number(ys), m = Number(ms), d = Number(ds);
  return Number.isFinite(y) && Number.isFinite(m) && Number.isFinite(d) ? Date.UTC(y, m - 1, d) : null;
}
const scratchDate = new Date(0), tzFmtCache = new Map<string, Intl.DateTimeFormat>();
const formatScratchCivil = (): CivilDate => `${scratchDate.getUTCFullYear()}-${String(scratchDate.getUTCMonth() + 1).padStart(2, '0')}-${String(scratchDate.getUTCDate()).padStart(2, '0')}` as CivilDate;
const formatCivilUtc = (ms: number): CivilDate => { scratchDate.setTime(ms); return formatScratchCivil(); };
let lastTodayKey = '', lastTodayVal: { civil: CivilDate; dayMs: number; month: number; dateNum: number } | null = null;
function resolveTodayCivil(evalTimeMs: number, businessTimeZone?: string): { civil: CivilDate; dayMs: number; month: number; dateNum: number } {
  const tz = businessTimeZone || 'Asia/Shanghai', safeMs = Number.isFinite(evalTimeMs) && evalTimeMs > 0 ? evalTimeMs : Date.now(), key = `${safeMs}|${tz}`;
  if (key === lastTodayKey && lastTodayVal) return lastTodayVal;
  let civil: CivilDate | null = null;
  try {
    let fmt = tzFmtCache.get(tz);
    if (!fmt) { fmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }); tzFmtCache.set(tz, fmt); }
    const parts = fmt.formatToParts(new Date(safeMs)), y = parts.find((p) => p.type === 'year')?.value, m = parts.find((p) => p.type === 'month')?.value, d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) civil = `${y}-${m}-${d}` as CivilDate;
  } catch { /* fallback to UTC */ }
  const resolved = civil ?? formatCivilUtc(safeMs), dayMs = parseCivilDateMs(resolved) ?? Math.floor(safeMs / MS_PER_DAY) * MS_PER_DAY;
  lastTodayKey = key; return (lastTodayVal = { civil: resolved, dayMs, month: Number(resolved.slice(5, 7)), dateNum: Number(resolved.slice(8, 10)) });
}
const claimDayMs = (observedMs: number, tz: string): number | null => (Number.isFinite(observedMs) && observedMs > 0 ? resolveTodayCivil(observedMs, tz).dayMs : null);
export const resolveTimelineLod = (pxPerDay: number): ViewZoomPreset => (pxPerDay >= 32 ? 'day' : pxPerDay >= 11 ? 'week' : pxPerDay >= 4.5 ? 'month' : 'quarter');
const statusTextOf = (raw: string): string => STATUS_LABELS[raw.trim().toLowerCase()] ?? raw;

function matchesSearch(e: ProjectedEntity, rawQuery: string, spaceNames: ReadonlyMap<string, string>, peopleNames: ReadonlyMap<string, string>): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  return e.id.toLowerCase().includes(q) || e.title.toLowerCase().includes(q) || e.spaceId.toLowerCase().includes(q) || (spaceNames.get(e.spaceId) ?? '').toLowerCase().includes(q) ||
    e.displayStatus.toLowerCase().includes(q) || e.portalStatus.toLowerCase().includes(q) || statusTextOf(e.displayStatus).toLowerCase().includes(q) ||
    statusTextOf(e.portalStatus).toLowerCase().includes(q) || e.linkedIds.some((id) => id.toLowerCase().includes(q)) ||
    e.participants.some((p) => (peopleNames.get(p.personId) ?? p.personId).toLowerCase().includes(q));
}
function resolveGroupMeta(entity: ProjectedEntity, viewSpec: ViewSpecV2, spaceNames: ReadonlyMap<string, string>, peopleNames: ReadonlyMap<string, string>, activePains: ReadonlyMap<string, ProjectedPainAlert>): { groupId: string; label: string; order: number } {
  if (viewSpec.groupBy === 'risk') {
    if (entity.painIds.some((id) => activePains.has(id)) || entity.epistemicState === 'drifted') return { groupId: 'group:risk:drifted', label: '漂移与阻塞风险', order: 0 };
    if (entity.staleSource || entity.epistemicState === 'blind') return { groupId: 'group:risk:stale', label: '源失效 / 盲区', order: 1 };
    return entity.epistemicState === 'unknown' ? { groupId: 'group:risk:unknown', label: '状态待确认', order: 2 } : { groupId: 'group:risk:clean', label: '正常推进', order: 3 };
  }
  if (viewSpec.groupBy === 'owner') {
    const primary = entity.participants.find((p) => p.role === 'owner' || p.role === 'assignee') ?? entity.participants[0];
    return primary ? { groupId: `group:owner:${primary.personId}`, label: peopleNames.get(primary.personId) ?? primary.personId, order: 0 } : { groupId: 'group:owner:unassigned', label: '未指派', order: 1 };
  }
  if (viewSpec.groupBy === 'release-train') {
    if (entity.workMode === 'release-train') return { groupId: `group:train:${entity.id}`, label: `发版列车 · ${entity.title}`, order: 0 };
    const bucket = entity.currentPlanDate ? entity.currentPlanDate.slice(0, 7) : '常规交付';
    return { groupId: `group:train:${bucket}`, label: `发版批次 · ${bucket}`, order: 1 };
  }
  return { groupId: `group:space:${entity.spaceId}`, label: spaceNames.get(entity.spaceId) ?? entity.spaceId, order: 0 };
}
function scoreAttention(entity: ProjectedEntity, todayDayMs: number, focusId: string | null | undefined, mutedPains: ReadonlySet<string>): { score: number; hasPain: boolean; reason?: string } {
  const pinned = entity.pinned || entity.id === focusId, hasPain = entity.painIds.some((id) => !mutedPains.has(id));
  const st = (entity.displayStatus || entity.portalStatus || '').trim().toLowerCase(), planMs = parseCivilDateMs(entity.currentPlanDate ?? entity.originalPlanDate);
  const isOverdue = planMs !== null && !PAST_SET.has(st) && planMs < todayDayMs;
  const dueSoon = planMs !== null && !PAST_SET.has(st) && planMs >= todayDayMs && planMs <= todayDayMs + 7 * MS_PER_DAY;
  const hasRev = entity.scheduleRevisions.length > 0;
  const score = (pinned ? 120 : 0) + (hasPain ? 34 : 0) + (isOverdue ? 28 : dueSoon ? 20 : 0) + (entity.advancedByCodeOrCi ? 18 : 0) + (hasRev ? 12 : 0);
  const reason = pinned ? '手动聚焦' : hasPain ? '风险阻断' : isOverdue ? '已超期' : dueSoon ? '交付临近' : entity.advancedByCodeOrCi ? '进展已更新' : hasRev ? '近期改期' : undefined;
  return { score, hasPain, reason };
}
const PAIN_LABELS: Readonly<Record<string, string>> = { 'freeze-clash': '排期命中封网窗口', 'semantic-divergence': '门户与事实偏离', 'source-expired': '数据源待续登', 'schema-drift': '源结构有变化', 'space-drift': '空间边界偏离', overdue: '交付已超期' };
function computeUrgency(entity: ProjectedEntity, todayDayMs: number): { urgencyLabel?: string; urgencyTone?: TimelineUrgencyTone } {
  const planMs = parseCivilDateMs(entity.currentPlanDate);
  if (planMs === null || !entity.currentPlanDate) return {};
  const st = (entity.displayStatus || entity.portalStatus || '').trim().toLowerCase();
  if (!PAST_SET.has(st) && planMs < todayDayMs) return { urgencyLabel: `已超期 ${Math.max(1, Math.round((todayDayMs - planMs) / MS_PER_DAY))} 天`, urgencyTone: 'overdue' };
  if (planMs === todayDayMs) return { urgencyLabel: '今天交付', urgencyTone: 'today' };
  if (planMs === todayDayMs + MS_PER_DAY) return { urgencyLabel: '明天交付', urgencyTone: 'soon' };
  return { urgencyLabel: `计划 ${entity.currentPlanDate.slice(5).replace('-', '/')}`, urgencyTone: 'normal' };
}
function summarizePrimaryPain(entity: ProjectedEntity, activePains: ReadonlyMap<string, ProjectedPainAlert>): string | undefined {
  let primary: ProjectedPainAlert | undefined;
  for (const pid of entity.painIds) { const p = activePains.get(pid); if (p && (!primary || (primary.severity !== 'danger' && p.severity === 'danger'))) primary = p; }
  if (!primary) return undefined;
  if (primary.kind === 'ci-failure') { const sig = `${primary.painId} ${primary.summary}`; return /prod/i.test(sig) ? '生产发布失败' : /uat/i.test(sig) ? '预发环境发布失败' : /sit/i.test(sig) ? '测试环境发布失败' : '构建发布失败'; }
  if (PAIN_LABELS[primary.kind]) return PAIN_LABELS[primary.kind];
  const clean = primary.summary.replace(/\s*\([^)]*\)/g, '').trim();
  return clean.length > 18 ? `${clean.slice(0, 17)}…` : clean;
}
export function buildTimelineLayout(
  snapshot: ProjectedWorkspaceSnapshot, viewSpec: ViewSpecV2, collapsedGroups: Readonly<Record<string, boolean>>, activeLod?: ViewZoomPreset
): TimelineLayoutModel {
  const modeSet = viewSpec.filterWorkModes?.length ? new Set(viewSpec.filterWorkModes) : null, epistemicSet = viewSpec.filterEpistemic?.length ? new Set(viewSpec.filterEpistemic) : null;
  const query = viewSpec.searchQuery ?? '', effectiveZoom = activeLod ?? viewSpec.zoomPreset ?? 'day', focusStrength = effectiveZoom === 'month' || effectiveZoom === 'quarter' ? 0 : 1;
  const todayDayMs = resolveTodayCivil(snapshot.evalTimeMs, snapshot.businessTimeZone).dayMs, isFlat = viewSpec.groupBy === 'flat';
  const spaceNames = new Map(snapshot.spaces.map((s) => [s.spaceId, s.name])), peopleNames = new Map(snapshot.people.map((p) => [p.personId, p.displayName]));
  const selfIds = new Set(snapshot.people.filter((p) => p.isSelf).map((p) => p.personId)), activePains = new Map(snapshot.pains.filter((p) => !p.presentationMuted).map((p) => [p.painId, p]));
  const mutedPains = new Set(snapshot.pains.filter((p) => p.presentationMuted).map((p) => p.painId)), relCounts = new Map<string, number>();
  for (const r of snapshot.relations) { relCounts.set(r.fromId, (relCounts.get(r.fromId) ?? 0) + 1); if (r.toId !== r.fromId) relCounts.set(r.toId, (relCounts.get(r.toId) ?? 0) + 1); }
  const buckets = new Map<string, { id: string; label: string; order: number; entities: ProjectedEntity[] }>(), flatEntities: ProjectedEntity[] = [], tbd: ProjectedEntity[] = [];
  let matched = 0;
  const isAbnormalFilter = Boolean(epistemicSet && epistemicSet.has('drifted') && epistemicSet.has('blind') && !epistemicSet.has('clean') && !epistemicSet.has('unknown'));
  for (const entity of snapshot.entities) {
    const passesEpistemic = !epistemicSet || epistemicSet.has(entity.epistemicState) || (isAbnormalFilter && entity.painIds.some((id) => activePains.has(id)));
    if ((modeSet && !modeSet.has(entity.workMode)) || !passesEpistemic || (query && !matchesSearch(entity, query, spaceNames, peopleNames))) continue;
    matched++;
    if (entity.scheduleState === 'tbd') { tbd.push(entity); continue; }
    if (isFlat) { flatEntities.push(entity); continue; }
    const meta = resolveGroupMeta(entity, viewSpec, spaceNames, peopleNames, activePains);
    let b = buckets.get(meta.groupId);
    if (!b) { b = { id: meta.groupId, label: meta.label, order: meta.order, entities: [] }; buckets.set(meta.groupId, b); }
    b.entities.push(entity);
  }
  const rows: TimelineLayoutRow[] = [];
  let cursorY = 0;
  const pushEntityRows = (entities: readonly ProjectedEntity[], groupId: string | undefined, globalPeakId: string | null, flatMode: boolean) => {
    const ranked = entities.map((entity, idx) => ({ entity, idx, ...scoreAttention(entity, todayDayMs, viewSpec.focusEntityId, mutedPains), isSelf: entity.participants.some((p) => selfIds.has(p.personId)) })).sort((a, b) => b.score - a.score || a.idx - b.idx);
    for (let slot = 0; slot < ranked.length; slot++) {
      const item = ranked[slot], urg = computeUrgency(item.entity, todayDayMs), relCount = relCounts.get(item.entity.id) ?? 0, painText = summarizePrimaryPain(item.entity, activePains);
      const canCrown = focusStrength > 0 && item.score > 0 && (flatMode ? slot === 0 : (viewSpec.groupBy === 'risk' ? item.entity.id === globalPeakId : (slot === 0 && (ranked.length >= 2 || item.entity.id === globalPeakId))));
      const isNear = focusStrength === 0 || (!canCrown && (flatMode ? slot <= 2 : slot <= 1));
      const height = focusStrength === 0 ? 84 : canCrown ? (flatMode ? 108 : 110) : isNear ? (flatMode ? 86 : 88) : (flatMode ? 70 : 68);
      const attentionTier: TimelineAttentionTier = canCrown ? 'peak' : isNear ? 'near' : 'periphery';
      const attentionWeight = focusStrength === 0 || canCrown ? 1 : isNear ? 0.89 : Number(Math.max(0.56, Math.exp(-(slot * slot) / (2 * 1.65 * 1.65))).toFixed(3));
      rows.push(Object.freeze({ rowIndex: rows.length, id: item.entity.id, kind: 'entity', label: item.entity.title, height, topY: cursorY, ...(groupId ? { groupId } : {}), entity: item.entity, attentionTier, attentionWeight, attentionReason: canCrown ? item.reason : undefined, popOut: focusStrength > 0 && !canCrown && !isNear ? item.hasPain : false, isSelfParticipant: item.isSelf, ...urg, relationCount: relCount, ...(painText ? { primaryPainText: painText } : {}) }));
      cursorY += height;
    }
  };
  if (isFlat) pushEntityRows(flatEntities, undefined, null, true);
  else {
    const ordered = [...buckets.values()].sort((a, b) => (a.order !== b.order ? a.order - b.order : a.label.localeCompare(b.label)));
    let globalPeakId: string | null = null, bestGlobalScore = 0;
    for (const b of ordered) for (const e of b.entities) { const s = scoreAttention(e, todayDayMs, viewSpec.focusEntityId, mutedPains).score; if (s > bestGlobalScore) { bestGlobalScore = s; globalPeakId = e.id; } }
    for (const bucket of ordered) {
      const collapsed = Boolean(collapsedGroups[bucket.id]);
      rows.push(Object.freeze({ rowIndex: rows.length, id: bucket.id, kind: 'group', label: bucket.label, height: GROUP_ROW_HEIGHT, topY: cursorY, groupId: bucket.id, collapsed, count: bucket.entities.length, isUnscheduledGroup: false }));
      cursorY += GROUP_ROW_HEIGHT;
      if (!collapsed) pushEntityRows(bucket.entities, bucket.id, globalPeakId, false);
    }
  }
  const prefixY = new Float64Array(rows.length + 1);
  for (let i = 0; i < rows.length; i++) prefixY[i] = rows[i].topY;
  prefixY[rows.length] = cursorY;
  return Object.freeze({ rows: Object.freeze(rows), prefixY, totalHeight: cursorY, totalEntities: snapshot.entities.length, visibleEntities: matched, hiddenByFilterCount: snapshot.entities.length - matched, unscheduledEntities: Object.freeze(tbd) });
}
export function findRowAtY(layout: TimelineLayoutModel, contentY: number): TimelineLayoutRow | null {
  const count = layout.rows.length;
  if (count === 0 || contentY < 0 || contentY >= layout.totalHeight) return null;
  let lo = 0, hi = count - 1;
  while (lo <= hi) { const mid = (lo + hi) >>> 1; if (contentY < layout.prefixY[mid]) hi = mid - 1; else if (contentY >= layout.prefixY[mid + 1]) lo = mid + 1; else return layout.rows[mid]; }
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
export const dateToX = (dateMs: number, camera: TimelineCamera): number => camera.viewportWidth / 2 + ((dateMs - camera.centerDateMs) / MS_PER_DAY) * camera.pxPerDay;
export const xToDateMs = (x: number, camera: TimelineCamera): number => camera.centerDateMs + ((x - camera.viewportWidth / 2) / camera.pxPerDay) * MS_PER_DAY;
export function zoomCameraAtPointer(camera: TimelineCamera, pointerX: number, factor: number): TimelineCamera {
  const nextPxPerDay = Math.max(MIN_PX_PER_DAY, Math.min(MAX_PX_PER_DAY, camera.pxPerDay * (Number.isFinite(factor) && factor > 0 ? factor : 1)));
  return Object.freeze({ ...camera, pxPerDay: nextPxPerDay, centerDateMs: xToDateMs(pointerX, camera) - ((pointerX - camera.viewportWidth / 2) / nextPxPerDay) * MS_PER_DAY });
}
const computeBarTop = (rowHeight: number): number => Math.max(42, Math.floor(rowHeight * 0.48));
function computeBarSpan(entity: ProjectedEntity, camera: TimelineCamera, todayDayMs: number): BarSpan {
  const lod = resolveTimelineLod(camera.pxPerDay), compact = lod === 'month' || lod === 'quarter';
  if (entity.scheduleState === 'tbd') return { x1: 18, x2: 182, kind: 'tbd', days: null };
  const startMs = parseCivilDateMs(entity.startDate), planMs = parseCivilDateMs(entity.currentPlanDate ?? entity.originalPlanDate);
  if (entity.workMode === 'release-train' && planMs !== null) { const cx = dateToX(planMs + MS_PER_DAY * 0.5, camera); return { x1: cx - 14, x2: cx + 14, kind: 'release-train', days: null, anchorX: cx, targetDateMs: planMs }; }
  if (startMs !== null && planMs !== null) { const lo = Math.min(startMs, planMs), hi = Math.max(startMs, planMs), x1 = dateToX(lo, camera); return { x1, x2: Math.max(x1 + 24, dateToX(hi + MS_PER_DAY, camera)), kind: 'duration', days: Math.max(1, Math.round((hi - lo) / MS_PER_DAY) + 1), anchorX: dateToX(planMs + MS_PER_DAY * 0.5, camera), targetDateMs: Math.round((lo + hi) / 2) }; }
  if (planMs !== null) { const anchorX = dateToX(planMs + MS_PER_DAY * 0.5, camera), pillW = compact ? Math.max(24, camera.pxPerDay * 1.6) : Math.min(168, Math.max(126, camera.pxPerDay * 2.2)); return { x1: anchorX + 6 - pillW, x2: anchorX + 6, kind: 'milestone', days: null, anchorX, targetDateMs: planMs }; }
  if (startMs !== null) { const x1 = dateToX(startMs, camera), w = compact ? Math.max(26, camera.pxPerDay * 1.8) : Math.min(176, Math.max(146, camera.pxPerDay * 2.6)); return { x1, x2: x1 + w, kind: 'start-only', days: null, anchorX: x1, targetDateMs: startMs }; }
  const cx = dateToX(todayDayMs + MS_PER_DAY * 0.5, camera), w = compact ? Math.max(28, camera.pxPerDay * 2) : Math.min(168, Math.max(142, camera.pxPerDay * 2.4));
  return { x1: cx - w / 2, x2: cx + w / 2, kind: 'unbounded', days: null, anchorX: cx, targetDateMs: todayDayMs };
}
export function hitTestTimelinePoint(layout: TimelineLayoutModel, snapshot: ProjectedWorkspaceSnapshot, camera: TimelineCamera, x: number, y: number): TimelineHitResult {
  if (y < TIMELINE_HEADER_HEIGHT || y > camera.viewportHeight - Math.max(0, camera.bottomSafePadding)) return { row: null, entity: null };
  const contentY = y - TIMELINE_HEADER_HEIGHT + camera.scrollY, row = findRowAtY(layout, contentY);
  if (!row || row.kind !== 'entity' || !row.entity) return { row, entity: null };
  const barTop = computeBarTop(row.height), barH = Math.min(BAR_H, Math.max(22, row.height - barTop - 3)), localY = contentY - row.topY;
  if (localY < barTop || localY > barTop + barH) return { row, entity: null };
  const todayDayMs = resolveTodayCivil(snapshot.evalTimeMs, snapshot.businessTimeZone).dayMs, span = computeBarSpan(row.entity, camera, todayDayMs);
  if (row.entity.scheduleState !== 'tbd') {
    const offCue = (span.x2 < 8 && x >= 0 && x <= 118) || (span.x1 > camera.viewportWidth - 8 && x >= camera.viewportWidth - 118 && x <= camera.viewportWidth);
    if (offCue) return { row, entity: row.entity, hitKind: 'offscreen-cue', targetDateMs: span.targetDateMs ?? todayDayMs };
  }
  return x >= span.x1 - 8 && x <= span.x2 + 8 ? { row, entity: row.entity, hitKind: 'bar', targetDateMs: span.targetDateMs } : { row, entity: null };
}
function classifyBarState(entity: ProjectedEntity): BarState {
  const st = (entity.displayStatus || entity.portalStatus || '').trim().toLowerCase();
  return PAST_SET.has(st) ? 'past' : entity.advancedByCodeOrCi ? 'next' : ACTIVE_SET.has(st) ? 'active' : NEXT_SET.has(st) ? 'next' : 'future';
}
type CanvasPalette = Readonly<{
  bg: string; headerBg: string; groupWash: string; tbdGroupBg: string; tbdRowBg: string; gridLine: string; headerBorder: string;
  text: string; body: string; muted: string; subtle: string; weekendBg: string; weekendText: string; holidayBg: string; holidayFg: string;
  makeupBg: string; makeupFg: string; freezeInk: string; accent: string; todayPillBg: string; todayLine: string; todayWash: string;
  peakWash: string; rowHover: string; rowSelected: string; staleFill: string; staleStroke: string; danger: string; warning: string; a4: string;
  bars: Readonly<Record<BarState, BarStyle>>;
}>;
const PALETTES: Readonly<Record<'light' | 'dark', CanvasPalette>> = {
  light: {
    bg: '#ffffff', headerBg: '#ffffff', groupWash: 'rgba(244, 246, 249, 0.42)', tbdGroupBg: '#f1f5f9', tbdRowBg: '#f8fafb', gridLine: '#eef2f6', headerBorder: '#dde4ec',
    text: '#111827', body: '#334155', muted: '#526072', subtle: '#94a3b8', weekendBg: '#f4f7fa', weekendText: '#3b6399', holidayBg: '#f3f1fb', holidayFg: '#6b5b9e',
    makeupBg: '#fef9ef', makeupFg: '#a14807', freezeInk: 'rgba(51, 65, 85, 0.05)', accent: '#0b7a6b', todayPillBg: '#0b7a6b', todayLine: 'rgba(11, 122, 107, 0.36)',
    todayWash: 'rgba(11, 122, 107, 0.025)', peakWash: 'rgba(11, 122, 107, 0.038)', rowHover: 'rgba(11, 122, 107, 0.03)', rowSelected: 'rgba(11, 122, 107, 0.065)',
    staleFill: '#edf1f5', staleStroke: '#94a3b8', danger: '#c0392b', warning: '#a14807', a4: '#0b7a6b',
    bars: { past: { fill: '#e3e9ef', stroke: '#cfd8e3', ink: '#334155' }, active: { fill: '#0c7a6b', stroke: '#0b6e60', ink: '#ffffff', topHighlight: 'rgba(255, 255, 255, 0.22)' }, next: { fill: '#e7f5f2', stroke: '#a7d9cf', ink: '#0b7a6b' }, future: { fill: '#ffffff', stroke: '#cbd5e1', ink: '#334155' } }
  },
  dark: {
    bg: '#11151b', headerBg: '#161b22', groupWash: 'rgba(25, 31, 39, 0.48)', tbdGroupBg: '#192029', tbdRowBg: '#141920', gridLine: '#1f2731', headerBorder: '#2d3744',
    text: '#eef3f8', body: '#c3d0dd', muted: '#a0b2c4', subtle: '#8395a8', weekendBg: '#171e27', weekendText: '#8cb4f5', holidayBg: '#221f33', holidayFg: '#b89cf2',
    makeupBg: '#2b2418', makeupFg: '#f0a868', freezeInk: 'rgba(203, 213, 225, 0.05)', accent: '#45c4ab', todayPillBg: '#1f7a6a', todayLine: 'rgba(69, 196, 171, 0.40)',
    todayWash: 'rgba(69, 196, 171, 0.035)', peakWash: 'rgba(69, 196, 171, 0.055)', rowHover: 'rgba(69, 196, 171, 0.05)', rowSelected: 'rgba(69, 196, 171, 0.10)',
    staleFill: '#1e2631', staleStroke: '#556577', danger: '#f2847d', warning: '#f0a868', a4: '#45c4ab',
    bars: { past: { fill: '#26313d', stroke: '#344353', ink: '#c3d0dd' }, active: { fill: '#1f7a6a', stroke: '#2c9381', ink: '#ffffff', topHighlight: 'rgba(255, 255, 255, 0.18)' }, next: { fill: '#183430', stroke: '#2c685d', ink: '#45c4ab' }, future: { fill: '#161b22', stroke: '#3a4858', ink: '#c3d0dd' } }
  }
};
const snap = (v: number): number => Math.floor(v) + 0.5;
const line = (ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, style: string, w = 1): void => { ctx.strokeStyle = style; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); };
const tracePill = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void => { const rad = Math.min(r, w / 2, h / 2); ctx.beginPath(); ctx.moveTo(x + rad, y); ctx.lineTo(x + w - rad, y); ctx.arcTo(x + w, y, x + w, y + rad, rad); ctx.lineTo(x + w, y + h - rad); ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad); ctx.lineTo(x + rad, y + h); ctx.arcTo(x, y + h, x, y + h - rad, rad); ctx.lineTo(x, y + rad); ctx.arcTo(x, y, x + rad, y, rad); ctx.closePath(); };
const traceChamfer = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void => { const c = Math.min(8, h / 2, w / 3); ctx.beginPath(); ctx.moveTo(x + c, y); ctx.lineTo(x + w - c, y); ctx.lineTo(x + w, y + h / 2); ctx.lineTo(x + w - c, y + h); ctx.lineTo(x + c, y + h); ctx.lineTo(x, y + h / 2); ctx.closePath(); };
const drawDiamond = (ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, fill: string, stroke: string): void => { ctx.save(); ctx.beginPath(); ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r, cy); ctx.lineTo(cx, cy + r); ctx.lineTo(cx - r, cy); ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = stroke; ctx.lineWidth = 1.5; ctx.stroke(); ctx.restore(); };
const drawFreezeHatch = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, ink: string): void => { ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); ctx.strokeStyle = ink; ctx.lineWidth = 3.5; for (let dx = -h; dx < w + h; dx += 11) { ctx.beginPath(); ctx.moveTo(x + dx, y + h); ctx.lineTo(x + dx + h, y); ctx.stroke(); } ctx.restore(); };
const resolveDayWash = (facet: CalendarDayFacet | undefined, dow: number, pal: CanvasPalette): string | null =>
  facet?.workStatus === 'statutory-holiday' ? pal.holidayBg : facet?.workStatus === 'makeup-workday' ? pal.makeupBg : (facet ? facet.workStatus === 'weekend' : (dow === 0 || dow === 6)) ? pal.weekendBg : null;
const formatMd = (d: CivilDate | null | undefined): string => (d ? d.slice(5).replace('-', '/') : '');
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
  const buildBarLabel = (entity: ProjectedEntity, state: BarState, span: BarSpan): string => {
    const pfx = state === 'past' ? '✓ ' : '', st = statusTextOf(entity.displayStatus || entity.portalStatus || entity.title);
    return span.kind === 'tbd' ? `未排期 · ${st}` : span.kind === 'duration' && span.days !== null ? `${pfx}${st} · ${span.days}天`
      : span.kind === 'milestone' ? `${pfx}${st} · ${formatMd(entity.currentPlanDate ?? entity.originalPlanDate)}`
      : span.kind === 'start-only' ? `${pfx}${st} · 起 ${formatMd(entity.startDate)}` : span.kind === 'unbounded' ? `${pfx}${st} · 持续跟踪` : `${pfx}${entity.title}`;
  };

  const render: TimelineCanvasRenderer['render'] = (layout, snapshot, viewSpec, camera, themeMode, selectedId, hoveredId) => {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rawDpr = canvas.ownerDocument?.defaultView?.devicePixelRatio ?? (typeof window !== 'undefined' ? window.devicePixelRatio : 1);
    const dpr = Math.max(1, Math.min(3, rawDpr || 1)), cssW = Math.max(1, Math.floor(camera.viewportWidth)), cssH = Math.max(1, Math.floor(camera.viewportHeight)), targetW = Math.round(cssW * dpr), targetH = Math.round(cssH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) { canvas.width = targetW; canvas.height = targetH; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const pal = PALETTES[themeMode], activeLayers = new Set(viewSpec.activeLayers), lod = resolveTimelineLod(camera.pxPerDay), bodyBottom = Math.max(TIMELINE_HEADER_HEIGHT, cssH - Math.max(0, camera.bottomSafePadding));
    const showDelivery = activeLayers.has('delivery'), showCode = activeLayers.has('code'), showCi = activeLayers.has('ci'), showCalendar = activeLayers.has('calendar'), showPain = activeLayers.has('pain'), showPersonal = activeLayers.has('personal');
    const labelFont = `500 12.5px ${FONT_FAM}`, activeFont = `600 12.5px ${FONT_FAM}`, dayFont = `500 13px ${FONT_FAM}`, dayBoldFont = `600 13px ${FONT_FAM}`, subFont = `500 11px ${FONT_FAM}`, subBoldFont = `600 11px ${FONT_FAM}`;
    ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, cssW, cssH);

    const cached = getSnapshotCache(snapshot), hasCal = cached.calMap.size > 0, tz = snapshot.businessTimeZone || 'Asia/Shanghai';
    const minDayMs = Math.floor(xToDateMs(0, camera) / MS_PER_DAY) * MS_PER_DAY - MS_PER_DAY, maxDayMs = Math.ceil(xToDateMs(cssW, camera) / MS_PER_DAY) * MS_PER_DAY + MS_PER_DAY;
    const { dayMs: todayDayMs, month: todayMonth, dateNum: todayDateNum } = resolveTodayCivil(snapshot.evalTimeMs, tz);
    const todayX = dateToX(todayDayMs + MS_PER_DAY * 0.5, camera);
    for (let dayMs = minDayMs; dayMs <= maxDayMs; dayMs += MS_PER_DAY) {
      scratchDate.setTime(dayMs);
      const dow = scratchDate.getUTCDay(), facet = hasCal && dayMs >= cached.minCalMs && dayMs <= cached.maxCalMs ? cached.calMap.get(formatScratchCivil()) : undefined;
      const x = dateToX(dayMs, camera), w = Math.max(1, camera.pxPerDay);
      if (showCalendar) {
        const wash = dayMs === todayDayMs ? pal.todayWash : resolveDayWash(facet, dow, pal);
        if (wash) { ctx.fillStyle = wash; ctx.fillRect(x, TIMELINE_HEADER_HEIGHT, w, cssH - TIMELINE_HEADER_HEIGHT); }
        if (facet?.releaseStatus === 'freeze') drawFreezeHatch(ctx, x, TIMELINE_HEADER_HEIGHT, w, cssH - TIMELINE_HEADER_HEIGHT, pal.freezeInk);
      }
      if (lod === 'day' || (lod === 'week' && dow === 1) || (lod === 'month' && scratchDate.getUTCDate() === 1)) line(ctx, snap(x), TIMELINE_HEADER_HEIGHT, snap(x), cssH, pal.gridLine);
    }
    const activePains = cached.activePains, highlights = new Set(viewSpec.highlightEntityIds ?? []);
    const isFlatMap = viewSpec.groupBy === 'flat', rowLine = isFlatMap ? (themeMode === 'dark' ? 'rgba(31, 39, 49, 0.55)' : 'rgba(226, 232, 240, 0.45)') : pal.gridLine;
    const visibleAnchors = (selectedId || hoveredId) && snapshot.relations.length > 0 ? new Map<string, { x: number; y: number }>() : null;
    const { startIndex, endIndex } = getVisibleRowRange(layout, camera.scrollY, bodyBottom - TIMELINE_HEADER_HEIGHT);
    ctx.save(); ctx.beginPath(); ctx.rect(0, TIMELINE_HEADER_HEIGHT, cssW, Math.max(0, bodyBottom - TIMELINE_HEADER_HEIGHT)); ctx.clip();
    if (todayX >= 0 && todayX <= cssW) line(ctx, snap(todayX), TIMELINE_HEADER_HEIGHT, snap(todayX), bodyBottom, pal.todayLine, 1.25);

    for (let i = startIndex; i <= endIndex; i++) {
      const row = layout.rows[i], rowY = TIMELINE_HEADER_HEIGHT + row.topY - camera.scrollY;
      if (row.kind === 'group') {
        ctx.fillStyle = row.isUnscheduledGroup ? pal.tbdGroupBg : pal.groupWash; ctx.fillRect(0, rowY, cssW, row.height);
        if (row.isUnscheduledGroup) line(ctx, 0, snap(rowY), cssW, snap(rowY), pal.headerBorder);
        line(ctx, 0, snap(rowY + row.height - 1), cssW, snap(rowY + row.height - 1), pal.gridLine); continue;
      }
      const entity = row.entity;
      if (!entity) continue;
      const isTbd = entity.scheduleState === 'tbd', isHovered = entity.id === hoveredId, isSelected = entity.id === selectedId || highlights.has(entity.id);
      if (isTbd) { ctx.fillStyle = pal.tbdRowBg; ctx.fillRect(0, rowY, cssW, row.height); }
      if (row.attentionTier === 'peak') { ctx.fillStyle = pal.peakWash; ctx.fillRect(0, rowY, cssW, row.height); ctx.fillStyle = pal.accent; tracePill(ctx, 4, rowY + 10, 3.5, Math.max(8, row.height - 20), 1.75); ctx.fill(); }
      if (entity.id === selectedId || isHovered) { ctx.fillStyle = entity.id === selectedId ? pal.rowSelected : pal.rowHover; ctx.fillRect(0, rowY, cssW, row.height); }
      line(ctx, 0, snap(rowY + row.height - 1), cssW, snap(rowY + row.height - 1), rowLine);

      const span = computeBarSpan(entity, camera, todayDayMs), barTop = computeBarTop(row.height), barY = rowY + barTop;
      const barH = Math.min(BAR_H, Math.max(22, row.height - barTop - 3)), barX = span.x1, barW = Math.max(18, span.x2 - span.x1);
      if (visibleAnchors && !isTbd) visibleAnchors.set(entity.id, { x: span.anchorX ?? (span.x1 + span.x2) / 2, y: barY + barH / 2 });
      const barState = classifyBarState(entity), bStyle = isTbd ? pal.bars.future : pal.bars[barState];
      const baseAlpha = (row.attentionTier === 'periphery' && !row.popOut && !isSelected && !isHovered) ? Math.max(0.62, row.attentionWeight ?? 0.72) : 1;

      ctx.save(); ctx.globalAlpha = showDelivery ? baseAlpha : Math.min(baseAlpha, 0.22);
      if (showDelivery && !isTbd && entity.originalPlanDate && entity.currentPlanDate && entity.originalPlanDate !== entity.currentPlanDate) {
        const origMs = parseCivilDateMs(entity.originalPlanDate);
        if (origMs !== null) {
          const ox = dateToX(origMs + MS_PER_DAY * 0.5, camera), insideBar = ox >= barX && ox <= barX + barW;
          const targetX = insideBar ? (span.anchorX ?? barX + barW) : (ox < barX ? barX : barX + barW), cy = insideBar ? barY - 3 : barY + barH / 2;
          if (Math.abs(targetX - ox) > 4) {
            ctx.save(); ctx.setLineDash([3, 3]); line(ctx, snap(ox), snap(cy), snap(targetX), snap(cy), pal.subtle, 1.25); ctx.restore();
            ctx.save(); ctx.fillStyle = pal.bg; ctx.strokeStyle = pal.subtle; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(ox, cy, 3, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.restore();
          }
        }
      }
      ctx.save();
      ctx.fillStyle = entity.staleSource ? pal.staleFill : bStyle.fill;
      ctx.strokeStyle = isSelected ? pal.accent : (entity.staleSource ? pal.staleStroke : bStyle.stroke);
      ctx.lineWidth = isSelected ? 2 : 1.15;
      if (entity.staleSource) ctx.setLineDash([2, 3]); else if (entity.workMode === 'tech-debt' || span.kind === 'unbounded' || isTbd) ctx.setLineDash([4, 3]);
      if (span.kind === 'release-train') {
        const cx = span.anchorX ?? (span.x1 + span.x2) / 2;
        ctx.beginPath(); ctx.moveTo(snap(cx), rowY + 40); ctx.lineTo(snap(cx), rowY + row.height - 8); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(cx, barY + 2); ctx.lineTo(cx + 13, barY + 10); ctx.lineTo(cx, barY + 18); ctx.closePath(); ctx.fill(); ctx.stroke();
      } else { (entity.workMode === 'incident-or-todo' ? traceChamfer(ctx, barX, barY, barW, barH) : tracePill(ctx, barX, barY, barW, barH, 7)); ctx.fill(); ctx.stroke(); }
      if (!entity.staleSource && span.kind !== 'release-train' && bStyle.topHighlight && entity.workMode !== 'incident-or-todo') { ctx.setLineDash([]); line(ctx, barX + 7, snap(barY + 1), barX + barW - 7, snap(barY + 1), bStyle.topHighlight); }
      ctx.restore();
      if (span.kind === 'milestone' && span.anchorX !== undefined) drawDiamond(ctx, span.anchorX, barY + barH / 2, 4.5, bStyle.fill === pal.bars.active.fill ? pal.bg : pal.accent, bStyle.stroke);

      if (showCode && entity.advancedByCodeOrCi && span.kind !== 'release-train') {
        ctx.save(); ctx.globalAlpha = baseAlpha; tracePill(ctx, barX, barY, barW, barH, 7); ctx.clip(); ctx.fillStyle = pal.a4; ctx.fillRect(barX, barY, 4, barH); ctx.restore();
      }
      if (showCode && entity.claims['vcs.merge']) {
        const mMs = !isTbd ? claimDayMs(entity.claims['vcs.merge'].observedMs, tz) : null;
        const mx = mMs !== null ? dateToX(mMs + MS_PER_DAY * 0.5, camera) : barX + 10;
        if (mx >= 4 && mx <= cssW - 4) {
          ctx.save(); ctx.globalAlpha = baseAlpha; ctx.fillStyle = pal.a4; ctx.strokeStyle = pal.bg; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.arc(mx, mx >= barX && mx <= barX + barW ? barY + barH - 2 : barY + barH / 2, 3.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.restore();
        }
      }
      if (showCi) {
        const ciClaims = [entity.claims['ci.deploy.prod'], entity.claims['ci.deploy.uat'], entity.claims['ci.deploy.sit']].filter((c): c is NonNullable<typeof c> => Boolean(c));
        if (ciClaims.length > 0) {
          const ciFail = ciClaims.some((c) => FAIL_SET.has(c.status.trim().toLowerCase())), ciPass = !ciFail && ciClaims.some((c) => PAST_SET.has(c.status.trim().toLowerCase()));
          ctx.save(); ctx.globalAlpha = baseAlpha; ctx.fillStyle = ciFail ? pal.danger : ciPass ? pal.a4 : pal.warning; ctx.strokeStyle = pal.bg; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.arc(barX + barW - 10, barY + barH - 2, 3.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.restore();
        }
      }
      if (showPersonal && row.isSelfParticipant) { ctx.save(); ctx.globalAlpha = baseAlpha; ctx.fillStyle = pal.accent; ctx.beginPath(); ctx.arc(barX + 8, barY + 3, 2.8, 0, Math.PI * 2); ctx.fill(); ctx.restore(); }
      if (showPain) {
        const entityPains = entity.painIds.map((pid) => activePains.get(pid)).filter((p): p is ProjectedPainAlert => Boolean(p)), hasDanger = entityPains.some((p) => p.severity === 'danger');
        if (hasDanger || entityPains.length > 0 || entity.epistemicState === 'drifted') {
          const painColor = hasDanger ? pal.danger : pal.warning;
          ctx.save(); ctx.globalAlpha = baseAlpha; ctx.strokeStyle = painColor; ctx.lineWidth = 1.6; tracePill(ctx, barX - 2, barY - 2, barW + 4, barH + 4, 8); ctx.stroke();
          ctx.fillStyle = painColor; ctx.beginPath(); ctx.arc(barX + barW - 2, barY + 2, 3.5, 0, Math.PI * 2); ctx.fill(); ctx.restore();
        }
      }

      const barFont = barState === 'active' && !isTbd ? activeFont : labelFont, rawLabel = buildBarLabel(entity, barState, span);
      ctx.textBaseline = 'middle';
      if (span.kind === 'release-train' || barW < 58) {
        const outX = span.x2 + 8, clipped = truncateCjk(ctx, labelFont, `${barState === 'past' ? '✓ ' : ''}${entity.title}${span.days !== null ? ` ${span.days}天` : ''}`, Math.max(0, cssW - outX - 10));
        if (clipped) { ctx.textAlign = 'left'; ctx.font = labelFont; ctx.fillStyle = entity.staleSource ? pal.muted : pal.body; ctx.fillText(clipped, outX, barY + barH / 2); }
      } else {
        const padL = (showCode && entity.advancedByCodeOrCi) || entity.workMode === 'incident-or-todo' ? 12 : 10, padR = span.kind === 'milestone' ? 14 : 10;
        const visL = Math.max(0, barX), visR = Math.min(cssW, barX + barW), visW = visR - visL, boxL = visW >= 68 ? visL : barX, boxW = visW >= 68 ? visW : barW;
        const text = truncateCjk(ctx, barFont, rawLabel, Math.max(0, boxW - padL - padR));
        if (text) { ctx.textAlign = 'center'; ctx.font = barFont; ctx.fillStyle = entity.staleSource ? pal.muted : bStyle.ink; ctx.fillText(text, boxL + padL + (boxW - padL - padR) / 2, barY + barH / 2); }
      }
      if (!isTbd && (span.x2 < 8 || span.x1 > cssW - 8)) {
        const offLeft = span.x2 < 8, md = formatMd(entity.currentPlanDate ?? entity.originalPlanDate ?? entity.startDate);
        const cueLabel = offLeft ? (md ? `← 计划 ${md}` : '← 较早排期') : (md ? `计划 ${md} →` : '后续排期 →');
        const cueW = Math.min(108, Math.max(72, Math.ceil(measureCached(ctx, subFont, cueLabel)) + 16)), cueX = offLeft ? 10 : Math.max(10, cssW - cueW - 10);
        ctx.save(); ctx.globalAlpha = baseAlpha; ctx.fillStyle = pal.bars.future.fill; ctx.strokeStyle = isSelected || isHovered ? pal.accent : pal.headerBorder; ctx.lineWidth = 1;
        tracePill(ctx, cueX, barY + 2, cueW, Math.max(18, barH - 4), 6); ctx.fill(); ctx.stroke();
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = subFont; ctx.fillStyle = isSelected || isHovered ? pal.accent : pal.muted; ctx.fillText(cueLabel, cueX + cueW / 2, barY + barH / 2); ctx.restore();
      }
      ctx.restore();
    }
    if (visibleAnchors && visibleAnchors.size > 1) {
      const arcFocus = (hoveredId && hoveredId !== selectedId ? [hoveredId, selectedId] : [selectedId ?? hoveredId]).find((id) => id && visibleAnchors.has(id) && snapshot.relations.some((r) => (r.fromId === id && visibleAnchors.has(r.toId)) || (r.toId === id && visibleAnchors.has(r.fromId))));
      if (arcFocus) {
        const src = visibleAnchors.get(arcFocus)!, seen = new Set<string>();
        ctx.save(); ctx.strokeStyle = themeMode === 'dark' ? 'rgba(69, 196, 171, 0.48)' : 'rgba(11, 122, 107, 0.42)'; ctx.fillStyle = pal.accent; ctx.lineWidth = 1.5;
        for (const r of snapshot.relations) {
          const peerId = r.fromId === arcFocus ? r.toId : r.toId === arcFocus ? r.fromId : null, dst = peerId && peerId !== arcFocus && !seen.has(peerId) ? visibleAnchors.get(peerId) : undefined;
          if (!peerId || !dst) continue;
          seen.add(peerId);
          const dx = dst.x - src.x, dy = dst.y - src.y, bow = Math.min(54, Math.max(24, Math.abs(dy) * 0.25)), dir = src.x > cssW * 0.68 ? -1 : 1;
          ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(src.x, src.y);
          if (Math.abs(dx) > 28) ctx.bezierCurveTo(src.x + dx * 0.36, src.y, dst.x - dx * 0.36, dst.y, dst.x, dst.y);
          else ctx.bezierCurveTo(src.x + dir * bow, src.y + dy * 0.2, dst.x + dir * bow, dst.y - dy * 0.2, dst.x, dst.y);
          ctx.stroke(); ctx.setLineDash([]);
          ctx.beginPath(); ctx.arc(src.x, src.y, 3, 0, Math.PI * 2); ctx.moveTo(dst.x + 3, dst.y); ctx.arc(dst.x, dst.y, 3, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
      }
    }
    ctx.restore();

    ctx.fillStyle = pal.headerBg; ctx.fillRect(0, 0, cssW, TIMELINE_HEADER_HEIGHT);
    const cornerW = cssW >= 260 ? HEADER_CORNER_W : 0;
    ctx.save(); ctx.beginPath(); ctx.rect(cornerW, 0, Math.max(0, cssW - cornerW), TIMELINE_HEADER_HEIGHT - 1); ctx.clip();
    ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    for (let dayMs = minDayMs; dayMs <= maxDayMs; dayMs += MS_PER_DAY) {
      scratchDate.setTime(dayMs);
      const dow = scratchDate.getUTCDay(), dayNum = scratchDate.getUTCDate(), monthNum = scratchDate.getUTCMonth() + 1;
      const facet = hasCal && dayMs >= cached.minCalMs && dayMs <= cached.maxCalMs ? cached.calMap.get(formatScratchCivil()) : undefined;
      const x = dateToX(dayMs, camera), w = Math.max(1, camera.pxPerDay), cx = x + w / 2, wash = showCalendar ? resolveDayWash(facet, dow, pal) : null;
      if (wash) { ctx.fillStyle = wash; ctx.fillRect(x, 0, w, TIMELINE_HEADER_HEIGHT - 1); }
      if (lod === 'day') {
        if (dayMs === todayDayMs) {
          const pillW = Math.min(48, Math.max(40, w - 4));
          ctx.fillStyle = pal.todayPillBg; tracePill(ctx, cx - pillW / 2, 8, pillW, 22, 6); ctx.fill();
          ctx.font = subBoldFont; ctx.fillStyle = '#ffffff'; ctx.fillText(`${monthNum}/${dayNum}`, cx, 19); ctx.fillStyle = pal.accent; ctx.fillText('今天', cx, 41);
        } else {
          const isH = showCalendar && facet?.workStatus === 'statutory-holiday', isM = showCalendar && facet?.workStatus === 'makeup-workday';
          const isW = showCalendar && (facet ? facet.workStatus === 'weekend' : (dow === 0 || dow === 6));
          ctx.font = dow === 1 || dayNum === 1 ? dayBoldFont : dayFont; ctx.fillStyle = isH ? pal.holidayFg : isM ? pal.makeupFg : isW ? pal.weekendText : pal.text;
          ctx.fillText(dayNum === 1 ? `${monthNum}/1` : String(dayNum).padStart(2, '0'), cx, 19);
          ctx.font = isH || isM ? subBoldFont : subFont; ctx.fillStyle = isH ? pal.holidayFg : isM ? pal.makeupFg : isW ? pal.weekendText : pal.muted;
          ctx.fillText(isH ? '休' : isM ? '班' : WEEKDAYS[dow], cx, 41);
        }
      } else {
        ctx.textAlign = 'left';
        const nearTop = todayX >= cornerW && todayX <= cssW && Math.abs(x - todayX) < 58, nearSub = todayX >= cornerW && todayX <= cssW && Math.abs(x - todayX) < 44;
        if (dayNum === 1 && !nearTop) { ctx.font = subBoldFont; ctx.fillStyle = pal.text; ctx.fillText(`${scratchDate.getUTCFullYear()}-${String(monthNum).padStart(2, '0')}`, x + 4, 16); }
        if (lod === 'week' && dow === 1 && !nearSub) { ctx.font = subFont; ctx.fillStyle = pal.muted; ctx.fillText(`${monthNum}/${dayNum}`, x + 4, 41); }
        else if (lod === 'quarter' && dayNum === 1 && (monthNum - 1) % 3 === 0 && !nearSub) { ctx.font = subFont; ctx.fillStyle = pal.muted; ctx.fillText(`Q${Math.floor((monthNum - 1) / 3) + 1}`, x + 4, 41); }
        if (showCalendar && camera.pxPerDay >= 15 && !nearSub && (facet?.workStatus === 'makeup-workday' || facet?.workStatus === 'statutory-holiday')) {
          ctx.font = subBoldFont; ctx.fillStyle = facet.workStatus === 'makeup-workday' ? pal.makeupFg : pal.holidayFg; ctx.fillText(facet.workStatus === 'makeup-workday' ? '班' : '休', x + 3, 41);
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
      scratchDate.setTime(Number.isFinite(camera.centerDateMs) ? camera.centerDateMs : todayDayMs);
      ctx.fillStyle = pal.headerBg; ctx.fillRect(0, 0, cornerW, TIMELINE_HEADER_HEIGHT - 1); line(ctx, snap(cornerW), 8, snap(cornerW), TIMELINE_HEADER_HEIGHT - 9, pal.gridLine);
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = dayBoldFont; ctx.fillStyle = pal.text; ctx.fillText(`${scratchDate.getUTCFullYear()}年 ${scratchDate.getUTCMonth() + 1}月`, 18, 19);
      ctx.font = subFont; ctx.fillStyle = pal.muted; ctx.fillText(`今天 ${todayMonth}/${todayDateNum}`, 18, 41);
    }
    ctx.textAlign = 'left'; line(ctx, 0, snap(TIMELINE_HEADER_HEIGHT - 1), cssW, snap(TIMELINE_HEADER_HEIGHT - 1), pal.headerBorder);
  };
  return Object.freeze({ render, destroy: () => { measureCache.clear(); } });
}
