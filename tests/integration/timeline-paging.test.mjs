import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createBackendRuntime, createManagedBackendRuntime } from '@worknerve/dsh-plugin/backend';
import { timelineFixture } from '../fixtures/timeline.mjs';

const capability = 'workbench.timeline.read';
const invalid = { status: 'invalid-request' };
const cursorInvalid = { status: 'cursor-invalid' };
const unavailable = { status: 'unavailable' };

function scratch(t, prefix = 'worknerve-timeline-paging-') {
  const root = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => { try { rmSync(root, { recursive: true, force: true, maxRetries: 3 }); } catch { /* Windows handle release */ } });
  return join(root, 'r101.sqlite');
}

function runtimeWithFixture(t, options = {}) {
  const fixture = timelineFixture();
  const runtime = createBackendRuntime({
    ...fixture.ports,
    ...(options.clock ? { clock: options.clock } : {}),
    ...(options.access ? { access: options.access } : {})
  });
  t.after(() => runtime.close());
  assert.equal(runtime.start(), 'started');
  return { fixture, runtime };
}

async function readAllPages(view, baseRequest, safety = 40) {
  const pages = [];
  let continuation;
  for (let index = 0; index < safety; index += 1) {
    const request = {
      ...baseRequest,
      ...(continuation === undefined ? {} : { continuation })
    };
    const result = await view.query(request);
    assert.equal(result.status, 'ok', 'page ' + (index + 1) + ' status');
    assert.ok(result.page, 'paged result carries page metadata');
    pages.push(result);
    if (!result.page.hasMore || result.page.continuation === undefined) return pages;
    continuation = result.page.continuation;
  }
  throw new Error('Continuation chain did not terminate');
}

test('legacy unpaged timeline list/detail keep their shape; paged lifecycle list returns additive page metadata and tlp1 tokens', async t => {
  const { runtime } = runtimeWithFixture(t);
  const a = runtime.openView('A');
  const unpaged = await a.query({ capability });
  assert.equal(unpaged.status, 'ok');
  assert.equal('page' in unpaged, false);
  assert.deepEqual(unpaged.items.map(item => item.id),
    ['R-101', 'R-103', 'R-104', 'R-107', 'R-108', 'R-109', 'R-110']);
  assert.equal(unpaged.coverage, 'partial');
  const detail = await a.query({ capability, requirementId: 'R-101' });
  assert.equal(detail.status, 'ok');
  assert.equal(detail.scope, 'requirement');
  assert.equal('page' in detail, false);
  assert.equal(detail.items.length, 1);

  const first = await a.query({ capability, pageSize: 2, maxItems: 5 });
  assert.equal(first.status, 'ok');
  assert.equal(first.scope, 'active');
  assert.equal(first.businessTimeZone, 'Asia/Singapore');
  assert.equal(first.version, unpaged.version);
  assert.equal(first.coverage, unpaged.coverage);
  assert.deepEqual(first.limitations, unpaged.limitations);
  assert.deepEqual(first.items.map(item => item.id), ['R-101', 'R-103']);
  assert.equal(first.page.hasMore, true);
  assert.equal(first.page.remainingBudget, 3);
  assert.deepEqual(first.page.limitations, []);
  assert.match(first.page.continuation, /^tlp1\./);
  assert.ok(!first.page.continuation.startsWith('rq1.'));

  const second = await a.query({ capability, pageSize: 2, maxItems: 5, continuation: first.page.continuation });
  assert.equal(second.status, 'ok');
  assert.deepEqual(second.items.map(item => item.id), ['R-104', 'R-107']);
  assert.equal(second.page.hasMore, true);
  assert.equal(second.page.remainingBudget, 1);
  assert.match(second.page.continuation, /^tlp1\./);
  assert.notEqual(second.page.continuation, first.page.continuation);
  assert.equal(second.version, unpaged.version);

  const third = await a.query({ capability, pageSize: 2, maxItems: 5, continuation: second.page.continuation });
  assert.equal(third.status, 'ok');
  assert.deepEqual(third.items.map(item => item.id), ['R-108']);
  assert.equal(third.page.hasMore, true);
  assert.equal(third.page.remainingBudget, 0);
  assert.deepEqual(third.page.limitations, ['budget-exhausted']);
  assert.equal('continuation' in third.page, false);
  assert.equal(third.version, unpaged.version);
  // Concatenation equals the same-baseline authorized unpaged prefix, with no
  // hidden rows (R-102/R-105/R-106) and no duplicate ids.
  assert.deepEqual([...first.items, ...second.items, ...third.items], unpaged.items.slice(0, 5));
  assert.deepEqual(Object.keys(first).sort(),
    ['businessTimeZone', 'coverage', 'items', 'limitations', 'page', 'scope', 'status', 'version']);
  assert.equal(Object.isFrozen(first.items), true);
  assert.equal(Object.isFrozen(first.items[0]), true);
  assert.equal(Object.isFrozen(first.page), true);
});

test('same token replay and concurrent presentations return the identical page and single successor without duplicating budget', async t => {
  const { runtime } = runtimeWithFixture(t);
  const a = runtime.openView('A');
  const first = await a.query({ capability, pageSize: 2, maxItems: 5 });
  assert.equal(first.status, 'ok');
  const t1 = first.page.continuation;
  assert.equal(first.page.remainingBudget, 3);

  const second = await a.query({ capability, pageSize: 2, maxItems: 5, continuation: t1 });
  assert.equal(second.status, 'ok');
  assert.deepEqual(second.items.map(item => item.id), ['R-104', 'R-107']);
  assert.equal(second.page.remainingBudget, 1);
  const t2 = second.page.continuation;
  assert.match(t2, /^tlp1\./);
  const replay = await a.query({ capability, pageSize: 2, maxItems: 5, continuation: t1 });
  assert.deepEqual(replay, second);
  assert.equal(replay.page.continuation, t2);

  // Concurrent presentations of the already-consumed token all see the same
  // frozen page/successor; budget is not spent again and no fork token appears.
  const concurrentReplay = await Promise.all(Array.from({ length: 4 }, () =>
    a.query({ capability, pageSize: 2, maxItems: 5, continuation: t1 })));
  for (const result of concurrentReplay) {
    assert.deepEqual(result, second);
    assert.equal(result.page.continuation, t2);
  }
  const uniqueSuccessors = new Set(concurrentReplay.map(result => result.page.continuation));
  assert.deepEqual([...uniqueSuccessors], [t2]);

  // First concurrent presentation of the unconsumed t2: exactly one budget
  // spend and one page, all callers observe the same frozen outcome.
  const concurrentNext = await Promise.all(Array.from({ length: 3 }, () =>
    a.query({ capability, pageSize: 2, maxItems: 5, continuation: t2 })));
  for (const result of concurrentNext) {
    assert.equal(result.status, 'ok');
    assert.deepEqual(result.items.map(item => item.id), ['R-108']);
    assert.deepEqual(result.page, {
      hasMore: true, remainingBudget: 0, limitations: ['budget-exhausted']
    });
  }
  // Replaying t2 later still returns the same frozen terminal page, not a new one.
  const t2Replay = await a.query({ capability, pageSize: 2, maxItems: 5, continuation: t2 });
  assert.deepEqual(t2Replay, concurrentNext[0]);
  // No fourth page can be minted from a budget-exhausted terminal page.
  assert.equal('continuation' in concurrentNext[0].page, false);
});

test('token binding: cross-purpose rq1/tlp1, tamper, handle, lifecycle, page size, budget and requirementId misuse are rejected', async t => {
  const { runtime } = runtimeWithFixture(t);
  const a = runtime.openView('A');
  const legacy = await a.query({ capability: 'requirements.read', pageSize: 1, maxItems: 5 });
  assert.equal(legacy.status, 'ok');
  assert.match(legacy.page.continuation, /^rq1\./);
  // #62 bounds are untouched.
  assert.deepEqual(await a.query({ capability: 'requirements.read', maxItems: 51 }), invalid);
  assert.deepEqual(await a.query({ capability: 'requirements.read', pageSize: 11 }), invalid);

  const timelineFirst = await a.query({ capability, pageSize: 1, maxItems: 5 });
  assert.equal(timelineFirst.status, 'ok');
  const tlp = timelineFirst.page.continuation;
  assert.match(tlp, /^tlp1\./);

  // Purpose isolation: neither pager interprets the other purpose's token.
  assert.deepEqual(await a.query({
    capability: 'workbench.timeline.read', pageSize: 1, maxItems: 5, continuation: legacy.page.continuation
  }), cursorInvalid);
  assert.deepEqual(await a.query({
    capability: 'requirements.read', pageSize: 1, maxItems: 5, continuation: tlp
  }), cursorInvalid);

  // Tampered/unknown tokens and per-handle registry isolation.
  assert.deepEqual(await a.query({ capability, pageSize: 1, maxItems: 5, continuation: tlp + 'x' }), cursorInvalid);
  assert.deepEqual(await a.query({ capability, pageSize: 1, maxItems: 5, continuation: 'tlp1.' + '0'.repeat(36) }), cursorInvalid);
  const otherHandle = runtime.openView('A');
  assert.deepEqual(await otherHandle.query({ capability, pageSize: 1, maxItems: 5, continuation: tlp }), cursorInvalid);
  // The token is still valid on its owning handle.
  assert.equal((await a.query({ capability, pageSize: 1, maxItems: 5, continuation: tlp })).status, 'ok');

  const tlp2 = (await a.query({ capability, pageSize: 1, maxItems: 5 })).page.continuation;
  // Fingerprint binding: lifecycle/pageSize/maxItems must match the chain.
  // Omitted lifecycle normalizes to the same explicit default `active`.
  const explicitDefault = await a.query({ capability, lifecycle: 'active', pageSize: 1, maxItems: 5, continuation: tlp2 });
  assert.equal(explicitDefault.status, 'ok');
  assert.deepEqual(explicitDefault.items.map(item => item.id), ['R-103']);
  assert.deepEqual(await a.query({ capability, lifecycle: 'completed', pageSize: 1, maxItems: 5, continuation: tlp2 }), cursorInvalid);
  assert.deepEqual(await a.query({ capability, pageSize: 2, maxItems: 5, continuation: tlp2 }), cursorInvalid);
  assert.deepEqual(await a.query({ capability, pageSize: 1, maxItems: 6, continuation: tlp2 }), cursorInvalid);
  // Detail is never paged: supplying paging fields together with requirementId is an invalid request.
  assert.deepEqual(await a.query({ capability, requirementId: 'R-101', pageSize: 1 }), invalid);
  assert.deepEqual(await a.query({ capability, requirementId: 'R-101', maxItems: 5 }), invalid);
  assert.deepEqual(await a.query({ capability, requirementId: 'R-101', continuation: tlp2 }), invalid);

  // F4: a mismatched fingerprint request is rejected without consuming or
  // revoking the original valid token/chain. The original continuation stays usable.
  const owned = await a.query({ capability, pageSize: 1, maxItems: 5 });
  const ownedToken = owned.page.continuation;
  assert.deepEqual(await a.query({ capability, pageSize: 2, maxItems: 5, continuation: ownedToken }), cursorInvalid);
  assert.deepEqual(await a.query({ capability, pageSize: 1, maxItems: 6, continuation: ownedToken }), cursorInvalid);
  assert.deepEqual(await a.query({ capability, lifecycle: 'completed', pageSize: 1, maxItems: 5, continuation: ownedToken }), cursorInvalid);
  const stillOwned = await a.query({ capability, pageSize: 1, maxItems: 5, continuation: ownedToken });
  assert.equal(stillOwned.status, 'ok');
  assert.deepEqual(stillOwned.items.map(item => item.id), ['R-103']);
  assert.equal(stillOwned.page.remainingBudget, 3);
});

test('bounded limits, pageSize/maxItems validation and unsupported filter/sort are enforced without reading hidden rows', async t => {
  const { fixture, runtime } = runtimeWithFixture(t);
  const a = runtime.openView('A');
  const badRequests = [
    { pageSize: 0 }, { pageSize: 101 }, { pageSize: 1.5 }, { pageSize: '5' }, { pageSize: null },
    { maxItems: 0 }, { maxItems: 1001 }, { maxItems: 2.5 }, { maxItems: '500' }, { maxItems: null },
    { continuation: '' }, { continuation: 'x'.repeat(129) }, { continuation: 42 },
    { filter: { titleContains: 'review' } }, { sort: { field: 'id' } },
    { lifecycle: 'later' }, { lifecycle: 'active', filter: {} }, { lifecycle: 'active', sort: { field: 'id', direction: 'asc' } },
    { offset: 1 }, { remainingBudget: 10 }, { pageSize: 1, unknownField: true }, { pageSize: 1, extra: 'x' }
  ];
  for (const fields of badRequests) {
    assert.deepEqual(await a.query({ capability, ...fields }), invalid, JSON.stringify(fields));
  }
  // Legacy unpaged list also rejects filter/sort (timeline has no filter/sort contract).
  assert.deepEqual(await a.query({ capability, filter: { titleContains: 'R' } }), invalid);
  assert.deepEqual(await a.query({ capability, sort: { field: 'id' } }), invalid);
  // Hidden target detail is unavailable, never a paged invalid-request oracle.
  assert.deepEqual(await a.query({ capability, requirementId: 'R-102', pageSize: 1 }), invalid);

  // Default paging values: pageSize 50, maxItems 500.
  const defaults = await a.query({ capability, pageSize: 1 });
  assert.equal(defaults.status, 'ok');
  assert.deepEqual(defaults.items.map(item => item.id), ['R-101']);
  assert.equal(defaults.page.remainingBudget, 499);
  assert.equal(defaults.page.hasMore, true);
  // Default pageSize when only maxItems is supplied.
  const onlyBudget = await a.query({ capability, maxItems: 3 });
  assert.equal(onlyBudget.status, 'ok');
  assert.equal(onlyBudget.items.length, 3);
  assert.equal(onlyBudget.page.remainingBudget, 0);
  assert.equal(onlyBudget.page.hasMore, true);
  assert.deepEqual(onlyBudget.page.limitations, ['budget-exhausted']);
  assert.equal('continuation' in onlyBudget.page, false);
  // Requested maxItems above visible authorized rows: no fake hasMore, remaining reflects unused budget.
  const fits = await a.query({ capability, pageSize: 100, maxItems: 500 });
  assert.equal(fits.status, 'ok');
  assert.equal(fits.items.length, 7);
  assert.deepEqual(fits.page, { hasMore: false, remainingBudget: 493, limitations: [] });
  assert.equal('continuation' in fits.page, false);
  // Hidden rows never enter baseline/hasMore/budget: A sees 7 active rows, B only 1 active row.
  const b = runtime.openView('B');
  const bFits = await b.query({ capability, pageSize: 100, maxItems: 500 });
  assert.equal(bFits.status, 'ok');
  assert.deepEqual(bFits.items.map(item => item.id), ['R-102']);
  assert.deepEqual(bFits.page, { hasMore: false, remainingBudget: 499, limitations: [] });
  assert.equal(fixture.stats.queryReads, 0);
});

test('large world: 498 active and 500 completed pages concatenate exactly to the same-baseline authorized unpaged list', async t => {
  const { fixture, runtime } = runtimeWithFixture(t);
  fixture.control('world', { name: 'large' });
  const a = runtime.openView('A');

  const activeFull = await a.query({ capability });
  assert.equal(activeFull.status, 'ok');
  assert.equal(activeFull.items.length, 498);
  assert.equal(activeFull.coverage, 'partial');
  assert.deepEqual(activeFull.limitations, ['source-partial']);
  assert.equal(activeFull.items[0].id, 'LA-0001');
  assert.equal(activeFull.items[497].id, 'LA-0498');
  assert.deepEqual(activeFull.items.find(item => item.id === 'LA-0001').nextNode,
    { id: 'LA-0001-P2', label: 'Implementation', plannedDate: '2027-01-05' });
  assert.deepEqual(activeFull.items.find(item => item.id === 'LA-0100').schedule.changes,
    [{ prior: '2027-01-05', next: '2027-01-07', occurredAt: '2026-12-15T09:00:00Z' }]);
  assert.deepEqual(activeFull.items.find(item => item.id === 'LA-0498').nodes, []);
  // Default pageSize 50, default maxItems 500.
  const activePages = await readAllPages(a, { capability, pageSize: 50 });
  assert.equal(activePages.length, 10);
  assert.deepEqual(activePages.map(page => page.items.length), [50, 50, 50, 50, 50, 50, 50, 50, 50, 48]);
  for (const page of activePages) {
    assert.equal(page.version, activeFull.version);
    assert.equal(page.coverage, activeFull.coverage);
    assert.deepEqual(page.limitations, activeFull.limitations);
    assert.equal(page.scope, 'active');
    assert.equal(page.businessTimeZone, 'Asia/Singapore');
  }
  assert.deepEqual(activePages.flatMap(page => page.items), activeFull.items);
  assert.equal(activePages[0].page.remainingBudget, 450);
  assert.equal(activePages[8].page.remainingBudget, 50);
  assert.deepEqual(activePages[9].page, { hasMore: false, remainingBudget: 2, limitations: [] });

  const completedFull = await a.query({ capability, lifecycle: 'completed' });
  assert.equal(completedFull.status, 'ok');
  assert.equal(completedFull.items.length, 500);
  assert.equal(completedFull.coverage, 'complete');
  assert.deepEqual(completedFull.limitations, []);
  assert.equal(completedFull.items[0].id, 'LC-0001');
  assert.equal(completedFull.items[499].id, 'LC-0500');
  assert.deepEqual(completedFull.items.find(item => item.id === 'LC-0100').schedule.changes,
    [{ prior: '2026-12-20', next: '2026-12-22', occurredAt: '2026-12-15T06:45:00Z' }]);
  const completedPages = await readAllPages(a, { capability, lifecycle: 'completed', pageSize: 100 });
  assert.equal(completedPages.length, 5);
  assert.deepEqual(completedPages.map(page => page.items.length), [100, 100, 100, 100, 100]);
  assert.deepEqual(completedPages.flatMap(page => page.items), completedFull.items);
  for (const page of completedPages) {
    assert.equal(page.scope, 'completed');
    assert.equal(page.version, completedFull.version);
    assert.equal(page.coverage, 'complete');
  }
  assert.deepEqual(completedPages[4].page, { hasMore: false, remainingBudget: 0, limitations: [] });

  // Budget exhaustion is computed after authorization and never mints a continuation.
  const budgetPages = await readAllPages(a, { capability, lifecycle: 'completed', pageSize: 100, maxItems: 250 });
  assert.deepEqual(budgetPages.map(page => page.items.length), [100, 100, 50]);
  assert.deepEqual(budgetPages.map(page => page.page.remainingBudget), [150, 50, 0]);
  assert.deepEqual(budgetPages.map(page => page.page.hasMore), [true, true, true]);
  assert.deepEqual(budgetPages[2].page.limitations, ['budget-exhausted']);
  assert.equal('continuation' in budgetPages[2].page, false);
  assert.deepEqual(budgetPages.flatMap(page => page.items), completedFull.items.slice(0, 250));

  // Hidden unauthorized world (LH-* only granted to B) never affects A's counts/budget.
  const hiddenFull = await a.query({ capability });
  assert.deepEqual(hiddenFull.items.map(item => item.id), activeFull.items.map(item => item.id));
  const b = runtime.openView('B');
  const bFull = await b.query({ capability });
  assert.deepEqual(bFull.items.map(item => item.id), ['LH-001', 'LH-002', 'LH-003']);
  const bFirst = await b.query({ capability, pageSize: 1, maxItems: 5 });
  assert.equal(bFirst.status, 'ok');
  assert.equal(bFirst.page.hasMore, true);
  assert.equal(bFirst.page.remainingBudget, 4);
  const bToken = bFirst.page.continuation;
  // Cross-subject token misuse is rejected; B's token still works on B's handle.
  assert.deepEqual(await a.query({ capability, pageSize: 1, maxItems: 5, continuation: bToken }), cursorInvalid);
  assert.equal((await b.query({ capability, pageSize: 1, maxItems: 5, continuation: bToken })).items[0].id, 'LH-002');
});

test('hidden/unauthorized changes keep version, loaded baseline, budget and continuation valid; visible changes beyond the current page invalidate the chain', async t => {
  const { fixture, runtime } = runtimeWithFixture(t);
  fixture.control('world', { name: 'large' });
  const a = runtime.openView('A');
  const first = await a.query({ capability, pageSize: 50, maxItems: 500 });
  assert.equal(first.status, 'ok');
  assert.equal(first.items.length, 50);
  assert.equal(first.page.remainingBudget, 450);
  const t1 = first.page.continuation;
  const version1 = first.version;

  // Unauthorized LH-001 (A never sees it) and completed LC-0001 (outside the active scope) change.
  fixture.control('update', { id: 'LH-001', title: 'Hidden title changed' });
  fixture.control('update', { id: 'LC-0001', title: 'Completed title changed' });
  const second = await a.query({ capability, pageSize: 50, maxItems: 500, continuation: t1 });
  assert.equal(second.status, 'ok');
  assert.equal(second.version, version1);
  assert.equal(second.coverage, first.coverage);
  assert.deepEqual(second.limitations, first.limitations);
  assert.equal(second.items[0].id, 'LA-0051');
  assert.equal(second.items[49].id, 'LA-0100');
  assert.equal(second.page.remainingBudget, 400);
  assert.equal(second.page.hasMore, true);
  assert.equal(second.page.continuation !== undefined, true);
  assert.equal(second.items.some(item => item.id === 'LH-001' || item.id === 'LC-0001'), false);
  // A fresh first page after those hidden changes is identical in version/hasMore/budget.
  const freshAfterHidden = await a.query({ capability, pageSize: 50, maxItems: 500 });
  assert.equal(freshAfterHidden.version, version1);
  assert.equal(freshAfterHidden.page.remainingBudget, 450);
  assert.equal(freshAfterHidden.page.hasMore, true);

  // Visible change to LA-0300: beyond the delivered first page and beyond the
  // second page, yet part of the full authorized baseline. The old token t2
  // must be rejected because binding is to the whole baseline, not the page.
  const t2 = second.page.continuation;
  fixture.control('update', { id: 'LA-0300', title: 'Visible record LA-0300 revised' });
  assert.deepEqual(await a.query({ capability, pageSize: 50, maxItems: 500, continuation: t2 }), cursorInvalid);
  // Old token remains invalid even after a fresh query builds a new baseline.
  const fresh = await a.query({ capability, pageSize: 50, maxItems: 500 });
  assert.equal(fresh.status, 'ok');
  assert.notEqual(fresh.version, version1);
  assert.equal(fresh.page.remainingBudget, 450);
  const freshSecond = await a.query({ capability, pageSize: 50, maxItems: 500, continuation: fresh.page.continuation });
  assert.equal(freshSecond.status, 'ok');
  assert.equal(freshSecond.items[0].id, 'LA-0051');
  assert.equal(freshSecond.version, fresh.version);
  assert.deepEqual(await a.query({ capability, pageSize: 50, maxItems: 500, continuation: t2 }), cursorInvalid);
});

test('TTL expiry, clock rollback/invalid clock and missing trusted revision fail closed; unrelated authorization generation change invalidates old tokens as cursor-invalid', async t => {
  let now = 1_000_000;
  const { fixture, runtime } = runtimeWithFixture(t, { clock: () => now });
  const a = runtime.openView('A');
  const first = await a.query({ capability, pageSize: 2, maxItems: 5 });
  const t1 = first.page.continuation;
  now += 59_999;
  const second = await a.query({ capability, pageSize: 2, maxItems: 5, continuation: t1 });
  assert.equal(second.status, 'ok');
  const t2 = second.page.continuation;
  // t1 reaches exact expiry (issuedAt 1_000_000 + 60_000) -> cursor-invalid.
  now = 1_060_000;
  assert.deepEqual(await a.query({ capability, pageSize: 2, maxItems: 5, continuation: t1 }), cursorInvalid);
  // t2 was issued at 1_059_999 and is still valid until its own expiry.
  const third = await a.query({ capability, pageSize: 2, maxItems: 5, continuation: t2 });
  assert.equal(third.status, 'ok');
  assert.deepEqual(third.items.map(item => item.id), ['R-108']);
  // Clock rollback before t2 issue time rejects it as cursor-invalid.
  const rollbackFirst = await a.query({ capability, pageSize: 2, maxItems: 5 });
  const tx = rollbackFirst.page.continuation;
  now = 1_000_000;
  assert.deepEqual(await a.query({ capability, pageSize: 2, maxItems: 5, continuation: tx }), cursorInvalid);

  // Unrelated authorization generation change (revoke B) while A's delivered
  // rows stay readable: old-generation token is cursor-invalid, not a leak.
  now = 2_000_000;
  const genFirst = await a.query({ capability, pageSize: 2, maxItems: 5 });
  const genToken = genFirst.page.continuation;
  fixture.control('revoke', { subject: 'B' });
  assert.deepEqual(await a.query({ capability, pageSize: 2, maxItems: 5, continuation: genToken }), cursorInvalid);
  const genFresh = await a.query({ capability, pageSize: 2, maxItems: 5 });
  assert.equal(genFresh.status, 'ok');
  assert.equal(genFresh.version, genFirst.version);
  const genFreshToken = genFresh.page.continuation;

  // Revoking A fences the old handle and clears its tokens; fresh handles fail closed too.
  fixture.control('revoke', { subject: 'A' });
  assert.deepEqual(await a.query({ capability, pageSize: 2, maxItems: 5, continuation: genFreshToken }), unavailable);
  assert.deepEqual(await a.query({ capability, pageSize: 2, maxItems: 5 }), unavailable);
  assert.deepEqual(await runtime.openView('A').query({ capability, pageSize: 2, maxItems: 5 }), unavailable);
  assert.deepEqual(await runtime.openView('A').query({ capability, lifecycle: 'completed', pageSize: 2 }), unavailable);
  fixture.control('grant', { subject: 'A' });
  // Re-grant does not revive the old fenced handle or its tokens.
  assert.deepEqual(await a.query({ capability, pageSize: 2, maxItems: 5 }), unavailable);
  const freshAfterGrant = runtime.openView('A');
  assert.equal((await freshAfterGrant.query({ capability, pageSize: 2, maxItems: 5 })).status, 'ok');
  assert.deepEqual(await freshAfterGrant.query({ capability, pageSize: 2, maxItems: 5, continuation: genFreshToken }), cursorInvalid);

  // Invalid trusted clock fails closed and clears tokens.
  let clockMode = 'ok';
  const brokenClock = runtimeWithFixture(t, { clock: () => clockMode === 'nan' ? Number.NaN : 5_000_000 });
  const c = brokenClock.runtime.openView('A');
  const beforeClockBreak = await c.query({ capability, pageSize: 1, maxItems: 5 });
  const token = beforeClockBreak.page.continuation;
  clockMode = 'nan';
  assert.deepEqual(await c.query({ capability, pageSize: 1, maxItems: 5, continuation: token }), unavailable);
  clockMode = 'ok';
  assert.deepEqual(await c.query({ capability, pageSize: 1, maxItems: 5, continuation: token }), cursorInvalid);

  // Missing trusted authorization revision: paged requests fail closed before
  // reading the source and latch the whole handle (legacy list/detail on the
  // same handle is unavailable too; a fresh authorized handle is needed).
  const fixtureNoRevision = timelineFixture();
  const noRevisionRuntime = createBackendRuntime({
    ...fixtureNoRevision.ports,
    access: { mayRead: fixtureNoRevision.ports.access.mayRead }
  });
  t.after(() => noRevisionRuntime.close());
  assert.equal(noRevisionRuntime.start(), 'started');
  const noRevView = noRevisionRuntime.openView('A');
  assert.deepEqual(await noRevView.query({ capability, pageSize: 2, maxItems: 5 }), unavailable);
  assert.equal(fixtureNoRevision.stats.reads, 0);
  assert.deepEqual(await noRevView.query({ capability }), unavailable);
  const noRevFresh = noRevisionRuntime.openView('A');
  assert.equal((await noRevFresh.query({ capability })).status, 'ok');
});

test('partial coverage, empty completed slices, unknown dates and ambiguous next nodes keep their semantics across pages', async t => {
  const { fixture, runtime } = runtimeWithFixture(t);
  const a = runtime.openView('A');
  const full = await a.query({ capability });
  const pages = await readAllPages(a, { capability, pageSize: 2, maxItems: 100 });
  assert.equal(pages.length, 4);
  assert.deepEqual(pages.flatMap(page => page.items), full.items);
  const all = pages.flatMap(page => page.items);
  const r103 = all.find(item => item.id === 'R-103');
  assert.deepEqual(r103.nodes, []);
  assert.equal(r103.quality.coverage, 'partial');
  assert.deepEqual(r103.quality.limitations, ['source-partial']);
  const r104 = all.find(item => item.id === 'R-104');
  assert.deepEqual(r104.nextNode, { id: 'R-104-P1', label: 'Pilot readiness' });
  assert.equal('plannedDate' in r104.nextNode, false);
  const r107 = all.find(item => item.id === 'R-107');
  assert.equal(r107.nextNode, null);
  for (const page of pages) {
    assert.equal(page.coverage, 'partial');
    assert.deepEqual(page.limitations, ['source-partial']);
  }
  // Completed small world has one completed requirement; next page terminates immediately.
  const completed = await a.query({ capability, lifecycle: 'completed', pageSize: 1, maxItems: 500 });
  assert.equal(completed.status, 'ok');
  assert.deepEqual(completed.items.map(item => item.id), ['R-105']);
  assert.deepEqual(completed.page, { hasMore: false, remainingBudget: 499, limitations: [] });
  // Partial/unknown coverage empty completed slice is never a complete empty list.
  fixture.control('coverage', { value: 'partial' });
  const partialEmpty = await a.query({ capability, lifecycle: 'completed', pageSize: 2, maxItems: 5 });
  assert.equal(partialEmpty.status, 'ok');
  assert.deepEqual(partialEmpty.items, []);
  assert.equal(partialEmpty.coverage, 'partial');
  assert.deepEqual(partialEmpty.limitations, ['source-partial']);
  assert.deepEqual(partialEmpty.page, { hasMore: false, remainingBudget: 5, limitations: [] });
  fixture.control('coverage', { value: 'unknown' });
  const unknownEmpty = await a.query({ capability, lifecycle: 'completed', pageSize: 2, maxItems: 5 });
  assert.equal(unknownEmpty.coverage, 'unknown');
  assert.deepEqual(unknownEmpty.limitations, ['source-unknown']);
  assert.deepEqual(unknownEmpty.items, []);
});

test('token registry is bounded to 64 entries; oldest successor token is evicted without affecting newer chains', async t => {
  const { runtime } = runtimeWithFixture(t);
  const a = runtime.openView('A');
  const tokens = [];
  for (let index = 0; index < 65; index += 1) {
    const result = await a.query({ capability, pageSize: 1, maxItems: 7 });
    assert.equal(result.status, 'ok');
    assert.deepEqual(result.items.map(item => item.id), ['R-101']);
    tokens.push(result.page.continuation);
  }
  assert.equal(new Set(tokens).size, 65);
  assert.deepEqual(await a.query({ capability, pageSize: 1, maxItems: 7, continuation: tokens[0] }), cursorInvalid);
  const newest = await a.query({ capability, pageSize: 1, maxItems: 7, continuation: tokens[64] });
  assert.equal(newest.status, 'ok');
  assert.deepEqual(newest.items.map(item => item.id), ['R-103']);
  // Capacity eviction does not poison the handle: a fresh chain still works.
  assert.equal((await a.query({ capability, pageSize: 1, maxItems: 7 })).status, 'ok');
});

test('real managed R-101 default runtime supports paged lifecycle queries on one handle, preserves authority on revocation and never falsely fences', async t => {
  const path = scratch(t, 'worknerve-timeline-paging-managed-');
  const runtime = createManagedBackendRuntime({ r101DatabasePath: path });
  t.after(() => runtime.close());
  assert.equal(await runtime.start(), 'started');
  const a = runtime.openView('A');

  const unpagedActive = await a.query({ capability });
  assert.equal(unpagedActive.status, 'ok');
  assert.equal('page' in unpagedActive, false);
  assert.deepEqual(unpagedActive.items.map(item => item.id), ['R-101']);
  const unpagedCompleted = await a.query({ capability, lifecycle: 'completed' });
  assert.equal(unpagedCompleted.status, 'ok');
  assert.deepEqual(unpagedCompleted.items, []);

  const active = await a.query({ capability, pageSize: 1, maxItems: 500 });
  assert.equal(active.status, 'ok');
  assert.equal(active.scope, 'active');
  assert.equal(active.version, unpagedActive.version);
  assert.equal(active.coverage, unpagedActive.coverage);
  assert.deepEqual(active.limitations, unpagedActive.limitations);
  assert.deepEqual(active.items, unpagedActive.items);
  assert.deepEqual(active.page, { hasMore: false, remainingBudget: 499, limitations: [] });
  assert.equal('continuation' in active.page, false);
  // Same handle: repeated paged queries and completed/empty paged scope stay authorized.
  const activeRepeat = await a.query({ capability, pageSize: 1, maxItems: 500 });
  assert.equal(activeRepeat.status, 'ok');
  assert.equal(activeRepeat.version, active.version);

  const completed = await a.query({ capability, lifecycle: 'completed', pageSize: 1, maxItems: 500 });
  assert.equal(completed.status, 'ok');
  assert.equal(completed.scope, 'completed');
  assert.equal(completed.version, unpagedCompleted.version);
  assert.equal(completed.coverage, 'complete');
  assert.deepEqual(completed.limitations, []);
  assert.deepEqual(completed.items, []);
  assert.deepEqual(completed.page, { hasMore: false, remainingBudget: 500, limitations: [] });
  // Detail remains unpaged and rejects paging fields.
  const detail = await a.query({ capability, requirementId: 'R-101' });
  assert.equal(detail.status, 'ok');
  assert.equal('page' in detail, false);
  assert.deepEqual(await a.query({ capability, requirementId: 'R-101', pageSize: 1 }), invalid);

  // Unauthorized/unknown subjects fail closed on paged active/completed too.
  assert.deepEqual(await runtime.openView('B').query({ capability, pageSize: 1, maxItems: 500 }), unavailable);
  assert.deepEqual(await runtime.openView('B').query({ capability, lifecycle: 'completed', pageSize: 1, maxItems: 500 }), unavailable);
  assert.deepEqual(await runtime.openView('Mallory').query({ capability, pageSize: 1, maxItems: 500 }), unavailable);
  assert.deepEqual(await runtime.openView('Mallory').query({ capability, lifecycle: 'completed', pageSize: 1, maxItems: 500 }), unavailable);

  // A real #49 reschedule is visible to the same handle on its next paged query.
  const first = runtime.r101().applyReschedule({
    command: 'paged-managed-1', digest: 'paged-managed-d1', expectedEpoch: 1,
    subject: 'A', requirementId: 'R-101', date: '2026-12-20', occurredAt: '2026-12-15T02:30:00Z'
  });
  assert.equal(first.status, 'ok');
  const after = await a.query({ capability, pageSize: 1, maxItems: 500 });
  assert.equal(after.status, 'ok');
  assert.notEqual(after.version, active.version);
  assert.equal(after.items[0].schedule.original, '2026-12-18');
  assert.equal(after.items[0].schedule.current, '2026-12-20');
  assert.equal(after.items[0].quality.coverage, 'complete');
  assert.deepEqual(after.items[0].quality.limitations, []);
  assert.equal(after.coverage, 'complete');
  assert.deepEqual(after.page, { hasMore: false, remainingBudget: 499, limitations: [] });
  // A second real #49 reschedule is also visible on the same handle's next paged query.
  const secondReschedule = runtime.r101().applyReschedule({
    command: 'paged-managed-2', digest: 'paged-managed-d2', expectedEpoch: 1,
    subject: 'A', requirementId: 'R-101', date: '2026-12-22', occurredAt: '2026-12-15T06:45:00Z'
  });
  assert.equal(secondReschedule.status, 'ok');
  const afterSecond = await a.query({ capability, pageSize: 1, maxItems: 500 });
  assert.equal(afterSecond.status, 'ok');
  assert.notEqual(afterSecond.version, after.version);
  assert.equal(afterSecond.items[0].schedule.original, '2026-12-18');
  assert.equal(afterSecond.items[0].schedule.current, '2026-12-22');
  assert.equal(afterSecond.items[0].schedule.changes.length, 2);
  assert.equal(afterSecond.items[0].quality.coverage, 'complete');
  assert.deepEqual(afterSecond.items[0].quality.limitations, []);
  assert.equal(afterSecond.coverage, 'complete');
  assert.deepEqual(afterSecond.page, { hasMore: false, remainingBudget: 499, limitations: [] });
  const completedAfter = await a.query({ capability, lifecycle: 'completed', pageSize: 1, maxItems: 500 });
  assert.equal(completedAfter.status, 'ok');
  assert.deepEqual(completedAfter.items, []);

  // True revocation fences the healthy handle for paged scopes and fresh handles.
  runtime.r101().revoke('A');
  assert.deepEqual(await a.query({ capability, pageSize: 1, maxItems: 500 }), unavailable);
  assert.deepEqual(await a.query({ capability, lifecycle: 'completed', pageSize: 1, maxItems: 500 }), unavailable);
  assert.deepEqual(await runtime.openView('A').query({ capability, pageSize: 1, maxItems: 500 }), unavailable);
  assert.deepEqual(await runtime.openView('A').query({ capability, lifecycle: 'completed', pageSize: 1, maxItems: 500 }), unavailable);
  assert.equal(await runtime.close(), 'closed');
});

test('F1 injected: paged path observing revocation fences the whole old handle for legacy list/detail/paged after re-grant; fresh handle works; reverse unpaged-observed order also fences', async t => {
  const { fixture, runtime } = runtimeWithFixture(t);
  // Large world A: paged first page ok -> revoke -> paged unavailable -> grant ->
  // the SAME old handle must stay unavailable on legacy list, detail and paged.
  fixture.control('world', { name: 'large' });
  const a = runtime.openView('A');
  const paged = await a.query({ capability, pageSize: 50, maxItems: 500 });
  assert.equal(paged.status, 'ok');
  assert.equal(paged.items.length, 50);
  const token = paged.page.continuation;
  fixture.control('revoke', { subject: 'A' });
  assert.deepEqual(await a.query({ capability, pageSize: 50, maxItems: 500, continuation: token }), unavailable);
  fixture.control('grant', { subject: 'A' });
  assert.deepEqual(await a.query({ capability }), unavailable, 'legacy list on old handle after paged-observed revoke');
  assert.deepEqual(await a.query({ capability, requirementId: 'LA-0001' }), unavailable, 'detail on old handle after paged-observed revoke');
  assert.deepEqual(await a.query({ capability, pageSize: 50, maxItems: 500 }), unavailable, 'paged on old handle after re-grant');
  assert.deepEqual(await a.query({ capability, pageSize: 50, maxItems: 500, continuation: token }), unavailable);
  const freshA = runtime.openView('A');
  const freshList = await freshA.query({ capability, pageSize: 50, maxItems: 500 });
  assert.equal(freshList.status, 'ok');
  assert.equal(freshList.items.length, 50);
  assert.equal((await freshA.query({ capability })).status, 'ok');
  assert.equal((await freshA.query({ capability, requirementId: 'LA-0001' })).status, 'ok');

  // Large world B (3 hidden LH-* records): active/completed paged path observes
  // revocation; re-grant must not revive the same old handle's legacy paths.
  const b = runtime.openView('B');
  const bActive = await b.query({ capability, pageSize: 1, maxItems: 5 });
  assert.equal(bActive.status, 'ok');
  assert.deepEqual(bActive.items.map(item => item.id), ['LH-001']);
  fixture.control('revoke', { subject: 'B' });
  assert.deepEqual(await b.query({ capability, lifecycle: 'completed', pageSize: 1, maxItems: 5 }), unavailable);
  fixture.control('grant', { subject: 'B' });
  assert.deepEqual(await b.query({ capability }), unavailable, 'B legacy list after paged-observed revoke');
  assert.deepEqual(await b.query({ capability, requirementId: 'LH-001' }), unavailable, 'B detail after paged-observed revoke');
  assert.deepEqual(await b.query({ capability, pageSize: 1, maxItems: 5 }), unavailable, 'B paged after re-grant');
  const freshB = runtime.openView('B');
  assert.equal((await freshB.query({ capability, pageSize: 1, maxItems: 5 })).items[0].id, 'LH-001');
  assert.equal((await freshB.query({ capability, requirementId: 'LH-001' })).status, 'ok');

  // Reverse order: legacy unpaged read observes revocation, then re-grant;
  // old handle must reject paged as well as legacy list/detail.
  const c = runtime.openView('A');
  assert.equal((await c.query({ capability })).status, 'ok');
  fixture.control('revoke', { subject: 'A' });
  assert.deepEqual(await c.query({ capability }), unavailable);
  fixture.control('grant', { subject: 'A' });
  assert.deepEqual(await c.query({ capability, pageSize: 50, maxItems: 500 }), unavailable);
  assert.deepEqual(await c.query({ capability }), unavailable);
  assert.deepEqual(await c.query({ capability, requirementId: 'LA-0001' }), unavailable);
  const freshC = runtime.openView('A');
  assert.equal((await freshC.query({ capability, pageSize: 50, maxItems: 500 })).status, 'ok');
});

test('F1 real managed SQLite/WAL: paged-observed revocation fences the old handle even after r101().grant; fresh handle reads new baseline; unpaged-observed revocation also fences paged', async t => {
  const path = scratch(t, 'worknerve-timeline-paging-f1-managed-');
  const runtime = createManagedBackendRuntime({ r101DatabasePath: path });
  t.after(() => runtime.close());
  assert.equal(await runtime.start(), 'started');
  const a = runtime.openView('A');
  const paged = await a.query({ capability, pageSize: 1, maxItems: 500 });
  assert.equal(paged.status, 'ok');
  assert.deepEqual(paged.items.map(item => item.id), ['R-101']);
  const rescheduled = runtime.r101().applyReschedule({
    command: 'f1-managed-1', digest: 'f1-managed-d1', expectedEpoch: 1,
    subject: 'A', requirementId: 'R-101', date: '2026-12-20', occurredAt: '2026-12-15T02:30:00Z'
  });
  assert.equal(rescheduled.status, 'ok');
  assert.equal((await a.query({ capability, pageSize: 1, maxItems: 500 })).status, 'ok');
  runtime.r101().revoke('A');
  assert.deepEqual(await a.query({ capability, pageSize: 1, maxItems: 500 }), unavailable);
  // Re-grant the real R-101 owner grant.
  assert.equal(runtime.r101().grant('A').status, 'ok');
  // Old handle observed revocation on the paged path: every timeline path stays fenced.
  assert.deepEqual(await a.query({ capability }), unavailable, 'managed old handle legacy list after paged-observed revoke');
  assert.deepEqual(await a.query({ capability, requirementId: 'R-101' }), unavailable, 'managed old handle detail after paged-observed revoke');
  assert.deepEqual(await a.query({ capability, pageSize: 1, maxItems: 500 }), unavailable, 'managed old handle paged after re-grant');
  assert.deepEqual(await a.query({ capability, lifecycle: 'completed', pageSize: 1, maxItems: 500 }), unavailable);
  // Fresh handle reads the re-granted current baseline.
  const fresh = runtime.openView('A');
  const freshPaged = await fresh.query({ capability, pageSize: 1, maxItems: 500 });
  assert.equal(freshPaged.status, 'ok');
  assert.deepEqual(freshPaged.items.map(item => item.id), ['R-101']);
  assert.equal(freshPaged.items[0].schedule.current, '2026-12-20');
  assert.equal((await fresh.query({ capability })).status, 'ok');
  assert.equal((await fresh.query({ capability, requirementId: 'R-101' })).status, 'ok');
  // Fresh handle's legacy unpaged observation of revocation fences its paged path too.
  runtime.r101().revoke('A');
  assert.deepEqual(await fresh.query({ capability }), unavailable);
  assert.equal(runtime.r101().grant('A').status, 'ok');
  assert.deepEqual(await fresh.query({ capability, pageSize: 1, maxItems: 500 }), unavailable);
  assert.deepEqual(await fresh.query({ capability }), unavailable);
  assert.deepEqual(await fresh.query({ capability, requirementId: 'R-101' }), unavailable);
  const newest = runtime.openView('A');
  assert.equal((await newest.query({ capability, pageSize: 1, maxItems: 500 })).status, 'ok');
  assert.equal(await runtime.close(), 'closed');
});

test('F3 backend: repeated unpaged background baseline probes (including hidden-only changes) never mint or evict the user continuation token', async t => {
  const { fixture, runtime } = runtimeWithFixture(t);
  fixture.control('world', { name: 'large' });
  const a = runtime.openView('A');
  const first = await a.query({ capability, pageSize: 50, maxItems: 500 });
  assert.equal(first.status, 'ok');
  assert.equal(first.items.length, 50);
  const token = first.page.continuation;
  // 80 unpaged probes far exceed maxTokens (64). They must not touch the pager
  // registry; hidden/unauthorized updates also keep the visible baseline.
  for (let index = 0; index < 80; index += 1) {
    fixture.control('update', { id: 'LH-001', title: 'Hidden probe ' + index });
    const probe = await a.query({ capability });
    assert.equal(probe.status, 'ok');
    assert.equal('page' in probe, false);
    assert.equal(probe.version, first.version);
    assert.equal(probe.items.length, 498);
  }
  // The user's original continuation is still valid and unspent.
  const second = await a.query({ capability, pageSize: 50, maxItems: 500, continuation: token });
  assert.equal(second.status, 'ok');
  assert.equal(second.items[0].id, 'LA-0051');
  assert.equal(second.items[49].id, 'LA-0100');
  assert.equal(second.version, first.version);
  assert.equal(second.page.remainingBudget, 400);
  assert.equal(second.page.hasMore, true);
  // Visible change still invalidates the old chain and resets to a new baseline.
  fixture.control('update', { id: 'LA-0001', title: 'Visible after hidden probe storm' });
  const oldToken = second.page.continuation;
  assert.deepEqual(await a.query({ capability, pageSize: 50, maxItems: 500, continuation: oldToken }), cursorInvalid);
  const fresh = await a.query({ capability, pageSize: 50, maxItems: 500 });
  assert.equal(fresh.status, 'ok');
  assert.notEqual(fresh.version, first.version);
  assert.equal(fresh.items[0].title, 'Visible after hidden probe storm');
  assert.equal(fresh.page.remainingBudget, 450);
});
