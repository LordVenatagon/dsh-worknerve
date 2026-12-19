import { nextGenChangeKeys, nextGenDeadlineState, nextGenScheduleIssue } from '@worknerve/contracts/nextgen';
import type {
  NextGenDeadline, NextGenNotice, NextGenOutlook, NextGenWorkspaceSnapshot
} from '@worknerve/contracts/nextgen';

// Convert business dates to ordinal numbers. A 23/25-hour day counts as
// one calendar day; a calendar exception does not move a commitment.
function ordinal(date: string) {
  const [year, month, day] = date.split('-').map(Number);
  const y = year - Number(month < 3);
  const m = (month + 9) % 12;
  return 365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400)
    + Math.floor((153 * m + 2) / 5) + day;
}

export function businessDateFormatter(zone: string) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' });
}

/** The exercise clock starts with the provider's observation. Moving it
 * reassesses the same authorized facts and does not create an occurrence. */
export function nextGenOutlook(snapshot: Pick<NextGenWorkspaceSnapshot, 'observedAt' | 'businessTimeZone' | 'requirements'>,
  evaluation: number | string = snapshot.observedAt, clock?: NextGenOutlook['clock']): NextGenOutlook {
  const date = businessDateFormatter(snapshot.businessTimeZone).format(new Date(evaluation));
  const today = ordinal(date);
  const deadlines: NextGenDeadline[] = [];
  for (const r of snapshot.requirements) {
    if (r.lifecycle !== 'active' || r.scheduleCoverage === 'unknown') continue;
    let daysAfterNextNode: number | undefined;
    const add = (kind: NextGenDeadline['kind'], targetId: string, when: string, distance?: number) => {
      const due = ordinal(when);
      const days = due - today;
      deadlines.push(Object.freeze({ requirementId: r.id, targetId, kind, date: when, days,
        state: nextGenDeadlineState(days),
        ...(distance !== undefined ? { daysAfterNextNode: distance } : {}) }));
    };
    // A phase's planned start is not automatically an end date. Only a
    // positively identified open next milestone gets a countdown.
    for (const phase of r.phases) {
      if (phase.state !== 'next' || phase.actualDate) continue;
      const next = r.nextNode?.id === phase.id ? r.nextNode : undefined;
      if (next && (next.state && next.state !== 'next'
        || next.plannedDate && phase.plannedDate && next.plannedDate !== phase.plannedDate)) continue;
      const when = next?.plannedDate ?? phase.plannedDate;
      if (when) {
        add('node', phase.id, when);
        if (next?.plannedDate === when && r.scheduleCoverage === 'complete' && r.coverage === 'complete')
          daysAfterNextNode = ordinal(r.currentPlan) - ordinal(when);
      }
    }
    if (!nextGenScheduleIssue(r)) add('delivery', r.id, r.currentPlan, daysAfterNextNode);
  }
  deadlines.sort((a, b) => a.days - b.days || a.targetId.localeCompare(b.targetId));
  return Object.freeze({ date, deadlines: Object.freeze(deadlines), ...(clock ? { clock } : {}) });
}
type Occurrence = Pick<NextGenNotice, 'kind' | 'id'> & { identity: string; at: string; visible: boolean; provisional?: string };

/** The adapter has already validated these references. Identities stay
 * stable when source ordering changes; the current locator may change. */
function occurrences(view: NextGenWorkspaceSnapshot) {
  const result = new Map<string, Occurrence>();
  const cutoff = Date.parse(view.observedAt);
  function add(kind: Occurrence['kind'], id: string, parts: readonly unknown[], at?: string, provisional?: string) {
    if (!at) return;
    const identity = JSON.stringify([kind, ...parts]);
    result.set(identity, { kind, id, identity, at, provisional, visible: Date.parse(at) <= cutoff });
  }
  const documents = new Set<string>();
  const tasks = new Set<string>();
  for (const r of view.requirements) {
    nextGenChangeKeys(r).forEach(({ exact, provisional }, i) =>
      add('change', r.id + '/change/' + i, exact, r.changes[i].occurredAt,
        provisional && JSON.stringify(['change', ...provisional])));
    for (const p of r.phases) for (const t of p.tasks) {
      tasks.add(t.id);
      for (const d of t.relatedDocumentIds) documents.add(d);
    }
  }
  const ids = new Set([...tasks, ...view.requirements.flatMap(r => [r.id, ...r.phases.map(p => p.id)])]);
  for (const d of view.documents) if (documents.has(d.id) || d.links.some(id => ids.has(id)))
    add('document', d.id, [d.id, d.version, d.updatedAt], d.updatedAt);
  for (const e of view.events) if (e.requirementId) add('event', e.id, [e.id], e.at);
  for (const e of view.evidence) add('evidence', e.id, [e.id, e.version, e.observedAt], e.observedAt);
  for (const a of view.agentActivities) if (a.requirementId || (a.objectId && tasks.has(a.objectId)))
    add('activity', a.id, [a.id, a.status, a.at], a.at);
  return result;
}

export function nextGenArrivals(before: NextGenWorkspaceSnapshot | undefined, now: NextGenWorkspaceSnapshot,
  attentionThrough = -Infinity) {
  const current = occurrences(now);
  const previous = before && occurrences(before);
  const lower = before ? Math.max(attentionThrough, Date.parse(before.observedAt)) : Infinity;
  // Do not manufacture new arrivals on bootstrap, historical backfill or
  // on a clock-only reassessment. Removed records lose their pending state.
  // A correction to the observation clock can temporarily put a retained
  // source occurrence in the future. Keep its receipt, but suspend display.
  const added: Occurrence[] = [];
  const enriched = new Map<string, Occurrence>();
  for (const o of current.values()) {
    if (previous?.has(o.identity)) continue;
    if (o.provisional && previous?.get(o.provisional)?.provisional === o.provisional) {
      // Only enrichment of an unambiguous, previously unproven event.
      // Never match two different source IDs or synthesize a new receipt.
      enriched.set(o.provisional, o);
    } else if (o.visible && Date.parse(o.at) > lower) added.push(o);
  }
  return { current, enriched, added };
}
