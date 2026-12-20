import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { registerNextGenRoutes } from '../../packages/dsh-plugin/src/backend/nextgen-host.ts';

// The fixture supplies only the synthetic owner and transport. Drive the
// registered handlers, actual workspace, SQLite and calendar subscription.
function open(t, port) {
  const folder = mkdtempSync(join(tmpdir(), 'wn-control-'));
  const databasePath = join(folder, 'workspace.sqlite');
  const routes = new Map(), disposers = [];
  const ctx = {
    effect(start) { disposers.push(start()); },
    webServer: { register({ path, handler }) { routes.set(path, handler); return () => routes.delete(path); } },
    connection: { admit: request => request.owner ? { peer: { principal: { kind: 'owner' } } } : { rejection: 403 } }
  };
  const env = {
    WORKNERVE_DSH_WORKBENCH_MODE: 'nextgen', WORKNERVE_DSH_NEXTGEN_DB: databasePath,
    WORKNERVE_DSH_NEXTGEN_R101_URL: undefined, WORKNERVE_DSH_NEXTGEN_CLOCK: undefined,
    WORKNERVE_DSH_NEXTGEN_R101_AUDIT: port ? JSON.stringify({ operation: 'release.audit.read', tenant: 'cedar', port }) : undefined
  };
  const set = (key, value) => { if (value === undefined) delete process.env[key]; else process.env[key] = value; };
  const prior = Object.keys(env).map(key => [key, process.env[key]]);
  try {
    for (const [key, value] of Object.entries(env)) set(key, value);
    registerNextGenRoutes(ctx, { trace: false });
  } finally { for (const [key, value] of prior) set(key, value); }
  async function close() { while (disposers.length) await disposers.pop()(); }
  t.after(async () => { await close(); rmSync(folder, { recursive: true, force: true, maxRetries: 5 }); });

  async function invoke(path, request) {
    let status, body;
    await routes.get('/__worknerve_next/' + path)(request, {
      writeHead(code) { status = code; return this; },
      end(text) { body = text && JSON.parse(text); }
    });
    return { status, body };
  }
  function submit(input, barrier) {
    const wire = Buffer.isBuffer(input) ? input : Buffer.from(JSON.stringify(input));
    const request = {
      owner: true, method: 'POST', headers: { host: '127.0.0.1', origin: 'http://127.0.0.1' },
      async *[Symbol.asyncIterator]() {
        yield wire.subarray(0, 1);
        if (barrier) { barrier.started.resolve(); await barrier.resume.promise; }
        yield wire.subarray(1);
      }
    };
    return { request, result: invoke('control', request) };
  }
  async function delayed(action) {
    const barrier = { started: Promise.withResolvers(), resume: Promise.withResolvers() };
    const pending = submit({ action, ...(action === 'seen' ? { receipt: '0'.repeat(32) } : {}) }, barrier);
    await barrier.started.promise;
    return (patch = {}) => {
      Object.assign(pending.request, patch);
      barrier.resume.resolve();
      return pending.result;
    };
  }
  return {
    databasePath, close, delayed, submit,
    command: action => submit({ action }).result,
    input: value => submit(value).result,
    workspace: () => invoke('workspace', { owner: true, method: 'GET' })
  };
}

const blocked = { status: 403, body: { ok: false } };
const generation = response => response.body.result.authGeneration;

test('a delayed control cannot borrow a later grant, even when both endpoints have no readable view', { timeout: 8000 }, async t => {
  const source = createServer((_, res) => res.writeHead(204).end());
  source.listen(0, '127.0.0.1');
  await once(source, 'listening');
  t.after(() => { source.close(); source.closeAllConnections(); });
  const host = open(t, source.address().port);
  assert.equal(generation(await host.command('revoke')), 2);
  const old = await host.delayed('grant');
  assert.equal(generation(await host.command('grant')), 3);
  assert.equal(generation(await host.command('revoke')), 4);
  assert.equal((await host.workspace()).status, 403);
  assert.deepEqual(await old(), blocked);
  assert.equal((await host.workspace()).status, 403);
  const delayed = await Promise.all(['calendar-next', 'next', 'seen', 'revoke'].map(host.delayed));
  assert.equal(generation(await host.command('grant')), 5);
  for (const release of delayed) assert.deepEqual(await release(), blocked);
  assert.equal((await host.workspace()).body.snapshot.workCalendar.revision, 1);
  const duplicate = await host.delayed('grant');
  assert.equal(generation(await host.command('grant')), 5);
  assert.equal(generation(await duplicate()), 5);
  assert.equal((await host.workspace()).body.snapshot.version, 1);
  assert.equal((await host.command('calendar-next')).body.ok, true);
  assert.equal((await host.command('calendar-next')).body.ok, true);
  assert.equal((await host.workspace()).body.snapshot.workCalendar.revision, 2);
});

test('an unsuccessful withdrawal and host disposal both retire pending recovery commands', { timeout: 8000 }, async t => {
  const host = open(t);
  assert.equal(generation(await host.command('revoke')), 2);
  const grant = await host.delayed('grant');
  const other = new DatabaseSync(host.databasePath);
  try {
    other.exec('BEGIN IMMEDIATE');
    assert.equal((await host.command('revoke')).body.result.status, 'unavailable');
    other.exec('ROLLBACK');
  } finally { other.close(); }
  assert.deepEqual(await grant(), blocked);
  assert.equal((await host.workspace()).status, 403);
  assert.equal(generation(await host.command('grant')), 3);
  const late = await host.delayed('calendar-next');
  await host.close();
  assert.deepEqual(await late(), blocked);
});

test('commands recheck their original owner and connection and accept only a bounded unambiguous body', { timeout: 8000 }, async t => {
  const host = open(t);
  const before = (await host.workspace()).body.snapshot;
  for (const patch of [{ owner: false }, { aborted: true }, { signal: AbortSignal.abort() },
    { complete: false }, { socket: { destroyed: true } }]) {
    const late = await host.delayed('next');
    assert.deepEqual(await late(patch), blocked);
  }
  for (const wire of [
    Buffer.from('{"action":"next","action":"revoke"}'),
    Buffer.from('{"action":"next"}' + ' '.repeat(1024)),
    Buffer.from('{"action":"grant","receipt":null}'),
    Buffer.from('{"action":"next","extra":true}'),
    Buffer.from('{"action":"seen"}')
  ]) assert.equal((await host.input(wire)).status, 400);
  assert.equal((await host.workspace()).body.snapshot.version, before.version);
  const slow = await host.delayed('next');
  assert.equal(generation(await host.command('revoke')), 2);
  assert.equal(generation(await host.command('grant')), 3);
  assert.deepEqual(await slow(), blocked);
  assert.equal((await host.workspace()).body.snapshot.version, before.version);
  assert.equal((await host.command('next')).body.result.version, before.version + 1);
});

test('loss of the admitted owner during an asynchronous update prevents its commit and response', async t => {
  const host = open(t);
  const before = (await host.workspace()).body.snapshot;
  const hashing = Promise.withResolvers(), resume = Promise.withResolvers();
  const subtle = globalThis.crypto.subtle, hash = subtle.digest.bind(subtle);
  t.mock.method(subtle, 'digest', async (...args) => {
    const result = await hash(...args);
    hashing.resolve();
    await resume.promise;
    return result;
  });
  const update = host.submit({ action: 'next' });
  await hashing.promise;
  update.request.owner = false;
  resume.resolve();
  assert.deepEqual(await update.result, blocked);
  const after = (await host.workspace()).body.snapshot;
  assert.deepEqual([after.version, after.digest, after.unread], [before.version, before.digest, before.unread]);
  assert.equal((await host.command('next')).body.result.version, before.version + 1);
});
