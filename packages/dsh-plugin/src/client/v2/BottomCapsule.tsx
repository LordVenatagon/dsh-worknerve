import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { ViewSpecV2 } from '@worknerve/contracts/kernel';

/**
 * Layer 4 Track C: Apple Liquid-Glass Spotlight Bottom Capsule (Maintainer Decisions A1 + A5).
 * Single resting frosted pill (`max-width: 520px`, `44px`, `999px` radius), progressive-disclosure
 * suggestion pills on hover/focus, and quiet floating 1–3 line takeaway card with explicit promote.
 */

export type BottomCapsuleProps = Readonly<{
  dshCtx?: any;
  viewSpec: ViewSpecV2;
  canUndoView: boolean;
  selectedEntityId: string | null;
  lastTakeaway: string | null;
  onApplyViewSpec: (patch: Partial<ViewSpecV2>) => void;
  onUndoView: () => void;
  onJumpToday: () => void;
  onQueryFacts: (query: string) => Promise<string>;
  onPromoteSession: (sessionId: string, entityId?: string | null) => Promise<void>;
  onLatchSession?: (sessionId: string, entityId: string) => Promise<boolean> | void;
  onSetTakeaway: (text: string | null) => void;
}>;

type EphemeralSessionHandle = Readonly<{
  sessionId: string;
  prompt?: (text: string, mode?: 'queue' | 'send') => Promise<unknown> | unknown;
  release?: () => void;
}>;

type LocalLayoutIntent = Readonly<{ patch?: Partial<ViewSpecV2>; jumpToday?: boolean; takeaway: string }>;

function clampTakeawayLines(raw: string, maxLines = 3): string {
  return raw.split(/\r?\n/).map(line => line.trim()).filter(Boolean).slice(0, maxLines).join('\n');
}

function extractSessionId(created: any): string | null {
  if (typeof created === 'string' && created.trim()) return created.trim();
  const id = created && typeof created === 'object' ? (created.id ?? created.sessionId) : null;
  return typeof id === 'string' && id.trim() ? id.trim() : null;
}

export function parseLocalLayoutIntent(query: string): LocalLayoutIntent | null {
  const q = query.trim();
  if (!q) return null;
  if (/按负责人|按人/.test(q)) return { patch: { groupBy: 'owner', reason: q }, takeaway: '已按负责人维度重排工作台时间轴。' };
  if (/按风险/.test(q)) return { patch: { groupBy: 'risk', reason: q }, takeaway: '已按风险维度重排工作台时间轴。' };
  if (/按空间/.test(q)) return { patch: { groupBy: 'space', reason: q }, takeaway: '已按空间维度重排工作台时间轴。' };
  if (/按发版|发版列车/.test(q)) return { patch: { groupBy: 'release-train', reason: q }, takeaway: '已按发版列车维度重排工作台时间轴。' };
  if (/只看异常|只看痛点|只看偏离/.test(q)) return { patch: { filterEpistemic: ['drifted', 'blind'], reason: q }, takeaway: '已筛选仅显示偏离与盲区事项。' };
  if (/只看需求/.test(q)) return { patch: { filterWorkModes: ['requirement'], reason: q }, takeaway: '已筛选仅显示需求事项。' };
  if (/只看故障|只看待办|只看缺陷/.test(q)) return { patch: { filterWorkModes: ['incident-or-todo'], reason: q }, takeaway: '已筛选仅显示故障与待办事项。' };
  if (/只看技术债/.test(q)) return { patch: { filterWorkModes: ['tech-debt'], reason: q }, takeaway: '已筛选仅显示技术债事项。' };
  if (/清除筛选|查看全部|重置筛选/.test(q)) {
    return { patch: { filterWorkModes: [], filterEpistemic: [], searchQuery: '', reason: q }, takeaway: '已清除筛选条件，恢复显示全部事项。' };
  }
  if (/回到今天/.test(q)) return { jumpToday: true, takeaway: '时间轴视口已定位至今日基线。' };
  return null;
}

function extractPromptReply(res: unknown): string | null {
  if (typeof res === 'string' && res.trim()) return res.trim();
  if (res && typeof res === 'object') {
    const rec = res as Record<string, unknown>;
    for (const key of ['summary', 'reply', 'text', 'content', 'message']) {
      if (typeof rec[key] === 'string' && (rec[key] as string).trim()) return (rec[key] as string).trim();
    }
  }
  return null;
}

async function openEphemeralDshSession(dshCtx: any, _selectedEntityId: string | null): Promise<EphemeralSessionHandle> {
  const api = dshCtx?.sessions;
  if (api && typeof api.create === 'function') {
    try {
      const created = await api.create();
      const sessionId = extractSessionId(created) ?? `wn-capsule-${Date.now().toString(36)}`;
      if (typeof created === 'string') {
        const ref = typeof api.retain === 'function' ? api.retain(sessionId, { source: 'worknerve-capsule' }) : undefined;
        const prompt = ref?.ready
          ? async (text: string, mode: 'queue' | 'send' = 'queue') => (await ref.ready).session?.prompt?.([{ type: 'text', text }], mode)
          : typeof api.prompt === 'function' ? (text: string, mode: 'queue' | 'send' = 'queue') => api.prompt(sessionId, text, mode) : undefined;
        const release = typeof ref?.release === 'function' ? () => ref.release() : typeof ref === 'function' ? ref : undefined;
        return { sessionId, prompt, release };
      }
      const ret = typeof created?.retain === 'function'
        ? created.retain('worknerve-capsule')
        : typeof api.retain === 'function' ? api.retain(sessionId, { source: 'worknerve-capsule' }) : undefined;
      const prompt = typeof created?.prompt === 'function'
        ? (text: string, mode: 'queue' | 'send' = 'queue') => created.prompt(text, mode)
        : ret?.ready
          ? async (text: string, mode: 'queue' | 'send' = 'queue') => (await ret.ready).session?.prompt?.([{ type: 'text', text }], mode)
          : typeof api.prompt === 'function' ? (text: string, mode: 'queue' | 'send' = 'queue') => api.prompt(sessionId, text, mode) : undefined;
      const release = typeof ret?.release === 'function' ? () => ret.release() : typeof ret === 'function' ? ret : undefined;
      return { sessionId, prompt, release };
    } catch { /* fallback below */ }
  }
  return { sessionId: `wn-capsule-${Date.now().toString(36)}` };
}

function suggestionChipStyle(active: boolean, hovered: boolean): React.CSSProperties {
  return {
    display: 'inline-flex', alignItems: 'center', height: 24, padding: '0 10px', borderRadius: 999,
    fontSize: 11.5, fontWeight: active ? 600 : 500, cursor: 'pointer', whiteSpace: 'nowrap',
    background: active ? 'var(--wn-accent-soft, #e7f5f2)' : 'var(--wn-capsule-bg, rgba(255, 255, 255, 0.74))',
    border: active || hovered ? '1px solid var(--wn-accent-line, #a7d9cf)' : '1px solid var(--wn-capsule-border, rgba(15, 23, 42, 0.08))',
    color: active || hovered ? 'var(--wn-accent, #0b7a6b)' : 'var(--wn-text-secondary, #526072)',
    backdropFilter: 'var(--wn-capsule-blur, blur(24px) saturate(180%))',
    WebkitBackdropFilter: 'var(--wn-capsule-blur, blur(24px) saturate(180%))',
    boxShadow: 'var(--wn-capsule-highlight, inset 0 1px 0 rgba(255,255,255,0.78)), 0 2px 8px rgba(15, 23, 42, 0.05)'
  };
}

export function BottomCapsule(props: BottomCapsuleProps): React.ReactElement {
  const {
    dshCtx, viewSpec, canUndoView, selectedEntityId, lastTakeaway,
    onApplyViewSpec, onUndoView, onJumpToday, onQueryFacts, onPromoteSession, onLatchSession, onSetTakeaway
  } = props;

  const [inputValue, setInputValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [promoting, setPromoting] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [hoveredChip, setHoveredChip] = useState<string | null>(null);
  const [ephemeralSessionId, setEphemeralSessionId] = useState<string | null>(null);
  const handleRef = useRef<EphemeralSessionHandle | null>(null);

  useEffect(() => () => {
    try { handleRef.current?.release?.(); } catch { /* ignore */ }
    handleRef.current = null;
  }, []);

  const ensureEphemeralSession = useCallback(async (): Promise<EphemeralSessionHandle> => {
    if (handleRef.current) return handleRef.current;
    const created = await openEphemeralDshSession(dshCtx, selectedEntityId);
    handleRef.current = created;
    setEphemeralSessionId(created.sessionId);
    return created;
  }, [dshCtx, selectedEntityId]);

  const handleSubmit = useCallback(async (event?: React.FormEvent) => {
    event?.preventDefault();
    const query = inputValue.trim();
    if (!query || busy) return;
    setInputValue('');
    const intent = parseLocalLayoutIntent(query);
    if (intent) {
      if (intent.jumpToday) onJumpToday();
      if (intent.patch) onApplyViewSpec(intent.patch);
      onSetTakeaway(clampTakeawayLines(intent.takeaway, 3));
      return;
    }
    setBusy(true);
    try {
      const session = await ensureEphemeralSession();
      if (selectedEntityId && onLatchSession) await Promise.resolve(onLatchSession(session.sessionId, selectedEntityId)).catch(() => {});
      let liveReply: string | null = null;
      if (session.prompt) {
        try { liveReply = extractPromptReply(await Promise.resolve(session.prompt(query, 'queue'))); }
        catch { /* fall back to local fact query */ }
      }
      if (liveReply) onSetTakeaway(clampTakeawayLines(liveReply, 3));
      else onSetTakeaway(clampTakeawayLines((await onQueryFacts(query)) || `已处理查询：${query}`, 3));
    } catch (err) {
      onSetTakeaway(clampTakeawayLines(`查询失败：${err instanceof Error ? err.message : String(err)}`, 2));
    } finally {
      setBusy(false);
    }
  }, [busy, ensureEphemeralSession, inputValue, onApplyViewSpec, onJumpToday, onLatchSession, onQueryFacts, onSetTakeaway, selectedEntityId]);

  const handlePromote = useCallback(async () => {
    if (promoting) return;
    setPromoting(true);
    try {
      const session = await ensureEphemeralSession();
      await onPromoteSession(session.sessionId, selectedEntityId);
      try {
        if (typeof dshCtx?.uiWorkspace?.openSession === 'function') await dshCtx.uiWorkspace.openSession(session.sessionId);
        else dshCtx?.sessions?.select?.(session.sessionId);
        dshCtx?.layout?.selectPanel?.(null);
      } catch { /* standalone mode */ }
      try { handleRef.current?.release?.(); } catch { /* ignore */ }
      handleRef.current = null;
      setEphemeralSessionId(null);
    } catch (err) {
      onSetTakeaway(clampTakeawayLines(`转入原生会话失败：${err instanceof Error ? err.message : String(err)}`, 2));
    } finally {
      setPromoting(false);
    }
  }, [dshCtx, ensureEphemeralSession, onPromoteSession, onSetTakeaway, promoting, selectedEntityId]);

  const isAbnormalOnly =
    Boolean(viewSpec.filterEpistemic?.length) &&
    viewSpec.filterEpistemic!.every(state => state === 'drifted' || state === 'blind');
  const takeawayLines = lastTakeaway ? clampTakeawayLines(lastTakeaway, 3) : null;
  const hasText = inputValue.trim().length > 0;
  const revealed = hovered || focused;

  const chips = [
    { id: 'risk', testId: 'wn-chip-group-risk', label: '按风险分组', active: viewSpec.groupBy === 'risk', onClick: () => { onApplyViewSpec({ groupBy: 'risk', reason: '按风险分组' }); onSetTakeaway('已按风险维度重排工作台时间轴。'); } },
    { id: 'abn', testId: 'wn-chip-only-abnormal', label: '只看异常', active: isAbnormalOnly, onClick: () => { onApplyViewSpec(isAbnormalOnly ? { filterEpistemic: [], reason: '恢复全部状态' } : { filterEpistemic: ['drifted', 'blind'], reason: '只看异常' }); onSetTakeaway(isAbnormalOnly ? '已恢复显示全部状态事项。' : '已筛选仅显示偏离与盲区事项。'); } },
    { id: 'owner', testId: 'wn-chip-group-owner', label: '按人分组', active: viewSpec.groupBy === 'owner', onClick: () => { onApplyViewSpec({ groupBy: 'owner', reason: '按人分组' }); onSetTakeaway('已按负责人维度重排工作台时间轴。'); } },
    { id: 'today', testId: 'wn-chip-jump-today', label: '回到今天', active: false, onClick: () => { onJumpToday(); onSetTakeaway('时间轴视口已定位至今日基线。'); } }
  ];

  return (
    <section
      className="wn-bottom-capsule-wrap"
      data-testid="wn-bottom-capsule"
      aria-label="WorkNerve 底部智能胶囊"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false); }}
      style={{
        position: 'absolute', left: 'var(--wn-capsule-left, 16px)', right: 16, bottom: 16, zIndex: 30,
        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, pointerEvents: 'none'
      }}
    >
      {takeawayLines && (
        <div
          className="wn-takeaway-pill wn-capsule-glass"
          data-testid="wn-capsule-takeaway"
          role="status"
          aria-live="polite"
          style={{
            pointerEvents: 'auto', width: '100%', maxWidth: 520, boxSizing: 'border-box',
            display: 'flex', flexDirection: 'column', gap: 8, padding: '12px 14px', borderRadius: 16,
            fontSize: 12.5, lineHeight: 1.5, color: 'var(--wn-text-primary, #111827)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 9 }}>
            <span aria-hidden="true" style={{ width: 7, height: 7, marginTop: 6, borderRadius: '50%', flexShrink: 0, background: 'var(--wn-accent, #0b7a6b)' }} />
            <div style={{ flex: 1, minWidth: 0, whiteSpace: 'pre-line', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden', color: 'var(--wn-text-body, #334155)' }}>
              {takeawayLines}
            </div>
            <button
              type="button"
              aria-label="关闭摘要"
              onClick={() => onSetTakeaway(null)}
              style={{ width: 22, height: 22, flexShrink: 0, borderRadius: 999, border: 'none', background: 'transparent', color: 'var(--wn-text-muted, #94a3b8)', cursor: 'pointer', fontSize: 14, lineHeight: 1 }}
            >
              ×
            </button>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', paddingLeft: 16 }}>
            <button
              type="button"
              data-testid="wn-promote-session"
              disabled={promoting}
              onClick={handlePromote}
              style={{
                border: 'none', background: 'transparent', padding: '1px 4px', borderRadius: 6,
                color: 'var(--wn-accent, #0b7a6b)', fontSize: 12, fontWeight: 600,
                cursor: promoting ? 'wait' : 'pointer', whiteSpace: 'nowrap'
              }}
            >
              {promoting ? '正在转入…' : '转入 DSH 原生会话 ↗'}
            </button>
          </div>
        </div>
      )}

      <div
        className="wn-capsule-chips"
        data-open={revealed ? 'true' : 'false'}
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, flexWrap: 'wrap', maxWidth: 520 }}
      >
        {chips.map(chip => (
          <button
            key={chip.id}
            type="button"
            data-testid={chip.testId}
            onMouseEnter={() => setHoveredChip(chip.id)}
            onMouseLeave={() => setHoveredChip(null)}
            style={suggestionChipStyle(chip.active, hoveredChip === chip.id)}
            onClick={chip.onClick}
          >
            {chip.label}
          </button>
        ))}
        {canUndoView && (
          <button
            type="button"
            data-testid="wn-chip-undo-view"
            onMouseEnter={() => setHoveredChip('undo')}
            onMouseLeave={() => setHoveredChip(null)}
            style={suggestionChipStyle(false, hoveredChip === 'undo')}
            onClick={() => { onUndoView(); onSetTakeaway('已撤销上一步画布排布变更。'); }}
          >
            撤销布局变更
          </button>
        )}
      </div>

      <form
        onSubmit={handleSubmit}
        className="wn-bottom-capsule wn-capsule-glass"
        style={{
          pointerEvents: 'auto', width: '100%', maxWidth: 520, height: 44, boxSizing: 'border-box',
          display: 'flex', alignItems: 'center', gap: 9, padding: '0 7px 0 15px', borderRadius: 999
        }}
      >
        <span
          aria-hidden="true"
          style={{
            width: 7, height: 7, borderRadius: '50%', flexShrink: 0,
            background: 'var(--wn-accent, #0b7a6b)',
            boxShadow: focused ? '0 0 0 3px var(--wn-accent-soft, #e7f5f2)' : 'none'
          }}
        />
        <input
          type="text"
          data-testid="wn-capsule-input"
          value={inputValue}
          disabled={busy}
          onChange={e => setInputValue(e.target.value)}
          placeholder={selectedEntityId ? `围绕 ${selectedEntityId} 提问事实、风险或排期…` : '询问当前工作台事实、阻塞风险或跨源进度…'}
          aria-label="向 WorkNerve 提问"
          style={{
            flex: 1, minWidth: 0, height: '100%', padding: 0, border: 'none', outline: 'none',
            background: 'transparent', color: 'var(--wn-text-primary, #111827)', fontSize: 13.5
          }}
        />
        {canUndoView && (
          <button
            type="button"
            title="撤销上一步布局变更"
            onClick={() => { onUndoView(); onSetTakeaway('已撤销上一步画布排布变更。'); }}
            style={{
              height: 24, padding: '0 8px', borderRadius: 999, border: 'none', flexShrink: 0,
              background: 'transparent', color: 'var(--wn-text-secondary, #526072)',
              fontSize: 11.5, fontWeight: 500, cursor: 'pointer', whiteSpace: 'nowrap'
            }}
          >
            撤销
          </button>
        )}
        {!takeawayLines && ephemeralSessionId && (
          <button
            type="button"
            data-testid="wn-promote-session"
            disabled={promoting}
            onClick={handlePromote}
            style={{
              height: 26, padding: '0 8px', borderRadius: 999, border: 'none', flexShrink: 0,
              background: 'var(--wn-accent-soft, #e7f5f2)', color: 'var(--wn-accent, #0b7a6b)',
              fontSize: 11.5, fontWeight: 600, cursor: promoting ? 'wait' : 'pointer', whiteSpace: 'nowrap'
            }}
          >
            转入 DSH 原生会话 ↗
          </button>
        )}
        <button
          type="submit"
          data-testid="wn-capsule-submit"
          aria-label={busy ? '分析中' : '发送提问'}
          title={busy ? '分析中…' : '发送提问'}
          disabled={busy || !hasText}
          style={{
            width: 30, height: 30, borderRadius: '50%', border: 'none', flexShrink: 0,
            display: 'inline-grid', placeItems: 'center', fontSize: 14, fontWeight: 700, lineHeight: 1,
            background: hasText && !busy ? 'var(--wn-accent-active, #0b7a6b)' : 'var(--wn-bg-subtle, #edf1f5)',
            color: hasText && !busy ? 'var(--wn-accent-on, #ffffff)' : 'var(--wn-text-muted, #94a3b8)',
            cursor: busy || !hasText ? 'default' : 'pointer'
          }}
        >
          {busy ? '·' : '↑'}
        </button>
      </form>
    </section>
  );
}
