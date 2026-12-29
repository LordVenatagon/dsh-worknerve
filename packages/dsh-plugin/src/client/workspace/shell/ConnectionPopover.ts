// Layer 1 · Minimal <5s Glanceable `平台连接` Popover (`[data-workshop-studio]`, 320px).
// Quiet neutral `正常`, amber `不可达` with `仍尝试登录` intranet override, Jenkins `用户名:API Token` hint,
// and honest Workshop cold-start gate when `@worknerve/dsh-workshop-plugin` is inactive.

import type { WorkbenchReact } from '../../atlas/WorkbenchApp.ts';
import { msg, tr } from '../i18n/locale.ts';
import { deriveEpistemicAssessment, renderEpistemicBadge } from './epistemicBadge.ts';
import { icon } from './ui.ts';
import {
  evaluateHonestSourceState,
  isJenkinsSource,
  useConnectionCapabilities,
  type CandidateSummary,
  type SourceRow,
  type WorkshopStudioProps
} from './useConnectionCapabilities.ts';

export function createConnectionPopover(React: WorkbenchReact) {
  const h = React.createElement;

  return function ConnectionPopover({
    workshopPluginActive: initialWorkshopPluginActive,
    onClose,
    onOpenSpaceDrawer,
    onGoToChat,
    onStartWorkshopChat,
    onSyncCompleted,
    checklistMode
  }: WorkshopStudioProps) {
    const state = useConnectionCapabilities(React, {
      initialWorkshopPluginActive,
      onSyncCompleted
    });
    const panelRef = React.useRef<HTMLElement | null>(null);

    React.useEffect(() => {
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      };
      const onPointerDown = (e: PointerEvent) => {
        if (!(e.target instanceof Node)) return;
        if (panelRef.current?.contains(e.target)) return;
        if (e.target instanceof Element && e.target.closest('[data-open-workshop]')) return;
        onClose();
      };
      document.addEventListener('keydown', onKeyDown, true);
      document.addEventListener('pointerdown', onPointerDown);
      return () => {
        document.removeEventListener('keydown', onKeyDown, true);
        document.removeEventListener('pointerdown', onPointerDown);
      };
    }, [onClose]);

    const startChatAction = onStartWorkshopChat ?? onGoToChat;
    const handleOpenWorkshopAction = startChatAction
      ? () => {
          onClose();
          startChatAction();
        }
      : undefined;
    const launchMaintenancePrompt = (prompt: string) => {
      onClose();
      if (onStartWorkshopChat) {
        onStartWorkshopChat({ prompt });
      } else {
        onGoToChat?.();
      }
    };

    const renderInlineCredentialStrip = (item: SourceRow, renewLabel?: string) => {
      const isBrowserAuth = item.authMode === 'browser-session' || item.authChannel === 'Auth-B';
      const jenkinsHint = !isBrowserAuth && isJenkinsSource(item);
      const inputVal = state.secretInputs[item.sourceInstanceId] ?? '';
      return h('div', { className: 'wn-ap-cred-form' },
        isBrowserAuth && h('button', {
          type: 'button',
          className: 'wn-ap-btn primary full',
          disabled: state.busy,
          'data-cred-renew-browser': item.sourceInstanceId,
          onClick: () => void state.renewBrowserCookie(item)
        }, renewLabel ?? msg('浏览器一键登录')),
        h('div', { className: 'wn-ap-cred-row' },
          h('input', {
            type: 'password',
            value: inputVal,
            placeholder: isBrowserAuth
              ? msg('或粘贴 Cookie Header…')
              : jenkinsHint
                ? msg('用户名:API Token')
                : msg('粘贴个人只读凭据 / API Token…'),
            'data-cred-input': item.sourceInstanceId,
            onChange: (e: any) => state.setSecretInputs(p => ({ ...p, [item.sourceInstanceId]: e.target.value }))
          }),
          h('button', {
            type: 'button',
            className: 'wn-ap-btn primary',
            disabled: state.busy || !inputVal.trim(),
            'data-cred-save': item.sourceInstanceId,
            onClick: () => void state.saveCredential(item)
          }, tr('连接', 'Connect'))),
        jenkinsHint && h('small', {
          className: 'wn-ap-cred-hint',
          'data-jenkins-auth-hint': item.sourceInstanceId
        }, msg('Jenkins 格式：用户名:API Token')));
    };

    const renderCandidates = (list: readonly CandidateSummary[]) =>
      list.length > 0 && h('div', { className: 'wn-ap-section' },
        h('div', { className: 'wn-ap-row between' },
          h('strong', { style: { fontSize: '12.5px' } }, msg('候选连接审批'))),
        list.map(cand => {
          const previewData = state.previewMap[cand.manifestPath];
          const candLabel = cand.platforms.length > 0
            ? cand.platforms.join(' · ')
            : tr(`${cand.topologyCount} 个企业平台配置`, `${cand.topologyCount} platform connection(s)`);
          return h('div', { key: cand.manifestPath, className: 'wn-ap-cand', 'data-candidate-pkg': cand.packageId },
            h('div', { className: 'wn-ap-row between' },
              h('strong', { style: { fontSize: '12.5px' } }, candLabel),
              cand.alreadyInstalled && h('span', { className: 'wn-ap-status ok' }, msg('已生效'))),
            h('div', { className: 'wn-ap-row' },
              h('button', {
                type: 'button',
                className: 'wn-ap-btn',
                disabled: state.busy,
                'data-studio-preview': cand.packageId,
                onClick: () => void state.runPreview(cand.manifestPath)
              }, msg('试跑预览')),
              h('button', {
                type: 'button',
                className: 'wn-ap-btn primary',
                disabled: state.busy,
                'data-studio-approve': cand.packageId,
                onClick: () => void state.runApprove(cand.manifestPath, cand.digest)
              }, cand.alreadyInstalled ? msg('重新打包生效') : msg('批准并生效'))),
            previewData && h('pre', {
              className: 'wn-ap-code',
              'data-studio-preview-result': cand.packageId
            }, JSON.stringify(previewData, null, 2)));
        }));

    return h('div', { className: 'wn-adapter-pop-wrap' },
      h('section', {
        ref: panelRef,
        role: 'dialog',
        className: 'wn-adapter-pop',
        'data-workshop-studio': '',
        'data-connection-popover': '',
        'data-checklist-mode': checklistMode ? 'true' : undefined,
        'aria-label': msg('平台连接')
      },
        h('header', { className: 'wn-ap-head' },
          h('div', { className: 'wn-ap-title' },
            h('strong', null, msg('平台连接'))),
          h('div', { className: 'wn-ap-head-tools' },
            state.isInstalled && h('button', {
              type: 'button',
              className: 'wn-ap-icon-btn',
              disabled: state.busy || state.refreshingReach,
              'data-refresh-reachability': '',
              'aria-label': msg('刷新连通状态'),
              'data-tip': msg('刷新连通状态'),
              onClick: () => void state.refreshReachability()
            }, icon(h, 'refresh', 14)),
            h('button', {
              type: 'button',
              className: 'wn-ap-close',
              onClick: onClose,
              'data-studio-close': '',
              'aria-label': msg('关闭')
            }, icon(h, 'close', 15)))),

        state.banner && h('div', {
          className: 'wn-ap-banner ' + state.banner.tone,
          role: 'status',
          'data-studio-banner': ''
        },
          h('span', null, state.banner.text),
          h('button', {
            type: 'button',
            onClick: () => state.setBanner(null),
            'aria-label': msg('关闭')
          }, icon(h, 'close', 13))),

        h('div', { className: 'wn-ap-body' },
          !state.isInstalled && h('div', { className: 'wn-ap-intro' },
            h('p', null, msg('尚未配置企业平台连接，请在专属「Adapter 工作坊」工作区中直接用自然语言探索、构建并启用。')),
            state.workshopPluginActive === false
              ? h('p', {
                  className: 'wn-ap-plugin-guide',
                  'data-workshop-plugin-inactive': ''
                }, msg('尚未启用工作坊插件（请在 DSH 插件中启用 @worknerve/dsh-workshop-plugin）'))
              : handleOpenWorkshopAction && h('button', {
                  type: 'button',
                  className: 'wn-primary',
                  'data-open-workshop-panel': '',
                  'data-start-workshop-chat': '',
                  onClick: handleOpenWorkshopAction
                }, msg('接入数据源')),
            onOpenSpaceDrawer && h('button', {
              type: 'button',
              className: 'wn-ap-btn full',
              'data-popover-install-package': '',
              onClick: onOpenSpaceDrawer
            }, msg('安装团队连接包')),
            renderCandidates(state.visibleCandidates)),

          state.isInstalled && state.actionableAuthCount >= 1 && h('div', { className: 'wn-ap-batch', 'data-connect-batch-bar': '' },
            h('button', {
              type: 'button',
              className: 'wn-ap-btn primary',
              disabled: state.busy,
              'data-connect-batch': '',
              onClick: () => void state.runConnectBatch()
            }, `${msg('一键连接')} (${state.actionableAuthCount})`),
            h('button', {
              type: 'button',
              className: 'wn-ap-text-btn',
              disabled: state.busy,
              'data-detect-local-auth': '',
              onClick: () => void state.runDetectLocalAuth()
            }, msg('检测本机登录'))),

          state.isInstalled && h('div', { className: 'wn-ap-sources' },
            state.sourceRows.length === 0
              ? h('small', { className: 'wn-ap-muted' }, msg('当前未声明需要连接的平台数据源。'))
              : state.sourceRows.map(item => {
                  const isPublic = item.authMode === 'public';
                  const evaluation = evaluateHonestSourceState(item, state.reachabilityMap, state.runtimeSourceById);
                  const isExpanded = Boolean(state.expandedAuth[item.sourceInstanceId]);
                  const showForm = !isPublic && isExpanded && (evaluation.kind === 'needs-login' || evaluation.kind === 'unreachable');
                  return h('div', {
                    key: item.sourceInstanceId,
                    className: 'wn-ap-source',
                    'data-source-card': item.sourceInstanceId
                  },
                    h('div', { className: 'wn-ap-row between' },
                      h('div', { className: 'wn-ap-source-meta' },
                        h('strong', null, item.label),
                        evaluation.kind === 'unreachable' &&
                          h('small', { className: 'wn-ap-source-sub warn' }, evaluation.endpointLabel)),
                      evaluation.kind === 'unreachable'
                        ? h('div', { className: 'wn-sd-source-actions' },
                            h('span', { className: 'wn-ap-state-text warn' }, msg('不可达')),
                            !isPublic && h('button', {
                              type: 'button',
                              className: 'wn-ap-override-link',
                              disabled: state.busy,
                              'data-try-login-anyway': item.sourceInstanceId,
                              onClick: () => {
                                if (isExpanded) {
                                  state.setExpandedAuth(p => ({ ...p, [item.sourceInstanceId]: false }));
                                  return;
                                }
                                state.setExpandedAuth(p => ({ ...p, [item.sourceInstanceId]: true }));
                                void state.runConnectBatch({
                                  allowUnreachableOverride: true,
                                  sourceIds: [item.sourceInstanceId]
                                });
                              }
                            }, isExpanded ? msg('收起') : msg('仍尝试登录')))
                        : evaluation.kind === 'needs-login'
                          ? h('button', {
                              type: 'button',
                              className: 'wn-ap-login-btn',
                              'data-source-login-btn': item.sourceInstanceId,
                              onClick: () => state.setExpandedAuth(p => ({ ...p, [item.sourceInstanceId]: !isExpanded }))
                            }, evaluation.expired ? msg('重新登录') : msg('登录'))
                          : evaluation.kind === 'stale'
                            ? renderEpistemicBadge(
                                h,
                                deriveEpistemicAssessment(null, { itemStale: true }),
                                { surface: 'popover', compact: true }
                              )
                            : h('span', { className: 'wn-ap-state-text' }, isPublic ? msg('免凭据') : msg('正常'))),
                    showForm && renderInlineCredentialStrip(item));
                })),

          state.isInstalled && h('div', {
            className: 'wn-ap-section',
            'data-adapter-maintenance-section': ''
          },
            h('div', { className: 'wn-ap-row between' },
              h('strong', { style: { fontSize: '12.5px' } }, tr('维护当前 Adapter', 'Maintain current Adapter')),
              state.installedPkg?.packageVersion && h('span', { className: 'wn-ap-state-text' }, `v${state.installedPkg.packageVersion}`)),
            h('div', {
              style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }
            },
              h('button', {
                type: 'button',
                className: 'wn-ap-btn',
                disabled: state.busy || state.workshopPluginActive === false || !startChatAction,
                'data-maint-action': 'sources',
                title: state.workshopPluginActive === false ? msg('尚未启用工作坊插件（请在 DSH 插件中启用 @worknerve/dsh-workshop-plugin）') : undefined,
                onClick: () => launchMaintenancePrompt('请帮我维护当前企业 Adapter：新增或调整接入的数据源（补充新平台、修改地址或认证方式），并重新试跑预览与验证。')
              }, tr('新增 / 调整数据源', 'Add / adjust sources')),
              h('button', {
                type: 'button',
                className: 'wn-ap-btn',
                disabled: state.busy || state.workshopPluginActive === false || !startChatAction,
                'data-maint-action': 'semantics',
                title: state.workshopPluginActive === false ? msg('尚未启用工作坊插件（请在 DSH 插件中启用 @worknerve/dsh-workshop-plugin）') : undefined,
                onClick: () => launchMaintenancePrompt('请帮我维护当前企业 Adapter：检查并修正字段映射、状态口径、时间字段或跨平台关联规则，并运行试跑预览确认效果。')
              }, tr('修正字段与状态口径', 'Fix fields & statuses')),
              h('button', {
                type: 'button',
                className: 'wn-ap-btn',
                disabled: state.busy || state.workshopPluginActive === false || !startChatAction,
                'data-maint-action': 'publish',
                title: state.workshopPluginActive === false ? msg('尚未启用工作坊插件（请在 DSH 插件中启用 @worknerve/dsh-workshop-plugin）') : undefined,
                onClick: () => launchMaintenancePrompt('请帮我把当前企业 Adapter 的最新更新发布到团队仓库（完成零密钥与 Holdout 核验后发起受控发布审批）。')
              }, tr('发布更新到团队仓库', 'Publish update to repo')),
              h('button', {
                type: 'button',
                className: 'wn-ap-btn',
                disabled: state.busy || (!onOpenSpaceDrawer && !startChatAction),
                'data-maint-action': 'versions',
                onClick: () => {
                  onClose();
                  if (onOpenSpaceDrawer) {
                    onOpenSpaceDrawer();
                  } else {
                    startChatAction?.();
                  }
                }
              }, tr('版本与回滚', 'Versions & rollback'))))),

        (Boolean(state.isInstalled && state.workshopPluginActive !== false && handleOpenWorkshopAction) || Boolean(onOpenSpaceDrawer)) && h('footer', { className: 'wn-ap-foot' },
          state.isInstalled && state.workshopPluginActive !== false && handleOpenWorkshopAction && h('button', {
            type: 'button',
            className: 'wn-ap-foot-link',
            'data-open-workshop-panel': '',
            'data-start-workshop-chat': '',
            onClick: handleOpenWorkshopAction
          },
            h('span', null, msg('接入数据源')),
            icon(h, 'external', 13)),
          onOpenSpaceDrawer && h('button', {
            type: 'button',
            className: 'wn-ap-foot-link',
            'data-open-space-drawer': '',
            onClick: onOpenSpaceDrawer
          },
            h('span', null, msg('空间与规则管理')),
            icon(h, 'chevron-right', 14)))));
  };
}
