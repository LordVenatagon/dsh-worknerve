import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  classifyProbeAuthChannel,
  isProbeAuthMode,
  PROBE_AUTH_MODES
} from '@worknerve/contracts/kernel';
import { openWorkNerveKernelV2 } from '../../packages/worknerve/src/index.ts';
import {
  createWorkNerveV2RequestHandler,
  WORKNERVE_V2_BASE_PATH
} from '../../packages/dsh-plugin/src/backend/v2/v2-http-router.ts';
import { buildScale100EnterpriseFixture } from '../fixtures/scale-100-enterprise.mjs';

function makeTempDb(name = 'kernel-v2.sqlite') {
  const dir = mkdtempSync(join(tmpdir(), 'worknerve-l1-'));
  return { dir, dbPath: join(dir, name), cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

function buildFixtureFacts(fx, baseMs) {
  const seqByAuthor = new Map();
  const nextSeq = (author) => {
    const n = (seqByAuthor.get(author) ?? 0) + 1;
    seqByAuthor.set(author, n);
    return n;
  };
  const facts = [];
  let hlc = baseMs;

  // Spaces
  for (const sp of fx.spaces) {
    hlc += 1;
    facts.push({
      id: `sp:${sp.id}`,
      author: 'adapter:topology',
      authorKind: 'adapter',
      authorSeq: nextSeq('adapter:topology'),
      occHlc: hlc,
      kind: 'space.upsert',
      payload: {
        spaceId: sp.id,
        parentId: sp.parentId,
        name: sp.name
      }
    });
  }

  // Calendar days (including overlapping Sunday 调休补班 + 封网!)
  for (const day of fx.calendarDays) {
    hlc += 1;
    facts.push({
      id: `cal:${day.civilDate}`,
      author: 'adapter:calendar',
      authorKind: 'adapter',
      authorSeq: nextSeq('adapter:calendar'),
      occHlc: hlc,
      kind: 'calendar.day',
      payload: day
    });
  }

  // Per-source watermarks (3 fresh + 1 expired stale source)
  for (const src of fx.sources) {
    hlc += 1;
    facts.push({
      id: `wm:${src.id}`,
      author: `adapter:${src.id}`,
      authorKind: 'adapter',
      authorSeq: nextSeq(`adapter:${src.id}`),
      occHlc: hlc,
      kind: 'source.watermark',
      payload: {
        sourceId: src.id,
        kind: src.kind,
        health: src.health,
        observedMs: Date.parse(src.watermarkAt),
        watermarkAt: src.watermarkAt,
        ttlMs: 30 * 60 * 1000,
        httpStatus: src.httpStatus,
        reason: src.reason
      }
    });
  }

  // 100 entities across all 4 work modes + schedule revisions
  const personById = new Map(fx.people.map(p => [p.id, p]));
  for (const item of fx.items) {
    hlc += 1;
    const participants = item.participants.map(pr => {
      const p = personById.get(pr.personId);
      return {
        sourceInstanceId: item.sourceId,
        externalId: p.email,
        email: p.email,
        displayName: p.name,
        kind: p.kind
      };
    });
    const participantRoles = {};
    for (const pr of item.participants) {
      const p = personById.get(pr.personId);
      participantRoles[`${item.sourceId}::${p.email.toLowerCase()}`] = pr.role;
    }

    facts.push({
      id: `ent:${item.id}`,
      author: `adapter:${item.sourceId}`,
      authorKind: 'adapter',
      authorSeq: nextSeq(`adapter:${item.sourceId}`),
      occHlc: hlc,
      kind: 'entity.claim',
      payload: {
        entityId: item.id,
        workMode: item.workMode,
        spaceId: item.spaceId,
        title: item.title,
        sourceId: item.sourceId,
        facet: 'portal.lifecycle',
        status: item.portalStatus,
        sourceRevision: 10,
        observedMs: baseMs,
        scheduleState: item.scheduleState,
        startDate: null,
        plannedDate: item.originalPlanDate,
        participants,
        participantRoles
      }
    });

    for (let r = 0; r < item.scheduleRevisions.length; r += 1) {
      const rev = item.scheduleRevisions[r];
      hlc += 1;
      facts.push({
        id: `rev:${item.id}:${r}`,
        author: `adapter:${item.sourceId}`,
        authorKind: 'adapter',
        authorSeq: nextSeq(`adapter:${item.sourceId}`),
        occHlc: hlc,
        kind: 'schedule.revision',
        payload: {
          entityId: item.id,
          fromDate: r === 0 ? item.originalPlanDate : item.scheduleRevisions[r - 1].to,
          toDate: rev.to,
          revisedAt: rev.at,
          source: rev.source
        }
      });
    }
  }

  // 300 events -> M:N relation edges + objective code/CI claims
  for (const ev of fx.events) {
    for (let idx = 0; idx < ev.linkedItemIds.length; idx += 1) {
      const targetId = ev.linkedItemIds[idx];
      hlc += 1;
      facts.push({
        id: `rel:${ev.id}:${idx}`,
        author: 'adapter:correlation',
        authorKind: 'adapter',
        authorSeq: nextSeq('adapter:correlation'),
        occHlc: hlc,
        kind: 'relation.link',
        payload: {
          edgeId: `edge:${ev.id}:${targetId}`,
          fromId: ev.id,
          toId: targetId,
          relationKind: ev.kind === 'ci-build' ? 'deploys' : 'merges',
          sourceId: ev.kind === 'ci-build' ? 'src-jenkins-prod' : 'src-gitlab-main',
          commitSha: ev.commitSha,
          repo: ev.repo,
          ...(ev.anchorNodeId ? { anchorNodeId: ev.anchorNodeId } : {}),
          evidence: `${ev.repo}@${ev.commitSha}`
        }
      });
    }
  }

  return facts;
}

test('Layer 1 @worknerve/contracts/kernel authMode single source of truth', () => {
  assert.ok(PROBE_AUTH_MODES.includes('username-password'));
  assert.ok(PROBE_AUTH_MODES.includes('form'));
  assert.ok(PROBE_AUTH_MODES.includes('browser-session'));
  assert.equal(isProbeAuthMode('form'), true);
  assert.equal(isProbeAuthMode('unknown-garbage'), false);
  // Portal + username-password MUST route to portal-interactive (never static-api basic!)
  assert.equal(classifyProbeAuthChannel('username-password', 'portal'), 'portal-interactive');
  assert.equal(classifyProbeAuthChannel('form', 'portal'), 'portal-interactive');
  assert.equal(classifyProbeAuthChannel('basic', 'jenkins'), 'static-api');
  assert.equal(classifyProbeAuthChannel('token', 'gitlab'), 'static-api');
});

test('Layer 1 100-item stress, A4 progress advance, M:N correlation, identity disambiguation, calendar & muted vs drifted', (t) => {
  const tmp = makeTempDb();
  const dbPath = tmp.dbPath;
  const evalTimeMs = Date.parse('2026-12-30T03:06:00Z');
  const kernel = openWorkNerveKernelV2({
    dbPath,
    businessTimeZone: 'Asia/Shanghai',
    snapshotIntervalFacts: 300,
    nowMs: () => evalTimeMs
  });
  t.after(() => { kernel.close(); tmp.cleanup(); });

  const fx = buildScale100EnterpriseFixture();
  const baseFacts = buildFixtureFacts(fx, Date.parse('2026-12-30T03:00:00Z'));

  const ingestStart = performance.now();
  const appendRes = kernel.appendFacts(baseFacts);
  const ingestMs = performance.now() - ingestStart;

  assert.equal(appendRes.rejected.length, 0);
  assert.equal(appendRes.accepted.length, baseFacts.length);
  assert.ok(ingestMs < 500, `Expected fast batch ingest on SQLite WAL, got ${ingestMs.toFixed(1)}ms`);

  const projStart = performance.now();
  const snap = kernel.getSnapshot(evalTimeMs);
  const projMs = performance.now() - projStart;
  assert.ok(projMs < 50, `Single-layer projection on 100 items must be <50ms, got ${projMs.toFixed(2)}ms`);

  // 100 entities preserved across all 4 work modes
  assert.equal(snap.entities.length, 100);
  assert.equal(snap.spaces.length, 5);
  assert.equal(snap.sources.length, 4);

  // Overlapping Sunday 调休补班 + 封网 preserved cleanly
  const overlapDay = snap.calendarDays.find(d => d.civilDate === '2026-12-27');
  assert.equal(overlapDay?.workStatus, 'makeup-workday');
  assert.equal(overlapDay?.releaseStatus, 'freeze');

  // TBD items strictly null dates (zero fabricated dates!)
  const tbd = snap.entities.filter(e => e.scheduleState === 'tbd');
  assert.equal(tbd.length, 20);
  for (const e of tbd) {
    assert.equal(e.originalPlanDate, null);
    assert.equal(e.currentPlanDate, null);
  }

  // Reschedule trail preserved
  const req505 = snap.entities.find(e => e.id === 'REQ-505');
  assert.equal(req505?.scheduleRevisions.length, 2);
  assert.notEqual(req505?.originalPlanDate, req505?.currentPlanDate);

  // Partial offline degradation: 1 expired source marks only its entities stale, healthy sources stay fresh
  const staleEntities = snap.entities.filter(e => e.sourceId === 'src-portal-stale');
  const freshEntities = snap.entities.filter(e => e.sourceId === 'src-portal-main');
  assert.ok(staleEntities.length > 0 && staleEntities.every(e => e.staleSource === true));
  assert.ok(freshEntities.length > 0 && freshEntities.every(e => e.staleSource === false));
  assert.ok(snap.pains.some(p => p.kind === 'source-expired' && p.sourceId === 'src-portal-stale'));

  // Identity disambiguation: two distinct "张伟" MUST NOT merge!
  const zhangWeis = snap.people.filter(p => p.displayName === '张伟');
  assert.ok(zhangWeis.length >= 2, `Expected distinct Zhang Wei principals, got ${zhangWeis.length}`);

  // M:N correlation: EV-0001 links ALL 3 requirements REQ-501/502/503 (never collapsed to 1:1!)
  for (const reqId of ['REQ-501', 'REQ-502', 'REQ-503']) {
    const ent = snap.entities.find(e => e.id === reqId);
    assert.ok(ent?.linkedIds.includes('EV-0001'), `${reqId} must retain M:N link to EV-0001`);
  }

  // Maintainer Decision A4: objective code/CI advances displayStatus while preserving portalStatus + explicit note
  const preSeq = kernel.getHeadCommitSeq();
  const a4Res = kernel.appendFacts([
    {
      id: 'a4-ci-prod-506',
      author: 'adapter:jenkins-a4',
      authorKind: 'adapter',
      authorSeq: 1,
      occHlc: evalTimeMs + 10,
      kind: 'entity.claim',
      payload: {
        entityId: 'REQ-506',
        workMode: 'requirement',
        spaceId: 'space-settle',
        sourceId: 'src-jenkins-prod',
        facet: 'ci.deploy.prod',
        status: 'deployed',
        observedMs: evalTimeMs + 10
      }
    },
    {
      id: 'a4-out-of-order-506',
      author: 'adapter:jenkins-a4',
      authorKind: 'adapter',
      authorSeq: 2,
      occHlc: evalTimeMs + 11,
      kind: 'entity.claim',
      payload: {
        entityId: 'REQ-506',
        workMode: 'requirement',
        spaceId: 'space-settle',
        sourceId: 'src-jenkins-prod',
        facet: 'ci.deploy.prod',
        status: 'failed',
        observedMs: evalTimeMs - 10_000 // older than existing claim -> MUST NOT overwrite!
      }
    },
    {
      id: 'drift-space-pay',
      author: 'adapter:monitor',
      authorKind: 'adapter',
      authorSeq: 1,
      occHlc: evalTimeMs + 12,
      kind: 'space.drift',
      payload: {
        spaceId: 'space-pay',
        violationId: 'viol-reconcile',
        active: true,
        reason: 'Payment reconciliation invariant breached'
      }
    }
  ]);
  assert.equal(a4Res.rejected.length, 0);

  const afterA4 = kernel.getSnapshot(evalTimeMs + 20);
  const req506 = afterA4.entities.find(e => e.id === 'REQ-506');
  assert.equal(req506?.portalStatus, 'developing');
  assert.equal(req506?.displayStatus, 'deployed');
  assert.equal(req506?.advancedByCodeOrCi, true);
  assert.match(req506?.portalNotYetUpdatedNote ?? '', /门户尚未更新/);

  // Incremental SSE Delta only contains REQ-506 + space-pay drifted entities (NOT all 100 entities!)
  const delta = kernel.getDeltaSince(preSeq, evalTimeMs + 20);
  const spacePayCount = afterA4.entities.filter(e => e.spaceId === 'space-pay').length;
  assert.equal(delta.upsertedEntities.length, 1 + spacePayCount);
  assert.ok(delta.upsertedEntities.some(e => e.id === 'REQ-506'));

  // Human Ack/Snooze decouples presentation mute from kernel Drifted!
  const spaceDriftPain = afterA4.pains.find(p => p.kind === 'space-drift' && p.spaceId === 'space-pay');
  assert.ok(spaceDriftPain, 'space-pay must emit space-drift pain');
  assert.equal(afterA4.spaces.find(s => s.spaceId === 'space-pay')?.epistemicState, 'drifted');

  kernel.recordHumanCorrection('human:zhou', {
    correctionId: 'ack-pay-1',
    kind: 'ack-pain',
    targetId: 'space-pay',
    painId: spaceDriftPain.painId
  });
  const afterMute = kernel.getSnapshot(evalTimeMs + 30);
  const mutedPain = afterMute.pains.find(p => p.painId === spaceDriftPain.painId);
  assert.equal(mutedPain?.presentationMuted, true);
  // Kernel truth stays strictly drifted (fail-closed ADR-0007!)
  assert.equal(afterMute.spaces.find(s => s.spaceId === 'space-pay')?.epistemicState, 'drifted');

  // Compact + rebuildCache + cold reopen from snapshot preserves 100% of facts
  const headBeforeReopen = kernel.getHeadCommitSeq();
  const compactRes = kernel.compact({ nowMs: evalTimeMs + 48 * 3600 * 1000 });
  assert.equal(compactRes.checkpointed, true);
  const rebuilt = kernel.rebuildCache();
  assert.equal(rebuilt.entities.length, 100);
  kernel.close();

  const reopened = openWorkNerveKernelV2({ dbPath, businessTimeZone: 'Asia/Shanghai', nowMs: () => evalTimeMs + 30 });
  try {
    assert.equal(reopened.getHeadCommitSeq(), headBeforeReopen);
    assert.equal(reopened.getSnapshot(evalTimeMs + 30).entities.length, 100);
  } finally {
    reopened.close();
  }
});

test('Layer 1 /__worknerve/v2/* HTTP & SSE Delta live round-trip + fail-closed admission', async (t) => {
  const tmp = makeTempDb('v2-http.sqlite');
  const kernel = openWorkNerveKernelV2({ dbPath: tmp.dbPath, nowMs: () => 1_798_600_000_000 });

  const handler = createWorkNerveV2RequestHandler({
    kernel,
    admit: (req) => req.headers['x-test-auth'] === 'ok' ? { ok: true } : { ok: false, status: 401 }
  });

  const server = createServer((req, res) => {
    void handler(req, res).then((handled) => {
      if (!handled) {
        res.writeHead(404);
        res.end();
      }
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const sseAbort = new AbortController();
  t.after(() => {
    sseAbort.abort();
    server.closeAllConnections?.();
    server.close();
    kernel.close();
    tmp.cleanup();
  });
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}${WORKNERVE_V2_BASE_PATH}`;

  // Fail-closed 401 without auth
  const unauth = await fetch(`${base}/snapshot`);
  assert.equal(unauth.status, 401);

  // Open SSE stream, then POST a fact and receive live incremental `event: delta`
  const sseRes = await fetch(`${base}/stream`, {
    headers: { 'x-test-auth': 'ok' },
    signal: sseAbort.signal
  });
  assert.equal(sseRes.status, 200);
  const reader = sseRes.body.getReader();
  const decoder = new TextDecoder();

  const firstChunk = await reader.read();
  assert.match(decoder.decode(firstChunk.value), /event: ready/);

  const postRes = await fetch(`${base}/facts`, {
    method: 'POST',
    headers: { 'x-test-auth': 'ok', 'content-type': 'application/json' },
    body: JSON.stringify({
      facts: [
        {
          id: 'http-sp-1',
          author: 'adapter:test',
          authorKind: 'adapter',
          authorSeq: 1,
          occHlc: 1_798_600_000_001,
          kind: 'space.upsert',
          payload: { spaceId: 'sp-1', parentId: null, name: 'Test Space' }
        },
        {
          id: 'http-ent-1',
          author: 'adapter:test',
          authorKind: 'adapter',
          authorSeq: 2,
          occHlc: 1_798_600_000_002,
          kind: 'entity.claim',
          payload: {
            entityId: 'REQ-999',
            workMode: 'requirement',
            spaceId: 'sp-1',
            title: 'HTTP Live SSE Test',
            sourceId: 'src-1',
            facet: 'portal.lifecycle',
            status: 'developing',
            observedMs: 1_798_600_000_002,
            scheduleState: 'tbd',
            plannedDate: null
          }
        }
      ]
    })
  });
  assert.equal(postRes.status, 200);

  const deltaChunk = await reader.read();
  const deltaText = decoder.decode(deltaChunk.value);
  assert.match(deltaText, /event: delta/);
  assert.match(deltaText, /REQ-999/);

  const snapRes = await fetch(`${base}/snapshot`, { headers: { 'x-test-auth': 'ok' } });
  assert.equal(snapRes.status, 200);
  const snapJson = await snapRes.json();
  assert.equal(snapJson.snapshot.entities.length, 1);
  assert.equal(snapJson.snapshot.entities[0].id, 'REQ-999');

  sseAbort.abort();
  await reader.cancel().catch(() => {});
});
