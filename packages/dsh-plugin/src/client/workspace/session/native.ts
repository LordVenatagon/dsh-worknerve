import { msg, term, tr, useLanguage } from '../i18n/locale.ts';
import type { ProposalEnvelope } from '@worknerve/contracts/adapter-sdk';
import type {
  BindingAction, BindingLabel, BindingPage, BusinessTarget, NativeActivity, NativeAddress,
  NextGenFieldProvenance, NextGenHostArtifact, NextGenWorkspaceSnapshot
} from '@worknerve/contracts/nextgen';
import type { WorkbenchReact } from '../../atlas/WorkbenchApp.ts';

type WorkshopWorkflowStage =
  | 'S0_DISCOVER'
  | 'S1_PROBE'
  | 'S2_AUTHOR'
  | 'S3_DRY_RUN'
  | 'S4_APPROVE'
  | 'S5_MEMBER_VERIFY'
  | 'COMPLETED';

type WorkshopWorkflowTarget = { label: string; platform?: string; baseUrl?: string; status: string };
type WorkshopWorkflowChoice = { id: string; label: string; prompt: string; recommended?: boolean };
type WorkshopWorkflowDryRunSummary = { ok: boolean; requirementCount: number; taskCount: number; documentCount: number; checkedAt: string };
type WorkshopWorkflowStepItem = { stage: Exclude<WorkshopWorkflowStage, 'COMPLETED'>; stepNumber: 1 | 2 | 3 | 4 | 5 | 6; label: string; status: 'done' | 'current' | 'pending' };
type WorkshopWorkflowState = {
  schemaVersion?: string; stage: WorkshopWorkflowStage; persistedStage?: WorkshopWorkflowStage;
  stepNumber: number; totalSteps: number; stageLabel: string; updatedAt?: string; hasProgress?: boolean; rewound?: boolean;
  selectedTargets?: readonly WorkshopWorkflowTarget[]; excludedTargets?: readonly string[]; candidateManifestPath?: string;
  lastDryRunSummary?: WorkshopWorkflowDryRunSummary | null; nextChoices?: readonly WorkshopWorkflowChoice[];
  steps?: readonly WorkshopWorkflowStepItem[];
  facts?: { installed: boolean; hasManifestOnDisk: boolean; hasSyncedBusinessData: boolean; pendingLoginCount: number };
};
type WorkshopWorkflowResponse = {
  status?: string; ok?: boolean; trusted: boolean; workspaceId?: string; cwd?: string;
  installed?: boolean; workflow?: WorkshopWorkflowState | null;
};

export type NativeSessionSummary = Readonly<{
  sessionId: string;
  title: string;
  workspaceId?: string;
  workspaceTitle?: string;
  running?: boolean;
  status?: string;
}>;

export type CredentialPromptField = {
  key?: string;
  name?: string;
  label: string;
  kind?: 'text' | 'secret' | 'url' | 'otp';
  type?: 'text' | 'password' | 'url' | 'tel' | 'number';
  placeholder?: string;
  required?: boolean;
  defaultValue?: string;
  maxLength?: number;
};

export type CredentialPrompt = {
  requestId?: string;
  promptId?: string;
  sourceInstanceId?: string;
  label?: string;
  pluginId?: string;
  authMode?: string;
  authType?: string;
  authChannel?: string;
  allowedHosts?: string[];
  reason?: string;
  isCandidateProbe?: boolean;
  originHost?: string;
  platformHint?: string;
  placeholder?: string;
  fields?: readonly CredentialPromptField[];
  allowBrowserFallback?: boolean;
  browserLoginUrl?: string;
  otpLength?: number;
  expiresAt?: string;
  expiresInSeconds?: number;
  qrDataUrl?: string;
  qrImageUrl?: string;
  qrSvg?: string;
  qrCode?: string;
  qrInstruction?: string;
};

export type NormalizedCredField = Readonly<{
  key: string;
  label: string;
  kind: 'text' | 'secret' | 'url' | 'otp';
  placeholder: string;
  required: boolean;
  defaultValue: string;
  maxLength?: number;
}>;

export type ResolvedCredentialPromptSchema = Readonly<{
  isCandidateCred: boolean;
  effectiveAuthMode: string;
  dockMode: 'form' | 'otp' | 'qr' | 'browser';
  hasBrowserAction: boolean;
  credHost: string;
  credTargetTitle: string;
  conciseCredHeading: string;
  credHostChip: string;
  fields: readonly NormalizedCredField[];
}>;

export type DockAuthCardRenderProps = Readonly<{
  prompt: CredentialPrompt;
  schema: ResolvedCredentialPromptSchema;
  fieldValues: Readonly<Record<string, string>>;
  revealed: boolean;
  busy: boolean;
  error: string | null;
  onFieldChange: (key: string, value: string) => void;
  onToggleReveal: () => void;
  onSubmit: (overrideValues?: Readonly<Record<string, string>>) => void;
  onCancel: () => void;
  onBrowserLogin: () => void;
  onRefreshQr: () => void;
  registerFieldRef: (key: string, el: HTMLInputElement | null) => void;
  browserBtnRef: { current: HTMLButtonElement | null };
  baseStyles?: string;
}>;

export type PublishGatePayload = Readonly<{
  mode?: 'create-and-push' | 'branch-and-mr' | 'direct-push' | string;
  repoDir?: string;
  remoteUrl?: string;
  projectPath?: string;
  host?: string;
  targetHost?: string;
  repo?: string;
  branchName?: string;
  targetBranch?: string;
  version?: string;
  files?: readonly (string | Readonly<{ path: string; status?: string; added?: number; removed?: number }>)[];
  changedFiles?: readonly (string | Readonly<{ path: string; status?: string; added?: number; removed?: number }>)[];
  diffSummary?: Readonly<{ filesChanged?: number; added?: number; removed?: number }>;
  filesChanged?: number;
  added?: number;
  removed?: number;
  secretScanPassed?: boolean;
  zeroSecretVerified?: boolean;
  validationSummary?: Readonly<{
    passed?: boolean;
    passedCases?: number;
    totalCases?: number;
    summary?: string;
  }> | null;
  validationReport?: Readonly<{
    passed?: boolean;
    passedCases?: number;
    totalCases?: number;
    summary?: string;
  }> | null;
  reversibilityNote?: string;
  reversibility?: string;
  isDirectMainPush?: boolean;
  directMainPush?: boolean;
  manifestDigest?: string;
  digest?: string;
}>;

export type PublishGateProposal = ProposalEnvelope<PublishGatePayload>;

export type DockPublishGateCardRenderProps = Readonly<{
  proposal: PublishGateProposal;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
  baseStyles?: string;
}>;

export type CreateNativeUIOptions = Readonly<{
  subscribeEnterpriseEvents?: (listener: (ev: { type: string; data?: string }) => void) => () => void;
  skipDefaultBusinessBriefSlot?: boolean;
  renderDockAuthCard?: (props: DockAuthCardRenderProps) => any;
  renderDockPublishGateCard?: (props: DockPublishGateCardRenderProps) => any;
}>;

function inlineNativeIcon(h: WorkbenchReact['createElement'], kind: 'link' | 'chevron-up' | 'chevron-down', size = 16) {
  const attrs = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
  if (kind === 'link') return h('svg', attrs, h('path', { d: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71' }), h('path', { d: 'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71' }));
  if (kind === 'chevron-up') return h('svg', attrs, h('polyline', { points: '18 15 12 9 6 15' }));
  return h('svg', attrs, h('polyline', { points: '6 9 12 15 18 9' }));
}

function defaultSubscribeEnterpriseEvents(listener: (ev: { type: string; data?: string }) => void): () => void {
  if (typeof EventSource === 'undefined') return () => {};
  const es = new EventSource('/__worknerve_enterprise/events');
  const handler = (ev: MessageEvent) => listener({ type: ev.type, data: typeof ev.data === 'string' ? ev.data : undefined });
  for (const t of ['message', 'data-changed', 'sync', 'workflow-changed', 'workshop-workflow', 'approval-resolved', 'credential-resolved', 'granted', 'revoked', 'subject-switched']) {
    es.addEventListener(t, handler as EventListener);
  }
  return () => es.close();
}

export type SessionBindTarget = Readonly<{
  kind: 'requirement' | 'phase' | 'task';
  id: string;
  requirementId?: string;
}>;

export type SessionCarryOverMeta = Readonly<{
  scope: 'target' | 'portfolio';
  question: string;
  briefSummary?: string;
  dataQualityNote?: string;
  highlightedTargets?: readonly Readonly<{
    kind: string;
    id: string;
    requirementId?: string;
    title: string;
  }>[];
}>;

const OBSERVATION_WORKSPACE_TITLE = 'WorkNerve 业务观察';
const SNOOZE_STORAGE_KEY = 'worknerve.prospectiveSnooze.v1';
const SNOOZE_TTL_MS = 3_600_000;
const memorySnoozeMap = new Map<string, number>();
const WORKSHOP_AUTO_OPEN_PREFIX = 'wn.workshopAutoOpened.';
const memoryWorkshopAutoOpened = new Set<string>();

function hasWorkshopPanelAutoOpened(sessionId: string): boolean {
  if (!sessionId) return true;
  if (memoryWorkshopAutoOpened.has(sessionId)) return true;
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      if (window.sessionStorage.getItem(WORKSHOP_AUTO_OPEN_PREFIX + sessionId) === '1') {
        memoryWorkshopAutoOpened.add(sessionId);
        return true;
      }
    }
  } catch { /* sessionStorage may be restricted in isolated test contexts */ }
  return false;
}

function markWorkshopPanelAutoOpened(sessionId: string): void {
  if (!sessionId) return;
  memoryWorkshopAutoOpened.add(sessionId);
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(WORKSHOP_AUTO_OPEN_PREFIX + sessionId, '1');
    }
  } catch { /* in-memory fallback remains active */ }
}

const WORKSHOP_WORKFLOW_STEPS: ReadonlyArray<{
  stage: Exclude<WorkshopWorkflowStage, 'COMPLETED'>;
  stepNumber: 1 | 2 | 3 | 4 | 5 | 6;
  label: string;
}> = [
  { stage: 'S0_DISCOVER', stepNumber: 1, label: '发现与选择平台' },
  { stage: 'S1_PROBE', stepNumber: 2, label: '探测平台字段' },
  { stage: 'S2_AUTHOR', stepNumber: 3, label: '配置数据源映射' },
  { stage: 'S3_DRY_RUN', stepNumber: 4, label: '试跑预览验证' },
  { stage: 'S4_APPROVE', stepNumber: 5, label: '人工审批热安装' },
  { stage: 'S5_MEMBER_VERIFY', stepNumber: 6, label: '成员登录点亮地图' }
];

const WORKSHOP_STAGE_ORDER: Readonly<Record<WorkshopWorkflowStage, number>> = {
  S0_DISCOVER: 1,
  S1_PROBE: 2,
  S2_AUTHOR: 3,
  S3_DRY_RUN: 4,
  S4_APPROVE: 5,
  S5_MEMBER_VERIFY: 6,
  COMPLETED: 7
};

const WORKSHOP_WORKFLOW_SSE_EVENTS = new Set([
  'data-changed',
  'sync',
  'workflow-changed',
  'workshop-workflow',
  'approval-resolved',
  'credential-resolved',
  'granted',
  'revoked',
  'subject-switched'
]);

function resolveWorkflowSteps(wf: WorkshopWorkflowState): readonly WorkshopWorkflowStepItem[] {
  if (Array.isArray(wf.steps) && wf.steps.length === 6) return wf.steps;
  const current = WORKSHOP_STAGE_ORDER[wf.stage] ?? wf.stepNumber ?? 1;
  return WORKSHOP_WORKFLOW_STEPS.map(s => ({
    stage: s.stage,
    stepNumber: s.stepNumber,
    label: s.label,
    status: s.stepNumber < current ? 'done' : s.stepNumber === current ? 'current' : 'pending'
  }));
}

function defaultChoicesForWorkflow(wf: WorkshopWorkflowState): readonly WorkshopWorkflowChoice[] {
  if (Array.isArray(wf.nextChoices) && wf.nextChoices.length > 0) {
    return wf.nextChoices.slice(0, 3);
  }
  if (wf.stage === 'S0_DISCOVER') {
    return [
      {
        id: 'start-init',
        label: '开始引导初始化',
        prompt: '请按 worknerve-adapter-init 开始引导初始化，先探测本机环境与可用平台。',
        recommended: true
      },
      {
        id: 'check-progress',
        label: '查看当前进度',
        prompt: '查看当前数据源接入进度与可选业务平台。'
      }
    ];
  }
  if (wf.stage === 'S5_MEMBER_VERIFY') {
    return [
      {
        id: 'check-auth',
        label: '检查登录状态',
        prompt: '请检查当前各数据源的个人登录状态与可达性，指导完成成员登录。'
      },
      {
        id: 'adjust-adapter',
        label: '调整平台配置',
        prompt: '我想回到配置阶段调整已配置的业务平台数据源或映射规则。'
      }
    ];
  }
  return [
    {
      id: 'resume-init',
      label: '继续上次进度',
      prompt: '请根据当前工作流检查点继续数据源接入下一步，并给出编号选项。',
      recommended: true
    },
    {
      id: 'step-back',
      label: '回到上一步',
      prompt: '请回到上一步重新核对并调整当前数据源配置。'
    }
  ];
}

type StarterChipItem = Readonly<{
  id: string;
  label: string;
  prompt?: string;
  primary: boolean;
  kind: 'open-map' | 'prompt';
}>;

function buildWorkshopStarterChips(wf: WorkshopWorkflowState): readonly StarterChipItem[] {
  const rawChoices = defaultChoicesForWorkflow(wf);
  if (wf.stage === 'S5_MEMBER_VERIFY') {
    const secondary = rawChoices
      .filter(c => c.id !== 'open-map-login' && c.label !== '打开业务地图登录')
      .slice(0, 2)
      .map(c => ({
        id: c.id || c.label,
        label: term(c.label),
        prompt: c.prompt,
        primary: false,
        kind: 'prompt' as const
      }));
    return [
      {
        id: 'open-map-login',
        label: msg('打开业务地图登录'),
        primary: true,
        kind: 'open-map' as const
      },
      ...secondary
    ];
  }
  const sliced = rawChoices.slice(0, 3);
  const recIdx = sliced.findIndex(c => c.recommended === true);
  const primaryIdx = recIdx >= 0 ? recIdx : 0;
  return sliced.map((c, idx) => ({
    id: c.id || `choice-${idx + 1}`,
    label: term(c.label),
    prompt: c.prompt,
    primary: idx === primaryIdx,
    kind: 'prompt' as const
  }));
}

function formatDraftActionLabel(chip: StarterChipItem): string {
  if (
    chip.id === 'discover-start' ||
    chip.id === 'start-init' ||
    chip.label === '开始引导初始化' ||
    chip.label === 'Start guided setup'
  ) {
    return tr('开始引导', 'Start guide');
  }
  return chip.label;
}

function hasDomLayoutEngine(): boolean {
  if (typeof document === 'undefined') return false;
  const root = document.documentElement ?? document.body;
  if (!root || typeof root.getBoundingClientRect !== 'function') return false;
  const r = root.getBoundingClientRect();
  return r.width > 0 || r.height > 0;
}

function isDomElementVisible(el: any): el is HTMLElement {
  if (!el || typeof el !== 'object') return false;
  if ('isConnected' in el && el.isConnected === false) return false;
  if (typeof el.hasAttribute === 'function' && el.hasAttribute('hidden')) return false;
  if (el.style && (el.style.display === 'none' || el.style.visibility === 'hidden')) return false;
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    try {
      const st = window.getComputedStyle(el);
      if (st && (st.display === 'none' || st.visibility === 'hidden')) return false;
    } catch { /* ignore non-Element test mocks */ }
  }
  if (hasDomLayoutEngine() && typeof el.getBoundingClientRect === 'function') {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
  }
  return true;
}

function getAccessibleControlLabel(el: HTMLElement): string {
  const ariaLabel = el.getAttribute?.('aria-label') ?? '';
  const title = el.getAttribute?.('title') ?? '';
  const labelledBy = (el.getAttribute?.('aria-labelledby') ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map(id => (typeof document !== 'undefined' ? document.getElementById?.(id)?.textContent ?? '' : ''))
    .join(' ');
  const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
  return `${ariaLabel} ${title} ${labelledBy} ${text.length <= 28 ? text : ''}`.trim();
}

function focusWorkshopBriefAnchor(briefEl: HTMLElement): void {
  try {
    briefEl.scrollIntoView?.({ block: 'nearest' });
  } catch { /* ignore */ }
  const primaryBtn = briefEl.querySelector?.<HTMLElement>(
    '[data-workshop-primary-chip], [data-workshop-brief-choice], [data-workshop-action]'
  );
  if (primaryBtn && typeof primaryBtn.focus === 'function') {
    primaryBtn.focus();
  }
}

function findWorkshopBriefSectionToggle(): HTMLElement | undefined {
  if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return undefined;
  const candidates = Array.from(document.querySelectorAll<HTMLElement>(
    'aside button, aside [role="button"], aside summary, button, [role="button"], summary'
  ));
  return candidates.find(el => {
    if (!isDomElementVisible(el)) return false;
    if (el.closest?.('.wn-native') || el.closest?.('.wn') || el.closest?.('.wn-brief') || el.closest?.('dialog') || el.closest?.('nav')) {
      return false;
    }
    const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    return (
      text === '数据源接入引导' ||
      text === 'Data source setup guide' ||
      text === 'Adapter 初始化引导' ||
      text === 'Adapter setup guide' ||
      text === '需求简要' ||
      text === 'Business brief'
    );
  });
}

function findNativeSessionPanelToggle(): HTMLElement | undefined {
  if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return undefined;
  const primaryPattern = /会话面板|Session\s*panel/i;
  const fallbackPattern = /右侧面板|右侧栏|Right\s*panel|Right\s*sidebar|Context\s*panel/i;
  const buttons = Array.from(document.querySelectorAll<HTMLElement>('button, [role="button"]'));
  const isHostChromeControl = (btn: HTMLElement) =>
    isDomElementVisible(btn) &&
    !btn.closest?.('.wn-native') &&
    !btn.closest?.('.wn') &&
    !btn.closest?.('.wn-brief') &&
    !btn.closest?.('dialog') &&
    !btn.closest?.('nav') &&
    !btn.closest?.('[data-composer-card]');

  const direct = buttons.find(btn => isHostChromeControl(btn) && primaryPattern.test(getAccessibleControlLabel(btn)));
  if (direct) return direct;

  const attrToggle = Array.from(document.querySelectorAll<HTMLElement>(
    '[data-session-panel-toggle], [data-panel-toggle="right"], [data-sidebar-toggle="right"], [data-testid*="session-panel" i], [data-testid*="right-panel" i]'
  )).find(isHostChromeControl);
  if (attrToggle) return attrToggle;

  return buttons.find(btn => isHostChromeControl(btn) && fallbackPattern.test(getAccessibleControlLabel(btn)));
}

export type WorkshopPromptDispatchMode = 'send' | 'fill';

export function inferWorkshopPromptMode(prompt: string): WorkshopPromptDispatchMode {
  const cleaned = prompt.trim();
  if (!cleaned) return 'fill';
  if (
    /[：:]\s*$|\.{3,}\s*$|…\s*$/.test(cleaned) ||
    /地址是[：:]\s*$|输入.*地址|粘贴.*链接|贴出.*链接|提供.*(?:URL|地址|链接)/i.test(cleaned)
  ) {
    return 'fill';
  }
  return 'send';
}

function findActiveComposerElement(): HTMLElement | null {
  if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return null;
  const candidates = Array.from(document.querySelectorAll<HTMLElement>(
    '[data-composer-input="true"], [data-composer-input], textarea[data-composer-input], [contenteditable="true"][role="textbox"]'
  ));
  return candidates.find(node => {
    if (!node.isConnected) return false;
    if (node.closest?.('dialog') || node.closest?.('.wn')) return false;
    if (node.getAttribute?.('aria-disabled') === 'true' || (node as HTMLInputElement).disabled) return false;
    const rect = typeof node.getBoundingClientRect === 'function' ? node.getBoundingClientRect() : null;
    return !rect || !hasDomLayoutEngine() || (rect.width > 0 && rect.height > 0);
  }) ?? null;
}

function populateActiveComposerElement(prompt: string): HTMLElement | null {
  const cleaned = prompt.trim();
  if (!cleaned) return null;
  const el = findActiveComposerElement();
  if (!el) return null;
  try {
    const isTextControl =
      (typeof HTMLTextAreaElement !== 'undefined' && el instanceof HTMLTextAreaElement) ||
      (typeof HTMLInputElement !== 'undefined' && el instanceof HTMLInputElement);
    if (isTextControl) {
      const proto = typeof HTMLTextAreaElement !== 'undefined' && el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(el, cleaned);
      else el.value = cleaned;
      el.focus();
      el.setSelectionRange?.(cleaned.length, cleaned.length);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return el.value === cleaned ? el : null;
    }
    if (el.isContentEditable || el.getAttribute('contenteditable') === 'true') {
      const firstLine = cleaned.split(/\r?\n/)[0]?.trim() || cleaned;
      const probe = firstLine.slice(0, Math.min(12, firstLine.length));
      const lex = (el as any).__lexicalEditor;
      const isLexical = el.getAttribute('data-lexical-editor') === 'true' || Boolean(lex);
      el.focus();
      const sel = typeof window !== 'undefined' ? window.getSelection?.() : null;
      if (lex && typeof lex.update === 'function') {
        try {
          lex.update(() => {
            const root = lex.getEditorState?.()?._nodeMap?.get?.('root');
            if (root && typeof root.clear === 'function') {
              root.clear();
            } else if (root && typeof root.select === 'function' && typeof root.getChildrenSize === 'function') {
              root.select(0, root.getChildrenSize());
            }
          }, { discrete: true });
        } catch { /* ignore */ }
      } else if ((el.textContent ?? '').length > 0) {
        if (sel && typeof document.createRange === 'function') {
          const range = document.createRange();
          range.selectNodeContents(el);
          sel.removeAllRanges();
          sel.addRange(range);
        }
        try {
          document.execCommand?.('selectAll');
          document.execCommand?.('delete');
        } catch { /* ignore */ }
      }
      if (typeof ClipboardEvent === 'function' && typeof DataTransfer === 'function') {
        try {
          const dt = new DataTransfer();
          dt.setData('text/plain', cleaned);
          const pasteEv = new ClipboardEvent('paste', {
            clipboardData: dt,
            bubbles: true,
            cancelable: true
          });
          const notCancelled = el.dispatchEvent(pasteEv);
          if (!notCancelled || (el.textContent ?? '').includes(probe)) {
            if (document.activeElement !== el) el.focus();
            return el;
          }
        } catch { /* fallback to execCommand below */ }
      }
      if (sel && typeof document.createRange === 'function') {
        const range = document.createRange();
        range.selectNodeContents(el);
        sel.removeAllRanges();
        sel.addRange(range);
      }
      const inserted = typeof document.execCommand === 'function'
        ? document.execCommand('insertText', false, cleaned)
        : false;
      if ((inserted && (el.textContent ?? '').includes(probe)) || isLexical) {
        if (!isLexical && sel && typeof document.createRange === 'function') {
          const endRange = document.createRange();
          endRange.selectNodeContents(el);
          endRange.collapse(false);
          sel.removeAllRanges();
          sel.addRange(endRange);
        }
        if (document.activeElement !== el) el.focus();
        return el;
      }
      el.textContent = cleaned;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      if (sel && typeof document.createRange === 'function') {
        const range = document.createRange();
        range.selectNodeContents(el);
        range.collapse(false);
        sel.removeAllRanges();
        sel.addRange(range);
      }
      if (document.activeElement !== el) el.focus();
      return (el.textContent ?? '').trim().includes(probe) ? el : null;
    }
  } catch {
    return null;
  }
  return null;
}

function findComposerSendButton(composerEl: HTMLElement): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const liveEl = composerEl.isConnected ? composerEl : findActiveComposerElement();
  const root: ParentNode =
    liveEl?.closest?.('[data-composer-card], form') ??
    liveEl?.parentElement ??
    document;
  const buttons = Array.from(root.querySelectorAll<HTMLElement>('button'));
  const isUsable = (btn: HTMLElement): boolean => {
    if (!isDomElementVisible(btn)) return false;
    if ((btn as HTMLButtonElement).disabled) return false;
    if (btn.getAttribute('aria-disabled') === 'true' || btn.hasAttribute('data-sending')) return false;
    if (btn.closest?.('.wn-native') || btn.closest?.('.wn') || btn.closest?.('.wn-brief') || btn.closest?.('dialog')) {
      return false;
    }
    const label = getAccessibleControlLabel(btn);
    if (/停止|取消|正在发送|继续生成|Stop|Cancel|Sending|Continue/i.test(label)) return false;
    return true;
  };

  const submitType = buttons.find(btn => isUsable(btn) && btn.getAttribute('type') === 'submit');
  if (submitType) return submitType;

  const labelledSend = buttons.find(btn => {
    if (!isUsable(btn)) return false;
    const label = `${btn.getAttribute('aria-label') ?? ''} ${btn.getAttribute('title') ?? ''}`.trim();
    return /发送|Send|Submit/i.test(label);
  });
  if (labelledSend) return labelledSend;

  if (liveEl?.closest?.('[data-composer-card]')) {
    const arrowBtn = buttons.find(btn =>
      isUsable(btn) &&
      !btn.hasAttribute('aria-haspopup') &&
      Boolean(btn.querySelector?.('svg path[d^="M8.3125"]'))
    );
    if (arrowBtn) return arrowBtn;

    const trailingSvgButtons = buttons.filter(btn =>
      isUsable(btn) &&
      !btn.hasAttribute('aria-haspopup') &&
      !btn.closest?.('[data-composer-overlay]') &&
      (btn.textContent ?? '').trim() === '' &&
      Boolean(btn.querySelector?.('svg'))
    );
    if (trailingSvgButtons.length > 0) {
      return trailingSvgButtons[trailingSvgButtons.length - 1];
    }
  }
  return null;
}

function scheduleComposerFrame(cb: () => void): void {
  if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
    window.requestAnimationFrame(() => cb());
  } else {
    setTimeout(cb, 16);
  }
}

function submitPopulatedComposer(initialEl: HTMLElement, maxFrames = 4, retryUntilIdleMs = 0): void {
  let attempt = 0;
  const deadline = retryUntilIdleMs > 0 ? Date.now() + retryUntilIdleMs : 0;
  const step = () => {
    attempt += 1;
    const liveEl = initialEl.isConnected ? initialEl : findActiveComposerElement();
    if (!liveEl) return;
    const sendBtn = findComposerSendButton(liveEl);
    if (sendBtn) {
      sendBtn.click();
      return;
    }
    if (attempt < maxFrames) {
      scheduleComposerFrame(step);
      return;
    }
    if (deadline > 0 && Date.now() < deadline) {
      setTimeout(step, 120);
      return;
    }
    try {
      liveEl.focus();
      liveEl.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Enter',
        code: 'Enter',
        bubbles: true,
        cancelable: true
      }));
    } catch { /* ignore */ }
  };
  scheduleComposerFrame(step);
}

export type ExtractedTurnChoice = Readonly<{
  id: string;
  num: string;
  label: string;
  cleanLabel: string;
  description?: string;
  title: string;
  prompt: string;
  mode: WorkshopPromptDispatchMode;
  primary: boolean;
  recommended: boolean;
}>;

function stripEmojisAndCollapse(input: string): string {
  return input
    .replace(/[\p{Extended_Pictographic}\uFE0F]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function truncateChipLabel(text: string, maxChars = 28): string {
  const clean = stripEmojisAndCollapse(text);
  if (clean.length <= maxChars) return clean;
  return clean.slice(0, maxChars - 1).trimEnd() + '…';
}

function resolveChatNodeTurn(node: any): number | undefined {
  if (!node || typeof node !== 'object') return undefined;
  if (typeof node.data?.turn === 'number') return node.data.turn;
  const locTurn = node.location?.turn;
  if (typeof locTurn === 'number') return locTurn;
  if (locTurn && typeof locTurn.turn === 'number') return locTurn.turn;
  if (typeof node.turn === 'number') return node.turn;
  return undefined;
}

function extractTextFromBlocks(blocks: unknown): string {
  if (!Array.isArray(blocks)) return '';
  return blocks
    .filter((b: any) => b && b.kind === 'text' && typeof b.text === 'string')
    .map((b: any) => b.text)
    .join('\n')
    .trim();
}

function parseNumberedChoicesFromText(text: string): readonly ExtractedTurnChoice[] {
  if (!text || !text.trim()) return [];
  const lines = text.split(/\r?\n/);
  const groups: Array<Array<{ num: number; rawBody: string }>> = [];
  let currentGroup: Array<{ num: number; rawBody: string }> = [];
  let inFence = false;

  for (const rawLine of lines) {
    if (/^\s*(?:```|~~~)/.test(rawLine)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const m = /^\s*(?:[-*•]\s*)?\*{0,2}([1-9]\d*)[.、)）]\*{0,2}\s+(.+?)\s*$/.exec(rawLine);
    if (!m) continue;
    const num = Number(m[1]);
    const rawBody = m[2].trim();
    if (!rawBody) continue;
    if (num === 1) {
      if (currentGroup.length > 0) groups.push(currentGroup);
      currentGroup = [{ num: 1, rawBody }];
    } else if (currentGroup.length > 0 && num === currentGroup[currentGroup.length - 1].num + 1) {
      currentGroup.push({ num, rawBody });
    }
  }
  if (currentGroup.length > 0) groups.push(currentGroup);

  const validGroups = groups.filter(g => g[0]?.num === 1 && g.length >= 2 && g.length <= 8);
  if (validGroups.length === 0) return [];
  const chosen = validGroups[validGroups.length - 1];

  const drafts = chosen.map(item => {
    const cleanFull = stripEmojisAndCollapse(
      item.rawBody
        .replace(/\*\*/g, '')
        .replace(/__/g, '')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/^\*+|\*+$/g, '')
    );
    const recommended = /(?:\(|（|\[)\s*(?:推荐|Recommended)\s*(?:\)|）|\])|(?:—|-|·)\s*推荐/i.test(cleanFull);
    const withoutRec = cleanFull
      .replace(/\s*(?:(?:\(|（|\[)\s*(?:推荐|Recommended)\s*(?:\)|）|\])|(?:—|-|·)\s*推荐)\s*/gi, ' ')
      .replace(/\s+([：:])/g, '$1')
      .replace(/\s+/g, ' ')
      .trim();

    let headPhrase = withoutRec || cleanFull;
    let tailDesc = '';
    const sepMatch = /^(.{2,}?)(?:[：:]|\s+(?:—|--|-)\s+)(.*)$/.exec(headPhrase);
    if (sepMatch && sepMatch[1].trim().length >= 2) {
      headPhrase = sepMatch[1].trim();
      tailDesc = (sepMatch[2] ?? '').trim();
    }
    const prefix = `${item.num}. `;
    const maxBodyLen = Math.max(8, 28 - prefix.length);
    const parenMatch = /^(.{3,}?)\s*(?:（([^）]*)）|\(([^)]*)\))\s*$/.exec(headPhrase);
    if (parenMatch && parenMatch[1].trim().length >= 3 && (headPhrase.length > maxBodyLen || !tailDesc)) {
      headPhrase = parenMatch[1].trim();
      if (!tailDesc) tailDesc = (parenMatch[2] ?? parenMatch[3] ?? '').trim();
    }
    const promptPhrase = headPhrase;
    const cleanLabel = `${prefix}${promptPhrase || withoutRec}`;
    const shortDisplay = headPhrase.length > maxBodyLen
      ? headPhrase.slice(0, maxBodyLen - 1).trimEnd() + '…'
      : headPhrase;
    const chipLabel = truncateChipLabel(`${prefix}${shortDisplay}`, 28);
    const fullTitle = `${prefix}${cleanFull}`;
    const isPasteUrlChoice =
      /(?:输入|贴出|粘贴|提供|填写|补充|给出).*(?:地址|链接|URL|域名|端点|endpoint)/i.test(cleanFull) ||
      /[：:]\s*$/.test(withoutRec);
    const mode: WorkshopPromptDispatchMode = isPasteUrlChoice ? 'fill' : 'send';
    const prompt = isPasteUrlChoice
      ? `${item.num}. 平台地址：`
      : cleanLabel;

    return {
      num: String(item.num),
      label: chipLabel,
      cleanLabel,
      ...(tailDesc ? { description: tailDesc } : {}),
      title: fullTitle,
      prompt,
      mode,
      recommended
    };
  });

  const recIdx = drafts.findIndex(d => d.recommended);
  const primaryIdx = recIdx >= 0 ? recIdx : 0;
  return drafts.map((d, idx) => ({
    id: `turn-choice-${d.num}`,
    num: d.num,
    label: d.label,
    cleanLabel: d.cleanLabel,
    ...(d.description ? { description: d.description } : {}),
    title: d.title,
    prompt: d.prompt,
    mode: d.mode,
    recommended: d.recommended,
    primary: idx === primaryIdx
  }));
}

export function extractNumberedTurnChoices(nodes: unknown, turnIndex: number): readonly ExtractedTurnChoice[] {
  if (!nodes || typeof turnIndex !== 'number' || !Number.isFinite(turnIndex)) return [];
  let nodeList: any[];
  if (Array.isArray(nodes)) {
    nodeList = nodes;
  } else if (typeof (nodes as any).values === 'function') {
    nodeList = Array.from((nodes as any).values());
  } else if (typeof (nodes as any)[Symbol.iterator] === 'function') {
    nodeList = Array.from(nodes as Iterable<any>);
  } else {
    return [];
  }

  const assistantEntries: Array<{ order: number; text: string }> = [];
  let tailFallbackText = '';

  for (let i = 0; i < nodeList.length; i += 1) {
    const node = nodeList[i];
    if (resolveChatNodeTurn(node) !== turnIndex) continue;
    if (node.kind === 'assistant-step' || node.kind === 'assistant-message' || node.kind === 'assistant' || node.role === 'assistant') {
      const text =
        extractTextFromBlocks(node.data?.blocks ?? node.blocks) ||
        (typeof node.data?.text === 'string' ? node.data.text.trim() : '') ||
        (typeof node.text === 'string' ? node.text.trim() : '') ||
        (typeof node.content === 'string' ? node.content.trim() : '');
      if (text) {
        const order = typeof node.data?.step === 'number'
          ? node.data.step
          : typeof node.anchorSeq === 'number'
            ? node.anchorSeq
            : i;
        assistantEntries.push({ order, text });
      }
    } else if (node.kind === 'turn-tail' && node.data?.closing?.blocks) {
      const closingText = extractTextFromBlocks(node.data.closing.blocks);
      if (closingText) tailFallbackText = closingText;
    }
  }

  assistantEntries.sort((a, b) => a.order - b.order);
  for (let idx = assistantEntries.length - 1; idx >= 0; idx -= 1) {
    const parsed = parseNumberedChoicesFromText(assistantEntries[idx].text);
    if (parsed.length >= 2 && parsed.length <= 8) return parsed;
  }
  if (assistantEntries.length > 1) {
    const combined = parseNumberedChoicesFromText(assistantEntries.map(e => e.text).join('\n'));
    if (parsedLenValid(combined)) return combined;
  }
  if (tailFallbackText) {
    const parsedTail = parseNumberedChoicesFromText(tailFallbackText);
    if (parsedLenValid(parsedTail)) return parsedTail;
  }
  return [];
}

function parsedLenValid(items: readonly ExtractedTurnChoice[]): boolean {
  return items.length >= 2 && items.length <= 8;
}

function makeSnoozeKey(targetId: string, revision: string | number): string {
  return `${targetId}@${revision}`;
}

function loadSnoozeRecords(): Record<string, number> {
  const merged: Record<string, number> = {};
  const now = Date.now();
  for (const [k, until] of memorySnoozeMap) {
    if (until > now) merged[k] = until;
    else memorySnoozeMap.delete(k);
  }
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const raw = window.sessionStorage.getItem(SNOOZE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          for (const [k, val] of Object.entries(parsed)) {
            if (typeof val === 'number' && val > now) {
              merged[k] = val;
              memorySnoozeMap.set(k, val);
            }
          }
        }
      }
    }
  } catch { /* sessionStorage may be unavailable in headless or isolated contexts */ }
  return merged;
}

function persistSnoozeRecords(records: Record<string, number>): void {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(SNOOZE_STORAGE_KEY, JSON.stringify(records));
    }
  } catch { /* in-memory fallback remains active */ }
}

export function snoozeTargetAlert(targetIds: readonly string[], revision: string | number, ttlMs = SNOOZE_TTL_MS): void {
  const records = loadSnoozeRecords();
  const until = Date.now() + ttlMs;
  for (const id of targetIds) {
    if (!id) continue;
    const k = makeSnoozeKey(id, revision);
    records[k] = until;
    memorySnoozeMap.set(k, until);
  }
  persistSnoozeRecords(records);
}

export function unsnoozeTargetAlert(targetIds: readonly string[], revision: string | number): void {
  const records = loadSnoozeRecords();
  for (const id of targetIds) {
    const k = makeSnoozeKey(id, revision);
    delete records[k];
    memorySnoozeMap.delete(k);
  }
  persistSnoozeRecords(records);
}

export function isTargetAlertSnoozed(targetId: string, revision: string | number): boolean {
  if (!targetId) return false;
  const records = loadSnoozeRecords();
  const until = records[makeSnoozeKey(targetId, revision)];
  return typeof until === 'number' && until > Date.now();
}

function formatCompactTime(iso?: string): string {
  if (!iso) return '';
  const cleaned = iso.replace('T', ' ');
  return cleaned.length >= 16 ? cleaned.slice(0, 16) : cleaned;
}

function humanizeProvenanceField(field: string): string {
  if (!field) return msg('实体');
  if (field === 'title') return msg('标题');
  if (field === 'plannedDate') return msg('计划日期');
  if (field === 'actualDate') return msg('实际日期');
  if (field === 'state') return msg('状态');
  return field;
}

type DataAnomalyCategory = 'wrong-status' | 'missing-item' | 'wrong-link' | 'stale-data' | 'other';

async function copyTextSafely(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fallback to execCommand copy below */ }
  try {
    if (typeof document !== 'undefined' && typeof document.createElement === 'function' && document.body) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-9999px';
      ta.style.left = '-9999px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const copied = typeof document.execCommand === 'function' ? document.execCommand('copy') : false;
      document.body.removeChild(ta);
      return copied;
    }
  } catch { /* ignore */ }
  return false;
}

type Choice = NativeAddress & { title: string };
type Preview = { operation: BindingAction | 'discard'; ticket: string; target?: BindingLabel };
type BindingReply = { ok: boolean; page?: BindingPage; ticket?: string; receipt?: object };
type BindableTargetItem = {
  kind: 'requirement' | 'phase' | 'task';
  id: string;
  requirementId: string;
  title: string;
  state: string;
  subtitle: string;
};
function hasWorkspaceVisible(spaces: any, workspaceId: string): boolean {
  try {
    const snap = spaces?.getSnapshot?.();
    if (!snap || (snap.phase !== undefined && snap.phase !== 'ready') || !Array.isArray(snap.items)) return false;
    return snap.items.some((w: any) => String(w?.workspaceId ?? w?.id ?? '') === workspaceId);
  } catch {
    return false;
  }
}

export function waitForWorkspaceVisible(spaces: any, workspaceId: string | undefined, timeoutMs = 1500): Promise<boolean> {
  if (!workspaceId || !spaces || typeof spaces.getSnapshot !== 'function') {
    return Promise.resolve(false);
  }
  if (hasWorkspaceVisible(spaces, workspaceId)) {
    return Promise.resolve(true);
  }
  if (typeof spaces.subscribe !== 'function') {
    return Promise.resolve(false);
  }
  return new Promise<boolean>(resolve => {
    let settled = false;
    let unsub: (() => void) | undefined;
    const finish = (found: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { unsub?.(); } catch { /* ignore */ }
      resolve(found);
    };
    const timer = setTimeout(() => finish(hasWorkspaceVisible(spaces, workspaceId)), timeoutMs);
    try {
      unsub = spaces.subscribe(() => {
        if (hasWorkspaceVisible(spaces, workspaceId)) finish(true);
      });
      if (hasWorkspaceVisible(spaces, workspaceId)) finish(true);
    } catch {
      finish(hasWorkspaceVisible(spaces, workspaceId));
    }
  });
}

export type WorkshopOpenOptions = Readonly<{
  cwd?: string;
  workspaceId?: string;
  prompt?: string;
}>;

export type NativeUI = ReturnType<typeof createNativeUI>;

const key = (a: NativeAddress) => JSON.stringify([a.workspaceId, a.sessionId]);
const short = (id: string) => id.replace(/^session-/, '').slice(0, 8);
const plain = (t: BusinessTarget): BusinessTarget => ({ kind: t.kind, id: t.id, requirementId: t.requirementId });
const wireTarget = (t: SessionBindTarget): BusinessTarget => ({
  kind: t.kind,
  id: t.id,
  requirementId: t.requirementId || t.id
});
const same = (t: BusinessTarget, other: BusinessTarget) => t.kind === other.kind && t.id === other.id && t.requirementId === other.requirementId;
const names = { focus: '设为主目标', attach: '只关联', clear: '取消主目标', detach: '解除关联', discard: '解除不可用关联' };
const display = (label: BindingLabel) => label.reference ? label.reference.source + ' · ' + label.reference.number
  + (label.reference.revision ? msg(' · 第 ') + label.reference.revision + msg(' 版') : '')
  + (label.reference.stale ? msg(' · 来源断连，当前待核') : '') : label.id;
const states = { running: '进行中', completed: '已完成', failed: '失败', cancelled: '已取消', unknown: '结果未知' };
const base = '/__worknerve_next';

export function createNativeUI(React: WorkbenchReact, ctx: any, options?: CreateNativeUIOptions) {
  const h = React.createElement;
  const subscribeEvents = options?.subscribeEnterpriseEvents ?? defaultSubscribeEnterpriseEvents;
  const sessions = ctx.sessions.list, spaces = ctx.workspaces.list;
  const exit = () => ctx.layout.selectPanel(null);
  let locate: (BusinessTarget & { from: string }) | undefined;
  let liveSnapshot: NextGenWorkspaceSnapshot | null = null;
  const snapshotListeners = new Set<() => void>();
  function syncSnapshot(next: NextGenWorkspaceSnapshot | null) {
    if (liveSnapshot === next) return;
    liveSnapshot = next;
    for (const fn of [...snapshotListeners]) fn();
  }
  const subscribeSnapshot = (fn: () => void) => {
    snapshotListeners.add(fn);
    return () => { snapshotListeners.delete(fn); };
  };
  const getLiveSnapshot = () => liveSnapshot;
  function choice(): Choice | undefined {
    const active = Object.values(sessions.getSnapshot().byId).filter((s: any) => s.retainedBy?.mainView > 0) as { id: string }[];
    const list = spaces.getSnapshot();
    if (active.length !== 1 || list.phase !== 'ready') return;
    const sessionId = active[0].id;
    const matches = list.items.filter((w: any) => w.sessionIds.includes(sessionId));
    if (matches.length !== 1 || list.archivedSessionIds.includes(sessionId)) return;
    return { workspaceId: matches[0].workspaceId, title: matches[0].title, sessionId };
  }
  const current = () => { const a = choice(); return a ? key(a) : ''; };
  const subscribe = (listener: () => void) => {
    const a = sessions.subscribe(listener), b = spaces.subscribe(listener);
    return () => { a(); b(); };
  };

  function resolveSessionWorkspace(sessionId?: string): { workspaceId?: string; cwd?: string; status?: string } {
    if (!sessionId) return {};
    try {
      const wsSnap = spaces.getSnapshot();
      const items = wsSnap && (wsSnap.phase === undefined || wsSnap.phase === 'ready') && Array.isArray(wsSnap.items)
        ? wsSnap.items
        : [];
      let match = items.find((w: any) => Array.isArray(w?.sessionIds) && w.sessionIds.includes(sessionId));
      const sessObj = sessions?.getSnapshot?.()?.byId?.[sessionId] as any;
      if (!match && sessObj?.workspaceId) {
        match = items.find((w: any) => String(w?.workspaceId ?? w?.id ?? '') === String(sessObj.workspaceId));
      }
      const folderPath = typeof match?.path === 'string' && match.path
        ? match.path
        : typeof match?.cwd === 'string' && match.cwd
          ? match.cwd
          : typeof sessObj?.path === 'string' && sessObj.path
            ? sessObj.path
            : typeof sessObj?.cwd === 'string' && sessObj.cwd
              ? sessObj.cwd
              : undefined;
      const workspaceId = match?.workspaceId ?? match?.id ?? sessObj?.workspaceId;
      const status = typeof sessObj?.status === 'string' ? sessObj.status : undefined;
      return {
        ...(workspaceId ? { workspaceId: String(workspaceId) } : {}),
        ...(folderPath ? { cwd: folderPath } : {}),
        ...(status ? { status } : {})
      };
    } catch {
      return {};
    }
  }

  function dispatchWorkshopPrompt(
    prompt: string,
    opts?: { mode?: WorkshopPromptDispatchMode; workspaceId?: string; retryUntilIdleMs?: number }
  ): boolean {
    const cleaned = prompt.trim();
    if (!cleaned) return false;
    const mode: WorkshopPromptDispatchMode = opts?.mode ?? inferWorkshopPromptMode(cleaned);
    const retryMs = opts?.retryUntilIdleMs ?? 0;
    const composerEl = populateActiveComposerElement(cleaned);
    if (composerEl) {
      if (mode === 'send') {
        submitPopulatedComposer(composerEl, 4, retryMs);
      }
      return true;
    }
    if (opts?.workspaceId) {
      ctx.uiWorkspace?.startSession?.(opts.workspaceId, { prompt: cleaned, whenDraftExists: 'replace' });
      if (mode === 'send') {
        setTimeout(() => {
          const mounted = findActiveComposerElement();
          if (mounted) submitPopulatedComposer(mounted, 4, retryMs);
        }, 60);
      }
      return true;
    }
    return false;
  }

  function openOrFocusWorkshopBriefDrawer(
    workspaceId: string | undefined,
    fallbackChip: StarterChipItem | undefined
  ) {
    if (typeof document !== 'undefined' && typeof document.querySelector === 'function') {
      const visibleBrief = document.querySelector('[data-workshop-workflow-brief]');
      if (isDomElementVisible(visibleBrief)) {
        focusWorkshopBriefAnchor(visibleBrief);
        return;
      }
      const sectionToggle = findWorkshopBriefSectionToggle();
      if (sectionToggle) {
        sectionToggle.click();
        setTimeout(() => {
          const briefAfterExpand = document.querySelector('[data-workshop-workflow-brief]');
          if (isDomElementVisible(briefAfterExpand)) focusWorkshopBriefAnchor(briefAfterExpand);
        }, 80);
        return;
      }
      const drawerToggle = findNativeSessionPanelToggle();
      if (drawerToggle) {
        drawerToggle.click();
        setTimeout(() => {
          const briefAfterOpen = document.querySelector('[data-workshop-workflow-brief]');
          if (isDomElementVisible(briefAfterOpen)) {
            focusWorkshopBriefAnchor(briefAfterOpen);
            return;
          }
          const innerToggle = findWorkshopBriefSectionToggle();
          if (innerToggle) {
            innerToggle.click();
            setTimeout(() => {
              const briefFinal = document.querySelector('[data-workshop-workflow-brief]');
              if (isDomElementVisible(briefFinal)) focusWorkshopBriefAnchor(briefFinal);
            }, 80);
          }
        }, 120);
        return;
      }
    }
    if (fallbackChip?.kind === 'open-map') {
      ctx.layout.selectPanel('worknerve');
    } else if (fallbackChip?.prompt) {
      dispatchWorkshopPrompt(fallbackChip.prompt, { workspaceId });
    }
  }

  const workflowCache = new Map<string, WorkshopWorkflowResponse | null>();
  const workflowInFlight = new Map<string, Promise<void>>();
  const workflowListeners = new Set<() => void>();
  let workflowVersion = 0;
  let workflowSseUnsub: (() => void) | null = null;
  const activeWorkflowCwds = new Map<string, { count: number; workspaceId?: string }>();

  function notifyWorkflowListeners() {
    workflowVersion += 1;
    for (const fn of [...workflowListeners]) fn();
  }

  function fetchWorkshopWorkflow(cwd: string, workspaceId?: string, force = false): Promise<void> {
    const cleanCwd = cwd.trim();
    if (!cleanCwd) return Promise.resolve();
    const existing = workflowInFlight.get(cleanCwd);
    if (existing && !force) return existing;
    const params = new URLSearchParams({ cwd: cleanCwd });
    if (workspaceId) params.set('workspaceId', workspaceId);
    const task = fetch('/__worknerve_enterprise/workshop/workflow?' + params.toString(), {
      credentials: 'same-origin',
      cache: 'no-store'
    })
      .then(r => (r.ok ? r.json() : null))
      .then((data: WorkshopWorkflowResponse | null) => {
        workflowCache.set(cleanCwd, data && typeof data === 'object' ? data : null);
        notifyWorkflowListeners();
      })
      .catch(() => {
        if (!workflowCache.has(cleanCwd)) {
          workflowCache.set(cleanCwd, null);
          notifyWorkflowListeners();
        }
      })
      .finally(() => {
        if (workflowInFlight.get(cleanCwd) === task) {
          workflowInFlight.delete(cleanCwd);
        }
      });
    workflowInFlight.set(cleanCwd, task);
    return task;
  }

  async function mutateWorkshopWorkflow(
    cwd: string | undefined,
    workspaceId: string | undefined,
    action: 'rewind' | 'reset'
  ): Promise<boolean> {
    const cleanCwd = cwd?.trim();
    if (!cleanCwd && !workspaceId) return false;
    try {
      const res = await fetch('/__worknerve_enterprise/workshop/workflow', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-WorkNerve-Owner-Action': '1'
        },
        cache: 'no-store',
        body: JSON.stringify({
          ...(cleanCwd ? { cwd: cleanCwd } : {}),
          ...(workspaceId ? { workspaceId } : {}),
          action
        })
      });
      if (!res.ok) return false;
      const data = (await res.json().catch(() => null)) as WorkshopWorkflowResponse | null;
      if (cleanCwd && data && typeof data === 'object' && typeof data.trusted === 'boolean') {
        workflowCache.set(cleanCwd, data);
        notifyWorkflowListeners();
      } else if (cleanCwd) {
        await fetchWorkshopWorkflow(cleanCwd, workspaceId, true);
      }
      return true;
    } catch {
      return false;
    }
  }

  function ensureWorkflowSseSubscription() {
    if (workflowSseUnsub || activeWorkflowCwds.size === 0) return;
    workflowSseUnsub = subscribeEvents(ev => {
      let shouldRefresh = WORKSHOP_WORKFLOW_SSE_EVENTS.has(ev.type);
      if (!shouldRefresh && ev.type === 'message' && typeof ev.data === 'string') {
        try {
          const parsed = JSON.parse(ev.data);
          if (parsed && typeof parsed.type === 'string' && WORKSHOP_WORKFLOW_SSE_EVENTS.has(parsed.type)) {
            shouldRefresh = true;
          }
        } catch { /* ignore */ }
      }
      if (!shouldRefresh) return;
      for (const [cwdKey, meta] of [...activeWorkflowCwds.entries()]) {
        void fetchWorkshopWorkflow(cwdKey, meta.workspaceId, true);
      }
    });
  }

  function releaseWorkflowSseIfIdle() {
    if (activeWorkflowCwds.size === 0 && workflowSseUnsub) {
      const unsub = workflowSseUnsub;
      workflowSseUnsub = null;
      unsub();
    }
  }

  const subscribeWorkflowStore = (listener: () => void) => {
    workflowListeners.add(listener);
    return () => { workflowListeners.delete(listener); };
  };

  const mountedHeaderSessions = new Map<string, number>();
  const headerMountListeners = new Set<() => void>();
  let headerMountVersion = 0;
  function notifyHeaderMount() {
    headerMountVersion += 1;
    for (const fn of [...headerMountListeners]) fn();
  }
  const subscribeHeaderMount = (listener: () => void) => {
    headerMountListeners.add(listener);
    return () => { headerMountListeners.delete(listener); };
  };

  type BoundWorkshopWorkspaceSummary = Readonly<{
    workspaceId?: string;
    cwd: string;
    label?: string;
  }>;
  let boundWorkspacesCache: readonly BoundWorkshopWorkspaceSummary[] = [];
  let boundWorkspacesLoaded = false;
  let boundWorkspacesInFlight: Promise<void> | null = null;
  const boundWorkspacesListeners = new Set<() => void>();
  let boundWorkspacesVersion = 0;
  function notifyBoundWorkspaces() {
    boundWorkspacesVersion += 1;
    for (const fn of [...boundWorkspacesListeners]) fn();
  }
  const subscribeBoundWorkspaces = (listener: () => void) => {
    boundWorkspacesListeners.add(listener);
    return () => { boundWorkspacesListeners.delete(listener); };
  };
  function fetchBoundWorkshopWorkspaces(force = false): Promise<void> {
    if (boundWorkspacesInFlight && !force) return boundWorkspacesInFlight;
    if (boundWorkspacesLoaded && !force) return Promise.resolve();
    const task = fetch('/__worknerve_enterprise/workshop/workspaces', {
      credentials: 'same-origin',
      cache: 'no-store'
    })
      .then(r => (r.ok ? r.json() : null))
      .then((data: any) => {
        boundWorkspacesLoaded = true;
        if (data && data.ok !== false && Array.isArray(data.boundWorkspaces)) {
          boundWorkspacesCache = data.boundWorkspaces
            .filter((w: any) => w && (typeof w.cwd === 'string' || typeof w.workspacePath === 'string'))
            .map((w: any) => ({
              ...(typeof w.workspaceId === 'string' && w.workspaceId ? { workspaceId: w.workspaceId } : {}),
              cwd: typeof w.cwd === 'string' && w.cwd ? w.cwd : String(w.workspacePath),
              ...(typeof w.label === 'string' && w.label ? { label: w.label } : {})
            }));
          notifyBoundWorkspaces();
        }
      })
      .catch(() => {
        boundWorkspacesLoaded = true;
      })
      .finally(() => {
        if (boundWorkspacesInFlight === task) boundWorkspacesInFlight = null;
      });
    boundWorkspacesInFlight = task;
    return task;
  }

  function resolveWorkspaceEntry(wsId?: string): { workspaceId?: string; cwd?: string } {
    if (!wsId) return {};
    try {
      const wsSnap = spaces?.getSnapshot?.();
      const items = wsSnap && (wsSnap.phase === undefined || wsSnap.phase === 'ready') && Array.isArray(wsSnap.items)
        ? wsSnap.items
        : [];
      const match = items.find((w: any) => String(w?.workspaceId ?? w?.id ?? '') === String(wsId));
      const folderPath = typeof match?.path === 'string' && match.path
        ? match.path
        : typeof match?.cwd === 'string' && match.cwd
          ? match.cwd
          : undefined;
      if (match || folderPath) {
        return {
          workspaceId: String(match?.workspaceId ?? match?.id ?? wsId),
          ...(folderPath ? { cwd: folderPath } : {})
        };
      }
      const bound = boundWorkspacesCache.find(b => b.workspaceId === wsId);
      if (bound) return { workspaceId: wsId, cwd: bound.cwd };
      return { workspaceId: wsId };
    } catch {
      return { workspaceId: wsId };
    }
  }

  function isSessionPreTurn1Draft(sessionId?: string): boolean {
    if (!sessionId) return true;
    if ((mountedHeaderSessions.get(sessionId) ?? 0) > 0) return false;
    try {
      const sessObj = sessions?.getSnapshot?.()?.byId?.[sessionId] as any;
      if (!sessObj) return false;
      const metaBlank = sessObj?.projectionValues?.sessionListMetadata?.blank;
      return sessObj.blank === true
        && metaBlank !== false
        && sessObj.running !== true
        && sessObj.status !== 'running';
    } catch {
      return false;
    }
  }

  function resolveDraftWorkspaceFromDom(): { workspaceId?: string; cwd?: string } {
    if (typeof document === 'undefined') return {};
    try {
      const wsSnap = spaces?.getSnapshot?.();
      const items: any[] = wsSnap && (wsSnap.phase === undefined || wsSnap.phase === 'ready') && Array.isArray(wsSnap.items)
        ? wsSnap.items
        : [];
      const candidates = new Map<string, { workspaceId?: string; cwd?: string }>();
      for (const w of items) {
        const title = typeof w?.title === 'string' ? w.title.trim() : '';
        const folderPath = typeof w?.path === 'string' && w.path ? w.path : typeof w?.cwd === 'string' && w.cwd ? w.cwd : undefined;
        const wsId = w?.workspaceId ?? w?.id;
        if (title && (wsId || folderPath)) {
          candidates.set(title, {
            ...(wsId ? { workspaceId: String(wsId) } : {}),
            ...(folderPath ? { cwd: folderPath } : {})
          });
        }
      }
      for (const b of boundWorkspacesCache) {
        const baseName = b.cwd.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? '';
        const entry = { ...(b.workspaceId ? { workspaceId: b.workspaceId } : {}), cwd: b.cwd };
        if (b.label && !candidates.has(b.label)) candidates.set(b.label, entry);
        if (baseName && !candidates.has(baseName)) candidates.set(baseName, entry);
      }
      if (candidates.size === 0) return {};
      const buttons = Array.from(document.querySelectorAll<HTMLElement>(
        'main button, [role="main"] button, [data-composer-card] button, button[aria-haspopup]'
      ));
      for (const btn of buttons) {
        if (!btn.isConnected || btn.closest('.wn') || btn.closest('aside') || btn.closest('nav')) continue;
        const text = (btn.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (!text || text.length > 96) continue;
        const direct = candidates.get(text);
        if (direct) return direct;
      }
    } catch { /* ignore DOM fallback failures */ }
    return {};
  }

  function resolveDraftWorkspaceTarget(props: { sessionId?: string; workspaceId?: string }): { workspaceId?: string; cwd?: string } {
    if (props.workspaceId) {
      return resolveWorkspaceEntry(props.workspaceId);
    }
    if (props.sessionId) {
      const bySession = resolveSessionWorkspace(props.sessionId);
      if (bySession.workspaceId || bySession.cwd) {
        return {
          ...(bySession.workspaceId ? { workspaceId: bySession.workspaceId } : {}),
          ...(bySession.cwd ? { cwd: bySession.cwd } : {})
        };
      }
    }
    try {
      const uiWs = ctx.uiWorkspace;
      const activeSnap = typeof uiWs?.activeWorkspace?.getSnapshot === 'function'
        ? uiWs.activeWorkspace.getSnapshot()
        : undefined;
      if (typeof activeSnap === 'string' && activeSnap) {
        return resolveWorkspaceEntry(activeSnap);
      }
      if (activeSnap && typeof activeSnap === 'object') {
        const id = activeSnap.workspaceId ?? activeSnap.id;
        const cwd = typeof activeSnap.cwd === 'string' && activeSnap.cwd
          ? activeSnap.cwd
          : typeof activeSnap.path === 'string' && activeSnap.path
            ? activeSnap.path
            : undefined;
        if (id || cwd) {
          const fromSpaces = id ? resolveWorkspaceEntry(String(id)) : {};
          return {
            ...(id ? { workspaceId: String(id) } : fromSpaces.workspaceId ? { workspaceId: fromSpaces.workspaceId } : {}),
            ...(cwd ? { cwd } : fromSpaces.cwd ? { cwd: fromSpaces.cwd } : {})
          };
        }
      }
      const draftId = typeof uiWs?.draftWorkspaceId === 'string' && uiWs.draftWorkspaceId
        ? uiWs.draftWorkspaceId
        : typeof uiWs?.draftWorkspaceId?.getSnapshot === 'function'
          ? uiWs.draftWorkspaceId.getSnapshot()
          : undefined;
      if (typeof draftId === 'string' && draftId) {
        return resolveWorkspaceEntry(draftId);
      }
      const blankSession = Object.values(sessions?.getSnapshot?.()?.byId ?? {}).find(
        (s: any) => s && s.blank === true && (s.retainedBy?.mainView ?? 0) > 0
      ) as { id?: string } | undefined;
      if (blankSession?.id) {
        const byBlank = resolveSessionWorkspace(blankSession.id);
        if (byBlank.workspaceId || byBlank.cwd) {
          return {
            ...(byBlank.workspaceId ? { workspaceId: byBlank.workspaceId } : {}),
            ...(byBlank.cwd ? { cwd: byBlank.cwd } : {})
          };
        }
      }
      const wsSnap = spaces?.getSnapshot?.() as any;
      const selectedId = wsSnap?.activeWorkspaceId ?? wsSnap?.selectedWorkspaceId ?? wsSnap?.currentWorkspaceId;
      if (typeof selectedId === 'string' && selectedId) {
        return resolveWorkspaceEntry(selectedId);
      }
      const items = wsSnap && (wsSnap.phase === undefined || wsSnap.phase === 'ready') && Array.isArray(wsSnap.items)
        ? wsSnap.items
        : [];
      const activeItem = items.find((w: any) => w?.active === true || w?.selected === true);
      if (activeItem) {
        const wsId = activeItem.workspaceId ?? activeItem.id;
        const cwd = typeof activeItem.path === 'string' && activeItem.path
          ? activeItem.path
          : typeof activeItem.cwd === 'string' && activeItem.cwd
            ? activeItem.cwd
            : undefined;
        return {
          ...(wsId ? { workspaceId: String(wsId) } : {}),
          ...(cwd ? { cwd } : {})
        };
      }
    } catch { /* ignore store lookup errors */ }
    return resolveDraftWorkspaceFromDom();
  }

  function useWorkshopWorkflowTarget(
    resolvedWsId: string | undefined,
    resolvedCwd: string | undefined,
    sessionStatus = ''
  ) {
    const prevStatusRef = React.useRef<string>(sessionStatus);
    React.useSyncExternalStore(subscribeWorkflowStore, () => workflowVersion);

    React.useEffect(() => {
      if (!resolvedCwd) return;
      const entry = activeWorkflowCwds.get(resolvedCwd);
      if (entry) {
        entry.count += 1;
        if (resolvedWsId) entry.workspaceId = resolvedWsId;
      } else {
        activeWorkflowCwds.set(resolvedCwd, { count: 1, workspaceId: resolvedWsId });
      }
      ensureWorkflowSseSubscription();
      void fetchWorkshopWorkflow(resolvedCwd, resolvedWsId, false);
      return () => {
        const cur = activeWorkflowCwds.get(resolvedCwd);
        if (cur) {
          cur.count -= 1;
          if (cur.count <= 0) activeWorkflowCwds.delete(resolvedCwd);
        }
        releaseWorkflowSseIfIdle();
      };
    }, [resolvedCwd, resolvedWsId]);

    React.useEffect(() => {
      const prev = prevStatusRef.current;
      prevStatusRef.current = sessionStatus;
      if (resolvedCwd && prev === 'running' && sessionStatus !== 'running') {
        void fetchWorkshopWorkflow(resolvedCwd, resolvedWsId, true);
      }
    }, [resolvedCwd, resolvedWsId, sessionStatus]);

    const data = resolvedCwd ? (workflowCache.get(resolvedCwd) ?? null) : null;
    const activeWorkflow = data?.trusted === true && data.workflow && data.workflow.stage !== 'COMPLETED'
      ? data.workflow
      : null;

    return {
      workspaceId: data?.workspaceId ?? resolvedWsId,
      cwd: data?.cwd ?? resolvedCwd,
      data,
      workflow: activeWorkflow
    };
  }

  function useWorkshopWorkflow(sessionId?: string) {
    const wsKey = React.useSyncExternalStore(subscribe, () => {
      const info = resolveSessionWorkspace(sessionId);
      return JSON.stringify([info.workspaceId ?? '', info.cwd ?? '', info.status ?? '']);
    });
    const [workspaceId, cwd, sessionStatus] = JSON.parse(wsKey) as [string, string, string];
    return useWorkshopWorkflowTarget(workspaceId || undefined, cwd || undefined, sessionStatus);
  }
  const button = (label: string, click: () => void, attrs = {}) =>
    h('button', { type: 'button', onClick: click, ...attrs }, label);

  function activities(items: readonly NativeActivity[]) {
    return items.map(a => h('small', { key: a.start, 'data-native-turn': a.turn },
      msg('第 ') + a.turn + msg(' 轮 · ') + term(states[a.state]) + (a.observation === 'unknown' ? msg(' · 观测不完整') : '') +
      (a.readVersion ? msg(' · 已读版本 ') + a.readVersion : msg(' · 未确认读取'))));
  }

  function Links({ address, target }: { address: Choice; target?: BusinessTarget }) {
    const [page, show] = React.useState<BindingPage | null>(null);
    const [preview, propose] = React.useState<Preview | null>(null);
    const [note, say] = React.useState('');
    const [retry, refresh] = React.useState(0);
    const [busy, setBusy] = React.useState(false);
    const [bindables, setBindables] = React.useState<BindableTargetItem[]>([]);
    const [pickerOpen, setPickerOpen] = React.useState(false);
    const [pickerQuery, setPickerQuery] = React.useState('');
    const [ctxOpen, setCtxOpen] = React.useState(false);
    const [ctxPreview, setCtxPreview] = React.useState<{ loading: boolean; bound: boolean; text: string }>({ loading: false, bound: false, text: '' });
    const lifecycle = React.useRef(0);
    const selected = key(address);
    const request = async (body: object, signal?: AbortSignal): Promise<BindingReply> => {
      if (selected !== current()) throw Error();
      const res = await fetch(base + '/control', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Control': '1' },
        cache: 'no-store', signal, body: JSON.stringify({ action: 'bindings', sessionId: address.sessionId,
          workspaceId: address.workspaceId, ...body }) });
      if (!res.ok) throw Error();
      const reply = await res.json();
      if (!reply?.ok || selected !== current()) throw Error();
      return reply;
    };
    const failed = () => { show(null); propose(null); setBusy(false); say(msg('会话、授权或业务版本已变化，请重新核对。')); };
    React.useEffect(() => {
      const source = new EventSource(base + '/events?bindings=1');
      let controller: AbortController | undefined;
      const close = () => { lifecycle.current++; controller?.abort(); source.close(); };
      const read = async () => {
        const attempt = ++lifecycle.current;
        controller?.abort();
        controller = new AbortController();
        try {
          const result = await request({ mode: 'list', target }, controller.signal);
          if (!result.page) throw Error();
          if (attempt === lifecycle.current) { propose(null); setBusy(false); show(result.page); say(''); }
        } catch { if (attempt === lifecycle.current) failed(); }
      };
      const reset = () => { close(); failed(); };
      source.addEventListener('changed', read);
      source.addEventListener('closed', reset);
      source.onerror = reset;
      return close;
    }, [retry]);

    React.useEffect(() => {
      if (target) return;
      const controller = new AbortController();
      void fetch(base + '/bindable-targets', { cache: 'no-store', signal: controller.signal })
        .then(r => r.ok ? r.json() : undefined)
        .then(r => { if (r?.status === 'ok' && Array.isArray(r.targets)) setBindables(r.targets); })
        .catch(() => {});
      return () => controller.abort();
    }, [target, retry, page?.version]);

    React.useEffect(() => {
      if (!ctxOpen || target) return;
      const controller = new AbortController();
      setCtxPreview(prev => ({ ...prev, loading: true }));
      void fetch(base + '/context-preview?sessionId=' + encodeURIComponent(address.sessionId), {
        cache: 'no-store',
        signal: controller.signal
      })
        .then(r => r.ok ? r.json() : undefined)
        .then(r => {
          if (r?.status === 'ok') setCtxPreview({ loading: false, bound: Boolean(r.bound), text: String(r.text ?? '') });
          else setCtxPreview({ loading: false, bound: false, text: '' });
        })
        .catch(() => setCtxPreview({ loading: false, bound: false, text: '' }));
      return () => controller.abort();
    }, [ctxOpen, target, address.sessionId, page?.version, page?.revision]);

    async function update(operation: Preview['operation'], business?: BindingLabel, ticket?: string) {
      if (!page || busy || current() !== selected) return;
      const attempt = ++lifecycle.current;
      setBusy(true);
      try {
        const { revision, generation, version } = page;
        const result = await request(ticket ? { mode: 'confirm', ticket } :
          { mode: 'prepare', operation, ...(business && { target: plain(business) }), revision, generation, version });
        if (attempt !== lifecycle.current) return;
        if (result.ticket) propose({ ticket: result.ticket, target: business, operation });
        else if (result.receipt) { show(null); propose(null); refresh(n => n + 1); }
        else throw Error();
      } catch { if (attempt === lifecycle.current) failed(); }
      finally { if (attempt === lifecycle.current) setBusy(false); }
    }

    async function navigate(destination: BusinessTarget | NativeAddress) {
      if (!page || busy || selected !== current()) return;
      const signal = ctx.layout.beginNavigation();
      const attempt = ++lifecycle.current;
      setBusy(true);
      try {
        // Revalidate the exact edge at the last async boundary. A newer DSH
        // navigation, unmount or changed binding always wins the race.
        const fresh = (await request({ mode: 'list', target }, signal)).page;
        if (signal.aborted || attempt !== lifecycle.current) return;
        if (!fresh || fresh.version !== page.version || fresh.generation !== page.generation ||
            fresh.revision !== page.revision || current() !== selected) return failed();
        if ('sessionId' in destination) {
          if (!fresh.related.some(s => key(s) === key(destination))) return failed();
          if (key(destination) === selected) return exit();
          ctx.uiWorkspace.openSession(destination.sessionId);
          // DSH's openSession returns void. Check the actual main selection
          // without retrying a superseded action or creating a conversation.
          if (current() !== key(destination) || ctx.layout.panelInfo.getSnapshot().activePanelId !== null) failed();
        } else {
          if (!fresh.links.some(link => same(link, destination))) return failed();
          locate = { ...plain(destination), from: selected };
          ctx.layout.selectPanel('worknerve');
        }
      } catch { if (!signal.aborted && attempt === lifecycle.current) failed(); }
      finally { if (attempt === lifecycle.current) setBusy(false); }
    }
    const primary = page?.links.find(link => link.primary);
    const commands = (item: BindingLabel) => {
      const active = page?.links.find(link => same(link, item));
      if (!active && page?.additionLimit === 'full')
        return h('p', null, msg('已关联 16 项。请回到会话，在「业务关联」中解除一项后再添加。'));
      if (!active && page?.additionLimit === 'release')
        return h('div', null,
          h('p', null, msg('添加前请先确认释放名额。'), page.links.length
            ? msg('如需保留暂时缺席的关联，可回到会话，在「业务关联」中解除一项可见关联。')
            : msg('如需保留暂时缺席的关联，请等目标恢复后再处理。')),
          h('div', { className: 'wn-link-actions' },
            button(term(names.discard), () => void update('discard'), { disabled: busy })));
      const operation = (op: BindingAction, label: string = term(names[op])) => button(label, () => void update(op, item), {
        disabled: busy, 'data-binding-action': op, 'data-business-id': item.id
      });
      return h('div', { className: 'wn-link-actions' },
        active?.primary ? operation('clear') : operation('focus', active ? term(names.focus) : msg('关联并设为主目标')),
        active ? operation('detach') : operation('attach'));
    };
    const confirm = preview && h('div', { className: 'wn-link-confirm', role: 'group', 'aria-label': msg('确认业务关联') },
      h('strong', null, term(names[preview.operation]) + (preview.target ? ' · ' + display(preview.target) + ' ' + preview.target.title : '')),
      h('p', null, ({
        attach: msg('只保留往返入口，不改变之后的工作范围。'),
        focus: (primary ? msg('替换 ') + display(primary) + '。' : '') + msg('从下一轮开始读取该目标的业务摘要。已发出的摘要会留在本地会话记录。'),
        discard: msg('只解除本会话中当前无法核实的关联，释放名额。暂时缺席的目标恢复后也需重新关联。保留可用关联和会话历史。'),
        clear: msg('保留关联，之后的对话不再默认读取业务摘要。'),
        detach: msg('停止从这项关联读取摘要，移除往返入口。已交付的会话记录会保留。')
      })[preview.operation]),
      h('div', { className: 'wn-link-actions' },
        button(msg('确认') + term(names[preview.operation]), () => void update(preview.operation, preview.target, preview.ticket),
          { 'data-confirm-binding': '', disabled: busy }), button(msg('取消'), () => propose(null), { disabled: busy })));
    return h('div', { className: 'wn-link-body' },
      h('div', { className: 'wn-link-caption' }, address.title + msg(' · 会话 ') + short(address.sessionId),
        target && button(msg('回到会话'), exit)),
      note ? h('p', { role: 'status' }, note, button(msg('重新核对'), () => { say(''); refresh(n => n + 1); })) :
      !page ? h('p', { role: 'status' }, msg('正在核对会话…')) : confirm ?? [
        h('p', { key: 'scope' }, primary ? msg('下一轮主目标 · ') + display(primary) + ' ' + primary.title : msg('尚未选择主目标。')),
        page.taskSources?.some(s => s.coverage === 'missing') && h('p', { key: 'missing' },
          msg('有来源本次未返回任务。暂缺任务暂停使用，原归属恢复后可再次查看。')),
        page.taskSources?.some(s => s.coverage === 'withdrawn') && h('p', { key: 'withdrawn' },
          msg('来源已撤回任务归属。原关联不再提供业务摘要。')),
        target && page.target ? h('div', { key: 'target' },
          commands(page.target),
          page.related.map(s => h('div', { className: 'wn-link-item', key: s.sessionId },
            button(msg('打开会话 ') + short(s.sessionId) + (s.primary ? msg(' · 主目标') : ''), () => void navigate(s), { 'data-related-session': '' }),
            ...activities(s.activities)))) :
        page.links.length ? page.links.map(link => h('div', { className: 'wn-link-item', key: JSON.stringify(plain(link)) },
          button(display(link) + '　' + link.title, () => void navigate(link), { 'data-open-business': link.id }),
          ...activities(link.activities), commands(link))) :
        h('p', { key: 'hint' }, msg('从需求、阶段或任务详情选择「关联会话」，或直接在下方搜索绑定。')),
        !target && primary && h('div', { key: 'auto-ctx', className: 'wn-auto-ctx' },
          h('div', { className: 'wn-auto-ctx-head' },
            h('span', { className: 'wn-auto-ctx-badge' }, msg('✓ 自动上下文注入已启用')),
            button(ctxOpen ? msg('收起上下文预览') : msg('预览自动注入上下文'), () => setCtxOpen(v => !v), {
              'data-preview-context': ''
            })),
          h('small', null, msg('下一轮发送消息时将自动向模型提供该目标的交付事实、代码/构建证据与企业规范。')),
          ctxOpen && h('pre', { className: 'wn-ctx-pre', 'data-context-preview-body': '' },
            ctxPreview.loading ? msg('正在生成上下文预览…') : (ctxPreview.text || msg('当前无已授权上下文。')))),
        !target && bindables.length > 0 && (() => {
          const showList = pickerOpen || page.links.length === 0;
          const q = pickerQuery.trim().toLowerCase();
          const filtered = bindables.filter(item =>
            !page.links.some(l => l.kind === item.kind && l.id === item.id && l.requirementId === item.requirementId) &&
            (!q || item.id.toLowerCase().includes(q) || item.title.toLowerCase().includes(q) || item.subtitle.toLowerCase().includes(q))
          ).slice(0, 12);
          return h('div', { key: 'picker', className: 'wn-picker' },
            h('div', { className: 'wn-link-caption' },
              h('strong', { style: { fontSize: '13px' } }, msg('快速绑定需求或任务')),
              page.links.length > 0 && button(showList ? msg('收起') : msg('展开搜索'), () => setPickerOpen(v => !v), {
                'data-toggle-picker': ''
              })),
            showList && h('div', { className: 'wn-picker-body' },
              h('input', {
                type: 'search',
                value: pickerQuery,
                'aria-label': msg('搜索需求 ID、任务编号或标题…'),
                placeholder: msg('搜索需求 ID、任务编号或标题…'),
                'data-bind-search': '',
                className: 'wn-picker-input',
                onChange: (e: any) => setPickerQuery(e.target.value)
              }),
              filtered.length === 0
                ? h('small', null, msg('没有匹配的未绑定目标。'))
                : filtered.map(item => {
                    const labelObj: BindingLabel = {
                      kind: item.kind,
                      id: item.id,
                      requirementId: item.requirementId,
                      requirement: item.requirementId,
                      title: item.title
                    };
                    return h('div', { key: `${item.kind}:${item.id}`, className: 'wn-picker-row', 'data-bindable-id': item.id },
                      h('div', { className: 'wn-picker-meta' },
                        h('span', { className: 'wn-picker-tag' }, item.kind === 'requirement' ? msg('需求') : msg('任务')),
                        h('strong', null, item.id + ' · ' + item.title),
                        h('small', null, term(item.state) + ' · ' + item.subtitle)),
                      h('div', { className: 'wn-link-actions' },
                        button(msg('设为主目标'), () => void update('focus', labelObj), {
                          disabled: busy, 'data-pick-focus': item.id
                        }),
                        button(msg('只关联'), () => void update('attach', labelObj), {
                          disabled: busy, 'data-pick-attach': item.id
                        })));
                  })));
        })(),
        !target && h('div', { key: 'discard', className: 'wn-link-actions' },
          button(term(names.discard), () => void update('discard'), { disabled: busy }))
      ]);
  }

  function Panel({ target, sessionId }: { target?: BusinessTarget; sessionId?: string }) {
    useLanguage(React);
    const selected = React.useSyncExternalStore(subscribe, current);
    const address = choice();
    return h('div', { className: 'wn-binding', 'data-native-binding': '' },
      h('style', null, styles),
      address && (!sessionId || sessionId === address.sessionId) ?
        h(Links, { key: selected + JSON.stringify(target), address, target }) :
        h('p', null, msg('请先在 DSH 选择或新建会话。'), target && button(msg('前往会话'), exit)));
  }

  function listDshWorkspaces(): Array<{ workspaceId: string; title: string; cwd?: string; path?: string }> {
    try {
      const snap = spaces.getSnapshot();
      if (snap?.phase !== 'ready' || !Array.isArray(snap.items)) return [];
      return snap.items.map((w: any) => {
        const folderPath = typeof w.path === 'string' && w.path
          ? w.path
          : typeof w.cwd === 'string' && w.cwd
            ? w.cwd
            : undefined;
        return {
          workspaceId: String(w.workspaceId),
          title: String(w.title ?? w.workspaceId),
          ...(folderPath ? { cwd: folderPath, path: folderPath } : {})
        };
      });
    } catch {
      return [];
    }
  }

  function findLocalObservationWorkspaceId(): string | undefined {
    const list = listDshWorkspaces();
    return list.find(
      w => w.title === OBSERVATION_WORKSPACE_TITLE || w.title.includes('业务观察') || w.title.includes('Observation')
    )?.workspaceId;
  }

  async function resolveObservationWorkspaceId(
    promptText?: string,
    target?: SessionBindTarget
  ): Promise<string | undefined> {
    const wsList = listDshWorkspaces();
    try {
      const res = await fetch(base + '/suggest-workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Control': '1' },
        cache: 'no-store',
        body: JSON.stringify({
          ...(promptText ? { prompt: promptText } : {}),
          ...(target ? {
            targetId: target.id,
            targetKind: target.kind,
            ...(target.requirementId ? { requirementId: target.requirementId } : {}),
            ...(target.kind === 'task' ? { taskId: target.id } : {})
          } : {}),
          ...(wsList.length > 0 ? { workspaces: wsList } : {})
        })
      });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (data && typeof data === 'object') {
          if (typeof data.observationWorkspaceId === 'string' && data.observationWorkspaceId) {
            return data.observationWorkspaceId;
          }
          if (typeof data.workspaceId === 'string' && data.workspaceId) {
            return data.workspaceId;
          }
        }
      }
    } catch { /* fallback to local workspace list */ }
    return findLocalObservationWorkspaceId();
  }

  async function launchBoundSession(target: BusinessTarget, workspaceId: string, promptText?: string) {
    try {
      await fetch(base + '/pending-bind', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Control': '1' },
        cache: 'no-store',
        body: JSON.stringify({ workspaceId, target: plain(target) })
      });
    } catch { /* non-fatal */ }
    await waitForWorkspaceVisible(spaces, workspaceId);
    exit();
    const cleaned = promptText?.trim();
    ctx.uiWorkspace?.startSession?.(
      workspaceId,
      cleaned ? { prompt: cleaned, whenDraftExists: 'replace' } : undefined
    );
  }

  async function startSession(
    workspaceId: string | undefined,
    promptText: string,
    target?: SessionBindTarget,
    carryOver?: SessionCarryOverMeta
  ) {
    const resolvedWorkspaceId = workspaceId || (await resolveObservationWorkspaceId(promptText, target));
    const portfolioTargets: BusinessTarget[] = (carryOver?.highlightedTargets ?? [])
      .filter(t => t.kind === 'requirement' || t.kind === 'phase' || t.kind === 'task' || t.kind === 'standalone-task')
      .map(t => ({
        kind: (t.kind === 'standalone-task' ? 'task' : t.kind) as BusinessTarget['kind'],
        id: t.id,
        requirementId: t.requirementId || t.id
      }));

    if (resolvedWorkspaceId && (target || portfolioTargets.length > 0 || carryOver)) {
      const bindPayload: Record<string, unknown> = {
        workspaceId: resolvedWorkspaceId,
        ...(target ? { target: wireTarget(target) } : {}),
        ...(portfolioTargets.length > 0 ? { targets: portfolioTargets } : {}),
        ...(carryOver ? { carryOver } : {})
      };
      if (target || portfolioTargets.length > 0) {
        try {
          await fetch(base + '/pending-bind', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Control': '1' },
            cache: 'no-store',
            body: JSON.stringify(bindPayload)
          });
        } catch { /* non-fatal */ }
      }
    }
    if (resolvedWorkspaceId) {
      await waitForWorkspaceVisible(spaces, resolvedWorkspaceId);
    }
    exit();
    const cleaned = promptText.trim();
    ctx.uiWorkspace?.startSession?.(
      resolvedWorkspaceId,
      cleaned ? { prompt: cleaned, whenDraftExists: 'replace' } : undefined
    );
  }

  async function openWorkshopWorkspace(opts?: WorkshopOpenOptions): Promise<boolean> {
    const wsList = listDshWorkspaces();
    const cleanedPrompt = opts?.prompt?.trim();
    const sessionOpts = cleanedPrompt ? { prompt: cleanedPrompt, whenDraftExists: 'replace' as const } : undefined;
    try {
      const res = await fetch('/__worknerve_enterprise/workshop/open-workspace', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-WorkNerve-Owner-Action': '1'
        },
        cache: 'no-store',
        body: JSON.stringify({
          ...(opts?.workspaceId ? { workspaceId: opts.workspaceId } : {}),
          ...(opts?.cwd ? { cwd: opts.cwd } : {}),
          ...(wsList.length > 0 ? { workspaces: wsList } : {})
        })
      });
      if (!res.ok) return false;
      const data = await res.json().catch(() => null);
      if (data && data.ok === true && typeof data.workspaceId === 'string' && data.workspaceId) {
        await waitForWorkspaceVisible(spaces, data.workspaceId);
        exit();
        ctx.uiWorkspace?.startSession?.(data.workspaceId, sessionOpts);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  async function startWorkshopChat(opts?: WorkshopOpenOptions) {
    await openWorkshopWorkspace(opts);
  }

  function openWorkshopPanel(opts?: WorkshopOpenOptions) {
    void openWorkshopWorkspace(opts);
  }

  type TargetSessionPanorama = {
    linked: Array<{
      sessionId: string;
      workspaceId: string;
      workspaceTitle?: string;
      title: string;
      gitBranch?: string;
      completedTurns: number;
      antiRebindLocked: boolean;
      primary: boolean;
      recentActivity: NativeActivity | null;
    }>;
    suggested: Array<{
      sessionId: string;
      workspaceId: string;
      workspaceTitle?: string;
      sessionTitle?: string;
      gitBranch?: string;
      confidence: 'high' | 'medium';
      reasons: readonly string[];
      suggestedTarget: { kind: 'requirement' | 'task'; id: string; requirementId: string; title: string };
    }>;
    activeSession: {
      sessionId: string;
      workspaceId: string;
      workspaceTitle?: string;
      title: string;
      gitBranch?: string;
      completedTurns: number;
      antiRebindLocked: boolean;
      status: 'unbound' | 'bound-here' | 'bound-other' | 'locked-other';
      boundTarget?: { kind: BusinessTarget['kind']; id: string; requirementId: string; title?: string };
    } | null;
  };

  function formatSuggestedSessionReason(reasons: readonly string[], targetId: string, gitBranch?: string): string {
    const first = reasons[0] ?? '';
    const branchMatch = /git分支「([^」]+)」/i.exec(first);
    if (branchMatch?.[1]) return tr(`命中分支 ${branchMatch[1]}`, `Branch ${branchMatch[1]}`);
    if (/git|分支|branch/i.test(first)) return tr(`命中分支 ${gitBranch || targetId}`, `Branch ${gitBranch || targetId}`);
    if (/会话消息提及|对话|主题/i.test(first)) return tr(`对话提及 ${targetId}`, `Chat mentioned ${targetId}`);
    if (/会话标题/i.test(first)) return tr(`标题提及 ${targetId}`, `Title matched ${targetId}`);
    if (/工作区|远程仓|仓库/i.test(first)) return tr('匹配工作区', 'Matched workspace');
    return first || tr(`相关会话 · ${targetId}`, `Related · ${targetId}`);
  }

  function UnifiedTargetSessions({ target }: { target: BusinessTarget }) {
    useLanguage(React);
    const activeChoiceKey = React.useSyncExternalStore(subscribe, current);
    const activeChoice = choice();
    const [panorama, setPanorama] = React.useState<TargetSessionPanorama | null>(null);
    const [legacyFallback, setLegacyFallback] = React.useState(false);
    const [legacyExpanded, setLegacyExpanded] = React.useState(false);
    const [candidates, setCandidates] = React.useState<Array<{ workspaceId: string; title: string; cwd: string; score: number; reasons: string[] }>>([]);
    const [selectedWs, setSelectedWs] = React.useState('');
    const [promptText, setPromptText] = React.useState('');
    const [busyAction, setBusyAction] = React.useState<string | null>(null);
    const [actionError, setActionError] = React.useState<string | null>(null);
    const [tick, bump] = React.useState(0);

    React.useEffect(() => {
      let alive = true;
      const controller = new AbortController();
      const loadPanorama = async () => {
        try {
          const qs = new URLSearchParams({
            targetKind: target.kind,
            targetId: target.id,
            requirementId: target.requirementId || target.id
          });
          if (activeChoice?.sessionId) qs.set('activeSessionId', activeChoice.sessionId);
          const res = await fetch(`${base}/target-sessions?${qs.toString()}`, {
            cache: 'no-store',
            signal: controller.signal
          });
          if (!alive) return;
          if (res.status === 404 || res.status === 405) {
            setLegacyFallback(true);
            setPanorama(null);
            return;
          }
          if (res.ok) {
            const data = await res.json().catch(() => null);
            if (alive && data?.status === 'ok') {
              setLegacyFallback(false);
              setPanorama({
                linked: Array.isArray(data.linked) ? data.linked : [],
                suggested: Array.isArray(data.suggested) ? data.suggested : [],
                activeSession: data.activeSession ?? null
              });
            }
          }
        } catch { /* ignore aborted or transient errors */ }
      };

      void loadPanorama();
      if (typeof EventSource === 'undefined') {
        return () => { alive = false; controller.abort(); };
      }
      const es = new EventSource(base + '/events?bindings=1');
      const onChanged = () => { if (alive) void loadPanorama(); };
      const onClosed = () => { es.close(); };
      es.addEventListener('changed', onChanged);
      es.addEventListener('closed', onClosed);
      return () => {
        alive = false;
        controller.abort();
        es.close();
      };
    }, [target.kind, target.id, target.requirementId, activeChoiceKey, tick]);

    React.useEffect(() => {
      const wsList = listDshWorkspaces();
      if (wsList.length === 0) return;
      const controller = new AbortController();
      void fetch(base + '/suggest-workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Control': '1' },
        cache: 'no-store',
        signal: controller.signal,
        body: JSON.stringify({
          requirementId: target.requirementId,
          ...(target.kind === 'task' ? { taskId: target.id } : {}),
          workspaces: wsList
        })
      })
        .then(r => (r.ok ? r.json() : undefined))
        .then(r => {
          if (r?.status === 'ok' && Array.isArray(r.candidates) && r.candidates.length > 0) {
            setCandidates(r.candidates);
            setSelectedWs(prev =>
              prev && r.candidates.some((c: any) => c.workspaceId === prev)
                ? prev
                : (r.matchedWorkspaceId || r.candidates[0].workspaceId)
            );
          }
        })
        .catch(() => {});
      return () => controller.abort();
    }, [target.kind, target.id, target.requirementId]);

    const chosenWs = candidates.find(c => c.workspaceId === selectedWs) ?? candidates[0];

    async function handleQuickBind(workspaceId: string, sessionId: string) {
      if (busyAction) return;
      setBusyAction(`bind:${sessionId}`);
      setActionError(null);
      try {
        const res = await fetch(base + '/quick-bind', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Control': '1' },
          cache: 'no-store',
          body: JSON.stringify({
            workspaceId,
            sessionId,
            target: plain(target)
          })
        });
        if (!res.ok) {
          const data = await res.json().catch(() => null);
          setActionError(
            data?.reason === 'anti-rebind-locked'
              ? tr('该会话已锁定其他上下文，请直接开启新会话处理。', 'Session is context-locked; start a new session instead.')
              : tr('关联失败，请重试。', 'Failed to link session. Please retry.')
          );
          return;
        }
        bump(n => n + 1);
      } catch {
        setActionError(tr('关联失败，请重试。', 'Failed to link session. Please retry.'));
      } finally {
        setBusyAction(null);
      }
    }

    async function handleDirectDetach(workspaceId: string, sessionId: string) {
      if (busyAction) return;
      setBusyAction(`detach:${sessionId}`);
      setActionError(null);
      try {
        const qs = `sessionId=${encodeURIComponent(sessionId)}&workspaceId=${encodeURIComponent(workspaceId)}`;
        const res = await fetch(`${base}/session-binding?${qs}`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Control': '1' },
          cache: 'no-store',
          body: JSON.stringify({ workspaceId, sessionId, target: plain(target) })
        });
        if (!res.ok) {
          setActionError(tr('解绑失败，请重试。', 'Failed to detach session.'));
          return;
        }
        bump(n => n + 1);
      } catch {
        setActionError(tr('解绑失败，请重试。', 'Failed to detach session.'));
      } finally {
        setBusyAction(null);
      }
    }

    async function handleStartProcessing() {
      if (busyAction) return;
      setBusyAction('start');
      setActionError(null);
      try {
        if (chosenWs?.workspaceId) {
          await launchBoundSession(target, chosenWs.workspaceId, promptText);
        } else {
          await startSession(undefined, promptText, target);
        }
      } finally {
        setBusyAction(null);
      }
    }

    if (legacyFallback) {
      return h('div', { className: 'wn-ts-legacy' },
        h('button', {
          type: 'button',
          className: 'wn-locate',
          'aria-expanded': legacyExpanded,
          'data-associate': target.id,
          onClick: () => setLegacyExpanded(v => !v)
        }, inlineNativeIcon(h, 'link'), msg('关联会话'), inlineNativeIcon(h, legacyExpanded ? 'chevron-up' : 'chevron-down')),
        legacyExpanded && h(Panel, { target }));
    }

    const linked = panorama?.linked ?? [];
    const suggested = panorama?.suggested ?? [];
    const active = panorama?.activeSession ?? null;
    const activeAlreadyListed = Boolean(
      active && (
        linked.some(l => l.sessionId === active.sessionId) ||
        suggested.some(s => s.sessionId === active.sessionId)
      )
    );
    const showActiveSection = Boolean(active && !activeAlreadyListed && active.status !== 'bound-here');

    return h('div', {
      className: 'wn-ts-card',
      'data-target-sessions-card': target.id,
      'data-new-bound-session-box': target.id
    },
      h('div', { className: 'wn-ts-head' },
        h('span', { className: 'wn-ts-title' },
          inlineNativeIcon(h, 'link', 14),
          h('strong', null, msg('关联会话'))),
        linked.length > 0 && h('span', { className: 'wn-ts-count' }, `${linked.length}`)),

      /* Section 1 — 已关联会话 */
      h('div', { className: 'wn-ts-section', 'data-linked-sessions-section': '' },
        linked.length > 0
          ? linked.map(item =>
              h('div', { key: item.sessionId, className: 'wn-ts-row', 'data-linked-session-id': item.sessionId },
                h('div', { className: 'wn-ts-meta' },
                  h('span', { className: 'wn-ts-name', title: item.title }, item.title),
                  h('span', { className: 'wn-ts-sub' },
                    [
                      item.gitBranch ? item.gitBranch : '',
                      item.completedTurns > 0 ? tr(`${item.completedTurns} 轮`, `${item.completedTurns} turns`) : '',
                      item.recentActivity ? term(states[item.recentActivity.state]) : ''
                    ].filter(Boolean).join(' · ') || short(item.sessionId))),
                h('div', { className: 'wn-ts-actions' },
                  h('button', {
                    type: 'button',
                    className: 'wn-ts-btn-open',
                    disabled: Boolean(busyAction),
                    'data-open-linked-session': item.sessionId,
                    'data-related-session': '',
                    onClick: () => openSession(item.sessionId)
                  }, tr('打开会话 ↗', 'Open ↗')),
                  h('button', {
                    type: 'button',
                    className: 'wn-ts-btn-quiet',
                    disabled: Boolean(busyAction),
                    'data-detach-linked-session': item.sessionId,
                    onClick: () => void handleDirectDetach(item.workspaceId, item.sessionId)
                  }, tr('解绑', 'Detach')))))
          : h('div', { className: 'wn-ts-empty' }, tr('暂无已关联会话', 'No linked sessions yet'))),

      /* Section 2 — 智能识别到的相关会话 */
      suggested.length > 0 && h('div', { className: 'wn-ts-section', 'data-suggested-sessions-section': '' },
        h('div', { className: 'wn-ts-sec-label' }, tr('智能识别到的相关会话', 'Recognized related sessions')),
        suggested.map(item =>
          h('div', { key: item.sessionId, className: 'wn-ts-row is-suggested', 'data-suggested-session-id': item.sessionId },
            h('div', { className: 'wn-ts-meta' },
              h('span', { className: 'wn-ts-name', title: item.sessionTitle || item.sessionId },
                item.sessionTitle || short(item.sessionId)),
              h('span', { className: 'wn-ts-reason' },
                formatSuggestedSessionReason(item.reasons, target.id, item.gitBranch))),
            h('button', {
              type: 'button',
              className: 'wn-ts-btn-link',
              disabled: Boolean(busyAction),
              'data-quick-bind-suggested': item.sessionId,
              onClick: () => void handleQuickBind(item.workspaceId, item.sessionId)
            }, tr('关联到本需求', 'Link here'))))),

      /* Section 3 — 当前活跃会话快速挂载 */
      showActiveSection && active && h('div', { className: 'wn-ts-section', 'data-active-session-section': '' },
        active.status === 'locked-other'
          ? h('div', { className: 'wn-ts-lock-note', 'data-active-session-locked': active.sessionId },
              h('span', null,
                active.boundTarget
                  ? tr(
                      `当前会话「${active.title}」已锁定至 ${active.boundTarget.id}，为防串味请使用新会话处理`,
                      `Active session "${active.title}" is locked to ${active.boundTarget.id}; start a new session to avoid context mixing`
                    )
                  : tr(
                      `当前会话「${active.title}」已有完成轮次并锁定上下文，为防串味请使用新会话处理`,
                      `Active session "${active.title}" is context-locked after completed turns; start a new session instead`
                    )),
              h('button', {
                type: 'button',
                className: 'wn-ts-btn-link',
                disabled: Boolean(busyAction),
                'data-start-isolated-session': target.id,
                onClick: () => void handleStartProcessing()
              }, tr('新会话处理', 'New session')))
          : h('div', { className: 'wn-ts-row', 'data-active-session-mount': active.sessionId },
              h('div', { className: 'wn-ts-meta' },
                h('span', { className: 'wn-ts-name', title: active.title },
                  tr(`当前活跃会话 · ${active.title}`, `Active session · ${active.title}`)),
                active.gitBranch && h('span', { className: 'wn-ts-sub' }, active.gitBranch)),
              h('button', {
                type: 'button',
                className: 'wn-ts-btn-link',
                disabled: Boolean(busyAction),
                'data-quick-bind-active': active.sessionId,
                onClick: () => void handleQuickBind(active.workspaceId, active.sessionId)
              }, tr('关联当前会话', 'Link active')))),

      /* Section 4 — 一键开始处理 */
      h('div', { className: 'wn-ts-section wn-ts-launcher', 'data-session-launcher': target.id },
        candidates.length > 1
          ? h('div', {
              className: 'wn-ws-pills',
              role: 'radiogroup',
              'aria-label': msg('目标工作区文件夹'),
              'data-workspace-picker': ''
            },
              candidates.map(c => {
                const isSelected = chosenWs?.workspaceId === c.workspaceId;
                return h('button', {
                  key: c.workspaceId,
                  type: 'button',
                  role: 'radio',
                  'aria-checked': isSelected,
                  className: 'wn-ws-pill' + (isSelected ? ' is-active' : ''),
                  'data-workspace-option': c.workspaceId,
                  title: c.reasons[0] ? `${term(c.title)} · ${term(c.reasons[0])}` : term(c.title),
                  onClick: () => setSelectedWs(c.workspaceId)
                }, term(c.title));
              }))
          : chosenWs && h('div', { className: 'wn-ts-ws-single', 'data-workspace-picker': '' },
              h('span', { className: 'wn-ws-pill is-active', 'data-workspace-option': chosenWs.workspaceId }, term(chosenWs.title)),
              chosenWs.reasons[0] && h('small', { className: 'wn-ts-ws-reason' }, term(chosenWs.reasons[0]))),
        h('div', { className: 'wn-new-sess-row' },
          h('input', {
            type: 'text',
            value: promptText,
            'aria-label': tr('开始处理初始问题', 'Initial prompt to start working'),
            placeholder: tr('输入问题或直接开始处理（可选）…', 'Ask a question or start right away (optional)…'),
            'data-new-session-prompt': '',
            className: 'wn-picker-input',
            onChange: (e: any) => setPromptText(e.target.value),
            onKeyDown: (e: any) => { if (e.key === 'Enter') { e.preventDefault(); void handleStartProcessing(); } }
          }),
          h('button', {
            type: 'button',
            className: 'wn-new-sess-btn',
            disabled: Boolean(busyAction),
            'data-start-bound-session': target.id,
            onClick: () => void handleStartProcessing()
          }, busyAction === 'start' ? tr('开启中…', 'Starting…') : tr('开始处理', 'Start')))),

      actionError && h('small', { className: 'wn-anomaly-err', role: 'alert' }, actionError));
  }

  function Inspector({ target }: { target: BusinessTarget }) {
    useLanguage(React);
    const [anomalyOpen, setAnomalyOpen] = React.useState(false);
    const [anomalyCategory, setAnomalyCategory] = React.useState<DataAnomalyCategory>('wrong-status');
    const [anomalySummary, setAnomalySummary] = React.useState('');
    const [anomalyBusy, setAnomalyBusy] = React.useState(false);
    const [anomalyError, setAnomalyError] = React.useState<string | null>(null);
    const [anomalyResult, setAnomalyResult] = React.useState<{
      feedbackId: string;
      copyableSummary: string;
    } | null>(null);
    const [anomalyCopyState, setAnomalyCopyState] = React.useState<'idle' | 'copied' | 'failed'>('idle');
    const liveSnap = React.useSyncExternalStore(subscribeSnapshot, getLiveSnapshot);
    const [fetchedSnap, setFetchedSnap] = React.useState<NextGenWorkspaceSnapshot | null>(null);

    React.useEffect(() => {
      if (liveSnap) return;
      const ac = new AbortController();
      void fetch(base + '/workspace', { cache: 'no-store', signal: ac.signal })
        .then(r => (r.ok ? r.json() : null))
        .then((body: any) => {
          if (!ac.signal.aborted && body?.status === 'ok' && body.snapshot) {
            setFetchedSnap(body.snapshot as NextGenWorkspaceSnapshot);
          }
        })
        .catch(() => {});
      return () => ac.abort();
    }, [liveSnap, target.id]);

    const snap = liveSnap ?? fetchedSnap;

    const matchedArtifacts: readonly NextGenHostArtifact[] = (() => {
      const all = snap?.hostArtifacts;
      if (!all || all.length === 0) return [];
      const matchingIds = new Set<string>([target.id]);
      if (target.kind === 'requirement') {
        const req = snap?.requirements.find(r => r.id === target.id);
        if (req) {
          for (const ph of req.phases) {
            matchingIds.add(ph.id);
            for (const tk of ph.tasks) matchingIds.add(tk.id);
          }
        }
      } else if (target.kind === 'phase') {
        const req = snap?.requirements.find(r => r.id === target.requirementId);
        const ph = req?.phases.find(p => p.id === target.id);
        if (ph) {
          for (const tk of ph.tasks) matchingIds.add(tk.id);
        }
      }
      const seen = new Set<string>();
      const out: NextGenHostArtifact[] = [];
      for (const art of all) {
        if (!matchingIds.has(art.targetId) || seen.has(art.id)) continue;
        seen.add(art.id);
        out.push(art);
      }
      out.sort((a, b) => (b.observedAt ?? '').localeCompare(a.observedAt ?? ''));
      return out;
    })();

    const matchedProvenance: Array<{ field: string; entry: NextGenFieldProvenance }> = (() => {
      const provMap = snap?.provenance;
      if (!provMap) return [];
      const prefix = target.id + '.';
      const rows: Array<{ field: string; entry: NextGenFieldProvenance }> = [];
      for (const [k, entry] of Object.entries(provMap)) {
        if (!entry) continue;
        if (k === target.id) {
          rows.push({ field: '', entry });
        } else if (k.startsWith(prefix)) {
          rows.push({ field: k.slice(prefix.length), entry });
        }
      }
      return rows;
    })();

    const uniqueProvSources = [...new Set(matchedProvenance.map(p => p.entry.source).filter(Boolean))];

    const resolvedTargetMeta = (() => {
      let title: string | undefined;
      let sourceName: string | undefined = uniqueProvSources[0];
      if (snap) {
        if (target.kind === 'requirement') {
          title = snap.requirements.find(r => r.id === target.id)?.title;
        } else if (target.kind === 'phase') {
          const req = snap.requirements.find(r => r.id === target.requirementId);
          title = req?.phases.find(p => p.id === target.id)?.title;
        } else if (target.kind === 'task') {
          for (const req of snap.requirements) {
            for (const ph of req.phases) {
              const tk = ph.tasks.find(t => t.id === target.id);
              if (tk) {
                title = tk.title;
                if (!sourceName && tk.reference?.source) sourceName = tk.reference.source;
                break;
              }
            }
            if (title) break;
          }
          if (!title && Array.isArray(snap.standaloneTasks)) {
            const st = snap.standaloneTasks.find(t => t.id === target.id);
            if (st) {
              title = st.title;
              if (!sourceName) sourceName = st.reference?.source ?? st.sourceInstanceId;
            }
          }
        }
      }
      return { title, sourceName };
    })();

    async function submitDataAnomaly() {
      const cleaned = anomalySummary.trim();
      if (!cleaned || anomalyBusy) return;
      setAnomalyBusy(true);
      setAnomalyError(null);
      setAnomalyCopyState('idle');
      try {
        const res = await fetch('/__worknerve_enterprise/feedback/report', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-WorkNerve-Owner-Action': '1'
          },
          cache: 'no-store',
          body: JSON.stringify({
            targetKind: target.kind,
            targetId: target.id,
            ...(resolvedTargetMeta.title ? { targetTitle: resolvedTargetMeta.title } : {}),
            category: anomalyCategory,
            summary: cleaned,
            ...(resolvedTargetMeta.sourceName ? { sourceName: resolvedTargetMeta.sourceName } : {})
          })
        });
        const data = await res.json().catch(() => null);
        if (res.ok && data && data.ok !== false) {
          const feedbackId = typeof data.feedbackId === 'string' && data.feedbackId ? data.feedbackId : 'recorded';
          const copyableSummary = typeof data.copyableSummary === 'string' && data.copyableSummary.trim()
            ? data.copyableSummary
            : `[WorkNerve] ${target.kind}/${target.id} (${anomalyCategory})`;
          setAnomalySummary('');
          setAnomalyResult({ feedbackId, copyableSummary });
        } else {
          setAnomalyError(msg('提交失败，请重试。'));
        }
      } catch {
        setAnomalyError(msg('提交失败，请重试。'));
      } finally {
        setAnomalyBusy(false);
      }
    }

    async function copyAnomalySummary() {
      if (!anomalyResult?.copyableSummary) return;
      const ok = await copyTextSafely(anomalyResult.copyableSummary);
      setAnomalyCopyState(ok ? 'copied' : 'failed');
    }

    const anomalyCategories: ReadonlyArray<{ id: DataAnomalyCategory; label: string }> = [
      { id: 'wrong-status', label: msg('状态映射有误') },
      { id: 'missing-item', label: msg('漏同步关联任务') },
      { id: 'wrong-link', label: msg('关系连线错误') },
      { id: 'stale-data', label: msg('数据未更新') },
      { id: 'other', label: msg('其他') }
    ];

    return h('section', { className: 'wn-link-panel' },
      h('style', null, styles),
      h(UnifiedTargetSessions, { target }),
      matchedArtifacts.length > 0 && h('div', {
        className: 'wn-insp-artifacts',
        'data-inspector-host-artifacts': target.id
      },
        h('div', { className: 'wn-insp-art-head' },
          h('strong', null, `${msg('本机执行痕迹')} (${matchedArtifacts.length})`),
          h('span', {
            className: 'wn-insp-nonauth',
            'data-non-authoritative-badge': ''
          }, msg('本机执行痕迹 · 非企业正式完成'))),
        h('div', { className: 'wn-insp-art-list' },
          matchedArtifacts.map(art =>
            h('div', {
              key: art.id,
              className: 'wn-insp-art-row',
              'data-inspector-host-artifact': art.kind,
              'data-artifact-kind': art.kind
            },
              h('span', { className: 'wn-brief-clue' }, art.kind),
              h('span', { className: 'wn-insp-art-label' },
                art.label + (art.ref ? ` (${art.ref})` : ''),
                art.targetId !== target.id && h('em', { className: 'wn-insp-art-child' }, ` · ${art.targetId}`)),
              art.observedAt && h('time', {
                className: 'wn-insp-art-time',
                dateTime: art.observedAt
              }, formatCompactTime(art.observedAt)))))),
      matchedProvenance.length > 0 && h('details', {
        className: 'wn-prov-details',
        'data-inspector-provenance': target.id
      },
        h('summary', null,
          h('span', null, msg('来源溯源')),
          uniqueProvSources.length > 0 && h('small', { className: 'wn-prov-sources' }, uniqueProvSources.join(', '))),
        h('div', { className: 'wn-prov-list' },
          matchedProvenance.map(({ field, entry }) =>
            h('div', {
              key: field || '_entity',
              className: 'wn-prov-row',
              'data-provenance-field': field || 'entity'
            },
              h('div', { className: 'wn-prov-row-top' },
                h('strong', null, humanizeProvenanceField(field)),
                h('span', { className: 'wn-prov-src' }, entry.source),
                h('span', { className: 'wn-brief-pill ' + (entry.authoritative ? 'ok' : '') },
                  entry.authoritative ? msg('权威源') : msg('辅助参考'))),
              h('div', { className: 'wn-prov-row-sub' },
                entry.observedAt && h('time', { dateTime: entry.observedAt }, formatCompactTime(entry.observedAt)),
                entry.ruleVersion && h('span', null,
                  entry.ruleVersion.includes('@') || /^v/i.test(entry.ruleVersion)
                    ? entry.ruleVersion
                    : `v${entry.ruleVersion}`),
                entry.conflict && h('span', { className: 'wn-prov-conflict' }, entry.conflict)))))),
      h('div', { className: 'wn-anomaly-wrap' },
        h('button', {
          type: 'button',
          className: 'wn-anomaly-toggle',
          'aria-expanded': anomalyOpen,
          'data-report-data-anomaly': target.id,
          onClick: () => {
            setAnomalyOpen(v => !v);
            setAnomalyError(null);
          }
        }, msg('反馈映射异常'), inlineNativeIcon(h, anomalyOpen ? 'chevron-up' : 'chevron-down', 14)),
        anomalyOpen && h('div', { className: 'wn-anomaly-form', 'data-anomaly-form': target.id },
          h('div', {
            className: 'wn-anomaly-chips',
            role: 'radiogroup',
            'aria-label': msg('异常类别'),
            'data-anomaly-category': anomalyCategory
          },
            anomalyCategories.map(cat => {
              const active = anomalyCategory === cat.id;
              return h('button', {
                key: cat.id,
                type: 'button',
                role: 'radio',
                'aria-checked': active,
                disabled: anomalyBusy,
                className: 'wn-brief-cat' + (active ? ' active' : ''),
                'data-anomaly-category-chip': cat.id,
                onClick: () => setAnomalyCategory(cat.id)
              }, cat.label);
            })),
          h('div', { className: 'wn-anomaly-row' },
            h('input', {
              type: 'text',
              className: 'wn-picker-input',
              value: anomalySummary,
              disabled: anomalyBusy,
              'aria-label': tr('映射异常说明', 'Mapping issue description'),
              placeholder: msg('简述看到的问题（自动脱敏，不含凭据）…'),
              'data-anomaly-summary': '',
              onChange: (e: any) => setAnomalySummary(e.target.value),
              onKeyDown: (e: any) => {
                if (e.key === 'Enter' && anomalySummary.trim() && !anomalyBusy) {
                  e.preventDefault();
                  void submitDataAnomaly();
                }
              }
            }),
            h('button', {
              type: 'button',
              className: 'wn-anomaly-submit',
              disabled: anomalyBusy || !anomalySummary.trim(),
              'data-anomaly-submit': '',
              onClick: () => void submitDataAnomaly()
            }, anomalyBusy ? msg('提交中…') : msg('提交反馈'))),
          anomalyError && h('small', {
            className: 'wn-anomaly-err',
            role: 'status',
            'data-anomaly-error': ''
          }, anomalyError),
          anomalyResult && h('div', {
            className: 'wn-anomaly-done',
            role: 'status',
            'data-anomaly-status': anomalyResult.feedbackId
          },
            h('span', { className: 'wn-anomaly-done-text' }, msg('已记录反馈，可复制脱敏摘要发给维护者')),
            h('button', {
              type: 'button',
              className: 'wn-anomaly-copy',
              'data-anomaly-copy': '',
              ...(anomalyCopyState === 'copied' ? { 'data-anomaly-copied': '' } : {}),
              onClick: () => void copyAnomalySummary()
            }, anomalyCopyState === 'copied' ? msg('已复制脱敏摘要') : msg('复制脱敏摘要')),
            anomalyCopyState === 'failed' && h('div', { className: 'wn-anomaly-fallback' },
              h('small', { className: 'wn-brief-muted' }, msg('复制失败，请手动复制下方摘要')),
              h('pre', { className: 'wn-ctx-pre', 'data-anomaly-summary-preview': '' }, anomalyResult.copyableSummary))))));
  }

  const activeTurnChoicesSessions = new Set<string>();
  const activeTurnChoicesListeners = new Set<() => void>();
  let activeTurnChoicesVersion = 0;
  function setSessionHasActiveTurnChoices(sid: string | undefined, active: boolean) {
    if (!sid) return;
    const had = activeTurnChoicesSessions.has(sid);
    if (had === active) return;
    if (active) activeTurnChoicesSessions.add(sid);
    else activeTurnChoicesSessions.delete(sid);
    activeTurnChoicesVersion += 1;
    for (const fn of [...activeTurnChoicesListeners]) fn();
  }
  const subscribeActiveTurnChoices = (listener: () => void) => {
    activeTurnChoicesListeners.add(listener);
    return () => { activeTurnChoicesListeners.delete(listener); };
  };

  function WorkshopGuideSection({ sessionId }: { sessionId?: string }) {
    useLanguage(React);
    const { workspaceId: wfWorkspaceId, cwd: wfCwd, workflow: activeWorkflow } = useWorkshopWorkflow(sessionId);
    const [wfBusy, setWfBusy] = React.useState(false);
    React.useSyncExternalStore(subscribeActiveTurnChoices, () => activeTurnChoicesVersion);
    React.useSyncExternalStore(subscribeHeaderMount, () => headerMountVersion);
    const isPreTurn1Draft = React.useSyncExternalStore(subscribe, () => isSessionPreTurn1Draft(sessionId));

    if (!activeWorkflow) return null;

    const hasActiveTurnChoices = Boolean(sessionId && activeTurnChoicesSessions.has(sessionId));
    const hideDuplicateNextActions =
      hasActiveTurnChoices || !isPreTurn1Draft || activeWorkflow.stage !== 'S0_DISCOVER';
    const steps = resolveWorkflowSteps(activeWorkflow);
    const chips = hideDuplicateNextActions ? [] : buildWorkshopStarterChips(activeWorkflow);
    const visibleTargets = (activeWorkflow.selectedTargets ?? []).filter(
      t => t && t.status !== 'excluded' && typeof t.label === 'string' && t.label.trim().length > 0
    );
    const dryRun = activeWorkflow.lastDryRunSummary;
    const runAction = async (action: 'rewind' | 'reset') => {
      if (wfBusy) return;
      setWfBusy(true);
      try {
        await mutateWorkshopWorkflow(wfCwd, wfWorkspaceId, action);
      } finally {
        setWfBusy(false);
      }
    };

    return h('div', {
      className: 'wn-brief wn-wf-brief',
      'data-workshop-workflow-brief': activeWorkflow.stage
    },
      h('style', null, styles),
      h('div', { className: 'wn-brief-head between' },
        h('strong', { className: 'wn-brief-title' },
          tr(`步骤 ${activeWorkflow.stepNumber}/${activeWorkflow.totalSteps}`, `Step ${activeWorkflow.stepNumber}/${activeWorkflow.totalSteps}`))),
      h('ol', { className: 'wn-wf-steps', 'aria-label': msg('数据源接入引导') },
        steps.map(step =>
          h('li', {
            key: step.stage,
            className: 'wn-wf-step',
            'data-workshop-step': step.stage,
            'data-step-state': step.status
          },
            h('span', { className: 'wn-wf-step-mark', 'aria-hidden': 'true' },
              step.status === 'done' ? '✓' : step.status === 'current' ? '•' : String(step.stepNumber)),
            h('span', { className: 'wn-wf-step-label' }, `${step.stepNumber}. ${term(step.label)}`)))),
      visibleTargets.length > 0 && h('div', { className: 'wn-brief-block', 'data-workshop-selected-targets': '' },
        h('small', { className: 'wn-brief-label' }, msg('已选平台')),
        h('div', { className: 'wn-wf-targets' },
          visibleTargets.map(target =>
            h('span', {
              key: `${target.label}:${target.platform ?? ''}`,
              className: 'wn-wf-target-tag' + (target.status === 'probed' ? ' probed' : target.status === 'auth-required' ? ' auth-required' : ''),
              'data-workshop-target-tag': target.label
            }, target.label + (target.status === 'probed' ? ` · ${msg('已探测')}` : target.status === 'auth-required' ? ` · ${tr('待认证', 'Auth required')}` : ''))))),
      dryRun && h('div', { className: 'wn-brief-block', 'data-workshop-dry-run': dryRun.ok ? 'ok' : 'warn' },
        h('small', { className: 'wn-brief-muted' },
          `${msg('试跑预览')} · ${dryRun.ok ? msg('通过') : msg('待调整')} (${dryRun.requirementCount} ${msg('需求')} · ${dryRun.taskCount} ${msg('任务')} · ${dryRun.documentCount} ${msg('文档')})`)),
      chips.length > 0 && h('div', { className: 'wn-brief-block wn-wf-choices', 'data-workshop-brief-choices': '' },
        h('small', { className: 'wn-brief-label' }, msg('下一步操作')),
        chips.map(chip =>
          h('button', {
            key: chip.id,
            type: 'button',
            className: chip.primary ? 'wn-wf-btn wn-wf-btn-primary' : 'wn-wf-btn',
            disabled: wfBusy,
            'data-workshop-brief-choice': chip.id,
            ...(chip.primary ? { 'data-workshop-primary-chip': '' } : {}),
            onClick: () => {
              if (chip.kind === 'open-map') {
                ctx.layout.selectPanel('worknerve');
              } else if (chip.prompt) {
                dispatchWorkshopPrompt(chip.prompt, { workspaceId: wfWorkspaceId });
              }
            }
          }, chip.label))),
      h('div', { className: 'wn-brief-actions wn-wf-footer' },
        activeWorkflow.stepNumber > 1 && h('button', {
          type: 'button',
          className: 'wn-wf-link',
          disabled: wfBusy,
          'data-workshop-action': 'rewind',
          onClick: () => void runAction('rewind')
        }, msg('回到上一步')),
        h('button', {
          type: 'button',
          className: 'wn-wf-link',
          disabled: wfBusy,
          'data-workshop-action': 'reset',
          onClick: () => void runAction('reset')
        }, msg('重新开始'))));
  }

  type CredPrompt = CredentialPrompt;

  const platformNameByHint: Record<string, string> = {
    gitlab: 'GitLab',
    jenkins: 'Jenkins',
    confluence: 'Confluence',
    mattermost: 'Mattermost',
    ical: 'iCal'
  };

  function resolveCredentialPromptSchema(prompt: CredentialPrompt): ResolvedCredentialPromptSchema {
    const isCandidateCred = prompt.isCandidateProbe === true;
    const effectiveAuthMode = (prompt.authMode || prompt.authType || '').trim().toLowerCase();
    const isQrMode =
      effectiveAuthMode === 'qr' ||
      effectiveAuthMode === 'qr-login' ||
      effectiveAuthMode === 'qrcode' ||
      Boolean(prompt.qrDataUrl || prompt.qrImageUrl || prompt.qrSvg || prompt.qrCode);
    const isOtpMode =
      !isQrMode &&
      (effectiveAuthMode === 'otp' ||
        effectiveAuthMode === '2fa' ||
        effectiveAuthMode === 'mfa' ||
        effectiveAuthMode === 'totp' ||
        (Array.isArray(prompt.fields) && prompt.fields.length === 1 && prompt.fields[0]?.kind === 'otp'));
    const isBrowserSessionMode = !isQrMode && !isOtpMode && effectiveAuthMode === 'browser-session';
    const hasBrowserAction =
      isBrowserSessionMode ||
      isQrMode ||
      isOtpMode ||
      prompt.allowBrowserFallback !== false ||
      Boolean(typeof prompt.browserLoginUrl === 'string' && prompt.browserLoginUrl.trim());

    const rawCredLabel = (prompt.label || '').trim();
    const credHost = (prompt.originHost || prompt.allowedHosts?.[0] || '').trim();
    const hintPlatformName = prompt.platformHint
      ? platformNameByHint[prompt.platformHint.toLowerCase()]
      : undefined;
    const credTargetTitle =
      (rawCredLabel && rawCredLabel !== credHost ? rawCredLabel : (hintPlatformName || rawCredLabel)) ||
      credHost ||
      prompt.sourceInstanceId ||
      tr('目标业务平台', 'Target platform');
    const conciseCredHeading = isOtpMode
      ? `${credTargetTitle} ${tr('二次验证', '2FA verification')}`
      : isQrMode
        ? `${credTargetTitle} ${tr('扫码登录', 'QR sign-in')}`
        : /(?:凭据|Token|PAT|Cookie|credential|登录)/i.test(credTargetTitle)
          ? credTargetTitle
          : `${credTargetTitle} ${tr('只读凭据', 'read-only credential')}`;
    const credHostChip = isCandidateCred
      ? credHost
      : (prompt.allowedHosts ?? []).filter(Boolean).join(', ');

    let fields: NormalizedCredField[] | null = null;
    if (isQrMode) {
      fields = [];
    } else if (isOtpMode) {
      const otpLen = typeof prompt.otpLength === 'number' && Number.isFinite(prompt.otpLength) && prompt.otpLength > 0
        ? Math.min(12, Math.max(4, Math.floor(prompt.otpLength)))
        : 6;
      const firstRaw = Array.isArray(prompt.fields) ? prompt.fields[0] : undefined;
      fields = [
        {
          key: String(firstRaw?.key ?? firstRaw?.name ?? 'otp').trim() || 'otp',
          label: String(firstRaw?.label ?? tr('一次性验证码', 'Verification code')).trim() || tr('一次性验证码', 'Verification code'),
          kind: 'otp',
          placeholder:
            (typeof firstRaw?.placeholder === 'string' && firstRaw.placeholder.trim()) ||
            prompt.placeholder ||
            tr(`输入 ${otpLen} 位验证码`, `Enter ${otpLen}-digit code`),
          required: true,
          defaultValue: '',
          maxLength: firstRaw?.maxLength ?? otpLen
        }
      ];
    } else if (Array.isArray(prompt.fields)) {
      const seenKeys = new Set<string>();
      const normalized: NormalizedCredField[] = [];
      for (let i = 0; i < prompt.fields.length; i += 1) {
        const raw = prompt.fields[i];
        if (!raw || typeof raw !== 'object') continue;
        const baseKey = String(raw.key ?? raw.name ?? '').trim();
        if (!baseKey) continue;
        const key = seenKeys.has(baseKey) ? `${baseKey}_${i + 1}` : baseKey;
        seenKeys.add(key);
        const label = String(raw.label ?? baseKey).trim() || key;
        let kind: 'text' | 'secret' | 'url' | 'otp';
        if (raw.kind === 'otp') {
          kind = 'otp';
        } else if (raw.kind === 'secret' || raw.type === 'password') {
          kind = 'secret';
        } else if (raw.kind === 'url' || raw.type === 'url') {
          kind = 'url';
        } else if (raw.kind === 'text' || raw.type === 'text') {
          kind = 'text';
        } else if (
          (/(?:secret|token|pass|pwd|pat|cookie|credential|api[_-]?key|value)/i.test(key) &&
            !/(?:user|name|id|url|uri|host|endpoint|tenant|domain|appkey|appid|headername)/i.test(key)) ||
          /(?:密码|密钥|口令|凭据)/.test(label)
        ) {
          kind = 'secret';
        } else if (/(?:url|uri|endpoint)$/i.test(key)) {
          kind = 'url';
        } else {
          kind = 'text';
        }
        const placeholder =
          typeof raw.placeholder === 'string' && raw.placeholder.trim()
            ? raw.placeholder.trim()
            : label;
        const required = raw.required !== false;
        const defaultValue =
          kind === 'secret' || kind === 'otp' ? '' : typeof raw.defaultValue === 'string' ? raw.defaultValue : '';
        normalized.push({
          key,
          label,
          kind,
          placeholder,
          required,
          defaultValue,
          ...(typeof raw.maxLength === 'number' ? { maxLength: raw.maxLength } : {})
        });
      }
      if (normalized.length > 0 || (prompt.fields.length === 0 && hasBrowserAction)) {
        fields = normalized;
      }
    }

    if (!fields) {
      if (effectiveAuthMode === 'basic' || effectiveAuthMode === 'username-password') {
        fields = [
          {
            key: 'username',
            label: tr('账号', 'Username'),
            kind: 'text',
            placeholder: tr('用户名 / 工号', 'Username / ID'),
            required: true,
            defaultValue: ''
          },
          {
            key: 'password',
            label: tr('密码 / Token', 'Password / Token'),
            kind: 'secret',
            placeholder: prompt.placeholder || tr('密码或 API Token', 'Password or API Token'),
            required: true,
            defaultValue: ''
          }
        ];
      } else if (effectiveAuthMode === 'custom-header') {
        fields = [
          {
            key: 'headerName',
            label: tr('请求头', 'Header'),
            kind: 'text',
            placeholder: tr('如 X-API-Key', 'e.g. X-API-Key'),
            required: true,
            defaultValue: ''
          },
          {
            key: 'headerValue',
            label: tr('密钥值', 'Secret value'),
            kind: 'secret',
            placeholder: prompt.placeholder || tr('请输入密钥', 'Enter secret value'),
            required: true,
            defaultValue: ''
          }
        ];
      } else if (isBrowserSessionMode) {
        fields = [];
      } else {
        const singlePlaceholder =
          prompt.placeholder ||
          (isCandidateCred
            ? prompt.platformHint === 'jenkins'
              ? tr('Jenkins 格式：用户名:API Token', 'Jenkins format: username:API Token')
              : prompt.platformHint === 'gitlab'
                ? tr('GitLab 只读 PAT（glpat-...）', 'GitLab read-only PAT (glpat-...)')
                : tr('请输入只读 Token', 'Enter read-only token')
            : msg('粘贴只读 PAT / API Token…'));
        fields = [
          {
            key: 'token',
            label: isCandidateCred
              ? tr('只读凭据', 'Read-only credential')
              : `${credTargetTitle} ${msg('个人只读凭据')}`,
            kind: 'secret',
            placeholder: singlePlaceholder,
            required: true,
            defaultValue: ''
          }
        ];
      }
    }

    const dockMode: 'form' | 'otp' | 'qr' | 'browser' = isQrMode
      ? 'qr'
      : isOtpMode
        ? 'otp'
        : fields.length === 0
          ? 'browser'
          : 'form';

    return {
      isCandidateCred,
      effectiveAuthMode,
      dockMode,
      hasBrowserAction,
      credHost,
      credTargetTitle,
      conciseCredHeading,
      credHostChip,
      fields
    };
  }

  function deriveCredentialSubmission(
    effectiveAuthMode: string,
    fields: readonly NormalizedCredField[],
    rawValues: Readonly<Record<string, string>>
  ): { cleanFields: Record<string, string>; derivedSecretValue: string } {
    const cleanFields: Record<string, string> = {};
    for (const f of fields) {
      cleanFields[f.key] = (rawValues[f.key] ?? '').trim();
    }
    let derivedSecretValue = '';
    if (fields.length === 1) {
      derivedSecretValue = cleanFields[fields[0].key] ?? '';
    } else if (
      fields.length === 2 &&
      (effectiveAuthMode === 'basic' ||
        effectiveAuthMode === 'username-password' ||
        (fields[0].key === 'username' && fields[1].key === 'password'))
    ) {
      derivedSecretValue = `${cleanFields[fields[0].key] ?? ''}:${cleanFields[fields[1].key] ?? ''}`;
    } else if (
      fields.length === 2 &&
      (effectiveAuthMode === 'custom-header' ||
        (fields[0].key === 'headerName' && fields[1].key === 'headerValue'))
    ) {
      derivedSecretValue = `${cleanFields[fields[0].key] ?? ''}: ${cleanFields[fields[1].key] ?? ''}`;
    } else if (fields.length > 1) {
      derivedSecretValue = JSON.stringify(cleanFields);
    }
    return { cleanFields, derivedSecretValue };
  }

  type ApprovalResolvedPayload = {
    type?: 'approval-resolved';
    approvalId?: string;
    approved?: boolean;
    decision?: string;
  };

  type ApprovalPrompt = {
    type?: 'approval-request';
    approvalId: string;
    subject?: string;
    packageId: string;
    packageVersion: string;
    digest: string;
    validationReport?: {
      passed?: boolean;
      summary?: string;
      totalCases?: number;
      passedCases?: number;
      failedCases?: number;
    } | null;
    topologyCount?: number;
    standardsCount?: number;
    customModulesCount?: number;
    limitations?: string[];
  };

  function Header({ sessionId }: { sessionId: string }) {
    useLanguage(React);
    const { workspaceId: wfWorkspaceId, workflow: activeWorkflow } = useWorkshopWorkflow(sessionId);
    const [enabled, show] = React.useState(false);

    React.useEffect(() => {
      if (!sessionId) return;
      mountedHeaderSessions.set(sessionId, (mountedHeaderSessions.get(sessionId) ?? 0) + 1);
      notifyHeaderMount();
      return () => {
        const next = (mountedHeaderSessions.get(sessionId) ?? 1) - 1;
        if (next <= 0) mountedHeaderSessions.delete(sessionId);
        else mountedHeaderSessions.set(sessionId, next);
        notifyHeaderMount();
      };
    }, [sessionId]);

    const hasActiveWorkflow = Boolean(activeWorkflow);
    React.useEffect(() => {
      if (!sessionId || !hasActiveWorkflow) return;
      if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return;
      if (hasWorkshopPanelAutoOpened(sessionId)) return;

      let cancelled = false;
      let innerTimer: ReturnType<typeof setTimeout> | undefined;
      let retryTimer: ReturnType<typeof setTimeout> | undefined;
      let retries = 0;

      const attemptAutoOpen = () => {
        if (cancelled || hasWorkshopPanelAutoOpened(sessionId)) return;
        const visibleBrief = document.querySelector('[data-workshop-workflow-brief]');
        if (isDomElementVisible(visibleBrief)) {
          markWorkshopPanelAutoOpened(sessionId);
          return;
        }
        const sectionToggle = findWorkshopBriefSectionToggle();
        if (sectionToggle) {
          markWorkshopPanelAutoOpened(sessionId);
          sectionToggle.click();
          return;
        }
        const drawerToggle = findNativeSessionPanelToggle();
        if (drawerToggle && drawerToggle.getAttribute('aria-disabled') !== 'true') {
          markWorkshopPanelAutoOpened(sessionId);
          if (drawerToggle.getAttribute('aria-expanded') !== 'true') {
            drawerToggle.click();
          }
          innerTimer = setTimeout(() => {
            if (cancelled) return;
            const briefAfterOpen = document.querySelector('[data-workshop-workflow-brief]');
            if (isDomElementVisible(briefAfterOpen)) return;
            const innerToggle = findWorkshopBriefSectionToggle();
            if (innerToggle) innerToggle.click();
          }, 120);
          return;
        }
        if (retries < 4) {
          retries += 1;
          retryTimer = setTimeout(attemptAutoOpen, 150);
        }
      };

      const settleTimer = setTimeout(attemptAutoOpen, 180);
      return () => {
        cancelled = true;
        clearTimeout(settleTimer);
        if (innerTimer !== undefined) clearTimeout(innerTimer);
        if (retryTimer !== undefined) clearTimeout(retryTimer);
      };
    }, [sessionId, hasActiveWorkflow]);

    React.useEffect(() => {
      let controller: AbortController | undefined;
      const probe = () => {
        controller?.abort();
        controller = new AbortController();
        void fetch(base + '/viewer', { cache: 'no-store', signal: controller.signal })
          .then(r => r.ok ? r.json() : undefined)
          .then(r => show(r?.viewer?.nativeSession === true))
          .catch(() => {});
      };
      probe();
      const unsubPanel = typeof ctx.layout?.panelInfo?.subscribe === 'function'
        ? ctx.layout.panelInfo.subscribe(() => {
            if (ctx.layout.panelInfo.getSnapshot?.().activePanelId === null) probe();
          })
        : undefined;
      return () => { controller?.abort(); unsubPanel?.(); };
    }, [sessionId]);

    React.useEffect(() => {
      if (!enabled || !sessionId) return;
      const wsList = spaces.getSnapshot();
      const wsMatch = wsList?.phase === 'ready'
        ? wsList.items.find((w: any) => Array.isArray(w.sessionIds) && w.sessionIds.includes(sessionId))
        : undefined;
      if (wsMatch?.workspaceId) {
        void fetch(base + '/claim-pending-bind', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Control': '1' },
          cache: 'no-store',
          body: JSON.stringify({ workspaceId: wsMatch.workspaceId, sessionId })
        }).catch(() => {});
      }
    }, [enabled, sessionId]);

    if (!activeWorkflow) return null;
    const starterChips = buildWorkshopStarterChips(activeWorkflow);
    const primaryStarterChip = starterChips.find(c => c.primary) ?? starterChips[0];

    return h('span', { className: 'wn-native' },
      h('style', null, styles),
      h('span', {
        className: 'wn-wf-bar',
        role: 'region',
        'aria-label': msg('数据源接入引导'),
        'data-workshop-workflow-bar': activeWorkflow.stage
      },
        h('button', {
          type: 'button',
          className: 'wn-wf-status-pill',
          'data-workshop-workflow-stage': activeWorkflow.stage,
          'data-workshop-status-pill': activeWorkflow.stage,
          title: tr('查看数据源接入进度与下一步操作', 'Open data source setup checklist & next actions'),
          onClick: () => openOrFocusWorkshopBriefDrawer(wfWorkspaceId, primaryStarterChip)
        },
          h('span', { className: 'wn-wf-pill-text' },
            `${msg('初始化')} ${activeWorkflow.stepNumber}/${activeWorkflow.totalSteps} · ${term(activeWorkflow.stageLabel)}`))))
  }

  const subscribeDraftStores = (listener: () => void) => {
    const unsubBase = subscribe(listener);
    const unsubActiveWs = typeof ctx.uiWorkspace?.activeWorkspace?.subscribe === 'function'
      ? ctx.uiWorkspace.activeWorkspace.subscribe(listener)
      : undefined;
    return () => {
      unsubBase();
      try { unsubActiveWs?.(); } catch { /* ignore */ }
    };
  };

  function DraftWorkshopStarter(props: { sessionId?: string; workspaceId?: string } = {}) {
    useLanguage(React);
    const sessionId = typeof props?.sessionId === 'string' && props.sessionId ? props.sessionId : undefined;
    const propWorkspaceId = typeof props?.workspaceId === 'string' && props.workspaceId ? props.workspaceId : undefined;
    React.useSyncExternalStore(subscribeHeaderMount, () => headerMountVersion);
    React.useSyncExternalStore(subscribeBoundWorkspaces, () => boundWorkspacesVersion);
    const draftStateKey = React.useSyncExternalStore(subscribeDraftStores, () => {
      const isDraft = isSessionPreTurn1Draft(sessionId);
      if (!isDraft) return '0||';
      const target = resolveDraftWorkspaceTarget({ sessionId, workspaceId: propWorkspaceId });
      return JSON.stringify([1, target.workspaceId ?? '', target.cwd ?? '']);
    });
    const [isDraftFlag, rawWsId, rawCwd] = draftStateKey === '0||'
      ? [0, '', ''] as [number, string, string]
      : (JSON.parse(draftStateKey) as [number, string, string]);
    const isDraft = isDraftFlag === 1;
    const resolvedWsId = isDraft && rawWsId ? rawWsId : undefined;
    const resolvedCwd = isDraft && rawCwd ? rawCwd : undefined;

    React.useEffect(() => {
      if (isDraft && !resolvedCwd) {
        void fetchBoundWorkshopWorkspaces(false);
      }
    }, [isDraft, resolvedCwd]);

    const { workspaceId: wfWorkspaceId, data: wfData, workflow: activeWorkflow } = useWorkshopWorkflowTarget(
      isDraft ? resolvedWsId : undefined,
      isDraft ? resolvedCwd : undefined,
      ''
    );

    if (!isDraft || !wfData?.trusted || !activeWorkflow || activeWorkflow.stage === 'COMPLETED') {
      return null;
    }

    const starterChips = buildWorkshopStarterChips(activeWorkflow);
    const primaryChip = starterChips.find(c => c.primary) ?? starterChips[0];
    if (!primaryChip) return null;
    const draftChipText = `${msg('初始化')} ${activeWorkflow.stepNumber}/${activeWorkflow.totalSteps} · ${formatDraftActionLabel(primaryChip)}`;

    return h('span', {
      className: 'wn-native wn-draft-bar',
      role: 'region',
      'aria-label': msg('数据源接入引导'),
      'data-workshop-draft-bar': activeWorkflow.stage
    },
      h('style', null, styles),
      h('button', {
        type: 'button',
        className: 'wn-draft-ghost-chip',
        'data-workshop-draft-chip': primaryChip.id,
        'data-workshop-workflow-stage': activeWorkflow.stage,
        onClick: () => {
          if (primaryChip.kind === 'open-map') {
            ctx.layout.selectPanel('worknerve');
          } else if (primaryChip.prompt) {
            dispatchWorkshopPrompt(primaryChip.prompt, { workspaceId: wfWorkspaceId });
          }
        }
      },
        h('span', { className: 'wn-wf-pill-text' }, draftChipText)));
  }

  const useNoopChat = <T,>(selector: (snapshot: any) => T): T => selector(null);

  const subscribePanelOverlay = (listener: () => void) =>
    typeof ctx.layout?.panelInfo?.subscribe === 'function'
      ? ctx.layout.panelInfo.subscribe(listener)
      : () => {};

  const isOverlayPanelActive = (): boolean => {
    try {
      const activeId = ctx.layout?.panelInfo?.getSnapshot?.()?.activePanelId;
      return activeId !== null && activeId !== undefined;
    } catch {
      return false;
    }
  };

  function WorkNerveInputDock(props: {
    sessionId?: string;
    session?: { id?: string; blank?: boolean; running?: boolean; status?: string } | null;
    useChat?: <T>(selector: (snapshot: any) => T) => T;
  } = {}) {
    useLanguage(React);
    const sessionId =
      (typeof props?.sessionId === 'string' && props.sessionId) ||
      (typeof props?.session?.id === 'string' && props.session.id) ||
      undefined;
    const useChatHook = typeof props?.useChat === 'function' ? props.useChat : useNoopChat;

    const [enabled, setEnabled] = React.useState(false);
    const [localOwnerSubject, setLocalOwnerSubject] = React.useState('');
    const [credPrompt, setCredPrompt] = React.useState<CredPrompt | null>(null);
    const [credFieldValues, setCredFieldValues] = React.useState<Record<string, string>>({});
    const [credRevealed, setCredRevealed] = React.useState(false);
    const [credBusy, setCredBusy] = React.useState(false);
    const [credError, setCredError] = React.useState<string | null>(null);
    const [publishGateProposal, setPublishGateProposal] = React.useState<PublishGateProposal | null>(null);
    const [publishGateBusy, setPublishGateBusy] = React.useState(false);
    const [publishGateError, setPublishGateError] = React.useState<string | null>(null);
    const [approvalPrompt, setApprovalPrompt] = React.useState<ApprovalPrompt | null>(null);
    const [approvalBusy, setApprovalBusy] = React.useState(false);
    const [shaExpanded, setShaExpanded] = React.useState(false);
    const credFieldRefs = React.useRef<Record<string, HTMLInputElement | null>>({});
    const credMountedInputsRef = React.useRef<Set<HTMLInputElement>>(new Set());
    const credBrowserBtnRef = React.useRef<HTMLButtonElement | null>(null);
    const approvalAcceptBtnRef = React.useRef<HTMLButtonElement | null>(null);
    const approvalRejectBtnRef = React.useRef<HTMLButtonElement | null>(null);
    const approvalCloseBtnRef = React.useRef<HTMLButtonElement | null>(null);
    const approvalShaBtnRef = React.useRef<HTMLButtonElement | null>(null);

    const wipeInputEl = (el: HTMLInputElement | null | undefined) => {
      if (!el) return;
      try { el.value = ''; } catch { /* ignore */ }
    };

    const wipeCredDomInputs = () => {
      const map = credFieldRefs.current;
      for (const k of Object.keys(map)) {
        wipeInputEl(map[k]);
      }
      credMountedInputsRef.current.forEach(wipeInputEl);
    };

    const useIsoLayoutEffect = React.useLayoutEffect ?? React.useEffect;
    useIsoLayoutEffect(() => () => {
      wipeCredDomInputs();
      credMountedInputsRef.current.clear();
    }, []);

    React.useSyncExternalStore(subscribeHeaderMount, () => headerMountVersion);
    const panelOverlayActive = React.useSyncExternalStore(subscribePanelOverlay, isOverlayPanelActive);
    const sessionMetaKey = React.useSyncExternalStore(subscribe, () => {
      const isDraft = isSessionPreTurn1Draft(sessionId);
      if (!sessionId) return `${isDraft ? 1 : 0}|0`;
      const sessObj = sessions?.getSnapshot?.()?.byId?.[sessionId] as any;
      const running = Boolean(
        props?.session?.running === true ||
        sessObj?.running === true ||
        sessObj?.status === 'running'
      );
      return `${isDraft ? 1 : 0}|${running ? 1 : 0}`;
    });
    const isPreTurn1Draft = sessionMetaKey.startsWith('1|');
    const sessionRunning = sessionMetaKey.endsWith('|1');

    const { workspaceId: wfWorkspaceId, data: wfData, workflow: activeWorkflow } = useWorkshopWorkflow(sessionId);
    const hasActiveWorkflow = Boolean(activeWorkflow);

    React.useEffect(() => {
      if (!sessionId || isPreTurn1Draft) {
        setEnabled(false);
        return;
      }
      let controller: AbortController | undefined;
      const probe = () => {
        controller?.abort();
        controller = new AbortController();
        void fetch(base + '/viewer', { cache: 'no-store', signal: controller.signal })
          .then(r => (r.ok ? r.json() : undefined))
          .then(r => {
            setEnabled(r?.viewer?.nativeSession === true);
            const owner = typeof r?.viewer?.subject === 'string' && r.viewer.subject.trim()
              ? r.viewer.subject.trim()
              : typeof r?.viewer?.personId === 'string' && r.viewer.personId.trim()
                ? r.viewer.personId.trim()
                : '';
            if (owner) setLocalOwnerSubject(owner);
          })
          .catch(() => {});
      };
      probe();
      const unsubPanel = typeof ctx.layout?.panelInfo?.subscribe === 'function'
        ? ctx.layout.panelInfo.subscribe(() => {
            if (ctx.layout.panelInfo.getSnapshot?.().activePanelId === null) probe();
          })
        : undefined;
      return () => {
        controller?.abort();
        unsubPanel?.();
      };
    }, [sessionId, isPreTurn1Draft]);

    const prevWorkflowStageRef = React.useRef<string | undefined>(activeWorkflow?.stage);
    React.useEffect(() => {
      const prevStage = prevWorkflowStageRef.current;
      const nextStage = activeWorkflow?.stage;
      prevWorkflowStageRef.current = nextStage;
      if (
        approvalPrompt &&
        prevStage &&
        nextStage &&
        prevStage !== nextStage &&
        (nextStage === 'S0_DISCOVER' || nextStage === 'S1_PROBE' || nextStage === 'S2_AUTHOR')
      ) {
        setApprovalPrompt(null);
        setShaExpanded(false);
      }
    }, [activeWorkflow?.stage, approvalPrompt]);

    // Subscribe to conversational `credential-request` & `approval-request` SSE events ONLY when
    // an active non-blank session is visible in Chat (zero leaked or background SSE handles).
    const shouldListenPromptSse = Boolean(
      sessionId &&
      !isPreTurn1Draft &&
      !panelOverlayActive &&
      (enabled || hasActiveWorkflow)
    );

    React.useEffect(() => {
      if (!shouldListenPromptSse) return;
      const resolveCredId = (p?: Partial<CredPrompt> | null): string =>
        (typeof p?.promptId === 'string' && p.promptId) ||
        (typeof p?.requestId === 'string' && p.requestId) ||
        (p?.isCandidateProbe === true && typeof p?.originHost === 'string' && p.originHost ? `candidate:${p.originHost}` : '');
      const openCred = (payload: CredPrompt) => {
        if (!payload || !resolveCredId(payload)) return;
        wipeCredDomInputs();
        const schema = resolveCredentialPromptSchema(payload);
        const initialValues: Record<string, string> = {};
        for (const f of schema.fields) {
          if (f.defaultValue) initialValues[f.key] = f.defaultValue;
        }
        setCredFieldValues(initialValues);
        setCredRevealed(false);
        setCredError(null);
        setCredBusy(false);
        setCredPrompt(payload);
        let focusTimer: ReturnType<typeof setTimeout> | undefined;
        focusTimer = setTimeout(() => {
          try {
            if (
              typeof document !== 'undefined' &&
              document.activeElement &&
              (document.activeElement as HTMLElement).closest?.('[data-inline-cred-dialog]')
            ) {
              return;
            }
            const firstTarget =
              schema.fields.find(f => !(initialValues[f.key] ?? '').trim()) ??
              schema.fields[0];
            if (firstTarget) {
              credFieldRefs.current[firstTarget.key]?.focus({ preventScroll: true });
            } else {
              credBrowserBtnRef.current?.focus({ preventScroll: true });
            }
          } catch { /* ignore */ }
          void focusTimer;
        }, 16);
      };
      const closeCredIfMatches = (payload?: Partial<CredPrompt> | null) => {
        setCredPrompt(prev => {
          if (!prev) return null;
          const prevId = resolveCredId(prev);
          const incomingPromptId = typeof payload?.promptId === 'string' ? payload.promptId : '';
          const incomingReqId = typeof payload?.requestId === 'string' ? payload.requestId : '';
          const incomingHost = typeof payload?.originHost === 'string' ? payload.originHost : '';
          const matched =
            !payload ||
            (!incomingPromptId && !incomingReqId && !incomingHost) ||
            (incomingPromptId !== '' && (prev.promptId === incomingPromptId || prev.requestId === incomingPromptId || prevId === incomingPromptId)) ||
            (incomingReqId !== '' && (prev.requestId === incomingReqId || prev.promptId === incomingReqId || prevId === incomingReqId)) ||
            (incomingHost !== '' && prev.isCandidateProbe === true && prev.originHost === incomingHost);
          if (matched) {
            wipeCredDomInputs();
            setCredFieldValues({});
            setCredRevealed(false);
            setCredError(null);
            return null;
          }
          return prev;
        });
      };
      const openPublishGate = (raw: any) => {
        const candidate = raw?.proposal && typeof raw.proposal === 'object' ? raw.proposal : raw;
        if (!candidate || typeof candidate !== 'object' || candidate.kind !== 'publish-gate' || typeof candidate.proposalId !== 'string' || !candidate.proposalId) {
          return;
        }
        setPublishGateBusy(false);
        setPublishGateError(null);
        setPublishGateProposal(candidate as PublishGateProposal);
      };
      const closePublishGateIfMatches = (payload?: { proposalId?: string; decision?: string } | null) => {
        setPublishGateProposal(prev => {
          if (prev && (payload?.decision === 'superseded' || !payload?.proposalId || prev.proposalId === payload.proposalId)) {
            setPublishGateError(null);
            return null;
          }
          return prev;
        });
      };
      const openApproval = (payload: ApprovalPrompt) => {
        if (!payload?.approvalId) return;
        setApprovalBusy(false);
        setShaExpanded(false);
        setApprovalPrompt(payload);
      };
      const closeApprovalIfMatches = (payload?: ApprovalResolvedPayload | null) => {
        setApprovalPrompt(prev => {
          if (
            prev &&
            (payload?.decision === 'superseded' || !payload?.approvalId || prev.approvalId === payload.approvalId)
          ) {
            setShaExpanded(false);
            return null;
          }
          return prev;
        });
      };
      const es = new EventSource(base + '/events?bindings=1');
      const handleRevocationClosed = () => {
        try { es.close(); } catch { /* ignore */ }
        wipeCredDomInputs();
        setCredPrompt(null);
        setCredFieldValues({});
        setCredRevealed(false);
        setCredError(null);
        setCredBusy(false);
        setApprovalPrompt(null);
        setApprovalBusy(false);
        setShaExpanded(false);
        setPublishGateProposal(null);
        setPublishGateBusy(false);
        setPublishGateError(null);
      };
      es.addEventListener('closed', handleRevocationClosed);
      es.addEventListener('credential-request', (ev: any) => {
        try { openCred(JSON.parse(ev.data) as CredPrompt); } catch { /* ignore */ }
      });
      es.addEventListener('credential-resolved', (ev: any) => {
        try { closeCredIfMatches(JSON.parse(ev.data)); } catch { /* ignore */ }
      });
      es.addEventListener('publish-gate', (ev: any) => {
        try { openPublishGate(JSON.parse(ev.data)); } catch { /* ignore */ }
      });
      es.addEventListener('publish-gate-request', (ev: any) => {
        try { openPublishGate(JSON.parse(ev.data)); } catch { /* ignore */ }
      });
      es.addEventListener('proposal-request', (ev: any) => {
        try { openPublishGate(JSON.parse(ev.data)); } catch { /* ignore */ }
      });
      es.addEventListener('publish-gate-resolved', (ev: any) => {
        try { closePublishGateIfMatches(JSON.parse(ev.data)); } catch { /* ignore */ }
      });
      es.addEventListener('approval-request', (ev: any) => {
        try { openApproval(JSON.parse(ev.data) as ApprovalPrompt); } catch { /* ignore */ }
      });
      es.addEventListener('approval-resolved', (ev: any) => {
        try { closeApprovalIfMatches(JSON.parse(ev.data) as ApprovalResolvedPayload); } catch { /* ignore */ }
      });
      es.onmessage = (ev: any) => {
        try {
          const payload = JSON.parse(ev.data);
          if (payload?.type === 'closed') handleRevocationClosed();
          else if (payload?.type === 'credential-request') openCred(payload as CredPrompt);
          else if (payload?.type === 'credential-resolved') closeCredIfMatches(payload);
          else if (payload?.type === 'publish-gate' || payload?.type === 'publish-gate-request' || payload?.kind === 'publish-gate') openPublishGate(payload);
          else if (payload?.type === 'publish-gate-resolved') closePublishGateIfMatches(payload);
          else if (payload?.type === 'approval-request') openApproval(payload as ApprovalPrompt);
          else if (payload?.type === 'approval-resolved') closeApprovalIfMatches(payload as ApprovalResolvedPayload);
        } catch { /* ignore */ }
      };
      return () => es.close();
    }, [shouldListenPromptSse]);

    async function submitPublishGate(approved: boolean) {
      if (!publishGateProposal || publishGateBusy) return;
      const active = publishGateProposal;
      setPublishGateBusy(true);
      setPublishGateError(null);
      try {
        const res = await fetch('/__worknerve_enterprise/publish/confirm', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Owner-Action': '1', 'X-WorkNerve-Control': '1' },
          body: JSON.stringify({
            proposalId: active.proposalId,
            approved,
            payloadHash: active.payloadHash
          })
        });
        if (res.ok || !approved) {
          setPublishGateProposal(null);
          setPublishGateError(null);
        } else {
          const data = await res.json().catch(() => null);
          setPublishGateError(String(data?.error?.message || data?.error || tr('发布确认失败，请核对权限或重新发起。', 'Publish confirmation failed. Please verify access and retry.')));
        }
      } catch {
        if (!approved) {
          setPublishGateProposal(null);
        } else {
          setPublishGateError(tr('无法连接本机发布服务，请重试。', 'Local publish service unavailable. Please retry.'));
        }
      } finally {
        setPublishGateBusy(false);
      }
    }

    async function submitInlineApproval(approved: boolean) {
      if (!approvalPrompt || approvalBusy) return;
      setApprovalBusy(true);
      try {
        const res = await fetch('/__worknerve_enterprise/approve-package', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Owner-Action': '1' },
          body: JSON.stringify({
            approvalId: approvalPrompt.approvalId,
            approved
          })
        });
        if (res.ok || !approved) {
          setApprovalPrompt(null);
          setShaExpanded(false);
        }
      } finally {
        setApprovalBusy(false);
      }
    }

    const clearCredSessionState = () => {
      wipeCredDomInputs();
      setCredFieldValues({});
      setCredRevealed(false);
      setCredError(null);
      setCredPrompt(null);
    };

    async function invokeInlineBrowserLogin() {
      if (!credPrompt || credBusy) return;
      const active = credPrompt;
      const schema = resolveCredentialPromptSchema(active);
      setCredBusy(true);
      setCredError(null);
      try {
        if (!schema.isCandidateCred && active.sourceInstanceId) {
          const loginUrl = typeof active.browserLoginUrl === 'string' && active.browserLoginUrl.trim()
            ? active.browserLoginUrl.trim()
            : undefined;
          const res = await fetch('/__worknerve_enterprise/owner/renew-cookie', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Owner-Action': '1' },
            body: JSON.stringify({
              sourceInstanceId: active.sourceInstanceId,
              headed: true,
              ...(loginUrl ? { loginUrl, url: loginUrl } : {})
            })
          });
          if (res.ok) {
            clearCredSessionState();
          } else {
            setCredError(tr('浏览器登录未完成或已取消，请重试。', 'Browser login did not complete. Please retry.'));
          }
          return;
        }
        const resolvedId = active.promptId ?? active.requestId;
        const resolvedSource = active.sourceInstanceId ?? (active.originHost ? `candidate:${active.originHost}` : '');
        const targetDesc =
          (typeof active.browserLoginUrl === 'string' && active.browserLoginUrl.trim()) ||
          schema.credTargetTitle ||
          schema.credHost ||
          tr('目标平台', 'target platform');
        clearCredSessionState();
        if (resolvedId || resolvedSource) {
          void fetch('/__worknerve_enterprise/owner/credential-cancel', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Owner-Action': '1' },
            body: JSON.stringify({
              ...(resolvedId ? { requestId: resolvedId, promptId: resolvedId } : {}),
              sourceInstanceId: resolvedSource
            })
          }).catch(() => {});
        }
        const browserPrompt = tr(
          `请打开 [WorkNerve Agent] 只读受控浏览器登录 ${targetDesc}，完成登录后继续只读探测。`,
          `Please open the [WorkNerve Agent] controlled browser to sign in to ${targetDesc} and continue read-only probing.`
        );
        setTimeout(() => {
          dispatchWorkshopPrompt(browserPrompt, {
            mode: 'send',
            workspaceId: wfWorkspaceId,
            retryUntilIdleMs: 4000
          });
        }, 20);
      } catch {
        setCredError(tr('无法唤起受控浏览器登录，请重试。', 'Failed to launch controlled browser login. Please retry.'));
      } finally {
        setCredBusy(false);
      }
    }

    async function refreshInlineQr() {
      if (!credPrompt || credBusy) return;
      const active = credPrompt;
      setCredBusy(true);
      setCredError(null);
      try {
        const resolvedId = active.promptId ?? active.requestId;
        const res = await fetch('/__worknerve_enterprise/owner/credential-refresh-qr', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Owner-Action': '1' },
          body: JSON.stringify({
            ...(resolvedId ? { requestId: resolvedId, promptId: resolvedId } : {}),
            ...(active.sourceInstanceId ? { sourceInstanceId: active.sourceInstanceId } : {}),
            ...(active.originHost ? { originHost: active.originHost } : {})
          })
        });
        const data = await res.json().catch(() => null);
        if (res.ok && data && typeof data === 'object') {
          const nextPrompt = (data.prompt && typeof data.prompt === 'object' ? data.prompt : data) as Partial<CredPrompt>;
          setCredPrompt(prev => prev ? { ...prev, ...nextPrompt } : prev);
        } else {
          setCredError(tr('刷新二维码失败，可重试或改用受控浏览器登录。', 'Could not refresh QR code. Retry or use controlled browser login.'));
        }
      } catch {
        setCredError(tr('刷新二维码失败，可重试或改用受控浏览器登录。', 'Could not refresh QR code. Retry or use controlled browser login.'));
      } finally {
        setCredBusy(false);
      }
    }

    async function submitInlineCred(overrideValues?: Readonly<Record<string, string>>) {
      if (!credPrompt || credBusy) return;
      const active = credPrompt;
      const schema = resolveCredentialPromptSchema(active);
      const effectiveValues = overrideValues ?? credFieldValues;
      if (schema.fields.length === 0) {
        if (schema.hasBrowserAction) {
          await invokeInlineBrowserLogin();
        }
        return;
      }
      const allRequiredFilled =
        schema.fields.every(f => !f.required || (effectiveValues[f.key] ?? '').trim().length > 0) &&
        schema.fields.some(f => (effectiveValues[f.key] ?? '').trim().length > 0);
      if (!allRequiredFilled) return;

      const { cleanFields, derivedSecretValue } = deriveCredentialSubmission(
        schema.effectiveAuthMode,
        schema.fields,
        effectiveValues
      );
      if (!derivedSecretValue) return;

      const rawMode = (active.authMode || active.authType || '').trim();
      const wireAuthMode = schema.dockMode === 'otp'
        ? 'otp'
        : rawMode.toLowerCase() === 'username-password'
          ? 'basic'
          : rawMode;

      setCredBusy(true);
      setCredError(null);
      try {
        if (active.isCandidateProbe === true) {
          const resolvedPromptId = active.promptId ?? active.requestId;
          const originHost = active.originHost ?? active.allowedHosts?.[0] ?? '';
          const probePortalUrl =
            typeof active.browserLoginUrl === 'string' && active.browserLoginUrl.trim()
              ? active.browserLoginUrl.trim()
              : undefined;
          const reqPayload = {
            ...(resolvedPromptId ? { promptId: resolvedPromptId, requestId: active.requestId ?? resolvedPromptId } : {}),
            originHost,
            ...(probePortalUrl ? { portalUrl: probePortalUrl } : {}),
            ...(active.label ? { label: active.label } : {}),
            ...(active.platformHint ? { platformHint: active.platformHint } : {}),
            ...(wireAuthMode ? { authMode: wireAuthMode } : {}),
            fields: cleanFields,
            secretValue: derivedSecretValue
          };
          const postProbeCred = (bodyObj: object) =>
            fetch('/__worknerve_enterprise/workshop/probe-credential', {
              method: 'POST',
              credentials: 'same-origin',
              headers: {
                'content-type': 'application/json',
                'x-worknerve-control': '1',
                'x-worknerve-owner-action': '1'
              },
              body: JSON.stringify(bodyObj)
            });
          let res = await postProbeCred(reqPayload);
          if (
            res.status === 400 &&
            wireAuthMode &&
            wireAuthMode !== 'token' &&
            wireAuthMode !== 'basic' &&
            wireAuthMode !== 'bearer'
          ) {
            res = await postProbeCred({ ...reqPayload, authMode: 'token' });
          }
          if (res.ok) {
            const targetName = active.label || originHost || tr('目标业务平台', 'Target platform');
            clearCredSessionState();
            const resumePrompt = tr(
              `已完成 ${targetName} 只读凭据安全录入，请立即只读探测可用项目与字段。`,
              `Read-only credential for ${targetName} saved securely. Please immediately probe accessible projects and fields.`
            );
            setTimeout(() => {
              dispatchWorkshopPrompt(resumePrompt, {
                mode: 'send',
                workspaceId: wfWorkspaceId,
                retryUntilIdleMs: 4000
              });
            }, 20);
          } else {
            const errPayload = await res.json().catch(() => null);
            if (errPayload?.requiresVisibleBrowser) {
              const reasonText =
                typeof errPayload?.reason === 'string' && errPayload.reason.trim()
                  ? errPayload.reason.trim()
                  : typeof errPayload?.error?.message === 'string' && errPayload.error.message.trim()
                    ? errPayload.error.message.trim()
                    : '';
              setCredError(
                reasonText
                  ? tr(
                      `${reasonText} 请点击下方「改用受控浏览器登录 ↗」在 [WorkNerve Agent] 窗口完成登录。`,
                      `${reasonText} Please click "Use controlled browser login ↗" below to sign in via [WorkNerve Agent].`
                    )
                  : tr(
                      '当前平台需要人机校验或浏览器 SSO，请点击下方「改用受控浏览器登录 ↗」在 [WorkNerve Agent] 窗口完成登录。',
                      'This portal requires interactive verification or browser SSO. Click "Use controlled browser login ↗" below to sign in via [WorkNerve Agent].'
                    )
              );
            } else {
              const detail =
                typeof errPayload?.error?.message === 'string' && errPayload.error.message.trim()
                  ? errPayload.error.message.trim()
                  : typeof errPayload?.reason === 'string' && errPayload.reason.trim()
                    ? errPayload.reason.trim()
                    : '';
              setCredError(
                detail ||
                  tr(
                    '凭据提交失败，请确认本机连接授权后重试，或点击下方在 [WorkNerve Agent] 受控浏览器中登录。',
                    'Failed to save credential. Check authorization and retry, or sign in via [WorkNerve Agent] controlled browser below.'
                  )
              );
            }
          }
          return;
        }
        const isOtp = schema.dockMode === 'otp';
        const STATIC_TOKEN_AUTH_MODES = new Set(['token', 'bearer', 'pat', 'api-key', 'basic', 'custom-header', '']);
        const portalUrl =
          typeof active.browserLoginUrl === 'string' && active.browserLoginUrl.trim()
            ? active.browserLoginUrl.trim()
            : undefined;
        const isWebForm =
          schema.dockMode === 'form' &&
          (schema.effectiveAuthMode === 'browser-session' ||
            schema.effectiveAuthMode === 'form' ||
            schema.effectiveAuthMode === 'web-form' ||
            schema.effectiveAuthMode === 'username-password' ||
            schema.effectiveAuthMode === 'sso' ||
            (Boolean(portalUrl) && !STATIC_TOKEN_AUTH_MODES.has(schema.effectiveAuthMode)));
        const isExplicitCookiePaste =
          schema.effectiveAuthMode === 'browser-session' &&
          (schema.dockMode !== 'form' || (schema.fields.length === 1 && /cookie/i.test(schema.fields[0]?.key ?? '')));
        const res = await fetch('/__worknerve_enterprise/owner/credential', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Owner-Action': '1' },
          body: JSON.stringify(
            isExplicitCookiePaste
              ? {
                  sourceInstanceId: active.sourceInstanceId,
                  mode: 'browser-session',
                  cookieHeader: derivedSecretValue,
                  fields: cleanFields,
                  secretValue: derivedSecretValue,
                  requestId: active.requestId
                }
              : isOtp
                ? {
                    sourceInstanceId: active.sourceInstanceId,
                    mode: 'otp',
                    otp: derivedSecretValue,
                    secret: derivedSecretValue,
                    ...(portalUrl ? { portalUrl } : {}),
                    fields: cleanFields,
                    secretValue: derivedSecretValue,
                    requestId: active.requestId
                  }
                : isWebForm
                  ? {
                      sourceInstanceId: active.sourceInstanceId,
                      mode: 'form',
                      secret: derivedSecretValue,
                      ...(wireAuthMode ? { authMode: wireAuthMode } : {}),
                      ...(portalUrl ? { portalUrl } : {}),
                      fields: cleanFields,
                      secretValue: derivedSecretValue,
                      requestId: active.requestId
                    }
                  : {
                      sourceInstanceId: active.sourceInstanceId,
                      mode: 'token',
                      secret: derivedSecretValue,
                      ...(wireAuthMode ? { authMode: wireAuthMode } : {}),
                      fields: cleanFields,
                      secretValue: derivedSecretValue,
                      requestId: active.requestId
                    }
          )
        });
        if (res.ok) {
          clearCredSessionState();
        } else {
          const errPayload = await res.json().catch(() => null);
          if (errPayload?.requiresVisibleBrowser) {
            const reasonText =
              typeof errPayload?.reason === 'string' && errPayload.reason.trim()
                ? errPayload.reason.trim()
                : typeof errPayload?.error?.message === 'string' && errPayload.error.message.trim()
                  ? errPayload.error.message.trim()
                  : '';
            setCredError(
              reasonText
                ? tr(
                    `${reasonText} 请点击下方「改用受控浏览器登录 ↗」在 [WorkNerve Agent] 窗口完成登录。`,
                    `${reasonText} Please click "Use controlled browser login ↗" below to sign in via [WorkNerve Agent].`
                  )
                : tr(
                    '当前平台需要人机校验或浏览器 SSO，请点击下方「改用受控浏览器登录 ↗」在 [WorkNerve Agent] 窗口完成登录。',
                    'This portal requires interactive verification or browser SSO. Click "Use controlled browser login ↗" below to sign in via [WorkNerve Agent].'
                  )
            );
          } else {
            const detail =
              typeof errPayload?.error?.message === 'string' && errPayload.error.message.trim()
                ? errPayload.error.message.trim()
                : '';
            setCredError(detail || tr('保存凭据失败，请重试。', 'Failed to save credential. Please retry.'));
          }
        }
      } catch {
        setCredError(tr('本机凭据服务暂时不可用，请重试。', 'Local credential service unavailable. Please retry.'));
      } finally {
        setCredBusy(false);
      }
    }

    async function cancelInlineCred() {
      const active = credPrompt;
      clearCredSessionState();
      if (active) {
        const resolvedId = active.promptId ?? active.requestId;
        const resolvedSource = active.sourceInstanceId ?? (active.originHost ? `candidate:${active.originHost}` : '');
        await fetch('/__worknerve_enterprise/owner/credential-cancel', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Owner-Action': '1' },
          body: JSON.stringify({
            ...(resolvedId ? { requestId: resolvedId, promptId: resolvedId } : {}),
            sourceInstanceId: resolvedSource
          })
        }).catch(() => {});
      }
    }

    const cancelCredRef = React.useRef(cancelInlineCred);
    cancelCredRef.current = cancelInlineCred;
    React.useEffect(() => {
      if (!credPrompt || typeof window === 'undefined') return;
      const onKeyDown = (ev: KeyboardEvent) => {
        if (ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopPropagation();
          void cancelCredRef.current();
        }
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }, [credPrompt]);

    // Latest completed turn choice extraction via DSH `useChat` snapshot
    const chatStateKey = useChatHook((snapshot: any) => {
      if (!snapshot || typeof snapshot !== 'object') return '';
      let maxTurn = -1;
      const turnOrder = snapshot.timeline?.turnOrder;
      if (Array.isArray(turnOrder)) {
        for (const item of turnOrder) {
          if (typeof item === 'number' && item > maxTurn) maxTurn = item;
        }
      }
      const turnsCol = snapshot.timeline?.turns ?? snapshot.turns;
      if (turnsCol) {
        if (Array.isArray(turnsCol)) {
          for (const item of turnsCol) {
            const n = typeof item === 'number' ? item : typeof item?.turn === 'number' ? item.turn : -1;
            if (n > maxTurn) maxTurn = n;
          }
        } else if (typeof turnsCol.keys === 'function') {
          for (const k of turnsCol.keys()) {
            const n = typeof k === 'number' ? k : typeof k?.turn === 'number' ? k.turn : -1;
            if (n > maxTurn) maxTurn = n;
          }
        }
      }
      const nodeList = snapshot.nodes && typeof snapshot.nodes.values === 'function'
        ? Array.from(snapshot.nodes.values())
        : Array.isArray(snapshot.nodes)
          ? snapshot.nodes
          : [];
      if (maxTurn < 0) {
        for (const node of nodeList) {
          const n = resolveChatNodeTurn(node);
          if (typeof n === 'number' && n > maxTurn) maxTurn = n;
        }
      }
      if (maxTurn < 0) return '';

      let turnClosed = false;
      if (turnsCol && typeof turnsCol.get === 'function') {
        const loc = turnsCol.get(maxTurn);
        if (loc && typeof loc.status === 'string') turnClosed = loc.status === 'closed';
      } else if (Array.isArray(turnsCol)) {
        const loc = turnsCol.find((x: any) => x && typeof x === 'object' && x.turn === maxTurn);
        if (loc && typeof loc.status === 'string') turnClosed = loc.status === 'closed';
      }
      if (!turnClosed) {
        turnClosed = nodeList.some((node: any) => node?.kind === 'turn-tail' && resolveChatNodeTurn(node) === maxTurn);
      }
      if (!turnClosed) return '';

      const extracted = extractNumberedTurnChoices(nodeList, maxTurn);
      return `${maxTurn}|${JSON.stringify(extracted)}`;
    });

    const pipeIdx = chatStateKey ? chatStateKey.indexOf('|') : -1;
    const turnNumber = pipeIdx > 0 ? Number(chatStateKey.slice(0, pipeIdx)) : -1;
    const turnClosed = pipeIdx > 0 && Number.isFinite(turnNumber) && turnNumber >= 0;

    const [selectedId, setSelectedId] = React.useState<string | null>(null);
    const [customSelected, setCustomSelected] = React.useState(false);
    const [supplement, setSupplement] = React.useState('');
    const [submittedTurnKey, setSubmittedTurnKey] = React.useState('');
    const supplementInputRef = React.useRef<HTMLInputElement | null>(null);

    const turnInstanceKey = `${sessionId ?? ''}:${turnNumber}`;
    const prevTurnKeyRef = React.useRef(turnInstanceKey);
    if (prevTurnKeyRef.current !== turnInstanceKey) {
      prevTurnKeyRef.current = turnInstanceKey;
      if (selectedId !== null) setSelectedId(null);
      if (customSelected) setCustomSelected(false);
      if (supplement !== '') setSupplement('');
    }

    const canShowTurnChoices = Boolean(
      !credPrompt &&
      !publishGateProposal &&
      !approvalPrompt &&
      turnClosed &&
      !sessionRunning &&
      submittedTurnKey !== turnInstanceKey &&
      chatStateKey &&
      wfData?.trusted &&
      activeWorkflow &&
      activeWorkflow.stage !== 'COMPLETED'
    );

    React.useEffect(() => {
      setSessionHasActiveTurnChoices(sessionId, canShowTurnChoices);
      return () => setSessionHasActiveTurnChoices(sessionId, false);
    }, [sessionId, canShowTurnChoices]);

    const closeSvg = h('svg', { width: 13, height: 13, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.65, strokeLinecap: 'round', 'aria-hidden': 'true' },
      h('path', { d: 'M4.5 4.5l7 7M11.5 4.5l-7 7' }));

    // -------------------------------------------------------------------------
    // Priority 1 · In-Place Zero-Echo Dock Auth Card (Form / OTP / QR / Browser)
    // Enforces Single-Human-Interaction-Per-Step (never stacked with Publish Gate)
    // -------------------------------------------------------------------------
    if (credPrompt) {
      const schema = resolveCredentialPromptSchema(credPrompt);
      const registerFieldRef = (fieldKey: string, el: HTMLInputElement | null) => {
        const prev = credFieldRefs.current[fieldKey];
        if (el) {
          if (prev && prev !== el) {
            wipeInputEl(prev);
            credMountedInputsRef.current.delete(prev);
          }
          credFieldRefs.current[fieldKey] = el;
          credMountedInputsRef.current.add(el);
        } else {
          wipeInputEl(prev);
          if (prev) credMountedInputsRef.current.delete(prev);
          delete credFieldRefs.current[fieldKey];
        }
      };
      const updateFieldValue = (fieldKey: string, rawNext: unknown) => {
        const nextVal = typeof rawNext === 'string' ? rawNext : String(rawNext ?? '');
        setCredFieldValues(prev => (prev[fieldKey] === nextVal ? prev : { ...prev, [fieldKey]: nextVal }));
        if (credError) setCredError(null);
      };
      if (options?.renderDockAuthCard) {
        return options.renderDockAuthCard({
          prompt: credPrompt,
          schema,
          fieldValues: credFieldValues,
          revealed: credRevealed,
          busy: credBusy,
          error: credError,
          onFieldChange: updateFieldValue,
          onToggleReveal: () => setCredRevealed(v => !v),
          onSubmit: (overrideValues) => void submitInlineCred(overrideValues),
          onCancel: () => void cancelInlineCred(),
          onBrowserLogin: () => void invokeInlineBrowserLogin(),
          onRefreshQr: () => void refreshInlineQr(),
          registerFieldRef,
          browserBtnRef: credBrowserBtnRef,
          baseStyles: styles
        });
      }
      const {
        isCandidateCred,
        effectiveAuthMode,
        hasBrowserAction,
        credTargetTitle,
        conciseCredHeading,
        credHostChip,
        fields: resolvedFields
      } = schema;

      const hasSecretField = resolvedFields.some(f => f.kind === 'secret');
      const firstSecretIdx = resolvedFields.findIndex(f => f.kind === 'secret');
      const primaryInputIdx = firstSecretIdx >= 0 ? firstSecretIdx : Math.max(0, resolvedFields.length - 1);
      const canSubmitCred =
        resolvedFields.length > 0 &&
        resolvedFields.every(f => !f.required || (credFieldValues[f.key] ?? '').trim().length > 0) &&
        resolvedFields.some(f => (credFieldValues[f.key] ?? '').trim().length > 0);

      const lockSvg = h('svg', { width: 13, height: 13, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
        h('rect', { x: 3.25, y: 7.25, width: 9.5, height: 6.5, rx: 1.75 }),
        h('path', { d: 'M5.25 7.25V5.25a2.75 2.75 0 0 1 5.5 0v2' }));
      const browserSvg = h('svg', { width: 13.5, height: 13.5, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.45, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
        h('rect', { x: 1.75, y: 2.75, width: 12.5, height: 10.5, rx: 2 }),
        h('path', { d: 'M1.75 5.75h12.5M4.25 4.25h.01M6.25 4.25h.01' }));
      const eyeSvg = credRevealed
        ? h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
            h('path', { d: 'M2.25 2.25l11.5 11.5M6.7 6.7a1.85 1.85 0 0 0 2.6 2.6M4.1 4.3C2.8 5.2 1.9 6.5 1.5 8c.9 2.7 3.4 4.5 6.5 4.5 1.2 0 2.3-.3 3.3-.8M6.3 3.6c.5-.1 1.1-.1 1.7-.1 3.1 0 5.6 1.8 6.5 4.5-.3 1-.9 1.9-1.7 2.7' }))
        : h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
            h('path', { d: 'M1.5 8c.9-2.7 3.4-4.5 6.5-4.5S13.6 5.3 14.5 8c-.9 2.7-3.4 4.5-6.5 4.5S2.4 10.7 1.5 8Z' }),
            h('circle', { cx: 8, cy: 8, r: 2 }));

      const resolveFieldInputType = (f: NormalizedCredField): 'text' | 'password' | 'url' =>
        f.kind === 'secret' ? (credRevealed ? 'text' : 'password') : f.kind === 'url' ? 'url' : 'text';

      const handleFieldKeyDown = (idx: number, e: any) => {
        if (e.key === 'Enter' && !e.nativeEvent?.isComposing && e.keyCode !== 229) {
          e.preventDefault();
          if (canSubmitCred) {
            void submitInlineCred();
            return;
          }
          let nextTarget: NormalizedCredField | undefined;
          for (let step = 1; step < resolvedFields.length; step += 1) {
            const cand = resolvedFields[(idx + step) % resolvedFields.length];
            if (cand.required && !(credFieldValues[cand.key] ?? '').trim()) {
              nextTarget = cand;
              break;
            }
          }
          if (!nextTarget && idx + 1 < resolvedFields.length) {
            nextTarget = resolvedFields[idx + 1];
          }
          if (nextTarget) {
            credFieldRefs.current[nextTarget.key]?.focus({ preventScroll: true });
          }
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          void cancelInlineCred();
        }
      };

      const renderFieldInput = (f: NormalizedCredField, idx: number) => {
        const isPrimaryInput = idx === primaryInputIdx;
        return h('input', {
          key: f.key,
          ref: (el: HTMLInputElement | null) => registerFieldRef(f.key, el),
          type: resolveFieldInputType(f),
          autoComplete: 'off',
          spellCheck: false,
          value: credFieldValues[f.key] ?? '',
          'aria-label': f.label,
          'aria-required': f.required ? 'true' : undefined,
          placeholder: f.placeholder,
          'data-cred-field': f.key,
          'data-inline-cred-field': f.key,
          ...(isPrimaryInput ? { 'data-inline-cred-input': '' } : {}),
          ...(isPrimaryInput && isCandidateCred ? { 'data-probe-cred-input': '' } : {}),
          className: 'wn-cred-input',
          onInput: (e: any) => updateFieldValue(f.key, e?.currentTarget?.value ?? e?.target?.value ?? ''),
          onChange: (e: any) => updateFieldValue(f.key, e?.currentTarget?.value ?? e?.target?.value ?? ''),
          onKeyDown: (e: any) => handleFieldKeyDown(idx, e)
        });
      };

      const renderEyeToggle = () =>
        hasSecretField
          ? h('button', {
              type: 'button',
              className: 'wn-cred-eye',
              'aria-label': credRevealed ? tr('隐藏凭据', 'Hide credential') : tr('显示凭据', 'Show credential'),
              title: credRevealed ? tr('隐藏凭据', 'Hide credential') : tr('显示凭据', 'Show credential'),
              'data-inline-cred-toggle-visibility': '',
              onClick: () => setCredRevealed(v => !v)
            }, eyeSvg)
          : null;

      const renderSubmitButton = () =>
        h('button', {
          type: 'button',
          className: 'wn-dock-primary-btn wn-cred-submit',
          disabled: credBusy || !canSubmitCred,
          'data-inline-cred-submit': '',
          ...(isCandidateCred ? { 'data-probe-cred-submit': '' } : {}),
          onClick: () => void submitInlineCred()
        }, credBusy ? tr('提交中…', 'Submitting…') : tr('安全提交', 'Submit securely'));

      const browserActionLabel = tr('打开 [WorkNerve Agent] 浏览器登录', 'Open [WorkNerve Agent] browser login');
      const renderBrowserFallbackBtn = () =>
        h('button', {
          type: 'button',
          className: 'wn-cred-browser-fallback',
          disabled: credBusy,
          'data-inline-cred-browser-login': '',
          onClick: () => void invokeInlineBrowserLogin()
        }, browserSvg, h('span', null, browserActionLabel));

      const renderMicroNotice = () =>
        credError
          ? h('div', { className: 'wn-cred-micro is-error', role: 'alert', 'data-inline-cred-error': '' }, credError)
          : h('div', { className: 'wn-cred-micro', 'data-zero-echo-notice': '' },
              isCandidateCred
                ? tr('仅加密存留本机，不进入聊天记录或模型上下文', 'Encrypted locally on this machine — never enters chat history or model context')
                : tr('仅加密存留本机，绝不进入聊天记录或发送给模型', 'Encrypted locally on this machine — never enters chat history or model context'));

      const layoutMode =
        resolvedFields.length === 0
          ? 'browser'
          : resolvedFields.length === 1
            ? 'single'
            : resolvedFields.length === 2
              ? 'segmented'
              : 'grid';

      return h('section', {
        className: 'wn-native wn-input-dock wn-cred-dock',
        role: 'region',
        'aria-label': conciseCredHeading,
        'data-cred-auth-mode': effectiveAuthMode || 'token',
        'data-cred-layout': layoutMode,
        'data-cred-field-count': String(resolvedFields.length),
        'data-inline-cred-dialog': isCandidateCred
          ? (credPrompt.originHost || credPrompt.sourceInstanceId || 'candidate-probe')
          : (credPrompt.sourceInstanceId ?? ''),
        ...(isCandidateCred ? { 'data-candidate-probe-cred': credPrompt.originHost || 'true' } : {}),
        onKeyDown: (e: any) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            void cancelInlineCred();
          }
        }
      },
        h('style', null, styles),
        h('div', { className: 'wn-cred-head' },
          h('div', { className: 'wn-cred-title-row' },
            h('span', { className: 'wn-cred-lock' }, lockSvg),
            h('strong', { className: 'wn-cred-title' }, conciseCredHeading),
            credHostChip && credHostChip !== credTargetTitle &&
              h('span', { className: 'wn-cred-host', title: credHostChip }, credHostChip)),
          h('div', { className: 'wn-cred-head-actions' },
            hasBrowserAction && resolvedFields.length > 0 && resolvedFields.length <= 2 && renderBrowserFallbackBtn(),
            h('button', {
              type: 'button',
              className: 'wn-cred-cancel',
              'aria-label': msg('取消'),
              title: `${msg('取消')} (Esc)`,
              'data-inline-cred-cancel': '',
              onClick: () => void cancelInlineCred()
            }, closeSvg, h('span', null, msg('取消'))))),
        layoutMode === 'browser' &&
          h('div', { className: 'wn-cred-bar is-browser-only' },
            h('div', { className: 'wn-cred-browser-hint' },
              h('span', { className: 'wn-cred-browser-icon' }, browserSvg),
              h('span', { className: 'wn-cred-browser-text' },
                credPrompt.reason ||
                  tr('在受控浏览器窗口完成登录，本机仅安全提取只读会话', 'Sign in via the controlled browser window; only read-only session cookies stay locally'))),
            h('button', {
              ref: credBrowserBtnRef,
              type: 'button',
              className: 'wn-dock-primary-btn wn-cred-submit',
              disabled: credBusy,
              'data-inline-cred-browser-login': '',
              'data-inline-cred-submit': '',
              ...(isCandidateCred ? { 'data-probe-cred-submit': '' } : {}),
              onClick: () => void invokeInlineBrowserLogin()
            }, credBusy ? tr('启动中…', 'Opening…') : browserActionLabel)),
        layoutMode === 'single' &&
          h('div', { className: 'wn-cred-bar' },
            renderFieldInput(resolvedFields[0], 0),
            renderEyeToggle(),
            renderSubmitButton()),
        layoutMode === 'segmented' &&
          h('div', { className: 'wn-cred-bar is-segmented' },
            h('div', {
              className: 'wn-cred-seg is-left',
              onClick: (e: any) => {
                if (e.target === e.currentTarget || e.target?.classList?.contains('wn-cred-seg-label')) {
                  credFieldRefs.current[resolvedFields[0].key]?.focus({ preventScroll: true });
                }
              }
            },
              h('span', { className: 'wn-cred-seg-label', title: resolvedFields[0].label }, resolvedFields[0].label),
              renderFieldInput(resolvedFields[0], 0)),
            h('span', { className: 'wn-cred-seg-divider', 'aria-hidden': 'true' }),
            h('div', {
              className: 'wn-cred-seg is-right',
              onClick: (e: any) => {
                if (e.target === e.currentTarget || e.target?.classList?.contains('wn-cred-seg-label')) {
                  credFieldRefs.current[resolvedFields[1].key]?.focus({ preventScroll: true });
                }
              }
            },
              h('span', { className: 'wn-cred-seg-label', title: resolvedFields[1].label }, resolvedFields[1].label),
              renderFieldInput(resolvedFields[1], 1),
              renderEyeToggle(),
              renderSubmitButton())),
        layoutMode === 'grid' &&
          h('div', { className: 'wn-cred-grid' },
            resolvedFields.map((f, idx) =>
              h('div', {
                key: f.key,
                className: 'wn-cred-grid-cell',
                onClick: (e: any) => {
                  if (e.target === e.currentTarget || e.target?.classList?.contains('wn-cred-seg-label')) {
                    credFieldRefs.current[f.key]?.focus({ preventScroll: true });
                  }
                }
              },
                h('span', { className: 'wn-cred-seg-label', title: f.label }, f.label),
                renderFieldInput(f, idx),
                idx === primaryInputIdx && renderEyeToggle()))),
        layoutMode === 'grid'
          ? h('div', { className: 'wn-cred-grid-foot' },
              renderMicroNotice(),
              h('div', { className: 'wn-cred-foot-actions' },
                hasBrowserAction && renderBrowserFallbackBtn(),
                renderSubmitButton()))
          : renderMicroNotice());
    }

    // -------------------------------------------------------------------------
    // Priority 2 · 2-Second 4-Chunk Controlled Publish Gate UI (never stacked with Auth)
    // -------------------------------------------------------------------------
    if (publishGateProposal && options?.renderDockPublishGateCard) {
      return options.renderDockPublishGateCard({
        proposal: publishGateProposal,
        busy: publishGateBusy,
        error: publishGateError,
        onConfirm: () => void submitPublishGate(true),
        onCancel: () => void submitPublishGate(false),
        baseStyles: styles
      });
    }

    // -------------------------------------------------------------------------
    // Priority 3 · Inline Docked Human Approval Strip (Hardened: Read-Only Owner, Zero Bare-Enter)
    // -------------------------------------------------------------------------
    if (approvalPrompt) {
      const valReport = approvalPrompt.validationReport;
      const valPassed = valReport?.passed !== false;
      const cleanDigest = String(approvalPrompt.digest ?? '').replace(/^sha-?256:\s*/i, '').trim();
      const shortDigest = cleanDigest.length > 12 ? `${cleanDigest.slice(0, 10)}…` : cleanDigest;
      const statParts: string[] = [];
      if (typeof approvalPrompt.topologyCount === 'number') {
        statParts.push(tr(`${approvalPrompt.topologyCount} 源`, `${approvalPrompt.topologyCount} src`));
      }
      if (typeof approvalPrompt.standardsCount === 'number') {
        statParts.push(tr(`${approvalPrompt.standardsCount} 规范`, `${approvalPrompt.standardsCount} std`));
      }
      if (typeof approvalPrompt.customModulesCount === 'number' && approvalPrompt.customModulesCount > 0) {
        statParts.push(tr(`${approvalPrompt.customModulesCount} 模块`, `${approvalPrompt.customModulesCount} mod`));
      }
      const meaningfulLimitations = Array.isArray(approvalPrompt.limitations)
        ? approvalPrompt.limitations.filter(
            lim => typeof lim === 'string' && lim.trim().length > 0 && !/^No explicit Holdout cases supplied/i.test(lim.trim())
          )
        : [];
      const ownerDisplay = (approvalPrompt.subject || '').trim() || localOwnerSubject || tr('当前本机成员', 'Current local owner');
      const shieldSvg = h('svg', { width: 13.5, height: 13.5, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
        h('path', { d: 'M8 1.75L13.25 3.7v4.15c0 3.25-2.18 5.52-5.25 6.4-3.07-.88-5.25-3.15-5.25-6.4V3.7L8 1.75Z' }),
        h('polyline', { points: '5.65 8.1 7.25 9.7 10.45 6.5' }));

      return h('section', {
        className: 'wn-native wn-input-dock wn-approval-dock',
        role: 'region',
        'aria-label': msg('审批企业 Adapter 制品包'),
        'data-inline-approval-dialog': approvalPrompt.approvalId,
        onKeyDown: (e: any) => {
          if (e.key === 'Escape' && !approvalBusy) {
            e.preventDefault();
            e.stopPropagation();
            void submitInlineApproval(false);
          } else if (e.key === 'Enter') {
            const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
            const targetEl = e.target as HTMLElement | null;
            const isExplicitAccept =
              Boolean(approvalAcceptBtnRef.current) &&
              targetEl === approvalAcceptBtnRef.current &&
              (activeEl === null || activeEl === approvalAcceptBtnRef.current);
            const isOtherButton =
              targetEl === approvalRejectBtnRef.current ||
              targetEl === approvalCloseBtnRef.current ||
              targetEl === approvalShaBtnRef.current;
            if (!isExplicitAccept && !isOtherButton) {
              e.preventDefault();
              e.stopPropagation();
            }
          }
        }
      },
        h('style', null, styles),
        h('div', { className: 'wn-approval-head' },
          h('div', { className: 'wn-approval-meta' },
            h('span', { className: 'wn-approval-icon' }, shieldSvg),
            h('strong', { className: 'wn-approval-title' }, tr('待人工审批', 'Awaiting approval')),
            h('span', { className: 'wn-approval-pkg' }, `${approvalPrompt.packageId}@${approvalPrompt.packageVersion}`),
            statParts.length > 0 && h('span', { className: 'wn-approval-stats' }, statParts.join(' · ')),
            h('span', {
              className: 'wn-approval-val' + (valPassed ? '' : ' is-fail'),
              'data-inline-approval-validation': valPassed ? 'pass' : 'fail',
              title: valReport?.summary || undefined
            }, valPassed ? tr('✓ 验证通过', '✓ Verified') : tr('✕ 验证未通过', '✕ Validation failed')),
            cleanDigest && h('button', {
              ref: approvalShaBtnRef,
              type: 'button',
              className: 'wn-approval-sha',
              title: `SHA-256: ${cleanDigest}`,
              'aria-expanded': shaExpanded,
              onClick: () => setShaExpanded(v => !v)
            }, shaExpanded ? `SHA-256: ${cleanDigest}` : `SHA-256 · ${shortDigest}`)),
          h('button', {
            ref: approvalCloseBtnRef,
            type: 'button',
            className: 'wn-approval-close',
            'aria-label': msg('关闭'),
            title: msg('关闭'),
            disabled: approvalBusy,
            'data-inline-approval-close': '',
            onClick: () => void submitInlineApproval(false)
          }, closeSvg)),
        meaningfulLimitations.length > 0 &&
          h('div', { className: 'wn-approval-limits' },
            `${tr('限制说明', 'Limitations')}: ${meaningfulLimitations.join(' · ')}`),
        h('div', { className: 'wn-approval-actions' },
          h('span', {
            className: 'wn-approval-owner-chip',
            'data-inline-approval-owner': ownerDisplay
          }, tr(`确认人：${ownerDisplay}（本机已认证）`, `Confirmed by: ${ownerDisplay} (local verified)`)),
          h('div', { className: 'wn-approval-btns' },
            h('button', {
              ref: approvalRejectBtnRef,
              type: 'button',
              className: 'wn-dock-ghost-btn',
              disabled: approvalBusy,
              'data-inline-approval-reject': '',
              onClick: () => void submitInlineApproval(false)
            }, msg('拒绝')),
            h('button', {
              ref: approvalAcceptBtnRef,
              type: 'button',
              className: 'wn-dock-primary-btn',
              disabled: approvalBusy,
              'data-inline-approval-accept': '',
              onKeyDown: (e: any) => {
                if (e.key === 'Enter' && typeof document !== 'undefined' && document.activeElement !== approvalAcceptBtnRef.current) {
                  e.preventDefault();
                  e.stopPropagation();
                }
              },
              onClick: () => void submitInlineApproval(true)
            }, approvalBusy ? msg('处理中…') : tr('批准并安装', 'Approve & install')))));
    }

    // -------------------------------------------------------------------------
    // Priority 3 · Ultra-Clean `/grill-me` Docked Choice & Supplement Panel
    // -------------------------------------------------------------------------
    if (!canShowTurnChoices || !activeWorkflow) {
      return null;
    }

    const extracted = JSON.parse(chatStateKey.slice(pipeIdx + 1)) as readonly ExtractedTurnChoice[];
    type FollowupChipRenderItem = Readonly<{
      id: string;
      num: string;
      label: string;
      cleanLabel: string;
      displayTitle: string;
      description?: string;
      title: string;
      primary: boolean;
      recommended: boolean;
      kind: 'open-map' | 'prompt';
      prompt?: string;
      mode?: WorkshopPromptDispatchMode;
    }>;

    const stripNumberPrefix = (s: string): string =>
      s.replace(/^\s*\d+[.、)）]\s*/, '').trim() || s;

    const renderItems: readonly FollowupChipRenderItem[] = extracted.length >= 2 && extracted.length <= 8
      ? extracted.map((c, idx) => {
          const clean = c.cleanLabel || c.label;
          return {
            id: c.id,
            num: c.num || String(idx + 1),
            label: c.label,
            cleanLabel: clean,
            displayTitle: stripNumberPrefix(clean),
            ...(c.description ? { description: c.description } : {}),
            title: c.title,
            primary: c.primary,
            recommended: c.recommended,
            kind: 'prompt' as const,
            prompt: c.prompt,
            mode: c.mode
          };
        })
      : buildWorkshopStarterChips(activeWorkflow).slice(0, 3).map((c, idx) => {
          const fullLabel = stripEmojisAndCollapse(c.label);
          return {
            id: c.id,
            num: String(idx + 1),
            label: truncateChipLabel(fullLabel, 28),
            cleanLabel: fullLabel,
            displayTitle: stripNumberPrefix(fullLabel),
            title: fullLabel,
            primary: c.primary,
            recommended: c.primary,
            kind: c.kind,
            ...(c.prompt ? { prompt: c.prompt, mode: inferWorkshopPromptMode(c.prompt) } : {})
          };
        });

    if (renderItems.length === 0) return null;

    const selectedOption = renderItems.find(item => item.id === selectedId) ?? null;
    const trimmedSupplement = supplement.trim();
    const isSupplementOpen = Boolean(selectedOption) || customSelected || trimmedSupplement.length > 0;
    const canSubmit = Boolean(selectedOption) || trimmedSupplement.length > 0;

    const formatFollowupReply = (opt: FollowupChipRenderItem | null, extraText: string): string => {
      const optLabel = (opt?.cleanLabel || opt?.label || '').trim();
      const baseNoColon = optLabel.replace(/[：:]\s*$/, '').trim();
      if (opt && extraText) {
        if (opt.mode === 'fill') {
          return `${baseNoColon || optLabel}：${extraText}`;
        }
        return `${optLabel}\n补充说明：${extraText}`;
      }
      if (opt) {
        const rawPrompt = (opt.prompt || '').trim();
        if (opt.mode === 'fill' && /[：:]\s*$/.test(rawPrompt)) {
          return baseNoColon || optLabel;
        }
        return rawPrompt || optLabel;
      }
      return extraText;
    };

    const submitReply = (overrideOption?: FollowupChipRenderItem | null) => {
      const targetOpt = overrideOption !== undefined ? overrideOption : selectedOption;
      if (targetOpt?.kind === 'open-map') {
        setSubmittedTurnKey(turnInstanceKey);
        ctx.layout.selectPanel('worknerve');
        return;
      }
      const finalText = formatFollowupReply(targetOpt, trimmedSupplement);
      if (!finalText) return;
      const sent = dispatchWorkshopPrompt(finalText, {
        mode: 'send',
        workspaceId: wfWorkspaceId
      });
      if (sent) {
        setSubmittedTurnKey(turnInstanceKey);
        setSelectedId(null);
        setCustomSelected(false);
        setSupplement('');
      }
    };

    const checkSvg = h('svg', {
      width: 13.5, height: 13.5, viewBox: '0 0 16 16', fill: 'none',
      stroke: 'currentColor', strokeWidth: 1.85, strokeLinecap: 'round', strokeLinejoin: 'round',
      'aria-hidden': 'true'
    }, h('polyline', { points: '3.25 8.25 6.5 11.25 12.75 4.75' }));

    const supplementPlaceholder = customSelected
      ? tr('输入自定义回复，按 Enter 发送…', 'Type custom reply, press Enter to send…')
      : selectedOption?.mode === 'fill'
        ? tr('输入平台地址或补充信息，按 Enter 发送…', 'Enter platform URL or details, press Enter to send…')
        : tr('补充说明（可选，按 Enter 或再次点击该项直接发送）…', 'Optional supplement (press Enter or click option again to send)…');

    return h('section', {
      className: 'wn-native wn-input-dock wn-turn-followups',
      role: 'group',
      'aria-label': msg('下一步操作'),
      'data-workshop-turn-followups': activeWorkflow.stage,
      'data-workshop-followup-turn': String(turnNumber)
    },
      h('style', null, styles),
      h('div', { className: 'wn-grill-options' },
        renderItems.map(item => {
          const isSelected = selectedOption?.id === item.id;
          return h('button', {
            key: item.id,
            type: 'button',
            className: 'wn-followup-chip' + (item.primary ? ' wn-followup-chip-primary' : '') + (isSelected ? ' is-selected' : ''),
            title: item.title,
            'aria-pressed': isSelected,
            'data-workshop-followup-chip': item.id,
            'data-workshop-followup-mode': item.kind === 'open-map' ? 'open-map' : (item.mode ?? 'send'),
            ...(item.primary ? { 'data-workshop-primary-chip': '' } : {}),
            onClick: () => {
              if (item.kind === 'open-map') {
                ctx.layout.selectPanel('worknerve');
                return;
              }
              if (selectedId === item.id) {
                if (trimmedSupplement.length === 0) {
                  submitReply(item);
                } else {
                  setSelectedId(null);
                }
                return;
              }
              setSelectedId(item.id);
              setCustomSelected(false);
              if (item.mode === 'fill') {
                setTimeout(() => { supplementInputRef.current?.focus({ preventScroll: true }); }, 0);
              }
            }
          },
            h('span', { className: 'wn-grill-index', 'aria-hidden': 'true' }, item.num),
            h('span', { className: 'wn-grill-opt-body' },
              h('span', { className: 'wn-grill-opt-label' }, item.displayTitle),
              item.recommended && h('span', { className: 'wn-grill-rec' }, tr('推荐', 'Recommended')),
              item.description && h('span', { className: 'wn-grill-opt-desc' }, item.description)),
            h('span', { className: 'wn-grill-check', 'aria-hidden': 'true' }, checkSvg));
        }),
        h('button', {
          type: 'button',
          className: 'wn-grill-custom-row' + (customSelected ? ' is-selected' : ''),
          'aria-pressed': customSelected,
          title: tr('输入其他自定义回复', 'Enter custom reply'),
          'data-workshop-followup-custom': '',
          onClick: () => {
            if (customSelected) {
              setCustomSelected(false);
            } else {
              setSelectedId(null);
              setCustomSelected(true);
              setTimeout(() => { supplementInputRef.current?.focus({ preventScroll: true }); }, 0);
            }
          }
        },
          h('span', { className: 'wn-grill-index is-custom', 'aria-hidden': 'true' }, '…'),
          h('span', { className: 'wn-grill-custom-label' }, tr('其他 / 自定义回复…', 'Other / custom reply…')),
          h('span', { className: 'wn-grill-check', 'aria-hidden': 'true' }, checkSvg))),
      h('div', {
        className: 'wn-grill-supplement-collapse' + (isSupplementOpen ? ' is-open' : ''),
        'aria-hidden': !isSupplementOpen
      },
        h('div', { className: 'wn-grill-supplement-bar' },
          h('input', {
            ref: supplementInputRef,
            type: 'text',
            tabIndex: isSupplementOpen ? 0 : -1,
            className: 'wn-grill-input',
            value: supplement,
            placeholder: supplementPlaceholder,
            'aria-label': tr('补充说明', 'Additional notes'),
            'data-workshop-followup-input': '',
            onChange: (e: any) => setSupplement(e.target.value),
            onKeyDown: (e: any) => {
              if (e.key === 'Enter' && !e.nativeEvent?.isComposing && e.keyCode !== 229) {
                e.preventDefault();
                if (canSubmit) submitReply();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setSelectedId(null);
                setCustomSelected(false);
                setSupplement('');
                supplementInputRef.current?.blur();
              }
            }
          }),
          h('button', {
            type: 'button',
            tabIndex: isSupplementOpen ? 0 : -1,
            className: 'wn-dock-primary-btn wn-grill-submit',
            disabled: !canSubmit,
            'data-workshop-followup-submit': '',
            onClick: () => { if (canSubmit) submitReply(); }
          }, tr('发送', 'Send')))));
  }

  ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
    name: 'conversation.input.dock',
    id: 'worknerve-input-dock',
    order: 15
  }, WorkNerveInputDock));

  ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
    name: 'conversation.input.left',
    id: 'worknerve-workshop-draft-starter',
    inject: (owner: any) => (
      typeof owner === 'string'
        ? { sessionId: owner }
        : owner && typeof owner === 'object'
          ? {
              ...(typeof owner.sessionId === 'string' ? { sessionId: owner.sessionId } : {}),
              ...(typeof owner.workspaceId === 'string' ? { workspaceId: owner.workspaceId } : {})
            }
          : {}
    )
  }, DraftWorkshopStarter));

  ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
    name: 'conversation.session.header.actions', id: 'worknerve-links', inject: (sessionId: string) => ({ sessionId })
  }, Header));

  // Mount mutually exclusive right-sidebar sections in DSH's context panel.
  // DSH automatically hides a section + its title whenever its component returns `null`.
  ctx.slots.inject('conversation.session.panel.section', () => ctx.slots.register({
    name: 'conversation.session.panel.section',
    id: 'worknerve-workshop-guide',
    label: () => msg('数据源接入引导'),
    order: 48,
    inject: (owner: any) => ({ sessionId: typeof owner === 'string' ? owner : owner?.sessionId })
  }, WorkshopGuideSection));

  function listDshSessions(): readonly NativeSessionSummary[] {
    try {
      const sSnap = sessions?.getSnapshot?.();
      const wsSnap = spaces?.getSnapshot?.();
      const byId = sSnap?.byId ?? {};
      const archived = new Set<string>(Array.isArray(wsSnap?.archivedSessionIds) ? wsSnap.archivedSessionIds : []);
      const wsItems: any[] = wsSnap && (wsSnap.phase === undefined || wsSnap.phase === 'ready') && Array.isArray(wsSnap.items) ? wsSnap.items : [];
      const out: NativeSessionSummary[] = [];
      for (const raw of Object.values(byId) as any[]) {
        if (!raw || typeof raw.id !== 'string' || archived.has(raw.id) || raw.blank === true) continue;
        const ws = wsItems.find(w => Array.isArray(w?.sessionIds) && w.sessionIds.includes(raw.id));
        const title = String(raw.title || raw.projectionValues?.sessionListMetadata?.title || short(raw.id));
        out.push({
          sessionId: raw.id,
          title,
          ...(ws?.workspaceId ? { workspaceId: String(ws.workspaceId) } : {}),
          ...(ws?.title ? { workspaceTitle: String(ws.title) } : {}),
          ...(typeof raw.running === 'boolean' ? { running: raw.running } : {}),
          ...(typeof raw.status === 'string' ? { status: raw.status } : {})
        });
      }
      return out;
    } catch { return []; }
  }

  function openSession(sessionId: string): void {
    if (!sessionId) return;
    exit();
    ctx.uiWorkspace?.openSession?.(sessionId);
  }

  function navigateToBusinessTarget(target: BusinessTarget, from?: string): void {
    locate = { ...plain(target), from: from ?? current() };
    ctx.layout.selectPanel('worknerve');
  }

  function resolveSessionWorkspaceId(sessionId: string): string | undefined {
    return resolveSessionWorkspace(sessionId).workspaceId;
  }

  function useHasActiveWorkflow(sessionId?: string): boolean {
    return Boolean(useWorkshopWorkflow(sessionId).workflow);
  }

  return {
    exit, Inspector, openWorkshopPanel, openWorkshopWorkspace, startWorkshopChat, startSession, syncSnapshot,
    listWorkspaces: listDshWorkspaces,
    listSessions: listDshSessions,
    subscribeSessions: subscribe,
    openSession,
    navigateToBusinessTarget,
    resolveSessionWorkspaceId,
    useHasActiveWorkflow,
    destination() {
      const pending = locate;
      locate = undefined;
      if (pending?.from === current()) return pending;
    }
  };
}

const dshNativeSurfaceStyles = `
.wn-native { --wn-dsh-font:var(--dsw-font-family,-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei","Helvetica Neue",Helvetica,Arial,sans-serif); --wn-dsh-mono:var(--dsh-font-family-code,var(--dsh-font-family-code-default,"SF Mono","JetBrains Mono","Fira Code",Consolas,monospace)); --wn-dsh-surface:#ffffff; --wn-dsh-subtle:#f7f8fa; --wn-dsh-input-bg:#f8f9fb; --wn-dsh-pill-bg:rgba(15,17,21,.05); --wn-dsh-hover:var(--dsw-alias-interactive-bg-hover,rgba(15,17,21,.045)); --wn-dsh-border:rgba(15,17,21,.095); --wn-dsh-border-strong:rgba(15,17,21,.14); --wn-dsh-divider:rgba(15,17,21,.065); --wn-dsh-fg:var(--dsw-alias-label-primary,#0f1115); --wn-dsh-body:var(--dsw-alias-label-secondary,#343942); --wn-dsh-muted:var(--dsw-alias-label-tertiary,#68707c); --wn-dsh-faint:var(--dsw-alias-label-caption,#8a929e); --wn-dsh-accent:var(--dsw-alias-button-info-fill,#2557d6); --wn-dsh-accent-hover:var(--dsw-alias-button-info-hover,#1d49be); --wn-dsh-accent-ink:var(--dsw-alias-state-business-primary,#2557d6); --wn-dsh-on-accent:var(--dsw-alias-label-on-color,#ffffff); --wn-dsh-accent-soft:rgba(37,87,214,.065); --wn-dsh-accent-border:rgba(37,87,214,.24); --wn-dsh-focus-ring:rgba(37,87,214,.18); --wn-dsh-disabled-bg:rgba(15,17,21,.065); --wn-dsh-disabled-fg:rgba(15,17,21,.34); --wn-dsh-dock-shadow:0 1px 2px rgba(15,17,21,.03),0 4px 12px rgba(15,17,21,.035); --wn-dsh-ok:#157a4c; --wn-dsh-ok-soft:rgba(21,122,76,.08); --wn-dsh-ok-border:rgba(21,122,76,.22); --wn-dsh-warn:#b45309; --wn-dsh-warn-soft:rgba(180,83,9,.09); --wn-dsh-warn-border:rgba(180,83,9,.28); --wn-dsh-err:#c82829; --wn-dsh-err-soft:rgba(200,40,41,.07); --wn-dsh-err-border:rgba(200,40,41,.24) }
body[data-ds-dark-theme] .wn-native,[data-theme="dark"] .wn-native,.dark .wn-native { --wn-dsh-surface:#202125; --wn-dsh-subtle:#191a1e; --wn-dsh-input-bg:#17181c; --wn-dsh-pill-bg:rgba(255,255,255,.075); --wn-dsh-hover:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.055)); --wn-dsh-border:rgba(255,255,255,.11); --wn-dsh-border-strong:rgba(255,255,255,.155); --wn-dsh-divider:rgba(255,255,255,.075); --wn-dsh-fg:var(--dsw-alias-label-primary,#f3f5f8); --wn-dsh-body:var(--dsw-alias-label-secondary,#c8cfd8); --wn-dsh-muted:var(--dsw-alias-label-tertiary,#949ca8); --wn-dsh-faint:var(--dsw-alias-label-caption,#78808c); --wn-dsh-accent:#3867f4; --wn-dsh-accent-hover:#4b78ff; --wn-dsh-accent-ink:var(--dsw-alias-state-business-primary,#7aaaff); --wn-dsh-on-accent:#ffffff; --wn-dsh-accent-soft:rgba(122,170,255,.10); --wn-dsh-accent-border:rgba(122,170,255,.28); --wn-dsh-focus-ring:rgba(122,170,255,.22); --wn-dsh-disabled-bg:rgba(255,255,255,.08); --wn-dsh-disabled-fg:rgba(255,255,255,.36); --wn-dsh-dock-shadow:0 2px 10px rgba(0,0,0,.22); --wn-dsh-ok:#4fd288; --wn-dsh-ok-soft:rgba(79,210,136,.10); --wn-dsh-ok-border:rgba(79,210,136,.26); --wn-dsh-warn:#f0a868; --wn-dsh-warn-soft:rgba(240,168,104,.11); --wn-dsh-warn-border:rgba(240,168,104,.30); --wn-dsh-err:#ff7b7b; --wn-dsh-err-soft:rgba(255,123,123,.10); --wn-dsh-err-border:rgba(255,123,123,.28) }
@media (prefers-color-scheme:dark) {
  :root:not([data-theme="light"]):not([style*="color-scheme: light"]) .wn-native { --wn-dsh-surface:#202125; --wn-dsh-subtle:#191a1e; --wn-dsh-input-bg:#17181c; --wn-dsh-pill-bg:rgba(255,255,255,.075); --wn-dsh-hover:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.055)); --wn-dsh-border:rgba(255,255,255,.11); --wn-dsh-border-strong:rgba(255,255,255,.155); --wn-dsh-divider:rgba(255,255,255,.075); --wn-dsh-fg:var(--dsw-alias-label-primary,#f3f5f8); --wn-dsh-body:var(--dsw-alias-label-secondary,#c8cfd8); --wn-dsh-muted:var(--dsw-alias-label-tertiary,#949ca8); --wn-dsh-faint:var(--dsw-alias-label-caption,#78808c); --wn-dsh-accent:#3867f4; --wn-dsh-accent-hover:#4b78ff; --wn-dsh-accent-ink:var(--dsw-alias-state-business-primary,#7aaaff); --wn-dsh-on-accent:#ffffff; --wn-dsh-accent-soft:rgba(122,170,255,.10); --wn-dsh-accent-border:rgba(122,170,255,.28); --wn-dsh-focus-ring:rgba(122,170,255,.22); --wn-dsh-disabled-bg:rgba(255,255,255,.08); --wn-dsh-disabled-fg:rgba(255,255,255,.36); --wn-dsh-dock-shadow:0 2px 10px rgba(0,0,0,.22); --wn-dsh-ok:#4fd288; --wn-dsh-ok-soft:rgba(79,210,136,.10); --wn-dsh-ok-border:rgba(79,210,136,.26); --wn-dsh-warn:#f0a868; --wn-dsh-warn-soft:rgba(240,168,104,.11); --wn-dsh-warn-border:rgba(240,168,104,.30); --wn-dsh-err:#ff7b7b; --wn-dsh-err-soft:rgba(255,123,123,.10); --wn-dsh-err-border:rgba(255,123,123,.28) }
}
@keyframes wn-dsh-dock-in { from { opacity:0; transform:translateY(3px) } to { opacity:1; transform:translateY(0) } }
.wn-native.wn-input-dock { box-sizing:border-box; display:flex; flex-direction:column; align-items:stretch; gap:0; flex:none; width:calc(100% - 2 * var(--dsh-composer-side-clearance,16px)); max-width:var(--dsh-composer-card-max-width,912px); min-width:0; margin:0 auto; padding:0; overflow:hidden; border-radius:14px; border:1px solid var(--wn-dsh-border); background:var(--wn-dsh-surface); color:var(--wn-dsh-fg); box-shadow:var(--wn-dsh-dock-shadow); font-family:var(--wn-dsh-font); font-size:13px; line-height:1.42; animation:wn-dsh-dock-in 130ms cubic-bezier(.2,.8,.2,1) both }
.wn-native button.wn-dock-primary-btn { flex:none; height:28px; padding:0 12px; box-sizing:border-box; display:inline-flex; align-items:center; justify-content:center; border-radius:7px; border:0; background:var(--wn-dsh-accent); color:var(--wn-dsh-on-accent); font-family:var(--wn-dsh-font); font-size:12px; font-weight:560; line-height:1; white-space:nowrap; text-align:center; transition:background-color 110ms ease,color 110ms ease,opacity 110ms ease }
.wn-native button.wn-dock-primary-btn:hover:not(:disabled) { background:var(--wn-dsh-accent-hover); color:var(--wn-dsh-on-accent) }
.wn-native button.wn-dock-primary-btn:disabled { background:var(--wn-dsh-disabled-bg); color:var(--wn-dsh-disabled-fg); cursor:default }
.wn-native button.wn-dock-ghost-btn { flex:none; height:30px; padding:0 11px; box-sizing:border-box; display:inline-flex; align-items:center; justify-content:center; border-radius:7.5px; border:1px solid var(--wn-dsh-border); background:transparent; color:var(--wn-dsh-body); font-family:var(--wn-dsh-font); font-size:12px; font-weight:500; line-height:1; white-space:nowrap; transition:background-color 110ms ease,border-color 110ms ease,color 110ms ease }
.wn-native button.wn-dock-ghost-btn:hover:not(:disabled) { background:var(--wn-dsh-hover); border-color:var(--wn-dsh-border-strong); color:var(--wn-dsh-fg) }
.wn-native button.wn-dock-ghost-btn:disabled { opacity:.45; cursor:default }
.wn-native :is(button.wn-dock-primary-btn,button.wn-dock-ghost-btn,button.wn-cred-cancel,button.wn-cred-browser-fallback,button.wn-cred-eye,button.wn-approval-close,button.wn-approval-sha,button.wn-followup-chip,button.wn-grill-custom-row):focus-visible { outline:none; box-shadow:0 0 0 2px var(--wn-dsh-focus-ring) }

/* Priority 1 · Schema-Driven Inline Credential Dock (1-field, 2-field segmented, 3+ grid, & browser action) */
.wn-native.wn-cred-dock { container-type:inline-size; padding:6px 10px 6px 12px; gap:4px }
.wn-native .wn-cred-head { display:flex; align-items:center; justify-content:space-between; gap:8px; min-height:20px; min-width:0 }
.wn-native .wn-cred-title-row { display:flex; align-items:center; gap:6px; min-width:0; flex:1 1 auto; overflow:hidden }
.wn-native .wn-cred-head-actions { display:inline-flex; align-items:center; gap:4px; flex:none }
.wn-native .wn-cred-lock { flex:none; display:inline-flex; align-items:center; color:var(--wn-dsh-muted) }
.wn-native .wn-cred-title { font-size:12.5px; font-weight:600; line-height:18px; color:var(--wn-dsh-fg); white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
.wn-native .wn-cred-host { flex:0 1 auto; min-width:0; font-family:var(--wn-dsh-mono); font-size:11.5px; line-height:18px; color:var(--wn-dsh-muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
.wn-native button.wn-cred-browser-fallback { flex:none; height:22px; padding:0 7px; border-radius:6px; border:1px solid var(--wn-dsh-border); background:var(--wn-dsh-subtle); color:var(--wn-dsh-body); display:inline-flex; align-items:center; gap:4px; font-size:11px; font-weight:500; line-height:1; white-space:nowrap; transition:background-color 110ms ease,border-color 110ms ease,color 110ms ease }
.wn-native button.wn-cred-browser-fallback:hover:not(:disabled) { background:var(--wn-dsh-hover); border-color:var(--wn-dsh-border-strong); color:var(--wn-dsh-fg) }
.wn-native button.wn-cred-browser-fallback:disabled { opacity:.45; cursor:default }
.wn-native button.wn-cred-cancel { flex:none; height:22px; padding:0 6px; border-radius:6px; border:0; background:transparent; color:var(--wn-dsh-muted); display:inline-flex; align-items:center; gap:3px; font-size:11.5px; font-weight:450; line-height:1 }
.wn-native button.wn-cred-cancel:hover { background:var(--wn-dsh-hover); color:var(--wn-dsh-fg) }
.wn-native .wn-cred-bar { box-sizing:border-box; height:38px; display:flex; align-items:center; gap:4px; padding:0 4px 0 11px; border-radius:10px; border:1px solid var(--wn-dsh-border-strong); background:var(--wn-dsh-input-bg); transition:border-color 120ms ease,box-shadow 120ms ease,background-color 120ms ease }
.wn-native .wn-cred-bar:focus-within { border-color:var(--wn-dsh-accent-ink); background:var(--wn-dsh-surface); box-shadow:0 0 0 2px var(--wn-dsh-focus-ring) }
.wn-native .wn-cred-bar.is-segmented { height:39px; padding:0 4px 0 0; gap:0 }
.wn-native .wn-cred-seg { box-sizing:border-box; height:37px; display:flex; align-items:center; min-width:0; cursor:text }
.wn-native .wn-cred-seg.is-left { flex:0 0 38%; max-width:300px; min-width:136px; gap:7px; padding:0 10px 0 11px }
.wn-native .wn-cred-seg.is-right { flex:1 1 0%; gap:4px; padding:0 0 0 11px }
.wn-native .wn-cred-seg-label { flex:none; max-width:88px; font-size:11.5px; font-weight:520; line-height:1; color:var(--wn-dsh-muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; user-select:none; cursor:text }
.wn-native .wn-cred-seg.is-right .wn-cred-seg-label { margin-right:3px }
.wn-native .wn-cred-seg-divider { flex:none; width:1px; height:20px; background:var(--wn-dsh-border-strong); transition:background-color 120ms ease }
.wn-native .wn-cred-bar:focus-within .wn-cred-seg-divider { background:var(--wn-dsh-border-strong) }
.wn-native .wn-cred-bar.is-browser-only { justify-content:space-between; gap:8px; background:var(--wn-dsh-subtle); border-color:var(--wn-dsh-border) }
.wn-native .wn-cred-browser-hint { display:flex; align-items:center; gap:6px; flex:1 1 auto; min-width:0; color:var(--wn-dsh-body); font-size:12px }
.wn-native .wn-cred-browser-icon { flex:none; display:inline-flex; align-items:center; color:var(--wn-dsh-accent-ink) }
.wn-native .wn-cred-browser-text { min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
.wn-native .wn-cred-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:6px; min-width:0; padding:1px 0 }
.wn-native .wn-cred-grid-cell { box-sizing:border-box; height:36px; display:flex; align-items:center; gap:6px; padding:0 6px 0 10px; border-radius:9px; border:1px solid var(--wn-dsh-border-strong); background:var(--wn-dsh-input-bg); min-width:0; cursor:text; transition:border-color 120ms ease,box-shadow 120ms ease,background-color 120ms ease }
.wn-native .wn-cred-grid-cell:focus-within { border-color:var(--wn-dsh-accent-ink); background:var(--wn-dsh-surface); box-shadow:0 0 0 2px var(--wn-dsh-focus-ring) }
.wn-native .wn-cred-grid-cell .wn-cred-seg-label { max-width:72px }
.wn-native .wn-cred-grid-cell .wn-cred-input { height:34px; line-height:34px; font-size:12.5px }
.wn-native .wn-cred-grid-foot { display:flex; align-items:center; justify-content:space-between; gap:8px; min-width:0; padding-top:1px }
.wn-native .wn-cred-grid-foot .wn-cred-micro { flex:1 1 auto; min-width:0 }
.wn-native .wn-cred-foot-actions { display:inline-flex; align-items:center; gap:6px; flex:none }
.wn-native .wn-cred-input { flex:1 1 0%; min-width:0; height:36px; padding:0; margin:0; border:0; background:transparent; color:var(--wn-dsh-fg); font-family:var(--wn-dsh-font); font-size:13px; line-height:36px; outline:none }
.wn-native .wn-cred-input::placeholder { color:var(--wn-dsh-faint) }
.wn-native button.wn-cred-eye { flex:none; width:28px; height:28px; padding:0; border-radius:6px; border:0; background:transparent; color:var(--wn-dsh-muted); display:inline-flex; align-items:center; justify-content:center }
.wn-native button.wn-cred-eye:hover { background:var(--wn-dsh-hover); color:var(--wn-dsh-fg) }
.wn-native button.wn-cred-submit { height:30px; padding:0 12px; border-radius:7.5px; font-size:12px }
.wn-native .wn-cred-micro { font-size:11px; line-height:15px; color:var(--wn-dsh-muted); padding-left:1px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
.wn-native .wn-cred-micro.is-error { color:var(--wn-dsh-err); font-weight:500 }
@container (max-width:520px) {
  .wn-native .wn-cred-bar.is-segmented { height:auto; flex-direction:column; align-items:stretch; padding:0 }
  .wn-native .wn-cred-seg.is-left { flex:none; width:100%; max-width:none; height:36px; padding:0 11px }
  .wn-native .wn-cred-seg-divider { width:100%; height:1px }
  .wn-native .wn-cred-seg.is-right { flex:none; width:100%; height:38px; padding:0 4px 0 11px }
}
@media (max-width:560px) {
  .wn-native .wn-cred-bar.is-segmented { height:auto; flex-direction:column; align-items:stretch; padding:0 }
  .wn-native .wn-cred-seg.is-left { flex:none; width:100%; max-width:none; height:36px; padding:0 11px }
  .wn-native .wn-cred-seg-divider { width:100%; height:1px }
  .wn-native .wn-cred-seg.is-right { flex:none; width:100%; height:38px; padding:0 4px 0 11px }
}

/* Priority 2 · Compact 2-Row Inline Human Approval Dock */
.wn-native.wn-approval-dock { padding:8px 10px 8px 12px; gap:6px }
.wn-native .wn-approval-head { display:flex; align-items:center; justify-content:space-between; gap:8px; min-width:0 }
.wn-native .wn-approval-meta { display:flex; align-items:center; flex-wrap:wrap; gap:5px 8px; min-width:0; flex:1 1 auto }
.wn-native .wn-approval-icon { flex:none; display:inline-flex; align-items:center; color:var(--wn-dsh-accent-ink) }
.wn-native .wn-approval-title { font-size:12.5px; font-weight:600; line-height:18px; color:var(--wn-dsh-fg); white-space:nowrap }
.wn-native .wn-approval-pkg { display:inline-flex; align-items:center; max-width:100%; padding:1px 7px; border-radius:5.5px; border:1px solid var(--wn-dsh-border); background:var(--wn-dsh-subtle); color:var(--wn-dsh-fg); font-family:var(--wn-dsh-mono); font-size:11.5px; font-weight:540; line-height:18px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.wn-native .wn-approval-stats { font-size:11.5px; font-weight:450; line-height:18px; color:var(--wn-dsh-muted); font-variant-numeric:tabular-nums; white-space:nowrap }
.wn-native .wn-approval-val { display:inline-flex; align-items:center; gap:3px; padding:1px 7px; border-radius:999px; border:1px solid var(--wn-dsh-ok-border); background:var(--wn-dsh-ok-soft); color:var(--wn-dsh-ok); font-size:11px; font-weight:560; line-height:17px; white-space:nowrap }
.wn-native .wn-approval-val.is-fail { border-color:var(--wn-dsh-err-border); background:var(--wn-dsh-err-soft); color:var(--wn-dsh-err) }
.wn-native button.wn-approval-sha { display:inline-flex; align-items:center; max-width:100%; height:20px; padding:0 7px; border-radius:5.5px; border:1px solid transparent; background:var(--wn-dsh-pill-bg); color:var(--wn-dsh-muted); font-family:var(--wn-dsh-mono); font-size:11px; font-weight:450; line-height:18px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.wn-native button.wn-approval-sha:hover { background:var(--wn-dsh-hover); border-color:var(--wn-dsh-border); color:var(--wn-dsh-fg) }
.wn-native button.wn-approval-close { flex:none; width:24px; height:24px; padding:0; border-radius:6px; border:0; background:transparent; color:var(--wn-dsh-muted); display:inline-flex; align-items:center; justify-content:center }
.wn-native button.wn-approval-close:hover:not(:disabled) { background:var(--wn-dsh-hover); color:var(--wn-dsh-fg) }
.wn-native .wn-approval-limits { font-size:11.5px; line-height:1.4; color:var(--wn-dsh-muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
.wn-native .wn-approval-actions { display:flex; align-items:center; gap:8px; min-width:0; flex-wrap:wrap }
.wn-native .wn-approval-owner-chip { display:inline-flex; align-items:center; gap:4px; padding:2px 8px; border-radius:999px; border:1px solid var(--wn-dsh-border); background:var(--wn-dsh-subtle); color:var(--wn-dsh-muted); font-size:11.5px; font-weight:520; white-space:nowrap }
.wn-native .wn-approval-input { flex:1 1 180px; min-width:0; height:32px; box-sizing:border-box; padding:0 10px; border-radius:8px; border:1px solid var(--wn-dsh-border); background:var(--wn-dsh-input-bg); color:var(--wn-dsh-fg); font-family:var(--wn-dsh-font); font-size:12.5px; line-height:30px; outline:none; transition:border-color 120ms ease,box-shadow 120ms ease,background-color 120ms ease }
.wn-native .wn-approval-input::placeholder { color:var(--wn-dsh-faint) }
.wn-native .wn-approval-input:focus-visible { border-color:var(--wn-dsh-accent-ink); background:var(--wn-dsh-surface); box-shadow:0 0 0 2px var(--wn-dsh-focus-ring) }
.wn-native .wn-approval-btns { display:inline-flex; align-items:center; gap:6px; margin-left:auto; flex:none }
.wn-native .wn-approval-btns button.wn-dock-primary-btn,.wn-native .wn-approval-btns button.wn-dock-ghost-btn { height:32px; padding:0 13px; border-radius:8px; font-size:12.5px }

/* Priority 3 · Ultra-Clean /grill-me Choice & Progressive Disclosure Supplement Dock */
.wn-native .wn-grill-options { display:flex; flex-direction:column; gap:1px; padding:5px; min-width:0; max-width:100% }
.wn-native button.wn-followup-chip,.wn-native button.wn-grill-custom-row { display:flex; align-items:center; gap:9px; width:100%; min-width:0; max-width:100%; min-height:34px; padding:5px 10px; box-sizing:border-box; border-radius:9px; border:1px solid transparent; background:transparent; color:var(--wn-dsh-fg); font-family:var(--wn-dsh-font); font-size:13px; font-weight:450; line-height:1.38; text-align:left; transition:background-color 110ms ease,border-color 110ms ease,color 110ms ease }
.wn-native button.wn-grill-custom-row { min-height:30px; padding:4px 10px; color:var(--wn-dsh-muted) }
.wn-native :is(button.wn-followup-chip,button.wn-grill-custom-row):hover:not(:disabled):not([aria-pressed="true"]) { background:var(--wn-dsh-hover); border-color:transparent; color:var(--wn-dsh-fg) }
.wn-native :is(button.wn-followup-chip,button.wn-grill-custom-row)[aria-pressed="true"] { background:var(--wn-dsh-accent-soft); border-color:var(--wn-dsh-accent-border); color:var(--wn-dsh-fg) }
.wn-native .wn-grill-index { flex:none; width:14px; display:inline-flex; align-items:center; justify-content:center; background:transparent; border:0; padding:0; color:var(--wn-dsh-faint); font-size:12px; font-weight:500; line-height:1; font-variant-numeric:tabular-nums; transition:color 110ms ease }
.wn-native :is(button.wn-followup-chip,button.wn-grill-custom-row)[aria-pressed="true"] .wn-grill-index { color:var(--wn-dsh-accent-ink); font-weight:600; background:transparent }
.wn-native .wn-grill-opt-body { flex:1 1 0%; min-width:0; display:flex; align-items:baseline; gap:6px; overflow:hidden }
.wn-native .wn-grill-opt-label { flex:0 1 auto; min-width:0; font-size:13px; font-weight:530; line-height:1.38; color:var(--wn-dsh-fg); white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
.wn-native .wn-grill-rec { flex:none; font-size:11.5px; font-weight:500; line-height:1.3; color:var(--wn-dsh-accent-ink); opacity:.88 }
.wn-native .wn-grill-opt-desc { flex:1 1 72px; min-width:0; font-size:12px; font-weight:400; line-height:1.38; color:var(--wn-dsh-muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
.wn-native .wn-grill-opt-desc::before { content:"· "; opacity:.6 }
.wn-native .wn-grill-custom-label { flex:1 1 0%; min-width:0; font-size:12.5px; font-weight:450; line-height:1.35; color:inherit; white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
.wn-native .wn-grill-check { flex:none; width:16px; height:16px; display:inline-flex; align-items:center; justify-content:center; color:var(--wn-dsh-accent-ink); opacity:0; transition:opacity 110ms ease }
.wn-native :is(button.wn-followup-chip,button.wn-grill-custom-row)[aria-pressed="true"] .wn-grill-check { opacity:1 }
.wn-native .wn-grill-supplement-collapse { box-sizing:border-box; max-height:0; opacity:0; overflow:hidden; padding:0 6px; border-top:0 solid transparent; pointer-events:none; transition:max-height 150ms cubic-bezier(.2,.8,.2,1),opacity 120ms ease,padding 150ms cubic-bezier(.2,.8,.2,1) }
.wn-native .wn-grill-supplement-collapse.is-open { max-height:54px; opacity:1; padding:5px 6px 6px; border-top:1px solid var(--wn-dsh-divider); pointer-events:auto }
.wn-native .wn-grill-supplement-bar { box-sizing:border-box; height:36px; display:flex; align-items:center; gap:6px; padding:0 4px 0 11px; border-radius:9px; border:1px solid var(--wn-dsh-border-strong); background:var(--wn-dsh-input-bg); transition:border-color 120ms ease,box-shadow 120ms ease,background-color 120ms ease }
.wn-native .wn-grill-supplement-bar:focus-within { border-color:var(--wn-dsh-accent-ink); background:var(--wn-dsh-surface); box-shadow:0 0 0 2px var(--wn-dsh-focus-ring) }
.wn-native .wn-grill-input { flex:1 1 0%; min-width:0; height:34px; box-sizing:border-box; padding:0; margin:0; border:0; background:transparent; color:var(--wn-dsh-fg); font-family:var(--wn-dsh-font); font-size:12.5px; line-height:34px; outline:none }
.wn-native .wn-grill-input::placeholder { color:var(--wn-dsh-faint) }
.wn-native button.wn-grill-submit { height:28px; padding:0 12px; border-radius:6.5px; font-size:12px }
@media (max-width:680px) {
  .wn-native .wn-grill-opt-body { flex-wrap:wrap; gap:1px 6px }
  .wn-native .wn-grill-opt-desc { flex:1 0 100% }
  .wn-native .wn-grill-opt-desc::before { content:none }
}
@media (prefers-reduced-motion:reduce) {
  .wn-native.wn-input-dock { animation:none }
  .wn-native :is(button.wn-followup-chip,button.wn-grill-custom-row,.wn-grill-index,.wn-grill-check,.wn-grill-supplement-collapse,.wn-grill-supplement-bar,.wn-cred-bar,.wn-cred-grid-cell,.wn-cred-seg-divider,.wn-approval-input,button.wn-dock-primary-btn,button.wn-dock-ghost-btn,button.wn-cred-browser-fallback) { transition:none }
}
`;

const styles = `
.wn-native,.wn-brief { --wn-accent:var(--accent,#2557d6); --wn-on-accent:var(--on-accent,#ffffff); --wn-fg:var(--text,var(--dsw-alias-label-primary,#0f1115)) }
body[data-ds-dark-theme] .wn-native,body[data-ds-dark-theme] .wn-brief,[data-theme="dark"] .wn-native,[data-theme="dark"] .wn-brief,.dark .wn-native,.dark .wn-brief { --wn-accent:var(--accent,#7aaaff); --wn-on-accent:var(--on-accent,#0f1115); --wn-fg:var(--text,var(--dsw-alias-label-primary,#f4f6f9)) }
@media (prefers-color-scheme:dark) {
  :root:not([data-theme="light"]):not([style*="color-scheme: light"]) .wn-native,:root:not([data-theme="light"]):not([style*="color-scheme: light"]) .wn-brief { --wn-accent:var(--accent,#7aaaff); --wn-on-accent:var(--on-accent,#0f1115); --wn-fg:var(--text,var(--dsw-alias-label-primary,#f4f6f9)) }
}
.wn-native { display:flex; align-items:center; gap:6px; flex:0 1 auto; min-width:0; max-width:100% }
.wn-wf-bar,.wn-draft-bar { display:inline-flex; align-items:center; flex:0 1 auto; min-width:0; max-width:100%; padding:0; border:0; background:transparent }
.wn-wf-pill-text { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.wn-wf-brief { min-width:0; max-width:100%; overflow-wrap:anywhere }
.wn-wf-steps { list-style:none; margin:0; padding:0; display:grid; gap:5px }
.wn-wf-step { display:flex; align-items:center; gap:7px; min-width:0; font-size:12px; line-height:1.4; color:inherit }
.wn-wf-step[data-step-state="done"] { opacity:.74 }
.wn-wf-step[data-step-state="pending"] { opacity:.64 }
.wn-wf-step[data-step-state="current"] { font-weight:600; opacity:1 }
.wn-wf-step-mark { flex:none; width:17px; height:17px; border-radius:50%; display:inline-flex; align-items:center; justify-content:center; font-size:10.5px; font-weight:600; font-variant-numeric:tabular-nums; border:1px solid color-mix(in srgb,currentColor 18%,transparent) }
.wn-wf-step[data-step-state="done"] .wn-wf-step-mark { border-color:color-mix(in srgb,var(--wn-accent) 32%,transparent); background:color-mix(in srgb,var(--wn-accent) 9%,transparent); color:var(--wn-accent) }
.wn-wf-step[data-step-state="current"] .wn-wf-step-mark { border-color:color-mix(in srgb,var(--wn-accent) 46%,transparent); background:color-mix(in srgb,var(--wn-accent) 14%,transparent); color:var(--wn-accent) }
.wn-wf-step-label { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.wn-wf-targets { display:flex; flex-wrap:wrap; gap:5px }
.wn-wf-target-tag { display:inline-flex; align-items:center; max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; padding:2px 7px; border-radius:5px; font-size:11px; font-weight:550; background:color-mix(in srgb,currentColor 7%,transparent) }
.wn-wf-target-tag.probed { background:color-mix(in srgb,var(--wn-accent) 11%,transparent); color:var(--wn-accent) }
.wn-wf-target-tag.auth-required { background:color-mix(in srgb,var(--warning,#b45309) 12%,transparent); color:var(--warning,#b45309) }
.wn-wf-choices { display:grid; gap:5px }
.wn-wf-btn { width:100%; box-sizing:border-box; padding:5px 9px; border-radius:7px; border:1px solid color-mix(in srgb,currentColor 11%,transparent); background:transparent; color:color-mix(in srgb,currentColor 82%,transparent); cursor:pointer; text-align:left; font-family:inherit; font-size:12px; font-weight:450; line-height:1.35; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; transition:background .14s ease,border-color .14s ease,color .14s ease }
.wn-wf-btn:hover:not(:disabled) { background:color-mix(in srgb,currentColor 5.5%,transparent); border-color:color-mix(in srgb,currentColor 17%,transparent); color:inherit }
.wn-wf-btn:disabled { opacity:.5; cursor:not-allowed }
.wn-wf-btn-primary { border-color:color-mix(in srgb,var(--wn-accent) 32%,transparent); background:color-mix(in srgb,var(--wn-accent) 8%,transparent); color:color-mix(in srgb,var(--wn-accent) 90%,currentColor); font-weight:600 }
.wn-wf-btn-primary:hover:not(:disabled) { background:color-mix(in srgb,var(--wn-accent) 14%,transparent); border-color:color-mix(in srgb,var(--wn-accent) 44%,transparent); color:color-mix(in srgb,var(--wn-accent) 92%,currentColor) }
.wn-wf-footer { justify-content:flex-start; gap:12px }
.wn-native button,.wn .wn-binding button { color:inherit; background:transparent; cursor:pointer; text-align:left; padding:6px 9px; font-family:inherit; font-size:13px; font-weight:500; line-height:1.5; border:0; border-radius:7px; }
.wn-link-panel { margin:4px 0 12px; }
.wn .wn-binding { background:var(--accent-bg); color:var(--text); padding:10px; border-radius:10px; }
.wn-binding,.wn-native .wn-link-dialog { font-size:13px; font-weight:400; line-height:1.5; overflow-wrap:anywhere; white-space:normal }
.wn-native .wn-link-dialog { margin:auto; padding:18px; width:min(420px,94vw); max-height:85dvh; box-sizing:border-box; background:var(--paper,Canvas); color:var(--text,CanvasText); border:1px solid color-mix(in srgb,currentColor 14%,transparent); border-radius:12px; box-shadow:0 12px 40px #0003; }
[data-theme="dark"] .wn-native .wn-link-dialog,.dark .wn-native .wn-link-dialog { background:var(--paper,#161b22); color:var(--text,#e6edf3) }
@media (prefers-color-scheme:dark) {
  :root:not([data-theme="light"]) .wn-native .wn-link-dialog { background:var(--paper,#161b22); color:var(--text,#e6edf3) }
}
.wn-link-dialog::backdrop { background:#0f172a38 }
.wn-link-body { display:grid; gap:7px; margin:6px 0 }
.wn-binding p { margin:2px 0 }
.wn-link-caption,.wn-link-actions { display:flex; align-items:center; gap:6px; flex-wrap:wrap }
.wn-link-caption { justify-content:space-between; }
.wn-link-caption strong { font-size:15px; font-weight:600 }
.wn-binding .wn-link-item { display:grid; gap:3px; margin-top:7px; padding-block:7px; border-top:1px solid color-mix(in srgb,currentColor 10%,transparent) }
.wn-binding small { font-size:12px; opacity:.74; padding-left:8px }
.wn-binding .wn-link-actions button:first-child { background:var(--wn-accent); color:var(--wn-on-accent) }
.wn-native button:hover,.wn .wn-binding button:hover { background:color-mix(in srgb,currentColor 7%,transparent) }
.wn-native button.wn-wf-status-pill,.wn-native button.wn-draft-ghost-chip { display:inline-flex; align-items:center; gap:6px; flex:0 1 auto; min-width:0; box-sizing:border-box; border-radius:999px; font-size:12px; font-weight:500; line-height:1; font-variant-numeric:tabular-nums; border:1px solid color-mix(in srgb,currentColor 12.5%,transparent); background:color-mix(in srgb,currentColor 2.8%,transparent); color:color-mix(in srgb,currentColor 74%,transparent); transition:background .14s ease,border-color .14s ease,color .14s ease }
.wn-native button.wn-wf-status-pill { max-width:260px; height:26px; padding:0 10px }
.wn-native button.wn-draft-ghost-chip { max-width:240px; height:28px; padding:0 11px }
.wn-native button.wn-wf-status-pill:hover,.wn-native button.wn-draft-ghost-chip:hover { background:color-mix(in srgb,currentColor 6.5%,transparent); border-color:color-mix(in srgb,currentColor 19%,transparent); color:color-mix(in srgb,currentColor 92%,transparent) }
.wn-native button.wn-wf-status-pill:focus-visible,.wn-native button.wn-draft-ghost-chip:focus-visible { outline:2px solid color-mix(in srgb,currentColor 26%,transparent); outline-offset:1px }
.wn-binding .wn-link-actions button:first-child:hover { background:var(--wn-accent); filter:brightness(.93) }
.wn-binding button:disabled { opacity:.55; cursor:wait }
.wn-auto-ctx { margin-top:6px; padding:8px 10px; border-radius:8px; background:color-mix(in srgb,var(--wn-accent) 9%,transparent); border:1px solid color-mix(in srgb,var(--wn-accent) 22%,transparent); display:grid; gap:5px }
.wn-auto-ctx-head { display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap }
.wn-auto-ctx-badge { font-weight:600; color:var(--wn-accent); font-size:12px }
.wn-ctx-pre { margin:4px 0 0; padding:8px 10px; max-height:220px; overflow:auto; font-size:11.5px; line-height:1.45; white-space:pre-wrap; word-break:break-word; background:color-mix(in srgb,currentColor 3%,transparent); border:1px solid color-mix(in srgb,currentColor 9%,transparent); border-radius:8px; font-family:ui-monospace,SFMono-Regular,Consolas,monospace }
.wn-picker { margin-top:8px; padding-top:8px; border-top:1px solid color-mix(in srgb,currentColor 10%,transparent); display:grid; gap:6px }
.wn-picker-body { display:grid; gap:5px; max-height:260px; overflow:auto }
.wn-picker-input { width:100%; box-sizing:border-box; padding:6px 9px; border-radius:7px; border:1px solid color-mix(in srgb,currentColor 14%,transparent); background:transparent; color:inherit; font-size:12.5px }
.wn-picker-row { display:grid; gap:4px; padding:7px 8px; border-radius:8px; border:1px solid color-mix(in srgb,currentColor 8%,transparent); background:color-mix(in srgb,currentColor 2.5%,transparent) }
.wn-picker-meta { display:grid; gap:2px }
.wn-picker-meta strong { font-size:12.5px; font-weight:560 }
.wn-picker-meta small { padding-left:0 !important; opacity:.72; font-size:11.5px }
.wn-picker-tag { display:inline-block; width:fit-content; padding:1px 6px; border-radius:5px; font-size:11px; font-weight:600; background:color-mix(in srgb,var(--wn-accent) 12%,transparent); color:var(--wn-accent) }
.wn-new-sess { margin-top:8px; padding:10px; border-radius:9px; border:1px solid color-mix(in srgb,currentColor 10%,transparent); background:color-mix(in srgb,currentColor 2%,transparent); display:grid; gap:6px; font-size:12.5px }
.wn-new-sess-head { display:flex; align-items:center; justify-content:space-between; gap:6px; flex-wrap:wrap }
.wn-new-sess-head small { opacity:.7; font-size:11.5px }
.wn-new-sess-row { display:flex; gap:6px; align-items:center }
.wn-new-sess-btn { flex:none; padding:5px 10px !important; border-radius:7px !important; border:0 !important; background:var(--wn-accent) !important; color:var(--wn-on-accent) !important; cursor:pointer; font-size:12px; font-weight:560 }
.wn-new-sess-btn:disabled { opacity:.5; cursor:not-allowed }
.wn-ts-card { padding:10px 11px; border-radius:10px; border:1px solid color-mix(in srgb,currentColor 10%,transparent); background:color-mix(in srgb,currentColor 2.2%,transparent); display:grid; gap:8px; font-size:12.5px }
.wn-ts-head { display:flex; align-items:center; justify-content:space-between; gap:6px }
.wn-ts-title { display:inline-flex; align-items:center; gap:6px; font-size:12.5px; color:inherit }
.wn-ts-title strong { font-weight:620 }
.wn-ts-count { padding:0 6px; border-radius:999px; font-size:11px; font-weight:600; background:color-mix(in srgb,var(--wn-accent) 12%,transparent); color:var(--wn-accent) }
.wn-ts-section { display:grid; gap:5px; padding-top:7px; border-top:1px solid color-mix(in srgb,currentColor 7%,transparent) }
.wn-ts-section:first-of-type { padding-top:0; border-top:0 }
.wn-ts-sec-label { font-size:11px; font-weight:600; opacity:.66 }
.wn-ts-empty { font-size:11.5px; opacity:.6 }
.wn-ts-row { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:5px 7px; border-radius:7px; border:1px solid color-mix(in srgb,currentColor 8%,transparent); background:color-mix(in srgb,currentColor 2%,transparent); min-width:0 }
.wn-ts-row.is-suggested { border-color:color-mix(in srgb,var(--wn-accent) 24%,transparent); background:color-mix(in srgb,var(--wn-accent) 5.5%,transparent) }
.wn-ts-meta { display:grid; gap:1px; min-width:0; flex:1 1 auto }
.wn-ts-name { font-size:12px; font-weight:560; white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
.wn-ts-sub { font-size:11px; opacity:.66; white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
.wn-ts-reason { font-size:11px; color:var(--wn-accent); white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
.wn-ts-actions { display:inline-flex; align-items:center; gap:4px; flex:none }
.wn-ts-btn-open,.wn-ts-btn-link { flex:none; padding:3px 8px; border-radius:6px; border:1px solid color-mix(in srgb,var(--wn-accent) 28%,transparent); background:color-mix(in srgb,var(--wn-accent) 10%,transparent); color:var(--wn-accent); cursor:pointer; font-family:inherit; font-size:11.5px; font-weight:580; white-space:nowrap }
.wn-ts-btn-open:hover:not(:disabled),.wn-ts-btn-link:hover:not(:disabled) { background:var(--wn-accent); color:var(--wn-on-accent) }
.wn-ts-btn-quiet { flex:none; padding:3px 6px; border-radius:6px; border:0; background:transparent; color:inherit; opacity:.66; cursor:pointer; font-family:inherit; font-size:11.5px; white-space:nowrap }
.wn-ts-btn-quiet:hover:not(:disabled) { opacity:1; background:color-mix(in srgb,currentColor 7%,transparent) }
.wn-ts-lock-note { display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; padding:6px 8px; border-radius:7px; border:1px solid color-mix(in srgb,var(--warning,#b45309) 28%,transparent); background:color-mix(in srgb,var(--warning,#b45309) 8%,transparent); color:var(--warning,#b45309); font-size:11.5px; line-height:1.4 }
.wn-ws-pills { display:flex; flex-wrap:wrap; gap:5px }
.wn-ws-pill { padding:3px 8px; border-radius:999px; border:1px solid color-mix(in srgb,currentColor 13%,transparent); background:transparent; color:inherit; cursor:pointer; font-family:inherit; font-size:11.5px; font-weight:500; line-height:1.35 }
.wn-ws-pill:hover { background:color-mix(in srgb,currentColor 6%,transparent) }
.wn-ws-pill.is-active { border-color:color-mix(in srgb,var(--wn-accent) 42%,transparent); background:color-mix(in srgb,var(--wn-accent) 12%,transparent); color:var(--wn-accent); font-weight:600 }
.wn-ts-ws-single { display:flex; align-items:center; gap:6px; flex-wrap:wrap }
.wn-ts-ws-reason { font-size:11px; opacity:.68 }

/* Right-sidebar Business Brief — serene native DSH Environment panel cadence */
.wn-brief { display:grid; gap:9px; font-size:12.5px; line-height:1.48; color:inherit }
.wn-brief-head { display:flex; align-items:center; gap:6px; flex-wrap:wrap }
.wn-brief-head.between { justify-content:space-between }
.wn-brief-title { font-size:13px; font-weight:600; line-height:1.4 }
.wn-brief-muted { opacity:.66; font-size:11.5px }
.wn-brief-label { opacity:.62; font-size:11.5px; font-weight:600 }
.wn-brief-pill { padding:1px 6px; border-radius:5px; font-size:11px; font-weight:560; background:color-mix(in srgb,currentColor 7%,transparent) }
.wn-brief-pill.ok { background:color-mix(in srgb,var(--accent,#0b7a6b) 11%,transparent); color:var(--accent,#0b7a6b) }
.wn-brief-pill.warn { background:color-mix(in srgb,var(--warning,#b45309) 11%,transparent); color:var(--warning,#b45309) }
.wn-brief-pill.err { background:color-mix(in srgb,var(--danger,#c0392b) 11%,transparent); color:var(--danger,#c0392b) }
.wn-brief-quality { display:flex; flex-wrap:wrap; gap:5px }
.wn-brief-clues { display:flex; flex-wrap:wrap; gap:4px; align-items:center }
.wn-brief-clue { padding:1px 5px; border-radius:4px; font-size:10.5px; font-weight:550; background:color-mix(in srgb,currentColor 7%,transparent); opacity:.85 }
.wn-brief-code { font-family:ui-monospace,SFMono-Regular,Consolas,monospace; font-size:11px; opacity:.72; word-break:break-all }
.wn-brief-batch-btn { padding:2px 6px; border-radius:6px; border:0; background:transparent; color:var(--accent,#0b7a6b); cursor:pointer; font-size:11.5px; font-weight:560 }
.wn-brief-batch-btn:hover { background:color-mix(in srgb,var(--accent,#0b7a6b) 10%,transparent) }
.wn-brief-fb { display:grid; gap:6px }
.wn-brief-cat { padding:3px 7px; border-radius:6px; border:1px solid color-mix(in srgb,currentColor 13%,transparent); background:transparent; color:inherit; cursor:pointer; font-size:11px }
.wn-brief-cat.active { background:var(--accent,#0b7a6b); border-color:var(--accent,#0b7a6b); color:var(--on-accent,var(--paper,#fff)) }
.wn-auto-ctx.err { background:color-mix(in srgb,var(--danger,#c0392b) 8%,transparent); border-color:color-mix(in srgb,var(--danger,#c0392b) 24%,transparent) }
.wn-auto-ctx.err .wn-auto-ctx-badge { color:var(--danger,#c0392b) }
.wn-brief-ok { display:inline-flex; align-items:center; gap:6px; font-size:11.5px; font-weight:550; color:var(--accent,#0b7a6b) }
.wn-brief-ok-dot { width:6px; height:6px; border-radius:50%; background:var(--accent,#0b7a6b); flex:none }
.wn-brief-block { display:grid; gap:5px; padding-top:8px; border-top:1px solid color-mix(in srgb,currentColor 8%,transparent) }
.wn-brief-row { display:flex; align-items:flex-start; gap:6px; font-size:12px }
.wn-brief-dot { width:6px; height:6px; border-radius:50%; margin-top:6px; flex:none; background:var(--accent,#0b7a6b) }
.wn-brief-dot[data-state="done"] { background:var(--accent,#0b7a6b); opacity:.65 }
.wn-brief-dot[data-state="blocked"] { background:var(--danger,#c0392b) }
.wn-brief-actions { display:flex; gap:4px; flex-wrap:wrap; padding-top:6px; border-top:1px solid color-mix(in srgb,currentColor 8%,transparent) }
.wn-brief-actions button,.wn-brief-pick button { padding:4px 8px; border-radius:6px; border:0; background:transparent; color:inherit; cursor:pointer; font-size:11.5px; opacity:.82 }
.wn-brief-actions button:hover,.wn-brief-pick button:hover { opacity:1; background:color-mix(in srgb,currentColor 7%,transparent) }
.wn-wf-brief .wn-wf-footer button.wn-wf-link { padding:2px 2px; border:0; border-radius:4px; background:transparent; color:color-mix(in srgb,currentColor 66%,transparent); font-size:11.5px; font-weight:450; opacity:1; text-decoration:none }
.wn-wf-brief .wn-wf-footer button.wn-wf-link:hover:not(:disabled) { background:transparent; color:color-mix(in srgb,currentColor 88%,transparent); text-decoration:underline; text-underline-offset:3px }
.wn-wf-brief .wn-wf-footer button.wn-wf-link:disabled { opacity:.42; cursor:not-allowed }
.wn-brief-suggests { display:grid; gap:7px }
.wn-brief-suggest { display:grid; gap:5px; padding:8px 9px; border-radius:8px; border:1px solid color-mix(in srgb,currentColor 9%,transparent); background:color-mix(in srgb,currentColor 2.5%,transparent) }
.wn-brief-suggest .wn-new-sess-btn { justify-self:start; padding:4px 9px !important; font-size:11.5px }
.wn-brief-pick { display:flex; align-items:center; justify-content:space-between; gap:6px; padding:4px 0; font-size:12px; border-top:1px solid color-mix(in srgb,currentColor 6%,transparent) }
.wn-brief-pick:first-of-type { border-top:0 }
.wn-brief-snooze-bar { display:flex; align-items:center; justify-content:space-between; gap:6px; padding:3px 7px; border-radius:6px; background:color-mix(in srgb,currentColor 4%,transparent) }
.wn-insp-artifacts { margin-top:8px; padding:9px 10px; border-radius:9px; border:1px solid color-mix(in srgb,currentColor 10%,transparent); background:color-mix(in srgb,currentColor 2.5%,transparent); display:grid; gap:7px; font-size:12px }
.wn-insp-art-head { display:flex; align-items:center; justify-content:space-between; gap:6px; flex-wrap:wrap }
.wn-insp-art-head strong { font-size:12px; font-weight:600 }
.wn-insp-nonauth { padding:1px 6px; border-radius:5px; font-size:10.5px; font-weight:560; background:color-mix(in srgb,var(--warning,#b45309) 12%,transparent); color:var(--warning,#b45309) }
.wn-insp-art-list { display:grid; gap:5px }
.wn-insp-art-row { display:flex; align-items:baseline; gap:6px; flex-wrap:wrap; font-size:12px; line-height:1.4 }
.wn-insp-art-label { flex:1 1 auto; min-width:0; overflow-wrap:anywhere }
.wn-insp-art-child { font-style:normal; opacity:.68; font-size:11px }
.wn-insp-art-time { flex:none; font-size:11px; opacity:.64; font-variant-numeric:tabular-nums }
.wn-prov-details { margin-top:8px; padding:8px 10px; border-radius:9px; border:1px solid color-mix(in srgb,currentColor 9%,transparent); background:color-mix(in srgb,currentColor 2%,transparent); font-size:12px }
.wn-prov-details summary { cursor:pointer; list-style:none; display:flex; align-items:center; justify-content:space-between; gap:8px; font-size:12px; font-weight:560; opacity:.82 }
.wn-prov-details summary::-webkit-details-marker { display:none }
.wn-prov-details summary:hover { opacity:1 }
.wn-prov-sources { font-size:11px; opacity:.68; font-weight:400; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.wn-prov-list { display:grid; gap:6px; margin-top:8px; padding-top:8px; border-top:1px solid color-mix(in srgb,currentColor 8%,transparent) }
.wn-prov-row { display:grid; gap:2px }
.wn-prov-row-top { display:flex; align-items:center; gap:6px; flex-wrap:wrap }
.wn-prov-row-top strong { font-size:11.5px; font-weight:560 }
.wn-prov-src { font-family:ui-monospace,SFMono-Regular,Consolas,monospace; font-size:11px; opacity:.8 }
.wn-prov-row-sub { display:flex; align-items:center; gap:8px; flex-wrap:wrap; font-size:11px; opacity:.68; font-variant-numeric:tabular-nums }
.wn-prov-conflict { color:var(--warning,#b45309); opacity:1 }
.wn-anomaly-wrap { margin-top:8px; display:grid; gap:6px; font-size:12px }
.wn-anomaly-toggle { display:inline-flex; align-items:center; justify-content:space-between; gap:6px; width:100%; box-sizing:border-box; padding:6px 9px; border-radius:8px; border:1px dashed color-mix(in srgb,currentColor 14%,transparent); background:transparent; color:inherit; opacity:.72; cursor:pointer; font-family:inherit; font-size:12px; font-weight:500; text-align:left }
.wn-anomaly-toggle:hover { opacity:.96; background:color-mix(in srgb,currentColor 4%,transparent) }
.wn-anomaly-form { display:grid; gap:6px; padding:9px 10px; border-radius:9px; border:1px solid color-mix(in srgb,currentColor 10%,transparent); background:color-mix(in srgb,currentColor 2.5%,transparent) }
.wn-anomaly-chips { display:flex; flex-wrap:wrap; gap:5px }
.wn-anomaly-row { display:flex; gap:6px; align-items:center; min-width:0 }
.wn-anomaly-row .wn-picker-input { flex:1 1 auto; min-width:0 }
.wn-anomaly-submit { flex:none; padding:5px 10px; border-radius:7px; border:0; background:var(--accent,#0b7a6b); color:var(--on-accent,var(--paper,#fff)); cursor:pointer; font-family:inherit; font-size:12px; font-weight:560 }
.wn-anomaly-submit:disabled { opacity:.5; cursor:not-allowed }
.wn-anomaly-err { color:var(--danger,#c0392b); font-size:11.5px }
.wn-anomaly-done { display:grid; gap:6px; padding:7px 9px; border-radius:8px; background:color-mix(in srgb,var(--accent,#0b7a6b) 8%,transparent); border:1px solid color-mix(in srgb,var(--accent,#0b7a6b) 20%,transparent) }
.wn-anomaly-done-text { font-size:11.5px; line-height:1.45; color:inherit }
.wn-anomaly-copy { justify-self:start; padding:4px 9px; border-radius:6px; border:1px solid color-mix(in srgb,var(--accent,#0b7a6b) 34%,transparent); background:transparent; color:var(--accent,#0b7a6b); cursor:pointer; font-family:inherit; font-size:11.5px; font-weight:560 }
.wn-anomaly-copy:hover { background:color-mix(in srgb,var(--accent,#0b7a6b) 10%,transparent) }
.wn-anomaly-fallback { display:grid; gap:4px }
` + dshNativeSurfaceStyles;
