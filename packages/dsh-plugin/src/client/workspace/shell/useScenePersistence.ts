// Scene bookmark of one mounted surface: restore once per manager, save on
// every change that belongs to the reader's place, and flush when the host
// tears the page down. The single-scene key always holds the active scene;
// a sibling bundle exists only while more than the default scene is open.
// Every read and write carries the session's layer and preset allowlists, and
// goes through the manager, so a revoked manager cannot write a scene.
import type { WorkbenchReact } from '../../atlas/WorkbenchApp.ts';
import type { View } from '../domain/data.ts';
import type { ObservationContext, ObservationSession } from '../session/observation.ts';
import { clearSceneStorage, loadSceneBundle, saveSceneBundle, sceneKey } from '../session/scene.ts';
import type { WorkspaceSessionManager } from '../session/workspaceSessions.ts';

export interface ScenePersistenceInput {
  manager: WorkspaceSessionManager;
  // The active scene as of this render.
  session: ObservationSession;
  root: { current: HTMLElement | null };
  v: View;
  // A public replay never restores or competes with a previous tab bookmark.
  replay: unknown;
  canRemember: () => boolean;
  context: Pick<ObservationContext, 'compared' | 'fixed' | 'details' | 'acknowledged' | 'enabled' | 'layerPreset'>;
  viewerKey?: string;
  activeViewerKeyRef?: { readonly current: string | undefined };
}

export function useScenePersistence(React: WorkbenchReact, input: ScenePersistenceInput) {
  const { manager, session, root, v, replay, canRemember, context, viewerKey, activeViewerKeyRef } = input;
  const { compared, fixed, details, acknowledged, enabled, layerPreset } = context;
  const layout = React.useLayoutEffect ?? React.useEffect;
  const nav = session.camera!;
  const restored = React.useRef<WorkspaceSessionManager | null>(null);
  const saveTimer = React.useRef(0);
  const mountedViewerKeyRef = React.useRef(
    viewerKey ?? (v.viewer ? `${v.viewer.binding}:${v.viewer.personId}` : 'anon')
  );
  const isViewerSwitched = () => Boolean(
    activeViewerKeyRef && activeViewerKeyRef.current !== mountedViewerKeyRef.current
  );
  // Restore the scenes last left in this tab after the first layout has
  // measured the map. Only objects still present in this exact authorized
  // workspace/viewer survive; reset/Home still returns to personal default.
  layout(() => {
    if (replay || restored.current === manager) return;
    restored.current = manager;
    const bundle = loadSceneBundle(v, manager.allowedLayerIds(), manager.allowedPresetIds());
    if (!bundle) return;
    const [only] = bundle.scenes;
    // One default scene keeps the live session, exactly as before scenes.
    if (bundle.scenes.length === 1 && only.id === 'default') session.restore({ ...only.scene, scope: sceneKey(v) });
    else manager.restoreBundle(bundle);
  }, [manager]);
  // Always read the live active scene: a switch or restore replaces it.
  // Never flush when unmounting due to a viewer/subject identity transition.
  const flush = () => {
    if (restored.current !== manager || !canRemember() || isViewerSwitched()) return;
    const view = manager.active?.camera?.view;
    const bundle = view && manager.exportBundle();
    if (view && bundle) saveSceneBundle(view, bundle, manager.allowedLayerIds(), manager.allowedPresetIds());
  };
  const queueSave = () => {
    if (restored.current !== manager) return;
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
  // `enabled`, the preset and the open scenes belong to the bookmark:
  // toggling a layer or opening a scene must survive a reload.
  const scenes = manager.list().map(s => s.id).join(',') + '|' + manager.activeId;
  layout(queueSave, [v, nav.c, compared, fixed, details, acknowledged, enabled, layerPreset, scenes]);
  layout(() => {
    const away = () => { if (document.visibilityState === 'hidden') flush(); };
    // Host teardown can start before pagehide. Capture the real offset
    // here even when a final native scroll notification is still queued.
    const leaving = () => {
      if (!canRemember()) return;
      const active = manager.active;
      const area = root.current?.querySelector<HTMLElement>('[data-work-scroll]');
      if (area && area.dataset.workScroll === active?.camera?.c.key) active?.setScroll(area.scrollTop);
      flush();
    };
    window.addEventListener('beforeunload', leaving);
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', away);
    return () => {
      clearTimeout(saveTimer.current);
      if (isViewerSwitched()) clearSceneStorage();
      else flush();
      window.removeEventListener('beforeunload', leaving);
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', away);
    };
  }, [manager, session]);
  return { flush, readPosition };
}
