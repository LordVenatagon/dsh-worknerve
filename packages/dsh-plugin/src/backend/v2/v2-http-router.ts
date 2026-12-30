import type { HumanCorrectionPayload, KernelFactInput, SseDeltaEnvelope } from '@worknerve/contracts/kernel';
import type { WorkNerveKernelV2 } from '@worknerve/core/structure';

/**
 * Isolated `/__worknerve/v2/*` HTTP + SSE Incremental Delta Router (ADR-0008 v2 · Layer 1).
 *
 * Mounts cleanly alongside legacy routes so Layers 1–3 build zero throwaway
 * compatibility bridges before Layer 4's atomic frontend cutover.
 */

export const WORKNERVE_V2_BASE_PATH = '/__worknerve/v2';

export type V2RouterAdmission = Readonly<{ ok: true } | { ok: false; status: number }>;

export type V2HttpRouterDeps = Readonly<{
  kernel: WorkNerveKernelV2;
  admit: (request: any) => V2RouterAdmission;
  resolveAuthor?: (request: any) => string;
  basePath?: string;
}>;

const MAX_BODY_BYTES = 1_048_576;

function sendJson(res: any, payload: unknown, status = 200): void {
  if (res.writableEnded || res.destroyed) return;
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store'
  });
  res.end(body);
}

async function readJsonBody(req: any): Promise<Record<string, unknown>> {
  return new Promise((resolveBody, rejectBody) => {
    const chunks: Buffer[] = [];
    let bytes = 0;
    req.on('data', (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > MAX_BODY_BYTES) {
        rejectBody(new Error('Request body exceeds 1MB limit'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim();
        const parsed = text ? JSON.parse(text) : {};
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          rejectBody(new Error('JSON body must be an object'));
          return;
        }
        resolveBody(parsed as Record<string, unknown>);
      } catch (err) {
        rejectBody(err instanceof Error ? err : new Error('Invalid JSON body'));
      }
    });
    req.on('error', rejectBody);
  });
}

function parseOptionalInt(raw: string | null): number | undefined {
  if (raw === null || raw.trim() === '') return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.floor(n) : undefined;
}

export function createWorkNerveV2RequestHandler(deps: V2HttpRouterDeps) {
  const basePath = (deps.basePath ?? WORKNERVE_V2_BASE_PATH).replace(/\/+$/, '');

  return async function handleV2Request(req: any, res: any): Promise<boolean> {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (!url.pathname.startsWith(basePath + '/')) return false;

    const admitted = deps.admit(req);
    if (!admitted.ok) {
      sendJson(res, { ok: false, code: 'unauthorized' }, admitted.status);
      return true;
    }

    const subPath = url.pathname.slice(basePath.length);
    const method = String(req.method ?? 'GET').toUpperCase();

    try {
      if (method === 'GET' && subPath === '/snapshot') {
        const evalTimeMs = parseOptionalInt(url.searchParams.get('evalTimeMs'));
        const snapshot = deps.kernel.getSnapshot(evalTimeMs);
        sendJson(res, { ok: true, snapshot }, 200);
        return true;
      }

      if (method === 'GET' && subPath === '/delta') {
        const since = parseOptionalInt(url.searchParams.get('since')) ?? 0;
        const evalTimeMs = parseOptionalInt(url.searchParams.get('evalTimeMs'));
        const delta = deps.kernel.getDeltaSince(since, evalTimeMs);
        sendJson(res, { ok: true, delta }, 200);
        return true;
      }

      if (method === 'GET' && subPath === '/stream') {
        const since = parseOptionalInt(url.searchParams.get('since'));
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache, no-transform',
          connection: 'keep-alive'
        });

        const writeEvent = (event: string, data: unknown) => {
          if (res.writableEnded || res.destroyed) return;
          res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        };

        if (since !== undefined) {
          const catchup = deps.kernel.getDeltaSince(since);
          writeEvent('delta', catchup);
        } else {
          writeEvent('ready', { headCommitSeq: deps.kernel.getHeadCommitSeq() });
        }

        const unsub = deps.kernel.subscribeDelta((delta: SseDeltaEnvelope) => {
          writeEvent('delta', delta);
        });
        const heartbeat = setInterval(() => {
          if (!res.writableEnded && !res.destroyed) res.write(': ping\n\n');
        }, 25_000);
        heartbeat.unref?.();

        const cleanup = () => {
          clearInterval(heartbeat);
          unsub();
        };
        req.on('close', cleanup);
        res.on('close', cleanup);
        return true;
      }

      if (method === 'POST' && subPath === '/facts') {
        const body = await readJsonBody(req);
        const facts = Array.isArray(body.facts) ? (body.facts as KernelFactInput[]) : undefined;
        if (!facts) {
          sendJson(res, { ok: false, code: 'invalid-data', message: 'facts array is required' }, 400);
          return true;
        }
        const result = deps.kernel.appendFacts(facts);
        sendJson(res, { ok: true, ...result }, 200);
        return true;
      }

      if (method === 'POST' && subPath === '/corrections') {
        const body = await readJsonBody(req);
        const correction = body.correction as HumanCorrectionPayload | undefined;
        if (!correction || typeof correction !== 'object' || typeof correction.correctionId !== 'string') {
          sendJson(res, { ok: false, code: 'invalid-data', message: 'correction object with correctionId is required' }, 400);
          return true;
        }
        const author = deps.resolveAuthor?.(req) ?? 'human:local';
        const result = deps.kernel.recordHumanCorrection(author, correction);
        sendJson(res, { ok: true, ...result }, 200);
        return true;
      }

      if (method === 'GET' && subPath === '/diagnostics') {
        const limit = parseOptionalInt(url.searchParams.get('limit')) ?? 100;
        sendJson(res, { ok: true, diagnostics: deps.kernel.listDiagnostics(limit) }, 200);
        return true;
      }

      if (method === 'POST' && subPath === '/compact') {
        const body = await readJsonBody(req);
        const nowMs = typeof body.nowMs === 'number' ? body.nowMs : undefined;
        const result = deps.kernel.compact(nowMs !== undefined ? { nowMs } : undefined);
        sendJson(res, { ok: true, ...result }, 200);
        return true;
      }

      if (method === 'POST' && subPath === '/cache/rebuild') {
        const snapshot = deps.kernel.rebuildCache();
        sendJson(res, { ok: true, commitSeq: snapshot.commitSeq, entityCount: snapshot.entities.length }, 200);
        return true;
      }

      sendJson(res, { ok: false, code: 'not-found' }, 404);
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      sendJson(res, { ok: false, code: 'bad-request', message: msg }, 400);
      return true;
    }
  };
}
