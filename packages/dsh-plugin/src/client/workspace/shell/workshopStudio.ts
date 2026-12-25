// Serene Atlas Enterprise Adapter Popover (340px wide, clean --paper surface,
// hairline --fine dividers, zero 4-box metric grid, zero tab bar, zero manual sync button).
// Sync happens automatically on startup, after saving credentials, and quietly in background.

import type { WorkbenchReact } from '../../atlas/WorkbenchApp.ts';
import { msg } from '../i18n/locale.ts';
import { icon } from './ui.ts';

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
  checklistMode?: boolean;
}

export function createWorkshopStudio(React: WorkbenchReact) {
  const h = React.createElement;

  return function AdapterPopover({
    onClose,
    onGoToChat,
    onStartWorkshopChat,
    onSyncCompleted,
    checklistMode
  }: WorkshopStudioProps) {
    const [overview, setOverview] = React.useState<OverviewPayload | null>(null);
    const [caps, setCaps] = React.useState<CapabilitiesPayload | null>(null);
    const [busy, setBusy] = React.useState(false);
    const [banner, setBanner] = React.useState<{ tone: 'info' | 'ok' | 'err'; text: string } | null>(null);
    const [approver, setApprover] = React.useState('owner');
    const [previewMap, setPreviewMap] = React.useState<Record<string, unknown>>({});
    const [secretInputs, setSecretInputs] = React.useState<Record<string, string>>({});
    const [expandedAuth, setExpandedAuth] = React.useState<Record<string, boolean>>({});
    const [feedbackCategory, setFeedbackCategory] = React.useState<'personal-preference' | 'enterprise-semantic-error'>('personal-preference');
    const [feedbackSummary, setFeedbackSummary] = React.useState('');
    const [feedbackGroupKey, setFeedbackGroupKey] = React.useState('');
    const [confirmLeave, setConfirmLeave] = React.useState(false);
    const [customSubject, setCustomSubject] = React.useState('');
    const popRef = React.useRef<HTMLElement | null>(null);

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
        } else if (!capData) {
          setBanner({ tone: 'err', text: msg('无法读取企业 Adapter 状态，请确认插件已启用。') });
        }
      } catch (err) {
        setBanner({ tone: 'err', text: err instanceof Error ? err.message : msg('读取状态失败') });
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

    const onboardingById = new Map((overview?.onboarding ?? []).map(o => [o.sourceInstanceId, o]));
    const sourceRows: Array<{
      sourceInstanceId: string;
      label: string;
      pluginId: string;
      authMode: string;
      authChannel: string;
      status: 'ready' | 'action-required' | 'expired';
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
        status: expiredSet.has(pa.sourceInstanceId) ? 'expired' : pa.status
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
    const visibleCandidates = isInstalled ? pendingCandidates : candidates;

    const statusTone = !isInstalled
      ? ''
      : quarantinedGroups.length > 0 || sourceRows.some(s => s.status === 'expired')
        ? 'err'
        : unauthCount > 0 || staleCount > 0
          ? 'warn'
          : 'ok';
    const statusText = !isInstalled
      ? msg('未接入')
      : unauthCount > 0
        ? msg('待登录')
        : staleCount > 0
          ? msg('陈旧')
          : msg('已连接');

    const startChatAction = onStartWorkshopChat ?? onGoToChat;

    const renderCandidates = (list: readonly CandidateSummary[]) =>
      list.length > 0 && h('div', { className: 'wn-ap-section' },
        h('div', { className: 'wn-ap-row between' },
          h('strong', { style: { fontSize: '12.5px' } }, msg('候选制品审批')),
          h('input', {
            type: 'text',
            value: approver,
            placeholder: msg('审批人'),
            'data-studio-approver': '',
            style: { maxWidth: '108px', flex: '0 1 108px' },
            onChange: (e: any) => setApprover(e.target.value)
          })),
        list.map(cand => {
          const previewData = previewMap[cand.manifestPath];
          return h('div', { key: cand.manifestPath, className: 'wn-ap-cand', 'data-candidate-pkg': cand.packageId },
            h('div', { className: 'wn-ap-row between' },
              h('strong', { style: { fontSize: '12.5px' } }, `${cand.packageId}@${cand.packageVersion}`),
              cand.alreadyInstalled && h('span', { className: 'wn-ap-status ok' }, msg('已生效'))),
            h('code', { className: 'wn-ap-mono' }, 'sha256:' + cand.digest.slice(0, 20) + '…'),
            h('div', { className: 'wn-ap-row' },
              h('button', {
                type: 'button',
                className: 'wn-ap-btn',
                disabled: busy,
                'data-studio-preview': cand.packageId,
                onClick: () => void runPreview(cand.manifestPath)
              }, msg('试跑预览')),
              h('button', {
                type: 'button',
                className: 'wn-ap-btn primary',
                disabled: busy,
                'data-studio-approve': cand.packageId,
                onClick: () => void runApprove(cand.manifestPath, cand.digest)
              }, cand.alreadyInstalled ? msg('重新打包生效') : msg('批准并打包'))),
            previewData && h('pre', { className: 'wn-ap-code', 'data-studio-preview-result': cand.packageId },
              JSON.stringify(previewData, null, 2)));
        }));

    return h('div', { className: 'wn-adapter-pop-wrap' },
      h('section', {
        ref: popRef,
        role: 'dialog',
        className: 'wn-adapter-pop',
        'data-workshop-studio': '',
        'data-checklist-mode': checklistMode ? 'true' : undefined,
        'aria-label': msg('Adapter')
      },
        // Calm Atlas header
        h('header', { className: 'wn-ap-head' },
          h('div', { className: 'wn-ap-title' },
            h('strong', { title: installedPkg ? `${installedPkg.packageId}@${installedPkg.packageVersion}` : undefined },
              installedPkg ? `${installedPkg.packageId}@${installedPkg.packageVersion}` : msg('未接入企业 Adapter')),
            h('span', { className: 'wn-ap-status ' + statusTone }, statusText)),
          h('button', {
            type: 'button',
            className: 'wn-ap-close',
            onClick: onClose,
            'data-studio-close': '',
            'aria-label': msg('关闭')
          }, '×')),

        banner && h('div', { className: 'wn-ap-banner ' + banner.tone, role: 'status', 'data-studio-banner': '' },
          h('span', null, banner.text),
          h('button', { type: 'button', onClick: () => setBanner(null), 'aria-label': msg('关闭') }, '×')),

        h('div', { className: 'wn-ap-body' },
          // Not installed state: 1 serene primary CTA + pending candidates if any
          !isInstalled && h('div', { className: 'wn-ap-intro' },
            h('p', null, msg('通过对话探索你的企业平台，自动组装并打包为可复用的 Adapter。')),
            startChatAction && h('button', {
              type: 'button',
              className: 'wn-primary',
              'data-start-workshop-chat': '',
              onClick: startChatAction
            }, msg('开始构建企业 Adapter')),
            renderCandidates(visibleCandidates)),

          // Installed state: clean hairline source list (no manual sync button!)
          isInstalled && h('div', { className: 'wn-ap-sources' },
            sourceRows.length === 0
              ? h('small', { className: 'wn-ap-muted' }, msg('当前 Adapter 未声明需要个人认证的数据源。'))
              : sourceRows.map(item => {
                  const isPublic = item.authMode === 'public';
                  const isReady = isPublic || item.status === 'ready';
                  const isExpired = item.status === 'expired';
                  const health = runtimeSourceById.get(item.sourceInstanceId);
                  const inputVal = secretInputs[item.sourceInstanceId] ?? '';
                  const showForm = !isPublic && (expandedAuth[item.sourceInstanceId] || !isReady);
                  const isBrowserAuth = item.authMode === 'browser-session' || item.authChannel === 'Auth-B';
                  return h('div', {
                    key: item.sourceInstanceId,
                    className: 'wn-ap-source',
                    'data-source-card': item.sourceInstanceId
                  },
                    h('div', { className: 'wn-ap-row between' },
                      h('div', { className: 'wn-ap-source-meta' },
                        h('strong', null, item.label),
                        h('small', { className: 'wn-ap-muted' },
                          item.pluginId + (health?.status === 'stale' ? ' · ' + msg('陈旧') : ''))),
                      isPublic
                        ? h('span', { className: 'wn-ap-muted' }, msg('免凭据'))
                        : h('button', {
                            type: 'button',
                            className: 'wn-ap-state-btn' + (isReady ? '' : ' need'),
                            onClick: () => setExpandedAuth(p => ({ ...p, [item.sourceInstanceId]: !showForm }))
                          }, isReady ? msg('已连接') : isExpired ? msg('已过期') : msg('登录'))),

                    showForm && h('div', { className: 'wn-ap-cred-form' },
                      isBrowserAuth && h('button', {
                        type: 'button',
                        className: 'wn-ap-btn primary',
                        disabled: busy,
                        'data-cred-renew-browser': item.sourceInstanceId,
                        onClick: async () => {
                          const res = await postEnterprise('/owner/renew-cookie', {
                            sourceInstanceId: item.sourceInstanceId,
                            headed: true
                          }, msg('已连接，后台正在自动同步最新数据'));
                          if (res?.ok !== false) {
                            setExpandedAuth(p => ({ ...p, [item.sourceInstanceId]: false }));
                            onSyncCompleted?.();
                          }
                        }
                      }, msg('一键浏览器登录')),
                      h('div', { className: 'wn-ap-cred-row' },
                        h('input', {
                          type: 'password',
                          value: inputVal,
                          placeholder: isBrowserAuth ? msg('或粘贴 Cookie Header…') : msg('粘贴只读 PAT / API Token（直写加密 SQLite）…'),
                          'data-cred-input': item.sourceInstanceId,
                          onChange: (e: any) => setSecretInputs(p => ({ ...p, [item.sourceInstanceId]: e.target.value }))
                        }),
                        h('button', {
                          type: 'button',
                          className: 'wn-ap-btn primary',
                          disabled: busy || !inputVal.trim(),
                          'data-cred-save': item.sourceInstanceId,
                          onClick: async () => {
                            const res = await postEnterprise('/owner/credential', isBrowserAuth
                              ? { sourceInstanceId: item.sourceInstanceId, mode: 'browser-session', cookieHeader: inputVal.trim() }
                              : { sourceInstanceId: item.sourceInstanceId, mode: 'token', secret: inputVal.trim() },
                              msg('已连接，后台正在自动同步最新数据'));
                            if (res?.ok !== false) {
                              setSecretInputs(p => ({ ...p, [item.sourceInstanceId]: '' }));
                              setExpandedAuth(p => ({ ...p, [item.sourceInstanceId]: false }));
                              onSyncCompleted?.();
                            }
                          }
                        }, msg('连接')))));
                }),
            h('small', { className: 'wn-ap-muted', style: { marginTop: '8px' } }, msg('连接后将自动在后台保持数据更新。'))),

          // Quarantined groups notice (only if present)
          quarantinedGroups.length > 0 && h('div', { className: 'wn-ap-quarantine', 'data-quarantined-groups': '' },
            h('strong', null, `${msg('KnowledgeGuard 局部隔离组')} (${quarantinedGroups.length})`),
            quarantinedGroups.map(q =>
              h('small', { key: q.groupKey, 'data-quarantine-group': q.groupKey }, `${q.groupKey} · ${q.reason}`))),

          // Pending upgrade candidates when already installed
          isInstalled && renderCandidates(visibleCandidates),

          // Quiet collapsible disclosure 1: Adapter capabilities, rules & digest
          h('details', { className: 'wn-ap-disclosure' },
            h('summary', null, msg('查看 Adapter 包含的能力与规则')),
            h('div', { className: 'wn-ap-disc-body', 'data-adapter-details-card': '' },
              overview?.installedPluginName && h('div', { className: 'wn-ap-kv' },
                h('span', { className: 'wn-ap-kv-head' }, 'Plugin'),
                h('span', { className: 'wn-ap-chip', 'data-installed-plugin-badge': '' }, overview.installedPluginName)),
              digest && h('div', { className: 'wn-ap-kv' },
                h('span', { className: 'wn-ap-kv-head' }, 'SHA-256'),
                h('code', { className: 'wn-ap-mono', title: digest }, digest.slice(0, 32) + '…')),
              trust?.approvedBy && h('small', { className: 'wn-ap-muted' },
                `${msg('审批人')}: ${trust.approvedBy}` +
                (trust.approvedAt ? ` · ${trust.approvedAt.slice(0, 10)}` : '')),
              validationReport && h('div', {
                className: 'wn-ap-val' + (validationReport.passed ? '' : ' err'),
                'data-validation-report': ''
              },
                h('strong', null, validationReport.passed ? msg('✓ 独立验证通过') : msg('✕ 独立验证未通过')),
                h('small', { style: { display: 'block', marginTop: '2px' } },
                  validationReport.summary ||
                  (typeof validationReport.totalCases === 'number'
                    ? `${validationReport.passedCases ?? 0}/${validationReport.totalCases}`
                    : ''))),
              topology.length > 0 && h('div', { className: 'wn-ap-kv' },
                h('span', { className: 'wn-ap-kv-head' }, `${msg('接入拓扑')} (${topology.length})`),
                h('div', { className: 'wn-ap-mini-list' },
                  topology.map(t =>
                    h('div', { key: t.sourceInstanceId, className: 'wn-ap-mini-row' },
                      h('strong', null, `${t.label || t.sourceInstanceId} (${t.pluginId})`),
                      h('small', { className: 'wn-ap-muted' }, `${t.authMode} · ${t.allowedHosts.join(', ')}`))))),
              correlationRules.length > 0 && h('div', { className: 'wn-ap-kv' },
                h('span', { className: 'wn-ap-kv-head' }, `${msg('跨平台关联规则')} (${correlationRules.length})`),
                h('div', { className: 'wn-ap-mini-list' },
                  correlationRules.map(r =>
                    h('div', { key: r.ruleId, className: 'wn-ap-mini-row' },
                      h('strong', null, r.description || r.ruleId),
                      h('small', { className: 'wn-ap-muted' }, `${r.fromKinds.join(', ')} → ${r.targetKind}`))))),
              standards.length > 0 && h('div', { className: 'wn-ap-kv' },
                h('span', { className: 'wn-ap-kv-head' }, `${msg('生效企业规范')} (${standards.length})`),
                h('div', { className: 'wn-ap-mini-list' },
                  standards.map(s =>
                    h('div', { key: s.standardId, className: 'wn-ap-mini-row' },
                      h('strong', null, `[${s.category}] ${s.title}`),
                      h('small', { className: 'wn-ap-muted' }, s.rules.join('；')))))),
              layers.length > 0 && h('div', { className: 'wn-ap-kv' },
                h('span', { className: 'wn-ap-kv-head' }, `${msg('自定义图层')} (${layers.length})`),
                h('div', { className: 'wn-ap-chips' },
                  layers.map(l => h('span', { key: l.layerId, className: 'wn-ap-chip' }, l.title)))),
              customModules.length > 0 && h('div', { className: 'wn-ap-kv', 'data-custom-modules': '' },
                h('span', { className: 'wn-ap-kv-head' }, `${msg('L2 自定义模块')} (${customModules.length})`),
                h('div', { className: 'wn-ap-mini-list' },
                  customModules.map(m =>
                    h('div', { key: m.entry, className: 'wn-ap-mini-row' },
                      h('strong', null, m.entry),
                      h('small', { className: 'wn-ap-mono' }, [m.kind, m.pluginId].filter(Boolean).join(' · ')))))),
              isInstalled && startChatAction && h('button', {
                type: 'button',
                className: 'wn-ap-link',
                style: { justifySelf: 'start' },
                'data-start-workshop-chat': '',
                onClick: startChatAction
              }, msg('在对话中继续演进 Adapter'), icon(h, 'external', 12)))),

          // Quiet collapsible disclosure 2: Feedback & Account Management
          h('details', { className: 'wn-ap-disclosure', 'data-adapter-governance': '' },
            h('summary', null, msg('反馈与账号管理')),
            h('div', { className: 'wn-ap-disc-body' },
              // Feedback form (PER-002 / ED-07)
              h('div', { className: 'wn-ap-kv', 'data-adapter-feedback-form': '' },
                h('div', { className: 'wn-ap-seg' },
                  h('button', {
                    type: 'button',
                    className: feedbackCategory === 'personal-preference' ? 'active' : '',
                    onClick: () => setFeedbackCategory('personal-preference')
                  }, msg('个人偏好 (PER-002)')),
                  h('button', {
                    type: 'button',
                    className: feedbackCategory === 'enterprise-semantic-error' ? 'active' : '',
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
                  className: 'wn-ap-btn primary',
                  style: { justifySelf: 'start' },
                  disabled: busy || !feedbackSummary.trim(),
                  'data-adapter-feedback-submit': '',
                  onClick: () => void submitFeedback()
                }, msg('提交反馈'))),

              // Dynamic subject / account switch
              h('div', { className: 'wn-ap-kv' },
                h('label', { className: 'wn-ap-inline' },
                  h('span', null, msg('当前成员')),
                  h('select', {
                    value: currentSubject,
                    'data-subject-select': '',
                    disabled: busy,
                    onChange: (e: any) => void switchSubject(e.target.value)
                  }, availableSubjects.map(s => h('option', { key: s, value: s }, s)))),
                h('div', { className: 'wn-ap-cred-row' },
                  h('input', {
                    type: 'text',
                    value: customSubject,
                    placeholder: msg('切换到其他账号…'),
                    'data-subject-input': '',
                    onChange: (e: any) => setCustomSubject(e.target.value),
                    onKeyDown: (e: any) => { if (e.key === 'Enter' && customSubject.trim()) void switchSubject(customSubject); }
                  }),
                  customSubject.trim() && h('button', {
                    type: 'button',
                    className: 'wn-ap-btn',
                    disabled: busy,
                    'data-subject-switch-btn': '',
                    onClick: () => void switchSubject(customSubject)
                  }, msg('切换')))),

              // Rollback & LeaveSpace
              h('div', { className: 'wn-ap-row', style: { paddingTop: '4px', borderTop: '1px solid var(--fine)' } },
                h('button', {
                  type: 'button',
                  className: 'wn-ap-btn',
                  disabled: busy || !isInstalled,
                  'data-adapter-rollback': '',
                  onClick: () => void runRollback()
                }, msg('回滚上一版本')),
                !confirmLeave
                  ? h('button', {
                      type: 'button',
                      className: 'wn-ap-btn danger',
                      disabled: busy,
                      'data-leave-space': '',
                      onClick: () => setConfirmLeave(true)
                    }, msg('退出空间'))
                  : h('div', { className: 'wn-ap-row' },
                      h('button', {
                        type: 'button',
                        className: 'wn-ap-btn danger-solid',
                        disabled: busy,
                        'data-confirm-leave-space': '',
                        onClick: () => void runLeaveSpace()
                      }, msg('确认原子清理退出')),
                      h('button', {
                        type: 'button',
                        className: 'wn-ap-btn',
                        onClick: () => setConfirmLeave(false)
                      }, msg('取消')))))))));
  };
}
