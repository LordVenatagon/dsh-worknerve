import { canonicalJsonText, parseNextGenDate, parseNextGenInstant } from './nextgen.ts';
import { pinReadScope } from './read-unit-key.ts';
import { exactRecord, readReleaseLog, releaseId, type ReleaseObservation, type ReleaseReader } from './release-log.ts';
import { releaseRules, type ReleaseTenant } from './release-rules.ts';

// These are synthetic, compiled interpretations. Neither an incoming record
// nor a preview may select a rule, operation, grant, or authoritative field.
export type ReleaseSource = Readonly<{ operation: 'release.audit.read'; tenant: ReleaseTenant; port: number }>;

function releaseTarget(tenant: ReleaseTenant) {
  if (tenant !== 'orchid' && tenant !== 'cedar') throw new Error('Unknown synthetic release workflow');
  const rule = releaseRules[tenant];
  const ticket = 'R-101', project = rule.project;
  const scope = pinReadScope({
    subject: 'A', accountBinding: tenant + '-reader',
    unit: { packageId: 'worknerve.synthetic.change-desk', packageVersion: '1',
      instanceId: tenant + '-release', sourceInstanceId: tenant, stream: 'release-log',
      capability: 'schedule.read', scope: project + '/' + ticket, cursorContractVersion: '1' }
  }, ['release.audit.read', rule.id]);
  if (!scope) throw new Error('Invalid release binding');
  return Object.freeze({ ...scope, tenant, project, ticket, rule });
}

export function pinReleaseSource(config: ReleaseSource) {
  if (!exactRecord(config, ['operation', 'tenant', 'port']) || config.operation !== 'release.audit.read' ||
    !Number.isSafeInteger(config.port) || config.port < 1 || config.port > 65535)
    throw new Error('Invalid local release operation');
  // The loopback port changes on restart. It is not part of source identity.
  return Object.freeze({ target: releaseTarget(config.tenant), port: config.port });
}

type Target = ReturnType<typeof releaseTarget>;

// The edit, the final audit decision and the current card must corroborate
// one another. In Cedar the identically named plannedDate is for testing.
// A decision alone cannot change a date or complete a requirement.
export function mapRelease(target: Target, observation: ReleaseObservation) {
  const { rule, tenant, project } = target;
  const { sequence, captured, snapshot, records } = observation;
  const [card, edit, audit] = records;
  const fail = (reason: 'workflow' | 'field' | 'conflict' | 'evidence' | 'date', page: number) =>
    ({ status: 'invalid', reason, page } as const);
  if (card.data.process !== rule.process || card.data.state !== rule.state) return fail('workflow', card.page);
  if (edit.data.field !== rule.field) return fail('field', edit.page);
  const prior = parseNextGenDate(edit.data.before), date = parseNextGenDate(edit.data.after);
  if (!prior || !date || prior === date) return fail('date', edit.page);
  if (card.data[rule.field] !== date) return fail('conflict', card.page);
  const proof = audit.data;
  const occurredAt = parseNextGenInstant(proof.time);
  if (!releaseId(edit.data.id) || !releaseId(proof.id) ||
    proof.edit !== edit.data.id || proof.action !== rule.action || proof.sequence !== sequence ||
    !occurredAt || Date.parse(occurredAt) > Date.parse(captured) ||
    typeof proof.reason !== 'string' || !proof.reason.trim() || proof.reason.length > 160 ||
    /[\u0000-\u001f\u007f]/.test(proof.reason)) return fail('evidence', audit.page);
  if (proof.field !== rule.field || proof.before !== prior || proof.after !== date)
    return fail('conflict', audit.page);
  const candidate = Object.freeze({
    status: 'ok' as const, prior, date, sourceRevision: sequence, occurredAt,
    basis: Object.freeze({ id: proof.id, label: proof.reason, observedAt: captured, version: sequence,
      source: 'change-desk/' + tenant + '/' + project + '/' + target.ticket + '/' + rule.field })
  });
  const origin = Object.freeze({ rule: rule.id, field: rule.field, process: rule.process, state: rule.state,
    action: rule.action, snapshot, editId: edit.data.id, auditId: proof.id });
  return { status: 'ok', candidate, origin } as const;
}

export async function readReleaseCandidate(target: Target, read: ReleaseReader) {
  const unit = await readReleaseLog(target, read);
  if (unit.status !== 'ok') return unit;
  const mapping = mapRelease(target, unit.observation);
  if (mapping.status !== 'ok') return mapping;
  // Immutable change-desk edition. Retain even fields outside schedule.read
  // in the comparison, but discard page cuts and transient continuation tokens.
  // Timestamps denote instants, so equivalent offsets share one identity.
  const { sequence, captured, snapshot, records } = unit.observation;
  const native = canonicalJsonText({
    api: 'change-desk/1', binding: target.key, sequence, captured, snapshot,
    records: records.map(({ data }) => data.kind === 'audit' ? { ...data, time: mapping.candidate.occurredAt } : data)
  });
  return { ...mapping, native };
}

/** Offline replay of captured synthetic pages. No URL, clock, database,
 * approval, installation or supplied executable is part of this input. */
export async function previewReleaseMapping(tenant: ReleaseTenant, pages: readonly unknown[]) {
  const target = releaseTarget(tenant);
  const trace = { operation: 'release.audit.read', rule: target.rule.id, field: target.rule.field };
  if (!Array.isArray(pages) || pages.length > 3) return { ...trace, status: 'invalid', reason: 'coverage' } as const;
  let index = 0;
  const result = await readReleaseCandidate(target, async () => index < pages.length
    ? { status: 'ok', body: pages[index++] } : { status: 'incomplete' });
  if (result.status === 'ok' && index !== pages.length)
    return { ...trace, status: 'invalid', reason: 'coverage' } as const;
  if (result.status !== 'ok') return { ...trace, ...result };
  // Private native material is only used to compute the online digest.
  return { ...trace, status: result.status, candidate: result.candidate, origin: result.origin };
}
