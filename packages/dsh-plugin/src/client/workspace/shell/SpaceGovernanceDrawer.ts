// Layer 2 · Spacious Independent Right-Side Governance Drawer (`[data-space-drawer]`, 460px).
// Reorganized into 3 calm cognitive chunks (Miller 7±2):
//   Chunk 1 · 连接与身份: Source connections + compact `我的业务身份` & member selector.
//   Chunk 2 · 我的个人图层与生效规范: Single-line personal layers + compact active standards & shared layers.
//   Chunk 3 · 维护与高级操作: Deduplicated Workshop workspace entry (clean folder basename),
//             package install/update from source, collapsible diagnostics/feedback, and danger zone.

import type { WorkbenchReact } from '../../atlas/WorkbenchApp.ts';
import { msg, tr } from '../i18n/locale.ts';
import { clearRowGroupCache } from '../layers/layerRenderer.ts';
import { clearSceneStorage } from '../session/scene.ts';
import { deriveEpistemicAssessment, renderEpistemicBadge } from './epistemicBadge.ts';
import { icon } from './ui.ts';
import {
  evaluateHonestSourceState,
  humanizeAuthMode,
  humanizeEntityKind,
  humanizeLayerPresentation,
  humanizePerceptionRuleKind,
  isJenkinsSource,
  useConnectionCapabilities,
  type CandidateSummary,
  type PerceptionRuleKind,
  type SourceRow,
  type WorkshopStudioProps
} from './useConnectionCapabilities.ts';

type BoundWorkshopWorkspace = {
  workspacePath: string;
  cwd: string;
  workspaceId?: string;
  label: string;
  mode: 'default' | 'bound-repo' | string;
  boundAt?: string;
};

type CandidateWorkshopWorkspace = {
  workspaceId?: string;
  title?: string;
  cwd: string;
  reason?: string;
  packageId?: string;
};

type WorkshopWorkspacesState = {
  boundWorkspaces: readonly BoundWorkshopWorkspace[];
  candidates: readonly CandidateWorkshopWorkspace[];
};

const PER_002_KINDS: readonly PerceptionRuleKind[] = [
  'mute-source',
  'label-alias',
  'pin-target',
  'highlight-task-type',
  'focus-filter'
];

function humanizeFeedbackStatus(status: string): string {
  switch (status) {
    case 'quarantined': return msg('已隔离');
    case 'open': return msg('待处理');
    case 'resolved': return msg('已解决');
    case 'triaged': return msg('已分流');
    default: return status;
  }
}

function cleanQuarantineReason(reason: string | undefined): string {
  if (!reason) return '';
  return reason.replace(/^(?:enterprise-semantic-error|enterprise-mapping-error)\s*[:：]\s*/i, '').trim() || reason;
}

function formatFolderBasename(rawPath: string): string {
  const trimmed = rawPath.trim().replace(/[\\/]+$/, '');
  if (!trimmed) return rawPath;
  const parts = trimmed.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? trimmed;
}

export function createSpaceGovernanceDrawer(React: WorkbenchReact) {
  const h = React.createElement;

  return function SpaceGovernanceDrawer({
    workshopPluginActive: initialWorkshopPluginActive,
    onClose,
    onGoToChat,
    onStartWorkshopChat,
    onSyncCompleted,
    onSubjectSwitched,
    onViewerIdentityChanged
  }: WorkshopStudioProps) {
    const state = useConnectionCapabilities(React, {
      initialWorkshopPluginActive,
      onSyncCompleted,
      onViewerIdentityChanged
    });
    const [feedbackCategory, setFeedbackCategory] = React.useState<'personal-preference' | 'enterprise-semantic-error'>('personal-preference');
    const [perKind, setPerKind] = React.useState<PerceptionRuleKind>('mute-source');
    const [perTarget, setPerTarget] = React.useState('');
    const [perValue, setPerValue] = React.useState('');
    const [feedbackSummary, setFeedbackSummary] = React.useState('');
    const [feedbackGroupKey, setFeedbackGroupKey] = React.useState('');
    const [confirmLeave, setConfirmLeave] = React.useState(false);
    const [confirmResetLocal, setConfirmResetLocal] = React.useState(false);
    const [selectedPersonId, setSelectedPersonId] = React.useState('');
    const [customSubject, setCustomSubject] = React.useState('');
    const [pullSource, setPullSource] = React.useState('');
    const [pullRegistry, setPullRegistry] = React.useState('');
    const [workshopWs, setWorkshopWs] = React.useState<WorkshopWorkspacesState | null>(null);
    const [bindingCwd, setBindingCwd] = React.useState<string | null>(null);
    const panelRef = React.useRef<HTMLElement | null>(null);
    const closeBtnRef = React.useRef<HTMLButtonElement | null>(null);
    const pullSourceInputRef = React.useRef<HTMLInputElement | null>(null);
    const techDetailsRef = React.useRef<HTMLDetailsElement | null>(null);
    const restoreFocusRef = React.useRef<HTMLElement | null>(null);
    const skipFocusRestoreOnUnmountRef = React.useRef(false);
    const autoFocusedPullRef = React.useRef(false);
    const mountedRef = React.useRef(true);

    const findDrawerTrigger = (): HTMLElement | null => {
      if (typeof document === 'undefined') return null;
      for (const sel of [
        '.wn [data-stageb-open-drawer]',
        '.wn [data-open-workshop-status]',
        '.wn [data-open-workshop]',
        '.wn #wn-search'
      ]) {
        const el = document.querySelector<HTMLElement>(sel);
        if (el && el.isConnected && el.getClientRects().length > 0) return el;
      }
      return null;
    };

    React.useEffect(() => {
      if (typeof document === 'undefined') return;
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (
        active &&
        active !== document.body &&
        active.matches('[data-open-workshop], [data-stageb-open-drawer], [data-open-workshop-status], [data-open-workshop-menu]')
      ) {
        restoreFocusRef.current = active;
      } else {
        restoreFocusRef.current = findDrawerTrigger();
      }
      requestAnimationFrame(() => {
        if (!mountedRef.current || !panelRef.current) return;
        const cur = document.activeElement;
        if (!cur || !panelRef.current.contains(cur)) {
          closeBtnRef.current?.focus({ preventScroll: true });
        }
      });
      return () => {
        if (skipFocusRestoreOnUnmountRef.current) return;
        const target = restoreFocusRef.current;
        requestAnimationFrame(() => {
          const cur = document.activeElement;
          if (cur && cur !== document.body && cur !== document.documentElement && cur.isConnected) return;
          const candidate = target && target.isConnected && target.getClientRects().length > 0
            ? target
            : findDrawerTrigger();
          candidate?.focus({ preventScroll: true });
        });
      };
    }, []);

    const onCloseRef = React.useRef(onClose);
    onCloseRef.current = onClose;

    const closeDrawerAndRestoreFocus = () => {
      const target = restoreFocusRef.current;
      onCloseRef.current();
      requestAnimationFrame(() => {
        const candidate = target && target.isConnected && target.getClientRects().length > 0
          ? target
          : findDrawerTrigger();
        candidate?.focus({ preventScroll: true });
      });
    };

    async function loadWorkshopWorkspaces(signal?: AbortSignal) {
      try {
        const res = await fetch('/__worknerve_enterprise/workshop/workspaces', {
          credentials: 'same-origin',
          cache: 'no-store',
          signal
        });
        if (!res.ok) return;
        const data = await res.json().catch(() => null);
        if (!data || data.ok === false || signal?.aborted || !mountedRef.current) return;
        const boundWorkspaces: BoundWorkshopWorkspace[] = Array.isArray(data.boundWorkspaces)
          ? data.boundWorkspaces
              .filter((w: any) => w && (typeof w.workspacePath === 'string' || typeof w.cwd === 'string'))
              .map((w: any) => {
                const workspacePath = typeof w.workspacePath === 'string' && w.workspacePath ? w.workspacePath : String(w.cwd);
                const cwd = typeof w.cwd === 'string' && w.cwd ? w.cwd : workspacePath;
                const workspaceId = typeof w.workspaceId === 'string' && w.workspaceId ? w.workspaceId : undefined;
                return {
                  ...w,
                  workspacePath,
                  cwd,
                  ...(workspaceId ? { workspaceId } : {})
                } as BoundWorkshopWorkspace;
              })
          : [];
        const candidates: CandidateWorkshopWorkspace[] = Array.isArray(data.candidates)
          ? data.candidates.filter((c: any) => c && typeof c.cwd === 'string')
          : [];
        setWorkshopWs({ boundWorkspaces, candidates });
      } catch {
        /* graceful no-op when workshop workspaces endpoint is unavailable */
      }
    }

    React.useEffect(() => {
      mountedRef.current = true;
      const ac = new AbortController();
      void loadWorkshopWorkspaces(ac.signal);
      return () => {
        mountedRef.current = false;
        ac.abort();
      };
    }, []);

    async function bindWorkshopCandidate(cand: CandidateWorkshopWorkspace) {
      if (!cand.cwd || bindingCwd) return;
      setBindingCwd(cand.cwd);
      try {
        const res = await fetch('/__worknerve_enterprise/workshop/bind-workspace', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-WorkNerve-Owner-Action': '1'
          },
          body: JSON.stringify({
            ...(cand.workspaceId ? { workspaceId: cand.workspaceId } : {}),
            cwd: cand.cwd,
            label: cand.title || cand.packageId || cand.cwd,
            writeMarker: true
          })
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data?.ok !== false) {
          state.setBanner({ tone: 'ok', text: msg('已绑定为工作坊工作区。') });
          await loadWorkshopWorkspaces();
          onSyncCompleted?.();
        } else {
          const errMsg = data?.error?.message || data?.error || msg('绑定工作坊工作区失败。');
          state.setBanner({ tone: 'err', text: String(errMsg) });
        }
      } catch (err) {
        state.setBanner({ tone: 'err', text: err instanceof Error ? err.message : msg('绑定工作坊工作区失败。') });
      } finally {
        setBindingCwd(null);
      }
    }

    React.useEffect(() => {
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        closeDrawerAndRestoreFocus();
      };
      document.addEventListener('keydown', onKeyDown, true);
      return () => document.removeEventListener('keydown', onKeyDown, true);
    }, []);

    const hasLoadedConnectionState = Boolean(state.caps || state.overview);
    React.useEffect(() => {
      if (autoFocusedPullRef.current || !hasLoadedConnectionState || state.isInstalled) return;
      autoFocusedPullRef.current = true;
      pullSourceInputRef.current?.focus({ preventScroll: true });
    }, [hasLoadedConnectionState, state.isInstalled]);

    const startChatAction = onStartWorkshopChat ?? onGoToChat;

    async function handleSwitchSubject(nextSubject: string): Promise<boolean> {
      const cleaned = nextSubject.trim();
      if (!cleaned || cleaned === state.currentSubject) return false;
      clearSceneStorage();
      clearRowGroupCache();
      state.setSecretInputs({});
      state.setExpandedAuth({});
      setPerTarget('');
      setPerValue('');
      setFeedbackSummary('');
      setFeedbackGroupKey('');
      setConfirmLeave(false);
      setConfirmResetLocal(false);
      setSelectedPersonId('');
      const ok = await state.switchSubject(cleaned);
      if (ok) {
        clearSceneStorage();
        clearRowGroupCache();
        void loadWorkshopWorkspaces();
        onSubjectSwitched?.();
      }
      return ok;
    }

    const mutedRuleBySource = new Map(
      state.perceptionRules
        .filter(r => r.kind === 'mute-source')
        .map(r => [r.target, r.ruleId])
    );

    async function handleFeedbackSubmit() {
      if (feedbackCategory === 'personal-preference') {
        const cleanedTarget = perTarget.trim();
        const cleanedValue = perValue.trim();
        const kindLabel = humanizePerceptionRuleKind(perKind);
        const synthesizedSummary = feedbackSummary.trim()
          || (cleanedTarget ? `${kindLabel}: ${cleanedTarget}${cleanedValue ? ` -> ${cleanedValue}` : ''}` : '');
        if (!synthesizedSummary) return;
        const ok = await state.submitFeedback({
          category: 'personal-preference',
          summary: synthesizedSummary,
          ...(cleanedTarget ? {
            targetId: cleanedTarget,
            perceptionRule: {
              kind: perKind,
              target: cleanedTarget,
              ...(cleanedValue ? { value: cleanedValue } : {})
            }
          } : {})
        });
        if (ok) {
          setPerTarget('');
          setPerValue('');
          setFeedbackSummary('');
        }
        return;
      }

      const cleanedSummary = feedbackSummary.trim();
      if (!cleanedSummary) return;
      const ok = await state.submitFeedback({
        category: 'enterprise-semantic-error',
        summary: cleanedSummary,
        ...(feedbackGroupKey.trim() ? { groupKey: feedbackGroupKey.trim() } : {})
      });
      if (ok) {
        setFeedbackSummary('');
        setFeedbackGroupKey('');
      }
    }

    const renderInlineCredentialStrip = (item: SourceRow, renewLabel?: string) => {
      const isBrowserAuth = item.authMode === 'browser-session' || item.authChannel === 'Auth-B';
      const jenkinsHint = !isBrowserAuth && isJenkinsSource(item);
      const inputVal = state.secretInputs[item.sourceInstanceId] ?? '';
      const isRowSaving = Boolean(state.savingBySource[item.sourceInstanceId]);
      return h('div', { className: 'wn-ap-cred-form' },
        isBrowserAuth && h('button', {
          type: 'button',
          className: 'wn-ap-btn full',
          disabled: state.busy || isRowSaving,
          'data-cred-renew-browser': item.sourceInstanceId,
          onClick: () => void state.renewBrowserCookie(item)
        }, renewLabel ?? msg('浏览器一键登录')),
        h('div', { className: 'wn-ap-cred-row' },
          h('input', {
            type: 'password',
            value: inputVal,
            'aria-label': `${item.label} ${isBrowserAuth ? tr('会话 Cookie Header', 'Session Cookie Header') : jenkinsHint ? msg('用户名:API Token') : msg('个人只读凭据')}`,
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
            className: 'wn-ap-btn tonal',
            disabled: isRowSaving || !inputVal.trim(),
            'data-cred-save': item.sourceInstanceId,
            onClick: () => void state.saveCredential(item)
          }, isRowSaving ? msg('保存中…') : tr('连接', 'Connect'))),
        jenkinsHint && h('small', {
          className: 'wn-ap-cred-hint',
          'data-jenkins-auth-hint': item.sourceInstanceId
        }, msg('Jenkins 格式：用户名:API Token')));
    };

    const renderCandidates = (list: readonly CandidateSummary[]) =>
      list.length > 0 && h('div', { className: 'wn-sd-cap-block' },
        h('div', { className: 'wn-ap-row between' },
          h('strong', { style: { fontSize: '13px' } }, msg('候选连接审批')),
          h('span', {
            className: 'wn-sd-badge',
            'data-studio-approver-readonly': ''
          }, tr('确认人：本机已认证主体', 'Confirmed by: Authenticated local owner'))),
        list.map(cand => {
          const previewData = state.previewMap[cand.manifestPath];
          return h('div', { key: cand.manifestPath, className: 'wn-ap-cand', 'data-candidate-pkg': cand.packageId },
            h('div', { className: 'wn-ap-row between' },
              h('strong', { style: { fontSize: '12.5px' } }, `${cand.packageId}@${cand.packageVersion}`),
              cand.alreadyInstalled && h('span', { className: 'wn-ap-status ok' }, msg('已生效'))),
            h('small', { className: 'wn-ap-muted' },
              tr(
                `涵盖 ${cand.topologyCount} 个平台 · ${cand.standardCount} 条规范 · ${cand.layerCount} 个图层`,
                `${cand.topologyCount} platform(s) · ${cand.standardCount} standard(s) · ${cand.layerCount} layer(s)`
              )),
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
              className: 'wn-ap-code spacious',
              'data-studio-preview-result': cand.packageId
            }, JSON.stringify(previewData, null, 2)));
        }));

    const renderPullInstallBox = () =>
      h('div', { className: 'wn-sd-pull-box', 'data-install-from-source': '' },
        h('div', { className: 'wn-sd-pull-head' },
          h('h4', null, msg('安装 / 更新团队企业连接包'))),
        h('div', { className: 'wn-ap-cred-row' },
          h('input', {
            ref: pullSourceInputRef,
            type: 'text',
            value: pullSource,
            disabled: state.pullStaging || state.pullApproving || state.busy,
            'aria-label': tr('企业连接包来源地址', 'Enterprise connection package source'),
            placeholder: msg('输入包名（如 @worknerve-enterprise/corp-pay）、Git 地址或本地目录…'),
            'data-pull-source-input': '',
            onChange: (e: any) => {
              setPullSource(e.target.value);
              if (state.stagedPull || state.pullError) state.clearStagedPull();
            },
            onKeyDown: (e: any) => {
              if (e.key === 'Enter' && !e.isComposing && pullSource.trim()) {
                e.preventDefault();
                void state.stageInstallFromSource({ source: pullSource, registry: pullRegistry });
              }
            }
          }),
          h('button', {
            type: 'button',
            className: 'wn-ap-btn tonal',
            disabled: !pullSource.trim() || state.pullStaging || state.pullApproving || state.busy,
            'data-pull-stage-btn': '',
            onClick: () => void state.stageInstallFromSource({ source: pullSource, registry: pullRegistry })
          }, state.pullStaging ? msg('核验中…') : msg('拉取并核验'))),
        h('details', { className: 'wn-sd-registry-details' },
          h('summary', { 'data-pull-registry-toggle': '' }, msg('内网 npm Registry（可选）')),
          h('div', { className: 'wn-sd-registry-row' },
            h('input', {
              type: 'url',
              value: pullRegistry,
              disabled: state.pullStaging || state.pullApproving || state.busy,
              'aria-label': tr('内网 npm Registry 地址', 'Internal npm registry URL'),
              placeholder: msg('内网 npm Registry 地址（可选，如 https://npm.corp.internal）'),
              'data-pull-registry-input': '',
              onChange: (e: any) => {
                setPullRegistry(e.target.value);
                if (state.stagedPull || state.pullError) state.clearStagedPull();
              }
            }))),
        state.pullError && h('div', {
          className: 'wn-setup-error',
          role: 'alert',
          'data-pull-error': ''
        }, state.pullError),
        state.stagedPull && (() => {
          const sp = state.stagedPull;
          const digestShort = sp.digest.replace(/^sha256:/i, '').slice(0, 12);
          const valPassed = sp.validationReport ? sp.validationReport.passed : true;
          const canInstall = sp.sdkCheck.compatible && valPassed;
          return h('div', {
            className: 'wn-sd-staged-card',
            'data-staged-pull-card': sp.packageId
          },
            h('div', { className: 'wn-sd-staged-top' },
              h('strong', { 'data-staged-pull-pkg': '' }, `${sp.packageId}@${sp.packageVersion}`),
              h('code', {
                className: 'wn-ap-mono',
                title: sp.digest,
                'data-staged-pull-digest': ''
              }, `SHA-256 · ${digestShort}`)),
            h('div', { className: 'wn-sd-staged-badges' },
              sp.sdkCheck.compatible
                ? h('span', {
                    className: 'wn-sd-badge ok',
                    'data-staged-sdk-status': 'compatible'
                  }, tr(`SDK 兼容 (${sp.sdkCheck.requiredRange})`, `SDK compatible (${sp.sdkCheck.requiredRange})`))
                : h('span', {
                    className: 'wn-sd-badge err',
                    'data-staged-sdk-status': 'incompatible'
                  }, msg('SDK 版本不兼容')),
              h('span', {
                className: 'wn-sd-badge ' + (valPassed ? 'ok' : 'err'),
                'data-staged-validation-status': valPassed ? 'passed' : 'failed'
              },
                (valPassed ? msg('独立验证通过') : msg('独立验证未通过')) +
                (typeof sp.validationReport?.totalCases === 'number'
                  ? ` (${sp.validationReport.passedCases ?? 0}/${sp.validationReport.totalCases})`
                  : ''))),
            !sp.sdkCheck.compatible && h('div', {
              className: 'wn-setup-error',
              role: 'alert',
              'data-staged-sdk-warning': ''
            },
              sp.sdkCheck.reason || tr(
                `当前宿主 SDK (${sp.sdkCheck.hostVersion}) 不满足连接包要求 (${sp.sdkCheck.requiredRange})，已禁用安装，请先升级主插件。`,
                `Host SDK (${sp.sdkCheck.hostVersion}) does not satisfy package requirement (${sp.sdkCheck.requiredRange}). Upgrade @worknerve/dsh-plugin first.`
              )),
            !valPassed && h('div', {
              className: 'wn-setup-error',
              role: 'alert',
              'data-staged-validation-warning': ''
            }, sp.validationReport?.summary || msg('独立验证未通过，已阻止安装。')),
            h('small', {
              className: 'wn-ap-muted',
              'data-staged-sources-diff': ''
            }, tr(
              `新增待登录数据源 ${sp.newSourceIds.length} 个 · 保留已有凭据 ${sp.preservedSourceIds.length} 个`,
              `${sp.newSourceIds.length} new source(s) · ${sp.preservedSourceIds.length} preserved credential(s)`
            )),
            h('div', { className: 'wn-sd-staged-actions' },
              h('button', {
                type: 'button',
                className: 'wn-ap-btn primary',
                disabled: !canInstall || state.pullApproving || state.busy,
                'data-pull-approve-btn': '',
                onClick: () => {
                  void state.approveStagedPull().then(ok => {
                    if (ok) setPullSource('');
                  });
                }
              }, state.pullApproving ? msg('安装中…') : msg('确认安装生效')),
              h('button', {
                type: 'button',
                className: 'wn-ap-btn',
                disabled: state.pullApproving,
                'data-pull-cancel-btn': '',
                onClick: () => state.clearStagedPull()
              }, msg('取消'))));
        })());

    const canSubmitFeedback = feedbackCategory === 'personal-preference'
      ? Boolean(perTarget.trim() || feedbackSummary.trim())
      : Boolean(feedbackSummary.trim());
    const vi = state.viewerIdentity;
    const effectivePersonId = (() => {
      if (!vi || vi.candidates.length === 0) return '';
      if (selectedPersonId && vi.candidates.some(c => c.id === selectedPersonId)) return selectedPersonId;
      if (vi.currentPersonId && vi.candidates.some(c => c.id === vi.currentPersonId)) return vi.currentPersonId;
      return vi.candidates[0]?.id ?? '';
    })();

    const boundWorkspaces = workshopWs?.boundWorkspaces ?? [];
    const candidateWorkspaces = workshopWs?.candidates ?? [];
    const primaryWorkshopWs = boundWorkspaces[0];
    const extraBoundWorkspaces = boundWorkspaces.slice(1);
    const feedbackCount = state.perceptionRules.length + state.openFeedback.length;
    const hasProvenanceMeta =
      state.topology.length > 0 ||
      state.authorities.length > 0 ||
      state.correlationRules.length > 0 ||
      state.hostArtifacts.length > 0;

    return h('aside', {
      ref: panelRef,
      role: 'dialog',
      className: 'wn-space-drawer',
      'data-space-drawer': '',
      'aria-label': msg('空间与连接管理')
    },
      h('header', { className: 'wn-sd-head' },
        h('h2', null, msg('空间与连接管理')),
        h('button', {
          ref: closeBtnRef,
          type: 'button',
          className: 'wn-ap-close',
          onClick: closeDrawerAndRestoreFocus,
          'data-space-drawer-close': '',
          'aria-label': msg('关闭')
        }, icon(h, 'close', 16))),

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

      h('div', { className: 'wn-sd-body' },
        !state.isInstalled && h('section', {
          className: 'wn-sd-section wn-sd-chunk',
          'data-space-chunk': 'install',
          'data-space-section': 'install'
        },
          renderPullInstallBox(),
          renderCandidates(state.visibleCandidates)),

        // ===================================================================
        // Chunk 1 · 连接与身份
        // ===================================================================
        h('section', {
          className: 'wn-sd-section wn-sd-chunk',
          'data-space-chunk': 'connections',
          'data-space-section': 'connections'
        },
          h('div', { className: 'wn-sd-sec-head' },
            h('h3', null, msg('连接与身份')),
            state.isInstalled && h('button', {
              type: 'button',
              className: 'wn-ap-text-btn',
              disabled: state.busy || state.refreshingReach,
              'data-refresh-reachability': '',
              onClick: () => void state.refreshReachability()
            }, icon(h, 'refresh', 13), msg('刷新连通状态'))),

          vi && vi.candidates.length > 0 && h('div', {
            className: 'wn-sd-identity',
            'data-viewer-identity-section': ''
          },
            h('div', { className: 'wn-sd-identity-head' },
              h('div', { className: 'wn-ap-row' },
                h('strong', { className: 'wn-sd-identity-title' }, msg('我的业务身份')),
                vi.matched && h('span', {
                  className: 'wn-sd-badge ok',
                  title: `${msg('当前绑定：')}${vi.currentDisplayName || vi.currentPersonId || ''}`,
                  'data-viewer-identity-current': vi.currentPersonId ?? '',
                  'data-viewer-identity-status': vi.confirmed ? 'confirmed' : 'matched'
                }, vi.confirmed ? msg('已确认本人') : msg('已自动匹配'))),
              vi.matched && vi.confirmed && h('button', {
                type: 'button',
                className: 'wn-ap-text-btn',
                disabled: state.busy || state.confirmingIdentity,
                'data-clear-viewer-identity': '',
                onClick: () => {
                  setSelectedPersonId('');
                  void state.confirmViewerIdentity(null);
                }
              }, msg('恢复自动匹配'))),
            !vi.matched && h('small', {
              className: 'wn-sd-identity-unmatched',
              'data-viewer-identity-unmatched': ''
            }, msg('未自动匹配，请选择本人以启用「我的工作」')),
            h('div', { style: { display: 'grid', gap: '8px' } },
              h('div', {
                className: 'wn-ap-chips',
                role: 'radiogroup',
                'aria-label': msg('我的业务身份'),
                'data-viewer-identity-select': '',
                'data-selected-value': effectivePersonId
              }, vi.candidates.map(c => {
                const isSelected = c.id === effectivePersonId;
                return h('button', {
                  key: c.id,
                  type: 'button',
                  className: isSelected ? 'wn-ap-btn tonal' : 'wn-ap-btn',
                  disabled: state.busy || state.confirmingIdentity,
                  'aria-pressed': isSelected,
                  'data-viewer-identity-option': c.id,
                  onClick: () => setSelectedPersonId(c.id)
                }, c.role ? `${c.name} · ${c.role}` : c.name);
              })),
              h('div', { className: 'wn-ap-row' },
                h('button', {
                  type: 'button',
                  className: !vi.matched || effectivePersonId !== (vi.currentPersonId ?? '') ? 'wn-ap-btn tonal' : 'wn-ap-btn',
                  disabled: state.busy
                    || state.confirmingIdentity
                    || !effectivePersonId
                    || (vi.confirmed && effectivePersonId === vi.currentPersonId),
                  'data-confirm-viewer-identity': '',
                  onClick: () => void state.confirmViewerIdentity(effectivePersonId)
                }, msg('确认身份'))))),

          h('div', { className: 'wn-sd-account wn-sd-account-compact' },
            h('div', { className: 'wn-sd-account-top' },
              h('div', { className: 'wn-sd-account-row', style: { flexWrap: 'wrap' } },
                h('span', null, msg('当前成员')),
                h('div', {
                  className: 'wn-ap-chips',
                  role: 'radiogroup',
                  'aria-label': msg('当前成员'),
                  'data-subject-select': '',
                  'data-selected-value': state.currentSubject
                }, state.availableSubjects.map(s => {
                  const activeSubj = s === state.currentSubject;
                  return h('button', {
                    key: s,
                    type: 'button',
                    className: activeSubj ? 'wn-ap-btn tonal' : 'wn-ap-btn',
                    disabled: state.busy,
                    'aria-pressed': activeSubj,
                    'data-subject-option': s,
                    onClick: () => void handleSwitchSubject(s)
                  }, s);
                })))),
            h('details', { className: 'wn-sd-registry-details' },
              h('summary', null, msg('切换其他成员')),
              h('div', { className: 'wn-ap-cred-row wn-sd-registry-row' },
                h('input', {
                  type: 'text',
                  value: customSubject,
                  'aria-label': msg('切换到其他账号…'),
                  placeholder: msg('切换到其他账号…'),
                  'data-subject-input': '',
                  onChange: (e: any) => setCustomSubject(e.target.value),
                  onKeyDown: (e: any) => {
                    if (e.key === 'Enter' && customSubject.trim()) {
                      void handleSwitchSubject(customSubject).then(ok => { if (ok) setCustomSubject(''); });
                    }
                  }
                }),
                h('button', {
                  type: 'button',
                  className: 'wn-ap-btn',
                  disabled: state.busy || !customSubject.trim(),
                  'data-subject-switch-btn': '',
                  onClick: () => {
                    void handleSwitchSubject(customSubject).then(ok => { if (ok) setCustomSubject(''); });
                  }
                }, msg('切换'))))),

          state.isInstalled && state.sourceRows.length > 0 && h('div', { className: 'wn-sd-batch-row' },
            state.actionableAuthCount > 0 && h('button', {
              type: 'button',
              className: 'wn-ap-btn primary',
              disabled: state.busy,
              'data-connect-batch': '',
              onClick: () => void state.runConnectBatch()
            }, `${msg('一键连接')} (${state.actionableAuthCount})`),
            h('button', {
              type: 'button',
              className: 'wn-ap-btn',
              disabled: state.busy || state.detectingLocalAuth,
              'data-detect-local-auth': '',
              onClick: () => void state.runDetectLocalAuth()
            }, state.detectingLocalAuth ? msg('正在检测本机登录…') : msg('检测本机登录'))),

          state.isInstalled
            ? state.sourceRows.length === 0
              ? h('small', { className: 'wn-ap-muted' }, msg('当前未声明需要连接的平台数据源。'))
              : h('div', { className: 'wn-sd-sources' },
                  state.sourceRows.map(item => {
                    const isPublic = item.authMode === 'public';
                    const isBrowserAuth = item.authMode === 'browser-session' || item.authChannel === 'Auth-B';
                    const evaluation = evaluateHonestSourceState(item, state.reachabilityMap, state.runtimeSourceById);
                    const isExpanded = Boolean(state.expandedAuth[item.sourceInstanceId]);
                    const mutedRuleId = mutedRuleBySource.get(item.sourceInstanceId);
                    const toggleLabel = isExpanded
                      ? msg('收起')
                      : evaluation.kind === 'needs-login'
                        ? (evaluation.expired ? msg('重新登录') : msg('登录'))
                        : msg('更新凭据');
                    const renewLabel = evaluation.kind === 'needs-login' && !evaluation.expired
                      ? msg('浏览器一键登录')
                      : msg('一键浏览器续期');
                    return h('div', {
                      key: item.sourceInstanceId,
                      className: 'wn-sd-source',
                      'data-source-card': item.sourceInstanceId
                    },
                      h('div', { className: 'wn-ap-row between' },
                        h('div', { className: 'wn-ap-source-meta' },
                          h('strong', null, item.label),
                          evaluation.kind === 'unreachable'
                            ? evaluation.isTlsUntrustedCa
                              ? h('div', {
                                  className: 'wn-tls-meta',
                                  'data-diagnostic-kind': 'tls-untrusted-ca'
                                },
                                  h('small', { className: 'wn-ap-source-sub warn' }, msg('企业自签 HTTPS 证书未受信任')),
                                  h('details', { className: 'wn-tls-help' },
                                    h('summary', null, msg('如何信任')),
                                    h('p', { className: 'wn-tls-help-body' },
                                      msg('在系统根证书中信任企业 CA，或设置环境变量 NODE_EXTRA_CA_CERTS 指向企业根证书 PEM 文件后重启工作台。'))))
                              : h('small', {
                                  className: 'wn-ap-source-sub warn',
                                  ...(evaluation.diagnosticKind ? { 'data-diagnostic-kind': evaluation.diagnosticKind } : {})
                                }, evaluation.endpointLabel)
                            : h('small', { className: 'wn-ap-source-sub' }, humanizeAuthMode(item.authMode))),
                        h('div', { className: 'wn-sd-source-actions' },
                          evaluation.kind === 'unreachable' && (
                            evaluation.isTlsUntrustedCa
                              ? h('span', {
                                  className: 'wn-ap-state-text warn',
                                  'data-tls-ca-warning': item.sourceInstanceId
                                }, msg('证书未受信任'))
                              : h('span', { className: 'wn-ap-state-text warn' }, msg('不可达'))
                          ),
                          evaluation.kind === 'stale' && renderEpistemicBadge(
                            h,
                            deriveEpistemicAssessment(null, { itemStale: true }),
                            { surface: 'drawer', compact: true }
                          ),
                          evaluation.kind === 'healthy' && h('span', { className: 'wn-ap-state-text' }, isPublic ? msg('免凭据') : msg('正常')),
                          !isPublic && evaluation.kind === 'unreachable' && h('button', {
                            type: 'button',
                            className: 'wn-ap-override-link',
                            disabled: Boolean(state.savingBySource[item.sourceInstanceId]),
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
                          }, isExpanded ? msg('收起') : msg('仍尝试登录')),
                          !isPublic && evaluation.kind !== 'unreachable' && h('button', {
                            type: 'button',
                            className: isExpanded
                              ? 'wn-ap-text-btn'
                              : evaluation.kind === 'needs-login'
                                ? 'wn-ap-btn tonal'
                                : 'wn-ap-btn',
                            'data-source-login-btn': item.sourceInstanceId,
                            onClick: () => state.setExpandedAuth(p => ({ ...p, [item.sourceInstanceId]: !isExpanded }))
                          }, toggleLabel),
                          h('button', {
                            type: 'button',
                            className: 'wn-ap-text-btn',
                            disabled: state.busy,
                            'data-source-mute-toggle': item.sourceInstanceId,
                            onClick: () => {
                              if (mutedRuleId) {
                                void state.deletePerceptionRule(mutedRuleId);
                              } else {
                                void state.submitFeedback({
                                  category: 'personal-preference',
                                  summary: `${msg('静音数据源')}: ${item.sourceInstanceId}`,
                                  targetId: item.sourceInstanceId,
                                  perceptionRule: { kind: 'mute-source', target: item.sourceInstanceId }
                                });
                              }
                            }
                          }, mutedRuleId ? msg('取消静音') : msg('静音此源')))),
                      !isPublic && isExpanded && renderInlineCredentialStrip(item, isBrowserAuth ? renewLabel : undefined));
                  }))
            : h('small', { className: 'wn-ap-muted' }, tr('尚未配置业务平台连接，点击「接入数据源」即可通过对话完成探索与启用。', 'No business platform connections configured yet. Open Connect Data Sources to explore and enable them in chat.'))),

        // ===================================================================
        // Chunk 2 · 我的个人图层与生效规范 ([data-adapter-details-card])
        // ===================================================================
        h('section', {
          className: 'wn-sd-section wn-sd-chunk',
          'data-space-chunk': 'layers-standards',
          'data-adapter-details-card': ''
        },
          h('div', { className: 'wn-sd-sec-head' },
            h('h3', null, msg('我的个人图层与生效规范'))),

          // Single-line personal layers block (`[data-personal-layers-section]`)
          h('div', { className: 'wn-sd-cap-block', 'data-personal-layers-section': '' },
            h('div', { className: 'wn-ap-row between' },
              h('h4', { className: 'wn-sd-block-title' }, state.personalLayers.length > 0
                ? `${msg('我的个人图层')} (${state.personalLayers.length})`
                : msg('我的个人图层')),
              h('span', { className: 'wn-sd-badge' }, msg('仅本机生效'))),
            state.personalLayers.length === 0
              ? h('small', { className: 'wn-ap-muted' }, tr('暂无个人图层。可在底部输入框直接输入如「建一个受阻任务图层」按需生成。', 'No personal layers yet. Type e.g. "create a blocked tasks layer" in the bottom input bar to generate one.'))
              : h('div', { className: 'wn-sd-personal-layers' },
                  state.personalLayers.map(layer =>
                    h('div', {
                      key: layer.layerId,
                      className: 'wn-sd-layer-line',
                      title: layer.description || layer.title,
                      'data-personal-layer-row': layer.layerId
                    },
                      h('div', { className: 'wn-sd-layer-line-main' },
                        h('strong', { className: 'wn-sd-layer-name' }, layer.title),
                        h('span', { className: 'wn-sd-badge' }, humanizeLayerPresentation(layer.presentation)),
                        h('span', {
                          className: 'wn-sd-badge' + (layer.hitCount > 0 ? ' ok' : ''),
                          'data-personal-layer-hits': String(layer.hitCount)
                        }, `${msg('命中 ')}${layer.hitCount}${msg(' 条')}`)),
                      h('button', {
                        type: 'button',
                        className: 'wn-ap-text-btn wn-sd-quiet-del',
                        disabled: state.busy || state.deletingLayerId === layer.layerId,
                        'data-delete-personal-layer-row': layer.layerId,
                        onClick: () => void state.deletePersonalLayer(layer.layerId)
                      }, state.deletingLayerId === layer.layerId ? msg('删除中…') : msg('删除')))))),

          !state.isInstalled &&
            state.topology.length === 0 &&
            state.correlationRules.length === 0 &&
            state.standards.length === 0 &&
            state.layers.length === 0 &&
            h('small', { className: 'wn-ap-muted' }, tr('接入业务平台后，此处将透明展示已启用数据源、跨平台关联规则、团队规范与自定义图层。', 'Once connected, active data sources, correlation rules, standards, and custom layers appear here.')),

          // Compact summary of shared layers
          state.layers.length > 0 && h('div', { className: 'wn-sd-compact-row' },
            h('span', { className: 'wn-sd-compact-label' }, `${msg('共享图层')} (${state.layers.length})`),
            h('div', { className: 'wn-ap-chips' },
              state.layers.map(l => h('span', { key: l.layerId, className: 'wn-ap-chip' }, l.title)))),

          // Compact expandable summary of active Enterprise Standards
          state.standards.length > 0 && h('details', {
            className: 'wn-sd-cap-fold',
            'data-enterprise-standards': ''
          },
            h('summary', null,
              h('span', { className: 'wn-sd-fold-title' }, `${msg('生效企业规范')} (${state.standards.length})`),
              h('small', { className: 'wn-sd-fold-preview' }, state.standards.map(s => s.title).join(' · '))),
            h('div', { className: 'wn-sd-fold-body' },
              state.standards.map(s =>
                h('div', { key: s.standardId, className: 'wn-ap-mini-row' },
                  h('strong', null, s.title),
                  h('small', { className: 'wn-ap-muted' }, s.rules.join('；')))))),

          // Compact expandable provenance & correlation rules
          hasProvenanceMeta && h('details', {
            className: 'wn-sd-cap-fold',
            'data-enterprise-provenance': ''
          },
            h('summary', null,
              h('span', { className: 'wn-sd-fold-title' }, msg('平台映射与权威声明')),
              h('small', { className: 'wn-sd-fold-preview' },
                `${state.topology.length} ${msg('已接入平台')} · ${state.correlationRules.length} ${msg('跨平台关联规则')}`)),
            h('div', { className: 'wn-sd-fold-body' },
              state.topology.length > 0 && h('div', { className: 'wn-ap-kv' },
                h('span', { className: 'wn-ap-kv-head' }, `${msg('已接入平台')} (${state.topology.length})`),
                h('div', { className: 'wn-ap-mini-list' },
                  state.topology.map(t =>
                    h('div', { key: t.sourceInstanceId, className: 'wn-ap-mini-row' },
                      h('strong', null, t.label || t.sourceInstanceId),
                      h('small', { className: 'wn-ap-muted' },
                        [humanizeAuthMode(t.authMode), t.allowedHosts.join(', ')].filter(Boolean).join(' · ')))))),
              state.authorities.length > 0 && h('div', { className: 'wn-ap-kv', 'data-authority-declarations': '' },
                h('span', { className: 'wn-ap-kv-head' }, `${msg('字段权威与来源声明')} (${state.authorities.length})`),
                h('div', { className: 'wn-ap-mini-list' },
                  state.authorities.map(a =>
                    h('div', { key: a.declarationId, className: 'wn-ap-mini-row' },
                      h('strong', null, `${humanizeEntityKind(a.entityKind)} · ${a.sourceInstanceId}`),
                      h('small', { className: 'wn-ap-muted' }, a.authoritativeFields.join(', ')))))),
              state.correlationRules.length > 0 && h('div', { className: 'wn-ap-kv' },
                h('span', { className: 'wn-ap-kv-head' }, `${msg('跨平台关联规则')} (${state.correlationRules.length})`),
                h('div', { className: 'wn-ap-mini-list' },
                  state.correlationRules.map(r =>
                    h('div', { key: r.ruleId, className: 'wn-ap-mini-row' },
                      h('strong', null, r.description || r.ruleId),
                      h('small', { className: 'wn-ap-muted' },
                        `${r.fromKinds.map(humanizeEntityKind).join('、')} → ${humanizeEntityKind(r.targetKind)}`))))),
              state.hostArtifacts.length > 0 && h('div', { className: 'wn-ap-kv', 'data-drawer-host-artifacts': '' },
                h('div', { className: 'wn-ap-row between' },
                  h('span', { className: 'wn-ap-kv-head' }, `${msg('本机执行痕迹')} (${state.hostArtifacts.length})`),
                  h('span', { className: 'wn-sd-badge warn' }, msg('本机执行痕迹 · 非企业正式完成'))),
                h('div', { className: 'wn-ap-mini-list' },
                  state.hostArtifacts.slice(0, 8).map(art =>
                    h('div', { key: art.id, className: 'wn-ap-mini-row' },
                      h('strong', null, `[${art.kind}] ${art.label}`),
                      h('small', { className: 'wn-ap-muted' }, [art.targetId, art.observedAt?.slice(0, 16).replace('T', ' ')].filter(Boolean).join(' · '))))))))),

        // ===================================================================
        // Chunk 3 · 维护与高级操作
        // ===================================================================
        h('section', {
          className: 'wn-sd-section wn-sd-chunk',
          'data-space-chunk': 'maintenance',
          'data-space-section': 'evolution'
        },
          h('div', { className: 'wn-sd-sec-head' },
            h('h3', null, msg('维护与高级操作'))),

          // RM-05: Clear Post-Build Adapter Maintenance Loop (4 direct actions)
          state.isInstalled && h('div', {
            className: 'wn-sd-cap-block',
            'data-adapter-maintenance-section': ''
          },
            h('div', { className: 'wn-ap-row between' },
              h('h4', { className: 'wn-sd-block-title' }, tr('维护当前 Adapter', 'Maintain current Adapter')),
              state.installedPkg && h('span', { className: 'wn-sd-badge ok' }, `v${state.installedPkg.packageVersion}`)),
            h('div', {
              style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }
            },
              h('button', {
                type: 'button',
                className: 'wn-ap-btn',
                disabled: state.busy || state.workshopPluginActive === false || !startChatAction,
                'data-maint-action': 'sources',
                onClick: () => {
                  skipFocusRestoreOnUnmountRef.current = true;
                  const prompt = '请帮我维护当前企业 Adapter：新增或调整接入的数据源（补充新平台、修改地址或认证方式），并重新试跑预览与验证。';
                  if (onStartWorkshopChat) {
                    onStartWorkshopChat({
                      ...(primaryWorkshopWs ? { cwd: primaryWorkshopWs.cwd, workspaceId: primaryWorkshopWs.workspaceId } : {}),
                      prompt
                    });
                  } else {
                    startChatAction?.();
                  }
                }
              }, tr('新增 / 调整数据源', 'Add / adjust sources')),
              h('button', {
                type: 'button',
                className: 'wn-ap-btn',
                disabled: state.busy || state.workshopPluginActive === false || !startChatAction,
                'data-maint-action': 'semantics',
                onClick: () => {
                  skipFocusRestoreOnUnmountRef.current = true;
                  const prompt = '请帮我维护当前企业 Adapter：检查并修正字段映射、状态口径、时间字段或跨平台关联规则，并运行试跑预览确认效果。';
                  if (onStartWorkshopChat) {
                    onStartWorkshopChat({
                      ...(primaryWorkshopWs ? { cwd: primaryWorkshopWs.cwd, workspaceId: primaryWorkshopWs.workspaceId } : {}),
                      prompt
                    });
                  } else {
                    startChatAction?.();
                  }
                }
              }, tr('修正字段与状态口径', 'Fix fields & statuses')),
              h('button', {
                type: 'button',
                className: 'wn-ap-btn',
                disabled: state.busy || state.workshopPluginActive === false || !startChatAction,
                'data-maint-action': 'publish',
                onClick: () => {
                  skipFocusRestoreOnUnmountRef.current = true;
                  const prompt = '请帮我把当前企业 Adapter 的最新更新发布到团队仓库（完成零密钥与 Holdout 核验后发起受控发布审批）。';
                  if (onStartWorkshopChat) {
                    onStartWorkshopChat({
                      ...(primaryWorkshopWs ? { cwd: primaryWorkshopWs.cwd, workspaceId: primaryWorkshopWs.workspaceId } : {}),
                      prompt
                    });
                  } else {
                    startChatAction?.();
                  }
                }
              }, tr('发布更新到团队仓库', 'Publish update to repo')),
              h('button', {
                type: 'button',
                className: 'wn-ap-btn',
                disabled: state.busy,
                'data-maint-action': 'versions',
                onClick: () => {
                  const el = techDetailsRef.current;
                  if (el) {
                    el.open = true;
                    el.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
                  }
                }
              }, tr('版本与回滚', 'Versions & rollback')))),

          // 1) Deduplicated single Workshop Workspace card (clean folder basename + tooltip)
          state.workshopPluginActive === false
            ? h('p', {
                className: 'wn-ap-plugin-guide',
                'data-workshop-plugin-inactive': ''
              }, msg('尚未启用工作坊插件（请在 DSH 插件中启用 @worknerve/dsh-workshop-plugin）'))
            : h('div', {
                className: 'wn-sd-workshop-card',
                'data-workshop-workspaces': ''
              },
                h('div', {
                  className: 'wn-sd-ws-main',
                  ...(primaryWorkshopWs ? { 'data-bound-workshop-workspace': primaryWorkshopWs.workspacePath } : {})
                },
                  h('div', { className: 'wn-sd-ws-meta' },
                    h('div', { className: 'wn-ap-row' },
                      h('strong', null, primaryWorkshopWs?.label || msg('接入数据源')),
                      h('span', { className: 'wn-sd-badge ok' },
                        primaryWorkshopWs
                          ? (primaryWorkshopWs.mode === 'bound-repo' ? msg('已绑定仓库') : msg('默认工作区'))
                          : msg('专属工作区'))),
                    primaryWorkshopWs
                      ? h('code', {
                          className: 'wn-sd-folder-name',
                          title: primaryWorkshopWs.workspacePath
                        }, formatFolderBasename(primaryWorkshopWs.workspacePath))
                      : h('small', { className: 'wn-ap-muted' }, msg('演进平台连接、规范与共享图层'))),
                  startChatAction && h('button', {
                    type: 'button',
                    className: 'wn-ap-btn',
                    disabled: state.busy || Boolean(bindingCwd),
                    'data-open-workshop-panel': '',
                    'data-start-workshop-chat': '',
                    ...(primaryWorkshopWs ? { 'data-open-workshop-workspace': primaryWorkshopWs.workspacePath } : {}),
                    onClick: () => {
                      skipFocusRestoreOnUnmountRef.current = true;
                      if (primaryWorkshopWs && onStartWorkshopChat) {
                        onStartWorkshopChat({ cwd: primaryWorkshopWs.cwd, workspaceId: primaryWorkshopWs.workspaceId });
                      } else {
                        startChatAction();
                      }
                    }
                  }, msg('接入数据源'))),

                extraBoundWorkspaces.map(ws =>
                  h('div', {
                    key: ws.workspacePath,
                    className: 'wn-sd-rule-row',
                    'data-bound-workshop-workspace': ws.workspacePath
                  },
                    h('div', { className: 'wn-sd-row-main' },
                      h('div', { className: 'wn-ap-row' },
                        h('strong', null, ws.label || formatFolderBasename(ws.workspacePath)),
                        h('span', { className: 'wn-sd-badge ok' },
                          ws.mode === 'bound-repo' ? msg('已绑定仓库') : msg('默认工作区')),
                        h('code', {
                          className: 'wn-sd-folder-name',
                          title: ws.workspacePath
                        }, formatFolderBasename(ws.workspacePath)))),
                    startChatAction && h('button', {
                      type: 'button',
                      className: 'wn-ap-btn',
                      disabled: state.busy || Boolean(bindingCwd),
                      'data-open-workshop-workspace': ws.workspacePath,
                      onClick: () => {
                        skipFocusRestoreOnUnmountRef.current = true;
                        if (onStartWorkshopChat) {
                          onStartWorkshopChat({ cwd: ws.cwd, workspaceId: ws.workspaceId });
                        } else {
                          onGoToChat?.();
                        }
                      }
                    }, msg('打开工作区')))),

                candidateWorkspaces.length > 0
                  ? h('div', { className: 'wn-sd-list-block' },
                      h('small', { className: 'wn-ap-muted' }, tr('检测到本地数据源配置仓库候选（需确认绑定后生效）', 'Local data source config repo candidates detected (bind to activate)')),
                      candidateWorkspaces.map(cand =>
                        h('div', {
                          key: cand.cwd,
                          className: 'wn-sd-rule-row',
                          'data-workshop-candidate': cand.cwd
                        },
                          h('div', { className: 'wn-sd-row-main' },
                            h('div', { className: 'wn-ap-row' },
                              h('strong', null, cand.title || cand.packageId || formatFolderBasename(cand.cwd)),
                              h('span', { className: 'wn-sd-badge' }, msg('候选仓库'))),
                            h('small', { title: cand.cwd },
                              [formatFolderBasename(cand.cwd), cand.reason].filter(Boolean).join(' · '))),
                          h('button', {
                            type: 'button',
                            className: 'wn-ap-btn tonal',
                            disabled: state.busy || bindingCwd === cand.cwd,
                            'data-bind-workshop-workspace': cand.cwd,
                            onClick: () => void bindWorkshopCandidate(cand)
                          }, bindingCwd === cand.cwd ? msg('绑定中…') : msg('绑定为工作坊工作区')))))
                  : workshopWs && h('small', {
                      className: 'wn-ap-muted wn-sd-ws-hint',
                      'data-workshop-bind-empty-hint': ''
                    }, tr('如需绑定本地数据源配置 Git 仓库，请先在 DSH 左侧栏添加该目录，随后即可在此处绑定。', 'To bind a local data source config Git repo, add its folder in the DSH left sidebar first so it appears here.'))),

          state.isInstalled && renderCandidates(state.visibleCandidates),

          state.quarantines.length > 0 && h('div', { className: 'wn-ap-quarantine', 'data-quarantined-groups': '' },
            h('strong', null, `${msg('KnowledgeGuard 局部隔离组')} (${state.quarantines.length})`),
            h('small', { className: 'wn-ap-muted' }, msg('仅隔离受影响分组，其余健康数据正常展示。')),
            state.quarantines.map(q => {
              const isPendingVerify = q.status === 'pending-verification';
              return h('div', {
                key: q.groupKey,
                className: 'wn-sd-quar-row',
                'data-quarantine-group': q.groupKey
              },
                h('div', { className: 'wn-sd-row-main' },
                  h('div', { className: 'wn-ap-row' },
                    h('strong', null, q.groupKey),
                    h('span', {
                      className: 'wn-sd-badge ' + (isPendingVerify ? 'warn' : 'err'),
                      'data-quarantine-status': q.status
                    }, isPendingVerify ? msg('待重同步验证') : msg('隔离中'))),
                  h('small', null, [cleanQuarantineReason(q.reason), q.quarantinedAt?.slice(0, 16).replace('T', ' ')].filter(Boolean).join(' · '))),
                h('button', {
                  type: 'button',
                  className: 'wn-ap-btn',
                  disabled: state.busy,
                  'data-quarantine-recover': q.groupKey,
                  onClick: () => void state.recoverQuarantine(q.groupKey)
                }, msg('验证并解除隔离')));
            })),

          // 2) Install / Update Team Connection Package (`[data-install-from-source]`)
          state.isInstalled && renderPullInstallBox(),

          // 3) Collapsible Low-Frequency Preference Rules & Semantic Feedback (`.wn-drawer-advanced`)
          h('details', { className: 'wn-drawer-advanced wn-sd-cap-fold' },
            h('summary', null,
              h('span', { className: 'wn-sd-fold-title' }, msg('偏好规则与语义反馈')),
              feedbackCount > 0 && h('span', { className: 'wn-sd-badge' }, String(feedbackCount))),
            h('div', { className: 'wn-sd-fold-body wn-sd-feedback-body', 'data-adapter-feedback-form': '' },
              h('div', { className: 'wn-ap-seg' },
                h('button', {
                  type: 'button',
                  className: feedbackCategory === 'personal-preference' ? 'active' : '',
                  'data-feedback-tab': 'personal-preference',
                  onClick: () => setFeedbackCategory('personal-preference')
                }, msg('个人偏好 PER-002')),
                h('button', {
                  type: 'button',
                  className: feedbackCategory === 'enterprise-semantic-error' ? 'active' : '',
                  'data-feedback-tab': 'enterprise-semantic-error',
                  onClick: () => setFeedbackCategory('enterprise-semantic-error')
                }, msg('语义/映射异常 ED-07'))),

              feedbackCategory === 'personal-preference'
                ? [
                    h('div', { key: 'kind-row', style: { display: 'grid', gap: '6px' } },
                      h('span', { className: 'wn-ap-kv-head' }, msg('规则类型')),
                      h('div', {
                        className: 'wn-ap-chips',
                        role: 'radiogroup',
                        'aria-label': msg('规则类型'),
                        'data-per002-kind': '',
                        'data-selected-value': perKind
                      }, PER_002_KINDS.map(k => {
                        const isActive = k === perKind;
                        return h('button', {
                          key: k,
                          type: 'button',
                          className: isActive ? 'wn-ap-btn tonal' : 'wn-ap-btn',
                          disabled: state.busy,
                          'aria-pressed': isActive,
                          'data-per002-kind-option': k,
                          onClick: () => setPerKind(k)
                        }, humanizePerceptionRuleKind(k));
                      }))),
                    h('input', {
                      key: 'target',
                      type: 'text',
                      value: perTarget,
                      'aria-label': msg('作用目标（数据源 / 编号 / 任务类型）'),
                      placeholder: msg('作用目标（数据源 / 编号 / 任务类型）'),
                      'data-per002-target': '',
                      onChange: (e: any) => setPerTarget(e.target.value)
                    }),
                    h('input', {
                      key: 'value',
                      type: 'text',
                      value: perValue,
                      'aria-label': msg('目标值或别名（可选）'),
                      placeholder: msg('目标值或别名（可选）'),
                      'data-per002-value': '',
                      onChange: (e: any) => setPerValue(e.target.value)
                    }),
                    h('input', {
                      key: 'summary',
                      type: 'text',
                      value: feedbackSummary,
                      'aria-label': msg('补充说明（可选）'),
                      placeholder: msg('补充说明（可选）'),
                      'data-adapter-feedback-summary': '',
                      onChange: (e: any) => setFeedbackSummary(e.target.value)
                    }),
                    h('button', {
                      key: 'submit',
                      type: 'button',
                      className: 'wn-ap-btn tonal',
                      style: { justifySelf: 'start' },
                      disabled: state.busy || !canSubmitFeedback,
                      'data-adapter-feedback-submit': '',
                      onClick: () => void handleFeedbackSubmit()
                    }, msg('保存个人规则')),
                    h('div', { key: 'rules-list', className: 'wn-sd-list-block', 'data-perception-rules': '' },
                      h('div', { className: 'wn-sd-list-head' },
                        h('span', null, `${msg('生效中的个人偏好规则')} (${state.perceptionRules.length})`)),
                      state.perceptionRules.length === 0
                        ? h('small', { className: 'wn-ap-muted' }, msg('当前暂无生效的个人偏好规则。'))
                        : state.perceptionRules.map(rule =>
                            h('div', {
                              key: rule.ruleId,
                              className: 'wn-sd-rule-row',
                              'data-perception-rule': rule.ruleId
                            },
                              h('div', { className: 'wn-sd-row-main' },
                                h('div', { className: 'wn-ap-row' },
                                  h('span', { className: 'wn-sd-badge ok' }, humanizePerceptionRuleKind(rule.kind)),
                                  h('strong', null, rule.target + (rule.value ? ` → ${rule.value}` : ''))),
                                rule.updatedAt && h('small', null, rule.updatedAt.slice(0, 16).replace('T', ' '))),
                              h('button', {
                                type: 'button',
                                className: 'wn-ap-text-btn wn-sd-quiet-del',
                                disabled: state.busy,
                                'data-delete-perception-rule': rule.ruleId,
                                onClick: () => void state.deletePerceptionRule(rule.ruleId)
                              }, msg('删除')))))
                  ]
                : [
                    h('div', { key: 'group-row', style: { display: 'grid', gap: '6px' } },
                      h('span', { className: 'wn-ap-kv-head' }, msg('受影响分组')),
                      h('div', {
                        className: 'wn-ap-chips',
                        role: 'radiogroup',
                        'aria-label': msg('受影响分组'),
                        'data-adapter-feedback-group': '',
                        'data-selected-value': feedbackGroupKey
                      },
                        h('button', {
                          key: '__none__',
                          type: 'button',
                          className: feedbackGroupKey === '' ? 'wn-ap-btn tonal' : 'wn-ap-btn',
                          disabled: state.busy,
                          'aria-pressed': feedbackGroupKey === '',
                          'data-feedback-group-option': '',
                          onClick: () => setFeedbackGroupKey('')
                        }, msg('不指定分组（仅记录问题，不触发隔离）')),
                        state.availableGroupKeys.map(gk => {
                          const isActive = feedbackGroupKey === gk;
                          return h('button', {
                            key: gk,
                            type: 'button',
                            className: isActive ? 'wn-ap-btn tonal' : 'wn-ap-btn',
                            disabled: state.busy,
                            'aria-pressed': isActive,
                            'data-feedback-group-option': gk,
                            onClick: () => setFeedbackGroupKey(gk)
                          }, gk);
                        }))),
                    h('input', {
                      key: 'summary',
                      type: 'text',
                      value: feedbackSummary,
                      'aria-label': tr('语义或映射异常说明', 'Semantic or mapping issue description'),
                      placeholder: msg('例如：日期字段映射到验收日而非交付日…'),
                      'data-adapter-feedback-summary': '',
                      onChange: (e: any) => setFeedbackSummary(e.target.value)
                    }),
                    h('button', {
                      key: 'submit',
                      type: 'button',
                      className: 'wn-ap-btn tonal',
                      style: { justifySelf: 'start' },
                      disabled: state.busy || !canSubmitFeedback,
                      'data-adapter-feedback-submit': '',
                      onClick: () => void handleFeedbackSubmit()
                    }, msg('提交反馈')),
                    h('div', { key: 'fb-list', className: 'wn-sd-list-block', 'data-open-feedback-list': '' },
                      h('div', { className: 'wn-sd-list-head' },
                        h('span', null, `${msg('待处理的语义反馈')} (${state.openFeedback.length})`)),
                      state.openFeedback.length === 0
                        ? h('small', { className: 'wn-ap-muted' }, msg('当前暂无待处理的语义反馈。'))
                        : state.openFeedback.map(fb =>
                            h('div', {
                              key: fb.feedbackId,
                              className: 'wn-sd-fb-row',
                              'data-open-feedback': fb.feedbackId
                            },
                              h('div', { className: 'wn-sd-row-main' },
                                h('div', { className: 'wn-ap-row' },
                                  h('span', {
                                    className: 'wn-sd-badge ' + (fb.status === 'quarantined' ? 'err' : fb.status === 'resolved' ? 'ok' : 'warn')
                                  }, humanizeFeedbackStatus(fb.status)),
                                  fb.groupKey && h('span', { className: 'wn-sd-badge' }, fb.groupKey)),
                                h('strong', null, fb.summary),
                                fb.createdAt && h('small', null, fb.createdAt.slice(0, 16).replace('T', ' '))))))
                  ])),

          // 4) Collapsible Technical Verification & Rollback (`details.wn-sd-tech.wn-drawer-advanced`)
          (state.isInstalled || Boolean(state.installedPluginName) || Boolean(state.digest) || Boolean(state.validationReport) || state.customModules.length > 0) &&
            h('details', { ref: techDetailsRef, className: 'wn-sd-tech wn-drawer-advanced' },
              h('summary', null, msg('技术与校验信息')),
              h('div', { className: 'wn-sd-tech-body' },
                state.installedPluginName && h('div', { className: 'wn-ap-kv' },
                  h('span', { className: 'wn-ap-kv-head' }, msg('独立插件包')),
                  h('span', { className: 'wn-ap-chip', 'data-installed-plugin-badge': '' }, state.installedPluginName)),
                state.installedPkg && h('div', { className: 'wn-ap-kv' },
                  h('span', { className: 'wn-ap-kv-head' }, msg('包标识与版本')),
                  h('code', { className: 'wn-ap-mono' }, `${state.installedPkg.packageId}@${state.installedPkg.packageVersion}`)),
                state.digest && h('div', { className: 'wn-ap-kv' },
                  h('span', { className: 'wn-ap-kv-head' }, 'SHA-256'),
                  h('code', { className: 'wn-ap-mono', title: state.digest }, state.digest)),
                state.trust?.approvedBy && h('small', { className: 'wn-ap-muted' },
                  `${msg('审批人')}: ${state.trust.approvedBy}` +
                  (state.trust.approvedAt ? ` · ${state.trust.approvedAt.slice(0, 10)}` : '')),
                state.validationReport && h('div', {
                  className: 'wn-ap-val' + (state.validationReport.passed ? '' : ' err'),
                  'data-validation-report': ''
                },
                  h('strong', { className: 'wn-ap-val-head' },
                    icon(h, state.validationReport.passed ? 'complete' : 'alert', 14),
                    state.validationReport.passed ? msg('独立验证通过') : msg('独立验证未通过')),
                  h('small', null,
                    state.validationReport.summary ||
                    (typeof state.validationReport.totalCases === 'number'
                      ? `${state.validationReport.passedCases ?? 0}/${state.validationReport.totalCases}`
                      : ''))),
                state.customModules.length > 0 && h('div', { className: 'wn-ap-kv', 'data-custom-modules': '' },
                  h('span', { className: 'wn-ap-kv-head' }, `${msg('自定义扩展模块')} (${state.customModules.length})`),
                  h('div', { className: 'wn-ap-mini-list' },
                    state.customModules.map(m =>
                      h('div', { key: m.entry, className: 'wn-ap-mini-row' },
                        h('strong', null, m.entry),
                        h('small', { className: 'wn-ap-mono' }, [m.kind, m.pluginId].filter(Boolean).join(' · ')))))),
                h('div', { className: 'wn-sd-rollback-row' },
                  h('button', {
                    type: 'button',
                    className: 'wn-ap-btn',
                    disabled: state.busy || !state.isInstalled || !state.canRollback,
                    'data-adapter-rollback': '',
                    title: !state.canRollback ? msg('当前无上一已批准版本可回滚') : undefined,
                    onClick: () => void state.runRollback()
                  }, msg('回滚至上一稳定版本')),
                  state.isInstalled && !state.canRollback && h('small', { className: 'wn-ap-muted' }, msg('当前无上一已批准版本可回滚'))))),

          // 5) Calm Danger Zone (`离开当前企业空间` / `重置本机凭据与会话`)
          h('div', { className: 'wn-sd-leave', 'data-adapter-governance': '' },
            !confirmLeave && !confirmResetLocal && h('div', { className: 'wn-sd-danger-triggers' },
              h('button', {
                type: 'button',
                className: 'wn-ap-btn danger',
                disabled: state.busy,
                'data-reset-local-data-trigger': '',
                onClick: () => {
                  setConfirmLeave(false);
                  setConfirmResetLocal(true);
                }
              }, msg('重置本机凭据与会话')),
              h('button', {
                type: 'button',
                className: 'wn-ap-btn danger',
                disabled: state.busy,
                'data-leave-space': '',
                onClick: () => {
                  setConfirmResetLocal(false);
                  setConfirmLeave(true);
                }
              }, msg('离开当前企业空间'))),
            confirmLeave && h('div', { className: 'wn-ap-row' },
              h('button', {
                type: 'button',
                className: 'wn-ap-btn danger-solid',
                disabled: state.busy,
                'data-confirm-leave-space': '',
                onClick: () => {
                  void state.runLeaveSpace(state.currentSubject).then(ok => {
                    if (ok) {
                      clearSceneStorage();
                      clearRowGroupCache();
                      setConfirmLeave(false);
                    }
                  });
                }
              }, msg('确认退出并清理本机数据')),
              h('button', {
                type: 'button',
                className: 'wn-ap-btn',
                onClick: () => setConfirmLeave(false)
              }, msg('取消'))),
            confirmResetLocal && h('div', {
              className: 'wn-sd-danger-confirm',
              role: 'alert',
              'data-reset-local-data-confirm': ''
            },
              h('p', { className: 'wn-sd-danger-note' },
                msg('将清空本机所有个人 Token、Cookie 与浏览器登录态，保留已安装的企业连接包')),
              h('div', { className: 'wn-ap-row' },
                h('button', {
                  type: 'button',
                  className: 'wn-ap-btn danger-solid',
                  disabled: state.busy,
                  'data-confirm-reset-local-data': '',
                  onClick: () => {
                    void state.resetLocalData().then(ok => {
                      if (ok) {
                        clearSceneStorage();
                        clearRowGroupCache();
                        setConfirmResetLocal(false);
                      }
                    });
                  }
                }, msg('确认彻底重置')),
                h('button', {
                  type: 'button',
                  className: 'wn-ap-btn',
                  disabled: state.busy,
                  'data-cancel-reset-local-data': '',
                  onClick: () => setConfirmResetLocal(false)
                }, msg('取消'))))))));
  };
}
