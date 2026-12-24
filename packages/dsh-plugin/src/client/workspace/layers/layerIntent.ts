import type { CameraDriver } from '../camera/camera.ts';
import { md, phaseState, taskName } from '../domain/data.ts';
import { eventText } from '../domain/eventLinks.ts';
import { clamp } from '../domain/geometry.ts';
import { tone } from '../domain/moments.ts';
import { completion, schedule, verificationCoverage } from '../domain/progress.ts';
import { intervalLabel } from '../domain/workIntervals.ts';
import { factsForGroup } from './layerView.ts';
import { getCachedRowGroups } from './layerRenderer.ts';
import { language, msg, runCount, term } from '../i18n/locale.ts';
import { phaseLabels, phaseSummary } from '../domain/phaseTime.ts';
import { finishLabel } from '../domain/signals.ts';
import { icon, type UI } from '../shell/ui.ts';

const overviewSubjects = '[data-stage-span],[data-short-span],[data-current],[data-requirement],[data-change],[data-layer-row],[data-layer-group]';
const exploreSubjects = '[data-duration],[data-map-task],[data-marker],[data-tick],[data-deadline],[data-planned],[data-plan-caption],[data-when],[data-record-group],[data-stage-time],[data-next-task],[data-go],[data-life-task],[data-life-material],[data-life-update],[data-phase-field],[data-phase],.wn-life-caption';
const subjects = overviewSubjects + ',' + exploreSubjects;

let sequence = 0;
type Candidate = {
  anchor: HTMLElement;
  camera: CameraDriver['c']; world: CameraDriver['world']; size: CameraDriver['d'];
};
export type LayerTip = Candidate & { id: string; x: number; top: number; bottom: number };

const currentView = (nav: CameraDriver, tip: Candidate) => !nav.moving && tip.anchor.isConnected
  && tip.camera === nav.c && tip.world === nav.world && tip.size === nav.d;

// Listen for real movement, not pointerover. Scrolling or closing a menu
// can put a new button under a stationary mouse without any intent to read.
export function bindLayerIntent(board: HTMLElement, nav: CameraDriver, show: (tip: LayerTip | null) => void) {
  const doc = board.ownerDocument;
  const tree = board.getRootNode() as Document | ShadowRoot;
  const ctrl = new AbortController();
  const options = { signal: ctrl.signal, capture: true, passive: true };
  const id = 'wn-layer-preview-' + ++sequence;
  const root = board.closest<HTMLElement>('[data-mp-app]');
  let timer = 0, visible = false, keyboard = true;
  let pending: (Candidate & { x: number; y: number }) | undefined;
  const activeSurface = () => root?.dataset.timeline === 'stages' || !!nav.local || !!nav.whole;
  const hide = () => {
    if (!pending) return;
    clearTimeout(timer);
    pending = undefined;
    if (visible) show(null);
    visible = false;
  };
  function point(event: PointerEvent | FocusEvent) {
    const pointer = 'pointerType' in event ? event : null;
    if (!activeSurface() || nav.moving ||
      (pointer ? pointer.pointerType !== 'mouse' || pointer.buttons : !keyboard)) return hide();
    const anchor = (event.target as Element).closest<HTMLElement>(subjects);
    if (!anchor) return hide();
    const x = pointer?.clientX ?? 0, y = pointer?.clientY ?? 0;
    if (pointer && pending?.anchor === anchor && currentView(nav, pending) &&
      (visible || Math.hypot(x - pending.x, y - pending.y) <= 5)) return;
    hide();
    const size = nav.d;
    const candidate = { anchor, camera: nav.c, world: nav.world, size };
    pending = { ...candidate, x, y };
    timer = window.setTimeout(() => {
      if (!currentView(nav, candidate) || doc.hidden || !activeSurface() ||
        root?.querySelector('[data-pane],[role=menu]') ||
        (pointer ? !anchor.contains(tree.elementFromPoint(x, y)) : tree.activeElement !== anchor)) return hide();
      const plane = board.getBoundingClientRect(), box = anchor.getBoundingClientRect();
      if (!box.width || !box.height || box.bottom <= plane.top || box.top >= plane.bottom ||
        box.right <= plane.left - nav.gutter || box.left >= plane.right) return hide();
      visible = true;
      show({ ...candidate, id,
        x: ((pointer ? x : (box.left + box.right) / 2) - plane.left) * size.width / plane.width,
        top: (box.top - plane.top) * size.height / plane.height,
        bottom: (box.bottom - plane.top) * size.height / plane.height });
    }, pointer ? 220 : 0);
  }
  // A menu or detail restores focus after Escape. Only Tab requests
  // another keyboard preview. Click and gesture handlers remain untouched.
  doc.addEventListener('keydown', e => { keyboard = e.key === 'Tab'; hide(); }, options);
  doc.addEventListener('pointerdown', () => { keyboard = false; hide(); }, options);
  for (const type of ['wheel', 'click', 'pointercancel', 'visibilitychange']) doc.addEventListener(type, hide, options);
  window.addEventListener('blur', hide, options);
  board.addEventListener('pointermove', point, options);
  board.addEventListener('focusin', point, options);
  board.addEventListener('focusout', hide, options);
  board.addEventListener('pointerleave', hide, { signal: ctrl.signal });
  return () => { ctrl.abort(); clearTimeout(timer); };
}

type PreviewFact = { key: string; id: string; icon: string; title: string; stamp?: string; detail: string; risk?: boolean };
type PreviewModel = {
  target: string; title: string; badge?: string; badgeTone?: string;
  meta?: string; summary?: string; facts: PreviewFact[]; extra?: string;
};

function taskPreview(ui: UI, taskId: string, focusNote?: string): PreviewModel | null {
  const { v } = ui;
  const en = language() === 'en';
  const tr = (zh: string, enText: string) => en ? enText : zh;
  const t = v.tasks.get(taskId);
  if (!t) return null;
  const phase = v.phases.get(t.phaseId);
  const req = v.req.get(t.requirementId);
  const status = v.result(t);
  const { interval } = schedule(v, t);
  const owners = t.ownerIds.map(id => v.name(id)).join('、') || msg('负责人未知');
  const timing = focusNote
    ?? (interval ? intervalLabel(interval)
      : t.actualDate ? msg('实际 ') + md(t.actualDate)
        : t.plannedDate ? msg('计划 ') + md(t.plannedDate) : msg('尚未排期'));
  const runs = v.testRuns.get(t.id) ?? [];
  const history = v.taskHistory.get(t.id) ?? [];
  const facts: PreviewFact[] = [];
  const latestSignal = runs[0] ?? [...history].reverse().find(e => e.type === 'blocked' || e.type === 'repair' || e.type === 'checkpoint');
  if (latestSignal) {
    const branch = ui.nav.nodes.get(t.id);
    const info = branch?.kind === 'task' ? eventText(v, branch, latestSignal) : undefined;
    facts.push({
      key: latestSignal.id,
      id: latestSignal.id,
      icon: latestSignal.type === 'blocked' || latestSignal.type === 'test-failed' ? 'alert' : 'event',
      title: info ? (info.tag ? info.tag + ' · ' + info.title : info.title) : latestSignal.label,
      detail: v.time(latestSignal.at).slice(5, 16).replace('-', '/'),
      risk: latestSignal.type === 'blocked' || latestSignal.type === 'test-failed'
    });
  }
  const pendingAct = t.agentActivityIds.map(id => v.activity.get(id)).find(a => a?.status === 'pending-confirmation');
  if (pendingAct && facts.length < 2) {
    facts.push({
      key: pendingAct.id,
      id: pendingAct.id,
      icon: 'agent',
      title: pendingAct.agentName,
      detail: tr('待确认 · 仅供参考', 'Pending · advisory')
    });
  }
  return {
    target: t.id,
    title: phase ? taskName(t, phase) : t.title,
    badge: term(status),
    badgeTone: tone(status),
    meta: req ? req.id : undefined,
    summary: [owners, timing, runs.length ? runCount(runs.length) : ''].filter(Boolean).join(' · '),
    facts
  };
}

function sourceLabel(source: string | undefined, en: boolean): string {
  if (!source) return '';
  if (source === 'synthetic-worklog') return en ? 'Worklog' : '工作日志';
  if (source === 'synthetic-ci') return en ? 'CI check' : 'CI 验证';
  if (source === 'worknerve-nextgen-synthetic' || source === 'synthetic-event-feed') return en ? 'Source feed' : '系统观察';
  if (source === 'worknerve-synthetic-requirements') return en ? 'Requirements source' : '需求来源';
  return source;
}

function explorePreview(ui: UI, anchor: HTMLElement): PreviewModel | null {
  const { nav, v } = ui;
  const data = anchor.dataset;
  const en = language() === 'en';
  const tr = (zh: string, enText: string) => en ? enText : zh;

  // 1. Grouped adjacent track records
  if (data.recordGroup) {
    const taskId = data.place;
    const t = taskId ? v.tasks.get(taskId) : undefined;
    const phase = t ? v.phases.get(t.phaseId) : undefined;
    return {
      target: data.recordGroup,
      title: anchor.getAttribute('aria-label') || tr('相邻记录', 'Adjacent records'),
      meta: t && phase ? taskName(t, phase) : undefined,
      summary: tr('点击展开查看每一条记录详情', 'Click to choose and inspect individual records'),
      facts: []
    };
  }

  // 2. Event or asset marker on a task track or lifecycle timeline
  const markerId = data.tick || data.marker || data.lifeUpdate || data.lifeMaterial;
  if (markerId) {
    const ev = v.events.get(markerId);
    if (ev) {
      const task = ev.objectId ? v.tasks.get(ev.objectId) : undefined;
      const branch = task ? nav.nodes.get(task.id) : undefined;
      const info = branch?.kind === 'task' ? eventText(v, branch, ev) : undefined;
      const status = info?.state || '';
      const scope = [ev.environment, ev.version].filter(Boolean).join(' · ');
      const src = sourceLabel(ev.source, en);
      const facts: PreviewFact[] = [];
      if (scope || src) {
        facts.push({
          key: ev.id + '/src',
          id: ev.id,
          icon: ev.type === 'blocked' || ev.type === 'test-failed' ? 'alert' : 'event',
          title: scope || src,
          detail: scope && src ? src : '',
          risk: ev.type === 'blocked' || ev.type === 'test-failed'
        });
      }
      return {
        target: ev.id,
        title: info?.tag ? info.tag : (task ? taskName(task, v.phases.get(task.phaseId)!) : ev.label),
        badge: status ? term(status) : undefined,
        badgeTone: status ? tone(status) : undefined,
        meta: v.time(ev.at).slice(5, 16).replace('-', '/'),
        summary: info?.title ?? ev.label,
        facts
      };
    }
    const doc = v.documents.get(markerId);
    if (doc) {
      const excerpt = doc.text?.replace(/\s+/g, ' ').trim().slice(0, 88);
      return {
        target: doc.id,
        title: doc.title,
        badge: doc.version,
        meta: doc.updatedAt ? v.time(doc.updatedAt).slice(5, 16).replace('-', '/') : msg('交付物'),
        summary: excerpt ? (doc.text!.length > 88 ? excerpt + '…' : excerpt) : tr('点击阅读文档详情', 'Click to read document'),
        facts: []
      };
    }
    const act = v.activity.get(markerId);
    if (act) {
      const pending = act.status === 'pending-confirmation';
      return {
        target: act.id,
        title: act.agentName,
        badge: pending ? msg('待确认') : tr('仅供参考', 'Advisory'),
        badgeTone: pending ? 'blocked' : 'waiting',
        meta: act.at ? v.time(act.at).slice(5, 16).replace('-', '/') : 'Agent',
        summary: act.summary,
        facts: []
      };
    }
    const evd = v.evidence.get(markerId);
    if (evd) {
      const src = sourceLabel(evd.source, en);
      return {
        target: evd.id,
        title: evd.label,
        badge: msg('证据'),
        meta: evd.observedAt ? v.time(evd.observedAt).slice(5, 16).replace('-', '/') : undefined,
        summary: src ? tr('来源 · ', 'Source · ') + src : tr('支持任务证据', 'Supporting task evidence'),
        facts: []
      };
    }
  }

  // 3. Reschedule badge in Lifecycle header
  if (data.change) {
    const req = v.req.get(data.change);
    const last = req?.changes.at(-1);
    if (req && last) {
      return {
        target: req.id + '/change/' + (req.changes.length - 1),
        title: req.title,
        badge: tr('改期 ', 'Moved ') + req.changes.length,
        badgeTone: 'blocked',
        meta: req.id,
        summary: `${md(last.prior)} → ${md(last.next)}` + (last.basis?.label ? ' · ' + last.basis.label : ''),
        facts: []
      };
    }
  }

  // 4. Task duration bar, nameplate, milestone, lifecycle task, or date chip.
  // Guard `data.planned` with `v.tasks.has(...)` because `.wn-interval` and
  // `.wn-life-run` emit boolean `data-planned="true"|"false"`.
  const plannedTaskId = data.planned && v.tasks.has(data.planned) ? data.planned : undefined;
  const taskId = data.duration ?? data.mapTask ?? data.lifeTask ?? data.deadline ?? plannedTaskId
    ?? data.planCaption ?? data.nextTask ?? data.when;
  if (taskId) {
    const note = plannedTaskId || data.planCaption
      ? (v.tasks.get(taskId)?.plannedDate ? msg('原计划 ') + md(v.tasks.get(taskId)!.plannedDate!) : undefined)
      : data.nextTask ? tr('后续依赖 · 点击跳转', 'Downstream dependency · click to open') : undefined;
    return taskPreview(ui, taskId, note);
  }

  // 5. Parent stage header / ribbon, lifecycle stage row, or adjacent stage / dependency link
  const stageOrGoId = data.stageTime ?? data.stageSpan ?? data.phaseField ?? data.phase ?? data.go
    ?? (anchor.classList.contains('wn-life-caption') ? data.label : undefined);
  if (stageOrGoId) {
    const node = nav.nodes.get(stageOrGoId);
    if (node?.kind === 'task') {
      const prefix = anchor.textContent?.includes(msg('依赖')) ? tr('上游依赖', 'Upstream dependency')
        : anchor.textContent?.includes(msg('影响')) ? tr('下游影响', 'Downstream impact') : undefined;
      return taskPreview(ui, node.id, prefix ? prefix + ' · ' + tr('点击跳转', 'Click to open') : undefined);
    }
    if (node?.kind === 'phase') {
      const stop = nav.world.byId.get(node.req)?.stops.find(s => s.id === node.id);
      if (!stop) return null;
      const { source, timing } = stop;
      const { plan, actual } = phaseLabels(timing);
      const cov = source.kind === 'verification' ? verificationCoverage(v, source.requirementId, source.id) : undefined;
      const progress = cov
        ? `${cov.passed}/${cov.total}` + tr(' 项通过', ' passed')
        : completion(v, source);
      const facts: PreviewFact[] = [];
      for (const b of stop.branches) {
        const res = v.result(b.source);
        if (res === '未通过' || res === '受阻' || res === '结果不一致') {
          facts.push({
            key: b.id,
            id: b.id,
            icon: 'alert',
            title: taskName(b.source, source),
            detail: term(res),
            risk: true
          });
          if (facts.length >= 2) break;
        }
      }
      return {
        target: source.id,
        title: source.title,
        badge: term(phaseState[source.state]),
        badgeTone: source.state === 'done' ? 'pass' : source.state === 'current' ? 'active' : 'waiting',
        meta: progress,
        summary: [plan, actual].filter(Boolean).join(' · ') || phaseSummary(source, timing).caption,
        facts
      };
    }
  }
  return null;
}

function overviewPreview(ui: UI, anchor: HTMLElement): PreviewModel | null {
  const { nav, layers } = ui;
  const data = anchor.dataset;
  const phase = data.stageSpan ?? data.shortSpan;
  const req = phase ? nav.nodes.get(phase)?.req :
    data.requirement ?? data.current ?? data.change ?? data.layerRow ?? data.layerReq;
  const route = req && nav.world.byId.get(req);
  if (!route || !nav.visible.includes(route)) return null;
  const { r, current } = route.row;
  const stage = route.stops.find(s => s.id === (data.current ? current?.id : phase));
  const bundle = data.layerGroup != null || data.layerRow != null;
  if (phase && !stage) return null;
  let target = r.id, title = r.title, summary = '';
  let rawFacts = layers.rows.get(r.id) ?? [];
  if (stage) {
    target = stage.id;
    title = stage.source.title + ' · ' + term(phaseState[stage.source.state]);
    const { plan, actual } = phaseLabels(stage.timing);
    summary = [plan, actual].filter(Boolean).join(' · ') || phaseSummary(stage.source, stage.timing).caption;
    rawFacts = rawFacts.filter(f => f.phases.includes(stage.id));
  } else if (data.change) {
    const change = data.located ?? data.place ?? route.changes.at(-1)?.id;
    const fact = rawFacts.find(f => f.target.kind === 'change' && f.target.id === change);
    if (!fact) return null;
    target = fact.target.id;
    summary = [fact.stamp, fact.title, fact.detail].join(' · ');
    rawFacts = [];
  } else if (bundle) {
    if (data.layerGroup != null) {
      const idx = Number(data.layerGroup);
      const cached = getCachedRowGroups(r.id);
      rawFacts = cached ? [...(cached[idx]?.facts ?? [])] : factsForGroup(ui, r.id, idx);
    }
    if (!rawFacts.length) return null;
    if (data.layerGroup != null) target = rawFacts[0].target.id;
  } else {
    summary = [current?.title, nav.caption(finishLabel(route.row))].filter(Boolean).join(' · ');
  }
  return {
    target,
    title,
    meta: r.id,
    extra: bundle && rawFacts.length > 2 ? '+' + (rawFacts.length - 2) : undefined,
    summary,
    facts: rawFacts.slice(0, 2).map(f => ({
      key: f.key,
      id: f.target.id,
      icon: f.priority >= 13 ? 'alert' : f.target.kind,
      title: f.title,
      stamp: bundle ? f.stamp : undefined,
      detail: f.detail,
      risk: f.priority >= 13
    }))
  };
}

export function layerPreview(ui: UI, tip: LayerTip | null): unknown {
  const { nav, layers, h } = ui;
  if (!tip || !currentView(nav, tip) || layers.choosing) return null;
  const inExplore = !!(nav.local || nav.whole);
  if (!inExplore && ui.records) return null;
  const model = inExplore ? explorePreview(ui, tip.anchor) : overviewPreview(ui, tip.anchor);
  if (!model) return null;

  const minLeft = (inExplore ? -nav.gutter : 0) + 8;
  const maxWidth = nav.d.width + (inExplore ? nav.gutter : 0) - 16;
  const width = Math.min(334, maxWidth);
  const left = clamp(tip.x - width / 2, minLeft, nav.d.width - width - 8);
  const belowRoom = nav.d.height - tip.bottom - 16;
  const above = belowRoom < 116 && tip.top > nav.d.height - tip.bottom;
  const maxHeight = (above ? tip.top : nav.d.height - tip.bottom) - 16;
  if (maxHeight < 58 || width < 120) return null;
  const style = { width, left, maxHeight, [above ? 'bottom' : 'top']: (above ? nav.d.height - tip.top : tip.bottom) + 8 };
  return h('div', { role: 'tooltip', 'data-layer-preview': model.target, id: tip.id, style,
    ref: (el: HTMLElement | null) => {
      const ids = (tip.anchor.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(id => id && id !== tip.id);
      if (el) ids.push(tip.id);
      if (ids.length) tip.anchor.setAttribute('aria-describedby', ids.join(' '));
      else tip.anchor.removeAttribute('aria-describedby');
    } },
    h('div', { className: 'wn-lp-head' },
      h('strong', null, model.title),
      model.badge && h('em', { className: 'wn-lp-badge', 'data-tone': model.badgeTone }, model.badge),
      model.meta && h('small', null, model.meta),
      model.extra && h('b', null, model.extra)),
    model.summary && h('p', { style: { WebkitLineClamp: maxHeight >= 150 ? 3 : 2 } }, model.summary),
    ...model.facts.map(f => h('div', { key: f.key, 'data-preview-fact': f.id, 'data-risk': !!f.risk },
      icon(h, f.icon, 14), h('span', null, f.title, f.stamp && h('time', null, f.stamp)),
      h('small', null, f.detail))));
}

export const layerIntentStyles = `
.wn [data-layer-preview] {
  position: absolute; z-index: 30; pointer-events: none; overflow: hidden; padding: 10px 13px;
  font-size: 13px; line-height: 1.45; color: var(--text); background: var(--paper);
  border-radius: 11px; border: 1px solid var(--line); box-shadow: var(--shadow);
  animation: wn-enter 120ms ease both;
  & > div { display: flex; align-items: center; gap: 7px }
  & :is(strong, span, small) { white-space: nowrap; text-overflow: ellipsis; overflow: hidden }
  & strong { margin-right: auto; font-size: 13.5px; font-weight: 650; color: var(--text) }
  & .wn-lp-badge {
    flex: none; font-style: normal; font-size: 11px; line-height: 17px; font-weight: 620;
    padding: 0 6px; border-radius: 5px; white-space: nowrap;
    color: var(--muted); background: var(--wash);
  }
  & .wn-lp-badge[data-tone=fail] { color: var(--danger); background: var(--red-bg) }
  & .wn-lp-badge[data-tone=blocked] { color: var(--warning); background: var(--warn-bg) }
  & .wn-lp-badge[data-tone=pass] { color: var(--accent); background: var(--accent-bg) }
  & .wn-lp-badge[data-tone=active] { color: var(--blue); background: color-mix(in srgb, var(--blue) 14%, var(--paper)) }
  & .wn-lp-head small { flex: none; color: var(--muted); font-size: 11.5px; font-variant-numeric: tabular-nums }
  & b { font-size: 12px; color: var(--accent) }
  & p { color: var(--body); font-size: 12px; margin-top: 4px; overflow: hidden;
    display: -webkit-box; -webkit-box-orient: vertical; white-space: normal; overflow-wrap: anywhere }
  & [data-preview-fact] { margin-top: 6px; padding-top: 5px; border-top: 1px solid var(--fine); color: var(--body); font-size: 12.5px }
  & [data-preview-fact] + [data-preview-fact] { margin-top: 4px; padding-top: 4px }
  & [data-preview-fact] svg { flex: none; color: var(--muted) }
  & [data-preview-fact] span { flex: 1; min-width: 0 }
  & time { display: block; color: var(--muted); font-size: 11.5px; overflow: hidden; text-overflow: ellipsis }
  & [data-preview-fact] small { flex: none; margin-left: auto; font-size: 11.5px; color: var(--muted); font-variant-numeric: tabular-nums }
  & [data-risk=true] svg { color: var(--warning) }
  & [data-risk=true] small { color: var(--warning); background: var(--warn-bg);
    padding: 1px 6px; border-radius: 5px; font-weight: 600 }
}
`;
