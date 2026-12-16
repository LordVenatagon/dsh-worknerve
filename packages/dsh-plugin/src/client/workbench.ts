import type {
  ContextNodeState,
  TimelineLifecycle,
  TimelineRequirementView,
  WorkbenchTimelineResult
} from '@worknerve/contracts/view';
import { formatBusinessZonedTime } from '@worknerve/presentation/structure';

// Formal DSH Web client module source for the WorkNerve requirements workbench.
// It imports no React runtime directly: the DSH-compatible client bundle wrapper
// supplies the host's React singleton to createWorkbenchPlugin. The component
// renders in the real `shell.overlay` native slot inside DSH Web and speaks only
// to the authenticated WorkNerve Host routes.

type OkTimeline = Extract<WorkbenchTimelineResult, { status: 'ok' }>;

export interface WorkbenchReact {
  createElement: (type: any, props: any, ...children: any[]) => any;
  useState: <T>(initial: T) => readonly [T, (next: T | ((previous: T) => T)) => void];
  useEffect: (effect: () => void | (() => void), deps?: readonly unknown[]) => void;
  useLayoutEffect?: (effect: () => void | (() => void), deps?: readonly unknown[]) => void;
  useRef: <T>(initial: T) => { current: T };
}

type ViewState =
  | { kind: 'idle' | 'loading' }
  | { kind: 'ready'; data: OkTimeline }
  | { kind: 'unavailable'; revoked?: boolean; reason?: string };

type Marker = Readonly<{ id: string; label: string; tone: string }>;

const capability = 'workbench.timeline.read';
const routeBase = '/__worknerve_workbench';

function isOkTimeline(value: any): value is OkTimeline {
  return !!value && typeof value === 'object' && value.status === 'ok' &&
    Array.isArray(value.items) && typeof value.version === 'string' &&
    typeof value.businessTimeZone === 'string' && typeof value.coverage === 'string';
}

function nodeStateLabel(state: string | undefined): string {
  switch (state) {
    case 'done': return '已完成';
    case 'current': return '当前';
    case 'next': return '下一节点';
    case 'later': return '后续';
    default: return '状态未标明';
  }
}

function lifecycleLabel(lifecycle: TimelineLifecycle): string {
  return lifecycle === 'completed' ? '已完成' : '进行中';
}

function monthKeys(items: readonly TimelineRequirementView[]): string[] {
  const months = new Set<string>();
  const add = (date: string | undefined) => {
    if (typeof date === 'string' && /^\d{4}-\d{2}/.test(date)) months.add(date.slice(0, 7));
  };
  for (const item of items) {
    add(item.schedule.original);
    add(item.schedule.current);
    for (const change of item.schedule.changes) {
      add(change.prior);
      add(change.next);
    }
    add(item.nextNode?.plannedDate);
    for (const node of item.nodes) add(node.plannedDate);
  }
  return [...months].sort();
}

function calendarGrid(month: string): readonly (string | null)[] {
  const [yearText, monthText] = month.split('-');
  const year = Number(yearText);
  const monthIndex = Number(monthText) - 1;
  const firstWeekday = new Date(Date.UTC(year, monthIndex, 1)).getUTCDay();
  const days = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const cells: (string | null)[] = [];
  for (let index = 0; index < firstWeekday; index += 1) cells.push(null);
  for (let day = 1; day <= days; day += 1) {
    cells.push(month + '-' + String(day).padStart(2, '0'));
  }
  return cells;
}

function markersFor(items: readonly TimelineRequirementView[]): Map<string, Marker[]> {
  const markers = new Map<string, Marker[]>();
  const add = (date: string | undefined, marker: Marker) => {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    const list = markers.get(date) ?? [];
    if (!list.some(existing => existing.id === marker.id && existing.label === marker.label)) list.push(marker);
    markers.set(date, list);
  };
  for (const item of items) {
    add(item.schedule.original, { id: item.id, label: '原计划', tone: 'original' });
    item.schedule.changes.forEach((change, index) => {
      add(change.next, { id: item.id, label: `改期 ${index + 1} 后计划`, tone: 'change' });
    });
    if (item.schedule.current !== item.schedule.original) {
      add(item.schedule.current, { id: item.id, label: '当前计划', tone: 'current' });
    }
    if (item.nextNode?.plannedDate) {
      add(item.nextNode.plannedDate, { id: item.id, label: `下一节点 ${item.nextNode.label}`, tone: 'next' });
    }
  }
  return markers;
}

const syntheticSchedule: Readonly<Record<string, Readonly<{ date: string; occurredAt: string }>>> = Object.freeze({
  '2026-12-18': Object.freeze({ date: '2026-12-20', occurredAt: '2026-12-15T02:30:00Z' }),
  '2026-12-20': Object.freeze({ date: '2026-12-22', occurredAt: '2026-12-15T06:45:00Z' }),
  '2026-12-22': Object.freeze({ date: '2026-12-24', occurredAt: '2026-12-16T02:30:00Z' }),
  '2026-12-24': Object.freeze({ date: '2026-12-26', occurredAt: '2026-12-16T06:45:00Z' })
});

const WORKBENCH_CSS = `
.wn-launcher{pointer-events:auto;position:fixed;right:18px;bottom:18px;z-index:45;display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:10px 16px;border-radius:999px;border:1px solid #0e6655;background:#0e6655;color:#fff;font:600 14px/1.2 "Microsoft YaHei UI","PingFang SC",system-ui,sans-serif;box-shadow:0 6px 20px rgba(14,102,85,.28);cursor:pointer}
.wn-launcher:hover{background:#0b5546}
.wn-launcher:focus-visible,.wn-panel button:focus-visible,.wn-panel [tabindex]:focus-visible{outline:2px solid #1c50a6;outline-offset:2px}
.wn-panel{pointer-events:auto;position:fixed;top:12px;right:12px;bottom:12px;width:min(480px,calc(100vw - 24px));z-index:46;overflow-y:auto;box-sizing:border-box;padding:16px 18px 20px;border:1px solid #bfced8;border-radius:12px;background:#f7fafb;color:#162c3f;font:14px/1.5 "Microsoft YaHei UI","PingFang SC",system-ui,sans-serif;box-shadow:0 12px 40px rgba(22,44,63,.24)}
.wn-panel *{box-sizing:border-box}
.wn-header{display:flex;justify-content:space-between;align-items:flex-start;gap:10px;border-bottom:2px solid #0e6655;padding-bottom:10px;margin-bottom:12px}
.wn-header h2{font-size:18px;line-height:1.25;margin:0 0 4px}
.wn-mode{font-size:12px;color:#425972;margin:0}
.wn-close,.wn-back,.wn-toggle,.wn-controls button{font:inherit;min-height:36px;padding:6px 10px;border:1px solid #0e6655;border-radius:6px;background:#fff;color:#0e6655;cursor:pointer}
.wn-close{min-width:56px}
.wn-panel button:disabled{opacity:.6;cursor:default}
.wn-status{color:#0e6655;font-weight:600;margin:0 0 8px}
.wn-muted{color:#425972;font-size:12px;margin:4px 0}
.wn-banner{background:#fff8e8;border-left:3px solid #b7791f;color:#6b4300;padding:6px 8px;margin:6px 0;font-size:12px}
.wn-alert{background:#fff0f0;border-left:3px solid #b42318;color:#8a1c1c;padding:8px 10px;margin:8px 0}
.wn-calendar{border:1px solid #d5e0e7;border-radius:8px;background:#fff;padding:10px;margin-bottom:10px}
.wn-calendar h3{font-size:15px;margin:0 0 8px}
.wn-calendar h4{font-size:13px;color:#425972;margin:8px 0 4px}
.wn-weekdays,.wn-days{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:3px}
.wn-weekday{text-align:center;font-size:11px;color:#425972;padding:2px 0}
.wn-day{min-height:34px;border:1px solid #e3ebf0;border-radius:6px;background:#fbfdfe;padding:3px;font-size:12px;color:#425972;min-width:0;overflow-wrap:anywhere}
.wn-day-empty{border-color:transparent;background:transparent}
.wn-day-event{font:inherit;font-size:11px;text-align:left;cursor:pointer;color:#162c3f;border-color:#0e6655;background:#f3f8f7;padding:3px;min-height:46px}
.wn-day-event:hover{background:#e6f2ef}
.wn-day-num{display:block;font-weight:700;font-size:12px}
.wn-day-labels{display:block;font-size:10px;line-height:1.25;color:#0e6655}
.wn-requirements{list-style:none;margin:0;padding:0;display:grid;gap:6px}
.wn-req{display:block;border:1px solid #d5e0e7;border-radius:8px;background:#fff;padding:8px 10px}
.wn-req-button{width:100%;text-align:left;background:#fff;border:0;padding:0;min-height:28px;display:flex;gap:8px;align-items:baseline;cursor:pointer;font:inherit;color:#162c3f}
.wn-req-button:hover{color:#0e6655;text-decoration:underline}
.wn-id{color:#0e6655;font-weight:700;font-variant-numeric:tabular-nums}
.wn-req-button strong{font-size:15px}
.wn-next{margin:4px 0 0;font-size:12px;color:#1f4d3f}
.wn-detail{margin-top:10px;border:1px solid #0e6655;border-radius:8px;background:#fff;padding:10px 12px;scroll-margin-top:12px}
.wn-detail-head{display:flex;justify-content:space-between;align-items:flex-start;gap:8px}
.wn-detail h3{font-size:16px;margin:0 0 6px}
.wn-badge{display:inline-block;font-size:11px;font-weight:600;padding:1px 7px;border-radius:999px;border:1px solid #0e6655;color:#0e6655;margin-left:6px;vertical-align:middle}
.wn-plans{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:8px 0}
.wn-plan{border:1px solid #d5e0e7;border-radius:6px;padding:6px 8px;background:#f8fbfc}
.wn-plan-current{border-color:#0e6655;background:#f3f8f7}
.wn-plan span{display:block;font-size:11px;color:#425972}
.wn-plan strong{font-size:16px;font-variant-numeric:tabular-nums}
.wn-nodes{list-style:none;margin:4px 0 8px;padding:0;display:grid;gap:3px}
.wn-nodes li{display:flex;flex-wrap:wrap;gap:4px 6px;align-items:baseline;padding:3px 0;border-bottom:1px dashed #dde6ec;font-size:12px}
.wn-node-state{font-size:11px;border:1px solid #bfced8;border-radius:999px;padding:0 6px;color:#425972}
.wn-node-state.next{border-color:#0e6655;color:#0e6655;font-weight:600}
.wn-changes h4,.wn-evidence-default h4,.wn-controls h3{font-size:13px;margin:8px 0 6px}
.wn-change-list{list-style:none;margin:0;padding:0;display:grid;gap:6px}
.wn-change{border:1px solid #d5e0e7;border-radius:6px;padding:6px 8px;background:#fbfdfe}
.wn-change-line{display:flex;flex-wrap:wrap;gap:6px;align-items:center;font-size:12px}
.wn-toggle{margin-left:auto;min-height:32px;padding:4px 8px;font-size:12px}
.wn-basis{margin-top:6px;padding-top:6px;border-top:1px dashed #bfced8;font-size:12px}
.wn-basis p{margin:3px 0}
.wn-basis h5{font-size:12px;margin:6px 0 3px}
.wn-evidence{list-style:none;margin:0;padding:0;display:grid;gap:4px}
.wn-evidence li{border:1px solid #d5e0e7;border-radius:5px;padding:4px 6px;display:grid;gap:1px}
.wn-evidence span{color:#425972;font-size:11px;overflow-wrap:anywhere}
.wn-source-basis{margin-top:6px;border-left:3px solid #1c50a6;background:#f1f5fc;padding:5px 7px}
.wn-source-basis h5{font-size:12px;margin:0 0 3px;color:#1c50a6}
.wn-source-basis p{margin:2px 0}
.wn-source-basis .wn-muted{color:#425972;font-size:11px;overflow-wrap:anywhere}
.wn-controls{margin-top:12px;border-top:1px solid #bfced8;padding-top:8px;display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.wn-controls h3{width:100%;margin:0 0 2px;color:#425972}
.wn-notice{width:100%;margin:4px 0 0;font-size:12px;color:#425972}
.wn-partial{background:#fff8e8;border-left:3px solid #b7791f;padding:5px 7px;font-size:12px;color:#6b4300;margin:6px 0}
@media (max-width:520px){.wn-panel{top:6px;right:6px;bottom:6px;width:calc(100vw - 12px)}.wn-plans{grid-template-columns:1fr}}
`;

export function createWorkbenchPlugin(React: WorkbenchReact) {
  const h = (type: any, props: any, ...children: any[]) => React.createElement(type, props, ...children);
  const useLayoutEffect = React.useLayoutEffect ?? React.useEffect;

  function WorkbenchOverlay() {
    const [open, setOpen] = React.useState(false);
    const [state, setState] = React.useState<ViewState>({ kind: 'idle' });
    const [selectedId, setSelectedId] = React.useState<string | undefined>(undefined);
    const [expanded, setExpanded] = React.useState<Record<string, boolean>>({});
    const [notice, setNotice] = React.useState('');
    const [busy, setBusy] = React.useState(false);
    const [revokedView, setRevokedView] = React.useState(false);
    const [reloadNonce, setReloadNonce] = React.useState(0);
    const stateRef = React.useRef<ViewState>(state);
    stateRef.current = state;
    const launcherRef = React.useRef<any>(null);
    const closeRef = React.useRef<any>(null);
    const panelRef = React.useRef<any>(null);
    const detailRef = React.useRef<any>(null);
    const rowRefs = React.useRef<Record<string, any>>({});
    const viewGenerationRef = React.useRef(0);
    const preserveScrollRef = React.useRef<Readonly<{ windowY: number; panelTop: number }> | undefined>(undefined);

    useLayoutEffect(() => {
      const saved = preserveScrollRef.current;
      if (!saved) return;
      preserveScrollRef.current = undefined;
      window.scrollTo(window.scrollX, saved.windowY);
      if (panelRef.current) panelRef.current.scrollTop = saved.panelTop;
    }, [state]);

    React.useEffect(() => {
      if (!open) return;
      let disposed = false;
      let closedByObserve = false;
      const generation = ++viewGenerationRef.current;
      const controller = new AbortController();
      setState({ kind: 'loading' });
      setSelectedId(undefined);
      setExpanded({});
      setNotice('');
      const start = () => {
        window.requestAnimationFrame(() => {
          if (!disposed) closeRef.current?.focus?.();
        });
      };
      start();

      void fetch(routeBase + '/timeline?scope=active', {
        signal: controller.signal, credentials: 'same-origin', cache: 'no-store'
      }).then(async response => {
        if (disposed || closedByObserve || generation !== viewGenerationRef.current) return;
        if (!response.ok) {
          const revoked = response.status === 401 || response.status === 403;
          setRevokedView(revoked);
          setState({ kind: 'unavailable', revoked, reason: String(response.status) });
          return;
        }
        const result = await response.json().catch(() => undefined);
        if (disposed || closedByObserve || generation !== viewGenerationRef.current) return;
        if (isOkTimeline(result)) {
          setRevokedView(false);
          setState({ kind: 'ready', data: result });
        } else {
          const revoked = result?.status === 'unavailable';
          setRevokedView(revoked);
          setState({ kind: 'unavailable', reason: result?.status });
        }
      }).catch(() => {
        if (!disposed && !controller.signal.aborted) setState({ kind: 'unavailable' });
      });

      // Real Host observe Snapshot lifecycle: invalidate is only a wake hint;
      // the fresh complete authorized snapshot is applied atomically below.
      const source = new EventSource(routeBase + '/events?scope=active');
      const onSnapshot = (event: MessageEvent) => {
        if (disposed || closedByObserve || generation !== viewGenerationRef.current) return;
        try {
          const payload = JSON.parse(String(event.data)) as { snapshot?: { result?: any } };
          const result = payload.snapshot?.result;
          if (!isOkTimeline(result)) return;
          const current = stateRef.current;
          if (current.kind === 'ready' && current.data.version === result.version) return;
          preserveScrollRef.current = {
            windowY: window.scrollY,
            panelTop: panelRef.current?.scrollTop ?? 0
          };
          setRevokedView(false);
          setState({ kind: 'ready', data: result });
          setNotice('');
        } catch { /* malformed event never replaces an authorized view */ }
      };
      const onInvalidate = () => {
        if (!disposed) setNotice('来源发生变更，正在接收新的授权快照…');
      };
      const onClosed = (event: MessageEvent) => {
        if (disposed) return;
        closedByObserve = true;
        viewGenerationRef.current += 1;
        let reason = 'closed';
        try {
          const payload = JSON.parse(String(event.data)) as { reason?: unknown };
          if (typeof payload.reason === 'string') reason = payload.reason;
        } catch { /* default closed */ }
        const revoked = reason === 'revoked' || reason === 'unavailable';
        setRevokedView(revoked);
        setState({ kind: 'unavailable', revoked, reason });
        setSelectedId(undefined);
        setExpanded({});
        setNotice(revoked ? '访问已撤销，受限内容已清除。' : '实时连接已关闭；请重新连接并读取。');
      };
      const onError = () => {
        if (disposed || closedByObserve) return;
        closedByObserve = true;
        viewGenerationRef.current += 1;
        const current = stateRef.current;
        if (current.kind === 'unavailable' && current.revoked) return;
        setState({ kind: 'unavailable', reason: 'connection' });
        setSelectedId(undefined);
        setExpanded({});
        setNotice('实时连接不可用，无法确认当前授权；请重新连接并读取。');
      };
      source.addEventListener('snapshot', onSnapshot as EventListener);
      source.addEventListener('invalidate', onInvalidate);
      source.addEventListener('closed', onClosed as EventListener);
      source.addEventListener('error', onError);
      return () => {
        disposed = true;
        controller.abort();
        source.removeEventListener('snapshot', onSnapshot as EventListener);
        source.removeEventListener('invalidate', onInvalidate);
        source.removeEventListener('closed', onClosed as EventListener);
        source.removeEventListener('error', onError);
        source.close();
      };
    }, [open, reloadNonce]);

    function openPanel() {
      setOpen(true);
    }

    function closePanel() {
      setOpen(false);
      window.requestAnimationFrame(() => launcherRef.current?.focus?.());
    }

    function openDetail(id: string) {
      setSelectedId(id);
      window.requestAnimationFrame(() => {
        detailRef.current?.scrollIntoView?.({ block: 'nearest' });
        detailRef.current?.focus?.({ preventScroll: true });
      });
    }

    function returnToCalendar(id: string) {
      setSelectedId(undefined);
      window.requestAnimationFrame(() => rowRefs.current[id]?.focus?.());
    }

    function toggleBasis(key: string) {
      setExpanded(previous => ({ ...previous, [key]: !previous[key] }));
    }

    async function submitControl(action: 'reschedule' | 'revoke' | 'grant', payload: Record<string, unknown> = {}) {
      if (busy) return;
      setBusy(true);
      if (action === 'reschedule') {
        setNotice('已提交合成来源改期，等待真实授权快照刷新…');
      } else if (action === 'revoke') {
        setNotice('正在模拟来源撤权…');
      } else {
        setNotice('正在恢复授权…');
      }
      try {
        const response = await fetch(routeBase + '/control', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, payload })
        });
        const body = await response.json().catch(() => undefined);
        if (!response.ok || !body?.ok) {
          setNotice('合成来源操作未完成：' + String(body?.result?.status ?? response.status));
          return;
        }
        if (action === 'reschedule') {
          // Intentionally do not patch the view from this response: the real
          // store commit must invalidate and deliver a fresh authorized Snapshot.
        } else if (action === 'revoke') {
          // Immediate client clear; the real observe close event confirms it.
          // Bump the generation so any late old authorized query response is discarded.
          viewGenerationRef.current += 1;
          setRevokedView(true);
          setSelectedId(undefined);
          setExpanded({});
          setState({ kind: 'unavailable', revoked: true, reason: 'revoked' });
          setNotice('访问已撤销，受限内容已清除。');
        } else if (action === 'grant') {
          setRevokedView(false);
          setState({ kind: 'unavailable', revoked: false, reason: 'granted' });
          setNotice('已恢复授权；请点击“重新连接并读取”获取新的授权基线。');
        }
      } catch {
        setNotice('合成来源操作不可用，请稍后重试。');
      } finally {
        setBusy(false);
      }
    }

    function retry() {
      setReloadNonce(value => value + 1);
    }

    const ready = state.kind === 'ready' ? state.data : undefined;
    const items = ready?.items ?? [];
    const months = ready ? monthKeys(items) : [];
    const markers = ready ? markersFor(items) : new Map<string, Marker[]>();
    const selected = selectedId ? items.find(item => item.id === selectedId) : undefined;
    const primary = ready?.items.find(item => item.id === 'R-101') ?? ready?.items[0];
    const nextSynthetic = primary ? syntheticSchedule[primary.schedule.current] : undefined;
    const weekdayLabels = ['日', '一', '二', '三', '四', '五', '六'];

    const header = h('header', { className: 'wn-header' },
      h('div', null,
        h('h2', null, 'WorkNerve 需求工作台'),
        h('p', { className: 'wn-mode', 'data-worknerve-mode': '' },
          'DSH Web · 真实受管 R-101 · 合成数据（临时 SQLite/WAL + 真实 observe Snapshot）')
      ),
      h('button', {
        type: 'button', className: 'wn-close', ref: closeRef, autoFocus: true, onClick: closePanel,
        'aria-label': '关闭 WorkNerve 工作台', 'data-worknerve-close': ''
      }, '关闭')
    );

    const body: any[] = [];
    if (state.kind === 'idle' || state.kind === 'loading') {
      body.push(h('p', { role: 'status', className: 'wn-status' }, '正在读取获准需求与下一节点…'));
    } else if (state.kind === 'unavailable') {
      if (state.revoked) {
        body.push(h('p', { role: 'alert', className: 'wn-alert', 'data-worknerve-revoked': '' },
          '访问已撤销，受限内容已清除。当前无法读取需求；可在“合成来源”中恢复授权后重新连接。'));
      } else {
        body.push(h('p', { role: 'status', className: 'wn-banner', 'data-worknerve-unavailable': '' },
          '需求不可用或无法确认当前授权；不显示旧内容。'));
      }
    } else if (ready) {
      body.push(h('p', { role: 'status', className: 'wn-status', 'data-worknerve-status': '' },
        '读取完成 · 业务时区 ' + ready.businessTimeZone + ' · 授权版本 ' + ready.version));
      if (ready.coverage !== 'complete') {
        body.push(h('p', { className: 'wn-banner', role: 'note' },
          '覆盖不完整（' + ready.coverage + '，' + (ready.limitations.join('、') || '无限制码') +
          '）：仅显示已获准可见内容，不代表其余事项不存在。'));
      }
      if (items.length === 0) {
        body.push(h('p', { className: 'wn-muted' }, ready.coverage === 'complete'
          ? '没有可见的进行中需求。' : '覆盖不完整或未知，无法断定没有需求。'));
      } else {
        const calendarSections = months.map(month => {
          const [year, monthNumber] = month.split('-');
          const cells = calendarGrid(month);
          return h('div', { key: month, className: 'wn-month', 'data-worknerve-month': month },
            h('h4', null, year + '年' + Number(monthNumber) + '月'),
            h('div', { className: 'wn-weekdays', 'aria-hidden': 'true' },
              weekdayLabels.map(label => h('div', { key: label, className: 'wn-weekday' }, label))),
            h('div', { className: 'wn-days' },
              cells.map((date, index) => {
                if (date === null) return h('div', { key: 'empty-' + index, className: 'wn-day wn-day-empty', 'aria-hidden': 'true' });
                const dayMarkers = markers.get(date) ?? [];
                if (dayMarkers.length === 0) {
                  return h('div', { key: date, className: 'wn-day', 'data-worknerve-day': date }, String(Number(date.slice(8))));
                }
                const labels = dayMarkers.map(marker => marker.id + ' ' + marker.label).join('，');
                return h('button', {
                  key: date, type: 'button', className: 'wn-day wn-day-event',
                  'data-worknerve-day': date,
                  'aria-label': date + ' ' + labels,
                  onClick: () => openDetail(dayMarkers[0].id)
                },
                  h('span', { className: 'wn-day-num' }, String(Number(date.slice(8)))),
                  h('span', { className: 'wn-day-labels' }, dayMarkers.map(marker => marker.id + ' ' + marker.label).join(' · '))
                );
              }))
          );
        });
        body.push(h('section', { className: 'wn-calendar', 'aria-label': '共享日历', 'data-worknerve-calendar': '' },
          h('h3', null, '共享日历'),
          ...calendarSections
        ));

        body.push(h('ul', { className: 'wn-requirements', 'aria-label': '获准需求', 'data-worknerve-list': '' },
          items.map(item => h('li', { key: item.id, className: 'wn-req', 'data-worknerve-requirement-row': item.id },
            h('button', {
              type: 'button',
              ref: (element: any) => { rowRefs.current[item.id] = element; },
              className: 'wn-req-button',
              'data-worknerve-requirement': item.id,
              'aria-expanded': selectedId === item.id,
              'aria-controls': 'wn-detail-' + item.id,
              onClick: () => openDetail(item.id)
            },
              h('span', { className: 'wn-id' }, item.id),
              h('strong', null, item.title),
              h('span', { className: 'wn-badge' }, lifecycleLabel(item.lifecycle))
            ),
            h('p', { className: 'wn-next', 'data-worknerve-next-node': item.nextNode?.id ?? 'unknown' },
              '下一节点：',
              item.nextNode
                ? item.nextNode.label + ' · 计划日期（date-only）' + (item.nextNode.plannedDate ?? '未知（来源未提供，不推断）')
                : '来源未明确（不按日期猜测）'
            )
          ))
        ));
      }

      if (selected) {
        const item = selected;
        const evidenceList = (prefix: string) => item.evidence.length > 0
          ? h('ul', { className: 'wn-evidence' },
              item.evidence.map(evidence => h('li', { key: prefix + evidence.id, 'data-worknerve-evidence': evidence.id },
                h('strong', null, evidence.label),
                h('span', null, evidence.id + ' · 来源 ' + (evidence.source ?? '未知') + ' · 版本 ' + (evidence.version ?? '未知')),
                h('span', null, '证据观察时间（' + ready.businessTimeZone + '）：' +
                  (evidence.observedAt ? formatBusinessZonedTime(evidence.observedAt, ready.businessTimeZone) : '未知'))
              )))
          : h('p', { className: 'wn-muted' }, '无可见证据（可能未提供或未获准，不代表没有依据）');

        body.push(h('article', {
          key: 'detail-' + item.id,
          id: 'wn-detail-' + item.id,
          ref: detailRef,
          tabIndex: -1,
          className: 'wn-detail',
          'data-worknerve-detail': item.id,
          'aria-label': '需求详情 ' + item.id
        },
          h('div', { className: 'wn-detail-head' },
            h('h3', null, item.id + ' ' + item.title, h('span', { className: 'wn-badge' }, lifecycleLabel(item.lifecycle))),
            h('button', {
              type: 'button', className: 'wn-back', 'data-worknerve-return': '',
              onClick: () => returnToCalendar(item.id)
            }, '返回日历')
          ),
          h('div', { className: 'wn-plans' },
            h('div', { className: 'wn-plan', 'data-worknerve-original': '' },
              h('span', null, '原计划（date-only，保留）'), h('strong', null, item.schedule.original)),
            h('div', { className: 'wn-plan wn-plan-current', 'data-worknerve-current': '' },
              h('span', null, '当前计划（date-only）'), h('strong', null, item.schedule.current))
          ),
          h('p', { className: 'wn-next', 'data-worknerve-detail-next-node': item.nextNode?.id ?? 'unknown' },
            '下一节点：', item.nextNode
              ? item.nextNode.label + ' · 计划日期（date-only）' + (item.nextNode.plannedDate ?? '未知（来源未提供）')
              : '来源未明确（不按日期猜测）'
          ),
          item.nodes.length > 0 && h('ul', { className: 'wn-nodes', 'aria-label': '生命周期节点' },
            item.nodes.map(node => h('li', { key: node.id, 'data-worknerve-node': node.id },
              h('span', { className: 'wn-node-state ' + (node.state ?? 'unknown') }, nodeStateLabel(node.state)),
              h('strong', null, node.label),
              h('span', null, node.kind === 'milestone' ? '里程碑' : '阶段'),
              h('span', null, node.plannedDate ?? '计划日期未知（来源未提供）')
            ))
          ),
          item.schedule.changes.length === 0
            ? h('section', { className: 'wn-evidence-default' }, h('h4', null, '获准证据'), evidenceList('default-'))
            : h('section', { className: 'wn-changes', 'aria-label': '改期历史', 'data-worknerve-changes': '' },
                h('h4', null, '改期历史（' + item.schedule.changes.length + ' 次）'),
                h('ol', { className: 'wn-change-list' },
                  item.schedule.changes.map((change, index) => {
                    const key = item.id + '::' + index;
                    const isOpen = !!expanded[key];
                    const panelId = 'wn-basis-' + item.id + '-' + index;
                    return h('li', { key, className: 'wn-change', 'data-worknerve-change': index + 1 },
                      h('div', { className: 'wn-change-line' },
                        h('strong', null, '变更 ' + (index + 1)),
                        h('time', null, change.prior), ' → ', h('time', null, change.next),
                        h('button', {
                          type: 'button', className: 'wn-toggle',
                          'aria-expanded': isOpen, 'aria-controls': panelId,
                          'data-worknerve-basis-toggle': index + 1,
                          onClick: () => toggleBasis(key)
                        }, isOpen ? '收起依据 ' + (index + 1) : '展开依据 ' + (index + 1))
                      ),
                      isOpen && h('div', {
                        id: panelId, className: 'wn-basis', role: 'region',
                        'aria-label': '变更 ' + (index + 1) + ' 改期依据',
                        'data-worknerve-basis-panel': index + 1, tabIndex: -1
                      },
                        h('p', null, h('strong', null, '发生时间（业务时区 ' + ready.businessTimeZone + '）：'),
                          change.occurredAt ? formatBusinessZonedTime(change.occurredAt, ready.businessTimeZone) : '未知（来源未提供，不推断）'),
                        h('p', null, h('strong', null, '改期后的计划日期（date-only，不做时区换算）：'), h('time', null, change.next)),
                        h('p', null, h('strong', null, '改期前的计划日期（date-only，原计划保留）：'), h('time', null, change.prior)),
                        h('h5', null, '获准证据（' + item.evidence.length + '）'),
                        evidenceList('change-' + index + '-'),
                        change.basis && h('div', {
                          className: 'wn-source-basis', 'data-worknerve-source-basis': change.basis.id
                        },
                          h('h5', null, '来源依据（经正式来源读单元提交）'),
                          h('p', null, h('strong', null, change.basis.label)),
                          h('p', { className: 'wn-muted' },
                            change.basis.id + ' · 来源 ' + (change.basis.source ?? '未知') +
                            ' · 版本 ' + (change.basis.version ?? '未知') +
                            ' · 来源观察时间（' + ready.businessTimeZone + '）：' +
                            (change.basis.observedAt ? formatBusinessZonedTime(change.basis.observedAt, ready.businessTimeZone) : '未知'))
                        )
                      )
                    );
                  })
                )
              )
        ));
      }
    }

    const controls: any[] = [
      h('h3', null, '合成来源（演示数据，仅本机临时库）')
    ];
    if (ready && primary) {
      if (nextSynthetic) {
        controls.push(h('button', {
          type: 'button',
          'data-worknerve-synthetic-reschedule': nextSynthetic.date,
          disabled: busy,
          onClick: () => { void submitControl('reschedule'); }
        }, '模拟来源改期到 ' + nextSynthetic.date));
      } else {
        controls.push(h('p', { className: 'wn-muted', 'data-worknerve-synthetic-idle': '' },
          '合成来源已到达当前计划 ' + primary.schedule.current));
      }
      controls.push(h('button', {
        type: 'button', 'data-worknerve-synthetic-revoke': '', disabled: busy,
        onClick: () => { void submitControl('revoke'); }
      }, '模拟来源撤权'));
    }
    if (state.kind === 'unavailable' && revokedView) {
      controls.push(h('button', {
        type: 'button', 'data-worknerve-synthetic-grant': '', disabled: busy,
        onClick: () => { void submitControl('grant'); }
      }, '模拟恢复授权'));
    }
    if (state.kind === 'unavailable') {
      controls.push(h('button', {
        type: 'button', 'data-worknerve-retry': '', disabled: busy, onClick: retry
      }, '重新连接并读取'));
    }
    if (notice) controls.push(h('p', { className: 'wn-notice', role: 'status', 'data-worknerve-notice': '' }, notice));
    body.push(h('section', { className: 'wn-controls', 'aria-label': '合成来源演示控制', 'data-worknerve-synthetic-controls': '' }, ...controls));

    return h('div', {
      'data-worknerve-overlay': '',
      style: { position: 'absolute', inset: 0, pointerEvents: 'none' }
    },
      h('style', null, WORKBENCH_CSS),
      !open
        ? h('button', {
            type: 'button', ref: launcherRef, className: 'wn-launcher',
            'data-worknerve-launcher': '', 'aria-haspopup': 'dialog', 'aria-expanded': false,
            onClick: openPanel
          }, 'WorkNerve 需求工作台')
        : h('section', {
            ref: panelRef, className: 'wn-panel', role: 'dialog', 'aria-modal': 'false',
            'aria-label': 'WorkNerve 需求工作台', 'data-worknerve-panel': '', tabIndex: -1,
            onKeyDown: (event: any) => {
              if (event.key !== 'Escape') return;
              event.preventDefault();
              event.stopPropagation();
              if (selectedId) {
                returnToCalendar(selectedId);
              } else {
                closePanel();
              }
            }
          }, header, ...body)
    );
  }

  return {
    name: 'worknerve-workbench',
    inject: ['slots'],
    apply(ctx: any) {
      ctx.slots.inject('shell.overlay', () => ctx.slots.register({
        name: 'shell.overlay', id: 'worknerve-workbench'
      }, WorkbenchOverlay));
    }
  };
}
