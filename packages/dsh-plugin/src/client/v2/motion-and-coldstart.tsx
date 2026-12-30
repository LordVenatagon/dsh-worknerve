import React, { useEffect, useRef, useState } from 'react';
import type { ProjectedEntity } from '@worknerve/contracts/kernel';
import { MS_PER_DAY, type TimelineCamera } from './timeline-engine.ts';
import { formatStatusLabel } from './primitives.tsx';

/**
 * Layer 4 Track B: Apple-Grade Physical Camera Motion + Role-Neutral Cold-Start Discovery Card.
 * Zero 0ms hard cuts, zero drag/wheel lag, 100% `prefers-reduced-motion` compliant.
 */

export type ColdStartDiscoveredTool = Readonly<{ tool: 'git' | 'gh' | 'glab'; available: boolean; authenticated: boolean; label: string }>;
export type ColdStartDiscoveryView = Readonly<{
  ok?: boolean; status?: 'scanning' | 'ready'; scannedAtMs?: number;
  calendarReady?: boolean; calendarDayCount?: number;
  workspaceDirs?: readonly string[];
  discoveredRepos?: readonly Readonly<{ repoName: string; branch: string; remoteHost?: string }>[];
  discoveredConfigFiles?: readonly string[]; discoveredIcsFiles?: readonly string[];
  signedInTools?: readonly ColdStartDiscoveredTool[];
  connectedPlatformCount?: number; hasTeamConfig?: boolean; entityCount?: number;
}>;
export type ColdStartConnectPrefill = Readonly<{
  platform?: 'portal' | 'gitlab' | 'github' | 'jenkins' | 'ical';
  url?: string;
  gitopsKind?: 'git' | 'http-json' | 'local-file' | 'deploy-token';
  gitopsUrl?: string;
}>;
export type CameraTargetPatch = Partial<Pick<TimelineCamera, 'centerDateMs' | 'pxPerDay' | 'scrollY'>>;
export type CameraSetter = (updater: (prev: TimelineCamera) => TimelineCamera, commitReact?: boolean) => void;
export type CameraAnimator = Readonly<{
  glideTo: (getCurrent: () => TimelineCamera, applyCamera: CameraSetter, target: CameraTargetPatch, durationMs?: number) => void;
  flick: (getCurrent: () => TimelineCamera, applyCamera: CameraSetter, vxPxPerMs: number, vyPxPerMs: number, clampScrollY: (rawY: number) => number) => void;
  cancel: () => void;
}>;

export function prefersReducedMotion(win?: Window | null): boolean {
  const target = win ?? (typeof window !== 'undefined' ? window : null);
  try { return Boolean(target?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches); }
  catch { return false; }
}

export function createCameraAnimator(getWindow?: () => Window | null): CameraAnimator {
  let rafId: number | null = null;
  const resolveWin = (): Window | null => getWindow?.() ?? (typeof window !== 'undefined' ? window : null);
  const nowMs = (): number => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());
  const cancel = (): void => {
    if (rafId === null) return;
    const win = resolveWin();
    (win?.cancelAnimationFrame?.bind(win) ?? (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : null))?.(rafId);
    rafId = null;
  };
  const schedule = (cb: FrameRequestCallback): void => {
    const win = resolveWin();
    const req = win?.requestAnimationFrame?.bind(win) ?? (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
    rafId = req ? req(cb) : null;
  };

  const glideTo: CameraAnimator['glideTo'] = (getCurrent, applyCamera, target, durationMs = 260) => {
    cancel();
    const start = getCurrent();
    const hasCenter = target.centerDateMs !== undefined && Number.isFinite(target.centerDateMs);
    const hasPx = target.pxPerDay !== undefined && Number.isFinite(target.pxPerDay) && target.pxPerDay > 0;
    const hasScroll = target.scrollY !== undefined && Number.isFinite(target.scrollY);
    if (!hasCenter && !hasPx && !hasScroll) return;
    const toCenter = hasCenter ? target.centerDateMs! : start.centerDateMs;
    const toPx = hasPx ? target.pxPerDay! : start.pxPerDay;
    const toScroll = hasScroll ? target.scrollY! : start.scrollY;
    const scrollMoves = hasScroll && Math.abs(toScroll - start.scrollY) >= 0.5;
    if (Math.abs(toCenter - start.centerDateMs) < 1 && Math.abs(toPx - start.pxPerDay) < 0.01 && !scrollMoves) return;

    const win = resolveWin();
    const hasRaf = typeof (win?.requestAnimationFrame ?? (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : undefined)) === 'function';
    if (durationMs <= 0 || prefersReducedMotion(win) || !hasRaf) {
      applyCamera((prev) => ({
        ...prev, ...(hasCenter ? { centerDateMs: toCenter } : {}), ...(hasPx ? { pxPerDay: toPx } : {}), ...(hasScroll ? { scrollY: toScroll } : {})
      }), true);
      return;
    }
    const t0 = nowMs(), useLogZoom = hasPx && start.pxPerDay > 0 && toPx > 0, ratio = useLogZoom ? toPx / start.pxPerDay : 1;
    const step = () => {
      const t = Math.min(1, Math.max(0, (nowMs() - t0) / durationMs)), eased = 1 - Math.pow(1 - t, 3), done = t >= 1;
      applyCamera((prev) => ({
        ...prev,
        ...(hasCenter ? { centerDateMs: start.centerDateMs + (toCenter - start.centerDateMs) * eased } : {}),
        ...(hasPx ? { pxPerDay: useLogZoom ? start.pxPerDay * Math.pow(ratio, eased) : start.pxPerDay + (toPx - start.pxPerDay) * eased } : {}),
        ...(hasScroll ? { scrollY: start.scrollY + (toScroll - start.scrollY) * eased } : {})
      }), done || scrollMoves);
      if (!done) schedule(step); else rafId = null;
    };
    schedule(step);
  };

  const flick: CameraAnimator['flick'] = (getCurrent, applyCamera, vxInit, vyInit, clampScrollY) => {
    cancel();
    const win = resolveWin();
    const hasRaf = typeof (win?.requestAnimationFrame ?? (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : undefined)) === 'function';
    const speed = Math.hypot(vxInit, vyInit);
    if (prefersReducedMotion(win) || !hasRaf || !Number.isFinite(speed) || speed < 0.04) return;
    const cap = speed > 3.2 ? 3.2 / speed : 1;
    let vx = vxInit * cap, vy = vyInit * cap, prevT = nowMs();
    const step = () => {
      const now = nowMs(), dt = Math.min(34, Math.max(4, now - prevT));
      prevT = now;
      const cur = getCurrent(), dx = vx * dt, dy = vy * dt;
      const nextScrollY = clampScrollY(cur.scrollY - dy), scrollChanged = Math.abs(nextScrollY - cur.scrollY) >= 0.01;
      if (!scrollChanged && Math.abs(dy) > 0.2) vy = 0;
      const decay = Math.pow(0.90, dt / 16);
      vx *= decay; vy *= decay;
      const done = Math.hypot(vx, vy) < 0.04;
      applyCamera((prev) => ({ ...prev, centerDateMs: prev.centerDateMs - (dx / Math.max(0.5, prev.pxPerDay)) * MS_PER_DAY, scrollY: clampScrollY(prev.scrollY - dy) }), done || scrollChanged);
      if (!done) schedule(step); else rafId = null;
    };
    schedule(step);
  };

  return Object.freeze({ glideTo, flick, cancel });
}

export type ColdStartDiscoveryCardProps = Readonly<{
  discovery?: ColdStartDiscoveryView | null; rescanning?: boolean; calendarDayCount?: number;
  topOffset: number; bottomSafePadding: number;
  onConnectPlatform: (prefill?: ColdStartConnectPrefill) => void;
  onImportConfig: (prefill?: ColdStartConnectPrefill) => void;
  onRescan?: () => void;
}>;

const primaryBtn: React.CSSProperties = {
  height: 30, padding: '0 13px', borderRadius: 8, border: 'none', fontSize: 12, fontWeight: 600,
  cursor: 'pointer', whiteSpace: 'nowrap', background: 'var(--wn-accent-active, #0b7a6b)', color: 'var(--wn-accent-on, #ffffff)'
};
const secondaryBtn: React.CSSProperties = {
  height: 30, padding: '0 12px', borderRadius: 8, fontSize: 12, fontWeight: 500, cursor: 'pointer', whiteSpace: 'nowrap',
  border: '1px solid var(--wn-border-strong, #dde4ec)', background: 'var(--wn-bg-page, #ffffff)', color: 'var(--wn-text-body, #334155)'
};
const inlineLinkBtn: React.CSSProperties = {
  border: 'none', background: 'transparent', padding: '0 4px', fontSize: 11.5, fontWeight: 600,
  color: 'var(--wn-accent, #0b7a6b)', cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0
};
const checkRow: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, lineHeight: 1.45, color: 'var(--wn-text-body, #334155)' };
const markStyle = (ok: boolean): React.CSSProperties => ({ color: ok ? 'var(--wn-accent, #0b7a6b)' : 'var(--wn-text-muted, #94a3b8)', fontWeight: 700, width: 12, textAlign: 'center', flexShrink: 0 });

export function ColdStartDiscoveryCard({
  discovery, rescanning = false, calendarDayCount, topOffset, bottomSafePadding, onConnectPlatform, onImportConfig, onRescan
}: ColdStartDiscoveryCardProps): React.JSX.Element {
  const isScanning = Boolean(rescanning || discovery?.status === 'scanning');
  const calDays = discovery?.calendarDayCount ?? calendarDayCount ?? 0;
  const repos = discovery?.discoveredRepos ?? [], workspaceDirs = discovery?.workspaceDirs ?? [];
  const authTools = (discovery?.signedInTools ?? []).filter((t) => t.authenticated && t.tool !== 'git');
  const configFiles = discovery?.discoveredConfigFiles ?? [], icsFiles = discovery?.discoveredIcsFiles ?? [];
  const repoPreview = repos.slice(0, 3).map((r) => r.repoName).join('、') + (repos.length > 3 ? ' 等' : '');
  const workspaceDesc = repos.length > 0 ? `发现 ${repos.length} 个工作目录（${repoPreview}）`
    : workspaceDirs.length > 0 ? `已扫描 ${workspaceDirs.length} 个目录，暂未发现活跃事项` : '未挂载本地工作区';
  const primaryToolPrefill: ColdStartConnectPrefill | undefined = authTools[0]?.tool === 'gh'
    ? { platform: 'github', url: 'https://github.com' }
    : authTools[0]?.tool === 'glab' ? { platform: 'gitlab', url: 'https://gitlab.com' } : undefined;

  return (
    <div data-testid="wn-empty-state-cta" style={{ position: 'absolute', inset: `${topOffset}px 16px ${bottomSafePadding}px`, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none', zIndex: 10 }}>
      <div className="wn-pop-in" style={{ pointerEvents: 'auto', width: '100%', maxWidth: 496, boxSizing: 'border-box', padding: '20px 22px', borderRadius: 16, background: 'var(--wn-bg-page, #ffffff)', border: '1px solid var(--wn-border-strong, #dde4ec)', boxShadow: 'var(--wn-shadow-float, 0 12px 32px rgba(15,23,42,0.10))', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 15, fontWeight: 660, color: 'var(--wn-text-primary, #111827)' }}>
            {isScanning ? <span className="wn-scan-dot" aria-hidden="true" /> : null}
            <span>{isScanning ? '正在自动扫描当前工作环境…' : '已完成初始环境扫描'}</span>
          </div>
          <div style={{ fontSize: 12, lineHeight: 1.5, color: 'var(--wn-text-secondary, #526072)', textWrap: 'balance' }}>
            已自动检查本机工作区、已登录工具与工作日历；可按需补充业务平台或导入团队配置
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 7, padding: '10px 12px', borderRadius: 10, background: 'var(--wn-bg-rail, #f4f6f9)', border: '1px solid var(--wn-border-hairline, #eaf0f5)' }}>
          <div style={checkRow}>
            <span aria-hidden="true" style={markStyle(true)}>✓</span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <strong style={{ fontWeight: 600, color: 'var(--wn-text-primary, #111827)' }}>工作日历</strong> — {calDays > 0 ? `已就绪（含 ${calDays} 天法定节假日与调休）` : '已就绪'}
            </span>
          </div>
          <div style={checkRow}>
            <span aria-hidden="true" style={markStyle(repos.length > 0)}>{repos.length > 0 ? '✓' : '○'}</span>
            <span style={{ flex: 1, minWidth: 0 }}><strong style={{ fontWeight: 600, color: 'var(--wn-text-primary, #111827)' }}>本地工作区</strong> — {workspaceDesc}</span>
          </div>
          {authTools.length > 0 ? (
            <div style={checkRow}>
              <span aria-hidden="true" style={markStyle(true)}>✓</span>
              <span style={{ flex: 1, minWidth: 0 }}>检测到已登录工具：{authTools.map((t) => t.label).join('、')}</span>
              <button type="button" style={inlineLinkBtn} onClick={() => onConnectPlatform(primaryToolPrefill)}>补充接入 →</button>
            </div>
          ) : null}
          {configFiles.length > 0 ? (
            <div style={checkRow}>
              <span aria-hidden="true" style={markStyle(true)}>✓</span>
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>发现团队配置文件：{configFiles[0]}{configFiles.length > 1 ? ` 等 ${configFiles.length} 个` : ''}</span>
              <button type="button" style={inlineLinkBtn} onClick={() => onImportConfig({ gitopsKind: 'local-file', gitopsUrl: configFiles[0] })}>导入配置 →</button>
            </div>
          ) : null}
          {icsFiles.length > 0 ? (
            <div style={checkRow}>
              <span aria-hidden="true" style={markStyle(true)}>✓</span>
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>发现本地日程文件：{icsFiles[0]}{icsFiles.length > 1 ? ` 等 ${icsFiles.length} 个` : ''}</span>
              <button type="button" style={inlineLinkBtn} onClick={() => onConnectPlatform({ platform: 'ical', url: '' })}>订阅日历 →</button>
            </div>
          ) : null}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 2 }}>
          <button type="button" data-testid="wn-empty-connect-platform" style={primaryBtn} onClick={() => onConnectPlatform()}>补充连接工作平台</button>
          <button type="button" data-testid="wn-empty-import-config" style={secondaryBtn} onClick={() => onImportConfig()}>导入团队配置</button>
          <div style={{ flex: 1 }} />
          <button type="button" data-testid="wn-empty-rescan" disabled={rescanning || !onRescan} onClick={onRescan} style={{ border: 'none', background: 'transparent', padding: '4px 6px', borderRadius: 6, fontSize: 12, fontWeight: 500, color: rescanning ? 'var(--wn-text-muted, #94a3b8)' : 'var(--wn-text-secondary, #526072)', cursor: rescanning || !onRescan ? 'default' : 'pointer', whiteSpace: 'nowrap' }}>
            {rescanning ? '扫描中…' : '重新扫描'}
          </button>
        </div>
      </div>
    </div>
  );
}

export type MapWayfindingBarProps = Readonly<{
  pxPerDay: number;
  unscheduledEntities: readonly ProjectedEntity[];
  activePainCountByEntity?: Readonly<Record<string, number>>;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onJumpToday: () => void;
  onFitAll: () => void;
  onOpenEntity: (entityId: string) => void;
}>;

const idChipStyle: React.CSSProperties = {
  padding: '1px 5px', borderRadius: 5, fontSize: 10.5, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  background: 'var(--wn-bg-subtle, #edf1f5)', color: 'var(--wn-text-secondary, #526072)', flexShrink: 0
};
const painChipStyle: React.CSSProperties = {
  padding: '1px 5px', borderRadius: 999, fontSize: 10.5, fontWeight: 600, flexShrink: 0,
  background: 'var(--wn-pain-warning-bg, #fef3e2)', color: 'var(--wn-pain-warning, #a14807)'
};

export const STAGE_LEGEND_ITEMS = Object.freeze([
  { label: '已完成', bg: 'var(--wn-bar-past-bg, #e3e9ef)', border: 'var(--wn-bar-past-border, #cfd8e3)' },
  { label: '当前阶段', bg: 'var(--wn-bar-active-bg, #0c7a6b)', border: 'var(--wn-bar-active-bg, #0c7a6b)' },
  { label: '事实推进', bg: 'var(--wn-bar-next-bg, #e7f5f2)', border: 'var(--wn-bar-next-border, #a7d9cf)' },
  { label: '后续', bg: 'var(--wn-bar-future-bg, #ffffff)', border: 'var(--wn-bar-future-border, #cbd5e1)' }
]);

export function MapWayfindingBar({
  pxPerDay, unscheduledEntities, activePainCountByEntity, onZoomIn, onZoomOut, onJumpToday, onFitAll, onOpenEntity
}: MapWayfindingBarProps): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const count = unscheduledEntities.length;
  const zoomLabel = `${(pxPerDay / 64).toFixed(2).replace(/\.00$/, '.0')}×`;

  useEffect(() => { if (count === 0 && open) setOpen(false); }, [count, open]);
  useEffect(() => {
    if (!open) return;
    const doc = wrapRef.current?.ownerDocument ?? document;
    const onDown = (e: MouseEvent) => { if (!wrapRef.current?.contains(e.target as Node | null)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); setOpen(false); triggerRef.current?.focus(); } };
    doc.addEventListener('mousedown', onDown, true); doc.addEventListener('keydown', onKey);
    return () => { doc.removeEventListener('mousedown', onDown, true); doc.removeEventListener('keydown', onKey); };
  }, [open]);

  return (
    <>
      <div ref={wrapRef} className="wn-map-dock-wrap" data-testid="wn-map-dock-wrap">
        <div className="wn-map-dock" role="toolbar" aria-label="地图导航控制" data-testid="wn-map-wayfinding">
          <button type="button" aria-label="缩小时间尺度" title="缩小时间尺度" data-testid="wn-map-zoom-out" onClick={onZoomOut}>−</button>
          <span className="wn-map-zoom-val" data-testid="wn-map-zoom-readout">{zoomLabel}</span>
          <button type="button" aria-label="放大时间尺度" title="放大时间尺度" data-testid="wn-map-zoom-in" onClick={onZoomIn}>+</button>
          <span className="wn-map-dock-sep" aria-hidden="true" />
          <button type="button" data-testid="wn-map-today" onClick={onJumpToday}>今天</button>
          <button type="button" data-testid="wn-map-fit-all" onClick={onFitAll}>全景</button>
          {count > 0 && (
            <>
              <span className="wn-map-dock-sep" aria-hidden="true" />
              <button ref={triggerRef} type="button" data-testid="wn-unscheduled-dock" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(v => !v)}>
                <span>未排期 · {count} {open ? '▴' : '▾'}</span>
              </button>
            </>
          )}
        </div>
        {open && count > 0 && (
          <div className="wn-unsched-popover wn-pop-in" role="dialog" aria-label="未排期事项" data-testid="wn-unscheduled-popover">
            <div style={{ padding: '4px 9px 5px', fontSize: 11, fontWeight: 600, color: 'var(--wn-text-muted, #94a3b8)', borderBottom: '1px solid var(--wn-border-hairline, #eaf0f5)' }}>
              未排期事项 · {count} 项
            </div>
            {unscheduledEntities.map((entity) => {
              const pains = activePainCountByEntity?.[entity.id] ?? 0;
              const showPain = pains > 0 || entity.epistemicState === 'drifted';
              return (
                <button key={entity.id} type="button" className="wn-unsched-row" data-testid={`wn-unsched-item-${entity.id}`} onClick={() => { setOpen(false); onOpenEntity(entity.id); }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%', minWidth: 0 }}>
                    <span style={{ flex: 1, minWidth: 0, fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{entity.title}</span>
                    {showPain && <span style={painChipStyle}>⚠ {pains > 0 ? pains : '异常'}</span>}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--wn-text-secondary, #526072)' }}>
                    <span style={idChipStyle}>{entity.id}</span>
                    <span>{formatStatusLabel(entity.displayStatus || entity.portalStatus)}</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
      <div className="wn-map-legend-dock" role="note" aria-label="阶段图例" data-testid="wn-map-legend-dock">
        {STAGE_LEGEND_ITEMS.map((item) => (
          <span key={item.label} className="wn-map-legend-item">
            <span className="wn-map-legend-swatch" aria-hidden="true" style={{ background: item.bg, border: `1px solid ${item.border}` }} />
            <span>{item.label}</span>
          </span>
        ))}
      </div>
    </>
  );
}
