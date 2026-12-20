import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createManagedBackendRuntime } from '@worknerve/dsh-plugin/backend';
import * as fx from '../fixtures/risk-episode.mjs';
import { deploymentIncompleteReadUnit } from '../fixtures/source-isolation.mjs';

const A = { subject: 'A' }, T = { subject: 'T' };
const query = { capability: 'perception.risk.read', requirementId: 'REQ-050' };
const command = (id, readUnit, overrides = {}) =>
  ({ ...fx.deploymentCommandFor({ command: id, digest: 'digest-' + id, readUnit }), ...overrides });
const target = (snapshot, id = 'DEP-7') => snapshot.risks.find(item => item.targetId === id);
const deployment = { ...A, source: 'deployments' };

async function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'worknerve-risk-continuity-'));
  const database = join(root, 'req050.sqlite');
  const instances = [];
  t.after(async () => {
    for (const runtime of instances) await runtime.close();
    rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  });
  async function open() {
    const runtime = createManagedBackendRuntime({ req050DatabasePath: database });
    assert.equal(await runtime.start(), 'started');
    instances.push(runtime);
    const store = runtime.req050();
    const risk = store.risk();
    const view = runtime.openView('A');
    return { database, runtime, store, risk, view, open };
  }
  const instance = await open();
  for (const source of ['requirements', 'deployments']) {
    assert.equal(instance.store.grant({ ...T, source }).status, 'ok');
  }
  return instance;
}

test('#67 one recovered target invalidates only its own claims and projections across connections and restart', async t => {
  const first = await setup(t);
  const second = await first.open();
  const { store, risk } = first;
  assert.equal(store.applyDeploymentReadUnit(command('both', fx.twoTargetFailureRead())).events, 3);
  const current = risk.evaluate({ ...A, evaluatedAt: fx.T.t1000 });
  const [seven, eight] = current.newCandidates.map(intent => ({ ...A, intentKey: intent.intentKey }));
  assert.equal(risk.claim({ ...seven, at: fx.T.t1000 }).status, 'ok');
  assert.equal(risk.claim({ ...eight, at: fx.T.t1000 }).status, 'ok');
  const before = await first.view.query(query);
  const checkpoint = store.checkpoint(deployment);
  const read = command('other', fx.otherTargetRecoveryRead());
  const result = second.store.applyDeploymentReadUnit(read);
  assert.equal(result.status, 'ok');
  assert.equal(result.cursor, checkpoint.cursor);
  assert.equal(result.coverage, 'partial');
  assert.equal(store.checkpoint(deployment).generation, checkpoint.generation);
  assert.equal(second.store.applyDeploymentReadUnit(read).replayed, true);
  const after = await first.view.query(query);
  assert.notEqual(after.version, before.version);
  assert.deepEqual(target(after), target(before));
  assert.equal(target(after, 'DEP-8').signal.truth, 'false');
  assert.deepEqual(target(after, 'DEP-8').signal.evidence.map(event => event.status), ['failed', 'succeeded']);
  assert.deepEqual(after.notificationCandidates.map(item => item.targetId), ['DEP-7']);
  await first.runtime.close();
  await second.runtime.close();
  const restarted = await first.open();
  assert.deepEqual(await restarted.view.query(query), after);
  assert.deepEqual(restarted.risk.candidates(A).candidates, after.notificationCandidates);
  assert.equal(restarted.risk.accept({ ...eight, at: fx.T.t1015 }).status, 'conflict');
  assert.equal(restarted.risk.accept({ ...seven, at: fx.T.t1015 }).status, 'ok');
});

test('#67 a successful source commit cancels a pending prompt and timer before another evaluation', async t => {
  const { store, risk } = await setup(t);
  store.applyDeploymentReadUnit(command('failed', fx.firstFailureRead()));
  const { intentKey } = risk.evaluate({ ...A, evaluatedAt: fx.T.t1000 }).newCandidates[0];
  risk.evaluate({ ...T, evaluatedAt: fx.T.t1000 });
  const { dueToken } = risk.due(T).dues[0];
  assert.equal(store.applyDeploymentReadUnit(command('recovery', fx.recoveryRead())).status, 'ok');
  assert.equal(risk.claim({ ...A, intentKey, at: fx.T.t1025 }).status, 'conflict');
  assert.equal(risk.accept({ ...A, intentKey, at: fx.T.t1025 }).status, 'conflict');
  assert.equal(risk.history(A).intents[0].cancelReason, 'cleared');
  assert.equal(risk.due(T).dues[0].state, 'cancelled');
  assert.equal(risk.evaluate({ ...T, dueToken, evaluatedAt: fx.T.t1030 }).status, 'stale-due');
});

test('#67 gap between evaluations survives restart, replay and unrelated reads until this target is observed', async t => {
  const { store, risk, runtime, open } = await setup(t);
  const original = command('both', fx.twoTargetFailureRead());
  assert.equal(store.applyDeploymentReadUnit(original).status, 'ok');
  const [pending, claimed] = risk.evaluate({ ...A, evaluatedAt: fx.T.t1000 }).newCandidates;
  assert.equal(risk.claim({ ...A, intentKey: claimed.intentKey, at: fx.T.t1000 }).status, 'ok');
  risk.evaluate({ ...T, evaluatedAt: fx.T.t1000 });
  const { dueToken } = risk.due(T).dues[0];
  assert.equal(risk.setConnectivity({ connectivity: 'disconnected', at: fx.T.t1010 }).status, 'ok');
  assert.deepEqual(risk.candidates(A).candidates, []);
  assert.equal(risk.accept({ ...A, intentKey: claimed.intentKey, at: fx.T.t1015 }).status, 'conflict');
  assert.equal(target(risk.projection(T)).signal.truth, 'unknown');
  assert.equal(risk.setConnectivity({ connectivity: 'connected', at: fx.T.t1020 }).status, 'ok');
  await runtime.close();
  const live = await open();
  assert.equal(live.store.applyDeploymentReadUnit(original).replayed, true);
  const replay = structuredClone(original);
  replay.readUnit.pages[0].observedAt = fx.T.t1025;
  // The original #66 receipt digest excludes acquisition time on a
  // non-terminal page. A receipt hit cannot renew its proof.
  assert.equal(live.store.applyDeploymentReadUnit(replay).replayed, true);
  assert.equal(live.risk.evaluate({ ...T, dueToken, evaluatedAt: fx.T.t1030 }).status, 'stale-due');
  const withoutProof = live.risk.evaluate({ ...T, evaluatedAt: fx.T.t1030 });
  assert.deepEqual(withoutProof.newCandidates, []);
  assert.equal(target(withoutProof.projection).signal.truth, 'unknown');
  const oldPage = fx.twoPageRead({
    page1: { observedAt: fx.T.t1000, items: [fx.RUN.dep7Failed7] },
    page2: { observedAt: fx.T.t1035, items: [fx.RUN.dep8Failed1] }
  });
  assert.equal(live.store.applyDeploymentReadUnit(command('other', oldPage)).status, 'ok');
  const partial = live.risk.evaluate({ ...A, evaluatedAt: fx.T.t1035 });
  assert.equal(target(partial.projection).signal.truth, 'unknown');
  assert.equal(target(partial.projection, 'DEP-8').signal.truth, 'true');
  assert.deepEqual(partial.newCandidates, []);
  assert.equal(live.store.applyDeploymentReadUnit(command('fresh', fx.freshBaselineRead())).status, 'ok');
  const resumed = live.risk.evaluate({ ...T, evaluatedAt: fx.T.t1041 });
  assert.equal(target(resumed.projection).attention.nextDueAt, fx.fixedIso('11:11'));
  assert.deepEqual(resumed.newCandidates, []);
  const current = live.risk.evaluate({ ...A, evaluatedAt: fx.T.t1041 });
  assert.deepEqual(current.newCandidates.map(item => item.intentKey), [pending.intentKey]);
  assert.equal(live.risk.history(A).intents.find(item => item.targetId === 'DEP-8').attemptCount, 1);
});

test('#67 a genuine failed read breaks continuity, stale credentials and replay cannot change it', async t => {
  const { store, risk } = await setup(t);
  const initial = command('initial', fx.firstFailureRead());
  store.applyDeploymentReadUnit(initial);
  risk.evaluate({ ...T, evaluatedAt: fx.T.t1000 });
  const before = risk.projection(T);
  const checkpoint = store.checkpoint(deployment);
  for (const overrides of [{ generation: 1 }, { expectedCursor: 'stale' }, { subject: 'unknown' },
    { command: 'initial' }, { account: 'other' }]) {
    assert.notEqual(store.applyDeploymentReadUnit(command('lost', { status: 'unavailable' }, overrides)).status, 'ok');
    assert.deepEqual(risk.projection(T), before);
  }
  assert.equal(store.applyDeploymentReadUnit(command('lost', { status: 'unavailable' })).status, 'unavailable');
  assert.deepEqual(store.checkpoint(deployment), checkpoint);
  assert.equal(target(risk.projection(T)).signal.truth, 'unknown');
  assert.equal(store.applyDeploymentReadUnit(initial).replayed, true);
  const late = risk.evaluate({ ...T, evaluatedAt: fx.T.t1030 });
  assert.equal(target(late.projection).signal.truth, 'unknown');
  assert.deepEqual(late.newCandidates, []);
  assert.equal(store.applyDeploymentReadUnit(command('fresh', fx.freshBaselineRead())).events, 0);
  assert.equal(target(risk.evaluate({ ...T, evaluatedAt: fx.T.t1041 }).projection).attention.nextDueAt, fx.fixedIso('11:11'));
});

test('#67 missing deployment page pauses omitted targets, never the independent positive group', async t => {
  const { store, risk } = await setup(t);
  store.applyDeploymentReadUnit(command('both', fx.twoTargetFailureRead()));
  const original = risk.evaluate({ ...A, evaluatedAt: fx.T.t1000 });
  const batch = deploymentIncompleteReadUnit({
    page1: { observedAt: fx.T.t1010, items: [fx.RUN.dep8Recovered2] }
  });
  const result = store.applyDeploymentReadUnit(command('one-page', batch));
  assert.equal(result.outcome, 'partial');
  assert.equal(result.cursor, 'dep-c0:g2');
  const after = risk.projection(A);
  assert.equal(target(after).signal.truth, 'unknown');
  assert.equal(target(after, 'DEP-8').signal.truth, 'false');
  assert.deepEqual(after.notificationCandidates, []);
  for (const item of original.newCandidates) {
    assert.equal(risk.claim({ ...A, intentKey: item.intentKey, at: fx.T.t1015 }).status, 'conflict');
  }
});

test('#67 failed pages bound omitted and unseen targets across restart without borrowing the next page clock', async t => {
  for (const scenario of ['known', 'unseen', 'repeat', 'empty', 'invalid', 'unapproved']) {
    const { store, risk, runtime, open } = await setup(t);
    if (scenario !== 'unseen') {
      store.applyDeploymentReadUnit(command('both', fx.twoTargetFailureRead()));
      for (const who of [A, T]) risk.evaluate({ ...who, evaluatedAt: fx.T.t1000 });
    }
    const missing = (id, observedAt, items = [fx.RUN.dep8Recovered2]) =>
      store.applyDeploymentReadUnit(command(id, deploymentIncompleteReadUnit({ page1: { observedAt, items } })));
    if (scenario === 'invalid') {
      const invalid = fx.twoPageRead({
        page1: { observedAt: fx.T.t1020, items: [fx.RUN.dep8Recovered2] },
        page2: { observedAt: fx.T.t1130, items: [{ ...fx.RUN.dep9Succeeded1, status: 'waiting-for-review' }] }
      });
      const checkpoint = store.checkpoint(deployment);
      assert.equal(store.applyDeploymentReadUnit(command('invalid', invalid)).status, 'invalid');
      assert.deepEqual(store.checkpoint(deployment), checkpoint);
      assert.equal(target(risk.projection(A), 'DEP-8').signal.truth, 'unknown');
      assert.equal(target(risk.projection(A), 'DEP-8').signal.evidence.at(-1).status, 'failed');
    } else if (scenario === 'unapproved') {
      assert.equal(missing('unapproved', fx.T.t1020, [
        { ...fx.RUN.dep8Recovered2, groupKey: 'not-approved' }
      ]).status, 'not-approved');
    } else if (scenario === 'empty') {
      assert.equal(missing('empty', fx.T.t1020, []).status, 'incomplete');
    } else {
      assert.equal(missing('missing', fx.T.t1020).outcome, 'partial');
    }
    if (scenario === 'repeat') {
      assert.equal(missing('again', fx.T.t1035).outcome, 'partial');
      assert.equal(missing('delayed', fx.T.t1015).outcome, 'partial');
    }
    await runtime.close();
    const live = await open();
    const late = fx.twoPageRead({
      page1: { observedAt: scenario === 'repeat' ? fx.T.t1025 : fx.T.t1005, items: [fx.RUN.dep7Failed7] },
      page2: { observedAt: fx.T.t1040, items: [fx.RUN.dep9Succeeded1] }
    });
    assert.equal(live.store.applyDeploymentReadUnit(command('late', late)).status, 'ok');
    for (const who of [A, T]) {
      const evaluated = live.risk.evaluate({ ...who, evaluatedAt: fx.T.t1040 });
      assert.equal(target(evaluated.projection).signal.truth, 'unknown', scenario);
      assert.equal(target(evaluated.projection).attention.nextDueAt, null);
      assert.deepEqual(evaluated.newCandidates, []);
      assert.deepEqual(live.risk.candidates(who).candidates, []);
    }
    if (scenario === 'known') {
      assert.equal(target(await live.view.query(query), 'DEP-8').signal.truth, 'false');
      const old = live.risk.history(A).intents.find(item => item.targetId === 'DEP-7');
      assert.equal(live.risk.claim({ ...A, intentKey: old.intentKey, at: fx.T.t1041 }).status, 'conflict');
      assert.equal(live.risk.accept({ ...A, intentKey: old.intentKey, at: fx.T.t1041 }).status, 'conflict');
    }
    assert.equal(live.store.applyDeploymentReadUnit(command('new', fx.freshBaselineRead())).status, 'ok');
    const fresh = live.risk.evaluate({ ...T, evaluatedAt: fx.T.t1041 });
    assert.equal(target(fresh.projection).attention.nextDueAt, fx.fixedIso('11:11'));
  }
});

test('#67 late first evaluation cannot count time before a new observation or restore a timer from a backfill', async t => {
  const { store, risk } = await setup(t);
  store.applyDeploymentReadUnit(command('failed', fx.firstFailureRead()));
  risk.setConnectivity({ connectivity: 'disconnected', at: fx.T.t1010 });
  risk.setConnectivity({ connectivity: 'connected', at: fx.T.t1020 });
  const historical = fx.freshBaselineRead();
  for (const page of historical.pages) page.observedAt = fx.T.t1035;
  store.applyDeploymentReadUnit(command('historical', historical, { mode: 'backfill' }));
  assert.equal(target(risk.evaluate({ ...A, evaluatedAt: fx.T.t1035 }).projection).signal.truth, 'unknown');
  store.applyDeploymentReadUnit(command('baseline', fx.freshBaselineRead()));
  const result = risk.evaluate({ ...T, evaluatedAt: fx.T.t1100 });
  assert.deepEqual(result.newCandidates, []);
  const resumed = target(result.projection);
  assert.equal(resumed.episode.startedAt, fx.T.t1000Iso);
  assert.equal(resumed.episode.continuity.verifiedSince, fx.T.t1041Iso);
  assert.equal(resumed.attention.nextDueAt, fx.fixedIso('11:11'));
});

test('#67 an existing episode counts only the newly verified interval even when the next evaluation is late', async t => {
  const { store, risk } = await setup(t);
  store.applyDeploymentReadUnit(command('failed', fx.firstFailureRead()));
  risk.evaluate({ ...T, evaluatedAt: fx.T.t1000 });
  risk.setConnectivity({ connectivity: 'disconnected', at: fx.T.t1010 });
  risk.setConnectivity({ connectivity: 'connected', at: fx.T.t1040 });
  assert.equal(store.applyDeploymentReadUnit(command('fresh', fx.freshBaselineRead())).status, 'ok');
  assert.deepEqual(risk.candidates(T).candidates, []);
  const result = risk.evaluate({ ...T, evaluatedAt: fx.fixedAt('11:11') });
  assert.equal(result.newCandidates.length, 1);
  assert.equal(target(result.projection).episode.continuity.verifiedSince, fx.T.t1041Iso);
  assert.deepEqual(risk.due(T).dues.map(due => [due.dueAt, due.state]),
    [[fx.T.t1030Iso, 'cancelled'], [fx.fixedIso('11:11'), 'fired']]);
});

test('#67 outage before any target was known fences late pages, a transport heartbeat does not reset continuity', async t => {
  for (const scenario of ['late', 'fresh', 'heartbeat', 'unavailable']) {
    const { store, risk } = await setup(t);
    if (scenario === 'unavailable') {
      assert.equal(store.applyDeploymentReadUnit(command('lost', { status: 'unavailable' })).status, 'unavailable');
      assert.deepEqual(risk.evaluate({ ...T, evaluatedAt: fx.T.t1030 }).projection.risks, []);
      assert.equal(store.applyDeploymentReadUnit(command('late', fx.firstFailureRead())).status, 'ok');
      assert.equal(target(risk.evaluate({ ...T, evaluatedAt: fx.T.t1035 }).projection).signal.truth, 'unknown');
    } else {
      if (scenario !== 'heartbeat') risk.setConnectivity({ connectivity: 'disconnected', at: fx.T.t1010 });
      risk.setConnectivity({ connectivity: 'connected', at: fx.T.t1020 });
    }
    const fresh = scenario === 'fresh' || scenario === 'unavailable';
    const read = fresh ? fx.freshBaselineRead() : fx.firstFailureRead();
    assert.equal(store.applyDeploymentReadUnit(command('first', read)).status, 'ok');
    const evaluatedAt = fresh ? fx.T.t1041 : fx.T.t1030;
    const result = risk.evaluate({ ...T, evaluatedAt });
    const item = target(result.projection);
    if (scenario === 'heartbeat') {
      assert.equal(item.episode.continuity.verifiedSince, fx.T.t1000Iso);
      assert.equal(result.newCandidates.length, 1);
    } else {
      assert.equal(item.signal.truth, scenario === 'late' ? 'unknown' : 'true');
      assert.equal(item.attention.nextDueAt, scenario === 'late' ? null : fx.fixedIso('11:11'));
      assert.deepEqual(result.newCandidates, []);
    }
  }
});

test('#67 stale generation blocks direct delivery before and after another subject refreshes a different target', async t => {
  const { store, risk } = await setup(t);
  store.applyDeploymentReadUnit(command('both', fx.twoTargetFailureRead()));
  const [first] = risk.evaluate({ ...A, evaluatedAt: fx.T.t1000 }).newCandidates;
  const action = { ...A, intentKey: first.intentKey, at: fx.T.t1010 };
  assert.equal(store.revoke({ ...T, source: 'deployments', at: fx.T.t1005 }).status, 'ok');
  assert.equal(risk.claim(action).status, 'conflict');
  assert.equal(risk.accept(action).status, 'conflict');
  const updated = command('other', fx.otherTargetRecoveryRead(), { generation: 3, expectedCursor: 'dep-c0:g3' });
  assert.equal(store.applyDeploymentReadUnit(updated).status, 'ok');
  assert.equal(risk.accept(action).status, 'conflict');
  const reevaluated = risk.evaluate({ ...A, evaluatedAt: fx.T.t1010 });
  assert.equal(target(reevaluated.projection).signal.truth, 'unknown');
  assert.equal(risk.accept(action).status, 'conflict');
  assert.deepEqual(risk.projection(T), { status: 'unavailable' });
});

test('#67 legacy upgrade keeps receipts and history, requires target evidence before restoring a pending candidate', async t => {
  const { database, runtime, store, risk, open } = await setup(t);
  const input = command('initial', fx.firstFailureRead());
  const receipt = store.applyDeploymentReadUnit(input);
  const old = risk.evaluate({ ...A, evaluatedAt: fx.T.t1000 }).newCandidates[0];
  await runtime.close();
  const db = new DatabaseSync(database);
  try {
    // Remove only this release's new tables from the isolated fixture.
    db.exec('DROP TABLE risk_target_observation; DROP TABLE risk_source_interruption');
  } finally { db.close(); }
  const live = await open();
  assert.equal(target(live.risk.projection(A)).signal.truth, 'unknown');
  assert.equal(live.risk.accept({ ...A, intentKey: old.intentKey, at: fx.T.t1010 }).status, 'conflict');
  const replay = live.store.applyDeploymentReadUnit(input);
  assert.equal(replay.replayed, true);
  assert.equal(replay.token, receipt.token);
  assert.deepEqual(live.risk.evaluate({ ...A, evaluatedAt: fx.T.t1010 }).newCandidates, []);
  assert.equal(live.store.applyDeploymentReadUnit(command('fresh', fx.freshBaselineRead())).events, 0);
  assert.equal(live.risk.evaluate({ ...A, evaluatedAt: fx.T.t1041 }).newCandidates[0].intentKey, old.intentKey);
  assert.equal(live.risk.history(A).episodes.length, 1);
});

test('#67 rollback includes facts, recovery, claim and page proof if the receipt cannot commit', async t => {
  const { database, store, risk } = await setup(t);
  store.applyDeploymentReadUnit(command('both', fx.twoTargetFailureRead()));
  const [, eight] = risk.evaluate({ ...A, evaluatedAt: fx.T.t1000 }).newCandidates;
  assert.equal(risk.claim({ ...A, intentKey: eight.intentKey, at: fx.T.t1005 }).status, 'ok');
  const before = risk.projection(A);
  const checkpoint = store.checkpoint(deployment);
  const read = command('recovered', fx.otherTargetRecoveryRead());
  const db = new DatabaseSync(database);
  try {
    db.exec("CREATE TRIGGER fail_receipt BEFORE INSERT ON source_receipt BEGIN SELECT RAISE(ABORT,'receipt unavailable'); END");
    assert.throws(() => store.applyDeploymentReadUnit(read), /receipt unavailable/);
    assert.deepEqual(store.checkpoint(deployment), checkpoint);
    assert.deepEqual(risk.projection(A), before);
    assert.equal(db.prepare("SELECT status FROM deployment_run_fact WHERE run_id='DEP-8'").get().status, 'failed');
    assert.equal(db.prepare("SELECT last_page_ms FROM risk_target_observation WHERE target_id='DEP-8'").get().last_page_ms,
      Date.parse(fx.T.t1000));
    db.exec('DROP TRIGGER fail_receipt');
  } finally { db.close(); }
  assert.equal(store.applyDeploymentReadUnit(read).status, 'ok');
  assert.equal(risk.accept({ ...A, intentKey: eight.intentKey, at: fx.T.t1015 }).status, 'conflict');
});
