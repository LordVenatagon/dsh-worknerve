import {
  DEFAULT_ACTIVE_LAYERS, type HumanCorrectionPayload, type ProjectedEntity,
  type ProjectedPainAlert, type ProjectedSpace, type ProjectedWorkspaceSnapshot,
  type SessionBindingV2, type SourceWatermark, type SseDeltaEnvelope, type ViewSpecV2
} from '@worknerve/contracts/kernel';

/**
 * Layer 4 Track A: Framework-Free Reactive V2 Store (`useSyncExternalStore`-ready).
 * Consumes `/__worknerve/v2/*` HTTP + SSE (`/stream` & `/neural-stream`), separates
 * Spatial-Back Stack (Decision A2) from `ViewSpec[]` Layout-Undo, and persists view memory.
 */

export const WORKNERVE_V2_VIEW_MEMORY_KEY = 'worknerve.v2.viewMemory';
const DEFAULT_BASE_PATH = '/__worknerve/v2';
const MAX_STACK_DEPTH = 30;

export const DEFAULT_CLIENT_VIEW_SPEC_V2: ViewSpecV2 = Object.freeze({
  version: 1, activeLayers: DEFAULT_ACTIVE_LAYERS, groupBy: 'space'
});

export type SpatialBackEntry = Readonly<{
  verticalLeafEntityId: string | null; focusEntityId: string | null;
  scrollY: number; centerDateMs: number; pxPerDay: number;
}>;

export type CameraAnchorSnapshot = Readonly<{ scrollY: number; centerDateMs: number; pxPerDay: number }>;

export type WorkNerveV2ClientState = Readonly<{
  loading: boolean; error: string | null; snapshot: ProjectedWorkspaceSnapshot | null;
  viewSpec: ViewSpecV2; canUndoView: boolean; undoDepth: number;
  spatialBackStack: readonly SpatialBackEntry[];
  collapsedGroups: Readonly<Record<string, boolean>>;
  selectedEntityId: string | null; hoveredEntityId: string | null;
  sseConnected: boolean; sessions: readonly SessionBindingV2[];
  loginModalOpen: boolean; loginModalTab: 'everyday' | 'maintainer';
  searchOpen: boolean; lastTakeaway: string | null; lastToast: string | null;
}>;

export type WorkNerveV2StoreOptions = Readonly<{
  basePath?: string; initialSnapshot?: ProjectedWorkspaceSnapshot; initialViewSpec?: ViewSpecV2;
  fetchImpl?: typeof fetch; enableSse?: boolean; storage?: Storage;
}>;

export type WorkNerveV2Store = Readonly<{
  subscribe: (listener: () => void) => () => void;
  getState: () => WorkNerveV2ClientState;
  destroy: () => void;
  refresh: () => Promise<void>;
  pushSpatialBack: (entry: SpatialBackEntry) => void;
  popSpatialBack: () => SpatialBackEntry | null;
  updateViewSpec: (patch: Partial<Omit<ViewSpecV2, 'version'>>) => Promise<ViewSpecV2>;
  undoViewSpec: () => Promise<ViewSpecV2>;
  enterVerticalLeaf: (entityId: string, cameraSnapshot: CameraAnchorSnapshot) => void;
  exitVerticalLeaf: () => SpatialBackEntry | null;
  toggleGroup: (groupId: string) => void;
  selectEntity: (id: string | null) => void;
  hoverEntity: (id: string | null) => void;
  setLoginModal: (open: boolean, tab?: 'everyday' | 'maintainer') => void;
  setSearchOpen: (open: boolean) => void;
  setLastTakeaway: (text: string | null) => void;
  setLastToast: (text: string | null) => void;
  ackPain: (entityId: string, painId: string) => Promise<Readonly<{ ok: boolean; error?: string }>>;
  invokeTool: (toolName: string, args?: Record<string, unknown>, sessionId?: string) => Promise<Readonly<Record<string, unknown>>>;
  submitLogin: (payload: Record<string, unknown>) => Promise<Readonly<Record<string, unknown>>>;
  promoteSession: (sessionId: string, entityId?: string | null) => Promise<Readonly<Record<string, unknown>>>;
}>;

type MutableStatePatch = { -readonly [K in keyof WorkNerveV2ClientState]?: WorkNerveV2ClientState[K] };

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
    groupBy: typeof spec.groupBy === 'string' ? spec.groupBy : fallback.groupBy
  });
}

function isDefaultViewSpec(spec: ViewSpecV2): boolean {
  if (spec.groupBy !== DEFAULT_CLIENT_VIEW_SPEC_V2.groupBy) return false;
  if (spec.activeLayers.length !== DEFAULT_CLIENT_VIEW_SPEC_V2.activeLayers.length
    || spec.activeLayers.some((l, i) => l !== DEFAULT_CLIENT_VIEW_SPEC_V2.activeLayers[i])) return false;
  if (spec.focusEntityId || spec.zoomPreset || spec.scrollToDate || spec.searchQuery || spec.verticalLeafEntityId) return false;
  if (spec.filterWorkModes?.length || spec.filterEpistemic?.length || spec.highlightEntityIds?.length) return false;
  return true;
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
    if (vs && vs.version === 1 && Array.isArray(vs.activeLayers) && typeof vs.groupBy === 'string') {
      out.viewSpec = normalizeViewSpec(vs, DEFAULT_CLIENT_VIEW_SPEC_V2);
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
  try { storage.setItem(WORKNERVE_V2_VIEW_MEMORY_KEY, JSON.stringify({ viewSpec, collapsedGroups })); }
  catch { /* ignore storage quota or private mode */ }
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
    commitSeq: Math.max(snapshot.commitSeq, delta.toCommitSeq),
    evalTimeMs: Math.max(snapshot.evalTimeMs, delta.emittedAtMs),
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

export function createWorkNerveV2Store(options: WorkNerveV2StoreOptions = {}): WorkNerveV2Store {
  const basePath = (options.basePath ?? DEFAULT_BASE_PATH).replace(/\/+$/, '');
  const fetchFn: typeof fetch | undefined = options.fetchImpl ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : undefined);
  const storage = resolveStorage(options.storage);
  const memory = loadViewMemory(storage);
  const initialViewSpec = options.initialViewSpec
    ? normalizeViewSpec(options.initialViewSpec, DEFAULT_CLIENT_VIEW_SPEC_V2)
    : (memory.viewSpec ?? DEFAULT_CLIENT_VIEW_SPEC_V2);

  let state: WorkNerveV2ClientState = Object.freeze({
    loading: false, error: null, snapshot: options.initialSnapshot ?? null,
    viewSpec: initialViewSpec, canUndoView: false, undoDepth: 0,
    spatialBackStack: Object.freeze([]),
    collapsedGroups: Object.freeze({ ...(memory.collapsedGroups ?? {}) }),
    selectedEntityId: initialViewSpec.focusEntityId ?? null, hoveredEntityId: null,
    sseConnected: false, sessions: Object.freeze([]),
    loginModalOpen: false, loginModalTab: 'everyday', searchOpen: false,
    lastTakeaway: null, lastToast: null
  });

  const listeners = new Set<() => void>();
  const localUndoStack: ViewSpecV2[] = [];
  let destroyed = false;
  let dataStream: EventSource | null = null;
  let neuralStream: EventSource | null = null;
  let dataOpen = false;
  let neuralOpen = false;

  const setState = (patch: MutableStatePatch): void => {
    if (destroyed) return;
    state = Object.freeze({ ...state, ...patch });
    for (const listener of [...listeners]) {
      try { listener(); } catch { /* isolate subscriber error */ }
    }
  };
  const persistMemory = () => saveViewMemory(storage, state.viewSpec, state.collapsedGroups);

  async function requestJson(subPath: string, init?: RequestInit): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
    if (!fetchFn) return { ok: false, status: 0, data: { ok: false, error: 'fetch is unavailable' } };
    const res = await fetchFn(`${basePath}${subPath}`, { ...init, headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) } });
    let data: Record<string, unknown> = {};
    try {
      const json = await res.json();
      if (json && typeof json === 'object' && !Array.isArray(json)) data = json as Record<string, unknown>;
    } catch { /* non-JSON body */ }
    return { ok: res.ok && data.ok !== false, status: res.status, data };
  }

  const refresh = async (): Promise<void> => {
    if (destroyed || !fetchFn) return;
    setState({ loading: true, error: null });
    try {
      const fallback = { ok: false, status: 0, data: {} as Record<string, unknown> };
      const [snapRes, viewRes, sessRes] = await Promise.all([
        requestJson('/snapshot'),
        requestJson('/view-spec').catch(() => fallback),
        requestJson('/sessions?includeEphemeral=1').catch(() => fallback)
      ]);
      if (destroyed) return;
      const patch: MutableStatePatch = { loading: false };
      if (snapRes.ok && snapRes.data.snapshot && typeof snapRes.data.snapshot === 'object') {
        patch.snapshot = snapRes.data.snapshot as ProjectedWorkspaceSnapshot;
        patch.error = null;
      } else if (!snapRes.ok) {
        patch.error = String(snapRes.data.error ?? snapRes.data.message ?? `HTTP ${snapRes.status}`);
      }
      let shouldPushLocalView = false;
      if (viewRes.ok && viewRes.data.viewSpec && typeof viewRes.data.viewSpec === 'object') {
        const serverSpec = normalizeViewSpec(viewRes.data.viewSpec as Partial<ViewSpecV2>, DEFAULT_CLIENT_VIEW_SPEC_V2);
        const serverUndoDepth = typeof viewRes.data.undoDepth === 'number' ? viewRes.data.undoDepth : 0;
        if (serverUndoDepth === 0 && isDefaultViewSpec(serverSpec) && !isDefaultViewSpec(state.viewSpec)) {
          shouldPushLocalView = true;
        } else {
          patch.viewSpec = serverSpec;
          if (typeof viewRes.data.canUndo === 'boolean') patch.canUndoView = viewRes.data.canUndo;
          if (typeof viewRes.data.undoDepth === 'number') patch.undoDepth = viewRes.data.undoDepth;
        }
      }
      if (sessRes.ok && Array.isArray(sessRes.data.sessions)) {
        patch.sessions = Object.freeze([...(sessRes.data.sessions as SessionBindingV2[])]);
      }
      setState(patch);
      if (patch.viewSpec) persistMemory();
      if (shouldPushLocalView) {
        const { version: _v, ...rest } = state.viewSpec;
        void requestJson('/view-spec', { method: 'POST', body: JSON.stringify({ viewSpec: rest }) }).catch(() => {});
      }
    } catch (err) {
      if (!destroyed) setState({ loading: false, error: err instanceof Error ? err.message : String(err) });
    }
  };

  const connectStreams = (): void => {
    const EventSourceCtor = typeof globalThis !== 'undefined' ? globalThis.EventSource : undefined;
    if (destroyed || typeof EventSourceCtor !== 'function') return;
    let hadSseError = false;
    const syncConn = () => setState({ sseConnected: dataOpen || neuralOpen });
    const since = state.snapshot ? `?since=${state.snapshot.commitSeq}` : '';
    try {
      dataStream = new EventSourceCtor(`${basePath}/stream${since}`);
      dataStream.onopen = () => {
        const shouldRefresh = hadSseError;
        hadSseError = false;
        dataOpen = true;
        syncConn();
        if (shouldRefresh) void refresh();
      };
      dataStream.onerror = () => { hadSseError = true; dataOpen = false; syncConn(); };
      dataStream.addEventListener('delta', (ev: Event) => {
        if (destroyed) return;
        try {
          const delta = JSON.parse((ev as MessageEvent<string>).data) as SseDeltaEnvelope;
          if (!state.snapshot || delta.fromCommitSeq > state.snapshot.commitSeq) { void refresh(); return; }
          setState({ snapshot: applySseDelta(state.snapshot, delta) });
          if (delta.fromCommitSeq === 0) void refresh();
        } catch { /* ignore malformed delta */ }
      });
    } catch { dataStream = null; }
    try {
      neuralStream = new EventSourceCtor(`${basePath}/neural-stream`);
      neuralStream.onopen = () => {
        const shouldRefresh = hadSseError;
        hadSseError = false;
        neuralOpen = true;
        syncConn();
        if (shouldRefresh) void refresh();
      };
      neuralStream.onerror = () => { hadSseError = true; neuralOpen = false; syncConn(); };
      const applyNeuralViewSpec = (rawData: string, isReady: boolean) => {
        if (destroyed) return;
        try {
          const p = JSON.parse(rawData) as { viewSpec?: Partial<ViewSpecV2>; canUndo?: boolean; undoDepth?: number };
          if (!p.viewSpec) return;
          const nextSpec = normalizeViewSpec(p.viewSpec, DEFAULT_CLIENT_VIEW_SPEC_V2);
          const nextUndoDepth = typeof p.undoDepth === 'number' ? p.undoDepth : state.undoDepth;
          if (isReady && nextUndoDepth === 0 && isDefaultViewSpec(nextSpec) && !isDefaultViewSpec(state.viewSpec)) return;
          setState({
            viewSpec: nextSpec,
            canUndoView: typeof p.canUndo === 'boolean' ? p.canUndo : state.canUndoView,
            undoDepth: nextUndoDepth
          });
          persistMemory();
        } catch { /* ignore malformed view-spec */ }
      };
      neuralStream.addEventListener('ready', (ev: Event) => applyNeuralViewSpec((ev as MessageEvent<string>).data, true));
      neuralStream.addEventListener('view-spec', (ev: Event) => applyNeuralViewSpec((ev as MessageEvent<string>).data, false));
      neuralStream.addEventListener('session-binding', (ev: Event) => {
        if (destroyed) return;
        try {
          const p = JSON.parse((ev as MessageEvent<string>).data) as { type?: string; action?: string; sessionId?: string; binding?: SessionBindingV2 | null };
          const removeId = (p.type === 'unbound' || p.action === 'unbind') ? p.sessionId : undefined;
          setState({ sessions: upsertSessionList(state.sessions, p.binding, removeId) });
        } catch { /* ignore malformed session-binding */ }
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
    const nextStack = [...state.spatialBackStack];
    const popped = nextStack.pop() ?? null;
    if (!popped) return null;
    setState({
      spatialBackStack: Object.freeze(nextStack),
      viewSpec: normalizeViewSpec({ verticalLeafEntityId: popped.verticalLeafEntityId, focusEntityId: popped.focusEntityId }, state.viewSpec),
      selectedEntityId: popped.focusEntityId
    });
    persistMemory();
    return popped;
  };

  const enterVerticalLeaf = (entityId: string, cam: CameraAnchorSnapshot): void => {
    pushSpatialBack({
      verticalLeafEntityId: state.viewSpec.verticalLeafEntityId ?? null,
      focusEntityId: state.viewSpec.focusEntityId ?? null,
      scrollY: cam.scrollY, centerDateMs: cam.centerDateMs, pxPerDay: cam.pxPerDay
    });
    setState({
      viewSpec: normalizeViewSpec({ verticalLeafEntityId: entityId, focusEntityId: entityId }, state.viewSpec),
      selectedEntityId: entityId
    });
    persistMemory();
  };

  const exitVerticalLeaf = (): SpatialBackEntry | null => {
    const popped = popSpatialBack();
    if (popped) return popped;
    if (state.viewSpec.verticalLeafEntityId) {
      setState({ viewSpec: normalizeViewSpec({ verticalLeafEntityId: null }, state.viewSpec) });
      persistMemory();
    }
    return null;
  };

  const syncServerViewSpec = (data: Record<string, unknown>): ViewSpecV2 => {
    const auth = normalizeViewSpec(data.viewSpec as Partial<ViewSpecV2>, DEFAULT_CLIENT_VIEW_SPEC_V2);
    setState({
      viewSpec: auth,
      canUndoView: typeof data.canUndo === 'boolean' ? data.canUndo : localUndoStack.length > 0,
      undoDepth: typeof data.undoDepth === 'number' ? data.undoDepth : localUndoStack.length
    });
    persistMemory();
    return auth;
  };

  const updateViewSpec = async (patch: Partial<Omit<ViewSpecV2, 'version'>>): Promise<ViewSpecV2> => {
    const prev = state.viewSpec;
    localUndoStack.push(prev);
    if (localUndoStack.length > MAX_STACK_DEPTH) localUndoStack.shift();
    const optimistic = normalizeViewSpec(patch, prev);
    setState({
      viewSpec: optimistic, canUndoView: localUndoStack.length > 0, undoDepth: localUndoStack.length,
      ...(patch.focusEntityId !== undefined ? { selectedEntityId: patch.focusEntityId } : {})
    });
    persistMemory();
    if (!fetchFn) return optimistic;
    try {
      const res = await requestJson('/view-spec', { method: 'POST', body: JSON.stringify({ viewSpec: patch }) });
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
    if (prevLocal) {
      setState({ viewSpec: prevLocal, canUndoView: localUndoStack.length > 0, undoDepth: localUndoStack.length });
      persistMemory();
    }
    if (!fetchFn) return state.viewSpec;
    try {
      const res = await requestJson('/view-spec/undo', { method: 'POST', body: '{}' });
      if (!destroyed && res.ok && res.data.viewSpec && typeof res.data.viewSpec === 'object') return syncServerViewSpec(res.data);
    } catch { /* retain local undo offline */ }
    return state.viewSpec;
  };

  const ackPain = async (entityId: string, painId: string): Promise<Readonly<{ ok: boolean; error?: string }>> => {
    if (state.snapshot) {
      const pains = Object.freeze(state.snapshot.pains.map((p) => (p.painId === painId ? Object.freeze({ ...p, presentationMuted: true }) : p)));
      setState({ snapshot: Object.freeze({ ...state.snapshot, pains }) });
    }
    const correction: HumanCorrectionPayload = { correctionId: `ack:${painId}:${Date.now()}`, kind: 'ack-pain', targetId: entityId, painId };
    const res = await requestJson('/corrections', { method: 'POST', body: JSON.stringify({ correction }) });
    if (!res.ok) {
      const error = String(res.data.error ?? res.data.message ?? `HTTP ${res.status}`);
      setState({ lastToast: `静音失败：${error}` });
      return Object.freeze({ ok: false, error });
    }
    setState({ lastToast: '已静音该提示（内核事实仍保留）' });
    return Object.freeze({ ok: true });
  };

  const invokeTool = async (toolName: string, args: Record<string, unknown> = {}, sessionId?: string): Promise<Readonly<Record<string, unknown>>> => {
    const res = await requestJson('/tools/invoke', { method: 'POST', body: JSON.stringify({ toolName, args, ...(sessionId ? { sessionId } : {}) }) });
    if (res.ok && res.data.viewSpec && typeof res.data.viewSpec === 'object') syncServerViewSpec(res.data);
    return Object.freeze({ ...res.data, ok: res.ok, status: res.status });
  };

  const submitLogin = async (payload: Record<string, unknown>): Promise<Readonly<Record<string, unknown>>> => {
    const res = await requestJson('/auth/login', { method: 'POST', body: JSON.stringify(payload) });
    if (res.ok) { setState({ loginModalOpen: false, lastToast: '登录成功，正在同步工作脉搏' }); void refresh(); }
    return Object.freeze({ ...res.data, ok: res.ok, status: res.status });
  };

  const promoteSession = async (sessionId: string, entityId?: string | null): Promise<Readonly<Record<string, unknown>>> => {
    const res = await requestJson('/sessions/promote', {
      method: 'POST',
      body: JSON.stringify({ sessionId, ...(entityId ? { entityId } : {}) })
    });
    if (res.ok) {
      const binding = res.data.binding && typeof res.data.binding === 'object' ? (res.data.binding as SessionBindingV2) : null;
      setState({
        ...(binding ? { sessions: upsertSessionList(state.sessions, binding) } : {}),
        lastToast: '已转入 DSH 原生会话栏'
      });
      void requestJson('/sessions?includeEphemeral=1').then((sessRes) => {
        if (!destroyed && sessRes.ok && Array.isArray(sessRes.data.sessions)) {
          setState({ sessions: Object.freeze([...(sessRes.data.sessions as SessionBindingV2[])]) });
        }
      }).catch(() => {});
    }
    return Object.freeze({ ...res.data, ok: res.ok, status: res.status });
  };

  if (options.enableSse === true || (options.enableSse !== false && typeof window !== 'undefined')) connectStreams();
  if (!options.initialSnapshot && typeof window !== 'undefined' && fetchFn) void refresh();

  return Object.freeze({
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    getState: () => state,
    destroy: () => {
      destroyed = true; dataStream?.close(); neuralStream?.close();
      dataStream = null; neuralStream = null; listeners.clear();
    },
    refresh, pushSpatialBack, popSpatialBack, updateViewSpec, undoViewSpec, enterVerticalLeaf, exitVerticalLeaf,
    toggleGroup: (groupId: string) => {
      setState({ collapsedGroups: Object.freeze({ ...state.collapsedGroups, [groupId]: !state.collapsedGroups[groupId] }) });
      persistMemory();
    },
    selectEntity: (id: string | null) => setState({ selectedEntityId: id }),
    hoverEntity: (id: string | null) => setState({ hoveredEntityId: id }),
    setLoginModal: (open: boolean, tab?: 'everyday' | 'maintainer') => setState({ loginModalOpen: open, ...(tab ? { loginModalTab: tab } : {}) }),
    setSearchOpen: (open: boolean) => setState({ searchOpen: open }),
    setLastTakeaway: (text: string | null) => setState({ lastTakeaway: text }),
    setLastToast: (text: string | null) => setState({ lastToast: text }),
    ackPain, invokeTool, submitLogin, promoteSession
  });
}
