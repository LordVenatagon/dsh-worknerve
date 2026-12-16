import { createAtlasWorkbench, type WorkbenchReact } from './atlas/WorkbenchApp.ts';
import { atlasIcon } from './atlas/icons.ts';

// Formal DSH Web client entry for the WorkNerve Atlas workbench. The DSH module
// wrapper supplies the host's React singleton; this source has no React import.
// WorkNerve occupies a real keyed `main` panel opened by the native global
// sidebar entry (`sidebar.panellist`), retaining DSH's own shell and navigation.

export type { WorkbenchReact };

export const WORKNERVE_PANEL_ID = 'worknerve';

export function createWorkbenchPlugin(React: WorkbenchReact) {
  const h = (type: any, props: any, ...children: any[]) => React.createElement(type, props, ...children);
  const AtlasWorkbench = createAtlasWorkbench(React);

  function WorkbenchIcon(props: any) {
    return atlasIcon(h, 'layers', props?.size ?? 16);
  }

  return {
    name: 'worknerve-workbench',
    inject: ['slots', 'layout'],
    apply(ctx: any) {
      // Global main panel keyed by 'worknerve'. Native sidebar row selects this
      // panel through ctx.layout.selectPanel('worknerve'); switching back to a
      // conversation/session leaves this panel without touching its local state.
      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main', key: WORKNERVE_PANEL_ID
      }, AtlasWorkbench));
      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist', id: WORKNERVE_PANEL_ID, order: 20, label: () => '需求动态'
      }, WorkbenchIcon));
    }
  };
}
