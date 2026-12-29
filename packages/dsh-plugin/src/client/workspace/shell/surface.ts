import { createLanguagePicker } from './languagePicker.ts';
import { msg, term, useLanguage } from '../i18n/locale.ts';
import { useColorScheme } from './colorScheme.ts';
import type { ThemeBridge, WorkbenchReact } from '../../atlas/WorkbenchApp.ts';
import { lifecycle } from '../map/lifecycle.ts';
import { focusSpotlight } from '../map/focusSpotlight.ts';
import { explore, phaseRail } from '../map/explore.ts';
import { exploreStyles } from '../styles/exploreStyles.ts';
import { dayIndex } from '../map/dayIndex.ts';
import { choiceFor, type Spotlight } from '../domain/attention.ts';
import { computeAttentionField, computeRowGeometry, DEFAULT_GRAVITY_FACTORS, type AttentionMode, type GravityFactor } from '../domain/attentionField.ts';
import {
  applyCanvasArrangement,
  DEFAULT_ARRANGEMENT,
  describeArrangement,
  isDefaultArrangement,
  type CanvasArrangementSpec
} from '../domain/arrangement.ts';
import type { createObservation } from '../session/observation.ts';
import { createWorkspaceSessionManager, MAX_SCENES, type WorkspaceSessionManager } from '../session/workspaceSessions.ts';
import { deriveSceneLabel } from './sceneSwitcher.ts';
import { project, kinds, keyOf, type View, type Target } from '../domain/data.ts';
import { projection, rowPitch } from '../domain/geometry.ts';
import { calendar, routes } from '../map/routes.ts';
import type { ScheduleHealth, WorkspaceCommand } from '../session/viewClient.ts';
import { icon, type UI } from './ui.ts';
import { countDocumentMatches, inspector } from '../map/inspector.ts';
import { preview, traceKey, type Preview } from '../map/wayfinding.ts';
import { compareBar, compareStyles } from '../map/compare.ts';
import { workScopeLabel, type MineItem, type WorkScope } from '../domain/personal.ts';
import { readingIdentity } from '../session/scene.ts';
import { styles, stylesForMotion } from '../styles/styles.ts';
import { calendarScope, changesSince, type Reading, type Summary } from '../domain/signals.ts';
import { readerButton, restoreList, type ListPlace, type ListTrip, type ReaderPosition, keepWindow, listOpener, rememberList } from '../session/listReturn.ts';
import { createRecordWindow, type RecordPosition } from '../session/recordWindow.ts';
import { headings, summaryStrip } from '../map/overviewSummary.ts';
import { signalStyles } from '../styles/signalStyles.ts';
import { readingStyles } from '../styles/readingStyles.ts';
import { portraitStyles } from '../styles/portraitStyles.ts';
import { indexStyles } from '../styles/indexStyles.ts';
import { inspectTime, timelineLayer } from '../map/timeline.ts';
import { timelineStyles } from '../styles/timelineStyles.ts';
import type { NextGenMapLayer } from '@worknerve/contracts/nextgen';
import type { FactSet } from '../layers/layerModel.ts';
import { clearRowGroupCache } from '../layers/layerRenderer.ts';
import { layerStyles } from '../layers/layerStyles.ts';
import { floatStyles } from '../styles/floatStyles.ts';
import { layerPreview, type LayerTip } from '../layers/layerIntent.ts';
import type { ZoomAxis } from '../camera/viewport.ts';
import { deriveSourceStatus, requirementFilters, type Menu } from './sourceStatus.ts';
import { deriveZoomState, renderAxes, renderConnectionButton, renderLegend, renderMinimap, renderPlayButton,
  renderPrimaryHeader, renderSceneStrip, renderToolbar, type AdapterTriggerBadge, type SceneChrome } from './surfaceChrome.ts';
import { renderPopover } from './surfacePopovers.ts';
import { useCameraViewport } from './useCameraViewport.ts';
import { useScenePersistence } from './useScenePersistence.ts';
import { useReadingSurface } from './useReadingSurface.ts';
import { useSurfaceKeyboard } from './useSurfaceKeyboard.ts';
import { createOmniBar, type ExternalPromptSignal, type OmniMapAction } from './omniBar.ts';
import type { ApplyCandidateResult } from './SetupTargetCard.ts';
import { createStageBLoginCard } from './StageBLoginCard.ts';
import type { WorkshopWorkflowSummary } from './useConnectionCapabilities.ts';

// The public demo uses its own switch for both CSS and camera motion.
// Native panels keep the OS preference and the separate reminder switch.
const sheet = (base: string, full: string) => base + exploreStyles + compareStyles
  + signalStyles(full) + readingStyles(full) + portraitStyles + indexStyles + timelineStyles + layerStyles + floatStyles;
const nativeSheet = sheet(styles, '(prefers-reduced-motion: no-preference)');
const replaySheet = sheet(stylesForMotion('not all'), 'all');
const stillSheet = sheet(stylesForMotion('all'), 'not all');

interface Props {
  view: View;
  lifetime?: AbortSignal;
  // A public replay starts at an object in the supplied view, never at a
  // previous tab bookmark. The DSH client does not set this option.
  replay?: { destination?: Target; sourceNote?: string; onFocusChange?: (id: string) => void;
    // Show the scene switcher in a public replay. Replays still never save scenes.
    allowScenes?: boolean };
  control: (action: Exclude<WorkspaceCommand, 'grant'>) => void;
  canRemember: () => boolean;
  markSeen?: (receipt: string) => void;
  seen?: ReadonlySet<string>;
  pendingAction: WorkspaceCommand | null;
  refreshing: boolean;
  schedule?: ScheduleHealth;
  failure: string;
  dynamicLayers?: readonly NextGenMapLayer[];
  enterpriseConsoleUrl?: string;
  onOpenWorkshop?: () => void;
  onOpenConnectionDrawer?: () => void;
  onStageBSyncCompleted?: () => void;
  onViewerIdentityChanged?: () => void;
  onDismissWorkshop?: () => void;
  onStartWorkshopChat?: (opts?: { cwd?: string; workspaceId?: string; prompt?: string }) => void;
  onEscalateWorkshopChat?: () => void;
  onSetupApplied?: (result: ApplyCandidateResult) => void;
  externalPromptSignal?: ExternalPromptSignal;
  workshopInstalled?: boolean;
  workshopPluginActive?: boolean;
  workshopWorkflow?: WorkshopWorkflowSummary;
  workshopOverlay?: unknown;
  adapterBadge?: AdapterTriggerBadge;
  showStageBOnboarding?: boolean;
  enterpriseEmptyPending?: boolean;
  viewerKey?: string;
  activeViewerKeyRef?: { readonly current: string | undefined };
}

export function createSurface(React: WorkbenchReact, theme?: ThemeBridge, native?: import('../session/native.ts').NativeUI,
  customLayers: readonly NextGenMapLayer[] = []) {
  const h = React.createElement;
  const LanguagePicker = createLanguagePicker(React);
  const RecordWindow = createRecordWindow(React);
  const useOmniBar = createOmniBar(React);
  const StageBLoginCard = createStageBLoginCard(React);
  const layout = React.useLayoutEffect ?? React.useEffect;
  type Session = ReturnType<typeof createObservation>;
  type ReadyProps = Props & {
    v: View;
    session: Session;
    manager: WorkspaceSessionManager;
    choice: ReturnType<typeof useLanguage>['choice'];
    language: ReturnType<typeof useLanguage>['language'];
    setZone: (zone: string) => void;
    pending: { current: { unread: Set<string>; fresh: Reading[] } | null };
    temporary: Set<string>;
    setUnread: (update: Set<string> | ((old: Set<string>) => Set<string>)) => void;
  };
  function ReadySurface({ view: _sourceView, lifetime: _lifetime, v, session, manager, choice, language, setZone, pending, temporary, setUnread, replay, control: send, canRemember, pendingAction, refreshing, schedule, failure, seen, markSeen, enterpriseConsoleUrl, onOpenWorkshop, onOpenConnectionDrawer, onStageBSyncCompleted, onViewerIdentityChanged, onDismissWorkshop, onStartWorkshopChat, onEscalateWorkshopChat, onSetupApplied, externalPromptSignal, workshopInstalled, workshopPluginActive, workshopWorkflow, workshopOverlay, adapterBadge, showStageBOnboarding: showStageBOnboardingProp, enterpriseEmptyPending, viewerKey, activeViewerKeyRef }: ReadyProps) {
    const root = React.useRef<HTMLElement | null>(null);
    const plane = React.useRef<HTMLElement | null>(null);
    const canvas = React.useRef<HTMLCanvasElement | null>(null);
    const [, redraw] = React.useState(0);
    const nav = session.camera!;
    const context = session.context()!;
    const { details, origin: fromRecords, compared, fixed, acknowledged, enabled } = context;
    const { dark, switchTheme } = useColorScheme(React, theme);
    const [zoomAxis, setZoomAxis] = React.useState<ZoomAxis>('both');
    const [indexOpen, setIndex] = React.useState(true);
    const [dayCursor, setDayCursor] = React.useState<number | undefined>(undefined);
    const [expandedRecords, setRecords] = React.useState(false);
    const records = expandedRecords && !nav.inlineRows;
    session.setIndexOpen(indexOpen || !records);
    const [bundle, setBundle] = React.useState<FactSet | null>(null);
    const [hot, hover] = React.useState<string | null>(null);
    const [tip, showTip] = React.useState<Preview | null>(null);
    const [lensTip, showLensTip] = React.useState<LayerTip | null>(null);
    const [recordGroup, setRecordGroup] = React.useState<{ task: string; keys: string[] } | null>(null);
    const [stageIds, setStageIds] = React.useState<string[]>([]);
    const [menu, menuSet] = React.useState<Menu>(null);
    const [mineReq, setMineReq] = React.useState<string | undefined>(undefined);
    const [query, filterText] = React.useState('');
    const [cursor, setCursor] = React.useState(0);
    const origin = React.useRef<HTMLElement | null>(null);
    const [live, setLive] = React.useState(new Set<string>());
    const [summary, choose] = React.useState<Summary>({ kind: 'activity' });
    // Return paths belong to this mounted, authorized view only.
    const range = React.useRef<RecordPosition>({});
    const fromMine = React.useRef<ListPlace | undefined>(undefined);
    const returning = React.useRef<ListPlace | undefined>(undefined);
    const [highlight, highlightBatch] = React.useState<string[]>([]);
    const [playing, play] = React.useState(false);
    const playingVersion = React.useRef(0);
    const [slow, setSlow] = React.useState(false);
    const [motion, allowMotion] = React.useState(true);
    const [foreground, setForeground] = React.useState(true);
    const [overview, toggleOverview] = React.useState(false);
    const [arrangement, setArrangement] = React.useState<CanvasArrangementSpec>(DEFAULT_ARRANGEMENT);
    const [arrival, announce] = React.useState('');
    const [attentionMode, setAttentionModeState] = React.useState<AttentionMode>('bell');
    const [gravityFactors, setGravityFactorsState] = React.useState<readonly GravityFactor[]>(DEFAULT_GRAVITY_FACTORS);
    const [pinnedFocusReq, setPinnedFocusReq] = React.useState<string | undefined>(undefined);
    const [dockedReader, setDockedReader] = React.useState(true);
    const [viewportCompact, setViewportCompact] = React.useState(false);
    const [highlightedStandaloneId, setHighlightedStandaloneId] = React.useState<string | undefined>(undefined);
    const promptSeqRef = React.useRef(0);
    const lastExtSignalIdRef = React.useRef(0);
    const [omniPromptSignal, setOmniPromptSignal] = React.useState<ExternalPromptSignal | undefined>(undefined);
    const isEnterpriseMode = Boolean(enterpriseConsoleUrl);
    const hasInstalledEnterprise = workshopInstalled === true;
    const hasNoSyncedBusinessData = v.snapshot.requirements.length === 0
      && (v.snapshot.standaloneTasks?.length ?? 0) === 0;
    const showEnterpriseWelcome = isEnterpriseMode
      && workshopInstalled === false
      && v.snapshot.requirements.length === 0
      && (v.snapshot.standaloneTasks?.length ?? 0) === 0;
    const showStageBOnboarding = showStageBOnboardingProp ?? Boolean(
      isEnterpriseMode
      && !showEnterpriseWelcome
      && hasInstalledEnterprise
      && v.rows.length === 0
      && hasNoSyncedBusinessData
      && ((adapterBadge?.pendingLoginCount ?? 0) > 0 || (adapterBadge?.unreachableCount ?? 0) > 0)
    );
    const showEnterprisePending = Boolean(
      enterpriseEmptyPending
      && !showEnterpriseWelcome
      && !showStageBOnboarding
      && v.rows.length === 0
      && hasNoSyncedBusinessData
    );
    const hideEmptyMapChrome = showEnterpriseWelcome || showStageBOnboarding || showEnterprisePending;
    const showOmniBar = !replay && !hideEmptyMapChrome && Boolean(enterpriseConsoleUrl || native) && !nav.handset;
    React.useEffect(() => {
      const check = () => {
        const el = root.current;
        const w = el?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1280);
        const ht = el?.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 800);
        setViewportCompact(w < 1100 || ht < 720);
      };
      check();
      if (typeof ResizeObserver !== 'undefined' && root.current) {
        const ro = new ResizeObserver(check);
        ro.observe(root.current);
        return () => ro.disconnect();
      }
      if (typeof window !== 'undefined') {
        window.addEventListener('resize', check);
        return () => window.removeEventListener('resize', check);
      }
    }, []);
    React.useEffect(() => {
      if (!externalPromptSignal || externalPromptSignal.id <= 0) return;
      if (lastExtSignalIdRef.current === externalPromptSignal.id) return;
      lastExtSignalIdRef.current = externalPromptSignal.id;
      setOmniPromptSignal({
        id: ++promptSeqRef.current,
        ...(typeof externalPromptSignal.prompt === 'string' ? { prompt: externalPromptSignal.prompt } : {}),
        ...(externalPromptSignal.autoRun ? { autoRun: true } : {})
      });
    }, [externalPromptSignal]);
    const status = deriveSourceStatus({ v, schedule, replaySourceNote: replay?.sourceNote, refreshing, pendingAction, slow });
    const { syncing, updating, waiting, blocked, tests, tasks, taskWarning, sourceNote, syncNote } = status;
    React.useEffect(() => {
      if (!syncing) { setSlow(false); return; }
      const timer = window.setTimeout(() => setSlow(true), 600);
      return () => clearTimeout(timer);
    }, [syncing]);
    const replayMotion = replay ? motion : undefined;
    const simulate = () => {
      if (menu === 'data') close();
      if (playing) { play(false); return; }
      if (waiting || v.snapshot.sourceRevision >= 4 || !canRemember()) return;
      playingVersion.current = v.snapshot.version;
      play(true);
      send('next');
    };
    React.useEffect(() => {
      if (!playing || waiting) return;
      if (failure || v.snapshot.sourceRevision >= 4) { play(false); return; }
      if (v.snapshot.version <= playingVersion.current) return;
      const timer = window.setTimeout(() => {
        if (document.visibilityState !== 'visible' || !root.current?.getClientRects().length || !canRemember()) { play(false); return; }
        playingVersion.current = v.snapshot.version;
        send('next');
      }, 6400);
      return () => clearTimeout(timer);
    }, [playing, waiting, failure, v]);
    const receipts = new Map((v.snapshot.unread ?? []).filter(n => !seen?.has(n.receipt))
      .map(n => [keyOf(n), n.receipt]));
    const unread = v.snapshot.unread
      ? new Set([...receipts.keys()].flatMap(key => nav.world.today.readings.byTarget.get(key)?.map(r => r.key) ?? []))
      : temporary;
    const selectionKey = nav.c.key;

    const close = () => {
      fromMine.current = undefined;
      range.current = {};
      menuSet(null);
      session.close();
      const focus = origin.current;
      const req = menu === 'mine' ? mineReq : undefined;
      requestAnimationFrame(() => listOpener(root.current, focus, req)?.focus({ preventScroll: true }));
    };
    const toggle = (name: Menu, req?: string) => {
      setMineReq(name === 'mine' ? req : undefined);
      if (name === menu) return close();
      if (workshopOverlay) onDismissWorkshop?.();
      session.stop('done');
      showTip(null);
      if (!details.length && !menu) origin.current = document.activeElement as HTMLElement;
      session.close();
      filterText('');
      setCursor(0);
      menuSet(name);
    };
    const viewRecord = (t: Target) => {
      if (t.cluster) return;
      const entries = nav.world.today.readings.byTarget.get(keyOf(t));
      if (!entries?.some(e => unread.has(e.key))) return;
      const receipt = receipts.get(keyOf(t));
      if (receipt && markSeen) { markSeen(receipt); return; }
      setUnread(old => {
        const next = new Set(old);
        for (const record of entries) next.delete(record.key);
        return next;
      });
    };
    const listOrigin = (t: Target, locating = false): ListTrip | undefined => {
      if (menu !== 'updates' && menu !== 'mine') return;
      const place = rememberList(root.current, session.read(t), locating);
      if (!place) return;
      if (menu === 'mine') return { menu, place, req: mineReq };
      return { menu, place, summary, source: fromMine.current, window: { ...range.current } };
    };
    session.reader.resume = trip => {
      const { place } = trip;
      returning.current = place;
      if (trip.menu === 'updates') {
        fromMine.current = trip.source;
        range.current = { ...trip.window, anchor: place.target?.id };
        choose(trip.summary);
      } else {
        fromMine.current = undefined;
        range.current = {};
        setMineReq(trip.req);
      }
      menuSet(trip.menu);
    };
    const showReading = (t: Target) => {
      if (workshopOverlay) onDismissWorkshop?.();
      viewRecord(t);
      showTip(null);
      if (!details.length && !menu) origin.current = document.activeElement as HTMLElement;
      menuSet(null);
    };
    const open = (t: Target) => {
      if (session.open(t, listOrigin(t)) === 'done') showReading(t);
    };
    const previous = () => {
      if (workshopOverlay && onDismissWorkshop) { onDismissWorkshop(); return; }
      if (menu === 'updates' && fromMine.current) return session.reader.resume?.({ menu: 'mine', place: fromMine.current });
      if (menu || (details.length === 1 && !fromRecords)) return close();
      session.previous();
    };
    const person = nav.c.trace?.kind === 'person' ? nav.c.trace.id : undefined;
    const mine = session.mine();
    const marks = new Map(nav.world.today.marksFor(person));
    for (const [req, target] of fixed) {
      const place = v.places.get(keyOf(target));
      const route = nav.world.byId.get(req);
      if (!place || !route || (place.req !== req && !route.row.docs.includes(place.id))) continue;
      const auto = nav.world.today.marks.get(req);
      const base = choiceFor(auto, target.id);
      const type = target.kind === 'document' ? v.documents.get(target.id)?.kind : '';
      const name = type === 'design' ? msg('设计文档') : type === 'brief' ? msg('需求说明') : term(kinds[target.kind]);
      const pinned: Spotlight = { target, label: base?.label ?? name, fixed: true, task: base?.task,
        anchor: route.row.current?.id ?? req, reason: msg('你已将它保留在这条路线，关闭地图后恢复自动推荐。') };
      marks.set(req, pinned);
    }
    const goMineItem = (item: MineItem) => visit({ kind: 'task', id: item.id, req: item.reqId });
    const { local, whole } = nav;
    const zoomState = deriveZoomState(nav, zoomAxis);
    const { scoped, activeAxis, zoomOut } = zoomState;
    if (local) {
      const pinned = focusSpotlight(v, local.stage.source, local.branch?.source);
      if (pinned) marks.set(local.route.row.r.id, pinned);
      else marks.delete(local.route.row.r.id);
    }
    const showSummary = (selection: Summary) => {
      if (menu !== 'updates') fromMine.current = menu === 'mine' ? rememberList(root.current) : undefined;
      const switching = menu === 'updates' && summary.kind === 'activity' && selection.kind === 'activity';
      if (switching && !!summary.personal === !!selection.personal && summary.req === selection.req) return;
      range.current = switching ? { filter: range.current.filter } : {};
      choose(selection);
      if (menu !== 'updates') toggle('updates');
    };
    const locateRecord = (t: Target) => {
      const source = keepWindow(summary, range.current) ? listOrigin(t, true) : undefined;
      if (session.locate(t, source) !== 'unavailable') close();
    };
    const c = nav.c;
    const workScope = c.workScope;
    const work = session.work(workScope);
    const scopeName = workScope && term(workScopeLabel[workScope]);
    const setWorkScope = (scope?: WorkScope) => {
      if (session.setWorkScope(scope) !== 'unavailable') showTip(null);
    };
    const layers = session.layers()!;
    if (enabled) for (const [req, spot] of marks) {
      const selected = layers.spotlight(req, spot);
      if (selected) marks.set(req, selected);
      else marks.delete(req);
    }
    const visit = (t: Target & { phase?: string; task?: string; snippet?: string }) => {
      const target = t.kind === 'document' && t.snippet ? { ...t, match: query } : t;
      const result = session.visit(target, listOrigin(target));
      if (result === 'unavailable') return;
      if (session.context()?.details.length) showReading(target);
      else { showTip(null); menuSet(null); }
    };
    // Map links keep an open side Inspector following the camera; list and
    // popover visits (follow = false) still close the reading context.
    const mapVisit = (t: Target & { phase?: string; task?: string; snippet?: string }) => {
      const target = t.kind === 'document' && t.snippet ? { ...t, match: query } : t;
      const result = session.visit(target, listOrigin(target), false, !menu);
      if (result === 'unavailable') return;
      if (session.context()?.details.length) showReading(target);
      else { showTip(null); menuSet(null); }
    };
    const followEvent = (taskId: string, eventId: string) => {
      if (session.followEvent(taskId, eventId) !== 'unavailable') { showTip(null); menuSet(null); }
    };
    const current = (reqId: string) => {
      if (session.current(reqId) !== 'unavailable') { showTip(null); menuSet(null); }
    };
    const back = () => { showTip(null); session.back(); };
    const returnToPhase = () => {
      if (session.returnToPhase() !== 'unavailable') { showTip(null); menuSet(null); }
    };
    const locateDay = (dayNumber: number) => {
      if (session.locateDay(dayNumber) !== 'unavailable') { showTip(null); menuSet(null); }
    };
    const zoomRatio = nav.origin.z > 0 ? nav.c.z / nav.origin.z : 1;
    const buildAttention = (mode: AttentionMode, factors: readonly GravityFactor[], pinned = pinnedFocusReq) => computeAttentionField({
      view: v, mode, factors, zoomRatio, unread, unreadByReq: nav.world.today.readings.byReq, mine,
      anchorReqId: nav.selected?.req, pinnedReqId: pinned, visible: nav.visible, currentSlots: nav.world.slots
    });
    const attentionField = buildAttention(attentionMode, gravityFactors);
    const setAttentionMode = (nextMode: AttentionMode) => {
      setAttentionModeState(nextMode);
      if (nextMode !== 'flat') {
        const next = buildAttention(nextMode, gravityFactors);
        session.applySlots(next.slots);
      }
    };
    const toggleGravityFactor = (factor: GravityFactor) => {
      const nextFactors = gravityFactors.includes(factor)
        ? gravityFactors.filter(f => f !== factor)
        : [...gravityFactors, factor];
      setGravityFactorsState(nextFactors);
      if (attentionMode !== 'flat' && nextFactors.length) {
        const next = buildAttention(attentionMode, nextFactors);
        session.applySlots(next.slots);
      }
    };
    const toggleFocusPin = (reqId: string) => {
      const nextPinned = pinnedFocusReq === reqId ? undefined : reqId;
      setPinnedFocusReq(nextPinned);
      const mode = attentionMode === 'flat' && nextPinned ? 'bell' : attentionMode;
      if (mode !== attentionMode) setAttentionModeState(mode);
      if (mode !== 'flat') {
        const next = buildAttention(mode, gravityFactors, nextPinned);
        session.applySlots(next.slots);
      }
    };
    const pr = projection(nav.lens, nav.d);
    const timeline = nav.aligned && !records && !whole && !local;
    const rowGeom = timeline && attentionField.focusStrength > 0.01
      ? computeRowGeometry(nav.visible, attentionField, pr.y, rowPitch * nav.lens.z)
      : undefined;
    if (native?.syncSnapshot) {
      native.syncSnapshot(v.viewer?.nativeSession ? v.snapshot : null);
    }
    const appliedArrangement = applyCanvasArrangement(v.rows, v, arrangement, nav.today, mine, language);
    const applyArrangement = (nextSpec: CanvasArrangementSpec) => {
      setArrangement(nextSpec);
      if (isDefaultArrangement(nextSpec)) {
        const defaultSlots = v.rows.map((_, idx) => idx);
        if (defaultSlots.length > 0) session.applySlots(defaultSlots);
      } else {
        const nextApplied = applyCanvasArrangement(v.rows, v, nextSpec, nav.today, mine, language);
        if (nextApplied.slots.length > 0) session.applySlots(nextApplied.slots);
      }
    };
    const ui: UI = { h, v, nav, dayCursor: nav.aligned && !records && !nav.moving && !menu && !details.length ? dayCursor : undefined, records, toggleRecords: () => setRecords(b => !b), native: v.viewer?.nativeSession ? native : undefined,
      arrangement: appliedArrangement,
      layers: { ...layers, choosing: menu === 'overlays', choose: () => toggle('overlays'), select: session.select,
        applyPreset: id => { session.applyPreset(id); },
        inspect: set => { setBundle(set); toggle('layerItems'); }, visit: target => mapVisit(target) },
      nextTestSample: tests && !schedule && v.viewer?.nativeSession && v.snapshot.sourceRevision < 4
        ? { pending: waiting || playing, advance: () => send('next') } : undefined,
      syncNote: updating ? syncNote : blocked ? sourceNote : undefined, hot, hover, open, visit: mapVisit, followEvent, current, back, returnToPhase, locateDay,
      live, marks, unread, summary: showSummary, pinned: fixed, mine, work, workScope, setWorkScope, goTask: goMineItem,
      attention: attentionField,
      rowGeom,
      gravityMenuOpen: menu === 'overlays',
      openGravity: () => toggle('overlays'),
      openDigest: () => toggle('digest'),
      setAttentionMode,
      toggleGravityFactor,
      pinnedFocusReq,
      toggleFocusPin,
      dockedReader,
      toggleDockedReader: () => setDockedReader(b => !b),
      locateTime: target => { if (session.locate(target) !== 'unavailable') close(); },
      chooseRecord: (task, keys) => { setRecordGroup({ task, keys }); toggle('records'); },
      chooseStage: keys => { setStageIds(keys); toggle('stages'); },
      showMine: req => toggle('mine', req),
      compare: compared,
      acknowledged: new Set(acknowledged),
      toggleAcknowledged: session.acknowledge,
      toggleCompare: session.compare,
      clearCompare: () => session.compare(),
      read: m => open(m.alternative ? { ...m.target, cluster: m.alternative.map(choice => choice.target) } : m.target),
      fix: session.fix,
      trace: (kind, id) => {
      menuSet(null); session.trace({ kind, id });
    } };
    const row = nav.row;
    const focus = local?.route.row ?? whole?.row;
    const scope = session.calendar()!;
    const ruler = calendar(ui, scope, setDayCursor);
    const changes = new Set([...unread].flatMap(k => nav.world.today.readings.byKey.get(k)?.req ?? []));
    const allActivity = menu === 'updates' && summary.kind === 'activity' && !summary.req
      ? calendarScope(v.rows, nav.world.today.readings) : scope;
    const focusedReq = local?.route.row.r.id ?? whole?.row.r.id ?? nav.row?.r.id;
    const isInFocusedReq = (item: ReturnType<Session['search']>[number]) => !!focusedReq && (
      item.req === focusedReq || item.id === focusedReq
      || (item.kind === 'document' && !!v.documentRequirements.get(item.id)?.includes(focusedReq))
    );
    const results = menu === 'search' ? (() => {
      const list = session.search(query);
      if (!focusedReq) return list;
      const inScope: typeof list = [];
      const others: typeof list = [];
      for (const item of list) (isInFocusedReq(item) ? inScope : others).push(item);
      if (!query.trim()) {
        const order = (k: Target['kind']) => k === 'document' ? 0 : k === 'change' ? 1 : k === 'task' ? 2 : k === 'phase' ? 3 : 4;
        inScope.sort((a, b) => order(a.kind) - order(b.kind));
      } else {
        inScope.sort((a, b) => Number(!!b.snippet) - Number(!!a.snippet));
      }
      return [...inScope, ...others];
    })() : [];
    const pick = results[cursor];
    const observing = !!pick && compared.some(t => keyOf(t) === keyOf(pick));
    const detail = details.at(-1);
    const reading = detail?.kind === 'document' && (!detail.cluster || detail.cluster.every(t => t.kind === 'document'));
    const pageKey = detail && readingIdentity(detail);
    const level = details.length;
    const saved = session.offsets.get(level);
    const position: ReaderPosition = saved && saved.key === pageKey ? saved : { key: pageKey ?? '', top: 0, index: 0, seek: true };
    const matchQuery = detail?.kind === 'document' && detail.revision !== 'changed' ? detail.match ?? '' : '';
    const docCount = matchQuery ? countDocumentMatches(v.documents.get(detail!.id)?.text ?? '', matchQuery) : 0;
    const docIndex = docCount > 0 ? ((position.index % docCount) + docCount) % docCount : 0;
    const stepMatch = (delta: number) => {
      position.index += delta;
      position.seek = true;
      redraw(n => n + 1);
    };

    useCameraViewport(React, { manager, session, root, plane, replayMotion, setZone, setForeground, showTip, showLensTip, hover,
      onBackground: () => { setLive(new Set()); play(false); } });
    layout(() => hover(null), [selectionKey]);
    const { flush, readPosition } = useScenePersistence(React, { manager, session, root, v, replay, canRemember, context, viewerKey, activeViewerKeyRef });
    // A restored bundle replaces the active scene after this render's effects
    // were queued. Hold the one-shot destination until the live scene mounts.
    const nativeFor = (current: Session) => native && { ...native, destination: () => manager.active === current ? native.destination() : undefined } as typeof native;
    // A replay's tour destination is visited once, in the scene that was active
    // then. A later scene switch must not drag the new scene to it.
    const visitedDestination = React.useRef<Target | undefined>(undefined);
    const replayFor = replay && { ...replay, destination: visitedDestination.current === replay.destination ? undefined : replay.destination };
    useReadingSurface(React, { session, root, canvas, v, pending, unread, setUnread, highlightBatch, mark: setLive, announce,
      foreground, compared, details, canRemember, viewRecord, dark, hot, records, layers, rowGeom, detail, reading,
      level, pageKey, position, matchQuery, replay: replayFor, native: nativeFor(session), visit });
    layout(() => { visitedDestination.current = replay?.destination; }, [replay?.destination]);
    useSurfaceKeyboard(React, { session, root, menu, detail, detailCount: details.length, reading, local: !!local, activeAxis,
      px: pr.px, results, pick, cursor, setCursor, returning, toggle, previous, open, visit,
      toggleCompare: session.compare, hideTip: () => showTip(null) });
    React.useEffect(() => {
      if (menu === 'search') root.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
    }, [cursor, query]);

    const filters = requirementFilters();
    const activeFilter = filters.find(f => f[0] === c.filter);
    const phone = nav.handset;
    const playButton = () => enterpriseConsoleUrl ? null : renderPlayButton({ h, v, status, schedule, playing, simulate });
    // In enterprise mode, hide the duplicate `企业数据` dropdown so only one unified Atlas `Adapter` button appears.
    const connection = enterpriseConsoleUrl
      ? null
      : renderConnectionButton({ h, phone, menu, toggle, status, schedule, playing, enterprise: false });
    const handleOmniMapAction = (action: OmniMapAction) => {
      if (!action || action.kind === 'none') return;
      if (action.kind === 'focus-target') {
        const target: Target = {
          kind: action.target.kind,
          id: action.target.id,
          ...(action.target.req ? { req: action.target.req } : {})
        };
        visit(target);
        if (action.openInspector) open(target);
        return;
      }
      if (action.kind === 'apply-scope') {
        if (action.scope === 'mine') {
          if (mine) {
            setWorkScope('mine');
            session.applyPreset('my-delivery');
          } else {
            session.filter('active');
          }
        } else if (action.scope === 'risk') {
          setWorkScope(undefined);
          session.applyPreset('risks');
        } else if (action.scope === 'recent') {
          setWorkScope(undefined);
          session.applyPreset('changes-review');
        }
        return;
      }
      if (action.kind === 'apply-filter') {
        setWorkScope(undefined);
        session.filter(action.filter);
        return;
      }
      if (action.kind === 'open-standalone') {
        setHighlightedStandaloneId(action.taskId);
        menuSet('standalone');
        return;
      }
      if (action.kind === 'reset') {
        setWorkScope(undefined);
        applyArrangement(DEFAULT_ARRANGEMENT);
        session.applyPreset('auto');
        session.filter('all');
        session.reset();
      }
    };
    const handleOpenWorkshop = onOpenWorkshop ? () => {
      if (menu) menuSet(null);
      if (details.length) session.close();
      onOpenWorkshop();
    } : undefined;
    const handleOpenConnectionDrawer = onOpenConnectionDrawer ? () => {
      if (menu) menuSet(null);
      if (details.length) session.close();
      onOpenConnectionDrawer();
    } : handleOpenWorkshop;
    const handleOpenWorkshopPanel = (opts?: { cwd?: string; workspaceId?: string; prompt?: string }) => {
      if (workshopOverlay) onDismissWorkshop?.();
      if (menu) menuSet(null);
      if (native?.openWorkshopPanel) native.openWorkshopPanel(opts);
      else onStartWorkshopChat?.(opts);
    };
    const omni = useOmniBar({
      v,
      search: (q: string) => session.search(q),
      focusedReq,
      language,
      native,
      mine,
      arrangement,
      appliedArrangement,
      onApplyArrangement: applyArrangement,
      searchMenuOpen: menu === 'search',
      popoverOpen: menu !== null,
      inspectorOpen: details.length > 0,
      compactViewport: viewportCompact,
      hidden: !showOmniBar,
      externalPromptSignal: omniPromptSignal,
      onVisit: (target: Target & { snippet?: string }) => {
        if (workshopOverlay) onDismissWorkshop?.();
        visit(target);
      },
      onOpenStandalone: (taskId?: string) => {
        if (workshopOverlay) onDismissWorkshop?.();
        setHighlightedStandaloneId(taskId);
        menuSet('standalone');
      },
      onMapAction: action => {
        if (workshopOverlay) onDismissWorkshop?.();
        handleOmniMapAction(action);
      },
      onSetupApplied,
      onOpenWorkshop: handleOpenWorkshop,
      onExpandSplit: () => {
        if (viewportCompact && details.length > 0) session.close();
      },
      onEscalateWorkshop: workshopPluginActive !== false
        ? (onEscalateWorkshopChat ?? (onStartWorkshopChat ? () => onStartWorkshopChat() : () => handleOpenWorkshopPanel()))
        : undefined
    });
    const scenesOn = !replay || replay.allowScenes === true;
    const sceneList = scenesOn ? manager.list() : [];
    // Nothing local to one scene may leak into the next: panes, tips, return
    // paths, expanded records and the cached label groups all belong to it.
    const resetTransient = () => {
      menuSet(null); hover(null); showTip(null); showLensTip(null);
      fromMine.current = undefined; range.current = {};
      setRecords(false); setDayCursor(undefined); toggleOverview(false); setMineReq(undefined);
      clearRowGroupCache();
    };
    const scenes: SceneChrome | undefined = !scenesOn ? undefined : {
      items: sceneList.map((s, i) => ({ id: s.id, active: s.active, label: deriveSceneLabel(s.context, i) })),
      canCreate: sceneList.length < MAX_SCENES,
      onSwitch: id => { resetTransient(); manager.switchTo(id); },
      onCreate: () => { resetTransient(); const id = manager.create(); if (id) manager.switchTo(id); },
      onClose: id => { if (id === manager.activeId) resetTransient(); manager.close(id); }
    };
    const primary = renderPrimaryHeader({ scenes, h, v, nav, session, language, phone, menu, toggle, local, whole, scoped, scopeName,
      setWorkScope, activeFilter, mine, unread, changes, showSummary, native, flush, LanguagePicker, choice, dark, switchTheme,
      indexOpen, setIndex, rootWidth: () => root.current?.clientWidth ?? 0, connection, playButton, onOpenWorkshop: handleOpenWorkshop, adapterBadge,
      ...(hideEmptyMapChrome || showOmniBar ? { hideSearch: true } : {}) });
    const toolbar = renderToolbar({ h, v, nav, session, toggle, open, visit });
    const minimap = renderMinimap({ h, nav, pr, overview });
    const legend = renderLegend({ h, v, nav, session, toggle, phone, local, whole, records, indexOpen, zoomAxis, setZoomAxis,
      zoom: zoomState, overview, toggleOverview });
    const popover = renderPopover({ h, ui, v, nav, session, language, menu, summary, returnsToMine: !!fromMine.current, close, toggle,
      previous, activeFilter, filters, bundle, recordGroup, stageIds, highlight, scope, allActivity, focus, marks, scoped,
      axes: renderAxes({ h, local, whole, zoomAxis, setZoomAxis }), zoomOut, activeAxis, overview, toggleOverview,
      LanguagePicker, choice, dark, switchTheme, row, mine, mineReq, setMineReq, visit, status, schedule, playing, playButton,
      motion, allowMotion, pendingAction, send, RecordWindow, range: range.current, locateRecord, query, filterText, cursor,
      setCursor, results, pick, observing, focusedReq, enterpriseConsoleUrl, onOpenWorkshop: handleOpenWorkshop, native, highlightedStandaloneId });
    const overviewRows = !local && !whole ? routes(ui, overview) : undefined;
    const selected = nav.selected;
    return h('section', { className: 'wn', lang: language, tabIndex: -1, ref: root, 'data-mp-app': '', 'aria-label': msg('WorkNerve 业务地图'),
      'data-empty-stage': showEnterpriseWelcome ? 'a' : showStageBOnboarding ? 'b' : undefined,
      'data-task-sources': tasks && '',
      'data-scrub': ui.dayCursor === undefined ? undefined : String(ui.dayCursor),
      'data-timeline': !local && !whole && (nav.aligned || nav.inlineRows) ? nav.aligned && records ? 'records' : 'stages' : undefined,
      'data-calendar-sequence': v.snapshot.workCalendar?.sequence,
      'data-today': nav.today, 'data-local-time': nav.clock.time, 'data-evaluation-day': v.today, 'data-version': v.snapshot.version, 'data-digest': v.snapshot.digest, 'data-theme': dark ? 'dark' : 'light',
      'data-depth': c.z, 'data-focus': selected?.req ?? '', 'data-time-scale': c.time, 'data-center': c.x,
      'data-scroll': c.y, 'data-event': c.event ?? '', 'data-task': selected?.task ?? '', 'data-target': c.key,
      'data-viewer': mine?.personId ?? '', 'data-viewer-binding': mine?.binding ?? '',
      'data-filter': c.filter, 'data-work-scope': workScope ?? '', 'data-motion': motion && foreground },
      h('style', null, replayMotion === undefined ? nativeSheet : replayMotion ? replaySheet : stillSheet), primary, renderSceneStrip(h, scenes),
      !hideEmptyMapChrome && summaryStrip(ui, scope, highlight, focus, phone ? () => toggle('digest') : undefined),
      h('div', { className: 'wn-content' + (local || whole ? ' exploring' : '') },
        !hideEmptyMapChrome && h('i', { 'data-rail-size': '', 'aria-hidden': true }),
        !hideEmptyMapChrome && indexOpen && !timeline && (local || whole ? phaseRail(ui, () => toggle('index'), () => setIndex(false))
          : dayIndex(ui, () => setIndex(false), activeFilter?.[1] ?? '', false, () => toggle('index'), overviewRows?.placed)),
        h('div', { className: 'wn-chart' }, !hideEmptyMapChrome && ruler,
      h('div', { className: 'wn-plane', 'data-plane': '', ref: plane, onScrollCapture: readPosition },
        h('canvas', { ref: canvas, 'aria-hidden': true }),
        !hideEmptyMapChrome && !detail && !menu && inspectTime(ui),
        !hideEmptyMapChrome && timeline && timelineLayer(ui, overviewRows?.slots),
        !hideEmptyMapChrome && (local ? explore(ui, local, () => toggle('links')) : whole ? lifecycle(ui, whole) : overviewRows?.buttons),
        !hideEmptyMapChrome && !local && !whole && !isDefaultArrangement(arrangement) && h('div', {
          className: 'wn-arrangement-bar', role: 'status', 'data-arrangement-bar': ''
        },
          h('span', { className: 'wn-arrangement-dot', 'aria-hidden': true }),
          h('span', { className: 'wn-arrangement-label' },
            (language === 'en' ? 'Layout · ' : '动态排布 · ') + describeArrangement(arrangement, language)
            + (appliedArrangement.matchedCount < appliedArrangement.totalCount
              ? (language === 'en' ? ` (${appliedArrangement.matchedCount}/${appliedArrangement.totalCount})` : `（${appliedArrangement.matchedCount}/${appliedArrangement.totalCount} 项）`)
              : '')),
          h('button', {
            type: 'button', className: 'wn-arrangement-reset', 'data-arrangement-reset': '',
            onClick: () => applyArrangement(DEFAULT_ARRANGEMENT)
          }, language === 'en' ? 'Reset skeleton ×' : '恢复默认骨架 ×')),
        !hideEmptyMapChrome && !phone && !local && !whole && !timeline && !nav.inlineRows && toolbar,
        !hideEmptyMapChrome && !local && !whole && traceKey(ui),
        !hideEmptyMapChrome && minimap,
        !hideEmptyMapChrome && compareBar(ui, overview, !!detail),
        !hideEmptyMapChrome && omni.bar,
        !hideEmptyMapChrome && !detail && !menu && !(timeline || nav.inlineRows || local || whole) && preview(ui, tip),
        !hideEmptyMapChrome && scoped && h('div', { className: 'wn-pinch-return', 'aria-hidden': true },
          icon(h, 'map', 17), h('span', null, msg('继续捏拢返回上一级')), h('b', null, msg('松开返回上一级'))),
        showEnterpriseWelcome
          ? h('div', { className: 'wn-welcome', 'data-enterprise-welcome': '' },
              h('div', {
                className: 'wn-status wn-welcome-inner',
                role: 'region',
                'aria-label': msg('等待企业连接就绪')
              },
                h('div', { className: 'wn-welcome-head' },
                  h('span', { className: 'wn-welcome-tag' }, msg('尚未配置企业连接')),
                  h('h2', null, msg('等待企业连接就绪'))),
                h('p', { className: 'wn-welcome-lead' },
                  msg('工作台用于日常跟踪需求与风险；进入专属「Adapter 工作坊」工作区后，直接用自然语言接入或改造平台即可。')),
                workshopPluginActive === false &&
                  h('p', {
                    className: 'wn-welcome-guide',
                    'data-workshop-plugin-inactive': ''
                  }, msg('尚未启用工作坊插件（请在 DSH 插件中启用 @worknerve/dsh-workshop-plugin）')),
                h('div', { className: 'wn-welcome-actions' },
                  workshopPluginActive !== false && (() => {
                    const hasWorkflowResume = Boolean(
                      workshopWorkflow?.hasProgress && workshopWorkflow.stage !== 'COMPLETED'
                    );
                    const ctaLabel = hasWorkflowResume && workshopWorkflow
                      ? (language === 'en'
                          ? `Resume Adapter Setup (Step ${workshopWorkflow.stepNumber}/${workshopWorkflow.totalSteps})`
                          : `继续 Adapter 初始化（步骤 ${workshopWorkflow.stepNumber}/${workshopWorkflow.totalSteps}）`)
                      : msg('接入数据源');
                    return h('button', {
                      type: 'button',
                      className: 'wn-primary wn-welcome-cta',
                      'data-open-workshop-panel': '',
                      'data-start-workshop-chat': '',
                      ...(hasWorkflowResume && workshopWorkflow ? { 'data-workshop-resume-stage': workshopWorkflow.stage } : {}),
                      onClick: () => handleOpenWorkshopPanel()
                    }, ctaLabel);
                  })(),
                  handleOpenConnectionDrawer && h('button', {
                    type: 'button',
                    className: 'wn-welcome-secondary',
                    'data-open-workshop-status': '',
                    onClick: handleOpenConnectionDrawer
                  }, msg('已有团队连接包？查看连接')))))
          : showStageBOnboarding
            ? h('div', { className: 'wn-welcome', 'data-stage-b-welcome': '' },
                h(StageBLoginCard, {
                  workshopPluginActive,
                  onOpenDrawer: handleOpenConnectionDrawer,
                  onSyncCompleted: onStageBSyncCompleted,
                  onViewerIdentityChanged
                }))
            : showEnterprisePending
              ? h('div', { className: 'wn-status', role: 'status', 'data-enterprise-empty-pending': '' },
                  msg('正在同步企业数据…'))
              : !scoped && !nav.visible.length && h('div', { className: 'wn-status', role: 'status' },
                  msg(workScope ? '这个工作视角下没有任务。' : '当前筛选没有需求'))))),
      !hideEmptyMapChrome && omni.panel,
      !hideEmptyMapChrome && legend, detail && inspector(ui, detail, previous, close,
        details.length > 1 ? msg('返回上个对象') : fromRecords ? msg('返回') + term(headings[summary.kind]) : undefined, visit,
        matchQuery ? { index: docIndex, count: docCount, step: stepMatch } : undefined),
      omni.overlay,
      menu && h('div', { className: 'wn-shade', onClick: close }), popover,
      failure && h('div', { role: 'alert', className: 'wn-failure' }, failure),
      // Mounted in the app root so its coordinates match the intent engine and
      // it floats above header, explore and drawers. Rich map cards stay hidden
      // while a detail or menu is open; compact `[data-tip]` hints still show.
      layerPreview(ui, lensTip, !!(detail || menu)),
      workshopOverlay,
      h('div', { role: 'status', className: 'wn-sr' }, updating ? syncNote : blocked ? sourceNote : taskWarning ?? arrival));
  }
  return function Surface(props: Props) {
    const { view: sourceView, lifetime } = props;
    const { choice, language } = useLanguage(React);
    const [zone, setZone] = React.useState(sourceView.displayZone);
    const localView = React.useRef<{ source: View; view: View } | null>(null);
    if (localView.current?.source !== sourceView || localView.current.view.displayZone !== zone || localView.current.view.language !== language) {
      localView.current = { source: sourceView, view: sourceView.displayZone === zone && sourceView.language === language
        ? sourceView : project(sourceView.snapshot, sourceView.viewer, zone) };
    }
    const v = localView.current.view;
    const mergedLayersRef = React.useRef<{ dyn?: readonly NextGenMapLayer[]; merged: readonly NextGenMapLayer[] }>({
      dyn: props.dynamicLayers,
      merged: props.dynamicLayers && props.dynamicLayers.length > 0 ? [...customLayers, ...props.dynamicLayers] : customLayers
    });
    if (mergedLayersRef.current.dyn !== props.dynamicLayers) {
      mergedLayersRef.current = {
        dyn: props.dynamicLayers,
        merged: props.dynamicLayers && props.dynamicLayers.length > 0 ? [...customLayers, ...props.dynamicLayers] : customLayers
      };
    }
    const effectiveCustomLayers = mergedLayersRef.current.merged;
    const owner = React.useRef<WorkspaceSessionManager | null>(null);
    if (!owner.current || owner.current.status === 'disposed') {
      owner.current = createWorkspaceSessionManager(v, effectiveCustomLayers, lifetime);
    }
    const manager = owner.current;
    React.useSyncExternalStore(manager.subscribe, manager.getSnapshot);
    const lastLayersRef = React.useRef<readonly NextGenMapLayer[]>(effectiveCustomLayers);
    React.useEffect(() => {
      if (lastLayersRef.current !== effectiveCustomLayers) {
        lastLayersRef.current = effectiveCustomLayers;
        manager.setCustomLayers(effectiveCustomLayers, true);
      }
    }, [manager, effectiveCustomLayers]);
    // StrictMode replays effect cleanup and setup without re-rendering, so the
    // terminal dispose waits one task: a remount cancels it, a real unmount
    // lets it run. When viewerKey changes or revocation occurs, MapApp/viewClient
    // already cleared rowGroupCache synchronously before any replacement Surface
    // rendered, so dispose immediately without deferred setTimeout cache-wiping.
    const mountedViewerKeyRef = React.useRef(
      props.viewerKey ?? (sourceView.viewer ? `${sourceView.viewer.binding}:${sourceView.viewer.personId}` : 'anon')
    );
    const disposeTimer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    React.useEffect(() => {
      clearTimeout(disposeTimer.current);
      disposeTimer.current = undefined;
      return () => {
        const activeRef = props.activeViewerKeyRef;
        const viewerSwitched = Boolean(activeRef && activeRef.current !== mountedViewerKeyRef.current);
        if (viewerSwitched || !props.canRemember()) {
          if (!activeRef?.current) clearRowGroupCache();
          manager.dispose();
          return;
        }
        disposeTimer.current = setTimeout(() => { disposeTimer.current = undefined; clearRowGroupCache(); manager.dispose(); }, 0);
      };
    }, [manager]);
    const pending = React.useRef<{ unread: Set<string>; fresh: Reading[] } | null>(null);
    const [temporary, setUnread] = React.useState<Set<string>>(new Set());
    const first = manager.active;
    if (first?.camera && first.camera.view !== v) {
      const beforeView = first.camera.view;
      const before = first.camera.world.today.readings;
      const wasEmptyInitial = before.all.length === 0
        || (beforeView.rows.length === 0
          && beforeView.snapshot.requirements.length === 0
          && (beforeView.snapshot.standaloneTasks?.length ?? 0) === 0
          && (beforeView.snapshot.documents?.length ?? 0) === 0);
      if (manager.replace(v, false) === 'done' && manager.active?.camera) {
        const after = manager.active.camera.world.today.readings;
        if (wasEmptyInitial) {
          // First-Sync Silent Baseline ("历史不伪实时"):
          // Transitioning from an empty initial snapshot (or Stage B -> Stage C)
          // into the first populated snapshot establishes a calm silent baseline
          // rather than triggering an unread / breathing burst.
          pending.current = null;
        } else if (before.all !== after.all) {
          pending.current = changesSince(before, after, temporary);
        }
      }
    }
    const session = manager.active;
    if (manager.status !== 'ready' || !session || session.status !== 'ready') {
      // Revoked: no business fact text may stay behind in module memory.
      clearRowGroupCache();
      return null;
    }
    return h(ReadySurface, { ...props, v, session, manager, choice, language, setZone, pending, temporary, setUnread });
  };
}
