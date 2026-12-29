// Pure honest schedule projection, clock-skew tracking, lifecycle/state mapping, and build title formatting.
// Fixes T3-10 (no fake today+7d reschedules), T3-11 (no observedAt forward stretching),
// T3-12 (no cancelled/unknown coercion into active overdue items), and T3-13 (clean Jenkins build titles).

import type { NormalizedState } from '@worknerve/contracts/adapter-sdk';
import type {
  NextGenChange,
  NextGenPhaseState,
  NextGenRequirement,
  NextGenTask,
  NextGenTaskState
} from '@worknerve/contracts/nextgen';
import { parseNextGenDate, parseNextGenInstant } from '../nextgen.ts';

export const CLOCK_SKEW_THRESHOLD_MS = 60_000;

export type PhaseKind = 'discovery' | 'design' | 'implementation' | 'verification' | 'release' | 'operations';

export const PHASE_ORDER: readonly PhaseKind[] = [
  'discovery', 'design', 'implementation', 'verification', 'release', 'operations'
];

export const PHASE_TITLES: Readonly<Record<PhaseKind, string>> = {
  discovery: '发现与分析',
  design: '方案设计',
  implementation: '实施与研发',
  verification: '测试与验证',
  release: '发布与交付',
  operations: '运行与运维'
};

export type EnterpriseScheduleHistoryEntry = Readonly<{
  originalPlan: string;
  currentPlan: string;
  changes: readonly NextGenChange[];
}>;

export type EnterpriseClockSkewWarning = Readonly<{
  source: string;
  aheadMs: number;
  aheadMinutes: number;
  rawObservedAt: string;
  upstreamObservedAt: string;
  message: string;
}>;

const CANCELLED_SOURCE_RE = /(?:cancel|cancelled|canceled|abandoned|wontfix|won't\s*fix|作废|已取消|取消|废弃)/i;

export function addDays(isoDate: string, delta: number): string {
  const ms = Date.parse(isoDate + 'T00:00:00Z') + delta * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

export function normalizePhaseKind(rawPhase: string | undefined, taskType?: string): PhaseKind {
  const value = `${rawPhase ?? ''} ${taskType ?? ''}`.trim().toLowerCase();
  if (!value) return 'implementation';
  if (/discover|analysis|intake|plan|triage|需求|分析|立项/.test(value)) return 'discovery';
  if (/design|spec|rfc|arch|设计|评审/.test(value)) return 'design';
  if (/verif|test|qa|sit|uat|check|验证|测试/.test(value)) return 'verification';
  if (/release|deploy|prod|ship|rollout|发布|上线|交付/.test(value)) return 'release';
  if (/ops|oper|oncall|incident|maint|运维|值班|监控/.test(value)) return 'operations';
  return 'implementation';
}

export function isCancelledState(state: NormalizedState): boolean {
  if (state.completion === 'cancelled') return true;
  if (state.completion === 'complete') return false;
  return Boolean(state.sourceState && CANCELLED_SOURCE_RE.test(state.sourceState));
}

export function mapTaskState(state: NormalizedState): NextGenTaskState {
  if (state.completion === 'complete') return 'done';
  if (isCancelledState(state)) return 'cancelled';
  if (state.completion === 'unknown') return 'unknown';
  const raw = `${state.sourceState ?? ''} ${state.phase ?? ''}`.toLowerCase();
  if (/block|stuck|hold|阻塞|挂起/.test(raw)) return 'blocked';
  if (/progress|doing|active|dev|coding|review|verify|testing|进行|处理|开发|测试/.test(raw)) return 'active';
  if (/ready|todo|open|pending|待办|就绪/.test(raw)) return 'ready';
  return 'active';
}

/** Maps completion to NextGen lifecycle without coercing cancelled items into active. */
export function mapRequirementLifecycle(state: NormalizedState): 'active' | 'completed' {
  return state.completion === 'complete' || isCancelledState(state) ? 'completed' : 'active';
}

export function inferPhaseState(
  tasks: readonly NextGenTask[],
  reqCompleted: boolean,
  reqState?: NormalizedState
): NextGenPhaseState {
  if (reqCompleted || (reqState && isCancelledState(reqState))) return 'done';
  if (tasks.length === 0) return reqState?.completion === 'unknown' ? 'unknown' : 'planned';
  if (tasks.every(t => t.state === 'done' || t.state === 'cancelled')) return 'done';
  if (tasks.some(t => t.state === 'active' || t.state === 'blocked')) return 'current';
  if (tasks.some(t => t.state === 'ready')) return 'next';
  if (tasks.some(t => t.state === 'planned')) return 'planned';
  return 'unknown';
}

/** True ONLY when a requirement has a real planned date and a known active (non-cancelled, non-unknown) state. */
export function isRequirementEligibleForDeadline(
  req: Pick<NextGenRequirement, 'lifecycle' | 'scheduleCoverage'>,
  rawState?: NormalizedState
): boolean {
  if (req.lifecycle === 'completed' || req.scheduleCoverage !== 'complete') return false;
  if (rawState && (rawState.completion === 'unknown' || isCancelledState(rawState))) return false;
  return true;
}

/** Tracks upstream clock skew WITHOUT stretching `observedAt` forward (T3-11). */
export function createClockSkewTracker(rawObserved: string) {
  const rawObservedMs = Date.parse(rawObserved);
  const skewBySource = new Map<string, { aheadMs: number; upstreamObservedAt: string }>();
  const skewedEntitySourceById = new Map<string, string>();

  function observe(entityId: string, sourceInstanceId: string, rawInstant: string | undefined): void {
    const parsed = parseNextGenInstant(rawInstant);
    if (!parsed) return;
    const aheadMs = Date.parse(parsed) - rawObservedMs;
    if (aheadMs > CLOCK_SKEW_THRESHOLD_MS) {
      skewedEntitySourceById.set(entityId, sourceInstanceId);
      const prev = skewBySource.get(sourceInstanceId);
      if (!prev || aheadMs > prev.aheadMs) skewBySource.set(sourceInstanceId, { aheadMs, upstreamObservedAt: parsed });
    }
  }

  function finalize() {
    const messageBySource = new Map<string, string>();
    const warnings: EnterpriseClockSkewWarning[] = [];
    for (const [src, info] of [...skewBySource.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      const aheadMinutes = Math.max(1, Math.round(info.aheadMs / 60_000));
      const message = `时钟偏差提示：来源 ${src} 上报时间超前本机时钟约 ${aheadMinutes} 分钟，已保留原事件顺序并标明偏差`;
      messageBySource.set(src, message);
      warnings.push(Object.freeze({
        source: src, aheadMs: info.aheadMs, aheadMinutes,
        rawObservedAt: rawObserved, upstreamObservedAt: info.upstreamObservedAt, message
      }));
    }
    return Object.freeze({ warnings: Object.freeze(warnings), messageBySource, skewedEntitySourceById });
  }

  return { observe, finalize };
}

export type ResolveRequirementScheduleInput = Readonly<{
  requirementId: string;
  resolvedPlan?: string;
  today: string;
  observedAt: string;
  sourceRevision: number;
  sourceInstanceId?: string;
  priorHistory?: EnterpriseScheduleHistoryEntry;
}>;

export type ResolvedRequirementSchedule = Readonly<{
  originalPlan: string;
  currentPlan: string;
  hasScheduleGap: boolean;
  scheduleCoverage: 'complete' | 'partial';
  changes: readonly NextGenChange[];
  shouldPersistHistory: boolean;
}>;

/**
 * Resolves requirement schedule honestly (T3-10):
 * When `resolvedPlan` is absent (`hasScheduleGap === true`), NEVER synthesizes `today + 7d`,
 * NEVER emits fake reschedule `changes`, and marks `shouldPersistHistory: false`.
 */
export function resolveRequirementSchedule(
  input: ResolveRequirementScheduleInput
): ResolvedRequirementSchedule {
  if (!input.resolvedPlan) {
    return Object.freeze({
      originalPlan: input.today,
      currentPlan: input.today,
      hasScheduleGap: true,
      scheduleCoverage: 'partial',
      changes: Object.freeze([]),
      shouldPersistHistory: false
    });
  }

  const currentPlan = input.resolvedPlan;
  let originalPlan = currentPlan;
  let changes: readonly NextGenChange[] = Object.freeze([]);
  const priorHist = input.priorHistory;

  if (priorHist && parseNextGenDate(priorHist.originalPlan) && parseNextGenDate(priorHist.currentPlan)) {
    originalPlan = priorHist.originalPlan;
    if (currentPlan !== priorHist.currentPlan) {
      const nextIdx = priorHist.changes.length + 1;
      const sourceName = input.sourceInstanceId ?? 'enterprise-adapter';
      const change: NextGenChange = Object.freeze({
        prior: priorHist.currentPlan,
        next: currentPlan,
        occurredAt: input.observedAt,
        basis: Object.freeze({
          id: `ENT-${input.requirementId}-R${nextIdx}`,
          label: `来源 ${sourceName} 观察到计划日变更 ${priorHist.currentPlan} → ${currentPlan}`,
          observedAt: input.observedAt,
          source: sourceName,
          version: Math.max(1, Math.floor(input.sourceRevision))
        })
      });
      changes = Object.freeze([...priorHist.changes, change]);
    } else {
      changes = Object.freeze([...priorHist.changes]);
    }
  }

  return Object.freeze({
    originalPlan,
    currentPlan,
    hasScheduleGap: false,
    scheduleCoverage: 'complete',
    changes,
    shouldPersistHistory: true
  });
}

/** Formats Jenkins/CI build titles without duplicate job prefix or double `#` (T3-13). */
export function formatDeliveryBuildTitle(jobName: string, externalId: string): string {
  const job = jobName.trim();
  const rawExt = externalId.trim();
  let suffix = rawExt;
  if (job && rawExt.startsWith(`${job}#`)) suffix = rawExt.slice(job.length + 1);
  else if (rawExt.startsWith('#')) suffix = rawExt.slice(1);
  const cleanSuffix = suffix.replace(/^#+/, '').trim();
  if (!job) return cleanSuffix ? `#${cleanSuffix}` : rawExt;
  return cleanSuffix ? `${job} #${cleanSuffix}` : job;
}
