import React, { useState, useSyncExternalStore } from 'react';
import type {
  ProjectedEntity, ProjectedPainAlert, ProjectedWorkspaceSnapshot, SessionBindingV2
} from '@worknerve/contracts/kernel';
import { formatScheduleStateLabel, formatStatusLabel } from './primitives.tsx';

/**
 * Layer 4 Track C: Lightweight Native DSH Session Integration (ADR-0008 v2).
 * Mounts ONLY non-exclusive list/section slots (`conversation.session.header.actions`
 * and `conversation.session.panel.section` — ZERO `kind: 'single'` slot grabs).
 * Never silently rebinds on branch drift; filters out unpromoted ephemeral bindings.
 */

export const PORTAL_NOT_YET_UPDATED_NOTE = '由代码/构建事实推进 · 门户尚未更新';

export type NativeSessionPulseState = Readonly<{
  snapshot: ProjectedWorkspaceSnapshot | null;
  sessions: readonly SessionBindingV2[];
}>;

export type NativeSessionStoreObject = Readonly<{
  getState: () => NativeSessionPulseState;
  subscribe?: (listener: () => void) => () => void;
  onJumpToEntity?: (entityId: string) => void;
  onConfirmRebind?: (sessionId: string, entityId: string, branch?: string) => void;
}>;

export type NativeSessionStoreAccessor = (() => NativeSessionPulseState) | NativeSessionStoreObject;
export type NativeSessionSlotProps = Readonly<{ sessionId?: string; owner?: unknown }>;

const EMPTY_STATE: NativeSessionPulseState = Object.freeze({ snapshot: null, sessions: [] });
const NOOP_SUBSCRIBE = () => () => {};

const PAIN_SUMMARY_REPS: readonly [RegExp, string][] = [
  [/\s*\(\s*ci\.deploy\.sit\s*:\s*(?:failure|failed)\s*\)/gi, '（测试环境发布失败）'],
  [/\s*\(\s*ci\.deploy\.uat\s*:\s*(?:failure|failed)\s*\)/gi, '（预发环境发布失败）'],
  [/\s*\(\s*ci\.deploy\.prod\s*:\s*(?:failure|failed)\s*\)/gi, '（正式环境发布失败）'],
  [/\s*\(\s*ci\.deploy\.sit\s*:\s*([^)]+)\)/gi, '（测试环境发布：$1）'],
  [/\s*\(\s*ci\.deploy\.uat\s*:\s*([^)]+)\)/gi, '（预发环境发布：$1）'],
  [/\s*\(\s*ci\.deploy\.prod\s*:\s*([^)]+)\)/gi, '（正式环境发布：$1）'],
  [/\s*\[anchored=[^,\]]+,\s*fanout=(\d+)\]/gi, '（波及 $1 项关联）'],
  [/\s*\(\s*fail-closed\s+drifted\s*\)/gi, '（已保护性标记偏离）'],
  [/\bci\.deploy\.sit\b/gi, '测试环境发布'], [/\bci\.deploy\.uat\b/gi, '预发环境发布'],
  [/\bci\.deploy\.prod\b/gi, '正式环境发布'], [/\bvcs\.merge\b/gi, '代码合入'], [/\bportal\.lifecycle\b/gi, '门户状态']
];

const humanizePainSummary = (raw: string): string => PAIN_SUMMARY_REPS.reduce((acc, [re, rep]) => acc.replace(re, rep), raw);

function resolveSessionId(props: NativeSessionSlotProps): string | null {
  if (typeof props.sessionId === 'string' && props.sessionId.trim()) return props.sessionId.trim();
  if (typeof props.owner === 'string' && props.owner.trim()) return props.owner.trim();
  if (props.owner && typeof props.owner === 'object' && 'sessionId' in props.owner) {
    const sid = (props.owner as { sessionId?: unknown }).sessionId;
    if (typeof sid === 'string' && sid.trim()) return sid.trim();
  }
  return null;
}

function matchBranchEntityId(branch: string | undefined, entities: readonly ProjectedEntity[] | undefined): string | undefined {
  if (!branch || !entities?.length) return undefined;
  const sorted = [...entities].sort((a, b) => b.id.length - a.id.length);
  for (const e of sorted) {
    const esc = e.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(^|[^A-Za-z0-9])${esc}(?=$|[^A-Za-z0-9])`, 'i').test(branch)) return e.id;
  }
  return undefined;
}

function usePulseStoreState(accessor: NativeSessionStoreAccessor): NativeSessionPulseState {
  const subscribe = typeof accessor === 'function' ? NOOP_SUBSCRIBE : accessor.subscribe ?? NOOP_SUBSCRIBE;
  const getSnapshot = () => {
    try { return typeof accessor === 'function' ? accessor() : accessor.getState(); } catch { return EMPTY_STATE; }
  };
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

function resolveBindingAndEntity(
  state: NativeSessionPulseState,
  sessionId: string | null
): { binding: SessionBindingV2 | null; entity: ProjectedEntity | null; activePains: readonly ProjectedPainAlert[] } {
  if (!sessionId) return { binding: null, entity: null, activePains: [] };
  const binding = state.sessions.find(s => s.sessionId === sessionId && !(s.ephemeralCapsule && !s.promotedToSidebar)) ?? null;
  if (!binding) return { binding: null, entity: null, activePains: [] };
  const entity = state.snapshot?.entities.find(e => e.id === binding.entityId) ?? null;
  const activePains = (state.snapshot?.pains ?? []).filter(
    p => !p.presentationMuted && (p.entityId === binding.entityId || (entity !== null && entity.painIds.includes(p.painId)))
  );
  return { binding, entity, activePains };
}

function jumpToWorkbench(
  dshCtx: any, entityId: string, accessor: NativeSessionStoreAccessor, onJumpToEntity?: (entityId: string) => void
): void {
  onJumpToEntity?.(entityId);
  if (typeof accessor !== 'function') accessor.onJumpToEntity?.(entityId);
  try { dshCtx?.layout?.selectPanel?.('worknerve'); } catch { /* standalone */ }
}

export function createNativeSessionHeaderAction(
  dshCtx: any, storeAccessor: NativeSessionStoreAccessor, onJumpToEntity?: (entityId: string) => void
): React.FC<NativeSessionSlotProps> {
  return function WorkNerveSessionHeaderPulse(props: NativeSessionSlotProps): React.ReactElement | null {
    const state = usePulseStoreState(storeAccessor);
    const [driftDismissedKey, setDriftDismissedKey] = useState<string | null>(null);
    const { binding, activePains } = resolveBindingAndEntity(state, resolveSessionId(props));
    if (!binding) return null;

    const hasDanger = activePains.some(p => p.severity === 'danger');
    const dotColor = hasDanger ? '#ef4444' : activePains.length > 0 ? '#f59e0b' : '#10b981';
    const driftKey = `${binding.sessionId}:${binding.observedBranch ?? ''}`;
    const showDriftPrompt = Boolean(binding.branchDriftDetected) && driftDismissedKey !== driftKey;
    const rebindTarget = matchBranchEntityId(binding.observedBranch, state.snapshot?.entities) ?? binding.observedBranch ?? binding.entityId;

    return (
      <div
        data-testid="wn-native-session-header-pulse"
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 6, padding: '2px 8px', borderRadius: 999,
          border: '1px solid var(--wn-border-hairline, rgba(148,163,184,0.28))',
          background: 'var(--wn-bg-subtle, rgba(148,163,184,0.12))',
          color: 'var(--wn-text-primary, inherit)', fontSize: 12, lineHeight: '20px'
        }}
      >
        <span aria-label={hasDanger ? '存在高风险提醒' : activePains.length > 0 ? '存在提醒' : '状态正常'} style={{ width: 7, height: 7, borderRadius: '50%', background: dotColor, flexShrink: 0 }} />
        <span style={{ fontWeight: 600, fontFamily: 'monospace' }}>{binding.entityId}</span>
        {activePains.length > 0 && <span style={{ color: dotColor, fontSize: 11 }}>{activePains.length} 项提醒</span>}
        {showDriftPrompt && (
          <span
            data-testid="wn-branch-drift-prompt"
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 4, padding: '0 6px', borderRadius: 6,
              background: 'var(--wn-pain-warning-bg, rgba(245, 158, 11, 0.16))', color: 'var(--wn-pain-warning, #f59e0b)', fontSize: 11
            }}
          >
            <span>分支已切换，是否改绑？</span>
            {typeof storeAccessor !== 'function' && storeAccessor.onConfirmRebind && (
              <button type="button" data-testid="wn-branch-drift-rebind" onClick={() => storeAccessor.onConfirmRebind?.(binding.sessionId, rebindTarget, binding.observedBranch)} style={{ border: 'none', background: 'transparent', color: 'inherit', textDecoration: 'underline', cursor: 'pointer', fontSize: 11, padding: 0 }}>改绑</button>
            )}
            <button type="button" aria-label="保持原绑定" onClick={() => setDriftDismissedKey(driftKey)} style={{ border: 'none', background: 'transparent', color: 'inherit', cursor: 'pointer', fontSize: 11, padding: 0 }}>×</button>
          </span>
        )}
        <button type="button" data-testid="wn-header-open-workbench" onClick={() => jumpToWorkbench(dshCtx, binding.entityId, storeAccessor, onJumpToEntity)} style={{ border: 'none', background: 'transparent', color: 'var(--wn-accent, #60a5fa)', cursor: 'pointer', fontSize: 12, padding: '0 2px', whiteSpace: 'nowrap' }}>
          在工作台查看 ↗
        </button>
      </div>
    );
  };
}

export function createNativeSessionPanelSection(
  dshCtx: any, storeAccessor: NativeSessionStoreAccessor, onJumpToEntity?: (entityId: string) => void
): React.FC<NativeSessionSlotProps> {
  return function WorkNerveSessionPanelSection(props: NativeSessionSlotProps): React.ReactElement | null {
    const state = usePulseStoreState(storeAccessor);
    const { binding, entity, activePains } = resolveBindingAndEntity(state, resolveSessionId(props));
    if (!binding) return null;

    const planText = entity ? entity.currentPlanDate ?? formatScheduleStateLabel(entity.scheduleState) : '—';
    const rebindTarget = matchBranchEntityId(binding.observedBranch, state.snapshot?.entities) ?? binding.observedBranch ?? binding.entityId;

    return (
      <section
        data-testid="wn-native-session-panel-section"
        style={{
          display: 'flex', flexDirection: 'column', gap: 8, padding: 10, borderRadius: 10,
          border: '1px solid var(--wn-border-hairline, rgba(148,163,184,0.28))',
          background: 'var(--wn-bg-subtle, rgba(148,163,184,0.10))',
          color: 'var(--wn-text-primary, inherit)', fontSize: 12.5, lineHeight: 1.45
        }}
      >
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
          <strong style={{ fontSize: 13 }}>{entity?.title ?? binding.entityId}</strong>
          <span style={{ fontFamily: 'monospace', fontSize: 11, opacity: 0.75 }}>{binding.entityId}</span>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 12 }}>
          <span>展示进度：{entity ? formatStatusLabel(entity.displayStatus) : '未知'}</span>
          <span style={{ opacity: 0.78 }}>门户状态：{entity ? formatStatusLabel(entity.portalStatus) : '未知'}</span>
          <span>计划日期：{planText}</span>
        </div>

        {entity?.advancedByCodeOrCi && (
          <div data-testid="wn-panel-a4-note" style={{ padding: '4px 8px', borderRadius: 6, background: 'var(--wn-a4-advance-bg, rgba(45, 212, 191, 0.14))', color: 'var(--wn-a4-advance, #2dd4bf)', fontSize: 11.5 }}>
            {entity.portalNotYetUpdatedNote ?? PORTAL_NOT_YET_UPDATED_NOTE}
          </div>
        )}

        {binding.branchDriftDetected && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '4px 8px', borderRadius: 6, background: 'var(--wn-pain-warning-bg, rgba(245, 158, 11, 0.16))', color: 'var(--wn-pain-warning, #f59e0b)', fontSize: 11.5 }}>
            <span>分支已切换（{binding.observedBranch ?? '新分支'}），当前仍锁存原事项，未自动改绑。</span>
            {typeof storeAccessor !== 'function' && storeAccessor.onConfirmRebind && (
              <button type="button" data-testid="wn-panel-branch-drift-rebind" onClick={() => storeAccessor.onConfirmRebind?.(binding.sessionId, rebindTarget, binding.observedBranch)} style={{ border: 'none', background: 'transparent', color: 'inherit', textDecoration: 'underline', cursor: 'pointer', fontSize: 11.5, fontWeight: 600, padding: 0, flexShrink: 0 }}>改绑</button>
            )}
          </div>
        )}

        {activePains.length > 0 && (
          <ul style={{ margin: 0, paddingLeft: 16, display: 'flex', flexDirection: 'column', gap: 3 }}>
            {activePains.slice(0, 3).map(pain => (
              <li key={pain.painId} style={{ color: pain.severity === 'danger' ? 'var(--wn-pain-danger, #f87171)' : 'var(--wn-pain-warning, #f59e0b)', fontSize: 12 }}>
                {humanizePainSummary(pain.summary)}
              </li>
            ))}
          </ul>
        )}

        <button
          type="button" data-testid="wn-panel-open-workbench"
          onClick={() => jumpToWorkbench(dshCtx, binding.entityId, storeAccessor, onJumpToEntity)}
          style={{
            alignSelf: 'flex-start', height: 26, padding: '0 10px', borderRadius: 7,
            border: '1px solid var(--wn-accent, #60a5fa)', background: 'var(--wn-accent-soft, rgba(96,165,250,0.14))',
            color: 'var(--wn-accent, #60a5fa)', fontSize: 12, cursor: 'pointer'
          }}
        >
          在工作台查看 ↗
        </button>
      </section>
    );
  };
}

export function registerNativeSessionSlots(
  dshCtx: any, getState: NativeSessionStoreAccessor, onJumpToEntity?: (entityId: string) => void
): () => void {
  const slots = dshCtx?.slots;
  if (!slots || typeof slots.register !== 'function') return () => {};

  const HeaderComponent = createNativeSessionHeaderAction(dshCtx, getState, onJumpToEntity);
  const PanelComponent = createNativeSessionPanelSection(dshCtx, getState, onJumpToEntity);
  const disposers: Array<() => void> = [];

  const mountSlot = (
    slotName: 'conversation.session.header.actions' | 'conversation.session.panel.section',
    descriptor: Record<string, unknown>,
    component: React.FC<NativeSessionSlotProps>
  ) => {
    const reg = () => slots.register(descriptor, component);
    const dispose = typeof slots.inject === 'function' ? slots.inject(slotName, reg) : reg();
    if (typeof dispose === 'function') disposers.push(dispose);
  };

  mountSlot('conversation.session.header.actions', {
    name: 'conversation.session.header.actions', id: 'worknerve-v2-session-pulse', kind: 'list', order: 40,
    inject: (owner: any) => ({ sessionId: typeof owner === 'string' ? owner : owner?.sessionId, owner })
  }, HeaderComponent);

  mountSlot('conversation.session.panel.section', {
    name: 'conversation.session.panel.section', id: 'worknerve-v2-session-brief', kind: 'list',
    label: () => 'WorkNerve 业务脉搏', order: 50,
    inject: (owner: any) => ({ sessionId: typeof owner === 'string' ? owner : owner?.sessionId, owner })
  }, PanelComponent);

  return () => {
    for (const dispose of disposers) { try { dispose(); } catch { /* ignore */ } }
  };
}
