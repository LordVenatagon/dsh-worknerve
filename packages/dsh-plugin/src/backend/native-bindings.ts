import type { BindingAction, BusinessTarget, NativeAddress, VerifiedSession } from '@worknerve/contracts/nextgen';
import { installNativeTools, verifiedLive, type NativeTrial, type WorkspaceRuntime } from './native-agent.ts';

type ObjectBody = Record<string, unknown>;
type Proposal = {
  command: { revision: number; version: number; requestId: string } &
    ({ action: BindingAction; target: BusinessTarget } | { action: 'discard' });
  session: VerifiedSession; generation: number; until: number;
};
const exact = (body: ObjectBody, keys: string[]) => Object.keys(body).length === keys.length && keys.every(k => Object.hasOwn(body, k));
const id = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,128}$/.test(v) && v !== '..' && v !== '.';
function isTarget(value: unknown): value is BusinessTarget {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const t = value as ObjectBody;
  return exact(t, ['kind', 'id', 'requirementId']) && id(t.id) && id(t.requirementId) &&
    (t.kind === 'requirement' || t.kind === 'phase' || t.kind === 'task');
}

// Browser ids are locators only. Every operation re-resolves the canonical
// workspace membership and the native session incarnation. No transcript,
// title, file path, subject or caller-selected namespace crosses this API.
export function createNativeBindings(ctx: any, runtime: WorkspaceRuntime, trial: NativeTrial, changed: () => void) {
  const tools = installNativeTools(ctx, runtime, trial, changed);
  const tickets = new Map<string, Proposal>();
  function member(s: NativeAddress) {
    const matches = ctx.workspaceRegistry.list().filter((w: any) => w.sessionIds.includes(s.sessionId));
    return matches.length === 1 && matches[0].id === s.workspaceId &&
      !ctx.workspaceRegistry.archivedSessionIds.includes(s.sessionId);
  }
  async function resolve(address: NativeAddress): Promise<VerifiedSession | undefined> {
    if (!member(address)) return;
    const { workspaceId, sessionId } = address;
    const live = ctx.sessions.get(sessionId);
    const stat = live ? undefined : await ctx.sessionPersistence.stat(sessionId);
    const h = live?.header ?? (stat?.formatStatus === 'current' && stat.header);
    if (!h || h.origin === 'subagent' || h.id !== sessionId || !Number.isSafeInteger(h.createdAt) ||
        h.createdAt < 0 || !member(address)) return;
    return { workspaceId, sessionId, namespace: trial.namespace, createdAt: h.createdAt };
  }
  function matches(s: VerifiedSession) {
    const live = ctx.sessions.get(s.sessionId);
    return member(s) && (!live || (live.header.createdAt === s.createdAt && live.header.origin !== 'subagent'));
  }

  async function handle(body: ObjectBody, current: () => boolean) {
    const { workspaceId, sessionId, target, mode } = body;
    const base = ['action', 'mode', 'workspaceId', 'sessionId'];
    if (!id(workspaceId) || !id(sessionId) || !current() || !tools.route()) return;
    const verified = await resolve({ workspaceId, sessionId });
    if (!verified || !current() || !tools.route() || !matches(verified)) return;
    const scope = runtime.openSession(verified);
    if (!scope) return;
    const now = Date.now();
    for (const [key, value] of tickets) if (value.until <= now) tickets.delete(key);
    if (mode === 'confirm' && exact(body, [...base, 'ticket']) && id(body.ticket)) {
      const proposal = tickets.get(body.ticket);
      if (!proposal || proposal.generation !== scope.generation ||
          proposal.session.createdAt !== verified.createdAt || proposal.session.namespace !== verified.namespace ||
          proposal.session.sessionId !== sessionId || proposal.session.workspaceId !== workspaceId) return;
      const receipt = proposal.command.action === 'discard' ? scope.discard(proposal.command) : scope.mutate(proposal.command);
      if (!receipt) return;
      tools.attach(verifiedLive(ctx, verified));
      if (!receipt.replayed) changed();
      return { receipt };
    }
    if (mode === 'prepare') {
      const required = [...base, 'operation', 'revision', 'version', 'generation'];
      const action = body.operation;
      const operation = action === 'discard' && exact(body, required) ? { action } as const :
        exact(body, [...required, 'target']) && isTarget(target) && typeof action === 'string' &&
        ['attach', 'focus', 'clear', 'detach'].includes(action) ? { action: action as BindingAction, target } : undefined;
      if (!operation || tickets.size >= 128) return;
      const page = scope.page(operation.action === 'discard' ? undefined : operation.target);
      if (!page || page.additionLimit || page.revision !== body.revision || page.generation !== body.generation || page.version !== body.version) return;
      const ticket = globalThis.crypto.randomUUID();
      tickets.set(ticket, { command: { requestId: ticket, ...operation, revision: page.revision, version: page.version },
        generation: page.generation, session: verified, until: now + 60_000 });
      return { ticket, ...(page.target && { target: page.target }), operation: action };
    }
    if (mode !== 'list' || !exact(body, target === undefined ? base : [...base, 'target']) ||
        (target !== undefined && !isTarget(target))) return;
    const before = scope.page(target);
    if (!before) return;
    const verifiedRelated = await Promise.all(before.related.map(async s => {
      const v = await resolve(s);
      if (v?.createdAt === s.createdAt) return v;
    }));
    if (!current() || !tools.route() || !matches(verified)) return;
    const page = scope.page(target);
    if (!page || page.version !== before.version || page.revision !== before.revision) return;
    const related = page.related.flatMap(({ createdAt, ...s }) => verifiedRelated.some(v =>
      v && v.sessionId === s.sessionId && v.createdAt === createdAt && matches(v)) ? [s] : []);
    tools.attach(verifiedLive(ctx, verified));
    return { page: { ...page, related } };
  }
  function reset() {
    tickets.clear();
    tools.reset();
    // Re-attaching starts with an empty pending-input map. No old Turn or
    // issued receipt can cross activation, even when the primary link stays.
    for (const address of runtime.adapter?.linkedSessions() ?? runtime.github?.linkedSessions() ?? []) {
      const agent = verifiedLive(ctx, address);
      if (agent && agent.session.header.createdAt === address.createdAt) tools.attach(agent);
    }
  }
  if (runtime.adapter || runtime.github) reset();
  return { handle, reset };
}
