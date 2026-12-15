import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createManagedBackendRuntime } from '@worknerve/dsh-plugin/backend';

// Differential evidence for the M2 acceptance item that asks for the applicable
// historical SIM03 behaviour to be compared against the same public input and
// independent expectations. The first test keeps the fixed-baseline companion
// checks; the second drives R-101 with the literal legacy plan sequence and
// compares every legacy checkpoint against the frozen oracle's expectations.
// Nothing here re-derives expected values from the new implementation.
const oracle = JSON.parse(readFileSync(
  new URL('../../verification/legacy/sim03-04/tests/sim03/oracle.json', import.meta.url),
  'utf8'
));

const requirementId = 'R-101';
const baseline = '2026-12-18';
const writerEpoch = 1;
const readKeys = ['coverage', 'current', 'occurrences', 'original'];

function addDays(date, days) {
  const shifted = new Date(Date.parse(date + 'T00:00:00.000Z') + days * 86_400_000);
  return shifted.toISOString().slice(0, 10);
}

function dayGap(prior, next) {
  return (Date.parse(next + 'T00:00:00.000Z') - Date.parse(prior + 'T00:00:00.000Z')) / 86_400_000;
}

// The legacy checkpoint series records a plan value and a revision counter per
// step. Every plan change is one accepted revision bump; the first plan is the
// value the series started from and is never rewritten by later changes.
function planTransitions(steps) {
  const transitions = [];
  for (let index = 1; index < steps.length; index += 1) {
    const prior = steps[index - 1];
    const next = steps[index];
    if (next.plan === prior.plan) continue;
    transitions.push({
      prior: prior.plan,
      next: next.plan,
      revisionsBefore: prior.revisions,
      revisionsAfter: next.revisions
    });
  }
  return transitions;
}

function scratch(t) {
  const root = mkdtempSync(join(tmpdir(), 'worknerve-r101-legacy-'));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  return join(root, 'r101.sqlite');
}

test('the R-101 fixed-baseline chain preserves the accepted SIM03 plan-change invariants', async t => {
  const steps = oracle;
  const transitions = planTransitions(steps);

  // Independent legacy expectations, checked against the frozen oracle itself so
  // a tampered oracle cannot silently weaken the comparison below.
  assert.equal(steps[0].plan, '2026-12-12');
  assert.equal(steps[0].revisions, 0);
  assert.equal(transitions.length, 2);
  assert.deepEqual(transitions.map(transition => [transition.prior, transition.next]),
    [['2026-12-12', '2026-12-14'], ['2026-12-14', '2026-12-16']]);
  for (const transition of transitions) {
    assert.equal(transition.revisionsAfter, transition.revisionsBefore + 1);
  }
  assert.equal(steps.at(-1).revisions, transitions.length);
  assert.ok(steps.every((step, index) => index === 0 ||
    step.revisions - steps[index - 1].revisions === (step.plan === steps[index - 1].plan ? 0 : 1)),
  'every legacy revision bump coincides with exactly one plan change');
  // The same series also repeats an unchanged plan without moving revisions, so
  // the R-101 chain must reject a reschedule to the current date just as surely
  // as it commits a real change.
  const repeats = steps.filter((step, index) => index > 0 && step.plan === steps[index - 1].plan);
  assert.ok(repeats.length > 0);
  for (const step of repeats) {
    const index = steps.indexOf(step);
    assert.equal(step.revisions, steps[index - 1].revisions);
  }

  // This companion test keeps R-101's fixed fresh baseline 2026-12-18 and
  // checks the accepted legacy plan-change invariants on the corresponding
  // shifted dates. The next test performs the literal same-input differential
  // against the legacy dates themselves through a test-only initialized fixture.
  const r101Dates = [baseline];
  for (const transition of transitions) {
    r101Dates.push(addDays(r101Dates.at(-1), dayGap(transition.prior, transition.next)));
  }
  assert.deepEqual(r101Dates, ['2026-12-18', '2026-12-20', '2026-12-22']);

  const path = scratch(t);
  const runtime = createManagedBackendRuntime({ r101DatabasePath: path });
  assert.equal(await runtime.start(), 'started');
  try {
    const store = runtime.r101();
    assert.ok(store);

    assert.deepEqual(store.read({ subject: 'A', requirementId }), {
      original: baseline,
      current: baseline,
      occurrences: [],
      coverage: 'unknown'
    });

    for (let index = 0; index < transitions.length; index += 1) {
      const result = store.applyReschedule({
        subject: 'A',
        command: 'legacy-' + (index + 1),
        digest: 'legacy-digest-' + (index + 1),
        expectedEpoch: writerEpoch,
        requirementId,
        date: r101Dates[index + 1]
      });
      assert.equal(result.status, 'ok');
      assert.equal(result.replayed, false);

      const read = store.read({ subject: 'A', requirementId });
      assert.deepEqual(Object.keys(read).sort(), readKeys,
        'the R-101 read model exposes no legacy-only phase, deployment or mapping field');
      assert.equal(read.original, baseline, 'the original plan survives every change');
      assert.equal(read.current, r101Dates[index + 1]);
      assert.equal(read.occurrences.length, index + 1);
      assert.deepEqual(read.occurrences.at(-1),
        { prior: r101Dates[index], next: r101Dates[index + 1] },
        'each change is recorded once as the legacy oracle records one plan change');
      assert.deepEqual(store.deltaState({ subject: 'A' }), {
        status: 'ok',
        revision: transitions[index].revisionsAfter
      });

      if (index === 0) {
        // Repeated plan values exist in the legacy series and never advance the
        // revision counter; the equivalent R-101 input must be a zero-write
        // rejection rather than a self-referencing occurrence.
        assert.deepEqual(store.applyReschedule({
          subject: 'A',
          command: 'legacy-unchanged',
          digest: 'legacy-unchanged',
          expectedEpoch: writerEpoch,
          requirementId,
          date: r101Dates[1]
        }), { status: 'invalid' });
        assert.deepEqual(store.read({ subject: 'A', requirementId }), {
          original: baseline,
          current: r101Dates[1],
          occurrences: [{ prior: r101Dates[0], next: r101Dates[1] }],
          coverage: 'complete'
        });
        assert.deepEqual(store.deltaState({ subject: 'A' }), {
          status: 'ok',
          revision: transitions[0].revisionsAfter
        });
      }
    }

    // The legacy series never advances its revision counter without an accepted
    // plan change, so a fenced attempt must not add an occurrence or a revision.
    const fenced = store.applyReschedule({
      subject: 'A',
      command: 'legacy-fenced',
      digest: 'legacy-fenced',
      expectedEpoch: writerEpoch + 1,
      requirementId,
      date: '2026-12-24'
    });
    assert.deepEqual(fenced, { status: 'stale-epoch' });
    assert.deepEqual(store.read({ subject: 'A', requirementId }), {
      original: baseline,
      current: r101Dates.at(-1),
      occurrences: r101Dates.slice(1).map((next, index) => ({ prior: r101Dates[index], next })),
      coverage: 'complete'
    });
    assert.deepEqual(store.deltaState({ subject: 'A' }), {
      status: 'ok',
      revision: steps.at(-1).revisions
    });
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }

  // The accepted occurrence is not only its sequence number and length: the
  // evidence payload itself must still describe the same transition, and the
  // rejected attempts must not have left rows in any table of the atomic group.
  const database = new DatabaseSync(path);
  try {
    for (const table of ['evidence', 'event', 'journal', 'receipt']) {
      assert.deepEqual(
        database.prepare('SELECT count(*) AS count FROM ' + table).all().map(row => row.count),
        [2],
        'a rejected reschedule must not add a row to ' + table
      );
    }
    assert.deepEqual(
      database.prepare('SELECT seq, coverage FROM checkpoint').all()
        .map(row => [row.seq, row.coverage]),
      [[2, 'complete']]
    );
    assert.deepEqual(
      database.prepare('SELECT count(*) AS count FROM capture').all().map(row => row.count),
      [0]
    );
    assert.deepEqual(
      database.prepare('SELECT seq, payload FROM evidence ORDER BY seq').all().map(row => [
        row.seq,
        new TextDecoder().decode(row.payload)
      ]),
      [
        [1, r101Dates[0] + '->' + r101Dates[1]],
        [2, r101Dates[1] + '->' + r101Dates[2]]
      ]
    );
    assert.deepEqual(
      database.prepare('SELECT command, date FROM receipt ORDER BY seq').all()
        .map(row => [row.command, row.date]),
      [
        ['legacy-1', r101Dates[1]],
        ['legacy-2', r101Dates[2]]
      ]
    );
  } finally {
    database.close();
  }
});

test('the R-101 chain accepts the literal legacy plan sequence 2026-12-12 -> 2026-12-14 -> 2026-12-16', async t => {
  const steps = oracle;
  const literalPlans = [
    '2026-12-12', '2026-12-12', '2026-12-14', '2026-12-14', '2026-12-14', '2026-12-16',
    '2026-12-16', '2026-12-16', '2026-12-16', '2026-12-16', '2026-12-16', '2026-12-16'
  ];
  const literalRevisions = [0, 0, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2];

  // Literal independent expectations read from the frozen SIM03 oracle. These
  // are asserted directly so a changed oracle or a date-shifting implementation
  // cannot silently weaken the same-input comparison.
  assert.deepEqual(steps.map(step => step.step), Array.from({ length: 12 }, (_, index) => index));
  assert.deepEqual(steps.map(step => step.plan), literalPlans,
    'the differential must consume the literal legacy dates, not shifted dates');
  assert.deepEqual(steps.map(step => step.revisions), literalRevisions,
    'the differential must consume the independent legacy revision expectations');

  const transitions = planTransitions(steps);
  assert.deepEqual(transitions, [
    { prior: '2026-12-12', next: '2026-12-14', revisionsBefore: 0, revisionsAfter: 1 },
    { prior: '2026-12-14', next: '2026-12-16', revisionsBefore: 1, revisionsAfter: 2 }
  ]);

  const path = scratch(t);
  let runtime = createManagedBackendRuntime({ r101DatabasePath: path });
  assert.equal(await runtime.start(), 'started');
  try {
    // Production initialization must stay on its original fixed baseline.
    assert.deepEqual(runtime.r101().read({ subject: 'A', requirementId }), {
      original: '2026-12-18',
      current: '2026-12-18',
      occurrences: [],
      coverage: 'unknown'
    }, 'the production default initialization must remain fixed at 2026-12-18');
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }

  // Test-only fixture parameterization: after the production runtime has
  // created its own schema in a temporary database and closed it, replace only
  // the persisted initial plan with the legacy fixture's 2026-12-12. Reopening
  // goes through the production initialized-database path, which preserves
  // existing state instead of reseeding its default. Production code, the
  // default baseline and the frozen oracle are unchanged.
  {
    const database = new DatabaseSync(path);
    try {
      const changed = database.prepare('UPDATE fact SET original = ?, current = ? WHERE id = ?')
        .run(steps[0].plan, steps[0].plan, requirementId);
      assert.equal(Number(changed.changes), 1,
        'the fixture must reparameterize exactly the persisted initial plan');
    } finally {
      database.close();
    }
  }

  runtime = createManagedBackendRuntime({ r101DatabasePath: path });
  assert.equal(await runtime.start(), 'started');
  const store = runtime.r101();
  assert.ok(store);
  const acceptedOccurrences = [];
  try {
    for (let index = 0; index < steps.length; index += 1) {
      const step = steps[index];
      const prior = index === 0 ? undefined : steps[index - 1];
      if (prior && step.plan !== prior.plan) {
        const result = store.applyReschedule({
          subject: 'A',
          command: 'legacy-change-' + step.step,
          digest: 'sim03-checkpoint-' + step.step,
          expectedEpoch: writerEpoch,
          requirementId,
          date: step.plan
        });
        assert.equal(result.status, 'ok', 'SIM03 checkpoint ' + step.step + ' must accept ' + step.plan);
        assert.equal(result.replayed, false);
        assert.match(result.token, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
        acceptedOccurrences.push({ prior: prior.plan, next: step.plan });
      }

      const read = store.read({ subject: 'A', requirementId });
      assert.deepEqual(Object.keys(read).sort(), readKeys,
        'the R-101 read model exposes no legacy-only phase, deployment or mapping field');
      assert.equal(read.original, steps[0].plan, 'the literal legacy original plan survives every checkpoint');
      assert.deepEqual(read.occurrences, acceptedOccurrences,
        'SIM03 checkpoint ' + step.step + ' must expose exactly the accepted plan changes');
      assert.deepEqual(read, {
        original: '2026-12-12',
        current: step.plan,
        occurrences: acceptedOccurrences,
        coverage: acceptedOccurrences.length === 0 ? 'unknown' : 'complete'
      }, 'read at SIM03 checkpoint ' + step.step);
      assert.deepEqual(store.deltaState({ subject: 'A' }), {
        status: 'ok',
        revision: step.revisions
      }, 'revision at SIM03 checkpoint ' + step.step);
    }
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }

  // The literal input must leave the same persisted facts, evidence, events,
  // receipts and revision as the oracle reports, with no extra rows.
  const database = new DatabaseSync(path);
  try {
    assert.deepEqual(
      database.prepare('SELECT id, original, current FROM fact').all()
        .map(row => [row.id, row.original, row.current]),
      [['R-101', '2026-12-12', '2026-12-16']]
    );
    for (const table of ['evidence', 'event', 'journal', 'receipt']) {
      assert.deepEqual(
        database.prepare('SELECT count(*) AS count FROM ' + table).all().map(row => row.count),
        [2],
        'the literal legacy history must persist exactly two rows in ' + table
      );
    }
    assert.deepEqual(
      database.prepare('SELECT seq, coverage FROM checkpoint').all()
        .map(row => [row.seq, row.coverage]),
      [[2, 'complete']]
    );
    assert.deepEqual(
      database.prepare('SELECT count(*) AS count FROM capture').all().map(row => row.count),
      [0]
    );
    assert.deepEqual(
      database.prepare('SELECT seq, payload FROM evidence ORDER BY seq').all().map(row => [
        row.seq,
        new TextDecoder().decode(row.payload)
      ]),
      [
        [1, '2026-12-12->2026-12-14'],
        [2, '2026-12-14->2026-12-16']
      ]
    );
    assert.deepEqual(
      database.prepare('SELECT seq, prior, next FROM event ORDER BY seq').all()
        .map(row => [row.seq, row.prior, row.next]),
      [
        [1, '2026-12-12', '2026-12-14'],
        [2, '2026-12-14', '2026-12-16']
      ]
    );
    assert.deepEqual(
      database.prepare('SELECT command, digest, seq, date FROM receipt ORDER BY seq').all()
        .map(row => [row.command, row.digest, row.seq, row.date]),
      [
        ['legacy-change-2', 'sim03-checkpoint-2', 1, '2026-12-14'],
        ['legacy-change-5', 'sim03-checkpoint-5', 2, '2026-12-16']
      ]
    );
    assert.deepEqual(
      database.prepare('SELECT id, revision FROM delta_state').all()
        .map(row => [row.id, row.revision]),
      [['r101', 2]]
    );
    assert.deepEqual(
      database.prepare('SELECT id, epoch FROM writer').all().map(row => [row.id, row.epoch]),
      [['r101', 1]]
    );
    assert.deepEqual(
      database.prepare('SELECT subject, requirementId FROM grant').all()
        .map(row => [row.subject, row.requirementId]),
      [['A', 'R-101']]
    );
  } finally {
    database.close();
  }
});
