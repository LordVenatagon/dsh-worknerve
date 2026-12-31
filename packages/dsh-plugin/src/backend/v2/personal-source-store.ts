import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { isForbiddenShellCommand } from './adapter-registry.ts';
import {
  detectSecrets,
  sanitizeRemoteUrl,
  type PersonalSourceAsset,
  type PersonalSourceAssetKind,
  type PersonalSourceAssetScope,
  type SystemAdapterAnchors
} from './enterprise-config-gitops.ts';

/**
 * Atomic Zero-Secret Store for Personal/System Registered Sources & Custom Local Paths.
 * Persists `personal-sources.json` cleanly outside `dsh-unified-host.ts` to prevent host bloat.
 */

export type PersistedPersonalSourcesState = Readonly<{
  version: 1;
  sources: readonly PersonalSourceAsset[];
  localDirs: readonly string[];
  localIcsFiles: readonly string[];
}>;

export type RegisterAdapterSourceResult =
  | Readonly<{ ok: true; status: 200; source: PersonalSourceAsset }>
  | Readonly<{ ok: false; status: number; reason: string; secretViolations?: readonly string[] }>;

export type LocalPathMutationResult =
  | Readonly<{ ok: true; status: 200; kind: 'dir' | 'ics'; path: string; localDirs: readonly string[]; localIcsFiles: readonly string[] }>
  | Readonly<{ ok: false; status: number; reason: string }>;

const MAX_LOCAL_ICS_BYTES = 5 * 1024 * 1024;
const ALLOWED_KINDS = new Set<PersonalSourceAssetKind>([
  'gitlab', 'github', 'jenkins', 'ical', 'portal', 'cli-gh', 'cli-glab', 'external-command'
]);

const asRec = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
const readStr = (r: Record<string, unknown> | undefined, ...keys: string[]): string | undefined => {
  if (!r) return undefined;
  for (const k of keys) if (typeof r[k] === 'string' && (r[k] as string).trim()) return (r[k] as string).trim();
  return undefined;
};

function writeFileAtomic(targetPath: string, content: string): void {
  mkdirSync(dirname(targetPath), { recursive: true });
  const tmp = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, content, 'utf8');
  try { renameSync(tmp, targetPath); } catch {
    writeFileSync(targetPath, content, 'utf8');
    try { rmSync(tmp, { force: true }); } catch { /* ignore */ }
  }
}

function parseArgsList(raw: unknown): readonly string[] | undefined {
  if (Array.isArray(raw)) return Object.freeze(raw.map((x) => String(x)).filter((s) => s.length > 0));
  if (typeof raw === 'string' && raw.trim()) {
    const trimmed = raw.trim();
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) return Object.freeze(parsed.map((x) => String(x)));
      } catch { /* fallback to whitespace split */ }
    }
    return Object.freeze(trimmed.split(/\s+/).filter(Boolean));
  }
  return undefined;
}

function parseAnchors(raw: unknown): SystemAdapterAnchors | undefined {
  const rec = asRec(raw);
  if (!rec) return undefined;
  const list = (k: string) => Array.isArray(rec[k]) ? Object.freeze(rec[k].map((x) => String(x).trim()).filter(Boolean)) : undefined;
  const repos = list('repos'), jenkinsPrefixes = list('jenkinsPrefixes'), serviceNames = list('serviceNames');
  if (!repos?.length && !jenkinsPrefixes?.length && !serviceNames?.length) return undefined;
  return Object.freeze({ ...(repos?.length ? { repos } : {}), ...(jenkinsPrefixes?.length ? { jenkinsPrefixes } : {}), ...(serviceNames?.length ? { serviceNames } : {}) });
}

export function createPersonalSourceStore(filePath: string) {
  let state: PersistedPersonalSourcesState = Object.freeze({ version: 1, sources: Object.freeze([]), localDirs: Object.freeze([]), localIcsFiles: Object.freeze([]) });

  const load = (): void => {
    if (!existsSync(filePath)) return;
    try {
      const raw = JSON.parse(readFileSync(filePath, 'utf8')) as Partial<PersistedPersonalSourcesState>;
      const sources = Array.isArray(raw?.sources)
        ? raw.sources.filter((s): s is PersonalSourceAsset => Boolean(s && typeof s.sourceId === 'string' && ALLOWED_KINDS.has(s.kind)))
        : [];
      const localDirs = Array.isArray(raw?.localDirs) ? raw.localDirs.filter((d): d is string => typeof d === 'string' && d.trim().length > 0) : [];
      const localIcsFiles = Array.isArray(raw?.localIcsFiles) ? raw.localIcsFiles.filter((f): f is string => typeof f === 'string' && f.trim().length > 0) : [];
      state = Object.freeze({ version: 1, sources: Object.freeze(sources), localDirs: Object.freeze(localDirs), localIcsFiles: Object.freeze(localIcsFiles) });
    } catch { /* ignore corrupted personal-sources.json */ }
  };
  load();

  const save = (next: PersistedPersonalSourcesState): void => {
    state = next;
    writeFileAtomic(filePath, JSON.stringify(next, null, 2));
  };

  const getState = (): PersistedPersonalSourcesState => state;

  const addLocalPath = (kind: 'dir' | 'ics', rawPath: string): LocalPathMutationResult => {
    const trimmed = rawPath.trim();
    if (!trimmed) return Object.freeze({ ok: false, status: 400, reason: 'path is required' });
    const resolved = resolve(trimmed);
    if (!existsSync(resolved)) return Object.freeze({ ok: false, status: 400, reason: `Local path does not exist: ${resolved}` });
    const st = statSync(resolved);
    if (kind === 'dir') {
      if (!st.isDirectory()) return Object.freeze({ ok: false, status: 400, reason: `Path is not a directory: ${resolved}` });
      const nextDirs = Object.freeze(Array.from(new Set([...state.localDirs, resolved])));
      save(Object.freeze({ ...state, localDirs: nextDirs }));
      return Object.freeze({ ok: true, status: 200, kind, path: resolved, localDirs: state.localDirs, localIcsFiles: state.localIcsFiles });
    }
    if (!st.isFile() || !resolved.toLowerCase().endsWith('.ics')) {
      return Object.freeze({ ok: false, status: 400, reason: 'Local calendar path must be an existing .ics file' });
    }
    if (st.size > MAX_LOCAL_ICS_BYTES) {
      return Object.freeze({ ok: false, status: 400, reason: `Local .ics file exceeds 5MB limit (${st.size} bytes)` });
    }
    const nextIcs = Object.freeze(Array.from(new Set([...state.localIcsFiles, resolved])));
    save(Object.freeze({ ...state, localIcsFiles: nextIcs }));
    return Object.freeze({ ok: true, status: 200, kind, path: resolved, localDirs: state.localDirs, localIcsFiles: state.localIcsFiles });
  };

  const removeLocalPath = (kind: 'dir' | 'ics', rawPath: string): LocalPathMutationResult => {
    const target = resolve(rawPath.trim());
    if (kind === 'dir') {
      const nextDirs = Object.freeze(state.localDirs.filter((d) => resolve(d) !== target && d !== rawPath.trim()));
      save(Object.freeze({ ...state, localDirs: nextDirs }));
    } else {
      const nextIcs = Object.freeze(state.localIcsFiles.filter((f) => resolve(f) !== target && f !== rawPath.trim()));
      save(Object.freeze({ ...state, localIcsFiles: nextIcs }));
    }
    return Object.freeze({ ok: true, status: 200, kind, path: target, localDirs: state.localDirs, localIcsFiles: state.localIcsFiles });
  };

  const registerSource = (
    raw: Record<string, unknown>,
    activeEnterpriseSourceIds: ReadonlySet<string> = new Set()
  ): RegisterAdapterSourceResult => {
    if (raw.readOnly === false) {
      return Object.freeze({ ok: false, status: 422, reason: 'Only readOnly adapters can be registered in WorkNerve v2' });
    }
    const rawScope = readStr(raw, 'scope') ?? 'personal';
    if (rawScope !== 'personal' && rawScope !== 'system') {
      return Object.freeze({ ok: false, status: 422, reason: `Unsupported scope "${rawScope}" (use 'personal' or 'system'; enterprise packages use GitOps)` });
    }
    const scope: PersonalSourceAssetScope = rawScope;
    const secretViolations = detectSecrets(raw);
    if (secretViolations.length > 0) {
      return Object.freeze({ ok: false, status: 422, reason: `Adapter configuration must not contain secrets (${secretViolations.length} violation(s))`, secretViolations });
    }
    if (raw.env !== undefined) {
      return Object.freeze({ ok: false, status: 422, reason: 'Arbitrary env overrides are forbidden on registered adapters' });
    }

    const portalRec = asRec(raw.portalConfig) ?? (asRec(raw.endpoint) && asRec(raw.fieldMap) ? raw : undefined);
    const kindStr = (readStr(raw, 'kind') ?? (portalRec ? 'portal' : '')).toLowerCase() as PersonalSourceAssetKind;
    if (!ALLOWED_KINDS.has(kindStr)) {
      return Object.freeze({ ok: false, status: 400, reason: `Unsupported adapter kind: ${kindStr || '<empty>'}` });
    }
    const sourceId = readStr(raw, 'sourceId', 'id') ?? readStr(portalRec, 'sourceId', 'id')
      ?? (kindStr === 'cli-gh' ? 'cli:gh' : kindStr === 'cli-glab' ? 'cli:glab' : '');
    if (!sourceId) return Object.freeze({ ok: false, status: 400, reason: 'sourceId is required' });
    if (activeEnterpriseSourceIds.has(sourceId)) {
      return Object.freeze({ ok: false, status: 409, reason: `sourceId "${sourceId}" is owned by the active team package and cannot be shadowed` });
    }

    const systemSlug = scope === 'system' ? (readStr(raw, 'systemSlug') ?? sourceId.replace(/[^a-z0-9._-]+/gi, '-').toLowerCase()) : undefined;
    const defaultSpaceId = scope === 'system' ? `space:system:${systemSlug}` : `space:personal:${sourceId}`;
    const spaceId = readStr(raw, 'spaceId') ?? readStr(portalRec, 'spaceId') ?? defaultSpaceId;
    const rawBaseUrl = readStr(raw, 'baseUrl', 'url') ?? readStr(portalRec, 'baseUrl', 'url');
    const baseUrl = rawBaseUrl ? sanitizeRemoteUrl(rawBaseUrl) : undefined;

    if (kindStr === 'portal') {
      const ep = asRec(portalRec?.endpoint), fm = asRec(portalRec?.fieldMap);
      if (!portalRec || !baseUrl || !readStr(ep, 'path') || !readStr(fm, 'id')) {
        return Object.freeze({ ok: false, status: 400, reason: 'Declarative portal config requires baseUrl, endpoint.path, and fieldMap.id' });
      }
    }
    let command: string | undefined, args: readonly string[] | undefined;
    if (kindStr === 'external-command') {
      command = readStr(raw, 'command');
      if (!command) return Object.freeze({ ok: false, status: 400, reason: 'external-command requires a command executable' });
      if (isForbiddenShellCommand(command)) {
        return Object.freeze({ ok: false, status: 422, reason: `Shell or script-host command "${command}" is forbidden; specify a direct read-only executable` });
      }
      args = parseArgsList(raw.args);
      if (args) {
        const parsedArgViolations = detectSecrets({ args });
        if (parsedArgViolations.length > 0) {
          return Object.freeze({ ok: false, status: 422, reason: `External command arguments must not contain secrets (${parsedArgViolations.length} violation(s))`, secretViolations: parsedArgViolations });
        }
      }
    }

    const sanitizedPortalConfig = portalRec ? (() => {
      const { url: _dropRawUrl, ...restPortal } = portalRec;
      return Object.freeze({ ...restPortal, sourceId, baseUrl, spaceId });
    })() : undefined;

    const asset: PersonalSourceAsset = Object.freeze({
      sourceId,
      kind: kindStr,
      name: readStr(raw, 'name') ?? (kindStr === 'cli-gh' ? 'GitHub CLI (本机)' : kindStr === 'cli-glab' ? 'GitLab CLI (本机)' : sourceId),
      scope,
      readOnly: true,
      ...(systemSlug ? { systemSlug } : {}),
      ...(parseAnchors(raw.anchors) ? { anchors: parseAnchors(raw.anchors) } : {}),
      ...(baseUrl ? { baseUrl } : {}),
      spaceId,
      ...(readStr(raw, 'projectPath') ? { projectPath: readStr(raw, 'projectPath') } : {}),
      ...(readStr(raw, 'jobPath') ? { jobPath: readStr(raw, 'jobPath') } : {}),
      ...(readStr(raw, 'repo') ? { repo: readStr(raw, 'repo') } : {}),
      ...(sanitizedPortalConfig ? { portalConfig: sanitizedPortalConfig } : {}),
      ...(readStr(raw, 'capabilityRef') ? { capabilityRef: readStr(raw, 'capabilityRef') } : {}),
      ...(command ? { command } : {}),
      ...(args ? { args } : {}),
      ...(typeof raw.timeoutMs === 'number' && Number.isFinite(raw.timeoutMs) ? { timeoutMs: Math.min(15_000, Math.max(500, raw.timeoutMs)) } : {}),
      ...(typeof raw.intervalMs === 'number' && raw.intervalMs >= 5_000 ? { intervalMs: raw.intervalMs } : {}),
      enabled: raw.enabled !== false,
      requiresLocalApproval: false
    });
    const nextSources = Object.freeze([...state.sources.filter((s) => s.sourceId !== sourceId), asset]);
    save(Object.freeze({ ...state, sources: nextSources }));
    return Object.freeze({ ok: true, status: 200, source: asset });
  };

  const removeSource = (sourceId: string): boolean => {
    const before = state.sources.length;
    const nextSources = Object.freeze(state.sources.filter((s) => s.sourceId !== sourceId));
    if (nextSources.length === before) return false;
    save(Object.freeze({ ...state, sources: nextSources }));
    return true;
  };

  const mergeImportedSources = (
    imported: readonly PersonalSourceAsset[],
    activeEnterpriseSourceIds: ReadonlySet<string> = new Set()
  ): number => {
    if (!imported.length) return 0;
    const byId = new Map<string, PersonalSourceAsset>(state.sources.map((s) => [s.sourceId, s]));
    let added = 0;
    for (const src of imported) {
      if (activeEnterpriseSourceIds.has(src.sourceId)) continue;
      const safe = src.kind === 'external-command'
        ? Object.freeze({ ...src, enabled: false, requiresLocalApproval: true })
        : src;
      byId.set(safe.sourceId, safe);
      added++;
    }
    save(Object.freeze({ ...state, sources: Object.freeze([...byId.values()]) }));
    return added;
  };

  return Object.freeze({ getState, addLocalPath, removeLocalPath, registerSource, removeSource, mergeImportedSources });
}

export type PersonalSourceStore = ReturnType<typeof createPersonalSourceStore>;
