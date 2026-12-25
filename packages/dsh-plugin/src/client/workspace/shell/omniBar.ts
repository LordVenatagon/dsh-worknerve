// Unified Topbar Ask/Locate Capsule + Right-Lane Non-Blocking Map Brief Card for WorkNerve.
// Resting state: 32px single-row capsule inside `.wn-head` (`0px²` canvas occlusion, zero bottom bar).
// Dual-mode interaction:
//   1. Instant `Ctrl+K` local search & locate across requirements, standaloneTasks,
//      phases, tasks, documents, people, systems, events, and evidence (`#wn-results` anchored under topbar).
//   2. In-place Business Context Q&A via `POST /__worknerve_next/ask-map`, docking a calm
//      Atlas brief reply card in the Right Reading Lane (`top: 148px; right: 14px`) below the Date Ruler
//      while synchronizing the map camera/scope in real time, with 1-click escalation to full DSH chat.

import type { AskMapSetupCard, NextGenStandaloneTask } from '@worknerve/contracts/nextgen';
import type { WorkbenchReact } from '../../atlas/WorkbenchApp.ts';
import { msg, term } from '../i18n/locale.ts';
import { kinds, keyOf, taskState, type Filter, type Place, type Target, type View } from '../domain/data.ts';
import { icon } from './ui.ts';
import { createSetupTargetCard, type ApplyCandidateResult } from './SetupTargetCard.ts';
import {
  isTargetAlertSnoozed,
  snoozeTargetAlert,
  unsnoozeTargetAlert,
  type NativeUI,
  type SessionBindTarget,
  type SessionCarryOverMeta
} from '../session/native.ts';

type RouteIntent = 'observation' | 'code-execution';

type WorkspaceAlternative = Readonly<{
  id: string;
  title: string;
  path?: string;
}>;

type RoutingSuggestion = Readonly<{
  intent: RouteIntent;
  workspaceId: string;
  workspaceTitle: string;
  workspacePath?: string;
  reason: string;
  observationWorkspaceId?: string;
  alternatives: readonly WorkspaceAlternative[];
}>;

export type OmniHighlight = Readonly<{
  kind: 'requirement' | 'task' | 'standalone-task' | 'document' | 'event';
  id: string;
  requirementId?: string;
  title: string;
  badge?: string;
}>;

export type OmniMapAction =
  | { kind: 'focus-target'; target: { kind: 'requirement' | 'task' | 'phase' | 'document' | 'event'; id: string; req?: string }; openInspector?: boolean; label: string }
  | { kind: 'apply-scope'; scope: 'risk' | 'mine' | 'recent'; label: string }
  | { kind: 'apply-filter'; filter: Filter; label: string }
  | { kind: 'open-standalone'; taskId?: string; label: string }
  | { kind: 'reset'; label: string }
  | { kind: 'none' };

export type ExternalPromptSignal = Readonly<{
  id: number;
  prompt?: string;
  autoRun?: boolean;
}>;

type AskMapReply = Readonly<{
  question: string;
  mode?: 'setup' | 'map';
  answer: string;
  setupCard?: AskMapSetupCard;
  highlights: readonly OmniHighlight[];
  mapAction: OmniMapAction;
  suggestedWorkspace: RoutingSuggestion | null;
  dataQualityNote?: string;
}>;

type OmniEntry =
  | { entryKind: 'place'; key: string; place: Place; localHit: boolean }
  | { entryKind: 'standalone'; key: string; task: NextGenStandaloneTask };

export interface OmniBarProps {
  v: View;
  search: (query: string) => Place[];
  focusedReq?: string;
  language: string;
  native?: NativeUI;
  searchMenuOpen: boolean;
  popoverOpen?: boolean;
  rightLaneBlocked?: boolean;
  hidden?: boolean;
  coldStart?: boolean;
  focusSignal: number;
  externalPromptSignal?: ExternalPromptSignal;
  onVisit: (target: Target & { snippet?: string }) => void;
  onOpenStandalone: (taskId?: string) => void;
  onMapAction?: (action: OmniMapAction) => void;
  onSetupApplied?: (result: ApplyCandidateResult) => void;
  onOpenWorkshop?: () => void;
  onEscalateWorkshop?: () => void;
}

export interface OmniBarParts {
  capsule: unknown;
  overlay: unknown;
  hasSetupOverlay: boolean;
}

function normalizeRoutingResponse(raw: any): RoutingSuggestion | null {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.workspaceId === 'string' && raw.workspaceId) {
    const intent: RouteIntent = raw.intent === 'code-execution' ? 'code-execution' : 'observation';
    const alternatives: WorkspaceAlternative[] = Array.isArray(raw.alternatives)
      ? raw.alternatives
          .filter((a: any) => a && typeof a.id === 'string')
          .map((a: any) => ({
            id: String(a.id),
            title: String(a.title || a.id),
            ...(typeof a.path === 'string' ? { path: a.path } : {})
          }))
      : [];
    return {
      intent,
      workspaceId: raw.workspaceId,
      workspaceTitle: String(raw.workspaceTitle || (intent === 'observation' ? 'WorkNerve 业务观察' : raw.workspaceId)),
      ...(typeof raw.workspacePath === 'string' ? { workspacePath: raw.workspacePath } : {}),
      reason: String(raw.reason || (intent === 'observation' ? '业务查询默认进入独立观察空间，不污染代码仓库' : '匹配本地代码工作区')),
      ...(typeof raw.observationWorkspaceId === 'string' ? { observationWorkspaceId: raw.observationWorkspaceId } : {}),
      alternatives
    };
  }
  if (Array.isArray(raw.candidates) && raw.candidates.length > 0) {
    const top = raw.candidates.find((c: any) => c.workspaceId === raw.matchedWorkspaceId) ?? raw.candidates[0];
    if (!top?.workspaceId) return null;
    const isObs = String(top.title ?? '').includes('业务观察');
    return {
      intent: isObs ? 'observation' : 'code-execution',
      workspaceId: String(top.workspaceId),
      workspaceTitle: String(top.title || top.workspaceId),
      ...(typeof top.cwd === 'string' ? { workspacePath: top.cwd } : {}),
      reason: Array.isArray(top.reasons) && top.reasons[0] ? String(top.reasons[0]) : '自动匹配工作区',
      alternatives: raw.candidates.map((c: any) => ({
        id: String(c.workspaceId),
        title: String(c.title || c.workspaceId),
        ...(typeof c.cwd === 'string' ? { path: c.cwd } : {})
      }))
    };
  }
  return null;
}

const NL_QUESTION_RE = /https?:\/\/|[?？]|什么|哪些|进展|进度|风险|阻塞|卡住|延期|超期|改期|怎么|为什么|帮我|查看|汇总|总结|概览|总览|待办|我的|变化|动态|重置|全图|检查|分析|排查|代码|单测|接入|连接|扫描|探测|模板|新增|添加|调整|平台|配置|\b(what|how|why|which|risk|blocked|overdue|delay|status|summary|progress|overview|my|mine|todo|standalone|recent|change|reset|check|test|fix|connect|scan|setup|template|gitlab|jenkins|confluence|mattermost)\b/i;

function looksLikeQuestion(text: string, entries: readonly OmniEntry[]): boolean {
  if (!text) return false;
  if (entries.length === 0) return true;
  const exactIdHit = entries.some(e =>
    (e.entryKind === 'place' && e.place.id.toLowerCase() === text.toLowerCase()) ||
    (e.entryKind === 'standalone' && e.task.id.toLowerCase() === text.toLowerCase())
  );
  if (exactIdHit) return false;
  return NL_QUESTION_RE.test(text);
}

function buildOfflineDegradationReply(prompt: string, v: View, language: string): AskMapReply {
  const active = v.rows.filter(r => r.r.lifecycle !== 'completed');
  const blocked = v.filtered('blocked');
  const late = v.filtered('late');
  const standaloneCount = v.snapshot.standaloneTasks?.length ?? 0;
  const isEn = language === 'en';
  return {
    question: prompt,
    answer: isEn
      ? `Currently tracking ${active.length} active requirement(s) and ${standaloneCount} standalone task(s) (${late.length} overdue, ${blocked.length} blocked).`
      : `当前共跟踪 ${active.length} 项进行中需求、${standaloneCount} 项独立待办，其中 ${late.length} 项超期、${blocked.length} 项存在受阻任务。`,
    highlights: active.slice(0, 4).map(r => ({
      kind: 'requirement',
      id: r.r.id,
      requirementId: r.r.id,
      title: r.r.title,
      badge: r.r.currentPlan
    })),
    mapAction: { kind: 'none' },
    suggestedWorkspace: null,
    dataQualityNote: msg('离线摘要（网络暂不可用，仅汇总当前本机视图）')
  };
}

function buildSessionCarryOver(
  reply: AskMapReply | null,
  rawQuestion: string,
  focusedReq: string | undefined,
  v: View,
  language: string
): {
  promptText: string;
  primaryTarget?: SessionBindTarget;
  carryOver: SessionCarryOverMeta;
} {
  if (!reply) {
    const fallbackTarget: SessionBindTarget | undefined = focusedReq && v.req.has(focusedReq)
      ? { kind: 'requirement', id: focusedReq, requirementId: focusedReq }
      : undefined;
    return {
      promptText: rawQuestion,
      primaryTarget: fallbackTarget,
      carryOver: {
        scope: fallbackTarget ? 'target' : 'portfolio',
        question: rawQuestion
      }
    };
  }

  const isExplicitSingleFocus = reply.mapAction.kind === 'focus-target';
  const isPortfolioScope = !isExplicitSingleFocus && reply.highlights.length > 1;

  let primaryTarget: SessionBindTarget | undefined;
  if (reply.mapAction.kind === 'focus-target') {
    const t = reply.mapAction.target;
    if (t.kind === 'requirement') {
      primaryTarget = { kind: 'requirement', id: t.id, requirementId: t.id };
    } else if (t.kind === 'task' || t.kind === 'phase') {
      primaryTarget = { kind: t.kind, id: t.id, requirementId: t.req };
    } else if (t.req) {
      primaryTarget = { kind: 'requirement', id: t.req, requirementId: t.req };
    }
  } else if (!isPortfolioScope && reply.highlights.length === 1) {
    const only = reply.highlights[0];
    if (only.kind === 'requirement') {
      primaryTarget = { kind: 'requirement', id: only.id, requirementId: only.id };
    } else if (only.kind === 'task') {
      primaryTarget = { kind: 'task', id: only.id, requirementId: only.requirementId };
    } else if (only.kind === 'standalone-task') {
      primaryTarget = { kind: 'task', id: only.id, requirementId: undefined };
    } else if (only.requirementId) {
      primaryTarget = { kind: 'requirement', id: only.requirementId, requirementId: only.requirementId };
    }
  } else if (!isPortfolioScope && reply.highlights.length === 0 && focusedReq && v.req.has(focusedReq)) {
    primaryTarget = { kind: 'requirement', id: focusedReq, requirementId: focusedReq };
  }

  const isEn = language === 'en';
  const promptLines: string[] = [reply.question];
  if (reply.answer) {
    promptLines.push('');
    promptLines.push((isEn ? '[Map Brief] ' : '【业务地图摘要】') + reply.answer);
  }
  if (reply.dataQualityNote) {
    promptLines.push((isEn ? '[Data Quality] ' : '【数据质量提示】') + reply.dataQualityNote);
  }
  if (reply.highlights.length > 0) {
    const scopeHeader = isPortfolioScope
      ? (isEn ? '[Portfolio Scope · Highlighted Targets] ' : '【组合范围 · 涉及目标】')
      : (isEn ? '[Highlighted Target] ' : '【关联目标】');
    const summaryItems = reply.highlights
      .map(h => `${h.id} (${h.title}${h.badge ? ' · ' + h.badge : ''})`)
      .join('；');
    promptLines.push(scopeHeader + summaryItems);
  }

  const carryOver: SessionCarryOverMeta = {
    scope: isPortfolioScope ? 'portfolio' : (primaryTarget ? 'target' : 'portfolio'),
    question: reply.question,
    ...(reply.answer ? { briefSummary: reply.answer } : {}),
    ...(reply.dataQualityNote ? { dataQualityNote: reply.dataQualityNote } : {}),
    ...(reply.highlights.length > 0 ? {
      highlightedTargets: reply.highlights.map(h => ({
        kind: h.kind,
        id: h.id,
        ...(h.requirementId ? { requirementId: h.requirementId } : {}),
        title: h.title
      }))
    } : {})
  };

  return {
    promptText: promptLines.join('\n'),
    primaryTarget,
    carryOver
  };
}

export function createOmniBar(React: WorkbenchReact) {
  const h = React.createElement;
  const SetupTargetCard = createSetupTargetCard(React);

  const upArrowIcon = () => h('svg', {
    width: 13, height: 13, viewBox: '0 0 24 24', fill: 'none',
    stroke: 'currentColor', strokeWidth: 2.3, strokeLinecap: 'round', strokeLinejoin: 'round',
    'aria-hidden': true
  },
    h('line', { x1: 12, y1: 19, x2: 12, y2: 5 }),
    h('polyline', { points: '6 11 12 5 18 11' }));

  return function useOmniBar({
    v,
    search,
    focusedReq,
    language,
    native,
    searchMenuOpen,
    popoverOpen = false,
    rightLaneBlocked = false,
    hidden = false,
    coldStart = false,
    focusSignal,
    externalPromptSignal,
    onVisit,
    onOpenStandalone,
    onMapAction,
    onSetupApplied,
    onOpenWorkshop,
    onEscalateWorkshop
  }: OmniBarProps): OmniBarParts {
    const inputRef = React.useRef<HTMLInputElement | null>(null);
    const capsuleRef = React.useRef<HTMLDivElement | null>(null);
    const overlayRef = React.useRef<HTMLDivElement | null>(null);
    const askAbortRef = React.useRef<AbortController | null>(null);
    const lastExternalSignalRef = React.useRef(0);
    const [query, setQuery] = React.useState('');
    const [open, setOpen] = React.useState(false);
    const [cursor, setCursor] = React.useState(0);
    const [userNavigated, setUserNavigated] = React.useState(false);
    const [asking, setAsking] = React.useState(false);
    const [pendingQuestion, setPendingQuestion] = React.useState<string | null>(null);
    const [reply, setReply] = React.useState<AskMapReply | null>(null);
    const [wsMenuOpen, setWsMenuOpen] = React.useState(false);
    const [overrideWsId, setOverrideWsId] = React.useState<string | null>(null);
    const [launching, setLaunching] = React.useState(false);
    const [statusNote, setStatusNote] = React.useState<string | null>(null);
    const [snoozeVersion, setSnoozeVersion] = React.useState(0);
    const statusTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    void snoozeVersion;

    // External Ctrl+K / topbar trigger focuses the topbar Ask/Locate capsule.
    React.useEffect(() => {
      if (focusSignal <= 0 || hidden) return;
      setOpen(true);
      setWsMenuOpen(false);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }, [focusSignal, hidden]);

    // External in-place prompt trigger (e.g. ConnectionPopover `新增或调整平台`) focuses or runs in place.
    React.useEffect(() => {
      if (!externalPromptSignal || externalPromptSignal.id <= 0 || hidden) return;
      if (lastExternalSignalRef.current === externalPromptSignal.id) return;
      lastExternalSignalRef.current = externalPromptSignal.id;
      setWsMenuOpen(false);
      const nextPrompt = externalPromptSignal.prompt?.trim() ?? '';
      if (nextPrompt && externalPromptSignal.autoRun) {
        setQuery(nextPrompt);
        void askMap(nextPrompt);
        requestAnimationFrame(() => inputRef.current?.focus());
        return;
      }
      if (typeof externalPromptSignal.prompt === 'string') {
        setQuery(externalPromptSignal.prompt);
        setCursor(0);
        setUserNavigated(false);
      }
      setOpen(true);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        if (!externalPromptSignal.prompt) inputRef.current?.select();
      });
    }, [externalPromptSignal, hidden]);

    // Right-lane mutual exclusion: auto-dismiss brief reply card when AdapterPopover or Inspector opens.
    React.useEffect(() => {
      if (!rightLaneBlocked) return;
      askAbortRef.current?.abort();
      setAsking(false);
      setPendingQuestion(null);
      setReply(null);
      setWsMenuOpen(false);
      setOpen(false);
    }, [rightLaneBlocked]);

    // Cleanup in-flight ask request on unmount.
    React.useEffect(() => () => {
      askAbortRef.current?.abort();
      if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    }, []);

    // Dismiss transient locate dropdown / workspace picker when clicking outside.
    React.useEffect(() => {
      if (!open && !wsMenuOpen) return;
      const onPointerDown = (e: PointerEvent) => {
        if (!(e.target instanceof Node)) return;
        if (capsuleRef.current?.contains(e.target)) return;
        if (overlayRef.current?.contains(e.target)) return;
        setOpen(false);
        setWsMenuOpen(false);
      };
      document.addEventListener('pointerdown', onPointerDown, true);
      return () => document.removeEventListener('pointerdown', onPointerDown, true);
    }, [open, wsMenuOpen]);

    const trimmed = query.trim();
    const standaloneTasks = v.snapshot.standaloneTasks ?? [];
    const entries: OmniEntry[] = (() => {
      const out: OmniEntry[] = [];
      const terms = trimmed.toLowerCase().split(/\s+/).filter(Boolean);
      const isInFocusedReq = (item: Place) => !!focusedReq && (
        item.req === focusedReq || item.id === focusedReq
        || (item.kind === 'document' && !!v.documentRequirements.get(item.id)?.includes(focusedReq))
      );

      const rawPlaces = search(query);
      const inScope: Place[] = [];
      const others: Place[] = [];
      for (const item of rawPlaces) {
        (isInFocusedReq(item) ? inScope : others).push(item);
      }
      if (!trimmed) {
        const order = (k: Target['kind']) => k === 'document' ? 0 : k === 'change' ? 1 : k === 'task' ? 2 : k === 'phase' ? 3 : 4;
        inScope.sort((a, b) => order(a.kind) - order(b.kind));
      } else {
        inScope.sort((a, b) => Number(!!b.snippet) - Number(!!a.snippet));
      }
      const orderedPlaces = focusedReq ? [...inScope, ...others] : rawPlaces;

      const matchedStandalone = standaloneTasks.filter(t => {
        if (!terms.length) return true;
        const hay = [
          t.id,
          t.title,
          t.taskType ?? '',
          t.state,
          term(taskState[t.state] ?? t.state),
          t.sourceInstanceId ?? '',
          t.groupKey ?? '',
          t.reference?.source ?? '',
          t.reference?.number ?? '',
          ...t.ownerIds.map(v.name),
          '独立待办',
          'standalone'
        ].join(' ').toLowerCase();
        return terms.every(tok => hay.includes(tok));
      });

      for (const t of matchedStandalone) {
        if (terms.length > 0 && terms.includes(t.id.toLowerCase())) {
          out.push({ entryKind: 'standalone', key: 'standalone/' + t.id, task: t });
        }
      }
      for (const p of orderedPlaces.slice(0, 18)) {
        out.push({ entryKind: 'place', key: keyOf(p), place: p, localHit: isInFocusedReq(p) });
      }
      for (const t of matchedStandalone) {
        if (!(terms.length > 0 && terms.includes(t.id.toLowerCase()))) {
          out.push({ entryKind: 'standalone', key: 'standalone/' + t.id, task: t });
        }
      }
      return out.slice(0, 22);
    })();

    const safeCursor = entries.length > 0 ? Math.min(cursor, entries.length - 1) : -1;
    const selectedEntry = safeCursor >= 0 ? entries[safeCursor] : undefined;

    function activateEntry(entry: OmniEntry) {
      setOpen(false);
      setWsMenuOpen(false);
      setReply(null);
      setPendingQuestion(null);
      if (entry.entryKind === 'standalone') {
        onOpenStandalone(entry.task.id);
      } else {
        onVisit(entry.place);
      }
    }

    function activateHighlight(item: OmniHighlight) {
      if (item.kind === 'standalone-task') {
        onOpenStandalone(item.id);
        return;
      }
      onVisit({
        kind: item.kind,
        id: item.id,
        ...(item.requirementId ? { req: item.requirementId } : {})
      });
    }

    async function askMap(promptText: string) {
      const q = promptText.trim();
      if (!q) return;
      askAbortRef.current?.abort();
      const ac = new AbortController();
      askAbortRef.current = ac;
      setOpen(false);
      setWsMenuOpen(false);
      setStatusNote(null);
      setOverrideWsId(null);
      setAsking(true);
      setPendingQuestion(q);

      try {
        const res = await fetch('/__worknerve_next/ask-map', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Control': '1' },
          cache: 'no-store',
          signal: ac.signal,
          body: JSON.stringify({
            prompt: q,
            ...(focusedReq ? { focusedReqId: focusedReq } : {}),
            locale: language === 'en' ? 'en' : 'zh',
            ...(native?.listWorkspaces ? { workspaces: native.listWorkspaces() } : {})
          })
        });
        if (ac.signal.aborted) return;
        if (!res.ok) {
          setStatusNote(msg('暂未收到回复，请重试。'));
          return;
        }
        const body = await res.json().catch(() => null);
        if (ac.signal.aborted) return;
        const rawSetupCard = body && body.setupCard && typeof body.setupCard === 'object' && typeof body.setupCard.kind === 'string'
          ? (body.setupCard as AskMapSetupCard)
          : undefined;
        if (body && (typeof body.answer === 'string' || rawSetupCard)) {
          const mapAction: OmniMapAction = body.mapAction && typeof body.mapAction.kind === 'string'
            ? body.mapAction
            : { kind: 'none' };
          const rawQualityNote = typeof body.dataQualityNote === 'string' && body.dataQualityNote.trim()
            ? body.dataQualityNote.trim()
            : undefined;
          let cleanAnswer = typeof body.answer === 'string' ? body.answer.trim() : '';
          if (rawQualityNote && cleanAnswer) {
            const deduped = cleanAnswer
              .split('\n')
              .filter((line: string) => line.trim() !== rawQualityNote)
              .join('\n')
              .trim();
            if (deduped) cleanAnswer = deduped;
          }
          const mode: 'setup' | 'map' | undefined = body.mode === 'setup' || body.mode === 'map'
            ? body.mode
            : undefined;
          const parsedReply: AskMapReply = {
            question: q,
            ...(mode ? { mode } : {}),
            answer: cleanAnswer,
            ...(rawSetupCard ? { setupCard: rawSetupCard } : {}),
            highlights: Array.isArray(body.highlights) ? body.highlights : [],
            mapAction,
            suggestedWorkspace: normalizeRoutingResponse(body.suggestedWorkspace),
            ...(rawQualityNote ? { dataQualityNote: rawQualityNote } : {})
          };
          setReply(parsedReply);
          onMapAction?.(mapAction);
          setQuery('');
        } else {
          setStatusNote(msg('暂未收到回复，请重试。'));
        }
      } catch {
        if (ac.signal.aborted) return;
        const offline = buildOfflineDegradationReply(q, v, language);
        setReply(offline);
        setQuery('');
      } finally {
        if (!ac.signal.aborted) {
          setAsking(false);
          setPendingQuestion(null);
        }
      }
    }

    // Build combined workspace list for the quiet footer escalation switcher.
    const routing = reply?.suggestedWorkspace ?? null;
    const localWs = native?.listWorkspaces?.() ?? [];
    const allWorkspaces: WorkspaceAlternative[] = (() => {
      const byId = new Map<string, WorkspaceAlternative>();
      if (routing?.observationWorkspaceId) {
        byId.set(routing.observationWorkspaceId, {
          id: routing.observationWorkspaceId,
          title: 'WorkNerve 业务观察'
        });
      }
      if (routing?.workspaceId) {
        byId.set(routing.workspaceId, {
          id: routing.workspaceId,
          title: routing.workspaceTitle,
          ...(routing.workspacePath ? { path: routing.workspacePath } : {})
        });
      }
      for (const alt of routing?.alternatives ?? []) {
        if (!byId.has(alt.id)) byId.set(alt.id, alt);
      }
      for (const ws of localWs) {
        if (!byId.has(ws.workspaceId)) {
          byId.set(ws.workspaceId, {
            id: ws.workspaceId,
            title: ws.title,
            ...(ws.cwd ? { path: ws.cwd } : {})
          });
        }
      }
      return [...byId.values()];
    })();

    const activeWorkspace = overrideWsId
      ? allWorkspaces.find(w => w.id === overrideWsId) ?? allWorkspaces[0]
      : routing
        ? { id: routing.workspaceId, title: routing.workspaceTitle, path: routing.workspacePath }
        : allWorkspaces[0];

    const isObservationRoute = overrideWsId
      ? Boolean(
          (routing?.observationWorkspaceId && overrideWsId === routing.observationWorkspaceId) ||
          activeWorkspace?.title.includes('业务观察')
        )
      : (routing?.intent ?? 'observation') === 'observation';

    const routeReason = overrideWsId
      ? msg('已手动指定目标工作区')
      : routing?.reason ?? msg('查询与总结默认路由至 WorkNerve 业务观察空间，避免污染代码仓库');

    const currentRevisionKey = `r${v.snapshot.sourceRevision}`;
    const replyTargetIdsForSnooze = (r: AskMapReply | null): string[] => {
      if (!r) return [];
      const ids = r.highlights.map(item => item.id).filter(Boolean);
      if (ids.length > 0) return ids;
      if (r.mapAction.kind === 'focus-target') return [r.mapAction.target.id];
      if (focusedReq) return [focusedReq];
      return ['portfolio'];
    };

    function handleSnoozeReply() {
      if (!reply) return;
      const ids = replyTargetIdsForSnooze(reply);
      snoozeTargetAlert(ids, currentRevisionKey);
      setSnoozeVersion(n => n + 1);
      setReply(null);
      setWsMenuOpen(false);
      setStatusNote(msg('已暂缓 1 小时（有新版本变化时自动恢复提醒）'));
      if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
      statusTimerRef.current = setTimeout(() => {
        setStatusNote(prev => prev === msg('已暂缓 1 小时（有新版本变化时自动恢复提醒）') ? null : prev);
      }, 2800);
    }

    async function continueInFullChat() {
      if (!native?.startSession || launching) return;
      const rawQuestion = reply?.question || trimmed;
      if (!rawQuestion) return;
      setLaunching(true);
      setStatusNote(null);
      try {
        const { promptText, primaryTarget, carryOver } = buildSessionCarryOver(
          reply,
          rawQuestion,
          focusedReq,
          v,
          language
        );
        await native.startSession(activeWorkspace?.id, promptText, primaryTarget, carryOver);
        setOpen(false);
        setWsMenuOpen(false);
        setReply(null);
        setQuery('');
      } catch {
        setStatusNote(msg('发起会话失败，请确认 DSH 会话服务可用。'));
      } finally {
        setLaunching(false);
      }
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(true);
        setWsMenuOpen(false);
        inputRef.current?.select();
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (wsMenuOpen) { setWsMenuOpen(false); return; }
        if (open) { setOpen(false); return; }
        if (reply || asking) {
          askAbortRef.current?.abort();
          setAsking(false);
          setPendingQuestion(null);
          setReply(null);
          return;
        }
        inputRef.current?.blur();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setOpen(true);
        if (entries.length > 0) {
          setUserNavigated(true);
          setCursor(i => Math.min(entries.length - 1, i + 1));
        }
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setOpen(true);
        if (entries.length > 0) {
          setUserNavigated(true);
          setCursor(i => Math.max(0, i - 1));
        }
        return;
      }
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        e.stopPropagation();
        if (!trimmed) {
          if (open && selectedEntry) activateEntry(selectedEntry);
          return;
        }
        if (coldStart) {
          void askMap(trimmed);
          return;
        }
        if ((e.ctrlKey || e.metaKey) && native?.startSession) {
          void askMap(trimmed);
          return;
        }
        if (userNavigated && selectedEntry) {
          activateEntry(selectedEntry);
          return;
        }
        if (!looksLikeQuestion(trimmed, entries) && selectedEntry) {
          activateEntry(selectedEntry);
          return;
        }
        void askMap(trimmed);
      }
    };

    const showLocateDropdown = !hidden && open && !searchMenuOpen && !popoverOpen && entries.length > 0 && !asking && !(reply && !trimmed);
    const showReplyCard = !hidden && !showLocateDropdown && !searchMenuOpen && !popoverOpen && !rightLaneBlocked && (asking || Boolean(reply));
    const hasSetupOverlay = !hidden && !searchMenuOpen && !popoverOpen && !rightLaneBlocked && (asking || Boolean(reply?.setupCard) || Boolean(coldStart && reply));
    const isCenteredSetupCard = Boolean(coldStart && (asking || reply?.setupCard || reply));
    const actionLabel = reply?.mapAction && reply.mapAction.kind !== 'none' ? reply.mapAction.label : null;

    // Allow Escape anywhere on the map to dismiss transient dropdown / docked reply card cleanly.
    React.useEffect(() => {
      if (hidden || popoverOpen || rightLaneBlocked) return;
      if (!wsMenuOpen && !showLocateDropdown && !asking && !reply) return;
      const onDocKeyDown = (e: KeyboardEvent) => {
        if (e.key !== 'Escape') return;
        if (inputRef.current && e.target === inputRef.current) return;
        e.preventDefault();
        e.stopPropagation();
        if (wsMenuOpen) { setWsMenuOpen(false); return; }
        if (showLocateDropdown) { setOpen(false); return; }
        askAbortRef.current?.abort();
        setAsking(false);
        setPendingQuestion(null);
        setReply(null);
      };
      document.addEventListener('keydown', onDocKeyDown, true);
      return () => document.removeEventListener('keydown', onDocKeyDown, true);
    }, [hidden, popoverOpen, rightLaneBlocked, wsMenuOpen, showLocateDropdown, asking, reply]);

    if (hidden) return { capsule: null, overlay: null, hasSetupOverlay: false };

    const capsuleClass = (searchMenuOpen ? 'wn-ask-capsule' : 'wn-ask-capsule wn-finder')
      + (coldStart ? ' wn-ask-capsule--cold' : '')
      + (open ? ' is-open' : '')
      + (trimmed ? ' has-query' : '');

    const capsule = h('div', {
      ref: capsuleRef,
      className: capsuleClass,
      'data-omni-bar': '',
      'data-ask-capsule': '',
      'data-native': '',
      onClick: (e: MouseEvent) => {
        if (e.target === e.currentTarget || (e.target instanceof Element && e.target.closest('.wn-ask-icon'))) {
          setOpen(true);
          setWsMenuOpen(false);
          requestAnimationFrame(() => inputRef.current?.focus());
        }
      }
    },
      h('span', { className: 'wn-ask-icon', 'aria-hidden': true }, icon(h, trimmed || coldStart ? 'agent' : 'search', 14)),
      h('input', {
        ref: inputRef,
        type: 'text',
        role: 'combobox',
        className: 'wn-ask-input',
        'data-omni-input': '',
        'data-ask-input': '',
        value: query,
        placeholder: coldStart
          ? msg('粘贴公司平台地址（GitLab / Jenkins / 需求门户），回车立即开始…')
          : msg('问需求进展、查风险，或输入平台地址接入新系统…'),
        'aria-label': coldStart ? msg('接入你的企业研发空间') : msg('搜索业务对象'),
        'aria-expanded': showLocateDropdown,
        'aria-controls': !searchMenuOpen ? 'wn-results' : undefined,
        'aria-activedescendant': showLocateDropdown && safeCursor >= 0 ? 'wn-omni-' + safeCursor : undefined,
        onFocus: () => { setOpen(true); setWsMenuOpen(false); },
        onChange: (e: { target: HTMLInputElement }) => {
          setQuery(e.target.value);
          setCursor(0);
          setUserNavigated(false);
          setOpen(true);
          setStatusNote(null);
        },
        onKeyDown
      }),
      !trimmed
        ? h('kbd', { className: 'wn-ask-kbd', 'aria-hidden': true }, 'Ctrl K')
        : [
            query && h('button', {
              key: 'clear',
              type: 'button',
              className: 'wn-ask-clear',
              'aria-label': msg('清空'),
              onClick: () => { setQuery(''); setCursor(0); setUserNavigated(false); inputRef.current?.focus(); }
            }, icon(h, 'close', 12)),
            h('button', {
              key: 'send',
              type: 'button',
              className: 'wn-ask-send active',
              disabled: asking,
              'aria-label': msg('发送提问'),
              'data-omni-send': '',
              onClick: () => void askMap(trimmed)
            }, upArrowIcon())
          ]);

    const hasOverlay = showLocateDropdown || showReplyCard || Boolean(statusNote);
    const overlay = hasOverlay && h('div', {
      ref: overlayRef,
      className: 'wn-omni-layer',
      'data-native': ''
    },
      // Quiet Instant Locate Dropdown anchored cleanly below the topbar capsule
      showLocateDropdown && h('div', { className: 'wn-omni-drop', 'data-omni-dropdown': '' },
        h('div', {
          role: 'listbox',
          id: 'wn-results',
          className: 'wn-omni-results',
          'aria-label': msg('搜索业务对象')
        },
          entries.map((entry, idx) => {
            const active = safeCursor === idx;
            if (entry.entryKind === 'standalone') {
              const t = entry.task;
              const owners = t.ownerIds.map(v.name).join('、');
              const sub = [
                msg('独立待办'),
                t.taskType,
                term(taskState[t.state] ?? t.state),
                t.plannedDate,
                owners
              ].filter(Boolean).join(' · ');
              return h('button', {
                key: entry.key,
                type: 'button',
                role: 'option',
                id: 'wn-omni-' + idx,
                'aria-selected': active,
                'data-omni-item': t.id,
                'data-omni-standalone': '',
                onMouseEnter: () => { setCursor(idx); setUserNavigated(true); },
                onClick: () => activateEntry(entry)
              },
                icon(h, 'task', 15),
                h('span', { className: 'wn-omni-item-body' },
                  h('strong', null, `${t.id} · ${t.title}`),
                  h('small', null, sub)),
                h('em', { className: 'wn-omni-kind standalone' }, msg('独立待办')));
            }
            const item = entry.place;
            return h('button', {
              key: entry.key,
              type: 'button',
              role: 'option',
              id: 'wn-omni-' + idx,
              'aria-selected': active,
              'data-omni-item': item.id,
              'data-local-context': entry.localHit ? 'true' : undefined,
              onMouseEnter: () => { setCursor(idx); setUserNavigated(true); },
              onClick: () => activateEntry(entry)
            },
              icon(h, item.kind, 15),
              h('span', { className: 'wn-omni-item-body' },
                h('strong', null,
                  item.title,
                  entry.localHit && h('em', { className: 'wn-result-local' }, language === 'en' ? 'At hand' : '当前')),
                h('small', null, item.subtitle),
                item.snippet && h('small', { className: 'wn-result-snippet' }, item.snippet)),
              h('em', { className: 'wn-omni-kind' }, term(kinds[item.kind])));
          }))),

      // In-Place Map Brief Reply Card: centered below topbar on Cold-Start, docked in Right Reading Lane in Running Mode
      showReplyCard && h('section', {
        className: 'wn-omni-reply' + (isCenteredSetupCard ? ' wn-brief-card--setup-center' : ''),
        role: 'region',
        'data-omni-reply': '',
        'aria-label': pendingQuestion || reply?.question || msg('业务地图')
      },
        h('header', { className: 'wn-omni-reply-head' },
          h('span', { className: 'wn-omni-reply-q' }, pendingQuestion || reply?.question),
          actionLabel && h('span', {
            className: 'wn-omni-reply-action',
            'data-omni-map-action': reply?.mapAction.kind
          }, actionLabel),
          !asking && reply && !reply.setupCard && h('button', {
            type: 'button',
            className: 'wn-omni-snooze',
            'data-omni-snooze': '',
            'data-tip': msg('已暂缓 1 小时（有新版本变化时自动恢复提醒）'),
            onClick: handleSnoozeReply
          }, icon(h, 'clock', 12), h('span', null, msg('暂缓 1 小时'))),
          h('button', {
            type: 'button',
            className: 'wn-omni-reply-close',
            'aria-label': msg('关闭'),
            'data-omni-reply-close': '',
            onClick: () => {
              askAbortRef.current?.abort();
              setAsking(false);
              setPendingQuestion(null);
              setReply(null);
              setWsMenuOpen(false);
            }
          }, icon(h, 'close', 14))),

        h('div', { className: 'wn-omni-reply-body' },
          asking
            ? h('div', { className: 'wn-omni-reply-loading' },
                coldStart ? msg('正在探测与准备连接方案…') : msg('正在结合业务地图分析…'))
            : reply && (() => {
                const snoozedHighlights = reply.highlights.filter(item =>
                  isTargetAlertSnoozed(item.id, currentRevisionKey)
                );
                const visibleHighlights = reply.highlights.filter(item =>
                  !isTargetAlertSnoozed(item.id, currentRevisionKey)
                );
                const showAnswerLine = Boolean(
                  reply.answer && (!reply.setupCard || reply.answer !== reply.setupCard.headline)
                );
                return [
                  showAnswerLine && h('p', { key: 'ans', className: 'wn-omni-reply-text', 'data-omni-answer': '' }, reply.answer),
                  reply.setupCard && h(SetupTargetCard, {
                    key: 'setup-card',
                    setupCard: reply.setupCard,
                    compact: !isCenteredSetupCard,
                    onApplied: (result: ApplyCandidateResult) => {
                      setReply(null);
                      setWsMenuOpen(false);
                      onSetupApplied?.(result);
                    },
                    onOpenConnections: onOpenWorkshop,
                    onEscalate: onEscalateWorkshop ?? (native?.startSession ? () => void continueInFullChat() : undefined)
                  }),
                  reply.dataQualityNote && h('small', { key: 'dq', className: 'wn-omni-reply-quality' }, reply.dataQualityNote),
                  visibleHighlights.length > 0 && h('div', { key: 'hl', className: 'wn-omni-chips' },
                    visibleHighlights.map(item =>
                      h('button', {
                        key: `${item.kind}:${item.id}`,
                        type: 'button',
                        className: 'wn-omni-chip',
                        'data-omni-highlight': item.id,
                        onClick: () => activateHighlight(item)
                      },
                        h('span', null, item.title),
                        item.badge && h('small', null, item.badge)))),
                  snoozedHighlights.length > 0 && h('div', {
                    key: 'snoozed',
                    className: 'wn-omni-snoozed-note',
                    'data-omni-snoozed-summary': ''
                  },
                    h('span', null, `${msg('已暂缓提醒')} (${snoozedHighlights.length})`),
                    h('button', {
                      type: 'button',
                      'data-omni-unsnooze': '',
                      onClick: () => {
                        unsnoozeTargetAlert(snoozedHighlights.map(s => s.id), currentRevisionKey);
                        setSnoozeVersion(n => n + 1);
                      }
                    }, msg('恢复提醒')))
                ];
              })()),

        !asking && reply && !reply.setupCard && native?.startSession && h('footer', { className: 'wn-omni-reply-foot' },
          wsMenuOpen && allWorkspaces.length > 0 && h('div', {
            className: 'wn-omni-ws-menu',
            role: 'menu',
            'data-omni-workspace-menu': ''
          },
            h('div', { className: 'wn-omni-ws-head' },
              h('strong', null, msg('选择会话路由工作区')),
              overrideWsId && h('button', {
                type: 'button',
                className: 'wn-omni-ws-reset',
                onClick: () => { setOverrideWsId(null); setWsMenuOpen(false); }
              }, msg('恢复自动路由'))),
            h('small', { className: 'wn-omni-ws-reason' }, routeReason),
            allWorkspaces.map(ws => {
              const selected = activeWorkspace?.id === ws.id;
              return h('button', {
                key: ws.id,
                type: 'button',
                role: 'menuitemradio',
                'aria-checked': selected,
                'data-omni-ws-option': ws.id,
                className: 'wn-omni-ws-opt' + (selected ? ' active' : ''),
                onClick: () => { setOverrideWsId(ws.id); setWsMenuOpen(false); }
              },
                h('span', { className: 'wn-omni-ws-meta' },
                  h('strong', null, ws.title),
                  ws.path && h('small', null, ws.path)),
                selected && icon(h, 'check', 14));
            })),
          h('button', {
            type: 'button',
            className: 'wn-omni-route-inline',
            'data-omni-route-pill': '',
            'data-route-intent': isObservationRoute ? 'observation' : 'code-execution',
            'aria-expanded': wsMenuOpen,
            'data-tip': routeReason,
            onClick: () => setWsMenuOpen(prev => !prev)
          },
            h('span', { className: 'wn-omni-route-label' }, activeWorkspace?.title || 'WorkNerve 业务观察'),
            allWorkspaces.length > 1 && icon(h, 'chevron-down', 12)),
          h('button', {
            type: 'button',
            className: 'wn-omni-continue',
            disabled: launching,
            'data-omni-launch': '',
            onClick: () => void continueInFullChat()
          },
            launching ? msg('发起中…') : msg('在完整会话中继续'),
            !launching && icon(h, 'external', 12)))),

      statusNote && h('div', { className: 'wn-omni-note', role: 'status' }, statusNote));

    return { capsule, overlay, hasSetupOverlay };
  };
}
