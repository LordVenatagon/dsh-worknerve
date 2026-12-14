import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const directory = fileURLToPath(new URL('../../.github/workflows/', import.meta.url));
const workflows = readdirSync(directory).filter(name => /\.ya?ml$/.test(name)).sort();
const read = name => readFileSync(join(directory, name), 'utf8');
const lines = name => read(name).split(/\r?\n/);
const stripComment = line => line.replace(/#.*$/, '');

function indentation(line) {
  return line.search(/\S/);
}

function stepBlock(lines, index) {
  const indent = indentation(lines[index]);
  const block = [];
  for (let cursor = index + 1; cursor < lines.length; cursor++) {
    const line = lines[cursor];
    if (line.trim() === '') { block.push(line); continue; }
    const level = indentation(line);
    if (level < indent || (level === indent && /^-/.test(line.trim()))) break;
    block.push(stripComment(line));
  }
  return block.join('\n');
}

test('the workflow inventory is explicit', () => {
  assert.deepEqual(workflows, ['engineering-control.yml', 'foundation.yml', 'pages.yml']);
});

test('every workflow declares least-privilege permissions and never requests write-all', () => {
  for (const name of workflows) {
    const text = read(name);
    assert.ok(lines(name).some(line => /^permissions:/.test(line)), name + ': missing top-level permissions');
    assert.ok(!/permissions:\s*write-all/.test(text), name + ': write-all is forbidden');
    assert.ok(!/^\s*contents:\s*write\b/m.test(lines(name).map(stripComment).join('\n')), name + ': contents: write is forbidden');
    assert.ok(!/pull_request_target/.test(text), name + ': pull_request_target is forbidden');
  }
});

test('pull request workflows hold only read permissions and reference no secrets', () => {
  for (const name of workflows.filter(name => name !== 'pages.yml')) {
    const text = read(name);
    assert.match(text, /^ {2}pull_request:/m, name + ': expected a pull_request trigger');
    assert.ok(!/\bsecrets\b/.test(text), name + ': any secrets reference is forbidden in pull request workflows');
    const body = lines(name);
    const start = body.findIndex(line => /^permissions:/.test(line));
    for (let cursor = start + 1; cursor < body.length && /^\s+\S/.test(body[cursor]); cursor++) {
      assert.match(stripComment(body[cursor]), /^\s+[a-z][a-z-]*:\s+(read|none)\s*$/,
        name + ': non-read permission ' + body[cursor].trim());
    }
  }
});

test('write scopes stay on the Pages deployment allow-list', () => {
  const allowed = new Set(['pages', 'id-token']);
  for (const name of workflows) {
    for (const line of lines(name).filter(line => !/^\s*#/.test(line))) {
      const match = line.match(/^\s*([a-z][a-z-]*):\s*(\S+)\s*$/);
      if (!match) continue;
      const [, scope, value] = match;
      assert.notEqual(value, 'write-all', name + ': write-all is forbidden');
      if (value !== 'write') continue;
      assert.ok(allowed.has(scope), name + ': unexpected write scope ' + scope);
      assert.equal(name, 'pages.yml', name + ': write scopes are only allowed for Pages deployment');
    }
  }
});

test('every action is pinned to a full commit SHA with a reviewed version note', () => {
  for (const name of workflows) {
    lines(name).forEach((line, index) => {
      if (/^\s*#/.test(line) || !/uses:/.test(line)) return;
      const match = line.match(/^\s*(?:-\s*)?uses:\s*(\S+)(?:\s+#\s*(\S+))?\s*$/);
      assert.ok(match, name + ':' + (index + 1) + ': unparseable uses line: ' + line.trim());
      const [, target, note] = match;
      assert.match(target, /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+@[0-9a-f]{40}$/, name + ': unpinned action ' + target);
      assert.match(note ?? '', /^v\d+(?:\.\d+)*$/, name + ': missing or unreviewed version note for ' + target);
    });
  }
});

test('checkouts never persist credentials into the workspace', () => {
  for (const name of workflows) {
    const body = lines(name);
    body.forEach((line, index) => {
      if (!/uses:\s*actions\/checkout@/.test(line)) return;
      const block = stepBlock(body, index);
      assert.match(block, /^\s*persist-credentials:\s*false\s*$/m, name + ': checkout must not persist credentials');
      assert.ok(!/persist-credentials:\s*true/.test(block), name + ': persisted credentials are forbidden');
    });
  }
});

test('CI installs from the reviewed lockfile without resolution drift', () => {
  assert.match(read('foundation.yml'), /pnpm install --frozen-lockfile\b/);
  for (const name of workflows) {
    assert.ok(!/--no-frozen-lockfile/.test(read(name)), name + ': unlocked install is forbidden');
  }
});
