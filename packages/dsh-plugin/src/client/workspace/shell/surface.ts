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
import { keepWindow, listOpener, rememberList, type ListPlace, type ListTrip, type ReaderPosition } from '../session/listReturn.ts';
import { createRecordWindow, type RecordPosition } from '../session/recordWindow.ts';
import { headings, summaryStrip } from '../map/overviewSummary.ts';
import { signalStyles } from '../styles/signalStyles.ts';
import { readingStyles } from '../styles/readingStyles.ts';
import { portraitStyles } from '../styles/portraitStyles.ts';
import { indexStyles } from '../styles/indexStyles.ts';
import { inspectTime, timelineLayer } from '../map/timeline.ts';
import { timelineStyles } from '../styles/timelineStyles.ts';
import type { AskMapSetupCard, NextGenMapLayer } from '@worknerve/contracts/nextgen';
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
import { createSetupTargetCard, type ApplyCandidateResult } from './SetupTargetCard.ts';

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
  onDismissWorkshop?: () => void;
  onStartWorkshopChat?: () => void;
  onEscalateWorkshopChat?: () => void;
  onSetupApplied?: (result: ApplyCandidateResult) => void;
  externalPromptSignal?: ExternalPromptSignal;
  workshopInstalled?: boolean;
  workshopPluginActive?: boolean;
  workshopOverlay?: unknown;
  adapterBadge?: AdapterTriggerBadge;
}

export function createSurface(React: WorkbenchReact, theme?: ThemeBridge, native?: import('../session/native.ts').NativeUI,
  customLayers: readonly NextGenMapLayer[] = []) {
  const h = React.createElement;
  const LanguagePicker = createLanguagePicker(React);
  const RecordWindow = createRecordWindow(React);
  const useOmniBar = createOmniBar(React);
  const SetupTargetCard = createSetupTargetCard(React);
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
  function ReadySurface({ view: _sourceView, lifetime: _lifetime, v, session, manager, choice, language, setZone, pending, temporary, setUnread, replay, control: send, canRemember, pendingAction, refreshing, schedule, failure, seen, markSeen, enterpriseConsoleUrl, onOpenWorkshop, onDismissWorkshop, onStartWorkshopChat, onEscalateWorkshopChat, onSetupApplied, externalPromptSignal, workshopInstalled, workshopPluginActive, workshopOverlay, adapterBadge }: ReadyProps) {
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
    const [arrival, announce] = React.useState('');
    const [attentionMode, setAttentionModeState] = React.useState<AttentionMode>('bell');
    const [gravityFactors, setGravityFactorsState] = React.useState<readonly GravityFactor[]>(DEFAULT_GRAVITY_FACTORS);
    const [pinnedFocusReq, setPinnedFocusReq] = React.useState<string | undefined>(undefined);
    const [dockedReader, setDockedReader] = React.useState(true);
    const [omniFocusSignal, setOmniFocusSignal] = React.useState(0);
    const [highlightedStandaloneId, setHighlightedStandaloneId] = React.useState<string | undefined>(undefined);
    const [welcomeQuery, setWelcomeQuery] = React.useState('');
    const [welcomeAsking, setWelcomeAsking] = React.useState(false);
    const [welcomeReply, setWelcomeReply] = React.useState<{ answer: string; setupCard?: AskMapSetupCard } | null>(null);
    const [welcomeError, setWelcomeError] = React.useState<string | null>(null);
    const welcomeInputRef = React.useRef<HTMLInputElement | null>(null);
    const welcomeAbortRef = React.useRef<AbortController | null>(null);
    const lastWelcomeSignalRef = React.useRef(0);
    const showEnterpriseWelcome = Boolean(enterpriseConsoleUrl)
      && workshopInstalled === false
      && v.snapshot.requirements.length === 0
      && (v.snapshot.standaloneTasks?.length ?? 0) === 0;
    const showOmniBar = !replay && Boolean(enterpriseConsoleUrl || native) && !showEnterpriseWelcome && !nav.handset;
    const focusOmniBar = () => {
      if (menu) menuSet(null);
      setOmniFocusSignal(n => n + 1);
    };
    const runWelcomeAsk = async (promptText: string) => {
      const q = promptText.trim();
      if (!q) return;
      if (workshopOverlay) onDismissWorkshop?.();
      welcomeAbortRef.current?.abort();
      const ac = new AbortController();
      welcomeAbortRef.current = ac;
      setWelcomeAsking(true);
      setWelcomeError(null);
      try {
        const res = await fetch('/__worknerve_next/ask-map', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Control': '1' },
          cache: 'no-store',
          signal: ac.signal,
          body: JSON.stringify({
            prompt: q,
            locale: language === 'en' ? 'en' : 'zh',
            ...(native?.listWorkspaces ? { workspaces: native.listWorkspaces() } : {})
          })
        });
        if (ac.signal.aborted) return;
        const body = res.ok ? await res.json().catch(() => null) : null;
        if (ac.signal.aborted) return;
        const card = body && body.setupCard && typeof body.setupCard === 'object' && typeof body.setupCard.kind === 'string'
          ? (body.setupCard as AskMapSetupCard)
          : undefined;
        if (body && (typeof body.answer === 'string' || card)) {
          setWelcomeReply({
            answer: typeof body.answer === 'string' ? body.answer.trim() : '',
            ...(card ? { setupCard: card } : {})
          });
          setWelcomeQuery('');
        } else {
          setWelcomeError(msg('接入方案准备失败，请重试或查看连接。'));
        }
      } catch {
        if (!ac.signal.aborted) {
          setWelcomeError(msg('接入方案准备失败，请重试或查看连接。'));
        }
      } finally {
        if (!ac.signal.aborted) {
          setWelcomeAsking(false);
        }
      }
    };
    React.useEffect(() => {
      if (!showEnterpriseWelcome) {
        welcomeAbortRef.current?.abort();
      }
      return () => { welcomeAbortRef.current?.abort(); };
    }, [showEnterpriseWelcome]);
    React.useEffect(() => {
      if (!showEnterpriseWelcome || !externalPromptSignal || externalPromptSignal.id <= 0) return;
      if (lastWelcomeSignalRef.current === externalPromptSignal.id) return;
      lastWelcomeSignalRef.current = externalPromptSignal.id;
      const nextPrompt = externalPromptSignal.prompt?.trim() ?? '';
      if (nextPrompt && externalPromptSignal.autoRun) {
        void runWelcomeAsk(nextPrompt);
      } else if (typeof externalPromptSignal.prompt === 'string') {
        setWelcomeQuery(externalPromptSignal.prompt);
      }
      requestAnimationFrame(() => welcomeInputRef.current?.focus());
    }, [showEnterpriseWelcome, externalPromptSignal]);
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
    const ui: UI = { h, v, nav, dayCursor: nav.aligned && !records && !nav.moving && !menu && !details.length ? dayCursor : undefined, records, toggleRecords: () => setRecords(b => !b), native: v.viewer?.nativeSession ? native : undefined,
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
    const { flush, readPosition } = useScenePersistence(React, { manager, session, root, v, replay, canRemember, context });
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
      toggleCompare: session.compare, hideTip: () => showTip(null),
      ...(showOmniBar ? { onFocusOmni: focusOmniBar } : {}) });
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
    const omni = useOmniBar({
      v,
      search: (q: string) => session.search(q),
      focusedReq,
      language,
      native,
      searchMenuOpen: menu === 'search',
      popoverOpen: menu !== null,
      rightLaneBlocked: Boolean(workshopOverlay) || details.length > 0,
      hidden: !showOmniBar,
      focusSignal: omniFocusSignal,
      externalPromptSignal: !showEnterpriseWelcome ? externalPromptSignal : undefined,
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
      onEscalateWorkshop: workshopPluginActive !== false ? (onEscalateWorkshopChat ?? onStartWorkshopChat) : undefined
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
      ...(showOmniBar ? { onFocusOmni: focusOmniBar, omniCapsule: omni.capsule } : {}),
      ...(showEnterpriseWelcome ? { hideSearch: true } : {}) });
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
      summaryStrip(ui, scope, highlight, focus, phone ? () => toggle('digest') : undefined),
      h('div', { className: 'wn-content' + (local || whole ? ' exploring' : '') },
        timeline && h('i', { 'data-rail-size': '', 'aria-hidden': true }),
        indexOpen && !timeline && (local || whole ? phaseRail(ui, () => toggle('index'), () => setIndex(false))
          : dayIndex(ui, () => setIndex(false), activeFilter?.[1] ?? '', false, () => toggle('index'), overviewRows?.placed)),
        h('div', { className: 'wn-chart' }, ruler,
      h('div', { className: 'wn-plane', 'data-plane': '', ref: plane, onScrollCapture: readPosition },
        h('canvas', { ref: canvas, 'aria-hidden': true }),
        !detail && !menu && inspectTime(ui),
        timeline && timelineLayer(ui, overviewRows?.slots),
        local ? explore(ui, local, () => toggle('links')) : whole ? lifecycle(ui, whole) : overviewRows?.buttons,
        !phone && !local && !whole && !timeline && !nav.inlineRows && toolbar, !local && !whole && traceKey(ui), minimap,
        compareBar(ui, overview, !!detail),
        !detail && !menu && !(timeline || nav.inlineRows || local || whole) && preview(ui, tip),
        scoped && h('div', { className: 'wn-pinch-return', 'aria-hidden': true },
          icon(h, 'map', 17), h('span', null, msg('继续捏拢返回上一级')), h('b', null, msg('松开返回上一级'))),
        showEnterpriseWelcome
          ? h('div', { className: 'wn-welcome', 'data-enterprise-welcome': '' },
              h('div', {
                className: 'wn-status wn-welcome-inner',
                role: 'region',
                'aria-label': msg('接入你的企业研发空间')
              },
                h('div', { className: 'wn-welcome-head' },
                  h('b', null, 'WorkNerve'),
                  h('h2', null, msg('接入你的企业研发空间'))),
                h('ol', { className: 'wn-welcome-steps', 'data-welcome-steps': '' },
                  h('li', null, msg('1. 扫描或输入平台地址')),
                  h('li', null, msg('2. 一键确认启用')),
                  h('li', null, msg('3. 后台自动同步，地图即刻呈现'))),
                workshopPluginActive === false &&
                  (!welcomeReply?.setupCard || welcomeReply.setupCard.kind !== 'workshop-disabled') &&
                  h('p', {
                    className: 'wn-welcome-guide',
                    'data-workshop-plugin-inactive': ''
                  }, msg('尚未启用工作坊插件（请在 DSH 插件中启用 @worknerve/dsh-workshop-plugin）')),
                h('div', {
                  className: 'wn-ask-capsule wn-welcome-composer' + (welcomeQuery.trim() ? ' has-query' : ''),
                  'data-welcome-composer': '',
                  onClick: (e: MouseEvent) => {
                    if (e.target === e.currentTarget) welcomeInputRef.current?.focus();
                  }
                },
                  h('span', { className: 'wn-ask-icon', 'aria-hidden': true }, icon(h, 'agent', 15)),
                  h('input', {
                    ref: welcomeInputRef,
                    type: 'text',
                    className: 'wn-ask-input',
                    'data-welcome-ask-input': '',
                    value: welcomeQuery,
                    disabled: welcomeAsking,
                    placeholder: msg('粘贴公司平台地址（如 GitLab / Jenkins / 需求门户），或描述你想接入的系统，回车立即开始…'),
                    'aria-label': msg('接入你的企业研发空间'),
                    onChange: (e: { target: HTMLInputElement }) => {
                      setWelcomeQuery(e.target.value);
                      if (welcomeError) setWelcomeError(null);
                    },
                    onKeyDown: (e: KeyboardEvent) => {
                      if (e.key === 'Enter' && !e.isComposing && welcomeQuery.trim()) {
                        e.preventDefault();
                        void runWelcomeAsk(welcomeQuery);
                      }
                    }
                  }),
                  welcomeQuery && h('button', {
                    type: 'button',
                    className: 'wn-ask-clear',
                    'aria-label': msg('清空'),
                    onClick: () => { setWelcomeQuery(''); welcomeInputRef.current?.focus(); }
                  }, icon(h, 'close', 12)),
                  h('button', {
                    type: 'button',
                    className: 'wn-ask-send active',
                    disabled: welcomeAsking || !welcomeQuery.trim(),
                    'data-welcome-ask-send': '',
                    'aria-label': msg('发送提问'),
                    onClick: () => void runWelcomeAsk(welcomeQuery)
                  }, icon(h, 'arrow', 13))),
                h('div', { className: 'wn-welcome-chips', 'data-welcome-chips': '' },
                  h('button', {
                    type: 'button',
                    className: 'wn-welcome-chip',
                    disabled: welcomeAsking,
                    'data-welcome-chip': 'scan-local',
                    onClick: () => void runWelcomeAsk('扫描本机已登录平台')
                  }, msg('扫描本机已登录平台')),
                  h('button', {
                    type: 'button',
                    className: 'wn-welcome-chip',
                    disabled: welcomeAsking,
                    'data-welcome-chip': 'starter-template',
                    ...(workshopPluginActive !== false ? { 'data-start-workshop-chat': '' } : {}),
                    onClick: () => void runWelcomeAsk('试用基础企业模板')
                  }, msg('试用基础企业模板')),
                  handleOpenWorkshop && h('button', {
                    type: 'button',
                    className: 'wn-welcome-chip subtle',
                    'data-open-workshop-status': '',
                    onClick: handleOpenWorkshop
                  }, msg('已有团队连接包？查看连接'))),
                welcomeAsking && h('div', {
                  className: 'wn-welcome-loading',
                  role: 'status',
                  'data-welcome-loading': ''
                }, msg('正在探测与准备连接方案…')),
                welcomeError && h('div', {
                  className: 'wn-setup-error',
                  role: 'alert',
                  'data-welcome-error': ''
                }, welcomeError),
                !welcomeAsking && welcomeReply && h('div', {
                  className: 'wn-welcome-result',
                  'data-welcome-result': ''
                },
                  welcomeReply.answer &&
                    (!welcomeReply.setupCard || welcomeReply.answer !== welcomeReply.setupCard.headline) &&
                    h('p', {
                      className: 'wn-welcome-answer',
                      'data-welcome-answer': ''
                    }, welcomeReply.answer),
                  welcomeReply.setupCard && h(SetupTargetCard, {
                    setupCard: welcomeReply.setupCard,
                    onApplied: (result: ApplyCandidateResult) => {
                      setWelcomeReply(null);
                      onSetupApplied?.(result);
                    },
                    onOpenConnections: handleOpenWorkshop,
                    onEscalate: workshopPluginActive !== false ? onEscalateWorkshopChat : undefined
                  }))))
          : !scoped && !nav.visible.length && h('div', { className: 'wn-status', role: 'status' },
              msg(workScope ? '这个工作视角下没有任务。' : '当前筛选没有需求'))))),
      legend, detail && inspector(ui, detail, previous, close,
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
    // lets it run. Revocation by lifetime stays synchronous in the manager.
    const disposeTimer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    React.useEffect(() => {
      clearTimeout(disposeTimer.current);
      disposeTimer.current = undefined;
      return () => {
        disposeTimer.current = setTimeout(() => { disposeTimer.current = undefined; clearRowGroupCache(); manager.dispose(); }, 0);
      };
    }, [manager]);
    const pending = React.useRef<{ unread: Set<string>; fresh: Reading[] } | null>(null);
    const [temporary, setUnread] = React.useState<Set<string>>(new Set());
    const first = manager.active;
    if (first?.camera && first.camera.view !== v) {
      const before = first.camera.world.today.readings;
      if (manager.replace(v, false) === 'done' && manager.active?.camera && before.all !== manager.active.camera.world.today.readings.all)
        pending.current = changesSince(before, manager.active.camera.world.today.readings, temporary);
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
