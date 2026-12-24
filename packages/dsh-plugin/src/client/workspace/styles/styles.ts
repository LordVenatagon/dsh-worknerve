import { stageStyles } from './stageStyles.ts';
// All selectors live inside the native WorkNerve panel.
export const reducedQuery = '(prefers-reduced-motion: reduce)';
export const stylesForMotion = (reducedMotion: string) => `
.wn {
  --paper: #fff; --canvas: #fbfcfe; --rail: #fbfcfd; --wash: #f1f5f8;
  --line: #dae2e9; --fine: #e9eef3; --grid: #edf1f5; --weekend: #f6f8fb;
  --text: #1d222a; --body: #3e4753; --muted: #626b78; --subtle: #b7c5cf;
  --accent: #007365; --accent-bg: #e0f3ee; --accent-line: #99d2c7;
  --warning: #a84a17; --warn-bg: #fff0e4; --danger: #b43632; --red-bg: #fff0ed;
  --blue: #466596; --purple: #6c609c; --route: var(--accent);
  --shadow: 0 16px 55px #1633481c, 0 2px 8px #1633480c;
  --soft: color-mix(in srgb, var(--route) 10%, var(--paper));
  position: absolute; inset: 0; display: flex; flex-direction: column; isolation: isolate;
  font: 14px/1.45 'Segoe UI', 'Microsoft YaHei UI', 'PingFang SC', sans-serif;
  font-variant-numeric: tabular-nums; color: var(--text); background: var(--paper);
  overflow: hidden; text-align: left; container-type: inline-size; color-scheme: light;
  & .wn-language { display: inline-flex; position: relative; flex: none; vertical-align: middle }
  & .wn-language:has([aria-expanded=true]) { z-index: 21 }
  & .wn-language button[aria-expanded=true] { color: var(--accent); background: var(--accent-bg) }
  & .wn-language-options {
    display: grid; grid-template-columns: minmax(0,1fr); gap: 2px;
    position: absolute; right: -6px; top: calc(100% + 9px); width: 216px; padding: 7px;
    border-radius: 11px; border: 1px solid var(--line); background: var(--paper); box-shadow: var(--shadow);
    color: var(--body); font-size: 14px; text-align: left; white-space: nowrap;
  }
  & .wn-status .wn-language-options { right: 50%; transform: translateX(50%) }
  & .wn-language-options strong { display: block; padding: 6px 10px 9px; margin-bottom: 4px; font-size: 12px;
    color: var(--muted); border-bottom: 1px solid var(--fine) }
  & .wn-language-options button { justify-content: flex-start; gap: 8px; padding: 0 10px; width: 100%; min-height: 38px }
  & .wn-language-options small { font-size: 12px; color: var(--muted) }
  & .wn-language-options button svg { margin-left: auto }
  & .wn-language-options button[aria-checked=true] { background: var(--accent-bg); color: var(--accent); font-weight: 600 }
  & .wn-language-options button:focus-visible { outline-offset: -2px; outline-color: var(--accent) }
  & .wn-language-row { margin: 10px 7px 12px }
  & .wn-language-row > span { display: flex; align-items: center; gap: 8px; color: var(--body); margin-bottom: 8px }
  & .wn-language-row > div { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); padding: 3px; border-radius: 9px; background: var(--wash) }
  & .wn-menu .wn-language-row button { padding: 0 4px; min-height: 38px; font-size: 13px; justify-content: center }
  & .wn-menu .wn-language-row button[aria-pressed=true] { background: var(--paper); color: var(--accent); font-weight: 600;
    box-shadow: 0 1px 3px #0f233425, inset 0 0 0 1px var(--accent-line) }
  &[data-theme=dark] {
    color-scheme: dark; --paper: #191d23; --canvas: #171c22; --rail: #20252c; --wash: #2a3038;
    --line: #3d4a55; --fine: #313f4c; --grid: #2b3743; --weekend: #202b36;
    --text: #ebf3f9; --body: #cad8e6; --muted: #a8bdce; --subtle: #5a7185;
    --accent: #61dac0; --accent-bg: #223f3f; --accent-line: #39887b;
    --warning: #ffb27d; --warn-bg: #473327; --danger: #ff9890; --red-bg: #502e31;
    --blue: #9db9ff; --purple: #c8a5ff; --shadow: 0 12px 44px #02091066;
  }
  & [data-ink="0"] { --route: var(--accent) }
  & [data-ink="1"] { --route: var(--blue) }
  & [data-ink="2"] { --route: var(--purple) }
  & [data-ink="3"] { --route: light-dark(#886039, #eeb17e) }
  & [data-ink="4"] { --route: light-dark(#0b6b91, #67c5f0) }
  & [data-ink="5"] { --route: var(--muted) }
  & [data-ink] { --soft: color-mix(in srgb, var(--route) 10%, var(--paper)) }
  & *, & *::before, & *::after { box-sizing: border-box }
  & svg { flex-shrink: 0; display: block }
  & h2, & h3, & p, & dl, & dd { margin: 0 }
  & small { font-size: 12px; color: var(--muted) }
  & :is(strong,b) { font-weight: 600 }
  & button, & input {
    padding: 0; margin: 0; border: 0; font: inherit; line-height: inherit; color: inherit;
    background: none; letter-spacing: normal; text-transform: none; outline-offset: 2px;
  }
  & button {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    text-align: left; cursor: pointer; border-radius: 7px; touch-action: manipulation;
    transition: background-color 115ms, color 115ms, box-shadow 115ms;
  }
  & button:hover { transition-duration: 0ms; background: var(--wash); color: var(--text) }
  & button:active { background: var(--line); transition-duration: 0ms }
  & button:disabled { opacity: .6; cursor: default }
  & button:focus-visible, & input:focus-visible { outline: 2px solid var(--blue); z-index: 10 }
  & .wn-fill { flex: 1 }
  & .wn-sr { position: absolute; clip-path: inset(50%); width: 1px; height: 1px; overflow: hidden }
  & .wn-ctl { width: 33px; height: 33px; color: var(--muted); flex-shrink: 0 }
  & .wn-status { margin: auto; max-width: 420px; text-align: center; padding: 22px; position: relative }
  & .wn-status b { color: var(--accent); font-size: 16px }
  & .wn-status h2 { font-size: 21px; margin: 9px 0 }
  & .wn-primary { color: var(--paper); background: var(--accent); margin-top: 16px; padding: 9px 15px }
  & .wn-primary:hover { background: var(--accent); color: var(--paper); box-shadow: 0 0 0 3px var(--accent-line) }
  & .wn-head, & .wn-legend, & .wn-calendar {
    display: flex; align-items: center; padding: 0 22px; flex-shrink: 0; gap: 10px;
    border-bottom: 1px solid var(--line); user-select: none; font-size: 13px; white-space: nowrap;
  }
  & .wn-head { height: 61px; gap: 12px }
  & .wn-scene-bar {
    display: flex; align-items: center; gap: 6px; padding: 4px 16px; min-height: 36px; max-width: 100%;
    flex-shrink: 0; border-bottom: 1px solid var(--line); background: var(--rail);
    overflow-x: auto; overflow-y: hidden; scrollbar-width: thin; user-select: none; white-space: nowrap;
  }
  & .wn-scene-item {
    display: inline-flex; align-items: center; flex: none; max-width: 184px;
    border-radius: 7px; border: 1px solid transparent; background: var(--wash); color: var(--body);
  }
  & .wn-scene-item[data-scene-active=true] {
    background: var(--accent-bg); border-color: var(--accent-line); color: var(--accent);
  }
  & .wn-scene-tab {
    min-height: 26px; max-width: 154px; padding: 2px 8px; gap: 5px; font-size: 12px; font-weight: 500;
    color: inherit; border-radius: 6px;
  }
  & .wn-scene-tab[aria-selected=true] { font-weight: 600; color: var(--accent) }
  & .wn-scene-tab:hover { background: transparent; color: var(--text) }
  & .wn-scene-tab[aria-selected=true]:hover { color: var(--accent) }
  & .wn-scene-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
  & .wn-scene-badge {
    flex: none; padding: 0 5px; border-radius: 99px; font-size: 11px; line-height: 16px;
    background: var(--paper); color: var(--muted);
  }
  & .wn-scene-tab[aria-selected=true] .wn-scene-badge { color: var(--accent) }
  & .wn-scene-close {
    width: 22px; height: 22px; margin-right: 3px; border-radius: 5px; color: var(--muted); flex: none;
  }
  & .wn-scene-close:hover { background: var(--paper); color: var(--text) }
  & .wn-scene-new { width: 28px; height: 28px; color: var(--muted); flex: none; border-radius: 6px }
  & .wn-scene-bar .wn-scene-new { border: 1px solid var(--line); background: var(--paper) }
  & .wn-scene-bar .wn-scene-new:hover:not(:disabled) { color: var(--accent); border-color: var(--accent-line) }
  & .wn-scene-item { transition: background-color .14s ease, border-color .14s ease, color .14s ease; box-shadow: inset 0 -2px 0 transparent }
  & .wn-scene-item[data-scene-active=true] { box-shadow: inset 0 -2px 0 var(--accent) }
  & .wn-scene-tab:focus-visible, & .wn-scene-close:focus-visible, & .wn-scene-bar .wn-scene-new:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px }
  & .wn-head [data-exit-workspace] { color: var(--accent); font-weight: 600; min-height: 34px; padding-inline: 5px; border-radius: 7px; background: var(--accent-bg) }
  & .wn-logo { display: grid; place-items: center; width: 32px; height: 32px; color: #fff;
    background: #007867; border-radius: 10px; box-shadow: inset 0 1px 1px #ffffff44 }
  & .wn-brand { font-size: 18px; gap: 10px; letter-spacing: -.55px; padding-right: 4px }
  & .wn-brand b { font-weight: 680 }
  & .wn-separator { color: var(--subtle); font-size: 18px; font-weight: 300 }
  & .wn-breadcrumb { font-size: 16px; font-weight: 600; padding: 5px 4px }
  & .wn-crumb { display: flex; align-items: center; gap: 10px; color: var(--muted); font-weight: 500 }
  & .wn-search { width: clamp(235px,22%,340px); height: 34px; padding: 0 8px 0 11px; font-size: 13px;
    gap: 8px; border: 1px solid var(--line); background: var(--canvas); color: var(--muted); border-radius: 9px }
  & .wn-search kbd { font: 11px/18px 'Segoe UI',sans-serif; border: 1px solid var(--line); padding: 0 5px;
    border-radius: 4px; margin-left: auto; background: var(--paper); white-space: nowrap }
  & .wn-search { transition: border-color 115ms, background-color 115ms, box-shadow 115ms }
  & .wn-search:hover { border-color: var(--accent-line); background: var(--paper) }
  & .wn-search:focus-visible { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-bg); outline: none }
  & .wn-search kbd { color: var(--body); box-shadow: 0 1px 0 var(--line) }
  & .wn-head { box-shadow: 0 1px 0 var(--fine) }
  & .wn-sync, & .wn-updated { color: var(--body); font-size: 13px; padding: 8px }
  & .wn-sync-wait { flex: none; color: var(--warning); font-size: 13px; font-weight: 650 }
  & .wn-head .wn-sync[data-delayed=true],
  & .wn-head.wn-phone-head .wn-sync[data-delayed=true] span {
    background: var(--warn-bg); color: var(--warning); font-weight: 650
  }
  & .wn-sync[data-delayed=true] i { background: var(--warning) }
  & .wn-sync i { width: 7px; height: 7px; border-radius: 50%; background: var(--accent); margin-right: 2px }
  & .wn-updated { color: var(--accent); background: var(--accent-bg) }
  & .wn-calendar { height: 42px; position: relative; overflow: hidden; cursor: ew-resize; background: var(--rail); touch-action: none }
  & .wn-period { background: var(--rail); position: relative; z-index: 2; font-weight: 600; padding: 4px 12px; margin-left: -13px; pointer-events: none }
  & .wn-date, & .wn-hour { position: absolute; top: 7px; transform: translateX(-50%); color: var(--muted); font-size: 12px; font-weight: 500;
    height: 26px; min-width: 23px }
  & .wn-date.weekend { color: var(--blue) }
  & .wn-date.major { color: var(--text); font-weight: 650 }
  & .wn-date.current { font-weight: 600; background: var(--accent); color: var(--paper); padding: 2px 8px; border-radius: 8px;
    box-shadow: 0 1px 4px color-mix(in srgb, var(--accent) 38%, transparent) }
  & .wn-hour { font-size: 10px; top: 25px; height: 14px; text-align: center }
  & .wn-calendar:has(.wn-hour) .wn-date { height: 21px; top: 3px }
  & .wn-content { display: flex; flex: 1; min-height: 0 }
  & .wn-chart { display: flex; flex-direction: column; flex: 1; min-width: 0; overflow: hidden }
  & [data-rail-size] { position: absolute; visibility: hidden; pointer-events: none }
  & [data-rail-size], & .wn-index { width: clamp(288px,22.3%,382px) }
  & .wn-index { display: flex; flex-direction: column; background: var(--paper);
    border-right: 1px solid var(--line); container-type: size }
  & .wn-expand.mobile { display: none }
  & .wn-pop.pop-index { inset: 0 auto 0 0; width: min(356px,100%); border-radius: 0; height: 100%; max-height: 100% }
  & .wn-index.compact { width: 100%; height: 100% }
  & .wn-index-title { display: flex; align-items: center; gap: 8px; padding: 0 10px 0 18px; border-bottom: 1px solid var(--line);
    height: 42px; flex-shrink: 0; background: var(--rail); color: var(--muted); font-size: 12px }
  & .wn-index-title b { color: var(--text); font-size: 14px }
  & .wn-index-list { overflow: auto; overscroll-behavior: contain; scrollbar-width: thin; flex: 1; padding: 3px 0 }
  & .wn-entry { display: flex; gap: 4px; align-items: center; position: relative; padding: 0 13px 0 16px;
    min-height: clamp(40px,calc((100cqh - 71px)/var(--count)),63px) }
  & .wn-entry:is([data-active=true],[data-hot=true],:hover) { background: var(--soft) }
  & .wn-entry[data-active=true] { box-shadow: inset 3px 0 var(--route) }
  & .wn-seek { display: flex; min-width: 0; flex: 1; align-items: center; align-self: stretch; gap: 9px; justify-content: flex-start; line-height: 1.35; padding: 3px 0 }
  & .wn-entry .wn-seek:hover { background: transparent }
  & .wn-seek i { flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--route) }
  & .wn-entry-main { flex: 1; min-width: 0; overflow-wrap: anywhere; display: grid; gap: 1px; font-size: 14px }
  & .wn-entry-main button { justify-content: flex-start; text-align: left; gap: 4px; line-height: inherit; font: inherit }
  & .wn-entry-main button:hover, & .wn-entry-main button:hover small { color: var(--accent); text-decoration: underline }
  & .wn-entry-main [data-current] svg { color: var(--route); flex-shrink: 0 }
  & .wn-entry-main strong { font-weight: 500 }
  & .wn-entry:not([data-active=true],[data-hot=true],:hover) .wn-seek i { visibility: hidden }
  & .wn-entry:not([data-active=true],[data-hot=true],:hover) .wn-urgent { color: var(--muted) }
  & .wn-entry-main small { color: var(--muted); font-size: 12px }
  & .wn-seek > small { white-space: nowrap; font-size: 12px }
  & .wn-urgent { color: var(--warning) }
  & .wn-shortcut { font-size: 12px; padding: 6px 4px; color: var(--accent); gap: 3px }
  & .wn-shortcut.wn-urgent { color: var(--warning) }
  & .wn-shortcut:hover { background: var(--accent-bg); color: var(--accent) }
  @container (max-height: 745px) and (min-width: 200px) {
    & .wn-entry { min-height: clamp(34px,calc((100cqh - 72px)/var(--count)),43px); padding-inline: 12px }
    & .wn-seek { padding: 1px 0; gap: 8px; line-height: 1.22 }
    & .wn-entry-main { gap: 0; font-size: 13px }
    & .wn-entry-main small { font-size: 11.5px }
  }
  & .wn-label.wn-spot { background: var(--paper); color: var(--accent); border: 1px solid var(--accent-line);
    text-shadow: none; box-shadow: 0 2px 7px #0d473616; cursor: pointer; font-size: 13px; font-weight: 600; height: 29px; gap: 5px; border-radius: 9px }
  & .wn-label.wn-spot.warn { color: var(--warning); border-color: color-mix(in srgb,var(--warning) 40%,var(--paper)) }
  & .wn-label.wn-spot.dot { width: 26px; height: 26px; border-radius: 50% }
  & .wn-label.wn-spot:hover { text-shadow: none; color: var(--paper); background: var(--accent); border-color: var(--accent) }
  & .wn-spot-reason { color: var(--accent); background: var(--accent-bg); border-radius: 9px; padding: 12px 14px; font-size: 13px }
  & .wn-spot-reason b { display: flex; align-items: center; gap: 6px; margin-bottom: 5px }
  & .wn-spot-reason button { text-decoration: underline; text-underline-offset: 3px; margin-top: 6px }
  & .wn-doc { white-space: pre-wrap; font-size: 15px; line-height: 1.8 }
  & .wn-doc mark { padding: 0 2px; border-radius: 2px; background: var(--accent-bg); color: var(--text); font-weight: 600 }
  & .wn-doc mark.active { background: var(--accent); color: var(--paper) }
  & .wn-doc-nav { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin: 8px 0 12px; padding: 6px 8px;
    border-radius: 6px; background: var(--wash); font-size: 12px; color: var(--body) }
  & .wn-doc-nav > span { flex: 1; min-width: 120px }
  & .wn-doc-nav b { color: var(--text); font-weight: 650 }
  & .wn-doc-nav em { font-style: normal; color: var(--muted); overflow-wrap: anywhere }
  & .wn-doc-nav button { height: 24px; padding: 0 8px; border: 1px solid var(--line); border-radius: 5px;
    background: var(--paper); color: var(--text); font-size: 11.5px }
  & .wn-doc-nav button:hover { background: var(--accent-bg); color: var(--accent) }
  & .wn-aligned .wn-index-list { position: relative; padding: 0; overflow: clip; touch-action: none }
  & .wn-aligned .wn-entry { position: absolute; inset-inline: 0; border-top: 1px solid var(--line); padding-inline: 10px }
  & .wn-aligned .wn-entry-main { gap: 6px; text-align: left }
  & .wn-aligned .wn-entry-main strong { font-size: 15px; font-weight: 620 }
  & .wn-aligned .wn-entry-main small.wn-danger { color: var(--danger) }
  & .wn-aligned .wn-entry-main small.wn-urgent { color: var(--warning) }
  & .wn-aligned .wn-seek i { width: 3px; height: 46px; border-radius: 2px }
  & .wn-index-wide .wn-entry { min-height: 0; padding-inline: 12px 19px; overflow: clip }
  & .wn-index-wide .wn-entry-main { gap: 0; line-height: 1.28 }
  & .wn-index-wide .wn-entry-main strong { font-size: 13px; font-weight: 580 }
  & .wn-index-wide .wn-entry-main small { font-size: 11.5px }
  & .wn-index-wide .wn-seek i { height: 19px }
  & .wn-index-wide .wn-seek { min-width: 0; padding: 0; gap: 7px }
  & .wn-index-wide .wn-shortcut { white-space: nowrap }
  & .wn-index-wide.dense .wn-entry-main { display: flex; gap: 5px; align-items: center }
  & .wn-index-wide.dense .wn-entry-main small { white-space: nowrap; color: var(--accent) }
  & .wn-all { font-size: 12px; color: var(--accent); gap: 3px; padding: 6px }
  & .wn-plane { flex: 1; overflow: hidden; min-height: 0; position: relative; touch-action: none; cursor: grab;
    background: light-dark(#fcfdfd,#162028); user-select: none; contain: layout paint }
  & .wn-plane:active { cursor: grabbing }
  & .wn-plane canvas { width: 100%; height: 100%; pointer-events: none }
  & .wn-map-tools, & .wn-minimap { position: absolute; display: flex; align-items: center;
    background: color-mix(in srgb,var(--paper) 96%,transparent); border-radius: 13px; padding: 5px;
    border: 1px solid var(--line); box-shadow: 0 3px 14px #153e5010, 0 1px 3px #183b5010; cursor: default; z-index: 8 }
  & .wn-map-tools { top: 16px; left: 19px; white-space: nowrap; gap: 4px; font-size: 13px; max-width: calc(100% - 38px) }
  & .wn-mode, & .wn-path button { height: 32px; padding: 0 10px; font-size: 13px; color: var(--body); font-weight: 500 }
  & .wn-head .wn-mode[aria-expanded=true], & .wn-mode.tracing, & .wn-scope-active { color: var(--accent); background: var(--accent-bg) }
  & .wn-phone-title.wn-scope-active { font-size: 13px; padding: 0 8px; border-radius: 8px; gap: 4px; max-width: 150px; overflow: hidden }
  & .wn-phone-title.wn-scope-active span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
  & .wn-head .wn-breadcrumb + .wn-mode { margin-left: 8px; border-left: 1px solid var(--line); padding-left: 20px; border-radius: 0 }
  & .wn-path { display: flex; align-items: center; border-left: 1px solid var(--line); padding-left: 7px; gap: 1px }
  & .wn-path button.wn-crumb { font-weight: 600; padding-inline: 5px }
  & .wn-path .wn-crumb + .wn-crumb:before { content: '›'; color: var(--subtle); margin-right: 4px }
  & .wn-minimap { width: 166px; height: 108px; right: 68px; bottom: 18px; cursor: crosshair; padding: 6px; border-radius: 12px }
  & .wn-minimap svg { width: 100%; height: auto; overflow: hidden }
  & .wn-zoom .wn-ctl { color: var(--body); width: 32px; height: 32px }
  & .wn-gestures { gap: 6px; color: var(--muted) }
  & .wn-zoom .wn-ctl[aria-pressed=true] { background: var(--accent-bg); color: var(--accent) }
  & .wn-minimap { transition: right 140ms ease }
  &:has(.wn-inspector) .wn-minimap { right: 422px }
  & .wn-hit, & .wn-label { position: absolute; top: 0; left: 0; border-radius: 7px; cursor: zoom-in; touch-action: none }
  & .wn-hit { border-radius: 50%; z-index: 2 }
  & .wn-plane .wn-hit:focus-visible { background: var(--accent-bg) }
  & .wn-hit:hover { background: transparent; box-shadow: 0 0 0 4px color-mix(in srgb,var(--accent) 18%,transparent) }
  & .wn-label { color: var(--body); line-height: 1.32; white-space: nowrap; z-index: 3; text-align: center;
    text-shadow: 0 -1px 3px var(--paper),1px 1px 2px var(--paper),-1px 0 2px var(--paper),0 1px 4px var(--paper) }
  & .wn-label:hover { color: var(--route); background: color-mix(in srgb,var(--paper) 92%,transparent);
    box-shadow: 0 0 0 1px var(--line),0 3px 10px #21394810 }
  & .wn-place { text-align: left; padding: 5px 7px; color: var(--text); justify-content: flex-start }
  & .wn-place > span { display: flex; flex-direction: column; gap: 4px; align-items: flex-start }
  & .wn-place strong { display: flex; white-space: normal; overflow-wrap: anywhere; align-items: center; gap: 4px; font-size: 16px; letter-spacing: -.1px; font-weight: 600 }
  & .wn-place.tiny strong { display: block; max-width: 100%; font-size: 13px; white-space: nowrap;
    overflow: hidden; text-overflow: ellipsis }
  & .wn-place.tiny { justify-content: center; padding: 2px 3px }
  & .wn-place.tiny > span { min-width: 0 }
  & .wn-place.tiny svg { display: none }
  & .wn-place strong svg { color: var(--route) }
  & .wn-location { display: flex; align-items: center; gap: 6px; color: var(--route); font-size: 12px; font-weight: 650 }
  & .wn-location i { width: 7px; height: 7px; background: var(--route); border-radius: 50% }
  & .wn-location span { font-weight: 500; color: var(--muted); margin-right: 3px }
  & .wn-location em { font-weight: 600; font-size: 12px; line-height: 17px; font-style: normal }
  & .wn-location em.wn-mine-tag { color: var(--accent); background: var(--accent-bg) }
  & .wn-head .wn-mine-open { color: var(--accent); gap: 5px }
  & .wn-head .wn-mine-open b { min-width: 18px; padding: 0 5px; line-height: 18px; border-radius: 9px; text-align: center;
    background: var(--accent-bg); color: var(--accent); font-size: 12px }
  & .wn-head .wn-mine-demo { font-size: 10.5px; font-weight: 600; line-height: 16px; padding: 0 4px; border-radius: 4px;
    color: var(--accent); background: transparent; border: 1px solid var(--accent-line) }
  & .wn-index.compact .wn-entry { flex-wrap: wrap; padding-bottom: 7px }
  & .wn-aligned:not(.wn-index-wide) .wn-entry { display: grid; grid-template-columns: minmax(0,1fr) auto;
    grid-template-rows: auto; align-content: center; gap: 4px; padding-inline: 10px 15px; overflow: clip }
  & .wn-aligned:not(.wn-index-wide) .wn-seek { padding: 0 }
  & .wn-my-work-text i { flex: none; font-style: normal; color: var(--accent); background: var(--accent-bg);
    line-height: 19px; width: 20px; font-size: 12px; border-radius: 5px; font-weight: 550; text-align: center }
  & .wn-my-work { cursor: pointer; text-align: left; min-height: 38px; padding: 2px 0; gap: 0 }
  & .wn-my-work-text { display: grid; grid-template-columns: 22px auto; gap: 0 6px; text-align: left; line-height: 1.4 }
  & .wn-my-work-text i { grid-row: span 2; align-self: center }
  & .wn-my-work-text b { font-size: 13px; color: var(--text); font-weight: 600 }
  & .wn-my-work-text small { font-size: 12px; color: var(--muted) }
  & .wn-my-work:hover { background: var(--accent-bg) }
  & .wn-my-work.tone-overdue :is(b,small) { color: var(--danger) }
  & .wn-my-work.tone-blocked :is(b,small) { color: var(--warning) }
  & .wn-my-work.tone-planned :is(b,i) { color: var(--muted) }
  & .wn-work-stem { width: 1px; height: 1px; top: 50%; left: 50%; color: var(--accent); position: absolute;
    pointer-events: none; overflow: visible }
  & .wn-work-stem path { opacity: .55 }
  & .wn-mine-row { --mine-tone: var(--accent) }
  & .wn-mine-row.tone-blocked { --mine-tone: var(--warning) }
  & .wn-mine-row.tone-overdue { --mine-tone: var(--danger) }
  & .wn-mine-row.tone-active { --mine-tone: var(--accent) }
  & .wn-mine-row.tone-ready { --mine-tone: var(--blue) }
  & .wn-mine-row.tone-planned { --mine-tone: var(--muted) }
  & .wn-mine-row.tone-unknown,
  & .wn-mine-row.tone-waiting { --mine-tone: var(--subtle) }
  & .wn-mine-dot { flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--mine-tone); display: block }
  & .wn-danger { color: var(--danger) }
  & .wn-stage { padding: 2px; font-size: 13px }
  & .wn-stage b { font-weight: 550 }
  & .wn-stage small, & .wn-task small, & .wn-leaf small { display: block; margin-top: 2px; color: var(--muted) }
  & .wn-stage.state-next b { color: var(--text); font-weight: 600 }
  & .wn-stage.state-current b { color: var(--route); font-size: 15px; font-weight: 680 }
  & .wn-stage.state-current small { color: var(--route); font-size: 12px }
  & .wn-stage:not(.state-current,.state-next) b { color: var(--muted); font-weight: 460 }
  & .wn-delivery { font-size: 14px; cursor: pointer }
  & .wn-delivery > span { color: var(--route); font-weight: 600 }
  & .wn-delivery.wn-danger > span { color: var(--danger) }
  & .wn-shift > span, & .wn-thread > span, & .wn-feed > span { display: flex; align-items: center; gap: 5px;
    font-size: 12px; padding: 4px 8px; background: var(--paper); border: 1px solid var(--line); border-radius: 20px }
  & .wn-shift > span { color: var(--warning); background: transparent; border-color: transparent; font-weight: 500 }
  & .wn-shift, & .wn-feed, & .wn-leaf { cursor: pointer }
  & .wn-shift.summary { justify-content: flex-end }
  & .wn-shift.summary > span { padding-right: 0 }
  & .wn-delivery { justify-content: flex-end; padding-right: 9px }
  & .wn-task > span { display: flex; flex-direction: column; align-items: center; padding: 5px 11px; border-radius: 10px;
    background: color-mix(in srgb,var(--paper) 84%,transparent) }
  & .wn-task strong { font-size: 14px; color: var(--text) }
  & .wn-task small i { display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: var(--route); margin-right: 5px }
  & .wn-task.t-blocked small i { background: var(--danger) }
  & .wn-task.t-blocked small { color: var(--danger) }
  & .wn-task.t-blocked > span { background: var(--red-bg) }
  & .wn-task.selected > span { box-shadow: 0 0 0 1.5px var(--route) }
  & .wn-attribution { display: flex; align-items: center; gap: 4px; margin-top: 6px; color: var(--body); font-size: 12px }
  & .wn-face { display: grid; place-items: center; width: 18px; height: 18px; line-height: 1; border-radius: 50%;
    color: var(--route); background: var(--soft); font-size: 11px; font-weight: 600 }
  & .wn-leaf > span { display: flex; text-align: left; align-items: center; gap: 7px; padding: 5px 8px;
    border-radius: 9px; background: var(--paper); box-shadow: 0 1px 4px #14232910; font-size: 13px }
  & .wn-leaf svg { color: var(--route) }
  & .wn-match > span { background: var(--paper); box-shadow: 0 0 0 1px var(--accent-line),0 2px 12px #00736515 }
  & .wn-match > span :is(b,svg) { color: var(--accent) }
  & .wn-leaf.obj-document svg { color: var(--purple) }
  & .wn-leaf.obj-activity svg { color: var(--blue) }
  & .wn-axis { border: 1px solid var(--line); font: inherit; font-size: 12px; padding: 3px 6px; border-radius: 6px;
    background: var(--paper); color: var(--body); cursor: pointer }
  & .wn-phone-menu .wn-axis { padding: 9px 12px; width: 100%; font-size: 14px }
  & .wn-legend output { font-weight: 600; width: 54px; text-align: right }
  & .wn-legend { height: 36px; padding: 0 20px; border-top: 1px solid var(--line); border-bottom: 0; color: var(--muted); font-size: 12px }
  & .wn-legend div, & .wn-legend span { display: flex; align-items: center; gap: 5px }
  & .wn-legend div { gap: 19px }
  & .wn-legend i { width: 0; height: 14px; border-left: 2px dashed var(--muted) }
  & .wn-legend .done { border-left: 3px solid var(--muted) }
  & .wn-legend .current { border: 2px solid var(--accent); outline: 3px solid var(--accent-bg); margin-inline: 3px }
  & .wn-legend .next { width: 8px; height: 8px; background: var(--muted); border: 0; border-radius: 2px; transform: rotate(45deg); margin-right: 2px }

  & .wn-menu { padding: 7px 12px 15px }
  & .wn-menu button { display: flex; width: 100%; padding: 9px 8px; gap: 9px; justify-content: flex-start }
  & .wn-menu button[aria-pressed=true] { background: var(--accent-bg); color: var(--accent) }
  & .wn-menu button b, & .wn-menu button > svg:last-child { margin-left: auto }
  & .wn-menu h3 { font-size: 13px; color: var(--muted); padding: 10px 8px }
  & .wn-menu small { display: block }
  & .wn-inspector, & .wn-pop { position: absolute; right: 12px; top: 55px; z-index: 14;
    width: min(410px, calc(100% - 24px)); max-height: calc(100% - 72px); background: var(--paper);
    border-radius: 14px; border: 1px solid var(--line); box-shadow: var(--shadow); overflow: auto; overscroll-behavior: contain }
  & .wn-inspector { top: 0; bottom: 0; right: 0; max-height: 100%; width: min(410px,100%);
    display: flex; flex-direction: column; overflow: hidden; border-radius: 0; border: 0; border-left: 1px solid var(--line) }
  &[data-task-sources] .wn-inspector:not(.wn-reader) { top: 61px }
  & .wn-pop-title { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 11px 17px;
    border-bottom: 1px solid var(--line); color: var(--body) }
  & .wn-reading { overflow-y: auto; overscroll-behavior: contain; padding: 22px 24px; display: flex; flex-direction: column;
    align-items: stretch; gap: 16px; overflow-wrap: anywhere; line-height: 1.55 }
  & .wn-reading > * { flex-shrink: 0 }
  & [data-tone=pass] { color: var(--accent) }
  & [data-tone=fail], & .wn-task.t-failed small { color: var(--danger) }
  & [data-tone=blocked] { color: var(--warning) }
  & [data-tone=active] { color: var(--blue) }
  & [data-tone=waiting] { color: var(--muted) }
  & .wn-task.t-failed > span { background: var(--red-bg) }
  & .wn-reading h2 { font-size: 21px; margin-top: -10px; line-height: 1.4 }
  & .wn-facts { display: flex; flex-direction: column; gap: 10px; font-size: 13px }
  & .wn-fact { display: grid; grid-template-columns: 96px 1fr; align-items: start; gap: 6px }
  & .wn-fact dt { color: var(--muted) }
  & .wn-fact dd { color: var(--text); font-weight: 500 }
  & .wn-activity-info, & .wn-advice { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px }
  & .wn-activity-info { min-height: 36px; margin-block: -10px; font-variant-numeric: tabular-nums; font-size: 14px }
  & .wn-advice small { line-height: 1.5 }
  & .wn-activity-list h3 { font-size: 15px; margin-bottom: 8px }
  & .wn-activity-list button { border-top: 1px solid var(--line); border-radius: 0 }
  & .wn-activity-entry, & .wn-activity-task { display: flex; justify-content: space-between; gap: 8px;
    width: 100%; padding: 10px 2px; line-height: 1.5; text-align: left; font-size: 14px }
  & .wn-activity-task { background: var(--wash); padding: 10px 12px; font-weight: 600 }
  & .wn-activity-task b { flex: none }
  & :is(.wn-activity-entry,.wn-activity-task) span { min-width: 0; flex: 1 }
  & :is(.wn-activity-entry,.wn-activity-task) svg { flex: none; color: var(--muted) }
  & :is(.wn-activity-entry,.wn-activity-task) small { display: block; font-size: 13px; font-weight: 400;
    margin-block: 2px; color: var(--muted); font-variant-numeric: tabular-nums }
  & .wn-version-results h3 { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between;
    gap: 4px 12px; font-size: 14px; font-weight: 500 }
  & .wn-version-results h3 strong { font-size: 17px }
  & .wn-version-results p { margin: 10px 0 4px; color: var(--muted); font-size: 13px }
  & .wn-version-results > :is(button,div) { display: flex; width: 100%; align-items: center; gap: 6px;
    border-top: 1px solid var(--line); padding: 10px 3px; min-height: 58px; text-align: left; font-size: 14px }
  & .wn-version-results > :is(button,div) span { min-width: 0; flex: 1; font-weight: 600; overflow-wrap: anywhere }
  & .wn-version-results small { display: block; color: var(--muted); font-size: 13px; font-weight: 400; font-variant-numeric: tabular-nums }
  & .wn-version-results :is(b,svg) { flex: none }
  & .wn-version-results svg { color: var(--muted) }
  & .wn-time-link { min-height: 36px; margin: -7px 0; gap: 6px; color: var(--accent); text-align: left; font-weight: 600 }
  & .wn-time-link:hover { color: var(--accent); text-decoration: underline }
  & .wn-time-link svg { flex: none }
  & .wn-group { padding-top: 17px; border-top: 1px solid var(--line) }
  & .wn-group h3 { font-size: 14px; margin-bottom: 11px }
  & .wn-record + .wn-record { border-top: 1px solid var(--fine) }
  & .wn-record b { display: block; font-size: 15px }
  & .wn-record small { display: block; margin-top: 4px; font-size: 13px }
  & .wn-record[data-chosen=true] { display: grid; gap: 12px; font-size: 14px }
  & .wn-record[data-chosen=true] b { font-size: clamp(16px,4.6cqi,19px); line-height: 1.45 }
  & .wn-change-at, & .wn-commitment { display: flex; align-items: baseline; gap: 3px 12px; flex-wrap: wrap }
  & .wn-change-at { margin-top: -7px; font-size: 13px; color: var(--muted) }
  & .wn-change-at strong { color: var(--accent); font-size: 15px }
  & .wn-change-at [data-delay=true] { color: var(--warning) }
  & .wn-commitment { padding: 10px 12px; border-left: 3px solid var(--accent); color: var(--body);
    background: var(--accent-bg); font-size: 13px; gap: 3px 9px }
  & .wn-commitment strong { font-size: 15px; color: var(--text) }
  & .wn-record p { color: var(--body) }
  & .wn-record summary { padding: 7px 0; cursor: pointer; font-size: 13px; color: var(--muted) }
  & .wn-record summary:hover { color: var(--accent) }
  & .wn-record .wn-facts { margin-top: 6px }
  & .wn-change-actions { display: flex; gap: 8px; flex-wrap: wrap }
  & .wn-locate { padding: 6px 10px; color: var(--accent); background: var(--accent-bg); font-size: 13px; align-self: flex-start }
  & .wn-record .wn-locate { min-height: 38px; flex-grow: 1; justify-content: center }
  & .wn-item, & .wn-results button { display: flex; width: 100%; padding: 10px 9px; justify-content: flex-start; gap: 12px }
  & .wn-item svg:last-child, & .wn-results button > small { margin-left: auto; color: var(--muted); flex: none }
  & .wn-item span small, & .wn-results span small { display: block; margin-top: 4px }
  & .wn-results span small.wn-result-snippet { margin-top: 6px; padding-left: 8px; border-left: 2px solid var(--accent-line);
    color: var(--body); line-height: 1.55; text-align: left }
  & .wn-result-snippet mark { padding: 0 2px; border-radius: 2px; background: var(--accent-bg); color: var(--text); font-weight: 600 }
  & .wn-item svg, & .wn-results svg { color: var(--accent) }
  & .wn-info { padding: 16px; font-size: 14px; color: var(--body); line-height: 1.75 }
  & .wn-info p + p { margin-top: 10px }
  & .wn-connection strong { color: var(--text); font-size: 15px }
  & .wn-connection time { display: block; color: var(--muted); font-size: 13px; margin-bottom: 10px }
  & .wn-connection button { min-height: 44px; margin: 0 }
  & .wn-connection button:disabled { opacity: 1; color: var(--muted); background: var(--wash); border-color: var(--line) }
  @container (max-width: 420px) { & .wn-connection p { min-height: 3.5em } }
  & .wn-source-actions { display: flex; flex-wrap: wrap; gap: 10px; padding: 14px 0 16px; border-bottom: 1px solid var(--line) }
  & .wn-source-actions .wn-primary { flex: 1 }
  & .wn-calendar-source { padding: 12px 0; border-bottom: 1px solid var(--line); overflow-wrap: anywhere }
  & .wn-calendar-source time { margin-bottom: 0 }
  & .wn-calendar-source .wn-primary { margin-top: 8px; width: 100% }
  & .wn-affected-days { margin: 7px 0; max-height: 140px; overflow: auto }
  & .wn-affected-days button { color: var(--warning); background: var(--wash); font-size: 14px;
    display: flex; align-items: center; justify-content: space-between; width: 100%; text-align: left; padding: 6px 9px }
  & .wn-connection .wn-motion-setting { width: 100%; justify-content: space-between; padding: 0 8px; margin-top: 6px }
  & .wn-motion-setting span { font-size: 13px; color: var(--muted) }
  & .wn-motion-setting[aria-pressed=true] span { color: var(--accent); font-weight: 600 }
  & .wn-connection .wn-danger { display: flex; padding: 8px; margin-top: 6px }
  & .wn-shade { position: absolute; inset: 0; z-index: 13; background: #11283e21 }
  & .pop-mine { left: clamp(16px, 24%, calc(100% - 478px)); right: auto; width: min(462px, calc(100% - 24px));
    top: 55px; max-height: calc(100% - 73px) }
  & .wn-mine-pane { padding-bottom: 12px }
  & .wn-mine-who { display: flex; align-items: center; gap: 10px; padding: 13px 16px 12px; border-bottom: 1px solid var(--fine); flex-wrap: wrap }
  & .wn-mine-face { width: 34px; height: 34px; flex: none; font-size: 15px }
  & .wn-mine-who-main { flex: 1; min-width: 130px; display: flex; flex-direction: column; gap: 1px }
  & .wn-mine-who-main b { font-size: 15px }
  & .wn-mine-who-main small { font-size: 12px }
  & .wn-mine-who-main em[data-mine-binding] { align-self: flex-start; font-style: normal; font-size: 11px; font-weight: 600;
    color: var(--accent); background: var(--accent-bg); border-radius: 4px; padding: 1px 6px; margin-top: 3px }
  & .wn-mine-return { margin-top: 0; padding: 7px 11px; font-size: 12.5px; gap: 5px }
  & .wn-work-scope-select { display: flex; align-items: center; gap: 8px; padding: 9px 16px; border-bottom: 1px solid var(--fine); font-size: 12.5px; color: var(--muted); min-width: 0 }
  & .wn-work-scope-select span { flex: none; font-weight: 600 }
  & .wn-work-scope-select select { flex: 1; min-width: 0; max-width: 100%; height: 32px; padding: 0 8px; border-radius: 7px; border: 1px solid var(--line); background: var(--paper); color: var(--text); font: inherit; font-weight: 500 }
  & .wn-work-scope-select select:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px }
& .wn-mine-heading { display: flex; align-items: center; gap: 5px; margin: 13px 16px 6px; font-size: 12px; color: var(--muted); font-weight: 600 }
  & .wn-mine-heading b { color: var(--text); font-size: 13px }
  & .wn-mine-heading:has(time) { flex-wrap: wrap }
  & .wn-mine-heading time { white-space: nowrap; font-weight: 500 }
  & .wn-mine-heading .wn-mine-total { margin-left: auto; display: inline-flex; align-items: center; gap: 3px;
    font-style: normal; font-weight: 500; font-size: 11.5px; color: var(--muted) }
  & .wn-mine-rows { display: flex; flex-direction: column; gap: 2px; padding: 0 8px }
  & .wn-mine-row { display: flex; align-items: center; justify-content: flex-start; gap: 9px; width: 100%; min-width: 0;
    padding: 8px; border-radius: 9px; text-align: left }
  & .wn-mine-row:hover { background: var(--wash) }
  & .wn-mine-row-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px }
  & .wn-mine-row-main strong { font-size: 15px; color: var(--text); font-weight: 600; white-space: normal; overflow-wrap: anywhere }
  & .wn-mine-row-main small { font-size: 12px; color: var(--muted); overflow-wrap: anywhere }
  & .wn-mine-row-main [data-mine-input] { color: var(--body); font-size: 13px; line-height: 1.45; margin-top: 2px }
  & .wn-mine-row-meta { flex: none; display: flex; flex-direction: column; align-items: flex-end; gap: 1px; text-align: right }
  & .wn-mine-row-meta b { font-size: 13px; font-weight: 600; color: var(--mine-tone) }
  & .wn-mine-row-meta small { font-size: 12px; color: var(--muted); white-space: nowrap }
  & .wn-mine-row.tone-overdue .wn-mine-row-meta b { color: var(--body); font-weight: 500 }
  & .wn-mine-row-meta small[data-overdue=true] { color: var(--danger); font-weight: 650; font-size: 13px }
  & .wn-mine-row-meta small.wn-mine-agent-badge { color: var(--accent); font-weight: 600 }
  & .wn-mine-empty { margin: 4px 16px; font-size: 12.5px; color: var(--muted) }
  & .pop-search { width: min(565px,96%); left: 50%; transform: translateX(-50%); top: 10%; max-height: 76% }
  & .wn-results { max-height: 55vh; overflow: auto; padding: 6px; overflow-wrap: anywhere }
  & .wn-search-compare { display: flex; width: 100%; padding: 11px 15px; gap: 9px;
    border-top: 1px solid var(--line); color: var(--accent); font-size: 13px; justify-content: flex-start; border-radius: 0 }
  & .wn-search-compare span { margin-right: auto; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
  & .wn-search-compare b, & .wn-search-compare svg, & .wn-search-compare kbd { flex: none }
  & .wn-search-compare:hover { background: var(--wash) }
  & .wn-results [aria-selected=true] { background: var(--accent-bg) }
  & .wn-input { display: flex; align-items: center; padding: 12px 16px; gap: 10px; border-bottom: 1px solid var(--line) }
  & .wn-input input { flex: 1; padding: 8px; min-width: 0; font-size: 16px }
  & :is(.pop-layers,.pop-traces,.pop-links) { top: 55px; max-height: calc(100% - 73px); left: min(20%, calc(100% - 373px)); right: auto; width: min(360px, calc(100% - 38px)) }
  & .pop-links { top: 162px; left: 19px; max-height: calc(100% - 181px) }
  & .wn-failure { position: absolute; right: 8px; bottom: 8px; padding: 8px; background: var(--red-bg); color: var(--danger) }
  & .is-live .wn-location i, & .wn-task.is-live small i { animation: wn-notice 1.2s ease-out 3 }
  & .wn-task.is-live > span { outline: 2px solid var(--accent); background: var(--accent-bg) }
  & .wn-location em { border-radius: 4px; padding: 1px 4px; background: var(--soft) }
  & .wn-location em.wn-danger { background: transparent }
  &:lang(en) .wn-place.is-live .wn-location:after { content:'Updated' }
  & .wn-place.is-live .wn-location:after { content: '新变化'; color: var(--accent); font-size: 12px }
  & .wn-stage.selected b { font-size: 16px }
  & .wn-stage.selected > span { padding: 8px 13px; background: var(--paper); border-radius: 8px; box-shadow: 0 0 0 1px var(--line) }
  & .wn-stage.selected small { font-size: 12px }
  & .wn-stage.selected:not(.state-current) > span { background: var(--paper); border-radius: 9px; border: 1px solid var(--line) }
  & .wn-task.selected strong { font-size: 16px }
  & .wn-thread.dependency > span { color: var(--blue); border-color: color-mix(in srgb,var(--blue) 35%,var(--paper)); font-weight: 600 }
  & .wn-preview, & .wn-trace { position: absolute; z-index: 9; padding: 13px 16px; background: var(--paper);
    border: 1px solid var(--line); border-radius: 13px; box-shadow: var(--shadow); cursor: default }
  & .wn-preview { pointer-events: none; font-size: 13px; animation: wn-enter 130ms ease-out; max-height: 48%; overflow: auto }
  & .wn-preview > strong { color: var(--route); font-size: 14px }
  & .wn-preview > span { display: flex; gap: 9px; align-items: baseline; justify-content: space-between; margin-top: 6px }
  & .wn-preview > span b { font-weight: 500 }
  & .wn-preview > span small { white-space: nowrap }
  & .wn-trace { top: 14px; right: 17px; padding: 4px 10px; font-size: 12px; max-width: calc(100% - 28px) }
  & .wn-trace div { display: flex; justify-content: center; gap: 6px; align-items: center }
  & .wn-trace button { padding: 3px 5px; font-weight: 600 }
  & .wn-trace .wn-source { color: var(--accent); background: var(--accent-bg) }
  & .wn-trace .wn-ctl { width: 24px; height: 24px }
  @container (max-width: 1040px) {
    & .wn-trace { top: 66px; right: 13px }
  }
  @media ${reducedMotion} {
    & button { transition: none }
    & .wn-preview { animation: none }
    & .is-live .wn-location i, & .wn-task.is-live small i { animation: none }
  }
}
@keyframes wn-enter {
  from { opacity: 0; transform: translateY(3px) }
  to { opacity: 1; transform: translateY(0) }
}
@keyframes wn-notice {
  0%,100% { box-shadow: 0 0 0 2px transparent }
  38% { box-shadow: 0 0 0 7px var(--accent-line) }
}
@container (width < 960px) {
  .wn .wn-content .wn-index { display: none }
  .wn .wn-expand.mobile { display: inline-flex }
}
@container (max-width: 1540px) {
  .wn .wn-head { gap: 7px; padding-inline: 12px }
  .wn .wn-head .wn-search { width: 221px }
  .wn .wn-head .wn-search kbd { display: none }
  .wn .wn-head .wn-mode.tracing, .wn .wn-head .wn-mode.wn-scope-active { max-width: 144px; overflow: hidden }
}
@container (max-width: 1380px) {
  .wn .wn-head .wn-mine-demo { display: none }
}
@container (max-width: 1180px) {
  .wn .wn-head .wn-search { width: 34px; padding: 0; background: none; border: none; flex: none; justify-content: center }
  .wn .wn-head .wn-search span { display: none }
  .wn .wn-head .wn-brand b, .wn .wn-head .wn-separator { display: none }
}
@container (max-width: 980px) {
  .wn .wn-head .wn-mode:not(.wn-mine-open):not(.wn-scope-active) { font-size: 0; min-width: 34px; gap: 1px; padding: 0 6px; justify-content: center; overflow: hidden }
  .wn .wn-head .wn-mode:not(.wn-mine-open):not(.wn-scope-active) b, .wn .wn-head .wn-mode:not(.wn-scope-active) svg:not(:first-child) { display: none }
  .wn .wn-head .wn-mode.wn-scope-active { max-width: 120px; font-size: 12px; gap: 4px; padding: 0 7px; overflow: hidden }
  .wn .wn-head .wn-breadcrumb + .wn-mode { margin-left: 0; border-left: none }
  .wn .wn-head .wn-mine-name, .wn .wn-head .wn-mine-demo { display: none }
}
@container (max-width: 970px) {
  .wn {
    & .wn-head { padding-inline: 13px; gap: 7px }
    & .wn-search { width: 34px; padding: 0; background: none; border: none }
    & .wn-search span, & .wn-search kbd { display: none }
    & .wn-legend div { gap: 11px }
    & .wn-legend div span:nth-child(4) { display: none }
  }
}
@container (max-width: 970px) { .wn .wn-head .wn-scene-new { width: 30px; height: 30px } }
@container (max-width: 820px) { .wn .wn-head .wn-scene-new { display: none } }
@container (min-width: 601px) and (max-width: 959px) {
  .wn .wn-head .wn-brand, .wn .wn-head .wn-separator, .wn .wn-head .wn-mine-word { display: none }
}
@container (min-width: 601px) and (max-width: 767px) {
  /* The native DSH sidebar trigger overlays the first 40px at these widths. */
  .wn .wn-head:not(.wn-phone-head) { padding-left: 48px }
}
@container (max-width: 710px) {
  .wn {
    & .wn-head { height: 51px; padding-inline: 9px; gap: 3px }
    & .wn-brand b, & .wn-separator, & .wn-legend div, & .wn-sync i, & .wn-head > .wn-ctl:last-child { display: none }
    & .wn-logo { width: 29px; height: 29px }
    & .wn-breadcrumb { font-size: 15px; padding: 4px 0 }
    & .wn-sync, & .wn-updated { padding: 4px; font-size: 12px; gap: 2px }
    & .wn-updated svg { display: none }
    & .wn-period { display: none }
    & .wn-map-tools { top: 8px; left: 8px; max-width: calc(100% - 16px); gap: 1px; padding: 4px; overflow-x: auto; scrollbar-width: none }
    & .wn-map-tools:has(.wn-path) .wn-mode, & .wn-path .wn-crumb:nth-of-type(3) { display: none }
    & .wn-head .wn-mode:not(.wn-scope-active) { overflow: hidden; font-size: 0; padding: 0 5px; height: 32px; min-width: 28px }
    & .wn-head .wn-mode:not(.wn-scope-active) b, & .wn-head .wn-mode:not(.wn-scope-active) svg:not(:first-child) { display: none }
    & .wn-head .wn-breadcrumb + .wn-mode { margin-left: 0; padding-left: 10px }
    & :is(.pop-layers,.pop-traces) { left: 11px }
    & .wn-mode, & .wn-path button { gap: 3px; font-size: 12px; padding: 0 6px }
    & .wn-path { border-left: 0; padding: 0 }
    & .wn-minimap { width: 133px; height: 88px; right: 58px }
    & .wn-legend { font-size: 11px; height: 31px; padding: 0 7px; gap: 4px }
    & .wn-legend button { white-space: normal }
    & .wn-legend output { width: 44px }
    & .wn-place strong { font-size: 16px }
    & .wn-trace { top: 53px }
    & .wn-trace div:first-child button { flex-direction: column; gap: 2px }
    & .wn-head .wn-mine-open { gap: 1px; padding: 0 4px; min-width: 42px; justify-content: center }
    & .wn-head .wn-mine-demo { display: none }
    & .wn-head .wn-mine-open b { display: inline-block; font-size: 11px; min-width: 16px; padding: 0 4px; line-height: 16px }
    & .pop-mine .wn-mine-pane { padding-bottom: 7px }
    & .pop-mine .wn-mine-who { padding: 10px 14px }
    & .pop-mine .wn-mine-who-main { min-width: 93px }
    & .pop-mine .wn-mine-who-main small { display: none }
    & .pop-mine .wn-mine-who .wn-mine-return { padding-inline: 9px; min-height: 38px }
    & .pop-mine .wn-work-scope-select { padding: 8px 14px; gap: 6px }
    & .pop-mine .wn-mine-heading { margin: 8px 16px 4px }
    & .pop-mine .wn-mine-row { padding: 10px 8px }
  }
}

.wn .wn-mobile-legend { flex: none; height: 45px; display: flex; align-items: center; justify-content: space-between;
  font-size: 12px; background: var(--paper); padding: 0 9px }
.wn .wn-legend .wn-zoom { display: flex; flex: none; gap: 1px }
@container (max-width: 1259px) {
  .wn .wn-legend .wn-gestures span { display: none }
  .wn .wn-legend .wn-gestures { width: 30px; height: 32px }
  .wn .wn-legend:not(.wn-mobile-legend) { gap: 6px; padding-inline: 10px }
}
.wn .wn-mobile-legend .wn-zoom .wn-ctl { width: clamp(33px,9cqw,40px); height: 39px; border: none }
.wn .wn-mobile-legend > button { height: 39px; gap: 4px; color: var(--body) }
@container (max-width: 510px) {
  .wn .wn-head { padding-inline: 6px }
  .wn .wn-head .wn-breadcrumb { display: none }
  .wn .wn-head .wn-mode:not(.wn-mine-open):not(.wn-scope-active) { flex: none; min-width: 28px; padding: 0 2px; justify-content: center }
  .wn .wn-head .wn-breadcrumb + .wn-mode { margin: 0; padding: 0 2px; border-left: none }
  .wn .wn-head .wn-updated { font-size: 0; gap: 3px; min-width: 31px; height: 32px }
  .wn .wn-head .wn-updated svg { display: block; width: 14px }
  .wn .wn-head .wn-updated b { font-size: 12px }
  .wn .wn-head .wn-search { min-width: 28px; height: 32px; justify-content: center }
}
@container (max-width: 374px) {
  .wn .wn-head .wn-brand { display: none }
  .wn .wn-head { gap: 1px; padding-inline: 3px }
  .wn .wn-scene-bar { padding: 4px 6px; gap: 4px }
  .wn .wn-scene-item { max-width: 146px }
  .wn .wn-scene-tab { max-width: 118px; padding-inline: 6px }
}

${stageStyles}
`;

export const styles = stylesForMotion(reducedQuery);
