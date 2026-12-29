// Reading behaviour of one mounted surface: arrival batches, read receipts,
// the keyed work-scroll area, canvas paint, the Inspector reader's offsets
// and the replay / native destinations. All camera writes use the session.
import type { WorkbenchReact } from '../../atlas/WorkbenchApp.ts';
import type { Target, View } from '../domain/data.ts';
import { draw } from '../map/network.ts';
import type { ReaderPosition } from '../session/listReturn.ts';
import { activityAnchor, readerButton } from '../session/listReturn.ts';
import type { NativeUI } from '../session/native.ts';
import type { LayerView } from '../layers/layerModel.ts';
import type { RowBand } from '../domain/attentionField.ts';
import type { ObservationSession } from '../session/observation.ts';
import type { Reading } from '../domain/signals.ts';

export interface ReadingSurfaceInput {
  session: ObservationSession;
  root: { current: HTMLElement | null };
  canvas: { current: HTMLCanvasElement | null };
  v: View;
  pending: { current: { unread: Set<string>; fresh: Reading[] } | null };
  unread: ReadonlySet<string>;
  setUnread: (unread: Set<string>) => void;
  highlightBatch: (keys: string[]) => void;
  mark: (ids: Set<string>) => void;
  announce: (text: string) => void;
  foreground: boolean;
  compared: readonly Target[];
  details: readonly Target[];
  canRemember: () => boolean;
  viewRecord: (t: Target) => void;
  dark: boolean;
  hot: string | null;
  records: boolean;
  // The live layer view drives which signals the canvas paints.
  layers: LayerView;
  rowGeom?: ReadonlyMap<string, RowBand>;
  // The Inspector reader currently on screen.
  detail: Target | undefined;
  reading: boolean;
  level: number;
  pageKey: string | undefined;
  position: ReaderPosition;
  matchQuery: string;
  replay?: { destination?: Target; onFocusChange?: (id: string) => void };
  native?: NativeUI;
  visit: (t: Target) => void;
}

export function useReadingSurface(React: WorkbenchReact, input: ReadingSurfaceInput) {
  const { session, root, canvas, v, pending, unread, setUnread, highlightBatch, mark, announce, foreground, compared,
    details, canRemember, viewRecord, dark, hot, records, layers, rowGeom, detail, reading, level, pageKey, position,
    matchQuery, replay, native, visit } = input;
  const layout = React.useLayoutEffect ?? React.useEffect;
  const nav = session.camera!;
  const { local, whole } = nav;
  const selectionKey = nav.c.key;
  const wasReading = React.useRef<{ id: string; top: number } | null>(null);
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
    const timer = window.setTimeout(() => mark(new Set()), 3600);
    return () => clearTimeout(timer);
  }, [v]);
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
    session.setScroll(scroll.scrollTop);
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
  const paintRef = React.useRef({ dark, hot, records, layers, rowGeom });
  paintRef.current = { dark, hot, records, layers, rowGeom };
  const committedCamRef = React.useRef({ x: nav.lens.x, y: nav.lens.y, z: nav.lens.z, time: nav.lens.time, key: nav.c.key });
  const translatedRef = React.useRef<HTMLElement[]>([]);
  const clearGpuTranslate = () => {
    const els = translatedRef.current;
    if (!els.length) return;
    for (const el of els) el.style.translate = '';
    translatedRef.current = [];
  };
  layout(() => {
    clearGpuTranslate();
    committedCamRef.current = { x: nav.lens.x, y: nav.lens.y, z: nav.lens.z, time: nav.lens.time, key: nav.c.key };
    if (canvas.current) draw(canvas.current, nav, dark, hot, records, layers, rowGeom);
  });
  layout(() => {
    const hudSelector = '.wn-map-tools,.wn-minimap,.wn-compare,.wn-trace,.wn-preview,.wn-pinch-return,.wn-welcome,.wn-status,.wn-explore,.wn-floating-bar,[data-omni-bar]';
    const unsub = nav.onFrame(() => {
      const state = paintRef.current;
      if (canvas.current) draw(canvas.current, nav, state.dark, state.hot, state.records, state.layers, state.rowGeom);
      const sheet = root.current;
      if (sheet) {
        sheet.dataset.center = String(nav.c.x);
        sheet.dataset.scroll = String(nav.c.y);
        sheet.dataset.depth = String(nav.c.z);
        sheet.dataset.timeScale = String(nav.c.time);
      }
      const base = committedCamRef.current;
      const cur = nav.lens;
      const purePan = !nav.local && !nav.whole && nav.c.key === base.key
        && Math.abs(cur.z - base.z) < 1e-5 && Math.abs(cur.time - base.time) < 1e-5;
      if (!purePan || !sheet) {
        clearGpuTranslate();
        return;
      }
      const tx = (base.x - cur.x) * (cur.z * cur.time);
      const ty = (base.y - cur.y) * cur.z;
      const planeEl = sheet.querySelector<HTMLElement>('[data-plane]');
      const rulerEl = sheet.querySelector<HTMLElement>('[data-ruler]');
      const nextTranslated: HTMLElement[] = [];
      if (planeEl) {
        for (let i = 0; i < planeEl.children.length; i++) {
          const child = planeEl.children[i] as HTMLElement;
          if (child.tagName === 'CANVAS' || child.matches(hudSelector)) continue;
          child.style.translate = `${tx}px ${ty}px`;
          nextTranslated.push(child);
        }
      }
      if (rulerEl) {
        for (let i = 0; i < rulerEl.children.length; i++) {
          const child = rulerEl.children[i] as HTMLElement;
          if (child.classList.contains('wn-period')) continue;
          child.style.translate = `${tx}px 0px`;
          nextTranslated.push(child);
        }
      }
      translatedRef.current = nextTranslated;
      if (Math.abs(tx) > nav.d.width * .28 || Math.abs(ty) > nav.d.height * .28) {
        nav.flushFrame();
      }
    });
    return () => {
      unsub();
      clearGpuTranslate();
    };
  }, [session]);
  layout(() => {
    const target = replay?.destination;
    if (target) visit(target);
  }, [replay?.destination, session]);
  layout(() => {
    replay?.onFocusChange?.(nav.c.event || nav.c.key);
  }, [replay?.onFocusChange, nav.c.event, nav.c.key]);
  layout(() => {
    const destination = native?.destination();
    if (!destination || !v.viewer?.nativeSession) return;
    const { kind, id, requirementId: req } = destination;
    session.visit({ kind, id, req }, undefined, true);
  }, [session]);
  layout(() => {
    for (const k of session.offsets.keys()) if (k > level) session.offsets.delete(k);
    if (!pageKey) { session.offsets.clear(); return; }
    const area = root.current?.querySelector<HTMLElement>('#mp-inspector .wn-reading');
    if (!area) return;
    session.offsets.set(level, position);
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
}
