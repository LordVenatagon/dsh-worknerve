// Scoped Local Auth Auto-Detection, GHES-Aware Read-Only `gh` CLI Transport,
// Parallel Topology Reachability Pre-Check & Local Git Workspace Inspection (ADR-0005).
// Strictly scoped to manifest-declared `allowedHosts` — zero credential echo, zero Workshop deps.

import { execFile, execFileSync, spawn } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { scrubSecretText, type SourceTopologyInstance } from '@worknerve/contracts/adapter-sdk';
import {
  createScopedHttpTransport,
  deriveBaseUrlFromTopology,
  type HttpOperationEndpoint,
  type StoredPersonalCredential
} from '@worknerve/core/structure';

export type HostFsOps = Readonly<{
  existsSync(path: string): boolean;
  lstatSync(path: string): Readonly<{ isDirectory(): boolean; isFile(): boolean; isSymbolicLink(): boolean; size: number }>;
  realpathSync(path: string): string;
  readdirSync(path: string): readonly string[];
  readFileSync(path: string, encoding: 'utf8'): string;
}>;

export type HostPathOps = Readonly<{
  resolve(...paths: string[]): string;
  join(...paths: string[]): string;
  dirname(path: string): string;
  sep: string;
}>;

export const defaultFsOps: HostFsOps = Object.freeze({ existsSync, lstatSync, realpathSync, readdirSync, readFileSync });
export const defaultPathOps: HostPathOps = Object.freeze({ resolve, join, dirname, sep });

export type SourceReachabilityDiagnosticKind =
  | 'ok'
  | 'tls-untrusted-ca'
  | 'network-unreachable'
  | 'dns-failed'
  | 'timeout'
  | 'auth-401';

export const TLS_UNTRUSTED_CA_REASON =
  'HTTPS 自签证书不受信任（请通过 NODE_EXTRA_CA_CERTS 或系统根证书信任企业 CA）';

export type SourceReachabilityEntry = Readonly<{
  reachable: boolean;
  statusCode?: number;
  latencyMs: number;
  endpoint: string;
  reason?: string;
  failureKind?: 'invalid-url' | 'tls' | 'timeout' | 'network';
  diagnosticKind: SourceReachabilityDiagnosticKind;
  checkedAt: string;
}>;

export type LocalAuthDetectionItem = Readonly<{
  sourceInstanceId: string;
  label: string;
  matched: boolean;
  channel?: string;
  reason: string;
}>;

export type BatchConnectResultItem = Readonly<{
  sourceInstanceId: string;
  label: string;
  status: 'connected' | 'already-connected' | 'unreachable' | 'needs-token' | 'needs-browser';
  channel?: string;
  reason?: string;
}>;

export type WorkspaceGitInfo = Readonly<{ isGitRepo: boolean; branch?: string; remoteUrl?: string; repoName?: string }>;
export type WorkspaceGitActivity = Readonly<{
  isGitRepo: boolean;
  branch?: string;
  latestCommitSha?: string;
  latestCommitSubject?: string;
  changedFiles: readonly string[];
}>;

const SAFE_PROBABLE_HOST_RE = /^[A-Za-z0-9.-]+(?::\d{1,5})?$/;
const SAFE_GH_HOST_RE = /^[a-z0-9.-]+$/;
const SAFE_GH_REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const DEFAULT_REACHABILITY_TTL_MS = 15_000;

function asNonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

/** Extracts a GitHub Enterprise Server hostname when non-`github.com` (Fix P0-4.3). */
export function resolveGitHubEnterpriseHost(rawHost: string | undefined): string | undefined {
  const cleaned = rawHost?.trim().toLowerCase() ?? '';
  if (!cleaned || !SAFE_PROBABLE_HOST_RE.test(cleaned)) return undefined;
  const hostWithoutPort = cleaned.split(':')[0] ?? '';
  if (!hostWithoutPort || !SAFE_GH_HOST_RE.test(hostWithoutPort)) return undefined;
  if (hostWithoutPort === 'github.com' || hostWithoutPort === 'api.github.com') return undefined;
  return hostWithoutPort;
}

export function buildCleanSubprocessEnv(extra?: Readonly<Record<string, string>>): NodeJS.ProcessEnv {
  const childEnv: NodeJS.ProcessEnv = { ...process.env };
  delete childEnv.ELECTRON_RUN_AS_NODE;
  if (childEnv.WORKNERVE_PROBE_USERPROFILE) {
    childEnv.USERPROFILE = childEnv.WORKNERVE_PROBE_USERPROFILE;
    childEnv.HOME = childEnv.WORKNERVE_PROBE_USERPROFILE;
  }
  if (childEnv.WORKNERVE_PROBE_APPDATA) childEnv.APPDATA = childEnv.WORKNERVE_PROBE_APPDATA;
  if (childEnv.WORKNERVE_PROBE_LOCALAPPDATA) childEnv.LOCALAPPDATA = childEnv.WORKNERVE_PROBE_LOCALAPPDATA;
  if (extra) Object.assign(childEnv, extra);
  return childEnv;
}

function buildGhesAwareGhArgs(args: readonly string[], ghesHost: string | undefined): readonly string[] {
  if (!ghesHost || args.length === 0) return args;
  const sub = args[0];
  if ((sub === 'api' || sub === 'auth') && !args.includes('--hostname')) {
    return [sub, '--hostname', ghesHost, ...args.slice(1)];
  }
  if (sub === 'issue' || sub === 'pr') {
    const out = [...args];
    const repoIdx = out.indexOf('--repo');
    if (repoIdx >= 0 && repoIdx + 1 < out.length && SAFE_GH_REPO_RE.test(out[repoIdx + 1] ?? '')) {
      out[repoIdx + 1] = `${ghesHost}/${out[repoIdx + 1]}`;
    }
    return out;
  }
  return args;
}

export function runReadOnlyGhCli(
  args: readonly string[],
  signal: AbortSignal,
  options?: Readonly<{ host?: string; token?: string }>
): Promise<Readonly<{ ok: true; stdout: string } | { ok: false; code: 'unauthenticated' | 'transient' | 'cancelled'; message: string }>> {
  return new Promise(resolvePromise => {
    if (signal.aborted) return resolvePromise({ ok: false, code: 'cancelled', message: 'gh CLI read aborted' });
    const ghesHost = resolveGitHubEnterpriseHost(options?.host);
    const extraEnv: Record<string, string> = { GH_PROMPT_DISABLED: '1' };
    if (ghesHost) {
      extraEnv.GH_HOST = ghesHost;
      if (options?.token) extraEnv.GH_ENTERPRISE_TOKEN = options.token;
    } else if (options?.token) {
      extraEnv.GH_TOKEN = options.token;
    }
    const child = spawn('gh', [...buildGhesAwareGhArgs(args, ghesHost)], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: buildCleanSubprocessEnv(extraEnv)
    });
    let stdout = '';
    let stderr = '';
    const killSafe = () => { try { child.kill(); } catch (e) { void e; } };
    signal.addEventListener('abort', killSafe, { once: true });
    const timer = setTimeout(killSafe, 15_000);
    child.stdout.setEncoding('utf8').on('data', d => { stdout += d; });
    child.stderr.setEncoding('utf8').on('data', d => { stderr += d; });
    child.once('error', err => {
      clearTimeout(timer);
      signal.removeEventListener('abort', killSafe);
      resolvePromise({ ok: false, code: 'transient', message: `gh CLI error: ${err.message}` });
    });
    child.once('close', code => {
      clearTimeout(timer);
      signal.removeEventListener('abort', killSafe);
      if (signal.aborted) return resolvePromise({ ok: false, code: 'cancelled', message: 'gh CLI read aborted' });
      if (code !== 0) {
        const lower = stderr.toLowerCase();
        const isAuth = lower.includes('auth') || lower.includes('401') || lower.includes('logged in');
        return resolvePromise({
          ok: false,
          code: isAuth ? 'unauthenticated' : 'transient',
          message: stderr.trim().slice(0, 200) || `gh exited ${String(code)}`
        });
      }
      resolvePromise({ ok: true, stdout });
    });
  });
}

export function createCompositeEnterpriseTransport(
  endpoints: Readonly<Record<string, HttpOperationEndpoint>>,
  options?: Readonly<{
    extraHeadersBySource?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  }>
) {
  const makeDiagnosticsFetch = (extraHeaders?: Readonly<Record<string, string>>): typeof globalThis.fetch => async (input, init) => {
    try {
      const mergedInit =
        extraHeaders && Object.keys(extraHeaders).length > 0
          ? {
              ...init,
              headers: {
                ...(init?.headers && !(init.headers instanceof Headers) && !Array.isArray(init.headers)
                  ? (init.headers as Record<string, string>)
                  : {}),
                ...extraHeaders
              }
            }
          : init;
      return await globalThis.fetch(input, mergedInit);
    } catch (err) {
      let targetHost = 'unknown';
      try {
        const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        targetHost = new URL(rawUrl).host || 'unknown';
      } catch (e) {
        void e;
      }
      const classified = classifySourceNetworkError(err, targetHost);
      const enriched = new Error(`[${classified.diagnosticKind}] ${classified.reason}`, { cause: err });
      if (err instanceof Error && err.name) enriched.name = err.name;
      throw enriched;
    }
  };
  const httpTransport = createScopedHttpTransport({
    endpoints,
    maxBytes: 4 * 1024 * 1024,
    timeoutMs: 20_000,
    fetchImpl: makeDiagnosticsFetch()
  });
  const sourceTransportCache = new Map<string, ReturnType<typeof createScopedHttpTransport>>();
  return async (req: any, cred?: StoredPersonalCredential) => {
    const primaryHost = Array.isArray(req.allowedHosts) && typeof req.allowedHosts[0] === 'string' ? req.allowedHosts[0] : undefined;
    const token = cred?.mode === 'token' ? cred.secret : undefined;
    const ghOpts = { ...(primaryHost ? { host: primaryHost } : {}), ...(token ? { token } : {}) };

    if (req.operationKey === 'github.cli.check') {
      const [userRes, verRes] = await Promise.all([
        runReadOnlyGhCli(['api', 'user'], req.signal, ghOpts),
        runReadOnlyGhCli(['--version'], req.signal, ghOpts)
      ]);
      if (!userRes.ok) return { ok: false as const, error: { code: userRes.code, message: userRes.message } };
      try {
        const user = JSON.parse(userRes.stdout) as Record<string, unknown>;
        const verLine = verRes.ok ? verRes.stdout.split(/\r?\n/)[0]?.trim() : undefined;
        const verMatch = verLine ? /gh version\s+([0-9.]+)/i.exec(verLine) : null;
        const ghes = resolveGitHubEnterpriseHost(primaryHost);
        return {
          ok: true as const,
          value: Object.freeze({
            login: typeof user.login === 'string' ? user.login : undefined,
            cliVersion: verMatch ? `gh-${verMatch[1]}` : verLine,
            ...(ghes ? { enterpriseHost: ghes } : {})
          })
        };
      } catch (err) {
        return { ok: false as const, error: { code: 'invalid-data' as const, message: `Invalid JSON from gh api user (${err instanceof Error ? err.message : 'parse'})` } };
      }
    }

    if (req.operationKey === 'github.repository.read') {
      const repo = typeof req.params?.repo === 'string' ? req.params.repo.trim() : '';
      if (!SAFE_GH_REPO_RE.test(repo)) {
        return { ok: false as const, error: { code: 'invalid-data' as const, message: `Invalid GitHub repo identifier: ${repo}` } };
      }
      const perPage = typeof req.params?.perPage === 'number' && req.params.perPage > 0 ? Math.min(20, Math.floor(req.params.perPage)) : 10;
      const [issuesRes, pullsRes] = await Promise.all([
        runReadOnlyGhCli(['issue', 'list', '--repo', repo, '--state', 'all', '--limit', String(perPage), '--json', 'number,title,state,stateReason'], req.signal, ghOpts),
        runReadOnlyGhCli(['pr', 'list', '--repo', repo, '--state', 'all', '--limit', String(perPage), '--json', 'number,title,state,headRefName,baseRefName,headRefOid,mergeCommit,mergedAt,author'], req.signal, ghOpts)
      ]);
      if (!issuesRes.ok) return { ok: false as const, error: { code: issuesRes.code, message: issuesRes.message } };
      if (!pullsRes.ok) return { ok: false as const, error: { code: pullsRes.code, message: pullsRes.message } };
      try {
        const rawIssues = JSON.parse(issuesRes.stdout);
        const rawPulls = JSON.parse(pullsRes.stdout);
        const issues = Array.isArray(rawIssues)
          ? rawIssues.map((it: any) => ({
              number: it.number,
              title: it.title,
              state: typeof it.state === 'string' ? it.state.toUpperCase() : 'UNKNOWN',
              ...(typeof it.stateReason === 'string' && it.stateReason ? { reason: it.stateReason.toUpperCase() } : {})
            }))
          : [];
        const pulls = Array.isArray(rawPulls)
          ? rawPulls.map((it: any) => ({
              number: it.number,
              title: it.title,
              state: typeof it.state === 'string' ? it.state.toUpperCase() : 'UNKNOWN',
              headBranch: it.headRefName,
              baseBranch: it.baseRefName,
              headSha: it.headRefOid,
              mergeCommitSha: it.mergeCommit?.oid,
              mergedAt: it.mergedAt,
              author: it.author?.login
            }))
          : [];
        return { ok: true as const, value: Object.freeze({ repo, issues, pulls }) };
      } catch (err) {
        return { ok: false as const, error: { code: 'invalid-data' as const, message: `Invalid JSON from gh repo read (${err instanceof Error ? err.message : 'parse'})` } };
      }
    }
    const sourceExtra =
      typeof req?.sourceInstanceId === 'string'
        ? options?.extraHeadersBySource?.[req.sourceInstanceId]
        : undefined;
    if (sourceExtra && Object.keys(sourceExtra).length > 0) {
      let scoped = sourceTransportCache.get(req.sourceInstanceId);
      if (!scoped) {
        scoped = createScopedHttpTransport({
          endpoints,
          maxBytes: 4 * 1024 * 1024,
          timeoutMs: 20_000,
          fetchImpl: makeDiagnosticsFetch(sourceExtra)
        });
        sourceTransportCache.set(req.sourceInstanceId, scoped);
      }
      return scoped(req, cred);
    }
    return httpTransport(req, cred);
  };
}

function extractNormalizedHostPair(rawHostOrUrl: string | undefined): Readonly<{ rawHost: string; hostWithoutPort: string }> {
  const trimmed = rawHostOrUrl?.trim() ?? '';
  if (!trimmed) return { rawHost: '', hostWithoutPort: '' };
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      return {
        rawHost: parsed.host.toLowerCase(),
        hostWithoutPort: parsed.hostname.toLowerCase()
      };
    } catch (e) {
      void e;
    }
  }
  const cleanHost = (trimmed.split('/')[0] ?? '').trim().toLowerCase();
  return {
    rawHost: cleanHost,
    hostWithoutPort: cleanHost.split(':')[0] ?? cleanHost
  };
}

function envHostMatchesInstance(
  companionEnvVars: readonly string[],
  rawHost: string,
  hostWithoutPort: string
): boolean {
  if (!rawHost && !hostWithoutPort) return false;
  for (const envVar of companionEnvVars) {
    const rawVal = process.env[envVar]?.trim();
    if (!rawVal) continue;
    const parsed = extractNormalizedHostPair(rawVal);
    if (
      (parsed.rawHost && parsed.rawHost === rawHost) ||
      (parsed.hostWithoutPort && parsed.hostWithoutPort === hostWithoutPort)
    ) {
      return true;
    }
  }
  return false;
}

export function candidateEnvVarNamesForSource(inst: SourceTopologyInstance): readonly string[] {
  const names: string[] = [];
  const push = (n: string) => { if (n && !names.includes(n)) names.push(n); };
  const upperUnderscore = inst.sourceInstanceId.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const upperAlnum = inst.sourceInstanceId.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (upperUnderscore) push(`WORKNERVE_TOKEN_${upperUnderscore}`);
  if (upperAlnum && upperAlnum !== upperUnderscore) push(`WORKNERVE_TOKEN_${upperAlnum}`);

  const rawDeclaredHost = inst.allowedHosts[0]?.trim() ?? '';
  const validHost = Boolean(rawDeclaredHost && SAFE_PROBABLE_HOST_RE.test(rawDeclaredHost));
  const rawHost = validHost ? rawDeclaredHost.toLowerCase() : '';
  const hostWithoutPort = rawHost ? (rawHost.split(':')[0] ?? rawHost) : '';

  if (validHost) {
    const rawHostKey = rawHost.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    const hostOnlyKey = hostWithoutPort.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    if (rawHostKey) push(`WORKNERVE_TOKEN_HOST_${rawHostKey}`);
    if (hostOnlyKey && hostOnlyKey !== rawHostKey) push(`WORKNERVE_TOKEN_HOST_${hostOnlyKey}`);
    if (hostOnlyKey) {
      if (inst.pluginId === 'public.github') {
        push(`GITHUB_TOKEN_${hostOnlyKey}`);
        push(`GH_TOKEN_${hostOnlyKey}`);
      } else if (inst.pluginId === 'public.gitlab') {
        push(`GITLAB_TOKEN_${hostOnlyKey}`);
      } else if (inst.pluginId === 'public.jenkins') {
        push(`JENKINS_TOKEN_${hostOnlyKey}`);
      } else if (inst.pluginId === 'public.confluence') {
        push(`CONFLUENCE_TOKEN_${hostOnlyKey}`);
      } else if (inst.pluginId === 'public.mattermost') {
        push(`MATTERMOST_TOKEN_${hostOnlyKey}`);
      }
    }
  }

  // Scope generic environment variables strictly to matching public SaaS hosts
  // or explicit companion host env vars — never attach generic tokens blindly
  // to unrelated intranet/enterprise hostnames.
  if (inst.pluginId === 'public.github') {
    if (
      hostWithoutPort === 'github.com' ||
      hostWithoutPort === 'api.github.com' ||
      hostWithoutPort.endsWith('.github.com')
    ) {
      push('GITHUB_TOKEN');
      push('GH_TOKEN');
    } else if (validHost && envHostMatchesInstance(['GH_HOST'], rawHost, hostWithoutPort)) {
      push('GH_ENTERPRISE_TOKEN');
    }
  } else if (inst.pluginId === 'public.gitlab') {
    if (
      hostWithoutPort === 'gitlab.com' ||
      hostWithoutPort.endsWith('.gitlab.com') ||
      (validHost && envHostMatchesInstance(['GITLAB_HOST', 'GLAB_HOST', 'GITLAB_URL'], rawHost, hostWithoutPort))
    ) {
      push('GITLAB_TOKEN');
      push('GL_TOKEN');
    }
  } else if (inst.pluginId === 'public.jenkins') {
    if (validHost && envHostMatchesInstance(['JENKINS_URL', 'JENKINS_HOST'], rawHost, hostWithoutPort)) {
      push('JENKINS_TOKEN');
    }
  } else if (inst.pluginId === 'public.confluence') {
    if (
      hostWithoutPort.endsWith('.atlassian.net') ||
      (validHost && envHostMatchesInstance(['CONFLUENCE_URL', 'CONFLUENCE_HOST'], rawHost, hostWithoutPort))
    ) {
      push('CONFLUENCE_TOKEN');
    }
  } else if (inst.pluginId === 'public.mattermost') {
    if (
      hostWithoutPort === 'mattermost.com' ||
      hostWithoutPort.endsWith('.cloud.mattermost.com') ||
      (validHost && envHostMatchesInstance(['MATTERMOST_URL', 'MATTERMOST_HOST'], rawHost, hostWithoutPort))
    ) {
      push('MATTERMOST_TOKEN');
    }
  }
  return names;
}

function execFileAsyncBounded(
  cmd: string,
  args: readonly string[],
  options?: Readonly<{ timeoutMs?: number; input?: string; env?: NodeJS.ProcessEnv }>
): Promise<string | undefined> {
  const timeoutMs = options?.timeoutMs ?? 2_500;
  return new Promise(resolvePromise => {
    let settled = false;
    let child: ReturnType<typeof execFile> | undefined;
    const finish = (value: string | undefined) => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimer);
      resolvePromise(value);
    };
    const hardTimer = setTimeout(() => {
      try {
        child?.stdin?.destroy();
        child?.stdout?.destroy();
        child?.stderr?.destroy();
        child?.kill();
      } catch (e) {
        void e;
      }
      finish(undefined);
    }, timeoutMs + 150);
    if (typeof hardTimer.unref === 'function') hardTimer.unref();

    try {
      child = execFile(
        cmd,
        [...args],
        {
          windowsHide: true,
          timeout: timeoutMs,
          maxBuffer: 256 * 1024,
          encoding: 'utf8',
          env: options?.env ?? buildCleanSubprocessEnv()
        },
        (err, stdout) => {
          if (err) return finish(undefined);
          finish(typeof stdout === 'string' ? stdout : String(stdout ?? ''));
        }
      );
      if (options?.input !== undefined && child.stdin) {
        child.stdin.on('error', () => {
          /* ignore EPIPE if subprocess exits before reading stdin */
        });
        child.stdin.end(options.input, 'utf8');
      } else {
        child.stdin?.end();
      }
    } catch (e) {
      void e;
      finish(undefined);
    }
  });
}

export async function detectSingleTokenSourceCredential(
  inst: SourceTopologyInstance
): Promise<Readonly<{ matched: true; secret: string; channel: string; reason: string } | { matched: false; reason: string }>> {
  const rawHost = inst.allowedHosts[0]?.trim() ?? '';
  if (!rawHost || !SAFE_PROBABLE_HOST_RE.test(rawHost)) return { matched: false, reason: '未声明有效目标主机' };
  const lowerHost = rawHost.toLowerCase();
  const hostWithoutPort = lowerHost.split(':')[0] ?? lowerHost;
  const upperUnderscore = inst.sourceInstanceId.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');

  for (const envName of candidateEnvVarNamesForSource(inst)) {
    const val = process.env[envName]?.trim();
    if (val && val.length > 0) {
      let secret = val;
      if (inst.pluginId === 'public.jenkins' && !secret.includes(':')) {
        const scopedUser = upperUnderscore ? process.env[`WORKNERVE_USER_${upperUnderscore}`]?.trim() : undefined;
        const genericUser = envHostMatchesInstance(['JENKINS_URL', 'JENKINS_HOST'], lowerHost, hostWithoutPort)
          ? (process.env.JENKINS_USER ?? process.env.JENKINS_USERNAME)?.trim()
          : undefined;
        const jUser = scopedUser || genericUser;
        if (jUser) secret = `${jUser}:${secret}`;
      }
      return { matched: true, secret, channel: `env:${envName}`, reason: `已复用本机环境变量 ${envName}` };
    }
  }

  if (inst.pluginId === 'public.github' || lowerHost === 'github.com' || lowerHost.endsWith('.github.com')) {
    const ghesHost = resolveGitHubEnterpriseHost(rawHost);
    const ghArgs = ghesHost ? ['auth', 'token', '--hostname', ghesHost] : ['auth', 'token'];
    const ghEnv: Record<string, string> = { GH_PROMPT_DISABLED: '1', ...(ghesHost ? { GH_HOST: ghesHost } : {}) };
    const ghOut = (await execFileAsyncBounded('gh', ghArgs, {
      timeoutMs: 2_500,
      env: buildCleanSubprocessEnv(ghEnv)
    }))?.trim();
    if (ghOut && ghOut.length > 0) {
      return {
        matched: true,
        secret: ghOut,
        channel: 'cli:gh',
        reason: ghesHost ? `已复用本机 GitHub CLI (${ghesHost}) 登录态` : '已复用本机 GitHub CLI 登录态'
      };
    }
  }

  if (inst.pluginId === 'public.gitlab') {
    const candidateHosts = rawHost === hostWithoutPort ? [rawHost] : [rawHost, hostWithoutPort];
    const glabOutputs = await Promise.all(
      candidateHosts.map(candidateHost =>
        execFileAsyncBounded('glab', ['config', 'get', 'token', '--host', candidateHost], {
          timeoutMs: 2_500,
          env: buildCleanSubprocessEnv({ GLAB_NO_PROMPT: '1' })
        })
      )
    );
    for (const rawOut of glabOutputs) {
      const out = rawOut?.trim();
      if (out && out.length > 0) {
        return { matched: true, secret: out, channel: 'cli:glab', reason: '已复用本机 GitLab CLI 登录态' };
      }
    }
  }

  const gitCredOut = await execFileAsyncBounded('git', ['credential', 'fill'], {
    input: `protocol=https\nhost=${rawHost}\n\n`,
    timeoutMs: 2_500,
    env: buildCleanSubprocessEnv({
      GIT_TERMINAL_PROMPT: '0',
      GCM_INTERACTIVE: 'never',
      GCM_GUI_PROMPT: 'false',
      SSH_ASKPASS_REQUIRE: 'never'
    })
  });
  if (gitCredOut) {
    let username = '';
    let password = '';
    for (const line of gitCredOut.split(/\r?\n/)) {
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      const k = line.slice(0, eq).trim();
      const v = line.slice(eq + 1).trim();
      if (k === 'username') username = v;
      else if (k === 'password') password = v;
    }
    if (password.length > 0) {
      const isBasic = inst.pluginId === 'public.jenkins' || asNonEmptyString(inst.scopeConfig?.tokenHeader) === 'basic';
      const secret = isBasic && username.length > 0 && !password.includes(':') ? `${username}:${password}` : password;
      return { matched: true, secret, channel: 'git-credential', reason: '已复用本机 Git 凭据' };
    }
  }

  return { matched: false, reason: '未在本机检测到已有凭据' };
}

const TLS_UNTRUSTED_CA_CODES = new Set([
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'CERT_HAS_EXPIRED',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'UNABLE_TO_GET_ISSUER_CERT',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'CERT_UNTRUSTED',
  'ERR_TLS_CERT_SIGNATURE_ALGORITHM_UNSUPPORTED'
]);

const DNS_FAILED_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN', 'EAI_FAIL', 'ENODATA', 'ESERVFAIL']);
const TIMEOUT_FAILED_CODES = new Set([
  'ETIMEDOUT',
  'ESOCKETTIMEDOUT',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT'
]);
const NETWORK_UNREACHABLE_CODES = new Set([
  'ECONNREFUSED',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ECONNRESET',
  'ECONNABORTED',
  'EPIPE',
  'UND_ERR_SOCKET'
]);

function collectNestedErrorSignals(err: unknown): Readonly<{
  codes: ReadonlySet<string>;
  names: ReadonlySet<string>;
  combinedText: string;
}> {
  const codes = new Set<string>();
  const names = new Set<string>();
  const texts: string[] = [];
  const visited = new Set<unknown>();

  const walk = (node: unknown, depth: number): void => {
    if (node === null || node === undefined || depth > 5 || visited.has(node)) return;
    if (typeof node === 'string') {
      if (node.trim()) texts.push(node.trim());
      return;
    }
    if (typeof node !== 'object') {
      texts.push(String(node));
      return;
    }
    visited.add(node);
    const rec = node as Record<string, unknown>;
    if (typeof rec.code === 'string' && rec.code.trim()) {
      const code = rec.code.trim().toUpperCase();
      codes.add(code);
      texts.push(code);
    }
    if (typeof rec.name === 'string' && rec.name.trim()) {
      const nm = rec.name.trim();
      names.add(nm);
      texts.push(nm);
    }
    if (typeof rec.message === 'string' && rec.message.trim()) {
      texts.push(rec.message.trim());
    }
    if ('cause' in rec && rec.cause !== undefined) {
      walk(rec.cause, depth + 1);
    }
    if (Array.isArray(rec.errors)) {
      for (const child of rec.errors) walk(child, depth + 1);
    }
  };

  walk(err, 0);
  return Object.freeze({
    codes,
    names,
    combinedText: texts.join(' ')
  });
}

export function classifySourceNetworkError(
  err: unknown,
  host = 'unknown'
): Readonly<{
  reason: string;
  failureKind: 'tls' | 'timeout' | 'network';
  diagnosticKind: Exclude<SourceReachabilityDiagnosticKind, 'ok'>;
}> {
  const { codes, names, combinedText } = collectNestedErrorSignals(err);

  for (const code of codes) {
    if (TLS_UNTRUSTED_CA_CODES.has(code)) {
      return Object.freeze({
        reason: TLS_UNTRUSTED_CA_REASON,
        failureKind: 'tls',
        diagnosticKind: 'tls-untrusted-ca'
      });
    }
  }
  if (
    /\[tls-untrusted-ca\]|\b(?:UNABLE_TO_VERIFY_LEAF_SIGNATURE|SELF_SIGNED_CERT_IN_CHAIN|DEPTH_ZERO_SELF_SIGNED_CERT|CERT_HAS_EXPIRED|ERR_TLS_CERT_ALTNAME_INVALID|UNABLE_TO_GET_ISSUER_CERT(?:_LOCALLY)?)\b|HTTPS 自签证书不受信任|self[-_ ]signed(?:\s+cert(?:ificate)?)?|unable to verify(?: the first| leaf)?(?: cert(?:ificate)?| signature)?|unable to get local issuer certificate|certificate has expired|hostname\/ip does not match certificate|cert(?:ificate)?\s+verify\s+failed|\b(?:tls|ssl)\b.*(?:cert|handshake|alert)/i.test(
      combinedText
    )
  ) {
    return Object.freeze({
      reason: TLS_UNTRUSTED_CA_REASON,
      failureKind: 'tls',
      diagnosticKind: 'tls-untrusted-ca'
    });
  }

  if (codes.has('UNAUTHENTICATED') || /\[auth-401\]|\bhttp\s*401\b|\breturned\s+401\b|\bunauthenticated\b/i.test(combinedText)) {
    return Object.freeze({
      reason: `凭据未授权或已过期 (${host} · HTTP 401)`,
      failureKind: 'network',
      diagnosticKind: 'auth-401'
    });
  }

  for (const code of codes) {
    if (DNS_FAILED_CODES.has(code)) {
      return Object.freeze({
        reason: `域名解析失败 (${host} · 请检查企业内网 DNS 或 VPN 连接)`,
        failureKind: 'network',
        diagnosticKind: 'dns-failed'
      });
    }
  }
  if (/\[dns-failed\]|\b(?:ENOTFOUND|EAI_AGAIN|EAI_FAIL|getaddrinfo)\b/i.test(combinedText)) {
    return Object.freeze({
      reason: `域名解析失败 (${host} · 请检查企业内网 DNS 或 VPN 连接)`,
      failureKind: 'network',
      diagnosticKind: 'dns-failed'
    });
  }

  for (const code of codes) {
    if (TIMEOUT_FAILED_CODES.has(code)) {
      return Object.freeze({
        reason: `服务未启动或不可达 (${host} · 连接超时)`,
        failureKind: 'timeout',
        diagnosticKind: 'timeout'
      });
    }
  }
  if (
    names.has('TimeoutError') ||
    names.has('AbortError') ||
    /\[timeout\]|\b(?:ETIMEDOUT|ESOCKETTIMEDOUT|UND_ERR_CONNECT_TIMEOUT|TimeoutError|AbortError)\b|timeout|timed?\s*out|aborted/i.test(
      combinedText
    )
  ) {
    return Object.freeze({
      reason: `服务未启动或不可达 (${host} · 连接超时)`,
      failureKind: 'timeout',
      diagnosticKind: 'timeout'
    });
  }

  for (const code of codes) {
    if (NETWORK_UNREACHABLE_CODES.has(code)) {
      return Object.freeze({
        reason: `服务未启动或不可达 (${host})`,
        failureKind: 'network',
        diagnosticKind: 'network-unreachable'
      });
    }
  }

  return Object.freeze({
    reason: `服务未启动或不可达 (${host})`,
    failureKind: 'network',
    diagnosticKind: 'network-unreachable'
  });
}

export function createReachabilityChecker(params: Readonly<{
  getTopology: () => Iterable<SourceTopologyInstance>;
  nowIso: () => string;
  ttlMs?: number;
  fetchImpl?: typeof globalThis.fetch;
}>) {
  const ttlMs = params.ttlMs ?? DEFAULT_REACHABILITY_TTL_MS;
  let cache: { expiresAtMs: number; signature: string; map: Readonly<Record<string, SourceReachabilityEntry>> } | undefined;
  let lastKnownMap: Readonly<Record<string, SourceReachabilityEntry>> = Object.freeze({});
  let inFlight: Promise<Readonly<Record<string, SourceReachabilityEntry>>> | undefined;

  async function checkTopologyReachability(options?: Readonly<{ force?: boolean }>): Promise<Readonly<Record<string, SourceReachabilityEntry>>> {
    const instances = [...params.getTopology()];
    if (instances.length === 0) return Object.freeze({});
    const force = options?.force === true;
    const sig = instances.map(inst => `${inst.sourceInstanceId}@${deriveBaseUrlFromTopology(inst) ?? inst.allowedHosts[0] ?? ''}`).join('|');
    if (!force && cache && cache.expiresAtMs > Date.now() && cache.signature === sig) return cache.map;
    if (!force && inFlight) return inFlight;

    const doFetch = params.fetchImpl ?? globalThis.fetch;
    const runProbe = async (): Promise<Readonly<Record<string, SourceReachabilityEntry>>> => {
      const entries = await Promise.all(
        instances.map(async (inst): Promise<readonly [string, SourceReachabilityEntry]> => {
          const startedAt = Date.now();
          const checkedAt = params.nowIso();
          const fallbackHost = inst.allowedHosts[0] ?? 'unknown';
          if (inst.pluginId === 'public.github' && !inst.scopeConfig?.baseUrl) {
            const ghes = resolveGitHubEnterpriseHost(fallbackHost);
            return [
              inst.sourceInstanceId,
              Object.freeze({
                reachable: true,
                latencyMs: 0,
                endpoint: ghes ? `https://${fallbackHost}/api/v3` : 'https://api.github.com',
                diagnosticKind: 'ok',
                checkedAt
              })
            ];
          }
          const baseUrl = deriveBaseUrlFromTopology(inst);
          if (!baseUrl) {
            return [
              inst.sourceInstanceId,
              Object.freeze({
                reachable: false,
                latencyMs: 0,
                endpoint: '',
                reason: `服务未启动或不可达 (${fallbackHost})`,
                failureKind: 'invalid-url',
                diagnosticKind: 'network-unreachable',
                checkedAt
              })
            ];
          }
          let parsed: URL;
          try { parsed = new URL(baseUrl); } catch (e) {
            void e;
            return [
              inst.sourceInstanceId,
              Object.freeze({
                reachable: false,
                latencyMs: 0,
                endpoint: baseUrl,
                reason: `服务未启动或不可达 (${fallbackHost})`,
                failureKind: 'invalid-url',
                diagnosticKind: 'network-unreachable',
                checkedAt
              })
            ];
          }
          const host = parsed.host || fallbackHost;
          const cleanPath = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
          const endpoint = `${parsed.origin}${cleanPath}`;
          try {
            const res = await doFetch(`${parsed.origin}${parsed.pathname || '/'}`, {
              method: 'GET',
              redirect: 'manual',
              signal: AbortSignal.timeout(1200)
            });
            try { await res.body?.cancel(); } catch (e) { void e; }
            const diagnosticKind: SourceReachabilityDiagnosticKind = res.status === 401 ? 'auth-401' : 'ok';
            return [
              inst.sourceInstanceId,
              Object.freeze({
                reachable: true,
                statusCode: res.status,
                latencyMs: Math.max(0, Date.now() - startedAt),
                endpoint,
                diagnosticKind,
                checkedAt
              })
            ];
          } catch (err) {
            const classified = classifySourceNetworkError(err, host);
            return [
              inst.sourceInstanceId,
              Object.freeze({
                reachable: false,
                latencyMs: Math.max(0, Date.now() - startedAt),
                endpoint,
                reason: classified.reason,
                failureKind: classified.failureKind,
                diagnosticKind: classified.diagnosticKind,
                checkedAt
              })
            ];
          }
        })
      );
      const out: Record<string, SourceReachabilityEntry> = {};
      for (const [id, entry] of entries) out[id] = entry;
      const frozen = Object.freeze(out);
      cache = { expiresAtMs: Date.now() + ttlMs, signature: sig, map: frozen };
      lastKnownMap = frozen;
      return frozen;
    };

    const promise = runProbe();
    if (!force) inFlight = promise;
    try { return await promise; } finally { if (inFlight === promise) inFlight = undefined; }
  }

  return Object.freeze({
    checkTopologyReachability,
    getLastReachability: () => lastKnownMap,
    invalidate: () => { cache = undefined; }
  });
}

export function sanitizeGitRemoteUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  let stripped = trimmed;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.password.length > 0) {
        parsed.username = '';
        parsed.password = '';
      } else if (parsed.username && /^(?:ghp|gho|ghu|ghs|ghr|glpat)[_-]/i.test(parsed.username)) {
        parsed.username = '';
      }
      stripped = parsed.toString();
    } catch (e) {
      void e;
      stripped = trimmed.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/\s]+@/i, '$1');
    }
  } else {
    stripped = trimmed
      .replace(/^[^/\s:@]+:[^/\s@]+@/, '')
      .replace(/^(?:ghp|gho|ghu|ghs|ghr|glpat)[_-][A-Za-z0-9_-]+@/i, '');
  }
  return scrubSecretText(stripped);
}

export function createWorkspaceGitInspector(fsOps: HostFsOps) {
  const gitInfoCache = new Map<string, { at: number; info: WorkspaceGitInfo }>();
  const runGit = (cwd: string, args: readonly string[]) =>
    execFileSync('git', [...args], { cwd, windowsHide: true, timeout: 1500, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

  function inspectWorkspaceGit(cwd: string): WorkspaceGitInfo {
    if (!cwd || !fsOps.existsSync(cwd)) return Object.freeze({ isGitRepo: false });
    const cached = gitInfoCache.get(cwd);
    const now = Date.now();
    if (cached && now - cached.at < 5000) return cached.info;
    try {
      const branch = scrubSecretText(runGit(cwd, ['branch', '--show-current']).trim());
      let rawRemoteUrl = '';
      try { rawRemoteUrl = runGit(cwd, ['config', '--get', 'remote.origin.url']).trim(); } catch (e) { void e; }
      const remoteUrl = rawRemoteUrl ? sanitizeGitRemoteUrl(rawRemoteUrl) : '';
      const repoName = remoteUrl
        ? scrubSecretText(
            remoteUrl
              .replace(/[?#].*$/, '')
              .replace(/\/+$/, '')
              .replace(/\.git$/i, '')
              .split(/[/:]/)
              .filter(Boolean)
              .pop() ?? ''
          ) || undefined
        : undefined;
      const info: WorkspaceGitInfo = Object.freeze({
        isGitRepo: true,
        ...(branch ? { branch } : {}),
        ...(remoteUrl ? { remoteUrl } : {}),
        ...(repoName ? { repoName } : {})
      });
      gitInfoCache.set(cwd, { at: now, info });
      return info;
    } catch (e) {
      void e;
      const info: WorkspaceGitInfo = Object.freeze({ isGitRepo: false });
      gitInfoCache.set(cwd, { at: now, info });
      return info;
    }
  }

  function inspectWorkspaceGitActivity(cwd: string): WorkspaceGitActivity {
    if (!cwd || !fsOps.existsSync(cwd)) return Object.freeze({ isGitRepo: false, changedFiles: Object.freeze([]) });
    try {
      const branch = scrubSecretText(runGit(cwd, ['branch', '--show-current']).trim());
      let latestCommitSha: string | undefined;
      let latestCommitSubject: string | undefined;
      try {
        const logLine = runGit(cwd, ['log', '-1', '--format=%H\x1f%s']).trim();
        if (logLine) {
          const [sha, subj] = logLine.split('\x1f');
          if (sha) latestCommitSha = sha.trim().slice(0, 12);
          if (subj) latestCommitSubject = scrubSecretText(subj.trim()).slice(0, 140);
        }
      } catch (e) { void e; }
      let changedFiles: string[] = [];
      try {
        changedFiles = runGit(cwd, ['status', '--porcelain']).split(/\r?\n/).map(l => l.slice(3).trim()).filter(Boolean).slice(0, 20);
      } catch (e) { void e; }
      return Object.freeze({
        isGitRepo: true,
        ...(branch ? { branch } : {}),
        ...(latestCommitSha ? { latestCommitSha } : {}),
        ...(latestCommitSubject ? { latestCommitSubject } : {}),
        changedFiles: Object.freeze(changedFiles)
      });
    } catch (e) {
      void e;
      return Object.freeze({ isGitRepo: false, changedFiles: Object.freeze([]) });
    }
  }

  return Object.freeze({ inspectWorkspaceGit, inspectWorkspaceGitActivity });
}
