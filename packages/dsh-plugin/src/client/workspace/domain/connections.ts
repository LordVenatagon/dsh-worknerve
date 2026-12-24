import { msg } from '../i18n/locale.ts';
import type { Row } from './data.ts';
import type { CameraDriver } from '../camera/camera.ts';
import { clamp, mix, projection, type Node, type Point, type Size } from './geometry.ts';

export function traceInfo(nav: CameraDriver, row: Row) {
  const trace = nav.c.trace;
  if (!trace) return '';
  if (trace.kind === 'person') {
    if (!row.peopleIds.includes(trace.id)) return '';
    const n = row.all.filter(t => t.ownerIds.includes(trace.id)).length;
    return n ? msg('负责 ') + n + msg(' 项任务') : msg('参与需求');
  }
  if (!row.system) return '';
  if (row.system.id === trace.id) return msg('本系统');
  const edge = nav.view.edges(trace.id).find(e => e.kind === 'dependsOn'
    && [e.from, e.to].includes(row.system!.id));
  return edge ? edge.to === row.system.id ? msg('上游系统') : msg('下游系统') : '';
}

export function inFrame(p: Point, d: Size, margin = 0) {
  return p.x > margin && p.y > margin && p.x < d.width - margin && p.y < d.height - margin;
}

export function linked(nav: CameraDriver) {
  const visible = new Map(nav.visible.map(route => [route.row.r.id, route]));
  const { point } = projection(nav.c, nav.d);
  return nav.view.snapshot.edges.flatMap(edge => {
    if (edge.kind !== 'relatedTo' && edge.kind !== 'dependsOn') return [];
    const a = visible.get(edge.from), b = visible.get(edge.to);
    if (!a || !b) return [];
    const from = a.stops.find(s => s.source.state === 'current') ?? a.finish;
    const to = b.stops.find(s => s.source.state === 'current') ?? b.finish;
    // Don't draw strands crossing a viewport that contains neither endpoint.
    if (!inFrame(point(from), nav.d) && !inFrame(point(to), nav.d)) return [];
    return [{ from, to, edge }];
  });
}

// Position a directional label on a visible part of an outgoing connection.
// The label itself is a direct, reversible hop to that business object.
export function guide(from: Point, to: Point, d: Size) {
  const dx = to.x - from.x, dy = to.y - from.y;
  const pad = Math.min(120, d.width * .25);
  const cutX = (dx > 0 ? d.width - pad - from.x : from.x - pad) / (Math.abs(dx) || .01);
  const cutY = (dy > 0 ? d.height - 50 - from.y : from.y - 99) / (Math.abs(dy) || .01);
  const t = clamp(Math.min(cutX, cutY, .54), 0, 1);
  const pt = { x: clamp(mix(from.x, to.x, t), pad, d.width - pad),
    y: clamp(mix(from.y, to.y, t), 76, d.height - 40) };
  const angle = Math.atan2(dy, dx);
  return { pt, angle };
}

type Link = { from: Node; to: Node; text: string; edge: string };
export function ways(nav: CameraDriver) {
  const { c, d, selected, view: v } = nav;
  const { point } = projection(c, d);
  const links: Link[] = [];
  const add = (from: Node, to: Node, text: string, edge = from.key + '/' + to.key) =>
    links.push({ from, to, text, edge });
  for (const { from, to, edge } of linked(nav)) {
    const reverse = selected?.req === to.req || !inFrame(point(from), d);
    const peer = reverse ? from : to;
    if (selected?.req !== from.req && selected?.req !== to.req) continue;
    const dir = edge.kind === 'relatedTo' ? msg('关联') : reverse ? msg('影响') : msg('依赖');
    add(reverse ? to : from, peer, dir + ' ' + peer.req, edge.id);
  }
  if (!selected || c.z < 1.5) return links;
  const parent = nav.world.byId.get(selected.req)!;
  const stop = parent.stops.find(s => s.id === selected.phase);
  const branch = stop?.branches.find(t => t.id === selected.task);
  if (branch) {
    // Use the original direction: A dependsOn B means B is a prerequisite of A.
    for (const before of [true, false]) {
      const links = (before ? v.prerequisites : v.dependents).get(branch.id);
      for (const id of links ?? []) {
        const to = nav.nodes.get(id);
        if (to?.kind !== 'task') continue;
        const title = v.phases.get(to.phase!)?.title ?? to.id;
        add(branch, to, (before ? msg('依赖 · ') : msg('影响 · ')) + title);
      }
    }
    if (stop && !inFrame(point(stop), d, 36)) add(branch, stop, msg('所属阶段 · ') + stop.source.title);
  } else if (stop && c.z > 2.5) {
    for (const t of stop.branches) {
      if (!inFrame(point(t), d, 45)) add(stop, t, t.source.title.split(' · ').at(-1)!);
    }
    for (const n of [parent.stops[parent.stops.indexOf(stop) - 1], parent.stops[parent.stops.indexOf(stop) + 1]]) {
      if (n && !inFrame(point(n), d, 35)) add(stop, n, n.source.title);
    }
  } else if (selected.kind === 'requirement' && selected.id === selected.key && c.z > 2.1) {
    for (const s of parent.stops) if (s.date && !inFrame(point(s), d, 35)) add(selected, s, s.source.title);
  }
  return links.filter(l => inFrame(point(l.from), d, -55));
}
