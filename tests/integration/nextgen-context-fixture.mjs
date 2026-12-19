import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNextGenWorkspaceRuntime } from '@worknerve/dsh-plugin/backend';

export async function setup(t, data, extras = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'worknerve-context-'));
  const options = { databasePath: join(dir, 'context.sqlite'), ...extras };
  let runtime = createNextGenWorkspaceRuntime(options);
  t.after(() => { runtime.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 4 }); });
  const baseline = await runtime.ingest(data);
  assert.equal(baseline.status, 'ok', JSON.stringify(baseline.errors));
  return {
    get rt() { return runtime; },
    restart() { runtime.close(); runtime = createNextGenWorkspaceRuntime(options); },
    branch(requirementId) { return runtime.query('A', { kind: 'requirement', requirementId }); },
    all() { return runtime.query('A', { kind: 'workspace' }).snapshot; }
  };
}
