import type { CustomLayerPresentation, CustomLayerSpec } from '@worknerve/contracts/adapter-sdk';
import { createManagedWorkNerveRuntime } from '@worknerve/core/structure';
import type {
  NextGenCalendarSubscription,
  NextGenViewer,
  NextGenViewerResult,
  NextGenWorkspaceSnapshot
} from '@worknerve/contracts/nextgen';
import type { ViewSnapshotHandle } from '@worknerve/contracts/view';
import {
  createBuiltinSyntheticRequirementsSource,
  createHttpSyntheticRequirementsSource,
  readRequirementReadUnit,
  sourceCommandIdentity
} from './synthetic-source.ts';
import {
  handleCopilotStreamRequest,
  isValidDshSessionId,
  readDshSessionTranscript
} from './enterprise-runtime/copilot-session-bridge.ts';
import {
  admitOwner,
  attachAuthorizedSseStream,
  readJsonBoundedSafe,
  sameOriginOrLocalOwner
} from './enterprise-runtime/http-auth-middleware.ts';
import type { EnterpriseWorkbenchBridge } from './enterprise-runtime/runtime-host.ts';
import { analyzeEnterpriseAskMap, createLiveEnterpriseBindings } from './live-enterprise-bindings.ts';
import type { NativeTrial } from './native-agent.ts';
import { registerNextGenRoutes } from './nextgen-host.ts';
import {
  parsePersonalLayerIntent,
  type AskMapLayerCard,
  type PersonalLayerSourceLabel
} from './personal-layer-parser.ts';

// Formal DSH Host entry for the WorkNerve synthetic requirements workbench.
// The installed DSH Web Host loads this module through the Loader; every HTTP
// route is admitted by Connection (authenticated Web peer) and reads the real
// managed R-101 runtime with a persistent synthetic SQLite/WAL database.
// No client-asserted subject, fixture port or unauthenticated local route exists.

export const name = 'worknerve-workbench';
// DSH 0.3.0-rc.2 (Cordis 4.2.0) resolves connection.admit through the
// authentication service, so it must be injected explicitly.
export const inject = ['connection', 'connection.authentication', 'loader', 'webServer'];

type JsonObject = Record<string, unknown>;
type ManagedRuntime = ReturnType<typeof createManagedWorkNerveRuntime>;
type View = ReturnType<ManagedRuntime['openView']>;

const capability = 'workbench.timeline.read';
const basePath = '/__worknerve_workbench';

function databasePath(): string {
  const configured = process.env.WORKNERVE_DSH_WORKBENCH_DB;
  if (typeof configured === 'string' && configured.length > 0) return configured;
  // DSH_HOME always exists for an installed Host; the R-101 owner creates the
  // SQLite file itself. This is synthetic local data, never an enterprise DB.
  const home = process.env.DSH_HOME || process.env.TEMP || process.cwd();
  return home.replace(/[\\/]+$/, '') + '/worknerve-workbench-r101.sqlite';
}

async function readJson(request: any): Promise<JsonObject> {
  return (await readJsonBoundedSafe(request, 256 * 1024)) ?? {};
}

// Only trusted code can supply a reader. DSH configuration and request
// parameters are never treated as adapter instances.
export { subscribeICalendar } from './icalendar.ts';
export function withCalendarSubscription(calendar: NextGenCalendarSubscription) {
  if (calendar?.subject !== 'A' || typeof calendar.read !== 'function' || typeof calendar.watch !== 'function')
    throw new TypeError('Expected a subscription for the synthetic workspace');
  return { name, inject: [...inject], apply: (ctx: any) => install(ctx, calendar) };
}

// Only the isolated trial launcher supplies this in-process controlled sink.
export function withNativeSessions(native: NativeTrial) {
  if (!native?.namespace || !native.available()) throw new TypeError('Missing native trial identity');
  return {
    name, inject: [...inject, 'agentLoop', 'agents', 'sessions', 'tools', 'sessionPersistence', 'workspaceRegistry', 'llm'],
    apply: (ctx: any) => install(ctx, undefined, native)
  };
}

export function apply(ctx: any) {
  return install(ctx);
}

function buildRequirementQueryResult(snapshot: NextGenWorkspaceSnapshot, requirementId: string) {
  const requirement = snapshot.requirements.find(r => r.id === requirementId);
  if (!requirement) return { status: 'unavailable' as const, reason: 'not-found' as const };
  const phaseIds = new Set(requirement.phases.map(p => p.id));
  const taskIds = new Set(requirement.phases.flatMap(p => p.tasks.map(t => t.id)));
  const ownerIds = new Set(requirement.phases.flatMap(p => p.tasks.flatMap(t => t.ownerIds)));
  const documents = snapshot.documents.filter(d =>
    d.links.includes(requirementId) || d.links.some(id => taskIds.has(id) || phaseIds.has(id))
  );
  const docIds = new Set(documents.map(d => d.id));
  const events = snapshot.events.filter(ev =>
    ev.requirementId === requirementId || ev.objectId === requirementId || (ev.objectId ? taskIds.has(ev.objectId) : false)
  );
  const eventIds = new Set(events.map(e => e.id));
  const evidence = snapshot.evidence.filter(ev =>
    ev.requirementId === requirementId || (ev.taskId ? taskIds.has(ev.taskId) : false)
  );
  const evidenceIds = new Set(evidence.map(e => e.id));
  const agentActivities = snapshot.agentActivities.filter(a =>
    a.requirementId === requirementId || (a.objectId ? taskIds.has(a.objectId) : false)
  );
  const actIds = new Set(agentActivities.map(a => a.id));
  const localIds = new Set<string>([
    requirementId, ...phaseIds, ...taskIds, ...docIds, ...eventIds, ...evidenceIds, ...actIds
  ]);
  const edges = snapshot.edges.filter(e => localIds.has(e.from) || localIds.has(e.to));
  const people = snapshot.people.filter(p => ownerIds.has(p.id) || edges.some(e => e.from === p.id || e.to === p.id));
  const systems = snapshot.systems.filter(s => edges.some(e => e.from === s.id || e.to === s.id));
  const outlook = snapshot.outlook
    ? {
        date: snapshot.outlook.date,
        clock: snapshot.outlook.clock,
        deadlines: snapshot.outlook.deadlines.filter(d => d.requirementId === requirementId)
      }
    : { date: snapshot.observedAt.slice(0, 10), deadlines: [] };
  return {
    status: 'ok' as const,
    version: snapshot.version,
    digest: snapshot.digest,
    sourceRevision: snapshot.sourceRevision,
    observedAt: snapshot.observedAt,
    businessTimeZone: snapshot.businessTimeZone,
    outlook,
    verification: snapshot.verification ?? { checks: [], releases: [] },
    activityReferences: snapshot.activityReferences ?? [],
    requirement,
    edges,
    related: {
      people,
      documents,
      systems,
      ...(snapshot.testSources ? { testSources: snapshot.testSources } : {}),
      events,
      evidence,
      agentActivities,
      edges
    },
    ...(snapshot.dataQuality ? { dataQuality: snapshot.dataQuality } : {}),
    ...(snapshot.candidateRelations ? { candidateRelations: snapshot.candidateRelations } : {}),
    ...(snapshot.provenance ? { provenance: snapshot.provenance } : {}),
    ...(snapshot.hostArtifacts ? { hostArtifacts: snapshot.hostArtifacts } : {})
  };
}

function buildTaskQueryResult(snapshot: NextGenWorkspaceSnapshot, taskId: string) {
  for (const req of snapshot.requirements) {
    for (const phase of req.phases) {
      const task = phase.tasks.find(t => t.id === taskId);
      if (!task) continue;
      const { changes: _c, phases: _p, ...reqBrief } = req;
      const { tasks: _t, ...phaseBrief } = phase;
      const edges = snapshot.edges.filter(e => e.from === task.id || e.to === task.id);
      const events = snapshot.events.filter(ev => ev.objectId === task.id || ev.requirementId === req.id);
      const evidence = snapshot.evidence.filter(ev => ev.taskId === task.id || ev.requirementId === req.id);
      const agentActivities = snapshot.agentActivities.filter(a => a.objectId === task.id);
      const documents = snapshot.documents
        .filter(d => task.relatedDocumentIds.includes(d.id) || d.links.includes(task.id))
        .map(({ text: _txt, ...meta }) => meta);
      const people = snapshot.people.filter(p => task.ownerIds.includes(p.id));
      const outlook = snapshot.outlook
        ? {
            date: snapshot.outlook.date,
            clock: snapshot.outlook.clock,
            deadlines: snapshot.outlook.deadlines.filter(d => d.requirementId === req.id || d.targetId === task.id)
          }
        : { date: snapshot.observedAt.slice(0, 10), deadlines: [] };
      return {
        status: 'ok' as const,
        version: snapshot.version,
        digest: snapshot.digest,
        sourceRevision: snapshot.sourceRevision,
        observedAt: snapshot.observedAt,
        businessTimeZone: snapshot.businessTimeZone,
        parent: { requirement: reqBrief, phase: phaseBrief },
        task,
        outlook,
        prerequisites: [],
        linkedTasks: [],
        activityReferences: [],
        documents,
        people,
        events,
        evidence,
        agentActivities,
        edges
      };
    }
  }
  const standalone = (snapshot.standaloneTasks ?? []).find(t => t.id === taskId);
  if (standalone) {
    const edges = snapshot.edges.filter(e => e.from === standalone.id || e.to === standalone.id);
    const events = snapshot.events.filter(ev => ev.objectId === standalone.id);
    const evidence = snapshot.evidence.filter(ev => ev.taskId === standalone.id);
    const people = snapshot.people.filter(p => standalone.ownerIds.includes(p.id));
    return {
      status: 'ok' as const,
      version: snapshot.version,
      digest: snapshot.digest,
      sourceRevision: snapshot.sourceRevision,
      observedAt: snapshot.observedAt,
      businessTimeZone: snapshot.businessTimeZone,
      standaloneTask: standalone,
      people,
      events,
      evidence,
      edges,
      ...(snapshot.dataQuality ? { dataQuality: snapshot.dataQuality } : {}),
      ...(snapshot.hostArtifacts ? { hostArtifacts: snapshot.hostArtifacts } : {})
    };
  }
  return { status: 'unavailable' as const, reason: 'not-found' as const };
}

type PersonalLayerBridgeSummary = Readonly<{
  layerId: string;
  title: string;
  spec?: CustomLayerSpec;
  hitCount?: number;
  sampleTitles?: readonly string[];
}>;

type PersonalLayerBridgePreviewResult = Readonly<
  | { ok: true; layerId?: string; title?: string; spec?: CustomLayerSpec; hitCount: number; sampleTitles: readonly string[] }
  | { ok: false; error: Readonly<{ code: string; message?: string }> }
>;

type PersonalLayerBridgeCapable = EnterpriseWorkbenchBridge & Readonly<{
  listPersonalLayers?: (subject?: string) => readonly PersonalLayerBridgeSummary[];
  previewPersonalLayer?: (spec: CustomLayerSpec, subject?: string) => PersonalLayerBridgePreviewResult;
}>;

function layerPresentationLabel(presentation: CustomLayerPresentation, locale: 'zh' | 'en'): string {
  if (locale === 'en') {
    switch (presentation) {
      case 'badge-alert': return 'Alert badge';
      case 'overlay-band': return 'Overlay band';
      case 'side-feed': return 'Side feed';
      case 'timeline-track': return 'Timeline track';
    }
  }
  switch (presentation) {
    case 'badge-alert': return '异常角标';
    case 'overlay-band': return '叠加带';
    case 'side-feed': return '侧边动态';
    case 'timeline-track': return '时间轴轨';
  }
}

function tryHandlePersonalLayerAskMap(
  enterprise: EnterpriseWorkbenchBridge,
  prompt: string,
  locale: 'zh' | 'en'
): Readonly<{ status: 200; payload: object }> | Readonly<{ status: 403; payload: object }> | null {
  if (!prompt.trim() || !parsePersonalLayerIntent(prompt)) return null;
  if (!enterprise.isAuthorized()) return null;

  const queried = enterprise.queryUnifiedWorkspace();
  if (!queried.ok) {
    return {
      status: 403,
      payload: { status: 'unavailable', reason: queried.reason === 'revoked' ? 'grant-required' : 'unavailable' }
    };
  }

  const bridge = enterprise as PersonalLayerBridgeCapable;
  const sourceLabels: PersonalLayerSourceLabel[] = [];
  const seenSourceIds = new Set<string>();
  for (const hint of enterprise.getTopologyHints()) {
    if (!seenSourceIds.has(hint.sourceInstanceId)) {
      seenSourceIds.add(hint.sourceInstanceId);
      sourceLabels.push({ id: hint.sourceInstanceId, label: hint.label, pluginId: hint.pluginId });
    }
  }
  for (const sys of queried.result.snapshot.systems ?? []) {
    if (sys.id && !seenSourceIds.has(sys.id)) {
      seenSourceIds.add(sys.id);
      sourceLabels.push({ id: sys.id, label: sys.name || sys.id });
    }
  }

  const existingPersonalLayers = typeof bridge.listPersonalLayers === 'function'
    ? bridge.listPersonalLayers()
    : [];
  const confirmedIdentity = typeof enterprise.getConfirmedViewerIdentity === 'function'
    ? enterprise.getConfirmedViewerIdentity(enterprise.getSubject())
    : undefined;
  const viewerPersonId = confirmedIdentity?.personId ?? queried.result.viewerPersonId ?? enterprise.getSubject();

  const intent = parsePersonalLayerIntent(prompt, {
    viewerPersonId,
    sourceLabels,
    existingPersonalLayers: existingPersonalLayers.map(l => ({ layerId: l.layerId, title: l.title }))
  });
  if (!intent) return null;

  if (intent.action === 'create') {
    if (typeof bridge.previewPersonalLayer !== 'function') return null;
    const preview = bridge.previewPersonalLayer(intent.spec);
    if (!preview.ok) {
      if (preview.error.code === 'revoked') {
        return { status: 403, payload: { status: 'unavailable', reason: 'grant-required' } };
      }
      const errMsg = locale === 'en'
        ? `Could not preview personal layer "${intent.spec.title}": ${preview.error.message ?? preview.error.code}.`
        : `个人图层「${intent.spec.title}」预览未通过校验：${preview.error.message ?? preview.error.code}。`;
      return {
        status: 200,
        payload: {
          ok: true,
          mode: 'map',
          answer: errMsg,
          highlights: [],
          mapAction: { kind: 'none' },
          suggestedWorkspace: null,
          carryOverSummary: errMsg,
          appliedScope: 'personal-layer',
          answerSource: 'deterministic'
        }
      };
    }

    const finalSpec = preview.spec ?? intent.spec;
    const hitCount = typeof preview.hitCount === 'number' && Number.isFinite(preview.hitCount) ? Math.max(0, Math.floor(preview.hitCount)) : 0;
    const sampleTitles = Array.isArray(preview.sampleTitles)
      ? preview.sampleTitles.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).slice(0, 4)
      : [];
    const presLabel = layerPresentationLabel(finalSpec.presentation, locale);
    const answer = hitCount > 0
      ? locale === 'en'
        ? `Drafted personal layer "${finalSpec.title}" (${presLabel}) matching ${hitCount} authorized item(s) right now. Confirm in the card to save and light up the map.`
        : `已草拟个人图层「${finalSpec.title}」（${presLabel}），在当前已授权数据中实时命中 ${hitCount} 条记录。点击下方「保存并点亮图层」即可生效。`
      : locale === 'en'
        ? `Drafted personal layer "${finalSpec.title}" (${presLabel}), and 0 authorized items match right now (no facts fabricated). You can still save it so future matching data lights up automatically.`
        : `已草拟个人图层「${finalSpec.title}」（${presLabel}），当前已授权数据中暂命中 0 条记录（未编造任何数据）。你仍可保存该图层，待后续数据到达时自动点亮。`;

    const layerCard: AskMapLayerCard = {
      action: 'create',
      spec: finalSpec,
      hitCount,
      sampleTitles
    };
    return {
      status: 200,
      payload: {
        ok: true,
        mode: 'map',
        answer,
        layerCard,
        highlights: [],
        mapAction: { kind: 'none' },
        suggestedWorkspace: null,
        carryOverSummary: answer,
        appliedScope: 'personal-layer',
        answerSource: 'deterministic'
      }
    };
  }

  // Delete intent: match against existing personal layers for 1-click confirmation
  if (intent.matchedLayer) {
    const full = existingPersonalLayers.find(l => l.layerId === intent.matchedLayer!.layerId);
    const layerCard: AskMapLayerCard = {
      action: 'delete',
      layerId: intent.matchedLayer.layerId,
      title: intent.matchedLayer.title,
      ...(full?.spec ? { spec: full.spec } : {}),
      ...(typeof full?.hitCount === 'number' ? { hitCount: full.hitCount } : {})
    };
    const answer = locale === 'en'
      ? `Found personal layer "${layerCard.title}" (${layerCard.layerId}). Click "Confirm Delete Layer" in the card to remove it (shared enterprise layers and source facts are unaffected).`
      : `已匹配个人图层「${layerCard.title}」（${layerCard.layerId}）。请在卡片点击「确认删除图层」完成移除（不会影响企业共享图层或原始事实）。`;
    return {
      status: 200,
      payload: {
        ok: true,
        mode: 'map',
        answer,
        layerCard,
        highlights: [],
        mapAction: { kind: 'none' },
        suggestedWorkspace: null,
        carryOverSummary: answer,
        appliedScope: 'personal-layer',
        answerSource: 'deterministic'
      }
    };
  }

  const notFoundAnswer = existingPersonalLayers.length === 0
    ? locale === 'en'
      ? 'You currently have no saved personal custom layers to delete.'
      : '当前没有已保存的个人自定义图层可供删除。你可以直接输入「建一个 Jenkins 失败构建图层」来新建。'
    : locale === 'en'
      ? `No personal layer matched "${intent.targetQuery || 'target'}". Saved personal layers: ${existingPersonalLayers.map(l => `"${l.title}" (${l.layerId})`).join(', ')}.`
      : `未找到名为「${intent.targetQuery || '目标'}」的个人图层。当前已保存的个人图层：${existingPersonalLayers.map(l => `「${l.title}」(${l.layerId})`).join('、')}。`;
  return {
    status: 200,
    payload: {
      ok: true,
      mode: 'map',
      answer: notFoundAnswer,
      highlights: [],
      mapAction: { kind: 'none' },
      suggestedWorkspace: null,
      carryOverSummary: notFoundAnswer,
      appliedScope: 'personal-layer',
      answerSource: 'deterministic'
    }
  };
}

/**
 * Single-Backbone Enterprise Workbench installation (ADR-0005 §6).
 * Serves all `/__worknerve_next/*` routes directly from `UnifiedBusinessContext`
 * backed by the single SQLite WAL `enterprise-adapter.sqlite` — ZERO second
 * `worknerve-nextgen.sqlite` DB and ZERO fake `STANDALONE-TODO` / `ENTERPRISE-INIT` shells!
 */
export async function installWorkbenchWithEnterprise(
  ctx: any,
  enterprise: EnterpriseWorkbenchBridge,
  _options?: Readonly<{ databasePath?: string }>
) {
  const trace = process.env.WORKNERVE_DSH_WORKBENCH_TRACE === '1';
  const nextBase = '/__worknerve_next';
  let stopping = false;
  const streams = new Set<() => void>();
  const bindingListeners = new Set<() => void>();
  const bridgeEventListeners = new Set<(event: string, data: object) => void>();
  const workspaceListeners = new Set<() => void>();
  const seenListeners = new Set<(receipt: string) => void>();
  const notifyBindings = () => { for (const fn of bindingListeners) fn(); };
  const notifyProposalEvent = (ev: 'proposal-created' | 'proposal-resolved' | 'session-transcript', payload: object) => {
    for (const fn of bridgeEventListeners) fn(ev, payload);
  };

  const native = ctx.sessions && ctx.workspaceRegistry
    ? createLiveEnterpriseBindings(ctx, undefined, enterprise, notifyBindings, notifyProposalEvent)
    : undefined;

  const unsubscribeEnterprise = enterprise.subscribe(event => {
    if (stopping) return;
    if (event.kind === 'seen') {
      for (const fn of seenListeners) fn(event.receipt);
      return;
    }
    if (event.kind === 'credential-request') {
      for (const fn of bridgeEventListeners) fn('credential-request', event.prompt);
      return;
    }
    if (event.kind === 'credential-resolved') {
      for (const fn of bridgeEventListeners) fn('credential-resolved', { requestId: event.requestId });
      return;
    }
    if (event.kind === 'approval-request') {
      for (const fn of bridgeEventListeners) fn('approval-request', event.request);
      return;
    }
    if (event.kind === 'approval-resolved') {
      for (const fn of bridgeEventListeners) fn('approval-resolved', { approvalId: event.approvalId, approved: event.approved });
      return;
    }
    const rawEvent = event as Record<string, any>;
    if (rawEvent.kind === 'publish-gate' || rawEvent.kind === 'publish-gate-request') {
      if (typeof rawEvent.subject === 'string' && rawEvent.subject && rawEvent.subject !== enterprise.getSubject()) return;
      const payload = rawEvent.proposal && typeof rawEvent.proposal === 'object'
        ? rawEvent.proposal
        : rawEvent.request && typeof rawEvent.request === 'object'
          ? rawEvent.request
          : rawEvent;
      for (const fn of bridgeEventListeners) fn(rawEvent.kind, payload);
      return;
    }
    if (rawEvent.kind === 'publish-gate-resolved') {
      if (typeof rawEvent.subject === 'string' && rawEvent.subject && rawEvent.subject !== enterprise.getSubject()) return;
      const payload = {
        proposalId: rawEvent.proposalId,
        approved: Boolean(rawEvent.approved),
        ...(rawEvent.cancelled !== undefined ? { cancelled: Boolean(rawEvent.cancelled) } : {}),
        ...(rawEvent.decision !== undefined ? { decision: rawEvent.decision } : {}),
        ...(rawEvent.subject !== undefined ? { subject: rawEvent.subject } : {})
      };
      for (const fn of bridgeEventListeners) fn('publish-gate-resolved', payload);
      return;
    }
    if (event.kind === 'revoked' || event.kind === 'subject-switched') {
      native?.reset();
      for (const fn of [...bridgeEventListeners]) fn('closed', { type: 'closed', reason: 'revoked' });
      for (const fn of [...workspaceListeners]) fn();
      notifyBindings();
      return;
    }
    for (const fn of workspaceListeners) fn();
    notifyBindings();
  });

  ctx.effect(() => () => {
    stopping = true;
    unsubscribeEnterprise();
    for (const close of [...streams]) {
      try { close(); } catch { /* release observers */ }
    }
    streams.clear();
    bindingListeners.clear();
    bridgeEventListeners.clear();
    workspaceListeners.clear();
    seenListeners.clear();
    if (trace) console.log('WORKNERVE_NEXTGEN_RELEASED');
  });

  const register = (path: string, handler: (request: any, response: any) => Promise<void> | void) => {
    ctx.effect(() => ctx.webServer.register({
      kind: 'exact',
      path,
      handler: async (request: any, response: any) => {
        try { await handler(request, response); } catch {
          if (!response.destroyed) response.writeHead(503).end();
        }
      }
    }));
  };

  const admit = (request: any) => admitOwner(ctx, request);

  function send(response: any, data: object, status = 200) {
    if (response.destroyed) return;
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify(data));
  }

  function handleWorkspaceQuery(request: any, response: any) {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { status: 'unavailable', reason: 'unauthorized' }, allowed.status);
    if (request.method !== 'GET') return send(response, { status: 'unavailable', reason: 'method-not-allowed' }, 405);
    const queried = enterprise.queryUnifiedWorkspace();
    if (!queried.ok) {
      return send(response, { status: 'unavailable', reason: queried.reason === 'revoked' ? 'grant-required' : 'unavailable' }, 403);
    }
    const snapshot = queried.result.snapshot;
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const params = url.searchParams;

    const requirementId = params.get('requirementId');
    if (requirementId !== null) {
      const res = buildRequirementQueryResult(snapshot, requirementId);
      return send(response, res, res.status === 'ok' ? 200 : 404);
    }
    const taskId = params.get('taskId');
    if (taskId !== null) {
      const res = buildTaskQueryResult(snapshot, taskId);
      return send(response, res, res.status === 'ok' ? 200 : 404);
    }
    const objectId = params.get('objectId');
    if (objectId !== null) {
      const rawDepth = params.get('depth');
      const depth = rawDepth === null ? 1 : Math.max(1, Math.min(4, Number(rawDepth) || 1));
      const trav = enterprise.traverse(objectId, { maxDepth: depth });
      if (!trav.ok) {
        return send(response, { status: 'unavailable', reason: 'not-found' }, 404);
      }
      return send(response, {
        status: 'ok',
        root: trav.value.rootId,
        depth,
        objects: trav.value.nodes,
        edges: trav.value.edges.map((e, i) => ({
          id: `trav-${i}`,
          from: e.from,
          to: e.to,
          kind: e.relationType,
          label: e.status
        })),
        hostArtifacts: trav.value.hostArtifacts,
        limitations: trav.value.limitations,
        version: snapshot.version,
        digest: snapshot.digest
      });
    }
    return send(response, { status: 'ok', snapshot });
  }

  // Serve both `/workspace` (used by viewClient.ts) and `/query` (ADR-0005 §6) from UnifiedBusinessContext!
  register(nextBase + '/workspace', handleWorkspaceQuery);
  register(nextBase + '/query', handleWorkspaceQuery);

  register(nextBase + '/viewer', (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { status: 'unavailable', reason: 'unauthorized' } satisfies NextGenViewerResult, allowed.status);
    if (request.method !== 'GET') return send(response, { status: 'unavailable', reason: 'method-not-allowed' } satisfies NextGenViewerResult, 405);
    const queried = enterprise.queryUnifiedWorkspace();
    if (!queried.ok) {
      return send(response, { status: 'unavailable', reason: 'grant-required' } satisfies NextGenViewerResult, 403);
    }
    const subject = enterprise.getSubject();
    const people = queried.result.snapshot.people;
    const confirmed = typeof enterprise.getConfirmedViewerIdentity === 'function'
      ? enterprise.getConfirmedViewerIdentity(subject)
      : undefined;
    if (confirmed?.personId) {
      const matchedPerson = people.find(p => p.id === confirmed.personId);
      if (matchedPerson || people.length === 0) {
        const displayName = confirmed.displayName || matchedPerson?.name || confirmed.personId;
        const confirmedViewer: NextGenViewer & Readonly<{ confirmed: true }> = {
          personId: matchedPerson ? matchedPerson.id : confirmed.personId,
          binding: 'enterprise-subject',
          label: displayName,
          confirmed: true,
          ...(native ? { nativeSession: true } : {})
        };
        return send(response, { status: 'ok', viewer: confirmedViewer } satisfies NextGenViewerResult);
      }
    }
    const personId = queried.result.viewerPersonId
      ?? people.find(p => p.id === subject || p.name === subject)?.id
      ?? people[0]?.id
      ?? subject;
    const viewer: NextGenViewer = {
      personId,
      binding: 'enterprise-subject',
      label: subject,
      ...(native ? { nativeSession: true } : {})
    };
    return send(response, { status: 'ok', viewer } satisfies NextGenViewerResult);
  });

  register(nextBase + '/adapter-layers', (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { status: 'unavailable', reason: 'unauthorized' }, allowed.status);
    if (request.method !== 'GET') return send(response, { status: 'unavailable', reason: 'method-not-allowed' }, 405);
    const queried = enterprise.queryUnifiedWorkspace();
    if (!queried.ok) return send(response, { status: 'unavailable', reason: 'grant-required' }, 403);
    const workshop = enterprise.getWorkshopOverview();
    return send(response, {
      status: 'ok',
      enterpriseMode: true,
      workshopPluginActive: workshop.workshopPluginActive,
      consoleUrl: enterprise.consoleUrl,
      subject: enterprise.getSubject(),
      workshop,
      layers: queried.result.mapLayers
    });
  });

  register(nextBase + '/mode', (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { status: 'unavailable', reason: 'unauthorized' }, allowed.status);
    if (request.method !== 'GET') return send(response, { status: 'unavailable', reason: 'method-not-allowed' }, 405);
    const workshop = enterprise.getWorkshopOverview();
    return send(response, {
      status: 'ok',
      enterpriseMode: true,
      workshopPluginActive: workshop.workshopPluginActive,
      authorized: enterprise.isAuthorized(),
      subject: enterprise.getSubject(),
      installed: Boolean(workshop.installedPackageId)
    });
  });

  register(nextBase + '/bindable-targets', (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { status: 'unavailable', reason: 'unauthorized' }, allowed.status);
    if (request.method !== 'GET') return send(response, { status: 'unavailable', reason: 'method-not-allowed' }, 405);
    if (!enterprise.isAuthorized()) return send(response, { status: 'unavailable', reason: 'grant-required' }, 403);
    const targets = native?.listBindableTargets() ?? [];
    return send(response, { status: 'ok', targets });
  });

  register(nextBase + '/context-preview', (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { status: 'unavailable', reason: 'unauthorized' }, allowed.status);
    if (request.method !== 'GET') return send(response, { status: 'unavailable', reason: 'method-not-allowed' }, 405);
    if (!enterprise.isAuthorized()) return send(response, { status: 'unavailable', reason: 'grant-required' }, 403);
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const sessionId = url.searchParams.get('sessionId') ?? '';
    const built = sessionId && native ? native.previewContextForSession(sessionId) : undefined;
    return send(response, { status: 'ok', bound: Boolean(built), text: built?.text ?? '' });
  });

  register(nextBase + '/session-brief', (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { status: 'unavailable', reason: 'unauthorized' }, allowed.status);
    if (request.method !== 'GET') return send(response, { status: 'unavailable', reason: 'method-not-allowed' }, 405);
    if (!enterprise.isAuthorized()) return send(response, { status: 'unavailable', reason: 'grant-required' }, 403);
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const sessionId = url.searchParams.get('sessionId') ?? '';
    const brief = sessionId && native ? (native.getSessionBrief(sessionId) ?? null) : null;
    return send(response, { status: 'ok', brief });
  });

  // Complete session panorama around a business target (linked + suggested + activeSession)
  register(nextBase + '/target-sessions', (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { status: 'unavailable', reason: 'unauthorized' }, allowed.status);
    if (request.method !== 'GET') return send(response, { status: 'unavailable', reason: 'method-not-allowed' }, 405);
    if (!enterprise.isAuthorized()) return send(response, { status: 'unavailable', reason: 'grant-required' }, 403);
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const targetKind = url.searchParams.get('targetKind') ?? '';
    const targetId = (url.searchParams.get('targetId') ?? '').trim();
    const requirementId = (url.searchParams.get('requirementId') ?? targetId).trim();
    const activeSessionId = (url.searchParams.get('activeSessionId') ?? '').trim() || undefined;
    if (
      (targetKind !== 'requirement' && targetKind !== 'phase' && targetKind !== 'task') ||
      !targetId ||
      !requirementId
    ) {
      return send(response, { status: 'unavailable', reason: 'invalid-target' }, 400);
    }
    const target = { kind: targetKind, id: targetId, requirementId } as const;
    const panorama = native
      ? native.getTargetSessions({ target, ...(activeSessionId ? { activeSessionId } : {}) })
      : { linked: [], suggested: [], activeSession: null };
    return send(response, { status: 'ok', target, ...panorama });
  });

  // Global 4D Existing DSH Session Recognition (NEVER silently auto-binds!)
  register(nextBase + '/session-recognition', (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { status: 'unavailable', reason: 'unauthorized' }, allowed.status);
    if (request.method !== 'GET') return send(response, { status: 'unavailable', reason: 'method-not-allowed' }, 405);
    if (!enterprise.isAuthorized()) return send(response, { status: 'unavailable', reason: 'grant-required' }, 403);
    const recognized = native ? native.scanSessionRecognitions() : { items: [] };
    return send(response, { status: 'ok', ...recognized });
  });

  // Single or Batch 1-Click Confirmation of Session Recognitions
  register(nextBase + '/confirm-recognitions', async (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { status: 'unavailable', reason: 'unauthorized' }, allowed.status);
    if (request.method !== 'POST' || !sameOriginOrLocalOwner(request)) return send(response, { ok: false, reason: 'forbidden' }, 403);
    if (!enterprise.isAuthorized()) return send(response, { ok: false, reason: 'grant-required' }, 403);
    const body = await readJson(request);
    const list = Array.isArray(body.confirmations) ? body.confirmations : [];
    if (!native) return send(response, { ok: false, confirmedCount: 0, results: [] }, 400);
    const outcome = await native.confirmRecognitions(list as any);
    return send(response, outcome, outcome.ok ? 200 : 400);
  });

  // In-Place Map Q&A + Synchronized Map Reaction (`POST /__worknerve_next/ask-map`)
  register(nextBase + '/ask-map', async (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { status: 'unavailable', reason: 'unauthorized' }, allowed.status);
    if (request.method !== 'POST' || !sameOriginOrLocalOwner(request)) return send(response, { status: 'unavailable', reason: 'forbidden' }, 403);
    if (enterprise.isExplicitlyRevoked?.() === true) return send(response, { status: 'unavailable', reason: 'grant-required' }, 403);
    const body = await readJson(request);
    const prompt = typeof body.prompt === 'string'
      ? body.prompt
      : typeof body.text === 'string'
        ? body.text
        : '';
    const focusedReqId = typeof body.focusedReqId === 'string' && body.focusedReqId.trim().length > 0
      ? body.focusedReqId.trim()
      : undefined;
    const locale = body.locale === 'en' ? 'en' : 'zh';
    const personalLayerOutcome = tryHandlePersonalLayerAskMap(enterprise, prompt, locale);
    if (personalLayerOutcome) {
      return send(response, personalLayerOutcome.payload, personalLayerOutcome.status);
    }
    if (native) {
      const outcome = await native.askMap({ prompt, ...(focusedReqId ? { focusedReqId } : {}), locale });
      if (!outcome.ok) {
        return send(
          response,
          { status: 'unavailable', reason: outcome.reason === 'revoked' ? 'grant-required' : 'unavailable' },
          403
        );
      }
      return send(response, outcome, 200);
    }
    if (typeof enterprise.runInPlaceSetupPrompt === 'function') {
      const setupOutcome = await enterprise.runInPlaceSetupPrompt(prompt, undefined, { locale });
      if (setupOutcome.handled) {
        if (!setupOutcome.ok) {
          return send(
            response,
            { status: 'unavailable', reason: setupOutcome.reason === 'revoked' ? 'grant-required' : 'unavailable' },
            403
          );
        }
        const platformNote = setupOutcome.setupCard.platforms.length > 0
          ? setupOutcome.setupCard.platforms.map(p => `${p.displayName}(${p.baseUrl ?? p.sourceInstanceId}:${p.status})`).join('；')
          : undefined;
        const carryOverSummary = [setupOutcome.answer, platformNote, setupOutcome.setupCard.nextStepHint]
          .filter(Boolean)
          .join('\n')
          .slice(0, 1800);
        return send(response, {
          ok: true,
          mode: 'setup',
          answer: setupOutcome.answer,
          setupCard: setupOutcome.setupCard,
          highlights: [],
          mapAction: { kind: 'none' },
          suggestedWorkspace: null,
          carryOverSummary,
          appliedScope: 'setup',
          answerSource: 'deterministic'
        }, 200);
      }
    }
    if (!enterprise.isAuthorized()) return send(response, { status: 'unavailable', reason: 'grant-required' }, 403);
    const outcome = analyzeEnterpriseAskMap(enterprise, { prompt, ...(focusedReqId ? { focusedReqId } : {}), locale }, null);
    if (!outcome.ok) {
      return send(
        response,
        { status: 'unavailable', reason: outcome.reason === 'revoked' ? 'grant-required' : 'unavailable' },
        403
      );
    }
    return send(response, { ...outcome, mode: 'map' }, 200);
  });

  // Two-Tier Workspace Routing (`observation` -> WorkNerve 业务观察; `code-execution` -> matched project repo)
  register(nextBase + '/suggest-workspace', async (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { status: 'unavailable', reason: 'unauthorized' }, allowed.status);
    if (request.method !== 'POST' || !sameOriginOrLocalOwner(request)) return send(response, { status: 'unavailable', reason: 'forbidden' }, 403);
    if (!enterprise.isAuthorized()) return send(response, { status: 'unavailable', reason: 'grant-required' }, 403);
    const body = await readJson(request);
    if (!native) {
      return send(response, { status: 'ok', intent: 'observation', workspaceId: '', workspaceTitle: '', workspacePath: '', reason: '', observationWorkspaceId: null, alternatives: [] });
    }
    const workspaces = Array.isArray(body.workspaces)
      ? body.workspaces
          .filter((w: any) => w && typeof w.workspaceId === 'string')
          .map((w: any) => ({ workspaceId: w.workspaceId, title: String(w.title ?? w.workspaceId), ...(typeof w.cwd === 'string' ? { cwd: w.cwd } : {}) }))
      : undefined;
    const suggestion = await native.suggestWorkspace({
      ...(typeof body.prompt === 'string' ? { prompt: body.prompt } : {}),
      ...(typeof body.text === 'string' ? { text: body.text } : {}),
      ...(typeof body.targetId === 'string' ? { targetId: body.targetId } : {}),
      ...(typeof body.targetTitle === 'string' ? { targetTitle: body.targetTitle } : {}),
      ...(typeof body.targetKind === 'string' ? { targetKind: body.targetKind } : {}),
      ...(typeof body.requirementId === 'string' ? { requirementId: body.requirementId } : {}),
      ...(typeof body.taskId === 'string' ? { taskId: body.taskId } : {}),
      ...(workspaces ? { workspaces } : {})
    });
    return send(response, { status: 'ok', ...suggestion });
  });

  register(nextBase + '/pending-bind', async (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { status: 'unavailable', reason: 'unauthorized' }, allowed.status);
    if (request.method !== 'POST' || !sameOriginOrLocalOwner(request)) return send(response, { ok: false, reason: 'forbidden' }, 403);
    if (!enterprise.isAuthorized()) return send(response, { ok: false, reason: 'grant-required' }, 403);
    const body = await readJson(request);
    const list = Array.isArray(body.targets)
      ? body.targets
      : Array.isArray(body.extraTargets)
        ? body.extraTargets
        : [];
    const primary = body.target ?? list[0];
    if (typeof body.workspaceId !== 'string' || !primary || !native) {
      return send(response, { ok: false }, 400);
    }
    const ok = native.registerPendingBind(body.workspaceId, primary as any, list as any);
    return send(response, { ok }, ok ? 200 : 400);
  });

  register(nextBase + '/claim-pending-bind', async (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { status: 'unavailable', reason: 'unauthorized' }, allowed.status);
    if (request.method !== 'POST' || !sameOriginOrLocalOwner(request)) return send(response, { ok: false, reason: 'forbidden' }, 403);
    if (!enterprise.isAuthorized()) return send(response, { ok: false, reason: 'grant-required' }, 403);
    const body = await readJson(request);
    if (typeof body.workspaceId !== 'string' || typeof body.sessionId !== 'string' || !native) {
      return send(response, { ok: false }, 400);
    }
    const bound = await native.claimPendingBind(body.workspaceId, body.sessionId);
    return send(response, { ok: true, bound });
  });

  register(nextBase + '/quick-bind', async (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { status: 'unavailable', reason: 'unauthorized' }, allowed.status);
    if (request.method !== 'POST' || !sameOriginOrLocalOwner(request)) return send(response, { ok: false, reason: 'forbidden' }, 403);
    if (!enterprise.isAuthorized()) return send(response, { ok: false, reason: 'grant-required' }, 403);
    const body = await readJson(request);
    if (typeof body.workspaceId !== 'string' || typeof body.sessionId !== 'string' || !body.target || !native) {
      return send(response, { ok: false }, 400);
    }
    const outcome = await native.directQuickBindWithStatus(body.workspaceId, body.sessionId, body.target as any);
    if (!outcome.ok) {
      return send(response, { ok: false, reason: outcome.reason }, outcome.reason === 'anti-rebind-locked' ? 409 : 400);
    }
    return send(response, { ok: true }, 200);
  });

  // Human-only confirmation / dismissal of ephemeral Agent proposals (ADR-0007 zero privilege escalation).
  register(nextBase + '/proposals', (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { status: 'unavailable', reason: 'unauthorized' }, allowed.status);
    if (request.method !== 'GET') return send(response, { status: 'unavailable', reason: 'method-not-allowed' }, 405);
    if (!enterprise.isAuthorized()) return send(response, { status: 'unavailable', reason: 'grant-required' }, 403);
    return send(response, { ok: true, proposals: native?.listPendingProposals() ?? [] }, 200);
  });

  register(nextBase + '/proposals/confirm', async (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { ok: false, reason: 'unauthorized' }, allowed.status);
    if (request.method !== 'POST') return send(response, { ok: false, reason: 'method-not-allowed' }, 405);
    if (!sameOriginOrLocalOwner(request)) return send(response, { ok: false, reason: 'forbidden' }, 403);
    if (!enterprise.isAuthorized()) return send(response, { ok: false, reason: 'grant-required' }, 403);
    const body = await readJson(request);
    const proposalId = typeof body.proposalId === 'string' ? body.proposalId.trim() : '';
    if (!proposalId || !native) return send(response, { ok: false, reason: 'proposalId-required' }, 400);
    const outcome = await native.confirmProposal(proposalId);
    if (!outcome.ok) return send(response, { ok: false, reason: outcome.reason }, outcome.status);
    return send(response, outcome, 200);
  });

  register(nextBase + '/proposals/dismiss', async (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { ok: false, reason: 'unauthorized' }, allowed.status);
    if (request.method !== 'POST') return send(response, { ok: false, reason: 'method-not-allowed' }, 405);
    if (!sameOriginOrLocalOwner(request)) return send(response, { ok: false, reason: 'forbidden' }, 403);
    if (!enterprise.isAuthorized()) return send(response, { ok: false, reason: 'grant-required' }, 403);
    const body = await readJson(request);
    const proposalId = typeof body.proposalId === 'string' ? body.proposalId.trim() : '';
    if (!proposalId || !native) return send(response, { ok: false, reason: 'proposalId-required' }, 400);
    const outcome = native.dismissProposal(proposalId);
    if (!outcome.ok) return send(response, { ok: false, reason: outcome.reason }, outcome.status);
    return send(response, outcome, 200);
  });

  // Real DSH native session transcript reader (R2-17 / ADR 0007 §1.1).
  register(nextBase + '/copilot/transcript', async (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { status: 'unavailable', reason: 'unauthorized' }, allowed.status);
    if (request.method !== 'GET') return send(response, { status: 'unavailable', reason: 'method-not-allowed' }, 405);
    if (enterprise.isExplicitlyRevoked?.() === true || !enterprise.isAuthorized()) {
      return send(response, { status: 'unavailable', reason: 'grant-required' }, 403);
    }
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const sessionId = (url.searchParams.get('sessionId') ?? '').trim();
    if (!sessionId) return send(response, { ok: false, reason: 'sessionId-required' }, 400);
    if (!isValidDshSessionId(sessionId)) return send(response, { ok: false, reason: 'invalid-session-id' }, 400);
    const transcript = await readDshSessionTranscript(ctx, sessionId);
    return send(response, transcript, 200);
  });

  // Real streaming multi-turn Copilot SSE endpoint (T2-13 / Wave 1).
  register(nextBase + '/copilot/stream', async (request: any, response: any) => {
    await handleCopilotStreamRequest(ctx, request, response, {
      enterprise,
      ...(native
        ? {
            suggestWorkspace: native.suggestWorkspace,
            previewContextForSession: native.previewContextForSession,
            listPendingProposals: native.listPendingProposals,
            getBoundTargetIdForSession: native.getBoundTargetIdForSession
          }
        : {})
    });
  });

  register(nextBase + '/events', (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { status: 'unavailable', reason: 'unauthorized' }, allowed.status);
    if (request.method !== 'GET') return send(response, { status: 'unavailable', reason: 'method-not-allowed' }, 405);
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const bindingsOnly = url.searchParams.get('bindings') === '1';
    if (!enterprise.isAuthorized() && !bindingsOnly) {
      return send(response, { status: 'unavailable', reason: 'grant-required' }, 403);
    }

    let lastPushedVersion = 0;
    const pinnedGeneration = enterprise.getAuthGeneration();

    const pushSnapshot = (withInvalidate: boolean) => {
      const queried = enterprise.queryUnifiedWorkspace();
      if (!queried.ok) {
        stream.closeWithRevoked('revoked');
        return;
      }
      const snapshot = queried.result.snapshot;
      if (withInvalidate && snapshot.version > lastPushedVersion) {
        if (!stream.write('invalidate', { type: 'invalidate', reason: 'source-updated', version: snapshot.version })) return;
      }
      if (snapshot.version > lastPushedVersion || !withInvalidate) {
        lastPushedVersion = snapshot.version;
        stream.write('snapshot', {
          type: 'snapshot',
          snapshot,
          basis: {
            version: snapshot.version,
            digest: snapshot.digest,
            sourceRevision: snapshot.sourceRevision,
            query: { kind: 'workspace' }
          }
        });
      }
    };

    const onBindingsChanged = () => { stream.write('changed', {}); };
    const onSeenReceipt = (receipt: string) => {
      if (receipt) stream.write('seen', { type: 'seen', receipt });
    };
    const onBridgeEvent = (ev: string, payload: object) => {
      if (ev === 'publish-gate' || ev === 'publish-gate-request' || ev === 'publish-gate-resolved') {
        if (!bindingsOnly || !enterprise.isAuthorized()) return;
      } else if (!bindingsOnly && ev !== 'closed' && ev !== 'proposal-created' && ev !== 'proposal-resolved' && ev !== 'session-transcript') {
        return;
      }
      if (ev === 'closed') {
        lastPushedVersion = 0;
        stream.closeWithRevoked('revoked');
        return;
      }
      stream.write(ev, payload);
    };
    const onWorkspaceChanged = () => {
      if (bindingsOnly) {
        if (!enterprise.isAuthorized()) {
          stream.closeWithRevoked('revoked');
        } else {
          stream.write('changed', {});
        }
      } else {
        pushSnapshot(true);
      }
    };

    const stream = attachAuthorizedSseStream({
      request,
      response,
      admit: () => admit(request).ok,
      currentGeneration: () => enterprise.getAuthGeneration(),
      pinnedGeneration,
      ...(bindingsOnly ? {} : { isAuthorized: () => enterprise.isAuthorized() }),
      heartbeatMs: 4_000,
      onClose: () => {
        bindingListeners.delete(onBindingsChanged);
        bridgeEventListeners.delete(onBridgeEvent);
        workspaceListeners.delete(onWorkspaceChanged);
        seenListeners.delete(onSeenReceipt);
      },
      registry: streams
    });

    if (bindingsOnly) {
      bindingListeners.add(onBindingsChanged);
      bridgeEventListeners.add(onBridgeEvent);
      workspaceListeners.add(onWorkspaceChanged);
      if (enterprise.isAuthorized() && !stream.write('changed', {})) return;
      for (const pendingPrompt of enterprise.getPendingCredentialPrompts()) {
        if (!stream.write('credential-request', pendingPrompt)) return;
      }
      for (const pendingApproval of enterprise.getPendingApprovalRequests()) {
        if (!stream.write('approval-request', pendingApproval)) return;
      }
      for (const pendingProposal of (native?.listPendingProposals() ?? [])) {
        if (!stream.write('proposal-created', pendingProposal)) return;
      }
    } else {
      bridgeEventListeners.add(onBridgeEvent);
      workspaceListeners.add(onWorkspaceChanged);
      seenListeners.add(onSeenReceipt);
      pushSnapshot(false);
    }
  });

  register(nextBase + '/control', async (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, { status: 'unavailable', reason: 'unauthorized' }, allowed.status);
    if (request.method !== 'POST' || !sameOriginOrLocalOwner(request)) {
      return send(response, { ok: false, result: { status: 'forbidden' } }, 403);
    }
    const body = await readJson(request);
    const action = typeof body.action === 'string' ? body.action : '';
    const current = () => !stopping && !response.destroyed && !response.writableEnded && admit(request).ok;
    if (!action) return send(response, { ok: false, result: { status: 'invalid' } }, 400);

    try {
      if (action === 'bindings' && native) {
        if (!enterprise.isAuthorized()) return send(response, { ok: false }, 403);
        const result = await native.handle(body, current);
        if (!current() || !result) return send(response, { ok: false }, 403);
        return send(response, { ok: true, ...result });
      }
      if (action === 'seen') {
        if (!enterprise.isAuthorized()) return send(response, { ok: false }, 403);
        const rawReceipt = typeof body.receipt === 'string' && body.receipt.trim().length > 0 ? body.receipt.trim() : undefined;
        const directTargetKey = typeof body.targetKey === 'string' && body.targetKey.trim().length > 0 ? body.targetKey.trim() : undefined;
        const directRevision = typeof body.revision === 'number' && Number.isFinite(body.revision) ? Math.floor(body.revision) : undefined;
        let targetKey = directTargetKey;
        let revision = directRevision;
        if (!targetKey && rawReceipt) {
          const atMatch = /^(.+)@(\d+)$/.exec(rawReceipt);
          if (atMatch) {
            targetKey = atMatch[1]!.trim();
            revision = Number(atMatch[2]);
          } else {
            targetKey = rawReceipt;
          }
        }
        if (!targetKey) return send(response, { ok: false }, 400);
        const subject = enterprise.getSubject();
        const recorded = enterprise.recordSeenReceipt(subject, targetKey, revision);
        if (!recorded.ok) return send(response, { ok: false }, 403);
        const queried = enterprise.queryUnifiedWorkspace(subject);
        return send(response, {
          ok: true,
          receipt: rawReceipt ?? (recorded.seenRevision !== undefined ? `${targetKey}@${recorded.seenRevision}` : targetKey),
          ...(recorded.seenRevision !== undefined ? { seenRevision: recorded.seenRevision } : {}),
          result: queried.ok
            ? {
                status: 'ok',
                version: queried.result.snapshot.version,
                sourceRevision: queried.result.snapshot.sourceRevision,
                digest: queried.result.snapshot.digest
              }
            : { status: 'ok' },
          ...(queried.ok ? { snapshot: queried.result.snapshot } : {})
        });
      }
      if (action === 'next') {
        if (!enterprise.isAuthorized()) return send(response, { ok: false }, 403);
        const synced = await enterprise.triggerSync();
        const queried = enterprise.queryUnifiedWorkspace();
        if (!current()) return;
        return send(response, {
          ok: synced.ok && queried.ok,
          result: queried.ok
            ? {
                status: 'ok',
                version: queried.result.snapshot.version,
                sourceRevision: queried.result.snapshot.sourceRevision,
                digest: queried.result.snapshot.digest
              }
            : { status: 'unavailable' }
        });
      }
      if (action === 'grant') {
        const res = enterprise.grantSubject();
        return send(response, {
          ok: res.ok,
          result: { status: res.ok ? 'ok' : 'unavailable', authGeneration: enterprise.getAuthGeneration() }
        });
      }
      if (action === 'revoke') {
        const res = enterprise.revokeSubject();
        native?.reset();
        return send(response, { ok: res.ok, result: { status: res.ok ? 'ok' : 'unavailable' } });
      }
      return send(response, { ok: false, result: { status: 'invalid' } }, 400);
    } catch {
      return send(response, { ok: false, result: { status: 'unavailable' } }, 500);
    }
  });

  if (trace) console.log('WORKNERVE_NEXTGEN_HOST_MODE unified-enterprise-single-backbone');
  console.log('WORKNERVE_DSH_WORKBENCH_READY');
}

async function install(ctx: any, calendar?: NextGenCalendarSubscription, native?: NativeTrial) {
  const trace = process.env.WORKNERVE_DSH_WORKBENCH_TRACE === '1';
  if (native?.cedar || native?.handoff || native?.github) {
    // This profile has one authenticated, managed reader. Do not install the
    // unrelated, auto-granted legacy demonstration or its control routes.
    await registerNextGenRoutes(ctx, { trace, native });
    console.log('WORKNERVE_DSH_WORKBENCH_READY');
    return;
  }
  const syntheticSourceUrl = process.env.WORKNERVE_DSH_SYNTHETIC_SOURCE_URL;
  const externalSourceConfigured = typeof syntheticSourceUrl === 'string' && syntheticSourceUrl.length > 0;
  const syntheticPollMs = (() => {
    // Background polling applies ONLY to an independent external synthetic
    // source. Without an external URL the built-in provider stays manual-demo
    // only and is never polled. 0 explicitly keeps external sources manual too.
    if (!externalSourceConfigured) return 0;
    const raw = process.env.WORKNERVE_DSH_SYNTHETIC_SOURCE_POLL_MS;
    if (raw === undefined || raw.trim() === '') return 1500;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0) return 1500;
    return Math.floor(parsed);
  })();
  if (process.env.WORKNERVE_DSH_WORKBENCH_MODE === 'nextgen' &&
      (process.env.WORKNERVE_DSH_NEXTGEN_R101_URL !== undefined ||
       process.env.WORKNERVE_DSH_NEXTGEN_R101_AUDIT !== undefined) && externalSourceConfigured)
    throw new Error('Choose one synthetic schedule reader');
  const dbPath = databasePath();
  let runtime: ManagedRuntime | undefined;
  let views = new Map<string, View>();
  let sourceSyncInFlight: Promise<SourceSyncOutcome> | undefined;
  let pollTimer: ReturnType<typeof setTimeout> | undefined;
  let pollStopping = false;
  let pollFailures = 0;
  const sourceStatus = {
    mode: externalSourceConfigured ? (syntheticPollMs > 0 ? 'external-poll' : 'external-manual') : 'builtin-manual',
    pollMs: syntheticPollMs,
    lastTrigger: 'none',
    lastStatus: 'idle',
    consecutiveFailures: 0
  };

  type SourceSyncOutcome =
    | Readonly<{ ok: true; result: any; source: Readonly<{ name: string; pages: number }> }>
    | Readonly<{ ok: false; result: any; source?: Readonly<{ name: string; pages?: number }> }>;

  async function runSourceSync(trigger: 'manual' | 'poll'): Promise<SourceSyncOutcome> {
    const active = currentRuntime();
    if (!active) return { ok: false, result: { status: 'unavailable' } };
    const store = active.r101();
    if (!store) return { ok: false, result: { status: 'unavailable' } };
    let reader;
    if (trigger === 'poll' || externalSourceConfigured) {
      if (!externalSourceConfigured) return { ok: false, result: { status: 'unavailable' } };
      reader = createHttpSyntheticRequirementsSource(syntheticSourceUrl as string);
    } else {
      // Built-in synthetic provider: manual demo only. The Host alone chooses
      // the next observation from the current committed schedule; the browser
      // supplies no date, read-unit, SQL or command material.
      const current = store.read({ subject: 'A', requirementId: 'R-101' });
      if ('status' in current) return { ok: false, result: { status: 'unavailable' } };
      const next = current.current === '2026-12-18'
        ? { date: '2026-12-20', occurredAt: '2026-12-15T02:30:00Z', revision: 7 }
        : current.current === '2026-12-20'
          ? { date: '2026-12-22', occurredAt: '2026-12-15T06:45:00Z', revision: 8 }
          : current.current === '2026-12-22'
            ? { date: '2026-12-24', occurredAt: '2026-12-16T02:30:00Z', revision: 9 }
            : current.current === '2026-12-24'
              ? { date: '2026-12-26', occurredAt: '2026-12-16T06:45:00Z', revision: 10 }
              : undefined;
      if (!next) return { ok: false, result: { status: 'invalid' } };
      reader = createBuiltinSyntheticRequirementsSource(next);
    }
    const mapped = await readRequirementReadUnit(reader);
    if (mapped.status !== 'ok') {
      if (trace) console.log('WORKNERVE_DSH_SOURCE_READUNIT ' + reader.name + ' ' + mapped.status);
      return { ok: false, result: { status: mapped.status }, source: { name: reader.name } };
    }
    const firstPage = mapped.pages[0] as Record<string, any>;
    const occurrence = firstPage?.occurrence ?? {};
    // Content-addressed trusted identity over canonical read-unit pages:
    // survives restarts and makes retries/reordered resends exact replays.
    const { command, digest } = await sourceCommandIdentity(mapped.pages);
    const result = store.applyReadUnit({
      command, digest, expectedEpoch: 1, subject: 'A', requirementId: 'R-101',
      readUnit: mapped as any
    });
    if (trace) {
      console.log([
        'WORKNERVE_DSH_SOURCE_READUNIT', reader.name,
        String(firstPage?.plannedDate ?? 'unknown'),
        String(occurrence.occurredAt ?? 'unknown'),
        String(occurrence.basis?.id ?? 'none'),
        result.status
      ].join(' '));
    }
    return {
      ok: result.status === 'ok', result,
      source: { name: reader.name, pages: mapped.pages.length }
    };
  }

  // Single-flight shared by background polling and manual control: concurrent
  // triggers await the same one source read/commit instead of overlapping.
  function requestSourceSync(trigger: 'manual' | 'poll'): Promise<SourceSyncOutcome> {
    if (sourceSyncInFlight) return sourceSyncInFlight;
    const inFlight = runSourceSync(trigger)
      .catch((): SourceSyncOutcome => ({ ok: false, result: { status: 'unavailable' } }))
      .finally(() => {
        if (sourceSyncInFlight === inFlight) sourceSyncInFlight = undefined;
      });
    sourceSyncInFlight = inFlight;
    sourceStatus.lastTrigger = trigger;
    return inFlight;
  }

  async function schedulePollCycle(): Promise<void> {
    if (pollStopping || syntheticPollMs <= 0 || !externalSourceConfigured) return;
    const outcome = await requestSourceSync('poll');
    if (pollStopping) return;
    sourceStatus.lastStatus = outcome.result?.status ?? (outcome.ok ? 'ok' : 'unavailable');
    pollFailures = outcome.ok ? 0 : Math.min(pollFailures + 1, 8);
    sourceStatus.consecutiveFailures = pollFailures;
    const maxDelay = Math.max(syntheticPollMs * 8, 1000);
    const delay = outcome.ok
      ? syntheticPollMs
      : Math.min(syntheticPollMs * Math.pow(2, pollFailures), maxDelay);
    if (trace) {
      console.log('WORKNERVE_DSH_SOURCE_POLL ' + (outcome.ok ? 'ok' : 'retry') +
        ' status=' + String(sourceStatus.lastStatus) + ' failures=' + pollFailures + ' delayMs=' + delay);
    }
    pollTimer = setTimeout(() => {
      pollTimer = undefined;
      if (!pollStopping) void schedulePollCycle();
    }, delay);
  }

  function currentRuntime(): ManagedRuntime | undefined {
    return runtime;
  }

  function getView(subject: string): View | undefined {
    const existing = views.get(subject);
    if (existing) return existing;
    const active = currentRuntime();
    if (!active) return undefined;
    const created = active.openView(subject);
    if (created) views.set(subject, created);
    return created;
  }

  function retireViews() {
    views = new Map();
  }

  const streams = new Set<() => void>();

  async function openRuntime(): Promise<ManagedRuntime> {
    const next = createManagedWorkNerveRuntime({ r101DatabasePath: dbPath });
    const started = await next.start();
    if (started !== 'started') {
      try { await next.close(); } catch { /* preserve startup failure */ }
      throw new Error('WorkNerve managed R-101 runtime did not start');
    }
    return next;
  }

  runtime = await openRuntime();

  ctx.effect(() => async () => {
    pollStopping = true;
    if (pollTimer !== undefined) {
      clearTimeout(pollTimer);
      pollTimer = undefined;
    }
    // Wait for a bounded in-flight source read/commit (HTTP reader has a 5s
    // timeout) before closing runtime, so no timer/fetch outlives the plugin.
    if (sourceSyncInFlight) {
      try { await sourceSyncInFlight; } catch { /* in-flight already bounded */ }
    }
    for (const close of [...streams]) {
      try { close(); } catch { /* release observers */ }
    }
    streams.clear();
    retireViews();
    const active = runtime;
    runtime = undefined;
    if (active) {
      try { await active.close(); } catch { /* best-effort synthetic cleanup */ }
    }
    console.log('WORKNERVE_DSH_WORKBENCH_RELEASED');
  });

  const register = (path: string, handler: (request: any, response: any) => Promise<void> | void) => {
    ctx.effect(() => ctx.webServer.register({
      kind: 'exact',
      path,
      handler: async (request: any, response: any) => {
        try { await handler(request, response); } catch {
          if (!response.destroyed) response.writeHead(503).end();
        }
      }
    }));
  };

  function admit(request: any): Readonly<{ ok: true }> | Readonly<{ ok: false; status: number }> {
    try {
      const admission = ctx.connection.admit(request);
      if ('rejection' in admission || !admission.peer) {
        return { ok: false, status: typeof admission.rejection === 'number' ? admission.rejection : 403 };
      }
      // Authenticated DSH Web owner is the only synthetic WorkNerve subject.
      // Any other/unknown principal is not mapped to a readable requirement.
      const principal = admission.peer.principal;
      if (!principal || principal.kind !== 'owner') return { ok: false, status: 403 };
      return { ok: true };
    } catch {
      return { ok: false, status: 401 };
    }
  }

  function sameOrigin(request: any): boolean {
    const originHeader = request.headers?.origin;
    if (typeof originHeader !== 'string' || originHeader.length === 0) return false;
    const host = request.headers?.host;
    return originHeader === 'http://' + host || originHeader === 'https://' + host;
  }

  function send(response: any, data: object, status = 200) {
    if (response.destroyed) return;
    response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify(data));
  }

  const unavailable = Object.freeze({ status: 'unavailable' as const });

  register(basePath + '/timeline', async (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, unavailable, allowed.status);
    if (request.method !== 'GET') return send(response, unavailable, 405);
    const active = currentRuntime();
    if (!active) return send(response, unavailable, 503);
    const view = getView('A');
    if (!view) return send(response, unavailable);
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const requirementId = url.searchParams.get('id') || undefined;
    const continuation = url.searchParams.get('continuation') || undefined;
    const scope = url.searchParams.get('scope') === 'completed' ? 'completed' : 'active';
    const controller = new AbortController();
    response.once('close', () => controller.abort());
    const queryRequest = requirementId !== undefined
      ? { capability, requirementId }
      : {
          capability,
          ...(scope === 'completed' ? { lifecycle: 'completed' as const } : {}),
          pageSize: 50,
          maxItems: 500,
          ...(continuation === undefined ? {} : { continuation })
        };
    const result = await view.query(queryRequest as Parameters<typeof view.query>[0], controller.signal);
    return send(response, result as object);
  });

  register(basePath + '/events', async (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, unavailable, allowed.status);
    if (request.method !== 'GET') return send(response, unavailable, 405);
    const active = currentRuntime();
    const view = getView('A');
    if (!active || !view) return send(response, unavailable, 503);
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const scope = url.searchParams.get('scope') === 'completed' ? 'completed' : 'active';
    response.writeHead(200, {
      'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive'
    });
    response.write(': connected\n\n');
    let ended = false;
    let handle: ViewSnapshotHandle | undefined;
    const end = (event: string, data: object) => {
      if (ended || response.destroyed) return;
      ended = true;
      response.end('event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n');
    };
    const close = () => {
      ended = true;
      try { handle?.cancel(); } catch { /* already closed */ }
      if (!response.destroyed) response.end();
    };
    streams.add(close);
    try {
      if (typeof view.observe !== 'function') {
        end('closed', { type: 'closed', incarnation: 0, reason: 'unsupported' });
        return;
      }
      handle = view.observe({
        capability,
        ...(scope === 'completed' ? { lifecycle: 'completed' as const } : {})
      }, {
        onEvent(event) {
          if (ended || response.destroyed) return;
          if (event.type === 'snapshot') {
            if (trace) console.log('WORKNERVE_DSH_SNAPSHOT ' + event.snapshot.basis.version);
            response.write('event: snapshot\ndata: ' + JSON.stringify(event) + '\n\n');
          } else if (event.type === 'invalidate') {
            if (trace) console.log('WORKNERVE_DSH_INVALIDATE ' + event.reason);
            response.write('event: invalidate\ndata: ' + JSON.stringify(event) + '\n\n');
          }
        },
        onClosed(closed) {
          if (trace) console.log('WORKNERVE_DSH_OBSERVER_CLOSED ' + closed.reason);
          end('closed', closed);
        }
      });
    } catch {
      end('closed', { type: 'closed', incarnation: 0, reason: 'error' });
    }
    response.once('close', () => {
      ended = true;
      streams.delete(close);
      try { handle?.cancel(); } catch { /* already closed */ }
    });
  });

  register(basePath + '/control', async (request: any, response: any) => {
    const allowed = admit(request);
    if (!allowed.ok) return send(response, unavailable, allowed.status);
    if (request.method !== 'POST' || !sameOrigin(request)) return send(response, unavailable, 403);
    const active = currentRuntime();
    if (!active) return send(response, unavailable, 503);
    const store = active.r101();
    if (!store) return send(response, unavailable, 503);
    const body = await readJson(request);
    const action = String(body.action ?? '');
    const payload = (body.payload && typeof body.payload === 'object' ? body.payload : {}) as JsonObject;
    try {
      if (action === 'reschedule') {
        // Shared single-flight with background polling: a manual trigger while
        // a poll is in flight joins that one source read/commit instead of
        // reading or committing twice. The Host alone chooses the source.
        const outcome = await requestSourceSync('manual');
        return send(response, outcome);
      }
      if (action === 'revoke') {
        const result = store.revoke('A');
        if (trace) console.log('WORKNERVE_DSH_SYNTHETIC_REVOKE ' + result.status);
        retireViews();
        return send(response, { ok: result.status === 'ok', result });
      }
      if (action === 'grant') {
        const result = store.grant('A');
        if (trace) console.log('WORKNERVE_DSH_SYNTHETIC_GRANT ' + result.status);
        retireViews();
        return send(response, { ok: result.status === 'ok', result });
      }
      return send(response, { ok: false, result: { status: 'invalid' } });
    } catch {
      return send(response, unavailable, 500);
    }
  });

  console.log('WORKNERVE_DSH_WORKBENCH_READY');
  // Additive NextGen Workspace Host API; registered only in nextgen mode so the
  // default R-101 workbench routes/state/DB remain byte-for-byte untouched.
  await registerNextGenRoutes(ctx, { trace, calendar, native });
  if (trace) {
    console.log('WORKNERVE_DSH_SOURCE_POLL_CONFIG mode=' + sourceStatus.mode + ' pollMs=' + syntheticPollMs);
  }
  if (externalSourceConfigured && syntheticPollMs > 0 && !pollStopping) {
    pollTimer = setTimeout(() => {
      pollTimer = undefined;
      if (!pollStopping) void schedulePollCycle();
    }, syntheticPollMs);
  }
}
