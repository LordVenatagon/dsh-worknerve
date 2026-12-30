import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { CalendarDayFacet, ClaimFacet, CivilDate, ProjectedEntity, ProjectedWorkspaceSnapshot, RelationEdgePayload } from '@worknerve/contracts/kernel';
import { CopyChip, EpistemicPill, WorkModeGlyph, formatScheduleStateLabel, formatStatusLabel } from './primitives.tsx';
import { MS_PER_DAY, parseCivilDateMs } from './timeline-engine.ts';

/** Layer 4 Track B — Decision A2 Spatial Vertical Leaf Timeline (`横向按时间刻度，纵向按发生顺序`). */
export type VerticalLeafTimelineProps = Readonly<{
  entity: ProjectedEntity; snapshot: ProjectedWorkspaceSnapshot; onBack: () => void;
  onAckPain?: (entityId: string, painId: string) => void; onSelectRelated?: (entityId: string) => void;
  bottomSafePadding?: number; spatialBackDepth?: number; escapeDisabled?: boolean; exiting?: boolean;
}>;
type TimelineFacetKey = ClaimFacet | 'calendar.plan';
type EventTone = 'pass' | 'active' | 'blocked' | 'fail' | 'waiting' | 'note';
type TimelineEventItem = Readonly<{
  key: string; sortMs: number; plotMs: number; civilDate: CivilDate | null; timeText: string; dateOnly: boolean;
  unknownTime?: boolean; tone: EventTone; badge: string; shortPill: string; title: string; sourceLabel: string; note?: string; priority: number;
}>;
type StrandGroup = Readonly<{ items: readonly TimelineEventItem[]; pin: TimelineEventItem; pinX: number; inWindow: boolean; startX: number; width: number }>;

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;
const FACET_ORDER: readonly TimelineFacetKey[] = ['portal.lifecycle', 'calendar.plan', 'vcs.merge', 'ci.deploy.sit', 'ci.deploy.uat', 'ci.deploy.prod', 'human.note'];
const FACET_LABELS: Readonly<Record<TimelineFacetKey, string>> = {
  'portal.lifecycle': '门户状态', 'calendar.plan': '排期计划', 'vcs.merge': '代码合入',
  'ci.deploy.sit': '测试环境发布', 'ci.deploy.uat': '预发环境发布', 'ci.deploy.prod': '正式环境发布', 'human.note': '人工备注'
};
const FACET_SHORT: Readonly<Record<TimelineFacetKey, string>> = {
  'portal.lifecycle': '门户更新', 'calendar.plan': '排期计划', 'vcs.merge': '代码合入',
  'ci.deploy.sit': '测试/构建', 'ci.deploy.uat': '预发验证', 'ci.deploy.prod': '正式发布', 'human.note': '人工备注'
};
const ROLE_LABELS: Readonly<Record<string, string>> = {
  owner: '负责人', assignee: '经办人', reviewer: '评审人', 'release-manager': '发布经理',
  contributor: '参与人', maintainer: '维护者', author: '作者', reporter: '报告人', dev: '开发', qa: '测试', pm: '产品', ci: '构建'
};
const REL_LABELS: Readonly<Record<string, string>> = { implements: '实现', merges: '合入', deploys: '部署', blocks: '阻塞', 'depends-on': '依赖', 'anchors-release': '锚定发版' };
const REV_SRC_LABELS: Readonly<Record<string, string>> = { 'portal-audit': '门户变更记录', 'poll-inferred': '同步比对发现', 'human-confirmed': '人工确认' };
const HEALTH_LABELS: Readonly<Record<string, string>> = { fresh: '正常', expired: '凭据已过期', 'schema-drift': '字段结构变化', error: '同步异常', offline: '暂未连接' };
const FAIL_SET = new Set(['failed', 'failure', 'error', 'blocked', 'rejected', '构建失败', '已阻塞', '未通过']);
const PASS_SET = new Set(['released', 'done', 'completed', 'closed', 'success', 'passed', 'verified', 'finished', 'merged', 'code-merged', 'code_merged', '已完成', '已合入', '通过']);
const ACTIVE_SET = new Set(['developing', 'testing', 'verifying', 'in-progress', 'in_progress', 'active', 'running', 'reviewing', 'implementing', '进行中', '开发中', '测试中']);

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const dayOrdinal = (d: CivilDate | null): number => (d ? Math.floor((parseCivilDateMs(d) ?? 0) / MS_PER_DAY) : 0);
const formatMd = (d: CivilDate): string => d.slice(5).replace('-', '/');
const estimatePillW = (text: string): number => Math.ceil([...text].reduce((s, ch) => s + (ch.charCodeAt(0) > 127 ? 11.2 : 6.6), 0)) + 16;

function msToCivilDate(ms: number, tz: string): CivilDate {
  if (!Number.isFinite(ms) || ms <= 0) return '1970-01-01';
  try {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ms));
    const y = parts.find((p) => p.type === 'year')?.value, m = parts.find((p) => p.type === 'month')?.value, d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}` as CivilDate;
  } catch { /* fallback to UTC */ }
  return new Date(ms).toISOString().slice(0, 10) as CivilDate;
}
function msToClock(ms: number, tz: string): string {
  if (!Number.isFinite(ms) || ms <= 0) return '--:--';
  try { return new Intl.DateTimeFormat('zh-CN', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ms)); }
  catch { return new Date(ms).toISOString().slice(11, 16); }
}
/** Unified business-timezone wall-clock ms so horizontal left-to-right === vertical top-to-bottom. */
function toPlotMs(civil: CivilDate, clock: string, dateOnly: boolean): number {
  const base = parseCivilDateMs(civil) ?? 0;
  if (dateOnly) return base + (23 * 60 + 59) * 60_000;
  const [h, m] = clock.split(':').map(Number);
  return base + ((Number.isFinite(h) ? h : 12) * 60 + (Number.isFinite(m) ? m : 0)) * 60_000;
}
function humanizeSource(sourceId: string, kindMap: ReadonlyMap<string, string>): string {
  const k = (kindMap.get(sourceId) ?? sourceId).toLowerCase();
  if (k.includes('portal') || k.includes('jira') || k.includes('tapd') || k.includes('feishu') || k.includes('linear')) return '项目门户';
  if (k.includes('gitlab') || k.includes('github') || k.includes('git') || k.includes('vcs')) return '代码仓库';
  if (k.includes('ci') || k.includes('jenkins') || k.includes('pipeline') || k.includes('deploy')) return '构建流水线';
  if (k.includes('calendar') || k.includes('schedule')) return '工作日历';
  if (k.includes('human') || k.includes('manual') || k.includes('note')) return '人工记录';
  return k.includes('synthetic') || k.includes('demo') || k.includes('mock') ? '演练数据' : '外部数据源';
}
function resolveEventTone(facet: TimelineFacetKey | 'schedule', status: string): EventTone {
  if (facet === 'human.note') return 'note';
  if (facet === 'schedule') return 'blocked';
  const low = status.trim().toLowerCase();
  if (FAIL_SET.has(low)) return 'fail';
  if (PASS_SET.has(low) || facet === 'ci.deploy.prod') return 'pass';
  return ACTIVE_SET.has(low) || facet === 'vcs.merge' || facet === 'ci.deploy.sit' || facet === 'ci.deploy.uat' ? 'active' : 'waiting';
}
function formatPainSummary(raw: string): string {
  return raw
    .replace(/\(([a-z0-9._-]+):\s*([^)]+)\)/gi, (_, facet: string, st: string) => `（${FACET_LABELS[facet as TimelineFacetKey] ?? '交付环节'}：${formatStatusLabel(st)}）`)
    .replace(/\s*\[anchored=([^,\]]+),\s*fanout=(\d+)\]/gi, (_, _a: string, n: string) => `（波及 ${n} 项关联）`)
    .replace(/\(fail-closed drifted\)/gi, '（已保护性标记偏离）');
}
function formatPainEvidence(raw: string, kindMap: ReadonlyMap<string, string>): string {
  const s = raw.trim();
  if (!s) return '';
  if (s === 'van-gelder=ambiguous') return '依赖关系存在环路冲突，已保护性标记为偏离';
  if (!/(?:^|,\s*)(?:source|facet|status|plannedDate|currentPlanDate|releaseStatus|today|health)=/.test(s)) return s;
  const fanout = s.match(/\[anchored=([^,\]]+),\s*fanout=(\d+)\]/i), parts: string[] = [];
  for (const seg of s.replace(/\s*\[anchored=[^\]]+\]/gi, '').split(',').map((p) => p.trim()).filter(Boolean)) {
    const eq = seg.indexOf('=');
    if (eq <= 0) { parts.push(seg); continue; }
    const k = seg.slice(0, eq).trim(), v = seg.slice(eq + 1).trim();
    if (k === 'source') parts.push(`数据来源：${humanizeSource(v, kindMap)}`);
    else if (k === 'facet') parts.push(`环节：${FACET_LABELS[v as TimelineFacetKey] ?? '交付环节'}`);
    else if (k === 'status') parts.push(`状态：${formatStatusLabel(v)}`);
    else if (k === 'plannedDate') parts.push(`计划日期：${v}`);
    else if (k === 'releaseStatus') parts.push(v === 'freeze' ? '封网窗口' : v === 'release-window' ? '发布窗口' : '常规窗口');
    else if (k === 'currentPlanDate') parts.push(`当前排期：${v}`);
    else if (k === 'today') parts.push(`基准日：${v}`);
    else if (k === 'health') parts.push(`连接状态：${HEALTH_LABELS[v.toLowerCase()] ?? '需检查'}`);
  }
  if (fanout) parts.push(`影响 ${fanout[2]} 项关联`);
  return parts.length > 0 ? parts.join(' · ') : s;
}
/** 4f55310 rail.ts: Pool adjacent overlapping items around their mean, preserving order and bounds. */
function packHorizontal(items: readonly Readonly<{ id: string; x: number; width: number; priority?: number }>[], totalW: number, gap = 8, pad = 10): Map<string, number> {
  const placed = new Map<string, number>();
  let remaining = totalW - pad * 2 + gap, offset = pad;
  const eps = Number.EPSILON * totalW * Math.max(1, items.length);
  const visible = [...items].filter((i) => i.x >= 0 && i.x <= totalW && i.width > 0).sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0))
    .filter((i) => (i.width + gap > remaining + eps ? false : ((remaining = Math.max(0, remaining - (i.width + gap))), true))).sort((a, b) => a.x - b.x);
  const blocks: { start: number; count: number; mean: number }[] = [];
  const centers = visible.map((item, idx) => {
    const at = offset + item.width / 2; offset += item.width + gap;
    const cur = { start: idx, count: 1, mean: item.x - at };
    while (blocks.length && blocks[blocks.length - 1]!.mean > cur.mean) {
      const prev = blocks.pop()!; cur.start = prev.start;
      cur.mean = (prev.mean * prev.count + cur.mean * cur.count) / (prev.count + cur.count); cur.count += prev.count;
    }
    blocks.push(cur); return at;
  });
  for (const b of blocks) { const shift = clamp(b.mean, 0, remaining); for (let i = b.start; i < b.start + b.count; i++) placed.set(visible[i]!.id, centers[i]! + shift); }
  return placed;
}

export function VerticalLeafTimeline({
  entity, snapshot, onBack, onAckPain, onSelectRelated, bottomSafePadding = 96, spatialBackDepth = 1, escapeDisabled = false, exiting = false
}: VerticalLeafTimelineProps): React.JSX.Element {
  const sectionRef = useRef<HTMLElement | null>(null), paneRef = useRef<HTMLDivElement | null>(null);
  const [paneWidth, setPaneWidth] = useState(860), [selectedKey, setSelectedKey] = useState<string | null>(null);

  useEffect(() => { setSelectedKey(null); }, [entity.id]);
  useEffect(() => {
    const el = paneRef.current;
    if (!el) return;
    const sync = () => { const w = Math.round(el.clientWidth || el.getBoundingClientRect().width); if (w >= 160) setPaneWidth((p) => (Math.abs(p - w) < 2 ? p : w)); };
    sync();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(sync); ro.observe(el); return () => ro.disconnect();
  }, []);
  useEffect(() => {
    if (escapeDisabled) return;
    const win = sectionRef.current?.ownerDocument?.defaultView ?? window;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const el = e.target as HTMLElement | null, tag = el?.tagName?.toLowerCase();
      if (tag !== 'input' && tag !== 'textarea' && !el?.isContentEditable && e.key === 'Escape') { e.preventDefault(); onBack(); }
    };
    win.addEventListener('keydown', onKeyDown); return () => win.removeEventListener('keydown', onKeyDown);
  }, [escapeDisabled, onBack]);

  const tz = snapshot.businessTimeZone || 'Asia/Shanghai';
  const todayCivil = useMemo(() => msToCivilDate(snapshot.evalTimeMs || Date.now(), tz), [snapshot.evalTimeMs, tz]);
  const entityMap = useMemo(() => new Map(snapshot.entities.map((e) => [e.id, e])), [snapshot.entities]);
  const peopleMap = useMemo(() => new Map(snapshot.people.map((p) => [p.personId, p])), [snapshot.people]);
  const calendarMap = useMemo(() => new Map<CivilDate, CalendarDayFacet>(snapshot.calendarDays.map((d) => [d.civilDate, d])), [snapshot.calendarDays]);
  const sourceKindMap = useMemo(() => new Map(snapshot.sources.map((s) => [s.sourceId, s.kind])), [snapshot.sources]);

  const timelineEvents = useMemo<readonly TimelineEventItem[]>(() => {
    const items: TimelineEventItem[] = [];
    for (const facet of FACET_ORDER) {
      if (facet === 'calendar.plan') {
        const planDate = entity.currentPlanDate ?? entity.startDate;
        if (planDate) {
          const dayInfo = calendarMap.get(planDate), tag = dayInfo?.releaseStatus === 'freeze' ? ' · 封网窗口' : dayInfo?.workStatus === 'makeup-workday' ? ' · 调休补班' : '';
          const range = [entity.startDate ? `开始 ${entity.startDate}` : null, entity.currentPlanDate ? `计划 ${entity.currentPlanDate}` : null].filter(Boolean).join(' → ');
          const plotMs = toPlotMs(planDate, '23:59', true);
          items.push({ key: 'claim:calendar.plan', sortMs: plotMs, plotMs, civilDate: planDate, timeText: '计划', dateOnly: true, tone: dayInfo?.releaseStatus === 'freeze' ? 'blocked' : 'waiting', badge: FACET_LABELS['calendar.plan'], shortPill: FACET_SHORT['calendar.plan'], title: `${range}${tag}`, sourceLabel: humanizeSource(entity.sourceId, sourceKindMap), note: `排期状态：${formatScheduleStateLabel(entity.scheduleState)}`, priority: 1 });
        }
        continue;
      }
      const claim = entity.claims[facet];
      if (!claim) continue;
      const hasValidMs = Number.isFinite(claim.observedMs) && claim.observedMs > 0, tone = resolveEventTone(facet, claim.status);
      if (!hasValidMs) {
        items.push({ key: `claim:${facet}`, sortMs: Number.MAX_SAFE_INTEGER, plotMs: Number.MAX_SAFE_INTEGER, civilDate: null, timeText: '时间未知', dateOnly: true, unknownTime: true, tone, badge: FACET_LABELS[facet], shortPill: `${FACET_SHORT[facet]}·${formatStatusLabel(claim.status)}`, title: formatStatusLabel(claim.status), sourceLabel: humanizeSource(claim.sourceId, sourceKindMap), ...(claim.note ? { note: claim.note } : {}), priority: tone === 'fail' ? 5 : 2 });
        continue;
      }
      const civilDate = msToCivilDate(claim.observedMs, tz), timeText = msToClock(claim.observedMs, tz), plotMs = toPlotMs(civilDate, timeText, false);
      items.push({ key: `claim:${facet}`, sortMs: claim.observedMs, plotMs, civilDate, timeText, dateOnly: false, tone, badge: FACET_LABELS[facet], shortPill: `${FACET_SHORT[facet]}·${formatStatusLabel(claim.status)}`, title: formatStatusLabel(claim.status), sourceLabel: humanizeSource(claim.sourceId, sourceKindMap), ...(claim.note ? { note: claim.note } : {}), priority: tone === 'fail' ? 5 : facet.startsWith('ci.') ? 4 : facet === 'vcs.merge' ? 3 : 2 });
    }
    entity.scheduleRevisions.forEach((rev, i) => {
      const parsed = Date.parse(rev.revisedAt), dateOnly = !rev.revisedAt.includes('T') && !rev.revisedAt.includes(':'), fallbackDate = rev.toDate ?? rev.fromDate;
      if (!Number.isFinite(parsed) && !fallbackDate) {
        items.push({ key: `sched:${i}:${rev.revisedAt}`, sortMs: Number.MAX_SAFE_INTEGER, plotMs: Number.MAX_SAFE_INTEGER, civilDate: null, timeText: '时间未知', dateOnly: true, unknownTime: true, tone: 'blocked', badge: '排期调整', shortPill: '排期变更', title: `${rev.fromDate ?? '未排期'} → ${rev.toDate ?? '未排期'}`, sourceLabel: REV_SRC_LABELS[rev.source] ?? '排期记录', ...(rev.reason ? { note: rev.reason } : {}), priority: 4 });
        return;
      }
      const civilDate = Number.isFinite(parsed) ? msToCivilDate(parsed, tz) : fallbackDate!, isDateOnly = dateOnly || !Number.isFinite(parsed);
      const timeText = isDateOnly ? '计划' : msToClock(parsed, tz), plotMs = toPlotMs(civilDate, timeText, isDateOnly);
      items.push({ key: `sched:${i}:${rev.revisedAt}`, sortMs: Number.isFinite(parsed) ? parsed : plotMs, plotMs, civilDate, timeText, dateOnly: isDateOnly, tone: 'blocked', badge: '排期调整', shortPill: '排期变更', title: `${rev.fromDate ?? '未排期'} → ${rev.toDate ?? '未排期'}`, sourceLabel: REV_SRC_LABELS[rev.source] ?? '排期记录', ...(rev.reason ? { note: rev.reason } : {}), priority: 4 });
    });
    return items.sort((a, b) => a.plotMs - b.plotMs || a.key.localeCompare(b.key));
  }, [entity, calendarMap, sourceKindMap, tz]);

  const datedEvents = useMemo(() => timelineEvents.filter((e) => !e.unknownTime && e.civilDate !== null), [timelineEvents]);
  const activeKey = useMemo(() => (selectedKey && timelineEvents.some((e) => e.key === selectedKey) ? selectedKey : timelineEvents.find((e) => e.tone === 'fail')?.key ?? timelineEvents[timelineEvents.length - 1]?.key ?? null), [selectedKey, timelineEvents]);
  const relatedEdges = useMemo<readonly RelationEdgePayload[]>(() => snapshot.relations.filter((r) => r.fromId === entity.id || r.toId === entity.id), [snapshot.relations, entity.id]);
  const entityPains = useMemo(() => { const ids = new Set(entity.painIds); return snapshot.pains.filter((p) => p.entityId === entity.id || ids.has(p.painId)); }, [snapshot.pains, entity.id, entity.painIds]);

  const { dayCells, spanStartMs, totalSpanMs, spanTruncated, xPx } = useMemo(() => {
    const dates: number[] = [];
    for (const ev of datedEvents) { const d = parseCivilDateMs(ev.civilDate); if (d !== null) dates.push(d); }
    for (const d of [entity.startDate, entity.originalPlanDate, entity.currentPlanDate]) { const ms = parseCivilDateMs(d); if (ms !== null) dates.push(ms); }
    const todayMs = parseCivilDateMs(todayCivil) ?? Math.floor(Date.now() / MS_PER_DAY) * MS_PER_DAY;
    if (dates.length === 0) dates.push(todayMs);
    let minDay = Math.min(...dates) - MS_PER_DAY, maxDay = Math.max(...dates) + MS_PER_DAY, truncated = false;
    if (todayMs >= minDay - 2 * MS_PER_DAY && todayMs <= maxDay + 2 * MS_PER_DAY) { minDay = Math.min(minDay, todayMs - MS_PER_DAY); maxDay = Math.max(maxDay, todayMs + MS_PER_DAY); }
    let count = Math.round((maxDay - minDay) / MS_PER_DAY) + 1;
    if (count < 4) { const extra = 4 - count; minDay -= Math.floor(extra / 2) * MS_PER_DAY; maxDay += Math.ceil(extra / 2) * MS_PER_DAY; count = 4; }
    if (count > 45) { minDay = maxDay - 44 * MS_PER_DAY; count = 45; truncated = true; }
    const cells = Array.from({ length: count }, (_, i) => {
      const dayMs = minDay + i * MS_PER_DAY, civil = new Date(dayMs).toISOString().slice(0, 10) as CivilDate;
      return { civil, dayMs, dow: new Date(dayMs).getUTCDay(), facet: calendarMap.get(civil) };
    });
    const span = count * MS_PER_DAY;
    return { dayCells: cells, spanStartMs: minDay, totalSpanMs: span, spanTruncated: truncated, xPx: (ms: number) => clamp(((ms - minDay) / span) * paneWidth, 14, Math.max(14, paneWidth - 14)) };
  }, [datedEvents, entity.startDate, entity.originalPlanDate, entity.currentPlanDate, todayCivil, calendarMap, paneWidth]);

  const inWindowEvents = useMemo(() => datedEvents.filter((ev) => ev.plotMs >= spanStartMs && ev.plotMs <= spanStartMs + totalSpanMs), [datedEvents, spanStartMs, totalSpanMs]);
  const durationBar = useMemo(() => {
    const sMs = parseCivilDateMs(entity.startDate), eMs = parseCivilDateMs(entity.currentPlanDate);
    if (sMs === null || eMs === null) return null;
    const lo = Math.min(sMs, eMs), hi = Math.max(sMs, eMs) + MS_PER_DAY;
    const left = clamp(((lo - spanStartMs) / totalSpanMs) * paneWidth, 4, paneWidth - 12), right = clamp(((hi - spanStartMs) / totalSpanMs) * paneWidth, left + 16, paneWidth - 4);
    const activePains = entityPains.filter((p) => !p.presentationMuted);
    const tone = activePains.some((p) => p.severity === 'danger') ? 'var(--wn-pain-danger)' : (activePains.length > 0 || entity.epistemicState === 'drifted') ? 'var(--wn-pain-warning)' : 'var(--wn-accent)';
    return { left, width: Math.max(16, right - left), bg: `color-mix(in srgb, ${tone} 14%, var(--wn-bg-page))`, border: `color-mix(in srgb, ${tone} 36%, transparent)` };
  }, [entity.startDate, entity.currentPlanDate, entity.epistemicState, entityPains, spanStartMs, totalSpanMs, paneWidth]);

  const { trackPills, overflowEvents } = useMemo(() => {
    const cands = inWindowEvents.map((ev) => ({ ev, x: xPx(ev.plotMs), width: estimatePillW(ev.shortPill), priority: ev.key === activeKey ? 10 : ev.priority }));
    let packed = packHorizontal(cands.map((c) => ({ id: c.ev.key, x: c.x, width: c.width, priority: c.priority })), paneWidth, 6, 12);
    if (packed.size < cands.length && paneWidth > 120) packed = packHorizontal(cands.map((c) => ({ id: c.ev.key, x: c.x, width: c.width, priority: c.priority })), paneWidth - 44, 6, 12);
    return { trackPills: cands.filter((c) => packed.has(c.ev.key)).map((c) => ({ ...c, pillX: packed.get(c.ev.key)! })), overflowEvents: cands.filter((c) => !packed.has(c.ev.key)).map((c) => c.ev) };
  }, [inWindowEvents, xPx, activeKey, paneWidth]);

  const strands = useMemo<readonly StrandGroup[]>(() => {
    if (timelineEvents.length === 0) return [];
    const groups: TimelineEventItem[][] = [];
    for (const ev of timelineEvents) {
      if (!groups.length || groups[groups.length - 1]![0]!.civilDate !== ev.civilDate) groups.push([]);
      groups[groups.length - 1]!.push(ev);
    }
    const slots = Math.max(1, Math.floor((paneWidth - 24) / 260));
    while (groups.length > slots) {
      let bestGap = Infinity, pos = 1;
      for (let i = 1; i < groups.length; i++) {
        const a = groups[i - 1]!, b = groups[i]!, dist = Math.max(1, dayOrdinal(b[0]!.civilDate) - dayOrdinal(a[a.length - 1]!.civilDate)) * (a.length + b.length);
        if (dist < bestGap) { bestGap = dist; pos = i; }
      }
      groups[pos - 1]!.push(...groups.splice(pos, 1)[0]!);
    }
    const pad = paneWidth < 480 ? 8 : 16, gap = 10, colSlot = (paneWidth - 2 * pad + gap) / Math.max(1, groups.length);
    const colWidth = Math.max(160, Math.min(groups.length === 1 ? 520 : 356, colSlot - gap, paneWidth - 2 * pad));
    const pinned = groups.map((items, idx) => {
      const inWinItem = items.find((m) => m.key === activeKey && !m.unknownTime && m.plotMs >= spanStartMs) ?? items.find((m) => !m.unknownTime && m.plotMs >= spanStartMs && m.priority >= 4) ?? items.find((m) => !m.unknownTime && m.plotMs >= spanStartMs);
      const pin = inWinItem ?? items[0]!, inWindow = Boolean(inWinItem);
      return { id: `${idx}:${pin.key}`, items, pin, inWindow, pinX: inWindow ? xPx(pin.plotMs) : pad + idx * colSlot + colWidth / 2 };
    });
    const packed = colWidth + gap < colSlot ? packHorizontal(pinned.map((p) => ({ id: p.id, x: p.pinX, width: colWidth })), paneWidth, gap, pad) : null;
    return pinned.map((p, idx) => {
      const rawStart = packed && packed.size === pinned.length ? packed.get(p.id)! - colWidth / 2 : pad + idx * colSlot;
      return { items: p.items, pin: p.pin, pinX: p.pinX, inWindow: p.inWindow, startX: clamp(rawStart, pad, Math.max(pad, paneWidth - pad - colWidth)), width: colWidth };
    });
  }, [timelineEvents, paneWidth, activeKey, spanStartMs, xPx]);

  const safeBottom = Math.max(88, bottomSafePadding), labelStep = Math.max(1, Math.ceil((dayCells.length * 66) / Math.max(160, paneWidth)));
  const todayIdx = dayCells.findIndex((c) => c.civil === todayCivil), cellW = paneWidth / Math.max(1, dayCells.length);
  const displayStatusText = formatStatusLabel(entity.displayStatus), portalStatusText = formatStatusLabel(entity.portalStatus);

  return (
    <section ref={sectionRef} data-testid="wn-vertical-leaf-timeline" className={exiting ? 'wn-vleaf wn-vleaf-exit' : 'wn-vleaf wn-vleaf-enter'} aria-label={`纵向时间线：${entity.title}`}>
      <aside className="wn-vleaf-aside">
        <button type="button" data-testid="wn-vertical-back" className="wn-vleaf-back" onClick={onBack}>
          {spatialBackDepth > 1 ? '← 返回上一级' : '← 返回总览时间轴'}
        </button>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 7 }}>
            <span style={{ paddingTop: 2 }}><WorkModeGlyph mode={entity.workMode} size={15} /></span>
            <h2 style={{ margin: 0, fontSize: 15, fontWeight: 680, lineHeight: 1.35, color: 'var(--wn-text-primary)', overflowWrap: 'anywhere' }}>{entity.title}</h2>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <CopyChip value={entity.id} label={entity.id} title={`复制条目编号 ${entity.id}`} />
            <EpistemicPill state={entity.epistemicState} staleSource={entity.staleSource} />
          </div>
        </div>
        <dl className="wn-vleaf-meta">
          <dt>当前进度</dt><dd style={{ fontWeight: 600, color: 'var(--wn-accent)' }}>{displayStatusText}</dd>
          {portalStatusText !== displayStatusText ? (<><dt>门户状态</dt><dd style={{ fontWeight: 550 }}>{portalStatusText}</dd></>) : null}
          <dt>当前排期</dt><dd>{entity.currentPlanDate ?? formatScheduleStateLabel(entity.scheduleState)}</dd>
          {entity.originalPlanDate && entity.originalPlanDate !== entity.currentPlanDate ? (<><dt>原排期</dt><dd style={{ fontWeight: 600, color: 'var(--wn-pain-warning)' }}>{entity.originalPlanDate}</dd></>) : null}
          {entity.participants.length > 0 ? (<><dt>参与人</dt><dd style={{ color: 'var(--wn-text-body)' }}>{entity.participants.map((p) => `${peopleMap.get(p.personId)?.displayName ?? p.personId}(${ROLE_LABELS[p.role] ?? '参与人'})`).join('、')}</dd></>) : null}
        </dl>
        {entity.advancedByCodeOrCi ? (
          <div role="status" data-testid="wn-a4-callout" className="wn-vleaf-a4">
            <div style={{ fontWeight: 650, color: 'var(--wn-accent)', marginBottom: 3 }}>{entity.portalNotYetUpdatedNote ?? '由自动事实推进 · 门户尚未更新'}</div>
            <div style={{ color: 'var(--wn-text-body)', lineHeight: 1.45 }}>门户状态 <strong>{portalStatusText}</strong> · 当前进度 <strong>{displayStatusText}</strong></div>
          </div>
        ) : null}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ fontSize: 12, fontWeight: 650, color: 'var(--wn-text-secondary)' }}>风险提醒 ({entityPains.length})</div>
          {entityPains.map((pain) => {
            const isDanger = pain.severity === 'danger', evidence = formatPainEvidence(pain.evidence, sourceKindMap);
            return (
              <div key={pain.painId} data-pain-id={pain.painId} data-severity={pain.severity} className="wn-vleaf-pain" style={{ opacity: pain.presentationMuted ? 0.6 : 1 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6 }}>
                  <strong style={{ color: isDanger ? 'var(--wn-pain-danger)' : 'var(--wn-pain-warning)', lineHeight: 1.35 }}>{formatPainSummary(pain.summary)}</strong>
                  <button type="button" disabled={pain.presentationMuted || !onAckPain} onClick={() => onAckPain?.(entity.id, pain.painId)} style={{ flex: 'none', padding: '1px 6px', borderRadius: 5, fontSize: 10.5, cursor: pain.presentationMuted || !onAckPain ? 'default' : 'pointer', border: '1px solid var(--wn-border-strong)', background: 'var(--wn-bg-page)', color: 'var(--wn-text-body)' }}>
                    {pain.presentationMuted ? '已静音' : '忽略提示'}
                  </button>
                </div>
                {evidence ? <div style={{ color: 'var(--wn-text-body)', marginTop: 3, lineHeight: 1.4 }}>{evidence}</div> : null}
              </div>
            );
          })}
          {entityPains.length === 0 ? <div style={{ fontSize: 11.5, color: 'var(--wn-text-muted)' }}>当前无风险提醒</div> : null}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
          <div style={{ fontSize: 12, fontWeight: 650, color: 'var(--wn-text-secondary)' }}>上下游关联 ({relatedEdges.length})</div>
          {relatedEdges.map((edge) => {
            const isOut = edge.fromId === entity.id, peerId = isOut ? edge.toId : edge.fromId, peer = entityMap.get(peerId), relLabel = REL_LABELS[edge.relationKind] ?? '关联';
            const arrow = edge.relationKind === 'depends-on' ? (isOut ? '依赖 →' : '被依赖 ←') : edge.relationKind === 'blocks' ? (isOut ? '阻塞 →' : '被阻塞 ←') : (isOut ? `→ ${relLabel}` : `← ${relLabel}`);
            const canNav = Boolean(peer && onSelectRelated && peer.id !== entity.id);
            return (
              <div key={edge.edgeId} className="wn-vleaf-rel">
                <span style={{ color: 'var(--wn-text-muted)', fontSize: 11 }}>{arrow}</span>
                {canNav && peer ? (
                  <button type="button" className="wn-vleaf-rel-btn" onClick={() => onSelectRelated?.(peer.id)}>
                    <span style={{ color: 'var(--wn-accent)', fontWeight: 600, fontSize: 12 }}>{peer.title}</span>
                    <span style={{ fontSize: 10.5, color: 'var(--wn-text-secondary)' }}>{peer.id} · {formatStatusLabel(peer.displayStatus)}</span>
                  </button>
                ) : <CopyChip value={peerId} label={peer ? `${peer.id}（当前项）` : peerId} />}
              </div>
            );
          })}
          {relatedEdges.length === 0 ? <div style={{ fontSize: 11.5, color: 'var(--wn-text-muted)' }}>暂无上下游关联</div> : null}
        </div>
      </aside>

      <div className="wn-vleaf-main">
        <div ref={paneRef} className="wn-vleaf-scroll">
          <div data-testid="wn-vertical-ruler" className="wn-vleaf-ruler" aria-label="共享日历时间刻度">
            {dayCells.map((cell, idx) => {
              const isToday = cell.civil === todayCivil, isHoliday = cell.facet?.workStatus === 'statutory-holiday';
              const isMakeup = cell.facet?.workStatus === 'makeup-workday', isWeekend = cell.facet ? cell.facet.workStatus === 'weekend' : (cell.dow === 0 || cell.dow === 6);
              const kind = isHoliday ? 'holiday' : isMakeup ? 'makeup' : isWeekend ? 'weekend' : 'workday';
              const show = isToday || (idx % labelStep === 0 && !(todayIdx >= 0 && cellW < 68 && Math.abs(idx - todayIdx) === 1));
              return (
                <div key={cell.civil} className={`wn-vleaf-day${cell.facet?.releaseStatus === 'freeze' ? ' wn-freeze' : ''}`} data-kind={kind} data-today={isToday ? 'true' : undefined}>
                  {isToday ? <span style={{ padding: '1px 7px', borderRadius: 6, background: 'var(--wn-accent)', color: 'var(--wn-accent-on)', fontSize: 11, fontWeight: 650, whiteSpace: 'nowrap' }}>今天 {formatMd(cell.civil)}</span>
                    : show ? <strong style={{ fontSize: 11.5, fontWeight: cell.dow === 1 ? 650 : 550, color: isHoliday ? 'var(--wn-holiday-fg)' : isMakeup ? 'var(--wn-makeup-fg)' : 'var(--wn-text-primary)' }}>{formatMd(cell.civil)}</strong> : null}
                  {show ? <span style={{ fontSize: 10.5, color: isToday ? 'var(--wn-accent)' : 'inherit' }}>{isHoliday ? '休' : isMakeup ? '班' : cell.facet?.releaseStatus === 'freeze' ? '封网' : WEEKDAYS[cell.dow]}</span> : null}
                </div>
              );
            })}
          </div>
          {spanTruncated ? <div data-testid="wn-vertical-span-notice" className="wn-vleaf-notice">仅展示最近 45 天刻度，完整记录见下方纵轴</div> : null}
          <div data-testid="wn-vertical-track" className="wn-vleaf-track" aria-label="横向节点总览轨">
            <div className="wn-vleaf-rail" aria-hidden="true" />
            {durationBar ? <div aria-hidden="true" style={{ position: 'absolute', top: 49, left: durationBar.left, width: durationBar.width, height: 18, borderRadius: 5, background: durationBar.bg, border: `1px solid ${durationBar.border}`, pointerEvents: 'none' }} /> : null}
            <svg aria-hidden="true" width={paneWidth} height={86} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
              {trackPills.map((p) => <line key={`ld:${p.ev.key}`} x1={p.pillX} y1={32} x2={p.x} y2={51} stroke="var(--wn-border-strong)" strokeWidth="1" opacity="0.7" />)}
              {strands.map((st, idx) => {
                if (!st.inWindow) return null;
                const focused = st.items.some((m) => m.key === activeKey);
                return <line key={`stem:${idx}`} x1={st.pinX} y1={63} x2={st.pinX} y2={86} stroke={focused ? 'var(--wn-accent)' : 'var(--wn-text-muted)'} strokeWidth={focused ? 1.6 : 1.15} opacity={focused ? 0.92 : 0.48} />;
              })}
            </svg>
            {trackPills.map((p) => (
              <button key={`pill:${p.ev.key}`} type="button" className="wn-vleaf-pill" data-tone={p.ev.tone} aria-current={p.ev.key === activeKey ? 'step' : undefined} style={{ left: p.pillX }} onClick={() => setSelectedKey(p.ev.key)}>{p.ev.shortPill}</button>
            ))}
            {overflowEvents.length > 0 ? (
              <button type="button" data-testid="wn-vertical-track-overflow" className="wn-vleaf-pill" data-tone="waiting" title={`另有 ${overflowEvents.length} 条记录，点击切换查看`} style={{ left: Math.max(24, paneWidth - 22) }} onClick={() => setSelectedKey(overflowEvents[0]!.key)}>+{overflowEvents.length}</button>
            ) : null}
            {inWindowEvents.map((ev) => (
              <button key={`mark:${ev.key}`} type="button" className="wn-vleaf-diamond" data-tone={ev.tone} aria-label={`${ev.civilDate ?? '时间未知'} ${ev.timeText} ${ev.badge}：${ev.title}`} aria-current={ev.key === activeKey ? 'step' : undefined} style={{ left: xPx(ev.plotMs) }} onClick={() => setSelectedKey(ev.key)}><i /></button>
            ))}
          </div>
          <div data-testid="wn-vertical-strands" className="wn-journal" style={{ paddingBottom: safeBottom }}>
            {strands.length > 0 ? (
              <div className="wn-strands">
                {strands.map((st, strandIdx) => {
                  const hasFocus = st.items.some((m) => m.key === activeKey), dx = st.pinX - st.startX - 54, dateCtx = new Map<string, string>();
                  for (const d of new Set(st.items.map((m) => m.civilDate ?? 'unknown'))) {
                    const srcs = new Set(st.items.filter((m) => (m.civilDate ?? 'unknown') === d).map((m) => m.sourceLabel));
                    if (srcs.size === 1) dateCtx.set(d, [...srcs][0]!);
                  }
                  return (
                    <section key={st.items[0]!.key} className="wn-strand wn-strand-anim" data-has-focus={hasFocus ? 'yes' : undefined} style={{ width: st.width, marginLeft: st.startX, animationDelay: `${strandIdx * 45}ms` }}>
                      {st.inWindow ? <svg className="wn-drop" aria-hidden="true"><path className="wn-drop-anim" pathLength={1} strokeDasharray="1" d={`M ${dx} -44 C ${dx} -22 0 -22 0 1`} stroke="currentColor" fill="none" /></svg> : null}
                      {st.items.map((ev, idx) => {
                        const curKey = ev.civilDate ?? 'unknown', showDate = idx === 0 || (st.items[idx - 1]!.civilDate ?? 'unknown') !== curKey;
                        const dateHasFocus = st.items.some((m) => (m.civilDate ?? 'unknown') === curKey && m.key === activeKey), sharedSrc = dateCtx.get(curKey);
                        return (
                          <div key={ev.key} className="wn-moment">
                            {showDate ? <div className="wn-date-knot" data-own={dateHasFocus ? 'true' : undefined}><span className="wn-date-label">{ev.civilDate ? formatMd(ev.civilDate) : '未知'}</span>{sharedSrc ? <small>{sharedSrc}</small> : null}</div> : null}
                            <div className="wn-moment-content">
                              <time dateTime={ev.unknownTime ? undefined : ev.dateOnly ? (ev.civilDate ?? undefined) : new Date(ev.sortMs).toISOString()}>{ev.timeText}</time>
                              <button type="button" className="wn-reading-line" data-tone={ev.tone} aria-current={ev.key === activeKey ? 'step' : undefined} onClick={() => setSelectedKey(ev.key)}>
                                <i /><span><b>{ev.badge}</b><span className="wn-title">{ev.title}</span>{ev.note ? <small>{ev.note}</small> : !sharedSrc ? <small>{ev.sourceLabel}</small> : null}</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </section>
                  );
                })}
              </div>
            ) : <div style={{ padding: '24px 28px', fontSize: 13, color: 'var(--wn-text-muted)' }}>暂无已记录的时间演进节点</div>}
            <footer className="wn-vleaf-foot"><span>横向按时间刻度，纵向按发生顺序</span><span>{tz} · 共 {timelineEvents.length} 条记录</span></footer>
          </div>
        </div>
      </div>
    </section>
  );
}
