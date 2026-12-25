// In-App WorkNerve Enterprise Adapter Inspector & Personal Connections Drawer.
// Belongs to `@worknerve/dsh-plugin` (Workbench Core):
//   - Tab 1 (`sources`): Per-source personal read-only credentials (Auth-A Token /
//     Auth-B browser SSO login), connectivity checks, manual/scheduled sync, grant/revoke.
//   - Tab 2 (`adapter`): Transparent view of everything inside the installed Enterprise
//     Adapter package (platforms, allowed read-only ops, correlation rules, standards,
//     authorities, layers, installed DSH plugin package info). When `@worknerve/dsh-workshop-plugin`
//     is installed, also provides direct native conversation launch (ZERO copy-paste!)
//     and candidate dry-run preview + approve-and-package-as-plugin actions.

import type { WorkbenchReact } from '../../atlas/WorkbenchApp.ts';

const msg = (text: string) => text;

type DrawerTab = 'sources' | 'adapter';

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
  status?: 'ready' | 'action-required';
  actionRequired?: string;
  guidance?: string;
};

type AdapterDetails = {
  packageId: string;
  packageVersion: string;
  digest: string;
  approvedBy: string;
  approvedAt: string;
  installedAt: string;
  installedPluginName: string | null;
  protocolVersion: string;
  sdkVersion: string;
  topology: Array<{
    instanceId: string;
    sourceInstanceId: string;
    pluginId: string;
    pluginVersion: string;
    label: string;
    environment: string | null;
    targetPlatformVersion: string | null;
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
    sourceField: string;
    pattern: string | null;
  }>;
  standards: Array<{
    standardId: string;
    category: string;
    title: string;
    summary: string;
    rules: string[];
  }>;
  authorities: Array<{
    declarationId: string;
    sourceInstanceId: string;
    entityKind: string;
    authoritativeFields: string[];
  }>;
  layers: Array<{
    layerId: string;
    title: string;
    description: string;
    presentation: string;
    defaultVisible: boolean;
  }>;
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
  skills?: {
    verified: boolean;
    items: Array<{ name: string; description: string }>;
  };
  tools?: string[];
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
  initialTab?: DrawerTab;
}

export function createWorkshopStudio(React: WorkbenchReact) {
  const h = React.createElement;

  return function AdapterConnectionsDrawer({
    onClose,
    onGoToChat,
    onStartWorkshopChat,
    onSyncCompleted,
    initialTab
  }: WorkshopStudioProps) {
    const [tab, setTab] = React.useState<DrawerTab>(initialTab ?? 'sources');
    const [overview, setOverview] = React.useState<OverviewPayload | null>(null);
    const [loading, setLoading] = React.useState(true);
    const [busy, setBusy] = React.useState(false);
    const [banner, setBanner] = React.useState<{ tone: 'info' | 'ok' | 'err'; text: string } | null>(null);
    const [approver, setApprover] = React.useState('owner');
    const [previewMap, setPreviewMap] = React.useState<Record<string, unknown>>({});
    const [manualPath, setManualPath] = React.useState('');
    const [manualDigest, setManualDigest] = React.useState('');
    const [secretInputs, setSecretInputs] = React.useState<Record<string, string>>({});
    const [intervalSec, setIntervalSec] = React.useState<number>(0);

    async function loadOverview() {
      setLoading(true);
      try {
        const res = await fetch('/__worknerve_enterprise/overview', {
          credentials: 'same-origin',
          cache: 'no-store'
        });
        const data = (await res.json()) as OverviewPayload;
        if (data?.ok) {
          setOverview(data);
          setIntervalSec(data.schedule?.intervalSec ?? 0);
          if (!initialTab && !data.installed) {
            setTab('adapter');
          }
        } else {
          setBanner({ tone: 'err', text: msg('无法读取企业 Adapter 状态，请确认插件已启用。') });
        }
      } catch (err) {
        setBanner({ tone: 'err', text: err instanceof Error ? err.message : msg('读取状态失败') });
      } finally {
        setLoading(false);
      }
    }

    React.useEffect(() => {
      void loadOverview();
    }, []);

    async function postOwner(path: string, body: Record<string, unknown>, okMessage?: string) {
      setBusy(true);
      try {
        const res = await fetch('/__worknerve_enterprise/owner' + path, {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-WorkNerve-Owner-Action': '1'
          },
          body: JSON.stringify(body)
        });
        const data = await res.json();
        if (res.ok && data?.ok !== false) {
          if (okMessage) setBanner({ tone: 'ok', text: okMessage });
          await loadOverview();
          return data;
        }
        const errMsg = data?.error?.message || data?.error || data?.code || `HTTP ${res.status}`;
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
      const data = await postOwner('/preview-candidate', { manifestPath }, msg('试跑预览完成，请核对下方映射样例后再批准。'));
      if (data?.ok) {
        setPreviewMap(prev => ({ ...prev, [manifestPath]: data.data ?? data }));
      }
    }

    async function runApprove(manifestPath: string, digest: string) {
      const who = approver.trim() || 'owner';
      const data = await postOwner(
        '/approve-install',
        { manifestPath, approvedDigest: digest, approvedBy: who, packageAsPlugin: true },
        msg('已批准并热生效！同时已打包为独立企业 Adapter 插件包。现在请完成各平台登录/凭据配置并同步。')
      );
      if (data?.ok) {
        setTab('sources');
        onSyncCompleted?.();
      }
    }

    async function runSync() {
      const data = await postOwner('/sync', {}, msg('同步完成！业务地图与会话需求简要已更新为最新事实。'));
      if (data?.ok) onSyncCompleted?.();
    }

    const installed = overview?.installed ?? null;
    const details = overview?.adapterDetails ?? null;
    const candidates = overview?.candidates ?? [];
    const pendingCandidates = candidates.filter(c => !c.alreadyInstalled);
    const onboarding = overview?.onboarding ?? [];
    const expiredSet = new Set(overview?.schedule?.expiredAuthSources ?? []);
    const workshopActive = overview?.workshopPluginActive === true;

    return h('section', { className: 'wn-studio', 'data-workshop-studio': '', 'aria-label': msg('企业 Adapter 与数据源连接') },
      h('style', null, drawerStyles),
      h('header', { className: 'wn-studio-head' },
        h('div', { className: 'wn-studio-title' },
          h('strong', null, msg('企业 Adapter 与数据源连接')),
          h('span', { className: 'wn-studio-pill ' + (installed ? 'ok' : 'warn') },
            installed
              ? `${installed.packageId}@${installed.packageVersion}`
              : msg('尚未安装企业 Adapter')),
          overview?.installedPluginName && h('span', { className: 'wn-studio-pill info', 'data-installed-plugin-badge': '' },
            'DSH 插件: ' + overview.installedPluginName)),
        h('div', { className: 'wn-studio-head-actions' },
          h('button', { type: 'button', onClick: () => void loadOverview(), disabled: loading || busy }, msg('刷新')),
          workshopActive && onStartWorkshopChat && h('button', {
            type: 'button',
            'data-start-workshop-chat': '',
            onClick: onStartWorkshopChat
          }, installed ? msg('对话演化 Adapter') : msg('基于基础模板改造 Adapter')),
          onGoToChat && h('button', { type: 'button', onClick: onGoToChat, 'data-studio-go-chat': '' }, msg('前往对话')),
          h('button', { type: 'button', className: 'wn-studio-primary', onClick: onClose, 'data-studio-close': '' }, msg('返回业务地图')))),

      h('nav', { className: 'wn-studio-tabs', role: 'tablist' },
        h('button', {
          type: 'button',
          role: 'tab',
          'aria-selected': tab === 'sources',
          'data-studio-tab': 'sources',
          className: 'wn-studio-tab' + (tab === 'sources' ? ' active' : ''),
          onClick: () => setTab('sources')
        }, msg('数据源连接与登录') + (onboarding.length ? ` (${onboarding.length})` : '')),
        h('button', {
          type: 'button',
          role: 'tab',
          'aria-selected': tab === 'adapter',
          'data-studio-tab': 'adapter',
          className: 'wn-studio-tab' + (tab === 'adapter' ? ' active' : ''),
          onClick: () => setTab('adapter')
        }, msg('Adapter 内容与制品') + (pendingCandidates.length ? ` (${pendingCandidates.length} 待审批)` : ''))),

      banner && h('div', { className: 'wn-studio-banner ' + banner.tone, role: 'status', 'data-studio-banner': '' },
        h('span', null, banner.text),
        h('button', { type: 'button', onClick: () => setBanner(null), 'aria-label': msg('关闭提示') }, '×')),

      h('div', { className: 'wn-studio-body' },
        tab === 'sources' && h('div', { className: 'wn-studio-stack' },
          h('div', { className: 'wn-studio-card' },
            h('div', { className: 'wn-studio-row between' },
              h('div', null,
                h('h3', null, msg('同步控制与授权状态')),
                h('small', { className: 'wn-studio-muted' },
                  (overview?.authorized ? msg('已授权 · 主体 ') : msg('未授权 · 主体 ')) + (overview?.subject ?? 'zhou') +
                  (overview?.schedule?.lastSyncAt ? msg(' · 上次同步 ') + overview.schedule.lastSyncAt : ''))),
              h('div', { className: 'wn-studio-row' },
                h('button', {
                  type: 'button',
                  disabled: busy || !installed,
                  'data-studio-check': '',
                  onClick: () => void postOwner('/check', {}, msg('连通性检查已完成。'))
                }, msg('检查全部连通性')),
                h('button', {
                  type: 'button',
                  className: 'wn-studio-primary',
                  disabled: busy || !installed || !overview?.authorized,
                  'data-studio-sync': '',
                  onClick: () => void runSync()
                }, msg('立即同步全部')),
                overview?.authorized
                  ? h('button', {
                      type: 'button',
                      className: 'wn-studio-danger',
                      disabled: busy,
                      'data-studio-revoke': '',
                      onClick: () => void postOwner('/revoke', {}, msg('已撤销本机企业数据授权（fail-closed）。'))
                    }, msg('撤销授权'))
                  : h('button', {
                      type: 'button',
                      className: 'wn-studio-primary',
                      disabled: busy,
                      'data-studio-grant': '',
                      onClick: () => void postOwner('/grant', {}, msg('已恢复本机企业数据授权。'))
                    }, msg('恢复授权')))),
            h('div', { className: 'wn-studio-row', style: { marginTop: '6px' } },
              h('label', { className: 'wn-studio-inline-label' },
                msg('后台定时同步'),
                h('select', {
                  value: String(intervalSec),
                  onChange: (e: any) => {
                    const next = Number(e.target.value) || 0;
                    setIntervalSec(next);
                    void postOwner('/schedule', { intervalSec: next }, next > 0 ? msg(`已启用每 ${next} 秒定时同步`) : msg('已切换为手动同步'));
                  }
                },
                  h('option', { value: '0' }, msg('仅手动同步')),
                  h('option', { value: '60' }, msg('每 60 秒')),
                  h('option', { value: '300' }, msg('每 5 分钟')),
                  h('option', { value: '900' }, msg('每 15 分钟')))),
              h('small', { className: 'wn-studio-muted' },
                msg('提示：也可在任意 DSH 对话里直接说「帮我配一下 XXX 凭据」或「帮我登录自研平台」，系统会在对话内弹出本机安全输入框或拉起浏览器登录。')))),

          h('div', { className: 'wn-studio-card' },
            h('h3', null, msg('数据源与个人只读凭据（仅存本机加密 SQLite，绝不进入模型或仓库）')),
            onboarding.length === 0
              ? h('div', { className: 'wn-studio-empty' },
                  h('p', null, installed ? msg('当前已安装 Adapter 未声明需要登录的数据源，或请先启用授权。') : msg('尚未安装企业 Adapter。请安装团队分发的企业 Adapter 插件包，或切换到「Adapter 内容与制品」基于基础模板在对话中改造。')),
                  !installed && h('button', { type: 'button', className: 'wn-studio-primary', onClick: () => setTab('adapter') }, msg('查看 Adapter 制品与改造入口')))
              : h('div', { className: 'wn-studio-list' },
                  onboarding.map(item => {
                    const expired = expiredSet.has(item.sourceInstanceId);
                    const isPublic = item.authMode === 'public';
                    const configured = item.status === 'ready' && !expired;
                    const inputVal = secretInputs[item.sourceInstanceId] ?? '';
                    return h('div', { key: item.sourceInstanceId, className: 'wn-studio-item', 'data-source-card': item.sourceInstanceId },
                      h('div', { className: 'wn-studio-row between' },
                        h('div', null,
                          h('strong', null, item.label || item.sourceInstanceId),
                          ' ',
                          h('span', { className: 'wn-studio-pill' }, item.pluginId),
                          ' ',
                          h('span', { className: 'wn-studio-pill info' }, isPublic ? 'Public' : item.authChannel)),
                        h('span', { className: 'wn-studio-pill ' + (isPublic || configured ? 'ok' : expired ? 'err' : 'warn') },
                          isPublic
                            ? msg('免凭据')
                            : expired
                              ? msg('凭据已过期')
                              : configured
                                ? msg('✓ 已配置')
                                : msg('待配置'))),
                      item.authChannel === 'Auth-A' && h('div', { className: 'wn-studio-row' },
                        h('input', {
                          type: 'password',
                          value: inputVal,
                          placeholder: msg('粘贴只读 PAT / API Token…'),
                          'data-cred-input': item.sourceInstanceId,
                          onChange: (e: any) => setSecretInputs(prev => ({ ...prev, [item.sourceInstanceId]: e.target.value }))
                        }),
                        h('button', {
                          type: 'button',
                          className: 'wn-studio-primary',
                          disabled: busy || !inputVal.trim(),
                          'data-cred-save': item.sourceInstanceId,
                          onClick: async () => {
                            const res = await postOwner('/credential', {
                              sourceInstanceId: item.sourceInstanceId,
                              mode: 'token',
                              secret: inputVal.trim()
                            }, msg(`已保存 ${item.sourceInstanceId} 的只读 Token。`));
                            if (res?.ok) setSecretInputs(prev => ({ ...prev, [item.sourceInstanceId]: '' }));
                          }
                        }, msg('保存 Token'))),
                      item.authChannel === 'Auth-B' && h('div', { className: 'wn-studio-stack-sm' },
                        h('div', { className: 'wn-studio-row' },
                          h('button', {
                            type: 'button',
                            disabled: busy,
                            'data-cred-renew-browser': item.sourceInstanceId,
                            onClick: () => void postOwner('/renew-cookie', {
                              sourceInstanceId: item.sourceInstanceId,
                              headed: true
                            }, msg(`已完成 ${item.sourceInstanceId} 浏览器 Cookie 捕获并保存。`))
                          }, msg('拉起浏览器登录捕获 Cookie'))),
                        h('div', { className: 'wn-studio-row' },
                          h('input', {
                            type: 'password',
                            value: inputVal,
                            placeholder: msg('或直接粘贴 Cookie Header（例如 SESSION=...）'),
                            'data-cred-input': item.sourceInstanceId,
                            onChange: (e: any) => setSecretInputs(prev => ({ ...prev, [item.sourceInstanceId]: e.target.value }))
                          }),
                          h('button', {
                            type: 'button',
                            className: 'wn-studio-primary',
                            disabled: busy || !inputVal.trim(),
                            'data-cred-save': item.sourceInstanceId,
                            onClick: async () => {
                              const res = await postOwner('/credential', {
                                sourceInstanceId: item.sourceInstanceId,
                                mode: 'browser-session',
                                cookieHeader: inputVal.trim()
                              }, msg(`已保存 ${item.sourceInstanceId} 的会话 Cookie。`));
                              if (res?.ok) setSecretInputs(prev => ({ ...prev, [item.sourceInstanceId]: '' }));
                            }
                          }, msg('保存 Cookie')))));
                  })))),

        tab === 'adapter' && h('div', { className: 'wn-studio-stack' },
          // Section 1: Transparent contents of the currently installed Enterprise Adapter!
          h('div', { className: 'wn-studio-card', 'data-adapter-details-card': '' },
            h('div', { className: 'wn-studio-row between' },
              h('div', null,
                h('h3', null, msg('当前已安装企业 Adapter 内容总览')),
                details && h('small', { className: 'wn-studio-muted wn-studio-mono' },
                  `${details.packageId}@${details.packageVersion} · 审批人 ${details.approvedBy} · ${details.digest.slice(0, 24)}…`)),
              workshopActive && onStartWorkshopChat && h('button', {
                type: 'button',
                className: 'wn-studio-primary',
                'data-adapter-customize-btn': '',
                onClick: onStartWorkshopChat
              }, details ? msg('在对话中改造此 Adapter') : msg('在对话中基于基础模板构建 Adapter'))),

            !details
              ? h('div', { className: 'wn-studio-empty' },
                  h('p', null, msg('本机尚未安装企业 Adapter 制品包。')),
                  workshopActive
                    ? h('p', null, msg('已检测到独立插件「@worknerve/dsh-workshop-plugin」，点击右上角按钮即可直接在 DSH 对话中基于基础模板改造并打包你的企业 Adapter。'))
                    : h('p', null, msg('可直接安装团队分发的 @worknerve-enterprise/* 插件包，或在 DSH「插件」中启用 @worknerve/dsh-workshop-plugin 来构建自己的企业 Adapter。')))
              : h('div', { className: 'wn-studio-stack-sm' },
                  h('div', null,
                    h('strong', null, msg(`接入平台与只读能力（${details.topology.length} 个数据源）`)),
                    h('div', { className: 'wn-studio-list', style: { marginTop: '6px' } },
                      details.topology.map(t =>
                        h('div', { key: t.sourceInstanceId, className: 'wn-studio-item' },
                          h('div', { className: 'wn-studio-row between' },
                            h('span', null,
                              h('strong', null, t.label || t.sourceInstanceId),
                              ' ',
                              h('span', { className: 'wn-studio-pill' }, t.pluginId),
                              ' ',
                              h('span', { className: 'wn-studio-pill info' }, t.authMode)),
                            h('small', { className: 'wn-studio-muted' }, '主机: ' + t.allowedHosts.join(', '))),
                          h('div', { className: 'wn-studio-chips' },
                            t.allowedOperations.map(op => h('span', { key: op, className: 'wn-studio-pill' }, op))))))),

                  details.correlationRules.length > 0 && h('div', { style: { marginTop: '8px' } },
                    h('strong', null, msg(`跨平台关联规则（${details.correlationRules.length} 条）`)),
                    h('div', { className: 'wn-studio-list', style: { marginTop: '6px' } },
                      details.correlationRules.map(r =>
                        h('div', { key: r.ruleId, className: 'wn-studio-item' },
                          h('strong', null, r.description || r.ruleId),
                          h('small', { className: 'wn-studio-muted' },
                            `${r.fromKinds.join(', ')} → ${r.targetKind} (${r.relationType} / ${r.matchMode}${r.pattern ? ` · /${r.pattern}/` : ''})`))))),

                  details.standards.length > 0 && h('div', { style: { marginTop: '8px' } },
                    h('strong', null, msg(`生效企业规范（${details.standards.length} 条）`)),
                    h('div', { className: 'wn-studio-list', style: { marginTop: '6px' } },
                      details.standards.map(s =>
                        h('div', { key: s.standardId, className: 'wn-studio-item' },
                          h('strong', null, `[${s.category}] ${s.title}`),
                          h('small', { className: 'wn-studio-muted' }, s.rules.join('；')))))),

                  details.layers.length > 0 && h('div', { style: { marginTop: '8px' } },
                    h('strong', null, msg(`声明的自定义图层（${details.layers.length} 个）`)),
                    h('div', { className: 'wn-studio-chips', style: { marginTop: '6px' } },
                      details.layers.map(l =>
                        h('span', { key: l.layerId, className: 'wn-studio-pill ok' }, `${l.title} (${l.presentation})`)))))),

          // Section 2: Candidate approval & packaging as independent DSH plugin (when candidates exist or Workshop is active)
          (workshopActive || candidates.length > 0) && h('div', { className: 'wn-studio-card' },
            h('div', { className: 'wn-studio-row between' },
              h('div', null,
                h('h3', null, msg('工作坊候选制品审批与插件打包')),
                h('small', { className: 'wn-studio-muted' },
                  (workshopActive ? msg('独立工作坊插件已启用 · ') : '') +
                  msg('候选目录：') + (overview?.artifactOutputDir ?? ''))),
              h('div', { className: 'wn-studio-row' },
                h('label', { className: 'wn-studio-inline-label' },
                  msg('审批人'),
                  h('input', {
                    type: 'text',
                    value: approver,
                    'data-studio-approver': '',
                    onChange: (e: any) => setApprover(e.target.value)
                  })),
                h('button', { type: 'button', onClick: () => void loadOverview(), disabled: busy }, msg('重新扫描')))),

            candidates.length === 0
              ? h('div', { className: 'wn-studio-empty' },
                  h('p', null, msg('当前暂无待审批候选制品。直接在 DSH 对话中改造基础模板并组装后，候选包会自动出现在这里。')))
              : h('div', { className: 'wn-studio-list' },
                  candidates.map(cand => {
                    const previewData = previewMap[cand.manifestPath];
                    return h('div', { key: cand.manifestPath, className: 'wn-studio-item', 'data-candidate-pkg': cand.packageId },
                      h('div', { className: 'wn-studio-row between' },
                        h('div', null,
                          h('strong', null, `${cand.packageId}@${cand.packageVersion}`),
                          ' ',
                          cand.alreadyInstalled && h('span', { className: 'wn-studio-pill ok' }, msg('当前已生效'))),
                        h('small', { className: 'wn-studio-muted' }, cand.fileName)),
                      h('div', { className: 'wn-studio-chips' },
                        h('span', { className: 'wn-studio-pill info' }, `${cand.topologyCount} 个数据源`),
                        h('span', { className: 'wn-studio-pill info' }, `${cand.layerCount} 个图层`),
                        h('span', { className: 'wn-studio-pill info' }, `${cand.standardCount} 条规范`),
                        ...cand.platforms.map(p => h('span', { key: p, className: 'wn-studio-pill' }, p))),
                      h('small', { className: 'wn-studio-muted wn-studio-mono' }, 'SHA-256: ' + cand.digest),
                      h('div', { className: 'wn-studio-row' },
                        h('button', {
                          type: 'button',
                          disabled: busy,
                          'data-studio-preview': cand.packageId,
                          onClick: () => void runPreview(cand.manifestPath)
                        }, msg('① 试跑预览')),
                        h('button', {
                          type: 'button',
                          className: 'wn-studio-primary',
                          disabled: busy,
                          'data-studio-approve': cand.packageId,
                          onClick: () => void runApprove(cand.manifestPath, cand.digest)
                        }, cand.alreadyInstalled ? msg('重新打包并热生效') : msg('② 批准、打包为独立插件并热生效'))),
                      previewData && h('pre', { className: 'wn-studio-code', 'data-studio-preview-result': cand.packageId },
                        JSON.stringify(previewData, null, 2)));
                  })),

            h('details', { style: { marginTop: '6px' } },
              h('summary', null, msg('高级：手动指定离线清单路径与 SHA-256 摘要')),
              h('div', { className: 'wn-studio-form' },
                h('input', {
                  type: 'text',
                  value: manualPath,
                  placeholder: msg('清单文件绝对路径（.json）'),
                  onChange: (e: any) => setManualPath(e.target.value)
                }),
                h('input', {
                  type: 'text',
                  value: manualDigest,
                  placeholder: msg('64 位十六进制 SHA-256 摘要'),
                  onChange: (e: any) => setManualDigest(e.target.value)
                }),
                h('div', { className: 'wn-studio-row' },
                  h('button', {
                    type: 'button',
                    disabled: busy || !manualPath.trim(),
                    onClick: () => void runPreview(manualPath.trim())
                  }, msg('试跑预览')),
                  h('button', {
                    type: 'button',
                    className: 'wn-studio-primary',
                    disabled: busy || !manualPath.trim() || !manualDigest.trim(),
                    onClick: () => void runApprove(manualPath.trim(), manualDigest.trim())
                  }, msg('批准并安装')))))))));
  };
}

const drawerStyles = `
.wn-studio { position:absolute; inset:0; z-index:40; display:flex; flex-direction:column; background:var(--paper,#fff); color:var(--text,#18212f); font-size:13px; overflow:hidden; }
.wn-studio-head { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:12px 16px; border-bottom:1px solid color-mix(in srgb,currentColor 12%,transparent); flex-wrap:wrap; }
.wn-studio-title { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.wn-studio-title strong { font-size:15.5px; }
.wn-studio-head-actions { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.wn-studio-tabs { display:flex; gap:6px; padding:8px 16px; border-bottom:1px solid color-mix(in srgb,currentColor 10%,transparent); background:color-mix(in srgb,currentColor 2.5%,transparent); flex-wrap:wrap; }
.wn-studio-tab { padding:6px 12px; border-radius:8px; border:1px solid transparent; background:transparent; color:inherit; cursor:pointer; font-size:13px; font-weight:500; }
.wn-studio-tab.active { background:var(--accent,#2465bd); color:#fff; }
.wn-studio-tab:not(.active):hover { background:color-mix(in srgb,currentColor 8%,transparent); }
.wn-studio-banner { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:9px 16px; font-size:13px; border-bottom:1px solid color-mix(in srgb,currentColor 10%,transparent); }
.wn-studio-banner.ok { background:color-mix(in srgb,#15803d 12%,transparent); color:#15803d; }
.wn-studio-banner.err { background:color-mix(in srgb,#dc2626 12%,transparent); color:#b91c1c; }
.wn-studio-banner.info { background:color-mix(in srgb,#2465bd 10%,transparent); color:#1d4ed8; }
.wn-studio-banner button { background:transparent; border:0; color:inherit; font-size:16px; cursor:pointer; padding:0 6px; }
.wn-studio-body { flex:1 1 auto; overflow:auto; padding:16px; }
.wn-studio-stack { display:grid; gap:14px; max-width:980px; margin:0 auto; }
.wn-studio-stack-sm { display:grid; gap:8px; margin-top:4px; }
.wn-studio-card { border:1px solid color-mix(in srgb,currentColor 12%,transparent); border-radius:12px; padding:14px; background:color-mix(in srgb,currentColor 2%,transparent); display:grid; gap:10px; }
.wn-studio-card h3 { margin:0; font-size:14.5px; }
.wn-studio-code { margin:0; padding:8px 10px; border-radius:8px; background:color-mix(in srgb,currentColor 5%,transparent); font-size:11.5px; line-height:1.45; white-space:pre-wrap; word-break:break-word; max-height:180px; overflow:auto; font-family:ui-monospace,SFMono-Regular,Consolas,monospace; }
.wn-studio-list { display:grid; gap:8px; }
.wn-studio-item { padding:10px 11px; border-radius:10px; border:1px solid color-mix(in srgb,currentColor 12%,transparent); background:var(--paper,#fff); display:grid; gap:6px; }
.wn-studio-row { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.wn-studio-row.between { justify-content:space-between; }
.wn-studio-chips { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
.wn-studio-pill { display:inline-flex; align-items:center; padding:2px 8px; border-radius:999px; font-size:11.5px; font-weight:600; background:color-mix(in srgb,currentColor 9%,transparent); }
.wn-studio-pill.ok { background:color-mix(in srgb,#15803d 14%,transparent); color:#15803d; }
.wn-studio-pill.warn { background:color-mix(in srgb,#b45309 14%,transparent); color:#b45309; }
.wn-studio-pill.err { background:color-mix(in srgb,#dc2626 14%,transparent); color:#b91c1c; }
.wn-studio-pill.info { background:color-mix(in srgb,#2465bd 12%,transparent); color:#2465bd; }
.wn-studio-muted { opacity:.72; font-size:12px; }
.wn-studio-mono { font-family:ui-monospace,SFMono-Regular,Consolas,monospace; word-break:break-all; }
.wn-studio-empty { padding:14px; text-align:center; display:grid; gap:8px; justify-items:center; opacity:.85; }
.wn-studio-form { display:grid; gap:8px; margin-top:10px; }
.wn-studio-inline-label { display:inline-flex; align-items:center; gap:6px; font-size:12.5px; }
.wn-studio button { padding:6px 11px; border-radius:8px; border:1px solid color-mix(in srgb,currentColor 18%,transparent); background:var(--paper,#fff); color:inherit; cursor:pointer; font-size:12.5px; font-weight:500; font-family:inherit; }
.wn-studio button:hover:not(:disabled) { background:color-mix(in srgb,currentColor 7%,transparent); }
.wn-studio button:disabled { opacity:.5; cursor:not-allowed; }
.wn-studio button.wn-studio-primary { background:var(--accent,#2465bd); border-color:var(--accent,#2465bd); color:#fff; }
.wn-studio button.wn-studio-primary:hover:not(:disabled) { filter:brightness(.93); background:var(--accent,#2465bd); }
.wn-studio button.wn-studio-danger { border-color:color-mix(in srgb,#dc2626 40%,transparent); color:#b91c1c; }
.wn-studio input, .wn-studio select { padding:6px 9px; border-radius:8px; border:1px solid color-mix(in srgb,currentColor 20%,transparent); background:var(--paper,#fff); color:inherit; font-size:12.5px; min-width:180px; }
.wn-studio summary { cursor:pointer; font-weight:600; }
`;
