import { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type {
  MarkSeenCommand,
  PersonalObservationEventView,
  PersonalObservationProjection,
  RiskQueryResult,
  SeenReceiptView,
  TimelineRequirementView,
  ViewQueryResult,
  WorkbenchTimelineResult
} from '@worknerve/contracts/view';
import { formatBusinessZonedTime } from '@worknerve/dsh-plugin/client';
import './style.css';

type Subject = 'A' | 'B';
type OkTimeline = Extract<WorkbenchTimelineResult, { status: 'ok' }>;
type OkRisk = Extract<RiskQueryResult, { status: 'ok' }>;
type QueryKind = 'timeline-active' | 'timeline-detail' | 'observations' | 'risk';
type ViewState =
  | { kind: 'idle' | 'loading' | 'unavailable' }
  | { kind: 'ready'; timeline: OkTimeline; observations: PersonalObservationProjection };
type RiskState = { kind: 'idle' | 'unavailable' } | { kind: 'ready'; data: OkRisk };
type ReceiptState = { receipt: SeenReceiptView; replayed: boolean; source: string };
type Pending = { command: MarkSeenCommand; label: string };
type RiskPanelProps = { state: RiskState; testId: string };

function isOkTimeline(result: ViewQueryResult): result is OkTimeline {
  return result.status === 'ok' && 'items' in result && 'businessTimeZone' in result;
}
function isOkRisk(result: ViewQueryResult): result is OkRisk {
  return result.status === 'ok' && 'risks' in result && 'notificationCandidates' in result;
}
function isOkObservations(result: ViewQueryResult): result is PersonalObservationProjection {
  return result.status === 'ok' && 'viewToken' in result && 'events' in result;
}
async function query(subject: Subject, kind: QueryKind): Promise<ViewQueryResult> {
  const params = new URLSearchParams({ subject, kind });
  try {
    const response = await fetch('/fixture/personal/query?' + params);
    if (!response.ok) return { status: 'unavailable' };
    return await response.json() as ViewQueryResult;
  } catch {
    return { status: 'unavailable' };
  }
}

function eventOccurrence(event: PersonalObservationEventView, timeZone: string): string {
  return event.occurredAt ? formatBusinessZonedTime(event.occurredAt, timeZone) : '时间未知（来源未提供，不推断）';
}

function EventRow({
  event, timeZone, seenLabel, onConfirm, busy
}: {
  event: PersonalObservationEventView;
  timeZone: string;
  seenLabel: string;
  onConfirm: (event: PersonalObservationEventView) => void;
  busy: boolean;
}) {
  return (
    <li
      className={'obs-event ' + (event.seen ? 'seen' : 'unseen')}
      data-event={event.eventId}
      data-seen={event.seen ? 'true' : 'false'}
    >
      <div className="obs-event-head">
        <span className="id">{event.eventId}</span>
        <span className={'badge ' + (event.seen ? 'seen' : 'unread')}>{event.seen ? '已查看' : '未读'}</span>
      </div>
      <p>
        <time dateTime={event.prior}>{event.prior}</time>
        <span aria-hidden="true"> → </span>
        <time dateTime={event.next}>{event.next}</time>
      </p>
      <p className="evidence-meta">发生时间（{timeZone}）：{eventOccurrence(event, timeZone)}</p>
      <p className="evidence-meta">展示证据版本：<code>{event.evidenceVersion}</code></p>
      {event.seen ? (
        <p className="seen-note">{seenLabel}{event.seenAt ? '：' + formatBusinessZonedTime(event.seenAt, timeZone) : ''}</p>
      ) : (
        <button type="button" disabled={busy} onClick={() => onConfirm(event)}>标记已查看</button>
      )}
    </li>
  );
}

function RiskPanel({ state, testId }: RiskPanelProps) {
  return (
    <section aria-label="持续风险（独立于已读）" data-testid={testId} className="risk-panel">
      <h3>持续风险（独立于已读）</h3>
      {state.kind !== 'ready' ? (
        <p>{state.kind === 'unavailable' ? '风险不可用' : '尚未读取风险'}</p>
      ) : state.data.risks.length === 0 ? (
        <p>当前没有已评估风险（不代表全局无风险）。</p>
      ) : (
        <>
          {state.data.risks.map(risk => (
            <article key={risk.observationId} data-risk-target={risk.targetId} className="risk-item">
              <p>
                <strong>{risk.targetId}</strong>
                <span className="sep"> · </span>
                真值 <span data-risk-truth>{risk.signal.truth}</span>
                <span className="sep"> · </span>
                episode <span data-risk-episode>{risk.episode.status}</span>
                <span className="sep"> · </span>
                资格 <span data-risk-eligibility>{risk.attention.eligibility}</span>
                <span className="sep"> · </span>
                优先级 {risk.attention.priority}
              </p>
              <p className="evidence-meta">
                原因 {risk.signal.reasonCode} · 持续起点 {risk.episode.startedAt} · 评估时间 {risk.signal.evaluatedAt}
              </p>
            </article>
          ))}
          <div data-testid="risk-candidates" className="risk-candidates">
            <strong>新待办候选（持续风险提醒，尚未处理）：{state.data.notificationCandidates.length}</strong>
            {state.data.notificationCandidates.map(candidate => (
              <p key={candidate.intentKey} data-intent={candidate.intentKey}>
                {candidate.targetId} · {candidate.status} · {candidate.reasonCode} · 触发 {candidate.trigger}
              </p>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function RequirementTitle({ item }: { item: TimelineRequirementView }) {
  return (
    <>
      <span className="id">{item.id}</span>
      <strong>{item.title}</strong>
      <span className="plan-label">当前计划 {item.schedule.current}</span>
    </>
  );
}

function SeenWorkbench({ subject }: { subject: Subject }) {
  const [listState, setListState] = useState<ViewState>({ kind: 'idle' });
  const [detailState, setDetailState] = useState<ViewState>({ kind: 'idle' });
  const [riskState, setRiskState] = useState<RiskState>({ kind: 'idle' });
  const [closedReason, setClosedReason] = useState<'revoked' | 'closed' | null>(null);
  const [frameCount, setFrameCount] = useState(0);
  const [listExpanded, setListExpanded] = useState(true);
  const [receipt, setReceipt] = useState<ReceiptState | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [commandMessage, setCommandMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const closedRef = useRef<'revoked' | 'closed' | null>(null);
  closedRef.current = closedReason;
  const refreshRef = useRef<() => Promise<void>>(async () => {});
  const listLoadedRef = useRef(false);
  const detailLoadedRef = useRef(false);
  const riskLoadedRef = useRef(false);
  listLoadedRef.current = listState.kind !== 'idle';
  detailLoadedRef.current = detailState.kind !== 'idle';
  riskLoadedRef.current = riskState.kind !== 'idle';

  function applyRefusal(): void {
    if (closedRef.current) return;
    const next = 'revoked' as const;
    closedRef.current = next;
    setClosedReason(next);
    setListState({ kind: 'unavailable' });
    setDetailState({ kind: 'unavailable' });
    setRiskState({ kind: 'unavailable' });
    setPending(null);
    setReceipt(null);
    setCommandMessage('访问已撤销：旧视图令牌与待处理命令均已失效，受限内容已清除。');
  }

  async function loadRisk() {
    if (closedRef.current) return;
    const result = await query(subject, 'risk');
    if (closedRef.current) return;
    setRiskState(isOkRisk(result) ? { kind: 'ready', data: result } : { kind: 'unavailable' });
  }

  async function loadList(explicit: boolean) {
    if (closedRef.current) return;
    if (explicit) setListState({ kind: 'loading' });
    const [timeline, observations] = await Promise.all([
      query(subject, 'timeline-active'),
      query(subject, 'observations')
    ]);
    if (closedRef.current) return;
    if (isOkTimeline(timeline) && isOkObservations(observations)) {
      setListState({ kind: 'ready', timeline, observations });
    } else {
      setListState({ kind: 'unavailable' });
    }
  }

  async function loadDetail(explicit: boolean) {
    if (closedRef.current) return;
    if (explicit) setDetailState({ kind: 'loading' });
    const [timeline, observations] = await Promise.all([
      query(subject, 'timeline-detail'),
      query(subject, 'observations')
    ]);
    if (closedRef.current) return;
    if (isOkTimeline(timeline) && isOkObservations(observations)) {
      setDetailState({ kind: 'ready', timeline, observations });
    } else {
      setDetailState({ kind: 'unavailable' });
    }
  }

  async function refreshAll() {
    if (closedRef.current) return;
    await Promise.all([
      listLoadedRef.current ? loadList(false) : Promise.resolve(),
      detailLoadedRef.current ? loadDetail(false) : Promise.resolve(),
      riskLoadedRef.current ? loadRisk() : Promise.resolve()
    ]);
  }
  refreshRef.current = refreshAll;

  useEffect(() => {
    const source = new EventSource('/fixture/personal/events?subject=' + subject);
    const onChanged = () => {
      // Receiving an invalidation frame only refreshes authorized reads; it is
      // never an explicit seen command and never changes personal records.
      if (closedRef.current) return;
      setFrameCount(count => count + 1);
      void refreshRef.current();
    };
    const onRevoked = () => applyRefusal();
    const onClosed = () => {
      if (closedRef.current) return;
      closedRef.current = 'closed';
      setClosedReason('closed');
      setListState({ kind: 'unavailable' });
      setDetailState({ kind: 'unavailable' });
      setRiskState({ kind: 'unavailable' });
    };
    source.addEventListener('changed', onChanged);
    source.addEventListener('revoked', onRevoked);
    source.addEventListener('closed', onClosed);
    return () => {
      source.removeEventListener('changed', onChanged);
      source.removeEventListener('revoked', onRevoked);
      source.removeEventListener('closed', onClosed);
      source.close();
    };
  }, [subject]);

  async function readListView() {
    setCommandMessage('');
    await Promise.all([loadList(true), loadRisk()]);
  }
  async function readDetailView() {
    setCommandMessage('');
    await Promise.all([loadDetail(true), loadList(false), loadRisk()]);
  }

  function buildCommand(event: PersonalObservationEventView, view: ViewState): MarkSeenCommand | undefined {
    if (view.kind !== 'ready') return undefined;
    const observations = view.observations;
    return {
      subject,
      command: 'seen-ui-' + subject + '-' + crypto.randomUUID(),
      digest: 'seen-ui-digest:v1:' + [subject, 'R-101', event.eventId, event.evidenceVersion, String(observations.authGeneration)].join('|'),
      handle: observations.viewToken,
      requirementId: 'R-101',
      observationId: event.eventId,
      evidenceVersion: event.evidenceVersion,
      at: new Date().toISOString()
    };
  }

  async function submitCommand(command: MarkSeenCommand, label: string) {
    if (closedRef.current) return;
    setBusy(true);
    setCommandMessage('');
    try {
      const response = await fetch('/fixture/personal/seen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(command)
      });
      if (!response.ok) throw new Error('http ' + response.status);
      const result = await response.json() as {
        status: string;
        replayed?: boolean;
        receipt?: SeenReceiptView;
      };
      if (closedRef.current) return;
      if ((result.status === 'ok' || result.status === 'already-seen') && result.receipt) {
        setReceipt({
          receipt: result.receipt,
          replayed: result.status === 'ok' ? result.replayed === true : false,
          source: result.status === 'already-seen' ? '已确认事件：返回原回执，未重复确认' : label
        });
        setPending(null);
        setCommandMessage(result.status === 'already-seen'
          ? '该事件已有确认：返回原回执，未新建已读记录'
          : result.replayed === true
            ? '按同一命令重放：返回原回执，未重复确认'
            : '显式查看已确认并持久保存');
        await refreshRef.current();
        if (riskLoadedRef.current) await loadRisk();
      } else {
        setPending(null);
        setCommandMessage('提交被拒绝：' + result.status);
        await refreshRef.current();
      }
    } catch {
      // The outcome is unknown: keep the exact command so the user can look up
      // its receipt or retry the same idempotent command.
      setPending({ command, label: '重试同一命令' });
      setCommandMessage('响应丢失：结果未知。请按同一命令查回执，或重试同一命令（相同 command 与 digest）。');
    } finally {
      setBusy(false);
    }
  }

  async function confirmFrom(viewName: 'list' | 'detail', event: PersonalObservationEventView) {
    const view = viewName === 'list' ? listState : detailState;
    const command = buildCommand(event, view);
    if (!command) return;
    setPending({ command, label: '直接确认' });
    await submitCommand(command, '直接确认（' + (viewName === 'list' ? '列表' : '详情') + '）');
  }

  async function retryPending() {
    if (!pending) return;
    await submitCommand(pending.command, pending.label);
  }

  async function lookupReceipt() {
    if (!pending) return;
    setBusy(true);
    try {
      const params = new URLSearchParams({
        subject: pending.command.subject,
        command: pending.command.command
      });
      const response = await fetch('/fixture/personal/receipt?' + params);
      const result = await response.json() as { status: string; receipt?: SeenReceiptView };
      if (closedRef.current) return;
      if (result.status === 'ok' && result.receipt) {
        setReceipt({ receipt: result.receipt, replayed: true, source: '按同一命令查回执' });
        setPending(null);
        setCommandMessage('按原命令查到持久回执：未重复确认');
        await refreshRef.current();
        if (riskLoadedRef.current) await loadRisk();
      } else if (result.status === 'not-found') {
        setCommandMessage('未找到回执：可重试同一命令（相同 command 与 digest）');
      } else {
        setCommandMessage('回执不可用：' + result.status);
      }
    } catch {
      setCommandMessage('回执查询失败：结果仍未知');
    } finally {
      setBusy(false);
    }
  }

  const closed = closedReason !== null;
  const listData = listState.kind === 'ready' ? listState : undefined;
  const detailData = detailState.kind === 'ready' ? detailState : undefined;
  const listItem = listData?.timeline.items.find(item => item.id === 'R-101');
  const detailItem = detailData?.timeline.items[0];
  const listFollowUps = listData?.observations.events.filter(event => !event.seen) ?? [];
  const detailFollowUps = detailData?.observations.events.filter(event => !event.seen) ?? [];

  return (
    <>
      <section aria-label="个人已读与持续风险" data-testid="seen-workbench">
        <div className="actions">
          <button type="button" data-testid="read-list" disabled={closed} onClick={() => { void readListView(); }}>读取列表视图</button>
          <button type="button" data-testid="read-detail" disabled={closed} onClick={() => { void readDetailView(); }}>读取详情视图</button>
        </div>
        <p role="status" data-testid="frame-status">
          收到后台失效帧 {frameCount} 次（仅刷新授权视图，不标记已读）
        </p>
        {closedReason === 'revoked' && (
          <p role="alert" data-testid="revoked-alert" className="revoked-note">
            访问已撤销：旧视图令牌与待处理命令均已失效，受限内容已清除。重新授权后须打开新基线并显式查看。
          </p>
        )}
        {closedReason === 'closed' && (
          <p role="alert" className="revoked-note">数据源已关闭，受限内容已清除。</p>
        )}
      </section>

      <section aria-label="命令回执" data-testid="receipt-panel" className="receipt-panel">
        <h2>命令回执（个人观察）</h2>
        <p data-testid="command-message">{commandMessage || '尚无显式查看命令'}</p>
        {pending && !closed && (
          <div data-testid="pending-command" className="pending-command">
            <p>
              待核实命令 <code data-testid="pending-id">{pending.command.command}</code>
              {' · '}事件 {pending.command.observationId}
              {' · '}展示版本 {pending.command.evidenceVersion}
            </p>
            <div className="actions">
              <button type="button" disabled={busy} onClick={() => { void lookupReceipt(); }}>按同一命令查回执</button>
              <button type="button" disabled={busy} onClick={() => { void retryPending(); }}>重试同一命令（同 digest）</button>
            </div>
          </div>
        )}
        {receipt && (
          <dl data-testid="receipt-view" className="receipt-view">
            <dt>状态</dt><dd data-testid="receipt-source">{receipt.source}{receipt.replayed ? ' · replayed' : ''}</dd>
            <dt>命令</dt><dd data-testid="receipt-command">{receipt.receipt.command}</dd>
            <dt>回执 ID</dt><dd data-testid="receipt-id">{receipt.receipt.receiptId}</dd>
            <dt>事件</dt><dd data-testid="receipt-event">{receipt.receipt.observationId}</dd>
            <dt>展示版本</dt><dd data-testid="receipt-version">{receipt.receipt.evidenceVersion}</dd>
            <dt>授权代次</dt><dd data-testid="receipt-generation">{receipt.receipt.authGeneration}</dd>
            <dt>查看时间</dt><dd data-testid="receipt-seen-at">{receipt.receipt.seenAt}</dd>
          </dl>
        )}
      </section>

      <section aria-label="需求列表视图" data-testid="list-view" className="view-panel">
        <h2>需求列表视图</h2>
        <p data-testid="list-status">{listState.kind === 'ready' ? '列表读取完成' : listState.kind === 'loading' ? '正在读取列表' : listState.kind === 'unavailable' ? '列表不可用' : '等待读取列表'}</p>
        {listData && (
          <>
            <p className="coverage">共 {listData.timeline.items.length} 项授权需求 · 未读事件 {listData.observations.unseenCount} / {listData.observations.events.length} · 授权代次 {listData.observations.authGeneration}</p>
            {listItem && (
              <article className="requirement-card" data-requirement={listItem.id}>
                <header className="requirement-head"><RequirementTitle item={listItem} /></header>
                <div className="events-block" data-testid="list-events">
                  <div className="events-head">
                    <h3>变更事件</h3>
                    <button
                      type="button"
                      data-testid="list-collapse-events"
                      aria-expanded={listExpanded}
                      onClick={() => setListExpanded(expanded => !expanded)}
                    >
                      {listExpanded ? '收起事件' : '展开事件'}（未读 {listData.observations.unseenCount} / 共 {listData.observations.events.length}）
                    </button>
                  </div>
                  {listExpanded && (
                    listData.observations.events.length > 0 ? (
                      <ul className="obs-events" aria-label="列表变更事件">
                        {listData.observations.events.map(event => (
                          <EventRow
                            key={event.eventId}
                            event={event}
                            timeZone={listData.timeline.businessTimeZone}
                            seenLabel="已查看"
                            onConfirm={target => { void confirmFrom('list', target); }}
                            busy={busy || closed}
                          />
                        ))}
                      </ul>
                    ) : <p>当前没有已提交的改期事件。</p>
                  )}
                </div>
                <div data-testid="list-followups" className="followups">
                  <strong>新待办（未读事件跟进）：{listFollowUps.length}</strong>
                  {listFollowUps.length > 0 ? (
                    <ul>
                      {listFollowUps.map(event => <li key={event.eventId}>{event.eventId}：{event.prior} → {event.next}</li>)}
                    </ul>
                  ) : <p>没有未读事件跟进。</p>}
                </div>
                <RiskPanel state={riskState} testId="list-risk" />
              </article>
            )}
          </>
        )}
      </section>

      <section aria-label="需求详情视图" data-testid="detail-view" className="view-panel">
        <h2>需求详情视图</h2>
        <p data-testid="detail-status">{detailState.kind === 'ready' ? '详情读取完成' : detailState.kind === 'loading' ? '正在读取详情' : detailState.kind === 'unavailable' ? '详情不可用' : '等待读取详情'}</p>
        {detailData && detailItem && (
          <>
            <article className="requirement-card" data-detail-requirement={detailItem.id}>
              <header className="requirement-head"><RequirementTitle item={detailItem} /></header>
              <p className="evidence-meta">原计划 {detailItem.schedule.original} · 当前计划 {detailItem.schedule.current} · 已改期 {detailItem.schedule.changes.length} 次</p>
              <p className="evidence-meta">
                下一节点：{detailItem.nextNode ? detailItem.nextNode.label + (detailItem.nextNode.plannedDate ? ' · ' + detailItem.nextNode.plannedDate : ' · 计划日期未知') : '来源未明确'}
              </p>
              <div className="events-block" data-testid="detail-events">
                <h3>事件（精确已读按事件与展示版本独立确认）</h3>
                {detailData.observations.events.length > 0 ? (
                  <ul className="obs-events" aria-label="详情变更事件">
                    {detailData.observations.events.map(event => (
                      <EventRow
                        key={event.eventId}
                        event={event}
                        timeZone={detailData.timeline.businessTimeZone}
                        seenLabel="已查看"
                        onConfirm={target => { void confirmFrom('detail', target); }}
                        busy={busy || closed}
                      />
                    ))}
                  </ul>
                ) : <p>当前没有已提交的改期事件。</p>}
              </div>
              <div data-testid="detail-followups" className="followups">
                <strong>新待办（未读事件跟进）：{detailFollowUps.length}</strong>
                {detailFollowUps.length > 0 ? (
                  <ul>
                    {detailFollowUps.map(event => <li key={event.eventId}>{event.eventId}：{event.prior} → {event.next}</li>)}
                  </ul>
                ) : <p>没有未读事件跟进。</p>}
              </div>
              <RiskPanel state={riskState} testId="detail-risk" />
            </article>
          </>
        )}
      </section>
    </>
  );
}

function App() {
  const [subject, setSubject] = useState<Subject>('A');
  return (
    <main>
      <header>
        <h1>WorkNerve 个人已读与持续风险（合成）</h1>
        <p>同一授权主体的需求列表与详情消费同一持久个人记录；仅在明确点击“标记已查看”时确认精确事件版本。风险独立保留。</p>
      </header>
      <label className="field">
        <span>合成身份</span>
        <select aria-label="合成身份" value={subject} onChange={event => setSubject(event.target.value === 'B' ? 'B' : 'A')}>
          <option value="A">用户 A</option>
          <option value="B">用户 B</option>
        </select>
      </label>
      <SeenWorkbench key={subject} subject={subject} />
    </main>
  );
}

const container = document.getElementById('root');
if (container) createRoot(container).render(<App />);
