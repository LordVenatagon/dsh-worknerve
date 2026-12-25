// Pure deterministic Setup & Datasource Evolution Intent Parser for unified ask-map.
// Zero Node builtins, filesystem, network, or secret material.

import {
  ADAPTER_SDK_VERSION, isValidAllowedHost, isValidIdentifier, scrubSecretText,
  type AdapterAuthMode, type AdapterTestFixture, type AssetScope, type AuthorityDeclaration,
  type CalendarPolicySpec, type ConsumptionHint, type CorrelationRuleSpec, type CustomModuleSpec,
  type EnterpriseStandardSpec, type IdentityAlignmentRule, type NormalizedEntityKind,
  type SemanticDescriptor, type SourceTopologyInstance, type SystemResourceDescriptorRef, type TrustedAssetPackageManifest
} from '@worknerve/contracts/adapter-sdk';

export type SetupIntentKind = 'scan-local' | 'starter-template' | 'connect-urls' | 'add-or-edit-source' | 'diagnose-connection' | 'none';
export type ParsedPlatformHint = Readonly<{
  pluginId: string; sourceInstanceId: string; displayName: string; baseUrl: string;
  authMode: 'public' | 'token' | 'browser-session'; capabilities: readonly string[];
}>;
export type SetupIntentAnalysis = Readonly<{
  kind: SetupIntentKind; enterpriseName?: string; platforms: readonly ParsedPlatformHint[];
  wantsReplaceUrlFor?: string; rawUrls: readonly string[]; reason: string;
}>;

type ExistingSourceRef = Readonly<{ sourceInstanceId: string; pluginId: string; displayName: string; baseUrl?: string }>;
type SetupAssemblyResult = Readonly<{
  packageId: string; packageVersion: string; scope?: AssetScope; systemId?: string;
  dependsOnEnterprise?: Readonly<{ packageId: string; minVersion: string }>;
  protocolVersion?: string; sdkVersion?: string; networkOrigin?: 'external-prep' | 'intranet';
  plugins?: readonly Readonly<{ pluginId: string; pluginVersion: string }>[]; customModules?: readonly CustomModuleSpec[];
  topology: readonly SourceTopologyInstance[]; semantics: readonly SemanticDescriptor[];
  correlationRules: readonly CorrelationRuleSpec[]; identityRules: readonly IdentityAlignmentRule[];
  standards: readonly EnterpriseStandardSpec[]; calendarPolicy?: CalendarPolicySpec;
  authorities: readonly AuthorityDeclaration[]; consumptionHints: readonly ConsumptionHint[];
  layers?: TrustedAssetPackageManifest['layers']; resourceDescriptors?: readonly SystemResourceDescriptorRef[];
  fixtures: readonly AdapterTestFixture[]; evidenceRefs: readonly string[];
}>;
type PlatformPreset = Readonly<{
  pluginId: string; baseId: string; name: string; url: string; auth: AdapterAuthMode;
  caps: readonly string[]; ops: readonly string[]; entity: NormalizedEntityKind; re: RegExp;
}>;

const defPreset = (
  pluginId: string, baseId: string, name: string, url: string, auth: AdapterAuthMode,
  caps: readonly string[], ops: readonly string[], entity: NormalizedEntityKind, re: RegExp
): PlatformPreset => Object.freeze({ pluginId, baseId, name, url, auth, caps, ops, entity, re });

const PRESETS: Readonly<Record<string, PlatformPreset>> = {
  'public.ical': defPreset('public.ical', 'calendar-main', '企业工作日历 (.ics)', 'https://calendar.corp.internal/work.ics', 'public', ['calendar.read', 'calendar.subscribe'], ['calendar.feed.read'], 'calendar.window', /\.ics(?:$|[/?#\s])|icalendar|\bical\b|calendar|工作日历|企业日历|日历/i),
  'public.gitlab': defPreset('public.gitlab', 'gitlab-main', 'GitLab 代码仓', 'https://gitlab.corp.internal', 'token', ['code.read'], ['gitlab.version.read', 'gitlab.branches.list', 'gitlab.merge_requests.list', 'gitlab.commits.list'], 'code.merge-request', /gitlab/i),
  'public.github': defPreset('public.github', 'github-main', 'GitHub 代码与事项', 'https://github.com', 'token', ['requirements.read', 'code.read'], ['github.cli.check', 'github.repository.read'], 'code.merge-request', /github/i),
  'public.jenkins': defPreset('public.jenkins', 'jenkins-main', 'Jenkins 构建发布', 'https://jenkins.corp.internal', 'token', ['deployments.read'], ['jenkins.info.read', 'jenkins.job.builds.list'], 'delivery.build', /jenkins/i),
  'public.confluence': defPreset('public.confluence', 'confluence-main', 'Confluence 知识库', 'https://wiki.corp.internal', 'token', ['requirements.read'], ['confluence.spaces.list', 'confluence.content.list'], 'work.document', /confluence|wiki|知识库/i),
  'public.mattermost': defPreset('public.mattermost', 'mattermost-main', 'Mattermost 协作频道', 'https://mattermost.corp.internal', 'token', ['tasks.read'], ['mattermost.system.ping', 'mattermost.user.me', 'mattermost.channel.posts.list'], 'work.discussion', /mattermost|(?:^|[^a-z0-9])mm(?:$|[^a-z0-9])/i),
  'enterprise.custom.portal': defPreset('enterprise.custom.portal', 'portal-main', '自研需求与待办平台', 'https://portal.corp.internal', 'browser-session', ['requirements.read', 'tasks.read'], ['portal.req.query', 'portal.todo.list'], 'work.requirement', /(?:需求平台|需求门户|待办平台|自研平台|内部门户|\bportal\b)/i)
};
const ORDERED_PRESETS = Object.values(PRESETS);
const SCAN_LOCAL_RE = /(?:扫描本机|检测本机|探测本机|看看本机已登录|本机已登录|本机登录|本机环境|scan\s+local|detect\s+local|probe\s+local|local\s+log(?:in|ged))/i;
const STARTER_RE = /(?:试用基础|基础企业模板|基础模板|默认模板|快速开始|快速试用|示例模板|starter\s+template|default\s+template|quick\s*(?:start|try))/i;
const DIAGNOSE_RE = /(?:为什么连不上|连不上|不可达|连接状态|怎么登录|如何登录|检查连接|连接失败|凭证过期|无法连接|why\s+can'?t\s+connect|unreachable|connection\s+status|how\s+to\s+log\s*in|check\s+connection)/i;
const EDIT_VERB_RE = /(?:修改|更换|替换|改成|改为|更新|切换|重绑|replace|update|change|edit|rebind)/i;
const ADD_VERB_RE = /(?:新增|添加|再接|增加|接入|绑定|add\s+(?:a\s+)?(?:new\s+)?|connect\s+)/i;
const SOURCE_NOUN_RE = /(?:数据源|平台|地址|域名|接口|\burl\b|\bsource\b|\bendpoint\b)/i;
const COLD_ONBOARD_RE = /(?:接入|连接|构建|配置|开始使用|connect|onboard|setup|build\s+adapter)/i;
const URL_TOKEN_RE = /https?:\/\/[^\s"'<>`()[\]{}（）【】《》「」『』，。；：！？、]+/gi;

function sanitizeUrl(raw: string): string | undefined {
  const trimmed = raw.trim().replace(/[.,;:!?)\]}'"，。；：！？、（）【】《》「」『』]+$/g, '');
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !isValidAllowedHost(parsed.host)) return undefined;
    return `${parsed.protocol}//${parsed.host.toLowerCase()}${parsed.pathname.replace(/\/+$/, '')}`;
  } catch { return undefined; }
}

const classifyPlugin = (text: string, urlText = ''): string =>
  ORDERED_PRESETS.find(p => p.pluginId !== 'enterprise.custom.portal' && p.re.test(`${urlText} ${text}`))?.pluginId ?? 'enterprise.custom.portal';

function inferAuthMode(pluginId: string, ctxText: string): AdapterAuthMode {
  const preset = PRESETS[pluginId] ?? PRESETS['enterprise.custom.portal']!;
  if (pluginId === 'enterprise.custom.portal') return /\b(?:token|pat|bearer|api[_-]?key)\b|令牌/i.test(ctxText) ? 'token' : 'browser-session';
  if (pluginId === 'public.ical') return /\b(?:token|private)\b|私有|令牌/i.test(ctxText) ? 'token' : 'public';
  if ((pluginId === 'public.confluence' || pluginId === 'public.mattermost') && /(?:浏览器|sso|cookie|browser[-\s]*session)/i.test(ctxText)) return 'browser-session';
  return preset.auth;
}

function makeHint(pluginId: string, sourceInstanceId: string, baseUrl: string, authMode?: AdapterAuthMode): ParsedPlatformHint {
  const p = PRESETS[pluginId] ?? PRESETS['enterprise.custom.portal']!;
  return Object.freeze({ pluginId: p.pluginId, sourceInstanceId, displayName: p.name, baseUrl, authMode: authMode ?? p.auth, capabilities: Object.freeze([...p.caps]) });
}

const starterHints = (): readonly ParsedPlatformHint[] => Object.freeze([
  makeHint('enterprise.custom.portal', 'portal-main', PRESETS['enterprise.custom.portal']!.url),
  makeHint('public.gitlab', 'gitlab-main', PRESETS['public.gitlab']!.url),
  makeHint('public.jenkins', 'jenkins-main', PRESETS['public.jenkins']!.url)
]);

function matchExistingTarget(prompt: string, existing: readonly ExistingSourceRef[], parsedPids: readonly string[]): ExistingSourceRef | undefined {
  const lower = prompt.toLowerCase();
  for (const src of existing) {
    if (lower.includes(src.sourceInstanceId.toLowerCase()) || (src.displayName.trim().length >= 2 && lower.includes(src.displayName.trim().toLowerCase()))) return src;
  }
  if (EDIT_VERB_RE.test(prompt) && !ADD_VERB_RE.test(prompt)) {
    for (const pid of parsedPids) {
      const hit = existing.find(s => s.pluginId === pid);
      if (hit) return hit;
    }
    const implied = classifyPlugin(prompt);
    if (implied !== 'enterprise.custom.portal' || PRESETS['enterprise.custom.portal']!.re.test(prompt)) return existing.find(s => s.pluginId === implied);
  }
  return undefined;
}

export function analyzeSetupIntent(
  prompt: string,
  options?: { hasInstalledEnterprise?: boolean; existingSources?: readonly ExistingSourceRef[] }
): SetupIntentAnalysis {
  const rawText = String(prompt ?? '').trim();
  const cleanPrompt = scrubSecretText(rawText);
  const enterpriseName = /(?:企业|公司|组织)(?:名称)?\s*[：:为是]\s*([\p{L}\p{N}_-]{2,24})/u.exec(cleanPrompt)?.[1]?.trim() ??
    /\b(?:enterprise|company|org)\s*[:=]\s*([A-Za-z0-9][A-Za-z0-9 _.-]{1,28})/i.exec(cleanPrompt)?.[1]?.trim();
  const existing = options?.existingSources ?? [];
  const urlMatches: Array<{ url: string; start: number; end: number }> = [];
  const seenUrls = new Set<string>();
  URL_TOKEN_RE.lastIndex = 0;
  for (let m = URL_TOKEN_RE.exec(rawText); m !== null; m = URL_TOKEN_RE.exec(rawText)) {
    const cleanUrl = sanitizeUrl(m[0]);
    if (cleanUrl && !seenUrls.has(cleanUrl)) {
      seenUrls.add(cleanUrl);
      urlMatches.push({ url: cleanUrl, start: m.index, end: m.index + m[0].length });
    }
  }
  const rawUrls = Object.freeze(urlMatches.map(u => u.url));
  const finish = (kind: SetupIntentKind, reason: string, platforms: readonly ParsedPlatformHint[] = [], wantsReplaceUrlFor?: string): SetupIntentAnalysis =>
    Object.freeze({ kind, ...(enterpriseName ? { enterpriseName } : {}), platforms: Object.freeze([...platforms]), ...(wantsReplaceUrlFor ? { wantsReplaceUrlFor } : {}), rawUrls, reason });

  if (rawUrls.length === 0 && SCAN_LOCAL_RE.test(cleanPrompt)) return finish('scan-local', 'local-scan');
  if (rawUrls.length === 0 && STARTER_RE.test(cleanPrompt)) return finish('starter-template', 'starter-template', starterHints());
  if (urlMatches.length > 0) {
    const usedIds = new Set<string>(existing.map(s => s.sourceInstanceId));
    const provisional = urlMatches.map((item, idx) => {
      const before = rawText.slice(idx > 0 ? urlMatches[idx - 1]!.end : 0, item.start).split(/[，,；;\n]|(?:以及|并且|还有|和|及)/).pop() ?? '';
      const after = rawText.slice(item.end, idx + 1 < urlMatches.length ? urlMatches[idx + 1]!.start : rawText.length).split(/[，,；;\n]|(?:以及|并且|还有|和|及)/)[0] ?? '';
      const first = classifyPlugin(before, item.url);
      const pluginId = first !== 'enterprise.custom.portal' ? first : classifyPlugin(after, item.url);
      return { url: item.url, pluginId, authMode: inferAuthMode(pluginId, `${before} ${after}`) };
    });
    const replaceTarget = matchExistingTarget(cleanPrompt, existing, provisional.map(p => p.pluginId));
    const assigned = new Set<string>();
    const platforms = provisional.map(p => {
      const preset = PRESETS[p.pluginId] ?? PRESETS['enterprise.custom.portal']!;
      let id = preset.baseId;
      if (replaceTarget && replaceTarget.pluginId === p.pluginId && !assigned.has(replaceTarget.sourceInstanceId)) {
        id = replaceTarget.sourceInstanceId;
      } else if (usedIds.has(id) || assigned.has(id)) {
        const prefix = preset.baseId.replace(/-main$/, '');
        let seq = 2;
        while (usedIds.has(`${prefix}-${seq}`) || assigned.has(`${prefix}-${seq}`)) seq += 1;
        id = `${prefix}-${seq}`;
      }
      assigned.add(id);
      return makeHint(p.pluginId, id, p.url, p.authMode);
    });
    const isAddOrEdit = options?.hasInstalledEnterprise === true || Boolean(replaceTarget);
    return finish(isAddOrEdit ? 'add-or-edit-source' : 'connect-urls', isAddOrEdit ? 'update-or-append-source' : 'connect-explicit-urls', platforms, replaceTarget?.sourceInstanceId);
  }
  if (DIAGNOSE_RE.test(cleanPrompt)) return finish('diagnose-connection', 'diagnose-connection');

  const mentioned = ORDERED_PRESETS.filter(p => p.re.test(cleanPrompt)).map(p => p.pluginId);
  if (options?.hasInstalledEnterprise === false) {
    if (mentioned.length > 0) return finish('connect-urls', 'cold-start-platform-mention', mentioned.map(pid => makeHint(pid, PRESETS[pid]!.baseId, PRESETS[pid]!.url, inferAuthMode(pid, cleanPrompt))));
    if (COLD_ONBOARD_RE.test(cleanPrompt)) return finish('starter-template', 'cold-start-onboarding', starterHints());
  } else if ((EDIT_VERB_RE.test(cleanPrompt) || ADD_VERB_RE.test(cleanPrompt)) && SOURCE_NOUN_RE.test(cleanPrompt)) {
    const replaceTarget = matchExistingTarget(cleanPrompt, existing, mentioned);
    const planned = mentioned.map(pid => makeHint(
      pid, replaceTarget?.pluginId === pid ? replaceTarget.sourceInstanceId : PRESETS[pid]!.baseId,
      (replaceTarget?.pluginId === pid ? replaceTarget.baseUrl : undefined) ?? PRESETS[pid]!.url, inferAuthMode(pid, cleanPrompt)
    ));
    return finish('add-or-edit-source', 'running-mode-source-edit', planned, replaceTarget?.sourceInstanceId);
  }
  return finish('none', 'business-map-qa');
}

function toTopologyInstance(hint: ParsedPlatformHint, overrideUrl?: string, existing?: SourceTopologyInstance): SourceTopologyInstance {
  const preset = PRESETS[hint.pluginId] ?? PRESETS['enterprise.custom.portal']!;
  const parsed = new URL(sanitizeUrl(overrideUrl ?? hint.baseUrl) ?? preset.url);
  const host = parsed.host.toLowerCase();
  const origin = `${parsed.protocol}//${host}`;
  const path = parsed.pathname.replace(/\/+$/, '');
  const prev = existing?.scopeConfig ?? {};
  const segs = path.split('/').filter(Boolean);
  let scopeConfig: Record<string, unknown>;
  if (hint.pluginId === 'public.ical') {
    scopeConfig = { businessTimeZone: 'Asia/Shanghai', calendarRole: 'enterprise-workday', ...prev, baseUrl: origin, path: path || (typeof prev.path === 'string' ? prev.path : '/calendar.ics') };
  } else if (hint.pluginId === 'public.confluence') {
    scopeConfig = { ...prev, baseUrl: path.endsWith('/wiki') ? `${origin}${path}` : origin };
  } else if (hint.pluginId === 'public.gitlab') {
    scopeConfig = { ...prev, baseUrl: origin, projects: segs.length >= 2 && segs[0] !== 'api' ? [segs.join('/')] : (prev.projects ?? ['group/repo']) };
  } else if (hint.pluginId === 'public.jenkins') {
    const job = /\/job\/([^/]+)/.exec(path)?.[1];
    scopeConfig = { environment: 'SIT', ...prev, baseUrl: origin, jobs: job ? [decodeURIComponent(job)] : (prev.jobs ?? ['default']) };
  } else if (hint.pluginId === 'public.github') {
    scopeConfig = { ...prev, baseUrl: origin, ...(segs.length >= 2 ? { repo: `${segs[0]}/${segs[1]}` } : {}) };
  } else {
    scopeConfig = { reqEndpoint: { method: 'POST', path: '/api/req/query' }, todoEndpoint: { method: 'POST', path: '/api/todo/list' }, ...prev, baseUrl: origin };
  }
  return Object.freeze({
    instanceId: existing?.instanceId ?? hint.sourceInstanceId, sourceInstanceId: existing?.sourceInstanceId ?? hint.sourceInstanceId,
    pluginId: existing?.pluginId ?? preset.pluginId, pluginVersion: existing?.pluginVersion ?? '1.0.0',
    label: existing?.label ?? hint.displayName, ...(existing?.environment ? { environment: existing.environment } : {}),
    ...(existing?.targetPlatformVersion ? { targetPlatformVersion: existing.targetPlatformVersion } : {}),
    authMode: hint.authMode, allowedHosts: Object.freeze([host]),
    allowedOperations: existing?.allowedOperations ?? Object.freeze([...preset.ops]), scopeConfig: Object.freeze(scopeConfig)
  });
}

const DEFAULT_CORR_RULES: readonly CorrelationRuleSpec[] = Object.freeze([Object.freeze({
  ruleId: 'corr-code-req', version: '1', description: '通过分支或提交标题中的需求编号关联需求',
  fromKinds: Object.freeze(['code.branch', 'code.commit', 'code.merge-request'] as const), targetKind: 'work.requirement' as const,
  relationType: 'implements' as const, matchMode: 'exact-display-id' as const, sourceField: 'title',
  pattern: '([A-Z]+-\\d{4}-\\d{2}|REQ-\\d+)', groupKey: 'corr-default', evidenceRefs: Object.freeze(['ask-map-setup'])
})]);
const DEFAULT_STANDARDS: readonly EnterpriseStandardSpec[] = Object.freeze([Object.freeze({
  standardId: 'std-delivery-trace', version: '1.0.0', category: 'git-commit' as const,
  title: '代码提交与交付关联规范', summary: '提交与合并请求携带需求或任务编号', rules: Object.freeze(['提交与 MR 标题携带关联需求或任务编号'])
})]);
const DEFAULT_FIXTURES: readonly AdapterTestFixture[] = Object.freeze([
  Object.freeze({ fixtureId: 'fx-setup-pos', description: 'Valid read-only source payload', kind: 'positive' as const, groupKey: 'setup-core' }),
  Object.freeze({ fixtureId: 'fx-setup-neg', description: 'Malformed payload fails closed', kind: 'counterexample' as const, groupKey: 'setup-core' })
]);
const DEFAULT_CAL_POLICY: CalendarPolicySpec = Object.freeze({
  policyId: 'enterprise-calendar-default', version: '1', businessTimeZone: 'Asia/Shanghai',
  precedence: Object.freeze(['enterprise-freeze', 'enterprise-workday', 'public-statutory', 'weekend'] as const), freezeBlocksRelease: true
});

export function buildSetupAssemblyInput(
  analysis: SetupIntentAnalysis,
  options?: { existingManifest?: TrustedAssetPackageManifest; enterpriseName?: string; editedUrls?: Readonly<Record<string, string>> }
): SetupAssemblyResult {
  const prev = options?.existingManifest;
  const edited = options?.editedUrls ?? {};
  const slug = (options?.enterpriseName ?? analysis.enterpriseName ?? '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
  const candidateId = slug ? `enterprise.${slug}.adapter` : 'enterprise.workspace.adapter';
  const packageId = prev?.packageId ?? (isValidIdentifier(candidateId) ? candidateId : 'enterprise.workspace.adapter');
  const verMatch = prev ? /^(\d+)\.(\d+)\.(\d+)(.*)$/.exec(prev.packageVersion.trim()) : null;
  const packageVersion = !prev ? '1.0.0' : verMatch ? `${verMatch[1]}.${verMatch[2]}.${Number(verMatch[3]) + 1}${verMatch[4]}` : '1.0.1';
  const baseHints = analysis.platforms.length > 0 ? analysis.platforms : (!prev ? starterHints() : []);
  const topologyList: SourceTopologyInstance[] = prev
    ? prev.topology.map(inst => {
        const direct = edited[inst.sourceInstanceId] ?? edited[inst.instanceId];
        return direct ? toTopologyInstance(makeHint(inst.pluginId, inst.sourceInstanceId, direct, inst.authMode), direct, inst) : inst;
      })
    : [];

  for (const hint of baseHints) {
    const overrideUrl = edited[hint.sourceInstanceId] ?? edited[hint.pluginId];
    const idx = topologyList.findIndex(inst =>
      inst.sourceInstanceId === hint.sourceInstanceId ||
      (analysis.wantsReplaceUrlFor !== undefined && (inst.sourceInstanceId === analysis.wantsReplaceUrlFor || inst.instanceId === analysis.wantsReplaceUrlFor) && inst.pluginId === hint.pluginId)
    );
    if (idx >= 0) topologyList[idx] = toTopologyInstance(hint, overrideUrl, topologyList[idx]);
    else {
      let uid = hint.sourceInstanceId;
      for (let seq = 2; topologyList.some(t => t.sourceInstanceId === uid || t.instanceId === uid); seq += 1) uid = `${hint.sourceInstanceId.replace(/-main$/, '')}-${seq}`;
      topologyList.push(toTopologyInstance({ ...hint, sourceInstanceId: uid }, overrideUrl));
    }
  }

  const authorities: AuthorityDeclaration[] = prev ? [...prev.authorities] : [];
  for (const inst of topologyList) {
    if (!authorities.some(a => a.sourceInstanceId === inst.sourceInstanceId)) {
      const preset = PRESETS[inst.pluginId] ?? PRESETS['enterprise.custom.portal']!;
      authorities.push(Object.freeze({
        declarationId: `auth-${inst.sourceInstanceId}`, sourceInstanceId: inst.sourceInstanceId,
        entityKind: preset.entity, authoritativeFields: Object.freeze(['title', 'state']), groupKey: `source-${inst.sourceInstanceId}`
      }));
    }
  }
  const calendarPolicy = prev?.calendarPolicy ?? (topologyList.some(t => t.pluginId === 'public.ical') ? DEFAULT_CAL_POLICY : undefined);
  return Object.freeze({
    packageId, packageVersion, scope: 'enterprise' as const,
    protocolVersion: prev?.protocolVersion ?? '1.0.0-rc.2', sdkVersion: prev?.sdkVersion ?? ADAPTER_SDK_VERSION,
    networkOrigin: 'intranet' as const, ...(prev?.customModules ? { customModules: prev.customModules } : {}),
    topology: Object.freeze(topologyList), semantics: prev?.semantics ?? Object.freeze([]),
    correlationRules: prev?.correlationRules ?? DEFAULT_CORR_RULES, identityRules: prev?.identityRules ?? Object.freeze([]),
    standards: prev?.standards ?? DEFAULT_STANDARDS, ...(calendarPolicy ? { calendarPolicy } : {}),
    authorities: Object.freeze(authorities), consumptionHints: prev?.consumptionHints ?? Object.freeze([]),
    ...(prev?.layers ? { layers: prev.layers } : {}), ...(prev?.resourceDescriptors ? { resourceDescriptors: prev.resourceDescriptors } : {}),
    fixtures: prev && prev.fixtures.length > 0 ? prev.fixtures : DEFAULT_FIXTURES,
    evidenceRefs: Object.freeze([...new Set([...(prev?.evidenceRefs ?? []), 'ask-map-setup'])])
  });
}

export function buildSetupIntentLlmPrompt(prompt: string, existingSources?: readonly ExistingSourceRef[]): string {
  const safePrompt = scrubSecretText(String(prompt ?? '').trim()).slice(0, 800);
  const sourcesJson = JSON.stringify((existingSources ?? []).map(s => ({
    sourceInstanceId: s.sourceInstanceId, pluginId: s.pluginId, displayName: s.displayName, ...(s.baseUrl ? { baseUrl: scrubSecretText(s.baseUrl) } : {})
  })));
  return [
    'Extract WorkNerve datasource setup intent as ONE strict JSON object (no markdown fences, no prose, no secrets).',
    'Allowed kind: "scan-local" | "starter-template" | "connect-urls" | "add-or-edit-source" | "diagnose-connection" | "none".',
    'Allowed pluginId: "public.gitlab" | "public.jenkins" | "public.confluence" | "public.mattermost" | "public.ical" | "public.github" | "enterprise.custom.portal".',
    'Allowed authMode: "public" | "token" | "browser-session".',
    'Use "none" for normal daily business questions about requirements, tasks, schedules, risks, builds, or calendar windows.',
    `ExistingSources: ${sourcesJson}`, `UserPrompt: ${JSON.stringify(safePrompt)}`,
    'Output JSON shape: {"kind":"...","enterpriseName":"optional","wantsReplaceUrlFor":"optional sourceInstanceId","platforms":[{"pluginId":"...","sourceInstanceId":"...","displayName":"...","baseUrl":"https://...","authMode":"..."}]}'
  ].join('\n');
}
