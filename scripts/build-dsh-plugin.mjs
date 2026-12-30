import { copyFile, cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

// Build the formal DSH-loadable packages (ADR-0008 v2):
// 1) `dist/dsh` (@worknerve/dsh-plugin): lean everyday Workbench & Member runtime
//    targeting Node 24.22.3 + DSH host React 19.3.1 singleton (`jsx: automatic`).
// 2) `dist/dsh-workshop` (@worknerve/dsh-workshop-plugin): standalone headless
//    Adapter Workshop plugin.
// Obsolete `dist/workshop` and `dist/enterprise-workshop` bundles are retired.

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const plugin = resolve(root, 'packages/dsh-plugin');
const out = resolve(plugin, 'dist/dsh');

// Clean retired obsolete bundle directories if present on disk.
await rm(resolve(plugin, 'dist/workshop'), { recursive: true, force: true });
await rm(resolve(plugin, 'dist/enterprise-workshop'), { recursive: true, force: true });

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

const DSH_HOST_REACT_EXTERNALS = [
  'react',
  'react-dom',
  'react-dom/client',
  'react/jsx-runtime'
];

const host = await build({
  absWorkingDir: plugin,
  entryPoints: ['src/backend/dsh-unified-host.ts'],
  outfile: resolve(out, 'host.js'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  conditions: ['worknerve-source'],
  external: ['node:*'],
  metafile: true,
  write: true
});

const client = await build({
  absWorkingDir: plugin,
  entryPoints: ['src/client/workbench.ts'],
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: 'es2022',
  jsx: 'automatic',
  jsxDev: false,
  conditions: ['worknerve-source'],
  external: DSH_HOST_REACT_EXTERNALS,
  write: false,
  metafile: true
});

const start =
  'window.__ModuleLoader__.load({ id: "@worknerve/dsh-plugin", factory(require) {\n' +
  'const React = require("react");\n' +
  'const module = { exports: {} };\n' +
  'const exports = module.exports;\n';
const end =
  '\nconst plugin = module.exports.createWorkbenchPlugin(React);\n' +
  'module.exports = plugin;\n' +
  'return module.exports;\n}});\n';
const clientCode = start + client.outputFiles[0].text + end;
await writeFile(resolve(out, 'client.js'), clientCode);

await writeFile(resolve(out, 'package.json'), JSON.stringify({
  name: '@worknerve/dsh-plugin',
  version: '0.1.0',
  description: 'DSH WorkNerve 工作台底座（需求动态业务地图、对话右侧需求简要、会话自动业务上下文注入、个人数据源凭据与企业 Adapter 运行时）',
  license: 'Apache-2.0',
  private: true,
  type: 'module',
  main: './host.js',
  exports: {
    '.': './host.js',
    './client': './client.js',
    './package.json': './package.json'
  },
  dsh: {
    bundle: { patch: './cordis.patch.yml' },
    client: { platform: 'web', inject: [] }
  }
}, null, 2) + '\n');

await writeFile(resolve(out, 'cordis.patch.yml'), [
  '# WorkNerve Workbench Core bundle patch (lean everyday runtime; workshop is a separate plugin)',
  '- insert:',
  '    - id: worknerve-workbench',
  '      name: "@worknerve/dsh-plugin"',
  '      config:',
  '        mode: enterprise-nextgen',
  '        role: workbench',
  '        llmMode: live'
].join('\n') + '\n');

const ical = resolve(plugin, 'node_modules/ical.js');
await copyFile(resolve(ical, 'LICENSE'), resolve(out, 'LICENSE-ical.js'));
await writeFile(resolve(out, 'NOTICE-ical.js.md'), [
  'ical.js · MPL-2.0 · Portions Copyright (C) Philipp Kewisch',
  '[Source distribution](https://registry.npmjs.org/ical.js/-/ical.js-2.2.1.tgz) · [License](LICENSE-ical.js)', ''
].join('\n'));

const hostOutputMeta = Object.values(host.metafile.outputs)[0];
const clientInputs = Object.keys(client.metafile.inputs);
await writeFile(resolve(out, 'graph.json'), JSON.stringify({
  host: Object.keys(host.metafile.inputs).length,
  client: clientInputs.length,
  hostBytes: hostOutputMeta?.bytes ?? 0,
  clientBytes: Buffer.byteLength(clientCode, 'utf8'),
  hostInputs: Object.keys(host.metafile.inputs),
  clientInputs
}, null, 2) + '\n');

// Standalone WorkNerve Enterprise Workshop DSH Plugin (`@worknerve/dsh-workshop-plugin`).
const workshopPluginOut = resolve(plugin, 'dist/dsh-workshop');
await rm(workshopPluginOut, { recursive: true, force: true });
await mkdir(workshopPluginOut, { recursive: true });

await build({
  absWorkingDir: plugin,
  entryPoints: ['src/backend/dsh-workshop-plugin.ts'],
  outfile: resolve(workshopPluginOut, 'host.js'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  conditions: ['worknerve-source'],
  external: ['node:*'],
  write: true
});

await writeFile(resolve(workshopPluginOut, 'package.json'), JSON.stringify({
  name: '@worknerve/dsh-workshop-plugin',
  version: '0.1.0',
  description: 'DSH WorkNerve 企业 Adapter 构建工作坊（独立无头工作区插件）',
  license: 'Apache-2.0',
  private: true,
  type: 'module',
  main: './host.js',
  exports: {
    '.': './host.js',
    './package.json': './package.json'
  },
  dsh: {
    bundle: { patch: './cordis.patch.yml' }
  }
}, null, 2) + '\n');

await writeFile(resolve(workshopPluginOut, 'cordis.patch.yml'), [
  '# WorkNerve Independent Enterprise Workshop Plugin bundle patch',
  '- insert:',
  '    - id: worknerve-workshop-plugin',
  '      name: "@worknerve/dsh-workshop-plugin"'
].join('\n') + '\n');

await cp(resolve(plugin, 'skills'), resolve(workshopPluginOut, 'skills'), { recursive: true });

console.log('Built DSH workbench package at ' + out);
console.log('Built DSH workshop plugin package at ' + workshopPluginOut);
