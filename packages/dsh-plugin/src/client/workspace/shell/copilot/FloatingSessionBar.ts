// Persistent Translucent Bottom Native Session Bar + Resizable Split Copilot Stream (Wave 1).
// ZERO custom keyboard shortcuts! Never intercepts Ctrl+K / Cmd+K / Ctrl+J / '/'.
// Zero mode guessing: typing shows lightweight local map-jump matches; Enter/Send ALWAYS streams
// via POST /__worknerve_next/copilot/stream (404-only fallback to /__worknerve_next/ask-map).
import type { CustomLayerSpec, ProposalEnvelope } from '@worknerve/contracts/adapter-sdk';
import type { AskMapSetupCard, NextGenStandaloneTask } from '@worknerve/contracts/nextgen';
import type { WorkbenchReact } from '../../../atlas/WorkbenchApp.ts';
import { msg, term, tr } from '../../i18n/locale.ts';
import { kinds, keyOf, taskState, type Filter, type Place, type Target, type View } from '../../domain/data.ts';
import { icon } from '../ui.ts';
import { createSetupTargetCard, type ApplyCandidateResult } from '../SetupTargetCard.ts';
import { humanizeLayerPresentation, notifyEnterpriseLayersChanged } from '../useConnectionCapabilities.ts';
import type { NativeSessionSummary, NativeUI, SessionBindTarget, SessionCarryOverMeta } from '../../session/native.ts';

export type OmniHighlight = Readonly<{ kind: 'requirement' | 'task' | 'standalone-task' | 'document' | 'event'; id: string; requirementId?: string; title: string; badge?: string }>;
export type OmniMapAction =
  | { kind: 'focus-target'; target: { kind: 'requirement' | 'task' | 'phase' | 'document' | 'event'; id: string; req?: string }; openInspector?: boolean; label: string }
  | { kind: 'apply-scope'; scope: 'risk' | 'mine' | 'recent'; label: string }
  | { kind: 'apply-filter'; filter: Filter; label: string }
  | { kind: 'open-standalone'; taskId?: string; label: string }
  | { kind: 'reset'; label: string }
  | { kind: 'none' };
export type ExternalPromptSignal = Readonly<{ id: number; prompt?: string; autoRun?: boolean }>;
export type AskMapLayerCard =
  | Readonly<{ action: 'create'; spec: CustomLayerSpec; hitCount: number; sampleTitles: readonly string[] }>
  | Readonly<{ action: 'delete'; layerId: string; title: string; spec?: CustomLayerSpec; hitCount?: number; sampleTitles?: readonly string[] }>;

type RoutingSuggestion = Readonly<{ intent: 'observation' | 'code-execution'; workspaceId: string; workspaceTitle: string; workspacePath?: string; reason: string }>;
type ProposalState = 'pending' | 'confirming' | 'confirmed' | 'dismissed' | 'error';
type CopilotSessionMode = 'dsh-native' | 'map-llm-bridge';
type CarryOverTurn = Readonly<{ role: 'user' | 'assistant'; text: string }>;
type ChatTurn = Readonly<{
  id: string; role: 'user' | 'assistant'; text: string; timestamp?: string; fromDsh?: boolean; streaming?: boolean; error?: string; model?: string;
  highlights?: readonly OmniHighlight[]; mapAction?: OmniMapAction; setupCard?: AskMapSetupCard; layerCard?: AskMapLayerCard;
  proposal?: ProposalEnvelope; proposalState?: ProposalState; proposalError?: string; dataQualityNote?: string;
  suggestedWorkspace?: RoutingSuggestion | null; carryOverTurns?: readonly CarryOverTurn[];
}>;
type LocalMatch = { kind: 'place'; key: string; place: Place } | { kind: 'standalone'; key: string; task: NextGenStandaloneTask };
const MAP_DEFAULT_SESSION_KEY = '__map_default__';

export interface FloatingSessionBarProps {
  v: View; search: (query: string) => Place[]; focusedReq?: string; language: string; native?: NativeUI;
  popoverOpen?: boolean; inspectorOpen?: boolean; compactViewport?: boolean; hidden?: boolean;
  externalPromptSignal?: ExternalPromptSignal;
  onVisit: (target: Target & { snippet?: string }) => void; onOpenStandalone: (taskId?: string) => void;
  onMapAction?: (action: OmniMapAction) => void; onSetupApplied?: (result: ApplyCandidateResult) => void;
  onPersonalLayerChanged?: () => void; onOpenWorkshop?: () => void; onEscalateWorkshop?: () => void; onExpandSplit?: () => void;
}
export interface FloatingSessionBarParts { bar: unknown; panel: unknown; expanded: boolean; collapse: () => void }

function normalizeRoute(raw: any): RoutingSuggestion | null {
  if (!raw || typeof raw !== 'object' || typeof raw.workspaceId !== 'string' || !raw.workspaceId) return null;
  const intent = raw.intent === 'code-execution' ? 'code-execution' : 'observation';
  return {
    intent, workspaceId: raw.workspaceId,
    workspaceTitle: raw.workspaceTitle ? term(String(raw.workspaceTitle)) : msg('WorkNerve 业务观察'),
    ...(typeof raw.workspacePath === 'string' ? { workspacePath: raw.workspacePath } : {}),
    reason: raw.reason ? term(String(raw.reason)) : tr('默认路由至业务观察空间', 'Routed to observation workspace')
  };
}

function parseLayerCard(raw: unknown): AskMapLayerCard | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, any>;
  if (obj.action === 'create' && obj.spec?.layerId && obj.spec?.title) {
    return { action: 'create', spec: obj.spec as CustomLayerSpec, hitCount: typeof obj.hitCount === 'number' ? Math.max(0, Math.floor(obj.hitCount)) : 0, sampleTitles: Array.isArray(obj.sampleTitles) ? obj.sampleTitles.filter((x: unknown) => typeof x === 'string') : [] };
  }
  if (obj.action === 'delete' && typeof obj.layerId === 'string' && obj.layerId.trim()) {
    return { action: 'delete', layerId: obj.layerId.trim(), title: typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim() : obj.layerId.trim(), ...(obj.spec ? { spec: obj.spec as CustomLayerSpec } : {}) };
  }
  return undefined;
}

function parseProposal(raw: unknown): ProposalEnvelope | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const p = raw as Record<string, any>;
  return typeof p.proposalId === 'string' && p.proposalId && typeof p.kind === 'string' ? (p as ProposalEnvelope) : undefined;
}

async function consumeSseStream(res: Response, onEvent: (ev: string, data: any) => void): Promise<void> {
  const reader = res.body?.getReader();
  if (!reader) return;
  const decoder = new TextDecoder();
  let buf = '', ev = 'message', dataLines: string[] = [];
  const flush = () => {
    if (!dataLines.length) return;
    const raw = dataLines.join('\n').trim(), name = ev || 'message';
    ev = 'message'; dataLines = [];
    if (!raw) return;
    try { onEvent(name, JSON.parse(raw)); } catch { onEvent(name, { text: raw }); }
  };
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
      const line = buf.slice(0, i).replace(/\r$/, '');
      buf = buf.slice(i + 1);
      if (line === '') flush();
      else if (line.startsWith('event:')) ev = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
    }
  }
  flush();
}

export function createFloatingSessionBar(React: WorkbenchReact) {
  const h = React.createElement;
  const SetupTargetCard = createSetupTargetCard(React);
  const sendSvg = () => h('svg', { width: 13, height: 13, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
    h('line', { x1: 12, y1: 19, x2: 12, y2: 5 }), h('polyline', { points: '6 11 12 5 18 11' }));

  return function useFloatingSessionBar({
    v, search, focusedReq, language, native, popoverOpen = false, inspectorOpen = false,
    compactViewport = false, hidden = false, externalPromptSignal, onVisit, onOpenStandalone,
    onMapAction, onSetupApplied, onPersonalLayerChanged, onOpenWorkshop, onEscalateWorkshop, onExpandSplit
  }: FloatingSessionBarProps): FloatingSessionBarParts {
    const inputRef = React.useRef<HTMLInputElement | null>(null);
    const barRef = React.useRef<HTMLDivElement | null>(null);
    const panelRef = React.useRef<HTMLElement | null>(null);
    const feedRef = React.useRef<HTMLDivElement | null>(null);
    const abortRef = React.useRef<AbortController | null>(null);
    const resizeCleanupRef = React.useRef<(() => void) | null>(null);
    const lastExtIdRef = React.useRef(0);
    const msgSeqRef = React.useRef(0);

    const [query, setQuery] = React.useState('');
    const [matchesOpen, setMatchesOpen] = React.useState(false);
    const [activeMatchIdx, setActiveMatchIdx] = React.useState(-1);
    const [expanded, setExpanded] = React.useState(false);
    const [splitHeight, setSplitHeight] = React.useState<number | null>(null);
    const [turnsBySession, setTurnsBySession] = React.useState<Record<string, readonly ChatTurn[]>>({});
    const [modeBySession, setModeBySession] = React.useState<Record<string, CopilotSessionMode>>({});
    const [transcriptError, setTranscriptError] = React.useState<string | null>(null);
    const [streaming, setStreaming] = React.useState(false);
    const [modelBadge, setModelBadge] = React.useState<string | null>(null);
    const [liveSessions, setLiveSessions] = React.useState<readonly NativeSessionSummary[]>([]);
    const [selectedSessionId, setSelectedSessionId] = React.useState('');
    const [sessionMenuOpen, setSessionMenuOpen] = React.useState(false);
    const [lastRoute, setLastRoute] = React.useState<RoutingSuggestion | null>(null);
    const [layerStates, setLayerStates] = React.useState<Record<string, string>>({});

    const activeSessionKey = selectedSessionId || MAP_DEFAULT_SESSION_KEY;
    const messages: readonly ChatTurn[] = turnsBySession[activeSessionKey] ?? [];
    const activeMode: CopilotSessionMode = selectedSessionId
      ? (modeBySession[selectedSessionId] ?? 'map-llm-bridge')
      : 'map-llm-bridge';

    const updateSessionTurns = (sessionKey: string, fn: (prev: readonly ChatTurn[]) => readonly ChatTurn[]) =>
      setTurnsBySession(prev => ({ ...prev, [sessionKey]: fn(prev[sessionKey] ?? []) }));
    const updateTurnIn = (sessionKey: string, id: string, fn: (t: ChatTurn) => ChatTurn) =>
      updateSessionTurns(sessionKey, list => list.map(m => (m.id === id ? fn(m) : m)));

    const nativeSessionsKey = React.useSyncExternalStore(
      native?.subscribeSessions ?? (() => () => {}),
      () => JSON.stringify(native?.listSessions?.() ?? [])
    );
    const dshSessions: readonly NativeSessionSummary[] = (() => {
      const map = new Map<string, NativeSessionSummary>();
      for (const s of JSON.parse(nativeSessionsKey) as NativeSessionSummary[]) map.set(s.sessionId, s);
      for (const s of liveSessions) if (!map.has(s.sessionId)) map.set(s.sessionId, s);
      return [...map.values()];
    })();

    async function loadDshTranscript(sid: string, signal?: AbortSignal) {
      if (!sid) return;
      try {
        const res = await fetch(`/__worknerve_next/copilot/transcript?sessionId=${encodeURIComponent(sid)}`, {
          credentials: 'same-origin',
          cache: 'no-store',
          ...(signal ? { signal } : {})
        });
        if (signal?.aborted) return;
        if (res.status === 401 || res.status === 403) {
          setTranscriptError(tr('访问授权已撤销或会话已失效，请重新授权后再读取会话记录。', 'Authorization revoked or expired; please re-authorize to load session transcript.'));
          return;
        }
        if (!res.ok) return;
        const data = await res.json().catch(() => null);
        if (!data || data.ok !== true || !Array.isArray(data.turns)) return;
        setTranscriptError(null);
        const mode: CopilotSessionMode = data.mode === 'dsh-native' ? 'dsh-native' : 'map-llm-bridge';
        setModeBySession(prev => (prev[sid] === mode ? prev : { ...prev, [sid]: mode }));
        const dshTurns: ChatTurn[] = data.turns
          .filter((t: any) => t && (t.role === 'user' || t.role === 'assistant') && typeof t.text === 'string' && t.text.trim())
          .map((t: any, idx: number) => ({
            id: typeof t.id === 'string' && t.id ? t.id : `dsh-${sid}-${idx}`,
            role: t.role as 'user' | 'assistant',
            text: t.text,
            ...(typeof t.timestamp === 'string' ? { timestamp: t.timestamp } : {}),
            fromDsh: true
          }));
        setTurnsBySession(prev => {
          const existing = prev[sid] ?? [];
          const localPending = existing.filter(t => {
            if (t.fromDsh) return false;
            if (mode === 'dsh-native' && !t.streaming && dshTurns.some(d => d.role === t.role && d.text.trim() === t.text.trim())) {
              return false;
            }
            return true;
          });
          return { ...prev, [sid]: [...dshTurns, ...localPending] };
        });
      } catch { /* non-fatal on abort or offline */ }
    }

    // Compact viewport mutual exclusion with Inspector — NEVER destroys chat history!
    React.useEffect(() => { if (compactViewport && inspectorOpen && expanded) { setExpanded(false); setSessionMenuOpen(false); } }, [compactViewport, inspectorOpen, expanded]);
    React.useEffect(() => () => { abortRef.current?.abort(); resizeCleanupRef.current?.(); }, []);
    React.useEffect(() => { if (expanded && feedRef.current) feedRef.current.scrollTop = feedRef.current.scrollHeight; }, [expanded, messages]);

    // Fetch real DSH native transcript whenever selectedSessionId changes, and refresh live on session-transcript SSE!
    React.useEffect(() => {
      if (!selectedSessionId) {
        setTranscriptError(null);
        return;
      }
      const ac = new AbortController();
      void loadDshTranscript(selectedSessionId, ac.signal);
      let es: EventSource | undefined;
      if (typeof EventSource !== 'undefined') {
        try {
          es = new EventSource('/__worknerve_next/events?bindings=1');
          es.addEventListener('session-transcript', (ev: any) => {
            try {
              const payload = JSON.parse(ev.data);
              if (payload?.sessionId === selectedSessionId) {
                void loadDshTranscript(selectedSessionId, ac.signal);
              }
            } catch { /* ignore malformed payload */ }
          });
          es.addEventListener('closed', () => {
            setTranscriptError(tr('访问授权已撤销，会话实时同步已断开。', 'Authorization revoked; live session sync disconnected.'));
            es?.close();
          });
        } catch { /* non-fatal if EventSource unavailable */ }
      }
      return () => {
        ac.abort();
        es?.close();
      };
    }, [selectedSessionId]);

    React.useEffect(() => {
      if (!externalPromptSignal || externalPromptSignal.id <= 0 || hidden || lastExtIdRef.current === externalPromptSignal.id) return;
      lastExtIdRef.current = externalPromptSignal.id;
      const next = externalPromptSignal.prompt?.trim() ?? '';
      if (next && externalPromptSignal.autoRun) { void sendPrompt(next); return; }
      if (typeof externalPromptSignal.prompt === 'string') setQuery(externalPromptSignal.prompt);
      requestAnimationFrame(() => inputRef.current?.focus());
    }, [externalPromptSignal, hidden]);

    React.useEffect(() => {
      if (!matchesOpen && !sessionMenuOpen) return;
      const onDown = (e: PointerEvent) => {
        if (!(e.target instanceof Node) || barRef.current?.contains(e.target) || panelRef.current?.contains(e.target)) return;
        setMatchesOpen(false); setSessionMenuOpen(false);
      };
      document.addEventListener('pointerdown', onDown, true);
      return () => document.removeEventListener('pointerdown', onDown, true);
    }, [matchesOpen, sessionMenuOpen]);

    const trimmed = query.trim();
    const localMatches: readonly LocalMatch[] = (() => {
      if (!trimmed) return [];
      const out: LocalMatch[] = [], toks = trimmed.toLowerCase().split(/\s+/).filter(Boolean);
      for (const p of search(trimmed).slice(0, 6)) out.push({ kind: 'place', key: keyOf(p), place: p });
      for (const t of (v.snapshot.standaloneTasks ?? [])) {
        const hay = `${t.id} ${t.title} ${t.taskType ?? ''} ${term(taskState[t.state] ?? t.state)}`.toLowerCase();
        if (toks.every(k => hay.includes(k))) out.push({ kind: 'standalone', key: 'st/' + t.id, task: t });
      }
      return out.slice(0, 6);
    })();

    const selectedSession = dshSessions.find(s => s.sessionId === selectedSessionId) ?? null;
    const activeWorkspaceId = selectedSession?.workspaceId ?? lastRoute?.workspaceId ?? native?.listWorkspaces?.()[0]?.workspaceId;

    React.useEffect(() => {
      setActiveMatchIdx(prev => {
        if (!matchesOpen || localMatches.length === 0) return -1;
        return prev >= localMatches.length ? localMatches.length - 1 : prev;
      });
    }, [matchesOpen, localMatches.length, trimmed]);

    function selectLocalMatch(m: LocalMatch) {
      setMatchesOpen(false);
      setActiveMatchIdx(-1);
      setQuery('');
      if (m.kind === 'standalone') onOpenStandalone(m.task.id);
      else onVisit(m.place);
    }

    function expandPanel() {
      if (compactViewport) onExpandSplit?.();
      setExpanded(true); setMatchesOpen(false); setActiveMatchIdx(-1);
      requestAnimationFrame(() => inputRef.current?.focus());
    }

    async function sendPrompt(rawPrompt: string) {
      const prompt = rawPrompt.trim();
      if (!prompt) return;
      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;
      const targetSessionId = selectedSessionId;
      const targetSessionKey = targetSessionId || MAP_DEFAULT_SESSION_KEY;
      const userId = `u-${++msgSeqRef.current}`, botId = `a-${++msgSeqRef.current}`;
      const currentTurns = turnsBySession[targetSessionKey] ?? [];
      const history = currentTurns.filter(m => !m.error && m.text.trim()).slice(-12).map(m => ({ role: m.role, text: m.text }));
      setQuery(''); setMatchesOpen(false); setActiveMatchIdx(-1); setSessionMenuOpen(false); setTranscriptError(null);
      if (compactViewport) onExpandSplit?.();
      setExpanded(true); setStreaming(true);
      updateSessionTurns(targetSessionKey, prev => [
        ...prev,
        { id: userId, role: 'user', text: prompt },
        { id: botId, role: 'assistant', text: '', streaming: true }
      ]);

      const applyMeta = (p: any) => {
        if (!p || typeof p !== 'object') return;
        const mapAction: OmniMapAction | undefined = p.mapAction?.kind ? p.mapAction : undefined;
        const route = normalizeRoute(p.suggestedWorkspace), proposal = parseProposal(p.proposal);
        const setupCard = p.setupCard?.kind ? (p.setupCard as AskMapSetupCard) : undefined, layerCard = parseLayerCard(p.layerCard);
        const nextMode: CopilotSessionMode | undefined = p.mode === 'dsh-native' ? 'dsh-native' : p.mode === 'map-llm-bridge' ? 'map-llm-bridge' : undefined;
        if (nextMode && targetSessionId) {
          setModeBySession(prev => (prev[targetSessionId] === nextMode ? prev : { ...prev, [targetSessionId]: nextMode }));
        }
        const carryOverTurns: readonly CarryOverTurn[] | undefined = Array.isArray(p.carryOverTurns)
          ? p.carryOverTurns
              .filter((t: any) => t && (t.role === 'user' || t.role === 'assistant') && typeof t.text === 'string' && t.text.trim())
              .map((t: any) => ({ role: t.role as 'user' | 'assistant', text: t.text }))
          : undefined;
        if (typeof p.model === 'string' && p.model.trim()) setModelBadge(p.model.trim());
        if (Array.isArray(p.liveSessions)) {
          setLiveSessions(p.liveSessions.filter((s: any) => s?.sessionId).map((s: any) => ({
            sessionId: String(s.sessionId), title: String(s.title || s.sessionId), ...(typeof s.workspaceId === 'string' ? { workspaceId: s.workspaceId } : {})
          })));
        }
        if (route) setLastRoute(route);
        if (mapAction && mapAction.kind !== 'none') onMapAction?.(mapAction);
        updateTurnIn(targetSessionKey, botId, cur => ({
          ...cur,
          ...(typeof p.model === 'string' ? { model: p.model } : {}),
          ...(Array.isArray(p.highlights) ? { highlights: p.highlights } : {}),
          ...(mapAction ? { mapAction } : {}),
          ...(route ? { suggestedWorkspace: route } : {}),
          ...(proposal ? { proposal, proposalState: 'pending' } : {}),
          ...(setupCard ? { setupCard } : {}),
          ...(layerCard ? { layerCard } : {}),
          ...(carryOverTurns ? { carryOverTurns } : {}),
          ...(nextMode === 'dsh-native' ? { fromDsh: true } : {}),
          ...(typeof p.dataQualityNote === 'string' && p.dataQualityNote.trim() ? { dataQualityNote: p.dataQualityNote.trim() } : {})
        }));
      };

      const authRevokedCopy = tr('访问授权已撤销或未认证（401/403），请重新授权后再继续对话。', 'Authorization revoked or unauthorized (401/403). Please re-authorize to continue.');

      try {
        const res = await fetch('/__worknerve_next/copilot/stream', {
          method: 'POST', credentials: 'same-origin', cache: 'no-store', signal: ac.signal,
          headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Control': '1', 'Accept': 'text/event-stream' },
          body: JSON.stringify({ prompt, history, ...(focusedReq ? { focusedReq } : {}), ...(targetSessionId ? { sessionId: targetSessionId } : {}), ...(activeWorkspaceId ? { workspaceId: activeWorkspaceId } : {}) })
        });
        if (res.status === 401 || res.status === 403) {
          updateTurnIn(targetSessionKey, botId, cur => ({ ...cur, streaming: false, error: authRevokedCopy }));
          return;
        }
        if (res.status === 404) {
          const legacyRes = await fetch('/__worknerve_next/ask-map', {
            method: 'POST', credentials: 'same-origin', cache: 'no-store', signal: ac.signal,
            headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Control': '1' },
            body: JSON.stringify({ prompt, ...(focusedReq ? { focusedReqId: focusedReq } : {}), locale: language === 'en' ? 'en' : 'zh', ...(native?.listWorkspaces ? { workspaces: native.listWorkspaces() } : {}) })
          });
          if (legacyRes.status === 401 || legacyRes.status === 403) {
            updateTurnIn(targetSessionKey, botId, cur => ({ ...cur, streaming: false, error: authRevokedCopy }));
            return;
          }
          if (!legacyRes.ok) throw new Error(`HTTP ${legacyRes.status}`);
          const body = await legacyRes.json().catch(() => null);
          applyMeta(body);
          updateTurnIn(targetSessionKey, botId, cur => ({ ...cur, text: typeof body?.answer === 'string' ? body.answer : cur.text, streaming: false }));
          return;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        await consumeSseStream(res, (ev, data) => {
          if (ac.signal.aborted) return;
          if (ev === 'delta' && typeof data?.text === 'string') updateTurnIn(targetSessionKey, botId, cur => ({ ...cur, text: cur.text + data.text }));
          else if (ev === 'meta') applyMeta(data);
          else if (ev === 'done') {
            applyMeta(data);
            updateTurnIn(targetSessionKey, botId, cur => ({ ...cur, text: cur.text || (typeof data?.answer === 'string' ? data.answer : ''), streaming: false }));
            if (targetSessionId && data?.mode === 'dsh-native') {
              void loadDshTranscript(targetSessionId);
            }
          }
          else if (ev === 'error') updateTurnIn(targetSessionKey, botId, cur => ({ ...cur, streaming: false, error: typeof data?.message === 'string' ? data.message : tr('流式回复中断，请重试', 'Stream interrupted') }));
          else if (ev === 'closed') {
            updateTurnIn(targetSessionKey, botId, cur => ({ ...cur, streaming: false, error: tr('授权已撤回，对话流已关闭', 'Authorization revoked; stream closed') }));
            setStreaming(false);
            ac.abort();
          }
        });
        updateTurnIn(targetSessionKey, botId, cur => (cur.streaming ? { ...cur, streaming: false } : cur));
      } catch (err: any) {
        if (!ac.signal.aborted) updateTurnIn(targetSessionKey, botId, cur => ({ ...cur, streaming: false, error: tr(`连接对话服务失败${err?.message ? `（${err.message}）` : ''}`, `Copilot error${err?.message ? ` (${err.message})` : ''}`) }));
      } finally { if (!ac.signal.aborted) setStreaming(false); }
    }

    async function handleProposal(turnId: string, proposalId: string, action: 'confirm' | 'dismiss') {
      const targetKey = activeSessionKey;
      updateTurnIn(targetKey, turnId, cur => ({ ...cur, proposalState: 'confirming', proposalError: undefined }));
      try {
        const res = await fetch(`/__worknerve_next/proposals/${action}`, {
          method: 'POST', credentials: 'same-origin', cache: 'no-store',
          headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Control': '1' }, body: JSON.stringify({ proposalId })
        });
        if (!res.ok) { const d = await res.json().catch(() => null); updateTurnIn(targetKey, turnId, cur => ({ ...cur, proposalState: 'error', proposalError: String(d?.reason || d?.error || tr('操作失败', 'Action failed')) })); return; }
        updateTurnIn(targetKey, turnId, cur => ({ ...cur, proposalState: action === 'confirm' ? 'confirmed' : 'dismissed' }));
      } catch { updateTurnIn(targetKey, turnId, cur => ({ ...cur, proposalState: 'error', proposalError: tr('网络异常，请重试', 'Network error') })); }
    }

    async function handleLayerMutation(turnId: string, card: AskMapLayerCard) {
      const k = `${turnId}:${card.action}`;
      if (layerStates[k] === 'busy' || layerStates[k] === 'saved' || layerStates[k] === 'deleted') return;
      setLayerStates(prev => ({ ...prev, [k]: 'busy' }));
      try {
        const res = await fetch('/__worknerve_enterprise/personal-layers', {
          method: 'POST', credentials: 'same-origin', cache: 'no-store',
          headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Owner-Action': '1', 'X-WorkNerve-Control': '1' },
          body: JSON.stringify(card.action === 'create' ? { action: 'save', spec: card.spec } : { action: 'delete', layerId: card.layerId })
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || data?.ok === false) { setLayerStates(prev => ({ ...prev, [k]: String(data?.error?.message || data?.error || tr('保存失败', 'Failed')) })); return; }
        setLayerStates(prev => ({ ...prev, [k]: card.action === 'create' ? 'saved' : 'deleted' }));
        notifyEnterpriseLayersChanged(); onPersonalLayerChanged?.();
      } catch { setLayerStates(prev => ({ ...prev, [k]: tr('保存失败', 'Failed') })); }
    }

    async function openInDshChat() {
      const unsavedTurns = messages.filter(m => !m.fromDsh && !m.error && m.text.trim());
      const lastBotWithCarryOver = [...messages].reverse().find(m => m.carryOverTurns && m.carryOverTurns.length > 0);
      const effectiveCarryTurns: readonly CarryOverTurn[] =
        lastBotWithCarryOver?.carryOverTurns ?? unsavedTurns.map(m => ({ role: m.role, text: m.text }));
      const buildCarryPrompt = () => {
        if (effectiveCarryTurns.length === 0) return trimmed;
        const header = selectedSession
          ? tr(`承接地图助手未保存对话（原会话：${selectedSession.title}）：`, `Carry-over from Map Copilot (session: ${selectedSession.title}):`)
          : tr('承接地图助手对话上下文：', 'Carry-over from Map Copilot:');
        const body = effectiveCarryTurns
          .map(t => `${t.role === 'user' ? tr('用户', 'User') : tr('助手', 'Assistant')}: ${t.text}`)
          .join('\n\n');
        return `${header}\n\n${body}`;
      };
      const target: SessionBindTarget | undefined = focusedReq && v.req.has(focusedReq) ? { kind: 'requirement', id: focusedReq, requirementId: focusedReq } : undefined;
      const lastUser = [...effectiveCarryTurns].reverse().find(m => m.role === 'user');
      const lastBot = [...effectiveCarryTurns].reverse().find(m => m.role === 'assistant');
      const carryOver: SessionCarryOverMeta | undefined = lastUser
        ? { scope: target ? 'target' : 'portfolio', question: lastUser.text, ...(lastBot?.text ? { briefSummary: lastBot.text.slice(0, 1200) } : {}) }
        : undefined;

      if (selectedSessionId) {
        if (unsavedTurns.length > 0 && activeMode !== 'dsh-native') {
          const carryPrompt = buildCarryPrompt();
          if (native?.startSession) {
            await native.startSession(activeWorkspaceId, carryPrompt, target, carryOver);
            return;
          }
          try { await navigator.clipboard?.writeText?.(carryPrompt); } catch { /* best-effort */ }
        }
        if (native?.openSession) {
          native.openSession(selectedSessionId);
          return;
        }
      }
      if (!native?.startSession) return;
      await native.startSession(activeWorkspaceId, buildCarryPrompt() || trimmed, target, carryOver);
    }

    function startResize(e: PointerEvent) {
      e.preventDefault();
      resizeCleanupRef.current?.();
      const startY = e.clientY, panelEl = (e.currentTarget as HTMLElement).parentElement, rootEl = panelEl?.closest('.wn') as HTMLElement | null;
      const startH = panelEl?.getBoundingClientRect().height ?? 280, maxH = Math.max(220, (rootEl?.getBoundingClientRect().height ?? 720) - 320);
      const onMove = (ev: PointerEvent) => setSplitHeight(Math.max(180, Math.min(maxH, Math.round(startH + (startY - ev.clientY)))));
      const cleanup = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', cleanup);
        window.removeEventListener('pointercancel', cleanup);
        if (resizeCleanupRef.current === cleanup) resizeCleanupRef.current = null;
      };
      resizeCleanupRef.current = cleanup;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', cleanup);
      window.addEventListener('pointercancel', cleanup);
    }

    const showLocalPopup = matchesOpen && localMatches.length > 0 && !popoverOpen;

    const onInputKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation();
        if (matchesOpen) { setMatchesOpen(false); setActiveMatchIdx(-1); }
        else if (sessionMenuOpen) setSessionMenuOpen(false);
        else if (expanded) setExpanded(false);
        else inputRef.current?.blur();
      } else if (e.key === 'ArrowDown' && showLocalPopup) {
        e.preventDefault(); e.stopPropagation();
        setActiveMatchIdx(prev => (prev + 1) % localMatches.length);
      } else if (e.key === 'ArrowUp' && showLocalPopup) {
        e.preventDefault(); e.stopPropagation();
        setActiveMatchIdx(prev => (prev <= 0 ? localMatches.length - 1 : prev - 1));
      } else if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault(); e.stopPropagation();
        if (showLocalPopup && activeMatchIdx >= 0 && activeMatchIdx < localMatches.length) {
          selectLocalMatch(localMatches[activeMatchIdx]);
          return;
        }
        if (trimmed) void sendPrompt(trimmed);
      }
    };

    if (hidden) return { bar: null, panel: null, expanded: false, collapse: () => setExpanded(false) };

    const sessionPillLabel = selectedSession ? selectedSession.title : (lastRoute?.workspaceTitle ?? tr('DSH 会话', 'DSH Session'));
    const modePillLabel = activeMode === 'dsh-native'
      ? tr('DSH 原生会话', 'DSH Native Session')
      : tr('地图流式助手 · 已同步会话上下文', 'Map Copilot · Session Context Synced');

    const renderSessionControls = (compact: boolean) => h('div', { className: 'wn-fb-meta' + (compact ? ' is-compact' : '') },
      h('button', { type: 'button', className: 'wn-fb-session-pill', 'data-omni-route-pill': '', 'aria-expanded': sessionMenuOpen, title: `${sessionPillLabel} · ${modePillLabel}`, onClick: () => setSessionMenuOpen(o => !o) },
        h('span', { className: 'wn-fb-session-dot', 'aria-hidden': true }), h('span', { className: 'wn-fb-session-name' }, sessionPillLabel),
        modelBadge && h('em', { className: 'wn-fb-model' }, modelBadge), icon(h, 'chevron-down', 11)),
      !compact && h('span', { className: 'wn-fb-model wn-fb-mode-pill', 'data-copilot-mode': activeMode }, modePillLabel),
      sessionMenuOpen && h('div', { className: 'wn-fb-session-menu', role: 'menu', 'data-omni-workspace-menu': '' },
        h('button', { type: 'button', role: 'menuitemradio', 'aria-checked': !selectedSessionId, className: 'wn-fb-session-opt' + (!selectedSessionId ? ' active' : ''), onClick: () => { setSelectedSessionId(''); setSessionMenuOpen(false); } }, tr('新建 / 自动路由会话', 'New / auto-routed session')),
        dshSessions.slice(0, 8).map(s => h('button', { key: s.sessionId, type: 'button', role: 'menuitemradio', 'aria-checked': selectedSessionId === s.sessionId, className: 'wn-fb-session-opt' + (selectedSessionId === s.sessionId ? ' active' : ''), onClick: () => { setSelectedSessionId(s.sessionId); setSessionMenuOpen(false); } },
          h('span', null, s.title), s.workspaceTitle && h('small', null, s.workspaceTitle)))),
      (native?.openSession || native?.startSession) && h('button', { type: 'button', className: 'wn-fb-open-dsh', 'data-omni-launch': '', title: tr('在 DSH 对话中打开', 'Open in DSH Chat'), onClick: () => void openInDshChat() }, compact ? '↗' : tr('在 DSH 对话中打开 ↗', 'Open in DSH ↗')));

    const renderComposer = (inSplit: boolean) => h('div', { ref: barRef, className: inSplit ? 'wn-fb-composer is-split' : 'wn-floating-bar', 'data-omni-bar': '', 'data-ask-capsule': '', 'data-native': '' },
      showLocalPopup && h('div', { className: 'wn-fb-matches', role: 'listbox', 'data-omni-dropdown': '' },
        localMatches.map((m, idx) => h('button', { key: m.key, id: `wn-fb-match-${idx}`, type: 'button', role: 'option', 'aria-selected': idx === activeMatchIdx, className: 'wn-fb-match' + (idx === activeMatchIdx ? ' is-active' : ''), 'data-omni-item': m.kind === 'place' ? m.place.id : m.task.id, onMouseEnter: () => setActiveMatchIdx(idx), onClick: () => selectLocalMatch(m) },
          icon(h, m.kind === 'place' ? m.place.kind : 'task', 14),
          h('span', { className: 'wn-fb-match-title' }, m.kind === 'place' ? m.place.title : `${m.task.id} · ${m.task.title}`),
          h('em', { className: 'wn-fb-match-kind' }, m.kind === 'place' ? term(kinds[m.place.kind]) : msg('独立待办'))))),
      !inSplit && renderSessionControls(true),
      h('input', { ref: inputRef, type: 'text', className: 'wn-fb-input', 'data-omni-input': '', 'data-ask-input': '', value: query, placeholder: tr('提问业务进展或风险，输入可快速定位…', 'Ask progress or risks, or type to locate…'), 'aria-label': tr('向业务地图提问或定位对象', 'Ask business map or locate object'), 'aria-activedescendant': showLocalPopup && activeMatchIdx >= 0 ? `wn-fb-match-${activeMatchIdx}` : undefined, onFocus: () => { if (trimmed) setMatchesOpen(true); }, onChange: (e: { target: HTMLInputElement }) => { setQuery(e.target.value); setMatchesOpen(Boolean(e.target.value.trim())); setActiveMatchIdx(-1); }, onKeyDown: onInputKeyDown }),
      !inSplit && h('button', { type: 'button', className: 'wn-fb-expand', 'data-copilot-expand': '', 'aria-label': tr('展开对话面板', 'Expand session panel'), onClick: expandPanel }, messages.length > 0 ? tr(`对话 (${Math.ceil(messages.length / 2)})`, `Chat (${Math.ceil(messages.length / 2)})`) : tr('展开', 'Expand')),
      h('button', { type: 'button', className: 'wn-fb-send', disabled: streaming || !trimmed, 'aria-label': msg('发送提问'), 'data-omni-send': '', onClick: () => void sendPrompt(trimmed) }, sendSvg()));

    const panel = expanded && h('section', { ref: panelRef, className: 'wn-copilot-split', role: 'region', 'aria-label': tr('WorkNerve 对话面板', 'WorkNerve Copilot Panel'), 'data-omni-reply': '', 'data-copilot-split': '', style: splitHeight ? { height: `${splitHeight}px` } : undefined },
      h('div', { className: 'wn-copilot-handle', role: 'separator', 'aria-orientation': 'horizontal', 'aria-label': tr('拖拽调整对话面板高度', 'Resize copilot panel'), onPointerDown: startResize }, h('i', { 'aria-hidden': true })),
      h('header', { className: 'wn-copilot-head' },
        h('div', { className: 'wn-copilot-head-left' }, icon(h, 'agent', 14), h('strong', null, tr('WorkNerve 对话', 'WorkNerve Copilot')), focusedReq && h('span', { className: 'wn-copilot-focus' }, focusedReq)),
        renderSessionControls(false),
        h('button', { type: 'button', className: 'wn-copilot-collapse', 'aria-label': msg('关闭'), 'data-omni-reply-close': '', onClick: () => { setExpanded(false); setSessionMenuOpen(false); } }, icon(h, 'close', 14))),
      h('div', { ref: feedRef, className: 'wn-copilot-feed' },
        transcriptError && h('div', { className: 'wn-copilot-err', role: 'alert' }, transcriptError),
        messages.length === 0
          ? h('div', { className: 'wn-copilot-empty' }, tr('输入业务问题，实时结合当前地图与已授权事实分析；所有写操作均需人工确认。', 'Ask anything about current business facts; all write actions require confirmation.'))
          : messages.map(turn => h('article', { key: turn.id, className: 'wn-copilot-msg is-' + turn.role, 'data-copilot-role': turn.role, ...(turn.fromDsh ? { 'data-from-dsh': '1' } : {}) },
              turn.text && h('p', { className: 'wn-copilot-text', ...(turn.role === 'assistant' ? { 'data-omni-answer': '' } : {}) }, turn.text),
              turn.streaming && !turn.text && h('span', { className: 'wn-copilot-streaming' }, tr('正在思考…', 'Thinking…')),
              turn.error && h('div', { className: 'wn-copilot-err', role: 'alert' }, turn.error),
              turn.dataQualityNote && h('small', { className: 'wn-copilot-quality' }, turn.dataQualityNote),
              turn.highlights && turn.highlights.length > 0 && h('div', { className: 'wn-omni-chips' },
                turn.highlights.map(item => h('button', { key: `${item.kind}:${item.id}`, type: 'button', className: 'wn-omni-chip', 'data-omni-highlight': item.id, onClick: () => item.kind === 'standalone-task' ? onOpenStandalone(item.id) : onVisit({ kind: item.kind, id: item.id, ...(item.requirementId ? { req: item.requirementId } : {}) }) }, h('span', null, item.title), item.badge && h('small', null, item.badge)))),
              turn.setupCard && h(SetupTargetCard, { setupCard: turn.setupCard, compact: true, onApplied: (r: ApplyCandidateResult) => onSetupApplied?.(r), onOpenConnections: onOpenWorkshop, onEscalate: onEscalateWorkshop }),
              turn.layerCard && (() => {
                const card = turn.layerCard, st = layerStates[`${turn.id}:${card.action}`], isCreate = card.action === 'create';
                const id = isCreate ? card.spec.layerId : card.layerId, title = isCreate ? card.spec.title : card.title;
                return h('div', { className: 'wn-omni-layer-card', 'data-omni-layer-card': card.action, 'data-omni-layer-id': id },
                  h('div', { className: 'wn-omni-layer-head' }, h('strong', { className: 'wn-omni-layer-title' }, title), isCreate && h('span', { className: 'wn-omni-layer-badge' }, humanizeLayerPresentation(card.spec.presentation))),
                  isCreate && h('span', { className: 'wn-omni-layer-hits', 'data-omni-layer-hits': String(card.hitCount) }, `${msg('当前命中 ')}${card.hitCount}${msg(' 条')}`),
                  st === 'saved' ? h('span', { className: 'wn-omni-layer-done ok', 'data-omni-layer-saved': '' }, tr('已保存并点亮个人图层', 'Saved & enabled'))
                    : st === 'deleted' ? h('span', { className: 'wn-omni-layer-done', 'data-omni-layer-deleted': '' }, msg('已从本机移除该个人图层'))
                    : h('button', { type: 'button', className: isCreate ? 'wn-ap-btn primary' : 'wn-ap-btn danger-solid', disabled: st === 'busy', ...(isCreate ? { 'data-save-personal-layer': id } : { 'data-delete-personal-layer': id }), onClick: () => void handleLayerMutation(turn.id, card) }, isCreate ? msg('保存并点亮图层') : msg('确认删除图层')));
              })(),
              turn.proposal && h('div', { className: 'wn-proposal-card', 'data-proposal-card': turn.proposal.proposalId, 'data-proposal-kind': turn.proposal.kind },
                h('div', { className: 'wn-proposal-head' }, h('span', { className: 'wn-proposal-tag' }, tr('待人工确认', 'Confirmation required')), h('strong', null, turn.proposal.summary)),
                turn.proposalError && h('small', { className: 'wn-copilot-err' }, turn.proposalError),
                turn.proposalState === 'confirmed' ? h('span', { className: 'wn-proposal-done ok', 'data-proposal-confirmed': turn.proposal.proposalId }, tr('✓ 已确认提交', '✓ Confirmed'))
                  : turn.proposalState === 'dismissed' ? h('span', { className: 'wn-proposal-done', 'data-proposal-dismissed': turn.proposal.proposalId }, tr('已取消', 'Dismissed'))
                  : h('div', { className: 'wn-proposal-actions' },
                      h('button', { type: 'button', className: 'wn-ap-btn primary', disabled: turn.proposalState === 'confirming', 'data-proposal-confirm': turn.proposal.proposalId, onClick: () => void handleProposal(turn.id, turn.proposal!.proposalId, 'confirm') }, tr('确认提交', 'Confirm')),
                      h('button', { type: 'button', className: 'wn-ap-btn', disabled: turn.proposalState === 'confirming', 'data-proposal-dismiss': turn.proposal.proposalId, onClick: () => void handleProposal(turn.id, turn.proposal!.proposalId, 'dismiss') }, msg('取消'))))))),
      h('div', { className: 'wn-copilot-foot' }, renderComposer(true)));

    return { bar: !expanded ? renderComposer(false) : null, panel, expanded, collapse: () => setExpanded(false) };
  };
}
