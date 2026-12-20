// Public known-platform exercise only. This verifier and its fixed expectation
// are separate from the Builder. It cannot provision or modify member trust.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { maxEngineeringBytes, reviewRelease } from '../../packages/worknerve/src/composition/release-engineering.ts';
import { exactRecord, readCapturedRelease } from '../../packages/worknerve/src/domains/adapter/release-log.ts';
import { mapRelease } from '../../packages/worknerve/src/domains/adapter/release-mapping.ts';
import { canonicalJsonText } from '../../packages/worknerve/src/domains/adapter/nextgen.ts';
import { digestText, packageText, readPackage, reportText, readTrialJson } from '../../packages/worknerve/src/composition/release-package.ts';

const load = file => readFileSync(new URL(file, import.meta.url), 'utf8');

export async function verifyTrial(input = load('../../examples/change-desk/sample.json'),
  expectation = load('./expected.json')) {
  // Backwards-compatible public sample exercise. A workshop submission
  // enters verifyFrozen directly, never rebuilding from a capture.
  const { tenant, project } = readTrialJson(expectation, 32768).scope;
  const built = await reviewRelease({ mode: 'build', tenant, project }, input);
  assert.equal(built.status, 'candidate');
  return verifyFrozen(canonicalJsonText(built.artifact), built.pin, expectation);
}

// The caller holds the freeze receipt separately from the submitted bytes.
// Do not accept a pin, approval or replacement oracle inside the candidate.
export async function verifyFrozen(text, pin, expectation) {
  const artifact = readTrialJson(text, maxEngineeringBytes);
  assert.equal(await digestText(text), pin);
  assert.equal(canonicalJsonText(artifact), text);
  const truth = readTrialJson(expectation, 32768);
  assert.ok(exactRecord(truth, ['scope', 'rule', 'expected', 'pages']));
  const { scope, rule, expected, pages } = truth;
  assert.ok(exactRecord(scope, ['tenant', 'project', 'ticket']) && scope.ticket === 'R-101');
  const { tenant, project } = scope;
  const oracle = await digestText(canonicalJsonText(truth));
  const replay = await reviewRelease({ mode: 'replay', tenant, project, pin },
    JSON.stringify({ artifact, samples: [pages] }));
  assert.equal(replay.status, 'replayed');
  assert.equal(replay.checks[0].relation, 'new');
  assert.equal(replay.coverage, 'consecutive');
  const { process, state, field, action } = artifact.rule;
  const terms = { process, state, field, action };
  assert.deepEqual(terms, rule);
  assert.deepEqual(artifact.scope, { ...scope, accountBinding: tenant + '-reader' });
  const material = packageText(scope, pin, terms);
  const target = { ...artifact.scope, rule: readPackage(material, scope, pin) };
  const check = async raw => {
    const result = await readCapturedRelease(target, raw);
    return result.status === 'ok' ? mapRelease(target, result.observation) : result;
  };
  const accepted = await check(pages);
  assert.equal(accepted.status, 'ok');
  const { sourceRevision, prior, date, occurredAt, basis } = accepted.candidate;
  const { snapshot, editId, auditId } = accepted.origin;
  assert.deepEqual({ sequence: sourceRevision, snapshot, editId, auditId, prior, date, occurredAt,
    observedAt: basis.observedAt, source: basis.source }, expected);
  assert.equal(basis.id, expected.auditId);
  assert.equal(basis.version, expected.sequence);
  // An internally consistent edit of the other date must still be rejected.
  const other = structuredClone(pages);
  const [card, edit, audit] = other.flatMap(page => page.records);
  edit.field = audit.field = field === 'shipOn' ? 'plannedDate' : 'shipOn';
  card[edit.field] = edit.after;
  assert.equal((await check(other)).reason, 'field');
  const pending = structuredClone(pages);
  pending.at(-1).records.at(-1).action = 'requested';
  assert.equal((await check(pending)).reason, 'evidence');
  assert.equal((await check(pages.map(page => ({ ...page, account: 'other' })))).reason, 'scope');
  assert.equal((await check(pages.slice(0, -1))).status, 'incomplete');
  const digest = await digestText(material);
  const report = reportText(scope, pin, digest, oracle);
  return { material, report, digest, reportDigest: await digestText(report) };
}

if (import.meta.main) {
  try {
    if (process.argv.length !== 2) throw Error();
    const { material, report, digest, reportDigest } = await verifyTrial();
    process.stdout.write(JSON.stringify({ material, report, digest, reportDigest }) + '\n');
  } catch {
    console.error('Synthetic check failed. No package or approval issued.');
    process.exitCode = 1;
  }
}
