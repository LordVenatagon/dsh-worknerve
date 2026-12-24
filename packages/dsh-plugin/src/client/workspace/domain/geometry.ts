import { msg, term } from '../i18n/locale.ts';
import { phaseTime, type PhaseTime } from './phaseTime.ts';
import { attention } from './attention.ts';
import { activityState, dateOf, day, type Phase, type Row, type Target, type Task, type View } from './data.ts';

export const unit = 48;
export const minZoom = .105;
export const maxZoom = 7.2;
export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export function smooth(lo: number, hi: number, n: number) {
  const t = clamp((n - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
}
export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
export type Trace = { kind: 'person' | 'system'; id: string };
export type Lens = Point & { z: number; time: number };
// The 13px flag, its hit area and secondary marks must yield together
// whether the user compresses the rows or only the independent time axis.
export const calendarMarksFit = (c: Lens) => c.z >= .52 && c.z * c.time * unit >= 16;
export type Node = Point & Target & { req: string; key: string; phase?: string; task?: string };
export type Leaf = Node & { detail: string; title: string; source?: string };
export type Branch = Node & { startX?: number; source: Task; leaves: Leaf[] };
export type Stop = Node & { source: Phase; timing: PhaseTime; branches: Branch[]; date?: string; dateAnchor?: string };
/** Same date, same x. Only one phase owns the point. All its siblings can
 * still be reached by name. A docked phase keeps its own point in focus. */
export function ownsDate(stop: Stop, focused?: Stop) {
  if (!stop.dateAnchor) return true;
  return stop.date === focused?.date ? stop.id === focused?.id : stop.id === stop.dateAnchor;
}
export type Route = {
  row: Row; stops: Stop[]; path: Point[]; title: Node; finish: Node; original: Point;
  changes: Node[]; events: Leaf[]; outline: Point[]; center: Point; left: number; right: number; lane: number; ordinal: number;
};
export const projectDate = (s: string) => day(s) * unit;

function branches(view: View, p: Phase, center: Point, index: number): Branch[] {
  const req = p.requirementId;
  return p.tasks.map((task, i) => {
    // Layout inside the station is local to its parent. This is a topology,
    // not an invented date or duration for the task, person or document.
    const direction = (index + i) % 2 ? 1 : -1;
    const start = view.eventsByTask.get(task.id);
    const startX = start?.at && view.atDay(start.at)! * unit;
    const end = dateOf(task);
    const timed = typeof startX === 'number' && end && startX <= projectDate(end) && p.tasks.length <= 4;
    const x = timed ? projectDate(end) : center.x + (p.tasks.length === 4 ? [-43, -28, 33, 53][i] : (i % 2 ? 23 : -18) + 62 * Math.floor(i / 2));
    const y = center.y + direction * (timed ? 52 + Math.floor(i/2) * 47 : 61 + (index % 3) * 7);
    const leaves: Leaf[] = [];
    const add = (kind: Target['kind'], id: string, title: string, detail: string, source?: string) => {
      leaves.push({ kind, key: task.id + '/' + kind + '/' + id, id, req, phase: p.id, task: task.id, title, detail, source, x, y });
    };
    for (const id of view.documentsFor(task)) {
      const doc = view.documents.get(id);
      if (doc) add('document', id, doc.title.replace(view.req.get(req)!.title + ' · ', ''), doc.version, msg('更新于 ') + view.time(doc.updatedAt));
    }
    for (const id of task.evidenceIds) {
      const evidence = view.evidence.get(id);
      if (evidence) add('evidence', id, evidence.label.replace(p.title + ' · ', ''),
        evidence.source ?? msg('来源未知'), view.time(evidence.observedAt) + ' · ' + (evidence.version != null ? 'v' + evidence.version : msg('版本未知')));
    }
    for (const id of task.agentActivityIds) {
      const a = view.activity.get(id);
      if (a) add('activity', id, a.agentName, term(activityState[a.status]) + ' · ' + a.activity, view.time(a.at));
    }
    for (const id of task.ownerIds) add('person', id, view.name(id), view.people.get(id)?.title ?? msg('负责人'), view.people.get(id)?.team);
    // New evidence must not rearrange the people or documents someone is
    // reading. Each kind grows in its own direction from the task.
    const seen = new Map<string, number>();
    for (const leaf of leaves) {
      const slot = seen.get(leaf.kind) ?? 0;
      seen.set(leaf.kind, slot + 1);
      const side = leaf.kind === 'person' ? 1 : -1;
      if (leaf.kind === 'person' || leaf.kind === 'document') {
        leaf.x += side * (37 + 4 * (slot % 2));
        leaf.y += direction * (slot * 22 - 13);
      } else {
        leaf.x += leaf.kind === 'evidence' ? -13 : 23 + 25 * slot;
        leaf.y += direction * ((leaf.kind === 'evidence' ? 54 : 38) + 19 * slot);
      }
    }
    return { x, y, startX: timed ? startX : undefined, key: task.id, kind: 'task', id: task.id, req, phase: p.id, task: task.id, source: task, leaves };
  });
}

// The footprint is the convex envelope of this requirement's dated stages
// and their task branches. The same geometry is used at every scale.
export function hull(points: Point[]) {
  const sorted = points.slice().sort((a, b) => a.x - b.x || a.y - b.y);
  const chain = (list: Point[]) => {
    const line: Point[] = [];
    for (const p of list) {
      while (line.length > 1) {
        const a = line.at(-2)!, b = line.at(-1)!;
        if ((b.x - a.x) * (p.y - a.y) > (b.y - a.y) * (p.x - a.x)) break;
        line.pop();
      }
      line.push(p);
    }
    line.pop();
    return line;
  };
  return sorted.length < 3 ? sorted : [...chain(sorted), ...chain(sorted.reverse())];
}

function buildRoute(view: View, row: Row, lane: number, ordinal: number, left: number, right: number): Route {
  const { r } = row, req = r.id;
  const baseY = lane * rowPitch;
  const make = (kind: Target['kind'], id: string, x: number, y: number): Node =>
    ({ kind, key: id, id, req, x, y });
  const stops = r.phases.map((p, i): Stop => {
    const timing = phaseTime(view, p), date = timing.milestone?.date;
    // Undated stages are outside the dated line and carry a question mark.
    const x = timing.milestone ? timing.milestone.at * unit : timing.center != null ? timing.center * unit : left + 36 + (i % 4) * 110;
    const node = make('phase', p.id, x, date || timing.center != null ? baseY : baseY + 107);
    return { ...node, date, phase: p.id, source: p, timing, branches: branches(view, p, node, i) };
  });
  for (const { timing } of stops) for (const n of timing.limits) {
    left = Math.min(left, n * unit);
    right = Math.max(right, n * unit);
  }
  const dated = stops.filter(p => p.date);
  const sameDay = new Map<string, Stop[]>();
  for (const stop of dated) {
    const group = sameDay.get(stop.date!) ?? [];
    group.push(stop);
    sameDay.set(stop.date!, group);
  }
  for (const group of sameDay.values()) {
    if (group.length < 2) continue;
    const anchor = group.find(s => s.source.state === 'current')
      ?? group.find(s => s.id === r.nextNode?.id) ?? group[0];
    for (const s of group) s.dateAnchor = anchor.id;
  }
  const last = dated.at(-1);
  const endX = projectDate(r.currentPlan);
  const sameDate = last && last.x === endX;
  const finish = make('requirement', req, endX, sameDate ? last.y : baseY);
  finish.key = req + '/delivery';
  const original = { x: projectDate(r.originalPlan), y: baseY + 77 };
  const path: Point[] = [...dated];
  if (!sameDate || !last) path.push(finish);
  const center = { x: (left + right) / 2, y: baseY };
  const title = make('requirement', req, left + Math.min((right - left) * .35, 117), baseY - 89);
  const changes: Node[] = [];
  r.changes.forEach((c, i) => {
    const at = view.atDay(c.occurredAt);
    if (at != null) changes.push(make('change', req + '/change/' + i, at * unit, baseY + 86));
  });
  const events = row.signals.flatMap(event => {
    if (event.objectId && view.tasks.has(event.objectId)) return [];
    const n = view.atDay(event.at);
    if (n == null) return [];
    return [{ ...make('event', event.id, n * unit, baseY - 77),
      title: event.label.replace(req, '').trim(), detail: view.time(event.at) }];
  });
  const outline = hull([...path, ...dated.flatMap(s => s.branches), title,
    { x: finish.x, y: baseY - 106 }, { x: left, y: baseY + 65 },
    { x: left, y: baseY - 104 }, { x: right, y: baseY + 67 }]);
  return { row, title, outline, finish, original, changes, events, stops, center, path, left, right, lane, ordinal };
}

export const rowPitch = 170;
export type RowLayout = { byId: ReadonlyMap<string, Pick<Route, 'ordinal' | 'lane'>> };
const slot = (lane: number) => lane < 0 ? -lane * 2 - 1 : lane * 2;
const laneFor = (slot: number) => slot % 2 ? -(slot + 1) / 2 : slot / 2;
export function restoredLayout(view: View, slots: readonly number[]): RowLayout {
  const byId = new Map([...view.req.keys()].sort().map((id, i) =>
    [id, { ordinal: slots[i], lane: laneFor(slots[i]) }]));
  return { byId };
}
function indexRoute(nodes: Map<string, Node>, route: Route) {
  for (const node of [route.title, route.finish, ...route.changes, ...route.events, ...route.stops]) nodes.set(node.key, node);
  for (const p of route.stops) for (const t of p.branches) {
    nodes.set(t.key, t);
    for (const leaf of t.leaves) nodes.set(leaf.key, leaf);
  }
}

export function buildWorld(view: View, previous?: RowLayout, preferred?: string) {
  // Keep a stable row for each requirement, including off-screen dates.
  const occupied = new Set<number>();
  const routes: Route[] = [];
  const nodes = new Map<string, Node>();
  const byId = new Map<string, Route>();
  const today = attention(view);
  const order = [...today.centers.map(o => o.row).entries()];
  // Keep the observed place fixed. A plan extension may take territory
  // previously used by a different route. Never stack their tracks on top
  // of each other. Reserve unaffected tracks before placing any overflow.
  if (previous) order.sort((a, b) => Number(b[1].r.id === preferred) - Number(a[1].r.id === preferred));
  const deferred: Array<[number, Row, number, number]> = [];
  const place = (ordinal: number, row: Row, left: number, right: number, n: number) => {
    const old = previous?.byId.get(row.r.id);
    const lane = laneFor(n);
    occupied.add(n);
    const route = buildRoute(view, row, lane, old?.ordinal ?? ordinal, left, right);
    routes.push(route);
    byId.set(row.r.id, route);
  };
  for (const [ordinal, row] of order) {
    const old = previous?.byId.get(row.r.id);
    const dates = row.r.phases.map(dateOf).filter((s): s is string => !!s).map(projectDate);
    const left = Math.min(...dates, projectDate(row.r.originalPlan), projectDate(row.r.currentPlan));
    const right = Math.max(...dates, projectDate(row.r.originalPlan), projectDate(row.r.currentPlan));
    const index = old ? slot(old.lane) : -1;
    if (index >= 0 && !occupied.has(index)) place(ordinal, row, left, right, index);
    else deferred.push([ordinal, row, left, right]);
  }
  for (const [ordinal, row, left, right] of deferred) {
    let n = 0;
    while (occupied.has(n)) n++;
    place(ordinal, row, left, right, n);
  }
  routes.sort((a, b) => a.ordinal - b.ordinal);
  for (const route of routes) indexRoute(nodes, route);
  const extents = [...nodes.values()];
  const xs = extents.map(n => n.x), ys = extents.map(n => n.y);
  const bounds = { l: Math.min(view.start * unit, ...xs, ...routes.map(r => r.left)),
    r: Math.max(view.end * unit, ...xs, ...routes.map(r => r.right)),
    t: Math.min(0, ...ys) - 90, b: Math.max(0, ...ys) + 90 };
  // Coordinates alone refer to the wrong row after a priority change.
  // Encode only a permutation of the current scope, never row contents.
  const slots = [...byId.keys()].sort().map(id => slot(byId.get(id)!.lane));
  // Count concurrency before clipping so horizontal pans and larger hit
  // targets cannot change the height of a bar. Shared endpoints do not overlap.
  let parallel = 1;
  for (const route of routes) {
    const edges = route.stops.flatMap(s => s.timing.bands.flatMap(b =>
      [{ at: b.from, delta: 1 }, { at: b.to, delta: -1 }]));
    let active = 0;
    for (const edge of edges.sort((a,b) => a.at - b.at || a.delta - b.delta)) {
      active += edge.delta;
      parallel = Math.max(parallel, active);
    }
  }
  return { routes, nodes, byId, bounds, today, slots, parallel };
}
export interface World {
  parallel: number;
  today: ReturnType<typeof attention>;
  slots: number[];
  routes: Route[]; nodes: Map<string, Node>; byId: Map<string, Route>;
  bounds: { l: number; r: number; t: number; b: number };
}

// Slots describe portfolio order and survive a saved scene. The band of
// visible rows is a projection of that order. Reuse business objects and
// times, and translate a route only if it actually changes lanes.
function inLane(route: Route, lane: number): Route {
  const offset = (lane - route.lane) * rowPitch;
  if (!offset) return route;
  const move = <T extends Point>(p: T): T => ({ ...p, y: p.y + offset });
  const point = (p: Point) => ({ x: p.x, y: p.y + offset });
  return { ...route, lane, center: point(route.center), title: move(route.title), finish: move(route.finish),
    original: point(route.original), path: route.path.map(point), outline: route.outline.map(point),
    changes: route.changes.map(move), events: route.events.map(move),
    stops: route.stops.map(s => ({ ...move(s), branches: s.branches.map(t => ({ ...move(t), leaves: t.leaves.map(move) })) })) };
}

export function layoutRows(source: World, rows: Row[]): World {
  const admitted = new Set(rows);
  const routes = source.routes.filter(r => admitted.has(r.row));
  const ordered = [...routes].sort((a, b) => a.lane - b.lane);
  const center = ordered.indexOf(routes[0]);
  // Search and cross-requirement links can still address another filter.
  // Resolve their on-screen coordinates in the destination layout.
  const byId = new Map(source.byId), nodes = new Map(source.nodes);
  let l = Infinity, r = -Infinity;
  for (const [i, original] of ordered.entries()) {
    const route = inLane(original, i - center);
    if (route !== original) {
      byId.set(route.row.r.id, route);
      indexRoute(nodes, route);
    }
    l = Math.min(l, route.left);
    r = Math.max(r, route.right);
    for (const item of source.today.readings.byReq.get(route.row.r.id) ?? []) if (item.when != null) {
      l = Math.min(l, item.when * unit);
      r = Math.max(r, item.when * unit);
    }
  }
  const bounds = routes.length ? {
    l: l - unit / 2, r: r + unit / 2, t: (-center - .5) * rowPitch, b: (routes.length - center - .5) * rowPitch
  } : source.bounds;
  return { ...source, routes: routes.map(s => byId.get(s.row.r.id)!), nodes, byId, bounds };
}

// The envelope is a visual highlight. Only explicit controls can navigate.
export const regionPad = (z: number) => clamp(30 * z, 7, 94);

// The same transform is used for drawing, labels, pointer hits, the minimap,
// and every nesting level. No layer swap, integer zoom, or DOM-scale text.
export function projection(c: Lens, d: Size) {
  const sx = c.z * c.time, sy = c.z;
  const x = (n: number) => (n - c.x) * sx + d.width / 2;
  const y = (n: number) => (n - c.y) * sy + d.height / 2;
  const point = (p: Point) => ({ x: x(p.x), y: y(p.y) });
  const inverse = (p: Point) => ({ x: c.x + (p.x - d.width / 2) / sx, y: c.y + (p.y - d.height / 2) / sy });
  return { x, y, point, inverse, px: sx * unit };
}
