// Stage B · Member Day-1 Login Guidance Card (`[data-stage-b-onboarding]`).
// Calm, zero-jargon, zero-emoji inline login scaffolding when an Enterprise Adapter
// is installed, no business facts have synced yet, and >=1 source needs login or is unreachable.
// Auto-dissolves the instant synced business facts arrive on the workspace stream.

import type { WorkbenchReact } from '../../atlas/WorkbenchApp.ts';
import { msg } from '../i18n/locale.ts';
import {
  evaluateHonestSourceState,
  isJenkinsSource,
  useConnectionCapabilities,
  type SourceRow
} from './useConnectionCapabilities.ts';

export interface StageBLoginCardProps {
  workshopPluginActive?: boolean;
  onOpenDrawer?: () => void;
  onSyncCompleted?: () => void;
  onViewerIdentityChanged?: () => void;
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
    const [selectedPersonId, setSelectedPersonId] = React.useState('');
    const autoDetectAttemptedRef = React.useRef(false);

    // Silently probe & reuse local CLI credentials (`gh` / `glab` / `git`) once on mount
    // without blocking interactive login buttons or surfacing a noisy banner when zero match.
    React.useEffect(() => {
      if (autoDetectAttemptedRef.current) return;
      autoDetectAttemptedRef.current = true;
      void state.runDetectLocalAuth({ silent: true });
    }, []);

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
          onClick: () => void state.renewBrowserCookie(item)
        }, msg('浏览器一键登录')),
        h('div', { className: 'wn-stageb-cred-row' },
          h('input', {
            type: 'password',
            className: 'wn-stageb-input',
            value: inputVal,
            placeholder: isBrowserAuth
              ? msg('或粘贴 Cookie Header…')
              : jenkinsHint
                ? msg('用户名:API Token')
                : msg('粘贴个人只读凭据 / API Token…'),
            'data-stageb-input': item.sourceInstanceId,
            'data-cred-input': item.sourceInstanceId,
            onChange: (e: any) => state.setSecretInputs(p => ({ ...p, [item.sourceInstanceId]: e.target.value })),
            onKeyDown: (e: KeyboardEvent) => {
              if (e.key === 'Enter' && inputVal.trim() && !isRowSaving) {
                e.preventDefault();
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
            onClick: () => void state.saveCredential(item)
          }, isRowSaving ? msg('保存中…') : msg('保存并同步'))),
        jenkinsHint && h('small', {
          className: 'wn-stageb-hint',
          'data-jenkins-auth-hint': item.sourceInstanceId
        }, msg('Jenkins 格式：用户名:API Token')));
    };

    const initialLoading = !state.caps && !state.overview && state.sourceRows.length === 0;
    const vi = state.viewerIdentity;
    const showIdentityPrompt = Boolean(vi && vi.candidates.length > 0 && !vi.matched);
    const effectivePersonId = (() => {
      if (!vi || vi.candidates.length === 0) return '';
      if (selectedPersonId && vi.candidates.some(c => c.id === selectedPersonId)) return selectedPersonId;
      if (vi.currentPersonId && vi.candidates.some(c => c.id === vi.currentPersonId)) return vi.currentPersonId;
      return vi.candidates[0]?.id ?? '';
    })();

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

      h('div', { className: 'wn-stageb-list', role: 'list' },
        initialLoading
          ? h('div', { className: 'wn-stageb-empty' }, msg('正在读取平台连接状态…'))
          : state.sourceRows.length === 0
            ? h('div', { className: 'wn-stageb-empty' }, msg('当前未声明需要连接的平台数据源。'))
            : state.sourceRows.map(item => {
                const isPublic = item.authMode === 'public';
                const isBrowserAuth = item.authMode === 'browser-session' || item.authChannel === 'Auth-B';
                const evaluation = evaluateHonestSourceState(item, state.reachabilityMap, state.runtimeSourceById);
                const isExpanded = Boolean(state.expandedAuth[item.sourceInstanceId]);
                const showForm = !isPublic && isExpanded && (evaluation.kind === 'needs-login' || evaluation.kind === 'unreachable');

                return h('div', {
                  key: item.sourceInstanceId,
                  className: 'wn-stageb-row',
                  role: 'listitem',
                  'data-stageb-source': item.sourceInstanceId
                },
                  h('div', { className: 'wn-stageb-row-main' },
                    h('div', { className: 'wn-stageb-source-meta' },
                      h('strong', { className: 'wn-stageb-source-name' }, item.label),
                      evaluation.kind === 'unreachable' &&
                        h('small', {
                          className: 'wn-stageb-sub warn',
                          ...(evaluation.diagnosticKind ? { 'data-diagnostic-kind': evaluation.diagnosticKind } : {})
                        }, evaluation.endpointLabel)),
                    evaluation.kind === 'unreachable'
                      ? h('div', { className: 'wn-stageb-actions' },
                          evaluation.isTlsUntrustedCa
                            ? h('span', {
                                className: 'wn-stageb-state warn',
                                'data-tls-ca-warning': item.sourceInstanceId
                              }, msg('证书未受信任'))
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
                              className: 'wn-stageb-login-btn',
                              disabled: isBrowserAuth ? state.busy : Boolean(state.savingBySource[item.sourceInstanceId]),
                              'data-stageb-login': item.sourceInstanceId,
                              onClick: () => {
                                if (isBrowserAuth) {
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
                          ? h('span', { className: 'wn-stageb-state warn' }, msg('暂不可达 · 保留历史'))
                          : h('span', { className: 'wn-stageb-state' },
                              isPublic ? msg('免凭据') : msg('正常'))),
                  showForm && renderInlineCredentialForm(item, isBrowserAuth));
              })),

      showIdentityPrompt && vi && h('div', {
        className: 'wn-stageb-identity',
        'data-viewer-identity-section': '',
        'data-stageb-identity-picker': ''
      },
        h('span', {
          className: 'wn-stageb-identity-label',
          title: msg('未自动匹配，请选择本人以启用「我的工作」')
        }, msg('确认我的业务身份')),
        h('select', {
          className: 'wn-stageb-select',
          value: effectivePersonId,
          disabled: state.busy || state.confirmingIdentity,
          'aria-label': msg('确认我的业务身份'),
          'data-viewer-identity-select': '',
          onChange: (e: any) => setSelectedPersonId(String(e.target.value ?? ''))
        }, vi.candidates.map(c =>
          h('option', { key: c.id, value: c.id }, c.role ? `${c.name} · ${c.role}` : c.name))),
        h('button', {
          type: 'button',
          className: 'wn-stageb-login-btn',
          disabled: state.busy || state.confirmingIdentity || !effectivePersonId,
          'data-confirm-viewer-identity': '',
          onClick: () => void state.confirmViewerIdentity(effectivePersonId)
        }, msg('确认身份'))),

      (state.actionableAuthCount >= 1 || Boolean(onOpenDrawer)) && h('div', { className: 'wn-stageb-foot' },
        state.actionableAuthCount >= 1 && h('button', {
          type: 'button',
          className: 'wn-primary wn-stageb-cta',
          disabled: state.busy,
          'data-stageb-connect-batch': '',
          onClick: () => void state.runConnectBatch({ allowUnreachableOverride: false })
        }, msg('一键连接可达平台')),
        onOpenDrawer && h('button', {
          type: 'button',
          className: 'wn-stageb-secondary',
          'data-stageb-open-drawer': '',
          onClick: onOpenDrawer
        }, msg('查看全部连接设置'))));
  };
}
