// Constitutional ADR-0007 Session Proprioception & Reflex Sidebar:
// - Unbound: live intelligent 1-line recognition strip (git branch / chat mention / title / workspace)
//   with actual match reason + 1-click [一键挂载] + dismiss, alongside quiet [+ 手动关联].
// - Bound: Line 1 [Target ID] Title (click -> fly to map) + MECE epistemic pill (Clean / 待刷新 / 存在偏差)
//   + quiet [解绑] (1-click at 0 turns; gentle 1-line inline confirm when locked >= 1 turn).
//   Line 2 authoritative lifecycle + plan date + live delivery chips (MR / Jenkins build / event)
//   + collapsible 上下文帧 ▸.
//   Non-blocking Pain Reflex strip (build failure / reschedule / stale / quarantined / drifted)
//   + non-blocking amber branch-switch drift strip.
import type { BusinessTarget } from '@worknerve/contracts/nextgen';
import type { WorkbenchReact } from '../../../atlas/WorkbenchApp.ts';
import { msg, term, tr, useLanguage } from '../../i18n/locale.ts';
import { sessionSidebarStyles } from '../../styles/floatStyles.ts';

export type SidebarBindableItem = Readonly<{
  kind: 'requirement' | 'phase' | 'task';
  id: string;
  requirementId: string;
  title: string;
  state: string;
  subtitle: string;
}>;

export type BranchDriftInfo = Readonly<{
  currentBranch: string;
  boundBranch: string;
  matchedTarget?: Readonly<{ kind: BusinessTarget['kind']; id: string; requirementId?: string; title?: string }>;
  completedTurns: number;
}>;

export type BriefEpistemicState = 'clean' | 'unknown' | 'drifted';

export type BriefDeliverySignal = Readonly<{
  kind: 'build' | 'mr' | 'event';
  label: string;
  tone: 'ok' | 'fail' | 'warn' | 'info';
  at?: string;
}>;

export type BriefPainAlert = Readonly<{
  kind: 'build-failure' | 'reschedule' | 'source-stale' | 'source-quarantined' | 'epistemic-drifted';
  severity: 'error' | 'warn';
  message: string;
  source?: string;
  at?: string;
}>;

type BriefSuggestion = Readonly<{
  kind: 'requirement' | 'task';
  id: string;
  requirementId: string;
  title: string;
  state: string;
  confidence: 'high' | 'medium';
  reasons: readonly string[];
}>;

type BriefPayload =
  | Readonly<{
      bound: true;
      workspaceId: string;
      sessionId: string;
      primary: Readonly<{ kind: BusinessTarget['kind']; id: string; requirementId: string; title: string }>;
      requirement: Readonly<{
        id: string;
        title: string;
        lifecycle: string;
        currentPlan: string;
        originalPlan: string;
        rescheduleCount: number;
      }> | null;
      completedTurns?: number;
      antiRebindLocked?: boolean;
      epistemicState?: BriefEpistemicState;
      deliverySignals?: readonly BriefDeliverySignal[];
      painAlerts?: readonly BriefPainAlert[];
      branchDrift?: BranchDriftInfo | null;
      contextText: string;
    }>
  | Readonly<{
      bound: false;
      workspaceId: string;
      sessionId: string;
      gitBranch?: string;
      suggestions: readonly BriefSuggestion[];
    }>;

type BindingStatusMeta = Readonly<{
  completedTurns: number;
  antiRebindLocked: boolean;
  branchDrift: BranchDriftInfo | null;
}>;

export interface SessionBriefSidebarDeps {
  resolveWorkspaceId: (sessionId: string) => string | undefined;
  useHasActiveWorkflow: (sessionId?: string) => boolean;
  navigateToBusinessTarget: (target: BusinessTarget, from?: string) => void;
  startSessionForTarget: (workspaceId: string | undefined, target: BusinessTarget) => Promise<void>;
}

const API_BASE = '/__worknerve_next';

const reflexSidebarStyles = `
.wn-sbs { --wn-sbs-ok:var(--accent,#157a4c); --wn-sbs-ok-soft:rgba(21,122,76,.10); --wn-sbs-ok-border:rgba(21,122,76,.26); --wn-sbs-err-soft:rgba(200,40,41,.08); --wn-sbs-err-border:rgba(200,40,41,.28) }
body[data-ds-dark-theme] .wn-sbs,[data-theme="dark"] .wn-sbs,.dark .wn-sbs { --wn-sbs-ok:#4fd288; --wn-sbs-ok-soft:rgba(79,210,136,.12); --wn-sbs-ok-border:rgba(79,210,136,.30); --wn-sbs-err-soft:rgba(255,123,123,.12); --wn-sbs-err-border:rgba(255,123,123,.32) }
@media (prefers-color-scheme:dark) { :root:not([data-theme="light"]):not([style*="color-scheme: light"]) .wn-sbs { --wn-sbs-ok:#4fd288; --wn-sbs-ok-soft:rgba(79,210,136,.12); --wn-sbs-ok-border:rgba(79,210,136,.30); --wn-sbs-err-soft:rgba(255,123,123,.12); --wn-sbs-err-border:rgba(255,123,123,.32) } }
.wn-sbs-row-tools { display:inline-flex; align-items:center; gap:5px; flex:none }
.wn-sbs-ep { display:inline-flex; align-items:center; gap:4px; flex:none; padding:1px 6px; border-radius:999px; font-size:10.5px; font-weight:600; line-height:1.35; white-space:nowrap }
.wn-sbs-ep-dot { width:6px; height:6px; border-radius:50%; flex:none; background:currentColor }
.wn-sbs-ep[data-epistemic="clean"] { color:var(--wn-sbs-ok); background:var(--wn-sbs-ok-soft); border:1px solid var(--wn-sbs-ok-border) }
.wn-sbs-ep[data-epistemic="unknown"] { color:var(--wn-dsh-warn); background:var(--wn-dsh-warn-soft); border:1px dashed var(--wn-dsh-warn-border) }
.wn-sbs-ep[data-epistemic="drifted"] { color:var(--wn-sbs-err); background:var(--wn-sbs-err-soft); border:1px solid var(--wn-sbs-err-border) }
.wn-sbs-signals { display:flex; align-items:center; flex-wrap:wrap; gap:4px; min-width:0 }
.wn-sbs-sig { display:inline-flex; align-items:center; max-width:100%; padding:1px 6px; border-radius:5px; font-size:10.5px; font-weight:560; line-height:1.35; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; background:color-mix(in srgb,currentColor 7%,transparent) }
.wn-sbs-sig[data-tone="ok"] { color:var(--wn-sbs-ok); background:var(--wn-sbs-ok-soft) }
.wn-sbs-sig[data-tone="fail"] { color:var(--wn-sbs-err); background:var(--wn-sbs-err-soft) }
.wn-sbs-sig[data-tone="warn"] { color:var(--wn-dsh-warn); background:var(--wn-dsh-warn-soft) }
.wn-sbs-sig[data-tone="info"] { color:inherit; opacity:.78 }
.wn-sbs-pain { display:grid; gap:3px; padding:6px 8px; border-radius:7px; border:1px solid var(--wn-dsh-warn-border); background:var(--wn-dsh-warn-soft); color:var(--wn-dsh-warn); font-size:11.5px; line-height:1.38 }
.wn-sbs-pain.is-error { border-color:var(--wn-sbs-err-border); background:var(--wn-sbs-err-soft); color:var(--wn-sbs-err) }
.wn-sbs-pain-row { display:flex; align-items:baseline; gap:5px; min-width:0; overflow-wrap:anywhere }
.wn-sbs-pain-dot { flex:none; width:5px; height:5px; border-radius:50%; background:currentColor; transform:translateY(-1px) }
.wn-sbs-recog { display:flex; align-items:center; gap:5px; min-height:26px; padding:3px 7px; border-radius:7px; border:1px solid color-mix(in srgb,var(--wn-sbs-accent) 26%,transparent); background:color-mix(in srgb,var(--wn-sbs-accent) 7%,transparent); font-size:11.5px; min-width:0 }
.wn-sbs-recog-reason { min-width:0; flex:1 1 auto; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font-weight:540 }
.wn-sbs-recog-act { flex:none; padding:2px 7px; border:0; border-radius:5px; background:var(--wn-sbs-accent); color:#fff; cursor:pointer; font:inherit; font-size:11px; font-weight:600; line-height:1.3 }
.wn-sbs-recog-act:hover:not(:disabled) { filter:brightness(.93) }
`;

function formatMonthDay(dateStr?: string | null): string {
  if (!dateStr) return '';
  const m = /(\d{2})-(\d{2})/.exec(dateStr);
  return m ? `${m[1]}-${m[2]}` : dateStr.slice(0, 10);
}

function formatRecognitionReason(s: BriefSuggestion, gitBranch?: string): string {
  const first = s.reasons[0] ?? '';
  const branchMatch = /git分支「([^」]+)」/i.exec(first);
  if (branchMatch?.[1]) {
    return tr(`命中分支 ${branchMatch[1]}`, `Branch ${branchMatch[1]}`);
  }
  if (/git|分支|branch/i.test(first)) {
    const label = gitBranch ? `${gitBranch}` : s.id;
    return tr(`命中分支 ${label}`, `Branch ${label}`);
  }
  if (/会话消息提及|对话/i.test(first)) {
    return tr(`对话提及 ${s.id}`, `Chat mentioned ${s.id}`);
  }
  if (/会话标题/i.test(first)) {
    return tr(`标题提及 ${s.id}`, `Title matched ${s.id}`);
  }
  if (/工作区|远程仓|仓库/i.test(first)) {
    return tr(`匹配工作区 · ${s.id}`, `Workspace · ${s.id}`);
  }
  if (/主题/i.test(first)) {
    return tr(`对话提及 ${s.id}`, `Mentioned ${s.id}`);
  }
  return first ? `${first} (${s.id})` : `${s.id} · ${s.title}`;
}

function parseBindingMeta(raw: any): BindingStatusMeta {
  const bindings = Array.isArray(raw?.bindings) ? raw.bindings : [];
  const first = bindings[0] && typeof bindings[0] === 'object' ? bindings[0] : null;
  const rawDrift = raw?.branchDrift ?? first?.branchDrift;
  const drift: BranchDriftInfo | null = rawDrift && typeof rawDrift === 'object'
    && typeof rawDrift.currentBranch === 'string' && rawDrift.currentBranch.trim()
    ? {
        currentBranch: rawDrift.currentBranch.trim(),
        boundBranch: typeof rawDrift.boundBranch === 'string' ? rawDrift.boundBranch.trim() : '',
        ...(rawDrift.matchedTarget && typeof rawDrift.matchedTarget.id === 'string'
          ? {
              matchedTarget: {
                kind: (rawDrift.matchedTarget.kind === 'phase' || rawDrift.matchedTarget.kind === 'task'
                  ? rawDrift.matchedTarget.kind : 'requirement') as BusinessTarget['kind'],
                id: String(rawDrift.matchedTarget.id),
                ...(typeof rawDrift.matchedTarget.requirementId === 'string'
                  ? { requirementId: rawDrift.matchedTarget.requirementId } : {}),
                ...(typeof rawDrift.matchedTarget.title === 'string'
                  ? { title: rawDrift.matchedTarget.title } : {})
              }
            }
          : {}),
        completedTurns: typeof rawDrift.completedTurns === 'number' && Number.isFinite(rawDrift.completedTurns)
          ? Math.max(0, rawDrift.completedTurns) : 0
      }
    : null;
  const turnsFromRow = typeof raw?.completedTurns === 'number'
    ? raw.completedTurns
    : typeof first?.completedTurns === 'number'
      ? first.completedTurns
      : (drift?.completedTurns ?? 0);
  const locked = Boolean(
    turnsFromRow >= 1 || raw?.antiRebindLocked === true || first?.antiRebindLocked === true ||
    (typeof first?.antiRebindUntilEpoch === 'number' && first.antiRebindUntilEpoch > Date.now())
  );
  return { completedTurns: Math.max(0, turnsFromRow), antiRebindLocked: locked, branchDrift: drift };
}

export function createSessionBriefSidebar(React: WorkbenchReact, deps: SessionBriefSidebarDeps) {
  const h = React.createElement;

  return function SessionBriefSidebar({ sessionId }: { sessionId?: string }) {
    useLanguage(React);
    const hasActiveWorkflow = deps.useHasActiveWorkflow(sessionId);
    const [brief, setBrief] = React.useState<BriefPayload | null>(null);
    const [meta, setMeta] = React.useState<BindingStatusMeta>({ completedTurns: 0, antiRebindLocked: false, branchDrift: null });
    const [bindables, setBindables] = React.useState<SidebarBindableItem[]>([]);
    const [searchOpen, setSearchOpen] = React.useState(false);
    const [query, setQuery] = React.useState('');
    const [showCtx, setShowCtx] = React.useState(false);
    const [confirmUnbind, setConfirmUnbind] = React.useState(false);
    const [dismissedIds, setDismissedIds] = React.useState<string[]>([]);
    const [keptDriftBranch, setKeptDriftBranch] = React.useState<string | null>(null);
    const [busy, setBusy] = React.useState(false);
    const [errorNote, setErrorNote] = React.useState<string | null>(null);
    const [tick, bump] = React.useState(0);

    React.useEffect(() => {
      setSearchOpen(false);
      setQuery('');
      setShowCtx(false);
      setConfirmUnbind(false);
      setDismissedIds([]);
      setKeptDriftBranch(null);
      setErrorNote(null);
    }, [sessionId]);

    React.useEffect(() => {
      if (!sessionId || hasActiveWorkflow) return;
      let alive = true;
      const wsId = deps.resolveWorkspaceId(sessionId);

      const load = async () => {
        if (wsId) {
          try {
            await fetch(API_BASE + '/claim-pending-bind', {
              method: 'POST', headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Control': '1' },
              cache: 'no-store', body: JSON.stringify({ workspaceId: wsId, sessionId })
            });
          } catch { /* ignore */ }
        }
        const [briefRes, bindRes] = await Promise.all([
          fetch(API_BASE + '/session-brief?sessionId=' + encodeURIComponent(sessionId), { cache: 'no-store' }).catch(() => null),
          fetch(API_BASE + '/session-binding?sessionId=' + encodeURIComponent(sessionId), { cache: 'no-store' }).catch(() => null)
        ]);
        if (!alive) return;
        if (briefRes && briefRes.ok) {
          const data = await briefRes.json().catch(() => null);
          setBrief(data?.status === 'ok' ? (data.brief ?? null) : null);
        } else {
          setBrief(null);
        }
        if (bindRes && bindRes.ok) {
          const bData = await bindRes.json().catch(() => null);
          if (alive && bData) setMeta(parseBindingMeta(bData));
        }
      };

      void load();
      const es = new EventSource(API_BASE + '/events?bindings=1');
      const handleClosed = () => {
        es.close();
        if (!alive) return;
        setBrief(null);
        setMeta({ completedTurns: 0, antiRebindLocked: false, branchDrift: null });
        setShowCtx(false);
        setConfirmUnbind(false);
        setSearchOpen(false);
      };
      es.addEventListener('changed', () => { if (alive) void load(); });
      es.addEventListener('closed', handleClosed);
      return () => { alive = false; es.close(); };
    }, [sessionId, tick, hasActiveWorkflow]);

    React.useEffect(() => {
      if (!searchOpen || hasActiveWorkflow) return;
      let alive = true;
      void fetch(API_BASE + '/bindable-targets', { cache: 'no-store' })
        .then(r => (r.ok ? r.json() : null))
        .then(d => { if (alive && d?.status === 'ok' && Array.isArray(d.targets)) setBindables(d.targets); })
        .catch(() => {});
      return () => { alive = false; };
    }, [searchOpen, tick, hasActiveWorkflow]);

    if (hasActiveWorkflow || !sessionId || !brief) return null;

    const combinedStyles = sessionSidebarStyles + reflexSidebarStyles;

    async function bindTarget(target: BusinessTarget) {
      if (!brief || busy) return;
      setBusy(true);
      setErrorNote(null);
      try {
        const res = await fetch(API_BASE + '/quick-bind', {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Control': '1' },
          cache: 'no-store',
          body: JSON.stringify({
            workspaceId: brief.workspaceId, sessionId: brief.sessionId,
            target: { kind: target.kind, id: target.id, requirementId: target.requirementId || target.id }
          })
        });
        if (!res.ok) {
          const body = await res.json().catch(() => null);
          setErrorNote(body?.reason === 'anti-rebind-locked'
            ? tr('本会话已锁定上下文，请新建会话处理其他需求', 'Session context is locked; open a new session for another target')
            : tr('关联失败，请重试', 'Failed to bind target'));
          return;
        }
        setSearchOpen(false);
        setQuery('');
        setConfirmUnbind(false);
        bump(n => n + 1);
      } finally { setBusy(false); }
    }

    async function executeUnbind() {
      if (!brief || busy) return;
      setBusy(true);
      setErrorNote(null);
      try {
        const qs = `sessionId=${encodeURIComponent(brief.sessionId)}&workspaceId=${encodeURIComponent(brief.workspaceId)}`;
        const res = await fetch(`${API_BASE}/session-binding?${qs}`, {
          method: 'DELETE', headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Control': '1' },
          cache: 'no-store', body: JSON.stringify({ workspaceId: brief.workspaceId, sessionId: brief.sessionId })
        });
        if (!res.ok) { setErrorNote(tr('解绑失败，请重试', 'Failed to detach binding')); return; }
        setConfirmUnbind(false);
        setShowCtx(false);
        bump(n => n + 1);
      } finally { setBusy(false); }
    }

    if (brief.bound) {
      const req = brief.requirement;
      const completedTurns = Math.max(meta.completedTurns, brief.completedTurns ?? 0);
      const isLocked = meta.antiRebindLocked || brief.antiRebindLocked === true || completedTurns >= 1;
      const epistemicState: BriefEpistemicState = brief.epistemicState ?? 'clean';
      const epistemicLabel = epistemicState === 'drifted'
        ? tr('存在偏差', 'Drifted')
        : epistemicState === 'unknown'
          ? tr('待刷新', 'Stale')
          : tr('Clean', 'Clean');
      const planMd = formatMonthDay(req?.currentPlan);
      const facts = [req?.lifecycle ? term(req.lifecycle) : '', planMd ? `${tr('计划', 'Plan')} ${planMd}` : ''].filter(Boolean);
      const deliverySignals = Array.isArray(brief.deliverySignals) ? brief.deliverySignals.slice(0, 3) : [];
      const painAlerts = Array.isArray(brief.painAlerts) ? brief.painAlerts.slice(0, 3) : [];
      const hasErrorPain = painAlerts.some(a => a.severity === 'error');
      const rawDrift = meta.branchDrift ?? brief.branchDrift ?? null;
      const drift = rawDrift && rawDrift.currentBranch !== keptDriftBranch ? rawDrift : null;
      const driftTurns = drift ? Math.max(drift.completedTurns, completedTurns) : completedTurns;
      const driftMatch = drift?.matchedTarget;

      return h('div', { className: 'wn-sbs', 'data-business-brief': 'bound' },
        h('style', null, combinedStyles),
        h('div', { className: 'wn-sbs-row' },
          h('button', {
            type: 'button', className: 'wn-sbs-target', 'data-brief-jump-map': brief.primary.id,
            title: `${brief.primary.id} ${req?.title || brief.primary.title}`,
            onClick: () => deps.navigateToBusinessTarget(
              { kind: brief.primary.kind, id: brief.primary.id, requirementId: brief.primary.requirementId },
              JSON.stringify([brief.workspaceId, brief.sessionId])
            )
          },
            h('span', { className: 'wn-sbs-id' }, brief.primary.id),
            h('span', { className: 'wn-sbs-title' }, req?.title || brief.primary.title)),
          h('div', { className: 'wn-sbs-row-tools' },
            h('span', {
              className: 'wn-sbs-ep',
              'data-epistemic': epistemicState,
              'data-brief-epistemic': epistemicState,
              title: epistemicState === 'drifted'
                ? tr('存在数据偏差或规则隔离', 'Epistemic drift or quarantined rules')
                : epistemicState === 'unknown'
                  ? tr('部分数据源待刷新', 'Some sources need refresh')
                  : tr('观测新鲜且一致', 'Fresh and consistent observation')
            },
              h('span', { className: 'wn-sbs-ep-dot', 'aria-hidden': true }),
              epistemicLabel),
            h('button', {
              type: 'button', className: 'wn-sbs-ghost', disabled: busy, 'data-brief-unbind': '',
              onClick: () => {
                setErrorNote(null);
                if (!isLocked) {
                  void executeUnbind();
                } else {
                  setConfirmUnbind(v => !v);
                }
              }
            }, tr('解绑', 'Detach')))),
        h('div', { className: 'wn-sbs-meta' },
          facts.length > 0 && h('span', { className: 'wn-sbs-facts' }, facts.join(' · ')),
          deliverySignals.length > 0 && h('span', { className: 'wn-sbs-signals', 'data-delivery-signals': '' },
            deliverySignals.map((sig, idx) =>
              h('span', {
                key: `${sig.kind}-${idx}`,
                className: 'wn-sbs-sig',
                'data-delivery-signal': sig.kind,
                'data-tone': sig.tone,
                title: sig.at ? `${sig.label} (${sig.at})` : sig.label
              }, sig.label))),
          h('button', {
            type: 'button', className: 'wn-sbs-ctx-toggle', 'aria-expanded': showCtx, 'data-brief-toggle-ctx': '',
            onClick: () => setShowCtx(v => !v)
          }, showCtx ? tr('上下文帧 ▾', 'Context ▾') : tr('上下文帧 ▸', 'Context ▸')),
          isLocked && h('span', {
            className: 'wn-sbs-lock', 'data-anti-rebind-lock': '',
            title: tr('已有完成轮次，本会话已锁定当前需求上下文', 'Context locked to this requirement after first turn')
          }, tr('已锁定', 'Locked'))),
        confirmUnbind && h('div', { className: 'wn-sbs-confirm', role: 'group', 'data-unbind-confirm': '' },
          h('span', { className: 'wn-sbs-confirm-text' },
            tr('解绑后停止注入上下文；为防串味，本会话不可改绑其他需求', 'Stops context injection; this session cannot rebind to another item')),
          h('div', { className: 'wn-sbs-confirm-actions' },
            h('button', { type: 'button', className: 'wn-sbs-btn-danger', disabled: busy, 'data-confirm-unbind': '', onClick: () => void executeUnbind() }, tr('确认解绑', 'Confirm detach')),
            h('button', { type: 'button', className: 'wn-sbs-ghost', disabled: busy, 'data-cancel-unbind': '', onClick: () => setConfirmUnbind(false) }, msg('取消')))),
        painAlerts.length > 0 && h('div', {
          className: 'wn-sbs-pain' + (hasErrorPain ? ' is-error' : ''),
          role: 'status',
          'data-pain-reflex-strip': ''
        },
          painAlerts.map((alert, idx) =>
            h('div', { key: `${alert.kind}-${idx}`, className: 'wn-sbs-pain-row', 'data-pain-alert': alert.kind },
              h('span', { className: 'wn-sbs-pain-dot', 'aria-hidden': true }),
              h('span', null, alert.message)))),
        drift && h('div', { className: 'wn-sbs-drift', role: 'status', 'data-branch-drift-strip': '' },
          h('span', { className: 'wn-sbs-drift-text' },
            tr(`分支已切至 ${drift.currentBranch}（当前绑定 ${brief.primary.id}）`, `Branch switched to ${drift.currentBranch} (bound: ${brief.primary.id})`)),
          h('div', { className: 'wn-sbs-drift-actions' },
            driftMatch && (driftTurns === 0
              ? h('button', {
                  type: 'button', className: 'wn-sbs-drift-primary', disabled: busy, 'data-drift-switch': driftMatch.id,
                  onClick: () => void bindTarget({ kind: driftMatch.kind, id: driftMatch.id, requirementId: driftMatch.requirementId || driftMatch.id })
                }, tr(`切换到 ${driftMatch.id}`, `Switch to ${driftMatch.id}`))
              : h('button', {
                  type: 'button', className: 'wn-sbs-drift-primary', disabled: busy, 'data-drift-new-session': driftMatch.id,
                  onClick: () => void deps.startSessionForTarget(brief.workspaceId, { kind: driftMatch.kind, id: driftMatch.id, requirementId: driftMatch.requirementId || driftMatch.id })
                }, tr(`新会话处理 ${driftMatch.id}`, `New session: ${driftMatch.id}`))),
            h('button', { type: 'button', className: 'wn-sbs-drift-btn', disabled: busy, 'data-drift-keep': '', onClick: () => setKeptDriftBranch(drift.currentBranch) }, tr('保持', 'Keep')),
            h('button', { type: 'button', className: 'wn-sbs-drift-btn', disabled: busy, 'data-drift-unbind': '', onClick: () => { if (!isLocked) void executeUnbind(); else setConfirmUnbind(true); } }, tr('解绑', 'Detach')))),
        errorNote && h('small', { className: 'wn-sbs-err', role: 'alert' }, errorNote),
        showCtx && h('pre', { className: 'wn-ctx-pre wn-sbs-pre', 'data-brief-ctx-pre': '' }, brief.contextText));
    }

    const recognizedMatch = brief.suggestions.find(s => !dismissedIds.includes(s.id));
    const showRecognitionStrip = Boolean(recognizedMatch && !searchOpen);
    const q = query.trim().toLowerCase();
    const filtered = searchOpen
      ? bindables.filter(it => !q || it.id.toLowerCase().includes(q) || it.title.toLowerCase().includes(q) || it.subtitle.toLowerCase().includes(q)).slice(0, 6)
      : [];

    return h('div', { className: 'wn-sbs is-unbound', 'data-business-brief': 'unbound' },
      h('style', null, combinedStyles),
      h('div', { className: 'wn-sbs-quiet-row' },
        h('span', { className: 'wn-sbs-muted' },
          showRecognitionStrip && recognizedMatch
            ? tr(`识别到 ${recognizedMatch.id}`, `Recognized ${recognizedMatch.id}`)
            : tr('未关联业务项', 'No linked item')),
        h('button', {
          type: 'button', className: 'wn-sbs-ghost', disabled: busy, 'data-brief-open-bind': '',
          onClick: () => { setSearchOpen(v => !v); setErrorNote(null); }
        }, searchOpen ? msg('取消') : tr('+ 手动关联', '+ Manual link'))),
      showRecognitionStrip && recognizedMatch && h('div', {
        className: 'wn-sbs-recog',
        'data-branch-match-pill': recognizedMatch.id,
        'data-recognition-strip': recognizedMatch.id
      },
        h('span', {
          className: 'wn-sbs-recog-reason',
          title: `${recognizedMatch.id} ${recognizedMatch.title} · ${recognizedMatch.reasons.join('；')}`
        }, formatRecognitionReason(recognizedMatch, brief.gitBranch)),
        h('button', {
          type: 'button', className: 'wn-sbs-recog-act', disabled: busy, 'data-confirm-suggestion': recognizedMatch.id,
          onClick: () => void bindTarget({ kind: recognizedMatch.kind, id: recognizedMatch.id, requirementId: recognizedMatch.requirementId })
        }, tr('一键挂载', 'Link now')),
        h('button', {
          type: 'button', className: 'wn-sbs-branch-dismiss', 'aria-label': msg('关闭'), 'data-dismiss-branch-pill': recognizedMatch.id,
          onClick: () => setDismissedIds(prev => [...prev, recognizedMatch.id])
        }, '×')),
      searchOpen && h('div', { className: 'wn-sbs-search', 'data-brief-search-box': '' },
        h('input', {
          type: 'search', value: query, autoFocus: true, className: 'wn-sbs-input',
          'aria-label': msg('搜索编号或标题…'), placeholder: msg('搜索编号或标题…'), 'data-brief-search': '',
          onChange: (e: { target: HTMLInputElement }) => setQuery(e.target.value),
          onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Escape') setSearchOpen(false); }
        }),
        filtered.length === 0
          ? h('small', { className: 'wn-sbs-muted' }, tr('没有匹配的业务项', 'No matching items'))
          : filtered.map(it =>
              h('div', { key: `${it.kind}:${it.id}`, className: 'wn-sbs-pick' },
                h('span', { className: 'wn-sbs-pick-text', title: `${it.id} · ${it.title}` }, `${it.id} · ${it.title}`),
                h('button', {
                  type: 'button', className: 'wn-sbs-ghost', disabled: busy, 'data-brief-bind': it.id,
                  onClick: () => void bindTarget({ kind: it.kind, id: it.id, requirementId: it.requirementId })
                }, tr('关联', 'Link'))))),
      errorNote && h('small', { className: 'wn-sbs-err', role: 'alert' }, errorNote));
  };
}
