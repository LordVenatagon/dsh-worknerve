import { day, iso } from './data.ts';
import { inFrame, linked, traceInfo } from './connections.ts';
import type { CameraDriver } from './camera.ts';
import { clamp, mix, ownsDate, projection, rowPitch, regionPad, smooth, unit, type Point } from './geometry.ts';

export const colors = ['#087f75', '#4d70a3', '#7367a7', '#99714b', '#397d9b', '#607888'];
const night = ['#46dac0', '#8faeff', '#c9a5ff', '#ffae75', '#5cc9ee', '#c7d6e3'];
type Context = CanvasRenderingContext2D;
function arc(ctx: Context, p: Point, r: number, fill: string, stroke = '', width = 1) {
  ctx.beginPath();
  ctx.arc(p.x, p.y, Math.max(.01, r), 0, 2 * Math.PI);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

function curve(ctx: Context, a: Point, b: Point, vertical = false) {
  if (vertical) ctx.bezierCurveTo(a.x, mix(a.y, b.y, .5), b.x, mix(a.y, b.y, .5), b.x, b.y);
  else ctx.bezierCurveTo(mix(a.x, b.x, .54), a.y, mix(a.x, b.x, .46), b.y, b.x, b.y);
}
function connect(ctx: Context, points: Point[], color: string, width: number, vertical = false) {
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) curve(ctx, points[i - 1], points[i], vertical);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function region(ctx: Context, outline: Point[], color: string, z: number, focus: boolean) {
  if (outline.length < 3) return;
  const pad = regionPad(z);
  // Offset each edge in screen space and round the corners. A single fill
  // also avoids double-compositing along the boundary in dark mode.
  ctx.beginPath();
  const bearing = (a: Point, b: Point) => Math.atan2(b.y - a.y, b.x - a.x) - Math.PI / 2;
  for (let i = 0; i < outline.length; i++) {
    const p = outline[i];
    const last = outline[(i + outline.length - 1) % outline.length];
    const next = outline[(i + 1) % outline.length];
    ctx.arc(p.x, p.y, pad, bearing(last, p), bearing(p, next));
  }
  ctx.closePath();
  ctx.strokeStyle = color + (focus ? '2d' : '0d');
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = color + (focus ? '15' : '18');
  ctx.fill();
}

export function draw(canvas: HTMLCanvasElement, nav: CameraDriver, dark: boolean, hot: string | null) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { lens: c, d } = nav;
  const ratio = Math.min(2, devicePixelRatio || 1);
  const w = d.width, h = d.height;
  if (canvas.width !== Math.round(w * ratio)) canvas.width = Math.round(w * ratio);
  if (canvas.height !== Math.round(h * ratio)) canvas.height = Math.round(h * ratio);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const { point, x, y, inverse, px } = projection(c, d);
  const palette = dark ? night : colors;
  const paper = dark ? '#18232b' : '#fff';
  const z = c.z;
  const on = (a: Point, r = 20) => a.x > -r && a.y > -r && a.x < w + r && a.y < h + r;
  const line = (a: Point, b: Point, color: string, width: number) => {
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
  };
  const accent = dark ? '#63dac6' : '#008070';
  const warning = dark ? '#ffb06b' : '#c45921';
  const late = dark ? '#ff9382' : '#c84839';
  const from = Math.floor(inverse({ x: 0, y: 0 }).x / unit);
  const to = Math.ceil(inverse({ x: w, y: h }).x / unit);
  const today = day(nav.view.today) * unit;
  ctx.save();
  ctx.lineJoin = ctx.lineCap = 'round';
  for (let i = from; i <= to; i++) {
    const dow = (i + 4) % 7;
    const u = x(i * unit);
    const calendar = px >= 8 ? nav.view.calendar.get(iso(i)) : undefined;
    if (px >= 8 && (calendar || dow === 6 || dow === 0)) {
      ctx.fillStyle = calendar?.kind === 'holiday' ? (dark ? '#977bff26' : '#8368cd18')
        : calendar ? (dark ? '#e3af551a' : '#eab45812')
        : (dark ? '#9db9ff0e' : '#6784a413');
      ctx.fillRect(u, 0, px, h);
    }
    if (dow === 1 || px >= 36) line({ x: u, y: 0 }, { x: u, y: h },
      dark ? (dow === 1 ? '#ffffff13' : '#ffffff07') : (dow === 1 ? '#49697a15' : '#49697a08'), 1);
  }
  ctx.setLineDash([3, 5]);
  line({ x: x(today), y: 0 }, { x: x(today), y: h }, accent + '74', 1.25);
  ctx.setLineDash([]);
  // A focused phase uses this same calendar grid. Its parent line and
  // branches keep their dates in the interactive foreground.
  if (nav.whole || (nav.local && (!nav.fade || nav.world.byId.has(nav.backdrop?.key ?? '')))) { ctx.restore(); return; }
  const routes = nav.visible;
  const items = routes.filter(r => r.row.r.id !== nav.local?.route.row.r.id && x(r.right + 180) > -260 && x(r.left - 180) < w + 260
    && y(r.center.y + 172) > -160 && y(r.center.y - 172) < h + 160);
  const chosen = nav.backdrop ? nav.nodes.get(nav.backdrop.key) : nav.selected;
  const hovered = hot && nav.nodes.get(hot);
  ctx.globalAlpha = nav.backdrop ? nav.fade : 1;
  if (nav.aligned || nav.inlineRows) for (const r of routes) {
    const top = y(r.center.y - rowPitch / 2) - (nav.inlineRows ? (nav.handset ? 14 : 9) : 0);
    if (top > h || top < -rowPitch * z) continue;
    if (hovered && hovered.req === r.row.r.id) {
      ctx.fillStyle = dark ? '#ffffff08' : '#3669a609';
      ctx.fillRect(0, top, w, rowPitch * z);
    }
    line({ x: 0, y: top }, { x: w, y: top }, dark ? '#ffffff1c' : '#42628021', 1);
  }
  // Activity footprints come from the business objects, never from random
  // decoration. Their lower contrast at close range leaves room for evidence.
  for (const r of items) {
    const color = palette[r.row.hue];
    const focused = hovered && hovered.req === r.row.r.id;
    if (nav.aligned || nav.inlineRows || !focused || chosen?.phase) continue;
    const alpha = nav.c.trace && !traceInfo(nav, r.row) ? .12 : 1;
    ctx.save();
    ctx.globalAlpha = alpha * .28 * (1 - smooth(1.3, 4.1, z) * .92);
    region(ctx, r.outline.map(point), color, z, !!focused);
    ctx.restore();
  }
  ctx.setLineDash([3, 6]);
  for (const { from, to } of linked(nav)) {
    if (chosen?.phase) continue;
    if (chosen?.req !== from.req && chosen?.req !== to.req) continue;
    connect(ctx, [point(from), point(to)], dark ? '#9cb4c8' : '#69899c', 1.6, true);
  }
  ctx.setLineDash([]);
  if (c.trace) {
    const person = c.trace.kind === 'person' && c.trace.id;
    const start = { x: w - Math.min(175, w / 2), y: w > 880 ? 47 : 91 };
    for (const r of items) {
      const reason = traceInfo(nav, r.row);
      if (!reason) continue;
      const matches = r.stops.flatMap(s => s.branches).filter(b => person && b.source.ownerIds.includes(person));
      const stage = r.stops.find(s => s.source.state === 'current' && matches.some(m => m.phase === s.id));
      const anchor = stage ?? r.stops.find(s => matches.some(m => m.phase === s.id)) ?? r.stops[0] ?? r.finish;
      for (const n of matches.length && z >= 1.3 ? matches : [anchor]) {
        const p = point(n);
        if (!inFrame(p, d)) continue;
        const line = [start, p];
        connect(ctx, line, paper, 4, true);
        ctx.setLineDash([6, 4]);
        connect(ctx, line, palette[r.row.hue] + 'bc', 2, true);
        ctx.setLineDash([]);
        arc(ctx, p, 6, paper, palette[r.row.hue], 2);
      }
    }
  }
  for (const r of items) {
    const color = palette[r.row.hue];
    const req = r.row.r;
    if (chosen?.phase && z > 2 && chosen.req !== req.id) continue;
    const highlighted = chosen?.req === req.id || (hovered && hovered.req === req.id);
    const alpha = nav.c.trace && !traceInfo(nav, r.row) ? .16
      : chosen && !highlighted ? 1 - smooth(1.16, 1.63, z) * .72 : 1;
    ctx.save();
    ctx.globalAlpha = alpha * (nav.backdrop ? nav.fade : 1);
    const track = r.path.map(point);
    const size = clamp(2 * z ** .28, 1.2, 3);
    const current = r.path.findIndex(p => 'source' in p && p.source === r.row.current);
    const next = r.stops.find(p => p.id === req.nextNode?.id);
    const selected = r.stops.find(s => s.id === chosen?.phase);
    const end = point(r.finish);
    if (track.length > 1) {
      connect(ctx, track, paper, size + 4);
      ctx.setLineDash([Math.max(4, size * 1.2), Math.max(4, size * 1.6)]);
      connect(ctx, track, color + '83', size * .65);
      ctx.setLineDash([]);
      const length = req.lifecycle === 'completed' ? track.length : current + 1;
      if (length > 1) connect(ctx, track.slice(0, length), dark ? '#849bab' : '#8496ab', size);
      if (current >= 0 && next?.date) {
        const pair = [track[current], point(next)];
        connect(ctx, pair, color + '12', size * 2.6);
        connect(ctx, pair, color, size * 1.26);
        if (Math.abs(pair[1].x - pair[0].x) > 46) {
          const [a, b] = pair;
          const u = (a.x + b.x) / 2, k = (a.y + b.y) / 2;
          ctx.save(); ctx.translate(u, k); ctx.rotate(Math.atan2((b.y - a.y) * 2.15, b.x - a.x));
          ctx.beginPath(); ctx.moveTo(-3, -3); ctx.lineTo(1, 0); ctx.lineTo(-3, 3);
          ctx.strokeStyle = paper; ctx.lineWidth = 1.9; ctx.stroke(); ctx.restore();
        }
      }
    }
    if (r.changes.length && !nav.inlineRows && z > 1.19 && (!chosen || highlighted) && !chosen?.phase) {
      ctx.globalAlpha = alpha * smooth(1.06, 1.66, z);
      const history = r.changes.map(point);
      const old = point(r.original);
      const p = history.at(-1)!;
      ctx.setLineDash([2.5, 4]);
      connect(ctx, [p, old, { x: end.x, y: old.y }, end], warning + 'a0', 1.5);
      ctx.setLineDash([]);
      for (const pt of history) arc(ctx, pt, 3.2, warning, paper, 1);
      for (const c of req.changes) {
        const previous = { x: x(day(c.prior) * unit), y: old.y };
        arc(ctx, previous, 3.2, paper, warning, 1.4);
      }
    }
    ctx.globalAlpha = alpha * (nav.backdrop ? nav.fade : 1);
    for (const e of r.events) if (z > 1.47) arc(ctx, point(e), 3, paper, color, 1.5);
    for (const stop of r.stops) {
      const p = point(stop);
      if (!chosen?.phase || chosen.req !== req.id || chosen.phase !== stop.key) continue;
      const reveal = smooth(1.17, 1.53, z) * (highlighted || !chosen ? 1 : .26);
      if (reveal === 0) continue;
      for (const task of stop.branches) {
        if (chosen.task && chosen.task !== task.id) continue;
        const b = point(task);
        const isHot = task.key === hot || task.key === chosen?.task;
        const stroke = nav.view.result(task.source) === '未通过' ? late : task.source.state === 'blocked' ? warning
          : task.startX != null ? task.source.state === 'done' ? accent : '#4876bb' : color;
        ctx.globalAlpha = alpha * reveal;
        const muted = !stop.date || (chosen?.task && chosen.task !== task.key && z > 3.5);
        if (!stop.date) ctx.setLineDash([2, 4]);
        if (task.startX != null) {
          const a = { x: x(task.startX), y: b.y };
          line(a,b,stroke + '24', 10);
          if (task.source.state !== 'done') ctx.setLineDash([5,4]);
          line(a,b,stroke, 3);
          ctx.setLineDash([]);
          arc(ctx, a, 5, paper, stroke, 2);
          if (chosen?.task === task.key && z > 3.2) for (const [i,e] of (nav.view.testRuns.get(task.id) ?? []).entries()) {
            const q = {x:x(nav.view.atDay(e.at)! * unit),y:b.y};
            const ink = e.type === 'test-passed' ? accent : late;
            line(q,{x:q.x,y:q.y+(i%2?-132:90)},ink,1.5);
            arc(ctx,q,6,ink,paper,2);
          }
        } else connect(ctx, [p, b], color + (muted ? '58' : '9f'), isHot ? 3.2 : clamp(z * 1.2, 1.2, 2.4), true);
        ctx.setLineDash([]);
        if (z > .48) for (const leaf of task.leaves) {
          const l = point(leaf);
          const fade = task.startX != null && task.key !== chosen?.task ? 0 : isHot ? smooth(1.95, 3.24, z) : chosen?.phase && chosen.phase !== stop.key
            ? 0 : smooth(3.26, 4.5, z);
          if (!fade) break;
          ctx.globalAlpha = alpha * fade;
          connect(ctx, [b, l], color + '8e', leaf.key === hot ? 2.8 : clamp(z * .64, .8, 2));
          arc(ctx, l, clamp(z * 1.84, 1, 7), paper, color, clamp(z, .8, 2.5));
        }
        ctx.globalAlpha = alpha;
        if (z > .95) {
          for (const id of nav.view.prerequisites.get(task.id) ?? []) {
            const other = nav.nodes.get(id);
            if (!other || !routes.some(o => o.row.r.id === other.req)) continue;
            const strong = other.key === hot || task.key === hot;
            if (!on(b, 5) && !on(point(other), 5)) continue;
            if (!strong) continue;
            ctx.globalAlpha = alpha * smooth(1.54, 2.55, z);
            dependency(ctx, point(other), b, dark ? '#96befe' : '#48649f');
          }
        }
        ctx.globalAlpha = alpha * reveal;
        if (on(b)) {
          const rr = clamp(4.2 * z ** .76, 1.8, 13);
          if (isHot || task.source.state === 'blocked' || (c.trace?.kind === 'person' && task.source.ownerIds.includes(c.trace.id))) arc(ctx, b, rr + 5, stroke + '2e');
          arc(ctx, b, rr + 1, paper, stroke, clamp(1.2 * z, 1.25, 3.5));
          if (['active', 'blocked', 'done'].includes(task.source.state)) arc(ctx, b, rr * .62, stroke);
        }
      }
    }
    ctx.globalAlpha = alpha;
    for (const stop of r.stops) {
      if (!ownsDate(stop)) continue;
      const pt = point(stop);
      if (!on(pt, 60)) continue;
      const active = stop.source.state === 'current';
      const done = stop.source.state === 'done';
      const rr = clamp((active ? 8 : 4.6) * z ** .36, 2, 12);
      if (!stop.date) {
        if (z < .55) continue;
        ctx.fillStyle = paper; ctx.strokeStyle = color; ctx.lineWidth = 1.7;
        ctx.beginPath(); ctx.roundRect(pt.x - 10, pt.y - 10, 20, 20, 6); ctx.fill(); ctx.stroke();
        ctx.font = 'bold 15px Segoe UI'; ctx.fillStyle = color; ctx.fillText('?', pt.x - 3.7, pt.y + 5);
        continue;
      }
      if (active || stop === selected || hot === stop.key) arc(ctx, pt, rr * 1.55, color + (highlighted ? '36' : '27'));
      if (stop === next && rr > 4) {
        ctx.save(); ctx.translate(pt.x, pt.y); ctx.rotate(Math.PI / 4);
        ctx.fillStyle = paper; ctx.strokeStyle = color; ctx.lineWidth = Math.max(2, rr * .32);
        ctx.beginPath(); ctx.roundRect(-rr, -rr, 2 * rr, 2 * rr, rr * .26); ctx.fill(); ctx.stroke(); ctx.restore();
      } else {
        arc(ctx, pt, rr + 2, paper);
        arc(ctx, pt, rr, done ? color : paper, color, active ? 3 : 1.7);
        if (active) arc(ctx, pt, rr * .48, color);
        if (done && rr > 4) {
          ctx.beginPath(); ctx.moveTo(pt.x - rr * .52, pt.y); ctx.lineTo(pt.x - rr * .12, pt.y + rr * .4);
          ctx.lineTo(pt.x + rr * .55, pt.y - rr * .38); ctx.strokeStyle = paper; ctx.lineWidth = 1.7; ctx.stroke();
        }
      }
    }
    if (on(end) && z > .45) {
      if (track.at(-1) && r.path.at(-1) === r.finish) arc(ctx, end, 5, paper, color, 2);
      const top = end.y - (nav.inlineRows ? 21 : 29);
      line({ x: end.x, y: end.y - 8 }, { x: end.x, y: top }, r.row.late ? late : color, 1.7);
      ctx.beginPath(); ctx.moveTo(end.x, top); ctx.lineTo(end.x + 13, top + 4);
      ctx.lineTo(end.x, top + 9); ctx.fillStyle = r.row.late ? late : color; ctx.fill();
    }
    ctx.restore();
  }
  ctx.restore();
}

function dependency(ctx: Context, a: Point, b: Point, color: string) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const dir = Math.sign(dx || 1);
  const shift = Math.abs(dy) < 60 ? -45 : 0;
  const turn = Math.min(Math.abs(dx) * .42, 150);
  const p = { x: a.x + dir * turn, y: a.y + shift };
  const q = { x: b.x - dir * turn, y: b.y + shift };
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.bezierCurveTo(p.x, p.y, q.x, q.y, b.x, b.y);
  ctx.strokeStyle = color; ctx.lineWidth = 2.15;
  ctx.stroke(); ctx.setLineDash([]);
  ctx.save();
  ctx.translate((a.x + b.x) / 2, (a.y + b.y) / 2 + shift * .75);
  ctx.rotate(Math.atan2(dy, dx - dir * turn));
  ctx.beginPath(); ctx.moveTo(-5, -4.5); ctx.lineTo(3, 0); ctx.lineTo(-5, 4.5);
  ctx.stroke(); ctx.restore();
}
