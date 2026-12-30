/**
 * Layer 4 Track A: Unified WorkNerve v2 Design Tokens & Stylesheet (ADR-0008 v2).
 * Approved WorkNerve Emerald-Teal + Warm Paper palette (light & dark), Liquid Glass
 * Spotlight capsule tokens, 650-900px container queries, and reduced-motion rules.
 */

export const WORKNERVE_V2_STYLE_ID = 'worknerve-v2-tokens-css';

const DARK_THEME_HINTS = [
  'dark', 'night', 'midnight', 'obsidian', 'dracula', 'nord', 'monokai', 'dim', 'black', 'abyss'
] as const;

export function resolveDshThemeMode(themeId?: string | null): 'dark' | 'light' {
  if (typeof themeId !== 'string') return 'light';
  const normalized = themeId.trim().toLowerCase();
  if (!normalized || normalized.includes('light') || normalized.includes('day') || normalized.includes('paper')) {
    return 'light';
  }
  return DARK_THEME_HINTS.some((hint) => normalized.includes(hint)) ? 'dark' : 'light';
}

export const WORKNERVE_V2_TOKENS_CSS = `
.wn-v2-root,
.wn-v2-root[data-wn-theme="light"] {
  /* Approved WorkNerve Warm Paper Neutrals (Light) */
  --wn-bg-page: #ffffff; --wn-bg-canvas: #f8fafb; --wn-bg-rail: #f4f6f9;
  --wn-bg-surface: #ffffff; --wn-bg-elevated: #ffffff;
  --wn-bg-subtle: #edf1f5; --wn-bg-hover: #f3f6fa;
  --wn-border-hairline: #eaf0f5; --wn-border-strong: #dde4ec;
  --wn-grid-line: #eef2f6; --wn-weekend-bg: #f4f7fa;
  --wn-text-primary: #111827; --wn-text-body: #334155;
  --wn-text-secondary: #526072; --wn-text-muted: #94a3b8;

  /* Signature Emerald-Teal Accent & Decision A4 Forward Progress */
  --wn-accent: #0b7a6b; --wn-accent-active: #0c7a6b; --wn-accent-on: #ffffff;
  --wn-accent-soft: #e7f5f2; --wn-accent-line: #a7d9cf;
  --wn-a4-advance: #0b7a6b; --wn-a4-advance-bg: #e7f5f2;

  /* Orthogonal Work Modes (Calm cool spectrum; zero red/amber) */
  --wn-mode-requirement: #0b7a6b; --wn-mode-requirement-bg: #e7f5f2;
  --wn-mode-incident: #3b6399; --wn-mode-incident-bg: #edf3fa;
  --wn-mode-debt: #6b5b9e; --wn-mode-debt-bg: #f3f1fb;
  --wn-mode-release: #0c7a6b; --wn-mode-release-bg: #e7f5f2;

  /* Semantic Pain, Holiday, Makeup & Stale */
  --wn-pain-warning: #a14807; --wn-pain-warning-bg: #fef3e2;
  --wn-pain-danger: #c0392b; --wn-pain-danger-bg: #fdeceb;
  --wn-holiday-fg: #6b5b9e; --wn-holiday-bg: #f3f1fb;
  --wn-makeup-fg: #a14807; --wn-makeup-bg: #fef9ef;
  --wn-makeup-badge-bg: #fef9ef; --wn-makeup-badge-fg: #a14807;
  --wn-freeze-hatch-ink: rgba(51, 65, 85, 0.05);
  --wn-freeze-hatch: repeating-linear-gradient(-45deg, var(--wn-freeze-hatch-ink) 0 4px, transparent 4px 10px);
  --wn-stale-fg: #64748b; --wn-stale-border: #94a3b8; --wn-today-line: #0b7a6b;

  /* Timeline Bars */
  --wn-bar-past-bg: #e3e9ef; --wn-bar-past-border: #cfd8e3;
  --wn-bar-active-bg: #0c7a6b;
  --wn-bar-next-bg: #e7f5f2; --wn-bar-next-border: #a7d9cf;
  --wn-bar-future-bg: #ffffff; --wn-bar-future-border: #cbd5e1;

  /* Apple Liquid Glass Spotlight Capsule & Float Elevation */
  --wn-capsule-bg: rgba(255, 255, 255, 0.74);
  --wn-capsule-border: rgba(15, 23, 42, 0.08);
  --wn-capsule-highlight: inset 0 1px 0 rgba(255, 255, 255, 0.78);
  --wn-capsule-blur: blur(24px) saturate(180%);
  --wn-capsule-shadow: 0 10px 30px rgba(15, 23, 42, 0.09), 0 1px 3px rgba(15, 23, 42, 0.04);
  --wn-shadow-float: 0 12px 32px rgba(15, 23, 42, 0.10), 0 2px 6px rgba(15, 23, 42, 0.05);
  --wn-shadow-sm: 0 1px 2px rgba(15, 23, 42, 0.06);
  --wn-shadow-popover: var(--wn-shadow-float);

  /* Layout & Motion */
  --wn-topbar-height: 46px; --wn-ribbon-height: 36px; --wn-tree-width: 316px;
  --wn-capsule-safe-bottom: 92px;
  --wn-radius-sm: 6px; --wn-radius-md: 8px; --wn-radius-lg: 12px; --wn-radius-pill: 999px;
  --wn-transition-fast: 150ms cubic-bezier(0.2, 0, 0, 1);
  --wn-transition-flip: 280ms cubic-bezier(0.2, 0, 0, 1);
  --wn-ease-spring: cubic-bezier(0.22, 1, 0.36, 1);

  position: relative; display: flex; flex-direction: column;
  width: 100%; height: 100%; min-width: 0; min-height: 0; overflow: hidden; isolation: isolate;
  container-type: inline-size; container-name: wn-workbench; color-scheme: light;
  background: var(--wn-bg-page); color: var(--wn-text-primary);
  font-family: 'Segoe UI', 'Microsoft YaHei UI', 'PingFang SC', -apple-system, sans-serif;
  font-size: 13.5px; line-height: 1.45; font-variant-numeric: tabular-nums;
}

.wn-v2-root[data-wn-theme="dark"] {
  color-scheme: dark;
  --wn-bg-page: #161b22; --wn-bg-canvas: #11151b; --wn-bg-rail: #191f27;
  --wn-bg-surface: #161b22; --wn-bg-elevated: #1c222b;
  --wn-bg-subtle: #222933; --wn-bg-hover: #242c37;
  --wn-border-hairline: #232b36; --wn-border-strong: #2d3744;
  --wn-grid-line: #1f2731; --wn-weekend-bg: #171e27;
  --wn-text-primary: #eef3f8; --wn-text-body: #c3d0dd;
  --wn-text-secondary: #8b9db0; --wn-text-muted: #556577;

  --wn-accent: #45c4ab; --wn-accent-active: #1f7a6a; --wn-accent-on: #ffffff;
  --wn-accent-soft: #183430; --wn-accent-line: #2c685d;
  --wn-a4-advance: #45c4ab; --wn-a4-advance-bg: #183430;

  --wn-mode-requirement: #45c4ab; --wn-mode-requirement-bg: #183430;
  --wn-mode-incident: #8cb4f5; --wn-mode-incident-bg: #1b283a;
  --wn-mode-debt: #b89cf2; --wn-mode-debt-bg: #221f33;
  --wn-mode-release: #45c4ab; --wn-mode-release-bg: #183430;

  --wn-pain-warning: #f0a868; --wn-pain-warning-bg: #36271a;
  --wn-pain-danger: #f2847d; --wn-pain-danger-bg: #3c2225;
  --wn-holiday-fg: #b89cf2; --wn-holiday-bg: #221f33;
  --wn-makeup-fg: #f0a868; --wn-makeup-bg: #2b2418;
  --wn-makeup-badge-bg: #2b2418; --wn-makeup-badge-fg: #f0a868;
  --wn-freeze-hatch-ink: rgba(203, 213, 225, 0.05);
  --wn-stale-fg: #8b9db0; --wn-stale-border: #556577; --wn-today-line: #45c4ab;

  --wn-bar-past-bg: #26313d; --wn-bar-past-border: #344353;
  --wn-bar-active-bg: #1f7a6a;
  --wn-bar-next-bg: #183430; --wn-bar-next-border: #2c685d;
  --wn-bar-future-bg: #161b22; --wn-bar-future-border: #3a4858;

  --wn-capsule-bg: rgba(24, 30, 38, 0.72);
  --wn-capsule-border: rgba(255, 255, 255, 0.12);
  --wn-capsule-highlight: inset 0 1px 0 rgba(255, 255, 255, 0.10);
  --wn-capsule-shadow: 0 14px 38px rgba(0, 0, 0, 0.44), 0 1px 4px rgba(0, 0, 0, 0.28);
  --wn-shadow-float: 0 14px 40px rgba(0, 0, 0, 0.45), 0 2px 8px rgba(0, 0, 0, 0.25);
  --wn-shadow-sm: 0 1px 3px rgba(0, 0, 0, 0.24);
  --wn-shadow-popover: var(--wn-shadow-float);
}

.wn-head {
  flex: none; display: flex; align-items: center; gap: 8px; height: 46px; padding: 0 16px;
  box-sizing: border-box; background: var(--wn-bg-page); border-bottom: 1px solid var(--wn-border-hairline);
}
.wn-ribbon {
  flex: none; display: flex; align-items: center; gap: 8px; height: 36px; padding: 0 16px;
  box-sizing: border-box; background: var(--wn-bg-page); border-bottom: 1px solid var(--wn-border-strong);
}
.wn-topbar {
  flex: none; display: flex; align-items: center; gap: 8px; min-height: var(--wn-topbar-height);
  padding: 6px 14px; box-sizing: border-box; background: var(--wn-bg-page);
  border-bottom: 1px solid var(--wn-border-hairline);
}
.wn-logo {
  display: inline-grid; place-items: center; flex: none; width: 28px; height: 28px; border-radius: 8px;
  background: linear-gradient(145deg, #12957f, #0b7a6b); color: #ffffff;
  box-shadow: 0 1px 2px rgba(11, 122, 107, 0.24);
}
.wn-seg {
  display: inline-flex; align-items: center; gap: 2px; flex: none;
  background: var(--wn-bg-subtle); border-radius: 8px; padding: 3px;
}
.wn-seg > button {
  height: 24px; padding: 0 9px; border: 0; border-radius: 6px; background: transparent;
  color: var(--wn-text-secondary); font-size: 12px; font-weight: 500; cursor: pointer;
  transition: background var(--wn-transition-fast), color var(--wn-transition-fast), box-shadow var(--wn-transition-fast);
}
.wn-seg > button:hover { color: var(--wn-text-primary); }
.wn-seg > button[aria-pressed="true"] {
  background: var(--wn-bg-page); color: var(--wn-text-primary); font-weight: 600;
  box-shadow: var(--wn-shadow-sm), inset 0 0 0 1px var(--wn-border-hairline);
}

.wn-split-body { flex: 1 1 auto; display: flex; min-width: 0; min-height: 0; overflow: hidden; }
.wn-tree-pane {
  flex: 0 0 var(--wn-tree-width); width: var(--wn-tree-width); min-width: 0; min-height: 0;
  display: flex; flex-direction: column; overflow: hidden; padding-bottom: 0;
  background: var(--wn-bg-page); border-right: 1px solid var(--wn-border-strong);
  transition: width var(--wn-transition-fast), flex-basis var(--wn-transition-fast);
}
.wn-canvas-pane { position: relative; flex: 1 1 auto; min-width: 0; min-height: 0; overflow: hidden; background: var(--wn-bg-canvas); }
.wn-canvas-scroll { width: 100%; height: 100%; overflow: auto; box-sizing: border-box; padding-bottom: var(--wn-capsule-safe-bottom); }

.wn-row-action {
  opacity: 0.56; color: var(--wn-text-secondary); background: transparent; border: 1px solid transparent;
  border-radius: 6px; padding: 2px 7px; font-size: 11.5px; font-weight: 500; cursor: pointer; white-space: nowrap;
  transition: opacity var(--wn-transition-fast), color var(--wn-transition-fast),
    background var(--wn-transition-fast), border-color var(--wn-transition-fast);
}
[role="row"]:hover .wn-row-action, [role="row"]:focus-within .wn-row-action,
.wn-row-action:hover, .wn-row-action:focus-visible {
  opacity: 1; color: var(--wn-accent); background: var(--wn-accent-soft); border-color: var(--wn-accent-line);
}

.wn-capsule-glass {
  background: var(--wn-capsule-bg); backdrop-filter: var(--wn-capsule-blur);
  -webkit-backdrop-filter: var(--wn-capsule-blur); border: 1px solid var(--wn-capsule-border);
  box-shadow: var(--wn-capsule-highlight), var(--wn-capsule-shadow);
}
.wn-capsule-chips {
  opacity: 0; pointer-events: none; transform: translateY(4px);
  transition: opacity 180ms var(--wn-ease-spring), transform 180ms var(--wn-ease-spring);
}
.wn-bottom-capsule-wrap:is(:hover, :focus-within) .wn-capsule-chips,
.wn-capsule-chips[data-open="true"] { opacity: 1; pointer-events: auto; transform: translateY(0); }

.wn-capsule-dock {
  position: absolute; left: 0; right: 0; bottom: 0; z-index: 30; padding: 10px 14px 14px;
  background: var(--wn-capsule-bg); backdrop-filter: var(--wn-capsule-blur);
  -webkit-backdrop-filter: var(--wn-capsule-blur); border-top: 1px solid var(--wn-capsule-border);
  box-shadow: var(--wn-capsule-highlight), var(--wn-capsule-shadow);
}
.wn-stale { color: var(--wn-stale-fg); border: 1.5px dotted var(--wn-stale-border); filter: saturate(0.35); }
.wn-freeze { background-image: var(--wn-freeze-hatch); }
.wn-pain-danger { color: var(--wn-pain-danger); background: var(--wn-pain-danger-bg); }
.wn-pain-warning { color: var(--wn-pain-warning); background: var(--wn-pain-warning-bg); }

.wn-v2-root:has(.wn-tree-pane) { --wn-capsule-left: calc(var(--wn-tree-width, 316px) + 16px); }
@container wn-workbench (max-width: 900px) {
  .wn-v2-root, .wn-split-body, .wn-tree-pane { --wn-tree-width: 228px; }
  .wn-head, .wn-ribbon { gap: 6px; padding: 0 10px; }
  .wn-topbar { gap: 6px; padding: 4px 8px; }
}
@container wn-workbench (max-width: 720px) {
  .wn-v2-root:has(.wn-tree-pane) { --wn-capsule-left: 16px; }
}
@media (prefers-reduced-motion: reduce) {
  .wn-v2-root, .wn-v2-root * {
    animation-duration: 0.01ms !important; animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important; scroll-behavior: auto !important;
  }
}
`.trim();

export function ensureWorkNerveV2Styles(doc?: Document): void {
  const targetDoc = doc ?? (typeof document !== 'undefined' ? document : undefined);
  if (!targetDoc) return;
  const existing = targetDoc.getElementById(WORKNERVE_V2_STYLE_ID);
  if (existing) {
    if (existing.textContent !== WORKNERVE_V2_TOKENS_CSS) existing.textContent = WORKNERVE_V2_TOKENS_CSS;
    return;
  }
  const styleEl = targetDoc.createElement('style');
  styleEl.id = WORKNERVE_V2_STYLE_ID;
  styleEl.textContent = WORKNERVE_V2_TOKENS_CSS;
  (targetDoc.head ?? targetDoc.documentElement)?.appendChild(styleEl);
}
