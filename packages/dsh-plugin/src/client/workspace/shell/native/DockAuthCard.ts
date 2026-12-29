// Wave 3 · In-Place Zero-Echo Dock Auth Card (Form / OTP / Dark-Mode-Safe QR + `[WorkNerve Agent]` Escape Hatch).
// Enforces Zero-Echo DOM wiping on submit/cancel/unmount and Single-Human-Interaction-Per-Step.
import type { WorkbenchReact } from '../../../atlas/WorkbenchApp.ts';
import { msg, tr, useLanguage } from '../../i18n/locale.ts';
import type { DockAuthCardRenderProps, NormalizedCredField } from '../../session/native.ts';
import { dockAuthPublishStyles } from '../../styles/floatStyles.ts';

function sanitizeQrImageSrc(raw?: string): string | null {
  const s = (raw ?? '').trim();
  if (!s) return null;
  if (/^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(s)) return s;
  if (/^data:image\/svg\+xml(?:;charset=utf-8)?(?:;base64)?,/i.test(s) && !/<script/i.test(s)) return s;
  try {
    const u = new URL(s);
    if ((u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password) return u.toString();
  } catch { /* reject invalid/non-http URLs */ }
  return null;
}

function formatCountdown(remainingSec: number | null): string {
  if (remainingSec === null) return '';
  if (remainingSec <= 0) return tr('已过期', 'Expired');
  const m = Math.floor(remainingSec / 60);
  const s = remainingSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function wipeEl(el: HTMLInputElement | null | undefined): void {
  if (!el) return;
  try { el.value = ''; } catch { /* ignore */ }
}

const SVG_ATTRS = { fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' } as const;

export function createDockAuthCard(React: WorkbenchReact) {
  const h = React.createElement;

  return function DockAuthCard({
    prompt, schema, fieldValues, revealed, busy, error,
    onFieldChange, onToggleReveal, onSubmit, onCancel, onBrowserLogin, onRefreshQr,
    registerFieldRef, browserBtnRef, baseStyles
  }: DockAuthCardRenderProps) {
    useLanguage(React);
    const localRefs = React.useRef<Record<string, HTMLInputElement | null>>({});
    const mountedInputs = React.useRef<Set<HTMLInputElement>>(new Set());
    const [nowMs, setNowMs] = React.useState<number>(Date.now());
    const mountedAtRef = React.useRef(Date.now());

    const promptIdentity = `${prompt.promptId ?? prompt.requestId ?? ''}:${prompt.sourceInstanceId ?? prompt.originHost ?? ''}:${prompt.expiresAt ?? ''}:${prompt.expiresInSeconds ?? ''}:${prompt.qrDataUrl ?? prompt.qrImageUrl ?? ''}`;
    React.useEffect(() => {
      mountedAtRef.current = Date.now();
      setNowMs(Date.now());
    }, [promptIdentity]);

    let expiryTargetMs: number | null = null;
    if (typeof prompt.expiresAt === 'string' && prompt.expiresAt.trim()) {
      const parsed = Date.parse(prompt.expiresAt);
      if (Number.isFinite(parsed)) expiryTargetMs = parsed;
    } else if (typeof prompt.expiresInSeconds === 'number' && Number.isFinite(prompt.expiresInSeconds) && prompt.expiresInSeconds > 0) {
      expiryTargetMs = mountedAtRef.current + prompt.expiresInSeconds * 1000;
    }

    React.useEffect(() => {
      if (expiryTargetMs === null) return;
      const timer = setInterval(() => setNowMs(Date.now()), 1000);
      return () => clearInterval(timer);
    }, [expiryTargetMs]);

    const wipeLocalDom = () => {
      for (const k of Object.keys(localRefs.current)) wipeEl(localRefs.current[k]);
      mountedInputs.current.forEach(wipeEl);
    };

    const useIsoLayout = React.useLayoutEffect ?? React.useEffect;
    useIsoLayout(() => () => {
      wipeLocalDom();
      mountedInputs.current.clear();
    }, []);

    const { isCandidateCred, effectiveAuthMode, dockMode, credTargetTitle, conciseCredHeading, credHostChip, fields: resolvedFields } = schema;
    const remainingSec = expiryTargetMs !== null ? Math.max(0, Math.ceil((expiryTargetMs - nowMs) / 1000)) : null;
    const isExpired = remainingSec !== null && remainingSec <= 0;

    const hasSecretField = resolvedFields.some(f => f.kind === 'secret');
    const firstSecretIdx = resolvedFields.findIndex(f => f.kind === 'secret');
    const primaryInputIdx = firstSecretIdx >= 0 ? firstSecretIdx : Math.max(0, resolvedFields.length - 1);
    const canSubmitForm =
      resolvedFields.length > 0 &&
      resolvedFields.every(f => !f.required || (fieldValues[f.key] ?? '').trim().length > 0) &&
      resolvedFields.some(f => (fieldValues[f.key] ?? '').trim().length > 0);

    const handleCancel = () => { wipeLocalDom(); onCancel(); };
    const handleSubmit = (overrideValues?: Readonly<Record<string, string>>) => { wipeLocalDom(); onSubmit(overrideValues); };

    const closeSvg = h('svg', { width: 13, height: 13, viewBox: '0 0 16 16', strokeWidth: 1.65, ...SVG_ATTRS },
      h('path', { d: 'M4.5 4.5l7 7M11.5 4.5l-7 7' }));
    const browserSvg = h('svg', { width: 13.5, height: 13.5, viewBox: '0 0 16 16', strokeWidth: 1.45, ...SVG_ATTRS },
      h('rect', { x: 1.75, y: 2.75, width: 12.5, height: 10.5, rx: 2 }),
      h('path', { d: 'M1.75 5.75h12.5M4.25 4.25h.01M6.25 4.25h.01' }));
    const eyeSvg = revealed
      ? h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', strokeWidth: 1.5, ...SVG_ATTRS },
          h('path', { d: 'M2.25 2.25l11.5 11.5M6.7 6.7a1.85 1.85 0 0 0 2.6 2.6M4.1 4.3C2.8 5.2 1.9 6.5 1.5 8c.9 2.7 3.4 4.5 6.5 4.5 1.2 0 2.3-.3 3.3-.8M6.3 3.6c.5-.1 1.1-.1 1.7-.1 3.1 0 5.6 1.8 6.5 4.5-.3 1-.9 1.9-1.7 2.7' }))
      : h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', strokeWidth: 1.5, ...SVG_ATTRS },
          h('path', { d: 'M1.5 8c.9-2.7 3.4-4.5 6.5-4.5S13.6 5.3 14.5 8c-.9 2.7-3.4 4.5-6.5 4.5S2.4 10.7 1.5 8Z' }),
          h('circle', { cx: 8, cy: 8, r: 2 }));

    const bindInputRef = (fieldKey: string) => (el: HTMLInputElement | null) => {
      const prev = localRefs.current[fieldKey];
      if (el) {
        if (prev && prev !== el) { wipeEl(prev); mountedInputs.current.delete(prev); }
        localRefs.current[fieldKey] = el;
        mountedInputs.current.add(el);
      } else {
        wipeEl(prev);
        if (prev) mountedInputs.current.delete(prev);
        delete localRefs.current[fieldKey];
      }
      registerFieldRef(fieldKey, el);
    };

    const resolveFieldInputType = (f: NormalizedCredField): 'text' | 'password' | 'url' =>
      f.kind === 'secret' ? (revealed ? 'text' : 'password') : f.kind === 'url' ? 'url' : 'text';

    const handleFieldKeyDown = (idx: number, e: any) => {
      if (e.key === 'Enter' && !e.nativeEvent?.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        if (canSubmitForm) { handleSubmit(); return; }
        let nextTarget: NormalizedCredField | undefined;
        for (let step = 1; step < resolvedFields.length; step += 1) {
          const cand = resolvedFields[(idx + step) % resolvedFields.length];
          if (cand.required && !(fieldValues[cand.key] ?? '').trim()) { nextTarget = cand; break; }
        }
        if (!nextTarget && idx + 1 < resolvedFields.length) nextTarget = resolvedFields[idx + 1];
        if (nextTarget) localRefs.current[nextTarget.key]?.focus({ preventScroll: true });
      } else if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation(); handleCancel();
      }
    };

    const renderFieldInput = (f: NormalizedCredField, idx: number) => {
      const isPrimaryInput = idx === primaryInputIdx;
      return h('input', {
        key: f.key, ref: bindInputRef(f.key), type: resolveFieldInputType(f),
        autoComplete: 'off', spellCheck: false, value: fieldValues[f.key] ?? '',
        'aria-label': f.label, 'aria-required': f.required ? 'true' : undefined, placeholder: f.placeholder,
        'data-cred-field': f.key, 'data-inline-cred-field': f.key,
        ...(isPrimaryInput ? { 'data-inline-cred-input': '' } : {}),
        ...(isPrimaryInput && isCandidateCred ? { 'data-probe-cred-input': '' } : {}),
        className: 'wn-cred-input',
        onInput: (e: any) => onFieldChange(f.key, String(e?.currentTarget?.value ?? e?.target?.value ?? '')),
        onChange: (e: any) => onFieldChange(f.key, String(e?.currentTarget?.value ?? e?.target?.value ?? '')),
        onKeyDown: (e: any) => handleFieldKeyDown(idx, e)
      });
    };

    const renderEyeToggle = () => hasSecretField
      ? h('button', {
          type: 'button', className: 'wn-cred-eye',
          'aria-label': revealed ? tr('隐藏凭据', 'Hide credential') : tr('显示凭据', 'Show credential'),
          title: revealed ? tr('隐藏凭据', 'Hide credential') : tr('显示凭据', 'Show credential'),
          'data-inline-cred-toggle-visibility': '', onClick: onToggleReveal
        }, eyeSvg)
      : null;

    const renderSubmitButton = (label?: string) =>
      h('button', {
        type: 'button', className: 'wn-dock-primary-btn wn-cred-submit',
        disabled: busy || !canSubmitForm || (dockMode === 'otp' && isExpired),
        'data-inline-cred-submit': '',
        ...(dockMode === 'otp' ? { 'data-dock-otp-submit': '' } : {}),
        ...(isCandidateCred ? { 'data-probe-cred-submit': '' } : {}),
        onClick: () => handleSubmit()
      }, busy ? tr('提交中…', 'Submitting…') : (label ?? tr('安全提交', 'Submit securely')));

    const focusOnLabelClick = (key: string) => (e: any) => {
      if (e.target === e.currentTarget || e.target?.classList?.contains('wn-cred-seg-label')) {
        localRefs.current[key]?.focus({ preventScroll: true });
      }
    };

    const layoutMode =
      dockMode === 'otp' ? 'otp'
        : dockMode === 'qr' ? 'qr'
        : dockMode === 'browser' || resolvedFields.length === 0 ? 'browser'
        : resolvedFields.length === 1 ? 'single'
        : resolvedFields.length === 2 ? 'segmented'
        : 'grid';

    const otpField = resolvedFields[0] ?? {
      key: 'otp', label: tr('一次性验证码', 'Verification code'), kind: 'otp' as const,
      placeholder: tr('输入验证码', 'Enter code'), required: true, defaultValue: '', maxLength: prompt.otpLength ?? 6
    };
    const otpMaxLength = otpField.maxLength ?? prompt.otpLength ?? 6;
    const otpValue = fieldValues[otpField.key] ?? '';
    const qrSrc = sanitizeQrImageSrc(prompt.qrDataUrl || prompt.qrImageUrl);
    const qrInstruction = prompt.qrInstruction || prompt.reason || tr('请使用企业 App 扫描左侧二维码完成只读登录', 'Scan the QR code with your corporate app to sign in');
    const countdownText = formatCountdown(remainingSec);

    return h('section', {
      className: 'wn-native wn-input-dock wn-cred-dock wn-dock-auth',
      role: 'region', 'aria-label': conciseCredHeading,
      'data-dock-auth-card': dockMode,
      'data-cred-auth-mode': effectiveAuthMode || (dockMode === 'otp' ? 'otp' : dockMode === 'qr' ? 'qr' : 'token'),
      'data-cred-layout': layoutMode, 'data-cred-field-count': String(resolvedFields.length),
      'data-inline-cred-dialog': isCandidateCred
        ? (prompt.originHost || prompt.sourceInstanceId || 'candidate-probe')
        : (prompt.sourceInstanceId ?? ''),
      ...(isCandidateCred ? { 'data-candidate-probe-cred': prompt.originHost || 'true' } : {}),
      onKeyDown: (e: any) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); handleCancel(); }
      }
    },
      h('style', null, `${baseStyles ?? ''}\n${dockAuthPublishStyles}`),
      h('div', { className: 'wn-cred-head' },
        h('div', { className: 'wn-cred-title-row' },
          h('strong', { className: 'wn-cred-title' }, conciseCredHeading),
          credHostChip && credHostChip !== credTargetTitle &&
            h('span', { className: 'wn-cred-host', title: credHostChip }, credHostChip),
          h('span', { className: 'wn-dock-zero-echo-pill', 'data-zero-echo-badge': '', 'data-zero-echo-notice': '' },
            `🔒 ${msg('本机加密 · 零模型回显')}`)),
        h('div', { className: 'wn-cred-head-actions' },
          h('button', {
            type: 'button', className: 'wn-cred-cancel',
            'aria-label': msg('取消'), title: `${msg('取消')} (Esc)`,
            'data-inline-cred-cancel': '', onClick: handleCancel
          }, closeSvg, h('span', null, msg('取消'))))),

      layoutMode === 'otp' &&
        h('div', { className: 'wn-dock-otp-row', 'data-dock-otp-panel': '' },
          h('input', {
            ref: bindInputRef(otpField.key), type: 'text', inputMode: 'numeric', autoComplete: 'one-time-code',
            pattern: '[0-9]*', maxLength: otpMaxLength, spellCheck: false,
            className: 'wn-dock-otp-input', value: otpValue,
            placeholder: otpField.placeholder || tr(`输入 ${otpMaxLength} 位验证码`, `Enter ${otpMaxLength}-digit code`),
            'aria-label': otpField.label, 'aria-required': 'true',
            'data-dock-otp-input': '', 'data-cred-field': otpField.key, 'data-inline-cred-field': otpField.key,
            'data-inline-cred-input': '', ...(isCandidateCred ? { 'data-probe-cred-input': '' } : {}),
            onInput: (e: any) => onFieldChange(otpField.key, String(e?.currentTarget?.value ?? e?.target?.value ?? '').replace(/\D+/g, '').slice(0, otpMaxLength)),
            onChange: (e: any) => onFieldChange(otpField.key, String(e?.currentTarget?.value ?? e?.target?.value ?? '').replace(/\D+/g, '').slice(0, otpMaxLength)),
            onKeyDown: (e: any) => {
              if (e.key === 'Enter' && !e.nativeEvent?.isComposing && otpValue.trim() && !isExpired && !busy) { e.preventDefault(); handleSubmit(); }
              else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); handleCancel(); }
            }
          }),
          renderSubmitButton(msg('提交验证码')),
          countdownText && h('span', { className: 'wn-dock-countdown' + (isExpired ? ' is-expired' : ''), 'data-dock-otp-countdown': '' },
            isExpired ? tr('验证码已过期', 'Code expired') : `${tr('有效期 ', 'Expires in ')}${countdownText}`)),

      layoutMode === 'qr' &&
        h('div', { className: 'wn-dock-qr-row', 'data-dock-qr-panel': '' },
          h('div', { className: 'wn-dock-qr-frame', 'data-dock-qr-frame': '', style: { backgroundColor: '#ffffff', padding: '8px', borderRadius: '8px' } },
            qrSrc
              ? h('img', { src: qrSrc, alt: tr('扫码登录二维码', 'QR code for login'), className: 'wn-dock-qr-img', width: 92, height: 92 })
              : h('div', { className: 'wn-dock-qr-fallback', 'data-dock-qr-placeholder': '' }, prompt.qrCode || tr('二维码加载中…', 'Loading QR…'))),
          h('div', { className: 'wn-dock-qr-meta' },
            h('span', { className: 'wn-dock-qr-instr' }, qrInstruction),
            h('div', { className: 'wn-dock-qr-actions' },
              countdownText && h('span', { className: 'wn-dock-countdown' + (isExpired ? ' is-expired' : ''), 'data-dock-qr-countdown': '' },
                isExpired ? tr('二维码已过期', 'QR expired') : `${tr('剩余 ', 'Expires in ')}${countdownText}`),
              h('button', { type: 'button', className: 'wn-dock-ghost-btn', disabled: busy, 'data-dock-qr-refresh': '', onClick: onRefreshQr }, msg('刷新二维码'))))),

      layoutMode === 'browser' &&
        h('div', { className: 'wn-cred-bar is-browser-only' },
          h('div', { className: 'wn-cred-browser-hint' },
            h('span', { className: 'wn-cred-browser-icon' }, browserSvg),
            h('span', { className: 'wn-cred-browser-text' },
              prompt.reason || tr('在受控窗口 [WorkNerve Agent] 完成登录，本机仅安全提取只读会话', 'Sign in via [WorkNerve Agent] controlled browser; only read-only session cookies stay locally'))),
          h('button', {
            ref: browserBtnRef, type: 'button', className: 'wn-dock-primary-btn wn-cred-submit', disabled: busy,
            'data-inline-cred-browser-login': '', 'data-inline-cred-submit': '',
            ...(isCandidateCred ? { 'data-probe-cred-submit': '' } : {}), onClick: onBrowserLogin
          }, busy ? tr('启动中…', 'Opening…') : tr('打开 [WorkNerve Agent] 浏览器登录', 'Open [WorkNerve Agent] browser login'))),

      layoutMode === 'single' &&
        h('div', { className: 'wn-cred-bar' }, renderFieldInput(resolvedFields[0], 0), renderEyeToggle(), renderSubmitButton()),

      layoutMode === 'segmented' &&
        h('div', { className: 'wn-cred-bar is-segmented' },
          h('div', { className: 'wn-cred-seg is-left', onClick: focusOnLabelClick(resolvedFields[0].key) },
            h('span', { className: 'wn-cred-seg-label', title: resolvedFields[0].label }, resolvedFields[0].label),
            renderFieldInput(resolvedFields[0], 0)),
          h('span', { className: 'wn-cred-seg-divider', 'aria-hidden': 'true' }),
          h('div', { className: 'wn-cred-seg is-right', onClick: focusOnLabelClick(resolvedFields[1].key) },
            h('span', { className: 'wn-cred-seg-label', title: resolvedFields[1].label }, resolvedFields[1].label),
            renderFieldInput(resolvedFields[1], 1), renderEyeToggle(), renderSubmitButton())),

      layoutMode === 'grid' &&
        h('div', { className: 'wn-cred-grid' },
          resolvedFields.map((f, idx) =>
            h('div', { key: f.key, className: 'wn-cred-grid-cell', onClick: focusOnLabelClick(f.key) },
              h('span', { className: 'wn-cred-seg-label', title: f.label }, f.label),
              renderFieldInput(f, idx), idx === primaryInputIdx && renderEyeToggle()))),

      layoutMode === 'grid' &&
        h('div', { className: 'wn-cred-grid-foot' },
          h('span', { className: 'wn-cred-micro' }, tr('凭据仅存于本机加密存储，绝不回显给模型', 'Stored locally encrypted — never echoed to models')),
          h('div', { className: 'wn-cred-foot-actions' }, renderSubmitButton())),

      error && h('div', { className: 'wn-cred-micro is-error', role: 'alert', 'data-inline-cred-error': '' }, error),

      layoutMode !== 'browser' &&
        h('div', { className: 'wn-dock-escape-row', 'data-dock-browser-escape-row': '' },
          h('span', { className: 'wn-dock-escape-sub' },
            tr('独立受控窗口 [WorkNerve Agent] 仅提取本机只读会话', 'Opens in dedicated [WorkNerve Agent] window; extracts local read-only session only')),
          h('button', {
            type: 'button', className: 'wn-dock-escape-btn', disabled: busy,
            'data-inline-cred-browser-login': '', 'data-dock-browser-escape': '', onClick: onBrowserLogin
          }, browserSvg, h('span', null, msg('改用受控浏览器登录 ↗')))));
  };
}
