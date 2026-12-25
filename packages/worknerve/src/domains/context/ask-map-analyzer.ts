// Pure deterministic Business Map Q&A Analyzer + Secret-Free LLM Context Builder.
// Operates strictly over an authorized NextGenWorkspaceSnapshot (or narrow
// structural query port) with zero DSH host, filesystem, or Node dependencies.

import { scrubSecretText } from '@worknerve/contracts/adapter-sdk';
import type {
  NextGenHostArtifact,
  NextGenPerson,
  NextGenRequirement,
  NextGenWorkspaceSnapshot
} from '@worknerve/contracts/nextgen';

export type AskMapHighlight = Readonly<{
  kind: 'requirement' | 'task' | 'standalone-task' | 'document' | 'event';
  id: string;
  requirementId?: string;
  title: string;
  badge?: string;
}>;

export type AskMapAction =
  | Readonly<{
      kind: 'focus-target';
      target: Readonly<{
        kind: 'requirement' | 'task' | 'phase' | 'document' | 'event';
        id: string;
        req?: string;
      }>;
      openInspector?: boolean;
      label: string;
    }>
  | Readonly<{ kind: 'apply-scope'; scope: 'risk' | 'mine' | 'recent'; label: string }>
  | Readonly<{ kind: 'apply-filter'; filter: 'active' | 'completed' | 'all'; label: string }>
  | Readonly<{ kind: 'open-standalone'; taskId?: string; label: string }>
  | Readonly<{ kind: 'reset'; label: string }>
  | Readonly<{ kind: 'none' }>;

export type AskMapSuggestedWorkspace = Readonly<{
  intent: 'observation' | 'code-execution';
  workspaceId: string;
  workspaceTitle: string;
  workspacePath?: string;
  reason: string;
  alternatives: readonly Readonly<{ id: string; title: string; path?: string }>[];
}>;

export type AskMapRequest = Readonly<{
  prompt: string;
  focusedReqId?: string;
  locale?: 'zh' | 'en';
}>;

export type AskMapResponse = Readonly<{
  ok: true;
  answer: string;
  highlights: readonly AskMapHighlight[];
  mapAction: AskMapAction;
  suggestedWorkspace: AskMapSuggestedWorkspace | null;
  dataQualityNote?: string;
}>;

export type AskMapOutcome =
  | AskMapResponse
  | Readonly<{ ok: false; reason: 'revoked' | 'unavailable' }>;

export type AskMapRuntimeHealth = Readonly<{
  sources?: readonly Readonly<{
    sourceInstanceId: string;
    status: 'fresh' | 'stale' | 'unknown';
    lastObservedAt?: string;
    reason?: string;
  }>[];
  quarantinedGroups?: readonly Readonly<{
    groupKey: string;
    reason: string;
  }>[];
}>;

export type AskMapDirectSnapshotInput = Readonly<{
  snapshot: NextGenWorkspaceSnapshot;
  authorized?: boolean;
  subject?: string;
  viewerPersonId?: string;
  isInstalled?: boolean;
  expiredAuthSources?: readonly string[];
  runtimeHealth?: AskMapRuntimeHealth;
}>;

export type AskMapBridgePort = Readonly<{
  isAuthorized(): boolean;
  queryUnifiedWorkspace():
    | Readonly<{
        ok: true;
        result: Readonly<{ snapshot: NextGenWorkspaceSnapshot; viewerPersonId?: string }>;
      }>
    | Readonly<{ ok: false; reason: 'revoked' | 'unavailable' }>;
  getCapabilities():
    | Readonly<{
        ok: true;
        value: Readonly<{
          installation: Readonly<{ installed: boolean }>;
          runtimeHealth?: AskMapRuntimeHealth;
        }>;
      }>
    | Readonly<{ ok: false; error: unknown }>;
  getWorkshopOverview(): Readonly<{
    installedPackageId?: string;
    expiredAuthSources: readonly string[];
  }>;
  getSubject(): string;
}>;

export type AskMapDataSource = AskMapDirectSnapshotInput | AskMapBridgePort;

export type AskMapLlmPromptPayload = Readonly<{
  systemPrompt: string;
  userPrompt: string;
  contextSummary: string;
  deterministicFallback: AskMapResponse;
  candidateEntityIds: readonly string[];
  maxOutputTokens: number;
}>;

const ASK_RISK_RE = /(?:风险|延期|超期|逾期|阻塞|卡住|告警|滞后|失败|blocked|risk|overdue|delay|late|stuck|blocker)/i;
const ASK_BUILD_CI_RE = /(?:构建|流水线|编译|部署失败|发版构建|jenkins|\bci\b|\bcd\b|build\s+fail|failed\s+build|pipeline)/i;
const ASK_CALENDAR_WINDOW_RE = /(?:封版|封网|禁发|发布窗口|发版窗口|发版日|节假日|放假|调休|补班|工作日历|freeze|release[\s-]*window|holiday\s+calendar)/i;
const ASK_WORKLOAD_RE = /(?:谁负责|负责人|每个人|各人|手里有几|手头有几|几个任务|几项任务|人员负载|工作量|任务分布|指派给谁|who\s+owns|who\s+is\s+working|workload|assigned\s+to\s+whom)/i;
const ASK_PERSON_QUESTION_RE = /(?:负责|手里|手头|名下|在做什么|有几个|几项|任务|需求|待办|working\s+on|tasks?|assigned|workload)/i;
const ASK_THIS_WEEK_RE = /(?:本周|这周|本星期|this\s+week)/i;
const ASK_NEXT_WEEK_RE = /(?:下周|下星期|next\s+week)/i;
const ASK_TODAY_DUE_RE = /(?:今天交付|今日交付|今天到期|今日到期|due\s+today|deliver(?:y|ies)\s+today)/i;
const ASK_UPCOMING_WINDOW_RE = /(?:近期交付|即将交付|快到期|临期|未来两周|近两周|本月交付|upcoming\s+deliver|due\s+soon)/i;
const ASK_STANDALONE_RE = /(?:待办|独立任务|独立待办|运维|值班|杂项|todo|to-do|standalone)/i;
const ASK_MINE_RE = /(?:我的|我负责|与我有关|指派给我|my\s+work|my\s+task|assigned\s+to\s+me|\bmine\b)/i;
const ASK_RECENT_RE = /(?:改期|变化|最近|近期|动态|更新|变动|reschedul|change|recent|update|latest)/i;
const ASK_RESET_RE = /(?:重置|复位|清除筛选|恢复默认|reset|clear\s+filter)/i;
const ASK_COMPLETED_RE = /(?:已完成|已完结|已上线|completed|finished)/i;
const ASK_ALL_RE = /(?:全部|全图|所有需求|show\s+all|\ball\b)/i;
const ASK_ACTIVE_RE = /(?:进行中|在研|活跃需求|active\s+requirements?)/i;
const ASK_FOCUSED_REF_RE = /(?:这个需求|当前需求|当前聚焦|这条需求|this\s+requirement|current\s+requirement)/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}/;
const FREEZE_DAY_RE = /(?:封网|封版|禁发|freeze)/i;
const RELEASE_WINDOW_DAY_RE = /(?:发布窗口|发版窗口|可发版|release)/i;
const BUILD_FAIL_LABEL_RE = /(?:\bfailed\b|\bfailure\b|\bunstable\b|\baborted\b|失败|未通过|异常)/i;

function isBridgePort(source: AskMapDataSource): source is AskMapBridgePort {
  return typeof (source as AskMapBridgePort).isAuthorized === 'function';
}

function addIsoDays(isoDate: string, delta: number): string {
  const ms = Date.parse(`${isoDate.slice(0, 10)}T00:00:00Z`) + delta * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

function computeIsoWeekRange(todayIso: string, weekOffset = 0): Readonly<{ start: string; end: string }> {
  const baseMs = Date.parse(`${todayIso.slice(0, 10)}T00:00:00Z`);
  const dow = new Date(baseMs).getUTCDay(); // 0=Sun..6=Sat
  const daysSinceMonday = (dow + 6) % 7;
  const mondayMs = baseMs - daysSinceMonday * 86_400_000 + weekOffset * 7 * 86_400_000;
  const start = new Date(mondayMs).toISOString().slice(0, 10);
  const end = new Date(mondayMs + 6 * 86_400_000).toISOString().slice(0, 10);
  return Object.freeze({ start, end });
}

function taskStateLabel(state: string, isEn: boolean): string {
  if (isEn) return state;
  switch (state) {
    case 'active':
      return '进行中';
    case 'blocked':
      return '阻塞';
    case 'done':
      return '已完成';
    case 'ready':
      return '就绪';
    case 'planned':
      return '待开始';
    case 'cancelled':
      return '已取消';
    default:
      return '未知';
  }
}

function lifecycleLabel(lifecycle: string, isEn: boolean): string {
  if (isEn) return lifecycle === 'completed' ? 'completed' : 'active';
  return lifecycle === 'completed' ? '已完成' : '进行中';
}

/**
 * Aggregates local DSH `hostArtifacts` across BOTH the requirement itself AND
 * all of its child phases and child tasks (`req.id` + `req.phases[].id` + `req.phases[].tasks[].id`).
 */
export function collectRequirementHostArtifacts(
  snapshot: NextGenWorkspaceSnapshot,
  req: NextGenRequirement
): readonly NextGenHostArtifact[] {
  const allArtifacts = snapshot.hostArtifacts ?? [];
  if (allArtifacts.length === 0) return Object.freeze([]);
  const targetIds = new Set<string>([req.id]);
  for (const phase of req.phases) {
    targetIds.add(phase.id);
    for (const task of phase.tasks) {
      targetIds.add(task.id);
    }
  }
  const seenIds = new Set<string>();
  const matched: NextGenHostArtifact[] = [];
  for (const art of allArtifacts) {
    if (targetIds.has(art.targetId) && !seenIds.has(art.id)) {
      seenIds.add(art.id);
      matched.push(art);
    }
  }
  return Object.freeze(matched);
}

function buildAskMapDataQualityNote(
  snapshot: NextGenWorkspaceSnapshot,
  runtimeHealth: AskMapRuntimeHealth | undefined,
  isEn: boolean
): string | undefined {
  const staleMap = new Map<string, { source: string; reason: string; lastObservedAt?: string }>();
  const quarantinedMap = new Map<string, { groupKey: string; reason: string }>();

  for (const s of snapshot.dataQuality?.staleSources ?? []) {
    staleMap.set(s.source, {
      source: s.source,
      reason: s.reason,
      ...(s.lastObservedAt ? { lastObservedAt: s.lastObservedAt } : {})
    });
  }
  for (const q of snapshot.dataQuality?.quarantinedGroups ?? []) {
    quarantinedMap.set(q.groupKey, { groupKey: q.groupKey, reason: q.reason });
  }
  for (const s of runtimeHealth?.sources ?? []) {
    if (s.status === 'stale' && !staleMap.has(s.sourceInstanceId)) {
      staleMap.set(s.sourceInstanceId, {
        source: s.sourceInstanceId,
        reason: s.reason ?? (isEn ? 'source sync delayed' : '同步滞后'),
        ...(s.lastObservedAt ? { lastObservedAt: s.lastObservedAt } : {})
      });
    }
  }
  for (const q of runtimeHealth?.quarantinedGroups ?? []) {
    if (!quarantinedMap.has(q.groupKey)) {
      quarantinedMap.set(q.groupKey, { groupKey: q.groupKey, reason: q.reason });
    }
  }

  const parts: string[] = [];
  if (staleMap.size > 0) {
    const items = [...staleMap.values()].map(s =>
      isEn
        ? `${s.source} (${s.reason}${s.lastObservedAt ? `, last sync ${s.lastObservedAt.slice(0, 16)}` : ''})`
        : `${s.source}（${s.reason}${s.lastObservedAt ? `，上次同步 ${s.lastObservedAt.slice(0, 16)}` : ''}）`
    );
    parts.push(
      isEn
        ? `Stale data warning: ${items.join('; ')}. Existing facts are preserved and may lag behind live systems.`
        : `数据新鲜度提示：${items.join('；')}，当前保留既有事实，结论可能略有滞后。`
    );
  }
  if (quarantinedMap.size > 0) {
    const items = [...quarantinedMap.values()].map(q =>
      isEn ? `${q.groupKey} (${q.reason})` : `${q.groupKey}（${q.reason}）`
    );
    parts.push(
      isEn
        ? `Quarantined rules: ${items.join('; ')}. Affected fields are excluded until reviewed.`
        : `局部隔离提示：规则组 ${items.join('；')}，受影响字段已暂停采信。`
    );
  }
  return parts.length > 0 ? parts.join(' ') : undefined;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesEntityId(promptLower: string, rawId: string): boolean {
  const idLower = rawId.trim().toLowerCase();
  if (idLower.length < 2) return false;
  if (/[-_.:]/.test(idLower) && idLower.length >= 3) {
    return promptLower.includes(idLower);
  }
  return new RegExp(`(?:^|[^a-z0-9_])${escapeRegExp(idLower)}(?:$|[^a-z0-9_])`, 'i').test(promptLower);
}

function matchesEntityTitle(promptLower: string, rawTitle: string): number {
  const cleanTitle = rawTitle.trim().toLowerCase();
  if (cleanTitle.length < 3) return 0;
  if (promptLower.includes(cleanTitle)) return 90 + Math.min(20, cleanTitle.length);
  const tokens = cleanTitle
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .split(' ')
    .map(t => t.trim())
    .filter(t => t.length >= 4);
  let matchedChars = 0;
  for (const tok of tokens) {
    if (promptLower.includes(tok)) matchedChars += tok.length;
  }
  if (matchedChars >= 4) return 45 + Math.min(35, matchedChars * 2);
  return 0;
}

export type MatchedAskEntity =
  | Readonly<{ kind: 'requirement'; id: string; requirementId: string; title: string; score: number }>
  | Readonly<{ kind: 'task'; id: string; requirementId: string; title: string; score: number }>
  | Readonly<{ kind: 'standalone-task'; id: string; title: string; score: number }>
  | Readonly<{ kind: 'document'; id: string; requirementId?: string; title: string; score: number }>;

export function matchEntityInPrompt(
  snapshot: NextGenWorkspaceSnapshot,
  prompt: string,
  focusedReqId?: string
): MatchedAskEntity | undefined {
  const promptLower = prompt.trim().toLowerCase();
  if (!promptLower) return undefined;
  const candidates: MatchedAskEntity[] = [];

  for (const req of snapshot.requirements) {
    let score = 0;
    if (matchesEntityId(promptLower, req.id)) score = Math.max(score, 120 + req.id.length);
    score = Math.max(score, matchesEntityTitle(promptLower, req.title));
    if (score > 0) {
      candidates.push({ kind: 'requirement', id: req.id, requirementId: req.id, title: req.title, score });
    }
    for (const phase of req.phases) {
      for (const task of phase.tasks) {
        let tScore = 0;
        if (matchesEntityId(promptLower, task.id)) tScore = Math.max(tScore, 125 + task.id.length);
        if (task.reference?.number && matchesEntityId(promptLower, task.reference.number)) {
          tScore = Math.max(tScore, 118 + task.reference.number.length);
        }
        tScore = Math.max(tScore, matchesEntityTitle(promptLower, task.title));
        if (tScore > 0) {
          candidates.push({ kind: 'task', id: task.id, requirementId: req.id, title: task.title, score: tScore });
        }
      }
    }
  }

  for (const st of snapshot.standaloneTasks ?? []) {
    let sScore = 0;
    if (matchesEntityId(promptLower, st.id)) sScore = Math.max(sScore, 125 + st.id.length);
    if (st.reference?.number && matchesEntityId(promptLower, st.reference.number)) {
      sScore = Math.max(sScore, 118 + st.reference.number.length);
    }
    sScore = Math.max(sScore, matchesEntityTitle(promptLower, st.title));
    if (sScore > 0) {
      candidates.push({ kind: 'standalone-task', id: st.id, title: st.title, score: sScore });
    }
  }

  for (const doc of snapshot.documents) {
    let dScore = 0;
    if (matchesEntityId(promptLower, doc.id)) dScore = Math.max(dScore, 122 + doc.id.length);
    dScore = Math.max(dScore, matchesEntityTitle(promptLower, doc.title));
    if (dScore > 0) {
      const linkedReq = snapshot.requirements.find(r => doc.links.includes(r.id))?.id;
      candidates.push({
        kind: 'document',
        id: doc.id,
        ...(linkedReq ? { requirementId: linkedReq } : {}),
        title: doc.title,
        score: dScore
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  if (candidates.length > 0) return candidates[0];

  if (focusedReqId && ASK_FOCUSED_REF_RE.test(prompt)) {
    const req = snapshot.requirements.find(r => r.id === focusedReqId);
    if (req) {
      return { kind: 'requirement', id: req.id, requirementId: req.id, title: req.title, score: 80 };
    }
  }
  return undefined;
}

function matchPersonInPrompt(
  snapshot: NextGenWorkspaceSnapshot,
  prompt: string
): NextGenPerson | undefined {
  const promptLower = prompt.trim().toLowerCase();
  if (!promptLower) return undefined;
  let best: { person: NextGenPerson; len: number } | undefined;
  for (const person of snapshot.people) {
    const nameLower = person.name.trim().toLowerCase();
    const idLower = person.id.trim().toLowerCase();
    if (nameLower.length >= 2 && promptLower.includes(nameLower)) {
      const isAscii = /^[a-z0-9_-]+$/.test(nameLower);
      if (!isAscii || matchesEntityId(promptLower, nameLower)) {
        if (!best || nameLower.length > best.len) {
          best = { person, len: nameLower.length };
        }
      }
    } else if (idLower.length >= 3 && matchesEntityId(promptLower, idLower)) {
      if (!best || idLower.length > best.len) {
        best = { person, len: idLower.length };
      }
    }
  }
  return best?.person;
}

function getTodayDate(snapshot: NextGenWorkspaceSnapshot): string {
  if (snapshot.outlook?.date && ISO_DATE_RE.test(snapshot.outlook.date)) {
    return snapshot.outlook.date.slice(0, 10);
  }
  return snapshot.observedAt.slice(0, 10);
}

function deadlineForRequirement(snapshot: NextGenWorkspaceSnapshot, reqId: string) {
  return (
    snapshot.outlook?.deadlines.find(d => d.requirementId === reqId && d.kind === 'delivery') ??
    snapshot.outlook?.deadlines.find(d => d.requirementId === reqId)
  );
}

function isRequirementOverdue(
  snapshot: NextGenWorkspaceSnapshot,
  req: NextGenWorkspaceSnapshot['requirements'][number],
  todayDate: string
): Readonly<{ overdue: boolean; days?: number }> {
  if (req.lifecycle !== 'active') return { overdue: false };
  const dl = deadlineForRequirement(snapshot, req.id);
  if (dl) return { overdue: dl.state === 'overdue', days: dl.days };
  if (ISO_DATE_RE.test(req.currentPlan) && req.currentPlan.slice(0, 10) < todayDate) {
    return { overdue: true };
  }
  return { overdue: false };
}

function resolveCalendarDays(snapshot: NextGenWorkspaceSnapshot) {
  const wc = snapshot.workCalendar;
  if (wc && wc.state === 'current') {
    return wc.days;
  }
  return snapshot.calendar ?? [];
}

export function analyzeEnterpriseAskMap(
  source: AskMapDataSource,
  input: AskMapRequest,
  suggestedWorkspace: AskMapSuggestedWorkspace | null = null
): AskMapOutcome {
  let snapshot: NextGenWorkspaceSnapshot;
  let subject = 'local-member';
  let viewerPersonId: string | undefined;
  let isInstalled = true;
  let expiredAuthSources: readonly string[] = [];
  let runtimeHealth: AskMapRuntimeHealth | undefined;

  if (isBridgePort(source)) {
    if (!source.isAuthorized()) {
      return Object.freeze({ ok: false as const, reason: 'revoked' as const });
    }
    const queried = source.queryUnifiedWorkspace();
    if (!queried.ok) {
      return Object.freeze({ ok: false as const, reason: queried.reason });
    }
    snapshot = queried.result.snapshot;
    viewerPersonId = queried.result.viewerPersonId;
    subject = source.getSubject();
    const capabilities = source.getCapabilities();
    const overview = source.getWorkshopOverview();
    isInstalled =
      Boolean(overview.installedPackageId) ||
      (capabilities.ok && capabilities.value.installation.installed);
    expiredAuthSources = overview.expiredAuthSources;
    runtimeHealth = capabilities.ok ? capabilities.value.runtimeHealth : undefined;
  } else {
    if (source.authorized === false) {
      return Object.freeze({ ok: false as const, reason: 'revoked' as const });
    }
    snapshot = source.snapshot;
    subject = source.subject ?? 'local-member';
    viewerPersonId = source.viewerPersonId;
    isInstalled = source.isInstalled ?? true;
    expiredAuthSources = source.expiredAuthSources ?? [];
    runtimeHealth = source.runtimeHealth;
  }

  const isEn = input.locale === 'en';
  const prompt = scrubSecretText(String(input.prompt ?? '').trim());
  const dataQualityNote = buildAskMapDataQualityNote(snapshot, runtimeHealth, isEn);
  const peopleById = new Map(snapshot.people.map(p => [p.id, p.name]));
  const ownerNames = (ids: readonly string[]) =>
    ids.length > 0 ? ids.map(id => peopleById.get(id) ?? id).join('、') : (isEn ? 'unassigned' : '未分配');

  const finalize = (
    lines: readonly string[],
    highlights: readonly AskMapHighlight[],
    mapAction: AskMapAction
  ): AskMapResponse =>
    Object.freeze({
      ok: true as const,
      answer: scrubSecretText(lines.filter(Boolean).slice(0, 5).join('\n')),
      highlights: Object.freeze(highlights.slice(0, 6)),
      mapAction,
      suggestedWorkspace,
      ...(dataQualityNote ? { dataQualityNote: scrubSecretText(dataQualityNote) } : {})
    });

  // 0) No enterprise adapter installed yet -> plain-language onboarding guidance
  if (!isInstalled && snapshot.requirements.length === 0 && (snapshot.standaloneTasks ?? []).length === 0) {
    return finalize(
      isEn
        ? [
            'No enterprise data is connected yet, so the map does not have live requirements or tasks.',
            'Click "开始构建企业 Adapter" to connect your internal tools and start syncing automatically.'
          ]
        : [
            '当前尚未接入企业数据，地图中还没有可查看的需求与待办进展。',
            '点击「开始构建企业 Adapter」，连接内部工具后系统会自动同步最新进展。'
          ],
      [],
      Object.freeze({ kind: 'none' as const })
    );
  }

  const todayDate = getTodayDate(snapshot);
  const allStandalone = snapshot.standaloneTasks ?? [];
  const openStandalone = allStandalone.filter(t => t.state !== 'done' && t.state !== 'cancelled');

  const renderMatchedEntity = (matched: MatchedAskEntity): AskMapResponse => {
    if (matched.kind === 'requirement') {
      const req = snapshot.requirements.find(r => r.id === matched.id)!;
      const allTasks = req.phases.flatMap(p => p.tasks.map(t => ({ phaseTitle: p.title, task: t })));
      const blockedTasks = allTasks.filter(x => x.task.state === 'blocked');
      const activeTasks = allTasks.filter(x => x.task.state === 'active' || x.task.state === 'ready');
      const doneTasks = allTasks.filter(x => x.task.state === 'done');
      const overdue = isRequirementOverdue(snapshot, req, todayDate);
      const childTaskIds = new Set(allTasks.map(x => x.task.id));
      const events = snapshot.events
        .filter(
          ev =>
            ev.requirementId === req.id ||
            ev.objectId === req.id ||
            (ev.objectId !== undefined && childTaskIds.has(ev.objectId))
        )
        .sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''));
      // (f) Aggregate hostArtifacts across BOTH the requirement AND all its child tasks!
      const hostArtifacts = collectRequirementHostArtifacts(snapshot, req);
      const docs = snapshot.documents.filter(
        d => d.links.includes(req.id) || d.links.some(linkId => childTaskIds.has(linkId))
      );

      const lines: string[] = [];
      if (isEn) {
        lines.push(
          `${req.id} · ${req.title} (${lifecycleLabel(req.lifecycle, true)}): current plan ${req.currentPlan}, original ${req.originalPlan}` +
            `${req.changes.length > 0 ? `, rescheduled ${req.changes.length}x` : ', no reschedules'}` +
            `${overdue.overdue ? ' [OVERDUE]' : ''}.`
        );
        lines.push(
          `Tasks (${allTasks.length}): ${activeTasks.length} active, ${blockedTasks.length} blocked, ${doneTasks.length} done.` +
            (blockedTasks.length > 0
              ? ` Blocked: ${blockedTasks.slice(0, 2).map(b => `${b.task.id} ${b.task.title}`).join('; ')}.`
              : '')
        );
        if (events.length > 0) {
          lines.push(`Recent activity: ${events.slice(0, 2).map(e => `[${e.type}] ${e.label}`).join('; ')}.`);
        }
        if (hostArtifacts.length > 0) {
          lines.push(
            `Local host trace (${hostArtifacts.length}, not official completion): ${hostArtifacts
              .slice(-2)
              .map(a => `${a.targetId !== req.id ? `[${a.targetId}] ` : ''}${a.label}`)
              .join('; ')}.`
          );
        }
      } else {
        lines.push(
          `【${req.id}】${req.title}（${lifecycleLabel(req.lifecycle, false)}${overdue.overdue ? '·已超期' : ''}）：当前计划 ${req.currentPlan}，原始计划 ${req.originalPlan}${
            req.changes.length > 0 ? `，累计改期 ${req.changes.length} 次` : '，未改期'
          }。`
        );
        const taskSummary =
          allTasks.length > 0
            ? `任务共 ${allTasks.length} 项：进行中 ${activeTasks.length}、阻塞 ${blockedTasks.length}、已完成 ${doneTasks.length}` +
              (blockedTasks.length > 0
                ? `；阻塞项：${blockedTasks.slice(0, 2).map(b => `${b.task.title}（${ownerNames(b.task.ownerIds)}）`).join('、')}`
                : activeTasks.length > 0
                  ? `；当前推进：${activeTasks.slice(0, 2).map(a => `${a.task.title}（${ownerNames(a.task.ownerIds)}）`).join('、')}`
                  : '')
            : '当前需求下暂无已拆分的任务节点';
        lines.push(`${taskSummary}。`);
        if (req.changes.length > 0) {
          const lastChange = req.changes[req.changes.length - 1];
          lines.push(
            `最近改期：${lastChange.prior} → ${lastChange.next}${lastChange.occurredAt ? `（${lastChange.occurredAt.slice(0, 10)}）` : ''}${
              lastChange.basis?.label ? ` · ${lastChange.basis.label}` : ''
            }。`
          );
        }
        if (events.length > 0) {
          lines.push(`近期代码/交付动态：${events.slice(0, 2).map(e => `[${e.type}] ${e.label}`).join('；')}。`);
        }
        if (hostArtifacts.length > 0) {
          lines.push(
            `本机执行痕迹（共 ${hostArtifacts.length} 条，含子任务，仅本地参考）：${hostArtifacts
              .slice(-2)
              .map(a => `${a.targetId !== req.id ? `[${a.targetId}] ` : ''}${a.label}`)
              .join('；')}。`
          );
        }
      }

      const highlights: AskMapHighlight[] = [
        Object.freeze({
          kind: 'requirement',
          id: req.id,
          requirementId: req.id,
          title: req.title,
          badge: overdue.overdue ? (isEn ? 'Overdue' : '已超期') : lifecycleLabel(req.lifecycle, isEn)
        }),
        ...blockedTasks.slice(0, 2).map(b =>
          Object.freeze({
            kind: 'task' as const,
            id: b.task.id,
            requirementId: req.id,
            title: b.task.title,
            badge: taskStateLabel(b.task.state, isEn)
          })
        ),
        ...activeTasks.slice(0, 2).map(a =>
          Object.freeze({
            kind: 'task' as const,
            id: a.task.id,
            requirementId: req.id,
            title: a.task.title,
            badge: taskStateLabel(a.task.state, isEn)
          })
        ),
        ...docs.slice(0, 1).map(d =>
          Object.freeze({
            kind: 'document' as const,
            id: d.id,
            requirementId: req.id,
            title: d.title,
            badge: d.version
          })
        ),
        ...events.slice(0, 1).map(ev =>
          Object.freeze({
            kind: 'event' as const,
            id: ev.id,
            requirementId: req.id,
            title: ev.label,
            badge: ev.type
          })
        )
      ];

      return finalize(
        lines,
        highlights,
        Object.freeze({
          kind: 'focus-target' as const,
          target: Object.freeze({ kind: 'requirement' as const, id: req.id }),
          openInspector: false,
          label: isEn ? `Focused ${req.title}` : `已聚焦 ${req.title}`
        })
      );
    }

    if (matched.kind === 'task') {
      const req = snapshot.requirements.find(r => r.id === matched.requirementId)!;
      const phase = req.phases.find(p => p.tasks.some(t => t.id === matched.id))!;
      const task = phase.tasks.find(t => t.id === matched.id)!;
      const events = snapshot.events
        .filter(ev => ev.objectId === task.id || ev.requirementId === req.id)
        .sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''));
      const hostArtifacts = (snapshot.hostArtifacts ?? []).filter(
        a => a.targetId === task.id || a.targetId === req.id
      );

      const lines = isEn
        ? [
            `Task ${task.id} · ${task.title} (${taskStateLabel(task.state, true)}), under ${req.id} ${req.title} / ${phase.title}.`,
            `Owner: ${ownerNames(task.ownerIds)}; planned: ${task.plannedDate ?? 'unknown'}${task.actualDate ? `, actual: ${task.actualDate}` : ''}.`,
            ...(events.length > 0 ? [`Recent activity: ${events.slice(0, 2).map(e => `[${e.type}] ${e.label}`).join('; ')}.`] : []),
            ...(hostArtifacts.length > 0 ? [`Local host trace: ${hostArtifacts.slice(-1)[0].label}.`] : [])
          ]
        : [
            `任务【${task.id}】${task.title}（${taskStateLabel(task.state, false)}），隶属需求 ${req.id} · ${req.title}（阶段：${phase.title}）。`,
            `负责人：${ownerNames(task.ownerIds)}；计划日期：${task.plannedDate ?? '未知'}${task.actualDate ? `，实际完成：${task.actualDate}` : ''}。`,
            `所属需求当前计划 ${req.currentPlan}（原始 ${req.originalPlan}${req.changes.length > 0 ? `，改期 ${req.changes.length} 次` : ''}）。`,
            ...(events.length > 0 ? [`近期关联动态：${events.slice(0, 2).map(e => `[${e.type}] ${e.label}`).join('；')}。`] : []),
            ...(hostArtifacts.length > 0 ? [`本机执行痕迹：${hostArtifacts.slice(-1)[0].label}。`] : [])
          ];

      const highlights: AskMapHighlight[] = [
        Object.freeze({
          kind: 'task',
          id: task.id,
          requirementId: req.id,
          title: task.title,
          badge: taskStateLabel(task.state, isEn)
        }),
        Object.freeze({
          kind: 'requirement',
          id: req.id,
          requirementId: req.id,
          title: req.title,
          badge: req.currentPlan
        }),
        ...events.slice(0, 2).map(e =>
          Object.freeze({ kind: 'event' as const, id: e.id, requirementId: req.id, title: e.label, badge: e.type })
        )
      ];

      return finalize(
        lines,
        highlights,
        Object.freeze({
          kind: 'focus-target' as const,
          target: Object.freeze({ kind: 'task' as const, id: task.id, req: req.id }),
          openInspector: false,
          label: isEn ? `Focused ${task.title}` : `已聚焦 ${task.title}`
        })
      );
    }

    if (matched.kind === 'standalone-task') {
      const st = allStandalone.find(t => t.id === matched.id)!;
      const hostArtifacts = (snapshot.hostArtifacts ?? []).filter(a => a.targetId === st.id);
      const lines = isEn
        ? [
            `Standalone task ${st.id} · ${st.title} (${taskStateLabel(st.state, true)}${st.taskType ? `, ${st.taskType}` : ''}).`,
            `Owner: ${ownerNames(st.ownerIds)}; planned: ${st.plannedDate ?? 'unknown'}${st.actualDate ? `, actual: ${st.actualDate}` : ''}.`,
            ...(hostArtifacts.length > 0 ? [`Local host trace: ${hostArtifacts.slice(-1)[0].label}.`] : [])
          ]
        : [
            `独立待办【${st.id}】${st.title}（${taskStateLabel(st.state, false)}${st.taskType ? ` · ${st.taskType}` : ''}）。`,
            `负责人：${ownerNames(st.ownerIds)}；计划日期：${st.plannedDate ?? '未知'}${st.actualDate ? `，实际完成：${st.actualDate}` : ''}。`,
            ...(hostArtifacts.length > 0 ? [`本机执行痕迹：${hostArtifacts.slice(-1)[0].label}。`] : [])
          ];
      return finalize(
        lines,
        [
          Object.freeze({
            kind: 'standalone-task',
            id: st.id,
            title: st.title,
            badge: taskStateLabel(st.state, isEn)
          })
        ],
        Object.freeze({
          kind: 'open-standalone' as const,
          taskId: st.id,
          label: isEn ? `Opened standalone task ${st.title}` : `已打开独立待办 ${st.title}`
        })
      );
    }

    const doc = snapshot.documents.find(d => d.id === matched.id)!;
    const linkedReqs = snapshot.requirements.filter(r => doc.links.includes(r.id));
    const lines = isEn
      ? [
          `Document ${doc.id} · ${doc.title} (${doc.kind} ${doc.version}${doc.updatedAt ? `, updated ${doc.updatedAt.slice(0, 10)}` : ''}).`,
          linkedReqs.length > 0
            ? `Linked requirements: ${linkedReqs.slice(0, 3).map(r => `${r.id} ${r.title}`).join('; ')}.`
            : 'No linked requirements found in current authorized view.'
        ]
      : [
          `文档【${doc.id}】${doc.title}（${doc.kind} · ${doc.version}${doc.updatedAt ? `，更新于 ${doc.updatedAt.slice(0, 10)}` : ''}）。`,
          linkedReqs.length > 0
            ? `关联需求：${linkedReqs.slice(0, 3).map(r => `${r.id} ${r.title}`).join('、')}。`
            : '当前视图中未找到与该文档直接关联的需求。'
        ];
    const highlights: AskMapHighlight[] = [
      Object.freeze({
        kind: 'document',
        id: doc.id,
        ...(linkedReqs[0] ? { requirementId: linkedReqs[0].id } : {}),
        title: doc.title,
        badge: doc.version
      }),
      ...linkedReqs.slice(0, 3).map(r =>
        Object.freeze({ kind: 'requirement' as const, id: r.id, requirementId: r.id, title: r.title, badge: r.currentPlan })
      )
    ];
    return finalize(
      lines,
      highlights,
      Object.freeze({
        kind: 'focus-target' as const,
        target: Object.freeze({
          kind: 'document' as const,
          id: doc.id,
          ...(linkedReqs[0] ? { req: linkedReqs[0].id } : {})
        }),
        openInspector: false,
        label: isEn ? `Focused ${doc.title}` : `已聚焦 ${doc.title}`
      })
    );
  };

  // 1a) High-confidence explicit ID / exact title / focused pronoun entity match
  const matched = matchEntityInPrompt(snapshot, prompt, input.focusedReqId);
  if (matched && matched.score >= 80) {
    return renderMatchedEntity(matched);
  }

  // 1b) (d) Freeze / Release-Window / Holiday Calendar Days ("封版/封网/发布窗口/节假日")
  if (ASK_CALENDAR_WINDOW_RE.test(prompt)) {
    const calDays = resolveCalendarDays(snapshot);
    const freezeDays = calDays.filter(d => FREEZE_DAY_RE.test(d.label));
    const releaseDays = calDays.filter(d => RELEASE_WINDOW_DAY_RE.test(d.label));
    const holidayDays = calDays.filter(d => d.kind === 'holiday' && !FREEZE_DAY_RE.test(d.label));
    const workdayDays = calDays.filter(d => d.kind === 'workday' && !RELEASE_WINDOW_DAY_RE.test(d.label));

    const freezeDateSet = new Set(freezeDays.map(d => d.date));
    const conflictingReqs = snapshot.requirements.filter(
      r => r.lifecycle === 'active' && freezeDateSet.has(r.currentPlan)
    );

    const lines: string[] = [];
    if (calDays.length === 0) {
      lines.push(
        isEn
          ? 'No freeze windows, release windows, or calendar exceptions are configured in the current view.'
          : '当前已授权视图中暂未配置封版/封网窗口、发布窗口或特殊工作日历。'
      );
    } else if (isEn) {
      lines.push(
        `Calendar windows (${calDays.length} day(s)): ${freezeDays.length} freeze day(s), ${releaseDays.length} release-window day(s), ${holidayDays.length} holiday(s), ${workdayDays.length} make-up workday(s).`
      );
      if (freezeDays.length > 0) {
        lines.push(`Freeze: ${freezeDays.slice(0, 4).map(d => `${d.date} (${d.label})`).join('; ')}.`);
      }
      if (releaseDays.length > 0) {
        lines.push(`Release windows: ${releaseDays.slice(0, 4).map(d => `${d.date} (${d.label})`).join('; ')}.`);
      }
      if (conflictingReqs.length > 0) {
        lines.push(
          `Freeze conflict: ${conflictingReqs.map(r => `${r.id} ${r.title} (${r.currentPlan})`).join('; ')} lands on a freeze day!`
        );
      }
    } else {
      lines.push(
        `日历与窗口汇总：封网/封版 ${freezeDays.length} 天、发布窗口 ${releaseDays.length} 天、法定休假 ${holidayDays.length} 天、调休上班 ${workdayDays.length} 天。`
      );
      if (freezeDays.length > 0) {
        lines.push(`封网/封版日期：${freezeDays.slice(0, 4).map(d => `${d.date}（${d.label}）`).join('、')}。`);
      }
      if (releaseDays.length > 0) {
        lines.push(`发布窗口日期：${releaseDays.slice(0, 4).map(d => `${d.date}（${d.label}）`).join('、')}。`);
      }
      if (freezeDays.length === 0 && releaseDays.length === 0 && (holidayDays.length > 0 || workdayDays.length > 0)) {
        lines.push(
          `近期节假日/调休：${[...holidayDays, ...workdayDays]
            .slice(0, 4)
            .map(d => `${d.date}（${d.label}）`)
            .join('、')}。`
        );
      }
      if (conflictingReqs.length > 0) {
        lines.push(
          `封网冲突提醒：${conflictingReqs.map(r => `${r.id} ${r.title}（计划 ${r.currentPlan}）`).join('、')} 落在封网期内！`
        );
      }
    }

    const highlights: AskMapHighlight[] = conflictingReqs.slice(0, 6).map(r =>
      Object.freeze({
        kind: 'requirement' as const,
        id: r.id,
        requirementId: r.id,
        title: r.title,
        badge: isEn ? `Freeze ${r.currentPlan}` : `封网冲突 · ${r.currentPlan}`
      })
    );

    return finalize(
      lines,
      highlights,
      conflictingReqs[0]
        ? Object.freeze({
            kind: 'focus-target' as const,
            target: Object.freeze({ kind: 'requirement' as const, id: conflictingReqs[0].id }),
            openInspector: false,
            label: isEn ? `Focused ${conflictingReqs[0].title}` : `已定位封网冲突需求 ${conflictingReqs[0].title}`
          })
        : Object.freeze({ kind: 'none' as const })
    );
  }

  // 1c) (c) Build / CI Failures ("构建失败 / Jenkins / CI")
  if (ASK_BUILD_CI_RE.test(prompt)) {
    const buildEvents = snapshot.events
      .filter(
        ev =>
          ev.type === 'delivery-build' ||
          ev.type === 'test-failed' ||
          ev.type === 'test-passed' ||
          /jenkins|ci|build/i.test(ev.source ?? '')
      )
      .sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''));
    const failedBuilds = buildEvents.filter(
      ev => ev.type === 'test-failed' || BUILD_FAIL_LABEL_RE.test(ev.label)
    );
    const succeededBuilds = buildEvents.filter(ev => !failedBuilds.includes(ev));

    const lines: string[] = [];
    if (buildEvents.length === 0) {
      lines.push(
        isEn
          ? 'No CI/Jenkins build or verification events observed in the current authorized view.'
          : '当前已授权视图中暂未观测到 Jenkins / CI 构建流水线记录。'
      );
    } else if (isEn) {
      lines.push(
        `CI / Build status: ${failedBuilds.length} failed build(s), ${succeededBuilds.length} passing/other build(s) (${buildEvents.length} total).`
      );
      for (const fb of failedBuilds.slice(0, 3)) {
        lines.push(
          `- FAILED: ${fb.label}${fb.requirementId ? ` [${fb.requirementId}]` : ''}${fb.at ? ` (${fb.at.slice(0, 16)})` : ''}`
        );
      }
      if (failedBuilds.length === 0) {
        for (const okB of succeededBuilds.slice(0, 2)) {
          lines.push(`- ${okB.label}${okB.requirementId ? ` [${okB.requirementId}]` : ''}`);
        }
      }
    } else {
      lines.push(
        `构建与流水线状态：共观测到 ${buildEvents.length} 次构建，其中失败/异常 ${failedBuilds.length} 次，正常/其他 ${succeededBuilds.length} 次。`
      );
      for (const fb of failedBuilds.slice(0, 3)) {
        lines.push(
          `- 失败构建：${fb.label}${fb.requirementId ? `（关联 ${fb.requirementId}）` : ''}${fb.at ? ` · ${fb.at.slice(0, 16)}` : ''}`
        );
      }
      if (failedBuilds.length === 0) {
        for (const okB of succeededBuilds.slice(0, 2)) {
          lines.push(`- 最近构建：${okB.label}${okB.requirementId ? `（关联 ${okB.requirementId}）` : ''}`);
        }
      }
    }

    const targetEvents = failedBuilds.length > 0 ? failedBuilds : buildEvents;
    const highlights: AskMapHighlight[] = targetEvents.slice(0, 6).map(ev =>
      Object.freeze({
        kind: 'event' as const,
        id: ev.id,
        ...(ev.requirementId ? { requirementId: ev.requirementId } : {}),
        title: ev.label,
        badge: failedBuilds.includes(ev) ? (isEn ? 'Failed' : '构建失败') : ev.type
      })
    );

    const primaryFailed = failedBuilds[0];
    const mapAction: AskMapAction = primaryFailed?.requirementId
      ? Object.freeze({
          kind: 'focus-target' as const,
          target: Object.freeze({
            kind: 'event' as const,
            id: primaryFailed.id,
            req: primaryFailed.requirementId
          }),
          openInspector: false,
          label: isEn ? `Focused failed build ${primaryFailed.label}` : `已定位失败构建 ${primaryFailed.label}`
        })
      : failedBuilds.length > 0
        ? Object.freeze({
            kind: 'apply-scope' as const,
            scope: 'risk' as const,
            label: isEn ? 'Highlighted build failures' : '已高亮构建风险'
          })
        : Object.freeze({ kind: 'none' as const });

    return finalize(lines, highlights, mapAction);
  }

  // 1d) (a) Person / Owner Workload ("谁负责什么 / 张三手里有几个任务")
  const mentionedPerson = !ASK_MINE_RE.test(prompt) ? matchPersonInPrompt(snapshot, prompt) : undefined;
  if (
    (mentionedPerson && (ASK_PERSON_QUESTION_RE.test(prompt) || ASK_WORKLOAD_RE.test(prompt) || !matched)) ||
    ASK_WORKLOAD_RE.test(prompt)
  ) {
    if (mentionedPerson) {
      const personReqTasks = snapshot.requirements.flatMap(r =>
        r.phases.flatMap(p =>
          p.tasks
            .filter(t => t.ownerIds.includes(mentionedPerson.id))
            .map(t => ({ req: r, task: t }))
        )
      );
      const personStandalone = allStandalone.filter(st => st.ownerIds.includes(mentionedPerson.id));
      const openReqTasks = personReqTasks.filter(x => x.task.state !== 'done' && x.task.state !== 'cancelled');
      const blockedReqTasks = personReqTasks.filter(x => x.task.state === 'blocked');
      const openSt = personStandalone.filter(st => st.state !== 'done' && st.state !== 'cancelled');
      const totalCount = personReqTasks.length + personStandalone.length;
      const openTotal = openReqTasks.length + openSt.length;
      const reqCount = new Set(personReqTasks.map(x => x.req.id)).size;

      const lines: string[] = [];
      if (totalCount === 0) {
        lines.push(
          isEn
            ? `${mentionedPerson.name} currently has 0 assigned tasks or standalone todos in the authorized view.`
            : `${mentionedPerson.name} 当前在已授权视图中共有 0 项关联任务或独立待办。`
        );
      } else if (isEn) {
        lines.push(
          `${mentionedPerson.name} has ${openTotal} open task(s) (${totalCount} total across ${reqCount} requirement(s) + ${personStandalone.length} standalone, ${blockedReqTasks.length} blocked).`
        );
        for (const x of openReqTasks.slice(0, 3)) {
          lines.push(`- ${x.task.id} ${x.task.title} [${x.req.id}, ${taskStateLabel(x.task.state, true)}]`);
        }
        for (const st of openSt.slice(0, Math.max(0, 3 - openReqTasks.length))) {
          lines.push(`- ${st.id} ${st.title} [standalone, ${taskStateLabel(st.state, true)}]`);
        }
      } else {
        lines.push(
          `${mentionedPerson.name} 手里共有 ${totalCount} 项任务（未完成 ${openTotal} 项、阻塞 ${blockedReqTasks.length} 项，涉及 ${reqCount} 个需求及 ${personStandalone.length} 项独立待办）。`
        );
        for (const x of (openReqTasks.length > 0 ? openReqTasks : personReqTasks).slice(0, 3)) {
          lines.push(
            `- ${x.task.id} ${x.task.title}（${x.req.id} · ${taskStateLabel(x.task.state, false)}${
              x.task.plannedDate ? ` · ${x.task.plannedDate}` : ''
            }）`
          );
        }
        if (openReqTasks.length < 3) {
          for (const st of (openSt.length > 0 ? openSt : personStandalone).slice(0, 3 - openReqTasks.length)) {
            lines.push(
              `- ${st.id} ${st.title}（独立待办 · ${taskStateLabel(st.state, false)}${
                st.plannedDate ? ` · ${st.plannedDate}` : ''
              }）`
            );
          }
        }
      }

      const highlights: AskMapHighlight[] = [
        ...(openReqTasks.length > 0 ? openReqTasks : personReqTasks).slice(0, 4).map(x =>
          Object.freeze({
            kind: 'task' as const,
            id: x.task.id,
            requirementId: x.req.id,
            title: x.task.title,
            badge: `${mentionedPerson.name} · ${taskStateLabel(x.task.state, isEn)}`
          })
        ),
        ...(openSt.length > 0 ? openSt : personStandalone).slice(0, 2).map(st =>
          Object.freeze({
            kind: 'standalone-task' as const,
            id: st.id,
            title: st.title,
            badge: `${mentionedPerson.name} · ${taskStateLabel(st.state, isEn)}`
          })
        )
      ];

      const primaryHit = openReqTasks[0] ?? personReqTasks[0];
      return finalize(
        lines,
        highlights,
        primaryHit
          ? Object.freeze({
              kind: 'focus-target' as const,
              target: Object.freeze({ kind: 'task' as const, id: primaryHit.task.id, req: primaryHit.req.id }),
              openInspector: false,
              label: isEn ? `Focused ${mentionedPerson.name}'s work` : `已聚焦 ${mentionedPerson.name} 负责的任务`
            })
          : openSt[0]
            ? Object.freeze({
                kind: 'open-standalone' as const,
                taskId: openSt[0].id,
                label: isEn ? `Opened ${mentionedPerson.name}'s todo` : `已打开 ${mentionedPerson.name} 的独立待办`
              })
            : Object.freeze({ kind: 'none' as const })
      );
    }

    // Team-wide owner workload summary ("谁负责什么 / 人员负载")
    const workloadByOwner = new Map<
      string,
      { name: string; open: number; blocked: number; done: number; sampleReqs: Set<string>; sampleTask?: { reqId: string; taskId: string; title: string; state: string } }
    >();
    const ensureBucket = (ownerId: string) => {
      const name = peopleById.get(ownerId) ?? ownerId;
      let b = workloadByOwner.get(ownerId);
      if (!b) {
        b = { name, open: 0, blocked: 0, done: 0, sampleReqs: new Set() };
        workloadByOwner.set(ownerId, b);
      }
      return b;
    };

    let unassignedOpen = 0;
    for (const r of snapshot.requirements) {
      for (const p of r.phases) {
        for (const t of p.tasks) {
          if (t.ownerIds.length === 0) {
            if (t.state !== 'done' && t.state !== 'cancelled') unassignedOpen += 1;
            continue;
          }
          for (const oid of t.ownerIds) {
            const b = ensureBucket(oid);
            b.sampleReqs.add(r.id);
            if (t.state === 'done') b.done += 1;
            else if (t.state !== 'cancelled') {
              b.open += 1;
              if (t.state === 'blocked') b.blocked += 1;
              if (!b.sampleTask || t.state === 'blocked') {
                b.sampleTask = { reqId: r.id, taskId: t.id, title: t.title, state: t.state };
              }
            }
          }
        }
      }
    }
    for (const st of allStandalone) {
      if (st.ownerIds.length === 0) {
        if (st.state !== 'done' && st.state !== 'cancelled') unassignedOpen += 1;
        continue;
      }
      for (const oid of st.ownerIds) {
        const b = ensureBucket(oid);
        if (st.state === 'done') b.done += 1;
        else if (st.state !== 'cancelled') {
          b.open += 1;
          if (st.state === 'blocked') b.blocked += 1;
        }
      }
    }

    const sortedOwners = [...workloadByOwner.values()].sort(
      (a, b) => (b.open - a.open) || (b.blocked - a.blocked) || (b.done - a.done) || a.name.localeCompare(b.name)
    );
    const lines: string[] = [];
    if (sortedOwners.length === 0) {
      lines.push(
        isEn
          ? `No owner assignments recorded yet (${unassignedOpen} unassigned open task(s)).`
          : `当前视图中暂未记录明确负责人（未分配待办任务 ${unassignedOpen} 项）。`
      );
    } else if (isEn) {
      lines.push(
        `Owner workload across ${sortedOwners.length} member(s)${unassignedOpen > 0 ? ` (+${unassignedOpen} unassigned)` : ''}:`
      );
      for (const o of sortedOwners.slice(0, 4)) {
        lines.push(
          `- ${o.name}: ${o.open} open${o.blocked > 0 ? ` (${o.blocked} blocked)` : ''}, ${o.done} done${
            o.sampleReqs.size > 0 ? ` [${[...o.sampleReqs].slice(0, 2).join(', ')}]` : ''
          }`
        );
      }
    } else {
      lines.push(
        `团队负责人负载分布（共 ${sortedOwners.length} 位成员${unassignedOpen > 0 ? `，另有未分配任务 ${unassignedOpen} 项` : ''}）：`
      );
      for (const o of sortedOwners.slice(0, 4)) {
        lines.push(
          `- ${o.name}：待完成 ${o.open} 项${o.blocked > 0 ? `（阻塞 ${o.blocked} 项）` : ''}、已完成 ${o.done} 项${
            o.sampleReqs.size > 0 ? `（涉及 ${[...o.sampleReqs].slice(0, 2).join('、')}）` : ''
          }`
        );
      }
    }

    const highlights: AskMapHighlight[] = sortedOwners
      .filter(o => o.sampleTask !== undefined)
      .slice(0, 6)
      .map(o =>
        Object.freeze({
          kind: 'task' as const,
          id: o.sampleTask!.taskId,
          requirementId: o.sampleTask!.reqId,
          title: o.sampleTask!.title,
          badge: `${o.name} (${o.open})`
        })
      );

    return finalize(lines, highlights, Object.freeze({ kind: 'none' as const }));
  }

  // 1e) (b) Date Window Queries ("本周/下周/近期交付/今天交付")
  if (
    ASK_TODAY_DUE_RE.test(prompt) ||
    ASK_THIS_WEEK_RE.test(prompt) ||
    ASK_NEXT_WEEK_RE.test(prompt) ||
    ASK_UPCOMING_WINDOW_RE.test(prompt)
  ) {
    let winStart = todayDate;
    let winEnd = addIsoDays(todayDate, 14);
    let winLabelZh = '近期（未来 14 天）';
    let winLabelEn = 'Upcoming 14 days';

    if (ASK_TODAY_DUE_RE.test(prompt)) {
      winStart = todayDate;
      winEnd = todayDate;
      winLabelZh = `今日 (${todayDate})`;
      winLabelEn = `Today (${todayDate})`;
    } else if (ASK_THIS_WEEK_RE.test(prompt)) {
      const range = computeIsoWeekRange(todayDate, 0);
      winStart = range.start;
      winEnd = range.end;
      winLabelZh = `本周 (${winStart} ~ ${winEnd})`;
      winLabelEn = `This week (${winStart} .. ${winEnd})`;
    } else if (ASK_NEXT_WEEK_RE.test(prompt)) {
      const range = computeIsoWeekRange(todayDate, 1);
      winStart = range.start;
      winEnd = range.end;
      winLabelZh = `下周 (${winStart} ~ ${winEnd})`;
      winLabelEn = `Next week (${winStart} .. ${winEnd})`;
    }

    const inWin = (d: string | undefined): boolean =>
      Boolean(d && ISO_DATE_RE.test(d) && d.slice(0, 10) >= winStart && d.slice(0, 10) <= winEnd);

    const winReqs = snapshot.requirements
      .filter(r => inWin(r.currentPlan))
      .sort((a, b) => a.currentPlan.localeCompare(b.currentPlan));
    const winTasks = snapshot.requirements
      .flatMap(r =>
        r.phases.flatMap(p =>
          p.tasks
            .filter(t => t.state !== 'done' && t.state !== 'cancelled' && inWin(t.plannedDate))
            .map(t => ({ req: r, task: t }))
        )
      )
      .sort((a, b) => (a.task.plannedDate ?? '').localeCompare(b.task.plannedDate ?? ''));
    const winStandalone = openStandalone
      .filter(st => inWin(st.plannedDate))
      .sort((a, b) => (a.plannedDate ?? '').localeCompare(b.plannedDate ?? ''));
    const winFreeze = resolveCalendarDays(snapshot).filter(
      d => inWin(d.date) && FREEZE_DAY_RE.test(d.label)
    );

    const lines: string[] = [];
    if (winReqs.length === 0 && winTasks.length === 0 && winStandalone.length === 0) {
      lines.push(
        isEn
          ? `${winLabelEn}: no scheduled requirement deliveries or open task deadlines in this window.`
          : `${winLabelZh}内暂无计划交付的需求或到期任务。`
      );
    } else if (isEn) {
      lines.push(
        `${winLabelEn}: ${winReqs.length} requirement delivery(s), ${winTasks.length} open task(s), ${winStandalone.length} standalone todo(s).`
      );
      if (winReqs.length > 0) {
        lines.push(
          `Deliveries: ${winReqs.slice(0, 3).map(r => `${r.id} ${r.title} (${r.currentPlan})`).join('; ')}.`
        );
      }
      if (winTasks.length > 0) {
        lines.push(
          `Tasks due: ${winTasks.slice(0, 3).map(x => `${x.task.id} ${x.task.title} (${x.task.plannedDate})`).join('; ')}.`
        );
      }
    } else {
      lines.push(
        `${winLabelZh}交付排期：计划交付需求 ${winReqs.length} 个、待完成阶段任务 ${winTasks.length} 项、独立待办 ${winStandalone.length} 项。`
      );
      if (winReqs.length > 0) {
        lines.push(
          `需求交付：${winReqs.slice(0, 3).map(r => `${r.id} ${r.title}（${r.currentPlan}）`).join('、')}。`
        );
      }
      if (winTasks.length > 0) {
        lines.push(
          `到期任务：${winTasks.slice(0, 3).map(x => `${x.task.title}（${x.req.id} · ${x.task.plannedDate}）`).join('、')}。`
        );
      }
      if (winStandalone.length > 0 && winReqs.length === 0) {
        lines.push(
          `到期独立待办：${winStandalone.slice(0, 3).map(st => `${st.id} ${st.title}（${st.plannedDate}）`).join('、')}。`
        );
      }
    }
    if (winFreeze.length > 0) {
      lines.push(
        isEn
          ? `Note: window overlaps ${winFreeze.length} freeze day(s) (${winFreeze.slice(0, 3).map(d => d.date).join(', ')}).`
          : `窗口提醒：该时段包含 ${winFreeze.length} 天封网期（${winFreeze.slice(0, 3).map(d => `${d.date} ${d.label}`).join('、')}）。`
      );
    }

    const highlights: AskMapHighlight[] = [
      ...winReqs.slice(0, 4).map(r =>
        Object.freeze({
          kind: 'requirement' as const,
          id: r.id,
          requirementId: r.id,
          title: r.title,
          badge: r.currentPlan
        })
      ),
      ...winTasks.slice(0, 2).map(x =>
        Object.freeze({
          kind: 'task' as const,
          id: x.task.id,
          requirementId: x.req.id,
          title: x.task.title,
          badge: x.task.plannedDate
        })
      ),
      ...winStandalone.slice(0, 2).map(st =>
        Object.freeze({
          kind: 'standalone-task' as const,
          id: st.id,
          title: st.title,
          badge: st.plannedDate
        })
      )
    ];

    return finalize(
      lines,
      highlights,
      winReqs[0]
        ? Object.freeze({
            kind: 'focus-target' as const,
            target: Object.freeze({ kind: 'requirement' as const, id: winReqs[0].id }),
            openInspector: false,
            label: isEn ? `Focused ${winReqs[0].title}` : `已聚焦 ${winReqs[0].title}`
          })
        : Object.freeze({ kind: 'none' as const })
    );
  }

  // 1f) Fuzzy title entity match (when no specialized portfolio query took precedence)
  if (matched) {
    return renderMatchedEntity(matched);
  }

  // Compute portfolio risk metrics once (used by risk & overview branches)
  const overdueReqs = snapshot.requirements
    .map(r => ({ req: r, ...isRequirementOverdue(snapshot, r, todayDate) }))
    .filter(x => x.overdue);
  const blockedPhaseTasks = snapshot.requirements.flatMap(r =>
    r.phases.flatMap(p =>
      p.tasks
        .filter(t => t.state === 'blocked')
        .map(t => ({ req: r, task: t }))
    )
  );
  const blockedStandalone = allStandalone.filter(
    t =>
      t.state === 'blocked' ||
      (t.state !== 'done' &&
        t.state !== 'cancelled' &&
        t.plannedDate &&
        ISO_DATE_RE.test(t.plannedDate) &&
        t.plannedDate.slice(0, 10) < todayDate)
  );
  const failedBuildEvents = snapshot.events.filter(
    ev =>
      (ev.type === 'delivery-build' || ev.type === 'test-failed') &&
      (ev.type === 'test-failed' || BUILD_FAIL_LABEL_RE.test(ev.label))
  );

  // 2) Risk / overdue / blocked / delay queries
  if (ASK_RISK_RE.test(prompt)) {
    const lines: string[] = [];
    const highlights: AskMapHighlight[] = [];
    if (
      overdueReqs.length === 0 &&
      blockedPhaseTasks.length === 0 &&
      blockedStandalone.length === 0 &&
      failedBuildEvents.length === 0
    ) {
      const rescheduled = snapshot.requirements.filter(r => r.lifecycle === 'active' && r.changes.length > 0);
      if (isEn) {
        lines.push('No overdue requirements, blocked tasks, or failed builds in the current authorized view.');
        if (rescheduled.length > 0) {
          lines.push(
            `Watchlist: ${rescheduled.length} active requirement(s) were rescheduled (${rescheduled
              .slice(0, 2)
              .map(r => `${r.id} → ${r.currentPlan}`)
              .join(', ')}).`
          );
        }
      } else {
        lines.push('当前已授权视图中暂无超期需求、阻塞任务或失败构建。');
        if (rescheduled.length > 0) {
          lines.push(
            `重点关注：有 ${rescheduled.length} 个进行中需求发生过改期（${rescheduled
              .slice(0, 2)
              .map(r => `${r.id} 现计划 ${r.currentPlan}`)
              .join('、')}）。`
          );
        }
      }
      for (const r of rescheduled.slice(0, 4)) {
        highlights.push(
          Object.freeze({
            kind: 'requirement',
            id: r.id,
            requirementId: r.id,
            title: r.title,
            badge: isEn ? `${r.changes.length}x rescheduled` : `改期 ${r.changes.length} 次`
          })
        );
      }
    } else {
      if (isEn) {
        lines.push(
          `Risk overview: ${overdueReqs.length} overdue requirement(s), ${blockedPhaseTasks.length} blocked task(s), ${blockedStandalone.length} standalone risk(s)${
            failedBuildEvents.length > 0 ? `, ${failedBuildEvents.length} failed build(s)` : ''
          }.`
        );
        if (overdueReqs.length > 0) {
          lines.push(`Overdue: ${overdueReqs.slice(0, 3).map(x => `${x.req.id} ${x.req.title} (plan ${x.req.currentPlan})`).join('; ')}.`);
        }
        if (blockedPhaseTasks.length > 0) {
          lines.push(`Blocked tasks: ${blockedPhaseTasks.slice(0, 3).map(x => `${x.task.id} ${x.task.title} [${x.req.id}]`).join('; ')}.`);
        }
        if (failedBuildEvents.length > 0) {
          lines.push(`Failed builds: ${failedBuildEvents.slice(0, 2).map(e => e.label).join('; ')}.`);
        }
      } else {
        lines.push(
          `当前风险汇总：超期需求 ${overdueReqs.length} 个、阻塞任务 ${blockedPhaseTasks.length} 项${
            blockedStandalone.length > 0 ? `、风险独立待办 ${blockedStandalone.length} 项` : ''
          }${failedBuildEvents.length > 0 ? `、失败构建 ${failedBuildEvents.length} 次` : ''}。`
        );
        if (overdueReqs.length > 0) {
          lines.push(`超期需求：${overdueReqs.slice(0, 3).map(x => `${x.req.id} ${x.req.title}（计划 ${x.req.currentPlan}）`).join('、')}。`);
        }
        if (blockedPhaseTasks.length > 0) {
          lines.push(
            `阻塞任务：${blockedPhaseTasks.slice(0, 3).map(x => `${x.task.title}（${x.req.id} · ${ownerNames(x.task.ownerIds)}）`).join('、')}。`
          );
        }
        if (failedBuildEvents.length > 0) {
          lines.push(`失败构建：${failedBuildEvents.slice(0, 2).map(e => e.label).join('；')}。`);
        }
        if (blockedStandalone.length > 0) {
          lines.push(`独立待办风险：${blockedStandalone.slice(0, 2).map(t => `${t.id} ${t.title}`).join('、')}。`);
        }
      }
      for (const x of overdueReqs.slice(0, 3)) {
        highlights.push(
          Object.freeze({ kind: 'requirement', id: x.req.id, requirementId: x.req.id, title: x.req.title, badge: isEn ? 'Overdue' : '已超期' })
        );
      }
      for (const x of blockedPhaseTasks.slice(0, 2)) {
        highlights.push(
          Object.freeze({ kind: 'task', id: x.task.id, requirementId: x.req.id, title: x.task.title, badge: isEn ? 'Blocked' : '阻塞' })
        );
      }
      for (const fb of failedBuildEvents.slice(0, 1)) {
        highlights.push(
          Object.freeze({
            kind: 'event',
            id: fb.id,
            ...(fb.requirementId ? { requirementId: fb.requirementId } : {}),
            title: fb.label,
            badge: isEn ? 'Failed' : '构建失败'
          })
        );
      }
      for (const st of blockedStandalone.slice(0, 1)) {
        highlights.push(
          Object.freeze({
            kind: 'standalone-task',
            id: st.id,
            title: st.title,
            badge: st.state === 'blocked' ? (isEn ? 'Blocked' : '阻塞') : (isEn ? 'Overdue' : '超期')
          })
        );
      }
    }
    return finalize(
      lines,
      highlights,
      Object.freeze({
        kind: 'apply-scope' as const,
        scope: 'risk' as const,
        label: isEn ? 'Highlighted risks & blockers' : '已高亮风险与阻塞'
      })
    );
  }

  // 3) (e) Standalone todo queries
  if (ASK_STANDALONE_RE.test(prompt)) {
    const lines: string[] = [];
    if (allStandalone.length === 0) {
      lines.push(
        isEn
          ? 'There are currently no standalone tasks in the authorized view.'
          : '当前已授权视图中暂无独立待办任务。'
      );
    } else {
      const doneCount = allStandalone.length - openStandalone.length;
      if (isEn) {
        lines.push(`Standalone todos: ${openStandalone.length} open, ${doneCount} done (${allStandalone.length} total).`);
        for (const st of openStandalone.slice(0, 3)) {
          lines.push(`- ${st.id} ${st.title} [${taskStateLabel(st.state, true)}, ${ownerNames(st.ownerIds)}${st.plannedDate ? `, due ${st.plannedDate}` : ''}]`);
        }
      } else {
        lines.push(`独立待办共 ${allStandalone.length} 项：未完成 ${openStandalone.length} 项，已完成 ${doneCount} 项。`);
        for (const st of openStandalone.slice(0, 3)) {
          lines.push(
            `- ${st.id} ${st.title}（${taskStateLabel(st.state, false)} · ${ownerNames(st.ownerIds)}${
              st.plannedDate ? ` · 计划 ${st.plannedDate}` : ''
            }）`
          );
        }
      }
    }
    const highlights: AskMapHighlight[] = (openStandalone.length > 0 ? openStandalone : allStandalone)
      .slice(0, 6)
      .map(st =>
        Object.freeze({
          kind: 'standalone-task' as const,
          id: st.id,
          title: st.title,
          badge: st.plannedDate ? `${taskStateLabel(st.state, isEn)} · ${st.plannedDate}` : taskStateLabel(st.state, isEn)
        })
      );
    return finalize(
      lines,
      highlights,
      Object.freeze({
        kind: 'open-standalone' as const,
        ...(openStandalone[0] ? { taskId: openStandalone[0].id } : {}),
        label: isEn ? 'Opened standalone todos' : '已打开独立待办'
      })
    );
  }

  // 4) My work queries
  if (ASK_MINE_RE.test(prompt)) {
    const viewerIds = new Set<string>([subject.toLowerCase()]);
    if (viewerPersonId) viewerIds.add(viewerPersonId.toLowerCase());
    for (const p of snapshot.people) {
      if (
        p.id.toLowerCase() === subject.toLowerCase() ||
        p.name.toLowerCase() === subject.toLowerCase() ||
        (viewerPersonId && p.id.toLowerCase() === viewerPersonId.toLowerCase())
      ) {
        viewerIds.add(p.id.toLowerCase());
        viewerIds.add(p.name.toLowerCase());
      }
    }
    const isMine = (ownerIds: readonly string[]) =>
      ownerIds.some(oid => {
        const low = oid.toLowerCase();
        const nameLow = (peopleById.get(oid) ?? '').toLowerCase();
        return viewerIds.has(low) || Boolean(nameLow && viewerIds.has(nameLow));
      });

    const myTasks = snapshot.requirements.flatMap(r =>
      r.phases.flatMap(p => p.tasks.filter(t => isMine(t.ownerIds)).map(t => ({ req: r, task: t })))
    );
    const myStandalone = allStandalone.filter(st => isMine(st.ownerIds));
    const myReqIds = new Set(myTasks.map(x => x.req.id));
    const openMyTasks = myTasks.filter(x => x.task.state !== 'done' && x.task.state !== 'cancelled');
    const openMyStandalone = myStandalone.filter(st => st.state !== 'done' && st.state !== 'cancelled');

    const lines: string[] = [];
    if (myTasks.length === 0 && myStandalone.length === 0) {
      lines.push(
        isEn
          ? `No tasks directly assigned to ${subject} in the current view.`
          : `当前视图中暂未找到直接指派给 ${subject} 的任务或独立待办。`
      );
    } else if (isEn) {
      lines.push(
        `Assigned to ${subject}: ${openMyTasks.length} open requirement task(s) across ${myReqIds.size} requirement(s), plus ${openMyStandalone.length} open standalone todo(s).`
      );
      for (const x of openMyTasks.slice(0, 3)) {
        lines.push(`- ${x.task.id} ${x.task.title} [${x.req.id}, ${taskStateLabel(x.task.state, true)}]`);
      }
      if (openMyTasks.length < 3) {
        for (const st of openMyStandalone.slice(0, 3 - openMyTasks.length)) {
          lines.push(`- ${st.id} ${st.title} [standalone, ${taskStateLabel(st.state, true)}]`);
        }
      }
    } else {
      lines.push(
        `与 ${subject} 相关：${myReqIds.size} 个需求下有 ${openMyTasks.length} 项待完成任务，另有 ${openMyStandalone.length} 项未完成独立待办。`
      );
      for (const x of openMyTasks.slice(0, 3)) {
        lines.push(
          `- ${x.task.title}（${x.req.id} · ${taskStateLabel(x.task.state, false)}${
            x.task.plannedDate ? ` · ${x.task.plannedDate}` : ''
          }）`
        );
      }
      if (openMyTasks.length < 3) {
        for (const st of openMyStandalone.slice(0, 3 - openMyTasks.length)) {
          lines.push(
            `- ${st.title}（独立待办 · ${taskStateLabel(st.state, false)}${
              st.plannedDate ? ` · ${st.plannedDate}` : ''
            }）`
          );
        }
      }
    }

    const highlights: AskMapHighlight[] = [
      ...(openMyTasks.length > 0 ? openMyTasks : myTasks).slice(0, 4).map(x =>
        Object.freeze({
          kind: 'task' as const,
          id: x.task.id,
          requirementId: x.req.id,
          title: x.task.title,
          badge: taskStateLabel(x.task.state, isEn)
        })
      ),
      ...(openMyStandalone.length > 0 ? openMyStandalone : myStandalone).slice(0, 2).map(st =>
        Object.freeze({
          kind: 'standalone-task' as const,
          id: st.id,
          title: st.title,
          badge: taskStateLabel(st.state, isEn)
        })
      )
    ];

    return finalize(
      lines,
      highlights,
      Object.freeze({
        kind: 'apply-scope' as const,
        scope: 'mine' as const,
        label: isEn ? 'Filtered to my work' : '已筛选与我有关'
      })
    );
  }

  // 5) Recent changes / reschedules / updates queries
  if (ASK_RECENT_RE.test(prompt)) {
    const rescheduled = [...snapshot.requirements]
      .filter(r => r.changes.length > 0)
      .sort((a, b) => {
        const aAt = a.changes[a.changes.length - 1]?.occurredAt ?? '';
        const bAt = b.changes[b.changes.length - 1]?.occurredAt ?? '';
        return bAt.localeCompare(aAt);
      });
    const recentEvents = [...snapshot.events]
      .sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''))
      .slice(0, 4);

    const lines: string[] = [];
    if (isEn) {
      lines.push(`Recent updates: ${rescheduled.length} rescheduled requirement(s) and ${snapshot.events.length} observed event(s).`);
      for (const r of rescheduled.slice(0, 2)) {
        const last = r.changes[r.changes.length - 1];
        lines.push(`- Rescheduled: ${r.id} ${r.title} (${last.prior} → ${last.next})`);
      }
      for (const ev of recentEvents.slice(0, 2)) {
        lines.push(`- [${ev.type}] ${ev.label}${ev.at ? ` (${ev.at.slice(0, 10)})` : ''}`);
      }
    } else {
      lines.push(`近期动态汇总：共有 ${rescheduled.length} 个需求发生改期，累计观测到 ${snapshot.events.length} 条代码/交付事件。`);
      for (const r of rescheduled.slice(0, 2)) {
        const last = r.changes[r.changes.length - 1];
        lines.push(`- 改期：${r.id} ${r.title}（${last.prior} → ${last.next}）`);
      }
      for (const ev of recentEvents.slice(0, 2)) {
        lines.push(`- [${ev.type}] ${ev.label}${ev.at ? `（${ev.at.slice(0, 10)}）` : ''}`);
      }
    }

    const highlights: AskMapHighlight[] = [
      ...rescheduled.slice(0, 3).map(r =>
        Object.freeze({
          kind: 'requirement' as const,
          id: r.id,
          requirementId: r.id,
          title: r.title,
          badge: isEn ? `${r.changes.length}x rescheduled` : `改期 ${r.changes.length} 次`
        })
      ),
      ...recentEvents.slice(0, 3).map(ev =>
        Object.freeze({
          kind: 'event' as const,
          id: ev.id,
          ...(ev.requirementId ? { requirementId: ev.requirementId } : {}),
          title: ev.label,
          badge: ev.type
        })
      )
    ];

    return finalize(
      lines,
      highlights,
      Object.freeze({
        kind: 'apply-scope' as const,
        scope: 'recent' as const,
        label: isEn ? 'Highlighted recent changes' : '已高亮近期变化'
      })
    );
  }

  // 6) Reset / Completed / All / Active filter queries
  if (ASK_RESET_RE.test(prompt)) {
    const activeCount = snapshot.requirements.filter(r => r.lifecycle === 'active').length;
    const completedCount = snapshot.requirements.length - activeCount;
    return finalize(
      isEn
        ? [
            'Resetting map view to the default overview.',
            `Portfolio: ${activeCount} active requirement(s), ${completedCount} completed, ${openStandalone.length} open standalone todo(s).`
          ]
        : [
            '已为你恢复地图默认视角并清除临时筛选。',
            `当前共有进行中需求 ${activeCount} 个、已完成 ${completedCount} 个，未完成独立待办 ${openStandalone.length} 项。`
          ],
      snapshot.requirements.slice(0, 4).map(r =>
        Object.freeze({ kind: 'requirement' as const, id: r.id, requirementId: r.id, title: r.title, badge: r.currentPlan })
      ),
      Object.freeze({
        kind: 'reset' as const,
        label: isEn ? 'Reset map view' : '已重置地图视图'
      })
    );
  }

  if (ASK_COMPLETED_RE.test(prompt) && !ASK_ALL_RE.test(prompt)) {
    const completedReqs = snapshot.requirements.filter(r => r.lifecycle === 'completed');
    const lines = isEn
      ? [
          `Completed requirements: ${completedReqs.length} of ${snapshot.requirements.length}.`,
          ...(completedReqs.length > 0
            ? [`Items: ${completedReqs.slice(0, 4).map(r => `${r.id} ${r.title}`).join('; ')}.`]
            : ['No completed requirements in the current authorized view.'])
        ]
      : [
          `已完成需求共 ${completedReqs.length} 个（总计 ${snapshot.requirements.length} 个）。`,
          ...(completedReqs.length > 0
            ? [`包括：${completedReqs.slice(0, 4).map(r => `${r.id} ${r.title}`).join('、')}。`]
            : ['当前视图中暂无已完结的需求。'])
        ];
    return finalize(
      lines,
      completedReqs.slice(0, 6).map(r =>
        Object.freeze({ kind: 'requirement' as const, id: r.id, requirementId: r.id, title: r.title, badge: isEn ? 'Completed' : '已完成' })
      ),
      Object.freeze({
        kind: 'apply-filter' as const,
        filter: 'completed' as const,
        label: isEn ? 'Filtered to completed' : '已筛选已完成需求'
      })
    );
  }

  if (ASK_ALL_RE.test(prompt)) {
    const activeCount = snapshot.requirements.filter(r => r.lifecycle === 'active').length;
    const completedCount = snapshot.requirements.length - activeCount;
    return finalize(
      isEn
        ? [
            `Showing all ${snapshot.requirements.length} requirement(s): ${activeCount} active, ${completedCount} completed, plus ${allStandalone.length} standalone todo(s).`,
            ...(snapshot.requirements.length > 0
              ? [`Highlights: ${snapshot.requirements.slice(0, 3).map(r => `${r.id} ${r.title}`).join('; ')}.`]
              : [])
          ]
        : [
            `已切换至全图视图：共 ${snapshot.requirements.length} 个需求（进行中 ${activeCount}、已完成 ${completedCount}），以及 ${allStandalone.length} 项独立待办。`,
            ...(snapshot.requirements.length > 0
              ? [`主要需求：${snapshot.requirements.slice(0, 3).map(r => `${r.id} ${r.title}`).join('、')}。`]
              : [])
          ],
      snapshot.requirements.slice(0, 6).map(r =>
        Object.freeze({ kind: 'requirement' as const, id: r.id, requirementId: r.id, title: r.title, badge: lifecycleLabel(r.lifecycle, isEn) })
      ),
      Object.freeze({
        kind: 'apply-filter' as const,
        filter: 'all' as const,
        label: isEn ? 'Showing all requirements' : '已显示全部需求'
      })
    );
  }

  if (ASK_ACTIVE_RE.test(prompt)) {
    const activeReqs = snapshot.requirements.filter(r => r.lifecycle === 'active');
    return finalize(
      isEn
        ? [
            `Active requirements: ${activeReqs.length} of ${snapshot.requirements.length}.`,
            ...(activeReqs.length > 0
              ? [`Items: ${activeReqs.slice(0, 4).map(r => `${r.id} ${r.title} (${r.currentPlan})`).join('; ')}.`]
              : ['No active requirements right now.'])
          ]
        : [
            `进行中需求共 ${activeReqs.length} 个（总计 ${snapshot.requirements.length} 个）。`,
            ...(activeReqs.length > 0
              ? [`包括：${activeReqs.slice(0, 4).map(r => `${r.id} ${r.title}（${r.currentPlan}）`).join('、')}。`]
              : ['当前没有进行中的需求。'])
          ],
      activeReqs.slice(0, 6).map(r =>
        Object.freeze({ kind: 'requirement' as const, id: r.id, requirementId: r.id, title: r.title, badge: r.currentPlan })
      ),
      Object.freeze({
        kind: 'apply-filter' as const,
        filter: 'active' as const,
        label: isEn ? 'Filtered to active' : '已筛选进行中需求'
      })
    );
  }

  // 7) General Overview / Status queries
  const activeReqs = snapshot.requirements.filter(r => r.lifecycle === 'active');
  const completedReqs = snapshot.requirements.filter(r => r.lifecycle === 'completed');

  const sortedActive = [...activeReqs].sort((a, b) => {
    const aDl = deadlineForRequirement(snapshot, a.id);
    const bDl = deadlineForRequirement(snapshot, b.id);
    const aDays = aDl
      ? aDl.days
      : ISO_DATE_RE.test(a.currentPlan)
        ? Math.floor((Date.parse(a.currentPlan) - Date.parse(todayDate)) / 86_400_000)
        : 9999;
    const bDays = bDl
      ? bDl.days
      : ISO_DATE_RE.test(b.currentPlan)
        ? Math.floor((Date.parse(b.currentPlan) - Date.parse(todayDate)) / 86_400_000)
        : 9999;
    return aDays - bDays;
  });
  const mostUrgent = sortedActive[0];

  const lines: string[] = [];
  if (snapshot.requirements.length === 0 && allStandalone.length === 0) {
    lines.push(
      isEn
        ? 'Your enterprise adapter is connected, but no synced requirements or standalone todos are visible yet.'
        : '企业数据源已接入，当前尚未同步到需求或独立待办记录。'
    );
    if (expiredAuthSources.length > 0) {
      lines.push(
        isEn
          ? `Sources requiring login/credential update: ${expiredAuthSources.join(', ')}.`
          : `以下数据源需要更新凭据或重新登录：${expiredAuthSources.join('、')}。`
      );
    }
  } else if (isEn) {
    lines.push(
      `Portfolio summary: ${activeReqs.length} active requirement(s), ${completedReqs.length} completed, ${openStandalone.length} open standalone todo(s).`
    );
    lines.push(
      `Risks: ${overdueReqs.length} overdue requirement(s), ${blockedPhaseTasks.length} blocked task(s)${
        failedBuildEvents.length > 0 ? `, ${failedBuildEvents.length} failed build(s)` : ''
      }.`
    );
    if (mostUrgent) {
      lines.push(`Nearest deadline: ${mostUrgent.id} ${mostUrgent.title} (plan ${mostUrgent.currentPlan}).`);
    }
  } else {
    lines.push(
      `当前整体进度：进行中需求 ${activeReqs.length} 个、已完成 ${completedReqs.length} 个，未完成独立待办 ${openStandalone.length} 项。`
    );
    lines.push(
      overdueReqs.length > 0 || blockedPhaseTasks.length > 0 || failedBuildEvents.length > 0
        ? `风险提示：超期需求 ${overdueReqs.length} 个、阻塞任务 ${blockedPhaseTasks.length} 项${
            failedBuildEvents.length > 0 ? `、失败构建 ${failedBuildEvents.length} 次` : ''
          }，建议优先跟进。`
        : '整体节奏正常，当前无超期需求或阻塞任务。'
    );
    if (mostUrgent) {
      lines.push(
        `近期最紧迫需求：【${mostUrgent.id}】${mostUrgent.title}（当前计划 ${mostUrgent.currentPlan}${
          mostUrgent.changes.length > 0 ? `，改期 ${mostUrgent.changes.length} 次` : ''
        }）。`
      );
    }
  }

  const highlights: AskMapHighlight[] = [
    ...sortedActive.slice(0, 4).map(r => {
      const ov = isRequirementOverdue(snapshot, r, todayDate);
      return Object.freeze({
        kind: 'requirement' as const,
        id: r.id,
        requirementId: r.id,
        title: r.title,
        badge: ov.overdue ? (isEn ? 'Overdue' : '已超期') : r.currentPlan
      });
    }),
    ...openStandalone.slice(0, 2).map(st =>
      Object.freeze({
        kind: 'standalone-task' as const,
        id: st.id,
        title: st.title,
        badge: taskStateLabel(st.state, isEn)
      })
    )
  ];

  const mapAction: AskMapAction = mostUrgent
    ? Object.freeze({
        kind: 'focus-target' as const,
        target: Object.freeze({ kind: 'requirement' as const, id: mostUrgent.id }),
        openInspector: false,
        label: isEn ? `Focused ${mostUrgent.title}` : `已聚焦 ${mostUrgent.title}`
      })
    : openStandalone.length > 0
      ? Object.freeze({
          kind: 'open-standalone' as const,
          taskId: openStandalone[0].id,
          label: isEn ? 'Opened standalone todos' : '已打开独立待办'
        })
      : Object.freeze({ kind: 'none' as const });

  return finalize(lines, highlights, mapAction);
}

/**
 * Builds a compact, secret-free prompt payload grounded in the authorized
 * `NextGenWorkspaceSnapshot`, paired with the precomputed deterministic
 * fallback so `live-enterprise-bindings.ts` can optionally query `ctx.llm`
 * and degrade seamlessly when offline or unconfigured.
 */
export function buildAskMapLlmContext(
  snapshot: NextGenWorkspaceSnapshot,
  question: string,
  options?: Readonly<{
    focusedReqId?: string;
    subject?: string;
    viewerPersonId?: string;
    locale?: 'zh' | 'en';
    maxChars?: number;
  }>
): AskMapLlmPromptPayload {
  const maxChars = Math.max(1200, Math.min(12_000, options?.maxChars ?? 4800));
  const cleanQuestion = scrubSecretText(String(question ?? '').trim()).slice(0, 600);
  const isEn = options?.locale === 'en';
  const todayDate = getTodayDate(snapshot);
  const peopleById = new Map(snapshot.people.map(p => [p.id, p.name]));

  const fallbackOutcome = analyzeEnterpriseAskMap(
    {
      snapshot,
      isInstalled: true,
      ...(options?.subject ? { subject: options.subject } : {}),
      ...(options?.viewerPersonId ? { viewerPersonId: options.viewerPersonId } : {})
    },
    {
      prompt: cleanQuestion,
      ...(options?.focusedReqId ? { focusedReqId: options.focusedReqId } : {}),
      ...(options?.locale ? { locale: options.locale } : {})
    },
    null
  );

  const deterministicFallback: AskMapResponse =
    fallbackOutcome.ok
      ? fallbackOutcome
      : Object.freeze({
          ok: true as const,
          answer: isEn ? 'Workspace data is currently unavailable.' : '当前工作区数据暂不可用。',
          highlights: Object.freeze([]),
          mapAction: Object.freeze({ kind: 'none' as const }),
          suggestedWorkspace: null
        });

  const sections: string[] = [];
  sections.push(
    `Today: ${todayDate} (timezone: ${snapshot.businessTimeZone}, revision: ${snapshot.sourceRevision}, observedAt: ${snapshot.observedAt})`
  );
  if (options?.focusedReqId) {
    sections.push(`Currently focused requirement: ${options.focusedReqId}`);
  }

  const calDays = resolveCalendarDays(snapshot);
  if (calDays.length > 0) {
    sections.push(
      `Calendar windows: ${calDays
        .slice(0, 14)
        .map(d => `${d.date}[${d.kind}:${d.label}]`)
        .join(', ')}`
    );
  }

  if (snapshot.requirements.length > 0) {
    const reqLines: string[] = ['Requirements:'];
    for (const req of snapshot.requirements.slice(0, 12)) {
      const tasks = req.phases.flatMap(p => p.tasks);
      const arts = collectRequirementHostArtifacts(snapshot, req);
      const taskText = tasks
        .slice(0, 8)
        .map(t => {
          const owners = t.ownerIds.map(oid => peopleById.get(oid) ?? oid).join('/');
          return `${t.id}(${t.state}${owners ? `,owner:${owners}` : ''}${t.plannedDate ? `,due:${t.plannedDate}` : ''}):${t.title}`;
        })
        .join('; ');
      reqLines.push(
        `- ${req.id} [${req.lifecycle}] "${req.title}" plan=${req.currentPlan} (orig=${req.originalPlan}, reschedules=${req.changes.length})` +
          (taskText ? ` | tasks: ${taskText}` : '') +
          (arts.length > 0 ? ` | localHostArtifacts(${arts.length}, non-official): ${arts.slice(-2).map(a => a.label).join('; ')}` : '')
      );
    }
    sections.push(reqLines.join('\n'));
  }

  const standalones = snapshot.standaloneTasks ?? [];
  if (standalones.length > 0) {
    sections.push(
      'Standalone Tasks:\n' +
        standalones
          .slice(0, 10)
          .map(st => {
            const owners = st.ownerIds.map(oid => peopleById.get(oid) ?? oid).join('/');
            return `- ${st.id} [${st.state}${st.taskType ? `,${st.taskType}` : ''}${owners ? `,owner:${owners}` : ''}${
              st.plannedDate ? `,due:${st.plannedDate}` : ''
            }] "${st.title}"`;
          })
          .join('\n')
    );
  }

  if (snapshot.events.length > 0) {
    const sortedEvents = [...snapshot.events].sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''));
    sections.push(
      'Recent Events (CI/Code/Discussion):\n' +
        sortedEvents
          .slice(0, 12)
          .map(ev => `- ${ev.id} [${ev.type}${ev.environment ? `/${ev.environment}` : ''}] ${ev.label}${ev.requirementId ? ` (req:${ev.requirementId})` : ''}${ev.at ? ` @${ev.at}` : ''}`)
          .join('\n')
    );
  }

  if (snapshot.documents.length > 0) {
    sections.push(
      'Documents:\n' +
        snapshot.documents
          .slice(0, 8)
          .map(d => `- ${d.id} [${d.kind} ${d.version}] "${d.title}" links=[${d.links.join(',')}]`)
          .join('\n')
    );
  }

  if (deterministicFallback.dataQualityNote) {
    sections.push(`Data Quality Warning: ${deterministicFallback.dataQualityNote}`);
  }

  let contextSummary = scrubSecretText(sections.join('\n\n'));
  if (contextSummary.length > maxChars) {
    contextSummary = `${contextSummary.slice(0, maxChars - 24)}\n...[truncated]`;
  }

  const systemPrompt = isEn
    ? 'You are the WorkNerve Business Map read-only analyst. Answer concisely in 2-5 lines using ONLY the authorized snapshot facts provided. Never invent dates, owners, or completion states. Local host artifacts are local developer traces, never official enterprise completion.'
    : '你是 WorkNerve 业务地图只读分析助手。请严格基于下方已授权业务快照事实，用 2～5 行简洁中文直接回答用户问题；严禁编造未出现的排期、负责人或完成状态；本机执行痕迹仅作本地参考，不代表企业正式完成。';

  const userPrompt = scrubSecretText(
    `Question: ${cleanQuestion}\n\n<authorized-business-snapshot>\n${contextSummary}\n</authorized-business-snapshot>`
  );

  const candidateEntityIds = [
    ...snapshot.requirements.map(r => r.id),
    ...(snapshot.standaloneTasks ?? []).map(st => st.id),
    ...snapshot.documents.map(d => d.id)
  ].slice(0, 64);

  return Object.freeze({
    systemPrompt,
    userPrompt,
    contextSummary,
    deterministicFallback,
    candidateEntityIds: Object.freeze(candidateEntityIds),
    maxOutputTokens: 320
  });
}
