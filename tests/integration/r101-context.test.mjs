import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createManagedBackendRuntime } from '@worknerve/dsh-plugin/backend';
import { renderRequirements } from '@worknerve/dsh-plugin/client';

const requirementId = 'R-101';
const unavailable = { status: 'unavailable' };
const query = { capability: 'requirements.read' };
const initialRequirement = { id: 'R-101', title: 'Release preparation', plannedDate: '2026-12-18' };
const firstOccurrence = { prior: '2026-12-18', next: '2026-12-20' };
const secondOccurrence = { prior: '2026-12-20', next: '2026-12-22' };

function scratch(t) {
  const root = mkdtempSync(join(tmpdir(), 'worknerve-r101-context-'));
  const path = join(root, 'r101.sqlite');
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  return path;
}

async function open(path) {
  const runtime = createManagedBackendRuntime({ r101DatabasePath: path });
  assert.equal(runtime.r101Source('A'), undefined);
  assert.equal(runtime.r101View('A'), undefined);
  assert.equal(runtime.r101Perception('A'), undefined);
  assert.equal(await runtime.start(), 'started');
  return runtime;
}

function target(id = requirementId) {
  return { ...query, requirementId: id };
}

const changeFirst = {
  command: 'change-1',
  digest: 'sample-20',
  expectedEpoch: 1,
  subject: 'A',
  requirementId,
  date: '2026-12-20'
};

const changeSecond = {
  command: 'change-2',
  digest: 'sample-22',
  expectedEpoch: 1,
  subject: 'A',
  requirementId,
  date: '2026-12-22'
};

test('authorized Context reads the initial 12-18 plan with unknown coverage', async t => {
  const path = scratch(t);
  const runtime = await open(path);
  try {
    const source = runtime.r101Source('A');
    assert.ok(source);
    assert.deepEqual(source.listIds(), { ids: ['R-101'], coverage: 'unknown' });
    assert.deepEqual(source.find('R-101'), initialRequirement);
    assert.equal(source.find('R-999'), undefined);

    const view = runtime.r101View('A');
    assert.ok(view);
    assert.deepEqual(await view.query(query), {
      status: 'ok',
      requirements: [initialRequirement],
      coverage: 'unknown'
    });
    assert.deepEqual(await view.query(target()), {
      status: 'ok',
      requirements: [initialRequirement],
      coverage: 'unknown'
    });
    assert.equal(await renderRequirements(runtime.r101View('A')),
      'R-101 Release preparation · 2026-12-18\nCoverage unknown');

    assert.deepEqual(runtime.r101Perception('A'), {
      next: '2026-12-18',
      changed: false,
      original: '2026-12-18',
      occurrences: [],
      coverage: 'unknown'
    });
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('two committed reschedules move Context to 12-22 while Perception retains the original and occurrences', async t => {
  const path = scratch(t);
  const runtime = await open(path);
  try {
    const store = runtime.r101();
    assert.equal(store.applyReschedule(changeFirst).status, 'ok');
    assert.deepEqual(await runtime.r101View('A').query(query), {
      status: 'ok',
      requirements: [{ id: 'R-101', title: 'Release preparation', plannedDate: '2026-12-20' }],
      coverage: 'complete'
    });
    assert.deepEqual(runtime.r101Perception('A'), {
      next: '2026-12-20',
      changed: true,
      original: '2026-12-18',
      occurrences: [firstOccurrence],
      coverage: 'complete'
    });

    assert.equal(store.applyReschedule(changeSecond).status, 'ok');
    assert.deepEqual(await runtime.r101View('A').query(query), {
      status: 'ok',
      requirements: [{ id: 'R-101', title: 'Release preparation', plannedDate: '2026-12-22' }],
      coverage: 'complete'
    });
    assert.deepEqual(runtime.r101Perception('A'), {
      next: '2026-12-22',
      changed: true,
      original: '2026-12-18',
      occurrences: [firstOccurrence, secondOccurrence],
      coverage: 'complete'
    });
    assert.deepEqual(store.read({ subject: 'A', requirementId }), {
      original: '2026-12-18',
      current: '2026-12-22',
      occurrences: [firstOccurrence, secondOccurrence],
      coverage: 'complete'
    });
    assert.equal(await renderRequirements(runtime.r101View('A')),
      'R-101 Release preparation · 2026-12-22');
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('B and revoked A share unavailable targeted reads while unknown coverage is never complete', async t => {
  const path = scratch(t);
  const runtime = await open(path);
  try {
    const store = runtime.r101();
    assert.equal(store.applyReschedule(changeFirst).status, 'ok');
    assert.equal(store.applyReschedule(changeSecond).status, 'ok');

    const bSource = runtime.r101Source('B');
    assert.ok(bSource);
    assert.deepEqual(bSource.listIds(), { status: 'unavailable' });
    assert.equal(bSource.find('R-101'), undefined);
    assert.deepEqual(await runtime.r101View('B').query(target()), unavailable);
    assert.deepEqual(await runtime.r101View('B').query(query), unavailable);
    assert.deepEqual(runtime.r101Perception('B'), unavailable);

    const aSource = runtime.r101Source('A');
    assert.ok(aSource);
    assert.equal(aSource.find('R-999'), undefined);
    assert.deepEqual(await runtime.r101View('A').query(target('R-999')), unavailable);

    assert.deepEqual(store.revoke('A'), { status: 'ok' });
    const revoked = await runtime.r101View('A').query(target());
    const denied = await runtime.r101View('B').query(target());
    assert.deepEqual(revoked, unavailable);
    assert.deepEqual(revoked, denied);
    assert.deepEqual(await runtime.r101View('A').query(query), unavailable);
    assert.deepEqual(runtime.r101Perception('A'), unavailable);
    assert.equal(await renderRequirements(runtime.r101View('A')), 'unavailable');
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('restart preserves Context and Perception state and authorization', async t => {
  const path = scratch(t);
  const first = await open(path);
  try {
    assert.equal(first.r101().applyReschedule(changeFirst).status, 'ok');
    assert.equal(first.r101().applyReschedule(changeSecond).status, 'ok');
  } finally {
    assert.equal(await first.close(), 'closed');
  }

  const second = await open(path);
  let staleView;
  try {
    assert.deepEqual(await second.r101View('A').query(query), {
      status: 'ok',
      requirements: [{ id: 'R-101', title: 'Release preparation', plannedDate: '2026-12-22' }],
      coverage: 'complete'
    });
    assert.deepEqual(second.r101Perception('A'), {
      next: '2026-12-22',
      changed: true,
      original: '2026-12-18',
      occurrences: [firstOccurrence, secondOccurrence],
      coverage: 'complete'
    });
    assert.deepEqual(await second.r101View('B').query(target()), unavailable);
    assert.deepEqual(second.r101().revoke('A'), { status: 'ok' });
    staleView = second.r101View('A');
  } finally {
    assert.equal(await second.close(), 'closed');
  }
  assert.deepEqual(await staleView.query(query), unavailable);

  const third = await open(path);
  try {
    assert.deepEqual(await third.r101View('A').query(target()), unavailable);
    assert.deepEqual(await third.r101View('A').query(query), unavailable);
    assert.deepEqual(third.r101Perception('A'), unavailable);
  } finally {
    assert.equal(await third.close(), 'closed');
  }
});

test('the R-101 view also respects the assembly access ports', async t => {
  const path = scratch(t);
  const runtime = createManagedBackendRuntime({
    r101DatabasePath: path,
    ports: {
      access: { mayRead: () => false },
      source: { listIds: () => ({ ids: [], coverage: 'unknown' }), find: () => undefined }
    }
  });
  assert.equal(await runtime.start(), 'started');
  try {
    const view = runtime.r101View('A');
    assert.ok(view);
    assert.deepEqual(await view.query(query), { status: 'ok', requirements: [], coverage: 'unknown' });
    assert.deepEqual(runtime.r101().read({ subject: 'A', requirementId }),
      { original: '2026-12-18', current: '2026-12-18', occurrences: [], coverage: 'unknown' });
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});
