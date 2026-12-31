import {
  DEFAULT_ACTIVE_LAYERS, type HumanCorrectionPayload, type ProjectedEntity,
  type ProjectedPainAlert, type ProjectedSpace, type ProjectedWorkspaceSnapshot,
  type SessionBindingV2, type SourceWatermark, type SseDeltaEnvelope, type ViewSpecV2
} from '@worknerve/contracts/kernel';

/**
 * Layer 4 Track A: Framework-Free Reactive V2 Store (`useSyncExternalStore`-ready).
 * Consumes `/__worknerve/v2/*` HTTP + SSE, separates Spatial-Back Stack (Decision A2)
 * from `ViewSpec[]` Layout-Undo, and persists durable-only view preferences.
 */

export const WORKNERVE_V2_VIEW_MEMORY_KEY = 'worknerve.v2.viewMemory';
const DEFAULT_BASE_PATH = '/__worknerve/v2', MAX_STACK_DEPTH = 30;
export const DEFAULT_CLIENT_VIEW_SPEC_V2: ViewSpecV2 = Object.freeze({ version: 1, activeLayers: DEFAULT_ACTIVE_LAYERS, groupBy: 'flat', zoomPreset: 'day' });

export type SpatialBackEntry = Readonly<{ verticalLeafEntityId: string | null; focusEntityId: string | null; scrollY: number; centerDateMs: number; pxPerDay: number }>;
export type CameraAnchorSnapshot = Readonly<{ scrollY: number; centerDateMs: number; pxPerDay: number }>;
export type ColdStartDiscoveredTool = Readonly<{ tool: 'git' | 'gh' | 'glab'; available: boolean; authenticated: boolean; label: string }>;
export type ColdStartDiscoveryState = Readonly<{
  ok: true; status: 'scanning' | 'ready'; scannedAtMs: number; calendarReady: boolean; calendarDayCount: number;
  workspaceDirs: readonly string[]; discoveredRepos: readonly Readonly<{ repoName: string; branch: string; remoteHost?: string }>[];
  discoveredConfigFiles: readonly string[]; discoveredIcsFiles: readonly string[];
  signedInTools: readonly ColdStartDiscoveredTool[]; connectedPlatformCount: number; hasTeamConfig: boolean; entityCount: number;
}>;
export type LoginModalTab = 'connected' | 'add' | 'team' | 'everyday' | 'maintainer';
export type WorkNerveV2ClientState = Readonly<{
  loading: boolean; error: string | null; snapshot: ProjectedWorkspaceSnapshot | null;
  discovery: ColdStartDiscoveryState | null; rescanning: boolean;
  viewSpec: ViewSpecV2; canUndoView: boolean; undoDepth: number;
  spatialBackStack: readonly SpatialBackEntry[]; collapsedGroups: Readonly<Record<string, boolean>>;
  selectedEntityId: string | null; hoveredEntityId: string | null;
  sseConnected: boolean; sessions: readonly SessionBindingV2[];
  loginModalOpen: boolean; loginModalTab: LoginModalTab;
  searchOpen: boolean; lastTakeaway: string | null; lastToast: string | null;
}>;
export type WorkNerveV2StoreOptions = Readonly<{
  basePath?: string; initialSnapshot?: ProjectedWorkspaceSnapshot; initialViewSpec?: ViewSpecV2;
  fetchImpl?: typeof fetch; enableSse?: boolean; storage?: Storage;
}>;
export type WorkNerveV2Store = Readonly<{
  subscribe: (listener: () => void) => () => void; getState: () => WorkNerveV2ClientState;
  destroy: () => void; refresh: () => Promise<void>; rescanDiscovery: () => Promise<ColdStartDiscoveryState | null>;
  pushSpatialBack: (entry: SpatialBackEntry) => void; popSpatialBack: () => SpatialBackEntry | null;
  updateViewSpec: (patch: Partial<Omit<ViewSpecV2, 'version'>>) => Promise<ViewSpecV2>;
  undoViewSpec: () => Promise<ViewSpecV2>;
  enterVerticalLeaf: (entityId: string, cameraSnapshot: CameraAnchorSnapshot) => void;
  exitVerticalLeaf: () => SpatialBackEntry | null;
  toggleGroup: (groupId: string) => void; selectEntity: (id: string | null) => void; hoverEntity: (id: string | null) => void;
  setLoginModal: (open: boolean, tab?: LoginModalTab) => void; setSearchOpen: (open: boolean) => void;
  setLastTakeaway: (text: string | null) => void; setLastToast: (text: string | null) => void;
  ackPain: (entityId: string, painId: string) => Promise<Readonly<{ ok: boolean; error?: string }>>;
  invokeTool: (toolName: string, args?: Record<string, unknown>, sessionId?: string) => Promise<Readonly<Record<string, unknown>>>;
  submitLogin: (payload: Record<string, unknown>) => Promise<Readonly<Record<string, unknown>>>;
  promoteSession: (sessionId: string, entityId?: string | null) => Promise<Readonly<Record<string, unknown>>>;
  rebindSession: (sessionId: string, entityId: string, branch?: string) => Promise<boolean>;
  latchSession: (sessionId: string, entityId: string, ephemeralCapsule?: boolean) => Promise<boolean>;
}>;

type MutableStatePatch = { -readonly [K in keyof WorkNerveV2ClientState]?: WorkNerveV2ClientState[K] };
type DurablePrefs = Pick<ViewSpecV2, 'groupBy' | 'activeLayers' | 'zoomPreset'>;

function resolveStorage(explicit?: Storage): Storage | null {
  if (explicit) return explicit;
  try { return typeof globalThis !== 'undefined' && 'localStorage' in globalThis ? (globalThis.localStorage ?? null) : null; }
  catch { return null; }
}
function normalizeViewSpec(spec: Partial<ViewSpecV2> | undefined, fallback: ViewSpecV2): ViewSpecV2 {
  if (!spec || typeof spec !== 'object') return fallback;
  return Object.freeze({
    ...fallback, ...spec, version: 1 as const,
    activeLayers: Array.isArray(spec.activeLayers) ? spec.activeLayers : fallback.activeLayers,
    groupBy: typeof spec.groupBy === 'string' ? spec.groupBy : fallback.groupBy,
    zoomPreset: spec.zoomPreset ?? fallback.zoomPreset
  });
}
function pickDurablePrefs(spec: Partial<ViewSpecV2>): DurablePrefs {
  return Object.freeze({
    groupBy: typeof spec.groupBy === 'string' ? spec.groupBy : DEFAULT_CLIENT_VIEW_SPEC_V2.groupBy,
    activeLayers: Array.isArray(spec.activeLayers) && spec.activeLayers.length > 0 ? spec.activeLayers : DEFAULT_CLIENT_VIEW_SPEC_V2.activeLayers,
    zoomPreset: spec.zoomPreset ?? DEFAULT_CLIENT_VIEW_SPEC_V2.zoomPreset
  });
}
function isDefaultDurablePrefs(prefs: DurablePrefs): boolean {
  return prefs.groupBy === DEFAULT_CLIENT_VIEW_SPEC_V2.groupBy && (prefs.zoomPreset ?? 'day') === DEFAULT_CLIENT_VIEW_SPEC_V2.zoomPreset
    && prefs.activeLayers.length === DEFAULT_CLIENT_VIEW_SPEC_V2.activeLayers.length
    && prefs.activeLayers.every((l, i) => l === DEFAULT_CLIENT_VIEW_SPEC_V2.activeLayers[i]);
}
function isDefaultViewSpec(spec: ViewSpecV2): boolean {
  if (!isDefaultDurablePrefs(pickDurablePrefs(spec)) || spec.focusEntityId || spec.scrollToDate || spec.searchQuery || spec.verticalLeafEntityId) return false;
  return !(spec.filterWorkModes?.length || spec.filterEpistemic?.length || spec.highlightEntityIds?.length);
}
function loadViewMemory(storage: Storage | null): { viewSpec?: ViewSpecV2; collapsedGroups?: Record<string, boolean> } {
  if (!storage) return {};
  try {
    const raw = storage.getItem(WORKNERVE_V2_VIEW_MEMORY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: { viewSpec?: ViewSpecV2; collapsedGroups?: Record<string, boolean> } = {};
    const vs = parsed.viewSpec as Partial<ViewSpecV2> | undefined;
    if (vs && typeof vs === 'object' && Array.isArray(vs.activeLayers) && typeof vs.groupBy === 'string') {
      out.viewSpec = Object.freeze({ version: 1 as const, ...pickDurablePrefs(vs) });
    }
    const cg = parsed.collapsedGroups as Record<string, unknown> | undefined;
    if (cg && typeof cg === 'object' && !Array.isArray(cg)) {
      const clean: Record<string, boolean> = {};
      for (const [k, v] of Object.entries(cg)) if (typeof v === 'boolean') clean[k] = v;
      out.collapsedGroups = clean;
    }
    return out;
  } catch { return {}; }
}
function saveViewMemory(storage: Storage | null, viewSpec: ViewSpecV2, collapsedGroups: Readonly<Record<string, boolean>>): void {
  if (!storage) return;
  try { storage.setItem(WORKNERVE_V2_VIEW_MEMORY_KEY, JSON.stringify({ viewSpec: { version: 1 as const, ...pickDurablePrefs(viewSpec) }, collapsedGroups })); }
  catch { /* ignore */ }
}
function matchEntityIdBoundary(text: string, entities: readonly ProjectedEntity[]): string | undefined {
  const exact = entities.find((e) => e.id.toLowerCase() === text.toLowerCase());
  if (exact) return exact.id;
  for (const e of [...entities].sort((a, b) => b.id.length - a.id.length)) {
    const esc = e.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(^|[^A-Za-z0-9])${esc}(?=$|[^A-Za-z0-9])`, 'i').test(text)) return e.id;
  }
  return undefined;
}
function mergeByKey<T>(base: readonly T[], upserts: readonly T[], removed: readonly string[], keyOf: (item: T) => string): readonly T[] {
  if (upserts.length === 0 && removed.length === 0) return base;
  const map = new Map<string, T>(base.map((item) => [keyOf(item), item]));
  for (const k of removed) map.delete(k);
  for (const item of upserts) map.set(keyOf(item), item);
  return Object.freeze([...map.values()]);
}
export function applySseDelta(snapshot: ProjectedWorkspaceSnapshot, delta: SseDeltaEnvelope): ProjectedWorkspaceSnapshot {
  return Object.freeze({
    ...snapshot,
    commitSeq: Math.max(snapshot.commitSeq, delta.toCommitSeq), evalTimeMs: Math.max(snapshot.evalTimeMs, delta.emittedAtMs),
    entities: mergeByKey<ProjectedEntity>(snapshot.entities, delta.upsertedEntities, delta.removedEntityIds, (e) => e.id),
    spaces: mergeByKey<ProjectedSpace>(snapshot.spaces, delta.upsertedSpaces, [], (s) => s.spaceId),
    sources: mergeByKey<SourceWatermark>(snapshot.sources, delta.updatedSources, [], (s) => s.sourceId),
    pains: mergeByKey<ProjectedPainAlert>(snapshot.pains, delta.upsertedPains, delta.removedPainIds, (p) => p.painId)
  });
}
function upsertSessionList(sessions: readonly SessionBindingV2[], binding: SessionBindingV2 | null | undefined, removeId?: string): readonly SessionBindingV2[] {
  const map = new Map<string, SessionBindingV2>(sessions.map((s) => [s.sessionId, s]));
  if (removeId) map.delete(removeId);
  if (binding && typeof binding.sessionId === 'string') map.set(binding.sessionId, binding);
  return Object.freeze([...map.values()]);
}
const parseDiscovery = (data: Record<string, unknown>): ColdStartDiscoveryState | null =>
  data.ok === true && (data.status === 'scanning' || data.status === 'ready') ? Object.freeze(data as ColdStartDiscoveryState) : null;

export function createWorkNerveV2Store(options: WorkNerveV2StoreOptions = {}): WorkNerveV2Store {
  const basePath = (options.basePath ?? DEFAULT_BASE_PATH).replace(/\/+$/, '');
  const fetchFn: typeof fetch | undefined = options.fetchImpl ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : undefined);
  const storage = resolveStorage(options.storage);
  const memory = loadViewMemory(storage);
  const initialViewSpec = options.initialViewSpec
    ? normalizeViewSpec(options.initialViewSpec, DEFAULT_CLIENT_VIEW_SPEC_V2)
    : (memory.viewSpec ?? DEFAULT_CLIENT_VIEW_SPEC_V2);

  let state: WorkNerveV2ClientState = Object.freeze({
    loading: false, error: null, snapshot: options.initialSnapshot ?? null, discovery: null, rescanning: false,
    viewSpec: initialViewSpec, canUndoView: false, undoDepth: 0, spatialBackStack: Object.freeze([]),
    collapsedGroups: Object.freeze({ ...(memory.collapsedGroups ?? {}) }),
    selectedEntityId: initialViewSpec.focusEntityId ?? null, hoveredEntityId: null,
    sseConnected: false, sessions: Object.freeze([]),
    loginModalOpen: false, loginModalTab: 'connected', searchOpen: false, lastTakeaway: null, lastToast: null
  });

  const listeners = new Set<() => void>(), localUndoStack: ViewSpecV2[] = [];
  let destroyed = false, dataOpen = false, neuralOpen = false, serverVerticalLeafId: string | null = null;
  let hasUnsyncedDurablePrefs = Boolean(!options.initialViewSpec && memory.viewSpec && !isDefaultDurablePrefs(pickDurablePrefs(memory.viewSpec)));
  let dataStream: EventSource | null = null, neuralStream: EventSource | null = null, discoveryPollTimer: ReturnType<typeof setTimeout> | null = null;

  const setState = (patch: MutableStatePatch): void => {
    if (destroyed) return;
    state = Object.freeze({ ...state, ...patch });
    for (const listener of [...listeners]) { try { listener(); } catch { /* isolate subscriber */ } }
  };
  const persistMemory = () => saveViewMemory(storage, state.viewSpec, state.collapsedGroups);
  const clearDiscoveryPoll = () => { if (discoveryPollTimer !== null) { clearTimeout(discoveryPollTimer); discoveryPollTimer = null; } };
  const refreshSessions = () => requestJson('/sessions?includeEphemeral=1').then((r) => {
    if (!destroyed && r.ok && Array.isArray(r.data.sessions)) setState({ sessions: Object.freeze([...(r.data.sessions as SessionBindingV2[])]) });
  }).catch(() => {});

  async function requestJson(subPath: string, init?: RequestInit): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
    if (!fetchFn) return { ok: false, status: 0, data: { ok: false, error: 'fetch is unavailable' } };
    const res = await fetchFn(`${basePath}${subPath}`, { ...init, headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) } });
    let data: Record<string, unknown> = {};
    try { const j = await res.json(); if (j && typeof j === 'object' && !Array.isArray(j)) data = j as Record<string, unknown>; } catch { /* non-JSON */ }
    return { ok: res.ok && data.ok !== false, status: res.status, data };
  }

  const DISCOVERY_BACKOFF_MS = [400, 600, 900, 1300, 1800, 2200, 2500] as const;
  const scheduleDiscoveryPoll = (nextAttempt: number): void => {
    if (destroyed || nextAttempt > DISCOVERY_BACKOFF_MS.length) return;
    clearDiscoveryPoll();
    discoveryPollTimer = setTimeout(() => { discoveryPollTimer = null; void fetchDiscovery(nextAttempt); }, DISCOVERY_BACKOFF_MS[nextAttempt - 1] ?? 1500);
    (discoveryPollTimer as { unref?: () => void } | null)?.unref?.();
  };
  const fetchDiscovery = async (attempt = 0): Promise<ColdStartDiscoveryState | null> => {
    if (destroyed || !fetchFn) return null;
    const res = await requestJson('/discovery').catch(() => ({ ok: false, status: 0, data: {} as Record<string, unknown> }));
    if (destroyed || !res.ok) return null;
    const disc = parseDiscovery(res.data);
    if (!disc) return null;
    if (disc.status === 'scanning' && attempt < DISCOVERY_BACKOFF_MS.length) { setState({ discovery: disc }); scheduleDiscoveryPoll(attempt + 1); }
    else {
      clearDiscoveryPoll();
      const settled = disc.status === 'scanning' ? Object.freeze({ ...disc, status: 'ready' as const }) : disc;
      setState({ discovery: settled });
      if (attempt > 0 && settled.entityCount > (state.snapshot?.entities.length ?? 0)) void refresh();
    }
    return disc;
  };

  const refresh = async (): Promise<void> => {
    if (destroyed || !fetchFn) return;
    setState({ loading: true, error: null });
    try {
      const fb = { ok: false, status: 0, data: {} as Record<string, unknown> };
      const [snapRes, viewRes, sessRes, discRes] = await Promise.all([
        requestJson('/snapshot'), requestJson('/view-spec').catch(() => fb),
        requestJson('/sessions?includeEphemeral=1').catch(() => fb), requestJson('/discovery').catch(() => fb)
      ]);
      if (destroyed) return;
      const patch: MutableStatePatch = { loading: false };
      if (snapRes.ok && snapRes.data.snapshot && typeof snapRes.data.snapshot === 'object') { patch.snapshot = snapRes.data.snapshot as ProjectedWorkspaceSnapshot; patch.error = null; }
      else if (!snapRes.ok) patch.error = String(snapRes.data.error ?? snapRes.data.message ?? `HTTP ${snapRes.status}`);
      if (viewRes.ok && viewRes.data.viewSpec && typeof viewRes.data.viewSpec === 'object') {
        const serverSpec = normalizeViewSpec(viewRes.data.viewSpec as Partial<ViewSpecV2>, DEFAULT_CLIENT_VIEW_SPEC_V2);
        const serverUndoDepth = typeof viewRes.data.undoDepth === 'number' ? Math.max(0, viewRes.data.undoDepth) : 0;
        serverVerticalLeafId = serverSpec.verticalLeafEntityId ?? null;
        if (serverUndoDepth === 0 && isDefaultViewSpec(serverSpec) && !isDefaultDurablePrefs(pickDurablePrefs(state.viewSpec))) {
          hasUnsyncedDurablePrefs = true;
          patch.viewSpec = normalizeViewSpec(pickDurablePrefs(state.viewSpec), serverSpec);
          patch.canUndoView = false; patch.undoDepth = 0;
        } else {
          hasUnsyncedDurablePrefs = false; patch.viewSpec = serverSpec;
          patch.undoDepth = serverUndoDepth; patch.canUndoView = serverUndoDepth > 0 && viewRes.data.canUndo !== false;
        }
      }
      if (sessRes.ok && Array.isArray(sessRes.data.sessions)) patch.sessions = Object.freeze([...(sessRes.data.sessions as SessionBindingV2[])]);
      const disc = discRes.ok ? parseDiscovery(discRes.data) : null;
      if (disc) patch.discovery = disc;
      setState(patch);
      if (disc?.status === 'scanning') scheduleDiscoveryPoll(1); else if (disc?.status === 'ready') clearDiscoveryPoll();
      if (patch.viewSpec) persistMemory();
    } catch (err) {
      if (!destroyed) setState({ loading: false, error: err instanceof Error ? err.message : String(err) });
    }
  };

  const rescanDiscovery = async (): Promise<ColdStartDiscoveryState | null> => {
    if (destroyed || !fetchFn) return null;
    clearDiscoveryPoll(); setState({ rescanning: true });
    try {
      const res = await requestJson('/discovery/rescan', { method: 'POST', body: '{}' });
      if (destroyed) return null;
      const report = res.ok ? parseDiscovery(res.data) : null;
      if (report) setState({ discovery: report });
      await refresh();
      if (destroyed) return report;
      const count = Math.max(report?.entityCount ?? 0, state.snapshot?.entities.length ?? 0);
      setState({ rescanning: false, lastToast: count > 0 ? `已完成环境扫描：发现 ${count} 项工作动态` : '已完成环境扫描，可按需补充工作平台' });
      return state.discovery ?? report;
    } catch {
      if (!destroyed) setState({ rescanning: false, lastToast: '环境扫描未能完成，请稍后重试' });
      return null;
    }
  };

  const connectStreams = (): void => {
    const EventSourceCtor = typeof globalThis !== 'undefined' ? globalThis.EventSource : undefined;
    if (destroyed || typeof EventSourceCtor !== 'function') return;
    let dataErr = false, neuralErr = false;
    const syncConn = () => setState({ sseConnected: dataOpen || neuralOpen });
    const since = state.snapshot ? `?since=${state.snapshot.commitSeq}` : '';
    try {
      dataStream = new EventSourceCtor(`${basePath}/stream${since}`);
      dataStream.onopen = () => { const r = dataErr; dataErr = false; dataOpen = true; syncConn(); if (r) void refresh(); };
      dataStream.onerror = () => { dataErr = true; dataOpen = false; syncConn(); };
      dataStream.addEventListener('ready', (ev: Event) => {
        if (destroyed) return;
        try { const p = JSON.parse((ev as MessageEvent<string>).data) as { headCommitSeq?: number }; if (typeof p.headCommitSeq === 'number' && p.headCommitSeq > (state.snapshot?.commitSeq ?? -1)) void refresh(); } catch { /* ignore */ }
      });
      dataStream.addEventListener('delta', (ev: Event) => {
        if (destroyed) return;
        try {
          const delta = JSON.parse((ev as MessageEvent<string>).data) as SseDeltaEnvelope;
          if (!state.snapshot || delta.fromCommitSeq > state.snapshot.commitSeq) { void refresh(); return; }
          setState({ snapshot: applySseDelta(state.snapshot, delta) });
          if (delta.fromCommitSeq === 0 || (delta.toCommitSeq > delta.fromCommitSeq && delta.upsertedEntities.length === 0 && delta.removedEntityIds.length === 0)) void refresh();
        } catch { /* ignore */ }
      });
    } catch { dataStream = null; }
    try {
      neuralStream = new EventSourceCtor(`${basePath}/neural-stream`);
      neuralStream.onopen = () => { const r = neuralErr; neuralErr = false; neuralOpen = true; syncConn(); if (r) void refresh(); };
      neuralStream.onerror = () => { neuralErr = true; neuralOpen = false; syncConn(); };
      const applyNeuralViewSpec = (rawData: string, isReady: boolean) => {
        if (destroyed) return;
        try {
          const p = JSON.parse(rawData) as { viewSpec?: Partial<ViewSpecV2>; canUndo?: boolean; undoDepth?: number };
          if (!p.viewSpec) return;
          const nextSpec = normalizeViewSpec(p.viewSpec, DEFAULT_CLIENT_VIEW_SPEC_V2);
          serverVerticalLeafId = nextSpec.verticalLeafEntityId ?? null;
          const rawDepth = typeof p.undoDepth === 'number' ? Math.max(0, p.undoDepth) : state.undoDepth;
          if (isReady && rawDepth === 0 && isDefaultViewSpec(nextSpec) && !isDefaultDurablePrefs(pickDurablePrefs(state.viewSpec))) return;
          const focusChanged = nextSpec.focusEntityId && nextSpec.focusEntityId !== state.viewSpec.focusEntityId;
          setState({ viewSpec: nextSpec, undoDepth: rawDepth, canUndoView: rawDepth > 0 && p.canUndo !== false, ...(focusChanged ? { selectedEntityId: nextSpec.focusEntityId } : {}) });
          persistMemory();
        } catch { /* ignore */ }
      };
      neuralStream.addEventListener('ready', (ev: Event) => applyNeuralViewSpec((ev as MessageEvent<string>).data, true));
      neuralStream.addEventListener('view-spec', (ev: Event) => applyNeuralViewSpec((ev as MessageEvent<string>).data, false));
      neuralStream.addEventListener('session-binding', (ev: Event) => {
        if (destroyed) return;
        try {
          const p = JSON.parse((ev as MessageEvent<string>).data) as { type?: string; action?: string; sessionId?: string; binding?: SessionBindingV2 | null };
          setState({ sessions: upsertSessionList(state.sessions, p.binding, (p.type === 'unbound' || p.action === 'unbind') ? p.sessionId : undefined) });
        } catch { /* ignore */ }
      });
    } catch { neuralStream = null; }
  };

  const pushSpatialBack = (entry: SpatialBackEntry): void => {
    const nextStack = [...state.spatialBackStack, Object.freeze({ ...entry })];
    if (nextStack.length > MAX_STACK_DEPTH) nextStack.shift();
    setState({ spatialBackStack: Object.freeze(nextStack) });
  };
  const popSpatialBack = (): SpatialBackEntry | null => {
    if (state.spatialBackStack.length === 0) return null;
    const nextStack = [...state.spatialBackStack], popped = nextStack.pop() ?? null;
    if (!popped) return null;
    setState({ spatialBackStack: Object.freeze(nextStack), viewSpec: normalizeViewSpec({ verticalLeafEntityId: popped.verticalLeafEntityId, focusEntityId: popped.focusEntityId }, state.viewSpec), selectedEntityId: popped.focusEntityId });
    return popped;
  };
  const enterVerticalLeaf = (entityId: string, cam: CameraAnchorSnapshot): void => {
    pushSpatialBack({ verticalLeafEntityId: state.viewSpec.verticalLeafEntityId ?? null, focusEntityId: state.selectedEntityId ?? null, scrollY: cam.scrollY, centerDateMs: cam.centerDateMs, pxPerDay: cam.pxPerDay });
    setState({ viewSpec: normalizeViewSpec({ verticalLeafEntityId: entityId, focusEntityId: entityId }, state.viewSpec), selectedEntityId: entityId });
  };
  const exitVerticalLeaf = (): SpatialBackEntry | null => {
    const hadLeaf = Boolean(state.viewSpec.verticalLeafEntityId), popped = popSpatialBack(), targetLeaf = popped ? popped.verticalLeafEntityId : null;
    if (!popped && hadLeaf) setState({ viewSpec: normalizeViewSpec({ verticalLeafEntityId: null }, state.viewSpec) });
    if (serverVerticalLeafId !== null && serverVerticalLeafId !== targetLeaf) {
      serverVerticalLeafId = targetLeaf;
      void requestJson('/view-spec', { method: 'POST', body: JSON.stringify({ viewSpec: { verticalLeafEntityId: targetLeaf } }) }).catch(() => {});
    }
    return popped;
  };
  const syncServerViewSpec = (data: Record<string, unknown>): ViewSpecV2 => {
    const auth = normalizeViewSpec(data.viewSpec as Partial<ViewSpecV2>, DEFAULT_CLIENT_VIEW_SPEC_V2);
    serverVerticalLeafId = auth.verticalLeafEntityId ?? null;
    const undoDepth = typeof data.undoDepth === 'number' ? Math.max(0, data.undoDepth) : localUndoStack.length;
    setState({ viewSpec: auth, undoDepth, canUndoView: undoDepth > 0 && data.canUndo !== false });
    persistMemory();
    return auth;
  };
  const updateViewSpec = async (patch: Partial<Omit<ViewSpecV2, 'version'>>): Promise<ViewSpecV2> => {
    const prev = state.viewSpec;
    localUndoStack.push(prev);
    if (localUndoStack.length > MAX_STACK_DEPTH) localUndoStack.shift();
    const effectivePatch = hasUnsyncedDurablePrefs ? { ...pickDurablePrefs(prev), ...patch } : patch;
    hasUnsyncedDurablePrefs = false;
    const optimistic = normalizeViewSpec(effectivePatch, prev);
    setState({ viewSpec: optimistic, canUndoView: localUndoStack.length > 0, undoDepth: localUndoStack.length, ...(patch.focusEntityId !== undefined ? { selectedEntityId: patch.focusEntityId } : {}) });
    persistMemory();
    if (!fetchFn) return optimistic;
    try {
      const res = await requestJson('/view-spec', { method: 'POST', body: JSON.stringify({ viewSpec: effectivePatch }) });
      if (destroyed) return state.viewSpec;
      if (res.ok && res.data.viewSpec && typeof res.data.viewSpec === 'object') return syncServerViewSpec(res.data);
      if (res.status >= 400 && res.status < 500) {
        localUndoStack.pop();
        setState({ viewSpec: prev, canUndoView: localUndoStack.length > 0, undoDepth: localUndoStack.length, lastToast: String(res.data.error ?? '视图排布参数无效') });
        persistMemory();
        return prev;
      }
    } catch { /* retain optimistic view offline */ }
    return state.viewSpec;
  };
  const undoViewSpec = async (): Promise<ViewSpecV2> => {
    const prevLocal = localUndoStack.pop();
    if (prevLocal) { setState({ viewSpec: prevLocal, canUndoView: localUndoStack.length > 0, undoDepth: localUndoStack.length }); persistMemory(); }
    if (!fetchFn) return state.viewSpec;
    try {
      const res = await requestJson('/view-spec/undo', { method: 'POST', body: '{}' });
      if (!destroyed && res.ok && res.data.viewSpec && typeof res.data.viewSpec === 'object') return syncServerViewSpec(res.data);
    } catch { /* retain local undo offline */ }
    return state.viewSpec;
  };

  const setPainMutedLocal = (painId: string, muted: boolean) => {
    if (!state.snapshot) return;
    setState({ snapshot: Object.freeze({ ...state.snapshot, pains: Object.freeze(state.snapshot.pains.map((p) => (p.painId === painId ? Object.freeze({ ...p, presentationMuted: muted }) : p))) }) });
  };
  const ackPain = async (entityId: string, painId: string): Promise<Readonly<{ ok: boolean; error?: string }>> => {
    const prevMuted = state.snapshot?.pains.find((p) => p.painId === painId)?.presentationMuted ?? false;
    setPainMutedLocal(painId, true);
    const correction: HumanCorrectionPayload = { correctionId: `ack:${painId}:${Date.now()}`, kind: 'ack-pain', targetId: entityId, painId };
    try {
      const res = await requestJson('/corrections', { method: 'POST', body: JSON.stringify({ correction }) });
      if (!res.ok) {
        setPainMutedLocal(painId, prevMuted);
        const error = String(res.data.error ?? res.data.message ?? `HTTP ${res.status}`);
        setState({ lastToast: `静音失败：${error}` });
        return Object.freeze({ ok: false, error });
      }
      setState({ lastToast: '已静音该提示（内核事实仍保留）' });
      return Object.freeze({ ok: true });
    } catch (err) {
      setPainMutedLocal(painId, prevMuted);
      const error = err instanceof Error ? err.message : String(err);
      setState({ lastToast: `静音失败：${error}` });
      return Object.freeze({ ok: false, error });
    }
  };
  const invokeTool = async (toolName: string, args: Record<string, unknown> = {}, sessionId?: string): Promise<Readonly<Record<string, unknown>>> => {
    const res = await requestJson('/tools/invoke', { method: 'POST', body: JSON.stringify({ toolName, args, ...(sessionId ? { sessionId } : {}) }) });
    if (res.ok && res.data.viewSpec && typeof res.data.viewSpec === 'object') syncServerViewSpec(res.data);
    return Object.freeze({ ...res.data, ok: res.ok, status: res.status });
  };
  const submitLogin = async (payload: Record<string, unknown>): Promise<Readonly<Record<string, unknown>>> => {
    try {
      const res = await requestJson('/auth/login', { method: 'POST', body: JSON.stringify(payload) });
      if (res.ok) { setState({ loginModalOpen: false, lastToast: '登录成功，正在同步工作脉搏' }); await refresh(); }
      return Object.freeze({ ...res.data, ok: res.ok, status: res.status });
    } catch (err) {
      return Object.freeze({ ok: false, status: 0, error: err instanceof Error ? err.message : String(err) });
    }
  };
  const promoteSession = async (sessionId: string, entityId?: string | null): Promise<Readonly<Record<string, unknown>>> => {
    const res = await requestJson('/sessions/promote', { method: 'POST', body: JSON.stringify({ sessionId, ...(entityId ? { entityId } : {}) }) });
    if (res.ok) {
      const binding = res.data.binding && typeof res.data.binding === 'object' ? (res.data.binding as SessionBindingV2) : null;
      setState({ ...(binding ? { sessions: upsertSessionList(state.sessions, binding) } : {}), lastToast: binding ? '已转入 DSH 原生会话栏' : '已打开 DSH 原生会话（当前未绑定事项）' });
      void refreshSessions();
    }
    return Object.freeze({ ...res.data, ok: res.ok, status: res.status });
  };
  const rebindSession = async (sessionId: string, entityId: string, branch?: string): Promise<boolean> => {
    const sid = sessionId.trim(), target = entityId.trim();
    if (!sid || !target) return false;
    const matched = matchEntityIdBoundary(target, state.snapshot?.entities ?? []);
    const branchToSend = branch?.trim() || (matched && target !== matched && target.includes('/') ? target : undefined);
    const res = matched || !target.includes('/')
      ? await requestJson('/sessions/bind', { method: 'POST', body: JSON.stringify({ sessionId: sid, entityId: matched ?? target, ...(branchToSend ? { branch: branchToSend } : {}) }) })
      : await requestJson('/sessions/latch', { method: 'POST', body: JSON.stringify({ sessionId: sid, branch: target }) });
    if (res.ok) {
      const binding = res.data.binding && typeof res.data.binding === 'object' ? (res.data.binding as SessionBindingV2) : null;
      if (binding) setState({ sessions: upsertSessionList(state.sessions, binding), lastToast: `已改绑至 ${binding.entityId}` });
      await refreshSessions();
    }
    return res.ok;
  };
  const latchSession = async (sessionId: string, entityId: string, ephemeralCapsule = true): Promise<boolean> => {
    const sid = sessionId.trim(), eid = entityId.trim();
    if (!sid || !eid) return false;
    const res = await requestJson('/sessions/latch', { method: 'POST', body: JSON.stringify({ sessionId: sid, explicitEntityId: eid, ephemeralCapsule }) });
    if (res.ok && res.data.binding && typeof res.data.binding === 'object') setState({ sessions: upsertSessionList(state.sessions, res.data.binding as SessionBindingV2) });
    return res.ok;
  };

  if (options.enableSse === true || (options.enableSse !== false && typeof window !== 'undefined')) connectStreams();
  if (!options.initialSnapshot && typeof window !== 'undefined' && fetchFn) void refresh();
  else if (options.initialSnapshot && options.fetchImpl) void fetchDiscovery(0);

  return Object.freeze({
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    getState: () => state,
    destroy: () => { destroyed = true; clearDiscoveryPoll(); dataStream?.close(); neuralStream?.close(); dataStream = null; neuralStream = null; listeners.clear(); },
    refresh, rescanDiscovery, pushSpatialBack, popSpatialBack, updateViewSpec, undoViewSpec, enterVerticalLeaf, exitVerticalLeaf,
    toggleGroup: (groupId: string) => { setState({ collapsedGroups: Object.freeze({ ...state.collapsedGroups, [groupId]: !state.collapsedGroups[groupId] }) }); persistMemory(); },
    selectEntity: (id: string | null) => setState({ selectedEntityId: id }),
    hoverEntity: (id: string | null) => setState({ hoveredEntityId: id }),
    setLoginModal: (open: boolean, tab?: LoginModalTab) => setState({ loginModalOpen: open, ...(tab ? { loginModalTab: tab } : {}) }),
    setSearchOpen: (open: boolean) => setState({ searchOpen: open }),
    setLastTakeaway: (text: string | null) => setState({ lastTakeaway: text }),
    setLastToast: (text: string | null) => setState({ lastToast: text }),
    ackPain, invokeTool, submitLogin, promoteSession, rebindSession, latchSession
  });
}
