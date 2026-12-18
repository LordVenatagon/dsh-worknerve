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
  const points = [start, plan, actual, ...history.map(e => v.atDay(e.at))]
    .filter((n): n is number => n !== undefined && Number.isFinite(n));
  return { start, plan, actual, end, history, runs, points };
}

export function phaseWindow(v: View, size: Size, focus: Focus, timeScale: number) {
  const { route, stage, branch } = focus;
  const tasks = branch ? [branch] : stage.branches;
  const times = tasks.flatMap(b => schedule(v, b.source).points);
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
  const first = Math.min(...times), last = Math.max(...times);
  const margin = size.width < 600 ? 56 : 122;
  const usable = Math.max(size.width * .6, size.width - margin * 2);
  const px = Math.min(branch ? 298 : 187, usable / Math.max(branch ? 2 : 3.4, last - first));
  // Preserve the independent ruler setting across business gestures.
  // Adjust its multiplier only if the spatial lens reaches its limits.
  const natural = px / (unit * timeScale);
  const z = clamp(natural, .7, 7.2);
  const time = z === natural ? timeScale : clamp(px / (unit * z), .5, 3.5);
  return { x: (first + last) / 2 * unit, y: route.center.y, z, time };
}

export function completion(v: View, p: Phase) {
  const count = p.tasks.length;
  const finished = p.tasks.filter(t => t.state === 'done').length;
  if (!count) return '暂无分项';
  if (p.kind !== 'verification') return finished + ' / ' + count + ' 项完成';
  const labels = p.tasks.map(v.result);
  const passed = labels.filter(s => s === '通过').length;
  return passed + ' / ' + count + ' 项通过';
}

export type ReleaseReadiness = {
  phaseId: string; phaseTitle: string; total: number; passed: number; failed: number;
  blocked: number; active: number; pending: number; mixed: number; unresolved: number;
  blockers: Array<{ task: Task; outcome: string }>;
};

function verificationSummary(v: View, phase: Phase): ReleaseReadiness {
  const blockers: Array<{ task: Task; outcome: string }> = [];
  let passed = 0, failed = 0, blocked = 0, active = 0, pending = 0, mixed = 0, unresolved = 0;
  for (const task of phase.tasks) {
    const outcome = v.result(task);
    if (outcome === '通过') passed += 1;
    else {
      if (outcome === '未通过') failed += 1;
      else if (outcome === '结果不一致') mixed += 1;
      else if (outcome === '结果待核') unresolved += 1;
      else if (outcome === '受阻') blocked += 1;
      else if (outcome === '进行中') active += 1;
      else pending += 1;
      blockers.push({ task, outcome });
    }
  }
  return { phaseId: phase.id, phaseTitle: phase.title, total: phase.tasks.length,
    passed, failed, blocked, active, pending, mixed, unresolved, blockers };
}

/** Coverage summary for the verification map itself: how many items have an
 * observed conclusion, how many are still open, and their current outcomes.
 * It never turns a blocked/active/unknown item into a pass. */
export function verificationCoverage(v: View, requirementId: string, phaseId: string): ReleaseReadiness | undefined {
  const phase = v.req.get(requirementId)?.phases.find(p => p.id === phaseId);
  if (!phase || phase.kind !== 'verification' || !phase.tasks.length) return;
  return verificationSummary(v, phase);
}

/** What needs attention before opening a verification phase. */
export function verificationRisk(v: View, requirement: string, phase?: Phase) {
  const summary = phase && verificationCoverage(v, requirement, phase.id);
  if (!summary) return '';
  return [summary.failed && summary.failed + ' 未通过', summary.mixed && '结果不一致',
    summary.unresolved && '结果待核', summary.blocked && summary.blocked + ' 受阻'].filter(Boolean).join(' · ');
}

/** The release phase only reports readiness derived from the observed
 * verification items before it. It is not an approval or a new business fact;
 * absent verification keeps the answer unknown instead of assuming green. */
export function releaseReadiness(v: View, requirementId: string, releasePhaseId: string): ReleaseReadiness | undefined {
  const requirement = v.req.get(requirementId);
  if (!requirement) return;
  const releaseIndex = requirement.phases.findIndex(p => p.id === releasePhaseId);
  if (releaseIndex < 0 || requirement.phases[releaseIndex].kind !== 'release') return;
  let verification: Phase | undefined;
  for (let i = releaseIndex - 1; i >= 0; i--) {
    if (requirement.phases[i].kind === 'verification') { verification = requirement.phases[i]; break; }
  }
  if (!verification?.tasks.length) return;
  return verificationSummary(v, verification);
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
    if (Math.abs(progress) < .6) return { progress, step: 0 };
    this.committed = true;
    return { progress: 0, step: Math.sign(progress) };
  }
}
