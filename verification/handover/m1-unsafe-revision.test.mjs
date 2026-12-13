import { strict as assert } from 'node:assert';
import test from 'node:test';
import { decodeCanonicalSnapshot } from '@worknerve/contracts/protocol';
import { decodeBackendSnapshot } from '@worknerve/dsh-plugin/backend';

const trusted = { namespaceId: 'handover', workspaceId: 'synthetic', accessEpoch: 'epoch-1' };
const snapshot = {
  ...trusted,
  protocolVersion: '1.0.0-rc.2',
  generatedAt: '2026-12-12T05:00:00Z',
  coverage: [],
  entities: [],
  relations: [],
  bindings: [],
  evidence: [],
  assertions: [],
  resolutions: [],
  events: [],
  capabilities: [],
};
const prefix = JSON.stringify(snapshot).slice(0, -1);
const outsideSafeRange = [
  prefix + ',"revision":9007199254740992}',
  prefix + ',"revision":9007199254740993}',
];

test('the backend wire entry rejects both unsafe revisions', context => {
  for (const wire of outsideSafeRange) {
    assert.deepEqual(decodeBackendSnapshot(wire, trusted), {
      ok: false,
      error: { code: 'invalid-data' },
    });

    const input = JSON.parse(wire);
    try {
      const result = decodeCanonicalSnapshot(input, trusted);
      const outcome = result.ok ? 'accepted' : 'rejected (' + result.failure + ')';
      context.diagnostic('Structure codec ' + outcome + ' parsed revision ' + input.revision);
    } catch (error) {
      context.diagnostic('Structure codec threw for parsed revision ' + input.revision + ': ' + error);
    }
  }
});
