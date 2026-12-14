import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createManagedBackendRuntime } from '@worknerve/dsh-plugin/backend';

const requirementId = 'R-101';
const unavailable = { status: 'unavailable' };
const initial = {
  original: '2026-12-18',
  current: '2026-12-18',
  occurrences: [],
  coverage: 'unknown'
};
const firstOccurrence = { prior: '2026-12-18', next: '2026-12-20' };
const secondOccurrence = { prior: '2026-12-20', next: '2026-12-22' };
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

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
  const root = mkdtempSync(join(tmpdir(), 'worknerve-r101-http-'));
  const path = join(root, 'r101.sqlite');
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  return path;
}

async function open(path) {
  const runtime = createManagedBackendRuntime({ r101DatabasePath: path });
  assert.equal(runtime.r101(), undefined);
  assert.equal(await runtime.start(), 'started');
  const store = runtime.r101();
  assert.ok(store);
  return { runtime, store };
}

function rows(database, sql) {
  return database.prepare(sql).all().map(row => Object.values(row));
}

function inspect(path, check) {
  const database = new DatabaseSync(path);
  try {
    assert.deepEqual(rows(database, 'PRAGMA foreign_key_check'), []);
    assert.deepEqual(rows(database, 'PRAGMA quick_check'), [['ok']]);
    check(database);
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

// Production receives an already assembled read unit. This test client is the
// actual loopback adapter: it performs two real HTTP reads and either returns
// the two pages or a distinguishable failure status.
async function readUnitFromSource(baseUrl) {
  const pages = [];
  for (let page = 1; page <= 2; page += 1) {
    let response;
    try {
      response = await getJson(baseUrl + '?page=' + page);
    } catch {
      return { status: 'unavailable' };
    }
    if (response.status !== 200) return { status: 'unavailable' };
    let body;
    try {
      body = JSON.parse(response.body);
    } catch {
      return { status: 'invalid' };
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return { status: 'invalid' };
    if (body.page !== page || body.totalPages !== 2) return { status: 'incomplete' };
    pages.push(body);
  }
  return { status: 'ok', pages };
}

function startSource(t, options = {}) {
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
    if (options.failPage === page) {
      response.writeHead(500);
      response.end('source failed');
      return;
    }
    if (options.invalidJsonPage === page) {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end('{"page":2,');
      return;
    }
    if (options.truncatedPage === page) {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ page }));
      return;
    }
    const plannedDate = options.plannedDate ?? '2026-12-20';
    const pageRequirementId = options.requirementIdPage === page ? 'R-999' : requirementId;
    const pagePlannedDate = options.plannedDatePage === page ? '2026-12-21' : plannedDate;
    const pageRevision = options.revisionPage === page ? 8 : 7;
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({
      page,
      totalPages: 2,
      requirementId: pageRequirementId,
      plannedDate: pagePlannedDate,
      coverage: options.coveragePage === page ? 'unknown' : 'complete',
      revision: pageRevision,
      complete: options.incompletePage !== page,
      items: [{ requirementId: pageRequirementId, plannedDate: pagePlannedDate }]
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

function command(overrides = {}) {
  return {
    command: 'read-1',
    digest: 'read-digest-1',
    expectedEpoch: 1,
    subject: 'A',
    requirementId,
    ...overrides
  };
}

test('a real loopback two-page read commits the verified 12-20 unit', async t => {
  const path = scratch(t);
  const source = await startSource(t);
  const readUnit = await readUnitFromSource(source.url);
  assert.deepEqual(readUnit, { status: 'ok', pages: expectedPages('2026-12-20') });
  assert.equal(source.requests(), 2);

  const { runtime, store } = await open(path);
  try {
    const result = store.applyReadUnit({ ...command(), readUnit });
    assert.equal(result.status, 'ok');
    assert.equal(result.replayed, false);
    assert.match(result.token, uuidPattern);
    assert.deepEqual(store.read({ subject: 'A', requirementId }), {
      original: '2026-12-18',
      current: '2026-12-20',
      occurrences: [firstOccurrence],
      coverage: 'complete'
    });
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }

  inspect(path, database => {
    assert.deepEqual(rows(database, 'SELECT id, original, current FROM fact'),
      [['R-101', '2026-12-18', '2026-12-20']]);
    assert.deepEqual(rows(database, 'SELECT seq, item, length(payload) FROM evidence'),
      [[1, 'R-101', 22]]);
    assert.deepEqual(rows(database, 'SELECT seq, prior, next FROM event'),
      [[1, '2026-12-18', '2026-12-20']]);
    assert.deepEqual(rows(database, 'SELECT id, seq, coverage FROM checkpoint'),
      [['r101', 1, 'complete']]);
    assert.deepEqual(rows(database, 'SELECT command, digest, seq, date FROM receipt'),
      [['read-1', 'read-digest-1', 1, '2026-12-20']]);
    assert.deepEqual(rows(database, 'SELECT seq, dirty FROM journal'), [[1, 'R-101']]);
  });
});

const failureCases = [
  ['a second-page 500', { failPage: 2 }, 'unavailable', 'unavailable'],
  ['invalid JSON on the second page', { invalidJsonPage: 2 }, 'invalid', 'invalid'],
  ['a truncated page', { truncatedPage: 2 }, 'incomplete', 'incomplete'],
  ['partial source coverage', { coveragePage: 2 }, 'ok', 'incomplete'],
  ['a page marked incomplete', { incompletePage: 2 }, 'ok', 'incomplete'],
  ['a mismatched revision', { revisionPage: 2 }, 'ok', 'invalid'],
  ['a mismatched planned date', { plannedDatePage: 2 }, 'ok', 'invalid'],
  ['a mismatched requirement id', { requirementIdPage: 2 }, 'ok', 'invalid']
];

for (const [label, options, readStatus, applyStatus] of failureCases) {
  test(label + ' rejects the read unit without writing', async t => {
    const path = scratch(t);
    const source = await startSource(t, options);
    const readUnit = await readUnitFromSource(source.url);
    assert.equal(readUnit.status, readStatus);

    const { runtime, store } = await open(path);
    try {
      assert.deepEqual(store.applyReadUnit({ ...command(), readUnit }), { status: applyStatus });
      assert.deepEqual(store.read({ subject: 'A', requirementId }), initial);
    } finally {
      assert.equal(await runtime.close(), 'closed');
    }

    inspect(path, database => {
      assert.deepEqual(rows(database, 'SELECT id, original, current FROM fact'),
        [['R-101', '2026-12-18', '2026-12-18']]);
      assert.deepEqual(rows(database, 'SELECT seq, item FROM evidence'), []);
      assert.deepEqual(rows(database, 'SELECT seq, prior, next FROM event'), []);
      assert.deepEqual(rows(database, 'SELECT id, seq, coverage FROM checkpoint'),
        [['r101', 0, 'unknown']]);
      assert.deepEqual(rows(database, 'SELECT command, digest, seq, date FROM receipt'), []);
      assert.deepEqual(rows(database, 'SELECT seq, dirty FROM journal'), []);
    });
  });
}

test('a second-page 500 after a committed read leaves the prior state unchanged', async t => {
  const path = scratch(t);
  const successSource = await startSource(t);
  const successUnit = await readUnitFromSource(successSource.url);
  const failedSource = await startSource(t, { failPage: 2, plannedDate: '2026-12-22' });
  const failedUnit = await readUnitFromSource(failedSource.url);
  assert.deepEqual(failedUnit, unavailable);

  const { runtime, store } = await open(path);
  try {
    assert.equal(store.applyReadUnit({ ...command(), readUnit: successUnit }).status, 'ok');
    assert.deepEqual(store.applyReadUnit({
      ...command({ command: 'read-2', digest: 'read-digest-2' }), readUnit: failedUnit
    }), unavailable);
    assert.deepEqual(store.read({ subject: 'A', requirementId }), {
      original: '2026-12-18',
      current: '2026-12-20',
      occurrences: [firstOccurrence],
      coverage: 'complete'
    });
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }

  inspect(path, database => {
    assert.deepEqual(rows(database, 'SELECT seq, prior, next FROM event'),
      [[1, '2026-12-18', '2026-12-20']]);
    assert.deepEqual(rows(database, 'SELECT command, digest, seq, date FROM receipt'),
      [['read-1', 'read-digest-1', 1, '2026-12-20']]);
    assert.deepEqual(rows(database, 'SELECT seq, dirty FROM journal'), [[1, 'R-101']]);
  });
});

test('replaying the same read-unit command, digest and date is idempotent', async t => {
  const path = scratch(t);
  const source = await startSource(t);
  const readUnit = await readUnitFromSource(source.url);
  const { runtime, store } = await open(path);
  try {
    const first = store.applyReadUnit({ ...command(), readUnit });
    assert.equal(first.status, 'ok');
    assert.deepEqual(store.applyReadUnit({ ...command(), readUnit }), {
      status: 'ok',
      command: 'read-1',
      digest: 'read-digest-1',
      token: first.token,
      replayed: true
    });

    const otherSource = await startSource(t, { plannedDate: '2026-12-22' });
    const otherUnit = await readUnitFromSource(otherSource.url);
    assert.deepEqual(store.applyReadUnit({ ...command(), readUnit: otherUnit }), { status: 'conflict' });
    assert.deepEqual(store.read({ subject: 'A', requirementId }), {
      original: '2026-12-18',
      current: '2026-12-20',
      occurrences: [firstOccurrence],
      coverage: 'complete'
    });
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }

  inspect(path, database => {
    assert.deepEqual(rows(database, 'SELECT seq, prior, next FROM event'),
      [[1, '2026-12-18', '2026-12-20']]);
    assert.deepEqual(rows(database, 'SELECT seq, item FROM evidence'), [[1, 'R-101']]);
    assert.deepEqual(rows(database, 'SELECT seq, dirty FROM journal'), [[1, 'R-101']]);
    assert.deepEqual(rows(database, 'SELECT command, digest, seq, date FROM receipt'),
      [['read-1', 'read-digest-1', 1, '2026-12-20']]);
  });
});

test('read-unit commits stay bound to the authorized subject and stop after revocation', async t => {
  const path = scratch(t);
  const source = await startSource(t);
  const readUnit = await readUnitFromSource(source.url);
  const nextSource = await startSource(t, { plannedDate: '2026-12-22' });
  const nextUnit = await readUnitFromSource(nextSource.url);

  const { runtime, store } = await open(path);
  try {
    assert.deepEqual(store.applyReadUnit({ ...command(), subject: 'B', readUnit }), unavailable);
    assert.deepEqual(store.read({ subject: 'B', requirementId }), unavailable);
    assert.deepEqual(store.read({ subject: 'A', requirementId }), initial);

    assert.equal(store.applyReadUnit({ ...command(), readUnit }).status, 'ok');
    assert.deepEqual(store.applyReadUnit({
      ...command({ command: 'read-2', digest: 'read-digest-2', subject: 'B' }), readUnit: nextUnit
    }), unavailable);
    assert.deepEqual(store.read({ subject: 'A', requirementId }), {
      original: '2026-12-18',
      current: '2026-12-20',
      occurrences: [firstOccurrence],
      coverage: 'complete'
    });

    assert.deepEqual(store.revoke('A'), { status: 'ok' });
    assert.deepEqual(store.read({ subject: 'A', requirementId }), unavailable);
    assert.deepEqual(store.applyReadUnit({
      ...command({ command: 'read-3', digest: 'read-digest-3' }), readUnit: nextUnit
    }), unavailable);
    assert.deepEqual(store.read({ subject: 'A', requirementId }), unavailable);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }

  inspect(path, database => {
    assert.deepEqual(rows(database, 'SELECT seq, prior, next FROM event'),
      [[1, '2026-12-18', '2026-12-20']]);
    assert.deepEqual(rows(database, 'SELECT command, digest, seq, date FROM receipt'),
      [['read-1', 'read-digest-1', 1, '2026-12-20']]);
    assert.deepEqual(rows(database, 'SELECT seq, dirty FROM journal'), [[1, 'R-101']]);
  });
});

test('a committed read unit and the grant survive a restart, and revocation persists', async t => {
  const path = scratch(t);
  const source = await startSource(t);
  const readUnit = await readUnitFromSource(source.url);

  const first = await open(path);
  try {
    assert.equal(first.store.applyReadUnit({ ...command(), readUnit }).status, 'ok');
  } finally {
    assert.equal(await first.runtime.close(), 'closed');
  }

  const second = await open(path);
  try {
    assert.deepEqual(second.store.read({ subject: 'A', requirementId }), {
      original: '2026-12-18',
      current: '2026-12-20',
      occurrences: [firstOccurrence],
      coverage: 'complete'
    });
    assert.deepEqual(second.store.read({ subject: 'B', requirementId }), unavailable);

    const nextSource = await startSource(t, { plannedDate: '2026-12-22' });
    const nextUnit = await readUnitFromSource(nextSource.url);
    assert.equal(second.store.applyReadUnit({
      ...command({ command: 'read-2', digest: 'read-digest-2' }), readUnit: nextUnit
    }).status, 'ok');
    assert.deepEqual(second.store.read({ subject: 'A', requirementId }), {
      original: '2026-12-18',
      current: '2026-12-22',
      occurrences: [firstOccurrence, secondOccurrence],
      coverage: 'complete'
    });
    assert.deepEqual(second.store.revoke('A'), { status: 'ok' });
  } finally {
    assert.equal(await second.runtime.close(), 'closed');
  }

  const third = await open(path);
  try {
    assert.deepEqual(third.store.read({ subject: 'A', requirementId }), unavailable);
    assert.deepEqual(third.store.read({ subject: 'B', requirementId }), unavailable);
  } finally {
    assert.equal(await third.runtime.close(), 'closed');
  }
});

test('an unauthorized caller cannot distinguish a malformed read unit', async t => {
  const path = scratch(t);
  const { runtime, store } = await open(path);
  try {
    assert.deepEqual(store.applyReadUnit({
      ...command({ command: 'read-bad', digest: 'read-bad-digest', subject: 'B' }),
      readUnit: { status: 'invalid' }
    }), unavailable);
    assert.deepEqual(store.applyReadUnit({
      ...command({ command: 'read-bad-2', digest: 'read-bad-digest-2', subject: 'B' }),
      readUnit: { status: 'ok', pages: [] }
    }), unavailable);
    assert.deepEqual(store.read({ subject: 'A', requirementId }), initial);
  } finally {
    assert.equal(await runtime.close(), 'closed');
  }
});
