// Streaming Copilot Bridge & DSH LLM Provider Resolver (Wave 1 / T2-13).
// Discovers real enabled/configured DSH LLM providers cleanly (skipping tape/offline),
// streams real chunks over SSE (`POST /__worknerve_next/copilot/stream`) with generous
// 2048 maxTokens & 45s streaming timeout, and pins auth generation across every chunk.
// Zero `node:*` imports; zero Workshop imports.

import { scrubSecretText, type ProposalEnvelope } from '@worknerve/contracts/adapter-sdk';
import type { NextGenWorkspaceSnapshot } from '@worknerve/contracts/nextgen';
import {
  analyzeEnterpriseAskMap,
  buildAskMapLlmContext,
  matchEntityInPrompt,
  type AskMapSuggestedWorkspace
} from '@worknerve/core/structure';
import { admitOwner, readJsonBounded, sameOriginOrLocalOwner } from './http-auth-middleware.ts';
import type { EnterpriseWorkbenchBridge } from './runtime-host.ts';

export const COPILOT_DEFAULT_MAX_TOKENS = 2048;
export const COPILOT_STREAM_TIMEOUT_MS = 45_000;
const OFFLINE_PROVIDER_RE = /(?:worknerve-enterprise-tape|fixed-responses|tape|offline)/i;

export type CopilotHistoryTurn = Readonly<{ role: 'user' | 'assistant'; text: string }>;
export type ResolvedLlmTarget = Readonly<{ providerId?: string; modelId?: string; displayModel: string }>;
export type LiveSessionSummary = Readonly<{ sessionId: string; workspaceId: string; workspaceTitle: string; title: string; boundTargetId?: string }>;
export type CopilotStreamDeps = Readonly<{
  enterprise: EnterpriseWorkbenchBridge;
  suggestWorkspace?: (input: Readonly<{ prompt?: string; targetId?: string; targetTitle?: string; targetKind?: string; requirementId?: string; createObservationIfMissing?: boolean }>) => Promise<{
    intent: 'observation' | 'code-execution'; workspaceId: string; workspaceTitle: string; workspacePath?: string; reason: string;
    alternatives: readonly Readonly<{ id: string; title: string; path: string }>[];
  }>;
  previewContextForSession?: (sessionId: string) => { text: string } | undefined;
  listPendingProposals?: () => readonly ProposalEnvelope[];
  getBoundTargetIdForSession?: (sessionId: string) => string | undefined;
}>;

const asNonEmpty = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;

function isUsableProvider(p: any): boolean {
  if (!p || typeof p !== 'object') return false;
  const id = asNonEmpty(p.id ?? p.providerId ?? p.name);
  if (!id || OFFLINE_PROVIDER_RE.test(id)) return false;
  if (p.enabled === false || p.configured === false || p.available === false || p.hasApiKey === false || p.hasKey === false) return false;
  return !(typeof p.status === 'string' && /^(?:disabled|unconfigured|offline|error)$/i.test(p.status));
}

function parseProviderModel(raw: any): { providerId?: string; modelId?: string } {
  if (typeof raw === 'string' && raw.trim()) {
    const t = raw.trim();
    const sep = t.indexOf('/') > 0 ? t.indexOf('/') : t.indexOf(':');
    return sep > 0 ? { providerId: t.slice(0, sep).trim(), modelId: t.slice(sep + 1).trim() } : { modelId: t };
  }
  if (!raw || typeof raw !== 'object') return {};
  const providerId = asNonEmpty(raw.provider ?? raw.providerId), modelId = asNonEmpty(raw.model ?? raw.modelId ?? raw.id);
  return { ...(providerId ? { providerId } : {}), ...(modelId ? { modelId } : {}) };
}

function pickModelId(models: unknown): string | undefined {
  if (!Array.isArray(models) || models.length === 0) return undefined;
  const cands = models
    .map(m => {
      if (typeof m === 'string') return { id: m.trim(), preferred: false, enabled: !OFFLINE_PROVIDER_RE.test(m) };
      if (!m || typeof m !== 'object') return undefined;
      const o = m as Record<string, unknown>;
      const id = asNonEmpty(o.id ?? o.model ?? o.modelId ?? o.name);
      if (!id || OFFLINE_PROVIDER_RE.test(id)) return undefined;
      return { id, preferred: o.isDefault === true || o.default === true || o.active === true, enabled: o.enabled !== false && o.available !== false };
    })
    .filter((x): x is { id: string; preferred: boolean; enabled: boolean } => Boolean(x && x.enabled && x.id));
  return (cands.find(c => c.preferred) ?? cands[0])?.id;
}

export async function resolveActiveLlmTarget(ctx: any): Promise<ResolvedLlmTarget | undefined> {
  const llm = ctx?.llm;
  if (!llm || typeof llm !== 'object') return undefined;
  let providerId: string | undefined;
  let modelId: string | undefined;

  try {
    const rawDef =
      typeof llm.getDefaultModel === 'function' ? await llm.getDefaultModel()
        : typeof llm.getActiveModel === 'function' ? await llm.getActiveModel()
          : llm.defaultModel ?? llm.activeModel;
    const def = parseProviderModel(rawDef);
    const defaultProviderIsOffline = Boolean(def.providerId && OFFLINE_PROVIDER_RE.test(def.providerId));
    if (!defaultProviderIsOffline) {
      if (def.providerId) providerId = def.providerId;
      if (def.modelId && !OFFLINE_PROVIDER_RE.test(def.modelId)) modelId = def.modelId;
    }

    if ((!providerId || !modelId) && typeof llm.listProviders === 'function') {
      const raw = await llm.listProviders();
      const score = (p: any) => (p.isDefault || p.default ? 4 : 0) + (p.configured || p.hasApiKey || p.hasKey ? 2 : 0) + (p.enabled ? 1 : 0);
      const sorted = (Array.isArray(raw) ? raw.filter(isUsableProvider) : []).sort((a, b) => score(b) - score(a));
      for (const cand of sorted) {
        const cid = asNonEmpty(cand.id ?? cand.providerId ?? cand.name);
        if (!cid || (providerId && cid !== providerId)) continue;
        let cModel = modelId ?? asNonEmpty(cand.defaultModel ?? cand.activeModel ?? cand.model) ?? pickModelId(cand.models);
        if (!cModel && typeof llm.listModels === 'function') {
          try { cModel = pickModelId(await llm.listModels(cid)); } catch { /* next provider */ }
        }
        if (cModel || typeof llm.stream === 'function' || typeof llm.complete === 'function' || typeof llm.chat === 'function') {
          providerId = cid;
          if (cModel) modelId = cModel;
          break;
        }
      }
    }
  } catch { /* fall through */ }

  const hasDirect = typeof llm.stream === 'function' || typeof llm.complete === 'function' || typeof llm.chat === 'function';
  const hasPrepared = Boolean(providerId && modelId && typeof llm.prepareCall === 'function');
  if ((!hasPrepared && !hasDirect) || (providerId && OFFLINE_PROVIDER_RE.test(providerId))) return undefined;

  const displayModel = providerId && modelId ? `${providerId}/${modelId}` : modelId ?? providerId ?? 'dsh-llm';
  return Object.freeze({ ...(providerId ? { providerId } : {}), ...(modelId ? { modelId } : {}), displayModel });
}

export function extractLlmChunkText(chunk: any): string {
  if (typeof chunk === 'string') return chunk;
  if (!chunk || typeof chunk !== 'object') return '';
  if (chunk.type === 'text-delta') {
    return typeof chunk.delta === 'string' ? chunk.delta : typeof chunk.textDelta === 'string' ? chunk.textDelta : typeof chunk.text === 'string' ? chunk.text : '';
  }
  if (chunk.type === 'content_block_delta' && typeof chunk.delta?.text === 'string') return chunk.delta.text;
  if (typeof chunk.text === 'string') return chunk.text;
  if (typeof chunk.delta === 'string') return chunk.delta;
  if (typeof chunk.delta?.text === 'string') return chunk.delta.text;
  if (typeof chunk.delta?.content === 'string') return chunk.delta.content;
  const choice = chunk.choices?.[0];
  return typeof choice?.delta?.content === 'string' ? choice.delta.content : typeof choice?.message?.content === 'string' ? choice.message.content : '';
}

export async function streamLlmCompletion(
  ctx: any,
  options: Readonly<{ systemPrompt: string; userPrompt: string; history?: readonly CopilotHistoryTurn[]; maxTokens?: number; timeoutMs?: number; purpose?: string; signal?: AbortSignal; onDelta?: (text: string) => void }>
): Promise<Readonly<{ ok: true; text: string; model: string }> | Readonly<{ ok: false; reason: string }>> {
  const target = await resolveActiveLlmTarget(ctx);
  if (!target) return { ok: false, reason: 'no-live-llm-provider' };
  const llm = ctx.llm;
  const maxTokens = Math.max(256, Math.min(8192, options.maxTokens ?? COPILOT_DEFAULT_MAX_TOKENS));
  const timeoutMs = Math.max(1_000, options.timeoutMs ?? COPILOT_STREAM_TIMEOUT_MS);
  const ac = new AbortController();
  const onAbort = () => ac.abort();
  if (options.signal) {
    if (options.signal.aborted) ac.abort(); else options.signal.addEventListener('abort', onAbort, { once: true });
  }
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; ac.abort(); }, timeoutMs);
  if (typeof timer.unref === 'function') timer.unref();

  const messages: Array<{ role: 'user' | 'assistant'; content: Array<{ type: 'text'; text: string }> }> = [];
  for (const turn of (options.history ?? []).slice(-12)) {
    const clean = scrubSecretText(turn.text).trim().slice(0, 2000);
    if (clean) messages.push({ role: turn.role, content: [{ type: 'text', text: clean }] });
  }
  const cleanSystemPrompt = scrubSecretText(options.systemPrompt);
  messages.push({ role: 'user', content: [{ type: 'text', text: scrubSecretText(options.userPrompt) }] });
  const req = {
    ...(target.providerId ? { provider: target.providerId } : {}), ...(target.modelId ? { model: target.modelId } : {}),
    purpose: options.purpose ?? 'worknerve-copilot', systemPrompt: cleanSystemPrompt, system: cleanSystemPrompt,
    messages, maxTokens, temperature: 0.2, signal: ac.signal
  };

  try {
    let full = '';
    const drain = async (it: AsyncIterable<unknown>): Promise<void> => {
      for await (const chunk of it) {
        if (ac.signal.aborted) break;
        const delta = scrubSecretText(extractLlmChunkText(chunk));
        if (!delta) continue;
        full += delta;
        options.onDelta?.(delta);
        if (full.length >= 16_000) break;
      }
    };
    if (target.providerId && target.modelId && typeof llm.prepareCall === 'function') {
      const prepared = await llm.prepareCall(target.providerId, target.modelId);
      if (prepared && typeof prepared.stream === 'function') {
        await drain(prepared.stream(req));
        const cleanFull = scrubSecretText(full).trim();
        if (cleanFull) return { ok: true, text: cleanFull, model: target.displayModel };
      }
    }
    if (typeof llm.stream === 'function') {
      await drain(llm.stream(req));
      const cleanFull = scrubSecretText(full).trim();
      if (cleanFull) return { ok: true, text: cleanFull, model: target.displayModel };
    }
    const direct = typeof llm.complete === 'function' ? llm.complete : typeof llm.chat === 'function' ? llm.chat : undefined;
    if (direct) {
      const res = await direct.call(llm, req);
      const text = scrubSecretText(extractLlmChunkText(res) || (typeof res?.content === 'string' ? res.content : ''));
      if (text.trim()) { options.onDelta?.(text); return { ok: true, text: text.trim(), model: target.displayModel }; }
    }
    return { ok: false, reason: timedOut ? 'llm-timeout' : ac.signal.aborted ? 'aborted' : 'empty-response' };
  } catch (err) {
    if (timedOut) return { ok: false, reason: 'llm-timeout' };
    if (ac.signal.aborted) return { ok: false, reason: 'aborted' };
    return { ok: false, reason: scrubSecretText(err instanceof Error ? err.message : 'llm-error') };
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onAbort);
  }
}

export function listLiveDshSessions(
  ctx: any,
  getBoundTargetId?: (sessionId: string) => string | undefined
): readonly LiveSessionSummary[] {
  const wsList = Array.isArray(ctx?.workspaceRegistry?.list?.()) ? (ctx.workspaceRegistry.list() as any[]) : [];
  const archived = new Set<string>(Array.isArray(ctx?.workspaceRegistry?.archivedSessionIds) ? ctx.workspaceRegistry.archivedSessionIds : []);
  const out: LiveSessionSummary[] = [];
  for (const ws of wsList) {
    if (!ws?.id) continue;
    const workspaceId = String(ws.id), workspaceTitle = String(ws.title ?? workspaceId);
    for (const sid of Array.isArray(ws.sessionIds) ? ws.sessionIds : []) {
      if (typeof sid !== 'string' || archived.has(sid)) continue;
      const live = ctx?.sessions?.get?.(sid);
      if (live?.header?.origin === 'subagent') continue;
      const boundTargetId = getBoundTargetId?.(sid);
      out.push(Object.freeze({ sessionId: sid, workspaceId, workspaceTitle, title: asNonEmpty(live?.header?.title) ?? sid, ...(boundTargetId ? { boundTargetId } : {}) }));
      if (out.length >= 24) return Object.freeze(out);
    }
  }
  return Object.freeze(out);
}

function parseHistory(raw: unknown): readonly CopilotHistoryTurn[] {
  if (!Array.isArray(raw)) return [];
  const out: CopilotHistoryTurn[] = [];
  for (const item of raw.slice(-16)) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const role = r.role === 'assistant' ? 'assistant' : r.role === 'user' ? 'user' : undefined;
    const text = asNonEmpty(r.text ?? r.content);
    if (role && text) out.push(Object.freeze({ role, text: text.slice(0, 2000) }));
  }
  return Object.freeze(out);
}

function sendJson(response: any, data: object, status = 200): void {
  if (response.destroyed || response.writableEnded) return;
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(data));
}

export async function handleCopilotStreamRequest(ctx: any, request: any, response: any, deps: CopilotStreamDeps): Promise<void> {
  const allowed = admitOwner(ctx, request);
  if (!allowed.ok) return sendJson(response, { status: 'unavailable', reason: 'unauthorized' }, allowed.status);
  if (request.method !== 'POST') return sendJson(response, { status: 'unavailable', reason: 'method-not-allowed' }, 405);
  if (!sameOriginOrLocalOwner(request)) return sendJson(response, { status: 'unavailable', reason: 'forbidden' }, 403);
  if (deps.enterprise.isExplicitlyRevoked?.() === true || !deps.enterprise.isAuthorized()) return sendJson(response, { status: 'unavailable', reason: 'grant-required' }, 403);

  let body: Readonly<Record<string, unknown>>;
  try { body = await readJsonBounded(request, 256 * 1024); }
  catch (err) { return sendJson(response, { ok: false, error: err instanceof Error ? err.message : 'Invalid JSON body' }, 400); }

  const prompt = asNonEmpty(body.prompt ?? body.text);
  if (!prompt) return sendJson(response, { ok: false, error: 'prompt is required' }, 400);
  const history = parseHistory(body.history);
  const focusedReq = asNonEmpty(body.focusedReq ?? body.focusedReqId);
  const sessionId = asNonEmpty(body.sessionId);
  const locale: 'zh' | 'en' = body.locale === 'en' ? 'en' : 'zh';
  const queried = deps.enterprise.queryUnifiedWorkspace();
  if (!queried.ok) return sendJson(response, { status: 'unavailable', reason: queried.reason === 'revoked' ? 'grant-required' : 'unavailable' }, 403);

  const snapshot: NextGenWorkspaceSnapshot = queried.result.snapshot;
  const matched = matchEntityInPrompt(snapshot, prompt, focusedReq);
  let suggestedWorkspace: AskMapSuggestedWorkspace | null = null;
  if (deps.suggestWorkspace) {
    const s = await deps.suggestWorkspace({
      prompt,
      createObservationIfMissing: false,
      ...(matched
        ? { targetId: matched.id, targetTitle: matched.title, targetKind: matched.kind, ...('requirementId' in matched && matched.requirementId ? { requirementId: matched.requirementId } : {}) }
        : focusedReq ? { requirementId: focusedReq } : {})
    });
    if (s && (s.workspaceId || s.intent === 'observation')) {
      suggestedWorkspace = Object.freeze({
        intent: s.intent, workspaceId: s.workspaceId, workspaceTitle: s.workspaceTitle,
        ...(s.workspacePath ? { workspacePath: s.workspacePath } : {}), reason: s.reason, alternatives: s.alternatives
      });
    }
  }

  const deterministic = analyzeEnterpriseAskMap(
    deps.enterprise,
    { prompt, ...(focusedReq ? { focusedReqId: focusedReq } : {}), locale },
    suggestedWorkspace
  );
  if (!deterministic.ok) {
    return sendJson(response, { status: 'unavailable', reason: deterministic.reason === 'revoked' ? 'grant-required' : 'unavailable' }, 403);
  }

  const pinnedSubject = deps.enterprise.getSubject();
  const pinnedGen = deps.enterprise.getAuthGeneration(pinnedSubject);
  const { highlights, mapAction } = deterministic;
  const liveSessions = listLiveDshSessions(ctx, deps.getBoundTargetIdForSession);
  const pending = deps.listPendingProposals?.() ?? [];
  const proposal = sessionId ? pending.find(p => p.sessionId === sessionId) ?? pending[0] : pending[0];
  const resolvedLlm = deps.enterprise.getLlmMode?.() !== 'offline' ? await resolveActiveLlmTarget(ctx) : undefined;

  response.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive' });

  let seq = 0;
  let closed = false;
  const ac = new AbortController();
  response.once?.('close', () => { closed = true; ac.abort(); });

  const isValid = (): boolean =>
    !closed && !response.destroyed && !response.writableEnded &&
    admitOwner(ctx, request).ok && deps.enterprise.isAuthorized(pinnedSubject) &&
    deps.enterprise.getAuthGeneration(pinnedSubject) === pinnedGen;

  const closeRevoked = (): void => {
    if (closed) return;
    closed = true;
    ac.abort();
    if (!response.destroyed && !response.writableEnded) {
      seq += 1;
      try { response.write(`id: ${pinnedGen}:${seq}\nevent: closed\ndata: ${JSON.stringify({ type: 'closed', reason: 'revoked' })}\n\n`); } catch { /* ignore */ }
      try { response.end(); } catch { /* ignore */ }
    }
  };

  const emitSse = (event: string, data: object): boolean => {
    if (closed || response.destroyed || response.writableEnded) return false;
    if (event !== 'closed' && !isValid()) { closeRevoked(); return false; }
    seq += 1;
    try {
      response.write(`id: ${pinnedGen}:${seq}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      return true;
    } catch {
      closed = true; ac.abort();
      return false;
    }
  };

  const unsubRevoke = deps.enterprise.subscribe?.(ev => {
    if (closed) return;
    if (ev.kind === 'subject-switched' || (ev.kind === 'revoked' && ev.subject === pinnedSubject) ||
        !deps.enterprise.isAuthorized(pinnedSubject) || deps.enterprise.getAuthGeneration(pinnedSubject) !== pinnedGen) {
      closeRevoked();
    }
  });

  try {
    if (!emitSse('meta', { highlights, mapAction, suggestedWorkspace, ...(proposal ? { proposal } : {}), ...(resolvedLlm ? { model: resolvedLlm.displayModel } : {}), liveSessions })) {
      return;
    }
    if (resolvedLlm) {
      const llmCtx = buildAskMapLlmContext(snapshot, prompt, {
        ...(focusedReq ? { focusedReqId: focusedReq } : {}),
        subject: pinnedSubject,
        ...(queried.result.viewerPersonId ? { viewerPersonId: queried.result.viewerPersonId } : {}),
        locale
      });
      const rawBoundCtx = sessionId ? deps.previewContextForSession?.(sessionId)?.text : undefined;
      const boundCtx = rawBoundCtx ? scrubSecretText(rawBoundCtx) : undefined;
      const streamed = await streamLlmCompletion(ctx, {
        systemPrompt: llmCtx.systemPrompt,
        userPrompt: boundCtx ? `${boundCtx}\n\n${llmCtx.userPrompt}` : llmCtx.userPrompt,
        history,
        maxTokens: COPILOT_DEFAULT_MAX_TOKENS,
        timeoutMs: COPILOT_STREAM_TIMEOUT_MS,
        purpose: 'worknerve-copilot-stream',
        signal: ac.signal,
        onDelta: chunk => { emitSse('delta', { text: scrubSecretText(chunk) }); }
      });
      if (closed) return;
      if (streamed.ok) {
        emitSse('done', { answer: scrubSecretText(streamed.text), answerSource: 'llm', highlights, mapAction, suggestedWorkspace, ...(proposal ? { proposal } : {}), model: streamed.model });
      } else {
        emitSse('error', { message: scrubSecretText(streamed.reason) });
      }
      return;
    }
    const cleanDet = scrubSecretText(deterministic.answer);
    if (emitSse('delta', { text: cleanDet })) {
      emitSse('done', { answer: cleanDet, answerSource: 'deterministic', highlights, mapAction, suggestedWorkspace, ...(proposal ? { proposal } : {}) });
    }
  } finally {
    unsubRevoke?.();
    if (!closed && !response.destroyed && !response.writableEnded) response.end();
    closed = true;
  }
}
