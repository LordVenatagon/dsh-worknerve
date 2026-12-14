import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { parseDocument } from 'yaml';

const directory = fileURLToPath(new URL('../../.github/workflows/', import.meta.url));
const workflows = readdirSync(directory).filter(name => /\.ya?ml$/.test(name)).sort();
const read = name => readFileSync(join(directory, name), 'utf8');

const scopes = new Set(['actions', 'attestations', 'checks', 'contents', 'deployments', 'discussions', 'id-token',
  'issues', 'models', 'packages', 'pages', 'pull-requests', 'repository-projects', 'security-events', 'statuses']);
const allowedWrites = new Set(['pages', 'id-token']);
const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function load(name) {
  const text = read(name);
  const doc = parseDocument(text, { merge: false, uniqueKeys: true });
  assert.equal(doc.errors.length, 0, name + ': invalid YAML: ' + doc.errors.map(error => error.message).join('; '));
  let data;
  try {
    data = doc.toJS({ maxAliasCount: 0 });
  } catch (error) {
    assert.fail(name + ': YAML anchors/aliases are not allowed: ' + error.message);
  }
  assert.ok(data && typeof data === 'object' && !Array.isArray(data), name + ': workflow must be a mapping');
  assertNoMergeKeys(name, data, '');
  return { text, data };
}

function assertNoMergeKeys(name, value, path) {
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoMergeKeys(name, item, path + '/' + index));
    return;
  }
  if (!value || typeof value !== 'object') return;
  for (const [key, item] of Object.entries(value)) {
    assert.notEqual(key, '<<', name + ': YAML merge keys are not allowed at ' + path);
    assertNoMergeKeys(name, item, path + '/' + key);
  }
}

function triggers(data) {
  const on = data.on;
  if (typeof on === 'string') return [on];
  if (Array.isArray(on)) return on.map(String);
  return Object.keys(on ?? {});
}

function assertPermissions(name, where, permissions, pr) {
  assert.ok(permissions && typeof permissions === 'object' && !Array.isArray(permissions),
    name + ': ' + where + ' permissions must be a mapping');
  for (const [scope, access] of Object.entries(permissions)) {
    assert.ok(scopes.has(scope), name + ': unknown permission scope ' + scope);
    assert.ok(['read', 'none', 'write'].includes(access),
      name + ': invalid access `' + access + '` for ' + scope);
    if (access !== 'write') continue;
    assert.ok(allowedWrites.has(scope), name + ': unexpected write scope ' + scope);
    assert.equal(name, 'pages.yml', name + ': write scopes are only allowed for Pages deployment');
    assert.ok(!pr, name + ': pull request workflows must hold read-only permissions');
  }
}

function walk(value, visit) {
  if (typeof value === 'string') { visit(value); return; }
  if (Array.isArray(value)) { for (const item of value) walk(item, visit); return; }
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) { visit(key); walk(item, visit); }
  }
}

test('the workflow inventory is explicit', () => {
  assert.deepEqual(workflows, ['engineering-control.yml', 'foundation.yml', 'pages.yml']);
});

test('every workflow is valid YAML with one top-level permissions mapping', () => {
  for (const name of workflows) {
    const { data } = load(name);
    assert.ok(Object.hasOwn(data, 'permissions'), name + ': missing top-level permissions');
    assert.deepEqual(Object.keys(data.jobs ?? {}).length > 0, true, name + ': missing jobs');
    assert.ok(!triggers(data).includes('pull_request_target'), name + ': pull_request_target is forbidden');
  }
});

test('permissions stay on the read/Pages allow-list at top level and per job', () => {
  for (const name of workflows) {
    const { data } = load(name);
    const pr = triggers(data).includes('pull_request');
    assertPermissions(name, 'top-level', data.permissions, pr);
    for (const [job, definition] of Object.entries(data.jobs ?? {})) {
      assert.ok(definition && typeof definition === 'object', name + ': job ' + job + ' must be a mapping');
      if (Object.hasOwn(definition, 'permissions')) assertPermissions(name, job, definition.permissions, pr);
      if (Object.hasOwn(definition, 'steps')) {
        assert.ok(Array.isArray(definition.steps), name + ': job ' + job + ' steps must be a sequence');
      }
    }
  }
});

test('Pages deployment is the only job allowed to write', () => {
  const { data } = load('pages.yml');
  assert.deepEqual(data.permissions, {}, 'pages.yml: top-level permissions must be empty');
  const writers = Object.entries(data.jobs).filter(([, job]) => job.permissions &&
    Object.values(job.permissions).includes('write'));
  assert.deepEqual(writers.map(([job]) => job), ['deploy'], 'pages.yml: only deploy may write');
  const deploy = writers[0][1].permissions;
  assert.deepEqual(Object.entries(deploy).sort(), [['id-token', 'write'], ['pages', 'write']],
    'pages.yml: deploy writes must be exactly pages/id-token');
});

test('pull request workflows reference no secrets', () => {
  for (const name of workflows.filter(item => item !== 'pages.yml')) {
    const { data } = load(name);
    assert.ok(triggers(data).includes('pull_request'), name + ': expected a pull_request trigger');
    walk(data, value => {
      assert.ok(!/\bsecrets\b/i.test(value), name + ': any secrets reference is forbidden in pull request workflows');
    });
  }
});

test('every action is pinned to a full commit SHA and carries a reviewed version note', () => {
  for (const name of workflows) {
    const { text, data } = load(name);
    const seen = new Map();
    for (const [job, definition] of Object.entries(data.jobs)) {
      for (const [index, step] of (definition.steps ?? []).entries()) {
        if (!Object.hasOwn(step, 'uses')) continue;
        const target = step.uses;
        const where = name + ':' + job + '/' + index;
        assert.equal(typeof target, 'string', where + ': uses must be a string');
        assert.match(target, /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+@[0-9a-f]{40}$/, where + ': unpinned action ' + target);
        seen.set(target, (seen.get(target) ?? 0) + 1);
      }
      if (Object.hasOwn(definition, 'uses')) {
        const remote = definition.uses;
        const where = name + ':' + job + ': reusable workflow';
        assert.equal(typeof remote, 'string', where + ' must be a string');
        if (!remote.startsWith('./')) {
          assert.match(remote, /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/[^@]+)*\.ya?ml@[0-9a-f]{40}$/,
            where + ' must be pinned to a full commit SHA: ' + remote);
        }
      }
    }
    for (const [target, count] of seen) {
      const pattern = new RegExp('^\\s*(?:-\\s+)?uses:\\s*' + escape(target) + '\\s+#\\s*(v\\d+(?:\\.\\d+)*)\\s*$', 'gm');
      const notes = [...text.matchAll(pattern)];
      assert.equal(notes.length, count, name + ': each pinned action needs one reviewed `uses:` line with a vX note');
    }
  }
});

test('checkouts never persist credentials into the workspace', () => {
  for (const name of workflows) {
    const { data } = load(name);
    for (const [job, definition] of Object.entries(data.jobs)) {
      for (const [index, step] of (definition.steps ?? []).entries()) {
        if (typeof step.uses !== 'string' || !step.uses.startsWith('actions/checkout@')) continue;
        const where = name + ':' + job + '/' + index;
        assert.equal(step.with?.['persist-credentials'], false, where + ': checkout must set persist-credentials: false');
      }
    }
  }
});

test('CI installs from the reviewed lockfile without resolution drift', () => {
  const { data } = load('foundation.yml');
  let frozen = false;
  walk(data, value => {
    assert.ok(!value.includes('--no-frozen-lockfile'), 'foundation.yml: unlocked install is forbidden');
    if (/pnpm install --frozen-lockfile\b/.test(value)) frozen = true;
  });
  assert.ok(frozen, 'foundation.yml: expected pnpm install --frozen-lockfile');
  for (const name of workflows.filter(item => item !== 'foundation.yml')) {
    walk(load(name).data, value => {
      assert.ok(!value.includes('--no-frozen-lockfile'), name + ': unlocked install is forbidden');
    });
  }
});
