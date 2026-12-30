import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  PROBE_AUTH_MODES, classifyProbeAuthChannel,
  type AuthModeChannel, type ProbeAuthMode, type SourceHealth, type SourceWatermark
} from '@worknerve/contracts/kernel';
import { CopyChip, CustomSelect, OwnerDocumentPortal, type CustomSelectOption } from './primitives.tsx';

/**
 * Layer 4 Track B — Single Unified Login & GitOps Maintenance Modal (ADR-0008 v2 · Decision A3).
 * Uses `PROBE_AUTH_MODES` strictly from `@worknerve/contracts/kernel`, `OwnerDocumentPortal`, and `CustomSelect`.
 */

export type PlatformHint = 'portal' | 'gitlab' | 'github' | 'jenkins' | 'ical';
export type GitOpsSourceKind = 'git' | 'http-json' | 'local-file' | 'deploy-token';
export type UnifiedGitOpsAction = 'subscribe' | 'check-update' | 'update' | 'rollback';

export type UnifiedLoginPrefill = Readonly<{ platform?: PlatformHint; url?: string; gitopsKind?: GitOpsSourceKind; gitopsUrl?: string }>;
export type ConnectedSourceInventoryItem = Readonly<{ key?: string; host: string; platform?: string; authMode?: string; baseUrl?: string; health?: SourceHealth }>;
export type UnifiedLoginSubmitPayload = Readonly<{
  originHost: string; portalUrl: string; platformHint: PlatformHint; authMode: ProbeAuthMode;
  secretValue?: string; fields?: Readonly<Record<string, string>>; otpCode?: string;
}>;
export type UnifiedLoginResult = Readonly<{ ok: boolean; status?: number; reason?: string; message?: string; requiresVisibleBrowser?: boolean; finalUrl?: string; storedHosts?: readonly string[] }>;
export type UnifiedPortalDryRunResult = Readonly<{ ok: boolean; itemCount?: number; missingIdCount?: number; unmappedStatuses?: readonly string[]; driftKind?: string; reason?: string; message?: string; driftReport?: string }>;
export type UnifiedGitOpsResult = Readonly<{ ok: boolean; summary?: string; message?: string; reason?: string; [k: string]: unknown }>;
export type UnifiedProfileExportResult = Readonly<{ ok: boolean; profile?: unknown; reason?: string }>;
export type UnifiedOssProbeResult = Readonly<{
  ok?: boolean; reachable?: boolean; httpStatus?: number; latencyMs?: number; reason?: string;
  reachability?: Readonly<{ ok?: boolean; reachable?: boolean; httpStatus?: number; latencyMs?: number; reason?: string }>;
}>;

export type UnifiedLoginModalProps = Readonly<{
  open: boolean; initialTab?: 'everyday' | 'maintainer'; sources?: readonly SourceWatermark[];
  evalTimeMs?: number; prefill?: UnifiedLoginPrefill | null;
  anchorRef?: React.RefObject<HTMLElement | null>; onClose: () => void;
  onSubmitLogin: (payload: UnifiedLoginSubmitPayload) => Promise<UnifiedLoginResult>;
  onProbeOss?: (url: string, platformHint: PlatformHint) => Promise<UnifiedOssProbeResult>;
  onDryRunPortal?: (payload: { config: Record<string, unknown>; sampleJson: unknown }) => Promise<UnifiedPortalDryRunResult>;
  onGitOpsAction?: (action: UnifiedGitOpsAction, payload?: Record<string, unknown>) => Promise<UnifiedGitOpsResult>;
  onGitOpsStatus?: () => Promise<Readonly<Record<string, unknown>>>;
  onExportProfile?: () => Promise<UnifiedProfileExportResult>;
  onImportProfile?: (profileJson: unknown) => Promise<Readonly<{ ok: boolean; message?: string; reason?: string }>>;
  onDisconnectSource?: (host: string, key?: string) => Promise<void>;
  onSyncNow?: () => Promise<void>;
  onLoadConnectedSources?: () => Promise<readonly ConnectedSourceInventoryItem[]>;
  onLoadDiagnostics?: () => Promise<unknown>;
}>;

const PLATFORM_OPTIONS: readonly CustomSelectOption<PlatformHint>[] = Object.freeze([
  { value: 'portal', label: '业务门户 / 项目系统' }, { value: 'ical', label: '日历订阅 (iCal)' },
  { value: 'gitlab', label: 'GitLab' }, { value: 'github', label: 'GitHub' }, { value: 'jenkins', label: 'Jenkins' }
]);
const GITOPS_SOURCE_OPTIONS: readonly CustomSelectOption<GitOpsSourceKind>[] = Object.freeze([
  { value: 'http-json', label: '团队配置链接' }, { value: 'local-file', label: '本地配置文件' },
  { value: 'git', label: 'Git 仓库' }, { value: 'deploy-token', label: '只读访问令牌' }
]);
const GITOPS_ACTION_LABELS: Readonly<Record<UnifiedGitOpsAction, string>> = Object.freeze({ subscribe: '订阅', 'check-update': '检查更新', update: '应用更新', rollback: '安全回退' });
const SECRET_PLACEHOLDERS: Readonly<Record<ProbeAuthMode, string>> = Object.freeze({
  'username-password': '请输入登录密码', form: '请输入登录密码', 'multi-field': '请输入登录密码', otp: '请输入登录密码',
  token: '请输入访问令牌（Token）', bearer: '请输入访问令牌（Bearer）', basic: '请输入登录密码',
  'browser-session': '请粘贴会话凭据（Cookie）', 'custom-header': '请输入请求头密钥值', qr: ''
});
const TARGET_FIELD_META: Partial<Readonly<Record<PlatformHint, Readonly<{ key: string; placeholder: string }>>>> = Object.freeze({
  gitlab: { key: 'projectPath', placeholder: '项目路径，如 group/repo（留空自动发现）' },
  jenkins: { key: 'jobPath', placeholder: '任务路径（留空自动发现）' },
  github: { key: 'repo', placeholder: '仓库 owner/repo（留空同步我参与的事项）' }
});
const PLATFORM_DEFAULT_AUTH_MODE: Readonly<Record<PlatformHint, ProbeAuthMode>> = Object.freeze({ portal: 'username-password', gitlab: 'token', github: 'token', jenkins: 'basic', ical: 'bearer' });
const AUTH_MODE_LABELS: Readonly<Record<ProbeAuthMode, string>> = Object.freeze({
  token: '访问令牌 (Token)', basic: '基础认证 (Basic)', bearer: '持有者令牌 (Bearer)',
  'browser-session': '浏览器会话 (Cookie)', 'custom-header': '自定义请求头', 'username-password': '账号密码',
  'multi-field': '多字段表单', form: '门户表单登录', otp: '动态口令 (OTP)', qr: '扫码登录（浏览器）'
});
const CHANNEL_HINTS: Readonly<Record<AuthModeChannel, string>> = Object.freeze({ 'static-api': '通过接口凭据自动同步', 'portal-interactive': '通过网页登录会话同步' });
const SOURCE_HEALTH_LABELS: Readonly<Record<SourceHealth, string>> = Object.freeze({ fresh: '正常', expired: '已过期', 'schema-drift': '结构漂移', error: '连接异常', offline: '离线' });
const AUTH_MODE_OPTIONS: readonly CustomSelectOption<ProbeAuthMode>[] = Object.freeze(PROBE_AUTH_MODES.map((m) => ({ value: m, label: AUTH_MODE_LABELS[m] ?? m })));

function parseHost(rawUrl: string): string {
  const s = rawUrl.trim();
  if (!s) return '';
  try { return (s.includes('://') ? new URL(s) : new URL(`https://${s}`)).host.toLowerCase(); }
  catch { return s.replace(/^https?:\/\//i, '').split('/')[0] ?? ''; }
}
function inferPlatform(kindOrId: string): PlatformHint {
  const k = kindOrId.toLowerCase();
  return k.includes('gitlab') ? 'gitlab' : k.includes('github') ? 'github' : k.includes('jenkins') ? 'jenkins' : (k.includes('ical') || k.includes('ics') || k.includes('calendar')) ? 'ical' : 'portal';
}
function formatProbeMessage(info: NonNullable<UnifiedOssProbeResult['reachability']> | UnifiedOssProbeResult): string {
  const ms = typeof info.latencyMs === 'number' ? `（${info.latencyMs}ms）` : '';
  if (!info.reachable) return `连通探测未通过：${info.reason ?? '服务不可达'}${ms}`;
  if (info.httpStatus === 401 || info.httpStatus === 403) return `服务可达 · 待验证凭据${ms}`;
  if (typeof info.httpStatus !== 'number' || (info.httpStatus >= 200 && info.httpStatus < 400)) return `连通正常${ms}`;
  return `服务可达（状态 ${info.httpStatus}）${ms}`;
}
function formatActiveSubscription(raw: Readonly<Record<string, unknown>> | null): string {
  if (!raw || raw.ok === false) return '尚未订阅团队配置';
  const subs = raw.subscriptions as { active?: { sourceKind?: string; urlOrPath?: string; pinnedRef?: string; ref?: string } | null } | undefined;
  const active = subs?.active ?? (raw.active as { sourceKind?: string; urlOrPath?: string; pinnedRef?: string; ref?: string } | null | undefined);
  const refTag = active?.pinnedRef ?? active?.ref;
  return active?.urlOrPath ? `当前订阅：${active.sourceKind ?? 'config'} · ${active.urlOrPath}${refTag ? ` (${refTag})` : ''}` : '尚未订阅团队配置';
}

const INPUT_STYLE: React.CSSProperties = { width: '100%', boxSizing: 'border-box', height: 32, padding: '0 10px', borderRadius: 6, fontSize: 12, border: '1px solid var(--wn-border-hairline, #d4dce6)', background: 'var(--wn-bg-surface, #ffffff)', color: 'var(--wn-text-primary, #0f172a)' };
const BTN_STYLE: React.CSSProperties = { padding: '5px 10px', borderRadius: 6, fontSize: 12, cursor: 'pointer', border: '1px solid var(--wn-border-hairline, #d4dce6)', background: 'var(--wn-bg-surface, #ffffff)', color: 'var(--wn-text-primary, #0f172a)' };
const MINI_BTN_STYLE: React.CSSProperties = { padding: '2px 7px', borderRadius: 5, fontSize: 11, cursor: 'pointer', border: '1px solid var(--wn-border-hairline, #d4dce6)', background: 'var(--wn-bg-surface, #ffffff)', color: 'var(--wn-text-secondary, #334155)' };
const CARD_STYLE: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 7, padding: 10, borderRadius: 8, border: '1px solid var(--wn-border-hairline, #d4dce6)' };

export const UnifiedLoginModal = React.memo(function UnifiedLoginModal({
  open, initialTab = 'everyday', sources = [], evalTimeMs, prefill, anchorRef, onClose,
  onSubmitLogin, onProbeOss, onDryRunPortal, onGitOpsAction, onGitOpsStatus,
  onExportProfile, onImportProfile, onDisconnectSource, onSyncNow, onLoadConnectedSources, onLoadDiagnostics
}: UnifiedLoginModalProps): React.JSX.Element | null {
  const [tab, setTab] = useState<'everyday' | 'maintainer'>(initialTab);
  const [platformUrl, setPlatformUrl] = useState(''), [platformHint, setPlatformHint] = useState<PlatformHint>('portal');
  const [authMode, setAuthMode] = useState<ProbeAuthMode>('username-password'), [targetPath, setTargetPath] = useState('');
  const [username, setUsername] = useState(''), [secretValue, setSecretValue] = useState(''), [headerName, setHeaderName] = useState('X-API-Key');
  const [otpCode, setOtpCode] = useState(''), [extraField, setExtraField] = useState('');
  const [submitting, setSubmitting] = useState(false), [loginFeedback, setLoginFeedback] = useState<UnifiedLoginResult | null>(null);
  const [probing, setProbing] = useState(false), [probeResult, setProbeResult] = useState<UnifiedOssProbeResult | null>(null);
  const [syncingNow, setSyncingNow] = useState(false), [connectedItems, setConnectedItems] = useState<readonly ConnectedSourceInventoryItem[]>([]);
  const modalRef = useRef<HTMLDivElement | null>(null), importFileRef = useRef<HTMLInputElement | null>(null);
  const [gitopsKind, setGitopsKind] = useState<GitOpsSourceKind>('http-json'), [gitopsUrl, setGitopsUrl] = useState('');
  const [gitopsRef, setGitopsRef] = useState('main'), [deployToken, setDeployToken] = useState('');
  const [gitopsBusy, setGitopsBusy] = useState(false), [gitopsStatus, setGitopsStatus] = useState<string | null>(null);
  const [activeSubSummary, setActiveSubSummary] = useState<string>('尚未订阅团队配置');
  const [showAdvancedDryRun, setShowAdvancedDryRun] = useState(false);
  const [dryRunConfigText, setDryRunConfigText] = useState('{"sourceId":"portal","baseUrl":"https://portal.example.com","spaceId":"sp-default","endpoint":{"method":"GET","path":"/api/items"},"itemsPath":"data.items","fieldMap":{"id":"id","title":"title","status":"status"},"statusMap":{"DONE":"done"}}');
  const [dryRunSampleText, setDryRunSampleText] = useState('{"data":{"items":[{"id":"REQ-1","title":"示例","status":"NEW_UNKNOWN"}]}}');
  const [dryRunResult, setDryRunResult] = useState<UnifiedPortalDryRunResult | null>(null);
  const [exportedProfileJson, setExportedProfileJson] = useState<string | null>(null);
  const [profileImportMsg, setProfileImportMsg] = useState<string | null>(null), [diagReportText, setDiagReportText] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab); setLoginFeedback(null); setProbeResult(null); setShowAdvancedDryRun(false); setProfileImportMsg(null); setDiagReportText(null);
    if (prefill?.platform) { setPlatformHint(prefill.platform); setAuthMode(PLATFORM_DEFAULT_AUTH_MODE[prefill.platform]); }
    if (prefill?.url !== undefined) setPlatformUrl(prefill.url);
    if (prefill?.gitopsKind) setGitopsKind(prefill.gitopsKind);
    if (prefill?.gitopsUrl !== undefined) setGitopsUrl(prefill.gitopsUrl);
    if (onLoadConnectedSources) void onLoadConnectedSources().then(setConnectedItems).catch(() => {});
  }, [open, initialTab, prefill, onLoadConnectedSources]);

  useEffect(() => {
    if (!open || tab !== 'maintainer' || !onGitOpsStatus) return;
    void onGitOpsStatus().then((res) => setActiveSubSummary(formatActiveSubscription(res))).catch(() => {});
  }, [open, tab, onGitOpsStatus]);

  useEffect(() => {
    if (!open) return;
    const win = modalRef.current?.ownerDocument?.defaultView ?? anchorRef?.current?.ownerDocument?.defaultView ?? window;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); onClose(); } };
    win.addEventListener('keydown', onKey);
    return () => win.removeEventListener('keydown', onKey);
  }, [open, onClose, anchorRef]);

  const channel = useMemo(() => classifyProbeAuthChannel(authMode, platformHint), [authMode, platformHint]);
  const realSources = useMemo(() => sources.filter((s) => !(s.sourceId === 'l0-local-git' && (s.entityCount ?? 0) === 0)), [sources]);
  const nowRefMs = evalTimeMs ?? Date.now();
  const driftedSources = useMemo(() => realSources.filter((s) => s.health === 'schema-drift'), [realSources]);
  const inventoryRows = useMemo(() => {
    const stripPrefix = (id: string) => id.replace(/^(?:gitlab|jenkins|github|ical|portal):/i, '');
    const byHost = new Map<string, { key?: string; label: string; host: string; platform: PlatformHint; url: string; health: SourceHealth }>();
    for (const c of connectedItems) {
      const p = inferPlatform(c.platform || c.host), normHost = stripPrefix(c.host);
      byHost.set(`${p}::${normHost}`, { key: c.key, label: `${c.platform ?? p} · ${normHost}`, host: normHost, platform: p, url: c.baseUrl ?? `https://${normHost}`, health: c.health ?? 'fresh' });
    }
    for (const s of realSources) {
      const p = inferPlatform(s.kind || s.sourceId), bare = stripPrefix(s.sourceId), host = bare.includes('.') ? bare : s.sourceId;
      const h: SourceHealth = s.health === 'schema-drift' ? 'schema-drift' : (s.health !== 'fresh' || (s.ttlMs > 0 && nowRefMs - s.observedMs > s.ttlMs)) ? (s.health === 'fresh' ? 'expired' : s.health) : 'fresh';
      const existing = byHost.get(`${p}::${host}`) ?? [...byHost.values()].find((v) => v.host === host);
      if (existing) existing.health = h;
      else byHost.set(`${p}::${host}`, { label: s.sourceId, host, platform: p, url: bare.includes('.') ? (bare.includes('://') ? bare : `https://${bare}`) : '', health: h });
    }
    return [...byHost.values()];
  }, [realSources, connectedItems, nowRefMs]);

  if (!open) return null;

  const needsUser = authMode === 'basic' || authMode === 'username-password' || authMode === 'form' || authMode === 'multi-field' || authMode === 'otp';
  const targetMeta = TARGET_FIELD_META[platformHint];
  const secretPlaceholder = platformHint === 'ical' ? '可选：私有日历令牌，公开链接留空即可' : (SECRET_PLACEHOLDERS[authMode] || '请输入凭据');

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = platformUrl.trim(), originHost = parseHost(url);
    if (!originHost) { setLoginFeedback({ ok: false, status: 400, reason: '请输入有效的平台地址（含主机名）' }); return; }
    const fields: Record<string, string> = {};
    if (needsUser && username.trim()) fields.username = username.trim();
    if (authMode === 'custom-header' && headerName.trim()) fields.headerName = headerName.trim();
    if (authMode === 'multi-field' && extraField.trim()) fields.tenant = extraField.trim();
    if (targetMeta && targetPath.trim()) fields[targetMeta.key] = targetPath.trim();
    if (secretValue && (authMode === 'username-password' || authMode === 'form' || authMode === 'multi-field' || authMode === 'basic')) fields.password = secretValue;
    setSubmitting(true); setLoginFeedback(null);
    try {
      setLoginFeedback(await onSubmitLogin({
        originHost, portalUrl: url.includes('://') ? url : `https://${url}`, platformHint, authMode,
        ...(secretValue ? { secretValue } : {}), ...(Object.keys(fields).length ? { fields } : {}),
        ...(otpCode.trim() ? { otpCode: otpCode.trim() } : {})
      }));
    } catch (err) { setLoginFeedback({ ok: false, status: 422, reason: err instanceof Error ? err.message : String(err) }); }
    finally { setSecretValue(''); setOtpCode(''); setExtraField(''); setDeployToken(''); setSubmitting(false); }
  };
  const handlePlatformChange = (next: PlatformHint) => { setPlatformHint(next); setAuthMode(PLATFORM_DEFAULT_AUTH_MODE[next]); setTargetPath(''); setProbeResult(null); };
  const runProbeOss = async () => {
    if (!onProbeOss || probing) return;
    const url = platformUrl.trim();
    if (!parseHost(url)) { setProbeResult({ ok: false, reachable: false, reason: '请先输入有效的平台地址' }); return; }
    setProbing(true); setProbeResult(null);
    try { setProbeResult(await onProbeOss(url.includes('://') ? url : `https://${url}`, platformHint)); }
    catch (err) { setProbeResult({ ok: false, reachable: false, reason: err instanceof Error ? err.message : String(err) }); }
    finally { setProbing(false); }
  };
  const runGitOps = async (action: UnifiedGitOpsAction) => {
    if (!onGitOpsAction || gitopsBusy) return;
    setGitopsBusy(true); setGitopsStatus('执行中…');
    try {
      const res = await onGitOpsAction(action, {
        sourceKind: gitopsKind, urlOrPath: gitopsUrl.trim(),
        ...(gitopsKind === 'git' && gitopsRef.trim() ? { ref: gitopsRef.trim() } : {}),
        ...(deployToken.trim() ? { deployToken: deployToken.trim() } : {})
      });
      setGitopsStatus(res.ok ? `成功：${res.summary ?? res.message ?? GITOPS_ACTION_LABELS[action]}` : `失败：${res.reason ?? res.summary ?? res.message ?? '请检查配置'}`);
      if (res.ok && onGitOpsStatus) void onGitOpsStatus().then((s) => setActiveSubSummary(formatActiveSubscription(s))).catch(() => {});
    } catch (err) { setGitopsStatus(`失败：${err instanceof Error ? err.message : String(err)}`); }
    finally { setDeployToken(''); setGitopsBusy(false); }
  };
  const runDryRun = async () => {
    if (!onDryRunPortal) return;
    try { setDryRunResult(await onDryRunPortal({ config: JSON.parse(dryRunConfigText), sampleJson: JSON.parse(dryRunSampleText) })); }
    catch (err) { setDryRunResult({ ok: false, reason: `JSON 解析失败：${err instanceof Error ? err.message : String(err)}` }); }
  };
  const runExportProfile = async () => {
    if (!onExportProfile) return;
    try { const res = await onExportProfile(); setExportedProfileJson(res.ok ? JSON.stringify(res.profile ?? {}, null, 2) : `导出失败：${res.reason ?? '未知错误'}`); }
    catch (err) { setExportedProfileJson(`导出失败：${err instanceof Error ? err.message : String(err)}`); }
  };
  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file || !onImportProfile) return;
    try { const res = await onImportProfile(JSON.parse(await file.text())); setProfileImportMsg(res.ok ? (res.message ?? '配置导入成功') : `导入失败：${res.reason ?? res.message ?? '格式无效'}`); }
    catch (err) { setProfileImportMsg(`导入失败：${err instanceof Error ? err.message : String(err)}`); }
  };
  const handleCopyDriftDiag = async () => {
    if (!onLoadDiagnostics) return;
    try {
      const raw = await onLoadDiagnostics(), text = typeof raw === 'string' ? raw : JSON.stringify(raw, null, 2);
      setDiagReportText(text);
      try { await navigator?.clipboard?.writeText?.(text); } catch { /* ignore */ }
    } catch (err) { setDiagReportText(`读取诊断失败：${err instanceof Error ? err.message : String(err)}`); }
  };

  const probeInfo = probeResult?.reachability ?? probeResult, isOssPlatform = platformHint !== 'portal';

  return (
    <OwnerDocumentPortal anchorRef={anchorRef}>
      <div ref={modalRef} className="wn-backdrop-in" role="dialog" aria-modal="true" aria-label="连接与维护" data-testid="wn-unified-login-modal"
        onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
        style={{ position: 'fixed', inset: 0, zIndex: 10020, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(15,23,42,0.52)', backdropFilter: 'blur(4px)', padding: 16 }}>
        <div className="wn-modal-in" style={{ width: 'min(620px, 100%)', maxHeight: '86vh', overflowY: 'auto', borderRadius: 12, padding: 18, background: 'var(--wn-bg-elevated, #ffffff)', color: 'var(--wn-text-primary, #0f172a)', border: '1px solid var(--wn-border-strong, #9fb0c5)', boxShadow: 'var(--wn-shadow-popover, 0 20px 48px rgba(15,23,42,0.28))' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
            <div role="tablist" style={{ display: 'flex', gap: 6 }}>
              {([['everyday', '连接工作平台'], ['maintainer', '团队配置同步']] as const).map(([id, text]) => (
                <button key={id} type="button" role="tab" aria-selected={tab === id} data-testid={`wn-login-tab-${id}`} onClick={() => setTab(id)} style={{ padding: '6px 12px', borderRadius: 7, fontSize: 12, fontWeight: 600, cursor: 'pointer', border: tab === id ? '1px solid var(--wn-accent, #0b7a6b)' : '1px solid transparent', background: tab === id ? 'var(--wn-accent-soft, #e7f5f2)' : 'transparent', color: 'var(--wn-text-primary, #0f172a)' }}>{text}</button>
              ))}
            </div>
            <button type="button" aria-label="关闭弹窗" onClick={onClose} style={{ border: 'none', background: 'transparent', color: 'var(--wn-text-muted, #526277)', cursor: 'pointer', fontSize: 15 }}>✕</button>
          </div>

          {tab === 'everyday' ? (
            <form onSubmit={handleLoginSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {inventoryRows.length > 0 && (
                <div data-testid="wn-connected-sources-strip" style={{ ...CARD_STYLE, padding: '8px 10px', gap: 6, background: 'var(--wn-bg-subtle, #f8fafc)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11.5 }}>
                    <strong style={{ fontWeight: 600 }}>已连接数据源（{inventoryRows.length}）</strong>
                    {onSyncNow && (
                      <button type="button" data-testid="wn-sync-now-btn" disabled={syncingNow} onClick={async () => { setSyncingNow(true); try { await onSyncNow(); } finally { setSyncingNow(false); } }} style={{ ...MINI_BTN_STYLE, color: 'var(--wn-accent, #0b7a6b)' }}>
                        {syncingNow ? '同步中…' : '立即同步'}
                      </button>
                    )}
                  </div>
                  {inventoryRows.map((row) => (
                    <div key={row.key ?? row.label} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5 }}>
                      <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.label}</span>
                      <span style={{ fontSize: 11, padding: '1px 6px', borderRadius: 999, background: row.health === 'fresh' ? 'var(--wn-a4-advance-bg, #ddf4f1)' : 'var(--wn-pain-warning-bg, #fef0d8)', color: row.health === 'fresh' ? 'var(--wn-a4-advance, #0d7a6f)' : 'var(--wn-pain-warning, #a15206)' }}>
                        {SOURCE_HEALTH_LABELS[row.health] ?? row.health}
                      </span>
                      {row.health === 'schema-drift'
                        ? <button type="button" onClick={() => setTab('maintainer')} style={MINI_BTN_STYLE}>排查结构</button>
                        : <button type="button" onClick={() => { setPlatformHint(row.platform); setAuthMode(PLATFORM_DEFAULT_AUTH_MODE[row.platform]); if (row.url) setPlatformUrl(row.url); }} style={MINI_BTN_STYLE}>续登</button>}
                      {onDisconnectSource && (
                        <button type="button" onClick={async () => { await onDisconnectSource(row.host, row.key); if (onLoadConnectedSources) setConnectedItems(await onLoadConnectedSources().catch(() => [])); }} style={{ ...MINI_BTN_STYLE, color: 'var(--wn-pain-danger, #be123c)' }}>断开</button>
                      )}
                    </div>
                  ))}
                </div>
              )}
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                <span>平台地址 (URL)</span>
                <input type="text" value={platformUrl} onChange={(e) => setPlatformUrl(e.target.value)} placeholder={platformHint === 'ical' ? 'https://calendar.example.com/team.ics' : 'https://portal.corp.example.com'} style={INPUT_STYLE} />
              </label>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                <CustomSelect label="平台类型" testId="wn-login-platform" value={platformHint} options={PLATFORM_OPTIONS} onChange={handlePlatformChange} />
                <CustomSelect label="认证方式" testId="wn-login-authmode" value={authMode} options={AUTH_MODE_OPTIONS} onChange={setAuthMode} />
                <span data-testid="wn-login-channel" style={{ fontSize: 11, color: 'var(--wn-text-muted, #64748b)' }}>{CHANNEL_HINTS[channel]}</span>
                {isOssPlatform && onProbeOss ? (
                  <button type="button" data-testid="wn-probe-oss-btn" disabled={probing} onClick={() => void runProbeOss()} style={{ ...BTN_STYLE, borderColor: 'var(--wn-accent-line, #a7d9cf)', background: 'var(--wn-accent-soft, #e7f5f2)', color: 'var(--wn-accent, #0b7a6b)', cursor: probing ? 'wait' : 'pointer' }}>
                    {probing ? '探测中…' : '1秒连通性探测'}
                  </button>
                ) : null}
              </div>
              {probeInfo ? (
                <div role="status" data-testid="wn-probe-oss-result" style={{ padding: '6px 10px', borderRadius: 6, fontSize: 11.5, background: probeInfo.reachable ? 'var(--wn-a4-advance-bg, #ddf4f1)' : 'var(--wn-pain-danger-bg, #ffe4e8)', color: probeInfo.reachable ? 'var(--wn-a4-advance, #0d7a6f)' : 'var(--wn-pain-danger, #be123c)' }}>
                  {formatProbeMessage(probeInfo)}
                </div>
              ) : null}
              {targetMeta ? <input type="text" data-testid="wn-login-target-path" value={targetPath} onChange={(e) => setTargetPath(e.target.value)} placeholder={targetMeta.placeholder} style={INPUT_STYLE} /> : null}
              {authMode === 'custom-header' ? <input type="text" value={headerName} onChange={(e) => setHeaderName(e.target.value)} placeholder="Header 名称 (如 X-API-Key)" style={INPUT_STYLE} /> : null}
              {needsUser ? <input type="text" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="用户名 / 账号" autoComplete="username" style={INPUT_STYLE} /> : null}
              {authMode !== 'qr' ? <input type="password" value={secretValue} onChange={(e) => setSecretValue(e.target.value)} placeholder={secretPlaceholder} autoComplete="off" style={INPUT_STYLE} /> : (
                <div style={{ fontSize: 11.5, color: 'var(--wn-text-muted, #526277)', padding: '6px 8px', borderRadius: 6, background: 'var(--wn-bg-subtle, #eef2f7)' }}>
                  请在浏览器完成扫码登录后，切换「会话凭据（Cookie）」粘贴凭据
                </div>
              )}
              {authMode === 'multi-field' ? <input type="text" value={extraField} onChange={(e) => setExtraField(e.target.value)} placeholder="附加字段（租户 / 域）" style={INPUT_STYLE} /> : null}
              {authMode === 'otp' ? <input type="text" value={otpCode} onChange={(e) => setOtpCode(e.target.value)} placeholder="动态口令 (OTP)" autoComplete="one-time-code" style={INPUT_STYLE} /> : null}
              {loginFeedback ? (
                <div role={loginFeedback.ok ? 'status' : 'alert'} data-testid={loginFeedback.ok ? 'wn-login-success' : 'wn-login-error'} style={{ padding: '8px 10px', borderRadius: 6, fontSize: 12, background: loginFeedback.ok ? 'var(--wn-a4-advance-bg, #ddf4f1)' : 'var(--wn-pain-danger-bg, #ffe4e8)', color: loginFeedback.ok ? 'var(--wn-a4-advance, #0d7a6f)' : 'var(--wn-pain-danger, #be123c)' }}>
                  {loginFeedback.ok
                    ? `连接成功${loginFeedback.storedHosts?.length ? `（已保存主机：${loginFeedback.storedHosts.join(', ')}）` : ''}`
                    : `认证未通过：${loginFeedback.reason ?? loginFeedback.message ?? '未能捕获有效凭据'}${loginFeedback.requiresVisibleBrowser ? ' · 需要可见浏览器完成登录' : ''}`}
                </div>
              ) : null}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
                <button type="button" onClick={onClose} style={BTN_STYLE}>取消</button>
                <button type="submit" disabled={submitting} data-testid="wn-login-submit" style={{ ...BTN_STYLE, border: 'none', background: 'var(--wn-accent-active, #0b7a6b)', color: '#fff', fontWeight: 600 }}>{submitting ? '验证中…' : '提交连接'}</button>
              </div>
            </form>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {driftedSources.length > 0 && (
                <div data-testid="wn-drift-banner" style={{ ...CARD_STYLE, background: 'var(--wn-pain-warning-bg, #fef0d8)', borderColor: 'var(--wn-pain-warning, #a15206)', color: 'var(--wn-pain-warning, #a15206)', fontSize: 11.5 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span>检测到 {driftedSources.length} 个源字段结构变化：{driftedSources.map((s) => s.sourceId).join('、')}</span>
                    {onLoadDiagnostics && <button type="button" data-testid="wn-copy-drift-diagnostics" onClick={() => void handleCopyDriftDiag()} style={{ ...MINI_BTN_STYLE, fontWeight: 600 }}>复制结构漂移诊断报告</button>}
                  </div>
                  {diagReportText && <pre style={{ margin: 0, maxHeight: 84, overflow: 'auto', padding: 6, borderRadius: 6, fontSize: 10.5, background: 'var(--wn-bg-surface, #ffffff)', color: 'var(--wn-text-primary, #0f172a)' }}>{diagReportText}</pre>}
                </div>
              )}
              <div style={CARD_STYLE}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <strong style={{ fontSize: 12 }}>团队共享配置</strong>
                  <span data-testid="wn-gitops-active-sub" style={{ fontSize: 11, color: 'var(--wn-text-muted, #64748b)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{activeSubSummary}</span>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <CustomSelect label="配置来源" testId="wn-gitops-kind" value={gitopsKind} options={GITOPS_SOURCE_OPTIONS} onChange={setGitopsKind} />
                  {gitopsKind === 'git' ? <input type="text" value={gitopsRef} onChange={(e) => setGitopsRef(e.target.value)} placeholder="分支（默认 main）" style={{ ...INPUT_STYLE, width: 140 }} /> : null}
                </div>
                <input type="text" value={gitopsUrl} onChange={(e) => setGitopsUrl(e.target.value)} placeholder={gitopsKind === 'local-file' ? '本地配置文件路径' : gitopsKind === 'http-json' ? '团队配置链接（https://...）' : '团队仓库地址'} style={INPUT_STYLE} />
                {gitopsKind === 'deploy-token' ? <input type="password" value={deployToken} onChange={(e) => setDeployToken(e.target.value)} placeholder="只读访问令牌（提交后立即清空）" autoComplete="off" style={INPUT_STYLE} /> : null}
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {([['subscribe', '订阅'], ['check-update', '检查更新'], ['update', '应用更新'], ['rollback', '安全回退']] as const).map(([act, text]) => (
                    <button key={act} type="button" disabled={gitopsBusy} onClick={() => void runGitOps(act)} style={{ ...BTN_STYLE, opacity: gitopsBusy ? 0.6 : 1, cursor: gitopsBusy ? 'wait' : 'pointer' }}>{text}</button>
                  ))}
                </div>
                {gitopsStatus ? <div style={{ fontSize: 11, color: 'var(--wn-text-secondary, #334155)' }}>{gitopsStatus}</div> : null}
              </div>

              <div style={CARD_STYLE}>
                <button type="button" data-testid="wn-toggle-advanced-dryrun" aria-expanded={showAdvancedDryRun} onClick={() => setShowAdvancedDryRun((v) => !v)} style={{ border: 'none', background: 'transparent', padding: 0, textAlign: 'left', fontSize: 12, fontWeight: 600, color: 'var(--wn-text-secondary, #334155)', cursor: 'pointer' }}>
                  {showAdvancedDryRun ? '收起字段映射预检 ▾' : '高级：自定义平台字段映射预检 ▸'}
                </button>
                {showAdvancedDryRun ? (
                  <>
                    <textarea rows={2} value={dryRunConfigText} onChange={(e) => setDryRunConfigText(e.target.value)} aria-label="平台字段配置 JSON" style={{ ...INPUT_STYLE, height: 'auto', padding: 6, fontFamily: 'monospace' }} />
                    <textarea rows={2} value={dryRunSampleText} onChange={(e) => setDryRunSampleText(e.target.value)} aria-label="平台数据样本 JSON" style={{ ...INPUT_STYLE, height: 'auto', padding: 6, fontFamily: 'monospace' }} />
                    <div><button type="button" data-testid="wn-portal-dryrun-btn" onClick={() => void runDryRun()} style={{ ...BTN_STYLE, borderColor: 'var(--wn-accent-line, #a7d9cf)', background: 'var(--wn-accent-soft, #e7f5f2)', color: 'var(--wn-accent, #0b7a6b)' }}>预检字段映射</button></div>
                    {dryRunResult ? (
                      <div data-testid="wn-dryrun-result" style={{ fontSize: 11, color: 'var(--wn-text-secondary, #334155)', display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <div>状态：{dryRunResult.ok ? '通过' : (dryRunResult.driftKind === 'schema-drift' ? '字段结构已变更' : '预检未通过')} · 条目 {dryRunResult.itemCount ?? 0}</div>
                        {(dryRunResult.reason ?? dryRunResult.message) ? <div>说明：{dryRunResult.reason ?? dryRunResult.message}</div> : null}
                        {dryRunResult.unmappedStatuses?.length ? <div data-testid="wn-dryrun-unmapped" style={{ color: 'var(--wn-pain-warning, #a15206)', fontWeight: 600 }}>发现未识别的状态值：{dryRunResult.unmappedStatuses.join(', ')}</div> : null}
                        {dryRunResult.driftReport ? (
                          <div data-testid="wn-dryrun-drift-report" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}><span>漂移诊断报告</span><CopyChip value={dryRunResult.driftReport} label="复制漂移报告" /></div>
                            <pre style={{ margin: 0, maxHeight: 90, overflow: 'auto', padding: 6, borderRadius: 6, fontSize: 10.5, background: 'var(--wn-bg-subtle, #eef2f7)' }}>{dryRunResult.driftReport}</pre>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </>
                ) : null}
              </div>

              <div style={CARD_STYLE}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <strong style={{ fontSize: 12 }}>无密钥个人配置</strong>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {onImportProfile && (
                      <>
                        <input ref={importFileRef} type="file" accept=".json,application/json" onChange={(e) => void handleImportFile(e)} style={{ display: 'none' }} />
                        <button type="button" data-testid="wn-import-profile-btn" onClick={() => importFileRef.current?.click()} style={BTN_STYLE}>导入配置</button>
                      </>
                    )}
                    <button type="button" data-testid="wn-export-profile-btn" onClick={() => void runExportProfile()} style={BTN_STYLE}>导出配置</button>
                    {exportedProfileJson ? <CopyChip value={exportedProfileJson} label="复制 JSON" /> : null}
                  </div>
                </div>
                {profileImportMsg ? <div data-testid="wn-import-profile-status" style={{ fontSize: 11, color: 'var(--wn-text-secondary, #334155)' }}>{profileImportMsg}</div> : null}
                {exportedProfileJson ? <pre style={{ margin: 0, maxHeight: 110, overflow: 'auto', padding: 8, borderRadius: 6, fontSize: 11, background: 'var(--wn-bg-subtle, #eef2f7)' }}>{exportedProfileJson}</pre> : null}
              </div>
            </div>
          )}
        </div>
      </div>
    </OwnerDocumentPortal>
  );
});
