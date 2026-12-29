import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = fileURLToPath(new URL('../../', import.meta.url));
const checker = join(root, 'scripts', 'check-architecture.mjs');

function scratchWorkspace(t) {
  const temp = realpathSync.native(tmpdir());
  const workspace = realpathSync.native(mkdtempSync(join(temp, 'worknerve-architecture-')));
  assert.equal(dirname(workspace), temp);
  t.after(() => rmSync(workspace, { recursive: true, force: true }));
  for (const pkg of ['contracts', 'presentation', 'worknerve', 'dsh-plugin']) {
    const relative = join('packages', pkg);
    mkdirSync(join(workspace, relative), { recursive: true });
    cpSync(join(root, relative, 'src'), join(workspace, relative, 'src'), { recursive: true });
    cpSync(join(root, relative, 'package.json'), join(workspace, relative, 'package.json'));
  }
  mkdirSync(join(workspace, 'scripts'), { recursive: true });
  const policyPath = 'scripts/architecture-inputs.json';
  cpSync(join(root, policyPath), join(workspace, policyPath));
  const rules = JSON.parse(readFileSync(join(root, policyPath), 'utf8'));
  const copied = new Map();
  for (const rule of Object.values(rules)) {
    for (const asset of Object.keys(rule.assets)) {
      const target = resolve(workspace, 'packages', dirname(rule.source), asset);
      mkdirSync(dirname(target), { recursive: true });
      cpSync(resolve(root, 'packages', dirname(rule.source), asset), target);
    }
    const entry = createRequire(join(root, 'packages', rule.source));
    const pending = [...new Set(Object.values(rule.runtimeImports))].map(name => ({ lookup: entry, name, optional: false }));
    for (const { lookup, name, optional } of pending) {
      let file;
      try { file = realpathSync.native(lookup.resolve(name + '/package.json')); } catch (error) {
        if (optional && error.code === 'MODULE_NOT_FOUND') continue;
        throw error;
      }
      if (copied.has(name)) {
        assert.equal(copied.get(name), file, 'scratch test workspace requires a single instance per vendor');
        continue;
      }
      copied.set(name, file);
      const target = join(workspace, 'node_modules', name);
      const source = dirname(file);
      mkdirSync(dirname(target), { recursive: true });
      cpSync(source, target, { recursive: true, filter: path => path !== join(source, 'node_modules') });
      const info = JSON.parse(readFileSync(file, 'utf8'));
      for (const dep of Object.keys({ ...info.dependencies, ...info.peerDependencies, ...info.optionalDependencies })) {
        pending.push({ lookup: createRequire(file), name: dep, optional:
          Object.hasOwn(info.optionalDependencies ?? {}, dep) || info.peerDependenciesMeta?.[dep]?.optional === true });
      }
    }
  }
  const scoped = join(workspace, 'node_modules', '@worknerve');
  mkdirSync(scoped, { recursive: true });
  symlinkSync(join(workspace, 'packages/contracts'), join(scoped, 'contracts'), 'junction');
  return workspace;
}

function rejects(command, args, cwd, pattern) {
  const result = spawnSync(process.execPath, [command, ...args], { cwd, encoding: 'utf8', windowsHide: true });
  if (result.error) throw result.error;
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout + result.stderr, pattern);
}

test('shared fixture, schema, catalog and lock changes reach all four build targets', () => {
  const nx = join(root, 'node_modules/nx');
  const cli = join(nx, JSON.parse(readFileSync(join(nx, 'package.json'), 'utf8')).bin.nx);
  for (const file of ['tests/fixtures/requirements.mjs', 'reference/S1-RC02-05/schemas/protocol.json',
    'pnpm-workspace.yaml', 'pnpm-lock.yaml', 'tsconfig.json']) {
    const result = spawnSync(process.execPath, [cli, 'show', 'projects', '--affected', '--files=' + file, '--json'],
      { cwd: root, encoding: 'utf8', windowsHide: true });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).sort(),
      ['@worknerve/contracts', '@worknerve/core', '@worknerve/dsh-plugin', '@worknerve/presentation'], file);
  }
});

const sourceCases = [
  ['undeclared package import', 'presentation/src/bad.ts',
    "import 'ajv';", /Forbidden or unresolved import.*ajv/],
  ['calendar parser from browser', 'dsh-plugin/src/client/bad.ts',
    "import ICAL from 'ical.js';", /Forbidden or unresolved import.*ical\.js/],
  ['client side-effect import', 'dsh-plugin/src/client/bad.ts',
    "import '@worknerve/core/structure';", /Forbidden or unresolved import.*core\/structure/],
  ['backend private store read', 'dsh-plugin/src/backend/bad.ts',
    "import '../../../worknerve/src/infrastructure/index.ts';", /Forbidden or unresolved import.*infrastructure/],
  ['pure domain I/O import', 'worknerve/src/domains/context/bad.ts',
    "import 'node:fs';", /Forbidden or unresolved import.*node:fs/],
  ['SQLite import outside its infrastructure owner', 'worknerve/src/runtime/bad.ts',
    "import 'node:sqlite';", /Forbidden or unresolved import.*node:sqlite/],
  ['pure domain Effect import', 'worknerve/src/domains/context/bad.ts',
    "import type { Effect } from 'effect';", /Forbidden or unresolved import.*effect/],
  ['client barrel re-export', 'dsh-plugin/src/client/bad.ts',
    "export * from '../backend/index.ts';", /Forbidden or unresolved import.*backend/],
  ['type alias to a private path', 'dsh-plugin/src/client/bad.ts',
    "export type Alias = typeof import('#server/private');", /Forbidden or unresolved import.*#server/],
  ['dynamic import', 'dsh-plugin/src/client/bad.ts',
    "const spec = '../backend/index.ts'; void import(spec);", /Dynamic or CommonJS loading/],
  ['independent test oracle import', 'worknerve/src/capabilities/bad.ts',
    "export * from '../../../../tests/fixtures/requirements.mjs';", /Forbidden or unresolved import.*tests\/fixtures/],
  ['cross-domain import', 'worknerve/src/domains/context/bad.ts',
    "export { owner } from '../binding/index.ts';", /Forbidden or unresolved import.*binding/]
];

// Only these single-file probes share a fixture. Keep each checker in its own
// process and remove the injected file before the next probe, even on failure.
test('source checker probes', async t => {
  const workspace = scratchWorkspace(t);
  for (const [label, file, code, pattern] of sourceCases) {
    await t.test('source checker rejects ' + label, () => {
      const path = join(workspace, 'packages', file);
      writeFileSync(path, code, { flag: 'wx' });
      try {
        rejects(checker, [workspace, '--source-only'], workspace, pattern);
      } finally {
        rmSync(path);
      }
    });
  }
});

test('bundle checker independently rejects a reachable backend input in the client bundle', t => {
  const workspace = scratchWorkspace(t);
  writeFileSync(join(workspace, 'packages/dsh-plugin/src/backend/index.ts'), 'export const marker = "backend";');
  writeFileSync(join(workspace, 'packages/dsh-plugin/src/client/index.ts'), 'export { marker } from "../backend/index.ts";');
  rejects(checker, [workspace, '--bundle-only'], workspace, /^Error: Forbidden bundle runtime entry in dsh-plugin\.\/client: dsh-plugin\/src\/backend\/index\.ts/m);
});

test('package checker rejects an extra core export for an internal owner', t => {
  const workspace = scratchWorkspace(t);
  const path = join(workspace, 'packages/worknerve/package.json');
  const manifest = JSON.parse(readFileSync(path, 'utf8'));
  manifest.exports['./data-owner'] = {
    types: './src/kernels/data/index.ts',
    'worknerve-source': './src/kernels/data/index.ts',
    default: './dist/data-owner.js'
  };
  writeFileSync(path, JSON.stringify(manifest));
  writeFileSync(join(workspace, 'packages/dsh-plugin/src/backend/index.ts'),
    'export { owner } from "@worknerve/core/data-owner";');
  rejects(checker, [workspace], workspace, /Core must expose only the structure entry/);
});

test('package checker rejects a structure export repointed at an internal owner', t => {
  const workspace = scratchWorkspace(t);
  const path = join(workspace, 'packages/worknerve/package.json');
  const manifest = JSON.parse(readFileSync(path, 'utf8'));
  const entry = manifest.exports['./structure'];
  entry.types = './src/kernels/data/index.ts';
  entry['worknerve-source'] = entry.types;
  writeFileSync(path, JSON.stringify(manifest));
  rejects(checker, [workspace], workspace, /Core structure export must point to its public entry/);
});

test('bundle checker rejects a direct backend edge to an internal core module', t => {
  const workspace = scratchWorkspace(t);
  const data = join(workspace, 'packages/worknerve/src/kernels/data/index.ts');
  writeFileSync(data, readFileSync(data, 'utf8') + '\nexport const marker = "data";');
  writeFileSync(join(workspace, 'packages/dsh-plugin/src/backend/index.ts'),
    'export { marker } from "../../../worknerve/src/kernels/data/index.ts";');
  writeFileSync(join(workspace, 'packages/dsh-plugin/src/client/index.ts'), 'export const marker = "client";');
  rejects(checker, [workspace, '--bundle-only'], workspace,
    /Forbidden bundle dependency: dsh-plugin\/src\/backend\/index\.ts -> .*kernels\/data/);
});

test('core source and bundle reject an internal owner re-exported through composition', t => {
  const workspace = scratchWorkspace(t);
  const composition = join(workspace, 'packages/worknerve/src/composition/index.ts');
  writeFileSync(composition, readFileSync(composition, 'utf8') +
    '\nexport { owner as dataOwner } from "../kernels/data/index.ts";');
  const entry = join(workspace, 'packages/worknerve/src/index.ts');
  writeFileSync(entry, readFileSync(entry, 'utf8') +
    '\nexport { dataOwner as status } from "./composition/index.ts";');
  writeFileSync(join(workspace, 'packages/dsh-plugin/src/backend/index.ts'), 'export const marker = "backend";');
  writeFileSync(join(workspace, 'packages/dsh-plugin/src/client/index.ts'), 'export const marker = "client";');

  rejects(checker, [workspace, '--source-only'], workspace, /Unapproved core source export/);
  rejects(checker, [workspace, '--bundle-only'], workspace, /Unapproved core bundle export/);
});

test('workspace boundary rejects a production dependency on a build tool', t => {
  const workspace = scratchWorkspace(t);
  const path = join(workspace, 'packages/worknerve/package.json');
  const manifest = JSON.parse(readFileSync(path, 'utf8'));
  manifest.dependencies.esbuild = 'catalog:';
  writeFileSync(path, JSON.stringify(manifest));
  rejects(checker, [workspace, '--source-only'], workspace, /Forbidden production dependency.*esbuild/);
});

test('Syncpack rejects a literal dependency version even when it matches the catalog', t => {
  const workspace = scratchWorkspace(t);
  for (const file of ['.syncpackrc.json', 'pnpm-workspace.yaml']) {
    cpSync(join(root, file), join(workspace, file));
  }
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  manifest.devDependencies.typescript = '6.0.3';
  writeFileSync(join(workspace, 'package.json'), JSON.stringify(manifest));
  const syncpack = fileURLToPath(import.meta.resolve('syncpack/package.json'));
  const { bin } = JSON.parse(readFileSync(syncpack, 'utf8'));
  rejects(join(dirname(syncpack), bin.syncpack),
    ['lint', '--config', '.syncpackrc.json'], workspace, /typescript.*6\.0\.3|catalog:.*typescript/s);
});

test('runtime ownership rejects direct library imports from a different source in the same package', t => {
  const workspace = scratchWorkspace(t);
  writeFileSync(join(workspace, 'packages/contracts/src/wrong-owner.ts'),
    "import Ajv from 'ajv/dist/2020.js'; export const validator = Ajv;");
  rejects(checker, [workspace, '--source-only'], workspace, /Forbidden or unresolved import.*wrong-owner.*ajv/);
});

test('the browser cannot import an admitted server codec or include its vendors in the bundle', t => {
  const workspace = scratchWorkspace(t);
  writeFileSync(join(workspace, 'packages/dsh-plugin/src/client/index.ts'),
    "export { decodeCanonicalSnapshot } from '@worknerve/contracts/protocol';");
  rejects(checker, [workspace, '--source-only'], workspace, /Forbidden or unresolved import.*contracts\/protocol/);

  // Test the bundle graph independently of package resolution and source scanning.
  writeFileSync(join(workspace, 'packages/dsh-plugin/src/backend/index.ts'), 'export const marker = "backend";');
  writeFileSync(join(workspace, 'packages/dsh-plugin/src/client/index.ts'),
    "export { decodeCanonicalSnapshot } from '../../../contracts/src/protocol.ts';");
  rejects(checker, [workspace, '--bundle-only'], workspace, /^Error: Forbidden bundle (runtime entry|input|dependency).*dsh-plugin.*client.*(?:protocol|ajv)/m);
});

test('the shared contract asset must retain its admitted bytes', t => {
  const workspace = scratchWorkspace(t);
  const path = join(workspace, 'reference/S1-RC02-05/schemas/protocol.json');
  writeFileSync(path, readFileSync(path, 'utf8') + '\n');
  rejects(checker, [workspace, '--source-only'], workspace, /Unapproved build asset/);
});

test('runtime category must match the build entry environment', t => {
  const workspace = scratchWorkspace(t);
  const path = join(workspace, 'scripts/architecture-inputs.json');
  const rules = JSON.parse(readFileSync(path, 'utf8'));
  rules['contracts/./protocol'].category = 'browser-runtime';
  writeFileSync(path, JSON.stringify(rules));
  rejects(checker, [workspace, '--source-only'], workspace, /Invalid runtime input policy.*contracts\/protocol/);
});

test('an ordinary Node entry can consume the public codec without declaring its vendor dependencies', t => {
  const workspace = scratchWorkspace(t);
  const scoped = join(workspace, 'packages/dsh-plugin/node_modules/@worknerve');
  mkdirSync(scoped, { recursive: true });
  symlinkSync(join(workspace, 'packages/contracts'), join(scoped, 'contracts'), 'junction');
  writeFileSync(join(workspace, 'packages/dsh-plugin/src/backend/index.ts'),
    "export { decodeCanonicalSnapshot } from '@worknerve/contracts/protocol';");
  writeFileSync(join(workspace, 'packages/dsh-plugin/src/client/index.ts'), 'export const marker = "client";');
  const result = spawnSync(process.execPath, [checker, workspace], { cwd: workspace, encoding: 'utf8', windowsHide: true });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /dsh-plugin\/backend bundle: /);
});

test('the bundle check detects a codec that no longer loads the canonical asset', t => {
  const workspace = scratchWorkspace(t);
  writeFileSync(join(workspace, 'packages/contracts/src/protocol.ts'), 'export const decodeCanonicalSnapshot = () => true;');
  rejects(checker, [workspace, '--bundle-only'], workspace, /Missing required bundle asset.*protocol/);
});
