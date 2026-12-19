import { Heading, Footer, SearchPalette, Toolbar, TopBar } from './Chrome.ts';
import { atlasIcon } from './icons.ts';
import { Inspector } from './Inspector.ts';
import { IndexPane } from './IndexPane.ts';
import { Timeline } from './Timeline.ts';
import { OVERLAYS_CSS } from './overlays.ts';
import { TOKENS_CSS } from './tokens.ts';
import { WORKSPACE_CSS } from './workspace.ts';
import {
  buildDomain, clampScroll, coversKnownBoundaries, dateFromDay, defaultCamera, fitCamera, isOkTimeline,
  monthDayLabel, nextSyntheticUpdate, panCamera, scrollForToday, summaryFor, todayInTimeZone, xForDate, xForDay, zoomCamera,
  type AtlasSelection, type Camera, type Density, type OkTimeline, type Scope, type Theme, type ViewState
} from './model.ts';

export interface WorkbenchReact {
  createElement: (type: any, props: any, ...children: any[]) => any;
  useState: <T>(initial: T) => readonly [T, (next: T | ((previous: T) => T)) => void];
  useEffect: (effect: () => void | (() => void), deps?: readonly unknown[]) => void;
  useLayoutEffect?: (effect: () => void | (() => void), deps?: readonly unknown[]) => void;
  useSyncExternalStore: <T>(subscribe: (listener: () => void) => () => void, getSnapshot: () => T) => T;
  useRef: <T>(initial: T) => { current: T };
}

const capability = 'workbench.timeline.read';
const routeBase = '/__worknerve_workbench';
const fallbackTimeZone = 'Asia/Singapore';
const INDEX_MIN_WIDTH = 240;
const INDEX_MAX_WIDTH = 420;
const INDEX_DEFAULT_WIDTH = 316;
const INSPECTOR_INLINE_WIDTH = 410;
const MIN_AXIS_CANVAS = 560;
const MIN_INLINE_AXIS_CANVAS = 620;

export interface ThemeBridge {
  getTheme: () => { active?: { colorScheme?: string } } | undefined;
  setTheme: (id: string) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createAtlasWorkbench(React: WorkbenchReact, themeBridge?: ThemeBridge) {
  const h = (type: any, props: any, ...children: any[]) => React.createElement(type, props, ...children);
  const useLayoutEffect = React.useLayoutEffect ?? React.useEffect;

  return function AtlasWorkbench() {
    const [state, setState] = React.useState<ViewState>({ kind: 'loading' });
    const stateRef = React.useRef<ViewState>(state);
    stateRef.current = state;
    const readHostTheme = (): Theme => themeBridge?.getTheme?.()?.active?.colorScheme === 'dark' ? 'dark' : 'light';
    const [theme, setTheme] = React.useState<Theme>(readHostTheme());
    const [density, setDensity] = React.useState<Density>('comfortable');
    const [scope, setScope] = React.useState<Scope>('active');
    const [selection, setSelection] = React.useState<AtlasSelection | null>(null);
    const selectionRef = React.useRef<AtlasSelection | null>(null);
    selectionRef.current = selection;
    const [notice, setNotice] = React.useState('');
    const [busy, setBusy] = React.useState(false);
    const [revokedView, setRevokedView] = React.useState(false);
    const [reloadNonce, setReloadNonce] = React.useState(0);
    const [demoOpen, setDemoOpen] = React.useState(false);
    const [searchOpen, setSearchOpen] = React.useState(false);
    const [searchQuery, setSearchQuery] = React.useState('');
    const [plotWidth, setPlotWidth] = React.useState(0);
    const [containerWidth, setContainerWidth] = React.useState(0);
    const [camera, setCamera] = React.useState<Camera | null>(null);
    const cameraRef = React.useRef<Camera | null>(camera);
    cameraRef.current = camera;
    const [indexWidth, setIndexWidth] = React.useState(INDEX_DEFAULT_WIDTH);
    const [resizingIndex, setResizingIndex] = React.useState(false);
    const [dragging, setDragging] = React.useState(false);
    const draggingRef = React.useRef(false);
    const suppressClickRef = React.useRef(false);
    const dragRef = React.useRef<{ startX: number; startScroll: number; moved: boolean } | null>(null);
    const resizeRef = React.useRef<{ startX: number; startWidth: number } | null>(null);
    const viewGenerationRef = React.useRef(0);
    const rootRef = React.useRef<any>(null);
    const canvasRef = React.useRef<any>(null);
    const axisRef = React.useRef<any>(null);
    const demoWrapRef = React.useRef<any>(null);
    const demoTriggerRef = React.useRef<any>(null);
    const searchTriggerRef = React.useRef<any>(null);
    const searchInputRef = React.useRef<any>(null);
    const searchLayerRef = React.useRef<any>(null);
    const pendingSearchFocusRef = React.useRef(false);
    const pendingInspectorFocusTargetRef = React.useRef<'close' | 'title' | null>(null);
    const overlayPanRef = React.useRef<{ savedScroll: number } | null>(null);
    const inspectorCloseRef = React.useRef<any>(null);
    const inspectorTitleRef = React.useRef<any>(null);
    const lastInspectorTriggerRef = React.useRef<any>(null);
    const lastInspectorFocusKeyRef = React.useRef<string | null>(null);
    const pendingInspectorFocusRef = React.useRef<{ element?: any; key?: string } | null>(null);
    const environmentRef = React.useRef<any>({ domain: null, plotWidth: 0, camera: null });

    // Follow the DSH Client theme service (`getTheme` + `theme/change`); the
    // toggle only writes through setTheme so the whole host switches together.
    React.useEffect(() => {
      const sync = () => setTheme(readHostTheme());
      sync();
      const unsubscribe = themeBridge?.subscribe?.(sync);
      return () => { unsubscribe?.(); };
    }, []);

    // Authorized read + real observe Snapshot subscription. Scope/history is a
    // real query; a new generation discards any late old response or event.
    React.useEffect(() => {
      let disposed = false;
      let closedByObserve = false;
      const generation = ++viewGenerationRef.current;
      const controller = new AbortController();
      setState({ kind: 'loading' });
      setSelection(null);
      selectionRef.current = null;
      setNotice('');
      setSearchOpen(false);

      void fetch(routeBase + '/timeline?scope=' + scope, {
        signal: controller.signal, credentials: 'same-origin', cache: 'no-store'
      }).then(async response => {
        if (disposed || closedByObserve || generation !== viewGenerationRef.current) return;
        if (!response.ok) {
          const revoked = response.status === 401 || response.status === 403;
          setRevokedView(revoked);
          setState({ kind: 'unavailable', revoked, reason: String(response.status) });
          return;
        }
        const result = await response.json().catch(() => undefined);
        if (disposed || closedByObserve || generation !== viewGenerationRef.current) return;
        if (isOkTimeline(result)) {
          setRevokedView(false);
          setState({ kind: 'ready', data: result });
        } else {
          const revoked = result?.status === 'unavailable';
          setRevokedView(revoked);
          setState({ kind: 'unavailable', reason: result?.status });
        }
      }).catch(() => {
        if (!disposed && !closedByObserve && !controller.signal.aborted) setState({ kind: 'unavailable' });
      });

      const source = new EventSource(routeBase + '/events?scope=' + scope);
      const onSnapshot = (event: MessageEvent) => {
        if (disposed || closedByObserve || generation !== viewGenerationRef.current) return;
        try {
          const payload = JSON.parse(String(event.data)) as { snapshot?: { result?: any } };
          const result = payload.snapshot?.result;
          if (!isOkTimeline(result)) return;
          const current = stateRef.current;
          if (current.kind === 'ready' && current.data.version === result.version) return;
          setRevokedView(false);
          setState({ kind: 'ready', data: result });
          setNotice('');
          setSelection(previous => previous && result.items.some((item: any) => item.id === previous.reqId) ? previous : null);
        } catch { /* malformed event never replaces an authorized view */ }
      };
      const onInvalidate = () => { if (!disposed) setNotice('来源发生变更，正在接收新的授权快照…'); };
      const onClosed = (event: MessageEvent) => {
        if (disposed) return;
        closedByObserve = true;
        viewGenerationRef.current += 1;
        let reason = 'closed';
        try {
          const payload = JSON.parse(String(event.data)) as { reason?: unknown };
          if (typeof payload.reason === 'string') reason = payload.reason;
        } catch { /* default closed */ }
        const revoked = reason === 'revoked' || reason === 'unavailable';
        setRevokedView(revoked);
        setSelection(null);
        selectionRef.current = null;
        setState({ kind: 'unavailable', revoked, reason });
        setNotice(revoked ? '访问已撤销，受限内容已清除。' : '实时连接已关闭；请重新连接并读取。');
      };
      const onError = () => {
        if (disposed || closedByObserve) return;
        closedByObserve = true;
        viewGenerationRef.current += 1;
        const current = stateRef.current;
        if (current.kind === 'unavailable' && current.revoked) return;
        setSelection(null);
        selectionRef.current = null;
        setState({ kind: 'unavailable', reason: 'connection' });
        setNotice('实时连接不可用，无法确认当前授权；请重新连接并读取。');
      };
      source.addEventListener('snapshot', onSnapshot as EventListener);
      source.addEventListener('invalidate', onInvalidate);
      source.addEventListener('closed', onClosed as EventListener);
      source.addEventListener('error', onError);
      return () => {
        disposed = true;
        controller.abort();
        source.removeEventListener('snapshot', onSnapshot as EventListener);
        source.removeEventListener('invalidate', onInvalidate);
        source.removeEventListener('closed', onClosed as EventListener);
        source.removeEventListener('error', onError);
        source.close();
      };
    }, [scope, reloadNonce]);

    // Measure the real plot room (canvas width, excluding index/Inspector when inline).
    React.useEffect(() => {
      const element = canvasRef.current;
      if (!element) return;
      const measure = () => setPlotWidth(Math.max(0, Math.round(element.clientWidth || 0)));
      measure();
      let observer: ResizeObserver | undefined;
      if (typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(measure);
        observer.observe(element);
      }
      window.addEventListener('resize', measure);
      return () => {
        observer?.disconnect();
        window.removeEventListener('resize', measure);
      };
    }, [state.kind]);

    React.useEffect(() => {
      const element = rootRef.current;
      if (!element) return;
      const measure = () => setContainerWidth(Math.max(0, Math.round(element.clientWidth || 0)));
      measure();
      let observer: ResizeObserver | undefined;
      if (typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(measure);
        observer.observe(element);
      }
      window.addEventListener('resize', measure);
      return () => {
        observer?.disconnect();
        window.removeEventListener('resize', measure);
      };
    }, []);

    const readyData: OkTimeline | undefined = state.kind === 'ready' ? state.data : undefined;
    const items = readyData?.items ?? [];
    const timeZone = readyData?.businessTimeZone ?? fallbackTimeZone;
    const today = todayInTimeZone(timeZone);
    const domain = readyData ? buildDomain(items, timeZone, today) : null;
    const cam = camera ?? (domain ? defaultCamera(Math.max(plotWidth, 1), domain, today) : { pxPerDay: 60, scrollX: 0 });
    environmentRef.current = { domain, plotWidth, camera: cam, today, timeZone };
    const inspectorOpen = selection !== null;
    // User index width is never rewritten by Inspector. Only at very narrow
    // containers does the *displayed* index clamp so the axis keeps a minimum
    // working bed; the stored/user width restores as soon as there is room.
    const effectiveIndexWidth = Math.min(indexWidth, Math.max(INDEX_MIN_WIDTH, containerWidth - MIN_AXIS_CANVAS));
    const availableInlinePlot = containerWidth - effectiveIndexWidth - INSPECTOR_INLINE_WIDTH;
    const realSpanPx = domain ? (domain.dataMaxDay - domain.dataMinDay) * cam.pxPerDay : Number.POSITIVE_INFINITY;
    // Inline only when the remaining real canvas is large enough AND the current
    // time precision can still show every real plan/reschedule boundary without
    // zooming. Otherwise Inspector overlays and the plot/camera stay untouched.
    const inspectorInline = inspectorOpen && availableInlinePlot >= MIN_INLINE_AXIS_CANVAS && realSpanPx + 56 <= availableInlinePlot;

    // Single camera authority: seat/revalidate against the measured plot width
    // and current domain, never rewriting precision/index on Inspector open.
    // Overlay Inspector minimally pans (same px/day) on a useful remaining bed
    // so the latest real plan stays visible left of the drawer; closing restores
    // only the pre-overlay scroll. An inline Inspector (only when the remaining
    // canvas and current precision already fit all real boundaries) uses at most
    // a minimal scroll shift; unsupported layouts never inline.
    React.useEffect(() => {
      if (!domain || plotWidth <= 0) return;
      const current = cameraRef.current;
      let next: Camera = current ?? defaultCamera(plotWidth, domain, today);
      let changed = !current;
      if (current && !coversKnownBoundaries(current, domain, plotWidth)) {
        const span = (domain.dataMaxDay - domain.dataMinDay) * current.pxPerDay;
        if (span <= plotWidth - 16) {
          const margin = Math.min(24, Math.max(0, (plotWidth - span) / 2));
          const target = clampScroll(xForDay(domain.dataMinDay, current.pxPerDay, domain, 0) - margin,
            current.pxPerDay, domain, plotWidth);
          const shifted = { ...current, scrollX: target };
          next = coversKnownBoundaries(shifted, domain, plotWidth) ? shifted : fitCamera(plotWidth, domain);
        } else {
          next = fitCamera(plotWidth, domain);
        }
        changed = true;
      } else if (current) {
        const clamped = clampScroll(current.scrollX, current.pxPerDay, domain, plotWidth);
        if (Math.abs(clamped - current.scrollX) > .5) { next = { ...current, scrollX: clamped }; changed = true; }
      }
      if (inspectorOpen && !inspectorInline) {
        if (!overlayPanRef.current) overlayPanRef.current = { savedScroll: next.scrollX };
        const uncovered = plotWidth - INSPECTOR_INLINE_WIDTH;
        if (uncovered >= 260) {
          const px = next.pxPerDay;
          // Full "<date>" labels at high zoom need a little more right breathing room;
          // denser overview label names fit a narrower margin without crossing the drawer.
          const margin = Math.min(uncovered * 0.25, next.pxPerDay >= 54 ? 84 : 56);
          const maxOverlayScroll = Math.max(0, domain.totalDays * px - uncovered);
          const latestX = xForDay(domain.dataMaxDay, px, domain, 0);
          let target = latestX - (uncovered - margin);
          // If the real plan-flag span fits the uncovered bed, do not pan past
          // the original plan anchor: keep original/intermediate/current flags together.
          const planDates = new Set<string>();
          for (const item of items) {
            planDates.add(item.schedule.original);
            planDates.add(item.schedule.current);
            for (const change of item.schedule.changes) planDates.add(change.next);
          }
          let earliestPlanX = Number.POSITIVE_INFINITY;
          for (const date of planDates) {
            const value = xForDate(date, px, domain, 0);
            if (value !== undefined && value < earliestPlanX) earliestPlanX = value;
          }
          if (Number.isFinite(earliestPlanX) && latestX - earliestPlanX <= uncovered - 4) {
            target = Math.min(target, earliestPlanX - 12);
          }
          target = Math.max(0, Math.min(maxOverlayScroll, target));
          if (Math.abs(target - next.scrollX) > .5) { next = { pxPerDay: px, scrollX: target }; changed = true; }
        }
      } else if (overlayPanRef.current) {
        const saved = overlayPanRef.current.savedScroll;
        overlayPanRef.current = null;
        const target = clampScroll(saved, next.pxPerDay, domain, plotWidth);
        if (Math.abs(target - next.scrollX) > .5) { next = { ...next, scrollX: target }; changed = true; }
      }
      if (changed) setCamera(next);
    }, [plotWidth, state.kind, domain?.startDay, domain?.endDay, containerWidth, inspectorOpen, inspectorInline]);

    const applySelection = (next: AtlasSelection | null, trigger?: any) => {
      const wasOpen = selectionRef.current !== null;
      if (next === null) {
        const triggerToRestore = lastInspectorTriggerRef.current;
        const focusKey = lastInspectorFocusKeyRef.current;
        lastInspectorTriggerRef.current = null;
        lastInspectorFocusKeyRef.current = null;
        selectionRef.current = null;
        pendingInspectorFocusRef.current = { element: triggerToRestore ?? undefined, key: focusKey ?? undefined };
        setSelection(null);
        return;
      }
      const fromInspector = !!trigger?.closest?.('[data-atlas-inspector]');
      if (!fromInspector && trigger) {
        lastInspectorTriggerRef.current = trigger;
        lastInspectorFocusKeyRef.current = trigger.getAttribute?.('data-atlas-focus-key') ?? null;
      }
      pendingInspectorFocusTargetRef.current = wasOpen || fromInspector ? 'title' : 'close';
      selectionRef.current = next;
      setSelection(next);
    };
    const selectRequirement = (item: any, trigger?: any, focus: 'summary' | 'plan' | 'changes' = 'summary') => {
      applySelection({ kind: 'requirement', reqId: item.id, focus }, trigger);
    };
    const selectNode = (item: any, nodeId: string, trigger?: any) => applySelection({ kind: 'node', reqId: item.id, nodeId }, trigger);
    const selectChange = (item: any, index: number, trigger?: any) => applySelection({ kind: 'change', reqId: item.id, index }, trigger);
    const selectEvidence = (item: any, evidenceId: string, trigger?: any) => applySelection({ kind: 'evidence', reqId: item.id, evidenceId }, trigger);
    const closeInspector = () => applySelection(null);

    const closeSearch = () => {
      pendingSearchFocusRef.current = true;
      setSearchOpen(false);
      setSearchQuery('');
    };
    const openSearch = () => {
      pendingSearchFocusRef.current = false;
      setDemoOpen(false);
      setSearchQuery('');
      setSearchOpen(true);
    };
    const chooseFromSearch = (next: AtlasSelection) => {
      pendingSearchFocusRef.current = false;
      const trigger = searchTriggerRef.current;
      setSearchOpen(false);
      setSearchQuery('');
      applySelection(next, trigger);
    };
    const toggleDemo = () => {
      setDemoOpen(open => {
        if (!open) setSearchOpen(false);
        return !open;
      });
    };
    const closeDemo = (restoreFocus: boolean) => {
      setDemoOpen(false);
      if (restoreFocus) window.requestAnimationFrame(() => demoTriggerRef.current?.focus?.());
    };

    React.useEffect(() => {
      if (!demoOpen) return;
      const onPointerDown = (event: PointerEvent) => {
        if (demoWrapRef.current && !demoWrapRef.current.contains(event.target)) setDemoOpen(false);
      };
      window.addEventListener('pointerdown', onPointerDown, true);
      return () => window.removeEventListener('pointerdown', onPointerDown, true);
    }, [demoOpen]);

    React.useEffect(() => {
      if (!searchOpen) return;
      window.requestAnimationFrame(() => {
        searchInputRef.current?.focus?.();
        searchInputRef.current?.select?.();
      });
    }, [searchOpen]);

    // Search is a real modal: Tab/Shift+Tab cycle only inside the palette and a
    // focus-in guard brings stray pointer/programmatic focus back to its input,
    // so host sidebar controls never become the next Tab stop.
    React.useEffect(() => {
      if (!searchOpen) return;
      const layer = searchLayerRef.current;
      const focusables = () => {
        if (!layer) return [];
        return [...layer.querySelectorAll('input, button:not([disabled]), [tabindex]:not([tabindex="-1"])')]
          .filter((node: any) => node.getClientRects().length > 0);
      };
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key !== 'Tab') return;
        const list = focusables();
        if (list.length === 0) return;
        const first = list[0];
        const last = list[list.length - 1];
        const active = document.activeElement;
        if (event.shiftKey) {
          if (active === first || !layer.contains(active)) { event.preventDefault(); last.focus(); }
        } else if (active === last || !layer.contains(active)) {
          event.preventDefault(); first.focus();
        }
      };
      const onFocusIn = (event: FocusEvent) => {
        if (layer && event.target instanceof Node && !layer.contains(event.target)) {
          searchInputRef.current?.focus?.();
        }
      };
      window.addEventListener('keydown', onKeyDown, true);
      window.addEventListener('focusin', onFocusIn, true);
      return () => {
        window.removeEventListener('keydown', onKeyDown, true);
        window.removeEventListener('focusin', onFocusIn, true);
      };
    }, [searchOpen]);

    // Return focus to the visible search trigger after the palette commits closed.
    React.useEffect(() => {
      if (searchOpen || !pendingSearchFocusRef.current) return;
      pendingSearchFocusRef.current = false;
      const timer = window.setTimeout(() => searchTriggerRef.current?.focus?.(), 0);
      return () => window.clearTimeout(timer);
    }, [searchOpen]);

    // Restore focus only after React has committed Inspector removal/camera
    // restoration, so the original trigger (or its keyed current DOM element)
    // becomes active again instead of focus falling to document.body.
    React.useEffect(() => {
      if (selection !== null) {
        const target = pendingInspectorFocusTargetRef.current;
        if (!target) return;
        pendingInspectorFocusTargetRef.current = null;
        const timer = window.setTimeout(() => {
          if (target === 'title') inspectorTitleRef.current?.focus?.();
          else inspectorCloseRef.current?.focus?.();
        }, 0);
        return () => window.clearTimeout(timer);
      }
      const pending = pendingInspectorFocusRef.current;
      if (!pending) return;
      pendingInspectorFocusRef.current = null;
      const timer = window.setTimeout(() => {
        let target = pending.element && pending.element.isConnected ? pending.element : null;
        if (!target && pending.key && rootRef.current) {
          target = rootRef.current.querySelector('[data-atlas-focus-key="' + String(pending.key).replace(/"/g, '\\"') + '"]');
        }
        target?.focus?.();
      }, 0);
      return () => window.clearTimeout(timer);
    }, [selection]);

    React.useEffect(() => {
      const onKeyDown = (event: KeyboardEvent) => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
          event.preventDefault();
          openSearch();
          return;
        }
        if (event.key !== 'Escape') return;
        if (searchOpen) { event.preventDefault(); closeSearch(); return; }
        if (demoOpen) { event.preventDefault(); closeDemo(true); return; }
        if (selectionRef.current) { event.preventDefault(); closeInspector(); }
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }, [searchOpen, demoOpen, selection]);

    const submitControl = async (action: 'reschedule' | 'revoke' | 'grant') => {
      if (busy) return;
      setBusy(true);
      if (action === 'reschedule') setNotice('已提交合成来源改期，等待真实授权快照刷新…');
      else if (action === 'revoke') setNotice('正在模拟来源撤权…');
      else setNotice('正在恢复授权…');
      try {
        const response = await fetch(routeBase + '/control', {
          method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, payload: {} })
        });
        const body = await response.json().catch(() => undefined);
        if (!response.ok || !body?.ok) {
          setNotice('合成来源操作未完成：' + String(body?.result?.status ?? response.status));
          return;
        }
        if (action === 'reschedule') {
          // Wait for the real store watch/observe Snapshot; never patch the view locally.
        } else if (action === 'revoke') {
          viewGenerationRef.current += 1;
          setRevokedView(true);
          setSelection(null);
          selectionRef.current = null;
          setState({ kind: 'unavailable', revoked: true, reason: 'revoked' });
          setNotice('访问已撤销，受限内容已清除。');
        } else {
          setRevokedView(false);
          setState({ kind: 'unavailable', revoked: false, reason: 'granted' });
          setNotice('已恢复授权；请点击“重新连接并读取”获取新的授权基线。');
        }
      } catch {
        setNotice('合成来源操作不可用，请稍后重试。');
      } finally {
        setBusy(false);
      }
    };
    const retry = () => setReloadNonce(value => value + 1);

    // Pointer panning and index-width resizing (only while actively dragging).
    React.useEffect(() => {
      if (!dragging) return;
      const onMove = (event: MouseEvent) => {
        const drag = dragRef.current;
        const env = environmentRef.current;
        if (!drag || !env.domain) return;
        const delta = event.clientX - drag.startX;
        if (Math.abs(delta) > 2) drag.moved = true;
        setCamera(previous => {
          const base = previous ?? env.camera;
          return { pxPerDay: base.pxPerDay, scrollX: clampScroll(drag.startScroll - delta, base.pxPerDay, env.domain, env.plotWidth) };
        });
      };
      const onUp = () => {
        if (dragRef.current?.moved) suppressClickRef.current = true;
        draggingRef.current = false;
        setDragging(false);
        dragRef.current = null;
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      return () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
    }, [dragging]);

    React.useEffect(() => {
      if (!resizingIndex) return;
      const onMove = (event: MouseEvent) => {
        const state0 = resizeRef.current;
        if (!state0) return;
        const next = Math.max(240, Math.min(420, state0.startWidth + (event.clientX - state0.startX)));
        setIndexWidth(next);
      };
      const onUp = () => { setResizingIndex(false); resizeRef.current = null; };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      return () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
    }, [resizingIndex]);

    const onCanvasPointerDown = (event: any) => {
      if (event.button !== 0 || !domain || event.target?.closest?.('button')) return;
      dragRef.current = { startX: event.clientX, startScroll: cam.scrollX, moved: false };
      draggingRef.current = true;
      suppressClickRef.current = false;
      setDragging(true);
      event.preventDefault();
    };
    const onBlankClick = () => {
      if (suppressClickRef.current) { suppressClickRef.current = false; return; }
      if (selectionRef.current) closeInspector();
    };
    const pointAnchor = (element: any, clientX: number) => {
      const rect = element?.getBoundingClientRect?.();
      return rect ? Math.max(0, Math.min(plotWidth, clientX - rect.left)) : plotWidth / 2;
    };
    const zoomAt = (anchorX: number, targetPx: number) => {
      if (!domain || plotWidth <= 0) return;
      setCamera(previous => zoomCamera(previous ?? cam, anchorX, targetPx, domain, plotWidth));
    };
    const onAxisWheel = (event: any) => {
      if (!domain) return;
      event.preventDefault();
      zoomAt(pointAnchor(event.currentTarget, event.clientX), cam.pxPerDay * Math.exp(-event.deltaY * 0.0016));
    };
    const onCanvasWheel = (event: any) => {
      if (!domain) return;
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        zoomAt(pointAnchor(event.currentTarget, event.clientX), cam.pxPerDay * Math.exp(-event.deltaY * 0.0018));
      } else if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
        event.preventDefault();
        const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
        setCamera(previous => panCamera(previous ?? cam, delta, domain, plotWidth));
      }
    };
    const goToday = () => {
      if (!domain) return;
      setCamera({ pxPerDay: cam.pxPerDay, scrollX: scrollForToday(today, cam.pxPerDay, Math.max(plotWidth, 1), domain) });
    };
    const fitAll = () => { if (domain) setCamera(fitCamera(Math.max(plotWidth, 1), domain)); };
    const panRange = (direction: number) => {
      if (domain) setCamera(panCamera(cam, direction * Math.max(120, plotWidth * 0.62), domain, Math.max(plotWidth, 1)));
    };
    const onAxisKeyDown = (event: any) => {
      if (!domain || plotWidth <= 0) return;
      const page = Math.max(cam.pxPerDay, plotWidth * 0.62);
      let next = cam;
      if (event.key === 'ArrowLeft') next = panCamera(cam, -Math.max(cam.pxPerDay, 24), domain, plotWidth);
      else if (event.key === 'ArrowRight') next = panCamera(cam, Math.max(cam.pxPerDay, 24), domain, plotWidth);
      else if (event.key === 'PageUp') next = panCamera(cam, -page, domain, plotWidth);
      else if (event.key === 'PageDown') next = panCamera(cam, page, domain, plotWidth);
      else if (event.key === 'Home') next = { pxPerDay: cam.pxPerDay, scrollX: 0 };
      else if (event.key === 'End') next = panCamera(cam, Number.MAX_SAFE_INTEGER, domain, plotWidth);
      else return;
      event.preventDefault();
      setCamera(next);
    };

    let rangeLabel = '—';
    if (domain) {
      const width = Math.max(plotWidth, 1);
      const first = Math.max(domain.startDay, Math.floor(domain.startDay + cam.scrollX / cam.pxPerDay + 0.001));
      const last = Math.min(domain.endDay, Math.min(domain.startDay + domain.totalDays - 1, Math.floor(domain.startDay + (cam.scrollX + width) / cam.pxPerDay - 0.001)));
      rangeLabel = monthDayLabel(dateFromDay(Math.min(first, domain.endDay))) + ' – ' + monthDayLabel(dateFromDay(Math.max(last, domain.startDay)));
    }
    const selectedItem = selection ? items.find(item => item.id === selection.reqId) : undefined;
    const primary = items.find(item => item.id === 'R-101') ?? items[0];
    const nextSynthetic = nextSyntheticUpdate(primary);
    const metrics = density === 'compact'
      ? { rowHeight: 96, trackY: 30, eventTops: [59, 77] as const, labelTop: 39, labelStep: 16, labelRows: 1, compact: true }
      : { rowHeight: 120, trackY: 38, eventTops: [86, 104] as const, labelTop: 48, labelStep: 18, labelRows: 2, compact: false };
    const axisNow = domain ? Math.max(domain.startDay, Math.min(domain.endDay, Math.floor(domain.startDay + cam.scrollX / Math.max(1, cam.pxPerDay) + 0.001))) : 0;
    const axisMax = domain ? Math.max(domain.startDay, domain.endDay - Math.max(1, Math.floor(plotWidth / Math.max(1, cam.pxPerDay)))) : 0;
    const emptyTitle = scope === 'completed' ? '没有可见的已完成需求' : '没有可见的未归档需求';
    const emptyBody = scope === 'completed'
      ? '当前获准范围与筛选下没有已完成需求；这不代表组织内没有历史。'
      : '当前获准范围与筛选下没有可观察的需求；这不代表组织内没有其他需求。';

    const stateScreen = () => {
      if (state.kind === 'loading' || state.kind === 'idle') {
        return h('div', { className: 'atlas-state', 'data-kind': 'loading', 'data-atlas-loading': '', role: 'status' },
          h('span', { className: 'atlas-state-icon' }, h('span', { className: 'atlas-demo-sub', style: { margin: 0 } }, '…')),
          h('h2', null, '正在读取获准观察…'),
          h('p', null, '通过真实受管 R-101 读取与 observe Snapshot 订阅获取当前授权范围。')
        );
      }
      if (state.kind === 'unavailable' && state.revoked) {
        return h('div', { className: 'atlas-state', 'data-kind': 'revoked', 'data-atlas-revoked': '', role: 'alert' },
          h('span', { className: 'atlas-state-icon' }, atlasIcon(h, 'lock', 18)),
          h('h2', null, '访问已撤销'),
          h('p', null, '受限需求内容已清除，当前无法读取需求。可在顶部“合成数据 · 演示控制”中模拟恢复授权，再重新连接并读取新的获准基线。'),
          h('div', { className: 'atlas-state-actions' },
            h('button', { type: 'button', className: 'atlas-btn', 'data-atlas-state-retry': '', disabled: busy, onClick: retry }, '重新连接并读取')
          )
        );
      }
      if (state.kind === 'unavailable' && state.reason === 'granted') {
        return h('div', { className: 'atlas-state', 'data-kind': 'granted', 'data-atlas-granted': '', role: 'status' },
          h('span', { className: 'atlas-state-icon', style: { background: 'var(--atlas-livebg)', color: 'var(--atlas-live)' } }, atlasIcon(h, 'check', 18)),
          h('h2', null, '已恢复授权，等待重新读取'),
          h('p', null, '授权已恢复；旧内容仍保持清空。请点击下方按钮重新连接并读取新的获准基线。'),
          h('div', { className: 'atlas-state-actions' },
            h('button', { type: 'button', className: 'atlas-btn', 'data-variant': 'primary', 'data-atlas-state-retry': '', disabled: busy, onClick: retry }, '重新连接并读取')
          )
        );
      }
      return h('div', { className: 'atlas-state', 'data-kind': 'unavailable', 'data-atlas-unavailable': '', role: 'status' },
        h('span', { className: 'atlas-state-icon' }, h('span', null, '!')),
        h('h2', null, '暂不可用或无法确认当前授权'),
        h('p', null, '不显示旧内容。请重新连接并读取，或从顶部“合成数据 · 演示控制”检查来源状态。'),
        h('div', { className: 'atlas-state-actions' },
          h('button', { type: 'button', className: 'atlas-btn', 'data-atlas-state-retry': '', disabled: busy, onClick: retry }, '重新连接并读取')
        )
      );
    };

    return h('div', {
      className: 'atlas-app', ref: rootRef, 'data-atlas-app': '', 'data-atlas-theme': theme, 'data-density': density,
      'data-atlas-inspector-mode': inspectorOpen ? (inspectorInline ? 'inline' : 'overlay') : 'closed',
      'data-atlas-zoom': cam.pxPerDay < 48 ? 'overview' : 'detail',
      style: { '--atlas-index-w': effectiveIndexWidth + 'px' }
    },
      h('style', null, TOKENS_CSS + WORKSPACE_CSS + OVERLAYS_CSS),
      TopBar({
        h, theme, stateKind: state.kind === 'unavailable' && state.reason === 'granted' ? 'granted' : state.kind, demoOpen,
        onToggleTheme: () => {
          const next: Theme = theme === 'light' ? 'dark' : 'light';
          if (themeBridge) {
            try { themeBridge.setTheme(next); setTheme(next); return; } catch { /* fallback below */ }
          }
          setTheme(next);
        },
        onOpenSearch: openSearch, onToggleDemo: toggleDemo, searchTriggerRef, demoTriggerRef: demoTriggerRef, demoWrapRef: demoWrapRef,
        demoPopoverRef: null,
        demo: {
          busy, ready: !!readyData, nextSynthetic, currentDate: primary?.schedule.current, notice, revokedView,
          granted: state.kind === 'unavailable' && state.reason === 'granted',
          handlers: {
            onReschedule: () => { void submitControl('reschedule'); },
            onRevoke: () => { void submitControl('revoke'); },
            onGrant: () => { void submitControl('grant'); },
            onRetry: retry
          }
        }
      }),
      Heading({ h, state, scope, summary: readyData ? summaryFor(items, readyData.coverage, scope) : [], today, timeZone }),
      Toolbar({
        h, stateKind: state.kind, density, theme, scope, notice, rangeLabel,
        zoomLabel: Math.round(cam.pxPerDay) + ' px/日',
        onPrevRange: () => panRange(-1), onNextRange: () => panRange(1), onToday: goToday, onFit: fitAll,
        onZoomOut: () => zoomAt(plotWidth / 2, cam.pxPerDay * 0.82),
        onZoomIn: () => zoomAt(plotWidth / 2, cam.pxPerDay / 0.82),
        onDensity: (value: Density) => setDensity(value), onScope: (value: Scope) => setScope(value)
      }),
      h('div', { className: 'atlas-workspace', 'data-atlas-workspace': '' },
        readyData && domain
          ? h('div', { style: { display: 'contents' } },
              IndexPane({
                h, items, today, selection,
                onSelectRequirement: (item: any, trigger: any) => selectRequirement(item, trigger, 'summary'),
                onSelectChanges: (item: any, index: number, trigger: any) => selectChange(item, index, trigger),
                scope, width: effectiveIndexWidth,
                resizing: resizingIndex,
                onResizeBy: (delta: number) => setIndexWidth(previous => Math.max(INDEX_MIN_WIDTH, Math.min(INDEX_MAX_WIDTH, previous + delta))),
                onResizeTo: (value: number) => setIndexWidth(Math.max(INDEX_MIN_WIDTH, Math.min(INDEX_MAX_WIDTH, value))),
                onResizeStart: (event: any) => {
                  resizeRef.current = { startX: event.clientX, startWidth: indexWidth };
                  setResizingIndex(true);
                  event.preventDefault();
                }
              }),
              Timeline({
                h, items, timeZone, today, domain, camera: cam, plotWidth, metrics, selection, dragging, rangeLabel,
                layoutWidth: inspectorOpen && !inspectorInline && plotWidth - INSPECTOR_INLINE_WIDTH >= 260
                  ? plotWidth - INSPECTOR_INLINE_WIDTH : plotWidth,
                axisMin: domain.startDay, axisMax, axisNow, onAxisKeyDown,
                canvasHint: inspectorOpen && !inspectorInline
                  ? (plotWidth - INSPECTOR_INLINE_WIDTH >= 260 ? 'Esc 关闭查看完整轨迹与改期历史' : 'Esc 关闭')
                  : '选择需求、空心计划节点或改期事件打开 Inspector；实际发生时间来源未提供',
                axisRef, canvasRef,
                onAxisWheel, onCanvasWheel, onCanvasPointerDown, onBlankClick,
                onSelectRequirement: selectRequirement, onSelectNode: selectNode, onSelectChange: selectChange,
                emptyTitle, emptyBody
              } as any),
              selectedItem ? Inspector({
                h, item: selectedItem, selection: selection as AtlasSelection, timeZone, today,
                closeRef: inspectorCloseRef, titleRef: inspectorTitleRef, onClose: closeInspector,
                onSelectRequirement: selectRequirement, onSelectNode: selectNode,
                onSelectChange: selectChange, onSelectEvidence: selectEvidence
              }) : null
            )
          : stateScreen()
      ),
      Footer({ h }),
      searchOpen ? SearchPalette({
        h, query: searchQuery, onQuery: setSearchQuery, inputRef: searchInputRef, layerRef: searchLayerRef, items,
        onSelect: chooseFromSearch, onClose: closeSearch
      }) : null
    );
  };
}
