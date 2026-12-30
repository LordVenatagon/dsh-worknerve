import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { ViewSpecV2 } from '@worknerve/contracts/kernel';

/**
 * Layer 4 Track B — Jewel-Like 36px Apple Liquid Glass Bottom Pill.
 * Unified entry for live filtering, anchored layout commands, local fact Q&A,
 * and Decision A5 explicit promotion into a native DSH sidebar session (ZERO pre-promote pollution).
 */

export type FactQueryResult = string | Readonly<{ text: string; topEntityId?: string | null }>;

export type BottomCapsuleProps = Readonly<{
  dshCtx?: any; viewSpec: ViewSpecV2; canUndoView: boolean; selectedEntityId: string | null; lastTakeaway: string | null;
  inLeafView?: boolean; activeLeafTitle?: string | null; onExitLeaf?: () => void;
  onSelectMatchedEntity?: (entityId: string) => void;
  onApplyViewSpec: (patch: Partial<ViewSpecV2>) => void; onUndoView: () => void; onJumpToday: () => void;
  onQueryFacts: (query: string) => Promise<FactQueryResult>;
  onPromoteSession: (sessionId: string, entityId?: string | null) => Promise<void>;
  onLatchSession?: (sessionId: string, entityId: string) => Promise<boolean> | void;
  onSetTakeaway: (text: string | null) => void; onLiveSearch?: (q: string) => void;
  onFocusStateChange?: (focused: boolean) => void;
  inputRef?: React.RefObject<HTMLInputElement | null>; clearSignal?: number;
}>;

type LocalLayoutIntent = Readonly<{ patch?: Partial<ViewSpecV2>; jumpToday?: boolean; takeaway: string }>;
type TakeawayKind = 'spatial' | 'qa';

const COMMAND_PREFIX_RE = /^(?:按|只看|回到|清除|重置|查看|发版|切到|切换|切至|日视图|周视图|月视图|季视图|自由地图|取消分组|恢复地图|平铺视图|业务地图)/;
const QUESTION_GUARD_RE = /(?:[？?]\s*$|^(?:为什么|为何|怎么|哪些|什么|多少|是否|有没有|请问|帮我|告诉我))/;
const NL_QUESTION_RE = /[？?]|(?:为什么|为何|怎么|哪些|什么|多少|分析|原因|对比|阻塞|延期|排期|帮我|告诉我|总结|进展)/;
const SPATIAL_WHISPER_MS = 4500;

function clampTakeawayLines(raw: string, maxLines = 2): string {
  return raw.split(/\r?\n/).map(line => line.trim()).filter(Boolean).slice(0, maxLines).join('\n');
}

function extractSessionId(created: any): string | null {
  if (typeof created === 'string' && created.trim()) return created.trim();
  const id = created && typeof created === 'object' ? (created.id ?? created.sessionId) : null;
  return typeof id === 'string' && id.trim() ? id.trim() : null;
}

export function parseLocalLayoutIntent(query: string): LocalLayoutIntent | null {
  const q = query.trim();
  if (!q || QUESTION_GUARD_RE.test(q)) return null;
  if (/^(?:自由地图|取消分组|恢复地图|平铺视图|业务地图)$/.test(q)) return { patch: { groupBy: 'flat', reason: q }, takeaway: '已恢复自由业务地图' };
  if (/^(?:按协作人|按负责人|按人)(?:分组|重排|排布|排序)?$/.test(q)) return { patch: { groupBy: 'owner', reason: q }, takeaway: '已按协作人重排' };
  if (/^(?:按风险)(?:紧迫度)?(?:分组|重排|排布|排序)?$/.test(q)) return { patch: { groupBy: 'risk', reason: q }, takeaway: '已按风险维度重排' };
  if (/^(?:按业务空间|按空间)(?:分组|重排|排布|排序)?$/.test(q)) return { patch: { groupBy: 'space', reason: q }, takeaway: '已按业务空间重排' };
  if (/^(?:按交付批次|按发版|按发版列车|发版列车)(?:分组|重排|排布|排序)?$/.test(q)) return { patch: { groupBy: 'release-train', reason: q }, takeaway: '已按交付批次重排' };
  if (/^(?:只看异常|只看痛点|只看偏离)$/.test(q)) return { patch: { filterEpistemic: ['drifted', 'blind'], reason: q }, takeaway: '仅显示异常与待核查事项' };
  if (/^(?:只看需求)$/.test(q)) return { patch: { filterWorkModes: ['requirement'], reason: q }, takeaway: '仅显示需求事项' };
  if (/^(?:只看故障|只看待办|只看缺陷)$/.test(q)) return { patch: { filterWorkModes: ['incident-or-todo'], reason: q }, takeaway: '仅显示故障与待办事项' };
  if (/^(?:只看技术债)$/.test(q)) return { patch: { filterWorkModes: ['tech-debt'], reason: q }, takeaway: '仅显示技术债事项' };
  if (/^(?:(?:切到|切换|切至|转到)?日视图|缩放(?:到|至)?日)$/.test(q)) return { patch: { zoomPreset: 'day', reason: q }, takeaway: '已切换至日视图' };
  if (/^(?:(?:切到|切换|切至|转到)?周视图|缩放(?:到|至)?周)$/.test(q)) return { patch: { zoomPreset: 'week', reason: q }, takeaway: '已切换至周视图' };
  if (/^(?:(?:切到|切换|切至|转到)?月视图|缩放(?:到|至)?月)$/.test(q)) return { patch: { zoomPreset: 'month', reason: q }, takeaway: '已切换至月视图' };
  if (/^(?:(?:切到|切换|切至|转到)?季视图|缩放(?:到|至)?季)$/.test(q)) return { patch: { zoomPreset: 'quarter', reason: q }, takeaway: '已切换至季视图' };
  if (/^(?:清除筛选|查看全部|重置筛选|恢复全部)$/.test(q)) return { patch: { filterWorkModes: [], filterEpistemic: [], searchQuery: '', reason: q }, takeaway: '已清除筛选，显示全部事项' };
  if (/^(?:回到今天|定位今天|跳到今天)$/.test(q)) return { jumpToday: true, takeaway: '已定位至今日基线' };
  return null;
}

async function createPromotedDshSession(dshCtx: any): Promise<{
  sessionId: string; isNative: boolean;
  prompt?: (text: string, mode?: 'queue' | 'send') => Promise<unknown> | unknown;
  release?: () => void;
}> {
  const api = dshCtx?.sessions;
  if (api && typeof api.create === 'function') {
    const created = await api.create();
    const sessionId = extractSessionId(created);
    if (sessionId) {
      const isStr = typeof created === 'string';
      const ret = !isStr && typeof created?.retain === 'function'
        ? created.retain('worknerve-capsule')
        : typeof api.retain === 'function' ? api.retain(sessionId, { source: 'worknerve-capsule' }) : undefined;
      const prompt = !isStr && typeof created?.prompt === 'function'
        ? (text: string, mode: 'queue' | 'send' = 'queue') => created.prompt(text, mode)
        : ret?.ready
          ? async (text: string, mode: 'queue' | 'send' = 'queue') => (await ret.ready).session?.prompt?.([{ type: 'text', text }], mode)
          : typeof api.prompt === 'function' ? (text: string, mode: 'queue' | 'send' = 'queue') => api.prompt(sessionId, text, mode) : undefined;
      const release = typeof ret?.release === 'function' ? () => ret.release() : typeof ret === 'function' ? ret : undefined;
      return { sessionId, isNative: true, prompt, release };
    }
  }
  return { sessionId: `wn-standalone-${Date.now().toString(36)}`, isNative: false };
}

export const BottomCapsule = React.memo(function BottomCapsule(props: BottomCapsuleProps): React.ReactElement {
  const {
    dshCtx, viewSpec, canUndoView, selectedEntityId, lastTakeaway,
    inLeafView = false, activeLeafTitle, onExitLeaf, onSelectMatchedEntity,
    onApplyViewSpec, onUndoView, onJumpToday, onQueryFacts, onPromoteSession,
    onLatchSession, onSetTakeaway, onLiveSearch, onFocusStateChange, inputRef, clearSignal
  } = props;

  const [inputValue, setInputValue] = useState(''), [busy, setBusy] = useState(false), [promoting, setPromoting] = useState(false);
  const [focused, setFocused] = useState(false), [hovered, setHovered] = useState(false);
  const [takeawayKind, setTakeawayKind] = useState<TakeawayKind>('qa'), [spatialTick, setSpatialTick] = useState(0);
  const localInputRef = useRef<HTMLInputElement | null>(null), prevClearSignal = useRef(clearSignal);
  const lastQueryRef = useRef<string | null>(null), lastMatchedEntityIdRef = useRef<string | null>(null);

  useEffect(() => { onFocusStateChange?.(focused); }, [focused, onFocusStateChange]);
  useEffect(() => {
    if (clearSignal !== undefined && clearSignal !== prevClearSignal.current) { prevClearSignal.current = clearSignal; setInputValue(''); }
  }, [clearSignal]);
  useEffect(() => {
    if (takeawayKind !== 'spatial' || !lastTakeaway || hovered || focused) return;
    const timer = setTimeout(() => { onSetTakeaway(null); }, SPATIAL_WHISPER_MS);
    return () => clearTimeout(timer);
  }, [takeawayKind, lastTakeaway, spatialTick, hovered, focused, onSetTakeaway]);

  const setMergedInputRef = useCallback((node: HTMLInputElement | null) => {
    localInputRef.current = node;
    if (inputRef && 'current' in inputRef) (inputRef as React.MutableRefObject<HTMLInputElement | null>).current = node;
  }, [inputRef]);

  const runSpatial = useCallback((action: () => void, confirmation: string) => {
    action(); setTakeawayKind('spatial'); setSpatialTick(t => t + 1);
    onSetTakeaway(clampTakeawayLines(confirmation, 1)); setFocused(false); localInputRef.current?.blur();
  }, [onSetTakeaway]);

  const handleInputChange = useCallback((next: string) => {
    setInputValue(next);
    if (inLeafView || !onLiveSearch) return;
    const trimmed = next.trim();
    onLiveSearch(!trimmed || COMMAND_PREFIX_RE.test(trimmed) || NL_QUESTION_RE.test(trimmed) || trimmed.length > 24 ? '' : trimmed);
  }, [inLeafView, onLiveSearch]);

  const handleClearInput = useCallback(() => {
    setInputValue('');
    if (!inLeafView) onLiveSearch?.('');
    localInputRef.current?.focus();
  }, [inLeafView, onLiveSearch]);

  const handleSubmit = useCallback(async (event?: React.FormEvent) => {
    event?.preventDefault();
    const query = inputValue.trim();
    if (!query || busy) return;
    setInputValue('');
    if (!inLeafView) onLiveSearch?.('');
    if (inLeafView) {
      if (/^(?:返回总览|返回时间轴|退出详情)/.test(query) && onExitLeaf) {
        runSpatial(onExitLeaf, '已返回总览时间轴');
        return;
      }
    } else {
      const intent = parseLocalLayoutIntent(query);
      if (intent) {
        runSpatial(() => { if (intent.jumpToday) onJumpToday(); if (intent.patch) onApplyViewSpec(intent.patch); }, intent.takeaway);
        return;
      }
    }
    setTakeawayKind('qa'); setBusy(true);
    try {
      const raw = await onQueryFacts(query);
      const text = typeof raw === 'string' ? raw : raw.text;
      const topEntityId = typeof raw === 'string' ? null : (raw.topEntityId ?? null);
      lastQueryRef.current = query;
      lastMatchedEntityIdRef.current = topEntityId;
      if (topEntityId && !inLeafView) onSelectMatchedEntity?.(topEntityId);
      onSetTakeaway(clampTakeawayLines(text || `已处理查询：${query}`, 2));
    } catch (err) {
      onSetTakeaway(clampTakeawayLines(`查询失败：${err instanceof Error ? err.message : String(err)}`, 2));
    } finally { setBusy(false); }
  }, [busy, inLeafView, inputValue, onApplyViewSpec, onExitLeaf, onJumpToday, onLiveSearch, onQueryFacts, onSelectMatchedEntity, onSetTakeaway, runSpatial]);

  const handlePromote = useCallback(async () => {
    if (promoting) return;
    setPromoting(true);
    let releaseTemp: (() => void) | undefined;
    try {
      const targetEntityId = selectedEntityId ?? lastMatchedEntityIdRef.current;
      const queryText = lastQueryRef.current;
      const created = await createPromotedDshSession(dshCtx);
      releaseTemp = created.release;
      if (targetEntityId && onLatchSession) {
        await Promise.resolve(onLatchSession(created.sessionId, targetEntityId)).catch(() => {});
      }
      await onPromoteSession(created.sessionId, targetEntityId);
      if (created.prompt && queryText) {
        try { await Promise.resolve(created.prompt(queryText, 'queue')); } catch { /* non-fatal prompt enqueue */ }
      }
      if (created.isNative) {
        try {
          if (typeof dshCtx?.uiWorkspace?.openSession === 'function') await dshCtx.uiWorkspace.openSession(created.sessionId);
          else dshCtx?.sessions?.select?.(created.sessionId);
          dshCtx?.layout?.selectPanel?.(null);
        } catch { /* standalone mode */ }
      }
      lastQueryRef.current = null; lastMatchedEntityIdRef.current = null;
      onSetTakeaway(null);
    } catch (err) {
      setTakeawayKind('qa');
      onSetTakeaway(clampTakeawayLines(`转入原生会话失败：${err instanceof Error ? err.message : String(err)}`, 2));
    } finally {
      try { releaseTemp?.(); } catch { /* ignore */ }
      setPromoting(false);
    }
  }, [dshCtx, onLatchSession, onPromoteSession, onSetTakeaway, promoting, selectedEntityId]);

  const handleCopyLeafId = useCallback(() => {
    if (!selectedEntityId) return;
    try { void navigator?.clipboard?.writeText?.(selectedEntityId); } catch { /* ignore */ }
    runSpatial(() => {}, `已复制编号 ${selectedEntityId}`);
  }, [runSpatial, selectedEntityId]);

  const isAbnormalOnly = Boolean(viewSpec.filterEpistemic?.length) && viewSpec.filterEpistemic!.every(s => s === 'drifted' || s === 'blind' || s === 'unknown');
  const isSpatial = takeawayKind === 'spatial';
  const takeawayLines = lastTakeaway ? clampTakeawayLines(lastTakeaway, isSpatial ? 1 : 2) : null;
  const hasText = inputValue.trim().length > 0;
  const showSuggestions = focused && !busy && !hasText;
  const expanded = focused || Boolean(takeawayLines) || hasText;

  const actions = inLeafView
    ? [
        ...(onExitLeaf ? [{ id: 'exit-leaf', testId: 'wn-chip-exit-leaf', label: '返回总览时间轴', active: false, onClick: () => runSpatial(onExitLeaf, '已返回总览时间轴') }] : []),
        ...(selectedEntityId ? [{ id: 'copy-id', testId: 'wn-chip-copy-id', label: '复制当前编号', active: false, onClick: handleCopyLeafId }] : [])
      ]
    : [
        { id: 'risk', testId: 'wn-chip-group-risk', label: '按风险分组', active: viewSpec.groupBy === 'risk', onClick: () => runSpatial(() => onApplyViewSpec({ groupBy: 'risk', reason: '按风险分组' }), '已按风险维度重排') },
        { id: 'abn', testId: 'wn-chip-only-abnormal', label: '只看异常', active: isAbnormalOnly, onClick: () => runSpatial(() => onApplyViewSpec(isAbnormalOnly ? { filterEpistemic: [], reason: '恢复全部状态' } : { filterEpistemic: ['drifted', 'blind'], reason: '只看异常' }), isAbnormalOnly ? '已恢复全部事项' : '仅显示异常与待核查事项') },
        { id: 'train', testId: 'wn-chip-group-train', label: '按交付批次', active: viewSpec.groupBy === 'release-train', onClick: () => runSpatial(() => onApplyViewSpec({ groupBy: 'release-train', reason: '按交付批次' }), '已按交付批次重排') },
        { id: 'today', testId: 'wn-chip-jump-today', label: '回到今天', active: false, onClick: () => runSpatial(onJumpToday, '已定位至今日基线') }
      ];

  return (
    <section
      className="wn-bottom-capsule-wrap" data-testid="wn-bottom-capsule" aria-label="WorkNerve 底部智能胶囊"
      onFocus={() => setFocused(true)} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false); }}
      style={{ position: 'absolute', left: 16, right: 16, bottom: 16, zIndex: 30, display: 'flex', justifyContent: 'center', pointerEvents: 'none' }}
    >
      <div className="wn-island" data-expanded={expanded ? 'true' : 'false'} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)} style={{ pointerEvents: 'auto', width: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {takeawayLines && (
          <>
            <div className="wn-island-reveal" data-testid="wn-capsule-takeaway" data-takeaway-kind={takeawayKind} role="status" aria-live="polite" style={{ display: 'flex', alignItems: 'center', gap: isSpatial ? 6 : 8, padding: isSpatial ? '5px 10px 5px 13px' : '8px 12px 8px 14px', fontSize: isSpatial ? 12 : 12.5, lineHeight: isSpatial ? 1.35 : 1.4, color: 'var(--wn-text-primary, #111827)' }}>
              <div style={isSpatial
                ? { flex: 1, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: 'var(--wn-text-secondary, #526072)' }
                : { flex: 1, minWidth: 0, whiteSpace: 'pre-line', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', color: 'var(--wn-text-body, #334155)' }}>{takeawayLines}</div>
              {isSpatial && !inLeafView && canUndoView && (
                <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => runSpatial(onUndoView, '已撤销上一步布局变更')} style={{ border: 'none', background: 'transparent', padding: '1px 5px', borderRadius: 6, flexShrink: 0, color: 'var(--wn-accent, #0b7a6b)', fontSize: 11.5, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}>撤销</button>
              )}
              {!isSpatial && (
                <button type="button" data-testid="wn-promote-session" disabled={promoting} onMouseDown={e => e.preventDefault()} onClick={handlePromote} style={{ border: 'none', background: 'transparent', padding: '1px 4px', borderRadius: 6, flexShrink: 0, color: 'var(--wn-accent, #0b7a6b)', fontSize: 12, fontWeight: 600, cursor: promoting ? 'wait' : 'pointer', whiteSpace: 'nowrap' }}>{promoting ? '转入中…' : '转入 DSH 原生会话 ↗'}</button>
              )}
              <button type="button" aria-label="关闭摘要" onMouseDown={e => e.preventDefault()} onClick={() => onSetTakeaway(null)} style={{ width: 20, height: 20, flexShrink: 0, borderRadius: 999, border: 'none', background: 'transparent', color: 'var(--wn-text-muted, #94a3b8)', cursor: 'pointer', fontSize: 13.5, lineHeight: 1, display: 'inline-grid', placeItems: 'center' }}>×</button>
            </div>
            <div className="wn-island-divider" aria-hidden="true" />
          </>
        )}
        {showSuggestions && actions.length > 0 && (
          <>
            <div className="wn-island-reveal" style={{ minHeight: 30, boxSizing: 'border-box', display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap', padding: '2px 10px' }}>
              {actions.map(item => (
                <button key={item.id} type="button" className="wn-island-action" data-testid={item.testId} data-active={item.active ? 'true' : 'false'} aria-pressed={item.active} onMouseDown={e => e.preventDefault()} onClick={item.onClick}>{item.label}</button>
              ))}
              {!inLeafView && canUndoView && (
                <button type="button" className="wn-island-action" data-testid="wn-chip-undo-view" onMouseDown={e => e.preventDefault()} onClick={() => runSpatial(onUndoView, '已撤销上一步布局变更')} style={{ color: 'var(--wn-accent, #0b7a6b)' }}>撤销布局变更</button>
              )}
            </div>
            <div className="wn-island-divider" aria-hidden="true" />
          </>
        )}
        <form onSubmit={handleSubmit} style={{ height: 34, boxSizing: 'border-box', display: 'flex', alignItems: 'center', gap: 8, padding: '0 6px 0 13px' }}>
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" style={{ flexShrink: 0, color: 'var(--wn-accent, #0b7a6b)' }}>
            <path d="M8 1.2 9.7 6.3 14.8 8 9.7 9.7 8 14.8 6.3 9.7 1.2 8 6.3 6.3Z" fill="currentColor">
              {busy ? <animate attributeName="opacity" values="0.32;1;0.32" dur="1.15s" repeatCount="indefinite" /> : null}
            </path>
          </svg>
          <input
            ref={setMergedInputRef} type="text" data-testid="wn-capsule-input" value={inputValue} disabled={busy}
            onChange={e => handleInputChange(e.target.value)}
            onKeyDown={e => { if (e.key === 'Escape') { if (inputValue) { e.preventDefault(); handleClearInput(); } else { e.currentTarget.blur(); setFocused(false); } } }}
            placeholder={inLeafView ? (activeLeafTitle ? `针对「${activeLeafTitle}」提问…` : '针对当前事项提问…') : '问问工作台，或直接筛选…'}
            aria-label={inLeafView ? '针对当前事项提问' : '问问工作台，或直接筛选'}
            style={{ flex: 1, minWidth: 0, height: '100%', padding: 0, border: 'none', outline: 'none', background: 'transparent', color: 'var(--wn-text-primary, #111827)', fontSize: 13 }}
          />
          {hasText && !busy && (
            <button type="button" data-testid="wn-capsule-clear" aria-label="清除输入" onClick={handleClearInput} style={{ width: 20, height: 20, borderRadius: '50%', border: 'none', flexShrink: 0, background: 'transparent', color: 'var(--wn-text-muted, #94a3b8)', cursor: 'pointer', fontSize: 13.5, lineHeight: 1 }}>×</button>
          )}
          {hasText && (
            <button type="submit" className="wn-send-btn" data-testid="wn-capsule-submit" aria-label={busy ? '分析中' : '发送提问'} title={busy ? '分析中…' : '发送提问'} disabled={busy} style={{ width: 24, height: 24, borderRadius: '50%', border: 'none', flexShrink: 0, display: 'inline-grid', placeItems: 'center', fontSize: 12.5, fontWeight: 700, lineHeight: 1, background: 'var(--wn-accent-active, #0b7a6b)', color: 'var(--wn-accent-on, #ffffff)', cursor: busy ? 'wait' : 'pointer' }}>↑</button>
          )}
        </form>
      </div>
    </section>
  );
});
