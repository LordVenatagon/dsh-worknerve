import type {
  CalendarDayFacet, CivilDate, ProjectedEntity, ProjectedPainAlert,
  ProjectedWorkspaceSnapshot, ViewSpecV2, ViewZoomPreset, WorkMode
} from '@worknerve/contracts/kernel';

/**
 * Layer 4 Track A: Pure-TS Canvas 2D Spatial Timeline Engine (ADR-0008 v2).
 * ZERO React imports, ZERO rbush: O(R) row-height prefix sums, O(log R) culling &
 * hit-testing, O(1) pointer-anchored zoom, CJK measureText LRU (2000), semantic LOD.
 */

export const MS_PER_DAY = 86_400_000;
export const TIMELINE_HEADER_HEIGHT = 48;
export const GROUP_ROW_HEIGHT = 32;
export const ENTITY_ROW_HEIGHT = 44;
export const MIN_PX_PER_DAY = 3;
export const MAX_PX_PER_DAY = 220;
const MAX_MEASURE_CACHE = 2000;

export type TimelineRowKind = 'group' | 'entity';

export type TimelineLayoutRow = Readonly<{
  rowIndex: number; id: string; kind: TimelineRowKind; label: string;
  height: number; topY: number; groupId?: string; entity?: ProjectedEntity;
  collapsed?: boolean; count?: number; isUnscheduledGroup?: boolean;
}>;

export type TimelineLayoutModel = Readonly<{
  rows: readonly TimelineLayoutRow[]; prefixY: Float64Array; totalHeight: number;
  totalEntities: number; visibleEntities: number; hiddenByFilterCount: number;
}>;

export type TimelineCamera = Readonly<{
  centerDateMs: number; pxPerDay: number; scrollY: number;
  viewportWidth: number; viewportHeight: number; bottomSafePadding: number;
}>;

export type TimelineCanvasRenderer = Readonly<{
  render: (
    layout: TimelineLayoutModel, snapshot: ProjectedWorkspaceSnapshot, viewSpec: ViewSpecV2,
    camera: TimelineCamera, themeMode: 'dark' | 'light', selectedId: string | null, hoveredId: string | null
  ) => void;
  destroy: () => void;
}>;

export function parseCivilDateMs(date: CivilDate | null | undefined): number | null {
  if (!date) return null;
  const [ys, ms, ds] = date.split('-');
  const y = Number(ys), m = Number(ms), d = Number(ds);
  return Number.isFinite(y) && Number.isFinite(m) && Number.isFinite(d) ? Date.UTC(y, m - 1, d) : null;
}

function formatCivilUtc(ms: number): CivilDate {
  const dt = new Date(ms);
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}` as CivilDate;
}

export function resolveTimelineLod(pxPerDay: number): ViewZoomPreset {
  if (pxPerDay >= 28) return 'day';
  if (pxPerDay >= 11) return 'week';
  return pxPerDay >= 4.5 ? 'month' : 'quarter';
}

function matchesSearch(e: ProjectedEntity, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  return e.id.toLowerCase().includes(q) || e.title.toLowerCase().includes(q) ||
    e.spaceId.toLowerCase().includes(q) || e.displayStatus.toLowerCase().includes(q) ||
    e.portalStatus.toLowerCase().includes(q) || e.linkedIds.some((id) => id.toLowerCase().includes(q));
}

function resolveGroupMeta(
  entity: ProjectedEntity, viewSpec: ViewSpecV2,
  spaceNames: ReadonlyMap<string, string>, peopleNames: ReadonlyMap<string, string>,
  activePains: ReadonlyMap<string, ProjectedPainAlert>
): { groupId: string; label: string; order: number } {
  if (viewSpec.groupBy === 'risk') {
    if (entity.painIds.some((id) => activePains.has(id)) || entity.epistemicState === 'drifted') {
      return { groupId: 'group:risk:drifted', label: '漂移与阻塞风险', order: 0 };
    }
    if (entity.staleSource || entity.epistemicState === 'blind') return { groupId: 'group:risk:stale', label: '源失效 / 盲区', order: 1 };
    if (entity.epistemicState === 'unknown') return { groupId: 'group:risk:unknown', label: '状态待确认', order: 2 };
    return { groupId: 'group:risk:clean', label: '正常推进', order: 3 };
  }
  if (viewSpec.groupBy === 'owner') {
    const primary = entity.participants.find((p) => p.role === 'owner' || p.role === 'assignee') ?? entity.participants[0];
    if (!primary) return { groupId: 'group:owner:unassigned', label: '未指派', order: 1 };
    return { groupId: `group:owner:${primary.personId}`, label: peopleNames.get(primary.personId) ?? primary.personId, order: 0 };
  }
  if (viewSpec.groupBy === 'release-train') {
    if (entity.workMode === 'release-train') return { groupId: `group:train:${entity.id}`, label: `发版列车 · ${entity.title}`, order: 0 };
    const bucket = entity.currentPlanDate ? entity.currentPlanDate.slice(0, 7) : '常规交付';
    return { groupId: `group:train:${bucket}`, label: `发版批次 · ${bucket}`, order: 1 };
  }
  return { groupId: `group:space:${entity.spaceId}`, label: spaceNames.get(entity.spaceId) ?? entity.spaceId, order: 0 };
}

export function buildTimelineLayout(
  snapshot: ProjectedWorkspaceSnapshot, viewSpec: ViewSpecV2, collapsedGroups: Readonly<Record<string, boolean>>
): TimelineLayoutModel {
  const modeSet = viewSpec.filterWorkModes?.length ? new Set(viewSpec.filterWorkModes) : null;
  const epistemicSet = viewSpec.filterEpistemic?.length ? new Set(viewSpec.filterEpistemic) : null;
  const query = viewSpec.searchQuery ?? '';
  const spaceNames = new Map(snapshot.spaces.map((s) => [s.spaceId, s.name]));
  const peopleNames = new Map(snapshot.people.map((p) => [p.personId, p.displayName]));
  const activePains = new Map(snapshot.pains.filter((p) => !p.presentationMuted).map((p) => [p.painId, p]));

  const buckets = new Map<string, { id: string; label: string; order: number; entities: ProjectedEntity[] }>();
  const tbd: ProjectedEntity[] = [];
  let matched = 0;

  for (const entity of snapshot.entities) {
    if (modeSet && !modeSet.has(entity.workMode)) continue;
    if (epistemicSet && !epistemicSet.has(entity.epistemicState)) continue;
    if (query && !matchesSearch(entity, query)) continue;
    matched++;
    if (entity.scheduleState === 'tbd') { tbd.push(entity); continue; }
    const meta = resolveGroupMeta(entity, viewSpec, spaceNames, peopleNames, activePains);
    let b = buckets.get(meta.groupId);
    if (!b) { b = { id: meta.groupId, label: meta.label, order: meta.order, entities: [] }; buckets.set(meta.groupId, b); }
    b.entities.push(entity);
  }

  const ordered = [...buckets.values()].sort((a, b) => (a.order !== b.order ? a.order - b.order : a.label.localeCompare(b.label)));
  if (tbd.length > 0) ordered.push({ id: 'group:tbd', label: `未排期 (${tbd.length})`, order: 99, entities: tbd });

  const rows: TimelineLayoutRow[] = [];
  let cursorY = 0;
  for (const bucket of ordered) {
    const collapsed = Boolean(collapsedGroups[bucket.id]);
    rows.push(Object.freeze({
      rowIndex: rows.length, id: bucket.id, kind: 'group', label: bucket.label,
      height: GROUP_ROW_HEIGHT, topY: cursorY, groupId: bucket.id, collapsed,
      count: bucket.entities.length, isUnscheduledGroup: bucket.id === 'group:tbd'
    }));
    cursorY += GROUP_ROW_HEIGHT;
    if (!collapsed) {
      for (const entity of bucket.entities) {
        rows.push(Object.freeze({
          rowIndex: rows.length, id: entity.id, kind: 'entity', label: entity.title,
          height: ENTITY_ROW_HEIGHT, topY: cursorY, groupId: bucket.id, entity
        }));
        cursorY += ENTITY_ROW_HEIGHT;
      }
    }
  }

  const prefixY = new Float64Array(rows.length + 1);
  for (let i = 0; i < rows.length; i++) prefixY[i] = rows[i].topY;
  prefixY[rows.length] = cursorY;

  return Object.freeze({
    rows: Object.freeze(rows), prefixY, totalHeight: cursorY,
    totalEntities: snapshot.entities.length, visibleEntities: matched,
    hiddenByFilterCount: snapshot.entities.length - matched
  });
}

export function findRowAtY(layout: TimelineLayoutModel, contentY: number): TimelineLayoutRow | null {
  const count = layout.rows.length;
  if (count === 0 || contentY < 0 || contentY >= layout.totalHeight) return null;
  let lo = 0, hi = count - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (contentY < layout.prefixY[mid]) hi = mid - 1;
    else if (contentY >= layout.prefixY[mid + 1]) lo = mid + 1;
    else return layout.rows[mid];
  }
  return null;
}

export function getVisibleRowRange(layout: TimelineLayoutModel, scrollY: number, viewportHeight: number): { startIndex: number; endIndex: number } {
  const count = layout.rows.length;
  const topY = Math.max(0, scrollY);
  const bottomY = scrollY + viewportHeight;
  if (count === 0 || viewportHeight <= 0 || bottomY <= 0 || topY >= layout.totalHeight) return { startIndex: 0, endIndex: -1 };

  let lo = 0, hi = count - 1, startIndex = count;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (layout.prefixY[mid + 1] > topY) { startIndex = mid; hi = mid - 1; } else lo = mid + 1;
  }
  lo = startIndex; hi = count - 1;
  let endIndex = startIndex - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (layout.prefixY[mid] < bottomY) { endIndex = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return { startIndex, endIndex };
}

export function dateToX(dateMs: number, camera: TimelineCamera): number {
  return camera.viewportWidth / 2 + ((dateMs - camera.centerDateMs) / MS_PER_DAY) * camera.pxPerDay;
}

export function xToDateMs(x: number, camera: TimelineCamera): number {
  return camera.centerDateMs + ((x - camera.viewportWidth / 2) / camera.pxPerDay) * MS_PER_DAY;
}

export function zoomCameraAtPointer(camera: TimelineCamera, pointerX: number, factor: number): TimelineCamera {
  const safeFactor = Number.isFinite(factor) && factor > 0 ? factor : 1;
  const nextPxPerDay = Math.max(MIN_PX_PER_DAY, Math.min(MAX_PX_PER_DAY, camera.pxPerDay * safeFactor));
  const anchorDateMs = xToDateMs(pointerX, camera);
  const nextCenterDateMs = anchorDateMs - ((pointerX - camera.viewportWidth / 2) / nextPxPerDay) * MS_PER_DAY;
  return Object.freeze({ ...camera, pxPerDay: nextPxPerDay, centerDateMs: nextCenterDateMs });
}

function computeBarSpan(entity: ProjectedEntity, camera: TimelineCamera): { x1: number; x2: number; isPoint: boolean } {
  if (entity.scheduleState === 'tbd') return { x1: 14, x2: 140, isPoint: false };
  const startMs = parseCivilDateMs(entity.startDate);
  const planMs = parseCivilDateMs(entity.currentPlanDate ?? entity.originalPlanDate);
  if (entity.workMode === 'release-train' && planMs !== null) {
    const cx = dateToX(planMs + MS_PER_DAY * 0.5, camera);
    return { x1: cx - 14, x2: cx + 14, isPoint: true };
  }
  if (startMs !== null && planMs !== null) {
    const x1 = dateToX(Math.min(startMs, planMs), camera);
    return { x1, x2: Math.max(x1 + 26, dateToX(Math.max(startMs, planMs) + MS_PER_DAY, camera)), isPoint: false };
  }
  const anchor = planMs ?? startMs ?? camera.centerDateMs;
  const x2 = dateToX(anchor + MS_PER_DAY, camera);
  return { x1: Math.min(x2 - 28, dateToX(anchor - 2 * MS_PER_DAY, camera)), x2, isPoint: false };
}

export function hitTestTimelinePoint(
  layout: TimelineLayoutModel, _snapshot: ProjectedWorkspaceSnapshot, camera: TimelineCamera, x: number, y: number
): { row: TimelineLayoutRow | null; entity: ProjectedEntity | null } {
  const safeBottom = camera.viewportHeight - Math.max(0, camera.bottomSafePadding);
  if (y < TIMELINE_HEADER_HEIGHT || y > safeBottom) return { row: null, entity: null };
  const row = findRowAtY(layout, y - TIMELINE_HEADER_HEIGHT + camera.scrollY);
  if (!row || row.kind !== 'entity' || !row.entity) return { row, entity: null };
  const span = computeBarSpan(row.entity, camera);
  return { row, entity: x >= span.x1 - 8 && x <= span.x2 + 8 ? row.entity : null };
}

type CanvasPalette = Readonly<{
  bg: string; headerBg: string; groupBg: string; hairline: string; text: string; muted: string;
  holidayBg: string; freezeInk: string; makeupBg: string; makeupFg: string; today: string;
  staleFill: string; staleStroke: string; danger: string; warning: string; a4: string;
  modes: Readonly<Record<WorkMode, Readonly<{ fill: string; stroke: string; ink: string }>>>;
}>;

const PALETTES: Readonly<Record<'light' | 'dark', CanvasPalette>> = {
  light: {
    bg: '#f7f9fc', headerBg: '#ffffff', groupBg: '#eef2f7', hairline: '#d4dce6', text: '#0f172a', muted: '#526277',
    holidayBg: 'rgba(100,116,139,0.08)', freezeInk: 'rgba(51,65,85,0.07)', makeupBg: '#e2e8f0', makeupFg: '#1e293b',
    today: '#1d4ed8', staleFill: '#e8edf3', staleStroke: '#8a99ad', danger: '#be123c', warning: '#a15206', a4: '#0d7a6f',
    modes: {
      requirement: { fill: '#e8eefc', stroke: '#2c52b8', ink: '#1e3a8a' },
      'incident-or-todo': { fill: '#e6eef4', stroke: '#3d5a73', ink: '#1e293b' },
      'tech-debt': { fill: 'rgba(94,68,168,0.08)', stroke: '#5e44a8', ink: '#4c3291' },
      'release-train': { fill: '#e2f4f5', stroke: '#0b6e78', ink: '#094e56' }
    }
  },
  dark: {
    bg: '#0f141c', headerBg: '#151c26', groupBg: '#1a2330', hairline: '#2c394b', text: '#edf2f8', muted: '#93a6bc',
    holidayBg: 'rgba(148,163,184,0.09)', freezeInk: 'rgba(203,213,225,0.06)', makeupBg: '#283548', makeupFg: '#e2e8f0',
    today: '#6ea8fe', staleFill: '#1e2631', staleStroke: '#607287', danger: '#fb7185', warning: '#f5b856', a4: '#4fd1c5',
    modes: {
      requirement: { fill: '#1a2944', stroke: '#7aa7ff', ink: '#dbeafe' },
      'incident-or-todo': { fill: '#1b2a37', stroke: '#8fb4d0', ink: '#e2e8f0' },
      'tech-debt': { fill: 'rgba(182,158,245,0.12)', stroke: '#b69ef5', ink: '#ede9fe' },
      'release-train': { fill: '#133135', stroke: '#49c6b8', ink: '#ccfbf1' }
    }
  }
};

const snap = (v: number): number => Math.floor(v) + 0.5;

function tracePill(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y); ctx.lineTo(x + w - rad, y); ctx.arcTo(x + w, y, x + w, y + rad, rad);
  ctx.lineTo(x + w, y + h - rad); ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad);
  ctx.lineTo(x + rad, y + h); ctx.arcTo(x, y + h, x, y + h - rad, rad);
  ctx.lineTo(x, y + rad); ctx.arcTo(x, y, x + rad, y, rad);
  ctx.closePath();
}

function traceChamfer(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  const c = Math.min(8, h / 2, w / 3);
  ctx.beginPath();
  ctx.moveTo(x + c, y); ctx.lineTo(x + w - c, y); ctx.lineTo(x + w, y + h / 2);
  ctx.lineTo(x + w - c, y + h); ctx.lineTo(x + c, y + h); ctx.lineTo(x, y + h / 2);
  ctx.closePath();
}

function drawFreezeHatch(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, ink: string): void {
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.strokeStyle = ink; ctx.lineWidth = 4;
  for (let dx = -h; dx < w + h; dx += 12) {
    ctx.beginPath(); ctx.moveTo(x + dx, y + h); ctx.lineTo(x + dx + h, y); ctx.stroke();
  }
  ctx.restore();
}

export function createTimelineCanvasRenderer(canvas: HTMLCanvasElement): TimelineCanvasRenderer {
  const measureCache = new Map<string, number>();

  const measureCached = (ctx: CanvasRenderingContext2D, font: string, text: string): number => {
    const key = `${font}|${text}`;
    const hit = measureCache.get(key);
    if (hit !== undefined) { measureCache.delete(key); measureCache.set(key, hit); return hit; }
    ctx.font = font;
    const width = ctx.measureText(text).width;
    if (measureCache.size >= MAX_MEASURE_CACHE) {
      const oldest = measureCache.keys().next().value;
      if (oldest !== undefined) measureCache.delete(oldest);
    }
    measureCache.set(key, width);
    return width;
  };

  const truncateCjk = (ctx: CanvasRenderingContext2D, font: string, text: string, maxW: number): string => {
    if (maxW <= 8 || !text) return '';
    if (measureCached(ctx, font, text) <= maxW) return text;
    const ellW = measureCached(ctx, font, '…');
    if (ellW >= maxW) return '';
    let lo = 0, hi = text.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >>> 1;
      if (measureCached(ctx, font, text.slice(0, mid)) + ellW <= maxW) lo = mid; else hi = mid - 1;
    }
    return lo > 0 ? text.slice(0, lo) + '…' : '';
  };

  const render: TimelineCanvasRenderer['render'] = (layout, snapshot, viewSpec, camera, themeMode, selectedId, hoveredId) => {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rawDpr = canvas.ownerDocument?.defaultView?.devicePixelRatio ?? (typeof window !== 'undefined' ? window.devicePixelRatio : 1);
    const dpr = Math.max(1, Math.min(3, rawDpr || 1));
    const cssW = Math.max(1, Math.floor(camera.viewportWidth)), cssH = Math.max(1, Math.floor(camera.viewportHeight));
    const targetW = Math.round(cssW * dpr), targetH = Math.round(cssH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) { canvas.width = targetW; canvas.height = targetH; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const pal = PALETTES[themeMode], activeLayers = new Set(viewSpec.activeLayers), lod = resolveTimelineLod(camera.pxPerDay);
    const bodyBottom = Math.max(TIMELINE_HEADER_HEIGHT, cssH - Math.max(0, camera.bottomSafePadding));
    const labelFont = "12px 'Segoe UI','Microsoft YaHei UI','PingFang SC',sans-serif";
    const metaFont = "11px 'Segoe UI','Microsoft YaHei UI','PingFang SC',sans-serif";
    ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, cssW, cssH);

    const calMap = new Map<CivilDate, CalendarDayFacet>(snapshot.calendarDays.map((d) => [d.civilDate, d]));
    const minDayMs = Math.floor(xToDateMs(0, camera) / MS_PER_DAY) * MS_PER_DAY - MS_PER_DAY;
    const maxDayMs = Math.ceil(xToDateMs(cssW, camera) / MS_PER_DAY) * MS_PER_DAY + MS_PER_DAY;

    if (activeLayers.has('calendar')) {
      for (let dayMs = minDayMs; dayMs <= maxDayMs; dayMs += MS_PER_DAY) {
        const x = dateToX(dayMs, camera), w = Math.max(1, camera.pxPerDay), facet = calMap.get(formatCivilUtc(dayMs));
        const dow = new Date(dayMs).getUTCDay();
        const isOff = facet ? (facet.workStatus === 'statutory-holiday' || facet.workStatus === 'weekend') : (dow === 0 || dow === 6);
        if (isOff) { ctx.fillStyle = pal.holidayBg; ctx.fillRect(x, TIMELINE_HEADER_HEIGHT, w, cssH - TIMELINE_HEADER_HEIGHT); }
        if (facet?.releaseStatus === 'freeze') drawFreezeHatch(ctx, x, TIMELINE_HEADER_HEIGHT, w, cssH - TIMELINE_HEADER_HEIGHT, pal.freezeInk);
        if (lod === 'day' || (lod === 'week' && dow === 1) || (lod === 'month' && new Date(dayMs).getUTCDate() === 1)) {
          ctx.strokeStyle = pal.hairline; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(snap(x), TIMELINE_HEADER_HEIGHT); ctx.lineTo(snap(x), cssH); ctx.stroke();
        }
      }
    }

    const activePains = new Map(snapshot.pains.filter((p) => !p.presentationMuted).map((p) => [p.painId, p]));
    const highlights = new Set(viewSpec.highlightEntityIds ?? []);
    const { startIndex, endIndex } = getVisibleRowRange(layout, camera.scrollY, bodyBottom - TIMELINE_HEADER_HEIGHT);
    ctx.save(); ctx.beginPath(); ctx.rect(0, TIMELINE_HEADER_HEIGHT, cssW, Math.max(0, bodyBottom - TIMELINE_HEADER_HEIGHT)); ctx.clip();

    for (let i = startIndex; i <= endIndex; i++) {
      const row = layout.rows[i], rowY = TIMELINE_HEADER_HEIGHT + row.topY - camera.scrollY;
      if (row.kind === 'group') {
        ctx.fillStyle = pal.groupBg; ctx.fillRect(0, rowY, cssW, row.height);
        ctx.strokeStyle = pal.hairline; ctx.beginPath(); ctx.moveTo(0, snap(rowY + row.height - 1)); ctx.lineTo(cssW, snap(rowY + row.height - 1)); ctx.stroke();
        continue;
      }
      const entity = row.entity;
      if (!entity) continue;
      if (entity.id === hoveredId || entity.id === selectedId) {
        ctx.fillStyle = themeMode === 'dark' ? 'rgba(110,168,254,0.08)' : 'rgba(29,78,216,0.05)';
        ctx.fillRect(0, rowY, cssW, row.height);
      }
      const span = computeBarSpan(entity, camera), barY = rowY + 8, barH = 26, barW = Math.max(24, span.x2 - span.x1);
      const modeStyle = pal.modes[entity.workMode];

      if (activeLayers.has('delivery') && entity.originalPlanDate && entity.currentPlanDate && entity.originalPlanDate !== entity.currentPlanDate) {
        const origMs = parseCivilDateMs(entity.originalPlanDate);
        if (origMs !== null) {
          ctx.save(); ctx.strokeStyle = pal.muted; ctx.setLineDash([3, 3]);
          ctx.beginPath(); ctx.moveTo(snap(dateToX(origMs + MS_PER_DAY * 0.5, camera)), snap(barY + barH / 2));
          ctx.lineTo(snap(span.x1), snap(barY + barH / 2)); ctx.stroke(); ctx.restore();
        }
      }

      ctx.save();
      ctx.fillStyle = entity.staleSource ? pal.staleFill : modeStyle.fill;
      ctx.strokeStyle = entity.staleSource ? pal.staleStroke : modeStyle.stroke;
      ctx.lineWidth = entity.id === selectedId || highlights.has(entity.id) ? 2 : 1.25;
      if (entity.staleSource) ctx.setLineDash([2, 3]); else if (entity.workMode === 'tech-debt') ctx.setLineDash([5, 3]);
      if (entity.workMode === 'release-train') {
        const cx = (span.x1 + span.x2) / 2;
        ctx.beginPath(); ctx.moveTo(snap(cx), rowY + 4); ctx.lineTo(snap(cx), rowY + row.height - 4); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(cx, barY); ctx.lineTo(cx + 12, barY + 6); ctx.lineTo(cx, barY + 13); ctx.closePath(); ctx.fill(); ctx.stroke();
      } else if (entity.workMode === 'incident-or-todo') {
        traceChamfer(ctx, span.x1, barY, barW, barH); ctx.fill(); ctx.stroke();
      } else {
        tracePill(ctx, span.x1, barY, barW, barH, 7); ctx.fill(); ctx.stroke();
      }
      ctx.restore();

      if (entity.advancedByCodeOrCi && !span.isPoint) { ctx.fillStyle = pal.a4; ctx.fillRect(span.x1 + barW - 5, barY + 3, 3, barH - 6); }

      const entityPains = activeLayers.has('pain')
        ? entity.painIds.map((pid) => activePains.get(pid)).filter((p): p is ProjectedPainAlert => Boolean(p))
        : [];
      const hasDanger = entityPains.some((p) => p.severity === 'danger');
      if (hasDanger || entityPains.length > 0 || entity.epistemicState === 'drifted') {
        const painColor = hasDanger ? pal.danger : pal.warning;
        ctx.save(); ctx.strokeStyle = painColor; ctx.lineWidth = 1.75;
        tracePill(ctx, span.x1 - 2, barY - 2, barW + 4, barH + 4, 8); ctx.stroke();
        ctx.fillStyle = painColor; ctx.beginPath(); ctx.arc(span.x1 + barW - 2, barY + 2, 4, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }

      const textX = entity.workMode === 'release-train' ? span.x2 + 6 : span.x1 + 8;
      const textMaxW = entity.workMode === 'release-train' ? Math.max(80, cssW - textX - 10) : Math.max(0, barW - 18);
      const clipped = truncateCjk(ctx, labelFont, entity.title, textMaxW);
      if (clipped) {
        ctx.font = labelFont; ctx.fillStyle = entity.staleSource ? pal.muted : modeStyle.ink;
        ctx.textBaseline = 'middle'; ctx.fillText(clipped, textX, barY + barH / 2);
      }
    }
    ctx.restore();

    const todayX = dateToX(snapshot.evalTimeMs, camera);
    if (todayX >= 0 && todayX <= cssW) {
      ctx.strokeStyle = pal.today; ctx.lineWidth = 1.25;
      ctx.beginPath(); ctx.moveTo(snap(todayX), TIMELINE_HEADER_HEIGHT); ctx.lineTo(snap(todayX), bodyBottom); ctx.stroke();
    }
    ctx.fillStyle = pal.headerBg; ctx.fillRect(0, 0, cssW, TIMELINE_HEADER_HEIGHT);
    ctx.strokeStyle = pal.hairline; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, snap(TIMELINE_HEADER_HEIGHT - 1)); ctx.lineTo(cssW, snap(TIMELINE_HEADER_HEIGHT - 1)); ctx.stroke();
    ctx.font = metaFont; ctx.textBaseline = 'middle';

    for (let dayMs = minDayMs; dayMs <= maxDayMs; dayMs += MS_PER_DAY) {
      const dt = new Date(dayMs), x = dateToX(dayMs, camera), dayNum = dt.getUTCDate(), monthNum = dt.getUTCMonth() + 1;
      const facet = calMap.get(formatCivilUtc(dayMs));
      if (dayNum === 1) { ctx.fillStyle = pal.text; ctx.fillText(`${dt.getUTCFullYear()}-${String(monthNum).padStart(2, '0')}`, x + 4, 14); }
      if (lod === 'day' || (lod === 'week' && dt.getUTCDay() === 1)) { ctx.fillStyle = pal.muted; ctx.fillText(`${monthNum}/${dayNum}`, x + 3, 34); }
      else if (lod === 'quarter' && dayNum === 1 && (monthNum - 1) % 3 === 0) { ctx.fillStyle = pal.muted; ctx.fillText(`Q${Math.floor((monthNum - 1) / 3) + 1}`, x + 4, 34); }
      if (camera.pxPerDay >= 14 && (facet?.workStatus === 'makeup-workday' || facet?.workStatus === 'statutory-holiday')) {
        ctx.fillStyle = pal.makeupBg; ctx.fillRect(x + 2, 24, 16, 16);
        ctx.fillStyle = facet.workStatus === 'makeup-workday' ? pal.makeupFg : pal.muted;
        ctx.fillText(facet.workStatus === 'makeup-workday' ? '班' : '休', x + 4, 33);
      }
    }
    if (todayX >= 0 && todayX <= cssW) {
      ctx.fillStyle = pal.today; tracePill(ctx, todayX - 18, 4, 36, 18, 9); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.fillText('今天', todayX - 11, 13);
    }
  };

  return Object.freeze({ render, destroy: () => { measureCache.clear(); } });
}
