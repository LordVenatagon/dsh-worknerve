// Pure render builders for the workspace chrome: header, map tools, minimap
// and legend. No React hooks live here. The surface owns every piece of state
// and hands in plain values plus callbacks, so these builders can be reused
// (and unit tested) with any `h` implementation.
import { msg, tr } from '../i18n/locale.ts';
import type { EpistemicState } from '@worknerve/contracts/nextgen';
import { control, icon, type UI } from './ui.ts';
import { deriveEpistemicAssessment, formatEpistemicTime, renderEpistemicBadge } from './epistemicBadge.ts';
import { keyOf, type Filter, type View, type Target } from '../domain/data.ts';
import type { Node as Landmark, projection } from '../domain/geometry.ts';
import { colors } from '../map/network.ts';
import { traceInfo } from '../domain/connections.ts';
import type { CameraDriver } from '../camera/camera.ts';
import type { createObservation } from '../session/observation.ts';
import type { createLanguagePicker } from './languagePicker.ts';
import type { AtlasH } from '../../atlas/icons.ts';
import type { LanguageChoice } from '../i18n/locale.ts';
import type { ZoomAxis } from '../camera/viewport.ts';
import type { Summary } from '../domain/signals.ts';
import type { PersonalWork } from '../domain/personal.ts';
import type { NativeUI } from '../session/native.ts';
import type { Menu, SourceStatus } from './sourceStatus.ts';
import type { ScheduleHealth } from '../session/viewClient.ts';
import { renderNewSceneButton, renderSceneBar, type SceneTabItem } from './sceneSwitcher.ts';

type Session = ReturnType<typeof createObservation>;
// The only session commands the chrome may issue.
export type ChromeSession = Pick<Session, 'back' | 'reset' | 'returnToMap' | 'trace' | 'fit' | 'now' | 'zoomStep'>;
export type ActiveFilter = [Filter, string, string] | undefined;
type Local = CameraDriver['local'];
type Whole = CameraDriver['whole'];

export interface ZoomState {
  scoped: boolean;
  activeAxis: ZoomAxis;
  atFrame: boolean;
  zoomOut: string;
}

// Zoom wording and axis depend on whether the camera is inside a phase.
export function deriveZoomState(nav: CameraDriver, zoomAxis: ZoomAxis): ZoomState {
  const local = nav.local;
  const whole = nav.whole;
  const scoped = !!local || !!whole;
  const activeAxis = scoped ? 'time' : zoomAxis;
  const atFrame = scoped && nav.atFrame;
  const zoomOut = atFrame ? msg('返回上一级') : msg('拉远');
  return { scoped, activeAxis, atFrame, zoomOut };
}

export function renderPlayButton(p: {
  h: AtlasH; v: View; status: SourceStatus; schedule?: ScheduleHealth;
  playing: boolean; simulate: () => void;
}) {
  const { h, v, status, schedule, playing, simulate } = p;
  const { tasks, tests, waiting } = status;
  return !schedule && !tasks && h('button', { type: 'button', className: 'wn-play', 'data-playing': playing,
    'aria-label': playing ? msg('暂停演示变化') : msg('播放演示变化'), disabled: !playing && (waiting || v.snapshot.sourceRevision >= 4),
    onClick: simulate, 'data-tip': tests ? msg('逐次查看独立验证、来源断连和同目标复测') : msg('仅推进合成来源，逐次显示改期、设计修订、修复和复测') },
    icon(h, playing ? 'pause' : 'play', 14), playing ? msg('暂停') : msg('演示变化'));
}

export function renderConnectionButton(p: {
  h: AtlasH; phone: boolean; menu: Menu; toggle: (name: Menu) => void; status: SourceStatus;
  schedule?: ScheduleHealth; playing: boolean; enterprise?: boolean;
}) {
  const { h, phone, menu, toggle, status, schedule, playing, enterprise } = p;
  const { syncing, updating, blocked, taskWarning, syncNote, sourceNote, reviewLabel } = status;
  const label = enterprise ? msg('企业数据与连接') : msg('合成数据与连接');
  return h('button', { type: 'button', className: 'wn-sync', onClick: () => toggle('data'),
    'aria-label': label, 'aria-expanded': menu === 'data', 'aria-busy': syncing, 'data-delayed': updating || blocked || !!taskWarning,
    'data-tip': updating ? syncNote : sourceNote || label },
    phone ? h('span', null, taskWarning ?? reviewLabel ?? (updating ? msg('更新中') : blocked ? msg('重试中') : enterprise ? msg('企业数据') : schedule ? (schedule === 'connecting' ? msg('核对中') : msg('合成源')) : playing ? msg('演示中') : msg('演示'))) : h('i', null),
    !phone && (taskWarning ?? reviewLabel ?? (updating ? msg('正在更新') : blocked ? msg('来源重试中') : enterprise ? msg('企业数据') : schedule ? msg('独立合成源') : msg('合成数据'))), !phone && icon(h, 'chevron-down', 14));
}

// Same-viewer working scenes. Absent in a public replay.
export interface SceneChrome {
  items: readonly SceneTabItem[];
  canCreate: boolean;
  onSwitch: (id: string) => void;
  onCreate: () => void;
  onClose: (id: string) => void;
}

// The tab strip exists only once a second scene is open, so a default
// single-scene load adds no vertical chrome.
export function renderSceneStrip(h: AtlasH, scenes?: SceneChrome) {
  return scenes ? renderSceneBar(h, scenes.items, scenes.canCreate, scenes.onSwitch, scenes.onCreate, scenes.onClose) : null;
}

export interface AdapterTriggerBadge {
  tone: 'quiet' | 'warn' | 'err';
  pendingLoginCount?: number;
  unreachableCount?: number;
  staleCount?: number;
  quarantinedCount?: number;
  epistemicState?: EpistemicState;
  offlineCached?: boolean;
  watermarkMs?: number | null;
  ttlMs?: number;
}

export interface HeaderProps {
  scenes?: SceneChrome;
  h: AtlasH;
  v: View;
  nav: CameraDriver;
  session: ChromeSession;
  language: string;
  phone: boolean;
  menu: Menu;
  toggle: (name: Menu) => void;
  local: Local;
  whole: Whole;
  scoped: boolean;
  scopeName?: string;
  setWorkScope: (scope?: undefined) => void;
  activeFilter: ActiveFilter;
  mine?: PersonalWork;
  unread: ReadonlySet<string>;
  changes: ReadonlySet<string>;
  showSummary: (selection: Summary) => void;
  native?: NativeUI;
  flush: () => void;
  LanguagePicker: ReturnType<typeof createLanguagePicker>;
  choice: LanguageChoice;
  dark: boolean;
  switchTheme: () => void;
  indexOpen: boolean;
  setIndex: (open: boolean) => void;
  rootWidth: () => number;
  connection: unknown;
  playButton: () => unknown;
  onOpenWorkshop?: () => void;
  adapterBadge?: AdapterTriggerBadge;
  onFocusOmni?: () => void;
  omniCapsule?: unknown;
  hideSearch?: boolean;
}

export function renderPrimaryHeader(p: HeaderProps) {
  const { h, v, nav, session, language, phone, menu, toggle, local, whole, scoped, scopeName, setWorkScope,
    activeFilter, mine, unread, changes, showSummary, native, flush, LanguagePicker, choice, dark, switchTheme,
    indexOpen, setIndex, rootWidth, connection, playButton, scenes, onOpenWorkshop, adapterBadge, onFocusOmni,
    omniCapsule, hideSearch } = p;
  const c = nav.c;
  const hasBack = !!(nav.stack.length || c.key) && !local && !whole;
  const standaloneCount = v.snapshot.standaloneTasks?.length ?? 0;
  const staleCount = v.snapshot.dataQuality?.staleSources?.length ?? 0;
  const quarantinedCount = v.snapshot.dataQuality?.quarantinedGroups?.length ?? 0;
  const candidateRelCount = v.snapshot.candidateRelations?.length ?? 0;
  const offlineCached = Boolean(adapterBadge?.offlineCached);
  const epistemic = deriveEpistemicAssessment(v.snapshot.dataQuality, {
    offlineCached,
    overrideState: v.snapshot.dataQuality?.epistemicState ? undefined : adapterBadge?.epistemicState
  });
  const unknownExtra = staleCount === 0 && epistemic.state === 'unknown' ? 1 : 0;
  const driftedExtra = quarantinedCount === 0 && epistemic.state === 'drifted' ? 1 : 0;
  const actionableQualityCount = quarantinedCount + driftedExtra + staleCount + unknownExtra + candidateRelCount;
  const qualityTone = (quarantinedCount > 0 || epistemic.state === 'drifted')
    ? 'err'
    : (staleCount > 0 || epistemic.state === 'unknown')
      ? 'warn'
      : 'info';
  const effQuarantined = Math.max(adapterBadge?.quarantinedCount ?? 0, quarantinedCount);
  const effStale = Math.max(adapterBadge?.staleCount ?? 0, staleCount);
  const effPendingLogin = adapterBadge?.pendingLoginCount ?? 0;
  const effUnreachable = adapterBadge?.unreachableCount ?? 0;
  const effectiveAdapterTone: 'quiet' | 'warn' | 'err' =
    effQuarantined > 0 || epistemic.state === 'drifted' || (adapterBadge?.tone === 'err' && effPendingLogin === 0 && effUnreachable === 0 && effStale === 0)
      ? 'err'
      : effPendingLogin > 0 || effUnreachable > 0 || effStale > 0 || epistemic.state === 'unknown' || offlineCached || adapterBadge?.tone === 'warn'
        ? 'warn'
        : 'quiet';
  const hasAdapterException = effectiveAdapterTone !== 'quiet';
  const offlineTime = formatEpistemicTime(adapterBadge?.watermarkMs ?? epistemic.watermarkMs);
  const offlineNoticeText = offlineTime
    ? tr(`连接中断 · 沿用 ${offlineTime} 缓存`, `Offline · using ${offlineTime} cache`)
    : tr('连接中断 · 沿用缓存视图，正在重连…', 'Offline · cached view, reconnecting…');
  const adapterHint = !hasAdapterException
    ? ''
    : effQuarantined > 0 || epistemic.state === 'drifted'
      ? tr('存在偏差', 'Drifted')
      : effPendingLogin > 0
        ? `${effPendingLogin} ${msg('待登录')}`
        : effUnreachable > 0
          ? (effUnreachable === 1 ? msg('不可达') : `${effUnreachable} ${msg('不可达')}`)
          : offlineCached
            ? tr('连接中断 · 重连中', 'Offline · reconnecting')
            : effStale > 0 || epistemic.state === 'unknown'
              ? (effStale > 1 ? `${effStale} ${tr('待刷新核验', 'need refresh')}` : tr('待刷新核验', 'Needs refresh'))
              : '';
  const showHeaderEpistemicBadge = epistemic.state === 'drifted' || epistemic.state === 'unknown';
  const headerEpistemicBadge = showHeaderEpistemicBadge
    ? renderEpistemicBadge(h, epistemic, { surface: 'header', compact: true })
    : null;
  const adapterLabel = hasAdapterException && adapterHint
    ? `${msg('连接')} · ${adapterHint}`
    : msg('连接');
  const adapterTip = hasAdapterException && adapterHint
    ? `${msg('查看平台连接状态、登录与空间管理')}（${adapterHint}）`
    : msg('查看平台连接状态、登录与空间管理');
  const toSession = native && h('button', { type: 'button', 'aria-label': msg('返回会话'),
    'data-exit-workspace': '', onClick: () => { flush(); native.exit(); } }, msg('会话'));
  const phoneHead = phone && h('header', { className: 'wn-head wn-phone-head' },
    toSession,
    !scoped && scopeName && !c.key && !c.trace && nav.stack.length <= 1
      ? h('button', { type: 'button', className: 'wn-phone-title wn-scope-active',
        'data-work-scope-clear': '', 'aria-label': scopeName + ' · ' + msg('返回全图'),
        onClick: () => setWorkScope(undefined) }, h('span', null, scopeName), icon(h, 'close', 13))
      : hasBack ? h('button', { type: 'button', className: 'wn-phone-title', 'aria-label': msg('返回上个位置'),
        onClick: () => session.back() }, icon(h, 'chevron-left', 18), msg('返回'))
      : h('button', { type: 'button', className: 'wn-phone-title', onClick: () => toggle('index'),
        'aria-label': msg('展开需求索引'), 'aria-expanded': menu === 'index' },
        language === 'en' ? 'Map' : c.filter === 'active' ? '业务' : activeFilter?.[1] ?? '业务',
        language !== 'en' && c.filter === 'active' && h('span', null, '地图'), icon(h, 'chevron-down', 15)),
    connection,
    standaloneCount > 0 && h('button', { type: 'button', className: 'wn-mode', 'data-standalone-toggle': '',
      'aria-expanded': menu === 'standalone', 'aria-label': msg('独立待办') + ' ' + standaloneCount,
      onClick: () => toggle('standalone') }, icon(h, 'task', 14), h('b', null, standaloneCount)),
    actionableQualityCount > 0 && h('button', { type: 'button', className: 'wn-mode wn-quality-btn ' + qualityTone,
      'data-quality-toggle': '', 'data-epistemic-trigger': epistemic.state, 'aria-expanded': menu === 'quality',
      'aria-label': msg('数据质量与候选关系'), onClick: () => toggle('quality') },
      headerEpistemicBadge ?? icon(h, 'alert', 14), h('b', null, actionableQualityCount)),
    offlineCached && h('span', { className: 'wn-offline-pill', role: 'status', 'data-offline-cached': 'true' },
      offlineNoticeText),
    onOpenWorkshop && h('button', { type: 'button', className: 'wn-sync wn-adapter-trigger', 'data-open-workshop': '',
      'aria-label': adapterLabel, onClick: onOpenWorkshop },
      hasAdapterException
        ? h('i', { className: 'wn-status-dot ' + effectiveAdapterTone, 'aria-hidden': true })
        : icon(h, 'link', 14),
      h('span', null, msg('连接'))),
    h('span', { className: 'wn-fill' }),
    !hideSearch && control(h, 'search', msg('搜索'), () => toggle('search')),
    mine && h('button', { type: 'button', 'data-mine-toggle': '', 'aria-expanded': menu === 'mine',
      'aria-label': msg('我的工作：') + mine.name + '，' + mine.current.length + msg(' 项现在'),
      onClick: () => toggle('mine') }, icon(h, 'person', 19), !!mine.current.length && h('b', null, mine.current.length)),
    h('button', { type: 'button', className: 'wn-updated', 'data-pending': unread.size > 0,
      'aria-label': msg('业务动态') + (changes.size ? ' · ' + changes.size + msg(' 条需求 · ') + unread.size + msg(' 条未查看') : ''),
      onClick: () => showSummary({ kind: 'activity' }) },
      icon(h, 'activity', 20), !!unread.size && h('b', null, unread.size)),
    control(h, 'options', msg('地图工具'), () => toggle('tools'), { 'aria-expanded': menu === 'tools' }));
  return phoneHead || h('header', { className: 'wn-head' },
    toSession,
    h('button', { type: 'button', className: 'wn-brand', 'aria-label': msg('WorkNerve 返回当前进度'), onClick: () => session.reset() },
      h('span', { className: 'wn-logo' }, icon(h, 'map', 21)), h('b', null, 'WorkNerve')),
    h('span', { className: 'wn-separator' }, '/'),
    control(h, 'expand', msg('展开需求索引'), () => {
      if (rootWidth() < 960) toggle('index');
      else setIndex(true);
    }, { className: 'wn-ctl wn-expand' + (indexOpen ? ' mobile' : '') }),
    h('button', { type: 'button', className: 'wn-breadcrumb',
      onClick: () => scoped ? session.returnToMap() : session.reset() },
      scoped ? msg('返回总览') : msg('业务地图')),
    h('button', { className: 'wn-mode', type: 'button', onClick: () => toggle('layers'), 'aria-expanded': menu === 'layers' },
      icon(h, 'layers'), activeFilter?.[1] ?? msg('全部需求'), h('b', null, nav.visible.length), icon(h, 'chevron-down', 14)),
    c.trace ? h('button', { className: 'wn-mode tracing', type: 'button', onClick: () => session.trace(null) },
      icon(h, c.trace.kind), v.places.get(keyOf(c.trace))?.title, icon(h, 'close'))
      : h('button', { className: 'wn-mode', type: 'button', onClick: () => toggle('traces') }, icon(h, 'branch'), msg('追踪关系')),
    mine && h('button', { type: 'button', className: 'wn-mode wn-mine-open', 'data-mine-toggle': '',
      'aria-expanded': menu === 'mine', 'aria-label': msg('我的工作：') + mine.name + '，' + mine.current.length + msg(' 项现在'),
      'data-tip': msg('查看我的工作并回到我的工作（') + (mine.label ?? msg('查看者身份')) + '：' + mine.name + '）',
      onClick: () => toggle('mine') }, icon(h, 'person'), h('span', { className: 'wn-mine-name' }, mine.name),
      mine.binding === 'synthetic-demo' && h('span', { className: 'wn-mine-demo' }, msg('演示')), h('span', { className: 'wn-mine-word' }, msg('我的工作')),
      h('b', null, mine.current.length)),
    scopeName && h('button', { type: 'button', className: 'wn-mode wn-scope-active', 'data-work-scope-clear': '',
      'aria-label': scopeName + ' · ' + msg('返回全图'), onClick: () => setWorkScope(undefined) },
      icon(h, 'person'), scopeName, icon(h, 'close')),
    standaloneCount > 0 && h('button', { type: 'button', className: 'wn-mode', 'data-standalone-toggle': '',
      'aria-expanded': menu === 'standalone',
      'data-tip': msg('查看不隶属任何需求的独立待办任务'),
      onClick: () => toggle('standalone') },
      icon(h, 'task', 15), msg('独立待办'), h('b', null, standaloneCount)),
    actionableQualityCount > 0 && h('button', { type: 'button', className: 'wn-mode wn-quality-btn ' + qualityTone,
      'data-quality-toggle': '', 'data-epistemic-trigger': epistemic.state, 'aria-expanded': menu === 'quality',
      'data-tip': msg('查看陈旧来源、KnowledgeGuard 局部隔离与待确认候选关系'),
      onClick: () => toggle('quality') },
      headerEpistemicBadge ?? [
        icon(h, 'alert', 15),
        quarantinedCount > 0 ? tr('存在偏差', 'Drifted') : staleCount > 0 ? tr('待刷新核验', 'Needs refresh') : msg('候选关系')
      ],
      h('b', null, actionableQualityCount)),
    offlineCached && h('span', { className: 'wn-offline-pill', role: 'status', 'data-offline-cached': 'true' },
      offlineNoticeText),
    h('span', { className: 'wn-fill' }),
    omniCapsule
      ? omniCapsule
      : !hideSearch && h('button', { className: 'wn-search', type: 'button', onClick: () => onFocusOmni ? onFocusOmni() : toggle('search'), 'aria-label': msg('搜索') },
          icon(h, 'search', 18), h('span', null, msg('搜索需求、任务、人员或证据'))),
    h('button', { type: 'button', className: 'wn-updated', onClick: () => showSummary({ kind: 'activity' }),
      'aria-label': msg('业务动态') + (changes.size ? ' · ' + changes.size + msg(' 条需求 · ') + unread.size + msg(' 条未查看') : ''),
      'data-tip': msg('全部授权范围 · ') + changes.size + msg(' 条需求 · ') + unread.size + msg(' 条未查看'), 'data-pending': changes.size > 0 },
      icon(h, 'activity'), h('span', null, msg('动态')), changes.size > 0 && h('b', null, unread.size,
        h('span', null, msg(' 条未读')))),
    v.snapshot.sourceRevision < 4 && playButton(),
    onOpenWorkshop && h('button', { type: 'button', className: 'wn-sync wn-adapter-trigger', 'data-open-workshop': '',
      'aria-label': adapterLabel, 'data-tip': adapterTip,
      onClick: onOpenWorkshop },
      hasAdapterException
        ? h('i', { className: 'wn-status-dot ' + effectiveAdapterTone, 'aria-hidden': true })
        : icon(h, 'link', 14),
      h('span', null, msg('连接')),
      hasAdapterException && adapterHint && h('span', { className: 'wn-adapter-hint ' + effectiveAdapterTone }, ' · ' + adapterHint)),
    connection,
    scenes && scenes.items.length <= 1 && renderNewSceneButton(h, scenes.canCreate, scenes.onCreate),
    h(LanguagePicker, { choice }),
    control(h, dark ? 'sun' : 'moon', dark ? msg('浅色模式') : msg('深色模式'), switchTheme),
    control(h, 'help', msg('地图操作'), () => toggle('help')));
}

export function renderPathButton(h: AtlasH, v: View, visit: (t: Target) => void, n: Landmark) {
  return h('button', { type: 'button', className: 'wn-crumb', key: n.key,
    'data-tip': v.places.get(keyOf(n))?.title, onClick: () => visit(n) },
    n.kind === 'requirement' ? n.id : n.kind === 'phase' ? v.phases.get(n.id)?.title : n.id);
}

export function renderToolbar(p: {
  h: AtlasH; v: View; nav: CameraDriver; session: ChromeSession; toggle: (name: Menu) => void;
  open: (t: Target) => void; visit: (t: Target) => void;
}) {
  const { h, v, nav, session, toggle, open, visit } = p;
  const c = nav.c;
  const row = nav.row;
  const selected = nav.selected;
  const linkedTo = row && selected && (c.z > 1.03 || c.trace);
  const pathButton = (n: Landmark) => renderPathButton(h, v, visit, n);
  return (nav.stack.length || c.key) ? h('div', { className: 'wn-map-tools', 'data-native': '' },
    (nav.stack.length > 0 || c.key) && control(h, 'undo', msg('返回上个位置'), () => session.back()),
    linkedTo && h('div', { className: 'wn-path' }, pathButton(nav.nodes.get(row.r.id)!),
      c.z > 1.8 && selected.phase && pathButton(nav.nodes.get(selected.phase)!),
      c.z > 3.5 && selected.task && pathButton(nav.nodes.get(selected.task)!),
      h('button', { type: 'button', 'aria-label': msg('关联需求'), onClick: () => toggle('links') }, icon(h, 'link'), msg('关联')),
      selected.kind === 'phase' ? h('button', { type: 'button', onClick: () => open(selected) },
        icon(h, 'task'), v.phases.get(selected.id)?.kind === 'verification' ? msg('测试明细') : msg('分项进度'))
        : h('button', { type: 'button', 'data-tip': msg('查看当前对象详情'), 'aria-label': msg('查看当前对象详情'),
          onClick: () => open(selected) }, icon(h, 'info', 18), msg('详情')))) : null;
}

export function renderMinimap(p: {
  h: AtlasH; nav: CameraDriver; pr: ReturnType<typeof projection>; overview: boolean;
}) {
  const { h, nav, pr, overview } = p;
  const c = nav.c;
  const { l, r, t, b } = nav.world.bounds;
  const mx = (n: number) => (n - l) / (r - l) * 166;
  const my = (n: number) => (n - t) / (b - t) * 106;
  const start = pr.inverse({ x: 0, y: 0 }), end = pr.inverse({ x: nav.d.width, y: nav.d.height });
  return overview && h('div', { className: 'wn-minimap', 'data-native': '' },
    h('svg', { viewBox: '0 0 166 106', 'aria-label': msg('全景导航'), role: 'img',
      onClick: (e: MouseEvent) => {
        const rect = (e.currentTarget as SVGElement).getBoundingClientRect();
        nav.jump({ x: l + (e.clientX - rect.left) / rect.width * (r - l),
          y: t + (e.clientY - rect.top) / rect.height * (b - t) });
      } }, nav.visible.map(o => h('polyline', { key: o.row.r.id,
        points: o.path.map(n => mx(n.x) + ',' + my(n.y)).join(' '), stroke: colors[o.row.hue],
        opacity: c.trace && !traceInfo(nav, o.row) ? .18 : .84, strokeWidth: 2.5, fill: 'none', strokeLinecap: 'round' })),
    h('rect', { x: mx(start.x), y: my(start.y), width: Math.max(3, mx(end.x) - mx(start.x)),
      height: Math.max(3, my(end.y) - my(start.y)), rx: 3, stroke: 'var(--accent)', strokeWidth: 1.7, fill: 'var(--accent)', fillOpacity: .1 })));
}

export function renderAxes(p: {
  h: AtlasH; local: Local; whole: Whole; zoomAxis: ZoomAxis; setZoomAxis: (axis: ZoomAxis) => void;
}) {
  const { h, local, whole, zoomAxis, setZoomAxis } = p;
  if (local || whole) return null;
  const options: ReadonlyArray<readonly [ZoomAxis, string]> = [
    ['both', msg('联动缩放')],
    ['time', msg('时间精度')],
    ['density', msg('行密度')]
  ];
  return h('div', {
    className: 'wn-axis',
    role: 'radiogroup',
    'aria-label': msg('缩放方式'),
    'data-zoom-axis': zoomAxis,
    onKeyDown: (e: KeyboardEvent) => {
      const idx = options.findIndex(([id]) => id === zoomAxis);
      let nextIdx = -1;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') nextIdx = (idx + 1) % options.length;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') nextIdx = (idx - 1 + options.length) % options.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = options.length - 1;
      if (nextIdx < 0) return;
      e.preventDefault();
      e.stopPropagation();
      setZoomAxis(options[nextIdx][0]);
      const host = e.currentTarget as HTMLElement | null;
      const buttons = host?.querySelectorAll<HTMLButtonElement>('[data-axis-option]');
      buttons?.[nextIdx]?.focus({ preventScroll: true });
    }
  }, options.map(([value, label]) =>
    h('button', {
      key: value,
      type: 'button',
      role: 'radio',
      className: 'wn-axis-pill',
      'aria-checked': zoomAxis === value,
      'data-axis-option': value,
      onClick: () => setZoomAxis(value)
    }, label)));
}

export function renderZoomControls(p: {
  h: AtlasH; nav: CameraDriver; session: ChromeSession; activeAxis: ZoomAxis; zoomOut: string;
  overview: boolean; toggleOverview: (open: boolean) => void;
}) {
  const { h, nav, session, activeAxis, zoomOut, overview, toggleOverview } = p;
  return h('div', { className: 'wn-zoom', 'data-native': '' },
    control(h, 'plus', msg('拉近'), () => session.zoomStep(1.5, activeAxis)),
    control(h, 'minus', zoomOut, () => session.zoomStep(1 / 1.5, activeAxis)),
    control(h, 'fit', msg('查看全部范围'), () => session.fit()),
    control(h, 'today', msg('回到今天'), () => session.reset()),
    control(h, 'map', msg('全景导航'), () => toggleOverview(!overview), { 'aria-pressed': overview }));
}

export function renderLocalClock(h: AtlasH, v: View, nav: CameraDriver, session: ChromeSession) {
  return h('button', { type: 'button', className: 'wn-local-clock', 'data-now': '',
    'data-tip': msg('定位现在 · ') + v.displayZone, 'aria-label': msg('定位现在'), onClick: () => session.now() }, nav.clock.time);
}

export function renderLegend(p: {
  h: AtlasH; v: View; nav: CameraDriver; session: ChromeSession; toggle: (name: Menu) => void;
  phone: boolean; local: Local; whole: Whole; records: boolean; indexOpen: boolean;
  zoomAxis: ZoomAxis; setZoomAxis: (axis: ZoomAxis) => void; zoom: ZoomState;
  overview: boolean; toggleOverview: (open: boolean) => void;
}) {
  const { h, v, nav, session, toggle, phone, local, whole, records, indexOpen, zoomAxis, setZoomAxis,
    zoom: { scoped, activeAxis, zoomOut }, overview, toggleOverview } = p;
  if (phone) return null;
  const c = nav.c;
  // A single-column reader occupies the full width, including on tablets.
  const pocket = (nav.host?.width ?? nav.d.width) < 960 || (!!(local || whole) && !indexOpen);
  const axes = renderAxes({ h, local, whole, zoomAxis, setZoomAxis });
  const ratio = (activeAxis === 'density' ? c.z / nav.origin.z
    : c.z * c.time / (nav.origin.z * nav.origin.time)).toFixed(2) + '×';
  const zoomControls = renderZoomControls({ h, nav, session, activeAxis, zoomOut, overview, toggleOverview });
  const localClockButton = renderLocalClock(h, v, nav, session);
  const gestures = scoped ? msg('Ctrl + 滚轮 ↓ 或 Esc 逐级返回') : msg('滚轮浏览　Ctrl + 滚轮缩放　Esc 返回');
  const timeline = nav.aligned && !records && !whole && !local;
  return pocket ? h('footer', { className: 'wn-legend wn-mobile-legend' },
    h('button', { type: 'button', onClick: () => toggle('help') }, icon(h, 'help', 15), msg('操作')),
    nav.inlineRows && !!nav.stack.length && control(h, 'undo', msg('返回上个位置'), () => session.back()),
    localClockButton, axes, zoomControls, h('output', { 'aria-live': 'off' }, ratio))
    : h('footer', { className: 'wn-legend' },
    zoomControls, axes, h('output', { 'aria-live': 'off' }, ratio), localClockButton,
    timeline && !!nav.stack.length && control(h, 'undo', msg('返回上个位置'), () => session.back()),
    timeline && h('button', { className: 'wn-all', type: 'button', onClick: () => toggle('index') }, icon(h,'expand',15), msg('需求索引')),
    h('span', { className: 'wn-fill' }),
    local?.branch ? h('div', null,
      h('span', null, icon(h, 'today', 14), v.displayZone),
      h('span', null, msg('横向按时间刻度，纵向按发生顺序')))
      : local ? h('div', null,
        h('span', null, h('i', { className: 'wn-date-actual' }), msg('实际日期')),
        h('span', null, h('i', { className: 'wn-date-plan' }), msg('计划日期')),
        h('span', null, h('i', { className: 'wn-date-open' }), msg('结束未知')),
        h('span', null, h('i', { className: 'next' }), msg('活动记录')))
      : h('div', { className: 'wn-stage-key' },
        h('span', null, h('i', { className: 'finished' }, icon(h, 'complete', 13)), msg('已完成')),
        h('span', null, h('i', { className: 'working' }), msg('当前阶段')),
        h('span', null, h('i', { className: 'upcoming' }), msg('下一步')),
        h('span', null, h('i', { className: 'future' }), msg('后续'))),
    h('span', { className: 'wn-fill' }),
    h('button', { type: 'button', className: 'wn-gestures', 'data-tip': gestures, 'aria-label': gestures,
      onClick: () => toggle('help') }, icon(h, 'help', 15), h('span', null, gestures)));
}
