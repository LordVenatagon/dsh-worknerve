import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { WORKNERVE_V2_TOOL_NAMES } from '../../packages/contracts/src/kernel.ts';
import { openWorkNerveKernelV2 } from '../../packages/worknerve/src/index.ts';
import {
  attachDeterministicSystemPromptContext,
  createSessionProprioceptionManager,
  PORTAL_NOT_YET_UPDATED_LABEL,
  renderContextSectionMarkdown
} from '../../packages/dsh-plugin/src/backend/v2/v2-session-proprioception.ts';
import {
  attachPainReflexHooks,
  createPainReflexController,
  PAIN_REFLEX_CORDIS_EVENTS
} from '../../packages/dsh-plugin/src/backend/v2/v2-pain-reflex.ts';
import { createWorkNerveV2HostRuntime } from '../../packages/dsh-plugin/src/backend/v2/v2-host-bootstrap.ts';
import { createWorkNerveV2Toolbox, registerWorkNerveV2Tools } from '../../packages/dsh-plugin/src/backend/v2/v2-agent-tools.ts';

function makeTempDir(prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

function seedKernel(kernel, baseMs) {
  const res = kernel.appendFacts([
    {
      id: 'l3-space-1', author: 'sys', authorKind: 'system', authorSeq: 1, occHlc: baseMs,
      kind: 'space.upsert',
      payload: { spaceId: 'sp-pay', parentId: null, name: '支付域' }
    },
    {
      id: 'l3-cal-freeze', author: 'sys', authorKind: 'system', authorSeq: 2, occHlc: baseMs + 1,
      kind: 'calendar.day',
      payload: {
        civilDate: '2026-12-31',
        dayKind: 'workday',
        isFreezeWindow: true,
        freezeLabel: '年底封网',
        sourceIds: ['src-cal']
      }
    },
    {
      id: 'l3-req-501-portal', author: 'portal', authorKind: 'adapter', authorSeq: 1, occHlc: baseMs + 2,
      kind: 'entity.claim',
      payload: {
        entityId: 'REQ-501',
        workMode: 'requirement',
        spaceId: 'sp-pay',
        title: '支付对账核心改造',
        sourceId: 'src-portal',
        facet: 'portal.lifecycle',
        status: 'developing',
        observedMs: baseMs + 2,
        scheduleState: 'scheduled',
        startDate: '2026-12-20',
        plannedDate: '2026-12-31'
      }
    },
    {
      id: 'l3-req-501-merge', author: 'gitlab', authorKind: 'adapter', authorSeq: 1, occHlc: baseMs + 3,
      kind: 'entity.claim',
      payload: {
        entityId: 'REQ-501',
        workMode: 'requirement',
        spaceId: 'sp-pay',
        title: '支付对账核心改造',
        sourceId: 'src-gitlab',
        facet: 'vcs.merge',
        status: 'merged',
        observedMs: baseMs + 3
      }
    },
    {
      id: 'l3-req-501-ci-fail', author: 'jenkins', authorKind: 'adapter', authorSeq: 1, occHlc: baseMs + 4,
      kind: 'entity.claim',
      payload: {
        entityId: 'REQ-501',
        workMode: 'requirement',
        spaceId: 'sp-pay',
        title: '支付对账核心改造',
        sourceId: 'src-jenkins',
        facet: 'ci.deploy.sit',
        status: 'failed',
        observedMs: baseMs + 4
      }
    },
    {
      id: 'l3-req-502-portal', author: 'portal', authorKind: 'adapter', authorSeq: 2, occHlc: baseMs + 5,
      kind: 'entity.claim',
      payload: {
        entityId: 'REQ-502',
        workMode: 'requirement',
        spaceId: 'sp-pay',
        title: '结算渠道参数优化',
        sourceId: 'src-portal',
        facet: 'portal.lifecycle',
        status: 'testing',
        observedMs: baseMs + 5,
        scheduleState: 'scheduled',
        startDate: '2026-12-24',
        plannedDate: '2027-01-06'
      }
    }
  ]);
  assert.equal(res.rejected.length, 0);
}

test('Layer 3 Proprioception: Latch-on-Start, mid-session branch drift guard, A5 ephemeral capsule promotion, and prompt-cache determinism', () => {
  const tmp = makeTempDir('worknerve-l3-prop-');
  const kernel = openWorkNerveKernelV2({ dbPath: join(tmp.dir, 'kernel.sqlite') });
  try {
    const baseMs = Date.parse('2026-12-30T08:00:00Z');
    seedKernel(kernel, baseMs);

    const manager = createSessionProprioceptionManager({
      getSnapshot: () => kernel.getSnapshot(baseMs)
    });

    // 1) Latch-on-start matches REQ-501 from branch
    const latched = manager.latchSessionOnStart({
      sessionId: 'sess-main-1',
      branch: 'feat/REQ-501-reconcile',
      repo: 'finance/pay/pay-core',
      ephemeralCapsule: false,
      nowMs: baseMs
    });
    assert.equal(latched.ok, true);
    assert.equal(latched.binding.entityId, 'REQ-501');
    assert.equal(latched.binding.bindingMode, 'auto-latched');

    // 2) Mid-session Git HEAD switch MUST NOT silently rebind!
    const drift = manager.observeBranchChange('sess-main-1', 'feat/REQ-502-channel', baseMs + 10_000);
    assert.equal(drift.drifted, true);
    assert.equal(drift.binding.entityId, 'REQ-501', 'must NEVER silently rebind to REQ-502');
    assert.equal(drift.binding.branchDriftDetected, true);
    assert.equal(drift.binding.observedBranch, 'feat/REQ-502-channel');

    // 3) Decision A5: Ephemeral capsule session is hidden from default sidebar list until promoted
    const cap = manager.latchSessionOnStart({
      sessionId: 'sess-capsule-1',
      explicitEntityId: 'REQ-501',
      ephemeralCapsule: true,
      nowMs: baseMs
    });
    assert.equal(cap.ok, true);
    assert.equal(cap.binding.ephemeralCapsule, true);
    assert.equal(cap.binding.promotedToSidebar, false);

    const defaultSidebar = manager.listBindings();
    assert.equal(defaultSidebar.some(b => b.sessionId === 'sess-capsule-1'), false, 'ephemeral capsule hidden from default DSH sidebar');
    assert.equal(manager.listBindings({ includeEphemeral: true }).some(b => b.sessionId === 'sess-capsule-1'), true);

    const promoted = manager.promoteCapsuleSession('sess-capsule-1', baseMs + 5000);
    assert.equal(promoted.ok, true);
    assert.equal(promoted.binding.promotedToSidebar, true);
    assert.equal(manager.listBindings().some(b => b.sessionId === 'sess-capsule-1'), true, 'appears in sidebar ONLY after explicit promotion');

    // 4) Prompt-cache determinism: wall-clock advancing by +60s produces BYTE-IDENTICAL digest & markdown!
    const snapT1 = kernel.getSnapshot(baseMs);
    const snapT2 = kernel.getSnapshot(baseMs + 60_000);
    const frame1 = manager.buildDeterministicContextFrame('sess-main-1', snapT1, { referenceDate: '2026-12-30' });
    const frame2 = manager.buildDeterministicContextFrame('sess-main-1', snapT2, { referenceDate: '2026-12-30' });
    assert.ok(frame1 && frame2);
    assert.equal(frame1.stableDigest, frame2.stableDigest, 'stableDigest must not drift with wall-clock time');
    const md1 = renderContextSectionMarkdown(frame1);
    const md2 = renderContextSectionMarkdown(frame2);
    assert.equal(md1, md2, 'rendered context markdown must be byte-identical across turns');
    assert.ok(md1.includes(PORTAL_NOT_YET_UPDATED_LABEL), 'must surface Decision A4 code-advanced note');
    assert.ok(md1.includes('2026-12-31'), 'must surface upcoming freeze window within 14d');

    // 5) Real DSH ctx.systemPrompt.context({ name, order, interpolate, text }) wiring
    let registeredDescriptor = null;
    const fakeCtx = {
      systemPrompt: {
        context(descriptor) {
          registeredDescriptor = descriptor;
          return () => { registeredDescriptor = null; };
        }
      }
    };
    const detach = attachDeterministicSystemPromptContext(fakeCtx, manager, () => kernel.getSnapshot(baseMs), {
      referenceDate: '2026-12-30'
    });
    assert.equal(typeof registeredDescriptor, 'object');
    assert.equal(typeof registeredDescriptor.text, 'function');
    const rendered = registeredDescriptor.text({ sessionId: 'sess-main-1' });
    assert.equal(rendered, md1);
    detach();
  } finally {
    kernel.close();
    tmp.cleanup();
  }
});

test('Layer 3 Pain Reflex: real Cordis events (tools/pre-execute, tools/post-execute, agent/pre-step) + rate-limit + mute respect', () => {
  const tmp = makeTempDir('worknerve-l3-reflex-');
  const kernel = openWorkNerveKernelV2({ dbPath: join(tmp.dir, 'kernel.sqlite') });
  try {
    const baseMs = Date.parse('2026-12-30T08:00:00Z');
    seedKernel(kernel, baseMs);
    const manager = createSessionProprioceptionManager({ getSnapshot: () => kernel.getSnapshot(baseMs) });
    manager.latchSessionOnStart({ sessionId: 'sess-r1', explicitEntityId: 'REQ-501', ephemeralCapsule: false, nowMs: baseMs });

    const reflex = createPainReflexController({
      getBinding: (sid) => manager.getBinding(sid),
      getSnapshot: () => kernel.getSnapshot(baseMs)
    });

    const listeners = new Map();
    const fakeCordisCtx = {
      on(eventName, handler) {
        listeners.set(eventName, handler);
        return () => listeners.delete(eventName);
      }
    };

    const attached = attachPainReflexHooks(fakeCordisCtx, reflex);
    assert.deepEqual([...attached.events], [...PAIN_REFLEX_CORDIS_EVENTS]);
    assert.equal(listeners.has('tools/post-execute'), true);
    assert.equal(listeners.has('tools/pre-execute'), true);
    assert.equal(listeners.has('agent/pre-step'), true);

    // First tools/post-execute -> injects non-blocking additionalContexts for active CI failure + freeze clash
    const postPayload1 = { sessionId: 'sess-r1', toolName: 'git_commit', additionalContexts: [] };
    listeners.get('tools/post-execute')(postPayload1);
    assert.equal(postPayload1.additionalContexts.length, 1);
    assert.ok(postPayload1.additionalContexts[0].includes('REQ-501'));

    // Immediate second tools/post-execute with unchanged pain -> rate-limited (no spam!)
    const postPayload2 = { sessionId: 'sess-r1', toolName: 'git_push', additionalContexts: [] };
    listeners.get('tools/post-execute')(postPayload2);
    assert.equal(postPayload2.additionalContexts.length, 0, 'identical pain digest must be rate-limited');

    // Clear cooldown + mute ALL pains for REQ-501 -> no reflex injected for muted pains!
    const snap = kernel.getSnapshot(baseMs);
    const req501Pains = snap.pains.filter(p => p.entityId === 'REQ-501');
    assert.ok(req501Pains.length > 0);
    kernel.appendFacts(req501Pains.map((p, idx) => ({
      id: `mute-${idx}`,
      author: 'human',
      authorKind: 'human',
      authorSeq: idx + 1,
      occHlc: baseMs + 100 + idx,
      kind: 'human.correction',
      payload: { correctionId: `c-${idx}`, kind: 'ack-pain', targetId: 'REQ-501', painId: p.painId }
    })));
    reflex.clearSessionCooldown('sess-r1');

    const postPayload3 = { sessionId: 'sess-r1', toolName: 'git_status', additionalContexts: [] };
    listeners.get('tools/post-execute')(postPayload3);
    assert.equal(postPayload3.additionalContexts.length, 0, 'presentationMuted pains must not re-fire reflex');
    attached.dispose();
  } finally {
    kernel.close();
    tmp.cleanup();
  }
});

test('Layer 3 Atomic Native Tools + Unified /__worknerve/v2/* HTTP & Live Neural SSE + ViewSpec Undo', async (t) => {
  const tmp = makeTempDir('worknerve-l3-http-');
  const kernel = openWorkNerveKernelV2({ dbPath: join(tmp.dir, 'kernel.sqlite') });
  const baseMs = Date.parse('2026-12-30T08:00:00Z');
  seedKernel(kernel, baseMs);

  const proprioception = createSessionProprioceptionManager({ getSnapshot: () => kernel.getSnapshot(baseMs) });
  const painReflex = createPainReflexController({
    getBinding: (sid) => proprioception.getBinding(sid),
    getSnapshot: () => kernel.getSnapshot(baseMs)
  });

  let syncCalls = 0;
  const hostRuntime = createWorkNerveV2HostRuntime({
    kernel,
    proprioception,
    painReflex,
    renderContextMarkdown: renderContextSectionMarkdown,
    syncSource: async (sourceId) => {
      syncCalls += 1;
      return { ok: true, sourceId, syncedAtMs: baseMs };
    },
    admit: (req) => (req.headers['x-worknerve-owner'] === 'trusted' ? { ok: true } : { ok: false, status: 401 })
  });

  // Verify ctx.tools registration registers exact 4 atomic tools
  const registeredTools = [];
  hostRuntime.registerTools({
    tools: {
      register(def) { registeredTools.push(def.name); return () => {}; }
    }
  });
  assert.deepEqual(registeredTools, [...WORKNERVE_V2_TOOL_NAMES]);

  const server = createServer(async (req, res) => {
    const handled = await hostRuntime.handleRequest(req, res);
    if (!handled) {
      res.writeHead(404).end();
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}/__worknerve/v2`;

  t.after(async () => {
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    kernel.close();
    tmp.cleanup();
  });

  // 1) Fail-closed unauthorized request -> 401
  const unauth = await fetch(`${base}/health`);
  assert.equal(unauth.status, 401);

  const authHeaders = { 'x-worknerve-owner': 'trusted', 'content-type': 'application/json' };

  // 2) Health check confirms Layers 1+2+3 active
  const health = await (await fetch(`${base}/health`, { headers: authHeaders })).json();
  assert.equal(health.ok, true);
  assert.equal(health.layers.layer3Neural, true);
  assert.equal(health.capabilities.proprioception, true);

  // 3) Connect live Neural SSE stream and capture `view-spec` event
  const sseAbort = new AbortController();
  const sseRes = await fetch(`${base}/neural-stream`, {
    headers: { 'x-worknerve-owner': 'trusted' },
    signal: sseAbort.signal
  });
  assert.equal(sseRes.status, 200);
  const reader = sseRes.body.getReader();
  const decoder = new TextDecoder();
  let sseBuffer = '';

  const readUntil = async (needle) => {
    const deadline = Date.now() + 3000;
    while (!sseBuffer.includes(needle) && Date.now() < deadline) {
      const { value, done } = await reader.read();
      if (done) break;
      sseBuffer += decoder.decode(value, { stream: true });
    }
    return sseBuffer;
  };
  await readUntil('event: ready');

  // 4) Invoke `worknerve_query_facts` via HTTP tool dispatch
  const qRes = await (await fetch(`${base}/tools/invoke`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ toolName: 'worknerve_query_facts', args: { entityId: 'REQ-501' } })
  })).json();
  assert.equal(qRes.ok, true);
  assert.equal(qRes.entities.length, 1);
  assert.equal(qRes.entities[0].advancedByCodeOrCi, true);

  // 5) Invoke `worknerve_set_canvas_view` -> pushes SSE `event: view-spec`, then Undo restores!
  const vRes = await (await fetch(`${base}/tools/invoke`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      toolName: 'worknerve_set_canvas_view',
      args: { groupBy: 'risk', focusEntityId: 'REQ-501', verticalLeafEntityId: 'REQ-501', reason: '聚焦支付对账风险' }
    })
  })).json();
  assert.equal(vRes.ok, true);
  assert.equal(vRes.viewSpec.groupBy, 'risk');
  assert.equal(vRes.canUndo, true);

  await readUntil('event: view-spec');
  assert.ok(sseBuffer.includes('"groupBy":"risk"'), 'SSE stream must deliver live ViewSpecV2 mutation');

  const undoRes = await (await fetch(`${base}/view-spec/undo`, {
    method: 'POST',
    headers: authHeaders,
    body: '{}'
  })).json();
  assert.equal(undoRes.ok, true);
  assert.equal(undoRes.viewSpec.groupBy, 'space');

  // 6) Invoke `worknerve_link_session` (fail-closed on unknown entity, succeeds on REQ-501 + A5 promote)
  const badLink = await (await fetch(`${base}/tools/invoke`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ toolName: 'worknerve_link_session', args: { sessionId: 'sess-http-1', entityId: 'REQ-DOES-NOT-EXIST' } })
  })).json();
  assert.equal(badLink.ok, false);

  const okLink = await (await fetch(`${base}/tools/invoke`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ toolName: 'worknerve_link_session', args: { sessionId: 'sess-http-1', entityId: 'REQ-501', promoteToSidebar: true } })
  })).json();
  assert.equal(okLink.ok, true);

  // 7) Invoke `worknerve_sync_source`
  const syncRes = await (await fetch(`${base}/tools/invoke`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ toolName: 'worknerve_sync_source', args: { sourceId: 'src-portal' } })
  })).json();
  assert.equal(syncRes.ok, true);
  assert.equal(syncCalls, 1);

  sseAbort.abort();
});

test('Layer 3 Cordis waterfall (@mode waterfall) pain reflex calls next() and returns UserMessage without undefined', async () => {
  const tmp = makeTempDir('worknerve-l3-waterfall-');
  const kernel = openWorkNerveKernelV2({ dbPath: join(tmp.dir, 'kernel.sqlite') });
  try {
    const baseMs = Date.parse('2026-12-30T08:00:00Z');
    seedKernel(kernel, baseMs);
    const manager = createSessionProprioceptionManager({ getSnapshot: () => kernel.getSnapshot(baseMs) });
    manager.latchSessionOnStart({ sessionId: 'sess-wf-1', explicitEntityId: 'REQ-501', ephemeralCapsule: false, nowMs: baseMs });

    const reflex = createPainReflexController({
      getBinding: (sid) => manager.getBinding(sid),
      getSnapshot: () => kernel.getSnapshot(baseMs)
    });

    const listeners = new Map();
    const fakeCordisCtx = {
      on(eventName, handler) {
        listeners.set(eventName, handler);
        return () => listeners.delete(eventName);
      }
    };
    const attached = attachPainReflexHooks(fakeCordisCtx, reflex);

    // 1) agent/pre-step & tools/pre-execute MUST invoke next() and return its decision (never undefined)
    let preStepNextCalled = 0;
    const preStepDecision = { action: 'continue', step: 1 };
    const preStepRes = await listeners.get('agent/pre-step')({ session: { id: 'sess-wf-1' } }, async () => {
      preStepNextCalled += 1;
      return preStepDecision;
    });
    assert.equal(preStepNextCalled, 1);
    assert.deepEqual(preStepRes, preStepDecision);

    let preExecNextCalled = 0;
    const preExecDecision = { allow: true };
    const preExecRes = await listeners.get('tools/pre-execute')({ agent: { id: 'sess-wf-1' }, tool: { name: 'bash' } }, async () => {
      preExecNextCalled += 1;
      return preExecDecision;
    });
    assert.equal(preExecNextCalled, 1);
    assert.deepEqual(preExecRes, preExecDecision);

    // 2) tools/post-execute MUST invoke next(), preserve existing additionalContexts, and append UserMessage
    let postExecNextCalled = 0;
    const existingMsg = { role: 'user', content: [{ type: 'text', text: 'existing-context' }] };
    const postPayload = { agent: { id: 'sess-wf-1' }, tool: { name: 'git_commit' } };
    const postRes1 = await listeners.get('tools/post-execute')(postPayload, async () => {
      postExecNextCalled += 1;
      return { ok: true, additionalContexts: [existingMsg] };
    });
    assert.equal(postExecNextCalled, 1);
    assert.ok(postRes1 && typeof postRes1 === 'object');
    assert.equal(postRes1.ok, true);
    assert.equal(postRes1.additionalContexts.length, 2);
    assert.deepEqual(postRes1.additionalContexts[0], existingMsg);
    assert.equal(postRes1.additionalContexts[1].role, 'user');
    assert.equal(postRes1.additionalContexts[1].content[0].type, 'text');
    assert.ok(postRes1.additionalContexts[1].content[0].text.includes('REQ-501'));
    assert.equal('additionalContexts' in postPayload, false, 'waterfall mode must not mutate payload with string contexts');

    // 3) Second tools/post-execute with same pain digest (rate-limited) still calls next() and returns decision
    const postDecision2 = { ok: true, additionalContexts: [] };
    const postRes2 = await listeners.get('tools/post-execute')(postPayload, async () => {
      postExecNextCalled += 1;
      return postDecision2;
    });
    assert.equal(postExecNextCalled, 2);
    assert.deepEqual(postRes2, postDecision2);
    attached.dispose();
  } finally {
    kernel.close();
    tmp.cleanup();
  }
});

test('Layer 3 v2-agent-tools strict DSH JSON Schema + safe Cordis ctx.get("tools") guard', () => {
  const tmp = makeTempDir('worknerve-l3-schema-');
  const kernel = openWorkNerveKernelV2({ dbPath: join(tmp.dir, 'kernel.sqlite') });
  try {
    const toolbox = createWorkNerveV2Toolbox({ kernel });

    function assertStrictDshSchema(node, path) {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) {
        node.forEach((item, i) => assertStrictDshSchema(item, `${path}[${i}]`));
        return;
      }
      assert.equal('minimum' in node, false, `${path} must not contain unsupported keyword "minimum"`);
      assert.equal('maximum' in node, false, `${path} must not contain unsupported keyword "maximum"`);
      if ('type' in node) {
        assert.equal(Array.isArray(node.type), false, `${path}.type must not be an array (use oneOf instead)`);
      }
      for (const [k, v] of Object.entries(node)) {
        assertStrictDshSchema(v, `${path}.${k}`);
      }
    }

    assert.equal(toolbox.definitions.length, WORKNERVE_V2_TOOL_NAMES.length);
    for (const def of toolbox.definitions) {
      assertStrictDshSchema(def.parameters, def.name);
    }

    const canvasDef = toolbox.definitions.find((d) => d.name === 'worknerve_set_canvas_view');
    assert.ok(canvasDef);
    for (const nullableKey of ['focusEntityId', 'scrollToDate', 'verticalLeafEntityId']) {
      assert.deepEqual(canvasDef.parameters.properties[nullableKey], {
        oneOf: [{ type: 'string' }, { type: 'null' }]
      });
    }

    // Verify registerWorkNerveV2Tools uses ctx.get('tools') and never crashes on strict Cordis getter
    const registered = [];
    const strictCordisCtx = {
      get(serviceName) {
        return serviceName === 'tools'
          ? { register(def) { registered.push(def.name); return () => {}; } }
          : undefined;
      },
      get tools() {
        throw new Error('cannot get property "tools" without inject');
      }
    };
    const res = registerWorkNerveV2Tools(strictCordisCtx, toolbox);
    assert.deepEqual([...res.registeredTools], [...WORKNERVE_V2_TOOL_NAMES]);
    assert.deepEqual(registered, [...WORKNERVE_V2_TOOL_NAMES]);
    res.dispose();
  } finally {
    kernel.close();
    tmp.cleanup();
  }
});
