import { msg } from '../i18n/locale.ts';
import type { Spotlight } from '../domain/attention.ts';
import { taskName, type Phase, type Snapshot, type Target, type Task, type View } from '../domain/data.ts';

type Signal = Snapshot['events'][number];

/** Focus is the phase being inspected, which can differ from the current phase.
 * Re-resolve all content against the latest authorized snapshot on every call. */
export function focusSpotlight(v: View, phase: Phase, task?: Task): Spotlight | undefined {
  const p = v.phases.get(phase.id);
  if (!p || p.requirementId !== phase.requirementId || !v.req.get(p.requirementId)?.phases.includes(p)) return;
  const req = p.requirementId;
  if (task && (task.phaseId !== p.id || task.requirementId !== req)) return;
  const now = Date.parse(v.snapshot.observedAt);
  const known = (at?: string): at is string => !!at && Date.parse(at) <= now;
  let best: Spotlight | undefined;
  let rank = -1, time = -Infinity;
  for (const t of p.tasks) {
    if ((task && t.id !== task.id) || t.phaseId !== p.id || t.requirementId !== req || v.tasks.get(t.id) !== t) continue;
    const work = taskName(t, p);
    // Prefer a scoped risk to routine records, then the most recent observation.
    // Break remaining ties by stable identity, independent of source array order.
    const offer = (priority: number, kind: Target['kind'], id: string, label: string, reason: string, at?: string) => {
      const stamp = at ? Date.parse(at) : -Infinity;
      if (priority < rank || (priority === rank && stamp < time)) return;
      if (priority === rank && stamp === time && best) {
        if (id > best.target.id || (id === best.target.id && t.id >= (best.task ?? ''))) return;
      }
      rank = priority;
      time = stamp;
      best = { target: { kind, id, req }, anchor: p.id, task: t.id, label, reason: '「' + work + '」' + reason };
    };
    const history = v.taskHistory.get(t.id) ?? [];
    const event = (e: Signal, priority: number, label: string) => {
      const info = [e.environment, e.version, e.source, e.targetId, v.time(e.at)].filter(Boolean).join(' · ');
      offer(priority, 'event', e.id, label, msg('的记录为“') + e.label + '”。' + info, e.at);
    };
    if (p.kind === 'verification') {
      // Only the latest scoped outcomes are relevant. A completed repair
      // is a work log entry, never a passing test or a new test item.
      const scopes = v.testScopes.get(t.id) ?? [];
      const mixed = v.testOutcome(t.id) === '结果不一致';
      if (mixed) {
        // A cross-build conclusion belongs to the test, never to an
        // isolated old failure. A genuinely ambiguous scope still wins.
        const failed = scopes.find(s => s.outcome === '未通过')!;
        const name = [failed.source, failed.targetId, failed.environment, failed.version].filter(Boolean).join(' / ');
        offer(9, 'task', t.id, msg('结果不一致'), msg('仍有未恢复的验证。') + name + msg(' 未通过，其他验证通过不能解除这一项。'), failed.runs[0].at);
      }
      for (const scope of scopes) {
        const run = scope.runs[0];
        if (scope.outcome === '结果待核') {
          const incomplete = !scope.environment || !scope.version;
          const info = [scope.environment, scope.version, scope.source, scope.targetId, v.time(run.at)].filter(Boolean).join(' · ');
          const why = scope.reason === 'disconnected' ? msg('的验证来源断连，无法确认当前结果。')
            : incomplete ? msg('的环境或版本缺失，无法确认是否为同一范围的复测。')
            : msg('在同一时刻有相互冲突的测试记录。');
          offer(10, 'task', t.id, msg('结果待核'), why + info, run.at);
        } else if (!mixed) {
          if (scope.outcome === '未通过') event(run, 9, msg('未通过记录'));
          else event(run, 5, msg('通过记录'));
        }
      }
    }
    if (t.state === 'blocked') {
      const block = history.slice().reverse().find(e => e.type === 'blocked');
      if (block) event(block, 8, msg('受阻原因'));
      else offer(8, 'task', t.id, msg('受阻任务'), msg('在') + p.title + msg('阶段仍受阻。'));
    }
    for (const e of history) {
      if (e.type === 'repair' && e === history.at(-1)) event(e, 7, msg('修复记录'));
      else if (e.type === 'checkpoint') event(e, 3, msg('工作进展'));
      else if (e.type === 'task-started') event(e, 1, msg('开始记录'));
    }
    for (const id of t.evidenceIds) {
      const e = v.evidence.get(id);
      if (!e || v.taskForEvidence(e)?.id !== t.id || !e.source || !known(e.observedAt)) continue;
      offer(t.state === 'done' && p.kind !== 'verification' ? 8 : 6, 'evidence', id, msg('任务证据'), msg('的证据来自 ') + e.source + msg('，观察于 ') + v.time(e.observedAt) + '。', e.observedAt);
    }
    const sources = [t];
    if (p.kind === 'implementation') {
      for (const id of v.prerequisites.get(t.id) ?? []) {
        const prior = v.tasks.get(id);
        if (!prior || prior.requirementId !== req || prior.state !== 'done') continue;
        const design = v.phases.get(prior.phaseId);
        if (design?.kind === 'design' && design.requirementId === req && design.tasks.includes(prior)) sources.push(prior);
      }
    }
    for (const source of sources) {
      for (const id of source.relatedDocumentIds) {
        const d = v.documents.get(id);
        if (!d?.text?.trim() || !known(d.updatedAt)) continue;
        if (!d.links.includes(source.id) && !d.links.includes(req) && !d.links.includes(source.phaseId)) continue;
        const design = d.kind === 'design' && (p.kind === 'implementation' || p.kind === 'design');
        const report = d.kind === 'report' && ['verification', 'release', 'operations'].includes(p.kind);
        const brief = d.kind === 'brief' && ['discovery', 'design'].includes(p.kind);
        if (!(design || report || brief) || (source !== t && !design)) continue;
        const via = source === t ? msg('直接关联') : msg('依赖的「') + source.title + msg('」关联');
        const label = design ? msg('设计文档') : report ? msg('相关资料') : msg('需求说明');
        offer(design && source === t ? 8 : report ? 5 : 7, 'document', id, label,
          via + '《' + d.title + '》' + d.version + msg('，更新于 ') + v.time(d.updatedAt) + '。', d.updatedAt);
      }
    }
  }
  return best;
}
