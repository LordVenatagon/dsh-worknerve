import type { NextGenMapLayer } from '@worknerve/contracts/nextgen';
import { createLanguagePicker } from './shell/languagePicker.ts';
import { msg, useLanguage } from './i18n/locale.ts';
import type { ThemeBridge, WorkbenchReact } from '../atlas/WorkbenchApp.ts';
import { useColorScheme } from './shell/colorScheme.ts';
import { createWorkspaceClient } from './session/viewClient.ts';
import type { NativeUI } from './session/native.ts';
import { createSurface } from './shell/surface.ts';
import { createWorkshopStudio, type CapabilitiesPayload } from './shell/workshopStudio.ts';
import { createGithubWorkspace } from './map/github.ts';
import { styles } from './styles/styles.ts';
import { floatStyles } from './styles/floatStyles.ts';

export function createMapApp(React: WorkbenchReact, AtlasFallback: () => unknown, theme?: ThemeBridge, native?: NativeUI,
  layers?: readonly NextGenMapLayer[]) {
  const h = React.createElement;
  const LanguagePicker = createLanguagePicker(React);
  const Github = createGithubWorkspace(React,theme,native);
  const Surface = createSurface(React, theme, native, layers);
  const WorkshopStudio = createWorkshopStudio(React);
  return function MapApp() {
    const ref = React.useRef<ReturnType<typeof createWorkspaceClient> | null>(null);
    const { choice, language } = useLanguage(React);
    const { dark } = useColorScheme(React, theme);
    const client = ref.current ??= createWorkspaceClient();
    const snapshot = React.useSyncExternalStore(client.subscribe, client.getSnapshot);
    const [adapterMeta, setAdapterMeta] = React.useState<{
      layers: readonly NextGenMapLayer[];
      consoleUrl?: string;
      installed?: boolean;
    }>({ layers: [] });
    const [modeInfo, setModeInfo] = React.useState<{ enterpriseMode: boolean; installed: boolean }>({
      enterpriseMode: false,
      installed: false
    });
    const [workshopOpen, setWorkshopOpen] = React.useState(false);
    const [checklistMode, setChecklistMode] = React.useState(false);
    const [adapterBadge, setAdapterBadge] = React.useState<{ tone: 'ok' | 'idle' | 'warn' | 'err'; count?: number } | undefined>(undefined);
    const [metaTick, setMetaTick] = React.useState(0);
    const autoReconnectAfterGrantRef = React.useRef(false);
    const autoCheckedDigestRef = React.useRef<string | null>(null);
    React.useEffect(() => client.mount(location.hash === '#wnw-r101'), [client]);
    const readyVersion = snapshot.state === 'ready' ? snapshot.view.snapshot.version : 0;
    const readyDigest = snapshot.state === 'ready' ? snapshot.view.snapshot.digest : '';
    React.useEffect(() => {
      const ac = new AbortController();
      void fetch('/__worknerve_next/mode', {
        credentials: 'same-origin',
        cache: 'no-store',
        signal: ac.signal
      })
        .then(res => (res.ok ? res.json() : null))
        .then((body: any) => {
          if (ac.signal.aborted || !body || body.status !== 'ok') return;
          setModeInfo({
            enterpriseMode: body.enterpriseMode === true,
            installed: body.installed === true
          });
        })
        .catch(() => {});
      return () => ac.abort();
    }, [snapshot.state, metaTick]);
    React.useEffect(() => {
      if (snapshot.state === 'granted' && autoReconnectAfterGrantRef.current) {
        autoReconnectAfterGrantRef.current = false;
        void client.reconnect();
      } else if (snapshot.state === 'revoked') {
        setWorkshopOpen(false);
      }
    }, [snapshot.state, client]);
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
          const installed = Boolean(body.workshop?.installedPackageId);
          setAdapterMeta({ layers: fetchedLayers, consoleUrl, installed });
          if (body.enterpriseMode === true) {
            setModeInfo({ enterpriseMode: true, installed });
          }
        })
        .catch(() => { /* ignore when endpoint is unavailable or aborted */ });
      return () => ac.abort();
    }, [snapshot.state, readyVersion, readyDigest, metaTick]);
    // Auto-open compact connection checklist ONLY when an installed enterprise
    // adapter has unauthenticated or expired sources; otherwise stay tucked behind topbar trigger.
    React.useEffect(() => {
      if (snapshot.state !== 'ready' || !adapterMeta.consoleUrl) {
        setAdapterBadge(undefined);
        return;
      }
      const ac = new AbortController();
      void fetch('/__worknerve_enterprise/capabilities', {
        credentials: 'same-origin',
        cache: 'no-store',
        signal: ac.signal
      })
        .then(res => (res.ok ? res.json() : null))
        .then((caps: CapabilitiesPayload | null) => {
          if (ac.signal.aborted || !caps) return;
          const installed = caps.installation?.installed === true;
          const authList = Array.isArray(caps.personalAuth) ? caps.personalAuth : [];
          const pendingAuth = authList.filter(a => a.authMode !== 'public' && (a.status === 'action-required' || a.status === 'expired'));
          const quarantined = caps.runtimeHealth?.quarantinedGroups?.length ?? 0;
          const stale = caps.runtimeHealth?.sources?.filter(s => s.status === 'stale').length ?? 0;
          if (!installed) {
            setAdapterBadge({ tone: 'idle' });
          } else if (quarantined > 0 || pendingAuth.some(a => a.status === 'expired')) {
            setAdapterBadge({ tone: 'err', count: pendingAuth.length + quarantined });
          } else if (pendingAuth.length > 0 || stale > 0) {
            setAdapterBadge({ tone: 'warn', count: pendingAuth.length + stale || undefined });
          } else {
            setAdapterBadge({ tone: 'ok' });
          }
          const pkgKey = caps.installation?.enterprise?.digest ?? caps.installation?.enterprise?.packageId ?? 'installed';
          if (installed && pendingAuth.length > 0 && autoCheckedDigestRef.current !== pkgKey) {
            autoCheckedDigestRef.current = pkgKey;
            setChecklistMode(true);
            setWorkshopOpen(true);
          }
        })
        .catch(() => {});
      return () => ac.abort();
    }, [snapshot.state, adapterMeta.consoleUrl, metaTick]);
    const { state, failure, pendingAction } = snapshot;
    const { control, markSeen, canRemember } = client;
    if (state === 'legacy') return h(AtlasFallback, null);
    if (state === 'ready' && snapshot.view.snapshot.repository)
      return h(Github,{snapshot:snapshot.view.snapshot,revoke:()=>void control('revoke')});
    const launchWorkshopChat = () => {
      setWorkshopOpen(false);
      setChecklistMode(false);
      if (native && 'startWorkshopChat' in native && typeof native.startWorkshopChat === 'function') {
        native.startWorkshopChat();
      } else if (native?.startSession) {
        void native.startSession(undefined, '请先调用 worknerve_workshop_discover 查看基础企业 Adapter 模板和当前已安装配置，告诉我我们可以从哪些平台开始按公司实际情况改造。');
      } else if (native?.exit) {
        native.exit();
      } else {
        setWorkshopOpen(true);
      }
    };
    if (state === 'ready') return h(Surface, {
      view: snapshot.view, lifetime: snapshot.lifetime, schedule: snapshot.schedule, refreshing: snapshot.refreshing, control, pendingAction, failure, seen: snapshot.seen, markSeen, canRemember,
      dynamicLayers: adapterMeta.layers,
      enterpriseConsoleUrl: adapterMeta.consoleUrl,
      onOpenWorkshop: adapterMeta.consoleUrl ? () => { setChecklistMode(false); setWorkshopOpen(prev => !prev); } : undefined,
      onStartWorkshopChat: adapterMeta.consoleUrl ? launchWorkshopChat : undefined,
      workshopInstalled: adapterMeta.consoleUrl ? adapterMeta.installed : undefined,
      adapterBadge: adapterMeta.consoleUrl ? adapterBadge : undefined,
      workshopOverlay: workshopOpen && adapterMeta.consoleUrl
        ? h(WorkshopStudio, {
            checklistMode,
            onClose: () => { setWorkshopOpen(false); setChecklistMode(false); setMetaTick(n => n + 1); },
            onGoToChat: native ? () => { setWorkshopOpen(false); setChecklistMode(false); native.exit(); } : undefined,
            onStartWorkshopChat: launchWorkshopChat,
            onSyncCompleted: () => setMetaTick(n => n + 1)
          })
        : null
    });
    const revoked = state === 'revoked', retryRevoke = state === 'revoke-failed';
    const busy = state === 'loading' || state === 'recovering' || state === 'revoking';
    const isEnterpriseFirstRun = revoked && modeInfo.enterpriseMode && !modeInfo.installed;
    const isEnterpriseRevoked = revoked && modeInfo.enterpriseMode && modeInfo.installed;
    const [title, note] = isEnterpriseFirstRun
      ? [
          msg('启用本机业务地图工作区'),
          msg('业务事实与个人只读凭据仅保存在本机隔离存储中，不会上传外部服务。确认启用后即可进入画布接入企业数据源。')
        ]
      : isEnterpriseRevoked
        ? [msg('企业数据访问已暂停'), msg('已清空本机视图中的所有业务内容，重新授权后即可恢复同步与会话关联。')]
        : {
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
    const primaryLabel = isEnterpriseFirstRun
      ? msg('启用本机工作区')
      : isEnterpriseRevoked
        ? msg('恢复企业数据授权')
        : revoked
          ? msg('恢复合成授权')
          : retryRevoke
            ? msg('重试撤权')
            : msg('重新连接并读取');
    return h('section', { className: 'wn', lang: language, 'data-theme': dark ? 'dark' : 'light', 'data-mp-state': state },
      h('style', null, styles + floatStyles),
      h('div', { className: 'wn-status', 'data-mp-state-panel': state, role: 'status' },
        h('div', { className: 'wn-state-bar' },
          h('b', { className: 'wn-state-brand' }, 'WorkNerve'),
          h('div', { className: 'wn-state-tools' },
            h(LanguagePicker, { choice }),
            native && h('button', { type: 'button', className: 'wn-state-exit', onClick: native.exit, 'data-exit-workspace': '' }, msg('返回会话')))),
        h('h2', null, title),
        h('p', null, failure || note),
        !busy && h('button', { className: 'wn-primary', type: 'button', disabled: pendingAction !== null,
          'data-mp-grant': revoked ? '' : undefined, 'data-mp-reconnect': revoked || retryRevoke ? undefined : '',
          onClick: () => {
            if (revoked) {
              if (isEnterpriseFirstRun) autoReconnectAfterGrantRef.current = true;
              void control('grant');
            } else if (retryRevoke) void control('revoke');
            else void client.reconnect();
          } }, primaryLabel)));
  };
}
