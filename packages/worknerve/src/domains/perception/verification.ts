import type {
  NextGenEvent, NextGenPrerequisite, NextGenReleaseCheck, NextGenRequirement, NextGenSourceSnapshot,
  NextGenTask, NextGenTestCheck, NextGenTestOutcome, NextGenVerification
} from '@worknerve/contracts/nextgen';

type Input = Pick<NextGenSourceSnapshot, 'requirements' | 'edges' | 'events' | 'observedAt'>;

function checkTask(task: NextGenTask, events: NextGenEvent[]): NextGenTestCheck {
  // Only the source observation is a cutoff. A later wall clock, a repair
  // or an Agent comment cannot make a run current or change its outcome.
  const groups = new Map<string, NextGenEvent[]>();
  for (const run of events.sort((a, b) => Date.parse(b.at!) - Date.parse(a.at!) || b.id.localeCompare(a.id))) {
    const key = JSON.stringify([run.environment?.trim() ? run.environment : null, run.version?.trim() ? run.version : null]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(run);
  }
  const scopes = [...groups.values()].map(runs => {
    const latest = runs[0];
    const environment = latest.environment?.trim() ? latest.environment : undefined;
    const version = latest.version?.trim() ? latest.version : undefined;
    // Missing fields cannot prove that a later run superseded a failure.
    // Tied instants may have different UTC offsets. IDs never break a verdict tie.
    const conflict = runs.some(run => run.type !== latest.type &&
      (!environment || !version || Date.parse(run.at!) === Date.parse(latest.at!)));
    const outcome = conflict ? 'unresolved' : latest.type === 'test-passed' ? 'passed' : 'failed';
    return { ...(environment ? { environment } : {}), ...(version ? { version } : {}),
      outcome, runIds: runs.map(run => run.id) } as const;
  });
  const results = new Set(scopes.map(scope => scope.outcome));
  const observed: NextGenTestOutcome = results.size === 1 ? scopes[0].outcome
    : results.has('passed') && results.has('failed') ? 'mixed' : 'unresolved';
  return { taskId: task.id, observed, result: task.state === 'done' ? observed : task.state, scopes };
}

// The execution of a test and its result are independent. A cancelled,
// conflicting or out-of-scope reference is never proof of completion.
function inputStatus(task: NextGenTask | undefined, test?: NextGenTestCheck): NextGenPrerequisite['status'] {
  if (!task || task.state === 'unknown' || task.state === 'cancelled') return 'unresolved';
  if (task.state === 'blocked') return 'blocked';
  if (task.state !== 'done') return 'open';
  if (!test || test.result === 'passed') return 'finished';
  return test.result === 'failed' ? 'failed' : 'unresolved';
}

function declaredInputs(task: NextGenTask, edges: ReadonlyMap<string, Set<string>>) {
  return new Set([...task.dependsOn, ...(edges.get(task.id) ?? [])]);
}

function taskInputs(tasks: ReadonlyMap<string, NextGenTask>, edges: ReadonlyMap<string, Set<string>>,
  checks: ReadonlyMap<string, NextGenTestCheck>) {
  const inputs: NextGenPrerequisite[] = [];
  for (const task of tasks.values()) {
    const ids = declaredInputs(task, edges);
    for (const id of [...ids].sort()) {
      inputs.push({ taskId: task.id, targetId: id, status: inputStatus(tasks.get(id), checks.get(id)) });
    }
  }
  return inputs;
}

function releaseChecks(r: NextGenRequirement, edges: ReadonlyMap<string, Set<string>>,
  local: ReadonlyMap<string, NextGenTask>, checks: ReadonlyMap<string, NextGenTestCheck>): NextGenReleaseCheck[] {
  const phases = new Map(r.phases.map(p => [p.id, p]));
  const tasks = [...local.values()];
  return r.phases.filter(p => p.kind === 'release').map(release => {
    const targets = new Set(edges.get(release.id));
    for (const step of release.tasks) {
      for (const id of declaredInputs(step, edges)) targets.add(id);
    }
    const tests = new Set<string>(), other = new Set<string>(), unresolvedIds: string[] = [];
    for (const id of targets) {
      const t = local.get(id), phase = phases.get(id);
      // Internal steps describe the decision itself. Do not follow their
      // links recursively or expand another requirement in a broader read.
      if (t?.phaseId === release.id) continue;
      if (t) (checks.has(id) ? tests : other).add(id);
      else if (phase?.kind === 'verification' && phase.tasks.length) {
        for (const item of phase.tasks) tests.add(item.id);
      } else unresolvedIds.push(id);
    }
    // Preserve the order of the source items even when edges arrive reversed.
    const testIds = tasks.filter(t => tests.has(t.id)).map(t => t.id);
    const otherTaskIds = tasks.filter(t => other.has(t.id)).map(t => t.id);
    const passed = testIds.filter(id => checks.get(id)?.result === 'passed').length;
    const coverage = !testIds.length || r.coverage === 'unknown' ? 'unknown'
      : unresolvedIds.length || r.coverage === 'partial' ? 'partial' : 'complete';
    return { phaseId: release.id, testIds, otherTaskIds, unresolvedIds, passed, coverage };
  });
}

/** Consumer-neutral read model. It has neither storage nor release authority. */
export function nextGenVerification(input: Input): NextGenVerification {
  const cutoff = Date.parse(input.observedAt);
  const runs = new Map<string, NextGenEvent[]>();
  const edges = new Map<string, Set<string>>();
  for (const e of input.events) {
    if (!e.objectId || !e.source?.trim() || !e.at || !(Date.parse(e.at) <= cutoff)
      || (e.type !== 'test-passed' && e.type !== 'test-failed')) continue;
    if (!runs.has(e.objectId)) runs.set(e.objectId, []);
    runs.get(e.objectId)!.push(e);
  }
  for (const edge of input.edges) if (edge.kind === 'dependsOn') {
    if (!edges.has(edge.from)) edges.set(edge.from, new Set());
    edges.get(edge.from)!.add(edge.to);
  }
  const checks: NextGenTestCheck[] = [], releases: NextGenReleaseCheck[] = [], prerequisites: NextGenPrerequisite[] = [];
  for (const r of input.requirements) {
    const local = new Map<string, NextGenTestCheck>();
    for (const phase of r.phases) if (phase.kind === 'verification') {
      for (const task of phase.tasks) {
        const events = runs.get(task.id)?.filter(e => e.requirementId === r.id) ?? [];
        local.set(task.id, checkTask(task, events));
      }
    }
    checks.push(...local.values());
    const tasks = new Map(r.phases.flatMap(phase => phase.tasks.map(task => [task.id, task] as const)));
    prerequisites.push(...taskInputs(tasks, edges, local));
    releases.push(...releaseChecks(r, edges, tasks, local));
  }
  return { checks, releases, prerequisites };
}
