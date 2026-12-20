import { nextGenScheduleIssue } from '@worknerve/contracts/nextgen';
import type { BusinessTarget, NextGenRequirement, NextGenWorkspaceSnapshot, WorkSummary } from '@worknerve/contracts/nextgen';
import { deliveredSummary, workSummary } from '../domains/binding/index.ts';
import { githubEvidence } from '../domains/context/github.ts';
import { nextGenVerification } from '../domains/perception/verification.ts';
import { canonicalJsonText } from '../domains/adapter/nextgen.ts';

type Cursor = { version: number; digest: string; review: number | null };
type Snapshot = NextGenWorkspaceSnapshot;
type Point = { fields: Record<string, unknown>; requirement?: NextGenRequirement };

// A comparison never traverses from one selected object to another. Only
// field names and current, still-authorized evidence leave this module.
function business(facts: WorkSummary, requirement: NextGenRequirement): Point | undefined {
  if (facts.scheduleCoverage !== 'complete' || nextGenScheduleIssue(requirement)) return;
  const { target, verification } = facts;
  const ref = target.reference;
  return { requirement, fields: {
    '目标名称': target.title, '所属需求': target.requirement, '目标状态': facts.state,
    '任务来源': ref && [ref.source, ref.number, ref.revision, !!ref.stale],
    '计划日期': facts.plannedDate, '交付日': facts.currentPlan,
    '验证结果': verification, '覆盖范围': facts.coverage
  } };
}

function historical(snapshot: Snapshot, target: BusinessTarget, requested?: number): Point | undefined {
  if (snapshot.repository) {
    const fields = githubEvidence(snapshot, target, requested);
    return fields && { fields };
  }
  const requirement = snapshot.requirements.find(r => r.id === target.requirementId);
  if (!requirement) return;
  const assessment = nextGenVerification({ ...snapshot, requirements: [requirement] });
  const before = workSummary({ requirement, version: snapshot.version, observedAt: snapshot.observedAt,
    sourceRevision: snapshot.sourceRevision, related: { events: snapshot.events } }, target, assessment);
  return before && business(before, requirement);
}

function extendsPlan(old: NextGenRequirement, next: NextGenRequirement) {
  return old.originalPlan === next.originalPlan && old.changes.length <= next.changes.length &&
    old.changes.every((entry, i) => canonicalJsonText(entry) === canonicalJsonText(next.changes[i])) &&
    next.changes.slice(old.changes.length).every(entry => entry.basis && entry.occurredAt);
}

// Bound historical reads per request. Across a gap, changed semantics or
// incomplete coverage, give current facts and establish a fresh checkpoint.
export function compareDelivered(facts: WorkSummary, target: BusinessTarget,
  current: NextGenRequirement | Snapshot, cursor: Cursor | undefined, review: number | null,
  read: (version: number) => Snapshot | undefined, requested?: number) {
  const point = 'requirements' in current ? historical(current, target, requested) : business(facts, current);
  const uncertain = () => deliveredSummary(facts, 'unknown');
  if (!point) return uncertain();
  if (!cursor) return deliveredSummary(facts, 'initial');
  const from = cursor.version;
  if (cursor.review !== review || from < 1 || from > facts.version || facts.version - from > 16) return uncertain();
  const modified = new Set<string>();
  let previous: Point | undefined;
  let count = 0;
  for (let v = from; v <= facts.version; v++) {
    let sample = point;
    if (v !== facts.version) {
      const snapshot = read(v);
      if (!snapshot || snapshot.version !== v || (v === from && snapshot.digest !== cursor.digest)) return uncertain();
      const old = historical(snapshot, target, requested);
      if (!old || !!old.requirement !== !!point.requirement) return uncertain();
      sample = old;
    }
    if (!previous) count = sample.requirement?.changes.length ?? 0;
    else {
      if (previous.requirement && sample.requirement && !extendsPlan(previous.requirement, sample.requirement))
        return uncertain();
      for (const name of Object.keys(point.fields)) {
        if (canonicalJsonText(previous.fields[name]) !== canonicalJsonText(sample.fields[name])) modified.add(name);
      }
    }
    previous = sample;
  }
  const edits = point.requirement?.changes.slice(count) ?? [];
  if (edits.length) modified.add('交付日');
  if (!modified.size && (facts.target.reference?.stale || facts.verification?.omitted ||
      facts.verification?.items.some(v => v.scope?.reason))) return uncertain();
  return deliveredSummary(facts, modified.size ? 'new' : 'none', from, [...modified], edits);
}
