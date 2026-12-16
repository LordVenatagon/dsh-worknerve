// Renderer-agnostic exploration state: time-axis camera, independent semantic
// business depth, focus/migration and exact navigation history. No DOM, canvas,
// visual language or fantasy terminology lives here. Both React/SVG or any
// future renderer can drive this core and observe immutable state snapshots.
export const DAY_MS = 86400000;
export const DEPTH_LABELS = ['组合', '需求', '阶段', '任务与证据'] as const;
export const DEPTH_SUBLABELS = ['PORTFOLIO', 'REQUIREMENT', 'PHASE', 'EVIDENCE & ACTIVITY'] as const;

export interface CameraState { centerMs: number; msPerPx: number; depth: number; }
export interface FocusState { requirementId: string | null; phaseId: string | null; taskId: string | null; }
export interface Selection { type: string; id: string; }
export interface ExplorerState { camera: CameraState; focus: FocusState; selected: Selection | null; }
export interface Viewport { width: number; height: number; }
interface HistoryEntry { label: string; state: ExplorerState; at: number; }
export interface WorkspaceNavigationOptions { minSpanDays?: number; maxSpanDays?: number; }

export function clamp(v: number, lo: number, hi: number): number { return Math.max(lo, Math.min(hi, v)); }
export function cloneState(state: ExplorerState): ExplorerState { return { camera: { ...state.camera }, focus: { ...state.focus }, selected: state.selected ? { ...state.selected } : null }; }
export function timeToX(ms: number, camera: CameraState, width: number): number { return width / 2 + (ms - camera.centerMs) / camera.msPerPx; }
export function xToTime(x: number, camera: CameraState, width: number): number { return camera.centerMs + (x - width / 2) * camera.msPerPx; }
export function visibleTimeRange(camera: CameraState, width: number): { startMs: number; endMs: number; spanMs: number } { const startMs = xToTime(0, camera, width); const endMs = xToTime(width, camera, width); return { startMs, endMs, spanMs: endMs - startMs }; }
export function timeZoomFactor(wheelDeltaY: number, mode = 'wheel'): number { const dy = wheelDeltaY; return mode === 'pinch' ? Math.exp(-dy * 0.01) : Math.exp(-dy * 0.00145); }

export class WorkspaceNavigation {
  view: any;
  private options: Required<WorkspaceNavigationOptions>;
  state: ExplorerState;
  history: HistoryEntry[] = [];
  future: HistoryEntry[] = [];
  private listeners = new Set<(state: ExplorerState) => void>();
  private pendingHistory: { label: string; state: ExplorerState; at: number } | null = null;

  constructor(view: any, viewport: Viewport, options: WorkspaceNavigationOptions = {}) {
    this.view = view; this.options = { minSpanDays: options.minSpanDays ?? 2, maxSpanDays: options.maxSpanDays ?? 180 };
    const spanDays = (view.rangeEndMs - view.rangeStartMs) / DAY_MS;
    const fitMsPerPx = (view.rangeEndMs - view.rangeStartMs) / Math.max(200, viewport.width * 0.86);
    this.state = { camera: { centerMs: (view.rangeStartMs + view.rangeEndMs) / 2, msPerPx: fitMsPerPx, depth: 0 }, focus: { requirementId: null, phaseId: null, taskId: null }, selected: null };
  }
  subscribe(listener: (state: ExplorerState) => void): () => void { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  private emit() { const snap = cloneState(this.state); for (const l of this.listeners) l(snap); }
  private commit(mutate: (draft: ExplorerState) => void, record?: string) {
    if (record) this.pushHistory(record);
    mutate(this.state); this.future = []; this.emit();
  }
  private pushHistory(label: string) { this.history.push({ label, state: cloneState(this.state), at: Date.now() }); if (this.history.length > 100) this.history.shift(); this.future = []; }
  /** Call before a continuous gesture to remember its starting viewpoint once. */
  beginGesture(label = '平移/缩放'): void { if (!this.pendingHistory) this.pendingHistory = { label, state: cloneState(this.state), at: Date.now() }; }
  endGesture(): void { if (this.pendingHistory) { const changed = JSON.stringify(this.pendingHistory.state) !== JSON.stringify(this.state); if (changed) { this.history.push(this.pendingHistory); if (this.history.length > 100) this.history.shift(); this.future = []; } this.pendingHistory = null; } }

  // ---- camera / independent axes ------------------------------------------------
  fitMsPerPx(viewport: Viewport): number { return (this.view.rangeEndMs - this.view.rangeStartMs) / Math.max(200, viewport.width * 0.86); }
  limits(viewport: Viewport): { minMsPerPx: number; maxMsPerPx: number } {
    const fit = this.fitMsPerPx(viewport); return { maxMsPerPx: fit * 1.35, minMsPerPx: Math.max(DAY_MS / 240, fit * 0.12) };
  }
  clampCamera(camera: CameraState, viewport: Viewport): CameraState {
    const lim = this.limits(viewport); const msPerPx = clamp(camera.msPerPx, lim.minMsPerPx, lim.maxMsPerPx);
    const pad = (viewport.width / 2) * msPerPx; const centerMs = clamp(camera.centerMs, this.view.rangeStartMs - pad * 0.35, this.view.rangeEndMs + pad * 0.35);
    return { centerMs, msPerPx, depth: clamp(camera.depth, 0, 3) };
  }
  /** Ordinary wheel: zoom time only, preserving the time under the pointer exactly. */
  zoomTimeAt(pointerX: number, factor: number, viewport: Viewport): ExplorerState {
    const worldBefore = xToTime(pointerX, this.state.camera, viewport.width);
    const lim = this.limits(viewport); const msPerPx = clamp(this.state.camera.msPerPx / factor, lim.minMsPerPx, lim.maxMsPerPx);
    const centerMs = worldBefore - (pointerX - viewport.width / 2) * msPerPx;
    this.state.camera = this.clampCamera({ ...this.state.camera, centerMs, msPerPx }, viewport); this.emit(); return cloneState(this.state);
  }
  /** Continuous business depth axis, independent from msPerPx and centerMs. */
  setDepthContinuous(depth: number): ExplorerState { this.state.camera.depth = clamp(depth, 0, 3); this.ensureFocusForDepth(); this.emit(); return cloneState(this.state); }
  changeDepthBy(delta: number): ExplorerState { return this.setDepthContinuous(this.state.camera.depth + delta); }
  /** Snap to an integer business level (0..3); keeps time axis unchanged. */
  goToDepthLevel(level: number): ExplorerState { return this.setDepthContinuous(clamp(Math.round(level), 0, 3)); }
  panByPixels(dxPx: number, viewport: Viewport): ExplorerState { this.state.camera = this.clampCamera({ ...this.state.camera, centerMs: this.state.camera.centerMs - dxPx * this.state.camera.msPerPx }, viewport); this.emit(); return cloneState(this.state); }
  panByMs(deltaMs: number, viewport: Viewport): ExplorerState { return this.panByPixels(-deltaMs / this.state.camera.msPerPx, viewport); }
  resetTimeView(viewport: Viewport): ExplorerState { this.state.camera = this.clampCamera({ ...this.state.camera, centerMs: (this.view.rangeStartMs + this.view.rangeEndMs) / 2, msPerPx: this.fitMsPerPx(viewport) }, viewport); this.emit(); return cloneState(this.state); }
  depthLevel(): number { return Math.round(this.state.camera.depth); }
  anchorError(pointerX: number, beforeWorldMs: number, viewport: Viewport): number { return xToTime(pointerX, this.state.camera, viewport.width) - beforeWorldMs; }

  // ---- focus / navigation / history ----------------------------------------------
  private ensureFocusForDepth(): void {
    if (this.state.camera.depth <= 0.02) return;
    const f = this.state.focus;
    if (!f.requirementId || !this.view.byId.requirement.has(f.requirementId)) {
      const first = this.view.requirements[0]; if (!first) return; this.setFocusRequirement(first.id);
    }
  }
  private setFocusRequirement(id: string): void {
    const req = this.view.byId.requirement.get(id); if (!req) return;
    const phase = req.phases.find((p: any) => p.state === 'current') ?? req.phases.find((p: any) => p.state === 'next') ?? req.phases[0] ?? null;
    const task = phase?.taskIds.map((tid: string) => this.view.byId.task.get(tid)).find((t: any) => t && (t.state === 'active' || t.state === 'blocked' || t.state === 'ready')) ?? (phase?.taskIds[0] ? this.view.byId.task.get(phase.taskIds[0]) : null) ?? null;
    this.state.focus = { requirementId: req.id, phaseId: phase?.id ?? null, taskId: task?.id ?? null };
  }
  private frameRequirement(req: any, viewport: Viewport): void {
    const start = Math.min(req.originalMs, ...req.tasks.map((t: any) => t.displayStartMs ?? req.originalMs)); const end = Math.max(req.dueMs, ...req.tasks.map((t: any) => t.displayEndMs ?? req.dueMs));
    const padding = (end - start) * 0.18 + DAY_MS; const span = Math.max(10 * DAY_MS, end - start + padding * 2);
    const lim = this.limits(viewport); const msPerPx = clamp(span / (viewport.width * 0.62), lim.minMsPerPx, lim.maxMsPerPx);
    this.state.camera = this.clampCamera({ centerMs: (start + end) / 2, msPerPx, depth: this.state.camera.depth }, viewport);
  }
  focusRequirement(id: string, viewport: Viewport, opts: { record?: boolean } = {}): ExplorerState {
    const req = this.view.byId.requirement.get(id); if (!req) return cloneState(this.state);
    return this.transition(opts.record === false ? undefined : '定位需求 ' + id, viewport, draft => { this.state.camera.depth = Math.max(1, this.state.camera.depth); this.setFocusRequirement(id); this.frameRequirement(req, viewport); draft.selected = { type: 'requirement', id }; });
  }
  focusPhase(id: string, viewport: Viewport, opts: { record?: boolean } = {}): ExplorerState {
    const phase = this.view.byId.phase.get(id); if (!phase) return cloneState(this.state);
    return this.transition(opts.record === false ? undefined : '定位阶段 ' + id, viewport, draft => {
      const req = this.view.byId.requirement.get(phase.requirementId); this.state.focus.requirementId = req.id; this.state.focus.phaseId = phase.id;
      this.state.focus.taskId = phase.taskIds.map((tid: string) => this.view.byId.task.get(tid)).find((t: any) => t?.state === 'active')?.id ?? this.view.byId.task.get(phase.taskIds[0])?.id ?? null;
      this.state.camera.depth = Math.max(2, this.state.camera.depth); this.frameSpan(phase.displayStartMs, phase.displayEndMs, viewport, 0.56, 9 * DAY_MS); draft.selected = { type: 'phase', id };
    });
  }
  focusTask(id: string, viewport: Viewport, opts: { record?: boolean } = {}): ExplorerState {
    const task = this.view.byId.task.get(id); if (!task) return cloneState(this.state);
    return this.transition(opts.record === false ? undefined : '定位任务 ' + id, viewport, draft => {
      this.state.focus = { requirementId: task.requirementId, phaseId: task.phaseId, taskId: task.id }; this.state.camera.depth = 3;
      this.frameSpan(task.displayStartMs, task.displayEndMs, viewport, 0.42, 8 * DAY_MS); draft.selected = { type: 'task', id };
    });
  }
  private frameSpan(startMs: number, endMs: number, viewport: Viewport, fraction: number, minSpanMs: number): void {
    const span = Math.max(minSpanMs, (endMs - startMs) * 1.8); const lim = this.limits(viewport); const msPerPx = clamp(span / (viewport.width * fraction), lim.minMsPerPx, lim.maxMsPerPx);
    this.state.camera = this.clampCamera({ centerMs: (startMs + endMs) / 2, msPerPx, depth: this.state.camera.depth }, viewport);
  }
  private transition(label: string | undefined, _viewport: Viewport, mutate: (draft: ExplorerState) => void): ExplorerState {
    if (label) this.pushHistory(label); mutate(this.state); this.future = []; this.emit(); return cloneState(this.state);
  }
  migrateToRequirement(id: string, viewport: Viewport): ExplorerState {
    const target = this.view.byId.requirement.get(id); if (!target) return cloneState(this.state);
    const from = this.state.focus.requirementId; this.pushHistory('关系迁移 ' + (from ?? '组合') + ' → ' + id);
    this.state.camera.depth = Math.max(1, this.state.camera.depth); this.setFocusRequirement(id); this.frameRequirement(target, viewport); this.state.selected = { type: 'requirement', id }; this.future = []; this.emit();
    return cloneState(this.state);
  }
  selectObject(type: string, id: string): ExplorerState { this.state.selected = { type, id }; this.emit(); return cloneState(this.state); }
  clearSelection(): ExplorerState { this.state.selected = null; this.emit(); return cloneState(this.state); }
  private restore(entry: HistoryEntry): ExplorerState { this.state = cloneState(entry.state); this.emit(); return cloneState(this.state); }
  back(): { restored: boolean; label?: string } { if (!this.history.length) return { restored: false }; const entry = this.history.pop()!; this.future.unshift({ label: '重做', state: cloneState(this.state), at: Date.now() }); this.restore(entry); return { restored: true, label: entry.label }; }
  forward(): { restored: boolean; label?: string } { if (!this.future.length) return { restored: false }; const entry = this.future.shift()!; this.history.push({ label: '返回', state: cloneState(this.state), at: Date.now() }); this.restore(entry); return { restored: true, label: entry.label }; }
  returnToPortfolio(viewport: Viewport): ExplorerState {
    this.pushHistory('返回组合'); this.state = { camera: { ...this.state.camera, centerMs: (this.view.rangeStartMs + this.view.rangeEndMs) / 2, msPerPx: this.fitMsPerPx(viewport), depth: 0 }, focus: { requirementId: null, phaseId: null, taskId: null }, selected: null }; this.future = []; this.emit(); return cloneState(this.state);
  }
  /** Real-time data refresh keeps camera/focus/selection exactly; only stable IDs matter. */
  preserveOnDataRefresh(): void { const f = this.state.focus; if (f.requirementId && !this.view.byId.requirement.has(f.requirementId)) this.state.focus = { requirementId: null, phaseId: null, taskId: null }; }
  replaceView(view: any): void { this.view = view; this.preserveOnDataRefresh(); this.emit(); }
}
