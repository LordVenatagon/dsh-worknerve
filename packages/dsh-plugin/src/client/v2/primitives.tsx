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
    const est = Math.min(260, options.length * 32 + 10);
    const openUp = below < est && above > below;
    const maxHeight = Math.min(260, openUp ? above : below);
    const top = openUp ? Math.max(8, box.top - Math.min(est, maxHeight) - 4) : box.bottom + 4;
    const width = Math.max(box.width, 156);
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
      {label ? <span style={{ fontSize: 12, color: 'var(--wn-text-muted, #526277)', whiteSpace: 'nowrap' }}>{label}</span> : null}
      <button
        ref={triggerRef} type="button" role="combobox" aria-haspopup="listbox" aria-expanded={open}
        aria-controls={listboxId} aria-label={ariaLabel ?? label ?? '选择项'} data-testid={testId} disabled={disabled}
        onClick={() => !disabled && setOpen((v) => !v)} onKeyDown={handleKeyDown}
        style={{
          display: 'inline-flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
          minWidth: 108, height: 30, padding: '0 10px', borderRadius: 'var(--wn-radius-sm, 6px)',
          fontSize: 12, fontWeight: 500, border: '1px solid var(--wn-border-hairline, #d4dce6)',
          background: 'var(--wn-bg-elevated, #ffffff)', color: 'var(--wn-text-primary, #0f172a)',
          cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.55 : 1
        }}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{selectedOption?.label ?? value}</span>
        <span aria-hidden="true" style={{ fontSize: 10, opacity: 0.75 }}>{open ? '▴' : '▾'}</span>
      </button>
      {open && rect ? (
        <OwnerDocumentPortal anchorRef={triggerRef}>
          <div
            ref={menuRef} id={listboxId} role="listbox" aria-label={ariaLabel ?? label ?? '选项列表'} onKeyDown={handleKeyDown}
            style={{
              position: 'fixed', top: rect.top, left: rect.left, minWidth: rect.width, maxHeight: rect.maxHeight,
              overflowY: 'auto', zIndex: 10050, padding: 4, borderRadius: 8,
              background: 'var(--wn-bg-elevated, #ffffff)', border: '1px solid var(--wn-border-strong, #9fb0c5)',
              boxShadow: 'var(--wn-shadow-popover, 0 12px 32px rgba(15,23,42,0.18))', color: 'var(--wn-text-primary, #0f172a)'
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
                    padding: '6px 9px', borderRadius: 5, border: 'none', textAlign: 'left', fontSize: 12,
                    cursor: opt.disabled ? 'not-allowed' : 'pointer',
                    background: idx === activeIndex ? 'var(--wn-accent-soft, rgba(29,78,216,0.12))' : 'transparent',
                    color: isSelected ? 'var(--wn-accent, #1d4ed8)' : 'var(--wn-text-primary, #0f172a)',
                    fontWeight: isSelected ? 600 : 400, opacity: opt.disabled ? 0.45 : 1
                  }}
                >
                  <span>{opt.label}</span>
                  {opt.description ? <span style={{ fontSize: 11, color: 'var(--wn-text-muted, #526277)' }}>{opt.description}</span> : null}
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
      title={title ?? `复制 ${value}`} aria-label={copied ? '已复制' : `复制 ${label ?? value}`} onClick={handleCopy}
      style={{
        display: 'inline-flex', alignItems: 'center', padding: '1px 6px', borderRadius: 4, fontSize: 11,
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', cursor: 'pointer',
        border: '1px solid var(--wn-border-hairline, #d4dce6)', whiteSpace: 'nowrap', userSelect: 'text',
        background: copied ? 'var(--wn-a4-advance-bg, #ddf4f1)' : 'var(--wn-bg-subtle, #eef2f7)',
        color: copied ? 'var(--wn-a4-advance, #0d7a6f)' : 'var(--wn-text-secondary, #334155)'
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
        <rect x="1.5" y="4" width="13" height="8" rx="4" fill="var(--wn-mode-requirement-bg, #e8eefc)" stroke="var(--wn-mode-requirement, #2c52b8)" strokeWidth="1.6" />
      ) : mode === 'incident-or-todo' ? (
        <polygon points="8,1.5 14.5,8 8,14.5 1.5,8" fill="var(--wn-mode-incident-bg, #e6eef4)" stroke="var(--wn-mode-incident, #3d5a73)" strokeWidth="1.6" />
      ) : mode === 'tech-debt' ? (
        <rect x="1.8" y="4" width="12.4" height="8" rx="3" fill="none" stroke="var(--wn-mode-debt, #5e44a8)" strokeWidth="1.6" strokeDasharray="3 2" />
      ) : (
        <path d="M2 3.5h8.2L14 8l-3.8 4.5H2L5.2 8 2 3.5Z" fill="var(--wn-mode-release-bg, #e2f4f5)" stroke="var(--wn-mode-release, #0b6e78)" strokeWidth="1.5" strokeLinejoin="round" />
      )}
    </svg>
  );
}

export type EpistemicPillProps = Readonly<{ state: EpistemicState; staleSource?: boolean; className?: string }>;

export function EpistemicPill({ state, staleSource = false, className }: EpistemicPillProps): React.JSX.Element {
  const spec =
    state === 'blind'
      ? { text: '盲区', color: 'var(--wn-pain-danger, #be123c)', bg: 'var(--wn-pain-danger-bg, #ffe4e8)', border: '1px solid var(--wn-pain-danger, #be123c)' }
      : state === 'drifted'
        ? { text: '偏离', color: 'var(--wn-pain-warning, #a15206)', bg: 'var(--wn-pain-warning-bg, #fef0d8)', border: staleSource ? '1.5px dotted var(--wn-pain-warning, #a15206)' : '1px solid var(--wn-pain-warning, #a15206)' }
        : staleSource
          ? { text: '陈旧', color: 'var(--wn-stale-fg, #64748b)', bg: 'var(--wn-bg-subtle, #eef2f7)', border: '1.5px dotted var(--wn-stale-border, #8a99ad)' }
          : state === 'unknown'
            ? { text: '未知', color: 'var(--wn-text-muted, #526277)', bg: 'var(--wn-bg-subtle, #eef2f7)', border: '1px solid var(--wn-border-hairline, #d4dce6)' }
            : { text: '正常', color: 'var(--wn-a4-advance, #0d7a6f)', bg: 'var(--wn-a4-advance-bg, #ddf4f1)', border: '1px solid var(--wn-a4-advance, #0d7a6f)' };
  return (
    <span
      className={className} data-epistemic={state} data-stale={staleSource ? 'true' : 'false'}
      title={staleSource ? `${spec.text}（关联数据源已过期/陈旧）` : `认知状态：${spec.text}`}
      style={{
        display: 'inline-flex', alignItems: 'center', padding: '1px 7px', borderRadius: 999,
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
  open, query, matchCount, onQueryChange, onClose, placeholder = '搜索标题、编号、状态或仓库… (Esc 关闭)'
}: ContainerSearchBarProps): React.JSX.Element | null {
  const inputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => { if (open) { inputRef.current?.focus(); inputRef.current?.select(); } }, [open]);
  if (!open) return null;
  return (
    <div
      role="search" data-testid="wn-container-search"
      style={{
        display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', borderRadius: 8,
        background: 'var(--wn-bg-elevated, #ffffff)', border: '1px solid var(--wn-border-strong, #9fb0c5)',
        boxShadow: 'var(--wn-shadow-popover, 0 8px 20px rgba(15,23,42,0.16))', color: 'var(--wn-text-primary, #0f172a)'
      }}
    >
      <input
        ref={inputRef} type="search" value={query} placeholder={placeholder} aria-label="在工作台内搜索"
        onChange={(e) => onQueryChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); onClose(); } }}
        style={{
          flex: 1, minWidth: 180, height: 26, padding: '0 8px', borderRadius: 5, fontSize: 12,
          border: '1px solid var(--wn-border-hairline, #d4dce6)',
          background: 'var(--wn-bg-surface, #ffffff)', color: 'var(--wn-text-primary, #0f172a)'
        }}
      />
      <span style={{ fontSize: 11, color: 'var(--wn-text-muted, #526277)', whiteSpace: 'nowrap' }}>
        {query.trim() ? `${matchCount} 匹配` : 'Ctrl+F'}
      </span>
      {query ? <button type="button" onClick={() => onQueryChange('')} style={{ border: 'none', background: 'transparent', color: 'var(--wn-text-muted, #526277)', cursor: 'pointer', fontSize: 12 }}>清除</button> : null}
      <button type="button" aria-label="关闭搜索栏" onClick={onClose} style={{ border: 'none', background: 'transparent', color: 'var(--wn-text-muted, #526277)', cursor: 'pointer', fontSize: 13 }}>✕</button>
    </div>
  );
}
