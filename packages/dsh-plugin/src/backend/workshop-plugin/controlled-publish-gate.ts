// Controlled Auto-Create/Push/MR Publish Gate (R2-14, ADR-0007).
// Owned by `@worknerve/dsh-workshop-plugin` (`workshop-plugin/`): enforces
// Zero-Secret hard scanning, 5m single-use ProposalEnvelope TTL, TOCTOU digest
// lock, authenticated local owner confirmation, and Zero-Echo git credentials.

import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, relative, resolve } from 'node:path';
import {
  canonicalStableJson,
  findForbiddenSecretPath,
  scrubSecretText,
  SECRET_SCRUB_PATTERNS,
  type AdapterValidationReport,
  type ProposalEnvelope
} from '@worknerve/contracts/adapter-sdk';
import { FORBIDDEN_APPROVER_RE } from '../enterprise-runtime/asset-lifecycle.ts';

export type PublishGateMode = 'create-and-push' | 'branch-and-mr';

export type PublishGatePayload = Readonly<{
  mode: PublishGateMode; remoteUrl: string; projectPath: string; branchName: string; targetBranch: string; version: string;
  files: readonly string[]; filesChanged: number; added: number; removed: number; manifestDigest: string; repoTreeDigest: string;
  zeroSecretVerified: true; reversibilityNote: string; isDirectMainPush: boolean;
  validationSummary?: Readonly<{ passed: boolean; passedCases: number; totalCases: number }>;
}>;

export type ProposePublishInput = Readonly<{
  subject: string; authGeneration: number; spaceId?: string; sessionId?: string;
  repoDir: string; remoteUrl: string; projectPath: string; mode: PublishGateMode;
  branchName: string; targetBranch: string; version: string; validationReport?: AdapterValidationReport;
}>;

export type PublishGitCommandRunner = (
  args: readonly string[],
  cwd: string,
  env?: NodeJS.ProcessEnv,
  timeoutMs?: number
) => Promise<string>;

export type PublishGitExecRequest = Readonly<{
  repoDir: string; remoteUrl: string; projectPath: string; mode: PublishGateMode;
  branchName: string; targetBranch: string; version: string; manifestDigest: string; repoTreeDigest: string;
  token?: string; fetchImpl?: typeof fetch; execGitImpl?: PublishGitCommandRunner;
}>;

export type PublishGitExecResult =
  | Readonly<{ ok: true; remoteUrl: string; pullUrl: string; version: string; mrUrl?: string }>
  | Readonly<{ ok: false; error: Readonly<{ code: string; message: string }> }>;

export type PublishGitExecutor = (req: PublishGitExecRequest) => Promise<PublishGitExecResult>;

export type ConfirmPublishInput = Readonly<{
  proposalId: string; subject: string; authGeneration: number;
  confirmedByHuman: string; payloadHash?: string; token?: string;
  gitExecutor?: PublishGitExecutor; fetchImpl?: typeof fetch; execGitImpl?: PublishGitCommandRunner;
}>;

export type CancelPublishInput = Readonly<{ proposalId: string; subject: string }>;

export type ProposePublishResult =
  | Readonly<{ ok: true; proposal: ProposalEnvelope<PublishGatePayload> }>
  | Readonly<{ ok: false; status: number; error: Readonly<{ code: string; message: string; file?: string }> }>;

export type ConfirmPublishResult =
  | Readonly<{ ok: true; remoteUrl: string; pullUrl: string; version: string; mrUrl?: string; confirmedBy: string; manifestDigest: string; repoTreeDigest: string }>
  | Readonly<{ ok: false; status: number; error: Readonly<{ code: string; message: string }> }>;

export type CancelPublishResult =
  | Readonly<{ ok: true; cancelled: true; proposalId: string }>
  | Readonly<{ ok: false; status: number; error: Readonly<{ code: string; message: string }> }>;

export type ControlledPublishGateOptions = Readonly<{
  ttlMs?: number; nowMs?: () => number; defaultGitExecutor?: PublishGitExecutor;
  fetchImpl?: typeof fetch; execGitImpl?: PublishGitCommandRunner;
}>;

type StoredPublishProposal = {
  proposal: ProposalEnvelope<PublishGatePayload>; repoDir: string; expiresAtMs: number; consumed: boolean;
};

const DEFAULT_TTL_MS = 5 * 60 * 1000;
const MAX_STORED_PROPOSALS = 100;
const SHELL_META_RE = /["&|<>^%!]/;
const SKIP_DIRS = new Set(['.git', 'node_modules', '.worknerve']);
const SECRET_FILE_RE = /^(?:\.env(?:\..+)?|.*\.(?:pem|key|p12|pfx|jks|kdbx)|id_(?:rsa|dsa|ecdsa|ed25519)|credentials\.json|\.netrc|\.npmrc)$/i;
const SAFE_REF_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/;
const SAFE_PATH_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/;
const SAFE_VER_RE = /^v?[0-9A-Za-z][0-9A-Za-z._+-]{0,63}$/;
const HARDCODED_SECRET_RE =
  /\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|pat|password|passwd|client[_-]?secret|private[_-]?key|cookie|authorization)\b\s*[:=]\s*['"`][^'"`\r\n]{6,}['"`]/i;
const RAW_TOKEN_RE = /\b(?:glpat|ghp|gho|ghu|ghs|ghr|xoxb|xoxp)[_-][A-Za-z0-9_-]{8,}|\bgithub_pat_[A-Za-z0-9_]{12,}/;

const sha256Hex = (text: string): string => `sha256:${createHash('sha256').update(text, 'utf8').digest('hex')}`;
const fail = (status: number, code: string, message: string, file?: string) =>
  Object.freeze({ ok: false as const, status, error: Object.freeze({ code, message, ...(file ? { file } : {}) }) });

export function validateRemoteUrl(raw: string): string | undefined {
  const t = raw.trim();
  if (!t || t.startsWith('-') || /[\s\x00-\x1f\x7f]/.test(t)) return 'Invalid remoteUrl';
  if (SHELL_META_RE.test(t)) return 'Remote URL contains forbidden shell metacharacters';
  if (/^(?:file:|ext::|[a-z0-9+.-]+::)/i.test(t)) return 'Unsafe Git transport protocol';
  if (/[a-z]+:\/\/[^/\s:@]+:[^/\s@]+@/i.test(t)) return 'Embedded credentials in remoteUrl are forbidden';
  if (/^git@[A-Za-z0-9.-]+:[A-Za-z0-9._/-]+$/.test(t)) return t.includes('..') ? 'Path traversal in remoteUrl' : undefined;
  try {
    const u = new URL(t);
    if (!['https:', 'http:', 'ssh:'].includes(u.protocol)) return `Unsupported remoteUrl protocol: ${u.protocol}`;
    if (u.password || (u.protocol !== 'ssh:' && u.username)) return 'Embedded credentials in remoteUrl are forbidden';
    if (SHELL_META_RE.test(u.href)) return 'Remote URL contains forbidden shell metacharacters';
    return !u.hostname || u.pathname.includes('..') ? 'Invalid remoteUrl host or path' : undefined;
  } catch {
    return 'Malformed remoteUrl';
  }
}

function normalizeRemoteUrl(raw: string): string {
  const t = raw.trim();
  if (/^(?:https?|ssh):\/\//i.test(t)) {
    return new URL(t).href.replace(/\/+$/, '');
  }
  return t.replace(/\/+$/, '');
}

const isValidRef = (ref: string): boolean => {
  const t = ref.trim();
  return SAFE_REF_RE.test(t) && !t.includes('..') && !t.endsWith('/') && !t.endsWith('.lock');
};

function scanTextForSecrets(text: string, isJson: boolean): string | undefined {
  if (isJson) {
    try {
      const hit = findForbiddenSecretPath(JSON.parse(text));
      if (hit) return `json-secret:${hit}`;
    } catch { /* fall through */ }
  }
  const direct = findForbiddenSecretPath(text);
  if (direct) return `secret-pattern:${direct}`;
  if (RAW_TOKEN_RE.test(text)) return 'raw-token-literal';
  if (HARDCODED_SECRET_RE.test(text)) return 'hardcoded-secret-assignment';
  for (const pat of SECRET_SCRUB_PATTERNS) {
    if (pat.source.includes('set-cookie') && pat.source.includes('[:=]')) continue;
    if (new RegExp(pat.source, pat.flags.replace(/g/g, '')).test(text)) return 'shared-secret-pattern';
  }
  return undefined;
}

export function scanRepoForSecrets(repoDir: string): Readonly<
  | { ok: true; files: readonly string[]; totalLines: number; manifestDigest: string; repoTreeDigest: string }
  | { ok: false; file: string; reason: string }
> {
  const root = resolve(repoDir);
  if (!existsSync(root) || lstatSync(root).isSymbolicLink() || !lstatSync(root).isDirectory()) {
    return Object.freeze({ ok: false as const, file: '.', reason: 'repoDir must be an existing non-symlink directory' });
  }
  const files: string[] = [];
  const hashes: string[] = [];
  let totalLines = 0;

  const walk = (dir: string, depth: number): Readonly<{ file: string; reason: string }> | undefined => {
    if (depth > 8) return { file: relative(root, dir), reason: 'Directory nesting exceeds limit (8)' };
    for (const name of readdirSync(dir).sort()) {
      if (SKIP_DIRS.has(name)) continue;
      const full = join(dir, name);
      const rel = relative(root, full).replace(/\\/g, '/');
      const st = lstatSync(full);
      if (st.isSymbolicLink()) return { file: rel, reason: 'Symlinks are forbidden inside publishable repo' };
      if (st.isDirectory()) {
        const sub = walk(full, depth + 1);
        if (sub) return sub;
        continue;
      }
      if (!st.isFile()) continue;
      if (SECRET_FILE_RE.test(basename(name))) return { file: rel, reason: `Forbidden secret file: ${name}` };
      if (st.size > 4 * 1024 * 1024) return { file: rel, reason: 'File exceeds 4 MiB publish limit' };
      const text = readFileSync(full, 'utf8');
      const hit = scanTextForSecrets(text, name.toLowerCase().endsWith('.json'));
      if (hit) return { file: rel, reason: `Secret detected (${hit})` };
      files.push(rel);
      totalLines += text.length === 0 ? 0 : text.split(/\r?\n/).length;
      hashes.push(`${rel}:${sha256Hex(text)}`);
    }
    return undefined;
  };

  const err = walk(root, 0);
  if (err) return Object.freeze({ ok: false as const, file: err.file, reason: err.reason });
  const repoTreeDigest = sha256Hex(hashes.join('\n'));
  let manifestDigest = repoTreeDigest;
  const mf = join(root, 'manifest.json');
  if (existsSync(mf)) {
    try { manifestDigest = sha256Hex(canonicalStableJson(JSON.parse(readFileSync(mf, 'utf8')))); } catch { /* fallback */ }
  }
  return Object.freeze({ ok: true as const, files: Object.freeze(files), totalLines, manifestDigest, repoTreeDigest });
}

function execGit(args: readonly string[], cwd: string, env?: NodeJS.ProcessEnv, timeoutMs = 15_000): Promise<string> {
  return new Promise((res, rej) => {
    execFile(
      'git',
      [...args],
      { cwd, env: env ?? { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' }, timeout: timeoutMs, maxBuffer: 2 * 1024 * 1024, encoding: 'utf8', windowsHide: true },
      (err, stdout, stderr) => err ? rej(new Error(scrubSecretText(String(stderr || err.message)).trim().slice(0, 320))) : res(String(stdout ?? ''))
    );
  });
}

async function computeDiffSummary(repoDir: string, fileCount: number, totalLines: number) {
  if (!existsSync(join(repoDir, '.git'))) return Object.freeze({ filesChanged: fileCount, added: totalLines, removed: 0 });
  try {
    const changed = (await execGit(['status', '--porcelain'], repoDir, undefined, 5_000)).split(/\r?\n/).filter(l => l.trim().length > 0);
    const numstat = await execGit(['diff', '--numstat', 'HEAD'], repoDir, undefined, 5_000).catch(() => '');
    let added = 0, removed = 0;
    for (const line of numstat.split(/\r?\n/)) {
      const [a, r] = line.trim().split(/\s+/);
      if (Number.isFinite(Number(a))) added += Number(a);
      if (Number.isFinite(Number(r))) removed += Number(r);
    }
    return Object.freeze({ filesChanged: changed.length || fileCount, added: added || (changed.length === 0 ? totalLines : 0), removed });
  } catch {
    return Object.freeze({ filesChanged: fileCount, added: totalLines, removed: 0 });
  }
}

export function deriveGitLabApiBaseUrl(remoteUrl: string, projectPath: string): string {
  const u = new URL(remoteUrl.replace(/\/+$/, ''));
  const cleanPath = u.pathname.replace(/\.git$/i, '').replace(/\/+$/, '');
  const suffix = `/${projectPath.replace(/^\/+|\/+$/g, '')}`;
  const subPath = cleanPath.toLowerCase().endsWith(suffix.toLowerCase())
    ? cleanPath.slice(0, cleanPath.length - suffix.length)
    : '';
  return `${u.origin}${subPath}/api/v4`;
}

export function createEphemeralGitEnv(token?: string): Readonly<{ env: NodeJS.ProcessEnv; cleanup: () => void }> {
  const baseEnv: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' };
  const clean = token?.trim();
  if (!clean) return Object.freeze({ env: baseEnv, cleanup: () => {} });
  const dir = mkdtempSync(join(tmpdir(), 'wn-pub-askpass-'));
  const isWin = process.platform === 'win32';
  const script = join(dir, isWin ? 'askpass.cmd' : 'askpass.sh');
  writeFileSync(
    script,
    isWin
      ? '@echo off\r\nsetlocal DisableDelayedExpansion\r\nset "WN_PROMPT=%~1"\r\nsetlocal EnableDelayedExpansion\r\nif not defined WN_PROMPT (\r\n  echo(!WN_PUB_TOKEN!\r\n  exit /b 0\r\n)\r\nset "WN_PROMPT=!WN_PROMPT:"=!"\r\nif /I not "!WN_PROMPT:Username=!"=="!WN_PROMPT!" (\r\n  echo(oauth2\r\n) else (\r\n  echo(!WN_PUB_TOKEN!\r\n)\r\n'
      : '#!/bin/sh\ncase "$1" in *[Uu]sername*) printf "%s\\n" "oauth2" ;; *) printf "%s\\n" "$WN_PUB_TOKEN" ;; esac\n',
    { encoding: 'utf8', mode: 0o700 }
  );
  return Object.freeze({
    env: { ...baseEnv, GIT_ASKPASS: script, WN_PUB_TOKEN: clean },
    cleanup: () => { try { rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ } }
  });
}

async function ensureRemoteRepository(
  req: PublishGitExecRequest,
  cleanRemote: string,
  fetchFn: typeof fetch
): Promise<Readonly<{ ok: true; created: boolean } | { ok: false; message: string }>> {
  const token = req.token?.trim();
  if (!token || !/^https?:\/\//i.test(cleanRemote)) {
    return Object.freeze({ ok: true as const, created: false });
  }
  const u = new URL(cleanRemote);
  const host = u.hostname.toLowerCase();
  const isGitHub = host === 'github.com' || host.endsWith('.github.com');
  const cleanPath = req.projectPath.replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '');
  const segments = cleanPath.split('/').filter(Boolean);
  const repoName = segments[segments.length - 1] ?? cleanPath;
  const ownerOrNamespace = segments.length > 1 ? segments.slice(0, -1).join('/') : '';

  if (isGitHub) {
    const apiBase = host === 'github.com' ? 'https://api.github.com' : `${u.origin}/api/v3`;
    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`
    };
    const body = JSON.stringify({ name: repoName, private: true });
    let res = ownerOrNamespace
      ? await fetchFn(`${apiBase}/orgs/${encodeURIComponent(ownerOrNamespace)}/repos`, {
          method: 'POST',
          headers,
          body,
          signal: AbortSignal.timeout(10_000)
        })
      : await fetchFn(`${apiBase}/user/repos`, {
          method: 'POST',
          headers,
          body,
          signal: AbortSignal.timeout(10_000)
        });
    if (ownerOrNamespace && res.status === 404) {
      res = await fetchFn(`${apiBase}/user/repos`, {
        method: 'POST',
        headers,
        body,
        signal: AbortSignal.timeout(10_000)
      });
    }
    if (res.ok || res.status === 409) {
      return Object.freeze({ ok: true as const, created: res.ok });
    }
    const errText = await res.text().catch(() => '');
    if (res.status === 422 && /already exists/i.test(errText)) {
      return Object.freeze({ ok: true as const, created: false });
    }
    return Object.freeze({
      ok: false as const,
      message: scrubSecretText(`GitHub repository creation failed (${res.status}): ${errText.slice(0, 200)}`)
    });
  }

  const apiBase = deriveGitLabApiBaseUrl(cleanRemote, req.projectPath);
  let resolvedNamespaceId: number | undefined;
  if (ownerOrNamespace) {
    try {
      const nsRes = await fetchFn(`${apiBase}/namespaces?search=${encodeURIComponent(ownerOrNamespace)}`, {
        method: 'GET',
        headers: { 'PRIVATE-TOKEN': token },
        signal: AbortSignal.timeout(10_000)
      });
      if (nsRes.ok) {
        const list = (await nsRes.json().catch(() => undefined)) as Array<{ id?: unknown; full_path?: unknown; path?: unknown }> | undefined;
        if (Array.isArray(list)) {
          const targetLower = ownerOrNamespace.toLowerCase();
          const hit = list.find(
            item =>
              typeof item?.id === 'number' &&
              Number.isSafeInteger(item.id) &&
              (String(item.full_path ?? '').toLowerCase() === targetLower ||
                (!ownerOrNamespace.includes('/') && String(item.path ?? '').toLowerCase() === targetLower))
          );
          if (hit && typeof hit.id === 'number') {
            resolvedNamespaceId = hit.id;
          }
        }
      }
    } catch {
      /* fallback to namespace_path if namespaces endpoint is unavailable */
    }
  }
  const res = await fetchFn(`${apiBase}/projects`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'PRIVATE-TOKEN': token
    },
    body: JSON.stringify({
      name: repoName,
      path: repoName,
      ...(resolvedNamespaceId !== undefined
        ? { namespace_id: resolvedNamespaceId }
        : ownerOrNamespace
          ? { namespace_path: ownerOrNamespace }
          : {}),
      visibility: 'private'
    }),
    signal: AbortSignal.timeout(10_000)
  });
  if (res.ok || res.status === 409) {
    return Object.freeze({ ok: true as const, created: res.ok });
  }
  const errText = await res.text().catch(() => '');
  if (res.status === 400 && /already been taken|already exists/i.test(errText)) {
    return Object.freeze({ ok: true as const, created: false });
  }
  return Object.freeze({
    ok: false as const,
    message: scrubSecretText(`GitLab project creation failed (${res.status}): ${errText.slice(0, 200)}`)
  });
}

async function runDefaultGitPublish(req: PublishGitExecRequest): Promise<PublishGitExecResult> {
  const remoteErr = validateRemoteUrl(req.remoteUrl);
  if (remoteErr) {
    return Object.freeze({ ok: false as const, error: Object.freeze({ code: 'invalid-data', message: remoteErr }) });
  }
  const rescan = scanRepoForSecrets(req.repoDir);
  if (!rescan.ok) return Object.freeze({ ok: false as const, error: Object.freeze({ code: 'secret-detected', message: `Pre-push Zero-Secret blocked ${rescan.file}: ${rescan.reason}` }) });
  if (rescan.repoTreeDigest !== req.repoTreeDigest || rescan.manifestDigest !== req.manifestDigest) {
    return Object.freeze({ ok: false as const, error: Object.freeze({ code: 'toctou-mismatch', message: 'Repository contents changed since publish proposal (TOCTOU guard); please re-propose before pushing' }) });
  }
  const fetchFn = req.fetchImpl ?? globalThis.fetch;
  const runGit = req.execGitImpl ?? execGit;
  const cleanRemote = normalizeRemoteUrl(req.remoteUrl);
  const auth = createEphemeralGitEnv(req.token);
  try {
    if (req.mode === 'create-and-push' && /^https?:\/\//i.test(cleanRemote) && req.token?.trim()) {
      const ensured = await ensureRemoteRepository(req, cleanRemote, fetchFn);
      if (!ensured.ok) {
        return Object.freeze({ ok: false as const, error: Object.freeze({ code: 'remote-create-failed', message: ensured.message }) });
      }
    }
    await runGit(existsSync(join(req.repoDir, '.git')) ? ['checkout', '-B', req.branchName] : ['init', '-b', req.branchName], req.repoDir, auth.env);
    await runGit(['add', '-A'], req.repoDir, auth.env);
    if ((await runGit(['status', '--porcelain'], req.repoDir, auth.env)).trim()) {
      await runGit(['-c', 'user.name=WorkNerve Owner', '-c', 'user.email=owner@worknerve.local', 'commit', '-m', `chore(adapter): publish ${req.version}`], req.repoDir, auth.env);
    }
    const pullUrl = cleanRemote.endsWith('.git') ? cleanRemote : `${cleanRemote}.git`;
    await runGit(['push', pullUrl, `HEAD:refs/heads/${req.branchName}`], req.repoDir, auth.env);

    let mrUrl: string | undefined;
    if (req.mode === 'branch-and-mr' && /^https?:\/\//i.test(cleanRemote) && req.token?.trim()) {
      const apiBase = deriveGitLabApiBaseUrl(cleanRemote, req.projectPath);
      const mrRes = await fetchFn(`${apiBase}/projects/${encodeURIComponent(req.projectPath)}/merge_requests`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'PRIVATE-TOKEN': req.token.trim() },
        body: JSON.stringify({ source_branch: req.branchName, target_branch: req.targetBranch, title: `WorkNerve Adapter ${req.version}` }),
        signal: AbortSignal.timeout(10_000)
      });
      if (mrRes.ok) {
        const parsed = (await mrRes.json().catch(() => undefined)) as { web_url?: unknown } | undefined;
        if (typeof parsed?.web_url === 'string') mrUrl = parsed.web_url;
      }
    }
    return Object.freeze({ ok: true as const, remoteUrl: cleanRemote, pullUrl, version: req.version, ...(mrUrl ? { mrUrl } : {}) });
  } catch (err) {
    return Object.freeze({ ok: false as const, error: Object.freeze({ code: 'publish-failed', message: scrubSecretText(err instanceof Error ? err.message : String(err)) }) });
  } finally {
    auth.cleanup();
  }
}

export function createControlledPublishGate(options: ControlledPublishGateOptions = {}) {
  const ttlMs = Math.max(1_000, Math.min(options.ttlMs ?? DEFAULT_TTL_MS, 15 * 60 * 1000));
  const nowMs = options.nowMs ?? (() => Date.now());
  const defaultExecutor = options.defaultGitExecutor ?? runDefaultGitPublish;
  const proposals = new Map<string, StoredPublishProposal>();

  function pruneProposals(): void {
    const now = nowMs();
    for (const [id, rec] of proposals.entries()) {
      if (now > rec.expiresAtMs) proposals.delete(id);
    }
    if (proposals.size > MAX_STORED_PROPOSALS) {
      for (const [id, rec] of proposals.entries()) {
        if (proposals.size <= MAX_STORED_PROPOSALS) break;
        if (rec.consumed) proposals.delete(id);
      }
    }
    if (proposals.size > MAX_STORED_PROPOSALS) {
      for (const id of proposals.keys()) {
        if (proposals.size <= MAX_STORED_PROPOSALS) break;
        proposals.delete(id);
      }
    }
  }

  async function proposePublish(input: ProposePublishInput): Promise<ProposePublishResult> {
    pruneProposals();
    const subject = input.subject?.trim() ?? '';
    if (!subject || FORBIDDEN_APPROVER_RE.test(subject)) return fail(403, 'forbidden', 'Authenticated local human subject is required');
    if (!Number.isSafeInteger(input.authGeneration) || input.authGeneration < 0) return fail(400, 'invalid-data', 'Valid authGeneration is required');
    if (input.mode !== 'create-and-push' && input.mode !== 'branch-and-mr') return fail(400, 'invalid-data', 'mode must be "create-and-push" or "branch-and-mr"');
    const remoteErr = validateRemoteUrl(input.remoteUrl ?? '');
    if (remoteErr) return fail(400, 'invalid-data', remoteErr);
    const normalizedRemote = normalizeRemoteUrl(input.remoteUrl);
    const projectPath = (input.projectPath ?? '').trim();
    if (!SAFE_PATH_RE.test(projectPath) || projectPath.includes('..')) return fail(400, 'invalid-data', 'Invalid projectPath');
    if (!isValidRef(input.branchName ?? '') || !isValidRef(input.targetBranch ?? '')) return fail(400, 'invalid-data', 'Invalid branchName or targetBranch');
    const version = (input.version ?? '').trim();
    if (!SAFE_VER_RE.test(version)) return fail(400, 'invalid-data', 'Invalid version');
    if (input.validationReport && findForbiddenSecretPath(input.validationReport)) return fail(422, 'secret-detected', 'Forbidden secret in validationReport');

    const scan = scanRepoForSecrets(input.repoDir);
    if (!scan.ok) return fail(422, 'secret-detected', `发布前零凭据扫描拦截：${scan.file} (${scan.reason})`, scan.file);

    const diff = await computeDiffSummary(input.repoDir, scan.files.length, scan.totalLines);
    const branchName = input.branchName.trim();
    const targetBranch = input.targetBranch.trim();
    const isDirectMainPush = input.mode === 'create-and-push' || branchName === targetBranch;
    const reversibilityNote = input.mode === 'branch-and-mr' && !isDirectMainPush
      ? '远端新建分支与 MR，不改动主分支，可随时关闭或删除远端分支'
      : '将直接推送到远端仓库目标分支；推送后远端历史不可自动撤销';

    const payload: PublishGatePayload = Object.freeze({
      mode: input.mode, remoteUrl: normalizedRemote, projectPath, branchName, targetBranch, version,
      files: scan.files, filesChanged: diff.filesChanged, added: diff.added, removed: diff.removed,
      manifestDigest: scan.manifestDigest, repoTreeDigest: scan.repoTreeDigest,
      zeroSecretVerified: true as const, reversibilityNote, isDirectMainPush,
      ...(input.validationReport
        ? { validationSummary: Object.freeze({ passed: input.validationReport.passed, passedCases: input.validationReport.passedCases, totalCases: input.validationReport.totalCases }) }
        : {})
    });

    const expiresAtMs = nowMs() + ttlMs;
    const proposalId = `pub-${randomUUID()}`;
    const proposal: ProposalEnvelope<PublishGatePayload> = Object.freeze({
      proposalId, kind: 'publish-gate' as const, subject, spaceId: input.spaceId?.trim() || 's_root',
      authGeneration: input.authGeneration, ...(input.sessionId ? { sessionId: input.sessionId } : {}),
      expiresAt: new Date(expiresAtMs).toISOString(),
      summary: input.mode === 'branch-and-mr'
        ? `推送分支 ${branchName} 并创建合并请求 → ${projectPath} (${targetBranch})`
        : `新建仓库并推送 ${version} → ${projectPath} (${branchName})`,
      payloadHash: sha256Hex(canonicalStableJson(payload)),
      payload
    });

    proposals.set(proposalId, { proposal, repoDir: resolve(input.repoDir), expiresAtMs, consumed: false });
    pruneProposals();
    return Object.freeze({ ok: true as const, proposal });
  }

  function cancelPublish(input: CancelPublishInput): CancelPublishResult {
    pruneProposals();
    const proposalId = input.proposalId?.trim() ?? '';
    const record = proposals.get(proposalId);
    if (!record) return fail(404, 'not-found', 'Publish proposal not found');
    const subject = input.subject?.trim() ?? '';
    if (!subject || subject !== record.proposal.subject) return fail(403, 'forbidden', 'Subject does not match publish proposal owner');
    if (record.consumed) return fail(409, 'replay-rejected', 'Publish proposal has already been finalized');
    record.consumed = true;
    proposals.delete(proposalId);
    return Object.freeze({ ok: true as const, cancelled: true as const, proposalId });
  }

  async function confirmPublish(input: ConfirmPublishInput): Promise<ConfirmPublishResult> {
    const proposalId = input.proposalId?.trim() ?? '';
    const record = proposals.get(proposalId);
    if (!record) {
      pruneProposals();
      return fail(404, 'not-found', 'Publish proposal not found');
    }
    if (record.consumed) {
      pruneProposals();
      return fail(409, 'replay-rejected', 'Publish proposal is single-use and already consumed');
    }
    if (nowMs() > record.expiresAtMs) {
      proposals.delete(proposalId);
      pruneProposals();
      return fail(410, 'expired', 'Publish proposal has expired (5-minute TTL)');
    }
    const subject = input.subject?.trim() ?? '';
    if (!subject || subject !== record.proposal.subject) return fail(403, 'forbidden', 'Subject does not match publish proposal owner');
    if (input.authGeneration !== record.proposal.authGeneration) return fail(403, 'forbidden', 'Auth generation mismatch; re-propose after auth refresh');
    const approver = input.confirmedByHuman?.trim() ?? '';
    if (!approver || FORBIDDEN_APPROVER_RE.test(approver) || (approver !== subject && approver !== `owner:${subject}`)) {
      return fail(403, 'forbidden', 'Authenticated local owner identity confirmation is required');
    }
    const expectedHash = sha256Hex(canonicalStableJson(record.proposal.payload));
    if (expectedHash !== record.proposal.payloadHash) return fail(409, 'integrity-error', 'Publish proposal payload hash mismatch');
    if (typeof input.payloadHash === 'string' && input.payloadHash.trim().length > 0 && input.payloadHash.trim() !== record.proposal.payloadHash) {
      return fail(409, 'integrity-error', 'Submitted payloadHash does not match staged publish proposal');
    }

    const p = record.proposal.payload;
    const precheck = scanRepoForSecrets(record.repoDir);
    if (!precheck.ok) {
      record.consumed = true;
      pruneProposals();
      return fail(422, 'secret-detected', `Pre-push Zero-Secret blocked ${precheck.file}: ${precheck.reason}`);
    }
    if (precheck.repoTreeDigest !== p.repoTreeDigest || precheck.manifestDigest !== p.manifestDigest) {
      record.consumed = true;
      pruneProposals();
      return fail(409, 'toctou-mismatch', 'Repository contents changed since publish proposal (TOCTOU guard); please re-propose before pushing');
    }

    record.consumed = true;
    pruneProposals();
    const effectiveFetch = input.fetchImpl ?? options.fetchImpl;
    const effectiveExecGit = input.execGitImpl ?? options.execGitImpl;
    const execRes = await (input.gitExecutor ?? defaultExecutor)({
      repoDir: record.repoDir, remoteUrl: p.remoteUrl, projectPath: p.projectPath, mode: p.mode,
      branchName: p.branchName, targetBranch: p.targetBranch, version: p.version,
      manifestDigest: p.manifestDigest, repoTreeDigest: p.repoTreeDigest,
      ...(input.token ? { token: input.token } : {}),
      ...(effectiveFetch ? { fetchImpl: effectiveFetch } : {}),
      ...(effectiveExecGit ? { execGitImpl: effectiveExecGit } : {})
    });
    if (!execRes.ok) return fail(execRes.error.code === 'toctou-mismatch' ? 409 : 500, execRes.error.code, scrubSecretText(execRes.error.message));

    return Object.freeze({
      ok: true as const, remoteUrl: execRes.remoteUrl, pullUrl: execRes.pullUrl, version: execRes.version,
      ...(execRes.mrUrl ? { mrUrl: execRes.mrUrl } : {}), confirmedBy: approver,
      manifestDigest: p.manifestDigest, repoTreeDigest: p.repoTreeDigest
    });
  }

  return Object.freeze({ proposePublish, confirmPublish, cancelPublish, getProposalCount: () => proposals.size });
}
