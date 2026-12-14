import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createManagedBackendRuntime } from '@worknerve/dsh-plugin/backend';
import { renderRequirements } from '@worknerve/dsh-plugin/client';

const requirementId = 'R-101';
const unavailable = { status: 'unavailable' };
const query = { capability: 'requirements.read' };
const firstOccurrence = { prior: '2026-12-18', next: '2026-12-20' };
const secondOccurrence = { prior: '2026-12-20', next: '2026-12-22' };
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const afterReadUnit = {
  current: '2026-12-20',
  evidence: [[1, 'R-101', 22]],
  events: [[1, '2026-12-18', '2026-12-20']],
  receipts: [['read-1', 'read-digest-1', 1, '2026-12-20']],
  journal: [[1, 'R-101']],
  revision: 1,
  captures: []
};

const afterDelta = {
  current: '2026-12-22',
  evidence: [[1, 'R-101', 22], [2, 'R-101', 37]],
  events: [[1, '2026-12-18', '2026-12-20'], [2, '2026-12-20', '2026-12-22']],
  receipts: [
    ['read-1', 'read-digest-1', 1, '2026-12-20'],
    ['delta-1', 'delta-digest-1', 2, '2026-12-22']
  ],
  journal: [[1, 'R-101'], [2, 'R-101']],
  revision: 2,
  captures: [[2, 'R-101', 'evaluated-12-22']]
};

function expectedPages(plannedDate) {
  return [1, 2].map(page => ({
    page,
    totalPages: 2,
    requirementId,
    plannedDate,
    coverage: 'complete',
    revision: 7,
    complete: true,
    items: [{ requirementId, plannedDate }]
  }));
}

function scratch(t) {
  const root = mkdtempSync(join(tmpdir(), 'worknerve-r101-e2e-'));
  const path = join(root, 'r101.sqlite');
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  return path;
}

async function open(path) {
  const runtime = createManagedBackendRuntime({ r101DatabasePath: path });
  assert.equal(await runtime.start(), 'started');
  const store = runtime.r101();
  assert.ok(store);
  return { runtime, store };
}

function rows(database, sql) {
  return database.prepare(sql).all().map(row => Object.values(row));
}

function queryRows(path, sql) {
  const database = new DatabaseSync(path);
  try {
    return rows(database, sql);
  } finally {
    database.close();
  }
}

function assertDatabase(path, expected) {
  const database = new DatabaseSync(path);
  try {
    assert.deepEqual(rows(database, 'PRAGMA foreign_key_check'), []);
    assert.deepEqual(rows(database, 'PRAGMA quick_check'), [['ok']]);
    assert.deepEqual(rows(database, 'SELECT id, original, current FROM fact'),
      [['R-101', '2026-12-18', expected.current]]);
    assert.deepEqual(rows(database, 'SELECT seq, item, length(payload) FROM evidence'), expected.evidence);
    assert.deepEqual(rows(database, 'SELECT seq, prior, next FROM event'), expected.events);
    assert.deepEqual(rows(database, 'SELECT id, seq, coverage FROM checkpoint'),
      [['r101', expected.events.length, 'complete']]);
    assert.deepEqual(rows(database, 'SELECT command, digest, seq, date FROM receipt'), expected.receipts);
    assert.deepEqual(rows(database, 'SELECT seq, dirty FROM journal'), expected.journal);
    assert.deepEqual(rows(database, 'SELECT id, revision FROM delta_state'), [['r101', expected.revision]]);
    assert.deepEqual(rows(database, 'SELECT seq, target, value FROM capture'), expected.captures);
  } finally {
    database.close();
  }
}

function getJson(url) {
  return new Promise((resolve, reject) => {
    const outgoing = request(url, { method: 'GET', agent: false }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => resolve({
        status: response.statusCode,
        body: Buffer.concat(chunks).toString('utf8')
      }));
    });
    outgoing.on('error', reject);
    outgoing.end();
  });
}

async function readUnitFromSource(baseUrl) {
  const pages = [];
  for (let page = 1; page <= 2; page += 1) {
    const response = await getJson(baseUrl + '?page=' + page);
    assert.equal(response.status, 200);
    const body = JSON.parse(response.body);
    assert.equal(body.page, page);
    assert.equal(body.totalPages, 2);
    pages.push(body);
  }
  return { status: 'ok', pages };
}

function startSource(t, plannedDate = '2026-12-20') {
  let requests = 0;
  const server = createServer((incoming, response) => {
    requests += 1;
    const url = new URL(incoming.url ?? '/', 'http://127.0.0.1');
    if (url.pathname !== '/requirements') {
      response.writeHead(404);
      response.end();
      return;
    }
    const page = Number(url.searchParams.get('page'));
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({
      page,
      totalPages: 2,
      requirementId,
      plannedDate,
      coverage: 'complete',
      revision: 7,
      complete: true,
      items: [{ requirementId, plannedDate }]
    }));
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      assert.ok(address && typeof address === 'object');
      t.after(() => new Promise(done => server.close(() => done())));
      resolve({
        url: `http://127.0.0.1:${address.port}/requirements`,
        requests: () => requests
      });
    });
  });
}

const deltaCommand = {
  subject: 'A',
  command: 'delta-1',
  digest: 'delta-digest-1',
  expectedEpoch: 1,
  delta: {
    baseRevision: 1,
    nextRevision: 2,
    requirementId,
    plannedDate: '2026-12-22',
    coverage: 'complete'
  }
};

const unavailableDelta = {
  subject: 'A',
  command: 'delta-2',
  digest: 'delta-digest-2',
  expectedEpoch: 1,
  delta: {
    baseRevision: 2,
    nextRevision: 3,
    requirementId,
    plannedDate: '2026-12-24',
    coverage: 'complete'
  }
};

test('the R-101 loopback read, delta, capture and revoked restart stay coherent end to end', async t => {
  const path = scratch(t);
  const source = await startSource(t);
  const readUnit = await readUnitFromSource(source.url);
  assert.equal(source.requests(), 2);
  assert.deepEqual(readUnit, { status: 'ok', pages: expectedPages('2026-12-20') });

  const first = await open(path);
  try {
    const readResult = first.store.applyReadUnit({
      subject: 'A',
      command: 'read-1',
      digest: 'read-digest-1',
      expectedEpoch: 1,
      requirementId,
      readUnit
    });
    assert.equal(readResult.status, 'ok');
    assert.equal(readResult.replayed, false);
    assert.match(readResult.token, uuidPattern);
    assert.deepEqual(first.store.deltaState({ subject: 'A' }), { status: 'ok', revision: 1 });
    assert.deepEqual(first.store.read({ subject: 'A', requirementId }), {
      original: '2026-12-18',
      current: '2026-12-20',
      occurrences: [firstOccurrence],
      coverage: 'complete'
    });
    assert.deepEqual(await first.runtime.r101View('A').query(query), {
      status: 'ok',
      requirements: [{ id: 'R-101', title: 'Release preparation', plannedDate: '2026-12-20' }],
      coverage: 'complete'
    });
    assert.equal(await renderRequirements(first.runtime.r101View('A')),
      'R-101 Release preparation · 2026-12-20');
    assert.deepEqual(first.runtime.r101Perception('A'), {
      next: '2026-12-20',
      changed: true,
      original: '2026-12-18',
      occurrences: [firstOccurrence],
      coverage: 'complete'
    });
    assertDatabase(path, afterReadUnit);

    const oldCapture = first.store.capture({ subject: 'A' });
    assert.deepEqual(oldCapture, { status: 'ok', seq: 1, target: 'R-101' });

    const deltaResult = first.store.applyDelta(deltaCommand);
    assert.equal(deltaResult.status, 'ok');
    assert.equal(deltaResult.replayed, false);
    assert.match(deltaResult.token, uuidPattern);
    assert.deepEqual(first.store.deltaState({ subject: 'A' }), { status: 'ok', revision: 2 });
    assert.deepEqual(first.store.read({ subject: 'A', requirementId }), {
      original: '2026-12-18',
      current: '2026-12-22',
      occurrences: [firstOccurrence, secondOccurrence],
      coverage: 'complete'
    });
    assert.deepEqual(await first.runtime.r101View('A').query(query), {
      status: 'ok',
      requirements: [{ id: 'R-101', title: 'Release preparation', plannedDate: '2026-12-22' }],
      coverage: 'complete'
    });
    assert.equal(await renderRequirements(first.runtime.r101View('A')),
      'R-101 Release preparation · 2026-12-22');
    assert.deepEqual(first.runtime.r101Perception('A'), {
      next: '2026-12-22',
      changed: true,
      original: '2026-12-18',
      occurrences: [firstOccurrence, secondOccurrence],
      coverage: 'complete'
    });

    assert.deepEqual(first.store.applyEvaluation({
      subject: 'A',
      capture: { seq: oldCapture.seq, target: oldCapture.target },
      value: 'late'
    }), { status: 'stale' });
    const freshCapture = first.store.capture({ subject: 'A' });
    assert.deepEqual(freshCapture, { status: 'ok', seq: 2, target: 'R-101' });
    assert.deepEqual(first.store.applyEvaluation({
      subject: 'A',
      capture: { seq: freshCapture.seq, target: freshCapture.target },
      value: 'evaluated-12-22'
    }), { status: 'ok', seq: 2, target: 'R-101', replayed: false });
    assert.deepEqual(first.store.applyEvaluation({
      subject: 'A',
      capture: { seq: freshCapture.seq, target: freshCapture.target },
      value: 'evaluated-12-22'
    }), { status: 'ok', seq: 2, target: 'R-101', replayed: true });
    assertDatabase(path, afterDelta);

    assert.deepEqual(first.store.revoke('A'), { status: 'ok' });
    assert.deepEqual(first.store.read({ subject: 'A', requirementId }), unavailable);
    assert.deepEqual(await first.runtime.r101View('A').query(query), unavailable);
    assert.equal(await renderRequirements(first.runtime.r101View('A')), 'unavailable');
    assert.deepEqual(first.runtime.r101Perception('A'), unavailable);
    assert.deepEqual(first.store.applyDelta(unavailableDelta), unavailable);
    assert.deepEqual(first.store.deltaState({ subject: 'A' }), unavailable);
    assert.deepEqual(first.store.capture({ subject: 'A' }), unavailable);
    assert.deepEqual(first.store.applyEvaluation({
      subject: 'A',
      capture: { seq: 2, target: 'R-101' },
      value: 'evaluated-12-22'
    }), unavailable);
    assert.deepEqual(queryRows(path, 'SELECT subject, requirementId FROM grant'), []);
    assertDatabase(path, afterDelta);
  } finally {
    assert.equal(await first.runtime.close(), 'closed');
  }
  assertDatabase(path, afterDelta);

  const second = await open(path);
  try {
    assert.deepEqual(second.store.read({ subject: 'A', requirementId }), unavailable);
    assert.deepEqual(await second.runtime.r101View('A').query(query), unavailable);
    assert.equal(await renderRequirements(second.runtime.r101View('A')), 'unavailable');
    assert.deepEqual(second.runtime.r101Perception('A'), unavailable);
    assert.deepEqual(second.store.applyDelta(unavailableDelta), unavailable);
    assert.deepEqual(second.store.deltaState({ subject: 'A' }), unavailable);
    assert.deepEqual(second.store.capture({ subject: 'A' }), unavailable);
    assert.deepEqual(second.store.applyEvaluation({
      subject: 'A',
      capture: { seq: 2, target: 'R-101' },
      value: 'evaluated-12-22'
    }), unavailable);
    assert.deepEqual(second.store.deltaState({ subject: 'B' }), unavailable);
    assert.deepEqual(queryRows(path, 'SELECT subject, requirementId FROM grant'), []);
    assertDatabase(path, afterDelta);
  } finally {
    assert.equal(await second.runtime.close(), 'closed');
  }
  assertDatabase(path, afterDelta);
});
