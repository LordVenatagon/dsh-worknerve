import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { basename } from 'node:path';

/**
 * Unique Windows-safe silent subprocess runner (ADR-0008 v2 · Layer 0).
 *
 * Guarantees:
 * - Zero foreground console or GUI windows (`windowsHide: true`, `stdin: 'ignore'`).
 * - Blocks interactive credential/update prompts across `git`, `gh`, `glab`, and SSH.
 * - Preserves `ELECTRON_RUN_AS_NODE=1` ONLY when invoking `process.execPath` inside
 *   Electron (avoiding accidental Electron GUI window spawns), and removes it for
 *   all external CLI/browser executables.
 * - Uses full Windows process-tree termination (`taskkill /PID <pid> /T /F`) on timeout
 *   or abort so orphaned helpers (`git-remote-https.exe`, etc.) never leak.
 */

export type SilentExecOptions = Readonly<{
  command: string;
  args: readonly string[];
  cwd?: string;
  env?: Readonly<Record<string, string | undefined>>;
  timeoutMs?: number;
  maxOutputBytes?: number;
  signal?: AbortSignal;
  /** When true, configures git SSL backend to `schannel` on Windows if not overridden. */
  useWindowsSchannel?: boolean;
}>;

export type SilentExecResult = Readonly<{
  ok: boolean;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  aborted: boolean;
  durationMs: number;
  error?: string;
}>;

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_OUTPUT_BYTES = 1_048_576;

export const NON_INTERACTIVE_CLI_ENV: Readonly<Record<string, string>> = Object.freeze({
  GIT_TERMINAL_PROMPT: '0',
  GCM_INTERACTIVE: 'never',
  GH_PROMPT_DISABLED: '1',
  GLAB_CHECK_UPDATE: '0',
  GIT_ASKPASS: '',
  SSH_ASKPASS_REQUIRE: 'never'
});

function isSelfElectronBinary(command: string): boolean {
  const normCmd = command.trim().toLowerCase();
  const normExec = process.execPath.trim().toLowerCase();
  if (normCmd === normExec) {
    return Boolean((process.versions as Record<string, unknown>).electron) ||
      basename(normExec) !== 'node.exe' && basename(normExec) !== 'node';
  }
  return false;
}

export function buildSilentChildEnv(
  command: string,
  extraEnv?: Readonly<Record<string, string | undefined>>,
  useWindowsSchannel = false
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ...NON_INTERACTIVE_CLI_ENV
  };

  if (isSelfElectronBinary(command)) {
    env.ELECTRON_RUN_AS_NODE = '1';
  } else {
    delete env.ELECTRON_RUN_AS_NODE;
  }

  if (useWindowsSchannel && process.platform === 'win32' && !env.GIT_SSL_CAINFO && !env.GIT_CONFIG_PARAMETERS) {
    env.GIT_CONFIG_COUNT = String(Number(env.GIT_CONFIG_COUNT || '0') + 1);
    const idx = Number(env.GIT_CONFIG_COUNT) - 1;
    env[`GIT_CONFIG_KEY_${idx}`] = 'http.sslBackend';
    env[`GIT_CONFIG_VALUE_${idx}`] = 'schannel';
  }

  if (extraEnv) {
    for (const [key, value] of Object.entries(extraEnv)) {
      if (value === undefined) delete env[key];
      else env[key] = value;
    }
  }
  return env;
}

export function terminateProcessTree(pid: number | undefined): void {
  if (!pid || pid <= 0) return;
  if (process.platform === 'win32') {
    try {
      execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
        timeout: 4_000
      });
    } catch {
      try { process.kill(pid, 'SIGKILL'); } catch { /* already exited */ }
    }
    return;
  }
  try { process.kill(-pid, 'SIGKILL'); } catch {
    try { process.kill(pid, 'SIGKILL'); } catch { /* already exited */ }
  }
}

export function spawnSilentProcess(options: SilentExecOptions): ChildProcess {
  return spawn(options.command, [...options.args], {
    cwd: options.cwd,
    env: buildSilentChildEnv(options.command, options.env, options.useWindowsSchannel === true),
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    shell: false,
    detached: process.platform !== 'win32'
  });
}

export function execSilentCommand(options: SilentExecOptions): Promise<SilentExecResult> {
  const startedAt = Date.now();
  const timeoutMs = Math.max(250, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const maxBytes = Math.max(4_096, options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES);

  if (options.signal?.aborted) {
    return Promise.resolve(Object.freeze({
      ok: false,
      exitCode: null,
      stdout: '',
      stderr: '',
      timedOut: false,
      aborted: true,
      durationMs: 0,
      error: 'Aborted before launch'
    }));
  }

  return new Promise((resolveResult) => {
    let settled = false;
    let timedOut = false;
    let aborted = false;
    let stdoutBytes = 0;
    let stderrBytes = 0;
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];

    let child: ChildProcess;
    try {
      child = spawnSilentProcess(options);
    } catch (err) {
      resolveResult(Object.freeze({
        ok: false,
        exitCode: null,
        stdout: '',
        stderr: '',
        timedOut: false,
        aborted: false,
        durationMs: Date.now() - startedAt,
        error: err instanceof Error ? err.message : String(err)
      }));
      return;
    }

    const finish = (exitCode: number | null, error?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
      resolveResult(Object.freeze({
        ok: !timedOut && !aborted && !error && exitCode === 0,
        exitCode,
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
        timedOut,
        aborted,
        durationMs: Date.now() - startedAt,
        ...(error ? { error } : {})
      }));
    };

    const onAbort = () => {
      aborted = true;
      terminateProcessTree(child.pid);
      finish(null, 'Command aborted');
    };
    options.signal?.addEventListener('abort', onAbort, { once: true });

    const timer = setTimeout(() => {
      timedOut = true;
      terminateProcessTree(child.pid);
      finish(null, `Command timed out after ${timeoutMs}ms`);
    }, timeoutMs);
    timer.unref?.();

    child.stdout?.on('data', (chunk: Buffer) => {
      if (stdoutBytes >= maxBytes) return;
      const slice = chunk.subarray(0, maxBytes - stdoutBytes);
      stdoutChunks.push(slice);
      stdoutBytes += slice.length;
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderrBytes >= maxBytes) return;
      const slice = chunk.subarray(0, maxBytes - stderrBytes);
      stderrChunks.push(slice);
      stderrBytes += slice.length;
    });

    child.on('error', (err) => finish(null, err.message));
    child.on('close', (code) => finish(code));
  });
}
