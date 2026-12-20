import { nextGenScheduleIssue } from '@worknerve/contracts/nextgen';
import type { Owner } from '@worknerve/contracts/structure';
import type { BindingAction, BusinessTarget, NextGenRequirement, NextGenEvent, NextGenVerification, ScheduleReview, WorkSummary } from '@worknerve/contracts/nextgen';

export const owner = { id: 'binding', kind: 'domain', design: 'DD07' } as const satisfies Owner;

// The general structure probe has neither a host identity nor an authorized
// business view. Only a trusted NextGen composition can open a binding scope.
export function checkAvailability() {
  return { status: 'unavailable' } as const;
}

export function targetKey(t: BusinessTarget) {
  return JSON.stringify([t.requirementId, t.kind, t.id]);
}

export function resolveTarget(r: NextGenRequirement, t: BusinessTarget) {
  if (r.id !== t.requirementId) return;
  if (t.kind === 'requirement') return t.id === r.id ? { title: r.title, state: r.lifecycle } : undefined;
  const node = t.kind === 'phase' ? r.phases.find(p => p.id === t.id) :
    t.kind === 'task' ? r.phases.flatMap(p => p.tasks).find(item => item.id === t.id) : undefined;
  if (node?.requirementId !== r.id) return;
  return { title: node.title, state: node.state, plannedDate: node.plannedDate,
    ...('reference' in node && node.reference ? { reference: node.reference } : {}) };
}

// Relating is not selecting. Revoking the primary never promotes a peer.
export function transition(action: BindingAction, linked: boolean, primary: boolean) {
  switch (action) {
    case 'attach': return !linked ? 'add' : undefined;
    case 'focus': return primary ? undefined : linked ? 'select' : 'add-and-select';
    case 'clear': return primary ? 'unselect' : undefined;
    case 'detach': return linked ? primary ? 'remove-and-unselect' : 'remove' : undefined;
  }
}

const fits = (packet: WorkSummary) => new TextEncoder().encode(JSON.stringify(packet)).length <= 2048;

// Never trim a fact or let a long successful history crowd out current
// failures. Count every selected test before admitting individual details.
function withVerification(packet: WorkSummary, checks: NextGenVerification['checks'], events: readonly NextGenEvent[]) {
  if (!fits(packet)) return;
  if (!checks.length) return packet;
  type Item = NonNullable<WorkSummary['verification']>['items'][number];
  const attempts = new Map(events.map(e => [e.id, e.attemptId ?? e.id]));
  const candidates: Item[] = [];
  for (const { taskId, phaseId, observed, result, scopes } of checks) {
    const check = { taskId, phaseId, observed, result };
    if (!scopes.length) candidates.push(check);
    for (const s of scopes) {
      const { source, targetId, environment, version, outcome, reason } = s;
      candidates.push({ ...check, scope: {
        source, targetId, environment, version, outcome, reason,
        ...(reason !== 'conflict' && reason !== 'incomplete' && { attempt: attempts.get(s.runIds[0]) }),
        ...(s.lastFailureId && { lastFailure: attempts.get(s.lastFailureId) }),
        ...(s.recoveredBy && { recovered: true })
      } });
    }
  }
  const rank = ({ scope }: Item) => scope?.outcome === 'failed' || scope?.reason && scope.lastFailure ? 0
    : scope?.outcome !== 'passed' ? 1 : scope.recovered ? 2 : 3;
  candidates.sort((a, b) => rank(a) - rank(b));
  const items: Item[] = [];
  const verification = { total: checks.length, passed: checks.filter(c => c.result === 'passed').length,
    omitted: candidates.length, items };
  const result = { ...packet, verification };
  // A pre-existing summary can itself nearly fill the packet. Keep the
  // selected target and the count, omitting optional schedule evidence
  // before dropping this verification or losing the original binding.
  if (!fits(result)) {
    delete result.change;
    if (!fits(result)) return packet;
  }
  for (const item of candidates) {
    items.push(item);
    verification.omitted--;
    if (!fits(result)) {
      items.pop();
      verification.omitted++;
      break;
    }
  }
  return result;
}

function publicChange(change: NextGenRequirement['changes'][number]) {
  const basis = change.basis;
  return {
    prior: change.prior, next: change.next, occurredAt: change.occurredAt,
    ...(basis ? { basis: { id: basis.id, label: basis.label, source: basis.source,
      version: basis.version, observedAt: basis.observedAt } } : {})
  };
}

// One selected object and its requirement's latest schedule evidence.
export function workSummary(
  row: { requirement: NextGenRequirement; version: number; sourceRevision: number; observedAt: string;
    related: { events: readonly NextGenEvent[] }; previousRequirement?: NextGenRequirement;
    previousDelivery?: boolean },
  target: BusinessTarget, assessment: NextGenVerification, review?: ScheduleReview, blocked = false
): WorkSummary | undefined {
  const r = row.requirement;
  const selected = resolveTarget(r, target);
  if (!selected) return;
  const scheduleCoverage = blocked || review?.phase === 'pending' || nextGenScheduleIssue(r) ? 'unknown' : r.scheduleCoverage;
  const complete = scheduleCoverage === 'complete';
  const previous = row.previousRequirement;
  const previousDelivery = row.previousDelivery === true;
  let changeState: WorkSummary['changeState'] = previousDelivery ? 'unknown' : 'new';
  let changes = complete ? r.changes : [];
  if (previousDelivery && previous && complete && previous.scheduleCoverage === 'complete') {
    const prefix = previous.changes.every((change, index) => JSON.stringify(change) === JSON.stringify(r.changes[index]));
    if (prefix && r.changes.length >= previous.changes.length) {
      changes = r.changes.slice(previous.changes.length);
      changeState = changes.length ? 'new' : 'none';
    }
  }
  if (!complete) changeState = 'unknown';
  const omittedChanges = Math.max(0, changes.length - 4);
  const boundedChanges = changes.slice(-4).map(publicChange);
  const inputs = new Set(target.kind === 'phase'
    ? assessment.releases.find(release => release.phaseId === target.id)?.testIds
    : assessment.prerequisites?.filter(input => input.taskId === target.id).map(input => input.targetId));
  const verification = target.kind === 'requirement' ? assessment.checks : assessment.checks.filter(check =>
    inputs.has(check.taskId) || (target.kind === 'phase' ? check.phaseId : check.taskId) === target.id);
  const result: WorkSummary = {
    target: { kind: target.kind, id: target.id, requirementId: r.id, title: selected.title, requirement: r.title,
      ...('reference' in selected && selected.reference ? { reference: selected.reference } : {}) },
    state: selected.state, ...(complete && 'plannedDate' in selected && selected.plannedDate ? { plannedDate: selected.plannedDate } : {}),
    ...(complete ? { currentPlan: r.currentPlan } : {}), coverage: r.coverage, scheduleCoverage,
    ...(review && { scheduleReview: review }),
    ...(changeState === 'new' && boundedChanges.length ? { change: boundedChanges.at(-1), changes: boundedChanges,
      ...(omittedChanges ? { omittedChanges } : {}) } : {}),
    changeState,
    ...(changeState !== 'new' ? { ...(changeState === 'none' ? { changes: [] } : {}) } : {}),
    observedAt: row.observedAt, version: row.version, sourceRevision: row.sourceRevision
  };
  return withVerification(result, verification, row.related.events);
}
