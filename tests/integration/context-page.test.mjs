import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createBackendRuntime, createManagedBackendRuntime } from '@worknerve/dsh-plugin/backend';
import { requirementsPageFixture } from '../fixtures/requirements-page.mjs';

const capability = 'requirements.read';
const unavailable = { status: 'unavailable' };
const cursorInvalid = { status: 'cursor-invalid' };
const invalidRequest = { status: 'invalid-request' };
const cancelled = { status: 'cancelled' };
const TTL_MS = 60_000;
const MAX_TOKENS = 64;

const A_ROWS = {
  'R-201': { id: 'R-201', title: 'Alpha intake', plannedDate: '2026-12-18' },
  'R-202': { id: 'R-202', title: 'Beta triage', plannedDate: '2026-12-16' },
  'R-203': { id: 'R-203', title: 'Gamma review', plannedDate: '2026-12-18' },
  'R-204': { id: 'R-204', title: 'Delta triage', plannedDate: '2026-12-15' },
  'R-205': { id: 'R-205', title: 'Release checkpoint', plannedDate: '2026-12-20' },
  'R-206': { id: 'R-206', title: 'Zeta review', plannedDate: '2026-12-16' },
  'R-207': { id: 'R-207', title: 'Eta triage', plannedDate: '2026-12-19' },
  'R-208': { id: 'R-208', title: 'Theta audit', plannedDate: '2026-12-17' },
  'R-209': { id: 'R-209', title: 'Iota review', plannedDate: '2026-12-18' },
  'R-210': { id: 'R-210', title: 'Kappa triage', plannedDate: '2026-12-20' },
  'R-211': { id: 'R-211', title: 'Lambda audit', plannedDate: '2026-12-15' },
  'R-212': { id: 'R-212', title: 'Mu review', plannedDate: '2026-12-19' },
  'R-213': { id: 'R-213', title: 'Nu intake', plannedDate: '2026-12-21' },
  'R-214': { id: 'R-214', title: 'Release checkpoint', plannedDate: '2026-12-17' }
};
const B_ROWS = {
  'R-202': A_ROWS['R-202'],
  'R-204': A_ROWS['R-204'],
  'R-301': { id: 'R-301', title: 'Board secret', plannedDate: '2026-12-14' }
};
const FULL_A = [
  'R-201', 'R-202', 'R-203', 'R-204', 'R-205', 'R-206', 'R-207',
  'R-208', 'R-209', 'R-210', 'R-211', 'R-212', 'R-213', 'R-214'
];
// Legacy readRequirements keeps raw source order; visible records are seeded
// out of id order so a missing paged tie-break cannot hide behind stable sort.
const SOURCE_ORDER_A = [
  'R-207', 'R-214', 'R-202', 'R-210', 'R-209', 'R-201', 'R-206',
  'R-213', 'R-204', 'R-212', 'R-205', 'R-211', 'R-203', 'R-208'
];
const ID_DESC = [...FULL_A].reverse();
const DATE_ASC = [
  'R-204', 'R-211', 'R-202', 'R-206', 'R-208', 'R-214',
  'R-201', 'R-203', 'R-209', 'R-207', 'R-212', 'R-205', 'R-210', 'R-213'
];
const DATE_DESC = [
  'R-213', 'R-205', 'R-210', 'R-207', 'R-212', 'R-201', 'R-203',
  'R-209', 'R-208', 'R-214', 'R-202', 'R-206', 'R-204', 'R-211'
];
const TITLE_ASC = [
  'R-201', 'R-202', 'R-204', 'R-207', 'R-203', 'R-209', 'R-210',
  'R-211', 'R-212', 'R-213', 'R-205', 'R-214', 'R-208', 'R-206'
];
const TITLE_DESC = [
  'R-206', 'R-208', 'R-205', 'R-214', 'R-213', 'R-212', 'R-211',
  'R-210', 'R-209', 'R-203', 'R-207', 'R-204', 'R-202', 'R-201'
];
const rowsOf = (ids, table = A_ROWS) => ids.map(id => table[id]);

async function collect(view, base) {
  const pages = [];
  let request = { capability, ...base };
  for (let step = 0; step < 40; step += 1) {
    const result = await view.query(request);
    pages.push(result);
    if (result.status !== 'ok') break;
    const continuation = result.page?.continuation;
    if (continuation === undefined) break;
    request = { ...request, continuation };
  }
  return pages;
}

function flatten(pages) {
  for (const page of pages) {
    assert.equal(page.status, 'ok', JSON.stringify(page));
    assert.ok(page.page, 'paged results carry page info');
  }
  return pages.flatMap(page => page.requirements);
}

function assertFrozenPage(page) {
  assert.equal(page.status, 'ok');
  assert.ok(Object.isFrozen(page));
  assert.ok(Object.isFrozen(page.requirements));
  assert.ok(Object.isFrozen(page.page));
  assert.ok(Object.isFrozen(page.page.limitations));
  for (const row of page.requirements) assert.ok(Object.isFrozen(row));
  assert.equal('continuation' in page.page, page.page.continuation !== undefined);
}

function start(fixture) {
  const runtime = createBackendRuntime(fixture);
  assert.equal(runtime.start(), 'started');
  return runtime;
}

test('legacy requirements.read stays unpaginated and backward compatible; paged selectors are opt-in', async t => {
  const fixture = requirementsPageFixture();
  const runtime = start(fixture);
  t.after(() => runtime.close());
  const view = runtime.openView('A');
  const legacy = await view.query({ capability });
  assert.equal(legacy.status, 'ok');
  assert.equal('page' in legacy, false);
  assert.equal(legacy.coverage, 'complete');
  assert.deepEqual(legacy.requirements, rowsOf(SOURCE_ORDER_A));
  assert.equal(legacy.requirements.some(row => row.id === 'R-101'), false);

  const legacyWithOldExtra = await view.query({ capability, subject: 'B' });
  assert.deepEqual(legacyWithOldExtra, legacy, 'legacy request extra fields were ignored before and remain ignored');
  assert.deepEqual(await view.query({ capability, requirementId: 'R-209' }), {
    status: 'ok', coverage: 'unknown', requirements: [A_ROWS['R-209']]
  });
  assert.deepEqual(await view.query({ capability, requirementId: 'R-101' }), unavailable);
  assert.deepEqual(await view.query({ capability: 'requirements.write', pageSize: 2 }), { status: 'unsupported' });
  assert.deepEqual(await view.query({ capability: 'requirements.write', offset: 1 }), { status: 'unsupported' });
  assert.deepEqual(await view.query({ capability, offset: 1 }), invalidRequest);
  assert.deepEqual(await view.query({ capability, remainingBudget: 50 }), invalidRequest);
  assert.deepEqual(await view.query({ capability, cursor: 'anything' }), invalidRequest);
  assert.equal(fixture.stats.findCalls.some(id => id.startsWith('R-101')), false);
  assert.equal(JSON.stringify(legacy).includes('restricted'), false);
  assert.equal(JSON.stringify(legacy).includes('internalNote'), false);
});

test('default stable id order paginates across five pages and the concatenation equals the full authorized list', async t => {
  const fixture = requirementsPageFixture();
  const runtime = start(fixture);
  t.after(() => runtime.close());
  const view = runtime.openView('A');
  const base = { pageSize: 3, maxItems: 50 };
  const pages = await collect(view, base);
  assert.equal(pages.length, 5);
  assert.deepEqual(pages.map(page => page.requirements.map(row => row.id)), [
    ['R-201', 'R-202', 'R-203'],
    ['R-204', 'R-205', 'R-206'],
    ['R-207', 'R-208', 'R-209'],
    ['R-210', 'R-211', 'R-212'],
    ['R-213', 'R-214']
  ]);
  assert.deepEqual(pages.map(page => page.page.remainingBudget), [47, 44, 41, 38, 36]);
  assert.deepEqual(pages.map(page => page.page.hasMore), [true, true, true, true, false]);
  assert.deepEqual(pages.map(page => page.page.limitations), [[], [], [], [], []]);
  assert.deepEqual(pages.map(page => page.page.continuation === undefined), [false, false, false, false, true]);
  const tokens = pages.slice(0, -1).map(page => page.page.continuation);
  assert.equal(new Set(tokens).size, 4);
  for (const token of tokens) {
    assert.equal(typeof token, 'string');
    assert.ok(token.length >= 20);
    assert.equal(token.includes('R-'), false);
    assert.equal(token.includes('demo'), false);
  }
  for (const page of pages) {
    assert.equal(page.coverage, 'complete');
    assertFrozenPage(page);
  }
  assert.deepEqual(flatten(pages), rowsOf(FULL_A));
  assert.equal(JSON.stringify(pages).includes('Hidden'), false);
  assert.equal(JSON.stringify(pages).includes('Board secret'), false);
  assert.equal(fixture.stats.findCalls.every(id => !['R-101', 'R-102', 'R-103', 'R-301'].includes(id)), true,
    'hidden/unauthorized records are never loaded into a paged result');
});

test('every whitelisted sort uses a stable canonical id tie-break including across page boundaries', async t => {
  const fixture = requirementsPageFixture();
  const runtime = start(fixture);
  t.after(() => runtime.close());
  const view = runtime.openView('A');
  const cases = [
    { sort: { field: 'id' }, ids: FULL_A },
    { sort: { field: 'id', direction: 'desc' }, ids: ID_DESC },
    { sort: { field: 'plannedDate' }, ids: DATE_ASC },
    { sort: { field: 'plannedDate', direction: 'desc' }, ids: DATE_DESC },
    { sort: { field: 'title' }, ids: TITLE_ASC },
    { sort: { field: 'title', direction: 'desc' }, ids: TITLE_DESC }
  ];
  for (const { sort, ids } of cases) {
    const label = JSON.stringify(sort);
    const pages = await collect(view, { pageSize: 3, maxItems: 50, sort });
    assert.equal(pages.length, 5, label);
    assert.deepEqual(flatten(pages), rowsOf(ids), label);
    assert.deepEqual(flatten(pages).map(row => row.id), ids, label);
    assert.equal(pages.at(-1).page.hasMore, false, label);
    const tokens = pages.slice(0, -1).map(page => page.page.continuation);
    assert.equal(new Set(tokens).size, 4, label);
    for (const page of pages) assertFrozenPage(page);
  }
  // Equal plannedDate values straddle page boundaries; equal titles straddle a
  // descending-title page boundary. Both continuations stay in canonical order.
  const splitDate = await collect(view, { pageSize: 3, maxItems: 50, sort: { field: 'plannedDate' } });
  assert.deepEqual(splitDate[1].requirements.map(row => row.id), ['R-206', 'R-208', 'R-214']);
  assert.deepEqual(splitDate[2].requirements.map(row => row.id), ['R-201', 'R-203', 'R-209']);
  const splitTitle = await collect(view, { pageSize: 3, maxItems: 50, sort: { field: 'title', direction: 'desc' } });
  assert.deepEqual(splitTitle[0].requirements.map(row => row.id), ['R-206', 'R-208', 'R-205']);
  assert.deepEqual(splitTitle[1].requirements.map(row => row.id), ['R-214', 'R-213', 'R-212']);
});

test('whitelisted filters run only on authorized public fields and page independently of hidden rows', async t => {
  const fixture = requirementsPageFixture();
  const runtime = start(fixture);
  t.after(() => runtime.close());
  const view = runtime.openView('A');
  const cases = [
    {
      request: { filter: { plannedDateFrom: '2026-12-18', plannedDateTo: '2026-12-19' }, pageSize: 2, maxItems: 50 },
      ids: ['R-201', 'R-203', 'R-207', 'R-209', 'R-212'], pageCount: 3
    },
    {
      request: { filter: { titleContains: 'review' }, pageSize: 2, maxItems: 50 },
      ids: ['R-203', 'R-206', 'R-209', 'R-212'], pageCount: 2
    },
    {
      request: {
        filter: { titleContains: 'triage' }, sort: { field: 'plannedDate', direction: 'asc' },
        pageSize: 2, maxItems: 50
      },
      ids: ['R-204', 'R-202', 'R-207', 'R-210'], pageCount: 2
    },
    {
      request: { filter: { plannedDateFrom: '2026-12-20' }, pageSize: 2, maxItems: 50 },
      ids: ['R-205', 'R-210', 'R-213'], pageCount: 2
    },
    {
      request: { filter: { plannedDateTo: '2026-12-15' }, pageSize: 2, maxItems: 50 },
      ids: ['R-204', 'R-211'], pageCount: 1
    },
    {
      request: { filter: { titleContains: 'Release' }, pageSize: 2, maxItems: 50 },
      ids: ['R-205', 'R-214'], pageCount: 1
    },
    {
      request: { filter: { titleContains: 'triage' }, pageSize: 2, maxItems: 50 },
      ids: ['R-202', 'R-204', 'R-207', 'R-210'], pageCount: 2
    },
    {
      request: { filter: {}, pageSize: 4, maxItems: 50 },
      ids: FULL_A, pageCount: 4
    }
  ];
  for (const { request, ids, pageCount } of cases) {
    const pages = await collect(view, request);
    assert.equal(pages.length, pageCount, JSON.stringify(request));
    assert.deepEqual(flatten(pages), rowsOf(ids), JSON.stringify(request));
  }
  const emptyPage = {
    status: 'ok', requirements: [], coverage: 'complete',
    page: { hasMore: false, remainingBudget: 10, limitations: [] }
  };
  assert.deepEqual(await view.query({ capability, pageSize: 2, maxItems: 10, filter: { titleContains: 'no-such-title' } }), emptyPage);
  const hiddenOnly = await view.query({ capability, pageSize: 2, maxItems: 10, filter: { titleContains: 'Hidden' } });
  assert.deepEqual(hiddenOnly, emptyPage);
  assert.equal(JSON.stringify(hiddenOnly).includes('Hidden'), false);
  assert.equal(fixture.stats.findCalls.every(id => !['R-101', 'R-102', 'R-103', 'R-301'].includes(id)), true);
});

test('hidden-only changes and non-projected attribute changes never disturb pages, budget or continuation', async t => {
  const fixture = requirementsPageFixture();
  const runtime = start(fixture);
  t.after(() => runtime.close());
  const view = runtime.openView('A');
  const base = { pageSize: 3, maxItems: 50 };
  const first = await view.query({ capability, ...base });
  assert.deepEqual(first.requirements.map(row => row.id), ['R-201', 'R-202', 'R-203']);
  const before = fixture.revision();
  const token = first.page.continuation;
  fixture.setRecord('R-101', { title: 'Changed hidden rehearsal', plannedDate: '2026-12-30', internalNote: 'changed', rank: -5 });
  fixture.setRecord('R-102', { title: 'Zeta review', plannedDate: '2026-12-19' });
  fixture.addRecord({ id: 'R-104', title: 'Hidden review extra', plannedDate: '2026-12-02' });
  fixture.removeRecord('R-103');
  fixture.setRecord('R-209', { internalNote: 'changed non-projected note', rank: 999 });
  fixture.revoke('B', 'R-301');
  fixture.bumpSourceRevision();
  assert.ok(fixture.revision() > before, 'synthetic source revision advanced while authorized projection for A stayed equal');

  const rest = await collect(view, { ...base, continuation: token });
  assert.equal(rest.length, 4);
  assert.deepEqual([first, ...rest].flatMap(page => page.requirements.map(row => row.id)), FULL_A);
  assert.deepEqual(rest.map(page => page.page.remainingBudget), [44, 41, 38, 36]);
  assert.deepEqual(rest.map(page => page.page.hasMore), [true, true, true, false]);
  assert.deepEqual([first, ...rest].flatMap(page => page.requirements), rowsOf(FULL_A));
  assert.equal(JSON.stringify([first, ...rest]).includes('Hidden'), false);
  assert.equal(JSON.stringify([first, ...rest]).includes('restricted'), false);
  assert.equal('internalNote' in first.requirements[0], false);
  assert.equal('rank' in first.requirements[0], false);
});

test('related visible changes outside an active filter do not disturb a filtered continuation', async t => {
  const fixture = requirementsPageFixture({ sourceRevision: 41 });
  const runtime = start(fixture);
  t.after(() => runtime.close());
  const view = runtime.openView('A');
  const base = { pageSize: 2, maxItems: 50, filter: { titleContains: 'review' } };
  const first = await view.query({ capability, ...base });
  assert.deepEqual(first.requirements.map(row => row.id), ['R-203', 'R-206']);
  assert.equal(first.page.remainingBudget, 48);
  const token = first.page.continuation;
  const before = fixture.revision();
  fixture.setRecord('R-201', { title: 'Alpha intake revised', plannedDate: '2026-12-25' });
  fixture.setRecord('R-202', { title: 'Beta adjusted', plannedDate: '2026-12-14' });
  fixture.setRecord('R-209', { internalNote: 'changed hidden attribute', rank: 500 });
  assert.ok(fixture.revision() > before);

  const second = await view.query({ capability, ...base, continuation: token });
  assert.equal(second.status, 'ok');
  assert.deepEqual(second.requirements, rowsOf(['R-209', 'R-212']));
  assert.deepEqual(second.page, { hasMore: false, remainingBudget: 46, limitations: [] });
  assert.equal(JSON.stringify(second).includes('revised'), false);
  assert.equal(JSON.stringify(second).includes('adjusted'), false);

  const fresh = flatten(await collect(view, { pageSize: 5, maxItems: 50 }));
  assert.deepEqual(fresh.find(row => row.id === 'R-201'), { id: 'R-201', title: 'Alpha intake revised', plannedDate: '2026-12-25' });
  assert.deepEqual(fresh.find(row => row.id === 'R-202'), { id: 'R-202', title: 'Beta adjusted', plannedDate: '2026-12-14' });
});

test('related reschedule, insertion, deletion, sort-key, filter-membership and coverage changes invalidate old tokens for safe restart', async () => {
  const base = { pageSize: 3, maxItems: 50 };

  // Reschedule of an authorized visible row changes projected output even when id order is unchanged.
  {
    const fixture = requirementsPageFixture();
    const runtime = start(fixture);
    try {
      const view = runtime.openView('A');
      const first = await view.query({ capability, ...base });
      const token = first.page.continuation;
      fixture.setRecord('R-210', { plannedDate: '2026-12-25' });
      assert.deepEqual(await view.query({ capability, ...base, continuation: token }), cursorInvalid);
      assert.deepEqual(await view.query({ capability, ...base, continuation: token }), cursorInvalid);
      const freshRows = flatten(await collect(view, base));
      assert.deepEqual(freshRows.map(row => row.id), FULL_A);
      assert.equal(freshRows.find(row => row.id === 'R-210').plannedDate, '2026-12-25');
    } finally { runtime.close(); }
  }

  // Reschedule moves a row across the baseline order of a plannedDate sort.
  {
    const fixture = requirementsPageFixture();
    const runtime = start(fixture);
    try {
      const view = runtime.openView('A');
      const request = { ...base, sort: { field: 'plannedDate', direction: 'asc' } };
      const first = await view.query({ capability, ...request });
      assert.deepEqual(first.requirements.map(row => row.id), ['R-204', 'R-211', 'R-202']);
      const token = first.page.continuation;
      fixture.setRecord('R-213', { plannedDate: '2026-12-14' });
      assert.deepEqual(await view.query({ capability, ...request, continuation: token }), cursorInvalid);
      const freshRows = flatten(await collect(view, request));
      assert.deepEqual(freshRows.map(row => row.id), [
        'R-213', 'R-204', 'R-211', 'R-202', 'R-206', 'R-208', 'R-214',
        'R-201', 'R-203', 'R-209', 'R-207', 'R-212', 'R-205', 'R-210'
      ]);
      assert.equal(freshRows[0].plannedDate, '2026-12-14');
    } finally { runtime.close(); }
  }

  // Insertion of a newly authorized visible row changes the baseline set.
  {
    const fixture = requirementsPageFixture();
    fixture.grant('A', 'R-220');
    const runtime = start(fixture);
    try {
      const view = runtime.openView('A');
      const first = await view.query({ capability, ...base });
      const token = first.page.continuation;
      fixture.addRecord({ id: 'R-220', title: 'Omega audit', plannedDate: '2026-12-16' });
      assert.deepEqual(await view.query({ capability, ...base, continuation: token }), cursorInvalid);
      const freshRows = flatten(await collect(view, base));
      assert.deepEqual(freshRows.map(row => row.id), [...FULL_A, 'R-220']);
    } finally { runtime.close(); }
  }

  // Deletion of an authorized visible row changes the baseline set.
  {
    const fixture = requirementsPageFixture();
    const runtime = start(fixture);
    try {
      const view = runtime.openView('A');
      const first = await view.query({ capability, ...base });
      const token = first.page.continuation;
      fixture.removeRecord('R-207');
      assert.deepEqual(await view.query({ capability, ...base, continuation: token }), cursorInvalid);
      assert.deepEqual(flatten(await collect(view, base)).map(row => row.id), FULL_A.filter(id => id !== 'R-207'));
    } finally { runtime.close(); }
  }

  // A visible change outside the filter can move a row into the filtered baseline.
  {
    const fixture = requirementsPageFixture();
    const runtime = start(fixture);
    try {
      const view = runtime.openView('A');
      const request = { pageSize: 2, maxItems: 50, filter: { titleContains: 'review' } };
      const first = await view.query({ capability, ...request });
      assert.deepEqual(first.requirements.map(row => row.id), ['R-203', 'R-206']);
      const token = first.page.continuation;
      fixture.setRecord('R-201', { title: 'Alpha review' });
      assert.deepEqual(await view.query({ capability, ...request, continuation: token }), cursorInvalid);
      const freshRows = flatten(await collect(view, request));
      assert.deepEqual(freshRows.map(row => row.id), ['R-201', 'R-203', 'R-206', 'R-209', 'R-212']);
      assert.equal(freshRows[0].title, 'Alpha review');
    } finally { runtime.close(); }
  }

  // Source coverage is part of the delivered baseline; a change requires restart.
  {
    const fixture = requirementsPageFixture();
    const runtime = start(fixture);
    try {
      const view = runtime.openView('A');
      const first = await view.query({ capability, ...base });
      const token = first.page.continuation;
      fixture.setCoverage('unknown');
      assert.deepEqual(await view.query({ capability, ...base, continuation: token }), cursorInvalid);
      const pages = await collect(view, base);
      assert.deepEqual(flatten(pages), rowsOf(FULL_A));
      assert.equal(pages.every(page => page.coverage === 'unknown'), true);
    } finally { runtime.close(); }
  }
});

test('continuation query switching and malformed or forbidden request fields are rejected without consuming the token', async t => {
  const fixture = requirementsPageFixture();
  const runtime = start(fixture);
  t.after(() => runtime.close());
  const view = runtime.openView('A');
  const base = { capability, pageSize: 3, maxItems: 9, sort: { field: 'plannedDate', direction: 'asc' } };
  const first = await view.query({ capability, ...base });
  assert.deepEqual(first.requirements.map(row => row.id), ['R-204', 'R-211', 'R-202']);
  assert.equal(first.page.remainingBudget, 6);
  const token = first.page.continuation;
  assert.equal(typeof token, 'string');

  const mismatches = [
    ['filter switch', { ...base, continuation: token, filter: { titleContains: 'review' } }],
    ['sort field switch', { ...base, continuation: token, sort: { field: 'id', direction: 'asc' } }],
    ['sort direction switch', { ...base, continuation: token, sort: { field: 'plannedDate', direction: 'desc' } }],
    ['pageSize switch', { ...base, continuation: token, pageSize: 2 }],
    ['maxItems enlargement', { ...base, continuation: token, maxItems: 50 }],
    ['maxItems reduction', { ...base, continuation: token, maxItems: 10 }],
    ['defaults instead of original query', { capability, continuation: token }]
  ];
  for (const [label, request] of mismatches) {
    assert.deepEqual(await view.query(request), cursorInvalid, label);
  }
  // Equivalent normalized query options (empty filter means no filter) are accepted.
  const equivalent = await view.query({ ...base, continuation: token, filter: {} });
  assert.equal(equivalent.status, 'ok');
  assert.deepEqual(equivalent.requirements.map(row => row.id), ['R-206', 'R-208', 'R-214']);

  const longTitle = 'x'.repeat(81);
  const malformed = [
    ['numeric continuation', { ...base, continuation: 123 }],
    ['object continuation', { ...base, continuation: { token } }],
    ['empty continuation', { ...base, continuation: '' }],
    ['overlong continuation', { ...base, continuation: 'x'.repeat(129) }],
    ['client offset', { ...base, continuation: token, offset: 3 }],
    ['client remaining budget', { ...base, continuation: token, remainingBudget: 999 }],
    ['client total budget', { ...base, continuation: token, budget: 999 }],
    ['client after key', { ...base, continuation: token, afterKey: { id: 'R-202' } }],
    ['subject override', { ...base, continuation: token, subject: 'B' }],
    ['scope override', { ...base, continuation: token, scope: 'other' }],
    ['destination override', { ...base, continuation: token, destination: 'external' }],
    ['purpose override', { ...base, continuation: token, purpose: 'requirements.write' }],
    ['requirementId with paging', { ...base, continuation: token, requirementId: 'R-201' }],
    ['unknown extra first page field', { capability, pageSize: 3, maxItems: 9, offset: 0 }],
    ['pageSize zero', { capability, pageSize: 0 }],
    ['pageSize above max', { capability, pageSize: 11 }],
    ['pageSize negative', { capability, pageSize: -1 }],
    ['pageSize fraction', { capability, pageSize: 1.5 }],
    ['pageSize string', { capability, pageSize: '3' }],
    ['pageSize null', { capability, pageSize: null }],
    ['maxItems zero', { capability, maxItems: 0 }],
    ['maxItems above max', { capability, maxItems: 51 }],
    ['maxItems fraction', { capability, maxItems: 2.5 }],
    ['maxItems string', { capability, maxItems: '5' }],
    ['filter hidden field internalNote', { capability, filter: { internalNote: 'note R-201' } }],
    ['filter hidden field rank', { capability, filter: { rank: 11 } }],
    ['filter inverted dates', { capability, filter: { plannedDateFrom: '2026-12-31', plannedDateTo: '2026-12-01' } }],
    ['filter impossible date', { capability, filter: { plannedDateFrom: '2026-02-30' } }],
    ['filter non-date', { capability, filter: { plannedDateFrom: '20261201' } }],
    ['filter empty title', { capability, filter: { titleContains: '' } }],
    ['filter overlong title', { capability, filter: { titleContains: longTitle } }],
    ['filter non-string title', { capability, filter: { titleContains: 7 } }],
    ['filter array', { capability, filter: [] }],
    ['filter string', { capability, filter: 'review' }],
    ['sort hidden field', { capability, sort: { field: 'internalNote' } }],
    ['sort rank field', { capability, sort: { field: 'rank' } }],
    ['sort missing field', { capability, sort: {} }],
    ['sort bad direction', { capability, sort: { field: 'id', direction: 'sideways' } }],
    ['sort extra key', { capability, sort: { field: 'id', extra: 1 } }],
    ['sort string', { capability, sort: 'id' }],
    ['filter extra key with query', { capability, pageSize: 3, maxItems: 9, filter: { titleContains: 'review', internalNote: 'x' } }],
    ['requirementId with first page', { capability, pageSize: 3, maxItems: 9, requirementId: 'R-201' }]
  ];
  for (const [label, request] of malformed) {
    assert.deepEqual(await view.query(request), invalidRequest, label);
  }

  // None of the rejected requests consumed or altered the original token.
  const second = await view.query({ capability, ...base, continuation: token });
  assert.equal(second.status, 'ok');
  assert.deepEqual(second.requirements.map(row => row.id), ['R-206', 'R-208', 'R-214']);
  assert.equal(second.page.remainingBudget, 3);
  assert.equal(typeof second.page.continuation, 'string');

  // A fresh query without continuation may choose a different filter and sort.
  const switched = await collect(view, { pageSize: 2, maxItems: 50, filter: { titleContains: 'review' }, sort: { field: 'id', direction: 'asc' } });
  assert.deepEqual(flatten(switched).map(row => row.id), ['R-203', 'R-206', 'R-209', 'R-212']);
});

test('tokens are bound to the caller handle, subject, route, destination and scope', async t => {
  const fixture = requirementsPageFixture();
  const runtime = start(fixture);
  t.after(() => runtime.close());
  const base = { pageSize: 3, maxItems: 50 };
  const a = runtime.openView('A');
  const b = runtime.openView('B');
  const first = await a.query({ capability, ...base });
  assert.deepEqual(first.requirements.map(row => row.id), ['R-201', 'R-202', 'R-203']);
  const token = first.page.continuation;
  assert.deepEqual(
    await a.query({ capability: 'requirements.context.read', requirementId: 'R-201', continuation: token }),
    invalidRequest,
    'a requirements.read continuation token is never interpreted for another purpose'
  );
  assert.deepEqual(await a.query({ capability: 'requirements.context.read', pageSize: 2 }), invalidRequest);

  // Another subject handle has its own registry and its own authorized list.
  assert.deepEqual(await b.query({ capability, ...base, continuation: token }), cursorInvalid);
  const bPages = await collect(b, { pageSize: 2, maxItems: 50 });
  assert.deepEqual(flatten(bPages), rowsOf(['R-202', 'R-204', 'R-301'], B_ROWS));
  assert.deepEqual(bPages.map(page => page.requirements.map(row => row.id)), [['R-202', 'R-204'], ['R-301']]);
  assert.deepEqual(await b.query({ capability: 'requirements.write', continuation: token }), { status: 'unsupported' });
  // The original caller token is untouched by the rejected cross-handle use.
  const second = await a.query({ capability, ...base, continuation: token });
  assert.deepEqual(second.requirements.map(row => row.id), ['R-204', 'R-205', 'R-206']);

  // Peer-bound scope/destination/purpose: direct port is denied once a peer
  // resolver exists, and each connected handle owns its tokens.
  const bound = requirementsPageFixture({ contextBound: true, allowedDestination: 'screen', allowedScope: 'demo' });
  const bindings = new Map();
  const peer = {};
  const otherPeer = {};
  bindings.set(peer, { channel: 'req-screen', subject: 'A', scope: 'demo', destination: 'screen' });
  bindings.set(otherPeer, { channel: 'req-other', subject: 'A', scope: 'other', destination: 'screen' });
  const peerRuntime = createBackendRuntime({
    ...bound,
    authorizePeer(candidate) {
      const entry = bindings.get(candidate);
      return entry ? { ...entry } : undefined;
    }
  });
  assert.equal(peerRuntime.start(), 'started');
  try {
    assert.deepEqual(await peerRuntime.openView('A').query({ capability, ...base }), unavailable);
    const connected = peerRuntime.connectView(peer);
    const other = peerRuntime.connectView(otherPeer);
    assert.ok(connected);
    assert.ok(other);
    const peerFirst = await connected.query({ capability, ...base });
    assert.deepEqual(peerFirst.requirements.map(row => row.id), ['R-201', 'R-202', 'R-203']);
    const peerToken = peerFirst.page.continuation;
    assert.deepEqual(await other.query({ capability, ...base, continuation: peerToken }), cursorInvalid);
    assert.deepEqual(await connected.query({ capability: 'requirements.context.read', requirementId: 'R-101', continuation: peerToken }), invalidRequest);
    connected.disconnect();
    other.disconnect();
    assert.deepEqual(await connected.query({ capability, ...base, continuation: peerToken }), unavailable);
    const again = peerRuntime.connectView(peer);
    assert.ok(again);
    assert.deepEqual(await again.query({ capability, ...base, continuation: peerToken }), cursorInvalid);
    const fresh = await again.query({ capability, ...base });
    assert.equal(fresh.status, 'ok');
    // Route change on the live peer invalidates and disconnects the old handle.
    bindings.set(peer, { channel: 'req-screen', subject: 'A', scope: 'demo', destination: 'external' });
    assert.deepEqual(await again.query({ capability, ...base, continuation: fresh.page.continuation }), unavailable);
    assert.deepEqual(await again.query({ capability, ...base }), unavailable);
    bindings.set(peer, { channel: 'req-screen', subject: 'A', scope: 'other', destination: 'screen' });
    const changedScope = peerRuntime.connectView(peer);
    assert.ok(changedScope);
    assert.deepEqual(await changedScope.query({ capability, ...base, continuation: fresh.page.continuation }), cursorInvalid);
    changedScope.disconnect();
  } finally {
    assert.equal(peerRuntime.close(), 'closed');
  }
});

test('revoking a delivered requirement refuses tokens and fences the old handle; re-grant never revives it', async t => {
  const fixture = requirementsPageFixture();
  const runtime = start(fixture);
  t.after(() => runtime.close());
  const view = runtime.openView('A');
  const base = { pageSize: 3, maxItems: 50 };
  const first = await view.query({ capability, ...base });
  const token = first.page.continuation;

  fixture.revoke('A', 'R-202');
  assert.deepEqual(await view.query({ capability, ...base, continuation: token }), unavailable);
  fixture.grant('A', 'R-202');
  assert.deepEqual(await view.query({ capability, ...base, continuation: token }), unavailable);
  assert.deepEqual(await view.query({ capability, ...base }), unavailable, 'a fenced paged handle requires a fresh handle');
  assert.deepEqual(await view.query({ capability, ...base, continuation: token }), unavailable);

  const fresh = runtime.openView('A');
  assert.deepEqual(await fresh.query({ capability, ...base, continuation: token }), cursorInvalid,
    'old tokens are unknown to fresh handles');
  const pages = await collect(fresh, base);
  assert.deepEqual(flatten(pages), rowsOf(FULL_A));
});

test('delivered-resource revalidation still catches revocation under a misbehaving constant revision', async t => {
  const fixture = requirementsPageFixture();
  fixture.access.contextRevision = () => 7;
  const runtime = start(fixture);
  t.after(() => runtime.close());
  const view = runtime.openView('A');
  const base = { pageSize: 3, maxItems: 50 };
  const first = await view.query({ capability, ...base });
  const token = first.page.continuation;
  fixture.revoke('A', 'R-202');
  assert.deepEqual(await view.query({ capability, ...base, continuation: token }), unavailable);
  assert.deepEqual(await view.query({ capability, ...base }), unavailable);
  fixture.grant('A', 'R-202');
  assert.deepEqual(await view.query({ capability, ...base, continuation: token }), unavailable);
  const fresh = runtime.openView('A');
  assert.deepEqual(flatten(await collect(fresh, base)), rowsOf(FULL_A));
});

test('revoking an undelivered requirement rejects old-generation tokens but does not poison the handle', async t => {
  const fixture = requirementsPageFixture();
  const runtime = start(fixture);
  t.after(() => runtime.close());
  const view = runtime.openView('A');
  const base = { pageSize: 3, maxItems: 50 };
  const first = await view.query({ capability, ...base });
  const token = first.page.continuation;
  fixture.revoke('A', 'R-210');
  assert.deepEqual(await view.query({ capability, ...base, continuation: token }), cursorInvalid);
  assert.deepEqual(await view.query({ capability, ...base, continuation: token }), cursorInvalid);

  const pages = await collect(view, base);
  assert.deepEqual(flatten(pages).map(row => row.id), FULL_A.filter(id => id !== 'R-210'));
  const secondToken = pages[0].page.continuation;
  fixture.grant('A', 'R-210');
  assert.deepEqual(await view.query({ capability, ...base, continuation: secondToken }), cursorInvalid);
  const restored = await collect(view, base);
  assert.deepEqual(flatten(restored), rowsOf(FULL_A));
});

test('an unrelated authorization generation change invalidates old tokens; a fresh query safely restarts', async t => {
  const fixture = requirementsPageFixture();
  const runtime = start(fixture);
  t.after(() => runtime.close());
  const view = runtime.openView('A');
  const base = { pageSize: 3, maxItems: 50 };
  const first = await view.query({ capability, ...base });
  const token = first.page.continuation;
  fixture.grant('A', 'R-101');
  assert.deepEqual(await view.query({ capability, ...base, continuation: token }), cursorInvalid);
  assert.deepEqual(await view.query({ capability, ...base, continuation: token }), cursorInvalid);
  const pages = await collect(view, base);
  assert.deepEqual(flatten(pages).map(row => row.id), ['R-101', ...FULL_A]);
  assert.deepEqual(flatten(pages)[0], { id: 'R-101', title: 'Hidden rehearsal', plannedDate: '2026-12-01' });
});

test('authorization generation changes invalidate tokens even when the filtered baseline stays identical', async t => {
  const fixture = requirementsPageFixture();
  const runtime = start(fixture);
  t.after(() => runtime.close());
  const view = runtime.openView('A');
  const base = { pageSize: 2, maxItems: 50, filter: { titleContains: 'review' } };
  const first = await view.query({ capability, ...base });
  assert.deepEqual(first.requirements.map(row => row.id), ['R-203', 'R-206']);
  const token = first.page.continuation;
  // R-301 is authorized by the new grant but its title/date do not match the
  // active filter, so the filtered projection is unchanged while the trusted
  // authorization revision advances.
  fixture.grant('A', 'R-301');
  assert.deepEqual(await view.query({ capability, ...base, continuation: token }), cursorInvalid);
  const pages = await collect(view, base);
  assert.deepEqual(flatten(pages), rowsOf(['R-203', 'R-206', 'R-209', 'R-212']));
  const allRows = flatten(await collect(view, { pageSize: 10, maxItems: 50 }));
  assert.ok(allRows.some(row => row.id === 'R-301'));
});

test('invalidating an old-generation token preserves chains already issued for the current generation', async t => {
  const fixture = requirementsPageFixture();
  const runtime = start(fixture);
  t.after(() => runtime.close());
  const view = runtime.openView('A');
  const base = { pageSize: 3, maxItems: 50 };
  const oldFirst = await view.query({ capability, ...base });
  const oldToken = oldFirst.page.continuation;
  fixture.revoke('A', 'R-210');
  const currentFirst = await view.query({ capability, ...base });
  const currentToken = currentFirst.page.continuation;
  assert.deepEqual(oldFirst.requirements.map(row => row.id), ['R-201', 'R-202', 'R-203']);
  assert.deepEqual(currentFirst.requirements.map(row => row.id), ['R-201', 'R-202', 'R-203']);

  assert.deepEqual(await view.query({ capability, ...base, continuation: oldToken }), cursorInvalid);
  const currentSecond = await view.query({ capability, ...base, continuation: currentToken });
  assert.equal(currentSecond.status, 'ok');
  assert.deepEqual(currentSecond.requirements.map(row => row.id), ['R-204', 'R-205', 'R-206']);
  assert.equal(currentSecond.page.remainingBudget, 44);
  const remaining = await collect(view, { ...base, continuation: currentToken });
  assert.deepEqual(
    flatten(remaining).map(row => row.id),
    FULL_A.filter(id => id !== 'R-210').slice(3)
  );
});

test('replayed pages revalidate current permission and baseline before returning cached output', async t => {
  const base = { pageSize: 2, maxItems: 50 };

  // Authorization revocation between pages and replay.
  {
    const fixture = requirementsPageFixture();
    const runtime = start(fixture);
    try {
      const view = runtime.openView('A');
      const p1 = await view.query({ capability, ...base });
      const t1 = p1.page.continuation;
      const p2 = await view.query({ capability, ...base, continuation: t1 });
      assert.deepEqual(p2.requirements.map(row => row.id), ['R-203', 'R-204']);
      const t2 = p2.page.continuation;
      const replayed = await view.query({ capability, ...base, continuation: t1 });
      assert.deepEqual(replayed, p2);
      fixture.revoke('A', 'R-201');
      assert.deepEqual(await view.query({ capability, ...base, continuation: t1 }), unavailable);
      assert.deepEqual(await view.query({ capability, ...base, continuation: t2 }), unavailable);
      fixture.grant('A', 'R-201');
      assert.deepEqual(await view.query({ capability, ...base, continuation: t2 }), unavailable);
      assert.deepEqual(await view.query({ capability, ...base }), unavailable);
      const fresh = runtime.openView('A');
      assert.deepEqual(await fresh.query({ capability, ...base, continuation: t1 }), cursorInvalid);
      assert.deepEqual(flatten(await collect(fresh, base)), rowsOf(FULL_A));
    } finally { runtime.close(); }
  }

  // Baseline data change between pages and replay.
  {
    const fixture = requirementsPageFixture();
    const runtime = start(fixture);
    try {
      const view = runtime.openView('A');
      const p1 = await view.query({ capability, ...base });
      const t1 = p1.page.continuation;
      const p2 = await view.query({ capability, ...base, continuation: t1 });
      assert.deepEqual(p2.requirements.map(row => row.id), ['R-203', 'R-204']);
      fixture.setRecord('R-209', { title: 'Iota review revised' });
      assert.deepEqual(await view.query({ capability, ...base, continuation: t1 }), cursorInvalid);
      const freshRows = flatten(await collect(view, base));
      assert.equal(freshRows.find(row => row.id === 'R-209').title, 'Iota review revised');
      assert.equal(freshRows.length, 14);
    } finally { runtime.close(); }
  }
});

test('mid-query revocation is discarded by the final fence on first page and continuation', async () => {
  // First page revocation triggered inside an access hook.
  {
    const fixture = requirementsPageFixture();
    const original = fixture.access.mayRead;
    let armed = true;
    fixture.access.mayRead = (subject, id, context) => {
      if (armed && subject === 'A' && id === 'R-204') {
        armed = false;
        fixture.revoke('A', 'R-202');
      }
      return original(subject, id, context);
    };
    const runtime = start(fixture);
    try {
      const view = runtime.openView('A');
      assert.deepEqual(await view.query({ capability, pageSize: 3, maxItems: 50 }), unavailable);
      assert.equal(fixture.stats.listCalls, 1);
      assert.deepEqual(await view.query({ capability, pageSize: 3, maxItems: 50 }), unavailable);
      assert.equal(fixture.stats.listCalls, 1, 'the fenced handle must not retry or deliver');
      const fresh = flatten(await collect(runtime.openView('A'), { pageSize: 3, maxItems: 50 }));
      assert.deepEqual(fresh.map(row => row.id), FULL_A.filter(id => id !== 'R-202'));
    } finally { runtime.close(); }
  }

  // Revocation triggered while reading a continuation page.
  {
    const fixture = requirementsPageFixture();
    const runtime = start(fixture);
    try {
      const view = runtime.openView('A');
      const base = { pageSize: 3, maxItems: 50 };
      const first = await view.query({ capability, ...base });
      const token = first.page.continuation;
      const original = fixture.access.mayRead;
      let armed = true;
      fixture.access.mayRead = (subject, id, context) => {
        if (armed && subject === 'A' && id === 'R-205') {
          armed = false;
          fixture.revoke('A', 'R-201');
        }
        return original(subject, id, context);
      };
      assert.deepEqual(await view.query({ capability, ...base, continuation: token }), unavailable);
      fixture.access.mayRead = original;
      assert.deepEqual(await view.query({ capability, ...base, continuation: token }), unavailable);
      const fresh = flatten(await collect(runtime.openView('A'), base));
      assert.deepEqual(fresh.map(row => row.id), FULL_A.filter(id => id !== 'R-201'));
    } finally { runtime.close(); }
  }
});

test('paged reads fail closed without a trusted authorization fence while legacy reads keep working', async () => {
  const variants = [
    ['missing hook', fixture => { delete fixture.access.contextRevision; }],
    ['explicitly absent', fixture => { fixture.access.contextRevision = undefined; }],
    ['undefined value', fixture => { fixture.access.contextRevision = () => undefined; }],
    ['empty string', fixture => { fixture.access.contextRevision = () => ''; }],
    ['NaN value', fixture => { fixture.access.contextRevision = () => Number.NaN; }],
    ['throwing hook', fixture => { fixture.access.contextRevision = () => { throw new Error('private fence'); }; }]
  ];
  for (const [label, mutate] of variants) {
    const fixture = requirementsPageFixture();
    mutate(fixture);
    const runtime = start(fixture);
    try {
      const view = runtime.openView('A');
      assert.deepEqual(await view.query({ capability, pageSize: 3, maxItems: 50 }), unavailable, label);
      assert.deepEqual(await view.query({ capability, pageSize: 3, maxItems: 50 }), unavailable, label);
      assert.equal(fixture.stats.listCalls, 0, label + ': no source list');
      assert.equal(fixture.stats.findCalls.length, 0, label + ': no source reads');
      const legacy = await view.query({ capability });
      assert.equal(legacy.status, 'ok', label);
      assert.equal(legacy.requirements.length, 14, label);
      assert.equal('page' in legacy, false, label);
    } finally { runtime.close(); }
  }
});

test('a trusted fence that disappears mid-chain fails closed and fences old tokens', async t => {
  const fixture = requirementsPageFixture();
  const runtime = start(fixture);
  t.after(() => runtime.close());
  const view = runtime.openView('A');
  const base = { pageSize: 3, maxItems: 50 };
  const first = await view.query({ capability, ...base });
  const token = first.page.continuation;
  fixture.access.contextRevision = () => undefined;
  assert.deepEqual(await view.query({ capability, ...base, continuation: token }), unavailable);
  assert.deepEqual(await view.query({ capability, ...base }), unavailable);
  fixture.access.contextRevision = () => fixture.revisions.get('A');
  assert.deepEqual(await view.query({ capability, ...base, continuation: token }), unavailable);
  assert.deepEqual(flatten(await collect(runtime.openView('A'), base)), rowsOf(FULL_A));
});

test('tokens expire against the trusted clock; replay uses the consuming page expiry', async t => {
  let now = 1_000_000;
  const fixture = requirementsPageFixture();
  const clocked = { ...fixture, clock: () => now };
  const runtime = start(clocked);
  t.after(() => runtime.close());
  const view = runtime.openView('A');
  const base = { pageSize: 3, maxItems: 50 };
  const p1 = await view.query({ capability, ...base });
  const t1 = p1.page.continuation;
  const p2 = await view.query({ capability, ...base, continuation: t1 });
  assert.equal(p2.status, 'ok');
  assert.deepEqual(p2.requirements.map(row => row.id), ['R-204', 'R-205', 'R-206']);
  const t2 = p2.page.continuation;

  now = 1_000_000 + TTL_MS - 1;
  const replay = await view.query({ capability, ...base, continuation: t1 });
  assert.deepEqual(replay, p2, 'replay just before expiry returns the same frozen page');
  const p3 = await view.query({ capability, ...base, continuation: t2 });
  assert.equal(p3.status, 'ok');
  assert.deepEqual(p3.requirements.map(row => row.id), ['R-207', 'R-208', 'R-209']);
  const t3 = p3.page.continuation;

  now = 1_000_000 + TTL_MS;
  assert.deepEqual(await view.query({ capability, ...base, continuation: t1 }), cursorInvalid);
  assert.deepEqual(await view.query({ capability, ...base, continuation: t2 }), cursorInvalid);
  // t3 was issued later, so its own per-token TTL is still live.
  now = 1_000_000 + TTL_MS + 1;
  const p4 = await view.query({ capability, ...base, continuation: t3 });
  assert.equal(p4.status, 'ok');
  assert.deepEqual(p4.requirements.map(row => row.id), ['R-210', 'R-211', 'R-212']);
  const t4 = p4.page.continuation;
  now = 1_000_000 + TTL_MS + 1 + TTL_MS;
  assert.deepEqual(await view.query({ capability, ...base, continuation: t4 }), cursorInvalid);

  // A new query without continuation starts a fresh bounded chain.
  now = 5_000_000;
  const fresh = await collect(view, base);
  assert.deepEqual(flatten(fresh), rowsOf(FULL_A));
});

test('an invalid or missing clock fails closed for paged reads before touching the source', async () => {
  const clocks = [
    ['NaN', () => Number.NaN],
    ['Infinity', () => Number.POSITIVE_INFINITY],
    ['undefined', () => undefined],
    ['string', () => '1000'],
    ['throws', () => { throw new Error('clock unavailable'); }]
  ];
  for (const [label, clock] of clocks) {
    const fixture = requirementsPageFixture();
    const runtime = start({ ...fixture, clock });
    try {
      const view = runtime.openView('A');
      assert.deepEqual(await view.query({ capability, pageSize: 3, maxItems: 50 }), unavailable, label);
      assert.equal(fixture.stats.listCalls, 0, label);
      assert.equal(fixture.stats.findCalls.length, 0, label);
      const legacy = await view.query({ capability });
      assert.equal(legacy.status, 'ok', label);
      assert.equal(legacy.requirements.length, 14, label);
    } finally { runtime.close(); }
  }
});

test('concurrent replay of one token returns the same page and single successor without copying budget', async t => {
  const fixture = requirementsPageFixture();
  const runtime = start(fixture);
  t.after(() => runtime.close());
  const view = runtime.openView('A');
  const base = { pageSize: 2, maxItems: 5 };
  const p1 = await view.query({ capability, ...base });
  assert.deepEqual(p1.requirements.map(row => row.id), ['R-201', 'R-202']);
  assert.deepEqual(p1.page, {
    hasMore: true, remainingBudget: 3, continuation: p1.page.continuation, limitations: []
  });
  const t1 = p1.page.continuation;

  const request2 = { capability, ...base, continuation: t1 };
  const replays = await Promise.all(
    Array.from({ length: 6 }, () => view.query(request2))
  );
  for (const result of replays) assert.deepEqual(result, replays[0]);
  const p2 = replays[0];
  assert.deepEqual(p2.requirements.map(row => row.id), ['R-203', 'R-204']);
  assert.equal(p2.page.remainingBudget, 1);
  assert.equal(p2.page.hasMore, true);
  assert.deepEqual(p2.page.limitations, []);
  const t2 = p2.page.continuation;
  assert.equal(typeof t2, 'string');
  assert.notEqual(t2, t1);
  assert.ok(replays.every(result => result.page.continuation === t2),
    'each replay yields the single already-issued successor');

  const request3 = { capability, ...base, continuation: t2 };
  const third = await Promise.all(
    Array.from({ length: 5 }, () => view.query(request3))
  );
  for (const result of third) assert.deepEqual(result, third[0]);
  assert.deepEqual(third[0].requirements.map(row => row.id), ['R-205']);
  assert.deepEqual(third[0].page, {
    hasMore: true, remainingBudget: 0, limitations: ['budget-exhausted']
  });
  assert.equal('continuation' in third[0].page, false);

  // Replaying older tokens still returns their original pages and never extends the budget.
  const replayOld = await view.query({ capability, ...base, continuation: t1 });
  assert.deepEqual(replayOld, p2);
  const replayLast = await view.query(request3);
  assert.deepEqual(replayLast, third[0]);
  const delivered = [
    ...p1.requirements.map(row => row.id),
    ...p2.requirements.map(row => row.id),
    ...third[0].requirements.map(row => row.id)
  ];
  assert.deepEqual(delivered, FULL_A.slice(0, 5));
  assert.equal(new Set(delivered).size, 5);
  assert.equal(new Set([t1, t2]).size, 2);
  assert.equal(delivered.length, base.maxItems, 'total delivered equals the bound budget exactly once');

  // Attempting to enlarge the budget with the live token is rejected and cannot spend more.
  assert.deepEqual(await view.query({ capability, ...base, maxItems: 50, continuation: t2 }), cursorInvalid);
  assert.deepEqual(await view.query(request3), third[0]);
});

test('budget exhaustion and exact-fit endings report limits explicitly without hidden counts', async t => {
  const fixture = requirementsPageFixture();
  const runtime = start(fixture);
  t.after(() => runtime.close());
  const view = runtime.openView('A');

  const bigPage = await view.query({ capability, pageSize: 10, maxItems: 5 });
  assert.deepEqual(bigPage.requirements.map(row => row.id), FULL_A.slice(0, 5));
  assert.deepEqual(bigPage.page, {
    hasMore: true, remainingBudget: 0, limitations: ['budget-exhausted']
  });
  assert.equal('continuation' in bigPage.page, false);
  assert.equal(JSON.stringify(bigPage).includes('Hidden'), false);

  const exact = await collect(view, { pageSize: 5, maxItems: 14 });
  assert.deepEqual(exact.map(page => page.requirements.length), [5, 5, 4]);
  assert.deepEqual(exact.map(page => page.page.remainingBudget), [9, 4, 0]);
  assert.deepEqual(exact.map(page => page.page.hasMore), [true, true, false]);
  assert.deepEqual(exact.at(-1).page.limitations, []);
  assert.equal('continuation' in exact.at(-1).page, false);
  assert.deepEqual(flatten(exact), rowsOf(FULL_A));

  const shortPages = await collect(view, { pageSize: 1, maxItems: 6 });
  assert.deepEqual(shortPages.map(page => page.requirements.length), [1, 1, 1, 1, 1, 1]);
  assert.deepEqual(shortPages.at(-1).page, {
    hasMore: true, remainingBudget: 0, limitations: ['budget-exhausted']
  });
  assert.equal(shortPages.at(-1).requirements[0].id, 'R-206');
  assert.equal(shortPages.every(page => page.page.continuation === undefined), false);

  const all = await collect(view, { pageSize: 10, maxItems: 50 });
  assert.deepEqual(flatten(all), rowsOf(FULL_A));
  assert.equal(all.at(-1).page.hasMore, false);
  assert.deepEqual(all.at(-1).page.limitations, []);
  assert.equal(all.at(-1).page.remainingBudget, 36);
});

test('the per-view token registry is bounded and evicts the oldest token safely', async t => {
  const fixture = requirementsPageFixture();
  const runtime = start(fixture);
  t.after(() => runtime.close());
  const view = runtime.openView('A');
  const base = { pageSize: 1, maxItems: 50 };
  const tokens = [];
  for (let index = 0; index < MAX_TOKENS + 1; index += 1) {
    const page = await view.query({ capability, ...base });
    assert.equal(page.status, 'ok');
    assert.equal(page.requirements[0].id, 'R-201');
    tokens.push(page.page.continuation);
  }
  assert.equal(new Set(tokens).size, MAX_TOKENS + 1);
  assert.deepEqual(await view.query({ capability, ...base, continuation: tokens[0] }), cursorInvalid);
  assert.deepEqual(await view.query({ capability, ...base, continuation: 'rq1.forged-or-evicted' }), cursorInvalid);
  const live = await view.query({ capability, ...base, continuation: tokens[1] });
  assert.equal(live.status, 'ok');
  assert.deepEqual(live.requirements.map(row => row.id), ['R-202']);
  assert.equal(live.page.remainingBudget, 48);
  const newest = await view.query({ capability, ...base, continuation: tokens[MAX_TOKENS] });
  assert.equal(newest.status, 'ok');
  assert.deepEqual(newest.requirements.map(row => row.id), ['R-202']);
  assert.equal(newest.page.remainingBudget, 48);
});

test('runtime close, restart, queued cancellation and in-hook cancellation invalidate or preserve state correctly', async t => {
  // Runtime close and restart.
  {
    const fixture = requirementsPageFixture();
    const runtime = start(fixture);
    try {
      const oldView = runtime.openView('A');
      const base = { pageSize: 3, maxItems: 50 };
      const p1 = await oldView.query({ capability, ...base });
      const token = p1.page.continuation;
      assert.equal(runtime.close(), 'closed');
      assert.deepEqual(await oldView.query({ capability, ...base, continuation: token }), unavailable);
      assert.equal(runtime.start(), 'started');
      assert.deepEqual(await oldView.query({ capability, ...base, continuation: token }), unavailable);
      const freshView = runtime.openView('A');
      assert.deepEqual(await freshView.query({ capability, ...base, continuation: token }), cursorInvalid);
      assert.deepEqual(flatten(await collect(freshView, base)), rowsOf(FULL_A));
    } finally { runtime.close(); }
  }

  // Queued cancellation before the async entry does not touch source or tokens.
  {
    const fixture = requirementsPageFixture();
    const runtime = start(fixture);
    try {
      const view = runtime.openView('A');
      const base = { pageSize: 3, maxItems: 50 };
      const p1 = await view.query({ capability, ...base });
      const token = p1.page.continuation;
      const controller = new AbortController();
      const pending = view.query({ capability, ...base, continuation: token }, controller.signal);
      controller.abort();
      assert.deepEqual(await pending, cancelled);
      const p2 = await view.query({ capability, ...base, continuation: token });
      assert.equal(p2.status, 'ok');
      assert.deepEqual(p2.requirements.map(row => row.id), ['R-204', 'R-205', 'R-206']);

      const readsBefore = fixture.stats.findCalls.length;
      const firstController = new AbortController();
      const cancelledFirst = view.query({ capability, ...base }, firstController.signal);
      firstController.abort();
      assert.deepEqual(await cancelledFirst, cancelled);
      assert.equal(fixture.stats.findCalls.length, readsBefore);
    } finally { runtime.close(); }
  }

  // Cancellation triggered inside an authorization hook during continuation work.
  {
    const fixture = requirementsPageFixture();
    const runtime = start(fixture);
    try {
      const view = runtime.openView('A');
      const base = { pageSize: 3, maxItems: 50 };
      const p1 = await view.query({ capability, ...base });
      const token = p1.page.continuation;
      const original = fixture.access.mayRead;
      let armed = true;
      const controller = new AbortController();
      fixture.access.mayRead = (subject, id, context) => {
        if (armed && subject === 'A' && id === 'R-204') {
          armed = false;
          controller.abort();
        }
        return original(subject, id, context);
      };
      assert.deepEqual(await view.query({ capability, ...base, continuation: token }, controller.signal), cancelled);
      fixture.access.mayRead = original;
      const retried = await view.query({ capability, ...base, continuation: token });
      assert.equal(retried.status, 'ok');
      assert.deepEqual(retried.requirements.map(row => row.id), ['R-204', 'R-205', 'R-206']);
      assert.equal(retried.page.remainingBudget, 44);
    } finally { runtime.close(); }
  }
});

test('managed R-101 view keeps legacy reads and accepts bounded paging without changing store authority', async t => {
  const root = mkdtempSync(join(tmpdir(), 'worknerve-context-page-'));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  const path = join(root, 'r101.sqlite');
  const runtime = createManagedBackendRuntime({ r101DatabasePath: path });
  try {
    assert.equal(await runtime.start(), 'started');
    const view = runtime.r101View('A');
    assert.ok(view);
    const paged = await view.query({ capability, pageSize: 1, maxItems: 5 });
    assert.deepEqual(paged.requirements, [{ id: 'R-101', title: 'Release preparation', plannedDate: '2026-12-18' }]);
    assert.deepEqual(paged.page, { hasMore: false, remainingBudget: 4, limitations: [] });
    assert.equal('continuation' in paged.page, false);
    const legacy = await view.query({ capability });
    assert.equal(legacy.status, 'ok');
    assert.deepEqual(legacy.requirements.map(row => row.id), ['R-101']);
    assert.equal('page' in legacy, false);
    assert.deepEqual(runtime.r101().revoke('A'), { status: 'ok' });
    assert.deepEqual(await view.query({ capability, pageSize: 1, maxItems: 5 }), unavailable);
    assert.deepEqual(await runtime.r101View('A')?.query({ capability, pageSize: 1, maxItems: 5 }), unavailable);
    assert.deepEqual(await runtime.openView('A').query({ capability, pageSize: 1, maxItems: 5 }), unavailable);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});

test('managed paging with injected ports still requires the store grant and an external trusted fence', async t => {
  const root = mkdtempSync(join(tmpdir(), 'worknerve-context-page-'));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  const path = join(root, 'r101.sqlite');
  const fixture = requirementsPageFixture();
  const runtime = createManagedBackendRuntime({ r101DatabasePath: path, ports: fixture });
  try {
    assert.equal(await runtime.start(), 'started');
    // openView uses the injected requirements source and its trusted fence.
    const view = runtime.openView('A');
    const base = { pageSize: 3, maxItems: 50 };
    const first = await view.query({ capability, ...base });
    assert.deepEqual(first.requirements.map(row => row.id), ['R-201', 'R-202', 'R-203']);
    assert.equal(typeof first.page.continuation, 'string');
    fixture.grant('A', 'R-101');
    assert.deepEqual(await view.query({ capability, ...base, continuation: first.page.continuation }), cursorInvalid);
    // r101View combines the store's persistent revision with external contextRevision.
    const r101 = runtime.r101View('A');
    assert.ok(r101);
    const r101Page = await r101.query({ capability, pageSize: 1, maxItems: 5 });
    assert.deepEqual(r101Page.requirements.map(row => row.id), ['R-101']);
    assert.deepEqual(r101Page.requirements[0], {
      id: 'R-101', title: 'Release preparation', plannedDate: '2026-12-18'
    });
    assert.deepEqual(runtime.r101().revoke('A'), { status: 'ok' });
    assert.deepEqual(await r101.query({ capability, pageSize: 1, maxItems: 5 }), unavailable);
    // The store revoke increments only its persistent revision; the injected
    // fixture revision remains at the value reached through the explicit grant.
    assert.equal(fixture.revisions.get('A'), 2);
    // A fresh r101View still sees the authoritative store denial.
    assert.deepEqual(await runtime.r101View('A')?.query({ capability, pageSize: 1, maxItems: 5 }), unavailable);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});
