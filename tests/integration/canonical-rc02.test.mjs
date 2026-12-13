import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { decodeCanonicalSnapshot } from '../../packages/contracts/dist/protocol.js';

const reference = new URL('../../reference/S1-RC02-05/', import.meta.url);
const schema = readFileSync(new URL('schemas/protocol.json', reference));
const fixture = JSON.parse(readFileSync(new URL('fixtures/default.json', reference)));
const scope = Object.freeze({
  namespaceId: fixture.namespaceId,
  workspaceId: fixture.workspaceId,
  accessEpoch: 'fixture-only',
});

test('rc.2 codec compiles the frozen authority and validates its original fixture without coercion', () => {
  assert.equal(createHash('sha256').update(schema).digest('hex'),
    '711dc82b546c6670696f68164b25fd9487cb3cef07bf2bcdac9769a428c93ea2');
  const expectedEpoch = 'fixture-only';
  assert.equal(fixture.accessEpoch, expectedEpoch);
  const before = structuredClone(fixture);
  const result = decodeCanonicalSnapshot(fixture, scope);
  assert.deepEqual(result, { ok: true, value: before });
  assert.deepEqual(fixture, before);
});

test('rc.2 codec rejects revision coercion, unknown keys, invalid timestamps, wrong version and missing epoch', () => {
  for (const input of [
    { ...fixture, revision: String(fixture.revision) },
    { ...fixture, revision: Number.MAX_SAFE_INTEGER + 1 },
    { ...fixture, unexpected: 'not part of rc.2' },
    { ...fixture, generatedAt: '2026-02-30T01:00:00Z' },
    { ...fixture, protocolVersion: '1.0.0' },
    { ...fixture, accessEpoch: undefined },
  ]) {
    assert.deepEqual(decodeCanonicalSnapshot(input, scope), { ok: false, failure: 'invalid-envelope' });
  }
});

test('a structurally valid snapshot is rejected for a missing or mismatched trusted epoch', () => {
  assert.equal(decodeCanonicalSnapshot(fixture, scope).ok, true);
  for (const expected of [
    undefined,
    { ...scope, accessEpoch: '' },
    { ...scope, accessEpoch: 'other-epoch' },
    { ...scope, workspaceId: 'other-workspace' },
    { ...scope, namespaceId: 'other-namespace' },
  ]) {
    assert.deepEqual(decodeCanonicalSnapshot(fixture, expected), { ok: false, failure: 'scope-mismatch' });
  }
});
