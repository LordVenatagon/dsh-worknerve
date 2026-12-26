// Unified Topbar Ask/Locate Capsule + Right-Lane Non-Blocking Map Brief Card for WorkNerve.
// Resting state: 32px single-row capsule inside `.wn-head` (`0px²` canvas occlusion, zero bottom bar).
// Dual-mode interaction:
//   1. Instant `Ctrl+K` local search & locate across requirements, standaloneTasks,
//      phases, tasks, documents, people, systems, events, and evidence (`#wn-results` anchored under topbar).
//   2. In-place Business Context Q&A via `POST /__worknerve_next/ask-map`, docking a calm
//      Atlas brief reply card in the Right Reading Lane (`top: 148px; right: 14px`) below the Date Ruler
//      while synchronizing the map camera/scope in real time, with 1-click escalation to full DSH chat.

import type { CustomLayerSpec } from '@worknerve/contracts/adapter-sdk';
import type { AskMapSetupCard, NextGenStandaloneTask } from '@worknerve/contracts/nextgen';
import type { WorkbenchReact } from '../../atlas/WorkbenchApp.ts';
import { msg, term } from '../i18n/locale.ts';
import { kinds, keyOf, taskState, type Filter, type Place, type Target, type View } from '../domain/data.ts';
import { icon } from './ui.ts';
import { createSetupTargetCard, type ApplyCandidateResult } from './SetupTargetCard.ts';
import { humanizeLayerPresentation, notifyEnterpriseLayersChanged } from './useConnectionCapabilities.ts';
import {
  isTargetAlertSnoozed,
  snoozeTargetAlert,
  unsnoozeTargetAlert,
  type NativeUI,
  type SessionBindTarget,
  type SessionCarryOverMeta
} from '../session/native.ts';

type RouteIntent = 'observation' | 'code-execution';

type WorkspaceAlternative = Readonly<{
  id: string;
  title: string;
  path?: string;
}>;

type RoutingSuggestion = Readonly<{
  intent: RouteIntent;
  workspaceId: string;
  workspaceTitle: string;
  workspacePath?: string;
  reason: string;
  observationWorkspaceId?: string;
  alternatives: readonly WorkspaceAlternative[];
}>;

export type OmniHighlight = Readonly<{
  kind: 'requirement' | 'task' | 'standalone-task' | 'document' | 'event';
  id: string;
  requirementId?: string;
  title: string;
  badge?: string;
}>;

export type OmniMapAction =
  | { kind: 'focus-target'; target: { kind: 'requirement' | 'task' | 'phase' | 'document' | 'event'; id: string; req?: string }; openInspector?: boolean; label: string }
  | { kind: 'apply-scope'; scope: 'risk' | 'mine' | 'recent'; label: string }
  | { kind: 'apply-filter'; filter: Filter; label: string }
  | { kind: 'open-standalone'; taskId?: string; label: string }
  | { kind: 'reset'; label: string }
  | { kind: 'none' };

export type ExternalPromptSignal = Readonly<{
  id: number;
  prompt?: string;
  autoRun?: boolean;
}>;

export type AskMapLayerCard =
  | Readonly<{
      action: 'create';
      spec: CustomLayerSpec;
      hitCount: number;
      sampleTitles: readonly string[];
    }>
  | Readonly<{
      action: 'delete';
      layerId: string;
      title: string;
      spec?: CustomLayerSpec;
      hitCount?: number;
      sampleTitles?: readonly string[];
    }>;

type AskMapReply = Readonly<{
  question: string;
  mode?: 'setup' | 'map';
  answer: string;
  setupCard?: AskMapSetupCard;
  layerCard?: AskMapLayerCard;
  highlights: readonly OmniHighlight[];
  mapAction: OmniMapAction;
  suggestedWorkspace: RoutingSuggestion | null;
  dataQualityNote?: string;
}>;

type OmniEntry =
  | { entryKind: 'place'; key: string; place: Place; localHit: boolean }
  | { entryKind: 'standalone'; key: string; task: NextGenStandaloneTask };

export interface OmniBarProps {
  v: View;
  search: (query: string) => Place[];
  focusedReq?: string;
  language: string;
  native?: NativeUI;
  searchMenuOpen: boolean;
  popoverOpen?: boolean;
  rightLaneBlocked?: boolean;
  hidden?: boolean;
  focusSignal: number;
  externalPromptSignal?: ExternalPromptSignal;
  onVisit: (target: Target & { snippet?: string }) => void;
  onOpenStandalone: (taskId?: string) => void;
  onMapAction?: (action: OmniMapAction) => void;
  onSetupApplied?: (result: ApplyCandidateResult) => void;
  onPersonalLayerChanged?: () => void;
  onOpenWorkshop?: () => void;
  onEscalateWorkshop?: () => void;
}

export interface OmniBarParts {
  capsule: unknown;
  overlay: unknown;
}

function formatWorkspacePathBasename(rawPath: string): string {
  const trimmed = rawPath.trim().replace(/[\\/]+$/, '');
  if (!trimmed) return rawPath;
  const parts = trimmed.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? trimmed;
}

function normalizeRoutingResponse(raw: any): RoutingSuggestion | null {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.workspaceId === 'string' && raw.workspaceId) {
    const intent: RouteIntent = raw.intent === 'code-execution' ? 'code-execution' : 'observation';
    const alternatives: WorkspaceAlternative[] = Array.isArray(raw.alternatives)
      ? raw.alternatives
          .filter((a: any) => a && typeof a.id === 'string')
          .map((a: any) => {
            const altPath = typeof a.path === 'string' && a.path
              ? a.path
              : typeof a.cwd === 'string' && a.cwd
                ? a.cwd
                : undefined;
            return {
              id: String(a.id),
              title: String(a.title || a.id),
              ...(altPath ? { path: altPath } : {})
            };
          })
      : [];
    const wsPath = typeof raw.workspacePath === 'string' && raw.workspacePath
      ? raw.workspacePath
      : typeof raw.path === 'string' && raw.path
        ? raw.path
        : typeof raw.cwd === 'string' && raw.cwd
          ? raw.cwd
          : undefined;
    return {
      intent,
      workspaceId: raw.workspaceId,
      workspaceTitle: raw.workspaceTitle
        ? term(String(raw.workspaceTitle))
        : (intent === 'observation' ? msg('WorkNerve 业务观察') : raw.workspaceId),
      ...(wsPath ? { workspacePath: wsPath } : {}),
      reason: raw.reason
        ? term(String(raw.reason))
        : (intent === 'observation' ? msg('业务查询默认进入独立观察空间，不污染代码仓库') : msg('匹配本地代码工作区')),
      ...(typeof raw.observationWorkspaceId === 'string' ? { observationWorkspaceId: raw.observationWorkspaceId } : {}),
      alternatives
    };
  }
  if (Array.isArray(raw.candidates) && raw.candidates.length > 0) {
    const top = raw.candidates.find((c: any) => c.workspaceId === raw.matchedWorkspaceId) ?? raw.candidates[0];
    if (!top?.workspaceId) return null;
    const topTitle = String(top.title ?? '');
    const isObs = topTitle.includes('业务观察') || topTitle.includes('Observation');
    const topPath = typeof top.path === 'string' && top.path
      ? top.path
      : typeof top.cwd === 'string' && top.cwd
        ? top.cwd
        : undefined;
    return {
      intent: isObs ? 'observation' : 'code-execution',
      workspaceId: String(top.workspaceId),
      workspaceTitle: top.title ? term(String(top.title)) : String(top.workspaceId),
      ...(topPath ? { workspacePath: topPath } : {}),
      reason: Array.isArray(top.reasons) && top.reasons[0] ? term(String(top.reasons[0])) : msg('自动匹配工作区'),
      alternatives: raw.candidates.map((c: any) => {
        const cPath = typeof c.path === 'string' && c.path
          ? c.path
          : typeof c.cwd === 'string' && c.cwd
            ? c.cwd
            : undefined;
        return {
          id: String(c.workspaceId),
          title: String(c.title || c.workspaceId),
          ...(cPath ? { path: cPath } : {})
        };
      })
    };
  }
  return null;
}

function localizeAskAnswer(answer: string, lang: string): string {
  if (lang !== 'en' || !answer) return answer;
  const direct = term(answer);
  if (direct !== answer) return direct;
  let m = /^已完成本机扫描：(\d+) 个已配置平台中 (\d+) 个可用(?:（新检测到 (\d+) 项本机凭据）)?。$/.exec(answer);
  if (m) {
    const det = m[3] ? ` (${m[3]} new local credential(s) detected)` : '';
    return `Local scan complete: ${m[2]} of ${m[1]} configured platform(s) ready${det}.`;
  }
  m = /^已在本机检测到 (\d+) 个平台（(\d+) 个已有本机凭据），确认后将立即启用并自动同步。$/.exec(answer);
  if (m) {
    return `Detected ${m[1]} local platform(s) (${m[2]} with local credentials). Confirm to enable and sync automatically.`;
  }
  m = /^已在本机检测到 (\d+) 个平台（(\d+) 个已有本机凭据），启用工作坊插件后即可一键接入。$/.exec(answer);
  if (m) {
    return `Detected ${m[1]} local platform(s) (${m[2]} with local credentials). Enable the Workshop plugin to connect in one click.`;
  }
  m = /^连接方案未通过校验（(.+)），请检查输入的平台地址后重试。$/.exec(answer);
  if (m) {
    return `Connection plan validation failed (${m[1]}). Check the platform URLs and try again.`;
  }
  m = /^已生成包含 (\d+) 个平台的基础企业模板（(\d+) 个当前可达），可直接调整地址后确认启用。$/.exec(answer);
  if (m) {
    return `Generated starter enterprise template with ${m[1]} platform(s) (${m[2]} currently reachable). Adjust URLs if needed and confirm to enable.`;
  }
  m = /^已生成包含 (\d+) 个平台的企业连接方案（(\d+) 个当前可达），确认后将立即启用并在后台自动同步。$/.exec(answer);
  if (m) {
    return `Generated enterprise connection plan with ${m[1]} platform(s) (${m[2]} currently reachable). Confirm to enable and sync automatically.`;
  }
  m = /^已诊断 (\d+) 个数据源：(\d+) 个就绪，(\d+) 个需登录，(\d+) 个不可达。$/.exec(answer);
  if (m) {
    return `Diagnosed ${m[1]} source(s): ${m[2]} ready, ${m[3]} need sign-in, ${m[4]} unreachable.`;
  }
  return answer;
}

const LEGACY_RAW_PROMPT_ECHO_RE = /^自然语言创建的个人图层（/;

function formatFilterSummaryFromSpec(filter: CustomLayerSpec['filter'] | undefined, isEn: boolean): string | null {
  if (!filter || typeof filter !== 'object') return null;
  const tokens: string[] = [];
  const addToken = (token: string | undefined) => {
    const trimmed = token?.trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (tokens.some(existing => existing.toLowerCase() === key)) return;
    tokens.push(trimmed);
  };

  if (filter.ownerRefs && filter.ownerRefs.length > 0) {
    addToken(isEn ? 'Assigned to me' : '我负责');
  }
  if (filter.sourceInstanceIds && filter.sourceInstanceIds.length > 0) {
    for (const id of filter.sourceInstanceIds.slice(0, 2)) addToken(id.slice(0, 24));
  }
  if (filter.deliveryStatuses && filter.deliveryStatuses.length > 0) {
    const map: Record<string, readonly [string, string]> = {
      failed: ['失败构建', 'Failed builds'],
      aborted: ['中止构建', 'Aborted builds'],
      running: ['运行中构建', 'Running builds'],
      succeeded: ['成功构建', 'Succeeded builds'],
      unknown: ['未知状态构建', 'Unknown builds']
    };
    for (const st of filter.deliveryStatuses) {
      const pair = map[st];
      addToken(pair ? (isEn ? pair[1] : pair[0]) : st);
    }
  }
  if (filter.phases && filter.phases.length > 0) {
    for (const ph of filter.phases) addToken(ph === 'blocked' ? (isEn ? 'Blocked' : '受阻') : ph);
  }
  if (filter.completionStates && filter.completionStates.length > 0) {
    const map: Record<string, readonly [string, string]> = {
      'not-complete': ['未完成', 'Open'],
      complete: ['已完成', 'Completed'],
      cancelled: ['已取消', 'Cancelled'],
      unknown: ['状态未知', 'Unknown status']
    };
    for (const cs of filter.completionStates) {
      const pair = map[cs];
      addToken(pair ? (isEn ? pair[1] : pair[0]) : cs);
    }
  }
  if (filter.standaloneOnly) {
    addToken(isEn ? 'Standalone tasks' : '独立待办');
  } else if (filter.linkedOnly) {
    addToken(isEn ? 'Linked items' : '需求关联项');
  }
  if (filter.calendarRoles && filter.calendarRoles.length > 0) {
    if (filter.calendarRoles.length >= 4) {
      addToken(isEn ? 'Calendar windows' : '企业与法定日历');
    } else {
      const map: Record<string, readonly [string, string]> = {
        'enterprise-freeze': ['封版窗口', 'Freeze windows'],
        'enterprise-release': ['发版窗口', 'Release windows'],
        'public-statutory': ['法定节假日', 'Statutory holidays'],
        'enterprise-workday': ['企业工作日', 'Workdays'],
        'personal-private': ['个人日程', 'Personal calendar']
      };
      for (const role of filter.calendarRoles) {
        const pair = map[role];
        addToken(pair ? (isEn ? pair[1] : pair[0]) : role);
      }
    }
  }
  if (filter.entityKinds && filter.entityKinds.length > 0) {
    const hasBuild = filter.entityKinds.includes('delivery.build');
    const hasDeploy = filter.entityKinds.includes('delivery.deployment');
    let addedDelivery = false;
    const map: Record<string, readonly [string, string]> = {
      'work.document': ['文档', 'Documents'],
      'work.discussion': ['讨论动态', 'Discussions'],
      'code.merge-request': ['合并请求', 'Merge requests'],
      'code.branch': ['代码分支', 'Branches'],
      'code.commit': ['代码提交', 'Commits'],
      'work.defect': ['缺陷', 'Defects'],
      'work.incident': ['故障', 'Incidents'],
      'delivery.build': ['构建', 'Builds'],
      'delivery.deployment': ['部署', 'Deployments'],
      'work.requirement': ['需求', 'Requirements'],
      'work.task': ['任务', 'Tasks']
    };
    for (const ek of filter.entityKinds) {
      if (hasBuild && hasDeploy && (ek === 'delivery.build' || ek === 'delivery.deployment')) {
        if (!addedDelivery) {
          addToken(isEn ? 'Builds & deployments' : '构建部署');
          addedDelivery = true;
        }
        continue;
      }
      const pair = map[ek];
      addToken(pair ? (isEn ? pair[1] : pair[0]) : ek);
    }
  }
  if (filter.titleContains) {
    const kw = filter.titleContains.trim();
    if (kw && !tokens.some(t => t.toLowerCase() === kw.toLowerCase())) {
      addToken(isEn ? `Matches "${kw}"` : `含「${kw}」`);
    }
  }

  const prefix = isEn ? 'Filter: ' : '筛选条件：';
  if (tokens.length === 0) {
    return `${prefix}${isEn ? 'All authorized items' : '全部已授权记录'}`;
  }
  return `${prefix}${tokens.slice(0, 5).join(' · ')}`.slice(0, 120);
}

function formatLayerCardFilterSummary(spec: CustomLayerSpec | undefined, language: string): string | null {
  if (!spec) return null;
  const isEn = language === 'en';
  const raw = typeof spec.description === 'string' ? spec.description.trim() : '';
  const isLegacyEcho = LEGACY_RAW_PROMPT_ECHO_RE.test(raw);
  const langMismatch = (isEn && raw.startsWith('筛选条件：')) || (!isEn && raw.startsWith('Filter: '));
  if (raw && !isLegacyEcho && !langMismatch) {
    return raw;
  }
  return formatFilterSummaryFromSpec(spec.filter, isEn);
}

function parseLayerCard(raw: unknown): AskMapLayerCard | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, any>;
  if (obj.action === 'create') {
    const spec = obj.spec;
    if (!spec || typeof spec !== 'object' || typeof spec.layerId !== 'string' || typeof spec.title !== 'string') {
      return undefined;
    }
    const hitCount = typeof obj.hitCount === 'number' && Number.isFinite(obj.hitCount)
      ? Math.max(0, Math.floor(obj.hitCount))
      : 0;
    const sampleTitles: readonly string[] = Array.isArray(obj.sampleTitles)
      ? obj.sampleTitles.filter((t: unknown) => typeof t === 'string' && t.trim()).map((t: string) => t.trim())
      : [];
    return {
      action: 'create',
      spec: spec as CustomLayerSpec,
      hitCount,
      sampleTitles
    };
  }
  if (obj.action === 'delete' && typeof obj.layerId === 'string' && obj.layerId.trim()) {
    const layerId = obj.layerId.trim();
    const title = typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim() : layerId;
    const spec = obj.spec && typeof obj.spec === 'object' ? (obj.spec as CustomLayerSpec) : undefined;
    const hitCount = typeof obj.hitCount === 'number' && Number.isFinite(obj.hitCount)
      ? Math.max(0, Math.floor(obj.hitCount))
      : undefined;
    const sampleTitles: readonly string[] | undefined = Array.isArray(obj.sampleTitles)
      ? obj.sampleTitles.filter((t: unknown) => typeof t === 'string' && t.trim()).map((t: string) => t.trim())
      : undefined;
    return {
      action: 'delete',
      layerId,
      title,
      ...(spec ? { spec } : {}),
      ...(hitCount !== undefined ? { hitCount } : {}),
      ...(sampleTitles ? { sampleTitles } : {})
    };
  }
  return undefined;
}

const FIRST_ASK_DONE_KEY = 'worknerve.firstAskDone.v1';
const FIRST_ESCALATE_DONE_KEY = 'worknerve.firstEscalateDone.v1';
const memoryStickyFlags = new Set<string>();

function readStickyFlag(key: string): boolean {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(key) === '1';
    }
  } catch { /* localStorage may be unavailable in embedded or headless contexts */ }
  return memoryStickyFlags.has(key);
}

function markStickyFlag(key: string): void {
  memoryStickyFlags.add(key);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, '1');
    }
  } catch { /* in-memory fallback remains active */ }
}

export type RealDataAskHint = Readonly<{
  id: string;
  label: string;
  prompt: string;
}>;

function visualUnits(text: string): number {
  let units = 0;
  for (const ch of text) {
    units += ch.charCodeAt(0) > 0x7f ? 2 : 1;
  }
  return units;
}

function truncateToUnits(text: string, maxUnits: number): string {
  let units = 0;
  let out = '';
  for (const ch of text) {
    const w = ch.charCodeAt(0) > 0x7f ? 2 : 1;
    if (units + w > maxUnits) return `${out.trimEnd()}…`;
    out += ch;
    units += w;
  }
  return out;
}

function formatHintDisplayTarget(id: string, title: string, maxUnits = 26): string {
  const cleanId = id.replace(/\s+/g, ' ').trim();
  const cleanTitle = title.replace(/\s+/g, ' ').trim();
  if (!cleanTitle || cleanTitle === cleanId) return cleanId;
  const combined = `${cleanId} ${cleanTitle}`;
  if (visualUnits(combined) <= maxUnits) return combined;
  const remaining = maxUnits - visualUnits(cleanId) - 1;
  if (remaining < 10) return cleanId;
  return `${cleanId} ${truncateToUnits(cleanTitle, remaining - 2)}`;
}

export function buildRealDataAskHints(v: View, lang?: string): readonly RealDataAskHint[] {
  const standaloneCount = v.snapshot.standaloneTasks?.length ?? 0;
  if (v.rows.length === 0 && standaloneCount === 0) return [];
  const isEn = (lang ?? v.language) === 'en';
  const hints: RealDataAskHint[] = [];

  const riskyRows = v.rows.filter(row => row.late || row.blocked.length > 0);
  const activeRows = v.rows.filter(row => row.r.lifecycle !== 'completed');
  const primaryRisk = riskyRows[0];
  const primaryActive = activeRows[0] ?? v.rows[0];

  if (primaryRisk) {
    const fullTitle = primaryRisk.r.title.replace(/\s+/g, ' ').trim();
    const fullTarget = fullTitle && fullTitle !== primaryRisk.r.id
      ? `${primaryRisk.r.id} ${fullTitle}`
      : primaryRisk.r.id;
    const displayTarget = formatHintDisplayTarget(primaryRisk.r.id, fullTitle);
    hints.push({
      id: `risk:${primaryRisk.r.id}`,
      label: isEn
        ? `Why is "${displayTarget}" at risk?`
        : `「${displayTarget}」为什么有风险？`,
      prompt: isEn
        ? `Why is "${fullTarget}" at risk?`
        : `「${fullTarget}」为什么有风险？`
    });
  } else if (primaryActive) {
    const fullTitle = primaryActive.r.title.replace(/\s+/g, ' ').trim();
    const fullTarget = fullTitle && fullTitle !== primaryActive.r.id
      ? `${primaryActive.r.id} ${fullTitle}`
      : primaryActive.r.id;
    const displayTarget = formatHintDisplayTarget(primaryActive.r.id, fullTitle);
    hints.push({
      id: `progress:${primaryActive.r.id}`,
      label: isEn
        ? `Progress on "${displayTarget}"?`
        : `「${displayTarget}」目前进展如何？`,
      prompt: isEn
        ? `Summarize progress and delivery evidence for "${fullTarget}"`
        : `汇总「${fullTarget}」最新进展与交付证据`
    });
  }

  if (v.rows.length > 1 || riskyRows.length > 0) {
    const text = isEn
      ? 'Which items are overdue or blocked right now?'
      : '当前有哪些超期或受阻风险？';
    hints.push({
      id: 'risks-overview',
      label: isEn ? 'Overdue or blocked items?' : text,
      prompt: text
    });
  } else {
    const text = isEn
      ? 'What are the key deliveries and changes this week?'
      : '本周有哪些重点交付与变更？';
    hints.push({
      id: 'weekly-deliveries',
      label: isEn ? 'Key deliveries this week?' : text,
      prompt: text
    });
  }

  if (standaloneCount > 0 || v.rows.length > 0) {
    const text = isEn
      ? 'What are my priority tasks and standalone items right now?'
      : '我当前有哪些优先任务和待办？';
    hints.push({
      id: 'my-priorities',
      label: isEn ? 'My priority tasks & todos?' : text,
      prompt: text
    });
  }

  return hints.slice(0, 3);
}

const NL_QUESTION_RE = /https?:\/\/|[?？]|什么|哪些|进展|进度|风险|阻塞|卡住|延期|超期|改期|怎么|为什么|帮我|查看|汇总|总结|概览|总览|待办|我的|变化|动态|重置|全图|检查|分析|排查|代码|单测|接入|连接|扫描|探测|模板|新增|添加|调整|平台|配置|图层|新建|创建|建一个|删除|移除|\b(what|how|why|which|risk|blocked|overdue|delay|status|summary|progress|overview|my|mine|todo|standalone|recent|change|reset|check|test|fix|connect|scan|setup|template|gitlab|jenkins|confluence|mattermost|layer|layers|create|add|delete|remove)\b/i;

function looksLikeQuestion(text: string, entries: readonly OmniEntry[]): boolean {
  if (!text) return false;
  if (entries.length === 0) return true;
  const exactIdHit = entries.some(e =>
    (e.entryKind === 'place' && e.place.id.toLowerCase() === text.toLowerCase()) ||
    (e.entryKind === 'standalone' && e.task.id.toLowerCase() === text.toLowerCase())
  );
  if (exactIdHit) return false;
  return NL_QUESTION_RE.test(text);
}

function buildOfflineDegradationReply(prompt: string, v: View, language: string): AskMapReply {
  const active = v.rows.filter(r => r.r.lifecycle !== 'completed');
  const blocked = v.filtered('blocked');
  const late = v.filtered('late');
  const standaloneCount = v.snapshot.standaloneTasks?.length ?? 0;
  const isEn = language === 'en';
  return {
    question: prompt,
    answer: isEn
      ? `Currently tracking ${active.length} active requirement(s) and ${standaloneCount} standalone task(s) (${late.length} overdue, ${blocked.length} blocked).`
      : `当前共跟踪 ${active.length} 项进行中需求、${standaloneCount} 项独立待办，其中 ${late.length} 项超期、${blocked.length} 项存在受阻任务。`,
    highlights: active.slice(0, 4).map(r => ({
      kind: 'requirement',
      id: r.r.id,
      requirementId: r.r.id,
      title: r.r.title,
      badge: r.r.currentPlan
    })),
    mapAction: { kind: 'none' },
    suggestedWorkspace: null,
    dataQualityNote: msg('离线摘要（网络暂不可用，仅汇总当前本机视图）')
  };
}

function buildSessionCarryOver(
  reply: AskMapReply | null,
  rawQuestion: string,
  focusedReq: string | undefined,
  v: View,
  language: string
): {
  promptText: string;
  primaryTarget?: SessionBindTarget;
  carryOver: SessionCarryOverMeta;
} {
  if (!reply) {
    const fallbackTarget: SessionBindTarget | undefined = focusedReq && v.req.has(focusedReq)
      ? { kind: 'requirement', id: focusedReq, requirementId: focusedReq }
      : undefined;
    return {
      promptText: rawQuestion,
      primaryTarget: fallbackTarget,
      carryOver: {
        scope: fallbackTarget ? 'target' : 'portfolio',
        question: rawQuestion
      }
    };
  }

  const isExplicitSingleFocus = reply.mapAction.kind === 'focus-target';
  const isPortfolioScope = !isExplicitSingleFocus && reply.highlights.length > 1;

  let primaryTarget: SessionBindTarget | undefined;
  if (reply.mapAction.kind === 'focus-target') {
    const t = reply.mapAction.target;
    if (t.kind === 'requirement') {
      primaryTarget = { kind: 'requirement', id: t.id, requirementId: t.id };
    } else if (t.kind === 'task' || t.kind === 'phase') {
      primaryTarget = { kind: t.kind, id: t.id, requirementId: t.req };
    } else if (t.req) {
      primaryTarget = { kind: 'requirement', id: t.req, requirementId: t.req };
    }
  } else if (!isPortfolioScope && reply.highlights.length === 1) {
    const only = reply.highlights[0];
    if (only.kind === 'requirement') {
      primaryTarget = { kind: 'requirement', id: only.id, requirementId: only.id };
    } else if (only.kind === 'task') {
      primaryTarget = { kind: 'task', id: only.id, requirementId: only.requirementId };
    } else if (only.kind === 'standalone-task') {
      primaryTarget = { kind: 'task', id: only.id, requirementId: undefined };
    } else if (only.requirementId) {
      primaryTarget = { kind: 'requirement', id: only.requirementId, requirementId: only.requirementId };
    }
  } else if (!isPortfolioScope && reply.highlights.length === 0 && focusedReq && v.req.has(focusedReq)) {
    primaryTarget = { kind: 'requirement', id: focusedReq, requirementId: focusedReq };
  }

  const isEn = language === 'en';
  const promptLines: string[] = [reply.question];
  if (reply.answer) {
    promptLines.push('');
    promptLines.push((isEn ? '[Map Brief] ' : '【业务地图摘要】') + reply.answer);
  }
  if (reply.dataQualityNote) {
    promptLines.push((isEn ? '[Data Quality] ' : '【数据质量提示】') + reply.dataQualityNote);
  }
  if (reply.highlights.length > 0) {
    const scopeHeader = isPortfolioScope
      ? (isEn ? '[Portfolio Scope · Highlighted Targets] ' : '【组合范围 · 涉及目标】')
      : (isEn ? '[Highlighted Target] ' : '【关联目标】');
    const summaryItems = reply.highlights
      .map(h => `${h.id} (${h.title}${h.badge ? ' · ' + h.badge : ''})`)
      .join('；');
    promptLines.push(scopeHeader + summaryItems);
  }

  const carryOver: SessionCarryOverMeta = {
    scope: isPortfolioScope ? 'portfolio' : (primaryTarget ? 'target' : 'portfolio'),
    question: reply.question,
    ...(reply.answer ? { briefSummary: reply.answer } : {}),
    ...(reply.dataQualityNote ? { dataQualityNote: reply.dataQualityNote } : {}),
    ...(reply.highlights.length > 0 ? {
      highlightedTargets: reply.highlights.map(h => ({
        kind: h.kind,
        id: h.id,
        ...(h.requirementId ? { requirementId: h.requirementId } : {}),
        title: h.title
      }))
    } : {})
  };

  return {
    promptText: promptLines.join('\n'),
    primaryTarget,
    carryOver
  };
}

export function createOmniBar(React: WorkbenchReact) {
  const h = React.createElement;
  const SetupTargetCard = createSetupTargetCard(React);

  const upArrowIcon = () => h('svg', {
    width: 13, height: 13, viewBox: '0 0 24 24', fill: 'none',
    stroke: 'currentColor', strokeWidth: 2.3, strokeLinecap: 'round', strokeLinejoin: 'round',
    'aria-hidden': true
  },
    h('line', { x1: 12, y1: 19, x2: 12, y2: 5 }),
    h('polyline', { points: '6 11 12 5 18 11' }));

  return function useOmniBar({
    v,
    search,
    focusedReq,
    language,
    native,
    searchMenuOpen,
    popoverOpen = false,
    rightLaneBlocked = false,
    hidden = false,
    focusSignal,
    externalPromptSignal,
    onVisit,
    onOpenStandalone,
    onMapAction,
    onSetupApplied,
    onPersonalLayerChanged,
    onOpenWorkshop,
    onEscalateWorkshop
  }: OmniBarProps): OmniBarParts {
    const inputRef = React.useRef<HTMLInputElement | null>(null);
    const capsuleRef = React.useRef<HTMLDivElement | null>(null);
    const overlayRef = React.useRef<HTMLDivElement | null>(null);
    const askAbortRef = React.useRef<AbortController | null>(null);
    const mountedRef = React.useRef(true);
    const lastFocusSignalRef = React.useRef(0);
    const lastExternalSignalRef = React.useRef(0);
    const suppressFocusOpenRef = React.useRef(false);
    const [query, setQuery] = React.useState('');
    const [open, setOpen] = React.useState(false);
    const [cursor, setCursor] = React.useState(0);
    const [userNavigated, setUserNavigated] = React.useState(false);
    const [asking, setAsking] = React.useState(false);
    const [pendingQuestion, setPendingQuestion] = React.useState<string | null>(null);
    const [reply, setReply] = React.useState<AskMapReply | null>(null);
    const [wsMenuOpen, setWsMenuOpen] = React.useState(false);
    const [overrideWsId, setOverrideWsId] = React.useState<string | null>(null);
    const [launching, setLaunching] = React.useState(false);
    const [statusNote, setStatusNote] = React.useState<string | null>(null);
    const [snoozeVersion, setSnoozeVersion] = React.useState(0);
    const [layerMutating, setLayerMutating] = React.useState(false);
    const [layerSavedState, setLayerSavedState] = React.useState<'saved' | 'deleted' | null>(null);
    const [layerError, setLayerError] = React.useState<string | null>(null);
    const [firstAskDone, setFirstAskDone] = React.useState<boolean>(readStickyFlag(FIRST_ASK_DONE_KEY));
    const [firstEscalateDone, setFirstEscalateDone] = React.useState<boolean>(readStickyFlag(FIRST_ESCALATE_DONE_KEY));
    const statusTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    void snoozeVersion;

    const completeFirstAsk = () => {
      markStickyFlag(FIRST_ASK_DONE_KEY);
      setFirstAskDone(true);
    };

    const completeFirstEscalate = () => {
      markStickyFlag(FIRST_ESCALATE_DONE_KEY);
      setFirstEscalateDone(true);
    };

    // External Ctrl+K / topbar trigger focuses the topbar Ask/Locate capsule.
    React.useEffect(() => {
      if (focusSignal <= 0 || hidden) return;
      if (lastFocusSignalRef.current === focusSignal) return;
      lastFocusSignalRef.current = focusSignal;
      setOpen(true);
      setWsMenuOpen(false);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }, [focusSignal, hidden]);

    // External in-place prompt trigger (e.g. ConnectionPopover `新增或调整平台`) focuses or runs in place.
    React.useEffect(() => {
      if (!externalPromptSignal || externalPromptSignal.id <= 0 || hidden) return;
      if (lastExternalSignalRef.current === externalPromptSignal.id) return;
      lastExternalSignalRef.current = externalPromptSignal.id;
      setWsMenuOpen(false);
      const nextPrompt = externalPromptSignal.prompt?.trim() ?? '';
      if (nextPrompt && externalPromptSignal.autoRun) {
        setQuery(nextPrompt);
        void askMap(nextPrompt, { markFirstAsk: v.rows.length > 0 || (v.snapshot.standaloneTasks?.length ?? 0) > 0 });
        requestAnimationFrame(() => inputRef.current?.focus());
        return;
      }
      if (typeof externalPromptSignal.prompt === 'string') {
        setQuery(externalPromptSignal.prompt);
        setCursor(0);
        setUserNavigated(false);
      }
      setOpen(true);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        if (!externalPromptSignal.prompt) inputRef.current?.select();
      });
    }, [externalPromptSignal, hidden]);

    // Right-lane mutual exclusion: auto-dismiss brief reply card when AdapterPopover or Inspector opens.
    React.useEffect(() => {
      if (!rightLaneBlocked) return;
      askAbortRef.current?.abort();
      setAsking(false);
      setPendingQuestion(null);
      setReply(null);
      setLayerMutating(false);
      setLayerSavedState(null);
      setLayerError(null);
      setWsMenuOpen(false);
      setOpen(false);
    }, [rightLaneBlocked]);

    // Cleanup in-flight ask request on unmount.
    React.useEffect(() => {
      mountedRef.current = true;
      return () => {
        mountedRef.current = false;
        askAbortRef.current?.abort();
        if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
      };
    }, []);

    // Dismiss transient locate dropdown / workspace picker when clicking outside.
    React.useEffect(() => {
      if (!open && !wsMenuOpen) return;
      const onPointerDown = (e: PointerEvent) => {
        if (!(e.target instanceof Node)) return;
        if (capsuleRef.current?.contains(e.target)) return;
        if (overlayRef.current?.contains(e.target)) return;
        setOpen(false);
        setWsMenuOpen(false);
      };
      document.addEventListener('pointerdown', onPointerDown, true);
      return () => document.removeEventListener('pointerdown', onPointerDown, true);
    }, [open, wsMenuOpen]);

    const trimmed = query.trim();
    const standaloneTasks = v.snapshot.standaloneTasks ?? [];
    const entries: OmniEntry[] = (() => {
      const out: OmniEntry[] = [];
      const terms = trimmed.toLowerCase().split(/\s+/).filter(Boolean);
      const isInFocusedReq = (item: Place) => !!focusedReq && (
        item.req === focusedReq || item.id === focusedReq
        || (item.kind === 'document' && !!v.documentRequirements.get(item.id)?.includes(focusedReq))
      );

      const rawPlaces = search(query);
      const inScope: Place[] = [];
      const others: Place[] = [];
      for (const item of rawPlaces) {
        (isInFocusedReq(item) ? inScope : others).push(item);
      }
      if (!trimmed) {
        const order = (k: Target['kind']) => k === 'document' ? 0 : k === 'change' ? 1 : k === 'task' ? 2 : k === 'phase' ? 3 : 4;
        inScope.sort((a, b) => order(a.kind) - order(b.kind));
      } else {
        inScope.sort((a, b) => Number(!!b.snippet) - Number(!!a.snippet));
      }
      const orderedPlaces = focusedReq ? [...inScope, ...others] : rawPlaces;

      const matchedStandalone = standaloneTasks.filter(t => {
        if (!terms.length) return true;
        const hay = [
          t.id,
          t.title,
          t.taskType ?? '',
          t.state,
          term(taskState[t.state] ?? t.state),
          t.sourceInstanceId ?? '',
          t.groupKey ?? '',
          t.reference?.source ?? '',
          t.reference?.number ?? '',
          ...t.ownerIds.map(v.name),
          '独立待办',
          'standalone'
        ].join(' ').toLowerCase();
        return terms.every(tok => hay.includes(tok));
      });

      for (const t of matchedStandalone) {
        if (terms.length > 0 && terms.includes(t.id.toLowerCase())) {
          out.push({ entryKind: 'standalone', key: 'standalone/' + t.id, task: t });
        }
      }
      for (const p of orderedPlaces.slice(0, 18)) {
        out.push({ entryKind: 'place', key: keyOf(p), place: p, localHit: isInFocusedReq(p) });
      }
      for (const t of matchedStandalone) {
        if (!(terms.length > 0 && terms.includes(t.id.toLowerCase()))) {
          out.push({ entryKind: 'standalone', key: 'standalone/' + t.id, task: t });
        }
      }
      return out.slice(0, 22);
    })();

    const safeCursor = entries.length > 0 ? Math.min(cursor, entries.length - 1) : -1;
    const selectedEntry = safeCursor >= 0 ? entries[safeCursor] : undefined;

    function activateEntry(entry: OmniEntry) {
      setOpen(false);
      setWsMenuOpen(false);
      setReply(null);
      setPendingQuestion(null);
      if (entry.entryKind === 'standalone') {
        onOpenStandalone(entry.task.id);
      } else {
        onVisit(entry.place);
      }
    }

    function activateHighlight(item: OmniHighlight) {
      if (item.kind === 'standalone-task') {
        onOpenStandalone(item.id);
        return;
      }
      onVisit({
        kind: item.kind,
        id: item.id,
        ...(item.requirementId ? { req: item.requirementId } : {})
      });
    }

    async function askMap(promptText: string, options?: { markFirstAsk?: boolean }) {
      const q = promptText.trim();
      if (!q) return;
      if (options?.markFirstAsk !== false) {
        completeFirstAsk();
      }
      askAbortRef.current?.abort();
      const ac = new AbortController();
      askAbortRef.current = ac;
      setOpen(false);
      setWsMenuOpen(false);
      setStatusNote(null);
      setOverrideWsId(null);
      setLayerMutating(false);
      setLayerSavedState(null);
      setLayerError(null);
      setAsking(true);
      setPendingQuestion(q);

      try {
        const res = await fetch('/__worknerve_next/ask-map', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Control': '1' },
          cache: 'no-store',
          signal: ac.signal,
          body: JSON.stringify({
            prompt: q,
            ...(focusedReq ? { focusedReqId: focusedReq } : {}),
            locale: language === 'en' ? 'en' : 'zh',
            ...(native?.listWorkspaces ? { workspaces: native.listWorkspaces() } : {})
          })
        });
        if (ac.signal.aborted) return;
        if (!res.ok) {
          setStatusNote(msg('暂未收到回复，请重试。'));
          return;
        }
        const body = await res.json().catch(() => null);
        if (ac.signal.aborted) return;
        const rawSetupCard = body && body.setupCard && typeof body.setupCard === 'object' && typeof body.setupCard.kind === 'string'
          ? (body.setupCard as AskMapSetupCard)
          : undefined;
        const rawLayerCard = body ? parseLayerCard(body.layerCard) : undefined;
        if (body && (typeof body.answer === 'string' || rawSetupCard || rawLayerCard)) {
          const mapAction: OmniMapAction = body.mapAction && typeof body.mapAction.kind === 'string'
            ? body.mapAction
            : { kind: 'none' };
          const rawQualityNote = typeof body.dataQualityNote === 'string' && body.dataQualityNote.trim()
            ? body.dataQualityNote.trim()
            : undefined;
          let cleanAnswer = typeof body.answer === 'string' ? body.answer.trim() : '';
          if (rawQualityNote && cleanAnswer) {
            const deduped = cleanAnswer
              .split('\n')
              .filter((line: string) => line.trim() !== rawQualityNote)
              .join('\n')
              .trim();
            if (deduped) cleanAnswer = deduped;
          }
          const mode: 'setup' | 'map' | undefined = body.mode === 'setup' || body.mode === 'map'
            ? body.mode
            : undefined;
          const parsedReply: AskMapReply = {
            question: q,
            ...(mode ? { mode } : {}),
            answer: cleanAnswer,
            ...(rawSetupCard ? { setupCard: rawSetupCard } : {}),
            ...(rawLayerCard ? { layerCard: rawLayerCard } : {}),
            highlights: Array.isArray(body.highlights) ? body.highlights : [],
            mapAction,
            suggestedWorkspace: normalizeRoutingResponse(body.suggestedWorkspace),
            ...(rawQualityNote ? { dataQualityNote: rawQualityNote } : {})
          };
          setReply(parsedReply);
          onMapAction?.(mapAction);
          setQuery('');
        } else {
          setStatusNote(msg('暂未收到回复，请重试。'));
        }
      } catch {
        if (ac.signal.aborted) return;
        const offline = buildOfflineDegradationReply(q, v, language);
        setReply(offline);
        setQuery('');
      } finally {
        if (!ac.signal.aborted) {
          setAsking(false);
          setPendingQuestion(null);
        }
      }
    }

    // Build combined workspace list for the quiet footer escalation switcher.
    const routing = reply?.suggestedWorkspace ?? null;
    const localWs = native?.listWorkspaces?.() ?? [];
    const allWorkspaces: WorkspaceAlternative[] = (() => {
      const byId = new Map<string, WorkspaceAlternative>();
      if (routing?.observationWorkspaceId) {
        byId.set(routing.observationWorkspaceId, {
          id: routing.observationWorkspaceId,
          title: msg('WorkNerve 业务观察')
        });
      }
      if (routing?.workspaceId) {
        byId.set(routing.workspaceId, {
          id: routing.workspaceId,
          title: routing.workspaceTitle,
          ...(routing.workspacePath ? { path: routing.workspacePath } : {})
        });
      }
      for (const alt of routing?.alternatives ?? []) {
        if (!byId.has(alt.id)) byId.set(alt.id, alt);
      }
      for (const ws of localWs) {
        const wsPath = ws.path ?? ws.cwd;
        const existing = byId.get(ws.workspaceId);
        if (!existing) {
          byId.set(ws.workspaceId, {
            id: ws.workspaceId,
            title: ws.title,
            ...(wsPath ? { path: wsPath } : {})
          });
        } else if (!existing.path && wsPath) {
          byId.set(ws.workspaceId, { ...existing, path: wsPath });
        }
      }
      return [...byId.values()];
    })();

    const activeWorkspace = overrideWsId
      ? allWorkspaces.find(w => w.id === overrideWsId) ?? allWorkspaces[0]
      : routing
        ? { id: routing.workspaceId, title: routing.workspaceTitle, path: routing.workspacePath }
        : allWorkspaces[0];

    const isObservationRoute = overrideWsId
      ? Boolean(
          (routing?.observationWorkspaceId && overrideWsId === routing.observationWorkspaceId) ||
          activeWorkspace?.title.includes('业务观察') ||
          activeWorkspace?.title.includes('Observation')
        )
      : (routing?.intent ?? 'observation') === 'observation';

    const routeReason = overrideWsId
      ? msg('已手动指定目标工作区')
      : routing?.reason ?? msg('查询与总结默认路由至 WorkNerve 业务观察空间，避免污染代码仓库');

    const currentRevisionKey = `r${v.snapshot.sourceRevision}`;
    const replyTargetIdsForSnooze = (r: AskMapReply | null): string[] => {
      if (!r) return [];
      const ids = r.highlights.map(item => item.id).filter(Boolean);
      if (ids.length > 0) return ids;
      if (r.mapAction.kind === 'focus-target') return [r.mapAction.target.id];
      if (focusedReq) return [focusedReq];
      return ['portfolio'];
    };

    function handleSnoozeReply() {
      if (!reply) return;
      const ids = replyTargetIdsForSnooze(reply);
      snoozeTargetAlert(ids, currentRevisionKey);
      setSnoozeVersion(n => n + 1);
      setReply(null);
      setWsMenuOpen(false);
      setStatusNote(msg('已暂缓 1 小时（有新版本变化时自动恢复提醒）'));
      if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
      statusTimerRef.current = setTimeout(() => {
        setStatusNote(prev => prev === msg('已暂缓 1 小时（有新版本变化时自动恢复提醒）') ? null : prev);
      }, 2800);
    }

    async function handleLayerCardMutation(card: AskMapLayerCard) {
      if (layerMutating || layerSavedState !== null) return;
      setLayerMutating(true);
      setLayerError(null);
      const isCreate = card.action === 'create';
      const fallbackErr = isCreate
        ? msg('保存个人图层失败，请稍后重试。')
        : msg('删除个人图层失败，请稍后重试。');
      try {
        const res = await fetch('/__worknerve_enterprise/personal-layers', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-WorkNerve-Owner-Action': '1',
            'X-WorkNerve-Control': '1'
          },
          cache: 'no-store',
          body: JSON.stringify(
            isCreate
              ? { action: 'save', spec: card.spec }
              : { action: 'delete', layerId: card.layerId }
          )
        });
        const data = await res.json().catch(() => null);
        if (!mountedRef.current) return;
        if (!res.ok || !data || data.ok === false) {
          const errText = data?.error?.message || data?.error || data?.reason || fallbackErr;
          setLayerError(term(String(errText)));
          return;
        }
        setLayerSavedState(isCreate ? 'saved' : 'deleted');
        notifyEnterpriseLayersChanged();
        onPersonalLayerChanged?.();
      } catch {
        if (mountedRef.current) {
          setLayerError(fallbackErr);
        }
      } finally {
        if (mountedRef.current) {
          setLayerMutating(false);
        }
      }
    }

    async function continueInFullChat() {
      if (!native?.startSession || launching) return;
      const rawQuestion = reply?.question || trimmed;
      if (!rawQuestion) return;
      completeFirstEscalate();
      setLaunching(true);
      setStatusNote(null);
      try {
        const { promptText, primaryTarget, carryOver } = buildSessionCarryOver(
          reply,
          rawQuestion,
          focusedReq,
          v,
          language
        );
        await native.startSession(activeWorkspace?.id, promptText, primaryTarget, carryOver);
        setOpen(false);
        setWsMenuOpen(false);
        setReply(null);
        setQuery('');
      } catch {
        setStatusNote(msg('发起会话失败，请确认 DSH 会话服务可用。'));
      } finally {
        setLaunching(false);
      }
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(true);
        setWsMenuOpen(false);
        inputRef.current?.select();
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (wsMenuOpen) { setWsMenuOpen(false); return; }
        if (open) { setOpen(false); return; }
        if (reply || asking) {
          askAbortRef.current?.abort();
          setAsking(false);
          setPendingQuestion(null);
          setReply(null);
          return;
        }
        inputRef.current?.blur();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setOpen(true);
        if (entries.length > 0) {
          setUserNavigated(true);
          setCursor(i => Math.min(entries.length - 1, i + 1));
        }
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setOpen(true);
        if (entries.length > 0) {
          setUserNavigated(true);
          setCursor(i => Math.max(0, i - 1));
        }
        return;
      }
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        e.stopPropagation();
        if (!trimmed) {
          if (open && selectedEntry) activateEntry(selectedEntry);
          return;
        }
        if ((e.ctrlKey || e.metaKey) && native?.startSession) {
          void askMap(trimmed);
          return;
        }
        if (userNavigated && selectedEntry) {
          activateEntry(selectedEntry);
          return;
        }
        if (!looksLikeQuestion(trimmed, entries) && selectedEntry) {
          activateEntry(selectedEntry);
          return;
        }
        void askMap(trimmed);
      }
    };

    const hasRealMapData = v.rows.length > 0 || standaloneTasks.length > 0;
    const askHintsDismissed = firstAskDone || readStickyFlag(FIRST_ASK_DONE_KEY);
    const escalateHintDismissed = firstEscalateDone || readStickyFlag(FIRST_ESCALATE_DONE_KEY);
    const realDataHints = !askHintsDismissed && !trimmed && hasRealMapData
      ? buildRealDataAskHints(v, language)
      : [];
    const showStageCHints = realDataHints.length > 0;
    const showLocateDropdown = !hidden && open && !searchMenuOpen && !popoverOpen
      && (entries.length > 0 || showStageCHints) && !asking && !(reply && !trimmed);
    const showReplyCard = !hidden && !showLocateDropdown && !searchMenuOpen && !popoverOpen && !rightLaneBlocked && (asking || Boolean(reply));
    const actionLabel = reply?.mapAction && reply.mapAction.kind !== 'none' ? reply.mapAction.label : null;
    const openWorkshopAction = onEscalateWorkshop ?? (native?.openWorkshopPanel ? () => native.openWorkshopPanel() : undefined);

    const restoreInputFocus = () => {
      suppressFocusOpenRef.current = true;
      requestAnimationFrame(() => {
        inputRef.current?.focus({ preventScroll: true });
        requestAnimationFrame(() => {
          suppressFocusOpenRef.current = false;
        });
      });
    };

    // Allow Escape anywhere on the map to dismiss transient dropdown / docked reply card cleanly
    // and restore focus to the triggering control instead of dropping focus to document.body.
    React.useEffect(() => {
      if (hidden || popoverOpen || rightLaneBlocked) return;
      if (!wsMenuOpen && !showLocateDropdown && !asking && !reply) return;
      const onDocKeyDown = (e: KeyboardEvent) => {
        if (e.key !== 'Escape') return;
        if (inputRef.current && e.target === inputRef.current) return;
        e.preventDefault();
        e.stopPropagation();
        if (wsMenuOpen) {
          setWsMenuOpen(false);
          requestAnimationFrame(() => {
            overlayRef.current?.querySelector<HTMLElement>('[data-omni-route-pill]')?.focus({ preventScroll: true });
          });
          return;
        }
        if (showLocateDropdown) {
          setOpen(false);
          restoreInputFocus();
          return;
        }
        askAbortRef.current?.abort();
        setAsking(false);
        setPendingQuestion(null);
        setReply(null);
        restoreInputFocus();
      };
      document.addEventListener('keydown', onDocKeyDown, true);
      return () => document.removeEventListener('keydown', onDocKeyDown, true);
    }, [hidden, popoverOpen, rightLaneBlocked, wsMenuOpen, showLocateDropdown, asking, reply]);

    if (hidden) return { capsule: null, overlay: null };

    const capsuleClass = (searchMenuOpen ? 'wn-ask-capsule' : 'wn-ask-capsule wn-finder')
      + (open ? ' is-open' : '')
      + (trimmed ? ' has-query' : '');

    const capsule = h('div', {
      ref: capsuleRef,
      className: capsuleClass,
      'data-omni-bar': '',
      'data-ask-capsule': '',
      'data-native': '',
      onClick: (e: MouseEvent) => {
        if (e.target === e.currentTarget || (e.target instanceof Element && e.target.closest('.wn-ask-icon'))) {
          setOpen(true);
          setWsMenuOpen(false);
          requestAnimationFrame(() => inputRef.current?.focus());
        }
      }
    },
      h('span', { className: 'wn-ask-icon', 'aria-hidden': true }, icon(h, trimmed ? 'agent' : 'search', 14)),
      h('input', {
        ref: inputRef,
        id: !searchMenuOpen ? 'wn-search' : undefined,
        type: 'text',
        role: 'combobox',
        className: 'wn-ask-input',
        'data-omni-input': '',
        'data-ask-input': '',
        value: query,
        placeholder: msg('问需求进展、查风险，或定位需求与任务…'),
        'aria-label': msg('搜索业务对象'),
        'aria-expanded': showLocateDropdown,
        'aria-controls': !searchMenuOpen ? 'wn-results' : undefined,
        'aria-activedescendant': showLocateDropdown && safeCursor >= 0 ? 'wn-omni-' + safeCursor : undefined,
        onFocus: () => {
          if (suppressFocusOpenRef.current) {
            suppressFocusOpenRef.current = false;
            return;
          }
          setOpen(true);
          setWsMenuOpen(false);
        },
        onChange: (e: { target: HTMLInputElement }) => {
          setQuery(e.target.value);
          setCursor(0);
          setUserNavigated(false);
          setOpen(true);
          setStatusNote(null);
        },
        onKeyDown
      }),
      !trimmed
        ? h('kbd', { className: 'wn-ask-kbd', 'aria-hidden': true }, 'Ctrl K')
        : [
            query && h('button', {
              key: 'clear',
              type: 'button',
              className: 'wn-ask-clear',
              'aria-label': msg('清空'),
              onClick: () => { setQuery(''); setCursor(0); setUserNavigated(false); inputRef.current?.focus(); }
            }, icon(h, 'close', 12)),
            h('button', {
              key: 'send',
              type: 'button',
              className: 'wn-ask-send active',
              disabled: asking,
              'aria-label': msg('发送提问'),
              'data-omni-send': '',
              onClick: () => void askMap(trimmed)
            }, upArrowIcon())
          ]);

    const hasOverlay = showLocateDropdown || showReplyCard || Boolean(statusNote);
    const overlay = hasOverlay && h('div', {
      ref: overlayRef,
      className: 'wn-omni-layer',
      'data-native': ''
    },
      // Quiet Instant Locate Dropdown anchored cleanly below the topbar capsule
      showLocateDropdown && h('div', { className: 'wn-omni-drop', 'data-omni-dropdown': '' },
        h('div', {
          role: 'listbox',
          id: 'wn-results',
          className: 'wn-omni-results',
          'aria-label': msg('搜索业务对象')
        },
          showStageCHints && h('div', {
            className: 'wn-ask-hints',
            'data-stage-c-hints': '',
            role: 'group',
            'aria-label': msg('试试直接问地图')
          },
            h('div', { className: 'wn-ask-hints-head' },
              h('span', { className: 'wn-ask-hints-label' }, msg('试试直接问地图'))),
            h('div', { className: 'wn-ask-hints-list' },
              realDataHints.map(chip =>
                h('button', {
                  key: chip.id,
                  type: 'button',
                  className: 'wn-ask-hint-chip',
                  title: chip.prompt !== chip.label ? chip.prompt : undefined,
                  'data-stage-c-hint-chip': chip.id,
                  onClick: () => {
                    completeFirstAsk();
                    void askMap(chip.prompt);
                  }
                },
                  icon(h, 'agent', 12),
                  h('span', null, chip.label))))),
          entries.map((entry, idx) => {
            const active = safeCursor === idx;
            if (entry.entryKind === 'standalone') {
              const t = entry.task;
              const owners = t.ownerIds.map(v.name).join(language === 'en' ? ', ' : '、');
              const sub = [
                msg('独立待办'),
                t.taskType,
                term(taskState[t.state] ?? t.state),
                t.plannedDate,
                owners
              ].filter(Boolean).join(' · ');
              return h('button', {
                key: entry.key,
                type: 'button',
                role: 'option',
                id: 'wn-omni-' + idx,
                'aria-selected': active,
                'data-omni-item': t.id,
                'data-omni-standalone': '',
                onMouseEnter: () => { setCursor(idx); setUserNavigated(true); },
                onClick: () => activateEntry(entry)
              },
                icon(h, 'task', 15),
                h('span', { className: 'wn-omni-item-body' },
                  h('strong', null, `${t.id} · ${t.title}`),
                  h('small', null, sub)),
                h('em', { className: 'wn-omni-kind standalone' }, msg('独立待办')));
            }
            const item = entry.place;
            return h('button', {
              key: entry.key,
              type: 'button',
              role: 'option',
              id: 'wn-omni-' + idx,
              'aria-selected': active,
              'data-omni-item': item.id,
              'data-local-context': entry.localHit ? 'true' : undefined,
              onMouseEnter: () => { setCursor(idx); setUserNavigated(true); },
              onClick: () => activateEntry(entry)
            },
              icon(h, item.kind, 15),
              h('span', { className: 'wn-omni-item-body' },
                h('strong', null,
                  item.title,
                  entry.localHit && h('em', { className: 'wn-result-local' }, language === 'en' ? 'At hand' : '当前')),
                h('small', null, item.subtitle),
                item.snippet && h('small', { className: 'wn-result-snippet' }, item.snippet)),
              h('em', { className: 'wn-omni-kind' }, term(kinds[item.kind])));
          }))),

      // In-Place Running-Mode Map Brief Reply Card docked in Right Reading Lane
      showReplyCard && h('section', {
        className: 'wn-omni-reply',
        role: 'region',
        'data-omni-reply': '',
        'aria-label': pendingQuestion || reply?.question || msg('业务地图')
      },
        h('header', { className: 'wn-omni-reply-head' },
          h('span', { className: 'wn-omni-reply-q' }, pendingQuestion || reply?.question),
          actionLabel && h('span', {
            className: 'wn-omni-reply-action',
            'data-omni-map-action': reply?.mapAction.kind
          }, term(actionLabel)),
          !asking && reply && !reply.setupCard && !reply.layerCard && h('button', {
            type: 'button',
            className: 'wn-omni-snooze',
            'data-omni-snooze': '',
            'data-tip': msg('已暂缓 1 小时（有新版本变化时自动恢复提醒）'),
            onClick: handleSnoozeReply
          }, icon(h, 'clock', 12), h('span', null, msg('暂缓 1 小时'))),
          h('button', {
            type: 'button',
            className: 'wn-omni-reply-close',
            'aria-label': msg('关闭'),
            'data-omni-reply-close': '',
            onClick: () => {
              askAbortRef.current?.abort();
              setAsking(false);
              setPendingQuestion(null);
              setReply(null);
              setLayerMutating(false);
              setLayerSavedState(null);
              setLayerError(null);
              setWsMenuOpen(false);
              restoreInputFocus();
            }
          }, icon(h, 'close', 14))),

        h('div', { className: 'wn-omni-reply-body' },
          asking
            ? h('div', { className: 'wn-omni-reply-loading' }, msg('正在结合业务地图分析…'))
            : reply && (() => {
                const snoozedHighlights = reply.highlights.filter(item =>
                  isTargetAlertSnoozed(item.id, currentRevisionKey)
                );
                const visibleHighlights = reply.highlights.filter(item =>
                  !isTargetAlertSnoozed(item.id, currentRevisionKey)
                );
                const isEn = language === 'en';
                const replyLayerTitle = reply.layerCard
                  ? (reply.layerCard.action === 'create' ? reply.layerCard.spec.title : reply.layerCard.title)
                  : '';
                const resolvedAnswer = reply.layerCard && layerSavedState === 'saved'
                  ? (isEn
                      ? `Personal layer "${replyLayerTitle}" is saved and active. Toggle it anytime in the top Layers menu.`
                      : `个人图层「${replyLayerTitle}」已保存并点亮，可在顶部「图层」菜单随时开关。`)
                  : reply.layerCard && layerSavedState === 'deleted'
                    ? (isEn
                        ? `Personal layer "${replyLayerTitle}" has been removed.`
                        : `个人图层「${replyLayerTitle}」已移除。`)
                    : localizeAskAnswer(reply.answer, language);
                const showAnswerLine = Boolean(
                  resolvedAnswer && (!reply.setupCard || resolvedAnswer !== reply.setupCard.headline)
                );
                return [
                  showAnswerLine && h('p', { key: 'ans', className: 'wn-omni-reply-text', 'data-omni-answer': '' }, resolvedAnswer),
                  reply.setupCard && h(SetupTargetCard, {
                    key: 'setup-card',
                    setupCard: reply.setupCard,
                    compact: true,
                    onApplied: (result: ApplyCandidateResult) => {
                      setReply(null);
                      setWsMenuOpen(false);
                      onSetupApplied?.(result);
                    },
                    onOpenConnections: onOpenWorkshop,
                    onEscalate: openWorkshopAction ?? (native?.startSession ? () => void continueInFullChat() : undefined)
                  }),
                  reply.layerCard && (() => {
                    const card = reply.layerCard;
                    const isCreate = card.action === 'create';
                    const layerId = isCreate ? card.spec.layerId : card.layerId;
                    const layerTitle = isCreate ? card.spec.title : card.title;
                    const presentation = isCreate ? card.spec.presentation : card.spec?.presentation;
                    const badgeLabel = presentation ? humanizeLayerPresentation(presentation) : msg('个人图层');
                    const filterSummary = formatLayerCardFilterSummary(card.spec, language);
                    const hitCount = isCreate ? card.hitCount : card.hitCount;
                    const samples = (card.sampleTitles ?? []).slice(0, 3);
                    return h('div', {
                      key: `layer-card:${card.action}:${layerId}`,
                      className: 'wn-omni-layer-card',
                      'data-omni-layer-card': card.action,
                      'data-omni-layer-id': layerId
                    },
                      h('div', { className: 'wn-omni-layer-head' },
                        h('div', { className: 'wn-omni-layer-title-wrap' },
                          icon(h, 'layers', 14),
                          h('strong', { className: 'wn-omni-layer-title' }, layerTitle)),
                        h('span', {
                          className: 'wn-omni-layer-badge',
                          'data-omni-layer-presentation': presentation ?? 'personal'
                        }, badgeLabel)),
                      typeof hitCount === 'number' && h('div', { className: 'wn-omni-layer-meta' },
                        h('span', {
                          className: 'wn-omni-layer-hits' + (hitCount === 0 ? ' zero' : ''),
                          'data-omni-layer-hits': String(hitCount)
                        }, `${msg('当前命中 ')}${hitCount}${msg(' 条')}`)),
                      filterSummary && h('small', {
                        className: 'wn-omni-layer-desc',
                        'data-omni-layer-summary': '',
                        title: filterSummary
                      }, filterSummary),
                      isCreate && card.hitCount === 0 && layerSavedState !== 'saved' && h('div', {
                        className: 'wn-omni-layer-zero',
                        'data-omni-layer-zero-hit': ''
                      }, msg('当前条件下暂未命中，仍可保存待后续数据到达')),
                      samples.length > 0 && h('div', { className: 'wn-omni-layer-samples' },
                        samples.map((sample, idx) =>
                          h('span', {
                            key: `${idx}:${sample}`,
                            className: 'wn-omni-layer-sample',
                            title: sample,
                            'data-omni-layer-sample': ''
                          }, sample))),
                      layerError && h('div', {
                        className: 'wn-setup-error',
                        role: 'alert',
                        'data-omni-layer-error': ''
                      }, layerError),
                      h('div', { className: 'wn-omni-layer-foot' },
                        layerSavedState === 'saved'
                          ? h('div', {
                              className: 'wn-omni-layer-done ok',
                              role: 'status',
                              'data-omni-layer-saved': ''
                            },
                              icon(h, 'complete', 14),
                              h('span', null, isEn ? 'Personal layer saved & active' : '已保存并点亮个人图层'))
                          : layerSavedState === 'deleted'
                            ? h('div', {
                                className: 'wn-omni-layer-done',
                                role: 'status',
                                'data-omni-layer-deleted': ''
                              },
                                icon(h, 'check', 14),
                                h('span', null, msg('已从本机移除该个人图层')))
                            : isCreate
                              ? h('button', {
                                  type: 'button',
                                  className: 'wn-ap-btn primary wn-omni-layer-cta',
                                  disabled: layerMutating,
                                  'data-save-personal-layer': layerId,
                                  onClick: () => void handleLayerCardMutation(card)
                                }, layerMutating ? msg('保存中…') : msg('保存并点亮图层'))
                              : h('button', {
                                  type: 'button',
                                  className: 'wn-ap-btn danger-solid wn-omni-layer-cta',
                                  disabled: layerMutating,
                                  'data-delete-personal-layer': layerId,
                                  onClick: () => void handleLayerCardMutation(card)
                                }, layerMutating ? msg('处理中…') : msg('确认删除图层'))));
                  })(),
                  reply.dataQualityNote && h('small', { key: 'dq', className: 'wn-omni-reply-quality' }, reply.dataQualityNote),
                  visibleHighlights.length > 0 && h('div', { key: 'hl', className: 'wn-omni-chips' },
                    visibleHighlights.map(item =>
                      h('button', {
                        key: `${item.kind}:${item.id}`,
                        type: 'button',
                        className: 'wn-omni-chip',
                        'data-omni-highlight': item.id,
                        onClick: () => activateHighlight(item)
                      },
                        h('span', null, item.title),
                        item.badge && h('small', null, item.badge)))),
                  snoozedHighlights.length > 0 && h('div', {
                    key: 'snoozed',
                    className: 'wn-omni-snoozed-note',
                    'data-omni-snoozed-summary': ''
                  },
                    h('span', null, `${msg('已暂缓提醒')} (${snoozedHighlights.length})`),
                    h('button', {
                      type: 'button',
                      'data-omni-unsnooze': '',
                      onClick: () => {
                        unsnoozeTargetAlert(snoozedHighlights.map(s => s.id), currentRevisionKey);
                        setSnoozeVersion(n => n + 1);
                      }
                    }, msg('恢复提醒')))
                ];
              })()),

        !asking && reply?.setupCard && openWorkshopAction && h('footer', { className: 'wn-omni-reply-foot wn-omni-reply-foot--workshop' },
          h('span', { className: 'wn-omni-route-label wn-omni-workshop-hint' }, msg('首次接入或深度定制平台规则')),
          h('button', {
            type: 'button',
            className: 'wn-omni-continue',
            'data-open-workshop-panel': '',
            onClick: () => {
              setReply(null);
              setWsMenuOpen(false);
              openWorkshopAction();
            }
          },
            msg('前往 Adapter 工作坊'),
            icon(h, 'external', 12))),

        !asking && reply && !reply.setupCard && !reply.layerCard && native?.startSession && h('footer', {
          className: 'wn-omni-reply-foot' + (!escalateHintDismissed ? ' has-escalate-hint' : '')
        },
          wsMenuOpen && allWorkspaces.length > 0 && h('div', {
            className: 'wn-omni-ws-menu',
            role: 'menu',
            'data-omni-workspace-menu': ''
          },
            h('div', { className: 'wn-omni-ws-head' },
              h('strong', null, msg('选择会话路由工作区')),
              overrideWsId && h('button', {
                type: 'button',
                className: 'wn-omni-ws-reset',
                onClick: () => { setOverrideWsId(null); setWsMenuOpen(false); }
              }, msg('恢复自动路由'))),
            h('small', { className: 'wn-omni-ws-reason' }, routeReason),
            allWorkspaces.map(ws => {
              const selected = activeWorkspace?.id === ws.id;
              return h('button', {
                key: ws.id,
                type: 'button',
                role: 'menuitemradio',
                'aria-checked': selected,
                'data-omni-ws-option': ws.id,
                className: 'wn-omni-ws-opt' + (selected ? ' active' : ''),
                onClick: () => { setOverrideWsId(ws.id); setWsMenuOpen(false); }
              },
                h('span', { className: 'wn-omni-ws-meta' },
                  h('strong', null, term(ws.title)),
                  ws.path && h('small', { title: ws.path }, formatWorkspacePathBasename(ws.path))),
                selected && icon(h, 'check', 14));
            })),
          h('button', {
            type: 'button',
            className: 'wn-omni-route-inline',
            'data-omni-route-pill': '',
            'data-route-intent': isObservationRoute ? 'observation' : 'code-execution',
            'aria-expanded': wsMenuOpen,
            'data-tip': routeReason,
            onClick: () => setWsMenuOpen(prev => !prev)
          },
            h('span', { className: 'wn-omni-route-label' }, activeWorkspace?.title ? term(activeWorkspace.title) : msg('WorkNerve 业务观察')),
            allWorkspaces.length > 1 && icon(h, 'chevron-down', 12)),
          h('button', {
            type: 'button',
            className: 'wn-omni-continue',
            disabled: launching,
            'data-omni-launch': '',
            onClick: () => void continueInFullChat()
          },
            launching ? msg('发起中…') : msg('在完整会话中继续'),
            !launching && icon(h, 'external', 12)),
          !escalateHintDismissed && h('span', {
            className: 'wn-omni-escalate-hint',
            'data-stage-c-escalate-hint': ''
          }, msg('自动带入业务事实与代码上下文，无需复制粘贴')))),

      statusNote && h('div', { className: 'wn-omni-note', role: 'status' }, statusNote));

    return { capsule, overlay };
  };
}
