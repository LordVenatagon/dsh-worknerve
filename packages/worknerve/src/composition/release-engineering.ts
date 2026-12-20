// Offline engineering only. Neither the workspace runtime nor its live
// reader accepts an artifact or calls this entry point.
import { parseStrictJson } from '@worknerve/contracts/delta';
import { canonicalJsonText, parseNextGenDate, parseNextGenInstant } from '../domains/adapter/nextgen.ts';
import { exactRecord, readCapturedRelease, releaseId, type ReleaseScope } from '../domains/adapter/release-log.ts';
import { mapRelease, nativeReleaseText, releaseProfile as profile } from '../domains/adapter/release-mapping.ts';
import { releaseRules, releaseWorkflow, type ReleaseTerms } from '../domains/adapter/release-rules.ts';
import {
  changedTerms, compareEvidence, needsReview, reviewLimits, type ReleaseEvidence
} from '../domains/integration/release-review.ts';
import { sha256Hex } from './digest.ts';

const maxEditions = 32;
export const maxEngineeringBytes = 256 * 1024;
const digest = async (value: unknown) => 'sha256:' + await sha256Hex(canonicalJsonText(value));
const digestString = (value: unknown): value is string =>
  typeof value === 'string' && /^sha256:[0-9a-f]{64}$/.test(value);

function target(tenant: string, project: string) {
  if (![tenant, project].every(value => releaseId(value) && value !== '.' && value !== '..')) return;
  const scope: ReleaseScope = { tenant, project, ticket: 'R-101', accountBinding: tenant + '-reader' };
  const baseline = tenant === 'orchid' || tenant === 'cedar' ? releaseRules[tenant] : null;
  if (baseline && project !== baseline.project) return;
  return { scope, baseline };
}
type Target = NonNullable<ReturnType<typeof target>>;

async function selectRule({ scope, baseline }: Target, terms: ReleaseTerms) {
  if (baseline && !changedTerms(baseline, terms).length) return baseline;
  const id = 'draft.' + await sha256Hex(canonicalJsonText({ profile, scope, terms }));
  return { id, project: scope.project, ...terms };
}
type Rule = Awaited<ReturnType<typeof selectRule>>;

function candidate(target: Target, rule: Rule, evidence: readonly ReleaseEvidence[]) {
  return { format: 'change-desk.schedule-candidate/1', profile, ...target, rule, evidence } as const;
}

function evidenceRef(item: unknown): item is ReleaseEvidence {
  return exactRecord(item, ['sequence', 'snapshot', 'editId', 'auditId', 'prior', 'date', 'occurredAt', 'observedAt', 'digest']) &&
    typeof item.sequence === 'number' && Number.isSafeInteger(item.sequence) && item.sequence > 0 &&
    releaseId(item.snapshot) && releaseId(item.editId) && releaseId(item.auditId) && digestString(item.digest) &&
    typeof item.occurredAt === 'string' && parseNextGenInstant(item.occurredAt) === item.occurredAt &&
    typeof item.observedAt === 'string' && parseNextGenInstant(item.observedAt) === item.observedAt &&
    Date.parse(item.occurredAt) <= Date.parse(item.observedAt) &&
    !!parseNextGenDate(item.prior) && !!parseNextGenDate(item.date) && item.prior !== item.date;
}

// Verify the separately supplied pin, then reconstruct the only allowed
// artifact shape against today's trusted templates and compiled baseline.
// No field of the new sample participates in choosing the frozen rule.
async function reopen(binding: Target, artifact: unknown, pin: string) {
  if (!digestString(pin) || !exactRecord(artifact, ['format', 'profile', 'scope', 'baseline', 'rule', 'evidence']) ||
      await digest(artifact) !== pin) return;
  const { rule, evidence } = artifact;
  if (!exactRecord(rule, ['id', 'project', 'field', 'process', 'state', 'action']) ||
      !Array.isArray(evidence) || !evidence.length || evidence.length > maxEditions) return;
  const workflow = releaseWorkflow(rule.process, rule.state);
  if (!workflow || (rule.field !== 'plannedDate' && rule.field !== 'shipOn')) return;
  const trusted = await selectRule(binding, { ...workflow, field: rule.field });
  const refs: ReleaseEvidence[] = [];
  for (const entry of evidence) {
    if (!evidenceRef(entry) || compareEvidence(refs, entry) !== 'new' ||
        entry.sequence <= (refs.at(-1)?.sequence ?? 0)) return;
    refs.push(entry);
  }
  const verified = candidate(binding, trusted, refs);
  if (canonicalJsonText(verified) === canonicalJsonText(artifact)) return verified;
}

// Deliberately project no free-form reason, native record or continuation.
function outcome(result: ReturnType<typeof mapRelease>) {
  if (result.status !== 'ok') return result;
  const { prior, date, occurredAt, basis } = result.candidate;
  return { status: 'ok', prior, date, occurredAt, source: basis.source } as const;
}

type Command = { tenant: string; project: string } & ({ mode: 'build' } | { mode: 'replay'; pin: string });

export async function reviewRelease(command: Command, text: string) {
  const invalid = { status: 'invalid', reason: 'input' } as const;
  const { mode } = command;
  const pin = mode === 'replay' ? command.pin : undefined;
  const binding = target(command.tenant, command.project);
  if (!binding || typeof text !== 'string' || new TextEncoder().encode(text).length > maxEngineeringBytes) return invalid;
  const parsed = parseStrictJson(text);
  if (!parsed.ok) return invalid;
  let samples: unknown = parsed.value;
  let frozen: Awaited<ReturnType<typeof reopen>>;
  if (mode === 'replay') {
    if (!pin || !exactRecord(samples, ['artifact', 'samples'])) return invalid;
    frozen = await reopen(binding, samples.artifact, pin);
    if (!frozen) return { status: 'invalid', reason: 'artifact' } as const;
    samples = samples.samples;
  } else if (mode !== 'build') return invalid;
  if (!Array.isArray(samples) || !samples.length || samples.length > maxEditions) return invalid;

  const { scope, baseline } = binding;
  const history = [...(frozen?.evidence ?? [])];
  const checks = [];
  let rule = frozen?.rule;
  for (const [index, pages] of samples.entries()) {
    const sample = index + 1;
    const unit = await readCapturedRelease(scope, pages);
    if (unit.status !== 'ok') {
      const reason = unit.status === 'unchanged' || unit.reason === 'transport' ? 'coverage' : unit.reason;
      return needsReview(reason, sample, 'page' in unit ? unit.page : undefined);
    }
    const { observation } = unit;
    const [card, edit] = observation.records;
    if (!rule) {
      const workflow = releaseWorkflow(card.data.process, card.data.state);
      if (!workflow) return needsReview('workflow', sample, card.page);
      const field = edit.data.field;
      if (field !== 'plannedDate' && field !== 'shipOn') return needsReview('field', sample, edit.page);
      rule = await selectRule(binding, { ...workflow, field });
    }
    const before = baseline ? outcome(mapRelease({ ...scope, rule: baseline }, observation)) : null;
    const mapped = mapRelease({ ...scope, rule }, observation);
    if (mapped.status !== 'ok') {
      const observed = edit.data.field;
      return {
        ...needsReview(mapped.reason, sample, mapped.page),
        pin, sequence: observation.sequence, rule: rule.id, expectedField: rule.field,
        observedField: observed === 'plannedDate' || observed === 'shipOn' ? observed : undefined,
        comparison: { baseline: before, proposed: outcome(mapped) }
      };
    }
    const { sequence, snapshot, captured: observedAt } = observation;
    const { editId, auditId } = mapped.origin;
    const { prior, date, occurredAt } = mapped.candidate;
    const native = nativeReleaseText(canonicalJsonText(scope), observation, occurredAt);
    const evidence = { sequence, snapshot, editId, auditId, prior, date, occurredAt, observedAt,
      digest: 'sha256:' + await sha256Hex(native) };
    if (!evidenceRef(evidence)) return needsReview('evidence', sample);
    const relation = compareEvidence(history, evidence);
    if (relation === 'new') history.push(evidence);
    else if (relation !== 'repeat') {
      const page = relation.reason === 'event-order' ? observation.records[2].page :
        relation.reason === 'observation-order' ? card.page : undefined;
      return { ...needsReview(relation.reason, sample, page), sequence, againstSequence: relation.againstSequence, pin };
    }
    checks.push({ sample, evidence, relation, baseline: before, proposed: outcome(mapped) });
  }
  if (!rule) return invalid;
  history.sort((a, b) => a.sequence - b.sequence);
  const changes = changedTerms(baseline, rule);
  const report = {
    mode: !baseline ? 'compose' : changes.length ? 'revision' : 'reuse',
    baseline: baseline?.id ?? null, rule: rule.id, changes, checks, ...reviewLimits(rule, history)
  } as const;
  if (mode === 'replay') return { status: 'replayed', pin, ...report } as const;
  const artifact = candidate(binding, rule, history);
  return { status: 'candidate', pin: await digest(artifact), artifact, ...report } as const;
}
