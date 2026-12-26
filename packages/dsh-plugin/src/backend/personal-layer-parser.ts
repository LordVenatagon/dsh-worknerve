// Pure deterministic Natural-Language Personal Custom Layer Intent Parser.
// Zero Node builtins, zero I/O, zero backend/runtime imports, zero secrets.
// Converts explicit everyday Workbench topbar requests into validated
// declarative `CustomLayerSpec` (create) or target lookup (delete) intents,
// while returning `null` for all ordinary business Q&A and setup prompts.

import {
  isValidIdentifier,
  scrubSecretText,
  validateCustomLayerSpec,
  type CalendarRole,
  type CustomLayerFilter,
  type CustomLayerPresentation,
  type CustomLayerSpec,
  type DeliveryRecordCandidate,
  type NormalizedEntityKind,
  type NormalizedState
} from '@worknerve/contracts/adapter-sdk';

export type PersonalLayerSourceLabel = Readonly<{
  id: string;
  label: string;
  pluginId?: string;
}>;

export type ExistingPersonalLayerRef = Readonly<{
  layerId: string;
  title: string;
}>;

export type PersonalLayerParserContext = Readonly<{
  viewerPersonId?: string;
  sourceLabels?: readonly PersonalLayerSourceLabel[];
  existingPersonalLayers?: readonly ExistingPersonalLayerRef[];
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
    }>;

export type ParsedPersonalLayerIntent =
  | Readonly<{
      action: 'create';
      spec: CustomLayerSpec;
      matchedSourceLabels: readonly string[];
      inferredReasons: readonly string[];
    }>
  | Readonly<{
      action: 'delete';
      targetQuery: string;
      matchedLayer?: ExistingPersonalLayerRef;
    }>;

type VendorDef = Readonly<{
  key: string;
  label: string;
  enLabel: string;
  pluginHint: string;
  re: RegExp;
}>;

const VENDORS: readonly VendorDef[] = Object.freeze([
  Object.freeze({ key: 'jenkins', label: 'Jenkins', enLabel: 'Jenkins', pluginHint: 'jenkins', re: /\bjenkins\b/i }),
  Object.freeze({ key: 'gitlab', label: 'GitLab', enLabel: 'GitLab', pluginHint: 'gitlab', re: /\bgitlab\b/i }),
  Object.freeze({ key: 'github', label: 'GitHub', enLabel: 'GitHub', pluginHint: 'github', re: /\bgithub\b/i }),
  Object.freeze({ key: 'confluence', label: 'Confluence', enLabel: 'Confluence', pluginHint: 'confluence', re: /\bconfluence\b|\bwiki\b|知识库/i }),
  Object.freeze({ key: 'mattermost', label: 'Mattermost', enLabel: 'Mattermost', pluginHint: 'mattermost', re: /\bmattermost\b/i }),
  Object.freeze({ key: 'ical', label: '日历', enLabel: 'Calendar', pluginHint: 'ical', re: /\bical\b|\bicalendar\b|工作日历|企业日历/i }),
  Object.freeze({ key: 'portal', label: '需求门户', enLabel: 'Portal', pluginHint: 'portal', re: /需求平台|需求门户|待办平台|\bportal\b/i })
]);

const HOW_TO_QUESTION_RE =
  /^(?:请问)?(?:怎么|如何|怎样|为啥|为什么|什么是|有哪些|有没有|查看|看看有哪些|how\s+to\b|how\s+do\s+i\b|what\s+layers?\b|which\s+layers?\b)/i;

const DELETE_LAYER_ZH_RE =
  /(?:删除|删掉|移除|去掉|取消|清除).{0,40}(?:个人|自定义)?图层|(?:把|将).{1,40}(?:个人|自定义)?图层.{0,12}(?:删除|删掉|移除|去掉|清掉)/;
const DELETE_LAYER_EN_RE =
  /\b(?:delete|remove|drop)\s+(?:my\s+|the\s+|this\s+)?(?:personal\s+|custom\s+)?(?:[a-z0-9_-]+\s+){0,4}layer\b/i;

const CREATE_LAYER_ZH_RE =
  /(?:建一个|建个|新建|创建|添加|加一个|加个|做一个|做个|生成|配置一个|自定义一个|新增|增加).{0,60}(?:个人|自定义|业务|异常|风险|构建|部署|文档|讨论|动态|日历|窗口|任务|待办|代码)?图层|(?:把|将).{1,50}(?:做成|建成|设为|显示为|加到|保存为)(?:一个|个)?(?:个人|自定义)?图层/;
const CREATE_LAYER_EN_RE =
  /\b(?:create|add|new|make|build)\s+(?:a\s+|an\s+|my\s+)?(?:personal\s+|custom\s+)?(?:[a-z0-9_-]+\s+){0,5}layer\b/i;

const FAILED_RE = /(?:失败|报错|挂了|构建异常|异常构建|构建失败|部署失败|\bfailed\b|\bfailure\b|\berrored\b)/i;
const ABORTED_RE = /(?:中止|中断|取消构建|\baborted\b)/i;
const RUNNING_BUILD_RE = /(?:正在构建|构建中|运行中(?:的)?构建|\brunning\s+builds?\b)/i;
const SUCCEEDED_BUILD_RE = /(?:构建成功|部署成功|成功(?:的)?构建|\bsucceeded\b)/i;

const BLOCKED_RE = /(?:受阻|阻塞|卡住|\bblocked\b|\bblocker\b)/i;
const ACTIVE_RE = /(?:进行中|在研|未完成|开发中|\bin[\s-]*progress\b|\bactive\b|\bongoing\b)/i;
const COMPLETED_RE = /(?:已完成|已完结|已上线|已交付|\bcompleted\b|\bdone\b|\bfinished\b)/i;
const CANCELLED_RE = /(?:已取消|已作废|\bcancelled\b|\bcanceled\b)/i;

const DOC_RE = /(?:文档|知识库|\bwiki\b|\bconfluence\b|\bdocs?\b|\bdocuments?\b)/i;
const DISCUSSION_RE = /(?:讨论|动态|频道|沟通|留言|\bmattermost\b|\bdiscussions?\b|\bthreads?\b|\bfeed\b)/i;
const CODE_MR_RE = /(?:合并请求|代码评审|\bmr\b|\bpr\b|merge[\s-]*requests?|pull[\s-]*requests?)/i;
const CODE_BRANCH_RE = /(?:分支|\bbranches?\b)/i;
const CODE_COMMIT_RE = /(?:提交记录|代码提交|\bcommits?\b)/i;
const DEFECT_RE = /(?:缺陷|\bbugs?\b|\bdefects?\b)/i;
const INCIDENT_RE = /(?:故障|线上事故|\bincidents?\b)/i;
const BUILD_RE = /(?:构建|流水线|发版构建|\bbuilds?\b|\bpipelines?\b|\bci\b)/i;
const DEPLOY_RE = /(?:部署|发版记录|\bdeployments?\b|\bdeploy\b)/i;
const REQUIREMENT_RE = /(?:需求(?!平台|门户)|\brequirements?\b)/i;
const STANDALONE_RE = /(?:独立任务|独立待办|零散任务|未关联需求|\bstandalone\b)/i;
const MINE_RE =
  /(?:我负责|指派给我|分配给我|我名下|我参与|我的(?!个人图层|自定义图层|图层)|\bmine\b|\bassigned\s+to\s+me\b|\bmy\s+(?:tasks?|requirements?|work|items?|builds?|docs?|blockers?)\b)/i;

const FREEZE_RE = /(?:封版|封网|禁发|\bfreeze\b)/i;
const RELEASE_WINDOW_RE = /(?:发布窗口|发版窗口|发版日|发布日|\brelease[\s-]*windows?\b)/i;
const CALENDAR_RE = /(?:节假日|法定假日|工作日历|企业日历|调休|日历|\bholidays?\b|\bcalendar\b)/i;

const ALERT_PRESENTATION_RE =
  /(?:失败|报错|阻塞|受阻|异常|告警|风险|警报|角标|\bfailed\b|\bblocked\b|\balert\b|\brisk\b|\bbadge\b)/i;
const OVERLAY_PRESENTATION_RE =
  /(?:窗口|封版|封网|日历|节假日|叠加带|\bwindow\b|\bfreeze\b|\bcalendar\b|\boverlay\b)/i;
const FEED_PRESENTATION_RE =
  /(?:文档|知识库|wiki|讨论|动态|侧边|\bdoc(?:ument)?s?\b|\bdiscussion\b|\bfeed\b)/i;

const EXPLICIT_NAME_ZH_RE =
  /(?:叫(?:做)?|命名为|名为|标题(?:为|是)?)\s*[「『"“']?([^「『"“'」』"”'，,。；;！？\r\n]{2,28})[」』"”']?/;
const EXPLICIT_NAME_EN_RE =
  /\b(?:named|called|titled)\s+["']?([A-Za-z0-9][A-Za-z0-9 _.:-]{1,36})["']?/i;

const TITLE_CONTAINS_ZH_RE =
  /(?:包含|含有|关键词(?:为|是)?|关于)\s*[「『"“']?([\p{L}\p{N}_./-]{2,32})[」』"”']?/u;
const TITLE_CONTAINS_EN_RE =
  /\b(?:containing|matching|keyword|about)\s+["']?([A-Za-z0-9][A-Za-z0-9_./-]{1,32})["']?/i;

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0').slice(0, 6);
}

function toSafeSlug(parts: readonly string[], fallbackSeed: string): string {
  const raw = parts
    .join('-')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 44);
  if (raw.length >= 2) return raw;
  return `custom-${fnv1aHex(fallbackSeed)}`;
}

function cleanPhrase(raw: string): string {
  return raw
    .trim()
    .replace(/^[「『"'“”‘’（(\s]+|[」』"'“”‘’）)\s，,。；;！？!?]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function extractDeleteTargetQuery(cleanQuestion: string): string {
  let text = cleanQuestion;
  const quoted = /[「『"“']([^「『"“'」』"”']{1,60})[」』"”']/.exec(text);
  if (quoted?.[1]) return cleanPhrase(quoted[1]);

  text = text
    .replace(/^(?:请|麻烦|帮我|给我|我想|我要|可以|能否|please\s+|help\s+me\s+)/i, '')
    .replace(/(?:删除|删掉|移除|去掉|取消|清除|把|将)/g, ' ')
    .replace(/\b(?:delete|remove|drop|my|the|this|personal|custom|layer)\b/gi, ' ')
    .replace(/(?:我的|这个|该|个人|自定义|图层|一下|吧|吗|呢)/g, ' ');
  return cleanPhrase(text);
}

function tokenizeForMatch(text: string): readonly string[] {
  const lower = text.toLowerCase();
  const ascii = lower.match(/[a-z0-9][a-z0-9_.-]{1,}/g) ?? [];
  const cjkRuns = lower.match(/[\p{Script=Han}]{2,}/gu) ?? [];
  const tokens = new Set<string>([...ascii, ...cjkRuns]);
  for (const run of cjkRuns) {
    if (run.length > 2) {
      for (let i = 0; i <= run.length - 2; i += 1) {
        tokens.add(run.slice(i, i + 2));
      }
    }
  }
  return [...tokens];
}

function matchExistingPersonalLayer(
  cleanQuestion: string,
  targetQuery: string,
  existing: readonly ExistingPersonalLayerRef[] | undefined
): ExistingPersonalLayerRef | undefined {
  if (!existing || existing.length === 0) return undefined;
  const qLower = cleanQuestion.toLowerCase();
  const tLower = targetQuery.toLowerCase();

  // 1) Exact layerId match
  for (const layer of existing) {
    const idLower = layer.layerId.toLowerCase();
    if ((tLower && tLower === idLower) || qLower.includes(idLower)) return layer;
  }

  // 2) Exact title match
  if (tLower) {
    for (const layer of existing) {
      if (layer.title.trim().toLowerCase() === tLower) return layer;
    }
  }

  // 3) Substring match on title or layerId
  if (tLower.length >= 2) {
    const subHits = existing.filter(layer => {
      const titleLower = layer.title.trim().toLowerCase();
      const idLower = layer.layerId.toLowerCase();
      return (
        titleLower.includes(tLower) ||
        (titleLower.length >= 2 && tLower.includes(titleLower)) ||
        idLower.includes(tLower)
      );
    });
    if (subHits.length === 1) return subHits[0];
    if (subHits.length > 1) {
      return [...subHits].sort((a, b) => b.title.length - a.title.length)[0];
    }
  }

  // 4) Token overlap score
  const queryTokens = tokenizeForMatch(tLower || qLower);
  if (queryTokens.length > 0) {
    let best: ExistingPersonalLayerRef | undefined;
    let bestScore = 0;
    for (const layer of existing) {
      const haystack = `${layer.layerId} ${layer.title}`.toLowerCase();
      let score = 0;
      for (const tok of queryTokens) {
        if (haystack.includes(tok)) score += tok.length;
      }
      if (score > bestScore) {
        bestScore = score;
        best = layer;
      }
    }
    if (best && bestScore >= 2) return best;
  }

  // 5) Unambiguous single existing layer when user says "删除我的个人图层"
  if (!tLower && existing.length === 1) {
    return existing[0];
  }

  return undefined;
}

function inferPresentation(
  cleanQuestion: string,
  filter: CustomLayerFilter
): CustomLayerPresentation {
  if (
    filter.deliveryStatuses?.includes('failed') ||
    filter.deliveryStatuses?.includes('aborted') ||
    filter.phases?.includes('blocked') ||
    ALERT_PRESENTATION_RE.test(cleanQuestion)
  ) {
    return 'badge-alert';
  }
  if (
    (filter.calendarRoles && filter.calendarRoles.length > 0) ||
    OVERLAY_PRESENTATION_RE.test(cleanQuestion)
  ) {
    return 'overlay-band';
  }
  if (
    filter.entityKinds?.includes('work.document') ||
    filter.entityKinds?.includes('work.discussion') ||
    FEED_PRESENTATION_RE.test(cleanQuestion)
  ) {
    return 'side-feed';
  }
  return 'timeline-track';
}

function buildLayerTitle(
  cleanQuestion: string,
  matchedSourceLabels: readonly string[],
  matchedVendors: readonly VendorDef[],
  filter: CustomLayerFilter,
  isMine: boolean
): string {
  const explicitZh = EXPLICIT_NAME_ZH_RE.exec(cleanQuestion)?.[1];
  if (explicitZh) {
    const cleaned = cleanPhrase(explicitZh).replace(/(?:个人|自定义)?图层$/, '').trim();
    if (cleaned.length >= 2) return cleaned.slice(0, 40);
  }
  const explicitEn = EXPLICIT_NAME_EN_RE.exec(cleanQuestion)?.[1];
  if (explicitEn) {
    const cleaned = cleanPhrase(explicitEn).replace(/\s+layer$/i, '').trim();
    if (cleaned.length >= 2) return cleaned.slice(0, 48);
  }

  const parts: string[] = [];
  if (isMine) parts.push('我的');
  if (matchedVendors.length > 0) {
    parts.push(matchedVendors[0]!.label);
  } else if (matchedSourceLabels.length > 0) {
    parts.push(matchedSourceLabels[0]!.slice(0, 16));
  }

  if (filter.deliveryStatuses?.includes('failed')) parts.push('失败构建');
  else if (filter.deliveryStatuses?.includes('aborted')) parts.push('中止构建');
  else if (filter.deliveryStatuses?.includes('running')) parts.push('运行中构建');
  else if (filter.deliveryStatuses?.includes('succeeded')) parts.push('成功构建');

  if (filter.phases?.includes('blocked')) parts.push('阻塞项');
  else if (filter.completionStates?.includes('not-complete')) parts.push('进行中');
  else if (filter.completionStates?.includes('complete')) parts.push('已完成');
  else if (filter.completionStates?.includes('cancelled')) parts.push('已取消');

  if (filter.standaloneOnly) {
    parts.push('独立任务');
  } else if (filter.calendarRoles && filter.calendarRoles.length > 0) {
    if (filter.calendarRoles.includes('enterprise-freeze') && filter.calendarRoles.includes('enterprise-release')) {
      parts.push('封版与发版窗口');
    } else if (filter.calendarRoles.includes('enterprise-freeze')) {
      parts.push('封版窗口');
    } else if (filter.calendarRoles.includes('enterprise-release')) {
      parts.push('发版窗口');
    } else {
      parts.push('日历窗口');
    }
  } else if (filter.entityKinds && filter.entityKinds.length > 0) {
    if (filter.entityKinds.includes('work.document')) parts.push('文档');
    else if (filter.entityKinds.includes('work.discussion')) parts.push('讨论动态');
    else if (filter.entityKinds.includes('work.defect')) parts.push('缺陷');
    else if (filter.entityKinds.includes('work.incident')) parts.push('故障');
    else if (filter.entityKinds.some(k => k.startsWith('code.'))) parts.push('代码变更');
    else if (filter.entityKinds.some(k => k.startsWith('delivery.')) && !filter.deliveryStatuses?.length) parts.push('构建部署');
    else if (filter.entityKinds.includes('work.requirement')) parts.push('需求');
  }

  if (filter.titleContains && !parts.some(p => p.toLowerCase().includes(filter.titleContains!.toLowerCase()))) {
    parts.push(filter.titleContains);
  }

  const composed = parts.join(' ').replace(/\s+/g, ' ').trim();
  if (composed.length >= 2) return composed.slice(0, 40);

  // Fallback: extract descriptor phrase immediately preceding "图层" / "layer"
  const zhDesc = /(?:建一个|建个|新建|创建|添加|加一个|加个|做一个|做个|生成|新增|增加)([^，,。；;！？\r\n]{2,24}?)(?:的)?(?:个人|自定义)?图层/.exec(cleanQuestion)?.[1];
  if (zhDesc) {
    const cleaned = cleanPhrase(zhDesc).replace(/^一个|^个|^我的/, '').trim();
    if (cleaned.length >= 2) return cleaned.slice(0, 32);
  }
  return '个人自定义图层';
}

function isEnglishPrompt(text: string): boolean {
  return !/[\p{Script=Han}]/u.test(text) && /[A-Za-z]/.test(text);
}

function buildFilterSummary(
  filter: CustomLayerFilter,
  matchedVendors: readonly VendorDef[],
  matchedSourceLabels: readonly string[],
  isEnglish: boolean
): string {
  const tokens: string[] = [];
  const addToken = (token: string | undefined) => {
    const trimmed = token?.trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (tokens.some(existing => existing.toLowerCase() === key)) return;
    tokens.push(trimmed);
  };

  if (filter.ownerRefs && filter.ownerRefs.length > 0) {
    addToken(isEnglish ? 'Assigned to me' : '我负责');
  }

  if (matchedVendors.length > 0) {
    for (const vendor of matchedVendors.slice(0, 2)) {
      if (vendor.key === 'ical' && filter.calendarRoles && filter.calendarRoles.length > 0) continue;
      addToken(isEnglish ? vendor.enLabel : vendor.label);
    }
  } else if (matchedSourceLabels.length > 0) {
    for (const label of matchedSourceLabels.slice(0, 2)) {
      addToken(label.slice(0, 24));
    }
  } else if (filter.sourceInstanceIds && filter.sourceInstanceIds.length > 0) {
    for (const id of filter.sourceInstanceIds.slice(0, 2)) {
      addToken(id.slice(0, 24));
    }
  }

  if (filter.deliveryStatuses && filter.deliveryStatuses.length > 0) {
    const statusMap: Record<DeliveryRecordCandidate['status'], readonly [string, string]> = {
      failed: ['失败构建', 'Failed builds'],
      aborted: ['中止构建', 'Aborted builds'],
      running: ['运行中构建', 'Running builds'],
      succeeded: ['成功构建', 'Succeeded builds'],
      unknown: ['未知状态构建', 'Unknown builds']
    };
    for (const st of filter.deliveryStatuses) {
      const pair = statusMap[st];
      addToken(pair ? (isEnglish ? pair[1] : pair[0]) : st);
    }
  }

  if (filter.phases && filter.phases.length > 0) {
    for (const ph of filter.phases) {
      addToken(ph === 'blocked' ? (isEnglish ? 'Blocked' : '受阻') : ph);
    }
  }

  if (filter.completionStates && filter.completionStates.length > 0) {
    const completionMap: Record<NormalizedState['completion'], readonly [string, string]> = {
      'not-complete': ['未完成', 'Open'],
      complete: ['已完成', 'Completed'],
      cancelled: ['已取消', 'Cancelled'],
      unknown: ['状态未知', 'Unknown status']
    };
    for (const cs of filter.completionStates) {
      const pair = completionMap[cs];
      addToken(pair ? (isEnglish ? pair[1] : pair[0]) : cs);
    }
  }

  if (filter.standaloneOnly) {
    addToken(isEnglish ? 'Standalone tasks' : '独立待办');
  } else if (filter.linkedOnly) {
    addToken(isEnglish ? 'Linked items' : '需求关联项');
  }

  if (filter.calendarRoles && filter.calendarRoles.length > 0) {
    if (filter.calendarRoles.length >= 4) {
      addToken(isEnglish ? 'Calendar windows' : '企业与法定日历');
    } else {
      const roleMap: Record<CalendarRole, readonly [string, string]> = {
        'enterprise-freeze': ['封版窗口', 'Freeze windows'],
        'enterprise-release': ['发版窗口', 'Release windows'],
        'public-statutory': ['法定节假日', 'Statutory holidays'],
        'enterprise-workday': ['企业工作日', 'Workdays'],
        'personal-private': ['个人日程', 'Personal calendar']
      };
      for (const role of filter.calendarRoles) {
        const pair = roleMap[role];
        addToken(pair ? (isEnglish ? pair[1] : pair[0]) : role);
      }
    }
  }

  if (filter.entityKinds && filter.entityKinds.length > 0) {
    const hasBuild = filter.entityKinds.includes('delivery.build');
    const hasDeploy = filter.entityKinds.includes('delivery.deployment');
    let addedDeliveryCombined = false;
    const kindMap: Partial<Record<NormalizedEntityKind, readonly [string, string]>> = {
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
        if (!addedDeliveryCombined) {
          addToken(isEnglish ? 'Builds & deployments' : '构建部署');
          addedDeliveryCombined = true;
        }
        continue;
      }
      const pair = kindMap[ek];
      addToken(pair ? (isEnglish ? pair[1] : pair[0]) : ek);
    }
  }

  if (filter.titleContains) {
    const kw = filter.titleContains.trim();
    if (kw && !tokens.some(t => t.toLowerCase() === kw.toLowerCase())) {
      addToken(isEnglish ? `Matches "${kw}"` : `含「${kw}」`);
    }
  }

  const prefix = isEnglish ? 'Filter: ' : '筛选条件：';
  if (tokens.length === 0) {
    return `${prefix}${isEnglish ? 'All authorized items' : '全部已授权记录'}`;
  }
  return `${prefix}${tokens.slice(0, 5).join(' · ')}`.slice(0, 120);
}

export function parsePersonalLayerIntent(
  question: string,
  context?: PersonalLayerParserContext
): ParsedPersonalLayerIntent | null {
  const raw = String(question ?? '').trim();
  if (!raw) return null;

  const cleanQuestion = scrubSecretText(raw);
  if (!cleanQuestion || HOW_TO_QUESTION_RE.test(cleanQuestion)) return null;

  // 1) Explicit delete intent
  if (DELETE_LAYER_ZH_RE.test(cleanQuestion) || DELETE_LAYER_EN_RE.test(cleanQuestion)) {
    const targetQuery = extractDeleteTargetQuery(cleanQuestion);
    const matchedLayer = matchExistingPersonalLayer(cleanQuestion, targetQuery, context?.existingPersonalLayers);
    return Object.freeze({
      action: 'delete' as const,
      targetQuery,
      ...(matchedLayer ? { matchedLayer } : {})
    });
  }

  // 2) Explicit create intent
  if (!CREATE_LAYER_ZH_RE.test(cleanQuestion) && !CREATE_LAYER_EN_RE.test(cleanQuestion)) {
    return null;
  }

  const sourceLabels = context?.sourceLabels ?? [];
  const lower = cleanQuestion.toLowerCase();
  const matchedSourceIds: string[] = [];
  const matchedSourceLabels: string[] = [];
  const matchedVendors: VendorDef[] = [];
  const unmatchedVendorHints: string[] = [];
  const reasons: string[] = [];

  // Match declared sourceLabels by direct id or label
  for (const src of sourceLabels) {
    const idLower = src.id.trim().toLowerCase();
    const labelLower = src.label.trim().toLowerCase();
    if (
      (idLower.length >= 2 && lower.includes(idLower)) ||
      (labelLower.length >= 2 && lower.includes(labelLower))
    ) {
      if (!matchedSourceIds.includes(src.id)) {
        matchedSourceIds.push(src.id);
        matchedSourceLabels.push(src.label);
      }
    }
  }

  // Match known platform vendors against sourceLabels or fallback hint
  for (const vendor of VENDORS) {
    if (!vendor.re.test(cleanQuestion)) continue;
    matchedVendors.push(vendor);
    let foundInSources = false;
    for (const src of sourceLabels) {
      const hay = `${src.id} ${src.label} ${src.pluginId ?? ''}`.toLowerCase();
      if (hay.includes(vendor.pluginHint)) {
        foundInSources = true;
        if (!matchedSourceIds.includes(src.id)) {
          matchedSourceIds.push(src.id);
          matchedSourceLabels.push(src.label);
        }
      }
    }
    if (!foundInSources && vendor.key !== 'ical' && vendor.key !== 'portal') {
      unmatchedVendorHints.push(vendor.label);
    }
  }

  // Extract status / delivery / entity / calendar / ownership filters
  const deliveryStatuses: DeliveryRecordCandidate['status'][] = [];
  if (FAILED_RE.test(cleanQuestion)) deliveryStatuses.push('failed');
  if (ABORTED_RE.test(cleanQuestion)) deliveryStatuses.push('aborted');
  if (RUNNING_BUILD_RE.test(cleanQuestion)) deliveryStatuses.push('running');
  if (SUCCEEDED_BUILD_RE.test(cleanQuestion)) deliveryStatuses.push('succeeded');

  const completionStates: NormalizedState['completion'][] = [];
  const phases: string[] = [];
  if (deliveryStatuses.length === 0) {
    if (BLOCKED_RE.test(cleanQuestion)) {
      phases.push('blocked');
      completionStates.push('not-complete');
      reasons.push('blocked');
    } else if (ACTIVE_RE.test(cleanQuestion)) {
      completionStates.push('not-complete');
      reasons.push('active');
    } else if (COMPLETED_RE.test(cleanQuestion)) {
      completionStates.push('complete');
      reasons.push('complete');
    } else if (CANCELLED_RE.test(cleanQuestion)) {
      completionStates.push('cancelled');
      reasons.push('cancelled');
    }
  } else {
    reasons.push(`delivery:${deliveryStatuses.join(',')}`);
  }

  const standaloneOnly = STANDALONE_RE.test(cleanQuestion) && deliveryStatuses.length === 0;
  if (standaloneOnly) reasons.push('standalone');

  const entityKinds: NormalizedEntityKind[] = [];
  const addKind = (k: NormalizedEntityKind) => {
    if (!entityKinds.includes(k)) entityKinds.push(k);
  };
  if (DOC_RE.test(cleanQuestion)) addKind('work.document');
  if (DISCUSSION_RE.test(cleanQuestion)) addKind('work.discussion');
  if (CODE_MR_RE.test(cleanQuestion)) addKind('code.merge-request');
  if (CODE_BRANCH_RE.test(cleanQuestion)) addKind('code.branch');
  if (CODE_COMMIT_RE.test(cleanQuestion)) addKind('code.commit');
  if (DEFECT_RE.test(cleanQuestion)) addKind('work.defect');
  if (INCIDENT_RE.test(cleanQuestion)) addKind('work.incident');
  if (deliveryStatuses.length === 0) {
    if (BUILD_RE.test(cleanQuestion)) {
      addKind('delivery.build');
      addKind('delivery.deployment');
    } else if (DEPLOY_RE.test(cleanQuestion)) {
      addKind('delivery.deployment');
    }
  }
  if (!standaloneOnly && entityKinds.length === 0 && REQUIREMENT_RE.test(cleanQuestion) && deliveryStatuses.length === 0) {
    addKind('work.requirement');
  }

  const calendarRoles: CalendarRole[] = [];
  const addCalRole = (r: CalendarRole) => {
    if (!calendarRoles.includes(r)) calendarRoles.push(r);
  };
  if (FREEZE_RE.test(cleanQuestion)) addCalRole('enterprise-freeze');
  if (RELEASE_WINDOW_RE.test(cleanQuestion)) addCalRole('enterprise-release');
  if (CALENDAR_RE.test(cleanQuestion) && calendarRoles.length === 0) {
    addCalRole('enterprise-freeze');
    addCalRole('enterprise-release');
    addCalRole('public-statutory');
    addCalRole('enterprise-workday');
  }

  const isMine = MINE_RE.test(cleanQuestion);
  const viewerPersonId =
    typeof context?.viewerPersonId === 'string' && context.viewerPersonId.trim().length > 0
      ? context.viewerPersonId.trim()
      : undefined;
  const ownerRefs = isMine && viewerPersonId ? [viewerPersonId] : undefined;
  if (ownerRefs) reasons.push('mine');

  // Explicit titleContains or unmatched vendor fallback
  let titleContains: string | undefined;
  const zhContains = TITLE_CONTAINS_ZH_RE.exec(cleanQuestion)?.[1];
  const enContains = TITLE_CONTAINS_EN_RE.exec(cleanQuestion)?.[1];
  const rawContains = cleanPhrase(zhContains ?? enContains ?? '');
  if (rawContains.length >= 2 && !/^(?:图层|个人图层|自定义图层|layer)$/i.test(rawContains)) {
    titleContains = rawContains.slice(0, 60);
  } else if (
    unmatchedVendorHints.length > 0 &&
    matchedSourceIds.length === 0 &&
    entityKinds.length === 0 &&
    calendarRoles.length === 0
  ) {
    titleContains = unmatchedVendorHints[0];
  } else if (
    unmatchedVendorHints.length > 0 &&
    matchedSourceIds.length === 0 &&
    deliveryStatuses.length > 0
  ) {
    // Preserve vendor context when sourceLabels was not supplied
    titleContains = unmatchedVendorHints[0];
  }

  const filter: CustomLayerFilter = Object.freeze({
    ...(entityKinds.length > 0 ? { entityKinds: Object.freeze(entityKinds) } : {}),
    ...(matchedSourceIds.length > 0 ? { sourceInstanceIds: Object.freeze(matchedSourceIds) } : {}),
    ...(standaloneOnly ? { standaloneOnly: true } : {}),
    ...(completionStates.length > 0 ? { completionStates: Object.freeze(completionStates) } : {}),
    ...(phases.length > 0 ? { phases: Object.freeze(phases) } : {}),
    ...(deliveryStatuses.length > 0 ? { deliveryStatuses: Object.freeze(deliveryStatuses) } : {}),
    ...(calendarRoles.length > 0 ? { calendarRoles: Object.freeze(calendarRoles) } : {}),
    ...(ownerRefs ? { ownerRefs: Object.freeze(ownerRefs) } : {}),
    ...(titleContains ? { titleContains } : {})
  });

  const presentation = inferPresentation(cleanQuestion, filter);
  const title = buildLayerTitle(cleanQuestion, matchedSourceLabels, matchedVendors, filter, isMine);

  const slugParts: string[] = [];
  if (isMine) slugParts.push('mine');
  for (const v of matchedVendors) slugParts.push(v.key);
  if (matchedVendors.length === 0 && matchedSourceIds.length > 0) slugParts.push(matchedSourceIds[0]!);
  for (const ds of deliveryStatuses) slugParts.push(ds);
  for (const ph of phases) slugParts.push(ph);
  for (const cs of completionStates) {
    if (!phases.length) slugParts.push(cs === 'not-complete' ? 'active' : cs);
  }
  if (standaloneOnly) slugParts.push('standalone');
  for (const ek of entityKinds) slugParts.push(ek.split('.').pop() ?? ek);
  for (const cr of calendarRoles) slugParts.push(cr.replace(/^enterprise-/, ''));
  if (titleContains && /^[a-z0-9._-]+$/i.test(titleContains)) slugParts.push(titleContains);

  const slug = toSafeSlug(slugParts, `${title}|${JSON.stringify(filter)}`);
  const candidateId = `personal-${slug}`;
  const layerId = isValidIdentifier(candidateId) ? candidateId : `personal-layer-${fnv1aHex(cleanQuestion)}`;

  const description = buildFilterSummary(
    filter,
    matchedVendors,
    matchedSourceLabels,
    isEnglishPrompt(cleanQuestion)
  );

  const spec: CustomLayerSpec = Object.freeze({
    layerId,
    version: '1',
    title,
    description,
    presentation,
    defaultVisible: true,
    order: 80,
    filter,
    groupKey: 'personal-layer'
  });

  const validation = validateCustomLayerSpec(spec);
  if (!validation.ok) return null;

  return Object.freeze({
    action: 'create' as const,
    spec,
    matchedSourceLabels: Object.freeze(matchedSourceLabels),
    inferredReasons: Object.freeze(reasons)
  });
}
