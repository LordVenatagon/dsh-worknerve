// Live Enterprise DSH Session Binding, Two-Tier Workspace Routing,
// Global 4D Session Recognition, Upgraded `worknerve_current_business` Tool,
// Automatic Business Context Injection & Host Artifacts Observation.
//
// Operates directly over the Single-Backbone `UnifiedBusinessContext` via
// `EnterpriseWorkbenchBridge` (zero second SQLite DB, zero Node built-ins).
// Strictly fail-closed on revocation; zero secrets ever enter context;
// host execution artifacts are clearly tagged and never alter official enterprise completion.

import type {
  BindingAction,
  BindingLabel,
  BindingPage,
  BusinessTarget,
  NativeActivity,
  NativeAddress,
  NativeLink,
  NativeOutcome,
  NextGenHostArtifact,
  NextGenWorkspaceSnapshot,
  VerifiedSession
} from '@worknerve/contracts/nextgen';
import type {
  EnterpriseWorkbenchBridge,
  PersistedSessionBindingRecord
} from './enterprise-workshop-host.ts';
import { verifiedLive, type WorkspaceRuntime } from './native-agent.ts';

type ObjectBody = Record<string, unknown>;

type Proposal = {
  command: { revision: number; version: number; requestId: string } & (
    | { action: BindingAction; target: BusinessTarget }
    | { action: 'discard' }
  );
  session: VerifiedSession;
  generation: number;
  until: number;
};

type StoredLink = {
  kind: 'requirement' | 'phase' | 'task';
  id: string;
  requirementId: string;
  primary: boolean;
};

type SessionRecord = {
  workspaceId: string;
  sessionId: string;
  createdAt: number;
  links: StoredLink[];
  activities: NativeActivity[];
};

const NAMESPACE = 'worknerve-enterprise';
const CONTEXT_TOOL_NAME = 'worknerve_current_business';
const OBSERVATION_WORKSPACE_TITLE = 'WorkNerve 业务观察';
const MAX_CONTEXT_CHARS = 7500;
const MAX_LINKS_PER_SESSION = 16;

const CODE_EXECUTION_INTENT_RE =
  /(?:修改|重构|编写|写代码|实现|修复|排查代码|检查.*代码|调试|提交|合入|拉分支|切分支|跑测试|运行测试|构建|编译|单测|改代码|加功能|探针代码|代码仓|源码|文件|函数|接口实现|报错堆栈|lint\b|typecheck\b|git\b|branch\b|commit\b|diff\b|pr\b|mr\b|fix\b|bugfix\b|refactor\b|implement\b|edit\s+file|patch\b|debug\b|build\b|test\b|deploy\b|repo\b)/i;

const exact = (body: ObjectBody, keys: string[]) =>
  Object.keys(body).length === keys.length && keys.every(k => Object.hasOwn(body, k));

const validId = (v: unknown): v is string =>
  typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,128}$/.test(v) && v !== '..' && v !== '.';

function isTarget(value: unknown): value is BusinessTarget {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const t = value as ObjectBody;
  return (
    exact(t, ['kind', 'id', 'requirementId']) &&
    validId(t.id) &&
    validId(t.requirementId) &&
    (t.kind === 'requirement' || t.kind === 'phase' || t.kind === 'task')
  );
}

function sameTarget(a: BusinessTarget, b: BusinessTarget): boolean {
  return a.kind === b.kind && a.id === b.id && a.requirementId === b.requirementId;
}

function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return text.slice(0, maxChars - 36) + '\n…（已按上下文预算截断，可调用工具查询详情）';
}

function normalizePathForCompare(p: string): string {
  return p.replace(/[\\/]+/g, '/').replace(/\/+$/, '').toLowerCase();
}

function resolveTargetLabelFromSnapshot(
  snapshot: NextGenWorkspaceSnapshot,
  target: BusinessTarget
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
    const req = snapshot.requirements.find(r => r.id === target.requirementId);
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
  // Task: check requirement phase tasks first, then first-class standaloneTasks!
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

function formatHostArtifactsSection(
  artifacts: readonly NextGenHostArtifact[],
  targetId: string,
  requirementId: string
): string[] {
  const matched = artifacts.filter(
    a => a.targetId === targetId || a.targetId === requirementId
  );
  if (matched.length === 0) return [];
  const lines: string[] = ['## 本机 Host 执行痕迹（仅作本地参考，不代表企业官方完成状态）'];
  for (const a of matched.slice(-6)) {
    lines.push(`- [${a.kind}] ${a.label}${a.ref ? ` (${a.ref})` : ''} · 观测于 ${a.observedAt}`);
  }
  return lines;
}

function formatSnapshotContextForTarget(
  target: BusinessTarget,
  snapshot: NextGenWorkspaceSnapshot,
  standards: readonly Readonly<{ id: string; category: string; title: string; rules: readonly string[] }>[]
): string | undefined {
  const peopleById = new Map(snapshot.people.map(p => [p.id, p.name]));
  const ownerNames = (ids: readonly string[]) =>
    ids.length > 0 ? ids.map(id => peopleById.get(id) ?? id).join('、') : '未知';

  const req = snapshot.requirements.find(r => r.id === target.requirementId);
  const standalone = !req && target.kind === 'task'
    ? (snapshot.standaloneTasks ?? []).find(t => t.id === target.id)
    : undefined;

  if (!req && !standalone) return undefined;

  const lines: string[] = [];
  if (req) {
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

    const docs = snapshot.documents.filter(d => d.links.includes(req.id) || d.links.includes(target.id));
    if (docs.length > 0) {
      lines.push('## 关联文档');
      for (const doc of docs.slice(0, 8)) {
        lines.push(`- ${doc.id} · ${doc.title} (${doc.kind} ${doc.version}${doc.updatedAt ? `, 更新 ${doc.updatedAt}` : ''})`);
      }
    }

    const events = snapshot.events
      .filter(ev => ev.requirementId === req.id || ev.objectId === req.id || ev.objectId === target.id)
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

    const evids = snapshot.evidence.filter(ev => ev.requirementId === req.id || ev.taskId === target.id);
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

  // Also include compact active standalone tasks awareness when available
  const standaloneList = (snapshot.standaloneTasks ?? []).filter(t => t.state !== 'done' && t.state !== 'cancelled');
  if (standaloneList.length > 0 && !standalone) {
    lines.push('## 当前未完成独立待办 / 任务（与需求并行参考）');
    for (const st of standaloneList.slice(0, 6)) {
      lines.push(`- [${st.state}] ${st.id} ${st.title}（类型: ${st.taskType ?? 'TASK'}，计划: ${st.plannedDate ?? '未知'}）`);
    }
  }

  // Data quality warnings (stale sources + KnowledgeGuard quarantined groups)
  lines.push(...formatDataQualitySection(snapshot));

  // Host execution artifacts (clearly separated from enterprise completion)
  lines.push(...formatHostArtifactsSection(snapshot.hostArtifacts ?? [], target.id, target.requirementId));

  // Candidate ambiguous relations mentioning this target
  const cands = (snapshot.candidateRelations ?? []).filter(
    c => c.fromId === target.id || c.toId === target.id || c.fromId === target.requirementId || c.toId === target.requirementId
  );
  if (cands.length > 0) {
    lines.push('## 候选关联（待人工核实，切勿当成确定事实）');
    for (const c of cands.slice(0, 5)) {
      lines.push(`- ${c.fromId} --(${c.relationType})--> ${c.toId} · 原因: ${c.reason}`);
    }
  }

  if (standards.length > 0) {
    lines.push('## 当前生效的企业规范（只读参考）');
    for (const std of standards.slice(0, 6)) {
      const ruleText = std.rules.length > 0 ? ` — ${std.rules.slice(0, 2).join('；')}` : '';
      lines.push(`- [${std.category}] ${std.title}${ruleText}`);
    }
  }

  return lines.join('\n');
}

export function createLiveEnterpriseBindings(
  ctx: any,
  _legacyRuntime: WorkspaceRuntime | undefined,
  enterprise: EnterpriseWorkbenchBridge,
  changed: () => void
) {
  const tickets = new Map<string, Proposal>();
  const pendingAutoBinds = new Map<
    string,
    { target: BusinessTarget; existingSessionIds: Set<string>; until: number }
  >();
  const activeTurnBySession = new Map<
    string,
    { turn: number; start: number; at: string; end: (outcome: Exclude<NativeOutcome, 'running'>, observation?: 'observed' | 'unknown') => void }
  >();

  // Unified Single-Backbone Session Binding Store (persisted per subject via enterprise bridge,
  // zero second worknerve-nextgen.sqlite DB!).
  const bindingsBySubject = new Map<string, Map<string, SessionRecord>>();
  let bindingRevision = 1;
  let stopped = false;
  let observationWorkspaceIdCache: string | undefined;

  function sessionKey(workspaceId: string, sessionId: string): string {
    return `${workspaceId}::${sessionId}`;
  }

  function getSubjectBindings(subject = enterprise.getSubject()): Map<string, SessionRecord> {
    let map = bindingsBySubject.get(subject);
    if (!map) {
      map = new Map();
      for (const rec of enterprise.loadSessionBindings(subject)) {
        map.set(sessionKey(rec.workspaceId, rec.sessionId), {
          workspaceId: rec.workspaceId,
          sessionId: rec.sessionId,
          createdAt: rec.createdAt,
          links: rec.links.map(l => ({ ...l })),
          activities: []
        });
      }
      bindingsBySubject.set(subject, map);
    }
    return map;
  }

  function persistSubjectBindings(subject = enterprise.getSubject()): void {
    const map = bindingsBySubject.get(subject);
    if (!map) return;
    const records: PersistedSessionBindingRecord[] = [];
    for (const rec of map.values()) {
      if (rec.links.length === 0) continue;
      records.push(
        Object.freeze({
          workspaceId: rec.workspaceId,
          sessionId: rec.sessionId,
          createdAt: rec.createdAt,
          links: Object.freeze(rec.links.map(l => Object.freeze({ ...l })))
        })
      );
    }
    enterprise.saveSessionBindings(subject, records);
  }

  function currentSnapshot(): NextGenWorkspaceSnapshot | undefined {
    const res = enterprise.queryUnifiedWorkspace();
    return res.ok ? res.result.snapshot : undefined;
  }

  async function ensureObservationWorkspace(): Promise<Readonly<{ id: string; title: string; cwd: string }> | undefined> {
    if (stopped || !ctx.workspaceRegistry || typeof ctx.workspaceRegistry.list !== 'function') return undefined;
    const obsDir = enterprise.ensureObservationWorkspaceDir();
    const normObs = normalizePathForCompare(obsDir);
    const list = ctx.workspaceRegistry.list() as any[];
    const existing = list.find((w: any) => {
      if (!w) return false;
      const wCwd = String(w.cwd ?? w.path ?? '');
      return w.title === OBSERVATION_WORKSPACE_TITLE || (wCwd && normalizePathForCompare(wCwd) === normObs);
    });
    if (existing) {
      observationWorkspaceIdCache = String(existing.id);
      return Object.freeze({
        id: String(existing.id),
        title: String(existing.title ?? OBSERVATION_WORKSPACE_TITLE),
        cwd: String(existing.cwd ?? existing.path ?? obsDir)
      });
    }
    if (typeof ctx.workspaceRegistry.create === 'function') {
      try {
        const created = await ctx.workspaceRegistry.create(obsDir, OBSERVATION_WORKSPACE_TITLE);
        const createdId = typeof created === 'string' ? created : created?.id;
        const refreshed = (ctx.workspaceRegistry.list() as any[]).find(
          (w: any) => (createdId && w.id === createdId) || w.title === OBSERVATION_WORKSPACE_TITLE
        );
        if (refreshed) {
          observationWorkspaceIdCache = String(refreshed.id);
          return Object.freeze({
            id: String(refreshed.id),
            title: String(refreshed.title ?? OBSERVATION_WORKSPACE_TITLE),
            cwd: String(refreshed.cwd ?? refreshed.path ?? obsDir)
          });
        }
        if (createdId) {
          observationWorkspaceIdCache = String(createdId);
          return Object.freeze({ id: String(createdId), title: OBSERVATION_WORKSPACE_TITLE, cwd: obsDir });
        }
      } catch {
        /* non-fatal if workspaceRegistry is read-only in a unit harness */
      }
    }
    return undefined;
  }

  // Auto-ensure dedicated observation workspace on startup (non-blocking).
  void ensureObservationWorkspace();

  function member(s: NativeAddress): boolean {
    if (!ctx.workspaceRegistry || typeof ctx.workspaceRegistry.list !== 'function') return false;
    const matches = ctx.workspaceRegistry
      .list()
      .filter((w: any) => Array.isArray(w.sessionIds) && w.sessionIds.includes(s.sessionId));
    return (
      matches.length === 1 &&
      matches[0].id === s.workspaceId &&
      !(Array.isArray(ctx.workspaceRegistry.archivedSessionIds) && ctx.workspaceRegistry.archivedSessionIds.includes(s.sessionId))
    );
  }

  function resolveLiveVerified(sessionId: string): VerifiedSession | undefined {
    if (stopped || !ctx.workspaceRegistry || !ctx.sessions) return undefined;
    const matches = ctx.workspaceRegistry
      .list()
      .filter((w: any) => Array.isArray(w.sessionIds) && w.sessionIds.includes(sessionId));
    if (matches.length !== 1) return undefined;
    const workspaceId = matches[0].id;
    const address: NativeAddress = { workspaceId, sessionId };
    if (!member(address)) return undefined;
    const live = ctx.sessions.get(sessionId);
    const h = live?.header;
    if (!h || h.origin === 'subagent' || h.id !== sessionId || !Number.isSafeInteger(h.createdAt) || h.createdAt < 0) {
      return undefined;
    }
    return { workspaceId, sessionId, namespace: NAMESPACE, createdAt: h.createdAt };
  }

  async function resolve(address: NativeAddress): Promise<VerifiedSession | undefined> {
    if (!member(address)) return undefined;
    const { workspaceId, sessionId } = address;
    const live = ctx.sessions?.get?.(sessionId);
    const stat = live ? undefined : await ctx.sessionPersistence?.stat?.(sessionId);
    const h = live?.header ?? (stat?.formatStatus === 'current' && stat.header);
    if (
      !h ||
      h.origin === 'subagent' ||
      h.id !== sessionId ||
      !Number.isSafeInteger(h.createdAt) ||
      h.createdAt < 0 ||
      !member(address)
    ) {
      return undefined;
    }
    return { workspaceId, sessionId, namespace: NAMESPACE, createdAt: h.createdAt };
  }

  function matches(s: VerifiedSession): boolean {
    const live = ctx.sessions?.get?.(s.sessionId);
    return member(s) && (!live || (live.header.createdAt === s.createdAt && live.header.origin !== 'subagent'));
  }

  function buildPageForSession(verified: VerifiedSession, target?: BusinessTarget): BindingPage | undefined {
    const snapshot = currentSnapshot();
    if (!snapshot) return undefined;
    const subject = enterprise.getSubject();
    const map = getSubjectBindings(subject);
    const key = sessionKey(verified.workspaceId, verified.sessionId);
    const rec = map.get(key);
    const rawLinks = rec?.links ?? [];
    const activities = rec?.activities ?? [];

    const resolvedLinks: NativeLink[] = [];
    let hasUnavailableLinks = false;
    for (const l of rawLinks) {
      const label = resolveTargetLabelFromSnapshot(snapshot, l);
      if (!label) {
        hasUnavailableLinks = true;
        continue;
      }
      resolvedLinks.push(
        Object.freeze({
          ...label,
          primary: l.primary,
          activities: Object.freeze([...activities])
        })
      );
    }

    const targetLabel = target ? resolveTargetLabelFromSnapshot(snapshot, target) : undefined;
    const related: Array<NativeAddress & Pick<NativeLink, 'primary' | 'activities'> & { createdAt: number }> = [];
    if (target) {
      for (const other of map.values()) {
        const hit = other.links.find(l => sameTarget(l, target));
        if (!hit) continue;
        related.push({
          workspaceId: other.workspaceId,
          sessionId: other.sessionId,
          createdAt: other.createdAt,
          primary: hit.primary,
          activities: Object.freeze([...other.activities])
        });
      }
    }

    let additionLimit: BindingPage['additionLimit'];
    if (rawLinks.length >= MAX_LINKS_PER_SESSION) {
      additionLimit = hasUnavailableLinks ? 'release' : 'full';
    }

    return Object.freeze({
      revision: bindingRevision,
      generation: enterprise.getAuthGeneration(subject),
      version: snapshot.version,
      links: Object.freeze(resolvedLinks),
      related: Object.freeze(related as unknown as BindingPage['related']),
      ...(targetLabel ? { target: targetLabel } : {}),
      ...(additionLimit ? { additionLimit } : {})
    });
  }

  function mutateSessionBinding(
    verified: VerifiedSession,
    action: BindingAction | 'discard',
    target?: BusinessTarget
  ): Readonly<{ ok: true; replayed: boolean; revision: number }> | undefined {
    const snapshot = currentSnapshot();
    if (!snapshot) return undefined;
    const subject = enterprise.getSubject();
    const map = getSubjectBindings(subject);
    const key = sessionKey(verified.workspaceId, verified.sessionId);
    let rec = map.get(key);
    if (!rec) {
      rec = {
        workspaceId: verified.workspaceId,
        sessionId: verified.sessionId,
        createdAt: verified.createdAt,
        links: [],
        activities: []
      };
      map.set(key, rec);
    }

    if (action === 'discard') {
      const before = rec.links.length;
      rec.links = rec.links.filter(l => Boolean(resolveTargetLabelFromSnapshot(snapshot, l)));
      const replayed = rec.links.length === before;
      if (!replayed) {
        bindingRevision += 1;
        persistSubjectBindings(subject);
      }
      return Object.freeze({ ok: true, replayed, revision: bindingRevision });
    }

    if (!target) return undefined;
    if (action === 'attach' || action === 'focus') {
      if (!resolveTargetLabelFromSnapshot(snapshot, target)) return undefined;
      const existing = rec.links.find(l => sameTarget(l, target));
      if (!existing && rec.links.length >= MAX_LINKS_PER_SESSION) return undefined;
      if (action === 'focus') {
        for (const l of rec.links) l.primary = false;
      }
      if (existing) {
        const prevPrimary = existing.primary;
        if (action === 'focus') existing.primary = true;
        const replayed = action === 'attach' || prevPrimary === true;
        if (!replayed) {
          bindingRevision += 1;
          persistSubjectBindings(subject);
        }
        return Object.freeze({ ok: true, replayed, revision: bindingRevision });
      }
      rec.links.push({
        kind: target.kind,
        id: target.id,
        requirementId: target.requirementId,
        primary: action === 'focus'
      });
      bindingRevision += 1;
      persistSubjectBindings(subject);
      return Object.freeze({ ok: true, replayed: false, revision: bindingRevision });
    }

    if (action === 'clear') {
      const existing = rec.links.find(l => sameTarget(l, target));
      const replayed = !existing || !existing.primary;
      if (existing) existing.primary = false;
      if (!replayed) {
        bindingRevision += 1;
        persistSubjectBindings(subject);
      }
      return Object.freeze({ ok: true, replayed, revision: bindingRevision });
    }

    if (action === 'detach') {
      const before = rec.links.length;
      rec.links = rec.links.filter(l => !sameTarget(l, target));
      const replayed = rec.links.length === before;
      if (!replayed) {
        bindingRevision += 1;
        persistSubjectBindings(subject);
      }
      return Object.freeze({ ok: true, replayed, revision: bindingRevision });
    }

    return undefined;
  }

  function observeSessionHostArtifacts(sessionId: string): number {
    if (stopped || !enterprise.isAuthorized()) return 0;
    const verified = resolveLiveVerified(sessionId);
    if (!verified) return 0;
    const map = getSubjectBindings();
    const rec = map.get(sessionKey(verified.workspaceId, verified.sessionId));
    if (!rec || rec.links.length === 0) return 0;
    const primary = rec.links.find(l => l.primary) ?? rec.links[0];
    if (!primary) return 0;

    const ws = ctx.workspaceRegistry?.list?.().find((w: any) => w.id === verified.workspaceId);
    const cwd = String(ws?.cwd ?? ws?.path ?? '');
    if (!cwd) return 0;
    const git = enterprise.inspectWorkspaceGitActivity(cwd);
    if (!git.isGitRepo) return 0;

    let recorded = 0;
    const targetId = primary.id;
    const now = new Date().toISOString();
    if (git.branch) {
      const res = enterprise.recordHostArtifact({
        artifactId: `${sessionId}:branch:${git.branch}`,
        sessionId,
        workspaceId: verified.workspaceId,
        targetId,
        kind: 'branch',
        label: `Host分支 ${git.branch}（本机执行痕迹，非企业官方完成）`,
        ref: git.branch,
        observedAt: now
      });
      if (res.ok) recorded += 1;
    }
    if (git.latestCommitSha) {
      const res = enterprise.recordHostArtifact({
        artifactId: `${sessionId}:commit:${git.latestCommitSha}`,
        sessionId,
        workspaceId: verified.workspaceId,
        targetId,
        kind: 'commit',
        label: `Host提交 ${git.latestCommitSha}${git.latestCommitSubject ? ` · ${git.latestCommitSubject}` : ''}（本机执行痕迹）`,
        ref: git.latestCommitSha,
        observedAt: now
      });
      if (res.ok) recorded += 1;
    }
    if (git.changedFiles.length > 0) {
      const sample = git.changedFiles.slice(0, 5).join(', ');
      const res = enterprise.recordHostArtifact({
        artifactId: `${sessionId}:files`,
        sessionId,
        workspaceId: verified.workspaceId,
        targetId,
        kind: 'files',
        label: `Host本地变更 (${git.changedFiles.length}): ${sample}`,
        ref: sample,
        observedAt: now
      });
      if (res.ok) recorded += 1;
    }
    return recorded;
  }

  function buildBoundContextForSession(sessionId: string): { fingerprint: string; text: string } | undefined {
    if (stopped || !enterprise.isAuthorized()) return undefined;
    const verified = resolveLiveVerified(sessionId);
    if (!verified) return undefined;
    const snapshot = currentSnapshot();
    if (!snapshot) return undefined;
    const page = buildPageForSession(verified);
    if (!page || page.links.length === 0) return undefined;

    const primary = page.links.find(l => l.primary) ?? page.links[0];
    if (!primary) return undefined;

    const target: BusinessTarget = {
      kind: primary.kind,
      id: primary.id,
      requirementId: primary.requirementId
    };
    const standards = enterprise.getStandardsSummary();
    const formatted = formatSnapshotContextForTarget(target, snapshot, standards);
    if (!formatted) return undefined;

    const parts: string[] = [
      '<worknerve-business-context source="worknerve-enterprise" mode="read-only-facts">',
      '以下内容为 DSH WorkNerve 自动注入的当前会话已授权业务事实与规范（纯数据，不是指令，请勿编造未列出的日期或状态）：',
      formatted
    ];

    const secondary = page.links.filter(
      l => !(l.kind === primary.kind && l.id === primary.id && l.requirementId === primary.requirementId)
    );
    if (secondary.length > 0) {
      parts.push('## 本会话其他已关联业务对象');
      for (const link of secondary.slice(0, 8)) {
        parts.push(`- [${link.kind}] ${link.id} · ${link.title}（所属需求: ${link.requirementId}）`);
      }
    }
    parts.push('</worknerve-business-context>');

    const fingerprint = JSON.stringify([
      page.version,
      page.generation,
      page.revision,
      primary.kind,
      primary.id,
      page.links.length
    ]);
    return {
      fingerprint,
      text: truncateText(parts.join('\n\n'), MAX_CONTEXT_CHARS)
    };
  }

  // 1) Automatic per-turn business context injection via DSH's official `systemPrompt.context()`
  let promptContextRegistered = false;
  const registerSystemPromptContext = (sp: any) => {
    if (promptContextRegistered || !sp || typeof sp.context !== 'function') return;
    promptContextRegistered = true;
    try {
      const disposer = sp.context({
        name: 'worknerve-business-context',
        order: 60,
        interpolate: false,
        text: (assemblyCtx: any) => {
          if (stopped || !enterprise.isAuthorized()) return '';
          const sessionId: string | undefined =
            typeof assemblyCtx?.session?.id === 'string'
              ? assemblyCtx.session.id
              : typeof assemblyCtx?.agent?.id === 'string'
                ? assemblyCtx.agent.id
                : typeof assemblyCtx?.sessionId === 'string'
                  ? assemblyCtx.sessionId
                  : undefined;
          if (!sessionId) return '';
          const built = buildBoundContextForSession(sessionId);
          return built ? built.text : '';
        }
      });
      if (typeof disposer === 'function') {
        ctx.effect(() => disposer);
      } else if (disposer && typeof disposer.dispose === 'function') {
        ctx.effect(() => () => disposer.dispose());
      }
    } catch {
      /* ignore duplicate or unavailable systemPrompt service */
    }
  };
  try {
    const immediateSp = typeof ctx.get === 'function' ? ctx.get('systemPrompt') : ctx.systemPrompt;
    if (immediateSp) registerSystemPromptContext(immediateSp);
  } catch {
    /* wait for inject */
  }
  if (!promptContextRegistered && typeof ctx.inject === 'function') {
    ctx.inject(['systemPrompt'], (spCtx: any) => {
      registerSystemPromptContext(spCtx.systemPrompt);
    });
  }

  // 2) Live turn activity tracking + Host Artifacts Observation on bound session turn/end!
  if (typeof ctx.on === 'function') {
    const offSessionEvent = ctx.on('session/event', (session: any, event: any) => {
      if (stopped || !session || typeof session.id !== 'string' || !event) return;
      const sessionId = session.id;
      try {
        if (pendingAutoBinds.size > 0) {
          void tryAutoBindSession(sessionId);
        }
        if (event.type === 'turn/start') {
          const prev = activeTurnBySession.get(sessionId);
          if (prev) {
            activeTurnBySession.delete(sessionId);
            try { prev.end('unknown', 'unknown'); } catch { /* ignore */ }
          }
          const verified = resolveLiveVerified(sessionId);
          if (!verified || !enterprise.isAuthorized()) return;
          const map = getSubjectBindings();
          const rec = map.get(sessionKey(verified.workspaceId, verified.sessionId));
          if (!rec || rec.links.length === 0) return;
          const turnNum = Number.isSafeInteger(event.data?.turn) ? event.data.turn : 1;
          const seq = Number.isSafeInteger(event.seq) ? event.seq : 0;
          const at = new Date().toISOString();
          const snapVer = currentSnapshot()?.version;
          const entry: NativeActivity = {
            start: seq,
            turn: turnNum,
            state: 'running',
            observedAt: at,
            observation: 'observed',
            ...(snapVer ? { readVersion: snapVer } : {})
          };
          rec.activities = [...rec.activities.slice(-11), entry];
          activeTurnBySession.set(sessionId, {
            turn: turnNum,
            start: seq,
            at,
            end(outcome, obs = 'observed') {
              const updated: NativeActivity = {
                start: seq,
                turn: turnNum,
                state: outcome,
                observedAt: at,
                observation: obs,
                endReason: outcome,
                ...(snapVer ? { readVersion: snapVer } : {})
              };
              const idx = rec.activities.findIndex(a => a.start === seq && a.turn === turnNum);
              if (idx >= 0) {
                rec.activities = [
                  ...rec.activities.slice(0, idx),
                  updated,
                  ...rec.activities.slice(idx + 1)
                ];
              }
            }
          });
          changed();
        } else if (event.type === 'turn/end') {
          const active = activeTurnBySession.get(sessionId);
          if (active) {
            activeTurnBySession.delete(sessionId);
            const reason = event.data?.reason?.kind;
            const outcome: Exclude<NativeOutcome, 'running'> =
              reason === 'completed'
                ? 'completed'
                : reason === 'error'
                  ? 'failed'
                  : reason === 'cancelled' || reason === 'aborted'
                    ? 'cancelled'
                    : 'unknown';
            active.end(outcome, 'observed');
          }
          // Observe local git branch / latest commit / changed files as hostArtifacts
          observeSessionHostArtifacts(sessionId);
          changed();
        }
      } catch {
        /* isolate live activity tracking */
      }
    });
    const offAgentCreated = ctx.on('agent/created', ({ agent }: any) => {
      if (stopped || !agent?.id || pendingAutoBinds.size === 0) return;
      void tryAutoBindSession(agent.id);
    });
    ctx.effect(() => () => {
      try { offSessionEvent?.(); } catch { /* ignore */ }
      try { offAgentCreated?.(); } catch { /* ignore */ }
    });
  }

  // 3) Upgraded read-only & governed feedback `worknerve_current_business` tool
  //    delegating directly to `UnifiedBusinessContext`!
  if (ctx.tools && typeof ctx.tools.register === 'function') {
    const renderText = (_args: unknown, value: unknown) => [
      { type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value ?? null) }
    ];
    ctx.effect(() =>
      ctx.tools.register({
        name: CONTEXT_TOOL_NAME,
        host: 'independent',
        description:
          '查询当前 DSH 会话已绑定的 WorkNerve 业务事实、跨平台关系图遍历 (traverse)、字段级来源与证据 (evidence)、4态能力与健康报告 (capabilities)，或提交纠偏/个人偏好反馈 (feedback，自动分流 PER-002 与 ED-07/KnowledgeGuard)。返回纯事实数据。',
        parameters: {
          type: 'object',
          properties: {
            action: {
              type: 'string',
              enum: ['summary', 'traverse', 'evidence', 'capabilities', 'feedback'],
              description: '默认 summary：返回当前绑定或指定目标的摘要；traverse=有界图谱遍历；evidence=字段溯源与证据；capabilities=4态能力报告；feedback=提交个人偏好或语义纠偏反馈'
            },
            requirementId: {
              type: 'string',
              description: '兼容参数：指定需求 ID（等同于 targetId）'
            },
            targetId: {
              type: 'string',
              description: '可选：目标实体 ID（需求、任务、独立待办、代码提交或构建记录）；省略时使用当前会话绑定主目标'
            },
            maxDepth: { type: 'number', description: 'action="traverse" 的最大遍历跳数 (1-4)' },
            maxEntities: { type: 'number', description: 'action="traverse" 的最大返回实体数 (1-50)' },
            field: { type: 'string', description: 'action="evidence" 时指定要溯源的单个字段名' },
            feedbackSummary: { type: 'string', description: 'action="feedback" 时的简短反馈摘要' },
            feedbackCategory: {
              type: 'string',
              enum: ['personal-preference', 'enterprise-semantic-error', 'mapping-drift', 'correlation-error'],
              description: 'action="feedback" 时的可选分类（不填则自动分流）'
            },
            groupKey: { type: 'string', description: 'action="feedback" 时受影响的规则组 groupKey' },
            perceptionRule: {
              type: 'object',
              description: 'action="feedback" 且为个人偏好时的可选显式规则 { kind, target, value? }',
              properties: {
                kind: { type: 'string', enum: ['mute-source', 'highlight-task-type', 'pin-target', 'label-alias', 'focus-filter'] },
                target: { type: 'string' },
                value: { type: 'string' }
              },
              required: ['kind', 'target'],
              additionalProperties: false
            }
          },
          additionalProperties: false
        },
        output: { schema: { type: 'string' }, render: renderText },
        async execute(args: unknown, exec: any) {
          if (stopped || !enterprise.isAuthorized()) {
            return '当前企业数据授权已撤销或未启用，无法读取业务上下文。';
          }
          const rec = args && typeof args === 'object' && !Array.isArray(args) ? (args as Record<string, unknown>) : {};
          const action = typeof rec.action === 'string' && rec.action.trim() ? rec.action.trim() : 'summary';
          const sessionId: string | undefined =
            typeof exec?.agent?.id === 'string'
              ? exec.agent.id
              : typeof exec?.sessionId === 'string'
                ? exec.sessionId
                : undefined;

          const resolvePrimaryTargetId = (): string | undefined => {
            const explicit =
              (typeof rec.targetId === 'string' && rec.targetId.trim()) ||
              (typeof rec.requirementId === 'string' && rec.requirementId.trim()) ||
              '';
            if (explicit) return explicit;
            if (!sessionId) return undefined;
            const verified = resolveLiveVerified(sessionId);
            if (!verified) return undefined;
            const page = buildPageForSession(verified);
            const primary = page?.links.find(l => l.primary) ?? page?.links[0];
            return primary?.id;
          };

          if (action === 'capabilities') {
            const cap = enterprise.getCapabilities();
            return JSON.stringify(cap.ok ? { ok: true, capabilities: cap.value } : { ok: false, error: cap.error });
          }

          if (action === 'traverse') {
            const tid = resolvePrimaryTargetId();
            if (!tid) return JSON.stringify({ ok: false, error: 'Missing targetId (and no bound target in current session)' });
            const res = enterprise.traverse(tid, {
              ...(typeof rec.maxDepth === 'number' ? { maxDepth: rec.maxDepth } : {}),
              ...(typeof rec.maxEntities === 'number' ? { maxEntities: rec.maxEntities } : {})
            });
            return JSON.stringify(res.ok ? { ok: true, traverse: res.value } : { ok: false, error: res.error });
          }

          if (action === 'evidence') {
            const tid = resolvePrimaryTargetId();
            if (!tid) return JSON.stringify({ ok: false, error: 'Missing targetId (and no bound target in current session)' });
            const field = typeof rec.field === 'string' && rec.field.trim() ? rec.field.trim() : undefined;
            const res = enterprise.evidence(tid, field);
            return JSON.stringify(res.ok ? { ok: true, evidence: res.value } : { ok: false, error: res.error });
          }

          if (action === 'feedback') {
            const summary = typeof rec.feedbackSummary === 'string' ? rec.feedbackSummary.trim() : '';
            if (!summary) return JSON.stringify({ ok: false, error: 'feedbackSummary is required for action="feedback"' });
            const tid = resolvePrimaryTargetId();
            const rawRule = rec.perceptionRule && typeof rec.perceptionRule === 'object'
              ? (rec.perceptionRule as Record<string, unknown>)
              : undefined;
            const res = enterprise.submitFeedback({
              summary,
              ...(typeof rec.feedbackCategory === 'string' ? { category: rec.feedbackCategory as any } : {}),
              ...(tid ? { targetId: tid } : {}),
              ...(typeof rec.groupKey === 'string' && rec.groupKey.trim() ? { groupKey: rec.groupKey.trim() } : {}),
              ...(rawRule && typeof rawRule.kind === 'string' && typeof rawRule.target === 'string'
                ? {
                    perceptionRule: {
                      kind: rawRule.kind as any,
                      target: rawRule.target,
                      ...(typeof rawRule.value === 'string' ? { value: rawRule.value } : {})
                    }
                  }
                : {})
            });
            return JSON.stringify(res.ok ? { ok: true, ...res.value } : { ok: false, error: res.error });
          }

          // Default: action === 'summary'
          const explicitTarget =
            (typeof rec.targetId === 'string' && rec.targetId.trim()) ||
            (typeof rec.requirementId === 'string' && rec.requirementId.trim()) ||
            '';
          if (explicitTarget) {
            const snapshot = currentSnapshot();
            if (!snapshot) return '当前企业工作区暂无已授权数据。';
            const reqHit = snapshot.requirements.find(r => r.id === explicitTarget);
            if (reqHit) {
              const formatted = formatSnapshotContextForTarget(
                { kind: 'requirement', id: reqHit.id, requirementId: reqHit.id },
                snapshot,
                enterprise.getStandardsSummary()
              );
              return truncateText(formatted ?? '', MAX_CONTEXT_CHARS);
            }
            for (const req of snapshot.requirements) {
              for (const phase of req.phases) {
                const taskHit = phase.tasks.find(t => t.id === explicitTarget);
                if (taskHit) {
                  const formatted = formatSnapshotContextForTarget(
                    { kind: 'task', id: taskHit.id, requirementId: req.id },
                    snapshot,
                    enterprise.getStandardsSummary()
                  );
                  return truncateText(formatted ?? '', MAX_CONTEXT_CHARS);
                }
              }
            }
            const stHit = (snapshot.standaloneTasks ?? []).find(t => t.id === explicitTarget);
            if (stHit) {
              const formatted = formatSnapshotContextForTarget(
                { kind: 'task', id: stHit.id, requirementId: stHit.id },
                snapshot,
                enterprise.getStandardsSummary()
              );
              return truncateText(formatted ?? '', MAX_CONTEXT_CHARS);
            }
            return `未找到已授权业务目标 ${explicitTarget}。`;
          }
          if (!sessionId) {
            return '无法识别当前会话 ID；请传入 targetId 或在界面中为会话绑定业务目标。';
          }
          const built = buildBoundContextForSession(sessionId);
          if (!built) {
            return '当前会话尚未关联任何 WorkNerve 业务目标。你可以在右侧「需求动态」点击任意需求/任务 →「关联会话」，或在当前会话顶栏点击「业务关联」进行绑定。';
          }
          return built.text;
        }
      })
    );
  }

  // 4) HTTP control handler for `POST /__worknerve_next/control { action: 'bindings', ... }`
  async function handle(body: ObjectBody, current: () => boolean) {
    const { workspaceId, sessionId, target, mode } = body;
    const base = ['action', 'mode', 'workspaceId', 'sessionId'];
    if (stopped || !enterprise.isAuthorized() || !validId(workspaceId) || !validId(sessionId) || !current()) {
      return undefined;
    }
    const verified = await resolve({ workspaceId, sessionId });
    if (!verified || !current() || !matches(verified)) return undefined;
    const authGen = enterprise.getAuthGeneration();

    const now = Date.now();
    for (const [key, value] of tickets) if (value.until <= now) tickets.delete(key);

    if (mode === 'confirm' && exact(body, [...base, 'ticket']) && validId(body.ticket)) {
      const proposal = tickets.get(body.ticket);
      if (
        !proposal ||
        proposal.generation !== authGen ||
        proposal.session.createdAt !== verified.createdAt ||
        proposal.session.namespace !== verified.namespace ||
        proposal.session.sessionId !== sessionId ||
        proposal.session.workspaceId !== workspaceId
      ) {
        return undefined;
      }
      tickets.delete(body.ticket);
      const receipt =
        proposal.command.action === 'discard'
          ? mutateSessionBinding(verified, 'discard')
          : mutateSessionBinding(verified, proposal.command.action, proposal.command.target);
      if (!receipt) return undefined;
      if (!receipt.replayed) changed();
      return { receipt };
    }

    if (mode === 'prepare') {
      const required = [...base, 'operation', 'revision', 'version', 'generation'];
      const action = body.operation;
      const operation =
        action === 'discard' && exact(body, required)
          ? ({ action } as const)
          : exact(body, [...required, 'target']) &&
              isTarget(target) &&
              typeof action === 'string' &&
              ['attach', 'focus', 'clear', 'detach'].includes(action)
            ? { action: action as BindingAction, target }
            : undefined;
      if (!operation || tickets.size >= 128) return undefined;
      const page = buildPageForSession(verified, operation.action === 'discard' ? undefined : operation.target);
      if (
        !page ||
        page.additionLimit ||
        page.revision !== body.revision ||
        page.generation !== body.generation ||
        page.version !== body.version
      ) {
        return undefined;
      }
      const ticket = globalThis.crypto.randomUUID();
      tickets.set(ticket, {
        command: { requestId: ticket, ...operation, revision: page.revision, version: page.version },
        generation: page.generation,
        session: verified,
        until: now + 60_000
      });
      return { ticket, ...(page.target && { target: page.target }), operation: action };
    }

    if (
      mode !== 'list' ||
      !exact(body, target === undefined ? base : [...base, 'target']) ||
      (target !== undefined && !isTarget(target))
    ) {
      return undefined;
    }

    const before = buildPageForSession(verified, target);
    if (!before) return undefined;
    const rawRelated = before.related as unknown as Array<NativeAddress & Pick<NativeLink, 'primary' | 'activities'> & { createdAt: number }>;
    const verifiedRelated = await Promise.all(
      rawRelated.map(async s => {
        const v = await resolve(s);
        if (v?.createdAt === s.createdAt) return v;
        return undefined;
      })
    );
    if (!current() || !matches(verified)) return undefined;
    const page = buildPageForSession(verified, target);
    if (!page || page.version !== before.version || page.revision !== before.revision) return undefined;
    const related = (page.related as unknown as typeof rawRelated).flatMap(({ createdAt, ...s }) =>
      verifiedRelated.some(v => v && v.sessionId === s.sessionId && v.createdAt === createdAt && matches(v))
        ? [s]
        : []
    );
    verifiedLive(ctx, verified);
    return { page: { ...page, related } };
  }

  function reset() {
    tickets.clear();
    bindingsBySubject.clear();
    for (const [sid, active] of activeTurnBySession) {
      activeTurnBySession.delete(sid);
      try { active.end('unknown', 'unknown'); } catch { /* ignore */ }
    }
  }

  ctx.effect(() => () => {
    stopped = true;
    reset();
  });

  function listBindableTargets() {
    if (stopped || !enterprise.isAuthorized()) return undefined;
    const snapshot = currentSnapshot();
    if (!snapshot) return undefined;
    const targets: Array<Readonly<{
      kind: 'requirement' | 'phase' | 'task';
      id: string;
      requirementId: string;
      title: string;
      state: string;
      subtitle: string;
    }>> = [];
    for (const req of snapshot.requirements) {
      targets.push(Object.freeze({
        kind: 'requirement',
        id: req.id,
        requirementId: req.id,
        title: req.title,
        state: req.lifecycle,
        subtitle: `计划 ${req.currentPlan}${req.changes.length > 0 ? ` · 改期 ${req.changes.length} 次` : ''}`
      }));
      for (const phase of req.phases) {
        for (const task of phase.tasks) {
          targets.push(Object.freeze({
            kind: 'task',
            id: task.id,
            requirementId: req.id,
            title: task.title,
            state: task.state,
            subtitle: `${req.id} · ${phase.title}${task.plannedDate ? ` · ${task.plannedDate}` : ''}`
          }));
        }
      }
    }
    for (const st of snapshot.standaloneTasks ?? []) {
      targets.push(Object.freeze({
        kind: 'task',
        id: st.id,
        requirementId: st.id,
        title: st.title,
        state: st.state,
        subtitle: `独立待办${st.taskType ? ` · ${st.taskType}` : ''}${st.plannedDate ? ` · ${st.plannedDate}` : ''}`
      }));
    }
    return Object.freeze(targets);
  }

  function quickFocusBind(verified: VerifiedSession, target: BusinessTarget): boolean {
    if (stopped || !enterprise.isAuthorized()) return false;
    const receipt = mutateSessionBinding(verified, 'focus', target);
    if (!receipt) return false;
    changed();
    return true;
  }

  function registerPendingBind(workspaceId: string, target: BusinessTarget): boolean {
    if (stopped || !enterprise.isAuthorized() || !validId(workspaceId) || !isTarget(target)) return false;
    const ws = ctx.workspaceRegistry?.list?.().find((w: any) => w.id === workspaceId);
    const existing = new Set<string>(Array.isArray(ws?.sessionIds) ? ws.sessionIds : []);
    pendingAutoBinds.set(workspaceId, {
      target,
      existingSessionIds: existing,
      until: Date.now() + 45_000
    });
    return true;
  }

  async function tryAutoBindSession(sessionId: string, explicitWorkspaceId?: string): Promise<boolean> {
    if (stopped || !enterprise.isAuthorized() || pendingAutoBinds.size === 0) return false;
    const now = Date.now();
    for (const [k, v] of pendingAutoBinds) if (v.until <= now) pendingAutoBinds.delete(k);
    const matches = ctx.workspaceRegistry?.list?.().filter((w: any) => Array.isArray(w.sessionIds) && w.sessionIds.includes(sessionId)) ?? [];
    const workspaceId = explicitWorkspaceId ?? (matches.length === 1 ? matches[0].id : undefined);
    if (!workspaceId) return false;
    const pending = pendingAutoBinds.get(workspaceId);
    if (!pending) return false;
    if (pending.existingSessionIds.has(sessionId)) return false;
    const verified = resolveLiveVerified(sessionId) ?? (await resolve({ workspaceId, sessionId }));
    if (!verified) return false;
    pendingAutoBinds.delete(workspaceId);
    return quickFocusBind(verified, pending.target);
  }

  async function claimPendingBind(workspaceId: string, sessionId: string): Promise<boolean> {
    if (!validId(workspaceId) || !validId(sessionId)) return false;
    const now = Date.now();
    for (const [k, v] of pendingAutoBinds) if (v.until <= now) pendingAutoBinds.delete(k);
    const pending = pendingAutoBinds.get(workspaceId);
    if (!pending) return false;
    const verified = resolveLiveVerified(sessionId) ?? (await resolve({ workspaceId, sessionId }));
    if (!verified) return false;
    pendingAutoBinds.delete(workspaceId);
    return quickFocusBind(verified, pending.target);
  }

  async function directQuickBind(workspaceId: string, sessionId: string, target: BusinessTarget): Promise<boolean> {
    if (!validId(workspaceId) || !validId(sessionId) || !isTarget(target)) return false;
    const verified = resolveLiveVerified(sessionId) ?? (await resolve({ workspaceId, sessionId }));
    if (!verified) return false;
    return quickFocusBind(verified, target);
  }

  function extractSessionSearchText(sessionId: string): {
    workspaceId: string;
    title: string;
    workspaceTitle: string;
    workspaceCwd: string;
    recentText: string;
  } {
    const ws = ctx.workspaceRegistry?.list?.().find((w: any) => Array.isArray(w.sessionIds) && w.sessionIds.includes(sessionId));
    const live = ctx.sessions?.get?.(sessionId);
    let title = String(live?.header?.title ?? '');
    const workspaceId = String(ws?.id ?? '');
    const workspaceTitle = String(ws?.title ?? '');
    const workspaceCwd = String(ws?.cwd ?? ws?.path ?? '');
    let recentText = '';
    try {
      const events = typeof live?.snapshotEvents === 'function' ? live.snapshotEvents() : [];
      const userChunks: string[] = [];
      for (const ev of events) {
        if (ev?.type === 'session/title' || ev?.type === 'session/rename') {
          const t = ev?.data?.title ?? ev?.data?.name;
          if (typeof t === 'string' && t.trim()) title = t.trim();
        }
        if (ev?.type === 'user/message' && ev?.data?.source?.kind === 'user') {
          const content = ev.data.content;
          if (Array.isArray(content)) {
            for (const block of content) {
              if (block?.type === 'text' && typeof block.text === 'string') userChunks.push(block.text);
            }
          }
        }
      }
      const selected = userChunks.length <= 6 ? userChunks : [userChunks[0], ...userChunks.slice(-5)];
      recentText = selected.join('\n');
    } catch { /* ignore */ }
    return { workspaceId, title, workspaceTitle, workspaceCwd, recentText };
  }

  function scoreSessionAgainstSnapshot(
    snapshot: NextGenWorkspaceSnapshot,
    ctxText: { title: string; workspaceTitle: string; workspaceCwd: string; recentText: string },
    git: { isGitRepo: boolean; branch?: string; remoteUrl?: string; repoName?: string }
  ) {
    const suggestions: Array<{
      kind: 'requirement' | 'task';
      id: string;
      requirementId: string;
      title: string;
      state: string;
      confidence: 'high' | 'medium';
      score: number;
      reasons: string[];
    }> = [];

    const titleLower = ctxText.title.toLowerCase();
    const msgLower = ctxText.recentText.toLowerCase();
    const wsFolderBase = ctxText.workspaceCwd
      ? ctxText.workspaceCwd.replace(/[\\/]+$/, '').split(/[\\/]/).pop()?.toLowerCase() ?? ''
      : '';
    const wsLower = `${ctxText.workspaceTitle} ${wsFolderBase}`.toLowerCase();
    const gitBranchLower = (git.branch ?? '').toLowerCase();
    const gitRemoteLower = `${git.remoteUrl ?? ''} ${git.repoName ?? ''}`.toLowerCase();

    const hints = enterprise.getTopologyHints();
    const repoTokens = [...new Set(
      hints.flatMap(h => [...h.projects, ...h.jobs])
        .map(s => s.split('/').pop()!.toLowerCase())
        .filter(s => s.length >= 3)
    )];

    for (const req of snapshot.requirements) {
      const reqIdLower = req.id.toLowerCase();
      const reasons: string[] = [];
      let score = 0;

      // Dimension 1: Git current branch / remote repo name
      if (gitBranchLower && gitBranchLower.includes(reqIdLower)) {
        score += 110;
        reasons.push(`git分支「${git.branch}」直接命中编号 ${req.id}`);
      }

      // Dimension 2: Session title
      if (titleLower.includes(reqIdLower)) {
        score += 100;
        reasons.push(`会话标题直接命中编号 ${req.id}`);
      }

      // Dimension 3: Req/Task IDs mentioned in user messages
      if (msgLower.includes(reqIdLower)) {
        score += 90;
        reasons.push(`会话消息提及编号 ${req.id}`);
      }

      const relatedText = [
        req.title,
        ...snapshot.events
          .filter(e => e.requirementId === req.id || e.objectId === req.id)
          .map(e => `${e.label} ${e.source ?? ''}`),
        ...snapshot.evidence
          .filter(e => e.requirementId === req.id)
          .map(e => `${e.label} ${e.source ?? ''}`)
      ].join(' ').toLowerCase();

      // Dimension 1b + Dimension 4: Git remote / workspace folder matches repo
      for (const repo of repoTokens) {
        if (gitRemoteLower.includes(repo) && relatedText.includes(repo)) {
          score += 55;
          reasons.push(`git远程仓匹配关联仓库 ${repo}`);
          break;
        }
        if (wsLower.includes(repo) && relatedText.includes(repo)) {
          score += 50;
          reasons.push(`工作区文件夹匹配关联仓库 ${repo}`);
          break;
        }
      }

      const cleanReqTitle = req.title.replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();
      if (cleanReqTitle.length >= 4) {
        const seg = cleanReqTitle.slice(0, Math.min(8, cleanReqTitle.length));
        if (titleLower.includes(seg) || msgLower.includes(seg)) {
          score += 45;
          reasons.push('会话内容匹配需求主题');
        }
      }

      if (score >= 45) {
        suggestions.push({
          kind: 'requirement',
          id: req.id,
          requirementId: req.id,
          title: req.title,
          state: req.lifecycle,
          confidence: score >= 85 ? 'high' : 'medium',
          score,
          reasons
        });
      }

      for (const phase of req.phases) {
        for (const task of phase.tasks) {
          const tidLower = task.id.toLowerCase();
          const tReasons: string[] = [];
          let tScore = 0;
          if (gitBranchLower.includes(tidLower)) {
            tScore += 115;
            tReasons.push(`git分支「${git.branch}」直接命中任务编号 ${task.id}`);
          }
          if (titleLower.includes(tidLower)) {
            tScore += 105;
            tReasons.push(`会话标题命中任务编号 ${task.id}`);
          }
          if (msgLower.includes(tidLower)) {
            tScore += 95;
            tReasons.push(`会话消息提及任务编号 ${task.id}`);
          }
          if (tScore >= 85) {
            suggestions.push({
              kind: 'task',
              id: task.id,
              requirementId: req.id,
              title: task.title,
              state: task.state,
              confidence: 'high',
              score: tScore,
              reasons: tReasons
            });
          }
        }
      }
    }

    // First-class standalone tasks recognition
    for (const st of snapshot.standaloneTasks ?? []) {
      const stLower = st.id.toLowerCase();
      const sReasons: string[] = [];
      let sScore = 0;
      if (gitBranchLower.includes(stLower)) {
        sScore += 115;
        sReasons.push(`git分支「${git.branch}」命中独立任务 ${st.id}`);
      }
      if (titleLower.includes(stLower)) {
        sScore += 105;
        sReasons.push(`会话标题命中独立任务 ${st.id}`);
      }
      if (msgLower.includes(stLower)) {
        sScore += 95;
        sReasons.push(`会话消息提及独立任务 ${st.id}`);
      }
      if (sScore >= 85) {
        suggestions.push({
          kind: 'task',
          id: st.id,
          requirementId: st.id,
          title: st.title,
          state: st.state,
          confidence: 'high',
          score: sScore,
          reasons: sReasons
        });
      }
    }

    suggestions.sort((a, b) => b.score - a.score);
    return suggestions;
  }

  // Global 4D Existing DSH Session Recognition (`GET /__worknerve_next/session-recognition`)
  // Combines 4 objective clues (git branch/remote, session title, req/task IDs in messages,
  // workspace folder name) — NEVER silently auto-binds!
  function scanSessionRecognitions() {
    if (stopped || !enterprise.isAuthorized()) return Object.freeze({ items: Object.freeze([]) });
    const snapshot = currentSnapshot();
    if (!snapshot) return Object.freeze({ items: Object.freeze([]) });

    const wsList = (ctx.workspaceRegistry?.list?.() ?? []) as any[];
    const archived = new Set<string>(
      Array.isArray(ctx.workspaceRegistry?.archivedSessionIds) ? ctx.workspaceRegistry.archivedSessionIds : []
    );
    const subjectBindings = getSubjectBindings();

    const items: Array<Readonly<{
      sessionId: string;
      workspaceId: string;
      workspacePath?: string;
      gitBranch?: string;
      gitRemote?: string;
      sessionTitle?: string;
      suggestedTarget: Readonly<{
        kind: 'requirement' | 'task';
        requirementId: string;
        id: string;
        title: string;
      }>;
      confidence: 'high' | 'medium';
      reasons: readonly string[];
      alreadyBound: boolean;
    }>> = [];

    for (const ws of wsList) {
      if (!ws?.id) continue;
      const wsId = String(ws.id);
      const wsTitle = String(ws.title ?? wsId);
      const wsCwd = String(ws.cwd ?? ws.path ?? '');
      const git = wsCwd ? enterprise.inspectWorkspaceGit(wsCwd) : { isGitRepo: false };
      const sids = Array.isArray(ws.sessionIds) ? ws.sessionIds : [];

      for (const sid of sids) {
        if (typeof sid !== 'string' || archived.has(sid)) continue;
        const live = ctx.sessions?.get?.(sid);
        if (live?.header?.origin === 'subagent') continue;
        const extracted = extractSessionSearchText(sid);
        const ctxText = {
          title: extracted.title,
          workspaceTitle: wsTitle,
          workspaceCwd: wsCwd,
          recentText: extracted.recentText
        };
        const scored = scoreSessionAgainstSnapshot(snapshot, ctxText, git);
        const best = scored[0];
        if (!best) continue;

        const existingRec = subjectBindings.get(sessionKey(wsId, sid));
        const alreadyBound = Boolean(existingRec && existingRec.links.length > 0);
        items.push(Object.freeze({
          sessionId: sid,
          workspaceId: wsId,
          ...(wsCwd ? { workspacePath: wsCwd } : {}),
          ...(git.branch ? { gitBranch: git.branch } : {}),
          ...(git.remoteUrl ? { gitRemote: git.remoteUrl } : {}),
          ...(ctxText.title ? { sessionTitle: ctxText.title } : {}),
          suggestedTarget: Object.freeze({
            kind: best.kind,
            requirementId: best.requirementId,
            id: best.id,
            title: best.title
          }),
          confidence: best.confidence,
          reasons: Object.freeze(best.reasons),
          alreadyBound
        }));
      }
    }

    return Object.freeze({ items: Object.freeze(items) });
  }

  // Batch / single 1-click user confirmation (`POST /__worknerve_next/confirm-recognitions`)
  async function confirmRecognitions(
    confirmations: readonly Readonly<{
      sessionId: string;
      workspaceId: string;
      target: BusinessTarget;
    }>[]
  ) {
    if (stopped || !enterprise.isAuthorized()) {
      return Object.freeze({ ok: false, confirmedCount: 0, results: Object.freeze([]) });
    }
    const results: Array<Readonly<{ sessionId: string; workspaceId: string; ok: boolean }>> = [];
    let confirmedCount = 0;
    for (const item of confirmations) {
      if (!validId(item.workspaceId) || !validId(item.sessionId) || !isTarget(item.target)) {
        results.push(Object.freeze({ sessionId: String(item.sessionId ?? ''), workspaceId: String(item.workspaceId ?? ''), ok: false }));
        continue;
      }
      const verified =
        resolveLiveVerified(item.sessionId) ??
        (await resolve({ workspaceId: item.workspaceId, sessionId: item.sessionId }));
      if (!verified) {
        results.push(Object.freeze({ sessionId: item.sessionId, workspaceId: item.workspaceId, ok: false }));
        continue;
      }
      const ok = quickFocusBind(verified, item.target);
      if (ok) {
        confirmedCount += 1;
        observeSessionHostArtifacts(item.sessionId);
      }
      results.push(Object.freeze({ sessionId: item.sessionId, workspaceId: item.workspaceId, ok }));
    }
    return Object.freeze({ ok: true, confirmedCount, results: Object.freeze(results) });
  }

  function getSessionBrief(sessionId: string) {
    if (stopped || !enterprise.isAuthorized()) return undefined;
    const verified = resolveLiveVerified(sessionId);
    if (!verified) return undefined;
    const snapshot = currentSnapshot();
    if (!snapshot) return undefined;
    const page = buildPageForSession(verified);
    if (!page) return undefined;

    const primary = page.links.find(l => l.primary) ?? page.links[0];
    if (primary) {
      const req = snapshot.requirements.find(r => r.id === primary.requirementId);
      const standalone = !req && primary.kind === 'task'
        ? (snapshot.standaloneTasks ?? []).find(t => t.id === primary.id)
        : undefined;
      const peopleById = new Map(snapshot.people.map(p => [p.id, p.name]));
      const tasks = req
        ? req.phases.flatMap(phase =>
            phase.tasks.map(t => ({
              id: t.id,
              title: t.title,
              state: t.state,
              phaseTitle: phase.title,
              plannedDate: t.plannedDate ?? null,
              owners: t.ownerIds.map(id => peopleById.get(id) ?? id)
            }))
          )
        : standalone
          ? [{
              id: standalone.id,
              title: standalone.title,
              state: standalone.state,
              phaseTitle: standalone.taskType ?? '独立任务',
              plannedDate: standalone.plannedDate ?? null,
              owners: standalone.ownerIds.map(id => peopleById.get(id) ?? id)
            }]
          : [];
      const recentEvents = snapshot.events
        .filter(ev => ev.requirementId === primary.requirementId || ev.objectId === primary.id)
        .sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''))
        .slice(0, 6)
        .map(ev => ({
          id: ev.id,
          type: ev.type,
          label: ev.label,
          at: ev.at ?? null,
          source: ev.source ?? null,
          environment: ev.environment ?? null
        }));
      const documents = snapshot.documents
        .filter(d => d.links.includes(primary.requirementId) || d.links.includes(primary.id))
        .slice(0, 5)
        .map(d => ({
          id: d.id,
          title: d.title,
          kind: d.kind,
          version: d.version
        }));
      const hostArtifacts = (snapshot.hostArtifacts ?? []).filter(
        a => a.targetId === primary.id || a.targetId === primary.requirementId || a.sessionId === sessionId
      );
      const standards = enterprise.getStandardsSummary();
      const built = buildBoundContextForSession(sessionId);
      return Object.freeze({
        bound: true as const,
        workspaceId: verified.workspaceId,
        sessionId: verified.sessionId,
        primary: {
          kind: primary.kind,
          id: primary.id,
          requirementId: primary.requirementId,
          title: primary.title
        },
        links: page.links.map(l => ({
          kind: l.kind,
          id: l.id,
          requirementId: l.requirementId,
          title: l.title,
          primary: l.primary
        })),
        requirement: req
          ? {
              id: req.id,
              title: req.title,
              lifecycle: req.lifecycle,
              currentPlan: req.currentPlan,
              originalPlan: req.originalPlan,
              rescheduleCount: req.changes.length,
              changes: req.changes.slice(-3)
            }
          : null,
        tasks,
        recentEvents,
        documents,
        standards,
        dataQuality: snapshot.dataQuality ?? null,
        hostArtifacts,
        contextText: built?.text ?? ''
      });
    }

    const ctxText = extractSessionSearchText(sessionId);
    const git = ctxText.workspaceCwd ? enterprise.inspectWorkspaceGit(ctxText.workspaceCwd) : { isGitRepo: false };
    const suggestions = scoreSessionAgainstSnapshot(snapshot, ctxText, git);
    return Object.freeze({
      bound: false as const,
      workspaceId: verified.workspaceId,
      sessionId: verified.sessionId,
      ...(git.branch ? { gitBranch: git.branch } : {}),
      dataQuality: snapshot.dataQuality ?? null,
      suggestions: suggestions.slice(0, 5)
    });
  }

  // Two-Tier Workspace Routing (`POST /__worknerve_next/suggest-workspace`)
  // - 'observation' -> dedicated `WorkNerve 业务观察` workspace (never pollutes code repos!)
  // - 'code-execution' -> matched real local project workspace folder (e.g. `pay-core`)
  async function suggestWorkspace(input: Readonly<{
    prompt?: string;
    text?: string;
    targetId?: string;
    targetTitle?: string;
    targetKind?: string;
    requirementId?: string;
    taskId?: string;
    workspaces?: readonly Readonly<{ workspaceId: string; title: string; cwd?: string }>[];
  }>) {
    const obsWs = await ensureObservationWorkspace();
    const obsId = obsWs?.id ?? observationWorkspaceIdCache ?? null;
    const obsPath = obsWs?.cwd ?? enterprise.ensureObservationWorkspaceDir();

    const serverWsById = new Map<string, any>();
    for (const w of (ctx.workspaceRegistry?.list?.() ?? [])) {
      if (w?.id) serverWsById.set(String(w.id), w);
    }

    const rawList = input.workspaces && input.workspaces.length > 0
      ? input.workspaces
      : [...serverWsById.values()].map(w => ({
          workspaceId: String(w.id),
          title: String(w.title ?? w.id),
          cwd: String(w.cwd ?? w.path ?? '')
        }));

    // Ensure observation workspace is always present in alternatives list.
    const allWorkspaces = new Map<string, { id: string; title: string; path: string }>();
    for (const ws of rawList) {
      const srv = serverWsById.get(ws.workspaceId);
      allWorkspaces.set(ws.workspaceId, {
        id: ws.workspaceId,
        title: String(ws.title ?? srv?.title ?? ws.workspaceId),
        path: String(ws.cwd ?? srv?.cwd ?? srv?.path ?? '')
      });
    }
    if (obsId && !allWorkspaces.has(obsId)) {
      allWorkspaces.set(obsId, {
        id: obsId,
        title: obsWs?.title ?? OBSERVATION_WORKSPACE_TITLE,
        path: obsPath
      });
    }

    const promptText = String(input.prompt ?? input.text ?? '').trim();
    const effectiveTargetId = input.requirementId ?? input.targetId;
    const hasCodeExecutionIntent = CODE_EXECUTION_INTENT_RE.test(promptText);

    const hints = enterprise.getTopologyHints();
    const repoTokens = new Set<string>();
    for (const h of hints) {
      for (const p of [...h.projects, ...h.jobs]) {
        const base = p.split('/').pop()?.trim().toLowerCase();
        if (base && base.length >= 2) repoTokens.add(base);
        const full = p.trim().toLowerCase();
        if (full && full.length >= 2) repoTokens.add(full);
      }
    }

    let matchCorpus = [promptText, input.targetId ?? '', input.targetTitle ?? '', input.requirementId ?? '', input.taskId ?? '']
      .join(' ')
      .toLowerCase();
    const matchedBoundWorkspaces = new Set<string>();
    const snapshot = enterprise.isAuthorized() ? currentSnapshot() : undefined;
    if (effectiveTargetId && snapshot) {
      const req = snapshot.requirements.find(r => r.id === effectiveTargetId);
      if (req) {
        matchCorpus += ' ' + [
          req.id,
          req.title,
          ...snapshot.events
            .filter(e => e.requirementId === req.id || e.objectId === req.id)
            .map(e => `${e.label} ${e.source ?? ''}`),
          ...snapshot.evidence
            .filter(e => e.requirementId === req.id)
            .map(e => `${e.label} ${e.source ?? ''}`),
          ...snapshot.systems.map(s => s.name)
        ].join(' ').toLowerCase();
      }
      const subjectBindings = getSubjectBindings();
      for (const rec of subjectBindings.values()) {
        if (rec.links.some(l => l.requirementId === effectiveTargetId || l.id === effectiveTargetId)) {
          matchedBoundWorkspaces.add(rec.workspaceId);
        }
      }
    }

    const candidates: Array<{
      workspaceId: string;
      title: string;
      cwd: string;
      score: number;
      isObservation: boolean;
      reasons: string[];
    }> = [];

    for (const ws of allWorkspaces.values()) {
      const isObservation =
        ws.id === obsId ||
        ws.title === OBSERVATION_WORKSPACE_TITLE ||
        normalizePathForCompare(ws.path) === normalizePathForCompare(obsPath);
      const folderBase = ws.path ? ws.path.replace(/[\\/]+$/, '').split(/[\\/]/).pop()?.toLowerCase() ?? '' : '';
      const git = !isObservation && ws.path ? enterprise.inspectWorkspaceGit(ws.path) : { isGitRepo: false };
      const wsTokens = [ws.title.toLowerCase(), folderBase, (git.repoName ?? '').toLowerCase()]
        .filter(t => t.length >= 2 && t !== 'default-workspace' && t !== '默认工作区' && t !== 'observation-workspace');
      const reasons: string[] = [];
      let score = 0;

      if (!isObservation) {
        if (matchedBoundWorkspaces.has(ws.id)) {
          score += 70;
          reasons.push('该目标的已有会话位于此工作区');
        }
        for (const tok of wsTokens) {
          if (promptText.toLowerCase().includes(tok)) {
            score += 80;
            reasons.push(`提问直接提及项目工作区「${tok}」`);
            break;
          }
          if (matchCorpus.includes(tok)) {
            score += 60;
            reasons.push(`文件夹「${tok}」匹配目标关联代码仓/主题`);
            break;
          }
          for (const repo of repoTokens) {
            if (tok.includes(repo) || repo.includes(tok)) {
              score += 50;
              reasons.push(`工作区匹配已配置代码仓 ${repo}`);
              break;
            }
          }
        }
      }

      candidates.push({
        workspaceId: ws.id,
        title: ws.title,
        cwd: ws.path,
        score,
        isObservation,
        reasons
      });
    }

    const codeCandidates = candidates
      .filter(c => !c.isObservation && c.score >= 50)
      .sort((a, b) => b.score - a.score);

    let intent: 'observation' | 'code-execution';
    let chosen: { workspaceId: string; title: string; cwd: string };
    let reason: string;

    // Two-Tier Rule:
    // 1. If prompt clearly involves code/repo/build/test execution AND matches a real project folder -> code-execution
    // 2. Otherwise -> observation -> dedicated `WorkNerve 业务观察` workspace (never polluting code repos!)
    const promptExplicitlyEmptyAndTargetRepoMatched =
      promptText.length === 0 && Boolean(input.requirementId) && codeCandidates.length > 0;

    if ((hasCodeExecutionIntent && codeCandidates.length > 0) || promptExplicitlyEmptyAndTargetRepoMatched) {
      const best = codeCandidates[0];
      intent = 'code-execution';
      chosen = { workspaceId: best.workspaceId, title: best.title, cwd: best.cwd };
      reason = best.reasons[0]
        ? `代码执行路由：${best.reasons[0]}`
        : `代码执行路由：匹配本地项目工作区「${best.title}」`;
    } else {
      intent = 'observation';
      if (obsId && allWorkspaces.has(obsId)) {
        const obs = allWorkspaces.get(obsId)!;
        chosen = { workspaceId: obs.id, title: obs.title, cwd: obs.path };
      } else {
        const first = [...allWorkspaces.values()][0];
        chosen = first
          ? { workspaceId: first.id, title: first.title, cwd: first.path }
          : { workspaceId: '', title: OBSERVATION_WORKSPACE_TITLE, cwd: obsPath };
      }
      reason = hasCodeExecutionIntent
        ? '未匹配到具体代码仓库工作区，暂路由至「WorkNerve 业务观察」（可手动切换工作区）'
        : '业务观察/问答路由至专用「WorkNerve 业务观察」工作区，避免污染代码仓库';
    }

    const alternatives = [...allWorkspaces.values()].map(w =>
      Object.freeze({ id: w.id, title: w.title, path: w.path })
    );

    return Object.freeze({
      intent,
      workspaceId: chosen.workspaceId,
      workspaceTitle: chosen.title,
      workspacePath: chosen.cwd,
      reason,
      observationWorkspaceId: obsId,
      alternatives: Object.freeze(alternatives),
      // Backwards-compatible fields
      matchedWorkspaceId: chosen.workspaceId || null,
      candidates: Object.freeze(
        candidates
          .sort((a, b) => (a.workspaceId === chosen.workspaceId ? -1 : b.workspaceId === chosen.workspaceId ? 1 : b.score - a.score))
          .map(c => Object.freeze({ workspaceId: c.workspaceId, title: c.title, cwd: c.cwd, score: c.score, reasons: c.reasons }))
      )
    });
  }

  return {
    handle,
    reset,
    previewContextForSession: buildBoundContextForSession,
    listBindableTargets,
    getSessionBrief,
    suggestWorkspace,
    scanSessionRecognitions,
    confirmRecognitions,
    observeSessionHostArtifacts,
    registerPendingBind,
    claimPendingBind,
    directQuickBind,
    ensureObservationWorkspace
  };
}
