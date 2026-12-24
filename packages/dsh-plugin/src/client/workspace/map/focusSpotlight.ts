import { language, msg } from '../i18n/locale.ts';
import type { Spotlight } from '../domain/attention.ts';
import { changeId, changeLabel, keyOf, md, taskName, type Phase, type Snapshot, type Target, type Task, type View } from '../domain/data.ts';

type Signal = Snapshot['events'][number];

/** Focus is the phase being inspected, which can differ from the current phase.
 * Re-resolve all content against the latest authorized snapshot on every call. */
export function focusSpotlight(v: View, phase: Phase, task?: Task): Spotlight | undefined {
  const p = v.phases.get(phase.id);
  if (!p || p.requirementId !== phase.requirementId || !v.req.get(p.requirementId)?.phases.includes(p)) return;
  const req = p.requirementId;
  if (task && (task.phaseId !== p.id || task.requirementId !== req)) return;
  const now = Date.parse(v.snapshot.observedAt);
  const known = (at?: string): at is string => !!at && Date.parse(at) <= now;
  let best: Spotlight | undefined;
  let rank = -1, time = -Infinity;
  for (const t of p.tasks) {
    if ((task && t.id !== task.id) || t.phaseId !== p.id || t.requirementId !== req || v.tasks.get(t.id) !== t) continue;
    const work = taskName(t, p);
    // Prefer a scoped risk to routine records, then the most recent observation.
    // Break remaining ties by stable identity, independent of source array order.
    const offer = (priority: number, kind: Target['kind'], id: string, label: string, reason: string, at?: string) => {
      const stamp = at ? Date.parse(at) : -Infinity;
      if (priority < rank || (priority === rank && stamp < time)) return;
      if (priority === rank && stamp === time && best) {
        if (id > best.target.id || (id === best.target.id && t.id >= (best.task ?? ''))) return;
      }
      rank = priority;
      time = stamp;
      best = { target: { kind, id, req }, anchor: p.id, task: t.id, label, reason: '「' + work + '」' + reason };
    };
    const history = v.taskHistory.get(t.id) ?? [];
    const event = (e: Signal, priority: number, label: string) => {
      const info = [e.environment, e.version, e.source, e.targetId, v.time(e.at)].filter(Boolean).join(' · ');
      offer(priority, 'event', e.id, label, msg('的记录为“') + e.label + '”。' + info, e.at);
    };
    if (p.kind === 'verification') {
      // Only the latest scoped outcomes are relevant. A completed repair
      // is a work log entry, never a passing test or a new test item.
      const scopes = v.testScopes.get(t.id) ?? [];
      const mixed = v.testOutcome(t.id) === '结果不一致';
      if (mixed) {
        // A cross-build conclusion belongs to the test, never to an
        // isolated old failure. A genuinely ambiguous scope still wins.
        const failed = scopes.find(s => s.outcome === '未通过')!;
        const name = [failed.source, failed.targetId, failed.environment, failed.version].filter(Boolean).join(' / ');
        offer(9, 'task', t.id, msg('结果不一致'), msg('仍有未恢复的验证。') + name + msg(' 未通过，其他验证通过不能解除这一项。'), failed.runs[0].at);
      }
      for (const scope of scopes) {
        const run = scope.runs[0];
        if (scope.outcome === '结果待核') {
          const incomplete = !scope.environment || !scope.version;
          const info = [scope.environment, scope.version, scope.source, scope.targetId, v.time(run.at)].filter(Boolean).join(' · ');
          const why = scope.reason === 'disconnected' ? msg('的验证来源断连，无法确认当前结果。')
            : incomplete ? msg('的环境或版本缺失，无法确认是否为同一范围的复测。')
            : msg('在同一时刻有相互冲突的测试记录。');
          offer(10, 'task', t.id, msg('结果待核'), why + info, run.at);
        } else if (!mixed) {
          if (scope.outcome === '未通过') event(run, 9, msg('未通过记录'));
          else event(run, 5, msg('通过记录'));
        }
      }
    }
    if (t.state === 'blocked') {
      const block = history.slice().reverse().find(e => e.type === 'blocked');
      if (block) event(block, 8, msg('受阻原因'));
      else offer(8, 'task', t.id, msg('受阻任务'), msg('在') + p.title + msg('阶段仍受阻。'));
    }
    for (const e of history) {
      if (e.type === 'repair' && e === history.at(-1)) event(e, 7, msg('修复记录'));
      else if (e.type === 'checkpoint') event(e, 3, msg('工作进展'));
      else if (e.type === 'task-started') event(e, 1, msg('开始记录'));
    }
    for (const id of t.evidenceIds) {
      const e = v.evidence.get(id);
      if (!e || v.taskForEvidence(e)?.id !== t.id || !e.source || !known(e.observedAt)) continue;
      offer(t.state === 'done' && p.kind !== 'verification' ? 8 : 6, 'evidence', id, msg('任务证据'), msg('的证据来自 ') + e.source + msg('，观察于 ') + v.time(e.observedAt) + '。', e.observedAt);
    }
    const sources = [t];
    if (p.kind === 'implementation') {
      for (const id of v.prerequisites.get(t.id) ?? []) {
        const prior = v.tasks.get(id);
        if (!prior || prior.requirementId !== req || prior.state !== 'done') continue;
        const design = v.phases.get(prior.phaseId);
        if (design?.kind === 'design' && design.requirementId === req && design.tasks.includes(prior)) sources.push(prior);
      }
    }
    for (const source of sources) {
      for (const id of source.relatedDocumentIds) {
        const d = v.documents.get(id);
        if (!d?.text?.trim() || !known(d.updatedAt)) continue;
        if (!d.links.includes(source.id) && !d.links.includes(req) && !d.links.includes(source.phaseId)) continue;
        const design = d.kind === 'design' && (p.kind === 'implementation' || p.kind === 'design');
        const report = d.kind === 'report' && ['verification', 'release', 'operations'].includes(p.kind);
        const brief = d.kind === 'brief' && ['discovery', 'design'].includes(p.kind);
        if (!(design || report || brief) || (source !== t && !design)) continue;
        const via = source === t ? msg('直接关联') : msg('依赖的「') + source.title + msg('」关联');
        const label = design ? msg('设计文档') : report ? msg('相关资料') : msg('需求说明');
        offer(design && source === t ? 8 : report ? 5 : 7, 'document', id, label,
          via + '《' + d.title + '》' + d.version + msg('，更新于 ') + v.time(d.updatedAt) + '。', d.updatedAt);
      }
    }
  }
  return best;
}

export interface AtHandItem {
  key: string;
  target: Target;
  title: string;
  tag: string;
  detail: string;
  reason: string;
  rank: number;
  /** Up to three short anchors that occur verbatim in the document body. */
  clauses?: string[];
  /** One or two readable lines (<= 110 chars) from the document body, shown on the canvas card. */
  excerpt?: string;
}

const clauseMax = 12;
const excerptMax = 110;

/** A clean, whitespace-normalized gist of a document body: markdown markers are
 * stripped, the leading document title (already the card title) is skipped when
 * real content follows, and the result never exceeds `excerptMax` characters. */
export function extractDocExcerpt(text: string): string {
  if (!text) return '';
  const lines = text.split(/\r?\n/).slice(0, 80).map(raw => raw.trim()).filter(Boolean);
  const clean = (line: string) => line.replace(/^#{1,6}\s*/, '').replace(/^[>\-*\u2022\s]+/, '')
    .replace(/[*_`~]+/g, '').replace(/\s+/g, ' ').trim();
  const body = lines.length > 1 && /^#\s/.test(lines[0]!) ? lines.slice(1) : lines;
  const joined = body.map(clean).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  if (joined.length <= excerptMax) return joined;
  return joined.slice(0, excerptMax - 1).trimEnd() + '\u2026';
}

/** Up to three short, high-signal clause anchors from a document body.
 * Pure and deterministic. Every returned string occurs verbatim in `text`
 * and is at most 12 characters, so it is both a readable chip label and a
 * search term that always lands on a real match in the reader. */
export function extractDocClauses(text: string): string[] {
  if (!text) return [];
  const tidy = (raw: string) => raw.replace(/[*_`~]+/g, '').replace(/^[\s>\-\u2013\u2014\u00b7\u2022]+/, '')
    .replace(/[\s\uff1a:\u3002\uff0c,\uff1b;\u3001.!?\uff01\uff1f\uff09)]+$/, '').trim();
  // Whole phrase when short enough, else its leading words before a natural break.
  const short = (raw: string) => {
    const whole = tidy(raw);
    if (whole.length <= clauseMax) return whole;
    const lead = tidy(whole.split(/[\uff1a:\s\u3000\uff0c,\u2014\uff08(]/)[0] ?? '');
    return lead.length <= clauseMax ? lead : '';
  };
  const tiers: string[][] = [[], [], [], []];
  const keep = (tier: number, clause: string) => {
    if (clause.length < 2 || clause.length > clauseMax || !/\p{L}/u.test(clause) || !text.includes(clause)) return;
    tiers[tier]!.push(clause);
  };
  let seen = false;
  for (const raw of text.split(/\r?\n/).slice(0, 240)) {
    const line = raw.trim();
    if (!line) continue;
    const first = !seen;
    seen = true;
    const heading = /^#{1,6}\s+(.+)$/.exec(line);
    if (heading) {
      // The document title is already the card title.
      if (!(first && line.startsWith('# '))) keep(0, short(heading[1]!));
      continue;
    }
    const numbered = /^(?:\(?\d{1,2}[.\u3001)\uff09]|[\u4e00\u4e8c\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d\u5341]{1,3}[\u3001.\uff0e]|\u7b2c[\u4e00\u4e8c\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d\u5341\d]{1,3}[\u6761\u7ae0\u8282\u9879])\s*(.+)$/.exec(line);
    if (numbered) {
      keep(1, short(numbered[1]!));
      continue;
    }
    const prefix = /^[-*\u2022\s]*([^\uff1a:\n\uff0c,\u3002]{2,10})[\uff1a:]/.exec(line);
    if (prefix) keep(2, tidy(prefix[1]!));
  }
  for (const m of text.matchAll(/[\u201c\u300c]([^\u201d\u300d\n]{2,12})[\u201d\u300d]/g)) keep(3, tidy(m[1]!));
  if (!tiers.some(tier => tier.length)) {
    // A short brief without headings, numbering, prefixes or quotes: fall back to
    // one concise verbatim clause (4-10 chars) from each of the first sentences.
    for (const raw of text.split(/\r?\n/).slice(0, 240)) {
      const line = raw.trim();
      if (!line || /^#{1,6}\s/.test(line)) continue;
      for (const sentence of line.split(/[\u3002\uff01\uff1f!?]/)) {
        const segment = sentence.split(/[\uff0c,\uff1b;\u3001\uff1a:]/).map(tidy)
          .find(s => s.length >= 4 && s.length <= 10);
        if (segment) keep(3, segment);
      }
      if (tiers[3]!.length >= 2) break;
    }
  }
  return [...new Set(tiers.flat())].slice(0, 3);
}

/** Role- and stage-grounded materials right at the user's fingertips while
 * working on a task: breaks the single-doc guess so a developer in
 * implementation can reach both design specs and the requirement brief,
 * plus recent schedule shifts, in one click without hunting. */
export function atHandContext(v: View, phase: Phase, task: Task): AtHandItem[] {
  const p = v.phases.get(phase.id);
  const row = p && v.byId.get(p.requirementId);
  if (!p || !row || !row.r.phases.includes(p)) return [];
  const req = p.requirementId;
  const t = v.tasks.get(task.id);
  if (!t || t.phaseId !== p.id || t.requirementId !== req) return [];
  const now = Date.parse(v.snapshot.observedAt);
  const known = (at?: string): at is string => !!at && Date.parse(at) <= now;
  const en = language() === 'en';
  const items = new Map<string, AtHandItem>();
  const put = (item: AtHandItem) => {
    const prev = items.get(item.key);
    if (!prev || item.rank > prev.rank) items.set(item.key, item);
  };
  const isSuperseded = (docId: string, pool: readonly string[]) =>
    v.edges(docId).some(e => e.kind === 'supersedes' && e.to === docId && pool.includes(e.from)
      && known(v.documents.get(e.from)?.updatedAt) && !!v.documents.get(e.from)?.text?.trim());

  // Role-first priority weights by current stage kind.
  const docRank = (kind: string, direct: boolean): number => {
    if (p.kind === 'implementation') return kind === 'design' ? (direct ? 10 : 9) : kind === 'brief' ? 8 : kind === 'report' ? 5 : 4;
    if (p.kind === 'verification') return kind === 'report' ? 9 : kind === 'design' ? 8 : kind === 'brief' ? 7 : 5;
    if (p.kind === 'release') return kind === 'report' ? 10 : kind === 'design' ? 8 : kind === 'brief' ? 7 : 5;
    return kind === 'brief' ? 10 : kind === 'design' ? 8 : 5;
  };
  const docTag = (kind: string, via?: string): string => {
    if (kind === 'brief') return en ? 'Req brief' : '需求口径';
    if (kind === 'design') return via ? (en ? 'Upstream design' : '上游设计') : (en ? 'Design spec' : '设计规范');
    if (kind === 'report') return en ? 'Verification' : '验证报告';
    return en ? 'Deliverable' : '交付物';
  };

  // 1. Documents on the task itself, its direct prerequisites, and the owning requirement.
  const reqDocs = row.docs;
  const directDocs = new Set(t.relatedDocumentIds);
  const upstreamDocs = new Map<string, Task>();
  for (const id of v.prerequisites.get(t.id) ?? []) {
    const prior = v.tasks.get(id);
    if (!prior) continue;
    for (const docId of prior.relatedDocumentIds) {
      if (!upstreamDocs.has(docId)) upstreamDocs.set(docId, prior);
    }
  }
  const candidateDocIds = [...new Set([...t.relatedDocumentIds, ...upstreamDocs.keys(), ...reqDocs])];
  for (const id of candidateDocIds) {
    const d = v.documents.get(id);
    if (!d?.text?.trim() || !known(d.updatedAt)) continue;
    if (isSuperseded(id, candidateDocIds)) continue;
    const direct = directDocs.has(id);
    const via = upstreamDocs.get(id);
    // Keep directly linked docs, upstream prerequisite docs, and requirement briefs/designs/reports.
    if (!direct && !via && d.kind !== 'brief' && d.kind !== 'design' && d.kind !== 'report') continue;
    const origin = v.documentOrigin(id, req) ?? (via ? v.documentOrigin(id, via.requirementId) : undefined);
    if (!origin) continue;
    const target: Target = { kind: 'document', id, req: origin, ...(origin !== req ? { recommendedFrom: req } : {}) };
    const reason = direct
      ? (en ? `Linked directly to ${taskName(t, p)}.` : `与当前任务「${taskName(t, p)}」直接关联。`)
      : via
        ? (en ? `From upstream prerequisite "${via.title}".` : `来自前置任务「${via.title}」。`)
        : (en ? `Requirement reference for ${row.r.id}.` : `所属需求 ${row.r.id} 的权威参考文档。`);
    const clauses = extractDocClauses(d.text);
    const excerpt = extractDocExcerpt(d.text);
    const prefix = row.r.title + ' · ';
    const shortTitle = d.title.startsWith(prefix) ? d.title.slice(prefix.length) : d.title;
    put({
      key: keyOf(target),
      target,
      title: shortTitle,
      tag: docTag(d.kind, via?.title),
      detail: d.version,
      reason,
      rank: docRank(d.kind, direct),
      ...(clauses.length ? { clauses } : {}),
      ...(excerpt ? { excerpt } : {})
    });
  }

  // 2. Latest schedule shift on the requirement so developers/QA never miss commitment drift.
  const latestChange = row.r.changes.at(-1);
  if (latestChange) {
    const cid = changeId(row.r, row.r.changes.length - 1);
    const target: Target = { kind: 'change', id: cid, req };
    const shift = changeLabel(latestChange.prior, latestChange.next);
    put({
      key: keyOf(target),
      target,
      title: `${md(latestChange.prior)} → ${md(latestChange.next)}`,
      tag: en ? 'Schedule shift' : '最近改期',
      detail: shift,
      reason: en
        ? `Commitment moved (${shift}). Click to inspect basis.`
        : `当前需求交付日曾调整（${shift}），点击核对改期依据。`,
      rank: p.kind === 'release' ? 9 : 6
    });
  }

  return [...items.values()]
    .sort((a, b) => b.rank - a.rank || a.key.localeCompare(b.key))
    .slice(0, 4);
}
