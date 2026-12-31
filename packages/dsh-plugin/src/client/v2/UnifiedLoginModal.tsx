import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  PROBE_AUTH_MODES, classifyProbeAuthChannel,
  type AuthModeChannel, type ProbeAuthMode, type SourceWatermark
} from '@worknerve/contracts/kernel';
import { CopyChip, CustomSelect, OwnerDocumentPortal, type CustomSelectOption } from './primitives.tsx';
import type { ColdStartDiscoveryState, LoginModalTab } from './store.ts';
import {
  ConnectedAndLocalTab, TeamConfigAndMigrationTab,
  MODAL_BTN_STYLE, MODAL_CARD_STYLE, MODAL_INPUT_STYLE, MODAL_MINI_BTN_STYLE, MODAL_PRIMARY_BTN_STYLE,
  formatActiveSubscription, inferPlatform, normalizeInitialTab, parseHost,
  type AdaptersListPayload, type ConnectedSourceInventoryItem, type DataSourceTabId,
  type GitOpsSourceKind, type PlatformHint, type RegisteredSourceAsset,
  type UnifiedGitOpsAction, type UnifiedGitOpsResult, type UnifiedInventoryRow,
  type UnifiedLoginPrefill, type UnifiedLoginResult, type UnifiedLoginSubmitPayload,
  type UnifiedOssProbeResult, type UnifiedPortalDryRunResult, type UnifiedProfileExportResult,
  type V2FetchJsonFn
} from './DataSourceTabs.tsx';

export type {
  ConnectedSourceInventoryItem, GitOpsSourceKind, PlatformHint, UnifiedGitOpsAction,
  UnifiedGitOpsResult, UnifiedLoginPrefill, UnifiedLoginResult, UnifiedLoginSubmitPayload,
  UnifiedOssProbeResult, UnifiedPortalDryRunResult, UnifiedProfileExportResult
} from './DataSourceTabs.tsx';

/**
 * Layer 4 Track B — AI-First & Generic Primitive 3-Tab Data Source Management Modal (ADR-0008 v2 · 2026-12-31).
 * Tab 1: `已接入与本机` | Tab 2: `接入数据源` (AI scan + JSON import + External read-only command, or focused single-source re-auth) | Tab 3: `团队配置与迁移`.
 */

export type UnifiedLoginModalProps = Readonly<{
  open: boolean; initialTab?: LoginModalTab; sources?: readonly SourceWatermark[];
  evalTimeMs?: number; prefill?: UnifiedLoginPrefill | null;
  discovery?: ColdStartDiscoveryState | null; dshCtx?: any;
  anchorRef?: React.RefObject<HTMLElement | null>; onClose: () => void;
  fetchJson?: V2FetchJsonFn; onRefresh?: () => Promise<void>;
  onSubmitLogin: (payload: UnifiedLoginSubmitPayload) => Promise<UnifiedLoginResult>;
  onProbeOss?: (url: string, platformHint: PlatformHint) => Promise<UnifiedOssProbeResult>;
  onDryRunPortal?: (payload: { config: Record<string, unknown>; sampleJson: unknown }) => Promise<UnifiedPortalDryRunResult>;
  onGitOpsAction?: (action: UnifiedGitOpsAction, payload?: Record<string, unknown>) => Promise<UnifiedGitOpsResult>;
  onGitOpsStatus?: () => Promise<Readonly<Record<string, unknown>>>;
  onExportProfile?: () => Promise<UnifiedProfileExportResult>;
  onImportProfile?: (profileJson: unknown) => Promise<Readonly<{ ok: boolean; message?: string; reason?: string }>>;
  onDisconnectSource?: (host: string, key?: string, sourceId?: string) => Promise<void>;
  onSyncNow?: () => Promise<void>;
  onLoadConnectedSources?: () => Promise<readonly ConnectedSourceInventoryItem[]>;
  onLoadDiagnostics?: () => Promise<unknown>;
}>;

type ReAuthTarget = Readonly<{ host: string; label: string; platform: PlatformHint; url: string }>;

const AI_SCAN_PROMPT =
  '请先调用 worknerve_register_source 工具（参数 {"action":"discover"}）获取本机真实的 Git 仓库、已挂载 MCP 服务与已安装 CLI 清单，整理出可接入 WorkNerve 的只读数据源建议并向我确认；待我确认后，再调用 worknerve_register_source（action: "register"）逐项登记（严格只读、零凭据，后续后台确定性同步零 LLM）。';

const AUTH_MODE_LABELS: Readonly<Record<ProbeAuthMode, string>> = Object.freeze({
  token: '访问令牌 (Token)', basic: '基础认证 (Basic)', bearer: '持有者令牌 (Bearer)',
  'browser-session': '浏览器会话 (Cookie)', 'custom-header': '自定义请求头', 'username-password': '账号密码',
  'multi-field': '多字段表单', form: '门户表单登录', otp: '动态口令 (OTP)', qr: '扫码登录（浏览器）'
});
const AUTH_MODE_OPTIONS: readonly CustomSelectOption<ProbeAuthMode>[] = Object.freeze(
  PROBE_AUTH_MODES.map((m) => ({ value: m, label: AUTH_MODE_LABELS[m] ?? m }))
);
const SECRET_PLACEHOLDERS: Readonly<Record<ProbeAuthMode, string>> = Object.freeze({
  'username-password': '请输入登录密码', form: '请输入登录密码', 'multi-field': '请输入登录密码', otp: '请输入登录密码',
  token: '请输入访问令牌（Token）', bearer: '请输入访问令牌（Bearer）', basic: '请输入登录密码',
  'browser-session': '请粘贴会话凭据（Cookie）', 'custom-header': '请输入请求头密钥值', qr: ''
});
const CHANNEL_HINTS: Readonly<Record<AuthModeChannel, string>> = Object.freeze({
  'static-api': '通过接口凭据自动同步', 'portal-interactive': '通过网页登录会话同步'
});

function defaultAuthForPlatform(platform: PlatformHint, hint?: string): ProbeAuthMode {
  if (hint && (PROBE_AUTH_MODES as readonly string[]).includes(hint)) return hint as ProbeAuthMode;
  if (platform === 'gitlab' || platform === 'github') return 'token';
  if (platform === 'jenkins') return 'basic';
  if (platform === 'ical') return 'bearer';
  return 'username-password';
}
function formatProbeMessage(info: NonNullable<UnifiedOssProbeResult['reachability']> | UnifiedOssProbeResult): string {
  const ms = typeof info.latencyMs === 'number' ? `（${info.latencyMs}ms）` : '';
  if (!info.reachable) return `连通探测未通过：${info.reason ?? '服务不可达'}${ms}`;
  if (info.httpStatus === 401 || info.httpStatus === 403) return `服务可达 · 待验证凭据${ms}`;
  if (typeof info.httpStatus !== 'number' || (info.httpStatus >= 200 && info.httpStatus < 400)) return `连通正常${ms}`;
  return `服务可达（状态 ${info.httpStatus}）${ms}`;
}

async function launchAiScanSession(dshCtx: any): Promise<boolean> {
  const api = dshCtx?.sessions;
  if (!api || typeof api.create !== 'function') return false;
  const created = await api.create();
  const sid = typeof created === 'string' ? created.trim() : (created && typeof created === 'object' ? String(created.id ?? created.sessionId ?? '').trim() : '');
  if (!sid) return false;
  const isStr = typeof created === 'string';
  const ret = !isStr && typeof created?.retain === 'function'
    ? created.retain('worknerve-ai-scan')
    : typeof api.retain === 'function' ? api.retain(sid, { source: 'worknerve-ai-scan' }) : undefined;
  const release = typeof ret?.release === 'function' ? () => ret.release() : typeof ret === 'function' ? ret : undefined;
  try {
    const promptFn = !isStr && typeof created?.prompt === 'function'
      ? (text: string) => created.prompt(text, 'send')
      : ret?.ready
        ? async (text: string) => (await ret.ready).session?.prompt?.([{ type: 'text', text }], 'send')
        : typeof api.prompt === 'function' ? (text: string) => api.prompt(sid, text, 'send') : undefined;
    if (promptFn) await Promise.resolve(promptFn(AI_SCAN_PROMPT)).catch(() => {});
    if (typeof dshCtx?.uiWorkspace?.openSession === 'function') await dshCtx.uiWorkspace.openSession(sid);
    else dshCtx?.sessions?.select?.(sid);
    dshCtx?.layout?.selectPanel?.(null);
    return true;
  } finally {
    try { release?.(); } catch { /* ignore */ }
  }
}

export const UnifiedLoginModal = React.memo(function UnifiedLoginModal({
  open, initialTab = 'connected', sources = [], evalTimeMs, prefill, discovery, dshCtx, anchorRef, onClose,
  fetchJson, onRefresh, onSubmitLogin, onProbeOss, onDryRunPortal, onGitOpsAction, onGitOpsStatus,
  onExportProfile, onImportProfile, onDisconnectSource, onSyncNow, onLoadConnectedSources, onLoadDiagnostics
}: UnifiedLoginModalProps): React.JSX.Element | null {
  const [tab, setTab] = useState<DataSourceTabId>(() => normalizeInitialTab(initialTab, Boolean(prefill)));
  const [registeredSources, setRegisteredSources] = useState<readonly RegisteredSourceAsset[]>([]);
  const [localSources, setLocalSources] = useState<Readonly<{ dirs: readonly string[]; icsFiles: readonly string[] }>>({ dirs: [], icsFiles: [] });
  const [connectedItems, setConnectedItems] = useState<readonly ConnectedSourceInventoryItem[]>([]);
  const [reAuthTarget, setReAuthTarget] = useState<ReAuthTarget | null>(null);
  const [reAuthUrl, setReAuthUrl] = useState(''), [authMode, setAuthMode] = useState<ProbeAuthMode>('username-password');
  const [username, setUsername] = useState(''), [secretValue, setSecretValue] = useState('');
  const [headerName, setHeaderName] = useState('X-API-Key'), [otpCode, setOtpCode] = useState(''), [extraField, setExtraField] = useState('');
  const [submitting, setSubmitting] = useState(false), [loginFeedback, setLoginFeedback] = useState<UnifiedLoginResult | null>(null);
  const [probing, setProbing] = useState(false), [probeResult, setProbeResult] = useState<UnifiedOssProbeResult | null>(null);
  const [aiLaunching, setAiLaunching] = useState(false), [showAiPromptFallback, setShowAiPromptFallback] = useState(false);
  const [showAdvancedManual, setShowAdvancedManual] = useState(false);
  const [customImportMsg, setCustomImportMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [extSourceId, setExtSourceId] = useState(''), [extCommand, setExtCommand] = useState(''), [extArgs, setExtArgs] = useState('');
  const [extBusy, setExtBusy] = useState(false), [extFeedback, setExtFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [syncingNow, setSyncingNow] = useState(false);
  const [gitopsKind, setGitopsKind] = useState<GitOpsSourceKind>('http-json'), [gitopsUrl, setGitopsUrl] = useState('');
  const [gitopsRef, setGitopsRef] = useState('main'), [deployToken, setDeployToken] = useState('');
  const [activeSubSummary, setActiveSubSummary] = useState<string>('尚未订阅团队配置');
  const modalRef = useRef<HTMLDivElement | null>(null), customAdapterFileRef = useRef<HTMLInputElement | null>(null);

  const loadConnected = useCallback(async () => {
    if (onLoadConnectedSources) { setConnectedItems(await onLoadConnectedSources().catch(() => [])); return; }
    if (!fetchJson) return;
    const res = await fetchJson('/sources/connected', { method: 'GET' }).catch(() => ({} as Record<string, unknown>));
    if (Array.isArray(res.connected)) setConnectedItems(res.connected as ConnectedSourceInventoryItem[]);
  }, [fetchJson, onLoadConnectedSources]);

  const loadAdapters = useCallback(async () => {
    if (!fetchJson) return;
    const res = (await fetchJson('/adapters', { method: 'GET' }).catch(() => ({}))) as AdaptersListPayload;
    if (Array.isArray(res.registeredSources)) setRegisteredSources(res.registeredSources);
    if (res.localSources) setLocalSources({ dirs: res.localSources.dirs ?? [], icsFiles: res.localSources.icsFiles ?? [] });
  }, [fetchJson]);

  const refreshGitOpsStatus = useCallback(async () => {
    const fn = onGitOpsStatus ?? (fetchJson ? () => fetchJson('/gitops/status', { method: 'GET' }) : undefined);
    if (!fn) return;
    await fn().then((res) => setActiveSubSummary(formatActiveSubscription(res))).catch(() => {});
  }, [fetchJson, onGitOpsStatus]);

  const refreshAll = useCallback(async () => {
    await Promise.all([loadConnected(), loadAdapters(), onRefresh ? onRefresh().catch(() => {}) : Promise.resolve()]);
  }, [loadAdapters, loadConnected, onRefresh]);

  useEffect(() => {
    if (!open) return;
    setTab(normalizeInitialTab(initialTab, Boolean(prefill)));
    setLoginFeedback(null); setProbeResult(null); setCustomImportMsg(null); setExtFeedback(null); setShowAiPromptFallback(false); setShowAdvancedManual(false);
    if (prefill?.url?.trim()) {
      const p = prefill.platform ?? inferPlatform(prefill.url);
      const host = prefill.host || parseHost(prefill.url) || prefill.url.trim();
      setReAuthTarget({ host, label: prefill.label || host, platform: p, url: prefill.url.trim() });
      setReAuthUrl(prefill.url.trim());
      setAuthMode(defaultAuthForPlatform(p, prefill.authMode));
    } else {
      setReAuthTarget(null);
    }
    if (prefill?.gitopsKind) setGitopsKind(prefill.gitopsKind);
    if (prefill?.gitopsUrl !== undefined) setGitopsUrl(prefill.gitopsUrl);
    void Promise.all([loadConnected(), loadAdapters()]);
  }, [open, initialTab, prefill, loadAdapters, loadConnected]);

  useEffect(() => { if (open && tab === 'team') void refreshGitOpsStatus(); }, [open, tab, refreshGitOpsStatus]);
  useEffect(() => {
    if (!open) return;
    const win = modalRef.current?.ownerDocument?.defaultView ?? anchorRef?.current?.ownerDocument?.defaultView ?? window;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); onClose(); } };
    win.addEventListener('keydown', onKey);
    return () => win.removeEventListener('keydown', onKey);
  }, [open, onClose, anchorRef]);

  const channel = useMemo(() => classifyProbeAuthChannel(authMode, reAuthTarget?.platform ?? 'portal'), [authMode, reAuthTarget?.platform]);
  const realSources = useMemo(() => sources.filter((s) => !(s.sourceId === 'l0-local-git' && (s.entityCount ?? 0) === 0)), [sources]);
  const nowRefMs = evalTimeMs ?? Date.now();
  const driftedSources = useMemo(() => realSources.filter((s) => s.health === 'schema-drift'), [realSources]);

  const inventoryRows = useMemo<readonly UnifiedInventoryRow[]>(() => {
    const stripPrefix = (id: string) => id.replace(/^(?:gitlab|jenkins|github|ical|portal):/i, '');
    const map = new Map<string, UnifiedInventoryRow>();
    for (const c of connectedItems) {
      const p = (c.platform || inferPlatform(c.host)).toLowerCase(), normHost = stripPrefix(c.host);
      const origin = c.origin ?? (c.scope === 'system' ? 'system-package' : c.scope === 'enterprise' ? 'team-package' : (p === 'cli-gh' || p === 'cli-glab' ? 'local-discovery' : 'personal'));
      const rk = c.key ?? `${p}::${normHost}`;
      map.set(rk, {
        rowKey: rk, key: c.key, sourceId: c.sourceId, label: c.name || `${c.platform ?? p} · ${normHost}`,
        host: normHost, platform: p, authMode: c.authMode,
        url: c.baseUrl ?? (normHost.includes('.') ? `https://${normHost}` : ''),
        health: c.health ?? 'fresh', origin, requiresLocalApproval: c.requiresLocalApproval
      });
    }
    for (const s of realSources) {
      const p = s.kind.startsWith('t1-gh') ? 'cli-gh' : s.kind.startsWith('t1-glab') ? 'cli-glab' : inferPlatform(s.kind || s.sourceId);
      const bare = stripPrefix(s.sourceId), host = bare.includes('.') ? bare : s.sourceId;
      const h = s.health === 'schema-drift' ? 'schema-drift' : (s.health !== 'fresh' || (s.ttlMs > 0 && nowRefMs - s.observedMs > s.ttlMs)) ? (s.health === 'fresh' ? 'expired' : s.health) : 'fresh';
      const existing = [...map.values()].find((v) => (v.sourceId && v.sourceId === s.sourceId) || v.host === host);
      if (existing && !existing.requiresLocalApproval) { map.set(existing.rowKey, { ...existing, health: h }); continue; }
      if (existing) continue;
      const origin = s.kind.startsWith('l0-') || p === 'cli-gh' || p === 'cli-glab' ? 'local-discovery' : 'personal';
      const rk = `wm::${s.sourceId}`;
      map.set(rk, { rowKey: rk, sourceId: s.sourceId, label: s.sourceId, host, platform: p, url: bare.includes('.') ? (bare.includes('://') ? bare : `https://${bare}`) : '', health: h, origin });
    }
    return [...map.values()];
  }, [connectedItems, realSources, nowRefMs]);

  if (!open) return null;

  const probeOssFn = onProbeOss ?? (fetchJson ? async (url: string, platformHint: PlatformHint) => (await fetchJson('/sources/probe-oss', { method: 'POST', body: JSON.stringify({ url, platformHint }) })) as unknown as UnifiedOssProbeResult : undefined);
  const dryRunPortalFn = onDryRunPortal ?? (fetchJson ? async (payload: { config: Record<string, unknown>; sampleJson: unknown }) => (await fetchJson('/portal/dry-run', { method: 'POST', body: JSON.stringify(payload) })) as unknown as UnifiedPortalDryRunResult : undefined);
  const gitOpsActionFn = onGitOpsAction ?? (fetchJson ? async (action: UnifiedGitOpsAction, payload?: Record<string, unknown>) => (await fetchJson(`/gitops/${action}`, { method: 'POST', body: JSON.stringify(payload ?? {}) })) as unknown as UnifiedGitOpsResult : undefined);
  const exportProfileFn = onExportProfile ?? (fetchJson ? async () => (await fetchJson('/profile/export', { method: 'GET' })) as unknown as UnifiedProfileExportResult : undefined);
  const importProfileFn = onImportProfile ?? (fetchJson ? async (profileJson: unknown) => {
    const res = await fetchJson('/profile/import', { method: 'POST', body: JSON.stringify({ profile: profileJson }) });
    if (res.ok !== false && Number(res.status ?? 200) < 400) { await refreshAll(); return { ok: true, message: '配置导入成功并已刷新工作台' }; }
    return { ok: false, reason: String(res.reason ?? res.message ?? '导入失败') };
  } : undefined);
  const loadDiagnosticsFn = onLoadDiagnostics ?? (fetchJson ? () => fetchJson('/diagnostics', { method: 'GET' }) : undefined);

  const handleDisconnectRow = async (row: UnifiedInventoryRow) => {
    if (onDisconnectSource) await onDisconnectSource(row.host, row.key, row.sourceId);
    else if (fetchJson) await fetchJson('/sources/disconnect', { method: 'POST', body: JSON.stringify({ host: row.host, ...(row.key ? { key: row.key } : {}), ...(row.sourceId ? { sourceId: row.sourceId } : {}) }) });
    await refreshAll();
  };
  const handleApproveSource = async (row: UnifiedInventoryRow) => {
    if (!fetchJson) return;
    const found = registeredSources.find((s) => s.sourceId === row.sourceId);
    const payload = found
      ? { ...found, enabled: true, requiresLocalApproval: false }
      : { sourceId: row.sourceId ?? row.host, kind: row.platform, name: row.label, scope: 'personal', command: row.url, readOnly: true, enabled: true };
    const res = await fetchJson('/adapters/register', { method: 'POST', body: JSON.stringify(payload) });
    if (res.ok === false || Number(res.status ?? 200) >= 400) {
      setCustomImportMsg({ ok: false, text: `本机批准失败：${String(res.reason ?? res.message ?? '校验未通过')}` });
      return;
    }
    await refreshAll();
  };
  const handleLocalAction = async (payload: Record<string, unknown>): Promise<Readonly<{ ok: boolean; reason?: string }>> => {
    if (!fetchJson) return { ok: false, reason: '本地接口未配置' };
    const res = await fetchJson('/adapters/local', { method: 'POST', body: JSON.stringify(payload) });
    const ok = res.ok !== false && Number(res.status ?? 200) < 400;
    if (ok) await refreshAll();
    return { ok, ...(typeof res.reason === 'string' ? { reason: res.reason } : typeof res.message === 'string' ? { reason: res.message } : {}) };
  };
  const handleSyncNowClick = onSyncNow ? async () => { setSyncingNow(true); try { await onSyncNow(); await loadConnected(); } finally { setSyncingNow(false); } } : undefined;

  const openReAuthForRow = (row: UnifiedInventoryRow) => {
    const p = inferPlatform(row.platform);
    const url = row.url || (row.host ? `https://${row.host}` : '');
    setReAuthTarget({ host: row.host || parseHost(url) || row.label, label: row.label, platform: p, url });
    setReAuthUrl(url);
    setAuthMode(defaultAuthForPlatform(p, row.authMode));
    setLoginFeedback(null); setProbeResult(null); setTab('add');
  };

  const handleAiScanClick = async () => {
    if (aiLaunching) return;
    setAiLaunching(true);
    try {
      const launched = await launchAiScanSession(dshCtx);
      if (launched) { onClose(); return; }
      setTab('add'); setReAuthTarget(null); setShowAiPromptFallback(true);
    } catch {
      setTab('add'); setReAuthTarget(null); setShowAiPromptFallback(true);
    } finally { setAiLaunching(false); }
  };

  const handleImportCustomAdapter = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file) return;
    if (!fetchJson) { setCustomImportMsg({ ok: false, text: '导入失败：后端注册接口不可用' }); return; }
    try {
      const parsed = JSON.parse(await file.text()) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) { setCustomImportMsg({ ok: false, text: '导入失败：JSON 顶层必须是对象' }); return; }
      const forcedPersonal = { ...(parsed as Record<string, unknown>), scope: 'personal', readOnly: true };
      const res = await fetchJson('/adapters/register', { method: 'POST', body: JSON.stringify(forcedPersonal) });
      const ok = res.ok !== false && Number(res.status ?? 200) < 400;
      if (ok) {
        const src = res.source as { name?: string; sourceId?: string } | undefined;
        setCustomImportMsg({ ok: true, text: `已登记声明式配置：${src?.name ?? src?.sourceId ?? file.name}` });
        await refreshAll();
      } else {
        setCustomImportMsg({ ok: false, text: `导入失败：${String(res.reason ?? res.message ?? '校验未通过')}` });
      }
    } catch (err) { setCustomImportMsg({ ok: false, text: `导入失败：${err instanceof Error ? err.message : String(err)}` }); }
  };

  const handleExternalCmdSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const sid = extSourceId.trim(), cmd = extCommand.trim(), args = extArgs.trim();
    if (!sid || !cmd) { setExtFeedback({ ok: false, text: '请填写源标识和只读命令名称' }); return; }
    if (!fetchJson) { setExtFeedback({ ok: false, text: '未连接后端注册接口' }); return; }
    setExtBusy(true); setExtFeedback(null);
    try {
      const res = await fetchJson('/adapters/register', { method: 'POST', body: JSON.stringify({ kind: 'external-command', sourceId: sid, name: sid, command: cmd, ...(args ? { args } : {}), scope: 'personal', readOnly: true }) });
      const ok = res.ok !== false && Number(res.status ?? 200) < 400;
      if (ok) { setExtSourceId(''); setExtCommand(''); setExtArgs(''); setExtFeedback({ ok: true, text: `已登记只读命令源：${sid}` }); await refreshAll(); }
      else setExtFeedback({ ok: false, text: `登记失败：${String(res.reason ?? res.message ?? '校验未通过')}` });
    } catch (err) { setExtFeedback({ ok: false, text: `登记失败：${err instanceof Error ? err.message : String(err)}` }); }
    finally { setExtBusy(false); }
  };

  const needsUser = authMode === 'basic' || authMode === 'username-password' || authMode === 'form' || authMode === 'multi-field' || authMode === 'otp';
  const handleReAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawUrl = reAuthUrl.trim(), originHost = parseHost(rawUrl);
    if (!originHost) { setLoginFeedback({ ok: false, status: 400, reason: '请输入有效的平台地址（含主机名）' }); return; }
    const fields: Record<string, string> = {};
    if (needsUser && username.trim()) fields.username = username.trim();
    if (authMode === 'custom-header' && headerName.trim()) fields.headerName = headerName.trim();
    if (authMode === 'multi-field' && extraField.trim()) fields.tenant = extraField.trim();
    if (secretValue && (authMode === 'username-password' || authMode === 'form' || authMode === 'multi-field' || authMode === 'basic')) fields.password = secretValue;
    setSubmitting(true); setLoginFeedback(null);
    try {
      const res = await onSubmitLogin({
        originHost, portalUrl: rawUrl.includes('://') ? rawUrl : `https://${rawUrl}`,
        platformHint: reAuthTarget?.platform ?? 'portal', authMode,
        ...(secretValue ? { secretValue } : {}), ...(Object.keys(fields).length ? { fields } : {}),
        ...(otpCode.trim() ? { otpCode: otpCode.trim() } : {})
      });
      setLoginFeedback(res);
      if (res.ok) await loadConnected();
    } catch (err) { setLoginFeedback({ ok: false, status: 422, reason: err instanceof Error ? err.message : String(err) }); }
    finally { setSecretValue(''); setOtpCode(''); setExtraField(''); setSubmitting(false); }
  };

  const runProbeOss = async () => {
    if (!probeOssFn || probing || !reAuthTarget) return;
    const url = reAuthUrl.trim();
    if (!parseHost(url)) { setProbeResult({ ok: false, reachable: false, reason: '请先输入有效的平台地址' }); return; }
    setProbing(true); setProbeResult(null);
    try { setProbeResult(await probeOssFn(url.includes('://') ? url : `https://${url}`, reAuthTarget.platform)); }
    catch (err) { setProbeResult({ ok: false, reachable: false, reason: err instanceof Error ? err.message : String(err) }); }
    finally { setProbing(false); }
  };

  const probeInfo = probeResult?.reachability ?? probeResult;

  return (
    <OwnerDocumentPortal anchorRef={anchorRef}>
      <div ref={modalRef} className="wn-backdrop-in" role="dialog" aria-modal="true" aria-label="数据源管理" data-testid="wn-unified-login-modal"
        onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
        style={{ position: 'fixed', inset: 0, zIndex: 10020, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(15,23,42,0.52)', backdropFilter: 'blur(4px)', padding: 12 }}>
        <div className="wn-modal-in" style={{ width: 'min(640px, 100%)', boxSizing: 'border-box', maxHeight: '86vh', overflowY: 'auto', borderRadius: 12, padding: 16, background: 'var(--wn-bg-elevated, #ffffff)', color: 'var(--wn-text-primary, #111827)', border: '1px solid var(--wn-border-strong, #dde4ec)', boxShadow: 'var(--wn-shadow-popover, 0 20px 48px rgba(15,23,42,0.28))' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 12 }}>
            <div role="tablist" aria-label="数据源管理分页" style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
              {([['connected', '已接入与本机'], ['add', '接入数据源'], ['team', '团队配置与迁移']] as const).map(([id, text]) => (
                <button key={id} type="button" role="tab" aria-selected={tab === id} data-testid={`wn-login-tab-${id}`}
                  onClick={() => { if (id === 'add') setReAuthTarget(null); setTab(id); }}
                  style={{ padding: '6px 11px', borderRadius: 7, fontSize: 12, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap', border: tab === id ? '1px solid var(--wn-accent-line, #a7d9cf)' : '1px solid transparent', background: tab === id ? 'var(--wn-accent-soft, #e7f5f2)' : 'transparent', color: tab === id ? 'var(--wn-accent, #0b7a6b)' : 'var(--wn-text-secondary, #526072)' }}>
                  {text}
                </button>
              ))}
            </div>
            <button type="button" aria-label="关闭弹窗" onClick={onClose} style={{ border: 'none', background: 'transparent', color: 'var(--wn-text-muted, #94a3b8)', cursor: 'pointer', fontSize: 15, flexShrink: 0 }}>✕</button>
          </div>

          {tab === 'connected' ? (
            <ConnectedAndLocalTab rows={inventoryRows} discovery={discovery} registeredSources={registeredSources} localSources={localSources}
              syncingNow={syncingNow} onSyncNow={handleSyncNowClick}
              onOpenAddTab={() => { setReAuthTarget(null); setTab('add'); }} onOpenReAuth={openReAuthForRow}
              onOpenTeamTab={() => setTab('team')} onTriggerAiScan={() => void handleAiScanClick()}
              onDisconnect={handleDisconnectRow} onApproveSource={handleApproveSource} onLocalAction={handleLocalAction} />
          ) : tab === 'add' ? (
            reAuthTarget ? (
              <form onSubmit={handleReAuthSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', paddingBottom: 6, borderBottom: '1px solid var(--wn-border-hairline, #eaf0f5)' }}>
                  <strong style={{ fontSize: 12.5 }}>续登数据源 · {reAuthTarget.host}</strong>
                  <button type="button" data-testid="wn-reauth-back-btn" onClick={() => { setReAuthTarget(null); setLoginFeedback(null); setProbeResult(null); }} style={MODAL_MINI_BTN_STYLE}>← 返回通用接入</button>
                </div>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                  <span style={{ color: 'var(--wn-text-body, #334155)', fontWeight: 500 }}>服务地址 (URL)</span>
                  <input type="text" data-testid="wn-login-url" value={reAuthUrl} onChange={(e) => setReAuthUrl(e.target.value)} placeholder="https://..." style={MODAL_INPUT_STYLE} />
                </label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <CustomSelect label="认证方式" testId="wn-login-authmode" value={authMode} options={AUTH_MODE_OPTIONS} onChange={setAuthMode} />
                  <span data-testid="wn-login-channel" style={{ fontSize: 11, color: 'var(--wn-text-muted, #94a3b8)' }}>{CHANNEL_HINTS[channel]}</span>
                  {reAuthTarget.platform !== 'portal' && probeOssFn ? (
                    <button type="button" data-testid="wn-probe-oss-btn" disabled={probing} onClick={() => void runProbeOss()} style={{ ...MODAL_BTN_STYLE, borderColor: 'var(--wn-accent-line, #a7d9cf)', background: 'var(--wn-accent-soft, #e7f5f2)', color: 'var(--wn-accent, #0b7a6b)', cursor: probing ? 'wait' : 'pointer' }}>{probing ? '探测中…' : '1秒连通性探测'}</button>
                  ) : null}
                </div>
                {probeInfo ? (
                  <div role="status" data-testid="wn-probe-oss-result" style={{ padding: '6px 10px', borderRadius: 6, fontSize: 11.5, background: probeInfo.reachable ? 'var(--wn-a4-advance-bg, #e7f5f2)' : 'var(--wn-pain-danger-bg, #fdeceb)', color: probeInfo.reachable ? 'var(--wn-a4-advance, #0b7a6b)' : 'var(--wn-pain-danger, #c0392b)' }}>{formatProbeMessage(probeInfo)}</div>
                ) : null}
                {authMode === 'custom-header' ? <input type="text" value={headerName} onChange={(e) => setHeaderName(e.target.value)} placeholder="Header 名称 (如 X-API-Key)" style={MODAL_INPUT_STYLE} /> : null}
                {needsUser ? <input type="text" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="用户名 / 账号" autoComplete="username" style={MODAL_INPUT_STYLE} /> : null}
                {authMode !== 'qr' ? <input type="password" value={secretValue} onChange={(e) => setSecretValue(e.target.value)} placeholder={SECRET_PLACEHOLDERS[authMode] || '请输入凭据'} autoComplete="off" style={MODAL_INPUT_STYLE} /> : (
                  <div style={{ fontSize: 11.5, color: 'var(--wn-text-secondary, #526072)', padding: '6px 8px', borderRadius: 6, background: 'var(--wn-bg-subtle, #edf1f5)' }}>请在浏览器完成扫码登录后，切换「浏览器会话 (Cookie)」粘贴凭据</div>
                )}
                {authMode === 'multi-field' ? <input type="text" value={extraField} onChange={(e) => setExtraField(e.target.value)} placeholder="附加字段（租户 / 域）" style={MODAL_INPUT_STYLE} /> : null}
                {authMode === 'otp' ? <input type="text" value={otpCode} onChange={(e) => setOtpCode(e.target.value)} placeholder="动态口令 (OTP)" autoComplete="one-time-code" style={MODAL_INPUT_STYLE} /> : null}
                {loginFeedback ? (
                  <div role={loginFeedback.ok ? 'status' : 'alert'} data-testid={loginFeedback.ok ? 'wn-login-success' : 'wn-login-error'} style={{ padding: '8px 10px', borderRadius: 6, fontSize: 12, background: loginFeedback.ok ? 'var(--wn-a4-advance-bg, #e7f5f2)' : 'var(--wn-pain-danger-bg, #fdeceb)', color: loginFeedback.ok ? 'var(--wn-a4-advance, #0b7a6b)' : 'var(--wn-pain-danger, #c0392b)' }}>
                    {loginFeedback.ok ? `凭据已更新${loginFeedback.storedHosts?.length ? `（${loginFeedback.storedHosts.join(', ')}）` : ''}` : `认证未通过：${loginFeedback.reason ?? loginFeedback.message ?? '未能捕获有效凭据'}${loginFeedback.requiresVisibleBrowser ? ' · 需要可见浏览器完成登录' : ''}`}
                  </div>
                ) : null}
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 2 }}>
                  <button type="button" onClick={onClose} style={MODAL_BTN_STYLE}>取消</button>
                  <button type="submit" disabled={submitting} data-testid="wn-login-submit" style={MODAL_PRIMARY_BTN_STYLE}>{submitting ? '更新中…' : '更新凭据并同步'}</button>
                </div>
              </form>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
                <div data-testid="wn-ai-scan-card" style={{ ...MODAL_CARD_STYLE, borderColor: 'var(--wn-accent-line, #a7d9cf)', background: 'var(--wn-accent-soft, #e7f5f2)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 12.5, color: 'var(--wn-text-primary, #111827)' }}>AI 智能扫描并接入（推荐）</strong>
                    <button type="button" data-testid="wn-ai-scan-connect-btn" disabled={aiLaunching} onClick={() => void handleAiScanClick()} style={MODAL_PRIMARY_BTN_STYLE}>
                      {aiLaunching ? '正在唤起会话…' : '让 AI 扫描本机并接入 ✦'}
                    </button>
                  </div>
                  <div style={{ fontSize: 11.5, lineHeight: 1.5, color: 'var(--wn-text-body, #334155)' }}>
                    唤起 DSH 原生 AI 会话检查本机 Git 仓库、已安装 MCP 服务、本机 CLI 与可达门户；经你确认后调用 <code>worknerve_register_source</code> 登记为只读数据源，后续后台同步 100% 确定性运行（零 LLM）。
                  </div>
                  {showAiPromptFallback && (
                    <div data-testid="wn-ai-scan-prompt-fallback" style={{ display: 'flex', flexDirection: 'column', gap: 5, padding: 8, borderRadius: 7, background: 'var(--wn-bg-surface, #ffffff)', border: '1px solid var(--wn-border-hairline, #eaf0f5)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <span style={{ fontSize: 11, color: 'var(--wn-text-secondary, #526072)' }}>当前独立预览模式未连接 DSH 原生会话，可复制以下指令发给任意 Agent：</span>
                        <CopyChip value={AI_SCAN_PROMPT} label="复制扫描指令" />
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--wn-text-primary, #111827)', lineHeight: 1.45 }}>{AI_SCAN_PROMPT}</div>
                    </div>
                  )}
                </div>

                <div style={MODAL_CARD_STYLE}>
                  <button type="button" data-testid="wn-advanced-manual-toggle" aria-expanded={showAdvancedManual} onClick={() => setShowAdvancedManual((v) => !v)} style={{ border: 'none', background: 'transparent', padding: 0, textAlign: 'left', fontSize: 12, fontWeight: 600, color: 'var(--wn-text-secondary, #526072)', cursor: 'pointer' }}>
                    {showAdvancedManual ? '收起离线手动导入与命令登记 ▾' : '高级：离线手动导入与命令登记 ▸'}
                  </button>
                  {showAdvancedManual ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 4 }}>
                      <div data-testid="wn-import-json-card" style={{ ...MODAL_CARD_STYLE, background: 'var(--wn-bg-surface, #ffffff)' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: 12 }}>导入声明式 JSON 映射</strong>
                          <input ref={customAdapterFileRef} type="file" accept=".json,application/json" onChange={(e) => void handleImportCustomAdapter(e)} style={{ display: 'none' }} />
                          <button type="button" data-testid="wn-import-custom-adapter-btn" onClick={() => customAdapterFileRef.current?.click()} style={MODAL_BTN_STYLE}>选择 JSON 文件</button>
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--wn-text-secondary, #526072)', lineHeight: 1.45 }}>
                          支持导入自研业务门户的通用 HTTP/JSON 声明式字段映射模板（零凭据，直接登记为本机只读数据源）。
                        </div>
                        {customImportMsg && <div role={customImportMsg.ok ? 'status' : 'alert'} data-testid="wn-import-custom-adapter-status" style={{ fontSize: 11, color: customImportMsg.ok ? 'var(--wn-accent, #0b7a6b)' : 'var(--wn-pain-danger, #c0392b)' }}>{customImportMsg.text}</div>}
                      </div>

                      <form data-testid="wn-external-cmd-form" onSubmit={handleExternalCmdSubmit} style={{ ...MODAL_CARD_STYLE, background: 'var(--wn-bg-surface, #ffffff)' }}>
                        <strong style={{ fontSize: 12 }}>登记外部只读命令</strong>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 7 }}>
                          <input type="text" data-testid="wn-field-sourceId" value={extSourceId} onChange={(e) => setExtSourceId(e.target.value)} placeholder="源标识（如 my-readonly-cli）" style={MODAL_INPUT_STYLE} />
                          <input type="text" data-testid="wn-field-command" value={extCommand} onChange={(e) => setExtCommand(e.target.value)} placeholder="只读命令（禁 cmd/bash/powershell）" style={MODAL_INPUT_STYLE} />
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                          <input type="text" data-testid="wn-field-args" value={extArgs} onChange={(e) => setExtArgs(e.target.value)} placeholder="参数（可选，空格或 JSON 数组，输出标准 ADR-0007 Fact JSON）" style={{ ...MODAL_INPUT_STYLE, flex: '1 1 220px', minWidth: 0 }} />
                          <button type="submit" disabled={extBusy} data-testid="wn-external-cmd-submit" style={MODAL_PRIMARY_BTN_STYLE}>{extBusy ? '登记中…' : '登记并同步'}</button>
                        </div>
                        {extFeedback && <div role={extFeedback.ok ? 'status' : 'alert'} data-testid="wn-external-cmd-status" style={{ fontSize: 11, color: extFeedback.ok ? 'var(--wn-accent, #0b7a6b)' : 'var(--wn-pain-danger, #c0392b)' }}>{extFeedback.text}</div>}
                      </form>
                    </div>
                  ) : null}
                </div>
              </div>
            )
          ) : (
            <TeamConfigAndMigrationTab driftedSources={driftedSources} gitopsKind={gitopsKind} setGitopsKind={setGitopsKind}
              gitopsUrl={gitopsUrl} setGitopsUrl={setGitopsUrl} gitopsRef={gitopsRef} setGitopsRef={setGitopsRef}
              deployToken={deployToken} setDeployToken={setDeployToken} activeSubSummary={activeSubSummary}
              onGitOpsAction={gitOpsActionFn} onRefreshGitOpsStatus={refreshGitOpsStatus}
              onExportProfile={exportProfileFn} onImportProfile={importProfileFn}
              onDryRunPortal={dryRunPortalFn} onLoadDiagnostics={loadDiagnosticsFn} />
          )}
        </div>
      </div>
    </OwnerDocumentPortal>
  );
});
