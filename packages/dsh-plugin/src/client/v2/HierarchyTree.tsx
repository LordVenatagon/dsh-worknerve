import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LayerId, ProjectedEntity } from '@worknerve/contracts/kernel';
import { CopyChip, WorkModeGlyph, formatStatusLabel } from './primitives.tsx';

/**
 * Layer 4 Track B — Full-Width Overlay Virtualized Hierarchy Tree (`role="treegrid"`).
 * Renders whisper-quiet group pills and 36px entity title strips over the full-width Canvas
 * while keeping the bottom of each entity row 100% transparent for bar interaction.
 */

export type HierarchyTreeRowKind = 'group' | 'entity';
export type HierarchyTreeRow = Readonly<{
  rowIndex?: number; id: string; kind: HierarchyTreeRowKind; label: string; height: number; topY: number;
  groupId?: string; entity?: ProjectedEntity; collapsed?: boolean; count?: number;
  isUnscheduledGroup?: boolean; painCount?: number; isSelfParticipant?: boolean;
  attentionTier?: 'peak' | 'near' | 'periphery'; attentionWeight?: number; attentionReason?: string; popOut?: boolean;
  urgencyLabel?: string; urgencyTone?: 'overdue' | 'today' | 'soon' | 'normal'; relationCount?: number;
  primaryPainText?: string; primaryPainSeverity?: 'danger' | 'warning';
}>;
export type HierarchyTreeProps = Readonly<{
  rows: readonly HierarchyTreeRow[]; prefixY: Float64Array; totalHeight: number; scrollY: number;
  viewportHeight: number; bottomSafePadding: number; topOffset?: number;
  selectedEntityId: string | null; hoveredEntityId: string | null;
  onToggleGroup: (groupId: string) => void; onSelectEntity: (entityId: string) => void;
  onHoverEntity: (entityId: string | null) => void; onEnterVerticalLeaf: (entityId: string) => void;
  onScrollYChange: (scrollY: number) => void; totalEntities?: number;
  activePainCountByEntity?: Readonly<Record<string, number>>; activeLayers?: readonly LayerId[];
  peopleById?: Readonly<Record<string, string>>;
  hideEmptyMessage?: boolean; className?: string;
}>;

const OVERSCAN_PX = 200;

function findFirstRow(rows: readonly HierarchyTreeRow[], prefixY: Float64Array, targetY: number): number {
  const n = rows.length;
  if (n === 0) return 0;
  if (prefixY.length >= n) {
    let lo = 0, hi = n - 1;
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (prefixY[mid] + rows[mid].height < targetY) lo = mid + 1; else hi = mid; }
    return lo;
  }
  const idx = rows.findIndex((r) => r.topY + r.height >= targetY);
  return idx >= 0 ? idx : n;
}

function findLastRow(rows: readonly HierarchyTreeRow[], prefixY: Float64Array, targetY: number, start: number): number {
  const n = rows.length;
  if (n === 0 || start >= n) return -1;
  if (prefixY.length >= n) {
    let lo = start, hi = n - 1, ans = start;
    while (lo <= hi) { const mid = (lo + hi) >>> 1; if (prefixY[mid] <= targetY) { ans = mid; lo = mid + 1; } else hi = mid - 1; }
    return ans;
  }
  let ans = start;
  for (let i = start; i < n && rows[i].topY <= targetY; i++) ans = i;
  return ans;
}

function formatGroupPillLabel(row: HierarchyTreeRow): string {
  const count = typeof row.count === 'number' ? row.count : null;
  if (row.isUnscheduledGroup) return count !== null ? `未排期 · ${count}` : '未排期';
  return count !== null ? `${row.label} · ${count}` : row.label;
}
const shortDate = (d: string): string => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? d.slice(5).replace('-', '/') : d);

export const HierarchyTree = React.memo(function HierarchyTree({
  rows, prefixY, totalHeight, scrollY, viewportHeight, bottomSafePadding, topOffset = 56,
  selectedEntityId, hoveredEntityId, onToggleGroup, onSelectEntity,
  onHoverEntity, onEnterVerticalLeaf, onScrollYChange, totalEntities, activePainCountByEntity,
  activeLayers, peopleById, hideEmptyMessage = false, className
}: HierarchyTreeProps): React.JSX.Element {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const syncingRef = useRef(false);
  const lastProgrammaticScrollRef = useRef<number>(scrollY);
  const syncRafRef = useRef<number | null>(null);
  const pointerDownRef = useRef<{ x: number; y: number } | null>(null);
  const [focusedIndex, setFocusedIndex] = useState(0);

  const layerSet = useMemo(() => (activeLayers ? new Set(activeLayers) : null), [activeLayers]);
  const showDelivery = !layerSet || layerSet.has('delivery'), showCode = !layerSet || layerSet.has('code'), showPain = !layerSet || layerSet.has('pain'), showPersonal = Boolean(layerSet?.has('personal'));

  useEffect(() => {
    const el = scrollRef.current;
    lastProgrammaticScrollRef.current = scrollY;
    if (!el || Math.abs(el.scrollTop - scrollY) <= 0.5) return;
    syncingRef.current = true;
    el.scrollTop = scrollY;
    if (syncRafRef.current !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(syncRafRef.current);
    if (typeof requestAnimationFrame === 'function') {
      syncRafRef.current = requestAnimationFrame(() => { syncRafRef.current = null; syncingRef.current = false; });
    } else syncingRef.current = false;
  }, [scrollY]);
  useEffect(() => () => { if (syncRafRef.current !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(syncRafRef.current); }, []);

  useEffect(() => {
    if (!selectedEntityId) return;
    const idx = rows.findIndex((r) => r.kind === 'entity' && r.entity?.id === selectedEntityId);
    if (idx >= 0) setFocusedIndex(idx);
  }, [rows, selectedEntityId]);

  const effectiveViewport = Math.max(120, viewportHeight);
  const visibleRange = useMemo(() => {
    if (rows.length === 0) return { start: 0, end: -1 };
    const start = findFirstRow(rows, prefixY, Math.max(0, scrollY - OVERSCAN_PX));
    return { start, end: findLastRow(rows, prefixY, scrollY + effectiveViewport + OVERSCAN_PX, start) };
  }, [rows, prefixY, scrollY, effectiveViewport]);
  const visibleRows = useMemo(() => (visibleRange.end >= visibleRange.start ? rows.slice(visibleRange.start, visibleRange.end + 1) : []), [rows, visibleRange]);

  const ensureRowVisible = useCallback((index: number) => {
    const row = rows[index];
    if (!row) return;
    const safeVisible = Math.max(60, effectiveViewport - Math.max(68, bottomSafePadding));
    if (row.topY < scrollY) onScrollYChange(Math.max(0, row.topY));
    else if (row.topY + row.height > scrollY + safeVisible) onScrollYChange(Math.max(0, row.topY + row.height - safeVisible));
  }, [rows, scrollY, effectiveViewport, bottomSafePadding, onScrollYChange]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if (rows.length === 0) return;
    const current = Math.max(0, Math.min(rows.length - 1, focusedIndex));
    const row = rows[current];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = e.key === 'ArrowDown' ? Math.min(rows.length - 1, current + 1) : Math.max(0, current - 1);
      setFocusedIndex(next); ensureRowVisible(next);
      const nextRow = rows[next];
      if (nextRow?.kind === 'entity' && nextRow.entity) onSelectEntity(nextRow.entity.id);
    } else if (e.key === 'ArrowLeft' && row) {
      e.preventDefault();
      if (row.kind === 'group' && !row.collapsed) onToggleGroup(row.groupId ?? row.id);
      else if (row.kind === 'entity' && row.groupId) {
        const pIdx = rows.findIndex((r) => r.kind === 'group' && (r.groupId === row.groupId || r.id === row.groupId));
        if (pIdx >= 0) { setFocusedIndex(pIdx); ensureRowVisible(pIdx); }
      }
    } else if (e.key === 'ArrowRight' && row) {
      e.preventDefault();
      if (row.kind === 'group' && row.collapsed) onToggleGroup(row.groupId ?? row.id);
      else if (row.kind === 'entity' && row.entity) onEnterVerticalLeaf(row.entity.id);
    } else if (e.key === 'Enter' && row) {
      e.preventDefault();
      if (row.kind === 'group') onToggleGroup(row.groupId ?? row.id);
      else if (row.entity) onEnterVerticalLeaf(row.entity.id);
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && row?.kind === 'entity' && row.entity) {
      const sel = (scrollRef.current?.ownerDocument ?? document).getSelection?.()?.toString().trim();
      if (!sel && navigator.clipboard?.writeText) void navigator.clipboard.writeText(`${row.entity.id} ${row.entity.title}`).catch(() => {});
    }
  }, [rows, focusedIndex, ensureRowVisible, onSelectEntity, onToggleGroup, onEnterVerticalLeaf]);

  const safeBottom = Math.max(68, bottomSafePadding);
  const showFilteredEmpty = !hideEmptyMessage && rows.length === 0 && totalEntities !== 0;

  return (
    <div
      ref={scrollRef} role="treegrid" aria-label="工作层级树" data-testid="wn-hierarchy-tree" tabIndex={0} className={className}
      onScroll={(e) => {
        const nextTop = e.currentTarget.scrollTop;
        if (syncingRef.current || Math.abs(nextTop - lastProgrammaticScrollRef.current) <= 1.5) return;
        lastProgrammaticScrollRef.current = nextTop;
        onScrollYChange(nextTop);
      }} onKeyDown={handleKeyDown}
      style={{ position: 'absolute', inset: 0, top: topOffset, overflowY: 'auto', overflowX: 'hidden', outline: 'none', pointerEvents: 'none', background: 'transparent', color: 'var(--wn-text-primary, #111827)' }}
    >
      <div style={{ position: 'relative', width: '100%', height: Math.max(totalHeight, 0) + safeBottom, pointerEvents: 'none' }}>
        {visibleRows.map((row, offset) => {
          const absIndex = visibleRange.start + offset;

          if (row.kind === 'group') {
            const gid = row.groupId ?? row.id;
            return (
              <div key={row.id} className="wn-tree-row" role="row" aria-level={1} aria-expanded={!row.collapsed} data-row-kind="group" data-group-id={gid} data-unscheduled={row.isUnscheduledGroup ? 'true' : 'false'} style={{ position: 'absolute', top: row.topY, left: 0, right: 0, height: row.height, boxSizing: 'border-box', display: 'flex', alignItems: 'center', padding: '0 18px', pointerEvents: 'none' }}>
                <button
                  type="button" role="gridcell" onClick={() => { setFocusedIndex(absIndex); onToggleGroup(gid); }}
                  style={{ pointerEvents: 'auto', display: 'inline-flex', alignItems: 'center', gap: 5, height: 22, padding: '0 8px', borderRadius: 5, cursor: 'pointer', fontSize: 11.5, fontWeight: 600, whiteSpace: 'nowrap', border: '1px solid var(--wn-border-hairline, #eaf0f5)', background: 'var(--wn-bg-surface, #ffffff)', color: 'var(--wn-text-secondary, #526072)' }}
                >
                  <span aria-hidden="true" style={{ fontSize: 9, color: 'var(--wn-text-muted, #94a3b8)' }}>{row.collapsed ? '▸' : '▾'}</span>
                  <span>{formatGroupPillLabel(row)}</span>
                </button>
              </div>
            );
          }

          const entity = row.entity;
          if (!entity) return null;
          const isSelected = selectedEntityId === entity.id, isHovered = hoveredEntityId === entity.id;
          const painCount = row.painCount ?? activePainCountByEntity?.[entity.id] ?? entity.painIds.length;
          const statusLabel = formatStatusLabel(entity.displayStatus || entity.portalStatus);
          const portalLabel = formatStatusLabel(entity.portalStatus);
          const tier = row.attentionTier ?? 'near', isPeak = tier === 'peak', isPeriphery = tier === 'periphery';
          const rowOpacity = isPeriphery && !row.popOut && !isHovered && !isSelected
            ? Math.max(0.68, row.attentionWeight ?? 0.74)
            : (entity.staleSource && !isHovered && !isSelected && !row.popOut ? 0.78 : 1);
          const latestRev = entity.scheduleRevisions.length > 0 ? entity.scheduleRevisions[entity.scheduleRevisions.length - 1] : null;
          const revFrom = entity.originalPlanDate ?? latestRev?.fromDate ?? '未排期', revTo = entity.currentPlanDate ?? latestRev?.toDate ?? '未排期';
          const hasReschedule = Boolean(showDelivery && latestRev && revFrom !== revTo);
          const relCount = row.relationCount ?? 0;
          const painBadgeText = row.primaryPainText ? `${row.primaryPainText}${painCount > 1 ? ` +${painCount - 1}` : ''}` : `${painCount} 项异常`;
          const isCriticalPain = row.primaryPainSeverity === 'danger' || entity.epistemicState === 'drifted';
          const primaryParticipant = entity.participants.find((p) => p.role === 'owner' || p.role === 'assignee') ?? entity.participants[0];
          const ownerLabel = primaryParticipant ? (peopleById?.[primaryParticipant.personId] ?? primaryParticipant.personId) : null;
          const showOwnerCue = Boolean(showPersonal && ownerLabel && (!row.isSelfParticipant || Boolean(peopleById?.[primaryParticipant!.personId])));
          const hasTrailingMeta = Boolean((showDelivery && row.urgencyLabel) || (showPain && painCount > 0) || hasReschedule || (showCode && entity.advancedByCodeOrCi) || relCount > 0);
          const compactRow = row.height <= 64;

          return (
            <div key={row.id} className="wn-tree-row" role="row" aria-level={2} aria-selected={isSelected} data-row-kind="entity" data-entity-id={entity.id} data-attention-tier={tier} style={{ position: 'absolute', top: row.topY, left: 0, right: 0, height: row.height, boxSizing: 'border-box', pointerEvents: 'none', background: 'transparent' }}>
              <div role="gridcell" style={{ height: compactRow ? 30 : 36, boxSizing: 'border-box', padding: compactRow ? '5px 18px 0' : '10px 18px 0', display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, overflow: 'hidden', pointerEvents: 'none', opacity: rowOpacity, transition: 'opacity 150ms ease' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0, marginRight: 8, pointerEvents: 'none' }}>
                  <button
                    type="button" data-testid="wn-row-title" title={entity.title}
                    onMouseEnter={() => onHoverEntity(entity.id)} onMouseLeave={() => onHoverEntity(null)}
                    onPointerDown={(e) => { pointerDownRef.current = { x: e.clientX, y: e.clientY }; }}
                    onClick={(e) => {
                      e.stopPropagation();
                      const down = pointerDownRef.current; pointerDownRef.current = null;
                      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
                      if ((e.currentTarget.ownerDocument?.defaultView ?? window).getSelection?.()?.toString().trim()) return;
                      setFocusedIndex(absIndex); onEnterVerticalLeaf(entity.id);
                    }}
                    style={{
                      pointerEvents: 'auto', minWidth: 0, maxWidth: 'min(42vw, 400px)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                      border: 'none', background: 'transparent', padding: '1px 2px', margin: 0, fontSize: isPeak ? 14.5 : 14,
                      fontWeight: 650, lineHeight: '21px', textAlign: 'left',
                      color: isSelected || isHovered ? 'var(--wn-accent, #0b7a6b)' : 'var(--wn-text-primary, #0f172a)', cursor: 'pointer', userSelect: 'text'
                    }}
                  >
                    {entity.title}
                  </button>
                  <span style={{ pointerEvents: 'auto', display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}>
                    <CopyChip value={entity.id} label={entity.id} title={`复制编号 ${entity.id}`} />
                  </span>
                  {entity.workMode !== 'requirement' ? <WorkModeGlyph mode={entity.workMode} size={13} /> : null}
                </span>
                {showPersonal && row.isSelfParticipant ? (
                  <span data-testid={`wn-self-tag-${entity.id}`} title={ownerLabel ? `我参与的事项 · ${ownerLabel}` : '我参与的事项'} style={{ flexShrink: 0, fontSize: 10.5, fontWeight: 650, padding: '1px 5px', lineHeight: '16px', borderRadius: 4, whiteSpace: 'nowrap', color: 'var(--wn-accent, #0b7a6b)', background: 'var(--wn-accent-soft, #e7f5f2)', border: '1px solid var(--wn-accent-line, #a7d9cf)' }}>我</span>
                ) : null}
                {showOwnerCue && ownerLabel ? (
                  <span data-testid={`wn-owner-cue-${entity.id}`} title={`协作人：${ownerLabel}`} style={{ flexShrink: 0, fontSize: 11, fontWeight: 500, padding: '1px 5px', lineHeight: '16px', borderRadius: 4, whiteSpace: 'nowrap', color: 'var(--wn-text-secondary, #526072)', background: 'var(--wn-bg-subtle, #edf1f5)' }}>{ownerLabel}</span>
                ) : null}
                {statusLabel ? (
                  <span title={`状态：${statusLabel}（门户：${portalLabel}）`} style={{ flexShrink: 0, fontSize: 12, fontWeight: 550, color: 'var(--wn-accent, #0b7a6b)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 96 }}>
                    {statusLabel}
                  </span>
                ) : null}
                {statusLabel && hasTrailingMeta ? (
                  <span aria-hidden="true" style={{ flexShrink: 0, width: 1, height: 11, background: 'var(--wn-text-muted, #94a3b8)', opacity: 0.38 }} />
                ) : null}
                {showDelivery && row.urgencyLabel ? (
                  <span
                    data-testid={`wn-urgency-badge-${entity.id}`} data-urgency={row.urgencyTone ?? 'normal'}
                    style={row.urgencyTone === 'overdue'
                      ? { flexShrink: 0, fontSize: 11, fontWeight: 600, padding: '1px 6px', lineHeight: '16px', borderRadius: 5, whiteSpace: 'nowrap', color: 'var(--wn-pain-danger, #c0392b)', background: 'var(--wn-pain-danger-bg, #fdeceb)', border: '1px solid color-mix(in srgb, var(--wn-pain-danger, #c0392b) 24%, transparent)' }
                      : row.urgencyTone === 'today' || row.urgencyTone === 'soon'
                        ? { flexShrink: 0, fontSize: 11, fontWeight: 600, padding: '1px 6px', lineHeight: '16px', borderRadius: 5, whiteSpace: 'nowrap', color: 'var(--wn-pain-warning, #a14807)', background: 'var(--wn-pain-warning-bg, #fef3e2)', border: '1px solid color-mix(in srgb, var(--wn-pain-warning, #a14807) 24%, transparent)' }
                        : { flexShrink: 0, fontSize: 11.5, fontWeight: 450, whiteSpace: 'nowrap', color: 'var(--wn-text-secondary, #526072)', fontVariantNumeric: 'tabular-nums' }}
                  >
                    {row.urgencyLabel}
                  </span>
                ) : null}
                {showPain && painCount > 0 ? (
                  <span data-testid={`wn-pain-badge-${entity.id}`} title={`${painCount} 项风险提醒${row.primaryPainText ? `：${row.primaryPainText}` : ''}`} style={{ flexShrink: 0, fontSize: 11.5, fontWeight: 600, lineHeight: '16px', whiteSpace: 'nowrap', color: isCriticalPain ? 'var(--wn-pain-danger, #c0392b)' : 'var(--wn-pain-warning, #a14807)' }}>
                    ⚠ {painBadgeText}
                  </span>
                ) : null}
                {hasReschedule ? (
                  <span data-testid={`wn-reschedule-chip-${entity.id}`} title={`排期调整（共 ${entity.scheduleRevisions.length} 次）：${revFrom} → ${revTo}`} style={{ flexShrink: 0, fontSize: 11.5, fontWeight: 450, whiteSpace: 'nowrap', color: 'var(--wn-text-secondary, #526072)', fontVariantNumeric: 'tabular-nums' }}>
                    ⇄ {shortDate(revFrom)} → {shortDate(revTo)}
                  </span>
                ) : null}
                {showCode && entity.advancedByCodeOrCi ? (
                  <span data-testid={`wn-a4-badge-${entity.id}`} title={entity.portalNotYetUpdatedNote ?? '由代码/构建事实推进 · 门户尚未更新'} style={{ flexShrink: 0, fontSize: 11, fontWeight: 600, padding: '1px 6px', lineHeight: '16px', borderRadius: 5, whiteSpace: 'nowrap', color: 'var(--wn-accent, #0b7a6b)', background: 'var(--wn-accent-soft, #e7f5f2)', border: '1px solid var(--wn-accent-line, #a7d9cf)' }}>
                    进展已推进
                  </span>
                ) : null}
                {relCount > 0 ? (
                  <span data-testid={`wn-rel-count-${entity.id}`} title={`存在 ${relCount} 条关联关系`} style={{ flexShrink: 0, fontSize: 11.5, fontWeight: 450, whiteSpace: 'nowrap', color: 'var(--wn-text-secondary, #526072)', fontVariantNumeric: 'tabular-nums' }}>
                    关联 {relCount}
                  </span>
                ) : null}
              </div>
            </div>
          );
        })}
        {showFilteredEmpty ? (
          <div style={{ padding: '20px 18px', fontSize: 13, color: 'var(--wn-text-muted, #94a3b8)' }}>当前筛选条件下暂无条目</div>
        ) : null}
      </div>
    </div>
  );
});
