// Unified MECE 4-state epistemic visual grammar (ADR 0007 §3.1, WCAG 1.4.1).
// Double-encoded with Shape + Border Style + Human Chinese Copy + Color across
// Light & Dark DSH themes. Precedence: blind > drifted > unknown > clean.
// Anti-masking: when BOTH drifted and stale, primary badge stays `▲ 存在偏差`
// with a muted secondary footnote (`· 缓存于 HH:MM，待刷新`).

import type { EpistemicState, NextGenDataQuality, SpaceEpistemicSummary } from '@worknerve/contracts/nextgen';
import type { AtlasH } from '../../atlas/icons.ts';
import { tr } from '../i18n/locale.ts';

export type EpistemicSurface = 'overview' | 'header' | 'popover' | 'inspector' | 'drawer';

export type EpistemicAssessment = Readonly<{
  state: EpistemicState;
  label: string;
  detail?: string;
  subReason?: string;
  alsoStale: boolean;
  transportOutage: boolean;
  watermarkMs: number | null;
  watermarkTime?: string;
  ttlMs?: number;
  hasExplicitQuality: boolean;
}>;

export function formatEpistemicTime(value?: number | string | null): string | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const ms = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(ms)) return undefined;
  const d = new Date(ms);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function inferDriftedSubReason(reason?: string): string | undefined {
  const raw = (reason ?? '').trim();
  if (!raw) return undefined;
  if (/contract|schema|契约|违例/i.test(raw)) return tr('契约违例', 'Contract violation');
  if (/verif|valid|holdout|test|验证|未通过/i.test(raw)) return tr('验证未通过', 'Verification failed');
  if (/depend|conflict|drift|依赖|冲突|漂移/i.test(raw)) return tr('依赖冲突待核', 'Dependency conflict');
  return undefined;
}

function latestStaleTimestampMs(dq?: NextGenDataQuality | null): number | null {
  let latest: number | null = null;
  for (const s of dq?.staleSources ?? []) {
    if (!s.lastObservedAt) continue;
    const parsed = Date.parse(s.lastObservedAt);
    if (Number.isFinite(parsed) && (latest === null || parsed > latest)) latest = parsed;
  }
  return latest;
}

export function deriveEpistemicAssessment(
  dq?: NextGenDataQuality | null,
  opts?: {
    offlineCached?: boolean;
    transportOutage?: boolean;
    revoked?: boolean;
    spaceId?: string;
    itemStale?: boolean;
    itemDriftedReason?: string;
    overrideState?: EpistemicState;
  }
): EpistemicAssessment {
  const space: SpaceEpistemicSummary | undefined = opts?.spaceId
    ? dq?.perSpaceStates?.find(s => s.spaceId === opts.spaceId)
    : undefined;
  const explicit = opts?.overrideState ?? space?.epistemicState ?? dq?.epistemicState;
  const hasQuarantined = (dq?.quarantinedGroups?.length ?? 0) > 0 || Boolean(opts?.itemDriftedReason);
  const hasStale = (dq?.staleSources?.length ?? 0) > 0 || Boolean(opts?.itemStale);
  const transportOutage = Boolean(opts?.offlineCached || opts?.transportOutage);
  const watermarkMs = space?.watermarkMs ?? dq?.watermarkMs ?? latestStaleTimestampMs(dq);
  const watermarkTime = formatEpistemicTime(watermarkMs);
  const ttlMs = space?.ttlMs ?? dq?.ttlMs;
  const hasExplicitQuality = Boolean(dq || opts?.overrideState || opts?.itemStale || opts?.itemDriftedReason || transportOutage);

  let state: EpistemicState = 'clean';
  if (opts?.revoked || explicit === 'blind') {
    state = 'blind';
  } else if (explicit === 'drifted' || hasQuarantined) {
    // Anti-masking: drifted always takes precedence over unknown/stale.
    state = 'drifted';
  } else if (explicit === 'unknown' || hasStale || transportOutage) {
    state = 'unknown';
  } else {
    state = 'clean';
  }

  const watermarkExpired = ttlMs === 0
    || (typeof ttlMs === 'number' && ttlMs > 0 && (watermarkMs === null || Date.now() - watermarkMs > ttlMs));
  const alsoStale = state === 'drifted' && (hasStale || transportOutage || watermarkExpired);
  const rawDriftReason = opts?.itemDriftedReason ?? space?.reason ?? dq?.quarantinedGroups?.[0]?.reason;
  const subReason = state === 'drifted' ? inferDriftedSubReason(rawDriftReason) : undefined;

  if (state === 'blind') {
    const label = opts?.revoked || /revok|撤回|权限/i.test(space?.reason ?? '')
      ? tr('权限已撤回', 'Access revoked')
      : tr('未纳入观察', 'Not observed');
    return { state, label, alsoStale: false, transportOutage: false, watermarkMs, watermarkTime, ttlMs, hasExplicitQuality };
  }

  if (state === 'drifted') {
    const label = tr('存在偏差', 'Drifted');
    const detail = alsoStale
      ? (watermarkTime
          ? tr(`缓存于 ${watermarkTime}，待刷新`, `Cached ${watermarkTime}, needs refresh`)
          : tr('缓存待刷新', 'Cache needs refresh'))
      : subReason;
    return { state, label, detail, subReason, alsoStale, transportOutage, watermarkMs, watermarkTime, ttlMs, hasExplicitQuality };
  }

  if (state === 'unknown') {
    if (transportOutage) {
      const label = tr('待刷新核验', 'Needs refresh');
      const detail = watermarkTime
        ? tr(`连接中断 · 沿用 ${watermarkTime} 缓存`, `Offline · using ${watermarkTime} cache`)
        : tr('连接中断 · 沿用缓存视图，正在重连…', 'Offline · cached view, reconnecting…');
      return { state, label, detail, alsoStale: false, transportOutage: true, watermarkMs, watermarkTime, ttlMs, hasExplicitQuality };
    }
    const label = tr('待刷新核验', 'Needs refresh');
    const isRealtime = ttlMs === 0 || /ttl\s*=\s*0|实时核验|realtime/i.test(space?.reason ?? dq?.staleSources?.[0]?.reason ?? '');
    const detail = isRealtime
      ? tr('需实时核验', 'Live verification required')
      : watermarkTime
        ? tr(`缓存已过期 · 上次 ${watermarkTime}`, `Cache expired · last ${watermarkTime}`)
        : tr('尚未同步', 'Not synced yet');
    return { state, label, detail, alsoStale: false, transportOutage: false, watermarkMs, watermarkTime, ttlMs, hasExplicitQuality };
  }

  const label = watermarkTime
    ? tr(`已核验 · ${watermarkTime}`, `Verified · ${watermarkTime}`)
    : tr('已核验', 'Verified');
  return { state: 'clean', label, alsoStale: false, transportOutage: false, watermarkMs, watermarkTime, ttlMs, hasExplicitQuality };
}

export function renderEpistemicGlyph(h: AtlasH, state: EpistemicState, size = 13) {
  const base = {
    width: size,
    height: size,
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.6,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': 'true',
    focusable: 'false',
    className: 'wn-epistemic-glyph'
  };
  if (state === 'drifted') {
    // Solid filled triangle ▲ (WCAG 1.4.1 shape + fill double encoding)
    return h('svg', base,
      h('polygon', { points: '8,2 14.5,13.5 1.5,13.5', fill: 'currentColor', stroke: 'none' })
    );
  }
  if (state === 'unknown') {
    // Dashed open ring + clock/question cue
    return h('svg', base,
      h('circle', { cx: 8, cy: 8, r: 5.8, strokeDasharray: '3 2.3' }),
      h('path', { d: 'M8 5.2v3.1l2 1.2', strokeWidth: 1.45 })
    );
  }
  if (state === 'blind') {
    // Dashed hollow circle with eye-off diagonal slash
    return h('svg', base,
      h('circle', { cx: 8, cy: 8, r: 5.8, strokeDasharray: '2.6 2.4' }),
      h('line', { x1: 3.5, y1: 12.5, x2: 12.5, y2: 3.5, strokeWidth: 1.45 })
    );
  }
  return h('svg', base,
    h('polyline', { points: '3.4 8.4 6.5 11.4 12.6 4.8', strokeWidth: 1.75 })
  );
}

export function renderEpistemicBadge(
  h: AtlasH,
  assessment: EpistemicAssessment,
  opts?: {
    surface?: EpistemicSurface;
    compact?: boolean;
    className?: string;
    showCleanWhenExplicit?: boolean;
  }
) {
  const surface = opts?.surface ?? 'overview';
  if (assessment.state === 'clean') {
    // Omit calm Clean badge on overview/header so Drifted & Unknown pop pre-attentively.
    if (surface === 'overview' || surface === 'header') return null;
    if (opts?.showCleanWhenExplicit && !assessment.hasExplicitQuality) return null;
  }
  const primaryText = assessment.state === 'drifted' && assessment.subReason && !assessment.alsoStale && !opts?.compact
    ? `${assessment.label} · ${assessment.subReason}`
    : assessment.label;
  const footnote = !opts?.compact
    ? (assessment.alsoStale
        ? assessment.detail
        : assessment.state === 'unknown'
          ? assessment.detail
          : undefined)
    : (assessment.alsoStale ? assessment.detail : undefined);
  const ariaLabel = footnote ? `${primaryText} · ${footnote}` : primaryText;
  const cls = ['wn-epistemic-badge', opts?.compact ? 'is-compact' : '', opts?.className ?? '']
    .filter(Boolean)
    .join(' ');
  return h('span', {
    className: cls,
    'data-epistemic': assessment.state,
    'data-epistemic-stale': assessment.alsoStale ? 'true' : undefined,
    'data-epistemic-offline': assessment.transportOutage ? 'true' : undefined,
    role: 'status',
    'aria-label': ariaLabel
  },
    renderEpistemicGlyph(h, assessment.state, opts?.compact ? 11 : 13),
    h('span', { className: 'wn-epistemic-label' }, primaryText),
    footnote && h('span', { className: 'wn-epistemic-sub' }, ` · ${footnote}`)
  );
}
