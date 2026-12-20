import { choiceFor } from './attention.ts';
import { activityDetails, activityLabel } from './activityDetails.ts';
import { testResults } from './testResults.ts';
import { releaseReadiness } from './progress.ts';
import { sourceTrail } from './sourceTrail.ts';
import { readingIdentity } from './scene.ts';
import { countdown } from './signals.ts';
import { scheduleRecords } from './schedule.ts';
import { activityState, coverage, keyOf, kinds, phaseState, taskState,
  type Target, type Kind } from './data.ts';
import { eventLinks } from './eventLinks.ts';
import { canCompare } from './compare.ts';
import { control, icon, timeButton, type UI } from './ui.ts';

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
    h('dt', null, label), h('dd', null, value ?? '未知'));
  const recordedAt = (label: string, at?: string) =>
    fact(label, timeButton(ui, target, '定位' + label, 'stamp') ?? v.time(at));
  const summary = (...facts: unknown[]) => h('dl', { className: 'wn-facts' }, ...facts);
  const group = (label: string, items: unknown[]) => items.length > 0
    ? h('section', { className: 'wn-group' }, h('h3', null, label), ...items) : null;
  const item = (type: Kind, to: string, sub?: string, destination?: Target) => {
    const p = v.places.get(type + '/' + to);
    if (!p) return null;
    const obj = destination ?? { kind: type, id: to, req: type === 'document' ? v.documentOrigin(to, owner) : p.req ?? owner };
    return h('button', { type: 'button', className: 'wn-item', 'data-target': to,
      onClick: () => type === 'requirement' && to !== owner ? visit(obj) : open(obj) },
      icon(h, type, 18), h('span', null, h('strong', null, picker ? withoutContext(p.title) : p.title), h('small', null, sub ?? p.subtitle)), icon(h, 'chevron-right'));
  };
  const replaced = !target.cluster && target.revision === 'changed';
  const activity = kind === 'activity' && v.activity.get(id);
  const title = replaced ? kinds[kind] + '已修订' : activity
    ? activity.agentName + ' · ' + activityLabel(activity.activity) : place.title;
  const referral = target.recommendedFrom ?? owner;
  const mark = referral && !replaced ? ui.marks.get(referral) : undefined;
  const matching = choiceFor(mark, id);
  const fixed = !!owner && ui.pinned?.get(owner)?.id === id;
  const results = kind === 'task' && !target.cluster ? testResults(ui, v.tasks.get(id)!, visit) : undefined;
  // Keep distinct reasons (pin, person, Agent or tied choice) explicit
  // without duplicating the result comparison or the proof's provenance.
  const proofLabel = kind === 'evidence' && !target.cluster && mark?.target.id === id
    && !fixed && !mark.agent && !mark.alternative && nav.c.trace?.kind !== 'person' && mark.label;
  const comparing = !target.cluster && ui.compare.some(t => keyOf(t) === keyOf(target));
  if (target.cluster) {
    const docs = target.cluster.every(t => t.kind === 'document');
    contents.push(group(matching && mark?.alternative ? '同样相关' : docs ? '交付物版本' : '原位记录',
      target.cluster.map(t => {
        const d = t.kind === 'document' && v.documents.get(t.id);
        return item(t.kind, t.id, d ? d.version + ' · ' + v.time(d.updatedAt) + (d.text ? '' : ' · 仅版本信息') : undefined, t);
      })));
  } else if (mark && matching && !proofLabel && (!results || fixed || mark.agent || mark.alternative || nav.c.trace?.kind === 'person')) {
    const agent = matching.agent && v.activity.get(matching.agent);
    (reader ? references : contents).push(h('div', { className: 'wn-spot-reason' },
      h('b', null, icon(h, 'bookmark'), fixed ? '已保留' : '为什么出现在这里'),
      matching.reason, agent && h('button', { type: 'button', onClick: () => open({ kind: 'activity', id: agent.id, req: owner }) },
        agent.agentName, ' 在这项任务中引用了它', icon(h, 'chevron-right'))));
  }
  if (results) contents.push(results);
  if (!target.cluster && owner && (kind === 'requirement' || kind === 'phase' || kind === 'task')) {
    contents.push(h('button', { type: 'button', className: 'wn-locate', 'data-reader-action': 'place', onClick: () => visit(place) }, icon(h, 'map'), '在地图中定位'));
    if (results && ui.nextTestSample) contents.push(h('button', { type: 'button', className: 'wn-locate',
      disabled: ui.nextTestSample.pending, onClick: ui.nextTestSample.advance }, icon(h, 'play'), '模拟来源更新'));
    if (ui.native) contents.push(h(ui.native.Inspector, { key: kind + id, target: { kind, id, requirementId: owner } }));
  }
  if (!target.cluster && row && (kind === 'requirement' || kind === 'change')) {
    const { r } = row;
    const history = scheduleRecords(ui, row, id);
    const distance = row.delivery?.daysAfterNextNode;
    const timing = distance === undefined ? '' : distance === 0 ? '与当前交付同日'
      : '比当前交付' + (distance > 0 ? '早 ' : '晚 ') + Math.abs(distance) + ' 天';
    if (history.chosen) contents.push(group(history.heading, [history.chosen]));
    contents.push(summary(fact('当前阶段', r.lifecycle === 'completed' ? '已完成' : row.activePhases.map(p => p.title).join('、') || undefined),
      fact('下一节点', r.nextNode ? h('span', null,
        r.nextNode.title, ' · ', r.nextNode.plannedDate ?? '日期未知',
        timing && h('span', { 'data-next-timing': distance, style: { display: 'block' } }, timing)) : undefined),
      fact('最初交付计划', r.originalPlan), !history.chosen && fact(row.scheduleConflict ? '交付待核' : '当前交付计划', r.currentPlan),
      fact('资料 / 排期', coverage[r.coverage] + ' / ' + (row.scheduleConflict ? '记录冲突' : coverage[r.scheduleCoverage]))));
    for (const d of [row.delivery, ...row.nodes]) if (d && d.days <= 2) {
      const text = (d.kind === 'node' ? v.phases.get(d.targetId)?.title ?? '下一节点' : '交付') + ' · ' + countdown(d);
      contents.push(h('b', { className: d.days < 0 ? 'wn-danger' : 'wn-urgent' }, text));
    }
    contents.push(...r.limitations.map(t => h('p', { className: 'wn-gap' }, t)));
    contents.push(group(history.others, history.records),
      group('阶段与里程碑', r.phases.map(p => item('phase', p.id,
        phaseState[p.state] + ' · ' + (p.actualDate ? '实际 ' + p.actualDate : '计划 ' + (p.plannedDate ?? '未知'))))),
      group('关联任务', row.relatedTasks.map(id => item('task', id))),
      group('所属系统', row.system ? [item('system', row.system.id)] : []),
      group('参与人员', row.peopleIds.map(pid => item('person', pid))),
      group('交付物', row.docs.map(d => item('document', d))),
      group('任务证据', row.evs.map(e => item('evidence', e.id))),
      group('事件与活动', [...row.signals.map(e => item('event', e.id)), ...row.acts.map(a => item('activity', a.id))]));
  }
  if (kind === 'phase') {
    const phase = v.phases.get(id)!;
    const testing = phase.kind === 'verification';
    const readiness = releaseReadiness(v, phase.requirementId, id);
    if (readiness) {
      const { passed, total, groups, coverage, other } = readiness;
      contents.push(group('发布前置验证', [
        h('p', null, total ? passed + ' / ' + total + ' 项通过，仍需发布决策。' : '未提供明确的验证前置。',
          coverage !== 'complete' && total > 0 && '另有范围待核。'),
        ...groups.flatMap(g => g.tasks.map(task => {
          const risk = v.testScopes.get(task.id)?.find(s => s.outcome !== '通过');
          return item('task', task.id, [v.result(task), risk?.source, risk?.targetId,
            risk?.reason === 'disconnected' ? '断连待核' : risk?.outcome === '未通过' && '尚未恢复'].filter(Boolean).join(' · '));
        })),
        ...other.map(({ task, outcome }) => item('task', task.id, '其他前置 · ' + outcome))
      ]));
    }
    contents.push(summary(fact('阶段状态', phaseState[phase.state]), fact('计划日期', phase.plannedDate),
      fact('实际日期', phase.actualDate)), group(testing ? '测试项' : '分项进度',
      phase.tasks.map(t => item('task', t.id, [v.result(t), t.ownerIds.map(v.name).join('、'),
        t.actualDate ? '实际 ' + t.actualDate : t.plannedDate ? '计划 ' + t.plannedDate : '尚未排期'].filter(Boolean).join(' · ')))));
  }
  if (kind === 'task') {
    const t = v.tasks.get(id)!;
    const outcome = v.result(t);
    const testing = v.phases.get(t.phaseId)?.kind === 'verification';
    const concluded = outcome === '通过' || outcome === '未通过' || outcome === '结果待核' || outcome === '结果不一致';
    const runs = v.testRuns.get(t.id);
    const listed = mark && [...v.documentsFor(t), ...t.evidenceIds, ...t.agentActivityIds,
      ...(runs ?? []).map(run => run.id)].includes(mark.target.id);
    if (mark?.task === id && mark.target.kind !== 'task' && !listed) {
      contents.push(group('当前关注', [item(mark.target.kind, mark.target.id, mark.reason, mark.target)]));
    }
    const downstream = group('依赖此任务', [...v.dependents.get(id) ?? []].map(i => item('task', i)));
    if (results) contents.push(downstream);
    if (runs?.length) contents.push(group('测试记录 · 共 ' + runs.length + ' 轮', runs.map((run, i) => {
      const context = [run.targetId, run.attemptId && '尝试 ' + run.attemptId, run.type === 'test-passed' ? '通过' : '未通过',
        run.environment, run.version].filter(Boolean).join(' · ');
      return item('event', run.id, '第 ' + (runs.length - i) + ' 轮 · ' + v.time(run.at) + ' · ' + run.source + (context ? ' · ' + context : ''));
    })));
    if (t.reference?.revision) contents.push(summary(
      fact('任务来源', t.reference.source + ' · 第 ' + t.reference.revision + ' 版'),
      t.reference.stale && fact('来源断连', '上次确认' + taskState[t.reference.lastState ?? 'unknown'] + '，当前待核')));
    contents.push(summary(fact(testing ? (concluded ? '测试结论' : '测试项状态') : '任务状态', outcome),
      testing && concluded && fact('执行状态', taskState[t.state]),
      fact('计划日期', t.plannedDate), fact('实际日期', t.actualDate)),
      group('负责人', t.ownerIds.length ? t.ownerIds.map(i => item('person', i)) : ['未知']),
      group('前置任务', [...v.prerequisites.get(id) ?? []].map(i => item('task', i))),
      !results && downstream,
      group('交付物', v.documentsFor(t).map(i => item('document', i))),
      group('证据', t.evidenceIds.map(i => item('evidence', i))),
      group('Agent 活动', t.agentActivityIds.map(i => {
        const a = v.activity.get(i);
        return item('activity', i, a ? activityState[a.status] + ' · ' + a.activity : undefined);
      })));
  }
  if (kind === 'person' || kind === 'system') {
    contents.push(h('button', { type: 'button', className: 'wn-locate', onClick: () => ui.trace(kind, id) },
      icon(h, 'branch'), kind === 'person' ? '在图中追踪参与的需求' : '在图中追踪上下游系统'));
  }
  if (kind === 'person') {
    const p = v.people.get(id)!;
    contents.push(summary(fact('职责', p.title), fact('角色', p.role), fact('团队', p.team)),
      group('参与需求', v.rows.filter(o => o.peopleIds.includes(id)).map(o => item('requirement', o.r.id))),
      group('负责任务', [...v.tasks.values()].filter(t => t.ownerIds.includes(id)).map(t => item('task', t.id))));
  }
  if (kind === 'system') {
    const s = v.systems.get(id)!;
    contents.push(summary(fact('系统类型', s.kind)),
      group('系统关系', v.edges(id).filter(e => e.kind !== 'belongsTo').map(e => {
        const other = e.from === id ? e.to : e.from;
        return item(v.systems.has(other) ? 'system' : 'person', other,
          e.kind === 'dependsOn' ? (e.from === id ? '上游系统' : '下游系统') : e.label);
      })),
      group('所属需求', v.rows.filter(o => o.system?.id === id).map(o => item('requirement', o.r.id))));
  }
  if (kind === 'document' && replaced) {
    const d = v.documents.get(id)!;
    contents.push(h('p', { role: 'status', className: 'wn-gap' }, '这份交付物已有修订，当前来源未保留正在阅读的版本。'),
      h('button', { type: 'button', className: 'wn-edition', 'data-newer': true,
        onClick: () => open({ kind: 'document', id, req: owner }) },
        icon(h, 'document'), '打开最新版本 ', d.version, ' · ', v.time(d.updatedAt)));
  } else if (kind === 'document' && !target.cluster) {
    const d = v.documents.get(id)!;
    const body = d.text ? (target.match ? markDocument(h, d.text, target.match, searchNav?.index ?? 0) : d.text) : '来源只提供了文档信息，暂无正文。';
    if (target.match && searchNav && searchNav.count > 0) findBar = h('div', { className: 'wn-doc-nav', 'data-doc-nav': searchNav.count },
      icon(h, 'search', 14), h('span', null, '搜索命中 ', h('b', null, (searchNav.index + 1) + ' / ' + searchNav.count), ' 处：', h('em', null, target.match)),
      h('button', { type: 'button', 'aria-label': '上一处命中', onClick: () => searchNav.step(-1) }, '上一处'),
      h('button', { type: 'button', 'aria-label': '下一处命中', onClick: () => searchNav.step(1) }, '下一处'));
    revisions = v.edges(id).flatMap(e => {
      if (e.kind !== 'supersedes') return [];
      const newer = e.to === id;
      const linked = v.documents.get(newer ? e.from : e.to);
      if (!linked) return [];
      return [h('button', { key: e.id, type: 'button', className: 'wn-edition', 'data-edition': linked.id,
        'data-newer': newer, title: linked.title + ' · ' + v.time(linked.updatedAt),
        onClick: () => open({ kind: 'document', id: linked.id, req: v.documentOrigin(linked.id, owner) }) },
        newer ? '新版本 ' : '上一版 ', linked.version, icon(h, 'chevron-right', 14))];
    });
    version = h('div', { className: 'wn-version', 'data-version-name': d.version },
      h('b', null, d.version), !d.text && h('small', null, '仅版本信息'),
      d.updatedAt ? '更新于 ' + v.time(d.updatedAt) : '更新时间未知',
      owner && timeButton(ui, { ...target, req: owner }, '定位更新时间', 'short'));
    const trail = sourceTrail(ui, target, visit);
    // Keep the body of a live design in place when a later implementation
    // record adds a second reference. A single test report can lead with its run.
    if (trail) {
      if (d.kind === 'design') references.unshift(trail.content);
      else (trail.count === 1 ? contents : references).push(trail.content);
    }
    contents.push(h('div', { className: 'wn-doc', 'data-body': !!d.text }, body));
    references.push(group('关联任务', (v.documentTasks.get(id) ?? []).map(t => item('task', t.id))),
      group('关联需求', (v.documentRequirements.get(id) ?? []).filter(r => r !== owner).map(r => item('requirement', r))));
  }
  if (kind === 'evidence' && replaced) {
    contents.push(h('p', { role: 'status', className: 'wn-gap' }, '来源已更正这条证据，当前未保留原内容。'),
      h('button', { type: 'button', className: 'wn-locate', onClick: () => open({ kind, id, req: owner }) },
        icon(h, 'evidence'), '打开当前证据'));
  } else if (kind === 'evidence' && !target.cluster) {
    const e = v.evidence.get(id)!;
    const task = v.taskForEvidence(e)?.id;
    const trail = sourceTrail(ui, target, visit);
    if (trail) contents.push(trail.content);
    else if (task && v.testRuns.has(task)) contents.push(h('p', { className: 'wn-gap' }, '暂无可核对的具体运行记录'));
    contents.push(summary(recordedAt('观察时间', e.observedAt), fact('来源', e.source), fact('证据版本', e.version)),
      group('支持任务', task ? [item('task', task)] : []),
      group('关联阶段', e.nodeId && v.phases.has(e.nodeId) ? [item('phase', e.nodeId)] : []));
  }
  if (kind === 'agent') contents.push(group('活动记录',
    v.snapshot.agentActivities.filter(a => a.agentId === id).map(a => item('activity', a.id))));
  if (kind === 'activity' && !target.cluster) contents.push(...activityDetails(ui, target, visit, item));
  if (kind === 'event') {
    const e = v.events.get(id)!;
    contents.push(summary(fact('发生时间', v.time(e.at)), fact('来源', e.source), fact('事件类型', e.type),
      e.targetId && fact('验证目标', e.targetId), e.attemptId && fact('尝试编号', e.attemptId),
      e.phaseId && fact('阶段实例', e.phaseId),
      e.environment !== undefined && fact('环境', e.environment), e.version !== undefined && fact('版本', e.version)));
    if (e.objectId) contents.push(item(v.phases.has(e.objectId) ? 'phase' : 'task', e.objectId));
    if (e.objectId && v.taskHistory.get(e.objectId)?.some(o => o.id === id)) {
      contents.push(h('button', { type: 'button', className: 'wn-locate', 'data-visit-event': id, onClick: () => visit(target) },
        icon(h, 'event'), '在经过中定位这条记录'));
    }
    contents.push(group('相关记录与依据', eventLinks(v, id).map(({ target, caption, at }) =>
      item(target.kind, target.id, [caption, at && v.time(at)].filter(Boolean).join(' · ')))));
  }
  if (kind !== 'requirement' && owner && !reader && !picker) contents.push(group('所属需求', [item('requirement', owner)]));
  const kindName = reader && v.documents.get(id)?.kind;
  const readingName = kindName === 'design' ? '设计文档' : kindName === 'report' ? '报告' : '交付物';
  const panel = h('aside', { id: 'mp-inspector', key: readingIdentity(target), 'data-mp-inspector': kind,
    className: reader ? 'wn-inspector wn-reader' : picker ? 'wn-inspector wn-picker' : 'wn-inspector', 'data-native': '', 'data-pane': '',
    role: 'dialog', 'aria-modal': reader || picker || undefined, 'aria-label': picker ? '选择交付物 · ' + context : title },
    h('div', { className: 'wn-pop-title' }, backLabel && control(h, 'chevron-left', backLabel, back),
      icon(h, kind, 18), ui.syncNote ? h('span', { className: 'wn-sync-wait', title: ui.syncNote, 'aria-label': ui.syncNote }, '更新中')
        : reader ? h('span', { className: 'wn-doc-kind' }, readingName) : picker ? '选择交付物' : kinds[kind],
      reader && revisions.length > 0 && h('div', { className: 'wn-version-switch' }, revisions),
      h('span', { className: 'wn-fill' }),
      !replaced && !target.cluster && canCompare(kind) && h('button', { type: 'button', className: 'wn-shortcut wn-compare-toggle',
        'data-compare-toggle': kind + '/' + id, 'aria-pressed': comparing,
        'aria-label': comparing ? '移出观察' : '加入观察',
        title: comparing ? '把这个对象移出共同观察' : '不同需求或层级的对象可按同一时间坐标对照；不改变归属、分配或业务关系',
        onClick: () => ui.toggleCompare({ kind, id, req: owner }) },
        icon(h, 'layers', 15), comparing ? '移出观察' : '加入观察'),
      !replaced && !target.cluster && owner && ['document', 'task', 'evidence', 'activity'].includes(kind)
        && h('button', { type: 'button', className: 'wn-shortcut',
          title: '每条路线保留一处，关闭地图后恢复自动推荐', 'aria-pressed': !!fixed,
          'aria-label': fixed ? '恢复自动' : '保留在地图',
          onClick: () => ui.fix(owner, fixed ? undefined : target) },
          icon(h, 'bookmark', 15), fixed ? '恢复自动' : '保留在地图'),
      control(h, 'close', '关闭详情', close)),
    findBar,
    reader ? h('div', { className: 'wn-reading', tabIndex: 0, 'aria-label': '阅读正文' },
      h('article', { className: 'wn-paper' },
        row && h('button', { type: 'button', className: 'wn-doc-origin', 'data-target': row.r.id,
          onClick: () => open({ kind: 'requirement', id: row.r.id, req: row.r.id }) },
          row.r.id, ' · ', context, icon(h, 'chevron-right', 14)),
        h('h2', null, withoutContext(title)), version, ...contents,
        h('footer', { className: 'wn-doc-references' }, ...references,
          h('small', null, id, '　时间按 ', v.snapshot.businessTimeZone, ' 显示'))))
    : picker ? h('div', { className: 'wn-reading', key: 'picker/' + keyOf(target) },
      row && h('button', { type: 'button', className: 'wn-doc-origin', 'data-target': row.r.id,
        onClick: () => open({ kind: 'requirement', id: row.r.id, req: row.r.id }) },
        row.r.id, ' · ', context, icon(h, 'chevron-right', 14)),
      ...contents, h('small', null, '时间按 ', v.snapshot.businessTimeZone, ' 显示'))
    : h('div', { className: 'wn-reading' },
      h('small', null, proofLabel && h('strong', { className: 'wn-proof-label' }, proofLabel),
        target.cluster || kind === 'change' || (kind === 'task' && v.tasks.get(id)?.reference) ? owner : id),
      h('h2', null, target.cluster ? row?.r.title ?? '相关记录' : kind === 'change' ? row?.r.title : title),
      ...contents, h('small', null, '时间均按 ', v.snapshot.businessTimeZone, ' 显示')));
  return reader || picker ? h('div', { className: 'wn-reading-space', 'data-native': '',
    onClick: (e: MouseEvent) => { if (e.target === e.currentTarget) back(); } }, panel) : panel;
}
