import React, { useEffect, useMemo } from 'react';
import type { ClaimFacet, ProjectedEntity, ProjectedWorkspaceSnapshot, RelationEdgePayload } from '@worknerve/contracts/kernel';
import { CopyChip, EpistemicPill, WorkModeGlyph } from './primitives.tsx';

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
            meta: `排期态: ${entity.scheduleState} · 来源: ${entity.sourceId}`
          });
        }
        continue;
      }
      const claim = entity.claims[facet];
      if (!claim) continue;
      items.push({
        key: `claim:${facet}`, sortMs: claim.observedMs, timeLabel: formatUtc(claim.observedMs), category: 'claim',
        badge: FACET_LABELS[facet], title: claim.status, meta: `来源: ${claim.sourceId}`,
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
        background: 'var(--wn-bg-canvas, #f7f9fc)', color: 'var(--wn-text-primary, #0f172a)', userSelect: 'text'
      }}
    >
      <header
        style={{
          display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '10px 16px',
          borderBottom: '1px solid var(--wn-border-hairline, #d4dce6)', background: 'var(--wn-bg-surface, #ffffff)'
        }}
      >
        <button
          type="button"
          data-testid="wn-vertical-back"
          onClick={onBack}
          style={{
            padding: '5px 11px', borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: 'pointer',
            border: '1px solid var(--wn-border-strong, #9fb0c5)', background: 'var(--wn-bg-elevated, #ffffff)',
            color: 'var(--wn-text-primary, #0f172a)'
          }}
        >
          {spatialBackDepth > 1 ? '← 返回上一级' : '← 返回总览时间轴'}
        </button>
        <WorkModeGlyph mode={entity.workMode} size={16} />
        <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600, flex: 1, minWidth: 180 }}>{entity.title}</h2>
        <CopyChip value={entity.id} label={entity.id} title={`复制条目编号 ${entity.id}`} />
        <EpistemicPill state={entity.epistemicState} staleSource={entity.staleSource} />
      </header>

      <div style={{ flex: 1, overflowY: 'auto', padding: `16px 20px ${safeBottom}px` }}>
        {entity.advancedByCodeOrCi ? (
          <div
            role="status"
            data-testid="wn-a4-callout"
            style={{
              marginBottom: 14, padding: '10px 14px', borderRadius: 8,
              border: '1px solid var(--wn-a4-advance, #0d7a6f)', background: 'var(--wn-a4-advance-bg, #ddf4f1)'
            }}
          >
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--wn-a4-advance, #0d7a6f)', marginBottom: 4 }}>
              {entity.portalNotYetUpdatedNote ?? '由代码/构建事实推进 · 门户尚未更新'}
            </div>
            <div style={{ fontSize: 12, color: 'var(--wn-text-secondary, #334155)', display: 'flex', gap: 14, flexWrap: 'wrap' }}>
              <span>权威门户状态：<strong>{entity.portalStatus}</strong></span>
              <span>当前展示进度：<strong>{entity.displayStatus}</strong></span>
              <span>（底层权威门户事实原样保留，未篡改）</span>
            </div>
          </div>
        ) : null}

        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 16, fontSize: 12, color: 'var(--wn-text-muted, #526277)' }}>
          <span>门户状态：<strong style={{ color: 'var(--wn-text-primary, #0f172a)' }}>{entity.portalStatus}</strong></span>
          <span>展示进度：<strong style={{ color: 'var(--wn-text-primary, #0f172a)' }}>{entity.displayStatus}</strong></span>
          <span>当前排期：<strong style={{ color: 'var(--wn-text-primary, #0f172a)' }}>{entity.currentPlanDate ?? '未排期'}</strong></span>
          {entity.originalPlanDate && entity.originalPlanDate !== entity.currentPlanDate ? (
            <span>原排期：<strong>{entity.originalPlanDate}</strong></span>
          ) : null}
          {entity.participants.length > 0 ? (
            <span>参与人：{entity.participants.map((p) => `${peopleMap.get(p.personId)?.displayName ?? p.personId}(${p.role})`).join('、')}</span>
          ) : null}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.5fr) minmax(240px, 1fr)', gap: 16 }}>
          <div>
            <h3 style={{ margin: '0 0 10px', fontSize: 13, fontWeight: 600 }}>纵向事实与排期演进</h3>
            <ol style={{ listStyle: 'none', margin: 0, padding: '0 0 0 14px', borderLeft: '2px solid var(--wn-border-hairline, #d4dce6)' }}>
              {timelineEvents.map((ev) => (
                <li key={ev.key} style={{ marginBottom: 10, padding: '8px 12px', borderRadius: 7, background: 'var(--wn-bg-surface, #ffffff)', border: '1px solid var(--wn-border-hairline, #d4dce6)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 3 }}>
                    <span style={{ fontSize: 11, fontWeight: 600, color: ev.category === 'schedule' ? 'var(--wn-pain-warning, #a15206)' : 'var(--wn-accent, #1d4ed8)' }}>
                      {ev.badge}
                    </span>
                    <span style={{ fontSize: 11, color: 'var(--wn-text-muted, #526277)' }}>{ev.timeLabel}</span>
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 500 }}>{ev.title}</div>
                  <div style={{ fontSize: 11, color: 'var(--wn-text-muted, #526277)', marginTop: 2 }}>{ev.meta}</div>
                  {ev.note ? <div style={{ fontSize: 12, marginTop: 4, color: 'var(--wn-text-secondary, #334155)' }}>{ev.note}</div> : null}
                </li>
              ))}
              {timelineEvents.length === 0 ? <li style={{ fontSize: 12, color: 'var(--wn-text-muted, #526277)' }}>暂无已记录的多源事实</li> : null}
            </ol>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div>
              <h3 style={{ margin: '0 0 8px', fontSize: 13, fontWeight: 600 }}>活动风险与痛觉 ({entityPains.length})</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {entityPains.map((pain) => (
                  <div
                    key={pain.painId}
                    data-pain-id={pain.painId}
                    style={{
                      padding: '8px 10px', borderRadius: 7, opacity: pain.presentationMuted ? 0.65 : 1,
                      border: `1px solid ${pain.severity === 'danger' ? 'var(--wn-pain-danger, #be123c)' : 'var(--wn-pain-warning, #a15206)'}`,
                      background: pain.severity === 'danger' ? 'var(--wn-pain-danger-bg, #ffe4e8)' : 'var(--wn-pain-warning-bg, #fef0d8)'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                      <strong style={{ fontSize: 12 }}>{pain.summary}</strong>
                      <button
                        type="button"
                        disabled={pain.presentationMuted || !onAckPain}
                        onClick={() => onAckPain?.(entity.id, pain.painId)}
                        style={{
                          padding: '2px 7px', borderRadius: 5, fontSize: 11, cursor: pain.presentationMuted || !onAckPain ? 'default' : 'pointer',
                          border: '1px solid var(--wn-border-strong, #9fb0c5)', background: 'var(--wn-bg-elevated, #ffffff)', color: 'var(--wn-text-primary, #0f172a)'
                        }}
                      >
                        {pain.presentationMuted ? '已静音' : '忽略提示'}
                      </button>
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--wn-text-secondary, #334155)', marginTop: 4 }}>{pain.evidence}</div>
                    <div style={{ fontSize: 10, color: 'var(--wn-text-muted, #526277)', marginTop: 4 }}>
                      注：仅静音展示层提示，绝不抹除内核偏离（Drifted）状态
                    </div>
                  </div>
                ))}
                {entityPains.length === 0 ? <div style={{ fontSize: 12, color: 'var(--wn-text-muted, #526277)' }}>无活动痛觉提示</div> : null}
              </div>
            </div>

            <div>
              <h3 style={{ margin: '0 0 8px', fontSize: 13, fontWeight: 600 }}>M:N 关联拓扑 ({relatedEdges.length})</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {relatedEdges.map((edge) => {
                  const isOut = edge.fromId === entity.id;
                  const peerId = isOut ? edge.toId : edge.fromId;
                  const peer = entityMap.get(peerId);
                  return (
                    <div key={edge.edgeId} style={{ padding: '8px 10px', borderRadius: 7, fontSize: 12, background: 'var(--wn-bg-surface, #ffffff)', border: '1px solid var(--wn-border-hairline, #d4dce6)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 11, color: 'var(--wn-text-muted, #526277)' }}>{isOut ? `→ ${edge.relationKind}` : `← ${edge.relationKind}`}</span>
                        {peer && onSelectRelated ? (
                          <button
                            type="button"
                            onClick={() => onSelectRelated(peer.id)}
                            style={{
                              padding: '1px 7px', borderRadius: 5, fontSize: 11, cursor: 'pointer',
                              border: '1px solid var(--wn-accent, #1d4ed8)', background: 'var(--wn-accent-soft, rgba(29,78,216,0.12))', color: 'var(--wn-text-primary, #0f172a)'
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
                        {typeof edge.mrIid === 'number' ? <span style={{ fontSize: 11, color: 'var(--wn-text-muted, #526277)' }}>MR !{edge.mrIid}</span> : null}
                        {edge.anchorNodeId ? (
                          <span style={{ fontSize: 11, padding: '1px 5px', borderRadius: 4, background: 'var(--wn-mode-release-bg, #e2f4f5)', color: 'var(--wn-mode-release, #0b6e78)' }}>
                            锚点: {edge.anchorNodeId}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
                {relatedEdges.length === 0 ? <div style={{ fontSize: 12, color: 'var(--wn-text-muted, #526277)' }}>暂无关联边</div> : null}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
