// @ts-nocheck
// Product Chronoscape / 时脉地貌 (ported prototype core, real NextGen data only).
// Canvas2D + shadow-root DOM; no external assets, no local generator, no synthetic events.
import {
  DAY, HOUR, MIN, NOW, T0, T1, BASINS, PEOPLE, AGENTS, LIVE_EVENTS, STATUS_CN, TASK_STATUS_CN, STAGE_STATUS_CN, STRENGTH_CN,
  buildData, buildSearchIndex, fmtMD, fmtClock, fmtDateTime, fmtFull, computeSummary, setChronoscapeSnapshot
} from './model.ts';
export function mountChronoscape(shadow, bridge) {
  const root = shadow; const host = root.host;
  const cleanups = []; let rafId = 0; let bridgeLog = [];
  const listen = (...args) => { window.addEventListener(...args); cleanups.push(() => window.removeEventListener(...args)); };

const PI = Math.PI;
const TAU = Math.PI * 2;
const $ = (s) => root.querySelector(s);
const appEl = root.getElementById("app");
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const easeInOut = (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const hexRgb = (h) => { h = h.replace('#', ''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; };
const mixArr = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const rgba = (c, a = 1) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${clamp(a, 0, 1)})`;
const rgb = (c) => rgba(c, 1);
const rel = (ms) => (ms - NOW) / DAY;
const msOf = (r) => NOW + r * DAY;
const t0r = rel(T0), t1r = rel(T1), spanRel = t1r - t0r;
const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const PAL = {
  day: { top: [250, 237, 215], mid: [247, 223, 186], bot: [239, 201, 154], ink: [22, 49, 46], soft: [80, 102, 92], accent: [217, 72, 42], gold: [224, 140, 44], paper: [250, 237, 214] },
  night: { top: [7, 25, 28], mid: [12, 43, 44], bot: [21, 57, 54], ink: [255, 241, 216], soft: [172, 206, 194], accent: [255, 182, 92], gold: [255, 205, 128], paper: [11, 38, 39] }
};
const pal = (key, nf) => mixArr(PAL.day[key], PAL.night[key], nf);
const BASIN_RGB = Object.fromEntries(BASINS.map((b) => [b.id, { day: hexRgb(b.day), night: hexRgb(b.night) }]));
const PEOPLE_BY_ID = Object.fromEntries(PEOPLE.map((p) => [p.id, p]));
const AGENT_BY_ID = Object.fromEntries(AGENTS.map((a) => [a.id, a]));

// -------- DOM refs --------
const canvas = $('#stage');
const ctx = canvas.getContext('2d', { alpha: false });
const noteEl = $('#note');
const tooltipEl = $('#tooltip');
const toastEl = $('#eventToast');
const perfEl = $('#perfHud');
const tickerEl = $('#ticker');
const tickerTextEl = $('#tickerText');
const tickerTimeEl = $('#tickerTime');
const searchEl = $('#search');
const searchInput = $('#searchInput');
const searchResultsEl = $('#searchResults');
const searchCountEl = $('#searchCount');
const indexEl = $('#indexPanel');
const indexTreeEl = $('#indexTree');
const railTrack = $('#railTrack');
const railFill = $('#railFill');
const railThumb = $('#railThumb');
const railValue = $('#railValue');
const liveBtn = $('#btnLive');
const liveLabel = $('#liveLabel');
const edNum = $('#edNum'), edScale = $('#edScale'), edTitle = $('#edTitle'), edLead = $('#edLead'), edCoord = $('#edCoord');
const srLive = $('#srLive'), srSummary = $('#srSummary');

// -------- state --------
let W = 0, H = 0, DPR = 1, CENTER_Y = 0, UP = 365, sFit = 5.3, sMax = 130;
let live = {};
let liveIndex = 0;
let eventLog = [];
let data = buildData(live);
let searchIndex = buildSearchIndex(data);
let dataVersion = 1;
let terrainCache = null;
let indexBuiltVersion = 0;

const cam = { t: -1.2, u: 0, s: 5.3, d: 0 };
const target = { ...cam };
let focus = { needId: null, stageId: null, taskId: null };
let nav = null;
let pendingClearFocus = false;
let inertia = { vx: 0, vy: 0 };
let zoomAnchor = null;
let lastHover = null;
let hover = null;
let hoverPointer = { x: 0, y: 0 };
let scene = { hits: [], artifacts: [], neighborStreams: [], neighborLabelHits: [], taskPoints: {}, stageLayout: [] };
let ticker = { mode: 'auto', msgIdx: 0, eventUntil: 0, eventHtml: '', eventTime: '16:11 SGT' };
let eventPulse = null;
let state = { overlay: null, noteCollapsed: false, selectedArtifact: null, perf: false, drag: null, lastInputKind: '', motion: true };
let ui = { mode: 'day', level: 0, editorialKey: '', noteKey: '' };
let lastFrameStart = 0;
let motionTime = 0;
let fpsEstimate = 60;
const metrics = { frames: [], inputs: [], pending: [], navDurations: [] };

// -------- resize --------
function resize() {
  W = host.clientWidth; H = host.clientHeight; DPR = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  CENTER_Y = H * 0.515;
  UP = (H - 170) * 0.5;
  sMax = 132;
  const wasFit = Math.abs(cam.s - sFit) < 0.02;
  sFit = W / spanRel;
  if (wasFit || !lastFrameStart) { cam.s = sFit; target.s = sFit; }
  target.s = clamp(target.s, sFit, sMax); cam.s = clamp(cam.s, sFit, sMax);
  clampState(target); clampState(cam);
  terrainCache = null;
  needsEditorial = true;
  needsNote = true;
}
let needsEditorial = true, needsNote = true;
listen('resize', resize);

// -------- camera helpers --------
function X(trel) { return W / 2 + (trel - cam.t) * cam.s; }
function Y(u) { return CENTER_Y + (u - cam.u) * UP; }
function Xt(trel, s = cam.s, t = cam.t) { return W / 2 + (trel - t) * s; }
function clampState(st) {
  st.d = clamp(st.d, 0, 3);
  const half = (W / 2) / st.s;
  const lo = t0r + half, hi = t1r - half;
  st.t = lo <= hi ? clamp(st.t, lo, hi) : (t0r + t1r) / 2;
  st.u = clamp(st.u, -1.05, 1.05);
  if (st.d < 0.001 && !nav && !pointer.down) st.u = 0;
}
function snapshot(label) { return { cam: { t: cam.t, u: cam.u, s: cam.s, d: cam.d }, focus: { ...focus }, label, at: performance.now() }; }
function pushHistory(label) {
  history_.push(snapshot(label || 'prev')); if (history_.length > 32) history_.shift();
  fwd_.length = 0;
}
const history_ = [], fwd_ = [];
function cancelNav() { if (nav) { nav = null; pendingClearFocus = false; } }
function startNav(to, dur, label) {
  inertia.vx = inertia.vy = 0; zoomAnchor = null;
  nav = { from: { ...cam }, to: { ...to }, start: performance.now(), dur: dur || 850 };
  target.t = to.t; target.u = to.u; target.s = to.s; target.d = to.d;
  metrics.navDurations.push({ label: label || 'nav', dur: dur || 850, at: performance.now() });
}
function frameOfNeed(need, d = 1) {
  const span = (need.due - need.start) / DAY;
  const s = clamp(W * 0.57 / Math.max(span, 22), sFit * 1.18, 24);
  const shift = uiShift('basin');
  return { t: rel((need.start + need.due) / 2) + shift / s, u: 0, s, d };
}
function frameOfStage(need, stage) {
  const span = (stage.end - stage.start) / DAY;
  const s = clamp(W * 0.57 / Math.max(span, 5), 15, 40);
  const lay = computeScene(2, { need, stageId: stage.id });
  const sl = lay.stageLayout.find((x) => x.st.id === stage.id) || lay.stageLayout[0];
  const shift = uiShift('basin');
  return { t: sl.tMid + shift / s, u: sl.uMid, s, d: 2 };
}
function frameOfTask(need, task) {
  const s = clamp(W / 30, 36, 68);
  const lay = computeScene(3, { need, stageId: task.stageId, taskId: task.id });
  const tp = lay.taskPoints[task.id];
  const shift = uiShift('grain');
  return { t: tp.t + shift / s, u: tp.u, s, d: 3 };
}
function uiShift(kind) {
  // leave room on the right for the floating field-note and depth rail; tighter layouts on 1280-class screens
  if (kind === 'grain') return clamp(W * (W < 1380 ? 0.092 : 0.102), 100, 180);
  return clamp(W * (W < 1380 ? 0.112 : 0.102), 108, 180);
}
function setFocusForNeed(need) { focus.needId = need.id; focus.stageId = need.defaultStageId; focus.taskId = need.defaultTaskId; }
function ensureFocus() {
  if (focus.needId && data.needById[focus.needId]) {
    const n = data.needById[focus.needId];
    if (!focus.stageId || !data.stageById[focus.stageId]) focus.stageId = n.defaultStageId;
    if (!focus.taskId || !data.taskById[focus.taskId]) focus.taskId = n.defaultTaskId;
    return n;
  }
  const n = (data.needs[0] || {id:'',defaultStageId:null,defaultTaskId:null});
  setFocusForNeed(n); return n;
}

// -------- navigation actions --------
function announce(msg) { srLive.textContent = msg; }
function diveToNeed(needId, opts = {}) {
  const need = data.needById[needId]; if (!need) return;
  if (opts.pushHistory !== false) pushHistory('dive-need');
  pendingClearFocus = false;
  setFocusForNeed(need);
  const to = frameOfNeed(need, 1);
  startNav(to, opts.duration || 900, 'dive-need');
  state.selectedArtifact = null;
  announce(`潜入需求流域：${need.title}。${STATUS_CN[need.status]}，已完成 ${need.doneTasks}/${need.totalTasks} 条任务（派生）。`);
  needsEditorial = needsNote = true;
  updateTickerContext();
}
function diveToStage(stageId, opts = {}) {
  const st = data.stageById[stageId]; if (!st) return;
  const need = data.needById[st.needId];
  if (opts.pushHistory !== false) pushHistory('dive-stage');
  pendingClearFocus = false;
  if (!focus.needId || focus.needId !== need.id) { focus.needId = need.id; focus.taskId = need.defaultTaskId; }
  focus.stageId = stageId;
  // make sure focal task belongs to the stage
  const stTasks = st.taskIds.map((id) => data.taskById[id]);
  if (!stTasks.some((t) => t.id === focus.taskId)) {
    const pickT = stTasks.find((t) => t.status === 'active' || t.status === 'blocked') || stTasks.find((t) => t.status === 'paused') || stTasks.find((t) => t.status === 'todo') || stTasks[stTasks.length - 1];
    if (pickT) focus.taskId = pickT.id;
  }
  const to = frameOfStage(need, st);
  startNav(to, opts.duration || 760, 'dive-stage');
  state.selectedArtifact = null;
  announce(`进入阶段台地：${need.short} · ${st.name}，${(st.stateLabel || STAGE_STATUS_CN[st.state])}，进度 ${st.doneTasks}/${st.totalTasks} 已完成。`);
  needsEditorial = needsNote = true;
  updateTickerContext();
}
function diveToTask(taskId, opts = {}) {
  const task = data.taskById[taskId]; if (!task) return;
  const need = data.needById[task.needId]; const st = data.stageById[task.stageId];
  if (opts.pushHistory !== false) pushHistory('dive-task');
  pendingClearFocus = false;
  focus.needId = need.id; focus.stageId = st.id; focus.taskId = task.id;
  const to = frameOfTask(need, task);
  startNav(to, opts.duration || 820, 'dive-task');
  state.selectedArtifact = opts.artifact || null;
  announce(`进入任务颗粒：${task.title}。负责人 ${((PEOPLE_BY_ID[task.ownerId]?.name || "负责人 Unknown") || "负责人 Unknown")}，状态 ${(task.stateLabel || TASK_STATUS_CN[task.status])}，进度 ${task.stateLabel}。`);
  needsEditorial = needsNote = true;
  updateTickerContext();
}
function goSurface(opts = {}) {
  if (!nav && cam.d < 0.01 && target.d < 0.01 && Math.abs(cam.s - sFit) < 0.03 && Math.abs(cam.u) < 0.002) { return; }
  if (opts.pushHistory !== false) pushHistory('surface');
  setFocusForNeed((data.needs[0] || {id:'',defaultStageId:null,defaultTaskId:null})); // ensures morph continuity, cleared on arrival
  focus.needId = (data.needs[0] || {id:'',defaultStageId:null,defaultTaskId:null}).id; focus.stageId = (data.needs[0] || {id:'',defaultStageId:null,defaultTaskId:null}).defaultStageId; focus.taskId = (data.needs[0] || {id:'',defaultStageId:null,defaultTaskId:null}).defaultTaskId;
  pendingClearFocus = true;
  startNav({ t: (t0r + t1r) / 2, u: 0, s: sFit, d: 0 }, 950, 'surface');
  state.selectedArtifact = null;
  announce('上升回到地表天象：全域 22 条需求流。');
  needsEditorial = needsNote = true;
  updateTickerContext();
}
function migrateTo(needId, opts = {}) {
  const need = data.needById[needId]; if (!need) return;
  const prev = focus.needId ? data.needById[focus.needId] : null;
  pushHistory('migrate');
  pendingClearFocus = false;
  if (opts.taskId && data.taskById[opts.taskId]) {
    const task = data.taskById[opts.taskId];
    focus.needId = need.id; focus.stageId = task.stageId; focus.taskId = task.id;
    const to = frameOfTask(need, task);
    startNav(to, opts.duration || 1000, 'migrate-task');
    state.selectedArtifact = null;
    announce(`沿关系迁移：从 ${prev ? prev.short : '地貌'} 到 ${need.short} 的任务「${task.title}」。`);
  } else {
    setFocusForNeed(need);
    const to = frameOfNeed(need, 1);
    startNav(to, opts.duration || 1000, 'migrate-need');
    state.selectedArtifact = null;
    announce(`沿关系迁移：到 ${need.title} 的流域。`);
  }
  needsEditorial = needsNote = true;
  updateTickerContext();
}
function goBack(step = 1) {
  if (!history_.length) return false;
  for (let i = 0; i < step && history_.length; i++) {
    fwd_.push(snapshot('redo'));
    const snap = history_.pop();
    applySnapshot(snap, 'back');
  }
  return true;
}
function goForward() {
  if (!fwd_.length) return false;
  history_.push(snapshot('undo'));
  const snap = fwd_.pop(); applySnapshot(snap, 'forward'); return true;
}
function applySnapshot(snap, why) {
  cancelNav(); inertia.vx = inertia.vy = 0; zoomAnchor = null;
  focus = { ...snap.focus }; pendingClearFocus = false;
  const to = { ...snap.cam }; clampState(to);
  startNav(to, reducedMotion ? 80 : 820, why || 'restore');
  state.selectedArtifact = null;
  announce(why === 'forward' ? '前进一步镜头。' : `返回上一镜头。恢复到深度 ${to.d.toFixed(2)}。`);
  needsEditorial = needsNote = true;
  updateTickerContext();
}
function stepDepth(dir) {
  const cur = nav ? nav.to.d : target.d;
  const nd = clamp(dir > 0 ? Math.ceil(cur + 0.05) : Math.floor(cur - 0.05), 0, 3);
  if (dir < 0 && cur <= 0.05) return;
  if (nd === 0) { goSurface(); return; }
  const need = ensureFocus();
  if (nd === 1) { diveToNeed(need.id); return; }
  if (nd === 2) {
    let st = data.stageById[focus.stageId] || data.stageById[need.defaultStageId];
    if (cur >= 2.5) { // from grain: go to current task's stage
      const t = data.taskById[focus.taskId]; if (t) st = data.stageById[t.stageId];
    }
    diveToStage(st.id); return;
  }
  if (nd === 3) {
    const task = data.taskById[focus.taskId] || data.taskById[need.defaultTaskId];
    if (task) diveToTask(task.id);
  }
}
function railJump(depth) {
  const cur = nav ? nav.to.d : target.d;
  if (depth === 0) { if (cur > 0.05) goSurface(); return; }
  const need = ensureFocus();
  if (depth === 1) { diveToNeed(need.id); return; }
  if (depth === 2) {
    let st = data.stageById[focus.stageId] || data.stageById[need.defaultStageId];
    if (focus.taskId && data.taskById[focus.taskId] && Math.abs(cur - 2) > 0.6 && cur > 2.2) st = data.stageById[data.taskById[focus.taskId].stageId];
    diveToStage(st.id); return;
  }
  if (depth === 3) {
    let task = data.taskById[focus.taskId] || data.taskById[need.defaultTaskId];
    if (task && data.stageById[focus.stageId] && task.stageId !== focus.stageId) task = data.taskById[need.defaultTaskId];
    if (task) diveToTask(task.id);
  }
}

// -------- colours --------
function nightF() { return smooth((cam.d - 0.08) / 0.72); }
function needInk(need, nf) {
  let c = mixArr(BASIN_RGB[need.basin].day, BASIN_RGB[need.basin].night, nf);
  if (need.status === 'paused') c = mixArr(c, nf > 0.5 ? [136, 164, 158] : [124, 138, 130], 0.5);
  if (need.status === 'completed') c = mixArr(c, nf > 0.5 ? [214, 198, 156] : [104, 84, 62], 0.4);
  return c;
}
function stageInk(need, k, nf) {
  let c = needInk(need, nf);
  const gold = pal('gold', nf);
  c = mixArr(c, gold, clamp(0.07 + k * 0.055, 0, 0.34));
  return c;
}
function statusTaskColor(task, accent, nf) {
  if (task.status === 'blocked') return nf > 0.5 ? [255, 128, 98] : [201, 64, 44];
  if (task.status === 'paused') return pal('gold', nf);
  if (task.status === 'done') return mixArr(accent, pal('gold', nf), 0.35);
  if (task.status === 'todo') return pal('soft', nf);
  return accent;
}
function hexOf(c) { return '#' + c.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join(''); }

// -------- macro ribbon geometry --------
function macroLatAt(n, trel) { return n.macroLat + 0.016 * Math.sin(trel * n.freq + n.phase) + 0.0055 * Math.sin(trel * 0.43 + n.phase * 1.7); }
function macroHalfU(n, frac, trel) {
  const env = Math.pow(Math.sin(Math.PI * clamp(frac, 0.0001, 0.9999)), 0.42);
  const base = 0.0105 + 0.0125 * n.pressure;
  const statusMul = n.status === 'active' ? 1 : n.status === 'completed' ? 0.82 : 0.72;
  const breathe = 1 + 0.09 * Math.sin(trel * 2.6 + n.phase);
  return base * statusMul * (0.72 + 0.28 * env) * (0.7 + 0.3 * env) * breathe;
}

// -------- basin scene geometry --------
function computeScene(d, override = null) {
  const needId = override && override.need ? override.need.id : focus.needId;
  const need = needId ? data.needById[needId] : null;
  if (!need) return { valid: false, hits: [], artifacts: [], neighborStreams: [], taskPoints: {}, stageLayout: [] };
  const stageId = override ? override.stageId : focus.stageId;
  const taskId = override ? override.taskId : focus.taskId;
  const needStart = rel(need.start), needDue = rel(need.due);
  const mid = (needStart + needDue) / 2;
  const A = 0.075 * (1 - 0.2 * clamp(d - 1, 0, 2));
  const spineU = (t) => A * Math.sin((t - mid) * TAU / 38 + need.phase) + 0.017 * Math.sin((t - mid) * TAU / 17 + need.phase * 2.1);
  const g1 = smooth(clamp((d - 0.08) / 0.92, 0, 1));
  const growDeep = clamp(d - 1, 0, 2);
  const stageOffset = lerp(0.012, 0.212, g1) + 0.045 * growDeep;
  const stageRu = lerp(0.026, 0.168, g1) + 0.034 * growDeep;
  const stages = need.stageIds.map((id) => data.stageById[id]);
  const stageLayout = stages.map((st, k) => {
    const side = (k % 2 === 0) ? -1 : 1;
    const tS = rel(st.start), tE = rel(st.end); const tMid = (tS + tE) / 2; const tSpan = tE - tS;
    const uMid = spineU(tMid) + side * stageOffset;
    return { st, k, side, tMid, tSpan, tStart: tS, tEnd: tE, uMid, ru: stageRu, rtDays: Math.max(3.2, tSpan * 0.5), phase: need.phase + k * 1.3 };
  });
  const tasks = need.taskIds.map((id) => data.taskById[id]);
  const stageTaskCounts = {}; for (const t of tasks) stageTaskCounts[t.stageId] = (stageTaskCounts[t.stageId] || 0) + 1;
  const taskPoints = {};
  for (const task of tasks) {
    const sl = stageLayout[task.stageIndex];
    if (!sl) continue;
    const n = stageTaskCounts[task.stageId] || 1;
    const f = (task.localIndex + 0.55) / (n + 0.15);
    const grow = smooth(clamp((d - 0.35) / 0.65, 0, 1));
    const delta = lerp(0.02, 0.072 + 0.225 * f, grow) + 0.16 * growDeep * f;
    const t = rel((task.start + task.end) / 2);
    const u = spineU(t) + sl.side * delta;
    const leadDays = Math.max(1.1, Math.min(5, ((task.end - task.start) / DAY) * 0.48));
    const tLead = t - leadDays;
    const uLead = spineU(tLead);
    taskPoints[task.id] = { task, sl, t, u, uLead, tLead, f, side: sl.side, delta };
  }
  // linked neighbours as tributary streams
  const nbrsRaw = data.neighbors[need.id] || [];
  const linkedIds = new Set(nbrsRaw.map((n) => n.needId));
  const linked = nbrsRaw.map((n) => data.needById[n.needId]).filter(Boolean);
  const others = data.needs.filter((n) => n.id !== need.id && !linkedIds.has(n.id));
  const neighbors = [];
  linked.forEach((n, i) => {
    const sign = i % 2 === 0 ? -1 : 1; const level = Math.floor(i / 2);
    const baseU = sign * (0.475 + 0.075 * level + (level > 2 ? 0.03 * (level - 2) : 0));
    neighbors.push({ need: n, baseU, linked: true, idx: i, sign });
  });
  others.forEach((n, i) => {
    // place faint context streams between / outside linked ones
    const sign = i % 2 === 0 ? -1 : 1; const level = (i % 5);
    const baseU = sign * (0.58 + 0.085 * level + (level >= 3 ? 0.04 * (level - 2) : 0));
    if (neighbors.filter((x) => x.linked && x.sign === sign).some((x) => Math.abs(x.baseU - baseU) < 0.032)) return;
    neighbors.push({ need: n, baseU: clamp(baseU, -0.97, 0.97), linked: false, idx: i, sign });
  });
  for (const nb of neighbors) {
    const n = nb.need; const ts = rel(n.start), te = rel(n.due); const m = (ts + te) / 2; const amp = nb.linked ? 0.016 : 0.009;
    nb.tStart = ts; nb.tEnd = te; nb.spineAt = (t) => nb.baseU + amp * Math.sin((t - m) * TAU / 46 + n.phase) + 0.5 * amp * Math.sin((t - m) * TAU / 23 + n.phase * 1.4);
  }
  return {
    valid: true, need, needId: need.id, stageId, taskId, d, spineU, stages, stageLayout, tasks, taskPoints, neighbors, stageOffset, stageRu, A,
    stageOffsetAt: stageOffset, sPhase: need.phase
  };
}
function stageBlobPoints(sl, d, scale = 1) {
  const pts = [];
  const N = 44;
  for (let i = 0; i <= N; i++) {
    const th = (i / N) * TAU;
    const rx = sl.rtDays * (1 + 0.10 * Math.sin(3 * th + sl.phase) + 0.05 * Math.sin(5 * th + sl.phase * 1.7)) * scale;
    const ry = sl.ru * (1 + 0.09 * Math.sin(2 * th + sl.phase * 1.3) + 0.045 * Math.sin(4 * th + sl.phase)) * scale;
    pts.push({ t: sl.tMid + rx * Math.cos(th), u: sl.uMid + ry * Math.sin(th) });
  }
  return pts;
}

// -------- terrain generation --------
function buildTerrainCache() {
  const nx = 92, ny = 56, latMax = 0.92;
  const field = new Float32Array(nx * ny); let maxV = 0.0001;
  const active = data.needs.filter((n) => n.status === 'active');
  const paused = data.needs.filter((n) => n.status === 'paused');
  for (let iy = 0; iy < ny; iy++) {
    const lat = -latMax + (iy / (ny - 1)) * 2 * latMax;
    for (let ix = 0; ix < nx; ix++) {
      const t = t0r + (ix / (nx - 1)) * spanRel; let val = 0;
      for (const b of BASINS) {
        const sig = 0.125 + 0.028 * Math.sin(t * 0.27 + b.center * 3.1);
        val += 0.10 * Math.exp(-Math.pow((lat - b.center) / sig, 2)) * (0.72 + 0.28 * Math.sin(t * 0.19 + b.center * 4.3));
      }
      for (const n of active) {
        const ts = rel(n.start), te = rel(n.due);
        if (t < ts - 3 || t > te + 3) continue;
        const tc = clamp(t, ts, te); const y = macroLatAt(n, tc);
        const sig = 0.052 + 0.028 * n.pressure;
        const du = (lat - y) / sig;
        const untilDue = Math.max(0, te - tc);
        const urgency = n.pressure * (0.52 + 0.58 * Math.exp(-untilDue / 15)) * (1 - 0.42 * clamp(n.progress - 0.35, 0, 0.6));
        const edge = smooth(clamp((t - (ts - 3)) / 5, 0, 1)) * smooth(clamp(((te + 3) - t) / 5, 0, 1));
        val += urgency * 0.58 * Math.exp(-0.5 * du * du) * edge;
      }
      for (const n of paused) {
        const ts = rel(n.start), te = rel(n.due);
        if (t < ts || t > te) continue;
        const y = macroLatAt(n, t); const du = (lat - y) / 0.07;
        val += 0.09 * Math.exp(-0.5 * du * du);
      }
      val += 0.028 * Math.sin(t * 0.23 + lat * 6.8) + 0.017 * Math.sin(t * 0.61 - lat * 11.2 + 1.3) + 0.012 * Math.sin(t * 1.07 + lat * 17);
      val = Math.max(0, val); field[iy * nx + ix] = val; if (val > maxV) maxV = val;
    }
  }
  const norm = new Float32Array(field.length); for (let i = 0; i < field.length; i++) norm[i] = field[i] / maxV;
  // contour levels
  const levels = [];
  const LV = [0.16, 0.25, 0.34, 0.44, 0.54, 0.64, 0.74, 0.84, 0.92];
  for (let li = 0; li < LV.length; li++) {
    const level = LV[li]; const segs = [];
    const sample = (ix, iy) => norm[iy * nx + ix];
    for (let iy = 0; iy < ny - 1; iy++) for (let ix = 0; ix < nx - 1; ix++) {
      const v00 = sample(ix, iy), v10 = sample(ix + 1, iy), v11 = sample(ix + 1, iy + 1), v01 = sample(ix, iy + 1);
      const idx = (v00 > level ? 1 : 0) | (v10 > level ? 2 : 0) | (v11 > level ? 4 : 0) | (v01 > level ? 8 : 0);
      if (idx === 0 || idx === 15) continue;
      const gx = ix / (nx - 1), gy = iy / (ny - 1), dx = 1 / (nx - 1), dy = 1 / (ny - 1);
      const T = () => { const f = (level - v00) / (v10 - v00 + 1e-12); return [gx + f * dx, gy]; };
      const R = () => { const f = (level - v10) / (v11 - v10 + 1e-12); return [gx + dx, gy + f * dy]; };
      const B = () => { const f = (level - v01) / (v11 - v01 + 1e-12); return [gx + f * dx, gy + dy]; };
      const Lf = () => { const f = (level - v00) / (v01 - v00 + 1e-12); return [gx, gy + f * dy]; };
      const add = (a, b) => { segs.push(a[0], a[1], b[0], b[1]); };
      switch (idx) {
        case 1: add(Lf(), T()); break; case 2: add(T(), R()); break; case 3: add(Lf(), R()); break; case 4: add(R(), B()); break;
        case 5: add(Lf(), T()); add(R(), B()); break; case 6: add(T(), B()); break; case 7: add(Lf(), B()); break;
        case 8: add(B(), Lf()); break; case 9: add(T(), B()); break; case 10: add(T(), R()); add(B(), Lf()); break;
        case 11: add(R(), B()); break; case 12: add(Lf(), R()); break; case 13: add(T(), R()); break; case 14: add(Lf(), T()); break;
      }
    }
    levels.push({ v: level, segs: new Float32Array(segs), weight: li % 2 === 0 ? 1.15 : 0.8, alpha: 0.12 + 0.2 * (li / (LV.length - 1)) });
  }
  // heat wash
  const hw = 432, hh = 264; const hc = document.createElement('canvas'); hc.width = hw; hc.height = hh;
  const hctx = hc.getContext('2d'); const img = hctx.createImageData(hw, hh); const px = img.data;
  for (let j = 0; j < hh; j++) for (let i = 0; i < hw; i++) {
    const fx = (i / (hw - 1)) * (nx - 1), fy = (j / (hh - 1)) * (ny - 1);
    const ix = Math.min(nx - 2, Math.floor(fx)), iy = Math.min(ny - 2, Math.floor(fy)); const ax = fx - ix, ay = fy - iy;
    const v = (norm[iy * nx + ix] * (1 - ax) + norm[iy * nx + ix + 1] * ax) * (1 - ay) + (norm[(iy + 1) * nx + ix] * (1 - ax) + norm[(iy + 1) * nx + ix + 1] * ax) * ay;
    const k = (j * hw + i) * 4;
    if (v < 0.3) { px[k] = 52; px[k + 1] = 132; px[k + 2] = 122; px[k + 3] = Math.round(smooth(v / 0.3) * 34); }
    else { const u = smooth((v - 0.3) / 0.7); px[k] = lerp(247, 224, u); px[k + 1] = lerp(186, 86, u); px[k + 2] = lerp(94, 48, u); px[k + 3] = Math.round((0.16 + 0.24 * u) * 255 * clamp((v - 0.16) / 0.3, 0, 1)); }
  }
  hctx.putImageData(img, 0, 0);
  terrainCache = { version: dataVersion, levels, heat: hc, nx, ny, latMax, maxV };
  return terrainCache;
}

// -------- drawing: background / ambience --------
const motes = Array.from({ length: 44 }, (_, i) => { const r = Math.sin(i * 127.1 + 3.7) * 43758.5453; const rr = r - Math.floor(r); const r2 = Math.sin(i * 311.7 + 1.1) * 12543.12; const r3 = r2 - Math.floor(r2); return { x: rr, y: r3, sp: 0.25 + 0.55 * (r3), ph: rr * TAU, size: 0.9 + 2.4 * r3 * r3 }; });
function drawBackground(nf, now) {
  const top = pal('top', nf), mid = pal('mid', nf), bot = pal('bot', nf);
  const g = ctx.createLinearGradient(0, 0, W * 0.25, H);
  g.addColorStop(0, rgb(top)); g.addColorStop(0.48, rgb(mid)); g.addColorStop(1, rgb(bot));
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const day = 1 - nf;
  if (day > 0.01) {
    const sunX = X(0), sunY = CENTER_Y - UP * 0.10;
    const R = Math.min(W, H) * 0.58;
    let gr = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, R);
    gr.addColorStop(0, `rgba(255,238,190,${0.9 * day})`); gr.addColorStop(0.2, `rgba(255,208,132,${0.66 * day})`); gr.addColorStop(0.46, `rgba(250,164,96,${0.3 * day})`); gr.addColorStop(1, 'rgba(250,164,96,0)');
    ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
    const dr = Math.min(W, H) * 0.37;
    let disc = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, dr);
    disc.addColorStop(0, `rgba(255,233,167,${0.95 * day})`); disc.addColorStop(0.42, `rgba(255,186,100,${0.62 * day})`); disc.addColorStop(0.76, `rgba(245,138,79,${0.24 * day})`); disc.addColorStop(1, 'rgba(245,138,79,0)');
    ctx.fillStyle = disc; ctx.beginPath(); ctx.arc(sunX, sunY, dr, 0, TAU); ctx.fill();
    // engraved sun rings, very slow
    ctx.save(); ctx.translate(sunX, sunY); ctx.globalAlpha = day * 0.42;
    for (let k = 0; k < 3; k++) {
      const rr = dr * (0.54 + k * 0.115); ctx.strokeStyle = `rgba(255,244,210,${0.5 - k * 0.1})`; ctx.lineWidth = 1;
      ctx.setLineDash([k === 1 ? 2 : 14, k === 1 ? 7 : 9]); ctx.lineDashOffset = motionTime * (k % 2 ? 2 : -1.4) * 4;
      ctx.beginPath(); ctx.arc(0, 0, rr, 0, TAU); ctx.stroke();
    }
    ctx.restore();
    // bottom warm haze
    const hz = ctx.createLinearGradient(0, H * 0.55, 0, H);
    hz.addColorStop(0, 'rgba(226,150,86,0)'); hz.addColorStop(1, `rgba(203,126,76,${0.28 * day})`);
    ctx.fillStyle = hz; ctx.fillRect(0, H * 0.55, W, H * 0.45);
  }
  if (nf > 0.01) {
    let ng = ctx.createRadialGradient(W * 0.52, CENTER_Y + UP * 0.1, 0, W * 0.52, CENTER_Y, Math.max(W, H) * 0.72);
    ng.addColorStop(0, `rgba(34,110,102,${0.4 * nf})`); ng.addColorStop(0.5, `rgba(14,58,59,${0.28 * nf})`); ng.addColorStop(1, 'rgba(3,14,17,0)');
    ctx.fillStyle = ng; ctx.fillRect(0, 0, W, H);
    let eg = ctx.createRadialGradient(W * 0.63, H * 0.95, 0, W * 0.63, H * 0.95, Math.max(W, H) * 0.58);
    eg.addColorStop(0, `rgba(255,148,84,${0.11 * nf})`); eg.addColorStop(1, 'rgba(255,148,84,0)');
    ctx.fillStyle = eg; ctx.fillRect(0, 0, W, H);
    let vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.36, W / 2, H / 2, Math.max(W, H) * 0.8);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, `rgba(0,8,10,${0.56 * nf})`);
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    // subtle lacquer horizontal strata shimmer
    ctx.save(); ctx.globalAlpha = nf * 0.055; ctx.strokeStyle = '#D4B57C'; ctx.lineWidth = 1;
    for (let i = 0; i < 7; i++) {
      ctx.beginPath(); const yy = H * (0.18 + i * 0.115);
      for (let x = -20; x <= W + 20; x += 28) { const py = yy + Math.sin(x * 0.006 + motionTime * 0.16 + i * 1.3) * 16 + Math.sin(x * 0.013 - motionTime * 0.11 + i) * 6; if (x === -20) ctx.moveTo(x, py); else ctx.lineTo(x, py); }
      ctx.stroke();
    }
    ctx.restore();
  }
}
function drawMotes(nf, now) {
  if (reducedMotion) return;
  ctx.save();
  for (const m of motes) {
    const drift = ((m.x + (motionTime * m.sp * 0.012)) % 1.08) - 0.04;
    const x = drift * W + Math.sin(motionTime * 0.3 + m.ph) * 26;
    const y = m.y * H + Math.cos(motionTime * 0.21 + m.ph) * 18 - 20;
    const tw = 0.45 + 0.55 * Math.sin(motionTime * (0.5 + m.sp) + m.ph);
    if (nf < 0.99) { ctx.fillStyle = `rgba(255,244,214,${(0.18 + 0.28 * tw) * (1 - nf)})`; ctx.beginPath(); ctx.arc(x, y, m.size * 0.8, 0, TAU); ctx.fill(); }
    if (nf > 0.01) {
      const rg = ctx.createRadialGradient(x, y, 0, x, y, m.size * 5);
      rg.addColorStop(0, `rgba(255,214,146,${0.34 * tw * nf})`); rg.addColorStop(1, 'rgba(255,214,146,0)');
      ctx.fillStyle = rg; ctx.fillRect(x - m.size * 5, y - m.size * 5, m.size * 10, m.size * 10);
    }
  }
  ctx.restore();
}

// -------- drawing: macro terrain --------
function drawMacroTerrain(nf, alpha, d) {
  if (alpha <= 0.01 || d > 0.995) return;
  const tc = terrainCache && terrainCache.version === dataVersion ? terrainCache : buildTerrainCache();
  const xL = X(t0r), yT = Y(tc.latMax), wpx = spanRel * cam.s, hpx = 2 * tc.latMax * UP;
  ctx.save();
  ctx.globalAlpha = alpha * (1 - nf) * 1.06;
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(tc.heat, xL, yT, wpx, hpx);
  ctx.restore();
  // contour lines
  ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  for (const lv of tc.levels) {
    const s = lv.segs; if (!s.length) continue;
    ctx.beginPath();
    for (let i = 0; i < s.length; i += 4) {
      const x1 = xL + s[i] * wpx, y1 = yT + s[i + 1] * hpx, x2 = xL + s[i + 2] * wpx, y2 = yT + s[i + 3] * hpx;
      ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
    }
    const c = pal('ink', nf);
    ctx.strokeStyle = rgba(c, lv.alpha * alpha * (0.72 + 0.25 * nf) * 1.55);
    ctx.lineWidth = lv.weight * 1.08;
    ctx.stroke();
  }
  ctx.restore();
}

// -------- drawing: macro ribbons --------
function ribbonGradient(nf, need, c, x0, x1, alpha, nowFrac, tphase) {
  const g = ctx.createLinearGradient(x0, 0, x1, 0);
  if (nf < 0.5) {
    const dayA = alpha * (need.status === 'active' ? 0.9 : need.status === 'completed' ? 0.7 : 0.58);
    g.addColorStop(0, rgba(c, dayA * 0.72)); g.addColorStop(clamp(nowFrac * 0.8, 0.01, 0.95), rgba(c, dayA)); g.addColorStop(1, rgba(mixArr(c, [255, 208, 128], 0.22), dayA * 0.78));
  } else {
    const nightA = alpha * (need.status === 'active' ? 1 : need.status === 'completed' ? 0.8 : 0.58);
    g.addColorStop(0, rgba(mixArr(c, [255, 240, 212], 0.12), nightA * 0.6)); g.addColorStop(clamp(nowFrac * 0.85, 0.01, 0.95), rgba(mixArr(c, [255, 232, 190], 0.18), nightA)); g.addColorStop(1, rgba(mixArr(c, [8, 33, 34], 0.25), nightA * 0.46));
  }
  return g;
}
function drawRibbonShape(pts, halfs, fillStyle, strokeStyle, lineWidth = 1) {
  const n = pts.length; if (n < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y - halfs[0]);
  for (let i = 1; i < n; i++) ctx.lineTo(pts[i].x, pts[i].y - halfs[i]);
  for (let i = n - 1; i >= 0; i--) ctx.lineTo(pts[i].x, pts[i].y + halfs[i]);
  ctx.closePath();
  if (fillStyle) { ctx.fillStyle = fillStyle; ctx.fill(); }
  if (strokeStyle) { ctx.strokeStyle = strokeStyle; ctx.lineWidth = lineWidth; ctx.stroke(); }
}
function drawMacroRibbon(need, nf, alpha, d, now) {
  const ts = rel(need.start), te = rel(need.due); if (te <= ts) return;
  const N = 56; const pts = [], halfs = [], fracs = [];
  const hovered = hover && hover.kind === 'need' && hover.id === need.id;
  for (let i = 0; i <= N; i++) {
    const frac = i / N; const t = lerp(ts, te, frac);
    const x = X(t), y = Y(macroLatAt(need, t));
    const hwU = macroHalfU(need, frac, t) * (hovered ? 1.24 : 1);
    pts.push({ x, y }); halfs.push(hwU * UP); fracs.push(frac);
  }
  const x0 = X(ts), x1 = X(te); if (x1 < -120 || x0 > W + 120) return;
  const c = needInk(need, nf);
  const nowFrac = clamp((0 - ts) / (te - ts), 0.001, 0.999);
  const zoomFactor = cam.s / sFit; const braid = smooth((zoomFactor - 1.18) / 1.9);
  const paused = need.status === 'paused'; const completed = need.status === 'completed'; const active = need.status === 'active';
  ctx.save();
  ctx.globalAlpha = alpha;
  if (nf > 0.35) {
    // soft additive underglow along centreline
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i <= N; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.strokeStyle = rgba(c, 0.10 * nf * (active ? 1 : 0.6)); ctx.lineWidth = Math.max(12, halfs[Math.floor(N / 2)] * 4.2); ctx.lineCap = 'round'; ctx.stroke();
    ctx.restore();
  }
  const fillAlpha = active ? 1 : completed ? 0.86 : 0.72;
  const grad = ribbonGradient(nf, need, c, x0, x1, fillAlpha, nowFrac, now);
  const edgeCol = nf > 0.5 ? mixArr(c, [255, 246, 225], 0.5) : mixArr(c, [255, 247, 226], 0.3);
  ctx.fillStyle = grad; ctx.strokeStyle = rgba(edgeCol, nf > 0.5 ? 0.24 : 0.34); ctx.lineWidth = 1;
  drawRibbonShape(pts, halfs, grad, rgba(edgeCol, nf > 0.5 ? 0.22 : 0.32), 1);
  if (paused) {
    ctx.setLineDash([2, 5]); ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y - halfs[0] + 1);
    for (let i = 1; i <= N; i++) ctx.lineTo(pts[i].x, pts[i].y - halfs[i] + 1);
    ctx.strokeStyle = rgba(mixArr(c, [255, 240, 210], 0.3), 0.75); ctx.lineWidth = 1; ctx.stroke(); ctx.setLineDash([]);
  }
  // centre highlight and flow
  ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); for (let i = 1; i <= N; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.strokeStyle = rgba(mixArr(c, [255, 248, 228], nf > 0.5 ? 0.62 : 0.42), 0.46); ctx.lineWidth = Math.max(0.8, halfs[Math.floor(N / 2)] * 0.16); ctx.lineCap = 'round'; ctx.stroke();
  if (!reducedMotion && !paused) {
    const dash = completed ? 2 : 5, gap = completed ? 13 : 18; const speed = completed ? 4 : active ? 30 + need.pressure * 24 : 8;
    ctx.setLineDash([dash, gap]); const span = dash + gap;
    ctx.lineDashOffset = -((motionTime * speed + need.phase * 23) % span);
    ctx.strokeStyle = rgba(nf > 0.5 ? [255, 243, 214] : [255, 249, 232], completed ? 0.36 : 0.62); ctx.lineWidth = completed ? 1.1 : 1.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); for (let i = 1; i <= N; i++) ctx.lineTo(pts[i].x, pts[i].y); ctx.stroke(); ctx.setLineDash([]);
  }
  // ghost old channels
  for (const gh of need.ghosts) {
    const tg = rel(gh.due); if (gh.due === need.due) continue;
    const tA = Math.min(tg, te), tB = Math.max(tg, te); const M = 16;
    const gpts = [], ghs = []; for (let i = 0; i <= M; i++) { const t = lerp(tA, tB, i / M); const frac = clamp((t - ts) / (te - ts), 0.02, 0.98); const hwU = macroHalfU(need, clamp(frac, 0.05, 0.95), t) * 0.82; gpts.push({ x: X(t), y: Y(macroLatAt(need, t)) }); ghs.push(hwU * UP); }
    const ghostCol = gh.kind === 'live' ? (nf > 0.5 ? [255, 196, 112] : [206, 74, 38]) : (nf > 0.5 ? [255, 208, 140] : [190, 83, 49]);
    ctx.save(); ctx.fillStyle = rgba(ghostCol, 0.075); drawRibbonShape(gpts, ghs, rgba(ghostCol, 0.075), null); ctx.restore();
    ctx.save(); ctx.setLineDash([2.5, 5.5]); ctx.lineDashOffset = -((motionTime * 14) % 8);
    for (const sgn of [-1, 1]) {
      ctx.beginPath(); for (let i = 0; i <= M; i++) { const x = gpts[i].x, y = gpts[i].y + sgn * ghs[i]; if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
      ctx.strokeStyle = rgba(ghostCol, 0.82); ctx.lineWidth = 1.35; ctx.stroke();
    }
    ctx.setLineDash([]);
    // end caps & old mouth marker
    const oldIdx = gh.due < need.due ? 0 : M; const ox = gpts[oldIdx].x, oy = gpts[oldIdx].y;
    ctx.beginPath(); ctx.arc(ox, oy, ghs[oldIdx] + 2, 0, TAU); ctx.strokeStyle = rgba(ghostCol, 0.82); ctx.lineWidth = 1.2; ctx.setLineDash([3, 4]); ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(ox, oy, 2.5, 0, TAU); ctx.fillStyle = rgba(ghostCol, 0.95); ctx.fill();
    ctx.restore();
    // ghost label
    const la = alpha * (1 - smooth((d - 0.15) / 0.3));
    if (la > 0.02 && hovered && gh === need.ghosts[0]) {
      ctx.save(); ctx.globalAlpha = la; ctx.font = '600 10.5px "Noto Sans SC", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      const lab = `最初计划 ${fmtMD(gh.due)} · 已改期 ${need.ghosts.length} 次`;
      const yy = oy + Math.min(30, ghs[oldIdx] + 9);
      ctx.lineWidth = 3.4; ctx.strokeStyle = rgba(pal('paper', nf), 0.85); ctx.strokeText(lab, ox, yy);
      ctx.fillStyle = rgba(ghostCol, 0.95); ctx.fillText(lab, ox, yy);
      ctx.restore();
    }
  }
  // braided stage strands (time-zoom semantic layer)
  if (braid > 0.015) {
    const stages = need.stageIds.map((id) => data.stageById[id]);
    const stagesInView = stages.filter((st) => X(rel(st.end)) > -60 && X(rel(st.start)) < W + 60);
    for (const st of stages) {
      const k = st.index; const ts2 = Math.max(ts, rel(st.start)), te2 = Math.min(te, rel(st.end)); if (te2 <= ts2) continue;
      if (X(te2) < -40 || X(ts2) > W + 40) continue;
      const off = ((k % 2) ? 1 : -1) * (0.011 + 0.008 * (k % 3) / 2) * braid + (k - 2) * 0.003 * braid;
      const sc = stageInk(need, k, nf);
      const M = 26; ctx.beginPath();
      for (let i = 0; i <= M; i++) { const t = lerp(ts2, te2, i / M); const x = X(t), y = Y(macroLatAt(need, t) + off * (0.65 + 0.35 * Math.sin(Math.PI * i / M))); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
      const stActive = st.state === 'active' || st.state === 'paused';
      const stDone = st.state === 'done';
      ctx.save();
      if (nf > 0.4 && stActive) { ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = rgba(sc, 0.12 * braid); ctx.lineWidth = 7 * braid + 4; ctx.lineCap = 'round'; ctx.stroke(); ctx.globalCompositeOperation = 'source-over'; }
      ctx.strokeStyle = rgba(nf > 0.5 ? mixArr(sc, [255, 244, 220], stDone ? 0.12 : 0.3) : sc, st.state === 'planned' ? 0.42 : 0.82); ctx.lineWidth = lerp(1.0, 2.2 + 0.5 * (need.pressure), braid) * (stActive ? 1.18 : 0.86); ctx.lineCap = 'round';
      if (st.state === 'planned') ctx.setLineDash([3, 4]);
      ctx.stroke(); ctx.restore();
      // stage label at high time zoom
      const stageLabelA = smooth((braid - 0.52) / 0.35) * alpha * (1 - smooth((d - 0.15) / 0.3));
      const xm = X((ts2 + te2) / 2), widthPx = (te2 - ts2) * cam.s;
      if (stageLabelA > 0.02 && xm > 30 && xm < W - 130 && widthPx > 34) {
        const ymid = Y(macroLatAt(need, (ts2 + te2) / 2) + off);
        ctx.save(); ctx.globalAlpha = stageLabelA; ctx.font = '700 10.5px "Noto Sans SC", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
        ctx.lineWidth = 3.2; ctx.strokeStyle = rgba(pal('paper', nf), 0.9); ctx.strokeText(st.name, xm, ymid - 7 - braid * 3);
        ctx.fillStyle = rgba(nf > 0.5 ? mixArr(sc, [255, 248, 228], 0.38) : mixArr(sc, [22, 49, 46], 0.35), 0.95); ctx.fillText(st.name, xm, ymid - 7 - braid * 3);
        ctx.restore();
      }
      // task buds at higher zoom
      const budA = smooth((braid - 0.68) / 0.3) * alpha * (1 - smooth((d - 0.1) / 0.25));
      if (budA > 0.02 && widthPx > 60) {
        for (const tid of st.taskIds) {
          const task = data.taskById[tid]; const tm = rel((task.start + task.end) / 2); const bx = X(tm); if (bx < -10 || bx > W + 10) continue;
          const by = Y(macroLatAt(need, tm) + off + (task.localIndex % 2 ? 1 : -1) * 0.010 * braid);
          const col = statusTaskColor(task, sc, nf);
          ctx.save(); ctx.globalAlpha = budA * (task.status === 'todo' ? 0.6 : 1);
          ctx.beginPath(); ctx.arc(bx, by, task.status === 'todo' ? 1.9 : 2.5 + (task.status === 'active' || task.status === 'blocked' ? 0.8 : 0), 0, TAU);
          ctx.fillStyle = task.status === 'todo' ? rgba(col, 0.28) : rgba(nf > 0.5 ? mixArr(col, [255, 244, 214], 0.25) : col, 0.95); ctx.fill();
          if (task.status === 'blocked') { ctx.strokeStyle = rgba(col, 0.95); ctx.lineWidth = 1; ctx.stroke(); }
          ctx.restore();
        }
      }
    }
  }
  ctx.restore();
}
const macroSafeLeft = () => 38 + Math.min(334, W * 0.27) + 24;
function macroTickerObstacle(x, y, w, h) { const tw = Math.min(432, Math.max(318, W * 0.305)); const tx = W - 96 - tw; const ty = H - 74 - 112; return x + w > tx - 10 && y + h > ty && y < H - 54; }
function drawMacroRibbons(nf, d, now) {
  const fadeAll = 1 - smooth((d - 0.52) / 0.46); if (fadeAll <= 0.01) return;
  ctx.save(); ctx.beginPath(); ctx.rect(macroSafeLeft(), 0, Math.max(0, W - macroSafeLeft() - 6), H); ctx.clip();
  for (const need of data.needs) {
    const isF = need.id === focus.needId;
    const a = isF ? fadeAll * (1 - smooth(d / 0.72)) : fadeAll;
    if (a > 0.01) drawMacroRibbon(need, nf, a, d, now);
  }
  ctx.restore();
}

// -------- drawing: macro labels / stamps / hover relations / now meridian --------
function roundRectPath(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); }
function drawMacroLabels(nf, d) {
  const la = 1 - smooth((d - 0.1) / 0.28); if (la <= 0.01) return;
  // basin stamps at the left edge
  const sa = (1 - smooth(d / 0.3)) * la;
  if (sa > 0.02) {
    const stampTop = H < 760 ? 366 : 382; const stampGap = Math.max(42, Math.min(62, (H - 145 - stampTop) / Math.max(1, BASINS.length - 1)));
    for (let bi = 0; bi < BASINS.length; bi++) {
      const b = BASINS[bi];
      const ns = data.needs.filter((n) => n.basin === b.id);
      const by = stampTop + bi * stampGap; const bx = 24;
      if (by > H - 132) continue;
      const c = mixArr(BASIN_RGB[b.id].day, BASIN_RGB[b.id].night, nf);
      ctx.save(); ctx.globalAlpha = sa;
      ctx.font = '700 13px "Noto Sans SC", sans-serif'; const nm = b.name; const tw = ctx.measureText(nm).width;
      const totalW = 28 + tw + 9 + 66; roundRectPath(bx, by - 14, totalW, 28, 14);
      ctx.fillStyle = rgba(pal('paper', nf), nf > 0.5 ? 0.56 : 0.72); ctx.fill(); ctx.strokeStyle = rgba(pal('ink', nf), 0.12); ctx.lineWidth = 1; ctx.stroke();
      ctx.beginPath(); ctx.arc(bx + 14, by, 10, 0, TAU); ctx.fillStyle = rgba(nf > 0.5 ? mixArr(c, [255, 244, 220], 0.1) : c, 0.95); ctx.fill();
      ctx.fillStyle = '#FFF6E8'; ctx.font = '800 12px "Noto Serif SC", serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(b.glyph, bx + 14, by + 0.5);
      ctx.textAlign = 'left'; ctx.font = '700 13px "Noto Sans SC", sans-serif'; ctx.fillStyle = rgba(pal('ink', nf), 0.94); ctx.fillText(nm, bx + 30, by + 0.5);
      ctx.font = '600 8.5px Bahnschrift, sans-serif'; ctx.fillStyle = rgba(pal('soft', nf), 0.82); ctx.fillText(`${String(ns.length).padStart(2, '0')} 流`, bx + 30 + tw + 7, by + 1);
      ctx.restore();
    }
  }
  if (la <= 0.01) return;
  // Need labels with simple collision avoidance
  const zoomFactor = cam.s / sFit;
  const needs = [...data.needs].filter((n) => { const x0 = X(rel(n.start)), x1 = X(rel(n.due)); return x1 > -20 && x0 < W + 20; });
  needs.sort((a, b) => {
    const ha = (hover && hover.kind === 'need' && hover.id === a.id) ? 1 : 0, hb = (hover && hover.kind === 'need' && hover.id === b.id) ? 1 : 0;
    return hb - ha || (b.status === 'active') - (a.status === 'active') || b.pressure - a.pressure;
  });
  const placed = [];
  const overlap = (a, b) => !(a.x + a.w < b.x || b.x + b.w < a.x || a.y + a.h < b.y || b.y + b.h < a.y);
  const anchors = [0.34, 0.24, 0.46, 0.56, 0.66, 0.14];
  for (const need of needs) {
    const hovered = hover && hover.kind === 'need' && hover.id === need.id;
    const ts = rel(need.start), te = rel(need.due);
    const c = needInk(need, nf);
    ctx.font = '700 12px "Noto Sans SC", sans-serif';
    const title = need.short; const tw = ctx.measureText(title).width;
    const showMeta = zoomFactor > 1.45 || hovered;
    const meta = showMeta ? ` · ${fmtMD(need.due)}` : '';
    ctx.font = '600 10px Consolas, monospace'; const mw = showMeta ? ctx.measureText(meta).width : 0;
    const w = 11 + tw + mw + 9; const h = 22;
    let chosen = null;
    for (const a of anchors) {
      const t = lerp(ts, te, a); const x = X(t), y = Y(macroLatAt(need, t)) - h - 7;
      if (x < macroSafeLeft() + 10 || x + w > W - 26 || y < 88 || y > H - 112) continue;
      // fade near screen edges
      const rect = { x, y, w, h };
      if (!hovered && macroTickerObstacle(x, y, w, h)) continue;
      if (!hovered && placed.some((p) => overlap(p, rect))) continue;
      chosen = rect; break;
    }
    if (!chosen) continue;
    placed.push(chosen);
    const alphaL = la * (need.status === 'paused' ? 0.86 : 1) * (hovered ? 1 : 1);
    ctx.save(); ctx.globalAlpha = alphaL;
    if (hovered) { ctx.shadowColor = rgba(c, 0.55); ctx.shadowBlur = 18; }
    roundRectPath(chosen.x, chosen.y, w, h, 7);
    ctx.fillStyle = rgba(pal('paper', nf), nf > 0.5 ? 0.78 : (hovered ? 0.92 : 0.76)); ctx.fill();
    ctx.shadowBlur = 0; ctx.strokeStyle = hovered ? rgba(c, 0.9) : rgba(pal('ink', nf), nf > 0.5 ? 0.18 : 0.14); ctx.lineWidth = hovered ? 1.3 : 1; ctx.stroke();
    // colored status tick
    if (need.status === 'paused') { ctx.beginPath(); ctx.arc(chosen.x + 9.5, chosen.y + 11, 3.1, 0, TAU); ctx.strokeStyle = rgba(c, 0.9); ctx.lineWidth = 1.4; ctx.stroke(); }
    else if (need.status === 'completed') { ctx.beginPath(); ctx.arc(chosen.x + 9.5, chosen.y + 11, 3, 0, TAU); ctx.fillStyle = rgba(c, 0.72); ctx.fill(); ctx.beginPath(); ctx.arc(chosen.x + 13, chosen.y + 11, 1.3, 0, TAU); ctx.fill(); }
    else { ctx.beginPath(); ctx.arc(chosen.x + 9.5, chosen.y + 11, 3.2, 0, TAU); ctx.fillStyle = rgba(nf > 0.5 ? mixArr(c, [255, 244, 220], 0.2) : c, 1); ctx.fill(); if (need.status === 'active') { ctx.beginPath(); ctx.arc(chosen.x + 9.5, chosen.y + 11, 5.6, 0, TAU); ctx.strokeStyle = rgba(c, 0.3); ctx.lineWidth = 1; ctx.stroke(); } }
    ctx.font = '700 12px "Noto Sans SC", sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillStyle = rgba(pal('ink', nf), 0.95); ctx.fillText(title, chosen.x + 18, chosen.y + 11.5);
    if (showMeta) { ctx.font = '600 10px Consolas, monospace'; ctx.fillStyle = rgba(need.status === 'active' ? pal('accent', nf) : pal('soft', nf), 0.9); ctx.fillText(meta, chosen.x + 18 + tw, chosen.y + 12); }
    ctx.restore();
  }
  // reschedule ghost annotations for non-hovered as well when zoomed
  if (zoomFactor > 1.15) {
    const ghostPlaced = [];
    for (const need of data.needs) for (const gh of need.ghosts) {
      if (gh.due === need.due) continue;
      const x = X(rel(gh.due)), y = Y(macroLatAt(need, rel(gh.due)));
      if (x < macroSafeLeft() + 30 || x > W - 30) continue;
      ctx.save(); ctx.globalAlpha = la * 0.9; ctx.font = '600 10px "Noto Sans SC", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      const lab = `原定 ${fmtMD(gh.due)}`; const tw = ctx.measureText(lab).width + 12;
      const yy = y + 22; if (yy > H - 130) continue;
      if (macroTickerObstacle(x - tw / 2, yy, tw, 18)) continue;
      const grect = { x: x - tw / 2, y: yy, w: tw, h: 18 }; if (ghostPlaced.some((p) => overlap(p, grect))) continue; ghostPlaced.push(grect);
      roundRectPath(x - tw / 2, yy, tw, 18, 6); ctx.fillStyle = rgba(pal('paper', nf), nf > 0.5 ? 0.74 : 0.82); ctx.fill(); ctx.strokeStyle = rgba(nf > 0.5 ? [255, 198, 126] : [190, 83, 49], 0.42); ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = rgba(nf > 0.5 ? [255, 205, 140] : [180, 74, 42], 0.95); ctx.fillText(lab, x, yy + 3.5); ctx.restore();
    }
  }
}
function relationFlow(link, fromId) {
  // returns direction of water: 'fromHovered' or 'toHovered' or null, plus arrow yes/no, plus role label for fromId
  const isSource = link.source === fromId;
  if (link.kind === 'relates') return { flow: null, arrow: false, role: '共振' };
  if (link.kind === 'depends') {
    // source depends on target: provider target -> consumer source
    return isSource ? { flow: 'toHovered', arrow: true, role: '上游依赖' } : { flow: 'fromHovered', arrow: true, role: '被依赖 · 下游' };
  }
  if (link.kind === 'enables') {
    // source enables target: provider source -> consumer target
    return isSource ? { flow: 'fromHovered', arrow: true, role: '赋能 · 下游' } : { flow: 'toHovered', arrow: true, role: '上游供给' };
  }
  if (link.kind === 'informs') {
    return isSource ? { flow: 'fromHovered', arrow: true, role: '输入 · 下游' } : { flow: 'toHovered', arrow: true, role: '上游输入' };
  }
  return { flow: null, arrow: false, role: '关联' };
}
function cubicPoint(p0, p1, p2, p3, t) { const u = 1 - t; return { x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x, y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y }; }
function drawArrowHead(x, y, angle, size, color) { ctx.save(); ctx.translate(x, y); ctx.rotate(angle); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-size, -size * 0.55); ctx.lineTo(-size * 0.72, 0); ctx.lineTo(-size, size * 0.55); ctx.closePath(); ctx.fillStyle = color; ctx.fill(); ctx.restore(); }
function drawMacroHoverLinks(nf, d) {
  if (!hover || hover.kind !== 'need' || d > 0.35) return;
  const need = data.needById[hover.id]; if (!need) return;
  const a = 1 - smooth(d / 0.3);
  const links = data.links.filter((l) => l.source === need.id || l.target === need.id);
  for (const link of links) {
    const other = link.source === need.id ? link.targetNeed : link.sourceNeed; if (!other) continue;
    const dir = relationFlow(link, need.id);
    const tsA = rel(need.start), teA = rel(need.due), tsB = rel(other.start), teB = rel(other.due);
    const lo = Math.max(tsA, tsB), hi = Math.min(teA, teB);
    let tm = lo < hi ? (lo + hi) / 2 : clamp((Math.max(tsA, tsB) + Math.min(teA, teB)) / 2, tsA, teA);
    const tA = clamp(tm, tsA, teA), tB = clamp(tm, tsB, teB);
    const p0 = { x: X(tA), y: Y(macroLatAt(need, tA)) }, p3 = { x: X(tB), y: Y(macroLatAt(other, tB)) };
    const dy = p3.y - p0.y; const bend = Math.sign(dy || 1) * Math.min(86, Math.abs(dy) * 0.42 + 20);
    const p1 = { x: p0.x + (p3.x - p0.x) * 0.22, y: p0.y + dy * 0.12 + bend * 0.5 };
    const p2 = { x: p0.x + (p3.x - p0.x) * 0.78, y: p0.y + dy * 0.88 + bend * 0.5 };
    const cA = needInk(need, nf), cB = needInk(other, nf);
    const grad = ctx.createLinearGradient(p0.x, p0.y, p3.x, p3.y); grad.addColorStop(0, rgba(cA, 0.82 * a)); grad.addColorStop(1, rgba(cB, 0.82 * a));
    ctx.save();
    const path = () => { ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.bezierCurveTo(p1.x, p1.y, p2.x, p2.y, p3.x, p3.y); };
    ctx.lineCap = 'round';
    ctx.strokeStyle = rgba(mixArr(cA, cB, 0.5), 0.12 * a); ctx.lineWidth = 8; path(); ctx.stroke();
    ctx.strokeStyle = grad; ctx.lineWidth = 2.1; path(); ctx.stroke();
    if (dir.flow) {
      ctx.setLineDash([3, 9]); ctx.lineDashOffset = dir.flow === 'fromHovered' ? -motionTime * 28 : motionTime * 28;
      ctx.strokeStyle = rgba([255, 248, 228], 0.78 * a); ctx.lineWidth = 1.5; path(); ctx.stroke(); ctx.setLineDash([]);
    }
    if (dir.arrow) {
      const fromHovered = dir.flow === 'fromHovered';
      const start = fromHovered ? p0 : p3, end = fromHovered ? p3 : p0; const c1 = fromHovered ? p1 : p2, c2 = fromHovered ? p2 : p1;
      const ang = Math.atan2(end.y - c2.y, end.x - c2.x);
      drawArrowHead(end.x, end.y, ang, 8, rgba(fromHovered ? cB : cA, 0.9 * a));
    }
    // neighbour pill near curve midpoint
    const mid = cubicPoint(p0, p1, p2, p3, 0.5);
    ctx.font = '700 11px "Noto Sans SC", sans-serif'; const nm = other.short; const tw = ctx.measureText(nm).width;
    ctx.font = '600 9.5px "Noto Sans SC", sans-serif'; const role = dir.role; const rw = ctx.measureText(role).width;
    const wTot = tw + rw + 28, hh = 21; let px = mid.x - wTot / 2, py = mid.y - hh / 2;
    px = clamp(px, 12, W - wTot - 12); py = clamp(py, 84, H - 140);
    ctx.globalAlpha = a; roundRectPath(px, py, wTot, hh, 10.5); ctx.fillStyle = rgba(pal('paper', nf), nf > 0.5 ? 0.9 : 0.94); ctx.fill(); ctx.strokeStyle = rgba(cB, 0.55); ctx.lineWidth = 1; ctx.stroke();
    ctx.beginPath(); ctx.arc(px + 10, py + hh / 2, 3, 0, TAU); ctx.fillStyle = rgba(cB, 1); ctx.fill();
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = '700 11px "Noto Sans SC", sans-serif'; ctx.fillStyle = rgba(pal('ink', nf), 0.95); ctx.fillText(nm, px + 17, py + hh / 2 + 0.5);
    ctx.font = '600 9.5px "Noto Sans SC", sans-serif'; ctx.fillStyle = rgba(pal('soft', nf), 0.92); ctx.fillText(role, px + 17 + tw + 5, py + hh / 2 + 0.6);
    ctx.restore();
  }
}
function drawNowMeridian(nf, d, alpha) {
  if (alpha <= 0.01) return;
  const x = X(0); if (x < -20 || x > W + 20) return;
  const a = alpha * (1 - 0.25 * smooth((d - 0.2) / 0.5));
  ctx.save(); ctx.globalAlpha = a;
  const col = nf > 0.5 ? [255, 205, 134] : [185, 76, 40];
  const g = ctx.createLinearGradient(0, 86, 0, H - 64);
  g.addColorStop(0, rgba(col, 0)); g.addColorStop(0.14, rgba(col, 0.32)); g.addColorStop(0.7, rgba(col, 0.36)); g.addColorStop(1, rgba(col, 0));
  ctx.strokeStyle = g; ctx.lineWidth = 1.1; ctx.setLineDash([2, 6]); ctx.beginPath(); ctx.moveTo(x, 100); ctx.lineTo(x, H - 66); ctx.stroke(); ctx.setLineDash([]);
  // present sun marker at top of landscape
  const my = CENTER_Y - 0.78 * UP;
  ctx.beginPath(); ctx.arc(x, my, 5, 0, TAU); ctx.fillStyle = rgba(col, 0.95); ctx.fill();
  ctx.beginPath(); ctx.arc(x, my, 10 + 2 * Math.sin(motionTime * 2), 0, TAU); ctx.strokeStyle = rgba(col, 0.34); ctx.lineWidth = 1.2; ctx.stroke();
  ctx.font = '700 10.5px "Noto Sans SC", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
  const lab = '此刻 · 16:11 SGT'; const tw = ctx.measureText(lab).width + 14;
  roundRectPath(x - tw / 2, my - 29, tw, 19, 9.5); ctx.fillStyle = rgba(pal('paper', nf), nf > 0.5 ? 0.78 : 0.84); ctx.fill();
  ctx.fillStyle = rgba(col, nf > 0.5 ? 0.96 : 0.92); ctx.fillText(lab, x, my - 12);
  ctx.restore();
}

// -------- drawing: basin valley --------
function drawBasinGround(nf, d, alpha, lay) {
  if (alpha <= 0.01) return;
  const need = lay.need;
  const ts = rel(need.start), te = rel(need.due);
  const c = needInk(need, nf);
  ctx.save(); ctx.lineCap = 'round';
  // strata contour lines following valley spine on both banks
  const lineA = alpha * smooth((d - 0.25) / 0.6);
  if (lineA > 0.01) {
    for (let j = 1; j <= 9; j++) {
      const off = (j % 2 ? 1 : -1) * (0.075 + Math.floor((j - 1) / 2) * 0.095);
      ctx.beginPath(); let started = false;
      for (let i = 0; i <= 90; i++) {
        const t = t0r + (i / 90) * spanRel; const u = lay.spineU(t) + off + 0.014 * Math.sin(t * 0.22 + j * 1.1 + need.phase) * (0.5 + 0.5 * Math.abs(off) * 4);
        const x = X(t), y = Y(u); if (x < -30 || x > W + 30) { started = false; continue; }
        if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
      }
      const lc = j % 2 ? mixArr(c, pal('gold', nf), 0.35) : mixArr(c, [255, 255, 255], 0.1);
      ctx.strokeStyle = rgba(lc, lineA * (0.14 + 0.035 * (9 - j))); ctx.lineWidth = j <= 3 ? 1.3 : 0.9; ctx.stroke();
    }
  }
  // stage terraces
  const terrA = alpha * smooth((d - 0.18) / 0.55);
  if (terrA > 0.01) {
    for (const sl of lay.stageLayout) {
      const k = sl.k; const st = sl.st; const sc = stageInk(need, k, nf);
      const isFocusStage = st.id === lay.stageId;
      const stateBoost = st.state === 'active' ? 1.18 : st.state === 'paused' ? 0.75 : st.state === 'done' ? 0.9 : 0.58;
      const dim = (d >= 2 && !isFocusStage) ? 0.62 : 1;
      const hoverStage = hover && (hover.kind === 'stage' && hover.id === st.id);
      // glow / halo for active or focused stage
      if (nf > 0.35 && (st.state === 'active' || isFocusStage)) {
        const cp = stageBlobPoints(sl, d, 1.14); ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.beginPath();
        cp.forEach((p, i) => { const x = X(p.t), y = Y(p.u); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.closePath();
        const gcx = X(sl.tMid), gcy = Y(sl.uMid); const rg = ctx.createRadialGradient(gcx, gcy, 0, gcx, gcy, Math.max(60, sl.rtDays * cam.s * 1.15));
        rg.addColorStop(0, rgba(sc, 0.16 * terrA * (isFocusStage ? 1.25 : 0.8))); rg.addColorStop(1, rgba(sc, 0)); ctx.fillStyle = rg; ctx.fill(); ctx.restore();
      }
      const scales = [[1, 0.105], [0.84, 0.075], [0.66, 0.10], [0.47, 0.13], [0.29, 0.12]];
      for (let si = 0; si < scales.length; si++) {
        const [scale, aFill] = scales[si]; const cp = stageBlobPoints(sl, d, scale);
        ctx.beginPath(); cp.forEach((p, i) => { const x = X(p.t), y = Y(p.u); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.closePath();
        const mixCol = mixArr(sc, pal('paper', nf), 0.08 + si * 0.055);
        if (si < 4) { ctx.fillStyle = rgba(mixCol, terrA * aFill * stateBoost * dim * (hoverStage ? 1.35 : 1)); ctx.fill(); }
        if (si === 4) { ctx.fillStyle = rgba(mixCol, terrA * 0.10 * stateBoost * dim); ctx.fill(); }
        ctx.strokeStyle = rgba(mixArr(sc, pal('paper', nf), 0.24), terrA * (si === 0 ? 0.56 : 0.26 + 0.06 * si) * stateBoost * dim * (isFocusStage ? 1.15 : 1));
        ctx.lineWidth = si === 0 ? (isFocusStage ? 1.9 : 1.4) : 0.9;
        if (st.state === 'planned') { ctx.setLineDash([4, 5]); } else ctx.setLineDash([]);
        ctx.stroke(); ctx.setLineDash([]);
      }
      // hatch short strokes around terrace rim (topographic feel)
      if (terrA > 0.3 && sl.rtDays * cam.s > 30) {
        ctx.save(); ctx.globalAlpha = terrA * 0.32 * dim;
        const rim = stageBlobPoints(sl, d, 0.9);
        for (let i = 2; i < rim.length - 2; i += 3) {
          const a = rim[i], b = rim[i + 1]; const x = X(a.t), y = Y(a.u);
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(lerp(x, X(b.t), 1.6), lerp(y, Y(b.u), 1.6)); ctx.strokeStyle = rgba(mixArr(sc, pal('paper', nf), 0.3), 0.5); ctx.lineWidth = 0.9; ctx.stroke();
        }
        ctx.restore();
      }
    }
  }
  ctx.restore();
}
function drawBasinSpine(nf, alpha, d, lay, now) {
  if (alpha <= 0.01) return;
  const need = lay.need; const ts = rel(need.start), te = rel(need.due); const c = needInk(need, nf); const nf2 = nightF();
  const active = need.status === 'active', paused = need.status === 'paused', completed = need.status === 'completed';
  const N = 110; const pts = [], halfs = [];
  const hwU0 = lerp(0.022, 0.056, smooth(d)) * (1 - 0.18 * clamp(d - 1, 0, 2));
  const xPad = 6 / cam.s; // few days padding
  for (let i = 0; i <= N; i++) {
    const frac = i / N; const t = lerp(ts - xPad, te + xPad, frac);
    const env = Math.pow(Math.sin(Math.PI * clamp(frac, 0.0001, 0.9999)), 0.25);
    const breathe = 1 + 0.06 * Math.sin(motionTime * 1.1 + need.phase + t * 0.5);
    pts.push({ x: X(t), y: Y(lay.spineU(t)) }); halfs.push(hwU0 * UP * env * breathe * (0.86 + 0.2 * need.pressure));
  }
  ctx.save(); ctx.globalAlpha = alpha;
  const grad = ctx.createLinearGradient(X(ts), 0, X(te), 0);
  if (nf < 0.5) {
    grad.addColorStop(0, rgba(c, 0.78)); grad.addColorStop(0.6, rgba(c, 0.92)); grad.addColorStop(1, rgba(mixArr(c, [255, 224, 170], 0.22), paused ? 0.52 : 0.74));
  } else {
    grad.addColorStop(0, rgba(mixArr(c, [255, 244, 218], 0.14), 0.72)); grad.addColorStop(clamp((0 - (ts - xPad)) / (te - ts + 2 * xPad), 0.02, 0.98), rgba(mixArr(c, [255, 244, 218], 0.2), 0.97)); grad.addColorStop(1, rgba(mixArr(c, [8, 33, 34], 0.2), paused ? 0.34 : 0.5));
  }
  if (nf > 0.3) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); for (let i = 1; i <= N; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.strokeStyle = rgba(c, 0.11 * nf); ctx.lineWidth = Math.max(30, halfs[Math.floor(N / 2)] * 4.6); ctx.lineCap = 'round'; ctx.stroke();
    ctx.restore();
  }
  drawRibbonShape(pts, halfs, grad, rgba(mixArr(c, [255, 247, 226], nf > 0.5 ? 0.46 : 0.22), paused ? 0.5 : 0.66), 1.2);
  if (paused) {
    ctx.save(); ctx.setLineDash([3, 6]); ctx.beginPath(); for (let i = 0; i <= N; i++) { const x = pts[i].x, y = pts[i].y - halfs[i] + 2; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.strokeStyle = rgba(mixArr(c, [255, 236, 200], 0.3), 0.85); ctx.lineWidth = 1.4; ctx.stroke(); ctx.restore();
  }
  // inner flow lines: two braided currents
  if (nf > 0.25 || d > 0.4) {
    for (let s = -1; s <= 1; s += 2) {
      ctx.beginPath();
      for (let i = 0; i <= N; i++) {
        const frac = i / N; const t = lerp(ts - xPad, te + xPad, frac);
        const off = s * 0.42 * halfs[i] + Math.sin(t * 0.55 + need.phase + s * 1.3 + motionTime * 0.15) * halfs[i] * 0.14;
        const x = pts[i].x, y = pts[i].y + off; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.strokeStyle = rgba(mixArr(c, [255, 246, 226], 0.6), paused ? 0.26 : 0.46); ctx.lineWidth = Math.max(1, halfs[Math.floor(N / 2)] * 0.09); ctx.lineCap = 'round'; ctx.stroke();
    }
  }
  // animated flow dashes
  if (!reducedMotion && !paused) {
    const dash = completed ? 2.5 : 7, gap = completed ? 15 : 22; const speed = completed ? 5 : 34 + need.pressure * 24; const span = dash + gap;
    ctx.save(); ctx.setLineDash([dash, gap]); ctx.lineDashOffset = -((motionTime * speed + need.phase * 31) % span);
    ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); for (let i = 1; i <= N; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.strokeStyle = rgba([255, 247, 226], completed ? 0.36 : 0.68); ctx.lineWidth = completed ? 1.4 : 2.1; ctx.lineCap = 'round'; ctx.stroke(); ctx.restore();
  }
  ctx.restore();
}
function drawBasinNeighbors(nf, d, lay, now) {
  if (!lay || !lay.valid) return;
  const fade = smooth((d - 0.42) / 0.4) * (1 - smooth((d - 1.16) / 0.68)); if (fade <= 0.01) return;
  const streams = [];
  ctx.save();
  for (const nb of lay.neighbors) {
    const n = nb.need; const ts = nb.tStart, te = nb.tEnd; const c = needInk(n, nightF());
    const linkedA = nb.linked ? fade : fade * 0.2;
    const x0 = X(ts), x1 = X(te); if (x1 < -80 || x0 > W + 80) continue;
    if (!nb.linked && fade < 0.5) continue;
    const pts = [];
    for (let i = 0; i <= 38; i++) { const t = lerp(ts, te, i / 38); pts.push({ x: X(t), y: Y(nb.spineAt(t)), t }); }
    const maxHalf = nb.linked ? (0.021 + 0.008 * n.pressure) * UP : 4;
    const halfs = pts.map((_, i) => { const f = i / 38; return maxHalf * Math.pow(Math.sin(Math.PI * clamp(f, 0.0001, 0.9999)), 0.4) * (0.75 + 0.25 * Math.sin(Math.PI * f)); });
    const hovered = hover && hover.kind === 'neighbor' && hover.id === n.id;
    ctx.save(); ctx.globalAlpha = linkedA * (hovered ? 1 : 0.86);
    const grad = ctx.createLinearGradient(x0, 0, x1, 0);
    if (nightF() > 0.5) { grad.addColorStop(0, rgba(mixArr(c, [255, 240, 214], 0.1), 0.56)); grad.addColorStop(0.55, rgba(mixArr(c, [255, 240, 214], 0.16), 0.86)); grad.addColorStop(1, rgba(mixArr(c, [8, 33, 34], 0.2), 0.36)); }
    else { grad.addColorStop(0, rgba(c, 0.52)); grad.addColorStop(0.55, rgba(c, 0.78)); grad.addColorStop(1, rgba(mixArr(c, [255, 220, 160], 0.2), 0.48)); }
    drawRibbonShape(pts, halfs.map((h) => h * (hovered ? 1.3 : 1)), grad, rgba(mixArr(c, [255, 244, 220], 0.35), 0.3), 1);
    if (n.status === 'active' && !reducedMotion) {
      ctx.setLineDash([3, 15]); ctx.lineDashOffset = -((motionTime * (16 + n.pressure * 18) + n.phase * 20) % 18);
      ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.strokeStyle = rgba([255, 246, 228], 0.55); ctx.lineWidth = 1.1; ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.restore();
    if (nb.linked) streams.push({ id: n.id, pts, color: c, linked: true, need: n });
  }
  // relation currents (links between focus and neighbours)
  const relA = smooth((d - 0.6) / 0.32) * (1 - smooth((d - 1.38) / 0.5));
  if (relA > 0.02) {
    for (const nb of lay.neighbors) {
      if (!nb.linked) continue;
      const n = nb.need; const cN = needInk(n, nightF()); const cF = needInk(lay.need, nightF());
      const nbrLinks = (data.neighbors[lay.need.id] || []).find((x) => x.needId === n.id)?.links || [];
      for (const link of nbrLinks) {
        let pStart = null, pEnd = null, arrowAtEnd = false, flowForward = true;
        const cds = data.crossDeps.filter((cd) => (cd.fromNeedId === n.id && cd.toNeedId === lay.need.id) || (cd.fromNeedId === lay.need.id && cd.toNeedId === n.id));
        let connected = false;
        for (const cd of cds) {
          const providerIsNeighbor = cd.fromNeedId === n.id;
          const neighborT = providerIsNeighbor ? rel((data.taskById[cd.fromTaskId]?.end || msOf(nb.tStart)) ) : rel((data.taskById[cd.toTaskId]?.start || msOf(nb.tStart)));
          // start on neighbor stream at a time that fits its span
          const tOnN = clamp(neighborT, nb.tStart + 1.5, nb.tEnd - 1.5);
          const startOnN = { x: X(tOnN), y: Y(nb.spineAt(tOnN)) };
          const fTaskId = providerIsNeighbor ? cd.toTaskId : cd.fromTaskId;
          const tp = lay.taskPoints[fTaskId]; if (!tp) continue;
          const onF = { x: X(tp.t), y: Y(tp.u) };
          let s0, s1;
          if (providerIsNeighbor) { s0 = startOnN; s1 = onF; } else { s0 = onF; s1 = startOnN; }
          const dx = s1.x - s0.x, dy = s1.y - s0.y;
          const p1 = { x: s0.x + dx * 0.26, y: s0.y + dy * 0.04 + Math.sign(dy || 1) * Math.min(90, Math.abs(dy) * 0.25) };
          const p2 = { x: s0.x + dx * 0.78, y: s0.y + dy * 0.98 - Math.sign(dy || 1) * Math.min(30, Math.abs(dy) * 0.12) };
          const grad = ctx.createLinearGradient(s0.x, s0.y, s1.x, s1.y); grad.addColorStop(0, rgba(cN, 0.82 * relA)); grad.addColorStop(1, rgba(cF, 0.9 * relA));
          const hoveredRel = hover && hover.kind === 'neighbor' && hover.id === n.id;
          ctx.save(); ctx.lineCap = 'round';
          const path = () => { ctx.beginPath(); ctx.moveTo(s0.x, s0.y); ctx.bezierCurveTo(p1.x, p1.y, p2.x, p2.y, s1.x, s1.y); };
          ctx.strokeStyle = rgba(mixArr(cN, cF, 0.5), (hoveredRel ? 0.22 : 0.12) * relA); ctx.lineWidth = hoveredRel ? 10 : 7; path(); ctx.stroke();
          ctx.strokeStyle = grad; ctx.lineWidth = hoveredRel ? 2.8 : (nf > 0.5 ? 1.9 : 1.6); path(); ctx.stroke();
          if (!reducedMotion) { ctx.setLineDash([3, 9]); ctx.lineDashOffset = -motionTime * 26; ctx.strokeStyle = rgba([255, 247, 226], 0.72 * relA); ctx.lineWidth = 1.25; path(); ctx.stroke(); ctx.setLineDash([]); }
          if (arrowAtEnd !== null) { const ang = Math.atan2(s1.y - p2.y, s1.x - p2.x); drawArrowHead(s1.x, s1.y, ang, 8.5, rgba(cF, 0.95 * relA)); }
          ctx.restore(); connected = true;
        }
        if (!connected && (link.kind === 'relates' || link.kind === 'depends' || link.kind === 'enables' || link.kind === 'informs')) {
          // fallback soft tidal bridge between streams at overlapping time
          const lo = Math.max(nb.tStart, rel(lay.need.start)), hi = Math.min(nb.tEnd, rel(lay.need.due));
          const tAt = clamp(lo < hi ? (lo + hi) / 2 : Math.min(nb.tEnd, 0), nb.tStart, nb.tEnd);
          const s0 = { x: X(tAt), y: Y(nb.spineAt(tAt)) }; const s1 = { x: X(tAt), y: Y(lay.spineU(tAt)) };
          if (Math.abs(s1.x - s0.x) < 6) continue;
          const p1 = { x: s0.x + (s1.x - s0.x) * 0.25, y: s0.y + (s1.y - s0.y) * 0.1 + 20 }, p2 = { x: s0.x + (s1.x - s0.x) * 0.75, y: s0.y + (s1.y - s0.y) * 0.9 - 18 };
          ctx.save(); ctx.setLineDash([2, 8]); ctx.strokeStyle = rgba(cN, 0.45 * relA); ctx.lineWidth = 1.3; ctx.beginPath(); ctx.moveTo(s0.x, s0.y); ctx.bezierCurveTo(p1.x, p1.y, p2.x, p2.y, s1.x, s1.y); ctx.stroke(); ctx.restore();
        }
      }
    }
  }
  ctx.restore();
  scene.neighborStreams = streams;
}
function drawBasinNeighborLabels(nf, d, lay, alpha) {
  if (!lay || !lay.valid) return;
  const fade = smooth((d - 0.42) / 0.4) * (1 - smooth((d - 1.16) / 0.68)); if (fade <= 0.01) return;
  for (const nb of lay.neighbors) {
    if (!nb.linked) continue;
    const n = nb.need; const c = needInk(n, nightF());
    const span = nb.tEnd - nb.tStart; let tLabel = clamp(0, nb.tStart + span * 0.42, nb.tEnd - span * 0.18);
    let sx = X(tLabel), sy = Y(nb.spineAt(tLabel));
    // keep tributary nameplates out from under the editorial headline and screen edges
    if (sx < 470 && sy < 320) { const tShift = cam.t + (500 - W / 2) / cam.s; if (tShift >= nb.tStart && tShift <= nb.tEnd) { tLabel = tShift; sx = X(tLabel); sy = Y(nb.spineAt(tLabel)); } else continue; }
    if (sx < 60 || sx > W - 150 || sy < 90 || sy > H - 150) continue;
    const { role } = roleForNeighbor(lay.need.id, n);
    const hovered = hover && hover.kind === 'neighbor' && hover.id === n.id;
    ctx.save(); ctx.globalAlpha = fade * (hovered ? 1 : 0.94);
    ctx.font = '700 12px "Noto Sans SC", sans-serif'; const tw = ctx.measureText(n.short).width;
    ctx.font = '600 10px "Noto Sans SC", sans-serif'; const rw = ctx.measureText(role).width;
    const w = Math.max(tw + rw + 32, 96), h = 23; const bx = sx - w / 2, by = sy - h / 2;
    if (hovered) { ctx.shadowColor = rgba(c, 0.6); ctx.shadowBlur = 16; }
    roundRectPath(bx, by, w, h, 11.5); ctx.fillStyle = rgba(pal('paper', nf), nf > 0.5 ? 0.88 : 0.9); ctx.fill();
    ctx.shadowBlur = 0; ctx.strokeStyle = rgba(c, hovered ? 0.9 : 0.46); ctx.lineWidth = hovered ? 1.5 : 1; ctx.stroke();
    ctx.beginPath(); ctx.arc(sx - w / 2 + 11, sy, 3.2, 0, TAU); ctx.fillStyle = rgba(nf > 0.5 ? mixArr(c, [255, 244, 220], 0.18) : c, 0.98); ctx.fill();
    if (n.status === 'paused') { ctx.beginPath(); ctx.arc(sx - w / 2 + 11, sy, 4.8, 0, TAU); ctx.strokeStyle = rgba(c, 0.55); ctx.lineWidth = 1; ctx.setLineDash([1.6, 2]); ctx.stroke(); ctx.setLineDash([]); }
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = '700 12px "Noto Sans SC", sans-serif'; ctx.fillStyle = rgba(pal('ink', nf), 0.96); ctx.fillText(n.short, bx + 20, by + h / 2 + 0.5);
    ctx.font = '600 10px "Noto Sans SC", sans-serif'; ctx.fillStyle = rgba(mixArr(c, pal('ink', nf), 0.18), 0.96); ctx.fillText(role, bx + 20 + tw + 6, by + h / 2 + 0.8);
    ctx.restore();
    scene.neighborLabelHits.push({ id: n.id, x: bx, y: by, w, h });
  }
}
function wrapText(text, x, y, maxWidth, lineHeight, maxLines = 3) {
  // returns lines drawn, centred on x if ctx.textAlign==='center', otherwise left aligned
  const chars = Array.from(text); let line = '', lines = [];
  for (const ch of chars) {
    const test = line + ch;
    if (ctx.measureText(test).width > maxWidth && line.length) { lines.push(line); line = ch; if (lines.length >= maxLines) break; } else line = test;
  }
  if (lines.length < maxLines && line) lines.push(line);
  for (let i = 0; i < lines.length; i++) ctx.fillText(lines[i], x, y + i * lineHeight);
  return lines.length;
}
function smartLines(text, maxWidth, maxLines = 3) {
  // keeps Latin words, numbers, dates and times intact while allowing CJK characters to break naturally
  const tokens = String(text).match(/[A-Za-z0-9][A-Za-z0-9\-_:.+\/]*|[ \t]+|[^\s]/gu) || [];
  const lines = []; let line = '';
  for (const tk of tokens) {
    const test = line + tk;
    if (ctx.measureText(test).width > maxWidth && line.trim()) {
      lines.push(line.trimEnd()); line = tk.trimStart();
      if (lines.length >= maxLines) { return lines; }
    } else line = test;
  }
  if (lines.length < maxLines && line.trim()) lines.push(line.trimEnd());
  return lines;
}
function drawStageLabel(nf, d, lay, alpha) {
  const a = alpha * smooth((d - 0.7) / 0.35) * (1 - smooth((d - 2.35) / 0.45)); if (a <= 0.01) return;
  const placedStageLabels = [];
  const stageOrder = [...lay.stageLayout].sort((a, b) => (b.st.id === lay.stageId ? 1 : 0) - (a.st.id === lay.stageId ? 1 : 0));
  for (const sl of stageOrder) {
    const st = sl.st; const sc = stageInk(lay.need, sl.k, nf);
    const xm = X(sl.tMid); const pxW = sl.rtDays * cam.s;
    if (xm < -80 || xm > W + 80) continue;
    const isFocus = st.id === lay.stageId;
    // landmark label sits mid-terrace at basin view and steps just outside the rim when deeper
    const depthShift = sl.side * sl.ru * 1.58 * smooth(clamp((d - 1) / 0.92, 0, 1));
    const ym = Y(sl.uMid + depthShift);
    if (!isFocus && d >= 2.15) continue;
    const dim = isFocus ? 1 : (d > 1.4 ? 0.72 : 1);
    ctx.save(); ctx.globalAlpha = a * dim;
    const mainSize = d < 1.5 ? clamp(pxW * 0.065, 16, 23) : clamp(pxW * 0.055, 20, 30);
    // pill backdrop for legibility
    ctx.font = `900 ${mainSize}px "Noto Serif SC", "Noto Sans SC", serif`;
    const nm = st.name; const tw = ctx.measureText(nm).width;
    ctx.font = '600 11px Bahnschrift, sans-serif'; const num = String(sl.k + 1).padStart(2, '0'); const nw = 26;
    ctx.font = '600 11px "Noto Sans SC", sans-serif'; const stTxt = `${(st.stateLabel || STAGE_STATUS_CN[st.state])} · ${st.doneTasks}/${st.totalTasks} 已完成`; const sw = ctx.measureText(stTxt).width;
    const total = nw + tw + 10 + sw + 26; const hh = mainSize + 16;
    let bx = xm - total / 2, by = ym - hh / 2;
    bx = clamp(bx, 16, W - total - 100); by = clamp(by, 84, H - 132);
    let stageSlot = null;
    for (const dy of [0, hh + 6, -(hh + 6), 2 * (hh + 6), -2 * (hh + 6)]) {
      const cy = clamp(by + dy, 84, H - 132);
      const rect = { x: bx, y: cy, w: total, h: hh };
      if (!placedStageLabels.some((p) => !(rect.x + rect.w < p.x || p.x + p.w < rect.x || rect.y + rect.h < p.y || p.y + p.h < rect.y))) { stageSlot = rect; break; }
    }
    if (!stageSlot) continue;
    by = stageSlot.y; placedStageLabels.push(stageSlot);
    roundRectPath(bx, by, total, hh, hh / 2); ctx.fillStyle = rgba(pal('paper', nf), nf > 0.5 ? 0.8 : 0.76); ctx.fill(); ctx.strokeStyle = rgba(sc, isFocus ? 0.62 : 0.34); ctx.lineWidth = isFocus ? 1.3 : 1; ctx.stroke();
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    ctx.font = '700 11px Bahnschrift, sans-serif'; ctx.fillStyle = rgba(mixArr(sc, [255, 246, 226], 0.16), 0.95); ctx.fillText(num, bx + 12, by + hh / 2 + 0.5);
    ctx.font = `900 ${mainSize}px "Noto Serif SC", "Noto Sans SC", serif`; ctx.fillStyle = rgba(pal('ink', nf), 0.97); ctx.fillText(nm, bx + nw + 4, by + hh / 2 + 1);
    ctx.font = '600 11px "Noto Sans SC", sans-serif'; const stCol = st.state === 'active' ? pal('accent', nf) : st.state === 'paused' ? pal('gold', nf) : pal('soft', nf);
    ctx.fillStyle = rgba(stCol, 0.94); ctx.fillText(stTxt, bx + nw + tw + 14, by + hh / 2 + 1.5);
    if (st.state === 'active' && !reducedMotion) { ctx.beginPath(); ctx.arc(bx + total - 7, by + hh / 2, 2.3 + 0.6 * Math.sin(motionTime * 3), 0, TAU); ctx.fillStyle = rgba(sc, 0.95); ctx.fill(); }
    ctx.restore();
  }
}
function drawBasinNeedTitle(nf, d, lay, alpha) {
  const a = alpha * smooth((d - 0.82) / 0.3) * (1 - smooth((d - 1.02) / 0.36)); if (a <= 0.01) return;
  const need = lay.need; const ts = rel(need.start), te = rel(need.due); const tAt = clamp(rel(NOW), ts, te);
  const x = clamp(X(tAt) - 20, 380, W - 440), y = clamp(Y(lay.spineU(tAt)) - 0.105 * UP, 130, H - 190);
  ctx.save(); ctx.globalAlpha = a;
  ctx.font = '800 24px "Noto Serif SC", "Noto Sans SC", serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  const c = needInk(need, nf);
  ctx.lineWidth = 5; ctx.strokeStyle = rgba(pal('paper', nf), nf > 0.5 ? 0.72 : 0.78); ctx.strokeText(need.short, x, y);
  ctx.fillStyle = rgba(pal('ink', nf), 0.96); ctx.fillText(need.short, x, y);
  ctx.font = '600 10px Bahnschrift, sans-serif'; ctx.fillStyle = rgba(c, 0.95); ctx.fillText(`NEED ${need.id.replace('n', 'N-')} · ${STATUS_CN[need.status]}`, x + 2, y + 24);
  ctx.restore();
}
function drawBasinTasks(nf, d, lay, alpha, now) {
  const taskA = alpha * smooth((d - 0.72) / 0.45); if (taskA <= 0.01) return;
  const need = lay.need;
  // draw channels first, then pools, then labels
  scene.hits = scene.hits.filter((h) => h.kind === 'neighbor');
  const taskList = [];
  for (const id of need.taskIds) {
    const tp = lay.taskPoints[id]; if (!tp) continue;
    const task = tp.task; const sl = tp.sl; const sc = stageInk(need, sl.k, nf);
    const col = statusTaskColor(task, sc, nf);
    const x0 = X(tp.tLead), y0 = Y(tp.uLead), x1 = X(tp.t), y1 = Y(tp.u);
    if ((x1 < -80 && x0 < -80) || (x1 > W + 80 && x0 > W + 80)) continue;
    const isFocusTask = task.id === lay.taskId;
    const isFocusStage = task.stageId === lay.stageId;
    const dimFar = (d >= 2 && !isFocusStage) ? 0.35 : (d >= 2.65 && !isFocusTask ? 0.6 : 1);
    const hovered = hover && hover.kind === 'task' && hover.id === task.id;
    const grow = smooth(clamp((d - 0.7) / 1.3, 0, 1));
    const chW = lerp(1.0, 3.4, grow) * (task.status === 'active' || task.status === 'blocked' ? 1.2 : 0.88) * (isFocusTask ? 1.25 : 1);
    const dx = x1 - x0, dy = y1 - y0;
    const bx = x0 + dx * 0.42, by = y0 + dy * 0.12;
    // channel bezier
    ctx.save(); ctx.globalAlpha = taskA * dimFar * (hovered ? 1 : 0.9); ctx.lineCap = 'round';
    const grad = ctx.createLinearGradient(x0, y0, x1, y1); grad.addColorStop(0, rgba(mixArr(sc, [255, 244, 220], 0.2), 0.8)); grad.addColorStop(1, rgba(nf > 0.5 ? mixArr(col, [255, 240, 210], 0.15) : col, 0.96));
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(x0 + dx * 0.35, y0 + dy * 0.12, x1, y1);
    ctx.strokeStyle = rgba(mixArr(sc, col, 0.4), 0.12); ctx.lineWidth = chW * 3.4; ctx.stroke();
    ctx.strokeStyle = grad; ctx.lineWidth = chW; ctx.stroke();
    if (task.status === 'active' && !reducedMotion && grow > 0.25) {
      ctx.setLineDash([2.5, 9]); ctx.lineDashOffset = -((motionTime * 26 + task.index * 3) % 11.5);
      ctx.strokeStyle = rgba([255, 248, 228], 0.72 * grow); ctx.lineWidth = Math.max(1, chW * 0.45); ctx.stroke(); ctx.setLineDash([]);
    }
    if (task.status === 'blocked') {
      ctx.setLineDash([3, 5]); ctx.strokeStyle = rgba(col, 0.9); ctx.lineWidth = chW * 1.2; ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.restore();
    // pool radius
    const poolR = lerp(2.6, 14.5, smooth(clamp((d - 0.95) / 1.05, 0, 1))) * (isFocusTask && d > 2.2 ? 1.28 : 1) * (isFocusStage ? 1.04 : 0.86);
    taskList.push({ task, tp, sc, col, x: x1, y: y1, r: poolR, dimFar, isFocusTask, isFocusStage, hovered });
  }
  // draw pools
  for (const it of taskList) {
    const { task, r, x, y, col, sc, isFocusTask } = it;
    const a = taskA * it.dimFar; if (a <= 0.01) continue;
    ctx.save(); ctx.globalAlpha = a;
    if (nf > 0.35) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const rg = ctx.createRadialGradient(x, y, 0, x, y, r * 3.2 + 10);
      rg.addColorStop(0, rgba(col, (task.status === 'todo' ? 0.12 : 0.24) * (it.hovered || isFocusTask ? 1.35 : 1))); rg.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = rg; ctx.fillRect(x - r * 3.3 - 12, y - r * 3.3 - 12, r * 6.6 + 24, r * 6.6 + 24); ctx.restore();
    }
    // node body
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
    if (task.status === 'todo') {
      ctx.fillStyle = rgba(pal('paper', nf), 0.55); ctx.fill(); ctx.strokeStyle = rgba(mixArr(col, [255, 245, 225], 0.3), 0.7); ctx.lineWidth = 1.4; ctx.setLineDash([3, 3.5]); ctx.stroke(); ctx.setLineDash([]);
    } else if (task.status === 'done') {
      const rg = ctx.createRadialGradient(x - r * 0.25, y - r * 0.3, 0, x, y, r); rg.addColorStop(0, rgba(mixArr(col, [255, 246, 224], 0.55), 0.96)); rg.addColorStop(1, rgba(mixArr(col, [22, 49, 46], nf > 0.5 ? 0.22 : 0.1), 0.9));
      ctx.fillStyle = rg; ctx.fill(); ctx.strokeStyle = rgba(mixArr(col, [255, 245, 222], 0.4), 0.8); ctx.lineWidth = 1.3; ctx.stroke();
    } else if (task.status === 'active' || task.status === 'blocked') {
      const rg = ctx.createRadialGradient(x - r * 0.25, y - r * 0.3, 0, x, y, r * 1.1); rg.addColorStop(0, rgba(mixArr(col, [255, 247, 224], 0.5), 0.98)); rg.addColorStop(0.7, rgba(col, 0.95)); rg.addColorStop(1, rgba(mixArr(col, [20, 30, 30], 0.25), 0.92));
      ctx.fillStyle = rg; ctx.fill(); ctx.strokeStyle = rgba(mixArr(col, [255, 247, 224], 0.62), 0.88); ctx.lineWidth = 1.5; ctx.stroke();
      if (task.status === 'active' && !reducedMotion) { ctx.beginPath(); ctx.arc(x, y, r + 5 + 2.2 * Math.sin(motionTime * 2.4 + task.index), 0, TAU); ctx.strokeStyle = rgba(col, 0.34); ctx.lineWidth = 1.3; ctx.stroke(); }
      if (task.status === 'blocked') { ctx.beginPath(); ctx.arc(x, y, r + 5, 0, TAU); ctx.strokeStyle = rgba(col, 0.72); ctx.lineWidth = 1.5; ctx.setLineDash([2.5, 3.5]); ctx.stroke(); ctx.setLineDash([]); }
    } else if (task.status === 'paused') {
      ctx.fillStyle = rgba(mixArr(col, pal('paper', nf), 0.5), 0.72); ctx.fill(); ctx.strokeStyle = rgba(col, 0.9); ctx.lineWidth = 1.4; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - r * 0.32, y - r * 0.34); ctx.lineTo(x + r * 0.32, y - r * 0.34); ctx.moveTo(x - r * 0.32, y + r * 0.34); ctx.lineTo(x + r * 0.32, y + r * 0.34); ctx.strokeStyle = rgba(nf > 0.5 ? [20, 48, 48] : [255, 246, 228], 0.82); ctx.lineWidth = Math.max(1.4, r * 0.15); ctx.stroke();
    }
    // status glyph at larger radius
    if (r >= 8) {
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = task.status === 'todo' ? rgba(mixArr(col, pal('soft', nf), 0.4), 0.8) : rgba(task.status === 'done' || task.status === 'active' || task.status === 'blocked' ? [255, 249, 234] : [24, 52, 50], 0.95);
      ctx.font = `800 ${Math.round(r * 0.95)}px "Noto Sans SC", "Segoe UI Symbol", sans-serif`;
      const g = task.status === 'done' ? '✓' : task.status === 'blocked' ? '!' : task.status === 'active' ? (task.index % 2 ? '▶' : '◆') : task.status === 'todo' ? '+' : '≈';
      ctx.fillText(g, x, y + 0.8);
    }
    // completion ring for active
    if (r >= 9 && (task.status === 'active' || task.status === 'blocked' || task.status === 'done')) {
      ctx.beginPath(); ctx.arc(x, y, r + 3.3, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(task.progress, 0.02, 1)); ctx.strokeStyle = rgba(nf > 0.5 ? mixArr(col, [255, 247, 224], 0.55) : mixArr(col, [255, 246, 228], 0.3), 0.95); ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.stroke();
    }
    ctx.restore();
    if (it.hovered) { ctx.save(); ctx.beginPath(); ctx.arc(x, y, r + 8, 0, TAU); ctx.strokeStyle = rgba(col, 0.8 * a); ctx.lineWidth = 1.4; ctx.stroke(); ctx.restore(); }
  }
  // people & small artifact markers near pools (d >= ~1.65)
  const markA = taskA * smooth((d - 1.62) / 0.5);
  if (markA > 0.02) {
    for (const it of taskList) {
      if (it.dimFar < 0.5) continue;
      const { task, x, y, r, col, sc } = it; const a = markA * (d > 2.75 && !it.isFocusTask ? 0.35 : 1);
      ctx.save(); ctx.globalAlpha = a;
      // owner seal
      const p = PEOPLE_BY_ID[task.ownerId]; if (p) {
        const r2 = Math.min(9, 5 + r * 0.22); const px = x + r * 0.82, py = y - r * 0.82;
        ctx.beginPath(); ctx.arc(px, py, r2, 0, TAU); ctx.fillStyle = rgba(nf > 0.5 ? mixArr(hexRgb(p.color), [255, 244, 220], 0.25) : hexRgb(p.color), 0.96); ctx.fill(); ctx.strokeStyle = rgba(pal('paper', nf), 0.9); ctx.lineWidth = 1.4; ctx.stroke();
        if (r2 >= 6.5) { ctx.fillStyle = nf > 0.5 ? '#102A2A' : '#FFF6E8'; ctx.font = `700 ${Math.round(r2 * 1.12)}px "Noto Sans SC", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(p.initials, px, py + 0.5); }
      }
      // evidence crystals orbiting
      const evs = task.evidence.map((id) => data.evidenceById[id]).filter(Boolean);
      evs.slice(0, 4).forEach((ev, i) => {
        const ang = -PI / 2 - 0.55 + i * 0.42; const dx = x + Math.cos(ang) * (r + 10), dy = y + Math.sin(ang) * (r + 10) * 0.72;
        drawCrystal(dx, dy, Math.min(5.2, 3.1 + r * 0.12), ev.strength, nf, a, 0.85);
      });
      // document flags
      const dcs = task.docs.map((id) => data.docById[id]).filter(Boolean);
      dcs.slice(0, 2).forEach((dc, i) => {
        const dx = x + r + 11 + i * 8, dy = y + 3 + i * 2; drawDocGlyph(dx, dy, 4.2, dc.status, nf, a, 0.9);
      });
      // agents orbit arcs
      const ags = task.agents.map((id) => data.agentById[id]).filter(Boolean);
      for (const ag of ags) {
        const meta = AGENT_BY_ID[ag.agentId]; if (!meta) continue;
        const ac = hexRgb(meta.color); const activeAg = ag.status === 'running';
        ctx.save(); ctx.globalAlpha = a * (ag.status === 'waiting' ? 0.55 : 0.9);
        ctx.beginPath(); ctx.arc(x, y, r + 15.5, -0.9, 0.55 + (activeAg ? 0.35 * Math.sin(motionTime * 2 + task.index) : 0)); ctx.strokeStyle = rgba(ac, activeAg ? 0.88 : 0.5); ctx.lineWidth = activeAg ? 1.7 : 1.2; ctx.setLineDash(activeAg ? [] : [2, 4]); ctx.stroke(); ctx.setLineDash([]);
        const ang = -0.9 + ((activeAg ? motionTime * 0.8 : 0.3) % 1.45); ctx.beginPath(); ctx.arc(x + Math.cos(ang) * (r + 15.5), y + Math.sin(ang) * (r + 15.5), 2.8, 0, TAU); ctx.fillStyle = rgba(ac, 0.98); ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }
  }
  // task labels (d>=1.55)
  const lblA = taskA * smooth((d - 1.52) / 0.4); 
  if (lblA > 0.02) {
    for (const it of taskList) {
      const { task, x, y, r, col, isFocusTask, isFocusStage } = it;
      if (!isFocusStage && d >= 1.95) continue;
      if (it.dimFar < 0.5) continue;
      const a = lblA * (d > 2.75 && !isFocusTask ? 0.3 : 1) * (isFocusStage ? 1 : 0.7) * (it.hovered ? 1 : 0.94);
      const title = task.title;
      ctx.save(); ctx.globalAlpha = a;
      ctx.font = '600 11.5px "Noto Sans SC", sans-serif';
      const maxW = d >= 2 ? 200 : 132; const lh = 16.2; const maxLines = d >= 2 ? 3 : 2;
      // wrap calculation
      const lines = smartLines(title, maxW, maxLines);
      let tx, ty, align; 
      const preferRight = x + r + 14 + maxW * 0.82 < W - 120;
      if (preferRight) { tx = x + r + 13; ty = y - 3 - (lines.length - 1) * lh / 2; align = 'left'; } else { tx = x - r - 13; ty = y - 3 - (lines.length - 1) * lh / 2; align = 'right'; }
      ctx.textAlign = align; ctx.textBaseline = 'middle';
      // halo for readability
      for (let li = 0; li < lines.length; li++) { ctx.lineWidth = 4.2; ctx.strokeStyle = rgba(pal('paper', nf), nf > 0.5 ? 0.78 : 0.86); ctx.strokeText(lines[li], tx, ty + li * lh); }
      ctx.fillStyle = rgba(pal('ink', nf), task.status === 'todo' ? 0.74 : 0.96);
      for (let li = 0; li < lines.length; li++) ctx.fillText(lines[li], tx, ty + li * lh);
      // status meta small
      if (d >= 2.05) {
        ctx.font = '700 11px "Noto Sans SC", sans-serif'; const meta = task.stateLabel || TASK_STATUS_CN[task.status];
        const my = ty + lines.length * lh + 1;
        ctx.lineWidth = 3.4; ctx.strokeStyle = rgba(pal('paper', nf), nf > 0.5 ? 0.8 : 0.86); ctx.strokeText(meta, tx, my);
        ctx.fillStyle = rgba(task.status === 'blocked' ? pal('accent', nf) : task.status === 'active' ? pal('gold', nf) : pal('soft', nf), 0.96); ctx.fillText(meta, tx, my);
      }
      ctx.restore();
    }
  }
  // hit regions: tasks and stages
  const stageHits = [];
  for (const sl of lay.stageLayout) {
    const hitR = Math.min(sl.rtDays * cam.s, 1000); const hitRU = sl.ru * UP;
    stageHits.push({ kind: 'stage', id: sl.st.id, x: X(sl.tMid), y: Y(sl.uMid), rx: hitR, ry: hitRU, d });
  }
  // add stages before tasks so tasks take priority in pickAt reverse search; scene.hits order = neighbors, artifacts, stages, tasks
  scene.hits = scene.hits.filter((h) => h.kind === 'neighbor');
  scene.hits.push(...stageHits);
  for (const it of taskList) scene.hits.push({ kind: 'task', id: it.task.id, x: it.x, y: it.y, r: it.r + (d >= 1.5 ? 11 : 6), d });
  // store task points for hover/artifacts
  scene.taskScreens = {}; for (const it of taskList) scene.taskScreens[it.task.id] = { x: it.x, y: it.y, r: it.r, col: it.col, sc: it.sc };
}
function drawCrystal(x, y, r, strength, nf, alpha, scale = 1) {
  ctx.save(); ctx.translate(x, y); ctx.globalAlpha = alpha;
  const rr = r * scale;
  if (strength === 'unknown') {
    ctx.beginPath(); for (let i = 0; i < 6; i++) { const a = -PI / 2 + i * PI / 3; const px = Math.cos(a) * rr, py = Math.sin(a) * rr * 1.15; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); } ctx.closePath();
    ctx.fillStyle = rgba(nf > 0.5 ? [255, 196, 110] : [255, 245, 224], 0.14 + 0.1 * (1 - nf)); ctx.fill();
    ctx.setLineDash([rr * 0.38, rr * 0.32]); ctx.strokeStyle = rgba(nf > 0.5 ? [255, 199, 120] : [178, 112, 40], 0.95); ctx.lineWidth = Math.max(1.2, rr * 0.14); ctx.stroke(); ctx.setLineDash([]);
    if (rr >= 9) { ctx.fillStyle = rgba(nf > 0.5 ? [255, 214, 150] : [164, 100, 36], 0.96); ctx.font = `700 ${Math.round(rr * 1.1)}px Georgia, serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('?', 0, 0.5); }
  } else {
    const partial = strength === 'partial';
    const base = nf > 0.5 ? (partial ? [255, 198, 112] : [255, 224, 148]) : (partial ? [222, 152, 58] : [239, 178, 66]);
    const light = nf > 0.5 ? [255, 246, 214] : [255, 247, 224];
    const deep = nf > 0.5 ? [214, 126, 60] : [168, 96, 30];
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, rr * 3.1);
    glow.addColorStop(0, rgba(base, 0.34)); glow.addColorStop(0.5, rgba(base, 0.1)); glow.addColorStop(1, rgba(base, 0));
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, 0, rr * 3.1, 0, TAU); ctx.fill();
    const V = [[0, -1.38 * rr], [0.82 * rr, -0.42 * rr], [0.62 * rr, 0.74 * rr], [0, 1.38 * rr], [-0.62 * rr, 0.74 * rr], [-0.82 * rr, -0.42 * rr]];
    const poly = new Path2D(); poly.moveTo(V[0][0], V[0][1]); for (let i = 1; i < 6; i++) poly.lineTo(V[i][0], V[i][1]); poly.closePath();
    const g = ctx.createLinearGradient(-rr, -rr * 1.3, rr * 0.7, rr * 1.3); g.addColorStop(0, rgba(light, partial ? 0.72 : 0.98)); g.addColorStop(0.42, rgba(base, 0.96)); g.addColorStop(1, rgba(deep, partial ? 0.72 : 0.95));
    ctx.fillStyle = g; ctx.fill(poly);
    if (partial) {
      // half-filled gem: lower half remains translucent / unproven
      const low = new Path2D(); low.moveTo(V[1][0] * 0.8, 0.02 * rr); low.lineTo(0.42 * rr, -0.06 * rr); low.lineTo(-0.42 * rr, -0.06 * rr); low.lineTo(V[5][0] * 0.8, 0.02 * rr); low.lineTo(V[4][0], V[4][1]); low.lineTo(V[3][0], V[3][1]); low.lineTo(V[2][0], V[2][1]); low.closePath();
      ctx.fillStyle = rgba(nf > 0.5 ? [26, 52, 52] : [120, 88, 50], 0.62); ctx.fill(low);
      ctx.strokeStyle = rgba(light, 0.5); ctx.lineWidth = Math.max(0.9, rr * 0.07); ctx.beginPath(); ctx.moveTo(-rr * 0.64, 0.02 * rr); ctx.lineTo(0, -0.06 * rr); ctx.lineTo(rr * 0.64, 0.02 * rr); ctx.stroke();
    } else {
      ctx.beginPath(); ctx.moveTo(V[0][0], V[0][1]); ctx.lineTo(V[1][0], V[1][1]); ctx.lineTo(-0.06 * rr, 0.16 * rr); ctx.lineTo(V[5][0], V[5][1]); ctx.closePath(); ctx.fillStyle = rgba([255, 252, 236], 0.44); ctx.fill();
    }
    // facet ridges
    ctx.strokeStyle = rgba(partial ? base : light, partial ? 0.55 : 0.72); ctx.lineWidth = Math.max(0.9, rr * 0.075); ctx.beginPath();
    ctx.moveTo(V[0][0], V[0][1]); ctx.lineTo(-0.05 * rr, 0.18 * rr); ctx.lineTo(V[3][0], V[3][1]); ctx.moveTo(V[1][0], V[1][1]); ctx.lineTo(-0.05 * rr, 0.18 * rr); ctx.lineTo(V[5][0], V[5][1]); ctx.moveTo(V[2][0], V[2][1]); ctx.lineTo(-0.05 * rr, 0.18 * rr); ctx.lineTo(V[4][0], V[4][1]); ctx.stroke();
    ctx.strokeStyle = rgba(partial ? base : light, 0.95); ctx.lineWidth = Math.max(1.1, rr * 0.12); ctx.lineJoin = 'round'; ctx.stroke(poly);
    ctx.fillStyle = rgba([255, 255, 245], 0.9); ctx.beginPath(); ctx.arc(-0.26 * rr, -0.62 * rr, Math.max(1.2, rr * 0.11), 0, TAU); ctx.fill();
  }
  ctx.restore();
}
function drawDocGlyph(x, y, s, status, nf, alpha, scale = 1) {
  ctx.save(); ctx.translate(x, y); ctx.globalAlpha = alpha; const w = s * 1.5 * scale, h = s * 2 * scale;
  const paper = nf > 0.5 ? [246, 226, 190] : [255, 249, 235]; const ink = nf > 0.5 ? [32, 54, 52] : [70, 64, 50]; const edge = status === 'approved' ? (nf > 0.5 ? [90, 224, 186] : [12, 138, 110]) : status === 'review' ? (nf > 0.5 ? [255, 198, 110] : [184, 120, 30]) : (nf > 0.5 ? [176, 190, 196] : [120, 135, 128]);
  // folded page
  ctx.beginPath(); ctx.moveTo(-w / 2, -h / 2); ctx.lineTo(w / 2 - w * 0.32, -h / 2); ctx.lineTo(w / 2, -h / 2 + h * 0.32); ctx.lineTo(w / 2, h / 2); ctx.lineTo(-w / 2, h / 2); ctx.closePath();
  ctx.fillStyle = rgba(paper, 0.95); ctx.fill(); ctx.strokeStyle = rgba(edge, 0.95); ctx.lineWidth = Math.max(1, 1.1 * scale); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(w / 2 - w * 0.32, -h / 2); ctx.lineTo(w / 2 - w * 0.32, -h / 2 + h * 0.32); ctx.lineTo(w / 2, -h / 2 + h * 0.32); ctx.strokeStyle = rgba(edge, 0.8); ctx.lineWidth = Math.max(0.8, 0.9 * scale); ctx.stroke();
  if (s * scale >= 6) { ctx.beginPath(); for (let i = 0; i < 3; i++) { ctx.moveTo(-w * 0.28, -h * 0.12 + i * h * 0.17); ctx.lineTo(w * (i === 2 ? 0.06 : 0.24), -h * 0.12 + i * h * 0.17); } ctx.strokeStyle = rgba(ink, 0.62); ctx.lineWidth = Math.max(0.8, 1 * scale); ctx.stroke(); }
  ctx.restore();
}

// -------- drawing: grain layer ----------
function drawGrain(nf, d, lay, alpha, now) {
  const grainA = alpha * smooth((d - 2.22) / 0.62); if (grainA <= 0.01) return;
  const taskId = lay.taskId; const tp = lay.taskPoints[taskId]; if (!tp) return;
  const task = tp.task; const need = lay.need; const sl = tp.sl;
  const sx0 = X(tp.t), sy0 = Y(tp.u); if (sx0 < -100 || sx0 > W + 100 || sy0 < -100 || sy0 > H + 100) return;
  const cF = needInk(need, nf); const sc = stageInk(need, sl.k, nf);
  const P = (dt, du) => ({ x: X(tp.t + dt), y: Y(tp.u + du) });
  scene.artifacts = [];
  ctx.save(); ctx.globalAlpha = grainA;
  // orbit halo rings around task
  const baseR = Math.min(W, H) * 0.115; // decorative concentric ellipses
  ctx.save(); ctx.translate(sx0, sy0);
  for (let i = 0; i < 3; i++) {
    const rx = (170 + i * 58) * (W / 1440); const ry = (74 + i * 24) * (H / 900);
    ctx.beginPath(); ctx.ellipse(0, 6, rx, ry, 0, 0, TAU); ctx.strokeStyle = rgba(mixArr(sc, [255, 244, 220], 0.4), 0.10 + 0.04 * i); ctx.lineWidth = 1; ctx.setLineDash(i === 1 ? [2, 6] : [12, 8]); ctx.lineDashOffset = motionTime * (i % 2 ? 6 : -5); ctx.stroke();
  }
  ctx.setLineDash([]); ctx.restore();
  const evs = task.evidence.map((id) => data.evidenceById[id]).filter(Boolean);
  const dcs = task.docs.map((id) => data.docById[id]).filter(Boolean);
  const ags = task.agents.map((id) => data.agentById[id]).filter(Boolean);
  const deps = [];
  // internal deps first (only earlier tasks), then cross deps
  for (const depIdx of task.deps) { const src = data.tasks.find((t) => t.needId === need.id && t.index === depIdx && t.id !== task.id); const srcTask = data.taskById[`${need.id}-t${depIdx}`]; if (srcTask && srcTask.id !== task.id) deps.push({ kind: 'internal', task: srcTask, label: srcTask.title, needId: need.id }); }
  for (const cd of task.crossDeps) { if (cd.toTaskId === task.id) { const srcTask = data.taskById[cd.fromTaskId]; if (srcTask) deps.push({ kind: 'cross', task: srcTask, label: srcTask.title, needId: cd.fromNeedId, cd, dir: 'in', linkKind: cd.kind }); } else if (cd.fromTaskId === task.id) { const tgtTask = data.taskById[cd.toTaskId]; if (tgtTask) deps.push({ kind: 'cross', task: tgtTask, label: tgtTask.title, needId: cd.toNeedId, cd, dir: 'out', linkKind: cd.kind }); } }
  const shownDeps = deps.slice(0, 3); const hiddenDeps = deps.length - shownDeps.length;
  // ---- dependency inflow channels (drawn first, underneath)
  shownDeps.forEach((dep, i) => {
    const isOut = dep.dir === 'out';
    const pos = isOut ? { dt: 4.6 + 0.15 * (i % 2), du: 0.12 - i * 0.132 } : { dt: -(4.65 + 0.16 * (i % 2)), du: -0.12 + i * 0.132 };
    const p1w = isOut ? { dt: 4.6 + 0.1 * i, du: 0.06 + i * 0.14 } : pos;
    const p1 = { x: X(tp.t + p1w.dt), y: Y(tp.u + p1w.du) };
    const sCol = dep.kind === 'cross' ? needInk(data.needById[dep.needId], nf) : sc;
    const tgt = isOut ? null : { x: sx0 - 18, y: sy0 + (i - 1) * 8 };
    const src = isOut ? { x: sx0 + 20, y: sy0 - 4 } : p1;
    const ctrl1 = isOut ? { x: sx0 + (p1.x - sx0) * 0.5, y: sy0 + 4 } : { x: p1.x + (tgt.x - p1.x) * 0.5, y: p1.y + 26 };
    const ctrl2 = isOut ? { x: sx0 + (p1.x - sx0) * 0.7, y: p1.y - 12 } : { x: tgt.x - 70, y: tgt.y + 6 };
    const from = isOut ? src : p1, to = isOut ? p1 : tgt;
    ctx.save(); ctx.lineCap = 'round';
    const grad = ctx.createLinearGradient(from.x, from.y, to.x, to.y); grad.addColorStop(0, rgba(sCol, 0.82)); grad.addColorStop(1, rgba(cF, 0.9));
    ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.bezierCurveTo(ctrl1.x, ctrl1.y, ctrl2.x, ctrl2.y, to.x, to.y);
    ctx.strokeStyle = rgba(mixArr(sCol, cF, 0.4), 0.14); ctx.lineWidth = 7; ctx.stroke(); ctx.strokeStyle = grad; ctx.lineWidth = 1.9; ctx.stroke();
    if (!reducedMotion) { ctx.setLineDash([3, 8]); ctx.lineDashOffset = isOut ? -motionTime * 24 : motionTime * 24; ctx.strokeStyle = rgba([255, 248, 228], 0.7); ctx.lineWidth = 1.2; ctx.stroke(); ctx.setLineDash([]); }
    const ang = Math.atan2(to.y - ctrl2.y, to.x - ctrl2.x);
    drawArrowHead(to.x, to.y, ang, 8, rgba(isOut ? sCol : cF, 0.96));
    // token node
    ctx.beginPath(); ctx.arc(p1.x, p1.y, 6.2, 0, TAU); ctx.fillStyle = rgba(pal('paper', nf), 0.94); ctx.fill(); ctx.strokeStyle = rgba(sCol, 0.95); ctx.lineWidth = 1.8; ctx.stroke();
    ctx.beginPath(); ctx.arc(p1.x, p1.y, 2.4, 0, TAU); ctx.fillStyle = rgba(sCol, 0.95); ctx.fill();
    ctx.restore();
    // dependency label to the left of token (or right for outgoing)
    const srcNeed = dep.kind === 'cross' ? data.needById[dep.needId] : null;
    ctx.save(); ctx.globalAlpha = grainA * 0.98;
    const tx = p1.x - 16, alignRight = true; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    const head = dep.kind === 'cross' ? `${dep.dir === 'out' ? '流出 →' : '流入 ←'} ${srcNeed.short} · ${dep.dir === 'out' ? '由本任务供给' : (dep.linkKind === 'depends' ? '上游依赖' : dep.linkKind === 'informs' ? '上游输入' : '上游供给')}` : `前置支流 · ${data.stageById[dep.task.stageId].name}`;
    ctx.font = '700 10px "Noto Sans SC", sans-serif'; ctx.fillStyle = rgba(sCol, 0.98);
    ctx.lineWidth = 3.6; ctx.strokeStyle = rgba(pal('paper', nf), 0.82); ctx.strokeText(head, tx, p1.y - 10); ctx.fillText(head, tx, p1.y - 10);
    ctx.font = '600 11.5px "Noto Sans SC", sans-serif'; ctx.fillStyle = rgba(pal('ink', nf), 0.94);
    const lines = smartLines(dep.label, 188, 2);
    // halo + text right aligned; for lines we draw each ending at tx
    lines.forEach((ln, li) => { ctx.lineWidth = 4; ctx.strokeStyle = rgba(pal('paper', nf), 0.84); ctx.strokeText(ln, tx, p1.y + 5 + li * 15); ctx.fillStyle = rgba(pal('ink', nf), 0.95); ctx.fillText(ln, tx, p1.y + 5 + li * 15); });
    ctx.restore();
    scene.artifacts.push({ kind: dep.kind === 'cross' ? 'dep' : 'dep-internal', id: dep.task.id, x: p1.x, y: p1.y, r: Math.max(18, 52), key: dep.kind === 'cross' ? `dep:${dep.task.id}` : null, clickable: dep.kind === 'cross', payload: dep, title: dep.label, sub: head, hint: dep.kind === 'cross' ? '单击 · 沿依赖迁移到上游任务' : '同一需求内的前置任务支流', note: dep.cd ? dep.cd.note : null });
  });
  if (hiddenDeps > 0) {
    ctx.save(); ctx.globalAlpha = grainA * 0.8; ctx.font = '600 10.5px "Noto Sans SC", sans-serif'; ctx.textAlign = 'left'; ctx.fillStyle = rgba(pal('soft', nf), 0.9);
    const hx = clamp(sx0 - 4.65 * cam.s - 190, 24, W); const hy = clamp(sy0 - 0.2 * UP, 120, H - 150); ctx.fillText(`另有 ${hiddenDeps} 条依赖支流 · 可在注记中查看`, hx, hy); ctx.restore();
  }
  // ---- evidence crystals on upper arc
  const evN = evs.length;
  evs.forEach((ev, i) => {
    const EV_ANG = { 1: [-1.57], 2: [-2.24, -0.92], 3: [-2.64, -1.57, -0.52], 4: [-2.72, -1.98, -1.16, -0.42] };
    const angles = EV_ANG[Math.min(4, evN)] || EV_ANG[4]; const theta = angles[i % angles.length];
    const radiusT = evN >= 3 ? 3.25 : 3.05; const dt = Math.cos(theta) * radiusT; const du = Math.sin(theta) * (evN >= 3 ? 0.385 : 0.335) - 0.045;
    const p = P(dt, du);
    const col = ev.strength === 'unknown' ? (nf > 0.5 ? [255, 198, 120] : [180, 112, 40]) : ev.strength === 'partial' ? (nf > 0.5 ? [255, 208, 132] : [214, 142, 42]) : (nf > 0.5 ? [255, 232, 166] : [219, 150, 46]);
    const rr = evN > 3 ? 15 : 18;
    // glow, crystal, facet
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; const rg = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rr * 3.2); rg.addColorStop(0, rgba(col, 0.28 * grainA)); rg.addColorStop(1, rgba(col, 0)); ctx.fillStyle = rg; ctx.fillRect(p.x - rr * 3.3, p.y - rr * 3.3, rr * 6.6, rr * 6.6); ctx.restore();
    drawCrystal(p.x, p.y, rr, ev.strength, nf, grainA, 1);
    if (ev.strength === 'strong' || ev.strength === 'partial') { // sparkle
      const tw = 0.45 + 0.55 * Math.sin(motionTime * 1.8 + i * 2.1); ctx.save(); ctx.globalAlpha = grainA * tw * 0.9; ctx.fillStyle = rgba([255, 251, 230], 0.95); ctx.beginPath(); ctx.arc(p.x + rr * 0.55, p.y - rr * 0.62, 1.5, 0, TAU); ctx.fill(); ctx.restore();
    }
    // label above
    const raise = (evN === 3 && i === 1) ? 16 : (evN === 4 && i % 2 === 1 ? 13 : 0);
    const above = p.y - rr - 20 - raise; const maxW = evN >= 4 ? 120 : evN === 3 ? 126 : evN === 2 ? 168 : 190;
    ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.font = '700 9.5px "Noto Sans SC", sans-serif'; const tag = `${STRENGTH_CN[ev.strength]} · ${evidenceKindCN(ev.kind)}`;
    ctx.font = '600 11.5px "Noto Sans SC", sans-serif';
    // wrap
    const lines = smartLines(ev.label, maxW, 3);
    // pill backdrop
    let maxLineW = 0; for (const ln of lines) maxLineW = Math.max(maxLineW, ctx.measureText(ln).width);
    ctx.font = '700 9.5px "Noto Sans SC", sans-serif'; maxLineW = Math.max(maxLineW, ctx.measureText(tag).width + 8);
    const bx = p.x - maxLineW / 2 - 8, byTop = above - lines.length * 15.5 - 17; const bw = maxLineW + 16, bh = lines.length * 15.5 + 25;
    roundRectPath(bx, byTop, bw, bh, 8); ctx.fillStyle = rgba(pal('paper', nf), nf > 0.5 ? 0.84 : 0.9); ctx.fill(); ctx.strokeStyle = rgba(col, 0.42); ctx.lineWidth = 1; ctx.stroke();
    ctx.textAlign = 'center'; ctx.fillStyle = rgba(col, 0.98); ctx.font = '700 9.5px "Noto Sans SC", sans-serif'; ctx.fillText(tag, p.x, byTop + 12);
    ctx.font = '600 11.5px "Noto Sans SC", sans-serif'; ctx.fillStyle = rgba(pal('ink', nf), 0.97);
    lines.forEach((ln, li) => ctx.fillText(ln, p.x, byTop + 27 + li * 15.5));
    ctx.restore();
    scene.artifacts.push({ kind: 'evidence', id: ev.id, x: p.x, y: p.y, r: rr + 12, key: `ev:${ev.id}`, clickable: true, payload: ev, title: ev.label, sub: `证据晶体 · ${STRENGTH_CN[ev.strength]} · ${evidenceKindCN(ev.kind)} · ${fmtDateTime(ev.at)}`, hint: ev.by ? `沉淀自 ${PEOPLE_BY_ID[ev.by]?.name || ev.by}` : '尚未取证 · 保留未知', note: null });
  });
  // ---- documents on lower-right arc
  const docAngles = dcs.length === 2 ? [0.30, 0.78] : [0.42];
  dcs.forEach((dc, i) => {
    const theta = docAngles[i] ?? 0.42; const dt = Math.cos(theta) * 4.15 + 0.2; const du = Math.sin(theta) * 0.43 + 0.045;
    const p = P(dt, du);
    const gc = dc.status === 'approved' ? (nf > 0.5 ? [104, 230, 192] : [12, 138, 110]) : dc.status === 'review' ? (nf > 0.5 ? [255, 204, 122] : [190, 124, 34]) : pal('soft', nf);
    // glow card
    ctx.save(); const rg = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 60); rg.addColorStop(0, rgba(gc, 0.14 * grainA)); rg.addColorStop(1, rgba(gc, 0)); ctx.fillStyle = rg; ctx.fillRect(p.x - 60, p.y - 60, 120, 120); ctx.restore();
    // stacked pages behind
    ctx.save(); ctx.globalAlpha = grainA;
    roundRectPath(p.x - 18 + 5, p.y - 24 + 5, 40, 50, 5); ctx.fillStyle = rgba(mixArr(pal('paper', nf), gc, 0.14), 0.75); ctx.fill(); ctx.strokeStyle = rgba(gc, 0.38); ctx.lineWidth = 1; ctx.stroke();
    roundRectPath(p.x - 20, p.y - 26, 40, 52, 5); ctx.fillStyle = rgba(nf > 0.5 ? [244, 228, 194] : [255, 250, 236], 0.96); ctx.fill(); ctx.strokeStyle = rgba(gc, 0.9); ctx.lineWidth = 1.4; ctx.stroke();
    // corner fold
    ctx.beginPath(); ctx.moveTo(p.x + 20 - 13, p.y - 26); ctx.lineTo(p.x + 20 - 13, p.y - 26 + 13); ctx.lineTo(p.x + 20, p.y - 26 + 13); ctx.closePath(); ctx.fillStyle = rgba(gc, 0.32); ctx.fill(); ctx.strokeStyle = rgba(gc, 0.8); ctx.lineWidth = 1; ctx.stroke();
    // type text on glyph
    ctx.fillStyle = rgba(nf > 0.5 ? [24, 52, 50] : [72, 58, 40], 0.95); ctx.font = '900 15px "Noto Serif SC", "Noto Sans SC", serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(Array.from(dc.type)[0] || '文', p.x, p.y - 1);
    ctx.font = '700 7px Bahnschrift, sans-serif'; ctx.fillStyle = rgba(gc, 0.95); ctx.fillText('FOLIO', p.x, p.y + 17);
    ctx.restore();
    // label right
    const lx = p.x + 32; const maxW = Math.min(172, W - lx - 132); ctx.save(); ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.font = '700 9.5px "Noto Sans SC", sans-serif'; const stCn = (dc.statusLabel || '版本未知'); const tag = `文档浮标 · ${dc.type} · ${stCn}`;
    ctx.font = '600 11.5px "Noto Sans SC", sans-serif'; const lines = smartLines(dc.title, Math.max(100, maxW), 3);
    let lw = 0; for (const ln of lines) lw = Math.max(lw, ctx.measureText(ln).width); ctx.font = '700 9.5px "Noto Sans SC", sans-serif'; lw = Math.max(lw, ctx.measureText(tag).width);
    const top = p.y - 6 - lines.length * 7.8 - 6; roundRectPath(lx - 8, top, lw + 16, lines.length * 15.5 + 24, 8); ctx.fillStyle = rgba(pal('paper', nf), nf > 0.5 ? 0.72 : 0.88); ctx.fill(); ctx.strokeStyle = rgba(gc, 0.34); ctx.lineWidth = 1; ctx.stroke();
    ctx.textAlign = 'left'; ctx.fillStyle = rgba(gc, 0.98); ctx.font = '700 9.5px "Noto Sans SC", sans-serif'; ctx.fillText(tag, lx, top + 11.5);
    ctx.font = '600 11.5px "Noto Sans SC", sans-serif'; ctx.fillStyle = rgba(pal('ink', nf), 0.97); lines.forEach((ln, li) => ctx.fillText(ln, lx, top + 27 + li * 15.5));
    ctx.restore();
    scene.artifacts.push({ kind: 'doc', id: dc.id, x: p.x, y: p.y, r: 36, key: `doc:${dc.id}`, clickable: true, payload: dc, title: dc.title, sub: `文档浮标 · ${dc.type} · ${stCn} · 更新于 ${fmtDateTime(dc.updatedAt)}`, hint: '随任务沉淀的交付物', note: null });
  });
  // ---- agent activity on lower-left arc
  const agN = ags.length;
  ags.forEach((ag, i) => {
    const meta = AGENT_BY_ID[ag.agentId]; if (!meta) return; const ac = hexRgb(meta.color);
    const theta = Math.PI * (0.58 + (agN > 1 ? (i / (agN - 1)) * 0.2 : 0.1)); // 104°..140° downward-left
    const dt = Math.cos(theta) * (3.6 + 0.2 * i); const du = Math.abs(Math.sin(theta)) * 0.43 + 0.04;
    const p = P(dt, du);
    ctx.save(); ctx.globalAlpha = grainA;
    // orbit rings
    const rr = 21;
    const rg = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 58); rg.addColorStop(0, rgba(ac, ag.status === 'running' ? 0.24 : 0.1)); rg.addColorStop(1, rgba(ac, 0)); ctx.fillStyle = rg; ctx.fillRect(p.x - 60, p.y - 60, 120, 120);
    for (let ring = 0; ring < 2; ring++) { ctx.beginPath(); ctx.arc(p.x, p.y, rr + ring * 7, 0, TAU); ctx.strokeStyle = rgba(ac, ring === 0 ? 0.6 : 0.24); ctx.lineWidth = ring === 0 ? 1.4 : 1; ctx.setLineDash(ring === 0 ? (ag.status === 'running' ? [] : [2, 4]) : [1, 5]); ctx.stroke(); }
    ctx.setLineDash([]);
    // nucleus
    ctx.beginPath(); ctx.arc(p.x, p.y, 11, 0, TAU); ctx.fillStyle = rgba(mixArr(ac, [255, 248, 228], 0.32), 0.96); ctx.fill(); ctx.strokeStyle = rgba(ac, 0.9); ctx.lineWidth = 1.4; ctx.stroke();
    ctx.fillStyle = rgba(nf > 0.5 ? [16, 40, 40] : [28, 40, 34], 0.96); ctx.font = '700 12px "Noto Serif SC", "Segoe UI Symbol", serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(meta.glyph, p.x, p.y + 0.6);
    // traveling beads on orbit
    if (ag.status === 'running' || ag.status === 'done') {
      for (let b = 0; b < 3; b++) {
        const ang = motionTime * (ag.status === 'running' ? 0.9 : 0.25) + b * TAU / 3 + i * 1.2;
        const rr2 = rr + (b % 2) * 7; ctx.beginPath(); ctx.arc(p.x + Math.cos(ang) * rr2, p.y + Math.sin(ang) * rr2, b === 0 ? 3 : 2.1, 0, TAU); ctx.fillStyle = rgba(mixArr(ac, [255, 250, 232], 0.35), ag.status === 'running' ? 0.95 : 0.6); ctx.fill();
      }
    }
    // trajectory comet tail toward task center (curved)
    const s0 = { x: p.x, y: p.y }, e0 = { x: sx0 - 8, y: sy0 + 8 };
    ctx.beginPath(); ctx.moveTo(s0.x, s0.y); ctx.quadraticCurveTo(lerp(s0.x, e0.x, 0.45), s0.y + 22, e0.x, e0.y); ctx.strokeStyle = rgba(ac, ag.status === 'waiting' ? 0.22 : 0.42); ctx.lineWidth = 1.5; ctx.setLineDash(ag.status === 'running' ? [2, 6] : [1.5, 7]); ctx.lineDashOffset = -motionTime * (ag.status === 'running' ? 18 : 0); ctx.stroke(); ctx.setLineDash([]);
    ctx.restore();
    // label below
    ctx.save(); ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; const lx = p.x - 30;
    ctx.font = '700 11px "Noto Sans SC", sans-serif'; const stCn = ag.statusLabel || '状态未知'; const head = `${meta.name} ${meta.latin} · ${meta.role} · ${stCn}`;
    ctx.font = '600 11px "Noto Sans SC", sans-serif'; const maxW = 230; const lines = smartLines(ag.summary, maxW, 3);
    let mw = 0; ctx.font = '700 10.5px "Noto Sans SC", sans-serif'; mw = ctx.measureText(head).width; ctx.font = '600 11px "Noto Sans SC", sans-serif'; for (const ln of lines) mw = Math.max(mw, ctx.measureText(ln).width);
    const bx = clamp(p.x - mw / 2, 16, W - mw - 100); const bh = 19 + lines.length * 15.5 + 9; const by = Math.min(H - 124 - bh, p.y + 34);
    roundRectPath(bx - 10, by, mw + 20, bh, 9); ctx.fillStyle = rgba(pal('paper', nf), nf > 0.5 ? 0.72 : 0.88); ctx.fill(); ctx.strokeStyle = rgba(ac, 0.34); ctx.lineWidth = 1; ctx.stroke();
    ctx.textAlign = 'left'; ctx.fillStyle = rgba(mixArr(ac, pal('ink', nf), 0.25), 0.98); ctx.font = '700 10.5px "Noto Sans SC", sans-serif'; ctx.fillText(head, bx, by + 16);
    ctx.fillStyle = rgba(pal('ink', nf), 0.95); ctx.font = '600 11px "Noto Sans SC", sans-serif'; lines.forEach((ln, li) => ctx.fillText(ln, bx, by + 33 + li * 15.5));
    ctx.restore();
    scene.artifacts.push({ kind: 'agent', id: ag.id, x: p.x, y: p.y, r: 26, key: `ag:${ag.id}`, clickable: true, payload: ag, title: `${meta.name} ${meta.latin} · ${meta.role}`, sub: `Agent 轨迹 · ${stCn} · ${fmtClock(ag.at)} SGT`, hint: ag.summary, note: null });
  });
  // owner token & prompt for empty task
  if (evs.length + dcs.length + ags.length === 0) {
    ctx.save(); ctx.textAlign = 'center'; ctx.fillStyle = rgba(pal('soft', nf), 0.9); ctx.font = '600 13px "Noto Sans SC", sans-serif'; ctx.fillText('这片河床尚未沉积证据与文档 —— 待发源。', sx0, sy0 - 120); ctx.restore();
  }
  // owner tag near task (small, at upper right of pool)
  const pOwner = PEOPLE_BY_ID[task.ownerId]; if (pOwner) {
    ctx.save(); const rr = 13; const ox = sx0 - 1, oy = sy0 - rr - 17; ctx.globalAlpha = grainA * 0.95;
    ctx.beginPath(); ctx.arc(ox, oy, rr + 4, 0, TAU); ctx.fillStyle = rgba(pal('paper', nf), 0.86); ctx.fill(); ctx.strokeStyle = rgba(pal('ink', nf), 0.16); ctx.lineWidth = 1; ctx.stroke();
    ctx.beginPath(); ctx.arc(ox, oy, rr, 0, TAU); ctx.fillStyle = rgba(hexRgb(pOwner.color), 0.96); ctx.fill(); ctx.fillStyle = '#FFF6E8'; ctx.font = '700 13px "Noto Sans SC", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(pOwner.initials, ox, oy + 0.7);
    ctx.restore();
  }
  ctx.restore();
}
function evidenceKindCN(k) { return { survey: '一线访谈', review: '评审结论', test: '验证测试', log: '运行日志', signoff: '签署确认', metric: '指标读数', unknown: '未证实假设' }[k] || '证据'; }

// -------- drawing: event pulses ----------
function eventAnchor(ev) {
  // returns list of {x,y} for event visual, using current layout state
  const d = cam.d; const need = data.needById[ev.needId]; if (!need) return [];
  if (ev.kind === 'reschedule') {
    const ts = rel(need.start), te = rel(need.due);
    if (d < 0.55) { return need.ghosts.map((g) => ({ x: X(rel(g.due)), y: Y(macroLatAt(need, rel(g.due))) })).concat([{ x: X(te), y: Y(macroLatAt(need, te)) }]); }
  }
  // task target
  let taskId = ev.taskId || need.defaultTaskId; const task = data.taskById[taskId];
  if (!task) return [];
  if (d < 0.55) { const tm = rel((task.start + task.end) / 2); return [{ x: X(tm), y: Y(macroLatAt(need, tm)) }]; }
  if (d < 1.4) { return [{ x: X(rel((task.start + task.end) / 2)), y: Y(macroLatAt(need, rel((task.start + task.end) / 2)) + (d < 0.55 ? 0 : 0)) }]; }
  // basin scene if focused need matches
  if (focus.needId === need.id) { const lay = computeScene(d); const tp = lay.taskPoints[task.id]; if (tp) return [{ x: X(tp.t), y: Y(tp.u) }]; }
  const tm = rel((task.start + task.end) / 2); return [{ x: X(tm), y: Y(macroLatAt(need, tm)) }];
}
function drawEventPulse(nf, now) {
  if (!eventPulse) return;
  const elapsed = now - eventPulse.start; if (elapsed > eventPulse.duration) { eventPulse = null; return; }
  const fade = 1 - smooth((elapsed - eventPulse.duration * 0.62) / (eventPulse.duration * 0.38));
  const ev = eventPulse.ev; const pts = eventAnchor(ev); if (!pts.length) return;
  ctx.save();
  for (let pi = 0; pi < pts.length; pi++) {
    const p = pts[pi]; if (p.x < -30 || p.x > W + 30 || p.y < 70 || p.y > H - 50) continue;
    for (let k = 0; k < 3; k++) {
      const ph = ((elapsed / 1000 * 0.72 + k * 0.33) % 1); const rad = 14 + ph * 84; const al = (1 - ph) * fade * 0.8;
      ctx.beginPath(); ctx.arc(p.x, p.y, rad, 0, TAU); ctx.strokeStyle = rgba(nf > 0.5 ? [255, 194, 112] : [211, 72, 42], al); ctx.lineWidth = 2.1 - ph * 1.2; ctx.stroke();
    }
    // sparkle cross
    ctx.save(); ctx.globalAlpha = fade; ctx.strokeStyle = rgba(nf > 0.5 ? [255, 232, 184] : [255, 244, 220], 0.9); ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(p.x - 8, p.y); ctx.lineTo(p.x + 8, p.y); ctx.moveTo(p.x, p.y - 8); ctx.lineTo(p.x, p.y + 8); ctx.stroke(); ctx.restore();
  }
  // callout label at first visible point
  const p = pts.find((q) => q.x > 100 && q.x < W - 180 && q.y > 110 && q.y < H - 160) || pts[0];
  if (p.x > 40 && p.x < W - 40 && p.y > 90 && p.y < H - 80) {
    const tag = eventPulse.tag;
    ctx.font = '700 11.5px "Noto Sans SC", sans-serif'; const tw = ctx.measureText(tag).width + 24; const bx = clamp(p.x - tw / 2, 18, W - tw - 110), by = clamp(p.y - 86, 84, H - 200);
    ctx.globalAlpha = fade; roundRectPath(bx, by, tw, 26, 13); ctx.fillStyle = nf > 0.5 ? 'rgba(15,43,43,.92)' : '#16312E'; ctx.fill(); ctx.strokeStyle = rgba(nf > 0.5 ? [255, 196, 116] : [255, 178, 118], 0.6); ctx.lineWidth = 1; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(bx + tw / 2 - 5, by + 26); ctx.lineTo(bx + tw / 2, by + 33); ctx.lineTo(bx + tw / 2 + 5, by + 26); ctx.fillStyle = nf > 0.5 ? 'rgba(15,43,43,.92)' : '#16312E'; ctx.fill();
    ctx.fillStyle = '#FFD48F'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(tag, bx + 12, by + 13.5);
  }
  ctx.restore();
}

// -------- drawing: minimap + ruler + scale ----------
function minimapRect() { const w = W < 1360 ? 196 : 218, h = 86; return { x: 24, y: H - 70 - h - 8, w, h }; }
function drawMinimap(nf, now) {
  const r = minimapRect(); const paperC = pal('paper', nf), inkC = pal('ink', nf), softC = pal('soft', nf);
  ctx.save();
  roundRectPath(r.x, r.y, r.w, r.h, 13); ctx.fillStyle = rgba(paperC, nf > 0.5 ? 0.72 : 0.8); ctx.fill(); ctx.strokeStyle = rgba(inkC, nf > 0.5 ? 0.18 : 0.14); ctx.lineWidth = 1; ctx.stroke();
  ctx.font = '700 8.5px Bahnschrift, sans-serif'; ctx.fillStyle = rgba(softC, 0.88); ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillText(`全域罗盘  OVERVIEW  ·  视野 ${Math.round(W / cam.s)} 日`, r.x + 12, r.y + 8);
  const padX = 13, topY = r.y + 23, botY = r.y + r.h - 9;
  const mx = (t) => r.x + padX + ((t - t0r) / spanRel) * (r.w - padX * 2);
  const my = (lat) => lerp(topY, botY, (lat + 0.9) / 1.8);
  // basins background hints
  for (const b of BASINS) { const c = mixArr(BASIN_RGB[b.id].day, BASIN_RGB[b.id].night, nf); ctx.fillStyle = rgba(c, 0.1); ctx.fillRect(r.x + padX + 2, my(b.center) - 5, r.w - padX * 2 - 4, 10); }
  // ribbons
  for (const n of data.needs) {
    const c = needInk(n, nf); const ts = rel(n.start), te = rel(n.due); ctx.beginPath(); ctx.moveTo(mx(ts), my(n.macroLat));
    for (let i = 1; i <= 8; i++) { const t = lerp(ts, te, i / 8); ctx.lineTo(mx(t), my(macroLatAt(n, t))); }
    ctx.strokeStyle = rgba(nf > 0.5 ? mixArr(c, [255, 244, 224], 0.3) : c, n.active ? 0.86 : 0.6); ctx.lineWidth = n.status === 'active' ? 1.9 : n.status === 'completed' ? 1.3 : 1.2; ctx.lineCap = 'round'; if (n.status === 'paused') ctx.setLineDash([1.5, 2.5]); else ctx.setLineDash([]); ctx.stroke();
  }
  ctx.setLineDash([]);
  // now
  const nx = mx(0); ctx.strokeStyle = rgba(pal('accent', nf), 0.72); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(nx, topY - 3); ctx.lineTo(nx, botY + 2); ctx.stroke();
  // focus need marker
  if (focus.needId && data.needById[focus.needId]) { const n = data.needById[focus.needId]; const tm = clamp(0, rel(n.start), rel(n.due)); ctx.beginPath(); ctx.arc(mx(tm), my(n.macroLat), 3, 0, TAU); ctx.fillStyle = rgba(pal('accent', nf), 0.96); ctx.fill(); }
  // viewport
  const half = (W / 2) / cam.s; let x0 = mx(cam.t - half), x1 = mx(cam.t + half); x0 = clamp(x0, r.x + padX - 2, r.x + r.w - padX + 2); x1 = clamp(x1, r.x + padX - 2, r.x + r.w - padX + 2); if (x1 - x0 < 4) { const mid = (x0 + x1) / 2; x0 = mid - 2; x1 = mid + 2; }
  roundRectPath(x0, topY - 6, x1 - x0, botY - topY + 12, 4); ctx.fillStyle = rgba(pal('accent', nf), 0.12); ctx.fill(); ctx.strokeStyle = rgba(pal('accent', nf), 0.9); ctx.lineWidth = 1.3; ctx.stroke();
  // event pulse on minimap
  if (eventPulse) { const ev = eventPulse.ev; const n = data.needById[ev.needId]; if (n) { const ph = ((now - eventPulse.start) / 1000 * 0.8) % 1; ctx.beginPath(); ctx.arc(mx(clamp(0, rel(n.start), rel(n.due))), my(n.macroLat), 3 + ph * 10, 0, TAU); ctx.strokeStyle = rgba(pal('accent', nf), (1 - ph) * 0.85); ctx.lineWidth = 1.5; ctx.stroke(); } }
  ctx.restore();
}
function drawRuler(nf, now) {
  // bottom scrim
  const sc = ctx.createLinearGradient(0, H - 86, 0, H); sc.addColorStop(0, rgba(pal('paper', nf), 0)); sc.addColorStop(0.55, rgba(pal('paper', nf), nf > 0.5 ? 0.52 : 0.58)); sc.addColorStop(1, rgba(pal('paper', nf), nf > 0.5 ? 0.84 : 0.9));
  ctx.fillStyle = sc; ctx.fillRect(0, H - 86, W, 86);
  const x0 = W < 1360 ? 250 : 280, x1 = W - 104; const baseY = H - 30;
  const inkC = pal('ink', nf), softC = pal('soft', nf), accentC = pal('accent', nf);
  ctx.save();
  // baseline
  ctx.strokeStyle = rgba(inkC, 0.2); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x0, baseY); ctx.lineTo(x1, baseY); ctx.stroke();
  const visStart = cam.t - (W / 2 - x0) / cam.s, visEnd = cam.t + (x1 - W / 2) / cam.s;
  const monthNames = ['', '一月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '十一月', '十二月'];
  const nowFrac = (((NOW + 8 * HOUR) % DAY) + DAY) % DAY / DAY; // fraction of SGT day at NOW
  const pxPerMonth = 30.44 * cam.s;
  const tick = (t, big, isMonth, label, sub, align) => {
    const x = X(t); if (x < x0 - 1 || x > x1 + 1) return;
    ctx.strokeStyle = rgba(isMonth ? accentC : inkC, isMonth ? 0.72 : 0.3); ctx.lineWidth = isMonth ? 1.7 : 1;
    ctx.beginPath(); ctx.moveTo(x, baseY - (big ? 10 : 5)); ctx.lineTo(x, baseY + 2); ctx.stroke();
    if (label) {
      if (isMonth) {
        ctx.font = '800 14px "Noto Serif SC", "Noto Sans SC", serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; ctx.fillStyle = rgba(accentC, 0.96); ctx.fillText(label, x + 6, baseY - 11);
        if (sub) { ctx.font = '600 9px Consolas, monospace'; ctx.fillStyle = rgba(softC, 0.88); ctx.textBaseline = 'top'; ctx.fillText(sub, x + 7, baseY + 4); }
      } else {
        ctx.font = big ? '700 11px "Noto Sans SC", sans-serif' : '600 10px Consolas, monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillStyle = rgba(big ? inkC : softC, big ? 0.9 : 0.8); ctx.fillText(label, x, baseY - (big ? 13 : 9));
      }
    }
  };
  if (pxPerMonth > 360) {
    // fine time mode: daily / multi-day ticks with month landmarks
    const steps = [1, 2, 3, 5, 7]; let step = 7; for (const s of steps) { if (s * cam.s >= 46) { step = s; break; } }
    const firstN = Math.ceil((visStart + nowFrac) / step) * step;
    for (let n = firstN; ; n += step) {
      const t = n - nowFrac; if (t > visEnd + 0.01) break;
      const ms = msOf(t); const dl = new Date(ms + 8 * HOUR); const day = dl.getUTCDate(), month = dl.getUTCMonth() + 1;
      const isMonth = day === 1;
      if (isMonth) tick(t, true, true, monthNames[month], `${String(month).padStart(2, '0')}.01`, 'left');
      else tick(t, false, false, step === 1 ? `${day}` : `${month}·${day}`, '', 'center');
      if (step === 1) for (let h = 6; h < 24; h += 6) { /* subtle intra-day ticks */ const tx = X(t + h / 24); if (tx > x0 && tx < x1) { ctx.strokeStyle = rgba(inkC, 0.1); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(tx, baseY - 2); ctx.lineTo(tx, baseY + 1); ctx.stroke(); } }
    }
    // make sure month boundaries between ticks are always present
    for (let m = 0; m < 48; m++) {
      const d0 = new Date(Date.UTC(2026, 5 + m, 1));
      for (let off = -1; off <= 1; off++) {
        const ms = d0.getTime() + off * DAY; if (ms + 8 * HOUR < T0 || ms + 8 * HOUR > T1 + DAY) continue;
        const dl = new Date(ms + 8 * HOUR); if (dl.getUTCDate() !== 1) continue;
        const t = rel(Date.parse(dl.toISOString().slice(0, 10) + 'T00:00:00+08:00')); const x = X(t); if (x < x0 || x > x1) continue;
        if (Math.abs((t - visStart) * cam.s / (step * cam.s) - Math.round((t - visStart) * cam.s / (step * cam.s))) > 0.05) {
          tick(t, true, true, monthNames[dl.getUTCMonth() + 1], `${String(dl.getUTCMonth() + 1).padStart(2, '0')}.01`, 'left');
        }
      }
    }
  } else {
    // landscape time mode: month landmarks + mid-month tick
    for (let m = 0; m < 16; m++) {
      const d0 = new Date(Date.UTC(2026, 6 + m, 1));
      for (let off = -1; off <= 2; off++) {
        const ms = d0.getTime() + off * DAY;
        const iso = new Date(ms + 8 * HOUR).toISOString();
        const day = new Date(ms + 8 * HOUR).getUTCDate(); const dl = new Date(ms + 8 * HOUR);
        if (day === 1) {
          const t = rel(Date.parse(iso.slice(0, 10) + 'T00:00:00+08:00')); if (t < visStart - 1 || t > visEnd + 1) continue;
          tick(t, true, true, monthNames[dl.getUTCMonth() + 1], `${String(dl.getUTCMonth() + 1).padStart(2, '0')}.01`, 'left');
        } else if (day === 15 && pxPerMonth > 120) {
          const t = rel(Date.parse(iso.slice(0, 10) + 'T00:00:00+08:00')); if (t < visStart - 1 || t > visEnd + 1) continue;
          tick(t, false, false, '', '', 'center');
        }
      }
    }
  }
  // now marker
  const nx = X(0);
  if (nx > x0 - 4 && nx < x1 + 4) {
    ctx.strokeStyle = rgba(accentC, 0.95); ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(nx, baseY - 18); ctx.lineTo(nx, baseY + 5); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(nx - 4.5, baseY + 6); ctx.lineTo(nx + 4.5, baseY + 6); ctx.lineTo(nx, baseY + 11); ctx.closePath(); ctx.fillStyle = rgba(accentC, 0.96); ctx.fill();
    const lab = '此刻 16:11'; ctx.font = '700 10px "Noto Sans SC", sans-serif'; const tw = ctx.measureText(lab).width + 12; const bx = clamp(nx - tw / 2, x0, x1 - tw);
    roundRectPath(bx, baseY - 37, tw, 18, 9); ctx.fillStyle = rgba(pal('paper', nf), 0.92); ctx.fill(); ctx.strokeStyle = rgba(accentC, 0.5); ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = rgba(accentC, 0.97); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(lab, bx + tw / 2, baseY - 27.6);
  }
  ctx.restore();
}

// -------- main render --------
function render(now) {
  const nf = nightF(); const d = cam.d;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  drawBackground(nf, now);
  const macroTerrainA = (1 - smooth((d - 0.12) / 0.55));
  drawMacroTerrain(nf, macroTerrainA, d);
  drawMotes(nf, now);
  scene = { hits: [], artifacts: [], neighborStreams: [], neighborLabelHits: [], taskPoints: {}, stageLayout: [] };
  // macro ribbons fade out as basin emerges
  drawMacroRibbons(nf, d, now);
  const lay = d > 0.008 && focus.needId ? computeScene(d) : null;
  if (lay && lay.valid) scene.stageLayout = lay.stageLayout;
  const basinA = smooth((d - 0.08) / 0.78);
  if (lay && lay.valid && basinA > 0.005) {
    const nfForBasin = nightF();
    drawBasinGround(nfForBasin, d, basinA, lay);
    drawBasinNeighbors(nfForBasin, d, lay, now);
    drawBasinNeighborLabels(nfForBasin, d, lay, basinA);
    drawBasinSpine(nfForBasin, basinA, d, lay, now);
    drawBasinNeedTitle(nfForBasin, d, lay, basinA);
    drawStageLabel(nfForBasin, d, lay, basinA);
    drawBasinTasks(nfForBasin, d, lay, basinA, now);
    drawGrain(nfForBasin, d, lay, basinA, now);
  }
  if (d < 0.4) {
    drawMacroHoverLinks(nf, d);
    drawNowMeridian(nf, d, 1 - smooth(d / 0.3));
  }
  drawMacroLabels(nf, d);
  drawEventPulse(nf, now);
  // screen-space chrome on canvas
  drawMinimap(nf, now);
  drawRuler(nf, now);
  scene.taskPoints = lay ? lay.taskPoints : {};
  // keep macro hit helper independent
}

// -------- hit testing & hover --------
function distToPolyline(px, py, pts) { let best = 1e9, bestI = 0; for (let i = 0; i < pts.length - 1; i++) { const a = pts[i], b = pts[i + 1]; const dx = b.x - a.x, dy = b.y - a.y; const l2 = dx * dx + dy * dy || 1; let t = ((px - a.x) * dx + (py - a.y) * dy) / l2; t = clamp(t, 0, 1); const qx = a.x + t * dx, qy = a.y + t * dy; const d = Math.hypot(px - qx, py - qy); if (d < best) { best = d; bestI = i; } } return { dist: best, i: bestI }; }
function hitMacroNeed(px, py, extra = 8) {
  const t = cam.t + (px - W / 2) / cam.s; let best = null, bestD = 1e9;
  for (const n of data.needs) {
    const ts = rel(n.start), te = rel(n.due); if (t < ts || t > te) continue;
    const frac = (t - ts) / (te - ts); const y = Y(macroLatAt(n, t)); const hw = macroHalfU(n, clamp(frac, 0.02, 0.98), t) * UP;
    const dist = Math.abs(py - y) - hw; if (dist < extra && dist < bestD) { bestD = dist; best = n; }
  }
  return best;
}
function pickAt(px, py) {
  if (state.overlay) return null;
  const r = minimapRect(); if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) return { kind: 'minimap' };
  const d = cam.d;
  if (py > H - 64 && px > 240) return { kind: 'ruler' };
  // artifacts at grain
  if (d > 2.2) {
    for (let i = scene.artifacts.length - 1; i >= 0; i--) { const a = scene.artifacts[i]; if (a.clickable === false) continue; if (Math.hypot(px - a.x, py - a.y) <= Math.max(a.r, 16)) return { kind: 'artifact', artifact: a }; }
  }
  if (d >= 0.74) {
    // tasks
    for (let i = scene.hits.length - 1; i >= 0; i--) { const h = scene.hits[i]; if (h.kind === 'task') { const dist = Math.hypot(px - h.x, py - h.y); if (dist <= h.r + 4) return { kind: 'task', id: h.id, x: h.x, y: h.y, r: h.r }; } }
    // neighbors
    if (d > 0.55 && d < 1.8) {
      for (const r of scene.neighborLabelHits) { if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) return { kind: 'neighbor', id: r.id }; }
      for (const s of scene.neighborStreams) { if (distToPolyline(px, py, s.pts).dist <= 13) return { kind: 'neighbor', id: s.id }; }
    }
    // stages (ellipses)
    if (d < 2.7) {
      for (let i = scene.hits.length - 1; i >= 0; i--) { const h = scene.hits[i]; if (h.kind === 'stage') { const nx = (px - h.x) / (h.rx + 12), ny = (py - h.y) / (h.ry + 12); if (nx * nx + ny * ny <= 1) return { kind: 'stage', id: h.id }; } }
    }
    // during dive transition, macro need hit still
    if (d < 1.05) { const n = hitMacroNeed(px, py); if (n && n.id !== focus.needId) return { kind: 'need', id: n.id }; }
    return null;
  }
  const n = hitMacroNeed(px, py); if (n) return { kind: 'need', id: n.id };
  return null;
}
function describeHit(hit) {
  if (!hit) return null;
  if (hit.kind === 'need') { const n = data.needById[hit.id]; return { title: n.title, sub: `${n.basinName} · ${STATUS_CN[n.status]} · 进度 ${n.doneTasks}/${n.totalTasks} 已完成 · 截止 ${fmtMD(n.due)}${n.rescheduled ? `（原定 ${fmtMD(n.originalDue)}）` : ''}`, hint: '单击 / 双击 · 潜入它的流域' }; }
  if (hit.kind === 'neighbor') { const n = data.needById[hit.id]; const nb = (data.neighbors[focus.needId] || []).find((x) => x.needId === hit.id); const l = nb?.links?.[0]; const role = l ? relationFlow(l, focus.needId).role : '关联'; return { title: n.title, sub: `${role} · ${STATUS_CN[n.status]} · ${fmtMD(n.start)} → ${fmtMD(n.due)}`, hint: l ? `单击 · 沿关系迁移到它｜${l.note}` : '单击 · 沿关系迁移' }; }
  if (hit.kind === 'stage') { const s = data.stageById[hit.id]; const n = data.needById[s.needId]; return { title: `${n.short} / ${s.name}`, sub: `阶段台地 · ${(s.stateLabel || STAGE_STATUS_CN[s.state])} · 进度 ${s.doneTasks}/${s.totalTasks} 已完成 · ${fmtMD(s.start)} → ${fmtMD(s.end)}`, hint: cam.d < 2.2 ? '单击 / 双击 · 进入河谷，看任务支流' : '单击 · 定位这段台地' }; }
  if (hit.kind === 'task') { const t = data.taskById[hit.id]; const p = PEOPLE_BY_ID[t.ownerId]; return { title: t.title, sub: `${(t.stateLabel || TASK_STATUS_CN[t.status])} · 状态 ${t.stateLabel} · ${p?.name || ''} · 证据 ${t.evidence.length} · 文档 ${t.docs.length} · Agent ${t.agents.length}`, hint: cam.d < 2.9 ? '单击 / 双击 · 沉入任务颗粒，阅读证据晶体' : '单击 · 聚焦该任务' }; }
  if (hit.kind === 'artifact') { const a = hit.artifact; return { title: a.title, sub: a.sub, hint: a.note ? `${a.hint}｜${a.note}` : a.hint }; }
  return null;
}
function updateHover(px, py) {
  if (pointer.down || nav && pointer.moved) { setHover(null); return; }
  hoverPointer = { x: px, y: py };
  const hit = pickAt(px, py);
  const same = (hover && hit && hover.kind === hit.kind && hover.id === hit.id) || (!hover && !hit);
  if (!same) {
    setHover(hit ? { ...hit, artifact: hit.artifact } : null);
  }
  if (hit) {
    const desc = describeHit(hit); if (desc) {
      tooltipEl.hidden = false;
      tooltipEl.innerHTML = `<div class="tt-title">${esc(desc.title)}</div><div class="tt-sub">${esc(desc.sub)}</div><div class="tt-hint">${esc(desc.hint)}</div>`;
      const tw = tooltipEl.offsetWidth, th = tooltipEl.offsetHeight; tooltipEl.style.left = clamp(px, tw / 2 + 8, W - tw / 2 - 8) + 'px'; tooltipEl.style.top = clamp(py, th + 20, H - 70) + 'px';
    }
  } else tooltipEl.hidden = true;
}
function setHover(hit) {
  const prevKind = hover && hover.kind;
  hover = hit;
  canvas.style.cursor = hit ? (hit.kind === 'neighbor' ? 'alias' : 'pointer') : 'grab';
}

// -------- UI: editorial, note, ticker, rail, mode --------
function updateMode() {
  const nf = nightF(); const mode = nf > 0.5 ? 'night' : 'day'; const level = cam.d < 0.5 ? 0 : cam.d < 1.5 ? 1 : cam.d < 2.5 ? 2 : 3;
  if (mode !== ui.mode) { ui.mode = mode; appEl.dataset.mode = mode; needsNote = true; }
  if (level !== ui.level) { ui.level = level; appEl.dataset.level = String(level); needsEditorial = true; needsNote = true; }
  // rail
  const dv = clamp(cam.d, 0, 3); railFill.style.height = (dv / 3 * 100) + '%'; railThumb.style.top = (dv / 3 * 100) + '%'; railValue.textContent = dv.toFixed(2);
  railTrack.setAttribute('aria-valuenow', dv.toFixed(2)); railTrack.setAttribute('aria-valuetext', `业务深度 ${dv.toFixed(2)} / 3`);
  root.querySelectorAll('.rail-stop').forEach((el) => { const val = Number(el.dataset.depth); el.classList.toggle('is-active', Math.abs(val - dv) < 0.42); });
  if (needsEditorial) { updateEditorial(); needsEditorial = false; }
  if (needsNote) { renderNote(); needsNote = false; }
}
function updateEditorial() {
  const d = cam.d; const nf = nightF();
  if (d < 0.5) {
    const s = data.summary;
    const active = data.needs.filter((n) => n.status === 'active').sort((a, b) => a.due - b.due);
    const near = active.slice(0, 3).map((n) => `${n.short} ${fmtMD(n.due)}`).join(' · ') || '暂无';
    edNum.textContent = '01'; edScale.textContent = '天象 · CLIMATE'; edCoord.textContent = `真实 NextGen 快照 v${data.snapshot?.version ?? '?'} · Asia/Singapore`;
    edTitle.innerHTML = `此刻的潮线，<br/><em>${s.totals.active} 条进行中</em>。`;
    edLead.innerHTML = `<b>${s.totals.needs}</b> 条真实需求分布在 <b>${BASINS.length}</b> 个承接系统；<b>${s.totals.phases}</b> 个阶段、<b>${s.totals.tasks}</b> 条任务中已完成 <b>${s.taskCount.done}</b> 条、受阻 <b>${s.taskCount.blocked || 0}</b> 条（客观状态计数），其中 <b>${s.totals.completed}</b> 条需求已完成历史。当前计划最近到期：<span class="hl">${esc(near)}</span>。未知与 partial 保留，不推断原因或完成百分比。`;
    ui.editorialKey = 'macro:' + dataVersion;
  } else if (d < 1.5) {
    const n = data.needById[focus.needId] || (data.needs[0] || {id:'',defaultStageId:null,defaultTaskId:null}); const stage = data.stageById[focus.stageId] || data.stageById[n.defaultStageId];
    edNum.textContent = '02'; edScale.textContent = '流域 · CATCHMENT'; edCoord.textContent = `NEED ${n.id.toUpperCase()} · ${n.basinName}`;
    edTitle.innerHTML = `<em>${esc(n.short)}</em><span class="small">${esc(n.obj)} · 一条流域的潮位</span>`;
    const stLine = n.status === 'completed' ? `已完成历史需求；完整河道保留为可回访流域（完成时间字段未提供，不推断）。` : `任务完成 <b>${n.doneTasks}/${n.totalTasks}</b>（派生计数）；当前台地「${esc(stage?.name || 'Unknown')}」，当前计划 ${fmtMD(n.due)}。`;
    const reLine = n.rescheduled && n.ghosts.length ? ` 原计划 ${fmtMD(n.originalDue)}，已发生 ${n.changes.length} 次真实改期。` : '';
    const evN = n.taskIds.reduce((a, id) => a + data.taskById[id].evidence.length, 0);
    edLead.innerHTML = `${stLine}${reLine} 关联 ${evN} 条证据、${n.taskIds.length} 条任务${n.unknowns.length ? `；来源限制保留 <span class="hl">${n.unknowns.length} 项 Unknown/partial</span>` : ''}。数字均由正式快照派生。`;
    ui.editorialKey = 'basin:' + dataVersion + ':' + n.id;
  } else if (d < 2.5) {
    const n = data.needById[focus.needId] || (data.needs[0] || {id:'',defaultStageId:null,defaultTaskId:null}); const stage = data.stageById[focus.stageId] || data.stageById[n.defaultStageId];
    edNum.textContent = '03'; edScale.textContent = '河谷 · REACH'; edCoord.textContent = `${n.short} · 台地 ${stage.index + 1}/${n.stageIds.length}`;
    edTitle.innerHTML = `${esc(stage.name)}<span class="small">${esc(n.short)} · ${(stage.stateLabel || STAGE_STATUS_CN[stage.state])}</span>`;
    const ts = stage.taskIds.map((id) => data.taskById[id]); const act = ts.filter((t) => t.status === 'active'); const blk = ts.filter((t) => t.status === 'blocked');
    const agents = ts.flatMap((t) => t.agents.map((id) => data.agentById[id])).filter(Boolean);
    let desc;
    if (stage.state === 'planned') desc = `这段台地尚未发源，${ts.length} 条任务支流已在等待第一滴水。单击任务可预览它将沉积的证据颗粒。`;
    else if (stage.state === 'done') desc = `这段台地已成陆：${ts.length} 条任务支流全部入海，留下 ${ts.reduce((a, t) => a + t.evidence.length, 0)} 枚证据晶体与 ${ts.reduce((a, t) => a + t.docs.length, 0)} 份文档浮标。`;
    else desc = `${ts.length} 条任务支流从河床分出，${act.length ? `<b>${act.length}</b> 条正在涌流` : '暂时没有涌流'}${blk.length ? `，<span class="hl">${blk.length} 条受阻</span>` : ''}${agents.length ? `；${agents.length} 道 Agent 轨迹正在两岸游弋` : ''}。顺着任何一条支流入水，可潜入任务颗粒阅读证据晶体。`;
    edLead.innerHTML = desc; ui.editorialKey = 'reach:' + dataVersion + ':' + n.id + ':' + stage.id;
  } else {
    const n = data.needById[focus.needId] || (data.needs[0] || {id:'',defaultStageId:null,defaultTaskId:null}); const task = data.taskById[focus.taskId] || data.taskById[n.defaultTaskId]; const stage = data.stageById[task.stageId]; const p = PEOPLE_BY_ID[task.ownerId];
    edNum.textContent = '04'; edScale.textContent = '颗粒 · GRAIN'; edCoord.textContent = `TASK ${task.id.toUpperCase()}`;
    edTitle.innerHTML = `${esc(task.title)}<span class="small">${esc(n.short)} · ${esc(stage.name)} · ${esc(p?.name || '负责人 Unknown')}</span>`;
    const ev = task.evidence.map((id) => data.evidenceById[id]).filter(Boolean); const strong = ev.filter((e) => e.strength === 'strong').length; const partial = ev.filter((e) => e.strength === 'partial').length; const unknown = ev.filter((e) => e.strength === 'unknown').length;
    const ags = task.agents.map((id) => data.agentById[id]).filter(Boolean); const running = ags.filter((a) => a.status === 'running').length;
    const ownersLine = task.ownerIds.map((id) => PEOPLE_BY_ID[id]?.name || id).join('、') || '负责人 Unknown';
    let desc = `<b>${esc(task.stateLabel || TASK_STATUS_CN[task.status])}</b> · 负责人 ${esc(ownersLine)} · 计划 ${esc(task.plannedDate || 'Unknown')}${task.actualDate ? ` · 实际 ${esc(task.actualDate)}` : ' · 实际日期未提供'}。`;
    desc += ` 证据 ${ev.length} 条${ev.length ? `（时间+来源齐备 ${strong} · 部分来源字段 ${partial} · 字段缺失 ${unknown}；仅字段齐备度，不代表业务已验证）` : ''}；文档 ${task.docs.length} 份；Agent 活动 ${ags.length} 条${ags.length ? `（进行中 ${running}；Agent 完成不等于任务或需求完成）` : ''}。`;
    desc += ` 真实依赖 ${task.depTaskIds.length} 条 · 源状态 ${esc(task.rawStatus)} · 只读观察，未知保持 Unknown。`;
    edLead.innerHTML = desc; ui.editorialKey = 'grain:' + dataVersion + ':' + task.id;
  }
}
function roleForNeighbor(focusId, neighborNeed) {
  const nb = (data.neighbors[focusId] || []).find((x) => x.needId === neighborNeed.id); if (!nb) return { role: '关联', link: null };
  const l = nb.links[0]; return { role: relationFlow(l, focusId).role, link: l };
}
function neighborChipsHtml(focusNeed) {
  const nbs = data.neighbors[focusNeed.id] || [];
  return nbs.map((nb) => { const n = data.needById[nb.needId]; const { role, link } = roleForNeighbor(focusNeed.id, n); const c = needInk(n, nightF()); return `<button type="button" class="fn-neighbor ${n.status === 'paused' ? 'is-paused' : ''}" data-neighbor="${n.id}" title="${esc(link ? link.note : '')}" style="--dot:${hexOf(c)}"><i></i>${esc(n.short)}<small>${esc(role)}</small></button>`; }).join('');
}
function renderNote() {
  const d = cam.d; const nf = nightF();
  if (d < 0.5 || state.overlay === 'search' || state.overlay === 'index') { noteEl.classList.add('is-hidden'); ui.noteKey = ''; return; }
  const key = `${dataVersion}:${ui.level}:${focus.needId}:${focus.stageId}:${focus.taskId}:${state.noteCollapsed}`;
  if (key === ui.noteKey) { noteEl.classList.remove('is-hidden'); return; }
  ui.noteKey = key;
  let html = '';
  if (d < 1.5) {
    const n = data.needById[focus.needId]; if (!n) return; const c = needInk(n, nf); const lead = PEOPLE_BY_ID[n.leadId]; const stage = data.stageById[focus.stageId] || data.stageById[n.defaultStageId];
    const evAll = n.taskIds.flatMap((id) => data.taskById[id].evidence.map((e) => data.evidenceById[e]).filter(Boolean));
    const strong = evAll.filter((e) => e.strength === 'strong').length, partial = evAll.filter((e) => e.strength === 'partial').length, unknown = evAll.filter((e) => e.strength === 'unknown').length;
    html += `<div class="fn-top"><span class="fn-kind"><i></i>地貌注记 · 流域 NEED</span><button type="button" class="fn-toggle" data-action="toggle-note">${state.noteCollapsed ? '展开' : '收起'}</button></div>`;
    if (!state.noteCollapsed) {
      html += `<h3 class="fn-title">${esc(n.title)}</h3><p class="fn-sub"><b>${esc(n.basinName)}</b> · ${STATUS_CN[n.status]} · 截止 <b>${fmtMD(n.due)}</b>${n.rescheduled && n.ghosts.length ? ` · 原定 ${fmtMD(n.ghosts[0].due)}` : ''}</p>`;
      html += `<div class="fn-chips"><span class="fn-chip status-${n.status}">${STATUS_CN[n.status]}</span>${n.rescheduled ? `<span class="fn-chip status-paused">改期 +${Math.round((n.due - n.ghosts[0].due) / DAY)} 天</span>` : ''}${n.unknowns.length ? `<span class="fn-chip status-unknown">未知 ${n.unknowns.length} 项</span>` : ''}<span class="fn-chip">派生观察</span></div>`;
      html += `<div class="fn-tide"><span class="fn-tide-label">任务完成（派生计数）</span><div class="fn-tide-track"><div class="fn-tide-fill" style="width:${Math.round((n.doneTasks / Math.max(1, n.totalTasks)) * 100)}%"></div></div><span class="fn-tide-pct">${n.doneTasks}/${n.totalTasks} 已完成</span></div>`;
      html += `<p class="fn-brief">${esc(n.brief)}</p>`;
      html += `<div class="fn-facts">`;
      html += `<div class="fn-fact"><span class="k">责任人 · LEAD</span><span class="v">${lead ? esc(lead.name) + ' <small>' + esc(lead.role) + '</small>' : '暂无单一责任人记录'}</span></div>`;
      html += `<div class="fn-fact"><span class="k">发起 · SPONSOR</span><span class="v">${esc(n.sponsor)}</span></div>`;
      html += `<div class="fn-fact"><span class="k">团队</span><span class="v">${esc(n.team)}</span></div>`;
      html += `<div class="fn-fact"><span class="k">协同伙伴</span><span class="v">${esc(n.partner)}</span></div>`;
      html += `<div class="fn-fact"><span class="k">承接系统</span><span class="v">${esc(n.sys)}</span></div>`;
      html += `<div class="fn-fact"><span class="k">北极星指标</span><span class="v">${esc(n.metric)}</span></div>`;
      html += `<div class="fn-fact wide"><span class="k">期望交付 · OUTCOME</span><span class="v">${esc(n.outcome)}</span></div>`;
      if (n.status === 'paused' && n.stallReason) html += `<div class="fn-fact wide"><span class="k">为何暂歇</span><span class="v warn">${esc(n.stallReason)}</span></div>`;
      if (n.rescheduled && n.rescheduleReason) html += `<div class="fn-fact wide"><span class="k">最近改期依据</span><span class="v warn">${esc(n.rescheduleReason)}</span></div>`;
      html += `</div>`;
      html += `<div class="fn-block"><div class="fn-block-title"><span>证据沉积</span><span>${strong} 来源齐备 · ${partial} 部分 · ${unknown} 未知</span></div><div class="fn-items">`;
      const unks = evAll.filter((e) => e.strength === 'unknown').slice(0, 2);
      for (const e of unks) html += `<div class="fn-item unknown"><span class="ev-tag">未知</span><span>${esc(e.label)}</span></div>`;
      html += `</div></div>`;
      html += `<div class="fn-block"><div class="fn-block-title"><span>沿真实关系迁移</span><span>${data.neighbors[n.id].length} 条通道</span></div><div class="fn-neighbors">${neighborChipsHtml(n)}</div></div>`;
      html += `<div class="fn-actions"><button type="button" class="fn-btn primary" data-action="dive-stage">进入河谷 · ${esc(stage.name)} ›</button><button type="button" class="fn-btn" data-action="back" ${history_.length ? '' : 'disabled'}>‹ 返回上一镜</button></div>`;
      html += `<div class="fn-foot"><span>NEED ${n.id.toUpperCase()} · ${n.taskIds.length} 任务 · ${evAll.length} 证据</span><span>双击地貌可连续深入</span></div>`;
    }
  } else if (d < 2.5) {
    const n = data.needById[focus.needId]; const stage = data.stageById[focus.stageId]; if (!n || !stage) return; const c = stageInk(n, stage.index, nf);
    const ts = stage.taskIds.map((id) => data.taskById[id]); const evAll = ts.flatMap((t) => t.evidence.map((id) => data.evidenceById[id])).filter(Boolean);
    const people = [...new Set(ts.flatMap((t) => t.ownerIds || []))];
    const ft = data.taskById[focus.taskId] && stage.taskIds.includes(focus.taskId) ? data.taskById[focus.taskId] : ts[0];
    html += `<div class="fn-top"><span class="fn-kind"><i></i>地貌注记 · 河谷 REACH</span><button type="button" class="fn-toggle" data-action="toggle-note">${state.noteCollapsed ? '展开' : '收起'}</button></div>`;
    if (!state.noteCollapsed) {
      html += `<h3 class="fn-title">${esc(stage.name)}</h3><p class="fn-sub"><b>${esc(n.short)}</b> · 第 ${stage.index + 1} / ${n.stageIds.length} 段台地 · ${(stage.stateLabel || STAGE_STATUS_CN[stage.state])} · ${fmtMD(stage.start)} → ${fmtMD(stage.end)}</p>`;
      html += `<div class="fn-chips"><span class="fn-chip status-${stage.state === 'active' ? 'active' : stage.state === 'paused' ? 'paused' : stage.state === 'done' ? 'done' : ''}">${(stage.stateLabel || STAGE_STATUS_CN[stage.state])}</span><span class="fn-chip">${ts.length} 条任务支流</span><span class="fn-chip">${people.length} 位伙伴</span><span class="fn-chip">${evAll.length} 枚证据晶体</span></div>`;
      html += `<div class="fn-tide"><span class="fn-tide-label">阶段完成（派生计数）</span><div class="fn-tide-track"><div class="fn-tide-fill" style="width:${Math.round((stage.doneTasks / Math.max(1, stage.totalTasks)) * 100)}%"></div></div><span class="fn-tide-pct">${stage.doneTasks}/${stage.totalTasks} 已完成</span></div>`;
      html += `<div class="fn-block"><div class="fn-block-title"><span>任务支流 · 点击潜入颗粒</span><span>${ts.length}</span></div><div class="fn-neighbors">`;
      for (const t of ts) html += `<button type="button" class="fn-neighbor fn-task-btn ${t.id === ft?.id ? 'is-current' : ''}" data-task="${t.id}" title="${esc(t.title)}"><i style="background:${hexOf(statusTaskColor(t, c, nf))}"></i><span>${esc(t.title)}</span><small>${(t.stateLabel || TASK_STATUS_CN[t.status])}</small></button>`;
      html += `</div></div>`;
      const evU = evAll.filter((e) => e.strength === 'unknown').slice(0, 2);
      if (evU.length) { html += `<div class="fn-block"><div class="fn-block-title"><span>仍未知 · 保留缺口</span><span>${evAll.filter((e) => e.strength === 'unknown').length}</span></div><div class="fn-items">`; for (const e of evU) html += `<div class="fn-item unknown"><span class="ev-tag">未知</span><span>${esc(e.label)}</span></div>`; html += `</div></div>`; }
      html += `<div class="fn-actions"><button type="button" class="fn-btn primary" data-action="dive-task-current" ${ft ? '' : 'disabled'}>沉入任务颗粒 ›</button><button type="button" class="fn-btn" data-action="back" ${history_.length ? '' : 'disabled'}>‹ 返回上一镜</button></div>`;
      html += `<div class="fn-foot"><span>${esc(ft ? ft.title : '')}</span></div>`;
    }
  } else {
    const n = data.needById[focus.needId]; const task = data.taskById[focus.taskId]; if (!n || !task) return; const stage = data.stageById[task.stageId]; const c = stageInk(n, stage.index, nf); const p = PEOPLE_BY_ID[task.ownerId];
    const evs = task.evidence.map((id) => data.evidenceById[id]).filter(Boolean); const dcs = task.docs.map((id) => data.docById[id]).filter(Boolean); const ags = task.agents.map((id) => data.agentById[id]).filter(Boolean);
    html += `<div class="fn-top"><span class="fn-kind"><i></i>地貌注记 · 颗粒 GRAIN</span><button type="button" class="fn-toggle" data-action="toggle-note">${state.noteCollapsed ? '展开' : '收起'}</button></div>`;
    if (!state.noteCollapsed) {
      html += `<h3 class="fn-title">${esc(task.title)}</h3><p class="fn-sub"><b>${esc(n.short)}</b> / ${esc(stage.name)} · ${(task.stateLabel || TASK_STATUS_CN[task.status])} · ${esc(p?.name || '负责人 Unknown')}（${esc(p?.role || '角色 Unknown')}）${task.ownerIds.length > 1 ? ' · 共同负责人 ' + esc(task.ownerIds.slice(1).map((id) => PEOPLE_BY_ID[id]?.name || id).join('、')) : ''}</p>`;
      html += `<div class="fn-chips"><span class="fn-chip status-${task.status === 'active' ? 'active' : task.status === 'blocked' ? 'blocked' : task.status === 'paused' ? 'paused' : task.status === 'done' ? 'done' : ''}">${(task.stateLabel || TASK_STATUS_CN[task.status])}</span><span class="fn-chip">${task.id.toUpperCase()}</span><span class="fn-chip">${fmtMD(task.start)} → ${fmtMD(task.end)}</span><span class="fn-chip">${fmtMD(task.end) < fmtMD(NOW) ? '已过计划时点' : '计划任务'}</span></div>`;
      html += `<div class="fn-tide"><span class="fn-tide-label">任务状态（客观）</span><div class="fn-tide-track"><div class="fn-tide-fill" style="width:${task.status === 'done' ? 100 : 0}%"></div></div><span class="fn-tide-pct">${task.stateLabel}</span></div>`;
      html += `<div class="fn-block"><div class="fn-block-title"><span>证据晶体 · 上弧 ${evs.length} 枚</span><span>来源齐备 ${evs.filter((e) => e.strength === 'strong').length} · 部分 ${evs.filter((e) => e.strength === 'partial').length} · 未知 ${evs.filter((e) => e.strength === 'unknown').length}</span></div><div class="fn-items">`;
      if (!evs.length) html += `<div class="fn-item">尚无证据沉积 —— 待发源。</div>`;
      for (const ev of evs) html += `<div class="fn-item ${ev.strength}" data-object="evidence" data-object-id="${esc(ev.id)}" role="button" tabindex="0" title="点击查看证据真实字段卡"><span class="ev-tag">${STRENGTH_CN[ev.strength]}</span><span><b>${esc(evidenceKindCN(ev.kind))}</b> · ${esc(ev.label)} <small style="opacity:.6">观察 ${ev.at ? fmtMD(ev.at) : 'Unknown'} · 来源 ${esc(ev.source || 'Unknown')}</small></span></div>`;
      html += `</div></div>`;
      html += `<div class="fn-block"><div class="fn-block-title"><span>文档浮标 · 右岸 ${dcs.length} 份</span><span>交付物</span></div><div class="fn-items">`;
      if (!dcs.length) html += `<div class="fn-item">暂无文档浮标。</div>`;
      for (const dc of dcs) html += `<div class="fn-item" data-object="doc" data-object-id="${esc(dc.id)}" role="button" tabindex="0" title="点击查看文档真实字段卡"><span class="glyph">▤</span><span><b>${esc(dc.title)}</b> <small style="opacity:.65">· ${esc(dc.type)} · ${(dc.statusLabel || '版本未知')}</small></span></div>`;
      html += `</div></div>`;
      if (ags.length) {
        html += `<div class="fn-block"><div class="fn-block-title"><span>Agent 轨迹 · 左下弧 ${ags.length} 道</span><span>非人类同事</span></div>`;
        for (const ag of ags) { const meta = AGENT_BY_ID[ag.agentId]; if (!meta) continue; const stCn = ag.statusLabel || '状态未知'; html += `<div class="fn-agent" data-object="agentActivity" data-object-id="${esc(ag.id)}" role="button" tabindex="0" title="点击查看 Agent 活动真实字段卡"><div class="fn-agent-head"><span class="glyph">${meta.glyph}</span>${esc(meta.name)} ${meta.latin} · ${esc(meta.role)}<span class="st ${ag.status}">${stCn}</span></div><p>${esc(ag.summary)}</p></div>`; }
        html += `</div>`;
      }
      // dependencies
      const deps = [];
      for (const depId of (task.depTaskIds || [])) { const srcTask = data.taskById[depId]; if (srcTask && srcTask.id !== task.id && srcTask.needId === n.id) deps.push({ kind: 'internal', task: srcTask, needId: n.id }); }
      for (const cd of task.crossDeps) { if (cd.toTaskId === task.id) { const srcTask = data.taskById[cd.fromTaskId]; if (srcTask) deps.push({ kind: 'cross', task: srcTask, needId: cd.fromNeedId, cd, dir: 'in' }); } else if (cd.fromTaskId === task.id) { const tgtTask = data.taskById[cd.toTaskId]; if (tgtTask) deps.push({ kind: 'cross', task: tgtTask, needId: cd.toNeedId, cd, dir: 'out' }); } }
      if (deps.length) {
        html += `<div class="fn-block"><div class="fn-block-title"><span>依赖支流 · ${deps.length} 条</span><span>单击跨需求支流可迁移</span></div><div class="fn-items">`;
        for (const dep of deps) {
          const srcNeed = dep.kind === 'cross' ? data.needById[dep.needId] : null;
          if (dep.kind === 'cross') html += `<button type="button" class="fn-neighbor fn-task-btn is-dep" data-migrate-task="${dep.task.id}" data-migrate-need="${dep.task.needId}" title="${esc(dep.cd.note)}"><i></i><span>${dep.dir === 'out' ? '流出 →' : '流入 ←'} ${esc(srcNeed.short)}${dep.dir === 'out' ? ' · 由本任务供给' : ' · ' + (dep.cd.kind === 'depends' ? '上游依赖' : dep.cd.kind === 'informs' ? '上游输入' : '上游供给')}：${esc(dep.task.title)}</span></button>`;
          else html += `<div class="fn-item"><span class="glyph">↳</span><span>前置支流 · ${esc(dep.task.title)} <small style="opacity:.65">· ${TASK_STATUS_CN[dep.task.status]}</small></span></div>`;
        }
        html += `</div></div>`;
      }
      html += `<div class="fn-actions"><button type="button" class="fn-btn primary" data-action="back" ${history_.length ? '' : 'disabled'}>‹ 返回上一镜</button><button type="button" class="fn-btn" data-action="up-stage">上升到河谷</button></div>`;
      html += `<div class="fn-foot"><span>${esc(n.short)} · ${esc(n.sys)}</span><span>${fmtDateTime(task.start)} → ${fmtMD(task.end)}</span></div>`;
    }
  }
  noteEl.style.setProperty('--fn-accent', hexOf(cvar(nf)));
  noteEl.innerHTML = html; noteEl.classList.remove('is-hidden'); noteEl.classList.toggle('is-collapsed', !!state.noteCollapsed);
}
let cvar = (nf) => { const need = focus.needId ? data.needById[focus.needId] : null; return need ? needInk(need, nf) : pal('accent', nf); };

// -------- ticker ----------
function tideMessages() {
  const s = data.summary; const msgs = [];
  msgs.push(`<strong>真实快照 v${data.snapshot?.version ?? '?'}</strong>：${s.totals.needs} 条需求（${s.totals.active} 进行中 / ${s.totals.completed} 已完成历史），${s.totals.phases} 个阶段，${s.totals.tasks} 条任务，${s.totals.evidence} 条证据，${s.totals.agentActs} 条 Agent 活动。`);
  msgs.push(`客观到期观察（由 currentPlan 与本时刻派生，非风险预测）：已过当前计划时点的进行中需求 <em>${s.overdue}</em> 条；未来 21 天内到期 <em>${s.soon}</em> 条。`);
  const active = data.needs.filter((n) => n.status === 'active').sort((a, b) => a.due - b.due);
  msgs.push(`最近当前计划：${active.slice(0, 4).map((n) => `${n.short} ${fmtMD(n.due)}`).join(' · ') || '暂无'}。`);
  if (focus.needId && cam.d >= 0.5) {
    const n = data.needById[focus.needId]; const stage = data.stageById[focus.stageId];
    if (cam.d < 1.5 && n) msgs.unshift(`<strong>${esc(n.short)}</strong> · 任务完成 ${n.doneTasks}/${n.totalTasks}（派生计数） · 当前台地「${esc(stage?.name || 'Unknown')}」 · 当前计划 ${fmtMD(n.due)} · 来源覆盖 ${esc(n.coverage === 'complete' ? '完整' : n.coverage === 'partial' ? '不完整' : '未知')}。`);
    if (cam.d >= 2.5) { const t = data.taskById[focus.taskId]; if (t) msgs.unshift(`<strong>${esc(t.title)}</strong> · ${t.stateLabel || TASK_STATUS_CN[t.status]} · 证据 ${t.evidence.length} 条 · 文档 ${t.docs.length} 份 · Agent 活动 ${t.agents.length} 条${t.actualDate ? ` · 实际日期 ${t.actualDate}` : ' · 实际日期未提供'}。`); }
  }
  if (focus.needId) { const n = data.needById[focus.needId]; if (n?.rescheduleReason) msgs.push(`最近改期依据 · ${esc(n.short)}：${esc(n.rescheduleReason)}${n.changes?.length ? `（共 ${n.changes.length} 次真实改期）` : ''}。`); }
  msgs.push(`证据来源字段（客观字段齐备度，不代表业务已验证）：${s.evCount.strong} 条时间+来源齐备 · ${s.evCount.partial} 条部分字段 · ${s.evCount.unknown} 条缺失。`);
  msgs.push(`右上角「读取下一步合成来源」调用正式 Host control next；SSE 更新原位刷新，镜头与焦点保持。`);
  return msgs;
}
let tideMsgs = [];
function refreshTideMsgs() { tideMsgs = tideMessages(); }
function updateTickerContext() { refreshTideMsgs(); ticker.msgIdx = 0; if (Date.now() > ticker.eventUntil) showTickerAuto(); }
function showTickerAuto() { if (!tideMsgs.length) refreshTideMsgs(); tickerTextEl.innerHTML = tideMsgs[ticker.msgIdx % tideMsgs.length]; tickerTimeEl.textContent = '16:11 SGT'; tickerEl.classList.remove('is-event'); }
function updateLiveButton() {
  liveLabel.textContent = '读取下一步合成来源';
  liveBtn.classList.remove('is-done');
  liveBtn.title = '调用正式 Host /control {action:"next"} 推进合成来源 revision；通过 SSE 原位更新，不重置镜头';
}
// -------- live events ----------
function showToast(title, detail, timeStr, kind) {
  toastEl.hidden = false;
  toastEl.innerHTML = `<div class="et-top"><span>${kind || '潮汐实况'} · LIVE TIDE</span><span class="et-time">${timeStr || '16:12 SGT'}</span></div><div class="et-title">${esc(title)}</div><div class="et-detail">${esc(detail)}</div>`;
  requestAnimationFrame(() => toastEl.classList.add('is-visible'));
  clearTimeout(showToast._t); showToast._t = setTimeout(() => { toastEl.classList.remove('is-visible'); setTimeout(() => { if (!toastEl.classList.contains('is-visible')) toastEl.hidden = true; }, 400); }, 5600);
}
function triggerLive(opts = {}) {
  if (bridge && typeof bridge.onNext === 'function') { bridge.onNext(); return { requested: true }; }
  return { requested: false };
}

// -------- search & index ----------
const TYPE_META = {
  need: { label: '需', name: '需求', color: '#D24A2B' }, stage: { label: '段', name: '阶段台地', color: '#BF7A1E' }, task: { label: '任', name: '任务', color: '#0A8470' },
  evidence: { label: '证', name: '证据晶体', color: '#234FBB' }, doc: { label: '文', name: '文档浮标', color: '#7A3AA6' },
  person: { label: '人', name: '人员', color: '#B23A48' }, agent: { label: '灵', name: 'Agent 身份', color: '#8E5AC8' }, agentActivity: { label: '迹', name: 'Agent 活动', color: '#0A846F' }
};
let searchSel = { items: [], active: 0 };
function openSearch(prefill) {
  if (state.overlay) closeOverlay();
  state.overlay = 'search'; searchEl.hidden = false; noteEl.classList.add('is-hidden'); setHover(null); tooltipEl.hidden = true; cancelNavSoft();
  searchInput.value = prefill || ''; renderSearchResults(); setTimeout(() => { searchInput.focus(); searchInput.select(); }, 20);
}
function closeOverlay() {
  if (state.overlay === 'search') { searchEl.hidden = true; }
  if (state.overlay === 'index') { indexEl.hidden = true; }
  state.overlay = null; needsNote = true; renderNote(); canvas.focus({ preventScroll: true });
}
function cancelNavSoft() { /* leaving nav running behind overlay is fine; overlay is modal for input only */ }
function highlight(text, tokens) {
  let out = esc(text); for (const tk of tokens) { if (!tk) continue; const re = new RegExp(tk.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'); out = out.replace(re, (m) => `<span class="mark">${m}</span>`); } return out;
}
function renderSearchResults() {
  const q = searchInput.value.trim(); const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
  let items = [];
  if (!tokens.length) {
    // quick suggestions: active focal needs + sample non-need entities
    const picks = data.needs.slice(0, 5).map((n) => searchIndex.find((x) => x.type === 'need' && x.id === n.id)).filter(Boolean);
    items = picks;
    searchResultsEl.innerHTML = `<div class="search-group"><span>从这些奔流开始</span><span>ENTER 定位</span></div>` + items.map((it, i) => searchItemHtml(it, i, true, [])).join('') +
      `<div class="search-empty"><b>或者，键入一个业务线索</b>试试这些：<div class="search-sugg">${['网关', '极光', '证据链', '改期', 'Agent', '联调', '对账'].map((s) => `<button type="button" data-sugg="${s}">${s}</button>`).join('')}</div></div>`;
    // remove empty block list duplication? keep picks above empty prompt; active default first pick
    searchSel = { items: picks, active: 0 }; searchCountEl.textContent = `${data.summary.totals.needs} 条需求 · 输入以跨 5 类对象检索`;
    updateSearchActive(); return;
  }
  const scored = [];
  for (const it of searchIndex) {
    const hay = it.hay.toLowerCase(); const title = it.title.toLowerCase(); let score = 0, all = true;
    for (const tk of tokens) { const idx = hay.indexOf(tk); if (idx < 0) { all = false; break; } score += 10; if (title.includes(tk)) score += 24 + (title.startsWith(tk) ? 12 : 0); if (idx >= 0) score += Math.max(0, 8 - idx / 12); }
    if (!all) continue;
    score += { need: 22, task: 8, stage: 4, evidence: 4, doc: 2, person: 6, agent: 5, agentActivity: 5 }[it.type] || 0;
    if (it.type === 'need' && tokens.every((tk) => hay.includes(tk))) score += 26;
    if (it.type === 'task' && title.startsWith(tokens[0])) score += 10;
    scored.push({ it, score });
  }
  scored.sort((a, b) => b.score - a.score);
  items = scored.slice(0, 18).map((x) => x.it);
  const groups = {}; for (const it of items) (groups[it.type] ||= []).push(it);
  let html = ''; let gi = 0; const order = ['need', 'stage', 'task', 'evidence', 'doc', 'person', 'agent', 'agentActivity'];
  for (const tp of order) { if (!groups[tp]) continue; const list = groups[tp]; html += `<div class="search-group"><span>${TYPE_META[tp].name} · ${list.length}</span><span>${tp === 'need' || tp === 'stage' ? 'ENTER 潜入' : 'ENTER 定位并查看对象卡'}</span></div>`; for (const it of list) { html += searchItemHtml(it, items.indexOf(it), false, tokens); } }
  if (!items.length) { html = `<div class="search-empty"><b>没有找到「${esc(q)}」的沉积</b>换个线索试试：任务名、证据描述、文档标题或需求简称都可以。<div class="search-sugg">${['极光', '网关', '未知', '改期', 'Agent'].map((s) => `<button type="button" data-sugg="${s}">${s}</button>`).join('')}</div></div>`; }
  searchResultsEl.innerHTML = html; searchSel = { items, active: 0 }; searchCountEl.textContent = `${items.length} 条结果 / ${searchIndex.length} 个语义对象`;
  updateSearchActive();
}
function searchItemHtml(it, i, isQuick, tokens) {
  const meta = TYPE_META[it.type];
  return `<button type="button" class="search-item ${i === 0 && isQuick ? '' : ''}" role="option" data-si="${i}" id="si-${i}"><span class="type-badge" style="--bc:${meta.color}">${meta.label}</span><span class="si-body"><span class="si-title">${highlight(it.title, tokens)}</span><span class="si-sub">${esc(it.sub)}</span></span><span class="si-go">定位 ↵</span></button>`;
}
function updateSearchActive() {
  const nodes = searchResultsEl.querySelectorAll('.search-item');
  nodes.forEach((n) => { const idx = Number(n.dataset.si); n.classList.toggle('is-active', idx === searchSel.active); n.setAttribute('aria-selected', idx === searchSel.active ? 'true' : 'false'); if (idx === searchSel.active) { const el = n; const rr = el.getBoundingClientRect(); const pr = searchResultsEl.getBoundingClientRect(); if (rr.top < pr.top) searchResultsEl.scrollTop -= (pr.top - rr.top) + 8; else if (rr.bottom > pr.bottom) searchResultsEl.scrollTop += (rr.bottom - pr.bottom) + 8; } });
  const act = root.getElementById('si-' + searchSel.active); if (act && searchInput) searchInput.setAttribute('aria-activedescendant', 'si-' + searchSel.active);
}
function selectSearchIndex(i) {
  const it = searchSel.items[i]; if (!it) return;
  closeOverlay();
  if (it.type === 'need') diveToNeed(it.id, { source: 'search' });
  else if (it.type === 'stage') diveToStage(it.id, { source: 'search' });
  else if (it.type === 'task') diveToTask(it.id, { source: 'search' });
  else if (it.type === 'evidence') { diveToTask(it.taskId, { artifact: { kind: 'evidence', id: it.id }, source: 'search' }); bridge?.onObjectFocus?.(it); }
  else if (it.type === 'doc') { diveToTask(it.taskId, { artifact: { kind: 'doc', id: it.id }, source: 'search' }); bridge?.onObjectFocus?.(it); }
  else if (it.type === 'agentActivity') { if (it.taskId) diveToTask(it.taskId, { artifact: { kind: 'agent', id: it.id }, source: 'search' }); bridge?.onObjectFocus?.(it); }
  else if (it.type === 'person' || it.type === 'agent') { const target = data.needs.find((n) => n.taskIds.some((tid) => (data.taskById[tid].ownerIds || []).includes(it.id))); if (target) diveToNeed(target.id, { source: 'search' }); bridge?.onObjectFocus?.(it); }
}
function buildIndexTree() {
  if (indexBuiltVersion === dataVersion) return; indexBuiltVersion = dataVersion;
  let html = '';
  for (const b of BASINS) {
    const ns = data.needs.filter((n) => n.basin === b.id);
    const bc = hexOf(mixArr(BASIN_RGB[b.id].day, BASIN_RGB[b.id].night, nightF()));
    html += `<div class="idx-basin" style="--bc:${bc}"><div class="idx-basin-head"><span class="bglyph">${b.glyph}</span><b>${b.name}</b><small>${ns.length} 条需求流 · ${b.latin}</small></div>`;
    for (const n of ns) {
      const open = data.needs.indexOf(n) < 2;
      html += `<details class="idx-need" ${open ? 'open' : ''}><summary><span class="tri">▸</span><span>${esc(n.short)}</span><span class="st ${n.status}"></span></summary><div class="idx-need-body"><button type="button" class="idx-link need-btn" data-locate-need="${n.id}">⌖ 定位整条流域 · ${STATUS_CN[n.status]} ${n.doneTasks}/${n.totalTasks} 已完成</button>`;
      for (const sid of n.stageIds) {
        const st = data.stageById[sid];
        html += `<details class="idx-stage" style="--bc:${bc}"><summary><span class="tri">▸</span><span>${String(st.index + 1).padStart(2, '0')} ${esc(st.name)}</span><span class="stg">${(st.stateLabel || STAGE_STATUS_CN[st.state])} ${st.doneTasks}/${st.totalTasks} 已完成</span></summary><div class="idx-tasks"><button type="button" class="idx-link" data-locate-stage="${st.id}">⌖ 定位阶段台地</button>`;
        for (const tid of st.taskIds) { const t = data.taskById[tid]; html += `<button type="button" class="idx-link task" data-locate-task="${tid}" style="--bc:${bc}"><span class="tag">${(t.stateLabel || TASK_STATUS_CN[t.status])}</span><span>${esc(t.title)}</span></button>`; }
        html += `</div></details>`;
      }
      html += `</div></details>`;
    }
    html += `</div>`;
  }
  indexTreeEl.innerHTML = html;
}
function openIndex() {
  if (state.overlay) closeOverlay(); state.overlay = 'index'; buildIndexTree(); indexEl.hidden = false; noteEl.classList.add('is-hidden'); setHover(null); tooltipEl.hidden = true;
  setTimeout(() => { const first = indexEl.querySelector('summary'); if (first) first.focus({ preventScroll: true }); }, 30);
}

// -------- pointer / keyboard input ----------
const pointer = { down: false, x: 0, y: 0, lastX: 0, lastY: 0, moved: false, id: null, mode: null, activePointers: new Map(), pinchDist: 0, pinchDepth: 0, lastMoveT: 0, vx: 0, vy: 0, historyT: [] };
function noteInput(kind, t0) { const m = { kind, t0: t0 ?? performance.now(), t1: null, latency: null }; metrics.pending.push(m); metrics.inputs.push(m); if (metrics.pending.length > 80) metrics.pending.splice(0, metrics.pending.length - 80); if (metrics.inputs.length > 700) metrics.inputs.splice(0, metrics.inputs.length - 700); state.lastInputKind = kind; }
function markInputDoneAtFrame(frameStart) { for (const p of metrics.pending) { if (p.t1 == null) { p.t1 = frameStart; p.latency = p.t1 - p.t0; } } }
function evtPos(e) { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 && e.pointerType === 'mouse') return;
  noteInput('pointerdown');
  if (state.overlay) return;
  const { x, y } = evtPos(e); pointer.activePointers.set(e.pointerId, { x, y });
  if (pointer.activePointers.size === 2) {
    // begin pinch (depth zoom), cancel drag
    pointer.down = false; pointer.mode = 'pinch'; cancelNav(); inertia.vx = inertia.vy = 0; zoomAnchor = null;
    const pts = [...pointer.activePointers.values()]; pointer.pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1; pointer.pinchDepth = target.d; return;
  }
  const r = minimapRect();
  if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
    // minimap jump
    cancelNav(); inertia.vx = inertia.vy = 0; zoomAnchor = null; pointer.mode = 'minimap'; pointer.down = true;
    const padX = 13; const relX = clamp((x - (r.x + padX)) / (r.w - padX * 2), 0, 1); target.t = t0r + relX * spanRel; clampState(target);
    return;
  }
  if (y > H - 64 && x > 240) {
    cancelNav(); inertia.vx = inertia.vy = 0; zoomAnchor = null; pointer.mode = 'ruler'; pointer.down = true; pointer.x = pointer.lastX = x; pointer.y = pointer.lastY = y;
    const x0 = W < 1360 ? 250 : 280, x1 = W - 104; const t = cam.t + ((clamp(x, x0, x1) - W / 2) / cam.s); target.t = t; clampState(target); return;
  }
  pointer.down = true; pointer.moved = false; pointer.id = e.pointerId; pointer.mode = 'pan'; pointer.x = pointer.lastX = x; pointer.y = pointer.lastY = y; pointer.historyT = [{ x, y, t: performance.now() }]; pointer.vx = 0; pointer.vy = 0;
  canvas.setPointerCapture?.(e.pointerId);
  canvas.classList.add('is-dragging');
});
canvas.addEventListener('pointermove', (e) => {
  const { x, y } = evtPos(e);
  if (pointer.activePointers.has(e.pointerId)) pointer.activePointers.set(e.pointerId, { x, y });
  if (pointer.mode === 'pinch' && pointer.activePointers.size >= 2) {
    const pts = [...pointer.activePointers.values()]; const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
    const ratio = dist / pointer.pinchDist; if (ratio > 1.0 || ratio < 1) { target.d = clamp(pointer.pinchDepth + Math.log(ratio) * 1.25, 0, 3); if (target.d > 0) ensureFocusForDepth(pts[0].x, pts[0].y); }
    return;
  }
  if (pointer.down && (pointer.mode === 'minimap' || pointer.mode === 'ruler')) {
    if (pointer.mode === 'minimap') { const r = minimapRect(); const padX = 13; target.t = t0r + clamp((x - (r.x + padX)) / (r.w - padX * 2), 0, 1) * spanRel; clampState(target); }
    else { target.t = cam.t + ((x - W / 2) / cam.s); clampState(target); }
    return;
  }
  if (!pointer.down) { updateHover(x, y); return; }
  if (pointer.mode !== 'pan') return;
  const dx = x - pointer.lastX, dy = y - pointer.lastY; const nowT = performance.now();
  if (!pointer.moved && Math.hypot(x - pointer.x, y - pointer.y) > 4) { pointer.moved = true; cancelNav(); inertia.vx = inertia.vy = 0; zoomAnchor = null; setHover(null); tooltipEl.hidden = true; }
  if (!pointer.moved) return;
  const dtime = Math.max(1, nowT - pointer.lastMoveT); pointer.lastMoveT = nowT;
  // immediate pan on target & cam
  const dtDays = dx / cam.s; target.t -= dtDays; cam.t -= dtDays;
  if (cam.d > 0.05 || target.d > 0.05) { const du = dy / UP; target.u -= du; cam.u -= du; }
  clampState(target); clampState(cam);
  pointer.vx = lerp(pointer.vx, dx / dtime, 0.55); pointer.vy = lerp(pointer.vy, dy / dtime, 0.55);
  pointer.lastX = x; pointer.lastY = y; pointer.lastMoveT = nowT;
  if (pointer.historyT.length > 6) pointer.historyT.shift(); pointer.historyT.push({ x, y, t: nowT });
});
function endPointer(e) {
  const { x, y } = evtPos(e); pointer.activePointers.delete(e.pointerId);
  if (pointer.mode === 'pinch') { if (pointer.activePointers.size === 0) { pointer.mode = null; pointer.down = false; } return; }
  if (!pointer.down) return;
  const wasMode = pointer.mode; const moved = pointer.moved; pointer.down = false; pointer.id = null; canvas.classList.remove('is-dragging');
  try { if (canvas.hasPointerCapture?.(e.pointerId)) canvas.releasePointerCapture(e.pointerId); } catch { /* pointer capture already released */ }
  if (wasMode === 'pan' && moved) {
    // inertia from recent velocity
    const speed = Math.hypot(pointer.vx, pointer.vy);
    if (speed > 0.06 && !reducedMotion) { inertia.vx = pointer.vx; inertia.vy = pointer.vy; } else { inertia.vx = inertia.vy = 0; }
    pointer.mode = null; pointer.moved = false; return;
  }
  pointer.mode = null; pointer.moved = false; pointer.vx = pointer.vy = 0;
  if (wasMode === 'minimap' || wasMode === 'ruler') return;
  // click (pan didn't move)
  if (wasMode === 'pan') handleClick(x, y);
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('pointerleave', (e) => { if (!pointer.down) { setHover(null); tooltipEl.hidden = true; } });
canvas.addEventListener('dblclick', (e) => { e.preventDefault(); const { x, y } = evtPos(e); handleClick(x, y, true); });
function handleClick(px, py, isDbl = false) {
  const hit = pickAt(px, py); if (!hit) return;
  if (hit.kind === 'need') { if (cam.d < 0.25 || isDbl) diveToNeed(hit.id); }
  else if (hit.kind === 'neighbor') migrateTo(hit.id);
  else if (hit.kind === 'stage') { if (cam.d < 2.2 || isDbl) diveToStage(hit.id); else { focus.stageId = hit.id; needsEditorial = needsNote = true; } }
  else if (hit.kind === 'task') { diveToTask(hit.id); }
  else if (hit.kind === 'artifact') {
    const a = hit.artifact;
    if (a.kind === 'dep') { if (a.clickable) migrateTo(a.payload.task.needId, { taskId: a.id }); }
    else if (a.kind === 'evidence' || a.kind === 'doc' || a.kind === 'agent') {
      state.selectedArtifact = { kind: a.kind, id: a.id }; needsNote = false;
      announce(`${a.title}。${a.sub}`);
      // light up? handled via hover state; set hover artifact
    }
  }
}
function ensureFocusForDepth(px, py) {
  const hit = hitMacroNeed(px, py, 16);
  if (hit) { if (focus.needId !== hit.id) setFocusForNeed(hit); return; }
  if (!focus.needId) { const n = (data.needs[0] || {id:'',defaultStageId:null,defaultTaskId:null}); setFocusForNeed(n); }
  ensureFocus();
}
canvas.addEventListener('wheel', (e) => {
  if (state.overlay) return;
  e.preventDefault(); noteInput('wheel');
  cancelNav(); inertia.vx = inertia.vy = 0;
  const { x, y } = evtPos(e); let dy = e.deltaY; if (e.deltaMode === 1) dy *= 16; else if (e.deltaMode === 2) dy *= H;
  const zoomGesture = e.ctrlKey || e.metaKey;
  if (zoomGesture) {
    // depth zoom (trackpad pinch also arrives as ctrl+wheel); pointer's time stays anchored because s does not change
    zoomAnchor = null;
    if (target.d < 0.18) ensureFocusForDepth(x, y);
    target.d = clamp(target.d - dy * 0.0026, 0, 3);
    if (target.d > 0.02) ensureFocus();
    if (target.d < 0.001) target.d = 0;
    // keep time under pointer stable (already), also keep vertical pointer anchor by not moving cam.u
    return;
  }
  if (e.shiftKey) { target.t -= dy / target.s; if (target.d > 0.05) target.u -= dy * 0.0005 / UP * 0; clampState(target); return; }
  if (Math.abs(e.deltaX) > Math.abs(dy) * 1.2 && Math.abs(e.deltaX) > 0.5) { target.t += e.deltaX / target.s; clampState(target); return; }
  // time zoom anchored at pointer
  const tWorld = cam.t + (x - W / 2) / cam.s;
  const factor = Math.exp(-dy * 0.00145);
  target.s = clamp(target.s * factor, sFit, sMax);
  zoomAnchor = { t: tWorld, px: x };
  target.t = tWorld - (x - W / 2) / target.s; clampState(target);
}, { passive: false });

// rail pointer drag / clicks
railTrack.addEventListener('pointerdown', (e) => {
  if (e.target.closest('.rail-stop')) return;
  e.stopPropagation(); noteInput('rail'); cancelNav(); inertia.vx = inertia.vy = 0; zoomAnchor = null;
  const rect = railTrack.getBoundingClientRect(); const setFromY = (yy) => { const f = clamp((yy - rect.top) / rect.height, 0, 1); target.d = f * 3; if (target.d > 0.01) ensureFocus(); };
  railTrack.setPointerCapture?.(e.pointerId); railTrack._drag = true; setFromY(e.clientY);
  const onMove = (ev) => { if (railTrack._drag) setFromY(ev.clientY); };
  const onUp = () => { railTrack._drag = false; window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); };
  listen('pointermove', onMove); listen('pointerup', onUp);
});
railTrack.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); target.d = clamp((nav ? nav.to.d : target.d) + 0.25, 0, 3); if (target.d > 0) ensureFocus(); }
  else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); target.d = clamp((nav ? nav.to.d : target.d) - 0.25, 0, 3); if (target.d <= 0.01) { goSurface(); } }
  else if (e.key === 'Home') { e.preventDefault(); goSurface(); } else if (e.key === 'End') { e.preventDefault(); railJump(3); }
});
root.querySelectorAll('.rail-stop').forEach((el) => el.addEventListener('click', (e) => { e.stopPropagation(); noteInput('rail-stop'); railJump(Number(el.dataset.depth)); }));

// global keyboard
listen('keydown', (e) => {
  const inInput = e.target === searchInput || e.target.tagName === 'INPUT';
  if (state.overlay === 'search') {
    if (e.key === 'Escape') { e.preventDefault(); closeOverlay(); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); searchSel.active = (searchSel.active + 1) % Math.max(1, searchSel.items.length); updateSearchActive(); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); searchSel.active = (searchSel.active - 1 + searchSel.items.length) % Math.max(1, searchSel.items.length); updateSearchActive(); return; }
    if (e.key === 'Enter') { e.preventDefault(); selectSearchIndex(searchSel.active); return; }
    if (e.key === 'Tab') { /* keep focus inside search */ e.preventDefault(); searchInput.focus(); return; }
    return;
  }
  if (state.overlay === 'index') {
    if (e.key === 'Escape') { e.preventDefault(); closeOverlay(); }
    return;
  }
  if (inInput) return;
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); noteInput('key'); openSearch(); return; }
  if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); noteInput('key'); goBack(); return; }
  if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); noteInput('key'); goForward(); return; }
  if (e.key === 'Backspace') { e.preventDefault(); noteInput('key'); if (!goBack()) announce('当前已是最初镜头。'); return; }
  if (e.key === 'Escape') { if (hover) { setHover(null); tooltipEl.hidden = true; } return; }
  if (e.key === '/' || (mod && e.key.toLowerCase() === 'f')) { e.preventDefault(); noteInput('key'); openSearch(); return; }
  if (e.key.toLowerCase() === 'l' && !mod) { e.preventDefault(); noteInput('key'); triggerLive(); return; }
  if (e.key.toLowerCase() === 'p' && !mod) { e.preventDefault(); togglePerf(); return; }
  if (e.key.toLowerCase() === 'i' && !mod) { e.preventDefault(); openIndex(); return; }
  if (e.key === '?' ) { e.preventDefault(); openIndex(); return; }
  if (e.key === '[') { e.preventDefault(); noteInput('key'); stepDepth(-1); return; }
  if (e.key === ']') { e.preventDefault(); noteInput('key'); stepDepth(1); return; }
  if (e.key === '+' || e.key === '=') { e.preventDefault(); noteInput('key'); cancelNav(); zoomAnchor = { t: cam.t, px: W / 2 }; target.s = clamp(target.s * 1.28, sFit, sMax); target.t = zoomAnchor.t - (W / 2 - W / 2) / target.s; return; }
  if (e.key === '-' || e.key === '_') { e.preventDefault(); noteInput('key'); cancelNav(); zoomAnchor = { t: cam.t, px: W / 2 }; target.s = clamp(target.s / 1.28, sFit, sMax); target.t = zoomAnchor.t; return; }
  if (e.key === 'ArrowLeft') { e.preventDefault(); noteInput('key'); cancelNav(); inertia.vx = inertia.vy = 0; zoomAnchor = null; target.t -= (W * 0.11) / target.s; clampState(target); return; }
  if (e.key === 'ArrowRight') { e.preventDefault(); noteInput('key'); cancelNav(); inertia.vx = inertia.vy = 0; zoomAnchor = null; target.t += (W * 0.11) / target.s; clampState(target); return; }
  if (e.key === 'ArrowUp') { e.preventDefault(); noteInput('key'); cancelNav(); inertia.vx = inertia.vy = 0; zoomAnchor = null; if (target.d > 0.05) { target.u -= 0.12; clampState(target); } else { stepDepth(1); } return; }
  if (e.key === 'ArrowDown') { e.preventDefault(); noteInput('key'); cancelNav(); inertia.vx = inertia.vy = 0; zoomAnchor = null; if (target.d > 0.05) { target.u += 0.12; clampState(target); } else { stepDepth(-1); } return; }
  if (e.key === 'Home' || e.key === '0') { e.preventDefault(); noteInput('key'); goSurface(); return; }
  if (e.key === 'Enter') { noteInput('key'); if (hover && hover.kind === 'need') diveToNeed(hover.id); else if (hover && hover.kind === 'stage') diveToStage(hover.id); else if (hover && hover.kind === 'task') diveToTask(hover.id); else if (hover && hover.kind === 'neighbor') migrateTo(hover.id); else if (cam.d > 0.5 && cam.d < 1.4) stepDepth(1); return; }
});

// -------- DOM UI wiring ----------
$('#btnSearch').addEventListener('click', () => openSearch());
$('#btnIndex').addEventListener('click', () => openIndex());
$('#indexClose').addEventListener('click', () => closeOverlay());
$('#btnLive').addEventListener('click', () => triggerLive());
$('#btnPerf').addEventListener('click', () => togglePerf());
searchInput.addEventListener('input', () => { noteInput('type'); renderSearchResults(); });
searchEl.addEventListener('click', (e) => { if (e.target === searchEl) { closeOverlay(); return; } const si = e.target.closest('[data-si]'); if (si) { selectSearchIndex(Number(si.dataset.si)); return; } const sg = e.target.closest('[data-sugg]'); if (sg) { searchInput.value = sg.dataset.sugg; renderSearchResults(); searchInput.focus(); } });
indexEl.addEventListener('click', (e) => {
  if (e.target === indexEl) { closeOverlay(); return; }
  const nBtn = e.target.closest('[data-locate-need]'); if (nBtn) { closeOverlay(); diveToNeed(nBtn.dataset.locateNeed, { source: 'index' }); return; }
  const sBtn = e.target.closest('[data-locate-stage]'); if (sBtn) { closeOverlay(); diveToStage(sBtn.dataset.locateStage, { source: 'index' }); return; }
  const tBtn = e.target.closest('[data-locate-task]'); if (tBtn) { closeOverlay(); diveToTask(tBtn.dataset.locateTask, { source: 'index' }); return; }
});
noteEl.addEventListener('click', (e) => {
  const t = e.target.closest('[data-action],[data-neighbor],[data-task],[data-migrate-task],[data-object]'); if (!t) return;
  if (t.dataset.object) { e.stopPropagation(); bridge?.onObjectFocus?.({ type: t.dataset.object, id: t.dataset.objectId }); return; }
  if (t.dataset.neighbor) { migrateTo(t.dataset.neighbor); return; }
  if (t.dataset.task) { diveToTask(t.dataset.task); return; }
  if (t.dataset.migrateTask) { migrateTo(t.dataset.migrateNeed, { taskId: t.dataset.migrateTask }); return; }
  const act = t.dataset.action;
  if (act === 'toggle-note') { state.noteCollapsed = !state.noteCollapsed; needsNote = true; }
  else if (act === 'back') goBack();
  else if (act === 'dive-stage') { const st = data.stageById[focus.stageId] || data.stageById[focus.needId && data.needById[focus.needId].defaultStageId]; if (st) diveToStage(st.id); }
  else if (act === 'dive-task-current') { const t2 = data.taskById[focus.taskId]; if (t2) diveToTask(t2.id); }
  else if (act === 'up-stage') { const t2 = data.taskById[focus.taskId]; if (t2) diveToStage(t2.stageId); }
  noteEl.scrollTop = 0;
});
function togglePerf() { state.perf = !state.perf; perfEl.hidden = !state.perf; if (state.perf) updatePerfHud(); }

// -------- performance metrics ----------
function percentile(arr, p) { if (!arr.length) return 0; const a = [...arr].sort((x, y) => x - y); return a[clamp(Math.ceil(p * a.length) - 1, 0, a.length - 1)]; }
function summarizeMetrics() {
  const fr = metrics.frames; const intervals = fr.map((f) => f.interval).filter((x) => x > 0); const renders = fr.map((f) => f.render); const inputs = metrics.inputs.filter((i) => i.latency != null).map((i) => i.latency);
  const sortedI = [...intervals].sort((a, b) => a - b); const dur = intervals.reduce((a, b) => a + b, 0);
  const gapsOver33 = intervals.filter((x) => x > 33.4).length, gapsOver50 = intervals.filter((x) => x > 50).length, gapsOver100 = intervals.filter((x) => x > 100).length;
  return {
    samples: { frames: fr.length, inputs: inputs.length, windowMs: Math.round(dur) }, 
    rafIntervalMs: { median: +percentile(intervals, 0.5).toFixed(2), p95: +percentile(intervals, 0.95).toFixed(2), p99: +percentile(intervals, 0.99).toFixed(2), max: +(Math.max(0, ...intervals)).toFixed(2), mean: +(intervals.length ? dur / intervals.length : 0).toFixed(2) },
    jsRenderMs: { median: +percentile(renders, 0.5).toFixed(2), p95: +percentile(renders, 0.95).toFixed(2), p99: +percentile(renders, 0.99).toFixed(2), max: +(Math.max(0, ...renders)).toFixed(2), mean: +(renders.length ? renders.reduce((a, b) => a + b, 0) / renders.length : 0).toFixed(2) },
    inputToNextFrameMs: { count: inputs.length, median: +percentile(inputs, 0.5).toFixed(2), p95: +percentile(inputs, 0.95).toFixed(2), max: +(Math.max(0, ...inputs)).toFixed(2) },
    framesOver33ms: gapsOver33, framesOver50ms: gapsOver50, framesOver100ms: gapsOver100, estimatedFps: dur ? +(1000 * intervals.length / dur).toFixed(1) : 0,
    navRuns: metrics.navDurations.length, generatedAt: fmtFull(NOW), note: 'rAF interval = delta between consecutive rAF callbacks (performance.now at frame entry); jsRenderMs = camera+draw command time; Canvas rasterisation may complete after JS returns. inputToNextFrameMs = event handler entry → next rAF entry.'
  };
}
function resetMetrics() { metrics.frames.length = 0; metrics.inputs.length = 0; metrics.pending.length = 0; metrics.navDurations.length = 0; }
function updatePerfHud() {
  const m = summarizeMetrics();
  perfEl.innerHTML = `<b>CHRONOSCAPE · LIVE TELEMETRY</b>\nFPS ~ ${m.estimatedFps}   rAF med ${m.rafIntervalMs.median}ms p95 ${m.rafIntervalMs.p95}ms\nJS+draw med ${m.jsRenderMs.median}ms p95 ${m.jsRenderMs.p95}ms\ninput→frame med ${m.inputToNextFrameMs.median}ms p95 ${m.inputToNextFrameMs.p95}ms (${m.inputToNextFrameMs.count})\ncam t ${cam.t.toFixed(3)}d  u ${cam.u.toFixed(3)}  s ${cam.s.toFixed(2)}px/d\nzoom ×${(cam.s / sFit).toFixed(2)}  depth ${cam.d.toFixed(2)}  mode ${ui.mode}\nframes ${m.samples.frames}  >50ms ${m.framesOver50ms}  dpr ${DPR}  ${W}×${H}`;
}

// -------- animation loop --------
function updateCamera(now, dtMs) {
  const dt = Math.min(64, Math.max(0.01, dtMs));
  if (nav) {
    const el = now - nav.start; const k = clamp(el / nav.dur, 0, 1); const e = easeInOut(k);
    cam.t = lerp(nav.from.t, nav.to.t, e); cam.u = lerp(nav.from.u, nav.to.u, e); cam.s = lerp(nav.from.s, nav.to.s, e); cam.d = lerp(nav.from.d, nav.to.d, e);
    target.t = nav.to.t; target.u = nav.to.u; target.s = nav.to.s; target.d = nav.to.d;
    inertia.vx = inertia.vy = 0; zoomAnchor = null;
    if (k >= 1) {
      cam.t = nav.to.t; cam.u = nav.to.u; cam.s = nav.to.s; cam.d = nav.to.d; nav = null;
      if (pendingClearFocus) { pendingClearFocus = false; focus = { needId: null, stageId: null, taskId: null }; needsEditorial = true; needsNote = true; ui.noteKey = ''; }
    }
    return;
  }
  // inertia
  if (Math.abs(inertia.vx) > 0.005 || Math.abs(inertia.vy) > 0.005) {
    const vx = inertia.vx, vy = inertia.vy; const days = vx * dt / cam.s;
    target.t -= days; cam.t -= days;
    if (cam.d > 0.05 || target.d > 0.05) { const du = vy * dt / UP; target.u -= du; cam.u -= du; }
    const decay = Math.exp(-dt / 230); inertia.vx *= decay; inertia.vy *= decay; if (Math.abs(inertia.vx) < 0.006) inertia.vx = 0; if (Math.abs(inertia.vy) < 0.006) inertia.vy = 0; clampState(target); clampState(cam);
  }
  // depth smoothing
  const depthDiff = Math.abs(target.d - cam.d);
  const kd = 1 - Math.exp(-dt / (depthDiff > 0.02 ? 190 : 110)); cam.d += (target.d - cam.d) * kd; if (Math.abs(target.d - cam.d) < 0.0006) cam.d = target.d;
  // u smoothing
  if (!pointer.down || pointer.mode !== 'pan') { cam.u += (target.u - cam.u) * (1 - Math.exp(-dt / 120)); if (Math.abs(target.u - cam.u) < 0.0003) cam.u = target.u; if (cam.d < 0.01) { target.u = 0; cam.u = 0; } }
  // s smoothing + anchor
  const ks = 1 - Math.exp(-dt / 75); cam.s += (target.s - cam.s) * ks; if (Math.abs(target.s - cam.s) < 0.0004 * sFit) cam.s = target.s;
  if (zoomAnchor) {
    cam.t = zoomAnchor.t - (zoomAnchor.px - W / 2) / cam.s; target.t = zoomAnchor.t - (zoomAnchor.px - W / 2) / target.s; clampState(target);
    if (Math.abs(cam.s - target.s) < 0.0005) zoomAnchor = null;
  } else if (!pointer.down) {
    cam.t += (target.t - cam.t) * (1 - Math.exp(-dt / 95)); if (Math.abs(target.t - cam.t) < 0.0004) cam.t = target.t;
  } else if (pointer.mode === 'minimap' || pointer.mode === 'ruler') {
    cam.t += (target.t - cam.t) * (1 - Math.exp(-dt / 70));
  }
  if (!pointer.down) { clampState(target); }
  cam.d = clamp(cam.d, 0, 3);
  // if user wheeled depth down to zero, no forced focus clearing; basin alpha handles it
}
let hudTick = 0;
function frame(now) {
  rafId = requestAnimationFrame(frame);
  const frameStart = performance.now();
  const interval = lastFrameStart ? frameStart - lastFrameStart : 0; lastFrameStart = frameStart;
  markInputDoneAtFrame(frameStart);
  const dt = interval || 16.67; motionTime += (reducedMotion ? 0.15 : 1) * dt / 1000;
  updateCamera(frameStart, dt);
  render(frameStart);
  const renderMs = performance.now() - frameStart;
  metrics.frames.push({ t: +frameStart.toFixed(2), interval: +interval.toFixed(3), render: +renderMs.toFixed(3) });
  if (metrics.frames.length > 1500) metrics.frames.splice(0, metrics.frames.length - 1500);
  // UI sync only when needed
  updateMode();
  if (state.perf) { hudTick++; if (hudTick % 12 === 0) updatePerfHud(); }
  // ticker rotation / event expiry
  const wall = Date.now();
  if (wall > ticker.eventUntil && ticker.mode === 'event') { ticker.mode = 'auto'; refreshTideMsgs(); showTickerAuto(); }
  if (ticker.mode === 'auto') {
    if (!tideMsgs.length) refreshTideMsgs();
    if (wall - (frame._lastTicker || 0) > 5200) { frame._lastTicker = wall; ticker.msgIdx = (ticker.msgIdx + 1) % tideMsgs.length; showTickerAuto(); }
  }
  // refresh tooltip if hovering while data changes not needed
  if (hover && !pointer.down && frameStart - (frame._lastHoverCheck || 0) > 140) { frame._lastHoverCheck = frameStart; updateHover(hoverPointer.x, hoverPointer.y); }
}

// -------- boot --------
function boot() {
  resize();
  cam.t = target.t = (t0r + t1r) / 2; cam.s = target.s = sFit; cam.u = target.u = 0; cam.d = target.d = 0;
  clampState(target); clampState(cam);
  refreshTideMsgs(); showTickerAuto(); updateLiveButton();
  const sum = data.summary;
  srSummary.textContent = `Chronoscape 时脉地貌真实 NextGen 快照 v${data.snapshot?.version ?? '?'}：${sum.totals.needs} 条需求，${sum.totals.active} 条进行中，${sum.totals.completed} 条已完成历史；${sum.totals.phases} 个阶段，${sum.totals.tasks} 条任务，${sum.totals.evidence} 条证据，${sum.totals.docs} 份文档，${sum.totals.agentActs} 条 Agent 活动。`;
  canvas.focus({ preventScroll: true });
  root.querySelectorAll('.rail-stop').forEach((el) => el.setAttribute('aria-label', `${el.querySelector('b').textContent}，业务深度 ${el.dataset.depth}`));
  // URL params: ?live=1 auto-demo, ?search=... open search, ?perf=1 show perf, ?depth=..&need=..&task=.. optional deep-link
  const qs = new URLSearchParams(location.search);
  if (qs.get('perf') === '1') { state.perf = true; perfEl.hidden = false; setTimeout(updatePerfHud, 300); }
  if (qs.get('search')) setTimeout(() => openSearch(qs.get('search')), 250);
  if (qs.get('need')) { const n = data.needById[qs.get('need')]; if (n) { setFocusForNeed(n); if (qs.get('task') && data.taskById[qs.get('task')]) { const t = data.taskById[qs.get('task')]; focus.needId = t.needId; focus.stageId = t.stageId; focus.taskId = t.id; const to = frameOfTask(data.needById[t.needId], t); Object.assign(cam, to); Object.assign(target, to); } else { const to = frameOfNeed(n, 1); Object.assign(cam, to); Object.assign(target, to); } clampState(cam); clampState(target); needsEditorial = needsNote = true; } }
  requestAnimationFrame(frame);
}
listen('error', (e) => { console.error('[chronoscape]', e.message); });

// -------- public API for evidence and evaluation --------
const api = {
  version: '1.0.0-candidate',
  getState() { const settled = !nav && Math.abs(cam.t - target.t) < 0.002 && Math.abs(cam.s - target.s) < 0.01 && Math.abs(cam.d - target.d) < 0.002 && Math.abs(cam.u - target.u) < 0.002 && Math.abs(inertia.vx) < 0.01; return { cam: { ...cam }, target: { ...target }, focus: { ...focus }, level: ui.level, mode: ui.mode, sFit, sMax, UP, CENTER_Y, W, H, DPR, nav: nav ? { label: nav.label || '', dur: nav.dur } : null, settled, historyDepth: history_.length, forwardDepth: fwd_.length, dataVersion, liveIndex, spanDaysVisible: +(W / cam.s).toFixed(2), zoomFactor: +(cam.s / sFit).toFixed(3) }; },
  getSummary() { return { ...data.summary, totals: { ...data.summary.totals }, evidence: data.evidence.length, generatedNeeds: data.needs.map((n) => ({ id: n.id, title: n.title, basin: n.basin, status: n.status, progress: n.progress, start: fmtDateTime(n.start), due: fmtDateTime(n.due), originalDue: n.originalDue ? fmtDateTime(n.originalDue) : null, ghosts: n.ghosts.map((g) => ({ due: fmtDateTime(g.due), kind: g.kind })), stages: n.stageIds.map((id) => { const s = data.stageById[id]; return { id, name: s.name, state: s.state, progress: s.progress, tasks: s.taskIds.length, start: fmtDateTime(s.start), end: fmtDateTime(s.end) }; }) })) }; },
  getCounts() { const t = { stages: data.stages.length, tasks: data.tasks.length, evidence: data.evidence.length, docs: data.docs.length, agentActs: data.agentActs.length, links: data.links.length, crossDeps: data.crossDeps.length, needs: data.needs.length }; return t; },
  metrics() { return summarizeMetrics(); },
  resetMetrics,
  worldAt(px, py) { return { t: cam.t + (px - W / 2) / cam.s, u: cam.u + (py - CENTER_Y) / UP }; },
  screenOf(kind, id) {
    if (kind === 'need') { const n = data.needById[id || 'n01']; if (!n) return null; const t = rel((n.start + n.due) / 2); if (cam.d < 0.5) return { x: X(t), y: Y(macroLatAt(n, t)), t, u: macroLatAt(n, t) }; if (focus.needId === n.id) { const lay = computeScene(cam.d); const u = lay.spineU(t); return { x: X(t), y: Y(u), t, u }; } return null; }
    if (kind === 'task' || kind === 'stage' || kind === 'needAt') {
      const lay = computeScene(cam.d); if (!lay.valid) return null;
      if (kind === 'task') { const tp = lay.taskPoints[id || focus.taskId]; if (!tp) return null; return { x: X(tp.t), y: Y(tp.u), t: tp.t, u: tp.u }; }
      if (kind === 'stage') { const sl = lay.stageLayout.find((s) => s.st.id === (id || focus.stageId)); if (!sl) return null; return { x: X(sl.tMid), y: Y(sl.uMid), t: sl.tMid, u: sl.uMid }; }
    }
    if (kind === 'artifact') { const a = scene.artifacts.find((x) => x.id === id || x.key === id); return a ? { x: a.x, y: a.y, title: a.title } : null; }
    return null;
  },
  getArtifacts() { return scene.artifacts.map((a) => ({ kind: a.kind, id: a.id, key: a.key, x: +a.x.toFixed(2), y: +a.y.toFixed(2), r: a.r, title: a.title, sub: a.sub, clickable: a.clickable })); },
  getHits() { return scene.hits.map((h) => ({ kind: h.kind, id: h.id, x: +(h.x || 0).toFixed(2), y: +(h.y || 0).toFixed(2), r: h.r, rx: h.rx, ry: h.ry })); },
  getNeighborLabelHits() { return scene.neighborLabelHits.map((r) => ({ ...r })); },
  getTooltip() { return tooltipEl.hidden ? null : tooltipEl.innerText; },
  pickAt(px, py) { const h = pickAt(px, py); return h ? { kind: h.kind, id: h.id || null, title: h.artifact ? h.artifact.title : null } : null; },
  getNeighbors(needId) { const fid = needId || focus.needId; return (data.neighbors[fid] || []).map((nb) => { const n = data.needById[nb.needId]; return { id: n.id, title: n.title, status: n.status, role: roleForNeighbor(fid, n).role, note: nb.links[0]?.note }; }); },
  async waitSettled(timeoutMs = 5000) { const t0 = performance.now(); while (performance.now() - t0 < timeoutMs) { const s = this.getState(); if (s.settled) { await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); return true; } await new Promise((r) => setTimeout(r, 16)); } return false; },
  diveToNeed, diveToStage, diveToTask, migrateTo, goBack, goForward, goSurface, triggerLive, togglePerf,
  async focusNeed(id, opts) { diveToNeed(id, opts); return this.waitSettled(); },
  async focusStage(id, opts) { diveToStage(id, opts); return this.waitSettled(); },
  async focusTask(id, opts) { diveToTask(id, opts); return this.waitSettled(); },
  async back() { const ok = goBack(); if (ok) await this.waitSettled(); return ok; },
  async forward() { const ok = goForward(); if (ok) await this.waitSettled(); return ok; },
  async surface() { goSurface(); return this.waitSettled(); },
  openSearch, closeOverlay, triggerSearch(q) { searchInput.value = q; renderSearchResults(); },
  getSearchState() { return { count: searchSel.items.length, active: searchSel.active, items: searchSel.items.slice(0, 20).map((it) => ({ type: it.type, id: it.id, title: it.title, sub: it.sub })) }; },
  triggerArtifact(kind, id) { if (kind === 'task') diveToTask(id); },
  getData() { return data; },
  getHistory() { return { back: history_.map((s) => ({ label: s.label, cam: s.cam, focus: s.focus })), forward: fwd_.length }; },
  setTimeZoomAt(px, factor) { /* test helper for keyboard-equivalent zoom without synthetic wheel */ },
  getLiveLog() { return eventLog.slice(); }
};



  // ---- Product live-data bridge (real Host snapshots only) -------------------------------
  function applyRealSnapshot(snapshot, meta = {}) {
    const keepCam = { ...cam }; const keepFocus = { ...focus };
    setChronoscapeSnapshot(snapshot);
    data = buildData(); searchIndex = buildSearchIndex(data); dataVersion++; terrainCache = null; indexBuiltVersion = 0; eventPulse = null;
    focus = keepFocus; ensureFocus();
    Object.assign(cam, keepCam); Object.assign(target, keepCam); clampState(cam); clampState(target);
    needsEditorial = needsNote = true; refreshTideMsgs(); ticker.msgIdx = 0; updateLiveButton();
    const sum = data.summary;
    srSummary.textContent = `Chronoscape 真实 NextGen 快照 v${snapshot.version}：${sum.totals.needs} 条需求，${sum.totals.active} 条进行中，${sum.totals.completed} 条已完成历史；${sum.totals.phases} 个阶段，${sum.totals.tasks} 个任务，${sum.totals.evidence} 条证据，${sum.totals.docs} 份文档，${sum.totals.agentActs} 条 Agent 活动。`;
    if (meta.message) {
      ticker.eventUntil = Date.now() + 9000; ticker.mode = 'event'; tickerTimeEl.textContent = fmtClock(NOW) + ' SGT'; tickerEl.classList.add('is-event');
      tickerTextEl.innerHTML = meta.message;
      showToast(meta.title || '实时基线更新', meta.detail || '', fmtClock(NOW) + ' SGT', '真实数据');
      setTimeout(() => { if (Date.now() > ticker.eventUntil) { ticker.mode = 'auto'; refreshTideMsgs(); showTickerAuto(); } }, 9300);
    }
    return api.getState();
  }
  api.applyRealSnapshot = applyRealSnapshot;
  api.setStatusMessage = (text) => { if (!text) return; ticker.eventUntil = Date.now() + 8000; ticker.mode='event'; ticker.el?.classList?.add('is-event'); tickerTextEl.innerHTML = text; tickerTimeEl.textContent = fmtClock(NOW)+' SGT'; tickerEl.classList.add('is-event'); };
  api.focusObject = (kind, id) => {
    if (kind === 'need') { diveToNeed(id); return true; }
    if (kind === 'stage') { diveToStage(id); return true; }
    if (kind === 'task') { diveToTask(id); return true; }
    if (kind === 'evidence') { const e = data.evidenceById[id]; if (e) { diveToTask(e.taskId); return true; } }
    if (kind === 'doc') { const d = data.docById[id]; if (d) { diveToTask(d.taskId); return true; } }
    if (kind === 'agentActivity') { const a = data.agentById[id]; if (a) { diveToTask(a.taskId); return true; } }
    if (kind === 'person') {
      const need = data.needs.find((n) => n.taskIds.some((tid) => (data.taskById[tid].ownerIds || []).includes(id)));
      if (need) { diveToNeed(need.id); }
      return true;
    }
    return false;
  };
  api.refreshEditorial = () => { needsEditorial = needsNote = true; refreshTideMsgs(); };
  boot();
  host.__chronoscape = api;
  return {
    api,
    applySnapshot: applyRealSnapshot,
    destroy() {
      cancelAnimationFrame(rafId);
      for (const fn of cleanups.splice(0)) { try { fn(); } catch { /* cleanup */ } }
      try { closeOverlay(); } catch { /* already closed */ }
      try { delete host.__chronoscape; } catch { /* ignore */ }
    }
  };
}
