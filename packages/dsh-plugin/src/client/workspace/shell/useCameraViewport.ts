// Viewport lifecycle of one mounted workspace surface: clock, motion
// preference, foreground tracking and the host attachment of the camera.
// Every camera write goes through the observation session, so a revoked or
// disposed session ignores them instead of touching a released camera.
import type { WorkbenchReact } from '../../atlas/WorkbenchApp.ts';
import { watchClock } from '../domain/calendarReference.ts';
import { trackAttention } from '../camera/attentionMotion.ts';
import { cameraHost } from '../camera/cameraHost.ts';
import { bindLayerIntent, type LayerTip } from '../layers/layerIntent.ts';
import { bindMapInput } from '../camera/mapInput.ts';
import type { ObservationSession } from '../session/observation.ts';
import type { WorkspaceSessionManager } from '../session/workspaceSessions.ts';
import { reducedQuery } from '../styles/styles.ts';
import type { Preview } from '../map/wayfinding.ts';

export interface CameraViewportInput {
  // The manager owns the one host slot shared by every scene.
  manager: WorkspaceSessionManager;
  session: ObservationSession;
  root: { current: HTMLElement | null };
  plane: { current: HTMLElement | null };
  // Defined only in a public replay, where the page switch owns motion.
  replayMotion: boolean | undefined;
  setZone: (zone: string) => void;
  setForeground: (visible: boolean) => void;
  // The tab left the foreground: drop transient highlights and demo playback.
  onBackground: () => void;
  showTip: (tip: Preview | null) => void;
  showLensTip: (tip: LayerTip | null) => void;
  hover: (key: string | null) => void;
}

export function useCameraViewport(React: WorkbenchReact, input: CameraViewportInput) {
  const { manager, session, root, plane, replayMotion, setZone, setForeground, onBackground, showTip, showLensTip, hover } = input;
  const layout = React.useLayoutEffect ?? React.useEffect;
  const nav = session.camera!;
  React.useEffect(() => watchClock(time => {
    setZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
    session.setClock(time);
  }), [session]);
  layout(() => {
    if (replayMotion !== undefined) {
      session.setReduceMotion(!replayMotion);
      return;
    }
    const media = matchMedia(reducedQuery);
    const sync = () => session.setReduceMotion(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, [session, replayMotion]);
  React.useEffect(() => {
    const visibility = () => {
      const visible = document.visibilityState === 'visible' && !!root.current?.getClientRects().length;
      setForeground(visible);
      if (!visible) onBackground();
    };
    const untrack = trackAttention(root.current!);
    const observer = new IntersectionObserver(visibility);
    if (root.current) observer.observe(root.current);
    document.addEventListener('visibilitychange', visibility);
    return () => { untrack(); observer.disconnect(); document.removeEventListener('visibilitychange', visibility); };
  }, []);
  layout(() => {
    if (session.status !== 'ready') return;
    const el = root.current!, board = plane.current!;
    // A factory binds the host to whichever scene is active, so a switch
    // never leaves a host reading the outgoing camera.
    manager.attachHost(cam => cameraHost(el, cam));
    const unbind = bindMapInput(nav, el, board, { back: session.back, adjacent: session.adjacent, stop: session.stop });
    // One engine for the whole app root: map objects and chrome `[data-tip]`.
    const unbindIntent = bindLayerIntent(board.closest<HTMLElement>('[data-mp-app]') ?? board, nav, showLensTip);
    // The native sidebar keeps focus after opening a panel. Move it once
    // so the first map shortcut works without intercepting other DSH tabs.
    if (el.getClientRects().length) el.focus({ preventScroll: true });
    const measure = () => {
      const width = board.clientWidth, height = board.clientHeight;
      if (width < 1 || height < 1) return;
      if (width === nav.d.width && height === nav.d.height) return;
      session.resize({ width, height });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(board);
    measure();
    let fadeTimer = 0;
    const unbindReduced = nav.onReducedTransition(() => {
      if (!el) return;
      clearTimeout(fadeTimer);
      delete el.dataset.reducedFade;
      void el.offsetWidth;
      el.dataset.reducedFade = 'true';
      fadeTimer = window.setTimeout(() => {
        fadeTimer = 0;
        delete el.dataset.reducedFade;
      }, 150);
    });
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
      clearTimeout(fadeTimer);
      delete el.dataset.reducedFade;
      unbindReduced();
      hoverEvents.abort();
      unbindIntent();
      unbind();
      session.stop();
      // After a switch the outgoing scene no longer owns the slot.
      if (manager.active === session) manager.attachHost(undefined);
      observer.disconnect();
    };
  }, [session]);
}
