import type { CalendarDayFacet, CivilDate, ProjectedEntity, ProjectedPainAlert, ProjectedWorkspaceSnapshot, ViewSpecV2, ViewZoomPreset } from '@worknerve/contracts/kernel';
/** Layer 4 Track A: Pure-TS Canvas 2D Spatial Timeline Engine (ADR-0008 v2). Truthful bars, 6 layers, deterministic attention. */
export const MS_PER_DAY = 86_400_000, TIMELINE_HEADER_HEIGHT = 56, GROUP_ROW_HEIGHT = 32, ENTITY_ROW_HEIGHT = 84, MIN_PX_PER_DAY = 3, MAX_PX_PER_DAY = 220;
const HEADER_CORNER_W = 136, BAR_H = 25, MAX_MEASURE_CACHE = 2000;
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const, FONT_FAM = "'Segoe UI','Microsoft YaHei UI','PingFang SC',-apple-system,sans-serif";
const STATUS_LABELS: Readonly<Record<string, string>> = {
  developing: '开发中', testing: '测试中', 'in-progress': '进行中', in_progress: '进行中', verifying: '验收中', reviewing: '评审中', implementing: '实施中', active: '进行中',
  released: '已完成', done: '已完成', closed: '已完成', completed: '已完成', verified: '已完成', success: '已完成', passed: '已完成', finished: '已完成', merged: '已合入',
  'code-merged': '已合入', code_merged: '已合入', failed: '构建失败', failure: '构建失败', blocked: '已阻塞', running: '运行中', ready: '待验收', upcoming: '下一步', next: '下一步',
  queued: '排队中', planned: '待处理', backlog: '待处理', open: '待处理', todo: '待处理', unknown: '未知'
};
export type TimelineRowKind = 'group' | 'entity'; export type TimelineAttentionTier = 'peak' | 'near' | 'periphery'; export type TimelineUrgencyTone = 'overdue' | 'today' | 'soon' | 'normal';
export type TimelineLayoutRow = Readonly<{ rowIndex: number; id: string; kind: TimelineRowKind; label: string; height: number; topY: number; groupId?: string; entity?: ProjectedEntity; collapsed?: boolean; count?: number; isUnscheduledGroup?: boolean; attentionTier?: TimelineAttentionTier; attentionWeight?: number; attentionReason?: string; popOut?: boolean; isSelfParticipant?: boolean; urgencyLabel?: string; urgencyTone?: TimelineUrgencyTone; relationCount?: number; primaryPainText?: string; primaryPainSeverity?: 'danger' | 'warning' }>;
export type TimelineLayoutModel = Readonly<{ rows: readonly TimelineLayoutRow[]; prefixY: Float64Array; totalHeight: number; totalEntities: number; visibleEntities: number; hiddenByFilterCount: number; unscheduledEntities: readonly ProjectedEntity[] }>;
export type TimelineCamera = Readonly<{ centerDateMs: number; pxPerDay: number; scrollY: number; viewportWidth: number; viewportHeight: number; bottomSafePadding: number }>;
export type TimelineHitResult = Readonly<{ row: TimelineLayoutRow | null; entity: ProjectedEntity | null; hitKind?: 'bar' | 'offscreen-cue'; targetDateMs?: number }>;
export type TimelineCanvasRenderer = Readonly<{ render: (layout: TimelineLayoutModel, snapshot: ProjectedWorkspaceSnapshot, viewSpec: ViewSpecV2, camera: TimelineCamera, themeMode: 'dark' | 'light', selectedId: string | null, hoveredId: string | null) => void; destroy: () => void }>;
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
export const resolveTimelineLod = (pxPerDay: number): ViewZoomPreset => (pxPerDay >= 38 ? 'day' : pxPerDay >= 13 ? 'week' : pxPerDay >= 5.8 ? 'month' : 'quarter');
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
function summarizePrimaryPain(entity: ProjectedEntity, activePains: ReadonlyMap<string, ProjectedPainAlert>): { primaryPainText?: string; primaryPainSeverity?: 'danger' | 'warning' } {
  let primary: ProjectedPainAlert | undefined;
  for (const pid of entity.painIds) { const p = activePains.get(pid); if (p && (!primary || (primary.severity !== 'danger' && p.severity === 'danger'))) primary = p; }
  if (!primary) return {};
  const sev = primary.severity;
  if (primary.kind === 'ci-failure') { const sig = `${primary.painId} ${primary.summary}`; return { primaryPainText: /prod/i.test(sig) ? '生产发布失败' : /uat/i.test(sig) ? '预发环境发布失败' : /sit/i.test(sig) ? '测试环境发布失败' : '构建发布失败', primaryPainSeverity: sev }; }
  if (PAIN_LABELS[primary.kind]) return { primaryPainText: PAIN_LABELS[primary.kind], primaryPainSeverity: sev };
  const clean = primary.summary.replace(/\s*\([^)]*\)/g, '').trim();
  return { primaryPainText: clean.length > 18 ? `${clean.slice(0, 17)}…` : clean, primaryPainSeverity: sev };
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
      const item = ranked[slot], urg = computeUrgency(item.entity, todayDayMs), relCount = relCounts.get(item.entity.id) ?? 0, painMeta = summarizePrimaryPain(item.entity, activePains);
      const canCrown = focusStrength > 0 && item.score > 0 && (flatMode ? slot === 0 : (viewSpec.groupBy === 'risk' ? item.entity.id === globalPeakId : (slot === 0 && (ranked.length >= 2 || item.entity.id === globalPeakId))));
      const isNear = focusStrength === 0 || (!canCrown && (flatMode ? slot <= 2 : slot <= 1));
      const height = focusStrength === 0 ? (effectiveZoom === 'month' ? 62 : 56) : canCrown ? 96 : isNear ? 84 : 76;
      const attentionTier: TimelineAttentionTier = canCrown ? 'peak' : isNear ? 'near' : 'periphery';
      const attentionWeight = focusStrength === 0 || canCrown ? 1 : isNear ? 0.91 : Number(Math.max(0.66, Math.exp(-(slot * slot) / (2 * 1.9 * 1.9))).toFixed(3));
      rows.push(Object.freeze({ rowIndex: rows.length, id: item.entity.id, kind: 'entity', label: item.entity.title, height, topY: cursorY, ...(groupId ? { groupId } : {}), entity: item.entity, attentionTier, attentionWeight, attentionReason: canCrown ? item.reason : undefined, popOut: focusStrength > 0 && !canCrown && !isNear ? item.hasPain : false, isSelfParticipant: item.isSelf, ...urg, relationCount: relCount, ...painMeta }));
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
  for (let lo = 0, hi = count - 1; lo <= hi;) { const mid = (lo + hi) >>> 1; if (contentY < layout.prefixY[mid]) hi = mid - 1; else if (contentY >= layout.prefixY[mid + 1]) lo = mid + 1; else return layout.rows[mid]; }
  return null;
}
export function getVisibleRowRange(layout: TimelineLayoutModel, scrollY: number, viewportHeight: number): { startIndex: number; endIndex: number } {
  const count = layout.rows.length, topY = Math.max(0, scrollY), bottomY = scrollY + viewportHeight;
  if (count === 0 || viewportHeight <= 0 || bottomY <= 0 || topY >= layout.totalHeight) return { startIndex: 0, endIndex: -1 };
  let startIndex = count;
  for (let lo = 0, hi = count - 1; lo <= hi;) { const mid = (lo + hi) >>> 1; if (layout.prefixY[mid + 1] > topY) { startIndex = mid; hi = mid - 1; } else lo = mid + 1; }
  let endIndex = startIndex - 1;
  for (let lo = startIndex, hi = count - 1; lo <= hi;) { const mid = (lo + hi) >>> 1; if (layout.prefixY[mid] < bottomY) { endIndex = mid; lo = mid + 1; } else hi = mid - 1; }
  return { startIndex, endIndex };
}
export const dateToX = (dateMs: number, camera: TimelineCamera): number => camera.viewportWidth / 2 + ((dateMs - camera.centerDateMs) / MS_PER_DAY) * camera.pxPerDay;
export const xToDateMs = (x: number, camera: TimelineCamera): number => camera.centerDateMs + ((x - camera.viewportWidth / 2) / camera.pxPerDay) * MS_PER_DAY;
export function zoomCameraAtPointer(camera: TimelineCamera, pointerX: number, factor: number): TimelineCamera {
  const nextPxPerDay = Math.max(MIN_PX_PER_DAY, Math.min(MAX_PX_PER_DAY, camera.pxPerDay * (Number.isFinite(factor) && factor > 0 ? factor : 1)));
  return Object.freeze({ ...camera, pxPerDay: nextPxPerDay, centerDateMs: xToDateMs(pointerX, camera) - ((pointerX - camera.viewportWidth / 2) / nextPxPerDay) * MS_PER_DAY });
}
const computeBarTop = (rowHeight: number): number => (rowHeight <= 64 ? Math.max(30, rowHeight - 27) : Math.max(36, Math.round(rowHeight * 0.48)));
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
  const barTop = computeBarTop(row.height), barH = Math.min(BAR_H, Math.max(20, row.height - barTop - 3)), localY = contentY - row.topY;
  if (localY < barTop || localY > barTop + barH) return { row, entity: null };
  const todayDayMs = resolveTodayCivil(snapshot.evalTimeMs, snapshot.businessTimeZone).dayMs, span = computeBarSpan(row.entity, camera, todayDayMs);
  if (row.entity.scheduleState !== 'tbd') {
    const offLeft = span.x2 < 8, offRight = span.x1 > camera.viewportWidth - 8 || (span.kind !== 'release-train' && span.x2 - span.x1 >= 58 && span.x2 > camera.viewportWidth && camera.viewportWidth - Math.max(0, span.x1) < 36);
    if ((offLeft && x >= 0 && x <= 118) || (offRight && x >= camera.viewportWidth - 118 && x <= camera.viewportWidth)) return { row, entity: row.entity, hitKind: 'offscreen-cue', targetDateMs: span.targetDateMs ?? todayDayMs };
  }
  return x >= span.x1 - 8 && x <= span.x2 + 8 ? { row, entity: row.entity, hitKind: 'bar', targetDateMs: span.targetDateMs } : { row, entity: null };
}
function classifyBarState(entity: ProjectedEntity): BarState {
  const st = (entity.displayStatus || entity.portalStatus || '').trim().toLowerCase();
  return PAST_SET.has(st) ? 'past' : entity.advancedByCodeOrCi ? 'next' : ACTIVE_SET.has(st) ? 'active' : NEXT_SET.has(st) ? 'next' : 'future';
}
type CanvasPalette = Readonly<{ bg: string; headerBg: string; headerFade0: string; groupWash: string; tbdGroupBg: string; tbdRowBg: string; gridLine: string; rowLine: string; laneLine: string; headerBorder: string; railFill: string; railStroke: string; diamondSlate: string; text: string; body: string; muted: string; subtle: string; weekendBg: string; weekendText: string; holidayBg: string; holidayFg: string; makeupBg: string; makeupFg: string; freezeInk: string; accent: string; todayPillBg: string; todayLine: string; todayWash: string; rowHover: string; rowSelected: string; staleFill: string; staleStroke: string; danger: string; warning: string; a4: string; bars: Readonly<Record<BarState, BarStyle>> }>;
const PALETTES: Readonly<Record<'light' | 'dark', CanvasPalette>> = {
  light: {
    bg: '#ffffff', headerBg: '#ffffff', headerFade0: 'rgba(255, 255, 255, 0)', groupWash: 'rgba(246, 248, 252, 0.65)', tbdGroupBg: '#f1f5f9', tbdRowBg: '#f8fafc',
    gridLine: 'rgba(15, 23, 42, 0.045)', rowLine: 'rgba(15, 23, 42, 0.038)', laneLine: 'rgba(15, 23, 42, 0.045)', headerBorder: '#e2e8f0',
    railFill: 'rgba(15, 23, 42, 0.06)', railStroke: 'rgba(15, 23, 42, 0.13)', diamondSlate: '#64748b',
    text: '#0f172a', body: '#334155', muted: '#526072', subtle: '#94a3b8', weekendBg: '#f6f8fc', weekendText: '#3b6399', holidayBg: '#f5f2fd', holidayFg: '#6b5b9e',
    makeupBg: '#fdf9ee', makeupFg: '#a14807', freezeInk: 'rgba(51, 65, 85, 0.048)', accent: '#0b7a6b', todayPillBg: '#0b7a6b', todayLine: 'rgba(11, 122, 107, 0.36)',
    todayWash: 'rgba(11, 122, 107, 0.022)', rowHover: 'rgba(11, 122, 107, 0.026)', rowSelected: 'rgba(11, 122, 107, 0.058)',
    staleFill: '#edf1f5', staleStroke: '#94a3b8', danger: '#c0392b', warning: '#a14807', a4: '#0b7a6b',
    bars: { past: { fill: '#e3e9ef', stroke: '#cfd8e3', ink: '#334155' }, active: { fill: '#0c7a6b', stroke: '#0a695c', ink: '#ffffff', topHighlight: 'rgba(255, 255, 255, 0.22)' }, next: { fill: '#e7f5f2', stroke: '#a7d9cf', ink: '#0b7a6b' }, future: { fill: '#ffffff', stroke: '#cbd5e1', ink: '#334155' } }
  },
  dark: {
    bg: '#0f1318', headerBg: '#141920', headerFade0: 'rgba(20, 25, 32, 0)', groupWash: 'rgba(20, 25, 32, 0.62)', tbdGroupBg: '#171d26', tbdRowBg: '#12171e',
    gridLine: 'rgba(255, 255, 255, 0.045)', rowLine: 'rgba(255, 255, 255, 0.04)', laneLine: 'rgba(255, 255, 255, 0.045)', headerBorder: 'rgba(255, 255, 255, 0.08)',
    railFill: 'rgba(148, 163, 184, 0.12)', railStroke: 'rgba(148, 163, 184, 0.22)', diamondSlate: '#94a3b8',
    text: '#f1f5f9', body: '#cbd5e1', muted: '#94a3b8', subtle: '#64748b', weekendBg: 'rgba(255, 255, 255, 0.022)', weekendText: '#93c5fd', holidayBg: 'rgba(167, 139, 250, 0.068)', holidayFg: '#c4b5fd',
    makeupBg: 'rgba(245, 158, 11, 0.075)', makeupFg: '#fbbf24', freezeInk: 'rgba(203, 213, 225, 0.045)', accent: '#45c4ab', todayPillBg: '#1f7a6a', todayLine: 'rgba(45, 212, 191, 0.36)',
    todayWash: 'rgba(45, 212, 191, 0.032)', rowHover: 'rgba(45, 212, 191, 0.045)', rowSelected: 'rgba(45, 212, 191, 0.09)',
    staleFill: '#1c2430', staleStroke: '#475569', danger: '#f87171', warning: '#fbbf24', a4: '#45c4ab',
    bars: { past: { fill: '#1e2733', stroke: '#2d3a4b', ink: '#cbd5e1' }, active: { fill: '#1f7a6a', stroke: '#2c8c7b', ink: '#ffffff', topHighlight: 'rgba(255, 255, 255, 0.18)' }, next: { fill: '#132f2c', stroke: '#236358', ink: '#5eead4' }, future: { fill: '#141920', stroke: '#334155', ink: '#cbd5e1' } }
  }
};
const snap = (v: number): number => Math.floor(v) + 0.5;
const line = (ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, style: string | CanvasGradient, w = 1): void => { ctx.strokeStyle = style; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); };
const hFade = (ctx: CanvasRenderingContext2D, x0: number, x1: number, c0: string, c1: string): CanvasGradient => { const g = ctx.createLinearGradient(x0, 0, x1, 0); g.addColorStop(0, c0); g.addColorStop(1, c1); return g; };
const tracePill = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void => { const rad = Math.min(r, w / 2, h / 2); ctx.beginPath(); ctx.moveTo(x + rad, y); ctx.lineTo(x + w - rad, y); ctx.arcTo(x + w, y, x + w, y + rad, rad); ctx.lineTo(x + w, y + h - rad); ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad); ctx.lineTo(x + rad, y + h); ctx.arcTo(x, y + h, x, y + h - rad, rad); ctx.lineTo(x, y + rad); ctx.arcTo(x, y, x + rad, y, rad); ctx.closePath(); };
const traceChamfer = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void => { const c = Math.min(8, h / 2, w / 3); ctx.beginPath(); ctx.moveTo(x + c, y); ctx.lineTo(x + w - c, y); ctx.lineTo(x + w, y + h / 2); ctx.lineTo(x + w - c, y + h); ctx.lineTo(x + c, y + h); ctx.lineTo(x, y + h / 2); ctx.closePath(); };
const drawDiamond = (ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, fill: string, stroke: string): void => { ctx.save(); ctx.beginPath(); ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r, cy); ctx.lineTo(cx, cy + r); ctx.lineTo(cx - r, cy); ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = stroke; ctx.lineWidth = 1.5; ctx.stroke(); ctx.restore(); };
const drawFreezeHatch = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, ink: string): void => { ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); ctx.strokeStyle = ink; ctx.lineWidth = 3.5; for (let dx = -h; dx < w + h; dx += 11) { ctx.beginPath(); ctx.moveTo(x + dx, y + h); ctx.lineTo(x + dx + h, y); ctx.stroke(); } ctx.restore(); };
const resolveDayWash = (facet: CalendarDayFacet | undefined, dow: number, pal: CanvasPalette): string | null =>
  facet?.workStatus === 'statutory-holiday' ? pal.holidayBg : facet?.workStatus === 'makeup-workday' ? pal.makeupBg : (facet ? facet.workStatus === 'weekend' : (dow === 0 || dow === 6)) ? pal.weekendBg : null;
const formatMd = (d: CivilDate | null | undefined): string => (d ? d.slice(5).replace('-', '/') : '');
type HistoryEvent = Readonly<{ dayMs: number; layer: 'ci' | 'code' | 'delivery'; tone: 'fail' | 'pass' | 'slate'; prio: number }>;
type SnapshotRenderCache = Readonly<{ calMap: Map<CivilDate, CalendarDayFacet>; minCalMs: number; maxCalMs: number; historyByEntity: Map<string, readonly HistoryEvent[]> }>;
const CI_FACETS = ['ci.deploy.sit', 'ci.deploy.uat', 'ci.deploy.prod'] as const;
const scratchEvents: Array<{ dayMs: number; layer: 'ci' | 'code' | 'delivery'; tone: 'fail' | 'pass' | 'slate'; prio: number }> = [];

function collectEntityHistory(entity: ProjectedEntity, tz: string): readonly HistoryEvent[] {
  const out: HistoryEvent[] = [];
  for (const facet of CI_FACETS) {
    const c = entity.claims[facet], dayMs = c ? claimDayMs(c.observedMs, tz) : null;
    if (c && dayMs !== null) { const st = c.status.trim().toLowerCase(), tone = FAIL_SET.has(st) ? 'fail' : PAST_SET.has(st) ? 'pass' : 'slate'; out.push({ dayMs, layer: 'ci', tone, prio: tone === 'fail' ? 3 : tone === 'pass' ? 2 : 1 }); }
  }
  const merge = entity.claims['vcs.merge'], mergeMs = merge ? claimDayMs(merge.observedMs, tz) : null;
  if (mergeMs !== null) out.push({ dayMs: mergeMs, layer: 'code', tone: 'pass', prio: 2 });
  for (const facet of ['portal.lifecycle', 'human.note'] as const) {
    const c = entity.claims[facet], dayMs = c ? claimDayMs(c.observedMs, tz) : null;
    if (dayMs !== null) out.push({ dayMs, layer: 'delivery', tone: 'slate', prio: 1 });
  }
  for (const rev of entity.scheduleRevisions) {
    const rawMs = Date.parse(rev.revisedAt), dayMs = Number.isFinite(rawMs) ? claimDayMs(rawMs, tz) : null;
    if (dayMs !== null) out.push({ dayMs, layer: 'delivery', tone: 'slate', prio: 1 });
  }
  return out.sort((a, b) => a.dayMs - b.dayMs || b.prio - a.prio);
}

export function createTimelineCanvasRenderer(canvas: HTMLCanvasElement): TimelineCanvasRenderer {
  const measureCache = new Map<string, number>(), snapshotCache = new WeakMap<ProjectedWorkspaceSnapshot, SnapshotRenderCache>();
  const getSnapshotCache = (snapshot: ProjectedWorkspaceSnapshot): SnapshotRenderCache => {
    let hit = snapshotCache.get(snapshot);
    if (hit) return hit;
    const calMap = new Map<CivilDate, CalendarDayFacet>(), historyByEntity = new Map<string, readonly HistoryEvent[]>(), tz = snapshot.businessTimeZone || 'Asia/Shanghai';
    let minCalMs = Infinity, maxCalMs = -Infinity;
    for (const d of snapshot.calendarDays) { calMap.set(d.civilDate, d); const ms = parseCivilDateMs(d.civilDate); if (ms !== null) { if (ms < minCalMs) minCalMs = ms; if (ms > maxCalMs) maxCalMs = ms; } }
    for (const e of snapshot.entities) { const evs = collectEntityHistory(e, tz); if (evs.length > 0) historyByEntity.set(e.id, evs); }
    hit = { calMap, minCalMs, maxCalMs, historyByEntity }; snapshotCache.set(snapshot, hit); return hit;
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
    const pal = PALETTES[themeMode], activeLayers = new Set(viewSpec.activeLayers), lod = resolveTimelineLod(camera.pxPerDay);
    const showDelivery = activeLayers.has('delivery'), showCode = activeLayers.has('code'), showCi = activeLayers.has('ci'), showCalendar = activeLayers.has('calendar');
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
    if (todayX >= 0 && todayX <= cssW) line(ctx, snap(todayX), TIMELINE_HEADER_HEIGHT, snap(todayX), cssH, pal.todayLine, 1.25);

    const highlights = new Set(viewSpec.highlightEntityIds ?? []);
    const visibleAnchors = (selectedId || hoveredId) && snapshot.relations.length > 0 ? new Map<string, { x: number; y: number }>() : null;
    const { startIndex, endIndex } = getVisibleRowRange(layout, camera.scrollY, Math.max(0, cssH - TIMELINE_HEADER_HEIGHT));
    ctx.save(); ctx.beginPath(); ctx.rect(0, TIMELINE_HEADER_HEIGHT, cssW, Math.max(0, cssH - TIMELINE_HEADER_HEIGHT)); ctx.clip();

    for (let i = startIndex; i <= endIndex; i++) {
      const row = layout.rows[i], rowY = TIMELINE_HEADER_HEIGHT + row.topY - camera.scrollY;
      if (row.kind === 'group') {
        ctx.fillStyle = row.isUnscheduledGroup ? pal.tbdGroupBg : pal.groupWash; ctx.fillRect(0, rowY, cssW, row.height);
        if (row.isUnscheduledGroup) line(ctx, 0, snap(rowY), cssW, snap(rowY), pal.headerBorder);
        line(ctx, 0, snap(rowY + row.height - 1), cssW, snap(rowY + row.height - 1), pal.rowLine); continue;
      }
      const entity = row.entity;
      if (!entity) continue;
      const isTbd = entity.scheduleState === 'tbd', isHovered = entity.id === hoveredId, isSelected = entity.id === selectedId || highlights.has(entity.id);
      if (isTbd) { ctx.fillStyle = pal.tbdRowBg; ctx.fillRect(0, rowY, cssW, row.height); }
      if (entity.id === selectedId || isHovered) { ctx.fillStyle = entity.id === selectedId ? pal.rowSelected : pal.rowHover; ctx.fillRect(0, rowY, cssW, row.height); }
      line(ctx, 0, snap(rowY + row.height - 1), cssW, snap(rowY + row.height - 1), pal.rowLine);

      const span = computeBarSpan(entity, camera, todayDayMs), barTop = computeBarTop(row.height), barY = rowY + barTop;
      const barH = Math.min(BAR_H, Math.max(20, row.height - barTop - 3)), barX = span.x1, barW = Math.max(18, span.x2 - span.x1), barMidY = barY + barH / 2;
      if (visibleAnchors && !isTbd) visibleAnchors.set(entity.id, { x: span.anchorX ?? (span.x1 + span.x2) / 2, y: barMidY });
      const barState = classifyBarState(entity), bStyle = isTbd ? pal.bars.future : pal.bars[barState];
      const baseAlpha = (row.attentionTier === 'periphery' && !row.popOut && !isSelected && !isHovered) ? Math.max(0.68, row.attentionWeight ?? 0.74) : 1;

      if (!isTbd) line(ctx, 0, snap(barMidY), cssW, snap(barMidY), pal.laneLine);
      ctx.save(); ctx.globalAlpha = showDelivery ? baseAlpha : Math.min(baseAlpha, 0.22);
      scratchEvents.length = 0;
      const rawHistory = !isTbd && span.kind !== 'release-train' ? cached.historyByEntity.get(entity.id) : undefined;
      if (rawHistory) for (let h = 0; h < rawHistory.length; h++) {
        const ev = rawHistory[h];
        if ((ev.layer === 'ci' && !showCi) || (ev.layer === 'code' && !showCode) || (ev.layer === 'delivery' && !showDelivery)) continue;
        const prev = scratchEvents.length > 0 ? scratchEvents[scratchEvents.length - 1] : null;
        if (prev && prev.dayMs === ev.dayMs) { if (ev.prio > prev.prio) { prev.layer = ev.layer; prev.tone = ev.tone; prev.prio = ev.prio; } }
        else scratchEvents.push({ dayMs: ev.dayMs, layer: ev.layer, tone: ev.tone, prio: ev.prio });
      }
      const visL = Math.max(0, barX), visW = Math.min(cssW, barX + barW) - visL, offLeft = !isTbd && span.x2 < 8;
      const offRight = !isTbd && (span.x1 > cssW - 8 || (span.kind !== 'release-train' && barW >= 58 && barX + barW > cssW && visW < 36));
      let cue: { x: number; w: number; label: string; offLeft: boolean } | null = null;
      if (offLeft || offRight) {
        const md = formatMd(entity.currentPlanDate ?? entity.originalPlanDate ?? entity.startDate), label = offLeft ? (md ? `← 计划 ${md}` : '← 较早排期') : (md ? `计划 ${md} →` : '后续排期 →'), w = Math.min(108, Math.max(72, Math.ceil(measureCached(ctx, subFont, label)) + 16));
        cue = { x: offLeft ? 10 : Math.max(10, cssW - w - 10), w, label, offLeft };
      }
      if (scratchEvents.length > 0) {
        const earliestMs = scratchEvents[0].dayMs, earliestX = dateToX(earliestMs + MS_PER_DAY * 0.5, camera);
        const railL = cue && cue.offLeft ? Math.max(earliestX, cue.x + cue.w - 1) : earliestX, railR = cue && !cue.offLeft ? Math.min(barX + 1, cue.x + 1) : barX + 1;
        if (earliestMs < xToDateMs(barX, camera) && earliestX < barX - 3 && railR > Math.max(0, railL) + 1 && railL < cssW) {
          const fadeL = railL < 0, drawL = fadeL ? 0 : railL, railY = Math.round(barMidY - 3);
          const fStyle = fadeL ? hFade(ctx, 0, 28, 'rgba(0,0,0,0)', pal.railFill) : pal.railFill, sStyle = fadeL ? hFade(ctx, 0, 28, 'rgba(0,0,0,0)', pal.railStroke) : pal.railStroke;
          ctx.save(); ctx.globalAlpha = baseAlpha; ctx.fillStyle = fStyle; ctx.fillRect(drawL, railY, railR - drawL, 6);
          line(ctx, drawL, snap(railY), railR, snap(railY), sStyle); line(ctx, drawL, snap(railY + 6), railR, snap(railY + 6), sStyle); ctx.restore();
        }
      }
      if (showDelivery && !isTbd && entity.originalPlanDate && entity.currentPlanDate && entity.originalPlanDate !== entity.currentPlanDate) {
        const origMs = parseCivilDateMs(entity.originalPlanDate);
        if (origMs !== null) {
          const ox = dateToX(origMs + MS_PER_DAY * 0.5, camera), insideBar = ox >= barX && ox <= barX + barW, targetX = insideBar ? (span.anchorX ?? barX + barW) : (ox < barX ? (cue && !cue.offLeft ? Math.min(barX, cue.x) : barX) : barX + barW), cy = insideBar ? barY - 3 : barMidY;
          if (Math.abs(targetX - ox) > 4) {
            ctx.save(); ctx.setLineDash([3, 3]); line(ctx, snap(ox), snap(cy), snap(targetX), snap(cy), pal.subtle, 1.25); ctx.restore();
            ctx.save(); ctx.fillStyle = pal.bg; ctx.strokeStyle = pal.subtle; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(ox, cy, 3, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.restore();
          }
        }
      }
      if (!offRight) {
        ctx.save();
        ctx.fillStyle = entity.staleSource ? pal.staleFill : bStyle.fill; ctx.strokeStyle = isSelected ? pal.accent : (entity.staleSource ? pal.staleStroke : bStyle.stroke); ctx.lineWidth = isSelected ? 1.8 : 1.1;
        if (entity.staleSource) ctx.setLineDash([2, 3]); else if (entity.workMode === 'tech-debt' || span.kind === 'unbounded' || isTbd) ctx.setLineDash([4, 3]);
        if (span.kind === 'release-train') {
          const cx = span.anchorX ?? (span.x1 + span.x2) / 2;
          ctx.beginPath(); ctx.moveTo(snap(cx), rowY + 34); ctx.lineTo(snap(cx), rowY + row.height - 8); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(cx, barY + 2); ctx.lineTo(cx + 13, barY + 10); ctx.lineTo(cx, barY + 18); ctx.closePath(); ctx.fill(); ctx.stroke();
        } else { (entity.workMode === 'incident-or-todo' ? traceChamfer(ctx, barX, barY, barW, barH) : tracePill(ctx, barX, barY, barW, barH, 5)); ctx.fill(); ctx.stroke(); }
        if (!entity.staleSource && span.kind !== 'release-train' && bStyle.topHighlight && entity.workMode !== 'incident-or-todo') { ctx.setLineDash([]); line(ctx, barX + 5, snap(barY + 1), barX + barW - 5, snap(barY + 1), bStyle.topHighlight); }
        ctx.restore();
        if (showCode && entity.advancedByCodeOrCi && span.kind !== 'release-train') { ctx.save(); ctx.globalAlpha = baseAlpha; tracePill(ctx, barX, barY, barW, barH, 5); ctx.clip(); ctx.fillStyle = pal.a4; ctx.fillRect(barX, barY, 3.5, barH); ctx.restore(); }
      }
      if (scratchEvents.length > 0) {
        ctx.save(); ctx.globalAlpha = baseAlpha;
        for (let k = 0; k < scratchEvents.length; k++) {
          const ev = scratchEvents[k], evX = dateToX(ev.dayMs + MS_PER_DAY * 0.5, camera);
          if (evX < -8 || evX > cssW + 8 || (cue && !cue.offLeft && evX > cue.x - 2)) continue;
          const color = ev.tone === 'fail' ? pal.danger : ev.tone === 'pass' ? pal.a4 : pal.diamondSlate;
          if (evX <= barX - 2 || evX >= barX + barW + 2) drawDiamond(ctx, evX, barMidY, 4, color, pal.bg);
          else if (!offRight && ev.layer !== 'delivery') drawDiamond(ctx, Math.max(barX + 8, Math.min(barX + barW - 8, evX)), barY + barH, 3.2, color, pal.bg);
        }
        ctx.restore();
      }
      const barFont = barState === 'active' && !isTbd ? activeFont : labelFont, rawLabel = buildBarLabel(entity, barState, span);
      ctx.textBaseline = 'middle';
      if (!offRight && (span.kind === 'release-train' || barW < 58)) {
        const outX = span.x2 + 8, clipped = truncateCjk(ctx, labelFont, `${barState === 'past' ? '✓ ' : ''}${entity.title}${span.days !== null ? ` ${span.days}天` : ''}`, Math.max(0, cssW - outX - 10));
        if (clipped) { ctx.textAlign = 'left'; ctx.font = labelFont; ctx.fillStyle = entity.staleSource ? pal.muted : pal.body; ctx.fillText(clipped, outX, barMidY); }
      } else if (!offRight && visW >= 36) {
        const padL = (showCode && entity.advancedByCodeOrCi) || entity.workMode === 'incident-or-todo' ? 12 : 10, maxLabelW = Math.max(0, visW - padL - 8), text = truncateCjk(ctx, barFont, rawLabel, maxLabelW);
        if (text) { ctx.textAlign = 'center'; ctx.font = barFont; ctx.fillStyle = entity.staleSource ? pal.muted : bStyle.ink; ctx.fillText(text, visL + padL + maxLabelW / 2, barMidY); }
      }
      if (cue) {
        ctx.save(); ctx.globalAlpha = baseAlpha; ctx.fillStyle = pal.bars.future.fill; ctx.strokeStyle = isSelected || isHovered ? pal.accent : pal.bars.future.stroke; ctx.lineWidth = 1;
        tracePill(ctx, cue.x, barY + 2, cue.w, Math.max(18, barH - 4), 5); ctx.fill(); ctx.stroke();
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = subFont; ctx.fillStyle = isSelected || isHovered ? pal.accent : pal.muted; ctx.fillText(cue.label, cue.x + cue.w / 2, barMidY); ctx.restore();
      }
      ctx.restore();
    }
    if (visibleAnchors && visibleAnchors.size > 1) {
      const arcFocus = (hoveredId && hoveredId !== selectedId ? [hoveredId, selectedId] : [selectedId ?? hoveredId]).find((id) => id && visibleAnchors.has(id) && snapshot.relations.some((r) => (r.fromId === id && visibleAnchors.has(r.toId)) || (r.toId === id && visibleAnchors.has(r.fromId))));
      if (arcFocus) {
        const src = visibleAnchors.get(arcFocus)!, seen = new Set<string>();
        ctx.save(); ctx.strokeStyle = themeMode === 'dark' ? 'rgba(45, 212, 191, 0.48)' : 'rgba(11, 122, 107, 0.42)'; ctx.fillStyle = pal.accent; ctx.lineWidth = 1.5;
        for (const r of snapshot.relations) {
          const peerId = r.fromId === arcFocus ? r.toId : r.toId === arcFocus ? r.fromId : null, dst = peerId && peerId !== arcFocus && !seen.has(peerId) ? visibleAnchors.get(peerId) : undefined;
          if (!peerId || !dst) continue;
          seen.add(peerId);
          const dx = dst.x - src.x, dy = dst.y - src.y, bow = Math.min(54, Math.max(24, Math.abs(dy) * 0.25)), dir = src.x > cssW * 0.68 ? -1 : 1;
          ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(src.x, src.y);
          if (Math.abs(dx) > 28) ctx.bezierCurveTo(src.x + dx * 0.36, src.y, dst.x - dx * 0.36, dst.y, dst.x, dst.y);
          else ctx.bezierCurveTo(src.x + dir * bow, src.y + dy * 0.2, dst.x + dir * bow, dst.y - dy * 0.2, dst.x, dst.y);
          ctx.stroke(); ctx.setLineDash([]); ctx.beginPath(); ctx.arc(src.x, src.y, 3, 0, Math.PI * 2); ctx.moveTo(dst.x + 3, dst.y); ctx.arc(dst.x, dst.y, 3, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
      }
    }
    ctx.restore();

    ctx.fillStyle = pal.headerBg; ctx.fillRect(0, 0, cssW, TIMELINE_HEADER_HEIGHT);
    const cornerW = cssW >= 260 ? HEADER_CORNER_W : 0;
    ctx.save(); ctx.beginPath(); ctx.rect(cornerW, 0, Math.max(0, cssW - cornerW), TIMELINE_HEADER_HEIGHT - 1); ctx.clip(); ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    for (let dayMs = minDayMs; dayMs <= maxDayMs; dayMs += MS_PER_DAY) {
      scratchDate.setTime(dayMs);
      const dow = scratchDate.getUTCDay(), dayNum = scratchDate.getUTCDate(), monthNum = scratchDate.getUTCMonth() + 1;
      const facet = hasCal && dayMs >= cached.minCalMs && dayMs <= cached.maxCalMs ? cached.calMap.get(formatScratchCivil()) : undefined;
      const x = dateToX(dayMs, camera), w = Math.max(1, camera.pxPerDay), cx = x + w / 2, wash = showCalendar ? resolveDayWash(facet, dow, pal) : null;
      if (wash) { ctx.fillStyle = wash; ctx.fillRect(x, 0, w, TIMELINE_HEADER_HEIGHT - 1); }
      if (lod === 'day') {
        if (cx < cornerW + 18 || cx > cssW - 18) continue;
        if (dayMs === todayDayMs) {
          const pillW = Math.min(48, Math.max(40, w - 4));
          ctx.fillStyle = pal.todayPillBg; tracePill(ctx, cx - pillW / 2, 8, pillW, 22, 5); ctx.fill();
          ctx.font = subBoldFont; ctx.fillStyle = '#ffffff'; ctx.fillText(`${monthNum}/${dayNum}`, cx, 19); ctx.fillStyle = pal.accent; ctx.fillText('今天', cx, 41);
        } else {
          const isH = showCalendar && facet?.workStatus === 'statutory-holiday', isM = showCalendar && facet?.workStatus === 'makeup-workday', isW = showCalendar && (facet ? facet.workStatus === 'weekend' : (dow === 0 || dow === 6));
          ctx.font = dow === 1 || dayNum === 1 ? dayBoldFont : dayFont; ctx.fillStyle = isH ? pal.holidayFg : isM ? pal.makeupFg : isW ? pal.weekendText : pal.text; ctx.fillText(dayNum === 1 ? `${monthNum}/1` : String(dayNum).padStart(2, '0'), cx, 19);
          ctx.font = isH || isM ? subBoldFont : subFont; ctx.fillStyle = isH ? pal.holidayFg : isM ? pal.makeupFg : isW ? pal.weekendText : pal.muted; ctx.fillText(isH ? '休' : isM ? '班' : WEEKDAYS[dow], cx, 41);
        }
      } else {
        if (x < cornerW + 14 || x > cssW - 24) continue;
        ctx.textAlign = 'left';
        const nearTop = todayX >= cornerW + 18 && todayX <= cssW && Math.abs(x - todayX) < 58, nearSub = todayX >= cornerW + 18 && todayX <= cssW && Math.abs(x - todayX) < 44;
        if (dayNum === 1 && !nearTop) { ctx.font = subBoldFont; ctx.fillStyle = pal.text; ctx.fillText(`${scratchDate.getUTCFullYear()}-${String(monthNum).padStart(2, '0')}`, x + 4, 16); }
        if (lod === 'week' && dow === 1 && !nearSub) { ctx.font = subFont; ctx.fillStyle = pal.muted; ctx.fillText(`${monthNum}/${dayNum}`, x + 4, 41); }
        else if (lod === 'quarter' && dayNum === 1 && (monthNum - 1) % 3 === 0 && !nearSub) { ctx.font = subFont; ctx.fillStyle = pal.muted; ctx.fillText(`Q${Math.floor((monthNum - 1) / 3) + 1}`, x + 4, 41); }
        if (showCalendar && camera.pxPerDay >= 15 && !nearSub && (facet?.workStatus === 'makeup-workday' || facet?.workStatus === 'statutory-holiday')) { ctx.font = subBoldFont; ctx.fillStyle = facet.workStatus === 'makeup-workday' ? pal.makeupFg : pal.holidayFg; ctx.fillText(facet.workStatus === 'makeup-workday' ? '班' : '休', x + 3, 41); }
        ctx.textAlign = 'center';
      }
    }
    if (lod !== 'day' && todayX >= cornerW + 18 && todayX <= cssW - 24) { ctx.fillStyle = pal.todayPillBg; tracePill(ctx, todayX - 22, 8, 44, 21, 5); ctx.fill(); ctx.font = subBoldFont; ctx.fillStyle = '#ffffff'; ctx.fillText(`${todayMonth}/${todayDateNum}`, todayX, 18.5); ctx.fillStyle = pal.accent; ctx.fillText('今天', todayX, 41); }
    ctx.restore();
    if (cssW > cornerW + 20) { ctx.fillStyle = hFade(ctx, cssW - 14, cssW, pal.headerFade0, pal.headerBg); ctx.fillRect(cssW - 14, 0, 14, TIMELINE_HEADER_HEIGHT - 1); }
    if (cornerW > 0) {
      scratchDate.setTime(Number.isFinite(camera.centerDateMs) ? camera.centerDateMs : todayDayMs);
      ctx.fillStyle = pal.headerBg; ctx.fillRect(0, 0, cornerW, TIMELINE_HEADER_HEIGHT - 1);
      ctx.fillStyle = hFade(ctx, cornerW, cornerW + 16, pal.headerBg, pal.headerFade0); ctx.fillRect(cornerW, 0, 16, TIMELINE_HEADER_HEIGHT - 1); line(ctx, snap(cornerW), 8, snap(cornerW), TIMELINE_HEADER_HEIGHT - 9, pal.gridLine);
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = dayBoldFont; ctx.fillStyle = pal.text; ctx.fillText(`${scratchDate.getUTCFullYear()}年 ${scratchDate.getUTCMonth() + 1}月`, 18, 19);
      ctx.font = subFont; ctx.fillStyle = pal.muted; ctx.fillText(`今天 ${todayMonth}/${todayDateNum}`, 18, 41);
    }
    ctx.textAlign = 'left'; line(ctx, 0, snap(TIMELINE_HEADER_HEIGHT - 1), cssW, snap(TIMELINE_HEADER_HEIGHT - 1), pal.headerBorder);
  };
  return Object.freeze({ render, destroy: () => { measureCache.clear(); } });
}
