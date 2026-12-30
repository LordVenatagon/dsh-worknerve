import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

export async function buildExports(directory, write) {
  const manifest = JSON.parse(await readFile(resolve(directory, 'package.json'), 'utf8'));
  const policies = JSON.parse(await readFile(resolve(directory, '../../scripts/architecture-inputs.json'), 'utf8'));
  const nodeExternals = Object.values(policies).flatMap(policy => Object.keys(policy.externalImports ?? {}));
  const hostReactExternals = ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime'];
  const graph = {};
  for (const [subpath, entry] of Object.entries(manifest.exports)) {
    const browser = manifest.name === '@worknerve/presentation' || subpath === './client';
    const dshClient = manifest.name === '@worknerve/dsh-plugin' && subpath === './client';
    const result = await build({
      absWorkingDir: directory,
      entryPoints: [entry['worknerve-source']],
      outfile: entry.default,
      bundle: true,
      format: 'esm',
      platform: browser ? 'browser' : 'node',
      target: browser ? 'es2022' : 'node24',
      ...(dshClient ? { jsx: 'automatic', jsxDev: false } : {}),
      conditions: ['worknerve-source'],
      external: dshClient ? hostReactExternals : (browser ? [] : nodeExternals),
      metafile: true,
      write
    });
    graph[subpath] = result.metafile;
  }
  return graph;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const directory = process.cwd();
  await mkdir('dist', { recursive: true });
  const graph = await buildExports(directory, true);
  await writeFile('dist/graph.json', JSON.stringify(graph, null, 2) + '\n');
}
