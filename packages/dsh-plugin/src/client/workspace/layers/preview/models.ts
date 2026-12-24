// Content of one hover / focus preview. Pure data: no DOM placement and no
// CSS. `view.ts` places it, `intent.ts` decides when it may appear.
import { md, phaseState, taskName } from '../../domain/data.ts';
import { eventText } from '../../domain/eventLinks.ts';
import { tone } from '../../domain/moments.ts';
import { completion, schedule, verificationCoverage } from '../../domain/progress.ts';
import { phaseLabels, phaseSummary } from '../../domain/phaseTime.ts';
import { finishLabel } from '../../domain/signals.ts';
import { intervalLabel } from '../../domain/workIntervals.ts';
import { msg, runCount, term, tr } from '../../i18n/locale.ts';
import type { UI } from '../../shell/ui.ts';
import { getCachedRowGroups } from '../layerRenderer.ts';
import { factsForGroup } from '../layerView.ts';

export type PreviewFact = { key: string; id: string; icon: string; title: string; stamp?: string; detail: string; risk?: boolean };
export type PreviewModel = {
  target: string; title: string; badge?: string; badgeTone?: string;
  meta?: string; summary?: string; facts: PreviewFact[]; extra?: string;
  // A compact single-line chrome tip, as opposed to a rich domain card.
  tipOnly?: boolean;
};

const shortTime = (iso: string | undefined, v: UI['v']) => (iso ? v.time(iso).slice(5, 16).replace('-', '/') : '');

function taskPreview(ui: UI, taskId: string, focusNote?: string): PreviewModel | null {
  const { v } = ui;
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
      detail: shortTime(latestSignal.at, v),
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

// Raw feed identifiers become human labels. Unknown sources stay verbatim.
function sourceLabel(source: string | undefined): string {
  if (!source) return '';
  if (source === 'synthetic-worklog') return tr('工作日志', 'Worklog');
  if (source === 'synthetic-ci') return tr('CI 验证', 'CI check');
  if (source === 'worknerve-nextgen-synthetic' || source === 'synthetic-event-feed') return tr('系统观察', 'Source feed');
  if (source === 'worknerve-synthetic-requirements') return tr('需求来源', 'Requirements source');
  return source;
}

// Generic chrome tooltip: any `[data-tip]` button, tab, chip or menu item.
export function tipPreview(anchor: HTMLElement): PreviewModel | null {
  const title = anchor.dataset.tip?.trim();
  return title ? { target: 'tip', title, tipOnly: true, facts: [] } : null;
}

export function explorePreview(ui: UI, anchor: HTMLElement): PreviewModel | null {
  const { nav, v } = ui;
  const data = anchor.dataset;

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
      const src = sourceLabel(ev.source);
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
        meta: shortTime(ev.at, v),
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
        meta: doc.updatedAt ? shortTime(doc.updatedAt, v) : msg('交付物'),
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
        meta: act.at ? shortTime(act.at, v) : 'Agent',
        summary: act.summary,
        facts: []
      };
    }
    const evd = v.evidence.get(markerId);
    if (evd) {
      const src = sourceLabel(evd.source);
      return {
        target: evd.id,
        title: evd.label,
        badge: msg('证据'),
        meta: evd.observedAt ? shortTime(evd.observedAt, v) : undefined,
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

export function overviewPreview(ui: UI, anchor: HTMLElement): PreviewModel | null {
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
