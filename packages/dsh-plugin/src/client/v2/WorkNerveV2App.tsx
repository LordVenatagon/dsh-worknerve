import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  LAYER_IDS, type LayerId, type ProjectedEntity, type ProjectedWorkspaceSnapshot,
  type ViewGroupBy, type ViewSpecV2, type ViewZoomPreset
} from '@worknerve/contracts/kernel';
import { ensureWorkNerveV2Styles, resolveDshThemeMode } from './tokens.ts';
import { createWorkNerveV2Store, type WorkNerveV2Store } from './store.ts';
import {
  MS_PER_DAY, TIMELINE_HEADER_HEIGHT, buildTimelineLayout, createTimelineCanvasRenderer,
  hitTestTimelinePoint, parseCivilDateMs, zoomCameraAtPointer, type TimelineCamera, type TimelineCanvasRenderer
} from './timeline-engine.ts';
import {
  ContainerSearchBar, CopyChip, CustomSelect, EpistemicPill, WorkModeGlyph, type CustomSelectOption
} from './primitives.tsx';
import { HierarchyTree } from './HierarchyTree.tsx';
import { VerticalLeafTimeline } from './VerticalLeafTimeline.tsx';
import {
  UnifiedLoginModal, type UnifiedGitOpsAction, type UnifiedGitOpsResult, type UnifiedLoginResult,
  type UnifiedLoginSubmitPayload, type UnifiedOssProbeResult, type UnifiedPortalDryRunResult, type UnifiedProfileExportResult
} from './UnifiedLoginModal.tsx';
import { BottomCapsule } from './BottomCapsule.tsx';

/**
 * Layer 4 Track C: Top-Level React 19 TSX WorkNerve v2 Workbench Shell (ADR-0008 v2).
 * Approved WorkNerve Emerald-Teal Editorial Chrome + Hybrid DOM Tree & Canvas 2D Timeline.
 */

const BASE_BOTTOM_SAFE_PADDING = 92;
const EXPANDED_BOTTOM_SAFE_PADDING = 176;
const ZOOM_PX: Readonly<Record<ViewZoomPreset, number>> = Object.freeze({ day: 42, week: 18, month: 7.5, quarter: 3.6 });
const ZOOM_ITEMS: readonly Readonly<{ preset: ViewZoomPreset; label: string }>[] = Object.freeze([
  { preset: 'day', label: '日' }, { preset: 'week', label: '周' }, { preset: 'month', label: '月' }, { preset: 'quarter', label: '季' }
]);
const GROUP_OPTIONS: readonly CustomSelectOption<ViewGroupBy>[] = Object.freeze([
  { value: 'space', label: '按空间' }, { value: 'risk', label: '按风险' }, { value: 'owner', label: '按负责人' }, { value: 'release-train', label: '按发版列车' }
]);
const LAYER_LABELS: Readonly<Record<LayerId, string>> = Object.freeze({ delivery: '交付', code: '代码', ci: '构建', calendar: '日历', pain: '痛觉', personal: '个人' });
const LEGEND_ITEMS = Object.freeze([
  { label: '已完成', bg: 'var(--wn-bar-past-bg, #e3e9ef)', border: 'var(--wn-bar-past-border, #cfd8e3)' },
  { label: '当前阶段', bg: 'var(--wn-bar-active-bg, #0c7a6b)', border: 'var(--wn-bar-active-bg, #0c7a6b)' },
  { label: '代码推进', bg: 'var(--wn-bar-next-bg, #e7f5f2)', border: 'var(--wn-bar-next-border, #a7d9cf)' },
  { label: '后续', bg: 'var(--wn-bar-future-bg, #ffffff)', border: 'var(--wn-bar-future-border, #cbd5e1)' }
]);

export type WorkNerveV2AppProps = Readonly<{
  store?: WorkNerveV2Store; dshCtx?: any; basePath?: string; themeId?: string | null;
  initialSnapshot?: ProjectedWorkspaceSnapshot; initialViewSpec?: ViewSpecV2;
  fetchImpl?: typeof fetch; enableSse?: boolean;
}>;

function formatToolTakeaway(query: string, res: Readonly<Record<string, unknown>>): string {
  if (!res || res.ok === false) return `查询未命中：${typeof res?.error === 'string' ? res.error : query}`;
  const entities = Array.isArray(res.entities) ? (res.entities as Array<Record<string, unknown>>) : [];
  const pains = Array.isArray(res.activePains) ? (res.activePains as Array<Record<string, unknown>>) : [];
  const lines: string[] = [];
  if (entities.length > 0) {
    const top = entities.slice(0, 2).map(e => `${String(e.id ?? '')} ${String(e.title ?? '')} [${String(e.displayStatus ?? '')}]${e.advancedByCodeOrCi ? '（代码已推进·门户未更新）' : ''}`);
    lines.push(`命中 ${entities.length} 项：${top.join('；')}`);
  } else lines.push(`未找到与「${query}」直接匹配的事项。`);
  if (pains.length > 0) lines.push(`活跃提醒 ${pains.length} 项：${String(pains[0]?.summary ?? '')}`);
  return lines.slice(0, 3).join('\n');
}

function formatYearMonth(ms: number): string {
  const dt = new Date(Number.isFinite(ms) ? ms : Date.now());
  return `${dt.getUTCFullYear()}年 ${dt.getUTCMonth() + 1}月`;
}

const layerChipStyle = (active: boolean): React.CSSProperties => ({
  height: 22, padding: '0 8px', borderRadius: 999, fontSize: 11.5, fontWeight: active ? 600 : 500, cursor: 'pointer', whiteSpace: 'nowrap',
  border: active ? '1px solid var(--wn-accent-line, #a7d9cf)' : '1px solid var(--wn-border-hairline, #eaf0f5)',
  background: active ? 'var(--wn-accent-soft, #e7f5f2)' : 'transparent', color: active ? 'var(--wn-accent, #0b7a6b)' : 'var(--wn-text-muted, #94a3b8)'
});
const metricBtnStyle = (color: string): React.CSSProperties => ({
  border: 'none', background: 'transparent', padding: '2px 4px', borderRadius: 5, fontSize: 12, cursor: 'pointer', color, fontWeight: 600, flexShrink: 0
});
const primaryBtnStyle: React.CSSProperties = {
  height: 28, padding: '0 12px', borderRadius: 8, border: 'none', fontSize: 12, fontWeight: 600,
  cursor: 'pointer', whiteSpace: 'nowrap', background: 'var(--wn-accent-active, #0b7a6b)', color: 'var(--wn-accent-on, #ffffff)'
};
const subtleBtnStyle: React.CSSProperties = {
  height: 28, padding: '0 11px', borderRadius: 8, fontSize: 12, fontWeight: 500, cursor: 'pointer', whiteSpace: 'nowrap',
  border: '1px solid var(--wn-border-strong, #dde4ec)', background: 'var(--wn-bg-page, #ffffff)', color: 'var(--wn-text-body, #334155)'
};

export function WorkNerveV2App(props: WorkNerveV2AppProps): React.ReactElement {
  const { dshCtx, themeId, basePath = '/__worknerve/v2', fetchImpl } = props;
  const ownedStoreRef = useRef<WorkNerveV2Store | null>(null);
  if (!props.store && !ownedStoreRef.current) {
    ownedStoreRef.current = createWorkNerveV2Store({
      basePath, initialSnapshot: props.initialSnapshot, initialViewSpec: props.initialViewSpec,
      fetchImpl, enableSse: props.enableSse ?? !props.initialSnapshot
    });
  }
  const store = props.store ?? ownedStoreRef.current!;

  useEffect(() => () => { if (ownedStoreRef.current) { ownedStoreRef.current.destroy(); ownedStoreRef.current = null; } }, []);

  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<TimelineCanvasRenderer | null>(null);
  const dragRef = useRef<{ x: number; y: number; centerDateMs: number; scrollY: number; moved: boolean } | null>(null);
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [hoverPos, setHoverPos] = useState<{ x: number; y: number } | null>(null);
  const [hoverCardPinned, setHoverCardPinned] = useState(false);
  const [scanningL0, setScanningL0] = useState(false);
  const effectiveBottomSafePadding = state.lastTakeaway ? EXPANDED_BOTTOM_SAFE_PADDING : BASE_BOTTOM_SAFE_PADDING;
  const [camera, setCamera] = useState<TimelineCamera>(() => ({
    centerDateMs: Date.now(), pxPerDay: ZOOM_PX[state.viewSpec.zoomPreset ?? 'week'],
    scrollY: 0, viewportWidth: 960, viewportHeight: 540, bottomSafePadding: BASE_BOTTOM_SAFE_PADDING
  }));

  const clearHoverTimer = useCallback(() => { if (hoverTimerRef.current !== null) { clearTimeout(hoverTimerRef.current); hoverTimerRef.current = null; } }, []);
  const scheduleHoverClear = useCallback(() => {
    clearHoverTimer();
    hoverTimerRef.current = setTimeout(() => { hoverTimerRef.current = null; setHoverPos(null); store.hoverEntity(null); }, 200);
  }, [clearHoverTimer, store]);
  useEffect(() => clearHoverTimer, [clearHoverTimer]);
  useEffect(() => { setCamera(prev => (prev.bottomSafePadding === effectiveBottomSafePadding ? prev : { ...prev, bottomSafePadding: effectiveBottomSafePadding })); }, [effectiveBottomSafePadding]);

  const themeMode = useMemo(() => {
    if (typeof themeId === 'string') return resolveDshThemeMode(themeId);
    try {
      const t = dshCtx?.theme?.getTheme?.();
      if (typeof t === 'string') return resolveDshThemeMode(t);
      if (t && typeof t === 'object') return resolveDshThemeMode(String(t?.active?.colorScheme ?? t?.active?.id ?? t?.preference ?? 'dark'));
    } catch { /* ignore */ }
    return resolveDshThemeMode(dshCtx?.theme?.current ?? dshCtx?.theme?.id ?? null);
  }, [themeId, dshCtx]);

  useEffect(() => { ensureWorkNerveV2Styles(containerRef.current?.ownerDocument); }, []);
  useEffect(() => { const p = state.viewSpec.zoomPreset; if (p && ZOOM_PX[p]) setCamera(prev => ({ ...prev, pxPerDay: ZOOM_PX[p] })); }, [state.viewSpec.zoomPreset]);
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onKeyDown = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); store.setSearchOpen(true); } };
    el.addEventListener('keydown', onKeyDown);
    return () => el.removeEventListener('keydown', onKeyDown);
  }, [store]);

  const layout = useMemo(() => (state.snapshot ? buildTimelineLayout(state.snapshot, state.viewSpec, state.collapsedGroups) : null), [state.snapshot, state.viewSpec, state.collapsedGroups]);
  const activePainCountByEntity = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const pain of state.snapshot?.pains ?? []) if (!pain.presentationMuted && pain.entityId) counts[pain.entityId] = (counts[pain.entityId] ?? 0) + 1;
    return counts;
  }, [state.snapshot]);
  const summaryStats = useMemo(() => {
    let codeAdvanced = 0, unscheduled = 0;
    for (const e of state.snapshot?.entities ?? []) { if (e.advancedByCodeOrCi) codeAdvanced++; if (e.scheduleState === 'tbd') unscheduled++; }
    return { activePains: (state.snapshot?.pains ?? []).filter(p => !p.presentationMuted).length, codeAdvanced, unscheduled };
  }, [state.snapshot]);
  const staleSources = useMemo(() => (state.snapshot?.sources ?? []).filter(s => s.health !== 'fresh'), [state.snapshot]);
  const leafEntity = useMemo<ProjectedEntity | null>(() => (state.viewSpec.verticalLeafEntityId && state.snapshot ? (state.snapshot.entities.find(e => e.id === state.viewSpec.verticalLeafEntityId) ?? null) : null), [state.snapshot, state.viewSpec.verticalLeafEntityId]);
  const hoveredEntity = useMemo<ProjectedEntity | null>(() => (state.hoveredEntityId && state.snapshot ? (state.snapshot.entities.find(e => e.id === state.hoveredEntityId) ?? null) : null), [state.hoveredEntityId, state.snapshot]);
  const clampScrollY = useCallback((rawY: number, totalHeight: number, viewportHeight: number) => Math.max(0, Math.min(Math.max(0, totalHeight + effectiveBottomSafePadding - Math.max(120, viewportHeight - TIMELINE_HEADER_HEIGHT)), rawY)), [effectiveBottomSafePadding]);
  useEffect(() => { const ms = parseCivilDateMs(state.viewSpec.scrollToDate); if (ms !== null) setCamera(prev => ({ ...prev, centerDateMs: ms })); }, [state.viewSpec.scrollToDate]);

  const focusTargetId = state.selectedEntityId ?? state.viewSpec.focusEntityId ?? null;
  useEffect(() => {
    if (!focusTargetId || !layout) return;
    const row = layout.rows.find(r => r.kind === 'entity' && r.entity?.id === focusTargetId);
    if (!row?.entity) return;
    const dateMs = parseCivilDateMs(row.entity.currentPlanDate ?? row.entity.startDate);
    setCamera(prev => {
      const safeVisH = Math.max(60, prev.viewportHeight - TIMELINE_HEADER_HEIGHT - effectiveBottomSafePadding);
      let nextScrollY = prev.scrollY;
      if (row.topY < prev.scrollY) nextScrollY = clampScrollY(row.topY, layout.totalHeight, prev.viewportHeight);
      else if (row.topY + row.height > prev.scrollY + safeVisH) nextScrollY = clampScrollY(row.topY + row.height - safeVisH, layout.totalHeight, prev.viewportHeight);
      let nextCenter = prev.centerDateMs;
      if (dateMs !== null) {
        const halfSpanMs = ((prev.viewportWidth / 2) / prev.pxPerDay) * MS_PER_DAY;
        if (dateMs < prev.centerDateMs - halfSpanMs * 0.85 || dateMs > prev.centerDateMs + halfSpanMs * 0.85) nextCenter = dateMs;
      }
      return nextScrollY === prev.scrollY && nextCenter === prev.centerDateMs ? prev : { ...prev, scrollY: nextScrollY, centerDateMs: nextCenter };
    });
  }, [focusTargetId, layout, effectiveBottomSafePadding, clampScrollY]);

  useEffect(() => {
    const wrap = canvasWrapRef.current;
    if (!wrap) return;
    const syncSize = () => {
      const rect = wrap.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setCamera(prev => Math.abs(prev.viewportWidth - rect.width) < 1 && Math.abs(prev.viewportHeight - rect.height) < 1
          ? prev : { ...prev, viewportWidth: Math.round(rect.width), viewportHeight: Math.round(rect.height) });
      }
    };
    syncSize();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncSize);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [leafEntity]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || leafEntity) { rendererRef.current?.destroy(); rendererRef.current = null; return; }
    const renderer = createTimelineCanvasRenderer(canvas);
    rendererRef.current = renderer;
    return () => { renderer.destroy(); if (rendererRef.current === renderer) rendererRef.current = null; };
  }, [leafEntity]);

  useEffect(() => {
    if (!rendererRef.current || !layout || !state.snapshot || leafEntity) return;
    const draw = () => rendererRef.current?.render(layout, state.snapshot!, state.viewSpec, camera, themeMode, state.selectedEntityId, state.hoveredEntityId);
    if (typeof requestAnimationFrame === 'function') { const raf = requestAnimationFrame(draw); return () => cancelAnimationFrame(raf); }
    draw();
  }, [layout, state.snapshot, state.viewSpec, camera, themeMode, state.selectedEntityId, state.hoveredEntityId, leafEntity]);

  const handleEnterVerticalLeaf = useCallback((entityId: string) => { setHoverCardPinned(false); store.enterVerticalLeaf(entityId, { scrollY: camera.scrollY, centerDateMs: camera.centerDateMs, pxPerDay: camera.pxPerDay }); }, [camera.centerDateMs, camera.pxPerDay, camera.scrollY, store]);
  const handleExitVerticalLeaf = useCallback(() => { const r = store.exitVerticalLeaf(); if (r) setCamera(prev => ({ ...prev, scrollY: r.scrollY, centerDateMs: r.centerDateMs, pxPerDay: r.pxPerDay })); }, [store]);
  const handleToggleLayer = useCallback((layerId: LayerId) => {
    const cur = state.viewSpec.activeLayers;
    const next = cur.includes(layerId) ? cur.filter(id => id !== layerId) : [...cur, layerId];
    if (next.length > 0) void store.updateViewSpec({ activeLayers: next });
  }, [state.viewSpec.activeLayers, store]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || leafEntity) return;
    const onWheel = (e: WheelEvent) => {
      if (!layout) return;
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) setCamera(prev => zoomCameraAtPointer(prev, e.clientX - canvas.getBoundingClientRect().left, e.deltaY < 0 ? 1.15 : 1 / 1.15));
      else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        setCamera(prev => ({ ...prev, centerDateMs: prev.centerDateMs + (delta / prev.pxPerDay) * MS_PER_DAY }));
      } else setCamera(prev => ({ ...prev, scrollY: clampScrollY(prev.scrollY + e.deltaY, layout.totalHeight, prev.viewportHeight) }));
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [clampScrollY, layout, leafEntity]);

  useEffect(() => {
    if (!layout) return;
    setCamera(prev => { const c = clampScrollY(prev.scrollY, layout.totalHeight, prev.viewportHeight); return c === prev.scrollY ? prev : { ...prev, scrollY: c }; });
  }, [clampScrollY, layout?.totalHeight, camera.viewportHeight]);

  const handleCanvasPointerDown = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    dragRef.current = { x: e.clientX, y: e.clientY, centerDateMs: camera.centerDateMs, scrollY: camera.scrollY, moved: false };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  }, [camera.centerDateMs, camera.scrollY]);

  const handleCanvasPointerMove = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const localX = e.clientX - rect.left, localY = e.clientY - rect.top;
    const drag = dragRef.current;
    if (drag && layout) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) > 4) drag.moved = true;
      if (drag.moved) setCamera(prev => ({ ...prev, centerDateMs: drag.centerDateMs - (dx / prev.pxPerDay) * MS_PER_DAY, scrollY: clampScrollY(drag.scrollY - dy, layout.totalHeight, prev.viewportHeight) }));
      return;
    }
    if (!layout || !state.snapshot) return;
    const nextId = hitTestTimelinePoint(layout, state.snapshot, camera, localX, localY).entity?.id ?? null;
    if (nextId) { clearHoverTimer(); if (nextId !== state.hoveredEntityId) { store.hoverEntity(nextId); setHoverPos({ x: localX, y: localY }); } }
    else if (state.hoveredEntityId && !hoverCardPinned) scheduleHoverClear();
  }, [camera, clampScrollY, clearHoverTimer, hoverCardPinned, layout, scheduleHoverClear, state.hoveredEntityId, state.snapshot, store]);

  const handleCanvasPointerUp = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current; dragRef.current = null;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    if (!drag || drag.moved || !layout || !state.snapshot) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const hit = hitTestTimelinePoint(layout, state.snapshot, camera, e.clientX - rect.left, e.clientY - rect.top);
    if (hit.row?.kind === 'group' && hit.row.groupId) store.toggleGroup(hit.row.groupId);
    else if (hit.entity) store.selectEntity(hit.entity.id);
  }, [camera, layout, state.snapshot, store]);

  const handleCanvasDoubleClick = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!layout || !state.snapshot) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const hit = hitTestTimelinePoint(layout, state.snapshot, camera, e.clientX - rect.left, e.clientY - rect.top);
    if (hit.entity) handleEnterVerticalLeaf(hit.entity.id);
  }, [camera, handleEnterVerticalLeaf, layout, state.snapshot]);

  const fetchJson = useCallback(async (path: string, init?: RequestInit): Promise<Record<string, unknown>> => {
    const fn = fetchImpl ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : undefined);
    if (!fn) return { ok: false, reason: 'fetch unavailable' };
    const res = await fn(`${basePath.replace(/\/+$/, '')}${path}`, { headers: { 'content-type': 'application/json' }, ...init });
    return { ...((await res.json().catch(() => ({}))) as Record<string, unknown>), status: res.status };
  }, [basePath, fetchImpl]);

  const handleQueryFacts = useCallback(async (query: string) => formatToolTakeaway(query, await store.invokeTool('worknerve_query_facts', { searchQuery: query })), [store]);
  const handleScanLocalGit = useCallback(async () => {
    if (scanningL0) return;
    setScanningL0(true);
    try {
      const res = await store.invokeTool('worknerve_sync_source', { sourceId: 'l0-local-git', includeCalendarDays: true });
      await store.refresh();
      if (res.ok === false) store.setLastToast(`扫描失败：${String(res.error ?? res.message ?? '未知错误')}`);
      else {
        const count = Number(res.ingestedFacts ?? res.entityCount ?? store.getState().snapshot?.entities.length ?? 0);
        store.setLastToast(count > 0 ? `已扫描本机 Git，同步 ${count} 条动态` : '已完成本机 Git 扫描，未发现新仓库或动态');
      }
    } catch (err) { store.setLastToast(`扫描异常：${err instanceof Error ? err.message : String(err)}`); }
    finally { setScanningL0(false); }
  }, [scanningL0, store]);

  const hoverCardWidth = Math.min(312, Math.max(200, camera.viewportWidth - 24));
  const isAbnormalFiltered = Boolean(state.viewSpec.filterEpistemic?.length);

  return (
    <div ref={containerRef} className="wn-v2-root" data-wn-theme={themeMode} data-testid="wn-v2-app" tabIndex={-1}>
      <header data-testid="wn-topbar" style={{ flex: 'none', display: 'flex', flexDirection: 'column', minWidth: 0, background: 'var(--wn-bg-page, #ffffff)' }}>
        <div className="wn-head" style={{ minWidth: 0, overflow: 'hidden' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            <span className="wn-logo" aria-hidden="true">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 6.2 9 3.8l6 2.4 5.5-2.4v13.6L15 20.2l-6-2.4-5.5 2.4Z" /><line x1="9" y1="3.8" x2="9" y2="17.8" /><line x1="15" y1="6.2" x2="15" y2="20.2" /></svg>
            </span>
            <strong style={{ fontSize: 15.5, fontWeight: 700, letterSpacing: '-0.3px', color: 'var(--wn-text-primary, #111827)' }}>WorkNerve</strong>
            <span aria-hidden="true" style={{ color: 'var(--wn-text-muted, #94a3b8)', fontSize: 14 }}>/</span>
            <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--wn-text-body, #334155)', whiteSpace: 'nowrap' }}>业务地图</span>
          </div>
          <CustomSelect<ViewGroupBy> testId="wn-groupby-select" ariaLabel="时间轴分组维度" value={state.viewSpec.groupBy} options={GROUP_OPTIONS} onChange={groupBy => void store.updateViewSpec({ groupBy, reason: `切换分组:${groupBy}` })} />
          <div style={{ flex: 1, minWidth: 6 }} />
          <div role="group" aria-label="缩放尺度" className="wn-seg">
            {ZOOM_ITEMS.map(z => (
              <button key={z.preset} type="button" data-testid={`wn-zoom-${z.preset}`} aria-pressed={(state.viewSpec.zoomPreset ?? 'week') === z.preset} onClick={() => { setCamera(prev => ({ ...prev, pxPerDay: ZOOM_PX[z.preset] })); void store.updateViewSpec({ zoomPreset: z.preset }); }}>{z.label}</button>
            ))}
          </div>
          <button type="button" data-testid="wn-search-toggle" onClick={() => store.setSearchOpen(!state.searchOpen)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 30, padding: '0 11px', borderRadius: 999, fontSize: 12, fontWeight: 500, cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0, border: state.searchOpen ? '1px solid var(--wn-accent-line, #a7d9cf)' : '1px solid var(--wn-border-hairline, #eaf0f5)', background: state.searchOpen ? 'var(--wn-accent-soft, #e7f5f2)' : 'var(--wn-bg-rail, #f4f6f9)', color: state.searchOpen ? 'var(--wn-accent, #0b7a6b)' : 'var(--wn-text-secondary, #526072)' }}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><line x1="15.3" y1="15.3" x2="20" y2="20" /></svg>
            <span>搜索 (Ctrl+F)</span>
          </button>
          <button type="button" data-testid="wn-open-login-modal" onClick={() => store.setLoginModal(true, 'everyday')} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 30, padding: '0 10px', borderRadius: 8, fontSize: 12.5, fontWeight: 500, cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0, border: '1px solid transparent', background: state.loginModalOpen ? 'var(--wn-bg-subtle, #edf1f5)' : 'transparent', color: 'var(--wn-text-body, #334155)' }}>
            <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: '50%', flexShrink: 0, background: staleSources.length > 0 ? 'var(--wn-pain-warning, #a14807)' : 'var(--wn-accent, #0b7a6b)' }} />
            <span>连接与维护</span>
          </button>
        </div>

        <div className="wn-ribbon" style={{ minWidth: 0, overflowX: 'auto', overflowY: 'hidden', fontSize: 12, whiteSpace: 'nowrap' }}>
          <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--wn-text-secondary, #526072)', flexShrink: 0 }}>图层</span>
          <div role="group" aria-label="图层开关" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
            {LAYER_IDS.map(layer => (
              <button key={layer} type="button" data-testid={`wn-layer-${layer}`} style={layerChipStyle(state.viewSpec.activeLayers.includes(layer))} onClick={() => handleToggleLayer(layer)}>{LAYER_LABELS[layer]}</button>
            ))}
          </div>
          <span aria-hidden="true" style={{ width: 1, height: 14, background: 'var(--wn-border-strong, #dde4ec)', flexShrink: 0 }} />
          <button type="button" style={metricBtnStyle('var(--wn-pain-warning, #a14807)')} onClick={() => void store.updateViewSpec(isAbnormalFiltered ? { filterEpistemic: [], reason: '恢复全部状态' } : { filterEpistemic: ['drifted', 'blind'], reason: '查看痛点' })}>痛点 {summaryStats.activePains}</button>
          <button type="button" style={metricBtnStyle('var(--wn-accent, #0b7a6b)')} onClick={() => void store.updateViewSpec({ groupBy: 'risk', reason: '查看代码推进' })}>代码已推进 {summaryStats.codeAdvanced}</button>
          <span style={{ fontSize: 12, color: 'var(--wn-text-muted, #94a3b8)', padding: '0 2px', flexShrink: 0 }}>未排期 {summaryStats.unscheduled}</span>
          {layout && layout.hiddenByFilterCount > 0 && (
            <button type="button" data-testid="wn-hidden-filter-badge" onClick={() => void store.updateViewSpec({ filterWorkModes: [], filterEpistemic: [], searchQuery: '', reason: '清除筛选' })}
              style={{ height: 22, padding: '0 9px', borderRadius: 999, border: '1px solid var(--wn-pain-warning, #a14807)', background: 'var(--wn-pain-warning-bg, #fef3e2)', color: 'var(--wn-pain-warning, #a14807)', fontSize: 11.5, fontWeight: 600, cursor: 'pointer', flexShrink: 0 }}>
              已筛选隐藏 {layout.hiddenByFilterCount} 项 · 清除
            </button>
          )}
          {staleSources.length > 0 && (
            <button type="button" data-testid="wn-stale-source-pill" onClick={() => store.setLoginModal(true, 'everyday')}
              style={{ height: 22, padding: '0 9px', borderRadius: 999, border: '1px dashed var(--wn-border-strong, #dde4ec)', background: 'var(--wn-bg-rail, #f4f6f9)', color: 'var(--wn-text-secondary, #526072)', fontSize: 11.5, cursor: 'pointer', flexShrink: 0 }}>
              {staleSources.length} 源待续登
            </button>
          )}
          <div style={{ flex: 1, minWidth: 8 }} />
          <div aria-label="阶段图例" style={{ display: 'inline-flex', alignItems: 'center', gap: 10, flexShrink: 0, color: 'var(--wn-text-secondary, #526072)', fontSize: 11.5 }}>
            {LEGEND_ITEMS.map(item => (
              <span key={item.label} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <span aria-hidden="true" style={{ width: 14, height: 8, borderRadius: 3, background: item.bg, border: `1px solid ${item.border}` }} />
                <span>{item.label}</span>
              </span>
            ))}
          </div>
        </div>
      </header>

      {state.searchOpen && (
        <div style={{ padding: '6px 16px', borderBottom: '1px solid var(--wn-border-hairline, #eaf0f5)', background: 'var(--wn-bg-page, #ffffff)' }}>
          <ContainerSearchBar open={state.searchOpen} query={state.viewSpec.searchQuery ?? ''} matchCount={layout?.visibleEntities ?? 0} onQueryChange={q => void store.updateViewSpec({ searchQuery: q })} onClose={() => store.setSearchOpen(false)} />
        </div>
      )}

      {(state.error || state.lastToast) && (
        <div data-testid="wn-status-pills" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '5px 16px', borderBottom: '1px solid var(--wn-border-hairline, #eaf0f5)', background: 'var(--wn-bg-page, #ffffff)', fontSize: 12 }}>
          {state.error && (
            <div role="alert" data-testid="wn-error-pill" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '2px 10px', borderRadius: 999, background: 'var(--wn-pain-danger-bg, #fdeceb)', color: 'var(--wn-pain-danger, #c0392b)' }}>
              <span>{state.error}</span>
              <button type="button" onClick={() => void store.refresh()} style={{ border: 'none', background: 'transparent', color: 'inherit', textDecoration: 'underline', cursor: 'pointer', fontSize: 11, padding: 0 }}>重试</button>
            </div>
          )}
          {state.lastToast && (
            <div role="status" data-testid="wn-toast-pill" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '2px 10px', borderRadius: 999, background: 'var(--wn-accent-soft, #e7f5f2)', color: 'var(--wn-accent, #0b7a6b)' }}>
              <span>{state.lastToast}</span>
              <button type="button" aria-label="关闭提示" onClick={() => store.setLastToast(null)} style={{ border: 'none', background: 'transparent', color: 'inherit', cursor: 'pointer', fontSize: 12, padding: 0 }}>×</button>
            </div>
          )}
        </div>
      )}

      {leafEntity && state.snapshot ? (
        <div style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
          <VerticalLeafTimeline entity={leafEntity} snapshot={state.snapshot} onBack={handleExitVerticalLeaf}
            onAckPain={(entityId, painId) => void store.ackPain(entityId, painId)} onSelectRelated={handleEnterVerticalLeaf}
            bottomSafePadding={effectiveBottomSafePadding} spatialBackDepth={state.spatialBackStack.length} escapeDisabled={state.loginModalOpen} />
        </div>
      ) : (
        <div className="wn-split-body">
          <div className="wn-tree-pane">
            <div data-testid="wn-tree-header" style={{ flex: 'none', height: TIMELINE_HEADER_HEIGHT, boxSizing: 'border-box', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 2, padding: '0 16px', borderBottom: '1px solid var(--wn-border-strong, #dde4ec)', background: 'var(--wn-bg-page, #ffffff)' }}>
              <div style={{ fontSize: 13.5, fontWeight: 650, color: 'var(--wn-text-primary, #111827)', lineHeight: '18px' }}>{formatYearMonth(camera.centerDateMs)}</div>
              <div style={{ fontSize: 11.5, color: 'var(--wn-text-muted, #94a3b8)', lineHeight: '16px' }}>{layout ? `共 ${layout.visibleEntities} 项` : '加载中…'}</div>
            </div>
            <div style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
              {layout ? (
                <HierarchyTree rows={layout.rows} prefixY={layout.prefixY} totalHeight={layout.totalHeight} scrollY={camera.scrollY}
                  viewportHeight={Math.max(120, camera.viewportHeight - TIMELINE_HEADER_HEIGHT)} bottomSafePadding={effectiveBottomSafePadding}
                  totalEntities={state.snapshot?.entities.length ?? 0} selectedEntityId={state.selectedEntityId} hoveredEntityId={state.hoveredEntityId}
                  activePainCountByEntity={activePainCountByEntity} onToggleGroup={store.toggleGroup} onSelectEntity={store.selectEntity}
                  onHoverEntity={store.hoverEntity} onEnterVerticalLeaf={handleEnterVerticalLeaf}
                  onScrollYChange={nextY => setCamera(prev => ({ ...prev, scrollY: clampScrollY(nextY, layout.totalHeight, prev.viewportHeight) }))} />
              ) : (
                <div style={{ padding: 16, color: 'var(--wn-text-muted, #94a3b8)' }}>{state.loading ? '加载工作台快照中…' : '暂无工作台数据'}</div>
              )}
            </div>
          </div>
          <div ref={canvasWrapRef} className="wn-canvas-pane">
            <canvas ref={canvasRef} data-testid="wn-timeline-canvas"
              onPointerDown={handleCanvasPointerDown} onPointerMove={handleCanvasPointerMove} onPointerUp={handleCanvasPointerUp}
              onPointerLeave={() => { if (!hoverCardPinned) scheduleHoverClear(); }} onDoubleClick={handleCanvasDoubleClick}
              style={{ display: 'block', width: '100%', height: '100%', cursor: dragRef.current?.moved ? 'grabbing' : 'grab' }} />
            {state.snapshot && state.snapshot.entities.length === 0 && (
              <div data-testid="wn-empty-state-cta" style={{ position: 'absolute', inset: `${TIMELINE_HEADER_HEIGHT}px 16px ${effectiveBottomSafePadding}px`, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none', zIndex: 10 }}>
                <div style={{ pointerEvents: 'auto', textAlign: 'center', padding: '18px 22px', borderRadius: 12, background: 'var(--wn-bg-page, #ffffff)', border: '1px solid var(--wn-border-strong, #dde4ec)', boxShadow: 'var(--wn-shadow-float, 0 12px 32px rgba(15,23,42,0.10))', display: 'flex', flexDirection: 'column', gap: 10, maxWidth: 390 }}>
                  <div style={{ fontSize: 14, fontWeight: 650, color: 'var(--wn-text-primary, #111827)' }}>尚未扫描到需求动态 · 立即扫描本机 Git / 连接平台</div>
                  <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
                    <button type="button" data-testid="wn-scan-local-git" disabled={scanningL0} style={{ ...primaryBtnStyle, opacity: scanningL0 ? 0.65 : 1, cursor: scanningL0 ? 'wait' : 'pointer' }} onClick={() => void handleScanLocalGit()}>{scanningL0 ? '正在扫描本机 Git…' : '扫描本机 Git'}</button>
                    <button type="button" style={subtleBtnStyle} onClick={() => store.setLoginModal(true, 'everyday')}>连接平台</button>
                  </div>
                </div>
              </div>
            )}
            {hoveredEntity && hoverPos && (
              <div data-testid="wn-hover-detail-card"
                onMouseEnter={() => { clearHoverTimer(); setHoverCardPinned(true); }} onMouseLeave={() => { setHoverCardPinned(false); scheduleHoverClear(); }}
                style={{ position: 'absolute', boxSizing: 'border-box', width: hoverCardWidth, padding: '12px 14px', borderRadius: 12, zIndex: 40, pointerEvents: 'auto', left: Math.max(12, Math.min(hoverPos.x + 14, camera.viewportWidth - hoverCardWidth - 12)), top: Math.max(TIMELINE_HEADER_HEIGHT + 8, Math.min(hoverPos.y + 12, camera.viewportHeight - effectiveBottomSafePadding - 220)), background: 'var(--wn-bg-page, #ffffff)', border: '1px solid var(--wn-border-strong, #dde4ec)', boxShadow: 'var(--wn-shadow-float, 0 12px 32px rgba(15,23,42,0.10))', display: 'flex', flexDirection: 'column', gap: 7 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <WorkModeGlyph mode={hoveredEntity.workMode} />
                  <strong style={{ flex: 1, fontSize: 13.5, fontWeight: 650, color: 'var(--wn-text-primary, #111827)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{hoveredEntity.title}</strong>
                  <EpistemicPill state={hoveredEntity.epistemicState} staleSource={hoveredEntity.staleSource} />
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                  <CopyChip value={hoveredEntity.id} />
                  {hoveredEntity.linkedIds[0] && <CopyChip value={hoveredEntity.linkedIds[0]} />}
                </div>
                <div style={{ fontSize: 12, color: 'var(--wn-text-secondary, #526072)' }}>展示：{hoveredEntity.displayStatus} · 门户：{hoveredEntity.portalStatus} · 排期：{hoveredEntity.currentPlanDate ?? '未排期'}</div>
                {hoveredEntity.advancedByCodeOrCi && (
                  <div data-testid="wn-hover-a4-note" style={{ padding: '5px 8px', borderRadius: 7, fontSize: 11.5, background: 'var(--wn-accent-soft, #e7f5f2)', color: 'var(--wn-accent, #0b7a6b)', border: '1px solid var(--wn-accent-line, #a7d9cf)' }}>
                    {hoveredEntity.portalNotYetUpdatedNote ?? '由代码/构建事实推进 · 门户尚未更新'}
                  </div>
                )}
                <button type="button" style={{ ...primaryBtnStyle, alignSelf: 'flex-start' }} onClick={() => handleEnterVerticalLeaf(hoveredEntity.id)}>查看纵向动态 ↳</button>
              </div>
            )}
          </div>
        </div>
      )}

      <BottomCapsule dshCtx={dshCtx} viewSpec={state.viewSpec} canUndoView={state.canUndoView} selectedEntityId={state.selectedEntityId} lastTakeaway={state.lastTakeaway}
        onApplyViewSpec={patch => void store.updateViewSpec(patch)} onUndoView={() => void store.undoViewSpec()}
        onJumpToday={() => setCamera(prev => ({ ...prev, centerDateMs: Date.now() }))} onQueryFacts={handleQueryFacts}
        onLatchSession={(sid, eid) => store.latchSession(sid, eid, true)}
        onPromoteSession={async (sid, eid) => { await store.promoteSession(sid, eid ?? state.selectedEntityId); }} onSetTakeaway={store.setLastTakeaway} />

      <UnifiedLoginModal open={state.loginModalOpen} initialTab={state.loginModalTab} sources={state.snapshot?.sources ?? []} anchorRef={containerRef}
        onClose={() => store.setLoginModal(false)}
        onSubmitLogin={async (payload: UnifiedLoginSubmitPayload) => (await store.submitLogin(payload as unknown as Record<string, unknown>)) as unknown as UnifiedLoginResult}
        onProbeOss={async (url, hint) => (await fetchJson('/sources/probe-oss', { method: 'POST', body: JSON.stringify({ url, platformHint: hint }) })) as unknown as UnifiedOssProbeResult}
        onDryRunPortal={async payload => (await fetchJson('/portal/dry-run', { method: 'POST', body: JSON.stringify(payload) })) as unknown as UnifiedPortalDryRunResult}
        onGitOpsAction={async (action: UnifiedGitOpsAction, payload) => (await fetchJson(`/gitops/${action}`, { method: 'POST', body: JSON.stringify(payload ?? {}) })) as unknown as UnifiedGitOpsResult}
        onExportProfile={async () => (await fetchJson('/profile/export', { method: 'GET' })) as unknown as UnifiedProfileExportResult} />
    </div>
  );
}
