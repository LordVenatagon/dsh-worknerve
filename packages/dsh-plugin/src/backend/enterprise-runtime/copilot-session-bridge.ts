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
export type DshTranscriptTurn = Readonly<{
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp?: string;
  fromDsh: true;
}>;
export type DshSessionTranscriptResult = Readonly<{
  ok: true;
  sessionId: string;
  title: string;
  workspaceId: string;
  mode: 'dsh-native' | 'map-llm-bridge';
  turns: readonly DshTranscriptTurn[];
}>;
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

export function detectNativeAgentDispatch(
  ctx: any,
  sessionId?: string
): ((text: string) => Promise<unknown>) | undefined {
  if (!sessionId) return undefined;
  const agent = ctx?.agents?.get?.(sessionId);
  if (!agent || typeof agent !== 'object') return undefined;
  if (typeof agent.send === 'function') return (text: string) => Promise.resolve(agent.send(text));
  if (typeof agent.prompt === 'function') return (text: string) => Promise.resolve(agent.prompt(text));
  if (typeof agent.enqueueUserMessage === 'function') return (text: string) => Promise.resolve(agent.enqueueUserMessage(text));
  if (agent.inbox && typeof agent.inbox.enqueue === 'function') {
    return (text: string) => Promise.resolve(agent.inbox.enqueue({ kind: 'user', role: 'user', text, content: [{ type: 'text', text }] }));
  }
  return undefined;
}

function normalizeEventTimestamp(ev: any): string | undefined {
  const raw = ev?.timestamp ?? ev?.at ?? ev?.ts ?? ev?.data?.timestamp ?? ev?.data?.at;
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    try { return new Date(raw).toISOString(); } catch { return undefined; }
  }
  return undefined;
}

function summarizeToolValue(raw: unknown, maxLen = 220): string {
  if (raw === undefined || raw === null) return '';
  let text = '';
  if (typeof raw === 'string') {
    text = raw;
  } else if (Array.isArray(raw)) {
    text = raw
      .map(item => (typeof item === 'string' ? item : typeof item?.text === 'string' ? item.text : ''))
      .filter(Boolean)
      .join(' ');
  } else if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (typeof obj.text === 'string') text = obj.text;
    else if (typeof obj.output === 'string') text = obj.output;
    else {
      try { text = JSON.stringify(raw); } catch { text = ''; }
    }
  }
  const clean = scrubSecretText(text).replace(/\s+/g, ' ').trim();
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

function extractTextBlocksFromEventData(data: any): string {
  if (!data) return '';
  if (typeof data === 'string') return scrubSecretText(data).trim();
  const parts: string[] = [];
  const pushClean = (val: unknown) => {
    if (typeof val !== 'string') return;
    const clean = scrubSecretText(val).trim();
    if (clean) parts.push(clean);
  };
  if (Array.isArray(data.content)) {
    for (const block of data.content) {
      if (typeof block === 'string') {
        pushClean(block);
      } else if (block && typeof block === 'object') {
        const b = block as Record<string, unknown>;
        if (b.type === 'tool_use' || b.type === 'tool-call' || b.type === 'tool_call') {
          const name = asNonEmpty(b.name ?? b.toolName ?? b.tool) ?? 'tool';
          const argSummary = summarizeToolValue(b.input ?? b.arguments, 140);
          parts.push(argSummary ? `[工具调用: ${scrubSecretText(name)}] ${argSummary}` : `[工具调用: ${scrubSecretText(name)}]`);
        } else if (b.type === 'tool_result' || b.type === 'tool-result') {
          const name = asNonEmpty(b.name ?? b.toolName ?? b.tool);
          const outSummary = summarizeToolValue(b.content ?? b.output ?? b.text ?? b.result, 200);
          parts.push(name ? `[工具结果: ${scrubSecretText(name)}]${outSummary ? ` ${outSummary}` : ''}` : `[工具结果]${outSummary ? ` ${outSummary}` : ''}`);
        } else {
          pushClean(b.text ?? b.delta ?? b.content);
        }
      }
    }
  } else if (typeof data.content === 'string') {
    pushClean(data.content);
  }
  if (parts.length === 0) {
    pushClean(data.text ?? data.delta ?? data.message);
  }
  return parts.join('\n').trim();
}

const SAFE_SESSION_ID_RE = /^[A-Za-z0-9_.:-]{1,128}$/;

export function isValidDshSessionId(value: unknown): value is string {
  return typeof value === 'string' && SAFE_SESSION_ID_RE.test(value) && value !== '.' && value !== '..';
}

export async function readDshSessionTranscript(ctx: any, sessionId: string): Promise<DshSessionTranscriptResult> {
  const sid = typeof sessionId === 'string' ? sessionId.trim() : '';
  if (!isValidDshSessionId(sid)) {
    return Object.freeze({
      ok: true as const,
      sessionId: '',
      title: '',
      workspaceId: '',
      mode: 'map-llm-bridge' as const,
      turns: Object.freeze([])
    });
  }
  const live = ctx?.sessions?.get?.(sid);
  let events: any[] | undefined;
  let persistedHeader: any;
  try {
    if (live && typeof live.snapshotEvents === 'function') {
      const snap = live.snapshotEvents();
      if (Array.isArray(snap)) events = snap;
    }
  } catch { /* fallback to persistence */ }

  if (!events && ctx?.sessionPersistence && typeof ctx.sessionPersistence.read === 'function') {
    try {
      const persisted = await ctx.sessionPersistence.read(sid);
      if (Array.isArray(persisted)) {
        events = persisted;
      } else if (persisted && typeof persisted === 'object') {
        persistedHeader = persisted.header;
        if (Array.isArray(persisted.events)) events = persisted.events;
        else if (Array.isArray(persisted.entries)) events = persisted.entries;
      }
    } catch { /* ignore unavailable persistence */ }
  }

  const wsList = Array.isArray(ctx?.workspaceRegistry?.list?.()) ? (ctx.workspaceRegistry.list() as any[]) : [];
  const ws = wsList.find((w: any) => Array.isArray(w?.sessionIds) && w.sessionIds.includes(sid));
  const workspaceId = String(ws?.id ?? live?.header?.workspaceId ?? persistedHeader?.workspaceId ?? '');
  let title = asNonEmpty(live?.header?.title ?? persistedHeader?.title) ?? sid;

  const turns: Array<{ id: string; role: 'user' | 'assistant'; text: string; timestamp?: string; fromDsh: true }> = [];
  const rawEvents = Array.isArray(events) ? events : [];

  for (let i = 0; i < rawEvents.length; i += 1) {
    const ev = rawEvents[i];
    if (!ev || typeof ev !== 'object') continue;
    const type = typeof ev.type === 'string' ? ev.type : '';
    if (type === 'session/title' || type === 'session/rename') {
      const nextTitle = asNonEmpty(ev.data?.title ?? ev.data?.name);
      if (nextTitle) title = nextTitle;
      continue;
    }

    const ts = normalizeEventTimestamp(ev);
    const id = `dsh-${sid}-${Number.isSafeInteger(ev.seq) ? ev.seq : i}`;

    if (type === 'user/message') {
      const sourceKind = ev.data?.source?.kind;
      if (typeof sourceKind === 'string' && sourceKind !== 'user') continue;
      const text = extractTextBlocksFromEventData(ev.data);
      if (!text) continue;
      turns.push({ id, role: 'user', text, ...(ts ? { timestamp: ts } : {}), fromDsh: true });
      continue;
    }

    if (type === 'assistant/message' || type === 'agent/message' || type === 'assistant/text' || type === 'model/message') {
      const text = extractTextBlocksFromEventData(ev.data);
      if (!text) continue;
      turns.push({ id, role: 'assistant', text, ...(ts ? { timestamp: ts } : {}), fromDsh: true });
      continue;
    }

    if (type === 'tool/call' || type === 'tool_call' || type === 'tool/use') {
      const toolName = scrubSecretText(asNonEmpty(ev.data?.name ?? ev.data?.toolName ?? ev.data?.tool) ?? 'tool');
      const argSummary = summarizeToolValue(ev.data?.arguments ?? ev.data?.input ?? ev.data?.args ?? ev.data?.command, 160);
      const line = argSummary ? `[工具调用: ${toolName}] ${argSummary}` : `[工具调用: ${toolName}]`;
      const prev = turns[turns.length - 1];
      if (prev && prev.role === 'assistant') {
        turns[turns.length - 1] = { ...prev, text: `${prev.text}\n${line}` };
      } else {
        turns.push({ id, role: 'assistant', text: line, ...(ts ? { timestamp: ts } : {}), fromDsh: true });
      }
      continue;
    }

    if (type === 'tool/result' || type === 'tool_result') {
      const toolName = scrubSecretText(asNonEmpty(ev.data?.name ?? ev.data?.toolName ?? ev.data?.tool) ?? 'tool');
      const outSummary = summarizeToolValue(ev.data?.output ?? ev.data?.result ?? ev.data?.content ?? ev.data?.text, 220);
      const line = outSummary ? `[工具结果: ${toolName}] ${outSummary}` : `[工具结果: ${toolName}]`;
      const prev = turns[turns.length - 1];
      if (prev && prev.role === 'assistant') {
        turns[turns.length - 1] = { ...prev, text: `${prev.text}\n${line}` };
      } else {
        turns.push({ id, role: 'assistant', text: line, ...(ts ? { timestamp: ts } : {}), fromDsh: true });
      }
    }
  }

  const mode: 'dsh-native' | 'map-llm-bridge' = detectNativeAgentDispatch(ctx, sid) ? 'dsh-native' : 'map-llm-bridge';
  return Object.freeze({
    ok: true as const,
    sessionId: sid,
    title: scrubSecretText(title),
    workspaceId,
    mode,
    turns: Object.freeze(turns.slice(-80).map(t => Object.freeze(t)))
  });
}

function mergeAuthoritativeHistory(
  dshTurns: readonly DshTranscriptTurn[],
  clientHistory: readonly CopilotHistoryTurn[]
): readonly CopilotHistoryTurn[] {
  const merged: CopilotHistoryTurn[] = [];
  for (const t of dshTurns.slice(-12)) {
    const clean = scrubSecretText(t.text).trim();
    if (clean) merged.push(Object.freeze({ role: t.role, text: clean.slice(0, 2000) }));
  }
  for (const h of clientHistory) {
    const clean = scrubSecretText(h.text).trim();
    if (!clean) continue;
    const dup = merged.some(m => m.role === h.role && m.text === clean);
    if (!dup) merged.push(Object.freeze({ role: h.role, text: clean.slice(0, 2000) }));
  }
  return Object.freeze(merged.slice(-16));
}

function buildCarryOverTurns(
  clientHistory: readonly CopilotHistoryTurn[],
  prompt: string,
  answer: string
): readonly CopilotHistoryTurn[] {
  const out: CopilotHistoryTurn[] = [];
  for (const turn of clientHistory.slice(-10)) {
    const clean = scrubSecretText(turn.text).trim();
    if (clean) out.push(Object.freeze({ role: turn.role, text: clean.slice(0, 2000) }));
  }
  const cleanPrompt = scrubSecretText(prompt).trim();
  if (cleanPrompt) out.push(Object.freeze({ role: 'user', text: cleanPrompt.slice(0, 2000) }));
  const cleanAnswer = scrubSecretText(answer).trim();
  if (cleanAnswer) out.push(Object.freeze({ role: 'assistant', text: cleanAnswer.slice(0, 4000) }));
  return Object.freeze(out);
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

export type CopilotLayoutHint = Readonly<{
  spec: Readonly<{
    sort: 'default' | 'risk-first' | 'due-soon' | 'recent-activity' | 'owner';
    groupBy: 'none' | 'risk' | 'owner' | 'system' | 'window';
    density: 'auto' | 'compact' | 'expanded';
    focus?: Readonly<{
      label?: string;
      onlyRisk?: boolean;
      onlyMine?: boolean;
      onlyThisWeek?: boolean;
      query?: string;
      dimOthers?: boolean;
    }>;
  }>;
  label: string;
  isReset: boolean;
}>;

const LAYOUT_RESET_RE = /(?:恢复默认|重置排布|重置布局|恢复骨架|默认骨架|看全图|取消分组|reset\s+(?:layout|arrangement|view)|default\s+(?:layout|arrangement|skeleton))/i;
const LAYOUT_RISK_GROUP_RE = /(?:按风险(?:等级|状态)?分组|风险分组|group\s+by\s+risk)/i;
const LAYOUT_RISK_SORT_RE = /(?:按风险|风险置顶|高风险优先|风险优先|风险排序|sort\s+by\s+risk|risk[\s-]*first|risks?\s+(?:on\s+top|first))/i;
const LAYOUT_OWNER_GROUP_RE = /(?:按(?:负责人|人员|人|归属人)(?:来|进行)?分组|group\s+by\s+(?:owner|assignee|person))/i;
const LAYOUT_OWNER_SORT_RE = /(?:按(?:负责人|人员|人)(?:排|排序)|sort\s+by\s+(?:owner|assignee|person))/i;
const LAYOUT_SYSTEM_GROUP_RE = /(?:按(?:系统|模块|服务)(?:来|进行)?分组|group\s+by\s+(?:system|module|service))/i;
const LAYOUT_WINDOW_GROUP_RE = /(?:按(?:交付|上线|时间)?窗口(?:来|进行)?分组|group\s+by\s+(?:window|week))/i;
const LAYOUT_DUE_SORT_RE = /(?:按(?:时间|上线|截止|交付|到期)(?:顺序)?排|即将上线|sort\s+by\s+(?:due|date|deadline)|due[\s-]*soon)/i;
const LAYOUT_RECENT_SORT_RE = /(?:按(?:近期|最近)(?:动态|更新|异动)|recent(?:ly)?\s+(?:activity|updated))/i;
const LAYOUT_ONLY_RISK_RE = /(?:(?:只看|仅看)(?:阻塞|风险|异常|超期)|only\s+(?:risks?|blocked|blockers?)|(?:risks?|blockers?)\s+only)/i;
const LAYOUT_ONLY_MINE_RE = /(?:(?:只看|仅看)(?:我的|我负责)|only\s+mine|my\s+(?:items?|work)\s+only)/i;
const LAYOUT_ONLY_WEEK_RE = /(?:(?:只看|仅看)?本周(?:上线|交付|到期)?|(?:only\s+)?(?:due\s+)?this\s+week)/i;
const LAYOUT_COMPACT_RE = /(?:紧凑|收紧|compact(?:\s+(?:mode|layout|density))?)/i;
const LAYOUT_EXPANDED_RE = /(?:宽松|舒展|宽松展开|expanded(?:\s+(?:mode|layout|density))?|spacious)/i;

export function detectCopilotLayoutHint(prompt: string, locale: 'zh' | 'en' = 'zh'): CopilotLayoutHint | undefined {
  const text = prompt.trim();
  if (!text) return undefined;
  const en = locale === 'en';
  if (LAYOUT_RESET_RE.test(text)) {
    return Object.freeze({
      spec: Object.freeze({ sort: 'default' as const, groupBy: 'none' as const, density: 'auto' as const }),
      label: en ? 'Default map skeleton' : '默认骨架',
      isReset: true
    });
  }
  let sort: CopilotLayoutHint['spec']['sort'] = 'default';
  let groupBy: CopilotLayoutHint['spec']['groupBy'] = 'none';
  let density: CopilotLayoutHint['spec']['density'] = 'auto';
  let onlyRisk = false;
  let onlyMine = false;
  let onlyThisWeek = false;
  const labels: string[] = [];

  if (LAYOUT_RISK_GROUP_RE.test(text)) { groupBy = 'risk'; sort = 'risk-first'; labels.push(en ? 'Grouped by risk' : '按风险分组'); }
  else if (LAYOUT_OWNER_GROUP_RE.test(text)) { groupBy = 'owner'; sort = 'owner'; labels.push(en ? 'Grouped by owner' : '按负责人分组'); }
  else if (LAYOUT_SYSTEM_GROUP_RE.test(text)) { groupBy = 'system'; labels.push(en ? 'Grouped by system' : '按系统分组'); }
  else if (LAYOUT_WINDOW_GROUP_RE.test(text)) { groupBy = 'window'; sort = 'due-soon'; labels.push(en ? 'Grouped by window' : '按窗口分组'); }

  if (sort === 'default') {
    if (LAYOUT_RISK_SORT_RE.test(text)) { sort = 'risk-first'; labels.push(en ? 'Risks first' : '按风险置顶'); }
    else if (LAYOUT_OWNER_SORT_RE.test(text)) { sort = 'owner'; labels.push(en ? 'Sorted by owner' : '按负责人排'); }
    else if (LAYOUT_DUE_SORT_RE.test(text)) { sort = 'due-soon'; labels.push(en ? 'Due soon' : '按交付时间排'); }
    else if (LAYOUT_RECENT_SORT_RE.test(text)) { sort = 'recent-activity'; labels.push(en ? 'Recent activity' : '按近期动态排'); }
  }
  if (LAYOUT_ONLY_RISK_RE.test(text)) { onlyRisk = true; if (sort === 'default') sort = 'risk-first'; labels.push(en ? 'Risks only' : '只看风险阻塞'); }
  if (LAYOUT_ONLY_MINE_RE.test(text)) { onlyMine = true; labels.push(en ? 'Mine only' : '只看我的'); }
  if (LAYOUT_ONLY_WEEK_RE.test(text)) { onlyThisWeek = true; if (sort === 'default') sort = 'due-soon'; labels.push(en ? 'This week' : '只看本周'); }
  if (LAYOUT_COMPACT_RE.test(text)) { density = 'compact'; labels.push(en ? 'Compact' : '紧凑模式'); }
  else if (LAYOUT_EXPANDED_RE.test(text)) { density = 'expanded'; labels.push(en ? 'Expanded' : '宽松展开'); }

  if (labels.length === 0) return undefined;
  const focus = onlyRisk || onlyMine || onlyThisWeek
    ? Object.freeze({
        ...(onlyRisk ? { onlyRisk: true, dimOthers: false } : {}),
        ...(onlyMine ? { onlyMine: true, dimOthers: true } : {}),
        ...(onlyThisWeek ? { onlyThisWeek: true, dimOthers: true } : {})
      })
    : undefined;
  return Object.freeze({
    spec: Object.freeze({ sort, groupBy, density, ...(focus ? { focus } : {}) }),
    label: labels.join(' · '),
    isReset: false
  });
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
  const rawSessionId = asNonEmpty(body.sessionId);
  const sessionId = rawSessionId && isValidDshSessionId(rawSessionId) ? rawSessionId : undefined;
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
  const nativeDispatch = sessionId ? detectNativeAgentDispatch(ctx, sessionId) : undefined;
  const streamMode: 'dsh-native' | 'map-llm-bridge' = nativeDispatch ? 'dsh-native' : 'map-llm-bridge';
  const dshTranscript = sessionId && !nativeDispatch ? await readDshSessionTranscript(ctx, sessionId) : undefined;
  const effectiveHistory = dshTranscript && dshTranscript.turns.length > 0
    ? mergeAuthoritativeHistory(dshTranscript.turns, history)
    : history;
  const resolvedLlm = !nativeDispatch && deps.enterprise.getLlmMode?.() !== 'offline' ? await resolveActiveLlmTarget(ctx) : undefined;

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
    const layoutHint = detectCopilotLayoutHint(prompt, locale);
    if (!emitSse('meta', {
      mode: streamMode,
      ...(sessionId ? { sessionId } : {}),
      highlights,
      mapAction,
      suggestedWorkspace,
      ...(proposal ? { proposal } : {}),
      ...(resolvedLlm ? { model: resolvedLlm.displayModel } : {}),
      liveSessions
    })) {
      return;
    }
    if (layoutHint && !emitSse('layout', layoutHint)) {
      return;
    }

    if (nativeDispatch && sessionId) {
      let fullText = '';
      let streamErr: string | undefined;
      let finishTurn!: () => void;
      let settled = false;
      const turnDone = new Promise<void>(resolve => {
        finishTurn = () => {
          if (settled) return;
          settled = true;
          resolve();
        };
      });
      const timer = setTimeout(() => {
        if (!fullText) streamErr = 'dsh-session-timeout';
        finishTurn();
      }, COPILOT_STREAM_TIMEOUT_MS);
      if (typeof timer.unref === 'function') timer.unref();
      const onAbort = () => finishTurn();
      ac.signal.addEventListener('abort', onAbort, { once: true });

      const offNativeEvent = typeof ctx.on === 'function'
        ? ctx.on('session/event', (sess: any, ev: any) => {
            if (closed || settled || !sess || sess.id !== sessionId || !ev) return;
            const evType = typeof ev.type === 'string' ? ev.type : '';
            if (evType === 'assistant/delta' || evType === 'assistant/text-delta' || evType === 'text-delta') {
              const delta = scrubSecretText(extractLlmChunkText(ev.data ?? ev));
              if (delta) {
                fullText += delta;
                emitSse('delta', { text: delta });
              }
            } else if (evType === 'assistant/message' || evType === 'agent/message' || evType === 'assistant/text') {
              const text = extractTextBlocksFromEventData(ev.data);
              if (text && !fullText.endsWith(text)) {
                const delta = fullText && text.startsWith(fullText) ? text.slice(fullText.length) : (fullText ? `\n${text}` : text);
                if (delta) {
                  fullText += delta;
                  emitSse('delta', { text: delta });
                }
              }
            } else if (evType === 'turn/end' || evType === 'turn/error') {
              if (evType === 'turn/error' || ev.data?.reason?.kind === 'error') {
                const rawErr = asNonEmpty(ev.data?.error ?? ev.data?.message ?? ev.data?.reason?.message);
                if (rawErr) streamErr = scrubSecretText(rawErr);
              }
              finishTurn();
            }
          })
        : undefined;

      try {
        const dispatchRes = await nativeDispatch(scrubSecretText(prompt));
        if (typeof dispatchRes === 'string' && dispatchRes.trim() && !fullText && !settled) {
          const cleanDirect = scrubSecretText(dispatchRes).trim();
          fullText = cleanDirect;
          emitSse('delta', { text: cleanDirect });
          finishTurn();
        }
        await turnDone;
      } catch (err) {
        streamErr = scrubSecretText(err instanceof Error ? err.message : 'dsh-native-dispatch-error');
      } finally {
        clearTimeout(timer);
        ac.signal.removeEventListener('abort', onAbort);
        try { offNativeEvent?.(); } catch { /* ignore */ }
      }

      if (closed) return;
      if (streamErr && !fullText.trim()) {
        emitSse('error', { message: streamErr });
        return;
      }
      const cleanAnswer = scrubSecretText(fullText).trim();
      emitSse('done', {
        answer: cleanAnswer,
        answerSource: 'dsh-native',
        mode: 'dsh-native',
        sessionId,
        highlights,
        mapAction,
        suggestedWorkspace,
        ...(proposal ? { proposal } : {})
      });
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
      const mapInsightDirective = locale === 'en'
        ? '\n\n[Map Insight Style] Keep your answer crisp (2-4 sentences max), focused strictly on the map\'s core facts, blockers, owners, and exact entity IDs (e.g. REQ-*, TODO-*). Never invent dates or facts.'
        : '\n\n【地图轻量洞察要求】请用 2–4 句简明扼要的中文直接回答地图核心事实、阻塞风险、责任人与关键编号（如 REQ-* / TODO-*），不展开长篇对话，严禁编造日期或事实。';
      const streamed = await streamLlmCompletion(ctx, {
        systemPrompt: `${llmCtx.systemPrompt}${mapInsightDirective}`,
        userPrompt: boundCtx ? `${boundCtx}\n\n${llmCtx.userPrompt}` : llmCtx.userPrompt,
        history: effectiveHistory,
        maxTokens: COPILOT_DEFAULT_MAX_TOKENS,
        timeoutMs: COPILOT_STREAM_TIMEOUT_MS,
        purpose: 'worknerve-copilot-stream',
        signal: ac.signal,
        onDelta: chunk => { emitSse('delta', { text: scrubSecretText(chunk) }); }
      });
      if (closed) return;
      if (streamed.ok) {
        const cleanAnswer = scrubSecretText(streamed.text);
        emitSse('done', {
          answer: cleanAnswer,
          answerSource: 'llm',
          mode: 'map-llm-bridge',
          ...(sessionId ? { sessionId } : {}),
          carryOverTurns: buildCarryOverTurns(history, prompt, cleanAnswer),
          highlights,
          mapAction,
          suggestedWorkspace,
          ...(proposal ? { proposal } : {}),
          model: streamed.model
        });
      } else {
        emitSse('error', { message: scrubSecretText(streamed.reason) });
      }
      return;
    }
    const cleanDet = scrubSecretText(deterministic.answer);
    if (emitSse('delta', { text: cleanDet })) {
      emitSse('done', {
        answer: cleanDet,
        answerSource: 'deterministic',
        mode: 'map-llm-bridge',
        ...(sessionId ? { sessionId } : {}),
        carryOverTurns: buildCarryOverTurns(history, prompt, cleanDet),
        highlights,
        mapAction,
        suggestedWorkspace,
        ...(proposal ? { proposal } : {})
      });
    }
  } finally {
    unsubRevoke?.();
    if (!closed && !response.destroyed && !response.writableEnded) response.end();
    closed = true;
  }
}
