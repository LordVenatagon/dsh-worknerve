// Lightweight Enterprise Adapter Connection Checklist & Transparent Popover.
// Replaces the heavy full-page Workshop Studio overlay drawer with a compact,
// floating popover card anchored below the topbar:
//   - 4-state health header (`安装` / `信任` / `个人认证` / `运行健康`)
//   - Tab 1 (`sources`): Compact connection checklist with 1-click Token / Browser
//     SSO login, freshness/staleness & KnowledgeGuard quarantined group indicators,
//     and sync controls.
//   - Tab 2 (`adapter`): Transparent view of installed Adapter contents (package ID,
//     version, SHA-256 digest, topology, correlation rules, enterprise standards,
//     custom layers, L2 customModules & validationReport summary) plus feedback,
//     subject switch, safe rollback, leaveSpace, and Workshop candidate approvals.

import type { WorkbenchReact } from '../../atlas/WorkbenchApp.ts';
import { msg } from '../i18n/locale.ts';

type PopoverTab = 'sources' | 'adapter';

type CandidateSummary = {
  fileName: string;
  manifestPath: string;
  packageId: string;
  packageVersion: string;
  digest: string;
  topologyCount: number;
  platforms: string[];
  layerCount: number;
  standardCount: number;
  alreadyInstalled: boolean;
};

type OnboardingItem = {
  sourceInstanceId: string;
  instanceId?: string;
  pluginId: string;
  label?: string;
  authMode?: string;
  authChannel: 'Auth-A' | 'Auth-B' | 'Auth-C' | string;
  status?: 'ready' | 'action-required' | 'expired';
  actionRequired?: string;
  guidance?: string;
};

type CustomModuleSummary = {
  entry: string;
  kind?: string;
  pluginId?: string;
  sha256?: string;
  description?: string;
};

type ValidationReportSummary = {
  passed: boolean;
  totalCases?: number;
  passedCases?: number;
  failedCases?: number;
  summary?: string;
  validatedAt?: string;
  limitations?: string[];
};

type AdapterDetails = {
  packageId: string;
  packageVersion: string;
  digest: string;
  approvedBy?: string;
  approvedAt?: string;
  installedAt?: string;
  installedPluginName?: string | null;
  protocolVersion?: string;
  sdkVersion?: string;
  topology: Array<{
    instanceId?: string;
    sourceInstanceId: string;
    pluginId: string;
    pluginVersion?: string;
    label: string;
    environment?: string | null;
    targetPlatformVersion?: string | null;
    authMode: string;
    allowedHosts: string[];
    allowedOperations: string[];
  }>;
  correlationRules: Array<{
    ruleId: string;
    description: string;
    fromKinds: string[];
    targetKind: string;
    relationType: string;
    matchMode: string;
    sourceField?: string;
    pattern?: string | null;
  }>;
  standards: Array<{
    standardId: string;
    category: string;
    title: string;
    summary?: string;
    rules: string[];
  }>;
  authorities?: Array<{
    declarationId: string;
    sourceInstanceId: string;
    entityKind: string;
    authoritativeFields: string[];
  }>;
  layers: Array<{
    layerId: string;
    title: string;
    description?: string;
    presentation: string;
    defaultVisible?: boolean;
  }>;
  customModules?: CustomModuleSummary[];
  validationReport?: ValidationReportSummary | null;
};

export type CapabilitiesPayload = {
  ok?: boolean;
  installation?: {
    installed: boolean;
    enterprise?: { packageId: string; packageVersion: string; digest: string };
    systemPackages?: Array<{ systemId: string; packageId: string; packageVersion: string; digest: string }>;
  };
  trust?: {
    verified: boolean;
    digest?: string;
    approvedBy?: string;
    approvedAt?: string;
    knownBadCount: number;
  };
  personalAuth?: Array<{
    sourceInstanceId: string;
    label: string;
    authMode: 'token' | 'browser-session' | 'public' | string;
    status: 'ready' | 'action-required' | 'expired';
    expiresAt?: string;
  }>;
  runtimeHealth?: {
    sources: Array<{
      sourceInstanceId: string;
      status: 'fresh' | 'stale' | 'unknown';
      lastObservedAt?: string;
      reason?: string;
    }>;
    quarantinedGroups: Array<{
      groupKey: string;
      reason: string;
      feedbackId?: string;
      quarantinedAt?: string;
    }>;
  };
  personalPerceptionRulesCount?: number;
  openFeedbackCount?: number;
  adapterDetails?: Partial<AdapterDetails> | null;
  currentSubject?: string;
  availableSubjects?: string[];
};

type OverviewPayload = {
  ok: boolean;
  authorized: boolean;
  subject: string;
  workshopPluginActive?: boolean;
  installedPluginName?: string | null;
  artifactOutputDir?: string;
  installed: {
    packageId: string;
    packageVersion: string;
    digest: string;
    approvedBy: string;
    approvedAt: string;
    topologyCount: number;
  } | null;
  adapterDetails?: AdapterDetails | null;
  schedule?: {
    intervalSec: number;
    lastSyncAt?: string;
    lastSyncOk?: boolean;
    runCount: number;
    inFlight: boolean;
    expiredAuthSources: string[];
  };
  onboarding: OnboardingItem[];
  layers: Array<{ layerId: string; title: string; scope: string; presentation: string; itemCount: number }>;
  standards: Array<{ standardId: string; category: string; title: string; rules: string[] }>;
  candidates: CandidateSummary[];
};

export interface WorkshopStudioProps {
  onClose: () => void;
  onGoToChat?: () => void;
  onStartWorkshopChat?: () => void;
  onSyncCompleted?: () => void;
  initialTab?: PopoverTab;
  checklistMode?: boolean;
}

export function createWorkshopStudio(React: WorkbenchReact) {
  const h = React.createElement;

  return function AdapterPopover({
    onClose,
    onGoToChat,
    onStartWorkshopChat,
    onSyncCompleted,
    initialTab,
    checklistMode
  }: WorkshopStudioProps) {
    const [tab, setTab] = React.useState<PopoverTab>(initialTab ?? 'sources');
    const [overview, setOverview] = React.useState<OverviewPayload | null>(null);
    const [caps, setCaps] = React.useState<CapabilitiesPayload | null>(null);
    const [loading, setLoading] = React.useState(true);
    const [busy, setBusy] = React.useState(false);
    const [banner, setBanner] = React.useState<{ tone: 'info' | 'ok' | 'err'; text: string } | null>(null);
    const [approver, setApprover] = React.useState('owner');
    const [previewMap, setPreviewMap] = React.useState<Record<string, unknown>>({});
    const [secretInputs, setSecretInputs] = React.useState<Record<string, string>>({});
    const [expandedAuth, setExpandedAuth] = React.useState<Record<string, boolean>>({});
    const [intervalSec, setIntervalSec] = React.useState<number>(0);
    const [feedbackOpen, setFeedbackOpen] = React.useState(false);
    const [feedbackCategory, setFeedbackCategory] = React.useState<'personal-preference' | 'enterprise-semantic-error'>('personal-preference');
    const [feedbackSummary, setFeedbackSummary] = React.useState('');
    const [feedbackGroupKey, setFeedbackGroupKey] = React.useState('');
    const [confirmLeave, setConfirmLeave] = React.useState(false);
    const [customSubject, setCustomSubject] = React.useState('');
    const popRef = React.useRef<HTMLElement | null>(null);

    // Non-blocking dismissal on Escape or clicking outside the popover card
    // (never intercepts pointer events to topbar controls or the map canvas).
    React.useEffect(() => {
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') onClose();
      };
      const onPointerDown = (e: PointerEvent) => {
        if (!(e.target instanceof Node)) return;
        if (popRef.current?.contains(e.target)) return;
        if (e.target instanceof Element && e.target.closest('[data-open-workshop]')) return;
        onClose();
      };
      document.addEventListener('keydown', onKeyDown);
      document.addEventListener('pointerdown', onPointerDown);
      return () => {
        document.removeEventListener('keydown', onKeyDown);
        document.removeEventListener('pointerdown', onPointerDown);
      };
    }, [onClose]);

    async function loadState() {
      setLoading(true);
      try {
        const [capRes, ovRes] = await Promise.all([
          fetch('/__worknerve_enterprise/capabilities', { credentials: 'same-origin', cache: 'no-store' }).catch(() => null),
          fetch('/__worknerve_enterprise/overview', { credentials: 'same-origin', cache: 'no-store' }).catch(() => null)
        ]);
        const capData = capRes && capRes.ok ? ((await capRes.json()) as CapabilitiesPayload) : null;
        const ovData = ovRes && ovRes.ok ? ((await ovRes.json()) as OverviewPayload) : null;
        if (capData) setCaps(capData);
        if (ovData?.ok) {
          setOverview(ovData);
          setIntervalSec(ovData.schedule?.intervalSec ?? 0);
          if (!initialTab && !checklistMode && !ovData.installed && !capData?.installation?.installed) {
            setTab('adapter');
          }
        } else if (!capData) {
          setBanner({ tone: 'err', text: msg('无法读取企业 Adapter 状态，请确认插件已启用。') });
        }
      } catch (err) {
        setBanner({ tone: 'err', text: err instanceof Error ? err.message : msg('读取状态失败') });
      } finally {
        setLoading(false);
      }
    }

    React.useEffect(() => {
      void loadState();
    }, []);

    async function postEnterprise(path: string, body: Record<string, unknown>, okMessage?: string) {
      setBusy(true);
      try {
        const res = await fetch('/__worknerve_enterprise' + path, {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-WorkNerve-Owner-Action': '1'
          },
          body: JSON.stringify(body)
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data?.ok !== false) {
          if (okMessage) setBanner({ tone: 'ok', text: okMessage });
          await loadState();
          return data;
        }
        const errMsg = data?.error?.message || data?.error || data?.reason || data?.code || `HTTP ${res.status}`;
        setBanner({ tone: 'err', text: String(errMsg) });
        return data;
      } catch (err) {
        setBanner({ tone: 'err', text: err instanceof Error ? err.message : msg('操作失败') });
        return { ok: false };
      } finally {
        setBusy(false);
      }
    }

    async function runPreview(manifestPath: string) {
      const data = await postEnterprise('/owner/preview-candidate', { manifestPath }, msg('试跑预览完成，请核对下方映射样例后再批准。'));
      if (data?.ok) {
        setPreviewMap(prev => ({ ...prev, [manifestPath]: data.data ?? data }));
      }
    }

    async function runApprove(manifestPath: string, digest: string) {
      const who = approver.trim() || 'owner';
      const data = await postEnterprise(
        '/owner/approve-install',
        { manifestPath, approvedDigest: digest, approvedBy: who, packageAsPlugin: true },
        msg('已批准并热生效！同时已打包为独立企业 Adapter 插件包。现在请完成各平台登录/凭据配置并同步。')
      );
      if (data?.ok) {
        setTab('sources');
        onSyncCompleted?.();
      }
    }

    async function runSync() {
      const data = await postEnterprise('/owner/sync', {}, msg('同步完成！业务地图与会话需求简要已更新为最新事实。'));
      if (data?.ok) onSyncCompleted?.();
    }

    async function submitFeedback() {
      const summary = feedbackSummary.trim();
      if (!summary || busy) return;
      const payload: Record<string, unknown> = {
        summary,
        category: feedbackCategory,
        ...(feedbackGroupKey.trim() ? { groupKey: feedbackGroupKey.trim() } : {})
      };
      const res = await postEnterprise('/feedback', payload, msg('已提交反馈并完成自动分流。'));
      if (res?.ok !== false) {
        setFeedbackSummary('');
        setFeedbackGroupKey('');
        setFeedbackOpen(false);
        onSyncCompleted?.();
      }
    }

    async function switchSubject(nextSubject: string) {
      const cleaned = nextSubject.trim();
      if (!cleaned || busy) return;
      const res = await postEnterprise('/switch-subject', { subject: cleaned }, msg('已切换当前成员身份：') + cleaned);
      if (res?.ok !== false) {
        setCustomSubject('');
        onSyncCompleted?.();
      }
    }

    async function runRollback() {
      const res = await postEnterprise('/rollback', {}, msg('已回滚至上一已批准的稳定 Adapter 版本。'));
      if (res?.ok !== false) onSyncCompleted?.();
    }

    async function runLeaveSpace() {
      const res = await postEnterprise('/leave-space', { subject: currentSubject }, msg('已退出当前企业空间并原子清理本机缓存与凭据。'));
      if (res?.ok !== false) {
        setConfirmLeave(false);
        onSyncCompleted?.();
      }
    }

    // Merge capability + overview data cleanly.
    const installedPkg = caps?.installation?.enterprise ?? overview?.installed ?? null;
    const isInstalled = Boolean(caps?.installation?.installed ?? installedPkg);
    const trust = caps?.trust;
    const currentSubject = caps?.currentSubject ?? overview?.subject ?? 'local-member';
    const availableSubjects = Array.isArray(caps?.availableSubjects) && caps.availableSubjects.length > 0
      ? caps.availableSubjects
      : [currentSubject];
    const runtimeSources = caps?.runtimeHealth?.sources ?? [];
    const runtimeSourceById = new Map(runtimeSources.map(s => [s.sourceInstanceId, s]));
    const quarantinedGroups = caps?.runtimeHealth?.quarantinedGroups ?? [];
    const expiredSet = new Set(overview?.schedule?.expiredAuthSources ?? []);

    // Build unified source checklist combining capabilities.personalAuth and overview.onboarding.
    const onboardingById = new Map((overview?.onboarding ?? []).map(o => [o.sourceInstanceId, o]));
    const sourceRows: Array<{
      sourceInstanceId: string;
      label: string;
      pluginId: string;
      authMode: string;
      authChannel: string;
      status: 'ready' | 'action-required' | 'expired';
      expiresAt?: string;
    }> = [];
    const seenSources = new Set<string>();
    for (const pa of caps?.personalAuth ?? []) {
      seenSources.add(pa.sourceInstanceId);
      const ob = onboardingById.get(pa.sourceInstanceId);
      sourceRows.push({
        sourceInstanceId: pa.sourceInstanceId,
        label: pa.label || ob?.label || pa.sourceInstanceId,
        pluginId: ob?.pluginId ?? pa.authMode,
        authMode: pa.authMode,
        authChannel: ob?.authChannel ?? (pa.authMode === 'browser-session' ? 'Auth-B' : pa.authMode === 'public' ? 'Public' : 'Auth-A'),
        status: expiredSet.has(pa.sourceInstanceId) ? 'expired' : pa.status,
        expiresAt: pa.expiresAt
      });
    }
    for (const ob of overview?.onboarding ?? []) {
      if (seenSources.has(ob.sourceInstanceId)) continue;
      seenSources.add(ob.sourceInstanceId);
      const isExp = expiredSet.has(ob.sourceInstanceId) || ob.status === 'expired';
      sourceRows.push({
        sourceInstanceId: ob.sourceInstanceId,
        label: ob.label || ob.sourceInstanceId,
        pluginId: ob.pluginId,
        authMode: ob.authMode ?? (ob.authChannel === 'Auth-B' ? 'browser-session' : 'token'),
        authChannel: ob.authChannel,
        status: isExp ? 'expired' : ob.status === 'ready' || ob.authMode === 'public' ? 'ready' : 'action-required'
      });
    }

    const unauthCount = sourceRows.filter(s => s.authMode !== 'public' && s.status !== 'ready').length;
    const staleCount = runtimeSources.filter(s => s.status === 'stale').length;

    const rawDetails: Partial<AdapterDetails> | null =
      (caps?.adapterDetails && Object.keys(caps.adapterDetails).length > 0 ? caps.adapterDetails : null)
      ?? overview?.adapterDetails
      ?? null;
    const topology = rawDetails?.topology ?? overview?.adapterDetails?.topology ?? [];
    const correlationRules = rawDetails?.correlationRules ?? overview?.adapterDetails?.correlationRules ?? [];
    const standards = rawDetails?.standards ?? overview?.adapterDetails?.standards ?? [];
    const layers = rawDetails?.layers ?? overview?.adapterDetails?.layers ?? [];
    const customModules = rawDetails?.customModules ?? [];
    const validationReport = rawDetails?.validationReport ?? null;
    const digest = installedPkg?.digest ?? trust?.digest ?? overview?.adapterDetails?.digest ?? '';

    const candidates = overview?.candidates ?? [];
    const pendingCandidates = candidates.filter(c => !c.alreadyInstalled);
    const workshopActive = overview?.workshopPluginActive === true;

    return h('div', { className: 'wn-adapter-pop-wrap' },
      h('section', {
        ref: popRef,
        role: 'dialog',
        className: 'wn-adapter-pop',
        'data-workshop-studio': '',
        'data-checklist-mode': checklistMode ? 'true' : undefined,
        'aria-label': msg('企业 Adapter 与数据源连接')
      },
        // Compact header
        h('header', { className: 'wn-ap-head' },
          h('div', { className: 'wn-ap-title' },
            h('strong', null, checklistMode ? msg('连接检查单') : msg('企业 Adapter 与连接')),
            h('span', { className: 'wn-ap-pill ' + (isInstalled ? 'ok' : 'warn') },
              installedPkg ? `${installedPkg.packageId}@${installedPkg.packageVersion}` : msg('未安装')),
            overview?.installedPluginName && h('span', {
              className: 'wn-ap-pill info',
              'data-installed-plugin-badge': ''
            }, overview.installedPluginName)),
          h('div', { className: 'wn-ap-actions' },
            h('button', { type: 'button', onClick: () => void loadState(), disabled: loading || busy, title: msg('刷新') }, msg('刷新')),
            workshopActive && onStartWorkshopChat && h('button', {
              type: 'button',
              'data-start-workshop-chat': '',
              onClick: onStartWorkshopChat
            }, isInstalled ? msg('改造 Adapter') : msg('构建 Adapter')),
            onGoToChat && h('button', { type: 'button', onClick: onGoToChat, 'data-studio-go-chat': '' }, msg('对话')),
            h('button', { type: 'button', className: 'wn-ap-close', onClick: onClose, 'data-studio-close': '', 'aria-label': msg('关闭') }, '×'))),

        // 4-state health strip (`安装` / `信任` / `个人认证` / `运行健康`)
        h('div', { className: 'wn-ap-health', 'data-adapter-health-strip': '' },
          h('div', { className: 'wn-ap-hcell', 'data-health-axis': 'installation' },
            h('small', null, msg('安装')),
            h('b', { className: isInstalled ? 'ok' : 'warn' },
              isInstalled ? (installedPkg?.packageVersion ?? msg('已安装')) : msg('未安装'))),
          h('div', { className: 'wn-ap-hcell', 'data-health-axis': 'trust' },
            h('small', null, msg('信任')),
            h('b', { className: trust?.verified ? 'ok' : isInstalled ? 'info' : 'warn' },
              trust?.verified
                ? msg('已签名校验')
                : digest
                  ? digest.slice(0, 10) + '…'
                  : msg('待审批'))),
          h('div', { className: 'wn-ap-hcell', 'data-health-axis': 'personalAuth' },
            h('small', null, msg('个人认证')),
            h('b', { className: unauthCount > 0 ? 'warn' : 'ok' },
              sourceRows.length === 0
                ? msg('无来源')
                : unauthCount > 0
                  ? `${unauthCount} ${msg('项待认证')}`
                  : `${sourceRows.length}/${sourceRows.length} ${msg('就绪')}`)),
          h('div', { className: 'wn-ap-hcell', 'data-health-axis': 'runtimeHealth' },
            h('small', null, msg('运行健康')),
            h('b', { className: quarantinedGroups.length > 0 ? 'err' : staleCount > 0 ? 'warn' : 'ok' },
              quarantinedGroups.length > 0
                ? `${quarantinedGroups.length} ${msg('隔离')}`
                : staleCount > 0
                  ? `${staleCount} ${msg('陈旧')}`
                  : msg('健康')))),

        // Compact tab bar
        h('nav', { className: 'wn-ap-tabs', role: 'tablist' },
          h('button', {
            type: 'button',
            role: 'tab',
            'aria-selected': tab === 'sources',
            'data-studio-tab': 'sources',
            className: 'wn-ap-tab' + (tab === 'sources' ? ' active' : ''),
            onClick: () => setTab('sources')
          }, msg('连接检查单') + (unauthCount > 0 ? ` (${unauthCount})` : sourceRows.length ? ` (${sourceRows.length})` : '')),
          h('button', {
            type: 'button',
            role: 'tab',
            'aria-selected': tab === 'adapter',
            'data-studio-tab': 'adapter',
            className: 'wn-ap-tab' + (tab === 'adapter' ? ' active' : ''),
            onClick: () => setTab('adapter')
          }, msg('Adapter 透明总览') + (pendingCandidates.length ? ` (${pendingCandidates.length})` : ''))),

        banner && h('div', { className: 'wn-ap-banner ' + banner.tone, role: 'status', 'data-studio-banner': '' },
          h('span', null, banner.text),
          h('button', { type: 'button', onClick: () => setBanner(null), 'aria-label': msg('关闭') }, '×')),

        h('div', { className: 'wn-ap-body' },
          // TAB 1: Compact Connection Checklist & Health
          tab === 'sources' && h('div', { className: 'wn-ap-stack' },
            // Sync + subject strip
            h('div', { className: 'wn-ap-row between' },
              h('small', { className: 'wn-ap-muted' },
                `${msg('成员')}: ${currentSubject}` +
                (overview?.schedule?.lastSyncAt ? ` · ${msg('上次同步')} ${overview.schedule.lastSyncAt.slice(11, 19)}` : '')),
              h('div', { className: 'wn-ap-row' },
                h('button', {
                  type: 'button',
                  disabled: busy || !isInstalled,
                  'data-studio-check': '',
                  onClick: () => void postEnterprise('/owner/check', {}, msg('连通性检查已完成。'))
                }, msg('检查连通')),
                h('button', {
                  type: 'button',
                  className: 'wn-ap-primary',
                  disabled: busy || !isInstalled || overview?.authorized === false,
                  'data-studio-sync': '',
                  onClick: () => void runSync()
                }, msg('立即同步')))),

            // Source connection checklist
            sourceRows.length === 0
              ? h('div', { className: 'wn-ap-empty' },
                  h('p', null, isInstalled ? msg('当前 Adapter 未声明需要个人认证的数据源。') : msg('尚未安装企业 Adapter。点击「Adapter 透明总览」查看或通过对话构建。')))
              : h('div', { className: 'wn-ap-list' },
                  sourceRows.map(item => {
                    const isPublic = item.authMode === 'public';
                    const isReady = isPublic || item.status === 'ready';
                    const isExpired = item.status === 'expired';
                    const health = runtimeSourceById.get(item.sourceInstanceId);
                    const inputVal = secretInputs[item.sourceInstanceId] ?? '';
                    const showInput = expandedAuth[item.sourceInstanceId] || !isReady;
                    return h('div', {
                      key: item.sourceInstanceId,
                      className: 'wn-ap-item',
                      'data-source-card': item.sourceInstanceId
                    },
                      h('div', { className: 'wn-ap-row between' },
                        h('div', { className: 'wn-ap-row' },
                          h('strong', null, item.label),
                          h('span', { className: 'wn-ap-pill' }, item.pluginId),
                          health?.status === 'stale' && h('span', {
                            className: 'wn-ap-pill warn',
                            title: health.reason || msg('来源陈旧')
                          }, msg('陈旧'))),
                        h('div', { className: 'wn-ap-row' },
                          h('span', { className: 'wn-ap-pill ' + (isReady ? 'ok' : isExpired ? 'err' : 'warn') },
                            isPublic ? msg('免凭据') : isExpired ? msg('已过期') : isReady ? msg('✓ 就绪') : msg('待认证')),
                          !isPublic && isReady && h('button', {
                            type: 'button',
                            className: 'wn-ap-link',
                            onClick: () => setExpandedAuth(p => ({ ...p, [item.sourceInstanceId]: !p[item.sourceInstanceId] }))
                          }, showInput ? msg('收起') : msg('更新')))),

                      !isPublic && showInput && (item.authMode === 'browser-session' || item.authChannel === 'Auth-B') && h('div', { className: 'wn-ap-stack-xs' },
                        h('div', { className: 'wn-ap-row' },
                          h('button', {
                            type: 'button',
                            className: 'wn-ap-primary',
                            disabled: busy,
                            'data-cred-renew-browser': item.sourceInstanceId,
                            onClick: () => void postEnterprise('/owner/renew-cookie', {
                              sourceInstanceId: item.sourceInstanceId,
                              headed: true
                            }, `${msg('已完成浏览器登录捕获：')}${item.label}`)
                          }, msg('一键浏览器登录')),
                          h('input', {
                            type: 'password',
                            value: inputVal,
                            placeholder: msg('或粘贴 Cookie Header…'),
                            'data-cred-input': item.sourceInstanceId,
                            onChange: (e: any) => setSecretInputs(p => ({ ...p, [item.sourceInstanceId]: e.target.value }))
                          }),
                          h('button', {
                            type: 'button',
                            disabled: busy || !inputVal.trim(),
                            'data-cred-save': item.sourceInstanceId,
                            onClick: async () => {
                              const res = await postEnterprise('/owner/credential', {
                                sourceInstanceId: item.sourceInstanceId,
                                mode: 'browser-session',
                                cookieHeader: inputVal.trim()
                              }, `${msg('已保存会话 Cookie：')}${item.label}`);
                              if (res?.ok !== false) {
                                setSecretInputs(p => ({ ...p, [item.sourceInstanceId]: '' }));
                                setExpandedAuth(p => ({ ...p, [item.sourceInstanceId]: false }));
                              }
                            }
                          }, msg('保存')))),

                      !isPublic && showInput && item.authMode !== 'browser-session' && item.authChannel !== 'Auth-B' && h('div', { className: 'wn-ap-row' },
                        h('input', {
                          type: 'password',
                          value: inputVal,
                          placeholder: msg('粘贴只读 PAT / API Token（直写加密 SQLite）…'),
                          'data-cred-input': item.sourceInstanceId,
                          onChange: (e: any) => setSecretInputs(p => ({ ...p, [item.sourceInstanceId]: e.target.value }))
                        }),
                        h('button', {
                          type: 'button',
                          className: 'wn-ap-primary',
                          disabled: busy || !inputVal.trim(),
                          'data-cred-save': item.sourceInstanceId,
                          onClick: async () => {
                            const res = await postEnterprise('/owner/credential', {
                              sourceInstanceId: item.sourceInstanceId,
                              mode: 'token',
                              secret: inputVal.trim()
                            }, `${msg('已保存只读 Token：')}${item.label}`);
                            if (res?.ok !== false) {
                              setSecretInputs(p => ({ ...p, [item.sourceInstanceId]: '' }));
                              setExpandedAuth(p => ({ ...p, [item.sourceInstanceId]: false }));
                            }
                          }
                        }, msg('保存 Token'))));
                  })),

            // KnowledgeGuard Quarantined Groups
            quarantinedGroups.length > 0 && h('div', { className: 'wn-ap-quarantine', 'data-quarantined-groups': '' },
              h('strong', null, msg('KnowledgeGuard 局部隔离组') + ` (${quarantinedGroups.length})`),
              h('small', { className: 'wn-ap-muted' }, msg('仅隔离受影响分组，其余健康数据正常展示。')),
              quarantinedGroups.map(q =>
                h('div', { key: q.groupKey, className: 'wn-ap-qrow', 'data-quarantine-group': q.groupKey },
                  h('span', { className: 'wn-ap-pill err' }, q.groupKey),
                  h('span', null, q.reason)))),

            // Background schedule compact row
            h('div', { className: 'wn-ap-row between wn-ap-foot-row' },
              h('label', { className: 'wn-ap-inline' },
                msg('定时同步'),
                h('select', {
                  value: String(intervalSec),
                  onChange: (e: any) => {
                    const next = Number(e.target.value) || 0;
                    setIntervalSec(next);
                    void postEnterprise('/owner/schedule', { intervalSec: next },
                      next > 0 ? `${msg('已启用定时同步：')}${next}s` : msg('已切换为手动同步'));
                  }
                },
                  h('option', { value: '0' }, msg('仅手动')),
                  h('option', { value: '60' }, msg('每 60 秒')),
                  h('option', { value: '300' }, msg('每 5 分钟')),
                  h('option', { value: '900' }, msg('每 15 分钟')))),
              h('small', { className: 'wn-ap-muted' },
                `${msg('个人规则')} ${caps?.personalPerceptionRulesCount ?? 0} · ${msg('待处理反馈')} ${caps?.openFeedbackCount ?? 0}`))),

          // TAB 2: Transparent Adapter Overview + Governance Controls
          tab === 'adapter' && h('div', { className: 'wn-ap-stack' },
            h('div', { className: 'wn-ap-card', 'data-adapter-details-card': '' },
              h('div', { className: 'wn-ap-row between' },
                h('strong', null, msg('已安装企业 Adapter 透明档案')),
                digest && h('code', { className: 'wn-ap-digest', title: digest }, 'sha256:' + digest.slice(0, 16) + '…')),
              !isInstalled
                ? h('small', { className: 'wn-ap-muted' },
                    workshopActive
                      ? msg('尚未安装企业 Adapter。点右上角「构建 Adapter」在对话中直接组装并打包。')
                      : msg('尚未安装企业 Adapter。请安装团队分发的 @worknerve-enterprise/* 插件包。'))
                : h('div', { className: 'wn-ap-stack-xs' },
                    trust?.approvedBy && h('small', { className: 'wn-ap-muted' },
                      `${msg('审批人')}: ${trust.approvedBy}` +
                      (trust.approvedAt ? ` · ${trust.approvedAt.slice(0, 19)}` : '') +
                      (trust.knownBadCount > 0 ? ` · ${msg('已拦截已知坏包')} ${trust.knownBadCount}` : '')),

                    // Validation report summary
                    validationReport && h('div', {
                      className: 'wn-ap-val ' + (validationReport.passed ? 'ok' : 'err'),
                      'data-validation-report': ''
                    },
                      h('strong', null, validationReport.passed ? msg('✓ 独立验证通过') : msg('✕ 独立验证未通过')),
                      h('small', null,
                        validationReport.summary ||
                        (typeof validationReport.totalCases === 'number'
                          ? `${validationReport.passedCases ?? 0}/${validationReport.totalCases} 用例通过`
                          : ''))),

                    // Topology summary
                    topology.length > 0 && h('details', { open: true },
                      h('summary', null, `${msg('接入拓扑')} (${topology.length})`),
                      h('div', { className: 'wn-ap-list' },
                        topology.map(t =>
                          h('div', { key: t.sourceInstanceId, className: 'wn-ap-mini' },
                            h('div', { className: 'wn-ap-row between' },
                              h('strong', null, `${t.label || t.sourceInstanceId} (${t.pluginId})`),
                              h('span', { className: 'wn-ap-pill info' }, t.authMode)),
                            h('small', { className: 'wn-ap-muted' },
                              `${t.allowedHosts.join(', ')} · ${t.allowedOperations.join(', ')}`))))),

                    // Correlation rules
                    correlationRules.length > 0 && h('details', null,
                      h('summary', null, `${msg('跨平台关联规则')} (${correlationRules.length})`),
                      h('div', { className: 'wn-ap-list' },
                        correlationRules.map(r =>
                          h('div', { key: r.ruleId, className: 'wn-ap-mini' },
                            h('strong', null, r.description || r.ruleId),
                            h('small', { className: 'wn-ap-muted' },
                              `${r.fromKinds.join(', ')} → ${r.targetKind} (${r.relationType}/${r.matchMode})`))))),

                    // Enterprise standards
                    standards.length > 0 && h('details', null,
                      h('summary', null, `${msg('生效企业规范')} (${standards.length})`),
                      h('div', { className: 'wn-ap-list' },
                        standards.map(s =>
                          h('div', { key: s.standardId, className: 'wn-ap-mini' },
                            h('strong', null, `[${s.category}] ${s.title}`),
                            h('small', { className: 'wn-ap-muted' }, s.rules.join('；')))))),

                    // Custom layers
                    layers.length > 0 && h('details', null,
                      h('summary', null, `${msg('自定义图层')} (${layers.length})`),
                      h('div', { className: 'wn-ap-chips' },
                        layers.map(l =>
                          h('span', { key: l.layerId, className: 'wn-ap-pill ok' }, `${l.title} (${l.presentation})`)))),

                    // Custom L2 modules
                    customModules.length > 0 && h('details', { open: true, 'data-custom-modules': '' },
                      h('summary', null, `${msg('L2 自定义模块')} (${customModules.length})`),
                      h('div', { className: 'wn-ap-list' },
                        customModules.map(m =>
                          h('div', { key: m.entry, className: 'wn-ap-mini' },
                            h('strong', null, m.entry),
                            h('small', { className: 'wn-ap-muted wn-ap-mono' },
                              [m.kind, m.pluginId, m.sha256 ? m.sha256.slice(0, 14) + '…' : ''].filter(Boolean).join(' · ')))))))),

            // Candidate packages (Workshop)
            candidates.length > 0 && h('div', { className: 'wn-ap-card' },
              h('div', { className: 'wn-ap-row between' },
                h('strong', null, msg('候选制品审批')),
                h('input', {
                  type: 'text',
                  value: approver,
                  placeholder: msg('审批人'),
                  'data-studio-approver': '',
                  className: 'wn-ap-sm-input',
                  onChange: (e: any) => setApprover(e.target.value)
                })),
              h('div', { className: 'wn-ap-list' },
                candidates.map(cand => {
                  const previewData = previewMap[cand.manifestPath];
                  return h('div', { key: cand.manifestPath, className: 'wn-ap-item', 'data-candidate-pkg': cand.packageId },
                    h('div', { className: 'wn-ap-row between' },
                      h('strong', null, `${cand.packageId}@${cand.packageVersion}`),
                      cand.alreadyInstalled && h('span', { className: 'wn-ap-pill ok' }, msg('已生效'))),
                    h('small', { className: 'wn-ap-muted wn-ap-mono' }, 'SHA-256: ' + cand.digest.slice(0, 28) + '…'),
                    h('div', { className: 'wn-ap-row' },
                      h('button', {
                        type: 'button',
                        disabled: busy,
                        'data-studio-preview': cand.packageId,
                        onClick: () => void runPreview(cand.manifestPath)
                      }, msg('试跑预览')),
                      h('button', {
                        type: 'button',
                        className: 'wn-ap-primary',
                        disabled: busy,
                        'data-studio-approve': cand.packageId,
                        onClick: () => void runApprove(cand.manifestPath, cand.digest)
                      }, cand.alreadyInstalled ? msg('重新打包生效') : msg('批准并打包'))),
                    previewData && h('pre', { className: 'wn-ap-code', 'data-studio-preview-result': cand.packageId },
                      JSON.stringify(previewData, null, 2)));
                }))),

            // Governance controls: feedback, switch-subject, rollback, leaveSpace
            h('div', { className: 'wn-ap-card', 'data-adapter-governance': '' },
              h('strong', null, msg('反馈、账号与生命周期控制')),

              // Switch subject
              h('div', { className: 'wn-ap-row' },
                h('label', { className: 'wn-ap-inline' },
                  msg('当前成员'),
                  h('select', {
                    value: currentSubject,
                    'data-subject-select': '',
                    disabled: busy,
                    onChange: (e: any) => void switchSubject(e.target.value)
                  }, availableSubjects.map(s => h('option', { key: s, value: s }, s)))),
                h('input', {
                  type: 'text',
                  value: customSubject,
                  placeholder: msg('切换到其他账号…'),
                  'data-subject-input': '',
                  className: 'wn-ap-sm-input',
                  onChange: (e: any) => setCustomSubject(e.target.value),
                  onKeyDown: (e: any) => { if (e.key === 'Enter' && customSubject.trim()) void switchSubject(customSubject); }
                }),
                customSubject.trim() && h('button', {
                  type: 'button',
                  disabled: busy,
                  'data-subject-switch-btn': '',
                  onClick: () => void switchSubject(customSubject)
                }, msg('切换'))),

              // Action buttons
              h('div', { className: 'wn-ap-row' },
                h('button', {
                  type: 'button',
                  'data-toggle-feedback': '',
                  onClick: () => setFeedbackOpen(v => !v)
                }, feedbackOpen ? msg('收起反馈') : msg('提交偏差 / 偏好反馈')),
                h('button', {
                  type: 'button',
                  disabled: busy || !isInstalled,
                  'data-adapter-rollback': '',
                  onClick: () => void runRollback()
                }, msg('安全回滚上版')),
                !confirmLeave
                  ? h('button', {
                      type: 'button',
                      className: 'wn-ap-danger',
                      disabled: busy,
                      'data-leave-space': '',
                      onClick: () => setConfirmLeave(true)
                    }, msg('退出空间 (LeaveSpace)'))
                  : h('div', { className: 'wn-ap-row' },
                      h('button', {
                        type: 'button',
                        className: 'wn-ap-danger-solid',
                        disabled: busy,
                        'data-confirm-leave-space': '',
                        onClick: () => void runLeaveSpace()
                      }, msg('确认原子清理退出')),
                      h('button', {
                        type: 'button',
                        onClick: () => setConfirmLeave(false)
                      }, msg('取消')))),

              // Compact feedback form
              feedbackOpen && h('div', { className: 'wn-ap-fb', 'data-adapter-feedback-form': '' },
                h('div', { className: 'wn-ap-row' },
                  h('button', {
                    type: 'button',
                    className: 'wn-ap-pill-btn' + (feedbackCategory === 'personal-preference' ? ' active' : ''),
                    onClick: () => setFeedbackCategory('personal-preference')
                  }, msg('个人偏好 (PER-002)')),
                  h('button', {
                    type: 'button',
                    className: 'wn-ap-pill-btn' + (feedbackCategory === 'enterprise-semantic-error' ? ' active' : ''),
                    onClick: () => setFeedbackCategory('enterprise-semantic-error')
                  }, msg('企业语义/映射异常 (ED-07)'))),
                h('input', {
                  type: 'text',
                  value: feedbackSummary,
                  placeholder: feedbackCategory === 'personal-preference'
                    ? msg('例如：静音某告警源或设置显示别名…')
                    : msg('例如：日期字段映射到验收日而非交付日…'),
                  'data-adapter-feedback-summary': '',
                  onChange: (e: any) => setFeedbackSummary(e.target.value)
                }),
                feedbackCategory === 'enterprise-semantic-error' && h('input', {
                  type: 'text',
                  value: feedbackGroupKey,
                  placeholder: msg('可选：受影响分组 groupKey（将仅隔离该分组）'),
                  'data-adapter-feedback-group': '',
                  onChange: (e: any) => setFeedbackGroupKey(e.target.value)
                }),
                h('button', {
                  type: 'button',
                  className: 'wn-ap-primary',
                  disabled: busy || !feedbackSummary.trim(),
                  'data-adapter-feedback-submit': '',
                  onClick: () => void submitFeedback()
                }, msg('提交反馈'))))))));
  };
}
