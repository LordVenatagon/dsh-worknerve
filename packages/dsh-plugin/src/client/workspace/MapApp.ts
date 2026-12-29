import type { NextGenMapLayer } from '@worknerve/contracts/nextgen';
import { createLanguagePicker } from './shell/languagePicker.ts';
import { msg, useLanguage } from './i18n/locale.ts';
import type { ThemeBridge, WorkbenchReact } from '../atlas/WorkbenchApp.ts';
import { useColorScheme } from './shell/colorScheme.ts';
import { clearRowGroupCache } from './layers/layerRenderer.ts';
import { clearSceneStorage } from './session/scene.ts';
import { createWorkspaceClient } from './session/viewClient.ts';
import type { NativeUI } from './session/native.ts';
import { createSurface } from './shell/surface.ts';
import type { ApplyCandidateResult } from './shell/SetupTargetCard.ts';
import type { AdapterTriggerBadge } from './shell/surfaceChrome.ts';
import {
  getStageBBridgeState,
  resetStageBSession,
  setStageBSyncedItemCount,
  subscribeStageBBridge
} from './shell/StageBLoginCard.ts';
import { createWorkshopStudio, type CapabilitiesPayload } from './shell/workshopStudio.ts';
import {
  getEnterpriseOfflineCached,
  subscribeEnterpriseConnectionState,
  subscribeEnterpriseEvents,
  type WorkshopWorkflowSummary
} from './shell/useConnectionCapabilities.ts';
import { deriveEpistemicAssessment } from './shell/epistemicBadge.ts';
import { createGithubWorkspace } from './map/github.ts';
import { styles } from './styles/styles.ts';
import { floatStyles } from './styles/floatStyles.ts';

const NETWORK_RECOVERY_COOLDOWN_MS = 15_000;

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
      workshopPluginActive?: boolean;
    }>({ layers: [] });
    const [modeInfo, setModeInfo] = React.useState<{
      enterpriseMode: boolean;
      installed: boolean;
      workshopPluginActive?: boolean;
    }>({
      enterpriseMode: false,
      installed: false
    });
    const [modeLoaded, setModeLoaded] = React.useState(false);
    const [adapterMetaLoaded, setAdapterMetaLoaded] = React.useState(false);
    const [capabilitiesLoadedForInstalled, setCapabilitiesLoadedForInstalled] = React.useState<boolean | null>(null);
    const [syncStatusLoaded, setSyncStatusLoaded] = React.useState(false);
    const [syncInFlight, setSyncInFlight] = React.useState(false);
    const [overlayMode, setOverlayMode] = React.useState<'closed' | 'popover' | 'drawer'>('closed');
    const [checklistMode, setChecklistMode] = React.useState(false);
    const [adapterBadge, setAdapterBadge] = React.useState<AdapterTriggerBadge | undefined>(undefined);
    const [workshopWorkflow, setWorkshopWorkflow] = React.useState<WorkshopWorkflowSummary | undefined>(undefined);
    const [stageBAwaitingSync, setStageBAwaitingSync] = React.useState(false);
    const [stageBLockedForMultiSource, setStageBLockedForMultiSource] = React.useState(false);
    const [metaTick, setMetaTick] = React.useState(0);
    const offlineCached = React.useSyncExternalStore(
      subscribeEnterpriseConnectionState,
      getEnterpriseOfflineCached
    );
    const stageBBridge = React.useSyncExternalStore(subscribeStageBBridge, getStageBBridgeState);
    const stageBLockedRef = React.useRef(false);
    const wasStageBVisibleRef = React.useRef(false);
    const autoReconnectAfterGrantRef = React.useRef(false);
    const autoCheckedDigestRef = React.useRef<string | null>(null);
    const suppressAutoPopoverOnceRef = React.useRef(false);
    const activeViewerKeyRef = React.useRef<string | undefined>(undefined);
    const prevSnapshotStateRef = React.useRef<string>(snapshot.state);
    const syncBaselineRunCountRef = React.useRef(0);
    const lastKnownSyncRunCountRef = React.useRef(0);
    const syncWaitStartedAtRef = React.useRef(0);
    const adapterBadgeRef = React.useRef<AdapterTriggerBadge | undefined>(adapterBadge);
    adapterBadgeRef.current = adapterBadge;
    const lastNetworkRecoveryAtRef = React.useRef(0);
    const networkRecoveryInFlightRef = React.useRef(false);
    React.useEffect(() => client.mount(location.hash === '#wnw-r101'), [client]);
    React.useEffect(() => () => resetStageBSession(), []);
    const readyVersion = snapshot.state === 'ready' ? snapshot.view.snapshot.version : 0;
    const readyDigest = snapshot.state === 'ready' ? snapshot.view.snapshot.digest : '';
    const syncedBusinessItemCount = snapshot.state === 'ready'
      ? snapshot.view.snapshot.requirements.length + (snapshot.view.snapshot.standaloneTasks?.length ?? 0)
      : 0;
    const hasSyncedReadyData = syncedBusinessItemCount > 0;
    React.useEffect(() => {
      setStageBSyncedItemCount(syncedBusinessItemCount);
    }, [syncedBusinessItemCount]);
    React.useEffect(() => {
      const prev = prevSnapshotStateRef.current;
      prevSnapshotStateRef.current = snapshot.state;
      if (prev === 'ready' && snapshot.state !== 'ready') {
        activeViewerKeyRef.current = undefined;
        clearRowGroupCache();
        stageBLockedRef.current = false;
        wasStageBVisibleRef.current = false;
        setStageBLockedForMultiSource(false);
        resetStageBSession();
        setAdapterMetaLoaded(false);
        setCapabilitiesLoadedForInstalled(null);
        setSyncStatusLoaded(false);
        setSyncInFlight(false);
        setStageBAwaitingSync(false);
        setMetaTick(n => n + 1);
      }
    }, [snapshot.state]);
    React.useEffect(() => {
      if (hasSyncedReadyData && stageBAwaitingSync) {
        setStageBAwaitingSync(false);
      }
    }, [hasSyncedReadyData, stageBAwaitingSync]);
    React.useEffect(() => {
      const ac = new AbortController();
      void fetch('/__worknerve_next/mode', {
        credentials: 'same-origin',
        cache: 'no-store',
        signal: ac.signal
      })
        .then(res => (res.ok ? res.json() : null))
        .then((body: any) => {
          if (ac.signal.aborted) return;
          if (body && body.status === 'ok') {
            setModeInfo(prev => ({
              enterpriseMode: body.enterpriseMode === true,
              installed: body.installed === true,
              workshopPluginActive: typeof body.workshopPluginActive === 'boolean'
                ? body.workshopPluginActive
                : prev.workshopPluginActive
            }));
          }
          setModeLoaded(true);
        })
        .catch(() => {
          if (!ac.signal.aborted) setModeLoaded(true);
        });
      return () => ac.abort();
    }, [metaTick]);
    React.useEffect(() => {
      if (snapshot.state !== 'ready') {
        native?.syncSnapshot?.(null);
      }
      if (snapshot.state === 'granted' && autoReconnectAfterGrantRef.current) {
        autoReconnectAfterGrantRef.current = false;
        void client.reconnect();
      } else if (snapshot.state === 'revoked') {
        setOverlayMode('closed');
      }
    }, [snapshot.state, client]);
    React.useEffect(() => {
      if (snapshot.state !== 'ready') {
        setAdapterMeta(prev => (prev.layers.length === 0 && !prev.consoleUrl ? prev : { layers: [] }));
        setAdapterMetaLoaded(false);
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
          if (ac.signal.aborted) return;
          if (body && body.status === 'ok') {
            const fetchedLayers: readonly NextGenMapLayer[] = Array.isArray(body.layers) ? body.layers : [];
            const consoleUrl = body.enterpriseMode === true && typeof body.consoleUrl === 'string'
              ? body.consoleUrl
              : undefined;
            const installed = Boolean(body.workshop?.installedPackageId);
            const pluginActive = typeof body.workshopPluginActive === 'boolean'
              ? body.workshopPluginActive
              : typeof body.workshop?.workshopPluginActive === 'boolean'
                ? body.workshop.workshopPluginActive
                : undefined;
            setAdapterMeta(prev => ({
              layers: fetchedLayers,
              consoleUrl,
              installed,
              workshopPluginActive: pluginActive ?? prev.workshopPluginActive
            }));
            if (body.enterpriseMode === true) {
              setModeInfo(prev => ({
                enterpriseMode: true,
                installed,
                workshopPluginActive: pluginActive ?? prev.workshopPluginActive
              }));
              setModeLoaded(true);
            }
          }
          setAdapterMetaLoaded(true);
        })
        .catch(() => {
          if (!ac.signal.aborted) setAdapterMetaLoaded(true);
        });
      return () => ac.abort();
    }, [snapshot.state, readyVersion, readyDigest, metaTick]);
    const isEnterpriseReady = snapshot.state === 'ready' && Boolean(adapterMeta.consoleUrl || modeInfo.enterpriseMode);
    // Auto-open compact connection popover ONLY when an installed enterprise
    // connection has unauthenticated, expired, or unreachable sources; otherwise stay Figure-Ground quiet.
    React.useEffect(() => {
      if (!isEnterpriseReady) {
        setAdapterBadge(undefined);
        setWorkshopWorkflow(undefined);
        setCapabilitiesLoadedForInstalled(null);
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
          if (ac.signal.aborted) return;
          if (!caps) {
            setCapabilitiesLoadedForInstalled(
              adapterMeta.installed ?? (modeInfo.enterpriseMode ? modeInfo.installed : false)
            );
            return;
          }
          if (typeof caps.workshopPluginActive === 'boolean') {
            const activeFlag = caps.workshopPluginActive;
            setAdapterMeta(prev => (prev.workshopPluginActive === activeFlag ? prev : { ...prev, workshopPluginActive: activeFlag }));
            setModeInfo(prev => (prev.workshopPluginActive === activeFlag ? prev : { ...prev, workshopPluginActive: activeFlag }));
          }
          const installed = caps.installation?.installed === true;
          setAdapterMeta(prev => (prev.installed === installed ? prev : { ...prev, installed }));
          setModeInfo(prev => (prev.installed === installed ? prev : { ...prev, installed }));
          setWorkshopWorkflow(caps.workshopWorkflow ?? undefined);
          if (!installed) {
            setAdapterBadge({ tone: 'quiet' });
            setCapabilitiesLoadedForInstalled(false);
            return;
          }
          const reachMap = caps.reachability ?? {};
          const authList = Array.isArray(caps.personalAuth) ? caps.personalAuth : [];
          const unreachableCount = Object.values(reachMap).filter(r => r && r.reachable === false).length;
          const reachablePendingAuth = authList.filter(
            a => a.authMode !== 'public'
              && (a.status === 'action-required' || a.status === 'expired')
              && reachMap[a.sourceInstanceId]?.reachable !== false
          );
          const expiredCount = reachablePendingAuth.filter(a => a.status === 'expired').length;
          const quarantinedCount = caps.runtimeHealth?.quarantinedGroups?.length ?? 0;
          const staleCount = (caps.runtimeHealth?.sources ?? []).filter(
            s => s.status === 'stale' && reachMap[s.sourceInstanceId]?.reachable !== false
          ).length;
          const snapNow = snapshot.view.snapshot;
          const snapEpistemic = deriveEpistemicAssessment(snapNow.dataQuality, {
            offlineCached: getEnterpriseOfflineCached()
          });
          // Never flatten `drifted` into `warn` or `unknown` into `暂不可达`.
          const tone: AdapterTriggerBadge['tone'] =
            quarantinedCount > 0 || expiredCount > 0 || snapEpistemic.state === 'drifted'
              ? 'err'
              : reachablePendingAuth.length > 0 || unreachableCount > 0 || staleCount > 0 || snapEpistemic.state === 'unknown' || snapEpistemic.transportOutage
                ? 'warn'
                : 'quiet';
          setAdapterBadge({
            tone,
            pendingLoginCount: reachablePendingAuth.length,
            unreachableCount,
            staleCount,
            quarantinedCount,
            epistemicState: snapEpistemic.state,
            offlineCached: snapEpistemic.transportOutage,
            watermarkMs: snapEpistemic.watermarkMs,
            ttlMs: snapEpistemic.ttlMs
          });
          setCapabilitiesLoadedForInstalled(true);
          const pkgKey = caps.installation?.enterprise?.digest ?? caps.installation?.enterprise?.packageId ?? 'installed';
          const emptyForStageB = snapNow.requirements.length === 0
            && (snapNow.standaloneTasks?.length ?? 0) === 0;
          if (suppressAutoPopoverOnceRef.current || emptyForStageB || stageBLockedRef.current) {
            suppressAutoPopoverOnceRef.current = false;
            autoCheckedDigestRef.current = pkgKey;
          } else if ((reachablePendingAuth.length > 0 || unreachableCount > 0) && autoCheckedDigestRef.current !== pkgKey) {
            autoCheckedDigestRef.current = pkgKey;
            setChecklistMode(true);
            setOverlayMode('popover');
          }
        })
        .catch(() => {
          if (!ac.signal.aborted) {
            setCapabilitiesLoadedForInstalled(
              adapterMeta.installed ?? (modeInfo.enterpriseMode ? modeInfo.installed : false)
            );
          }
        });
      return () => ac.abort();
    }, [isEnterpriseReady, readyVersion, readyDigest, metaTick]);
    const effectiveInstalledForSync = adapterMeta.installed ?? (modeInfo.enterpriseMode ? modeInfo.installed : undefined);
    React.useEffect(() => {
      if (!isEnterpriseReady || effectiveInstalledForSync !== true || hasSyncedReadyData) {
        setSyncInFlight(false);
        setSyncStatusLoaded(true);
        return;
      }
      let cancelled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const checkSyncStatus = async () => {
        try {
          const res = await fetch('/__worknerve_enterprise/status', {
            credentials: 'same-origin',
            cache: 'no-store'
          });
          const body: any = res.ok ? await res.json().catch(() => null) : null;
          if (cancelled) return;
          const sched = body?.syncSchedule;
          if (sched && typeof sched === 'object') {
            const inFlight = sched.inFlight === true;
            const runCount = typeof sched.runCount === 'number' ? sched.runCount : 0;
            lastKnownSyncRunCountRef.current = runCount;
            setSyncInFlight(inFlight);
            setSyncStatusLoaded(true);
            if (stageBAwaitingSync && !inFlight) {
              const elapsed = Date.now() - syncWaitStartedAtRef.current;
              const completedRun = runCount > syncBaselineRunCountRef.current;
              if ((completedRun && elapsed >= 800) || elapsed >= 4500) {
                setStageBAwaitingSync(false);
                setMetaTick(n => n + 1);
                return;
              }
            }
            if (inFlight || stageBAwaitingSync) {
              timer = setTimeout(() => void checkSyncStatus(), 700);
            }
            return;
          }
        } catch { /* status endpoint optional in lightweight mocks */ }
        if (!cancelled) {
          setSyncStatusLoaded(true);
          if (stageBAwaitingSync) {
            if (Date.now() - syncWaitStartedAtRef.current >= 4500) {
              setStageBAwaitingSync(false);
            } else {
              timer = setTimeout(() => void checkSyncStatus(), 700);
            }
          }
        }
      };
      void checkSyncStatus();
      return () => {
        cancelled = true;
        clearTimeout(timer);
      };
    }, [isEnterpriseReady, effectiveInstalledForSync, hasSyncedReadyData, stageBAwaitingSync, metaTick]);
    // Automatic VPN / Intranet Network Recovery: quietly re-probe and resume sync when
    // the browser comes back online or becomes visible with unreachable/stale sources (>= 15s cooldown).
    const canAutoNetworkRecovery = isEnterpriseReady && effectiveInstalledForSync === true;
    React.useEffect(() => {
      if (!canAutoNetworkRecovery) return;
      if (typeof window === 'undefined' || typeof document === 'undefined') return;
      if (typeof window.addEventListener !== 'function' || typeof document.addEventListener !== 'function') return;
      let cancelled = false;
      let activeController: AbortController | null = null;
      const runNetworkRecovery = (trigger: 'online' | 'visibilitychange') => {
        if (cancelled || networkRecoveryInFlightRef.current) return;
        if (trigger === 'visibilitychange') {
          if (document.visibilityState !== 'visible') return;
          const badge = adapterBadgeRef.current;
          const hasDegraded = (badge?.unreachableCount ?? 0) > 0 || (badge?.staleCount ?? 0) > 0;
          if (!hasDegraded) return;
        }
        const now = Date.now();
        if (now - lastNetworkRecoveryAtRef.current < NETWORK_RECOVERY_COOLDOWN_MS) return;
        lastNetworkRecoveryAtRef.current = now;
        networkRecoveryInFlightRef.current = true;
        const ac = new AbortController();
        activeController = ac;
        void fetch('/__worknerve_enterprise/network-recovery', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-WorkNerve-Owner-Action': '1'
          },
          cache: 'no-store',
          signal: ac.signal,
          body: JSON.stringify({ trigger })
        })
          .then(res => (res.ok ? res.json().catch(() => null) : null))
          .then((body: any) => {
            if (cancelled || ac.signal.aborted || !body || body.ok === false) return;
            const recovered = Array.isArray(body.recoveredSourceIds) ? body.recoveredSourceIds : [];
            if (recovered.length > 0) {
              setMetaTick(n => n + 1);
            }
          })
          .catch(() => { /* quiet background recovery; never surface noisy errors */ })
          .finally(() => {
            if (activeController === ac) activeController = null;
            networkRecoveryInFlightRef.current = false;
          });
      };
      const onOnline = () => runNetworkRecovery('online');
      const onVisibilityChange = () => runNetworkRecovery('visibilitychange');
      window.addEventListener('online', onOnline);
      document.addEventListener('visibilitychange', onVisibilityChange);
      return () => {
        cancelled = true;
        activeController?.abort();
        window.removeEventListener('online', onOnline);
        document.removeEventListener('visibilitychange', onVisibilityChange);
      };
    }, [canAutoNetworkRecovery]);
    const { state, failure, pendingAction } = snapshot;
    const { control, markSeen, canRemember } = client;
    if (state === 'legacy') return h(AtlasFallback, null);
    if (state === 'ready' && snapshot.view.snapshot.repository)
      return h(Github,{snapshot:snapshot.view.snapshot,revoke:()=>void control('revoke')});
    const effectiveWorkshopPluginActive = adapterMeta.workshopPluginActive ?? modeInfo.workshopPluginActive;
    const openWorkshopPanel = (opts?: { cwd?: string; workspaceId?: string; prompt?: string }) => {
      if (effectiveWorkshopPluginActive === false) return;
      const cleanOpts = opts && typeof opts === 'object' && !('nativeEvent' in opts) && !('preventDefault' in opts)
        ? {
            ...(typeof opts.cwd === 'string' && opts.cwd ? { cwd: opts.cwd } : {}),
            ...(typeof opts.workspaceId === 'string' && opts.workspaceId ? { workspaceId: opts.workspaceId } : {}),
            ...(typeof opts.prompt === 'string' && opts.prompt ? { prompt: opts.prompt } : {})
          }
        : undefined;
      const forwardedOpts = cleanOpts && Object.keys(cleanOpts).length > 0 ? cleanOpts : undefined;
      setOverlayMode('closed');
      setChecklistMode(false);
      if (native && 'openWorkshopPanel' in native && typeof native.openWorkshopPanel === 'function') {
        native.openWorkshopPanel(forwardedOpts);
      } else if (native && 'startWorkshopChat' in native && typeof native.startWorkshopChat === 'function') {
        void native.startWorkshopChat(forwardedOpts);
      } else if (native?.startSession && forwardedOpts?.workspaceId) {
        void native.startSession(forwardedOpts.workspaceId, forwardedOpts.prompt ?? '');
      } else {
        setOverlayMode('popover');
      }
    };
    const handleSetupApplied = (result: ApplyCandidateResult) => {
      setAdapterMeta(prev => ({ ...prev, installed: true }));
      setModeInfo(prev => ({ ...prev, installed: true }));
      const emptyNow = snapshot.state === 'ready'
        && snapshot.view.snapshot.requirements.length === 0
        && (snapshot.view.snapshot.standaloneTasks?.length ?? 0) === 0;
      if (result.needsLoginSourceIds.length > 0 && !emptyNow) {
        suppressAutoPopoverOnceRef.current = false;
        setChecklistMode(true);
        setOverlayMode('popover');
      } else {
        suppressAutoPopoverOnceRef.current = true;
        setChecklistMode(false);
        setOverlayMode('closed');
      }
      setMetaTick(n => n + 1);
    };
    const handleStageBSyncCompleted = () => {
      syncBaselineRunCountRef.current = lastKnownSyncRunCountRef.current;
      syncWaitStartedAtRef.current = Date.now();
      setStageBAwaitingSync(true);
      setMetaTick(n => n + 1);
    };
    const handleSubjectSwitched = () => {
      clearSceneStorage();
      clearRowGroupCache();
      activeViewerKeyRef.current = undefined;
      autoCheckedDigestRef.current = null;
      stageBLockedRef.current = false;
      wasStageBVisibleRef.current = false;
      setStageBLockedForMultiSource(false);
      resetStageBSession();
      setAdapterBadge(undefined);
      setWorkshopWorkflow(undefined);
      setCapabilitiesLoadedForInstalled(null);
      setAdapterMetaLoaded(false);
      setSyncStatusLoaded(false);
      setSyncInFlight(false);
      setStageBAwaitingSync(false);
      setMetaTick(n => n + 1);
      void client.reconnect();
    };
    const handleSubjectSwitchedRef = React.useRef(handleSubjectSwitched);
    handleSubjectSwitchedRef.current = handleSubjectSwitched;
    const handleViewerIdentityChanged = () => {
      setMetaTick(n => n + 1);
      void client.reconnect();
    };
    const handleViewerIdentityChangedRef = React.useRef(handleViewerIdentityChanged);
    handleViewerIdentityChangedRef.current = handleViewerIdentityChanged;
    React.useEffect(() => {
      if (!isEnterpriseReady) return;
      return subscribeEnterpriseEvents(ev => {
        if (ev.type === 'subject-switched') {
          handleSubjectSwitchedRef.current();
        } else if (ev.type === 'viewer-identity-changed') {
          handleViewerIdentityChangedRef.current();
        } else if (ev.type === 'workflow-changed' || ev.type === 'workshop-workflow') {
          setMetaTick(n => n + 1);
        }
      });
    }, [isEnterpriseReady]);
    if (state === 'ready') {
      const snap = snapshot.view.snapshot;
      const viewerKey = snapshot.view.viewer
        ? `${snapshot.view.viewer.binding}:${snapshot.view.viewer.personId}`
        : 'anon';
      if (activeViewerKeyRef.current !== undefined && activeViewerKeyRef.current !== viewerKey) {
        clearSceneStorage();
        clearRowGroupCache();
      }
      activeViewerKeyRef.current = viewerKey;
      const isEnterpriseMode = Boolean(adapterMeta.consoleUrl || modeInfo.enterpriseMode);
      const effectiveConsoleUrl = adapterMeta.consoleUrl ?? (modeInfo.enterpriseMode ? '/__worknerve_enterprise/console' : undefined);
      const effectiveInstalled = adapterMeta.installed ?? (modeInfo.enterpriseMode ? modeInfo.installed : undefined);
      const hasInstalledEnterprise = effectiveInstalled === true;
      const installedCapsLoaded = capabilitiesLoadedForInstalled === true;
      const hasNoSyncedBusinessData = snap.requirements.length === 0
        && (snap.standaloneTasks?.length ?? 0) === 0;
      const showEnterpriseWelcome = isEnterpriseMode
        && effectiveInstalled === false
        && snap.requirements.length === 0
        && (snap.standaloneTasks?.length ?? 0) === 0;
      const effectivePendingLoginCount =
        stageBBridge.cardMounted && stageBBridge.livePendingLoginCount !== null
          ? stageBBridge.livePendingLoginCount
          : (adapterBadge?.pendingLoginCount ?? 0);
      const baseStageBOnboarding = Boolean(
        isEnterpriseMode
        && !showEnterpriseWelcome
        && hasInstalledEnterprise
        && snapshot.view.rows.length === 0
        && hasNoSyncedBusinessData
        && (
          !installedCapsLoaded
          || effectivePendingLoginCount > 0
          || (adapterBadge?.unreachableCount ?? 0) > 0
          || stageBAwaitingSync
        )
      );
      const shouldClearMultiSourceLock =
        stageBBridge.enterMapRequested
        || stageBBridge.batchConnectTriggered
        || (installedCapsLoaded && effectivePendingLoginCount === 0 && stageBBridge.openInlineFormCount === 0);
      const shouldLatchMultiSourceLock =
        !shouldClearMultiSourceLock
        && (baseStageBOnboarding || stageBLockedRef.current || stageBLockedForMultiSource)
        && (effectivePendingLoginCount >= 2 || stageBBridge.openInlineFormCount > 0);
      const activeMultiSourceLock = shouldClearMultiSourceLock
        ? false
        : (shouldLatchMultiSourceLock || stageBLockedRef.current || stageBLockedForMultiSource);
      stageBLockedRef.current = activeMultiSourceLock;
      if (activeMultiSourceLock !== stageBLockedForMultiSource) {
        setStageBLockedForMultiSource(activeMultiSourceLock);
      }
      const keepStageBForMultiSource = Boolean(
        isEnterpriseMode
        && !showEnterpriseWelcome
        && hasInstalledEnterprise
        && !hasNoSyncedBusinessData
        && activeMultiSourceLock
        && (effectivePendingLoginCount >= 1 || stageBBridge.openInlineFormCount > 0)
      );
      const showStageBOnboarding = baseStageBOnboarding || keepStageBForMultiSource;
      if (showStageBOnboarding) {
        wasStageBVisibleRef.current = true;
      } else if (wasStageBVisibleRef.current) {
        wasStageBVisibleRef.current = false;
        stageBLockedRef.current = false;
        queueMicrotask(() => resetStageBSession());
      }
      const enterpriseEmptyPending = Boolean(
        snapshot.view.rows.length === 0
        && hasNoSyncedBusinessData
        && !showEnterpriseWelcome
        && !showStageBOnboarding
        && (
          (!modeLoaded && !adapterMetaLoaded)
          || (isEnterpriseMode && effectiveInstalled === undefined)
          || (isEnterpriseMode && hasInstalledEnterprise && (!installedCapsLoaded || !syncStatusLoaded || syncInFlight || stageBAwaitingSync))
        )
      );
      const liveEpistemic = deriveEpistemicAssessment(snap.dataQuality, {
        offlineCached
      });
      const effectiveAdapterBadge: AdapterTriggerBadge | undefined = effectiveConsoleUrl
        ? (() => {
            const base = adapterBadge ?? { tone: 'quiet' as const };
            const tone: AdapterTriggerBadge['tone'] =
              base.tone === 'err' || liveEpistemic.state === 'drifted'
                ? 'err'
                : base.tone === 'warn' || liveEpistemic.state === 'unknown' || offlineCached
                  ? 'warn'
                  : 'quiet';
            return {
              ...base,
              tone,
              epistemicState: liveEpistemic.hasExplicitQuality ? liveEpistemic.state : base.epistemicState,
              offlineCached,
              watermarkMs: liveEpistemic.watermarkMs ?? base.watermarkMs,
              ttlMs: liveEpistemic.ttlMs ?? base.ttlMs
            };
          })()
        : undefined;
      return h(Surface, {
        key: viewerKey,
        viewerKey,
        activeViewerKeyRef,
        view: snapshot.view, lifetime: snapshot.lifetime, schedule: snapshot.schedule, refreshing: snapshot.refreshing, control, pendingAction, failure, seen: snapshot.seen, markSeen, canRemember,
        dynamicLayers: adapterMeta.layers,
        enterpriseConsoleUrl: effectiveConsoleUrl,
        showStageBOnboarding,
        enterpriseEmptyPending,
        onOpenWorkshop: effectiveConsoleUrl
          ? () => {
              setChecklistMode(false);
              setOverlayMode(prev => (prev === 'popover' ? 'closed' : 'popover'));
            }
          : undefined,
        onOpenConnectionDrawer: effectiveConsoleUrl
          ? () => {
              setChecklistMode(false);
              setOverlayMode('drawer');
            }
          : undefined,
        onStageBSyncCompleted: effectiveConsoleUrl ? handleStageBSyncCompleted : undefined,
        onViewerIdentityChanged: effectiveConsoleUrl ? handleViewerIdentityChanged : undefined,
        onDismissWorkshop: effectiveConsoleUrl
          ? () => {
              setChecklistMode(false);
              setOverlayMode('closed');
            }
          : undefined,
        onStartWorkshopChat: effectiveConsoleUrl && effectiveWorkshopPluginActive !== false ? openWorkshopPanel : undefined,
        onEscalateWorkshopChat: effectiveConsoleUrl && effectiveWorkshopPluginActive !== false ? () => openWorkshopPanel() : undefined,
        onSetupApplied: effectiveConsoleUrl ? handleSetupApplied : undefined,
        workshopInstalled: effectiveConsoleUrl ? effectiveInstalled : undefined,
        workshopPluginActive: effectiveConsoleUrl ? effectiveWorkshopPluginActive : undefined,
        workshopWorkflow: effectiveConsoleUrl ? workshopWorkflow : undefined,
        adapterBadge: effectiveAdapterBadge,
        workshopOverlay: overlayMode !== 'closed' && effectiveConsoleUrl
          ? h(WorkshopStudio, {
              key: overlayMode,
              surfaceMode: overlayMode,
              checklistMode,
              workshopPluginActive: effectiveWorkshopPluginActive,
              onClose: () => { setOverlayMode('closed'); setChecklistMode(false); setMetaTick(n => n + 1); },
              onOpenSpaceDrawer: () => { setChecklistMode(false); setOverlayMode('drawer'); },
              onGoToChat: native ? () => { setOverlayMode('closed'); setChecklistMode(false); native.exit(); } : undefined,
              onStartWorkshopChat: effectiveWorkshopPluginActive !== false
                ? openWorkshopPanel
                : undefined,
              onSyncCompleted: () => setMetaTick(n => n + 1),
              onSubjectSwitched: handleSubjectSwitched,
              onViewerIdentityChanged: handleViewerIdentityChanged
            })
          : null
      });
    }
    activeViewerKeyRef.current = undefined;
    const revoked = state === 'revoked', retryRevoke = state === 'revoke-failed';
    const checkingMode = revoked && !modeLoaded;
    const busy = state === 'loading' || state === 'recovering' || state === 'revoking' || checkingMode;
    const isEnterpriseFirstRun = revoked && modeLoaded && modeInfo.enterpriseMode && !modeInfo.installed;
    const isEnterpriseRevoked = revoked && modeLoaded && modeInfo.enterpriseMode && modeInfo.installed;
    const effectivePanelState = checkingMode ? 'loading' : state;
    const [title, note] = checkingMode
      ? [msg('正在核对工作区状态…'), '']
      : isEnterpriseFirstRun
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
    return h('section', { className: 'wn', lang: language, 'data-theme': dark ? 'dark' : 'light', 'data-mp-state': effectivePanelState },
      h('style', null, styles + floatStyles),
      h('div', { className: 'wn-status', 'data-mp-state-panel': effectivePanelState, role: 'status' },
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
              if (isEnterpriseFirstRun || isEnterpriseRevoked) autoReconnectAfterGrantRef.current = true;
              void control('grant');
            } else if (retryRevoke) void control('revoke');
            else void client.reconnect();
          } }, primaryLabel)));
  };
}
