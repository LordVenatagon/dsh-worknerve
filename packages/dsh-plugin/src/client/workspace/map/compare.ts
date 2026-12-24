import { msg, term } from '../i18n/locale.ts';
import {
  activityState, changeLabel, dateOf, day, keyOf, kinds, md, phaseState, taskName, type Kind, type Target, type View
} from '../domain/data.ts';
import { clamp, projection, unit } from '../domain/geometry.ts';
import { icon, type UI } from '../shell/ui.ts';

// Objects from different requirements and levels can be placed side by side on
// the same calendar coordinates. This is only an observation overlay: facts,
// ownership, permissions and business relations stay with their own sources.
export const compareKinds: readonly Kind[] = ['requirement', 'phase', 'task', 'change', 'document', 'evidence', 'activity', 'event'];
export function canCompare(kind: Kind) { return compareKinds.includes(kind); }

export type CompareTone = 'fail' | 'blocked' | 'done' | 'active' | 'change' | 'waiting';
export type CompareFact = {
  key: string; target: Target; kind: Kind; title: string; detail: string;
  req?: string; origin: string; hue: number; at: number | null; tone: CompareTone;
};

export function compareFact(v: View, raw: Target): CompareFact | null {
  const place = v.places.get(keyOf(raw));
  const id = raw.id, kind = raw.kind;
  if (!place || !canCompare(kind)) return null;
  let req = raw.req ?? place.req;
  let title = place.title, detail = '', at: number | null = null, tone: CompareTone = 'waiting';
  let origin = req ?? msg('未归属需求');
  const observed = (iso?: string) => iso ? v.atDay(iso) ?? null : null;
  const shortMoment = (iso?: string) => iso ? v.time(iso).slice(5, 16) : '';
  const taskTone = (outcome: string): CompareTone => outcome === '未通过' ? 'fail'
    : outcome === '受阻' || outcome === '结果不一致' ? 'blocked' : outcome === '通过' || outcome === '已完成' ? 'done'
    : outcome === '进行中' ? 'active' : 'waiting';
  if (kind === 'task') {
    const t = v.tasks.get(id), p = t && v.phases.get(t.phaseId);
    if (!t || !p) return null;
    const outcome = v.result(t), date = t.actualDate ?? t.plannedDate;
    req = t.requirementId ?? req;
    title = taskName(t, p);
    const when = t.actualDate ? msg('实际 ') + md(t.actualDate) : t.plannedDate ? msg('计划 ') + md(t.plannedDate) : msg('日期未知');
    detail = term(outcome) + ' · ' + when;
    tone = taskTone(outcome);
    at = date ? day(date) : null;
    origin = req + ' · ' + p.title;
  } else if (kind === 'phase') {
    const p = v.phases.get(id);
    if (!p) return null;
    const date = dateOf(p);
    req = p.requirementId ?? req;
    title = p.title;
    const when = p.actualDate ? msg('实际 ') + md(p.actualDate) : p.plannedDate ? msg('计划 ') + md(p.plannedDate) : msg('日期未知');
    detail = term(phaseState[p.state]) + ' · ' + when;
    tone = p.state === 'done' ? 'done' : p.state === 'current' ? 'active' : 'waiting';
    at = date ? day(date) : null;
    origin = req + msg(' · 阶段');
  } else if (kind === 'requirement') {
    const r = v.req.get(id);
    if (!r) return null;
    req = r.id;
    title = r.title;
    detail = (r.lifecycle === 'completed' ? msg('已完成') : msg('进行中')) + msg(' · 交付 ') + md(r.currentPlan);
    tone = r.lifecycle === 'completed' ? 'done' : r.currentPlan < v.today ? 'fail' : 'active';
    at = day(r.currentPlan);
    origin = r.id + msg(' · 需求');
  } else if (kind === 'change') {
    const owner = req ?? id.split('/change/')[0];
    const row = v.byId.get(owner);
    const i = Number(id.split('/').pop());
    const c = row?.r.changes[i];
    if (!row || !c) return null;
    req = owner;
    title = md(c.prior) + ' → ' + md(c.next);
    detail = changeLabel(c.prior, c.next) + ' · ' + (c.occurredAt ? shortMoment(c.occurredAt) : msg('时间未知'));
    tone = 'change';
    at = observed(c.occurredAt);
    origin = owner + msg(' · 改期');
  } else if (kind === 'document') {
    const d = v.documents.get(id);
    if (!d) return null;
    title = d.title;
    detail = d.version + ' · ' + (d.updatedAt ? shortMoment(d.updatedAt) : msg('更新时间未知')) + (d.text ? '' : msg(' · 无正文'));
    tone = d.text ? 'done' : 'waiting';
    at = observed(d.updatedAt);
    origin = (req ?? msg('未归属')) + msg(' · 交付物');
  } else if (kind === 'evidence') {
    const e = v.evidence.get(id);
    if (!e) return null;
    req = e.requirementId ?? req;
    title = e.label;
    detail = (e.source ?? msg('来源未知')) + ' · ' + (e.observedAt ? shortMoment(e.observedAt) : msg('观察时间未知'));
    tone = e.source ? 'done' : 'waiting';
    at = observed(e.observedAt);
    origin = (req ?? msg('未归属')) + msg(' · 证据');
  } else if (kind === 'activity') {
    const a = v.activity.get(id);
    if (!a) return null;
    req = a.requirementId ?? req;
    title = a.agentName + ' · ' + a.activity;
    detail = msg('Agent 活动 · 执行') + term(activityState[a.status]) + msg('（仅供参考） · ') + (a.at ? shortMoment(a.at) : msg('时间未知'));
    tone = a.status === 'failed' ? 'fail' : a.status === 'active' ? 'active' : a.status === 'completed' ? 'done' : 'waiting';
    at = observed(a.at);
    origin = (req ?? msg('未归属')) + msg(' · Agent 活动');
  } else if (kind === 'event') {
    const e = v.events.get(id);
    if (!e) return null;
    req = e.requirementId ?? req;
    title = e.label;
    const scope = [e.environment, e.version].filter(Boolean).join(' · ');
    detail = (e.source ?? msg('来源未知')) + ' · ' + (e.at ? shortMoment(e.at) : msg('时间未知')) + (scope ? ' · ' + scope : '');
    tone = e.type.includes('failed') ? 'fail' : e.type.includes('passed') ? 'done' : 'waiting';
    at = observed(e.at);
    origin = (req ?? msg('未归属')) + msg(' · 事件');
  } else return null;
  const hue = req ? v.byId.get(req)?.hue ?? 5 : 5;
  return { key: keyOf(raw), target: { kind, id, req }, kind, title, detail, req, origin, hue, at, tone };
}

export function compareBar(ui: UI, overviewOpen: boolean, inspectorOpen: boolean) {
  const { h, v, nav } = ui;
  if (!ui.compare.length) return null;
  const width = nav.d.width;
  // On narrow screens the inspector covers the map; keep the bar out of its
  // way until the reader closes it. Button state still confirms each toggle.
  if (inspectorOpen && width <= 760) return null;
  const rows = ui.compare.map(t => compareFact(v, t)).filter((f): f is CompareFact => !!f);
  if (!rows.length) return null;
  const compact = width < 520;
  const left = compact ? 8 : 12;
  const right = inspectorOpen ? 422 : compact ? 56 : 76;
  // Compact screens have a horizontal zoom toolbar at the lower right; keep
  // the observation band above it so chips are neither covered nor squeezed.
  const bottom = overviewOpen ? 138 : compact ? 64 : 14;
  const { x } = projection(nav.lens, nav.d);
  // Reserve a gutter for each row's remove button so neither the date dot nor
  // the chip can hide it, and the time coordinate stays exact in between.
  const track = Math.max(120, width - left - right - 34);
  return h('section', { className: 'wn-compare' + (compact ? ' compact' : ''), 'data-native': '', 'data-compare-bar': '',
    role: 'region', 'aria-label': msg('共同观察'),
    'data-tip': msg('Home 或“回到我的工作”只调整观察视角，不会清空这里的临时观察；要结束请点“清空”或各行的 ×。'),
    style: { left, right, bottom } },
    h('header', { className: 'wn-compare-head' },
      icon(h, 'layers', 16), h('b', null, msg('共同观察')),
      h('span', null, rows.length + msg(' 项 · 共享时间坐标，保留原归属与返回位置')),
      h('button', { type: 'button', className: 'wn-compare-clear', 'aria-label': msg('清空共同观察'),
        onClick: ui.clearCompare }, icon(h, 'close', 13), msg('清空'))),
    h('div', { className: 'wn-compare-rows' }, rows.map(f => {
      const exact = f.at == null ? null : x(f.at * unit) - left;
      const outside = exact == null ? 'unknown' : exact < 6 ? 'left' : exact > track - 6 ? 'right' : '';
      const anchor = outside === 'unknown' ? 9 : exact == null ? 9 : clamp(exact, 7, track - 7);
      // Choose the side with more room and cap the chip there. The date dot
      // stays on the exact shared-time coordinate while the label always fits
      // inside the band, including at 390px.
      const rowWidth = track + 34;
      const leftSpace = anchor - 14, rightSpace = rowWidth - anchor - 46;
      const flip = leftSpace > rightSpace;
      const space = Math.max(96, Math.min(compact ? rowWidth * .72 : 560, flip ? leftSpace : rightSpace));
      const direction = outside === 'left' ? '← ' : outside === 'right' ? '→ ' : '';
      const hint = outside === 'unknown' ? msg('没有可用的日期；保留原归属与正文，不虚构排期。')
        : outside ? msg('该对象的日期在当前时间视野之外；可调整时间范围后对齐查看。') : '';
      const text = (direction || '') + f.title;
      // On narrow screens an activity title can consume the whole chip while
      // its status qualifier is what matters most. Keep the full title in the
      // accessible label and lead the visible chip with the advisory status.
      const compactActivity = compact && f.kind === 'activity';
      const compactEvent = compact && f.kind === 'event';
      const chipTitle = compactActivity ? msg('Agent 分析') : text;
      const chipDetail = compactActivity ? f.detail.replace(msg('Agent 活动 · '), '').split(' · ')[0]
        : compactEvent ? (f.detail.split(' · ')[1] ?? f.detail) : f.detail;
      return h('div', { key: f.key, className: 'wn-compare-row tone-' + f.tone, 'data-compare': f.key,
        'data-compare-req': f.req ?? '', 'data-compare-origin': f.origin, 'data-compare-off': outside,
        'data-compare-at': f.at == null ? '' : f.at.toFixed(4), 'data-ink': f.hue,
        'data-tip': hint || undefined },
        h('i', { className: 'wn-compare-dot', style: { left: anchor } }),
        h('button', { type: 'button', className: 'wn-compare-chip', 'data-compare-open': f.key,
          'aria-label': msg('查看原对象：') + term(kinds[f.kind]) + '，' + f.title + '，' + f.origin + '，' + f.detail,
          style: { left: anchor, transform: flip ? 'translateX(calc(-100% - 12px))' : 'translateX(12px)', maxWidth: space },
          onClick: () => ui.open(f.target) },
          icon(h, f.kind, 15), !compact && f.req && f.kind !== 'requirement' && h('em', { className: 'wn-compare-req' }, f.req),
          h('strong', null, chipTitle), h('small', null, chipDetail)),
        h('button', { type: 'button', className: 'wn-compare-x', 'data-compare-remove': f.key,
          'aria-label': msg('移出共同观察：') + f.title, 'data-tip': msg('移出共同观察'), onClick: () => ui.toggleCompare(f.target) },
          icon(h, 'close', 13)));
    })));
}

export const compareStyles = `
.wn .wn-compare { position: absolute; z-index: 7; display: flex; flex-direction: column; cursor: default;
  background: color-mix(in srgb, var(--paper) 91%, transparent); backdrop-filter: blur(12px) saturate(1.08);
  border: 1px solid var(--line); border-radius: 13px; box-shadow: 0 8px 30px #153e5018, 0 1px 4px #183b5014; overflow: hidden }
.wn .wn-compare-head { display: flex; align-items: center; gap: 7px; padding: 6px 10px 6px 12px; border-bottom: 1px solid var(--fine);
  color: var(--muted); font-size: 12px; white-space: nowrap; flex-shrink: 0 }
.wn .wn-compare-head b { color: var(--text); font-size: 13px; font-weight: 640 }
.wn .wn-compare-head > svg { color: var(--accent) }
.wn .wn-compare-head span { overflow: hidden; text-overflow: ellipsis }
.wn .wn-compare-clear { margin-left: auto; font-size: 12px; padding: 3px 6px; color: var(--muted); gap: 3px }
.wn .wn-compare-clear:hover { color: var(--danger); background: var(--red-bg) }
.wn .wn-compare-rows { overflow: auto; scrollbar-width: thin; padding: 4px 0; max-height: 176px }
.wn .wn-compare-row { position: relative; height: 34px; flex-shrink: 0; --compare: var(--route) }
.wn .wn-compare-row[data-ink="5"], .wn .wn-compare-row:not([data-ink]) { --compare: var(--muted) }
.wn .wn-compare-row.tone-fail { --compare: var(--danger) }
.wn .wn-compare-row.tone-blocked { --compare: var(--warning) }
.wn .wn-compare-row.tone-change { --compare: var(--warning) }
.wn .wn-compare-row.tone-waiting { --compare: var(--muted) }
.wn .wn-compare-row::before { content: ''; position: absolute; left: 13px; right: 38px; top: 50%; height: 1px; background: var(--fine); pointer-events: none }
.wn .wn-compare-dot { position: absolute; top: 50%; width: 8px; height: 8px; margin: -4px 0 0 -4px; border-radius: 2px;
  transform: rotate(45deg); background: var(--compare); border: 1.5px solid var(--compare);
  box-shadow: 0 0 0 2px var(--paper); pointer-events: none }
.wn .wn-compare-row[data-compare-off="unknown"] .wn-compare-dot { background: color-mix(in srgb, var(--compare) 14%, var(--paper)) }
.wn .wn-compare-chip { position: absolute; top: 50%; margin-top: -13px; height: 26px; max-width: min(560px, 64%); padding: 0 9px; gap: 6px;
  background: var(--paper); border: 1px solid var(--line); border-radius: 8px; box-shadow: 0 1px 4px #14232910;
  font-size: 12px; color: var(--body); white-space: nowrap; overflow: hidden; z-index: 1 }
.wn .wn-compare-chip:hover { border-color: var(--compare); color: var(--text); background: var(--paper) }
.wn .wn-compare-chip svg { color: var(--compare); flex: none }
.wn .wn-compare-req { font-style: normal; font-size: 11px; font-weight: 600; padding: 0 5px; line-height: 17px;
  border-radius: 4px; background: var(--wash); color: var(--muted); flex: none; font-variant-numeric: tabular-nums }
.wn .wn-compare-chip strong { color: var(--text); font-weight: 600; overflow: hidden; text-overflow: ellipsis; flex: 0 0 auto; max-width: 70%; min-width: 0 }
.wn .wn-compare-chip small { flex: 0 1 auto; font-size: 11.5px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; min-width: 0 }
.wn .wn-compare.compact .wn-compare-chip { padding: 0 7px; gap: 4px }
.wn .wn-compare.compact .wn-compare-chip > svg { display: none }
.wn .wn-compare.compact .wn-compare-chip strong { max-width: 52% }
.wn .wn-compare-row.is-off .wn-compare-chip, .wn .wn-compare-row[data-compare-off="left"] .wn-compare-chip,
.wn .wn-compare-row[data-compare-off="right"] .wn-compare-chip, .wn .wn-compare-row[data-compare-off="unknown"] .wn-compare-chip {
  border-style: dashed; background: color-mix(in srgb, var(--paper) 84%, transparent) }
.wn .wn-compare-x { position: absolute; right: 7px; top: 50%; margin-top: -11px; width: 22px; height: 22px; color: var(--muted); border-radius: 6px; z-index: 2 }
.wn .wn-compare-x:hover { color: var(--danger); background: var(--red-bg) }
.wn .wn-inspector .wn-compare-toggle[aria-pressed="true"] { color: var(--accent); background: var(--accent-bg) }
@container (max-width: 710px) {
  .wn .wn-compare-head span { display: none }
  .wn .wn-compare-chip { max-width: 72% }
}
`;
