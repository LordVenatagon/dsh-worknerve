import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const directory = fileURLToPath(new URL('../../.github/workflows/', import.meta.url));
const workflows = readdirSync(directory).filter(name => /\.ya?ml$/.test(name)).sort();
const read = name => readFileSync(join(directory, name), 'utf8');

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
    block.push(line);
  }
  return block.join('\n');
}

test('the workflow inventory is explicit', () => {
  assert.deepEqual(workflows, ['engineering-control.yml', 'foundation.yml', 'pages.yml']);
});

test('every workflow declares least-privilege permissions and never requests write-all', () => {
  for (const name of workflows) {
    const text = read(name);
    const lines = text.split(/\r?\n/);
    assert.ok(lines.some(line => /^permissions:/.test(line)), name + ': missing top-level permissions');
    assert.ok(!/permissions:\s*write-all/.test(text), name + ': write-all is forbidden');
    assert.ok(!/^\s*contents:\s*write\b/m.test(text), name + ': contents: write is forbidden');
    assert.ok(!/pull_request_target/.test(text), name + ': pull_request_target is forbidden');
  }
});

test('pull request workflows hold only read permissions and reference no secrets', () => {
  for (const name of workflows.filter(name => name !== 'pages.yml')) {
    const text = read(name);
    assert.match(text, /^ {2}pull_request:/m, name + ': expected a pull_request trigger');
    assert.ok(!/secrets\./.test(text), name + ': secrets are forbidden in pull request workflows');
    const lines = text.split(/\r?\n/);
    const start = lines.findIndex(line => /^permissions:/.test(line));
    for (let cursor = start + 1; cursor < lines.length && /^\s+\S/.test(lines[cursor]); cursor++) {
      assert.match(lines[cursor], /^\s+[a-z][a-z-]*:\s+(read|none)\s*$/, name + ': non-read permission ' + lines[cursor].trim());
    }
  }
});

test('every action is pinned to a full commit SHA with a reviewed version note', () => {
  for (const name of workflows) {
    for (const line of read(name).split(/\r?\n/)) {
      const match = line.match(/^\s*(?:-\s*)?uses:\s*(\S+)(?:\s+#\s*(\S+))?\s*$/);
      if (!match) continue;
      const [, target, note] = match;
      assert.match(target, /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+@[0-9a-f]{40}$/, name + ': unpinned action ' + target);
      assert.match(note ?? '', /^v\d/, name + ': missing version note for ' + target);
    }
  }
});

test('checkouts never persist credentials into the workspace', () => {
  for (const name of workflows) {
    const lines = read(name).split(/\r?\n/);
    lines.forEach((line, index) => {
      if (!/uses:\s*actions\/checkout@/.test(line)) return;
      assert.match(stepBlock(lines, index), /persist-credentials:\s*false/, name + ': checkout must not persist credentials');
    });
  }
});

test('CI installs from the reviewed lockfile without resolution drift', () => {
  assert.match(read('foundation.yml'), /pnpm install --frozen-lockfile\b/);
  for (const name of workflows) {
    assert.ok(!/--no-frozen-lockfile/.test(read(name)), name + ': unlocked install is forbidden');
  }
});
