// Scene bookmark of one mounted surface: restore once per session, save on
// every change that belongs to the reader's place, and flush when the host
// tears the page down. Reads and writes go through the observation session
// and its allowed layer ids, so a revoked session cannot write a scene.
import type { WorkbenchReact } from '../atlas/WorkbenchApp.ts';
import type { View } from './data.ts';
import type { ObservationContext, ObservationSession } from './observation.ts';
import { loadScene, saveScene } from './scene.ts';

export interface ScenePersistenceInput {
  session: ObservationSession;
  root: { current: HTMLElement | null };
  v: View;
  // A public replay never restores or competes with a previous tab bookmark.
  replay: unknown;
  canRemember: () => boolean;
  context: Pick<ObservationContext, 'compared' | 'fixed' | 'details' | 'acknowledged' | 'enabled'>;
}

export function useScenePersistence(React: WorkbenchReact, input: ScenePersistenceInput) {
  const { session, root, v, replay, canRemember, context } = input;
  const { compared, fixed, details, acknowledged, enabled } = context;
  const layout = React.useLayoutEffect ?? React.useEffect;
  const nav = session.camera!;
  const restored = React.useRef<ObservationSession | null>(null);
  const saveTimer = React.useRef(0);
  // Restore the scene last left in this tab after the first layout has
  // measured the map. Only objects still present in this exact authorized
  // workspace/viewer survive; reset/Home still returns to personal default.
  layout(() => {
    if (replay || restored.current === session) return;
    restored.current = session;
    const saved = loadScene(v, session.allowedLayerIds());
    if (saved) session.restore(saved);
  }, [session]);
  const flush = () => {
    const saved = restored.current === session && canRemember() && session.scene();
    if (saved) saveScene(nav.view, saved, session.allowedLayerIds());
  };
  const queueSave = () => {
    if (restored.current !== session) return;
    clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(flush, 140);
  };
  // Native scrolling need not redraw the map. It must still update the
  // bookmark if the reader refreshes without making another selection.
  const readPosition = (event: { target: HTMLElement }) => {
    const el = event.target;
    if (session.status !== 'ready' || el.dataset?.workScroll !== nav.c.key) return;
    if (session.setScroll(el.scrollTop)) queueSave();
  };
  // `enabled` belongs to the bookmark: toggling a layer must survive a reload.
  layout(queueSave, [v, nav.c, compared, fixed, details, acknowledged, enabled]);
  layout(() => {
    const away = () => { if (document.visibilityState === 'hidden') flush(); };
    // Host teardown can start before pagehide. Capture the real offset
    // here even when a final native scroll notification is still queued.
    const leaving = () => {
      if (!canRemember()) return;
      const area = root.current?.querySelector<HTMLElement>('[data-work-scroll]');
      if (area && area.dataset.workScroll === nav.c.key) session.setScroll(area.scrollTop);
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
  }, [session]);
  return { flush, readPosition };
}
