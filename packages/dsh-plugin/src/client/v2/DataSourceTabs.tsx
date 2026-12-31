import React, { useMemo, useRef, useState } from 'react';
import type { ProbeAuthMode, SourceHealth, SourceWatermark } from '@worknerve/contracts/kernel';
import { CopyChip, CustomSelect, type CustomSelectOption } from './primitives.tsx';
import type { ColdStartDiscoveryState, LoginModalTab } from './store.ts';

/**
 * Data-driven 3-Tab Data Source Management UI pieces (ADR-0008 v2 · 2026-12-31).
 * Tab 1: Connected Sources & Local Environment (`已接入与本机`)
 * Tab 3: Team GitOps Config & Zero-Secret Cross-Machine Migration (`团队配置与迁移`)
 */

export type DataSourceTabId = 'connected' | 'add' | 'team';
export type PlatformHint = 'portal' | 'gitlab' | 'github' | 'jenkins' | 'ical' | 'external-command';
export type GitOpsSourceKind = 'git' | 'http-json' | 'local-file' | 'deploy-token';
export type UnifiedGitOpsAction = 'subscribe' | 'check-update' | 'update' | 'rollback';
export type AdapterScope = 'personal' | 'enterprise' | 'system';

export type RegisteredSourceAsset = Readonly<{
  sourceId: string; kind: string; name: string; scope: 'personal' | 'system'; readOnly: true;
  baseUrl?: string; spaceId?: string; projectPath?: string; jobPath?: string; repo?: string;
  command?: string; args?: readonly string[]; timeoutMs?: number; intervalMs?: number;
  capabilityRef?: string; systemSlug?: string; enabled?: boolean; requiresLocalApproval?: boolean;
  [k: string]: unknown;
}>;
export type AdaptersListPayload = Readonly<{
  ok?: boolean; registeredSources?: readonly RegisteredSourceAsset[];
  localSources?: Readonly<{ dirs: readonly string[]; icsFiles: readonly string[] }>;
}>;
export type UnifiedLoginPrefill = Readonly<{ platform?: PlatformHint; url?: string; host?: string; label?: string; authMode?: string; gitopsKind?: GitOpsSourceKind; gitopsUrl?: string }>;
export type ConnectedSourceInventoryItem = Readonly<{ key?: string; host: string; platform?: string; authMode?: string; baseUrl?: string; health?: SourceHealth | string; sourceId?: string; name?: string; origin?: 'personal' | 'team-package' | 'system-package' | 'local-discovery'; scope?: AdapterScope; requiresLocalApproval?: boolean }>;
export type UnifiedLoginSubmitPayload = Readonly<{ originHost: string; portalUrl: string; platformHint: PlatformHint; authMode: ProbeAuthMode; secretValue?: string; fields?: Readonly<Record<string, string>>; otpCode?: string }>;
export type UnifiedLoginResult = Readonly<{ ok: boolean; status?: number; reason?: string; message?: string; requiresVisibleBrowser?: boolean; finalUrl?: string; storedHosts?: readonly string[] }>;
export type UnifiedPortalDryRunResult = Readonly<{ ok: boolean; itemCount?: number; missingIdCount?: number; unmappedStatuses?: readonly string[]; driftKind?: string; reason?: string; message?: string; driftReport?: string }>;
export type UnifiedGitOpsResult = Readonly<{ ok: boolean; summary?: string; message?: string; reason?: string; [k: string]: unknown }>;
export type UnifiedProfileExportResult = Readonly<{ ok: boolean; profile?: unknown; reason?: string }>;
export type UnifiedOssProbeResult = Readonly<{ ok?: boolean; reachable?: boolean; httpStatus?: number; latencyMs?: number; reason?: string; reachability?: Readonly<{ ok?: boolean; reachable?: boolean; httpStatus?: number; latencyMs?: number; reason?: string }> }>;
export type V2FetchJsonFn = (path: string, init?: RequestInit) => Promise<Record<string, unknown>>;

export const MODAL_INPUT_STYLE: React.CSSProperties = { width: '100%', boxSizing: 'border-box', height: 32, padding: '0 10px', borderRadius: 6, fontSize: 12, border: '1px solid var(--wn-border-strong, #dde4ec)', background: 'var(--wn-bg-surface, #ffffff)', color: 'var(--wn-text-primary, #111827)' };
export const MODAL_BTN_STYLE: React.CSSProperties = { padding: '5px 10px', borderRadius: 7, fontSize: 12, fontWeight: 500, cursor: 'pointer', whiteSpace: 'nowrap', border: '1px solid var(--wn-border-strong, #dde4ec)', background: 'var(--wn-bg-surface, #ffffff)', color: 'var(--wn-text-primary, #111827)' };
export const MODAL_PRIMARY_BTN_STYLE: React.CSSProperties = { padding: '5px 12px', borderRadius: 7, fontSize: 12, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap', border: 'none', background: 'var(--wn-accent-active, #0b7a6b)', color: 'var(--wn-accent-on, #ffffff)' };
export const MODAL_MINI_BTN_STYLE: React.CSSProperties = { padding: '2px 7px', borderRadius: 5, fontSize: 11, fontWeight: 500, cursor: 'pointer', whiteSpace: 'nowrap', border: '1px solid var(--wn-border-strong, #dde4ec)', background: 'var(--wn-bg-surface, #ffffff)', color: 'var(--wn-text-secondary, #526072)' };
export const MODAL_CARD_STYLE: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 8, padding: 10, borderRadius: 9, border: '1px solid var(--wn-border-hairline, #eaf0f5)', background: 'var(--wn-bg-rail, #f4f6f9)' };
const ROW_SURFACE_STYLE: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 6, padding: '6px 8px', borderRadius: 7, background: 'var(--wn-bg-surface, #ffffff)', border: '1px solid var(--wn-border-hairline, #eaf0f5)' };

const ORIGIN_LABELS: Readonly<Record<string, string>> = Object.freeze({ personal: '自建', 'team-package': '团队包', 'system-package': '系统包', 'local-discovery': '本机' });
const HEALTH_LABELS: Readonly<Record<string, string>> = Object.freeze({ fresh: '正常', expired: '已过期', 'schema-drift': '结构漂移', error: '连接异常', offline: '离线' });
const GITOPS_SOURCE_OPTIONS: readonly CustomSelectOption<GitOpsSourceKind>[] = Object.freeze([
  { value: 'http-json', label: '团队配置链接' }, { value: 'local-file', label: '本地配置文件' },
  { value: 'git', label: 'Git 仓库' }, { value: 'deploy-token', label: '只读访问令牌' }
]);
const GITOPS_ACTION_LABELS: Readonly<Record<UnifiedGitOpsAction, string>> = Object.freeze({ subscribe: '订阅', 'check-update': '检查更新', update: '应用更新', rollback: '安全回退' });

export function normalizeInitialTab(raw?: LoginModalTab, hasPrefill = false): DataSourceTabId {
  if (raw === 'connected' || raw === 'add' || raw === 'team') return raw;
  if (raw === 'maintainer') return 'team';
  if (raw === 'everyday') return hasPrefill ? 'add' : 'connected';
  return 'connected';
}
export function parseHost(rawUrl: string): string {
  const s = rawUrl.trim();
  if (!s) return '';
  try { return (s.includes('://') ? new URL(s) : new URL(`https://${s}`)).host.toLowerCase(); }
  catch { return s.replace(/^https?:\/\//i, '').split('/')[0] ?? ''; }
}
export function inferPlatform(kindOrId: string): PlatformHint {
  const k = kindOrId.toLowerCase();
  if (k === 'external-command' || k.startsWith('cmd:')) return 'external-command';
  if (k.includes('gitlab')) return 'gitlab';
  if (k.includes('github')) return 'github';
  if (k.includes('jenkins')) return 'jenkins';
  if (k.includes('ical') || k.includes('ics') || k.includes('calendar')) return 'ical';
  return 'portal';
}
export function formatActiveSubscription(raw: Readonly<Record<string, unknown>> | null): string {
  if (!raw || raw.ok === false) return '尚未订阅团队配置';
  const subs = raw.subscriptions as { active?: { sourceKind?: string; urlOrPath?: string; pinnedRef?: string; ref?: string } | null } | undefined;
  const active = subs?.active ?? (raw.active as { sourceKind?: string; urlOrPath?: string; pinnedRef?: string; ref?: string } | null | undefined);
  const refTag = active?.pinnedRef ?? active?.ref;
  return active?.urlOrPath ? `当前订阅：${active.sourceKind ?? 'config'} · ${active.urlOrPath}${refTag ? ` (${refTag})` : ''}` : '尚未订阅团队配置';
}
function healthVisual(health: string, requiresApproval?: boolean): { dot: string; bg: string; fg: string; label: string } {
  if (requiresApproval) return { dot: 'var(--wn-pain-warning, #a14807)', bg: 'var(--wn-pain-warning-bg, #fef3e2)', fg: 'var(--wn-pain-warning, #a14807)', label: '待本机批准' };
  if (health === 'fresh') return { dot: 'var(--wn-accent, #0b7a6b)', bg: 'var(--wn-accent-soft, #e7f5f2)', fg: 'var(--wn-accent, #0b7a6b)', label: '正常' };
  if (health === 'error') return { dot: 'var(--wn-pain-danger, #c0392b)', bg: 'var(--wn-pain-danger-bg, #fdeceb)', fg: 'var(--wn-pain-danger, #c0392b)', label: '连接异常' };
  if (health === 'offline') return { dot: 'var(--wn-text-muted, #94a3b8)', bg: 'var(--wn-bg-subtle, #edf1f5)', fg: 'var(--wn-text-secondary, #526072)', label: '离线' };
  return { dot: 'var(--wn-pain-warning, #a14807)', bg: 'var(--wn-pain-warning-bg, #fef3e2)', fg: 'var(--wn-pain-warning, #a14807)', label: HEALTH_LABELS[health] ?? health };
}

export type UnifiedInventoryRow = Readonly<{
  rowKey: string; key?: string; sourceId?: string; label: string; host: string;
  platform: string; authMode?: string; url: string; health: string;
  origin: 'personal' | 'team-package' | 'system-package' | 'local-discovery';
  requiresLocalApproval?: boolean;
}>;

export type ConnectedAndLocalTabProps = Readonly<{
  rows: readonly UnifiedInventoryRow[]; discovery?: ColdStartDiscoveryState | null;
  registeredSources: readonly RegisteredSourceAsset[]; localSources: Readonly<{ dirs: readonly string[]; icsFiles: readonly string[] }>;
  syncingNow: boolean; onSyncNow?: () => Promise<void>;
  onOpenAddTab: () => void; onOpenReAuth: (row: UnifiedInventoryRow) => void;
  onOpenTeamTab: () => void; onTriggerAiScan: () => void;
  onDisconnect: (row: UnifiedInventoryRow) => Promise<void>; onApproveSource: (row: UnifiedInventoryRow) => Promise<void>;
  onLocalAction: (payload: Record<string, unknown>) => Promise<Readonly<{ ok: boolean; reason?: string }>>;
}>;

export function ConnectedAndLocalTab({
  rows, discovery, registeredSources, localSources, syncingNow,
  onSyncNow, onOpenAddTab, onOpenReAuth, onOpenTeamTab, onTriggerAiScan, onDisconnect, onApproveSource, onLocalAction
}: ConnectedAndLocalTabProps): React.JSX.Element {
  const [localKind, setLocalKind] = useState<'dir' | 'ics'>('dir');
  const [localPath, setLocalPath] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [localFeedback, setLocalFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const enabledCliSet = useMemo(() => {
    const s = new Set<string>();
    for (const r of registeredSources) if (r.kind === 'cli-gh' || r.kind === 'cli-glab') s.add(r.kind);
    for (const r of rows) if (r.platform === 'cli-gh' || r.platform === 'cli-glab') s.add(r.platform);
    return s;
  }, [registeredSources, rows]);

  const authCliTools = useMemo(() => {
    const list: Array<{ tool: 'gh' | 'glab'; label: string; enabled: boolean }> = [];
    const seen = new Set<string>();
    for (const t of discovery?.signedInTools ?? []) {
      if (t.authenticated && (t.tool === 'gh' || t.tool === 'glab')) {
        seen.add(t.tool);
        list.push({ tool: t.tool, label: t.label || `${t.tool} CLI`, enabled: enabledCliSet.has(`cli-${t.tool}`) });
      }
    }
    for (const tool of ['gh', 'glab'] as const) {
      if (!seen.has(tool) && enabledCliSet.has(`cli-${tool}`)) {
        list.push({ tool, label: `${tool} CLI`, enabled: true });
      }
    }
    return list;
  }, [discovery?.signedInTools, enabledCliSet]);

  const localEntries = useMemo(() => {
    const cDirs = new Set(localSources.dirs), cIcs = new Set(localSources.icsFiles);
    const dirs = Array.from(new Set([...(discovery?.workspaceDirs ?? []), ...localSources.dirs])).map((path) => ({ kind: 'dir' as const, path, isCustom: cDirs.has(path) }));
    const ics = Array.from(new Set([...(discovery?.discoveredIcsFiles ?? []), ...localSources.icsFiles])).map((path) => ({ kind: 'ics' as const, path, isCustom: cIcs.has(path) }));
    return [...dirs, ...ics];
  }, [discovery?.workspaceDirs, discovery?.discoveredIcsFiles, localSources]);

  const discoveredRepos = discovery?.discoveredRepos ?? [];

  const runCliToggle = async (tool: 'gh' | 'glab', enabled: boolean) => {
    setBusyKey(`cli-${tool}`); setLocalFeedback(null);
    try {
      const res = await onLocalAction({ action: enabled ? 'disable-cli' : 'enable-cli', tool });
      setLocalFeedback({ ok: res.ok, text: res.ok ? (enabled ? `已停用本机 ${tool}` : `已启用本机 ${tool} 只读同步`) : `操作失败：${res.reason ?? '请检查本机 CLI 状态'}` });
    } finally { setBusyKey(null); }
  };
  const runAddLocal = async () => {
    const p = localPath.trim();
    if (!p) { setLocalFeedback({ ok: false, text: '请输入本地目录或 .ics 文件路径' }); return; }
    setBusyKey('local-add'); setLocalFeedback(null);
    try {
      const res = await onLocalAction({ action: 'add', kind: localKind, path: p });
      if (res.ok) { setLocalPath(''); setLocalFeedback({ ok: true, text: `已添加${localKind === 'dir' ? '本地目录' : '日历文件'}：${p}` }); }
      else setLocalFeedback({ ok: false, text: `添加失败：${res.reason ?? '路径无效'}` });
    } finally { setBusyKey(null); }
  };
  const runRemoveLocal = async (kind: 'dir' | 'ics', p: string) => {
    setBusyKey(`rm:${kind}:${p}`); setLocalFeedback(null);
    try {
      const res = await onLocalAction({ action: 'remove', kind, path: p });
      setLocalFeedback({ ok: res.ok, text: res.ok ? `已移除：${p}` : `移除失败：${res.reason ?? '未知错误'}` });
    } finally { setBusyKey(null); }
  };

  const calDays = discovery?.calendarDayCount ?? 0, calReady = discovery ? discovery.calendarReady || calDays > 0 : true;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
      <div data-testid="wn-connected-sources-strip" style={MODAL_CARD_STYLE}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 12.5, fontWeight: 650 }}>已接入数据源（{rows.length}）</strong>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {onSyncNow && (
              <button type="button" data-testid="wn-sync-now-btn" disabled={syncingNow} onClick={() => void onSyncNow()} style={{ ...MODAL_MINI_BTN_STYLE, height: 26, padding: '0 9px', color: 'var(--wn-accent, #0b7a6b)', borderColor: 'var(--wn-accent-line, #a7d9cf)', background: 'var(--wn-accent-soft, #e7f5f2)' }}>
                {syncingNow ? '同步中…' : '立即同步'}
              </button>
            )}
            <button type="button" data-testid="wn-btn-add-source" onClick={onOpenAddTab} style={{ ...MODAL_PRIMARY_BTN_STYLE, height: 26, padding: '0 10px', fontSize: 11.5 }}>+ 接入数据源</button>
          </div>
        </div>
        {rows.length === 0 ? (
          <div style={{ fontSize: 12, color: 'var(--wn-text-secondary, #526072)', padding: '6px 2px' }}>暂未接入外部数据源，可点击右上角「+ 接入数据源」由 AI 扫描或导入声明式配置。</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {rows.map((row) => {
              const hv = healthVisual(row.health, row.requiresLocalApproval);
              const canRenew = !row.requiresLocalApproval && row.health !== 'schema-drift' && row.platform !== 'cli-gh' && row.platform !== 'cli-glab' && row.platform !== 'external-command';
              return (
                <div key={row.rowKey} style={{ ...ROW_SURFACE_STYLE, flexWrap: 'wrap' }}>
                  <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: '50%', flexShrink: 0, background: hv.dot }} />
                  <div style={{ flex: '1 1 160px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
                    <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--wn-text-primary, #111827)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.label}</span>
                    {row.host && row.host !== row.label && <span style={{ fontSize: 10.5, color: 'var(--wn-text-muted, #94a3b8)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.host}</span>}
                  </div>
                  <span style={{ fontSize: 10.5, padding: '1px 6px', borderRadius: 5, background: 'var(--wn-bg-subtle, #edf1f5)', color: 'var(--wn-text-secondary, #526072)', whiteSpace: 'nowrap' }}>{ORIGIN_LABELS[row.origin] ?? row.origin}</span>
                  <span style={{ fontSize: 10.5, fontWeight: 600, padding: '1px 7px', borderRadius: 999, background: hv.bg, color: hv.fg, whiteSpace: 'nowrap' }}>{hv.label}</span>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    {row.requiresLocalApproval ? (
                      <button type="button" data-testid={`wn-approve-source-${row.sourceId ?? row.host}`} disabled={busyKey === `approve:${row.rowKey}`} onClick={async () => { setBusyKey(`approve:${row.rowKey}`); try { await onApproveSource(row); } finally { setBusyKey(null); } }} style={{ ...MODAL_MINI_BTN_STYLE, borderColor: 'var(--wn-accent-line, #a7d9cf)', background: 'var(--wn-accent-soft, #e7f5f2)', color: 'var(--wn-accent, #0b7a6b)', fontWeight: 600 }}>本机批准</button>
                    ) : row.health === 'schema-drift' ? (
                      <button type="button" onClick={onOpenTeamTab} style={MODAL_MINI_BTN_STYLE}>排查结构</button>
                    ) : canRenew ? (
                      <button type="button" data-testid={`wn-reauth-source-${row.sourceId ?? row.host}`} onClick={() => onOpenReAuth(row)} style={MODAL_MINI_BTN_STYLE}>续登</button>
                    ) : null}
                    <button type="button" disabled={busyKey === `disc:${row.rowKey}`} onClick={async () => { setBusyKey(`disc:${row.rowKey}`); try { await onDisconnect(row); } finally { setBusyKey(null); } }} style={{ ...MODAL_MINI_BTN_STYLE, color: 'var(--wn-pain-danger, #c0392b)' }}>断开</button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div data-testid="wn-local-discovery-section" style={MODAL_CARD_STYLE}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 12.5, fontWeight: 650 }}>本机环境</strong>
          <span data-testid="wn-calendar-readiness-pill" style={{ fontSize: 11, fontWeight: 600, padding: '1px 8px', borderRadius: 999, background: calReady ? 'var(--wn-accent-soft, #e7f5f2)' : 'var(--wn-bg-subtle, #edf1f5)', color: calReady ? 'var(--wn-accent, #0b7a6b)' : 'var(--wn-text-secondary, #526072)' }}>
            {calReady ? `法定日历就绪${calDays > 0 ? ` · ${calDays} 天` : ''}` : '日历初始化中'}
          </span>
        </div>

        {authCliTools.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            {authCliTools.map(({ tool, label, enabled }) => (
              <div key={tool} style={{ ...ROW_SURFACE_STYLE, justifyContent: 'space-between' }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--wn-text-primary, #111827)' }}>{label}</div>
                  <div style={{ fontSize: 10.5, color: 'var(--wn-accent, #0b7a6b)' }}>{enabled ? '已启用只读同步' : '本机已登录'}</div>
                </div>
                <button type="button" data-testid={`wn-cli-toggle-${tool}`} disabled={busyKey === `cli-${tool}`} onClick={() => void runCliToggle(tool, enabled)} style={enabled ? { ...MODAL_MINI_BTN_STYLE, color: 'var(--wn-pain-warning, #a14807)' } : { ...MODAL_MINI_BTN_STYLE, borderColor: 'var(--wn-accent-line, #a7d9cf)', background: 'var(--wn-accent-soft, #e7f5f2)', color: 'var(--wn-accent, #0b7a6b)', fontWeight: 600 }}>
                  {busyKey === `cli-${tool}` ? '处理中…' : (enabled ? '停用' : '一键启用')}
                </button>
              </div>
            ))}
          </div>
        )}

        {discoveredRepos.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
            {discoveredRepos.slice(0, 6).map((repo) => (
              <span key={`${repo.repoName}:${repo.branch}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 8px', borderRadius: 6, fontSize: 11, background: 'var(--wn-bg-surface, #ffffff)', border: '1px solid var(--wn-border-hairline, #eaf0f5)', color: 'var(--wn-text-body, #334155)' }}>
                <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--wn-accent, #0b7a6b)' }}>Git</span>
                <span>{repo.repoName}</span>
                <span style={{ color: 'var(--wn-text-muted, #94a3b8)', fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 10.5 }}>{repo.branch}</span>
              </span>
            ))}
          </div>
        )}

        {localEntries.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {localEntries.map(({ kind, path, isCustom }) => (
              <div key={`${kind}:${path}`} style={{ ...ROW_SURFACE_STYLE, padding: '4px 8px', fontSize: 11.5 }}>
                <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 4, flexShrink: 0, background: kind === 'ics' ? 'var(--wn-mode-debt-bg, #f3f1fb)' : 'var(--wn-bg-subtle, #edf1f5)', color: kind === 'ics' ? 'var(--wn-mode-debt, #6b5b9e)' : 'var(--wn-text-secondary, #526072)' }}>{kind === 'ics' ? '.ics' : '目录'}</span>
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 11 }}>{path}</span>
                {isCustom ? (
                  <button type="button" aria-label={`移除 ${path}`} disabled={busyKey === `rm:${kind}:${path}`} onClick={() => void runRemoveLocal(kind, path)} style={{ border: 'none', background: 'transparent', color: 'var(--wn-text-muted, #94a3b8)', cursor: 'pointer', fontSize: 13, padding: '0 3px', lineHeight: 1 }}>×</button>
                ) : <span style={{ fontSize: 10, color: 'var(--wn-text-muted, #94a3b8)', flexShrink: 0 }}>自动</span>}
              </div>
            ))}
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <div role="group" aria-label="本地路径类型" className="wn-seg" style={{ flexShrink: 0 }}>
            <button type="button" aria-pressed={localKind === 'dir'} onClick={() => setLocalKind('dir')}>本地目录</button>
            <button type="button" aria-pressed={localKind === 'ics'} onClick={() => setLocalKind('ics')}>.ics 文件</button>
          </div>
          <input type="text" data-testid="wn-local-path-input" value={localPath} onChange={(e) => setLocalPath(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void runAddLocal(); } }} placeholder={localKind === 'dir' ? '输入本地仓库或工作区目录绝对路径' : '输入本地 .ics 日历文件绝对路径'} style={{ ...MODAL_INPUT_STYLE, flex: '1 1 180px', minWidth: 0, height: 28 }} />
          <button type="button" data-testid="wn-local-path-add" disabled={busyKey === 'local-add'} onClick={() => void runAddLocal()} style={{ ...MODAL_BTN_STYLE, height: 28, padding: '0 10px' }}>{busyKey === 'local-add' ? '添加中…' : '添加'}</button>
        </div>
        {localFeedback && <div role={localFeedback.ok ? 'status' : 'alert'} style={{ fontSize: 11, padding: '4px 8px', borderRadius: 6, background: localFeedback.ok ? 'var(--wn-accent-soft, #e7f5f2)' : 'var(--wn-pain-danger-bg, #fdeceb)', color: localFeedback.ok ? 'var(--wn-accent, #0b7a6b)' : 'var(--wn-pain-danger, #c0392b)' }}>{localFeedback.text}</div>}

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', paddingTop: 4, borderTop: '1px solid var(--wn-border-hairline, #eaf0f5)', fontSize: 11.5, color: 'var(--wn-text-secondary, #526072)' }}>
          <span>本机已装的 Git、MCP 或 CLI 工具可由 AI 自动扫描识别</span>
          <button type="button" data-testid="wn-local-ai-scan-link" onClick={onTriggerAiScan} style={{ border: 'none', background: 'transparent', padding: '1px 4px', fontSize: 11.5, fontWeight: 600, color: 'var(--wn-accent, #0b7a6b)', cursor: 'pointer', whiteSpace: 'nowrap' }}>让 AI 扫描 ✦</button>
        </div>
      </div>
    </div>
  );
}

export type TeamConfigAndMigrationTabProps = Readonly<{
  driftedSources: readonly SourceWatermark[];
  gitopsKind: GitOpsSourceKind; setGitopsKind: (k: GitOpsSourceKind) => void;
  gitopsUrl: string; setGitopsUrl: (v: string) => void;
  gitopsRef: string; setGitopsRef: (v: string) => void;
  deployToken: string; setDeployToken: (v: string) => void;
  activeSubSummary: string;
  onGitOpsAction?: (action: UnifiedGitOpsAction, payload?: Record<string, unknown>) => Promise<UnifiedGitOpsResult>;
  onRefreshGitOpsStatus: () => Promise<void>;
  onExportProfile?: () => Promise<UnifiedProfileExportResult>;
  onImportProfile?: (profileJson: unknown) => Promise<Readonly<{ ok: boolean; message?: string; reason?: string }>>;
  onDryRunPortal?: (payload: { config: Record<string, unknown>; sampleJson: unknown }) => Promise<UnifiedPortalDryRunResult>;
  onLoadDiagnostics?: () => Promise<unknown>;
}>;

export function TeamConfigAndMigrationTab({
  driftedSources, gitopsKind, setGitopsKind, gitopsUrl, setGitopsUrl, gitopsRef, setGitopsRef,
  deployToken, setDeployToken, activeSubSummary, onGitOpsAction, onRefreshGitOpsStatus,
  onExportProfile, onImportProfile, onDryRunPortal, onLoadDiagnostics
}: TeamConfigAndMigrationTabProps): React.JSX.Element {
  const importFileRef = useRef<HTMLInputElement | null>(null);
  const [gitopsBusy, setGitopsBusy] = useState(false), [gitopsStatus, setGitopsStatus] = useState<string | null>(null);
  const [showAdvancedDryRun, setShowAdvancedDryRun] = useState(false);
  const [dryRunConfigText, setDryRunConfigText] = useState('{"sourceId":"portal","baseUrl":"https://portal.example.com","spaceId":"sp-default","endpoint":{"method":"GET","path":"/api/items"},"itemsPath":"data.items","fieldMap":{"id":"id","title":"title","status":"status"},"statusMap":{"DONE":"done"}}');
  const [dryRunSampleText, setDryRunSampleText] = useState('{"data":{"items":[{"id":"REQ-1","title":"示例","status":"NEW_UNKNOWN"}]}}');
  const [dryRunResult, setDryRunResult] = useState<UnifiedPortalDryRunResult | null>(null);
  const [exportedProfileJson, setExportedProfileJson] = useState<string | null>(null), [exportSummary, setExportSummary] = useState<string | null>(null);
  const [profileImportMsg, setProfileImportMsg] = useState<string | null>(null), [diagReportText, setDiagReportText] = useState<string | null>(null);

  const runGitOps = async (action: UnifiedGitOpsAction) => {
    if (!onGitOpsAction || gitopsBusy) return;
    setGitopsBusy(true); setGitopsStatus('执行中…');
    try {
      const res = await onGitOpsAction(action, { sourceKind: gitopsKind, urlOrPath: gitopsUrl.trim(), ...(gitopsKind === 'git' && gitopsRef.trim() ? { ref: gitopsRef.trim() } : {}), ...(deployToken.trim() ? { deployToken: deployToken.trim() } : {}) });
      setGitopsStatus(res.ok ? `成功：${res.summary ?? res.message ?? GITOPS_ACTION_LABELS[action]}` : `失败：${res.reason ?? res.summary ?? res.message ?? '请检查配置'}`);
      if (res.ok) await onRefreshGitOpsStatus();
    } catch (err) { setGitopsStatus(`失败：${err instanceof Error ? err.message : String(err)}`); }
    finally { setDeployToken(''); setGitopsBusy(false); }
  };
  const runExportProfile = async () => {
    if (!onExportProfile) return;
    try {
      const res = await onExportProfile();
      if (!res.ok) { setExportedProfileJson(`导出失败：${res.reason ?? '未知错误'}`); setExportSummary(null); return; }
      const prof = (res.profile && typeof res.profile === 'object' ? res.profile : {}) as Record<string, unknown>;
      const personalSources = Array.isArray(prof.personalSources) ? prof.personalSources : [];
      const extCount = personalSources.filter((s) => (s as Record<string, unknown>)?.kind === 'external-command').length;
      setExportedProfileJson(JSON.stringify(prof, null, 2));
      setExportSummary(`已导出 ${personalSources.length} 个自建/系统数据源${extCount > 0 ? `（含 ${extCount} 个外部命令，跨机导入后需本机批准）` : ''} · 零凭据、零本机路径`);
    } catch (err) { setExportedProfileJson(`导出失败：${err instanceof Error ? err.message : String(err)}`); setExportSummary(null); }
  };
  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file || !onImportProfile) return;
    try { const res = await onImportProfile(JSON.parse(await file.text())); setProfileImportMsg(res.ok ? (res.message ?? '配置导入成功') : `导入失败：${res.reason ?? res.message ?? '格式无效'}`); }
    catch (err) { setProfileImportMsg(`导入失败：${err instanceof Error ? err.message : String(err)}`); }
  };
  const runDryRun = async () => {
    if (!onDryRunPortal) return;
    try { setDryRunResult(await onDryRunPortal({ config: JSON.parse(dryRunConfigText), sampleJson: JSON.parse(dryRunSampleText) })); }
    catch (err) { setDryRunResult({ ok: false, reason: `JSON 解析失败：${err instanceof Error ? err.message : String(err)}` }); }
  };
  const handleCopyDriftDiag = async () => {
    if (!onLoadDiagnostics) return;
    try {
      const raw = await onLoadDiagnostics(), text = typeof raw === 'string' ? raw : JSON.stringify(raw, null, 2);
      setDiagReportText(text);
      try { await navigator?.clipboard?.writeText?.(text); } catch { /* ignore */ }
    } catch (err) { setDiagReportText(`读取诊断失败：${err instanceof Error ? err.message : String(err)}`); }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
      {driftedSources.length > 0 && (
        <div data-testid="wn-drift-banner" style={{ ...MODAL_CARD_STYLE, background: 'var(--wn-pain-warning-bg, #fef3e2)', borderColor: 'var(--wn-pain-warning, #a14807)', color: 'var(--wn-pain-warning, #a14807)', fontSize: 11.5 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <span>检测到 {driftedSources.length} 个源字段结构变化：{driftedSources.map((s) => s.sourceId).join('、')}</span>
            {onLoadDiagnostics && <button type="button" data-testid="wn-copy-drift-diagnostics" onClick={() => void handleCopyDriftDiag()} style={{ ...MODAL_MINI_BTN_STYLE, fontWeight: 600 }}>复制结构漂移诊断报告</button>}
          </div>
          {diagReportText && <pre style={{ margin: 0, maxHeight: 84, overflow: 'auto', padding: 6, borderRadius: 6, fontSize: 10.5, background: 'var(--wn-bg-surface, #ffffff)', color: 'var(--wn-text-primary, #111827)' }}>{diagReportText}</pre>}
        </div>
      )}

      <div style={MODAL_CARD_STYLE}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 12.5 }}>团队共享配置 · GitOps</strong>
          <span data-testid="wn-gitops-active-sub" style={{ fontSize: 11, color: 'var(--wn-text-muted, #94a3b8)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' }}>{activeSubSummary}</span>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <CustomSelect label="配置来源" testId="wn-gitops-kind" value={gitopsKind} options={GITOPS_SOURCE_OPTIONS} onChange={setGitopsKind} />
          {gitopsKind === 'git' ? <input type="text" value={gitopsRef} onChange={(e) => setGitopsRef(e.target.value)} placeholder="分支（默认 main）" style={{ ...MODAL_INPUT_STYLE, width: 140 }} /> : null}
        </div>
        <input type="text" value={gitopsUrl} onChange={(e) => setGitopsUrl(e.target.value)} placeholder={gitopsKind === 'local-file' ? '本地配置文件路径' : gitopsKind === 'http-json' ? '团队配置链接（https://...）' : '团队仓库地址'} style={MODAL_INPUT_STYLE} />
        {gitopsKind === 'deploy-token' ? <input type="password" value={deployToken} onChange={(e) => setDeployToken(e.target.value)} placeholder="只读访问令牌（提交后立即清空）" autoComplete="off" style={MODAL_INPUT_STYLE} /> : null}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {(['subscribe', 'check-update', 'update', 'rollback'] as const).map((act) => (
            <button key={act} type="button" disabled={gitopsBusy} onClick={() => void runGitOps(act)} style={{ ...MODAL_BTN_STYLE, opacity: gitopsBusy ? 0.6 : 1, cursor: gitopsBusy ? 'wait' : 'pointer' }}>{GITOPS_ACTION_LABELS[act]}</button>
          ))}
        </div>
        {gitopsStatus ? <div style={{ fontSize: 11, color: 'var(--wn-text-secondary, #526072)' }}>{gitopsStatus}</div> : null}
        <div style={{ fontSize: 11, color: 'var(--wn-text-muted, #94a3b8)', lineHeight: 1.45 }}>
          注：未来单业务系统配置包（ADR-0006）将沿用同一套独立 Git 仓库订阅与回退机制，按需挂载。
        </div>
      </div>

      <div data-testid="wn-personal-migration-card" style={MODAL_CARD_STYLE}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 12.5 }}>跨机配置迁移（无密钥）</strong>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            {onImportProfile && (
              <>
                <input ref={importFileRef} type="file" accept=".json,application/json" onChange={(e) => void handleImportFile(e)} style={{ display: 'none' }} />
                <button type="button" data-testid="wn-import-profile-btn" onClick={() => importFileRef.current?.click()} style={MODAL_BTN_STYLE}>导入配置包</button>
              </>
            )}
            <button type="button" data-testid="wn-export-profile-btn" onClick={() => void runExportProfile()} style={MODAL_BTN_STYLE}>导出配置包</button>
            {exportedProfileJson ? <CopyChip value={exportedProfileJson} label="复制 JSON" /> : null}
          </div>
        </div>
        <div style={{ fontSize: 11, color: 'var(--wn-text-secondary, #526072)', lineHeight: 1.45 }}>
          导出团队订阅指针、自建/系统只读数据源与工作台偏好，自动剥离所有凭据与本机路径。跨机导入后的外部命令源默认隔离，需在「已接入与本机」中手动点击「本机批准」后才可运行。
        </div>
        {exportSummary ? <div data-testid="wn-export-profile-summary" style={{ fontSize: 11, fontWeight: 600, color: 'var(--wn-accent, #0b7a6b)' }}>{exportSummary}</div> : null}
        {profileImportMsg ? <div data-testid="wn-import-profile-status" style={{ fontSize: 11, color: 'var(--wn-text-secondary, #526072)' }}>{profileImportMsg}</div> : null}
        {exportedProfileJson ? <pre style={{ margin: 0, maxHeight: 110, overflow: 'auto', padding: 8, borderRadius: 6, fontSize: 11, background: 'var(--wn-bg-surface, #ffffff)', border: '1px solid var(--wn-border-hairline, #eaf0f5)' }}>{exportedProfileJson}</pre> : null}
      </div>

      <div style={MODAL_CARD_STYLE}>
        <button type="button" data-testid="wn-toggle-advanced-dryrun" aria-expanded={showAdvancedDryRun} onClick={() => setShowAdvancedDryRun((v) => !v)} style={{ border: 'none', background: 'transparent', padding: 0, textAlign: 'left', fontSize: 12, fontWeight: 600, color: 'var(--wn-text-secondary, #526072)', cursor: 'pointer' }}>
          {showAdvancedDryRun ? '收起字段映射预检 ▾' : '高级：自定义平台字段映射预检 ▸'}
        </button>
        {showAdvancedDryRun ? (
          <>
            <textarea rows={2} value={dryRunConfigText} onChange={(e) => setDryRunConfigText(e.target.value)} aria-label="平台字段配置 JSON" style={{ ...MODAL_INPUT_STYLE, height: 'auto', padding: 6, fontFamily: 'monospace' }} />
            <textarea rows={2} value={dryRunSampleText} onChange={(e) => setDryRunSampleText(e.target.value)} aria-label="平台数据样本 JSON" style={{ ...MODAL_INPUT_STYLE, height: 'auto', padding: 6, fontFamily: 'monospace' }} />
            <div><button type="button" data-testid="wn-portal-dryrun-btn" onClick={() => void runDryRun()} style={{ ...MODAL_BTN_STYLE, borderColor: 'var(--wn-accent-line, #a7d9cf)', background: 'var(--wn-accent-soft, #e7f5f2)', color: 'var(--wn-accent, #0b7a6b)' }}>预检字段映射</button></div>
            {dryRunResult ? (
              <div data-testid="wn-dryrun-result" style={{ fontSize: 11, color: 'var(--wn-text-secondary, #526072)', display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div>状态：{dryRunResult.ok ? '通过' : (dryRunResult.driftKind === 'schema-drift' ? '字段结构已变更' : '预检未通过')} · 条目 {dryRunResult.itemCount ?? 0}</div>
                {(dryRunResult.reason ?? dryRunResult.message) ? <div>说明：{dryRunResult.reason ?? dryRunResult.message}</div> : null}
                {dryRunResult.unmappedStatuses?.length ? <div data-testid="wn-dryrun-unmapped" style={{ color: 'var(--wn-pain-warning, #a14807)', fontWeight: 600 }}>发现未识别的状态值：{dryRunResult.unmappedStatuses.join(', ')}</div> : null}
                {dryRunResult.driftReport ? (
                  <div data-testid="wn-dryrun-drift-report" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}><span>漂移诊断报告</span><CopyChip value={dryRunResult.driftReport} label="复制漂移报告" /></div>
                    <pre style={{ margin: 0, maxHeight: 90, overflow: 'auto', padding: 6, borderRadius: 6, fontSize: 10.5, background: 'var(--wn-bg-surface, #ffffff)' }}>{dryRunResult.driftReport}</pre>
                  </div>
                ) : null}
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}
