// Product Chronoscape data adapter. All facts come from the formal authorized
// NextGen Workspace snapshot; no local synthetic generator, risk score or
// fabricated progress/owner/doc evidence. Derived values are objective counts
// of real task states or date relationships and are labelled as derived in UI.
export const DAY = 86400000;
export const HOUR = 3600000;
export const MIN = 60000;
export let NOW = Date.parse('2026-12-16T07:00:00Z');
export let T0 = NOW - 30 * DAY;
export let T1 = NOW + 30 * DAY;
export let BASINS: any[] = [];
export let PEOPLE: any[] = [];
export let AGENTS: any[] = [];
export const LIVE_EVENTS: any[] = [];
export const STATUS_CN: Record<string, string> = { active: '进行中 · 活跃需求', completed: '已完成（历史）', paused: '状态未知' };
export const TASK_STATUS_CN: Record<string, string> = { done: '已完成', active: '进行中', blocked: '受阻', ready: '待开始', planned: '计划中', cancelled: '已取消', unknown: '状态未知', todo: '未开始', paused: '状态未知' };
export const STAGE_STATUS_CN: Record<string, string> = { done: '已完成', current: '当前阶段', next: '下一节点', later: '后续阶段', planned: '计划中', unknown: '状态未知', active: '当前阶段', paused: '状态未知' };
// Evidence strength is strictly provenance-field completeness, never business verification truth.
export const STRENGTH_CN: Record<string, string> = { strong: '时间+来源齐备', partial: '部分来源字段', unknown: '来源字段未知' };
const PALETTE = [
  { day: '#D9482A', night: '#FF7A59', glyph: '台', center: -0.68 },
  { day: '#234FBB', night: '#7FA8FF', glyph: '接', center: -0.34 },
  { day: '#08846F', night: '#43DDBA', glyph: '核', center: 0 },
  { day: '#7A3AA6', night: '#D0A0FF', glyph: '信', center: 0.34 },
  { day: '#B56A16', night: '#FFD28A', glyph: '宿', center: 0.68 }
];
const AGENT_GLYPHS = ['◈', '◉', '❖', '⬡', '◇', '✦'];
let currentSnapshot: any = null;
export function setChronoscapeSnapshot(snapshot: any) {
  currentSnapshot = snapshot;
  const t = Date.parse(snapshot?.observedAt ?? snapshot?.committedAt ?? '2026-12-16T07:00:00Z');
  if (Number.isFinite(t)) NOW = t;
  const systems = snapshot?.systems ?? [];
  BASINS = systems.map((s: any, i: number) => {
    const p = PALETTE[i % PALETTE.length];
    return Object.freeze({ id: s.id, name: s.name, latin: String(s.kind || 'SYSTEM').toUpperCase() + ' · SYSTEM', glyph: p.glyph, day: p.day, night: p.night, center: p.center, blurb: '真实承接系统 · ' + s.kind });
  });
  PEOPLE = (snapshot?.people ?? []).map((p: any, i: number) => ({ id: p.id, name: p.name, role: `${p.title}${p.team ? ' · ' + p.team : ''}`, title: p.title, team: p.team ?? null, rawRole: p.role, initials: p.name.slice(0, 1), color: PALETTE[i % PALETTE.length].day }));
  const seen = new Map<string, any>();
  for (const act of snapshot?.agentActivities ?? []) {
    if (!seen.has(act.agentId)) seen.set(act.agentId, { id: act.agentId, name: act.agentName, latin: act.agentId, role: act.activity, glyph: AGENT_GLYPHS[seen.size % AGENT_GLYPHS.length], color: PALETTE[seen.size % PALETTE.length].day });
  }
  AGENTS = [...seen.values()];
  let min = Infinity; let max = -Infinity;
  const consider = (date: any) => { if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)) { const ms = dateMs(date); if (Number.isFinite(ms)) { min = Math.min(min, ms); max = Math.max(max, ms); } } };
  for (const r of snapshot?.requirements ?? []) {
    consider(r.originalPlan); consider(r.currentPlan);
    for (const c of r.changes ?? []) { consider(c.prior); consider(c.next); if (c.occurredAt) { const ms = Date.parse(c.occurredAt); if (Number.isFinite(ms)) { min = Math.min(min, ms); max = Math.max(max, ms); } } }
    for (const p of r.phases ?? []) { consider(p.plannedDate); consider(p.actualDate); for (const t of p.tasks ?? []) { consider(t.plannedDate); consider(t.actualDate); } }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) { min = NOW; max = NOW; }
  T0 = Math.min(min - 12 * DAY, NOW - 14 * DAY);
  T1 = Math.max(max + 16 * DAY, NOW + 21 * DAY);
  if (T1 - T0 < 45 * DAY) T1 = T0 + 45 * DAY;
}
export function getChronoscapeSnapshot() { return currentSnapshot; }

export function dateMs(s: any): number {
  if (typeof s !== 'string') return NaN;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return Date.parse(s + 'T12:00:00+08:00');
  return Date.parse(s);
}
export function fmtMD(ms: number): string { if (!Number.isFinite(ms)) return 'Unknown'; const d = new Date(ms + 8 * HOUR); return `${String(d.getUTCMonth() + 1).padStart(2, '0')}·${String(d.getUTCDate()).padStart(2, '0')}`; }
export function fmtClock(ms: number): string { if (!Number.isFinite(ms)) return 'Unknown'; const d = new Date(ms + 8 * HOUR); return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; }
export function fmtDateTime(ms: number): string { if (!Number.isFinite(ms)) return 'Unknown'; const d = new Date(ms + 8 * HOUR); return `${d.getUTCFullYear()}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${String(d.getUTCDate()).padStart(2, '0')} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; }
export function fmtFull(ms: number): string { if (!Number.isFinite(ms)) return 'Unknown'; const d = new Date(ms + 8 * HOUR); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} SGT`; }
const hash = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; };

function taskDisplayState(status: string) { return ({ done: 'done', active: 'active', blocked: 'blocked', ready: 'ready', planned: 'planned', cancelled: 'cancelled', unknown: 'unknown' } as any)[status] ?? 'unknown'; }
function evidenceProvenance(ev: any) {
  const hasTime = typeof ev.observedAt === 'string' && Number.isFinite(Date.parse(ev.observedAt));
  const hasSource = typeof ev.source === 'string' && ev.source.length > 0;
  return hasTime && hasSource ? 'strong' : (hasTime || hasSource ? 'partial' : 'unknown');
}
const AGENT_STATUS: Record<string, string> = { completed: 'done', active: 'running', queued: 'waiting', failed: 'failed', unknown: 'unknown' };
const STAGE_RAW: Record<string, string> = { done: '已完成', current: '当前阶段', next: '下一节点', later: '后续阶段', planned: '计划中', unknown: '状态未知' };

export function buildData(_live: any = {}) {
  const snapshot = currentSnapshot;
  if (!snapshot) return buildEmptyData();
  const systemsById = Object.fromEntries((snapshot.systems ?? []).map((s: any) => [s.id, s]));
  const peopleById = Object.fromEntries(PEOPLE.map((p: any) => [p.id, p]));
  const docsById = Object.fromEntries((snapshot.documents ?? []).map((d: any) => [d.id, d]));
  const evById = Object.fromEntries((snapshot.evidence ?? []).map((e: any) => [e.id, e]));
  const activitiesById = Object.fromEntries((snapshot.agentActivities ?? []).map((a: any) => [a.id, a]));
  const edges = snapshot.edges ?? [];
  const belongs = new Map<string, string>();
  for (const edge of edges) if (edge.kind === 'belongsTo') belongs.set(edge.from, edge.to);
  const needs: any[] = []; const stages: any[] = []; const tasks: any[] = []; const evidence: any[] = []; const docs: any[] = []; const agentActs: any[] = [];
  const taskByIdTmp: Record<string, any> = {};
  for (const req of snapshot.requirements ?? []) {
    const systemId = belongs.get(req.id) ?? snapshot.systems?.[0]?.id ?? '';
    const basin = BASINS.find((b: any) => b.id === systemId) ?? BASINS[0];
    const due = dateMs(req.currentPlan); const originalDue = dateMs(req.originalPlan);
    const reqTasks = req.phases.flatMap((p: any) => p.tasks.map((t: any) => ({ t, p })));
    const doneTasks = reqTasks.filter((x: any) => x.t.tasks === undefined && x.t.state === 'done').length;
    const totalTasks = reqTasks.length;
    const stageRows: any[] = [];
    let earliest = Infinity;
    req.phases.forEach((phase: any, k: number) => {
      const plannedMs = dateMs(phase.plannedDate);
      if (Number.isFinite(plannedMs)) earliest = Math.min(earliest, plannedMs);
      const taskRows = phase.tasks.map((task: any) => {
        const planned = dateMs(task.plannedDate);
        if (Number.isFinite(planned)) earliest = Math.min(earliest, planned);
        return task;
      });
      const visualStart = Number.isFinite(plannedMs) ? plannedMs : (k === 0 ? Math.min(originalDue, due) - 6 * DAY : due - (req.phases.length - 1 - k) * 4 * DAY);
      const visualEnd = Number.isFinite(plannedMs) ? plannedMs + 3.5 * DAY : visualStart + 3.5 * DAY;
      const state = phase.state === 'done' ? 'done' : phase.state === 'current' ? 'active' : 'planned';
      const doneCount = taskRows.filter((t: any) => t.state === 'done').length;
      const stage: any = {
        id: phase.id, needId: req.id, index: k, name: phase.title, kind: phase.kind, state, rawState: phase.state,
        stateLabel: STAGE_RAW[phase.state] ?? phase.state, plannedDate: phase.plannedDate ?? null, actualDate: phase.actualDate ?? null,
        start: visualStart, end: visualEnd, weight: 1, progress: taskRows.length ? doneCount / taskRows.length : 0,
        doneTasks: doneCount, totalTasks: taskRows.length
      };
      stageRows.push(stage);
      const stageTasks: any[] = [];
      taskRows.forEach((rawTask: any, ti: number) => {
        const tPlanned = dateMs(rawTask.plannedDate);
        const tVisualStart = Number.isFinite(tPlanned) ? tPlanned : visualStart + (ti / Math.max(1, taskRows.length)) * (visualEnd - visualStart);
        const tEnd = Number.isFinite(tPlanned) ? tPlanned + 0.9 * DAY : tVisualStart + 0.9 * DAY;
        const status = taskDisplayState(rawTask.state);
        const rec: any = {
          id: rawTask.id, needId: req.id, stageId: phase.id, stageIndex: k, index: tasks.length, localIndex: ti,
          title: rawTask.title, ownerIds: rawTask.ownerIds ?? [], ownerId: rawTask.ownerIds?.[0] ?? null,
          status, rawStatus: rawTask.state, stateLabel: TASK_STATUS_CN[rawTask.state] ?? '状态未知', progress: rawTask.state === 'done' ? 1 : 0,
          start: tVisualStart, end: tEnd, plannedDate: rawTask.plannedDate ?? null, actualDate: rawTask.actualDate ?? null,
          deps: [], depTaskIds: rawTask.dependsOn ?? [], docIds: rawTask.relatedDocumentIds ?? [], evidenceIds: rawTask.evidenceIds ?? [], agentActivityIds: rawTask.agentActivityIds ?? [],
          crossDeps: [], evidence: [], docs: [], agents: [], raw: rawTask
        };
        tasks.push(rec); taskByIdTmp[rec.id] = rec; stageTasks.push(rec); taskRows.forEach(() => {});
      });
      stage.taskIds = stageTasks.map((t: any) => t.id);
      stages.push(stage);
    });
    if (!Number.isFinite(earliest)) earliest = Math.min(originalDue, due);
    const allEv = reqTasks.flatMap((x: any) => (x.t.evidenceIds ?? []).map((id: string) => evById[id]).filter(Boolean));
    const nextNode = req.nextNode;
    const need: any = {
      id: req.id, short: req.id, title: req.title, basin: basin?.id ?? systemId, basinName: basin?.name ?? systemsById[systemId]?.name ?? '未归属系统',
      status: req.lifecycle === 'completed' ? 'completed' : 'active', lifecycle: req.lifecycle, coverage: req.coverage, limitations: req.limitations ?? [], scheduleCoverage: req.scheduleCoverage,
      pressure: 0.35, start: earliest, due, originalDue, ghosts: (req.changes ?? []).map((c: any) => ({ due: dateMs(c.prior) })),
      rescheduled: (req.changes ?? []).length > 0, rescheduleReason: req.changes?.length ? (req.changes[req.changes.length - 1].basis?.label ?? null) : null,
      changes: req.changes ?? [], pausedAt: null, completedAt: null, stallReason: null, leadId: null,
      sponsor: '暂无记录', team: basin?.name ?? '未归属系统', partner: '暂无记录', sys: systemsById[systemId]?.name ?? '暂无记录', obj: req.title, metric: '暂无记录',
      brief: `生命周期：${req.lifecycle === 'completed' ? '已完成（历史）' : '进行中'} · 覆盖：${req.coverage === 'complete' ? '完整' : req.coverage === 'partial' ? '不完整' : '未知'}${req.coverage !== 'complete' ? '。限制：' + (req.limitations ?? []).join(' ') : ''}`,
      outcome: nextNode ? `显式下一节点：${nextNode.title}${nextNode.plannedDate ? ' · 计划 ' + nextNode.plannedDate : ' · 日期未提供'}` : '显式下一节点：暂无记录（null）',
      unknowns: req.limitations ?? [], progress: totalTasks ? doneTasks / totalTasks : 0, doneTasks, totalTasks,
      stageIds: stageRows.map((s: any) => s.id), taskIds: stageRows.flatMap((s: any) => s.taskIds),
      raw: req
    };
    let defStage = stageRows.find((s: any) => s.rawState === 'current') ?? stageRows.find((s: any) => s.rawState === 'next') ?? stageRows[0];
    let defTask = defStage?.taskIds.map((id: string) => taskByIdTmp[id]).find((t: any) => t.rawStatus === 'active' || t.rawStatus === 'blocked' || t.rawStatus === 'ready') ?? defStage?.taskIds.map((id: string) => taskByIdTmp[id])[0] ?? null;
    need.defaultStageId = defStage?.id ?? null; need.defaultTaskId = defTask?.id ?? null;
    need.colorDay = basin?.day ?? '#D9482A'; need.colorNight = basin?.night ?? '#FF7A59'; need.basinIndex = Math.max(0, BASINS.findIndex((b: any) => b.id === need.basin));
    need._stageRows = stageRows; need._rawEv = allEv;
    needs.push(need);
  }
  // evidence/docs/agents per task using real IDs and refs
  const docSeen = new Map<string, any>();
  for (const need of needs) {
    for (const stage of need._stageRows) {
      for (const task of stage.taskIds.map((id: string) => taskByIdTmp[id])) {
        for (const evId of task.evidenceIds) {
          const ev = evById[evId]; if (!ev) continue;
          const strength = evidenceProvenance(ev);
          const rec = {
            id: ev.id, taskId: task.id, needId: need.id, stageIndex: task.stageIndex, kind: ev.source ? 'source' : 'evidence',
            label: ev.label, strength, observedAt: ev.observedAt ?? null, source: ev.source ?? null, version: ev.version ?? null,
            at: ev.observedAt ? Date.parse(ev.observedAt) : null, by: null, nodeId: ev.nodeId ?? null
          };
          evidence.push(rec); task.evidence.push(rec.id);
        }
        for (const docId of task.docIds) {
          const d = docsById[docId]; if (!d) continue;
          if (!docSeen.has(docId)) {
            const rec = { id: d.id, taskId: task.id, needId: need.id, stageIndex: task.stageIndex, title: d.title, type: d.kind, version: d.version, statusLabel: '版本 ' + d.version, updatedAt: d.updatedAt ? Date.parse(d.updatedAt) : null, links: d.links ?? [] };
            docs.push(rec); docSeen.set(docId, rec);
          }
          task.docs.push(docId);
        }
        for (const actId of task.agentActivityIds) {
          const a = activitiesById[actId]; if (!a) continue;
          const status = AGENT_STATUS[a.status] ?? 'unknown';
          const rec = { id: a.id, agentId: a.agentId, agentName: a.agentName, activity: a.activity, taskId: task.id, needId: need.id, stageIndex: task.stageIndex, status, rawStatus: a.status, statusLabel: ({ completed: '已完成', active: '进行中', queued: '排队', failed: '失败', unknown: '状态未知' } as Record<string,string>)[a.status] ?? '状态未知', progress: null, summary: a.summary, at: a.at ? Date.parse(a.at) : null };
          agentActs.push(rec); task.agents.push(rec.id);
        }
      }
    }
  }
  // Cross-object relations from real edges only.
  const links: any[] = [];
  const seenLinks = new Set<string>();
  const addLink = (source: string, target: string, kind: string, note: string, edgeIds: string[] = []) => {
    if (!source || !target || source === target) return;
    const key = [source, target].sort().join('|') + '|' + kind;
    if (seenLinks.has(key)) return; seenLinks.add(key);
    links.push({ id: 'l' + links.length, source, target, kind, note, edgeIds, sourceNeed: needs.find((n: any) => n.id === source), targetNeed: needs.find((n: any) => n.id === target) });
  };
  for (const edge of edges) {
    if (edge.kind === 'relatedTo') {
      const s = String(edge.from).startsWith('R-') ? edge.from : edge.to; const t = String(edge.from).startsWith('R-') ? edge.to : edge.from;
      addLink(s, t, 'informs', '正式关系 relatedTo · ' + (edge.label || '需求关联'), [edge.id]);
    }
    if (edge.kind === 'dependsOn') {
      const fromTask = taskByIdTmp[edge.from]; const toTask = taskByIdTmp[edge.to];
      if (fromTask && toTask && fromTask.needId !== toTask.needId) {
        addLink(toTask.needId, fromTask.needId, 'depends', `任务依赖 dependsOn · ${toTask.title} → ${fromTask.title}`, [edge.id]);
        const cd = { id: 'x' + edge.id, fromTaskId: toTask.id, toTaskId: fromTask.id, fromNeedId: toTask.needId, toNeedId: fromTask.needId, kind: 'depends', note: `dependsOn · ${toTask.title} → ${fromTask.title}` };
        toTask.crossDeps.push(cd); fromTask.crossDeps.push(cd);
      }
      if (fromTask && toTask) { /* real task deps used directly by note */ }
    }
  }
  // Shared real participants (person participatesIn / owns task in another requirement) produce explainable horizontal channels.
  const personNeeds = new Map<string, Set<string>>();
  for (const need of needs) {
    for (const edge of edges) if (edge.kind === 'participatesIn' && edge.to === need.id && edge.from.startsWith('P-')) {
      if (!personNeeds.has(edge.from)) personNeeds.set(edge.from, new Set()); personNeeds.get(edge.from)!.add(need.id);
    }
    for (const t of need.taskIds.map((id: string) => taskByIdTmp[id])) for (const pid of t.ownerIds) { if (!personNeeds.has(pid)) personNeeds.set(pid, new Set()); personNeeds.get(pid)!.add(need.id); }
  }
  for (const [pid, ns] of personNeeds) {
    const list = [...ns]; if (list.length < 2) continue;
    const person = peopleById[pid]; if (!person) continue;
    for (let i = 0; i < list.length && i < 3; i += 1) for (let j = i + 1; j < list.length && j < 4; j += 1) addLink(list[i], list[j], 'enables', `共同参与人 ${person.name}（${pid}） · 派生自真实 owns/participatesIn`, []);
  }
  // Cap neighbors to strong named channels per need (keeps 659-edge graph from becoming spaghetti); full graph remains via object search/focus.
  const neighbors: Record<string, any[]> = {}; for (const n of needs) neighbors[n.id] = [];
  const pushNeighbor = (fromId: string, toId: string, link: any) => { if (fromId === toId) return; if (!neighbors[fromId]) return; if (!neighbors[fromId].some((x: any) => x.needId === toId)) neighbors[fromId].push({ needId: toId, links: [] }); neighbors[fromId].find((x: any) => x.needId === toId).links.push(link); };
  for (const l of links) { pushNeighbor(l.source, l.target, l); pushNeighbor(l.target, l.source, l); }
  for (const n of needs) {
    neighbors[n.id].sort((a: any, b: any) => (b.links.some((l: any) => l.kind === 'depends') ? 3 : 0) + (b.links.some((l: any) => l.kind === 'informs') ? 2 : 0) - ((a.links.some((l: any) => l.kind === 'depends') ? 3 : 0) + (a.links.some((l: any) => l.kind === 'informs') ? 2 : 0)));
  }
  // macro layout by real system basin
  for (const b of BASINS) {
    const ns = needs.filter((n: any) => n.basin === b.id).sort((a: any, c: any) => (a.start + a.due) - (c.start + c.due));
    ns.forEach((n: any, i: number) => {
      const t = ns.length > 1 ? i / (ns.length - 1) : 0.5;
      n.lane = (t - 0.5) * 2; n.macroLat = b.center + (t - 0.5) * 0.26; n.phase = hash(n.id) % 628 / 100; n.freq = 2 * Math.PI / (42 + (hash(n.id) % 23));
    });
  }
  needs.sort((a: any, b: any) => a.macroLat - b.macroLat);
  const needById = Object.fromEntries(needs.map((n: any) => [n.id, n]));
  const stageById = Object.fromEntries(stages.map((s: any) => [s.id, s]));
  const taskById = Object.fromEntries(tasks.map((t: any) => [t.id, t]));
  const evidenceById = Object.fromEntries(evidence.map((e: any) => [e.id, e]));
  const docById = Object.fromEntries(docs.map((d: any) => [d.id, d]));
  const agentById = Object.fromEntries(agentActs.map((a: any) => [a.id, a]));
  for (const s of stages) s.need = needById[s.needId];
  for (const t of tasks) t.need = needById[t.needId];
  for (const n of needs) { delete n._stageRows; delete n._rawEv; }
  const data: any = { generatedAt: NOW, live: _live, needs, stages, tasks, evidence, docs, agentActs, evidenceById, docById, agentById, needById, stageById, taskById, links, crossDeps: tasks.flatMap((t: any) => t.crossDeps), neighbors, snapshot };
  data.summary = computeSummary(data);
  return data;
}
function buildEmptyData() { const data: any = { generatedAt: NOW, needs: [], stages: [], tasks: [], evidence: [], docs: [], agentActs: [], evidenceById: {}, docById: {}, agentById: {}, needById: {}, stageById: {}, taskById: {}, links: [], crossDeps: [], neighbors: {} }; data.summary = computeSummary(data); return data; }

export function computeSummary(data: any) {
  const needs = data.needs ?? []; const tasks = data.tasks ?? []; const evidence = data.evidence ?? []; const agentActs = data.agentActs ?? [];
  const active = needs.filter((n: any) => n.status === 'active'); const completed = needs.filter((n: any) => n.status === 'completed'); const paused: any[] = [];
  const evCount = { strong: 0, partial: 0, unknown: 0 }; for (const e of evidence) evCount[(e.strength as keyof typeof evCount)] = (evCount[(e.strength as keyof typeof evCount)] || 0) + 1;
  const taskCount: Record<string, number> = { done: 0, active: 0, blocked: 0, todo: 0, paused: 0 }; for (const t of tasks) taskCount[t.status] = (taskCount[t.status] || 0) + 1;
  // Derived objective observation only: earliest current-plan active due dates, NOT a risk/pressure score.
  const soon = active.filter((n: any) => n.due > NOW && n.due - NOW < 21 * DAY).length;
  const overdue = active.filter((n: any) => n.due < NOW).length;
  return { totals: { needs: needs.length, active: active.length, completed: completed.length, paused: 0, tasks: tasks.length, links: data.links?.length ?? 0, crossDeps: data.crossDeps?.length ?? 0, evidence: evidence.length, docs: data.docs?.length ?? 0, agentActs: agentActs.length, phases: data.stages?.length ?? 0 }, taskCount, evCount, soon, overdue, rescheduled: needs.filter((n: any) => n.rescheduled).map((n: any) => n.id), runningAgents: agentActs.filter((a: any) => a.status === 'running').length, snapshotVersion: data.snapshot?.version ?? null };
}
export function buildSearchIndex(data: any) {
  const idx: any[] = [];
  for (const n of data.needs) {
    idx.push({ type: 'need', id: n.id, title: n.title, sub: `${n.basinName} · ${STATUS_CN[n.status]} · 当前计划 ${fmtMD(n.due)}`, hay: `${n.title} ${n.id} ${n.basinName} ${n.sys} ${n.limitations.join(' ')}` });
    for (const s of data.stages.filter((s: any) => s.needId === n.id)) idx.push({ type: 'stage', id: s.id, needId: n.id, title: `${n.short} / ${s.name}`, sub: `阶段 · ${s.stateLabel} · 计划 ${s.plannedDate ?? 'Unknown'}`, hay: `${s.id} ${s.name} ${n.short} ${n.title} ${s.plannedDate ?? ''}` });
    for (const t of data.tasks.filter((t: any) => t.needId === n.id)) {
      const st = data.stageById[t.stageId]; const ev = t.evidence.map((id: string) => data.evidenceById[id]?.label || '').join(' '); const dc = t.docs.map((id: string) => data.docById[id]?.title || '').join(' ');
      const owners = t.ownerIds.map((id: string) => PEOPLE.find((p: any) => p.id === id)?.name || id).join('、') || '负责人 Unknown';
      idx.push({ type: 'task', id: t.id, needId: n.id, stageId: t.stageId, title: t.title, sub: `任务 · ${n.short} / ${st?.name ?? ''} · ${owners} · ${t.stateLabel}`, hay: `${t.title} ${t.id} ${n.short} ${st?.name ?? ''} ${ev} ${dc} ${owners}` });
      for (const id of t.evidence) { const e = data.evidenceById[id]; if (e) idx.push({ type: 'evidence', id: e.id, needId: n.id, taskId: t.id, title: e.label, sub: `证据 · ${STRENGTH_CN[e.strength]} · ${n.short}`, hay: `${e.id} ${e.label} 证据 ${n.short} ${e.source ?? ''} ${e.taskId}` }); }
      for (const id of t.docs) { const d = data.docById[id]; if (d) idx.push({ type: 'doc', id: d.id, needId: n.id, taskId: t.id, title: d.title, sub: `文档 · ${d.type} · ${d.statusLabel} · ${n.short}`, hay: `${d.id} ${d.title} 文档 ${n.short} ${d.type}` }); }
    }
  }
  for (const p of PEOPLE) idx.push({ type: 'person', id: p.id, title: p.name, sub: `人员 · ${p.title}${p.team ? ' · ' + p.team : ''}`, hay: `${p.name} ${p.id} ${p.title} ${p.team ?? ''} ${p.rawRole}` });
  for (const a of AGENTS) idx.push({ type: 'agent', id: a.id, title: a.name, sub: `Agent · ${a.id} · ${a.role}`, hay: `${a.name} ${a.id} ${a.role}` });
  for (const act of data.agentActs) idx.push({ type: 'agentActivity', id: act.id, needId: act.needId, taskId: act.taskId, title: act.activity + ' · ' + act.agentName, sub: `Agent 活动 · ${act.statusLabel} · ${fmtMD(act.at)}`, hay: `${act.id} ${act.agentName} ${act.activity} ${act.summary} ${act.statusLabel}` });
  return idx;
}
