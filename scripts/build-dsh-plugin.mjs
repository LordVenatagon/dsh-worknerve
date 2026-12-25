import { copyFile, cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

// Build the formal DSH-loadable package for the WorkNerve requirements
// workbench (#106). The existing @worknerve/dsh-plugin/backend and /client
// exports stay unchanged; this adds dist/dsh as a self-contained DSH Loader
// package containing the product Host entry (real managed R-101 runtime +
// authenticated routes) and the browser client module (shell.overlay slot).

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const plugin = resolve(root, 'packages/dsh-plugin');
const out = resolve(plugin, 'dist/dsh');

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

const host = await build({
  absWorkingDir: plugin,
  entryPoints: ['src/backend/dsh-unified-host.ts'],
  outfile: resolve(out, 'host.js'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'es2022',
  conditions: ['worknerve-source'],
  // node:* builtins stay external; workspace code and effect are bundled so
  // the profile package has no dependency on the worktree node_modules.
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
  conditions: ['worknerve-source'],
  external: [],
  write: false,
  metafile: true
});

const start = 'window.__ModuleLoader__.load({ id: "@worknerve/dsh-plugin", factory(require) {\n' +
  'const React = require("react");\n' +
  'const module = { exports: {} };\n';
const end = '\nconst plugin = module.exports.createWorkbenchPlugin(React);\n' +
  'module.exports = plugin;\n' +
  'return module.exports;\n}});\n';
await writeFile(resolve(out, 'client.js'), start + client.outputFiles[0].text + end);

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
  '        llmMode: live',
  '        subject: zhou'
].join('\n') + '\n');

// Include the unmodified library's license and source location with the
// self-contained host build. The declaration-only patch is not bundled.
const ical = resolve(plugin, 'node_modules/ical.js');
await copyFile(resolve(ical, 'LICENSE'), resolve(out, 'LICENSE-ical.js'));
await writeFile(resolve(out, 'NOTICE-ical.js.md'), [
  'ical.js · MPL-2.0 · Portions Copyright (C) Philipp Kewisch',
  '[Source distribution](https://registry.npmjs.org/ical.js/-/ical.js-2.2.1.tgz) · [License](LICENSE-ical.js)', ''
].join('\n'));

await writeFile(resolve(out, 'graph.json'), JSON.stringify({
  host: Object.keys(host.metafile.inputs).length,
  client: Object.keys(client.metafile.inputs).length
}, null, 2) + '\n');

// Bundle the 3 WorkNerve Workshop skills alongside the unified dist/dsh host
// so enterprise mode works out-of-the-box from a single DSH plugin install.
await cp(resolve(plugin, 'skills'), resolve(out, 'skills'), { recursive: true });

// Bundle the self-contained worknerve-enterprise CLI helper so browser probe
// and Auth-B cookie renewal work out-of-the-box from an installed dist/dsh
// folder without referencing the source repository.
await build({
  absWorkingDir: root,
  entryPoints: ['scripts/worknerve-enterprise.mjs'],
  outfile: resolve(out, 'worknerve-enterprise.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'es2022',
  conditions: ['worknerve-source'],
  external: ['node:*', '@playwright/test', 'playwright', 'playwright-core'],
  write: true
});

// Host-only native engineering tool, never copied into the workbench package.
const workshop = resolve(plugin, 'dist/workshop');
await build({
  absWorkingDir: plugin, entryPoints: ['src/backend/native-workshop.ts'],
  outfile: resolve(workshop, 'host.js'), bundle: true, format: 'esm', platform: 'node', target: 'es2022'
});
await writeFile(resolve(workshop, 'package.json'), JSON.stringify({
  name: '@worknerve/dsh-plugin', version: '0.0.0', private: true, type: 'module',
  exports: { '.': './host.js', './package.json': './package.json' }
}, null, 2) + '\n');

// Formal DSH-loadable Enterprise Adapter & Workshop Host package (ADR-0005).
// Kept strictly isolated from dist/dsh and dist/workshop while bundling the
// real enterprise-workshop-host.ts entry (SQLite/WAL foundation, audited
// ical.js parser, public platform plugins, authenticated DSH routes, native
// turn tool, operator IPC bridge) and the 3 bundled WorkNerve product skills.
const enterpriseOut = resolve(plugin, 'dist/enterprise-workshop');
await rm(enterpriseOut, { recursive: true, force: true });
await mkdir(enterpriseOut, { recursive: true });

await build({
  absWorkingDir: plugin,
  entryPoints: ['src/backend/enterprise-workshop-host.ts'],
  outfile: resolve(enterpriseOut, 'host.js'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'es2022',
  conditions: ['worknerve-source'],
  external: ['node:*'],
  write: true
});

await writeFile(resolve(enterpriseOut, 'package.json'), JSON.stringify({
  name: '@worknerve/dsh-plugin',
  version: '0.0.0',
  private: true,
  type: 'module',
  exports: {
    '.': './host.js',
    './package.json': './package.json'
  }
}, null, 2) + '\n');

await copyFile(resolve(ical, 'LICENSE'), resolve(enterpriseOut, 'LICENSE-ical.js'));
await writeFile(resolve(enterpriseOut, 'NOTICE-ical.js.md'), [
  'ical.js · MPL-2.0 · Portions Copyright (C) Philipp Kewisch',
  '[Source distribution](https://registry.npmjs.org/ical.js/-/ical.js-2.2.1.tgz) · [License](LICENSE-ical.js)', ''
].join('\n'));

await cp(resolve(plugin, 'skills'), resolve(enterpriseOut, 'skills'), { recursive: true });

// Standalone WorkNerve Enterprise Workshop DSH Plugin (`@worknerve/dsh-workshop-plugin`).
// Independently installable & toggleable alongside `@worknerve/dsh-plugin` in DSH `插件`.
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
  target: 'es2022',
  conditions: ['worknerve-source'],
  external: ['node:*'],
  write: true
});

await writeFile(resolve(workshopPluginOut, 'package.json'), JSON.stringify({
  name: '@worknerve/dsh-workshop-plugin',
  version: '0.1.0',
  description: 'DSH WorkNerve 企业 Adapter 构建工作坊（独立插件：内置基础企业模板、3 个工作坊技能、只读探测与独立企业 Adapter 制品打包）',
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

await build({
  absWorkingDir: root,
  entryPoints: ['scripts/worknerve-enterprise.mjs'],
  outfile: resolve(workshopPluginOut, 'worknerve-enterprise.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'es2022',
  conditions: ['worknerve-source'],
  external: ['node:*', '@playwright/test', 'playwright', 'playwright-core'],
  write: true
});

console.log('Built DSH workbench package at ' + out);
console.log('Built DSH workshop plugin package at ' + workshopPluginOut);
console.log('Built DSH enterprise-workshop package at ' + enterpriseOut);
