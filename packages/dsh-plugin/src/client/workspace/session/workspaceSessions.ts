import type { NextGenMapLayer } from '@worknerve/contracts/nextgen';
import type { localClock } from '../domain/calendarReference.ts';
import type { CameraDriver, CameraHost, Outcome } from '../camera/camera.ts';
import type { View } from '../domain/data.ts';
import type { Size } from '../domain/geometry.ts';
import type { LayerPresetId } from '../layers/layerSpec.ts';
import { createObservation, type ObservationContext, type ObservationSession } from './observation.ts';
import { clearSceneStorage, sanitizeScene, sanitizeSceneBundle, sceneKey, type SceneBundle, type SceneSlot } from './scene.ts';

export const MAX_SCENES = 8;
const DEFAULT_SCENE_ID = 'default';
const slotPattern = /^[a-z0-9_-]{1,24}$/;

export type HostSource = CameraHost | ((camera: CameraDriver) => CameraHost);
export type SceneSummary = {
  readonly id: string;
  readonly active: boolean;
  readonly context: ObservationContext | undefined;
  readonly layerPreset: LayerPresetId | 'custom' | undefined;
};
export type WorkspaceSessionManager = ReturnType<typeof createWorkspaceSessionManager>;

type ClockState = ReturnType<typeof localClock>;
type MountedHost = {
  hostSource?: HostSource;
  size?: Size;
  reduced?: boolean;
  indexOpen?: boolean;
  clock?: ClockState;
};
type ManagedEntry = {
  raw: ObservationSession;
  proxy: ObservationSession;
  unsub: () => void;
};

// Manages multiple named/switchable live observation sessions for one authorized
// workspace and viewer. All live scenes share a single revocation fence so
// revocation or viewer identity mismatch (even through a managed child handle)
// wipes every active and background scene synchronously and clears storage.
export function createWorkspaceSessionManager(view: View, custom: readonly NextGenMapLayer[] = [], signal?: AbortSignal) {
  const listeners = new Set<() => void>();
  const owner = new AbortController();
  const sessions = new Map<string, ManagedEntry>();
  const emptyLayerIds: ReadonlySet<string> = new Set();
  const emptyPresetIds: ReadonlySet<LayerPresetId> = new Set();
  let ended: 'revoked' | 'disposed' | undefined;
  let revision = 0;
  let batching = false;
  let currentView = view;
  let activeCustom: readonly NextGenMapLayer[] = custom;
  let activeId = DEFAULT_SCENE_ID;
  let mounted: MountedHost = {};

  function emit() {
    revision++;
    for (const listener of listeners) listener();
  }

  function onChildChange(id: string) {
    if (ended || batching || id !== activeId) return;
    emit();
  }

  function resolveHost(source: HostSource | undefined, session: ObservationSession): CameraHost | undefined {
    if (!source) return undefined;
    if (typeof source === 'function') return session.camera ? source(session.camera) : undefined;
    return source;
  }

  function applySettings(session: ObservationSession, withHost: boolean, cfg: MountedHost = mounted) {
    if (cfg.clock) session.setClock(cfg.clock);
    if (cfg.reduced !== undefined) session.setReduceMotion(cfg.reduced);
    if (cfg.indexOpen !== undefined) session.setIndexOpen(cfg.indexOpen);
    if (withHost) session.attachHost(resolveHost(cfg.hostSource, session));
    if (cfg.size) session.resize(cfg.size);
  }

  function captureHostConfig(session?: ObservationSession): MountedHost {
    const cam = session?.camera;
    return {
      hostSource: mounted.hostSource !== undefined ? mounted.hostSource : cam?.host,
      size: cam ? { width: cam.d.width, height: cam.d.height } : mounted.size,
      reduced: cam ? cam.reduceMotion : mounted.reduced,
      indexOpen: cam ? cam.indexOpen : mounted.indexOpen,
      clock: cam ? cam.clock : mounted.clock
    };
  }

  function wrapSession(id: string, raw: ObservationSession): ObservationSession {
    const isManaged = () => !ended && sessions.get(id)?.raw === raw;
    return {
      ...raw,
      get status() { return raw.status; },
      get camera() { return raw.camera; },
      replace(v: View, notify = true) {
        if (raw.status !== 'ready') return raw.status;
        if (!isManaged()) return 'disposed';
        return replace(v, notify);
      },
      dispose() {
        if (raw.status !== 'ready') return;
        if (isManaged()) close(id);
        else raw.dispose();
      },
      attachHost(host?: CameraHost) {
        if (raw.status !== 'ready' || !isManaged() || id !== activeId) return;
        attachHost(host);
      },
      setClock(clock: ClockState) {
        if (raw.status !== 'ready' || !isManaged()) return;
        setClock(clock);
      }
    } satisfies ObservationSession;
  }

  function register(id: string, raw: ObservationSession): ManagedEntry {
    const proxy = wrapSession(id, raw);
    const unsub = raw.subscribe(() => onChildChange(id));
    const entry: ManagedEntry = { raw, proxy, unsub };
    sessions.set(id, entry);
    return entry;
  }

  function spawn(id: string, attach: boolean, cfg: MountedHost = mounted): ManagedEntry {
    const raw = createObservation(currentView, activeCustom, owner.signal);
    const prevBatch = batching;
    batching = true;
    try {
      applySettings(raw, attach, cfg);
    } finally {
      batching = prevBatch;
    }
    return register(id, raw);
  }

  function finish(reason: 'revoked' | 'disposed', notify = true, clearStorage = reason === 'revoked') {
    if (ended) return;
    ended = reason;
    signal?.removeEventListener('abort', revoke);
    mounted = {};
    batching = true;
    try {
      if (reason === 'revoked') {
        // Abort shared fence first so every active & background child transitions
        // synchronously to status === 'revoked' and stops in-flight motions.
        owner.abort();
      }
      for (const entry of sessions.values()) {
        entry.unsub();
        entry.raw.dispose();
      }
      if (reason !== 'revoked') {
        owner.abort();
      }
      sessions.clear();
      if (clearStorage) clearSceneStorage();
    } finally {
      batching = false;
    }
    revision++;
    if (notify) for (const listener of listeners) listener();
    listeners.clear();
  }

  // Only explicit non-revocation host lifecycle teardowns (reload, reconnect,
  // transport error) preserve the tab bookmark; every other abort fails closed
  // by wiping sessionStorage synchronously alongside all live scenes.
  const keepStorageReasons = new Set(['loading', 'recovering', 'error']);
  const shouldClearOnAbort = () => !(typeof signal?.reason === 'string' && keepStorageReasons.has(signal.reason));
  const revoke = () => finish('revoked', true, shouldClearOnAbort());

  if (signal?.aborted) {
    finish('revoked', false, shouldClearOnAbort());
  } else {
    spawn(DEFAULT_SCENE_ID, false);
    signal?.addEventListener('abort', revoke, { once: true });
  }

  function nextAutoId(): string | undefined {
    for (let i = 1; i <= MAX_SCENES * 4; i++) {
      const candidate = 'scene-' + i;
      if (!sessions.has(candidate)) return candidate;
    }
    return undefined;
  }

  function activeEntry(): ManagedEntry | undefined {
    return ended ? undefined : sessions.get(activeId);
  }

  function create(id?: string, fromId?: string): string | undefined {
    if (ended || sessions.size >= MAX_SCENES) return undefined;
    let slotId: string | undefined;
    if (id !== undefined) {
      if (typeof id !== 'string' || !slotPattern.test(id) || sessions.has(id)) return undefined;
      slotId = id;
    } else {
      slotId = nextAutoId();
      if (!slotId) return undefined;
    }
    let snapshot: ReturnType<ObservationSession['scene']>;
    if (fromId !== undefined) {
      const source = sessions.get(fromId)?.raw;
      if (!source) return undefined;
      snapshot = source.scene();
      if (!snapshot) return undefined;
    }
    const cfg = captureHostConfig(activeEntry()?.raw);
    const child = createObservation(currentView, custom, owner.signal);
    const prevBatch = batching;
    batching = true;
    try {
      applySettings(child, false, cfg);
      if (snapshot && !child.restore(snapshot)) {
        child.dispose();
        return undefined;
      }
    } finally {
      batching = prevBatch;
    }
    register(slotId, child);
    emit();
    return slotId;
  }

  function duplicate(id?: string): string | undefined {
    if (ended) return undefined;
    const sourceId = id ?? activeId;
    if (!sessions.has(sourceId)) return undefined;
    return create(undefined, sourceId);
  }

  function switchTo(id: string): Outcome {
    if (ended) return ended;
    const nextEntry = sessions.get(id);
    if (!nextEntry) return 'unavailable';
    if (id === activeId) return 'done';
    const prevEntry = sessions.get(activeId);
    const cfg = captureHostConfig(prevEntry?.raw);
    mounted = cfg;
    batching = true;
    try {
      if (prevEntry) {
        prevEntry.raw.stop('interrupted');
        prevEntry.raw.attachHost(undefined);
      }
      activeId = id;
      applySettings(nextEntry.raw, true, cfg);
    } finally {
      batching = false;
    }
    emit();
    return 'done';
  }

  function close(id: string): Outcome {
    if (ended) return ended;
    const target = sessions.get(id);
    if (!target) return 'unavailable';
    if (id !== activeId) {
      target.unsub();
      target.raw.dispose();
      sessions.delete(id);
      emit();
      return 'done';
    }
    const cfg = captureHostConfig(target.raw);
    mounted = cfg;
    batching = true;
    try {
      target.raw.stop('interrupted');
      target.raw.attachHost(undefined);
      target.unsub();
      target.raw.dispose();
      sessions.delete(id);
      if (sessions.size > 0) {
        const nextId = sessions.keys().next().value!;
        activeId = nextId;
        applySettings(sessions.get(nextId)!.raw, true, cfg);
      } else {
        activeId = DEFAULT_SCENE_ID;
        spawn(DEFAULT_SCENE_ID, true, cfg);
      }
    } finally {
      batching = false;
    }
    emit();
    return 'done';
  }

  function attachHost(host?: HostSource, size?: Size, reduced?: boolean, indexOpen?: boolean) {
    if (ended) return;
    mounted = {
      hostSource: host,
      size: size ?? mounted.size,
      reduced: reduced ?? mounted.reduced,
      indexOpen: indexOpen ?? mounted.indexOpen,
      clock: mounted.clock
    };
    const current = activeEntry()?.raw;
    if (!current) return;
    if (reduced !== undefined) current.setReduceMotion(reduced);
    if (indexOpen !== undefined) current.setIndexOpen(indexOpen);
    current.attachHost(resolveHost(host, current));
    if (size !== undefined) current.resize(size);
  }

  function setClock(clock: ClockState) {
    if (ended) return;
    mounted = { ...mounted, clock };
    const activeCam = activeEntry()?.raw.camera;
    const activeChanged = !!activeCam && (activeCam.today !== clock.date || activeCam.clock.time !== clock.time);
    batching = true;
    try {
      for (const { raw } of sessions.values()) raw.setClock(clock);
    } finally {
      batching = false;
    }
    if (activeChanged) emit();
  }

  function replace(v: View, notify = true): 'done' | 'revoked' | 'disposed' {
    if (ended) return ended;
    if (v.viewer?.personId !== currentView.viewer?.personId || v.viewer?.binding !== currentView.viewer?.binding) {
      finish('revoked', notify);
      return 'revoked';
    }
    currentView = v;
    batching = true;
    try {
      for (const { raw } of sessions.values()) {
        const outcome = raw.replace(v, false);
        if (outcome === 'revoked') {
          finish('revoked', notify);
          return 'revoked';
        }
      }
    } finally {
      batching = false;
    }
    if (notify) emit();
    return 'done';
  }

  function setCustomLayers(next: readonly NextGenMapLayer[], notify = true): void {
    if (ended) return;
    activeCustom = next;
    batching = true;
    try {
      for (const { raw } of sessions.values()) {
        raw.setCustomLayers(next, false);
      }
    } finally {
      batching = false;
    }
    if (notify) emit();
  }

  function allowedLayerIds(): ReadonlySet<string> {
    return activeEntry()?.raw.allowedLayerIds() ?? emptyLayerIds;
  }

  function allowedPresetIds(): ReadonlySet<LayerPresetId> {
    return activeEntry()?.raw.allowedPresetIds() ?? emptyPresetIds;
  }

  function exportBundle(): SceneBundle | undefined {
    if (ended || !sessions.size) return undefined;
    const allowed = allowedLayerIds();
    const presets = allowedPresetIds();
    const slots: SceneSlot[] = [];
    for (const [id, { raw }] of sessions) {
      const snap = raw.scene();
      const clean = snap && sanitizeScene(currentView, snap, allowed, presets);
      if (clean) slots.push({ id, scene: clean });
    }
    if (!slots.length) return undefined;
    const resolvedActive = slots.some(slot => slot.id === activeId) ? activeId : slots[0].id;
    return { version: 1, activeId: resolvedActive, scenes: slots };
  }

  function restoreBundle(bundle: SceneBundle): boolean {
    if (ended) return false;
    const allowed = allowedLayerIds();
    const presets = allowedPresetIds();
    const clean = sanitizeSceneBundle(currentView, bundle, allowed, presets);
    if (!clean || !clean.scenes.length) return false;
    const cfg = captureHostConfig(activeEntry()?.raw);
    const scope = sceneKey(currentView);
    const nextSessions = new Map<string, ManagedEntry>();
    const prevBatch = batching;
    batching = true;
    try {
      for (const slot of clean.scenes) {
        const child = createObservation(currentView, activeCustom, owner.signal);
        applySettings(child, false, cfg);
        if (!child.restore({ ...slot.scene, scope })) {
          child.dispose();
          continue;
        }
        const proxy = wrapSession(slot.id, child);
        const unsub = child.subscribe(() => onChildChange(slot.id));
        nextSessions.set(slot.id, { raw: child, proxy, unsub });
      }
      if (!nextSessions.size) return false;
      const oldActive = sessions.get(activeId);
      if (oldActive) {
        oldActive.raw.stop('interrupted');
        oldActive.raw.attachHost(undefined);
      }
      for (const entry of sessions.values()) {
        entry.unsub();
        entry.raw.dispose();
      }
      sessions.clear();
      for (const [id, entry] of nextSessions) sessions.set(id, entry);
      activeId = sessions.has(clean.activeId) ? clean.activeId : sessions.keys().next().value!;
      mounted = cfg;
      applySettings(sessions.get(activeId)!.raw, true, cfg);
    } finally {
      batching = prevBatch;
    }
    emit();
    return true;
  }

  function list(): SceneSummary[] {
    if (ended) return [];
    return [...sessions.entries()].map(([id, { raw }]) => {
      const context = raw.context();
      return {
        id,
        active: id === activeId,
        context,
        layerPreset: context?.layerPreset
      };
    });
  }

  return {
    subscribe(listener: () => void) {
      if (!ended) listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getSnapshot: () => revision,
    get status() { return ended ?? 'ready'; },
    get activeId() { return ended ? undefined : activeId; },
    get active() { return activeEntry()?.proxy; },
    list,
    create,
    duplicate,
    switchTo,
    close,
    attachHost,
    setClock,
    replace,
    setCustomLayers,
    allowedLayerIds,
    allowedPresetIds,
    exportBundle,
    restoreBundle,
    dispose: () => finish('disposed')
  };
}
