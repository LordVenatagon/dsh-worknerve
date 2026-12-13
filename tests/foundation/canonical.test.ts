import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBackendSnapshot } from '@worknerve/dsh-plugin/backend';

const authority = { namespaceId: 'public-fixture', workspaceId: 'workspace-a', accessEpoch: 'epoch-1' };
const snapshot = {
  protocolVersion: '1.0.0-rc.2', ...authority, revision: 2, generatedAt: '2026-12-11T02:00:00Z',
  coverage: [], entities: [], relations: [], bindings: [], evidence: [],
  assertions: [], resolutions: [], events: [], capabilities: []
};
const invalid = { ok: false, error: { code: 'invalid-data' } };

describe('canonical snapshot ingress', () => {
  it('checks the original revision token including escaped keys and decimal exponents', () => {
    const decode = (value: string) => decodeBackendSnapshot(
      JSON.stringify(snapshot).replace('"revision":2', '"revi\\u0073ion":' + value), authority);
    for (const token of ['2.0', '4.2e1', '4200e-2', '9007199254740991']) {
      expect(decode(token)).toMatchObject({ ok: true, value: { revision: Number(token) } });
    }
    for (const token of ['42.00000000000000001', '1e-400', '9007199254740991.1', '4201e-2']) {
      expect(decode(token)).toEqual(invalid);
    }
  });
  it('binds the backend decoder to the frozen canonical revision and bytes', () => {
    const path = new URL('../../reference/S1-RC02-05/schemas/protocol.json', import.meta.url);
    const raw = readFileSync(path, 'utf8').replaceAll('\r\n', '\n');
    expect(createHash('sha256').update(raw).digest('hex'))
      .toBe('711dc82b546c6670696f68164b25fd9487cb3cef07bf2bcdac9769a428c93ea2');
    expect(decodeBackendSnapshot(JSON.stringify(snapshot), authority)).toEqual({ ok: true, value: snapshot });
  });

  it.each([
    '{', 'null', '[]',
    JSON.stringify({ ...snapshot, protocolVersion: '1.0.0' }),
    JSON.stringify({ ...snapshot, generatedAt: '2026-02-30T25:10:00Z' }),
    JSON.stringify({ ...snapshot, revision: Number.MAX_SAFE_INTEGER + 1 }),
    JSON.stringify({ ...snapshot, unexpected: 'rejected' }),
    JSON.stringify({ ...snapshot, coverage: [{}] }),
    JSON.stringify({ ...snapshot, events: undefined })
  ])('returns a stable failure for malformed or incompatible input', wire => {
    expect(decodeBackendSnapshot(wire, authority)).toEqual(invalid);
  });

  it.each([
    { ...authority, namespaceId: 'other' },
    { ...authority, workspaceId: 'workspace-b' },
    { ...authority, accessEpoch: 'epoch-2' }
  ])('refuses a shape-valid snapshot outside the trusted stream', scope => {
    expect(decodeBackendSnapshot(JSON.stringify(snapshot), scope)).toEqual({ ok: false, error: { code: 'forbidden' } });
  });
});
