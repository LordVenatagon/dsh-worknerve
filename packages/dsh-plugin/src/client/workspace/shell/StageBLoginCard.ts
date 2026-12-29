// Stage B · Member Day-1 Login Guidance Card (`[data-stage-b-onboarding]`).
// Calm, zero-jargon, zero-emoji inline login scaffolding when an Enterprise Adapter
// is installed and >=1 source needs login or is unreachable.
// Supports No-Rug-Pull multi-source sequential login: when >=2 sources are pending
// (or an inline credential form is open) and the first saved source syncs facts,
// Stage B stays calmly on screen with Row 1 updated to `已连接` and upgrades the
// single primary CTA to `进入业务地图（已同步 N 项）` until all reachable pending
// sources connect or the user chooses to enter the map.

import type { WorkbenchReact } from '../../atlas/WorkbenchApp.ts';
import { msg, tr } from '../i18n/locale.ts';
import { deriveEpistemicAssessment, renderEpistemicBadge } from './epistemicBadge.ts';
import {
  evaluateHonestSourceState,
  isJenkinsSource,
  useConnectionCapabilities,
  type HonestRowEvaluation,
  type SourceRow
} from './useConnectionCapabilities.ts';

export interface StageBLoginCardProps {
  workshopPluginActive?: boolean;
  onOpenDrawer?: () => void;
  onSyncCompleted?: () => void;
  onViewerIdentityChanged?: () => void;
}

export interface StageBBridgeState {
  readonly cardMounted: boolean;
  readonly openInlineFormCount: number;
  readonly livePendingLoginCount: number | null;
  readonly batchConnectTriggered: boolean;
  readonly enterMapRequested: boolean;
  readonly syncedItemCount: number;
}

const INITIAL_STAGE_B_BRIDGE_STATE: StageBBridgeState = {
  cardMounted: false,
  openInlineFormCount: 0,
  livePendingLoginCount: null,
  batchConnectTriggered: false,
  enterMapRequested: false,
  syncedItemCount: 0
};

let bridgeState: StageBBridgeState = INITIAL_STAGE_B_BRIDGE_STATE;
let mountedStageBCards = 0;
const bridgeListeners = new Set<() => void>();

type StageBSessionDraft = {
  active: boolean;
  autoDetectAttempted: boolean;
  secretInputs: Record<string, string>;
  expandedAuth: Record<string, boolean>;
  seenActionableIds: Set<string>;
};

const sessionDraft: StageBSessionDraft = {
  active: false,
  autoDetectAttempted: false,
  secretInputs: {},
  expandedAuth: {},
  seenActionableIds: new Set<string>()
};

function notifyStageBBridge(): void {
  for (const listener of [...bridgeListeners]) {
    try {
      listener();
    } catch {
      /* isolate external store subscribers */
    }
  }
}

function updateStageBBridge(patch: Partial<StageBBridgeState>): void {
  const next: StageBBridgeState = { ...bridgeState, ...patch };
  if (
    next.cardMounted === bridgeState.cardMounted &&
    next.openInlineFormCount === bridgeState.openInlineFormCount &&
    next.livePendingLoginCount === bridgeState.livePendingLoginCount &&
    next.batchConnectTriggered === bridgeState.batchConnectTriggered &&
    next.enterMapRequested === bridgeState.enterMapRequested &&
    next.syncedItemCount === bridgeState.syncedItemCount
  ) {
    return;
  }
  bridgeState = next;
  notifyStageBBridge();
}

export function subscribeStageBBridge(listener: () => void): () => void {
  bridgeListeners.add(listener);
  return () => {
    bridgeListeners.delete(listener);
  };
}

export function getStageBBridgeState(): StageBBridgeState {
  return bridgeState;
}

export function setStageBSyncedItemCount(count: number): void {
  const normalized = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  updateStageBBridge({ syncedItemCount: normalized });
}

export function resetStageBSession(): void {
  sessionDraft.active = false;
  sessionDraft.autoDetectAttempted = false;
  sessionDraft.secretInputs = {};
  sessionDraft.expandedAuth = {};
  sessionDraft.seenActionableIds.clear();
  updateStageBBridge({
    cardMounted: mountedStageBCards > 0,
    openInlineFormCount: 0,
    livePendingLoginCount: null,
    batchConnectTriggered: false,
    enterMapRequested: false,
    syncedItemCount: 0
  });
}

function markStageBBatchConnect(triggered: boolean): void {
  updateStageBBridge({ batchConnectTriggered: triggered });
}

function requestStageBEnterMap(): void {
  updateStageBBridge({ enterMapRequested: true, batchConnectTriggered: false });
}

function classifyUnreachableGuidance(
  evaluation: Extract<HonestRowEvaluation, { kind: 'unreachable' }>,
  reachReason?: string,
  reachStatusCode?: number
): 'tls-untrusted-ca' | 'proxy-error' | 'generic' {
  const combined = `${evaluation.endpointLabel} ${reachReason ?? ''}`;
  if (
    evaluation.isTlsUntrustedCa ||
    evaluation.diagnosticKind === 'tls-untrusted-ca' ||
    /\b(?:SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_VERIFY_LEAF_SIGNATURE|DEPTH_ZERO_SELF_SIGNED_CERT|CERT_HAS_EXPIRED|ERR_TLS_CERT_ALTNAME_INVALID|UNABLE_TO_GET_ISSUER_CERT)\b|自签.*证书|证书未受信任|untrusted.*ca/i.test(combined)
  ) {
    return 'tls-untrusted-ca';
  }
  if (
    reachStatusCode === 407 ||
    String(evaluation.diagnosticKind ?? '').toLowerCase().includes('proxy') ||
    /\b(?:proxy|407|HTTPS_PROXY|HTTP_PROXY|NO_PROXY|ERR_PROXY|ECONNREFUSED.*proxy|tunneling socket)\b|代理/i.test(combined)
  ) {
    return 'proxy-error';
  }
  return 'generic';
}

export function createStageBLoginCard(React: WorkbenchReact) {
  const h = React.createElement;

  return function StageBLoginCard({
    workshopPluginActive,
    onOpenDrawer,
    onSyncCompleted,
    onViewerIdentityChanged
  }: StageBLoginCardProps) {
    const state = useConnectionCapabilities(React, {
      initialWorkshopPluginActive: workshopPluginActive,
      onSyncCompleted,
      onViewerIdentityChanged
    });
    const bridge = React.useSyncExternalStore(subscribeStageBBridge, getStageBBridgeState);
    const [selectedPersonId, setSelectedPersonId] = React.useState('');
    const [identityMenuOpen, setIdentityMenuOpen] = React.useState(false);
    const identityWrapRef = React.useRef<HTMLDivElement | null>(null);
    const restoredDraftRef = React.useRef(false);

    React.useEffect(() => {
      if (!identityMenuOpen || typeof document === 'undefined') return;
      const onPointerDown = (event: Event) => {
        if (!identityWrapRef.current?.contains(event.target as Node)) {
          setIdentityMenuOpen(false);
        }
      };
      document.addEventListener('pointerdown', onPointerDown, true);
      return () => {
        document.removeEventListener('pointerdown', onPointerDown, true);
      };
    }, [identityMenuOpen]);

    React.useEffect(() => {
      mountedStageBCards += 1;
      updateStageBBridge({ cardMounted: true });
      return () => {
        mountedStageBCards = Math.max(0, mountedStageBCards - 1);
        if (mountedStageBCards === 0) {
          updateStageBBridge({ cardMounted: false, openInlineFormCount: 0 });
        }
      };
    }, []);

    // Preserve unsaved multi-row draft inputs if viewerKey transitions mid-Stage-B,
    // while wiping immediately via `resetStageBSession()` once Stage B exits.
    React.useEffect(() => {
      if (!restoredDraftRef.current) {
        restoredDraftRef.current = true;
        if (sessionDraft.active) {
          const hasSavedExpanded = Object.keys(sessionDraft.expandedAuth).some(k => sessionDraft.expandedAuth[k]);
          const hasSavedSecrets = Object.keys(sessionDraft.secretInputs).some(k => Boolean(sessionDraft.secretInputs[k]));
          if (hasSavedExpanded) state.setExpandedAuth({ ...sessionDraft.expandedAuth });
          if (hasSavedSecrets) state.setSecretInputs({ ...sessionDraft.secretInputs });
          if (hasSavedExpanded || hasSavedSecrets) return;
        }
        sessionDraft.active = true;
      }
      sessionDraft.expandedAuth = { ...state.expandedAuth };
      sessionDraft.secretInputs = { ...state.secretInputs };
    }, [state.expandedAuth, state.secretInputs]);

    // Silently probe & reuse local CLI credentials (`gh` / `glab` / `git`) once per Stage B session
    // without blocking interactive login buttons or surfacing a noisy banner when zero match.
    React.useEffect(() => {
      if (sessionDraft.autoDetectAttempted) return;
      sessionDraft.autoDetectAttempted = true;
      void state.runDetectLocalAuth({ silent: true });
    }, []);

    const initialLoading = !state.caps && !state.overview && state.sourceRows.length === 0;

    type EvaluatedRow = {
      readonly item: SourceRow;
      readonly isPublic: boolean;
      readonly isBrowserAuth: boolean;
      readonly evaluation: HonestRowEvaluation;
      readonly isExpanded: boolean;
      readonly showForm: boolean;
    };

    const evaluatedRows: readonly EvaluatedRow[] = state.sourceRows.map(item => {
      const isPublic = item.authMode === 'public';
      const isBrowserAuth = item.authMode === 'browser-session' || item.authChannel === 'Auth-B';
      const evaluation = evaluateHonestSourceState(item, state.reachabilityMap, state.runtimeSourceById);
      if (evaluation.kind === 'needs-login' || evaluation.kind === 'unreachable' || evaluation.kind === 'stale') {
        sessionDraft.seenActionableIds.add(item.sourceInstanceId);
      }
      const isExpanded = Boolean(state.expandedAuth[item.sourceInstanceId]);
      const showForm = !isPublic && isExpanded && (evaluation.kind === 'needs-login' || evaluation.kind === 'unreachable');
      return { item, isPublic, isBrowserAuth, evaluation, isExpanded, showForm };
    });

    const openInlineFormCount = evaluatedRows.filter(r => r.showForm).length;
    const hasBatchConnectableRow = evaluatedRows.some(
      r => r.evaluation.kind === 'needs-login' && (r.isBrowserAuth || !r.showForm)
    );
    const livePendingCount = initialLoading ? null : state.actionableAuthCount;

    React.useEffect(() => {
      updateStageBBridge({
        openInlineFormCount,
        livePendingLoginCount: livePendingCount
      });
    }, [openInlineFormCount, livePendingCount]);

    // Partition rows: keep main list laser-focused on actionable sources (plus any source
    // connected during this active Stage B session so it updates calmly in place to `已连接`
    // without layout jump), while collapsing pre-ready / `免凭据` rows into a quiet 1-line summary.
    const focusRows: EvaluatedRow[] = [];
    const collapsedReadyRows: EvaluatedRow[] = [];
    for (const row of evaluatedRows) {
      if (row.evaluation.kind !== 'healthy' || sessionDraft.seenActionableIds.has(row.item.sourceInstanceId)) {
        focusRows.push(row);
      } else {
        collapsedReadyRows.push(row);
      }
    }

    const renderInlineCredentialForm = (item: SourceRow, isBrowserAuth: boolean) => {
      const jenkinsHint = !isBrowserAuth && isJenkinsSource(item);
      const inputVal = state.secretInputs[item.sourceInstanceId] ?? '';
      const isRowSaving = Boolean(state.savingBySource[item.sourceInstanceId]);
      return h('div', { className: 'wn-stageb-cred', 'data-stageb-cred-form': item.sourceInstanceId },
        isBrowserAuth && h('button', {
          type: 'button',
          className: 'wn-stageb-login-btn',
          disabled: state.busy || isRowSaving,
          'data-cred-renew-browser': item.sourceInstanceId,
          onClick: () => {
            sessionDraft.seenActionableIds.add(item.sourceInstanceId);
            markStageBBatchConnect(false);
            void state.renewBrowserCookie(item);
          }
        }, msg('浏览器一键登录')),
        h('div', { className: 'wn-stageb-cred-row' },
          h('input', {
            type: 'password',
            className: 'wn-stageb-input',
            value: inputVal,
            'aria-label': `${item.label} ${isBrowserAuth ? tr('会话 Cookie Header', 'Session Cookie Header') : jenkinsHint ? msg('用户名:API Token') : msg('个人只读凭据')}`,
            placeholder: isBrowserAuth
              ? msg('或粘贴 Cookie Header…')
              : jenkinsHint
                ? msg('用户名:API Token')
                : msg('粘贴个人只读凭据 / API Token…'),
            'data-stageb-input': item.sourceInstanceId,
            'data-cred-input': item.sourceInstanceId,
            onChange: (e: any) => {
              markStageBBatchConnect(false);
              state.setSecretInputs(p => ({ ...p, [item.sourceInstanceId]: e.target.value }));
            },
            onKeyDown: (e: KeyboardEvent) => {
              if (e.key === 'Enter' && inputVal.trim() && !isRowSaving) {
                e.preventDefault();
                sessionDraft.seenActionableIds.add(item.sourceInstanceId);
                markStageBBatchConnect(false);
                void state.saveCredential(item);
              }
            }
          }),
          h('button', {
            type: 'button',
            className: 'wn-stageb-save-btn',
            disabled: isRowSaving || !inputVal.trim(),
            'data-stageb-save': item.sourceInstanceId,
            'data-cred-save': item.sourceInstanceId,
            onClick: () => {
              sessionDraft.seenActionableIds.add(item.sourceInstanceId);
              markStageBBatchConnect(false);
              void state.saveCredential(item);
            }
          }, isRowSaving ? msg('保存中…') : msg('保存并同步'))),
        jenkinsHint && h('small', {
          className: 'wn-stageb-hint',
          'data-jenkins-auth-hint': item.sourceInstanceId
        }, msg('Jenkins 格式：用户名:API Token')));
    };

    const renderFocusRow = ({ item, isPublic, isBrowserAuth, evaluation, isExpanded, showForm }: EvaluatedRow) => {
      const reach = state.reachabilityMap[item.sourceInstanceId];
      const unreachableGuidance = evaluation.kind === 'unreachable'
        ? classifyUnreachableGuidance(evaluation, reach?.reason, reach?.statusCode)
        : 'generic';
      return h('div', {
        key: item.sourceInstanceId,
        className: 'wn-stageb-row',
        role: 'listitem',
        'data-stageb-source': item.sourceInstanceId
      },
        h('div', { className: 'wn-stageb-row-main' },
          h('div', { className: 'wn-stageb-source-meta' },
            h('strong', { className: 'wn-stageb-source-name' }, item.label),
            evaluation.kind === 'unreachable' && (
              unreachableGuidance === 'tls-untrusted-ca'
                ? h('div', {
                    className: 'wn-tls-meta',
                    'data-diagnostic-kind': 'tls-untrusted-ca'
                  },
                    h('small', { className: 'wn-stageb-sub warn' }, msg('企业自签 HTTPS 证书未受信任')),
                    h('details', { className: 'wn-tls-help' },
                      h('summary', { 'data-tls-ca-help-toggle': item.sourceInstanceId }, msg('如何信任')),
                      h('p', { className: 'wn-tls-help-body' },
                        msg('在系统根证书中信任企业 CA，或设置环境变量 NODE_EXTRA_CA_CERTS 指向企业根证书 PEM 文件后重启工作台。'))))
                : unreachableGuidance === 'proxy-error'
                  ? h('div', {
                      className: 'wn-tls-meta',
                      'data-diagnostic-kind': 'proxy-error',
                      'data-proxy-guidance': item.sourceInstanceId
                    },
                      h('small', { className: 'wn-stageb-sub warn' }, msg('检测到企业代理阻断或配置异常')),
                      h('details', { className: 'wn-tls-help' },
                        h('summary', { 'data-proxy-help-toggle': item.sourceInstanceId }, msg('如何排查代理')),
                        h('p', { className: 'wn-tls-help-body' },
                          msg('请检查环境变量 HTTPS_PROXY / HTTP_PROXY 与 NO_PROXY（建议将内网域名加入 NO_PROXY，避免内网请求被代理拦截），调整后重新检查连通状态。'))))
                  : h('small', {
                      className: 'wn-stageb-sub warn',
                      ...(evaluation.diagnosticKind ? { 'data-diagnostic-kind': evaluation.diagnosticKind } : {})
                    }, evaluation.endpointLabel)
            )),
          evaluation.kind === 'unreachable'
            ? h('div', { className: 'wn-stageb-actions' },
                unreachableGuidance === 'tls-untrusted-ca'
                  ? h('span', {
                      className: 'wn-stageb-state warn',
                      'data-tls-ca-warning': item.sourceInstanceId
                    }, msg('证书未受信任'))
                  : unreachableGuidance === 'proxy-error'
                    ? h('span', {
                        className: 'wn-stageb-state warn',
                        'data-proxy-warning': item.sourceInstanceId
                      }, msg('代理阻断'))
                    : h('span', { className: 'wn-stageb-state warn' }, msg('不可达')),
                !isPublic && h('button', {
                  type: 'button',
                  className: 'wn-stageb-override',
                  disabled: Boolean(state.savingBySource[item.sourceInstanceId]),
                  'data-stageb-override': item.sourceInstanceId,
                  'data-try-login-anyway': item.sourceInstanceId,
                  onClick: () => {
                    if (isExpanded) {
                      state.setExpandedAuth(p => ({ ...p, [item.sourceInstanceId]: false }));
                      return;
                    }
                    markStageBBatchConnect(false);
                    state.setExpandedAuth(p => ({ ...p, [item.sourceInstanceId]: true }));
                    if (isBrowserAuth) {
                      void state.runConnectBatch({
                        allowUnreachableOverride: true,
                        sourceIds: [item.sourceInstanceId]
                      });
                    }
                  }
                }, isExpanded ? msg('收起') : msg('仍尝试登录')))
            : evaluation.kind === 'needs-login'
              ? h('div', { className: 'wn-stageb-actions' },
                  h('span', { className: 'wn-stageb-pill' },
                    evaluation.expired ? msg('已过期') : msg('待登录')),
                  h('button', {
                    type: 'button',
                    className: 'wn-stageb-login-btn' + (!isBrowserAuth && isExpanded ? ' is-open' : ''),
                    disabled: isBrowserAuth ? state.busy : Boolean(state.savingBySource[item.sourceInstanceId]),
                    'data-stageb-login': item.sourceInstanceId,
                    onClick: () => {
                      markStageBBatchConnect(false);
                      if (isBrowserAuth) {
                        sessionDraft.seenActionableIds.add(item.sourceInstanceId);
                        void state.renewBrowserCookie(item);
                        return;
                      }
                      state.setExpandedAuth(p => ({ ...p, [item.sourceInstanceId]: !isExpanded }));
                    }
                  }, !isBrowserAuth && isExpanded
                    ? msg('收起')
                    : evaluation.expired
                      ? msg('重新登录')
                      : msg('登录')))
              : evaluation.kind === 'stale'
                ? renderEpistemicBadge(
                    h,
                    deriveEpistemicAssessment(null, { itemStale: true }),
                    { surface: 'drawer', compact: true }
                  )
                : h('span', { className: 'wn-stageb-state ok' },
                    isPublic ? msg('免凭据') : msg('已连接'))),
        showForm && renderInlineCredentialForm(item, isBrowserAuth));
    };

    const vi = state.viewerIdentity;
    const showIdentityPrompt = Boolean(vi && vi.candidates.length > 0 && !vi.matched);
    const effectivePersonId = (() => {
      if (!vi || vi.candidates.length === 0) return '';
      if (selectedPersonId && vi.candidates.some(c => c.id === selectedPersonId)) return selectedPersonId;
      if (vi.currentPersonId && vi.candidates.some(c => c.id === vi.currentPersonId)) return vi.currentPersonId;
      return vi.candidates[0]?.id ?? '';
    })();

    const allCollapsedArePublic = collapsedReadyRows.length > 0 && collapsedReadyRows.every(r => r.isPublic);
    const collapsedSummaryText = allCollapsedArePublic
      ? `${msg('另有 ')}${collapsedReadyRows.length}${msg(' 个免凭据源已就绪')}`
      : `${msg('另有 ')}${collapsedReadyRows.length}${msg(' 个数据源已就绪')}`;
    const hasSyncedDataReady = bridge.syncedItemCount > 0;
    const showBatchConnectCta = !hasSyncedDataReady && hasBatchConnectableRow;
    const showFooter = hasSyncedDataReady || showBatchConnectCta || Boolean(onOpenDrawer);

    return h('div', {
      className: 'wn-status wn-welcome-inner wn-stageb-card',
      role: 'region',
      'data-stage-b-onboarding': '',
      'aria-label': msg('登录个人只读凭据，点亮业务地图')
    },
      h('div', { className: 'wn-stageb-head' },
        h('span', { className: 'wn-welcome-tag wn-stageb-tag' }, msg('企业空间已就绪')),
        h('h2', { className: 'wn-stageb-title' }, msg('登录个人只读凭据，点亮业务地图')),
        h('p', { className: 'wn-stageb-trust' },
          msg('仅本机只读访问 · 自动复用本机已登录工具 · 登录后后台自动同步'))),

      state.banner && h('div', {
        className: 'wn-stageb-banner ' + state.banner.tone,
        role: 'status',
        'data-stageb-banner': ''
      }, h('span', null, state.banner.text)),

      (initialLoading || state.sourceRows.length === 0 || focusRows.length > 0) &&
        h('div', { className: 'wn-stageb-list', role: 'list' },
          initialLoading
            ? h('div', { className: 'wn-stageb-empty' }, msg('正在读取平台连接状态…'))
            : state.sourceRows.length === 0
              ? h('div', { className: 'wn-stageb-empty' }, tr('当前未声明需要连接的业务平台数据源。', 'No business platform data sources declared yet.'))
              : focusRows.map(renderFocusRow)),

      !initialLoading && collapsedReadyRows.length > 0 && h('details', {
        className: 'wn-stageb-ready-summary',
        open: focusRows.length === 0 ? true : undefined,
        'data-stageb-ready-summary': ''
      },
        h('summary', { 'data-stageb-ready-toggle': '' }, collapsedSummaryText),
        h('div', { className: 'wn-stageb-ready-list', role: 'list' },
          collapsedReadyRows.map(({ item, isPublic }) =>
            h('div', {
              key: item.sourceInstanceId,
              className: 'wn-stageb-ready-item',
              role: 'listitem',
              'data-stageb-source': item.sourceInstanceId
            },
              h('span', null, item.label),
              h('span', null, isPublic ? msg('免凭据') : msg('正常')))))),

      showIdentityPrompt && vi && (() => {
        const selectedCandidate = vi.candidates.find(c => c.id === effectivePersonId) ?? vi.candidates[0];
        const selectedLabel = selectedCandidate
          ? (selectedCandidate.role ? `${selectedCandidate.name} · ${selectedCandidate.role}` : selectedCandidate.name)
          : msg('请选择');
        const pickerDisabled = state.busy || state.confirmingIdentity;
        const stepCandidate = (delta: number) => {
          if (vi.candidates.length === 0) return;
          const idx = Math.max(0, vi.candidates.findIndex(c => c.id === effectivePersonId));
          const next = vi.candidates[(idx + delta + vi.candidates.length) % vi.candidates.length];
          if (next) setSelectedPersonId(next.id);
        };
        return h('div', {
          className: 'wn-stageb-identity',
          'data-viewer-identity-section': '',
          'data-stageb-identity-picker': ''
        },
          h('span', {
            className: 'wn-stageb-identity-label',
            title: msg('未自动匹配，请选择本人以启用「我的工作」')
          }, msg('确认我的业务身份')),
          h('div', {
            ref: identityWrapRef,
            className: 'wn-select-wrap',
            onKeyDown: (e: KeyboardEvent) => {
              if (e.key === 'Escape' && identityMenuOpen) {
                e.preventDefault();
                e.stopPropagation();
                setIdentityMenuOpen(false);
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                e.stopPropagation();
                if (!identityMenuOpen) setIdentityMenuOpen(true);
                else stepCandidate(1);
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                e.stopPropagation();
                if (!identityMenuOpen) setIdentityMenuOpen(true);
                else stepCandidate(-1);
              }
            }
          },
            h('button', {
              type: 'button',
              className: 'wn-stageb-select wn-select-trigger',
              disabled: pickerDisabled,
              'aria-label': msg('确认我的业务身份'),
              'aria-haspopup': 'listbox',
              'aria-expanded': identityMenuOpen,
              'data-viewer-identity-select': effectivePersonId,
              onClick: () => setIdentityMenuOpen(open => !open)
            },
              h('span', { className: 'wn-select-value' }, selectedLabel),
              h('svg', {
                className: 'wn-select-caret',
                width: 13,
                height: 13,
                viewBox: '0 0 16 16',
                fill: 'none',
                'aria-hidden': true
              }, h('path', {
                d: 'M4 6l4 4 4-4',
                stroke: 'currentColor',
                strokeWidth: 1.7,
                strokeLinecap: 'round',
                strokeLinejoin: 'round'
              }))),
            identityMenuOpen && !pickerDisabled && h('div', {
              className: 'wn-select-menu',
              role: 'listbox',
              'aria-label': msg('确认我的业务身份')
            }, vi.candidates.map(c => {
              const chosen = c.id === effectivePersonId;
              return h('button', {
                key: c.id,
                type: 'button',
                role: 'option',
                className: 'wn-select-option',
                'aria-selected': chosen,
                'data-viewer-identity-option': c.id,
                onClick: () => {
                  setSelectedPersonId(c.id);
                  setIdentityMenuOpen(false);
                }
              },
                h('span', { className: 'wn-select-option-main' },
                  h('b', null, c.name),
                  c.role && h('small', null, c.role)),
                chosen && h('svg', {
                  width: 14,
                  height: 14,
                  viewBox: '0 0 16 16',
                  fill: 'none',
                  'aria-hidden': true
                }, h('path', {
                  d: 'M3.5 8.5l3 3 6-7',
                  stroke: 'currentColor',
                  strokeWidth: 1.8,
                  strokeLinecap: 'round',
                  strokeLinejoin: 'round'
                })));
            }))),
          h('button', {
            type: 'button',
            className: 'wn-stageb-login-btn',
            disabled: pickerDisabled || !effectivePersonId,
            'data-confirm-viewer-identity': '',
            onClick: () => {
              setIdentityMenuOpen(false);
              void state.confirmViewerIdentity(effectivePersonId);
            }
          }, msg('确认身份')));
      })(),

      showFooter && h('div', { className: 'wn-stageb-foot' },
        hasSyncedDataReady
          ? h('button', {
              type: 'button',
              className: 'wn-primary wn-stageb-cta',
              'data-stageb-enter-map': '',
              onClick: () => requestStageBEnterMap()
            }, `${msg('进入业务地图（已同步 ')}${bridge.syncedItemCount}${msg(' 项）')}`)
          : showBatchConnectCta && h('button', {
              type: 'button',
              className: 'wn-primary wn-stageb-cta',
              disabled: state.busy,
              'data-stageb-connect-batch': '',
              onClick: () => {
                markStageBBatchConnect(true);
                void state.runConnectBatch({ allowUnreachableOverride: false });
              }
            }, msg('一键连接可达平台')),
        onOpenDrawer && h('button', {
          type: 'button',
          className: 'wn-stageb-secondary',
          'data-stageb-open-drawer': '',
          onClick: onOpenDrawer
        }, msg('查看全部连接设置'))));
  };
}
