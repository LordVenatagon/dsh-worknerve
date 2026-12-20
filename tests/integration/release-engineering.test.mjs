import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { reviewRelease } from '../../packages/worknerve/src/composition/release-engineering.ts';
import { trialReleasePages } from '../../scripts/trial-release-log.mjs';

// Public ED02 INS-01 / ED04 GEN-01,05,10 examples. No hidden oracle.
const scope = { tenant: 'linden', project: 'bay' };
const capture = (n = 7) => {
  const pages = trialReleasePages('orchid', n);
  for (const page of pages) Object.assign(page, scope, { account: 'linden-reader' });
  const [card, edit, audit] = pages.map(page => page.records[0]);
  Object.assign(card, { plannedDate: '2026-12-19', shipOn: edit.after });
  edit.field = audit.field = 'shipOn';
  audit.id = 'signed-' + n;
  audit.reason = 'private synthetic annotation';
  return pages;
};
const build = (samples, target = scope) => reviewRelease({ mode: 'build', ...target }, JSON.stringify(samples));
const replay = (artifact, pin, samples = [capture(8)], target = scope) =>
  reviewRelease({ mode: 'replay', ...target, pin }, JSON.stringify({ artifact, samples }));
const run = (args, input) => spawnSync(process.execPath, ['scripts/build-r101.mjs', ...args], {
  input, encoding: 'utf8', windowsHide: true, timeout: 10000
});
function pinFor(artifact) {
  const text = JSON.stringify(artifact, (_, value) => !value || typeof value !== 'object' || Array.isArray(value)
    ? value : Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])));
  return 'sha256:' + createHash('sha256').update(text, 'utf8').digest('hex');
}

test('exact company rules are reused with explicit source evidence, never promoted to an approval', async () => {
  for (const [tenant, project, id, field] of [
    ['cedar', 'gated', 'cedar.window.v1', 'shipOn'], ['orchid', 'rollout', 'orchid.release.v1', 'plannedDate']
  ]) {
    const samples = [7, 8].map(n => trialReleasePages(tenant, n));
    const result = await build(samples, { tenant, project });
    assert.equal(result.status, 'candidate');
    assert.equal(result.mode, 'reuse');
    assert.equal(result.rule, id);
    assert.equal(result.artifact.rule.field, field);
    assert.deepEqual(result.artifact.rule, result.artifact.baseline);
    assert.deepEqual(result.changes, []);
    assert.equal(result.pin, pinFor(result.artifact));
    assert.equal(result.coverage, 'consecutive');
    assert.equal(result.humanReview, 'pending');
    assert.equal(result.independentValidation, 'not-run');
    assert.deepEqual(result.artifact.evidence.map(item => item.sequence), [7, 8]);
    assert.deepEqual(result.checks.map(item => item.proposed.date), ['2026-12-20', '2026-12-22']);
    for (const check of result.checks) assert.deepEqual(check.proposed, check.baseline);
  }
});

test('one complete observation produces a third combination; a fresh process replays new evidence only', () => {
  const result = run(['build', 'linden', 'bay'], JSON.stringify([capture()]));
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stdout, /annotation|part-b|part-c|records|approved/);
  const { status, mode, artifact, pin, coverage, humanReview } = JSON.parse(result.stdout);
  assert.equal(status, 'candidate');
  assert.equal(mode, 'compose');
  assert.equal(coverage, 'single');
  assert.equal(humanReview, 'pending');
  assert.equal(artifact.baseline, null);
  assert.equal(pin, pinFor(artifact));
  assert.deepEqual(artifact.rule, {
    id: artifact.rule.id, project: 'bay', process: 'direct', state: 30, field: 'shipOn', action: 'published'
  });
  assert.match(artifact.rule.id, /^draft\.[0-9a-f]{64}$/);
  const fresh = capture(8);
  fresh[0].records[0].shipOn = fresh[1].records[0].after = fresh[2].records[0].after = '2027-01-09';
  const args = ['replay', 'linden', 'bay', pin];
  const checked = run(args, JSON.stringify({ artifact, samples: [fresh] }));
  assert.equal(checked.status, 0, checked.stderr);
  const reopened = JSON.parse(checked.stdout);
  assert.equal(reopened.status, 'replayed');
  assert.equal(reopened.pin, pin);
  assert.equal(reopened.rule, artifact.rule.id);
  assert.equal(reopened.distinctEditions, 2);
  assert.equal(reopened.checks[0].evidence.auditId, 'signed-8');
  assert.equal(reopened.checks[0].proposed.prior, '2026-12-20');
  assert.equal(reopened.checks[0].proposed.date, '2027-01-09');
  assert.equal(reopened.checks[0].proposed.source, 'change-desk/linden/bay/R-101/shipOn');
  // A plausible alternative interpretation must not be learned during replay.
  fresh[0].records[0].plannedDate = '2027-01-09';
  fresh[1].records[0].field = fresh[2].records[0].field = 'plannedDate';
  const wrong = run(args, JSON.stringify({ artifact, samples: [fresh] }));
  assert.equal(wrong.status, 1);
  assert.equal(JSON.parse(wrong.stdout).reason, 'field');
});

test('re-pagination and timezone changes do not provide another observation or a new artifact', async () => {
  const original = capture();
  const one = { ...original[0], records: original.flatMap(page => page.records), next: null };
  const { pin, artifact } = await build([original]);
  one.captured = '2026-12-15T10:30:05+08:00';
  one.records[2].time = '2026-12-15T10:30:00+08:00';
  const duplicate = await build([capture(), [one]]);
  assert.equal(duplicate.pin, pin);
  assert.equal(duplicate.distinctEditions, 1);
  assert.equal(duplicate.checks[1].relation, 'repeat');
  assert.equal((await replay(artifact, pin, [[one]])).coverage, 'single');
  one.records[0].plannedDate = '2026-12-11';
  assert.equal((await replay(artifact, pin, [[one]])).reason, 'revision-conflict');
  assert.equal((await build([capture(), [one]])).status, 'blocked');
});

test('event and observation order follow source revisions when building and reopening in either order', async () => {
  function timed(event, observed) {
    const pages = capture(8);
    pages[2].records[0].time = '2026-12-15T' + event + '+08:00';
    for (const page of pages) page.captured = '2026-12-15T' + observed + '+08:00';
    return pages;
  }
  // Revision 7 occurred at 02:30:00Z and was observed at 02:30:05Z.
  for (const [later, reason] of [
    [timed('10:29:59.999', '10:30:06'), 'event-order'],
    [timed('10:30:01', '10:30:04.999'), 'observation-order'],
    [timed('10:29:59', '10:30:01'), 'event-order']
  ]) {
    for (const [a, b] of [[capture(), later], [later, capture()]]) {
      const { artifact, pin } = await build([a]);
      for (const conflict of [await build([a, b]), await replay(artifact, pin, [b])]) {
        assert.equal(conflict.status, 'blocked');
        assert.equal(conflict.reason, reason);
        assert.equal(conflict.againstSequence, a[0].sequence);
        assert.equal(conflict.sequence, b[0].sequence);
        assert.match(conflict.question, /时刻/);
      }
    }
  }
  const equal = timed('10:30:00', '10:30:05');
  const { artifact, pin } = await build([equal, capture()]);
  assert.equal((await build([capture(), equal])).pin, pin);
  assert.equal(artifact.evidence[1].occurredAt, '2026-12-15T02:30:00Z');
  assert.equal(artifact.evidence[1].observedAt, '2026-12-15T02:30:05Z');
  assert.equal((await replay(artifact, pin, [equal])).coverage, 'consecutive');
  for (const field of ['occurredAt', 'observedAt']) {
    const edited = structuredClone(artifact);
    edited.evidence[1][field] = field === 'occurredAt' ? '2026-12-15T02:29:59Z' : '2026-12-15T02:30:04Z';
    assert.equal((await replay(edited, pinFor(edited))).reason, 'artifact');
  }
});

test('untrusted or inconsistent observations give actionable questions instead of a best guess', async () => {
  const first = capture();
  for (const [reason, change, page] of [
    ['scope', pages => { pages[2].account = 'different-reader'; }, 3],
    ['shape', pages => { pages[0].approved = true; }, 1],
    ['edition', pages => { pages[1].snapshot = 'another'; }, 2],
    ['pagination', pages => { pages[1].cursor = 'another'; }, 2],
    ['coverage', pages => { pages.pop(); }, 3],
    ['workflow', (_, card) => { card.state = 99; }, 1],
    ['field', (_, card, edit) => { edit.field = 'constructor'; }, 2],
    ['conflict', (_, card, edit, audit) => { audit.field = 'plannedDate'; }, 3],
    ['conflict', (_, card) => { card.shipOn = '2026-12-23'; }, 1],
    ['evidence', (_, card, edit, audit) => { audit.action = 'requested'; }, 3],
    ['evidence', (_, card, edit, audit) => { audit.edit = 'OTHER'; }, 3],
    ['date', (_, card, edit) => { edit.before = '2026-02-29'; }, 2],
    ['reused-id', pages => { for (const p of pages) p.snapshot = 'snapshot-7'; }],
    ['reused-id', (_, card, edit, audit) => { edit.id = audit.edit = 'CHANGE-7'; }],
    ['reused-id', (_, card, edit, audit) => { audit.id = 'signed-7'; }],
    ['discontinuity', (_, card, edit, audit) => { edit.before = audit.before = '2026-12-17'; }]
  ]) {
    const changed = capture(8);
    change(changed, ...changed.map(p => p.records[0]));
    const failed = await build([first, changed]);
    assert.equal(failed.status, 'blocked', String(change));
    assert.equal(failed.reason, reason, String(change));
    assert.equal(failed.sample, 2);
    assert.equal(failed.page, page);
    assert.ok(failed.question.length > 10);
    assert.equal(failed.artifact, undefined);
    assert.doesNotMatch(JSON.stringify(failed), /annotation|different-reader|constructor/);
  }
});

test('scope, version, rule, provenance and content stay pinned; self-declared approval has no effect', async () => {
  const { artifact, pin } = await build([capture()]);
  const refused = async (...args) => assert.deepEqual(await replay(...args), { status: 'invalid', reason: 'artifact' });
  await refused(artifact, 'sha256:' + '0'.repeat(64));
  await refused(artifact, pin, [capture(8)], { ...scope, project: 'cross' });
  const edited = structuredClone(artifact);
  edited.evidence[0].editId = 'REWRITTEN';
  await refused(edited, pin);
  for (const mutate of [
    value => { value.approved = true; },
    value => { value.profile.mapper = 'unreviewed/2'; },
    value => { value.profile.operation = 'release.audit.write'; },
    value => { value.scope.accountBinding = 'another-reader'; },
    value => { value.rule.action = 'ratified'; },
    value => { value.rule.code = 'throw new Error()'; },
    value => { value.rule.id = 'cedar.window.v1'; },
    value => { value.evidence.push(value.evidence[0]); },
    value => { value.evidence = []; },
    value => { value.baseline = value.rule; }
  ]) {
    const item = structuredClone(artifact);
    mutate(item);
    await refused(item, pinFor(item));
  }
});

test('the offline entry reads bounded, strict JSON, never code or filenames', () => {
  const raw = JSON.stringify([capture()]);
  for (const input of [
    raw.replace('"state":30', '"state":99,"state":30'),
    raw.replace('"state":30', '"state":30.000000000000000001'),
    Buffer.from([0xff, 0xfe]), 'x'.repeat(256 * 1024 + 1)
  ]) {
    const call = run(['build', 'linden', 'bay'], input);
    assert.equal(call.status, 2);
    assert.doesNotMatch(call.stdout + call.stderr, /annotation/);
  }
  assert.equal(run(['build', 'linden', 'bay', './capture.json'], raw).status, 2);
});
