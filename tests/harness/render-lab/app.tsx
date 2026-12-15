// WN-M3-H5-RENDER — instrumented windowed timeline baseline (Render Lab only).
// This is an isolated synthetic evidence entry, not production UI and not the
// #68 timeline list. DOM elements are the rendered marks; no Canvas/PixiJS.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, KeyboardEvent as ReactKeyboardEvent } from 'react';
import {
  LAB, RESCHEDULE_COMMANDS, applyRescheduleCommand, createFixture
} from './fixture.mjs';
import {
  clamp, computePan, computeRowWindow, computeZoom, dateLabel, maxScrollX, maxScrollY,
  selectRowEvents, visibleTicks
} from './layout';
import type { LaidOutEvent, Transform } from './layout';

interface LabConfig {
  rowCount: number;
  lagMs: number;
  fault: string;
}

interface Committed {
  authorized: boolean;
  authGeneration: number;
  rows: any[];
  rowsRevision: number;
  transform: Transform;
  appliedToken: number;
}

const DEFAULT_TRANSFORM: Transform = { originDay: 0, pxPerDay: LAB.defaultScalePxPerDay, scrollX: 0, scrollY: 0 };

function readConfig(): LabConfig {
  const params = new URLSearchParams(window.location.search);
  const rowCount = params.get('rows') === '498' ? LAB.variantRows : LAB.rows;
  const lag = Number(params.get('lag') ?? 0);
  return {
    rowCount,
    lagMs: Number.isFinite(lag) ? clamp(lag, 0, 500) : 0,
    fault: params.get('fault') ?? ''
  };
}

export function Lab() {
  const config = useMemo(readConfig, []);
  const [mounted, setMounted] = useState(false);
  const [mountKey, setMountKey] = useState(0);

  useEffect(() => {
    const w = window as any;
    w.__renderLab = {
      getSnapshot: () => {
        const impl = w.__renderLabImpl;
        return impl ? impl.getSnapshot() : {
          mounted: false, authorized: false, rowsCount: 0, totalRowCountSetting: config.rowCount,
          transform: null, requestedTransform: null, appliedLayouts: 0, droppedStaleLayouts: 0,
          cancelledByRevoke: 0, publishedReschedules: 0, lagMs: config.lagMs, fault: config.fault
        };
      },
      publishReschedule: (id: string) => w.__renderLabImpl?.publishReschedule(id) ?? { ok: false, reason: 'unmounted' },
      revoke: () => w.__renderLabImpl?.revoke() ?? { ok: false, reason: 'unmounted' },
      grant: () => w.__renderLabImpl?.grant() ?? { ok: false, reason: 'unmounted' }
    };
    return () => { delete w.__renderLab; };
  }, [config]);

  return (
    <div className="lab-app">
      <header className="lab-header">
        <h1>Render Lab · 高密度时间轴窗口化基线</h1>
        <p className="lab-scope" data-testid="scope-note">
          合成授权视图 · {config.rowCount} 行 · 窗口化 DOM 文本/标记单候选实验入口（不选 renderer；不宣称 #68 生产分页、真实宿主 push/Delta 或完整 Atlas 引擎）
        </p>
        <div className="lab-controls">
          <button
            type="button"
            data-testid="mount-toggle"
            onClick={() => {
              if (mounted) setMounted(false);
              else { setMountKey((value) => value + 1); setMounted(true); }
            }}
          >
            {mounted ? '卸载实验' : '挂载实验'}
          </button>
          <span className="config-note">lag={config.lagMs}ms{config.fault ? ' · fault=' + config.fault : ''}</span>
        </div>
      </header>
      {mounted
        ? <RenderLab key={mountKey} config={config} />
        : <main className="lab-empty" data-testid="unmounted-placeholder">实验未挂载。点击“挂载实验”创建隔离的合成授权视图。</main>}
    </div>
  );
}

function RenderLab({ config }: { config: LabConfig }) {
  const { lagMs, fault, rowCount } = config;
  const freshRowsRef = useRef<any[]>(createFixture(rowCount));
  const [committed, setCommitted] = useState<Committed>(() => ({
    authorized: true, authGeneration: 1, rows: freshRowsRef.current, rowsRevision: 0,
    transform: { ...DEFAULT_TRANSFORM }, appliedToken: 0
  }));
  const committedRef = useRef<Committed>(committed);
  const rowsRef = useRef<any[]>(freshRowsRef.current);
  const rowsRevisionRef = useRef(0);
  const transformRef = useRef<Transform>({ ...DEFAULT_TRANSFORM });
  const tokenRef = useRef(0);
  const authRef = useRef({ granted: true, generation: 1 });
  const statsRef = useRef({ appliedLayouts: 0, droppedStaleLayouts: 0, cancelledByRevoke: 0, publishedReschedules: 0, layoutRequests: [] as any[] });
  const timersRef = useRef<Set<number>>(new Set());
  const rafHandlesRef = useRef<Set<number>>(new Set());
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; startScrollX: number; startScrollY: number; pxPerDay: number } | null>(null);
  const pendingFocusRef = useRef<string | null>(null);

  const plotRef = useRef<HTMLDivElement | null>(null);
  const [plotSize, setPlotSize] = useState({ plotWidth: 0, bodyHeight: 0 });
  const plotSizeRef = useRef(plotSize);
  plotSizeRef.current = plotSize;

  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const focusedKeyRef = useRef<string | null>(null);
  const [arrivedKeys, setArrivedKeys] = useState<Set<string>>(new Set());
  const [reducedMotion, setReducedMotion] = useState(false);
  const reducedMotionRef = useRef(false);
  reducedMotionRef.current = reducedMotion;
  const [statusMessage, setStatusMessage] = useState(
    '已授权：' + rowCount + ' 行合成视图已挂载（窗口化 DOM 基线）'
  );

  const setFocusKey = (key: string | null) => {
    focusedKeyRef.current = key;
    setFocusedKey(key);
  };

  // ---- instrumented layout commit pipeline --------------------------------
  // Zoom/reschedule work is scheduled on rAF (plus optional simulated slow
  // layout lag). Each request gets a generation token; stale tokens must be
  // dropped. `fault=stale-layout` deliberately disables that fence as a
  // counterexample probe.
  const scheduleCommit = useCallback((targetTransform: Transform) => {
    if (!authRef.current.granted) return;
    const token = ++tokenRef.current;
    // Simulated slow-layout cost: a larger scale change needs more layout work
    // and finishes later. With a positive base lag, an older heavier request can
    // therefore finish AFTER a newer lighter one; the generation token is the
    // only thing preventing a late old layout from overwriting the latest one.
    const baseScale = committedRef.current.transform.pxPerDay;
    const scaleCost = Math.abs(Math.log(targetTransform.pxPerDay / baseScale));
    const delayMs = lagMs > 0 ? Math.round(lagMs + Math.min(1400, scaleCost * 900)) : 0;
    statsRef.current.layoutRequests.push({ token, delayMs, baseScale, targetScale: targetTransform.pxPerDay, targetScrollX: targetTransform.scrollX });
    const commit = () => {
      if (fault !== 'stale-layout' && token !== tokenRef.current) {
        statsRef.current.droppedStaleLayouts += 1;
        return;
      }
      if (!authRef.current.granted) {
        statsRef.current.cancelledByRevoke += 1;
        return;
      }
      const next: Committed = {
        authorized: true,
        authGeneration: authRef.current.generation,
        rows: rowsRef.current,
        rowsRevision: rowsRevisionRef.current,
        transform: targetTransform,
        appliedToken: token
      };
      committedRef.current = next;
      statsRef.current.appliedLayouts += 1;
      setCommitted(next);
    };
    const rafId = requestAnimationFrame(() => {
      rafHandlesRef.current.delete(rafId);
      if (fault !== 'stale-layout' && token !== tokenRef.current) {
        statsRef.current.droppedStaleLayouts += 1;
        return;
      }
      if (!authRef.current.granted) {
        statsRef.current.cancelledByRevoke += 1;
        return;
      }
      if (delayMs > 0) {
        const timer = window.setTimeout(() => {
          timersRef.current.delete(timer);
          commit();
        }, delayMs);
        timersRef.current.add(timer);
      } else {
        commit();
      }
    });
    rafHandlesRef.current.add(rafId);
  }, [fault, lagMs]);

  // Immediate transform commit for pan/drag: invalidates pending layout tokens.
  const applyTransformImmediate = useCallback((nextTransform: Transform) => {
    if (!authRef.current.granted) return;
    tokenRef.current += 1;
    const next: Committed = {
      authorized: true,
      authGeneration: authRef.current.generation,
      rows: rowsRef.current,
      rowsRevision: rowsRevisionRef.current,
      transform: nextTransform,
      appliedToken: tokenRef.current
    };
    committedRef.current = next;
    statsRef.current.appliedLayouts += 1;
    setCommitted(next);
  }, []);

  const requestZoom = useCallback((factor: number, anchorX: number) => {
    if (!authRef.current.granted) return;
    const size = plotSizeRef.current;
    if (size.plotWidth <= 0 || !Number.isFinite(factor) || factor <= 0) return;
    const next = computeZoom(transformRef.current, factor, clamp(anchorX, 0, size.plotWidth), size.plotWidth);
    transformRef.current = next;
    scheduleCommit(next);
  }, [scheduleCommit]);

  const panBy = useCallback((dx: number, dy: number) => {
    if (!authRef.current.granted) return;
    const size = plotSizeRef.current;
    if (size.plotWidth <= 0 || size.bodyHeight <= 0) return;
    const rows = committedRef.current.rows;
    if (!rows.length) return;
    const next = computePan(transformRef.current, dx, dy, size.plotWidth, rows.length, size.bodyHeight);
    transformRef.current = next;
    applyTransformImmediate(next);
  }, [applyTransformImmediate]);

  // ---- authorization: revoke clears all derived rows/marks and pending work -
  const revoke = useCallback(() => {
    if (!authRef.current.granted) return { ok: false, reason: 'already-revoked' };
    authRef.current = { granted: false, generation: authRef.current.generation };
    tokenRef.current += 1;
    for (const rafId of rafHandlesRef.current) cancelAnimationFrame(rafId);
    rafHandlesRef.current.clear();
    let cancelledTimers = 0;
    for (const timer of timersRef.current) {
      clearTimeout(timer);
      cancelledTimers += 1;
    }
    timersRef.current.clear();
    statsRef.current.cancelledByRevoke += cancelledTimers;
    dragRef.current = null;
    pendingFocusRef.current = null;
    // Never keep old authorized content around while unauthorized.
    rowsRef.current = freshRowsRef.current;
    rowsRevisionRef.current = 0;
    transformRef.current = { ...DEFAULT_TRANSFORM };
    focusedKeyRef.current = null;
    setFocusedKey(null);
    setArrivedKeys(new Set());
    const next: Committed = {
      authorized: false, authGeneration: authRef.current.generation, rows: [], rowsRevision: -1,
      transform: { ...DEFAULT_TRANSFORM }, appliedToken: tokenRef.current
    };
    committedRef.current = next;
    setCommitted(next);
    setStatusMessage('已撤权：旧图层、行、文本与待提交布局已立即清除');
    return { ok: true, cancelledPendingTimers: cancelledTimers };
  }, []);

  const grant = useCallback(() => {
    if (authRef.current.granted) return { ok: false, reason: 'already-granted' };
    authRef.current = { granted: true, generation: authRef.current.generation + 1 };
    rowsRef.current = freshRowsRef.current;
    rowsRevisionRef.current = 0;
    transformRef.current = { ...DEFAULT_TRANSFORM };
    scheduleCommit(transformRef.current);
    setStatusMessage('已恢复授权：从合法合成 baseline 重新挂载（授权代次 ' + authRef.current.generation + '）');
    return { ok: true, generation: authRef.current.generation };
  }, [scheduleCommit]);

  // ---- authorized view revision (synthetic reschedule) ---------------------
  const publishReschedule = useCallback((commandId: string) => {
    if (!authRef.current.granted) return { ok: false, reason: 'revoked' };
    const command = (RESCHEDULE_COMMANDS as any)[commandId];
    if (!command) return { ok: false, reason: 'unknown-command' };
    let nextRows: any[];
    try {
      nextRows = applyRescheduleCommand(rowsRef.current, commandId);
    } catch (error) {
      return { ok: false, reason: String(error) };
    }
    const before = rowsRef.current;
    const changed: string[] = [];
    nextRows.forEach((row: any, index: number) => {
      for (const event of row.events) {
        const previous = before[index].events.find((item: any) => item.key === event.key);
        if (!previous || previous.startDay !== event.startDay || previous.endDay !== event.endDay) changed.push(event.key);
      }
    });
    rowsRef.current = nextRows;
    rowsRevisionRef.current += 1;
    statsRef.current.publishedReschedules += 1;
    setArrivedKeys(new Set(changed));
    scheduleCommit(transformRef.current);
    const revision = rowsRevisionRef.current;
    setStatusMessage('已发布合成改期：' + command.label + ' · 视图修订 ' + revision + '（' + changed.length + ' 个事件日期变化）');
    return { ok: true, revision, changed: changed.length };
  }, [scheduleCommit]);

  const getSnapshot = useCallback(() => {
    const c = committedRef.current;
    const stats = statsRef.current;
    const size = plotSizeRef.current;
    return {
      mounted: true,
      authorized: c.authorized,
      authGeneration: c.authGeneration,
      rowsRevision: c.rowsRevision,
      latestAuthorizedRowsRevision: rowsRevisionRef.current,
      rowsCount: c.rows.length,
      totalRowCountSetting: rowCount,
      rowHeight: LAB.rowHeight,
      domainDays: LAB.domainDays,
      transform: { ...c.transform },
      requestedTransform: { ...transformRef.current },
      plotWidth: size.plotWidth,
      bodyHeight: size.bodyHeight,
      appliedLayouts: stats.appliedLayouts,
      droppedStaleLayouts: stats.droppedStaleLayouts,
      cancelledByRevoke: stats.cancelledByRevoke,
      publishedReschedules: stats.publishedReschedules,
      layoutRequests: stats.layoutRequests.slice(),
      focusedKey: focusedKeyRef.current,
      reducedMotion: reducedMotionRef.current,
      motionMode: reducedMotionRef.current ? 'reduced' : 'full',
      lagMs,
      fault
    };
  }, [fault, lagMs, rowCount]);

  // ---- effects -------------------------------------------------------------
  const apiRef = useRef({ getSnapshot, publishReschedule, revoke, grant });
  apiRef.current = { getSnapshot, publishReschedule, revoke, grant };
  useEffect(() => {
    const w = window as any;
    const api = {
      getSnapshot: () => apiRef.current.getSnapshot(),
      publishReschedule: (id: string) => apiRef.current.publishReschedule(id),
      revoke: () => apiRef.current.revoke(),
      grant: () => apiRef.current.grant()
    };
    w.__renderLabImpl = api;
    return () => { if (w.__renderLabImpl === api) delete w.__renderLabImpl; };
  }, []);

  // Unmount releases every rAF/timer owned by the layout pipeline.
  useEffect(() => () => {
    for (const rafId of rafHandlesRef.current) cancelAnimationFrame(rafId);
    rafHandlesRef.current.clear();
    for (const timer of timersRef.current) clearTimeout(timer);
    timersRef.current.clear();
    dragRef.current = null;
  }, []);

  // Bounded measurement observer, disconnected on unmount.
  useEffect(() => {
    const el = plotRef.current;
    if (!el) return undefined;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setPlotSize((previous) => (
          previous.plotWidth === rect.width && previous.bodyHeight === rect.height
            ? previous : { plotWidth: rect.width, bodyHeight: rect.height }
        ));
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Reduced-motion preference is observed, with listener removed on unmount.
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  // Wheel routing: ctrl+wheel is the pinch candidate (time zoom anchored at the
  // pointer); plain wheel pans. Registered non-passive so zoom can prevent the
  // browser's page zoom default; removed when the component unmounts.
  useEffect(() => {
    const el = plotRef.current;
    if (!el) return undefined;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (!authRef.current.granted) return;
      const size = plotSizeRef.current;
      if (size.plotWidth <= 0) return;
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? Math.max(120, size.plotWidth * 0.8) : 1;
      let dx = event.deltaX * unit;
      let dy = event.deltaY * unit;
      if (event.ctrlKey) {
        const delta = Math.abs(dy) >= Math.abs(dx) ? dy : dx;
        if (delta === 0) return;
        const rect = el.getBoundingClientRect();
        const anchorX = clamp(event.clientX - rect.left, 0, size.plotWidth);
        requestZoom(Math.exp(-delta * 0.01), anchorX);
        return;
      }
      if (event.shiftKey && dx === 0) { dx = dy; dy = 0; }
      panBy(dx, dy);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel, { passive: false });
  }, [panBy, requestZoom]);

  // Focus restoration after keyboard row navigation.
  useEffect(() => {
    const key = pendingFocusRef.current;
    if (!key || !plotRef.current) return;
    pendingFocusRef.current = null;
    const target = plotRef.current.querySelector('[data-event-key="' + key + '"]') as HTMLElement | null;
    if (target && document.activeElement !== target) target.focus({ preventScroll: true });
  }, [committed, focusedKey]);

  // ---- keyboard and pointer paths -----------------------------------------
  const zoomFromKeyboard = (factor: number) => {
    const size = plotSizeRef.current;
    if (size.plotWidth <= 0 || !authRef.current.granted) return;
    const rows = committedRef.current.rows;
    const key = focusedKeyRef.current;
    let anchorX = size.plotWidth / 2;
    if (key) {
      for (const row of rows) {
        const event = row.events.find((item: any) => item.key === key);
        if (event) {
          const current = transformRef.current;
          const startPixel = (event.startDay + 0.5 - current.originDay) * current.pxPerDay - current.scrollX;
          anchorX = clamp(startPixel, 0, size.plotWidth);
          break;
        }
      }
    }
    requestZoom(factor, anchorX);
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!committedRef.current.authorized) return;
    const key = event.key;
    const currentKey = focusedKeyRef.current;
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault();
      const rows = committedRef.current.rows;
      if (!rows.length) return;
      let index = -1;
      if (currentKey) index = rows.findIndex((row: any) => row.events.some((item: any) => item.key === currentKey));
      const size = plotSizeRef.current;
      if (index < 0) index = clamp(Math.floor((transformRef.current.scrollY + size.bodyHeight / 2) / LAB.rowHeight), 0, rows.length - 1);
      const targetIndex = clamp(index + (key === 'ArrowDown' ? 1 : -1), 0, rows.length - 1);
      let nextTransform = transformRef.current;
      const targetTop = targetIndex * LAB.rowHeight;
      if (targetTop < nextTransform.scrollY) nextTransform = { ...nextTransform, scrollY: targetTop };
      else if (targetTop + LAB.rowHeight > nextTransform.scrollY + size.bodyHeight) nextTransform = { ...nextTransform, scrollY: targetTop + LAB.rowHeight - size.bodyHeight };
      nextTransform = { ...nextTransform, scrollY: clamp(nextTransform.scrollY, 0, maxScrollY(rows.length, size.bodyHeight)) };
      if (nextTransform.scrollY !== transformRef.current.scrollY) {
        transformRef.current = nextTransform;
        applyTransformImmediate(nextTransform);
      }
      const targetRow = rows[targetIndex];
      const laidOut = selectRowEvents(targetRow, nextTransform, size.plotWidth, fault);
      const inViewport = laidOut.filter((item: LaidOutEvent) => item.right > 0 && item.left < size.plotWidth);
      const previousSlug = currentKey ? currentKey.split('/')[1] : '';
      const chosen = inViewport.find((item: LaidOutEvent) => item.event.slug === previousSlug)
        || inViewport[0] || laidOut[0] || { event: targetRow.events[0] };
      pendingFocusRef.current = chosen.event.key;
      focusedKeyRef.current = chosen.event.key;
      setFocusedKey(chosen.event.key);
      return;
    }
    if (key === '+' || key === '=') { event.preventDefault(); zoomFromKeyboard(Math.exp(0.35)); return; }
    if (key === '-' || key === '_') { event.preventDefault(); zoomFromKeyboard(Math.exp(-0.35)); return; }
    if (key === 'PageDown') { event.preventDefault(); panBy(0, plotSizeRef.current.bodyHeight * 0.8); return; }
    if (key === 'PageUp') { event.preventDefault(); panBy(0, -plotSizeRef.current.bodyHeight * 0.8); return; }
    if (key === 'Home') { event.preventDefault(); panBy(-transformRef.current.scrollX, 0); }
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!committedRef.current.authorized || event.button !== 0) return;
    const target = event.target as Element;
    if (target.closest('[data-event-key]')) return;
    const current = transformRef.current;
    dragRef.current = {
      pointerId: event.pointerId, startX: event.clientX, startY: event.clientY,
      startScrollX: current.scrollX, startScrollY: current.scrollY, pxPerDay: current.pxPerDay
    };
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* not capturable */ }
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const size = plotSizeRef.current;
    const rows = committedRef.current.rows;
    if (!rows.length || size.plotWidth <= 0) return;
    const next: Transform = {
      originDay: transformRef.current.originDay,
      pxPerDay: drag.pxPerDay,
      scrollX: clamp(drag.startScrollX - (event.clientX - drag.startX), 0, maxScrollX(drag.pxPerDay, size.plotWidth)),
      scrollY: clamp(drag.startScrollY - (event.clientY - drag.startY), 0, maxScrollY(rows.length, size.bodyHeight))
    };
    transformRef.current = next;
    applyTransformImmediate(next);
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current && dragRef.current.pointerId === event.pointerId) {
      dragRef.current = null;
      try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* already released */ }
    }
  };

  // ---- windowed render -----------------------------------------------------
  const transform = committed.transform;
  const authorized = committed.authorized;
  const { plotWidth, bodyHeight } = plotSize;
  let rowWindow = { first: 0, last: 0, firstVisible: 0, lastVisibleExclusive: 0 };
  let renderedRows: { row: any; top: number; events: LaidOutEvent[] }[] = [];
  if (authorized && plotWidth > 0 && bodyHeight > 0 && committed.rows.length > 0) {
    rowWindow = computeRowWindow(committed.rows.length, transform.scrollY, bodyHeight);
    const entries = [];
    for (let index = rowWindow.first; index < rowWindow.last; index += 1) {
      const row = committed.rows[index];
      entries.push({
        row,
        top: index * LAB.rowHeight - transform.scrollY,
        events: selectRowEvents(row, transform, plotWidth, fault)
      });
    }
    renderedRows = entries;
  }
  const ticks = authorized ? visibleTicks(transform, plotWidth) : [];
  const labelEvery = transform.pxPerDay >= 8 ? 1 : transform.pxPerDay >= 3 ? 7 : 14;

  return (
    <section className="lab-session" data-testid="lab-session" aria-label="Render Lab 合成时间轴实验">
      <div className="lab-toolbar" role="toolbar" aria-label="实验控制">
        <button type="button" data-testid="revoke" onClick={() => { revoke(); }} disabled={!authorized}>撤权</button>
        <button type="button" data-testid="grant" onClick={() => { grant(); }} disabled={authorized}>恢复授权</button>
        <button type="button" data-testid="reschedule-wave-defer" onClick={() => { publishReschedule('wave-defer'); }} disabled={!authorized}>发布改期 A</button>
        <button type="button" data-testid="reschedule-move-anchor-wave" onClick={() => { publishReschedule('move-anchor-wave'); }} disabled={!authorized}>发布改期 B</button>
        <span className="lab-hint">Ctrl+滚轮/触控板捏合缩放 · 滚轮/Shift+滚轮平移 · 空白处拖拽 · 键盘 ↑↓ +/− PgUp/PgDn Home</span>
      </div>
      <div className="lab-status" data-testid="status" role="status" aria-live="polite">{statusMessage}</div>
      <div className="lab-frame" data-motion={reducedMotion ? 'reduced' : 'full'}>
        <div className="rail" aria-label="需求行索引">
          <div className="rail-header" style={{ height: LAB.headerHeight }}>需求行（{committed.rows.length}）</div>
          <div className="rail-body" data-testid="rail" style={{ height: bodyHeight > 0 ? bodyHeight : 606 }}>
            {renderedRows.map(({ row, top }) => (
              <div
                key={row.rowId}
                className="rail-row"
                data-rail-row={row.rowId}
                role="listitem"
                aria-label={row.title + '，第 ' + (row.index + 1) + ' 行'}
                style={{ position: 'absolute', left: 0, top, height: LAB.rowHeight, width: '100%' }}
              >
                <span className="rail-index">{row.index + 1}</span>
                <span className="rail-title">{row.title}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="plot-column">
          <div className="ruler" data-testid="ruler" aria-hidden="true" style={{ height: LAB.headerHeight }}>
            {ticks.map((tick) => (
              <div key={tick.day} className="tick" data-tick-day={tick.day} style={{ position: 'absolute', left: tick.x, top: 0, width: 1, height: LAB.headerHeight }}>
                {tick.day % labelEvery === 0 ? <span className="tick-label">{dateLabel(tick.day)}</span> : null}
              </div>
            ))}
          </div>
          <div
            className="plot"
            data-testid="plot"
            ref={plotRef}
            role="region"
            aria-label={authorized ? '窗口化时间轴绘图区，' + committed.rows.length + ' 行合成视图' : '时间轴绘图区已撤权，无内容'}
            onKeyDown={handleKeyDown}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          >
            {renderedRows.map(({ row, top, events }) => (
              <div
                key={row.rowId}
                className="render-row"
                data-render-row={row.rowId}
                data-row-index={row.index}
                style={{ position: 'absolute', left: 0, top, width: plotWidth, height: LAB.rowHeight }}
              >
                {events.map(({ event, left, width, topInRow, height }) => {
                  const endLabel = event.endDay === undefined || event.endDay === null ? '' : ' 至 ' + dateLabel(event.endDay);
                  const isArrived = arrivedKeys.has(event.key);
                  return (
                    <button
                      type="button"
                      key={event.key}
                      className={'event event-' + event.kind + (event.importance === 'high' ? ' event-important' : '') + (isArrived ? ' event-arrival' : '')}
                      data-event-key={event.key}
                      data-row-id={row.rowId}
                      data-slug={event.slug}
                      data-kind={event.kind}
                      data-track={event.track}
                      data-depth={event.depth}
                      data-start-day={event.startDay}
                      data-end-day={event.endDay === undefined || event.endDay === null ? '' : event.endDay}
                      aria-label={event.label + '，' + dateLabel(event.startDay) + endLabel}
                      title={event.label + '（' + dateLabel(event.startDay) + endLabel + '）'}
                      tabIndex={focusedKey === event.key ? 0 : -1}
                      onFocus={() => { if (focusedKeyRef.current !== event.key) setFocusKey(event.key); }}
                      onClick={() => { if (focusedKeyRef.current !== event.key) setFocusKey(event.key); }}
                      style={{ position: 'absolute', left, top: topInRow, width, height }}
                    >
                      <span className="event-label">{event.label}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
