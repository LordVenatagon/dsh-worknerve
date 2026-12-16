// WorkNerve Chronoscape product slot component. It probes the additive NextGen
// Host API first; only when the Host has no NextGen route (legacy R101 mode) does
// it mount the existing Atlas v1 UI as rollback fallback. Real Chronoscape data
// is always fetched from /__worknerve_next/workspace and observed through SSE.
import { CHRONOSCAPE_CSS } from './styles.ts';
import { CHRONOSCAPE_HTML } from './markup.ts';
import { mountChronoscape } from './core.ts';
import { setChronoscapeSnapshot, getChronoscapeSnapshot } from './model.ts';

const PRODUCT_CSS = `
.chrono-product-host{position:absolute;inset:0;overflow:hidden;display:block;background:#f3e4c9;}
.chrono-shadow-host{position:absolute;inset:0;display:block;}
.chrono-product-state{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:32px;box-sizing:border-box;background:linear-gradient(160deg,#faf1df,#f1dfc2 55%,#e9cdb0);color:#16312E;font-family:"Noto Sans SC","Microsoft YaHei UI","Segoe UI",sans-serif;text-align:center;}
.chrono-product-state[data-dark="true"]{background:linear-gradient(160deg,#0a2526,#103638 60%,#16312e);color:#fff0d4;}
.chrono-product-state h2{margin:0;font-size:24px;font-weight:800;letter-spacing:.02em;}
.chrono-product-state p{margin:0;max-width:560px;font-size:14px;line-height:1.7;opacity:.86;}
.chrono-product-state .chrono-kicker{font-size:11px;font-weight:700;letter-spacing:.18em;opacity:.68;}
.chrono-product-state .chrono-actions{display:flex;gap:10px;flex-wrap:wrap;justify-content:center;margin-top:4px;}
.chrono-product-state button{cursor:pointer;border:1px solid rgba(22,49,46,.24);background:rgba(255,248,234,.9);color:#16312E;border-radius:999px;padding:10px 18px;font:600 13px "Noto Sans SC","Microsoft YaHei UI",sans-serif;}
.chrono-product-state button.primary{background:#D9482A;border-color:#D9482A;color:#fff9ed;}
.chrono-product-state button:focus-visible{outline:2px solid #234FBB;outline-offset:3px;}
.chrono-product-state[data-dark="true"] button{background:rgba(255,240,212,.12);color:#fff0d4;border-color:rgba(255,240,212,.28);}
.chrono-product-state[data-dark="true"] button.primary{background:#FFB65C;color:#17211f;border-color:#FFB65C;}
.chrono-mini{font-size:11px;opacity:.62;}
`;

const OBJECT_CARD_CSS = `
#chronoObjectCard{position:absolute;left:38px;top:326px;width:324px;max-height:calc(100cqh - 436px);overflow-y:auto;overscroll-behavior:contain;z-index:29;background:var(--glass-strong);border:1px solid var(--line);border-radius:14px 22px 14px 22px;box-shadow:var(--shadow);padding:15px 17px 16px;color:var(--ink);font-family:var(--sans);font-size:12px;line-height:1.55;}
#chronoObjectCard .oc-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:4px;}
#chronoObjectCard .oc-kind{font-size:10.5px;font-weight:700;letter-spacing:.10em;color:var(--ink-soft);}
#chronoObjectCard .oc-close{border:1px solid var(--line);background:var(--chip);color:var(--ink-soft);border-radius:999px;padding:4px 9px;font:600 11px var(--sans);cursor:pointer;}
#chronoObjectCard h3{margin:0 0 9px;font:800 18px/1.35 var(--serif);color:var(--ink);overflow-wrap:anywhere;}
#chronoObjectCard dl{margin:0;display:grid;grid-template-columns:84px 1fr;gap:6px 10px;}
#chronoObjectCard dt{font-size:10.5px;font-weight:700;letter-spacing:.04em;color:var(--ink-faint);}
#chronoObjectCard dd{margin:0;color:var(--ink);overflow-wrap:anywhere;}
#chronoObjectCard .oc-sec{margin-top:11px;padding-top:9px;border-top:1px solid var(--line);font-size:11.5px;color:var(--ink-soft);}
#chronoObjectCard .oc-sec b{color:var(--ink);}
#note [data-object]{cursor:pointer;border-radius:7px;}
#note [data-object]:hover,#note [data-object]:focus-visible{outline:1px solid var(--accent);outline-offset:2px;}
`;

export function createChronoscapeWorkbench(React: any, AtlasFallback: any) {
  const h = (type: any, props: any, ...children: any[]) => React.createElement(type, props, ...children);
  return function ChronoscapeWorkbench() {
    const [phase, setPhase] = React.useState('probing');
    const [detail, setDetail] = React.useState('');
    const [initialSnapshot, setInitialSnapshot] = React.useState(null);
    const [retryTick, setRetryTick] = React.useState(0);
    const hostRef = React.useRef(null);
    const controllerRef = React.useRef(null);
    const esRef = React.useRef(null);
    const versionRef = React.useRef(null);
    const digestRef = React.useRef(null);
    const aliveRef = React.useRef(true);
    const phaseRef = React.useRef('probing');
    phaseRef.current = phase;

    function teardownStream() {
      try { esRef.current?.close(); } catch { /* closed */ }
      esRef.current = null;
    }
    function teardownCore(clearShadow = false) {
      teardownStream();
      try { controllerRef.current?.destroy(); } catch { /* already gone */ }
      controllerRef.current = null;
      if (clearShadow) {
        try { const shadow = hostRef.current?.shadowRoot; if (shadow) shadow.innerHTML = ''; } catch { /* ignore */ }
      }
    }
    async function readWorkspace() {
      const response = await fetch('/__worknerve_next/workspace', { headers: { Accept: 'application/json' }, cache: 'no-store' });
      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) return { route: false, status: response.status, body: null };
      const body = await response.json().catch(() => null);
      if (!body) return { route: false, status: response.status, body: null };
      if (response.status === 404) return { route: false, status: 404, body };
      return { route: true, status: response.status, body };
    }
    async function control(action: any) {
      try {
        const response = await fetch('/__worknerve_next/control', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ action }) });
        const body = await response.json().catch(() => null);
        if (!response.ok || !body) { setDetail('Host 控制请求失败：' + response.status); return null; }
        if (action === 'revoke' && body.ok) {
          teardownCore(true);
          if (aliveRef.current) { setPhase('revoked'); setDetail('访问已撤销，受限内容已清空；旧观察流已关闭。'); }
          return body;
        }
        if (action === 'grant') {
          if (body.ok && aliveRef.current) { setPhase('granted'); setDetail('已恢复授权；旧流不会复活，请重新连接并读取新的已授权基线。'); }
          else if (aliveRef.current) setDetail('恢复授权失败：' + (body.result?.status || 'unavailable'));
          return body;
        }
        if (action === 'next') {
          if (!body.ok && aliveRef.current) {
            const status = body.result?.status || 'up-to-date';
            controllerRef.current?.api?.setStatusMessage?.('正式来源控制：' + status + '（当前合成内置来源 revision ' + (controllerRef.current?.api?.getData?.()?.snapshot?.sourceRevision ?? '?') + '，未在本地编造事件）');
          }
          return body;
        }
        return body;
      } catch (error) {
        if (aliveRef.current) setDetail('Host 控制请求不可用：' + String((error as any)?.message || error));
        return null;
      }
    }
    function openStream(host: any) {
      teardownStream();
      let es;
      try { es = new EventSource('/__worknerve_next/events'); } catch { return; }
      esRef.current = es;
      es.addEventListener('snapshot', event => {
        if (!aliveRef.current || esRef.current !== es) return;
        let payload; try { payload = JSON.parse(event.data); } catch { return; }
        const snapshot = payload?.snapshot;
        if (!snapshot) return;
        if (versionRef.current === snapshot.version && digestRef.current === snapshot.digest) return;
        versionRef.current = snapshot.version; digestRef.current = snapshot.digest;
        controllerRef.current?.applySnapshot(snapshot, {
          title: '真实快照原位更新 · v' + snapshot.version,
          detail: 'sourceRevision ' + snapshot.sourceRevision + ' · 镜头、焦点与深度保持不变',
          message: '<strong>真实快照 v' + snapshot.version + '</strong> · 已应用正式 Host 更新；镜头、焦点与深度保持。'
        });
      });
      es.addEventListener('invalidate', () => {
        if (esRef.current !== es) return;
        controllerRef.current?.api?.setStatusMessage?.('收到正式 observe 失效通知，正在等待新的已授权快照…');
      });
      es.addEventListener('closed', event => {
        if (esRef.current !== es) return;
        let payload; try { payload = JSON.parse(event.data); } catch { payload = {}; }
        try { es.close(); } catch { /* ignore */ }
        esRef.current = null;
        if (payload.reason === 'revoked' && aliveRef.current) {
          teardownCore(true);
          setPhase('revoked');
          setDetail('访问已撤销，受限内容已清空；真实 observe 流已关闭 revoked。');
        }
      });
      es.onerror = () => {
        if (esRef.current !== es) return;
        controllerRef.current?.api?.setStatusMessage?.('实时观察连接中断，正在等待浏览器自动重连；当前镜头保留。');
      };
    }

    // Probe NextGen API. A non-JSON/404 answer is legacy R101 mode -> Atlas fallback.
    React.useEffect(() => {
      let cancelled = false;
      (async () => {
        try {
          const probe = await readWorkspace();
          if (cancelled) return;
          if (!probe.route) { setPhase('r101'); return; }
          if (probe.status === 200 && probe.body?.status === 'ok' && probe.body?.snapshot) {
            setInitialSnapshot(probe.body.snapshot);
            versionRef.current = probe.body.snapshot.version; digestRef.current = probe.body.snapshot.digest;
            setPhase('ready'); return;
          }
          if (probe.status === 403 || probe.body?.reason === 'revoked' || probe.body?.reason === 'grant-required') {
            setPhase('revoked'); setDetail('当前授权已撤销或尚未恢复；没有读取到受限内容。'); return;
          }
          setPhase('error'); setDetail('正式 NextGen API 暂不可用：HTTP ' + probe.status + ' ' + (probe.body?.reason || ''));
        } catch (error) {
          if (!cancelled) { setPhase('r101'); }
        }
      })();
      return () => { cancelled = true; };
    }, [retryTick]);

    // Mount Chronoscape core into its shadow root when a real baseline is ready.
    React.useEffect(() => {
      if (phase !== 'ready' || !initialSnapshot || !hostRef.current) return;
      aliveRef.current = true;
      const host = hostRef.current;
      const shadow = host.shadowRoot || host.attachShadow({ mode: 'open' });
      shadow.innerHTML = '<style>' + CHRONOSCAPE_CSS + '</style>' + CHRONOSCAPE_HTML;
      const actions = shadow.querySelector('.top-actions');
      if (actions) {
        const revoke = shadow.ownerDocument.createElement('button');
        revoke.id = 'btnRevoke'; revoke.className = 'pill'; revoke.type = 'button';
        revoke.title = '真实 Host control revoke：立即清空受限内容并关闭观察流';
        revoke.textContent = '撤权';
        const perf = actions.querySelector('#btnPerf');
        actions.insertBefore(revoke, perf || null);
        revoke.addEventListener('click', () => { void control('revoke'); });
      }
      const existingStyle = shadow.getElementById('prod-object-css');
      if (!existingStyle) { const st = shadow.ownerDocument.createElement('style'); st.id = 'prod-object-css'; st.textContent = OBJECT_CARD_CSS; shadow.prepend(st); }
      const appRoot = shadow.getElementById('app');
      const card = shadow.ownerDocument.createElement('aside');
      card.id = 'chronoObjectCard'; card.hidden = true; card.setAttribute('aria-label', '真实对象档案卡');
      appRoot.appendChild(card);
      card.addEventListener('click', (event: any) => { if (event.target && event.target.closest && event.target.closest('[data-oc-close]')) card.hidden = true; });
      function showObjectCard(it: any) {
        const S: any = getChronoscapeSnapshot(); if (!S || !card) return;
        const esc = (v: any) => String(v ?? 'Unknown').replace(/[&<>"]/g, (c: string) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as any)[c]);
        const missing = (v: any) => v === undefined || v === null || v === '' ? 'Unknown / 暂无记录' : String(v);
        const rows = (pairs: any[]) => '<dl>' + pairs.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('') + '</dl>';
        const req = (id: any) => { const r = S.requirements?.find((x: any) => x.id === id); return r ? `${r.id} · ${r.title}` : missing(id); };
        let kind = '真实对象', title = it.title, body = '', sec = '';
        if (it.type === 'evidence') {
          const e = S.evidence?.find((x: any) => x.id === it.id);
          if (!e) return;
          kind = '证据 · EVIDENCE'; title = e.label;
          body = rows([['对象 ID', e.id], ['所属需求', req(e.requirementId)], ['关联任务', missing(e.taskId)], ['节点 nodeId', missing(e.nodeId)], ['观察时间 observedAt', missing(e.observedAt)], ['来源 source', missing(e.source)], ['版本 version', missing(e.version)], ['来源字段完整性', e.observedAt && e.source ? '时间+来源齐备（仅字段齐备，不代表业务已验证）' : '部分字段或 Unknown（不推断已验证/未验证）']]);
          sec = `正式边 ${S.edges.filter((x: any) => x.from === e.id || x.to === e.id).length} 条（supports/about 等）；该对象来自 /workspace 快照 v${S.version}。`;
        } else if (it.type === 'doc') {
          const d = S.documents?.find((x: any) => x.id === it.id);
          if (!d) return;
          kind = '文档 · DOCUMENT'; title = d.title;
          const attached = S.requirements.flatMap((r: any) => r.phases.flatMap((p: any) => p.tasks.filter((t: any) => (t.relatedDocumentIds || []).includes(d.id)).map((t: any) => `${r.id} / ${t.id} · ${t.title}`)));
          body = rows([['对象 ID', d.id], ['类型 kind', missing(d.kind)], ['版本 version', missing(d.version)], ['更新时间 updatedAt', missing(d.updatedAt)], ['关联引用 links', (d.links || []).length ? d.links.join('、') : '暂无记录'], ['挂接任务', attached.length ? attached.join('；') : '暂无记录']]);
          sec = `文档浮标来自正式 documents；版本为源字段，不推断审批/已签发状态。`;
        } else if (it.type === 'person') {
          const p = S.people?.find((x: any) => x.id === it.id); if (!p) return;
          kind = '人员 · PERSON'; title = p.name;
          const owned = S.requirements.flatMap((r: any) => r.phases.flatMap((ph: any) => ph.tasks.filter((t: any) => (t.ownerIds || []).includes(p.id)).map((t: any) => `${r.id} / ${t.id} · ${t.title}`)));
          const edges = S.edges.filter((e: any) => e.from === p.id || e.to === p.id);
          body = rows([['对象 ID', p.id], ['角色 role', missing(p.role)], ['职务 title', missing(p.title)], ['团队 team', missing(p.team)], ['负责真实任务', owned.length ? owned.join('；') : '暂无 owned 记录']]);
          sec = `与人员直接相关的正式边 ${edges.length} 条（owns/participatesIn/operates/supportedBy/collaboratesWith 等）；缺失只显示 Unknown。`;
        } else if (it.type === 'agent') {
          const acts = S.agentActivities?.filter((a: any) => a.agentId === it.id) || []; if (!acts.length) return;
          kind = 'Agent 身份 · AGENT'; title = `${acts[0].agentName} · ${it.id}`;
          body = rows([['Agent ID', it.id], ['名称 agentName', acts[0].agentName], ['活动数', acts.length], ['状态（源字段）', acts.map((a: any) => `${a.id}:${a.status}`).join('；')]]);
          sec = acts.map((a: any) => `<b>${esc(a.id)}</b> · ${esc(a.activity)} · 时间 ${esc(missing(a.at))}<br>${esc(a.summary)}<br>需求 ${esc(a.requirementId)} · 对象 ${esc(a.objectId)}`).join('<br><br>') + `<br><br>Agent 活动不代表需求完成或业务验证。`;
        } else if (it.type === 'agentActivity') {
          const a = S.agentActivities?.find((x: any) => x.id === it.id); if (!a) return;
          kind = 'Agent 活动 · ACTIVITY'; title = `${a.agentName} · ${a.activity}`;
          body = rows([['活动 ID', a.id], ['Agent ID', a.agentId], ['Agent 名称', missing(a.agentName)], ['活动类型', missing(a.activity)], ['状态（源字段）', missing(a.status)], ['发生时间 at', missing(a.at)], ['所属需求', req(a.requirementId)], ['对象 objectId', missing(a.objectId)], ['摘要 summary', missing(a.summary)]]);
          sec = `正式边 about ${S.edges.filter((e: any) => e.from === a.id && e.kind === 'about').length} 条；Agent 完成不是需求完成，也不替代业务验证。`;
        } else return;
        card.innerHTML = `<div class="oc-head"><span class="oc-kind">${esc(kind)} · 真实字段卡</span><button type="button" class="oc-close" data-oc-close aria-label="关闭对象档案卡">关闭 ×</button></div><h3>${esc(title)}</h3>${body}${sec ? `<div class="oc-sec">${sec}</div>` : ''}<div class="oc-sec">数据来源：正式授权 NextGen Workspace 快照 v${esc(S.version)} · digest ${esc(String(S.digest || '').slice(0, 22))}…</div>`;
        card.hidden = false;
      }
      setChronoscapeSnapshot(initialSnapshot);
      versionRef.current = initialSnapshot.version; digestRef.current = initialSnapshot.digest;
      let controller;
      try {
        controller = mountChronoscape(shadow, {
          onNext: () => { void control('next'); },
          onObjectFocus: (it: any) => { try { showObjectCard(it); } catch { /* object card never breaks field note */ } }
        });
      } catch (error) {
        setPhase('error'); setDetail('时脉地貌渲染失败：' + String((error as any)?.message || error));
        return;
      }
      controllerRef.current = controller;
      openStream(host);
      return () => { teardownCore(false); };
    }, [phase, initialSnapshot]);

    React.useEffect(() => () => { aliveRef.current = false; teardownCore(false); }, []);

    async function reconnect() {
      setPhase('loading'); setDetail('正在通过新的授权代次读取完整基线…');
      const probe = await readWorkspace();
      if (probe.route && probe.status === 200 && probe.body?.status === 'ok' && probe.body?.snapshot) {
        setInitialSnapshot(probe.body.snapshot);
        versionRef.current = probe.body.snapshot.version; digestRef.current = probe.body.snapshot.digest;
        setPhase('ready');
      } else if (probe.route && (probe.status === 403 || probe.body?.reason === 'revoked' || probe.body?.reason === 'grant-required')) {
        setPhase('revoked'); setDetail('授权不可用或已撤销；未读取到新基线。');
      } else {
        setPhase('error'); setDetail('重新连接失败：HTTP ' + probe.status + ' ' + (probe.body?.reason || ''));
      }
    }

    if (phase === 'r101') return h(AtlasFallback, {});
    if (phase === 'ready') {
      return h('div', { className: 'chrono-product-host', 'data-chronoscape-host': '', 'data-chrono-state': 'ready', style: { position: 'absolute', inset: '0', overflow: 'hidden' } },
        h('style', null, PRODUCT_CSS),
        h('div', { className: 'chrono-shadow-host', ref: hostRef, style: { position: 'absolute', inset: '0', display: 'block' }, 'aria-label': 'WorkNerve Chronoscape 时脉地貌' })
      );
    }
    const dark = phase === 'revoked' || phase === 'error';
    const kicker = phase === 'revoked' ? 'ACCESS REVOKED · 访问控制' : phase === 'granted' ? 'AUTHORIZATION RESTORED · 访问控制' : phase === 'error' ? 'NEXTGEN API · 连接问题' : 'CHRONOSCAPE · 时脉地貌';
    return h('div', { className: 'chrono-product-host', 'data-chronoscape-host': '', 'data-chrono-state': phase, style: { position: 'absolute', inset: '0', overflow: 'hidden' } },
      h('style', null, PRODUCT_CSS),
      h('div', { className: 'chrono-product-state', 'data-chrono-state-panel': phase, 'data-dark': dark ? 'true' : undefined, role: 'status' },
        h('span', { className: 'chrono-kicker' }, kicker),
        h('h2', null,
          phase === 'revoked' ? '访问已撤销，受限内容已清空' :
            phase === 'granted' ? '已恢复授权，请重新连接并读取新基线' :
              phase === 'error' ? '暂不可用或无法确认 NextGen 授权' :
                phase === 'loading' ? '正在读取新的已授权基线…' : '正在打开真实 NextGen 时脉地貌…'),
        h('p', null, detail || (phase === 'probing' ? '正在探测正式 /__worknerve_next/* Host API；旧 R101 模式会回退到 Atlas v1。' : '')),
        phase === 'revoked' ? h('div', { className: 'chrono-actions' },
          h('button', { type: 'button', className: 'primary', 'data-chrono-grant': '', onClick: () => { void control('grant'); } }, '恢复授权'),
          h('span', { className: 'chrono-mini' }, '恢复后需显式重新连接；旧 SSE 流不会复活。')
        ) : phase === 'granted' ? h('div', { className: 'chrono-actions' },
          h('button', { type: 'button', className: 'primary', 'data-chrono-reconnect': '', onClick: () => { void reconnect(); } }, '重新连接并读取'),
          h('span', { className: 'chrono-mini' }, '将通过新 EventSource 与新基线重新进入时脉地貌。')
        ) : phase === 'error' ? h('div', { className: 'chrono-actions' },
          h('button', { type: 'button', className: 'primary', 'data-chrono-retry': '', onClick: () => { setRetryTick((v: number) => v + 1); setPhase('probing'); } }, '重试读取')
        ) : null
      )
    );
  };
}
