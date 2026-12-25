// Pure deterministic Business Context Formatter for Bound & Unbound DSH Sessions.
// Formats authorized NextGenWorkspaceSnapshot facts, aggregated hostArtifacts,
// KnowledgeGuard data quality warnings, calendar freeze/release windows, and
// active enterprise standards into bounded, secret-free prompt context.

import { scrubSecretText } from '@worknerve/contracts/adapter-sdk';
import type {
  BindingLabel,
  BusinessTarget,
  NextGenHostArtifact,
  NextGenRequirement,
  NextGenWorkspaceSnapshot
} from '@worknerve/contracts/nextgen';

export const DEFAULT_MAX_CONTEXT_CHARS = 7500;

export type ContextStandardSummary = Readonly<{
  id: string;
  category: string;
  title: string;
  rules: readonly string[];
}>;

export type FormatPortfolioOverviewOptions = Readonly<{
  standards?: readonly ContextStandardSummary[];
  subject?: string;
  viewerPersonId?: string;
  maxChars?: number;
}>;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}/;

export function truncateContextText(text: string, maxChars = DEFAULT_MAX_CONTEXT_CHARS): string {
  const scrubbed = scrubSecretText(text);
  if (scrubbed.length <= maxChars) return scrubbed;
  return scrubbed.slice(0, Math.max(0, maxChars - 36)) + '\n…（已按上下文预算截断，可调用工具查询详情）';
}

export function resolveTargetLabelFromSnapshot(
  snapshot: NextGenWorkspaceSnapshot,
  target: Readonly<{ kind: 'requirement' | 'phase' | 'task'; id: string; requirementId?: string }>
): BindingLabel | undefined {
  if (target.kind === 'requirement') {
    const req = snapshot.requirements.find(r => r.id === target.id);
    if (!req) return undefined;
    return Object.freeze({
      kind: 'requirement',
      id: req.id,
      requirementId: req.id,
      title: req.title,
      requirement: req.title
    });
  }
  if (target.kind === 'phase') {
    const req = target.requirementId
      ? snapshot.requirements.find(r => r.id === target.requirementId)
      : snapshot.requirements.find(r => r.phases.some(p => p.id === target.id));
    const phase = req?.phases.find(p => p.id === target.id);
    if (!req || !phase) return undefined;
    return Object.freeze({
      kind: 'phase',
      id: phase.id,
      requirementId: req.id,
      title: phase.title,
      requirement: req.title
    });
  }
  for (const req of snapshot.requirements) {
    for (const phase of req.phases) {
      const task = phase.tasks.find(t => t.id === target.id);
      if (task) {
        return Object.freeze({
          kind: 'task',
          id: task.id,
          requirementId: req.id,
          title: task.title,
          requirement: req.title,
          ...(task.reference ? { reference: task.reference } : {})
        });
      }
    }
  }
  const standalone = (snapshot.standaloneTasks ?? []).find(t => t.id === target.id);
  if (standalone) {
    return Object.freeze({
      kind: 'task',
      id: standalone.id,
      requirementId: standalone.id,
      title: standalone.title,
      requirement: '独立任务',
      ...(standalone.reference ? { reference: standalone.reference } : {})
    });
  }
  return undefined;
}

function formatDataQualitySection(snapshot: NextGenWorkspaceSnapshot): string[] {
  const dq = snapshot.dataQuality;
  if (!dq) return [];
  const lines: string[] = [];
  if (dq.staleSources.length > 0 || dq.quarantinedGroups.length > 0) {
    lines.push('## 数据质量与隔离告警（KnowledgeGuard / 数据新鲜度）');
    for (const s of dq.staleSources) {
      lines.push(
        `- [陈旧来源 stale] ${s.source}：${s.reason}${s.lastObservedAt ? `（上次成功同步 ${s.lastObservedAt}）` : ''}；当前保留既有事实，结论请注明可能滞后`
      );
    }
    for (const q of dq.quarantinedGroups) {
      lines.push(
        `- [局部隔离 quarantined] 规则组 ${q.groupKey}：${q.reason}${q.quarantinedAt ? ` (${q.quarantinedAt})` : ''}；受影响字段已暂停采信，其他健康组正常可见`
      );
    }
  }
  return lines;
}

function collectTargetHostArtifacts(
  artifacts: readonly NextGenHostArtifact[],
  targetId: string,
  req: NextGenRequirement | undefined
): readonly NextGenHostArtifact[] {
  if (artifacts.length === 0) return [];
  const validTargets = new Set<string>([targetId]);
  if (req) {
    validTargets.add(req.id);
    for (const p of req.phases) {
      validTargets.add(p.id);
      for (const t of p.tasks) {
        validTargets.add(t.id);
      }
    }
  }
  const seen = new Set<string>();
  const matched: NextGenHostArtifact[] = [];
  for (const a of artifacts) {
    if (validTargets.has(a.targetId) && !seen.has(a.id)) {
      seen.add(a.id);
      matched.push(a);
    }
  }
  return matched;
}

function formatHostArtifactsSection(
  artifacts: readonly NextGenHostArtifact[],
  targetId: string,
  req: NextGenRequirement | undefined
): string[] {
  const matched = collectTargetHostArtifacts(artifacts, targetId, req);
  if (matched.length === 0) return [];
  const lines: string[] = ['## 本机 Host 执行痕迹（仅作本地参考，不代表企业官方完成状态）'];
  for (const a of matched.slice(-6)) {
    const scopeTag = a.targetId !== targetId ? `[${a.targetId}] ` : '';
    lines.push(`- [${a.kind}] ${scopeTag}${a.label}${a.ref ? ` (${a.ref})` : ''} · 观测于 ${a.observedAt}`);
  }
  return lines;
}

function formatStandardsSection(standards: readonly ContextStandardSummary[]): string[] {
  if (standards.length === 0) return [];
  const lines: string[] = ['## 当前生效的企业规范（只读参考）'];
  for (const std of standards.slice(0, 6)) {
    const ruleText = std.rules.length > 0 ? ` — ${std.rules.slice(0, 2).join('；')}` : '';
    lines.push(`- [${std.category}] ${std.title}${ruleText}`);
  }
  return lines;
}

export function formatSnapshotContextForTarget(
  target: BusinessTarget,
  snapshot: NextGenWorkspaceSnapshot,
  standards: readonly ContextStandardSummary[] = []
): string | undefined {
  const peopleById = new Map(snapshot.people.map(p => [p.id, p.name]));
  const ownerNames = (ids: readonly string[]) =>
    ids.length > 0 ? ids.map(id => peopleById.get(id) ?? id).join('、') : '未知';

  const req =
    snapshot.requirements.find(r => r.id === target.requirementId) ??
    (target.kind === 'task'
      ? snapshot.requirements.find(r => r.phases.some(p => p.tasks.some(t => t.id === target.id)))
      : undefined);
  const standalone =
    !req && target.kind === 'task'
      ? (snapshot.standaloneTasks ?? []).find(t => t.id === target.id)
      : undefined;

  if (!req && !standalone) return undefined;

  const lines: string[] = [];
  if (req) {
    const childTaskIds = new Set(req.phases.flatMap(p => p.tasks.map(t => t.id)));
    const kindLabel = target.kind === 'requirement' ? '需求' : target.kind === 'phase' ? '阶段' : '任务';
    lines.push(`# 当前会话绑定业务目标（${kindLabel}）`);
    lines.push(`- 所属需求: ${req.id} · ${req.title}（生命周期: ${req.lifecycle}）`);
    lines.push(
      `- 交付计划: 当前 ${req.currentPlan}（原始 ${req.originalPlan}${
        req.changes.length > 0 ? `，累计改期 ${req.changes.length} 次` : ''
      }，覆盖度: ${req.coverage}）`
    );
    if (req.limitations.length > 0) {
      lines.push(`- 数据限制说明: ${req.limitations.join('；')}`);
    }
    if (req.changes.length > 0) {
      lines.push('## 改期记录');
      for (const ch of req.changes.slice(-5)) {
        lines.push(
          `- ${ch.prior} → ${ch.next}${ch.occurredAt ? ` (${ch.occurredAt})` : ''}${
            ch.basis?.label ? ` · 依据: ${ch.basis.label}` : ''
          }`
        );
      }
    }

    if (target.kind === 'task') {
      const phase = req.phases.find(p => p.tasks.some(t => t.id === target.id));
      const task = phase?.tasks.find(t => t.id === target.id);
      if (task) {
        lines.push('## 绑定任务详情');
        lines.push(
          `- 任务: ${task.id} · ${task.title} | 状态: ${task.state} | 阶段: ${phase?.title ?? task.phaseId} | 负责人: ${ownerNames(task.ownerIds)}`
        );
        if (task.plannedDate || task.actualDate) {
          lines.push(`- 日期: 计划 ${task.plannedDate ?? '未知'} / 实际 ${task.actualDate ?? '未知'}`);
        }
      }
    } else if (target.kind === 'phase') {
      const phase = req.phases.find(p => p.id === target.id);
      if (phase) {
        lines.push(`## 绑定阶段: ${phase.id} · ${phase.title}（${phase.state}）`);
        for (const t of phase.tasks) {
          lines.push(`- [${t.state}] ${t.id} ${t.title}（负责人: ${ownerNames(t.ownerIds)}，计划: ${t.plannedDate ?? '未知'}）`);
        }
      }
    }

    if (req.phases.length > 0) {
      lines.push('## 阶段与任务总览');
      for (const phase of req.phases) {
        lines.push(`- 阶段 ${phase.title} [${phase.state}]（计划: ${phase.plannedDate ?? '未知'}）`);
        for (const t of phase.tasks.slice(0, 12)) {
          lines.push(`  - [${t.state}] ${t.id} ${t.title}（负责人: ${ownerNames(t.ownerIds)}，计划: ${t.plannedDate ?? '未知'}）`);
        }
      }
    }

    const docs = snapshot.documents.filter(
      d => d.links.includes(req.id) || d.links.includes(target.id) || d.links.some(id => childTaskIds.has(id))
    );
    if (docs.length > 0) {
      lines.push('## 关联文档');
      for (const doc of docs.slice(0, 8)) {
        lines.push(`- ${doc.id} · ${doc.title} (${doc.kind} ${doc.version}${doc.updatedAt ? `, 更新 ${doc.updatedAt}` : ''})`);
      }
    }

    const events = snapshot.events
      .filter(
        ev =>
          ev.requirementId === req.id ||
          ev.objectId === req.id ||
          ev.objectId === target.id ||
          (ev.objectId !== undefined && childTaskIds.has(ev.objectId))
      )
      .sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''));
    if (events.length > 0) {
      lines.push('## 关联代码 / 构建 / 讨论事件（最近）');
      for (const ev of events.slice(0, 12)) {
        lines.push(
          `- [${ev.type}${ev.environment ? `/${ev.environment}` : ''}] ${ev.label}${
            ev.at ? ` (${ev.at})` : ''
          }${ev.source ? ` · 来源 ${ev.source}` : ''}`
        );
      }
    }

    const evids = snapshot.evidence.filter(
      ev => ev.requirementId === req.id || ev.taskId === target.id || (ev.taskId !== undefined && childTaskIds.has(ev.taskId))
    );
    if (evids.length > 0) {
      lines.push('## 交付依据 / 证据');
      for (const ev of evids.slice(0, 8)) {
        lines.push(`- ${ev.id}: ${ev.label}${ev.source ? ` · ${ev.source}` : ''}`);
      }
    }
  } else if (standalone) {
    lines.push('# 当前会话绑定业务目标（独立任务）');
    lines.push(`- 任务: ${standalone.id} · ${standalone.title}（类型: ${standalone.taskType ?? 'TASK'}，状态: ${standalone.state}）`);
    lines.push(`- 负责人: ${ownerNames(standalone.ownerIds)} | 计划: ${standalone.plannedDate ?? '未知'} / 实际: ${standalone.actualDate ?? '未知'}`);
    if (standalone.sourceInstanceId) {
      lines.push(`- 来源实例: ${standalone.sourceInstanceId}`);
    }
  }

  const standaloneList = (snapshot.standaloneTasks ?? []).filter(t => t.state !== 'done' && t.state !== 'cancelled');
  if (standaloneList.length > 0 && !standalone) {
    lines.push('## 当前未完成独立待办 / 任务（与需求并行参考）');
    for (const st of standaloneList.slice(0, 6)) {
      lines.push(`- [${st.state}] ${st.id} ${st.title}（类型: ${st.taskType ?? 'TASK'}，计划: ${st.plannedDate ?? '未知'}）`);
    }
  }

  lines.push(...formatDataQualitySection(snapshot));
  lines.push(...formatHostArtifactsSection(snapshot.hostArtifacts ?? [], target.id, req));

  const cands = (snapshot.candidateRelations ?? []).filter(
    c =>
      c.fromId === target.id ||
      c.toId === target.id ||
      (req !== undefined && (c.fromId === req.id || c.toId === req.id))
  );
  if (cands.length > 0) {
    lines.push('## 候选关联（待人工核实，切勿当成确定事实）');
    for (const c of cands.slice(0, 5)) {
      lines.push(`- ${c.fromId} --(${c.relationType})--> ${c.toId} · 原因: ${c.reason}`);
    }
  }

  lines.push(...formatStandardsSection(standards));

  return scrubSecretText(lines.join('\n'));
}

/**
 * Formats a rich, bounded, secret-free portfolio overview for unbound DSH
 * observation sessions (or general summary calls) so users never hit an empty
 * `"尚未关联任何业务目标"` dead-end when exploring enterprise progress.
 */
export function formatPortfolioOverviewContext(
  snapshot: NextGenWorkspaceSnapshot,
  options?: FormatPortfolioOverviewOptions
): string {
  const maxChars = options?.maxChars ?? DEFAULT_MAX_CONTEXT_CHARS;
  const standards = options?.standards ?? [];
  const todayDate =
    snapshot.outlook?.date && ISO_DATE_RE.test(snapshot.outlook.date)
      ? snapshot.outlook.date.slice(0, 10)
      : snapshot.observedAt.slice(0, 10);
  const peopleById = new Map(snapshot.people.map(p => [p.id, p.name]));
  const ownerNames = (ids: readonly string[]) =>
    ids.length > 0 ? ids.map(id => peopleById.get(id) ?? id).join('、') : '未分配';

  const activeReqs = snapshot.requirements.filter(r => r.lifecycle === 'active');
  const completedReqs = snapshot.requirements.filter(r => r.lifecycle === 'completed');
  const allStandalone = snapshot.standaloneTasks ?? [];
  const openStandalone = allStandalone.filter(st => st.state !== 'done' && st.state !== 'cancelled');
  const blockedTasks = snapshot.requirements.flatMap(r =>
    r.phases.flatMap(p => p.tasks.filter(t => t.state === 'blocked').map(t => ({ reqId: r.id, task: t })))
  );
  const overdueReqs = activeReqs.filter(r => {
    const dl = snapshot.outlook?.deadlines.find(d => d.requirementId === r.id && d.kind === 'delivery');
    if (dl) return dl.state === 'overdue';
    return ISO_DATE_RE.test(r.currentPlan) && r.currentPlan.slice(0, 10) < todayDate;
  });

  const lines: string[] = [
    '# WorkNerve 企业业务全景上下文（全局只读视图）',
    `- 观察时间: ${snapshot.observedAt}（业务日: ${todayDate}，时区: ${snapshot.businessTimeZone}，版本: v${snapshot.version}）`,
    `- 规模概览: 进行中需求 ${activeReqs.length} 个、已完成 ${completedReqs.length} 个、超期需求 ${overdueReqs.length} 个、阻塞任务 ${blockedTasks.length} 项、未完成独立待办 ${openStandalone.length} 项`
  ];

  if (snapshot.requirements.length === 0 && allStandalone.length === 0) {
    lines.push('- 当前企业工作区尚未同步到需求或独立待办记录。可调用数据源状态/同步工具或启动企业连接构建。');
  }

  if (activeReqs.length > 0) {
    lines.push('## 进行中需求总览');
    const sortedActive = [...activeReqs].sort((a, b) => a.currentPlan.localeCompare(b.currentPlan));
    for (const req of sortedActive.slice(0, 10)) {
      const tasks = req.phases.flatMap(p => p.tasks);
      const activeCount = tasks.filter(t => t.state === 'active' || t.state === 'ready').length;
      const blockedCount = tasks.filter(t => t.state === 'blocked').length;
      const doneCount = tasks.filter(t => t.state === 'done').length;
      const arts = collectTargetHostArtifacts(snapshot.hostArtifacts ?? [], req.id, req);
      const isOverdue = overdueReqs.some(o => o.id === req.id);
      lines.push(
        `- [${req.id}] ${req.title} | 计划: ${req.currentPlan}${isOverdue ? ' (已超期)' : ''}（原始 ${req.originalPlan}${
          req.changes.length > 0 ? `，改期 ${req.changes.length} 次` : ''
        }）| 任务: 进行中 ${activeCount}/阻塞 ${blockedCount}/完成 ${doneCount}${
          arts.length > 0 ? ` | 本机痕迹: ${arts.length} 条` : ''
        }`
      );
    }
  }

  if (blockedTasks.length > 0) {
    lines.push('## 当前阻塞任务');
    for (const b of blockedTasks.slice(0, 6)) {
      lines.push(
        `- [${b.reqId}] ${b.task.id} · ${b.task.title}（负责人: ${ownerNames(b.task.ownerIds)}，计划: ${b.task.plannedDate ?? '未知'}）`
      );
    }
  }

  if (openStandalone.length > 0) {
    lines.push('## 未完成独立待办 / 任务');
    for (const st of openStandalone.slice(0, 10)) {
      lines.push(
        `- [${st.state}] ${st.id} · ${st.title}（类型: ${st.taskType ?? 'TASK'}，负责人: ${ownerNames(st.ownerIds)}，计划: ${
          st.plannedDate ?? '未知'
        }）`
      );
    }
  }

  const calDays = snapshot.workCalendar?.state === 'current'
    ? snapshot.workCalendar.days
    : (snapshot.calendar ?? []);
  if (calDays.length > 0) {
    lines.push('## 日历窗口（封网 / 发布窗口 / 节假日 / 调休）');
    for (const d of calDays.slice(0, 10)) {
      lines.push(`- ${d.date} [${d.kind}]: ${d.label}`);
    }
  }

  if (snapshot.events.length > 0) {
    const recentEvents = [...snapshot.events].sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''));
    lines.push('## 最近代码 / 构建 / 讨论动态');
    for (const ev of recentEvents.slice(0, 8)) {
      lines.push(
        `- [${ev.type}${ev.environment ? `/${ev.environment}` : ''}] ${ev.label}${
          ev.requirementId ? ` (关联 ${ev.requirementId})` : ''
        }${ev.at ? ` · ${ev.at}` : ''}`
      );
    }
  }

  if (snapshot.documents.length > 0) {
    lines.push('## 关联知识库文档');
    for (const doc of snapshot.documents.slice(0, 6)) {
      lines.push(
        `- ${doc.id} · ${doc.title} (${doc.kind} ${doc.version}${
          doc.links.length > 0 ? ` · 关联 ${doc.links.slice(0, 3).join(', ')}` : ''
        })`
      );
    }
  }

  lines.push(...formatDataQualitySection(snapshot));
  lines.push(...formatStandardsSection(standards));

  return truncateContextText(lines.join('\n'), maxChars);
}
