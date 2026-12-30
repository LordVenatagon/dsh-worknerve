import React, { useEffect, useMemo } from 'react';
import type { ClaimFacet, ProjectedEntity, ProjectedWorkspaceSnapshot, RelationEdgePayload } from '@worknerve/contracts/kernel';
import { CopyChip, EpistemicPill, WorkModeGlyph, formatScheduleStateLabel, formatStatusLabel } from './primitives.tsx';

/**
 * Layer 4 Track B — Decision A2 Full-Screen Vertical Leaf Timeline.
 * Focused vertical reading view with Escape/button back, Decision A4 callout, claims, revisions, M:N relations & pains.
 */

export type VerticalLeafTimelineProps = Readonly<{
  entity: ProjectedEntity;
  snapshot: ProjectedWorkspaceSnapshot;
  onBack: () => void;
  onAckPain?: (entityId: string, painId: string) => void;
  onSelectRelated?: (entityId: string) => void;
  bottomSafePadding?: number;
  spatialBackDepth?: number;
  escapeDisabled?: boolean;
}>;

type TimelineFacetKey = ClaimFacet | 'calendar.plan';

const FACET_ORDER: readonly TimelineFacetKey[] = Object.freeze([
  'portal.lifecycle', 'calendar.plan', 'vcs.merge', 'ci.deploy.sit', 'ci.deploy.uat', 'ci.deploy.prod', 'human.note'
]);

const FACET_LABELS: Readonly<Record<TimelineFacetKey, string>> = Object.freeze({
  'portal.lifecycle': '门户生命周期',
  'calendar.plan': '日历排期计划',
  'vcs.merge': '代码合并 (VCS)',
  'ci.deploy.sit': 'CI 部署 · SIT',
  'ci.deploy.uat': 'CI 部署 · UAT',
  'ci.deploy.prod': 'CI 部署 · PROD',
  'human.note': '人工注记'
});

const ROLE_LABELS: Readonly<Record<string, string>> = Object.freeze({
  owner: '负责人', assignee: '经办人', reviewer: '评审人', 'release-manager': '发布经理',
  contributor: '参与人', maintainer: '维护者', author: '作者', reporter: '报告人', dev: '开发', qa: '测试', pm: '产品', ci: '构建'
});
const RELATION_KIND_LABELS: Readonly<Record<string, string>> = Object.freeze({
  implements: '实现', merges: '合入', deploys: '部署', blocks: '阻塞', 'depends-on': '依赖', 'anchors-release': '锚定发版'
});

type TimelineEventItem = Readonly<{
  key: string; sortMs: number; timeLabel: string; category: 'claim' | 'schedule';
  badge: string; title: string; meta: string; note?: string;
}>;

function formatUtc(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  try { return new Date(ms).toISOString().replace('T', ' ').slice(0, 16) + ' UTC'; }
  catch { return String(ms); }
}

export function VerticalLeafTimeline({
  entity, snapshot, onBack, onAckPain, onSelectRelated, bottomSafePadding = 108, spatialBackDepth = 1, escapeDisabled = false
}: VerticalLeafTimelineProps): React.JSX.Element {
  useEffect(() => {
    if (escapeDisabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag !== 'input' && tag !== 'textarea' && e.key === 'Escape') { e.preventDefault(); onBack(); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [escapeDisabled, onBack]);

  const entityMap = useMemo(() => new Map(snapshot.entities.map((i) => [i.id, i])), [snapshot.entities]);
  const peopleMap = useMemo(() => new Map(snapshot.people.map((p) => [p.personId, p])), [snapshot.people]);
  const calendarMap = useMemo(() => new Map(snapshot.calendarDays.map((d) => [d.civilDate, d])), [snapshot.calendarDays]);

  const timelineEvents = useMemo<readonly TimelineEventItem[]>(() => {
    const items: TimelineEventItem[] = [];
    for (const facet of FACET_ORDER) {
      if (facet === 'calendar.plan') {
        if (entity.startDate || entity.currentPlanDate) {
          const planDay = entity.currentPlanDate ? calendarMap.get(entity.currentPlanDate) : undefined;
          const tag = planDay?.releaseStatus === 'freeze' ? ' · 封网窗口' : planDay?.workStatus === 'makeup-workday' ? ' · 调休补班' : '';
          const range = [entity.startDate ? `开始 ${entity.startDate}` : null, entity.currentPlanDate ? `计划 ${entity.currentPlanDate}` : null].filter(Boolean).join(' → ');
          const dateStr = entity.currentPlanDate ?? entity.startDate ?? '';
          const sortMs = dateStr ? (Date.parse(`${dateStr}T00:00:00Z`) || 0) : 0;
          items.push({
            key: 'claim:calendar.plan', sortMs, timeLabel: dateStr || '未排期', category: 'claim',
            badge: FACET_LABELS['calendar.plan'], title: `${range}${tag}`,
            meta: `排期态: ${formatScheduleStateLabel(entity.scheduleState)} · 来源: ${entity.sourceId}`
          });
        }
        continue;
      }
      const claim = entity.claims[facet];
      if (!claim) continue;
      items.push({
        key: `claim:${facet}`, sortMs: claim.observedMs, timeLabel: formatUtc(claim.observedMs), category: 'claim',
        badge: FACET_LABELS[facet], title: formatStatusLabel(claim.status), meta: `来源: ${claim.sourceId}`,
        ...(claim.note ? { note: claim.note } : {})
      });
    }
    entity.scheduleRevisions.forEach((rev, i) => {
      const sortMs = Date.parse(rev.revisedAt);
      items.push({
        key: `sched:${i}:${rev.revisedAt}`, sortMs: Number.isFinite(sortMs) ? sortMs : 0, timeLabel: rev.revisedAt,
        category: 'schedule', badge: '排期变更',
        title: `${rev.fromDate ?? '未排期'} → ${rev.toDate ?? '未排期'}`,
        meta: `依据: ${rev.source}`, ...(rev.reason ? { note: rev.reason } : {})
      });
    });
    return items.sort((a, b) => a.sortMs - b.sortMs);
  }, [entity, calendarMap]);

  const relatedEdges = useMemo<readonly RelationEdgePayload[]>(
    () => snapshot.relations.filter((r) => r.fromId === entity.id || r.toId === entity.id),
    [snapshot.relations, entity.id]
  );

  const entityPains = useMemo(() => {
    const idSet = new Set(entity.painIds);
    return snapshot.pains.filter((p) => p.entityId === entity.id || idSet.has(p.painId));
  }, [snapshot.pains, entity.id, entity.painIds]);

  const safeBottom = Math.max(96, bottomSafePadding);

  return (
    <section
      data-testid="wn-vertical-leaf-timeline"
      aria-label={`纵向时间线：${entity.title}`}
      style={{
        display: 'flex', flexDirection: 'column', height: '100%', width: '100%', overflow: 'hidden',
        background: 'var(--wn-bg-canvas, #f8fafb)', color: 'var(--wn-text-primary, #111827)', userSelect: 'text'
      }}
    >
      <header
        style={{
          display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '10px 18px',
          borderBottom: '1px solid var(--wn-border-hairline, #eaf0f5)', background: 'var(--wn-bg-page, #ffffff)'
        }}
      >
        <button
          type="button"
          data-testid="wn-vertical-back"
          onClick={onBack}
          style={{
            padding: '5px 12px', borderRadius: 8, fontSize: 12.5, fontWeight: 600, cursor: 'pointer',
            border: '1px solid var(--wn-accent-line, #a7d9cf)', background: 'var(--wn-accent-soft, #e7f5f2)',
            color: 'var(--wn-accent, #0b7a6b)'
          }}
        >
          {spatialBackDepth > 1 ? '← 返回上一级' : '← 返回总览时间轴'}
        </button>
        <WorkModeGlyph mode={entity.workMode} size={16} />
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 650, flex: 1, minWidth: 180, color: 'var(--wn-text-primary, #111827)' }}>{entity.title}</h2>
        <CopyChip value={entity.id} label={entity.id} title={`复制条目编号 ${entity.id}`} />
        <EpistemicPill state={entity.epistemicState} staleSource={entity.staleSource} />
      </header>

      <div style={{ flex: 1, overflowY: 'auto', padding: `18px 22px ${safeBottom}px` }}>
        {entity.advancedByCodeOrCi ? (
          <div
            role="status"
            data-testid="wn-a4-callout"
            style={{
              marginBottom: 16, padding: '11px 15px', borderRadius: 10,
              border: '1px solid var(--wn-accent-line, #a7d9cf)', borderLeft: '3px solid var(--wn-accent, #0b7a6b)',
              background: 'var(--wn-accent-soft, #e7f5f2)'
            }}
          >
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--wn-accent, #0b7a6b)', marginBottom: 4 }}>
              {entity.portalNotYetUpdatedNote ?? '由代码/构建事实推进 · 门户尚未更新'}
            </div>
            <div style={{ fontSize: 12, color: 'var(--wn-text-body, #334155)', display: 'flex', gap: 14, flexWrap: 'wrap' }}>
              <span>权威门户状态：<strong>{formatStatusLabel(entity.portalStatus)}</strong></span>
              <span>当前展示进度：<strong>{formatStatusLabel(entity.displayStatus)}</strong></span>
              <span>（底层权威门户事实原样保留，未篡改）</span>
            </div>
          </div>
        ) : null}

        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 18, fontSize: 12.5, color: 'var(--wn-text-secondary, #526072)' }}>
          <span>门户状态：<strong style={{ color: 'var(--wn-text-primary, #111827)' }}>{formatStatusLabel(entity.portalStatus)}</strong></span>
          <span>展示进度：<strong style={{ color: 'var(--wn-accent, #0b7a6b)' }}>{formatStatusLabel(entity.displayStatus)}</strong></span>
          <span>当前排期：<strong style={{ color: 'var(--wn-text-primary, #111827)' }}>{entity.currentPlanDate ?? formatScheduleStateLabel(entity.scheduleState)}</strong></span>
          {entity.originalPlanDate && entity.originalPlanDate !== entity.currentPlanDate ? (
            <span>原排期：<strong style={{ color: 'var(--wn-pain-warning, #a14807)' }}>{entity.originalPlanDate}</strong></span>
          ) : null}
          {entity.participants.length > 0 ? (
            <span>参与人：{entity.participants.map((p) => `${peopleMap.get(p.personId)?.displayName ?? p.personId}(${ROLE_LABELS[p.role] ?? p.role})`).join('、')}</span>
          ) : null}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.5fr) minmax(240px, 1fr)', gap: 18 }}>
          <div>
            <h3 style={{ margin: '0 0 10px', fontSize: 13.5, fontWeight: 600, color: 'var(--wn-text-primary, #111827)' }}>纵向事实与排期演进</h3>
            <ol style={{ listStyle: 'none', margin: 0, padding: '0 0 0 14px', borderLeft: '2px solid var(--wn-border-strong, #dde4ec)' }}>
              {timelineEvents.map((ev) => (
                <li key={ev.key} style={{ marginBottom: 10, padding: '10px 13px', borderRadius: 10, background: 'var(--wn-bg-page, #ffffff)', border: '1px solid var(--wn-border-hairline, #eaf0f5)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                    <span style={{ fontSize: 11.5, fontWeight: 600, color: ev.category === 'schedule' ? 'var(--wn-pain-warning, #a14807)' : 'var(--wn-accent, #0b7a6b)' }}>
                      {ev.badge}
                    </span>
                    <span style={{ fontSize: 11, color: 'var(--wn-text-muted, #94a3b8)' }}>{ev.timeLabel}</span>
                  </div>
                  <div style={{ fontSize: 13.5, fontWeight: 550, color: 'var(--wn-text-primary, #111827)' }}>{ev.title}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--wn-text-muted, #94a3b8)', marginTop: 2 }}>{ev.meta}</div>
                  {ev.note ? <div style={{ fontSize: 12, marginTop: 5, color: 'var(--wn-text-body, #334155)' }}>{ev.note}</div> : null}
                </li>
              ))}
              {timelineEvents.length === 0 ? <li style={{ fontSize: 12.5, color: 'var(--wn-text-muted, #94a3b8)' }}>暂无已记录的多源事实</li> : null}
            </ol>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div>
              <h3 style={{ margin: '0 0 8px', fontSize: 13.5, fontWeight: 600, color: 'var(--wn-text-primary, #111827)' }}>活动风险与痛觉 ({entityPains.length})</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {entityPains.map((pain) => (
                  <div
                    key={pain.painId}
                    data-pain-id={pain.painId}
                    style={{
                      padding: '10px 12px', borderRadius: 10, opacity: pain.presentationMuted ? 0.65 : 1,
                      border: '1px solid var(--wn-border-hairline, #eaf0f5)',
                      borderLeft: `3px solid ${pain.severity === 'danger' ? 'var(--wn-pain-danger, #c0392b)' : 'var(--wn-pain-warning, #a14807)'}`,
                      background: pain.severity === 'danger' ? 'var(--wn-pain-danger-bg, #fdeceb)' : 'var(--wn-pain-warning-bg, #fef3e2)'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                      <strong style={{ fontSize: 12.5, color: pain.severity === 'danger' ? 'var(--wn-pain-danger, #c0392b)' : 'var(--wn-pain-warning, #a14807)' }}>{pain.summary}</strong>
                      <button
                        type="button"
                        disabled={pain.presentationMuted || !onAckPain}
                        onClick={() => onAckPain?.(entity.id, pain.painId)}
                        style={{
                          padding: '2px 8px', borderRadius: 6, fontSize: 11, cursor: pain.presentationMuted || !onAckPain ? 'default' : 'pointer',
                          border: '1px solid var(--wn-border-strong, #dde4ec)', background: 'var(--wn-bg-page, #ffffff)', color: 'var(--wn-text-body, #334155)'
                        }}
                      >
                        {pain.presentationMuted ? '已静音' : '忽略提示'}
                      </button>
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--wn-text-body, #334155)', marginTop: 4 }}>{pain.evidence}</div>
                    <div style={{ fontSize: 10.5, color: 'var(--wn-text-secondary, #526072)', marginTop: 4 }}>
                      注：仅静音展示层提示，绝不抹除内核偏离（Drifted）状态
                    </div>
                  </div>
                ))}
                {entityPains.length === 0 ? <div style={{ fontSize: 12.5, color: 'var(--wn-text-muted, #94a3b8)' }}>无活动痛觉提示</div> : null}
              </div>
            </div>

            <div>
              <h3 style={{ margin: '0 0 8px', fontSize: 13.5, fontWeight: 600, color: 'var(--wn-text-primary, #111827)' }}>M:N 关联拓扑 ({relatedEdges.length})</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {relatedEdges.map((edge) => {
                  const isOut = edge.fromId === entity.id;
                  const peerId = isOut ? edge.toId : edge.fromId;
                  const peer = entityMap.get(peerId);
                  return (
                    <div key={edge.edgeId} style={{ padding: '10px 12px', borderRadius: 10, fontSize: 12, background: 'var(--wn-bg-page, #ffffff)', border: '1px solid var(--wn-border-hairline, #eaf0f5)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 11.5, color: 'var(--wn-text-secondary, #526072)' }}>{isOut ? `→ ${RELATION_KIND_LABELS[edge.relationKind] ?? edge.relationKind}` : `← ${RELATION_KIND_LABELS[edge.relationKind] ?? edge.relationKind}`}</span>
                        {peer && onSelectRelated ? (
                          <button
                            type="button"
                            onClick={() => onSelectRelated(peer.id)}
                            style={{
                              padding: '2px 8px', borderRadius: 6, fontSize: 11.5, fontWeight: 500, cursor: 'pointer',
                              border: '1px solid var(--wn-accent-line, #a7d9cf)', background: 'var(--wn-accent-soft, #e7f5f2)', color: 'var(--wn-accent, #0b7a6b)'
                            }}
                          >
                            {peer.id} · {peer.title}
                          </button>
                        ) : (
                          <CopyChip value={peerId} label={peerId} />
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
                        {edge.commitSha ? <CopyChip value={edge.commitSha} label={`SHA ${edge.commitSha.slice(0, 8)}`} title={`复制 Commit ${edge.commitSha}`} /> : null}
                        {edge.repo ? <CopyChip value={edge.repo} label={edge.repo} title={`复制仓库 ${edge.repo}`} /> : null}
                        {typeof edge.mrIid === 'number' ? <span style={{ fontSize: 11, color: 'var(--wn-text-muted, #94a3b8)' }}>MR !{edge.mrIid}</span> : null}
                        {edge.anchorNodeId ? (
                          <span style={{ fontSize: 11, padding: '1px 6px', borderRadius: 5, background: 'var(--wn-accent-soft, #e7f5f2)', color: 'var(--wn-accent, #0b7a6b)' }}>
                            锚点: {edge.anchorNodeId}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
                {relatedEdges.length === 0 ? <div style={{ fontSize: 12.5, color: 'var(--wn-text-muted, #94a3b8)' }}>暂无关联边</div> : null}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
