import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ProjectedEntity } from '@worknerve/contracts/kernel';
import { CopyChip, WorkModeGlyph } from './primitives.tsx';

/**
 * Layer 4 Track B — Virtualized DOM Hierarchy Tree (`role="treegrid"`).
 * Synchronized 1:1 with right Canvas rows via `topY`/`prefixY`/`scrollY` (O(visible rows) DOM nodes).
 */

export type HierarchyTreeRowKind = 'group' | 'entity';

export type HierarchyTreeRow = Readonly<{
  rowIndex?: number; id: string; kind: HierarchyTreeRowKind; label: string; height: number; topY: number;
  groupId?: string; entity?: ProjectedEntity; collapsed?: boolean; count?: number;
  isUnscheduledGroup?: boolean; painCount?: number;
}>;

export type HierarchyTreeProps = Readonly<{
  rows: readonly HierarchyTreeRow[];
  prefixY: Float64Array;
  totalHeight: number;
  scrollY: number;
  viewportHeight: number;
  bottomSafePadding: number;
  selectedEntityId: string | null;
  hoveredEntityId: string | null;
  onToggleGroup: (groupId: string) => void;
  onSelectEntity: (entityId: string) => void;
  onHoverEntity: (entityId: string | null) => void;
  onEnterVerticalLeaf: (entityId: string) => void;
  onScrollYChange: (scrollY: number) => void;
  totalEntities?: number;
  activePainCountByEntity?: Readonly<Record<string, number>>;
  className?: string;
}>;

const OVERSCAN_PX = 200;

function findFirstRow(rows: readonly HierarchyTreeRow[], prefixY: Float64Array, targetY: number): number {
  const n = rows.length;
  if (n === 0) return 0;
  if (prefixY.length >= n) {
    let lo = 0, hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (prefixY[mid] + rows[mid].height < targetY) lo = mid + 1; else hi = mid;
    }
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
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      if (prefixY[mid] <= targetY) { ans = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return ans;
  }
  let ans = start;
  for (let i = start; i < n && rows[i].topY <= targetY; i++) ans = i;
  return ans;
}

export function HierarchyTree({
  rows, prefixY, totalHeight, scrollY, viewportHeight, bottomSafePadding,
  selectedEntityId, hoveredEntityId, onToggleGroup, onSelectEntity,
  onHoverEntity, onEnterVerticalLeaf, onScrollYChange, totalEntities, activePainCountByEntity, className
}: HierarchyTreeProps): React.JSX.Element {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const syncingRef = useRef(false);
  const [focusedIndex, setFocusedIndex] = useState(0);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || Math.abs(el.scrollTop - scrollY) <= 0.5) return;
    syncingRef.current = true;
    el.scrollTop = scrollY;
    syncingRef.current = false;
  }, [scrollY]);

  useEffect(() => {
    if (!selectedEntityId) return;
    const idx = rows.findIndex((r) => r.kind === 'entity' && r.entity?.id === selectedEntityId);
    if (idx >= 0) setFocusedIndex(idx);
  }, [rows, selectedEntityId]);

  const effectiveViewport = Math.max(120, viewportHeight);
  const visibleRange = useMemo(() => {
    if (rows.length === 0) return { start: 0, end: -1 };
    const start = findFirstRow(rows, prefixY, Math.max(0, scrollY - OVERSCAN_PX));
    const end = findLastRow(rows, prefixY, scrollY + effectiveViewport + OVERSCAN_PX, start);
    return { start, end };
  }, [rows, prefixY, scrollY, effectiveViewport]);

  const visibleRows = useMemo(
    () => (visibleRange.end >= visibleRange.start ? rows.slice(visibleRange.start, visibleRange.end + 1) : []),
    [rows, visibleRange]
  );

  const ensureRowVisible = useCallback((index: number) => {
    const row = rows[index];
    if (!row) return;
    const safeVisible = Math.max(60, effectiveViewport - Math.max(92, bottomSafePadding));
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
      setFocusedIndex(next);
      ensureRowVisible(next);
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
      else if (row.entity) onSelectEntity(row.entity.id);
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && row?.kind === 'entity' && row.entity) {
      const sel = (scrollRef.current?.ownerDocument ?? document).getSelection?.()?.toString().trim();
      if (!sel && navigator.clipboard?.writeText) void navigator.clipboard.writeText(`${row.entity.id} ${row.entity.title}`).catch(() => {});
    }
  }, [rows, focusedIndex, ensureRowVisible, onSelectEntity, onToggleGroup, onEnterVerticalLeaf]);

  const safeBottom = Math.max(92, bottomSafePadding);

  return (
    <div
      ref={scrollRef}
      role="treegrid"
      aria-label="工作层级树"
      data-testid="wn-hierarchy-tree"
      tabIndex={0}
      onScroll={(e) => { if (!syncingRef.current) onScrollYChange(e.currentTarget.scrollTop); }}
      onKeyDown={handleKeyDown}
      className={className}
      style={{
        position: 'relative', overflowY: 'auto', overflowX: 'hidden', height: '100%', outline: 'none',
        userSelect: 'text', background: 'var(--wn-bg-page, #ffffff)', color: 'var(--wn-text-primary, #111827)'
      }}
    >
      <div style={{ position: 'relative', width: '100%', height: Math.max(totalHeight, 0) + safeBottom }}>
        {visibleRows.map((row, offset) => {
          const absIndex = visibleRange.start + offset;
          const isFocused = absIndex === focusedIndex;

          if (row.kind === 'group') {
            const gid = row.groupId ?? row.id;
            const groupLabel = row.isUnscheduledGroup
              ? (row.label.includes('(') ? row.label : `未排期 (${row.count ?? 0})`)
              : row.label;
            return (
              <div
                key={row.id} role="row" aria-level={1} aria-expanded={!row.collapsed}
                data-row-kind="group" data-group-id={gid} data-unscheduled={row.isUnscheduledGroup ? 'true' : 'false'}
                onClick={() => { setFocusedIndex(absIndex); onToggleGroup(gid); }}
                style={{
                  position: 'absolute', top: row.topY, left: 0, right: 0, height: row.height, boxSizing: 'border-box',
                  display: 'flex', alignItems: 'center', gap: 7, padding: '0 14px', cursor: 'pointer',
                  fontSize: 12, fontWeight: 600, background: 'var(--wn-bg-rail, #f4f6f9)', color: 'var(--wn-text-secondary, #526072)',
                  borderBottom: '1px solid var(--wn-border-hairline, #eaf0f5)',
                  boxShadow: isFocused ? 'inset 2.5px 0 0 var(--wn-accent, #0b7a6b)' : undefined
                }}
              >
                <span aria-hidden="true" style={{ width: 12, textAlign: 'center', color: 'var(--wn-text-muted, #94a3b8)', fontSize: 10 }}>
                  {row.collapsed ? '▸' : '▾'}
                </span>
                <span role="gridcell" style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{groupLabel}</span>
                {typeof row.count === 'number' && !row.isUnscheduledGroup ? (
                  <span style={{ fontSize: 11, fontWeight: 500, padding: '0 7px', lineHeight: '18px', borderRadius: 999, background: 'var(--wn-bg-page, #ffffff)', border: '1px solid var(--wn-border-hairline, #eaf0f5)', color: 'var(--wn-text-muted, #94a3b8)' }}>
                    {row.count}
                  </span>
                ) : null}
              </div>
            );
          }

          const entity = row.entity;
          if (!entity) return null;
          const isSelected = selectedEntityId === entity.id;
          const isHovered = hoveredEntityId === entity.id;
          const painCount = row.painCount ?? activePainCountByEntity?.[entity.id] ?? entity.painIds.length;
          const statusLabel = entity.displayStatus || entity.portalStatus;

          return (
            <div
              key={row.id} role="row" aria-level={2} aria-selected={isSelected}
              data-row-kind="entity" data-entity-id={entity.id}
              onMouseEnter={() => onHoverEntity(entity.id)} onMouseLeave={() => onHoverEntity(null)}
              onClick={() => { setFocusedIndex(absIndex); onSelectEntity(entity.id); }}
              onDoubleClick={() => onEnterVerticalLeaf(entity.id)}
              style={{
                position: 'absolute', top: row.topY, left: 0, right: 0, height: row.height, boxSizing: 'border-box',
                display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 5,
                padding: '8px 12px 8px 16px', cursor: 'pointer',
                borderBottom: '1px solid var(--wn-border-hairline, #eaf0f5)',
                background: isSelected ? 'var(--wn-accent-soft, #e7f5f2)' : isHovered ? 'var(--wn-bg-hover, #f3f6fa)' : 'transparent',
                boxShadow: isFocused || isSelected ? 'inset 2.5px 0 0 var(--wn-accent, #0b7a6b)' : undefined,
                opacity: entity.staleSource ? 0.78 : 1
              }}
            >
              <div role="gridcell" style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                <span title={entity.title} style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 14, fontWeight: 600, lineHeight: '20px', color: 'var(--wn-text-primary, #111827)', userSelect: 'text' }}>
                  {entity.title}
                </span>
                <CopyChip value={entity.id} label={entity.id} title={`复制编号 ${entity.id}`} />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, lineHeight: '18px' }}>
                <WorkModeGlyph mode={entity.workMode} size={13} />
                {statusLabel ? (
                  <span title={`状态：${statusLabel}（门户：${entity.portalStatus}）`} style={{ fontSize: 11.5, fontWeight: 500, color: 'var(--wn-accent, #0b7a6b)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 96 }}>
                    {statusLabel}
                  </span>
                ) : null}
                {entity.advancedByCodeOrCi ? (
                  <span data-testid={`wn-a4-badge-${entity.id}`} title={entity.portalNotYetUpdatedNote ?? '由代码/构建事实推进 · 门户尚未更新'} style={{ fontSize: 10.5, fontWeight: 600, padding: '0 6px', lineHeight: '17px', borderRadius: 5, whiteSpace: 'nowrap', color: 'var(--wn-accent, #0b7a6b)', background: 'var(--wn-accent-soft, #e7f5f2)', border: '1px solid var(--wn-accent-line, #a7d9cf)' }}>
                    代码已推进
                  </span>
                ) : null}
                {painCount > 0 ? (
                  <span title={`${painCount} 项活动风险/痛觉`} style={{ fontSize: 11, fontWeight: 600, padding: '0 5px', lineHeight: '17px', borderRadius: 5, whiteSpace: 'nowrap', color: 'var(--wn-pain-warning, #a14807)', background: 'var(--wn-pain-warning-bg, #fef3e2)' }}>
                    ⚠ {painCount} 项异常
                  </span>
                ) : null}
                <span style={{ flex: 1, minWidth: 4 }} />
                <button
                  type="button" className="wn-row-action" data-testid={`wn-enter-vertical-${entity.id}`}
                  title="进入全屏纵向时间线" onClick={(e) => { e.stopPropagation(); onEnterVerticalLeaf(entity.id); }}
                >
                  纵向动态 ↳
                </button>
              </div>
            </div>
          );
        })}
        {rows.length === 0 ? (
          <div style={{ padding: 18, fontSize: 12.5, color: 'var(--wn-text-muted, #94a3b8)' }}>
            {totalEntities === 0 ? '尚未加载业务条目' : '当前筛选条件下暂无条目'}
          </div>
        ) : null}
      </div>
    </div>
  );
}
