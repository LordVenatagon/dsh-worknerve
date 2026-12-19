import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as turn } from 'node:timers/promises';
import { buildBuiltinNextGenRevision } from '@worknerve/dsh-plugin/backend';
import { createWorkspaceClient } from '../../packages/dsh-plugin/src/client/workspace/viewClient.ts';

// Protocol fault injection only. The host journeys cover the installed DSH
// transport and the real SQLite projection.
function snapshot(version) {
  const source = buildBuiltinNextGenRevision(version);
  return { ...source, schema: 'worknerve.nextgen.workspace.v1', version, digest: 'd' + version };
}
function frame(version) {
  const value = snapshot(version);
  return { type: 'snapshot', snapshot: value, basis: { version, digest: value.digest,
    sourceRevision: value.sourceRevision, query: { kind: 'workspace' } } };
}
function harness(t, override = () => undefined) {
  const original = { fetch: globalThis.fetch, EventSource: globalThis.EventSource };
  const streams = [];
  globalThis.EventSource = class extends EventTarget {
    constructor() { super(); streams.push(this); }
    close() { this.closed = true; }
    emit(data) { this.dispatchEvent(new MessageEvent(data.type, { data: JSON.stringify(data) })); }
  };
  globalThis.fetch = async (path, init) => override(path.split('/').at(-1), init) ??
    Response.json(path.endsWith('/workspace') ? { status: 'ok', snapshot: snapshot(1) }
      : path.endsWith('/viewer') ? { status: 'ok', viewer: { personId: 'P-ZHOU', binding: 'synthetic-demo' } }
      : { ok: true });
  const client = createWorkspaceClient();
  const unmount = client.mount(false);
  t.after(() => { unmount(); Object.assign(globalThis, original); });
  return { client, streams, state: client.getSnapshot, unmount };
}

test('only admitted stream frames paint, invalidate keeps one complete view and duplicates preserve receipts', async t => {
  const { client, state, streams, unmount } = harness(t);
  const notifications = [];
  const unsubscribe = client.subscribe(() => notifications.push(state()));
  await turn();
  assert.equal(state().state, 'loading');
  const [stream] = streams;
  stream.emit(frame(1));
  const first = state().view;
  assert.equal(first.viewer.personId, 'P-ZHOU');
  stream.emit({ type: 'seen', receipt: 'receipt' });
  const same = state();
  stream.emit(frame(1));
  assert.equal(state(), same);
  assert.ok(state().seen.has('receipt'));
  stream.emit({ type: 'invalidate', version: 2 });
  assert.equal(state().refreshing, true);
  assert.equal(state().view, first);
  stream.emit(frame(2));
  assert.equal(state().view.snapshot.version, 2);
  assert.equal(state().refreshing, false);
  assert.equal(notifications.length, 4);
  unsubscribe();
  unmount();
  assert.equal(stream.closed, true);
  assert.equal(state().view, undefined);
  assert.equal(notifications.length, 4);
});

test('conflicting, out-of-order and incorrectly scoped frames close without exposing an old view', async t => {
  const { client, state, streams } = harness(t);
  await turn();
  for (const mutate of [
    data => data.snapshot.digest = 'wrong',
    data => data.basis.sourceRevision = 99,
    data => data.basis.query.version = 1,
    data => data.snapshot.version = data.basis.version = 0,
    data => data.basis.digest = data.snapshot.digest = 'conflict',
    (_, stream) => stream.emit({ type: 'invalidate', version: 2 })
  ]) {
    const stream = streams.at(-1);
    stream.emit(frame(1));
    const data = frame(1);
    mutate(data, stream);
    stream.emit(data);
    assert.equal(state().state, 'error');
    assert.equal(state().view, undefined);
    assert.ok(stream.closed);
    await client.reconnect();
  }
});

test('late events, delayed reads and responses from the previous grant cannot revive or clear a new view', async t => {
  const pending = Promise.withResolvers();
  const { client, state, streams } = harness(t, (path, init) =>
    path === 'control' && JSON.parse(init.body).action === 'seen' ? pending.promise : undefined);
  await turn();
  const [old] = streams;
  old.emit(frame(1));
  const request = client.markSeen('old');
  old.emit({ type: 'closed', reason: 'revoked' });
  assert.ok(old.closed);
  assert.equal(state().state, 'revoked');
  assert.equal(client.canRemember(), false);
  assert.equal(state().view, undefined);
  await client.control('grant');
  assert.equal(state().state, 'granted');
  await client.reconnect();
  assert.equal(state().state, 'loading');
  streams[1].emit(frame(2));
  const current = state();
  old.emit(frame(3));
  old.emit({ type: 'closed', reason: 'revoked' });
  old.onerror();
  pending.resolve(new Response(null, { status: 403 }));
  await request;
  assert.equal(state(), current);
  assert.equal(current.view.snapshot.version, 2);
  streams[1].onerror();
  assert.equal(state().state, 'error');
  assert.equal(state().view, undefined);
});

test('denial on either bootstrap request never falls back to a legacy or personal view', async t => {
  let deny = 'workspace';
  const { client, state, streams } = harness(t, path => path === deny
    ? new Response(null, { status: path === 'viewer' ? 403 : 401 }) : undefined);
  await turn();
  assert.equal(state().state, 'revoked');
  deny = 'viewer';
  await client.reconnect();
  assert.equal(state().state, 'revoked');
  assert.equal(streams.length, 0);
});

test('only first open can recognize a missing NextGen route as legacy', async t => {
  const { client, state, streams } = harness(t, () => new Response('<html>', { headers: { 'content-type': 'text/html' } }));
  await turn();
  assert.equal(state().state, 'legacy');
  await client.reconnect();
  assert.equal(state().state, 'error');
  assert.equal(streams.length, 0);
});
