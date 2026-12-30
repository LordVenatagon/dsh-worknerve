/**
 * Layer 4 Track A: Unified WorkNerve v2 Design Tokens & Stylesheet (ADR-0008 v2).
 * Links DSH light/dark themes, WCAG AA & deuteranopia-safe palette, 650-900px
 * container queries, Decision A1 frosted bottom capsule, and reduced-motion rules.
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
.wn-v2-root {
  /* Neutrals (Light / WCAG AA >= 4.5:1) */
  --wn-bg-canvas: #f7f9fc; --wn-bg-surface: #ffffff; --wn-bg-elevated: #ffffff;
  --wn-bg-subtle: #eef2f7; --wn-bg-hover: #e5ebf3;
  --wn-border-hairline: #d4dce6; --wn-border-strong: #9fb0c5;
  --wn-text-primary: #0f172a; --wn-text-secondary: #334155; --wn-text-muted: #526277;

  /* Orthogonal Work Modes (Deuteranopia-safe cool spectrum; ZERO red/amber) */
  --wn-mode-requirement: #2c52b8; --wn-mode-requirement-bg: #e8eefc;
  --wn-mode-incident: #3d5a73; --wn-mode-incident-bg: #e6eef4;
  --wn-mode-debt: #5e44a8; --wn-mode-debt-bg: #f0ecfb;
  --wn-mode-release: #0b6e78; --wn-mode-release-bg: #e2f4f5;

  /* Accent & Decision A4 Forward Progress */
  --wn-accent: #1d4ed8; --wn-accent-soft: rgba(29, 78, 216, 0.12);
  --wn-a4-advance: #0d7a6f; --wn-a4-advance-bg: #ddf4f1;

  /* Pain / Drift EXCLUSIVELY (WCAG AA + luminance-distinct) */
  --wn-pain-danger: #be123c; --wn-pain-danger-bg: #ffe4e8;
  --wn-pain-warning: #a15206; --wn-pain-warning-bg: #fef0d8;

  /* Calendar Freeze (4-8% neutral hatch), Holiday, Makeup & Stale */
  --wn-freeze-hatch-ink: rgba(51, 65, 85, 0.07);
  --wn-freeze-hatch: repeating-linear-gradient(
    -45deg, var(--wn-freeze-hatch-ink) 0 4px, transparent 4px 10px
  );
  --wn-holiday-bg: rgba(100, 116, 139, 0.08);
  --wn-makeup-badge-bg: #e2e8f0; --wn-makeup-badge-fg: #1e293b;
  --wn-stale-fg: #64748b; --wn-stale-border: #8a99ad; --wn-today-line: #1d4ed8;

  /* Frosted-Glass Full-Width Bottom Capsule (Maintainer Decision A1) */
  --wn-capsule-bg: rgba(255, 255, 255, 0.78);
  --wn-capsule-border: rgba(15, 23, 42, 0.14);
  --wn-capsule-shadow: 0 -8px 28px rgba(15, 23, 42, 0.09);

  /* Layout & Motion */
  --wn-topbar-height: 56px; --wn-tree-width: 280px; --wn-capsule-safe-bottom: 108px;
  --wn-radius-sm: 6px; --wn-radius-md: 10px; --wn-radius-pill: 999px;
  --wn-shadow-popover: 0 12px 32px rgba(15, 23, 42, 0.14), 0 2px 6px rgba(15, 23, 42, 0.08);
  --wn-transition-fast: 150ms cubic-bezier(0.2, 0, 0, 1);
  --wn-transition-flip: 280ms cubic-bezier(0.2, 0, 0, 1);

  position: relative; display: flex; flex-direction: column;
  width: 100%; height: 100%; min-width: 0; min-height: 0; overflow: hidden; isolation: isolate;
  container-type: inline-size; container-name: wn-workbench; color-scheme: light;
  background: var(--wn-bg-canvas); color: var(--wn-text-primary);
  font: 13.5px/1.45 'Segoe UI', 'Microsoft YaHei UI', 'PingFang SC', 'Noto Sans SC', system-ui, sans-serif;
  font-variant-numeric: tabular-nums;
}

.wn-v2-root[data-wn-theme="dark"] {
  color-scheme: dark;
  --wn-bg-canvas: #0f141c; --wn-bg-surface: #151c26; --wn-bg-elevated: #1b2431;
  --wn-bg-subtle: #1e2836; --wn-bg-hover: #263244;
  --wn-border-hairline: #2c394b; --wn-border-strong: #4a5d75;
  --wn-text-primary: #edf2f8; --wn-text-secondary: #c5d2e0; --wn-text-muted: #93a6bc;

  --wn-mode-requirement: #7aa7ff; --wn-mode-requirement-bg: #1a2944;
  --wn-mode-incident: #8fb4d0; --wn-mode-incident-bg: #1b2a37;
  --wn-mode-debt: #b69ef5; --wn-mode-debt-bg: #27203f;
  --wn-mode-release: #49c6b8; --wn-mode-release-bg: #133135;

  --wn-accent: #6ea8fe; --wn-accent-soft: rgba(110, 168, 254, 0.16);
  --wn-a4-advance: #4fd1c5; --wn-a4-advance-bg: #133535;
  --wn-pain-danger: #fb7185; --wn-pain-danger-bg: #3b1721;
  --wn-pain-warning: #f5b856; --wn-pain-warning-bg: #382711;

  --wn-freeze-hatch-ink: rgba(203, 213, 225, 0.06);
  --wn-holiday-bg: rgba(148, 163, 184, 0.09);
  --wn-makeup-badge-bg: #283548; --wn-makeup-badge-fg: #e2e8f0;
  --wn-stale-fg: #8c9db0; --wn-stale-border: #607287; --wn-today-line: #6ea8fe;

  --wn-capsule-bg: rgba(17, 23, 33, 0.78);
  --wn-capsule-border: rgba(226, 232, 240, 0.16);
  --wn-capsule-shadow: 0 -10px 32px rgba(0, 0, 0, 0.45);
  --wn-shadow-popover: 0 16px 40px rgba(0, 0, 0, 0.52), 0 2px 8px rgba(0, 0, 0, 0.32);
}

.wn-topbar {
  flex: none; display: flex; align-items: center; gap: 8px;
  min-height: var(--wn-topbar-height); max-height: 74px; padding: 6px 12px;
  background: var(--wn-bg-surface); border-bottom: 1px solid var(--wn-border-hairline);
}

.wn-split-body {
  flex: 1 1 auto; display: flex; min-width: 0; min-height: 0; overflow: hidden;
}

.wn-tree-pane {
  flex: 0 0 var(--wn-tree-width); width: var(--wn-tree-width); min-width: 0; min-height: 0;
  display: flex; flex-direction: column; overflow: hidden; padding-bottom: 0;
  background: var(--wn-bg-surface); border-right: 1px solid var(--wn-border-hairline);
  transition: width var(--wn-transition-fast), flex-basis var(--wn-transition-fast);
}

.wn-canvas-pane {
  position: relative; flex: 1 1 auto; min-width: 0; min-height: 0;
  overflow: hidden; background: var(--wn-bg-canvas);
}

.wn-canvas-scroll {
  width: 100%; height: 100%; overflow: auto; box-sizing: border-box;
  padding-bottom: 108px;
}

.wn-capsule-dock {
  position: absolute; left: 0; right: 0; bottom: 0; z-index: 30;
  padding: 10px 14px 12px;
  background: var(--wn-capsule-bg);
  backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px);
  border-top: 1px solid var(--wn-capsule-border);
  box-shadow: var(--wn-capsule-shadow);
}

.wn-stale { color: var(--wn-stale-fg); border: 1.5px dotted var(--wn-stale-border); filter: saturate(0.35); }
.wn-freeze { background-image: var(--wn-freeze-hatch); }
.wn-pain-danger { color: var(--wn-pain-danger); background: var(--wn-pain-danger-bg); }
.wn-pain-warning { color: var(--wn-pain-warning); background: var(--wn-pain-warning-bg); }

@container wn-workbench (max-width: 900px) {
  .wn-v2-root, .wn-split-body, .wn-tree-pane { --wn-tree-width: 210px; }
  .wn-topbar { gap: 6px; padding: 4px 8px; }
  .wn-capsule-dock { padding: 8px 10px 10px; }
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
