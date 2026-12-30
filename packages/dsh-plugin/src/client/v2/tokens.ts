/**
 * Layer 4 Track A: Unified WorkNerve v2 Design Tokens & Stylesheet (ADR-0008 v2).
 * WorkNerve Emerald-Teal + Warm Paper palette (light & dark), single 44px calm header,
 * full-width layered stage, morphing Apple Liquid Glass Omni-Island, reduced-motion rules.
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
  --wn-bg-page: #ffffff; --wn-bg-canvas: #f8fafb; --wn-bg-rail: #f4f6f9;
  --wn-bg-surface: #ffffff; --wn-bg-elevated: #ffffff;
  --wn-bg-subtle: #edf1f5; --wn-bg-hover: #f3f6fa;
  --wn-border-hairline: #eaf0f5; --wn-border-strong: #dde4ec;
  --wn-grid-line: #eef2f6; --wn-weekend-bg: #f4f7fa;
  --wn-text-primary: #111827; --wn-text-body: #334155;
  --wn-text-secondary: #526072; --wn-text-muted: #94a3b8;

  --wn-accent: #0b7a6b; --wn-accent-active: #0c7a6b; --wn-accent-on: #ffffff;
  --wn-accent-soft: #e7f5f2; --wn-accent-line: #a7d9cf;
  --wn-a4-advance: #0b7a6b; --wn-a4-advance-bg: #e7f5f2;

  --wn-mode-requirement: #0b7a6b; --wn-mode-requirement-bg: #e7f5f2;
  --wn-mode-incident: #3b6399; --wn-mode-incident-bg: #edf3fa;
  --wn-mode-debt: #6b5b9e; --wn-mode-debt-bg: #f3f1fb;
  --wn-mode-release: #0c7a6b; --wn-mode-release-bg: #e7f5f2;

  --wn-pain-warning: #a14807; --wn-pain-warning-bg: #fef3e2;
  --wn-pain-danger: #c0392b; --wn-pain-danger-bg: #fdeceb;
  --wn-holiday-fg: #6b5b9e; --wn-holiday-bg: #f3f1fb;
  --wn-makeup-fg: #a14807; --wn-makeup-bg: #fef9ef;
  --wn-makeup-badge-bg: #fef9ef; --wn-makeup-badge-fg: #a14807;
  --wn-freeze-hatch-ink: rgba(51, 65, 85, 0.05);
  --wn-freeze-hatch: repeating-linear-gradient(-45deg, var(--wn-freeze-hatch-ink) 0 4px, transparent 4px 10px);
  --wn-stale-fg: #64748b; --wn-stale-border: #94a3b8; --wn-today-line: #0b7a6b;

  --wn-bar-past-bg: #e3e9ef; --wn-bar-past-border: #cfd8e3;
  --wn-bar-active-bg: #0c7a6b;
  --wn-bar-next-bg: #e7f5f2; --wn-bar-next-border: #a7d9cf;
  --wn-bar-future-bg: #ffffff; --wn-bar-future-border: #cbd5e1;

  --wn-capsule-bg: rgba(255, 255, 255, 0.74);
  --wn-capsule-border: rgba(15, 23, 42, 0.08);
  --wn-capsule-highlight: inset 0 1px 0 rgba(255, 255, 255, 0.78);
  --wn-capsule-blur: blur(24px) saturate(180%);
  --wn-capsule-shadow: 0 10px 30px rgba(15, 23, 42, 0.09), 0 1px 3px rgba(15, 23, 42, 0.04);
  --wn-shadow-float: 0 12px 32px rgba(15, 23, 42, 0.10), 0 2px 6px rgba(15, 23, 42, 0.05);
  --wn-shadow-sm: 0 1px 2px rgba(15, 23, 42, 0.06);
  --wn-shadow-popover: var(--wn-shadow-float);

  --wn-topbar-height: 44px; --wn-capsule-safe-bottom: 84px;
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
  flex: none; display: flex; align-items: center; gap: 10px; height: 44px; padding: 0 18px;
  box-sizing: border-box; background: var(--wn-bg-page); border-bottom: 1px solid var(--wn-border-hairline);
}
.wn-head-trigger {
  display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 10px;
  border: 1px solid transparent; border-radius: 7px; background: transparent;
  color: var(--wn-text-secondary); font-size: 12.5px; font-weight: 500; cursor: pointer; white-space: nowrap;
  transition: background var(--wn-transition-fast), color var(--wn-transition-fast);
}
.wn-head-trigger:hover, .wn-head-trigger:focus-visible, .wn-head-trigger[aria-expanded="true"] {
  background: var(--wn-bg-subtle); color: var(--wn-text-primary); outline: none;
}
.wn-logo {
  display: inline-grid; place-items: center; flex: none; width: 26px; height: 26px; border-radius: 7px;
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

.wn-stage {
  position: relative; flex: 1; min-width: 0; min-height: 0; overflow: hidden;
  background: var(--wn-bg-canvas);
}

.wn-island {
  background: var(--wn-capsule-bg); backdrop-filter: blur(24px) saturate(180%);
  -webkit-backdrop-filter: blur(24px) saturate(180%); border: 1px solid var(--wn-capsule-border);
  border-radius: 22px; box-shadow: var(--wn-capsule-highlight), var(--wn-capsule-shadow); overflow: hidden;
  transition: max-width 220ms cubic-bezier(0.22, 1, 0.36, 1), border-radius 220ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 220ms ease;
}
.wn-island[data-expanded="false"] { max-width: 420px; }
.wn-island[data-expanded="true"] { max-width: 540px; border-radius: 20px; }
.wn-island input:focus { outline: none; }
.wn-island-divider { height: 1px; background: var(--wn-border-hairline); margin: 0 14px; }
.wn-island-action {
  display: inline-flex; align-items: center; gap: 4px; height: 26px; padding: 0 9px;
  border: none; border-radius: 7px; background: transparent; color: var(--wn-text-secondary);
  font-size: 12px; font-weight: 500; cursor: pointer; white-space: nowrap;
  transition: background var(--wn-transition-fast), color var(--wn-transition-fast);
}
.wn-island-action:hover, .wn-island-action:focus-visible { background: var(--wn-bg-subtle); color: var(--wn-text-primary); outline: none; }
.wn-island-action[data-active="true"], .wn-island-action[aria-pressed="true"] {
  background: var(--wn-accent-soft); color: var(--wn-accent); font-weight: 600;
}

.wn-capsule-glass {
  background: var(--wn-capsule-bg); backdrop-filter: var(--wn-capsule-blur);
  -webkit-backdrop-filter: var(--wn-capsule-blur); border: 1px solid var(--wn-capsule-border);
  box-shadow: var(--wn-capsule-highlight), var(--wn-capsule-shadow);
}
.wn-stale { color: var(--wn-stale-fg); border: 1.5px dotted var(--wn-stale-border); filter: saturate(0.35); }
.wn-freeze { background-image: var(--wn-freeze-hatch); }
.wn-pain-danger { color: var(--wn-pain-danger); background: var(--wn-pain-danger-bg); }
.wn-pain-warning { color: var(--wn-pain-warning); background: var(--wn-pain-warning-bg); }

@container wn-workbench (max-width: 900px) { .wn-head { gap: 6px; padding: 0 12px; } }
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
