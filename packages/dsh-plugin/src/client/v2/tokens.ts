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
  --wn-bg-page: #ffffff; --wn-bg-canvas: #ffffff; --wn-bg-rail: #f4f6f9;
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

  --wn-capsule-bg: rgba(255, 255, 255, 0.92);
  --wn-capsule-border: rgba(15, 23, 42, 0.095);
  --wn-capsule-rim: 0 0 0 0 transparent;
  --wn-capsule-highlight: inset 0 1px 0 rgba(255, 255, 255, 0.82);
  --wn-capsule-blur: blur(28px) saturate(200%);
  --wn-capsule-shadow: 0 4px 16px rgba(15, 23, 42, 0.06), 0 1px 2px rgba(15, 23, 42, 0.04);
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
  --wn-bg-page: #141920; --wn-bg-canvas: #0f1318; --wn-bg-rail: #12171e;
  --wn-bg-surface: #141920; --wn-bg-elevated: #1c222b;
  --wn-bg-subtle: #222933; --wn-bg-hover: #242c37;
  --wn-border-hairline: #232b36; --wn-border-strong: #2d3744;
  --wn-grid-line: #1f2731; --wn-weekend-bg: rgba(255, 255, 255, 0.022);
  --wn-text-primary: #eef3f8; --wn-text-body: #c3d0dd;
  --wn-text-secondary: #a0b2c4; --wn-text-muted: #8395a8;

  --wn-accent: #45c4ab; --wn-accent-active: #1f7a6a; --wn-accent-on: #ffffff;
  --wn-accent-soft: #183430; --wn-accent-line: #2c685d;
  --wn-a4-advance: #45c4ab; --wn-a4-advance-bg: #183430;

  --wn-mode-requirement: #45c4ab; --wn-mode-requirement-bg: #183430;
  --wn-mode-incident: #8cb4f5; --wn-mode-incident-bg: #1b283a;
  --wn-mode-debt: #b89cf2; --wn-mode-debt-bg: #221f33;
  --wn-mode-release: #45c4ab; --wn-mode-release-bg: #183430;

  --wn-pain-warning: #f0a868; --wn-pain-warning-bg: #36271a;
  --wn-pain-danger: #f2847d; --wn-pain-danger-bg: #3c2225;
  --wn-holiday-fg: #b89cf2; --wn-holiday-bg: rgba(167, 139, 250, 0.068);
  --wn-makeup-fg: #f0a868; --wn-makeup-bg: #2b2418;
  --wn-makeup-badge-bg: #2b2418; --wn-makeup-badge-fg: #f0a868;
  --wn-freeze-hatch-ink: rgba(203, 213, 225, 0.05);
  --wn-stale-fg: #8b9db0; --wn-stale-border: #556577; --wn-today-line: #45c4ab;

  --wn-bar-past-bg: #26313d; --wn-bar-past-border: #344353;
  --wn-bar-active-bg: #1f7a6a;
  --wn-bar-next-bg: #183430; --wn-bar-next-border: #2c685d;
  --wn-bar-future-bg: #141920; --wn-bar-future-border: #3a4858;

  --wn-capsule-bg: rgba(28, 34, 44, 0.88);
  --wn-capsule-border: rgba(255, 255, 255, 0.11);
  --wn-capsule-rim: 0 0 0 0 transparent;
  --wn-capsule-highlight: inset 0 1px 0 rgba(255, 255, 255, 0.08);
  --wn-capsule-shadow: 0 12px 32px rgba(0, 0, 0, 0.52), 0 2px 6px rgba(0, 0, 0, 0.35);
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
.wn-head-sep { width: 1px; height: 14px; background: var(--wn-border-strong); flex: none; margin: 0 2px; }
.wn-head-back {
  display: inline-flex; align-items: center; gap: 4px; height: 24px; padding: 0 7px; border: 0; border-radius: 6px;
  background: transparent; color: var(--wn-text-secondary); font-size: 12.5px; font-weight: 500; cursor: pointer; white-space: nowrap;
  transition: background var(--wn-transition-fast), color var(--wn-transition-fast);
}
.wn-head-back:hover, .wn-head-back:focus-visible { background: var(--wn-accent-soft); color: var(--wn-accent); outline: none; }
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
.wn-tree-row {
  transition: top 240ms cubic-bezier(0.22, 1, 0.36, 1), height 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease;
}

@keyframes wn-leaf-enter { from { opacity: 0; transform: translateY(12px) scale(0.986); } to { opacity: 1; transform: translateY(0) scale(1); } }
@keyframes wn-leaf-exit { from { opacity: 1; transform: translateY(0) scale(1); } to { opacity: 0; transform: translateY(10px) scale(0.986); } }
@keyframes wn-stage-return { from { opacity: 0.76; transform: scale(1.012); } to { opacity: 1; transform: scale(1); } }
@keyframes wn-pop-in { from { opacity: 0; transform: translateY(-5px) scale(0.975); } to { opacity: 1; transform: translateY(0) scale(1); } }
@keyframes wn-pop-in-cx { from { opacity: 0; transform: translateX(-50%) translateY(5px) scale(0.975); } to { opacity: 1; transform: translateX(-50%) translateY(0) scale(1); } }
@keyframes wn-modal-in { from { opacity: 0; transform: translateY(10px) scale(0.972); } to { opacity: 1; transform: translateY(0) scale(1); } }
@keyframes wn-backdrop-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes wn-island-reveal { from { opacity: 0; transform: translateY(5px); } to { opacity: 1; transform: translateY(0); } }
@keyframes wn-strand-enter { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
@keyframes wn-drop-draw { from { stroke-dashoffset: 1; opacity: 0.15; } to { stroke-dashoffset: 0; } }
@keyframes wn-scan-pulse { 0%, 100% { opacity: 0.4; transform: scale(0.88); } 50% { opacity: 1; transform: scale(1.08); } }

.wn-vleaf-enter { animation: wn-leaf-enter 230ms var(--wn-ease-spring) both; }
.wn-vleaf-exit { animation: wn-leaf-exit 150ms var(--wn-ease-spring) forwards; pointer-events: none; }
.wn-stage-return { animation: wn-stage-return 210ms var(--wn-ease-spring) both; }
.wn-pop-in { animation: wn-pop-in 170ms var(--wn-ease-spring) both; }
.wn-modal-in { animation: wn-modal-in 210ms var(--wn-ease-spring) both; }
.wn-backdrop-in { animation: wn-backdrop-in 170ms ease-out both; }
.wn-island-reveal { animation: wn-island-reveal 170ms var(--wn-ease-spring) both; }
.wn-strand-anim { animation: wn-strand-enter 220ms var(--wn-ease-spring) both; }
.wn-drop-anim { animation: wn-drop-draw 320ms var(--wn-ease-spring) both; }
.wn-scan-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: var(--wn-accent); animation: wn-scan-pulse 1.4s ease-in-out infinite; flex-shrink: 0; }

.wn-island {
  background: var(--wn-capsule-bg); backdrop-filter: blur(28px) saturate(200%);
  -webkit-backdrop-filter: blur(28px) saturate(200%); border: 1px solid var(--wn-capsule-border);
  border-radius: 999px; box-shadow: var(--wn-capsule-rim), var(--wn-capsule-highlight), var(--wn-capsule-shadow); overflow: hidden;
  transition: max-width 220ms cubic-bezier(0.22, 1, 0.36, 1), border-radius 220ms cubic-bezier(0.22, 1, 0.36, 1), border-color 180ms ease, box-shadow 220ms ease;
}
.wn-island[data-expanded="false"] { max-width: 340px; border-radius: 999px; }
.wn-island[data-expanded="true"] { max-width: 490px; border-radius: 18px; }
.wn-island[data-expanded="true"]:not(:focus-within) {
  border-color: var(--wn-capsule-border);
  box-shadow: var(--wn-capsule-highlight), var(--wn-shadow-float);
}
.wn-island:focus-within {
  border-color: var(--wn-accent-line);
  box-shadow: 0 0 0 1px var(--wn-accent-line), var(--wn-capsule-highlight), 0 14px 36px rgba(15, 23, 42, 0.12);
}
.wn-v2-root[data-wn-theme="dark"] .wn-island:focus-within {
  border-color: var(--wn-accent-line);
  box-shadow: 0 0 0 1px var(--wn-accent-line), var(--wn-capsule-highlight), 0 14px 36px rgba(0, 0, 0, 0.48);
}
@keyframes wn-send-in { from { opacity: 0; transform: scale(0.76); } to { opacity: 1; transform: scale(1); } }
.wn-send-btn {
  opacity: 1; transform: scale(1);
  animation: wn-send-in 160ms cubic-bezier(0.22, 1, 0.36, 1) both;
  transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms cubic-bezier(0.22, 1, 0.36, 1), background var(--wn-transition-fast);
}
.wn-send-btn:disabled, .wn-send-btn[data-visible="false"] { opacity: 0.42; transform: scale(0.88); }
.wn-send-btn:not(:disabled):hover { transform: scale(1.05); }
.wn-send-btn:not(:disabled):active { transform: scale(0.95); }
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

.wn-vleaf { display: flex; width: 100%; height: 100%; min-width: 0; min-height: 0; overflow: hidden; background: var(--wn-bg-page); color: var(--wn-text-primary); user-select: text; }
.wn-vleaf-aside { flex: none; width: 248px; min-width: 0; overflow-y: auto; border-right: 1px solid var(--wn-border-hairline); background: var(--wn-bg-page); padding: 12px 14px 88px; box-sizing: border-box; display: flex; flex-direction: column; gap: 11px; }
.wn-vleaf-back { flex: none; height: 54px !important; box-sizing: border-box; margin: -12px -14px 4px !important; width: calc(100% + 28px) !important; padding: 0 14px !important; display: flex; align-items: center; gap: 6px; border: 0; border-bottom: 1px solid var(--wn-border-hairline); border-radius: 0; background: transparent; color: var(--wn-text-secondary); font-size: 12.5px; font-weight: 550; text-align: left; cursor: pointer; transition: color var(--wn-transition-fast); }
.wn-vleaf-back:hover, .wn-vleaf-back:focus-visible { color: var(--wn-accent); outline: none; }
.wn-vleaf-ack-btn { align-self: flex-start; margin: 2px 0 0 6px; padding: 2px 7px; border-radius: 5px; border: 1px solid transparent; background: transparent; font-size: 11px; font-weight: 500; color: var(--wn-text-muted); text-decoration: none; cursor: pointer; transition: background var(--wn-transition-fast), border-color var(--wn-transition-fast), color var(--wn-transition-fast); }
.wn-vleaf-ack-btn:hover:not(:disabled), .wn-vleaf-ack-btn:focus-visible:not(:disabled) { background: var(--wn-bg-subtle); border-color: var(--wn-border-strong); color: var(--wn-text-primary); outline: none; }
.wn-vleaf-ack-btn:disabled { cursor: default; opacity: 0.72; }
.wn-vleaf-meta { margin: 0; display: grid; grid-template-columns: auto 1fr; gap: 4px 10px; font-size: 12px; color: var(--wn-text-secondary); padding: 8px 0; border-top: 1px solid var(--wn-border-hairline); border-bottom: 1px solid var(--wn-border-hairline); }
.wn-vleaf-meta dt { color: var(--wn-text-muted); }
.wn-vleaf-meta dd { margin: 0; color: var(--wn-text-primary); }
.wn-vleaf-a4 { padding: 8px 10px; border-radius: 8px; border: 1px solid var(--wn-accent-line); border-left: 3px solid var(--wn-accent); background: var(--wn-accent-soft); font-size: 11.5px; }
.wn-vleaf-pain { padding: 7px 0; border-radius: 0; font-size: 11.5px; border-bottom: 1px solid var(--wn-border-hairline); background: transparent; }
.wn-vleaf-pain:last-of-type { border-bottom: none; }
.wn-vleaf-pain[data-severity="danger"] { background: transparent; }
.wn-vleaf-rel { display: flex; flex-direction: column; gap: 2px; padding: 5px 0; border-bottom: 1px solid var(--wn-border-hairline); font-size: 11.5px; }
.wn-vleaf-rel-btn { text-align: left; padding: 2px 0; border: 0; background: transparent; cursor: pointer; font: inherit; display: flex; flex-direction: column; gap: 1px; }
.wn-vleaf-rel-btn:hover span:first-child { text-decoration: underline; }
.wn-vleaf-main { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; overflow: hidden; background: var(--wn-bg-page); }
.wn-vleaf-scroll { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; overflow-y: auto; overflow-x: hidden; background: var(--wn-bg-page); }
.wn-vleaf-notice { flex: none; padding: 4px 14px; font-size: 11px; color: var(--wn-text-secondary); background: var(--wn-bg-rail); border-bottom: 1px solid var(--wn-border-hairline); }
.wn-vleaf [data-tone="pass"] { --wn-tone: var(--wn-accent); }
.wn-vleaf [data-tone="active"] { --wn-tone: var(--wn-mode-incident); }
.wn-vleaf [data-tone="blocked"] { --wn-tone: var(--wn-pain-warning); }
.wn-vleaf [data-tone="fail"] { --wn-tone: var(--wn-pain-danger); }
.wn-vleaf [data-tone="waiting"] { --wn-tone: var(--wn-text-muted); }
.wn-vleaf [data-tone="note"] { --wn-tone: var(--wn-mode-debt); }
.wn-vleaf-ruler { flex: none; position: sticky; top: 0; z-index: 6; height: 54px; display: flex; overflow: hidden; border-bottom: 1px solid var(--wn-border-hairline); background: var(--wn-bg-page); font-variant-numeric: tabular-nums; }
.wn-vleaf-day { position: relative; flex: 1 0 0; min-width: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; border-right: 1px solid var(--wn-grid-line); font-size: 11.5px; color: var(--wn-text-secondary); }
.wn-vleaf-day[data-kind="weekend"] { background: var(--wn-weekend-bg); }
.wn-vleaf-day[data-kind="holiday"] { background: var(--wn-holiday-bg); color: var(--wn-holiday-fg); }
.wn-vleaf-day[data-kind="makeup"] { background: var(--wn-makeup-bg); color: var(--wn-makeup-fg); }
.wn-vleaf-day[data-today="true"] { background: color-mix(in srgb, var(--wn-accent) 6%, var(--wn-bg-page)); }
.wn-vleaf-track { flex: none; position: relative; height: 86px; overflow: hidden; border-bottom: 1px solid var(--wn-border-hairline); background: var(--wn-bg-page); }
.wn-vleaf-rail { position: absolute; left: 0; right: 0; top: 58px; height: 1px; background: var(--wn-border-hairline); pointer-events: none; }
.wn-vleaf-band { position: absolute; top: 50px; height: 16px; border-radius: 4px; box-sizing: border-box; background: #f3e4d7; border: 1px solid #d9bda8; pointer-events: none; }
.wn-v2-root[data-wn-theme="dark"] .wn-vleaf-band { background: rgba(217, 160, 112, 0.16); border-color: rgba(217, 160, 112, 0.34); }
.wn-vleaf-pill { position: absolute; top: 10px; height: 22px; transform: translateX(-50%); display: inline-flex; align-items: center; padding: 0 7px; border-radius: 5px; font-size: 11px; font-weight: 600; white-space: nowrap; cursor: pointer; color: var(--wn-tone); background: color-mix(in srgb, var(--wn-tone) 8%, var(--wn-bg-page)); border: 1px solid color-mix(in srgb, var(--wn-tone) 26%, var(--wn-border-hairline)); transition: background 170ms var(--wn-ease-spring), color 170ms ease, border-color 170ms ease, box-shadow 180ms ease, transform 170ms var(--wn-ease-spring); }
.wn-vleaf-pill:hover, .wn-vleaf-pill[aria-current="step"] { background: var(--wn-tone); color: var(--wn-bg-page); border-color: var(--wn-tone); box-shadow: var(--wn-shadow-sm); }
.wn-vleaf-diamond { position: absolute; top: 58px; width: 22px; height: 22px; padding: 0; border: 0; background: transparent; transform: translate(-50%, -50%); display: inline-grid; place-items: center; cursor: pointer; color: var(--wn-tone); transition: color 170ms ease, opacity 170ms ease, transform 180ms var(--wn-ease-spring); }
.wn-vleaf-diamond i { display: block; width: 9px; height: 9px; border-radius: 2px; border: 1.5px solid var(--wn-tone); background: var(--wn-bg-page); transform: rotate(45deg); box-shadow: 0 0 0 2px var(--wn-bg-page); transition: transform 180ms var(--wn-ease-spring), background 170ms ease, border-color 170ms ease, box-shadow 180ms ease; }
.wn-vleaf-diamond:is([data-tone="fail"],[data-tone="pass"],[data-tone="blocked"]) i { background: var(--wn-tone); }
.wn-vleaf-diamond[aria-current="step"] i { background: var(--wn-tone); transform: rotate(45deg) scale(1.15); box-shadow: 0 0 0 2px var(--wn-bg-page), 0 0 0 4.5px color-mix(in srgb, var(--wn-tone) 28%, transparent); }
.wn-journal { flex: 1 0 auto; display: flex; flex-direction: column; box-sizing: border-box; position: relative; min-width: 0; padding: 44px 0 0; font-variant-numeric: tabular-nums; background: var(--wn-bg-page); }
.wn-strands { display: grid; grid-template-columns: minmax(0, 1fr); margin: 0 0 16px; position: relative; }
.wn-strand { grid-area: 1 / 1; position: relative; align-self: start; color: var(--wn-text-muted); }
.wn-strand:before { content: ''; position: absolute; width: 1px; top: 0; bottom: 18px; left: 54px; background: var(--wn-border-strong); pointer-events: none; }
.wn-drop { position: absolute; width: 1px; height: 1px; left: 54px; top: 0; overflow: visible; color: var(--wn-text-muted); opacity: 0.48; pointer-events: none; stroke-width: 1.15px; transition: color 180ms ease, opacity 180ms ease, stroke-width 180ms ease; }
.wn-strand[data-has-focus="yes"] .wn-drop { color: var(--wn-tone, var(--wn-accent)); opacity: 0.92; stroke-width: 1.6px; }
.wn-moment { position: relative; min-width: 0; }
.wn-date-knot { position: relative; display: flex; align-items: center; gap: 24px; min-height: 30px; padding: 2px 0 8px; }
.wn-date-knot .wn-date-label { width: 42px; flex: none; text-align: right; font-size: 12.5px; font-weight: 650; color: var(--wn-text-primary); white-space: nowrap; }
.wn-date-knot:before { content: ''; position: absolute; left: 51px; top: 50%; margin-top: -5px; width: 7px; height: 7px; transform: rotate(45deg); background: var(--wn-text-muted); box-shadow: 0 0 0 3px var(--wn-bg-page); transition: background 180ms ease; }
.wn-date-knot[data-own="true"]:before { background: var(--wn-tone, var(--wn-accent)); }
.wn-date-knot small { font-size: 11.5px; color: var(--wn-text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wn-moment-content { display: grid; grid-template-columns: 42px minmax(0, 1fr); column-gap: 24px; padding: 2px 0 7px; position: relative; line-height: 1.48; color: var(--wn-text-body); }
.wn-moment-content time { font-size: 11.5px; color: var(--wn-text-muted); text-align: right; padding-top: 6px; white-space: nowrap; }
.wn-reading-line { position: relative; display: flex; align-items: flex-start; text-align: left; width: 100%; min-width: 0; min-height: 32px; padding: 4px 8px; border: 0; border-radius: 6px; background: transparent; cursor: pointer; font: inherit; font-size: 13px; line-height: 1.48; color: var(--wn-text-body); overflow-wrap: anywhere; transition: background 170ms ease, color 170ms ease; }
.wn-reading-line:hover, .wn-reading-line:focus-visible { background: var(--wn-bg-hover); outline: none; }
.wn-reading-line i { position: absolute; left: -16px; top: 12px; width: 9px; height: 9px; box-sizing: border-box; background: var(--wn-bg-page); border: 2px solid var(--wn-tone); border-radius: 50%; box-shadow: 0 0 0 2px var(--wn-bg-page); transition: background 170ms ease, border-color 170ms ease, box-shadow 180ms var(--wn-ease-spring), transform 180ms var(--wn-ease-spring); }
.wn-reading-line:is([data-tone="fail"],[data-tone="pass"],[data-tone="blocked"]) i { background: var(--wn-tone); }
.wn-reading-line[data-tone="note"] i { border-radius: 1.5px; transform: rotate(45deg); width: 8px; height: 8px; left: -15.5px; }
.wn-reading-line > span { display: grid; gap: 1px; min-width: 0; }
.wn-reading-line b { color: var(--wn-tone); font-size: 12.5px; font-weight: 650; }
.wn-reading-line .wn-title { color: var(--wn-text-primary); font-size: 13px; }
.wn-reading-line small { color: var(--wn-text-secondary); font-size: 11.5px; overflow-wrap: anywhere; }
.wn-reading-line[aria-current="step"] { color: var(--wn-text-primary); background: color-mix(in srgb, var(--wn-tone) 7%, var(--wn-bg-page)); }
.wn-reading-line[aria-current="step"] i { background: var(--wn-tone); box-shadow: 0 0 0 2px var(--wn-bg-page), 0 0 0 4px var(--wn-tone); }
.wn-vleaf-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 18px 22px; margin-top: auto; border-top: 1px solid var(--wn-border-hairline); font-size: 11.5px; color: var(--wn-text-muted); }

.wn-map-dock-wrap { position: absolute; left: 16px; bottom: 16px; z-index: 25; display: inline-flex; align-items: center; gap: 8px; max-width: calc(100% - 32px); pointer-events: none; transition: bottom 180ms var(--wn-ease-spring); }
.wn-map-dock {
  pointer-events: auto; display: inline-flex; align-items: center; gap: 2px; height: 36px; padding: 0 6px; box-sizing: border-box;
  border-radius: 999px; background: var(--wn-capsule-bg); backdrop-filter: var(--wn-capsule-blur); -webkit-backdrop-filter: var(--wn-capsule-blur);
  border: 1px solid var(--wn-capsule-border); box-shadow: var(--wn-capsule-rim), var(--wn-capsule-highlight), var(--wn-capsule-shadow);
  color: var(--wn-text-secondary); font-size: 12px;
}
.wn-map-legend-dock {
  position: absolute; right: 16px; bottom: 16px; z-index: 24; display: inline-flex; align-items: center; gap: 11px;
  height: 36px; padding: 0 13px; box-sizing: border-box; border-radius: 999px; pointer-events: auto; user-select: none;
  background: var(--wn-capsule-bg); backdrop-filter: var(--wn-capsule-blur); -webkit-backdrop-filter: var(--wn-capsule-blur);
  border: 1px solid var(--wn-capsule-border); box-shadow: var(--wn-capsule-rim), var(--wn-capsule-highlight), var(--wn-capsule-shadow);
  color: var(--wn-text-secondary); font-size: 11.5px;
}
.wn-map-legend-item { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
.wn-map-legend-swatch { width: 11px; height: 7px; border-radius: 2.5px; flex: none; }
.wn-map-dock button {
  height: 24px; min-width: 24px; padding: 0 7px; border: none; border-radius: 999px; background: transparent; color: var(--wn-text-secondary);
  font-size: 12px; font-weight: 500; cursor: pointer; white-space: nowrap; display: inline-flex; align-items: center; justify-content: center; gap: 4px;
  transition: background var(--wn-transition-fast), color var(--wn-transition-fast);
}
.wn-map-dock button:hover, .wn-map-dock button:focus-visible, .wn-map-dock button[aria-expanded="true"] { background: var(--wn-bg-subtle); color: var(--wn-text-primary); outline: none; }
.wn-map-dock-sep { width: 1px; height: 14px; background: var(--wn-border-strong); margin: 0 3px; flex: none; }
.wn-map-zoom-val { min-width: 38px; text-align: center; font-size: 11.5px; font-weight: 600; color: var(--wn-text-primary); font-variant-numeric: tabular-nums; user-select: none; }
.wn-unsched-popover {
  pointer-events: auto; position: absolute; left: 0; bottom: calc(100% + 8px); width: 292px; max-width: min(320px, calc(100cqi - 32px));
  max-height: 260px; overflow-y: auto; box-sizing: border-box; padding: 6px; border-radius: 12px; z-index: 35;
  background: var(--wn-bg-page); border: 1px solid var(--wn-border-strong); box-shadow: var(--wn-shadow-float); display: flex; flex-direction: column; gap: 2px;
}
.wn-unsched-row {
  width: 100%; border: none; border-radius: 8px; padding: 7px 9px; background: transparent; text-align: left; cursor: pointer;
  display: flex; flex-direction: column; gap: 3px; color: var(--wn-text-primary); transition: background var(--wn-transition-fast);
}
.wn-unsched-row:hover, .wn-unsched-row:focus-visible { background: var(--wn-bg-hover); outline: none; }
@container wn-workbench (max-width: 1040px) { .wn-map-legend-dock { display: none; } }
@container wn-workbench (max-width: 1140px) {
  .wn-map-dock-wrap { bottom: var(--wn-dock-bottom, 62px); left: 50%; transform: translateX(-50%); }
  .wn-unsched-popover { left: 50%; transform: translateX(-50%); animation-name: wn-pop-in-cx; }
}
@container wn-workbench (max-width: 900px) { .wn-head { gap: 6px; padding: 0 12px; } }
@container wn-workbench (min-width: 781px) {
  .wn-v2-root[data-leaf-view="true"] .wn-bottom-capsule-wrap { left: 264px !important; }
}
@container wn-workbench (max-width: 780px) {
  .wn-vleaf { flex-direction: column; }
  .wn-vleaf-aside { width: 100%; max-height: 200px; border-right: none; border-bottom: 1px solid var(--wn-border-hairline); padding: 10px 14px 12px; gap: 8px; }
  .wn-vleaf-back { height: 36px !important; margin: -10px -14px 2px !important; }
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
