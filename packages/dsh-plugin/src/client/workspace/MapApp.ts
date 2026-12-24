import type { NextGenMapLayer } from '@worknerve/contracts/nextgen';
import { createLanguagePicker } from './shell/languagePicker.ts';
import { msg, useLanguage } from './i18n/locale.ts';
import type { ThemeBridge, WorkbenchReact } from '../atlas/WorkbenchApp.ts';
import { useColorScheme } from './shell/colorScheme.ts';
import { createWorkspaceClient } from './session/viewClient.ts';
import type { NativeUI } from './session/native.ts';
import { createSurface } from './shell/surface.ts';
import { createGithubWorkspace } from './map/github.ts';
import { styles } from './styles/styles.ts';

export function createMapApp(React: WorkbenchReact, AtlasFallback: () => unknown, theme?: ThemeBridge, native?: NativeUI,
  layers?: readonly NextGenMapLayer[]) {
  const h = React.createElement;
  const LanguagePicker = createLanguagePicker(React);
  const Github = createGithubWorkspace(React,theme,native);
  const Surface = createSurface(React, theme, native, layers);
  return function MapApp() {
    const ref = React.useRef<ReturnType<typeof createWorkspaceClient> | null>(null);
    const { choice, language } = useLanguage(React);
    const { dark } = useColorScheme(React, theme);
    const client = ref.current ??= createWorkspaceClient();
    const snapshot = React.useSyncExternalStore(client.subscribe, client.getSnapshot);
    const [adapterMeta, setAdapterMeta] = React.useState<{
      layers: readonly NextGenMapLayer[];
      consoleUrl?: string;
    }>({ layers: [] });
    React.useEffect(() => client.mount(location.hash === '#wnw-r101'), [client]);
    const readyVersion = snapshot.state === 'ready' ? snapshot.view.snapshot.version : 0;
    const readyDigest = snapshot.state === 'ready' ? snapshot.view.snapshot.digest : '';
    React.useEffect(() => {
      if (snapshot.state !== 'ready') {
        setAdapterMeta(prev => (prev.layers.length === 0 && !prev.consoleUrl ? prev : { layers: [] }));
        return;
      }
      const ac = new AbortController();
      void fetch('/__worknerve_next/adapter-layers', {
        credentials: 'same-origin',
        cache: 'no-store',
        signal: ac.signal
      })
        .then(res => (res.ok ? res.json() : null))
        .then((body: any) => {
          if (ac.signal.aborted || !body || body.status !== 'ok') return;
          const fetchedLayers: readonly NextGenMapLayer[] = Array.isArray(body.layers) ? body.layers : [];
          const consoleUrl = body.enterpriseMode === true && typeof body.consoleUrl === 'string'
            ? body.consoleUrl
            : undefined;
          setAdapterMeta({ layers: fetchedLayers, consoleUrl });
        })
        .catch(() => { /* ignore when endpoint is unavailable or aborted */ });
      return () => ac.abort();
    }, [snapshot.state, readyVersion, readyDigest]);
    const { state, failure, pendingAction } = snapshot;
    const { control, markSeen, canRemember } = client;
    if (state === 'legacy') return h(AtlasFallback, null);
    if (state === 'ready' && snapshot.view.snapshot.repository)
      return h(Github,{snapshot:snapshot.view.snapshot,revoke:()=>void control('revoke')});
    if (state === 'ready') return h(Surface, {
      view: snapshot.view, lifetime: snapshot.lifetime, schedule: snapshot.schedule, refreshing: snapshot.refreshing, control, pendingAction, failure, seen: snapshot.seen, markSeen, canRemember,
      dynamicLayers: adapterMeta.layers,
      enterpriseConsoleUrl: adapterMeta.consoleUrl
    });
    const revoked = state === 'revoked', retryRevoke = state === 'revoke-failed';
    const busy = state === 'loading' || state === 'recovering' || state === 'revoking';
    const [title, note] = {
      personal: [msg('个人接入尚未连接'), msg('请在试用终端用 status 核对版本、授权和启用状态，确认后重新连接。')],
      quarantined: [msg('排期已隔离'), msg('已隐藏待纠正的排期，保留原始依据。请在启动终端输入 status 核对进度，修正后重新连接。')],
      revoked: [msg('当前没有访问权限'), msg('已清空业务内容。')],
      revoking: [msg('正在撤销授权…'), msg('已清空业务内容，正在等待确认。')],
      'revoke-failed': [msg('未能确认撤权结果'), msg('业务内容保持隐藏。请检查连接后重试撤权。')],
      granted: [msg('权限已恢复'), msg('重新连接后将读取最新数据。')],
      recovering: [msg('正在重新连接业务地图…'), msg('暂时收不到最新进度，正在重新核对访问权限。')],
      loading: [msg('正在读取业务地图…'), ''],
      error: [msg('无法确认当前授权或连接已中断'), '']
    }[state];
    return h('section', { className: 'wn', lang: language, 'data-theme': dark ? 'dark' : 'light', 'data-mp-state': state },
      h('style', null, styles),
      h('div', { className: 'wn-status', 'data-mp-state-panel': state, role: 'status' },
        h('b', null, 'WorkNerve'), h(LanguagePicker, { choice }),
        native && h('button', { type: 'button', onClick: native.exit, 'data-exit-workspace': '' }, msg('返回会话')),
        h('h2', null, title),
        h('p', null, failure || note),
        !busy && h('button', { className: 'wn-primary', type: 'button', disabled: pendingAction !== null,
          'data-mp-grant': revoked ? '' : undefined, 'data-mp-reconnect': revoked || retryRevoke ? undefined : '',
          onClick: () => {
            if (revoked) void control('grant');
            else if (retryRevoke) void control('revoke');
            else void client.reconnect();
          } }, revoked ? msg('恢复合成授权') : retryRevoke ? msg('重试撤权') : msg('重新连接并读取'))));
  };
}
