import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { ViewSpecV2 } from '@worknerve/contracts/kernel';

/**
 * Layer 4 Track C: Full-Width Frosted Bottom Capsule (Maintainer Decisions A1 + A5).
 *
 * - A1: Persistent low-opacity frosted-glass bottom capsule over >=96px safe-zone.
 * - A5: Drives ephemeral native DSH session (`ctx.sessions.create/retain/prompt`),
 *   promoting to DSH left sidebar ONLY on explicit "转入 DSH 原生会话 ↗" click.
 * - Displays ONLY a crisp 1–3 line floating takeaway pill (zero transcript drawer).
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
  onSetTakeaway: (text: string | null) => void;
}>;

type EphemeralSessionHandle = Readonly<{
  sessionId: string;
  prompt?: (text: string, mode?: 'queue' | 'send') => Promise<unknown> | unknown;
  release?: () => void;
}>;

const FROSTED_BASE: React.CSSProperties = {
  pointerEvents: 'auto',
  backdropFilter: 'blur(14px)',
  WebkitBackdropFilter: 'blur(14px)',
  border: '1px solid var(--wn-capsule-border, rgba(148,163,184,0.28))',
  color: 'var(--wn-text-primary, #f8fafc)'
};

const PROMOTE_BTN_STYLE: React.CSSProperties = {
  height: 28,
  padding: '0 10px',
  borderRadius: 8,
  border: '1px solid var(--wn-accent, #1d4ed8)',
  background: 'var(--wn-accent-soft, rgba(29,78,216,0.14))',
  color: 'var(--wn-accent, #6ea8fe)',
  fontSize: 12,
  fontWeight: 500,
  whiteSpace: 'nowrap'
};

function clampTakeawayLines(raw: string, maxLines = 3): string {
  return raw
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .slice(0, maxLines)
    .join('\n');
}

function extractSessionId(created: any): string | null {
  if (typeof created === 'string' && created.trim()) return created.trim();
  const id = created && typeof created === 'object' ? (created.id ?? created.sessionId) : null;
  return typeof id === 'string' && id.trim() ? id.trim() : null;
}

async function openEphemeralDshSession(dshCtx: any, _selectedEntityId: string | null): Promise<EphemeralSessionHandle> {
  const api = dshCtx?.sessions;
  if (api && typeof api.create === 'function') {
    try {
      const created = await api.create();
      const sessionId = extractSessionId(created) ?? `wn-capsule-${Date.now().toString(36)}`;
      if (typeof created === 'string') {
        const ref = typeof api.retain === 'function' ? api.retain(sessionId, { source: 'worknerve-capsule' }) : undefined;
        const prompt = ref && ref.ready
          ? async (text: string, mode: 'queue' | 'send' = 'queue') => {
              const { session } = await ref.ready;
              return session?.prompt?.([{ type: 'text', text }], mode);
            }
          : typeof api.prompt === 'function'
            ? (text: string, mode: 'queue' | 'send' = 'queue') => api.prompt(sessionId, text, mode)
            : undefined;
        const release = ref && typeof ref.release === 'function'
          ? () => ref.release()
          : typeof ref === 'function' ? ref : undefined;
        return { sessionId, prompt, release };
      }
      const ret = created && typeof created.retain === 'function'
        ? created.retain('worknerve-capsule')
        : typeof api.retain === 'function' ? api.retain(sessionId, { source: 'worknerve-capsule' }) : undefined;
      const prompt = created && typeof created.prompt === 'function'
        ? (text: string, mode: 'queue' | 'send' = 'queue') => created.prompt(text, mode)
        : ret && ret.ready
          ? async (text: string, mode: 'queue' | 'send' = 'queue') => {
              const { session } = await ret.ready;
              return session?.prompt?.([{ type: 'text', text }], mode);
            }
          : typeof api.prompt === 'function'
            ? (text: string, mode: 'queue' | 'send' = 'queue') => api.prompt(sessionId, text, mode)
            : undefined;
      const release = ret && typeof ret.release === 'function'
        ? () => ret.release()
        : typeof ret === 'function' ? ret : undefined;
      return { sessionId, prompt, release };
    } catch { /* fallback below */ }
  }
  return { sessionId: `wn-capsule-${Date.now().toString(36)}` };
}

function chipStyle(active: boolean): React.CSSProperties {
  return {
    display: 'inline-flex', alignItems: 'center', height: 26, padding: '0 10px', borderRadius: 999,
    border: active ? '1px solid var(--wn-accent, #1d4ed8)' : '1px solid var(--wn-border-hairline, rgba(148,163,184,0.32))',
    background: active ? 'var(--wn-accent-soft, rgba(29,78,216,0.14))' : 'var(--wn-bg-subtle, rgba(148,163,184,0.12))',
    color: active ? 'var(--wn-accent, #6ea8fe)' : 'var(--wn-text-primary, inherit)',
    fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap'
  };
}

export function BottomCapsule(props: BottomCapsuleProps): React.ReactElement {
  const {
    dshCtx, viewSpec, canUndoView, selectedEntityId, lastTakeaway,
    onApplyViewSpec, onUndoView, onJumpToday, onQueryFacts, onPromoteSession, onSetTakeaway
  } = props;

  const [inputValue, setInputValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [promoting, setPromoting] = useState(false);
  const [ephemeralSessionId, setEphemeralSessionId] = useState<string | null>(null);
  const handleRef = useRef<EphemeralSessionHandle | null>(null);
  const promotedRef = useRef(false);

  useEffect(() => {
    return () => {
      if (!promotedRef.current) {
        try { handleRef.current?.release?.(); } catch { /* ignore */ }
      }
    };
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
    setBusy(true);
    setInputValue('');
    try {
      const session = await ensureEphemeralSession();
      if (session.prompt) {
        void Promise.resolve(session.prompt(query, 'queue')).catch(() => {});
      }
      const answer = await onQueryFacts(query);
      onSetTakeaway(clampTakeawayLines(answer || `已处理查询：${query}`, 3));
    } catch (err) {
      onSetTakeaway(clampTakeawayLines(`查询失败：${err instanceof Error ? err.message : String(err)}`, 2));
    } finally {
      setBusy(false);
    }
  }, [busy, ensureEphemeralSession, inputValue, onQueryFacts, onSetTakeaway]);

  const handlePromote = useCallback(async () => {
    if (promoting) return;
    setPromoting(true);
    try {
      const session = await ensureEphemeralSession();
      promotedRef.current = true;
      await onPromoteSession(session.sessionId, selectedEntityId);
      // Decision A5: open native session via uiWorkspace.openSession BEFORE deselecting panel.
      try {
        if (typeof dshCtx?.uiWorkspace?.openSession === 'function') {
          await dshCtx.uiWorkspace.openSession(session.sessionId);
        } else {
          dshCtx?.sessions?.select?.(session.sessionId);
        }
        dshCtx?.layout?.selectPanel?.(null);
      } catch { /* standalone mode */ }
    } catch (err) {
      promotedRef.current = false;
      onSetTakeaway(clampTakeawayLines(`转入原生会话失败：${err instanceof Error ? err.message : String(err)}`, 2));
    } finally {
      setPromoting(false);
    }
  }, [dshCtx, ensureEphemeralSession, onPromoteSession, onSetTakeaway, promoting, selectedEntityId]);

  const isAbnormalOnly =
    Boolean(viewSpec.filterEpistemic?.length) &&
    viewSpec.filterEpistemic!.every(state => state === 'drifted' || state === 'blind');
  const takeawayLines = lastTakeaway ? clampTakeawayLines(lastTakeaway, 3) : null;

  return (
    <section
      className="wn-bottom-capsule-wrap"
      data-testid="wn-bottom-capsule"
      aria-label="WorkNerve 底部智能胶囊"
      style={{
        position: 'absolute', left: 16, right: 16, bottom: 12, zIndex: 30,
        display: 'flex', flexDirection: 'column', gap: 8, pointerEvents: 'none'
      }}
    >
      {takeawayLines && (
        <div
          className="wn-takeaway-pill"
          data-testid="wn-capsule-takeaway"
          role="status"
          aria-live="polite"
          style={{
            ...FROSTED_BASE,
            display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12,
            padding: '8px 12px', borderRadius: 12, fontSize: 12.5, lineHeight: 1.45,
            background: 'var(--wn-capsule-bg, rgba(15, 23, 42, 0.72))',
            boxShadow: '0 8px 24px rgba(2, 6, 23, 0.22)'
          }}
        >
          <div style={{ flex: 1, minWidth: 0, whiteSpace: 'pre-line', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
            {takeawayLines}
          </div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            <button
              type="button"
              data-testid="wn-promote-session"
              disabled={promoting}
              onClick={handlePromote}
              style={{ ...PROMOTE_BTN_STYLE, cursor: promoting ? 'wait' : 'pointer' }}
            >
              {promoting ? '正在转入…' : '转入 DSH 原生会话 ↗'}
            </button>
            <button
              type="button"
              aria-label="关闭摘要"
              onClick={() => onSetTakeaway(null)}
              style={{ width: 24, height: 24, borderRadius: 6, border: 'none', background: 'transparent', color: 'var(--wn-text-muted, #94a3b8)', cursor: 'pointer', fontSize: 14 }}
            >
              ×
            </button>
          </div>
        </div>
      )}

      <div
        className="wn-bottom-capsule"
        style={{
          ...FROSTED_BASE,
          display: 'flex', flexDirection: 'column', gap: 6, padding: '8px 12px', borderRadius: 14,
          background: 'var(--wn-capsule-bg, rgba(15, 23, 42, 0.68))',
          boxShadow: '0 10px 30px rgba(2, 6, 23, 0.24)'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <button type="button" data-testid="wn-chip-group-risk" style={chipStyle(viewSpec.groupBy === 'risk')} onClick={() => { onApplyViewSpec({ groupBy: 'risk', reason: '按风险分组' }); onSetTakeaway('已按风险维度重排工作台时间轴。'); }}>
            按风险分组
          </button>
          <button
            type="button"
            data-testid="wn-chip-only-abnormal"
            style={chipStyle(isAbnormalOnly)}
            onClick={() => {
              onApplyViewSpec(isAbnormalOnly ? { filterEpistemic: [], reason: '恢复全部状态' } : { filterEpistemic: ['drifted', 'blind'], reason: '只看异常' });
              onSetTakeaway(isAbnormalOnly ? '已恢复显示全部状态事项。' : '已筛选仅显示偏离与盲区事项。');
            }}
          >
            只看异常
          </button>
          <button type="button" data-testid="wn-chip-group-owner" style={chipStyle(viewSpec.groupBy === 'owner')} onClick={() => { onApplyViewSpec({ groupBy: 'owner', reason: '按人分组' }); onSetTakeaway('已按负责人维度重排工作台时间轴。'); }}>
            按人分组
          </button>
          <button type="button" data-testid="wn-chip-jump-today" style={chipStyle(false)} onClick={() => { onJumpToday(); onSetTakeaway('时间轴视口已定位至今日基线。'); }}>
            回到今天
          </button>
          {canUndoView && (
            <button type="button" data-testid="wn-chip-undo-view" style={chipStyle(false)} onClick={() => { onUndoView(); onSetTakeaway('已撤销上一步画布排布变更。'); }}>
              撤销布局变更
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <input
            type="text"
            data-testid="wn-capsule-input"
            value={inputValue}
            disabled={busy}
            onChange={e => setInputValue(e.target.value)}
            placeholder={selectedEntityId ? `围绕 ${selectedEntityId} 提问事实、风险或排期…` : '询问当前工作台事实、阻塞风险或跨源进度…'}
            aria-label="向 WorkNerve 提问"
            style={{
              flex: 1, minWidth: 0, height: 32, padding: '0 10px', borderRadius: 8,
              border: '1px solid var(--wn-border-hairline, rgba(148,163,184,0.28))',
              background: 'var(--wn-bg-surface, rgba(15, 23, 42, 0.42))',
              color: 'var(--wn-text-primary, inherit)', fontSize: 13, outline: 'none'
            }}
          />
          <button
            type="submit"
            data-testid="wn-capsule-submit"
            disabled={busy || !inputValue.trim()}
            style={{
              height: 32, padding: '0 14px', borderRadius: 8, border: 'none',
              background: 'var(--wn-accent, #4f46e5)', color: '#ffffff', fontSize: 12.5, fontWeight: 500,
              cursor: busy || !inputValue.trim() ? 'not-allowed' : 'pointer',
              opacity: busy || !inputValue.trim() ? 0.55 : 1, whiteSpace: 'nowrap'
            }}
          >
            {busy ? '分析中…' : '提问'}
          </button>
          {!takeawayLines && ephemeralSessionId && (
            <button
              type="button"
              data-testid="wn-promote-session"
              disabled={promoting}
              onClick={handlePromote}
              style={{ ...PROMOTE_BTN_STYLE, height: 32, background: 'transparent', cursor: promoting ? 'wait' : 'pointer' }}
            >
              转入 DSH 原生会话 ↗
            </button>
          )}
        </form>
      </div>
    </section>
  );
}
