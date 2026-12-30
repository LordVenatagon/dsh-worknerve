import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { EpistemicState, WorkMode } from '@worknerve/contracts/kernel';

/**
 * Layer 4 Track B — React 19 TSX Headless UI Primitives (ADR-0008 v2).
 * DSH iframe-safe Portal, accessible CustomSelect, CopyChip, WorkModeGlyph, EpistemicPill, ContainerSearchBar.
 */

export const WORK_MODE_LABELS: Readonly<Record<WorkMode, string>> = Object.freeze({
  requirement: '需求',
  'incident-or-todo': '故障/待办',
  'tech-debt': '技术债',
  'release-train': '发版列车'
});

const STATUS_LABELS: Readonly<Record<string, string>> = Object.freeze({
  developing: '开发中',
  testing: '测试中',
  verifying: '验收中',
  'in-progress': '进行中',
  in_progress: '进行中',
  active: '进行中',
  merged: '已合入',
  'code-merged': '已合入',
  code_merged: '已合入',
  released: '已完成',
  done: '已完成',
  completed: '已完成',
  closed: '已完成',
  success: '已完成',
  passed: '已完成',
  verified: '已完成',
  finished: '已完成',
  failed: '构建失败',
  failure: '构建失败',
  open: '待处理',
  planned: '待处理',
  todo: '待处理',
  backlog: '待处理',
  blocked: '已阻塞',
  running: '运行中',
  reviewing: '评审中',
  implementing: '实施中',
  ready: '待验收',
  queued: '排队中',
  unknown: '未知'
});

const SCHEDULE_STATE_LABELS: Readonly<Record<string, string>> = Object.freeze({
  scheduled: '已排期',
  tbd: '未排期',
  unscheduled: '未排期',
  unbounded: '持续跟踪',
  overdue: '已超期'
});

export function formatStatusLabel(status: string): string {
  const raw = typeof status === 'string' ? status.trim() : '';
  if (!raw) return '未知';
  const lower = raw.toLowerCase();
  if (lower.startsWith('unmapped:')) return `未映射状态(${raw.slice(9).trim() || '未知'})`;
  return STATUS_LABELS[lower] ?? raw;
}

export function formatScheduleStateLabel(state: string): string {
  const raw = typeof state === 'string' ? state.trim() : '';
  if (!raw) return '未排期';
  return SCHEDULE_STATE_LABELS[raw.toLowerCase()] ?? raw;
}

export type OwnerDocumentPortalProps = Readonly<{
  anchorRef?: React.RefObject<HTMLElement | null>;
  children: React.ReactNode;
}>;

export function OwnerDocumentPortal({ anchorRef, children }: OwnerDocumentPortalProps): React.ReactPortal | null {
  const hostEl = anchorRef?.current ?? null;
  const targetDoc = hostEl?.ownerDocument ?? (typeof document !== 'undefined' ? document : null);
  const targetBody = targetDoc?.body ?? null;
  if (!targetBody) return null;
  const theme =
    hostEl?.closest?.('[data-wn-theme]')?.getAttribute('data-wn-theme') ??
    targetDoc?.querySelector?.('[data-wn-theme]')?.getAttribute('data-wn-theme') ??
    'light';
  return createPortal(
    <div className="wn-v2-root" data-wn-theme={theme} style={{ display: 'contents', position: 'static', width: 'auto', height: 'auto', overflow: 'visible' }}>
      {children}
    </div>,
    targetBody
  );
}

export type CustomSelectOption<T extends string = string> = Readonly<{
  value: T; label: string; description?: string; disabled?: boolean;
}>;

export type CustomSelectProps<T extends string = string> = Readonly<{
  value: T; options: readonly CustomSelectOption<T>[]; onChange: (next: T) => void;
  label?: string; ariaLabel?: string; testId?: string; disabled?: boolean; className?: string;
}>;

type FloatingRect = Readonly<{ top: number; left: number; width: number; maxHeight: number }>;

export function CustomSelect<T extends string>({
  value, options, onChange, label, ariaLabel, testId, disabled = false, className
}: CustomSelectProps<T>): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [rect, setRect] = useState<FloatingRect | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const listboxId = useId();

  const selectedIndex = useMemo(() => Math.max(0, options.findIndex((o) => o.value === value)), [options, value]);
  const selectedOption = options[selectedIndex];

  const computeRect = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const win = el.ownerDocument?.defaultView ?? window;
    const below = Math.max(80, win.innerHeight - box.bottom - 12);
    const above = Math.max(80, box.top - 12);
    const est = Math.min(260, options.length * 34 + 12);
    const openUp = below < est && above > below;
    const maxHeight = Math.min(260, openUp ? above : below);
    const top = openUp ? Math.max(8, box.top - Math.min(est, maxHeight) - 6) : box.bottom + 6;
    const width = Math.max(box.width, 160);
    setRect({ top, left: Math.max(8, Math.min(box.left, win.innerWidth - width - 8)), width, maxHeight });
  }, [options.length]);

  useLayoutEffect(() => { if (open) { setActiveIndex(selectedIndex); computeRect(); } }, [open, selectedIndex, computeRect]);

  useEffect(() => {
    if (!open) return;
    const doc = triggerRef.current?.ownerDocument ?? document;
    const win = doc.defaultView ?? window;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node | null;
      if (!triggerRef.current?.contains(t) && !menuRef.current?.contains(t)) setOpen(false);
    };
    doc.addEventListener('mousedown', onDown, true);
    win.addEventListener('resize', computeRect);
    win.addEventListener('scroll', computeRect, true);
    return () => {
      doc.removeEventListener('mousedown', onDown, true);
      win.removeEventListener('resize', computeRect);
      win.removeEventListener('scroll', computeRect, true);
    };
  }, [open, computeRect]);

  const moveActive = useCallback((delta: number) => {
    if (!options.length) return;
    setActiveIndex((prev) => {
      for (let s = 1; s <= options.length; s++) {
        const next = (prev + delta * s + options.length) % options.length;
        if (!options[next]?.disabled) return next;
      }
      return prev;
    });
  }, [options]);

  const commitOption = useCallback((idx: number) => {
    const opt = options[idx];
    if (!opt || opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
    triggerRef.current?.focus();
  }, [onChange, options]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); if (!open) setOpen(true); else moveActive(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (!open) setOpen(true); else moveActive(-1); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (!open) setOpen(true); else commitOption(activeIndex); }
    else if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); triggerRef.current?.focus(); }
    else if (e.key === 'Tab' && open) { setOpen(false); }
  };

  return (
    <div className={className} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      {label ? <span style={{ fontSize: 12, color: 'var(--wn-text-secondary, #526072)', whiteSpace: 'nowrap' }}>{label}</span> : null}
      <button
        ref={triggerRef} type="button" role="combobox" aria-haspopup="listbox" aria-expanded={open}
        aria-controls={listboxId} aria-label={ariaLabel ?? label ?? '选择项'} data-testid={testId} disabled={disabled}
        onClick={() => !disabled && setOpen((v) => !v)} onKeyDown={handleKeyDown}
        style={{
          display: 'inline-flex', alignItems: 'center', justifyContent: 'space-between', gap: 7,
          minWidth: 96, height: 28, padding: '0 10px', borderRadius: 8,
          fontSize: 12.5, fontWeight: 500,
          border: open ? '1px solid var(--wn-accent-line, #a7d9cf)' : '1px solid var(--wn-border-strong, #dde4ec)',
          background: open ? 'var(--wn-accent-soft, #e7f5f2)' : 'var(--wn-bg-page, #ffffff)',
          color: open ? 'var(--wn-accent, #0b7a6b)' : 'var(--wn-text-body, #334155)',
          cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.55 : 1, whiteSpace: 'nowrap'
        }}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{selectedOption?.label ?? value}</span>
        <span aria-hidden="true" style={{ fontSize: 10, color: open ? 'var(--wn-accent, #0b7a6b)' : 'var(--wn-text-muted, #94a3b8)' }}>{open ? '▴' : '▾'}</span>
      </button>
      {open && rect ? (
        <OwnerDocumentPortal anchorRef={triggerRef}>
          <div
            ref={menuRef} id={listboxId} role="listbox" aria-label={ariaLabel ?? label ?? '选项列表'} onKeyDown={handleKeyDown}
            style={{
              position: 'fixed', top: rect.top, left: rect.left, minWidth: rect.width, maxHeight: rect.maxHeight,
              overflowY: 'auto', zIndex: 10050, padding: 5, borderRadius: 11,
              background: 'var(--wn-bg-page, #ffffff)', border: '1px solid var(--wn-border-strong, #dde4ec)',
              boxShadow: 'var(--wn-shadow-float, 0 12px 32px rgba(15,23,42,0.10), 0 2px 6px rgba(15,23,42,0.05))',
              color: 'var(--wn-text-primary, #111827)'
            }}
          >
            {options.map((opt, idx) => {
              const isSelected = opt.value === value;
              return (
                <button
                  key={opt.value} type="button" role="option" aria-selected={isSelected} disabled={opt.disabled}
                  onMouseEnter={() => setActiveIndex(idx)} onMouseDown={(e) => e.preventDefault()} onClick={() => commitOption(idx)}
                  style={{
                    display: 'flex', flexDirection: 'column', alignItems: 'flex-start', width: '100%',
                    padding: '6px 10px', borderRadius: 7, border: 'none', textAlign: 'left', fontSize: 12.5,
                    cursor: opt.disabled ? 'not-allowed' : 'pointer',
                    background: isSelected || idx === activeIndex ? 'var(--wn-accent-soft, #e7f5f2)' : 'transparent',
                    color: isSelected ? 'var(--wn-accent, #0b7a6b)' : 'var(--wn-text-primary, #111827)',
                    fontWeight: isSelected ? 600 : 400, opacity: opt.disabled ? 0.45 : 1
                  }}
                >
                  <span>{opt.label}</span>
                  {opt.description ? <span style={{ fontSize: 11, color: 'var(--wn-text-secondary, #526072)' }}>{opt.description}</span> : null}
                </button>
              );
            })}
          </div>
        </OwnerDocumentPortal>
      ) : null}
    </div>
  );
}

export type CopyChipProps = Readonly<{ value: string; label?: string; title?: string; testId?: string; className?: string }>;

export function CopyChip({ value, label, title, testId, className }: CopyChipProps): React.JSX.Element {
  const [copied, setCopied] = useState(false);
  const [hovered, setHovered] = useState(false);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current); }, []);

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const doc = btnRef.current?.ownerDocument ?? document;
    let ok = false;
    try { if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(value); ok = true; } } catch { ok = false; }
    if (!ok && doc?.body) {
      try {
        const ta = doc.createElement('textarea');
        ta.value = value;
        ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
        doc.body.appendChild(ta);
        ta.select();
        ok = doc.execCommand('copy');
        doc.body.removeChild(ta);
      } catch { ok = false; }
    }
    if (ok) {
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 1600);
    }
  };

  return (
    <button
      ref={btnRef} type="button" className={className} data-testid={testId}
      title={title ?? `复制 ${value}`} aria-label={copied ? '已复制' : `复制 ${label ?? value}`}
      onClick={handleCopy} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
      style={{
        display: 'inline-flex', alignItems: 'center', padding: '1px 5px', borderRadius: 5, fontSize: 11.5,
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontVariantNumeric: 'tabular-nums',
        cursor: 'pointer', lineHeight: '16px',
        border: copied ? '1px solid var(--wn-accent-line, #a7d9cf)' : '1px solid transparent',
        whiteSpace: 'nowrap', userSelect: 'text',
        background: copied ? 'var(--wn-accent-soft, #e7f5f2)' : hovered ? 'var(--wn-bg-subtle, #edf1f5)' : 'transparent',
        color: copied ? 'var(--wn-accent, #0b7a6b)' : hovered ? 'var(--wn-text-secondary, #526072)' : 'var(--wn-text-muted, #94a3b8)'
      }}
    >
      {copied ? '已复制 ✓' : (label ?? value)}
    </button>
  );
}

export type WorkModeGlyphProps = Readonly<{ mode: WorkMode; size?: number; className?: string }>;

export function WorkModeGlyph({ mode, size = 14, className }: WorkModeGlyphProps): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" className={className} aria-hidden="true" style={{ flexShrink: 0, display: 'inline-block', verticalAlign: 'middle' }}>
      <title>{WORK_MODE_LABELS[mode] ?? mode}</title>
      {mode === 'requirement' ? (
        <rect x="1.5" y="4" width="13" height="8" rx="4" fill="var(--wn-accent-soft, #e7f5f2)" stroke="var(--wn-accent, #0b7a6b)" strokeWidth="1.5" />
      ) : mode === 'incident-or-todo' ? (
        <polygon points="8,1.5 14.5,8 8,14.5 1.5,8" fill="var(--wn-mode-incident-bg, #e6eef4)" stroke="var(--wn-mode-incident, #3b6399)" strokeWidth="1.5" />
      ) : mode === 'tech-debt' ? (
        <rect x="1.8" y="4" width="12.4" height="8" rx="3" fill="none" stroke="var(--wn-mode-debt, #6b5b9e)" strokeWidth="1.5" strokeDasharray="3 2" />
      ) : (
        <path d="M2 3.5h8.2L14 8l-3.8 4.5H2L5.2 8 2 3.5Z" fill="var(--wn-accent-soft, #e7f5f2)" stroke="var(--wn-accent, #0b7a6b)" strokeWidth="1.5" strokeLinejoin="round" />
      )}
    </svg>
  );
}

export type EpistemicPillProps = Readonly<{ state: EpistemicState; staleSource?: boolean; className?: string }>;

export function EpistemicPill({ state, staleSource = false, className }: EpistemicPillProps): React.JSX.Element {
  const spec =
    state === 'blind'
      ? { text: '盲区', color: 'var(--wn-pain-danger, #c0392b)', bg: 'var(--wn-pain-danger-bg, #fdeceb)', border: '1px solid color-mix(in srgb, var(--wn-pain-danger, #c0392b) 26%, transparent)' }
      : state === 'drifted'
        ? { text: '偏离', color: 'var(--wn-pain-warning, #a14807)', bg: 'var(--wn-pain-warning-bg, #fef3e2)', border: staleSource ? '1px dotted color-mix(in srgb, var(--wn-pain-warning, #a14807) 44%, transparent)' : '1px solid color-mix(in srgb, var(--wn-pain-warning, #a14807) 26%, transparent)' }
        : staleSource
          ? { text: '陈旧', color: 'var(--wn-text-secondary, #526072)', bg: 'var(--wn-bg-subtle, #edf1f5)', border: '1px dotted var(--wn-border-strong, #dde4ec)' }
          : state === 'unknown'
            ? { text: '未知', color: 'var(--wn-text-secondary, #526072)', bg: 'var(--wn-bg-subtle, #edf1f5)', border: '1px solid var(--wn-border-hairline, #eaf0f5)' }
            : { text: '正常', color: 'var(--wn-accent, #0b7a6b)', bg: 'var(--wn-accent-soft, #e7f5f2)', border: '1px solid color-mix(in srgb, var(--wn-accent, #0b7a6b) 24%, transparent)' };
  return (
    <span
      className={className} data-epistemic={state} data-stale={staleSource ? 'true' : 'false'}
      title={staleSource ? `${spec.text}（关联数据源已过期/陈旧）` : `认知状态：${spec.text}`}
      style={{
        display: 'inline-flex', alignItems: 'center', padding: '1px 6px', borderRadius: 5,
        fontSize: 11, fontWeight: 600, lineHeight: '16px', whiteSpace: 'nowrap',
        color: spec.color, background: spec.bg, border: spec.border
      }}
    >
      {spec.text}
    </span>
  );
}

export type ContainerSearchBarProps = Readonly<{
  open: boolean; query: string; matchCount: number;
  onQueryChange: (next: string) => void; onClose: () => void; placeholder?: string;
}>;

export function ContainerSearchBar({
  open, query, matchCount, onQueryChange, onClose, placeholder = '搜索需求、任务、编号、状态或仓库… (Esc 关闭)'
}: ContainerSearchBarProps): React.JSX.Element | null {
  const inputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => { if (open) { inputRef.current?.focus(); inputRef.current?.select(); } }, [open]);
  if (!open) return null;
  return (
    <div
      role="search" data-testid="wn-container-search"
      style={{
        display: 'flex', alignItems: 'center', gap: 8, padding: '5px 10px', borderRadius: 10,
        background: 'var(--wn-bg-page, #ffffff)', border: '1px solid var(--wn-accent-line, #a7d9cf)',
        boxShadow: 'var(--wn-shadow-float, 0 8px 20px rgba(15,23,42,0.08))', color: 'var(--wn-text-primary, #111827)'
      }}
    >
      <input
        ref={inputRef} type="search" value={query} placeholder={placeholder} aria-label="在工作台内搜索"
        onChange={(e) => onQueryChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); onClose(); } }}
        style={{
          flex: 1, minWidth: 160, height: 28, padding: '0 10px', borderRadius: 7, fontSize: 12.5,
          border: '1px solid var(--wn-border-hairline, #eaf0f5)', outline: 'none',
          background: 'var(--wn-bg-rail, #f4f6f9)', color: 'var(--wn-text-primary, #111827)'
        }}
      />
      <span style={{ fontSize: 11.5, color: 'var(--wn-text-secondary, #526072)', whiteSpace: 'nowrap' }}>
        {query.trim() ? `${matchCount} 匹配` : 'Ctrl+F'}
      </span>
      {query ? <button type="button" onClick={() => onQueryChange('')} style={{ border: 'none', background: 'transparent', color: 'var(--wn-accent, #0b7a6b)', cursor: 'pointer', fontSize: 12, fontWeight: 500 }}>清除</button> : null}
      <button type="button" aria-label="关闭搜索栏" onClick={onClose} style={{ border: 'none', background: 'transparent', color: 'var(--wn-text-muted, #94a3b8)', cursor: 'pointer', fontSize: 13 }}>✕</button>
    </div>
  );
}
