import { msg } from '../i18n/locale.ts';
import { savedTime } from '../camera/viewport.ts';
import { readyProgress } from '../camera/stageSwipe.ts';
import { taskInterval } from './workIntervals.ts';
import { day, type Phase, type Task, type View } from './data.ts';
import { observedAt, relevance } from './moments.ts';
import { clamp, unit, type Route, type Stop, type Branch, type World, type Size } from './geometry.ts';

export type Focus = { route: Route; stage: Stop; branch?: Branch };

export function resolveFocus(world: World, key: string): Focus | undefined {
  const chosen = world.nodes.get(key);
  if (!chosen?.phase) return;
  const route = world.byId.get(chosen.req);
  const stage = route?.stops.find(s => s.id === chosen.phase);
  if (!route || !stage) return;
  const branch = stage.branches.find(b => b.id === chosen.task);
  return { route, stage, branch };
}

/** A date-only deadline anchors one mark. Only the source can give a task a
 * duration. An undated task can still have observed events, or neither. */
export function schedule(v: View, t: Task) {
  const history = v.taskHistory.get(t.id) ?? [];
  const runs = v.testRuns.get(t.id) ?? [];
  const start = v.atDay(v.eventsByTask.get(t.id)?.at);
  const plan = t.plannedDate ? day(t.plannedDate) : undefined;
  const actual = t.actualDate ? day(t.actualDate) : undefined;
  const end = actual ?? plan;
  const interval = taskInterval(v, t);
  const points = [start, plan, actual, interval?.from, interval?.to, ...history.map(e => v.atDay(e.at))]
    .filter((n): n is number => n !== undefined && Number.isFinite(n));
  return { start, plan, actual, end, history, runs, points, interval };
}

export function phaseExtent(v: View, focus: Focus) {
  const { route, stage, branch } = focus;
  const tasks = branch ? [branch] : stage.branches;
  const times = tasks.flatMap(b => schedule(v, b.source).points);
  if (!branch) times.push(...stage.timing.limits);
  if (stage.date) times.push(day(stage.date));
  // A nearby design revision, work result or advisory belongs on this same
  // clock. A years-old reference must not flatten a week of current work.
  const context = tasks.flatMap(b => b.leaves.flatMap(l => {
    if (!branch && relevance(v, stage, b, l) === 'reference') return [];
    const n = v.atDay(observedAt(v, l));
    return n === undefined ? [] : [n];
  }));
  if (times.length) {
    const l = Math.min(...times), r = Math.max(...times), span = Math.max(r - l, branch ? 2 : 3.4);
    times.push(...context.filter(n => n >= l - span && n <= r + span));
  } else times.push(...context);
  // Keep an undated branch in the context of its parent. Do not place it
  // at a synthetic start, the observation date or a neighbour's deadline.
  if (!times.length) times.push(route.center.x / unit);
  return { first: Math.min(...times), last: Math.max(...times) };
}

export function phaseWindow(v: View, size: Size, focus: Focus, timeScale: number) {
  const { route, branch } = focus;
  const extent = phaseExtent(v, focus);
  // A brief source window deserves an hour-level view. The milestone
  // and distant materials remain reachable through the full pan extent.
  const period = focus.stage.timing.actual?.band ?? focus.stage.timing.plan?.band;
  const brief = !branch && period?.precision === 'minute' && period.to - period.from < 1;
  const first = brief ? period.from : extent.first, last = brief ? period.to : extent.last;
  const margin = size.width < 600 ? 56 : 122;
  const usable = Math.max(size.width * .6, size.width - margin * 2);
  const px = brief ? usable / Math.max(1 / 48, last - first)
    : Math.min(branch ? 298 : 187, usable / Math.max(branch ? 2 : 3.4, last - first));
  // Preserve the independent ruler setting across business gestures.
  // Adjust its multiplier only if the spatial lens reaches its limits.
  const natural = px / (unit * timeScale);
  const z = clamp(natural, .7, 7.2);
  const time = savedTime(z === natural ? timeScale : px / (unit * z), z);
  return { x: (first + last) / 2 * unit, y: route.center.y, z, time };
}

export function completion(v: View, p: Phase) {
  const count = p.tasks.length;
  const finished = p.tasks.filter(t => t.state === 'done').length;
  if (!count) return msg('暂无分项');
  if (p.kind !== 'verification') return finished + ' / ' + count + msg(' 项完成');
  const passed = p.tasks.filter(t => v.checks.get(t.id)?.result === 'passed').length;
  return passed + ' / ' + count + msg(' 项通过');
}

function verificationSummary(v: View, tasks: readonly Task[]) {
  const blockers: Array<{ task: Task; outcome: string }> = [];
  let passed = 0, failed = 0, blocked = 0, active = 0, pending = 0, mixed = 0, unresolved = 0;
  for (const task of tasks) {
    const result = v.checks.get(task.id)?.result ?? (task.state === 'done' ? 'unresolved' : task.state);
    if (result === 'passed') { passed += 1; continue; }
    if (result === 'failed') failed += 1;
    else if (result === 'mixed') mixed += 1;
    else if (result === 'unresolved') unresolved += 1;
    else if (result === 'blocked') blocked += 1;
    else if (result === 'active') active += 1;
    else pending += 1;
    blockers.push({ task, outcome: v.result(task) });
  }
  return { total: tasks.length, passed, failed, blocked, active, pending, mixed, unresolved, blockers };
}

/** Coverage summary for the verification map itself: how many items have an
 * observed conclusion, how many are still open, and their current outcomes.
 * It never turns a blocked/active/unknown item into a pass. */
export function verificationCoverage(v: View, requirementId: string, phaseId: string) {
  const phase = v.req.get(requirementId)?.phases.find(p => p.id === phaseId);
  if (!phase || phase.kind !== 'verification' || !phase.tasks.length) return;
  return { phaseId, phaseTitle: phase.title, ...verificationSummary(v, phase.tasks) };
}

/** What needs attention before opening a verification phase. */
export function verificationRisk(v: View, requirement: string, phase?: Phase) {
  const summary = phase && verificationCoverage(v, requirement, phase.id);
  if (!summary) return '';
  return [summary.failed && summary.failed + msg(' 未通过'), summary.mixed && msg('结果不一致'),
    summary.unresolved && msg('结果待核'), summary.blocked && summary.blocked + msg(' 受阻')].filter(Boolean).join(' · ');
}

/** A verification phase can be parallel, after the release in source order
 * or only partially required. Render the declared subset and keep each
 * referenced phase reachable. Never infer a gate from adjacency. */
export function releaseReadiness(v: View, requirementId: string, releasePhaseId: string) {
  const release = v.phases.get(releasePhaseId);
  const check = v.releases.get(releasePhaseId);
  if (!release || release.kind !== 'release' || release.requirementId !== requirementId || !check) return;
  const selected = new Set(check.testIds);
  const groups = v.req.get(requirementId)!.phases.flatMap(phase => {
    if (phase.kind !== 'verification') return [];
    const tasks = phase.tasks.filter(t => selected.has(t.id));
    return tasks.length ? [{ phase, tasks, passed: tasks.filter(t => v.checks.get(t.id)?.result === 'passed').length }] : [];
  });
  const summary = verificationSummary(v, groups.flatMap(group => group.tasks));
  const other = check.otherTaskIds.flatMap(id => {
    const task = v.tasks.get(id);
    return task && task.requirementId === requirementId && task.state !== 'done'
      ? [{ task, outcome: v.result(task) }] : [];
  });
  if (summary.total !== check.testIds.length || summary.passed !== check.passed) return;
  return { ...summary, groups, other, coverage: check.coverage, unresolvedIds: check.unresolvedIds,
    phaseId: groups.length === 1 ? groups[0].phase.id : releasePhaseId };
}

/** Interpret Shift-wheel as a single adjacent-stage gesture. A small
 * reversal unwinds the preview. Momentum cannot advance another stage. */
export class PhaseGesture {
  private last = -Infinity;
  private distance = 0;
  private committed = false;
  clear() { this.distance = 0; this.committed = false; this.last = -Infinity; }
  feed(delta: number, width: number, now: number) {
    if (now - this.last > 240) this.clear();
    this.last = now;
    if (this.committed) return { progress: 0, step: 0 };
    this.distance += delta;
    const progress = this.distance / clamp(width * .38, 220, 420);
    if (Math.abs(progress) < readyProgress) return { progress, step: 0 };
    this.committed = true;
    return { progress: 0, step: Math.sign(progress) };
  }
}
