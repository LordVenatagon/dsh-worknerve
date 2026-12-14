import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const directory = fileURLToPath(new URL('../../.github/workflows/', import.meta.url));
const workflows = readdirSync(directory).filter(name => /\.ya?ml$/.test(name)).sort();
const read = name => readFileSync(join(directory, name), 'utf8');
const lines = name => read(name).split(/\r?\n/);
const stripInline = line => line.replace(/\s+#.*$/, '');
const indentOf = line => line.search(/\S/);

// The gate accepts only the reviewed canonical workflow form. Any new YAML shape
// (flow mappings, quoted keys, spacing variants) must update this guard instead of
// silently slipping past it.
const usesIntent = /^\s*(?:-\s+)?["']?uses["']?\s*:/;
const canonicalUses = /^(\s*)(?:-\s+)?uses:\s*(\S+)\s+#\s*(v\d+(?:\.\d+)*)\s*$/;
const permissionsIntent = /^\s*(?:-\s+)?["']?permissions["']?\s*:\s*(.*)$/;
const canonicalEntry = /^([a-z][a-z-]*)\s*:\s*(read|none|write|write-all)$/;

function canonicalUseLines(name) {
  const found = [];
  lines(name).forEach((line, index) => {
    if (/^\s*#/.test(line) || !usesIntent.test(line)) return;
    const match = line.match(canonicalUses);
    assert.ok(match, name + ':' + (index + 1) + ': uses must be `uses: owner/action@40hex # vX`: ' + line.trim());
    found.push({ index, indent: match[1].length, target: match[2] });
  });
  return found;
}

test('the workflow inventory is explicit', () => {
  assert.deepEqual(workflows, ['engineering-control.yml', 'foundation.yml', 'pages.yml']);
});

test('every workflow declares permissions and never requests write-all', () => {
  for (const name of workflows) {
    assert.ok(lines(name).some(line => /^\s*(?:-\s+)?permissions:/.test(line)), name + ': missing permissions block');
    assert.ok(!/write-all/i.test(read(name)), name + ': write-all is forbidden');
    assert.ok(!/pull_request_target/i.test(read(name)), name + ': pull_request_target is forbidden');
  }
});

test('permissions stay canonical, block-form and on the read/Pages allow-list', () => {
  const allowedWrites = new Set(['pages', 'id-token']);
  for (const name of workflows) {
    const body = lines(name);
    for (let index = 0; index < body.length; index++) {
      const line = body[index];
      if (/^\s*#/.test(line)) continue;
      const intent = line.match(permissionsIntent);
      if (!intent) continue;
      assert.match(line, /^\s*(?:-\s+)?permissions:/, name + ':' + (index + 1) + ': non-canonical permissions key');
      const value = stripInline(intent[1]).trim();
      assert.ok(value === '' || value === '{}',
        name + ':' + (index + 1) + ': permissions must be a block or {}: ' + line.trim());
      if (value === '{}') continue;
      const indent = indentOf(line);
      for (let cursor = index + 1; cursor < body.length; cursor++) {
        const entryLine = body[cursor];
        if (entryLine.trim() === '') continue;
        if (indentOf(entryLine) <= indent) break;
        const entry = stripInline(entryLine).trim().match(canonicalEntry);
        assert.ok(entry, name + ':' + (cursor + 1) + ': unparseable permission entry: ' + entryLine.trim());
        const [, scope, access] = entry;
        assert.notEqual(access, 'write-all', name + ': write-all is forbidden');
        if (access !== 'write') continue;
        assert.ok(allowedWrites.has(scope), name + ': unexpected write scope ' + scope);
        assert.equal(name, 'pages.yml', name + ': write scopes are only allowed for Pages deployment');
      }
    }
  }
});

test('pull request workflows hold only read permissions and reference no secrets', () => {
  for (const name of workflows.filter(item => item !== 'pages.yml')) {
    const text = read(name);
    assert.match(text, /^ {2}pull_request:/m, name + ': expected a pull_request trigger');
    assert.ok(!/\bsecrets\b/i.test(text), name + ': any secrets reference is forbidden in pull request workflows');
    const body = lines(name);
    const start = body.findIndex(line => /^permissions:/.test(line));
    assert.ok(start >= 0);
    for (let cursor = start + 1; cursor < body.length && /^\s+\S/.test(body[cursor]); cursor++) {
      const entry = stripInline(body[cursor]).trim().match(/^([a-z][a-z-]*)\s*:\s*(read|none)$/);
      assert.ok(entry, name + ': non-read permission ' + body[cursor].trim());
    }
  }
});

test('every action is pinned to a full commit SHA with a reviewed version note', () => {
  for (const name of workflows) {
    for (const use of canonicalUseLines(name)) {
      assert.match(use.target, /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+@[0-9a-f]{40}$/, name + ': unpinned action ' + use.target);
    }
  }
});

test('checkouts never persist credentials into the workspace', () => {
  for (const name of workflows) {
    const body = lines(name);
    for (const use of canonicalUseLines(name).filter(item => item.target.startsWith('actions/checkout@'))) {
      const block = [];
      for (let cursor = use.index + 1; cursor < body.length; cursor++) {
        const line = body[cursor];
        if (line.trim() === '') continue;
        const level = indentOf(line);
        if (level < use.indent || (level === use.indent && /^-/.test(line.trim()))) break;
        block.push(stripInline(line));
      }
      const credentials = block.filter(line => /^\s*persist-credentials\s*:/.test(line));
      assert.equal(credentials.length, 1, name + ': checkout must set persist-credentials exactly once');
      assert.match(credentials[0], /^\s*persist-credentials: false\s*$/, name + ': checkout must not persist credentials');
    }
  }
});

test('CI installs from the reviewed lockfile without resolution drift', () => {
  assert.match(read('foundation.yml'), /pnpm install --frozen-lockfile\b/);
  for (const name of workflows) {
    assert.ok(!/--no-frozen-lockfile/.test(read(name)), name + ': unlocked install is forbidden');
  }
});
