import { language, msg, runCount, term, tr } from '../i18n/locale.ts';
import { phaseSummary, phaseTime, windowLabel } from '../domain/phaseTime.ts';
import { intervalLabel } from '../domain/workIntervals.ts';
import { choiceFor } from '../domain/attention.ts';
import { activityDetails, activityLabel } from './activityDetails.ts';
import { testResults } from '../domain/testResults.ts';
import { releaseReadiness } from '../domain/progress.ts';
import { sourceTrail } from '../domain/sourceTrail.ts';
import { readingIdentity } from '../session/scene.ts';
import { countdown } from '../domain/signals.ts';
import { scheduleRecords } from '../session/schedule.ts';
import { activityState, coverage, keyOf, kinds, phaseState, taskState,
  type Target, type Kind } from '../domain/data.ts';
import { eventLinks } from '../domain/eventLinks.ts';
import { canCompare } from './compare.ts';
import { control, icon, timeButton, type UI } from '../shell/ui.ts';
import { deriveEpistemicAssessment, renderEpistemicBadge } from '../shell/epistemicBadge.ts';

/** Allow ONLY safe http:// or https:// URLs; reject javascript:, data:, file:, etc. */
export function sanitizeExternalUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && !parsed.username && !parsed.password) {
      return parsed.href;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function extractExternalUrl(item: unknown): string | undefined {
  if (!item || typeof item !== 'object') return undefined;
  const rec = item as Record<string, unknown>;
  const direct = sanitizeExternalUrl(rec.webUrl)
    ?? sanitizeExternalUrl(rec.url)
    ?? sanitizeExternalUrl(rec.externalUrl);
  if (direct) return direct;
  if (rec.reference && typeof rec.reference === 'object') {
    const ref = rec.reference as Record<string, unknown>;
    return sanitizeExternalUrl(ref.webUrl) ?? sanitizeExternalUrl(ref.url);
  }
  return undefined;
}

function externalLinkLabel(kind: Kind, item: unknown): string {
  const rec = item && typeof item === 'object' ? (item as Record<string, unknown>) : undefined;
  const typeText = `${String(rec?.type ?? '')} ${String(rec?.kind ?? '')} ${String(rec?.source ?? '')} ${String(rec?.label ?? '')} ${String(rec?.title ?? '')}`;
  if (/(?:merge.?request|pull.?request|\bmr\b|\bpr\b|gitlab|code[-_ ]?activity)/i.test(typeText)) {
    return tr('查看 MR ↗', 'Open MR ↗');
  }
  if (/(?:jenkins|pipeline|build|ci[-_ ]?run|test-(?:passed|failed)|构建|流水线)/i.test(typeText)) {
    return tr('查看构建日志 ↗', 'Open build log ↗');
  }
  if (kind === 'document') {
    return tr('查看原单 ↗', 'Open source doc ↗');
  }
  return tr('查看原单 ↗', 'Open original ↗');
}

function termPattern(query: string) {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean).sort((a, b) => b.length - a.length);
  if (!terms.length) return null;
  const escaped = terms.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return new RegExp('(' + escaped + ')', 'gi');
}

export function countDocumentMatches(text: string, query: string) {
  const pattern = termPattern(query);
  if (!pattern || !text) return 0;
  return [...text.matchAll(pattern)].length;
}

function markDocument(h: any, text: string, query: string, active: number) {
  const pattern = termPattern(query);
  if (!pattern) return text;
  let ordinal = 0;
  return text.split(pattern).map((part, i) => {
    if (!(i % 2)) return part;
    const index = ordinal++;
    return h('mark', { key: i, className: index === active ? 'active' : undefined, 'data-match-index': index }, part);
  });
}

export function inspector(ui: UI, target: Target, back: () => void, close: () => void,
  backLabel: string | undefined, visit: (t: Target) => void, searchNav?: { index: number; count: number; step: (delta: number) => void }) {
  const { v, h, nav, open } = ui;
  const place = v.places.get(keyOf(target));
  if (!place) return null;
  const { id, kind } = target;
  const owner = kind === 'document' ? v.documentOrigin(id, target.req) : target.req ?? place.req;
  const row = owner ? v.byId.get(owner) : undefined;
  const reader = kind === 'document' && !target.cluster;
  const picker = kind === 'document' && target.cluster?.every(t => t.kind === 'document');
  const context = (reader || picker) && row ? row.r.title : '';
  const withoutContext = (name: string) => context && name.startsWith(context + ' · ') ? name.slice(context.length + 3) : name;
  const contents: unknown[] = [];
  const references: unknown[] = [];
  let findBar;
  let version;
  let revisions: unknown[] = [];
  const fact = (label: string, value?: unknown) => h('div', { className: 'wn-fact' },
    h('dt', null, label), h('dd', null, value ?? msg('未知')));
  const recordedAt = (label: string, at?: string) =>
    fact(label, timeButton(ui, target, msg('定位') + label, 'stamp') ?? v.time(at));
  const summary = (...facts: unknown[]) => h('dl', { className: 'wn-facts' }, ...facts);
  const group = (label: string, items: unknown[]) => items.length > 0
    ? h('section', { className: 'wn-group' }, h('h3', null, label), ...items) : null;
  const item = (type: Kind, to: string, sub?: string, destination?: Target) => {
    const p = v.places.get(type + '/' + to);
    if (!p) return null;
    const obj = destination ?? { kind: type, id: to, req: type === 'document' ? v.documentOrigin(to, owner) : p.req ?? owner };
    return h('button', { type: 'button', className: 'wn-item', 'data-target': to,
      onClick: () => type === 'requirement' && to !== owner ? visit(obj) : open(obj) },
      icon(h, type === 'standalone' ? 'task' : type, 18), h('span', null, h('strong', null, picker ? withoutContext(p.title) : p.title), h('small', null, sub ?? p.subtitle)), icon(h, 'chevron-right'));
  };
  const externalLink = (entity: unknown, entityKind: Kind) => {
    const href = extractExternalUrl(entity);
    if (!href) return null;
    const label = externalLinkLabel(entityKind, entity);
    return h('a', {
      href,
      target: '_blank',
      rel: 'noopener noreferrer',
      className: 'wn-external-link',
      'data-external-link': entityKind,
      'data-external-url': href
    }, icon(h, 'external', 14), label);
  };
  const replaced = !target.cluster && target.revision === 'changed';
  const activity = kind === 'activity' && v.activity.get(id);
  const title = replaced ? term(kinds[kind]) + msg('已修订') : activity
    ? activity.agentName + ' · ' + activityLabel(activity.activity) : place.title;
  const referral = target.recommendedFrom ?? owner;
  const mark = referral && !replaced ? ui.marks.get(referral) : undefined;
  const matching = choiceFor(mark, id);
  const fixed = !!owner && ui.pinned?.get(owner)?.id === id;
  const results = kind === 'task' && !target.cluster && v.tasks.has(id) ? testResults(ui, v.tasks.get(id)!, visit) : undefined;
  const inspectedEntity = kind === 'requirement' ? row?.r
    : kind === 'task' ? v.tasks.get(id)
    : kind === 'standalone' ? v.standaloneTasks.get(id)
    : kind === 'document' ? v.documents.get(id)
    : kind === 'event' ? v.events.get(id)
    : kind === 'evidence' ? v.evidence.get(id)
    : kind === 'activity' ? v.activity.get(id)
    : undefined;
  const standaloneEntity = kind === 'standalone' ? v.standaloneTasks.get(id) : undefined;
  const itemSource = standaloneEntity?.sourceInstanceId
    ?? (kind === 'event' ? v.events.get(id)?.source : undefined)
    ?? (kind === 'evidence' ? v.evidence.get(id)?.source : undefined);
  const itemGroupKey = standaloneEntity?.groupKey;
  const matchedQuarantine = itemGroupKey
    ? v.snapshot.dataQuality?.quarantinedGroups?.find(q => q.groupKey === itemGroupKey)
    : undefined;
  const itemStale = (kind === 'task' && Boolean(v.tasks.get(id)?.reference?.stale))
    || Boolean(standaloneEntity?.reference?.stale)
    || Boolean(itemSource && v.snapshot.dataQuality?.staleSources?.some(s => s.source === itemSource));
  const rawEntitySpaceId = (inspectedEntity as { spaceId?: unknown } | undefined)?.spaceId;
  const itemSpaceId = typeof rawEntitySpaceId === 'string' && rawEntitySpaceId.trim()
    ? rawEntitySpaceId.trim()
    : (v.snapshot.dataQuality?.spaceId || 's_root');
  const inspectorEpistemic = deriveEpistemicAssessment(v.snapshot.dataQuality, {
    spaceId: itemSpaceId,
    ...(matchedQuarantine ? { itemDriftedReason: matchedQuarantine.reason } : {}),
    itemStale
  });
  const inspectorEpistemicNode = (inspectorEpistemic.state === 'drifted' || inspectorEpistemic.state === 'unknown' || inspectorEpistemic.state === 'blind' || inspectorEpistemic.hasExplicitQuality)
    ? renderEpistemicBadge(h, inspectorEpistemic, {
        surface: 'inspector',
        className: 'wn-inspector-epistemic',
        showCleanWhenExplicit: true
      })
    : null;
  if (!target.cluster && inspectorEpistemicNode) {
    contents.push(inspectorEpistemicNode);
  }
  const deepLinkNode = !target.cluster ? externalLink(inspectedEntity, kind) : null;
  if (deepLinkNode) {
    contents.push(deepLinkNode);
  }
  // Keep distinct reasons (pin, person, Agent or tied choice) explicit
  // without duplicating the result comparison or the proof's provenance.
  const proofLabel = kind === 'evidence' && !target.cluster && mark?.target.id === id
    && !fixed && !mark.agent && !mark.alternative && nav.c.trace?.kind !== 'person' && mark.label;
  const comparing = !target.cluster && ui.compare.some(t => keyOf(t) === keyOf(target));
  if (target.cluster) {
    const docs = target.cluster.every(t => t.kind === 'document');
    contents.push(group(matching && mark?.alternative ? msg('同样相关') : docs ? msg('交付物版本') : msg('原位记录'),
      target.cluster.map(t => {
        const d = t.kind === 'document' && v.documents.get(t.id);
        return item(t.kind, t.id, d ? d.version + ' · ' + v.time(d.updatedAt) + (d.text ? '' : msg(' · 仅版本信息')) : undefined, t);
      })));
  } else if (mark && matching && !proofLabel && (!results || fixed || mark.agent || mark.alternative || nav.c.trace?.kind === 'person')) {
    const agent = matching.agent && v.activity.get(matching.agent);
    (reader ? references : contents).push(h('div', { className: 'wn-spot-reason' },
      h('b', null, icon(h, 'bookmark'), fixed ? msg('已保留') : msg('为什么出现在这里')),
      matching.reason, agent && h('button', { type: 'button', onClick: () => open({ kind: 'activity', id: agent.id, req: owner }) },
        agent.agentName, msg(' 在这项任务中引用了它'), icon(h, 'chevron-right'))));
  }
  if (results) contents.push(results);
  if (!target.cluster && owner && (kind === 'requirement' || kind === 'phase' || kind === 'task')) {
    contents.push(h('button', { type: 'button', className: 'wn-locate', 'data-reader-action': 'place', onClick: () => visit(place) }, icon(h, 'map'), msg('在地图中定位')));
    if (results && ui.nextTestSample) contents.push(h('button', { type: 'button', className: 'wn-locate',
      disabled: ui.nextTestSample.pending, onClick: ui.nextTestSample.advance }, icon(h, 'play'), msg('模拟来源更新')));
    if (ui.native) contents.push(h(ui.native.Inspector, { key: kind + id, target: { kind, id, requirementId: owner } }));
  }
  if (!target.cluster && row && (kind === 'requirement' || kind === 'change')) {
    const { r } = row;
    const history = scheduleRecords(ui, row, id);
    const distance = row.delivery?.daysAfterNextNode;
    const timing = distance === undefined ? '' : distance === 0 ? msg('与当前交付同日')
      : msg('比当前交付') + (distance > 0 ? msg('早 ') : msg('晚 ')) + Math.abs(distance) + msg(' 天');
    if (history.chosen) contents.push(group(history.heading, [history.chosen]));
    contents.push(summary(fact(msg('当前阶段'), r.lifecycle === 'completed' ? msg('已完成') : row.activePhases.map(p => p.title).join('、') || undefined),
      fact(msg('下一节点'), r.nextNode ? h('span', null,
        r.nextNode.title, ' · ', r.nextNode.plannedDate ?? msg('日期未知'),
        timing && h('span', { 'data-next-timing': distance, style: { display: 'block' } }, timing)) : undefined),
      fact(msg('最初交付计划'), r.originalPlan), !history.chosen && fact(row.scheduleConflict ? msg('交付待核') : msg('当前交付计划'), r.currentPlan),
      fact(msg('资料 / 排期'), term(coverage[r.coverage]) + ' / ' + (row.scheduleConflict ? msg('记录冲突') : term(coverage[r.scheduleCoverage])))));
    for (const d of [row.delivery, ...row.nodes]) if (d && d.days <= 2) {
      const text = (d.kind === 'node' ? v.phases.get(d.targetId)?.title ?? msg('下一节点') : msg('交付')) + ' · ' + ui.nav.caption(countdown(d));
      contents.push(h('b', { className: d.days < 0 ? 'wn-danger' : 'wn-urgent' }, text));
    }
    contents.push(...r.limitations.map(t => h('p', { className: 'wn-gap' }, t)));
    contents.push(group(history.others, history.records),
      group(msg('阶段与里程碑'), r.phases.map(p => item('phase', p.id,
        term(phaseState[p.state]) + ' · ' + phaseSummary(p, phaseTime(v, p)).caption))),
      group(msg('关联任务'), row.relatedTasks.map(id => item('task', id))),
      group(msg('所属系统'), row.system ? [item('system', row.system.id)] : []),
      group(msg('参与人员'), row.peopleIds.map(pid => item('person', pid))),
      group(msg('交付物'), row.docs.map(d => item('document', d))),
      group(msg('任务证据'), row.evs.map(e => item('evidence', e.id))),
      group(msg('事件与活动'), [...row.signals.map(e => item('event', e.id)), ...row.acts.map(a => item('activity', a.id))]));
  }
  if (kind === 'phase') {
    const phase = v.phases.get(id)!;
    const testing = phase.kind === 'verification';
    const readiness = releaseReadiness(v, phase.requirementId, id);
    if (readiness) {
      const { passed, total, groups, coverage, other } = readiness;
      contents.push(group(msg('发布前置验证'), [
        h('p', null, total ? passed + ' / ' + total + msg(' 项通过，仍需发布决策。') : msg('未提供明确的验证前置。'),
          coverage !== 'complete' && total > 0 && msg('另有范围待核。')),
        ...groups.flatMap(g => g.tasks.map(task => {
          const risk = v.testScopes.get(task.id)?.find(s => s.outcome !== '通过');
          return item('task', task.id, [term(v.result(task)), risk?.source, risk?.targetId,
            risk?.reason === 'disconnected' ? msg('断连待核') : risk?.outcome === '未通过' && msg('尚未恢复')].filter(Boolean).join(' · '));
        })),
        ...other.map(({ task, outcome }) => item('task', task.id, msg('其他前置 · ') + term(outcome)))
      ]));
    }
    const timing = phaseTime(v, phase);
    contents.push(summary(fact(msg('阶段状态'), term(phaseState[phase.state])),
      timing.plan && fact(timing.plan.end ? msg('阶段计划') : msg('计划开始'), windowLabel(timing.plan)),
      timing.actual && fact(timing.actual.end ? msg('实际执行') : msg('实际开始'), windowLabel(timing.actual)),
      !!timing.coverage.length && fact(msg('任务覆盖'), timing.coverage.map(intervalLabel).join(' / ')),
      fact(msg('计划日期'), phase.plannedDate),
      fact(msg('实际日期'), phase.actualDate)), group(testing ? msg('测试项') : msg('分项进度'),
      phase.tasks.map(t => item('task', t.id, [term(v.result(t)), t.ownerIds.map(v.name).join('、'),
        t.actualDate ? msg('实际 ') + t.actualDate : t.plannedDate ? msg('计划 ') + t.plannedDate : msg('尚未排期')].filter(Boolean).join(' · ')))));
  }
  if (kind === 'task') {
    const t = v.tasks.get(id);
    if (t) {
      const outcome = v.result(t);
      const testing = v.phases.get(t.phaseId)?.kind === 'verification';
      const concluded = outcome === '通过' || outcome === '未通过' || outcome === '结果待核' || outcome === '结果不一致';
      const runs = v.testRuns.get(t.id);
      const listed = mark && [...v.documentsFor(t), ...t.evidenceIds, ...t.agentActivityIds,
        ...(runs ?? []).map(run => run.id)].includes(mark.target.id);
      if (mark?.task === id && mark.target.kind !== 'task' && !listed) {
        contents.push(group(msg('当前关注'), [item(mark.target.kind, mark.target.id, mark.reason, mark.target)]));
      }
      const downstream = group(msg('依赖此任务'), [...v.dependents.get(id) ?? []].map(i => item('task', i)));
      if (results) contents.push(downstream);
      if (runs?.length) contents.push(group(msg('测试记录 · 共 ') + runCount(runs.length), runs.map((run, i) => {
        const context = [run.targetId, run.attemptId && msg('尝试 ') + run.attemptId, run.type === 'test-passed' ? msg('通过') : msg('未通过'),
          run.environment, run.version].filter(Boolean).join(' · ');
        return item('event', run.id, msg('第 ') + (runs.length - i) + msg(' 轮 · ') + v.time(run.at) + ' · ' + run.source + (context ? ' · ' + context : ''));
      })));
      if (t.reference?.revision) contents.push(summary(
        fact(msg('任务来源'), t.reference.source + msg(' · 第 ') + t.reference.revision + msg(' 版')),
        t.reference.stale && fact(msg('来源断连'), msg('上次确认') + term(taskState[t.reference.lastState ?? 'unknown']) + msg('，当前待核'))));
      contents.push(summary(fact(testing ? (concluded ? msg('测试结论') : msg('测试项状态')) : msg('任务状态'), term(outcome)),
        testing && concluded && fact(msg('执行状态'), term(taskState[t.state])),
        fact(msg('计划日期'), t.plannedDate), fact(msg('实际日期'), t.actualDate)),
        group(msg('负责人'), t.ownerIds.length ? t.ownerIds.map(i => item('person', i)) : [msg('未知')]),
        group(msg('前置任务'), [...v.prerequisites.get(id) ?? []].map(i => item('task', i))),
        !results && downstream,
        group(msg('交付物'), v.documentsFor(t).map(i => item('document', i))),
        group(msg('证据'), t.evidenceIds.map(i => item('evidence', i))),
        group(msg('Agent 活动'), t.agentActivityIds.map(i => {
          const a = v.activity.get(i);
          return item('activity', i, a ? term(activityState[a.status]) + ' · ' + a.activity : undefined);
        })));
    }
  }
  if (kind === 'standalone') {
    const st = v.standaloneTasks.get(id);
    if (st) {
      if (ui.native) contents.push(h(ui.native.Inspector, { key: 'standalone' + id, target: { kind: 'task', id } }));
      if (st.reference?.revision) contents.push(summary(
        fact(msg('任务来源'), st.reference.source + msg(' · 第 ') + st.reference.revision + msg(' 版')),
        st.reference.stale && fact(msg('来源断连'), msg('上次确认') + term(taskState[st.reference.lastState ?? 'unknown']) + msg('，当前待核'))));
      contents.push(summary(
        fact(msg('任务状态'), term(st.reference?.stale ? '当前待核' : (taskState[st.state] ?? st.state))),
        st.taskType && fact(tr('任务类型', 'Task type'), st.taskType),
        fact(msg('计划日期'), st.plannedDate),
        fact(msg('实际日期'), st.actualDate),
        st.sourceInstanceId && fact(msg('来源'), st.sourceInstanceId)
      ),
        group(msg('负责人'), st.ownerIds.length ? st.ownerIds.map(i => item('person', i)).filter(Boolean) : [msg('未知')]),
        group(msg('前置任务'), st.dependsOn.map(dep => v.tasks.has(dep) ? item('task', dep) : v.standaloneTasks.has(dep) ? item('standalone', dep) : null).filter(Boolean)),
        group(msg('交付物'), st.relatedDocumentIds.map(i => item('document', i)).filter(Boolean)),
        group(msg('证据'), st.evidenceIds.map(i => v.evidence.has(i) ? item('evidence', i) : v.events.has(i) ? item('event', i) : null).filter(Boolean)),
        group(msg('Agent 活动'), st.agentActivityIds.map(i => {
          const a = v.activity.get(i);
          return item('activity', i, a ? term(activityState[a.status]) + ' · ' + a.activity : undefined);
        }).filter(Boolean)));
    }
  }
  if (kind === 'person' || kind === 'system') {
    contents.push(h('button', { type: 'button', className: 'wn-locate', onClick: () => ui.trace(kind, id) },
      icon(h, 'branch'), kind === 'person' ? msg('在图中追踪参与的需求') : msg('在图中追踪上下游系统')));
  }
  if (kind === 'person') {
    const p = v.people.get(id)!;
    contents.push(summary(fact(msg('职责'), p.title), fact(msg('角色'), p.role), fact(msg('团队'), p.team)),
      group(msg('参与需求'), v.rows.filter(o => o.peopleIds.includes(id)).map(o => item('requirement', o.r.id))),
      group(msg('负责任务'), [...v.tasks.values()].filter(t => t.ownerIds.includes(id)).map(t => item('task', t.id))),
      group(msg('独立待办'), [...v.standaloneTasks.values()].filter(t => t.ownerIds.includes(id)).map(t => item('standalone', t.id))));
  }
  if (kind === 'system') {
    const s = v.systems.get(id)!;
    contents.push(summary(fact(msg('系统类型'), s.kind)),
      group(msg('系统关系'), v.edges(id).filter(e => e.kind !== 'belongsTo').map(e => {
        const other = e.from === id ? e.to : e.from;
        return item(v.systems.has(other) ? 'system' : 'person', other,
          e.kind === 'dependsOn' ? (e.from === id ? msg('上游系统') : msg('下游系统')) : e.label);
      })),
      group(msg('所属需求'), v.rows.filter(o => o.system?.id === id).map(o => item('requirement', o.r.id))));
  }
  if (kind === 'document' && replaced) {
    const d = v.documents.get(id)!;
    contents.push(h('p', { role: 'status', className: 'wn-gap' }, msg('这份交付物已有修订，当前来源未保留正在阅读的版本。')),
      h('button', { type: 'button', className: 'wn-edition', 'data-newer': true,
        onClick: () => open({ kind: 'document', id, req: owner }) },
        icon(h, 'document'), msg('打开最新版本 '), d.version, ' · ', v.time(d.updatedAt)));
  } else if (kind === 'document' && !target.cluster) {
    const d = v.documents.get(id)!;
    const body = d.text ? (target.match ? markDocument(h, d.text, target.match, searchNav?.index ?? 0) : d.text) : msg('来源只提供了文档信息，暂无正文。');
    if (target.match && searchNav && searchNav.count > 0) findBar = h('div', { className: 'wn-doc-nav', 'data-doc-nav': searchNav.count },
      icon(h, 'search', 14), h('span', null, msg('搜索命中 '), h('b', null, (searchNav.index + 1) + ' / ' + searchNav.count), msg(' 处：'), h('em', null, target.match)),
      h('button', { type: 'button', 'aria-label': msg('上一处命中'), onClick: () => searchNav.step(-1) }, msg('上一处')),
      h('button', { type: 'button', 'aria-label': msg('下一处命中'), onClick: () => searchNav.step(1) }, msg('下一处')));
    revisions = v.edges(id).flatMap(e => {
      if (e.kind !== 'supersedes') return [];
      const newer = e.to === id;
      const linked = v.documents.get(newer ? e.from : e.to);
      if (!linked) return [];
      return [h('button', { key: e.id, type: 'button', className: 'wn-edition', 'data-edition': linked.id,
        'data-newer': newer, 'data-tip': linked.title + ' · ' + v.time(linked.updatedAt),
        onClick: () => open({ kind: 'document', id: linked.id, req: v.documentOrigin(linked.id, owner) }) },
        newer ? msg('新版本 ') : msg('上一版 '), linked.version, icon(h, 'chevron-right', 14))];
    });
    version = h('div', { className: 'wn-version', 'data-version-name': d.version },
      h('b', null, d.version), !d.text && h('small', null, msg('仅版本信息')),
      d.updatedAt ? msg('更新于 ') + v.time(d.updatedAt) : msg('更新时间未知'),
      owner && timeButton(ui, { ...target, req: owner }, msg('定位更新时间'), 'short'));
    const trail = sourceTrail(ui, target, visit);
    // Keep the body of a live design in place when a later implementation
    // record adds a second reference. A single test report can lead with its run.
    if (trail) {
      if (d.kind === 'design') references.unshift(trail.content);
      else (trail.count === 1 ? contents : references).push(trail.content);
    }
    contents.push(h('div', { className: 'wn-doc', 'data-body': !!d.text }, body));
    references.push(group(msg('关联任务'), (v.documentTasks.get(id) ?? []).map(t => item('task', t.id))),
      group(msg('关联需求'), (v.documentRequirements.get(id) ?? []).filter(r => r !== owner).map(r => item('requirement', r))));
  }
  if (kind === 'evidence' && replaced) {
    contents.push(h('p', { role: 'status', className: 'wn-gap' }, msg('来源已更正这条证据，当前未保留原内容。')),
      h('button', { type: 'button', className: 'wn-locate', onClick: () => open({ kind, id, req: owner }) },
        icon(h, 'evidence'), msg('打开当前证据')));
  } else if (kind === 'evidence' && !target.cluster) {
    const e = v.evidence.get(id)!;
    const task = v.taskForEvidence(e)?.id;
    const trail = sourceTrail(ui, target, visit);
    if (trail) contents.push(trail.content);
    else if (task && v.testRuns.has(task)) contents.push(h('p', { className: 'wn-gap' }, msg('暂无可核对的具体运行记录')));
    contents.push(summary(recordedAt(msg('观察时间'), e.observedAt), fact(msg('来源'), e.source), fact(msg('证据版本'), e.version)),
      group(msg('支持任务'), task ? [item('task', task)] : []),
      group(msg('关联阶段'), e.nodeId && v.phases.has(e.nodeId) ? [item('phase', e.nodeId)] : []));
  }
  if (kind === 'agent') contents.push(group(msg('活动记录'),
    v.snapshot.agentActivities.filter(a => a.agentId === id).map(a => item('activity', a.id))));
  if (kind === 'activity' && !target.cluster) contents.push(...activityDetails(ui, target, visit, item));
  if (kind === 'event') {
    const e = v.events.get(id)!;
    contents.push(summary(fact(msg('发生时间'), v.time(e.at)), fact(msg('来源'), e.source), fact(msg('事件类型'), e.type),
      e.targetId && fact(msg('验证目标'), e.targetId), e.attemptId && fact(msg('尝试编号'), e.attemptId),
      e.phaseId && fact(msg('阶段实例'), e.phaseId),
      e.environment !== undefined && fact(msg('环境'), e.environment), e.version !== undefined && fact(msg('版本'), e.version)));
    if (e.objectId) contents.push(item(v.phases.has(e.objectId) ? 'phase' : 'task', e.objectId));
    if (e.objectId && v.taskHistory.get(e.objectId)?.some(o => o.id === id)) {
      contents.push(h('button', { type: 'button', className: 'wn-locate', 'data-visit-event': id, onClick: () => visit(target) },
        icon(h, 'event'), msg('在经过中定位这条记录')));
    }
    contents.push(group(msg('相关记录与依据'), eventLinks(v, id).map(({ target, caption, at }) =>
      item(target.kind, target.id, [caption, at && v.time(at)].filter(Boolean).join(' · ')))));
  }
  if (kind !== 'requirement' && owner && !reader && !picker) contents.push(group(msg('所属需求'), [item('requirement', owner)]));
  const kindName = reader && v.documents.get(id)?.kind;
  const readingName = kindName === 'design' ? msg('设计文档') : kindName === 'report' ? msg('报告') : msg('交付物');
  // In a task or stage on a wide screen the reader sits beside the map instead of covering it.
  const dockable = reader && !!nav.local && nav.d.width >= 960;
  const docked = dockable && (ui.dockedReader ?? true);
  const en = language() === 'en';
  const panel = h('aside', { id: 'mp-inspector', key: readingIdentity(target), 'data-mp-inspector': kind,
    className: reader ? 'wn-inspector wn-reader' : picker ? 'wn-inspector wn-picker' : 'wn-inspector', 'data-native': '', 'data-pane': '',
    role: 'dialog', 'aria-modal': reader || picker || undefined, 'aria-label': picker ? msg('选择交付物 · ') + context : title },
    h('div', { className: 'wn-pop-title' }, backLabel && control(h, 'chevron-left', backLabel, back),
      icon(h, kind === 'standalone' ? 'task' : kind, 18), ui.syncNote ? h('span', { className: 'wn-sync-wait', 'data-tip': ui.syncNote, 'aria-label': ui.syncNote }, msg('更新中'))
        : reader ? h('span', { className: 'wn-doc-kind' }, readingName) : picker ? msg('选择交付物') : term(kinds[kind]),
      reader && revisions.length > 0 && h('div', { className: 'wn-version-switch' }, revisions),
      h('span', { className: 'wn-fill' }),
      dockable && h('button', { type: 'button', className: 'wn-shortcut wn-dock-toggle', 'data-dock-toggle': '',
        'aria-pressed': !docked, onClick: () => ui.toggleDockedReader?.(),
        'data-tip': docked ? (en ? 'Switch to centered reading' : '切换居中阅读') : (en ? 'Dock beside the map to compare' : '贴边对照地图') },
        icon(h, 'expand', 14), docked ? (en ? 'Centered' : '居中阅读') : (en ? 'Dock' : '贴边对照')),
      !replaced && !target.cluster && canCompare(kind) && h('button', { type: 'button', className: 'wn-shortcut wn-compare-toggle',
        'data-compare-toggle': kind + '/' + id, 'aria-pressed': comparing,
        'aria-label': comparing ? msg('移出观察') : msg('加入观察'),
        'data-tip': comparing ? msg('把这个对象移出共同观察') : msg('不同需求或层级的对象可按同一时间坐标对照；不改变归属、分配或业务关系'),
        onClick: () => ui.toggleCompare({ kind, id, req: owner }) },
        icon(h, 'layers', 15), comparing ? msg('移出观察') : msg('加入观察')),
      !replaced && !target.cluster && owner && ['document', 'task', 'evidence', 'activity'].includes(kind)
        && h('button', { type: 'button', className: 'wn-shortcut',
          'data-tip': msg('每条路线保留一处，关闭地图后恢复自动推荐'), 'aria-pressed': !!fixed,
          'aria-label': fixed ? msg('恢复自动') : msg('保留在地图'),
          onClick: () => ui.fix(owner, fixed ? undefined : target) },
          icon(h, 'bookmark', 15), fixed ? msg('恢复自动') : msg('保留在地图')),
      control(h, 'close', msg('关闭详情'), close)),
    findBar,
    reader ? h('div', { className: 'wn-reading', tabIndex: 0, 'aria-label': msg('阅读正文') },
      h('article', { className: 'wn-paper' },
        row && h('button', { type: 'button', className: 'wn-doc-origin', 'data-target': row.r.id,
          onClick: () => open({ kind: 'requirement', id: row.r.id, req: row.r.id }) },
          row.r.id, ' · ', context, icon(h, 'chevron-right', 14)),
        h('h2', null, withoutContext(title)), version, ...contents,
        h('footer', { className: 'wn-doc-references' }, ...references,
          h('small', null, id, msg('　时间按 '), v.displayZone, msg(' 显示')))))
    : picker ? h('div', { className: 'wn-reading', key: 'picker/' + keyOf(target) },
      row && h('button', { type: 'button', className: 'wn-doc-origin', 'data-target': row.r.id,
        onClick: () => open({ kind: 'requirement', id: row.r.id, req: row.r.id }) },
        row.r.id, ' · ', context, icon(h, 'chevron-right', 14)),
      ...contents, h('small', null, msg('时间按 '), v.displayZone, msg(' 显示')))
    : h('div', { className: 'wn-reading' },
      h('small', null, proofLabel && h('strong', { className: 'wn-proof-label' }, proofLabel),
        target.cluster || kind === 'change' || (kind === 'task' && v.tasks.get(id)?.reference) ? owner : id),
      h('h2', null, target.cluster ? row?.r.title ?? msg('相关记录') : kind === 'change' ? row?.r.title : title),
      ...contents, h('small', null, msg('时间均按 '), v.displayZone, msg(' 显示'))));
  return reader || picker ? h('div', { className: 'wn-reading-space', 'data-native': '', 'data-docked': docked ? 'true' : undefined,
    onClick: (e: MouseEvent) => { if (e.target === e.currentTarget) back(); } }, panel) : panel;
}
