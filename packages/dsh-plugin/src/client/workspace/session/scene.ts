import { nextGenChangeKeys } from '@worknerve/contracts/nextgen';
import { changeId, keyOf, type Target, type View } from '../domain/data.ts';
import { LEGACY_LAYER_ALIASES } from '../layers/layerSpec.ts';
import { workScopes, type WorkScope } from '../domain/personal.ts';

// Observation memory stores only what the reader was looking at: camera,
// precision, filter, current focus/stack and temporary observation choices.
// It stores no business content and is scoped to the authorized workspace and
// viewer. Revocation/unauthorized responses clear it in the workspace client.
export const scenePrefix = 'worknerve.nextgen.scene.v1:';
export type LocatedTarget = Target & { anchor?: 'plan' };
export type SceneCamera = {
  x: number; y: number; z: number; time: number; key: string; located?: LocatedTarget; event?: string; scroll?: number; filter: string;
  workScope?: WorkScope;
  trace: { kind: 'person' | 'system'; id: string } | null;
};
export type SceneBookmark = { c: SceneCamera; focus?: string };
export type Scene = {
  version: 1; camera: SceneCamera; stack: SceneBookmark[]; slots?: number[];
  details: Target[]; compare: Target[]; fixed: Array<[string, Target]>;
  acknowledged: string[];
  // Observation-only layer choice: allowlisted layer ids and a preset id.
  // Omitted when absent so the default automatic selection stays implicit.
  // Sanitized output never holds null; the type admits it so an in-memory
  // checkpoint can carry the automatic LayerSelection (null) unchanged.
  enabled?: readonly string[] | null; layerPreset?: string;
};

const filters = ['active', 'completed', 'changed', 'late', 'blocked', 'all'];
function digest(text: string) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}
// A tight time scale may combine several changes into a single label.
// Rebind each member independently, including when the old lead disappears.
function changeGroup(v: View, req: string | undefined, items: Target[], restoring: boolean): Target | undefined {
  if (!req || !v.req.has(req)) return;
  const cluster = items.flatMap(item => {
    if (item?.kind !== 'change' || item.req !== req || typeof item.id !== 'string'
      || !item.id.startsWith(req + '/change/') || item.cluster) return [];
    const revision = typeof item.revision === 'string' ? item.revision : undefined;
    if (restoring && !revision) return [];
    return bindReading(v, { kind: 'change', req, id: item.id, revision }) ?? [];
  });
  return cluster.length ? { ...cluster[0], cluster } : undefined;
}
const editions = new WeakMap<View['snapshot']['documents'][number], string>();
// A document or proof may be updated in place. A change's array index may also be
// reused. Only a fingerprint of the open revision belongs in tab memory.
// This is a reading guard, never an authority or a source of business data.
export function bindReading(v: View, t: Target): Target | undefined {
  if (t.cluster) return t.kind === 'change' ? changeGroup(v, t.req, t.cluster, false) : t;
  if (t.kind === 'evidence') {
    const e = v.evidence.get(t.id);
    if (!e || (t.req && t.req !== e.requirementId)) return;
    const revision = digest(JSON.stringify([e.id, e.requirementId, e.taskId, e.nodeId,
      e.version, e.observedAt, e.source, e.label]));
    return { ...t, req: e.requirementId, revision: t.revision && t.revision !== revision ? 'changed' : revision };
  }
  if (t.kind === 'document') {
    const d = v.documents.get(t.id);
    if (!d) return;
    if (t.req && !v.documentOrigin(t.id, t.req)) return;
    let revision = editions.get(d);
    if (!revision) {
      revision = digest(JSON.stringify([d.id, d.version, d.updatedAt, d.title, d.text]));
      editions.set(d, revision);
    }
    return { ...t, revision: t.revision && t.revision !== revision ? 'changed' : revision };
  }
  if (t.kind === 'change') {
    const r = v.req.get(t.req ?? v.places.get(keyOf(t))?.req ?? '');
    if (!r) return;
    for (const [i, { exact, provisional }] of nextGenChangeKeys(r).entries()) {
      // A previously ambiguous placeholder cannot claim the surviving
      // sourced entry if the other records disappear on the next refresh.
      const ambiguous = !exact[1] && exact[2] && !provisional;
      const revision = (ambiguous ? 'ambiguous-' : '') + digest(JSON.stringify(exact));
      const matches = t.revision === revision || (exact[1] && provisional && t.revision === digest(JSON.stringify(provisional)));
      if (t.revision ? matches : t.id === changeId(r, i)) {
        return { ...t, req: r.id, id: changeId(r, i), revision };
      }
    }
    return;
  }
  return t;
}
// Comparisons and pins follow the object. Changes need the same occurrence
// guard as reading a detail because their public locators are positional.
export function observation(v: View, t: Target): Target | undefined {
  const place = v.places.get(keyOf(t));
  const req = t.req ?? place?.req;
  if (t.kind === 'change') return bindReading(v, { kind: t.kind, id: t.id, req, revision: t.revision });
  if (!place || (t.kind === 'document' && req && !v.documentOrigin(t.id, req))) return;
  return { kind: t.kind, id: t.id, req };
}
// The reading surface must survive an occurrence moving to another slot.
export const readingIdentity = (t: Target) => JSON.stringify([
  t.kind, t.kind === 'change' && t.revision ? t.req : t.id, t.req, t.revision, !!t.cluster
]);

export function sceneKey(v: View) {
  const ids = v.rows.map(row => row.r.id).sort().join('|');
  const who = v.viewer ? v.viewer.binding + ':' + v.viewer.personId : 'general';
  return scenePrefix + digest(who + '|' + v.snapshot.businessTimeZone + '|' + v.displayZone + '|' + ids);
}
const idsByView = new WeakMap<View, Set<string>>();
function visibleId(v: View, raw: unknown): raw is string {
  if (typeof raw !== 'string' || !raw) return false;
  let ids = idsByView.get(v);
  if (!ids) {
    ids = new Set([...v.places.values()].map(place => place.id));
    for (const id of v.byId.keys()) ids.add(id + '/delivery');
    idsByView.set(v, ids);
  }
  if (ids.has(raw)) return true;
  // A leaf on a task is identified by the task id and the typed object id.
  const split = raw.indexOf('/');
  return split > 0 && v.tasks.has(raw.slice(0, split)) && v.places.has(raw.slice(split + 1));
}
function camera(v: View, raw: any): SceneCamera | undefined {
  if (!raw || typeof raw !== 'object') return;
  const x = Number(raw.x), y = Number(raw.y), z = Number(raw.z), time = Number(raw.time);
  if (![x, y, z, time].every(Number.isFinite) || z <= 0 || time <= 0) return;
  const filter = filters.includes(raw.filter) ? raw.filter : 'active';
  const workScope = v.viewer && v.people.has(v.viewer.personId)
    && typeof raw.workScope === 'string' && (workScopes as readonly string[]).includes(raw.workScope)
    ? raw.workScope as WorkScope : undefined;
  const trace = raw.trace && (raw.trace.kind === 'person' || raw.trace.kind === 'system')
    && typeof raw.trace.id === 'string' && v.places.has(raw.trace.kind + '/' + raw.trace.id)
    ? { kind: raw.trace.kind as 'person' | 'system', id: raw.trace.id } : null;
  const item = raw.located && target(v, raw.located, true);
  const located = item?.kind === 'change' && raw.located.anchor === 'plan' ? { ...item, anchor: 'plan' } : item;
  return { x, y, z, time,
    ...(located && !located.cluster && located.revision !== 'changed' ? { located } : {}),
    ...(typeof raw.key === 'string' && v.taskHistory.get(raw.key)?.some(e => e.id === raw.event) ? { event: raw.event } : {}),
    ...(Number.isFinite(raw.scroll) ? { scroll: Math.max(0, raw.scroll) } : {}), key: visibleId(v, raw.key) ? raw.key : '', filter,
    ...(workScope ? { workScope } : {}), trace };
}
function baseTarget(v: View, raw: any): Target | undefined {
  if (!raw || typeof raw !== 'object' || typeof raw.kind !== 'string' || typeof raw.id !== 'string') return;
  const place = v.places.get(keyOf(raw));
  if (!place || place.kind !== raw.kind || place.id !== raw.id) return;
  const req = typeof raw.req === 'string' && v.byId.has(raw.req) ? raw.req : undefined;
  const referral = place.kind === 'document' && typeof raw.recommendedFrom === 'string'
    && v.byId.has(raw.recommendedFrom) ? raw.recommendedFrom : undefined;
  return { kind: place.kind, id: place.id, ...(req ? { req } : {}), ...(referral ? { recommendedFrom: referral } : {}) };
}
function target(v: View, raw: any, cluster: boolean): Target | undefined {
  // A source may remove an older history entry while the tab is away.
  // Recover by the checked requirement and occurrence before consulting
  // the obsolete array position, even if that position no longer exists.
  if (raw?.kind === 'change' && typeof raw.req === 'string' && typeof raw.id === 'string'
    && typeof raw.revision === 'string' && raw.revision && raw.id.startsWith(raw.req + '/change/') && !raw.cluster) {
    return bindReading(v, { kind: 'change', id: raw.id, req: raw.req, revision: raw.revision });
  }
  if (raw?.kind === 'change') {
    return cluster && Array.isArray(raw.cluster) ? changeGroup(v, raw.req, raw.cluster, true) : undefined;
  }
  const base = baseTarget(v, raw);
  if (!base) return;
  if (!cluster) return observation(v, base);
  if (!Array.isArray(raw.cluster)) {
    if (base.kind !== 'document' && base.kind !== 'evidence') return base;
    return bindReading(v, typeof raw.revision === 'string' ? { ...base, revision: raw.revision } : base);
  }
  const alternatives = raw.cluster.map((item: any) => baseTarget(v, item)).filter((item: Target | undefined): item is Target => !!item);
  return alternatives.length ? { ...base, cluster: alternatives } : base;
}
function targets(v: View, list: any, limit: number, cluster: boolean) {
  return (Array.isArray(list) ? list : []).flatMap((raw: any) => {
    const item = target(v, raw, cluster);
    return item ? [item] : [];
  }).slice(0, limit);
}

// The scene key is scoped to the exact set of authorized requirements.
export function validSlots(v: View, slots: unknown): slots is number[] {
  const n = v.rows.length;
  if (!Array.isArray(slots) || slots.length !== n) return false;
  for (const index of slots) if (!Number.isInteger(index) || index < 0 || index >= n) return false;
  return new Set(slots).size === n;
}

/** Accept only state valid for this exact authorized workspace/viewer. */
const layerIdPattern = /^[a-z0-9][a-z0-9._:/-]{0,87}$/i;
const presetPattern = /^[a-z][a-z0-9_-]{0,31}$/;
// Explicit [] means every layer off. A non-empty choice whose layers have all
// gone (removed adapter, revoked layer) falls back to the automatic default.
// Legacy layer IDs (`documents`, `activity`) normalize against `allowed` so
// earlier sessionStorage entries migrate cleanly instead of dropping to auto.
function layerChoice(raw: unknown, allowed?: ReadonlySet<string>): string[] | undefined {
  if (!Array.isArray(raw)) return;
  if (!raw.length) return [];
  const ids = new Set<string>();
  const push = (id: string) => {
    if (ids.size < 32 && layerIdPattern.test(id)) ids.add(id);
  };
  for (const id of raw) {
    if (ids.size >= 32) break;
    if (typeof id !== 'string' || !layerIdPattern.test(id)) continue;
    if (!allowed) {
      push(id);
    } else if (allowed.has(id)) {
      push(id);
    } else if (Object.hasOwn(LEGACY_LAYER_ALIASES, id)) {
      for (const mapped of LEGACY_LAYER_ALIASES[id]) {
        if (allowed.has(mapped)) push(mapped);
      }
    }
  }
  return ids.size ? [...ids] : undefined;
}
function presetChoice(raw: unknown, allowed?: ReadonlySet<string>): string | undefined {
  return allowed && typeof raw === 'string' && presetPattern.test(raw) && allowed.has(raw) ? raw : undefined;
}
export function sanitizeScene(v: View, raw: any, allowedLayerIds?: ReadonlySet<string>,
  allowedPresets?: ReadonlySet<string>): Scene | undefined {
  if (!raw || raw.version !== 1) return;
  const c = camera(v, raw.camera);
  if (!c) return;
  const stack = (Array.isArray(raw.stack) ? raw.stack : []).flatMap((entry: any) => {
    const c = camera(v, entry?.c);
    return c ? [{ c, ...(visibleId(v, entry.focus) ? { focus: entry.focus } : {}) }] : [];
  }).slice(-48);
  const fixed = (Array.isArray(raw.fixed) ? raw.fixed : []).flatMap((entry: any) => {
    if (!Array.isArray(entry) || typeof entry[0] !== 'string' || !v.byId.has(entry[0])) return [];
    const t = target(v, entry[1], false);
    if (!t) return [];
    const place = v.places.get(keyOf(t));
    const route = v.byId.get(entry[0])!;
    if (!place || (place.req !== entry[0] && !route.docs.includes(place.id))) return [];
    return [[entry[0], t]] as [[string, Target]];
  }).slice(0, 16);
  const acknowledged = (Array.isArray(raw.acknowledged) ? raw.acknowledged : [])
    .filter((id: any) => typeof id === 'string' && v.activity.get(id)?.status === 'pending-confirmation').slice(0, 32);
  const enabled = layerChoice(raw.enabled, allowedLayerIds);
  const layerPreset = presetChoice(raw.layerPreset, allowedPresets);
  return { version: 1, camera: c, stack, ...(validSlots(v, raw.slots) ? { slots: raw.slots } : {}),
    details: targets(v, raw.details, 16, true),
    compare: targets(v, raw.compare, 16, false), fixed, acknowledged,
    ...(enabled ? { enabled } : {}), ...(layerPreset ? { layerPreset } : {}) };
}

function storage(): Storage | undefined {
  try { return typeof sessionStorage === 'undefined' ? undefined : sessionStorage; } catch { return undefined; }
}
export function loadScene(v: View, allowedLayerIds?: ReadonlySet<string>,
  allowedPresets?: ReadonlySet<string>): (Scene & { scope: string }) | undefined {
  try {
    const store = storage();
    const key = sceneKey(v);
    const text = store?.getItem(key);
    if (!text || !store) return;
    // Immediately retire any free text written by earlier builds.
    store.removeItem(key);
    const clean = sanitizeScene(v, JSON.parse(text), allowedLayerIds, allowedPresets);
    if (clean) store.setItem(key, JSON.stringify(clean));
    return clean && { ...clean, scope: key };
  } catch { return undefined; }
}
export function saveScene(v: View, scene: Scene, allowedLayerIds?: ReadonlySet<string>,
  allowedPresets?: ReadonlySet<string>) {
  // In-memory targets can include search text, previews and clustered items.
  // Apply the same allowlist on every write, including a pagehide flush.
  try {
    const clean = sanitizeScene(v, scene, allowedLayerIds, allowedPresets);
    if (clean) storage()?.setItem(sceneKey(v), JSON.stringify(clean));
  } catch { /* storage unavailable or full */ }
}

// Several observation scenes for the same authorized workspace and viewer.
// Slots are identified by allowlisted ids only; there are no titles or other
// free text. The key shares scenePrefix, so clearSceneStorage wipes it too.
export type SceneSlot = { id: string; scene: Scene };
export type SceneBundle = { version: 1; activeId: string; scenes: SceneSlot[] };
const slotPattern = /^[a-z0-9_-]{1,24}$/;
const bundleKey = (v: View) => sceneKey(v) + ':scenes';
export function sanitizeSceneBundle(v: View, raw: any, allowedLayerIds?: ReadonlySet<string>,
  allowedPresets?: ReadonlySet<string>): SceneBundle | undefined {
  if (!raw || typeof raw !== 'object' || raw.version !== 1 || !Array.isArray(raw.scenes)) return;
  const scenes: SceneSlot[] = [];
  const ids = new Set<string>();
  for (const entry of raw.scenes) {
    if (scenes.length >= 8) break;
    const id = entry?.id;
    if (typeof id !== 'string' || !slotPattern.test(id) || ids.has(id)) continue;
    const scene = sanitizeScene(v, entry.scene, allowedLayerIds, allowedPresets);
    if (!scene) continue;
    ids.add(id);
    scenes.push({ id, scene });
  }
  if (!scenes.length) return;
  const activeId = typeof raw.activeId === 'string' && ids.has(raw.activeId) ? raw.activeId : scenes[0].id;
  return { version: 1, activeId, scenes };
}
// The single-scene key always holds the active scene; the bundle key exists
// only when there is more than the implicit default scene.
function writeBundle(store: Storage, v: View, bundle: SceneBundle) {
  const active = bundle.scenes.find(slot => slot.id === bundle.activeId) ?? bundle.scenes[0];
  store.setItem(sceneKey(v), JSON.stringify(active.scene));
  if (bundle.scenes.length === 1 && bundle.scenes[0].id === 'default') store.removeItem(bundleKey(v));
  else store.setItem(bundleKey(v), JSON.stringify(bundle));
}
export function loadSceneBundle(v: View, allowedLayerIds?: ReadonlySet<string>,
  allowedPresets?: ReadonlySet<string>): SceneBundle | undefined {
  try {
    const store = storage();
    if (!store) return;
    const key = bundleKey(v);
    const text = store.getItem(key);
    let bundle: SceneBundle | undefined;
    if (text) {
      // Retire whatever an earlier build wrote before reading it.
      store.removeItem(key);
      try { bundle = sanitizeSceneBundle(v, JSON.parse(text), allowedLayerIds, allowedPresets); } catch { bundle = undefined; }
    }
    // The single-scene key is authoritative for the active scene: a plain
    // saveScene (e.g. a pagehide flush) may be newer than the bundle copy.
    const single = loadScene(v, allowedLayerIds, allowedPresets);
    if (single) {
      const { scope: _scope, ...scene } = single;
      bundle = bundle
        ? { ...bundle, scenes: bundle.scenes.map(slot => slot.id === bundle!.activeId ? { id: slot.id, scene } : slot) }
        : { version: 1, activeId: 'default', scenes: [{ id: 'default', scene }] };
    }
    if (bundle) writeBundle(store, v, bundle);
    return bundle;
  } catch { return undefined; }
}
export function saveSceneBundle(v: View, bundle: SceneBundle, allowedLayerIds?: ReadonlySet<string>,
  allowedPresets?: ReadonlySet<string>) {
  try {
    const store = storage();
    const clean = store && sanitizeSceneBundle(v, bundle, allowedLayerIds, allowedPresets);
    if (store && clean) writeBundle(store, v, clean);
  } catch { /* storage unavailable or full */ }
}
export function clearSceneStorage() {
  try {
    const store = storage();
    if (!store) return;
    const keys: string[] = [];
    for (let i = 0; i < store.length; i++) { const key = store.key(i); if (key?.startsWith(scenePrefix)) keys.push(key); }
    for (const key of keys) store.removeItem(key);
  } catch { /* nothing to clear */ }
}
