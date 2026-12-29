// Shared structured visual SetupTargetCard rendered in BOTH:
//   1. Cold-Start Welcome center canvas (`surface.ts`)
//   2. Running-Mode Right-Lane Map Brief Card (`omniBar.ts`)
// Calm semantic tokens, zero emojis, zero green dots, in-place URL editing & 1-click approval.

import type { AskMapSetupCard, AskMapSetupPlatformItem } from '@worknerve/contracts/nextgen';
import type { WorkbenchReact } from '../../atlas/WorkbenchApp.ts';
import { msg, term, tr } from '../i18n/locale.ts';
import { icon } from './ui.ts';

export type ApplyCandidateResult = Readonly<{
  ok: true;
  packageId?: string;
  packageVersion?: string;
  needsLoginSourceIds: readonly string[];
}>;

export interface SetupTargetCardProps {
  setupCard: AskMapSetupCard;
  compact?: boolean;
  onApplied?: (result: ApplyCandidateResult) => void;
  onOpenConnections?: () => void;
  onEscalate?: () => void;
}

type StatusPill = Readonly<{
  label: string;
  tone: 'neutral' | 'teal' | 'warn';
}>;

function resolvePlatformStatusPill(item: AskMapSetupPlatformItem): StatusPill {
  if (item.status === 'unreachable' || item.reachable === false) {
    return { label: msg('不可达'), tone: 'warn' };
  }
  if (item.localAuthDetected === true || item.status === 'detected') {
    return { label: msg('已检测到本机凭据'), tone: 'teal' };
  }
  if (item.status === 'needs-login') {
    return { label: msg('需登录'), tone: 'neutral' };
  }
  if (item.status === 'ready' || item.reachable === true) {
    return { label: msg('可达'), tone: 'neutral' };
  }
  return item.authMode === 'public'
    ? { label: msg('可达'), tone: 'neutral' }
    : { label: msg('需登录'), tone: 'neutral' };
}

export function createSetupTargetCard(React: WorkbenchReact) {
  const h = React.createElement;

  return function SetupTargetCard({
    setupCard,
    compact = false,
    onApplied,
    onOpenConnections,
    onEscalate
  }: SetupTargetCardProps) {
    const [editedUrls, setEditedUrls] = React.useState<Record<string, string>>({});
    const [applying, setApplying] = React.useState(false);
    const [errorNote, setErrorNote] = React.useState<string | null>(null);
    const mountedRef = React.useRef(true);

    React.useEffect(() => {
      mountedRef.current = true;
      return () => {
        mountedRef.current = false;
      };
    }, []);

    React.useEffect(() => {
      const initial: Record<string, string> = {};
      for (const p of setupCard.platforms) {
        if (p.editableUrl && p.baseUrl) {
          initial[p.sourceInstanceId] = p.baseUrl;
        }
      }
      setEditedUrls(initial);
      setErrorNote(null);
    }, [setupCard.candidateDigest, setupCard.kind, setupCard.headline]);

    const canApprove = Boolean(setupCard.canApprove && setupCard.candidateDigest);
    const isWorkshopDisabled = setupCard.kind === 'workshop-disabled';

    async function handleApply() {
      if (!canApprove || !setupCard.candidateDigest || applying) return;
      setApplying(true);
      setErrorNote(null);

      const urlPayload: Record<string, string> = {};
      for (const p of setupCard.platforms) {
        if (!p.editableUrl && !(p.sourceInstanceId in editedUrls)) continue;
        const candidateUrl = (editedUrls[p.sourceInstanceId] ?? p.baseUrl ?? '').trim();
        if (candidateUrl) {
          urlPayload[p.sourceInstanceId] = candidateUrl;
        }
      }

      try {
        const res = await fetch('/__worknerve_enterprise/setup/apply-candidate', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-WorkNerve-Owner-Action': '1',
            'X-WorkNerve-Control': '1'
          },
          cache: 'no-store',
          body: JSON.stringify({
            candidateDigest: setupCard.candidateDigest,
            ...(Object.keys(urlPayload).length > 0 ? { editedUrls: urlPayload } : {})
          })
        });
        const data = await res.json().catch(() => null);
        if (!mountedRef.current) return;
        if (!res.ok || !data || data.ok === false) {
          const errText = data?.error?.message || data?.error || data?.reason || msg('启用连接失败，请核对平台地址后重试。');
          setErrorNote(term(String(errText)));
          return;
        }
        const needsLoginSourceIds: readonly string[] = Array.isArray(data.needsLoginSourceIds)
          ? data.needsLoginSourceIds.map(String)
          : (setupCard.needsLoginSourceIds ?? []);
        onApplied?.({
          ok: true,
          ...(typeof data.packageId === 'string'
            ? { packageId: data.packageId }
            : setupCard.packageId
              ? { packageId: setupCard.packageId }
              : {}),
          ...(typeof data.packageVersion === 'string'
            ? { packageVersion: data.packageVersion }
            : setupCard.packageVersion
              ? { packageVersion: setupCard.packageVersion }
              : {}),
          needsLoginSourceIds
        });
      } catch {
        if (mountedRef.current) {
          setErrorNote(msg('启用连接失败，请核对平台地址后重试。'));
        }
      } finally {
        if (mountedRef.current) {
          setApplying(false);
        }
      }
    }

    const showConnectionsBtn = Boolean(onOpenConnections && (isWorkshopDisabled || !canApprove));
    const showEscalateLink = Boolean(onEscalate && !isWorkshopDisabled);
    const hasFooter = canApprove || showConnectionsBtn || showEscalateLink;
    const approveLabel = applying
      ? msg('正在启用并同步…')
      : (setupCard.primaryActionLabel ? term(setupCard.primaryActionLabel) : msg('确认并启用连接'));

    return h('div', {
      className: 'wn-setup-card' + (compact ? ' compact' : ''),
      'data-setup-target-card': setupCard.kind
    },
      h('div', { className: 'wn-setup-head' },
        h('strong', { className: 'wn-setup-title' }, term(setupCard.headline)),
        h('span', { className: 'wn-setup-readonly' }, setupCard.readOnlySummary ? term(setupCard.readOnlySummary) : msg('只读接入'))),

      isWorkshopDisabled && h('p', {
        className: 'wn-welcome-guide',
        'data-workshop-plugin-inactive': ''
      }, setupCard.nextStepHint ? term(setupCard.nextStepHint) : msg('尚未启用工作坊插件（请在 DSH 插件中启用 @worknerve/dsh-workshop-plugin）')),

      setupCard.platforms.length > 0 && h('div', { className: 'wn-setup-list' },
        setupCard.platforms.map(item => {
          const pill = resolvePlatformStatusPill(item);
          const pillClass = 'wn-setup-pill' + (pill.tone === 'neutral' ? '' : ' ' + pill.tone);
          const inputVal = editedUrls[item.sourceInstanceId] ?? item.baseUrl ?? '';
          return h('div', {
            key: item.sourceInstanceId,
            className: 'wn-setup-row',
            'data-setup-platform-row': item.sourceInstanceId
          },
            h('div', { className: 'wn-setup-row-top' },
              h('strong', { className: 'wn-setup-name' }, item.displayName),
              h('span', {
                className: pillClass,
                'data-setup-status': item.status
              }, pill.label)),
            item.editableUrl
              ? h('input', {
                  type: 'url',
                  className: 'wn-setup-url-input',
                  'data-setup-url-input': item.sourceInstanceId,
                  value: inputVal,
                  disabled: applying,
                  'aria-label': item.displayName,
                  placeholder: tr('输入业务平台地址（如 https://portal.company.internal）', 'Enter business platform URL (e.g. https://portal.company.internal)'),
                  onChange: (e: { target: HTMLInputElement }) => {
                    const val = e.target.value;
                    setEditedUrls(prev => ({ ...prev, [item.sourceInstanceId]: val }));
                    if (errorNote) setErrorNote(null);
                  },
                  onKeyDown: (e: KeyboardEvent) => {
                    if (e.key === 'Enter' && !e.isComposing && canApprove) {
                      e.preventDefault();
                      void handleApply();
                    }
                  }
                })
              : item.baseUrl && h('small', { className: 'wn-setup-url-static' }, item.baseUrl),
            item.reachabilityReason && (item.status === 'unreachable' || item.reachable === false) &&
              h('small', { className: 'wn-setup-reason' }, term(item.reachabilityReason)));
        })),

      !isWorkshopDisabled && setupCard.nextStepHint &&
        h('small', { className: 'wn-setup-hint' }, term(setupCard.nextStepHint)),

      errorNote && h('div', {
        className: 'wn-setup-error',
        role: 'alert',
        'data-setup-apply-error': ''
      }, errorNote),

      hasFooter && h('div', { className: 'wn-setup-foot' },
        canApprove && h('button', {
          type: 'button',
          className: 'wn-ap-btn primary',
          disabled: applying,
          'data-setup-apply-candidate': '',
          onClick: () => void handleApply()
        }, approveLabel),
        showConnectionsBtn && h('button', {
          type: 'button',
          className: 'wn-ap-btn',
          'data-setup-open-connections': '',
          onClick: onOpenConnections
        }, msg('查看连接')),
        showEscalateLink && h('button', {
          type: 'button',
          className: 'wn-setup-escalate',
          'data-setup-escalate-chat': '',
          onClick: onEscalate
        }, msg('在完整会话中继续（高级定制）'), icon(h, 'external', 11))));
  };
}
