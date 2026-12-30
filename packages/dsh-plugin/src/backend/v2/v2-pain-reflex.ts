import { createHash } from 'node:crypto';
import type {
  PainKind, PainReflexInjectionV2, ProjectedEntity,
  ProjectedPainAlert, ProjectedWorkspaceSnapshot, SessionBindingV2
} from '@worknerve/contracts/kernel';

/**
 * Layer 3 Track A — Real DSH Cordis Pain Reflex Controller (ADR-0008 v2).
 * Hooks ONLY verified DSH Cordis events (`tools/pre-execute`, `tools/post-execute`, `agent/pre-step`).
 */

export const PAIN_REFLEX_CORDIS_EVENTS = Object.freeze([
  'tools/pre-execute',
  'tools/post-execute',
  'agent/pre-step'
] as const);

export type PainReflexTrigger = (typeof PAIN_REFLEX_CORDIS_EVENTS)[number];

const PAIN_KIND_PRIORITY: Readonly<Record<PainKind, number>> = Object.freeze({
  'freeze-clash': 0,
  'ci-failure': 1,
  'schema-drift': 2,
  'space-drift': 3,
  overdue: 4,
  'semantic-divergence': 5,
  'source-expired': 6
});

const SUPPORTED_PAIN_KINDS = new Set<PainKind>(Object.keys(PAIN_KIND_PRIORITY) as PainKind[]);
const DEFAULT_MAX_RECENT_INJECTIONS = 100;
const DEFAULT_MAX_PAINS_PER_INJECTION = 6;

export type PainReflexDeps = Readonly<{
  getBinding?: (sessionId: string) => SessionBindingV2 | null;
  proprioception?: Readonly<{ getBinding: (sessionId: string) => SessionBindingV2 | null }>;
  getSnapshot?: () => ProjectedWorkspaceSnapshot;
  kernel?: Readonly<{ getSnapshot: () => ProjectedWorkspaceSnapshot }>;
  onAwareness?: (injection: PainReflexInjectionV2) => void;
  maxRecentInjections?: number;
  maxPainsPerInjection?: number;
}>;

export type PainReflexController = Readonly<{
  evaluateSession: (sessionId: string, trigger?: PainReflexTrigger, toolName?: string) => PainReflexInjectionV2 | null;
  handlePreExecute: (...args: unknown[]) => PainReflexInjectionV2 | null;
  handlePostExecute: (...args: unknown[]) => PainReflexInjectionV2 | null;
  handlePreStep: (...args: unknown[]) => PainReflexInjectionV2 | null;
  clearSessionCooldown: (sessionId: string) => void;
  getRecentInjections: (sessionId?: string) => readonly PainReflexInjectionV2[];
}>;

export type AttachPainReflexResult = Readonly<{
  attached: boolean;
  events: readonly PainReflexTrigger[];
  dispose: () => void;
}>;

type ParsedHookPayload = Readonly<{ sessionId?: string; toolName?: string; contextCarrier?: Record<string, unknown> }>;

const compareAscii = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;

const readStr = (obj: Record<string, unknown> | undefined, key: string): string | undefined => {
  const val = obj?.[key];
  return typeof val === 'string' && val.trim().length > 0 ? val.trim() : undefined;
};

function extractSessionId(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim().length > 0) return value.trim();
  const rec = asRecord(value);
  if (!rec) return undefined;
  return (
    readStr(rec, 'sessionId') ??
    readStr(asRecord(rec.session), 'id') ??
    readStr(asRecord(rec.agent), 'id') ??
    readStr(asRecord(asRecord(rec.agent)?.session), 'id') ??
    readStr(asRecord(rec.context), 'sessionId') ??
    readStr(rec, 'id')
  );
}

function extractToolName(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim().length > 0) return value.trim();
  const rec = asRecord(value);
  if (!rec) return undefined;
  return readStr(rec, 'toolName') ?? readStr(rec, 'name') ?? readStr(asRecord(rec.tool), 'name');
}

function parseCordisHookArgs(args: readonly unknown[]): ParsedHookPayload {
  if (args.length === 0) return Object.freeze({});
  if (args.length === 1) {
    const payload = asRecord(args[0]);
    return Object.freeze({ sessionId: extractSessionId(payload), toolName: extractToolName(payload), contextCarrier: payload });
  }
  const [arg0, arg1, rawArg2] = args;
  const arg2 = asRecord(rawArg2);
  return Object.freeze({
    sessionId: extractSessionId(arg0) ?? extractSessionId(arg2) ?? extractSessionId(arg1),
    toolName: extractToolName(arg1) ?? extractToolName(arg2) ?? extractToolName(asRecord(arg0)),
    contextCarrier: arg2 ?? asRecord(arg1) ?? asRecord(arg0)
  });
}

function collectEntityPains(
  binding: SessionBindingV2,
  entity: ProjectedEntity | undefined,
  pains: readonly ProjectedPainAlert[],
  maxPains: number
): readonly ProjectedPainAlert[] {
  const entityPainIds = new Set<string>(entity?.painIds ?? []);
  const byId = new Map<string, ProjectedPainAlert>();
  for (const pain of pains) {
    if (pain.presentationMuted || !SUPPORTED_PAIN_KINDS.has(pain.kind)) continue;
    const matchesEntity = pain.entityId === binding.entityId || entityPainIds.has(pain.painId);
    const matchesSpace = pain.entityId === undefined && pain.spaceId !== undefined && pain.spaceId === binding.spaceId;
    const matchesSource = entity !== undefined && pain.entityId === undefined && pain.spaceId === undefined && pain.sourceId === entity.sourceId;
    if (matchesEntity || matchesSpace || matchesSource) byId.set(pain.painId, pain);
  }
  return [...byId.values()]
    .sort((a, b) => {
      if (a.severity !== b.severity) return a.severity === 'danger' ? -1 : 1;
      const prioDiff = PAIN_KIND_PRIORITY[a.kind] - PAIN_KIND_PRIORITY[b.kind];
      return prioDiff !== 0 ? prioDiff : compareAscii(a.painId, b.painId);
    })
    .slice(0, maxPains);
}

function appendAdditionalContext(carrier: Record<string, unknown> | undefined, text: string): boolean {
  if (!carrier) return false;
  try {
    if (Array.isArray(carrier.additionalContexts)) {
      if (!carrier.additionalContexts.includes(text)) carrier.additionalContexts.push(text);
      return true;
    }
    if (!Object.isFrozen(carrier)) {
      carrier.additionalContexts = [text];
      return true;
    }
  } catch { /* non-blocking if host payload is sealed */ }
  return false;
}

export function createPainReflexController(deps: PainReflexDeps): PainReflexController {
  const readBinding = deps.getBinding ?? (deps.proprioception ? (id) => deps.proprioception!.getBinding(id) : null);
  const readSnapshot = deps.getSnapshot ?? (deps.kernel ? () => deps.kernel!.getSnapshot() : null);
  if (!readBinding || !readSnapshot) {
    throw new Error('createPainReflexController requires getBinding/proprioception and getSnapshot/kernel');
  }

  const maxRecent = Math.max(1, deps.maxRecentInjections ?? DEFAULT_MAX_RECENT_INJECTIONS);
  const maxPains = Math.max(1, deps.maxPainsPerInjection ?? DEFAULT_MAX_PAINS_PER_INJECTION);
  const postExecuteCooldownBySession = new Map<string, string>();
  const awarenessCooldownByKey = new Map<string, string>();
  const recentInjections: PainReflexInjectionV2[] = [];

  const recordInjection = (injection: PainReflexInjectionV2): void => {
    recentInjections.push(injection);
    if (recentInjections.length > maxRecent) recentInjections.splice(0, recentInjections.length - maxRecent);
    try { deps.onAwareness?.(injection); } catch { /* isolate callback errors */ }
  };

  const evaluateSession = (
    sessionId: string,
    trigger: PainReflexTrigger = 'tools/post-execute',
    toolName?: string
  ): PainReflexInjectionV2 | null => {
    const binding = readBinding(sessionId);
    if (!binding) return null;
    const snapshot = readSnapshot();
    const entity = snapshot.entities.find((e) => e.id === binding.entityId);
    const activePains = collectEntityPains(binding, entity, snapshot.pains, maxPains);
    const hasBranchDrift = Boolean(binding.branchDriftDetected && binding.observedBranch);
    if (activePains.length === 0 && !hasBranchDrift) return null;

    const lines: string[] = [`[WorkNerve Pain Reflex · ${binding.entityId}]`];
    const painIds: string[] = [];
    for (const pain of activePains) {
      painIds.push(pain.painId);
      lines.push(`- [${pain.severity}/${pain.kind}] ${pain.summary}`);
    }
    if (hasBranchDrift) {
      painIds.push('branch-drift');
      lines.push(
        `- [warning/branch-drift] Branch drifted from '${binding.latchedBranch ?? 'unknown'}' to '${binding.observedBranch}' (session stays latched to ${binding.entityId}).`
      );
    }

    const additionalContext = lines.join('\n');
    const digest = createHash('sha256')
      .update(JSON.stringify({ entityId: binding.entityId, painIds, additionalContext }))
      .digest('hex');

    return Object.freeze({
      sessionId,
      entityId: binding.entityId,
      trigger,
      ...(toolName ? { toolName } : {}),
      painIds: Object.freeze(painIds),
      additionalContext,
      digest
    });
  };

  const handlePostExecute = (...args: unknown[]): PainReflexInjectionV2 | null => {
    try {
      const { sessionId, toolName, contextCarrier } = parseCordisHookArgs(args);
      if (!sessionId) return null;
      const injection = evaluateSession(sessionId, 'tools/post-execute', toolName);
      if (!injection || postExecuteCooldownBySession.get(sessionId) === injection.digest) return null;
      postExecuteCooldownBySession.set(sessionId, injection.digest);
      appendAdditionalContext(contextCarrier, injection.additionalContext);
      recordInjection(injection);
      return injection;
    } catch { return null; }
  };

  const handleLightweight = (
    trigger: 'tools/pre-execute' | 'agent/pre-step',
    args: readonly unknown[]
  ): PainReflexInjectionV2 | null => {
    try {
      const { sessionId, toolName } = parseCordisHookArgs(args);
      if (!sessionId) return null;
      const injection = evaluateSession(sessionId, trigger, toolName);
      const cooldownKey = `${trigger}:${sessionId}`;
      if (!injection || awarenessCooldownByKey.get(cooldownKey) === injection.digest) return null;
      awarenessCooldownByKey.set(cooldownKey, injection.digest);
      recordInjection(injection);
      return injection;
    } catch { return null; }
  };

  const handlePreExecute = (...args: unknown[]): PainReflexInjectionV2 | null => handleLightweight('tools/pre-execute', args);
  const handlePreStep = (...args: unknown[]): PainReflexInjectionV2 | null => handleLightweight('agent/pre-step', args);

  const clearSessionCooldown = (sessionId: string): void => {
    postExecuteCooldownBySession.delete(sessionId);
    for (const trigger of PAIN_REFLEX_CORDIS_EVENTS) awarenessCooldownByKey.delete(`${trigger}:${sessionId}`);
  };

  const getRecentInjections = (sessionId?: string): readonly PainReflexInjectionV2[] =>
    Object.freeze(sessionId ? recentInjections.filter((item) => item.sessionId === sessionId) : [...recentInjections]);

  return Object.freeze({
    evaluateSession, handlePreExecute, handlePostExecute, handlePreStep, clearSessionCooldown, getRecentInjections
  });
}

export function attachPainReflexHooks(
  ctx: any,
  controller: Pick<PainReflexController, 'handlePreExecute' | 'handlePostExecute' | 'handlePreStep'>
): AttachPainReflexResult {
  if (!ctx || typeof ctx.on !== 'function') {
    return Object.freeze({ attached: false, events: Object.freeze([]), dispose: () => {} });
  }
  const disposers: Array<() => void> = [];
  const attachedEvents: PainReflexTrigger[] = [];

  const bindEvent = (eventName: PainReflexTrigger, handler: (...args: unknown[]) => unknown): void => {
    try {
      const off = ctx.on(eventName, handler);
      attachedEvents.push(eventName);
      if (typeof off === 'function') disposers.push(off);
      else if (off && typeof off.dispose === 'function') disposers.push(() => off.dispose());
    } catch { /* fail-safe if event is unavailable */ }
  };

  const freezeWaterfallArgs = (hookArgs: readonly unknown[]): unknown[] =>
    hookArgs.map((arg) => {
      if (!arg || typeof arg !== 'object' || Array.isArray(arg)) return arg;
      const { additionalContexts: _ignored, ...rest } = arg as Record<string, unknown>;
      return Object.freeze(rest);
    });

  bindEvent('tools/pre-execute', (...args) => {
    const lastArg = args.length >= 2 ? args[args.length - 1] : undefined;
    if (typeof lastArg === 'function') {
      return (async () => {
        try { controller.handlePreExecute(...args.slice(0, -1)); } catch { /* non-blocking */ }
        return await (lastArg as () => unknown)();
      })();
    }
    controller.handlePreExecute(...args);
  });

  bindEvent('tools/post-execute', (...args) => {
    const lastArg = args.length >= 2 ? args[args.length - 1] : undefined;
    if (typeof lastArg === 'function') {
      return (async () => {
        const decision = await (lastArg as () => unknown)();
        let injection: PainReflexInjectionV2 | null = null;
        try {
          injection = controller.handlePostExecute(...freezeWaterfallArgs(args.slice(0, -1)));
        } catch { /* non-blocking */ }
        if (!injection) return decision;
        const base = decision && typeof decision === 'object' ? (decision as Record<string, unknown>) : {};
        const prevContexts = Array.isArray(base.additionalContexts) ? base.additionalContexts : [];
        return {
          ...base,
          additionalContexts: [
            ...prevContexts,
            {
              id: `wn-reflex-${injection.digest.slice(0, 12)}-${Date.now().toString(36)}`,
              role: 'user',
              source: { kind: 'runtime-context' },
              content: [{ type: 'text', text: injection.additionalContext }]
            }
          ]
        };
      })();
    }
    controller.handlePostExecute(...args);
  });

  bindEvent('agent/pre-step', (...args) => {
    const lastArg = args.length >= 2 ? args[args.length - 1] : undefined;
    if (typeof lastArg === 'function') {
      return (async () => {
        try { controller.handlePreStep(...args.slice(0, -1)); } catch { /* non-blocking */ }
        return await (lastArg as () => unknown)();
      })();
    }
    controller.handlePreStep(...args);
  });

  let disposed = false;
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    while (disposers.length > 0) {
      try { disposers.pop()?.(); } catch { /* ignore */ }
    }
  };
  if (typeof ctx.effect === 'function') {
    try { ctx.effect(() => dispose); } catch { /* optional */ }
  }
  return Object.freeze({ attached: attachedEvents.length > 0, events: Object.freeze(attachedEvents), dispose });
}
