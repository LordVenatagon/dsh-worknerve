import { calendarMark } from '../domain/calendarReference.ts';
import type { RowBand } from '../domain/attentionField.ts';
import { day, iso, md } from '../domain/data.ts';
import { inFrame, linked, traceInfo } from '../domain/connections.ts';
import type { CameraDriver } from '../camera/camera.ts';
import type { LayerView } from '../layers/layerModel.ts';
import { clamp, mix, ownsDate, projection, rowPitch, regionPad, calendarMarksFit, smooth, unit, type Point } from '../domain/geometry.ts';

export const colors = ['#087f75', '#4d70a3', '#7367a7', '#99714b', '#397d9b', '#607888'];
const night = ['#38bfa6', '#7fa8f0', '#b596ec', '#e5a46e', '#56b8dc', '#9fb0c0'];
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

export type CanvasLayerState = boolean | Pick<LayerView, 'enabled' | 'isLayerActive' | 'isKindActive'>;

export function draw(canvas: HTMLCanvasElement, nav: CameraDriver, dark: boolean, hot: string | null, records = false, layers: CanvasLayerState = false, rowGeom?: ReadonlyMap<string, RowBand>) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const showChanges = typeof layers === 'boolean' ? !layers : layers.enabled == null || layers.isLayerActive('changes');
  const showEvents = typeof layers === 'boolean' ? !layers : layers.enabled == null || layers.isLayerActive('changes');
  const { lens: c, d } = nav;
  const ratio = Math.min(2, devicePixelRatio || 1);
  const w = d.width, h = d.height;
  if (w < 1 || h < 1) return;
  const targetW = Math.max(1, Math.round(w * ratio));
  const targetH = Math.max(1, Math.round(h * ratio));
  if (canvas.width !== targetW) canvas.width = targetW;
  if (canvas.height !== targetH) canvas.height = targetH;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const { point, x, y, inverse, px } = projection(c, d);
  const palette = dark ? night : colors;
  const paper = dark ? '#161b22' : '#ffffff';
  const z = c.z;
  const on = (a: Point, r = 20) => a.x > -r && a.y > -r && a.x < w + r && a.y < h + r;
  const line = (a: Point, b: Point, color: string, width: number) => {
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
  };
  const accent = dark ? '#45c4ab' : '#0b7a6b';
  const warning = dark ? '#f0a868' : '#b45309';
  const late = dark ? '#ef847a' : '#c0392b';
  const from = Math.floor(inverse({ x: 0, y: 0 }).x / unit);
  const to = Math.ceil(inverse({ x: w, y: h }).x / unit);
  const today = nav.clock.at * unit;
  ctx.save();
  ctx.lineJoin = ctx.lineCap = 'round';
  for (let i = from; i <= to; i++) {
    const dow = (i + 4) % 7;
    const u = x(i * unit);
    const calendar = px >= 8 ? calendarMark(nav.view, iso(i)) : undefined;
    if (px >= 8 && (calendar || dow === 6 || dow === 0)) {
      ctx.fillStyle = calendar?.kind === 'holiday' ? (dark ? '#977bff0c' : '#8368cd08')
        : calendar ? (dark ? '#e3af5510' : '#eab4580b')
        : (dark ? '#9db9ff06' : '#64748b06');
      ctx.fillRect(u, 0, px, h);
    }
    if (dow === 1 || px >= 36) line({ x: u, y: 0 }, { x: u, y: h },
      dark ? (dow === 1 ? '#ffffff11' : '#ffffff06') : (dow === 1 ? '#33415512' : '#33415507'), 1);
  }
  const todayX = x(today);
  line({ x: todayX, y: 2 }, { x: todayX, y: h }, accent + 'a6', 1.25);
  if (todayX >= -8 && todayX <= w + 8) {
    arc(ctx, { x: todayX, y: 2.5 }, 2.2, accent, paper, 1);
  }
  if (nav.today !== nav.view.today) {
    // day() already places a business date at the center of its column (i + 0.5),
    // aligning with the .wn-date[data-reference-day=true] pill on the ruler.
    const refX = x(day(nav.view.today) * unit);
    if (refX >= -8 && refX <= w + 8) {
      ctx.setLineDash([4, 4]);
      line({ x: refX, y: 2 }, { x: refX, y: h }, warning + '66', 1);
      ctx.setLineDash([]);
      arc(ctx, { x: refX, y: 2.5 }, 2.2, paper, warning, 1.4);
    }
  }
  ctx.setLineDash([]);
  // A focused phase uses this same calendar grid. Its parent line and
  // branches keep their dates in the interactive foreground.
  if (nav.whole || (nav.local && (!nav.fade || nav.world.byId.has(nav.backdrop?.key ?? '')))) { ctx.restore(); return; }
  const routes = nav.visible;
  const simple = nav.aligned && !records;
  const bandOf = (reqId: string) => simple ? rowGeom?.get(reqId) : undefined;
  const stageYOf = (band: RowBand) => band.yCenter;
  const shiftReq = (p: Point, reqId: string): Point => {
    const band = bandOf(reqId);
    const route = band ? nav.world.byId.get(reqId) : undefined;
    return band && route ? { x: p.x, y: p.y + (stageYOf(band) - y(route.center.y)) } : p;
  };
  const items = routes.filter(r => {
    if (r.row.r.id === nav.local?.route.row.r.id) return false;
    const band = bandOf(r.row.r.id);
    const rTop = band ? band.top : y(r.center.y - 172);
    const rBot = band ? band.bottom : y(r.center.y + 172);
    return x(r.right + 180) > -260 && x(r.left - 180) < w + 260 && rBot > -160 && rTop < h + 160;
  });
  const chosen = nav.backdrop ? nav.nodes.get(nav.backdrop.key) : nav.selected;
  const hovered = hot && nav.nodes.get(hot);
  ctx.globalAlpha = nav.backdrop ? nav.fade : 1;
  if (nav.aligned || nav.inlineRows) for (const r of routes) {
    const band = bandOf(r.row.r.id);
    const top = band ? band.top : y(r.center.y - rowPitch / 2) - (nav.inlineRows ? nav.rowLift : 0);
    const bandH = band ? band.height : rowPitch * z;
    if (top > h || top < -bandH) continue;
    const activeRow = (hovered && hovered.req === r.row.r.id) || (chosen && chosen.req === r.row.r.id);
    if (activeRow) {
      ctx.fillStyle = dark ? '#ffffff06' : '#0b7a6b06';
      ctx.fillRect(0, top, w, bandH);
    }
    if (nav.inlineRows) {
      line({ x: 0, y: top }, { x: w, y: top }, dark ? '#ffffff1c' : '#42628021', 1);
    } else if (top > 2) {
      const dividerY = Math.round(top) + 0.5;
      line({ x: 0, y: dividerY }, { x: w, y: dividerY }, dark ? '#ffffff0e' : '#0f172a0b', 1);
    }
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
    connect(ctx, [shiftReq(point(from), from.req), shiftReq(point(to), to.req)], dark ? '#9cb4c8' : '#69899c', 1.6, true);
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
        const p = shiftReq(point(n), r.row.r.id);
        if (!inFrame(p, d)) continue;
        const line = [start, p];
        connect(ctx, line, paper, 3, true);
        ctx.setLineDash([4, 4]);
        connect(ctx, line, palette[r.row.hue] + '82', 1.4, true);
        ctx.setLineDash([]);
        arc(ctx, p, 5, paper, palette[r.row.hue], 1.75);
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
    const rBand = bandOf(req.id);
    const yShift = rBand ? stageYOf(rBand) - y(r.center.y) : 0;
    const ptOf = (p: Point): Point => yShift ? { x: p.x, y: p.y + yShift } : p;
    const end = ptOf(point(r.finish));
    if (showChanges && !simple && r.changes.length && !nav.inlineRows && z > 1.19 && (!chosen || highlighted) && !chosen?.phase) {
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
    for (const e of r.events) if (showEvents && !simple && z > 1.47) arc(ctx, point(e), 3, paper, color, 1.5);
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
      const pt = ptOf(point(stop));
      if (!on(pt, 60)) continue;
      // Intervals own their own ticks. A lone stage date renders as a softly
      // rounded diamond milestone with a paper knockout halo (so gridlines
      // never slice through it): tinted hollow + pinpoint = plan, solid = actual.
      if (!stop.date || stop.timing.bands.some(span => stop.x >= span.from * unit && stop.x < span.to * unit)) continue;
      const planned = stop.timing.milestone?.kind === 'plan';
      const rDiamond = clamp(6 * z, 4.2, 6.8);
      // Anchor lone plan-only milestones back to the nearest stage band edge on
      // the same route so they never float unmoored in empty calendar columns.
      let nearestEdge: number | undefined;
      let nearestDist = Infinity;
      let leftClear = true;
      let rightClear = true;
      for (const other of r.stops) {
        for (const span of other.timing.bands) {
          const bLeft = x(span.from * unit);
          const bRight = x(span.to * unit);
          const dist = pt.x >= bRight ? pt.x - bRight : pt.x <= bLeft ? bLeft - pt.x : 0;
          if (dist < nearestDist) {
            nearestDist = dist;
            nearestEdge = pt.x >= bRight ? bRight : pt.x <= bLeft ? bLeft : pt.x;
          }
          if (bRight > pt.x - rDiamond - 46 && bLeft < pt.x) leftClear = false;
          if (bLeft < pt.x + rDiamond + 46 && bRight > pt.x) rightClear = false;
        }
      }
      if (nearestEdge == null) {
        for (const other of r.stops) {
          if (other === stop || !other.date || !ownsDate(other) || other.x >= stop.x) continue;
          const ox = x(other.x);
          const dist = pt.x - ox;
          if (dist < nearestDist) {
            nearestDist = dist;
            nearestEdge = ox + rDiamond + 2;
          }
        }
      }
      if (!chosen?.phase && nearestEdge != null && nearestDist > rDiamond + 6 && nearestDist <= 260) {
        const dir = Math.sign(pt.x - nearestEdge);
        const startX = nearestEdge + dir * 2;
        const endX = pt.x - dir * (rDiamond + 2);
        if ((endX - startX) * dir > 4) {
          ctx.save();
          ctx.setLineDash([3, 4]);
          line({ x: startX, y: pt.y }, { x: endX, y: pt.y }, color + '38', 1);
          ctx.restore();
        }
      }
      roundedDiamond(ctx, pt, rDiamond);
      // Clean 2px paper knockout halo before painting the milestone itself.
      ctx.strokeStyle = paper;
      ctx.lineWidth = 4;
      ctx.stroke();
      if (planned) {
        ctx.fillStyle = paper;
        ctx.fill();
        ctx.fillStyle = color + '24';
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.6;
        ctx.stroke();
        arc(ctx, pt, 1.5, color);
      } else {
        ctx.fillStyle = color;
        ctx.fill();
      }
      // Paint a crisp subtle date caption beside lone overview milestones so
      // their calendar date is immediately readable without hovering.
      if (simple && px >= 24 && on(pt, 40) && !nav.overviewHover && (!chosen?.phase || chosen.req !== req.id)) {
        const preferRight = nearestEdge == null || nearestEdge <= pt.x;
        const placeRight = preferRight ? (rightClear && pt.x < w - 44) : (!leftClear && rightClear && pt.x < w - 44);
        const placeLeft = !placeRight && leftClear && pt.x > 44;
        if (placeRight || placeLeft) {
          const label = md(stop.date);
          const textX = placeRight ? pt.x + rDiamond + 6 : pt.x - rDiamond - 6;
          ctx.save();
          ctx.font = "500 11px 'Segoe UI', 'Microsoft YaHei UI', 'PingFang SC', sans-serif";
          ctx.textBaseline = 'middle';
          ctx.textAlign = placeRight ? 'left' : 'right';
          ctx.lineJoin = 'round';
          ctx.lineWidth = 3.5;
          ctx.strokeStyle = paper;
          ctx.strokeText(label, textX, pt.y + 0.5);
          ctx.fillStyle = planned ? (dark ? '#9ab0c4' : '#64748b') : color;
          ctx.fillText(label, textX, pt.y + 0.5);
          ctx.restore();
        }
      }
    }
    if (!simple && on(end) && calendarMarksFit(c)) {
      const flagColor = r.row.late ? late : color;
      const top = end.y - (nav.inlineRows ? 21 : 29);
      line({ x: end.x, y: end.y }, { x: end.x, y: top }, flagColor, 1.75);
      ctx.beginPath();
      ctx.moveTo(end.x, top);
      ctx.lineTo(end.x + 12, top + 3.8);
      ctx.quadraticCurveTo(end.x + 12.6, top + 4.25, end.x + 12, top + 4.7);
      ctx.lineTo(end.x, top + 8.5);
      ctx.closePath();
      ctx.fillStyle = flagColor;
      ctx.fill();
    }
    ctx.restore();
  }
  ctx.restore();
}

function roundedDiamond(ctx: Context, p: Point, r: number) {
  const k = r * 0.28;
  ctx.beginPath();
  ctx.moveTo(p.x - k, p.y - r + k);
  ctx.quadraticCurveTo(p.x, p.y - r, p.x + k, p.y - r + k);
  ctx.lineTo(p.x + r - k, p.y - k);
  ctx.quadraticCurveTo(p.x + r, p.y, p.x + r - k, p.y + k);
  ctx.lineTo(p.x + k, p.y + r - k);
  ctx.quadraticCurveTo(p.x, p.y + r, p.x - k, p.y + r - k);
  ctx.lineTo(p.x - r + k, p.y + k);
  ctx.quadraticCurveTo(p.x - r, p.y, p.x - r + k, p.y - k);
  ctx.closePath();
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
