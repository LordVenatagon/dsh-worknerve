import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { LAYER_IDS, type LayerId, type ProjectedEntity, type ProjectedWorkspaceSnapshot, type SourceWatermark, type ViewGroupBy, type ViewSpecV2, type ViewZoomPreset } from '@worknerve/contracts/kernel';
import { ensureWorkNerveV2Styles, resolveDshThemeMode } from './tokens.ts';
import { createWorkNerveV2Store, type WorkNerveV2Store } from './store.ts';
import { MS_PER_DAY, TIMELINE_HEADER_HEIGHT, buildTimelineLayout, createTimelineCanvasRenderer, hitTestTimelinePoint, parseCivilDateMs, resolveTimelineLod, zoomCameraAtPointer, type TimelineCamera, type TimelineCanvasRenderer } from './timeline-engine.ts';
import { CopyChip, CustomSelect, EpistemicPill, OwnerDocumentPortal, WorkModeGlyph, formatScheduleStateLabel, formatStatusLabel, type CustomSelectOption } from './primitives.tsx';
import { HierarchyTree } from './HierarchyTree.tsx';
import { VerticalLeafTimeline } from './VerticalLeafTimeline.tsx';
import { UnifiedLoginModal, type ConnectedSourceInventoryItem, type PlatformHint, type UnifiedGitOpsAction, type UnifiedGitOpsResult, type UnifiedLoginPrefill, type UnifiedLoginResult, type UnifiedLoginSubmitPayload, type UnifiedOssProbeResult, type UnifiedPortalDryRunResult, type UnifiedProfileExportResult } from './UnifiedLoginModal.tsx';
import { BottomCapsule } from './BottomCapsule.tsx';
import { ColdStartDiscoveryCard, MapWayfindingBar, STAGE_LEGEND_ITEMS, createCameraAnimator, prefersReducedMotion } from './motion-and-coldstart.tsx';

/** Layer 4 Track B: Zen Single-Bar Top Chrome + Full-Width Layered Hybrid Stage + Omni-Island Shell. */

const RESTING_BOTTOM_SAFE_PADDING = 72;
const ZOOM_PX: Readonly<Record<ViewZoomPreset, number>> = Object.freeze({ day: 64, week: 22, month: 8.5, quarter: 4 });
const ZOOM_ITEMS: readonly Readonly<{ preset: ViewZoomPreset; label: string }>[] = Object.freeze([{ preset: 'day', label: '日' }, { preset: 'week', label: '周' }, { preset: 'month', label: '月' }, { preset: 'quarter', label: '季' }]);
const GROUP_OPTIONS: readonly CustomSelectOption<ViewGroupBy>[] = Object.freeze([{ value: 'flat', label: '自由地图（默认）' }, { value: 'risk', label: '按风险归类' }, { value: 'release-train', label: '按交付批次' }, { value: 'space', label: '按业务空间' }, { value: 'owner', label: '按协作人' }]);
const LAYER_LABELS: Readonly<Record<LayerId, string>> = Object.freeze({ delivery: '交付', code: '代码', ci: '构建', calendar: '日历', pain: '风险预警', personal: '个人' });

export type WorkNerveV2AppProps = Readonly<{ store?: WorkNerveV2Store; dshCtx?: any; basePath?: string; themeId?: string | null; initialSnapshot?: ProjectedWorkspaceSnapshot; initialViewSpec?: ViewSpecV2; fetchImpl?: typeof fetch; enableSse?: boolean }>;

const SUMMARY_REPS: readonly [RegExp, string][] = [
  [/\(\s*ci\.deploy\.sit\s*:\s*(?:failure|failed)\s*\)/gi, '（测试环境发布失败）'], [/\(\s*ci\.deploy\.uat\s*:\s*(?:failure|failed)\s*\)/gi, '（预发环境发布失败）'],
  [/\(\s*ci\.deploy\.prod\s*:\s*(?:failure|failed)\s*\)/gi, '（正式环境发布失败）'], [/\bci\.deploy\.sit\b/gi, '测试环境发布'],
  [/\bci\.deploy\.uat\b/gi, '预发环境发布'], [/\bci\.deploy\.prod\b/gi, '正式环境发布'], [/\bvcs\.merge\b/gi, '代码合入'],
  [/\bportal\.lifecycle\b/gi, '门户状态'], [/\s*\[anchored=([^,\]]+),\s*fanout=(\d+)\]/gi, '（波及 $2 项关联）'], [/\(fail-closed drifted\)/gi, '（已保护性标记偏离）']
];
const readDshCtxTheme = (dshCtx: any): 'dark' | 'light' => {
  try {
    const t = dshCtx?.theme?.getTheme?.();
    if (typeof t === 'string') return resolveDshThemeMode(t);
    if (t && typeof t === 'object') return resolveDshThemeMode(String(t?.active?.colorScheme ?? t?.active?.id ?? t?.preference ?? 'light'));
  } catch { /* ignore */ }
  return resolveDshThemeMode(dshCtx?.theme?.current ?? dshCtx?.theme?.id ?? null);
};
const humanizeSummaryText = (raw: string): string => SUMMARY_REPS.reduce((acc, [re, rep]) => acc.replace(re, rep), raw);
function formatToolTakeaway(query: string, res: Readonly<Record<string, unknown>>): { text: string; topEntityId: string | null } {
  if (!res || res.ok === false) return { text: `查询未命中：${typeof res?.error === 'string' ? res.error : query}`, topEntityId: null };
  const entities = Array.isArray(res.entities) ? (res.entities as Array<Record<string, unknown>>) : [];
  const pains = Array.isArray(res.activePains) ? (res.activePains as Array<Record<string, unknown>>) : [];
  const topEntityId = typeof entities[0]?.id === 'string' ? String(entities[0].id) : null;
  const head = entities.length > 0
    ? `命中 ${entities.length} 项：${entities.slice(0, 2).map(e => `${String(e.id ?? '')} ${String(e.title ?? '')} [${formatStatusLabel(String(e.displayStatus ?? ''))}${typeof e.currentPlanDate === 'string' ? ` · 排期 ${e.currentPlanDate}` : ''}]${e.advancedByCodeOrCi ? '（进展已自动推进·门户未更新）' : ''}`).join('；')}`
    : `未找到与「${query}」直接匹配的事项。`;
  return { text: pains.length > 0 ? `${head}\n风险提醒 ${pains.length} 项：${humanizeSummaryText(String(pains[0]?.summary ?? ''))}` : head, topEntityId };
}
const stripSourcePrefix = (id: string): string => id.replace(/^(?:gitlab|jenkins|github|ical|portal):/i, '');
function inferExpiredPrefill(src: SourceWatermark | undefined): UnifiedLoginPrefill | null {
  if (!src) return null;
  const k = `${src.kind} ${src.sourceId}`.toLowerCase();
  const platform: PlatformHint = k.includes('gitlab') ? 'gitlab' : k.includes('github') ? 'github' : k.includes('jenkins') ? 'jenkins' : (k.includes('ical') || k.includes('calendar')) ? 'ical' : 'portal';
  const bare = stripSourcePrefix(src.sourceId);
  return { platform, ...(bare.includes('.') ? { url: bare.includes('://') ? bare : `https://${bare}` } : {}) };
}
const layerToggleStyle = (active: boolean): React.CSSProperties => ({ height: 24, padding: '0 9px', borderRadius: 6, fontSize: 12, fontWeight: active ? 600 : 500, cursor: 'pointer', whiteSpace: 'nowrap', border: active ? '1px solid var(--wn-accent-line, #a7d9cf)' : '1px solid var(--wn-border-hairline, #eaf0f5)', background: active ? 'var(--wn-accent-soft, #e7f5f2)' : 'transparent', color: active ? 'var(--wn-accent, #0b7a6b)' : 'var(--wn-text-secondary, #526072)' });
const primaryBtnStyle: React.CSSProperties = { height: 28, padding: '0 12px', borderRadius: 8, border: 'none', fontSize: 12, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap', background: 'var(--wn-accent-active, #0b7a6b)', color: 'var(--wn-accent-on, #ffffff)' };

export function WorkNerveV2App(props: WorkNerveV2AppProps): React.ReactElement {
  const { dshCtx, themeId, basePath = '/__worknerve/v2', fetchImpl } = props;
  const ownedStoreRef = useRef<WorkNerveV2Store | null>(null);
  if (!props.store && !ownedStoreRef.current) ownedStoreRef.current = createWorkNerveV2Store({ basePath, initialSnapshot: props.initialSnapshot, initialViewSpec: props.initialViewSpec, fetchImpl, enableSse: props.enableSse ?? !props.initialSnapshot });
  const store = props.store ?? ownedStoreRef.current!;
  useEffect(() => () => { ownedStoreRef.current?.destroy(); ownedStoreRef.current = null; }, []);

  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const containerRef = useRef<HTMLDivElement | null>(null), stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null), rendererRef = useRef<TimelineCanvasRenderer | null>(null);
  const capsuleInputRef = useRef<HTMLInputElement | null>(null), viewTriggerRef = useRef<HTMLButtonElement | null>(null), viewPopoverRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ x: number; y: number; centerDateMs: number; scrollY: number; moved: boolean; lastX: number; lastY: number; lastT: number; vx: number; vy: number } | null>(null);
  const dragRafRef = useRef<number | null>(null), pendingCamRef = useRef<TimelineCamera | null>(null);
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null), exitLeafTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null), returnStageTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seededEvalCenterRef = useRef(Boolean(props.initialSnapshot)), lastAutoFocusedRef = useRef<string | null>(null);

  const [hoverCard, setHoverCard] = useState<{ entityId: string; x: number; y: number } | null>(null), [hoverCardPinned, setHoverCardPinned] = useState(false);
  const [isDraggingCanvas, setIsDraggingCanvas] = useState(false), [capsuleFocused, setCapsuleFocused] = useState(false);
  const [viewMenuOpen, setViewMenuOpen] = useState(false), [viewMenuPos, setViewMenuPos] = useState<{ top: number; left: number } | null>(null);
  const [liveSearch, setLiveSearch] = useState<string | null>(null), [clearSignal, setClearSignal] = useState(0);
  const [exitingLeaf, setExitingLeaf] = useState<ProjectedEntity | null>(null), [returningToStage, setReturningToStage] = useState(false);
  const [loginPrefill, setLoginPrefill] = useState<UnifiedLoginPrefill | null>(null);
  const [camera, setCamera] = useState<TimelineCamera>(() => ({ centerDateMs: props.initialSnapshot?.evalTimeMs ?? Date.now(), pxPerDay: ZOOM_PX[state.viewSpec.zoomPreset ?? 'day'], scrollY: 0, viewportWidth: 1200, viewportHeight: 620, bottomSafePadding: RESTING_BOTTOM_SAFE_PADDING }));
  const capsuleClearancePx = state.lastTakeaway && capsuleFocused ? 148 : state.lastTakeaway ? 116 : capsuleFocused ? 98 : 62;
  const dockStacked = !state.viewSpec.verticalLeafEntityId && !exitingLeaf && (state.snapshot?.entities.length ?? 0) > 0 && camera.viewportWidth <= 1140;
  const baseBottomSafePadding = state.lastTakeaway && capsuleFocused ? 148 : state.lastTakeaway ? 118 : capsuleFocused ? 102 : RESTING_BOTTOM_SAFE_PADDING;
  const effectiveBottomSafePadding = dockStacked ? Math.max(baseBottomSafePadding, capsuleClearancePx + 46) : baseBottomSafePadding;
  const cameraRef = useRef(camera), prevCameraStateRef = useRef(camera);
  if (prevCameraStateRef.current !== camera) { prevCameraStateRef.current = camera; cameraRef.current = camera; }
  const latestRenderInputsRef = useRef<{ layout: ReturnType<typeof buildTimelineLayout> | null; snapshot: ProjectedWorkspaceSnapshot | null; viewSpec: ViewSpecV2; themeMode: 'dark' | 'light'; selectedEntityId: string | null; hoveredEntityId: string | null; activeLeaf: boolean }>({ layout: null, snapshot: null, viewSpec: state.viewSpec, themeMode: 'light', selectedEntityId: null, hoveredEntityId: null, activeLeaf: false });
  const resolveWin = () => containerRef.current?.ownerDocument?.defaultView ?? (typeof window !== 'undefined' ? window : null);
  const animator = useMemo(() => createCameraAnimator(() => containerRef.current?.ownerDocument?.defaultView ?? (typeof window !== 'undefined' ? window : null)), []);
  const prevZoomPresetRef = useRef(state.viewSpec.zoomPreset);

  const paintCanvasDirect = useCallback((nextCam: TimelineCamera) => {
    cameraRef.current = nextCam; const r = rendererRef.current, inp = latestRenderInputsRef.current;
    if (r && inp.layout && inp.snapshot && !inp.activeLeaf) r.render(inp.layout, inp.snapshot, inp.viewSpec, nextCam, inp.themeMode, inp.selectedEntityId, inp.hoveredEntityId);
  }, []);
  const cancelDragRaf = useCallback(() => {
    if (dragRafRef.current !== null) { const w = resolveWin(); (w?.cancelAnimationFrame?.bind(w) ?? (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : null))?.(dragRafRef.current); dragRafRef.current = null; }
    pendingCamRef.current = null;
  }, []);
  const scheduleHorizontalPaint = useCallback((nextCam: TimelineCamera) => {
    cameraRef.current = nextCam; pendingCamRef.current = nextCam;
    if (dragRafRef.current !== null) return;
    const w = resolveWin(), req = w?.requestAnimationFrame?.bind(w) ?? (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
    if (!req) { pendingCamRef.current = null; paintCanvasDirect(nextCam); return; }
    dragRafRef.current = req(() => { dragRafRef.current = null; const cam = pendingCamRef.current; pendingCamRef.current = null; if (cam) paintCanvasDirect(cam); });
  }, [paintCanvasDirect]);
  const applyCamera = useCallback((updater: (prev: TimelineCamera) => TimelineCamera, commitReact = false) => {
    const prev = cameraRef.current, next = updater(prev);
    if (next === prev) { if (commitReact) setCamera(next); return; }
    if (!commitReact && next.scrollY === prev.scrollY && next.viewportWidth === prev.viewportWidth && next.viewportHeight === prev.viewportHeight && next.bottomSafePadding === prev.bottomSafePadding) paintCanvasDirect(next);
    else { cameraRef.current = next; setCamera(next); }
  }, [paintCanvasDirect]);

  const clearHoverTimer = useCallback(() => { if (hoverTimerRef.current !== null) { clearTimeout(hoverTimerRef.current); hoverTimerRef.current = null; } }, []);
  const scheduleHoverClear = useCallback(() => { clearHoverTimer(); hoverTimerRef.current = setTimeout(() => { hoverTimerRef.current = null; setHoverCard(null); store.hoverEntity(null); }, 200); }, [clearHoverTimer, store]);
  const handleTreeHoverEntity = useCallback((entityId: string | null) => { clearHoverTimer(); setHoverCardPinned(false); setHoverCard(null); store.hoverEntity(entityId); }, [clearHoverTimer, store]);
  useEffect(() => () => { clearHoverTimer(); animator.cancel(); cancelDragRaf(); if (exitLeafTimerRef.current !== null) clearTimeout(exitLeafTimerRef.current); if (returnStageTimerRef.current !== null) clearTimeout(returnStageTimerRef.current); }, [animator, cancelDragRaf, clearHoverTimer]);
  useEffect(() => { setCamera(() => { const b = cameraRef.current; return b.bottomSafePadding === effectiveBottomSafePadding ? b : { ...b, bottomSafePadding: effectiveBottomSafePadding }; }); }, [effectiveBottomSafePadding]);
  useEffect(() => { if (!seededEvalCenterRef.current && state.snapshot?.evalTimeMs) { seededEvalCenterRef.current = true; setCamera(() => ({ ...cameraRef.current, centerDateMs: state.snapshot!.evalTimeMs })); } }, [state.snapshot]);

  const [domThemeOverride, setDomThemeOverride] = useState<'dark' | 'light' | null>(null), [hostTheme, setHostTheme] = useState<'dark' | 'light'>(() => readDshCtxTheme(dshCtx));
  const themeMode: 'dark' | 'light' = domThemeOverride ?? (typeof themeId === 'string' ? resolveDshThemeMode(themeId) : hostTheme);
  const themeModeRef = useRef(themeMode); themeModeRef.current = themeMode;
  useEffect(() => { setDomThemeOverride(null); }, [themeId]);
  useEffect(() => {
    setHostTheme(readDshCtxTheme(dshCtx));
    const syncHost = () => { setHostTheme(readDshCtxTheme(dshCtx)); setDomThemeOverride(null); };
    const offs = [dshCtx?.theme?.onDidChange?.(syncHost), dshCtx?.theme?.subscribe?.(syncHost)];
    return () => { for (const o of offs) { try { if (typeof o === 'function') o(); else o?.dispose?.(); } catch { /* ignore */ } } };
  }, [dshCtx]);
  useEffect(() => { const el = containerRef.current; if (!el || typeof MutationObserver === 'undefined') return; const mo = new MutationObserver(() => { const attr = el.getAttribute('data-wn-theme'); if ((attr === 'dark' || attr === 'light') && attr !== themeModeRef.current) setDomThemeOverride(attr); }); mo.observe(el, { attributes: true, attributeFilter: ['data-wn-theme'] }); return () => mo.disconnect(); }, []);
  useEffect(() => { ensureWorkNerveV2Styles(containerRef.current?.ownerDocument); }, []);
  useEffect(() => { const p = state.viewSpec.zoomPreset; if (p && ZOOM_PX[p] && prevZoomPresetRef.current !== p) { prevZoomPresetRef.current = p; animator.glideTo(() => cameraRef.current, applyCamera, { pxPerDay: ZOOM_PX[p] }, 240); } }, [state.viewSpec.zoomPreset, animator, applyCamera]);
  useEffect(() => { if (state.viewSpec.focusEntityId && liveSearch !== null) setLiveSearch(null); }, [state.viewSpec.focusEntityId]);
  useEffect(() => {
    const el = containerRef.current; if (!el) return;
    const onKeyDown = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'f' || e.key.toLowerCase() === 'k')) { e.preventDefault(); const input = capsuleInputRef.current ?? el.querySelector<HTMLInputElement>('[data-testid="wn-bottom-capsule"] input'); input?.focus(); input?.select(); } };
    el.addEventListener('keydown', onKeyDown); return () => el.removeEventListener('keydown', onKeyDown);
  }, []);
  const syncViewPopoverPos = useCallback(() => {
    const trigger = viewTriggerRef.current; if (!trigger) return;
    const box = trigger.getBoundingClientRect(), win = trigger.ownerDocument?.defaultView ?? window, popW = 286;
    setViewMenuPos({ top: Math.round(box.bottom + 6), left: Math.round(Math.max(8, Math.min(box.right - popW, win.innerWidth - popW - 8))) });
  }, []);
  useLayoutEffect(() => { if (viewMenuOpen) syncViewPopoverPos(); }, [viewMenuOpen, syncViewPopoverPos]);
  useEffect(() => {
    if (!viewMenuOpen) return;
    const doc = viewTriggerRef.current?.ownerDocument ?? document, win = doc.defaultView ?? window;
    const onDown = (e: MouseEvent) => { const t = e.target as Node | null; if (!viewTriggerRef.current?.contains(t) && !viewPopoverRef.current?.contains(t) && !(t instanceof Element && t.closest('[role="listbox"]'))) setViewMenuOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); setViewMenuOpen(false); viewTriggerRef.current?.focus(); } };
    doc.addEventListener('mousedown', onDown, true); doc.addEventListener('keydown', onKey); win.addEventListener('resize', syncViewPopoverPos);
    return () => { doc.removeEventListener('mousedown', onDown, true); doc.removeEventListener('keydown', onKey); win.removeEventListener('resize', syncViewPopoverPos); };
  }, [viewMenuOpen, syncViewPopoverPos]);

  const effectiveViewSpec = useMemo<ViewSpecV2>(() => (liveSearch !== null ? Object.freeze({ ...state.viewSpec, searchQuery: liveSearch }) : state.viewSpec), [state.viewSpec, liveSearch]);
  const layout = useMemo(() => (state.snapshot ? buildTimelineLayout(state.snapshot, effectiveViewSpec, state.collapsedGroups) : null), [state.snapshot, effectiveViewSpec, state.collapsedGroups]);
  const activePainCountByEntity = useMemo(() => { const c: Record<string, number> = {}; for (const p of state.snapshot?.pains ?? []) if (!p.presentationMuted && p.entityId) c[p.entityId] = (c[p.entityId] ?? 0) + 1; return c; }, [state.snapshot]);
  const activePainTotal = useMemo(() => (state.snapshot?.pains ?? []).filter(p => !p.presentationMuted).length, [state.snapshot]);
  const peopleById = useMemo<Readonly<Record<string, string>>>(() => Object.fromEntries((state.snapshot?.people ?? []).map(p => [p.personId, p.displayName])), [state.snapshot]);
  const evalTimeMs = state.snapshot?.evalTimeMs ?? Date.now();
  const realSources = useMemo(() => (state.snapshot?.sources ?? []).filter(s => !(s.sourceId === 'l0-local-git' && (s.entityCount ?? 0) === 0)), [state.snapshot]);
  const driftedSources = useMemo(() => realSources.filter(s => s.health === 'schema-drift'), [realSources]);
  const expiredSources = useMemo(() => realSources.filter(s => s.health !== 'schema-drift' && (s.health === 'expired' || s.health === 'error' || s.health === 'offline' || (s.ttlMs > 0 && evalTimeMs - s.observedMs > s.ttlMs))), [realSources, evalTimeMs]);
  const leafEntity = useMemo<ProjectedEntity | null>(() => (state.viewSpec.verticalLeafEntityId && state.snapshot ? (state.snapshot.entities.find(e => e.id === state.viewSpec.verticalLeafEntityId) ?? null) : null), [state.snapshot, state.viewSpec.verticalLeafEntityId]);
  const activeLeaf = leafEntity ?? exitingLeaf;
  latestRenderInputsRef.current = { layout, snapshot: state.snapshot, viewSpec: effectiveViewSpec, themeMode, selectedEntityId: state.selectedEntityId, hoveredEntityId: state.hoveredEntityId, activeLeaf: Boolean(activeLeaf) };
  const hoveredCardEntity = useMemo<ProjectedEntity | null>(() => (hoverCard && state.snapshot ? (state.snapshot.entities.find(e => e.id === hoverCard.entityId) ?? null) : null), [hoverCard, state.snapshot]);
  const clampScrollY = useCallback((rawY: number, totalHeight: number, viewportHeight: number) => Math.max(0, Math.min(Math.max(0, totalHeight + effectiveBottomSafePadding - Math.max(120, viewportHeight - TIMELINE_HEADER_HEIGHT)), rawY)), [effectiveBottomSafePadding]);
  useEffect(() => { const ms = parseCivilDateMs(state.viewSpec.scrollToDate); if (ms !== null) animator.glideTo(() => cameraRef.current, applyCamera, { centerDateMs: ms }, 260); }, [state.viewSpec.scrollToDate, animator, applyCamera]);

  const focusTargetId = state.selectedEntityId ?? state.viewSpec.focusEntityId ?? null;
  useEffect(() => {
    if (!focusTargetId) { lastAutoFocusedRef.current = null; return; }
    if (!layout || activeLeaf || lastAutoFocusedRef.current === focusTargetId) return;
    const row = layout.rows.find(r => r.kind === 'entity' && r.entity?.id === focusTargetId);
    if (!row?.entity) return;
    lastAutoFocusedRef.current = focusTargetId;
    const prev = cameraRef.current, dateMs = parseCivilDateMs(row.entity.currentPlanDate ?? row.entity.startDate), safeVisH = Math.max(60, prev.viewportHeight - TIMELINE_HEADER_HEIGHT - effectiveBottomSafePadding);
    let nextScrollY = prev.scrollY, nextCenter = prev.centerDateMs;
    if (row.topY < prev.scrollY) nextScrollY = clampScrollY(row.topY, layout.totalHeight, prev.viewportHeight);
    else if (row.topY + row.height > prev.scrollY + safeVisH) nextScrollY = clampScrollY(row.topY + row.height - safeVisH, layout.totalHeight, prev.viewportHeight);
    if (dateMs !== null) { const halfSpanMs = ((prev.viewportWidth / 2) / prev.pxPerDay) * MS_PER_DAY; if (dateMs < prev.centerDateMs - halfSpanMs * 0.85 || dateMs > prev.centerDateMs + halfSpanMs * 0.85) nextCenter = dateMs; }
    if (nextScrollY !== prev.scrollY || nextCenter !== prev.centerDateMs) animator.glideTo(() => cameraRef.current, applyCamera, { ...(nextScrollY !== prev.scrollY ? { scrollY: nextScrollY } : {}), ...(nextCenter !== prev.centerDateMs ? { centerDateMs: nextCenter } : {}) }, 260);
  }, [focusTargetId, layout, activeLeaf, effectiveBottomSafePadding, clampScrollY, animator, applyCamera]);

  useLayoutEffect(() => {
    const stage = stageRef.current; if (!stage) return;
    const syncSize = () => { const w = stage.clientWidth, h = stage.clientHeight; if (w > 0 && h > 0) setCamera(() => { const b = cameraRef.current; return Math.abs(b.viewportWidth - w) < 1 && Math.abs(b.viewportHeight - h) < 1 ? b : { ...b, viewportWidth: Math.round(w), viewportHeight: Math.round(h) }; }); };
    syncSize();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncSize); ro.observe(stage); return () => ro.disconnect();
  }, [activeLeaf]);
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || activeLeaf) { rendererRef.current?.destroy(); rendererRef.current = null; return; }
    const renderer = createTimelineCanvasRenderer(canvas); rendererRef.current = renderer;
    return () => { renderer.destroy(); if (rendererRef.current === renderer) rendererRef.current = null; };
  }, [activeLeaf]);
  useLayoutEffect(() => { if (rendererRef.current && layout && state.snapshot && !activeLeaf) rendererRef.current.render(layout, state.snapshot, effectiveViewSpec, cameraRef.current, themeMode, state.selectedEntityId, state.hoveredEntityId); }, [layout, state.snapshot, effectiveViewSpec, camera, themeMode, state.selectedEntityId, state.hoveredEntityId, activeLeaf]);
  useEffect(() => { if (exitingLeaf && state.viewSpec.verticalLeafEntityId && state.viewSpec.verticalLeafEntityId !== exitingLeaf.id) { if (exitLeafTimerRef.current !== null) { clearTimeout(exitLeafTimerRef.current); exitLeafTimerRef.current = null; } setExitingLeaf(null); } }, [exitingLeaf, state.viewSpec.verticalLeafEntityId]);

  const openLoginModal = useCallback((tab: 'everyday' | 'maintainer', prefill?: UnifiedLoginPrefill | null) => { setLoginPrefill(prefill ?? null); store.setLoginModal(true, tab); }, [store]);
  const handleEnterVerticalLeaf = useCallback((entityId: string) => {
    clearHoverTimer(); animator.cancel(); cancelDragRaf();
    if (exitLeafTimerRef.current !== null) { clearTimeout(exitLeafTimerRef.current); exitLeafTimerRef.current = null; }
    setViewMenuOpen(false); setExitingLeaf(null); setReturningToStage(false); setHoverCardPinned(false); setHoverCard(null); setIsDraggingCanvas(false);
    store.setLastTakeaway(null);
    const c = cameraRef.current; store.enterVerticalLeaf(entityId, { scrollY: c.scrollY, centerDateMs: c.centerDateMs, pxPerDay: c.pxPerDay });
  }, [animator, cancelDragRaf, clearHoverTimer, store]);
  const handleExitVerticalLeaf = useCallback(() => {
    if (exitLeafTimerRef.current !== null) return;
    const win = resolveWin();
    const finishExit = () => {
      exitLeafTimerRef.current = null; const r = store.exitVerticalLeaf(); setExitingLeaf(null);
      if (r) { animator.cancel(); setCamera(() => ({ ...cameraRef.current, scrollY: r.scrollY, centerDateMs: r.centerDateMs, pxPerDay: r.pxPerDay })); }
      if (!store.getState().viewSpec.verticalLeafEntityId && !prefersReducedMotion(win)) {
        setReturningToStage(true); if (returnStageTimerRef.current !== null) clearTimeout(returnStageTimerRef.current);
        returnStageTimerRef.current = setTimeout(() => { returnStageTimerRef.current = null; setReturningToStage(false); }, 240);
      }
    };
    if (leafEntity && !prefersReducedMotion(win)) { setExitingLeaf(leafEntity); exitLeafTimerRef.current = setTimeout(finishExit, 150); } else finishExit();
  }, [animator, leafEntity, store]);
  const handleToggleLayer = useCallback((layerId: LayerId) => { const cur = state.viewSpec.activeLayers, next = cur.includes(layerId) ? cur.filter(id => id !== layerId) : [...cur, layerId]; if (next.length > 0) void store.updateViewSpec({ activeLayers: next }); }, [state.viewSpec.activeLayers, store]);

  const syncZoomLod = useCallback((px: number) => { const lod = resolveTimelineLod(px); if (lod !== (store.getState().viewSpec.zoomPreset ?? 'day')) { prevZoomPresetRef.current = lod; void store.updateViewSpec({ zoomPreset: lod }); } }, [store]);
  const cancelAnimatorAndSync = useCallback(() => { animator.cancel(); if (prevCameraStateRef.current.pxPerDay !== cameraRef.current.pxPerDay) setCamera(cameraRef.current); }, [animator]);
  useEffect(() => {
    const stage = stageRef.current; if (!stage || activeLeaf) return;
    const onWheel = (e: WheelEvent) => {
      if (!layout) return;
      if (e.target instanceof Element && e.target.closest('.wn-unsched-popover, [data-testid="wn-hover-detail-card"], [data-testid="wn-empty-state-cta"]')) return;
      e.preventDefault(); cancelAnimatorAndSync(); setHoverCardPinned(false); setHoverCard(null); const prev = cameraRef.current;
      if (e.ctrlKey || e.metaKey) {
        const nextCam = zoomCameraAtPointer(prev, e.clientX - stage.getBoundingClientRect().left, e.deltaY < 0 ? 1.15 : 1 / 1.15);
        cancelDragRaf(); cameraRef.current = nextCam; setCamera(nextCam); syncZoomLod(nextCam.pxPerDay);
      } else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        scheduleHorizontalPaint({ ...prev, centerDateMs: prev.centerDateMs + ((Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) / prev.pxPerDay) * MS_PER_DAY });
      } else {
        cancelDragRaf(); const sy = clampScrollY(prev.scrollY + e.deltaY, layout.totalHeight, prev.viewportHeight);
        if (sy !== prev.scrollY) { const next = { ...prev, scrollY: sy }; cameraRef.current = next; setCamera(next); }
      }
    };
    stage.addEventListener('wheel', onWheel, { passive: false }); return () => { stage.removeEventListener('wheel', onWheel); cancelDragRaf(); };
  }, [activeLeaf, cancelAnimatorAndSync, cancelDragRaf, clampScrollY, layout, scheduleHorizontalPaint, syncZoomLod]);
  useEffect(() => { if (layout) setCamera(() => { const b = cameraRef.current, c = clampScrollY(b.scrollY, layout.totalHeight, b.viewportHeight); return c === b.scrollY ? b : { ...b, scrollY: c }; }); }, [clampScrollY, layout?.totalHeight, camera.viewportHeight]);

  const handleCanvasPointerDown = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    cancelAnimatorAndSync(); const now = typeof performance !== 'undefined' ? performance.now() : Date.now(), c = cameraRef.current;
    dragRef.current = { x: e.clientX, y: e.clientY, centerDateMs: c.centerDateMs, scrollY: c.scrollY, moved: false, lastX: e.clientX, lastY: e.clientY, lastT: now, vx: 0, vy: 0 };
    setIsDraggingCanvas(true); try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  }, [cancelAnimatorAndSync]);
  const handleCanvasPointerMove = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect(), localX = e.clientX - rect.left, localY = e.clientY - rect.top, drag = dragRef.current;
    if (drag && layout) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) > 4) { drag.moved = true; setHoverCardPinned(false); setHoverCard(null); }
      if (drag.moved) {
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now(), dt = now - drag.lastT;
        if (dt > 0 && dt < 120) { drag.vx = drag.vx * 0.45 + ((e.clientX - drag.lastX) / dt) * 0.55; drag.vy = drag.vy * 0.45 + ((e.clientY - drag.lastY) / dt) * 0.55; }
        drag.lastX = e.clientX; drag.lastY = e.clientY; drag.lastT = now;
        const prev = cameraRef.current, sy = clampScrollY(drag.scrollY - dy, layout.totalHeight, prev.viewportHeight), nextCam: TimelineCamera = { ...prev, centerDateMs: drag.centerDateMs - (dx / prev.pxPerDay) * MS_PER_DAY, scrollY: sy };
        if (sy === prev.scrollY) scheduleHorizontalPaint(nextCam); else { cancelDragRaf(); cameraRef.current = nextCam; setCamera(nextCam); }
      }
      return;
    }
    if (!layout || !state.snapshot) return;
    const nextId = hitTestTimelinePoint(layout, state.snapshot, cameraRef.current, localX, localY).entity?.id ?? null;
    if (nextId) { clearHoverTimer(); if (nextId !== state.hoveredEntityId || hoverCard?.entityId !== nextId) { store.hoverEntity(nextId); setHoverCard({ entityId: nextId, x: localX, y: localY }); } }
    else if ((state.hoveredEntityId || hoverCard) && !hoverCardPinned) scheduleHoverClear();
  }, [cancelDragRaf, clampScrollY, clearHoverTimer, hoverCard, hoverCardPinned, layout, scheduleHorizontalPaint, scheduleHoverClear, state.hoveredEntityId, state.snapshot, store]);
  const handleCanvasPointerUp = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current, hadPending = pendingCamRef.current !== null;
    dragRef.current = null; cancelDragRaf(); setIsDraggingCanvas(false);
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    if (!drag || !layout || !state.snapshot) return;
    if (drag.moved) {
      if (hadPending) paintCanvasDirect(cameraRef.current);
      setCamera(cameraRef.current);
      const age = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - drag.lastT;
      if (age < 90 && Math.hypot(drag.vx, drag.vy) > 0.25) animator.flick(() => cameraRef.current, applyCamera, drag.vx, drag.vy, y => clampScrollY(y, layout.totalHeight, cameraRef.current.viewportHeight));
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect(), localX = e.clientX - rect.left, localY = e.clientY - rect.top;
    const hit = hitTestTimelinePoint(layout, state.snapshot, cameraRef.current, localX, localY);
    if (hit.hitKind === 'offscreen-cue' && typeof hit.targetDateMs === 'number') animator.glideTo(() => cameraRef.current, applyCamera, { centerDateMs: hit.targetDateMs }, 280);
    else if (hit.row?.kind === 'group' && hit.row.groupId) store.toggleGroup(hit.row.groupId);
    else if (hit.entity) {
      if (hit.entity.id !== state.selectedEntityId) { clearHoverTimer(); store.selectEntity(hit.entity.id); setHoverCard({ entityId: hit.entity.id, x: localX, y: localY }); setHoverCardPinned(true); }
      else handleEnterVerticalLeaf(hit.entity.id);
    } else { setHoverCardPinned(false); setHoverCard(null); store.selectEntity(null); }
  }, [animator, applyCamera, cancelDragRaf, clampScrollY, clearHoverTimer, handleEnterVerticalLeaf, layout, paintCanvasDirect, state.selectedEntityId, state.snapshot, store]);
  const handleCanvasPointerCancel = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => { dragRef.current = null; cancelDragRaf(); setCamera(cameraRef.current); setIsDraggingCanvas(false); try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* ignore */ } }, [cancelDragRaf]);
  const handleCanvasDoubleClick = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!layout || !state.snapshot) return;
    const rect = e.currentTarget.getBoundingClientRect(), hit = hitTestTimelinePoint(layout, state.snapshot, cameraRef.current, e.clientX - rect.left, e.clientY - rect.top);
    if (hit.entity && hit.hitKind !== 'offscreen-cue') handleEnterVerticalLeaf(hit.entity.id);
  }, [handleEnterVerticalLeaf, layout, state.snapshot]);

  const fetchJson = useCallback(async (path: string, init?: RequestInit): Promise<Record<string, unknown>> => {
    const fn = fetchImpl ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : undefined);
    if (!fn) return { ok: false, reason: 'fetch unavailable' };
    const res = await fn(`${basePath.replace(/\/+$/, '')}${path}`, { headers: { 'content-type': 'application/json' }, ...init });
    return { ...((await res.json().catch(() => ({}))) as Record<string, unknown>), status: res.status };
  }, [basePath, fetchImpl]);
  const handleLiveSearch = useCallback((q: string) => { const t = q.trim(); setLiveSearch(t || null); }, []);
  const handleClearAllFilters = useCallback(() => { setLiveSearch(null); setClearSignal(n => n + 1); void store.updateViewSpec({ filterWorkModes: [], filterEpistemic: [], searchQuery: '', reason: '清除筛选' }); }, [store]);
  const handleQueryFacts = useCallback(async (query: string) => formatToolTakeaway(query, await store.invokeTool('worknerve_query_facts', activeLeaf?.id ? { entityId: activeLeaf.id, searchQuery: query } : { searchQuery: query })), [activeLeaf?.id, store]);
  const handleJumpToday = useCallback(() => animator.glideTo(() => cameraRef.current, applyCamera, { centerDateMs: store.getState().snapshot?.evalTimeMs ?? Date.now() }, 280), [animator, applyCamera, store]);
  const handleStepZoom = useCallback((factor: number) => {
    const next = zoomCameraAtPointer(cameraRef.current, cameraRef.current.viewportWidth / 2, factor);
    animator.glideTo(() => cameraRef.current, applyCamera, { centerDateMs: next.centerDateMs, pxPerDay: next.pxPerDay }, 200); syncZoomLod(next.pxPerDay);
  }, [animator, applyCamera, syncZoomLod]);
  const handleFitOverview = useCallback(() => {
    const l = latestRenderInputsRef.current.layout, c = cameraRef.current, evalMs = store.getState().snapshot?.evalTimeMs ?? Date.now();
    let minMs = Infinity, maxMs = -Infinity, pts = 0;
    for (const r of l?.rows ?? []) if (r.kind === 'entity' && r.entity && r.entity.scheduleState !== 'tbd') for (const d of [r.entity.startDate, r.entity.currentPlanDate, r.entity.originalPlanDate]) { const ms = parseCivilDateMs(d); if (ms !== null) { if (ms < minMs) minMs = ms; if (ms > maxMs) maxMs = ms; pts++; } }
    if (pts < 2) { minMs = Math.min(minMs, evalMs); maxMs = Math.max(maxMs, evalMs); }
    const spanDays = Math.max(0, (maxMs - minMs) / MS_PER_DAY), targetPxPerDay = Math.max(3.6, Math.min(64, Math.max(120, c.viewportWidth - 180) / Math.max(5, spanDays + 4)));
    animator.glideTo(() => cameraRef.current, applyCamera, { centerDateMs: (minMs + maxMs) / 2, pxPerDay: targetPxPerDay }, 280); syncZoomLod(targetPxPerDay);
  }, [animator, applyCamera, store, syncZoomLod]);
  const handleApplyViewSpec = useCallback((patch: Partial<ViewSpecV2>) => { if (patch.searchQuery === '') setLiveSearch(null); void store.updateViewSpec(patch); }, [store]);
  const handleUndoView = useCallback(() => { void store.undoViewSpec(); }, [store]);
  const handleLatchSession = useCallback((sid: string, eid: string) => store.latchSession(sid, eid, true), [store]);
  const handlePromoteSession = useCallback(async (sid: string, eid?: string | null) => { await store.promoteSession(sid, eid ?? store.getState().selectedEntityId); }, [store]);
  const handleTreeScrollY = useCallback((nextY: number) => { animator.cancel(); cancelDragRaf(); const l = latestRenderInputsRef.current.layout, b = cameraRef.current; if (!l) return; const sy = clampScrollY(nextY, l.totalHeight, b.viewportHeight); if (sy !== b.scrollY) { const next = { ...b, scrollY: sy }; cameraRef.current = next; setCamera(next); } }, [animator, cancelDragRaf, clampScrollY]);
  const handleCloseLogin = useCallback(() => store.setLoginModal(false), [store]);
  const handleSubmitLogin = useCallback(async (payload: UnifiedLoginSubmitPayload) => (await store.submitLogin(payload as unknown as Record<string, unknown>)) as unknown as UnifiedLoginResult, [store]);
  const handleProbeOss = useCallback(async (url: string, hint: string) => (await fetchJson('/sources/probe-oss', { method: 'POST', body: JSON.stringify({ url, platformHint: hint }) })) as unknown as UnifiedOssProbeResult, [fetchJson]);
  const handleDryRunPortal = useCallback(async (payload: { config: Record<string, unknown>; sampleJson: unknown }) => (await fetchJson('/portal/dry-run', { method: 'POST', body: JSON.stringify(payload) })) as unknown as UnifiedPortalDryRunResult, [fetchJson]);
  const handleGitOpsAction = useCallback(async (action: UnifiedGitOpsAction, payload?: Record<string, unknown>) => (await fetchJson(`/gitops/${action}`, { method: 'POST', body: JSON.stringify(payload ?? {}) })) as unknown as UnifiedGitOpsResult, [fetchJson]);
  const handleGitOpsStatus = useCallback(() => fetchJson('/gitops/status', { method: 'GET' }), [fetchJson]);
  const handleExportProfile = useCallback(async () => (await fetchJson('/profile/export', { method: 'GET' })) as unknown as UnifiedProfileExportResult, [fetchJson]);
  const handleImportProfile = useCallback(async (profileJson: unknown) => {
    const res = await fetchJson('/profile/import', { method: 'POST', body: JSON.stringify({ profile: profileJson }) });
    if (res.ok !== false && Number(res.status ?? 200) < 400) { await store.refresh(); return { ok: true, message: '配置导入成功并已刷新工作台' }; }
    return { ok: false, reason: String(res.reason ?? res.message ?? '导入失败') };
  }, [fetchJson, store]);
  const handleDisconnectSource = useCallback(async (host: string, key?: string) => { await fetchJson('/sources/disconnect', { method: 'POST', body: JSON.stringify({ host, ...(key ? { key } : {}) }) }); await store.refresh(); }, [fetchJson, store]);
  const handleSyncNow = useCallback(async () => { if (typeof store.rescanDiscovery === 'function') await store.rescanDiscovery(); else await store.refresh(); }, [store]);
  const handleLoadConnectedSources = useCallback(async (): Promise<readonly ConnectedSourceInventoryItem[]> => { const res = await fetchJson('/sources/connected', { method: 'GET' }); return Array.isArray(res.connected) ? (res.connected as ConnectedSourceInventoryItem[]) : []; }, [fetchJson]);
  const handleLoadDiagnostics = useCallback(() => fetchJson('/diagnostics', { method: 'GET' }), [fetchJson]);

  const hoverCardWidth = Math.min(312, Math.max(200, camera.viewportWidth - 24));
  const isAbnormalFiltered = Boolean(state.viewSpec.filterEpistemic?.length);
  const connDotColor = realSources.length === 0 ? 'var(--wn-text-muted, #94a3b8)' : (expiredSources.length > 0 || driftedSources.length > 0) ? 'var(--wn-pain-warning, #a14807)' : 'var(--wn-accent, #0b7a6b)';

  return (
    <div ref={containerRef} className="wn-v2-root" data-wn-theme={themeMode} data-leaf-view={activeLeaf ? 'true' : undefined} data-testid="wn-v2-app" tabIndex={-1}>
      <header data-testid="wn-topbar" className="wn-head" style={{ minWidth: 0, overflow: 'hidden' }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
          <span className="wn-logo" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 6.2 9 3.8l6 2.4 5.5-2.4v13.6L15 20.2l-6-2.4-5.5 2.4Z" /><line x1="9" y1="3.8" x2="9" y2="17.8" /><line x1="15" y1="6.2" x2="15" y2="20.2" /></svg>
          </span>
          <strong style={{ fontSize: 15, fontWeight: 700, letterSpacing: '-0.3px', color: 'var(--wn-text-primary, #111827)', whiteSpace: 'nowrap' }}>WorkNerve</strong>
          {activeLeaf ? (
            <span data-testid="wn-leaf-breadcrumb" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0, fontSize: 12.5, color: 'var(--wn-text-secondary, #526072)' }}>
              <span aria-hidden="true" style={{ color: 'var(--wn-text-muted, #94a3b8)' }}>/</span>
              <button type="button" className="wn-head-back" data-testid="wn-vertical-back" onClick={handleExitVerticalLeaf}>{state.spatialBackStack.length > 1 ? '← 返回上一级' : '← 业务地图'}</button>
              <span aria-hidden="true" style={{ color: 'var(--wn-text-muted, #94a3b8)' }}>/</span>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--wn-text-primary, #111827)', fontWeight: 600 }}>{activeLeaf.title}</span>
            </span>
          ) : (
            <>
              <span data-testid="wn-map-breadcrumb" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13.5, fontWeight: 600, color: 'var(--wn-text-primary, #111827)', whiteSpace: 'nowrap' }}><span aria-hidden="true" style={{ color: 'var(--wn-text-muted, #94a3b8)', fontWeight: 400 }}>/</span><span>业务地图</span></span>
              <span className="wn-head-sep" aria-hidden="true" />
              <span style={{ fontSize: 12, color: 'var(--wn-text-muted, #94a3b8)', whiteSpace: 'nowrap' }}>{layout ? `共 ${layout.visibleEntities} 项` : '加载中…'}</span>
              {(activePainTotal > 0 || isAbnormalFiltered) && (
                <button type="button" data-testid="wn-header-pain-toggle" onClick={() => void store.updateViewSpec(isAbnormalFiltered ? { filterEpistemic: [], reason: '恢复全部状态' } : { filterEpistemic: ['drifted', 'blind'], reason: '查看异常' })} style={{ border: 'none', borderRadius: 999, padding: '2px 8px', fontSize: 12, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap', background: isAbnormalFiltered ? 'var(--wn-pain-warning-bg, #fef3e2)' : 'transparent', color: 'var(--wn-pain-warning, #a14807)' }}>⚠ {activePainTotal} 异常</button>
              )}
              {layout && layout.hiddenByFilterCount > 0 && (
                <button type="button" data-testid="wn-hidden-filter-badge" onClick={handleClearAllFilters} style={{ height: 22, padding: '0 9px', borderRadius: 999, fontSize: 11.5, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap', border: '1px solid var(--wn-pain-warning, #a14807)', background: 'var(--wn-pain-warning-bg, #fef3e2)', color: 'var(--wn-pain-warning, #a14807)' }}>已筛选隐藏 {layout.hiddenByFilterCount} 项 · 清除</button>
              )}
              {driftedSources.length > 0 && (
                <button type="button" data-testid="wn-drift-source-pill" onClick={() => openLoginModal('maintainer')} style={{ height: 22, padding: '0 9px', borderRadius: 999, fontSize: 11.5, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap', border: '1px dashed var(--wn-pain-warning, #a14807)', background: 'var(--wn-pain-warning-bg, #fef3e2)', color: 'var(--wn-pain-warning, #a14807)' }}>{driftedSources.length} 源结构变化</button>
              )}
              {expiredSources.length > 0 && (
                <button type="button" data-testid="wn-stale-source-pill" onClick={() => openLoginModal('everyday', inferExpiredPrefill(expiredSources[0]))} style={{ height: 22, padding: '0 9px', borderRadius: 999, fontSize: 11.5, cursor: 'pointer', whiteSpace: 'nowrap', border: '1px dashed var(--wn-border-strong, #dde4ec)', background: 'var(--wn-bg-rail, #f4f6f9)', color: 'var(--wn-text-secondary, #526072)' }}>{expiredSources.length} 源待续登</button>
              )}
            </>
          )}
        </div>
        <div style={{ flex: 1, minWidth: 8 }} />
        {!activeLeaf && (
          <button ref={viewTriggerRef} type="button" className="wn-head-trigger" data-testid="wn-view-menu-trigger" aria-haspopup="dialog" aria-expanded={viewMenuOpen} onClick={() => setViewMenuOpen(v => !v)}>
            <span>视图</span><span aria-hidden="true" style={{ fontSize: 10, color: 'var(--wn-text-muted, #94a3b8)' }}>{viewMenuOpen ? '▴' : '▾'}</span>
          </button>
        )}
        <button type="button" className="wn-head-trigger" data-testid="wn-open-login-modal" aria-expanded={state.loginModalOpen} onClick={() => openLoginModal('everyday')}>
          <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: '50%', flexShrink: 0, background: connDotColor }} /><span>连接</span>
        </button>
      </header>

      {viewMenuOpen && viewMenuPos && !activeLeaf && (
        <OwnerDocumentPortal anchorRef={viewTriggerRef}>
          <div ref={viewPopoverRef} className="wn-pop-in" role="dialog" aria-label="视图设置" data-testid="wn-view-popover" style={{ position: 'fixed', top: viewMenuPos.top, left: viewMenuPos.left, width: 286, boxSizing: 'border-box', zIndex: 9900, padding: 14, borderRadius: 14, display: 'flex', flexDirection: 'column', gap: 12, background: 'var(--wn-bg-page, #ffffff)', border: '1px solid var(--wn-border-strong, #dde4ec)', boxShadow: 'var(--wn-shadow-float, 0 12px 32px rgba(15,23,42,0.12))', color: 'var(--wn-text-primary, #111827)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--wn-text-secondary, #526072)' }}>排布</span>
              <CustomSelect<ViewGroupBy> testId="wn-groupby-select" ariaLabel="业务地图排布方式" value={state.viewSpec.groupBy} options={GROUP_OPTIONS} onChange={groupBy => void store.updateViewSpec({ groupBy, reason: `切换排布:${groupBy}` })} />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--wn-text-secondary, #526072)' }}>缩放</span>
              <div role="group" aria-label="缩放尺度" className="wn-seg">
                {ZOOM_ITEMS.map(z => <button key={z.preset} type="button" data-testid={`wn-zoom-${z.preset}`} aria-pressed={(state.viewSpec.zoomPreset ?? 'day') === z.preset} onClick={() => { prevZoomPresetRef.current = z.preset; animator.glideTo(() => cameraRef.current, applyCamera, { pxPerDay: ZOOM_PX[z.preset] }, 240); void store.updateViewSpec({ zoomPreset: z.preset }); }}>{z.label}</button>)}
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--wn-text-secondary, #526072)' }}>图层</span>
              <div role="group" aria-label="图层开关" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                {LAYER_IDS.map(layer => <button key={layer} type="button" data-testid={`wn-layer-${layer}`} style={layerToggleStyle(state.viewSpec.activeLayers.includes(layer))} onClick={() => handleToggleLayer(layer)}>{LAYER_LABELS[layer]}</button>)}
              </div>
            </div>
            <div aria-label="阶段图例" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingTop: 10, borderTop: '1px solid var(--wn-border-hairline, #eaf0f5)', color: 'var(--wn-text-secondary, #526072)', fontSize: 11 }}>
              {STAGE_LEGEND_ITEMS.map(item => <span key={item.label} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap' }}><span aria-hidden="true" style={{ width: 11, height: 7, borderRadius: 3, background: item.bg, border: `1px solid ${item.border}` }} /><span>{item.label}</span></span>)}
            </div>
          </div>
        </OwnerDocumentPortal>
      )}

      {(state.error || state.lastToast) && (
        <div data-testid="wn-status-pills" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '5px 16px', borderBottom: '1px solid var(--wn-border-hairline, #eaf0f5)', background: 'var(--wn-bg-page, #ffffff)', fontSize: 12 }}>
          {state.error && <div role="alert" data-testid="wn-error-pill" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '2px 10px', borderRadius: 999, background: 'var(--wn-pain-danger-bg, #fdeceb)', color: 'var(--wn-pain-danger, #c0392b)' }}><span>{state.error}</span><button type="button" onClick={() => void store.refresh()} style={{ border: 'none', background: 'transparent', color: 'inherit', textDecoration: 'underline', cursor: 'pointer', fontSize: 11, padding: 0 }}>重试</button></div>}
          {state.lastToast && <div role="status" data-testid="wn-toast-pill" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '2px 10px', borderRadius: 999, background: 'var(--wn-accent-soft, #e7f5f2)', color: 'var(--wn-accent, #0b7a6b)' }}><span>{state.lastToast}</span><button type="button" aria-label="关闭提示" onClick={() => store.setLastToast(null)} style={{ border: 'none', background: 'transparent', color: 'inherit', cursor: 'pointer', fontSize: 12, padding: 0 }}>×</button></div>}
        </div>
      )}

      {activeLeaf && state.snapshot ? (
        <div style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
          <VerticalLeafTimeline key={activeLeaf.id} entity={activeLeaf} snapshot={state.snapshot} onBack={handleExitVerticalLeaf} exiting={Boolean(exitingLeaf)}
            onAckPain={(entityId, painId) => void store.ackPain(entityId, painId)} onSelectRelated={handleEnterVerticalLeaf}
            bottomSafePadding={effectiveBottomSafePadding} spatialBackDepth={state.spatialBackStack.length} escapeDisabled={state.loginModalOpen || viewMenuOpen} />
        </div>
      ) : (
        <div ref={stageRef} className={returningToStage ? 'wn-stage wn-stage-return' : 'wn-stage'} style={{ position: 'relative', flex: '1 1 auto', minWidth: 0, minHeight: 0, overflow: 'hidden', background: 'var(--wn-bg-canvas, #ffffff)', ['--wn-dock-bottom' as string]: `${capsuleClearancePx}px` }}>
          <canvas ref={canvasRef} data-testid="wn-timeline-canvas"
            onPointerDown={handleCanvasPointerDown} onPointerMove={handleCanvasPointerMove} onPointerUp={handleCanvasPointerUp} onPointerCancel={handleCanvasPointerCancel}
            onPointerLeave={() => { if (!hoverCardPinned) scheduleHoverClear(); }} onDoubleClick={handleCanvasDoubleClick}
            style={{ display: 'block', width: '100%', height: '100%', cursor: isDraggingCanvas ? 'grabbing' : 'grab' }} />
          {layout ? (
            <HierarchyTree rows={layout.rows} prefixY={layout.prefixY} totalHeight={layout.totalHeight} scrollY={camera.scrollY}
              viewportHeight={Math.max(120, camera.viewportHeight - TIMELINE_HEADER_HEIGHT)} bottomSafePadding={effectiveBottomSafePadding}
              topOffset={TIMELINE_HEADER_HEIGHT} totalEntities={state.snapshot?.entities.length ?? 0} activeLayers={effectiveViewSpec.activeLayers} peopleById={peopleById}
              hideEmptyMessage={Boolean(state.snapshot && state.snapshot.entities.length === 0) || Boolean(layout.unscheduledEntities.length > 0)}
              selectedEntityId={state.selectedEntityId} hoveredEntityId={state.hoveredEntityId}
              activePainCountByEntity={activePainCountByEntity} onToggleGroup={store.toggleGroup} onSelectEntity={store.selectEntity}
              onHoverEntity={handleTreeHoverEntity} onEnterVerticalLeaf={handleEnterVerticalLeaf} onScrollYChange={handleTreeScrollY} />
          ) : (
            <div style={{ position: 'absolute', top: TIMELINE_HEADER_HEIGHT + 16, left: 18, color: 'var(--wn-text-muted, #94a3b8)', pointerEvents: 'none' }}>{state.loading ? '加载工作台快照中…' : '暂无工作台数据'}</div>
          )}
          {layout && layout.rows.length === 0 && layout.unscheduledEntities.length > 0 && (
            <div data-testid="wn-all-unscheduled-notice" style={{ position: 'absolute', top: TIMELINE_HEADER_HEIGHT + 20, left: 18, fontSize: 12.5, color: 'var(--wn-text-secondary, #526072)', pointerEvents: 'none' }}>当前视图的 {layout.unscheduledEntities.length} 项均未排期，可点击左下角「未排期 · {layout.unscheduledEntities.length}」查看</div>
          )}
          {state.snapshot && state.snapshot.entities.length === 0 && (
            <ColdStartDiscoveryCard discovery={state.discovery} rescanning={state.rescanning} calendarDayCount={state.snapshot.calendarDays.length}
              topOffset={TIMELINE_HEADER_HEIGHT} bottomSafePadding={effectiveBottomSafePadding}
              onConnectPlatform={(p) => openLoginModal('everyday', p)} onImportConfig={(p) => openLoginModal('maintainer', p)} onRescan={() => void handleSyncNow()} />
          )}
          {state.snapshot && state.snapshot.entities.length > 0 && (
            <MapWayfindingBar pxPerDay={camera.pxPerDay} unscheduledEntities={layout?.unscheduledEntities ?? []} activePainCountByEntity={activePainCountByEntity}
              onZoomIn={() => handleStepZoom(1.4)} onZoomOut={() => handleStepZoom(1 / 1.4)} onJumpToday={handleJumpToday} onFitAll={handleFitOverview} onOpenEntity={handleEnterVerticalLeaf} />
          )}
          {hoveredCardEntity && hoverCard && (
            <div className="wn-pop-in" data-testid="wn-hover-detail-card"
              onMouseEnter={() => { clearHoverTimer(); setHoverCardPinned(true); }} onMouseLeave={() => { setHoverCardPinned(false); scheduleHoverClear(); }}
              style={{ position: 'absolute', boxSizing: 'border-box', width: hoverCardWidth, padding: '12px 14px', borderRadius: 12, zIndex: 40, pointerEvents: 'auto', left: Math.max(12, Math.min(hoverCard.x + 14, camera.viewportWidth - hoverCardWidth - 12)), top: Math.max(TIMELINE_HEADER_HEIGHT + 8, Math.min(hoverCard.y + 12, camera.viewportHeight - effectiveBottomSafePadding - 220)), background: 'var(--wn-bg-page, #ffffff)', border: '1px solid var(--wn-border-strong, #dde4ec)', boxShadow: 'var(--wn-shadow-float, 0 12px 32px rgba(15,23,42,0.10))', display: 'flex', flexDirection: 'column', gap: 7 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <WorkModeGlyph mode={hoveredCardEntity.workMode} />
                <strong style={{ flex: 1, fontSize: 13.5, fontWeight: 650, color: 'var(--wn-text-primary, #111827)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{hoveredCardEntity.title}</strong>
                <EpistemicPill state={hoveredCardEntity.epistemicState} staleSource={hoveredCardEntity.staleSource} />
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}><CopyChip value={hoveredCardEntity.id} />{hoveredCardEntity.linkedIds[0] && <CopyChip value={hoveredCardEntity.linkedIds[0]} />}</div>
              <div style={{ fontSize: 12, color: 'var(--wn-text-secondary, #526072)' }}>展示：{formatStatusLabel(hoveredCardEntity.displayStatus)} · 门户：{formatStatusLabel(hoveredCardEntity.portalStatus)} · 排期：{hoveredCardEntity.currentPlanDate ?? formatScheduleStateLabel(hoveredCardEntity.scheduleState)}</div>
              {hoveredCardEntity.advancedByCodeOrCi && <div data-testid="wn-hover-a4-note" style={{ padding: '5px 8px', borderRadius: 7, fontSize: 11.5, background: 'var(--wn-accent-soft, #e7f5f2)', color: 'var(--wn-accent, #0b7a6b)', border: '1px solid var(--wn-accent-line, #a7d9cf)' }}>{hoveredCardEntity.portalNotYetUpdatedNote ?? '由代码/构建事实推进 · 门户尚未更新'}</div>}
              <button type="button" style={{ ...primaryBtnStyle, alignSelf: 'flex-start' }} onClick={() => handleEnterVerticalLeaf(hoveredCardEntity.id)}>查看纵向动态 ↳</button>
            </div>
          )}
        </div>
      )}

      <BottomCapsule dshCtx={dshCtx} viewSpec={effectiveViewSpec} canUndoView={state.canUndoView} selectedEntityId={state.selectedEntityId} lastTakeaway={state.lastTakeaway}
        inLeafView={Boolean(activeLeaf)} activeLeafTitle={activeLeaf?.title ?? null} onExitLeaf={handleExitVerticalLeaf} onSelectMatchedEntity={store.selectEntity}
        inputRef={capsuleInputRef} clearSignal={clearSignal} onLiveSearch={handleLiveSearch} onFocusStateChange={setCapsuleFocused}
        onApplyViewSpec={handleApplyViewSpec} onUndoView={handleUndoView} onJumpToday={handleJumpToday} onQueryFacts={handleQueryFacts}
        onLatchSession={handleLatchSession} onPromoteSession={handlePromoteSession} onSetTakeaway={store.setLastTakeaway} />

      <UnifiedLoginModal open={state.loginModalOpen} initialTab={state.loginModalTab} sources={state.snapshot?.sources ?? []} evalTimeMs={evalTimeMs} prefill={loginPrefill} anchorRef={containerRef}
        onClose={handleCloseLogin} onSubmitLogin={handleSubmitLogin} onProbeOss={handleProbeOss} onDryRunPortal={handleDryRunPortal}
        onGitOpsAction={handleGitOpsAction} onGitOpsStatus={handleGitOpsStatus} onExportProfile={handleExportProfile} onImportProfile={handleImportProfile}
        onDisconnectSource={handleDisconnectSource} onSyncNow={handleSyncNow} onLoadConnectedSources={handleLoadConnectedSources} onLoadDiagnostics={handleLoadDiagnostics} />
    </div>
  );
}
