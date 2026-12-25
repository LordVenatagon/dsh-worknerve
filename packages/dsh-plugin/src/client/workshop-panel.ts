import type { AskMapSetupCard } from '@worknerve/contracts/nextgen';
import type { WorkbenchReact } from './atlas/WorkbenchApp.ts';
import { renderIcon } from './workspace/icons/index.ts';
import { tr, useLanguage } from './workspace/i18n/locale.ts';
import { createSetupTargetCard, type ApplyCandidateResult } from './workspace/shell/SetupTargetCard.ts';

export type { WorkbenchReact };
export const WORKNERVE_WORKSHOP_PANEL_ID = 'worknerve-workshop';

type InstalledAdapterInfo = Readonly<{ packageId: string; packageVersion: string; digest?: string }>;
type FeedbackItem = Readonly<{ feedbackId: string; category: string; summary: string; groupKey?: string; targetId?: string; status: string }>;
type WorkshopReply = Readonly<{ question: string; answer: string; setupCard?: AskMapSetupCard; detectedCount: number }>;

const OBSERVATION_TITLE = 'WorkNerve 业务观察';
const DISCOVER_FALLBACK_PROMPT =
  '请先调用 worknerve_workshop_discover 查看基础企业 Adapter 模板和当前已安装配置，告诉我我们可以从哪些平台开始按公司实际情况改造。';

const PLATFORM_PILLS: readonly Readonly<{ id: string; zh: string; en: string; prefix: string }>[] = [
  { id: 'gitlab', zh: 'GitLab', en: 'GitLab', prefix: '接入 GitLab http://' },
  { id: 'jenkins', zh: 'Jenkins', en: 'Jenkins', prefix: '接入 Jenkins http://' },
  { id: 'confluence', zh: 'Confluence', en: 'Confluence', prefix: '接入 Confluence http://' },
  { id: 'mattermost', zh: 'Mattermost', en: 'Mattermost', prefix: '接入 Mattermost http://' },
  { id: 'portal', zh: '自研需求门户', en: 'Custom Portal', prefix: '接入自研需求门户 http://' },
  { id: 'ical', zh: '日历 .ics', en: 'Calendar .ics', prefix: '接入企业日历 http://' }
];

const WORKSHOP_CSS = `
.wn-ws {
  --paper:#ffffff; --canvas:#f8fafb; --rail:#f4f6f9; --wash:#edf1f5; --line:#dde4ec; --fine:#eaf0f5;
  --text:#111827; --body:#334155; --muted:#64748b; --accent:#0b7a6b; --accent-bg:#e7f5f2; --accent-line:#a7d9cf;
  --warning:#b45309; --warn-bg:#fef3e2; --danger:#c0392b; --red-bg:#fdeceb; --shadow-sm:0 1px 2px rgba(15,23,42,.05);
  position:relative; width:100%; height:100%; flex:1 1 auto; min-width:0; min-height:0;
  display:flex; flex-direction:column; overflow:hidden; overflow-x:clip; color-scheme:light;
  font:14px/1.45 'Segoe UI','Microsoft YaHei UI','PingFang SC',sans-serif;
  font-variant-numeric:tabular-nums; color:var(--text); background:var(--canvas); text-align:left;
}
.wn-ws[data-theme="dark"] {
  color-scheme:dark; --paper:#161b22; --canvas:#11151b; --rail:#191f27; --wash:#222933; --line:#2d3744; --fine:#232b36;
  --text:#eef3f8; --body:#c3d0dd; --muted:#8b9db0; --accent:#45c4ab; --accent-bg:#183430; --accent-line:#2c685d;
  --warning:#f0a868; --warn-bg:#36271a; --danger:#f2847d; --red-bg:#3c2225; --shadow-sm:0 1px 3px rgba(0,0,0,.22);
}
.wn-ws *, .wn-ws *::before, .wn-ws *::after { box-sizing:border-box }
.wn-ws svg { flex-shrink:0; display:block }
.wn-ws h1, .wn-ws h2, .wn-ws h3, .wn-ws p { margin:0 }
:where(.wn-ws button, .wn-ws input) { padding:0; margin:0; border:0; font:inherit; color:inherit; background:none }
:where(.wn-ws button) { display:inline-flex; align-items:center; justify-content:center; gap:6px; cursor:pointer; border-radius:7px; transition:background-color 115ms,border-color 115ms,color 115ms }
:where(.wn-ws button:disabled) { opacity:.56; cursor:default }
:where(.wn-ws button:focus-visible, .wn-ws input:focus-visible) { outline:none; box-shadow:0 0 0 2px var(--paper),0 0 0 4px color-mix(in srgb,var(--accent) 44%,transparent) }
.wn-ws-top { height:52px; flex:none; display:flex; align-items:center; gap:12px; padding:0 18px; min-width:0; max-width:100%; background:var(--paper); border-bottom:1px solid var(--line) }
.wn-ws-brand { flex:none; display:inline-flex; align-items:center; gap:8px; font-size:15px; font-weight:650; letter-spacing:-.01em; white-space:nowrap }
.wn-ws-mark { width:26px; height:26px; border-radius:7px; display:grid; place-items:center; background:var(--accent-bg); color:var(--accent) }
.wn-ws-status { flex:0 1 auto; min-width:0; max-width:210px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; padding:2px 9px; border-radius:999px; font-size:11.5px; font-weight:560; background:var(--wash); color:var(--muted) }
.wn-ws-status.installed { background:var(--accent-bg); color:var(--accent) }
.wn-ws-capsule { flex:1 1 280px; min-width:0; max-width:540px; height:34px; margin-inline:auto; display:flex; align-items:center; gap:7px; padding:0 5px 0 12px; border-radius:999px; background:var(--rail); border:1px solid var(--line); transition:border-color 120ms,background-color 120ms,box-shadow 120ms }
.wn-ws-capsule.stage-a { border-color:var(--accent-line); background:var(--paper) }
.wn-ws-capsule:focus-within { background:var(--paper); border-color:var(--accent); box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 15%,transparent) }
.wn-ws-capsule > svg { color:var(--muted) } .wn-ws-capsule:focus-within > svg { color:var(--accent) }
.wn-ws-input { flex:1 1 auto; min-width:0; width:100%; height:100%; font-size:12.5px; color:var(--text); outline:none }
.wn-ws-input::placeholder { color:var(--muted) } .wn-ws-input:focus-visible { box-shadow:none }
.wn-ws-send { flex:none; width:25px; height:25px; border-radius:50%; background:var(--accent); color:var(--paper) }
.wn-ws-send:hover:not(:disabled) { filter:brightness(.93) }
.wn-ws-goto { flex:none; height:32px; padding:0 11px; border-radius:7px; border:1px solid var(--line); background:var(--paper); color:var(--body); font-size:12.5px; font-weight:550; white-space:nowrap }
.wn-ws-goto:hover { background:var(--wash); color:var(--text) }
.wn-ws-main { flex:1 1 auto; min-height:0; overflow-y:auto; overscroll-behavior:contain; display:flex; flex-direction:column; align-items:center; padding:32px 20px 40px; gap:16px }
.wn-ws-card, .wn-ws-strip, .wn-ws-banner { width:min(620px,100%); border-radius:11px; border:1px solid var(--line); background:var(--paper); box-shadow:var(--shadow-sm) }
.wn-ws-banner { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:12px 16px; border-color:var(--accent-line); background:var(--accent-bg); color:var(--text); font-size:13px }
.wn-ws-banner strong { font-weight:600; color:var(--accent) }
.wn-ws-card { padding:26px 28px; display:grid; gap:16px }
.wn-ws-tag { font-size:12px; font-weight:600; color:var(--accent); letter-spacing:.02em }
.wn-ws-head { display:grid; gap:6px } .wn-ws-head h1 { font-size:21px; font-weight:630; letter-spacing:-.015em; line-height:1.3 }
.wn-ws-trust { font-size:12.5px; color:var(--muted) }
.wn-ws-local-banner { width:100%; justify-content:space-between; padding:9px 13px; border-radius:8px; border:1px solid var(--accent-line); background:var(--accent-bg); color:var(--accent); font-size:12.5px; font-weight:560; text-align:left }
.wn-ws-local-banner:hover { filter:brightness(.97) }
.wn-ws-actions, .wn-ws-pills { display:flex; flex-wrap:wrap; gap:8px } .wn-ws-pills { gap:6px }
.wn-ws-action { padding:8px 14px; border-radius:8px; border:1px solid var(--line); background:var(--canvas); color:var(--text); font-size:13px; font-weight:560 }
.wn-ws-action.primary { border-color:var(--accent-line); background:var(--accent-bg); color:var(--accent) }
.wn-ws-action:hover:not(:disabled), .wn-ws-pill:hover { border-color:var(--accent); background:var(--accent-bg); color:var(--accent) }
.wn-ws-count { padding:0 6px; border-radius:999px; font-size:11px; line-height:17px; background:var(--accent); color:var(--paper) }
.wn-ws-pills-wrap { display:grid; gap:7px; padding-top:4px; border-top:1px solid var(--fine) } .wn-ws-pills-label { font-size:11.5px; color:var(--muted) }
.wn-ws-pill { padding:4px 10px; border-radius:999px; border:1px solid var(--line); background:var(--paper); color:var(--body); font-size:12px; font-weight:520 }
.wn-ws-res-head { display:flex; align-items:center; justify-content:space-between; gap:8px; padding-bottom:8px; border-bottom:1px solid var(--fine) }
.wn-ws-res-q { font-size:12.5px; font-weight:560; color:var(--muted); min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.wn-ws-answer { font-size:13px; line-height:1.55; color:var(--body) }
.wn-ws-strip { padding:15px 18px; display:grid; gap:11px }
.wn-ws-strip-top { display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap }
.wn-ws-pkg { display:flex; align-items:center; gap:8px; min-width:0; font-size:13px }
.wn-ws-pkg code { font-family:ui-monospace,SFMono-Regular,Consolas,monospace; font-size:12px; padding:2px 7px; border-radius:6px; background:var(--canvas); border:1px solid var(--fine) }
.wn-ws-fb-list { display:grid; gap:6px; padding-top:9px; border-top:1px solid var(--fine) } .wn-ws-fb-head { font-size:12px; font-weight:600; color:var(--warning) }
.wn-ws-fb-row { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:7px 10px; border-radius:7px; background:var(--canvas); border:1px solid var(--fine); font-size:12px }
.wn-ws-fb-row span { min-width:0; flex:1 1 auto; overflow-wrap:anywhere; color:var(--body) }
.wn-ws .wn-setup-card { display:grid; gap:9px; padding:12px 13px; border-radius:10px; border:1px solid var(--line); background:var(--canvas); color:var(--text) }
.wn-ws .wn-setup-head, .wn-ws .wn-setup-row-top { display:flex; align-items:center; justify-content:space-between; gap:8px; min-width:0 }
.wn-ws .wn-setup-title, .wn-ws .wn-setup-name { font-size:12.5px; font-weight:600; color:var(--text); min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.wn-ws .wn-setup-readonly, .wn-ws .wn-setup-pill { flex:none; padding:1px 7px; border-radius:999px; font-size:11px; font-weight:560; color:var(--muted); background:var(--wash); white-space:nowrap }
.wn-ws .wn-setup-pill.teal { color:var(--accent); background:var(--accent-bg) } .wn-ws .wn-setup-pill.warn { color:var(--warning); background:var(--warn-bg) }
.wn-ws .wn-setup-list { display:grid; gap:6px } .wn-ws .wn-setup-row { display:grid; gap:6px; padding:8px 10px; border-radius:8px; border:1px solid var(--fine); background:var(--paper); min-width:0 }
.wn-ws .wn-setup-url-input { width:100%; min-width:0; padding:6px 9px; border-radius:6px; border:1px solid var(--line); background:var(--canvas); color:var(--text); font-size:12px; font-family:ui-monospace,SFMono-Regular,Consolas,monospace }
.wn-ws .wn-setup-url-input:focus-visible { background:var(--paper); border-color:var(--accent); box-shadow:0 0 0 2px color-mix(in srgb,var(--accent) 16%,transparent) }
.wn-ws .wn-setup-url-static { font-size:11.5px; color:var(--muted); font-family:ui-monospace,SFMono-Regular,Consolas,monospace; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.wn-ws .wn-setup-reason { font-size:11.5px; color:var(--warning); line-height:1.4; overflow-wrap:anywhere } .wn-ws .wn-setup-hint { font-size:11.5px; color:var(--muted); line-height:1.45; overflow-wrap:anywhere }
.wn-ws .wn-setup-error { padding:6px 9px; border-radius:7px; background:var(--red-bg); color:var(--danger); font-size:12px; line-height:1.45 }
.wn-ws .wn-welcome-guide { padding:9px 12px; border-radius:8px; font-size:12.5px; color:var(--body); background:var(--canvas); border:1px solid var(--line) }
.wn-ws .wn-setup-foot { display:flex; flex-wrap:wrap; align-items:center; gap:8px; padding-top:2px }
.wn-ws .wn-setup-escalate { margin-left:auto; padding:4px 8px; border-radius:6px; font-size:11.5px; font-weight:500; color:var(--muted) }
.wn-ws .wn-setup-escalate:hover { color:var(--accent); background:var(--accent-bg) }
.wn-ws .wn-ap-btn { flex:none; padding:6px 12px; border-radius:7px; font-size:12px; font-weight:560; border:1px solid var(--line); background:var(--paper); color:var(--body) }
.wn-ws .wn-ap-btn:hover:not(:disabled) { background:var(--wash); color:var(--text) }
.wn-ws .wn-ap-btn.primary { border-color:transparent; background:var(--accent); color:var(--paper) }
.wn-ws .wn-ap-btn.primary:hover:not(:disabled) { filter:brightness(.94); background:var(--accent); color:var(--paper) }
`;

export function createWorkshopPanelPlugin(React: WorkbenchReact) {
  const h = (type: any, props: any, ...children: any[]) => React.createElement(type, props, ...children);
  const SetupTargetCard = createSetupTargetCard(React);
  const WorkshopIcon = (props: any) => renderIcon(h, 'sliders', props?.size ?? 16);

  return {
    name: 'worknerve-workshop',
    inject: ['slots', 'layout', 'theme', 'uiWorkspace'],
    apply(ctx: any) {
      const themeListeners = new Set<() => void>();
      const readTheme = (): 'light' | 'dark' => {
        const scheme = ctx?.theme?.getTheme?.()?.active?.colorScheme;
        if (scheme === 'dark' || scheme === 'light') return scheme;
        return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)')?.matches ? 'dark' : 'light';
      };
      const subscribeTheme = (fn: () => void) => { themeListeners.add(fn); return () => { themeListeners.delete(fn); }; };
      ctx?.on?.('theme/change', () => { for (const fn of [...themeListeners]) fn(); });

      function WorkshopPanel() {
        const { language } = useLanguage(React);
        const themeMode = React.useSyncExternalStore(subscribeTheme, readTheme);
        const [installedPkg, setInstalledPkg] = React.useState<InstalledAdapterInfo | null>(null);
        const [platformCount, setPlatformCount] = React.useState(0);
        const [openFeedback, setOpenFeedback] = React.useState<readonly FeedbackItem[]>([]);
        const [localScanResult, setLocalScanResult] = React.useState<WorkshopReply | null>(null);
        const [activeReply, setActiveReply] = React.useState<WorkshopReply | null>(null);
        const [appliedBanner, setAppliedBanner] = React.useState<ApplyCandidateResult | null>(null);
        const [query, setQuery] = React.useState('');
        const [asking, setAsking] = React.useState(false);
        const [errorText, setErrorText] = React.useState<string | null>(null);
        const inputRef = React.useRef<HTMLInputElement | null>(null);
        const abortRef = React.useRef<AbortController | null>(null);
        const mountedRef = React.useRef(true);

        async function fetchCapabilities(): Promise<{ installed: boolean }> {
          try {
            const res = await fetch('/__worknerve_enterprise/capabilities', { credentials: 'same-origin', cache: 'no-store' });
            const data: any = res.ok ? await res.json().catch(() => null) : null;
            if (!mountedRef.current || !data) return { installed: false };
            const pkg: InstalledAdapterInfo | null = data.installation?.enterprise ?? data.installedPackage ??
              (data.adapterDetails?.packageId ? { packageId: String(data.adapterDetails.packageId), packageVersion: String(data.adapterDetails.packageVersion ?? '0.1.0') } : null);
            const srcLen = Array.isArray(data.sources) ? data.sources.length : 0;
            const topoLen = Array.isArray(data.adapterDetails?.topology) ? data.adapterDetails.topology.length : 0;
            setInstalledPkg(pkg);
            setPlatformCount(Math.max(srcLen, topoLen));
            setOpenFeedback(Array.isArray(data.openFeedback) ? data.openFeedback : []);
            return { installed: Boolean(data.installation?.installed || pkg) };
          } catch { return { installed: false }; }
        }

        async function askWorkshop(rawPrompt: string, silentBackground = false) {
          const normalized = rawPrompt.trim().replace(/https?:\/\/(https?:\/\/)/gi, '$1');
          if (!normalized) return;
          if (!silentBackground) { abortRef.current?.abort(); setAsking(true); setErrorText(null); setAppliedBanner(null); }
          const ac = new AbortController();
          if (!silentBackground) abortRef.current = ac;
          try {
            const res = await fetch('/__worknerve_next/ask-map', {
              method: 'POST', credentials: 'same-origin', cache: 'no-store', signal: ac.signal,
              headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Control': '1' },
              body: JSON.stringify({ prompt: normalized, locale: language === 'en' ? 'en' : 'zh' })
            });
            const body: any = res.ok ? await res.json().catch(() => null) : null;
            if (!mountedRef.current || ac.signal.aborted) return;
            const card = body?.setupCard && typeof body.setupCard === 'object' ? (body.setupCard as AskMapSetupCard) : undefined;
            if (!body || (!card && typeof body.answer !== 'string')) {
              if (!silentBackground) setErrorText(tr('探测未返回有效方案，请检查地址后重试。', 'No valid connection plan returned. Check the URL and retry.'));
              return;
            }
            const parsed: WorkshopReply = {
              question: normalized, answer: typeof body.answer === 'string' ? body.answer.trim() : '',
              ...(card ? { setupCard: card } : {}), detectedCount: card ? card.platforms.length : 0
            };
            if (silentBackground) setLocalScanResult(parsed);
            else {
              if (normalized === '扫描本机已登录平台') setLocalScanResult(parsed);
              setActiveReply(parsed); setQuery('');
            }
          } catch {
            if (!silentBackground && mountedRef.current && !ac.signal.aborted) {
              setErrorText(tr('网络或服务暂不可用，请稍后重试。', 'Service temporarily unavailable. Please retry.'));
            }
          } finally { if (!silentBackground && mountedRef.current && !ac.signal.aborted) setAsking(false); }
        }

        React.useEffect(() => {
          mountedRef.current = true;
          void fetchCapabilities().then(({ installed }) => { if (mountedRef.current && !installed) void askWorkshop('扫描本机已登录平台', true); });
          let stream: EventSource | null = null;
          if (typeof EventSource !== 'undefined') {
            try {
              stream = new EventSource('/__worknerve_enterprise/events');
              const onEvent = () => { if (mountedRef.current) void fetchCapabilities(); };
              for (const ev of ['data-changed', 'granted', 'revoked', 'approval-resolved']) stream.addEventListener(ev, onEvent);
            } catch { stream = null; }
          }
          return () => { mountedRef.current = false; abortRef.current?.abort(); try { stream?.close(); } catch { /* ignore */ } };
        }, []);

        async function escalateToObservationChat(seedPrompt?: string) {
          const prompt = seedPrompt?.trim() || DISCOVER_FALLBACK_PROMPT;
          let workspaceId: string | undefined;
          try {
            const snap = ctx?.workspaces?.list?.getSnapshot?.();
            const wsList = snap?.phase === 'ready' && Array.isArray(snap.items)
              ? snap.items.map((w: any) => ({ workspaceId: String(w.workspaceId), title: String(w.title ?? w.workspaceId), ...(typeof w.cwd === 'string' ? { cwd: w.cwd } : {}) }))
              : [];
            const res = await fetch('/__worknerve_next/suggest-workspace', {
              method: 'POST', credentials: 'same-origin', cache: 'no-store',
              headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Control': '1' },
              body: JSON.stringify({ prompt, ...(wsList.length > 0 ? { workspaces: wsList } : {}) })
            });
            const data: any = res.ok ? await res.json().catch(() => null) : null;
            workspaceId = data?.observationWorkspaceId || data?.workspaceId ||
              wsList.find((w: { title: string }) => w.title === OBSERVATION_TITLE || w.title.includes('业务观察'))?.workspaceId;
          } catch { /* fallback to default startSession */ }
          ctx?.layout?.selectPanel?.(null);
          ctx?.uiWorkspace?.startSession?.(workspaceId, { prompt, whenDraftExists: 'replace' });
        }

        const isInstalled = Boolean(installedPkg);
        const gotoWorkbench = () => ctx?.layout?.selectPanel?.('worknerve');
        const detectedCount = localScanResult?.detectedCount ?? 0;

        const centerCard = asking
          ? h('div', { className: 'wn-ws-card', 'data-ws-loading': '' },
              h('p', { className: 'wn-ws-answer' }, tr('正在只读探测平台连通性与生成连接方案…', 'Probing platform reachability and assembling read-only plan…')))
          : activeReply
            ? h('div', { className: 'wn-ws-card', 'data-ws-result': '' },
                h('div', { className: 'wn-ws-res-head' },
                  h('span', { className: 'wn-ws-res-q' }, activeReply.question),
                  h('button', { type: 'button', className: 'wn-ap-btn', 'data-ws-reset': '', onClick: () => setActiveReply(null) }, tr('返回起手选项', 'Back to starters'))),
                activeReply.answer && h('p', { className: 'wn-ws-answer' }, activeReply.answer),
                activeReply.setupCard && h(SetupTargetCard, {
                  setupCard: activeReply.setupCard, compact: false,
                  onApplied: (res: ApplyCandidateResult) => { setAppliedBanner(res); setActiveReply(null); void fetchCapabilities(); },
                  onEscalate: () => void escalateToObservationChat(`${activeReply.question}\n\n请基于当前探测结果在完整会话中继续完成高级 L2 企业 Adapter 定制与验证。`)
                }))
            : h('div', { className: 'wn-ws-card', 'data-ws-start': '' },
                h('div', { className: 'wn-ws-head' },
                  h('span', { className: 'wn-ws-tag' }, tr('阶段 A · 构建企业连接', 'Stage A · Build Enterprise Connections')),
                  h('h1', null, isInstalled ? tr('调整与演进企业连接', 'Adjust & evolve enterprise connections') : tr('为团队建立企业连接', 'Build enterprise connections for your team')),
                  h('p', { className: 'wn-ws-trust' }, tr('全程只读探索 · 凭据仅存本机 · 确认前不落盘', 'Read-only exploration · Credentials stay local · Nothing persisted before confirmation'))),
                !isInstalled && detectedCount >= 1 && h('button', {
                  type: 'button', className: 'wn-ws-local-banner', 'data-ws-local-banner': '',
                  onClick: () => { if (localScanResult) setActiveReply(localScanResult); }
                }, h('span', null, tr(`本机已检测到 ${detectedCount} 个已登录工具 · 点此一键预览`, `Detected ${detectedCount} signed-in local tool(s) · Click to preview`)), renderIcon(h, 'arrow', 14)),
                h('div', { className: 'wn-ws-actions' },
                  h('button', {
                    type: 'button', className: 'wn-ws-action primary', 'data-ws-chip': 'scan-local',
                    onClick: () => { if (localScanResult && localScanResult.detectedCount > 0) setActiveReply(localScanResult); else void askWorkshop('扫描本机已登录平台'); }
                  }, tr('接入本机已发现平台', 'Connect locally detected platforms'), detectedCount > 0 && h('span', { className: 'wn-ws-count' }, String(detectedCount))),
                  h('button', { type: 'button', className: 'wn-ws-action', 'data-ws-chip': 'starter-template', onClick: () => void askWorkshop('试用基础企业模板') },
                    tr('试用基础企业模板', 'Try starter enterprise template'))),
                h('div', { className: 'wn-ws-pills-wrap' },
                  h('span', { className: 'wn-ws-pills-label' }, tr('按平台快速填入地址探测：', 'Quick-fill by platform:')),
                  h('div', { className: 'wn-ws-pills' },
                    PLATFORM_PILLS.map(p => h('button', {
                      key: p.id, type: 'button', className: 'wn-ws-pill', 'data-ws-platform': p.id,
                      onClick: () => {
                        setQuery(p.prefix);
                        const el = inputRef.current;
                        if (el) { el.focus(); try { el.setSelectionRange(p.prefix.length, p.prefix.length); } catch { /* ignore */ } }
                      }
                    }, tr(p.zh, p.en))))));

        const installedStrip = isInstalled && installedPkg && h('div', { className: 'wn-ws-strip', 'data-ws-installed-strip': '' },
          h('div', { className: 'wn-ws-strip-top' },
            h('div', { className: 'wn-ws-pkg' },
              h('strong', null, tr('当前已安装连接包', 'Installed adapter')),
              h('code', null, `${installedPkg.packageId}@${installedPkg.packageVersion}`),
              h('span', { className: 'wn-ws-trust' }, tr(`${platformCount} 个数据源`, `${platformCount} source(s)`))),
            h('button', { type: 'button', className: 'wn-ap-btn', 'data-ws-diagnose': '', onClick: () => void askWorkshop('检查连接') }, tr('诊断连接状态', 'Diagnose connections'))),
          openFeedback.length > 0 && h('div', { className: 'wn-ws-fb-list', 'data-ws-ed07-list': '' },
            h('span', { className: 'wn-ws-fb-head' }, tr(`待处理语义反馈 ED-07 (${openFeedback.length})`, `Open ED-07 semantic feedback (${openFeedback.length})`)),
            openFeedback.slice(0, 5).map(fb => h('div', { key: fb.feedbackId, className: 'wn-ws-fb-row', 'data-ws-ed07-item': fb.feedbackId },
              h('span', null, fb.summary + (fb.groupKey ? ` · ${fb.groupKey}` : '')),
              h('button', {
                type: 'button', className: 'wn-ap-btn', 'data-ws-evolve-feedback': fb.feedbackId,
                onClick: () => void escalateToObservationChat(`请处理待解决的企业语义映射反馈 ED-07（${fb.feedbackId}）：${fb.summary}`)
              }, tr('演进修复', 'Evolve fix'))))));

        return h('section', { className: 'wn-ws', 'data-workshop-panel': '', 'data-theme': themeMode },
          h('style', null, WORKSHOP_CSS),
          h('header', { className: 'wn-ws-top' },
            h('div', { className: 'wn-ws-brand' }, h('span', { className: 'wn-ws-mark' }, renderIcon(h, 'sliders', 15)), h('span', null, tr('Adapter 工作坊', 'Adapter Workshop'))),
            h('span', { className: 'wn-ws-status' + (isInstalled ? ' installed' : ''), 'data-workshop-status': isInstalled ? 'installed' : 'unconfigured' },
              isInstalled ? `${tr('已启用', 'Active')} · ${installedPkg!.packageId}` : tr('尚未配置企业连接', 'No enterprise connections configured')),
            h('form', { className: 'wn-ws-capsule' + (!isInstalled ? ' stage-a' : ''), onSubmit: (e: Event) => { e.preventDefault(); void askWorkshop(query); } },
              renderIcon(h, 'search', 14),
              h('input', {
                ref: inputRef, type: 'text', className: 'wn-ws-input', 'data-workshop-input': '', value: query, disabled: asking,
                placeholder: tr('粘贴公司平台地址（GitLab / Jenkins / Confluence / 需求门户），回车立即探测…', 'Paste platform URL (GitLab / Jenkins / Confluence / portal) and press Enter…'),
                onChange: (e: { target: HTMLInputElement }) => setQuery(e.target.value)
              }),
              h('button', { type: 'submit', className: 'wn-ws-send', 'data-workshop-send': '', disabled: asking || !query.trim(), 'aria-label': tr('立即探测', 'Probe now') }, renderIcon(h, 'arrow', 13))),
            h('button', { type: 'button', className: 'wn-ws-goto', 'data-goto-workbench': '', onClick: gotoWorkbench }, tr('前往需求动态', 'Open Work Map'))),
          h('div', { className: 'wn-ws-main' },
            appliedBanner && h('div', { className: 'wn-ws-banner', 'data-ws-applied-banner': '' },
              h('strong', null, tr('企业连接已启用，后台正在自动同步', 'Enterprise connections enabled; syncing in the background')),
              h('button', { type: 'button', className: 'wn-ap-btn primary', 'data-ws-applied-goto': '', onClick: gotoWorkbench }, tr('前往需求动态 →', 'Open Work Map →'))),
            errorText && h('div', { className: 'wn-ws-card', role: 'alert' }, h('div', { className: 'wn-setup-error' }, errorText)),
            centerCard,
            installedStrip));
      }

      ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: WORKNERVE_WORKSHOP_PANEL_ID }, WorkshopPanel));
      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist', id: WORKNERVE_WORKSHOP_PANEL_ID, order: 25,
        label: () => tr('Adapter 工作坊', 'Adapter Workshop')
      }, WorkshopIcon));
    }
  };
}
