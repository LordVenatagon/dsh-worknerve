import {
  useEffect, useLayoutEffect, useMemo, useRef, useState,
  type FormEvent, type KeyboardEvent, type MutableRefObject
} from 'react';
import { createRoot } from 'react-dom/client';
import type {
  TimelineLifecycle,
  TimelineRequirementView,
  ViewClient,
  ViewQueryResult,
  WorkbenchTimelineResult
} from '@worknerve/contracts/view';
import './style.css';

type Subject = 'A' | 'B';
type OkTimeline = Extract<WorkbenchTimelineResult, { status: 'ok' }>;
type PageState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'ready'; data: OkTimeline }
  | { kind: 'cancelled' }
  | { kind: 'unsupported' }
  | { kind: 'invalid-request' }
  | { kind: 'unavailable' };

type QueryKey = Readonly<{ scope: TimelineLifecycle; requirementId?: string }>;

const statusText: Record<PageState['kind'], string> = {
  idle: '等待查询',
  loading: '正在读取需求',
  cancelled: '查询已取消',
  unavailable: '需求不可用',
  unsupported: '该查询不受支持',
  'invalid-request': '查询参数无效',
  ready: '读取完成'
};

// The browser harness only talks HTTP to the synthetic fixture bridge. The
// trusted bridge runs the real runtime/view query; the browser holds no data
// beyond the latest authorized response.
function createFixtureView(subject: Subject): ViewClient {
  return {
    async query(request, signal): Promise<ViewQueryResult> {
      if (request.capability !== 'workbench.timeline.read') return { status: 'unsupported' };
      const params = new URLSearchParams({ subject });
      if (request.requirementId) params.set('id', request.requirementId);
      const lifecycle = (request as { lifecycle?: unknown }).lifecycle;
      if (!request.requirementId && lifecycle === 'completed') params.set('scope', 'completed');
      try {
        const response = await fetch('/fixture/query?' + params, { signal });
        return response.ok ? await response.json() as ViewQueryResult : { status: 'unavailable' };
      } catch {
        return { status: signal?.aborted ? 'cancelled' : 'unavailable' };
      }
    },
    onClose() {
      // Lifecycle events are subscribed through the synthetic fixture stream
      // inside the component so revocation, close and background changes can
      // be handled distinctly.
      return () => {};
    }
  };
}

function isOkTimeline(result: ViewQueryResult): result is OkTimeline {
  return result.status === 'ok' && 'items' in result && 'businessTimeZone' in result;
}

// Keep this algorithm aligned with formatBusinessZonedTime in presentation
// (tested in integration). It formats an authoritative instant in the
// confirmed business time zone; date-only planned dates never pass here.
function formatInstant(instant: string | undefined, timeZone: string): string {
  if (!instant) return '';
  const match = /^(.*?)(Z|[+-]\d{2}:\d{2})$/.exec(instant);
  if (!match || !instant.includes('T')) return '';
  const parsed = Date.parse(instant);
  if (!Number.isFinite(parsed)) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
    }).formatToParts(new Date(parsed));
    const pick = (type: string) => parts.find(part => part.type === type)?.value ?? '';
    const values = ['year', 'month', 'day', 'hour', 'minute', 'second'].map(pick);
    if (!values.every(Boolean)) return '';
    return `${values[0]}-${values[1]}-${values[2]} ${values[3]}:${values[4]}:${values[5]}`;
  } catch {
    return '';
  }
}

const stateLabel: Record<string, string> = {
  done: '已完成',
  current: '当前',
  next: '下一节点',
  later: '后续',
  unknown: '状态未标明'
};

function RequirementCard({
  item,
  timeZone,
  expanded,
  onToggle,
  toggleRefs,
  originalRefs
}: {
  item: TimelineRequirementView;
  timeZone: string;
  expanded: ReadonlySet<string>;
  onToggle: (key: string) => void;
  toggleRefs: MutableRefObject<Record<string, HTMLButtonElement | null>>;
  originalRefs: MutableRefObject<Record<string, HTMLDivElement | null>>;
}) {
  const [located, setLocated] = useState(false);
  const coverageText = item.quality.coverage === 'partial' ? '部分覆盖' :
    item.quality.coverage === 'unknown' ? '覆盖未知' : '完整';
  const nextNode = item.nextNode;

  function collapseAndFocus(key: string) {
    onToggle(key);
    const button = toggleRefs.current[key];
    if (button) button.focus();
  }

  function returnToOriginal() {
    setLocated(true);
    const target = originalRefs.current[item.id];
    if (target) {
      target.scrollIntoView({ block: 'center' });
      target.focus({ preventScroll: true });
    }
  }

  function onPanelKeyDown(event: KeyboardEvent<HTMLDivElement>, key: string) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      collapseAndFocus(key);
    }
  }

  return (
    <li key={item.id} data-requirement={item.id} className="requirement-item">
      <article className="requirement-card" aria-labelledby={`${item.id}-title`}>
        <header className="requirement-head">
          <span className="id">{item.id}</span>
          <strong id={`${item.id}-title`}>{item.title}</strong>
          <span className={'badge ' + item.lifecycle}>{item.lifecycle === 'completed' ? '已完成' : '进行中'}</span>
        </header>

        <div
          className={'plan-original' + (located ? ' located' : '')}
          data-original-plan={item.id}
          tabIndex={-1}
          aria-label={`${item.id} 原计划与当前计划`}
          ref={element => { originalRefs.current[item.id] = element; }}
        >
          <p>
            <span className="plan-label">原计划</span>
            <time dateTime={item.schedule.original}>{item.schedule.original}</time>
            <span className="sep">·</span>
            <span className="plan-label">当前计划</span>
            <time dateTime={item.schedule.current}>{item.schedule.current}</time>
            {item.schedule.rescheduled && (
              <span className="changed"> · 已改期 {item.schedule.changes.length} 次（原计划保留）</span>
            )}
          </p>
          {located && <p className="located-note">已回到 {item.id} 的原日期与需求。</p>}
        </div>

        {item.schedule.rescheduled && (
          <section className="reschedules" aria-label={`${item.id} 改期记录`}>
            <h3>改期记录</h3>
            <ol className="changes">
              {item.schedule.changes.map((change, index) => {
                const key = `${item.id}::${index}`;
                const isOpen = expanded.has(key);
                const panelId = `${item.id}-basis-${index}`;
                const occurrence = formatInstant(change.occurredAt, timeZone);
                return (
                  <li key={key} className="change-item" data-change={index + 1}>
                    <div className="change-line">
                      <span className="change-index">变更 {index + 1}</span>
                      <time dateTime={change.prior}>{change.prior}</time>
                      <span aria-hidden="true">→</span>
                      <time dateTime={change.next}>{change.next}</time>
                      <button
                        type="button"
                        className="toggle-basis"
                        aria-expanded={isOpen}
                        aria-controls={panelId}
                        data-basis-toggle={index + 1}
                        ref={element => { toggleRefs.current[key] = element; }}
                        onClick={() => onToggle(key)}
                        onKeyDown={event => {
                          if (event.key === 'Escape' && isOpen) {
                            event.preventDefault();
                            event.stopPropagation();
                            collapseAndFocus(key);
                          }
                        }}
                      >
                        {isOpen ? `收起改期依据 ${index + 1}` : `展开改期依据 ${index + 1}`}
                      </button>
                    </div>
                    {isOpen && (
                      <div
                        id={panelId}
                        className="basis-panel"
                        role="region"
                        aria-label={`变更 ${index + 1} 改期依据`}
                        data-basis-panel={index + 1}
                        tabIndex={-1}
                        onKeyDown={event => onPanelKeyDown(event, key)}
                      >
                        <p className="basis-time">
                          <span className="basis-label">发生时间（业务时区 {timeZone}）</span>
                          {change.occurredAt && occurrence
                            ? <time dateTime={change.occurredAt}>{occurrence}</time>
                            : <span className="unknown">时间未知（来源未提供，不推断）</span>}
                        </p>
                        <p>
                          <span className="basis-label">改期后的计划日期（date-only，不做时区换算）</span>
                          <time dateTime={change.next}>{change.next}</time>
                        </p>
                        <p>
                          <span className="basis-label">改期前的计划日期（date-only，原计划保留）</span>
                          <time dateTime={change.prior}>{change.prior}</time>
                        </p>
                        <h4>获准证据（{item.evidence.length}）</h4>
                        {item.evidence.length > 0 ? (
                          <ul className="evidence" aria-label={`变更 ${index + 1} 获准证据`}>
                            {item.evidence.map(evidence => {
                              const observed = formatInstant(evidence.observedAt, timeZone);
                              return (
                                <li key={evidence.id} data-evidence={evidence.id}>
                                  <strong>{evidence.label}</strong>
                                  <span className="evidence-meta">
                                    {evidence.id} · 来源 {evidence.source ?? '未知'} · 版本 {evidence.version ?? '未知'}
                                  </span>
                                  <span className="evidence-meta">
                                    证据观察时间（{timeZone}）：
                                    {observed
                                      ? <time dateTime={evidence.observedAt}>{observed}</time>
                                      : '未知'}
                                  </span>
                                </li>
                              );
                            })}
                          </ul>
                        ) : (
                          <p className="unknown">无可见证据（可能未提供或未获准，不代表没有依据）。</p>
                        )}
                        <div className="actions basis-actions">
                          <button type="button" onClick={returnToOriginal}>回到原日期与需求</button>
                          <button type="button" onClick={() => collapseAndFocus(key)}>收起并返回改期按钮</button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          </section>
        )}

        <section className="next-node" aria-label={`${item.id} 下一节点`}>
          <h3>下一节点</h3>
          {nextNode ? (
            <p data-next-node={nextNode.id}>
              <strong>{nextNode.label}</strong>
              <span className="sep">·</span>
              {nextNode.plannedDate
                ? <>计划日期（date-only）<time dateTime={nextNode.plannedDate}>{nextNode.plannedDate}</time></>
                : <span className="unknown">计划日期未知（来源未提供，不推断）</span>}
            </p>
          ) : (
            <p className="unknown">来源未明确下一节点（不按日期猜测）。</p>
          )}
        </section>

        <section className="lifecycle" aria-label={`${item.id} 生命周期节点`}>
          <h3>生命周期节点</h3>
          {item.nodes.length > 0 ? (
            <ol className="nodes">
              {item.nodes.map(node => (
                <li key={node.id} data-node={node.id}>
                  <span className={'node-state ' + (node.state ?? 'unknown')}>{stateLabel[node.state ?? 'unknown']}</span>
                  <strong>{node.label}</strong>
                  <span className="node-kind">{node.kind === 'milestone' ? '里程碑' : '阶段'}</span>
                  {node.plannedDate
                    ? <time dateTime={node.plannedDate}>{node.plannedDate}</time>
                    : <span className="unknown">计划日期未知（来源未提供）</span>}
                </li>
              ))}
            </ol>
          ) : item.quality.coverage === 'complete' ? (
            <p className="unknown">来源未提供可见的阶段或里程碑节点。</p>
          ) : (
            <p className="partial-note">
              节点覆盖{coverageText}：没有可见节点不代表没有阶段、里程碑或下一节点。
            </p>
          )}
        </section>

        {item.quality.coverage !== 'complete' && (
          <p className="partial-note" role="note">
            {item.id} 质量：{coverageText}
            {item.quality.limitations.length > 0 ? `（${item.quality.limitations.join('、')}）` : ''}。
            仅显示已获准可见内容，不代表其余节点或排期不存在。
          </p>
        )}
      </article>
    </li>
  );
}

function RequirementTimeline({ subject }: { subject: Subject }) {
  const view = useMemo(() => createFixtureView(subject), [subject]);
  const [state, setState] = useState<PageState>({ kind: 'idle' });
  const [closedReason, setClosedReason] = useState<'closed' | 'revoked' | null>(null);
  const [scope, setScope] = useState<TimelineLifecycle>('active');
  const [requirementInput, setRequirementInput] = useState('');
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());

  const stateRef = useRef(state);
  stateRef.current = state;
  const closedRef = useRef<'closed' | 'revoked' | null>(null);
  closedRef.current = closedReason;
  const epochRef = useRef(0);
  const tokenRef = useRef(0);
  const foregroundRef = useRef(false);
  const foregroundControllerRef = useRef<AbortController | undefined>(undefined);
  const backgroundControllerRef = useRef<AbortController | undefined>(undefined);
  const lastQueryRef = useRef<QueryKey | undefined>(undefined);
  // Background refresh replaces authorized data in place. Capture the
  // viewport right before the state swap and restore it before paint so a
  // content reflow caused by new data never pulls the user's view away.
  const preserveScrollRef = useRef<Readonly<{ x: number; y: number }> | undefined>(undefined);
  const toggleRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const originalRefs = useRef<Record<string, HTMLDivElement | null>>({});

  function applyResult(result: ViewQueryResult): PageState {
    if (isOkTimeline(result)) return { kind: 'ready', data: result };
    switch (result.status) {
      case 'cancelled': return { kind: 'cancelled' };
      case 'unsupported': return { kind: 'unsupported' };
      case 'invalid-request': return { kind: 'invalid-request' };
      default: return { kind: 'unavailable' };
    }
  }

  async function runBackgroundRefresh() {
    if (closedRef.current || foregroundRef.current) return;
    const query = lastQueryRef.current;
    if (!query || stateRef.current.kind !== 'ready') return;
    const token = ++tokenRef.current;
    const epoch = epochRef.current;
    backgroundControllerRef.current?.abort();
    const controller = new AbortController();
    backgroundControllerRef.current = controller;
    const result = await view.query({
      capability: 'workbench.timeline.read',
      lifecycle: query.scope,
      ...(query.requirementId === undefined ? {} : { requirementId: query.requirementId })
    }, controller.signal);
    // A late background response must not overwrite a newer scope, a newer
    // request, or a revoked/closed view.
    if (token !== tokenRef.current || epoch !== epochRef.current || closedRef.current) return;
    if (controller.signal.aborted) return;
    if (isOkTimeline(result)) {
      // Keep expansion/focus/scroll untouched: only authorized data is updated.
      preserveScrollRef.current = { x: window.scrollX, y: window.scrollY };
      setState({ kind: 'ready', data: result });
    }
  }
  const refreshRef = useRef(runBackgroundRefresh);
  refreshRef.current = runBackgroundRefresh;

  useLayoutEffect(() => {
    const saved = preserveScrollRef.current;
    if (!saved) return;
    preserveScrollRef.current = undefined;
    window.scrollTo(saved.x, saved.y);
  }, [state]);

  useEffect(() => {
    const source = new EventSource('/fixture/events?subject=' + subject);
    const onChanged = () => { void refreshRef.current(); };
    const onRevoked = () => {
      if (closedRef.current) return;
      closedRef.current = 'revoked';
      epochRef.current += 1;
      tokenRef.current += 1;
      foregroundRef.current = false;
      foregroundControllerRef.current?.abort();
      backgroundControllerRef.current?.abort();
      setClosedReason('revoked');
      setExpanded(new Set());
      setState({ kind: 'unavailable' });
    };
    const onClosed = () => {
      if (closedRef.current) return;
      closedRef.current = 'closed';
      epochRef.current += 1;
      tokenRef.current += 1;
      foregroundRef.current = false;
      foregroundControllerRef.current?.abort();
      backgroundControllerRef.current?.abort();
      setClosedReason('closed');
      setExpanded(new Set());
      setState({ kind: 'unavailable' });
    };
    source.addEventListener('changed', onChanged);
    source.addEventListener('revoked', onRevoked);
    source.addEventListener('closed', onClosed);
    source.addEventListener('error', onClosed);
    return () => {
      source.removeEventListener('changed', onChanged);
      source.removeEventListener('revoked', onRevoked);
      source.removeEventListener('closed', onClosed);
      source.removeEventListener('error', onClosed);
      source.close();
      foregroundControllerRef.current?.abort();
      backgroundControllerRef.current?.abort();
    };
  }, [subject]);

  async function read(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (closedRef.current) return;
    const requirementId = requirementInput.trim() || undefined;
    const query: QueryKey = requirementId === undefined ? { scope } : { scope, requirementId };
    const epoch = ++epochRef.current;
    const token = ++tokenRef.current;
    foregroundControllerRef.current?.abort();
    backgroundControllerRef.current?.abort();
    const controller = new AbortController();
    foregroundControllerRef.current = controller;
    foregroundRef.current = true;
    lastQueryRef.current = query;
    // Starting a new authorized scope/query immediately drops the previous
    // scope's visible rows and expansions; no stale rows mix into loading.
    setExpanded(new Set());
    setState({ kind: 'loading' });
    const result = await view.query({
      capability: 'workbench.timeline.read',
      lifecycle: query.scope,
      ...(query.requirementId === undefined ? {} : { requirementId: query.requirementId })
    }, controller.signal);
    if (token !== tokenRef.current || epoch !== epochRef.current || closedRef.current) return;
    if (foregroundControllerRef.current === controller) {
      foregroundControllerRef.current = undefined;
      foregroundRef.current = false;
    }
    if (controller.signal.aborted) return;
    setState(applyResult(result));
  }

  function cancel() {
    epochRef.current += 1;
    tokenRef.current += 1;
    foregroundControllerRef.current?.abort();
    foregroundControllerRef.current = undefined;
    backgroundControllerRef.current?.abort();
    foregroundRef.current = false;
    setExpanded(new Set());
    setState({ kind: 'cancelled' });
  }

  function toggle(key: string) {
    setExpanded(previous => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  const closed = closedReason !== null;
  const data = state.kind === 'ready' ? state.data : undefined;
  const coverageText = data?.coverage === 'partial' ? '部分覆盖' : data?.coverage === 'unknown' ? '覆盖未知' : '完整';

  return (
    <>
      <form onSubmit={read} aria-label="需求时间轴查询">
        <fieldset className="scope-fieldset" disabled={closed}>
          <legend>查看范围</legend>
          <label className="scope-option">
            <input
              type="radio"
              name="scope"
              value="active"
              checked={scope === 'active'}
              onChange={() => setScope('active')}
            />
            <span>进行中（默认）</span>
          </label>
          <label className="scope-option">
            <input
              type="radio"
              name="scope"
              value="completed"
              checked={scope === 'completed'}
              onChange={() => setScope('completed')}
            />
            <span>已完成（主动查询）</span>
          </label>
        </fieldset>
        <label className="field">
          <span>需求编号</span>
          <input
            name="requirementId"
            placeholder="留空查看当前范围内获准需求"
            autoComplete="off"
            disabled={closed}
            value={requirementInput}
            onChange={event => setRequirementInput(event.target.value)}
          />
        </label>
        <div className="actions">
          <button type="submit" disabled={closed}>读取需求</button>
          <button type="button" onClick={cancel} disabled={closed || state.kind !== 'loading'}>取消查询</button>
        </div>
      </form>
      <div className="results">
        <p role="status">{statusText[state.kind]}</p>
        {closedReason === 'revoked' && (
          <p role="alert" className="revoked-note">访问已撤销，已立即清除受限内容（含已展开的改期依据）。</p>
        )}
        {state.kind === 'ready' && data && (
          <>
            {data.coverage === 'complete' ? (
              <p className="coverage">覆盖：完整 · 业务时区：{data.businessTimeZone}</p>
            ) : (
              <p className="coverage-banner" role="note">
                覆盖不完整（{coverageText}，{data.limitations.join('、') || '无限制码'}）：以下是已获准可见的
                {data.scope === 'completed' ? '已完成' : data.scope === 'requirement' ? '指定' : '进行中'}需求，
                不代表其余事项不存在，也不能据此认定某个范围为空。
              </p>
            )}
            {data.items.length > 0 ? (
              <ul aria-label="获准需求" className="timeline-list">
                {data.items.map(item => (
                  <RequirementCard
                    key={item.id}
                    item={item}
                    timeZone={data.businessTimeZone}
                    expanded={expanded}
                    onToggle={toggle}
                    toggleRefs={toggleRefs}
                    originalRefs={originalRefs}
                  />
                ))}
              </ul>
            ) : data.coverage === 'complete' ? (
              <p className="empty">
                {data.scope === 'completed' ? '没有可见的已完成需求' : '没有可见的进行中需求'}
              </p>
            ) : (
              <p className="empty partial-note">
                覆盖不完整（{coverageText}）：无法断定没有
                {data.scope === 'completed' ? '已完成' : data.scope === 'requirement' ? '指定' : '进行中'}需求，未显示结果不代表空集。
              </p>
            )}
          </>
        )}
      </div>
    </>
  );
}

function App() {
  const [subject, setSubject] = useState<Subject>('A');
  return (
    <main>
      <header>
        <h1>WorkNerve 浏览器验收</h1>
        <p>需求时间轴：按需求查看生命周期节点、下一节点、改期与获准依据（合成数据）。</p>
      </header>
      <section aria-label="合成需求时间轴">
        <label className="field">
          <span>合成身份</span>
          <select value={subject} onChange={event => setSubject(event.target.value === 'B' ? 'B' : 'A')}>
            <option value="A">用户 A</option>
            <option value="B">用户 B</option>
          </select>
        </label>
        <RequirementTimeline key={subject} subject={subject} />
      </section>
      <button className="close" type="button" onClick={() => { void fetch('/fixture/close', { method: 'POST' }); }}>
        关闭合成数据源
      </button>
    </main>
  );
}

const container = document.getElementById('root');
if (container) createRoot(container).render(<App />);
