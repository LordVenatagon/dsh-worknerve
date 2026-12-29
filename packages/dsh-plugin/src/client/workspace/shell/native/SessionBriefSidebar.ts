// Minimal Work-Hosted Session Sidebar (Wave 1):
// - Unattached: quiet <= 56px single muted row + ghost [+ 关联], optional 1-line dismissible git branch match pill.
// - Bound: Line 1 [Target ID] Title (click -> map) + quiet [解绑]; Line 2 compact facts + collapsed 上下文帧 toggle;
//   anti-rebind lock cue (>= 1 turn) + 1-line inline unbind confirm; non-blocking amber branch-switch drift strip.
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
      contextText: string;
    }>
  | Readonly<{
      bound: false;
      workspaceId: string;
      sessionId: string;
      suggestions: readonly Readonly<{
        kind: 'requirement' | 'task';
        id: string;
        requirementId: string;
        title: string;
        state: string;
        confidence: 'high' | 'medium';
        reasons: readonly string[];
      }>[];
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

function formatMonthDay(dateStr?: string | null): string {
  if (!dateStr) return '';
  const m = /(\d{2})-(\d{2})/.exec(dateStr);
  return m ? `${m[1]}-${m[2]}` : dateStr.slice(0, 10);
}

function isBranchSuggestion(reasons: readonly string[]): boolean {
  return reasons.some(r => /git|分支|branch/i.test(r));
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
    const [dismissedBranchId, setDismissedBranchId] = React.useState<string | null>(null);
    const [keptDriftBranch, setKeptDriftBranch] = React.useState<string | null>(null);
    const [busy, setBusy] = React.useState(false);
    const [errorNote, setErrorNote] = React.useState<string | null>(null);
    const [tick, bump] = React.useState(0);

    React.useEffect(() => {
      setSearchOpen(false);
      setQuery('');
      setShowCtx(false);
      setConfirmUnbind(false);
      setDismissedBranchId(null);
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
      const isLocked = meta.antiRebindLocked || completedTurns >= 1;
      const planMd = formatMonthDay(req?.currentPlan);
      const facts = [req?.lifecycle ? term(req.lifecycle) : '', planMd ? `${tr('计划', 'Plan')} ${planMd}` : ''].filter(Boolean);
      const drift = meta.branchDrift && meta.branchDrift.currentBranch !== keptDriftBranch ? meta.branchDrift : null;
      const driftTurns = drift ? Math.max(drift.completedTurns, completedTurns) : completedTurns;
      const driftMatch = drift?.matchedTarget;

      return h('div', { className: 'wn-sbs', 'data-business-brief': 'bound' },
        h('style', null, sessionSidebarStyles),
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
          h('button', {
            type: 'button', className: 'wn-sbs-ghost', disabled: busy, 'data-brief-unbind': '',
            onClick: () => { setConfirmUnbind(v => !v); setErrorNote(null); }
          }, tr('解绑', 'Detach'))),
        h('div', { className: 'wn-sbs-meta' },
          facts.length > 0 && h('span', { className: 'wn-sbs-facts' }, facts.join(' · ')),
          h('button', {
            type: 'button', className: 'wn-sbs-ctx-toggle', 'aria-expanded': showCtx, 'data-brief-toggle-ctx': '',
            onClick: () => setShowCtx(v => !v)
          }, showCtx ? tr('上下文帧 ▾', 'Context ▾') : tr('上下文帧 ▸', 'Context ▸')),
          isLocked && h('span', {
            className: 'wn-sbs-lock', 'data-anti-rebind-lock': '',
            title: tr('已有完成轮次，本会话已锁定当前需求上下文', 'Context locked to this requirement after first turn')
          }, tr('已锁定本会话上下文', 'Context locked'))),
        confirmUnbind && h('div', { className: 'wn-sbs-confirm', role: 'group', 'data-unbind-confirm': '' },
          h('span', { className: 'wn-sbs-confirm-text' },
            tr('解绑后停止注入上下文；为防串味，本会话不可改绑其他需求', 'Stops context injection; this session cannot rebind to another item')),
          h('div', { className: 'wn-sbs-confirm-actions' },
            h('button', { type: 'button', className: 'wn-sbs-btn-danger', disabled: busy, 'data-confirm-unbind': '', onClick: () => void executeUnbind() }, tr('确认解绑', 'Confirm detach')),
            h('button', { type: 'button', className: 'wn-sbs-ghost', disabled: busy, 'data-cancel-unbind': '', onClick: () => setConfirmUnbind(false) }, msg('取消')))),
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
            h('button', { type: 'button', className: 'wn-sbs-drift-btn', disabled: busy, 'data-drift-unbind': '', onClick: () => setConfirmUnbind(true) }, tr('解绑', 'Detach')))),
        errorNote && h('small', { className: 'wn-sbs-err', role: 'alert' }, errorNote),
        showCtx && h('pre', { className: 'wn-ctx-pre wn-sbs-pre', 'data-brief-ctx-pre': '' }, brief.contextText));
    }

    const branchMatch = brief.suggestions.find(s => s.confidence === 'high' && isBranchSuggestion(s.reasons))
      ?? brief.suggestions.find(s => s.confidence === 'high');
    const showBranchPill = Boolean(branchMatch && dismissedBranchId !== branchMatch.id && !searchOpen);
    const q = query.trim().toLowerCase();
    const filtered = searchOpen
      ? bindables.filter(it => !q || it.id.toLowerCase().includes(q) || it.title.toLowerCase().includes(q) || it.subtitle.toLowerCase().includes(q)).slice(0, 6)
      : [];

    return h('div', { className: 'wn-sbs is-unbound', 'data-business-brief': 'unbound' },
      h('style', null, sessionSidebarStyles),
      h('div', { className: 'wn-sbs-quiet-row' },
        h('span', { className: 'wn-sbs-muted' }, tr('未关联业务项', 'No linked item')),
        h('button', {
          type: 'button', className: 'wn-sbs-ghost', disabled: busy, 'data-brief-open-bind': '',
          onClick: () => { setSearchOpen(v => !v); setErrorNote(null); }
        }, searchOpen ? msg('取消') : tr('+ 关联', '+ Link'))),
      showBranchPill && branchMatch && h('div', { className: 'wn-sbs-branch-pill', 'data-branch-match-pill': branchMatch.id },
        h('span', { className: 'wn-sbs-branch-label', title: `${branchMatch.id} ${branchMatch.title}` }, tr(`分支匹配 ${branchMatch.id}`, `Branch match ${branchMatch.id}`)),
        h('span', { className: 'wn-sbs-branch-sep', 'aria-hidden': true }, '·'),
        h('button', {
          type: 'button', className: 'wn-sbs-branch-act', disabled: busy, 'data-confirm-suggestion': branchMatch.id,
          onClick: () => void bindTarget({ kind: branchMatch.kind, id: branchMatch.id, requirementId: branchMatch.requirementId })
        }, tr('关联', 'Link')),
        h('button', {
          type: 'button', className: 'wn-sbs-branch-dismiss', 'aria-label': msg('关闭'), 'data-dismiss-branch-pill': branchMatch.id,
          onClick: () => setDismissedBranchId(branchMatch.id)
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
