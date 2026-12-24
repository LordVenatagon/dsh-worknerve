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
  entryPoints: ['src/backend/host.ts'],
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
  version: '0.0.0',
  private: true,
  type: 'module',
  exports: {
    '.': './host.js',
    './client': './client.js',
    './package.json': './package.json'
  },
  dsh: { client: { platform: 'web', inject: [] } }
}, null, 2) + '\n');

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
// persistent SQLite/WAL foundation, public platform plugins, self-built portal
// plugin, authenticated DSH routes, native turn tool, operator IPC bridge, and
// the 3 bundled WorkNerve product skills next to host.js.
const enterpriseOut = resolve(plugin, 'dist/enterprise-workshop');
await rm(enterpriseOut, { recursive: true, force: true });
await mkdir(enterpriseOut, { recursive: true });

const enterpriseEntrySource = `
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openPersistentAdapterFoundation } from './packages/worknerve/src/composition/persistent-adapter-foundation.ts';
import { createScopedHttpTransport } from './packages/worknerve/src/composition/http-transport.ts';
import {
  createGitHubPlugin,
  createGitLabPlugin,
  createICalendarPlugin,
  createJenkinsPlugin
} from './packages/worknerve/src/domains/adapter/plugins/index.ts';
import {
  buildMemberOnboardingChecklist,
  planWorkshopUpdate,
  validateSafeRollback
} from './packages/worknerve/src/domains/integration/workshop-lifecycle.ts';
import {
  BUNDLED_WORKNERVE_SKILLS,
  ENTERPRISE_OFFLINE_MODEL,
  ENTERPRISE_OFFLINE_PROVIDER,
  compileDeclarativeEndpoints,
  createEnterpriseWorkshopHost,
  createJsonPortalPlugin,
  discoverBundledSkills,
  enterpriseBasePath,
  enterpriseWorkshopTool,
  formatHelpLines,
  formatOnboardingLines,
  formatSkillsLines,
  formatStandardsLines,
  formatTodoLines,
  inject,
  isCanonicalPathContained,
  name,
  parseEnterpriseIntent,
  parseSkillFrontmatter,
  readVerifiedBundledSkillFile,
  renderChatLines,
  resolveConfiguredPortalPlugins,
  summarizeCorrelationGraph
} from './packages/dsh-plugin/src/backend/enterprise-workshop-host.ts';

export {
  BUNDLED_WORKNERVE_SKILLS,
  ENTERPRISE_OFFLINE_MODEL,
  ENTERPRISE_OFFLINE_PROVIDER,
  compileDeclarativeEndpoints,
  createEnterpriseWorkshopHost,
  createJsonPortalPlugin,
  discoverBundledSkills,
  enterpriseBasePath,
  enterpriseWorkshopTool,
  formatHelpLines,
  formatOnboardingLines,
  formatSkillsLines,
  formatStandardsLines,
  formatTodoLines,
  inject,
  isCanonicalPathContained,
  name,
  parseEnterpriseIntent,
  parseSkillFrontmatter,
  readVerifiedBundledSkillFile,
  renderChatLines,
  resolveConfiguredPortalPlugins,
  summarizeCorrelationGraph
};

function* recording(toolName, render) {
  yield { type: 'block-start', index: 0, blockType: render ? 'text' : 'tool-call' };
  const block = render === undefined
    ? { type: 'tool-call', id: randomUUID(), name: toolName, arguments: '{}' }
    : { type: 'text', text: render() };
  yield block.type === 'text'
    ? { type: 'text-delta', index: 0, text: block.text }
    : { type: 'tool-call-delta', index: 0, id: block.id, name: toolName, argumentsDelta: '{}' };
  yield { type: 'block-end', index: 0, block };
  yield { type: 'usage', usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 } };
  yield { type: 'finish', reason: { kind: block.type === 'text' ? 'stop' : 'tool-calls' } };
}

async function createInstalledOfflineTrial(toolName, prepare) {
  const dshHome = process.env.DSH_HOME || process.cwd();
  const canonicalHome = realpathSync(dshHome);
  const namespace = createHash('sha256').update(canonicalHome).digest('hex');
  const archive = join(dirname(process.execPath), 'resources', 'app.asar', 'dsh');
  const fromHost = createRequire(join(archive, 'package.json'));
  const sdkPath = fromHost.resolve('@deepseek-ai/dsh-llm');
  if (!sdkPath.startsWith(join(archive, 'node_modules') + sep)) {
    throw new Error('Installed DSH SDK required for enterprise offline tape');
  }
  const { LlmAdapter } = await import(pathToFileURL(sdkPath).href);
  const fallbackText = () => renderChatLines(formatHelpLines());
  const provider = ENTERPRISE_OFFLINE_PROVIDER;
  const model = ENTERPRISE_OFFLINE_MODEL;

  const trial = {
    provider,
    model,
    namespace,
    available() {
      try {
        return realpathSync(dshHome) === canonicalHome;
      } catch {
        return false;
      }
    },
    install(ctx, receive) {
      class OfflineEnterpriseAdapter extends LlmAdapter {
        async listModels(p) {
          return [{ id: model, name: '企业工作坊 · 固定响应', provider: p }];
        }
        async *stream(req) {
          const last = req.messages?.at(-1);
          const hasTool = Array.isArray(req.tools) && req.tools.some(t => t.name === toolName);
          if (req.provider === provider && req.model === model && !req.purpose && req.sessionId &&
              trial.available() && hasTool) {
            if (last?.role === 'user') return yield* recording(toolName);
            if (last?.role === 'tool' && last.content?.length === 1 && last.content[0].type === 'text') {
              const received = receive(req.sessionId, last.toolCallId, last.content[0].text);
              const render = await prepare(received);
              return yield* recording(toolName, render);
            }
          }
          yield* recording(toolName, fallbackText);
        }
      }
      if (ctx.llm.listProviders().length > 0) {
        throw new Error('Isolated enterprise offline provider required');
      }
      ctx.llm.registerAdapter([provider], new OfflineEnterpriseAdapter());
    }
  };
  return trial;
}

function loadEndpointsConfigFromEnv() {
  const filePath = process.env.WORKNERVE_ENTERPRISE_ENDPOINTS_FILE;
  if (typeof filePath === 'string' && filePath.trim().length > 0 && existsSync(filePath)) {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  }
  const inlineJson = process.env.WORKNERVE_ENTERPRISE_ENDPOINTS_JSON;
  if (typeof inlineJson === 'string' && inlineJson.trim().length > 0) {
    return JSON.parse(inlineJson);
  }
  return {};
}

export async function apply(ctx) {
  const packageRootDir = dirname(fileURLToPath(import.meta.url));
  const configuredSkills = process.env.WORKNERVE_ENTERPRISE_SKILLS_DIR;
  const skillsDir = typeof configuredSkills === 'string' && configuredSkills.trim().length > 0
    ? configuredSkills
    : join(packageRootDir, 'skills');
  const dshHome = process.env.DSH_HOME || process.env.TEMP || process.cwd();
  const businessDbPath = process.env.WORKNERVE_ENTERPRISE_DB || join(dshHome, 'enterprise-adapter.sqlite');
  const credentialDbPath = process.env.WORKNERVE_ENTERPRISE_CRED_DB || join(dshHome, 'personal-credentials.sqlite');
  const defaultSubject = process.env.WORKNERVE_ENTERPRISE_SUBJECT || 'zhou';
  const llmMode = process.env.WORKNERVE_ENTERPRISE_LLM_MODE === 'live' ? 'live' : 'offline';
  const trace = process.env.WORKNERVE_DSH_WORKBENCH_TRACE === '1';

  const endpointsConfig = loadEndpointsConfigFromEnv();
  const host = createEnterpriseWorkshopHost({
    businessDbPath,
    credentialDbPath,
    skillsDir,
    packageRootDir: configuredSkills ? undefined : packageRootDir,
    defaultSubject,
    llmMode,
    trace,
    endpointsConfig,
    plugins: [
      createGitLabPlugin(),
      createJenkinsPlugin(),
      createICalendarPlugin(),
      createGitHubPlugin(),
      ...resolveConfiguredPortalPlugins(endpointsConfig)
    ],
    fsOps: { existsSync, lstatSync, realpathSync, readdirSync, readFileSync },
    pathOps: { resolve, join, dirname, sep },
    openFoundation: async ({ businessDbPath: db, credentialDbPath: credDb, plugins, endpoints }) => {
      const transport = createScopedHttpTransport({ endpoints });
      return openPersistentAdapterFoundation({
        businessDbPath: db,
        credentialDbPath: credDb,
        plugins,
        transport
      });
    },
    buildMemberOnboardingChecklist,
    planWorkshopUpdate,
    validateSafeRollback,
    createOfflineTrial: llmMode === 'offline' ? createInstalledOfflineTrial : undefined,
    ipc: {
      connected: () => Boolean(process.connected && typeof process.send === 'function'),
      onMessage: listener => process.on('message', listener),
      offMessage: listener => process.off('message', listener),
      send: message => {
        if (process.connected && typeof process.send === 'function') process.send(message);
      }
    }
  });

  await host.apply(ctx);
}
`;

await build({
  absWorkingDir: root,
  stdin: {
    contents: enterpriseEntrySource,
    resolveDir: root,
    sourcefile: 'enterprise-workshop-entry.ts',
    loader: 'ts'
  },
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

await cp(resolve(plugin, 'skills'), resolve(enterpriseOut, 'skills'), { recursive: true });

console.log('Built DSH workbench package at ' + out);
console.log('Built DSH enterprise-workshop package at ' + enterpriseOut);
