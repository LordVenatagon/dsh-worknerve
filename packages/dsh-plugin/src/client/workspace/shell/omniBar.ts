// Persistent Bottom Unified Omni-Bar for WorkNerve Workbench.
// Dual-mode floating command surface anchored at the bottom of the map:
//   1. Instant local search & locate across requirements, first-class standaloneTasks,
//      phases, tasks, documents, people, systems, events, and evidence (Ctrl+K).
//   2. Seamless native DSH session launch with Two-Tier Workspace Routing
//      (`observation` -> dedicated `WorkNerve 业务观察` workspace vs
//       `code-execution` -> matched real local project folder) + auto-bind.

import type { BusinessTarget, NextGenStandaloneTask } from '@worknerve/contracts/nextgen';
import type { WorkbenchReact } from '../../atlas/WorkbenchApp.ts';
import { msg, term } from '../i18n/locale.ts';
import { kinds, keyOf, taskState, type Place, type Target, type View } from '../domain/data.ts';
import { icon } from './ui.ts';
import type { NativeUI } from '../session/native.ts';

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
  focusSignal: number;
  onVisit: (target: Target & { snippet?: string }) => void;
  onOpenStandalone: (taskId?: string) => void;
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
      reason: String(raw.reason || (intent === 'observation' ? '业务查询与总结默认进入独立观察空间，不污染代码仓库' : '匹配本地代码工作区')),
      ...(typeof raw.observationWorkspaceId === 'string' ? { observationWorkspaceId: raw.observationWorkspaceId } : {}),
      alternatives
    };
  }
  // Legacy fallback shape: { matchedWorkspaceId, candidates: [{ workspaceId, title, cwd, reasons }] }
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

function buildContextTarget(entry: OmniEntry | undefined, focusedReq: string | undefined, v: View): {
  target?: BusinessTarget;
  targetId?: string;
  targetTitle?: string;
  targetKind?: string;
} {
  if (entry?.entryKind === 'place') {
    const p = entry.place;
    if (p.kind === 'requirement') {
      return {
        target: { kind: 'requirement', id: p.id, requirementId: p.id },
        targetId: p.id,
        targetTitle: p.title,
        targetKind: 'requirement'
      };
    }
    if ((p.kind === 'phase' || p.kind === 'task') && p.req) {
      return {
        target: { kind: p.kind, id: p.id, requirementId: p.req },
        targetId: p.id,
        targetTitle: p.title,
        targetKind: p.kind
      };
    }
    if (p.req) {
      const req = v.req.get(p.req);
      return {
        target: { kind: 'requirement', id: p.req, requirementId: p.req },
        targetId: p.req,
        targetTitle: req?.title ?? p.title,
        targetKind: 'requirement'
      };
    }
  }
  if (entry?.entryKind === 'standalone') {
    return {
      targetId: entry.task.id,
      targetTitle: entry.task.title,
      targetKind: 'standalone-task'
    };
  }
  if (focusedReq) {
    const req = v.req.get(focusedReq);
    return {
      target: { kind: 'requirement', id: focusedReq, requirementId: focusedReq },
      targetId: focusedReq,
      targetTitle: req?.title ?? focusedReq,
      targetKind: 'requirement'
    };
  }
  return {};
}

export function createOmniBar(React: WorkbenchReact) {
  const h = React.createElement;

  return function OmniBar({
    v,
    search,
    focusedReq,
    language,
    native,
    searchMenuOpen,
    focusSignal,
    onVisit,
    onOpenStandalone
  }: OmniBarProps) {
    const inputRef = React.useRef<HTMLInputElement | null>(null);
    const rootRef = React.useRef<HTMLDivElement | null>(null);
    const [query, setQuery] = React.useState('');
    const [open, setOpen] = React.useState(false);
    const [cursor, setCursor] = React.useState(0);
    const [wsMenuOpen, setWsMenuOpen] = React.useState(false);
    const [routing, setRouting] = React.useState<RoutingSuggestion | null>(null);
    const [overrideWsId, setOverrideWsId] = React.useState<string | null>(null);
    const [launching, setLaunching] = React.useState(false);
    const [statusNote, setStatusNote] = React.useState<string | null>(null);

    // External Ctrl+K / topbar trigger focuses the Omni-Bar and opens results.
    React.useEffect(() => {
      if (focusSignal <= 0) return;
      setOpen(true);
      setWsMenuOpen(false);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }, [focusSignal]);

    // Close dropdown when clicking outside the Omni-Bar.
    React.useEffect(() => {
      if (!open && !wsMenuOpen) return;
      const onPointerDown = (e: PointerEvent) => {
        if (rootRef.current && e.target instanceof Node && !rootRef.current.contains(e.target)) {
          setOpen(false);
          setWsMenuOpen(false);
        }
      };
      document.addEventListener('pointerdown', onPointerDown, true);
      return () => document.removeEventListener('pointerdown', onPointerDown, true);
    }, [open, wsMenuOpen]);

    // Compute unified matches: local map objects + first-class standaloneTasks.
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

      // Match first-class standaloneTasks cleanly alongside requirements/tasks.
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

      // Exact ID matches for standalone tasks bubble to top.
      for (const t of matchedStandalone) {
        if (terms.length > 0 && terms.includes(t.id.toLowerCase())) {
          out.push({ entryKind: 'standalone', key: 'standalone/' + t.id, task: t });
        }
      }
      for (const p of orderedPlaces.slice(0, 24)) {
        out.push({ entryKind: 'place', key: keyOf(p), place: p, localHit: isInFocusedReq(p) });
      }
      for (const t of matchedStandalone) {
        if (!(terms.length > 0 && terms.includes(t.id.toLowerCase()))) {
          out.push({ entryKind: 'standalone', key: 'standalone/' + t.id, task: t });
        }
      }
      return out.slice(0, 28);
    })();

    const safeCursor = entries.length > 0 ? Math.min(cursor, entries.length - 1) : -1;
    const selectedEntry = safeCursor >= 0 ? entries[safeCursor] : undefined;
    const contextInfo = buildContextTarget(selectedEntry, focusedReq, v);

    // Debounced Two-Tier Workspace Routing suggestion.
    React.useEffect(() => {
      if (!native) return;
      const ac = new AbortController();
      const timer = window.setTimeout(() => {
        const wsList = native.listWorkspaces?.() ?? [];
        void fetch('/__worknerve_next/suggest-workspace', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Control': '1' },
          cache: 'no-store',
          signal: ac.signal,
          body: JSON.stringify({
            prompt: trimmed,
            ...(contextInfo.targetId ? { targetId: contextInfo.targetId } : {}),
            ...(contextInfo.targetTitle ? { targetTitle: contextInfo.targetTitle } : {}),
            ...(contextInfo.targetKind ? { targetKind: contextInfo.targetKind } : {}),
            ...(contextInfo.target?.requirementId ? { requirementId: contextInfo.target.requirementId } : {}),
            ...(contextInfo.target?.kind === 'task' ? { taskId: contextInfo.target.id } : {}),
            text: trimmed,
            workspaces: wsList
          })
        })
          .then(res => (res.ok ? res.json() : null))
          .then(body => {
            if (ac.signal.aborted) return;
            const parsed = normalizeRoutingResponse(body);
            if (parsed) setRouting(parsed);
          })
          .catch(() => { /* fallback gracefully to local workspaces */ });
      }, trimmed ? 200 : 60);
      return () => {
        clearTimeout(timer);
        ac.abort();
      };
    }, [native, trimmed, contextInfo.targetId, contextInfo.targetKind]);

    // Build combined workspace list for dropdown override.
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

    const routePillText = isObservationRoute
      ? `👁 ${activeWorkspace?.title || 'WorkNerve 业务观察'}`
      : `📁 ${activeWorkspace?.title || msg('项目工作区')}`;

    function activateEntry(entry: OmniEntry) {
      setOpen(false);
      setWsMenuOpen(false);
      if (entry.entryKind === 'standalone') {
        onOpenStandalone(entry.task.id);
      } else {
        onVisit(entry.place);
      }
    }

    async function launchSession() {
      if (!native?.startSession || launching) return;
      const promptText = trimmed || (contextInfo.targetTitle ? `请帮我查看 ${contextInfo.targetId ?? ''} ${contextInfo.targetTitle} 的当前进展与风险` : '');
      if (!promptText) {
        setStatusNote(msg('请先输入问题或选择一个业务对象'));
        inputRef.current?.focus();
        return;
      }
      setLaunching(true);
      setStatusNote(null);
      try {
        await native.startSession(activeWorkspace?.id, promptText, contextInfo.target);
        setOpen(false);
        setWsMenuOpen(false);
        setQuery('');
      } catch {
        setStatusNote(msg('发起会话失败，请确认 DSH 会话服务可用。'));
      } finally {
        setLaunching(false);
      }
    }

    const canLaunch = Boolean(native?.startSession) && (trimmed.length > 0 || Boolean(contextInfo.targetId));

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(true);
        inputRef.current?.select();
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        setWsMenuOpen(false);
        inputRef.current?.blur();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setOpen(true);
        if (entries.length > 0) setCursor(i => Math.min(entries.length - 1, i + 1));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setOpen(true);
        if (entries.length > 0) setCursor(i => Math.max(0, i - 1));
        return;
      }
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        e.stopPropagation();
        if (e.ctrlKey || e.metaKey) {
          void launchSession();
          return;
        }
        // Seamless dual mode: locate exact match when highlighted, otherwise start chat!
        if (selectedEntry && (entries.length > 0)) {
          activateEntry(selectedEntry);
        } else if (trimmed.length > 0 && native?.startSession) {
          void launchSession();
        }
      }
    };

    const showDropdown = open && !searchMenuOpen;

    return h('div', {
      ref: rootRef,
      className: 'wn-omni-anchor' + (open ? ' is-open' : ''),
      'data-omni-bar': '',
      'data-native': ''
    },
      // Workspace routing dropdown (inline override)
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
          const isObs = Boolean(
            (routing?.observationWorkspaceId && ws.id === routing.observationWorkspaceId) ||
            ws.title.includes('业务观察')
          );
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
            h('span', { className: 'wn-omni-ws-icon' }, isObs ? '👁' : '📁'),
            h('span', { className: 'wn-omni-ws-meta' },
              h('strong', null, ws.title),
              ws.path && h('small', null, ws.path)),
            selected && icon(h, 'check', 14));
        })),

      // Search & Locate + Direct Chat preview dropdown
      showDropdown && h('div', { className: 'wn-omni-drop', 'data-omni-dropdown': '' },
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
                onMouseEnter: () => setCursor(idx),
                onClick: () => activateEntry(entry)
              },
                icon(h, 'task', 16),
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
              onMouseEnter: () => setCursor(idx),
              onClick: () => activateEntry(entry)
            },
              icon(h, item.kind, 16),
              h('span', { className: 'wn-omni-item-body' },
                h('strong', null,
                  item.title,
                  entry.localHit && h('em', { className: 'wn-result-local' }, language === 'en' ? 'At hand' : '当前')),
                h('small', null, item.subtitle),
                item.snippet && h('small', { className: 'wn-result-snippet' }, item.snippet)),
              h('em', { className: 'wn-omni-kind' }, term(kinds[item.kind])));
          }),
          entries.length === 0 && trimmed.length > 0 && h('div', { className: 'wn-omni-empty' },
            h('span', null, msg('未命中本地对象 — 按 Enter 或点击「发起会话」直接向 Agent 提问')))),

        native && h('div', { className: 'wn-omni-drop-foot' },
          h('small', { className: 'wn-omni-route-sub', 'data-omni-route-reason': '' },
            `${routePillText} · ${routeReason}`),
          h('small', { className: 'wn-omni-hints' },
            entries.length > 0 ? msg('↵ 定位 · Ctrl+↵ 发起会话 · Esc 收起') : msg('↵ 发起会话 · Esc 收起')))),

      // Main floating Omni-Bar pill
      h('div', { className: searchMenuOpen ? 'wn-omni' : 'wn-omni wn-finder' },
        icon(h, 'search', 16),
        h('input', {
          ref: inputRef,
          type: 'text',
          role: 'combobox',
          className: 'wn-omni-input',
          'data-omni-input': '',
          value: query,
          placeholder: focusedReq
            ? (language === 'en'
                ? `Search ${focusedReq} or ask Agent anything… (Ctrl K)`
                : `搜索 ${focusedReq} / 独立待办，或直接输入问题发起会话…`)
            : msg('搜索需求、独立待办、文档，或直接输入问题发起会话…'),
          'aria-label': msg('搜索业务对象'),
          'aria-expanded': showDropdown,
          'aria-controls': !searchMenuOpen ? 'wn-results' : undefined,
          'aria-activedescendant': showDropdown && safeCursor >= 0 ? 'wn-omni-' + safeCursor : undefined,
          onFocus: () => { setOpen(true); setWsMenuOpen(false); },
          onChange: (e: { target: HTMLInputElement }) => {
            setQuery(e.target.value);
            setCursor(0);
            setOpen(true);
            setStatusNote(null);
          },
          onKeyDown
        }),
        query && h('button', {
          type: 'button',
          className: 'wn-omni-clear',
          'aria-label': msg('清空'),
          onClick: () => { setQuery(''); setCursor(0); inputRef.current?.focus(); }
        }, icon(h, 'close', 13)),

        // Two-Tier Workspace Routing Pill
        native && h('button', {
          type: 'button',
          className: 'wn-omni-route ' + (isObservationRoute ? 'obs' : 'code'),
          'data-omni-route-pill': '',
          'data-route-intent': isObservationRoute ? 'observation' : 'code-execution',
          'aria-expanded': wsMenuOpen,
          'data-tip': routeReason,
          title: routeReason,
          onClick: () => { setWsMenuOpen(prev => !prev); setOpen(false); }
        },
          h('span', { className: 'wn-omni-route-label' }, routePillText),
          icon(h, 'chevron-down', 12)),

        // Launch Native DSH Session button
        native && h('button', {
          type: 'button',
          className: 'wn-omni-send',
          disabled: launching || !canLaunch,
          'data-omni-launch': '',
          'data-tip': msg('按路由工作区发起真实 DSH 会话并自动关联上下文 (Ctrl+Enter)'),
          onClick: () => void launchSession()
        }, launching ? msg('发起中…') : msg('发起会话')),

        !open && !query && h('kbd', { className: 'wn-omni-kbd' }, 'Ctrl K')),

      statusNote && h('div', { className: 'wn-omni-note', role: 'status' }, statusNote));
  };
}
