import type {
  NextGenEvent, NextGenPrerequisite, NextGenReleaseCheck, NextGenRequirement, NextGenRequirementContext, NextGenSourceSnapshot,
  NextGenTask, NextGenTestCheck, NextGenTestOutcome, NextGenVerification
} from '@worknerve/contracts/nextgen';

type Input = Pick<NextGenSourceSnapshot, 'requirements' | 'edges' | 'events' | 'observedAt' | 'testSources'>;

function checkTask(task: NextGenTask, events: NextGenEvent[], disconnected: ReadonlySet<string>): NextGenTestCheck {
  // Only the source observation is a cutoff. A later wall clock, a repair
  // or an Agent comment cannot make a run current or change its outcome.
  const groups = new Map<string, NextGenEvent[]>();
  for (const run of events.sort((a, b) => Date.parse(b.at!) - Date.parse(a.at!) || b.id.localeCompare(a.id))) {
    // Old single-target observations use the task itself. An explicit
    // target is never equal to that implicit scope, even with the same ID.
    const key = JSON.stringify([run.source, run.targetId, run.environment?.trim() ? run.environment : null,
      run.version?.trim() ? run.version : null]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(run);
  }
  const scopes = [...groups.values()].map(runs => {
    const latest = runs[0];
    const environment = latest.environment?.trim() ? latest.environment : undefined;
    const version = latest.version?.trim() ? latest.version : undefined;
    // Missing fields cannot prove that a later run superseded a failure.
    // Tied instants may have different UTC offsets. IDs never break a verdict tie.
    const failure = runs.find(run => run.type === 'test-failed');
    const reason: NextGenTestCheck['scopes'][number]['reason'] = disconnected.has(latest.source!) ? 'disconnected'
      : (!environment || !version) && runs.some(run => run.type === 'test-passed') ? 'incomplete'
      : runs.some(run => run.type !== latest.type && Date.parse(run.at!) === Date.parse(latest.at!)) ? 'conflict'
      : undefined;
    const outcome = reason ? 'unresolved' : latest.type === 'test-passed' ? 'passed' : 'failed';
    return { source: latest.source!, ...(latest.targetId && { targetId: latest.targetId }),
      ...(environment ? { environment } : {}), ...(version ? { version } : {}),
      ...(reason && { reason }), ...(failure && { lastFailureId: failure.id }),
      ...(failure && outcome === 'passed' && { recoveredBy: latest.id }),
      outcome, runIds: runs.map(run => run.id) } as const;
  });
  const results = new Set(scopes.map(scope => scope.outcome));
  const observed: NextGenTestOutcome = results.size === 1 ? scopes[0].outcome
    : results.has('passed') && results.has('failed') ? 'mixed' : 'unresolved';
  return { taskId: task.id, phaseId: task.phaseId, observed, result: task.state === 'done' ? observed : task.state, scopes };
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

export function branchVerification(branch: Pick<NextGenRequirementContext, 'requirement' | 'observedAt' | 'edges' | 'related'>) {
  return nextGenVerification({ observedAt: branch.observedAt, requirements: [branch.requirement], edges: branch.edges,
    testSources: branch.related.testSources, events: branch.related.events });
}

// Bind each eligible event to the verification task in its own observation.
// Older publishers did not include phase IDs, native numbers or a feed list.
function verificationRuns(input: Input) {
  const cutoff = Date.parse(input.observedAt);
  const cutoffs = new Map(input.testSources?.map(s => [s.source, Math.min(cutoff, Date.parse(s.observedAt))]));
  const runs = new Map<string, { requirementId: string; phaseId: string; events: NextGenEvent[] }>();
  for (const r of input.requirements) for (const phase of r.phases) if (phase.kind === 'verification') {
    for (const task of phase.tasks) runs.set(task.id, { requirementId: r.id, phaseId: phase.id, events: [] });
  }
  for (const e of input.events) {
    if (!e.objectId || !e.source?.trim() || !e.at || !(Date.parse(e.at) <= (cutoffs.get(e.source) ?? cutoff))
      || (e.type !== 'test-passed' && e.type !== 'test-failed')) continue;
    const task = runs.get(e.objectId);
    if (task && task.requirementId === e.requirementId && (!e.phaseId || e.phaseId === task.phaseId)) task.events.push(e);
  }
  return runs;
}

/** Complete observations retain the evidence behind prior verdicts. An
 * optional native number can enrich a run but never replace its event ID. */
export function continuesTestFeeds(prior: Input, next: Input) {
  const feeds = new Map(next.testSources?.map(s => [s.source, s]));
  for (const old of prior.testSources ?? []) {
    const current = feeds.get(old.source);
    if (!current || Date.parse(current.observedAt) < Date.parse(old.observedAt) ||
        (old.state === 'disconnected' && current.state === 'current' &&
          Date.parse(current.observedAt) === Date.parse(old.observedAt))) return false;
  }
  const runs = verificationRuns(next);
  for (const [id, priorTask] of verificationRuns(prior)) {
    if (!priorTask.events.length) continue;
    const task = runs.get(id);
    if (!task || task.phaseId !== priorTask.phaseId || task.requirementId !== priorTask.requirementId) return false;
    const events = new Map(task.events.map(e => [e.id, e]));
    for (const old of priorTask.events) {
      const run = events.get(old.id);
      if (!run || run.source !== old.source || run.type !== old.type || run.targetId !== old.targetId ||
          (old.attemptId && run.attemptId !== old.attemptId) || Date.parse(run.at!) !== Date.parse(old.at!) ||
          run.environment !== old.environment || run.version !== old.version) return false;
    }
  }
  return true;
}

export type VerificationEpistemicState = 'blind' | 'drifted' | 'unknown' | 'clean';

/**
 * Pure ADR 0007 §3.1 anti-masking predicate: returns true when a verified
 * `test-failed` run exists and has NOT been recovered by a verified pass,
 * even if the test feed later became disconnected or stale.
 */
export function hasKnownUnresolvedTestFailure(check: NextGenTestCheck): boolean {
  if (check.observed === 'failed' || check.observed === 'mixed') return true;
  return check.scopes.some(
    scope => scope.outcome === 'failed' || (Boolean(scope.lastFailureId) && !scope.recoveredBy)
  );
}

/**
 * Pure MECE 4-state epistemic classification (Blind > Drifted > Unknown > Clean)
 * for a verification check. Disconnection or staleness NEVER hides or downgrades
 * a known unrecovered test failure to 'unknown' or 'clean'.
 */
export function classifyVerificationEpistemicState(
  check: NextGenTestCheck,
  options?: Readonly<{ inScope?: boolean; stale?: boolean }>
): VerificationEpistemicState {
  if (options?.inScope === false) return 'blind';
  if (hasKnownUnresolvedTestFailure(check)) return 'drifted';
  if (
    options?.stale === true ||
    check.observed === 'unresolved' ||
    check.scopes.length === 0 ||
    check.scopes.some(s => s.reason === 'disconnected' || s.reason === 'incomplete' || s.reason === 'conflict')
  ) {
    return 'unknown';
  }
  return 'clean';
}

/** Consumer-neutral read model. It has neither storage nor release authority. */
export function nextGenVerification(input: Input): NextGenVerification {
  const runs = verificationRuns(input);
  const disconnected = new Set(input.testSources?.filter(s => s.state === 'disconnected').map(s => s.source));
  const edges = new Map<string, Set<string>>();
  for (const edge of input.edges) if (edge.kind === 'dependsOn') {
    if (!edges.has(edge.from)) edges.set(edge.from, new Set());
    edges.get(edge.from)!.add(edge.to);
  }
  const checks: NextGenTestCheck[] = [], releases: NextGenReleaseCheck[] = [], prerequisites: NextGenPrerequisite[] = [];
  for (const r of input.requirements) {
    const local = new Map<string, NextGenTestCheck>();
    for (const phase of r.phases) if (phase.kind === 'verification') {
      for (const task of phase.tasks) {
        local.set(task.id, checkTask(task, runs.get(task.id)!.events, disconnected));
      }
    }
    checks.push(...local.values());
    const tasks = new Map(r.phases.flatMap(phase => phase.tasks.map(task => [task.id, task] as const)));
    prerequisites.push(...taskInputs(tasks, edges, local));
    releases.push(...releaseChecks(r, edges, tasks, local));
  }
  return { checks, releases, prerequisites };
}
