// Pure derivation of the source/connection notes shown by the workspace
// chrome. Nothing here reads the DOM or React: the surface supplies the
// current view, the host's pending command and the debounced `slow` flag.
import { msg } from '../i18n/locale.ts';
import type { Filter, View } from '../domain/data.ts';
import type { ScheduleHealth, WorkspaceCommand } from '../session/viewClient.ts';

export type Menu = 'overlays' | 'layerItems' | 'records' | 'stages' | 'tools' | 'digest' | 'index' | 'layers' | 'traces' | 'search' | 'data' | 'help' | 'links' | 'updates' | 'mine' | 'standalone' | 'quality' | null;

export interface SourceStatusInput {
  v: View;
  schedule?: ScheduleHealth;
  // A public replay may replace the note shown for a current schedule.
  replaySourceNote?: string;
  refreshing: boolean;
  pendingAction: WorkspaceCommand | null;
  // True once a sync has outlasted the short grace period (600 ms).
  slow: boolean;
}

export function deriveSourceStatus({ v, schedule, replaySourceNote, refreshing, pendingAction, slow }: SourceStatusInput) {
  const syncing = refreshing || pendingAction === 'next' || !!pendingAction?.startsWith('task-');
  const updating = syncing && slow;
  const clock = v.snapshot.outlook?.clock;
  const review = v.snapshot.scheduleReview;
  const reviewedRequirement = review && v.snapshot.requirements.find(r => r.id === 'R-101');
  const reviewedChange = reviewedRequirement?.changes.at(-1);
  const reviewLabel = review && {
    available: msg('核对改期'), pending: msg('交付待核'), quarantined: msg('已隔离'), approved: msg('已隔离'),
    restored: msg('已纠偏'), resuming: msg('复验中'), verified: msg('已复验')
  }[review.phase];
  const blocked = review?.phase === 'pending' || !!schedule && schedule !== 'current' && schedule !== 'connecting';
  const tests = v.snapshot.testSources;
  const tasks = v.snapshot.taskSources;
  const taskWarning = tasks?.some(s => s.state === 'unavailable') ? msg('任务源断连')
    : tasks?.some(s => s.coverage === 'missing') ? msg('任务暂缺')
    : tasks?.some(s => s.coverage === 'withdrawn') ? msg('归属已撤回') : undefined;
  const sourceNote = tasks ? msg('需求第 ') + v.snapshot.sourceRevision + msg(' 版。两个任务来源可以分别更新。')
    : tests ? tests.map(source => source.source + (source.state === 'current' ? msg(' 已观察至 ') : msg(' 断连，最后观察于 '))
    + v.time(source.observedAt)).join('。') : review ? {
    available: (reviewedChange?.basis ? msg('R-101 改期依据为“') + reviewedChange.basis.label + '”。' : '') +
      msg('如验收日被当成交付日，请报告这条改期。'),
    pending: msg('R-101 交付待核。') + (review.reported ? msg('已收到你的报告。') : '') +
      (review.diagnostic ? msg('来源字段异常已记录。') : '') + msg('当前仅显示上次记录，请勿据此安排交付。'),
    quarantined: msg('错误排期已隔离。'), approved: msg('错误排期已隔离。'),
    restored: msg('已修正第 7 版的日期解释。') +
      (reviewedRequirement ? msg('交付日仍为 ') + reviewedRequirement.currentPlan + '。' : '') + msg('等待恢复读取。'),
    resuming: msg('已恢复读取，正在核对第 8 版改期。'),
    verified: msg('已复验第 8 版。') + (reviewedChange
      ? msg('R-101 正式交付从 ') + reviewedChange.prior + msg(' 改到 ') + reviewedChange.next + '。' : '')
  }[review.phase] : schedule && {
    connecting: msg('正在核对 R-101 的两页来源，暂时显示上次确认的计划。'),
    current: replaySourceNote ?? (clock === 'trial' ? msg('R-101 改期由独立合成来源自动送达。跨日演练在两次改期后暂停来源更新。')
      : msg('R-101 改期和交付物由独立合成来源自动送达。其他需求保留原计划。')),
    gap: msg('R-101 缺少中间版本，正在补读。当前显示上次确认的计划和交付物。'),
    invalid: msg('R-101 来源内容不一致，正在重试。仍显示上次确认的计划。'),
    unavailable: msg('R-101 暂时连不上来源，正在重试。仍显示上次确认的计划。')
  }[schedule];
  const syncNote = refreshing ? msg('正在更新，仍显示上次数据。') : msg('正在确认来源更新，请勿重复操作。');
  const waiting = pendingAction !== null || refreshing;
  return { syncing, updating, waiting, clock, review, reviewedRequirement, reviewedChange, reviewLabel,
    blocked, tests, tasks, taskWarning, sourceNote, syncNote };
}

export type SourceStatus = ReturnType<typeof deriveSourceStatus>;

export function requirementFilters(): Array<[Filter, string, string]> {
  return [
    ['all', msg('全部需求'), 'map'],
    ['active', msg('进行中'), 'layers'], ['late', msg('超过计划'), 'clock'], ['blocked', msg('有受阻任务'), 'alert'],
    ['changed', msg('有改期'), 'change'], ['completed', msg('已完成'), 'check']
  ];
}
