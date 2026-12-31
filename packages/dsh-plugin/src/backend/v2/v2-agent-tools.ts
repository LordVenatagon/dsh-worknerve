import {
  DEFAULT_ACTIVE_LAYERS, LAYER_IDS, WORK_MODES, WORKNERVE_V2_TOOL_NAMES,
  type CivilDate, type DeterministicContextFrameV2, type EpistemicState, type LayerId,
  type ProjectedEntity, type ProjectedPainAlert, type ProjectedWorkspaceSnapshot,
  type SessionBindingV2, type SourceWatermark, type ViewGroupBy, type ViewSpecV2,
  type ViewZoomPreset, type WorkMode, type WorkNerveV2ToolName
} from '@worknerve/contracts/kernel';
import type { WorkNerveKernelV2 } from '@worknerve/core/structure';

/**
 * Layer 3 Track B: Atomic Native Agent Tools (ADR-0008 v2).
 * Implements the 5 frozen native WorkNerve tools (`WORKNERVE_V2_TOOL_NAMES`)
 * with bounded ViewSpec Undo (max 30), fail-closed validation, zero secrets/host-path
 * leakage, and zero legacy `ask-map-analyzer` regex routing.
 */

export const MAX_QUERY_FACTS_LIMIT = 50;
export const MAX_VIEW_SPEC_UNDO_DEPTH = 30;
export const DEFAULT_VIEW_SPEC_V2: ViewSpecV2 = Object.freeze({ version: 1, activeLayers: DEFAULT_ACTIVE_LAYERS, groupBy: 'flat' });

const LAYER_ID_SET = new Set<string>(LAYER_IDS);
const WORK_MODE_SET = new Set<string>(WORK_MODES);
const EPISTEMIC_SET = new Set<string>(['blind', 'drifted', 'unknown', 'clean']);
const GROUP_BY_SET = new Set<string>(['flat', 'space', 'risk', 'owner', 'release-train']);
const ZOOM_PRESET_SET = new Set<string>(['day', 'week', 'month', 'quarter']);
const CIVIL_DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export type BindingResultLike =
  | SessionBindingV2
  | null
  | Readonly<{ ok?: boolean; binding?: SessionBindingV2 | null; error?: string; [key: string]: unknown }>;

/** Minimal structural contract for Track A's session proprioception manager. */
export type ProprioceptionPort = Readonly<{
  latchSessionOnStart: (input: { sessionId: string; branch?: string; repo?: string; explicitEntityId?: string; ephemeralCapsule?: boolean; nowMs?: number }) => BindingResultLike;
  manualBindSession: (input: { sessionId: string; entityId: string; branch?: string; repo?: string; ephemeralCapsule?: boolean; nowMs?: number }) => BindingResultLike;
  promoteCapsuleSession: (sessionId: string, nowMs?: number) => BindingResultLike;
  observeBranchChange: (sessionId: string, newBranch: string) => Readonly<{ drifted: boolean; binding?: SessionBindingV2 | null; [key: string]: unknown }>;
  unbindSession?: (sessionId: string) => boolean | void;
  getBinding: (sessionId: string) => SessionBindingV2 | null | undefined;
  listBindings: (options?: { includeEphemeral?: boolean }) => readonly SessionBindingV2[];
  subscribe?: (listener: (event: any) => void) => () => void;
  buildDeterministicContextFrame: (sessionId: string, snapshot: ProjectedWorkspaceSnapshot, options?: { referenceDate?: CivilDate }) => DeterministicContextFrameV2 | null;
}>;

export type SyncCoordinatorPort = Readonly<{
  isQuiesced: () => boolean;
  isIdle: () => boolean;
  getInFlightCount: (host?: string) => number;
  getHostStats?: () => Readonly<Record<string, Readonly<{ active: number; queued: number; peak: number }>>>;
}>;

export type ViewSpecUndoMeta = Readonly<{ canUndo: boolean; undoDepth: number; action: 'update' | 'undo' }>;
export type ViewSpecListener = (viewSpec: ViewSpecV2, meta: ViewSpecUndoMeta) => void;
export type ViewSpecUpdateResult = Readonly<{ ok: boolean; viewSpec: ViewSpecV2; canUndo: boolean; undoDepth: number; error?: string }>;
export type ToolInvokeContext = Readonly<{ sessionId?: string }>;
export type WorkNerveV2ToolDefinition = Readonly<{ name: WorkNerveV2ToolName; description: string; parameters: Readonly<Record<string, unknown>> }>;

export type WorkNerveV2ToolboxDeps = Readonly<{
  kernel: WorkNerveKernelV2;
  proprioception?: ProprioceptionPort;
  syncSource?: (sourceId: string) => Promise<unknown> | unknown;
  manageSource?: (args: Record<string, unknown>) => Promise<Readonly<Record<string, unknown>>> | Readonly<Record<string, unknown>>;
  syncCoordinator?: SyncCoordinatorPort;
  initialViewSpec?: Partial<Omit<ViewSpecV2, 'version'>>;
  nowMs?: () => number;
}>;

export type WorkNerveV2Toolbox = Readonly<{
  definitions: readonly WorkNerveV2ToolDefinition[];
  invoke: (toolName: string, args: unknown, execCtx?: ToolInvokeContext) => Promise<Readonly<Record<string, unknown>>>;
  getViewSpec: () => ViewSpecV2;
  getCurrentViewSpec: () => ViewSpecV2;
  applyViewSpec: (patch: Record<string, unknown>) => ViewSpecUpdateResult;
  undoViewSpec: () => ViewSpecUpdateResult;
  undoCanvasView: () => ViewSpecUpdateResult;
  getUndoDepth: () => number;
  subscribeViewSpec: (listener: ViewSpecListener) => () => void;
}>;

export function sanitizeDiagnosticText(raw: string): string {
  return raw
    .replace(/(?:Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]{6,}/gi, '[redacted-token]')
    .replace(/\b(?:ghp|gho|ghu|ghs|glpat|xoxb|xoxp)_[A-Za-z0-9_-]{8,}\b/g, '[redacted-token]')
    .replace(/(?:cookie|authorization|password|passwd|secret|api[-_]?key|token)\s*[:=]\s*[^\s,;]+/gi, '[redacted-secret]')
    .replace(/file:\/\/\/[^\s"'<>]+/gi, '[redacted-path]')
    .replace(/[A-Za-z]:\\(?:[^\s"'<>|*?]+\\)*[^\s"'<>|*?]+/g, '[redacted-path]')
    .replace(/(?:\/(?:Users|home|var|etc|opt|tmp|root|mnt|srv)\/[^\s"'<>]+)/g, '[redacted-path]');
}

export function extractSessionBinding(result: BindingResultLike): SessionBindingV2 | null {
  if (!result || typeof result !== 'object') return null;
  if ('sessionId' in result && 'entityId' in result && typeof result.sessionId === 'string') return result as SessionBindingV2;
  if ('binding' in result && result.binding && typeof result.binding === 'object') return result.binding as SessionBindingV2;
  return null;
}

function trimOpt(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
}

function formatCivilDate(ms: number, timeZone: string): CivilDate {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ms));
    return `${parts.find(p => p.type === 'year')?.value ?? '1970'}-${parts.find(p => p.type === 'month')?.value ?? '01'}-${parts.find(p => p.type === 'day')?.value ?? '01'}` as CivilDate;
  } catch {
    return new Date(ms).toISOString().slice(0, 10) as CivilDate;
  }
}

function sanitizeSourceWatermark(src: SourceWatermark): Readonly<Record<string, unknown>> {
  return Object.freeze({
    sourceId: src.sourceId, kind: src.kind, health: src.health,
    observedMs: src.observedMs, watermarkAt: src.watermarkAt, ttlMs: src.ttlMs,
    ...(src.httpStatus !== undefined ? { httpStatus: src.httpStatus } : {}),
    ...(src.entityCount !== undefined ? { entityCount: src.entityCount } : {}),
    ...(src.reason ? { reason: sanitizeDiagnosticText(src.reason) } : {})
  });
}

function sanitizeDetailRecord(detail?: Readonly<Record<string, string | number | boolean | null>>) {
  if (!detail) return undefined;
  const out: Record<string, string | number | boolean | null> = {};
  for (const [k, v] of Object.entries(detail)) {
    if (/token|secret|password|cookie|auth|path|file|dir/i.test(k)) continue;
    out[k] = typeof v === 'string' ? sanitizeDiagnosticText(v) : v;
  }
  return Object.freeze(out);
}

function validateEnumArray(raw: unknown, allowed: Set<string>, field: string): { ok: true; values: string[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) return { ok: false, error: `${field} must be an array` };
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string' || !allowed.has(item)) return { ok: false, error: `Invalid value in ${field}: ${String(item)}` };
    if (!seen.has(item)) { seen.add(item); out.push(item); }
  }
  return { ok: true, values: out };
}

function parseFieldStr(patch: Record<string, unknown>, key: string, current: string | null | undefined, allowNull: boolean): { ok: true; value: string | null | undefined } | { ok: false; error: string } {
  if (!(key in patch) || patch[key] === undefined) return { ok: true, value: current };
  const raw = patch[key];
  if (raw === null || raw === '') return { ok: true, value: allowNull ? null : undefined };
  if (typeof raw === 'string') return { ok: true, value: allowNull ? raw.trim() : raw.trim().slice(0, 200) };
  return { ok: false, error: `${key} must be a string${allowNull ? ' or null' : ''}` };
}

function buildNextViewSpec(current: ViewSpecV2, patch: Record<string, unknown>): { ok: true; next: ViewSpecV2 } | { ok: false; error: string } {
  let activeLayers: readonly LayerId[] = current.activeLayers;
  if ('activeLayers' in patch && patch.activeLayers !== undefined) {
    const r = validateEnumArray(patch.activeLayers, LAYER_ID_SET, 'activeLayers');
    if (!r.ok) return r;
    activeLayers = Object.freeze(r.values as LayerId[]);
  }
  let groupBy: ViewGroupBy = current.groupBy;
  if ('groupBy' in patch && patch.groupBy !== undefined) {
    if (typeof patch.groupBy !== 'string' || !GROUP_BY_SET.has(patch.groupBy)) return { ok: false, error: `Invalid groupBy: ${String(patch.groupBy)}` };
    groupBy = patch.groupBy as ViewGroupBy;
  }
  const focusRes = parseFieldStr(patch, 'focusEntityId', current.focusEntityId, true);
  if (!focusRes.ok) return focusRes;
  const leafRes = parseFieldStr(patch, 'verticalLeafEntityId', current.verticalLeafEntityId, true);
  if (!leafRes.ok) return leafRes;
  const searchRes = parseFieldStr(patch, 'searchQuery', current.searchQuery, false);
  if (!searchRes.ok) return searchRes;
  const reasonRes = parseFieldStr(patch, 'reason', current.reason, false);
  if (!reasonRes.ok) return reasonRes;

  let zoomPreset = current.zoomPreset;
  if ('zoomPreset' in patch && patch.zoomPreset !== undefined) {
    if (typeof patch.zoomPreset !== 'string' || !ZOOM_PRESET_SET.has(patch.zoomPreset)) return { ok: false, error: `Invalid zoomPreset: ${String(patch.zoomPreset)}` };
    zoomPreset = patch.zoomPreset as ViewZoomPreset;
  }
  let scrollToDate = current.scrollToDate;
  if ('scrollToDate' in patch && patch.scrollToDate !== undefined) {
    if (patch.scrollToDate === null || patch.scrollToDate === '') scrollToDate = null;
    else if (typeof patch.scrollToDate === 'string' && CIVIL_DATE_RE.test(patch.scrollToDate.trim())) scrollToDate = patch.scrollToDate.trim() as CivilDate;
    else return { ok: false, error: 'scrollToDate must be YYYY-MM-DD or null' };
  }
  let filterWorkModes = current.filterWorkModes;
  if ('filterWorkModes' in patch && patch.filterWorkModes !== undefined) {
    const r = validateEnumArray(patch.filterWorkModes, WORK_MODE_SET, 'filterWorkModes');
    if (!r.ok) return r;
    filterWorkModes = Object.freeze(r.values as WorkMode[]);
  }
  let filterEpistemic = current.filterEpistemic;
  if ('filterEpistemic' in patch && patch.filterEpistemic !== undefined) {
    const r = validateEnumArray(patch.filterEpistemic, EPISTEMIC_SET, 'filterEpistemic');
    if (!r.ok) return r;
    filterEpistemic = Object.freeze(r.values as EpistemicState[]);
  }
  let highlightEntityIds = current.highlightEntityIds;
  if ('highlightEntityIds' in patch && patch.highlightEntityIds !== undefined) {
    if (!Array.isArray(patch.highlightEntityIds)) return { ok: false, error: 'highlightEntityIds must be an array of strings' };
    highlightEntityIds = Object.freeze([...new Set(patch.highlightEntityIds.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map(x => x.trim()))].slice(0, 50));
  }

  return {
    ok: true,
    next: Object.freeze({
      version: 1 as const, activeLayers, groupBy,
      ...(focusRes.value !== undefined ? { focusEntityId: focusRes.value } : {}),
      ...(zoomPreset !== undefined ? { zoomPreset } : {}),
      ...(scrollToDate !== undefined ? { scrollToDate } : {}),
      ...(filterWorkModes !== undefined ? { filterWorkModes } : {}),
      ...(filterEpistemic !== undefined ? { filterEpistemic } : {}),
      ...(searchRes.value !== undefined ? { searchQuery: searchRes.value ?? undefined } : {}),
      ...(leafRes.value !== undefined ? { verticalLeafEntityId: leafRes.value } : {}),
      ...(highlightEntityIds !== undefined ? { highlightEntityIds } : {}),
      ...(reasonRes.value !== undefined ? { reason: reasonRes.value ?? undefined } : {})
    })
  };
}

function summarizeEntity(e: ProjectedEntity): Readonly<Record<string, unknown>> {
  return Object.freeze({
    id: e.id, title: e.title, workMode: e.workMode, spaceId: e.spaceId, sourceId: e.sourceId,
    portalStatus: e.portalStatus, displayStatus: e.displayStatus, advancedByCodeOrCi: e.advancedByCodeOrCi,
    ...(e.portalNotYetUpdatedNote ? { portalNotYetUpdatedNote: e.portalNotYetUpdatedNote } : {}),
    scheduleState: e.scheduleState, startDate: e.startDate, originalPlanDate: e.originalPlanDate,
    currentPlanDate: e.currentPlanDate, epistemicState: e.epistemicState, staleSource: e.staleSource,
    pinned: e.pinned, painIds: e.painIds, linkedIds: e.linkedIds
  });
}

const STATUS_ZH_LABELS: Readonly<Record<string, string>> = Object.freeze({
  developing: '开发中 进行中',
  'in-progress': '进行中 开发中',
  open: '进行中 待处理',
  testing: '测试中',
  qa: '测试中',
  sit: '测试中',
  uat: '测试中',
  done: '已完成',
  released: '已完成 已发布',
  completed: '已完成',
  closed: '已完成 已关闭',
  merged: '已合入 已合并',
  todo: '待开始',
  backlog: '待开始',
  pending: '待开始',
  planned: '待开始 已排期',
  scheduled: '待开始 已排期',
  blocked: '阻塞 已阻塞',
  failed: '失败 构建失败 异常',
  failure: '失败 构建失败 异常',
  error: '失败 异常'
});
const QUERY_STOPWORD_RE = /(?:为什么|为何|怎么|怎样|如何|什么|哪些|多少|一下|当前|现在|目前|请问|帮我|告诉我|看看|分析|原因|是否|有没有|了吗|吗|呢|的|了|啊|呀|吧|[？?!！,，。.：:;；"'“”()（）\s]+)/g;
const QUERY_PAIN_INTENT_RE = /(?:风险|异常|失败|阻塞|偏离|告警|报错|延期|超期|封网)/;
const QUERY_EXPLICIT_ID_RE = /[A-Z]{2,10}-\d+/gi;

function viewSpecLayoutSignature(spec: ViewSpecV2): string {
  return JSON.stringify({
    activeLayers: spec.activeLayers,
    groupBy: spec.groupBy,
    focusEntityId: spec.focusEntityId ?? null,
    zoomPreset: spec.zoomPreset ?? null,
    scrollToDate: spec.scrollToDate ?? null,
    filterWorkModes: spec.filterWorkModes ?? null,
    filterEpistemic: spec.filterEpistemic ?? null,
    searchQuery: spec.searchQuery ?? '',
    highlightEntityIds: spec.highlightEntityIds ?? null
  });
}

function viewSpecFullSignature(spec: ViewSpecV2): string {
  return JSON.stringify([viewSpecLayoutSignature(spec), spec.verticalLeafEntityId ?? null, spec.reason ?? null]);
}

function stripLeafForUndo(spec: ViewSpecV2): ViewSpecV2 {
  if (spec.verticalLeafEntityId === undefined) return spec;
  const { verticalLeafEntityId: _leaf, ...rest } = spec;
  return Object.freeze(rest as ViewSpecV2);
}

function statusKeywordsForEntity(e: ProjectedEntity): string {
  const parts = [e.portalStatus, e.displayStatus];
  for (const raw of [e.portalStatus, e.displayStatus, ...Object.values(e.claims).map((c) => c?.status ?? '')]) {
    const mapped = STATUS_ZH_LABELS[raw.trim().toLowerCase()];
    if (mapped) parts.push(mapped);
  }
  if (e.epistemicState === 'drifted') parts.push('偏离 风险 异常');
  if (e.epistemicState === 'blind') parts.push('阻断 阻塞 风险 异常');
  return parts.join(' ');
}

function extractQueryTokens(rawQuery: string): Readonly<{ explicitIds: readonly string[]; tokens: readonly string[]; bigrams: readonly string[]; wantsPains: boolean }> {
  const explicitIds = [...new Set((rawQuery.match(QUERY_EXPLICIT_ID_RE) ?? []).map((id) => id.toUpperCase()))];
  const wantsPains = QUERY_PAIN_INTENT_RE.test(rawQuery);
  const stripped = rawQuery.replace(QUERY_EXPLICIT_ID_RE, ' ').replace(QUERY_STOPWORD_RE, ' ');
  const tokenSet = new Set<string>();
  const bigramSet = new Set<string>();
  for (const seg of stripped.split(/\s+/).map((s) => s.trim().toLowerCase()).filter((s) => s.length >= 2)) {
    tokenSet.add(seg);
    if (/[\u4e00-\u9fff]/.test(seg) && seg.length > 2) {
      for (let i = 0; i <= seg.length - 2 && bigramSet.size < 24; i++) {
        bigramSet.add(seg.slice(i, i + 2));
      }
    }
  }
  return Object.freeze({ explicitIds, tokens: [...tokenSet], bigrams: [...bigramSet], wantsPains });
}

function sortPains(pains: readonly ProjectedPainAlert[]): ProjectedPainAlert[] {
  return [...pains].sort((a, b) => (a.severity !== b.severity ? (a.severity === 'danger' ? -1 : 1) : a.painId.localeCompare(b.painId)));
}

function makeToolDef(name: WorkNerveV2ToolName, description: string, properties: Record<string, unknown>): WorkNerveV2ToolDefinition {
  return Object.freeze({ name, description, parameters: { type: 'object', properties, additionalProperties: false } });
}

const TOOL_DEFINITIONS: readonly WorkNerveV2ToolDefinition[] = Object.freeze([
  makeToolDef(WORKNERVE_V2_TOOL_NAMES[0], 'Query WorkNerve v2 projected entities (portalStatus/displayStatus/A4 notes), relations, active pains, upcoming freeze dates, and stale sources.', {
    entityId: { type: 'string' }, spaceId: { type: 'string' },
    workMode: { type: 'string', enum: [...WORK_MODES] },
    epistemicState: { type: 'string', enum: ['blind', 'drifted', 'unknown', 'clean'] },
    onlyWithPains: { type: 'boolean' }, searchQuery: { type: 'string' },
    limit: { type: 'number' }
  }),
  makeToolDef(WORKNERVE_V2_TOOL_NAMES[1], 'Validate and apply a ViewSpecV2 update with bounded Undo (max 30) and live SSE broadcast.', {
    activeLayers: { type: 'array', items: { type: 'string', enum: [...LAYER_IDS] } },
    groupBy: { type: 'string', enum: ['flat', 'space', 'risk', 'owner', 'release-train'] },
    focusEntityId: { oneOf: [{ type: 'string' }, { type: 'null' }] }, zoomPreset: { type: 'string', enum: ['day', 'week', 'month', 'quarter'] },
    scrollToDate: { oneOf: [{ type: 'string' }, { type: 'null' }] }, filterWorkModes: { type: 'array', items: { type: 'string', enum: [...WORK_MODES] } },
    filterEpistemic: { type: 'array', items: { type: 'string', enum: ['blind', 'drifted', 'unknown', 'clean'] } },
    searchQuery: { type: 'string' }, verticalLeafEntityId: { oneOf: [{ type: 'string' }, { type: 'null' }] },
    highlightEntityIds: { type: 'array', items: { type: 'string' } }, reason: { type: 'string' }
  }),
  makeToolDef(WORKNERVE_V2_TOOL_NAMES[2], 'Bind a sessionId to an existing WorkNerve entityId, or promote a capsule session to DSH sidebar (Decision A5). Fails closed if entityId does not exist.', {
    sessionId: { type: 'string' }, entityId: { type: 'string' }, ephemeralCapsule: { type: 'boolean' }, promoteToSidebar: { type: 'boolean' }
  }),
  makeToolDef(WORKNERVE_V2_TOOL_NAMES[3], 'Trigger an optional source sync callback or inspect SourceWatermark health and sanitized diagnostics (zero secrets/host paths).', {
    sourceId: { type: 'string' }
  }),
  makeToolDef(WORKNERVE_V2_TOOL_NAMES[4], 'Discover real local host capabilities (Git repos/remotes, mounted DSH MCP server names, installed PATH dev CLIs, local dirs/.ics) or register/remove zero-secret personal read-only sources after user confirmation. Enterprise and system packages use independent GitOps repos; never accepts secrets or shell wrappers.', {
    action: { type: 'string', enum: ['discover', 'list', 'register', 'remove', 'add-local', 'remove-local'] },
    sourceId: { type: 'string' },
    name: { type: 'string' },
    kind: { type: 'string', enum: ['portal', 'external-command', 'gitlab', 'github', 'jenkins', 'ical', 'cli-gh', 'cli-glab', 'dir', 'ics'] },
    scope: { type: 'string', enum: ['personal'] },
    baseUrl: { type: 'string' },
    spaceId: { type: 'string' },
    capabilityRef: { type: 'string' },
    command: { type: 'string' },
    args: { type: 'array', items: { type: 'string' } },
    timeoutMs: { type: 'number' },
    path: { type: 'string' },
    portalConfig: { type: 'object' }
  })
]);

export function createWorkNerveV2Toolbox(deps: WorkNerveV2ToolboxDeps): WorkNerveV2Toolbox {
  const nowMs = deps.nowMs ?? (() => Date.now());
  const init = deps.initialViewSpec ? buildNextViewSpec(DEFAULT_VIEW_SPEC_V2, deps.initialViewSpec as Record<string, unknown>) : null;
  let currentViewSpec: ViewSpecV2 = init && init.ok ? init.next : DEFAULT_VIEW_SPEC_V2;
  const undoStack: ViewSpecV2[] = [];
  const viewSpecListeners = new Set<ViewSpecListener>();

  const notifyViewSpec = (action: 'update' | 'undo'): void => {
    const meta: ViewSpecUndoMeta = Object.freeze({ canUndo: undoStack.length > 0, undoDepth: undoStack.length, action });
    for (const listener of [...viewSpecListeners]) {
      try { listener(currentViewSpec, meta); } catch { /* isolate subscriber */ }
    }
  };

  const applyViewSpec = (patch: Record<string, unknown>): ViewSpecUpdateResult => {
    const built = buildNextViewSpec(currentViewSpec, patch);
    if (!built.ok) return Object.freeze({ ok: false, error: built.error, viewSpec: currentViewSpec, canUndo: undoStack.length > 0, undoDepth: undoStack.length });
    if (viewSpecFullSignature(built.next) === viewSpecFullSignature(currentViewSpec)) {
      return Object.freeze({ ok: true, viewSpec: currentViewSpec, canUndo: undoStack.length > 0, undoDepth: undoStack.length });
    }
    const layoutChanged = viewSpecLayoutSignature(built.next) !== viewSpecLayoutSignature(currentViewSpec);
    if (layoutChanged) {
      undoStack.push(stripLeafForUndo(currentViewSpec));
      if (undoStack.length > MAX_VIEW_SPEC_UNDO_DEPTH) undoStack.shift();
    }
    currentViewSpec = built.next;
    notifyViewSpec('update');
    return Object.freeze({ ok: true, viewSpec: currentViewSpec, canUndo: undoStack.length > 0, undoDepth: undoStack.length });
  };

  const undoViewSpec = (): ViewSpecUpdateResult => {
    const previous = undoStack.pop();
    if (!previous) return Object.freeze({ ok: false, error: 'Undo stack is empty', viewSpec: currentViewSpec, canUndo: false, undoDepth: 0 });
    currentViewSpec = previous;
    notifyViewSpec('undo');
    return Object.freeze({ ok: true, viewSpec: currentViewSpec, canUndo: undoStack.length > 0, undoDepth: undoStack.length });
  };

  const runQueryFacts = (rawArgs: Record<string, unknown>): Readonly<Record<string, unknown>> => {
    const entityId = trimOpt(rawArgs.entityId);
    const spaceId = trimOpt(rawArgs.spaceId);
    const workMode = trimOpt(rawArgs.workMode);
    const epistemicState = trimOpt(rawArgs.epistemicState);
    const onlyWithPains = rawArgs.onlyWithPains === true;
    const searchQuery = trimOpt(rawArgs.searchQuery)?.toLowerCase();
    const limit = Math.max(1, Math.min(MAX_QUERY_FACTS_LIMIT, typeof rawArgs.limit === 'number' && Number.isFinite(rawArgs.limit) ? Math.floor(rawArgs.limit) : MAX_QUERY_FACTS_LIMIT));
    if (workMode && !WORK_MODE_SET.has(workMode)) return Object.freeze({ ok: false, error: `Invalid workMode: ${workMode}` });
    if (epistemicState && !EPISTEMIC_SET.has(epistemicState)) return Object.freeze({ ok: false, error: `Invalid epistemicState: ${epistemicState}` });

    const snapshot = deps.kernel.getSnapshot();
    const spaceNameById = new Map(snapshot.spaces.map((s) => [s.spaceId, s.name]));
    const personNameById = new Map(snapshot.people.map((p) => [p.personId, p.displayName]));
    const painSummariesByEntity = new Map<string, string>();
    for (const p of snapshot.pains) {
      if (p.entityId) {
        painSummariesByEntity.set(p.entityId, `${painSummariesByEntity.get(p.entityId) ?? ''} ${p.kind} ${p.summary}`);
      }
    }
    const buildCorpus = (e: ProjectedEntity): string => {
      const spaceName = spaceNameById.get(e.spaceId) ?? '';
      const peopleText = e.participants.map((p) => personNameById.get(p.personId) ?? p.personId).join(' ');
      const painText = painSummariesByEntity.get(e.id) ?? '';
      return `${e.id} ${e.title} ${e.spaceId} ${spaceName} ${e.linkedIds.join(' ')} ${peopleText} ${statusKeywordsForEntity(e)} ${painText}`.toLowerCase();
    };
    const baseCandidates = snapshot.entities.filter(e =>
      (!entityId || e.id === entityId) &&
      (!spaceId || e.spaceId === spaceId) &&
      (!workMode || e.workMode === workMode) &&
      (!epistemicState || e.epistemicState === epistemicState) &&
      (!onlyWithPains || e.painIds.length > 0)
    );
    let matchedAll: ProjectedEntity[];
    if (!searchQuery || entityId) {
      matchedAll = baseCandidates;
    } else {
      const corpusById = new Map(baseCandidates.map((e) => [e.id, buildCorpus(e)]));
      const exact = baseCandidates.filter((e) => (corpusById.get(e.id) ?? '').includes(searchQuery));
      if (exact.length > 0) {
        matchedAll = exact;
      } else {
        const { explicitIds, tokens, bigrams, wantsPains } = extractQueryTokens(searchQuery);
        if (explicitIds.length > 0) {
          const idMatches = baseCandidates.filter((e) => {
            const upId = e.id.toUpperCase();
            return explicitIds.includes(upId) || e.linkedIds.some((lid) => explicitIds.includes(lid.toUpperCase()));
          });
          if (idMatches.length > 0) {
            matchedAll = idMatches;
          } else {
            matchedAll = [];
          }
        } else {
          const scored = baseCandidates.map((e) => {
            const corpus = corpusById.get(e.id) ?? '';
            let score = 0;
            for (const tok of tokens) if (corpus.includes(tok)) score += 4;
            let bigramHits = 0;
            for (const bg of bigrams) {
              if (corpus.includes(bg)) { bigramHits++; score += 1; }
            }
            if (wantsPains && (e.painIds.length > 0 || e.epistemicState !== 'clean')) {
              score += score > 0 ? 3 : 2;
            }
            const hasStrongHit = score >= 4 || bigramHits >= 2 || (wantsPains && (e.painIds.length > 0 || e.epistemicState !== 'clean'));
            return { e, score: hasStrongHit ? score : 0 };
          }).filter((item) => item.score > 0).sort((a, b) => b.score - a.score);
          matchedAll = scored.map((item) => item.e);
        }
      }
    }
    const sliced = matchedAll.slice(0, limit);
    const matchedIds = new Set(sliced.map(e => e.id));
    const relations = snapshot.relations.filter(r => matchedIds.has(r.fromId) || matchedIds.has(r.toId)).slice(0, 100);
    const activePains = sortPains(snapshot.pains.filter(p => !p.presentationMuted && (
      entityId ? p.entityId === entityId
        : spaceId ? (p.spaceId === spaceId || (p.entityId !== undefined && matchedIds.has(p.entityId)))
          : (!p.entityId || matchedIds.has(p.entityId))
    ))).slice(0, 50);
    const today = formatCivilDate(snapshot.evalTimeMs, snapshot.businessTimeZone);
    const upcomingFreezeDates = snapshot.calendarDays
      .filter(d => d.releaseStatus === 'freeze' && d.civilDate >= today)
      .sort((a, b) => a.civilDate.localeCompare(b.civilDate)).slice(0, 16)
      .map(d => Object.freeze({ civilDate: d.civilDate, workStatus: d.workStatus, ...(d.label ? { label: d.label } : {}) }));
    const staleSources = snapshot.sources
      .filter(s => s.health !== 'fresh' || (snapshot.evalTimeMs - s.observedMs) > s.ttlMs)
      .map(sanitizeSourceWatermark);

    return Object.freeze({
      ok: true, commitSeq: snapshot.commitSeq, totalMatched: matchedAll.length,
      entities: sliced.map(summarizeEntity), relations, activePains, upcomingFreezeDates, staleSources
    });
  };

  const runLinkSession = (rawArgs: Record<string, unknown>, execCtx?: ToolInvokeContext): Readonly<Record<string, unknown>> => {
    if (!deps.proprioception) return Object.freeze({ ok: false, error: 'Session proprioception manager is not configured' });
    const sessionId = trimOpt(rawArgs.sessionId) ?? trimOpt(execCtx?.sessionId);
    if (!sessionId) return Object.freeze({ ok: false, error: 'sessionId is required' });
    const entityId = trimOpt(rawArgs.entityId);
    const promoteToSidebar = rawArgs.promoteToSidebar === true;
    const ephemeralCapsule = typeof rawArgs.ephemeralCapsule === 'boolean' ? rawArgs.ephemeralCapsule : undefined;
    const snapshot = deps.kernel.getSnapshot();
    const hasEntity = (id: string) => snapshot.entities.some(e => e.id === id);

    if (entityId) {
      if (!hasEntity(entityId)) return Object.freeze({ ok: false, error: `Entity not found in snapshot: ${entityId}` });
      let binding = extractSessionBinding(deps.proprioception.manualBindSession({
        sessionId, entityId, ...(ephemeralCapsule !== undefined ? { ephemeralCapsule } : {}), nowMs: nowMs()
      }));
      if (!binding) return Object.freeze({ ok: false, error: `Failed to bind session ${sessionId} to ${entityId}` });
      if (promoteToSidebar) binding = extractSessionBinding(deps.proprioception.promoteCapsuleSession(sessionId, nowMs())) ?? binding;
      return Object.freeze({ ok: true, binding, promotedToSidebar: binding.promotedToSidebar });
    }
    if (!promoteToSidebar) return Object.freeze({ ok: false, error: 'entityId is required (or promoteToSidebar: true for an already-bound session)' });
    const existing = deps.proprioception.getBinding(sessionId);
    if (!existing) return Object.freeze({ ok: false, error: `Session is not bound and entityId was not provided: ${sessionId}` });
    if (!hasEntity(existing.entityId)) return Object.freeze({ ok: false, error: `Bound entity no longer exists in snapshot: ${existing.entityId}` });
    const binding = extractSessionBinding(deps.proprioception.promoteCapsuleSession(sessionId, nowMs()));
    return binding
      ? Object.freeze({ ok: true, binding, promotedToSidebar: binding.promotedToSidebar })
      : Object.freeze({ ok: false, error: `Failed to promote session: ${sessionId}` });
  };

  const runSyncSource = async (rawArgs: Record<string, unknown>): Promise<Readonly<Record<string, unknown>>> => {
    const sourceId = trimOpt(rawArgs.sourceId);
    let triggered = false;
    let syncSummary: string | undefined;
    if (sourceId && deps.syncSource) {
      try {
        const raw = await deps.syncSource(sourceId);
        triggered = true;
        if (raw && typeof raw === 'object' && (raw as { ok?: unknown }).ok === false) {
          const rawErr = (raw as { error?: unknown; summary?: unknown; reason?: unknown }).error
            ?? (raw as { summary?: unknown }).summary
            ?? (raw as { reason?: unknown }).reason
            ?? `Sync failed for ${sourceId}`;
          return Object.freeze({
            ok: false,
            triggered: true,
            sourceId,
            error: sanitizeDiagnosticText(String(rawErr)).slice(0, 300)
          });
        }
        syncSummary = typeof raw === 'string'
          ? sanitizeDiagnosticText(raw).slice(0, 300)
          : (raw && typeof raw === 'object' && typeof (raw as { summary?: unknown }).summary === 'string')
            ? sanitizeDiagnosticText((raw as { summary: string }).summary).slice(0, 300)
            : `Sync completed for ${sourceId}`;
      } catch (err) {
        return Object.freeze({ ok: false, triggered: true, sourceId, error: sanitizeDiagnosticText(err instanceof Error ? err.message : String(err)).slice(0, 300) });
      }
    }
    const snapshot = deps.kernel.getSnapshot();
    const matchingSources = sourceId ? snapshot.sources.filter(s => s.sourceId === sourceId) : snapshot.sources;
    if (sourceId && !triggered && matchingSources.length === 0) {
      return Object.freeze({ ok: false, triggered: false, sourceId, error: `Source not found: ${sourceId}`, availableSourceIds: snapshot.sources.map(s => s.sourceId) });
    }
    const diagnostics = deps.kernel.listDiagnostics(20).filter(d => !sourceId || d.sourceId === sourceId).map(d => Object.freeze({
      seq: d.seq, atMs: d.atMs, category: d.category, level: d.level,
      ...(d.sourceId ? { sourceId: d.sourceId } : {}),
      summary: sanitizeDiagnosticText(d.summary),
      ...(d.detail ? { detail: sanitizeDetailRecord(d.detail) } : {})
    }));
    const coordinator = deps.syncCoordinator ? Object.freeze({
      quiesced: deps.syncCoordinator.isQuiesced(), idle: deps.syncCoordinator.isIdle(),
      inFlightCount: deps.syncCoordinator.getInFlightCount(),
      activeHosts: deps.syncCoordinator.getHostStats ? Object.keys(deps.syncCoordinator.getHostStats()).length : 0
    }) : undefined;
    return Object.freeze({
      ok: true, triggered, ...(sourceId ? { sourceId } : {}), ...(syncSummary ? { syncSummary } : {}),
      sources: matchingSources.map(sanitizeSourceWatermark), diagnostics, ...(coordinator ? { coordinator } : {})
    });
  };

  const runRegisterSource = async (rawArgs: Record<string, unknown>): Promise<Readonly<Record<string, unknown>>> => {
    if (!deps.manageSource) {
      return Object.freeze({ ok: false, error: 'Source registration handler is not configured' });
    }
    try {
      const res = await deps.manageSource(rawArgs);
      if (res && typeof res === 'object') return Object.freeze({ ...res });
      return Object.freeze({ ok: false, error: 'Invalid source registration result' });
    } catch (err) {
      return Object.freeze({ ok: false, error: sanitizeDiagnosticText(err instanceof Error ? err.message : String(err)).slice(0, 300) });
    }
  };

  const invoke = async (toolName: string, args: unknown, execCtx?: ToolInvokeContext): Promise<Readonly<Record<string, unknown>>> => {
    const plain = args == null ? {} : (typeof args === 'object' && !Array.isArray(args) ? (args as Record<string, unknown>) : null);
    if (!plain) return Object.freeze({ ok: false, error: 'Tool arguments must be a JSON object' });
    if (toolName === 'worknerve_query_facts') return runQueryFacts(plain);
    if (toolName === 'worknerve_set_canvas_view') return applyViewSpec(plain);
    if (toolName === 'worknerve_link_session') return runLinkSession(plain, execCtx);
    if (toolName === 'worknerve_sync_source') return runSyncSource(plain);
    if (toolName === 'worknerve_register_source') return runRegisterSource(plain);
    return Object.freeze({ ok: false, code: 'unknown-tool', error: `Unknown WorkNerve v2 tool: ${toolName}` });
  };
  return Object.freeze({
    definitions: TOOL_DEFINITIONS, invoke,
    getViewSpec: () => currentViewSpec, getCurrentViewSpec: () => currentViewSpec,
    applyViewSpec, undoViewSpec, undoCanvasView: undoViewSpec, getUndoDepth: () => undoStack.length,
    subscribeViewSpec: (listener: ViewSpecListener) => { viewSpecListeners.add(listener); return () => { viewSpecListeners.delete(listener); }; }
  });
}

export function registerWorkNerveV2Tools(
  ctx: any,
  toolbox: WorkNerveV2Toolbox
): Readonly<{ registeredTools: readonly WorkNerveV2ToolName[]; dispose: () => void }> {
  let toolsService: any;
  try {
    toolsService = typeof ctx?.get === 'function' ? ctx.get('tools') : ctx?.tools;
  } catch {
    toolsService = undefined;
  }
  if (!toolsService || typeof toolsService.register !== 'function') {
    return Object.freeze({ registeredTools: Object.freeze([]), dispose: () => {} });
  }
  const disposers: Array<() => void> = [];
  const registeredTools: WorkNerveV2ToolName[] = [];
  const renderText = (_args: unknown, value: unknown) => [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value ?? null) }];
  for (const def of toolbox.definitions) {
    const disposer = toolsService.register({
      name: def.name, host: 'independent', description: def.description, parameters: def.parameters,
      output: { schema: { type: 'string' }, render: renderText },
      async execute(args: unknown, exec: any) {
        const sid = typeof exec?.agent?.id === 'string' ? exec.agent.id : typeof exec?.sessionId === 'string' ? exec.sessionId : undefined;
        return JSON.stringify(await toolbox.invoke(def.name, args, sid ? { sessionId: sid } : undefined));
      }
    });
    registeredTools.push(def.name);
    if (typeof disposer === 'function') disposers.push(disposer);
  }
  const dispose = () => { while (disposers.length > 0) { try { disposers.pop()?.(); } catch { /* ignore */ } } };
  if (typeof ctx.effect === 'function') ctx.effect(() => dispose);
  return Object.freeze({ registeredTools: Object.freeze(registeredTools), dispose });
}
