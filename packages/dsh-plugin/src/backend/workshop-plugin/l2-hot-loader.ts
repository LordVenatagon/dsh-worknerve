// Safe L2 Custom TS/ESM Connector & Mapper Hot-Loader (ADR-0005 §2.2 & §6, Fix P0-1.3).
// Compiles TypeScript custom modules via Node native `stripTypeScriptTypes`,
// emits the local `@worknerve/contracts/adapter-sdk` constant shim, validates
// SHA-256 digests + zero inline secrets + zero forbidden host imports, and
// wraps each module in an isolated zero-credential subprocess `AdapterPlugin`
// proxy (zero `import()`, `eval`, `Function`, or `createRequire` in the host!).
//
// Used across all 3 lifecycle bridges:
// 1. `previewCandidateManifest` (ephemeral candidate preview before approval)
// 2. `approveAndPackageAdapter` (immediate in-memory hot-install with ZERO DSH restart)
// 3. Startup `rebindInstalledPackages` (automatic re-registration from SQLite + disk)

import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import {
  canonicalStableJson,
  findForbiddenSecretPath,
  validatePluginManifest,
  type AdapterPlugin,
  type AdapterPluginManifest,
  type AdapterResult,
  type ConnectionReport,
  type CustomConnectorModuleSpec,
  type MappingInput,
  type MappingOutput,
  type ReadPage,
  type ReadPort,
  type ReadRequest,
  type RunContext,
  type TrustedAssetPackageManifest
} from '@worknerve/contracts/adapter-sdk';
import type { OpenPluginRegistry } from '@worknerve/core/structure';
import {
  JS_IDENTIFIER_RE,
  buildMinimalCleanEnv,
  compileCustomModuleToEsm,
  computeSha256Digest,
  ensureContainedPath,
  normalizeConnectorRelPath,
  scanCustomModuleImports,
  scanCustomSourceForSecrets,
  slugifyPackageId,
  writeAdapterSdkNodeModulesShim
} from '../adapter-packager.ts';

const RPC_LINE_PREFIX = '__WN_L2_RPC__:';
const DEFAULT_SUBPROCESS_TIMEOUT_MS = 15_000;

export type L2HotLoaderOptions = Readonly<{
  /** Optional in-memory map of `mod.entry` -> raw TS/ESM source code. */
  customModulesSource?: Readonly<Record<string, string>>;
  /** Optional directory containing candidate or packaged module files. */
  baseDir?: string;
  /** Optional root directory where packaged `@worknerve-enterprise/<slug>` dirs live. */
  adaptersRootDir?: string;
  /** Optional root directory for isolated staging subdirectories (defaults to `os.tmpdir()`). */
  tempRoot?: string;
  /** Optional explicit Node executable path (defaults to `process.execPath`). */
  nodeExecutablePath?: string;
  /** Optional per-call subprocess timeout in ms (defaults to `15_000`). */
  timeoutMs?: number;
}>;

export type LoadedL2CustomPlugin = Readonly<{
  moduleId: string;
  pluginId: string;
  plugin: AdapterPlugin;
  dispose: () => void;
}>;

type ResolvedModuleStageItem = Readonly<{
  spec: CustomConnectorModuleSpec;
  relPath: string;
  compiledSource: string;
}>;

const activeStageDirs = new Set<string>();
let exitCleanupRegistered = false;

function registerProcessExitStageCleanup(): void {
  if (exitCleanupRegistered) return;
  exitCleanupRegistered = true;
  process.once('exit', () => {
    for (const dir of [...activeStageDirs]) {
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        /* ignore exit cleanup race */
      }
      activeStageDirs.delete(dir);
    }
  });
}

function resolveVerifiedCompiledSource(
  manifest: TrustedAssetPackageManifest,
  mod: CustomConnectorModuleSpec,
  relPath: string,
  options?: L2HotLoaderOptions
): string {
  // 1. In-memory source map (`customModulesSource[mod.entry]`)
  const memSource = options?.customModulesSource?.[mod.entry];
  if (typeof memSource === 'string' && memSource.trim().length > 0) {
    const actualDigest = computeSha256Digest(memSource);
    if (actualDigest !== mod.sha256) {
      throw new Error(
        `SHA-256 mismatch for custom module ${mod.moduleId} (${mod.entry}): expected ${mod.sha256}, got ${actualDigest}`
      );
    }
    const rawSecret = scanCustomSourceForSecrets(memSource);
    if (rawSecret) {
      throw new Error(`Forbidden secret in custom module ${mod.moduleId} (${mod.entry}): ${rawSecret}`);
    }
    return compileCustomModuleToEsm(mod, memSource);
  }

  // Candidate search directories: explicit `baseDir` and/or `<adaptersRootDir>/<slug>`
  const candidateDirs: string[] = [];
  if (options?.baseDir && existsSync(options.baseDir)) {
    candidateDirs.push(resolve(options.baseDir));
  }
  if (options?.adaptersRootDir && existsSync(options.adaptersRootDir)) {
    const pkgDir = resolve(options.adaptersRootDir, slugifyPackageId(manifest.packageId));
    if (existsSync(pkgDir) && !candidateDirs.includes(pkgDir)) {
      candidateDirs.push(pkgDir);
    }
  }

  for (const dir of candidateDirs) {
    // 2a. Exact `mod.entry` exists on disk (e.g. raw `.ts` or `.mjs` in `workshop-artifacts/<pkg>/` or packaged `.mjs`)
    const rawEntryPath = ensureContainedPath(dir, mod.entry.replace(/\\/g, '/').replace(/^\.\//, ''));
    if (existsSync(rawEntryPath)) {
      const diskSource = readFileSync(rawEntryPath, 'utf8');
      const actualDigest = computeSha256Digest(diskSource);
      if (actualDigest !== mod.sha256) {
        throw new Error(
          `SHA-256 mismatch for custom module ${mod.moduleId} at ${rawEntryPath}: expected ${mod.sha256}, got ${actualDigest}`
        );
      }
      const rawSecret = scanCustomSourceForSecrets(diskSource);
      if (rawSecret) {
        throw new Error(`Forbidden secret in custom module ${mod.moduleId}: ${rawSecret}`);
      }
      return compileCustomModuleToEsm(mod, diskSource);
    }

    // 2b. Packaged `@worknerve-enterprise/<slug>` directory where `.ts` was already compiled to `connectors/<name>.mjs`
    const compiledPath = ensureContainedPath(dir, relPath);
    const approvalPath = join(dir, 'approval.json');
    if (existsSync(compiledPath) && existsSync(approvalPath)) {
      const compiledSource = readFileSync(compiledPath, 'utf8');
      const approval = JSON.parse(readFileSync(approvalPath, 'utf8')) as {
        approvedDigest?: string;
        compiledModuleDigests?: Record<string, string>;
      };
      const expectedManifestDigest = computeSha256Digest(canonicalStableJson(manifest));
      if (approval.approvedDigest !== expectedManifestDigest) {
        throw new Error(
          `Packaged approval digest mismatch in ${dir}: expected ${expectedManifestDigest}, got ${String(approval.approvedDigest)}`
        );
      }
      const expectedCompiledDigest = approval.compiledModuleDigests?.[relPath];
      if (expectedCompiledDigest) {
        const actualCompiledDigest = computeSha256Digest(compiledSource);
        if (actualCompiledDigest !== expectedCompiledDigest) {
          throw new Error(
            `Compiled SHA-256 mismatch for ${relPath}: expected ${expectedCompiledDigest}, got ${actualCompiledDigest}`
          );
        }
      }
      const secretHit = scanCustomSourceForSecrets(compiledSource);
      if (secretHit) {
        throw new Error(`Forbidden secret in packaged custom module ${mod.moduleId}: ${secretHit}`);
      }
      const importHit = scanCustomModuleImports(compiledSource);
      if (importHit) {
        throw new Error(`Forbidden import in packaged custom module ${mod.moduleId}: ${importHit}`);
      }
      return compiledSource;
    }
  }

  throw new Error(
    `Unable to locate verified source for L2 custom module ${mod.moduleId} (${mod.entry})`
  );
}

function renderIsolatedL2RunnerMjs(items: readonly ResolvedModuleStageItem[]): string {
  const staticImports = items
    .map((m, idx) => `import { ${m.spec.exportName} as __mod${idx} } from ${JSON.stringify(`./${m.relPath}`)};`)
    .join('\n');

  const moduleEntries = items
    .map((m, idx) => `  { spec: ${JSON.stringify(m.spec)}, exported: __mod${idx} }`)
    .join(',\n');

  return `// Auto-generated isolated zero-env L2 Custom Connector/Mapper subprocess runner.
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
${staticImports}

const RPC_PREFIX = ${JSON.stringify(RPC_LINE_PREFIX)};
const FORBIDDEN_SECRET_KEYS = new Set([
  'token', 'accesstoken', 'refreshtoken', 'apitoken', 'pat', 'password', 'passwd',
  'secret', 'clientsecret', 'cookie', 'cookies', 'set-cookie', 'authorization',
  'privatekey', 'credential', 'credentials'
]);
const SECRET_VALUE_PATTERNS = [
  /^[a-z]+:\\/\\/[^/\\s:@]+:[^/\\s@]+@/i,
  /[?&](?:token|access_token|api_key|apikey|secret|password|key|sig)=[^&\\s]+/i,
  /^Bearer\\s+[A-Za-z0-9._~+/=-]{8,}$/i,
  /^(?:ghp|gho|ghu|ghs|ghr|glpat)-[A-Za-z0-9_-]{12,}$/i
];
const ALLOWED_READ_METHODS = new Set(['GET', 'POST', 'GRAPHQL', 'ICAL', 'CUSTOM_READ']);

function emitRpc(payload) {
  process.stdout.write(RPC_PREFIX + JSON.stringify(payload) + '\\n');
}

function findSecret(value, path = '$') {
  if (typeof value === 'string') {
    for (const pattern of SECRET_VALUE_PATTERNS) {
      if (pattern.test(value)) return path;
    }
    return undefined;
  }
  if (!value || typeof value !== 'object') return undefined;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const hit = findSecret(value[i], path + '[' + i + ']');
      if (hit) return hit;
    }
    return undefined;
  }
  for (const [k, v] of Object.entries(value)) {
    const norm = k.toLowerCase().replace(/[_-]/g, '');
    if (FORBIDDEN_SECRET_KEYS.has(norm) || FORBIDDEN_SECRET_KEYS.has(k.toLowerCase())) {
      return path + '.' + k;
    }
    const hit = findSecret(v, path + '.' + k);
    if (hit) return hit;
  }
  return undefined;
}

function validateLoadedPlugin(plugin, spec) {
  if (!plugin || typeof plugin !== 'object') return 'Export did not resolve to an AdapterPlugin object';
  if (!plugin.manifest || typeof plugin.manifest !== 'object') return 'Missing plugin.manifest';
  if (plugin.manifest.pluginId !== spec.pluginId) {
    return 'pluginId mismatch: expected ' + spec.pluginId + ', got ' + String(plugin.manifest.pluginId);
  }
  if (plugin.manifest.readOnly !== true) return 'Custom plugin manifest.readOnly must be strictly true';
  if (!Array.isArray(plugin.manifest.operations) || plugin.manifest.operations.length === 0) {
    return 'Custom plugin must declare at least one read-only operation';
  }
  for (const op of plugin.manifest.operations) {
    if (!op || op.readOnly !== true || !ALLOWED_READ_METHODS.has(op.method)) {
      return 'Non-read-only or unsupported operation in custom plugin: ' + String(op?.key ?? 'unknown');
    }
  }
  if (!plugin.connector || typeof plugin.connector.check !== 'function' || typeof plugin.connector.readPage !== 'function') {
    return 'Custom plugin missing connector.check / connector.readPage';
  }
  if (!plugin.mapper || typeof plugin.mapper.map !== 'function') {
    return 'Custom plugin missing mapper.map';
  }
  const secretHit = findSecret(plugin.manifest);
  if (secretHit) return 'Secret found in custom plugin manifest at ' + secretHit;
  return undefined;
}

const RAW_MODULES = [
${moduleEntries}
];

async function instantiateAll() {
  const pluginsById = new Map();
  const manifestsById = {};
  for (const item of RAW_MODULES) {
    const plugin = typeof item.exported === 'function' ? await item.exported() : item.exported;
    const err = validateLoadedPlugin(plugin, item.spec);
    if (err) {
      throw new Error('Custom module ' + item.spec.moduleId + ' (' + item.spec.pluginId + ') failed gate: ' + err);
    }
    pluginsById.set(item.spec.pluginId, plugin);
    manifestsById[item.spec.pluginId] = plugin.manifest;
  }
  return { pluginsById, manifestsById };
}

async function runInspect() {
  const { manifestsById } = await instantiateAll();
  emitRpc({ ok: true, manifestsById });
}

async function runMap(pluginId) {
  const { pluginsById } = await instantiateAll();
  const plugin = pluginsById.get(pluginId);
  if (!plugin) {
    emitRpc({ ok: false, error: 'Custom plugin not found: ' + String(pluginId) });
    process.exit(1);
  }
  const rawStdin = readFileSync(0, 'utf8');
  const input = JSON.parse(rawStdin);
  const output = plugin.mapper.map(input);
  const secretHit = findSecret(output);
  if (secretHit) {
    emitRpc({ ok: false, error: 'Mapper output leaked forbidden secret at ' + secretHit });
    process.exit(1);
  }
  emitRpc({ ok: true, output });
}

async function runRpc() {
  const { pluginsById } = await instantiateAll();
  const pendingReads = new Map();
  let nextCallId = 1;
  let activeAc = new AbortController();

  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let msg;
    try {
      msg = JSON.parse(trimmed);
    } catch {
      return;
    }
    if (msg.type === 'port-result' && typeof msg.callId === 'number') {
      const resolver = pendingReads.get(msg.callId);
      if (resolver) {
        pendingReads.delete(msg.callId);
        resolver(msg.result);
      }
      return;
    }
    if (msg.type === 'abort') {
      try { activeAc.abort(); } catch {}
      return;
    }
    if (msg.type === 'invoke') {
      const plugin = pluginsById.get(msg.pluginId);
      if (!plugin) {
        emitRpc({
          type: 'done',
          result: { ok: false, error: { code: 'unsupported', message: 'Unknown L2 custom plugin: ' + String(msg.pluginId) } }
        });
        rl.close();
        process.exit(0);
        return;
      }
      const readPort = {
        read(operationKey, params) {
          const callId = nextCallId++;
          return new Promise((resolveRead) => {
            pendingReads.set(callId, resolveRead);
            emitRpc({
              type: 'port-read',
              callId,
              operationKey: String(operationKey ?? ''),
              params: (params && typeof params === 'object' && !Array.isArray(params)) ? params : {}
            });
          });
        }
      };
      const runCtx = { ...(msg.ctx || {}), signal: activeAc.signal };
      const invocation = msg.op === 'check'
        ? plugin.connector.check(runCtx, readPort)
        : plugin.connector.readPage(runCtx, msg.req, readPort);

      Promise.resolve(invocation)
        .then((res) => {
          const secretHit = findSecret(res);
          if (secretHit) {
            emitRpc({
              type: 'done',
              result: { ok: false, error: { code: 'invalid-data', message: 'Connector output leaked forbidden secret at ' + secretHit } }
            });
          } else {
            emitRpc({ type: 'done', result: res });
          }
          rl.close();
          process.exit(0);
        })
        .catch((err) => {
          emitRpc({
            type: 'done',
            result: {
              ok: false,
              error: {
                code: 'invalid-data',
                message: err instanceof Error ? err.message : String(err)
              }
            }
          });
          rl.close();
          process.exit(0);
        });
    }
  });
}

async function main() {
  const modeArg = process.argv[2] || '';
  if (modeArg === '--mode=inspect') {
    await runInspect();
    return;
  }
  if (modeArg === '--mode=map') {
    await runMap(process.argv[3] || '');
    return;
  }
  if (modeArg === '--mode=rpc') {
    await runRpc();
    return;
  }
  throw new Error('Unsupported L2 runner mode: ' + modeArg);
}

main().catch((err) => {
  process.stderr.write(err instanceof Error ? (err.stack || err.message) : String(err));
  process.exit(1);
});
`;
}

function extractRpcLinePayload(stdout: string): any {
  for (const line of stdout.split(/\r?\n/)) {
    const idx = line.indexOf(RPC_LINE_PREFIX);
    if (idx >= 0) {
      return JSON.parse(line.slice(idx + RPC_LINE_PREFIX.length));
    }
  }
  return undefined;
}

function runSubprocessInspect(
  nodeExec: string,
  stageDir: string,
  runnerPath: string,
  timeoutMs: number
): Promise<Readonly<Record<string, AdapterPluginManifest>>> {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(nodeExec, [runnerPath, '--mode=inspect'], {
      cwd: stageDir,
      env: buildMinimalCleanEnv(nodeExec),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    });

    let stdout = '';
    let stderr = '';
    let timedOut = false;

    child.stdout.on('data', (chunk: Buffer | string) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer | string) => {
      stderr += chunk.toString();
    });

    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
    }, timeoutMs);

    child.once('close', (code) => {
      clearTimeout(timer);
      if (timedOut) {
        rejectPromise(new Error(`L2 custom module inspect timed out after ${timeoutMs}ms`));
        return;
      }
      if (code !== 0) {
        rejectPromise(new Error(`L2 custom module inspect failed (code=${code}): ${stderr.trim().slice(0, 400)}`));
        return;
      }
      try {
        const parsed = extractRpcLinePayload(stdout);
        if (!parsed || parsed.ok !== true || !parsed.manifestsById) {
          rejectPromise(new Error(`Invalid inspect payload from L2 runner: ${stdout.slice(0, 200)}`));
          return;
        }
        resolvePromise(parsed.manifestsById as Readonly<Record<string, AdapterPluginManifest>>);
      } catch (err) {
        rejectPromise(err instanceof Error ? err : new Error(String(err)));
      }
    });

    child.once('error', (err) => {
      clearTimeout(timer);
      rejectPromise(err);
    });
  });
}

function runSubprocessConnectorRpc<T>(params: Readonly<{
  nodeExec: string;
  stageDir: string;
  runnerPath: string;
  timeoutMs: number;
  pluginId: string;
  op: 'check' | 'readPage';
  ctx: RunContext;
  req?: ReadRequest;
  port: ReadPort;
}>): Promise<AdapterResult<T>> {
  if (params.ctx.signal?.aborted) {
    return Promise.resolve({
      ok: false,
      error: { code: 'cancelled', message: 'L2 custom connector cancelled before start' }
    });
  }

  return new Promise((resolvePromise) => {
    const child = spawn(params.nodeExec, [params.runnerPath, '--mode=rpc'], {
      cwd: params.stageDir,
      env: buildMinimalCleanEnv(params.nodeExec),
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true
    });

    let settled = false;
    let stdoutBuf = '';
    let stderrBuf = '';

    const finish = (result: AdapterResult<T>) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (params.ctx.signal) {
        params.ctx.signal.removeEventListener('abort', onAbort);
      }
      try {
        if (child.exitCode === null && !child.killed) {
          child.kill('SIGKILL');
        }
      } catch {
        /* ignore */
      }
      resolvePromise(result);
    };

    const onAbort = () => {
      try {
        child.stdin.write(JSON.stringify({ type: 'abort' }) + '\n');
      } catch {
        /* ignore */
      }
      finish({
        ok: false,
        error: { code: 'cancelled', message: 'L2 custom connector operation cancelled' }
      });
    };

    if (params.ctx.signal) {
      params.ctx.signal.addEventListener('abort', onAbort, { once: true });
    }

    const timer = setTimeout(() => {
      finish({
        ok: false,
        error: {
          code: 'transient',
          message: `L2 custom connector (${params.pluginId}.${params.op}) timed out after ${params.timeoutMs}ms`
        }
      });
    }, params.timeoutMs);

    const handleStdoutLine = (line: string) => {
      const idx = line.indexOf(RPC_LINE_PREFIX);
      if (idx < 0) return;
      let msg: any;
      try {
        msg = JSON.parse(line.slice(idx + RPC_LINE_PREFIX.length));
      } catch {
        return;
      }

      if (msg.type === 'port-read' && typeof msg.callId === 'number') {
        const opKey = typeof msg.operationKey === 'string' ? msg.operationKey : '';
        const opParams = (msg.params && typeof msg.params === 'object' && !Array.isArray(msg.params))
          ? (msg.params as Readonly<Record<string, unknown>>)
          : {};
        Promise.resolve(params.port.read(opKey, opParams, params.ctx.signal))
          .then((readResult) => {
            if (settled) return;
            try {
              child.stdin.write(JSON.stringify({
                type: 'port-result',
                callId: msg.callId,
                result: readResult
              }) + '\n');
            } catch {
              /* child already closed */
            }
          })
          .catch((err) => {
            if (settled) return;
            try {
              child.stdin.write(JSON.stringify({
                type: 'port-result',
                callId: msg.callId,
                result: {
                  ok: false,
                  error: {
                    code: 'transient',
                    message: err instanceof Error ? err.message : String(err)
                  }
                }
              }) + '\n');
            } catch {
              /* child already closed */
            }
          });
        return;
      }

      if (msg.type === 'done' && msg.result) {
        const secretHit = findForbiddenSecretPath(msg.result);
        if (secretHit) {
          finish({
            ok: false,
            error: {
              code: 'invalid-data',
              message: `L2 custom connector leaked forbidden secret at ${secretHit}`
            }
          });
          return;
        }
        finish(msg.result as AdapterResult<T>);
      }
    };

    child.stdout.on('data', (chunk: Buffer | string) => {
      stdoutBuf += chunk.toString();
      let nlIdx = stdoutBuf.indexOf('\n');
      while (nlIdx >= 0) {
        const line = stdoutBuf.slice(0, nlIdx);
        stdoutBuf = stdoutBuf.slice(nlIdx + 1);
        handleStdoutLine(line);
        nlIdx = stdoutBuf.indexOf('\n');
      }
    });

    child.stderr.on('data', (chunk: Buffer | string) => {
      stderrBuf += chunk.toString();
      if (stderrBuf.length > 16_384) stderrBuf = stderrBuf.slice(-8_192);
    });

    child.once('close', (code) => {
      if (stdoutBuf.trim().length > 0) {
        handleStdoutLine(stdoutBuf);
        stdoutBuf = '';
      }
      if (!settled) {
        finish({
          ok: false,
          error: {
            code: 'invalid-data',
            message: `L2 custom connector exited unexpectedly (code=${code}): ${stderrBuf.trim().slice(0, 300)}`
          }
        });
      }
    });

    child.once('error', (err) => {
      finish({
        ok: false,
        error: {
          code: 'transient',
          message: `Failed spawning L2 custom connector: ${err.message}`
        }
      });
    });

    const { signal: _ignoredSignal, ...serializableCtx } = params.ctx;
    try {
      child.stdin.write(
        JSON.stringify({
          type: 'invoke',
          op: params.op,
          pluginId: params.pluginId,
          ctx: serializableCtx,
          ...(params.req ? { req: params.req } : {})
        }) + '\n'
      );
    } catch (err) {
      finish({
        ok: false,
        error: {
          code: 'transient',
          message: err instanceof Error ? err.message : String(err)
        }
      });
    }
  });
}

function createSubprocessAdapterPlugin(params: Readonly<{
  manifest: AdapterPluginManifest;
  spec: CustomConnectorModuleSpec;
  nodeExec: string;
  stageDir: string;
  runnerPath: string;
  timeoutMs: number;
  isDisposed: () => boolean;
}>): AdapterPlugin {
  return Object.freeze({
    manifest: params.manifest,
    connector: Object.freeze({
      check(ctx: RunContext, port: ReadPort): Promise<AdapterResult<ConnectionReport>> {
        if (params.isDisposed()) {
          return Promise.resolve({
            ok: false,
            error: { code: 'cancelled', message: `L2 custom plugin ${params.spec.pluginId} has been disposed` }
          });
        }
        return runSubprocessConnectorRpc<ConnectionReport>({
          nodeExec: params.nodeExec,
          stageDir: params.stageDir,
          runnerPath: params.runnerPath,
          timeoutMs: params.timeoutMs,
          pluginId: params.spec.pluginId,
          op: 'check',
          ctx,
          port
        });
      },
      readPage(ctx: RunContext, req: ReadRequest, port: ReadPort): Promise<AdapterResult<ReadPage>> {
        if (params.isDisposed()) {
          return Promise.resolve({
            ok: false,
            error: { code: 'cancelled', message: `L2 custom plugin ${params.spec.pluginId} has been disposed` }
          });
        }
        return runSubprocessConnectorRpc<ReadPage>({
          nodeExec: params.nodeExec,
          stageDir: params.stageDir,
          runnerPath: params.runnerPath,
          timeoutMs: params.timeoutMs,
          pluginId: params.spec.pluginId,
          op: 'readPage',
          ctx,
          req,
          port
        });
      }
    }),
    mapper: Object.freeze({
      map(input: MappingInput): MappingOutput {
        if (params.isDisposed()) {
          throw new Error(`L2 custom plugin ${params.spec.pluginId} has been disposed`);
        }
        const syncRes = spawnSync(
          params.nodeExec,
          [params.runnerPath, '--mode=map', params.spec.pluginId],
          {
            cwd: params.stageDir,
            env: buildMinimalCleanEnv(params.nodeExec),
            input: JSON.stringify(input),
            encoding: 'utf8',
            timeout: params.timeoutMs,
            maxBuffer: 16 * 1024 * 1024,
            windowsHide: true
          }
        );

        if (syncRes.error) {
          throw new Error(`L2 custom mapper (${params.spec.pluginId}) process error: ${syncRes.error.message}`);
        }
        const payload = extractRpcLinePayload(syncRes.stdout ?? '');
        if (syncRes.status !== 0 || !payload || payload.ok !== true) {
          const reason = payload?.error ?? (syncRes.stderr || '').trim().slice(0, 300) ?? `exit ${String(syncRes.status)}`;
          throw new Error(`L2 custom mapper (${params.spec.pluginId}) failed: ${reason}`);
        }
        const secretHit = findForbiddenSecretPath(payload.output);
        if (secretHit) {
          throw new Error(`L2 custom mapper (${params.spec.pluginId}) leaked forbidden secret at ${secretHit}`);
        }
        return payload.output as MappingOutput;
      }
    })
  });
}

/**
 * Safely transpiles TypeScript L2 custom modules via `stripTypeScriptTypes`,
 * emits the `@worknerve/contracts/adapter-sdk` constant shim, validates SHA-256
 * digests + zero forbidden imports/secrets, verifies module instantiation in an
 * isolated zero-env subprocess, and returns live `AdapterPlugin` objects ready
 * for immediate `PluginRegistry` registration or candidate preview.
 */
export async function compileAndLoadL2CustomModules(
  manifest: TrustedAssetPackageManifest,
  options?: L2HotLoaderOptions
): Promise<Array<LoadedL2CustomPlugin>> {
  const customModules = manifest.customModules;
  if (!customModules || customModules.length === 0) {
    return [];
  }

  const manifestSecret = findForbiddenSecretPath(manifest);
  if (manifestSecret) {
    throw new Error(`Forbidden inline secret in manifest at ${manifestSecret}`);
  }

  const resolvedItems: ResolvedModuleStageItem[] = [];
  const seenRelPaths = new Set<string>();
  const seenPluginIds = new Set<string>();

  for (const mod of customModules) {
    if (!JS_IDENTIFIER_RE.test(mod.exportName)) {
      throw new Error(`Invalid custom module exportName for ${mod.moduleId}: ${mod.exportName}`);
    }
    if (seenPluginIds.has(mod.pluginId)) {
      throw new Error(`Duplicate custom module pluginId in manifest: ${mod.pluginId}`);
    }
    const relPath = normalizeConnectorRelPath(mod.entry);
    if (seenRelPaths.has(relPath)) {
      throw new Error(`Duplicate custom module connector path: ${relPath}`);
    }
    const compiledSource = resolveVerifiedCompiledSource(manifest, mod, relPath, options);
    seenPluginIds.add(mod.pluginId);
    seenRelPaths.add(relPath);
    resolvedItems.push(Object.freeze({
      spec: mod,
      relPath,
      compiledSource
    }));
  }

  const tempBase = options?.tempRoot && existsSync(options.tempRoot)
    ? resolve(options.tempRoot)
    : tmpdir();
  mkdirSync(tempBase, { recursive: true });
  const stageDir = mkdtempSync(join(tempBase, 'worknerve-l2-live-'));
  registerProcessExitStageCleanup();
  activeStageDirs.add(stageDir);

  let disposed = false;
  const disposeStage = () => {
    if (disposed) return;
    disposed = true;
    activeStageDirs.delete(stageDir);
    try {
      rmSync(stageDir, { recursive: true, force: true });
    } catch {
      /* ignore transient Windows cleanup race */
    }
  };

  try {
    writeAdapterSdkNodeModulesShim(stageDir);
    for (const item of resolvedItems) {
      const targetFile = ensureContainedPath(stageDir, item.relPath);
      mkdirSync(dirname(targetFile), { recursive: true });
      writeFileSync(targetFile, item.compiledSource, 'utf8');
    }

    const runnerPath = join(stageDir, 'runner.mjs');
    writeFileSync(runnerPath, renderIsolatedL2RunnerMjs(resolvedItems), 'utf8');

    const nodeExec = options?.nodeExecutablePath || process.execPath;
    const timeoutMs = Math.max(2_000, Math.min(options?.timeoutMs ?? DEFAULT_SUBPROCESS_TIMEOUT_MS, 60_000));

    const manifestsById = await runSubprocessInspect(nodeExec, stageDir, runnerPath, timeoutMs);

    const loaded: LoadedL2CustomPlugin[] = [];
    for (const item of resolvedItems) {
      const pluginManifest = manifestsById[item.spec.pluginId];
      if (!pluginManifest) {
        throw new Error(`L2 custom module ${item.spec.moduleId} did not produce manifest for ${item.spec.pluginId}`);
      }
      const manifestCheck = validatePluginManifest(pluginManifest);
      if (!manifestCheck.ok) {
        throw new Error(
          `L2 custom plugin ${item.spec.pluginId} failed SDK manifest validation: ${manifestCheck.reason}`
        );
      }
      const plugin = createSubprocessAdapterPlugin({
        manifest: pluginManifest,
        spec: item.spec,
        nodeExec,
        stageDir,
        runnerPath,
        timeoutMs,
        isDisposed: () => disposed
      });
      loaded.push(Object.freeze({
        moduleId: item.spec.moduleId,
        pluginId: item.spec.pluginId,
        plugin,
        dispose: disposeStage
      }));
    }

    return loaded;
  } catch (err) {
    disposeStage();
    throw err;
  }
}

/**
 * Compiles, verifies, and immediately hot-registers all L2 custom modules from
 * `manifest` into `pluginRegistry` (`foundation.pluginRegistry`) so both
 * `approveAndPackageAdapter` (hot-install with ZERO DSH restart) and startup
 * `rebindInstalledPackages` bind L2 custom connectors immediately in memory.
 */
export async function hotRegisterL2CustomModules(
  manifest: TrustedAssetPackageManifest,
  pluginRegistry: Pick<OpenPluginRegistry, 'register' | 'resolve'>,
  options?: L2HotLoaderOptions
): Promise<readonly LoadedL2CustomPlugin[]> {
  if (!manifest.customModules || manifest.customModules.length === 0) {
    return Object.freeze([]);
  }
  const loaded = await compileAndLoadL2CustomModules(manifest, options);
  for (const entry of loaded) {
    const regResult = pluginRegistry.register(entry.plugin);
    if (!regResult.ok) {
      for (const item of loaded) item.dispose();
      throw new Error(
        `Failed registering L2 custom plugin ${entry.pluginId}: ${regResult.error.message ?? regResult.error.code}`
      );
    }
  }
  return Object.freeze(loaded);
}
