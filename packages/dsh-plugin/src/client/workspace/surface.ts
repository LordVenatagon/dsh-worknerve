import { createLanguagePicker } from './languagePicker.ts';
import { msg, term, useLanguage } from './locale.ts';
import { bindMapInput } from './mapInput.ts';
import { stageChoices } from './stageMarks.ts';
import { recordChoices } from './track.ts';
import type { ZoomAxis } from './viewport.ts';
import { useColorScheme } from './colorScheme.ts';
import { watchClock } from './calendarReference.ts';
import { personalPanel } from './personalPanel.ts';
import type { ThemeBridge, WorkbenchReact } from '../atlas/WorkbenchApp.ts';
import { lifecycle } from './lifecycle.ts';
import { focusSpotlight } from './focusSpotlight.ts';
import { explore, phaseRail } from './explore.ts';
import { exploreStyles } from './exploreStyles.ts';
import { dayIndex } from './dayIndex.ts';
import { choiceFor, type Spotlight } from './attention.ts';
import { CameraDriver } from './camera.ts';
import { cameraHost } from './cameraHost.ts';
import { day, md, project, kinds, keyOf, neighbors, type Filter, type View, type Target } from './data.ts';
import { projection, type Node as Landmark } from './geometry.ts';
import { draw, colors } from './network.ts';
import { traceInfo } from './connections.ts';
import { calendar, routes } from './routes.ts';
import type { ScheduleHealth, WorkspaceCommand } from './viewClient.ts';
import { control, icon, type UI } from './ui.ts';
import { countDocumentMatches, inspector } from './inspector.ts';
import { preview, traceKey, type Preview } from './wayfinding.ts';
import { canCompare, compareBar, compareStyles } from './compare.ts';
import { personalWork, type MineItem } from './personal.ts';
import { bindReading, observation, readingIdentity, loadScene, saveScene, type Scene } from './scene.ts';
import { reducedQuery, styles, stylesForMotion } from './styles.ts';
import { calendarScope, changesSince, type Reading, type Summary } from './signals.ts';
import { trackAttention } from './attentionMotion.ts';
import { activityAnchor, keepWindow, listOpener, onCameraReturn, readerButton, rememberList, rememberReader, restoreList,
  type ListPlace, type ListTrip, type ReaderPosition, type ReaderTrigger, type ReaderTrip } from './listReturn.ts';
import { createRecordWindow, type RecordPosition } from './recordWindow.ts';
import { calendarConnection } from './workCalendar.ts';
import { activityScope, headings, summaryList, summaryStrip } from './overviewSummary.ts';
import { signalStyles } from './signalStyles.ts';
import { readingStyles } from './readingStyles.ts';
import { portraitStyles } from './portraitStyles.ts';
import { indexStyles } from './indexStyles.ts';
import { inspectTime, timelineLayer } from './timeline.ts';
import { timelineStyles } from './timelineStyles.ts';
import type { NextGenMapLayer } from '@worknerve/contracts/nextgen';
import { composeLayers, indexLayers, type FactSet, type LayerIndex, type LayerSelection } from './layerModel.ts';
import { layerMenu, layerList } from './layerView.ts';
import { layerStyles } from './layerStyles.ts';
import { bindLayerIntent, layerIntentStyles, layerPreview, type LayerTip } from './layerIntent.ts';

// The public demo uses its own switch for both CSS and camera motion.
// Native panels keep the OS preference and the separate reminder switch.
const sheet = (base: string, full: string) => base + exploreStyles + compareStyles
  + signalStyles(full) + readingStyles(full) + portraitStyles + indexStyles + timelineStyles + layerStyles + layerIntentStyles;
const nativeSheet = sheet(styles, '(prefers-reduced-motion: no-preference)');
const replaySheet = sheet(stylesForMotion('not all'), 'all');
const stillSheet = sheet(stylesForMotion('all'), 'not all');

interface Props {
  view: View;
  // A public replay starts at an object in the supplied view, never at a
  // previous tab bookmark. The DSH client does not set this option.
  replay?: { destination?: Target; sourceNote?: string; onFocusChange?: (id: string) => void };
  control: (action: Exclude<WorkspaceCommand, 'grant'>) => void;
  canRemember: () => boolean;
  markSeen?: (receipt: string) => void;
  seen?: ReadonlySet<string>;
  pendingAction: WorkspaceCommand | null;
  refreshing: boolean;
  schedule?: ScheduleHealth;
  failure: string;
}
type Menu = 'overlays' | 'layerItems' | 'records' | 'stages' | 'tools' | 'digest' | 'index' | 'layers' | 'traces' | 'search' | 'data' | 'help' | 'links' | 'updates' | 'mine' | null;

function markTerms(h: any, text: string, query: string) {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
    .sort((a, b) => b.length - a.length);
  if (!terms.length) return text;
  const escaped = terms.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return text.split(new RegExp('(' + escaped + ')', 'gi'))
    .map((part, i) => i % 2 ? h('mark', { key: i }, part) : part);
}

export function createSurface(React: WorkbenchReact, theme?: ThemeBridge, native?: import('./native.ts').NativeUI,
  customLayers: readonly NextGenMapLayer[] = []) {
  const h = React.createElement;
  const LanguagePicker = createLanguagePicker(React);
  const RecordWindow = createRecordWindow(React);
  const layout = React.useLayoutEffect ?? React.useEffect;
  return function Surface({ view: sourceView, replay, control: send, canRemember, pendingAction, refreshing, schedule, failure, seen, markSeen }: Props) {
    const root = React.useRef<HTMLElement | null>(null);
    const plane = React.useRef<HTMLElement | null>(null);
    const canvas = React.useRef<HTMLCanvasElement | null>(null);
    const [, redraw] = React.useState(0);
    const { choice, language } = useLanguage(React);
    const [zone, setZone] = React.useState(sourceView.displayZone);
    const localView = React.useRef<{ source: View; view: View } | null>(null);
    if (localView.current?.source !== sourceView || localView.current.view.displayZone !== zone || localView.current.view.language !== language) {
      localView.current = { source: sourceView, view: sourceView.displayZone === zone && sourceView.language === language
        ? sourceView : project(sourceView.snapshot, sourceView.viewer, zone) };
    }
    const v = localView.current.view;
    const driver = React.useRef<CameraDriver | null>(null);
    const nav = driver.current ??= new CameraDriver(v, () => redraw(n => n + 1));
    React.useEffect(() => watchClock(time => {
      setZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
      nav.setClock(time);
    }), [nav]);
    const { dark, switchTheme } = useColorScheme(React, theme);
    const [zoomAxis, setZoomAxis] = React.useState<ZoomAxis>('both');
    const [indexOpen, setIndex] = React.useState(true);
    const [pins, keep] = React.useState(new Map<string, Target>());
    const [pairing, setCompared] = React.useState<Target[]>([]);
    // Rebind before this frame draws. Never paint an old index against a new schedule.
    const fixed = nav.view === v ? pins : new Map([...pins].flatMap(([req, t]) => {
      const current = v.req.has(req) && observation(v, t);
      return current ? [[req, current] as const] : [];
    }));
    const compared = nav.view === v ? pairing : pairing.flatMap(t => observation(v, t) ?? []);
    const [dayCursor, setDayCursor] = React.useState<number | undefined>(undefined);
    const [expandedRecords, setRecords] = React.useState(false);
    const records = expandedRecords && !nav.inlineRows;
    nav.indexOpen = indexOpen || !records;
    const [enabled, setEnabled] = React.useState<LayerSelection>(null);
    const [bundle, setBundle] = React.useState<FactSet | null>(null);
    const layerIndex = React.useRef<{ view: View; index: LayerIndex } | null>(null);
    const [hot, hover] = React.useState<string | null>(null);
    const [tip, showTip] = React.useState<Preview | null>(null);
    const [lensTip, showLensTip] = React.useState<LayerTip | null>(null);
    const [recordGroup, setRecordGroup] = React.useState<{ task: string; keys: string[] } | null>(null);
    const [stageIds, setStageIds] = React.useState<string[]>([]);
    const [menu, menuSet] = React.useState<Menu>(null);
    const [mineReq, setMineReq] = React.useState<string | undefined>(undefined);
    const [query, filterText] = React.useState('');
    const [cursor, setCursor] = React.useState(0);
    const [details, inspect] = React.useState<Target[]>([]);
    const [acknowledged, setAcknowledged] = React.useState<string[]>([]);
    const origin = React.useRef<HTMLElement | null>(null);
    const [live, mark] = React.useState(new Set<string>());
    const [summary, choose] = React.useState<Summary>({ kind: 'activity' });
    // Return paths belong to this mounted, authorized view only.
    const range = React.useRef<RecordPosition>({});
    const fromRecords = React.useRef<ListTrip | undefined>(undefined);
    const resume = React.useRef<(trip: ListTrip) => void>(() => {});
    const fromMine = React.useRef<ListPlace | undefined>(undefined);
    const returning = React.useRef<ListPlace | undefined>(undefined);
    const [temporary, setUnread] = React.useState<Set<string>>(new Set());
    const [highlight, highlightBatch] = React.useState<string[]>([]);
    const [playing, play] = React.useState(false);
    const playingVersion = React.useRef(0);
    const syncing = refreshing || pendingAction === 'next' || !!pendingAction?.startsWith('task-');
    const [slow, setSlow] = React.useState(false);
    React.useEffect(() => {
      if (!syncing) { setSlow(false); return; }
      const timer = window.setTimeout(() => setSlow(true), 600);
      return () => clearTimeout(timer);
    }, [syncing]);
    const updating = syncing && slow;
    const clock = v.snapshot.outlook?.clock;
    const review = v.snapshot.scheduleReview;
    const reviewedRequirement = review && v.snapshot.requirements.find(r => r.id === 'R-101');
    const reviewedChange = reviewedRequirement?.changes.at(-1);
    const reviewLabel = review && {
      available: msg('核对改期'), pending: msg('交付待核'), quarantined: msg('已隔离'), approved: msg('已隔离'),
      restored: msg('已纠偏'), resuming: msg('复验中'), verified: msg('已复验')
    }[review.phase];
    const blocked = review?.phase === 'pending' || !!schedule && schedule !== 'current' && schedule !== 'connecting';
    const tests = v.snapshot.testSources;
    const tasks = v.snapshot.taskSources;
    const taskWarning = tasks?.some(s => s.state === 'unavailable') ? msg('任务源断连')
      : tasks?.some(s => s.coverage === 'missing') ? msg('任务暂缺')
      : tasks?.some(s => s.coverage === 'withdrawn') ? msg('归属已撤回') : undefined;
    const sourceNote = tasks ? msg('需求第 ') + v.snapshot.sourceRevision + msg(' 版。两个任务来源可以分别更新。')
      : tests ? tests.map(source => source.source + (source.state === 'current' ? msg(' 已观察至 ') : msg(' 断连，最后观察于 '))
      + v.time(source.observedAt)).join('。') : review ? {
      available: (reviewedChange?.basis ? msg('R-101 改期依据为“') + reviewedChange.basis.label + '”。' : '') +
        msg('如验收日被当成交付日，请报告这条改期。'),
      pending: msg('R-101 交付待核。') + (review.reported ? msg('已收到你的报告。') : '') +
        (review.diagnostic ? msg('来源字段异常已记录。') : '') + msg('当前仅显示上次记录，请勿据此安排交付。'),
      quarantined: msg('错误排期已隔离。'), approved: msg('错误排期已隔离。'),
      restored: msg('已修正第 7 版的日期解释。') +
        (reviewedRequirement ? msg('交付日仍为 ') + reviewedRequirement.currentPlan + '。' : '') + msg('等待恢复读取。'),
      resuming: msg('已恢复读取，正在核对第 8 版改期。'),
      verified: msg('已复验第 8 版。') + (reviewedChange
        ? msg('R-101 正式交付从 ') + reviewedChange.prior + msg(' 改到 ') + reviewedChange.next + '。' : '')
    }[review.phase] : schedule && {
      connecting: msg('正在核对 R-101 的两页来源，暂时显示上次确认的计划。'),
      current: replay?.sourceNote ?? (clock === 'trial' ? msg('R-101 改期由独立合成来源自动送达。跨日演练在两次改期后暂停来源更新。')
        : msg('R-101 改期和交付物由独立合成来源自动送达。其他需求保留原计划。')),
      gap: msg('R-101 缺少中间版本，正在补读。当前显示上次确认的计划和交付物。'),
      invalid: msg('R-101 来源内容不一致，正在重试。仍显示上次确认的计划。'),
      unavailable: msg('R-101 暂时连不上来源，正在重试。仍显示上次确认的计划。')
    }[schedule];
    const syncNote = refreshing ? msg('正在更新，仍显示上次数据。') : msg('正在确认来源更新，请勿重复操作。');
    const waiting = pendingAction !== null || refreshing;
    const [motion, allowMotion] = React.useState(true);
    const [foreground, setForeground] = React.useState(true);
    const replayMotion = replay ? motion : undefined;
    layout(() => {
      if (replayMotion !== undefined) {
        nav.reduceMotion = !replayMotion;
        return;
      }
      const media = matchMedia(reducedQuery);
      const sync = () => { nav.reduceMotion = media.matches; };
      sync();
      media.addEventListener('change', sync);
      return () => media.removeEventListener('change', sync);
    }, [nav, replayMotion]);
    const simulate = () => {
      if (menu === 'data') close();
      if (playing) { play(false); return; }
      if (waiting || v.snapshot.sourceRevision >= 4 || !canRemember()) return;
      playingVersion.current = v.snapshot.version;
      play(true);
      send('next');
    };
    React.useEffect(() => {
      const visibility = () => {
        const visible = document.visibilityState === 'visible' && !!root.current?.getClientRects().length;
        setForeground(visible);
        if (!visible) { mark(new Set()); play(false); }
      };
      const untrack = trackAttention(root.current!);
      const observer = new IntersectionObserver(visibility);
      if (root.current) observer.observe(root.current);
      document.addEventListener('visibilitychange', visibility);
      return () => { untrack(); observer.disconnect(); document.removeEventListener('visibilitychange', visibility); };
    }, []);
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
    const [arrival, announce] = React.useState('');
    const pending = React.useRef<{ unread: Set<string>; fresh: Reading[] } | null>(null);
    const detailsRef = React.useRef<Target[]>([]);
    const memory = React.useRef(new Map<string, Target[]>());
    const selection = React.useRef(nav.c.key);
    const sceneReady = React.useRef(false);
    const saveTimer = React.useRef(0);
    const comparedRef = React.useRef(compared); comparedRef.current = compared;
    const fixedRef = React.useRef(fixed); fixedRef.current = fixed;
    const ackRef = React.useRef(acknowledged); ackRef.current = acknowledged;
    const viewRef = React.useRef(v); viewRef.current = v;
    // The camera selection is the single source of truth for what the reader
    // is looking at. Each open detail stack is remembered per selected place
    // so moving along a dependency or returning restores the matching object
    // instead of leaving another task's or event's Inspector on screen.
    const resolveReading = (t: Target) => {
      const current = bindReading(v, t);
      return current && v.places.has(keyOf(current)) ? current : undefined;
    };
    const commit = (items: Target[]) => {
      const next = items.flatMap(t => resolveReading(t) ?? []);
      detailsRef.current = next;
      inspect(next);
      const at = nav.c.key;
      if (at) memory.current.set(at, next);
    };
    // Never project old business objects with a new disclosure scope. Update
    // the world before building any labels and reconcile the open object by ID.
    if (nav.view !== v) {
      const before = nav.world.today.readings;
      nav.reconcile(v);
      if (before.all !== nav.world.today.readings.all)
        pending.current = changesSince(before, nav.world.today.readings, temporary);
    }
    const receipts = new Map((v.snapshot.unread ?? []).filter(n => !seen?.has(n.receipt))
      .map(n => [keyOf(n), n.receipt]));
    const unread = v.snapshot.unread
      ? new Set([...receipts.keys()].flatMap(key => nav.world.today.readings.byTarget.get(key)?.map(r => r.key) ?? []))
      : temporary;
    layout(() => {
      const el = root.current!, board = plane.current!;
      nav.host = cameraHost(el, nav);
      const unbind = bindMapInput(nav, el, board);
      const unbindIntent = bindLayerIntent(board, nav, showLensTip);
      // The native sidebar keeps focus after opening a panel. Move it once
      // so the first map shortcut works without intercepting other DSH tabs.
      if (el.getClientRects().length) el.focus({ preventScroll: true });
      const observer = new ResizeObserver(() => nav.resize({ width: board.clientWidth, height: board.clientHeight }));
      observer.observe(board);
      nav.resize({ width: board.clientWidth, height: board.clientHeight });
      const hoverEvents = new AbortController();
      const options = { signal: hoverEvents.signal };
      let timer = 0;
      const hide = () => { clearTimeout(timer); showTip(null); };
      const peek = (e: PointerEvent) => {
        hide();
        if (e.pointerType !== 'mouse' || e.buttons) return;
        if (nav.overviewHover && !nav.moving) {
          const row = (e.target as HTMLElement).closest<HTMLElement>('[data-overview-row]')?.dataset.overviewRow;
          const hit = (e.target as HTMLElement).closest<HTMLElement>('[data-place]')?.dataset.place;
          hover(row ?? hit ?? nav.requirementAt(e.clientY - board.getBoundingClientRect().top) ?? null);
          return;
        }
        if (board.closest('[data-timeline=stages]')) return;
        const el = (e.target as HTMLElement).closest<HTMLElement>('[data-hint]');
        const key = el?.dataset.place;
        if (!key || !el || el.dataset.go || (!el.dataset.pin && !el.dataset.change)) return;
        const rect = board.getBoundingClientRect();
        const lens = nav.c;
        timer = window.setTimeout(() => {
          if (nav.c === lens && el.isConnected) showTip({
            key, x: e.clientX - rect.left, y: e.clientY - rect.top, lens
          });
        }, 580);
      };
      board.addEventListener('pointermove', peek, options);
      board.addEventListener('pointerleave', () => hover(null), options);
      board.addEventListener('focusin', e => {
        if (!nav.overviewHover) return;
        const place = (e.target as HTMLElement).closest<HTMLElement>('[data-place]')?.dataset.place;
        if (place) hover(place);
      }, options);
      for (const event of ['pointerleave', 'pointerdown', 'wheel', 'keydown']) board.addEventListener(event, hide, options);
      return () => {
        clearTimeout(timer);
        hoverEvents.abort();
        unbindIntent();
        unbind();
        nav.stop();
        nav.host = undefined;
        observer.disconnect();
      };
    }, []);
    layout(() => {
      const batch = pending.current;
      if (!batch) return;
      pending.current = null;
      if (!v.snapshot.unread) setUnread(batch.unread);
      const arrivals = v.snapshot.unread ? batch.fresh.filter(a => unread.has(a.key)) : batch.fresh;
      highlightBatch(arrivals.slice().sort((a, b) => b.priority - a.priority).map(r => r.key));
      const visible = document.visibilityState === 'visible' && root.current?.getClientRects().length;
      const ids = visible ? arrivals.flatMap(a => [a.req, a.target.id,
        a.target.kind === 'event' ? v.events.get(a.target.id)?.objectId ?? a.target.id : a.target.id]) : [];
      mark(new Set(ids));
      announce(arrivals.slice(0, 4).map(a => a.req + ' ' + a.title + ' ' + a.detail).join('。'));
      if (detailsRef.current.length) commit(detailsRef.current);
      if (fixed !== pins) keep(fixed);
      if (compared !== pairing) setCompared(compared);
      const timer = window.setTimeout(() => mark(new Set()), 3600);
      return () => clearTimeout(timer);
    }, [v]);
    const selectionKey = nav.c.key;
    layout(() => {
      const prior = selection.current;
      if (prior === selectionKey) return;
      hover(null);
      selection.current = selectionKey;
      if (!detailsRef.current.length) return;
      if (!selectionKey) { commit([]); return; }
      const saved = memory.current.get(selectionKey);
      if (saved?.length) { commit(saved); return; }
      const node = nav.selected;
      // Tasks are the working units shown in a stage map. A phase or
      // requirement view is not auto-expanded over the map; a stale Inspector
      // simply closes so the next click opens the object actually under focus.
      if (node?.kind === 'task') commit([{ kind: 'task', id: node.id, req: node.req }]);
      else commit([]);
    }, [selectionKey]);
    // Restore the scene last left in this tab after the first layout has
    // measured the map. Only objects still present in this exact authorized
    // workspace/viewer survive; reset/Home still returns to personal default.
    layout(() => {
      if (replay || sceneReady.current) return;
      sceneReady.current = true;
      const saved = loadScene(v);
      if (!saved || !nav.restore({ c: saved.camera, stack: saved.stack, slots: saved.slots })) return;
      selection.current = nav.c.key;
      detailsRef.current = saved.details;
      inspect(saved.details);
      memory.current.clear();
      if (nav.c.key && saved.details.length) memory.current.set(nav.c.key, saved.details);
      setCompared(saved.compare);
      keep(new Map(saved.fixed));
      setAcknowledged(saved.acknowledged);
    }, []);
    const currentScene = (): Scene => ({
      version: 1,
      camera: { ...nav.observation }, slots: nav.world.slots,
      stack: nav.stack.map(bookmark => ({ c: { ...bookmark.c }, ...(bookmark.focus !== undefined ? { focus: bookmark.focus } : {}) })),
      details: detailsRef.current,
      compare: comparedRef.current,
      fixed: [...fixedRef.current.entries()],
      acknowledged: ackRef.current
    });
    const sceneRef = React.useRef(currentScene); sceneRef.current = currentScene;
    const flush = () => {
      if (sceneReady.current && canRemember()) saveScene(viewRef.current, sceneRef.current());
    };
    const queueSave = () => {
      if (!sceneReady.current) return;
      clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(flush, 140);
    };
    // Native scrolling need not redraw the map. It must still update the
    // bookmark if the reader refreshes without making another selection.
    const readPosition = (event: { target: HTMLElement }) => {
      const el = event.target;
      if (!nav.c.key || el.dataset?.workScroll !== nav.c.key || nav.c.scroll === el.scrollTop) return;
      nav.c = { ...nav.c, scroll: el.scrollTop };
      queueSave();
    };
    layout(queueSave, [v, nav.c, compared, fixed, details, acknowledged]);
    layout(() => {
      const away = () => { if (document.visibilityState === 'hidden') flush(); };
      // Host teardown can start before pagehide. Capture the real offset
      // here even when a final native scroll notification is still queued.
      const leaving = () => {
        if (!canRemember()) return;
        const area = root.current?.querySelector<HTMLElement>('[data-work-scroll]');
        if (area && area.dataset.workScroll === nav.c.key && !nav.moving) {
          nav.c = { ...nav.c, scroll: area.scrollTop };
        }
        flush();
      };
      window.addEventListener('beforeunload', leaving);
      window.addEventListener('pagehide', flush);
      document.addEventListener('visibilitychange', away);
      return () => {
        clearTimeout(saveTimer.current);
        flush();
        window.removeEventListener('beforeunload', leaving);
        window.removeEventListener('pagehide', flush);
        document.removeEventListener('visibilitychange', away);
      };
    }, []);

    const close = () => {
      fromRecords.current = undefined;
      fromMine.current = undefined;
      range.current = {};
      menuSet(null);
      commit([]);
      const focus = origin.current;
      const req = menu === 'mine' ? mineReq : undefined;
      requestAnimationFrame(() => listOpener(root.current, focus, req)?.focus({ preventScroll: true }));
    };
    const toggle = (name: Menu, req?: string) => {
      setMineReq(name === 'mine' ? req : undefined);
      if (name === menu) return close();
      nav.stop();
      showTip(null);
      if (!details.length && !menu) origin.current = document.activeElement as HTMLElement;
      commit([]);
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
      const place = rememberList(root.current, bindReading(v, t), locating);
      if (!place) return;
      if (menu === 'mine') return { menu, place, req: mineReq };
      return { menu, place, summary, source: fromMine.current, window: { ...range.current } };
    };
    resume.current = trip => {
      const { place } = trip;
      const record = place.target && resolveReading(place.target);
      const target = record?.revision === 'changed' ? undefined : record;
      returning.current = { ...place, target };
      if (trip.menu === 'updates') {
        fromMine.current = trip.source;
        range.current = { ...trip.window, anchor: target?.id };
        choose(trip.summary);
      } else {
        fromMine.current = undefined;
        range.current = {};
        setMineReq(trip.req);
      }
      fromRecords.current = undefined;
      commit([]);
      menuSet(trip.menu);
    };
    const open = (t: Target) => {
      if (!details.length) fromRecords.current = listOrigin(t);
      viewRecord(t);
      showTip(null);
      if (!details.length && !menu) origin.current = document.activeElement as HTMLElement;
      if (t.kind === 'event' && nav.local?.branch && v.events.get(t.id)?.objectId === nav.local.branch.id)
        nav.pickRecord(nav.local.branch.id, t.id);
      menuSet(null);
      commit([...detailsRef.current.slice(-15), { kind: t.kind, id: t.id, req: t.req, cluster: t.cluster,
        ...(t.recommendedFrom ? { recommendedFrom: t.recommendedFrom } : {}),
        ...(t.match ? { match: t.match } : {}) }]);
    };
    const returnTarget = React.useRef<ReaderTrigger | undefined>(undefined);
    // Keep references, reading progress and the list of origin only while
    // this authorized view is mounted. Revalidate the path on every return.
    const offsets = React.useRef(new Map<number, ReaderPosition>());
    const resumeReader = React.useRef<(trip: ReaderTrip) => void>(() => {});
    resumeReader.current = trip => {
      selection.current = nav.c.key;
      offsets.current = trip.offsets;
      fromRecords.current = trip.list;
      returnTarget.current = trip.trigger;
      commit(trip.path);
      if (!detailsRef.current.length && trip.list) resume.current(trip.list);
    };
    const readerReturn = (trigger: ReaderTrigger) => onCameraReturn(resumeReader,
      rememberReader(detailsRef.current, offsets.current, fromRecords.current, trigger));
    const previous = () => {
      if (detailsRef.current.length > 1) {
        returnTarget.current = { object: detailsRef.current.at(-1)!.id };
        commit(detailsRef.current.slice(0, -1));
        return;
      }
      if (details.length && fromRecords.current) return resume.current(fromRecords.current);
      if (menu === 'updates' && fromMine.current) return resume.current({ menu: 'mine', place: fromMine.current });
      if (menu || details.length) return close();
      if (nav.c.key || nav.stack.length) nav.back();
    };
    const person = nav.c.trace?.kind === 'person' ? nav.c.trace.id : undefined;
    const mine = personalWork(v, new Set(acknowledged));
    const marks = new Map(nav.world.today.marksFor(person));
    for (const [req, target] of fixed) {
      const place = v.places.get(keyOf(target));
      const route = nav.world.byId.get(req);
      if (!place || !route || (place.req !== req && !route.row.docs.includes(place.id))) continue;
      const auto = nav.world.today.marks.get(req);
      const base = choiceFor(auto, target.id);
      const type = target.kind === 'document' ? v.documents.get(target.id)?.kind : '';
      const name = type === 'design' ? msg('设计文档') : type === 'brief' ? msg('需求说明') : term(kinds[target.kind]);
      const mark: Spotlight = { target, label: base?.label ?? name, fixed: true, task: base?.task,
        anchor: route.row.current?.id ?? req, reason: msg('你已将它保留在这条路线，关闭地图后恢复自动推荐。') };
      marks.set(req, mark);
    }
    const goMineItem = (item: MineItem) => {
      showTip(null); menuSet(null); commit([]);
      const node = nav.nodes.get(item.id);
      const origin = listOrigin({ kind: 'task', id: item.id, req: item.reqId });
      if (node) nav.go(node, true, undefined, onCameraReturn(resume, origin));
    };
    const local = nav.local;
    const whole = nav.whole;
    const scoped = !!local || !!whole;
    const activeAxis = scoped ? 'time' : zoomAxis;
    const atFrame = scoped && nav.atFrame;
    const zoomOut = atFrame ? msg('返回上一级') : msg('拉远');
    if (local) {
      const mark = focusSpotlight(v, local.stage.source, local.branch?.source);
      if (mark) marks.set(local.route.row.r.id, mark);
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
    const locateRecord = (t: Target, when: number) => {
      const position = range.current;
      const keepList = keepWindow(summary, position);
      const source = keepList ? listOrigin(t, true) : undefined;
      close();
      nav.locate(when, t.req, t, onCameraReturn(resume, source));
    };
    if (layerIndex.current?.view !== v) {
      layerIndex.current = { view: v, index: indexLayers(v, nav.world.today.readings.byReq, customLayers) };
    }
    const c = nav.c;
    const visibleIds = new Set(nav.visible.filter(route => !c.trace || traceInfo(nav, route.row)).map(route => route.row.r.id));
    if (scoped) visibleIds.add((local?.route ?? whole!).row.r.id);
    const layers = composeLayers(layerIndex.current.index, visibleIds, enabled);
    if (enabled) for (const [req, mark] of marks) {
      const selected = layers.spotlight(req, mark);
      if (selected) marks.set(req, selected);
      else marks.delete(req);
    }
    const ui: UI = { h, v, nav, dayCursor: nav.aligned && !records && !nav.moving && !menu && !details.length ? dayCursor : undefined, records, toggleRecords: () => setRecords(b => !b), native: v.viewer?.nativeSession ? native : undefined,
      layers: { ...layers, choosing: menu === 'overlays', choose: () => toggle('overlays'), select: setEnabled,
        inspect: set => { setBundle(set); toggle('layerItems'); }, visit: target => visit(target) },
      nextTestSample: tests && !schedule && v.viewer?.nativeSession && v.snapshot.sourceRevision < 4
        ? { pending: waiting || playing, advance: () => send('next') } : undefined,
      syncNote: updating ? syncNote : blocked ? sourceNote : undefined, hot, hover, open, live, marks, unread, summary: showSummary, pinned: fixed, mine, goTask: goMineItem,
      locateTime: (target, when) => {
        const onReturn = readerReturn({ action: target.anchor ?? 'actual' });
        close();
        nav.locate(when, target.req, target, onReturn);
      },
      chooseRecord: (task, keys) => { setRecordGroup({ task, keys }); toggle('records'); },
      chooseStage: keys => { setStageIds(keys); toggle('stages'); },
      showMine: req => toggle('mine', req),
      compare: compared,
      acknowledged: new Set(acknowledged),
      toggleAcknowledged: id => setAcknowledged(old => old.includes(id) ? old.filter(x => x !== id) : [...old, id]),
      toggleCompare: t => setCompared(old => old.some(o => keyOf(o) === keyOf(t))
        ? old.filter(o => keyOf(o) !== keyOf(t))
        : old.concat(observation(v, t) ?? [])),
      clearCompare: () => setCompared([]),
      read: m => open(m.alternative ? { ...m.target, cluster: m.alternative.map(choice => choice.target) } : m.target),
      fix: (req, t) => keep(old => {
        const next = new Map(old);
        const current = t && observation(v, { ...t, req });
        if (current) next.set(req, current);
        else next.delete(req);
        return next;
      }),
      trace: (kind, id) => {
      commit([]); menuSet(null); nav.trace({ kind, id });
    } };
    const row = nav.row;
    const selected = nav.selected;
    layout(() => {
      // Selecting a dated round is a read only once its own record is
      // visible. Opening a group, panning or merely scrolling is not.
      const id = nav.c.event;
      if (!id || nav.moving || !local?.branch || !foreground || details.length) return;
      const record = root.current?.querySelector<HTMLElement>('[data-record="' + CSS.escape(id) + '"]');
      if (!record) return;
      const watcher = new IntersectionObserver(items => {
        if (items.some(i => i.isIntersecting) && nav.c.event === id && canRemember()) {
          watcher.disconnect();
          viewRecord({ kind: 'event', id });
        }
      }, { threshold: .5 });
      watcher.observe(record);
      return () => watcher.disconnect();
    }, [nav.c.event, nav.moving, local?.branch?.key, foreground, details, v]);
    // Land on the original event, even if a later update changes the number
    // of runs. Restore the reader's actual scroll offset on a return visit.
    // During a return the destination is already in the camera while the
    // outgoing phase is still on screen. Wait for the actual reader to mount.
    const readingKey = local?.branch?.key ?? local?.stage.key ?? whole?.title.key;
    const wasReading = React.useRef<{ id: string; top: number } | null>(null);
    layout(() => {
      const scroll = root.current?.querySelector<HTMLElement>('[data-work-scroll]');
      if (!scroll || scroll.dataset.workScroll !== selectionKey || nav.dock.slide) return;
      const id = nav.c.event;
      const record = id && scroll.querySelector<HTMLElement>('[data-record="' + CSS.escape(id) + '"]');
      if (!record) {
        // Each new phase has its own keyed scroll area, already at zero.
        // Assigning scrollTop during its first frame forces a layout flush.
        if (nav.c.scroll || wasReading.current) scroll.scrollTop = nav.c.scroll ?? 0;
        wasReading.current = null;
        return;
      }
      const visible = scroll.getBoundingClientRect();
      const hiddenBy = root.current?.querySelector('.wn-compare')?.getBoundingClientRect().top ?? visible.bottom;
      const space = Math.min(visible.bottom, hiddenBy) - visible.top;
      const top = record.getBoundingClientRect().top - visible.top + scroll.scrollTop;
      const before = wasReading.current;
      if (nav.c.scroll == null) {
        const bottom = top + record.offsetHeight;
        if (top < scroll.scrollTop + 6 || bottom > scroll.scrollTop + space - Math.min(100, space * .2)) {
          scroll.scrollTop = Math.max(0, top - (space - record.offsetHeight) * .55);
        }
      } else if (before?.id === id) {
        scroll.scrollTop = nav.c.scroll + top - before.top;
      } else scroll.scrollTop = nav.c.scroll;
      nav.c = { ...nav.c, scroll: scroll.scrollTop };
      wasReading.current = { id, top };
      const from = nav.takeTickOrigin();
      const dot = record.querySelector('i');
      if (!from || !dot || nav.reduceMotion) return;
      const at = dot.getBoundingClientRect();
      const dx = from.x - (at.left + at.width / 2);
      const dy = from.y - (at.top + at.height / 2);
      // Follow the same event as its horizontal marker folds into the journal.
      const motion = dot.animate([
        { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(1.22) rotate(45deg)' },
        { transform: 'translate(' + dx * .22 + 'px,' + dy * .82 + 'px) scale(1.3) rotate(15deg)', offset: .45 },
        { transform: 'translate(0px,0px)' }
      ], { duration: 360, easing: 'cubic-bezier(.2,.7,.25,1)' });
      return () => motion.cancel();
    }, [readingKey, selectionKey, nav.c.event, nav.dock.slide === 0, nav.d.width, v, compared.length]);
    const pr = projection(nav.lens, nav.d);
    const { px } = pr;
    layout(() => {
      if (canvas.current) draw(canvas.current, nav, dark, hot, records, !!enabled);
    });
    const focus = local?.route.row ?? whole?.row;
    const summaryCache = React.useRef<{ v: View; query: string; scope: ReturnType<typeof calendarScope> } | null>(null);
    const queryKey = JSON.stringify([c.filter, c.trace?.kind, c.trace?.id, focus?.r.id]);
    if (summaryCache.current?.v !== v || summaryCache.current.query !== queryKey) {
      const rows = focus ? [focus] : nav.visible.filter(r => !c.trace || traceInfo(nav, r.row)).map(r => r.row);
      summaryCache.current = { v, query: queryKey, scope: calendarScope(rows, nav.world.today.readings) };
    }
    const scope = summaryCache.current.scope;
    const ruler = calendar(ui, scope, setDayCursor);
    const changes = new Set([...unread].flatMap(k => nav.world.today.readings.byKey.get(k)?.req ?? []));
    const allActivity = menu === 'updates' && summary.kind === 'activity' && !summary.req
      ? calendarScope(v.rows, nav.world.today.readings) : scope;
    const results = menu === 'search' ? v.search(query) : [];
    const pick = results[cursor];
    const observing = pick && compared.some(t => keyOf(t) === keyOf(pick));
    const visit = (t: Target & { snippet?: string }) => {
      const req = t.req ?? (t.kind === 'requirement' ? t.id : null);
      const task = t.kind === 'event' && v.events.get(t.id)?.objectId;
      if (task && nav.followEvent(task, t.id, readerReturn({ event: t.id }))) {
        commit([]);
        menuSet(null);
      } else if (req && ['phase', 'task', 'requirement'].includes(t.kind)) {
        const onReturn = readerReturn({ action: 'place' }) ?? onCameraReturn(resume, listOrigin(t));
        commit([]);
        menuSet(null);
        const node = nav.find(t);
        if (node) nav.go(node, true, undefined, onReturn);
      } else open(t.kind === 'document' && t.snippet ? { ...t, match: query } : t);
    };
    layout(() => {
      const target = replay?.destination;
      if (target && v.places.has(keyOf(target))) visit(target);
    }, [replay?.destination]);
    layout(() => {
      replay?.onFocusChange?.(c.event || c.key);
    }, [replay?.onFocusChange, c.event, c.key]);
    layout(() => {
      const destination = native?.destination();
      if (!destination || !v.viewer?.nativeSession) return;
      const { kind, id, requirementId: req } = destination;
      const p = v.places.get(kind + '/' + id);
      if (p && (kind === 'requirement' ? id : p.req) === req) {
        visit({ kind, id, req });
        commit([{ kind, id, req }]);
      }
    }, []);
    const detail = details.flatMap(t => resolveReading(t) ?? []).at(-1);
    const reading = detail?.kind === 'document' && (!detail.cluster || detail.cluster.every(t => t.kind === 'document'));
    const pageKey = detail && readingIdentity(detail);
    const level = details.length;
    const saved = offsets.current.get(level);
    const position: ReaderPosition = saved && saved.key === pageKey ? saved : { key: pageKey ?? '', top: 0, index: 0, seek: true };
    const matchQuery = detail?.kind === 'document' && detail.revision !== 'changed' ? detail.match ?? '' : '';
    const docCount = matchQuery ? countDocumentMatches(v.documents.get(detail!.id)?.text ?? '', matchQuery) : 0;
    const docIndex = docCount > 0 ? ((position.index % docCount) + docCount) % docCount : 0;
    const stepMatch = (delta: number) => {
      position.index += delta;
      position.seek = true;
      redraw(n => n + 1);
    };
    layout(() => {
      for (const k of offsets.current.keys()) if (k > level) offsets.current.delete(k);
      if (!pageKey) { offsets.current.clear(); return; }
      const area = root.current?.querySelector<HTMLElement>('#mp-inspector .wn-reading');
      if (!area) return;
      offsets.current.set(level, position);
      const proof = area.querySelector<HTMLDetailsElement>('.wn-record[data-chosen=true] details');
      if (proof) proof.open = !!position.proofOpen;
      // A fresh recommendation can shorten the footer of an older edition.
      // Keep its current line in view even when the natural scroll range shrinks.
      const paper = area.querySelector<HTMLElement>('.wn-paper');
      if (paper && position.top > 0) paper.style.minHeight = (area.clientHeight + position.top) + 'px';
      // Only a new search result or an explicit step should seek a match.
      // Coming back restores the paragraph, even if the reader scrolled on.
      const hit = position.seek && matchQuery && (area.querySelector('.wn-doc mark.active') ?? area.querySelector('.wn-doc mark'));
      if (hit) hit.scrollIntoView({ block: 'center', inline: 'nearest' });
      else {
        area.scrollTop = position.top;
        const anchor = position.anchor;
        const row = anchor && readerButton(area, anchor.trigger);
        if (row) area.scrollTop += row.getBoundingClientRect().top - area.getBoundingClientRect().top - anchor.offset;
      }
      position.seek = false;
      const activity = detail?.kind === 'activity';
      const remember = () => {
        position.top = area.scrollTop;
        if (activity) position.anchor = activityAnchor(area);
      };
      const expanded = () => { position.proofOpen = proof?.open; };
      remember();
      area.addEventListener('scroll', remember, { passive: true });
      if (activity) area.addEventListener('focusin', remember);
      proof?.addEventListener('toggle', expanded);
      return () => {
        expanded();
        area.removeEventListener('scroll', remember);
        if (activity) area.removeEventListener('focusin', remember);
        proof?.removeEventListener('toggle', expanded);
      };
    }, [pageKey, level, position.index, v]);
    layout(() => {
      const sheet = root.current;
      if (!sheet || !reading) return;
      const background = sheet.querySelectorAll<HTMLElement>(':scope > :is(.wn-head,.wn-summary-strip,.wn-content,.wn-legend)');
      for (const el of background) el.inert = true;
      return () => { for (const el of background) el.inert = false; };
    }, [reading]);
    const navKeys = (e: KeyboardEvent) => {
      const key = e.key;
      const picker = (e.target as Element).closest('.wn-language');
      if (picker && (picker.querySelector('[role=menu]') || ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key))) return;
      const input = (e.target as Element).closest('input,textarea,select,[contenteditable]');
      if (input && key !== 'Tab' && menu !== 'search' && !(key === 'Escape' && menu)) return;
      if (key === 'Tab' && (menu || detail)) {
        const options = [...root.current!.querySelectorAll<HTMLElement>('[data-pane] :is(button:enabled,input,select,textarea,summary,[tabindex="0"])')];
        const end = options.at(-1);
        if (e.shiftKey && e.target === options[0]) end?.focus();
        else if (!e.shiftKey && e.target === end) options[0]?.focus();
        else return;
      } else if ((e.ctrlKey || e.metaKey) && key.toLowerCase() === 'k') toggle('search');
      else if (key === 'Escape') { showTip(null); previous(); }
      else if (menu === 'search') {
        if (key === 'ArrowDown' || key === 'ArrowUp') setCursor(i => Math.max(0, Math.min(results.length - 1, i + (key === 'ArrowDown' ? 1 : -1))));
        else if (key === 'Enter' && pick && !e.isComposing && (e.target as HTMLElement).tagName === 'INPUT') {
          if ((e.ctrlKey || e.metaKey) && canCompare(pick.kind)) ui.toggleCompare(pick);
          else visit(pick);
        }
        else return;
      } else if (reading && ['Home', 'End', 'PageDown', 'PageUp', 'ArrowUp', 'ArrowDown', ' '].includes(key)
        && !e.ctrlKey && !e.metaKey && (key !== ' ' || !(e.target as Element).closest('button'))) {
        const area = root.current?.querySelector<HTMLElement>('.wn-reading-space .wn-reading');
        if (area) {
          const step = key.startsWith('Arrow') ? 56 : area.clientHeight * .85;
          area.scrollTop = key === 'Home' ? 0 : key === 'End' ? area.scrollHeight
            : area.scrollTop + (key.endsWith('Up') || (key === ' ' && e.shiftKey) ? -step : step);
        }
      } else if (key === 'Backspace' && !menu) previous();
      // Recenter/fit are map commands: while reading an Inspector they close
      // the reading context and return the map, instead of being ignored.
      else if (detail && !menu && key === 'Home') { showTip(null); commit([]); nav.reset(); }
      else if (detail && !menu && key === '0') { showTip(null); commit([]); nav.fit(); }
      else if (menu || detail || e.ctrlKey || e.metaKey) return;
      else if (key === '/' || key === 'i') toggle('search');
      else if (key === 'f') nav.fit();
      else if (e.altKey && key === 'ArrowLeft') previous();
      else if (key === '?') toggle('help');
      else if (key === '0') nav.fit();
      else if (key === '[' || key === ']') nav.zoom(nav.middle, key === ']' ? 1.25 : .8, 'time');
      else if (key === '+' || key === '=' || key === '-') nav.zoomStep(key === '-' ? .8 : 1.25, activeAxis);
      else if (e.shiftKey && local && (key === 'ArrowLeft' || key === 'ArrowRight')) {
        if (!e.repeat) nav.adjacent(key === 'ArrowLeft' ? -1 : 1);
      }
      else if (key === 'ArrowLeft' || key === 'ArrowRight') nav.pan(px * (key === 'ArrowLeft' ? -3 : 3), 0);
      else if (key === 'ArrowUp' || key === 'ArrowDown') nav.pan(0, (key === 'ArrowUp' ? -1 : 1) * 110);
      else if (key === 'Home') nav.reset();
      else if (key === 'Enter' && e.target === root.current && nav.selected) open(nav.selected);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    const keys = React.useRef(navKeys);
    keys.current = navKeys;
    React.useEffect(() => {
      const el = root.current!;
      const key = (e: KeyboardEvent) => {
        if (!el.isConnected || !el.getClientRects().length || !(e.target instanceof Node)) return;
        if (!el.contains(e.target) && e.target !== document.body) return;
        keys.current(e);
      };
      document.addEventListener('keydown', key, true);
      return () => document.removeEventListener('keydown', key, true);
    }, []);
    layout(() => {
      if (!menu && !detail) return;
      const box = root.current?.querySelector<HTMLElement>('[data-pane]');
      const place = menu && returning.current;
      returning.current = undefined;
      const item = place && box && restoreList(box, place);
      const trigger = detail && box && returnTarget.current && readerButton(box, returnTarget.current);
      returnTarget.current = undefined;
      const input = box?.querySelector<HTMLElement>('input,button');
      (item || trigger || input || box)?.focus({ preventScroll: true });
    }, [menu, detail?.kind, detail?.kind === 'change' ? detail.revision : detail?.id,
      detail?.revision, !!detail?.cluster, details.length]);
    React.useEffect(() => {
      if (menu === 'search') root.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
    }, [cursor, query]);
    const filters: [Filter, string, string][] = [
      ['all', msg('全部需求'), 'map'],
      ['active', msg('进行中'), 'layers'], ['late', msg('超过计划'), 'clock'], ['blocked', msg('有受阻任务'), 'alert'],
      ['changed', msg('有改期'), 'change'], ['completed', msg('已完成'), 'check']
    ];
    const activeFilter = filters.find(f => f[0] === c.filter);
    const [overview, toggleOverview] = React.useState(false);
    const playButton = () => !schedule && !tasks && h('button', { type: 'button', className: 'wn-play', 'data-playing': playing,
      'aria-label': playing ? msg('暂停演示变化') : msg('播放演示变化'), disabled: !playing && (waiting || v.snapshot.sourceRevision >= 4),
      onClick: simulate, title: tests ? msg('逐次查看独立验证、来源断连和同目标复测') : msg('仅推进合成来源，逐次显示改期、设计修订、修复和复测') },
      icon(h, playing ? 'pause' : 'play', 14), playing ? msg('暂停') : msg('演示变化'));
    const phone = nav.handset;
    const connection = h('button', { type: 'button', className: 'wn-sync', onClick: () => toggle('data'),
      'aria-label': msg('合成数据与连接'), 'aria-expanded': menu === 'data', 'aria-busy': syncing, 'data-delayed': updating || blocked || !!taskWarning,
      title: updating ? syncNote : sourceNote || msg('合成数据与连接') },
      phone ? h('span', null, taskWarning ?? reviewLabel ?? (updating ? msg('更新中') : blocked ? msg('重试中') : schedule ? (schedule === 'connecting' ? msg('核对中') : msg('合成源')) : playing ? msg('演示中') : msg('演示'))) : h('i', null),
      !phone && (taskWarning ?? reviewLabel ?? (updating ? msg('正在更新') : blocked ? msg('来源重试中') : schedule ? msg('独立合成源') : msg('合成数据'))), !phone && icon(h, 'chevron-down', 14));
    const hasBack = !!(nav.stack.length || c.key) && !local && !whole;
    const toSession = native && h('button', { type: 'button', 'aria-label': msg('返回会话'),
      'data-exit-workspace': '', onClick: () => { flush(); native.exit(); } }, msg('会话'));
    const phoneHead = phone && h('header', { className: 'wn-head wn-phone-head' },
      toSession,
      hasBack ? h('button', { type: 'button', className: 'wn-phone-title', 'aria-label': msg('返回上个位置'),
          onClick: () => nav.back() }, icon(h, 'chevron-left', 18), msg('返回'))
        : h('button', { type: 'button', className: 'wn-phone-title', onClick: () => toggle('index'),
          'aria-label': msg('展开需求索引'), 'aria-expanded': menu === 'index' },
          language === 'en' ? 'Map' : c.filter === 'active' ? '需求' : activeFilter?.[1] ?? '需求',
          language !== 'en' && c.filter === 'active' && h('span', null, '地图'), icon(h, 'chevron-down', 15)),
      connection,
      h('span', { className: 'wn-fill' }),
      control(h, 'search', msg('搜索'), () => toggle('search')),
      mine && h('button', { type: 'button', 'data-mine-toggle': '', 'aria-expanded': menu === 'mine',
        'aria-label': msg('我的工作：') + mine.name + '，' + mine.current.length + msg(' 项现在'),
        onClick: () => toggle('mine') }, icon(h, 'person', 19), !!mine.current.length && h('b', null, mine.current.length)),
      h('button', { type: 'button', className: 'wn-updated', 'data-pending': unread.size > 0,
        'aria-label': msg('业务动态') + (changes.size ? ' · ' + changes.size + msg(' 条需求 · ') + unread.size + msg(' 条未查看') : ''),
        onClick: () => showSummary({ kind: 'activity' }) },
        icon(h, 'activity', 20), !!unread.size && h('b', null, unread.size)),
      control(h, 'options', msg('地图工具'), () => toggle('tools'), { 'aria-expanded': menu === 'tools' }));
    const primary = phoneHead || h('header', { className: 'wn-head' },
      toSession,
      h('button', { type: 'button', className: 'wn-brand', 'aria-label': msg('WorkNerve 返回当前进度'), onClick: () => nav.reset() },
        h('span', { className: 'wn-logo' }, icon(h, 'map', 21)), h('b', null, 'WorkNerve')),
      h('span', { className: 'wn-separator' }, '/'),
      control(h, 'expand', msg('展开需求索引'), () => {
        if ((root.current?.clientWidth ?? 0) < 960) toggle('index');
        else setIndex(true);
      }, { className: 'wn-ctl wn-expand' + (indexOpen ? ' mobile' : '') }),
      h('button', { type: 'button', className: 'wn-breadcrumb',
        onClick: () => scoped ? nav.returnToMap() : nav.reset() },
        scoped ? msg('返回总览') : msg('业务地图')),
      h('button', { className: 'wn-mode', type: 'button', onClick: () => toggle('layers'), 'aria-expanded': menu === 'layers' },
        icon(h, 'layers'), activeFilter?.[1] ?? msg('全部需求'), h('b', null, nav.visible.length), icon(h, 'chevron-down', 14)),
      c.trace ? h('button', { className: 'wn-mode tracing', type: 'button', onClick: () => nav.trace(null) },
        icon(h, c.trace.kind), v.places.get(keyOf(c.trace))?.title, icon(h, 'close'))
        : h('button', { className: 'wn-mode', type: 'button', onClick: () => toggle('traces') }, icon(h, 'branch'), msg('追踪关系')),
      mine && h('button', { type: 'button', className: 'wn-mode wn-mine-open', 'data-mine-toggle': '',
        'aria-expanded': menu === 'mine', 'aria-label': msg('我的工作：') + mine.name + '，' + mine.current.length + msg(' 项现在'),
        title: msg('查看我的工作并回到我的工作（') + (mine.label ?? msg('查看者身份')) + '：' + mine.name + '）',
        onClick: () => toggle('mine') }, icon(h, 'person'), h('span', { className: 'wn-mine-name' }, mine.name),
        h('span', { className: 'wn-mine-demo' }, msg('演示')), h('span', { className: 'wn-mine-word' }, msg('我的工作')),
        h('b', null, mine.current.length)),
      h('span', { className: 'wn-fill' }),
      h('button', { className: 'wn-search', type: 'button', onClick: () => toggle('search'), 'aria-label': msg('搜索') },
        icon(h, 'search', 18), h('span', null, msg('搜索需求、任务、人员或证据')), h('kbd', null, 'Ctrl K')),
      h('button', { type: 'button', className: 'wn-updated', onClick: () => showSummary({ kind: 'activity' }),
        'aria-label': msg('业务动态') + (changes.size ? ' · ' + changes.size + msg(' 条需求 · ') + unread.size + msg(' 条未查看') : ''),
        title: msg('全部授权范围 · ') + changes.size + msg(' 条需求 · ') + unread.size + msg(' 条未查看'), 'data-pending': changes.size > 0 },
        icon(h, 'activity'), h('span', null, msg('动态')), changes.size > 0 && h('b', null, unread.size,
          h('span', null, msg(' 条未读')))),
      v.snapshot.sourceRevision < 4 && playButton(),
      connection,
      h(LanguagePicker, { choice }),
      control(h, dark ? 'sun' : 'moon', dark ? msg('浅色模式') : msg('深色模式'), switchTheme),
      control(h, 'help', msg('地图操作'), () => toggle('help')));
    const linkedTo = row && selected && (c.z > 1.03 || c.trace);
    const pathButton = (n: Landmark) => h('button', { type: 'button', className: 'wn-crumb', key: n.key,
      title: v.places.get(keyOf(n))?.title, onClick: () => nav.go(n) },
      n.kind === 'requirement' ? n.id : n.kind === 'phase' ? v.phases.get(n.id)?.title : n.id);
    const toolbar = (nav.stack.length || c.key) ? h('div', { className: 'wn-map-tools', 'data-native': '' },
      (nav.stack.length > 0 || c.key) && control(h, 'undo', msg('返回上个位置'), () => nav.back()),
      linkedTo && h('div', { className: 'wn-path' }, pathButton(nav.nodes.get(row.r.id)!),
        c.z > 1.8 && selected.phase && pathButton(nav.nodes.get(selected.phase)!),
        c.z > 3.5 && selected.task && pathButton(nav.nodes.get(selected.task)!),
        h('button', { type: 'button', 'aria-label': msg('关联需求'), onClick: () => toggle('links') }, icon(h, 'link'), msg('关联')),
        selected.kind === 'phase' ? h('button', { type: 'button', onClick: () => open(selected) },
          icon(h, 'task'), v.phases.get(selected.id)?.kind === 'verification' ? msg('测试明细') : msg('分项进度'))
          : h('button', { type: 'button', title: msg('查看当前对象详情'), 'aria-label': msg('查看当前对象详情'),
            onClick: () => open(selected) }, icon(h, 'info', 18), msg('详情')))) : null;
    const { l, r, t, b } = nav.world.bounds;
    const mx = (n: number) => (n - l) / (r - l) * 166;
    const my = (n: number) => (n - t) / (b - t) * 106;
    const start = pr.inverse({ x: 0, y: 0 }), end = pr.inverse({ x: nav.d.width, y: nav.d.height });
    const minimap = overview && h('div', { className: 'wn-minimap', 'data-native': '' },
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
    // A single-column reader occupies the full width, including on tablets.
    const pocket = (nav.host?.width ?? nav.d.width) < 960 || (!!(local || whole) && !indexOpen);
    const axes = !local && !whole && h('select', { className: 'wn-axis', 'aria-label': msg('缩放方式'), value: zoomAxis,
      onChange: (e: Event) => setZoomAxis((e.target as HTMLSelectElement).value as ZoomAxis) },
      h('option', { value: 'both' }, msg('联动缩放')), h('option', { value: 'time' }, msg('时间精度')),
      h('option', { value: 'density' }, msg('行密度')));
    const ratio = (activeAxis === 'density' ? c.z / nav.origin.z
      : c.z * c.time / (nav.origin.z * nav.origin.time)).toFixed(2) + '×';
    const zoom = h('div', { className: 'wn-zoom', 'data-native': '' },
      control(h, 'plus', msg('拉近'), () => nav.zoomStep(1.5, activeAxis)),
      control(h, 'minus', zoomOut, () => nav.zoomStep(1 / 1.5, activeAxis)),
      control(h, 'fit', msg('查看全部范围'), () => nav.fit()),
      control(h, 'today', msg('回到今天'), () => nav.reset()),
      control(h, 'map', msg('全景导航'), () => toggleOverview(!overview), { 'aria-pressed': overview }));
    const localClockButton = h('button', { type: 'button', className: 'wn-local-clock', 'data-now': '',
      title: msg('定位现在 · ') + v.displayZone, 'aria-label': msg('定位现在'), onClick: () => nav.now() }, nav.clock.time);
    const gestures = scoped ? msg('Ctrl + 滚轮 ↓ 或 Esc 逐级返回') : msg('滚轮浏览　Ctrl + 滚轮缩放　Esc 返回');
    const timeline = nav.aligned && !records && !whole && !local;
    const legend = phone ? null : pocket ? h('footer', { className: 'wn-legend wn-mobile-legend' },
      h('button', { type: 'button', onClick: () => toggle('help') }, icon(h, 'help', 15), msg('操作')),
      nav.inlineRows && !!nav.stack.length && control(h, 'undo', msg('返回上个位置'), () => nav.back()),
      localClockButton, axes, zoom, h('output', { 'aria-live': 'off' }, ratio))
      : h('footer', { className: 'wn-legend' },
      zoom, axes, h('output', { 'aria-live': 'off' }, ratio), localClockButton,
      timeline && !!nav.stack.length && control(h, 'undo', msg('返回上个位置'), () => nav.back()),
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
      h('button', { type: 'button', className: 'wn-gestures', title: gestures, 'aria-label': gestures,
        onClick: () => toggle('help') }, icon(h, 'help', 15), h('span', null, gestures)));
    const mapTool = (glyph: string, label: string, caption: string, run: () => void, pressed?: boolean) =>
      h('button', { type: 'button', 'aria-label': label, 'aria-pressed': pressed,
        onClick: () => { close(); run(); } }, icon(h, glyph, 20), caption);
    function popover() {
      if (!menu) return null;
      if (menu === 'index') return h('section', { role: 'dialog', 'aria-label': msg('需求索引'), 'data-pane': '',
        className: 'wn-pop pop-index' }, dayIndex(ui, close, activeFilter?.[1] ?? '', true));
      const title = { overlays: msg('图层'), layerItems: msg('图层内容'), records: msg('选择记录'), stages: msg('选择阶段'), tools: msg('地图工具'), digest: msg('完整汇总'), data: msg('合成数据'), help: msg('地图操作'), search: msg('查找业务对象'), updates: term(headings[summary.kind]),
        links: msg('关联需求'), layers: msg('观察范围'), traces: msg('沿关系探索'), mine: msg('我的工作') }[menu];
      return h('section', { role: 'dialog', 'aria-label': title, 'data-native': '', 'data-pane': '',
        className: 'wn-pop pop-' + menu },
        menu !== 'search' && h('div', { className: 'wn-pop-title' },
          menu === 'updates' && fromMine.current && control(h, 'chevron-left', msg('返回我的工作'), previous),
          (menu === 'updates' && activityScope(ui, summary)) || h('b', null, title), control(h, 'close', msg('关闭'), close)),
        menu === 'overlays' && layerMenu(ui),
        menu === 'layerItems' && bundle && layerList(ui, bundle),
        menu === 'records' && recordGroup && recordChoices(ui, recordGroup, close),
        menu === 'stages' && stageChoices(ui, stageIds, close),
        menu === 'digest' && summaryStrip(ui, scope, highlight, focus),
        menu === 'digest' && focus && marks.get(focus.r.id) && h('div', { className: 'wn-menu' },
          h('button', { type: 'button', onClick: () => { const mark = marks.get(focus.r.id); if (mark) ui.read(mark); } },
            icon(h, 'bookmark'), marks.get(focus.r.id)?.label, icon(h, 'chevron-right', 14))),
        menu === 'tools' && h('div', { className: 'wn-menu wn-phone-menu' },
          scoped && h('button', { type: 'button', onClick: () => { close(); nav.returnToMap(); } }, icon(h, 'map'), msg('返回总览')),
          h('button', { type: 'button', onClick: () => toggle('index') }, icon(h, 'expand'), msg('需求索引'), h('b', null, nav.visible.length)),
          h('button', { type: 'button', onClick: () => toggle('layers') }, icon(h, 'layers'), msg('观察范围'), h('b', null, activeFilter?.[1])),
          axes, h('div', { className: 'wn-tool-row' },
            mapTool('minus', zoomOut, zoomOut, () => nav.zoomStep(1 / 1.5, activeAxis)),
            mapTool('plus', msg('拉近'), msg('拉近'), () => nav.zoomStep(1.5, activeAxis)),
            mapTool('fit', msg('查看全部范围'), msg('看全图'), () => nav.fit()),
            mapTool('map', msg('全景导航'), msg('小地图'), () => toggleOverview(!overview), overview)),
          h(LanguagePicker, { choice, inline: true }),
          h('button', { type: 'button', onClick: () => toggle('digest') }, icon(h, 'flag'), msg('完整汇总')),
          h('button', { type: 'button', onClick: () => {
            if (c.trace) { close(); nav.trace(null); } else toggle('traces');
          } }, icon(h, 'branch'), c.trace ? msg('退出关系追踪') : msg('追踪关系')),
          h('button', { type: 'button', onClick: () => { close(); nav.reset(); } }, icon(h, 'today'), msg('回到今天')),
          h('button', { type: 'button', 'data-now': '', onClick: () => { close(); nav.now(); } }, icon(h, 'today'), msg('定位现在'), h('b', null, nav.clock.time)),
          h('button', { type: 'button', onClick: () => { close(); nav.locate(day(v.today)); } }, icon(h, 'today'), (language === 'en' ? 'View reference day ' : '定位' + v.todayLabel + ' ') + md(v.today)),
          h('button', { type: 'button', onClick: switchTheme }, icon(h, dark ? 'sun' : 'moon'), dark ? msg('浅色模式') : msg('深色模式')),
          h('button', { type: 'button', onClick: () => toggle('help') }, icon(h, 'help'), msg('地图操作'))),
        menu === 'layers' && h('div', { className: 'wn-menu' },
          filters.map(([filter, label, glyph]) => h('button', { type: 'button', key: filter, 'data-filter': filter,
            'aria-pressed': c.filter === filter, onClick: () => { close(); nav.filter(filter); } }, icon(h, glyph),
            label, h('b', null, v.filtered(filter).length))),
          h('h3', null, msg('定位需求')), nav.visible.map(({ row: o }) => h('button', { type: 'button', key: o.r.id,
            onClick: () => visit({ kind: 'requirement', id: o.r.id }) }, o.r.id, ' ', o.r.title))),
        menu === 'traces' && h('div', { className: 'wn-menu' },
          h('h3', null, msg('人员参与和任务归属')),
          [...v.people.values()].map(p => h('button', { type: 'button', key: p.id, 'data-person': p.id,
            onClick: () => ui.trace('person', p.id) }, icon(h, 'person'), p.name, h('small', null, p.title))),
          h('h3', null, msg('系统和上下游')),
          [...v.systems.values()].map(s => h('button', { type: 'button', key: s.id, 'data-system': s.id,
            onClick: () => ui.trace('system', s.id) }, icon(h, 'system'), s.name))),
        menu === 'mine' && personalPanel(ui, mineReq, () => setMineReq(undefined),
          () => { close(); nav.reset(); }),
        menu === 'links' && row && h('div', { className: 'wn-menu' },
          h('h3', null, row.r.id + ' · ' + row.r.title),
          neighbors(v, row).map(({ row: o, links }) => h('button', { type: 'button', key: o.r.id, 'data-mp-neighbor': o.r.id,
            onClick: () => visit({ kind: 'requirement', id: o.r.id }) },
            h('span', null, o.r.id, ' ', o.r.title, h('small', null, links.join(' / '))), icon(h, 'chevron-right')))),
        menu === 'data' && h('div', { className: 'wn-info wn-connection' },
          h('strong', null, schedule || tasks ? msg('独立合成源 · 工作区版本 ') : msg('演示数据 · 版本 '), schedule || tasks ? v.snapshot.version : v.snapshot.sourceRevision),
          clock && h('div', null, clock === 'trial' ? msg('模拟评估日 ') : msg('业务日 '), v.today),
          h('time', { dateTime: v.snapshot.observedAt }, tasks ? msg('需求观察于 ') : clock && msg('来源观察于 '), v.time(v.snapshot.observedAt), ' ', v.displayZone),
          h('p', null, syncing ? syncNote : sourceNote || [
            msg('下一次更新包含交付改期、设计修订与任务完成。'), msg('下一次更新将收到回执映射修复记录，测试仍待复测。'),
            msg('下一次更新将收到同一目标的复测结果。'), msg('演练结束，各来源、目标、环境和版本的结论均已保留。')
          ][v.snapshot.sourceRevision - 1]),
          tasks?.map((s, i) => {
            const unit = i ? 'meadow' : 'harbour';
            const offline = s.state === 'unavailable';
            const condition = { observed: msg('已读取'), missing: msg('任务暂缺'), withdrawn: msg('归属已撤回'), unknown: msg('尚无记录') }[s.coverage];
            return h('div', { className: 'wn-source-actions', key: s.source },
              h('div', { style: { width: '100%' } }, h('strong', null, s.source), ' · ',
                offline && msg('断连，当前待核 · '), offline && s.revision && msg('上次确认'),
                s.revision && (language === 'en' ? 'v' + s.revision : '第 ' + s.revision + ' 版'),
                (!offline || s.coverage !== 'observed') && (s.revision ? ' · ' + condition : condition)),
              h('button', { type: 'button', className: 'wn-primary', disabled: waiting || offline,
                onClick: () => send(`task-${unit}-publish`) }, msg('更新') + s.source),
              h('button', { type: 'button', disabled: waiting,
                onClick: () => send(`task-${unit}-${offline ? 'reconnect' : 'disconnect'}`) },
              (offline ? msg('恢复') : msg('断开')) + s.source));
          }),
          review?.reportReceipt && !review.reported && (review.phase === 'available' || review.phase === 'pending') &&
            h('div', { className: 'wn-source-actions' },
              h('button', { type: 'button', className: 'wn-primary', disabled: waiting,
                onClick: () => send('report-schedule') }, msg('报告交付日与验收日混淆'))),
          !schedule && h('div', { className: 'wn-source-actions' },
            h('button', { type: 'button', className: 'wn-primary', id: 'mp-next-btn',
              disabled: waiting || (tasks ? tasks.every(s => s.state === 'unavailable') : v.snapshot.sourceRevision >= 4),
              onClick: () => { send('next'); close(); } }, tasks ? msg('更新已连接的任务来源') : v.snapshot.sourceRevision >= 4 ? msg('已是最新版本') : msg('模拟来源更新')),
            v.snapshot.sourceRevision < 4 && playButton()),
          calendarConnection(ui, scope, waiting, () => send('calendar-next')),
          h('button', { type: 'button', className: 'wn-motion-setting', 'aria-pressed': motion,
            'aria-label': motion ? msg('关闭动态提醒动效') : msg('开启动态提醒动效'), onClick: () => allowMotion(!motion) },
            msg('动态提醒动效'), h('span', null, motion ? msg('已开启') : msg('已关闭'))),
          h('button', { type: 'button', className: 'wn-danger', id: 'mp-revoke-btn', disabled: pendingAction === 'revoke',
            onClick: () => send('revoke') }, icon(h, 'lock'), msg('撤销合成授权'))),
        menu === 'updates' && summaryList(ui, summary, allActivity, visit, close, RecordWindow, range.current, locateRecord),
        menu === 'help' && h('div', { className: 'wn-info' },
          h('p', null, msg('点“图层”叠加任务、交付物和记录。停在阶段上可预览，继续放大时有空间的地方才会显示明细。')),
          h('p', null, msg('点需求名看完整进度，点时间条看整个阶段。条长代表时长，重叠的阶段分行显示。4/6 表示当前是第 4 个阶段，共 6 个。指向日期可对照当天的阶段，指向条带可核对计划、实际执行或任务覆盖。')),
          h('p', null, clock ? msg('倒计时随业务日更新。改期和证据仍按来源记录的时间展示。') : msg('观察日取自合成来源的最近快照。'), msg('斜纹表示任务覆盖。条带上沿的折角或独立的左括号表示已知开始、结束未知。下沿的短刻度和独立圆点以实心表示实际日期、空心表示计划日期。与区间末日相同的日期在指向或聚焦时显示。点日期旁的数字展开同日阶段。')),
          mine && h('p', null, msg('“我的工作”列出分配给你的未完成任务，包括尚未排期的任务。在宽屏总览切换到“任务与资料”，可沿时间查看任务、文档和改期依据。')),
          h('p', null, msg('地图依据当前任务、直接依赖、交付物和已发生的证据标出关注点。同一任务的 Agent 引用可帮助筛选。点标记看依据，材料不足时不猜测。')),
          h('p', null, msg('滚动或拖动浏览，Shift + 滚轮横移。点需求、阶段或事件直接进入，Esc 按来路返回。')),
          h('p', null, msg('Ctrl + 滚轮或双指捏合联动缩放。日期栏滚轮、[ / ] 键只调时间，Alt + 滚轮只调行密度。+ / − 使用所选缩放方式。0 查看全图，Home 回到今天。')),
          h('p', null, msg('按住 Ctrl 向下滚一次，沿来路返回一层。点“返回总览”可直接回到出发位置。用日期栏滚轮微调时间，用 − 或双指捏拢逐步拉远。点阶段序号切换阶段。')),
          h('p', null, msg('独立进入后，横向拖到阶段边界再继续长滑，松开时切换相邻阶段。反向拉回可取消。也可以点阶段名、按 Shift + 左右键或 Shift + 滚轮切换。')),
          h('p', null, msg('点某轮测试选中记录，再点一次查看来源。上方按实际时间间隔排列，下方按发生顺序阅读。可以沿依赖或影响进入关联任务。橙色圆点标记改期时间，空心圆标记过去的交付计划。')),
          h('p', null, msg('搜索时按 Ctrl + Enter，或在选中记录和详情里点“加入观察”，可把不同需求、不同层级的对象放到下方同一时间坐标上对照。观察不改变归属、任务分配或业务关系；点原对象可查看详情，随时可移出或清空。Home 或“回到我的工作”只调整视角，不会清空临时观察；要结束请点“清空”或各行的 ×。')),
          h('p', null, msg('按 Ctrl K 查找对象。点击人员、改期或交付物查看详情。今天和时刻按设备本地时间（'), v.displayZone, msg('）显示，计划日期和业务判断沿用来源（'), v.snapshot.businessTimeZone, msg('）。休、班优先显示项目日历安排。点日期可查看来源和中国大陆放假调休安排。'))),
        menu === 'search' && h('div', { className: 'wn-finder' },
          h('div', { className: 'wn-input' }, icon(h, 'search', 22),
            h('input', { type: 'text', role: 'combobox', placeholder: msg('输入名称、编号或人员'), 'aria-label': msg('搜索业务对象'),
              value: query, onChange: (e: { target: HTMLInputElement }) => { filterText(e.target.value); setCursor(0); },
              'aria-expanded': true, 'aria-controls': 'wn-results', 'aria-activedescendant': results[cursor] ? 'wn-' + cursor : undefined }),
            control(h, 'close', msg('关闭'), close)),
          h('div', { role: 'listbox', id: 'wn-results', className: 'wn-results' }, results.slice(0, Math.max(35, cursor + 4)).map((item, i) =>
            h('button', { type: 'button', key: keyOf(item), role: 'option', id: 'wn-' + i, 'aria-selected': cursor === i,
              onClick: () => visit(item) }, icon(h, item.kind, 20),
            h('span', null, h('strong', null, item.title), h('small', null, item.subtitle),
              item.snippet && h('small', { className: 'wn-result-snippet' }, markTerms(h, item.snippet, query))),
            h('small', null, term(kinds[item.kind])))),
          !results.length && h('p', null, msg('没有找到匹配的内容'))),
          pick && canCompare(pick.kind) && h('button', { type: 'button', className: 'wn-search-compare',
            'aria-pressed': !!observing, 'data-search-compare': keyOf(pick), 'aria-keyshortcuts': 'Control+Enter Meta+Enter',
            title: pick.title, onClick: () => ui.toggleCompare(pick) },
            icon(h, 'layers', 16), h('span', null, pick.title), h('b', null, observing ? msg('移出观察') : msg('加入观察')), h('kbd', null, 'Ctrl ↵'))));
    }
    const overviewRows = !local && !whole ? routes(ui, overview) : undefined;
    return h('section', { className: 'wn', lang: language, tabIndex: -1, ref: root, 'data-mp-app': '', 'aria-label': msg('WorkNerve 业务地图'),
      'data-task-sources': tasks && '',
      'data-scrub': ui.dayCursor === undefined ? undefined : String(ui.dayCursor),
      'data-timeline': !local && !whole && (nav.aligned || nav.inlineRows) ? nav.aligned && records ? 'records' : 'stages' : undefined,
      'data-calendar-sequence': v.snapshot.workCalendar?.sequence,
      'data-today': nav.today, 'data-local-time': nav.clock.time, 'data-evaluation-day': v.today, 'data-version': v.snapshot.version, 'data-digest': v.snapshot.digest, 'data-theme': dark ? 'dark' : 'light',
      'data-depth': c.z, 'data-focus': selected?.req ?? '', 'data-time-scale': c.time, 'data-center': c.x,
      'data-scroll': c.y, 'data-event': c.event ?? '', 'data-task': selected?.task ?? '', 'data-target': c.key,
      'data-viewer': mine?.personId ?? '', 'data-viewer-binding': mine?.binding ?? '',
      'data-filter': c.filter, 'data-motion': motion && foreground },
      h('style', null, replayMotion === undefined ? nativeSheet : replayMotion ? replaySheet : stillSheet), primary,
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
        !detail && !menu && (timeline || nav.inlineRows ? layerPreview(ui, lensTip) : preview(ui, tip)),
        scoped && h('div', { className: 'wn-pinch-return', 'aria-hidden': true },
          icon(h, 'map', 17), h('span', null, msg('继续捏拢返回上一级')), h('b', null, msg('松开返回上一级'))),
        !nav.visible.length && h('div', { className: 'wn-status' }, msg('当前筛选没有需求'))))),
      legend, detail && inspector(ui, detail, previous, close,
        details.length > 1 ? msg('返回上个对象') : fromRecords.current ? msg('返回') + term(headings[summary.kind]) : undefined, visit,
        matchQuery ? { index: docIndex, count: docCount, step: stepMatch } : undefined),
      menu && h('div', { className: 'wn-shade', onClick: close }), popover(),
      failure && h('div', { role: 'alert', className: 'wn-failure' }, failure),
      h('div', { role: 'status', className: 'wn-sr' }, updating ? syncNote : blocked ? sourceNote : taskWarning ?? arrival));
  };
}
