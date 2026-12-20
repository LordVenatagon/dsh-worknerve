import { nextGenScheduleIssue } from '@worknerve/contracts/nextgen';
import type { Owner } from '@worknerve/contracts/structure';
import type { BindingAction, BusinessTarget, NextGenRequirement, WorkSummary } from '@worknerve/contracts/nextgen';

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
  return { title: node.title, state: node.state, plannedDate: node.plannedDate };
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

// One selected object and its requirement's latest schedule evidence. Refuse
// oversized facts as a unit. Never infer a missing date or turn unknown into OK.
export function workSummary(
  row: { requirement: NextGenRequirement; version: number; sourceRevision: number; observedAt: string },
  target: BusinessTarget
): WorkSummary | undefined {
  const r = row.requirement;
  const selected = resolveTarget(r, target);
  if (!selected) return;
  const scheduleCoverage = nextGenScheduleIssue(r) ? 'unknown' : r.scheduleCoverage;
  const complete = scheduleCoverage === 'complete';
  const change = complete && r.changes.at(-1);
  const basis = change && change.basis;
  const result: WorkSummary = {
    target: { kind: target.kind, id: target.id, requirementId: r.id, title: selected.title, requirement: r.title },
    state: selected.state, ...(complete && 'plannedDate' in selected && selected.plannedDate ? { plannedDate: selected.plannedDate } : {}),
    ...(complete ? { currentPlan: r.currentPlan } : {}), coverage: r.coverage, scheduleCoverage,
    ...(change ? { change: {
      prior: change.prior, next: change.next, occurredAt: change.occurredAt,
      ...(basis ? { basis: { id: basis.id, label: basis.label, source: basis.source,
        version: basis.version, observedAt: basis.observedAt } } : {})
    } } : {}),
    observedAt: row.observedAt, version: row.version, sourceRevision: row.sourceRevision
  };
  return new TextEncoder().encode(JSON.stringify(result)).length <= 2048 ? result : undefined;
}
