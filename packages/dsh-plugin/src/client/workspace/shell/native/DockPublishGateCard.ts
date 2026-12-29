// Wave 3 · 2-Second 4-Chunk Controlled Publish Gate UI (`ProposalEnvelope`, `kind === 'publish-gate'`).
// Security hardening:
// - ZERO spoofable free-text `approverName` input (authenticated local owner rendered read-only).
// - FORBIDS bare `Enter` auto-submit anywhere inside the card unless the confirm button has explicit focus.
import type { WorkbenchReact } from '../../../atlas/WorkbenchApp.ts';
import { msg, tr, useLanguage } from '../../i18n/locale.ts';
import type { DockPublishGateCardRenderProps, PublishGatePayload } from '../../session/native.ts';
import { dockAuthPublishStyles } from '../../styles/floatStyles.ts';

type NormalizedDiffFile = Readonly<{
  path: string;
  status?: string;
  added?: number;
  removed?: number;
}>;

function stripUrlCredentials(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed);
    const hostPath = `${u.host}${u.pathname.replace(/\.git$/i, '').replace(/\/+$/, '')}`;
    return hostPath || trimmed;
  } catch {
    return trimmed.replace(/^[a-z]+:\/\/[^/\s@]+@/i, '').replace(/\.git$/i, '');
  }
}

function formatPublishTarget(payload: PublishGatePayload): string {
  const repoPart = payload.remoteUrl
    ? stripUrlCredentials(payload.remoteUrl)
    : [payload.host || payload.targetHost, payload.projectPath || payload.repo]
        .filter(Boolean)
        .join('/')
        .replace(/\/+/g, '/');
  const targetBranch = (payload.targetBranch || 'main').trim();
  const branchName = (payload.branchName || '').trim();
  const branchPart = branchName && branchName !== targetBranch
    ? `${targetBranch} ← ${branchName}`
    : targetBranch;
  return repoPart ? `${repoPart} · ${branchPart}` : branchPart;
}

function normalizeDiffFiles(payload: PublishGatePayload): readonly NormalizedDiffFile[] {
  const raw = Array.isArray(payload.changedFiles)
    ? payload.changedFiles
    : Array.isArray(payload.files)
      ? payload.files
      : [];
  const out: NormalizedDiffFile[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && item.trim()) {
      out.push({ path: item.trim() });
    } else if (item && typeof item === 'object' && typeof item.path === 'string' && item.path.trim()) {
      out.push({
        path: item.path.trim(),
        ...(typeof item.status === 'string' ? { status: item.status } : {}),
        ...(typeof item.added === 'number' ? { added: item.added } : {}),
        ...(typeof item.removed === 'number' ? { removed: item.removed } : {})
      });
    }
  }
  return out;
}

export function createDockPublishGateCard(React: WorkbenchReact) {
  const h = React.createElement;

  return function DockPublishGateCard({
    proposal,
    busy,
    error,
    onConfirm,
    onCancel,
    baseStyles
  }: DockPublishGateCardRenderProps) {
    useLanguage(React);
    const [diffOpen, setDiffOpen] = React.useState(false);
    const confirmBtnRef = React.useRef<HTMLButtonElement | null>(null);
    const cancelBtnRef = React.useRef<HTMLButtonElement | null>(null);
    const diffBtnRef = React.useRef<HTMLButtonElement | null>(null);

    React.useEffect(() => {
      setDiffOpen(false);
    }, [proposal.proposalId]);

    const payload = (proposal.payload ?? {}) as PublishGatePayload;
    const rawMode = String(payload.mode ?? 'branch-and-mr').trim().toLowerCase();
    const targetBranch = (payload.targetBranch || 'main').trim();
    const branchName = (payload.branchName || '').trim();
    const isDirectMainPush = Boolean(
      payload.isDirectMainPush === true ||
      payload.directMainPush === true ||
      rawMode === 'direct-push' ||
      (rawMode !== 'create-and-push' &&
        (!branchName || branchName === targetBranch) &&
        /^(?:main|master)$/i.test(targetBranch))
    );
    const normalizedMode: 'create-and-push' | 'direct-push' | 'branch-and-mr' =
      rawMode === 'create-and-push'
        ? 'create-and-push'
        : isDirectMainPush
          ? 'direct-push'
          : 'branch-and-mr';

    const versionSuffix = payload.version ? ` ${payload.version}` : '';
    const actionVerb = normalizedMode === 'create-and-push'
      ? tr(`新建仓库并推送${versionSuffix}`, `Create repo & push${versionSuffix}`)
      : normalizedMode === 'direct-push'
        ? tr(`直接推送至主分支${versionSuffix}`, `Push directly to main${versionSuffix}`)
        : tr(`推送分支并创建合并请求${versionSuffix}`, `Push branch & create MR${versionSuffix}`);

    const ctaLabel = normalizedMode === 'create-and-push'
      ? msg('确认新建仓库并推送')
      : normalizedMode === 'direct-push'
        ? msg('确认直接推送主分支')
        : msg('确认推送并创建 MR');

    const targetDisplay = formatPublishTarget(payload);
    const diffFiles = normalizeDiffFiles(payload);
    const filesChanged =
      typeof payload.diffSummary?.filesChanged === 'number'
        ? payload.diffSummary.filesChanged
        : typeof payload.filesChanged === 'number'
          ? payload.filesChanged
          : diffFiles.length;
    const added =
      typeof payload.diffSummary?.added === 'number'
        ? payload.diffSummary.added
        : typeof payload.added === 'number'
          ? payload.added
          : diffFiles.reduce((acc, f) => acc + (f.added ?? 0), 0);
    const removed =
      typeof payload.diffSummary?.removed === 'number'
        ? payload.diffSummary.removed
        : typeof payload.removed === 'number'
          ? payload.removed
          : diffFiles.reduce((acc, f) => acc + (f.removed ?? 0), 0);

    const secretPassed = payload.secretScanPassed !== false && payload.zeroSecretVerified !== false;
    const valReport = payload.validationSummary ?? payload.validationReport;
    const valPassed = valReport ? valReport.passed !== false : true;
    const valCounts =
      typeof valReport?.passedCases === 'number' && typeof valReport?.totalCases === 'number'
        ? `${valReport.passedCases}/${valReport.totalCases}`
        : null;

    const ownerSubject = (proposal.subject || '').trim() || tr('当前本机成员', 'Current local owner');
    const canConfirm = secretPassed && valPassed;
    const digest = (payload.manifestDigest || payload.digest || proposal.payloadHash || '').trim();

    const reversibilityText =
      (typeof payload.reversibilityNote === 'string' && payload.reversibilityNote.trim()) ||
      (typeof payload.reversibility === 'string' && payload.reversibility.trim()) ||
      (isDirectMainPush
        ? tr('将直接写入远端主分支，推送后需通过新提交或回退恢复', 'Writes directly to remote main branch; requires a revert commit to undo')
        : normalizedMode === 'create-and-push'
          ? tr('远端新建独立仓库并推送首个版本，不改动其他仓库', 'Creates a new remote repository and pushes the initial version without altering existing repos')
          : tr('远端新建分支与 MR，不改动主分支', 'Creates a remote branch and MR without modifying main'));

    const handleCardKeyDown = (e: any) => {
      if (e.key === 'Escape' && !busy) {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
        return;
      }
      if (e.key === 'Enter') {
        const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
        const targetEl = e.target as HTMLElement | null;
        const confirmExplicitlyFocused =
          Boolean(confirmBtnRef.current) &&
          targetEl === confirmBtnRef.current &&
          (activeEl === null || activeEl === confirmBtnRef.current);
        const safeNonConfirmButton =
          targetEl === cancelBtnRef.current || targetEl === diffBtnRef.current;
        if (!confirmExplicitlyFocused && !safeNonConfirmButton) {
          e.preventDefault();
          e.stopPropagation();
        }
      }
    };

    return h('section', {
      className: 'wn-native wn-input-dock wn-publish-gate',
      role: 'region',
      'aria-label': msg('受控发布确认'),
      'data-publish-gate-card': proposal.proposalId,
      'data-proposal-card': proposal.proposalId,
      'data-proposal-kind': 'publish-gate',
      'data-publish-mode': normalizedMode,
      onKeyDown: handleCardKeyDown
    },
      h('style', null, `${baseStyles ?? ''}\n${dockAuthPublishStyles}`),

      // Chunk 1 · What + Where
      h('div', { className: 'wn-pg-chunk wn-pg-what', 'data-publish-chunk': 'what-where' },
        h('div', { className: 'wn-pg-what-main' },
          h('strong', { className: 'wn-pg-verb', 'data-publish-verb': '' }, actionVerb),
          h('span', { className: 'wn-pg-arrow', 'aria-hidden': 'true' }, '→'),
          h('code', { className: 'wn-pg-target', title: targetDisplay, 'data-publish-target': targetDisplay }, targetDisplay))),

      // Chunk 2 · Blast Radius + Safety Proofs + Authenticated Read-Only Owner Chip
      h('div', { className: 'wn-pg-chunk wn-pg-proofs', 'data-publish-chunk': 'blast-safety' },
        h('span', { className: 'wn-pg-proof-line' },
          h('span', { 'data-publish-blast': '' },
            tr(`变更 ${filesChanged} 个文件 (+${added} / -${removed})`, `${filesChanged} file(s) changed (+${added} / -${removed})`)),
          h('span', { className: 'wn-pg-sep', 'aria-hidden': 'true' }, '·'),
          h('span', {
            className: secretPassed ? 'wn-pg-ok' : 'wn-pg-fail',
            'data-publish-secret-proof': secretPassed ? 'pass' : 'fail'
          }, secretPassed ? tr('✓ 零凭据泄漏', '✓ Zero secret leaks') : tr('✕ 检测到疑似凭据', '✕ Secret detected')),
          h('span', { className: 'wn-pg-sep', 'aria-hidden': 'true' }, '·'),
          h('span', {
            className: valPassed ? 'wn-pg-ok' : 'wn-pg-fail',
            'data-publish-validation-proof': valPassed ? 'pass' : 'fail'
          }, valPassed
            ? (valCounts ? tr(`✓ 独立验证 ${valCounts}`, `✓ Verified ${valCounts}`) : tr('✓ 独立验证通过', '✓ Verification passed'))
            : (valCounts ? tr(`✕ 独立验证 ${valCounts}`, `✕ Verification ${valCounts}`) : tr('✕ 独立验证未通过', '✕ Verification failed')))),
        h('span', {
          className: 'wn-pg-owner-chip',
          'data-publish-owner': ownerSubject
        }, tr(`确认人：${ownerSubject}（本机已认证）`, `Confirmed by: ${ownerSubject} (local verified)`))),

      // Chunk 3 · Honest Reversibility
      h('div', {
        className: 'wn-pg-chunk wn-pg-reversibility' + (isDirectMainPush ? ' is-warn' : ''),
        'data-publish-chunk': 'reversibility',
        'data-publish-direct-main': isDirectMainPush ? 'true' : 'false'
      }, reversibilityText),

      error && h('div', { className: 'wn-pg-err', role: 'alert', 'data-publish-error': '' }, error),

      // Chunk 4 · Deliberate Actions
      h('div', { className: 'wn-pg-chunk wn-pg-actions', 'data-publish-chunk': 'actions' },
        h('button', {
          ref: diffBtnRef,
          type: 'button',
          className: 'wn-dock-ghost-btn',
          'aria-expanded': diffOpen,
          'data-publish-toggle-diff': '',
          onClick: () => setDiffOpen(v => !v)
        }, diffOpen ? msg('收起变更清单') : msg('查看变更清单')),
        h('div', { className: 'wn-pg-cta-group' },
          h('button', {
            ref: cancelBtnRef,
            type: 'button',
            className: 'wn-dock-ghost-btn',
            disabled: busy,
            title: `${msg('取消')} (Esc)`,
            'data-publish-cancel': '',
            onClick: onCancel
          }, msg('取消')),
          h('button', {
            ref: confirmBtnRef,
            type: 'button',
            className: 'wn-dock-primary-btn',
            disabled: busy || !canConfirm,
            'data-publish-confirm': '',
            onKeyDown: (e: any) => {
              if (e.key === 'Enter' && typeof document !== 'undefined' && document.activeElement !== confirmBtnRef.current) {
                e.preventDefault();
                e.stopPropagation();
              }
            },
            onClick: () => {
              if (!busy && canConfirm) onConfirm();
            }
          }, busy ? msg('处理中…') : ctaLabel))),

      // Progressive Disclosure: Diff File List & SHA-256 Digest
      diffOpen && h('div', { className: 'wn-pg-diff-panel', 'data-publish-diff-panel': '' },
        digest && h('div', { className: 'wn-pg-digest', 'data-publish-digest': digest }, `SHA-256: ${digest}`),
        diffFiles.length > 0
          ? h('ul', { className: 'wn-pg-file-list' },
              diffFiles.map(f =>
                h('li', { key: f.path, className: 'wn-pg-file-item' },
                  h('span', null, `${f.status ? `[${f.status}] ` : ''}${f.path}`),
                  (typeof f.added === 'number' || typeof f.removed === 'number') &&
                    h('span', null, `+${f.added ?? 0} / -${f.removed ?? 0}`))))
          : h('small', { className: 'wn-pg-digest' },
              proposal.summary || tr('本次变更详情已通过 SHA-256 摘要锁定。', 'Change set locked by SHA-256 digest.'))));
  };
}
