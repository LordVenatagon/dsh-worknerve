import type { NextGenMapLayer } from '@worknerve/contracts/nextgen';
import { msg } from './workspace/i18n/locale.ts';
import { createAtlasWorkbench, type WorkbenchReact } from './atlas/WorkbenchApp.ts';
import { atlasIcon } from './atlas/icons.ts';
import { createNativeUI } from './workspace/shell/native/index.ts';
import { createMapApp } from './workspace/MapApp.ts';

// Formal DSH Web client entry for the WorkNerve Atlas workbench. The DSH module
// wrapper supplies the host's React singleton; this source has no React import.
// WorkNerve occupies a real keyed `main` panel opened by the native global
// sidebar entry (`sidebar.panellist`), retaining DSH's own shell and navigation.

export type { WorkbenchReact };

export const WORKNERVE_PANEL_ID = 'worknerve';

export function createWorkbenchPlugin(React: WorkbenchReact, layers?: readonly NextGenMapLayer[]) {
  const h = (type: any, props: any, ...children: any[]) => React.createElement(type, props, ...children);

  function WorkbenchIcon(props: any) {
    return atlasIcon(h, 'layers', props?.size ?? 16);
  }

  return {
    name: 'worknerve-workbench',
    inject: ['slots', 'layout', 'theme', 'sessions', 'workspaces', 'uiWorkspace'],
    apply(ctx: any) {
      // DSH Client theme service is the single owner of light/dark preference:
      // Atlas reads its snapshot, writes only through setTheme, and follows the
      // host `theme/change` event so sidebar, chrome and Atlas switch together.
      const themeListeners = new Set<() => void>();
      const themeBridge = {
        getTheme: () => ctx.theme.getTheme(),
        setTheme: (id: string) => ctx.theme.setTheme(id),
        subscribe: (listener: () => void) => {
          themeListeners.add(listener);
          return () => { themeListeners.delete(listener); };
        }
      };
      ctx.on('theme/change', () => { for (const listener of [...themeListeners]) listener(); });
      const AtlasWorkbench = createAtlasWorkbench(React, themeBridge);
      // The business map uses the DSH theme. A legacy R101 Host (no NextGen
      // route) falls back to the existing Atlas v1 workbench unchanged.
      const WorkspaceSurface = createMapApp(React, AtlasWorkbench, themeBridge, createNativeUI(React, ctx), layers);
      // Global main panel keyed by 'worknerve'. Native sidebar row selects this
      // panel through ctx.layout.selectPanel('worknerve'); switching back to a
      // conversation/session leaves this panel without touching its local state.
      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main', key: WORKNERVE_PANEL_ID
      }, WorkspaceSurface));
      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist', id: WORKNERVE_PANEL_ID, order: 20, label: () => msg('需求动态')
      }, WorkbenchIcon));
    }
  };
}
