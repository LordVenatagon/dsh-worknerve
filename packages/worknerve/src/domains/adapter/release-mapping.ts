import { canonicalJsonText, parseNextGenDate, parseNextGenInstant } from './nextgen.ts';
import { pinReadScope } from './read-unit-key.ts';
import {
  exactRecord, readCapturedRelease, readReleaseLog, releaseApi, releaseId,
  type ReleaseObservation, type ReleaseReader, type ReleaseScope
} from './release-log.ts';
import { releaseRules, type ReleaseTenant, type ReleaseTerms } from './release-rules.ts';

// Offline replay, bundled examples and verified data packages all use the
// same compiled read operation. A source address never supplies its rule.
export const releaseProfile = Object.freeze({
  platform: releaseApi, operation: 'release.audit.read', capability: 'schedule.read',
  cursorContract: '1', mapper: 'r101.release/1'
} as const);
export type ReleaseSource = Readonly<{ operation: typeof releaseProfile.operation; tenant: string; port: number }>;

type PersonalSource = Readonly<{
  subject: string; accountBinding: string; instanceId: string;
  release?: Readonly<{ tenant: string; project: string; digest: string;
    rule(): ReleaseTerms & { id: string } }>;
}>;
function releaseTarget(tenant: string, personal?: PersonalSource) {
  const bound = personal?.release;
  const bundled = tenant === 'orchid' || tenant === 'cedar' ? releaseRules[tenant] : undefined;
  if (bound ? bound.tenant !== tenant || bundled : !bundled) throw new Error('Unknown synthetic release workflow');
  const ticket = 'R-101', project = bound?.project ?? bundled!.project;
  const scope = pinReadScope({
    subject: personal?.subject ?? 'A', accountBinding: personal?.accountBinding ?? tenant + '-reader',
    unit: { packageId: 'worknerve.synthetic.change-desk', packageVersion: '1',
      instanceId: personal?.instanceId ?? tenant + '-release', sourceInstanceId: tenant, stream: 'release-log',
      capability: releaseProfile.capability, scope: project + '/' + ticket, cursorContractVersion: releaseProfile.cursorContract }
  }, [releaseProfile.operation, bound?.digest ?? bundled!.id]);
  if (!scope) throw new Error('Invalid release binding');
  // Resolve only after the personal installation has been verified, including
  // on restart. Never look up newly distributed bytes in the read path.
  return Object.freeze({ ...scope, tenant, project, ticket,
    get rule() { return bound ? bound.rule() : bundled!; } });
}

export function pinReleaseSource(config: ReleaseSource, personal?: PersonalSource) {
  if (!exactRecord(config, ['operation', 'tenant', 'port']) || config.operation !== releaseProfile.operation ||
    !Number.isSafeInteger(config.port) || config.port < 1 || config.port > 65535)
    throw new Error('Invalid local release operation');
  // The loopback port changes on restart. It is not part of source identity.
  return Object.freeze({ target: releaseTarget(config.tenant, personal), port: config.port });
}

type Target = ReturnType<typeof releaseTarget>;

// The edit, the final audit decision and the current card must corroborate
// one another. In Cedar the identically named plannedDate is for testing.
// A decision alone cannot change a date or complete a requirement.
export function mapRelease(target: ReleaseScope & { rule: ReleaseTerms & { id: string } }, observation: ReleaseObservation) {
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

export async function readReleaseCandidate(target: Target, read: ReleaseReader,
  onFieldMismatch?: (observation: ReleaseObservation) => Promise<void>) {
  const unit = await readReleaseLog(target, read);
  if (unit.status !== 'ok') return unit;
  const mapping = mapRelease(target, unit.observation);
  if (mapping.status !== 'ok') {
    if (mapping.reason === 'field') await onFieldMismatch?.(unit.observation);
    return mapping;
  }
  return { ...mapping, native: nativeReleaseText(target.key, unit.observation, mapping.candidate.occurredAt) };
}

export function nativeReleaseText(binding: string, observation: ReleaseObservation, occurredAt: string) {
  // Immutable change-desk edition. Retain even fields outside schedule.read
  // in the comparison, but discard page cuts and transient continuation tokens.
  // Timestamps denote instants, so equivalent offsets share one identity.
  const { sequence, captured, snapshot, records } = observation;
  return canonicalJsonText({
    api: releaseProfile.platform, binding, sequence, captured, snapshot,
    records: records.map(({ data }) => data.kind === 'audit' ? { ...data, time: occurredAt } : data)
  });
}

/** Offline replay of captured synthetic pages. No URL, clock, database,
 * approval, installation or supplied executable is part of this input. */
export async function previewReleaseMapping(tenant: ReleaseTenant, pages: readonly unknown[]) {
  const target = releaseTarget(tenant);
  const trace = { operation: releaseProfile.operation, rule: target.rule.id, field: target.rule.field };
  const unit = await readCapturedRelease(target, pages);
  return { ...trace, ...(unit.status === 'ok' ? mapRelease(target, unit.observation) : unit) };
}
