import React from 'react';
import { createWorkNerveV2Store } from './v2/store.ts';
import { WorkNerveV2App } from './v2/WorkNerveV2App.tsx';
import { registerNativeSessionSlots } from './v2/NativeSessionPulse.tsx';
import { WorkModeGlyph } from './v2/primitives.tsx';

// Formal DSH Web client entry for WorkNerve v2 (ADR-0008 v2 Atomic Cutover).
// Compiled with standard React 19 automatic JSX (`react/jsx-runtime`), sharing
// DSH host's React singleton via `window.__ModuleLoader__`.

export type WorkbenchReact = typeof React;

export const WORKNERVE_PANEL_ID = 'worknerve';

export function createWorkbenchPlugin(_hostReact?: WorkbenchReact) {
  function WorkbenchIcon(props: { size?: number }) {
    return React.createElement(WorkModeGlyph, { mode: 'requirement', size: props?.size ?? 16 });
  }

  return {
    name: 'worknerve-workbench',
    inject: ['slots', 'layout', 'theme', 'sessions', 'workspaces', 'uiWorkspace'],
    apply(ctx: any) {
      const themeListeners = new Set<() => void>();
      const themeBridge = {
        getTheme: (): string => {
          try {
            const t = ctx.theme?.getTheme?.();
            return typeof t === 'string'
              ? t
              : String(t?.active?.colorScheme ?? t?.active?.id ?? t?.preference ?? 'dark');
          } catch { return 'dark'; }
        },
        setTheme: (id: string): void => {
          try { ctx.theme?.setTheme?.(id); } catch { /* ignore */ }
        },
        subscribe: (listener: () => void): (() => void) => {
          themeListeners.add(listener);
          return () => { themeListeners.delete(listener); };
        }
      };

      const notifyTheme = () => {
        for (const listener of [...themeListeners]) listener();
      };
      const themeDisposers: Array<() => void> = [];
      const addThemeDisposer = (off: unknown) => {
        if (typeof off === 'function') themeDisposers.push(off as () => void);
        else if (off && typeof (off as { dispose?: unknown }).dispose === 'function') {
          themeDisposers.push(() => (off as { dispose: () => void }).dispose());
        }
      };
      if (typeof ctx.on === 'function') addThemeDisposer(ctx.on('theme/change', notifyTheme));
      if (typeof ctx.theme?.onDidChange === 'function') addThemeDisposer(ctx.theme.onDidChange(notifyTheme));
      if (typeof ctx.theme?.subscribe === 'function') addThemeDisposer(ctx.theme.subscribe(notifyTheme));

      const store = createWorkNerveV2Store({
        basePath: '/__worknerve/v2',
        enableSse: true
      });

      function WorkspaceSurface() {
        const themeId = React.useSyncExternalStore(themeBridge.subscribe, themeBridge.getTheme, themeBridge.getTheme);
        return React.createElement(WorkNerveV2App, {
          store,
          themeId,
          dshCtx: ctx
        });
      }

      if (ctx.slots?.inject && ctx.slots?.register) {
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: WORKNERVE_PANEL_ID
        }, WorkspaceSurface));

        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: WORKNERVE_PANEL_ID,
          order: 20,
          label: () => '需求动态'
        }, WorkbenchIcon));
      }

      const disposeNativeSlots = registerNativeSessionSlots(
        ctx,
        {
          getState: store.getState,
          subscribe: store.subscribe,
          onConfirmRebind: (sessionId: string, entityId: string, branch?: string) => {
            void store.rebindSession(sessionId, entityId, branch);
          }
        },
        (entityId: string) => {
          store.selectEntity(entityId);
          void store.updateViewSpec({
            filterEpistemic: [],
            filterWorkModes: [],
            searchQuery: '',
            verticalLeafEntityId: null,
            focusEntityId: entityId
          });
          try { ctx.layout?.selectPanel?.(WORKNERVE_PANEL_ID); } catch { /* ignore */ }
        }
      );

      if (typeof ctx.effect === 'function') {
        ctx.effect(() => () => {
          try { disposeNativeSlots(); } catch { /* ignore */ }
          for (const dispose of themeDisposers) {
            try { dispose(); } catch { /* ignore */ }
          }
          store.destroy();
        });
      }
    }
  };
}
