// In-App WorkNerve Enterprise Adapter Workshop Studio.
// Runs directly inside DSH's authenticated panel (same-origin Electron & Web),
// eliminating external-browser 401 cookie mismatches and providing a complete
// Day-1 guided flow: Conversation prompts -> Candidate dry-run & human approval
// hot-install -> Per-source credential & Auth-B cookie binding -> Live sync.

import type { WorkbenchReact } from '../../atlas/WorkbenchApp.ts';

// Local identity helper for Workshop Studio UI labels (keeps Studio strings
// decoupled from the strict NextGen map i18n dictionary).
const msg = (text: string) => text;

type StudioTab = 'guide' | 'candidates' | 'sources';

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

type OverviewPayload = {
  ok: boolean;
  authorized: boolean;
  subject: string;
  artifactOutputDir?: string;
  installed: {
    packageId: string;
    packageVersion: string;
    digest: string;
    approvedBy: string;
    approvedAt: string;
    topologyCount: number;
  } | null;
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
  onSyncCompleted?: () => void;
  initialTab?: StudioTab;
}

const STARTER_PROMPTS: ReadonlyArray<{
  id: string;
  title: string;
  tag: string;
  desc: string;
  prompt: string;
}> = [
  {
    id: 'full-enterprise',
    title: '全套企业接入（自研需求平台 + GitLab + Jenkins + 文档/讨论）',
    tag: '推荐首次使用',
    desc: '引导大模型探测本机环境、用只读方式探查自研门户并组装完整 6 层企业 Adapter 候选包。',
    prompt:
      '请作为 WorkNerve 企业工作坊助手，帮我组装一套企业级只读 Adapter：\n' +
      '1. 先调用 worknerve_workshop_discover 检查当前环境和可用插件；\n' +
      '2. 我们的平台包括：自研需求/待办门户（请向我询问入口地址）、GitLab（请向我询问地址与项目）、Jenkins（请向我询问地址与 Job）、Confluence、Mattermost 与企业日历；\n' +
      '3. 在我提供地址后，按只读 L0/L1 探索并调用 worknerve_workshop_assemble_adapter 生成零凭据候选包，完成后告诉我回工作坊点击「试跑预览」并「批准热安装」。'
  },
  {
    id: 'gitlab-jenkins',
    title: '快速接入 GitLab + Jenkins 研发交付链',
    tag: '5 分钟上手',
    desc: '不依赖自研平台，先连通代码仓提交/MR 与构建部署记录，立即在业务地图查看交付证据。',
    prompt:
      '请使用 WorkNerve 工作坊工具帮我组装一个轻量企业 Adapter，先接入 GitLab 与 Jenkins：\n' +
      '- 先调用 worknerve_workshop_discover 确认内置公共插件；\n' +
      '- 询问我 GitLab 地址/项目路径、Jenkins 地址/Job 名称以及分支与需求编号关联规则（例如 feat/REQ-101）；\n' +
      '- 调用 worknerve_workshop_assemble_adapter 输出候选清单（包含基础企业 Git 规范与默认自定义图层）。'
  },
  {
    id: 'portal-probe',
    title: '浏览器只读探索无文档自研需求平台',
    tag: 'Auth-B 会话',
    desc: '针对无 OpenAPI 文档的内部自研需求/待办系统，自动观察只读接口并拦截写入端点。',
    prompt:
      '我有一个无文档的自研需求/待办平台需要接入 WorkNerve：\n' +
      '请先向我确认入口 URL 和登录页 URL，然后调用 worknerve_workshop_probe_portal（默认只读、自动拦截 L2 写入接口）收集字段与端点线索，再帮我组装对应的企业 Adapter 候选清单。'
  },
  {
    id: 'custom-layer',
    title: '对话新增自定义业务地图图层',
    tag: '随时扩展',
    desc: '按个人关注视角新增过滤图层（例如「仅看我的待办与失败构建」），立即生效。',
    prompt:
      '请调用 worknerve_workshop_define_layer 帮我在 WorkNerve 业务地图上新增一个自定义图层：\n' +
      '我希望展示所有状态为阻断或失败的构建与关联需求（badge-alert / timeline-track 均可），请确认过滤规则后创建并告诉我刷新查看。'
  }
];

export function createWorkshopStudio(React: WorkbenchReact) {
  const h = React.createElement;

  return function WorkshopStudio({ onClose, onGoToChat, onSyncCompleted, initialTab }: WorkshopStudioProps) {
    const [tab, setTab] = React.useState<StudioTab>(initialTab ?? 'guide');
    const [overview, setOverview] = React.useState<OverviewPayload | null>(null);
    const [loading, setLoading] = React.useState(true);
    const [busy, setBusy] = React.useState(false);
    const [banner, setBanner] = React.useState<{ tone: 'info' | 'ok' | 'err'; text: string } | null>(null);
    const [copiedId, setCopiedId] = React.useState<string | null>(null);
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
        } else {
          setBanner({ tone: 'err', text: msg('无法读取企业工作坊状态，请确认插件已启用。') });
        }
      } catch (err) {
        setBanner({ tone: 'err', text: err instanceof Error ? err.message : msg('读取工作坊状态失败') });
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

    async function copyPrompt(id: string, text: string, goChat: boolean) {
      try {
        await navigator.clipboard.writeText(text);
        setCopiedId(id);
        setBanner({
          tone: 'ok',
          text: goChat
            ? msg('已复制构建指令，正在返回对话粘贴发送…')
            : msg('已复制构建指令，回到任意 DSH 对话粘贴发送即可开始。')
        });
        setTimeout(() => setCopiedId(prev => (prev === id ? null : prev)), 2500);
        if (goChat && onGoToChat) onGoToChat();
      } catch {
        setBanner({ tone: 'info', text: msg('请手动选中下方指令文本复制，然后粘贴到 DSH 对话中发送。') });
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
        { manifestPath, approvedDigest: digest, approvedBy: who },
        msg('已批准摘要并热安装企业 Adapter！接下来请到「数据源、凭据与同步」配置凭据并立即同步。')
      );
      if (data?.ok) {
        setTab('sources');
        onSyncCompleted?.();
      }
    }

    async function runSync() {
      const data = await postOwner('/sync', {}, msg('同步完成！业务地图与会话上下文已更新为最新事实。'));
      if (data?.ok) onSyncCompleted?.();
    }

    const installed = overview?.installed ?? null;
    const candidates = overview?.candidates ?? [];
    const onboarding = overview?.onboarding ?? [];
    const expiredSet = new Set(overview?.schedule?.expiredAuthSources ?? []);
    const allCredsReady = onboarding.length > 0 && onboarding.every(it => it.authMode === 'public' || (it.status === 'ready' && !expiredSet.has(it.sourceInstanceId)));
    const hasSynced = (overview?.schedule?.runCount ?? 0) > 0;

    return h('section', { className: 'wn-studio', 'data-workshop-studio': '', 'aria-label': msg('WorkNerve 企业工作坊') },
      h('style', null, studioStyles),
      h('header', { className: 'wn-studio-head' },
        h('div', { className: 'wn-studio-title' },
          h('strong', null, msg('WorkNerve 企业工作坊')),
          h('span', { className: 'wn-studio-pill ' + (installed ? 'ok' : 'warn') },
            installed
              ? `${installed.packageId}@${installed.packageVersion}`
              : msg('待安装企业 Adapter'))),
        h('div', { className: 'wn-studio-head-actions' },
          h('button', { type: 'button', onClick: () => void loadOverview(), disabled: loading || busy }, msg('刷新')),
          onGoToChat && h('button', { type: 'button', onClick: onGoToChat, 'data-studio-go-chat': '' }, msg('前往对话')),
          h('button', { type: 'button', className: 'wn-studio-primary', onClick: onClose, 'data-studio-close': '' }, msg('返回业务地图')))),

      h('nav', { className: 'wn-studio-tabs', role: 'tablist' },
        ([
          ['guide', msg('1. 上手与对话构建')],
          ['candidates', msg('2. 候选审批与热安装') + (candidates.length ? ` (${candidates.length})` : '')],
          ['sources', msg('3. 数据源、凭据与同步') + (onboarding.length ? ` (${onboarding.length})` : '')]
        ] as const).map(([key, label]) =>
          h('button', {
            key,
            type: 'button',
            role: 'tab',
            'aria-selected': tab === key,
            'data-studio-tab': key,
            className: 'wn-studio-tab' + (tab === key ? ' active' : ''),
            onClick: () => setTab(key)
          }, label))),

      banner && h('div', { className: 'wn-studio-banner ' + banner.tone, role: 'status', 'data-studio-banner': '' },
        h('span', null, banner.text),
        h('button', { type: 'button', onClick: () => setBanner(null), 'aria-label': msg('关闭提示') }, '×')),

      h('div', { className: 'wn-studio-body' },
        tab === 'guide' && h('div', { className: 'wn-studio-stack' },
          h('div', { className: 'wn-studio-card' },
            h('h3', null, msg('4 步从零跑通企业工作台与会话上下文')),
            h('div', { className: 'wn-studio-steps' },
              h('div', { className: 'wn-studio-step ' + (candidates.length > 0 || installed ? 'done' : '') },
                h('b', null, '①'),
                h('div', null,
                  h('strong', null, msg('在 DSH 对话中探测并组装候选包')),
                  h('p', null, msg('复制下方任一构建指令发给 DSH 对话，大模型会自动调用工作坊工具生成零凭据候选清单。')))),
              h('div', { className: 'wn-studio-step ' + (installed ? 'done' : '') },
                h('b', null, '②'),
                h('div', null,
                  h('strong', null, msg('试跑预览并人工批准热安装')),
                  h('p', null, msg('回到「候选审批与热安装」页，无需复制路径或哈希，直接点试跑预览并批准生效。')))),
              h('div', { className: 'wn-studio-step ' + (allCredsReady && hasSynced ? 'done' : '') },
                h('b', null, '③'),
                h('div', null,
                  h('strong', null, msg('绑定个人只读凭据并同步')),
                  h('p', null, msg('在「数据源、凭据与同步」填入 Token 或拉起浏览器捕获 Cookie（仅存本机加密库，绝不入模）。')))),
              h('div', { className: 'wn-studio-step' },
                h('b', null, '④'),
                h('div', null,
                  h('strong', null, msg('在任意对话绑定需求/任务')),
                  h('p', null, msg('点击对话顶栏「业务关联」搜索绑定目标，下一轮对话将自动带入该需求的事实、代码/构建与规范。')))))),

          h('div', { className: 'wn-studio-card' },
            h('h3', null, msg('一键复制对话构建指令（直接粘贴到 DSH 对话发送）')),
            h('div', { className: 'wn-studio-prompts' },
              STARTER_PROMPTS.map(item =>
                h('div', { key: item.id, className: 'wn-studio-prompt', 'data-starter-prompt': item.id },
                  h('div', { className: 'wn-studio-prompt-head' },
                    h('strong', null, item.title),
                    h('span', { className: 'wn-studio-pill info' }, item.tag)),
                  h('p', null, item.desc),
                  h('pre', { className: 'wn-studio-code' }, item.prompt),
                  h('div', { className: 'wn-studio-row' },
                    h('button', {
                      type: 'button',
                      onClick: () => void copyPrompt(item.id, item.prompt, false)
                    }, copiedId === item.id ? msg('✓ 已复制') : msg('复制指令')),
                    onGoToChat && h('button', {
                      type: 'button',
                      className: 'wn-studio-primary',
                      onClick: () => void copyPrompt(item.id, item.prompt, true)
                    }, msg('复制并前往对话'))))))),

          h('div', { className: 'wn-studio-card' },
            h('h3', null, msg('已加载的预装工作坊能力（Skills 与 LLM 工具）')),
            h('div', { className: 'wn-studio-chips' },
              (overview?.skills?.items ?? []).map(s =>
                h('span', { key: s.name, className: 'wn-studio-pill ok', title: s.description }, 'Skill: ' + s.name)),
              (overview?.tools ?? []).map(t =>
                h('span', { key: t, className: 'wn-studio-pill info' }, 'Tool: ' + t))),
            overview?.artifactOutputDir && h('small', { className: 'wn-studio-muted' },
              msg('候选清单自动扫描目录：') + overview.artifactOutputDir))),

        tab === 'candidates' && h('div', { className: 'wn-studio-stack' },
          h('div', { className: 'wn-studio-card' },
            h('div', { className: 'wn-studio-row between' },
              h('div', null,
                h('h3', null, msg('自动发现的候选企业 Adapter 清单')),
                h('small', { className: 'wn-studio-muted' },
                  msg('目录：') + (overview?.artifactOutputDir ?? ''))),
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
                  h('p', null, msg('当前目录还没有候选 Adapter 清单。')),
                  h('p', null, msg('请先在「1. 上手与对话构建」复制指令发给 DSH 对话，大模型组装完成后会自动出现在这里。')),
                  h('button', { type: 'button', className: 'wn-studio-primary', onClick: () => setTab('guide') }, msg('查看构建指令')))
              : h('div', { className: 'wn-studio-list' },
                  candidates.map(cand => {
                    const previewData = previewMap[cand.manifestPath];
                    return h('div', { key: cand.manifestPath, className: 'wn-studio-item', 'data-candidate-pkg': cand.packageId },
                      h('div', { className: 'wn-studio-row between' },
                        h('div', null,
                          h('strong', null, `${cand.packageId}@${cand.packageVersion}`),
                          ' ',
                          cand.alreadyInstalled && h('span', { className: 'wn-studio-pill ok' }, msg('当前已安装'))),
                        h('small', { className: 'wn-studio-muted' }, cand.fileName)),
                      h('div', { className: 'wn-studio-chips' },
                        h('span', { className: 'wn-studio-pill info' }, `${cand.topologyCount} 个数据源`),
                        h('span', { className: 'wn-studio-pill info' }, `${cand.layerCount} 个图层`),
                        h('span', { className: 'wn-studio-pill info' }, `${cand.standardCount} 条企业规范`),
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
                        }, cand.alreadyInstalled ? msg('重新热安装此版本') : msg('② 批准并热安装'))),
                      previewData && h('pre', { className: 'wn-studio-code', 'data-studio-preview-result': cand.packageId },
                        JSON.stringify(previewData, null, 2)));
                  }))),

          h('details', { className: 'wn-studio-card' },
            h('summary', null, msg('高级：手动输入离线清单路径与 SHA-256 摘要')),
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
                }, msg('批准并热安装')))))),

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
            h('div', { className: 'wn-studio-row', style: { marginTop: '8px' } },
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
                  h('option', { value: '900' }, msg('每 15 分钟')))))),

          h('div', { className: 'wn-studio-card' },
            h('h3', null, msg('数据源与个人只读凭据（仅存本机加密 SQLite，绝不进入模型或仓库）')),
            onboarding.length === 0
              ? h('div', { className: 'wn-studio-empty' },
                  h('p', null, installed ? msg('当前已安装基板尚未配置数据源，或请先启用授权。') : msg('尚未安装企业 Adapter，请先在「2. 候选审批与热安装」完成热安装。')))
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
                  }))),

          ((overview?.layers?.length ?? 0) > 0 || (overview?.standards?.length ?? 0) > 0) && h('div', { className: 'wn-studio-card' },
            h('h3', null, msg('已激活的自定义图层与企业规范')),
            (overview?.layers?.length ?? 0) > 0 && h('div', { className: 'wn-studio-chips', style: { marginBottom: '8px' } },
              overview!.layers.map(l =>
                h('span', { key: l.layerId, className: 'wn-studio-pill ok' }, `${l.title} (${l.itemCount})`))),
            (overview?.standards?.length ?? 0) > 0 && h('div', { className: 'wn-studio-list' },
              overview!.standards.map(s =>
                h('div', { key: s.standardId, className: 'wn-studio-item' },
                  h('strong', null, `[${s.category}] ${s.title}`),
                  h('small', { className: 'wn-studio-muted' }, s.rules.join('；')))))))));
  };
}

const studioStyles = `
.wn-studio { position:absolute; inset:0; z-index:40; display:flex; flex-direction:column; background:var(--paper,#fff); color:var(--text,#18212f); font-size:13px; overflow:hidden; }
.wn-studio-head { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:12px 16px; border-bottom:1px solid color-mix(in srgb,currentColor 12%,transparent); flex-wrap:wrap; }
.wn-studio-title { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
.wn-studio-title strong { font-size:16px; }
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
.wn-studio-stack-sm { display:grid; gap:6px; margin-top:6px; }
.wn-studio-card { border:1px solid color-mix(in srgb,currentColor 12%,transparent); border-radius:12px; padding:14px; background:color-mix(in srgb,currentColor 2%,transparent); display:grid; gap:10px; }
.wn-studio-card h3 { margin:0; font-size:14.5px; }
.wn-studio-steps { display:grid; grid-template-columns:repeat(auto-fit,minmax(200px,1fr)); gap:10px; }
.wn-studio-step { display:flex; gap:10px; padding:10px; border-radius:10px; border:1px solid color-mix(in srgb,currentColor 10%,transparent); background:var(--paper,#fff); }
.wn-studio-step.done { border-color:color-mix(in srgb,#15803d 40%,transparent); background:color-mix(in srgb,#15803d 6%,var(--paper,#fff)); }
.wn-studio-step b { flex:none; width:24px; height:24px; border-radius:50%; display:grid; place-items:center; background:color-mix(in srgb,var(--accent,#2465bd) 14%,transparent); color:var(--accent,#2465bd); font-size:12px; }
.wn-studio-step.done b { background:#15803d; color:#fff; }
.wn-studio-step p { margin:4px 0 0; opacity:.8; font-size:12px; line-height:1.45; }
.wn-studio-prompts { display:grid; grid-template-columns:repeat(auto-fit,minmax(320px,1fr)); gap:10px; }
.wn-studio-prompt { display:grid; gap:6px; padding:11px; border-radius:10px; border:1px solid color-mix(in srgb,currentColor 12%,transparent); background:var(--paper,#fff); }
.wn-studio-prompt-head { display:flex; align-items:center; justify-content:space-between; gap:8px; }
.wn-studio-prompt p { margin:0; font-size:12px; opacity:.78; }
.wn-studio-code { margin:0; padding:8px 10px; border-radius:8px; background:color-mix(in srgb,currentColor 5%,transparent); font-size:11.5px; line-height:1.45; white-space:pre-wrap; word-break:break-word; max-height:160px; overflow:auto; font-family:ui-monospace,SFMono-Regular,Consolas,monospace; }
.wn-studio-list { display:grid; gap:10px; }
.wn-studio-item { padding:11px; border-radius:10px; border:1px solid color-mix(in srgb,currentColor 12%,transparent); background:var(--paper,#fff); display:grid; gap:7px; }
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
