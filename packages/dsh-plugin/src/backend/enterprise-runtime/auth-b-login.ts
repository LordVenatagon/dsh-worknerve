// Lean Everyday Auth-B SSO Interactive & Silent Cookie Login Helper (ADR-0005).
// Lives inside `@worknerve/dsh-plugin` (`enterprise-runtime/`) with ZERO
// Workshop L0/L1/L2 DOM/network exploration, ZERO `stripTypeScriptTypes`, and
// ZERO `adapter-packager` dependencies.
//
// Also implements Windows file-lock-safe `browser-profiles/<subject>/` deletion
// (`purgeBrowserProfileSafe`) with durable `.pending-purge-<hash>.json`
// tombstones and startup inactive/tombstoned profile sweeping
// (`sweepInactiveBrowserProfiles`).

import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
  type Dirent
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';

export type WorkNerveAgentBannerOptions = Readonly<{
  mode: 'workshop-explore' | 'member-sso';
  label?: string;
  loggedIn?: boolean;
}>;

export type AuthBCapturedHostCookies = Readonly<{
  cookieHeader: string;
  expiresAt: string;
}>;

export type AuthBLoginOptions = Readonly<{
  url: string;
  loginUrl?: string;
  label?: string;
  additionalUrls?: readonly string[];
  persistentProfileDir?: string;
  cookieDomainFilter?: string;
  waitForCookieNames?: readonly string[];
  executablePath?: string;
  timeoutMs?: number;
  headed?: boolean;
}>;

export type AuthBLoginResult = Readonly<{
  ok: boolean;
  mode: 'headed-login' | 'silent-headless-refresh';
  timedOut?: boolean;
  browserClosed?: boolean;
  loginRequired?: boolean;
  browserPath?: string;
  finalUrl?: string;
  pageTitle?: string;
  capturedCookieHeader?: string;
  capturedCookieExpiresAt?: string;
  capturedCookiesByHost?: Readonly<Record<string, AuthBCapturedHostCookies>>;
  error?: string;
}>;

export type BrowserProfilePurgeResult = Readonly<{
  subject: string;
  profileDir: string;
  purged: boolean;
  tombstoned: boolean;
  tombstonePath?: string;
  attempts: number;
  lastError?: string;
}>;

export type BrowserProfileSweepResult = Readonly<{
  sweptProfiles: readonly string[];
  remainingTombstones: readonly string[];
}>;

type CdpWebSocketEvent = Readonly<{
  data?: unknown;
  message?: string;
}>;

type CdpWebSocketLike = {
  readyState: number;
  send(data: string): void;
  close(): void;
  addEventListener(type: 'open' | 'message' | 'error' | 'close', listener: (ev: CdpWebSocketEvent) => void): void;
  removeEventListener(type: 'open' | 'message' | 'error' | 'close', listener: (ev: CdpWebSocketEvent) => void): void;
};

type CdpWebSocketCtor = new (url: string) => CdpWebSocketLike;

type CdpCookie = Readonly<{
  name: string;
  value: string;
  domain: string;
  path?: string;
  expires?: number;
  httpOnly?: boolean;
  secure?: boolean;
}>;

const TOMBSTONE_PREFIX = '.pending-purge-';
const TOMBSTONE_SUFFIX = '.json';
const PROFILE_REVOKED_MARKER = '.revoked-tombstone';
const DEFAULT_HEADED_LOGIN_TIMEOUT_MS = 180_000;
const DEFAULT_SILENT_REFRESH_TIMEOUT_MS = 8_000;
const DEFAULT_SESSION_COOKIE_TTL_MS = 8 * 60 * 60 * 1000;
const WORKNERVE_AGENT_TITLE_PREFIX = '[WorkNerve Agent] ';
const AUTH_B_LOGIN_URL_RE = /(?:login|signin|sign-in|sso|(?:^|[/?#&._-])o?auth2?(?:$|[/?#&._-])|authenticate)/i;

function stripWorkNerveAgentTitlePrefix(rawTitle: string): string {
  return String(rawTitle || '').replace(/^\[WorkNerve Agent\]\s*/i, '');
}

function isAuthBLoginLikeUrl(rawUrl: string | undefined): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    return AUTH_B_LOGIN_URL_RE.test(`${parsed.pathname}${parsed.search}${parsed.hash}`);
  } catch {
    return AUTH_B_LOGIN_URL_RE.test(rawUrl);
  }
}

/**
 * Builds a self-contained, zero-dependency browser script injected via CDP
 * `Page.addScriptToEvaluateOnNewDocument` and `Runtime.evaluate` for headed
 * `[WorkNerve Agent]` sessions (both Workshop exploration and Member Auth-B SSO).
 *
 * - Prefixes `document.title` with `[WorkNerve Agent] ` and keeps it via a
 *   lightweight `MutationObserver` on `<title>` / `<head>` for instant Taskbar & Alt+Tab recognition.
 * - Mounts an isolated fixed-top Shadow DOM observation banner (`#worknerve-agent-overlay-host`,
 *   `z-index: 2147483647`) pushing `document.body` padding-top by `38px` once without breaking forms.
 */
export function buildWorkNerveAgentBannerScript(options: WorkNerveAgentBannerOptions): string {
  const mode = options.mode === 'member-sso' ? 'member-sso' : 'workshop-explore';
  const safeLabel = typeof options.label === 'string' ? options.label.trim().slice(0, 60) : '';
  const loggedIn = options.loggedIn === true;

  return `(() => {
  try {
    const w = window;
    const PREFIX = ${JSON.stringify(WORKNERVE_AGENT_TITLE_PREFIX)};
    const HOST_ID = 'worknerve-agent-overlay-host';
    const nextState = {
      mode: ${JSON.stringify(mode)},
      label: ${JSON.stringify(safeLabel)},
      loggedIn: ${JSON.stringify(loggedIn)}
    };
    w.__worknerveAgentBannerState = nextState;

    const ensureTitlePrefix = () => {
      try {
        const cur = String(document.title || '');
        if (!cur.startsWith('[WorkNerve Agent]')) {
          document.title = cur.trim() ? (PREFIX + cur) : '[WorkNerve Agent]';
        }
      } catch {}
    };

    const bindTitleObserver = () => {
      ensureTitlePrefix();
      try {
        const titleEl = document.querySelector('head > title') || document.querySelector('title');
        if (titleEl && w.__worknerveObservedTitleEl !== titleEl) {
          if (w.__worknerveTitleObserver) {
            try { w.__worknerveTitleObserver.disconnect(); } catch {}
          }
          const titleObs = new MutationObserver(() => ensureTitlePrefix());
          titleObs.observe(titleEl, { childList: true, characterData: true, subtree: true });
          w.__worknerveTitleObserver = titleObs;
          w.__worknerveObservedTitleEl = titleEl;
        }
        const headEl = document.head;
        if (headEl && !w.__worknerveHeadObserver) {
          const headObs = new MutationObserver(() => {
            ensureTitlePrefix();
            const currentTitle = document.querySelector('head > title') || document.querySelector('title');
            if (currentTitle && w.__worknerveObservedTitleEl !== currentTitle) {
              bindTitleObserver();
            }
          });
          headObs.observe(headEl, { childList: true });
          w.__worknerveHeadObserver = headObs;
        }
      } catch {}
    };

    const applyBodyOffset = () => {
      try {
        const body = document.body;
        if (!body || body.dataset.worknerveBannerPadded === '1') return;
        const computed = w.getComputedStyle ? parseFloat(w.getComputedStyle(body).paddingTop || '0') : 0;
        const base = Number.isFinite(computed) && computed >= 0 ? computed : 0;
        body.dataset.worknerveBannerPadded = '1';
        body.style.paddingTop = (base + 38) + 'px';
      } catch {}
    };

    const renderBanner = () => {
      try {
        const state = w.__worknerveAgentBannerState || nextState;
        const mountRoot = document.body || document.documentElement;
        if (!mountRoot) return;
        applyBodyOffset();

        let host = document.getElementById(HOST_ID);
        if (!host) {
          host = document.createElement('div');
          host.id = HOST_ID;
          host.setAttribute('data-worknerve-agent-banner', '1');
          host.style.cssText = [
            'position:fixed !important',
            'top:0 !important',
            'left:0 !important',
            'right:0 !important',
            'height:38px !important',
            'z-index:2147483647 !important',
            'pointer-events:auto !important',
            'margin:0 !important',
            'padding:0 !important',
            'border:0 !important',
            'background:transparent !important',
            'display:block !important'
          ].join(';');
          mountRoot.appendChild(host);
        } else if (document.body && host.parentNode !== document.body) {
          document.body.appendChild(host);
        }

        const shadow = host.shadowRoot || host.attachShadow({ mode: 'open' });
        while (shadow.firstChild) shadow.removeChild(shadow.firstChild);

        const style = document.createElement('style');
        style.textContent = [
          ':host { all: initial; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; }',
          '.bar { box-sizing: border-box; width: 100%; height: 38px; display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 0 14px; background: linear-gradient(90deg, #0f172a 0%, #1e293b 100%); color: #f8fafc; border-bottom: 1px solid rgba(148, 163, 184, 0.28); box-shadow: 0 2px 10px rgba(15, 23, 42, 0.35); font-size: 12.5px; line-height: 1; user-select: none; }',
          '.left, .right { display: flex; align-items: center; gap: 8px; min-width: 0; }',
          '.dot { width: 8px; height: 8px; border-radius: 999px; flex: 0 0 auto; }',
          '.dot.amber { background: #f59e0b; box-shadow: 0 0 0 3px rgba(245, 158, 11, 0.24); }',
          '.dot.jade { background: #14b8a6; box-shadow: 0 0 0 3px rgba(20, 184, 166, 0.26); }',
          '.badge { font-weight: 700; font-size: 11.5px; letter-spacing: 0.02em; padding: 4px 7px; border-radius: 5px; background: rgba(56, 189, 248, 0.16); color: #7dd3fc; border: 1px solid rgba(125, 211, 252, 0.3); flex: 0 0 auto; }',
          '.target { font-size: 11.5px; color: #cbd5e1; padding: 3px 6px; border-radius: 4px; background: rgba(148, 163, 184, 0.14); max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 0 0 auto; }',
          '.msg { color: #e2e8f0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
          '.guard { font-size: 11.5px; color: #fcd34d; padding: 4px 8px; border-radius: 999px; background: rgba(245, 158, 11, 0.14); border: 1px solid rgba(245, 158, 11, 0.32); white-space: nowrap; flex: 0 0 auto; }',
          '.done-btn { cursor: pointer; font-family: inherit; font-size: 12px; font-weight: 600; color: #042f2e; background: #2dd4bf; border: 1px solid #5eead4; border-radius: 6px; padding: 5px 10px; white-space: nowrap; transition: opacity 0.15s ease; }',
          '.done-btn:hover { background: #5eead4; }',
          '.done-btn:disabled { opacity: 0.65; cursor: default; }'
        ].join('\\n');

        const bar = document.createElement('div');
        bar.className = 'bar';
        bar.setAttribute('data-banner-state', state.loggedIn ? 'logged-in' : 'waiting-login');

        const left = document.createElement('div');
        left.className = 'left';

        const dot = document.createElement('span');
        dot.className = 'dot ' + (state.loggedIn ? 'jade' : 'amber');
        left.appendChild(dot);

        const badge = document.createElement('span');
        badge.className = 'badge';
        badge.textContent = 'WorkNerve Agent';
        left.appendChild(badge);

        if (state.label) {
          const target = document.createElement('span');
          target.className = 'target';
          target.textContent = state.label;
          left.appendChild(target);
        }

        const msg = document.createElement('span');
        msg.className = 'msg';
        if (state.loggedIn) {
          msg.textContent = state.mode === 'member-sso'
            ? '已捕获登录态 · 正在保存本地只读会话（可点右侧完成）'
            : '已捕获登录态 · 正在自动录制业务接口（可点列表页或点右侧完成）';
        } else {
          msg.textContent = '等待你手动完成 SSO 登录（不会自动填密或提交）';
        }
        left.appendChild(msg);

        const right = document.createElement('div');
        right.className = 'right';

        if (state.loggedIn) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'done-btn';
          btn.textContent = w.__worknerveCaptureDone ? '正在关闭…' : '完成采集并关闭';
          btn.disabled = Boolean(w.__worknerveCaptureDone);
          btn.addEventListener('click', (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            w.__worknerveCaptureDone = true;
            btn.disabled = true;
            btn.textContent = '正在关闭…';
          });
          right.appendChild(btn);
        } else {
          const guard = document.createElement('span');
          guard.className = 'guard';
          guard.textContent = '只读 · 拦截写操作';
          right.appendChild(guard);
        }

        bar.appendChild(left);
        bar.appendChild(right);
        shadow.appendChild(style);
        shadow.appendChild(bar);
      } catch {}
    };

    bindTitleObserver();
    renderBanner();

    if (!w.__worknerveBannerLifecycleBound) {
      w.__worknerveBannerLifecycleBound = true;
      const onReady = () => {
        bindTitleObserver();
        renderBanner();
      };
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', onReady, { once: true });
      }
      w.addEventListener('load', onReady, { once: true });
    }
  } catch {}
})();`;
}

function delay(ms: number): Promise<void> {
  return new Promise(resolvePromise => setTimeout(resolvePromise, ms));
}

function sanitizeAuthLogUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    parsed.username = '';
    parsed.password = '';
    const keysToRedact: string[] = [];
    for (const [k] of parsed.searchParams.entries()) {
      const norm = k.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (/(?:token|secret|password|passwd|cookie|authorization|privatekey|credential|apikey|sessionid|sig|key|auth|jwt|bearer)/.test(norm)) {
        keysToRedact.push(k);
      }
    }
    for (const k of keysToRedact) {
      parsed.searchParams.set(k, '[REDACTED]');
    }
    return parsed.toString();
  } catch {
    return rawUrl.split('?')[0] ?? rawUrl;
  }
}

export function sanitizeBrowserProfileSubject(rawSubject: string): string {
  const cleaned = String(rawSubject || '')
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, 64);
  if (!cleaned || cleaned === '.' || cleaned === '..') return 'local-member';
  return cleaned;
}

export function resolveBrowserProfileDir(profilesRootDir: string, subject: string): string {
  const root = resolve(profilesRootDir);
  const safeSubject = sanitizeBrowserProfileSubject(subject);
  const target = resolve(root, safeSubject);
  if (target === root || !target.startsWith(root + sep)) {
    throw new Error(`Invalid browser profile path for subject: ${subject}`);
  }
  return target;
}

function computeSubjectTombstonePath(profilesRootDir: string, safeSubject: string): string {
  const hash = createHash('sha256').update(safeSubject, 'utf8').digest('hex').slice(0, 16);
  return join(resolve(profilesRootDir), `${TOMBSTONE_PREFIX}${hash}${TOMBSTONE_SUFFIX}`);
}

export function isBrowserProfileTombstoned(profilesRootDir: string, subject: string): boolean {
  const safeSubject = sanitizeBrowserProfileSubject(subject);
  const tombstonePath = computeSubjectTombstonePath(profilesRootDir, safeSubject);
  if (existsSync(tombstonePath)) return true;
  const profileDir = resolveBrowserProfileDir(profilesRootDir, safeSubject);
  return existsSync(join(profileDir, PROFILE_REVOKED_MARKER));
}

function writePurgeTombstone(
  profilesRootDir: string,
  safeSubject: string,
  profileDir: string,
  lastError: string
): string {
  const root = resolve(profilesRootDir);
  mkdirSync(root, { recursive: true });
  const tombstonePath = computeSubjectTombstonePath(root, safeSubject);
  writeFileSync(
    tombstonePath,
    JSON.stringify(
      {
        subject: safeSubject,
        profileDir,
        createdAt: new Date().toISOString(),
        lastError
      },
      null,
      2
    ) + '\n',
    'utf8'
  );
  if (existsSync(profileDir)) {
    try {
      writeFileSync(join(profileDir, PROFILE_REVOKED_MARKER), new Date().toISOString(), 'utf8');
    } catch {
      /* directory itself may be locked; outer tombstone file is authoritative */
    }
  }
  return tombstonePath;
}

function clearPurgeTombstone(tombstonePath: string): void {
  try {
    if (existsSync(tombstonePath)) {
      rmSync(tombstonePath, { force: true });
    }
  } catch {
    /* ignore */
  }
}

function tryRemoveProfileOnce(profileDir: string): Readonly<{ removed: boolean; error?: string }> {
  try {
    if (existsSync(profileDir)) {
      rmSync(profileDir, { recursive: true, force: true });
    }
    if (!existsSync(profileDir)) {
      return { removed: true };
    }
    return { removed: false, error: 'Profile directory remained present after rmSync' };
  } catch (err) {
    return {
      removed: false,
      error: err instanceof Error ? err.message : String(err)
    };
  }
}

/**
 * Synchronous fast-path browser profile purge for synchronous revocation bridges
 * (`leaveSpace` / `revokeSubject`). Executes immediate `rmSync`; if Windows holds
 * a transient `EBUSY`/`EPERM` file lock, writes a durable `.pending-purge-<hash>.json`
 * tombstone immediately AND schedules bounded background retries (2 follow-up
 * attempts, 150ms apart) so cookies never leak silently.
 */
export function purgeBrowserProfileSafeSync(
  profilesRootDir: string,
  subject: string,
  options?: Readonly<{ scheduleBackgroundRetries?: boolean; retryDelayMs?: number }>
): BrowserProfilePurgeResult {
  const safeSubject = sanitizeBrowserProfileSubject(subject);
  const profileDir = resolveBrowserProfileDir(profilesRootDir, safeSubject);
  const tombstonePath = computeSubjectTombstonePath(profilesRootDir, safeSubject);

  const first = tryRemoveProfileOnce(profileDir);
  if (first.removed) {
    clearPurgeTombstone(tombstonePath);
    return Object.freeze({
      subject: safeSubject,
      profileDir,
      purged: true,
      tombstoned: false,
      attempts: 1
    });
  }

  const errText = first.error ?? 'EBUSY/EPERM profile lock';
  const writtenTombstone = writePurgeTombstone(profilesRootDir, safeSubject, profileDir, errText);

  if (options?.scheduleBackgroundRetries !== false) {
    const retryDelayMs = Math.max(25, Math.min(options?.retryDelayMs ?? 150, 2_000));
    let remaining = 2;
    const step = () => {
      const attempt = tryRemoveProfileOnce(profileDir);
      if (attempt.removed) {
        clearPurgeTombstone(writtenTombstone);
        return;
      }
      remaining -= 1;
      if (remaining > 0) {
        const timer = setTimeout(step, retryDelayMs);
        if (typeof timer.unref === 'function') timer.unref();
      }
    };
    const initialTimer = setTimeout(step, retryDelayMs);
    if (typeof initialTimer.unref === 'function') initialTimer.unref();
  }

  return Object.freeze({
    subject: safeSubject,
    profileDir,
    purged: false,
    tombstoned: true,
    tombstonePath: writtenTombstone,
    attempts: 1,
    lastError: errText
  });
}

/**
 * Windows file-lock-safe browser-profile deletion with bounded retries
 * (defaults to 3 attempts, 150ms apart). If Windows still holds `EBUSY`/`EPERM`
 * after bounded retries, writes a durable `.pending-purge-<hash>.json` tombstone
 * marker so stale cookies are NEVER silently reused and are swept on startup.
 */
export async function purgeBrowserProfileSafe(
  profilesRootDir: string,
  subject: string,
  options?: Readonly<{ maxAttempts?: number; retryDelayMs?: number }>
): Promise<BrowserProfilePurgeResult> {
  const safeSubject = sanitizeBrowserProfileSubject(subject);
  const profileDir = resolveBrowserProfileDir(profilesRootDir, safeSubject);
  const tombstonePath = computeSubjectTombstonePath(profilesRootDir, safeSubject);
  const maxAttempts = Math.max(1, Math.min(options?.maxAttempts ?? 3, 10));
  const retryDelayMs = Math.max(10, Math.min(options?.retryDelayMs ?? 150, 2_000));

  let lastError: string | undefined;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const outcome = tryRemoveProfileOnce(profileDir);
    if (outcome.removed) {
      clearPurgeTombstone(tombstonePath);
      return Object.freeze({
        subject: safeSubject,
        profileDir,
        purged: true,
        tombstoned: false,
        attempts: attempt
      });
    }
    lastError = outcome.error ?? 'EBUSY/EPERM profile lock';
    // Immediately write durable tombstone on first lock failure so fail-closed
    // holds even if the process terminates during retry backoff.
    writePurgeTombstone(profilesRootDir, safeSubject, profileDir, lastError);
    if (attempt < maxAttempts) {
      await delay(retryDelayMs);
    }
  }

  const finalTombstone = writePurgeTombstone(
    profilesRootDir,
    safeSubject,
    profileDir,
    lastError ?? 'EBUSY/EPERM profile lock'
  );
  return Object.freeze({
    subject: safeSubject,
    profileDir,
    purged: false,
    tombstoned: true,
    tombstonePath: finalTombstone,
    attempts: maxAttempts,
    ...(lastError ? { lastError } : {})
  });
}

/**
 * Startup sweeper deleting all tombstoned (`.pending-purge-<hash>.json`) or
 * inactive subject `browser-profiles/<subject>/` directories, closing the
 * Windows transient file-lock leak window across restarts.
 */
export async function sweepInactiveBrowserProfiles(
  profilesRootDir: string,
  activeSubject?: string | readonly string[] | ReadonlySet<string> | null
): Promise<BrowserProfileSweepResult> {
  const root = resolve(profilesRootDir);
  if (!existsSync(root)) {
    return Object.freeze({
      sweptProfiles: Object.freeze([]),
      remainingTombstones: Object.freeze([])
    });
  }

  const activeSet = new Set<string>();
  if (typeof activeSubject === 'string' && activeSubject.trim().length > 0) {
    activeSet.add(sanitizeBrowserProfileSubject(activeSubject));
  } else if (Array.isArray(activeSubject)) {
    for (const s of activeSubject) {
      if (typeof s === 'string' && s.trim().length > 0) {
        activeSet.add(sanitizeBrowserProfileSubject(s));
      }
    }
  } else if (activeSubject instanceof Set) {
    for (const s of activeSubject) {
      if (typeof s === 'string' && s.trim().length > 0) {
        activeSet.add(sanitizeBrowserProfileSubject(s));
      }
    }
  }

  const swept: string[] = [];
  const remainingTombstones: string[] = [];
  const tombstonedSubjects = new Set<string>();

  let entries;
  try {
    entries = readdirSync(root, { withFileTypes: true });
  } catch {
    return Object.freeze({
      sweptProfiles: Object.freeze([]),
      remainingTombstones: Object.freeze([])
    });
  }

  // 1. Process all durable `.pending-purge-*.json` tombstones unconditionally
  //    (a tombstoned profile must be purged BEFORE reuse even if subject matches!).
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.startsWith(TOMBSTONE_PREFIX) || !entry.name.endsWith(TOMBSTONE_SUFFIX)) {
      continue;
    }
    const tombstoneFile = join(root, entry.name);
    let targetSubject: string | undefined;
    try {
      const parsed = JSON.parse(readFileSync(tombstoneFile, 'utf8')) as { subject?: unknown };
      if (typeof parsed.subject === 'string' && parsed.subject.trim().length > 0) {
        targetSubject = sanitizeBrowserProfileSubject(parsed.subject);
      }
    } catch {
      /* malformed tombstone */
    }

    if (targetSubject) {
      tombstonedSubjects.add(targetSubject);
      const res = await purgeBrowserProfileSafe(root, targetSubject);
      if (res.purged) {
        clearPurgeTombstone(tombstoneFile);
        swept.push(targetSubject);
      } else {
        remainingTombstones.push(tombstoneFile);
      }
    } else {
      clearPurgeTombstone(tombstoneFile);
    }
  }

  // 2. Sweep any remaining profile directories belonging to inactive or revoked-marked subjects.
  let dirEntries: Dirent[];
  try {
    dirEntries = readdirSync(root, { withFileTypes: true });
  } catch {
    dirEntries = [];
  }

  for (const entry of dirEntries) {
    if (!entry.isDirectory()) continue;
    const dirSubject = sanitizeBrowserProfileSubject(entry.name);
    if (tombstonedSubjects.has(dirSubject)) continue;

    const dirPath = resolve(root, entry.name);
    const hasInnerRevokeMarker = existsSync(join(dirPath, PROFILE_REVOKED_MARKER));
    if (!activeSet.has(dirSubject) || hasInnerRevokeMarker) {
      const res = await purgeBrowserProfileSafe(root, dirSubject);
      if (res.purged) {
        swept.push(dirSubject);
      } else if (res.tombstonePath) {
        remainingTombstones.push(res.tombstonePath);
      }
    }
  }

  return Object.freeze({
    sweptProfiles: Object.freeze(swept),
    remainingTombstones: Object.freeze(remainingTombstones)
  });
}

/**
 * Locates an installed local Chromium-based browser executable (Edge/Chrome/Chromium)
 * across Windows, macOS, and Linux without requiring external browser driver binaries.
 */
export function detectLocalBrowserExecutable(preferred?: string): string | undefined {
  const candidates: string[] = [];
  const push = (value: string | undefined) => {
    const trimmed = value?.trim();
    if (trimmed && !candidates.includes(trimmed)) candidates.push(trimmed);
  };

  push(preferred);
  push(process.env.WORKNERVE_BROWSER_PATH);
  push(process.env.EDGE_PATH);
  push(process.env.CHROME_PATH);

  if (process.platform === 'win32') {
    const programFilesX86 = process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)';
    const programFiles = process.env.PROGRAMFILES || 'C:\\Program Files';
    const localAppData = process.env.LOCALAPPDATA;

    push(join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    push(join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    if (localAppData) push(join(localAppData, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));

    push(join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'));
    push(join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'));
    if (localAppData) push(join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'));

    push(join(programFiles, 'Chromium', 'Application', 'chrome.exe'));
  } else if (process.platform === 'darwin') {
    push('/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
    push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
    push('/Applications/Chromium.app/Contents/MacOS/Chromium');
  } else {
    push('/usr/bin/microsoft-edge');
    push('/usr/bin/microsoft-edge-stable');
    push('/usr/bin/google-chrome');
    push('/usr/bin/google-chrome-stable');
    push('/usr/bin/chromium');
    push('/usr/bin/chromium-browser');
    push('/snap/bin/chromium');
  }

  for (const candidate of candidates) {
    try {
      if (existsSync(candidate)) return candidate;
    } catch {
      /* ignore inaccessible paths */
    }
  }
  return undefined;
}

class AuthBCdpClient {
  private readonly ws: CdpWebSocketLike;
  private nextId = 1;
  private closed = false;
  private readonly pending = new Map<number, {
    resolve: (value: any) => void;
    reject: (reason: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }>();
  private readonly listeners = new Map<string, Set<(params: any) => void>>();

  private constructor(ws: CdpWebSocketLike) {
    this.ws = ws;
    this.ws.addEventListener('message', (event) => {
      const raw = typeof event.data === 'string' ? event.data : String(event.data ?? '');
      let msg: any;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      if (typeof msg.id === 'number') {
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);
        clearTimeout(entry.timer);
        if (msg.error) {
          entry.reject(new Error(`CDP error ${msg.error.code ?? ''}: ${msg.error.message ?? 'unknown'}`));
        } else {
          entry.resolve(msg.result ?? {});
        }
        return;
      }
      if (typeof msg.method === 'string') {
        const handlers = this.listeners.get(msg.method);
        if (handlers) {
          for (const handler of handlers) {
            try {
              handler(msg.params ?? {});
            } catch {
              /* isolate event handler errors */
            }
          }
        }
      }
    });

    const handleClose = () => {
      this.closed = true;
      for (const [, entry] of this.pending) {
        clearTimeout(entry.timer);
        entry.reject(new Error('CDP WebSocket closed'));
      }
      this.pending.clear();
    };
    this.ws.addEventListener('close', handleClose);
    this.ws.addEventListener('error', handleClose);
  }

  static connect(wsUrl: string, timeoutMs: number): Promise<AuthBCdpClient> {
    const WsCtor = (globalThis as { WebSocket?: CdpWebSocketCtor }).WebSocket;
    if (typeof WsCtor !== 'function') {
      return Promise.reject(new Error('globalThis.WebSocket is unavailable in this Node runtime'));
    }
    return new Promise((resolvePromise, rejectPromise) => {
      const ws = new WsCtor(wsUrl);
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try { ws.close(); } catch { /* ignore */ }
        rejectPromise(new Error(`Timed out connecting to CDP WebSocket (${timeoutMs}ms)`));
      }, timeoutMs);

      const onOpen = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        ws.removeEventListener('open', onOpen);
        ws.removeEventListener('error', onError);
        resolvePromise(new AuthBCdpClient(ws));
      };
      const onError = (ev: CdpWebSocketEvent) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        ws.removeEventListener('open', onOpen);
        ws.removeEventListener('error', onError);
        rejectPromise(new Error(`Failed to connect to CDP WebSocket: ${ev.message ?? 'socket error'}`));
      };

      ws.addEventListener('open', onOpen);
      ws.addEventListener('error', onError);
    });
  }

  on(method: string, handler: (params: any) => void): () => void {
    let set = this.listeners.get(method);
    if (!set) {
      set = new Set();
      this.listeners.set(method, set);
    }
    set.add(handler);
    return () => {
      set?.delete(handler);
    };
  }

  send(method: string, params?: Record<string, unknown>, timeoutMs = 8_000): Promise<any> {
    if (this.closed) {
      return Promise.reject(new Error(`Cannot send CDP command ${method}: session closed`));
    }
    const id = this.nextId++;
    return new Promise((resolvePromise, rejectPromise) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        rejectPromise(new Error(`CDP command timed out: ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve: resolvePromise, reject: rejectPromise, timer });
      try {
        this.ws.send(JSON.stringify({ id, method, ...(params ? { params } : {}) }));
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        rejectPromise(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const [, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(new Error('CDP session closed'));
    }
    this.pending.clear();
    try {
      this.ws.close();
    } catch {
      /* ignore */
    }
  }
}

async function waitForDevToolsEndpoint(
  child: ChildProcess,
  userDataDir: string,
  deadlineMs: number
): Promise<{ port: number; browserWsUrl: string }> {
  let stderrBuffer = '';
  let exited = false;
  let exitCode: number | null = null;
  let exitSignal: string | null = null;

  const onStderr = (chunk: Buffer | string) => {
    stderrBuffer += chunk.toString();
    if (stderrBuffer.length > 32_768) {
      stderrBuffer = stderrBuffer.slice(-16_384);
    }
  };
  const onExit = (code: number | null, signal: string | null) => {
    exited = true;
    exitCode = code;
    exitSignal = signal;
  };

  child.stderr?.on('data', onStderr);
  child.once('exit', onExit);

  try {
    const activePortPath = join(userDataDir, 'DevToolsActivePort');
    while (Date.now() < deadlineMs) {
      const match = /DevTools listening on (ws:\/\/[^\s\r\n]+)/i.exec(stderrBuffer);
      if (match?.[1]) {
        const parsed = new URL(match[1]);
        const port = Number(parsed.port);
        if (Number.isInteger(port) && port > 0) {
          return { port, browserWsUrl: match[1] };
        }
      }
      if (existsSync(activePortPath)) {
        try {
          const lines = readFileSync(activePortPath, 'utf8')
            .split(/\r?\n/)
            .map(l => l.trim())
            .filter(Boolean);
          const port = Number(lines[0]);
          const wsPath = lines[1];
          if (Number.isInteger(port) && port > 0 && wsPath?.startsWith('/')) {
            return { port, browserWsUrl: `ws://127.0.0.1:${port}${wsPath}` };
          }
        } catch {
          /* file may still be flushing */
        }
      }
      if (exited) {
        throw new Error(`Browser exited before DevTools became ready (code=${exitCode}, signal=${exitSignal})`);
      }
      await delay(80);
    }
    throw new Error('Timed out waiting for Chrome/Edge DevTools debugging port');
  } finally {
    child.stderr?.off('data', onStderr);
    child.off('exit', onExit);
  }
}

function isInternalBrowserTargetUrl(rawUrl: string | undefined): boolean {
  if (typeof rawUrl !== 'string') return false;
  const lower = rawUrl.trim().toLowerCase();
  return (
    lower.startsWith('edge://') ||
    lower.startsWith('chrome://') ||
    lower.startsWith('devtools://') ||
    lower.startsWith('chrome-extension://') ||
    lower.startsWith('extension://')
  );
}

async function resolvePageTargetWsUrl(port: number, deadlineMs: number): Promise<string> {
  const listUrl = `http://127.0.0.1:${port}/json/list`;
  while (Date.now() < deadlineMs) {
    try {
      const res = await fetch(listUrl, { signal: AbortSignal.timeout(2_500) });
      if (res.ok) {
        const targets = (await res.json()) as Array<{ type?: string; url?: string; webSocketDebuggerUrl?: string }>;
        const pageTarget = targets.find(
          t =>
            t.type === 'page' &&
            typeof t.webSocketDebuggerUrl === 'string' &&
            !isInternalBrowserTargetUrl(t.url)
        );
        if (pageTarget?.webSocketDebuggerUrl) {
          return pageTarget.webSocketDebuggerUrl;
        }
      }
      let createRes = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, {
        method: 'PUT',
        signal: AbortSignal.timeout(2_500)
      }).catch(() => undefined);
      if (createRes?.status === 405) {
        createRes = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, {
          method: 'GET',
          signal: AbortSignal.timeout(2_500)
        }).catch(() => undefined);
      }
      if (createRes?.ok) {
        const created = (await createRes.json()) as { webSocketDebuggerUrl?: string };
        if (typeof created.webSocketDebuggerUrl === 'string') {
          return created.webSocketDebuggerUrl;
        }
      }
    } catch {
      /* retry until deadline */
    }
    await delay(100);
  }
  throw new Error('Timed out resolving CDP page WebSocket target');
}

function cookieMatchesDomain(cookieDomain: string, filterDomain: string): boolean {
  const normCookie = cookieDomain.trim().toLowerCase().replace(/^\./, '').split(':')[0] ?? '';
  const normFilter = filterDomain.trim().toLowerCase().replace(/^\./, '').split(':')[0] ?? '';
  if (!normCookie || !normFilter) return false;
  return normCookie === normFilter || normFilter.endsWith(`.${normCookie}`) || normCookie.endsWith(`.${normFilter}`);
}

function selectCookiesAndExpiry(
  cookies: readonly CdpCookie[],
  domainFilter: string | undefined,
  requiredNames: readonly string[] | undefined
): Readonly<{ cookieHeader?: string; expiresAt?: string; satisfiedRequired: boolean }> {
  const matched = cookies.filter((cookie) => {
    if (!cookie.name) return false;
    if (domainFilter && !cookieMatchesDomain(cookie.domain, domainFilter)) return false;
    return true;
  });

  const matchedNames = new Set(matched.map(c => c.name));
  const satisfiedRequired = !requiredNames || requiredNames.length === 0
    ? matched.length > 0
    : requiredNames.every(reqName => matchedNames.has(reqName));

  if (matched.length === 0) {
    return { satisfiedRequired };
  }

  const cookieHeader = matched.map(c => `${c.name}=${c.value}`).join('; ');
  let minPositiveExpiresSec: number | undefined;
  for (const cookie of matched) {
    if (typeof cookie.expires === 'number' && Number.isFinite(cookie.expires) && cookie.expires > 0) {
      if (minPositiveExpiresSec === undefined || cookie.expires < minPositiveExpiresSec) {
        minPositiveExpiresSec = cookie.expires;
      }
    }
  }
  const expiresAt = minPositiveExpiresSec !== undefined
    ? new Date(minPositiveExpiresSec * 1000).toISOString()
    : new Date(Date.now() + DEFAULT_SESSION_COOKIE_TTL_MS).toISOString();

  return { cookieHeader, expiresAt, satisfiedRequired };
}

async function terminateBrowserProcess(child: ChildProcess | undefined): Promise<void> {
  if (!child || child.exitCode !== null || child.killed) return;
  await new Promise<void>((resolvePromise) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolvePromise();
    };
    child.once('exit', finish);
    try {
      child.kill();
    } catch {
      finish();
      return;
    }
    setTimeout(() => {
      if (!done && child.exitCode === null) {
        try {
          child.kill('SIGKILL');
        } catch {
          /* ignore */
        }
      }
      setTimeout(finish, 200);
    }, 1_500);
  });
}

async function removeTempDirWithRetries(dirPath: string): Promise<void> {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      if (existsSync(dirPath)) {
        rmSync(dirPath, { recursive: true, force: true });
      }
      if (!existsSync(dirPath)) return;
    } catch {
      /* transient browser handle release on Windows */
    }
    await delay(120);
  }
}

async function runAuthBCookieSession(
  options: AuthBLoginOptions,
  isHeadless: boolean,
  modeLabel: 'headed-login' | 'silent-headless-refresh'
): Promise<AuthBLoginResult> {
  const defaultTimeout = isHeadless ? DEFAULT_SILENT_REFRESH_TIMEOUT_MS : DEFAULT_HEADED_LOGIN_TIMEOUT_MS;
  const timeoutMs = Math.max(2_000, Math.min(options.timeoutMs ?? defaultTimeout, 180_000));
  const entryRawUrl = options.loginUrl?.trim() ? options.loginUrl.trim() : options.url;

  let entryUrl: URL;
  let primaryTargetUrl: URL;
  try {
    primaryTargetUrl = new URL(options.url);
    entryUrl = new URL(entryRawUrl);
    if (
      (primaryTargetUrl.protocol !== 'http:' && primaryTargetUrl.protocol !== 'https:') ||
      (entryUrl.protocol !== 'http:' && entryUrl.protocol !== 'https:')
    ) {
      throw new Error('unsupported protocol');
    }
  } catch {
    return Object.freeze({
      ok: false,
      mode: modeLabel,
      error: 'Invalid target URL: only http:// and https:// URLs are supported'
    });
  }

  const browserPath = detectLocalBrowserExecutable(options.executablePath);
  if (!browserPath) {
    return Object.freeze({
      ok: false,
      mode: modeLabel,
      error: 'No local Chrome/Edge executable found (install Edge or Chrome or pass executablePath)'
    });
  }

  const rawPersistentDir = typeof options.persistentProfileDir === 'string'
    ? options.persistentProfileDir.trim()
    : '';
  const usePersistentProfile = rawPersistentDir.length > 0;

  if (usePersistentProfile && existsSync(join(rawPersistentDir, PROFILE_REVOKED_MARKER))) {
    // Fail closed if a tombstoned revoked profile directory could not yet be unlinked!
    const retryClean = tryRemoveProfileOnce(rawPersistentDir);
    if (!retryClean.removed) {
      return Object.freeze({
        ok: false,
        mode: modeLabel,
        browserPath,
        error: 'Persistent browser profile is pending revocation purge and cannot be reused until locks release'
      });
    }
    if (isHeadless) {
      return Object.freeze({
        ok: false,
        mode: modeLabel,
        browserPath,
        error: 'Revoked browser profile was purged; interactive login is required'
      });
    }
  }

  const userDataDir = usePersistentProfile
    ? rawPersistentDir
    : mkdtempSync(join(tmpdir(), 'worknerve-authb-'));

  if (usePersistentProfile) {
    mkdirSync(userDataDir, { recursive: true });
    try {
      const stalePortFile = join(userDataDir, 'DevToolsActivePort');
      if (existsSync(stalePortFile)) {
        rmSync(stalePortFile, { force: true });
      }
    } catch {
      /* ignore stale port file removal errors */
    }
  }

  const validAdditionalUrls: URL[] = [];
  if (primaryTargetUrl.toString() !== entryUrl.toString()) {
    validAdditionalUrls.push(primaryTargetUrl);
  }
  for (const rawExtra of options.additionalUrls ?? []) {
    if (typeof rawExtra !== 'string' || !rawExtra.trim()) continue;
    try {
      const parsedExtra = new URL(rawExtra.trim());
      if (
        (parsedExtra.protocol === 'http:' || parsedExtra.protocol === 'https:') &&
        parsedExtra.toString() !== entryUrl.toString() &&
        !validAdditionalUrls.some(u => u.toString() === parsedExtra.toString())
      ) {
        validAdditionalUrls.push(parsedExtra);
      }
    } catch {
      /* skip invalid additional URL */
    }
  }

  const launchHeadlessWindow = isHeadless || process.env.WORKNERVE_CDP_FORCE_HEADLESS === '1';
  const args = [
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--disable-fre',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-default-apps',
    '--disable-extensions',
    '--disable-sync',
    '--metrics-recording-only',
    '--mute-audio',
    ...(launchHeadlessWindow ? ['--headless=new', '--disable-gpu'] : []),
    'about:blank'
  ];

  let child: ChildProcess | undefined;
  let cdp: AuthBCdpClient | undefined;
  let browserCdp: AuthBCdpClient | undefined;
  const deadlineMs = Date.now() + timeoutMs;

  try {
    const browserEnv: NodeJS.ProcessEnv = { ...process.env };
    delete browserEnv.ELECTRON_RUN_AS_NODE;
    if (browserEnv.WORKNERVE_PROBE_USERPROFILE) {
      browserEnv.USERPROFILE = browserEnv.WORKNERVE_PROBE_USERPROFILE;
      browserEnv.HOME = browserEnv.WORKNERVE_PROBE_USERPROFILE;
    }
    if (browserEnv.WORKNERVE_PROBE_LOCALAPPDATA) {
      browserEnv.LOCALAPPDATA = browserEnv.WORKNERVE_PROBE_LOCALAPPDATA;
    }
    if (browserEnv.WORKNERVE_PROBE_APPDATA) {
      browserEnv.APPDATA = browserEnv.WORKNERVE_PROBE_APPDATA;
    }

    child = spawn(browserPath, args, {
      env: browserEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: launchHeadlessWindow
    });

    const { port, browserWsUrl } = await waitForDevToolsEndpoint(child, userDataDir, deadlineMs);
    const pageWsUrl = await resolvePageTargetWsUrl(port, deadlineMs);
    cdp = await AuthBCdpClient.connect(pageWsUrl, Math.max(2_000, deadlineMs - Date.now()));

    let resolveLoad: (() => void) | undefined;
    const loadPromise = new Promise<void>((resolvePromise) => {
      resolveLoad = resolvePromise;
    });
    cdp.on('Page.loadEventFired', () => {
      resolveLoad?.();
    });

    await cdp.send('Network.enable', {});
    await cdp.send('Page.enable', {});
    await cdp.send('Runtime.enable', {});

    let bannerScriptId: string | undefined;
    if (!isHeadless) {
      const preLoginBanner = buildWorkNerveAgentBannerScript({
        mode: 'member-sso',
        ...(options.label ? { label: options.label } : {}),
        loggedIn: false
      });
      const added = await cdp
        .send('Page.addScriptToEvaluateOnNewDocument', { source: preLoginBanner })
        .catch(() => undefined);
      if (typeof added?.identifier === 'string') {
        bannerScriptId = added.identifier;
      }
    }

    await cdp.send('Page.navigate', { url: entryUrl.toString() }, Math.max(2_000, deadlineMs - Date.now()));
    const loadBudgetMs = Math.max(1_000, Math.min(deadlineMs - Date.now(), 10_000));
    await Promise.race([loadPromise, delay(loadBudgetMs)]);
    await delay(250);

    if (!isHeadless) {
      const preLoginBanner = buildWorkNerveAgentBannerScript({
        mode: 'member-sso',
        ...(options.label ? { label: options.label } : {}),
        loggedIn: false
      });
      await cdp.send('Runtime.evaluate', { expression: preLoginBanner }).catch(() => undefined);
    }

    const inspectPageState = async (): Promise<{
      href: string;
      title: string;
      hasPasswordInput: boolean;
      hasForm: boolean;
      captureDone: boolean;
    }> => {
      try {
        const metaEval = await cdp!.send('Runtime.evaluate', {
          expression: `(() => {
            const pw = Array.from(document.querySelectorAll('input[type="password"]')).some((el) => {
              try {
                const s = window.getComputedStyle(el);
                return s.display !== 'none' && s.visibility !== 'hidden';
              } catch {
                return true;
              }
            });
            return JSON.stringify({
              href: String(location.href || ''),
              title: String(document.title || ''),
              hasPasswordInput: pw,
              hasForm: Boolean(document.querySelector('form')),
              captureDone: Boolean(window.__worknerveCaptureDone)
            });
          })()`,
          returnByValue: true
        }, 2_500);
        const rawValue = metaEval?.result?.value;
        if (typeof rawValue === 'string') {
          const parsed = JSON.parse(rawValue) as {
            href?: string;
            title?: string;
            hasPasswordInput?: boolean;
            hasForm?: boolean;
            captureDone?: boolean;
          };
          return {
            href: parsed.href ? sanitizeAuthLogUrl(parsed.href) : entryUrl.toString(),
            title: typeof parsed.title === 'string' ? stripWorkNerveAgentTitlePrefix(parsed.title) : '',
            hasPasswordInput: parsed.hasPasswordInput === true,
            hasForm: parsed.hasForm === true,
            captureDone: parsed.captureDone === true
          };
        }
      } catch {
        /* ignore metadata read failure */
      }
      return {
        href: entryUrl.toString(),
        title: '',
        hasPasswordInput: false,
        hasForm: false,
        captureDone: false
      };
    };

    const initialMeta = await inspectPageState();
    let finalUrl = initialMeta.href;
    let pageTitle = initialMeta.title;

    let activeBaseUrl = entryUrl;
    try {
      activeBaseUrl = new URL(finalUrl);
    } catch {
      activeBaseUrl = entryUrl;
    }

    let capturedCookieHeader: string | undefined;
    let capturedCookieExpiresAt: string | undefined;
    const domainFilter = options.cookieDomainFilter ?? activeBaseUrl.hostname;
    const waitNames = options.waitForCookieNames;
    const cookieWaitDeadline = !isHeadless
      ? deadlineMs
      : Math.min(deadlineMs, Date.now() + (waitNames && waitNames.length > 0 ? 3_000 : 500));

    let initialPreLoginCookieSig: string | undefined;
    const startedOnLoginUi = !isHeadless && (initialMeta.hasPasswordInput || (isAuthBLoginLikeUrl(finalUrl) && initialMeta.hasForm));
    let loginSatisfied = false;
    let headedTimedOut = false;

    while (true) {
      const pageState = !isHeadless ? await inspectPageState() : initialMeta;
      if (pageState.href) {
        finalUrl = pageState.href;
        try {
          activeBaseUrl = new URL(finalUrl);
        } catch {
          /* keep previous activeBaseUrl */
        }
      }
      if (pageState.title) pageTitle = pageState.title;

      let allCookies: CdpCookie[] = [];
      try {
        const res = await cdp.send('Network.getCookies', {
          urls: [activeBaseUrl.toString(), entryUrl.toString(), primaryTargetUrl.toString()]
        }, 3_000);
        if (Array.isArray(res?.cookies)) {
          allCookies = res.cookies as CdpCookie[];
        }
        if (allCookies.length === 0) {
          const allRes = await cdp.send('Network.getAllCookies', {}, 3_000).catch(() => undefined);
          if (Array.isArray(allRes?.cookies)) {
            allCookies = allRes.cookies as CdpCookie[];
          }
        }
      } catch {
        /* ignore transient CDP cookie error */
      }

      const selection = selectCookiesAndExpiry(
        allCookies,
        options.cookieDomainFilter ?? activeBaseUrl.hostname ?? domainFilter,
        waitNames
      );
      if (startedOnLoginUi && initialPreLoginCookieSig === undefined) {
        initialPreLoginCookieSig = selection.cookieHeader ?? '';
      }

      if (isHeadless) {
        if (selection.cookieHeader) {
          capturedCookieHeader = selection.cookieHeader;
          capturedCookieExpiresAt = selection.expiresAt;
        }
        if (selection.satisfiedRequired || Date.now() >= cookieWaitDeadline) {
          loginSatisfied = selection.satisfiedRequired;
          break;
        }
      } else {
        const explicitWaitSatisfied =
          Boolean(waitNames && waitNames.length > 0) && selection.satisfiedRequired;
        const stillOnUnauthenticatedLoginUi =
          pageState.hasPasswordInput ||
          (startedOnLoginUi &&
            isAuthBLoginLikeUrl(pageState.href) &&
            pageState.hasForm &&
            (selection.cookieHeader ?? '') === (initialPreLoginCookieSig ?? ''));

        if (selection.satisfiedRequired && (explicitWaitSatisfied || !stillOnUnauthenticatedLoginUi)) {
          capturedCookieHeader = selection.cookieHeader;
          capturedCookieExpiresAt = selection.expiresAt;
          loginSatisfied = true;
          break;
        }
        if (Date.now() >= cookieWaitDeadline) {
          headedTimedOut = true;
          break;
        }
      }
      await delay(300);
    }

    if (!isHeadless && loginSatisfied) {
      const postLoginBanner = buildWorkNerveAgentBannerScript({
        mode: 'member-sso',
        ...(options.label ? { label: options.label } : {}),
        loggedIn: true
      });
      if (bannerScriptId) {
        await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: bannerScriptId }).catch(() => undefined);
      }
      await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: postLoginBanner }).catch(() => undefined);
      await cdp.send('Runtime.evaluate', { expression: postLoginBanner }).catch(() => undefined);
    }

    const visitedTargets: Array<{ requested: URL; finalHref?: string }> = [
      { requested: entryUrl, finalHref: activeBaseUrl.toString() }
    ];

    if (isHeadless || loginSatisfied) {
      for (const extraUrl of validAdditionalUrls) {
        if (Date.now() >= deadlineMs - 400) break;
        let resolveExtraLoad: (() => void) | undefined;
        const extraLoadPromise = new Promise<void>((resolvePromise) => {
          resolveExtraLoad = resolvePromise;
        });
        const offExtraLoad = cdp.on('Page.loadEventFired', () => {
          resolveExtraLoad?.();
        });
        try {
          await cdp.send(
            'Page.navigate',
            { url: extraUrl.toString() },
            Math.max(1_500, Math.min(10_000, deadlineMs - Date.now()))
          );
          const extraLoadBudgetMs = Math.max(500, Math.min(deadlineMs - Date.now(), 6_000));
          await Promise.race([extraLoadPromise, delay(extraLoadBudgetMs)]);
        } catch {
          /* non-fatal navigation failure on chained URL */
        } finally {
          offExtraLoad();
        }
        await delay(200);

        let extraFinalHref: string | undefined;
        try {
          const hrefEval = await cdp.send('Runtime.evaluate', {
            expression: 'String(location.href || "")',
            returnByValue: true
          }, 2_000);
          if (typeof hrefEval?.result?.value === 'string' && hrefEval.result.value) {
            extraFinalHref = sanitizeAuthLogUrl(hrefEval.result.value);
          }
        } catch {
          /* ignore */
        }
        visitedTargets.push({ requested: extraUrl, finalHref: extraFinalHref });
      }
    }

    let capturedCookiesByHost: Readonly<Record<string, AuthBCapturedHostCookies>> | undefined;
    if (isHeadless || loginSatisfied) {
      const byHost: Record<string, AuthBCapturedHostCookies> = {};
      for (const visited of visitedTargets) {
        const queryUrls = [visited.requested.origin + '/', visited.requested.toString()];
        let finalParsed: URL | undefined;
        if (visited.finalHref) {
          try {
            const fp = new URL(visited.finalHref);
            if (fp.protocol === 'http:' || fp.protocol === 'https:') {
              finalParsed = fp;
              if (!queryUrls.includes(fp.toString())) queryUrls.push(fp.toString());
            }
          } catch {
            /* ignore */
          }
        }

        let urlCookies: CdpCookie[] = [];
        try {
          const res = await cdp.send('Network.getCookies', { urls: queryUrls }, 3_000);
          if (Array.isArray(res?.cookies)) {
            urlCookies = res.cookies as CdpCookie[];
          }
          if (urlCookies.length === 0) {
            const allRes = await cdp.send('Network.getAllCookies', {}, 3_000).catch(() => undefined);
            if (Array.isArray(allRes?.cookies)) {
              urlCookies = allRes.cookies as CdpCookie[];
            }
          }
        } catch {
          /* ignore */
        }

        const hostFilter = finalParsed?.hostname ?? visited.requested.hostname;
        const sel = selectCookiesAndExpiry(urlCookies, hostFilter, undefined);
        if (sel.cookieHeader && sel.expiresAt) {
          const entry: AuthBCapturedHostCookies = Object.freeze({
            cookieHeader: sel.cookieHeader,
            expiresAt: sel.expiresAt
          });
          byHost[visited.requested.host.toLowerCase()] = entry;
          if (finalParsed) {
            byHost[finalParsed.host.toLowerCase()] = entry;
          }
        }
      }

      if (Object.keys(byHost).length > 0) {
        capturedCookiesByHost = Object.freeze(byHost);
        const primaryEntry =
          byHost[primaryTargetUrl.host.toLowerCase()] ??
          byHost[entryUrl.host.toLowerCase()] ??
          byHost[activeBaseUrl.host.toLowerCase()];
        if (primaryEntry && !capturedCookieHeader) {
          capturedCookieHeader = primaryEntry.cookieHeader;
          capturedCookieExpiresAt = primaryEntry.expiresAt;
        }
      }
    }

    // Graceful Browser.close to flush persistent profile cookies cleanly
    try {
      browserCdp = await AuthBCdpClient.connect(browserWsUrl, 1_500);
      const exitWait = child && child.exitCode === null
        ? new Promise<void>((resolveExit) => {
            const timer = setTimeout(resolveExit, 2_500);
            child!.once('exit', () => {
              clearTimeout(timer);
              resolveExit();
            });
          })
        : Promise.resolve();
      await browserCdp.send('Browser.close', {}, 1_500).catch(() => undefined);
      cdp.close();
      browserCdp.close();
      await exitWait;
    } catch {
      /* fallback to child termination in finally */
    }

    if (!isHeadless && headedTimedOut && !capturedCookieHeader) {
      return Object.freeze({
        ok: false,
        mode: modeLabel,
        timedOut: true,
        browserClosed: true,
        loginRequired: true,
        browserPath,
        finalUrl,
        pageTitle,
        error: '有头登录窗口已超时关闭且未捕获登录态'
      });
    }

    return Object.freeze({
      ok: true,
      mode: modeLabel,
      browserClosed: true,
      browserPath,
      finalUrl,
      pageTitle,
      ...(capturedCookieHeader ? { capturedCookieHeader } : {}),
      ...(capturedCookieExpiresAt ? { capturedCookieExpiresAt } : {}),
      ...(capturedCookiesByHost ? { capturedCookiesByHost } : {})
    });
  } catch (error) {
    return Object.freeze({
      ok: false,
      mode: modeLabel,
      browserPath,
      error: error instanceof Error ? error.message : String(error)
    });
  } finally {
    cdp?.close();
    browserCdp?.close();
    await terminateBrowserProcess(child);
    if (!usePersistentProfile) {
      await removeTempDirWithRetries(userDataDir);
    }
  }
}

/**
 * Everyday member Auth-B interactive SSO login (or headless login when `headed: false`).
 * Supports multi-host SSO cookie chaining in a single browser launch with ZERO Workshop
 * L0/L1/L2 DOM/network exploration code.
 */
export async function launchInteractiveAuthBLogin(
  options: AuthBLoginOptions
): Promise<AuthBLoginResult> {
  const isHeadless = options.headed === false;
  return runAuthBCookieSession(
    options,
    isHeadless,
    isHeadless ? 'silent-headless-refresh' : 'headed-login'
  );
}

/**
 * Fast headless Auth-B cookie renewal using an existing subject-isolated persistent
 * browser profile (`browser-profiles/<subject>/`) without opening a visible window.
 */
export async function silentRefreshBrowserCookies(
  options: Omit<AuthBLoginOptions, 'headed'>
): Promise<AuthBLoginResult> {
  return runAuthBCookieSession(
    { ...options, headed: false },
    true,
    'silent-headless-refresh'
  );
}
