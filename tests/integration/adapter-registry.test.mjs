import test from 'node:test';
import assert from 'node:assert/strict';
import { createAdapterRegistry, approvedAdapterStrategies } from '../../packages/worknerve/src/domains/adapter/registry.ts';

const definition = (sourceKind, strategy, capability) => ({
  packageId: sourceKind === 'github' ? 'public.github' : 'public.icalendar',
  packageVersion: '1', sourceKind, strategy, capabilities: [capability],
  operations: sourceKind === 'github' ? ['repository.read'] : ['calendar.read'],
  mapperVersion: '1', readOnly: true
});

const binding = (sourceKind, capability) => ({
  instanceId: sourceKind + '-instance', sourceInstanceId: sourceKind + '-account',
  scope: sourceKind === 'github' ? 'repository' : 'calendar', capability,
  stream: sourceKind === 'github' ? 'github-project' : 'business-days', cursorContractVersion: '1'
});

test('approved source strategies are explicit and have no unknown fallback', () => {
  assert.deepEqual(approvedAdapterStrategies, { github: 'github-cli', icalendar: 'ical-library' });
  const registry = createAdapterRegistry([]);
  assert.deepEqual(registry.resolve('jira', 'requirements.read'), { status: 'unsupported', reason: 'source' });
  assert.deepEqual(registry.resolve('github', 'calendar.read'), { status: 'unsupported', reason: 'capability' });
  assert.deepEqual(registry.resolve('github', 'github.read', 'ical-library'), { status: 'unsupported', reason: 'strategy' });
});

test('registry binds a stable read unit and keeps the operation key narrow', async () => {
  const calls = [];
  const github = {
    definition: definition('github', 'github-cli', 'github.read'),
    read: async request => { calls.push(request); return { ok: true }; },
    map: raw => raw.ok ? { records: 1 } : undefined
  };
  const registry = createAdapterRegistry([github]);
  const resolved = registry.resolve('github', 'github.read');
  assert.equal(resolved.status, 'ok');
  const unit = registry.bind(github, binding('github', 'github.read'));
  assert.equal(unit.sourceInstanceId, 'github-account');
  assert.equal(unit.capability, 'github.read');
  const result = await registry.read(github, binding('github', 'github.read'), 'repository.read', new AbortController().signal);
  assert.deepEqual(result, { status: 'ok', unit, strategy: 'github-cli', value: { records: 1 } });
  assert.equal(calls[0].operationKey, 'repository.read');
  assert.equal(calls[0].unit.packageId, 'public.github');
  const invalid = await registry.read(github, binding('github', 'github.read'), 'https://example.invalid', new AbortController().signal);
  assert.deepEqual(invalid, { status: 'invalid' });
  const write = await registry.read(github, binding('github', 'github.read'), 'repository.write', new AbortController().signal);
  assert.deepEqual(write, { status: 'unsupported' });
  const forged = { ...github, read: async () => ({ forged: true }) };
  assert.throws(() => registry.bind(forged, binding('github', 'github.read')), /Invalid adapter binding/);
  assert.throws(() => registry.bind(github, binding('github', 'calendar.read')), /Invalid adapter binding/);
  github.definition.packageId = 'mutated';
  github.definition.operations.push('repository.write');
  assert.equal(registry.definitions[0].packageId, 'public.github');
  assert.deepEqual(registry.resolve('github', 'github.read', 'github-cli').status, 'ok');
});

test('calendar strategy is independent and mapper failure never reaches the result', async () => {
  const calendar = {
    definition: definition('icalendar', 'ical-library', 'calendar.read'),
    read: async () => ({ days: 2 }),
    map: raw => raw.days === 2 ? ['2026-12-20', '2026-12-21'] : undefined
  };
  const registry = createAdapterRegistry([calendar]);
  const result = await registry.read(calendar, binding('icalendar', 'calendar.read'), 'calendar.read', new AbortController().signal);
  assert.equal(result.status, 'ok');
  assert.equal(result.strategy, 'ical-library');
  assert.deepEqual(result.value, ['2026-12-20', '2026-12-21']);
  assert.equal(registry.resolve('icalendar', 'calendar.read').status, 'ok');
});

test('aborted reads are cancelled and duplicate definitions are rejected', async () => {
  const entry = { definition: definition('github', 'github-cli', 'github.read'), read: async () => ({}), map: () => ({}) };
  assert.throws(() => createAdapterRegistry([entry, entry]), /Duplicate adapter definition/);
  const controller = new AbortController();
  controller.abort();
  const registry = createAdapterRegistry([entry]);
  assert.deepEqual(await registry.read(entry, binding('github', 'github.read'), 'repository.read', controller.signal),
    { status: 'cancelled' });
  assert.throws(() => createAdapterRegistry([{ ...entry, definition: { ...entry.definition, capabilities: undefined } }]),
    /Invalid adapter definition/);
});
